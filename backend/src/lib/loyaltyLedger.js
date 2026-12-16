/* ==========================================================================
   ElectroMart - Phase 85 tamper-proof loyalty rewards ledger
   --------------------------------------------------------------------------
   All loyalty points live in one append-only collection: `db.loyaltyLedger`.
   A row is never edited or deleted; balance and lifetime totals are always
   derived by summing the signed `delta` values for the shopper.

     earn    +points   order delivered (idempotent per orderId)
     redeem  -points   points applied to a new order (atomic under write lock)
     refund  +points   redeemed points returned when that order is cancelled

   Economy (server authoritative):
     - 1 point earned per Rs 100 spent (rounded down).
     - 1 point redeems for Rs 1 off the order.
     - Redemption is capped at 20% of the order subtotal.
   ========================================================================== */
"use strict";

const { randomUUID } = require("crypto");

const LOYALTY_EARN_RUPEES_PER_POINT = 100;
const LOYALTY_REDEMPTION_INR_PER_POINT = 1;
const LOYALTY_MAX_REDEMPTION_SUBTOTAL_SHARE = 0.20;
const LOYALTY_INSUFFICIENT_CODE = "INSUFFICIENT_LOYALTY_POINTS";
const LOYALTY_REDEMPTION_LIMIT_CODE = "LOYALTY_REDEMPTION_LIMIT";
const LOYALTY_INVALID_POINTS_CODE = "INVALID_LOYALTY_POINTS";
const LOYALTY_LEDGER_COLLECTION = "loyaltyLedger";

function toFiniteNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function roundMoney(value) {
  return Math.round((toFiniteNumber(value, 0) + Number.EPSILON) * 100) / 100;
}

