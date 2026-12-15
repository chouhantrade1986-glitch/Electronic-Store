/* ==========================================================================
   ElectroMart — Phase 71 Smart Customer Trust Score
   --------------------------------------------------------------------------
   A transparent, risk-based 0–100 score that rewards reliable prepaid
   behaviour and penalises abusive cash-on-delivery cancellations and
   excessive returns.

   Scoring model (deterministic, auditable):
     • Baseline 70
     • +5 per clean, delivered prepaid order (max +30)
     • -15 per abusive COD cancellation
     • -15 per excessive return (more than the allowed free-return ratio)
     • -20 per confirmed fraud/failed-payment strike
     • Clamped to 0–100

   Policy outcomes:
     • Score < 40 → Cash on Delivery is disabled (prepaid only)
     • More than 3 rapid COD cancellations in 30 days → COD disabled
     • New / low-trust accounts and orders ≥ ₹10,000 or COD → step-up OTP
     • Trusted prepaid customers keep 1-Click frictionless checkout
   ========================================================================== */

const COD_TRUST_THRESHOLD = 40;
const RAPID_COD_CANCELLATION_LIMIT = 3;
const RAPID_COD_CANCELLATION_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const HIGH_VALUE_THRESHOLD = 10000;
const NEW_ACCOUNT_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const NEW_ACCOUNT_DELIVERED_ORDERS = 2;
const FREE_RETURN_RATIO = 0.3;
const BASELINE_SCORE = 70;

const TRUST_EVENT_LABELS = {
  clean_prepaid_delivery: "Clean prepaid delivery",
  clean_delivery: "Clean delivered order",
  cod_cancellation: "COD cancellation",
  abusive_cod_cancellation: "Abusive COD cancellation",
  excessive_return: "Excessive return",
  return_received: "Return received and verified",
  payment_failure: "Failed payment",
  fraud_strike: "Confirmed fraud strike",
  manual_adjustment: "Manual trust review adjustment"
};

function normalizeTrustEvent(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    id: String(source.id || ""),
    type: String(source.type || "manual_adjustment").trim().toLowerCase(),
    delta: Number.isFinite(Number(source.delta)) ? Number(source.delta) : 0,
    orderId: String(source.orderId || ""),
    reason: String(source.reason || ""),
    createdAt: String(source.createdAt || new Date().toISOString())
  };
}

function ensureTrustCollections(db) {
  if (!Array.isArray(db.trustScoreEvents)) db.trustScoreEvents = [];
  if (!db.trustScoreProfiles || typeof db.trustScoreProfiles !== "object") db.trustScoreProfiles = {};
  return db;
}

function eventsForUser(db, userId) {
  ensureTrustCollections(db);
  return db.trustScoreEvents
    .filter((event) => String(event.userId || "") === String(userId || ""))
    .map(normalizeTrustEvent);
}

function countRecentCodCancellations(db, userId, now) {
  return eventsForUser(db, userId).filter((event) => (
    (event.type === "cod_cancellation" || event.type === "abusive_cod_cancellation")
    && Date.parse(event.createdAt || 0) >= now - RAPID_COD_CANCELLATION_WINDOW_MS
  )).length;
}

function returnRatio(db, userId) {
  ensureTrustCollections(db);
  const orders = (Array.isArray(db.orders) ? db.orders : [])
    .filter((order) => String(order.userId || "") === String(userId || ""));
  const delivered = orders.filter((order) => String(order.status || "") === "delivered");
  if (delivered.length === 0) return 0;
  const cases = Array.isArray(db.afterSalesCases) ? db.afterSalesCases : [];
  const returnedOrderIds = new Set(
    cases
      .filter((caseItem) => (
        ["return", "refund", "exchange"].includes(String(caseItem.type || "").toLowerCase())
        && ["received", "refund_pending", "refunded", "closed", "approved", "pickup_scheduled", "in_transit"].includes(String(caseItem.status || "").toLowerCase())
      ))
      .map((caseItem) => String(caseItem.orderId || ""))
  );
  orders.forEach((order) => {
    if (String(order.returnStatus || "").toLowerCase() === "returned") {
      returnedOrderIds.add(String(order.id || ""));
    }
  });
  return returnedOrderIds.size / delivered.length;
}

