/* ==========================================================================
   ElectroMart - Phase 125 payment idempotency intents & notification outbox
   --------------------------------------------------------------------------
   Money-moving operations claim a durable idempotency intent *before* any
   external Razorpay call. Concurrent retries in the same process share one
   in-flight promise, and sequential retries reuse the stored response; the
   gateway also receives the intent key as a provider idempotency header.

   Email/SMS/WhatsApp notifications and payment captures are never awaited
   while the global DB write lock is held. A durable outbox record is written
   inside the lock, then dispatched and persisted in a short follow-up lock.
   ========================================================================== */
"use strict";

const { randomUUID } = require("crypto");
const dbModule = require("./db");
const { dispatchOrderStatusNotification } = require("./orderNotifications");

const inFlightPaymentOperations = new Map();
const inFlightOutboxEntries = new Map();

function readDb() {
  return dbModule.readDb();
}

function writeDb(db) {
  return dbModule.writeDb(db);
}

function withWriteLock(task) {
  return dbModule.withWriteLock(task);
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function ensurePaymentOutboxCollection(db) {
  if (!db || typeof db !== "object") {
    return [];
  }
  if (!Array.isArray(db.paymentOutbox)) {
    db.paymentOutbox = [];
  }
  return db.paymentOutbox;
}

function ensurePaymentIdempotencyIntentCollection(db) {
  if (!db || typeof db !== "object") {
    return [];
  }
  if (!Array.isArray(db.paymentIdempotencyIntents)) {
    db.paymentIdempotencyIntents = [];
  }
  return db.paymentIdempotencyIntents;
}

function resolveIdempotencyKey(req, fallback) {
  const bodyKey = req && req.body && typeof req.body === "object" ? req.body.idempotencyKey : "";
  const headerKey = req && req.headers
    ? (req.headers["x-idempotency-key"] || req.headers["idempotency-key"] || "")
    : "";
  const headerValue = Array.isArray(headerKey) ? headerKey[0] : headerKey;
  const raw = String(bodyKey || headerValue || "").trim();
  if (raw) {
    return raw.slice(0, 120);
  }
  return String(fallback || "").trim().slice(0, 120);
}

async function runIdempotentPaymentOperation(key, operation) {
  const normalizedKey = String(key || "").trim();
  if (!normalizedKey) {
    return await operation();
  }
  if (inFlightPaymentOperations.has(normalizedKey)) {
    return await inFlightPaymentOperations.get(normalizedKey);
  }
  const promise = (async () => await operation())();
  inFlightPaymentOperations.set(normalizedKey, promise);
  try {
    return await promise;
  } finally {
    if (inFlightPaymentOperations.get(normalizedKey) === promise) {
      inFlightPaymentOperations.delete(normalizedKey);
    }
  }
}

function findPaymentIntentByKey(db, key) {
  const intents = ensurePaymentIdempotencyIntentCollection(db);
  const normalizedKey = String(key || "").trim();
  return intents.find((item) => item && String(item.key || "") === normalizedKey) || null;
}

function beginPaymentIntent(db, details = {}) {
  const intents = ensurePaymentIdempotencyIntentCollection(db);
  const key = String(details.key || "").trim();
  const now = new Date().toISOString();
  let intent = findPaymentIntentByKey(db, key);
  if (intent && String(intent.status || "").toLowerCase() === "completed") {
    return { intent, completed: true };
  }
  if (intent) {
    intent.status = "in_progress";
    intent.attempts = Number(intent.attempts || 0) + 1;
    intent.updatedAt = now;
    if (details.operation) intent.operation = String(details.operation);
    if (details.paymentId) intent.paymentId = String(details.paymentId);
    if (details.orderId) intent.orderId = String(details.orderId);
    if (details.amount !== undefined && details.amount !== null) intent.amount = Number(details.amount);
    if (details.currency) intent.currency = String(details.currency).trim().toUpperCase();
    if (details.provider) intent.provider = String(details.provider).trim().toLowerCase();
    if (details.gatewayPaymentId) intent.gatewayPaymentId = String(details.gatewayPaymentId);
    return { intent, completed: false };
  }
  intent = {
    id: randomUUID(),
    key,
    operation: String(details.operation || "").trim(),
    paymentId: String(details.paymentId || "").trim(),
    orderId: String(details.orderId || "").trim(),
    amount: details.amount !== undefined && details.amount !== null ? Number(details.amount) : 0,
    currency: String(details.currency || "INR").trim().toUpperCase() || "INR",
    provider: String(details.provider || "").trim().toLowerCase(),
    gatewayPaymentId: String(details.gatewayPaymentId || "").trim(),
    gatewayRefundId: "",
    status: "in_progress",
    attempts: 1,
    responseStatus: 200,
    responseBody: null,
    lastError: "",
    createdAt: now,
    updatedAt: now,
    completedAt: ""
  };
  intents.push(intent);
  return { intent, completed: false };
}

function completePaymentIntent(db, key, patch = {}) {
  const intent = findPaymentIntentByKey(db, key);
  if (!intent) {
    return null;
  }
  const now = new Date().toISOString();
  intent.status = "completed";
  intent.updatedAt = now;
  intent.completedAt = now;
  intent.lastError = "";
  if (patch.gatewayRefundId !== undefined) intent.gatewayRefundId = String(patch.gatewayRefundId || "");
  if (patch.gatewayPaymentId !== undefined) intent.gatewayPaymentId = String(patch.gatewayPaymentId || "");
  if (patch.responseStatus !== undefined) intent.responseStatus = Number(patch.responseStatus) || 200;
  if (patch.responseBody !== undefined) intent.responseBody = patch.responseBody;
  return intent;
}

function failPaymentIntent(db, key, error) {
  const intent = findPaymentIntentByKey(db, key);
  if (!intent) {
    return null;
  }
  intent.status = "failed";
  intent.updatedAt = new Date().toISOString();
  intent.lastError = String(error && error.message ? error.message : error || "operation_failed").slice(0, 500);
  return intent;
}

function buildOutboxDedupeKey(orderId, eventKey) {
  return `${String(orderId || "").trim()}:${String(eventKey || "").trim().toLowerCase()}`;
}

function enqueueNotificationOutbox(db, params = {}) {
  const outbox = ensurePaymentOutboxCollection(db);
  const orderId = String(params.orderId || "").trim();
  const eventKey = String(params.eventKey || "").trim().toLowerCase();
  if (!orderId || !eventKey) {
    return null;
  }
  const dedupeKey = buildOutboxDedupeKey(orderId, eventKey);
  const existing = outbox.find((item) => item && String(item.dedupeKey || buildOutboxDedupeKey(item.orderId, item.eventKey)) === dedupeKey);
  if (existing) {
    if (existing.status !== "completed" && existing.status !== "skipped") {
      existing.status = "pending";
      existing.updatedAt = new Date().toISOString();
      if (params.triggeredBy) existing.triggeredBy = String(params.triggeredBy);
      if (params.triggeredFrom) existing.triggeredFrom = String(params.triggeredFrom);
    }
    return existing;
  }
  const now = new Date().toISOString();
  const record = {
    id: randomUUID(),
    dedupeKey,
    orderId,
    userId: String(params.userId || "").trim(),
    eventKey,
    triggeredBy: String(params.triggeredBy || "order-status-update"),
    triggeredFrom: String(params.triggeredFrom || "system"),
    status: "pending",
    attempts: 0,
    notification: null,
    lastError: "",
    createdAt: now,
    updatedAt: now,
    completedAt: ""
  };
  outbox.push(record);
  return record;
}

function cloneSnapshot(value) {
  try {
    return structuredClone(value);
  } catch (error) {
    return JSON.parse(JSON.stringify(value));
  }
}

function summarizeOutboxStatus(result) {
  if (!result) {
    return "skipped";
  }
  if (result.failed && !result.delivered) {
    return "failed";
  }
  if (result.delivered) {
    return "completed";
  }
  if (result.skipped) {
    return "skipped";
  }
  return "completed";
}

async function flushPaymentOutboxEntry(outboxId) {
  const normalizedId = String(outboxId || "").trim();
  if (!normalizedId) {
    return { skipped: true, reason: "missing-outbox-id" };
  }
  if (inFlightOutboxEntries.has(normalizedId)) {
    return await inFlightOutboxEntries.get(normalizedId);
  }
  const promise = (async () => {
    const initialDb = readDb();
    ensurePaymentOutboxCollection(initialDb);
    if (!Array.isArray(initialDb.orderNotifications)) {
      initialDb.orderNotifications = [];
    }
    const entry = initialDb.paymentOutbox.find((item) => item && item.id === normalizedId);
    if (!entry) {
      return { skipped: true, reason: "outbox-entry-not-found" };
    }
    if (entry.status === "completed" || entry.status === "skipped") {
      return entry.notification || { skipped: true, reason: `outbox-${entry.status}` };
    }
    const order = (initialDb.orders || []).find((item) => item && item.id === entry.orderId);
    if (!order) {
      await withWriteLock(async () => {
        const currentDb = readDb();
        ensurePaymentOutboxCollection(currentDb);
        const currentEntry = currentDb.paymentOutbox.find((item) => item && item.id === normalizedId);
        if (currentEntry) {
          currentEntry.status = "skipped";
          currentEntry.lastError = "order-not-found";
          currentEntry.updatedAt = new Date().toISOString();
          currentEntry.completedAt = currentEntry.updatedAt;
        }
        writeDb(currentDb);
      });
      return { skipped: true, reason: "order-not-found" };
    }

    const workDb = cloneSnapshot(initialDb);
    const workOrder = (workDb.orders || []).find((item) => item && item.id === entry.orderId);
    const maxAttemptsRaw = Number(process.env.PAYMENT_OUTBOX_MAX_ATTEMPTS || 2);
    const maxAttempts = Number.isFinite(maxAttemptsRaw) && maxAttemptsRaw > 0 ? Math.floor(maxAttemptsRaw) : 2;
    let attempts = 0;
    let result = null;
    let lastError = "";
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      attempts += 1;
      try {
        result = await dispatchOrderStatusNotification(workDb, workOrder, {
          eventKey: entry.eventKey,
          triggeredBy: entry.triggeredBy,
          triggeredFrom: entry.triggeredFrom
        });
        const status = summarizeOutboxStatus(result);
        if (status === "completed" || status === "skipped") {
          lastError = "";
          break;
        }
        lastError = String(result && result.reason ? result.reason : "notification-delivery-failed");
        if (attempt + 1 < maxAttempts) {
          await delay(10);
        }
      } catch (error) {
        lastError = String(error && error.message ? error.message : error || "notification-dispatch-failed");
        if (attempt + 1 < maxAttempts) {
          await delay(10);
        }
      }
    }

    const finalStatus = result ? summarizeOutboxStatus(result) : "failed";
    const persistedStatus = finalStatus;
    await withWriteLock(async () => {
      const currentDb = readDb();
      ensurePaymentOutboxCollection(currentDb);
      if (!Array.isArray(currentDb.orderNotifications)) {
        currentDb.orderNotifications = [];
      }
      const existingNotificationIds = new Set(currentDb.orderNotifications.map((item) => item && item.id).filter(Boolean));
      (workDb.orderNotifications || []).forEach((record) => {
        if (record && record.id && !existingNotificationIds.has(record.id)) {
          currentDb.orderNotifications.push(record);
          existingNotificationIds.add(record.id);
        }
      });
      const currentEntry = currentDb.paymentOutbox.find((item) => item && item.id === normalizedId);
      if (currentEntry) {
        currentEntry.attempts = Number(currentEntry.attempts || 0) + attempts;
        currentEntry.status = persistedStatus;
        currentEntry.notification = result || null;
        currentEntry.lastError = lastError;
        currentEntry.updatedAt = new Date().toISOString();
        currentEntry.completedAt = (persistedStatus === "completed" || persistedStatus === "skipped")
          ? currentEntry.updatedAt
          : "";
      }
      writeDb(currentDb);
    });

    return result || { failed: true, skipped: false, reason: lastError || "notification-delivery-failed" };
  })();
  inFlightOutboxEntries.set(normalizedId, promise);
  try {
    return await promise;
  } finally {
    if (inFlightOutboxEntries.get(normalizedId) === promise) {
      inFlightOutboxEntries.delete(normalizedId);
    }
  }
}

module.exports = {
  beginPaymentIntent,
  completePaymentIntent,
  ensurePaymentIdempotencyIntentCollection,
  ensurePaymentOutboxCollection,
  enqueueNotificationOutbox,
  failPaymentIntent,
  findPaymentIntentByKey,
  flushPaymentOutboxEntry,
  resolveIdempotencyKey,
  runIdempotentPaymentOperation
};
