/* ==========================================================================
   ElectroMart - Phase 99 ElectroMart Coins ledger
   --------------------------------------------------------------------------
   ElectroMart Coins are an append-only rewards ledger stored separately from
   the Phase 85 loyalty points ledger so both programmes can coexist without
   changing any existing loyalty rules.

     earn    +coins   delivered order: 2% of order value back in Coins
     redeem  -coins   Coins applied at checkout (1 Coin = Rs 1)
     refund  +coins   Coins returned when that order is cancelled

   Economy (server authoritative):
     - 2% back in Coins on delivered purchases (rounded down to whole Coins).
     - 1 Coin = Rs 1 off the order.
     - Redemption is capped at 10% of the order subtotal.
   ========================================================================== */
"use strict";

const { randomUUID } = require("crypto");

const AFTER_SALES_REFUND_REASON = "after_sales_refund";
const COINS_LEDGER_COLLECTION = "coinsLedger";
const COINS_EARN_RATE = 0.02;
const COINS_EARN_PERCENT = 2;
const COINS_INR_PER_COIN = 1;
const COINS_MAX_REDEMPTION_SUBTOTAL_SHARE = 0.10;
const COINS_INVALID_CODE = "INVALID_COINS";
const COINS_INSUFFICIENT_CODE = "INSUFFICIENT_COINS";
const COINS_REDEMPTION_LIMIT_CODE = "COINS_REDEMPTION_LIMIT";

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

function ensureCoinsCollections(db) {
  if (!db || typeof db !== "object") {
    return [];
  }
  if (!Array.isArray(db.coinsLedger)) {
    db.coinsLedger = [];
  }
  return db.coinsLedger;
}

function calculateEarnedCoins(orderAmount) {
  const amount = Math.max(0, toFiniteNumber(orderAmount, 0));
  return Math.floor(amount * COINS_EARN_RATE);
}

function calculateCoinsDiscount(coins) {
  const numeric = toFiniteNumber(coins, 0);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  return roundMoney(Math.floor(numeric) * COINS_INR_PER_COIN);
}

function calculateMaxRedeemableCoins(subtotal) {
  const amount = Math.max(0, toFiniteNumber(subtotal, 0));
  const valueCap = amount * COINS_MAX_REDEMPTION_SUBTOTAL_SHARE;
  return Math.max(0, Math.floor(valueCap / COINS_INR_PER_COIN));
}

function listUserCoinEntries(db, userId) {
  const ownerId = normalizeUserId(userId);
  if (!ownerId) {
    return [];
  }
  const ledger = ensureCoinsCollections(db);
  return ledger
    .filter((entry) => entry && normalizeUserId(entry.userId) === ownerId)
    .slice()
    .sort((left, right) => {
      const timeDiff = new Date(right.createdAt || 0).getTime() - new Date(left.createdAt || 0).getTime();
      if (timeDiff !== 0) return timeDiff;
      return String(right.id || "").localeCompare(String(left.id || ""));
    });
}

function publicCoinEntry(entry) {
  return {
    id: String(entry.id || ""),
    type: String(entry.type || ""),
    coins: Math.abs(toFiniteNumber(entry.coins, 0)),
    delta: toFiniteNumber(entry.delta, 0),
    orderId: String(entry.orderId || ""),
    reason: String(entry.reason || ""),
    ...(entry.caseId ? { caseId: String(entry.caseId) } : {}),
    orderTotal: entry.orderTotal === undefined ? undefined : roundMoney(entry.orderTotal),
    createdAt: String(entry.createdAt || "")
  };
}

function getCoinsBalance(db, userId) {
  const entries = listUserCoinEntries(db, userId);
  return entries.reduce((sum, entry) => sum + toFiniteNumber(entry.delta, 0), 0);
}

