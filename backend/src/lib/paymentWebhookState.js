/* ==========================================================================
   ElectroMart - Phase 125 payment webhook state machine helpers
   --------------------------------------------------------------------------
   Razorpay webhooks are tracked as small durable state records:

     pending -> processed | skipped | ignored | failed
     failed / pending / processing are retryable; processed, skipped, ignored
     and rejected are terminal for replay detection.

   Retention shared by db.js pruning and the webhook route keeps non-terminal
   records forever (bounded separately by safety cap) so a failed or pending
   delivery can be retried after a restart, while old terminal history is
   trimmed and capped to keep the datastore bounded.
   ========================================================================== */
"use strict";

const WEBHOOK_EVENT_STATUSES = Object.freeze([
  "pending",
  "processing",
  "processed",
  "skipped",
  "ignored",
  "rejected",
  "failed"
]);

const TERMINAL_WEBHOOK_EVENT_STATUSES = new Set([
  "processed",
  "skipped",
  "ignored",
  "rejected"
]);

const RETRYABLE_WEBHOOK_EVENT_STATUSES = new Set([
  "pending",
  "processing",
  "failed"
]);

const DEFAULT_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
const DEFAULT_MAX_TERMINAL_EVENTS = 200;
const DEFAULT_MAX_RETRYABLE_EVENTS = 2000;

const DISPUTE_WEBHOOK_EVENTS = Object.freeze({
  "payment.dispute.created": Object.freeze({
    outcome: "dispute-created",
    actionKey: "payment_dispute_created",
    actionLabel: "Payment dispute created",
    eventType: "created"
  }),
  "payment.dispute.updated": Object.freeze({
    outcome: "dispute-updated",
    actionKey: "payment_dispute_updated",
    actionLabel: "Payment dispute updated",
    eventType: "updated"
  }),
  "payment.dispute.closed": Object.freeze({
    outcome: "dispute-closed",
    actionKey: "payment_dispute_closed",
    actionLabel: "Payment dispute closed",
    eventType: "closed"
  })
});

const REFUND_FAILED_WEBHOOK_EVENT = "refund.failed";
const SETTLEMENT_PROCESSED_WEBHOOK_EVENT = "settlement.processed";
const DISPUTE_RELEASE_STATUSES = new Set(["won", "lost", "closed", "cancelled", "canceled", "resolved"]);

function normalizeEventName(value) {
  return String(value || "").trim().toLowerCase();
}

function resolveDisputeWebhookDefinition(eventName) {
  return DISPUTE_WEBHOOK_EVENTS[normalizeEventName(eventName)] || null;
}

function isDisputeWebhookEvent(eventName) {
  return Boolean(resolveDisputeWebhookDefinition(eventName));
}

function isRefundFailedWebhookEvent(eventName) {
  return normalizeEventName(eventName) === REFUND_FAILED_WEBHOOK_EVENT;
}

function isSettlementProcessedWebhookEvent(eventName) {
  return normalizeEventName(eventName) === SETTLEMENT_PROCESSED_WEBHOOK_EVENT;
}

function normalizeDisputeStatus(value, fallback = "open") {
  const raw = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!raw) {
    return fallback;
  }
  if (raw === "underreview") {
    return "under_review";
  }
  if (raw === "dispute") {
    return "open";
  }
  return raw;
}

function deriveDisputeHold(status) {
  return !DISPUTE_RELEASE_STATUSES.has(normalizeDisputeStatus(status, "open"));
}

function toSubunitsAmountToInr(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Number((parsed / 100).toFixed(2));
}

function buildSettlementSummary(entity = {}) {
  const source = entity && typeof entity === "object" ? entity : {};
  const settledAtRaw = source.created_at || source.settled_at || source.processed_at || "";
  const settledAtDate = settledAtRaw !== "" ? new Date(Number(settledAtRaw) > 1e12 ? Number(settledAtRaw) : Number(settledAtRaw) * 1000) : null;
  const settledAt = settledAtDate && !Number.isNaN(settledAtDate.getTime())
    ? settledAtDate.toISOString()
    : (settledAtRaw ? new Date(settledAtRaw).toISOString() : "");
  return {
    settlementId: String(source.id || "").trim(),
    amount: toSubunitsAmountToInr(source.amount),
    fees: toSubunitsAmountToInr(source.fees),
    tax: toSubunitsAmountToInr(source.tax),
    currency: String(source.currency || "INR").trim().toUpperCase() || "INR",
    status: normalizeEventName(source.status || "processed"),
    utr: String(source.utr || "").trim(),
    paymentId: String(source.payment_id || "").trim(),
    settledAt
  };
}

