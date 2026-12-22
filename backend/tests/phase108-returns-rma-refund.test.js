/* ==========================================================================
   ElectroMart - Phase 108 backend-authoritative returns, RMA timeline and
   idempotent refund settlement suite
   --------------------------------------------------------------------------
   Locks the Phase 108 contract:

     1. POST /api/orders/:id/after-sales accepts resolution, refundDestination,
        pickupSlot and pickupAddress, still enforces the 6-digit OTP + serial /
        seal checks, and returns a server-issued RMA number with a rich
        timeline.
     2. GET /api/after-sales/my and GET /api/after-sales/:id expose only the
        caller's cases; foreign ids answer 403 FORBIDDEN_RESOURCE_ACCESS.
     3. Admin after-sales GET/POST/PATCH are 2FA gated (ADMIN_2FA_SESSION_REQUIRED)
        and every mutation writes admin audit entries.
     4. Refund settlement is idempotent and keyed by caseId/orderId: wallet
        credit (`user.walletBalance`), explicit Coins credit (1 Coin = Rs 1)
        and Razorpay original-source refund (with the 503 disabled guard).
        Retrying or opening a second case can never double-credit.

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const OWNER_ID = "phase108-owner";
const OWNER_EMAIL = "owner.phase108@electromart.test";
const OWNER_NAME = "Phase 108 Owner";
const RIVAL_ID = "phase108-rival";
const RIVAL_EMAIL = "rival.phase108@electromart.test";
const ADMIN_ID = "phase108-admin";
const ADMIN_EMAIL = "admin.phase108@electromart.test";

const PRODUCT_ID = "phase108-phone";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase108-returns-rma-jwt-secret-2026-abcdefghijkl",
  PII_ENCRYPTION_KEY: "phase108-returns-rma-pii-key-2026-abcdefghijkl",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase108returns1234",
  RAZORPAY_KEY_SECRET: "phase108-returns-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase108-returns-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase108-returns-otp-pepper-2026-abcdefghijkl",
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
    walletBalance: 0,
    createdAt: "2024-01-01T00:00:00.000Z",
    ...extra
  };
}

function buildDeliveredOrder({ id, serialNumber, total, paymentMethod = "upi" }) {
  const deliveredAt = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  return {
    id,
    userId: OWNER_ID,
    status: "delivered",
    paymentStatus: "paid",
    paymentMethod,
    total,
    subtotal: total,
    shipping: 0,
    tax: 0,
    currency: "INR",
    deliveredAt,
    createdAt: deliveredAt,
    shippingAddress: "42 MG Road, Bengaluru, Karnataka 560001",
    items: [
      {
        productId: PRODUCT_ID,
        name: "ElectroMart Pulse 5G Phone",
        price: total,
        quantity: 1,
        serialNumber
      }
    ],
    serialNumbers: [
      {
        productId: PRODUCT_ID,
        productName: "ElectroMart Pulse 5G Phone",
        serialNumber,
        lockedAt: deliveredAt,
        invoiceLocked: true
      }
    ],
    statusHistory: [
      { status: "delivered", at: deliveredAt, label: "Delivered" }
    ],
    trackingEvents: [
      { status: "delivered", at: deliveredAt, label: "Delivered" }
    ]
  };
}

function buildPayment({ id, orderId, amount, provider = "simulated", status = "captured", method = "upi", gatewayPaymentId = "" }) {
  const at = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  return {
    id,
    orderId,
    userId: OWNER_ID,
    method,
    provider,
    status,
    amount,
    currency: "INR",
    attempt: 1,
    amountAuthorized: amount,
    amountCaptured: amount,
    amountRefunded: 0,
    metadata: gatewayPaymentId ? { gatewayPaymentId } : {},
    createdAt: at,
    updatedAt: at,
    capturedAt: at,
    timeline: []
  };
}

function buildFixtureDb() {
  return {
    users: [
      buildUser(OWNER_ID, OWNER_NAME, OWNER_EMAIL, "customer", "+919800001081", { walletBalance: 100 }),
      buildUser(RIVAL_ID, "Phase 108 Rival", RIVAL_EMAIL, "customer", "+919800001082"),
      buildUser(ADMIN_ID, "Phase 108 Admin", ADMIN_EMAIL, "admin", "+919800001083")
    ],
    products: [
      {
        id: PRODUCT_ID,
        name: "ElectroMart Pulse 5G Phone",
        brand: "ElectroMart",
        category: "mobile",
        price: 5000,
        gstRate: 0.18,
        stock: 25,
        status: "active"
      }
    ],
    orders: [
      buildDeliveredOrder({ id: "p108-order-wallet", serialNumber: "SN-P108-WALLET", total: 5000 }),
      buildDeliveredOrder({ id: "p108-order-coins", serialNumber: "SN-P108-COINS", total: 2000 }),
      buildDeliveredOrder({ id: "p108-order-original", serialNumber: "SN-P108-ORIGINAL", total: 3000 })
    ],
    payments: [
      buildPayment({ id: "p108-pay-wallet", orderId: "p108-order-wallet", amount: 5000 }),
      buildPayment({ id: "p108-pay-coins", orderId: "p108-order-coins", amount: 2000 }),
      buildPayment({
        id: "p108-pay-original",
        orderId: "p108-order-original",
        amount: 3000,
        provider: "razorpay",
        gatewayPaymentId: "pay_test_p108"
      })
    ],
    coupons: [],
    loyaltyLedger: [],
    coinsLedger: [],
    inventoryReservations: [],
    orderNotifications: [],
    afterSalesCases: [],
    giftCards: [],
    giftCardRedemptions: [],
    corporateInvoices: [],
    authOtpChallenges: [],
    orderOtpChallenges: [],
    orderOtpAudit: [],
    securityAuditLog: [],
    trustScoreEvents: [],
    trustScoreProfiles: {},
    paymentSourceReservations: [],
    exchangeQuotes: [],
    paymentWebhookEvents: [],
    adminAuditTrail: [],
    orderCancellationLog: []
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
  createAfterSalesCase,
  normalizeAfterSalesCase
} = require("../src/lib/afterSalesCases");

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
    adminTwoFactorVerifiedAt: "2026-12-22T10:00:00.000Z"
  });
}

async function fetchJson(urlPath, options = {}) {
  const response = await fetch(`${baseUrl}${urlPath}`, {
    ...options,
    signal: options.signal || AbortSignal.timeout(10000)
  });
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

async function requestReturnOtp(orderId) {
  const otp = await postJson(`/api/orders/${orderId}/return/otp`, { channel: "whatsapp" }, authHeaders(OWNER_ID));
  assert.equal(otp.response.status, 200, JSON.stringify(otp.body));
  assert.match(String(otp.body.challengeId), /^[A-Za-z0-9-]{8,}$/);
  assert.match(String(otp.body.otpPreview), /^\d{6}$/);
  return otp.body;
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
   1. Case model: RMA number, resolution, destination, pickup and timeline
   -------------------------------------------------------------------------- */
