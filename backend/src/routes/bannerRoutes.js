/* ==========================================================================
   ElectroMart - Phase 95 public storefront promo banners route
   --------------------------------------------------------------------------
   Read-only public endpoint used by the homepage hero carousel. Only active
   banners are returned; when none are active the storefront keeps its static
   ElectroMart hero slides as a safe fallback. Responses are never cached so a
   newly launched campaign appears immediately.

   Phase 115 source-of-truth boundary: this router owns ONLY public
   `/api/banners` reads backed by `promoBanners.listPublicBanners()`. Admin
   banner CRUD lives in the Seller Central admin routes and storefront CMS
   drafts/versions live under `/api/admin/cms`; never expose inactive promos or
   draft CMS content from this public surface.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb } = require("../lib/db");
const { listPublicBanners } = require("../lib/promoBanners");

const router = express.Router();

router.get("/", (req, res) => {
  const db = readDb();
  const banners = listPublicBanners(db);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    count: banners.length,
    banners
  });
});

module.exports = router;
