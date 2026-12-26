/* ==========================================================================
   ElectroMart - Phase 110 admin Storefront CMS / Visual Editor routes
   Mounted at /api/admin/cms. Every route demands an admin role plus a 2FA
   step-up session; writes hold the global write lock and append an audit
   trail entry. Supports draft save, preview, publish, rollback and history.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAdmin, requireAdminTwoFactorSession, requireAuth } = require("../middleware/authMiddleware");
const { appendAdminAuditEntry, ensureAdminAuditTrailCollection } = require("../lib/adminAuditTrail");
const {
  applySeasonalPresetToDraft,
  ensureCmsState,
  getCmsDraftView,
  listCmsHistory,
  listSeasonalPresets,
  publishCmsDraft,
  rollbackCms,
  saveCmsDraft
} = require("../lib/storefrontCmsEngine");

const router = express.Router();
router.use(requireAuth, requireAdmin, requireAdminTwoFactorSession);
router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

function recordAudit(db, req, entry = {}) {
  ensureAdminAuditTrailCollection(db);
  return appendAdminAuditEntry(db, {
    category: "catalog",
    actorId: req.user && req.user.id ? req.user.id : "",
    actorEmail: req.user && req.user.email ? req.user.email : "",
    actorName: req.user && req.user.name ? req.user.name : "",
    requestId: req.requestId || "",
    ip: String(req.ip || "").split(",")[0].trim(),
    entityType: "storefront_cms",
    ...entry
  });
}

router.get("/draft", (req, res) => {
  const db = readDb();
  ensureCmsState(db);
  return res.json(getCmsDraftView(db));
});

router.get("/preview", (req, res) => {
  const db = readDb();
  ensureCmsState(db);
  const view = getCmsDraftView(db);
  return res.json({
    ok: true,
    preview: true,
    draftVersion: view.draft.version,
    publishedVersion: view.published.version,
    hasUnpublishedChanges: view.hasUnpublishedChanges,
    content: view.content
  });
});

router.put("/draft", async (req, res, next) => {
  try {
    const outcome = await withWriteLock(async () => {
      const db = readDb();
      ensureCmsState(db);
      const result = saveCmsDraft(db, req.body, req.user);
      recordAudit(db, req, {
        actionKey: "cms_draft_saved",
        actionLabel: "Storefront CMS draft saved",
        entityId: "draft",
        summary: `Storefront CMS draft v${result.draft.version} saved.`,
        details: { draftVersion: result.draft.version, publishedVersion: result.published.version }
      });
      writeDb(db);
      return result;
    });
    return res.status(outcome.status || 200).json(outcome);
  } catch (error) {
    return next(error);
  }
});

router.post("/publish", async (req, res, next) => {
  try {
    const outcome = await withWriteLock(async () => {
      const db = readDb();
      ensureCmsState(db);
      const result = publishCmsDraft(db, req.user, { note: req.body && req.body.note });
      recordAudit(db, req, {
        actionKey: "cms_published",
        actionLabel: "Storefront CMS published",
        entityId: "published",
        summary: `Storefront CMS published as version ${result.published.version}.`,
        details: { publishedVersion: result.published.version }
      });
      writeDb(db);
      return result;
    });
    return res.status(outcome.status || 200).json(outcome);
  } catch (error) {
    return next(error);
  }
});

router.post("/rollback", async (req, res, next) => {
  try {
    const targetVersion = req.body && req.body.version;
    const outcome = await withWriteLock(async () => {
      const db = readDb();
      ensureCmsState(db);
      const result = rollbackCms(db, targetVersion, req.user, { note: req.body && req.body.note });
      if (!result.ok) return result;
      recordAudit(db, req, {
        actionKey: "cms_rolled_back",
        actionLabel: "Storefront CMS rolled back",
        entityId: "published",
        summary: `Storefront CMS rolled back to version ${result.rolledBackTo} as new version ${result.published.version}.`,
        details: { targetVersion: result.rolledBackTo, publishedVersion: result.published.version }
      });
      writeDb(db);
      return result;
    });
    if (!outcome.ok) {
      return res.status(outcome.status || 400).json({
        ok: false,
        code: outcome.code || "CMS_ROLLBACK_FAILED",
        message: outcome.message || "CMS rollback failed."
      });
    }
    return res.status(outcome.status || 200).json(outcome);
  } catch (error) {
    return next(error);
  }
});

router.get("/history", (req, res) => {
  const db = readDb();
  ensureCmsState(db);
  return res.json(listCmsHistory(db, { limit: req.query && req.query.limit }));
});

router.get("/presets", (req, res) => {
  const db = readDb();
  ensureCmsState(db);
  const view = getCmsDraftView(db);
  const language = req.query && req.query.lang ? String(req.query.lang) : "en";
  return res.json({
    ...listSeasonalPresets({ language }),
    activeDraftPreset: (view.content && view.content.preset) || "default_evergreen"
  });
});

router.post("/presets/apply", async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const presetId = body.presetId || body.preset;
    const outcome = await withWriteLock(async () => {
      const db = readDb();
      ensureCmsState(db);
      const result = applySeasonalPresetToDraft(db, presetId, req.user, {
        note: body.note,
        language: body.lang || body.language
      });
      if (!result.ok) return result;
      recordAudit(db, req, {
        actionKey: "cms_preset_applied",
        actionLabel: "Seasonal CMS preset applied",
        entityId: "draft",
        summary: `Storefront CMS preset "${result.presetId}" applied to draft v${result.draft.version}.`,
        details: { presetId: result.presetId, draftVersion: result.draft.version }
      });
      writeDb(db);
      return result;
    });
    if (!outcome.ok) {
      return res.status(outcome.status || 400).json({
        ok: false,
        code: outcome.code || "CMS_PRESET_NOT_FOUND",
        message: outcome.message || "Seasonal CMS preset could not be applied."
      });
    }
    return res.status(outcome.status || 200).json(outcome);
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
