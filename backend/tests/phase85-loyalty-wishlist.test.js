/* ==========================================================================
   ElectroMart - Phase 85 tamper-proof loyalty rewards ledger + wishlist
   price-drop contract
   --------------------------------------------------------------------------
   Locks the Phase 85 backend contract:

     1. Append-only ledger maths: earn 1 point per Rs 100 (floor), redeem
        1 point = Rs 1, cap 20% of order subtotal, idempotent earn/redeem/refund.
     2. GET /api/loyalty/balance is authenticated, never cached and refuses
        any foreign userId claim (query, path or body) with 403.
     3. Marking an order Delivered credits earned points exactly once.
     4. Order creation validates loyalty integrity, rejects client-tampered
        discounts with PRICE_TAMPER_DETECTED, rejects over-cap and insufficient
        balance, deducts atomically under the global write lock, and two
        simultaneous redemptions cannot double-spend.
     5. Customer and admin cancellation refund redeemed points exactly once.

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const OWNER_ID = "phase85-owner";
const OWNER_EMAIL = "owner.phase85@electromart.test";
const RIVAL_ID = "phase85-rival";
const RIVAL_EMAIL = "rival.phase85@electromart.test";
const ADMIN_ID = "phase85-admin";
const ADMIN_EMAIL = "admin.phase85@electromart.test";

const PHONE_ID = "phase85-phone";
const BUDS_ID = "phase85-buds";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase85-loyalty-jwt-secret-2026-abcdefghij",
  PII_ENCRYPTION_KEY: "phase85-loyalty-pii-key-2026-abcdefghij",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase85loyalty1234",
  RAZORPAY_KEY_SECRET: "phase85-loyalty-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase85-loyalty-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase85-loyalty-otp-pepper-2026-abcdefghij",
  PHONE_VERIFICATION_MODE: "simulated",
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

function buildUser(id, name, email, role, mobile) {
  return {
    id,
    name,
    email,
    mobile,
    role,
    sessionVersion: 1,
    security: {},
    authActivity: [],
    createdAt: "2024-01-01T00:00:00.000Z"
  };
}

function buildProduct(id, name, price, stock, extra = {}) {
  return {
    id,
    name,
    brand: "ElectroMart",
    category: "electronics",
    price,
    gstRate: 0.18,
    stock,
    status: "active",
    ...extra
  };
}

function buildFixtureDb() {
  return {
    users: [
      buildUser(OWNER_ID, "Phase 85 Owner", OWNER_EMAIL, "customer", "+919800000851"),
      buildUser(RIVAL_ID, "Phase 85 Rival", RIVAL_EMAIL, "customer", "+919800000852"),
      buildUser(ADMIN_ID, "Phase 85 Admin", ADMIN_EMAIL, "admin", "+919800000853")
    ],
    products: [
      buildProduct(PHONE_ID, "ElectroMart Pulse 5G Phone", 6000, 50),
      buildProduct(BUDS_ID, "ElectroMart Buds Lite", 2000, 50)
    ],
    orders: [],
    coupons: [],
    loyaltyLedger: [],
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
    inventorySettings: {
      defaultLowStockThreshold: 1,
      restockTarget: 5,
      categoryThresholds: {}
    }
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
const {
  LOYALTY_INSUFFICIENT_CODE,
  LOYALTY_INVALID_POINTS_CODE,
  LOYALTY_REDEMPTION_LIMIT_CODE,
  calculateEarnedPoints,
  calculateLoyaltyDiscount,
  calculateMaxRedeemablePoints,
  creditLoyaltyForDeliveredOrder,
  getLoyaltyBalance,
  getLoyaltySummary,
  redeemLoyaltyPointsForOrder,
  refundLoyaltyForCancelledOrder,
  validateLoyaltyRedemption
} = require("../src/lib/loyaltyLedger");
const {
  PRICE_TAMPER_CODE,
  assertLoyaltyRedemptionIntegrity,
  authorizeLoyaltyRedemption
} = require("../src/lib/priceIntegrity");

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
    adminTwoFactorVerifiedAt: "2026-12-16T10:00:00.000Z"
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

function patchJson(urlPath, payload, headers = {}) {
  return fetchJson(urlPath, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload)
  });
}

function postJson(urlPath, payload, headers = {}) {
  return fetchJson(urlPath, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload)
  });
}

function seedLedgerEntry(db, entry) {
  if (!Array.isArray(db.loyaltyLedger)) db.loyaltyLedger = [];
  const normalized = {
    id: entry.id || `p85-${entry.type}-${entry.orderId}`,
    userId: entry.userId,
    orderId: entry.orderId,
    type: entry.type,
    points: Math.abs(Number(entry.points || 0)),
    delta: Number(entry.delta),
    reason: entry.reason || "",
    idempotencyKey: entry.idempotencyKey || `loyalty:${entry.type}:${entry.orderId}`,
    createdAt: entry.createdAt || "2026-12-15T10:00:00.000Z"
  };
  db.loyaltyLedger.push(normalized);
  return normalized;
}

function seedEarnPoints(userId, points, orderId) {
  return seedLedgerEntry(fixtureDb, {
    userId,
    orderId,
    type: "earn",
    points,
    delta: Math.abs(points),
    reason: "order_delivered"
  });
}

function seedOrder(overrides = {}) {
  const order = {
    id: overrides.id || "phase85-order-seed",
    userId: overrides.userId || OWNER_ID,
    status: overrides.status || "shipped",
    paymentStatus: overrides.paymentStatus || "paid",
    paymentMethod: overrides.paymentMethod || "upi",
    subtotal: overrides.subtotal !== undefined ? overrides.subtotal : 6500,
    tax: overrides.tax !== undefined ? overrides.tax : 0,
    shipping: 0,
    total: overrides.total !== undefined ? overrides.total : 6500,
    items: overrides.items || [],
    createdAt: overrides.createdAt || "2026-12-15T10:00:00.000Z"
  };
  fixtureDb.orders.push(order);
  return order;
}

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.beforeEach(() => {
  resetRateLimitStore();
  fixtureDb = buildFixtureDb();
});

test.after(async () => {
  if (server) {
    server.close();
    await once(server, "close");
  }
  dbModule.readDb = originalReadDb;
  dbModule.writeDb = originalWriteDb;
  dbModule.ensureSeedData = originalEnsureSeedData;
  Object.entries(previousEnv).forEach(([key, value]) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
});

/* --------------------------------------------------------------------------
   1. Ledger maths, idempotency and append-only accounting
   -------------------------------------------------------------------------- */
