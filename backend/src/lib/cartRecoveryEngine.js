/* ==========================================================================
   ElectroMart - Phase 120 server-backed cart recovery & retention engine
   --------------------------------------------------------------------------
   Server-authoritative abandoned-cart tracking, opt-in aware reminder
   scheduling, coupon connection and recovered-revenue attribution in INR.

     - Cart events arrive from signed-in shoppers and are re-priced from the
       catalogue, never from client-supplied prices.
     - Reminders respect `notificationPreferences.cartRecoveryEnabled` and the
       existing Email / SMS / WhatsApp channel toggles (SMS and WhatsApp also
       require a verified mobile number).
     - The scheduler is idempotent: each stage is recorded on the cart, due
       windows advance after a run, and repeated runs at the same instant send
       nothing extra.
     - Recovery coupons are validated through the Phase 82/109 coupon engine
       before being included in a reminder.
     - Orders placed after a reminder are attributed as recovered carts with
       their INR order value for the 2FA-gated Seller Central summary.
   ========================================================================== */
"use strict";

const { randomUUID } = require("crypto");
const { normalizeNotificationPreferences } = require("./notificationPreferences");
const {
  isPhoneVerifiedForCurrentMobile,
  isValidPhone
} = require("./phoneVerification");
const {
  evaluateCouponRecord,
  findCouponRecord,
  normalizeCouponCode
} = require("./couponEngine");
const { sendNotificationPayload } = require("./orderNotifications");
const {
  SUPPORTED_CART_RECOVERY_LANGUAGES,
  buildCartRecoveryMessage,
  formatInr,
  normalizeCartRecoveryLanguage,
  roundInr
} = require("./cartRecoveryTemplates");

const CART_RECOVERY_EVENT_TYPES = Object.freeze([
  "cart_updated",
  "cart_cleared",
  "checkout_started",
  "order_placed"
]);

const CART_RECOVERY_EVENT_ALIASES = Object.freeze({
  cart_updated: "cart_updated",
  cart_opened: "cart_updated",
  cart_viewed: "cart_updated",
  cart_synced: "cart_updated",
  cart_item_added: "cart_updated",
  cart_item_removed: "cart_updated",
  quantity_updated: "cart_updated",
  cart_cleared: "cart_cleared",
  cart_emptied: "cart_cleared",
  cart_deleted: "cart_cleared",
  checkout_started: "checkout_started",
  order_placed: "order_placed",
  purchase_completed: "order_placed",
  order_completed: "order_placed"
});

const CART_RECOVERY_STATUSES = Object.freeze([
  "active",
  "abandoned",
  "recovered",
  "converted",
  "cleared",
  "expired"
]);

const DEFAULT_CART_RECOVERY_SETTINGS = Object.freeze({
  enabled: true,
  firstReminderDelayMinutes: 60,
  reminderIntervalHours: 24,
  maxReminders: 2,
  expiryDays: 14,
  maxCartsPerRun: 25,
  channels: Object.freeze(["email", "sms", "whatsapp"]),
  couponCode: "",
  defaultLanguage: "en"
});

const MAX_EVENT_HISTORY = 1000;
const MAX_REMINDER_HISTORY = 1000;

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function cleanText(value, maxLength) {
  const text = String(value === undefined || value === null ? "" : value).trim();
  return typeof maxLength === "number" ? text.slice(0, maxLength) : text;
}

function toIso(value, fallback = new Date().toISOString()) {
  const parsed = new Date(value || fallback);
  if (Number.isNaN(parsed.getTime())) {
    const fallbackDate = new Date(fallback);
    return Number.isNaN(fallbackDate.getTime()) ? new Date().toISOString() : fallbackDate.toISOString();
  }
  return parsed.toISOString();
}

function toMs(value, fallback = 0) {
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeEmail(value) {
  return cleanText(value).toLowerCase();
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value));
}

function resolveStoreBaseUrl(overrideBaseUrl) {
  const raw = String(
    overrideBaseUrl
    || process.env.PUBLIC_STORE_BASE_URL
    || process.env.STORE_BASE_URL
    || "http://localhost:5500"
  ).trim();
  return raw.replace(/\/+$/, "");
}

function normalizeChannels(value) {
  const list = Array.isArray(value)
    ? value
    : String(value || "")
      .split(",")
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean);
  const normalized = [...new Set(list.filter((item) => ["email", "sms", "whatsapp"].includes(item)))];
  return normalized.length ? normalized : ["email"];
}

