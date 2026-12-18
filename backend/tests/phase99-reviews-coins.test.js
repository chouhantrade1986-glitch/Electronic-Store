/* ==========================================================================
   ElectroMart - Phase 99 verified reviews, product Q&A and ElectroMart Coins
   --------------------------------------------------------------------------
   Locks the Phase 99 backend contract:

     1. Coins ledger maths: 2% back in Coins (floor), 1 Coin = Rs 1, redemption
        capped at 10% of the order subtotal, append-only idempotent earn /
        redeem / refund rows.
     2. GET /api/coins/balance is authenticated, never cached and blocks any
        foreign userId claim (query, path or body) with 403.
     3. Marking an order Delivered credits 2% Coins exactly once; customer and
        admin cancellation refunds redeemed Coins exactly once.
     4. Order creation redeems Coins server-side, rejects tampered discounts,
        over-cap and insufficient redemptions, and serialises concurrent
        redemptions so the same Coins cannot be double-spent.
     5. Review and Q&A endpoints strip HTML/XSS payloads, preserve the locked
        review DTO keys, support star/verified filters and sorts, tag verified
        seller answers and never leak userId/status.

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const OWNER_ID = "phase99-owner";
const OWNER_EMAIL = "owner.phase99@electromart.test";
const OWNER_NAME = "Phase 99 Owner";
const RIVAL_ID = "phase99-rival";
const RIVAL_EMAIL = "rival.phase99@electromart.test";
const ADMIN_ID = "phase99-admin";
const ADMIN_EMAIL = "admin.phase99@electromart.test";

const PRODUCT_ID = "phase99-phone";
const BUDS_ID = "phase99-buds";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase99-reviews-coins-jwt-secret-2026-abcdefghij",
  PII_ENCRYPTION_KEY: "phase99-reviews-coins-pii-key-2026-abcdefghij",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase99coins1234",
  RAZORPAY_KEY_SECRET: "phase99-coins-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase99-coins-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase99-coins-otp-pepper-2026-abcdefghij",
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
      buildUser(OWNER_ID, OWNER_NAME, OWNER_EMAIL, "customer", "+919800000991"),
      buildUser(RIVAL_ID, "Phase 99 Rival", RIVAL_EMAIL, "customer", "+919800000992"),
      buildUser(ADMIN_ID, "Phase 99 Admin", ADMIN_EMAIL, "admin", "+919800000993")
    ],
    products: [
      buildProduct(PRODUCT_ID, "ElectroMart Pulse 5G Phone", 6000, 50),
      buildProduct(BUDS_ID, "ElectroMart Buds Lite", 2000, 50)
    ],
    orders: [],
    coupons: [],
    loyaltyLedger: [],
    coinsLedger: [],
    productReviews: [],
    productReviewVotes: [],
    productQuestions: [],
    productAnswers: [],
    productQuestionVotes: [],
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
    orderCancellationLog: [],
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
  COINS_EARN_PERCENT,
  COINS_EARN_RATE,
  COINS_INR_PER_COIN,
  COINS_INSUFFICIENT_CODE,
  COINS_INVALID_CODE,
  COINS_MAX_REDEMPTION_SUBTOTAL_SHARE,
  COINS_REDEMPTION_LIMIT_CODE,
  calculateCoinsDiscount,
  calculateEarnedCoins,
  calculateMaxRedeemableCoins,
  creditCoinsForDeliveredOrder,
  getCoinsBalance,
  getCoinsSummary,
  redeemCoinsForOrder,
  refundCoinsForCancelledOrder,
  validateCoinRedemption
} = require("../src/lib/coinsLedger");
const {
  PRICE_TAMPER_CODE,
  assertCoinRedemptionIntegrity,
  authorizeCoinRedemption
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

function seedCoinEntry(db, entry) {
  if (!Array.isArray(db.coinsLedger)) db.coinsLedger = [];
  const normalized = {
    id: entry.id || `p99-${entry.type}-${entry.orderId}`,
    userId: entry.userId,
    orderId: entry.orderId,
    type: entry.type,
    coins: Math.abs(Number(entry.coins || 0)),
    delta: Number(entry.delta),
    reason: entry.reason || "",
    idempotencyKey: entry.idempotencyKey || `coins:${entry.type}:${entry.orderId}`,
    createdAt: entry.createdAt || "2026-12-15T10:00:00.000Z"
  };
  db.coinsLedger.push(normalized);
  return normalized;
}

function seedEarnCoins(userId, coins, orderId) {
  return seedCoinEntry(fixtureDb, {
    userId,
    orderId,
    type: "earn",
    coins,
    delta: Math.abs(coins),
    reason: "order_delivered"
  });
}

function seedOrder(overrides = {}) {
  const order = {
    id: overrides.id || "phase99-order-seed",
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
   1. Coins ledger maths and append-only idempotency
   -------------------------------------------------------------------------- */
