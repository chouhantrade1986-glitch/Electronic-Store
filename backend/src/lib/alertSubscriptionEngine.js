/* ==========================================================================
   ElectroMart - Phase 111 Price-Drop & Back-in-Stock alert subscriptions
   --------------------------------------------------------------------------
   Server-backed alert subscriptions:
     - `db.priceAlerts` stores per-user price-drop watches with target prices
       and an append-only subscription history.
     - Back-in-stock subscriptions reuse the Phase 16 `db.backInStockRequests`
       store (now attached to the signed-in user) and the existing dispatch
       pipeline.
     - `db.alertNotifications` plus `db.backInStockNotifications` provide a
       unified, readable notification history for customers and admins.
   ========================================================================== */
"use strict";

const { randomUUID } = require("crypto");
const {
  createBackInStockRequest,
  ensureBackInStockCollections,
  setBackInStockRequestStatus
} = require("./backInStock");

const PRICE_ALERT_STATUSES = new Set(["active", "paused", "notified", "cancelled"]);
const ALERT_TYPES = ["price_drop", "back_in_stock"];

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function cleanText(value, maxLength) {
  const text = String(value === undefined || value === null ? "" : value).trim();
  return typeof maxLength === "number" ? text.slice(0, maxLength) : text;
}

function toIsoDate(value, fallback) {
  const ms = Date.parse(String(value || ""));
  if (Number.isFinite(ms)) return new Date(ms).toISOString();
  const fallbackMs = Date.parse(String(fallback || ""));
  if (Number.isFinite(fallbackMs)) return new Date(fallbackMs).toISOString();
  return new Date().toISOString();
}

function normalizeEmail(value) {
  return cleanText(value).toLowerCase();
}

function ensureAlertCollections(db) {
  if (!db || typeof db !== "object") return { priceAlerts: [], alertNotifications: [] };
  ensureBackInStockCollections(db);
  if (!Array.isArray(db.priceAlerts)) db.priceAlerts = [];
  if (!Array.isArray(db.alertNotifications)) db.alertNotifications = [];
  return { priceAlerts: db.priceAlerts, alertNotifications: db.alertNotifications };
}

function findProduct(db, productId) {
  const id = cleanText(productId);
  if (!id) return null;
  return (Array.isArray(db.products) ? db.products : []).find((item) => item && String(item.id || "") === id) || null;
}

function buildProductSnapshot(product = {}) {
  return {
    id: cleanText(product.id),
    name: cleanText(product.name || product.title) || "Unknown Product",
    brand: cleanText(product.brand) || "ElectroMart",
    sku: cleanText(product.sku),
    price: asNumber(product.price, 0),
    stock: asNumber(product.stock, 0),
    image: cleanText(product.image || (Array.isArray(product.images) ? product.images[0] : ""))
  };
}

function normalizeAlertStatus(value) {
  const raw = cleanText(value).toLowerCase();
  return PRICE_ALERT_STATUSES.has(raw) ? raw : "active";
}

