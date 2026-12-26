/* ==========================================================================
   ElectroMart - Phase 110 public storefront CMS route
   GET /api/cms/storefront returns only the published content snapshot with
   no-store caching. Draft edits are never visible to shoppers.

   Phase 115 source-of-truth boundary: this public router owns ONLY the
   published CMS snapshot (`GET /api/cms/storefront`) via `publicCmsView()`.
   Draft editing, preview, publish and rollback belong exclusively to the
   admin CMS router mounted at `/api/admin/cms`; promo banner records remain
   owned by `/api/banners`.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb } = require("../lib/db");
const { publicCmsView } = require("../lib/storefrontCmsEngine");

const router = express.Router();

router.get("/storefront", (req, res) => {
  const db = readDb();
  res.setHeader("Cache-Control", "no-store");
  return res.json(publicCmsView(db));
});

module.exports = router;
