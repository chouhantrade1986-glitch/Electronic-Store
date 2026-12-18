/* ==========================================================================
   ElectroMart - Phase 99 ElectroMart Coins API
   --------------------------------------------------------------------------
   GET /api/coins/balance

   Authenticated shoppers can read only their own derived Coins ledger summary.
   Responses are never cached and any attempt to name a foreign `userId`
   (query, body or path) is refused with 403 FORBIDDEN_RESOURCE_ACCESS.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const {
  buildForbiddenResourcePayload,
  findForeignIdentityClaim
} = require("../lib/resourceOwnership");
const {
  COINS_EARN_PERCENT,
  COINS_EARN_RATE,
  COINS_INR_PER_COIN,
  COINS_MAX_REDEMPTION_SUBTOTAL_SHARE,
  getCoinsSummary
} = require("../lib/coinsLedger");

const router = express.Router();
const NO_STORE_VALUE = "no-store, no-cache, must-revalidate";

// Safe in-memory fallback: if reading the JSON store fails, derive from the
// last known snapshot instead of ever touching db.json or db.json.bak.
let memoryDb = null;
function loadDb() {
  try {
    const db = readDb();
    memoryDb = db;
    return db;
  } catch (_) {
    if (!memoryDb) memoryDb = { coinsLedger: [] };
    return memoryDb;
  }
}

function sendBalance(res, req, userId) {
  res.setHeader("Cache-Control", NO_STORE_VALUE);
  const summary = getCoinsSummary(loadDb(), userId);
  return res.json({
    ok: true,
    userId,
    balance: summary.balance,
    coinsBalance: summary.balance,
    lifetimeEarned: summary.lifetimeEarned,
    redeemedCoins: summary.redeemedCoins,
    refundedCoins: summary.refundedCoins,
    netRedeemedCoins: summary.netRedeemedCoins,
    recentTransactions: summary.recentTransactions,
    history: summary.history,
    transactions: summary.transactions,
    economy: {
      earnRate: COINS_EARN_RATE,
      earnPercent: COINS_EARN_PERCENT,
      inrPerCoin: COINS_INR_PER_COIN,
      maxRedemptionSubtotalShare: COINS_MAX_REDEMPTION_SUBTOTAL_SHARE
    }
  });
}

router.get("/balance", requireAuth, (req, res) => {
  res.setHeader("Cache-Control", NO_STORE_VALUE);
  if (findForeignIdentityClaim(req)) {
    return res.status(403).json(buildForbiddenResourcePayload());
  }
  return sendBalance(res, req, req.user.id);
});

// Defensive IDOR surface: a path that names another user is always forbidden.
router.get("/balance/:userId", requireAuth, (req, res) => {
  res.setHeader("Cache-Control", NO_STORE_VALUE);
  const requestedUserId = String(req.params.userId || "").trim();
  if (!requestedUserId || requestedUserId !== String(req.user.id || "").trim()) {
    return res.status(403).json(buildForbiddenResourcePayload());
  }
  if (findForeignIdentityClaim(req)) {
    return res.status(403).json(buildForbiddenResourcePayload());
  }
  return sendBalance(res, req, req.user.id);
});

module.exports = router;
