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
const { normalizeErrorBatch, recordErrorReports } = require("../lib/errorBoundaryStore");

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

/**
 * Phase 113 - Error-boundary beacon. Accepts sanitized client runtime errors
 * in a bounded in-memory store; never reads/writes the database and never
 * accepts authorization headers, query strings or user identifiers.
 */
router.post("/errors", (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const reports = normalizeErrorBatch(body);
  if (!reports.length) {
    return res.status(400).json({
      ok: false,
      code: "INVALID_ERROR_REPORT",
      message: "Provide at least one valid ElectroMart error report."
    });
  }
  const accepted = recordErrorReports(reports);
  return res.status(202).json({
    ok: true,
    accepted: accepted.length,
    stored: true
  });
});

module.exports = router;
