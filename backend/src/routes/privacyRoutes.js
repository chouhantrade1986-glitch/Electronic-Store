/* ==========================================================================
   ElectroMart - Phase 133A DPDP Act 2023 & GDPR privacy routes
   --------------------------------------------------------------------------
   Mounted at /api/privacy. Every route is authenticated. Data export and
   deletion are strictly self-service (foreign userId claims answer 403
   FORBIDDEN_RESOURCE_ACCESS) and deletion requires a single-use OTP step-up.
   Consent changes and grievance actions append to privacyAuditLog.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb } = require("../lib/db");
const { requireAuth, requireAdmin } = require("../middleware/authMiddleware");
const { findForeignIdentityClaim, sendForbiddenResource } = require("../lib/resourceOwnership");
const {
  GRIEVANCE_ACK_SLA_HOURS,
  GRIEVANCE_RESOLUTION_SLA_DAYS,
  PRIVACY_CONSENT_VERSION,
  buildConsentSummary,
  buildPrivacyExport,
  completePrivacyDeletion,
  createGrievance,
  decorateGrievance,
  appendPrivacyAudit,
  ensurePrivacyCollections,
  findGrievance,
  listAllGrievancesForAdmin,
  listGrievancesForUser,
  recordPrivacyConsent,
  requestPrivacyDeleteOtp,
  summarizeGrievances,
  updateGrievanceByAdmin
} = require("../lib/privacyCompliance");

const router = express.Router();
router.use(requireAuth);

function blockForeignClaim(req, res) {
  const claim = findForeignIdentityClaim(req);
  if (claim) {
    sendForbiddenResource(res);
    return true;
  }
  return false;
}

/* --------------------------------------------------------------------------
   Data export (right to access / portability)
   -------------------------------------------------------------------------- */
router.get("/export", (req, res) => {
  const claimed = String(req.query.userId || req.query.user_id || "").trim();
  if (claimed && claimed !== String(req.user.id)) {
    return sendForbiddenResource(res);
  }
  const db = readDb();
  ensurePrivacyCollections(db);
  const nowIso = new Date().toISOString();
  const data = buildPrivacyExport(db, req.user.id, { now: nowIso });
  if (!data) {
    return res.status(404).json({ code: "USER_NOT_FOUND", message: "Account not found." });
  }
  appendPrivacyAudit(db, {
    action: "privacy_export",
    userId: req.user.id,
    actorRole: "customer",
    entityType: "user",
    entityId: req.user.id,
    metadata: {
      formatVersion: data.formatVersion,
      orders: data.orders.length,
      consents: data.consents.length,
      grievances: data.grievances.length
    },
    createdAt: nowIso
  });
  writeDb(db);
  res.set("Cache-Control", "no-store");
  return res.json({ ok: true, data });
});

/* --------------------------------------------------------------------------
   Account deletion with OTP step-up (right to erasure)
   -------------------------------------------------------------------------- */
router.post("/delete/otp", async (req, res) => {
  if (blockForeignClaim(req, res)) return undefined;
  const db = readDb();
  ensurePrivacyCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const result = await requestPrivacyDeleteOtp(db, req.user, body);
  writeDb(db);
  if (!result.ok) {
    const payload = {
      code: result.code || "DELETE_OTP_FAILED",
      message: result.message || "Unable to send deletion OTP."
    };
    if (result.resendAvailableAt) payload.resendAvailableAt = result.resendAvailableAt;
    if (result.retryAfterSeconds !== undefined) payload.retryAfterSeconds = result.retryAfterSeconds;
    if (result.lockedUntil) payload.lockedUntil = result.lockedUntil;
    return res.status(result.status || 400).json(payload);
  }
  return res.json({
    ok: true,
    message: result.message,
    challengeId: result.challengeId,
    channel: result.channel,
    destinationMasked: result.destinationMasked,
    expiresAt: result.expiresAt,
    resendAvailableAt: result.resendAvailableAt,
    ...(result.otpPreview ? { otpPreview: result.otpPreview } : {})
  });
});

