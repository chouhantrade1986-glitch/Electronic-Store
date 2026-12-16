/* ==========================================================================
   ElectroMart — Phase 83 Seller Central analytics route
   --------------------------------------------------------------------------
   `GET /api/admin/analytics/summary` is the only analytics surface exposed to
   the seller. It is deliberately triple-gated:

     1. A valid bearer token (requireAuth).
     2. The `admin` role (requireAdmin) — customers and sellers never see it.
     3. A session that already passed the step-up OTP (adminMfa claim), so a
        stolen password alone can never export revenue or fraud signals.

   Responses are marked `Cache-Control: no-store` because they contain real
   revenue, buyer behaviour and security anomaly data.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb } = require("../lib/db");
const {
  requireAdmin,
  requireAdminTwoFactorSession,
  requireAuth
} = require("../middleware/authMiddleware");
const { ensureSecurityAuditLog } = require("../lib/adminSecurity");
const { buildAnalyticsSummary } = require("../lib/sellerAnalytics");
const { isSqliteProductQueriesEnabled, listSqliteProducts } = require("../lib/sqliteProducts");
const { isSqliteOrderPaymentQueriesEnabled, listSqliteOrders } = require("../lib/sqliteOrdersPayments");

const router = express.Router();

router.use(requireAuth, requireAdmin, requireAdminTwoFactorSession);

function resolveProducts(db) {
  if (isSqliteProductQueriesEnabled()) {
    return listSqliteProducts({ status: "all" });
  }
  return Array.isArray(db.products) ? db.products : [];
}

function resolveOrders(db) {
  if (isSqliteOrderPaymentQueriesEnabled()) {
    return listSqliteOrders({});
  }
  return Array.isArray(db.orders) ? db.orders : [];
}

router.get("/summary", (req, res) => {
  const db = readDb();
  ensureSecurityAuditLog(db);
  const requestedDays = Number(req.query && req.query.days);
  const summary = buildAnalyticsSummary({
    orders: resolveOrders(db),
    products: resolveProducts(db),
    securityAuditLog: db.securityAuditLog,
    days: requestedDays
  });

  res.set("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.set("Pragma", "no-cache");
  return res.json({
    ok: true,
    ...summary
  });
});

module.exports = router;