function normalizeRecoverySettings(value = {}, overrides = {}) {
  const source = value && typeof value === "object" ? value : {};
  const merged = { ...source, ...(overrides && typeof overrides === "object" ? overrides : {}) };
  const defaultLanguage = normalizeCartRecoveryLanguage(
    merged.defaultLanguage !== undefined ? merged.defaultLanguage : DEFAULT_CART_RECOVERY_SETTINGS.defaultLanguage
  );
  return {
    enabled: merged.enabled === undefined ? DEFAULT_CART_RECOVERY_SETTINGS.enabled : merged.enabled !== false && merged.enabled !== "false",
    firstReminderDelayMinutes: Math.max(0, Math.min(60 * 24 * 14, asNumber(merged.firstReminderDelayMinutes, DEFAULT_CART_RECOVERY_SETTINGS.firstReminderDelayMinutes))),
    reminderIntervalHours: Math.max(1, Math.min(24 * 30, asNumber(merged.reminderIntervalHours, DEFAULT_CART_RECOVERY_SETTINGS.reminderIntervalHours))),
    maxReminders: Math.max(1, Math.min(10, Math.floor(asNumber(merged.maxReminders, DEFAULT_CART_RECOVERY_SETTINGS.maxReminders)))),
    expiryDays: Math.max(1, Math.min(90, asNumber(merged.expiryDays, DEFAULT_CART_RECOVERY_SETTINGS.expiryDays))),
    maxCartsPerRun: Math.max(1, Math.min(200, Math.floor(asNumber(merged.maxCartsPerRun, DEFAULT_CART_RECOVERY_SETTINGS.maxCartsPerRun)))),
    channels: normalizeChannels(merged.channels !== undefined ? merged.channels : DEFAULT_CART_RECOVERY_SETTINGS.channels),
    couponCode: normalizeCouponCode(merged.couponCode || ""),
    defaultLanguage
  };
}

function ensureCartRecoveryCollections(db) {
  if (!db || typeof db !== "object") {
    return {
      carts: [],
      events: [],
      reminders: [],
      runs: [],
      settings: normalizeRecoverySettings({})
    };
  }
  if (!Array.isArray(db.cartRecoveryCarts)) db.cartRecoveryCarts = [];
  if (!Array.isArray(db.cartRecoveryEvents)) db.cartRecoveryEvents = [];
  if (!Array.isArray(db.cartRecoveryReminders)) db.cartRecoveryReminders = [];
  if (!Array.isArray(db.cartRecoveryRuns)) db.cartRecoveryRuns = [];
  db.cartRecoverySettings = normalizeRecoverySettings(db.cartRecoverySettings || {});
  return {
    carts: db.cartRecoveryCarts,
    events: db.cartRecoveryEvents,
    reminders: db.cartRecoveryReminders,
    runs: db.cartRecoveryRuns,
    settings: db.cartRecoverySettings
  };
}

function resolveCartRecoverySettings(db, overrides = {}) {
  ensureCartRecoveryCollections(db);
  return normalizeRecoverySettings(db.cartRecoverySettings || {}, overrides);
}

function findUserById(db, userId) {
  const id = cleanText(userId);
  if (!id) return null;
  return (Array.isArray(db.users) ? db.users : []).find((entry) => entry && String(entry.id || "") === id) || null;
}

function normalizeCartItems(db, rawItems) {
  const entries = [];
  if (Array.isArray(rawItems)) {
    rawItems.forEach((item) => {
      if (item && typeof item === "object") {
        entries.push({
          productId: cleanText(item.productId || item.id || item.product && item.product.id),
          quantity: Math.max(0, Math.floor(asNumber(item.quantity !== undefined ? item.quantity : item.qty, 0)))
        });
      }
    });
  } else if (rawItems && typeof rawItems === "object") {
    Object.keys(rawItems).forEach((productId) => {
      entries.push({
        productId: cleanText(productId),
        quantity: Math.max(0, Math.floor(asNumber(rawItems[productId], 0)))
      });
    });
  }

  const quantities = new Map();
  entries.forEach((entry) => {
    if (!entry.productId || entry.quantity <= 0) return;
    quantities.set(entry.productId, Math.min(99, (quantities.get(entry.productId) || 0) + entry.quantity));
  });

  const products = Array.isArray(db && db.products) ? db.products : [];
  const items = [];
  quantities.forEach((quantity, productId) => {
    const product = products.find((entry) => entry && String(entry.id || "") === productId);
    if (!product) return;
    const unitPrice = roundInr(product.price, 0);
    if (!(unitPrice > 0)) return;
    items.push({
      productId,
      name: cleanText(product.name || product.title, 160) || "ElectroMart Product",
      brand: cleanText(product.brand, 80) || "ElectroMart",
      image: cleanText(product.image || (Array.isArray(product.images) ? product.images[0] : ""), 500),
      quantity,
      unitPrice,
      lineTotal: roundInr(unitPrice * quantity, 0)
    });
  });

  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = roundInr(items.reduce((sum, item) => sum + item.lineTotal, 0), 0);
  return { items, itemCount, subtotal, currency: "INR" };
}

