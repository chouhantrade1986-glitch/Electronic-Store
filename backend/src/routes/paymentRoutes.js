const crypto = require("crypto");
const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const { createMemoryRateLimiter, resolveClientIp } = require("../middleware/rateLimitMiddleware");
const {
  getSqliteLatestPaymentForOrder,
  getSqliteOrderById,
  getSqlitePaymentById,
  isSqliteOrderPaymentQueriesEnabled,
  writeSqliteOrderPaymentCollections
} = require("../lib/sqliteOrdersPayments");
const {
  appendPaymentEvent,
  cancelOrderPayments,
  confirmPayment,
  createPaymentIntent,
  ensurePaymentCollections,
  getLatestPaymentForOrder,
  isOnlinePaymentMethod,
  refundPayment
} = require("../lib/paymentLifecycle");
const { appendOrderStatusEvent, withNormalizedOrderStatusHistory } = require("../lib/orderStatus");
const { releaseInventoryForOrder } = require("../lib/orderCommerce");
const { issueGiftCardsForOrder } = require("../lib/giftCards");
const {
  buildRazorpayCheckoutPayload,
  captureRazorpayPayment,
  createRazorpayOrder,
  createRazorpayRefund,
  fetchRazorpayPayment,
  getPaymentGatewayConfig,
  isRazorpayEnabled,
  mapRazorpayPaymentEntity,
  mapRazorpayRefundEntity,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature
} = require("../lib/razorpayGateway");
const { logError, logInfo } = require("../lib/logger");
const { appendAdminAuditEntry, ensureAdminAuditTrailCollection } = require("../lib/adminAuditTrail");
const {
  buildSettlementSummary,
  deriveDisputeHold,
  isDisputeWebhookEvent,
  isRefundFailedWebhookEvent,
  isSettlementProcessedWebhookEvent,
  isTerminalWebhookStatus,
  normalizeDisputeStatus,
  prunePaymentWebhookEvents,
  resolveDisputeWebhookDefinition
} = require("../lib/paymentWebhookState");
const { computeDailyCanaryVolume, evaluatePaymentCanary } = require("../lib/paymentCanary");
const {
  beginPaymentIntent,
  completePaymentIntent,
  enqueueNotificationOutbox,
  ensurePaymentIdempotencyIntentCollection,
  ensurePaymentOutboxCollection,
  failPaymentIntent,
  findPaymentIntentByKey,
  flushPaymentOutboxEntry,
  resolveIdempotencyKey,
  runIdempotentPaymentOperation
} = require("../lib/paymentResilience");

const piiEncryption = require("../middleware/piiEncryption");
const router = express.Router();
const PAYMENT_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

const paymentIntentLimiter = createMemoryRateLimiter({
  namespace: "payment-intent",
  windowMs: PAYMENT_RATE_LIMIT_WINDOW_MS,
  max: 24,
  keyGenerator: (req) => {
    const orderId = String(req && req.body && req.body.orderId ? req.body.orderId : "").trim();
    const userId = String(req && req.user && req.user.id ? req.user.id : "guest");
    return `${resolveClientIp(req)}|${userId}|${orderId || "unknown-order"}`;
  },
  message: "Too many payment intent attempts for this order. Please wait before trying again."
});

const paymentConfirmLimiter = createMemoryRateLimiter({
  namespace: "payment-confirm",
  windowMs: PAYMENT_RATE_LIMIT_WINDOW_MS,
  max: 30,
  keyGenerator: (req) => {
    const paymentId = String(req && req.params && req.params.paymentId ? req.params.paymentId : "").trim();
    const userId = String(req && req.user && req.user.id ? req.user.id : "guest");
    return `${resolveClientIp(req)}|${userId}|${paymentId || "unknown-payment"}`;
  },
  message: "Too many payment confirmation attempts. Please wait before trying again."
});

const paymentWebhookLimiter = createMemoryRateLimiter({
  namespace: "payment-webhook",
  windowMs: 5 * 60 * 1000,
  max: 240,
  keyGenerator: (req) => resolveClientIp(req),
  message: "Too many webhook events received. Please retry shortly."
});

function canAccessOrder(req, order) {
  return order && (order.userId === req.user.id || req.user.role === "admin");
}

function createHttpError(status, message, extra = {}) {
  const error = new Error(message);
  error.status = status;
  Object.assign(error, extra);
  return error;
}

function clearGatewayProvisioning(payment) {
  if (!payment || !payment.metadata || typeof payment.metadata !== "object") {
    return;
  }
  delete payment.metadata.gatewayProvisioning;
}

function persistPaymentRouteMutation(db, collections) {
  const fullWriteCollections = [
    "users",
    "giftCards",
    "giftCardRedemptions",
    "paymentSourceReservations",
    "paymentIdempotencyIntents",
    "paymentOutbox"
  ];
  if (isSqliteOrderPaymentQueriesEnabled()) {
    if (collections.some((collection) => fullWriteCollections.includes(collection))) {
      writeDb(db);
      return;
    }
    writeSqliteOrderPaymentCollections(db, collections);
    return;
  }
  writeDb(db);
}

function ensurePaymentResilienceCollections(db) {
  ensurePaymentIdempotencyIntentCollection(db);
  ensurePaymentOutboxCollection(db);
}

function requireAdminMfaIfAdmin(req, res, next) {
  if (req.user && req.user.role === "admin") {
    const mfaVerified = Boolean(req.authPayload && req.authPayload.adminMfa === true);
    if (!mfaVerified) {
      return res.status(403).json({
        code: "ADMIN_2FA_SESSION_REQUIRED",
        message: "Seller Central two-factor verification is required for this action. Sign in again with your 6-digit code."
      });
    }
  }
  return next();
}

router.get("/config", (req, res) => {
  return res.json(getPaymentGatewayConfig());
});

function ensureWebhookEventCollection(db) {
  if (!Array.isArray(db.paymentWebhookEvents)) {
    db.paymentWebhookEvents = [];
  }
  return db.paymentWebhookEvents;
}

function toIsoDate(value, fallback = "") {
  if (value === null || value === undefined || value === "") {
    return fallback ? String(fallback) : "";
  }
  const asNumber = Number(value);
  if (Number.isFinite(asNumber) && asNumber > 0) {
    const millis = asNumber > 1e12 ? asNumber : asNumber * 1000;
    const fromEpoch = new Date(millis);
    if (!Number.isNaN(fromEpoch.getTime())) {
      return fromEpoch.toISOString();
    }
  }
  const parsed = new Date(value);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }
  return fallback ? String(fallback) : "";
}

function asNumberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function hashWebhookPayload(rawBody) {
  return crypto
    .createHash("sha256")
    .update(String(rawBody || ""))
    .digest("hex");
}

function resolveWebhookEventId(eventId, eventName, paymentEntity = {}, refundEntity = {}, payloadHash = "", extra = {}) {
  const normalizedEventId = String(eventId || "").trim();
  if (normalizedEventId) {
    return normalizedEventId;
  }
  const fallbackSeed = JSON.stringify({
    eventName: String(eventName || "").trim().toLowerCase(),
    paymentId: String(paymentEntity && paymentEntity.id ? paymentEntity.id : "").trim(),
    gatewayOrderId: String(paymentEntity && paymentEntity.order_id ? paymentEntity.order_id : "").trim(),
    refundId: String(refundEntity && refundEntity.id ? refundEntity.id : "").trim(),
    refundPaymentId: String(refundEntity && refundEntity.payment_id ? refundEntity.payment_id : "").trim(),
    disputeId: String(extra && extra.disputeId ? extra.disputeId : "").trim(),
    settlementId: String(extra && extra.settlementId ? extra.settlementId : "").trim(),
    payloadHash: String(payloadHash || "").trim()
  });
  const digest = crypto.createHash("sha256").update(fallbackSeed).digest("hex").slice(0, 24);
  return `rzp-fallback-${digest}`;
}

function markWebhookEvent(entry, patch = {}) {
  if (!entry || typeof entry !== "object") {
    return;
  }
  Object.assign(entry, patch);
  entry.updatedAt = new Date().toISOString();
}

