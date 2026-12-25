/* ==========================================================================
   ElectroMart — Phase 112 public Web Vitals beacon route
   --------------------------------------------------------------------------
   Mounted at /api/perf. Accepts anonymous beacon batches from the storefront
   RUM collector and stores them only in the bounded in-memory ring buffer.
   No database reads/writes and no authentication data are accepted.
   ========================================================================== */
"use strict";

const express = require("express");
const { normalizeBatch, recordVitalSamples } = require("../lib/webVitalsStore");

const router = express.Router();

router.post("/vitals", (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const samples = normalizeBatch(body);
  if (!samples.length) {
    return res.status(400).json({
      ok: false,
      code: "INVALID_VITALS_PAYLOAD",
      message: "Provide at least one valid ElectroMart Web Vitals metric."
    });
  }
  const accepted = recordVitalSamples(samples);
  return res.status(202).json({
    ok: true,
    accepted: accepted.length,
    stored: true
  });
});

module.exports = router;