test("phase85: ledger maths follows the 1 point per Rs 100 / 1 point = Rs 1 / 20% cap economy", () => {
  assert.equal(calculateEarnedPoints(9999), 99);
  assert.equal(calculateEarnedPoints(100), 1);
  assert.equal(calculateEarnedPoints(99), 0);
  assert.equal(calculateEarnedPoints(-500), 0);
  assert.equal(calculateEarnedPoints("2500"), 25);
  assert.equal(calculateLoyaltyDiscount(250), 250);
  assert.equal(calculateLoyaltyDiscount(0), 0);
  assert.equal(calculateLoyaltyDiscount(-10), 0);
  assert.equal(calculateMaxRedeemablePoints(6000), 1200);
  assert.equal(calculateMaxRedeemablePoints(999), 199);
  assert.equal(calculateMaxRedeemablePoints(0), 0);
});

test("phase85: validateLoyaltyRedemption rejects invalid, insufficient and over-cap redemptions", () => {
  const db = { loyaltyLedger: [] };
  seedLedgerEntry(db, {
    userId: OWNER_ID,
    orderId: "p85-unit-earn",
    type: "earn",
    points: 1500,
    delta: 1500
  });

  const invalid = validateLoyaltyRedemption(db, { userId: OWNER_ID, points: 1.5, subtotal: 6000 });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.status, 400);
  assert.equal(invalid.code, LOYALTY_INVALID_POINTS_CODE);

  const negative = validateLoyaltyRedemption(db, { userId: OWNER_ID, points: -5, subtotal: 6000 });
  assert.equal(negative.ok, false);
  assert.equal(negative.code, LOYALTY_INVALID_POINTS_CODE);

  const insufficient = validateLoyaltyRedemption(db, { userId: OWNER_ID, points: 1600, subtotal: 100000 });
  assert.equal(insufficient.ok, false);
  assert.equal(insufficient.code, LOYALTY_INSUFFICIENT_CODE);
  assert.equal(insufficient.balance, 1500);
  assert.equal(insufficient.shortfall, 100);

  const overCap = validateLoyaltyRedemption(db, { userId: OWNER_ID, points: 1201, subtotal: 6000 });
  assert.equal(overCap.ok, false);
  assert.equal(overCap.code, LOYALTY_REDEMPTION_LIMIT_CODE);
  assert.equal(overCap.maxRedeemablePoints, 1200);

  const valid = validateLoyaltyRedemption(db, { userId: OWNER_ID, points: 1199, subtotal: 6000 });
  assert.equal(valid.ok, true);
  assert.equal(valid.points, 1199);
  assert.equal(valid.discount, 1199);
  assert.equal(valid.balanceAfter, 301);

  const zero = validateLoyaltyRedemption(db, { userId: OWNER_ID, points: 0, subtotal: 6000 });
  assert.equal(zero.ok, true);
  assert.equal(zero.points, 0);
  assert.equal(zero.discount, 0);
});