function normalizePriceAlert(item = {}) {
  const createdAt = toIsoDate(item.createdAt);
  const currentPrice = asNumber(item.currentPriceAtSubscribe, 0);
  const targetRaw = item.targetPrice === undefined || item.targetPrice === null || item.targetPrice === ""
    ? null
    : asNumber(item.targetPrice, NaN);
  const targetPrice = Number.isFinite(targetRaw) && targetRaw > 0 ? targetRaw : null;
  const history = (Array.isArray(item.history) ? item.history : [])
    .map((entry) => ({
      event: cleanText(entry && entry.event, 40) || "subscribed",
      at: toIsoDate(entry && (entry.at || entry.createdAt), createdAt),
      price: asNumber(entry && entry.price, currentPrice),
      targetPrice: entry && entry.targetPrice !== undefined && entry.targetPrice !== null ? asNumber(entry.targetPrice, 0) : targetPrice,
      note: cleanText(entry && entry.note, 240)
    }))
    .sort((left, right) => Date.parse(left.at) - Date.parse(right.at));
  if (!history.length) {
    history.push({ event: "subscribed", at: createdAt, price: currentPrice, targetPrice, note: "" });
  }
  return {
    id: cleanText(item.id) || randomUUID(),
    userId: cleanText(item.userId),
    email: normalizeEmail(item.email),
    productId: cleanText(item.productId),
    product: {
      id: cleanText(item.product && item.product.id) || cleanText(item.productId),
      name: cleanText(item.product && item.product.name) || "Unknown Product",
      brand: cleanText(item.product && item.product.brand) || "ElectroMart",
      sku: cleanText(item.product && item.product.sku),
      price: asNumber(item.product && item.product.price, currentPrice),
      stock: asNumber(item.product && item.product.stock, 0),
      image: cleanText(item.product && item.product.image)
    },
    targetPrice,
    currentPriceAtSubscribe: currentPrice,
    status: normalizeAlertStatus(item.status),
    source: cleanText(item.source, 40) || "product-page",
    createdAt,
    updatedAt: toIsoDate(item.updatedAt, createdAt),
    triggeredAt: item.triggeredAt ? toIsoDate(item.triggeredAt) : "",
    notifiedAt: item.notifiedAt ? toIsoDate(item.notifiedAt) : "",
    cancelledAt: item.cancelledAt ? toIsoDate(item.cancelledAt) : "",
    lastNotifiedPrice: item.lastNotifiedPrice !== undefined && item.lastNotifiedPrice !== null && Number.isFinite(Number(item.lastNotifiedPrice))
      ? Number(item.lastNotifiedPrice)
      : null,
    history
  };
}

function buildPriceAlertView(alert, product) {
  const normalized = normalizePriceAlert(alert);
  const liveProduct = product || null;
  const currentPrice = liveProduct ? asNumber(liveProduct.price, normalized.product.price) : normalized.product.price;
  const currentStock = liveProduct ? asNumber(liveProduct.stock, 0) : normalized.product.stock;
  const targetPrice = normalized.targetPrice;
  const eligible = normalized.status === "active" && currentPrice > 0
    && currentPrice < normalized.currentPriceAtSubscribe
    && (targetPrice === null || currentPrice <= targetPrice);
  const dropFromSubscribe = Math.max(0, Math.round((normalized.currentPriceAtSubscribe - currentPrice) * 100) / 100);
  const dropPercent = normalized.currentPriceAtSubscribe > 0
    ? Math.round((dropFromSubscribe / normalized.currentPriceAtSubscribe) * 100)
    : 0;
  return {
    ...normalized,
    product: {
      ...normalized.product,
      name: liveProduct ? cleanText(liveProduct.name || liveProduct.title) || normalized.product.name : normalized.product.name,
      brand: liveProduct ? cleanText(liveProduct.brand) || normalized.product.brand : normalized.product.brand,
      sku: liveProduct ? cleanText(liveProduct.sku) || normalized.product.sku : normalized.product.sku,
      price: currentPrice,
      stock: currentStock,
      image: liveProduct ? cleanText(liveProduct.image || (Array.isArray(liveProduct.images) ? liveProduct.images[0] : "")) || normalized.product.image : normalized.product.image
    },
    currentPrice,
    currentStock,
    priceDropFromSubscribe: dropFromSubscribe,
    priceDropPercent: dropPercent,
    wouldTrigger: eligible,
    statusLabel: normalized.status.charAt(0).toUpperCase() + normalized.status.slice(1)
  };
}

function canManagePriceAlert(user, alert) {
  if (!user || !alert) return false;
  if (user.role === "admin") return true;
  const userId = cleanText(user.id);
  if (userId && alert.userId && userId === alert.userId) return true;
  const email = normalizeEmail(user.email);
  return Boolean(email && alert.email && email === alert.email && !alert.userId);
}

