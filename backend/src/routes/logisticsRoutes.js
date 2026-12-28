/* ==========================================================================
   ElectroMart - Phase 106 Pan-India Logistics Zone Matrix & Seller KYC routes
   --------------------------------------------------------------------------
   Public:
     GET  /api/logistics/zones                - public four-zone shipping matrix
     POST /api/logistics/quote                - 6-digit PIN rate + SLA simulator
     POST /api/seller/onboarding              - seller KYC application submission
     GET  /api/seller/onboarding/:id          - public application status lookup

   Admin (auth + admin, mutations also 2FA + write lock + audit):
     GET  /api/admin/logistics/config         - current zone matrix + COD config
     PUT  /api/admin/logistics/config         - update matrix / SLA / rates / COD
     POST /api/admin/logistics/simulate       - admin rate/SLA simulator
     GET  /api/admin/logistics/sellers        - KYC approval queue
     POST /api/admin/logistics/sellers/:id/lifecycle - Pending KYC -> Verified -> Active Partner
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAuth, requireAdmin, requireAdminTwoFactorSession } = require("../middleware/authMiddleware");
const { appendAdminAuditEntry, ensureAdminAuditTrailCollection } = require("../lib/adminAuditTrail");
const { createRateLimiter } = require("../middleware/rateLimiter");
const { resolveClientIp } = require("../middleware/rateLimitMiddleware");
const { isGstinVerificationAvailable } = require("../lib/gstinVerification");
const {
  DEFAULT_LOGISTICS_CONFIG,
  LOGISTICS_ZONES,
  INDIAN_STATES_AND_UTS,
  COMMISSION_TIERS,
  SELLER_CATEGORIES,
  SELLER_LIFECYCLE_STAGES,
  validateLogisticsConfig,
  normalizeLogisticsConfig,
  calculateShippingQuote,
  validateSellerApplication,
  createSellerApplication,
  verifySellerCapabilityToken,
  advanceSellerLifecycle,
  buildSellerView
} = require("../lib/logisticsMatrix");

const router = express.Router();

const DUPLICATE_SELLER_MESSAGE = "Unable to submit seller application with the provided details. Please verify your information or contact support.";
const onboardingRateLimiter = createRateLimiter({
  profile: "onboarding",
  namespace: "seller-onboarding-route"
});

function readSellerCapabilityToken(req) {
  return String(
    (req && req.headers && req.headers["x-seller-capability-token"])
    || (req && req.query && req.query.token)
    || ""
  ).trim();
}

function createHttpError(status, message, code) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

function recordAdminAudit(db, req, entry = {}) {
  ensureAdminAuditTrailCollection(db);
  return appendAdminAuditEntry(db, {
    actorId: req && req.user && req.user.id ? req.user.id : "",
    actorEmail: req && req.user && req.user.email ? req.user.email : "",
    actorName: req && req.user && req.user.name ? req.user.name : "",
    requestId: req && req.requestId ? req.requestId : "",
    ip: resolveClientIp(req),
    ...entry
  });
}

function ensureCollections(db) {
  if (!db || typeof db !== "object") return db;
  if (!db.logisticsConfig || typeof db.logisticsConfig !== "object") {
    db.logisticsConfig = normalizeLogisticsConfig(DEFAULT_LOGISTICS_CONFIG, DEFAULT_LOGISTICS_CONFIG);
  }
  if (!Array.isArray(db.sellerApplications)) {
    db.sellerApplications = [];
  }
  return db;
}

/* --------------------------------------------------------------------------
   Public endpoints
   -------------------------------------------------------------------------- */

router.get("/logistics/zones", (req, res) => {
  const db = ensureCollections(readDb());
  const config = normalizeLogisticsConfig(db.logisticsConfig, DEFAULT_LOGISTICS_CONFIG);
  return res.json({
    ok: true,
    zones: config.zones,
    freeShippingThreshold: config.freeShippingThreshold,
    codEnabled: config.codEnabled,
    codFee: config.codFee,
    originPincode: config.originPincode,
    currency: "INR"
  });
});