test("phase99: coins ledger maths follows the 2% back / 1 Coin = Rs 1 / 10% cap economy", () => {
  assert.equal(COINS_EARN_RATE, 0.02);
  assert.equal(COINS_EARN_PERCENT, 2);
  assert.equal(COINS_INR_PER_COIN, 1);
  assert.equal(COINS_MAX_REDEMPTION_SUBTOTAL_SHARE, 0.10);

  assert.equal(calculateEarnedCoins(5000), 100);
  assert.equal(calculateEarnedCoins(4999), 99);
  assert.equal(calculateEarnedCoins(50), 1);
  assert.equal(calculateEarnedCoins(49), 0);
  assert.equal(calculateEarnedCoins(-500), 0);
  assert.equal(calculateEarnedCoins("2500"), 50);

  assert.equal(calculateCoinsDiscount(150), 150);
  assert.equal(calculateCoinsDiscount(0), 0);
  assert.equal(calculateCoinsDiscount(-10), 0);

  assert.equal(calculateMaxRedeemableCoins(5000), 500);
  assert.equal(calculateMaxRedeemableCoins(999), 99);
  assert.equal(calculateMaxRedeemableCoins(0), 0);
});

test("phase99: validateCoinRedemption rejects invalid, insufficient and over-cap redemptions", () => {
  const db = { coinsLedger: [] };
  seedCoinEntry(db, {
    userId: OWNER_ID,
    orderId: "p99-unit-earn",
    type: "earn",
    coins: 800,
    delta: 800
  });

  const invalidFloat = validateCoinRedemption(db, { userId: OWNER_ID, coins: 1.5, subtotal: 6000 });
  assert.equal(invalidFloat.ok, false);
  assert.equal(invalidFloat.status, 400);
  assert.equal(invalidFloat.code, COINS_INVALID_CODE);

  const invalidNegative = validateCoinRedemption(db, { userId: OWNER_ID, coins: -5, subtotal: 6000 });
  assert.equal(invalidNegative.ok, false);
  assert.equal(invalidNegative.code, COINS_INVALID_CODE);

  const insufficient = validateCoinRedemption(db, { userId: OWNER_ID, coins: 900, subtotal: 100000 });
  assert.equal(insufficient.ok, false);
  assert.equal(insufficient.code, COINS_INSUFFICIENT_CODE);
  assert.equal(insufficient.balance, 800);
  assert.equal(insufficient.shortfall, 100);

  const overCap = validateCoinRedemption(db, { userId: OWNER_ID, coins: 501, subtotal: 5000 });
  assert.equal(overCap.ok, false);
  assert.equal(overCap.code, COINS_REDEMPTION_LIMIT_CODE);
  assert.equal(overCap.maxRedeemableCoins, 500);

  const valid = validateCoinRedemption(db, { userId: OWNER_ID, coins: 499, subtotal: 5000 });
  assert.equal(valid.ok, true);
  assert.equal(valid.coins, 499);
  assert.equal(valid.discount, 499);
  assert.equal(valid.balanceAfter, 301);

  const zero = validateCoinRedemption(db, { userId: OWNER_ID, coins: 0, subtotal: 5000 });
  assert.equal(zero.ok, true);
  assert.equal(zero.coins, 0);
  assert.equal(zero.discount, 0);
});