function createOrUpdatePriceAlert(db, user, product, payload = {}) {
  ensureAlertCollections(db);
  if (!user || !user.id) {
    return { ok: false, status: 401, code: "AUTH_REQUIRED", message: "Sign in to create a price-drop alert." };
  }
  if (!product || !product.id) {
    return { ok: false, status: 404, code: "PRODUCT_NOT_FOUND", message: "Product not found." };
  }
  const currentPrice = asNumber(product.price, 0);
  if (!(currentPrice > 0)) {
    return { ok: false, status: 400, code: "PRICE_UNAVAILABLE", message: "Price-drop alerts require a valid product price." };
  }
  const rawTarget = payload.targetPrice !== undefined ? payload.targetPrice : payload.target;
  let targetPrice = null;
  if (rawTarget !== undefined && rawTarget !== null && String(rawTarget).trim() !== "") {
    const parsed = asNumber(rawTarget, NaN);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > currentPrice) {
      return { ok: false, status: 400, code: "INVALID_TARGET_PRICE", message: "Target price must be greater than zero and not exceed the current price." };
    }
    targetPrice = Math.round(parsed * 100) / 100;
  }
  const now = toIsoDate(payload.now || new Date().toISOString());
  const snapshot = buildProductSnapshot(product);
  const email = normalizeEmail(payload.email || user.email);
  const existing = db.priceAlerts.find((item) =>
    item
    && String(item.productId || "") === String(product.id)
    && String(item.userId || "") === String(user.id)
    && normalizeAlertStatus(item.status) !== "cancelled"
  );
  if (existing) {
    const previous = normalizePriceAlert(existing);
    const previousTarget = previous.targetPrice;
    previous.targetPrice = targetPrice;
    previous.status = payload.reactivate === false ? previous.status : "active";
    previous.email = email || previous.email;
    previous.product = snapshot;
    previous.currentPriceAtSubscribe = currentPrice;
    previous.updatedAt = now;
    previous.triggeredAt = "";
    previous.notifiedAt = "";
    previous.lastNotifiedPrice = null;
    previous.history.push({
      event: previousTarget !== targetPrice ? "target_updated" : "resubscribed",
      at: now,
      price: currentPrice,
      targetPrice,
      note: previousTarget !== targetPrice ? `Target price updated to INR ${targetPrice === null ? "any drop" : targetPrice}.` : "Alert reactivated."
    });
    const index = db.priceAlerts.indexOf(existing);
    db.priceAlerts[index] = previous;
    return { ok: true, status: 200, duplicate: true, alert: previous };
  }
  const alert = normalizePriceAlert({
    id: randomUUID(),
    userId: user.id,
    email,
    productId: product.id,
    product: snapshot,
    targetPrice,
    currentPriceAtSubscribe: currentPrice,
    status: "active",
    source: payload.source || "product-page",
    createdAt: now,
    updatedAt: now,
    history: [{
      event: "subscribed",
      at: now,
      price: currentPrice,
      targetPrice,
      note: targetPrice === null ? "Notify on any price drop." : `Target price INR ${targetPrice}.`
    }]
  });
  db.priceAlerts.push(alert);
  return { ok: true, status: 201, duplicate: false, alert };
}

function listPriceAlerts(db, user, filters = {}) {
  ensureAlertCollections(db);
  if (!user) return [];
  const statusFilter = cleanText(filters.status).toLowerCase();
  const userId = cleanText(user.id);
  const email = normalizeEmail(user.email);
  return db.priceAlerts
    .filter((item) => {
      const alert = normalizePriceAlert(item);
      if (!(alert.userId === userId || (email && alert.email === email && !alert.userId))) return false;
      if (statusFilter && statusFilter !== "all" && alert.status !== statusFilter) return false;
      return true;
    })
    .map((item) => buildPriceAlertView(item, findProduct(db, item.productId)))
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
}