test("phase108: case model issues a server RMA number with rich timeline and pickup details", () => {
  const db = { afterSalesCases: [] };
  const order = {
    id: "order-model-1",
    userId: OWNER_ID,
    paymentMethod: "upi",
    status: "delivered",
    total: 4999,
    items: [{ productId: PRODUCT_ID, quantity: 1 }]
  };
  const created = createAfterSalesCase(db, order, {
    resolution: "replacement",
    reason: "defective",
    refundDestination: "original",
    pickupSlot: { date: "2026-12-23", slot: "morning", label: "Morning 9 AM - 12 PM" },
    pickupAddress: {
      fullName: OWNER_NAME,
      addressLine: "42 MG Road",
      city: "Bengaluru",
      state: "Karnataka",
      pincode: "560001",
      phone: "+919800001081"
    },
    note: "Phone overheats while charging."
  });

  assert.equal(created.ok, true);
  const item = created.caseItem;
  assert.equal(item.type, "exchange");
  assert.equal(item.resolution, "replacement");
  assert.equal(item.resolutionLabel, "Replacement");
  assert.equal(item.refundDestination, "original");
  assert.equal(item.refundDestinationLabel, "Original payment method");
  assert.match(item.rmaNumber, /^EM-RMA-\d{8}-[A-F0-9]{6}$/);
  assert.equal(item.pickupSlot.date, "2026-12-23");
  assert.equal(item.pickupSlot.slot, "morning");
  assert.equal(item.pickupAddress.city, "Bengaluru");
  assert.ok(item.timeline.length >= 2);
  assert.ok(item.timeline.some((entry) => entry.label === "RMA issued"));
  assert.equal(item.timeline[0].details.rmaNumber, item.rmaNumber);

  const normalized = normalizeAfterSalesCase({ ...item, rmaNumber: "" });
  assert.match(normalized.rmaNumber, /^EM-RMA-\d{8}-[A-F0-9]{6}$/);
});