router.post("/logistics/quote", (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const db = ensureCollections(readDb());
  const config = normalizeLogisticsConfig(db.logisticsConfig, DEFAULT_LOGISTICS_CONFIG);
  const quote = calculateShippingQuote(config, body);
  if (!quote.ok) {
    return res.status(400).json(quote);
  }
  return res.json(quote);
});

router.post("/seller/onboarding", onboardingRateLimiter, async (req, res) => {
  try {
    if (!isGstinVerificationAvailable()) {
      return res.status(503).json({
        ok: false,
        code: "GSTIN_PROVIDER_UNAVAILABLE",
        message: "Seller GSTIN verification is not available right now. Please try again later."
      });
    }
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const validation = validateSellerApplication(body);
    if (!validation.ok) {
      return res.status(400).json({
        ok: false,
        errors: validation.errors,
        message: validation.errors[0] ? validation.errors[0].message : "Invalid seller application."
      });
    }

    const created = await withWriteLock(async () => {
      const db = ensureCollections(readDb());
      const duplicate = db.sellerApplications.find(
        (item) => item && (String(item.gstin || "").toUpperCase() === validation.value.gstin
          || String(item.pan || "").toUpperCase() === validation.value.pan)
      );
      if (duplicate) {
        throw createHttpError(409, DUPLICATE_SELLER_MESSAGE, "SELLER_APPLICATION_CONFLICT");
      }
      const result = createSellerApplication(validation.value, {
        commissionTier: body.commissionTier
      });
      if (!result.ok) {
        throw createHttpError(400, "Invalid seller application.");
      }
      db.sellerApplications.unshift(result.application);
      writeDb(db);
      return result;
    });

    return res.status(201).json({
      ok: true,
      application: buildSellerView(created.application),
      capabilityToken: created.capabilityToken,
      nextStep: "pending_kyc"
    });
  } catch (error) {
    return res.status(error.status || 500).json({
      ok: false,
      ...(error.code ? { code: error.code } : {}),
      message: error.message || "Unable to submit seller application."
    });
  }
});

router.get("/seller/onboarding/:id", onboardingRateLimiter, (req, res) => {
  const id = String(req.params.id || "").trim();
  const capabilityToken = readSellerCapabilityToken(req);
  const db = ensureCollections(readDb());
  const application = db.sellerApplications.find((item) => item && String(item.id) === id);
  if (!application || !verifySellerCapabilityToken(application, capabilityToken)) {
    return res.status(404).json({ ok: false, message: "Seller application not found." });
  }
  return res.json({ ok: true, application: buildSellerView(application) });
});

/* --------------------------------------------------------------------------
   Admin endpoints
   -------------------------------------------------------------------------- */

router.get("/admin/logistics/config", requireAuth, requireAdmin, requireAdminTwoFactorSession, (req, res) => {
  const db = ensureCollections(readDb());
  const config = normalizeLogisticsConfig(db.logisticsConfig, DEFAULT_LOGISTICS_CONFIG);
  return res.json({
    ok: true,
    config,
    zones: config.zones,
    defaultZones: LOGISTICS_ZONES,
    commissionTiers: COMMISSION_TIERS,
    lifecycleStages: SELLER_LIFECYCLE_STAGES,
    states: INDIAN_STATES_AND_UTS,
    categories: SELLER_CATEGORIES
  });
});