function updatePriceAlert(db, user, alertId, patch = {}) {
  ensureAlertCollections(db);
  const index = db.priceAlerts.findIndex((item) => item && String(item.id || "") === String(alertId || ""));
  if (index === -1) {
    return { ok: false, status: 404, code: "ALERT_NOT_FOUND", message: "Price alert not found." };
  }
  const alert = normalizePriceAlert(db.priceAlerts[index]);
  if (!canManagePriceAlert(user, alert)) {
    return { ok: false, status: 403, code: "FORBIDDEN_RESOURCE_ACCESS", message: "You can only manage your own alerts." };
  }
  const now = toIsoDate(patch.now || new Date().toISOString());
  const product = findProduct(db, alert.productId);
  const currentPrice = product ? asNumber(product.price, alert.currentPriceAtSubscribe) : alert.currentPriceAtSubscribe;
  if (patch.targetPrice !== undefined) {
    const rawTarget = patch.targetPrice;
    if (rawTarget === null || rawTarget === "") {
      alert.targetPrice = null;
    } else {
      const parsed = asNumber(rawTarget, NaN);
      if (!Number.isFinite(parsed) || parsed <= 0 || parsed > currentPrice) {
        return { ok: false, status: 400, code: "INVALID_TARGET_PRICE", message: "Target price must be greater than zero and not exceed the current price." };
      }
      alert.targetPrice = Math.round(parsed * 100) / 100;
    }
  }
  if (patch.status !== undefined) {
    const nextStatus = normalizeAlertStatus(patch.status);
    alert.status = nextStatus;
    if (nextStatus === "cancelled") alert.cancelledAt = now;
    if (nextStatus === "active") {
      alert.triggeredAt = "";
      alert.notifiedAt = "";
    }
  }
  if (patch.email) alert.email = normalizeEmail(patch.email);
  alert.updatedAt = now;
  alert.history.push({
    event: patch.status === "cancelled" ? "cancelled" : patch.status === "paused" ? "paused" : "updated",
    at: now,
    price: currentPrice,
    targetPrice: alert.targetPrice,
    note: cleanText(patch.note, 240)
  });
  db.priceAlerts[index] = alert;
  return { ok: true, status: 200, alert: buildPriceAlertView(alert, product) };
}

function cancelPriceAlert(db, user, alertId) {
  const result = updatePriceAlert(db, user, alertId, { status: "cancelled", note: "Price alert cancelled." });
  if (!result.ok) return result;
  return { ...result, message: "Price alert cancelled." };
}

function createBackInStockSubscription(db, user, product, payload = {}) {
  ensureAlertCollections(db);
  if (!user || !user.id) {
    return { ok: false, status: 401, code: "AUTH_REQUIRED", message: "Sign in to subscribe to back-in-stock alerts." };
  }
  if (!product || !product.id) {
    return { ok: false, status: 404, code: "PRODUCT_NOT_FOUND", message: "Product not found." };
  }
  if (asNumber(product.stock, 0) > 0) {
    return { ok: false, status: 409, code: "PRODUCT_IN_STOCK", message: "Product is already in stock." };
  }
  const result = createBackInStockRequest(db, product, {
    ...payload,
    email: payload.email || user.email,
    name: payload.name || user.name || "",
    source: payload.source || "product-page"
  });
  if (!result.ok) return result;
  result.request.userId = user.id;
  result.request.alertType = "back_in_stock";
  result.request.updatedAt = new Date().toISOString();
  return { ...result, ok: true };
}

function canManageBackInStock(user, request) {
  if (!user || !request) return false;
  if (user.role === "admin") return true;
  if (user.id && request.userId && String(user.id) === String(request.userId)) return true;
  const email = normalizeEmail(user.email);
  return Boolean(email && normalizeEmail(request.email) === email);
}