test("phase99: coins ledger earn, redeem and refund are append-only and idempotent per orderId", () => {
  const db = { coinsLedger: [] };

  const notDelivered = creditCoinsForDeliveredOrder(db, { id: "o1", userId: OWNER_ID, status: "shipped", total: 5000 });
  assert.equal(notDelivered.credited, false);
  assert.equal(notDelivered.reason, "not-delivered");
  assert.equal(db.coinsLedger.length, 0);

  const earned = creditCoinsForDeliveredOrder(db, { id: "o1", userId: OWNER_ID, status: "delivered", total: 5050 });
  assert.equal(earned.ok, true);
  assert.equal(earned.credited, true);
  assert.equal(earned.coins, 101);
  assert.equal(earned.balance, 101);

  const earnedAgain = creditCoinsForDeliveredOrder(db, { id: "o1", userId: OWNER_ID, status: "delivered", total: 5050 });
  assert.equal(earnedAgain.ok, true);
  assert.equal(earnedAgain.credited, false);
  assert.equal(earnedAgain.duplicate, true);
  assert.equal(getCoinsBalance(db, OWNER_ID), 101);

  seedCoinEntry(db, {
    userId: OWNER_ID,
    orderId: "o-seed",
    type: "earn",
    coins: 400,
    delta: 400
  });
  assert.equal(getCoinsBalance(db, OWNER_ID), 501);

  const redeemed = redeemCoinsForOrder(db, { userId: OWNER_ID, orderId: "o2", coins: 450, subtotal: 5000 });
  assert.equal(redeemed.ok, true);
  assert.equal(redeemed.redeemed, true);
  assert.equal(redeemed.coins, 450);
  assert.equal(redeemed.discount, 450);
  assert.equal(redeemed.balanceAfter, 51);
  assert.equal(redeemed.entry.delta, -450);

  const redeemedAgain = redeemCoinsForOrder(db, { userId: OWNER_ID, orderId: "o2", coins: 450, subtotal: 5000 });
  assert.equal(redeemedAgain.ok, true);
  assert.equal(redeemedAgain.redeemed, false);
  assert.equal(redeemedAgain.duplicate, true);
  assert.equal(getCoinsBalance(db, OWNER_ID), 51);

  const overdraw = redeemCoinsForOrder(db, { userId: OWNER_ID, orderId: "o3", coins: 100, subtotal: 5000 });
  assert.equal(overdraw.ok, false);
  assert.equal(overdraw.code, COINS_INSUFFICIENT_CODE);
  assert.equal(getCoinsBalance(db, OWNER_ID), 51);

  const refunded = refundCoinsForCancelledOrder(db, { id: "o2", userId: OWNER_ID, status: "cancelled" });
  assert.equal(refunded.ok, true);
  assert.equal(refunded.refunded, true);
  assert.equal(refunded.coins, 450);
  assert.equal(refunded.balance, 501);

  const refundedAgain = refundCoinsForCancelledOrder(db, { id: "o2", userId: OWNER_ID, status: "cancelled" });
  assert.equal(refundedAgain.ok, true);
  assert.equal(refundedAgain.refunded, false);
  assert.equal(refundedAgain.duplicate, true);
  assert.equal(getCoinsBalance(db, OWNER_ID), 501);

  const noRedemption = refundCoinsForCancelledOrder(db, { id: "o-never-redeemed", userId: OWNER_ID, status: "cancelled" });
  assert.equal(noRedemption.ok, true);
  assert.equal(noRedemption.refunded, false);
  assert.equal(noRedemption.reason, "no-redemption");

  const summary = getCoinsSummary(db, OWNER_ID);
  assert.equal(summary.balance, 501);
  assert.equal(summary.lifetimeEarned, 501);
  assert.equal(summary.redeemedCoins, 450);
  assert.equal(summary.refundedCoins, 450);
  assert.equal(summary.netRedeemedCoins, 0);
  assert.equal(db.coinsLedger.length, 4, "ledger rows are only appended, never rewritten");
});

/* --------------------------------------------------------------------------
   2. GET /api/coins/balance auth, no-store and IDOR protection
   -------------------------------------------------------------------------- */