function rememberWebhookEvent(db, details = {}) {
  const events = ensureWebhookEventCollection(db);
  const ensureResilience = () => ensurePaymentResilienceCollections(db);
  ensureResilience();
  const now = new Date().toISOString();
  const normalizedId = String(details.id || "").trim() || `webhook-${Date.now()}`;
  const existing = events.find((entry) => String(entry && entry.id ? entry.id : "") === normalizedId);
  if (existing) {
    if (isTerminalWebhookStatus(existing.status)) {
      markWebhookEvent(existing, {
        lastSeenAt: now,
        duplicateCount: Number(existing.duplicateCount || 0) + 1,
        lastReplayAt: now,
        lastReplayReason: "duplicate-event-id"
      });
      return {
        accepted: false,
        replayed: true,
        reason: "duplicate-event-id",
        entry: existing
      };
    }
    // Phase 125: failed/pending deliveries are retryable after a provider
    // retry or process restart without being mistaken for a replay.
    markWebhookEvent(existing, {
      lastSeenAt: now,
      attemptCount: Number(existing.attemptCount || 1) + 1,
      status: "pending",
      outcome: "pending",
      reason: "",
      failureType: "",
      retryable: false,
      lastError: ""
    });
    return {
      accepted: true,
      retry: true,
      entry: existing
    };
  }

  // Phase 80 + 125: a terminal event replayed with a rotated id is still a
  // replay because the signed body is byte-identical to what was processed.
  const payloadHashValue = String(details.payloadHash || "").trim();
  if (payloadHashValue) {
    const hashMatches = events.filter(
      (entry) => entry && String(entry.payloadHash || "").trim() === payloadHashValue
    );
    const terminalReplay = hashMatches.find((entry) => isTerminalWebhookStatus(entry.status));
    if (terminalReplay) {
      markWebhookEvent(terminalReplay, {
        lastSeenAt: now,
        duplicateCount: Number(terminalReplay.duplicateCount || 0) + 1,
        lastReplayAt: now,
        lastReplayReason: "replayed-payload"
      });
      return {
        accepted: false,
        replayed: true,
        reason: "replayed-payload",
        entry: terminalReplay
      };
    }
  }

  const entry = {
    id: normalizedId,
    source: "razorpay",
    event: String(details.eventName || "").trim().toLowerCase(),
    requestId: String(details.requestId || "").trim(),
    ip: String(details.ip || "").trim(),
    payloadHash: String(details.payloadHash || "").trim(),
    gatewayPaymentId: String(details.gatewayPaymentId || "").trim(),
    gatewayOrderId: String(details.gatewayOrderId || "").trim(),
    gatewayRefundId: String(details.gatewayRefundId || "").trim(),
    gatewayCreatedAt: toIsoDate(details.gatewayCreatedAt),
    status: "pending",
    outcome: "pending",
    reason: "",
    failureType: "",
    retryable: false,
    lastError: "",
    duplicateCount: 0,
    attemptCount: 1,
    paymentId: "",
    orderId: "",
    notification: null,
    createdAt: now,
    receivedAt: now,
    processedAt: "",
    lastSeenAt: now,
    updatedAt: now
  };
  events.push(entry);
  db.paymentWebhookEvents = prunePaymentWebhookEvents(events);
  return {
    accepted: true,
    entry
  };
}

function findPaymentFromGateway(db, paymentEntity = {}, fallbackOrderId = "") {
  ensurePaymentCollections(db);
  const paymentSource = Array.isArray(db.payments) ? db.payments : [];
  const notes = paymentEntity.notes && typeof paymentEntity.notes === "object" ? paymentEntity.notes : {};
  const internalPaymentId = String(notes.internalPaymentId || "").trim();
  if (internalPaymentId) {
    const byInternalId = paymentSource.find((payment) => payment.id === internalPaymentId);
    if (byInternalId) {
      return byInternalId;
    }
  }

  const gatewayPaymentId = String(paymentEntity.id || "").trim();
  if (gatewayPaymentId) {
    const byGatewayPaymentId = paymentSource.find((payment) => String(payment && payment.metadata && payment.metadata.gatewayPaymentId ? payment.metadata.gatewayPaymentId : "") === gatewayPaymentId);
    if (byGatewayPaymentId) {
      return byGatewayPaymentId;
    }
  }

  const gatewayOrderId = String(paymentEntity.order_id || fallbackOrderId || "").trim();
  if (gatewayOrderId) {
    const byGatewayOrderId = paymentSource.find((payment) => {
      return String(payment.gatewayReference || "") === gatewayOrderId
        || String(payment && payment.metadata && payment.metadata.gatewayOrderId ? payment.metadata.gatewayOrderId : "") === gatewayOrderId;
    });
    if (byGatewayOrderId) {
      return byGatewayOrderId;
    }
  }

  const internalOrderId = String(notes.internalOrderId || "").trim();
  if (internalOrderId) {
    return getLatestPaymentForOrder(db, internalOrderId);
  }

  return null;
}

function buildFailureFromClient(details = {}) {
  const error = details && typeof details.error === "object" ? details.error : {};
  const metadata = error && typeof error.metadata === "object" ? error.metadata : {};
  const paymentId = String(details.razorpay_payment_id || metadata.payment_id || "").trim();
  const orderId = String(details.razorpay_order_id || metadata.order_id || "").trim();
  return {
    paymentId,
    orderId,
    gatewayResult: {
      provider: "razorpay",
      status: "failed",
      gatewayOrderId: orderId,
      gatewayPaymentId: paymentId,
      failure: {
        code: String(error.code || "payment_failed").trim(),
        message: String(error.description || error.reason || "Payment failed at Razorpay.").trim()
      },
      gatewayPayload: {
        error: {
          code: String(error.code || ""),
          description: String(error.description || ""),
          reason: String(error.reason || ""),
          source: String(error.source || ""),
          step: String(error.step || "")
        }
      }
    }
  };
}

function enqueueCapturedNotification(db, payment, order, result, triggeredBy, triggeredFrom) {
  if (!result.ok || result.alreadyProcessed === true || String(payment.method || "").toLowerCase() === "cod") {
    return null;
  }
  return enqueueNotificationOutbox(db, {
    orderId: order.id,
    eventKey: "ordered",
    userId: order.userId,
    triggeredBy,
    triggeredFrom
  });
}

function enqueueFailedNotification(db, order, result, triggeredBy, triggeredFrom) {
  if (result.ok || result.status !== 402 || String(order.status || "").toLowerCase() !== "cancelled") {
    return null;
  }
  return enqueueNotificationOutbox(db, {
    orderId: order.id,
    eventKey: "cancelled",
    userId: order.userId,
    triggeredBy,
    triggeredFrom
  });
}

