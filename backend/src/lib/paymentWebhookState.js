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
  RETRYABLE_WEBHOOK_EVENT_STATUSES,
  TERMINAL_WEBHOOK_EVENT_STATUSES,
  WEBHOOK_EVENT_STATUSES,
  isRetryableWebhookStatus,
  isTerminalWebhookStatus,
  normalizeWebhookStatus,
  prunePaymentWebhookEvents
};