router.put("/admin/logistics/config", requireAuth, requireAdmin, requireAdminTwoFactorSession, async (req, res) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const result = await withWriteLock(async () => {
      const db = ensureCollections(readDb());
      const previous = normalizeLogisticsConfig(db.logisticsConfig, DEFAULT_LOGISTICS_CONFIG);
      const candidate = normalizeLogisticsConfig(body, previous);
      const validation = validateLogisticsConfig(candidate);
      if (!validation.ok) {
        throw createHttpError(400, validation.errors.join(" "), "INVALID_LOGISTICS_CONFIG");
      }
      candidate.updatedAt = new Date().toISOString();
      db.logisticsConfig = candidate;
      recordAdminAudit(db, req, {
        category: "logistics",
        actionKey: "logistics_config_updated",
        actionLabel: "Logistics zone matrix updated",
        entityType: "logistics_config",
        entityId: "default",
        summary: "Updated Pan-India logistics zone matrix, SLA, shipping rates and COD settings.",
        details: {
          zones: candidate.zones.map((zone) => ({ id: zone.id, slaDays: zone.slaDays, baseRate: zone.baseRate })),
          freeShippingThreshold: candidate.freeShippingThreshold,
          codEnabled: candidate.codEnabled,
          codFee: candidate.codFee
        }
      });
      writeDb(db);
      return candidate;
    });
    return res.json({ ok: true, config: result, zones: result.zones });
  } catch (error) {
    return res.status(error.status || 500).json({
      ...(error.code ? { code: error.code } : {}),
      message: error.message || "Unable to update logistics configuration."
    });
  }
});

router.post("/admin/logistics/simulate", requireAuth, requireAdmin, requireAdminTwoFactorSession, (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const db = ensureCollections(readDb());
  const config = normalizeLogisticsConfig(db.logisticsConfig, DEFAULT_LOGISTICS_CONFIG);
  const quote = calculateShippingQuote(config, body);
  if (!quote.ok) {
    return res.status(400).json(quote);
  }
  return res.json(quote);
});

router.get("/admin/logistics/sellers", requireAuth, requireAdmin, requireAdminTwoFactorSession, (req, res) => {
  const db = ensureCollections(readDb());
  const statusFilter = String(req.query.status || "all").trim().toLowerCase();
  const sellers = db.sellerApplications
    .filter((item) => item && (statusFilter === "all" || String(item.status || "").toLowerCase() === statusFilter))
    .map(buildSellerView);
  return res.json({
    ok: true,
    count: sellers.length,
    sellers,
    commissionTiers: COMMISSION_TIERS,
    lifecycleStages: SELLER_LIFECYCLE_STAGES
  });
});

router.post(
  "/admin/logistics/sellers/:id/lifecycle",
  requireAuth,
  requireAdmin,
  requireAdminTwoFactorSession,
  async (req, res) => {
    try {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const result = await withWriteLock(async () => {
        const db = ensureCollections(readDb());
        const index = db.sellerApplications.findIndex(
          (item) => item && String(item.id) === String(req.params.id || "").trim()
        );
        if (index === -1) {
          throw createHttpError(404, "Seller application not found.");
        }
        const previous = db.sellerApplications[index];
        const targetStatus = String(body.status || body.to || "").trim().toLowerCase();
        const advanced = advanceSellerLifecycle(previous, {
          status: targetStatus,
          commissionTier: body.commissionTier,
          reviewNotes: body.reviewNotes
        });
        if (!advanced.ok) {
          throw createHttpError(409, advanced.error || "Invalid lifecycle transition.", "INVALID_LIFECYCLE_TRANSITION");
        }
        db.sellerApplications[index] = advanced.application;
        recordAdminAudit(db, req, {
          category: "seller",
          actionKey: `seller_${targetStatus}`,
          actionLabel: `Seller lifecycle moved to ${targetStatus}`,
          entityType: "seller_application",
          entityId: advanced.application.id,
          summary: `Seller ${advanced.application.id} moved from ${previous.status} to ${targetStatus}.`,
          details: {
            previousStatus: previous.status,
            status: targetStatus,
            commissionTier: advanced.application.commissionTier
          }
        });
        writeDb(db);
        return advanced.application;
      });
      return res.json({ ok: true, application: buildSellerView(result) });
    } catch (error) {
      return res.status(error.status || 500).json({
        ...(error.code ? { code: error.code } : {}),
        message: error.message || "Unable to update seller lifecycle."
      });
    }
  }
);

module.exports = router;