function listBackInStockSubscriptions(db, user, filters = {}) {
  ensureAlertCollections(db);
  if (!user) return [];
  const includeAll = filters.includeAll === true || user.role === "admin";
  const statusFilter = cleanText(filters.status).toLowerCase();
  const userId = cleanText(user.id);
  const email = normalizeEmail(user.email);
  return db.backInStockRequests
    .filter((request) => {
      if (!includeAll && !(String(request.userId || "") === userId || (email && normalizeEmail(request.email) === email))) return false;
      const status = String(request.status || "open").toLowerCase();
      if (statusFilter && statusFilter !== "all" && status !== statusFilter) return false;
      if (!filters.includeUnsubscribed && statusFilter !== "unsubscribed" && status === "unsubscribed") return false;
      return true;
    })
    .map((request) => {
      const product = findProduct(db, request.productId) || request.product || {};
      return {
        ...request,
        alertType: "back_in_stock",
        status: String(request.status || "open").toLowerCase(),
        product: buildProductSnapshot(product),
        currentPrice: asNumber(product.price, 0),
        currentStock: asNumber(product.stock, 0),
        inStockNow: asNumber(product.stock, 0) > 0
      };
    })
    .sort((left, right) => Date.parse(right.createdAt || 0) - Date.parse(left.createdAt || 0));
}

function cancelBackInStockSubscription(db, user, requestId) {
  ensureAlertCollections(db);
  const request = db.backInStockRequests.find((item) => item && String(item.id || "") === String(requestId || ""));
  if (!request) {
    return { ok: false, status: 404, code: "ALERT_NOT_FOUND", message: "Back-in-stock subscription not found." };
  }
  if (!canManageBackInStock(user, request)) {
    return { ok: false, status: 403, code: "FORBIDDEN_RESOURCE_ACCESS", message: "You can only manage your own alerts." };
  }
  const result = setBackInStockRequestStatus(db, request.id, "unsubscribed");
  if (!result.ok) return result;
  return { ...result, message: "Back-in-stock alert cancelled." };
}

function resolveEmailMode() {
  return String(process.env.BACK_IN_STOCK_EMAIL_MODE || "simulated").trim().toLowerCase();
}

function buildPriceDropNotification(alert, product, previousPrice, now) {
  const price = asNumber(product.price, 0);
  const productName = cleanText(product.name || product.title) || alert.product.name || "Your saved product";
  const targetNote = alert.targetPrice !== null ? ` (target INR ${alert.targetPrice})` : "";
  return {
    id: randomUUID(),
    alertType: "price_drop",
    alertId: alert.id,
    userId: alert.userId,
    email: alert.email,
    productId: String(product.id),
    productName,
    productImage: cleanText(product.image || (Array.isArray(product.images) ? product.images[0] : "")),
    previousPrice: asNumber(previousPrice, alert.currentPriceAtSubscribe),
    newPrice: price,
    targetPrice: alert.targetPrice,
    channel: "email",
    status: "sent",
    read: false,
    subject: `Price drop: ${productName} is now INR ${price}`,
    message: `Good news from ElectroMart. ${productName} dropped from INR ${asNumber(previousPrice, alert.currentPriceAtSubscribe)} to INR ${price}${targetNote}.`,
    createdAt: now,
    sentAt: now
  };
}

