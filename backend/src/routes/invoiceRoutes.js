/* ==========================================================================
   ElectroMart - tax invoice API (Phase 81)
   --------------------------------------------------------------------------
   The storefront and Seller Central render invoices client-side from an order.
   This endpoint exposes the same GST summary over REST so tax paperwork can be
   fetched by the shopper who owns the order - and by nobody else.

     GET /api/invoices/:id   (`:id` is the order id, optionally prefixed INV-)

   Phase 81 additions:
     - ElectroMart seller identity (legal name, address, GSTIN, PAN, Delhi 07)
     - category-aware HSN codes (8517 mobile / 8471 computing)
     - CGST 9% + SGST 9% for intra-state supply, IGST 18% otherwise
     - itemized taxable values, GST split, shipping and INR grand total

   Ownership is enforced with the shared IDOR guard: a mismatched caller gets
   403 FORBIDDEN_RESOURCE_ACCESS instead of another shopper's invoice.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const {
  getSqliteOrderById,
  isSqliteOrderPaymentQueriesEnabled
} = require("../lib/sqliteOrdersPayments");
const {
  isSqliteProductQueriesEnabled,
  listSqliteProducts
} = require("../lib/sqliteProducts");
const {
  canAccessOrderResource,
  sendForbiddenResource
} = require("../lib/resourceOwnership");
const { buildGstInvoice } = require("../lib/gstInvoice");

const router = express.Router();

function normalizeInvoiceOrderId(rawId) {
  const trimmed = String(rawId || "").trim();
  return trimmed.replace(/^inv-?/i, "");
}

function loadInvoiceProducts(db) {
  if (isSqliteProductQueriesEnabled()) {
    const sqliteProducts = listSqliteProducts();
    if (Array.isArray(sqliteProducts) && sqliteProducts.length > 0) {
      return sqliteProducts;
    }
  }
  return Array.isArray(db && db.products) ? db.products : [];
}

function buildInvoiceSummary(order, options = {}) {
  return buildGstInvoice(order, options);
}

function wantsRejectDrift(req) {
  const raw = req && req.query ? req.query.rejectDrift : "";
  const flag = String(raw === undefined || raw === null ? "" : raw).trim().toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes";
}

router.get("/:id", requireAuth, (req, res) => {
  const orderId = normalizeInvoiceOrderId(req.params.id);
  if (!orderId) {
    return res.status(400).json({
      code: "INVALID_INVOICE_ID",
      message: "A valid invoice id is required."
    });
  }

  const db = readDb();
  const order = isSqliteOrderPaymentQueriesEnabled()
    ? getSqliteOrderById(orderId)
    : (Array.isArray(db.orders) ? db.orders : []).find((item) => item && item.id === orderId);

  if (!order) {
    return res.status(404).json({
      code: "INVOICE_NOT_FOUND",
      message: "Invoice not found."
    });
  }

  if (!canAccessOrderResource(req.user, order)) {
    return sendForbiddenResource(res);
  }

  const rejectDrift = wantsRejectDrift(req);
  try {
    const invoice = buildInvoiceSummary(order, {
      products: loadInvoiceProducts(db),
      rejectDrift
    });
    return res.json({
      ok: true,
      invoice,
      reconciliation: invoice.reconciliation || null,
      pricingSnapshot: invoice.pricingSnapshot || (order.pricingSnapshot && typeof order.pricingSnapshot === "object"
        ? order.pricingSnapshot
        : null)
    });
  } catch (error) {
    if (error && (error.code === "INVOICE_DRIFT_DETECTED" || error.code === "INVOICE_SNAPSHOT_HASH_MISMATCH")) {
      return res.status(error.status || 409).json({
        ok: false,
        code: error.code,
        message: error.message || "Invoice reconciliation failed.",
        reconciliation: error.reconciliation || {
          source: "canonical_snapshot",
          status: "rejected",
          consistent: false,
          driftDetected: error.code === "INVOICE_DRIFT_DETECTED",
          rejected: true,
          mismatches: []
        }
      });
    }
    throw error;
  }
});

module.exports = router;
module.exports.buildInvoiceSummary = buildInvoiceSummary;
module.exports.normalizeInvoiceOrderId = normalizeInvoiceOrderId;
module.exports.loadInvoiceProducts = loadInvoiceProducts;