function getCoinsSummary(db, userId, options = {}) {
  const entries = listUserCoinEntries(db, userId);
  let balance = 0;
  let lifetimeEarned = 0;
  let redeemedCoins = 0;
  let refundedCoins = 0;

  entries.forEach((entry) => {
    const delta = toFiniteNumber(entry.delta, 0);
    const coins = Math.abs(toFiniteNumber(entry.coins, delta));
    balance += delta;
    if (entry.type === "earn") {
      lifetimeEarned += coins;
    } else if (entry.type === "redeem") {
      redeemedCoins += coins;
    } else if (entry.type === "refund") {
      refundedCoins += coins;
    }
  });

  const limit = Number.isInteger(Number(options.limit)) && Number(options.limit) > 0
    ? Math.min(100, Number(options.limit))
    : 25;
  const recentTransactions = entries.slice(0, limit).map(publicCoinEntry);

  return {
    balance: Math.round(balance),
    lifetimeEarned: Math.round(lifetimeEarned),
    redeemedCoins: Math.round(redeemedCoins),
    refundedCoins: Math.round(refundedCoins),
    netRedeemedCoins: Math.max(0, Math.round(redeemedCoins - refundedCoins)),
    recentTransactions,
    history: recentTransactions,
    transactions: recentTransactions
  };
}

function validateCoinRedemption(db, params = {}) {
  const userId = normalizeUserId(params.userId);
  const requested = toFiniteNumber(params.coins, NaN);
  if (!userId || !Number.isFinite(requested) || !Number.isInteger(requested) || requested < 0) {
    return {
      ok: false,
      status: 400,
      code: COINS_INVALID_CODE,
      message: "Enter a whole number of ElectroMart Coins to redeem.",
      requestedCoins: Number.isFinite(requested) ? requested : 0
    };
  }
  if (requested === 0) {
    return {
      ok: true,
      coins: 0,
      discount: 0,
      balance: getCoinsBalance(db, userId),
      balanceAfter: getCoinsBalance(db, userId),
      maxRedeemableCoins: calculateMaxRedeemableCoins(params.subtotal)
    };
  }

  const balance = getCoinsBalance(db, userId);
  if (requested > balance) {
    return {
      ok: false,
      status: 400,
      code: COINS_INSUFFICIENT_CODE,
      message: "You do not have enough ElectroMart Coins for this redemption.",
      balance,
      requestedCoins: requested,
      shortfall: requested - balance
    };
  }

  const maxRedeemableCoins = calculateMaxRedeemableCoins(params.subtotal);
  if (requested > maxRedeemableCoins) {
    return {
      ok: false,
      status: 400,
      code: COINS_REDEMPTION_LIMIT_CODE,
      message: "ElectroMart Coins can cover up to 10% of the order subtotal.",
      maxRedeemableCoins,
      requestedCoins: requested,
      balance
    };
  }

  const discount = calculateCoinsDiscount(requested);
  return {
    ok: true,
    coins: requested,
    discount,
    balance,
    balanceAfter: balance - requested,
    maxRedeemableCoins
  };
}

function appendCoinEntry(db, entry) {
  const ledger = ensureCoinsCollections(db);
  const normalized = {
    id: String(entry.id || randomUUID()),
    userId: normalizeUserId(entry.userId),
    orderId: normalizeOrderId(entry.orderId),
    type: String(entry.type || ""),
    coins: Math.abs(toFiniteNumber(entry.coins, 0)),
    delta: toFiniteNumber(entry.delta, 0),
    reason: String(entry.reason || ""),
    idempotencyKey: String(entry.idempotencyKey || ""),
    ...(entry.caseId ? { caseId: String(entry.caseId) } : {}),
    createdAt: toIsoDate(entry.createdAt),
    ...(entry.orderTotal !== undefined ? { orderTotal: roundMoney(entry.orderTotal) } : {})
  };
  ledger.push(normalized);
  return normalized;
}

function findOrderCoinEntry(db, orderId, type) {
  const normalizedOrderId = normalizeOrderId(orderId);
  if (!normalizedOrderId) {
    return null;
  }
  return ensureCoinsCollections(db).find((entry) =>
    entry
    && String(entry.type || "") === type
    && normalizeOrderId(entry.orderId) === normalizedOrderId
  ) || null;
}