router.post("/webhooks/razorpay", piiEncryption, paymentWebhookLimiter, async (req, res) => {
  if (!isRazorpayEnabled()) {
    return res.status(503).json({ message: "Razorpay webhooks are not enabled." });
  }

  const signature = req.headers["x-razorpay-signature"];
  if (!verifyRazorpayWebhookSignature(req.rawBody || "", signature)) {
    return res.status(400).json({
      code: "WEBHOOK_SIGNATURE_INVALID",
      message: "Invalid Razorpay webhook signature."
    });
  }

  const eventName = String(req.body && req.body.event ? req.body.event : "").trim().toLowerCase() || "unknown";
  const paymentEntity = req.body && req.body.payload && req.body.payload.payment && req.body.payload.payment.entity
    ? req.body.payload.payment.entity
    : null;
  const refundEntity = req.body && req.body.payload && req.body.payload.refund && req.body.payload.refund.entity
    ? req.body.payload.refund.entity
    : null;
  const disputeEntity = req.body && req.body.payload && req.body.payload.dispute && req.body.payload.dispute.entity
    ? req.body.payload.dispute.entity
    : null;
  const settlementEntity = req.body && req.body.payload && req.body.payload.settlement && req.body.payload.settlement.entity
    ? req.body.payload.settlement.entity
    : null;
  const payloadHash = hashWebhookPayload(req.rawBody || "");
  const eventId = resolveWebhookEventId(
    req.headers["x-razorpay-event-id"],
    eventName,
    paymentEntity || {},
    refundEntity || {},
    payloadHash,
    {
      disputeId: disputeEntity && disputeEntity.id ? disputeEntity.id : "",
      settlementId: settlementEntity && settlementEntity.id ? settlementEntity.id : ""
    }
  );
  const requestId = String(req.headers["x-request-id"] || req.headers["x-razorpay-request-id"] || "").trim();
  const sourceIp = resolveClientIp(req);

  try {
    // Phase 1: record the delivery under the write lock, decide if it is a
    // retry, terminal replay, or deferred/out-of-order event. Never await the
    // external gateway while holding the lock.
    const phaseOne = await withWriteLock(async () => {
      const db = readDb();
      ensurePaymentCollections(db);
      ensurePaymentResilienceCollections(db);

      const trackedEvent = rememberWebhookEvent(db, {
        id: eventId,
        eventName,
        requestId,
        ip: sourceIp,
        payloadHash,
        gatewayPaymentId: String(
          paymentEntity && paymentEntity.id
            ? paymentEntity.id
            : refundEntity && refundEntity.payment_id
              ? refundEntity.payment_id
              : disputeEntity && disputeEntity.payment_id
                ? disputeEntity.payment_id
                : ""
        ).trim(),
        gatewayOrderId: String(paymentEntity && paymentEntity.order_id ? paymentEntity.order_id : "").trim(),
        gatewayRefundId: String(refundEntity && refundEntity.id ? refundEntity.id : "").trim(),
        gatewayCreatedAt: req.body && req.body.created_at ? req.body.created_at : ""
      });

      const webhookEvent = trackedEvent.entry;
      if (!trackedEvent.accepted) {
        markWebhookEvent(webhookEvent, {
          lastReplayAt: new Date().toISOString(),
          lastReplayReason: trackedEvent.reason || "duplicate-event"
        });
        persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
        return {
          done: true,
          statusCode: 409,
          body: {
            ok: false,
            code: "WEBHOOK_REPLAY_DETECTED",
            message: "This webhook event was already processed.",
            duplicate: true,
            event: eventName,
            eventId
          }
        };
      }

      markWebhookEvent(webhookEvent, {
        status: "processing",
        outcome: "processing",
        reason: "",
        failureType: "",
        retryable: false,
        lastError: ""
      });

      try {
        if (eventName === "payment.authorized" || eventName === "payment.captured" || eventName === "payment.failed") {
          const payment = findPaymentFromGateway(db, paymentEntity);
          if (!payment) {
            markWebhookEvent(webhookEvent, {
              status: "skipped",
              outcome: "payment-not-mapped",
              reason: "payment-not-mapped",
              retryable: false,
              processedAt: new Date().toISOString()
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 202,
              body: { ok: true, skipped: true, reason: "payment-not-mapped", event: eventName, eventId }
            };
          }
          const order = db.orders.find((item) => item.id === payment.orderId);
          if (!order) {
            markWebhookEvent(webhookEvent, {
              status: "skipped",
              outcome: "order-not-found",
              reason: "order-not-found",
              retryable: false,
              paymentId: payment.id,
              processedAt: new Date().toISOString()
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 202,
              body: { ok: true, skipped: true, reason: "order-not-found", event: eventName, eventId }
            };
          }

          const gatewayPaymentId = String(paymentEntity && paymentEntity.id ? paymentEntity.id : "").trim();
          if (eventName === "payment.authorized" && !gatewayPaymentId) {
            markWebhookEvent(webhookEvent, {
              status: "skipped",
              outcome: "gateway-payment-id-missing",
              reason: "gateway-payment-id-missing",
              retryable: false,
              paymentId: payment.id,
              orderId: order.id,
              processedAt: new Date().toISOString()
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 202,
              body: { ok: true, skipped: true, reason: "gateway-payment-id-missing", event: eventName, eventId }
            };
          }

          markWebhookEvent(webhookEvent, {
            status: "processing",
            outcome: "processing",
            paymentId: payment.id,
            orderId: order.id
          });
          persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
          return {
            done: false,
            kind: "payment",
            eventName,
            eventId,
            paymentId: payment.id,
            orderId: order.id,
            livePayment: eventName === "payment.authorized" ? null : paymentEntity,
            gatewayPaymentId,
            amount: Number(payment.amount || order.total || 0),
            currency: String(payment.currency || "INR").trim().toUpperCase() || "INR"
          };
        }

        if (isDisputeWebhookEvent(eventName)) {
          const disputeDefinition = resolveDisputeWebhookDefinition(eventName);
          const disputeSource = disputeEntity && typeof disputeEntity === "object" ? disputeEntity : {};
          const gatewayPaymentId = String(disputeSource.payment_id || "").trim();
          if (!gatewayPaymentId) {
            markWebhookEvent(webhookEvent, {
              status: "skipped",
              outcome: "dispute-payment-id-missing",
              reason: "dispute-payment-id-missing",
              retryable: false,
              processedAt: new Date().toISOString()
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 202,
              body: { ok: true, skipped: true, reason: "dispute-payment-id-missing", event: eventName, eventId }
            };
          }
          const payment = (Array.isArray(db.payments) ? db.payments : []).find((item) =>
            String(item && item.metadata && item.metadata.gatewayPaymentId ? item.metadata.gatewayPaymentId : "") === gatewayPaymentId
          );
          if (!payment) {
            markWebhookEvent(webhookEvent, {
              status: "skipped",
              outcome: "dispute-payment-not-mapped",
              reason: "dispute-payment-not-mapped",
              retryable: false,
              processedAt: new Date().toISOString()
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 202,
              body: { ok: true, skipped: true, reason: "dispute-payment-not-mapped", event: eventName, eventId }
            };
          }
          const order = db.orders.find((item) => item.id === payment.orderId);
          if (!order) {
            markWebhookEvent(webhookEvent, {
              status: "skipped",
              outcome: "dispute-order-not-found",
              reason: "dispute-order-not-found",
              retryable: false,
              paymentId: payment.id,
              processedAt: new Date().toISOString()
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 202,
              body: { ok: true, skipped: true, reason: "dispute-order-not-found", event: eventName, eventId }
            };
          }
          const now = new Date().toISOString();
          const existingDispute = payment.dispute && typeof payment.dispute === "object" ? payment.dispute : {};
          const status = normalizeDisputeStatus(disputeSource.status, payment.disputeStatus || existingDispute.status || "open");
          const hold = deriveDisputeHold(status);
          const rawAmount = Number(disputeSource.amount);
          const disputeAmount = Number.isFinite(rawAmount)
            ? Number((rawAmount / 100).toFixed(2))
            : asNumberValue(existingDispute.amount, asNumberValue(payment.amount, 0));
          const disputeId = String(disputeSource.id || existingDispute.id || "").trim();
          const disputeRecord = {
            ...existingDispute,
            id: disputeId,
            status,
            reasonCode: String(disputeSource.reason_code || existingDispute.reasonCode || "").trim(),
            reasonDescription: String(disputeSource.reason_description || existingDispute.reasonDescription || "").trim(),
            amount: disputeAmount,
            currency: String(disputeSource.currency || existingDispute.currency || "INR").trim().toUpperCase() || "INR",
            notes: String(disputeSource.notes || existingDispute.notes || "").trim(),
            createdAt: existingDispute.createdAt || toIsoDate(disputeSource.created_at, now),
            updatedAt: now
          };
          if (disputeSource.closed_at) {
            disputeRecord.closedAt = toIsoDate(disputeSource.closed_at, now);
          }
          if (disputeSource.resolved_at) {
            disputeRecord.resolvedAt = toIsoDate(disputeSource.resolved_at, now);
          }
          payment.dispute = disputeRecord;
          payment.disputeStatus = status;
          payment.disputeHold = hold;
          payment.updatedAt = now;
          order.disputeStatus = status;
          order.disputeHold = hold;
          order.disputeCaseId = disputeId;
          order.updatedAt = now;
          ensureAdminAuditTrailCollection(db);
          appendAdminAuditEntry(db, {
            category: "payment",
            actionKey: disputeDefinition.actionKey,
            actionLabel: disputeDefinition.actionLabel,
            actorId: "razorpay-webhook",
            actorEmail: "razorpay-webhook@electromart.in",
            actorName: "Razorpay Webhook",
            requestId,
            ip: sourceIp,
            entityType: "payment",
            entityId: payment.id,
            orderId: order.id,
            paymentId: payment.id,
            caseId: disputeId,
            status: "success",
            summary: `Razorpay dispute ${disputeId || gatewayPaymentId} ${status} for payment ${payment.id}.`,
            details: {
              disputeId,
              status,
              hold,
              reasonCode: disputeRecord.reasonCode,
              amount: disputeRecord.amount,
              currency: disputeRecord.currency
            }
          });
          markWebhookEvent(webhookEvent, {
            status: "processed",
            outcome: disputeDefinition.outcome,
            reason: "",
            failureType: "",
            retryable: false,
            paymentId: payment.id,
            orderId: order.id,
            processedAt: now
          });
          persistPaymentRouteMutation(db, ["payments", "orders", "paymentWebhookEvents", "adminAuditTrail"]);
          return {
            done: true,
            statusCode: 200,
            body: {
              ok: true,
              outcome: disputeDefinition.outcome,
              event: eventName,
              eventId,
              paymentId: payment.id,
              orderId: order.id,
              disputeId,
              status,
              hold
            }
          };
        }

        if (isRefundFailedWebhookEvent(eventName)) {
          const refundSource = refundEntity && typeof refundEntity === "object" ? refundEntity : {};
          const gatewayPaymentId = String(refundSource.payment_id || "").trim();
          const payment = (Array.isArray(db.payments) ? db.payments : []).find((item) =>
            String(item && item.metadata && item.metadata.gatewayPaymentId ? item.metadata.gatewayPaymentId : "") === gatewayPaymentId
          );
          if (!gatewayPaymentId || !payment) {
            markWebhookEvent(webhookEvent, {
              status: "skipped",
              outcome: "refund-payment-not-mapped",
              reason: "refund-payment-not-mapped",
              retryable: false,
              processedAt: new Date().toISOString()
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 202,
              body: { ok: true, skipped: true, reason: "refund-payment-not-mapped", event: eventName, eventId }
            };
          }
          const order = db.orders.find((item) => item.id === payment.orderId);
          if (!order) {
            markWebhookEvent(webhookEvent, {
              status: "skipped",
              outcome: "refund-order-not-found",
              reason: "refund-order-not-found",
              retryable: false,
              paymentId: payment.id,
              processedAt: new Date().toISOString()
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 202,
              body: { ok: true, skipped: true, reason: "refund-order-not-found", event: eventName, eventId }
            };
          }
          const now = new Date().toISOString();
          const rawRefundAmount = Number(refundSource.amount);
          const refundFailure = {
            refundId: String(refundSource.id || "").trim(),
            code: String(refundSource.error_code || refundSource.code || "refund_failed").trim(),
            message: String(
              refundSource.error_description
              || refundSource.description
              || refundSource.reason
              || "Refund failed at the payment gateway."
            ).trim(),
            amount: Number.isFinite(rawRefundAmount) ? Number((rawRefundAmount / 100).toFixed(2)) : 0,
            status: String(refundSource.status || "failed").trim().toLowerCase() || "failed",
            receivedAt: now
          };
          payment.refundReviewRequired = true;
          payment.refundFailure = refundFailure;
          payment.updatedAt = now;
          order.refundReviewRequired = true;
          order.updatedAt = now;
          ensureAdminAuditTrailCollection(db);
          appendAdminAuditEntry(db, {
            category: "refund",
            actionKey: "refund_failed_received",
            actionLabel: "Refund failed webhook received",
            actorId: "razorpay-webhook",
            actorEmail: "razorpay-webhook@electromart.in",
            actorName: "Razorpay Webhook",
            requestId,
            ip: sourceIp,
            entityType: "payment",
            entityId: payment.id,
            orderId: order.id,
            paymentId: payment.id,
            caseId: refundFailure.refundId,
            status: "success",
            summary: `Refund ${refundFailure.refundId || "unknown"} failed for payment ${payment.id}: ${refundFailure.message}`,
            details: {
              refundId: refundFailure.refundId,
              code: refundFailure.code,
              message: refundFailure.message,
              amount: refundFailure.amount
            }
          });
          markWebhookEvent(webhookEvent, {
            status: "processed",
            outcome: "refund-failed",
            reason: "",
            failureType: "",
            retryable: false,
            paymentId: payment.id,
            orderId: order.id,
            processedAt: now
          });
          persistPaymentRouteMutation(db, ["payments", "orders", "paymentWebhookEvents", "adminAuditTrail"]);
          return {
            done: true,
            statusCode: 200,
            body: {
              ok: true,
              outcome: "refund-failed",
              event: eventName,
              eventId,
              paymentId: payment.id,
              orderId: order.id,
              refundId: refundFailure.refundId
            }
          };
        }

        if (isSettlementProcessedWebhookEvent(eventName)) {
          const now = new Date().toISOString();
          const settlementSummary = buildSettlementSummary(settlementEntity || {});
          markWebhookEvent(webhookEvent, {
            status: "processed",
            outcome: "settlement-recorded",
            reason: "",
            failureType: "",
            retryable: false,
            settlementSummary,
            processedAt: now
          });
          persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
          return {
            done: true,
            statusCode: 200,
            body: {
              ok: true,
              outcome: "settlement-recorded",
              recorded: true,
              event: eventName,
              eventId,
              settlementId: settlementSummary.settlementId
            }
          };
        }

        if (eventName === "refund.created" || eventName === "refund.processed") {
          const gatewayPaymentId = String(refundEntity && refundEntity.payment_id ? refundEntity.payment_id : "").trim();
          if (!gatewayPaymentId) {
            markWebhookEvent(webhookEvent, {
              status: "skipped",
              outcome: "refund-payment-id-missing",
              reason: "refund-payment-id-missing",
              retryable: false,
              processedAt: new Date().toISOString()
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 202,
              body: { ok: true, skipped: true, reason: "refund-payment-id-missing", event: eventName, eventId }
            };
          }

          const payment = db.payments.find((item) => String(item && item.metadata && item.metadata.gatewayPaymentId ? item.metadata.gatewayPaymentId : "") === gatewayPaymentId);
          if (!payment) {
            markWebhookEvent(webhookEvent, {
              status: "skipped",
              outcome: "refund-payment-not-mapped",
              reason: "refund-payment-not-mapped",
              retryable: false,
              processedAt: new Date().toISOString()
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 202,
              body: { ok: true, skipped: true, reason: "refund-payment-not-mapped", event: eventName, eventId }
            };
          }
          const order = db.orders.find((item) => item.id === payment.orderId);
          if (!order) {
            markWebhookEvent(webhookEvent, {
              status: "skipped",
              outcome: "refund-order-not-found",
              reason: "refund-order-not-found",
              retryable: false,
              paymentId: payment.id,
              processedAt: new Date().toISOString()
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 202,
              body: { ok: true, skipped: true, reason: "refund-order-not-found", event: eventName, eventId }
            };
          }

          const capturedLike = ["captured", "partially_refunded", "refund_pending", "refunded"].includes(String(payment.status || ""));
          if (!capturedLike) {
            // Out-of-order refund before capture: persist a retryable typed
            // failure so the provider's retry can succeed after capture.
            markWebhookEvent(webhookEvent, {
              status: "failed",
              outcome: "failed",
              failureType: "payment_not_captured",
              retryable: true,
              reason: "Refund event arrived before payment capture.",
              lastError: "Refund event arrived before payment capture.",
              paymentId: payment.id,
              orderId: order.id,
              processedAt: ""
            });
            persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
            return {
              done: true,
              statusCode: 503,
              body: {
                ok: false,
                retryable: true,
                code: "PAYMENT_NOT_CAPTURED",
                message: "Refund event arrived before payment capture.",
                event: eventName,
                eventId
              }
            };
          }

          const refundResult = refundPayment(db, payment, order, {
            at: new Date().toISOString(),
            gatewayResult: mapRazorpayRefundEntity(refundEntity)
          });
          markWebhookEvent(webhookEvent, {
            status: "processed",
            outcome: refundResult.refunded === true
              ? "refund-completed"
              : (refundResult.partiallyRefunded === true ? "refund-partial" : "refund-pending"),
            reason: "",
            failureType: "",
            retryable: false,
            paymentId: payment.id,
            orderId: order.id,
            processedAt: new Date().toISOString()
          });
          persistPaymentRouteMutation(db, [
            "orders",
            "payments",
            "paymentWebhookEvents",
            "users",
            "giftCards",
            "giftCardRedemptions",
            "paymentSourceReservations"
          ]);
          return {
            done: true,
            statusCode: 200,
            body: {
              ok: true,
              event: eventName,
              eventId,
              paymentId: payment.id,
              orderId: order.id
            }
          };
        }

        markWebhookEvent(webhookEvent, {
          status: "ignored",
          outcome: "ignored",
          reason: "unsupported-event",
          retryable: false,
          processedAt: new Date().toISOString()
        });
        persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
        return {
          done: true,
          statusCode: 200,
          body: { ok: true, ignored: true, event: eventName, eventId }
        };
      } catch (error) {
        markWebhookEvent(webhookEvent, {
          status: "failed",
          outcome: "failed",
          failureType: "processing_error",
          retryable: true,
          reason: String(error && error.message ? error.message : "webhook-processing-failed"),
          lastError: String(error && error.message ? error.message : "webhook-processing-failed"),
          processedAt: ""
        });
        persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
        return {
          statusCode: error.status || 500,
          done: true,
          body: {
            retryable: true,
            message: error.message || "Unable to process Razorpay webhook."
          }
        };
      }
    });

    if (phaseOne.done) {
      logInfo("payment_webhook_processed", {
        eventName,
        eventId,
        statusCode: Number(phaseOne.statusCode || 200)
      }, {
        requestId: requestId || req.requestId
      });
      return res.status(phaseOne.statusCode).json(phaseOne.body);
    }

    let livePayment = phaseOne.livePayment;
    if (phaseOne.eventName === "payment.authorized") {
      try {
        livePayment = await captureRazorpayPayment(
          phaseOne.gatewayPaymentId,
          phaseOne.amount,
          phaseOne.currency
        );
      } catch (error) {
        const message = String(error && error.message ? error.message : "gateway_error");
        await withWriteLock(async () => {
          const db = readDb();
          ensureWebhookEventCollection(db);
          const entry = db.paymentWebhookEvents.find((item) => item && item.id === eventId);
          if (entry) {
            markWebhookEvent(entry, {
              status: "failed",
              outcome: "failed",
              failureType: "gateway_error",
              retryable: true,
              reason: message,
              lastError: message,
              processedAt: ""
            });
          }
          persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
        });
        logInfo("payment_webhook_gateway_failed", {
          eventName,
          eventId,
          statusCode: 502
        }, {
          requestId: requestId || req.requestId
        });
        return res.status(502).json({
          ok: false,
          retryable: true,
          code: "WEBHOOK_GATEWAY_ERROR",
          message,
          event: eventName,
          eventId
        });
      }
    }

    const phaseTwo = await withWriteLock(async () => {
      const db = readDb();
      ensurePaymentCollections(db);
      ensurePaymentResilienceCollections(db);
      const entry = db.paymentWebhookEvents.find((item) => item && item.id === eventId);
      if (!entry) {
        throw createHttpError(500, "Webhook tracking entry missing.");
      }
      const payment = db.payments.find((item) => item && item.id === phaseOne.paymentId);
      const order = db.orders.find((item) => item && item.id === phaseOne.orderId);
      if (!payment || !order) {
        markWebhookEvent(entry, {
          status: "skipped",
          outcome: "payment-or-order-missing",
          reason: "payment-or-order-missing",
          retryable: false,
          processedAt: new Date().toISOString()
        });
        persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
        return {
          statusCode: 202,
          body: {
            ok: true,
            skipped: true,
            reason: "payment-or-order-missing",
            event: eventName,
            eventId
          }
        };
      }

      const result = confirmPayment(db, payment, order, {
        at: new Date().toISOString(),
        gatewayResult: mapRazorpayPaymentEntity(livePayment)
      });
      const outboxEntry = result.ok
        ? enqueueNotificationOutbox(db, {
          orderId: order.id,
          eventKey: "ordered",
          userId: order.userId,
          triggeredBy: "payment-webhook",
          triggeredFrom: "razorpay"
        })
        : (result.status === 402 && String(order.status || "").toLowerCase() === "cancelled"
          ? enqueueNotificationOutbox(db, {
            orderId: order.id,
            eventKey: "cancelled",
            userId: order.userId,
            triggeredBy: "payment-webhook-failed",
            triggeredFrom: "razorpay"
          })
          : null);
      const issuedGiftCards = result.ok ? issueGiftCardsForOrder(db, order, { payment }) : [];

      markWebhookEvent(entry, {
        status: "processed",
        outcome: result.ok ? (result.alreadyProcessed ? "payment-already-captured" : "payment-captured") : "payment-failed",
        reason: result.ok ? "" : String(result.message || "").trim(),
        failureType: "",
        retryable: false,
        paymentId: payment.id,
        orderId: order.id,
        notification: null,
        processedAt: new Date().toISOString()
      });

      persistPaymentRouteMutation(db, [
        "orders",
        "payments",
        "products",
        "orderNotifications",
        "paymentOutbox",
        "paymentWebhookEvents",
        ...(issuedGiftCards.length ? ["giftCards"] : []),
        "users",
        "giftCardRedemptions",
        "paymentSourceReservations"
      ]);
      return {
        statusCode: 200,
        body: {
          ok: true,
          event: eventName,
          eventId,
          paymentId: payment.id,
          orderId: order.id,
          notification: null
        },
        outboxId: outboxEntry ? outboxEntry.id : ""
      };
    });

    if (phaseTwo.outboxId) {
      const notification = await flushPaymentOutboxEntry(phaseTwo.outboxId);
      await withWriteLock(async () => {
        const db = readDb();
        ensureWebhookEventCollection(db);
        const entry = db.paymentWebhookEvents.find((item) => item && item.id === eventId);
        if (entry) {
          markWebhookEvent(entry, { notification });
        }
        persistPaymentRouteMutation(db, ["paymentWebhookEvents"]);
      });
      phaseTwo.body.notification = notification;
    }

    logInfo("payment_webhook_processed", {
      eventName,
      eventId,
      statusCode: Number(phaseTwo.statusCode || 200)
    }, {
      requestId: requestId || req.requestId
    });
    return res.status(phaseTwo.statusCode).json(phaseTwo.body);
  } catch (error) {
    logError("payment_webhook_failed", {
      eventName,
      eventId,
      message: error && error.message ? error.message : String(error)
    }, {
      requestId: requestId || req.requestId
    });
    return res.status(error.status || 500).json({
      message: error.message || "Unable to process Razorpay webhook."
    });
  }
});

router.post("/intent", requireAuth, piiEncryption, paymentIntentLimiter, async (req, res) => {
  const { orderId, method = "cod" } = req.body || {};
  if (!orderId) {
    return res.status(400).json({ message: "orderId is required" });
  }

  let phaseOne;
  try {
    phaseOne = await withWriteLock(async () => {
      const db = readDb();
      ensurePaymentCollections(db);
      const order = db.orders.find((item) => item.id === orderId);
      if (!order) {
        throw createHttpError(404, "Order not found");
      }
      if (!canAccessOrder(req, order)) {
        throw createHttpError(403, "Forbidden");
      }
      if (String(order.status || "").toLowerCase() === "cancelled") {
        throw createHttpError(409, "Cancelled orders cannot receive payment intents.");
      }
      if (String(order.paymentStatus || "").toLowerCase() === "paid") {
        throw createHttpError(409, "This order is already paid.");
      }
      if (String(order.paymentStatus || "").toLowerCase() === "refunded") {
        throw createHttpError(409, "Refunded orders require a fresh checkout.");
      }

      const useRazorpay = isRazorpayEnabled() && isOnlinePaymentMethod(method);
      if (useRazorpay) {
        const gateUser = db.users.find((item) => item.id === order.userId) || req.user || {};
        const dueAmount = Number(
          order.paymentBreakdown && order.paymentBreakdown.amountDue !== undefined
            ? order.paymentBreakdown.amountDue
            : order.total || 0
        ) || 0;
        const canary = evaluatePaymentCanary({
          order,
          user: gateUser,
          amount: dueAmount,
          dailyVolumeInr: computeDailyCanaryVolume(db),
          env: process.env
        });
        if (!canary.allowed) {
          return {
            ready: true,
            statusCode: canary.statusCode || 503,
            body: {
              ok: false,
              code: canary.code,
              message: canary.message,
              blocked: true,
              order: withNormalizedOrderStatusHistory(order)
            }
          };
        }
      }
      const result = createPaymentIntent(db, order, req.user, {
        method,
        provider: useRazorpay ? "razorpay" : undefined
      });
      if (result.ok === false) {
        return {
          ready: true,
          statusCode: result.status || 409,
          body: {
            message: result.message || "Unable to prepare payment intent.",
            payment: result.payment || null,
            order: withNormalizedOrderStatusHistory(order),
            blocked: true
          }
        };
      }
      const user = db.users.find((item) => item.id === order.userId) || {};
      const statusCode = result.created ? 201 : 200;

      if (!useRazorpay) {
        persistPaymentRouteMutation(db, ["orders", "payments"]);
        return {
          ready: true,
          statusCode,
          body: {
            ...result.payment,
            order: withNormalizedOrderStatusHistory(order),
            reused: result.reused === true
          }
        };
      }

      const metadata = result.payment.metadata && typeof result.payment.metadata === "object"
        ? result.payment.metadata
        : {};
      result.payment.provider = "razorpay";
      result.payment.metadata = metadata;

      if (result.payment.gatewayReference) {
        clearGatewayProvisioning(result.payment);
        persistPaymentRouteMutation(db, ["orders", "payments"]);
        return {
          ready: true,
          statusCode,
          body: {
            ...result.payment,
            order: withNormalizedOrderStatusHistory(order),
            reused: result.reused === true,
            checkoutProvider: "razorpay",
            checkout: buildRazorpayCheckoutPayload(result.payment, order, user)
          }
        };
      }

      if (String(metadata.gatewayProvisioning && metadata.gatewayProvisioning.state || "").toLowerCase() === "pending") {
        return {
          ready: true,
          statusCode: 409,
          body: {
            message: "Payment checkout is already being prepared. Retry shortly.",
            paymentId: result.payment.id,
            order: withNormalizedOrderStatusHistory(order)
          }
        };
      }

      result.payment.metadata.gatewayProvisioning = {
        state: "pending",
        requestedAt: new Date().toISOString(),
        requestedBy: String(req.user && req.user.id ? req.user.id : "")
      };
      appendPaymentEvent(result.payment, "requires_confirmation", "Preparing Razorpay checkout.", new Date().toISOString());
      persistPaymentRouteMutation(db, ["orders", "payments"]);

      return {
        ready: false,
        statusCode,
        paymentId: result.payment.id,
        orderId: order.id,
        reused: result.reused === true,
        paymentSnapshot: {
          ...result.payment
        },
        orderSnapshot: {
          ...order
        },
        userSnapshot: {
          ...user
        }
      };
    });
  } catch (error) {
    return res.status(error.status || 502).json({
      message: error.message || "Unable to prepare payment intent."
    });
  }

  if (phaseOne.ready) {
    logInfo("payment_intent_ready", {
      orderId: orderId,
      statusCode: Number(phaseOne.statusCode || 200),
      provider: String(phaseOne && phaseOne.body && phaseOne.body.provider ? phaseOne.body.provider : "simulated")
    }, {
      requestId: req.requestId
    });
    return res.status(phaseOne.statusCode).json(phaseOne.body);
  }

  let gatewayOrder;
  try {
    gatewayOrder = await createRazorpayOrder(phaseOne.paymentSnapshot, phaseOne.orderSnapshot, phaseOne.userSnapshot);
  } catch (error) {
    await withWriteLock(async () => {
      const db = readDb();
      ensurePaymentCollections(db);
      const payment = db.payments.find((item) => item.id === phaseOne.paymentId);
      if (payment && !payment.gatewayReference) {
        clearGatewayProvisioning(payment);
        persistPaymentRouteMutation(db, ["payments"]);
      }
    });
    return res.status(error.status || 502).json({
      message: error.message || "Unable to create gateway payment order."
    });
  }

  try {
    const finalized = await withWriteLock(async () => {
      const db = readDb();
      ensurePaymentCollections(db);
      const payment = db.payments.find((item) => item.id === phaseOne.paymentId);
      if (!payment) {
        throw createHttpError(404, "Payment not found");
      }
      const order = db.orders.find((item) => item.id === phaseOne.orderId);
      if (!order) {
        throw createHttpError(404, "Order not found");
      }
      if (!canAccessOrder(req, order)) {
        throw createHttpError(403, "Forbidden");
      }
      if (String(order.status || "").toLowerCase() === "cancelled") {
        throw createHttpError(409, "Cancelled orders cannot receive payment intents.");
      }
      if (String(order.paymentStatus || "").toLowerCase() === "paid") {
        throw createHttpError(409, "This order is already paid.");
      }
      if (String(order.paymentStatus || "").toLowerCase() === "refunded") {
        throw createHttpError(409, "Refunded orders require a fresh checkout.");
      }

      const user = db.users.find((item) => item.id === order.userId) || {};
      payment.provider = "razorpay";
      if (!payment.gatewayReference) {
        payment.gatewayReference = String(gatewayOrder.id || "").trim();
        payment.metadata = payment.metadata && typeof payment.metadata === "object" ? payment.metadata : {};
        payment.metadata.gatewayOrderId = String(gatewayOrder.id || "").trim();
        payment.metadata.gatewayOrderStatus = String(gatewayOrder.status || "").trim().toLowerCase();
        payment.metadata.gatewayOrderPayload = {
          id: gatewayOrder.id,
          entity: gatewayOrder.entity,
          amount: gatewayOrder.amount,
          currency: gatewayOrder.currency,
          receipt: gatewayOrder.receipt,
          status: gatewayOrder.status
        };
        appendPaymentEvent(payment, "requires_confirmation", "Razorpay order created and ready for checkout.", new Date().toISOString());
      }
      clearGatewayProvisioning(payment);
      persistPaymentRouteMutation(db, ["orders", "payments"]);

      return {
        statusCode: phaseOne.statusCode,
        body: {
          ...payment,
          order: withNormalizedOrderStatusHistory(order),
          reused: phaseOne.reused === true,
          checkoutProvider: "razorpay",
          checkout: buildRazorpayCheckoutPayload(payment, order, user)
        }
      };
    });
    logInfo("payment_intent_gateway_ready", {
      orderId: phaseOne.orderId,
      paymentId: phaseOne.paymentId,
      statusCode: Number(finalized && finalized.statusCode ? finalized.statusCode : 200)
    }, {
      requestId: req.requestId
    });
    return res.status(finalized.statusCode).json(finalized.body);
  } catch (error) {
    logError("payment_intent_gateway_failed", {
      orderId: phaseOne.orderId,
      paymentId: phaseOne.paymentId,
      message: error && error.message ? error.message : String(error)
    }, {
      requestId: req.requestId
    });
    return res.status(error.status || 502).json({
      message: error.message || "Unable to finalize gateway payment order."
    });
  }
});

router.post("/:paymentId/confirm", requireAuth, piiEncryption, paymentConfirmLimiter, async (req, res) => {
  const db = readDb();
  ensurePaymentCollections(db);
  const payment = isSqliteOrderPaymentQueriesEnabled()
    ? getSqlitePaymentById(req.params.paymentId)
    : db.payments.find((item) => item.id === req.params.paymentId);
  if (!payment) {
    return res.status(404).json({ message: "Payment not found" });
  }
  if (payment.userId !== req.user.id && req.user.role !== "admin") {
    return res.status(403).json({ message: "Forbidden" });
  }

  const order = isSqliteOrderPaymentQueriesEnabled()
    ? getSqliteOrderById(payment.orderId)
    : db.orders.find((item) => item.id === payment.orderId);
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }

  const details = req.body && typeof req.body.details === "object" ? req.body.details : req.body || {};
  const persistedProvider = String(payment.provider || "").trim().toLowerCase();
  const clientProvider = String(details.provider || "").trim().toLowerCase();
  if (clientProvider && persistedProvider && clientProvider !== persistedProvider) {
    return res.status(409).json({ message: "Payment provider mismatch for this payment attempt." });
  }
  const useRazorpay = persistedProvider === "razorpay";
  if (useRazorpay && !isRazorpayEnabled()) {
    return res.status(503).json({ message: "Razorpay payment verification is not configured on this backend." });
  }

  let gatewayResult = null;
  try {
    if (useRazorpay && isRazorpayEnabled()) {
      const isExplicitFailure = String(details.status || "").trim().toLowerCase() === "failed" || Boolean(details.error);

      if (isExplicitFailure) {
        const failed = buildFailureFromClient(details);
        if (failed.paymentId) {
          const liveFailedPayment = await fetchRazorpayPayment(failed.paymentId);
          gatewayResult = mapRazorpayPaymentEntity(liveFailedPayment);
        } else {
          gatewayResult = failed.gatewayResult;
        }
      } else {
        const gatewayOrderId = String(details.razorpay_order_id || details.orderId || "").trim();
        const gatewayPaymentId = String(details.razorpay_payment_id || details.paymentId || "").trim();
        if (!gatewayOrderId || !gatewayPaymentId || !verifyRazorpayCheckoutSignature(details)) {
          return res.status(400).json({ message: "Invalid Razorpay payment verification payload." });
        }
        if (String(payment.gatewayReference || "") !== gatewayOrderId) {
          return res.status(409).json({ message: "Razorpay order mismatch for this payment attempt." });
        }

        let livePayment = await fetchRazorpayPayment(gatewayPaymentId);
        if (String(livePayment.order_id || "").trim() !== gatewayOrderId) {
          return res.status(409).json({ message: "Razorpay payment is not linked to this order." });
        }
        if (String(livePayment.status || "").trim().toLowerCase() === "authorized") {
          livePayment = await captureRazorpayPayment(gatewayPaymentId, payment.amount || order.total, payment.currency || "INR");
        }
        gatewayResult = mapRazorpayPaymentEntity(livePayment);
      }
    }
  } catch (error) {
    return res.status(error.status || 502).json({
      message: error.message || "Unable to confirm gateway payment.",
      payment,
      order: withNormalizedOrderStatusHistory(order)
    });
  }

  let committed;
  try {
    committed = await withWriteLock(async () => {
      const currentDb = readDb();
      ensurePaymentCollections(currentDb);
      ensurePaymentResilienceCollections(currentDb);
      const currentPayment = currentDb.payments.find((item) => item.id === req.params.paymentId);
      if (!currentPayment) {
        throw createHttpError(404, "Payment not found");
      }
      if (currentPayment.userId !== req.user.id && req.user.role !== "admin") {
        throw createHttpError(403, "Forbidden");
      }

      const currentOrder = currentDb.orders.find((item) => item.id === currentPayment.orderId);
      if (!currentOrder) {
        throw createHttpError(404, "Order not found");
      }

      const currentPersistedProvider = String(currentPayment.provider || "").trim().toLowerCase();
      if (clientProvider && currentPersistedProvider && clientProvider !== currentPersistedProvider) {
        throw createHttpError(409, "Payment provider mismatch for this payment attempt.");
      }

      const result = currentPersistedProvider === "razorpay"
        ? confirmPayment(currentDb, currentPayment, currentOrder, {
          at: new Date().toISOString(),
          details,
          gatewayResult
        })
        : confirmPayment(currentDb, currentPayment, currentOrder, {
          details
        });

      const outboxEntry = result.ok
        ? enqueueCapturedNotification(currentDb, currentPayment, currentOrder, result, "payment-confirm", "checkout")
        : enqueueFailedNotification(currentDb, currentOrder, result, "payment-confirm-failed", "checkout");
      const issuedGiftCards = result.ok ? issueGiftCardsForOrder(currentDb, currentOrder, { payment: currentPayment }) : [];

      persistPaymentRouteMutation(currentDb, [
        "orders",
        "payments",
        "products",
        "orderNotifications",
        "paymentOutbox",
        ...(issuedGiftCards.length ? ["giftCards"] : []),
        "users",
        "giftCardRedemptions",
        "paymentSourceReservations"
      ]);

      return {
        result,
        issuedGiftCards,
        payment: {
          ...currentPayment
        },
        order: withNormalizedOrderStatusHistory(currentOrder),
        notification: outboxEntry ? { queued: true, outboxId: outboxEntry.id } : { skipped: true, reason: "notification-not-required" },
        outboxId: outboxEntry ? outboxEntry.id : ""
      };
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.message || "Unable to confirm payment.",
      payment,
      order: withNormalizedOrderStatusHistory(order)
    });
  }

  if (committed.outboxId) {
    try {
      committed.notification = await flushPaymentOutboxEntry(committed.outboxId);
    } catch (error) {
      committed.notification = { queued: true, outboxId: committed.outboxId, error: error.message || "notification-dispatch-failed" };
    }
  }

  if (!committed.result.ok) {
    return res.status(committed.result.status || 400).json({
      message: committed.result.message || "Unable to confirm payment.",
      code: committed.result.code || undefined,
      reason: committed.result.reason || undefined,
      payment: committed.payment,
      order: committed.order,
      notification: committed.notification,
      retryable: committed.result.retryable === true
    });
  }

  return res.json({
    ...committed.payment,
    order: committed.order,
    giftCards: committed.issuedGiftCards,
    notification: committed.notification
  });
});

router.post("/:paymentId/refund", requireAuth, piiEncryption, requireAdminMfaIfAdmin, async (req, res) => {
  const idempotencyKey = resolveIdempotencyKey(req, `refund:${String(req.params.paymentId || "").trim()}`);

  const run = async () => {
    const phaseOne = await withWriteLock(async () => {
      const db = readDb();
      ensurePaymentCollections(db);
      ensurePaymentResilienceCollections(db);
      const payment = db.payments.find((item) => item.id === req.params.paymentId);
      if (!payment) {
        throw createHttpError(404, "Payment not found");
      }
      const order = db.orders.find((item) => item.id === payment.orderId);
      if (!order) {
        throw createHttpError(404, "Order not found");
      }
      if (!canAccessOrder(req, order)) {
        throw createHttpError(403, "Forbidden");
      }
      if (req.user.role !== "admin" && String(order.status || "").toLowerCase() !== "cancelled") {
        throw createHttpError(409, "Only cancelled customer orders can be refunded directly.");
      }
      const capturedAmount = Number(payment.amountCaptured || payment.amount || 0);
      const alreadyRefunded = Number(payment.amountRefunded || 0);
      const remainingRefundable = Math.max(0, Number((capturedAmount - alreadyRefunded).toFixed(2)));
      const requestedBodyAmount = req.body && req.body.amount !== undefined && req.body.amount !== null && String(req.body.amount).trim() !== ""
        ? Number(req.body.amount)
        : null;
      if (requestedBodyAmount !== null && (!Number.isFinite(requestedBodyAmount) || requestedBodyAmount <= 0)) {
        throw createHttpError(400, "Refund amount must be a positive INR value.");
      }
      const refundableStatus = payment.status === "captured" || payment.status === "partially_refunded";
      const amount = refundableStatus && remainingRefundable > 0
        ? Number(Math.min(requestedBodyAmount !== null ? requestedBodyAmount : remainingRefundable, remainingRefundable).toFixed(2))
        : 0;
      const needsGateway = payment.provider === "razorpay" && refundableStatus && amount > 0;
      if (needsGateway && !isRazorpayEnabled()) {
        throw createHttpError(503, "Razorpay refund is not configured on this backend.");
      }
      const gatewayPaymentId = String(payment && payment.metadata && payment.metadata.gatewayPaymentId ? payment.metadata.gatewayPaymentId : "").trim();
      if (needsGateway && !gatewayPaymentId) {
        throw createHttpError(409, "Gateway payment reference missing for refund.");
      }
      beginPaymentIntent(db, {
        key: idempotencyKey,
        operation: "refund",
        paymentId: payment.id,
        orderId: order.id,
        amount,
        currency: payment.currency || "INR",
        provider: payment.provider || "simulated",
        gatewayPaymentId
      });
      persistPaymentRouteMutation(db, ["paymentIdempotencyIntents"]);
      return {
        needsGateway,
        gatewayPaymentId,
        amount,
        paymentId: payment.id,
        orderId: order.id
      };
    });

    let gatewayRefundResult = null;
    if (phaseOne.needsGateway) {
      try {
        const gatewayRefund = await createRazorpayRefund(phaseOne.gatewayPaymentId, {
          amount: phaseOne.amount,
          idempotencyKey,
          notes: {
            internalOrderId: String(phaseOne.orderId || "").slice(0, 40),
            internalPaymentId: String(phaseOne.paymentId || "").slice(0, 40)
          }
        });
        gatewayRefundResult = mapRazorpayRefundEntity(gatewayRefund);
      } catch (error) {
        await withWriteLock(async () => {
          const db = readDb();
          ensurePaymentIdempotencyIntentCollection(db);
          failPaymentIntent(db, idempotencyKey, error);
          persistPaymentRouteMutation(db, ["paymentIdempotencyIntents"]);
        });
        return {
          status: error.status || 502,
          body: {
            message: error.message || "Unable to initiate gateway refund."
          }
        };
      }
    }

    return await withWriteLock(async () => {
      const currentDb = readDb();
      ensurePaymentCollections(currentDb);
      ensurePaymentResilienceCollections(currentDb);
      const currentPayment = currentDb.payments.find((item) => item.id === req.params.paymentId);
      if (!currentPayment) {
        throw createHttpError(404, "Payment not found");
      }
      const currentOrder = currentDb.orders.find((item) => item.id === currentPayment.orderId);
      if (!currentOrder) {
        throw createHttpError(404, "Order not found");
      }
      if (!canAccessOrder(req, currentOrder)) {
        throw createHttpError(403, "Forbidden");
      }
      if (req.user.role !== "admin" && String(currentOrder.status || "").toLowerCase() !== "cancelled") {
        throw createHttpError(409, "Only cancelled customer orders can be refunded directly.");
      }

      const result = refundPayment(currentDb, currentPayment, currentOrder, gatewayRefundResult
        ? {
          at: new Date().toISOString(),
          gatewayResult: gatewayRefundResult
        }
        : {});
      if (!result.ok) {
        failPaymentIntent(currentDb, idempotencyKey, new Error(result.message || "refund_failed"));
        persistPaymentRouteMutation(currentDb, ["paymentIdempotencyIntents"]);
        return {
          status: result.status || 400,
          body: {
            message: result.message || "Unable to refund payment.",
            payment: {
              ...currentPayment
            },
            order: withNormalizedOrderStatusHistory(currentOrder)
          }
        };
      }

      const gatewayRefundId = String(
        (currentPayment.metadata && currentPayment.metadata.gatewayRefundId)
        || (gatewayRefundResult && gatewayRefundResult.gatewayRefundId)
        || ""
      ).trim();
      completePaymentIntent(currentDb, idempotencyKey, {
        gatewayRefundId,
        gatewayPaymentId: phaseOne.gatewayPaymentId,
        responseStatus: 200
      });
      persistPaymentRouteMutation(currentDb, [
        "orders",
        "payments",
        "users",
        "giftCards",
        "giftCardRedemptions",
        "paymentSourceReservations",
        "paymentIdempotencyIntents"
      ]);
      return {
        status: 200,
        body: {
          message: result.message,
          ...currentPayment,
          order: withNormalizedOrderStatusHistory(currentOrder)
        }
      };
    });
  };

  try {
    const committed = await runIdempotentPaymentOperation(idempotencyKey, run);
    return res.status(committed.status).json(committed.body);
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.message || "Unable to refund payment."
    });
  }
});

router.post("/:paymentId/cancel", requireAuth, piiEncryption, requireAdminMfaIfAdmin, async (req, res) => {
  const idempotencyKey = resolveIdempotencyKey(req, `cancel:${String(req.params.paymentId || "").trim()}`);

  const run = async () => {
    const phaseOne = await withWriteLock(async () => {
      const db = readDb();
      ensurePaymentCollections(db);
      ensurePaymentResilienceCollections(db);
      const payment = db.payments.find((item) => item.id === req.params.paymentId);
      if (!payment) {
        throw createHttpError(404, "Payment not found");
      }
      const order = db.orders.find((item) => item.id === payment.orderId);
      if (!order) {
        throw createHttpError(404, "Order not found");
      }
      if (!canAccessOrder(req, order)) {
        throw createHttpError(403, "Forbidden");
      }
      if (String(order.status || "").toLowerCase() === "delivered") {
        throw createHttpError(400, "Delivered orders cannot be cancelled.");
      }
      if (String(order.status || "").toLowerCase() === "cancelled") {
        return {
          alreadyCancelled: true,
          status: 200,
          body: {
            message: "Order is already cancelled.",
            payment,
            order: withNormalizedOrderStatusHistory(order),
            notification: { skipped: true, reason: "already-cancelled" }
          }
        };
      }

      const latestPayment = getLatestPaymentForOrder(db, order.id) || payment;
      const needsGateway = Boolean(latestPayment && latestPayment.provider === "razorpay" && latestPayment.status === "captured");
      if (needsGateway && !isRazorpayEnabled()) {
        throw createHttpError(503, "Razorpay refund is not configured on this backend.");
      }
      const gatewayPaymentId = String(
        latestPayment && latestPayment.metadata && latestPayment.metadata.gatewayPaymentId
          ? latestPayment.metadata.gatewayPaymentId
          : ""
      ).trim();
      if (needsGateway && !gatewayPaymentId) {
        throw createHttpError(409, "Gateway payment reference missing for refund.");
      }
      const amount = Number((latestPayment && (latestPayment.amountCaptured || latestPayment.amount)) || payment.amount || 0);
      beginPaymentIntent(db, {
        key: idempotencyKey,
        operation: "cancel",
        paymentId: latestPayment ? latestPayment.id : payment.id,
        orderId: order.id,
        amount,
        currency: (latestPayment && latestPayment.currency) || payment.currency || "INR",
        provider: (latestPayment && latestPayment.provider) || payment.provider || "simulated",
        gatewayPaymentId
      });
      persistPaymentRouteMutation(db, ["paymentIdempotencyIntents"]);
      return {
        alreadyCancelled: false,
        needsGateway,
        gatewayPaymentId,
        amount,
        paymentId: payment.id,
        latestPaymentId: latestPayment ? latestPayment.id : payment.id,
        orderId: order.id
      };
    });

    if (phaseOne.alreadyCancelled) {
      return { status: phaseOne.status, body: phaseOne.body };
    }

    let refundGatewayResult = null;
    if (phaseOne.needsGateway) {
      try {
        const gatewayRefund = await createRazorpayRefund(phaseOne.gatewayPaymentId, {
          amount: phaseOne.amount,
          idempotencyKey,
          notes: {
            internalOrderId: String(phaseOne.orderId || "").slice(0, 40),
            internalPaymentId: String(phaseOne.latestPaymentId || "").slice(0, 40)
          }
        });
        refundGatewayResult = mapRazorpayRefundEntity(gatewayRefund);
      } catch (error) {
        await withWriteLock(async () => {
          const db = readDb();
          ensurePaymentIdempotencyIntentCollection(db);
          failPaymentIntent(db, idempotencyKey, error);
          persistPaymentRouteMutation(db, ["paymentIdempotencyIntents"]);
        });
        return {
          status: error.status || 502,
          body: {
            message: error.message || "Unable to cancel gateway payment."
          }
        };
      }
    }

    const committed = await withWriteLock(async () => {
      const currentDb = readDb();
      ensurePaymentCollections(currentDb);
      ensurePaymentResilienceCollections(currentDb);
      const currentPayment = currentDb.payments.find((item) => item.id === req.params.paymentId);
      if (!currentPayment) {
        throw createHttpError(404, "Payment not found");
      }
      const currentOrder = currentDb.orders.find((item) => item.id === currentPayment.orderId);
      if (!currentOrder) {
        throw createHttpError(404, "Order not found");
      }
      if (!canAccessOrder(req, currentOrder)) {
        throw createHttpError(403, "Forbidden");
      }
      if (String(currentOrder.status || "").toLowerCase() === "delivered") {
        throw createHttpError(400, "Delivered orders cannot be cancelled.");
      }
      if (String(currentOrder.status || "").toLowerCase() === "cancelled") {
        return {
          status: 200,
          body: {
            message: "Order is already cancelled.",
            payment: {
              ...currentPayment
            },
            order: withNormalizedOrderStatusHistory(currentOrder),
            notification: { skipped: true, reason: "already-cancelled" }
          }
        };
      }

      const latestPayment = getLatestPaymentForOrder(currentDb, currentOrder.id);
      if (
        latestPayment
        && latestPayment.provider === "razorpay"
        && latestPayment.status === "captured"
        && !refundGatewayResult
      ) {
        throw createHttpError(409, "Payment state changed during cancellation. Retry the cancellation request.");
      }

      const cancelledAt = new Date().toISOString();
      currentOrder.status = "cancelled";
      currentOrder.statusHistory = appendOrderStatusEvent(currentOrder, "cancelled", cancelledAt);
      releaseInventoryForOrder(currentDb, currentOrder, {
        reason: "payment-cancel",
        at: cancelledAt
      });
      const result = cancelOrderPayments(currentDb, currentOrder, {
        at: cancelledAt,
        refundGatewayResult
      });
      if (!result.ok) {
        failPaymentIntent(currentDb, idempotencyKey, new Error(result.message || "cancel_failed"));
        persistPaymentRouteMutation(currentDb, ["orders", "payments", "paymentIdempotencyIntents"]);
        return {
          status: result.status || 400,
          body: {
            message: result.message || "Unable to close payment.",
            payment: {
              ...currentPayment
            },
            order: withNormalizedOrderStatusHistory(currentOrder)
          }
        };
      }
      const outboxEntry = enqueueNotificationOutbox(currentDb, {
        orderId: currentOrder.id,
        eventKey: "cancelled",
        userId: currentOrder.userId,
        triggeredBy: "payment-cancel",
        triggeredFrom: "checkout"
      });
      const gatewayRefundId = String(
        (refundGatewayResult && refundGatewayResult.gatewayRefundId)
        || (result.payment && result.payment.metadata && result.payment.metadata.gatewayRefundId)
        || ""
      );
      completePaymentIntent(currentDb, idempotencyKey, {
        gatewayRefundId,
        gatewayPaymentId: phaseOne.gatewayPaymentId,
        responseStatus: 200
      });

      persistPaymentRouteMutation(currentDb, [
        "orders",
        "payments",
        "products",
        "orderNotifications",
        "paymentOutbox",
        "users",
        "giftCards",
        "giftCardRedemptions",
        "paymentSourceReservations",
        "paymentIdempotencyIntents"
      ]);
      return {
        status: 200,
        body: {
          message: result.message,
          payment: result.payment || { ...currentPayment },
          order: withNormalizedOrderStatusHistory(currentOrder),
          notification: outboxEntry
            ? { queued: true, outboxId: outboxEntry.id }
            : { skipped: true, reason: "notification-not-required" }
        },
        outboxId: outboxEntry ? outboxEntry.id : ""
      };
    });

    if (committed.outboxId) {
      try {
        committed.body.notification = await flushPaymentOutboxEntry(committed.outboxId);
      } catch (error) {
        committed.body.notification = {
          queued: true,
          outboxId: committed.outboxId,
          error: error.message || "notification-dispatch-failed"
        };
      }
    }
    return { status: committed.status, body: committed.body };
  };

  try {
    const committed = await runIdempotentPaymentOperation(idempotencyKey, run);
    return res.status(committed.status).json(committed.body);
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.message || "Unable to close payment."
    });
  }
});

module.exports = router;

