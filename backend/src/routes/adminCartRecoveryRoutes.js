/* ==========================================================================
   ElectroMart - Phase 120 Seller Central cart recovery summary routes
   --------------------------------------------------------------------------
   Mounted at /api/admin/cart-recovery. Admin + step-up 2FA gated. The summary
   reports abandoned carts, reminders sent by channel/language and recovered
   carts with their attributed INR (₹) revenue. Manual sweeps are audited.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb } = require("../lib/db");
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
  buildCartRecoveryAdminSummary,
  ensureCartRecoveryCollections,
  runCartRecoverySweep
} = require("../lib/cartRecoveryEngine");

const router = express.Router();
router.use(requireAuth, requireAdmin, requireAdminTwoFactorSession);

router.get("/", (req, res) => {
  const db = readDb();
  ensureCartRecoveryCollections(db);
  const summary = buildCartRecoveryAdminSummary(db, {
    limit: req.query.limit || 10
  });
  res.setHeader("Cache-Control", "no-store");
  return res.json(summary);
});

router.post("/run", piiEncryption, async (req, res) => {
  const db = readDb();
  ensureCartRecoveryCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const result = await runCartRecoverySweep(db, {
    trigger: "admin",
    actor: req.user && req.user.email ? req.user.email : "admin",
    couponCode: body.couponCode,
    language: body.language,
    force: body.force === true
  });
  ensureAdminAuditTrailCollection(db);
  appendAdminAuditEntry(db, {
    actorId: req.user && req.user.id ? req.user.id : "",
    actorEmail: req.user && req.user.email ? req.user.email : "",
    actorName: req.user && req.user.name ? req.user.name : "",
    requestId: req.requestId || "",
    ip: String(req.ip || "").split(",")[0].trim(),
    category: "cart_recovery",
    actionKey: "cart_recovery_run",
    actionLabel: "Cart recovery sweep run",
    entityType: "cart_recovery",
    entityId: "sweep",
    summary: `Cart recovery sweep checked ${result.scanned} cart(s), sent ${result.sent} reminder(s), recovered ${result.recovered} cart(s).`,
    details: {
      scanned: result.scanned,
      due: result.due,
      sent: result.sent,
      queued: result.queued,
      failed: result.failed,
      suppressed: result.suppressed,
      expired: result.expired,
      recovered: result.recovered,
      attributedRevenue: result.attributedRevenue,
      currency: "INR"
    }
  });
  writeDb(db);
  return res.json({
    ok: true,
    message: `Cart recovery sweep complete. Sent: ${result.sent}, Recovered: ${result.recovered}.`,
    result,
    summary: buildCartRecoveryAdminSummary(db, {
      limit: req.query.limit || 10
    })
  });
});

module.exports = router;