test("phase99: coins balance endpoint requires auth, is never cached and blocks foreign userId claims", async () => {
  seedEarnCoins(OWNER_ID, 650, "owner-earn-1");
  seedCoinEntry(fixtureDb, {
    userId: OWNER_ID,
    orderId: "owner-redeem-1",
    type: "redeem",
    coins: 150,
    delta: -150,
    reason: "checkout_redemption"
  });
  seedEarnCoins(RIVAL_ID, 1400, "rival-earn-1");

  const anonymous = await fetchJson("/api/coins/balance");
  assert.equal(anonymous.response.status, 401);

  const own = await fetchJson("/api/coins/balance", { headers: authHeaders(OWNER_ID) });
  assert.equal(own.response.status, 200, JSON.stringify(own.body));
  assert.match(String(own.response.headers.get("cache-control")), /no-store/i);
  assert.equal(own.body.ok, true);
  assert.equal(own.body.balance, 500);
  assert.equal(own.body.coinsBalance, 500);
  assert.equal(own.body.lifetimeEarned, 650);
  assert.equal(own.body.redeemedCoins, 150);
  assert.equal(own.body.userId, OWNER_ID);
  assert.equal(own.body.economy.earnPercent, 2);
  assert.equal(own.body.economy.inrPerCoin, 1);
  assert.equal(own.body.economy.maxRedemptionSubtotalShare, 0.10);
  assert.ok(Array.isArray(own.body.recentTransactions));
  assert.equal(own.body.recentTransactions.length, 2);
  assert.ok(own.body.recentTransactions.every((entry) => entry.userId === undefined));
  assert.ok(own.body.recentTransactions.every((entry) => entry.orderId.startsWith("owner-")));
  assert.equal(JSON.stringify(own.body).includes("rival-earn-1"), false, "foreign ledger rows must never leak");

  const queryIdor = await fetchJson(`/api/coins/balance?userId=${RIVAL_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(queryIdor.response.status, 403);
  assert.equal(queryIdor.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const queryIdorSnake = await fetchJson(`/api/coins/balance?user_id=${RIVAL_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(queryIdorSnake.response.status, 403);
  assert.equal(queryIdorSnake.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const pathIdor = await fetchJson(`/api/coins/balance/${RIVAL_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(pathIdor.response.status, 403);
  assert.equal(pathIdor.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const pathOwn = await fetchJson(`/api/coins/balance/${OWNER_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(pathOwn.response.status, 200);
  assert.equal(pathOwn.body.balance, 500);

  const rival = await fetchJson("/api/coins/balance", { headers: authHeaders(RIVAL_ID) });
  assert.equal(rival.response.status, 200);
  assert.equal(rival.body.balance, 1400);
});

/* --------------------------------------------------------------------------
   3. Delivered order credits 2% Coins exactly once
   -------------------------------------------------------------------------- */
test("phase99: marking an order Delivered credits 2% back in Coins exactly once", async () => {
  seedOrder({ id: "p99-deliver-status", status: "shipped", total: 6500, subtotal: 6500 });

  const delivered = await patchJson(
    "/api/admin/orders/p99-deliver-status/status",
    { status: "delivered" },
    adminMfaHeaders()
  );
  assert.equal(delivered.response.status, 200, JSON.stringify(delivered.body));
  assert.equal(delivered.body.coins.credited, true);
  assert.equal(delivered.body.coins.coins, 130);
  assert.equal(delivered.body.coins.balance, 130);
  assert.equal(fixtureDb.coinsLedger.length, 1);
  assert.equal(fixtureDb.coinsLedger[0].type, "earn");
  assert.equal(fixtureDb.coinsLedger[0].delta, 130);

  // Phase 85 loyalty points still earn at 1 point per Rs 100.
  assert.equal(delivered.body.loyalty.credited, true);
  assert.equal(delivered.body.loyalty.points, 65);

  const sameStatus = await patchJson(
    "/api/admin/orders/p99-deliver-status/status",
    { status: "delivered" },
    adminMfaHeaders()
  );
  assert.equal(sameStatus.response.status, 200);
  assert.equal(fixtureDb.coinsLedger.length, 1);
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 130);

  const shippedAgain = await patchJson(
    "/api/admin/orders/p99-deliver-status/status",
    { status: "shipped" },
    adminMfaHeaders()
  );
  assert.equal(shippedAgain.response.status, 200, JSON.stringify(shippedAgain.body));
  const deliveredAgain = await patchJson(
    "/api/admin/orders/p99-deliver-status/status",
    { status: "delivered" },
    adminMfaHeaders()
  );
  assert.equal(deliveredAgain.response.status, 200, JSON.stringify(deliveredAgain.body));
  assert.equal(deliveredAgain.body.coins.credited, false);
  assert.equal(deliveredAgain.body.coins.duplicate, true);
  assert.equal(fixtureDb.coinsLedger.length, 1);
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 130);
});

test("phase99: shipment endpoint marking Delivered credits 2% Coins once", async () => {
  seedOrder({ id: "p99-deliver-shipment", status: "shipped", total: 4200, subtotal: 4200 });

  const delivered = await patchJson(
    "/api/admin/orders/p99-deliver-shipment/shipment",
    { status: "delivered", trackingNumber: "EMTRK99001", courierName: "ElectroMart Express" },
    adminMfaHeaders()
  );
  assert.equal(delivered.response.status, 200, JSON.stringify(delivered.body));
  assert.equal(delivered.body.coins.credited, true);
  assert.equal(delivered.body.coins.coins, 84);
  assert.equal(fixtureDb.coinsLedger.length, 1);
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 84);

  const repeat = await patchJson(
    "/api/admin/orders/p99-deliver-shipment/shipment",
    { status: "delivered" },
    adminMfaHeaders()
  );
  assert.equal(repeat.response.status, 200, JSON.stringify(repeat.body));
  assert.equal(fixtureDb.coinsLedger.length, 1);
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 84);
});

/* --------------------------------------------------------------------------
   4. Order creation redemption, tamper rejection, cap and insufficient
   -------------------------------------------------------------------------- */
test("phase99: order creation redeems ElectroMart Coins server-side and rejects tampered discounts", async () => {
  seedEarnCoins(OWNER_ID, 2000, "seed-order-owner");

  const basePayload = {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PRODUCT_ID, quantity: 1 }]
  };

  const tamperedDiscount = await postJson("/api/orders", {
    ...basePayload,
    coinsToRedeem: 300,
    coinsDiscount: 900
  }, authHeaders(OWNER_ID));
  assert.equal(tamperedDiscount.response.status, 400);
  assert.equal(tamperedDiscount.body.code, PRICE_TAMPER_CODE);
  assert.ok(tamperedDiscount.body.mismatches.some((entry) => entry.field === "coinsDiscount"));
  assert.equal(fixtureDb.orders.length, 0);
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 2000);

  const fractionalCoins = await postJson("/api/orders", {
    ...basePayload,
    coinsToRedeem: 1.5
  }, authHeaders(OWNER_ID));
  assert.equal(fractionalCoins.response.status, 400);
  assert.equal(fractionalCoins.body.code, PRICE_TAMPER_CODE);
  assert.equal(fixtureDb.orders.length, 0);

  const nonNumericCoins = await postJson("/api/orders", {
    ...basePayload,
    coinsToRedeem: "not-a-number"
  }, authHeaders(OWNER_ID));
  assert.equal(nonNumericCoins.response.status, 400);
  assert.equal(nonNumericCoins.body.code, PRICE_TAMPER_CODE);

  const overCap = await postJson("/api/orders", {
    ...basePayload,
    coinsToRedeem: 601
  }, authHeaders(OWNER_ID));
  assert.equal(overCap.response.status, 400);
  assert.equal(overCap.body.code, COINS_REDEMPTION_LIMIT_CODE);
  assert.equal(overCap.body.maxRedeemableCoins, 600);
  assert.equal(fixtureDb.orders.length, 0);
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 2000);

  const insufficient = await postJson("/api/orders", {
    ...basePayload,
    coinsToRedeem: 2500
  }, authHeaders(OWNER_ID));
  assert.equal(insufficient.response.status, 400);
  assert.equal(insufficient.body.code, COINS_INSUFFICIENT_CODE);
  assert.equal(fixtureDb.orders.length, 0);
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 2000);

  const rivalBase = await postJson("/api/orders", basePayload, authHeaders(RIVAL_ID));
  assert.equal(rivalBase.response.status, 201, JSON.stringify(rivalBase.body));

  const redeemed = await postJson("/api/orders", {
    ...basePayload,
    coinsToRedeem: 500
  }, authHeaders(OWNER_ID));
  assert.equal(redeemed.response.status, 201, JSON.stringify(redeemed.body));
  assert.equal(redeemed.body.coinsRedeemed, 500);
  assert.equal(redeemed.body.coinsDiscount, 500);
  assert.equal(redeemed.body.coinsBalanceAfter, 1500);
  assert.equal(
    Math.round((rivalBase.body.total - redeemed.body.total) * 100) / 100,
    500,
    "server subtracts the Coins discount after tax"
  );
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 1500);
  const redeemEntry = fixtureDb.coinsLedger.find((entry) => entry.type === "redeem" && entry.orderId === redeemed.body.id);
  assert.ok(redeemEntry, "redemption entry is appended to the Coins ledger");
  assert.equal(redeemEntry.delta, -500);
  assert.equal(redeemEntry.userId, OWNER_ID);

  // Coins + loyalty points may be combined in the same order.
  fixtureDb.loyaltyLedger.push({
    id: "p99-loyalty-seed",
    userId: OWNER_ID,
    orderId: "seed-order-loyalty",
    type: "earn",
    points: 500,
    delta: 500,
    reason: "order_delivered",
    idempotencyKey: "loyalty:earn:seed-order-loyalty",
    createdAt: "2026-12-15T10:00:00.000Z"
  });
  const combined = await postJson("/api/orders", {
    ...basePayload,
    loyaltyPointsToRedeem: 100,
    coinsToRedeem: 100
  }, authHeaders(OWNER_ID));
  assert.equal(combined.response.status, 201, JSON.stringify(combined.body));
  assert.equal(combined.body.loyaltyPointsRedeemed, 100);
  assert.equal(combined.body.coinsRedeemed, 100);
  assert.equal(
    Math.round((rivalBase.body.total - combined.body.total) * 100) / 100,
    200
  );

  const balance = await fetchJson("/api/coins/balance", { headers: authHeaders(OWNER_ID) });
  assert.equal(balance.response.status, 200);
  assert.equal(balance.body.balance, 1400);
  assert.equal(balance.body.lifetimeEarned, 2000);
  assert.equal(balance.body.redeemedCoins, 600);

  // Integrity helpers are directly locked too.
  assert.equal(assertCoinRedemptionIntegrity({ body: { coinsToRedeem: 500, coinsDiscount: 500 } }).ok, true);
  assert.equal(assertCoinRedemptionIntegrity({ body: { coinsToRedeem: 500, coinsDiscount: 499 } }).code, PRICE_TAMPER_CODE);
  const authorized = authorizeCoinRedemption(fixtureDb, { userId: OWNER_ID, coins: 600, subtotal: 6000 });
  assert.equal(authorized.ok, true);
  assert.equal(authorized.balanceAfter, 800);
});