function normalizeCartRecord(cart) {
  const source = cart && typeof cart === "object" ? cart : {};
  const items = Array.isArray(source.items) ? source.items.map((item) => ({
    productId: cleanText(item.productId),
    name: cleanText(item.name, 160) || "ElectroMart Product",
    brand: cleanText(item.brand, 80) || "ElectroMart",
    image: cleanText(item.image, 500),
    quantity: Math.max(1, Math.floor(asNumber(item.quantity, 1))),
    unitPrice: roundInr(item.unitPrice, 0),
    lineTotal: roundInr(item.lineTotal, 0)
  })) : [];
  const reminders = Array.isArray(source.reminders) ? source.reminders : [];
  const status = cleanText(source.status).toLowerCase();
  return {
    id: cleanText(source.id) || randomUUID(),
    userId: cleanText(source.userId),
    email: normalizeEmail(source.email),
    mobile: cleanText(source.mobile),
    currency: "INR",
    items,
    itemCount: Math.max(0, Math.floor(asNumber(source.itemCount, items.reduce((sum, item) => sum + item.quantity, 0)))),
    subtotal: roundInr(source.subtotal, 0),
    status: CART_RECOVERY_STATUSES.includes(status) ? status : "active",
    createdAt: toIso(source.createdAt),
    updatedAt: toIso(source.updatedAt, source.createdAt),
    lastActivityAt: toIso(source.lastActivityAt, source.updatedAt || source.createdAt),
    checkoutStartedAt: source.checkoutStartedAt ? toIso(source.checkoutStartedAt) : "",
    clearedAt: source.clearedAt ? toIso(source.clearedAt) : "",
    expiredAt: source.expiredAt ? toIso(source.expiredAt) : "",
    reminderCount: Math.max(0, Math.floor(asNumber(source.reminderCount, 0))),
    reminders,
    sentStages: Array.isArray(source.sentStages) ? source.sentStages.map((item) => String(item)) : [],
    lastReminderAt: source.lastReminderAt ? toIso(source.lastReminderAt) : "",
    nextReminderAt: source.nextReminderAt ? toIso(source.nextReminderAt) : "",
    lastReminderStatus: cleanText(source.lastReminderStatus),
    couponCode: normalizeCouponCode(source.couponCode || ""),
    language: normalizeCartRecoveryLanguage(source.language || ""),
    recoveredAt: source.recoveredAt ? toIso(source.recoveredAt) : "",
    convertedOrderId: cleanText(source.convertedOrderId),
    orderTotal: roundInr(source.orderTotal, 0),
    recoveredRevenue: roundInr(source.recoveredRevenue, 0),
    source: cleanText(source.source, 60) || "storefront"
  };
}

function buildCartPublicView(cart) {
  if (!cart) return null;
  const normalized = normalizeCartRecord(cart);
  return {
    ...normalized,
    subtotalFormatted: formatInr(normalized.subtotal),
    recoveredRevenueFormatted: formatInr(normalized.recoveredRevenue),
    orderTotalFormatted: formatInr(normalized.orderTotal),
    reminders: normalized.reminders.slice(-10)
  };
}

function recordRecoveryEvent(db, payload = {}) {
  const collections = ensureCartRecoveryCollections(db);
  const record = {
    id: randomUUID(),
    eventId: cleanText(payload.eventId, 128),
    userId: cleanText(payload.userId),
    cartId: cleanText(payload.cartId),
    eventType: cleanText(payload.eventType, 60),
    itemCount: Math.max(0, Math.floor(asNumber(payload.itemCount, 0))),
    subtotal: roundInr(payload.subtotal, 0),
    currency: "INR",
    source: cleanText(payload.source, 60) || "storefront",
    orderId: cleanText(payload.orderId),
    at: toIso(payload.at)
  };
  collections.events.unshift(record);
  if (collections.events.length > MAX_EVENT_HISTORY) {
    collections.events.length = MAX_EVENT_HISTORY;
  }
  return record;
}

function findActiveCart(db, userId) {
  const collections = ensureCartRecoveryCollections(db);
  const id = cleanText(userId);
  return collections.carts
    .map((entry, index) => ({ entry: normalizeCartRecord(entry), index }))
    .filter(({ entry }) => entry.userId === id && ["active", "abandoned"].includes(entry.status))
    .sort((left, right) => toMs(right.entry.updatedAt) - toMs(left.entry.updatedAt))[0] || null;
}

function markCartRecovered(cart, order, nowIso) {
  const orderTotal = roundInr(order && order.total, 0);
  const hadReminder = Number(cart.reminderCount || 0) > 0;
  cart.status = hadReminder ? "recovered" : "converted";
  cart.recoveredAt = nowIso;
  cart.convertedOrderId = cleanText(order && order.id);
  cart.orderTotal = roundInr(orderTotal, 0);
  cart.recoveredRevenue = hadReminder ? roundInr(orderTotal, 0) : 0;
  cart.nextReminderAt = "";
  cart.updatedAt = nowIso;
  return cart;
}

function markCartRecoveredForOrder(db, userOrId, order, options = {}) {
  if (!db || !Array.isArray(db.cartRecoveryCarts)) return null;
  const userId = typeof userOrId === "object" && userOrId ? userOrId.id : userOrId;
  const active = findActiveCart(db, userId);
  if (!active || !order) return null;
  const cart = normalizeCartRecord(active.entry);
  const nowIso = toIso(options.now || order.createdAt || new Date().toISOString());
  markCartRecovered(cart, order, nowIso);
  db.cartRecoveryCarts[active.index] = cart;
  recordRecoveryEvent(db, {
    eventId: options.eventId || `order:${cart.convertedOrderId}`,
    userId: cart.userId,
    cartId: cart.id,
    eventType: "order_placed",
    itemCount: cart.itemCount,
    subtotal: cart.subtotal,
    source: options.source || "order",
    orderId: cart.convertedOrderId,
    at: nowIso
  });
  return buildCartPublicView(cart);
}

