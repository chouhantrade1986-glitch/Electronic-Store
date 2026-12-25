/* ==========================================================================
   ElectroMart - Phase 111 Seller Central alert management routes
   --------------------------------------------------------------------------
   Mounted at /api/admin/alerts. Admin + step-up 2FA gated. Lists every
   price-drop and back-in-stock subscription plus notification history, runs
   price-drop checks and updates alert statuses with audit entries.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb } = require("../lib/db");
const { requireAdmin, requireAdminTwoFactorSession, requireAuth } = require("../middleware/authMiddleware");
const { appendAdminAuditEntry, ensureAdminAuditTrailCollection } = require("../lib/adminAuditTrail");
const { dispatchBackInStockNotifications, setBackInStockRequestStatus } = require("../lib/backInStock");
const {
  PRICE_ALERT_STATUSES,
  buildAlertSummary,
  buildPriceAlertView,
  cancelPriceAlert,
  dispatchPriceDropAlerts,
  ensureAlertCollections,
  findProduct,
  listBackInStockSubscriptions,
  listNotificationHistory,
  listPriceAlerts,
  runPriceDropAlertCheck,
  updatePriceAlert
} = require("../lib/alertSubscriptionEngine");

const router = express.Router();
router.use(requireAuth, requireAdmin, requireAdminTwoFactorSession);

function recordAdminAudit(db, req, entry = {}) {
  ensureAdminAuditTrailCollection(db);
  return appendAdminAuditEntry(db, {
    actorId: req && req.user && req.user.id ? req.user.id : "",
    actorEmail: req && req.user && req.user.email ? req.user.email : "",
    actorName: req && req.user && req.user.name ? req.user.name : "",
    requestId: req && req.requestId ? req.requestId : "",
    ip: String(req && req.ip ? req.ip : "").split(",")[0].trim(),
    ...entry
  });
}

router.get("/", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const priceAlerts = db.priceAlerts
    .map((item) => buildPriceAlertView(item, findProduct(db, item.productId)))
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
  const backInStock = listBackInStockSubscriptions(db, req.user, {
    includeAll: true,
    includeUnsubscribed: true,
    status: req.query.status || "all"
  });
  const history = listNotificationHistory(db, req.user, {
    all: true,
    alertType: req.query.alertType || "all",
    limit: req.query.limit || 100
  });
  const summary = buildAlertSummary(db, req.user);
  return res.json({
    ok: true,
    summary,
    priceAlerts,
    backInStock,
    history,
    statuses: Array.from(PRICE_ALERT_STATUSES),
    labels: {
      alertTypes: [
        { value: "price_drop", label: "Price drop" },
        { value: "back_in_stock", label: "Back in stock" }
      ]
    }
  });
});

router.post("/price-drop/run", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const productId = String(body.productId || "").trim();
  let result;
  if (productId) {
    const product = findProduct(db, productId);
    if (!product) {
      return res.status(404).json({ code: "PRODUCT_NOT_FOUND", message: "Product not found." });
    }
    const previousPrice = body.previousPrice !== undefined ? Number(body.previousPrice) : undefined;
    if (body.force !== true && !Number.isFinite(previousPrice)) {
      return res.status(400).json({ code: "PREVIOUS_PRICE_REQUIRED", message: "Provide previousPrice or force=true to run a price-drop check." });
    }
    result = dispatchPriceDropAlerts(db, product, {
      previousPrice: Number.isFinite(previousPrice) ? previousPrice : product.price + 1,
      force: body.force === true,
      now: body.now
    });
    result = { ...result, products: 1 };
  } else {
    result = runPriceDropAlertCheck(db, { now: body.now });
  }
  recordAdminAudit(db, req, {
    category: "alerts",
    actionKey: "price_drop_alerts_run",
    actionLabel: "Price-drop alerts checked",
    entityType: "alert",
    entityId: productId || "all",
    summary: `Price-drop check matched ${result.matched}, sent ${result.sent}, queued ${result.queued}.`,
    details: { productId: productId || "all", matched: result.matched, sent: result.sent, queued: result.queued, failed: result.failed }
  });
  writeDb(db);
  return res.json({
    ok: true,
    message: `Price-drop alerts processed. Matched: ${result.matched}, Sent: ${result.sent}, Queued: ${result.queued}.`,
    result: {
      matched: result.matched,
      sent: result.sent,
      queued: result.queued,
      failed: result.failed,
      products: result.products || 0,
      notifications: result.notifications || []
    },
    summary: buildAlertSummary(db, req.user)
  });
});

router.patch("/price-drop/:id", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const result = updatePriceAlert(db, req.user, req.params.id, req.body && typeof req.body === "object" ? req.body : {});
  if (!result.ok) {
    return res.status(result.status || 400).json({ code: result.code || "ALERT_INVALID", message: result.message });
  }
  recordAdminAudit(db, req, {
    category: "alerts",
    actionKey: "price_alert_updated",
    actionLabel: "Price alert updated",
    entityType: "price_alert",
    entityId: req.params.id,
    summary: `Updated price alert ${req.params.id} (status: ${result.alert.status}).`,
    details: { status: result.alert.status, targetPrice: result.alert.targetPrice, productId: result.alert.productId }
  });
  writeDb(db);
  return res.json({ ok: true, message: "Price alert updated.", alert: result.alert, summary: buildAlertSummary(db, req.user) });
});

router.delete("/price-drop/:id", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const result = cancelPriceAlert(db, req.user, req.params.id);
  if (!result.ok) {
    return res.status(result.status || 400).json({ code: result.code || "ALERT_INVALID", message: result.message });
  }
  recordAdminAudit(db, req, {
    category: "alerts",
    actionKey: "price_alert_cancelled",
    actionLabel: "Price alert cancelled",
    entityType: "price_alert",
    entityId: req.params.id,
    summary: `Cancelled price alert ${req.params.id}.`
  });
  writeDb(db);
  return res.json({ ok: true, message: result.message, alert: result.alert, summary: buildAlertSummary(db, req.user) });
});

router.patch("/back-in-stock/:id/status", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const status = String(req.body && req.body.status ? req.body.status : "").trim().toLowerCase();
  const result = setBackInStockRequestStatus(db, req.params.id, status);
  if (!result.ok) {
    return res.status(result.status || 400).json({ code: "ALERT_INVALID", message: result.message });
  }
  recordAdminAudit(db, req, {
    category: "alerts",
    actionKey: "back_in_stock_alert_updated",
    actionLabel: "Back-in-stock alert updated",
    entityType: "back_in_stock_alert",
    entityId: req.params.id,
    summary: `Updated back-in-stock subscription ${req.params.id} to ${result.request.status}.`,
    details: { status: result.request.status, productId: result.request.productId }
  });
  writeDb(db);
  return res.json({ ok: true, message: "Back-in-stock subscription updated.", request: result.request, summary: buildAlertSummary(db, req.user) });
});

router.post("/back-in-stock/:productId/notify", async (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const product = findProduct(db, req.params.productId);
  if (!product) {
    return res.status(404).json({ code: "PRODUCT_NOT_FOUND", message: "Product not found." });
  }
  if (Number(product.stock || 0) <= 0) {
    return res.status(400).json({ code: "PRODUCT_OUT_OF_STOCK", message: "Cannot notify shoppers while the product is out of stock." });
  }
  try {
    const summary = await dispatchBackInStockNotifications(db, product, {
      triggeredBy: "manual-notify",
      triggeredFrom: "admin-alerts"
    });
    recordAdminAudit(db, req, {
      category: "alerts",
      actionKey: "back_in_stock_notifications_sent",
      actionLabel: "Back-in-stock notifications dispatched",
      entityType: "product",
      entityId: product.id,
      summary: `Back-in-stock notifications for ${product.name || product.id}: sent ${summary.sent}, queued ${summary.queued}, failed ${summary.failed}.`,
      details: { ...summary, productId: product.id }
    });
    writeDb(db);
    return res.json({
      ok: true,
      message: `Notifications processed. Sent: ${summary.sent}, Queued: ${summary.queued}, Failed: ${summary.failed}.`,
      summary,
      alertSummary: buildAlertSummary(db, req.user)
    });
  } catch (error) {
    return res.status(500).json({ code: "NOTIFICATION_DISPATCH_FAILED", message: error.message || "Unable to process notifications." });
  }
});

module.exports = router;