function dispatchPriceDropAlerts(db, product, meta = {}) {
  ensureAlertCollections(db);
  const productId = cleanText(product && product.id);
  const price = asNumber(product && product.price, 0);
  if (!productId || !(price > 0)) {
    return { matched: 0, sent: 0, queued: 0, failed: 0, notifications: [] };
  }
  const now = toIsoDate(meta.now || new Date().toISOString());
  const previousPrice = meta.previousPrice !== undefined ? asNumber(meta.previousPrice, price) : null;
  const mode = resolveEmailMode();
  const notifications = [];
  const matchedAlerts = db.priceAlerts.filter((item) => {
    const alert = normalizePriceAlert(item);
    if (alert.productId !== productId || alert.status !== "active") return false;
    const baseline = previousPrice !== null ? previousPrice : alert.currentPriceAtSubscribe;
    const priceDropped = meta.force === true || price < baseline;
    const meetsTarget = alert.targetPrice === null || price <= alert.targetPrice;
    return priceDropped && meetsTarget;
  });
  for (const item of matchedAlerts) {
    const alert = normalizePriceAlert(item);
    const notification = buildPriceDropNotification(alert, product, previousPrice !== null ? previousPrice : alert.currentPriceAtSubscribe, now);
    if (mode === "disabled") {
      notification.status = "queued";
      notification.sentAt = null;
    }
    db.alertNotifications.push({ ...notification });
    alert.status = "notified";
    alert.triggeredAt = now;
    alert.notifiedAt = notification.sentAt;
    alert.lastNotifiedPrice = price;
    alert.updatedAt = now;
    alert.history.push({
      event: "price_dropped",
      at: now,
      price,
      targetPrice: alert.targetPrice,
      note: `Price dropped from INR ${asNumber(previousPrice, alert.currentPriceAtSubscribe)} to INR ${price}.`
    });
    const index = db.priceAlerts.findIndex((entry) => entry && entry.id === alert.id);
    if (index !== -1) db.priceAlerts[index] = alert;
    notifications.push(notification);
  }
  return {
    matched: matchedAlerts.length,
    sent: notifications.filter((item) => item.status === "sent").length,
    queued: notifications.filter((item) => item.status === "queued").length,
    failed: 0,
    notifications
  };
}

function runPriceDropAlertCheck(db, meta = {}) {
  ensureAlertCollections(db);
  const totals = { matched: 0, sent: 0, queued: 0, failed: 0, products: 0, notifications: [] };
  const activeProductIds = Array.from(new Set(db.priceAlerts
    .map((item) => normalizePriceAlert(item))
    .filter((alert) => alert.status === "active")
    .map((alert) => alert.productId)));
  for (const productId of activeProductIds) {
    const product = findProduct(db, productId);
    if (!product) continue;
    totals.products += 1;
    const result = dispatchPriceDropAlerts(db, product, { ...meta, previousPrice: undefined, now: meta.now || new Date().toISOString() });
    totals.matched += result.matched;
    totals.sent += result.sent;
    totals.queued += result.queued;
    totals.failed += result.failed;
    totals.notifications.push(...result.notifications);
  }
  return totals;
}

function listNotificationHistory(db, user, filters = {}) {
  ensureAlertCollections(db);
  if (!user) return [];
  const isAdminAll = user.role === "admin" && filters.all === true;
  const userId = cleanText(user.id);
  const email = normalizeEmail(user.email);
  const backInStockById = new Map((db.backInStockRequests || []).map((request) => [String(request.id || ""), request]));
  const priceHistory = db.alertNotifications.map((item) => ({
    ...item,
    alertType: "price_drop",
    read: item.read === true,
    createdAt: toIsoDate(item.createdAt)
  }));
  const backHistory = db.backInStockNotifications.map((item) => {
    const request = backInStockById.get(String(item.requestId || ""));
    return {
      ...item,
      alertType: "back_in_stock",
      alertId: item.requestId || "",
      userId: request && request.userId ? request.userId : (item.userId || ""),
      productName: (request && request.product && request.product.name) || item.productName || "Your saved product",
      read: item.read === true,
      createdAt: toIsoDate(item.createdAt),
      sentAt: item.sentAt ? toIsoDate(item.sentAt) : null
    };
  });
  const typeFilter = cleanText(filters.alertType).toLowerCase();
  const readFilter = cleanText(filters.read).toLowerCase();
  return [...priceHistory, ...backHistory]
    .filter((item) => {
      if (!isAdminAll && !(String(item.userId || "") === userId || (email && normalizeEmail(item.email) === email))) return false;
      if (typeFilter && typeFilter !== "all" && item.alertType !== typeFilter) return false;
      if (readFilter === "read" && item.read !== true) return false;
      if (readFilter === "unread" && item.read === true) return false;
      return true;
    })
    .sort((left, right) => Date.parse(right.createdAt || 0) - Date.parse(left.createdAt || 0))
    .slice(0, Math.max(1, Math.min(200, asNumber(filters.limit, 50))));
}