function recordCartEvent(db, user, payload = {}, options = {}) {
  ensureCartRecoveryCollections(db);
  const fullUser = (typeof user === "object" && user && user.id ? findUserById(db, user.id) : null)
    || (typeof user === "object" ? user : null);
  if (!fullUser || !cleanText(fullUser.id)) {
    return { ok: false, status: 401, code: "AUTH_REQUIRED", message: "Sign in to sync your cart." };
  }
  const userId = cleanText(fullUser.id);
  const body = payload && typeof payload === "object" ? payload : {};
  const rawType = cleanText(body.eventType || body.type, 60).toLowerCase();
  const eventType = CART_RECOVERY_EVENT_ALIASES[rawType] || "";
  if (!eventType || !CART_RECOVERY_EVENT_TYPES.includes(eventType)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_CART_EVENT",
      message: "Supported cart events: cart_updated, cart_cleared, checkout_started and order_placed."
    };
  }
  const nowIso = toIso(options.now || new Date().toISOString());
  const eventId = cleanText(body.eventId, 128);
  if (eventId) {
    const existing = db.cartRecoveryEvents.find((entry) => entry && entry.eventId === eventId && entry.userId === userId);
    if (existing) {
      const current = findActiveCart(db, userId);
      return {
        ok: true,
        status: 200,
        duplicate: true,
        eventType,
        message: "Cart event already processed.",
        cart: current ? buildCartPublicView(current.entry) : null,
        event: existing
      };
    }
  }

  const active = findActiveCart(db, userId);
  const source = cleanText(body.source, 60) || "storefront";

  if (eventType === "cart_updated") {
    const normalized = normalizeCartItems(db, body.items);
    if (!normalized.items.length) {
      if (active) {
        const cleared = normalizeCartRecord(active.entry);
        cleared.status = "cleared";
        cleared.clearedAt = nowIso;
        cleared.updatedAt = nowIso;
        cleared.nextReminderAt = "";
        db.cartRecoveryCarts[active.index] = cleared;
        const event = recordRecoveryEvent(db, {
          eventId,
          userId,
          cartId: cleared.id,
          eventType: "cart_cleared",
          itemCount: 0,
          subtotal: 0,
          source,
          at: nowIso
        });
        return {
          ok: true,
          status: 200,
          duplicate: false,
          eventType: "cart_cleared",
          message: "Cart cleared.",
          cart: buildCartPublicView(cleared),
          event
        };
      }
      const event = recordRecoveryEvent(db, {
        eventId,
        userId,
        cartId: "",
        eventType: "cart_cleared",
        itemCount: 0,
        subtotal: 0,
        source,
        at: nowIso
      });
      return { ok: true, status: 200, duplicate: false, eventType: "cart_cleared", message: "Cart is empty.", cart: null, event };
    }

    let cart;
    if (active) {
      cart = normalizeCartRecord(active.entry);
      cart.items = normalized.items;
      cart.itemCount = normalized.itemCount;
      cart.subtotal = normalized.subtotal;
      cart.status = "active";
      cart.updatedAt = nowIso;
      cart.lastActivityAt = nowIso;
      cart.checkoutStartedAt = "";
      cart.nextReminderAt = "";
      cart.source = source;
      db.cartRecoveryCarts[active.index] = cart;
    } else {
      cart = normalizeCartRecord({
        id: randomUUID(),
        userId,
        email: fullUser.email,
        mobile: fullUser.mobile,
        items: normalized.items,
        itemCount: normalized.itemCount,
        subtotal: normalized.subtotal,
        status: "active",
        createdAt: nowIso,
        updatedAt: nowIso,
        lastActivityAt: nowIso,
        source
      });
      db.cartRecoveryCarts.push(cart);
    }
    const event = recordRecoveryEvent(db, {
      eventId,
      userId,
      cartId: cart.id,
      eventType: "cart_updated",
      itemCount: cart.itemCount,
      subtotal: cart.subtotal,
      source,
      at: nowIso
    });
    return {
      ok: true,
      status: 200,
      duplicate: false,
      eventType: "cart_updated",
      message: "Cart saved for recovery reminders.",
      cart: buildCartPublicView(cart),
      event
    };
  }

  if (eventType === "cart_cleared") {
    let cart = null;
    if (active) {
      const cleared = normalizeCartRecord(active.entry);
      cleared.status = "cleared";
      cleared.clearedAt = nowIso;
      cleared.updatedAt = nowIso;
      cleared.nextReminderAt = "";
      db.cartRecoveryCarts[active.index] = cleared;
      cart = cleared;
    }
    const event = recordRecoveryEvent(db, {
      eventId,
      userId,
      cartId: cart ? cart.id : "",
      eventType: "cart_cleared",
      itemCount: 0,
      subtotal: 0,
      source,
      at: nowIso
    });
    return { ok: true, status: 200, duplicate: false, eventType, message: "Cart cleared.", cart: buildCartPublicView(cart), event };
  }

  if (eventType === "checkout_started") {
    let cart = null;
    if (active) {
      const updated = normalizeCartRecord(active.entry);
      updated.status = "active";
      updated.lastActivityAt = nowIso;
      updated.updatedAt = nowIso;
      updated.checkoutStartedAt = nowIso;
      updated.nextReminderAt = "";
      db.cartRecoveryCarts[active.index] = updated;
      cart = updated;
    }
    const event = recordRecoveryEvent(db, {
      eventId,
      userId,
      cartId: cart ? cart.id : "",
      eventType,
      itemCount: cart ? cart.itemCount : 0,
      subtotal: cart ? cart.subtotal : 0,
      source,
      at: nowIso
    });
    return { ok: true, status: 200, duplicate: false, eventType, message: "Checkout activity noted.", cart: buildCartPublicView(cart), event };
  }

  // order_placed: verify order ownership before attribution.
  const orders = Array.isArray(db.orders) ? db.orders : [];
  const requestedOrderId = cleanText(body.orderId, 128);
  let order = null;
  if (requestedOrderId) {
    order = orders.find((entry) => entry && String(entry.id || "") === requestedOrderId) || null;
    if (!order || String(order.userId || "") !== userId) {
      return { ok: false, status: 404, code: "ORDER_NOT_FOUND", message: "Order not found for this account." };
    }
  } else {
    order = orders
      .filter((entry) => entry && String(entry.userId || "") === userId)
      .sort((left, right) => toMs(right.createdAt) - toMs(left.createdAt))[0] || null;
    if (!order) {
      return { ok: false, status: 404, code: "ORDER_NOT_FOUND", message: "No recent order found for this account." };
    }
  }
  if (!active) {
    const event = recordRecoveryEvent(db, {
      eventId,
      userId,
      cartId: "",
      eventType,
      itemCount: 0,
      subtotal: 0,
      source,
      orderId: order.id,
      at: nowIso
    });
    return { ok: true, status: 200, duplicate: false, eventType, message: "Order recorded; no active cart to recover.", cart: null, event };
  }
  const cart = normalizeCartRecord(active.entry);
  markCartRecovered(cart, order, nowIso);
  db.cartRecoveryCarts[active.index] = cart;
  const event = recordRecoveryEvent(db, {
    eventId,
    userId,
    cartId: cart.id,
    eventType,
    itemCount: cart.itemCount,
    subtotal: cart.subtotal,
    source,
    orderId: order.id,
    at: nowIso
  });
  return {
    ok: true,
    status: 200,
    duplicate: false,
    eventType,
    message: cart.status === "recovered" ? "Recovered cart attributed to this order." : "Cart converted to order.",
    cart: buildCartPublicView(cart),
    event
  };
}

