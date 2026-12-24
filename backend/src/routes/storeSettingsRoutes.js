/* ==========================================================================
   ElectroMart - Phase 109 public store settings route
   Read-only, never cached: storefront checkout reads COD limits, free-shipping
   threshold, stacking/auto-apply policy and campaign flags from the server.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb } = require("../lib/db");
const { getStoreSettings, publicStoreSettings } = require("../lib/storeSettings");

const router = express.Router();

router.get("/", (req, res) => {
  const db = readDb();
  const settings = getStoreSettings(db);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    storeSettings: publicStoreSettings(settings)
  });
});

module.exports = router;