/**
 * Compute the trust profile for a user from stored events and order history.
 */
function computeTrustProfile(db, userId, options = {}) {
  ensureTrustCollections(db);
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const user = (Array.isArray(db.users) ? db.users : [])
    .find((item) => String(item.id || "") === String(userId || "")) || null;
  const events = eventsForUser(db, userId);
  const orders = (Array.isArray(db.orders) ? db.orders : [])
    .filter((order) => String(order.userId || "") === String(userId || ""));

  let score = BASELINE_SCORE;
  const breakdown = [];

  events.forEach((event) => {
    if (event.type === "clean_prepaid_delivery" || event.type === "clean_delivery") {
      score += 5;
      breakdown.push({ type: event.type, delta: 5, at: event.createdAt, orderId: event.orderId });
      return;
    }
    if (event.type === "abusive_cod_cancellation" || event.type === "cod_cancellation") {
      score -= 15;
      breakdown.push({ type: event.type, delta: -15, at: event.createdAt, orderId: event.orderId });
      return;
    }
    if (event.type === "excessive_return" || event.type === "return_received") {
      score -= 15;
      breakdown.push({ type: event.type, delta: -15, at: event.createdAt, orderId: event.orderId });
      return;
    }
    if (event.type === "fraud_strike") {
      score -= 20;
      breakdown.push({ type: event.type, delta: -20, at: event.createdAt, orderId: event.orderId });
      return;
    }
    if (event.type === "payment_failure") {
      score -= 5;
      breakdown.push({ type: event.type, delta: -5, at: event.createdAt, orderId: event.orderId });
      return;
    }
    if (event.delta) {
      score += event.delta;
      breakdown.push({ type: event.type, delta: event.delta, at: event.createdAt, orderId: event.orderId });
    }
  });

  // Cap the positive delivery bonus so long histories cannot hide abuse.
  const positiveBonus = breakdown
    .filter((entry) => entry.delta > 0 && (entry.type === "clean_prepaid_delivery" || entry.type === "clean_delivery"))
    .reduce((sum, entry) => sum + entry.delta, 0);
  if (positiveBonus > 30) {
    score -= positiveBonus - 30;
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  const rapidCodCancellations = countRecentCodCancellations(db, userId, now);
  const ratio = returnRatio(db, userId);
  const deliveredCount = orders.filter((order) => String(order.status || "") === "delivered").length;
  const createdAt = user && user.createdAt ? Date.parse(user.createdAt) : NaN;
  const accountAgeMs = Number.isFinite(createdAt) ? now - createdAt : Number.POSITIVE_INFINITY;
  const isNewAccount = accountAgeMs < NEW_ACCOUNT_WINDOW_MS && deliveredCount < NEW_ACCOUNT_DELIVERED_ORDERS;

  const codDisabled = score < COD_TRUST_THRESHOLD || rapidCodCancellations > RAPID_COD_CANCELLATION_LIMIT;

  const tier = score >= 80 ? "trusted" : score >= 40 ? "standard" : "restricted";

  return {
    userId: String(userId || ""),
    score,
    tier,
    codDisabled,
    codDisabledReason: codDisabled
      ? rapidCodCancellations > RAPID_COD_CANCELLATION_LIMIT
        ? "Cash on Delivery is disabled after more than 3 rapid COD cancellations in 30 days."
        : "Cash on Delivery is disabled while the trust score is below 40."
      : "",
    rapidCodCancellations,
    deliveredOrders: deliveredCount,
    returnRatio: Number(ratio.toFixed(4)),
    excessiveReturns: ratio > FREE_RETURN_RATIO,
    isNewAccount,
    oneClickEligible: score >= 80 && !codDisabled,
    events: breakdown.slice(-20),
    eventLabels: TRUST_EVENT_LABELS,
    updatedAt: new Date(now).toISOString()
  };
}

function getTrustProfile(db, userId, options = {}) {
  return computeTrustProfile(db, userId, options);
}

function recordTrustEvent(db, userId, event = {}) {
  ensureTrustCollections(db);
  const type = String(event.type || "manual_adjustment").trim().toLowerCase();
  const normalized = normalizeTrustEvent({
    ...event,
    id: event.id || `${type}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    type,
    createdAt: event.createdAt || new Date().toISOString()
  });
  normalized.userId = String(userId || "");
  db.trustScoreEvents.push(normalized);
  db.trustScoreProfiles[String(userId || "")] = computeTrustProfile(db, userId, {
    now: Number.isFinite(event.now) ? event.now : Date.now()
  });
  return normalized;
}

/**
 * Decide whether an order needs a step-up OTP and whether COD must be blocked.
 */
function evaluateOrderGuardrails(db, userId, params = {}) {
  const profile = computeTrustProfile(db, userId, { now: params.now });
  const orderTotal = Math.max(0, Number(params.orderTotal) || 0);
  const paymentMethod = String(params.paymentMethod || "cod").trim().toLowerCase();
  const isCod = paymentMethod === "cod";
  const reasons = [];

  if (isCod && profile.codDisabled) reasons.push("cod-disabled");
  if (isCod) reasons.push("cod-step-up");
  if (orderTotal >= HIGH_VALUE_THRESHOLD) reasons.push("high-value");
  if (profile.isNewAccount) reasons.push("new-account");
  if (profile.tier === "restricted") reasons.push("low-trust");

  return {
    profile,
    orderTotal,
    paymentMethod,
    codBlocked: isCod && profile.codDisabled,
    codBlockedReason: profile.codDisabledReason,
    requiresOrderOtp: reasons.length > 0,
    reasons: [...new Set(reasons)],
    highValueThreshold: HIGH_VALUE_THRESHOLD
  };
}

function recordOrderOutcome(db, order, params = {}) {
  if (!order || !order.userId) return null;
  const status = String(params.status || order.status || "").trim().toLowerCase();
  const paymentMethod = String(order.paymentMethod || "").trim().toLowerCase();
  if (status === "delivered" && params.clean !== false) {
    return recordTrustEvent(db, order.userId, {
      type: paymentMethod === "cod" ? "clean_delivery" : "clean_prepaid_delivery",
      orderId: order.id,
      reason: "Delivered without abuse or dispute"
    });
  }
  if (status === "cancelled" && paymentMethod === "cod") {
    return recordTrustEvent(db, order.userId, {
      type: "abusive_cod_cancellation",
      orderId: order.id,
      reason: String(params.reason || "COD order cancelled")
    });
  }
  if (status === "returned") {
    return recordTrustEvent(db, order.userId, {
      type: "return_received",
      orderId: order.id,
      reason: String(params.reason || "Return received")
    });
  }
  return null;
}

module.exports = {
  BASELINE_SCORE,
  COD_TRUST_THRESHOLD,
  FREE_RETURN_RATIO,
  HIGH_VALUE_THRESHOLD,
  NEW_ACCOUNT_DELIVERED_ORDERS,
  NEW_ACCOUNT_WINDOW_MS,
  RAPID_COD_CANCELLATION_LIMIT,
  RAPID_COD_CANCELLATION_WINDOW_MS,
  TRUST_EVENT_LABELS,
  computeTrustProfile,
  ensureTrustCollections,
  evaluateOrderGuardrails,
  getTrustProfile,
  normalizeTrustEvent,
  recordOrderOutcome,
  recordTrustEvent
};
