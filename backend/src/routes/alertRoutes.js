/* ==========================================================================
   ElectroMart - Phase 111 customer alert subscription routes
   --------------------------------------------------------------------------
   Mounted at /api/alerts. Authenticated shoppers manage price-drop watches,
   back-in-stock subscriptions and their notification history. Foreign alert
   ids answer 403 FORBIDDEN_RESOURCE_ACCESS.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const { sendForbiddenResource } = require("../lib/resourceOwnership");
const {
  buildAlertSummary,
  cancelBackInStockSubscription,
  cancelPriceAlert,
  createBackInStockSubscription,
  createOrUpdatePriceAlert,
  ensureAlertCollections,
  findProduct,
  listBackInStockSubscriptions,
  listNotificationHistory,
  listPriceAlerts,
  markAllNotificationsRead,
  markNotificationRead,
  updatePriceAlert
} = require("../lib/alertSubscriptionEngine");

const router = express.Router();
router.use(requireAuth);

router.get("/", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  return res.json({
    ok: true,
    summary: buildAlertSummary(db, req.user),
    priceAlerts: listPriceAlerts(db, req.user, { status: "all" }),
    backInStock: listBackInStockSubscriptions(db, req.user),
    history: listNotificationHistory(db, req.user, { limit: 50 })
  });
});

router.get("/price-drop", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const alerts = listPriceAlerts(db, req.user, { status: req.query.status || "all" });
  return res.json({ ok: true, count: alerts.length, alerts });
});

router.post("/price-drop", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const product = findProduct(db, body.productId || body.product && body.product.id);
  if (!product) {
    return res.status(404).json({ code: "PRODUCT_NOT_FOUND", message: "Product not found." });
  }
  const result = createOrUpdatePriceAlert(db, req.user, product, body);
  if (!result.ok) {
    return res.status(result.status || 400).json({ code: result.code || "ALERT_INVALID", message: result.message });
  }
  writeDb(db);
  return res.status(result.status || 201).json({
    ok: true,
    duplicate: Boolean(result.duplicate),
    message: result.duplicate ? "Price-drop alert updated." : "Price-drop alert created.",
    alert: listPriceAlerts(db, req.user, { status: "all" }).find((item) => item.id === result.alert.id) || result.alert,
    summary: buildAlertSummary(db, req.user)
  });
});

router.patch("/price-drop/:id", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const result = updatePriceAlert(db, req.user, req.params.id, req.body && typeof req.body === "object" ? req.body : {});
  if (!result.ok) {
    if (result.status === 403) return sendForbiddenResource(res);
    return res.status(result.status || 400).json({ code: result.code || "ALERT_INVALID", message: result.message });
  }
  writeDb(db);
  return res.json({ ok: true, message: "Price-drop alert updated.", alert: result.alert, summary: buildAlertSummary(db, req.user) });
});

router.delete("/price-drop/:id", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const result = cancelPriceAlert(db, req.user, req.params.id);
  if (!result.ok) {
    if (result.status === 403) return sendForbiddenResource(res);
    return res.status(result.status || 400).json({ code: result.code || "ALERT_INVALID", message: result.message });
  }
  writeDb(db);
  return res.json({ ok: true, message: result.message, alert: result.alert, summary: buildAlertSummary(db, req.user) });
});

router.get("/back-in-stock", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const subscriptions = listBackInStockSubscriptions(db, req.user);
  return res.json({ ok: true, count: subscriptions.length, subscriptions });
});

router.post("/back-in-stock", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const product = findProduct(db, body.productId || body.product && body.product.id);
  if (!product) {
    return res.status(404).json({ code: "PRODUCT_NOT_FOUND", message: "Product not found." });
  }
  const result = createBackInStockSubscription(db, req.user, product, body);
  if (!result.ok) {
    return res.status(result.status || 400).json({ code: result.code || "ALERT_INVALID", message: result.message });
  }
  writeDb(db);
  return res.status(result.duplicate ? 200 : 201).json({
    ok: true,
    duplicate: Boolean(result.duplicate),
    message: result.duplicate ? "You are already subscribed for this product." : "Back-in-stock alert created.",
    subscription: result.request,
    summary: buildAlertSummary(db, req.user)
  });
});

router.delete("/back-in-stock/:id", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const result = cancelBackInStockSubscription(db, req.user, req.params.id);
  if (!result.ok) {
    if (result.status === 403) return sendForbiddenResource(res);
    return res.status(result.status || 400).json({ code: result.code || "ALERT_INVALID", message: result.message });
  }
  writeDb(db);
  return res.json({ ok: true, message: result.message, request: result.request, summary: buildAlertSummary(db, req.user) });
});

router.get("/history", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const history = listNotificationHistory(db, req.user, {
    alertType: req.query.alertType || "all",
    read: req.query.read || "all",
    limit: req.query.limit || 50
  });
  return res.json({
    ok: true,
    count: history.length,
    unread: history.filter((item) => item.read !== true).length,
    history
  });
});

router.post("/history/:id/read", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const result = markNotificationRead(db, req.user, req.params.id);
  if (!result.ok) {
    if (result.status === 403) return sendForbiddenResource(res);
    return res.status(result.status || 400).json({ code: result.code || "NOTIFICATION_INVALID", message: result.message });
  }
  writeDb(db);
  return res.json({ ok: true, message: "Notification marked as read.", notification: result.notification, summary: buildAlertSummary(db, req.user) });
});

router.post("/history/read-all", (req, res) => {
  const db = readDb();
  ensureAlertCollections(db);
  const result = markAllNotificationsRead(db, req.user);
  writeDb(db);
  return res.json({ ok: true, marked: result.marked, message: "All notifications marked as read.", summary: buildAlertSummary(db, req.user) });
});

module.exports = router;