/* --------------------------------------------------------------------------
   2. Customer after-sales submission with OTP + ownership routes
   -------------------------------------------------------------------------- */
test("phase108: customer POST after-sales requires OTP and returns server RMA, timeline and pickup", async () => {
  const noOtp = await postJson("/api/orders/p108-order-wallet/after-sales", {
    resolution: "refund",
    refundDestination: "wallet",
    reason: "damaged"
  }, authHeaders(OWNER_ID));
  assert.equal(noOtp.response.status, 428);

  const otp = await requestReturnOtp("p108-order-wallet");
  const wrongOtp = await postJson("/api/orders/p108-order-wallet/after-sales", {
    resolution: "refund",
    refundDestination: "wallet",
    reason: "damaged",
    returnOtpChallengeId: otp.challengeId,
    returnOtpCode: otp.otpPreview === "000000" ? "111111" : "000000",
    serialNumber: "SN-P108-WALLET",
    sealIntact: true,
    tamperSealAccepted: true
  }, authHeaders(OWNER_ID));
  assert.equal(wrongOtp.response.status, 400);

  const created = await postJson("/api/orders/p108-order-wallet/after-sales", {
    resolution: "refund",
    refundDestination: "wallet",
    reason: "damaged",
    note: "Screen flickers on arrival.",
    returnOtpChallengeId: otp.challengeId,
    returnOtpCode: otp.otpPreview,
    serialNumber: "SN-P108-WALLET",
    sealIntact: true,
    tamperSealAccepted: true,
    pickupSlot: { date: "2026-12-23", slot: "afternoon", label: "Afternoon 2 PM - 5 PM" },
    pickupAddress: {
      fullName: OWNER_NAME,
      addressLine: "42 MG Road",
      city: "Bengaluru",
      state: "Karnataka",
      pincode: "560001",
      phone: "+919800001081"
    }
  }, authHeaders(OWNER_ID));

  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  const caseItem = created.body.caseItem;
  assert.match(caseItem.rmaNumber, /^EM-RMA-\d{8}-[A-F0-9]{6}$/);
  assert.equal(created.body.rmaNumber, caseItem.rmaNumber);
  assert.equal(caseItem.type, "refund");
  assert.equal(caseItem.resolution, "refund");
  assert.equal(caseItem.refundDestination, "wallet");
  assert.equal(caseItem.pickupSlot.slot, "afternoon");
  assert.equal(caseItem.pickupAddress.pincode, "560001");
  assert.ok(Array.isArray(caseItem.timeline));
  assert.ok(caseItem.timeline.length >= 2);
  assert.ok(caseItem.timeline.some((entry) => entry.label === "RMA issued"));
  assert.equal(caseItem.final, false);

  // Duplicate open claim is blocked with 409 (admin token bypasses OTP only).
  const duplicate = await postJson("/api/orders/p108-order-wallet/after-sales", {
    resolution: "refund",
    refundDestination: "wallet",
    reason: "damaged"
  }, authHeaders(ADMIN_ID));
  assert.equal(duplicate.response.status, 409);

  // Customer routes: strict ownership on /my and /:id.
  const mine = await fetchJson("/api/after-sales/my", { headers: authHeaders(OWNER_ID) });
  assert.equal(mine.response.status, 200);
  assert.equal(mine.body.count, 1);
  assert.equal(mine.body.cases[0].id, caseItem.id);
  assert.equal(mine.body.cases[0].rmaNumber, caseItem.rmaNumber);

  const byId = await fetchJson(`/api/after-sales/${caseItem.id}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(byId.response.status, 200);
  assert.equal(byId.body.caseItem.id, caseItem.id);
  assert.equal(byId.body.order.id, "p108-order-wallet");

  const byRma = await fetchJson(`/api/after-sales/${encodeURIComponent(caseItem.rmaNumber)}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(byRma.response.status, 200);
  assert.equal(byRma.body.caseItem.id, caseItem.id);

  const rivalMine = await fetchJson("/api/after-sales/my", { headers: authHeaders(RIVAL_ID) });
  assert.equal(rivalMine.response.status, 200);
  assert.equal(rivalMine.body.count, 0);

  const rivalById = await fetchJson(`/api/after-sales/${caseItem.id}`, { headers: authHeaders(RIVAL_ID) });
  assert.equal(rivalById.response.status, 403);
  assert.equal(rivalById.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const anonymous = await fetchJson("/api/after-sales/my");
  assert.equal(anonymous.response.status, 401);
});

/* --------------------------------------------------------------------------
   3. Admin 2FA gate + wallet refund idempotency
   -------------------------------------------------------------------------- */
test("phase108: admin after-sales endpoints require 2FA and wallet refund credits exactly once", async () => {
  const created = await postJson("/api/admin/after-sales", {
    orderId: "p108-order-wallet",
    resolution: "refund",
    refundDestination: "wallet",
    reason: "damaged",
    refundAmount: 5000
  }, adminMfaHeaders());
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  const caseId = created.body.caseItem.id;
  assert.equal(created.body.caseItem.refundDestination, "wallet");
  assert.match(created.body.caseItem.rmaNumber, /^EM-RMA-/);

  const anonList = await fetchJson("/api/admin/after-sales");
  assert.equal(anonList.response.status, 401);
  const noMfaList = await fetchJson("/api/admin/after-sales", { headers: authHeaders(ADMIN_ID) });
  assert.equal(noMfaList.response.status, 403);
  assert.equal(noMfaList.body.code, "ADMIN_2FA_SESSION_REQUIRED");
  const noMfaCreate = await postJson("/api/admin/after-sales", {
    orderId: "p108-order-coins",
    resolution: "refund",
    refundDestination: "coins",
    reason: "damaged"
  }, authHeaders(ADMIN_ID));
  assert.equal(noMfaCreate.response.status, 403);
  assert.equal(noMfaCreate.body.code, "ADMIN_2FA_SESSION_REQUIRED");
  const noMfaPatch = await patchJson(`/api/admin/after-sales/${caseId}`, { status: "refunded" }, authHeaders(ADMIN_ID));
  assert.equal(noMfaPatch.response.status, 403);
  assert.equal(noMfaPatch.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const listed = await fetchJson("/api/admin/after-sales", { headers: adminMfaHeaders() });
  assert.equal(listed.response.status, 200);
  assert.equal(listed.body.count, 1);
  assert.equal(listed.body.cases[0].id, caseId);

  const refunded = await patchJson(`/api/admin/after-sales/${caseId}`, {
    status: "refunded",
    refundDestination: "wallet",
    adminNote: "Refund approved after pickup inspection."
  }, adminMfaHeaders());
  assert.equal(refunded.response.status, 200, JSON.stringify(refunded.body));
  const caseItem = refunded.body.caseItem;
  assert.equal(caseItem.status, "refunded");
  assert.equal(caseItem.refundStatus, "refunded");
  assert.equal(caseItem.refundSettlementId, `RS-${caseId}`);
  assert.equal(caseItem.refundSettlement.destination, "wallet");
  assert.equal(caseItem.refundSettlement.amount, 5000);
  assert.equal(caseItem.refundSettlement.status, "refunded");
  assert.equal(refunded.body.refundSettlement.settlementId, `RS-${caseId}`);

  assert.equal(fixtureDb.users.find((u) => u.id === OWNER_ID).walletBalance, 5100);
  assert.equal(fixtureDb.giftCardRedemptions.filter((entry) => entry.status === "wallet_refund").length, 1);
  const walletEntry = fixtureDb.giftCardRedemptions.find((entry) => entry.status === "wallet_refund");
  assert.equal(walletEntry.reservationId, `wallet-refund:${caseId}`);
  assert.equal(walletEntry.orderId, "p108-order-wallet");
  assert.equal(walletEntry.amount, 5000);
  assert.equal(fixtureDb.orders.find((o) => o.id === "p108-order-wallet").paymentStatus, "refunded");
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "after_sales_case_created"));
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "after_sales_case_updated"));
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "after_sales_refund_updated"));

  // Retry the exact same PATCH: idempotent, no second wallet credit.
  const retried = await patchJson(`/api/admin/after-sales/${caseId}`, {
    status: "refunded",
    refundDestination: "wallet"
  }, adminMfaHeaders());
  assert.equal(retried.response.status, 200, JSON.stringify(retried.body));
  assert.equal(retried.body.caseItem.refundSettlementId, `RS-${caseId}`);
  assert.equal(retried.body.refundSettlement.duplicate, true);
  assert.equal(fixtureDb.users.find((u) => u.id === OWNER_ID).walletBalance, 5100);
  assert.equal(fixtureDb.giftCardRedemptions.filter((entry) => entry.status === "wallet_refund").length, 1);

  // A second case for the same order cannot trigger another payout.
  const secondCase = await postJson("/api/admin/after-sales", {
    orderId: "p108-order-wallet",
    resolution: "refund",
    refundDestination: "wallet",
    reason: "damaged",
    refundAmount: 5000
  }, adminMfaHeaders());
  assert.equal(secondCase.response.status, 201, JSON.stringify(secondCase.body));
  const blocked = await patchJson(`/api/admin/after-sales/${secondCase.body.caseItem.id}`, {
    status: "refunded",
    refundDestination: "wallet"
  }, adminMfaHeaders());
  assert.equal(blocked.response.status, 409);
  assert.equal(fixtureDb.users.find((u) => u.id === OWNER_ID).walletBalance, 5100);
});

