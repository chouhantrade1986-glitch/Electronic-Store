/* ==========================================================================
   ElectroMart - Phase 110 public storefront CMS route (presets in Phase 118)
   GET /api/cms/storefront returns only the published content snapshot with
   no-store caching. Draft edits are never visible to shoppers.
   GET /api/cms/presets returns localized seasonal/festive preset metadata in
   11 languages with INR pricing copy (read-only).

   Phase 115 source-of-truth boundary: this public router owns ONLY the
   published CMS snapshot (`GET /api/cms/storefront`) via `publicCmsView()`.
   Draft editing, preview, publish and rollback belong exclusively to the
   admin CMS router mounted at `/api/admin/cms`; promo banner records remain
   owned by `/api/banners`.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb } = require("../lib/db");
const {
  getSeasonalPresetMeta,
  listSeasonalPresets,
  publicCmsView
} = require("../lib/storefrontCmsEngine");

const router = express.Router();

router.get("/storefront", (req, res) => {
  const db = readDb();
  const language = req.query && req.query.lang ? String(req.query.lang) : "";
  res.setHeader("Cache-Control", "no-store");
  return res.json(publicCmsView(db, { language }));
});

router.get("/presets", (req, res) => {
  const db = readDb();
  const language = req.query && req.query.lang ? String(req.query.lang) : "";
  const publishedView = publicCmsView(db, { language });
  const catalog = listSeasonalPresets({ language });
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ...catalog,
    activePreset: publishedView.preset || getSeasonalPresetMeta("default_evergreen", language)
  });
});

module.exports = router;
