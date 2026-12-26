/* ==========================================================================
   ElectroMart - Phase 110 GST Input Tax Credit (ITC) corporate portal routes
   Mounted at /api/corporate/itc. Every profile, ledger view and claim is
   scoped to the authenticated corporate buyer's own GSTIN registrations.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const {
  ITC_CLAIM_STATUSES,
  buildItcSummary,
  createItcClaim,
  createOrUpdateItcProfile,
  ensureItcCollections,
  findItcProfile,
  listItcProfiles,
  normalizeGstin,
  reverseItcClaim
} = require("../lib/gstItcEngine");

const router = express.Router();
router.use(requireAuth);
router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

function resolveRequestedGstin(req) {
  const source = req.method === "GET" ? (req.query || {}) : (req.body || {});
  return normalizeGstin(source.gstin);
}

router.post("/profile", async (req, res, next) => {
  try {
    const result = await withWriteLock(async () => {
      const db = readDb();
      ensureItcCollections(db);
      const outcome = createOrUpdateItcProfile(db, req.user, req.body);
      if (outcome.ok) writeDb(db);
      return outcome;
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({
        ok: false,
        code: result.code,
        message: result.message,
        ...(result.errors ? { errors: result.errors } : {})
      });
    }
    return res.status(result.status || 200).json({ ok: true, profile: result.profile, created: result.created });
  } catch (error) {
    return next(error);
  }
});

router.get("/profiles", (req, res) => {
  const profiles = listItcProfiles(readDb(), req.user);
  return res.json({ ok: true, count: profiles.length, profiles });
});

router.get("/summary", (req, res) => {
  const db = readDb();
  const gstin = resolveRequestedGstin(req);
  if (!gstin) {
    return res.status(400).json({ ok: false, code: "INVALID_ITC_PROFILE", message: "A registered GSTIN is required." });
  }
  const profile = findItcProfile(db, req.user, gstin);
  if (!profile) {
    return res.status(404).json({ ok: false, code: "ITC_PROFILE_NOT_FOUND", message: "Add this GSTIN profile first." });
  }
  const result = buildItcSummary(db, profile, { period: req.query && req.query.period });
  if (!result.ok) {
    return res.status(result.status || 400).json(result);
  }
  return res.json(result);
});

router.get("/ledger", (req, res) => {
  const db = readDb();
  const gstin = resolveRequestedGstin(req);
  if (!gstin) {
    return res.status(400).json({ ok: false, code: "INVALID_ITC_PROFILE", message: "A registered GSTIN is required." });
  }
  const profile = findItcProfile(db, req.user, gstin);
  if (!profile) {
    return res.status(404).json({ ok: false, code: "ITC_PROFILE_NOT_FOUND", message: "Add this GSTIN profile first." });
  }
  const result = buildItcSummary(db, profile, { period: req.query && req.query.period });
  if (!result.ok) {
    return res.status(result.status || 400).json(result);
  }
  return res.json({
    ok: true,
    gstin: result.gstin,
    period: result.period,
    count: result.ledger.length,
    summary: result.summary,
    ledger: result.ledger,
    generatedAt: result.generatedAt
  });
});

router.get("/claims", (req, res) => {
  const db = readDb();
  const gstin = resolveRequestedGstin(req);
  if (!gstin) {
    return res.status(400).json({ ok: false, code: "INVALID_ITC_PROFILE", message: "A registered GSTIN is required." });
  }
  const profile = findItcProfile(db, req.user, gstin);
  if (!profile) {
    return res.status(404).json({ ok: false, code: "ITC_PROFILE_NOT_FOUND", message: "Add this GSTIN profile first." });
  }
  const rawStatus = req.query && req.query.status ? String(req.query.status).trim().toLowerCase() : "";
  if (rawStatus && !ITC_CLAIM_STATUSES.includes(rawStatus)) {
    return res.status(400).json({ ok: false, code: "INVALID_ITC_CLAIM_STATUS", message: `Unsupported ITC claim status "${rawStatus}".` });
  }
  const result = buildItcSummary(db, profile, { period: req.query && req.query.period });
  if (!result.ok) {
    return res.status(result.status || 400).json(result);
  }
  const claims = rawStatus
    ? result.claims.filter((claim) => String(claim.status || "").toLowerCase() === rawStatus)
    : result.claims;
  return res.json({
    ok: true,
    currency: result.currency,
    gstin: result.gstin,
    period: result.period,
    count: claims.length,
    summary: result.summary,
    claims,
    generatedAt: result.generatedAt
  });
});

router.post("/claims", async (req, res, next) => {
  try {
    let response = null;
    await withWriteLock(async () => {
      const db = readDb();
      ensureItcCollections(db);
      const gstin = resolveRequestedGstin(req);
      if (!gstin) {
        response = { status: 400, body: { ok: false, code: "INVALID_ITC_PROFILE", message: "A registered GSTIN is required." } };
        return;
      }
      const profile = findItcProfile(db, req.user, gstin);
      if (!profile) {
        response = { status: 404, body: { ok: false, code: "ITC_PROFILE_NOT_FOUND", message: "Add this GSTIN profile first." } };
        return;
      }
      const result = createItcClaim(db, profile, req.user, req.body);
      if (!result.ok) {
        response = { status: result.status || 400, body: result };
        return;
      }
      writeDb(db);
      response = { status: result.status || 201, body: { ok: true, claim: result.claim, summary: result.summary } };
    });
    if (!response) return res.status(500).json({ ok: false, message: "ITC claim could not be filed." });
    return res.status(response.status).json(response.body);
  } catch (error) {
    return next(error);
  }
});

router.post("/claims/:id/reverse", async (req, res, next) => {
  try {
    let response = null;
    await withWriteLock(async () => {
      const db = readDb();
      ensureItcCollections(db);
      const gstin = resolveRequestedGstin(req);
      const profile = gstin ? findItcProfile(db, req.user, gstin) : null;
      if (!profile) {
        response = { status: gstin ? 404 : 400, body: { ok: false, code: "ITC_PROFILE_NOT_FOUND", message: "A registered GSTIN profile is required." } };
        return;
      }
      const result = reverseItcClaim(db, profile, req.params.id, req.user, {
        reason: req.body && req.body.reason
      });
      if (!result.ok) {
        response = { status: result.status || 400, body: result };
        return;
      }
      writeDb(db);
      response = { status: 200, body: { ok: true, claim: result.claim, summary: result.summary } };
    });
    if (!response) return res.status(500).json({ ok: false, message: "ITC claim could not be reversed." });
    return res.status(response.status).json(response.body);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