test("phase85: ledger earn, redeem and refund are append-only and idempotent per orderId", () => {
  const db = { loyaltyLedger: [] };

  const notDelivered = creditLoyaltyForDeliveredOrder(db, { id: "o1", userId: OWNER_ID, status: "shipped", total: 5000 });
  assert.equal(notDelivered.credited, false);
  assert.equal(notDelivered.reason, "not-delivered");
  assert.equal(db.loyaltyLedger.length, 0);

  const earned = creditLoyaltyForDeliveredOrder(db, { id: "o1", userId: OWNER_ID, status: "delivered", total: 6050 });
  assert.equal(earned.ok, true);
  assert.equal(earned.credited, true);
  assert.equal(earned.points, 60);
  assert.equal(earned.balance, 60);

  const earnedAgain = creditLoyaltyForDeliveredOrder(db, { id: "o1", userId: OWNER_ID, status: "delivered", total: 6050 });
  assert.equal(earnedAgain.ok, true);
  assert.equal(earnedAgain.credited, false);
  assert.equal(earnedAgain.duplicate, true);
  assert.equal(getLoyaltyBalance(db, OWNER_ID), 60);

  seedLedgerEntry(db, {
    userId: OWNER_ID,
    orderId: "o-seed",
    type: "earn",
    points: 200,
    delta: 200
  });
  assert.equal(getLoyaltyBalance(db, OWNER_ID), 260);

  const redeemed = redeemLoyaltyPointsForOrder(db, { userId: OWNER_ID, orderId: "o2", points: 190, subtotal: 1000 });
  assert.equal(redeemed.ok, true);
  assert.equal(redeemed.redeemed, true);
  assert.equal(redeemed.points, 190);
  assert.equal(redeemed.discount, 190);
  assert.equal(redeemed.balanceAfter, 70);
  assert.equal(redeemed.entry.delta, -190);

  const redeemedAgain = redeemLoyaltyPointsForOrder(db, { userId: OWNER_ID, orderId: "o2", points: 190, subtotal: 1000 });
  assert.equal(redeemedAgain.ok, true);
  assert.equal(redeemedAgain.redeemed, false);
  assert.equal(redeemedAgain.duplicate, true);
  assert.equal(getLoyaltyBalance(db, OWNER_ID), 70);

  const overdraw = redeemLoyaltyPointsForOrder(db, { userId: OWNER_ID, orderId: "o3", points: 100, subtotal: 1000 });
  assert.equal(overdraw.ok, false);
  assert.equal(overdraw.code, LOYALTY_INSUFFICIENT_CODE);
  assert.equal(getLoyaltyBalance(db, OWNER_ID), 70);

  const refunded = refundLoyaltyForCancelledOrder(db, { id: "o2", userId: OWNER_ID, status: "cancelled" });
  assert.equal(refunded.ok, true);
  assert.equal(refunded.refunded, true);
  assert.equal(refunded.points, 190);
  assert.equal(refunded.balance, 260);

  const refundedAgain = refundLoyaltyForCancelledOrder(db, { id: "o2", userId: OWNER_ID, status: "cancelled" });
  assert.equal(refundedAgain.ok, true);
  assert.equal(refundedAgain.refunded, false);
  assert.equal(refundedAgain.duplicate, true);
  assert.equal(getLoyaltyBalance(db, OWNER_ID), 260);

  const noRedemption = refundLoyaltyForCancelledOrder(db, { id: "o-never-redeemed", userId: OWNER_ID, status: "cancelled" });
  assert.equal(noRedemption.ok, true);
  assert.equal(noRedemption.refunded, false);
  assert.equal(noRedemption.reason, "no-redemption");

  const summary = getLoyaltySummary(db, OWNER_ID);
  assert.equal(summary.balance, 260);
  assert.equal(summary.lifetimeEarned, 260);
  assert.equal(summary.redeemedPoints, 190);
  assert.equal(summary.refundedPoints, 190);
  assert.equal(summary.netRedeemedPoints, 0);
  assert.equal(db.loyaltyLedger.length, 4, "ledger rows are only appended, never rewritten");
});