function resolveRecoveryCoupon(db, subtotal, requestedCode, nowMs) {
  const code = normalizeCouponCode(requestedCode || "");
  if (!code) return null;
  const coupon = findCouponRecord(db, code);
  if (!coupon) return null;
  const evaluated = evaluateCouponRecord(coupon, subtotal, 0, {
    now: Number.isFinite(nowMs) ? nowMs : Date.now()
  });
  if (!evaluated || !evaluated.valid) return null;
  return {
    code: coupon.code,
    discount: roundInr(evaluated.discount, 0),
    total: roundInr(evaluated.total, 0)
  };
}

function resolveEligibleRecoveryChannels(user, settings) {
  const prefs = normalizeNotificationPreferences(user && user.notificationPreferences);
  if (prefs.cartRecoveryEnabled === false) return [];
  const allowed = normalizeChannels(settings && settings.channels);
  const channels = [];
  if (allowed.includes("email") && prefs.emailEnabled === true && isValidEmail(user && user.email)) {
    channels.push("email");
  }
  const phoneReady = Boolean(
    user
    && isValidPhone(user.mobile || "")
    && isPhoneVerifiedForCurrentMobile(user)
  );
  if (allowed.includes("sms") && prefs.smsEnabled === true && phoneReady) {
    channels.push("sms");
  }
  if (allowed.includes("whatsapp") && prefs.whatsappEnabled === true && phoneReady) {
    channels.push("whatsapp");
  }
  return channels;
}

function reconcileRecoveredCarts(db, options = {}) {
  ensureCartRecoveryCollections(db);
  const nowMs = Number.isFinite(Number(options.now)) ? Number(options.now) : toMs(options.now, Date.now());
  const nowIso = new Date(nowMs).toISOString();
  const orders = Array.isArray(db.orders) ? db.orders : [];
  const reconciled = [];
  db.cartRecoveryCarts.forEach((raw, index) => {
    const cart = normalizeCartRecord(raw);
    if (!["active", "abandoned"].includes(cart.status)) return;
    if (Number(cart.reminderCount || 0) <= 0 || !cart.lastReminderAt) return;
    const reminderMs = toMs(cart.lastReminderAt, 0);
    const order = orders
      .filter((entry) => {
        if (!entry || String(entry.userId || "") !== cart.userId) return false;
        const status = cleanText(entry.status).toLowerCase();
        if (status === "cancelled" || status === "returned" || status === "refunded") return false;
        return toMs(entry.createdAt, 0) > reminderMs;
      })
      .sort((left, right) => toMs(left.createdAt) - toMs(right.createdAt))[0];
    if (!order) return;
    markCartRecovered(cart, order, nowIso);
    db.cartRecoveryCarts[index] = cart;
    recordRecoveryEvent(db, {
      eventId: `scheduler:${cart.id}:${cart.convertedOrderId}`,
      userId: cart.userId,
      cartId: cart.id,
      eventType: "order_placed",
      itemCount: cart.itemCount,
      subtotal: cart.subtotal,
      source: "scheduler-reconcile",
      orderId: cart.convertedOrderId,
      at: nowIso
    });
    reconciled.push(buildCartPublicView(cart));
  });
  return reconciled;
}

