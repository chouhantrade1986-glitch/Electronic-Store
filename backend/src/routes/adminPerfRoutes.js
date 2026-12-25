/* ==========================================================================
   ElectroMart — Phase 112 Seller Central Web Vitals summary
   --------------------------------------------------------------------------
   Mounted at /api/admin/perf. Admin + step-up 2FA gated. Read-only summary of
   p75 Web Vitals ratings from the in-memory telemetry buffer.
   ========================================================================== */
"use strict";

const express = require("express");
const { requireAdmin, requireAdminTwoFactorSession, requireAuth } = require("../middleware/authMiddleware");
const { buildVitalsSummary, getRecentVitals, METRIC_THRESHOLDS } = require("../lib/webVitalsStore");
const { buildErrorSummary, getRecentErrors } = require("../lib/errorBoundaryStore");

const router = express.Router();
router.use(requireAuth, requireAdmin, requireAdminTwoFactorSession);

router.get("/vitals", (req, res) => {
  const summary = buildVitalsSummary();
  const limit = Math.max(1, Math.min(100, Number(req.query.limit) || 20));
  return res.json({
    ok: true,
    summary: {
      sampleCount: summary.sampleCount,
      maxSamples: summary.maxSamples,
      metrics: summary.metrics
    },
    recent: getRecentVitals(limit),
    thresholds: METRIC_THRESHOLDS
  });
});

/**
 * Phase 113 - Read-only summary of sanitized client/server error-boundary
 * reports. Triple-gated (auth + admin + 2FA session) and never cached.
 */
router.get("/errors", (req, res) => {
  const limit = Math.max(1, Math.min(50, Number(req.query.limit) || 10));
  const summary = buildErrorSummary({ limit });
  return res.json({
    ok: true,
    generatedAt: summary.generatedAt,
    summary: {
      totalReports: summary.totalReports,
      maxReports: summary.maxReports,
      uniqueIssues: summary.uniqueIssues,
      countsByKind: summary.countsByKind,
      countsByRoute: summary.countsByRoute,
      topIssues: summary.topIssues
    },
    recent: getRecentErrors(limit)
  });
});

module.exports = router;