/* --------------------------------------------------------------------------
   2. GET /api/loyalty/balance auth, no-store and IDOR protection
   -------------------------------------------------------------------------- */
test("phase85: loyalty balance endpoint requires auth, is never cached and blocks foreign userId claims", async () => {
  seedEarnPoints(OWNER_ID, 350, "owner-earn-1");
  seedLedgerEntry(fixtureDb, {
    userId: OWNER_ID,
    orderId: "owner-redeem-1",
    type: "redeem",
    points: 50,
    delta: -50,
    reason: "order_redemption"
  });
  seedEarnPoints(RIVAL_ID, 900, "rival-earn-1");

  const anonymous = await fetchJson("/api/loyalty/balance");
  assert.equal(anonymous.response.status, 401);

  const own = await fetchJson("/api/loyalty/balance", { headers: authHeaders(OWNER_ID) });
  assert.equal(own.response.status, 200, JSON.stringify(own.body));
  assert.match(String(own.response.headers.get("cache-control")), /no-store/i);
  assert.equal(own.body.ok, true);
  assert.equal(own.body.balance, 300);
  assert.equal(own.body.pointsBalance, 300);
  assert.equal(own.body.lifetimeEarned, 350);
  assert.equal(own.body.redeemedPoints, 50);
  assert.equal(own.body.userId, OWNER_ID);
  assert.ok(Array.isArray(own.body.recentTransactions));
  assert.equal(own.body.recentTransactions.length, 2);
  assert.ok(own.body.recentTransactions.every((entry) => entry.userId === undefined));
  assert.ok(own.body.recentTransactions.every((entry) => entry.orderId.startsWith("owner-")));
  assert.equal(JSON.stringify(own.body).includes("rival-earn-1"), false, "foreign ledger rows must never leak");

  const queryIdor = await fetchJson(`/api/loyalty/balance?userId=${RIVAL_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(queryIdor.response.status, 403);
  assert.equal(queryIdor.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const queryIdorSnake = await fetchJson(`/api/loyalty/balance?user_id=${RIVAL_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(queryIdorSnake.response.status, 403);
  assert.equal(queryIdorSnake.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const pathIdor = await fetchJson(`/api/loyalty/balance/${RIVAL_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(pathIdor.response.status, 403);
  assert.equal(pathIdor.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const pathOwn = await fetchJson(`/api/loyalty/balance/${OWNER_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(pathOwn.response.status, 200);
  assert.equal(pathOwn.body.balance, 300);

  const rival = await fetchJson("/api/loyalty/balance", { headers: authHeaders(RIVAL_ID) });
  assert.equal(rival.response.status, 200);
  assert.equal(rival.body.balance, 900);
});

/* --------------------------------------------------------------------------
   3. Delivered order credits earned points exactly once
   -------------------------------------------------------------------------- */
test("phase85: marking an order Delivered credits 1 point per Rs 100 exactly once", async () => {
  seedOrder({ id: "p85-deliver-status", status: "shipped", total: 6500, subtotal: 6500 });

  const delivered = await patchJson(
    "/api/admin/orders/p85-deliver-status/status",
    { status: "delivered" },
    adminMfaHeaders()
  );
  assert.equal(delivered.response.status, 200, JSON.stringify(delivered.body));
  assert.equal(delivered.body.loyalty.credited, true);
  assert.equal(delivered.body.loyalty.points, 65);
  assert.equal(delivered.body.loyalty.balance, 65);
  assert.equal(fixtureDb.loyaltyLedger.length, 1);
  assert.equal(fixtureDb.loyaltyLedger[0].type, "earn");
  assert.equal(fixtureDb.loyaltyLedger[0].delta, 65);

  const sameStatus = await patchJson(
    "/api/admin/orders/p85-deliver-status/status",
    { status: "delivered" },
    adminMfaHeaders()
  );
  assert.equal(sameStatus.response.status, 200);
  assert.equal(fixtureDb.loyaltyLedger.length, 1);
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 65);

  // Re-entering delivered (e.g. shipped -> delivered again) stays idempotent.
  const shippedAgain = await patchJson(
    "/api/admin/orders/p85-deliver-status/status",
    { status: "shipped" },
    adminMfaHeaders()
  );
  assert.equal(shippedAgain.response.status, 200, JSON.stringify(shippedAgain.body));
  const deliveredAgain = await patchJson(
    "/api/admin/orders/p85-deliver-status/status",
    { status: "delivered" },
    adminMfaHeaders()
  );
  assert.equal(deliveredAgain.response.status, 200, JSON.stringify(deliveredAgain.body));
  assert.equal(deliveredAgain.body.loyalty.credited, false);
  assert.equal(deliveredAgain.body.loyalty.duplicate, true);
  assert.equal(fixtureDb.loyaltyLedger.length, 1);
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 65);
});

test("phase85: shipment endpoint marking Delivered also credits loyalty points once", async () => {
  seedOrder({ id: "p85-deliver-shipment", status: "shipped", total: 4200, subtotal: 4200 });

  const delivered = await patchJson(
    "/api/admin/orders/p85-deliver-shipment/shipment",
    { status: "delivered", trackingNumber: "EMTRK85001", courierName: "ElectroMart Express" },
    adminMfaHeaders()
  );
  assert.equal(delivered.response.status, 200, JSON.stringify(delivered.body));
  assert.equal(delivered.body.loyalty.credited, true);
  assert.equal(delivered.body.loyalty.points, 42);
  assert.equal(fixtureDb.loyaltyLedger.length, 1);
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 42);

  const repeat = await patchJson(
    "/api/admin/orders/p85-deliver-shipment/shipment",
    { status: "delivered" },
    adminMfaHeaders()
  );
  assert.equal(repeat.response.status, 200, JSON.stringify(repeat.body));
  assert.equal(fixtureDb.loyaltyLedger.length, 1);
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 42);
});

/* --------------------------------------------------------------------------
   4. Redemption on order creation, tamper rejection, cap and insufficient
   -------------------------------------------------------------------------- */
test("phase85: order creation redeems points server-side and rejects tampered discounts", async () => {
  seedEarnPoints(OWNER_ID, 2000, "seed-order-owner");

  const basePayload = {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  };

  const tamperedDiscount = await postJson("/api/orders", {
    ...basePayload,
    loyaltyPointsToRedeem: 500,
    loyaltyDiscount: 1500
  }, authHeaders(OWNER_ID));
  assert.equal(tamperedDiscount.response.status, 400);
  assert.equal(tamperedDiscount.body.code, PRICE_TAMPER_CODE);
  assert.ok(tamperedDiscount.body.mismatches.some((entry) => entry.field === "loyaltyDiscount"));
  assert.equal(fixtureDb.orders.length, 0);
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 2000);

  const fractionalPoints = await postJson("/api/orders", {
    ...basePayload,
    loyaltyPointsToRedeem: 1.5
  }, authHeaders(OWNER_ID));
  assert.equal(fractionalPoints.response.status, 400);
  assert.equal(fractionalPoints.body.code, PRICE_TAMPER_CODE);
  assert.equal(fixtureDb.orders.length, 0);

  const nonNumericPoints = await postJson("/api/orders", {
    ...basePayload,
    loyaltyPointsToRedeem: "not-a-number"
  }, authHeaders(OWNER_ID));
  assert.equal(nonNumericPoints.response.status, 400);
  assert.equal(nonNumericPoints.body.code, PRICE_TAMPER_CODE);

  const overCap = await postJson("/api/orders", {
    ...basePayload,
    loyaltyPointsToRedeem: 1300
  }, authHeaders(OWNER_ID));
  assert.equal(overCap.response.status, 400);
  assert.equal(overCap.body.code, LOYALTY_REDEMPTION_LIMIT_CODE);
  assert.equal(overCap.body.maxRedeemablePoints, 1200);
  assert.equal(fixtureDb.orders.length, 0);
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 2000);

  const insufficient = await postJson("/api/orders", {
    ...basePayload,
    loyaltyPointsToRedeem: 5000
  }, authHeaders(OWNER_ID));
  assert.equal(insufficient.response.status, 400);
  assert.equal(insufficient.body.code, LOYALTY_INSUFFICIENT_CODE);
  assert.equal(fixtureDb.orders.length, 0);
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 2000);

  const rivalBase = await postJson("/api/orders", basePayload, authHeaders(RIVAL_ID));
  assert.equal(rivalBase.response.status, 201, JSON.stringify(rivalBase.body));

  const redeemed = await postJson("/api/orders", {
    ...basePayload,
    loyaltyPointsToRedeem: 500
  }, authHeaders(OWNER_ID));
  assert.equal(redeemed.response.status, 201, JSON.stringify(redeemed.body));
  assert.equal(redeemed.body.loyaltyPointsRedeemed, 500);
  assert.equal(redeemed.body.loyaltyDiscount, 500);
  assert.equal(redeemed.body.loyaltyBalanceAfter, 1500);
  assert.equal(
    Math.round((rivalBase.body.total - redeemed.body.total) * 100) / 100,
    500,
    "server subtracts the loyalty discount after tax"
  );
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 1500);
  const redeemEntry = fixtureDb.loyaltyLedger.find((entry) => entry.type === "redeem" && entry.orderId === redeemed.body.id);
  assert.ok(redeemEntry, "redemption entry is appended to the ledger");
  assert.equal(redeemEntry.delta, -500);
  assert.equal(redeemEntry.userId, OWNER_ID);

  const balance = await fetchJson("/api/loyalty/balance", { headers: authHeaders(OWNER_ID) });
  assert.equal(balance.response.status, 200);
  assert.equal(balance.body.balance, 1500);
  assert.equal(balance.body.lifetimeEarned, 2000);
  assert.equal(balance.body.redeemedPoints, 500);

  // Integrity helpers are directly locked too.
  assert.equal(assertLoyaltyRedemptionIntegrity({ body: { loyaltyPointsToRedeem: 500, loyaltyDiscount: 500 } }).ok, true);
  assert.equal(assertLoyaltyRedemptionIntegrity({ body: { loyaltyPointsToRedeem: 500, loyaltyDiscount: 499 } }).code, PRICE_TAMPER_CODE);
  const authorized = authorizeLoyaltyRedemption(fixtureDb, { userId: OWNER_ID, points: 1200, subtotal: 6000 });
  assert.equal(authorized.ok, true);
  assert.equal(authorized.balanceAfter, 300);
});