function redeemCoinsForOrder(db, params = {}) {
  const userId = normalizeUserId(params.userId);
  const orderId = normalizeOrderId(params.orderId);
  if (!userId || !orderId) {
    return {
      ok: false,
      status: 400,
      code: COINS_INVALID_CODE,
      message: "Unable to apply ElectroMart Coins to this order."
    };
  }

  const existing = findOrderCoinEntry(db, orderId, "redeem");
  if (existing) {
    return {
      ok: true,
      redeemed: false,
      duplicate: true,
      coins: existing.coins,
      discount: calculateCoinsDiscount(existing.coins),
      entry: existing,
      balanceAfter: getCoinsBalance(db, userId)
    };
  }

  const validation = validateCoinRedemption(db, {
    userId,
    coins: params.coins,
    subtotal: params.subtotal
  });
  if (!validation.ok) {
    return validation;
  }
  if (validation.coins === 0) {
    return {
      ok: true,
      redeemed: false,
      coins: 0,
      discount: 0,
      entry: null,
      balanceAfter: validation.balance
    };
  }

  const entry = appendCoinEntry(db, {
    userId,
    orderId,
    type: "redeem",
    coins: validation.coins,
    delta: -validation.coins,
    reason: "checkout_redemption",
    idempotencyKey: `coins:redeem:${orderId}`,
    createdAt: params.at
  });

  return {
    ok: true,
    redeemed: true,
    coins: validation.coins,
    discount: validation.discount,
    entry,
    balanceAfter: validation.balance - validation.coins
  };
}

function creditCoinsForDeliveredOrder(db, order, options = {}) {
  if (!order || typeof order !== "object") {
    return { ok: false, credited: false, duplicate: false, coins: 0, reason: "missing-order" };
  }
  const orderId = normalizeOrderId(order.id);
  const userId = normalizeUserId(order.userId);
  if (!orderId || !userId) {
    return { ok: false, credited: false, duplicate: false, coins: 0, reason: "missing-owner" };
  }
  if (String(order.status || "").trim().toLowerCase() !== "delivered") {
    return { ok: false, credited: false, duplicate: false, coins: 0, reason: "not-delivered" };
  }

  const existing = findOrderCoinEntry(db, orderId, "earn");
  if (existing) {
    return {
      ok: true,
      credited: false,
      duplicate: true,
      coins: 0,
      existingCoins: existing.coins,
      entry: existing,
      balance: getCoinsBalance(db, userId)
    };
  }

  const orderAmount = order.total !== undefined && order.total !== null
    ? order.total
    : order.subtotal;
  const coins = calculateEarnedCoins(orderAmount);
  if (coins <= 0) {
    return {
      ok: true,
      credited: false,
      duplicate: false,
      coins: 0,
      reason: "below-minimum",
      balance: getCoinsBalance(db, userId)
    };
  }

  const entry = appendCoinEntry(db, {
    userId,
    orderId,
    type: "earn",
    coins,
    delta: coins,
    reason: "order_delivered",
    idempotencyKey: `coins:earn:${orderId}`,
    createdAt: options.at,
    orderTotal: roundMoney(orderAmount)
  });

  return {
    ok: true,
    credited: true,
    duplicate: false,
    coins,
    entry,
    balance: getCoinsBalance(db, userId)
  };
}

