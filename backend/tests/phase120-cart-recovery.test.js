/* ==========================================================================
   ElectroMart - Phase 120 server-backed cart recovery & retention suite
   --------------------------------------------------------------------------
   Locks the Phase 120 contract:

     1. Recovery reminder templates cover all 11 Indian languages with INR
        (₹) formatting and 100% ElectroMart branding.
     2. Cart events are authenticated, server-priced from the catalogue and
        idempotent by eventId.
     3. The scheduler respects cart-recovery opt-in and channel preferences,
        sends each reminder stage once, honours max reminders and only attaches
        valid coupons from the existing coupon engine.
     4. Orders placed after a reminder attribute recovered carts and INR
        revenue; the admin summary is admin + step-up 2FA gated and auditable.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const CUSTOMER_ID = "phase120-customer";
const CUSTOMER_EMAIL = "customer.phase120@electromart.test";
const PHONE_CUSTOMER_ID = "phase120-phone";
const PHONE_EMAIL = "phone.phase120@electromart.test";
const ADMIN_ID = "phase120-admin";
const ADMIN_EMAIL = "admin.phase120@electromart.test";
const OPT_OUT_ID = "phase120-optout";
const OPT_OUT_EMAIL = "optout.phase120@electromart.test";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase120-cart-recovery-jwt-secret-2026-abcdefghij",
  PII_ENCRYPTION_KEY: "phase120-cart-recovery-pii-key-2026-abcdefghij",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase120cart1234",
  RAZORPAY_KEY_SECRET: "phase120-cart-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase120-cart-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase120-cart-otp-pepper-2026-abcdefghij",
  PHONE_VERIFICATION_MODE: "simulated",
  ORDER_NOTIFICATION_EMAIL_MODE: "simulated",
  ORDER_NOTIFICATION_SMS_MODE: "simulated",
  ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated",
  ALLOW_PASSWORD_AUTH_FALLBACK: "false",
  ALLOW_SEEDED_DEMO_USERS: "false",
  GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL: "",
  GOOGLE_DRIVE_PRIVATE_KEY: "",
  GOOGLE_DRIVE_PARENT_FOLDER_ID: "",
  GOOGLE_DRIVE_CATEGORY_FOLDER_MAP_JSON: ""
};

const previousEnv = {};
Object.keys(ENV_OVERRIDES).forEach((key) => {
  previousEnv[key] = process.env[key];
  process.env[key] = ENV_OVERRIDES[key];
});

const {
  CART_RECOVERY_TEMPLATES,
  SUPPORTED_CART_RECOVERY_LANGUAGES,
  buildCartRecoveryMessage,
  formatInr
} = require("../src/lib/cartRecoveryTemplates");
const {
  buildCartRecoveryAdminSummary,
  normalizeCartRecord,
  recordCartEvent,
  resolveEligibleRecoveryChannels,
  resolveRecoveryCoupon,
  runCartRecoverySweep
} = require("../src/lib/cartRecoveryEngine");
const { normalizeNotificationPreferences } = require("../src/lib/notificationPreferences");
const { normalizeCouponRecord } = require("../src/lib/couponEngine");

const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart)\b/i;

function buildUser(id, name, email, role, mobile, extra = {}) {
  return {
    id,
    name,
    email,
    mobile,
    role,
    sessionVersion: 1,
    security: {},
    authActivity: [],
    notificationPreferences: normalizeNotificationPreferences({
      emailEnabled: true,
      smsEnabled: false,
      whatsappEnabled: false,
      cartRecoveryEnabled: true,
      ...(extra.notificationPreferences || {})
    }),
    phoneVerification: extra.phoneVerification || {},
    createdAt: "2024-01-01T00:00:00.000Z"
  };
}

function buildFixtureDb() {
  return {
    users: [
      buildUser(CUSTOMER_ID, "Phase 120 Customer", CUSTOMER_EMAIL, "customer", "+919800001201"),
      buildUser(PHONE_CUSTOMER_ID, "Phase 120 Phone", PHONE_EMAIL, "customer", "+919800001202", {
        notificationPreferences: { smsEnabled: true, whatsappEnabled: true },
        phoneVerification: {
          verifiedAt: "2025-12-01T00:00:00.000Z",
          verifiedForMobile: "+919800001202"
        }
      }),
      buildUser(OPT_OUT_ID, "Phase 120 Opt Out", OPT_OUT_EMAIL, "customer", "+919800001203", {
        notificationPreferences: { cartRecoveryEnabled: false }
      }),
      buildUser(ADMIN_ID, "Phase 120 Admin", ADMIN_EMAIL, "admin", "+919800001204")
    ],
    products: [
      {
        id: "p1",
        name: "ElectroMart AstraBook 14",
        brand: "AstraTech",
        category: "laptop",
        price: 12000,
        gstRate: 0.18,
        stock: 20,
        status: "active"
      },
      {
        id: "p2",
        name: "ElectroMart Pulse Buds",
        brand: "ElectroMart",
        category: "audio",
        price: 1499.5,
        gstRate: 0.18,
        stock: 30,
        status: "active"
      }
    ],
    orders: [],
    coupons: [
      normalizeCouponRecord({
        code: "RECOVER10",
        discountType: "percent",
        discountValue: 10,
        maxDiscountCap: 200,
        minOrderAmount: 500,
        active: true
      }),
      normalizeCouponRecord({
        code: "EXPIRED20",
        discountType: "flat",
        discountValue: 200,
        minOrderAmount: 100,
        active: true,
        expiresAt: "2020-01-01T00:00:00.000Z"
      })
    ],
    inventoryReservations: [],
    orderNotifications: [],
    afterSalesCases: [],
    giftCards: [],
    giftCardRedemptions: [],
    corporateInvoices: [],
    authOtpChallenges: [],
    orderOtpChallenges: [],
    securityAuditLog: [],
    trustScoreEvents: [],
    trustScoreProfiles: {},
    paymentSourceReservations: [],
    exchangeQuotes: [],
    payments: [],
    paymentWebhookEvents: [],
    adminAuditTrail: [],
    cartRecoveryCarts: [],
    cartRecoveryEvents: [],
    cartRecoveryReminders: [],
    cartRecoveryRuns: [],
    cartRecoverySettings: {}
  };
}

const dbModule = require("../src/lib/db");
const originalReadDb = dbModule.readDb;
const originalWriteDb = dbModule.writeDb;
const originalEnsureSeedData = dbModule.ensureSeedData;
let fixtureDb = buildFixtureDb();
dbModule.readDb = () => structuredClone(fixtureDb);
dbModule.writeDb = (nextDb) => {
  fixtureDb = structuredClone(nextDb);
};
dbModule.ensureSeedData = () => {};

const { createApp } = require("../src/server");
const { signToken } = require("../src/lib/auth");
const { resetRateLimitStore } = require("../src/middleware/rateLimiter");

const app = createApp();
let server;
let baseUrl = "";

function tokenFor(userId, options) {
  const user = fixtureDb.users.find((item) => item.id === userId);
  return signToken(user, options);
}

function authHeaders(userId, extra = {}, tokenOptions) {
  return { Authorization: `Bearer ${tokenFor(userId, tokenOptions)}`, ...extra };
}

function adminMfaHeaders(extra = {}) {
  return authHeaders(ADMIN_ID, extra, {
    adminTwoFactorVerified: true,
    adminTwoFactorVerifiedAt: "2026-12-27T10:00:00.000Z"
  });
}

async function fetchJson(urlPath, options = {}) {
  const response = await fetch(`${baseUrl}${urlPath}`, options);
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (error) {
    body = { raw: text };
  }
  return { response, body };
}

function postJson(urlPath, payload, headers = {}) {
  return fetchJson(urlPath, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload)
  });
}

function patchJson(urlPath, payload, headers = {}) {
  return fetchJson(urlPath, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload)
  });
}

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  resetRateLimitStore();
  await new Promise((resolve) => server.close(resolve));
  dbModule.readDb = originalReadDb;
  dbModule.writeDb = originalWriteDb;
  dbModule.ensureSeedData = originalEnsureSeedData;
  Object.keys(ENV_OVERRIDES).forEach((key) => {
    if (previousEnv[key] === undefined) delete process.env[key];
    else process.env[key] = previousEnv[key];
  });
});

test.beforeEach(() => {
  fixtureDb = buildFixtureDb();
  resetRateLimitStore();
});

test("phase120: localized templates cover all 11 languages, INR formatting and ElectroMart branding", () => {
  assert.deepEqual(SUPPORTED_CART_RECOVERY_LANGUAGES, [
    "en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"
  ]);
  assert.equal(formatInr(123456.5).startsWith("₹"), true);
  assert.equal(formatInr(0), "₹0");

  SUPPORTED_CART_RECOVERY_LANGUAGES.forEach((language) => {
    const template = CART_RECOVERY_TEMPLATES[language];
    assert.ok(template, `missing template for ${language}`);
    ["subject", "heading", "body", "coupon", "cta", "optOut", "sms"].forEach((key) => {
      assert.equal(typeof template[key], "string", `${language}.${key} must be a string`);
      assert.ok(template[key].trim().length > 0, `${language}.${key} must not be empty`);
    });
    const message = buildCartRecoveryMessage({
      language,
      name: "Asha",
      itemCount: 2,
      subtotal: 14500,
      couponCode: "RECOVER10",
      checkoutUrl: "https://electromart-k4oy.onrender.com/cart.html",
      optOutUrl: "https://electromart-k4oy.onrender.com/account.html"
    });
    assert.equal(message.language, language);
    assert.match(message.subject, /Asha/);
    assert.match(message.text, /₹14,500/);
    assert.match(message.text, /ElectroMart/);
    assert.match(message.sms, /ElectroMart/);
    assert.match(message.sms, /RECOVER10|₹14,500/);
    assert.doesNotMatch(`${message.subject}\n${message.text}\n${message.html}`, FORBIDDEN_BRAND);
  });
});

test("phase120: cart events are server-priced in INR and idempotent by eventId", () => {
  const db = buildFixtureDb();
  const customer = db.users.find((user) => user.id === CUSTOMER_ID);
  const first = recordCartEvent(db, customer, {
    eventId: "evt-1",
    eventType: "cart_updated",
    items: [
      { productId: "p1", quantity: 1, price: 1 },
      { productId: "p2", quantity: 2, unitPrice: 0 }
    ],
    source: "cart-page"
  }, { now: "2026-12-27T10:00:00.000Z" });
  assert.equal(first.ok, true);
  assert.equal(first.cart.currency, "INR");
  assert.equal(first.cart.itemCount, 3);
  assert.equal(first.cart.subtotal, 14999);
  assert.equal(first.cart.subtotalFormatted.startsWith("₹"), true);
  assert.equal(first.cart.items[0].unitPrice, 12000);

  const duplicate = recordCartEvent(db, customer, {
    eventId: "evt-1",
    eventType: "cart_updated",
    items: [{ productId: "p2", quantity: 1 }]
  }, { now: "2026-12-27T10:05:00.000Z" });
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.duplicate, true);
  assert.equal(db.cartRecoveryCarts.length, 1);
  assert.equal(db.cartRecoveryCarts[0].subtotal, 14999);
  assert.equal(db.cartRecoveryEvents.length, 1);

  const invalid = recordCartEvent(db, customer, { eventType: "not_a_real_event" });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.status, 400);
  assert.equal(invalid.code, "INVALID_CART_EVENT");

  const cleared = recordCartEvent(db, customer, { eventType: "cart_cleared" }, { now: "2026-12-27T10:10:00.000Z" });
  assert.equal(cleared.ok, true);
  assert.equal(cleared.cart.status, "cleared");
  assert.equal(db.cartRecoveryCarts[0].nextReminderAt, "");
});

test("phase120: scheduler respects opt-in, channel verification and sends each stage once", async () => {
  const db = buildFixtureDb();
  const optedOut = db.users.find((user) => user.id === OPT_OUT_ID);
  recordCartEvent(db, optedOut, {
    eventId: "optout-cart",
    eventType: "cart_updated",
    items: [{ productId: "p1", quantity: 1 }]
  }, { now: "2026-12-27T10:00:00.000Z" });

  const customer = db.users.find((user) => user.id === CUSTOMER_ID);
  recordCartEvent(db, customer, {
    eventId: "cust-cart",
    eventType: "cart_updated",
    items: [{ productId: "p2", quantity: 2 }]
  }, { now: "2026-12-27T10:00:00.000Z" });

  assert.deepEqual(
    resolveEligibleRecoveryChannels(customer, { channels: ["email", "sms", "whatsapp"] }),
    ["email"]
  );

  const sent = [];
  const deliver = async (channel, user, payload) => {
    sent.push({ channel, userId: user.id, subject: payload.subject, text: payload.text, html: payload.html });
    return {
      delivered: true,
      status: "sent",
      provider: "simulated",
      destination: channel === "email" ? user.email : user.mobile,
      messageId: `msg-${sent.length}`
    };
  };

  const tooEarly = await runCartRecoverySweep(db, {
    now: "2026-12-27T10:30:00.000Z",
    deliver,
    trigger: "test"
  });
  assert.equal(tooEarly.due, 0);
  assert.equal(tooEarly.sent, 0);

  const firstRun = await runCartRecoverySweep(db, {
    now: "2026-12-27T11:05:00.000Z",
    deliver,
    trigger: "test"
  });
  assert.equal(firstRun.due, 1);
  assert.equal(firstRun.sent, 1);
  assert.equal(firstRun.suppressed, 1);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].channel, "email");
  assert.match(sent[0].text, /ElectroMart/);
  const reminded = db.cartRecoveryCarts.find((cart) => cart.userId === CUSTOMER_ID);
  assert.equal(reminded.status, "abandoned");
  assert.equal(reminded.reminderCount, 1);
  assert.equal(reminded.couponCode, "");
  assert.equal(reminded.recoveredRevenue, 0);

  const repeat = await runCartRecoverySweep(db, {
    now: "2026-12-27T11:05:00.000Z",
    deliver,
    trigger: "test"
  });
  assert.equal(repeat.due, 0);
  assert.equal(repeat.sent, 0);
  assert.equal(sent.length, 1);

  const withCoupon = await runCartRecoverySweep(db, {
    now: "2026-12-28T11:15:00.000Z",
    deliver,
    trigger: "test",
    couponCode: "RECOVER10"
  });
  assert.equal(withCoupon.sent, 1);
  assert.equal(sent.length, 2);
  const afterSecond = db.cartRecoveryCarts.find((cart) => cart.userId === CUSTOMER_ID);
  assert.equal(afterSecond.reminderCount, 2);
  assert.equal(afterSecond.couponCode, "RECOVER10");
  assert.equal(afterSecond.nextReminderAt, "");
  assert.match(sent[1].text, /RECOVER10/);

  const maxedOut = await runCartRecoverySweep(db, {
    now: "2026-12-29T12:00:00.000Z",
    deliver,
    trigger: "test"
  });
  assert.equal(maxedOut.sent, 0);
  assert.equal(sent.length, 2);

  const optedOutCart = db.cartRecoveryCarts.find((cart) => cart.userId === OPT_OUT_ID);
  assert.equal(optedOutCart.reminderCount, 0);
  assert.equal(db.cartRecoveryReminders.some((entry) => entry.userId === OPT_OUT_ID), false);
});

test("phase120: verified phone users receive WhatsApp/SMS reminders and invalid coupons are ignored", async () => {
  const db = buildFixtureDb();
  const phoneUser = db.users.find((user) => user.id === PHONE_CUSTOMER_ID);
  assert.deepEqual(
    resolveEligibleRecoveryChannels(phoneUser, { channels: ["email", "sms", "whatsapp"] }),
    ["email", "sms", "whatsapp"]
  );
  assert.equal(resolveRecoveryCoupon(db, 2000, "RECOVER10", Date.parse("2026-12-27T10:00:00.000Z")).code, "RECOVER10");
  assert.equal(resolveRecoveryCoupon(db, 2000, "EXPIRED20", Date.parse("2026-12-27T10:00:00.000Z")), null);
  assert.equal(resolveRecoveryCoupon(db, 100, "RECOVER10", Date.parse("2026-12-27T10:00:00.000Z")), null);

  recordCartEvent(db, phoneUser, {
    eventId: "phone-cart",
    eventType: "cart_updated",
    items: [{ productId: "p1", quantity: 1 }]
  }, { now: "2026-12-27T10:00:00.000Z" });

  const channels = [];
  const result = await runCartRecoverySweep(db, {
    now: "2026-12-27T11:30:00.000Z",
    deliver: async (channel) => {
      channels.push(channel);
      return { delivered: true, status: "sent", provider: "simulated" };
    },
    couponCode: "EXPIRED20"
  });
  assert.equal(result.sent, 3);
  assert.deepEqual(channels.sort(), ["email", "sms", "whatsapp"]);
  const cart = db.cartRecoveryCarts.find((entry) => entry.userId === PHONE_CUSTOMER_ID);
  assert.equal(cart.couponCode, "");
});

test("phase120: placed orders attribute recovered carts and INR revenue in admin summary", () => {
  const db = buildFixtureDb();
  const customer = db.users.find((user) => user.id === CUSTOMER_ID);
  recordCartEvent(db, customer, {
    eventId: "recover-cart",
    eventType: "cart_updated",
    items: [{ productId: "p1", quantity: 1 }]
  }, { now: "2026-12-27T10:00:00.000Z" });
  db.cartRecoveryCarts[0] = normalizeCartRecord({
    ...db.cartRecoveryCarts[0],
    status: "abandoned",
    reminderCount: 1,
    sentStages: ["1"],
    lastReminderAt: "2026-12-27T11:00:00.000Z"
  });
  const order = {
    id: "order-120-1",
    userId: CUSTOMER_ID,
    total: 12019,
    status: "processing",
    createdAt: "2026-12-27T12:00:00.000Z"
  };
  db.orders.push(order);

  const converted = recordCartEvent(db, customer, {
    eventId: "recover-order",
    eventType: "order_placed",
    orderId: order.id
  }, { now: "2026-12-27T12:00:00.000Z" });
  assert.equal(converted.ok, true);
  assert.equal(converted.cart.status, "recovered");
  assert.equal(converted.cart.recoveredRevenue, 12019);
  assert.equal(converted.cart.convertedOrderId, order.id);

  const foreign = recordCartEvent(db, db.users.find((user) => user.id === PHONE_CUSTOMER_ID), {
    eventType: "order_placed",
    orderId: order.id
  });
  assert.equal(foreign.ok, false);
  assert.equal(foreign.status, 404);

  const summary = buildCartRecoveryAdminSummary(db);
  assert.equal(summary.currency, "INR");
  assert.equal(summary.counts.recovered, 1);
  assert.equal(summary.recoveredCartsCount, 1);
  assert.equal(summary.totalRecoveredRevenue, 12019);
  assert.equal(summary.totalRecoveredRevenueFormatted.startsWith("₹"), true);
  assert.equal(summary.recentRecoveredCarts[0].convertedOrderId, order.id);
  assert.equal(summary.recentRecoveredCarts[0].recoveredRevenueFormatted.startsWith("₹"), true);
  assert.equal(summary.recentRecoveredCarts[0].currency, "INR");
});

test("phase120: HTTP cart recovery events and admin 2FA summary endpoints work without breaking existing routes", async () => {
  const anonymousStatus = await fetchJson("/api/cart-recovery");
  assert.equal(anonymousStatus.response.status, 401);

  const eventResponse = await postJson("/api/cart-recovery/events", {
    eventId: "http-event-1",
    eventType: "cart_updated",
    items: [{ productId: "p2", quantity: 2 }]
  }, authHeaders(CUSTOMER_ID));
  assert.equal(eventResponse.response.status, 200);
  assert.equal(eventResponse.body.ok, true);
  assert.equal(eventResponse.body.cart.subtotal, 2999);
  assert.equal(eventResponse.body.cart.subtotalFormatted.startsWith("₹"), true);

  const duplicateResponse = await postJson("/api/cart-recovery/events", {
    eventId: "http-event-1",
    eventType: "cart_updated",
    items: [{ productId: "p2", quantity: 2 }]
  }, authHeaders(CUSTOMER_ID));
  assert.equal(duplicateResponse.response.status, 200);
  assert.equal(duplicateResponse.body.duplicate, true);

  const statusResponse = await fetchJson("/api/cart-recovery", { headers: authHeaders(CUSTOMER_ID) });
  assert.equal(statusResponse.response.status, 200);
  assert.equal(statusResponse.body.ok, true);
  assert.equal(statusResponse.body.preferences.cartRecoveryEnabled, true);
  assert.match(statusResponse.response.headers.get("cache-control") || "", /no-store/);

  const optOutResponse = await patchJson("/api/auth/notification-preferences", {
    emailEnabled: true,
    smsEnabled: false,
    whatsappEnabled: false,
    cartRecoveryEnabled: false
  }, authHeaders(CUSTOMER_ID));
  assert.equal(optOutResponse.response.status, 200);
  assert.equal(optOutResponse.body.notificationPreferences.cartRecoveryEnabled, false);

  const anonymousAdmin = await fetchJson("/api/admin/cart-recovery");
  assert.equal(anonymousAdmin.response.status, 401);

  const customerAdmin = await fetchJson("/api/admin/cart-recovery", {
    headers: authHeaders(CUSTOMER_ID)
  });
  assert.equal(customerAdmin.response.status, 403);

  const noMfaAdmin = await fetchJson("/api/admin/cart-recovery", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(noMfaAdmin.response.status, 403);
  assert.equal(noMfaAdmin.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const adminSummary = await fetchJson("/api/admin/cart-recovery", {
    headers: adminMfaHeaders()
  });
  assert.equal(adminSummary.response.status, 200);
  assert.equal(adminSummary.body.ok, true);
  assert.equal(adminSummary.body.currency, "INR");
  assert.equal(Array.isArray(adminSummary.body.supportedLanguages), true);
  assert.equal(adminSummary.body.supportedLanguages.length, 11);
  assert.match(adminSummary.response.headers.get("cache-control") || "", /no-store/);

  fixtureDb.cartRecoveryCarts[0] = normalizeCartRecord({
    ...fixtureDb.cartRecoveryCarts[0],
    lastActivityAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-01T10:00:00.000Z"
  });
  const runResponse = await postJson("/api/admin/cart-recovery/run", {}, adminMfaHeaders());
  assert.equal(runResponse.response.status, 200);
  assert.equal(runResponse.body.ok, true);
  assert.equal(Array.isArray(runResponse.body.summary.recentRuns), true);
  assert.equal(
    fixtureDb.adminAuditTrail.some((entry) => entry && entry.actionKey === "cart_recovery_run"),
    true
  );

  const couponsResponse = await fetchJson("/api/coupons");
  assert.equal(couponsResponse.response.status, 200);
  assert.equal(couponsResponse.body.ok, true);

  const settingsResponse = await fetchJson("/api/settings");
  assert.equal(settingsResponse.response.status, 200);
  assert.equal(settingsResponse.body.ok, true);
});