/* --------------------------------------------------------------------------
   5. Concurrent double-spend protection under the global write lock
   -------------------------------------------------------------------------- */
test("phase85: two simultaneous redemptions cannot double-spend the same points", async () => {
  seedEarnPoints(OWNER_ID, 300, "seed-order-double");

  const payload = {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PHONE_ID, quantity: 1 }],
    loyaltyPointsToRedeem: 200
  };

  const [first, second] = await Promise.all([
    postJson("/api/orders", payload, authHeaders(OWNER_ID)),
    postJson("/api/orders", payload, authHeaders(OWNER_ID))
  ]);

  const statuses = [first.response.status, second.response.status].sort((left, right) => left - right);
  assert.deepEqual(statuses, [201, 400], `expected one success and one rejection, got ${statuses.join(",")}`);

  const rejected = first.response.status === 400 ? first : second;
  assert.equal(rejected.body.code, LOYALTY_INSUFFICIENT_CODE);
  assert.equal(fixtureDb.orders.length, 1, "only the winning order is persisted");
  assert.equal(fixtureDb.loyaltyLedger.filter((entry) => entry.type === "redeem").length, 1);
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 100, "balance can never go negative");
});

/* --------------------------------------------------------------------------
   6. Customer and admin cancellation refund redeemed points exactly once
   -------------------------------------------------------------------------- */