function refundCoinsForCancelledOrder(db, order, options = {}) {
  if (!order || typeof order !== "object") {
    return { ok: false, refunded: false, duplicate: false, coins: 0, reason: "missing-order" };
  }
  const orderId = normalizeOrderId(order.id);
  const userId = normalizeUserId(order.userId);
  if (!orderId || !userId) {
    return { ok: false, refunded: false, duplicate: false, coins: 0, reason: "missing-owner" };
  }

  const existingRefund = findOrderCoinEntry(db, orderId, "refund");
  if (existingRefund) {
    return {
      ok: true,
      refunded: false,
      duplicate: true,
      coins: 0,
      existingCoins: existingRefund.coins,
      entry: existingRefund,
      balance: getCoinsBalance(db, userId)
    };
  }

  const redeemedEntries = ensureCoinsCollections(db).filter((entry) =>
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
      coins: 0,
      reason: "no-redemption",
      balance: getCoinsBalance(db, userId)
    };
  }

  const totalCoins = redeemedEntries.reduce((sum, entry) => sum + Math.abs(toFiniteNumber(entry.coins, 0)), 0);
  const entry = appendCoinEntry(db, {
    userId,
    orderId,
    type: "refund",
    coins: totalCoins,
    delta: totalCoins,
    reason: "order_cancelled_refund",
    idempotencyKey: `coins:refund:${orderId}`,
    createdAt: options.at
  });

  return {
    ok: true,
    refunded: true,
    duplicate: false,
    coins: totalCoins,
    entry,
    balance: getCoinsBalance(db, userId)
  };
}

/**
 * Phase 108 - Idempotent after-sales refund settlement into ElectroMart Coins.
 * 1 Coin = Rs 1, so the refund amount is floored to whole Coins. The ledger row
 * is keyed by the after-sales case id (and the order id) so retries or a second
 * case for the same order can never double-credit the account.
 */
function creditCoinsForAfterSalesRefund(db, params = {}) {
  const userId = normalizeUserId(params.userId);
  const orderId = normalizeOrderId(params.orderId);
  const caseId = String(params.caseId || "").trim();
  if (!userId || !orderId || !caseId) {
    return {
      ok: false,
      status: 400,
      message: "ElectroMart Coins refund requires a valid case, order and account."
    };
  }

  const rawAmount = toFiniteNumber(params.amount, 0);
  const coins = Math.max(0, Math.floor(rawAmount));
  if (!Number.isFinite(rawAmount) || coins <= 0) {
    return {
      ok: false,
      status: 400,
      message: "Refund amount is too small to credit ElectroMart Coins."
    };
  }

  const idempotencyKey = `coins:after_sales_refund:${caseId}`;
  const existing = ensureCoinsCollections(db).find((entry) =>
    entry
    && (
      String(entry.idempotencyKey || "") === idempotencyKey
      || (
        String(entry.reason || "") === AFTER_SALES_REFUND_REASON
        && normalizeOrderId(entry.orderId) === orderId
      )
    )
  );
  if (existing) {
    return {
      ok: true,
      credited: false,
      duplicate: true,
      coins: Math.abs(toFiniteNumber(existing.coins, 0)),
      existingCoins: Math.abs(toFiniteNumber(existing.coins, 0)),
      entry: existing,
      balance: getCoinsBalance(db, userId)
    };
  }

  const entry = appendCoinEntry(db, {
    userId,
    orderId,
    caseId,
    type: "refund",
    coins,
    delta: coins,
    reason: AFTER_SALES_REFUND_REASON,
    idempotencyKey,
    createdAt: params.at
  });

  return {
    ok: true,
    credited: true,
    duplicate: false,
    coins,
    entry,
    balance: getCoinsBalance(db, userId)
  };
}

module.exports = {
  AFTER_SALES_REFUND_REASON,
  COINS_EARN_PERCENT,
  COINS_EARN_RATE,
  COINS_INR_PER_COIN,
  COINS_INSUFFICIENT_CODE,
  COINS_INVALID_CODE,
  COINS_LEDGER_COLLECTION,
  COINS_MAX_REDEMPTION_SUBTOTAL_SHARE,
  COINS_REDEMPTION_LIMIT_CODE,
  appendCoinEntry,
  calculateCoinsDiscount,
  calculateEarnedCoins,
  calculateMaxRedeemableCoins,
  creditCoinsForAfterSalesRefund,
  creditCoinsForDeliveredOrder,
  ensureCoinsCollections,
  getCoinsBalance,
  getCoinsSummary,
  listUserCoinEntries,
  publicCoinEntry,
  redeemCoinsForOrder,
  refundCoinsForCancelledOrder,
  roundMoney,
  validateCoinRedemption
};
