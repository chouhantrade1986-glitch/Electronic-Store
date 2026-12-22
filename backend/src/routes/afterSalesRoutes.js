/* ==========================================================================
   ElectroMart - Phase 108 customer after-sales (RMA) routes
   --------------------------------------------------------------------------
   Mounted at /api/after-sales. Every read proves ownership before returning
   a case: the authenticated shopper owns the case (or the linked order), or
   the caller is a verified admin. Foreign ids answer 403
   FORBIDDEN_RESOURCE_ACCESS so probing leaks nothing.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const {
  canAccessOrderResource,
  sendForbiddenResource
} = require("../lib/resourceOwnership");
const {
  AFTER_SALES_REASON_LABELS,
  AFTER_SALES_RESOLUTION_LABELS,
  AFTER_SALES_STATUS_LABELS,
  REFUND_DESTINATION_LABELS,
  buildAfterSalesSummary,
  ensureAfterSalesCollections,
  getAfterSalesStatusesForType,
  isFinalAfterSalesStatus,
  normalizeAfterSalesCase
} = require("../lib/afterSalesCases");

const router = express.Router();

function formatLabel(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "Update";
  return raw.charAt(0).toUpperCase() + raw.slice(1).replace(/_/g, " ");
}

function buildAfterSalesCaseView(caseItem) {
  const normalizedCase = normalizeAfterSalesCase(caseItem);
  const timeline = Array.isArray(normalizedCase.timeline)
    ? [...normalizedCase.timeline].sort((left, right) => new Date(left.createdAt || 0).getTime() - new Date(right.createdAt || 0).getTime())
    : [];
  const latestUpdate = timeline.length ? timeline[timeline.length - 1] : null;
  return {
    ...normalizedCase,
    timeline,
    typeLabel: formatLabel(normalizedCase.type),
    resolutionLabel: AFTER_SALES_RESOLUTION_LABELS[normalizedCase.resolution] || formatLabel(normalizedCase.resolution),
    reasonLabel: AFTER_SALES_REASON_LABELS[normalizedCase.reason] || formatLabel(normalizedCase.reason),
    statusLabel: AFTER_SALES_STATUS_LABELS[normalizedCase.status] || formatLabel(normalizedCase.status),
    refundDestinationLabel: REFUND_DESTINATION_LABELS[normalizedCase.refundDestination] || formatLabel(normalizedCase.refundDestination),
    latestUpdate,
    final: isFinalAfterSalesStatus(normalizedCase.status),
    statusOptions: getAfterSalesStatusesForType(normalizedCase.type)
  };
}

function findLinkedOrder(db, orderId) {
  const normalizedOrderId = String(orderId || "").trim();
  if (!normalizedOrderId) return null;
  return (Array.isArray(db.orders) ? db.orders : []).find((order) => order && order.id === normalizedOrderId) || null;
}

function canAccessCase(db, user, caseItem) {
  if (!caseItem || !user) return false;
  const userId = String(user.id || "").trim();
  const caseUserId = String(caseItem.userId || "").trim();
  if (userId && caseUserId && userId === caseUserId) {
    return true;
  }
  const order = findLinkedOrder(db, caseItem.orderId);
  if (order) {
    return canAccessOrderResource(user, order);
  }
  return false;
}

router.get("/my", requireAuth, (req, res) => {
  const db = readDb();
  ensureAfterSalesCollections(db);
  const requestedOrderId = String(req.query.orderId || "").trim();
  const requestedStatus = String(req.query.status || "").trim().toLowerCase();
  const requestedType = String(req.query.type || "").trim().toLowerCase();

  const cases = db.afterSalesCases
    .filter((item) => canAccessCase(db, req.user, item))
    .filter((item) => !requestedOrderId || String(item.orderId || "") === requestedOrderId)
    .filter((item) => !requestedStatus || requestedStatus === "all" || String(item.status || "") === requestedStatus)
    .filter((item) => !requestedType || requestedType === "all" || String(item.type || "") === requestedType)
    .map((item) => buildAfterSalesCaseView(item))
    .sort((left, right) => new Date(right.updatedAt || right.createdAt || 0).getTime() - new Date(left.updatedAt || left.createdAt || 0).getTime());

  return res.json({
    ok: true,
    count: cases.length,
    summary: buildAfterSalesSummary(cases),
    cases
  });
});

router.get("/:id", requireAuth, (req, res) => {
  const db = readDb();
  ensureAfterSalesCollections(db);
  const caseId = String(req.params.id || "").trim();
  const caseItem = db.afterSalesCases.find((item) =>
    item
    && (
      String(item.id || "") === caseId
      || (item.rmaNumber && String(item.rmaNumber) === caseId)
    )
  );
  if (!caseItem) {
    return res.status(404).json({ message: "After-sales case not found." });
  }
  if (!canAccessCase(db, req.user, caseItem)) {
    return sendForbiddenResource(res);
  }

  const order = findLinkedOrder(db, caseItem.orderId);
  return res.json({
    ok: true,
    caseItem: buildAfterSalesCaseView(caseItem),
    order: order
      ? {
          id: order.id,
          status: order.status,
          paymentStatus: order.paymentStatus,
          total: Number(order.total || 0),
          currency: order.currency || "INR",
          items: Array.isArray(order.items) ? order.items : []
        }
      : null
  });
});

module.exports = router;
module.exports.buildAfterSalesCaseView = buildAfterSalesCaseView;