router.post("/delete", (req, res) => {
  if (blockForeignClaim(req, res)) return undefined;
  const db = readDb();
  ensurePrivacyCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const result = completePrivacyDeletion(db, req.user.id, body, { now: new Date().toISOString() });
  // Persist OTP attempt counters even when verification fails, and persist the
  // anonymization + audit trail when it succeeds.
  writeDb(db);
  if (!result.ok) {
    const payload = {
      code: result.code || "DELETE_OTP_INVALID",
      message: result.message || "Unable to complete deletion."
    };
    if (result.attemptsRemaining !== undefined) payload.attemptsRemaining = result.attemptsRemaining;
    if (result.lockedUntil) payload.lockedUntil = result.lockedUntil;
    return res.status(result.status || 400).json(payload);
  }
  return res.status(result.status || 200).json({
    ok: true,
    message: result.message,
    anonymized: result.anonymized,
    anonymizedAt: result.anonymizedAt,
    retained: result.retained,
    auditId: result.auditId
  });
});

/* --------------------------------------------------------------------------
   Consent versioning & audit ledger
   -------------------------------------------------------------------------- */
router.get("/consent", (req, res) => {
  const db = readDb();
  ensurePrivacyCollections(db);
  const summary = buildConsentSummary(db, req.user.id);
  return res.json({ ok: true, ...summary });
});

router.post("/consent", (req, res) => {
  if (blockForeignClaim(req, res)) return undefined;
  const db = readDb();
  ensurePrivacyCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const { consent, audit } = recordPrivacyConsent(db, req.user.id, body);
  writeDb(db);
  res.set("Cache-Control", "no-store");
  return res.json({
    ok: true,
    consentVersion: PRIVACY_CONSENT_VERSION,
    consent,
    auditId: audit.id
  });
});

/* --------------------------------------------------------------------------
   Grievance submission & SLA tracking
   -------------------------------------------------------------------------- */
router.get("/grievance", (req, res) => {
  const db = readDb();
  ensurePrivacyCollections(db);
  const nowIso = new Date().toISOString();
  const grievances = listGrievancesForUser(db, req.user.id, nowIso);
  return res.json({
    ok: true,
    count: grievances.length,
    summary: summarizeGrievances(grievances),
    slas: {
      acknowledgmentHours: GRIEVANCE_ACK_SLA_HOURS,
      resolutionDays: GRIEVANCE_RESOLUTION_SLA_DAYS
    },
    grievances
  });
});

router.post("/grievance", (req, res) => {
  if (blockForeignClaim(req, res)) return undefined;
  const db = readDb();
  ensurePrivacyCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const result = createGrievance(db, req.user, body);
  if (!result.ok) {
    return res.status(result.status || 400).json({
      code: result.code || "GRIEVANCE_INVALID",
      message: result.message || "Unable to submit grievance."
    });
  }
  writeDb(db);
  res.set("Cache-Control", "no-store");
  return res.status(201).json({
    ok: true,
    message: "Grievance submitted. ElectroMart acknowledges grievances within 48 hours and targets resolution within 15 days.",
    slas: {
      acknowledgmentHours: GRIEVANCE_ACK_SLA_HOURS,
      resolutionDays: GRIEVANCE_RESOLUTION_SLA_DAYS
    },
    grievance: result.grievance
  });
});

router.get("/grievance/:id", (req, res) => {
  const db = readDb();
  ensurePrivacyCollections(db);
  const grievance = findGrievance(db, req.params.id);
  if (!grievance) {
    return res.status(404).json({ code: "GRIEVANCE_NOT_FOUND", message: "Grievance not found." });
  }
  if (String(grievance.userId || "") !== String(req.user.id) && req.user.role !== "admin") {
    return sendForbiddenResource(res);
  }
  return res.json({
    ok: true,
    grievance: decorateGrievance(grievance, new Date().toISOString())
  });
});

/* --------------------------------------------------------------------------
   Seller Central admin grievance queue & SLA visibility
   -------------------------------------------------------------------------- */
router.get("/admin/grievances", requireAdmin, (req, res) => {
  const db = readDb();
  ensurePrivacyCollections(db);
  const grievances = listAllGrievancesForAdmin(db, { now: new Date().toISOString() });
  return res.json({
    ok: true,
    count: grievances.length,
    summary: summarizeGrievances(grievances),
    grievances
  });
});

router.patch("/admin/grievances/:id", requireAdmin, (req, res) => {
  const db = readDb();
  ensurePrivacyCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const result = updateGrievanceByAdmin(db, req.params.id, body, req.user, {
    now: new Date().toISOString()
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      code: result.code || "GRIEVANCE_UPDATE_FAILED",
      message: result.message || "Unable to update grievance."
    });
  }
  writeDb(db);
  return res.json({ ok: true, grievance: result.grievance });
});

module.exports = router;