test("phase85: customer cancellation refunds redeemed points once", async () => {
  seedEarnPoints(OWNER_ID, 1000, "seed-order-cancel");

  const placed = await postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PHONE_ID, quantity: 1 }],
    loyaltyPointsToRedeem: 300
  }, authHeaders(OWNER_ID));
  assert.equal(placed.response.status, 201, JSON.stringify(placed.body));
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 700);

  const cancelled = await patchJson(
    `/api/orders/${encodeURIComponent(placed.body.id)}/cancel`,
    { reason: "Changed my mind" },
    authHeaders(OWNER_ID)
  );
  assert.equal(cancelled.response.status, 200, JSON.stringify(cancelled.body));
  assert.ok(cancelled.body.loyaltyRefund, "cancellation response reports the loyalty refund");
  assert.equal(cancelled.body.loyaltyRefund.points, 300);
  assert.equal(cancelled.body.loyaltyRefund.balance, 1000);
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 1000);
  assert.equal(fixtureDb.loyaltyLedger.filter((entry) => entry.type === "refund").length, 1);
  const refundEntry = fixtureDb.loyaltyLedger.find((entry) => entry.type === "refund");
  assert.equal(refundEntry.delta, 300);
  assert.equal(refundEntry.orderId, placed.body.id);

  const repeated = await patchJson(
    `/api/orders/${encodeURIComponent(placed.body.id)}/cancel`,
    { reason: "Changed my mind" },
    authHeaders(OWNER_ID)
  );
  assert.equal(repeated.response.status, 200);
  assert.equal(getLoyaltyBalance(fixtureDb, OWNER_ID), 1000, "a repeat cancel never double-refunds");
  assert.equal(fixtureDb.loyaltyLedger.filter((entry) => entry.type === "refund").length, 1);
});

test("phase85: admin cancellation refunds a shopper's redeemed points once", async () => {
  seedEarnPoints(RIVAL_ID, 800, "seed-order-admin-cancel");

  const placed = await postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: BUDS_ID, quantity: 1 }],
    loyaltyPointsToRedeem: 200
  }, authHeaders(RIVAL_ID));
  assert.equal(placed.response.status, 201, JSON.stringify(placed.body));
  assert.equal(getLoyaltyBalance(fixtureDb, RIVAL_ID), 600);

  const cancelled = await patchJson(
    `/api/admin/orders/${encodeURIComponent(placed.body.id)}/status`,
    { status: "cancelled" },
    adminMfaHeaders()
  );
  assert.equal(cancelled.response.status, 200, JSON.stringify(cancelled.body));
  assert.equal(cancelled.body.loyaltyRefund.points, 200);
  assert.equal(cancelled.body.loyaltyRefund.balance, 800);
  assert.equal(getLoyaltyBalance(fixtureDb, RIVAL_ID), 800);
  assert.equal(fixtureDb.loyaltyLedger.filter((entry) => entry.type === "refund").length, 1);
});
