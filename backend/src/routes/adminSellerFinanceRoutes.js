/* ==========================================================================
   ElectroMart - Phase 122 Seller Central finance & order ops routes
   --------------------------------------------------------------------------
   Mounted at /api/admin/seller-finance. Triple-gated with auth + admin role +
   step-up 2FA. Exposes:

     GET  /api/admin/seller-finance/exports/orders(.csv)
     GET  /api/admin/seller-finance/exports/refunds(.csv)
     GET  /api/admin/seller-finance/exports/gst(.csv)
     GET  /api/admin/seller-finance/rto-risk
     GET  /api/admin/seller-finance/digests
     POST /api/admin/seller-finance/digests/run

   Every export, risk view and digest run writes an admin audit entry and all
   responses are marked no-store. No third-party marketplace branding is used.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const {
  requireAdmin,
  requireAdminTwoFactorSession,
  requireAuth
} = require("../middleware/authMiddleware");
const piiEncryption = require("../middleware/piiEncryption");
const {
  appendAdminAuditEntry,
  ensureAdminAuditTrailCollection
} = require("../lib/adminAuditTrail");
const {
  buildRtoRiskReport,
  buildSellerFinanceExport,
  ensureSellerFinanceCollections,
  getLatestSellerDigest,
  runDailySellerDigest
} = require("../lib/sellerFinanceEngine");
const { logError } = require("../lib/logger");

const router = express.Router();
router.use(requireAuth, requireAdmin, requireAdminTwoFactorSession);

function recordSellerFinanceAudit(db, req, entry = {}) {
  ensureAdminAuditTrailCollection(db);
  return appendAdminAuditEntry(db, {
    actorId: req && req.user && req.user.id ? req.user.id : "",
    actorEmail: req && req.user && req.user.email ? req.user.email : "",
    actorName: req && req.user && req.user.name ? req.user.name : "",
    requestId: req && req.requestId ? req.requestId : "",
    ip: String(req && req.ip ? req.ip : "").split(",")[0].trim(),
    category: "seller_finance",
    ...entry
  });
}

function setNoStore(res) {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate");
}

const EXPORT_ACTION_LABELS = Object.freeze({
  orders: "Orders CSV exported",
  refunds: "Refunds CSV exported",
  gst: "GST tax split CSV exported"
});

async function serveCsvExport(kind, req, res) {
  return withWriteLock(async () => {
    const db = readDb();
    ensureSellerFinanceCollections(db);
    const result = buildSellerFinanceExport(db, kind, {
      from: req.query.from,
      to: req.query.to,
      status: req.query.status,
      taxType: req.query.taxType
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({
        ok: false,
        code: result.code || "EXPORT_FAILED",
        message: result.message || "Unable to build the requested export.",
        ...(result.errors ? { errors: result.errors } : {})
      });
    }

    recordSellerFinanceAudit(db, req, {
      actionKey: `seller_finance_${kind}_csv_exported`,
      actionLabel: EXPORT_ACTION_LABELS[kind] || "Seller finance CSV exported",
      entityType: "seller_finance_export",
      entityId: kind,
      summary: `Exported ${result.rowCount} ${kind} row(s) in INR (${result.currency}).`,
      details: {
        kind,
        rowCount: result.rowCount,
        currency: result.currency,
        filename: result.filename,
        from: req.query.from || "",
        to: req.query.to || "",
        status: req.query.status || "",
        taxType: req.query.taxType || "",
        totals: result.totals
      }
    });
    writeDb(db);

    setNoStore(res);
    res.setHeader("Content-Type", result.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.status(200).send(result.csv);
  });
}

router.get(["/exports/orders", "/exports/orders.csv"], async (req, res, next) => {
  try {
    return await serveCsvExport("orders", req, res);
  } catch (error) {
    return next(error);
  }
});
router.get(["/exports/refunds", "/exports/refunds.csv"], async (req, res, next) => {
  try {
    return await serveCsvExport("refunds", req, res);
  } catch (error) {
    return next(error);
  }
});
router.get(["/exports/gst", "/exports/gst.csv"], async (req, res, next) => {
  try {
    return await serveCsvExport("gst", req, res);
  } catch (error) {
    return next(error);
  }
});

router.get(["/rto-risk", "/rto-risk/summary"], async (req, res, next) => {
  try {
    return await withWriteLock(async () => {
      const db = readDb();
      ensureSellerFinanceCollections(db);
      const report = buildRtoRiskReport(db, {
        language: req.query.lang || req.query.language || "en",
        limit: req.query.limit || 50
      });
      recordSellerFinanceAudit(db, req, {
        actionKey: "seller_ops_rto_risk_viewed",
        actionLabel: "Courier and RTO risk report viewed",
        entityType: "seller_ops_rto_risk",
        entityId: "summary",
        summary: `Viewed RTO risk report: ${report.summary.highRisk} high-risk order(s), ${report.summary.highRiskCodOrders} high-risk COD order(s).`,
        details: {
          language: report.language,
          currency: report.currency,
          totalOrders: report.summary.totalOrders,
          highRisk: report.summary.highRisk,
          mediumRisk: report.summary.mediumRisk,
          lowRisk: report.summary.lowRisk,
          highRiskCodOrders: report.summary.highRiskCodOrders,
          codVerificationRequired: report.summary.codVerificationRequired
        }
      });
      writeDb(db);
      setNoStore(res);
      return res.json({ ...report, auditLogged: true });
    });
  } catch (error) {
    return next(error);
  }
});

router.get(["/digests", "/digest/latest"], (req, res) => {
  const db = readDb();
  ensureSellerFinanceCollections(db);
  const payload = getLatestSellerDigest(db);
  setNoStore(res);
  return res.json(payload);
});

router.post(["/digests/run", "/digest/run"], piiEncryption, (req, res) => {
  try {
    const db = readDb();
    ensureSellerFinanceCollections(db);
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const result = runDailySellerDigest(db, {
      dateKey: body.dateKey || body.date,
      force: body.force === true,
      now: body.now || new Date(),
      actor: req.user && req.user.email ? req.user.email : "admin",
      trigger: "admin"
    });
    if (!result.ok) {
      return res.status(result.status || 400).json({
        ok: false,
        code: result.code || "DIGEST_FAILED",
        message: result.message || "Unable to generate the seller digest."
      });
    }
    const digest = result.digest;
    recordSellerFinanceAudit(db, req, {
      actionKey: result.mutated
        ? "seller_daily_digest_generated"
        : "seller_daily_digest_duplicate_checked",
      actionLabel: result.mutated
        ? "Daily seller digest generated"
        : "Existing daily seller digest reused",
      entityType: "seller_daily_digest",
      entityId: digest.dateKey,
      summary: result.mutated
        ? `Generated daily seller digest for ${digest.dateKey}: ${digest.sales.netOrders} net order(s), ${digest.inventory.totalRestockUnits} restock unit(s) suggested.`
        : `Daily seller digest for ${digest.dateKey} already existed; reused without duplicating.`,
      details: {
        dateKey: digest.dateKey,
        duplicate: result.duplicate,
        mutated: result.mutated,
        revision: digest.revision,
        currency: digest.currency,
        netOrders: digest.sales.netOrders,
        netRevenueInr: digest.sales.netRevenueInr,
        lowStockCount: digest.inventory.counts.low,
        outOfStockCount: digest.inventory.counts.out,
        restockUnits: digest.inventory.totalRestockUnits
      }
    });
    writeDb(db);
    setNoStore(res);
    return res.json({
      ok: result.ok,
      duplicate: result.duplicate,
      alreadyGenerated: result.alreadyGenerated,
      mutated: result.mutated,
      currency: result.currency,
      digest,
      auditLogged: true
    });
  } catch (error) {
    logError("seller_finance_digest_route_failed", {
      message: error && error.message ? error.message : String(error)
    });
    return res.status(500).json({
      ok: false,
      code: "SELLER_FINANCE_ERROR",
      message: "Unable to generate the seller digest right now."
    });
  }
});

module.exports = router;
