/* ==========================================================================
   ElectroMart - Phase 110 public storefront CMS route
   GET /api/cms/storefront returns only the published content snapshot with
   no-store caching. Draft edits are never visible to shoppers.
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