function normalizeWebhookStatus(value) {
  return String(value || "").trim().toLowerCase();
}

function isTerminalWebhookStatus(value) {
  return TERMINAL_WEBHOOK_EVENT_STATUSES.has(normalizeWebhookStatus(value));
}

function isRetryableWebhookStatus(value) {
  return RETRYABLE_WEBHOOK_EVENT_STATUSES.has(normalizeWebhookStatus(value));
}

function eventTimestampMs(entry) {
  if (!entry || typeof entry !== "object") {
    return NaN;
  }
  const raw = entry.createdAt || entry.timestamp || entry.eventTime || entry.time || entry.receivedAt || 0;
  const parsed = new Date(raw).getTime();
  return Number.isFinite(parsed) ? parsed : NaN;
}

function prunePaymentWebhookEvents(events, options = {}) {
  const source = Array.isArray(events) ? events.filter((entry) => entry && typeof entry === "object") : [];
  const nowValue = options.now !== undefined ? new Date(options.now).getTime() : Date.now();
  const now = Number.isFinite(nowValue) ? nowValue : Date.now();
  const maxAgeMs = Number.isFinite(Number(options.maxAgeMs)) && Number(options.maxAgeMs) > 0
    ? Number(options.maxAgeMs)
    : DEFAULT_RETENTION_MS;
  const maxTerminal = Number.isFinite(Number(options.maxTerminal)) && Number(options.maxTerminal) >= 0
    ? Math.floor(Number(options.maxTerminal))
    : DEFAULT_MAX_TERMINAL_EVENTS;
  const maxRetryable = Number.isFinite(Number(options.maxRetryable)) && Number(options.maxRetryable) >= 0
    ? Math.floor(Number(options.maxRetryable))
    : DEFAULT_MAX_RETRYABLE_EVENTS;
  const cutoff = now - maxAgeMs;

  const retryable = [];
  const terminal = [];
  source.forEach((entry) => {
    const status = normalizeWebhookStatus(entry.status);
    if (isTerminalWebhookStatus(status)) {
      const timestamp = eventTimestampMs(entry);
      if (!Number.isFinite(timestamp) || timestamp >= cutoff) {
        terminal.push(entry);
      }
      return;
    }
    retryable.push(entry);
  });

  const selectedTerminal = new Set(
    terminal
      .slice()
      .sort((left, right) => eventTimestampMs(right) - eventTimestampMs(left))
      .slice(0, maxTerminal)
  );
  const selectedRetryable = new Set(
    retryable
      .slice()
      .sort((left, right) => eventTimestampMs(right) - eventTimestampMs(left))
      .slice(0, maxRetryable)
  );

  return source.filter((entry) => {
    return selectedTerminal.has(entry) || selectedRetryable.has(entry);
  });
}

module.exports = {
  DEFAULT_MAX_RETRYABLE_EVENTS,
  DEFAULT_MAX_TERMINAL_EVENTS,
  DEFAULT_RETENTION_MS,
  DISPUTE_RELEASE_STATUSES,
  DISPUTE_WEBHOOK_EVENTS,
  REFUND_FAILED_WEBHOOK_EVENT,
  RETRYABLE_WEBHOOK_EVENT_STATUSES,
  SETTLEMENT_PROCESSED_WEBHOOK_EVENT,
  TERMINAL_WEBHOOK_EVENT_STATUSES,
  WEBHOOK_EVENT_STATUSES,
  buildSettlementSummary,
  deriveDisputeHold,
  isDisputeWebhookEvent,
  isRefundFailedWebhookEvent,
  isRetryableWebhookStatus,
  isSettlementProcessedWebhookEvent,
  isTerminalWebhookStatus,
  normalizeDisputeStatus,
  normalizeWebhookStatus,
  prunePaymentWebhookEvents,
  resolveDisputeWebhookDefinition
};