/* --------------------------------------------------------------------------
   5. Concurrent double-spend protection under the global write lock
   -------------------------------------------------------------------------- */
test("phase99: two simultaneous coin redemptions cannot double-spend the same Coins", async () => {
  seedEarnCoins(OWNER_ID, 300, "seed-order-double");

  const payload = {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PRODUCT_ID, quantity: 1 }],
    coinsToRedeem: 200
  };

  const [first, second] = await Promise.all([
    postJson("/api/orders", payload, authHeaders(OWNER_ID)),
    postJson("/api/orders", payload, authHeaders(OWNER_ID))
  ]);

  const statuses = [first.response.status, second.response.status].sort((left, right) => left - right);
  assert.deepEqual(statuses, [201, 400], `expected one success and one rejection, got ${statuses.join(",")}`);

  const rejected = first.response.status === 400 ? first : second;
  assert.equal(rejected.body.code, COINS_INSUFFICIENT_CODE);
  assert.equal(fixtureDb.orders.length, 1, "only the winning order is persisted");
  assert.equal(fixtureDb.coinsLedger.filter((entry) => entry.type === "redeem").length, 1);
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 100, "balance can never go negative");
});

/* --------------------------------------------------------------------------
   6. Customer and admin cancellation refund redeemed Coins exactly once
   -------------------------------------------------------------------------- */