function canReadNotification(user, notification) {
  if (!user || !notification) return false;
  if (user.role === "admin") return true;
  if (user.id && notification.userId && String(user.id) === String(notification.userId)) return true;
  const email = normalizeEmail(user.email);
  return Boolean(email && normalizeEmail(notification.email) === email);
}

function markNotificationRead(db, user, notificationId) {
  ensureAlertCollections(db);
  const id = cleanText(notificationId);
  const priceNotification = db.alertNotifications.find((item) => item && String(item.id || "") === id);
  if (priceNotification) {
    if (!canReadNotification(user, priceNotification)) {
      return { ok: false, status: 403, code: "FORBIDDEN_RESOURCE_ACCESS", message: "You can only manage your own notifications." };
    }
    priceNotification.read = true;
    priceNotification.readAt = new Date().toISOString();
    return { ok: true, status: 200, notification: priceNotification };
  }
  const backNotification = db.backInStockNotifications.find((item) => item && String(item.id || "") === id);
  if (backNotification) {
    const request = db.backInStockRequests.find((item) => String(item.id || "") === String(backNotification.requestId || ""));
    const scoped = { ...backNotification, userId: request && request.userId ? request.userId : "" };
    if (!canReadNotification(user, scoped)) {
      return { ok: false, status: 403, code: "FORBIDDEN_RESOURCE_ACCESS", message: "You can only manage your own notifications." };
    }
    backNotification.read = true;
    backNotification.readAt = new Date().toISOString();
    return { ok: true, status: 200, notification: backNotification };
  }
  return { ok: false, status: 404, code: "NOTIFICATION_NOT_FOUND", message: "Notification not found." };
}

function markAllNotificationsRead(db, user) {
  const history = listNotificationHistory(db, user, { limit: 200 });
  let marked = 0;
  history.forEach((item) => {
    if (item.read === true) return;
    const result = markNotificationRead(db, user, item.id);
    if (result.ok) marked += 1;
  });
  return { ok: true, marked };
}

function buildAlertSummary(db, user) {
  ensureAlertCollections(db);
  const priceAlerts = listPriceAlerts(db, user, { status: "all" });
  const backInStock = listBackInStockSubscriptions(db, user, { includeUnsubscribed: true });
  const history = listNotificationHistory(db, user, { limit: 200 });
  return {
    priceAlerts: priceAlerts.length,
    activePriceAlerts: priceAlerts.filter((item) => item.status === "active").length,
    notifiedPriceAlerts: priceAlerts.filter((item) => item.status === "notified").length,
    backInStock: backInStock.filter((item) => item.status === "open" || item.status === "queued" || item.status === "notified").length,
    notifications: history.length,
    unreadNotifications: history.filter((item) => item.read !== true).length,
    updatedAt: new Date().toISOString()
  };
}

module.exports = {
  ALERT_TYPES,
  PRICE_ALERT_STATUSES,
  buildAlertSummary,
  buildPriceAlertView,
  buildProductSnapshot,
  canManageBackInStock,
  canManagePriceAlert,
  cancelBackInStockSubscription,
  cancelPriceAlert,
  createBackInStockSubscription,
  createOrUpdatePriceAlert,
  dispatchPriceDropAlerts,
  ensureAlertCollections,
  findProduct,
  listBackInStockSubscriptions,
  listNotificationHistory,
  listPriceAlerts,
  markAllNotificationsRead,
  markNotificationRead,
  normalizePriceAlert,
  runPriceDropAlertCheck,
  updatePriceAlert
};