function normalizeUserId(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function normalizeOrderId(value) {
  return String(value === null || value === undefined ? "" : value).trim();
}

function toIsoDate(value) {
  const date = new Date(value || Date.now());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function ensureLoyaltyCollections(db) {
  if (!db || typeof db !== "object") {
    return [];
  }
  if (!Array.isArray(db.loyaltyLedger)) {
    db.loyaltyLedger = [];
  }
  return db.loyaltyLedger;
}

function calculateEarnedPoints(orderAmount) {
  const amount = Math.max(0, toFiniteNumber(orderAmount, 0));
  return Math.floor(amount / LOYALTY_EARN_RUPEES_PER_POINT);
}

function calculateLoyaltyDiscount(points) {
  const numeric = toFiniteNumber(points, 0);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  return roundMoney(Math.floor(numeric) * LOYALTY_REDEMPTION_INR_PER_POINT);
}

function calculateMaxRedeemablePoints(subtotal) {
  const amount = Math.max(0, toFiniteNumber(subtotal, 0));
  const valueCap = amount * LOYALTY_MAX_REDEMPTION_SUBTOTAL_SHARE;
  return Math.max(0, Math.floor(valueCap / LOYALTY_REDEMPTION_INR_PER_POINT));
}

function listUserLedger(db, userId) {
  const ownerId = normalizeUserId(userId);
  if (!ownerId) {
    return [];
  }
  const ledger = ensureLoyaltyCollections(db);
  return ledger
    .filter((entry) => entry && normalizeUserId(entry.userId) === ownerId)
    .slice()
    .sort((left, right) => {
      const timeDiff = new Date(right.createdAt || 0).getTime() - new Date(left.createdAt || 0).getTime();
      if (timeDiff !== 0) return timeDiff;
      return String(right.id || "").localeCompare(String(left.id || ""));
    });
}

function publicLedgerEntry(entry) {
  return {
    id: String(entry.id || ""),
    type: String(entry.type || ""),
    points: Math.abs(toFiniteNumber(entry.points, 0)),
    delta: toFiniteNumber(entry.delta, 0),
    orderId: String(entry.orderId || ""),
    reason: String(entry.reason || ""),
    orderTotal: entry.orderTotal === undefined ? undefined : roundMoney(entry.orderTotal),
    createdAt: String(entry.createdAt || "")
  };
}

function getLoyaltyBalance(db, userId) {
  const entries = listUserLedger(db, userId);
  return entries.reduce((sum, entry) => sum + toFiniteNumber(entry.delta, 0), 0);
}

function getLoyaltySummary(db, userId, options = {}) {
  const entries = listUserLedger(db, userId);
  let balance = 0;
  let lifetimeEarned = 0;
  let redeemedPoints = 0;
  let refundedPoints = 0;

  entries.forEach((entry) => {
    const delta = toFiniteNumber(entry.delta, 0);
    const points = Math.abs(toFiniteNumber(entry.points, delta));
    balance += delta;
    if (entry.type === "earn") {
      lifetimeEarned += points;
    } else if (entry.type === "redeem") {
      redeemedPoints += points;
    } else if (entry.type === "refund") {
      refundedPoints += points;
    }
  });

  const limit = Number.isInteger(Number(options.limit)) && Number(options.limit) > 0
    ? Math.min(100, Number(options.limit))
    : 20;
  const recentTransactions = entries.slice(0, limit).map(publicLedgerEntry);

  return {
    balance: Math.round(balance),
    lifetimeEarned: Math.round(lifetimeEarned),
    redeemedPoints: Math.round(redeemedPoints),
    refundedPoints: Math.round(refundedPoints),
    netRedeemedPoints: Math.max(0, Math.round(redeemedPoints - refundedPoints)),
    recentTransactions,
    history: recentTransactions
  };
}

/**
 * Pure validation against the current ledger snapshot. The caller must hold
 * the global write lock around the matching append so the balance cannot be
 * spent twice.
 */
function validateLoyaltyRedemption(db, params = {}) {
  const userId = normalizeUserId(params.userId);
  const requested = toFiniteNumber(params.points, NaN);
  if (!userId || !Number.isFinite(requested) || !Number.isInteger(requested) || requested < 0) {
    return {
      ok: false,
      status: 400,
      code: LOYALTY_INVALID_POINTS_CODE,
      message: "Enter a whole number of loyalty points to redeem.",
      requestedPoints: Number.isFinite(requested) ? requested : 0
    };
  }
  if (requested === 0) {
    return {
      ok: true,
      points: 0,
      discount: 0,
      balance: getLoyaltyBalance(db, userId),
      balanceAfter: getLoyaltyBalance(db, userId),
      maxRedeemablePoints: calculateMaxRedeemablePoints(params.subtotal)
    };
  }

  const balance = getLoyaltyBalance(db, userId);
  if (requested > balance) {
    return {
      ok: false,
      status: 400,
      code: LOYALTY_INSUFFICIENT_CODE,
      message: "You do not have enough loyalty points for this redemption.",
      balance,
      requestedPoints: requested,
      shortfall: requested - balance
    };
  }

  const maxRedeemablePoints = calculateMaxRedeemablePoints(params.subtotal);
  if (requested > maxRedeemablePoints) {
    return {
      ok: false,
      status: 400,
      code: LOYALTY_REDEMPTION_LIMIT_CODE,
      message: "Loyalty points can cover up to 20% of the order subtotal.",
      maxRedeemablePoints,
      requestedPoints: requested,
      balance
    };
  }

  const discount = calculateLoyaltyDiscount(requested);
  return {
    ok: true,
    points: requested,
    discount,
    balance,
    balanceAfter: balance - requested,
    maxRedeemablePoints
  };
}

function appendLoyaltyEntry(db, entry) {
  const ledger = ensureLoyaltyCollections(db);
  const normalized = {
    id: String(entry.id || randomUUID()),
    userId: normalizeUserId(entry.userId),
    orderId: normalizeOrderId(entry.orderId),
    type: String(entry.type || ""),
    points: Math.abs(toFiniteNumber(entry.points, 0)),
    delta: toFiniteNumber(entry.delta, 0),
    reason: String(entry.reason || ""),
    idempotencyKey: String(entry.idempotencyKey || ""),
    createdAt: toIsoDate(entry.createdAt),
    ...(entry.orderTotal !== undefined ? { orderTotal: roundMoney(entry.orderTotal) } : {})
  };
  ledger.push(normalized);
  return normalized;
}

function findOrderEntry(db, orderId, type) {
  const normalizedOrderId = normalizeOrderId(orderId);
  if (!normalizedOrderId) {
    return null;
  }
  return ensureLoyaltyCollections(db).find((entry) =>
    entry
    && String(entry.type || "") === type
    && normalizeOrderId(entry.orderId) === normalizedOrderId
  ) || null;
}

/**
 * Deduct redeemed points for a brand new order. Caller holds the write lock.
 * Idempotent for a repeated call for the same orderId.
 */
function redeemLoyaltyPointsForOrder(db, params = {}) {
  const userId = normalizeUserId(params.userId);
  const orderId = normalizeOrderId(params.orderId);
  if (!userId || !orderId) {
    return {
      ok: false,
      status: 400,
      code: LOYALTY_INVALID_POINTS_CODE,
      message: "Unable to apply loyalty points to this order."
    };
  }

  const existing = findOrderEntry(db, orderId, "redeem");
  if (existing) {
    return {
      ok: true,
      redeemed: false,
      duplicate: true,
      points: existing.points,
      discount: calculateLoyaltyDiscount(existing.points),
      entry: existing,
      balanceAfter: getLoyaltyBalance(db, userId)
    };
  }

  const validation = validateLoyaltyRedemption(db, {
    userId,
    points: params.points,
    subtotal: params.subtotal
  });
  if (!validation.ok) {
    return validation;
  }
  if (validation.points === 0) {
    return {
      ok: true,
      redeemed: false,
      points: 0,
      discount: 0,
      entry: null,
      balanceAfter: validation.balance
    };
  }

  const entry = appendLoyaltyEntry(db, {
    userId,
    orderId,
    type: "redeem",
    points: validation.points,
    delta: -validation.points,
    reason: "order_redemption",
    idempotencyKey: `loyalty:redeem:${orderId}`,
    createdAt: params.at
  });

  return {
    ok: true,
    redeemed: true,
    points: validation.points,
    discount: validation.discount,
    entry,
    balanceAfter: validation.balance - validation.points
  };
}

/**
 * Credit earned points exactly once when an order first reaches Delivered.
 * Returns duplicate: true on every later call for the same orderId.
 */
function creditLoyaltyForDeliveredOrder(db, order, options = {}) {
  if (!order || typeof order !== "object") {
    return { ok: false, credited: false, duplicate: false, points: 0, reason: "missing-order" };
  }
  const orderId = normalizeOrderId(order.id);
  const userId = normalizeUserId(order.userId);
  if (!orderId || !userId) {
    return { ok: false, credited: false, duplicate: false, points: 0, reason: "missing-owner" };
  }
  if (String(order.status || "").trim().toLowerCase() !== "delivered") {
    return { ok: false, credited: false, duplicate: false, points: 0, reason: "not-delivered" };
  }

  const existing = findOrderEntry(db, orderId, "earn");
  if (existing) {
    return {
      ok: true,
      credited: false,
      duplicate: true,
      points: 0,
      existingPoints: existing.points,
      entry: existing,
      balance: getLoyaltyBalance(db, userId)
    };
  }

  const orderAmount = order.total !== undefined && order.total !== null
    ? order.total
    : order.subtotal;
  const points = calculateEarnedPoints(orderAmount);
  if (points <= 0) {
    return {
      ok: true,
      credited: false,
      duplicate: false,
      points: 0,
      reason: "below-minimum",
      balance: getLoyaltyBalance(db, userId)
    };
  }

  const entry = appendLoyaltyEntry(db, {
    userId,
    orderId,
    type: "earn",
    points,
    delta: points,
    reason: "order_delivered",
    idempotencyKey: `loyalty:earn:${orderId}`,
    createdAt: options.at,
    orderTotal: roundMoney(orderAmount)
  });

  return {
    ok: true,
    credited: true,
    duplicate: false,
    points,
    entry,
    balance: getLoyaltyBalance(db, userId)
  };
}

/**
 * Return every redeemed point for a cancelled order exactly once.
 */
function refundLoyaltyForCancelledOrder(db, order, options = {}) {
  if (!order || typeof order !== "object") {
    return { ok: false, refunded: false, duplicate: false, points: 0, reason: "missing-order" };
  }
  const orderId = normalizeOrderId(order.id);
  const userId = normalizeUserId(order.userId);
  if (!orderId || !userId) {
    return { ok: false, refunded: false, duplicate: false, points: 0, reason: "missing-owner" };
  }

  const existingRefund = findOrderEntry(db, orderId, "refund");
  if (existingRefund) {
    return {
      ok: true,
      refunded: false,
      duplicate: true,
      points: 0,
      existingPoints: existingRefund.points,
      entry: existingRefund,
      balance: getLoyaltyBalance(db, userId)
    };
  }

  const redeemedEntries = ensureLoyaltyCollections(db).filter((entry) =>
    entry
    && String(entry.type || "") === "redeem"
    && normalizeOrderId(entry.orderId) === orderId
    && normalizeUserId(entry.userId) === userId
  );
  if (redeemedEntries.length === 0) {
    return {
      ok: true,
      refunded: false,
      duplicate: false,
      points: 0,
      reason: "no-redemption",
      balance: getLoyaltyBalance(db, userId)
    };
  }

  const totalPoints = redeemedEntries.reduce((sum, entry) => sum + Math.abs(toFiniteNumber(entry.points, 0)), 0);
  const entry = appendLoyaltyEntry(db, {
    userId,
    orderId,
    type: "refund",
    points: totalPoints,
    delta: totalPoints,
    reason: "order_cancelled_refund",
    idempotencyKey: `loyalty:refund:${orderId}`,
    createdAt: options.at
  });

  return {
    ok: true,
    refunded: true,
    duplicate: false,
    points: totalPoints,
    entry,
    balance: getLoyaltyBalance(db, userId)
  };
}

module.exports = {
  LOYALTY_EARN_RUPEES_PER_POINT,
  LOYALTY_INSUFFICIENT_CODE,
  LOYALTY_INVALID_POINTS_CODE,
  LOYALTY_LEDGER_COLLECTION,
  LOYALTY_MAX_REDEMPTION_SUBTOTAL_SHARE,
  LOYALTY_REDEMPTION_INR_PER_POINT,
  LOYALTY_REDEMPTION_LIMIT_CODE,
  appendLoyaltyEntry,
  calculateEarnedPoints,
  calculateLoyaltyDiscount,
  calculateMaxRedeemablePoints,
  creditLoyaltyForDeliveredOrder,
  ensureLoyaltyCollections,
  getLoyaltyBalance,
  getLoyaltySummary,
  listUserLedger,
  publicLedgerEntry,
  redeemLoyaltyPointsForOrder,
  refundLoyaltyForCancelledOrder,
  roundMoney,
  validateLoyaltyRedemption
};