/* --------------------------------------------------------------------------
   4. Explicit Coins refund + idempotency + balance endpoint alignment
   -------------------------------------------------------------------------- */
test("phase108: explicit Coins refund credits the ledger once and aligns /api/coins/balance", async () => {
  const created = await postJson("/api/admin/after-sales", {
    orderId: "p108-order-coins",
    resolution: "refund",
    refundDestination: "coins",
    reason: "damaged",
    refundAmount: 2000
  }, adminMfaHeaders());
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  const caseId = created.body.caseItem.id;
  assert.equal(created.body.caseItem.refundDestination, "coins");
  assert.equal(created.body.caseItem.type, "refund");

  const refunded = await patchJson(`/api/admin/after-sales/${caseId}`, {
    status: "refunded",
    refundDestination: "coins"
  }, adminMfaHeaders());
  assert.equal(refunded.response.status, 200, JSON.stringify(refunded.body));
  assert.equal(refunded.body.caseItem.status, "refunded");
  assert.equal(refunded.body.caseItem.refundSettlement.destination, "coins");
  assert.equal(refunded.body.caseItem.refundSettlement.coins, 2000);
  assert.equal(refunded.body.caseItem.refundSettlement.coinsBalanceAfter, 2000);

  const coinEntries = fixtureDb.coinsLedger.filter((entry) => entry.reason === "after_sales_refund");
  assert.equal(coinEntries.length, 1);
  assert.equal(coinEntries[0].caseId, caseId);
  assert.equal(coinEntries[0].orderId, "p108-order-coins");
  assert.equal(coinEntries[0].idempotencyKey, `coins:after_sales_refund:${caseId}`);
  assert.equal(coinEntries[0].type, "refund");
  assert.equal(coinEntries[0].delta, 2000);
  assert.equal(coinEntries[0].coins, 2000);

  const balance = await fetchJson("/api/coins/balance", { headers: authHeaders(OWNER_ID) });
  assert.equal(balance.response.status, 200);
  assert.equal(balance.body.balance, 2000);

  const retried = await patchJson(`/api/admin/after-sales/${caseId}`, {
    status: "refunded",
    refundDestination: "coins"
  }, adminMfaHeaders());
  assert.equal(retried.response.status, 200, JSON.stringify(retried.body));
  assert.equal(retried.body.refundSettlement.duplicate, true);
  assert.equal(fixtureDb.coinsLedger.filter((entry) => entry.reason === "after_sales_refund").length, 1);
  const balanceAfter = await fetchJson("/api/coins/balance", { headers: authHeaders(OWNER_ID) });
  assert.equal(balanceAfter.body.balance, 2000);
});