function buildReminderRecord(params = {}) {
  return {
    id: params.id || randomUUID(),
    cartId: cleanText(params.cartId),
    userId: cleanText(params.userId),
    channel: ["email", "sms", "whatsapp"].includes(params.channel) ? params.channel : "email",
    language: normalizeCartRecoveryLanguage(params.language),
    stage: Math.max(1, Math.floor(asNumber(params.stage, 1))),
    destination: cleanText(params.destination, 200),
    subject: cleanText(params.subject, 240),
    status: cleanText(params.status, 30) || "failed",
    provider: cleanText(params.provider, 60) || "system",
    messageId: cleanText(params.messageId, 120),
    error: cleanText(params.error, 300),
    couponCode: normalizeCouponCode(params.couponCode || ""),
    currency: "INR",
    subtotal: roundInr(params.subtotal, 0),
    createdAt: toIso(params.createdAt),
    sentAt: params.sentAt ? toIso(params.sentAt) : null
  };
}

async function runCartRecoverySweep(db, options = {}) {
  ensureCartRecoveryCollections(db);
  const settings = resolveCartRecoverySettings(db, options.settings || {});
  const nowMs = Number.isFinite(Number(options.now)) ? Number(options.now) : toMs(options.now, Date.now());
  const nowIso = new Date(nowMs).toISOString();
  const trigger = cleanText(options.trigger, 40) || "manual";
  const actor = cleanText(options.actor, 120) || "scheduler";
  const deliver = typeof options.deliver === "function" ? options.deliver : sendNotificationPayload;
  const baseUrl = resolveStoreBaseUrl(options.baseUrl);
  const reconciled = reconcileRecoveredCarts(db, { now: nowIso });
  const result = {
    ok: true,
    at: nowIso,
    trigger,
    actor,
    scanned: 0,
    due: 0,
    sent: 0,
    queued: 0,
    failed: 0,
    skipped: 0,
    suppressed: 0,
    expired: 0,
    recovered: reconciled.length,
    attributedRevenue: roundInr(reconciled.reduce((sum, cart) => sum + asNumber(cart.recoveredRevenue, 0), 0), 0),
    reminders: []
  };

  if (!settings.enabled && options.force !== true) {
    result.skipped = 1;
    result.message = "Cart recovery scheduler is disabled.";
    return result;
  }

  const firstDelayMs = settings.firstReminderDelayMinutes * 60 * 1000;
  const intervalMs = settings.reminderIntervalHours * 60 * 60 * 1000;
  const expiryMs = settings.expiryDays * 24 * 60 * 60 * 1000;
  const carts = db.cartRecoveryCarts.map((entry, index) => ({ entry, index, normalized: normalizeCartRecord(entry) }));
  let processed = 0;

  for (const { index } of carts) {
    if (processed >= settings.maxCartsPerRun) break;
    const cart = normalizeCartRecord(db.cartRecoveryCarts[index]);
    if (!["active", "abandoned"].includes(cart.status)) continue;
    result.scanned += 1;

    const activityMs = toMs(cart.lastActivityAt || cart.updatedAt, nowMs);
    if (nowMs - activityMs > expiryMs) {
      cart.status = "expired";
      cart.expiredAt = nowIso;
      cart.updatedAt = nowIso;
      cart.nextReminderAt = "";
      db.cartRecoveryCarts[index] = cart;
      result.expired += 1;
      continue;
    }

    const user = findUserById(db, cart.userId);
    if (!user) {
      result.suppressed += 1;
      continue;
    }
    const prefs = normalizeNotificationPreferences(user.notificationPreferences);
    if (prefs.cartRecoveryEnabled === false) {
      result.suppressed += 1;
      continue;
    }

    if (cart.reminderCount >= settings.maxReminders) continue;
    const nextStage = cart.reminderCount + 1;
    if (cart.sentStages.includes(String(nextStage))) continue;

    if (cart.nextReminderAt && toMs(cart.nextReminderAt, 0) > nowMs) continue;
    if (cart.reminderCount === 0) {
      if (nowMs < activityMs + firstDelayMs) continue;
    } else {
      const lastMs = toMs(cart.lastReminderAt, 0);
      if (!lastMs || nowMs < lastMs + intervalMs) continue;
    }

    result.due += 1;
    const channels = resolveEligibleRecoveryChannels(user, settings);
    if (!channels.length) {
      result.suppressed += 1;
      continue;
    }

    const requestedCoupon = options.couponCode || settings.couponCode;
    const coupon = resolveRecoveryCoupon(db, cart.subtotal, requestedCoupon, nowMs);
    const language = normalizeCartRecoveryLanguage(
      options.language || cart.language || user.preferredLanguage || user.language || settings.defaultLanguage
    );
    const message = buildCartRecoveryMessage({
      language,
      name: user.name || "there",
      storeName: "ElectroMart",
      itemCount: cart.itemCount,
      subtotal: cart.subtotal,
      couponCode: coupon ? coupon.code : "",
      checkoutUrl: `${baseUrl}/cart.html?recovery=1&cart=${encodeURIComponent(cart.id)}`,
      optOutUrl: `${baseUrl}/account.html#notifications`
    });

    const stageReminders = [];
    let stageDelivered = false;
    let stageQueued = false;
    for (const channel of channels) {
      const payload = {
        subject: message.subject,
        text: channel === "sms" ? message.sms : message.text,
        html: channel === "email" ? message.html : "",
        eventLabel: "Cart recovery"
      };
      let delivery = null;
      let errorMessage = "";
      try {
        delivery = await deliver(channel, user, payload);
      } catch (error) {
        errorMessage = cleanText(error && error.message ? error.message : String(error || "Delivery failed"), 300);
      }
      const delivered = Boolean(delivery && delivery.delivered);
      const status = delivered
        ? "sent"
        : delivery && delivery.status === "queued"
          ? "queued"
          : "failed";
      const record = buildReminderRecord({
        cartId: cart.id,
        userId: cart.userId,
        channel,
        language,
        stage: nextStage,
        destination: delivery && delivery.destination ? delivery.destination : (channel === "email" ? user.email : user.mobile),
        subject: message.subject,
        status,
        provider: delivery && delivery.provider ? delivery.provider : "system",
        messageId: delivery && delivery.messageId ? delivery.messageId : "",
        error: errorMessage || (delivery && delivery.error ? delivery.error : ""),
        couponCode: coupon ? coupon.code : "",
        subtotal: cart.subtotal,
        createdAt: nowIso,
        sentAt: delivered ? nowIso : null
      });
      stageReminders.push(record);
      result.reminders.push(record);
      db.cartRecoveryReminders.unshift(record);
      if (delivered) {
        result.sent += 1;
        stageDelivered = true;
      } else if (status === "queued") {
        result.queued += 1;
        stageQueued = true;
      } else {
        result.failed += 1;
      }
    }

    cart.reminders = [...(Array.isArray(cart.reminders) ? cart.reminders : []), ...stageReminders].slice(-20);
    cart.reminderCount = nextStage;
    cart.sentStages = [...new Set([...(cart.sentStages || []), String(nextStage)])];
    cart.lastReminderAt = nowIso;
    cart.status = "abandoned";
    cart.language = language;
    if (coupon) cart.couponCode = coupon.code;
    cart.lastReminderStatus = stageDelivered ? "sent" : stageQueued ? "queued" : "failed";
    cart.nextReminderAt = nextStage >= settings.maxReminders
      ? ""
      : new Date(nowMs + intervalMs).toISOString();
    db.cartRecoveryCarts[index] = cart;
    processed += 1;
  }

  if (db.cartRecoveryReminders.length > MAX_REMINDER_HISTORY) {
    db.cartRecoveryReminders.length = MAX_REMINDER_HISTORY;
  }
  result.attributedRevenueFormatted = formatInr(result.attributedRevenue);
  result.summary = {
    scanned: result.scanned,
    due: result.due,
    sent: result.sent,
    queued: result.queued,
    failed: result.failed,
    suppressed: result.suppressed,
    expired: result.expired,
    recovered: result.recovered
  };
  const runRecord = {
    id: randomUUID(),
    at: nowIso,
    trigger,
    actor,
    scanned: result.scanned,
    due: result.due,
    sent: result.sent,
    queued: result.queued,
    failed: result.failed,
    suppressed: result.suppressed,
    expired: result.expired,
    recovered: result.recovered,
    attributedRevenue: result.attributedRevenue,
    currency: "INR"
  };
  db.cartRecoveryRuns.unshift(runRecord);
  if (db.cartRecoveryRuns.length > 50) db.cartRecoveryRuns.length = 50;
  return result;
}

