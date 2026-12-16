/* ==========================================================================
   ElectroMart — tax invoice API (Phase 80)
   --------------------------------------------------------------------------
   The storefront and Seller Central render invoices client-side from an order.
   This endpoint exposes the same summary over REST so tax paperwork can be
   fetched by the shopper who owns the order — and by nobody else.

     GET /api/invoices/:id   (`:id` is the order id, optionally prefixed INV-)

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
  canAccessOrderResource,
  sendForbiddenResource
} = require("../lib/resourceOwnership");

const router = express.Router();

function normalizeInvoiceOrderId(rawId) {
  const trimmed = String(rawId || "").trim();
  return trimmed.replace(/^inv-?/i, "");
}

function toAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0;
}

function buildInvoiceSummary(order) {
  const items = Array.isArray(order.items) ? order.items : [];
  return {
    id: `INV-${order.id}`,
    orderId: String(order.id || ""),
    status: String(order.status || ""),
    paymentStatus: String(order.paymentStatus || ""),
    paymentMethod: String(order.paymentMethod || ""),
    currency: "INR",
    issuedAt: String(order.createdAt || order.updatedAt || ""),
    customerName: String(order.customerName || ""),
    shippingAddress: String(order.shippingAddress || ""),
    items: items.map((item) => ({
      productId: String(item.productId || item.id || ""),
      name: String(item.name || ""),
      quantity: Number(item.quantity || item.qty || 0),
      unitPrice: toAmount(item.price || item.unitPrice),
      lineTotal: toAmount(item.lineTotal || item.total || 0)
    })),
    subtotal: toAmount(order.subtotal),
    discount: toAmount(order.discount),
    shipping: toAmount(order.shipping),
    tax: toAmount(order.tax),
    total: toAmount(order.total)
  };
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

  return res.json({
    ok: true,
    invoice: buildInvoiceSummary(order)
  });
});

module.exports = router;
module.exports.buildInvoiceSummary = buildInvoiceSummary;
module.exports.normalizeInvoiceOrderId = normalizeInvoiceOrderId;