test("phase99: customer cancellation refunds redeemed Coins once", async () => {
  seedEarnCoins(OWNER_ID, 1000, "seed-order-cancel");

  const placed = await postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PRODUCT_ID, quantity: 1 }],
    coinsToRedeem: 300
  }, authHeaders(OWNER_ID));
  assert.equal(placed.response.status, 201, JSON.stringify(placed.body));
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 700);

  const cancelled = await patchJson(
    `/api/orders/${encodeURIComponent(placed.body.id)}/cancel`,
    { reason: "Changed my mind" },
    authHeaders(OWNER_ID)
  );
  assert.equal(cancelled.response.status, 200, JSON.stringify(cancelled.body));
  assert.ok(cancelled.body.coinsRefund, "cancellation response reports the Coins refund");
  assert.equal(cancelled.body.coinsRefund.coins, 300);
  assert.equal(cancelled.body.coinsRefund.balance, 1000);
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 1000);
  assert.equal(fixtureDb.coinsLedger.filter((entry) => entry.type === "refund").length, 1);
  const refundEntry = fixtureDb.coinsLedger.find((entry) => entry.type === "refund");
  assert.equal(refundEntry.delta, 300);
  assert.equal(refundEntry.orderId, placed.body.id);

  const repeated = await patchJson(
    `/api/orders/${encodeURIComponent(placed.body.id)}/cancel`,
    { reason: "Changed my mind" },
    authHeaders(OWNER_ID)
  );
  assert.equal(repeated.response.status, 200);
  assert.equal(getCoinsBalance(fixtureDb, OWNER_ID), 1000, "a repeat cancel never double-refunds");
  assert.equal(fixtureDb.coinsLedger.filter((entry) => entry.type === "refund").length, 1);
});

test("phase99: admin cancellation refunds a shopper's redeemed Coins once", async () => {
  seedEarnCoins(RIVAL_ID, 800, "seed-order-admin-cancel");

  const placed = await postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: BUDS_ID, quantity: 1 }],
    coinsToRedeem: 200
  }, authHeaders(RIVAL_ID));
  assert.equal(placed.response.status, 201, JSON.stringify(placed.body));
  assert.equal(getCoinsBalance(fixtureDb, RIVAL_ID), 600);

  const cancelled = await patchJson(
    `/api/admin/orders/${encodeURIComponent(placed.body.id)}/status`,
    { status: "cancelled" },
    adminMfaHeaders()
  );
  assert.equal(cancelled.response.status, 200, JSON.stringify(cancelled.body));
  assert.equal(cancelled.body.coinsRefund.coins, 200);
  assert.equal(cancelled.body.coinsRefund.balance, 800);
  assert.equal(getCoinsBalance(fixtureDb, RIVAL_ID), 800);
  assert.equal(fixtureDb.coinsLedger.filter((entry) => entry.type === "refund").length, 1);
});

/* --------------------------------------------------------------------------
   7. Product reviews: sanitization, filters, sort, verified purchase, helpful
   -------------------------------------------------------------------------- */