function buildCartRecoveryAdminSummary(db, options = {}) {
  ensureCartRecoveryCollections(db);
  const limit = Math.max(1, Math.min(100, Math.floor(asNumber(options.limit, 10))));
  const carts = db.cartRecoveryCarts.map((entry) => normalizeCartRecord(entry));
  const reminders = db.cartRecoveryReminders.map((entry) => buildReminderRecord(entry));
  const counts = {
    total: carts.length,
    active: 0,
    abandoned: 0,
    recovered: 0,
    converted: 0,
    cleared: 0,
    expired: 0
  };
  carts.forEach((cart) => {
    if (Object.prototype.hasOwnProperty.call(counts, cart.status)) {
      counts[cart.status] += 1;
    }
  });
  const recoveredCarts = carts
    .filter((cart) => cart.status === "recovered")
    .sort((left, right) => toMs(right.recoveredAt) - toMs(left.recoveredAt));
  const totalRecoveredRevenue = roundInr(
    recoveredCarts.reduce((sum, cart) => sum + asNumber(cart.recoveredRevenue, 0), 0),
    0
  );
  const totalOrderValue = roundInr(
    carts
      .filter((cart) => ["recovered", "converted"].includes(cart.status))
      .reduce((sum, cart) => sum + asNumber(cart.orderTotal, 0), 0),
    0
  );
  const remindedCarts = carts.filter((cart) => cart.reminderCount > 0);
  const recoveryRatePercent = remindedCarts.length
    ? Math.round((recoveredCarts.length / remindedCarts.length) * 10000) / 100
    : 0;
  const channelCounts = {};
  const languageCounts = {};
  let sentReminders = 0;
  let failedReminders = 0;
  let queuedReminders = 0;
  reminders.forEach((reminder) => {
    channelCounts[reminder.channel] = (channelCounts[reminder.channel] || 0) + 1;
    languageCounts[reminder.language] = (languageCounts[reminder.language] || 0) + 1;
    if (reminder.status === "sent") sentReminders += 1;
    else if (reminder.status === "queued") queuedReminders += 1;
    else failedReminders += 1;
  });
  const optedOutCustomers = (Array.isArray(db.users) ? db.users : []).filter((user) => {
    const prefs = normalizeNotificationPreferences(user && user.notificationPreferences);
    return prefs.cartRecoveryEnabled === false;
  }).length;

  const publicRecoveredCart = (cart) => ({
    id: cart.id,
    userId: cart.userId,
    customerName: cleanText((findUserById(db, cart.userId) || {}).name, 120) || "ElectroMart Customer",
    email: cart.email,
    itemCount: cart.itemCount,
    subtotal: cart.subtotal,
    subtotalFormatted: formatInr(cart.subtotal),
    currency: "INR",
    status: cart.status,
    reminderCount: cart.reminderCount,
    lastReminderAt: cart.lastReminderAt || null,
    recoveredAt: cart.recoveredAt || null,
    convertedOrderId: cart.convertedOrderId || "",
    orderTotal: cart.orderTotal,
    orderTotalFormatted: formatInr(cart.orderTotal),
    recoveredRevenue: cart.recoveredRevenue,
    recoveredRevenueFormatted: formatInr(cart.recoveredRevenue),
    couponCode: cart.couponCode || "",
    language: cart.language,
    items: cart.items.slice(0, 5)
  });

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    currency: "INR",
    settings: resolveCartRecoverySettings(db),
    counts,
    remindedCarts: remindedCarts.length,
    recoveredCartsCount: recoveredCarts.length,
    recoveryRatePercent,
    totalRecoveredRevenue,
    totalRecoveredRevenueFormatted: formatInr(totalRecoveredRevenue),
    totalOrderValue,
    totalOrderValueFormatted: formatInr(totalOrderValue),
    reminders: {
      total: reminders.length,
      sent: sentReminders,
      queued: queuedReminders,
      failed: failedReminders,
      byChannel: channelCounts,
      byLanguage: languageCounts
    },
    optedOutCustomers,
    supportedLanguages: [...SUPPORTED_CART_RECOVERY_LANGUAGES],
    recentRecoveredCarts: recoveredCarts.slice(0, limit).map(publicRecoveredCart),
    recentAbandonedCarts: carts
      .filter((cart) => ["active", "abandoned"].includes(cart.status))
      .sort((left, right) => toMs(right.updatedAt) - toMs(left.updatedAt))
      .slice(0, limit)
      .map(publicRecoveredCart),
    recentEvents: db.cartRecoveryEvents.slice(0, limit).map((entry) => ({ ...entry })),
    recentRuns: db.cartRecoveryRuns.slice(0, 5).map((entry) => ({ ...entry })),
    lastRun: db.cartRecoveryRuns[0] || null
  };
}