/* --------------------------------------------------------------------------
   5. Original Razorpay refund: 503 disabled guard + gateway call + idempotency
   -------------------------------------------------------------------------- */
test("phase108: original Razorpay refund preserves the 503 guard, refunds once and is idempotent", async () => {
  const created = await postJson("/api/admin/after-sales", {
    orderId: "p108-order-original",
    resolution: "refund",
    refundDestination: "original",
    reason: "damaged",
    refundAmount: 3000
  }, adminMfaHeaders());
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  const caseId = created.body.caseItem.id;
  assert.equal(created.body.caseItem.refundDestination, "original");

  // Disabled Razorpay must answer 503 and leave the case untouched.
  const savedKeyId = process.env.RAZORPAY_KEY_ID;
  const savedKeySecret = process.env.RAZORPAY_KEY_SECRET;
  delete process.env.RAZORPAY_KEY_ID;
  delete process.env.RAZORPAY_KEY_SECRET;
  try {
    const disabled = await patchJson(`/api/admin/after-sales/${caseId}`, {
      status: "refunded",
      refundDestination: "original"
    }, adminMfaHeaders());
    assert.equal(disabled.response.status, 503);
    assert.match(disabled.body.message, /Razorpay refund is not configured/);
    const stillOpen = fixtureDb.afterSalesCases.find((item) => item.id === caseId);
    assert.equal(stillOpen.status, "requested");
    assert.equal(fixtureDb.payments.find((p) => p.id === "p108-pay-original").status, "captured");
  } finally {
    process.env.RAZORPAY_KEY_ID = savedKeyId;
    process.env.RAZORPAY_KEY_SECRET = savedKeySecret;
  }

  const originalFetch = global.fetch;
  const razorpayCalls = [];
  global.fetch = async (url, options) => {
    const target = String(url);
    if (target.startsWith("https://api.razorpay.com/")) {
      razorpayCalls.push({ url: target, options });
      return new Response(JSON.stringify({
        id: "rfnd_test_p108",
        entity: "refund",
        payment_id: "pay_test_p108",
        amount: 300000,
        status: "processed"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };

  try {
    const refunded = await patchJson(`/api/admin/after-sales/${caseId}`, {
      status: "refunded",
      refundDestination: "original"
    }, adminMfaHeaders());
    assert.equal(refunded.response.status, 200, JSON.stringify(refunded.body));
    assert.equal(refunded.body.caseItem.status, "refunded");
    assert.equal(refunded.body.caseItem.refundStatus, "refunded");
    assert.equal(refunded.body.refundSettlement.destination, "original");
    assert.equal(refunded.body.refundSettlement.gatewayRefundId, "rfnd_test_p108");
    assert.equal(refunded.body.refundSettlement.amount, 3000);
    assert.equal(refunded.body.refundSettlement.status, "refunded");
    assert.equal(razorpayCalls.length, 1);
    assert.ok(razorpayCalls[0].url.includes("/payments/pay_test_p108/refund"));
    const requestBody = JSON.parse(razorpayCalls[0].options.body);
    assert.equal(requestBody.amount, 300000);
    assert.equal(requestBody.notes.afterSalesCaseId, caseId);

    const payment = fixtureDb.payments.find((p) => p.id === "p108-pay-original");
    assert.equal(payment.status, "refunded");
    assert.equal(payment.metadata.gatewayRefundId, "rfnd_test_p108");
    assert.equal(payment.amountRefunded, 3000);
    assert.equal(fixtureDb.orders.find((o) => o.id === "p108-order-original").paymentStatus, "refunded");

    // Retry: no second Razorpay call, no double refund.
    const retried = await patchJson(`/api/admin/after-sales/${caseId}`, {
      status: "refunded",
      refundDestination: "original"
    }, adminMfaHeaders());
    assert.equal(retried.response.status, 200, JSON.stringify(retried.body));
    assert.equal(retried.body.refundSettlement.duplicate, true);
    assert.equal(razorpayCalls.length, 1);
    assert.equal(fixtureDb.payments.find((p) => p.id === "p108-pay-original").amountRefunded, 3000);

    // Wallet and Coins balances stay untouched by an original-source refund.
    assert.equal(fixtureDb.users.find((u) => u.id === OWNER_ID).walletBalance, 100);
    assert.equal(fixtureDb.coinsLedger.length, 0);
  } finally {
    global.fetch = originalFetch;
  }
});