test("phase99: review API sanitizes XSS, derives verified purchase, filters by stars and verified buyers", async () => {
  fixtureDb.orders.push({
    userId: OWNER_ID,
    status: "delivered",
    paymentStatus: "paid",
    items: [{ productId: PRODUCT_ID, quantity: 1 }]
  });

  const anonymous = await postJson(`/api/products/${PRODUCT_ID}/reviews`, {
    rating: 5,
    headline: "Great",
    text: "Works well"
  });
  assert.equal(anonymous.response.status, 401);

  const malicious = await postJson(`/api/products/${PRODUCT_ID}/reviews`, {
    rating: 5,
    headline: "<script>alert('x')</script>Great <b>phone</b>",
    text: "Nice <img src=x onerror=alert(1)> device javascript:alert(2)",
    verifiedPurchase: false
  }, authHeaders(OWNER_ID));
  assert.equal(malicious.response.status, 201, JSON.stringify(malicious.body));
  assert.equal(malicious.body.review.verifiedPurchase, true);
  assert.equal(malicious.body.review.title, "Great phone");
  assert.doesNotMatch(malicious.body.review.comment, /<|>|javascript:|onerror/i);

  const storedReview = fixtureDb.productReviews[0];
  assert.doesNotMatch(storedReview.headline, /<|>|script/i);
  assert.doesNotMatch(storedReview.text, /<|>|onerror|javascript:/i);
  assert.equal("userId" in malicious.body.review, false);
  assert.equal("status" in malicious.body.review, false);
  assert.deepEqual(
    Object.keys(malicious.body.review).sort(),
    ["comment", "createdAt", "helpfulCount", "id", "rating", "reviewerName", "title", "verifiedPurchase"].sort()
  );

  const unverified = await postJson(`/api/products/${PRODUCT_ID}/reviews`, {
    rating: 4,
    headline: "Good value",
    text: "Decent battery life."
  }, authHeaders(RIVAL_ID));
  assert.equal(unverified.response.status, 201);
  assert.equal(unverified.body.review.verifiedPurchase, false);

  const third = await postJson(`/api/products/${PRODUCT_ID}/reviews`, {
    rating: 5,
    headline: "Excellent",
    text: "Second verified review."
  }, authHeaders(OWNER_ID));
  assert.equal(third.response.status, 201);

  const all = await fetchJson(`/api/products/${PRODUCT_ID}/reviews`);
  assert.equal(all.response.status, 200);
  assert.equal(all.body.reviews.length, 3);
  assert.equal(all.body.summary.count, 3);
  assert.equal(all.body.summary.verifiedCount, 2);
  assert.equal(all.body.summary.verifiedPercentage, 67);
  assert.equal(JSON.stringify(all.body).includes("userId"), false);
  assert.equal(JSON.stringify(all.body).includes("status"), false);

  const verifiedOnly = await fetchJson(`/api/products/${PRODUCT_ID}/reviews?verified=true`);
  assert.equal(verifiedOnly.response.status, 200);
  assert.equal(verifiedOnly.body.reviews.length, 2);
  assert.ok(verifiedOnly.body.reviews.every((review) => review.verifiedPurchase === true));
  assert.equal(verifiedOnly.body.summary.count, 3, "summary always describes the whole product");

  const fiveStar = await fetchJson(`/api/products/${PRODUCT_ID}/reviews?stars=5`);
  assert.equal(fiveStar.response.status, 200);
  assert.equal(fiveStar.body.reviews.length, 2);
  assert.ok(fiveStar.body.reviews.every((review) => review.rating === 5));

  const fourStar = await fetchJson(`/api/products/${PRODUCT_ID}/reviews?stars=4`);
  assert.equal(fourStar.body.reviews.length, 1);

  const threeStar = await fetchJson(`/api/products/${PRODUCT_ID}/reviews?stars=3`);
  assert.equal(threeStar.body.reviews.length, 0);

  const highest = await fetchJson(`/api/products/${PRODUCT_ID}/reviews?sort=highest`);
  assert.deepEqual(highest.body.reviews.map((review) => review.rating), [5, 5, 4]);

  const recent = await fetchJson(`/api/products/${PRODUCT_ID}/reviews?sort=recent`);
  assert.equal(recent.response.status, 200);
  assert.equal(recent.body.reviews.length, 3);

  const reviewId = malicious.body.review.id;
  const helpfulFirst = await postJson(`/api/products/${PRODUCT_ID}/reviews/${reviewId}/helpful`, {}, authHeaders(RIVAL_ID));
  assert.equal(helpfulFirst.response.status, 200);
  assert.equal(helpfulFirst.body.helpfulCount, 1);
  const helpfulAgain = await postJson(`/api/products/${PRODUCT_ID}/reviews/${reviewId}/helpful`, {}, authHeaders(RIVAL_ID));
  assert.equal(helpfulAgain.body.helpfulCount, 1, "one vote per shopper per review");

  const mostHelpful = await fetchJson(`/api/products/${PRODUCT_ID}/reviews?sort=helpful`);
  assert.equal(mostHelpful.body.reviews[0].id, reviewId);
  assert.equal(mostHelpful.body.reviews[0].helpfulCount, 1);
});