function listUserCartRecovery(db, user) {
  ensureCartRecoveryCollections(db);
  const userId = cleanText(user && user.id);
  const carts = db.cartRecoveryCarts
    .map((entry) => normalizeCartRecord(entry))
    .filter((cart) => cart.userId === userId)
    .sort((left, right) => toMs(right.updatedAt) - toMs(left.updatedAt));
  const current = carts.find((cart) => ["active", "abandoned"].includes(cart.status))
    || carts.find((cart) => ["recovered", "converted"].includes(cart.status))
    || carts[0]
    || null;
  const reminders = db.cartRecoveryReminders
    .filter((entry) => entry && entry.userId === userId)
    .slice(0, 20)
    .map((entry) => buildReminderRecord(entry));
  const preferences = normalizeNotificationPreferences(
    (findUserById(db, userId) || {}).notificationPreferences
  );
  return {
    ok: true,
    currency: "INR",
    currentCart: current ? buildCartPublicView(current) : null,
    recentCarts: carts.slice(0, 5).map(buildCartPublicView),
    reminders,
    preferences: {
      cartRecoveryEnabled: preferences.cartRecoveryEnabled,
      emailEnabled: preferences.emailEnabled,
      smsEnabled: preferences.smsEnabled,
      whatsappEnabled: preferences.whatsappEnabled
    },
    supportedLanguages: [...SUPPORTED_CART_RECOVERY_LANGUAGES]
  };
}

module.exports = {
  CART_RECOVERY_EVENT_TYPES,
  CART_RECOVERY_STATUSES,
  DEFAULT_CART_RECOVERY_SETTINGS,
  buildCartPublicView,
  buildCartRecoveryAdminSummary,
  ensureCartRecoveryCollections,
  findActiveCart,
  formatInr,
  listUserCartRecovery,
  markCartRecoveredForOrder,
  normalizeCartItems,
  normalizeCartRecord,
  normalizeRecoverySettings,
  recordCartEvent,
  reconcileRecoveredCarts,
  resolveCartRecoverySettings,
  resolveEligibleRecoveryChannels,
  resolveRecoveryCoupon,
  runCartRecoverySweep
};
