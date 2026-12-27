/* ==========================================================================
   ElectroMart - Phase 121 Seller Central referral & payout ledger routes
   --------------------------------------------------------------------------
   Mounted at /api/admin/referrals. Admin + step-up 2FA gated. Exposes the
   referral/payout ledger summary with attributed order value and INR (₹)
   payouts, records an audit entry for every ledger view/settings change and
   supports bounded referral programme settings updates.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const {
  requireAdmin,
  requireAdminTwoFactorSession,
  requireAuth
} = require("../middleware/authMiddleware");
const piiEncryption = require("../middleware/piiEncryption");
const {
  appendAdminAuditEntry,
  ensureAdminAuditTrailCollection
} = require("../lib/adminAuditTrail");
const {
  buildReferralAdminSummary,
  ensureReferralCollections,
  updateReferralSettings
} = require("../lib/referralEngine");

const router = express.Router();
router.use(requireAuth, requireAdmin, requireAdminTwoFactorSession);

function recordReferralAdminAudit(db, req, entry = {}) {
  ensureAdminAuditTrailCollection(db);
  return appendAdminAuditEntry(db, {
    actorId: req.user && req.user.id ? req.user.id : "",
    actorEmail: req.user && req.user.email ? req.user.email : "",
    actorName: req.user && req.user.name ? req.user.name : "",
    requestId: req.requestId || "",
    ip: String(req.ip || "").split(",")[0].trim(),
    category: "referrals",
    ...entry
  });
}

async function serveReferralLedger(req, res) {
  return withWriteLock(async () => {
    const db = readDb();
    ensureReferralCollections(db);
    const summary = buildReferralAdminSummary(db, {
      limit: req.query.limit || 20
    });
    recordReferralAdminAudit(db, req, {
      actionKey: "referral_payout_ledger_viewed",
      actionLabel: "Referral payout ledger viewed",
      entityType: "referral_ledger",
      entityId: "summary",
      summary: `Viewed referral ledger: ${summary.counts.rewarded} rewarded referral(s), ${summary.ledger.totalCreditedFormatted} credited.`,
      details: {
        currency: "INR",
        profiles: summary.counts.profiles,
        attributions: summary.counts.attributions,
        rewarded: summary.counts.rewarded,
        pending: summary.counts.pending,
        totalCreditedInr: summary.ledger.totalCreditedInr,
        walletCreditedInr: summary.ledger.walletCreditedInr,
        coinsCreditedInr: summary.ledger.coinsCreditedInr
      }
    });
    writeDb(db);
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
    return res.json({ ...summary, auditLogged: true });
  });
}

function handleReferralLedger(req, res, next) {
  return serveReferralLedger(req, res).catch(next);
}

router.get("/", handleReferralLedger);
router.get("/summary", handleReferralLedger);
router.get("/payouts", handleReferralLedger);

router.patch("/settings", piiEncryption, (req, res) => {
  const db = readDb();
  ensureReferralCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const previous = { ...db.referralSettings };
  const settings = updateReferralSettings(db, body, {
    actor: req.user && req.user.email ? req.user.email : "admin"
  });
  recordReferralAdminAudit(db, req, {
    actionKey: "referral_settings_updated",
    actionLabel: "Referral programme settings updated",
    entityType: "referral_settings",
    entityId: "global",
    summary: `Updated referral settings: ${settings.attributionWindowDays}-day attribution window, reward caps ${settings.referrerMaxRewardInr} INR wallet / ${settings.refereeMaxRewardCoins} coins.`,
    details: {
      currency: "INR",
      previous,
      next: settings
    }
  });
  writeDb(db);
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
  return res.json({
    ok: true,
    message: "Referral programme settings saved.",
    settings,
    summary: buildReferralAdminSummary(db, { limit: req.query.limit || 20 })
  });
});

module.exports = router;
