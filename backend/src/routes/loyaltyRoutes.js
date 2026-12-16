/* ==========================================================================
   ElectroMart - Phase 85 loyalty points API
   --------------------------------------------------------------------------
   GET /api/loyalty/balance

   Authenticated shoppers can read only their own derived ledger summary.
   The response is never cached, and any attempt to name a foreign `userId`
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
  LOYALTY_EARN_RUPEES_PER_POINT,
  LOYALTY_MAX_REDEMPTION_SUBTOTAL_SHARE,
  LOYALTY_REDEMPTION_INR_PER_POINT,
  getLoyaltySummary
} = require("../lib/loyaltyLedger");

const router = express.Router();
const NO_STORE_VALUE = "no-store, no-cache, must-revalidate";

function sendBalance(res, req, userId) {
  res.setHeader("Cache-Control", NO_STORE_VALUE);
  const summary = getLoyaltySummary(readDb(), userId);
  return res.json({
    ok: true,
    userId,
    balance: summary.balance,
    pointsBalance: summary.balance,
    lifetimeEarned: summary.lifetimeEarned,
    redeemedPoints: summary.redeemedPoints,
    refundedPoints: summary.refundedPoints,
    netRedeemedPoints: summary.netRedeemedPoints,
    recentTransactions: summary.recentTransactions,
    history: summary.recentTransactions,
    transactions: summary.recentTransactions,
    economy: {
      earnRupeesPerPoint: LOYALTY_EARN_RUPEES_PER_POINT,
      redemptionInrPerPoint: LOYALTY_REDEMPTION_INR_PER_POINT,
      maxRedemptionSubtotalShare: LOYALTY_MAX_REDEMPTION_SUBTOTAL_SHARE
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