/* --------------------------------------------------------------------------
   8. Product Q&A: sanitization, seller answers, search and helpful voting
   -------------------------------------------------------------------------- */
test("phase99: Q&A API sanitizes content, tags verified seller answers and searches questions and answers", async () => {
  const anonymous = await postJson(`/api/products/${PRODUCT_ID}/questions`, {
    question: "Does this support dual SIM?"
  });
  assert.equal(anonymous.response.status, 401);

  const shortQuestion = await postJson(`/api/products/${PRODUCT_ID}/questions`, {
    question: "Hi"
  }, authHeaders(OWNER_ID));
  assert.equal(shortQuestion.response.status, 400);

  const created = await postJson(`/api/products/${PRODUCT_ID}/questions`, {
    question: "<b>Does this support</b> dual SIM <script>alert(1)</script>?"
  }, authHeaders(OWNER_ID));
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.question.question, "Does this support dual SIM ?");
  assert.equal("userId" in created.body.question, false);
  assert.equal("status" in created.body.question, false);
  const questionId = created.body.question.id;
  assert.doesNotMatch(fixtureDb.productQuestions[0].question, /<|>|script/i);

  const communityAnswer = await postJson(
    `/api/products/${PRODUCT_ID}/questions/${questionId}/answers`,
    { answer: "Yes <img src=x onerror=alert(1)> dual SIM works." },
    authHeaders(RIVAL_ID)
  );
  assert.equal(communityAnswer.response.status, 201, JSON.stringify(communityAnswer.body));
  assert.equal(communityAnswer.body.answer.verifiedSeller, false);
  assert.doesNotMatch(communityAnswer.body.answer.answer, /<|>|onerror/i);

  const sellerAnswer = await postJson(
    `/api/products/${PRODUCT_ID}/questions/${questionId}/answers`,
    { answer: "Confirmed by ElectroMart: dual 5G SIM supported." },
    authHeaders(ADMIN_ID)
  );
  assert.equal(sellerAnswer.response.status, 201, JSON.stringify(sellerAnswer.body));
  assert.equal(sellerAnswer.body.answer.verifiedSeller, true);

  const secondQuestion = await postJson(`/api/products/${PRODUCT_ID}/questions`, {
    question: "What is the warranty period for this model?"
  }, authHeaders(RIVAL_ID));
  assert.equal(secondQuestion.response.status, 201);

  const listed = await fetchJson(`/api/products/${PRODUCT_ID}/questions`);
  assert.equal(listed.response.status, 200);
  assert.equal(listed.body.questions.length, 2);
  assert.equal(JSON.stringify(listed.body).includes("userId"), false);
  assert.equal(JSON.stringify(listed.body).includes("status"), false);
  const firstQuestion = listed.body.questions.find((entry) => entry.id === questionId);
  assert.equal(firstQuestion.answers.length, 2);
  assert.equal(firstQuestion.answers.find((entry) => entry.verifiedSeller).answererName, "Phase 99 Admin");
  assert.ok(firstQuestion.answers.some((entry) => entry.verifiedSeller === false));

  const searchQuestion = await fetchJson(`/api/products/${PRODUCT_ID}/questions?q=dual%20SIM`);
  assert.equal(searchQuestion.body.questions.length, 1);
  assert.equal(searchQuestion.body.questions[0].id, questionId);

  const searchAnswer = await fetchJson(`/api/products/${PRODUCT_ID}/questions?q=warranty`);
  assert.equal(searchAnswer.body.questions.length, 1);
  assert.equal(searchAnswer.body.questions[0].id, secondQuestion.body.question.id);

  const helpful = await postJson(
    `/api/products/${PRODUCT_ID}/questions/${questionId}/helpful`,
    { helpful: true },
    authHeaders(RIVAL_ID)
  );
  assert.equal(helpful.response.status, 200);
  assert.equal(helpful.body.helpfulCount, 1);
  const switched = await postJson(
    `/api/products/${PRODUCT_ID}/questions/${questionId}/helpful`,
    { helpful: false },
    authHeaders(RIVAL_ID)
  );
  assert.equal(switched.response.status, 200);
  assert.equal(switched.body.helpfulCount, 0);
  assert.equal(switched.body.unhelpfulCount, 1);
});
