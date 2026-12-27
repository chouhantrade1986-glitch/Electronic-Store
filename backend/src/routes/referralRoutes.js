/* ==========================================================================
   ElectroMart - Phase 121 customer referral & share routes
   --------------------------------------------------------------------------
   Mounted at /api/referrals. Signed-in shoppers can read their referral
   code, share payloads in all 11 languages, payout history and attach one
   referral code within the attribution window. Responses are never cached
   and foreign identity claims are refused with 403 FORBIDDEN_RESOURCE_ACCESS.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const piiEncryption = require("../middleware/piiEncryption");
const {
  buildForbiddenResourcePayload,
  findForeignIdentityClaim
} = require("../lib/resourceOwnership");
const {
  ensureReferralCollections,
  listUserReferrals,
  recordReferralAttribution
} = require("../lib/referralEngine");
const { SUPPORTED_REFERRAL_LANGUAGES } = require("../lib/referralShareTemplates");

const router = express.Router();
const NO_STORE_VALUE = "no-store, no-cache, must-revalidate";

function hasReferralProfile(db, userId) {
  return db.referralProfiles.some((entry) => entry && String(entry.userId || "") === userId);
}

async function respondWithReferralOverview(req, res) {
  res.setHeader("Cache-Control", NO_STORE_VALUE);
  if (findForeignIdentityClaim(req)) {
    return res.status(403).json(buildForbiddenResourcePayload());
  }
  return withWriteLock(async () => {
    const db = readDb();
    ensureReferralCollections(db);
    const userId = String(req.user && req.user.id ? req.user.id : "").trim();
    const hadProfile = hasReferralProfile(db, userId);
    const language = req.query.lang || req.query.language || "";
    const payload = listUserReferrals(db, req.user, { language });
    if (!payload.ok) {
      return res.status(payload.status || 400).json({
        ok: false,
        code: payload.code || "REFERRAL_UNAVAILABLE",
        message: payload.message || "Unable to load referrals."
      });
    }
    if (!hadProfile) {
      writeDb(db);
    }
    return res.json(payload);
  });
}

function handleReferralOverview(req, res, next) {
  return respondWithReferralOverview(req, res).catch(next);
}

router.get("/", requireAuth, handleReferralOverview);
router.get("/me", requireAuth, handleReferralOverview);

router.get("/share", requireAuth, async (req, res, next) => {
  res.setHeader("Cache-Control", NO_STORE_VALUE);
  if (findForeignIdentityClaim(req)) {
    return res.status(403).json(buildForbiddenResourcePayload());
  }
  try {
    return await withWriteLock(async () => {
      const db = readDb();
      ensureReferralCollections(db);
      const userId = String(req.user && req.user.id ? req.user.id : "").trim();
      const hadProfile = hasReferralProfile(db, userId);
      const payload = listUserReferrals(db, req.user, {
        language: req.query.lang || req.query.language || ""
      });
      if (!payload.ok) {
        return res.status(payload.status || 400).json({ ok: false, code: payload.code, message: payload.message });
      }
      if (!hadProfile) {
        writeDb(db);
      }
      return res.json({
        ok: true,
        language: payload.language,
        supportedLanguages: [...SUPPORTED_REFERRAL_LANGUAGES],
        referralCode: payload.referralCode,
        referralLink: payload.referralLink,
        share: payload.share,
        sharePayloads: req.query.all === "1" || req.query.all === "true" ? payload.sharePayloads : undefined
      });
    });
  } catch (error) {
    return next(error);
  }
});

router.get("/payouts", requireAuth, async (req, res, next) => {
  res.setHeader("Cache-Control", NO_STORE_VALUE);
  if (findForeignIdentityClaim(req)) {
    return res.status(403).json(buildForbiddenResourcePayload());
  }
  try {
    return await withWriteLock(async () => {
      const db = readDb();
      ensureReferralCollections(db);
      const userId = String(req.user && req.user.id ? req.user.id : "").trim();
      const hadProfile = hasReferralProfile(db, userId);
      const payload = listUserReferrals(db, req.user, { language: req.query.lang || req.query.language || "" });
      if (!payload.ok) {
        return res.status(payload.status || 400).json({ ok: false, code: payload.code, message: payload.message });
      }
      if (!hadProfile) {
        writeDb(db);
      }
      return res.json({
        ok: true,
        currency: "INR",
        stats: payload.stats,
        payouts: payload.payouts
      });
    });
  } catch (error) {
    return next(error);
  }
});

function attributeReferralCode(req, res) {
  if (findForeignIdentityClaim(req)) {
    return res.status(403).json(buildForbiddenResourcePayload());
  }
  const db = readDb();
  ensureReferralCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const result = recordReferralAttribution(db, req.user, body);
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ok: false,
      code: result.code || "REFERRAL_ATTRIBUTION_FAILED",
      message: result.message || "Unable to apply this referral code."
    });
  }
  if (result.mutated) {
    writeDb(db);
  }
  res.setHeader("Cache-Control", NO_STORE_VALUE);
  return res.status(result.status || 200).json({
    ok: true,
    duplicate: Boolean(result.duplicate),
    message: result.duplicate
      ? "Referral code was already recorded for this account."
      : "Referral code applied. Rewards unlock after your first qualifying order.",
    attribution: result.attribution,
    expiresAt: result.expiresAt,
    windowDays: result.windowDays,
    currency: "INR"
  });
}

router.post("/attribute", requireAuth, piiEncryption, attributeReferralCode);
router.post("/claim", requireAuth, piiEncryption, attributeReferralCode);

module.exports = router;
