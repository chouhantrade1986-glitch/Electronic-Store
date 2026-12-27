/* ==========================================================================
   ElectroMart - Phase 125 payment integrity & webhook resilience
   --------------------------------------------------------------------------
   Locks the Phase 125 contract:

     1. Exact INR currency / paise / order-total reconciliation in confirmPayment
        with explicit partial_paid and payment_mismatch rejection states plus
        duplicate capture idempotency.
     2. Razorpay gateway timeouts (AbortController), retry/backoff and
        provider-compatible idempotency keys.
     3. Refund/cancel idempotency intents recorded before gateway calls and
        concurrent route retries calling the gateway at most once.
     4. Retryable typed webhook state machine (`pending` / `processed` /
        `failed`) with safe replay, out-of-order handling and restart-safe
        retention shared with db.js pruning.
     5. External capture and email/SMS notification calls executed outside the
        DB write lock through an idempotent outbox.
     6. requireAdminTwoFactorSession on high-impact admin/payment refund and
        order-status routes plus timing-safe admin bootstrap secret comparison
        and hardened 2FA token flow.
     7. GST invoice reconciliation with coupon + loyalty + coins + exchange
        discounts without double subtraction.

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { once } = require("node:events");

const OWNER_ID = "p125-owner";
const OWNER_EMAIL = "owner.phase125@electromart.test";
const ADMIN_ID = "p125-admin";
const ADMIN_EMAIL = "admin.phase125@electromart.test";
const PRODUCT_ID = "p125-product";
const WEBHOOK_SECRET = "phase125-webhook-secret-2026-abcdefghijkl";
const BOOTSTRAP_SECRET = "phase125-bootstrap-secret-2026-abcdefghijkl";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase125-jwt-secret-2026-abcdefghijklmnop",
  PII_ENCRYPTION_KEY: "phase125-pii-key-2026-abcdefghijklmnop",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://shop.electromart.test",
  PUBLIC_API_BASE_URL: "https://api.electromart.test/api",
  CORS_ALLOWED_ORIGINS: "https://shop.electromart.test",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase125abcdef",
  RAZORPAY_KEY_SECRET: "phase125-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
  OTP_HASH_PEPPER: "phase125-otp-pepper-2026-abcdefghijkl",
  PHONE_VERIFICATION_MODE: "simulated",
  ORDER_NOTIFICATION_SMS_MODE: "simulated",
  ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated",
  ORDER_NOTIFICATION_EMAIL_MODE: "simulated",
  GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL: "",
  GOOGLE_DRIVE_PRIVATE_KEY: "",
  GOOGLE_DRIVE_PARENT_FOLDER_ID: "",
  GOOGLE_DRIVE_CATEGORY_FOLDER_MAP_JSON: "",
  ALLOW_PASSWORD_AUTH_FALLBACK: "false",
  ALLOW_SEEDED_DEMO_USERS: "false",
  ADMIN_BOOTSTRAP_SECRET: BOOTSTRAP_SECRET
};

const previousEnv = {};
Object.keys(ENV_OVERRIDES).forEach((key) => {
  previousEnv[key] = process.env[key];
  process.env[key] = ENV_OVERRIDES[key];
});

function createFixtureDb(overrides = {}) {
  return {
    users: [
      {
        id: OWNER_ID,
        name: "Phase 125 Owner",
        email: OWNER_EMAIL,
        mobile: "9876543210",
        role: "customer",
        sessionVersion: 1,
        phoneVerification: {
          verifiedAt: "2026-12-01T10:00:00.000Z",
          verifiedForMobile: "9876543210"
        },
        notificationPreferences: {
          emailEnabled: true,
          smsEnabled: true,
          whatsappEnabled: false,
          smsProvider: "twilio",
          whatsappProvider: "twilio",
          orderShipped: true,
          orderDelivered: true,
          orderCancelled: true
        },
        createdAt: "2026-01-01T00:00:00.000Z"
      },
      {
        id: ADMIN_ID,
        name: "Phase 125 Admin",
        email: ADMIN_EMAIL,
        mobile: "9876543211",
        role: "admin",
        sessionVersion: 1,
        createdAt: "2026-01-01T00:00:00.000Z"
      }
    ],
    products: [
      {
        id: PRODUCT_ID,
        name: "ElectroMart Phase 125 Phone",
        brand: "ElectroMart",
        category: "mobile",
        price: 500,
        stock: 50,
        gstRate: 0.18
      }
    ],
    orders: [],
    payments: [],
    coupons: [],
    inventoryReservations: [],
    orderNotifications: [],
    paymentWebhookEvents: [],
    paymentIdempotencyIntents: [],
    paymentOutbox: [],
    afterSalesCases: [],
    giftCards: [],
    giftCardRedemptions: [],
    corporateInvoices: [],
    authOtpChallenges: [],
    orderOtpChallenges: [],
    securityAuditLog: [],
    adminAuditTrail: [],
    trustScoreEvents: [],
    trustScoreProfiles: {},
    paymentSourceReservations: [],
    exchangeQuotes: [],
    coinsLedger: [],
    loyaltyLedger: [],
    walletLedger: [],
    transactions: [],
    ...overrides
  };
}

function buildOrder(overrides = {}) {
  return {
    id: "p125-order-1",
    userId: OWNER_ID,
    customerEmail: OWNER_EMAIL,
    customerName: "Phase 125 Owner",
    items: [{ productId: PRODUCT_ID, name: "ElectroMart Phase 125 Phone", price: 500, quantity: 1, lineTotal: 500 }],
    shippingAddress: "12 MG Road, New Delhi, Delhi 110001",
    paymentMethod: "upi",
    paymentStatus: "pending",
    status: "processing",
    subtotal: 500,
    discount: 0,
    shipping: 0,
    tax: 0,
    total: 500,
    paymentBreakdown: { giftCardAmount: 0, walletAmount: 0, amountDue: 500, settlementStatus: "none" },
    statusHistory: [{
      key: "ordered",
      status: "processing",
      label: "Order placed",
      createdAt: "2026-12-20T10:00:00.000Z",
      inferred: false
    }],
    createdAt: "2026-12-20T10:00:00.000Z",
    ...overrides
  };
}

function buildPayment(overrides = {}) {
  return {
    id: "p125-payment-1",
    orderId: "p125-order-1",
    userId: OWNER_ID,
    method: "upi",
    provider: "razorpay",
    status: "authorized",
    amount: 500,
    currency: "INR",
    attempt: 1,
    amountAuthorized: 500,
    amountCaptured: 0,
    amountRefunded: 0,
    gatewayReference: "order_p125_1",
    metadata: {
      gatewayOrderId: "order_p125_1",
      gatewayPaymentId: "pay_p125_1"
    },
    createdAt: "2026-12-20T10:00:00.000Z",
    updatedAt: "2026-12-20T10:00:00.000Z",
    timeline: [],
    ...overrides
  };
}

const dbModule = require("../src/lib/db");
const originalReadDb = dbModule.readDb;
const originalWriteDb = dbModule.writeDb;
const originalEnsureSeedData = dbModule.ensureSeedData;
let fixtureDb = createFixtureDb();
dbModule.readDb = () => structuredClone(fixtureDb);
dbModule.writeDb = (nextDb) => {
  fixtureDb = structuredClone(nextDb);
};
dbModule.ensureSeedData = () => {};

const { createApp } = require("../src/server");
const { signToken, verifyToken } = require("../src/lib/auth");
const { resetRateLimitStore } = require("../src/middleware/rateLimiter");
const {
  confirmPayment,
  cancelOrderPayments,
  refundPayment
} = require("../src/lib/paymentLifecycle");
const {
  callRazorpayApi,
  createRazorpayRefund,
  captureRazorpayPayment,
  mapRazorpayPaymentEntity,
  mapRazorpayRefundEntity
} = require("../src/lib/razorpayGateway");
const { buildGstInvoice } = require("../src/lib/gstInvoice");
const {
  prunePaymentWebhookEvents,
  WEBHOOK_EVENT_STATUSES
} = require("../src/lib/paymentWebhookState");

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
    adminTwoFactorVerifiedAt: "2026-12-26T10:00:00.000Z"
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

function jsonOptions(method, headers, payload) {
  return {
    method,
    headers: {
      "Content-Type": "application/json",
      ...headers
    },
    ...(payload !== undefined ? { body: JSON.stringify(payload) } : {})
  };
}

function signWebhookBody(rawBody) {
  return crypto.createHmac("sha256", WEBHOOK_SECRET).update(rawBody).digest("hex");
}

async function postWebhook(rawBody, headers = {}) {
  const response = await fetch(`${baseUrl}/api/payments/webhooks/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: rawBody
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

function buildPaymentWebhookBody({ event, eventName = "payment.captured", payment = null, refund = null, createdAt = 1766000000 }) {
  const payload = {};
  if (payment) payload.payment = { entity: payment };
  if (refund) payload.refund = { entity: refund };
  return JSON.stringify({
    event: eventName,
    id: event,
    created_at: createdAt,
    payload
  });
}

test.before(async () => {
  resetRateLimitStore();
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  dbModule.readDb = originalReadDb;
  dbModule.writeDb = originalWriteDb;
  dbModule.ensureSeedData = originalEnsureSeedData;
  Object.keys(ENV_OVERRIDES).forEach((key) => {
    if (previousEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = previousEnv[key];
    }
  });
});

test.beforeEach(() => {
  fixtureDb = createFixtureDb();
  resetRateLimitStore();
  process.env.PAYMENT_PROVIDER = "razorpay";
  process.env.RAZORPAY_KEY_ID = ENV_OVERRIDES.RAZORPAY_KEY_ID;
  process.env.RAZORPAY_KEY_SECRET = ENV_OVERRIDES.RAZORPAY_KEY_SECRET;
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.ADMIN_BOOTSTRAP_SECRET = BOOTSTRAP_SECRET;
  process.env.ORDER_NOTIFICATION_SMS_MODE = "simulated";
  process.env.ORDER_NOTIFICATION_WHATSAPP_MODE = "simulated";
  process.env.ORDER_NOTIFICATION_EMAIL_MODE = "simulated";
});

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* --------------------------------------------------------------------------
   1. confirmPayment exact reconciliation and duplicate capture handling
   -------------------------------------------------------------------------- */
test("phase125: confirmPayment enforces exact INR currency and order-total reconciliation", () => {
  const order = buildOrder();
  const payment = buildPayment({ status: "authorized", amountCaptured: 0 });
  const db = createFixtureDb({ orders: [order], payments: [payment] });

  // Underpayment: gateway captured only 300 of 500 -> partial_paid, never paid.
  const underpaid = confirmPayment(db, payment, order, {
    at: "2026-12-20T10:05:00.000Z",
    gatewayResult: { provider: "razorpay", status: "captured", amountCaptured: 300, currency: "INR" }
  });
  assert.equal(underpaid.ok, false);
  assert.equal(underpaid.status, 409);
  assert.equal(underpaid.code, "PAYMENT_MISMATCH");
  assert.equal(underpaid.reason, "partial_payment");
  assert.equal(payment.status, "partial_paid");
  assert.equal(payment.amountCaptured, 300);
  assert.equal(payment.failureCode, "payment_mismatch");
  assert.equal(order.paymentStatus, "partial_paid");
  assert.notEqual(order.paymentStatus, "paid");
  assert.equal(order.paymentFailure.code, "payment_mismatch");

  // Non-INR gateway currency is rejected even when the amount matches.
  const currencyOrder = buildOrder({ id: "p125-order-currency" });
  const currencyPayment = buildPayment({
    id: "p125-payment-currency",
    orderId: currencyOrder.id,
    status: "authorized",
    amountCaptured: 0
  });
  const currencyDb = createFixtureDb({ orders: [currencyOrder], payments: [currencyPayment] });
  const currencyMismatch = confirmPayment(currencyDb, currencyPayment, currencyOrder, {
    gatewayResult: { provider: "razorpay", status: "captured", amountCaptured: 500, currency: "USD" }
  });
  assert.equal(currencyMismatch.ok, false);
  assert.equal(currencyMismatch.status, 409);
  assert.equal(currencyMismatch.code, "PAYMENT_MISMATCH");
  assert.equal(currencyMismatch.reason, "currency_mismatch");
  assert.equal(currencyPayment.status, "payment_mismatch");
  assert.equal(currencyPayment.failureCode, "currency_mismatch");
  assert.equal(currencyOrder.paymentStatus, "payment_mismatch");

  // Payment currency itself must be INR too.
  const nonInrOrder = buildOrder({ id: "p125-order-non-inr" });
  const nonInrPayment = buildPayment({
    id: "p125-payment-non-inr",
    orderId: nonInrOrder.id,
    currency: "USD",
    status: "authorized"
  });
  const nonInrResult = confirmPayment(
    createFixtureDb({ orders: [nonInrOrder], payments: [nonInrPayment] }),
    nonInrPayment,
    nonInrOrder,
    { gatewayResult: { provider: "razorpay", status: "captured", amountCaptured: 500, currency: "USD" } }
  );
  assert.equal(nonInrResult.ok, false);
  assert.equal(nonInrResult.reason, "currency_mismatch");
  assert.equal(nonInrPayment.status, "payment_mismatch");

  // Stored payment amount disagrees with the authoritative order total.
  const totalOrder = buildOrder({ id: "p125-order-total", total: 600 });
  const totalPayment = buildPayment({
    id: "p125-payment-total",
    orderId: totalOrder.id,
    amount: 500,
    amountAuthorized: 500,
    status: "authorized"
  });
  const totalResult = confirmPayment(
    createFixtureDb({ orders: [totalOrder], payments: [totalPayment] }),
    totalPayment,
    totalOrder,
    { gatewayResult: { provider: "razorpay", status: "captured", amountCaptured: 500, currency: "INR" } }
  );
  assert.equal(totalResult.ok, false);
  assert.equal(totalResult.status, 409);
  assert.equal(totalResult.code, "PAYMENT_MISMATCH");
  assert.equal(totalResult.reason, "order_total_mismatch");
  assert.equal(totalPayment.status, "payment_mismatch");
  assert.equal(totalOrder.paymentStatus, "payment_mismatch");
});

test("phase125: overpayment clamps to the order total and duplicate captures are idempotent", () => {
  const order = buildOrder({ id: "p125-order-cap" });
  const payment = buildPayment({
    id: "p125-payment-cap",
    orderId: order.id,
    status: "authorized",
    amount: 500,
    amountAuthorized: 500,
    amountCaptured: 0
  });
  const db = createFixtureDb({ orders: [order], payments: [payment] });
  const first = confirmPayment(db, payment, order, {
    at: "2026-12-20T10:05:00.000Z",
    gatewayResult: { provider: "razorpay", status: "captured", amountCaptured: 9999, currency: "INR" }
  });
  assert.equal(first.ok, true);
  assert.equal(first.alreadyProcessed, false);
  assert.equal(payment.status, "captured");
  assert.equal(payment.amountCaptured, 500);
  assert.equal(order.paymentStatus, "paid");
  assert.equal(payment.metadata.overpaymentDetected.reportedCaptured, 9999);

  const timelineLength = payment.timeline.length;
  const duplicate = confirmPayment(db, payment, order, {
    at: "2026-12-20T10:06:00.000Z",
    gatewayResult: { provider: "razorpay", status: "captured", amountCaptured: 500, currency: "INR" }
  });
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.alreadyProcessed, true);
  assert.equal(payment.amountCaptured, 500);
  assert.equal(payment.timeline.length, timelineLength);
  assert.equal(order.paymentStatus, "paid");
});

/* --------------------------------------------------------------------------
   2. Razorpay gateway timeout, retry/backoff and idempotency keys
   -------------------------------------------------------------------------- */
test("phase125: Razorpay gateway supports AbortController timeouts, retry/backoff and idempotency keys", async (t) => {
  const originalFetch = global.fetch;
  const originalTimeout = process.env.RAZORPAY_TIMEOUT_MS;
  const originalRetries = process.env.RAZORPAY_MAX_RETRIES;
  const originalBackoff = process.env.RAZORPAY_RETRY_BASE_MS;
  t.after(() => {
    global.fetch = originalFetch;
    if (originalTimeout === undefined) delete process.env.RAZORPAY_TIMEOUT_MS; else process.env.RAZORPAY_TIMEOUT_MS = originalTimeout;
    if (originalRetries === undefined) delete process.env.RAZORPAY_MAX_RETRIES; else process.env.RAZORPAY_MAX_RETRIES = originalRetries;
    if (originalBackoff === undefined) delete process.env.RAZORPAY_RETRY_BASE_MS; else process.env.RAZORPAY_RETRY_BASE_MS = originalBackoff;
    process.env.PAYMENT_PROVIDER = "razorpay";
    process.env.RAZORPAY_KEY_ID = ENV_OVERRIDES.RAZORPAY_KEY_ID;
    process.env.RAZORPAY_KEY_SECRET = ENV_OVERRIDES.RAZORPAY_KEY_SECRET;
  });

  process.env.RAZORPAY_TIMEOUT_MS = "40";
  process.env.RAZORPAY_MAX_RETRIES = "0";
  process.env.RAZORPAY_RETRY_BASE_MS = "5";
  let sawSignal = false;
  global.fetch = async (url, options = {}) => {
    assert.ok(options.signal, "gateway fetch must receive an AbortSignal");
    sawSignal = true;
    return await new Promise((resolve, reject) => {
      options.signal.addEventListener("abort", () => {
        const error = new Error("aborted");
        error.name = "AbortError";
        reject(error);
      }, { once: true });
    });
  };
  await assert.rejects(
    () => callRazorpayApi("/payments/pay_timeout"),
    (error) => {
      assert.equal(error.code, "RAZORPAY_TIMEOUT");
      assert.equal(error.retryable, true);
      return true;
    }
  );
  assert.equal(sawSignal, true);

  // First call fails with a retryable 503, second succeeds.
  process.env.RAZORPAY_TIMEOUT_MS = "500";
  process.env.RAZORPAY_MAX_RETRIES = "2";
  process.env.RAZORPAY_RETRY_BASE_MS = "5";
  const calls = [];
  global.fetch = async (url, options = {}) => {
    calls.push({ url: String(url), options });
    if (calls.length === 1) {
      return new Response(JSON.stringify({ error: { description: "temporary gateway outage" } }), {
        status: 503,
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response(JSON.stringify({
      id: "rfnd_p125_retry",
      entity: "refund",
      payment_id: "pay_retry",
      amount: 50000,
      status: "processed"
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };
  const refund = await createRazorpayRefund("pay_retry", {
    amount: 500,
    idempotencyKey: "refund:pay_retry:500",
    notes: { internalOrderId: "order-retry" }
  });
  assert.equal(refund.id, "rfnd_p125_retry");
  assert.equal(calls.length, 2);
  const idempotencyKey = calls[0].options.headers["X-Razorpay-Idempotency-Key"];
  assert.equal(idempotencyKey, "refund:pay_retry:500");
  assert.equal(calls[1].options.headers["X-Razorpay-Idempotency-Key"], idempotencyKey);
  assert.equal(JSON.parse(calls[0].options.body).amount, 50000);
  assert.ok(calls[0].options.signal instanceof AbortSignal);

  // Capture call also carries a deterministic provider-compatible key.
  global.fetch = async (url, options = {}) => {
    assert.equal(options.headers["X-Razorpay-Idempotency-Key"], "capture:pay_cap:50000");
    return new Response(JSON.stringify({
      id: "pay_cap",
      entity: "payment",
      order_id: "order_cap",
      amount: 50000,
      currency: "INR",
      status: "captured"
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };
  const captured = await captureRazorpayPayment("pay_cap", 500, "INR");
  assert.equal(captured.status, "captured");

  const mapped = mapRazorpayPaymentEntity(captured);
  assert.equal(mapped.amount, 500);
  assert.equal(mapped.amountCaptured, 500);
  assert.equal(mapped.currency, "INR");
});

/* --------------------------------------------------------------------------
   3. Concurrent refund/cancel idempotency and admin refund 2FA
   -------------------------------------------------------------------------- */
test("phase125: concurrent refund retries call the Razorpay gateway once and record an idempotent intent", async (t) => {
  const order = buildOrder({ id: "p125-order-refund", paymentStatus: "paid", status: "cancelled" });
  const payment = buildPayment({
    id: "p125-payment-refund",
    orderId: order.id,
    status: "captured",
    amountCaptured: 500,
    amountAuthorized: 500,
    capturedAt: "2026-12-20T10:05:00.000Z"
  });
  fixtureDb = createFixtureDb({ orders: [order], payments: [payment] });

  const originalFetch = global.fetch;
  const gatewayCalls = [];
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith("https://api.razorpay.com/")) {
      gatewayCalls.push({ url: target, options });
      await delay(40);
      return new Response(JSON.stringify({
        id: "rfnd_p125_concurrent",
        entity: "refund",
        payment_id: "pay_p125_1",
        amount: 50000,
        status: "processed"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };

  const headers = jsonOptions("POST", authHeaders(OWNER_ID), { idempotencyKey: "refund-p125-concurrent" }).headers;
  const body = JSON.stringify({ idempotencyKey: "refund-p125-concurrent" });
  const request = () => fetch(`${baseUrl}/api/payments/${payment.id}/refund`, {
    method: "POST",
    headers,
    body
  }).then(async (response) => ({ status: response.status, body: await response.json() }));

  const [first, second] = await Promise.all([request(), request()]);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal(gatewayCalls.length, 1, "concurrent retries must not issue duplicate gateway refunds");
  assert.equal(gatewayCalls[0].options.headers["X-Razorpay-Idempotency-Key"], "refund-p125-concurrent");
  assert.equal(JSON.parse(gatewayCalls[0].options.body).amount, 50000);

  const storedPayment = fixtureDb.payments.find((item) => item.id === payment.id);
  assert.equal(storedPayment.status, "refunded");
  assert.equal(storedPayment.amountRefunded, 500);
  assert.equal(fixtureDb.orders.find((item) => item.id === order.id).paymentStatus, "refunded");
  const intents = fixtureDb.paymentIdempotencyIntents.filter((item) => item.key === "refund-p125-concurrent");
  assert.equal(intents.length, 1);
  assert.equal(intents[0].status, "completed");
  assert.equal(intents[0].gatewayRefundId, "rfnd_p125_concurrent");
});

test("phase125: concurrent cancel retries record an intent, refund once and enforce admin 2FA", async (t) => {
  const order = buildOrder({ id: "p125-order-cancel", paymentStatus: "paid", status: "processing" });
  const payment = buildPayment({
    id: "p125-payment-cancel",
    orderId: order.id,
    status: "captured",
    amountCaptured: 500,
    amountAuthorized: 500,
    capturedAt: "2026-12-20T10:05:00.000Z"
  });
  fixtureDb = createFixtureDb({ orders: [order], payments: [payment] });

  const originalFetch = global.fetch;
  let gatewayCalls = 0;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith("https://api.razorpay.com/")) {
      gatewayCalls += 1;
      await delay(40);
      return new Response(JSON.stringify({
        id: "rfnd_p125_cancel",
        entity: "refund",
        payment_id: "pay_p125_1",
        amount: 50000,
        status: "processed"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };

  // Admin role without MFA is blocked before any gateway or state mutation.
  const adminNoMfa = await fetchJson(`/api/payments/${payment.id}/cancel`, jsonOptions("POST", authHeaders(ADMIN_ID), {}));
  assert.equal(adminNoMfa.response.status, 403);
  assert.equal(adminNoMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");
  assert.equal(gatewayCalls, 0);

  const headers = jsonOptions("POST", authHeaders(OWNER_ID), { idempotencyKey: "cancel-p125-concurrent" }).headers;
  const body = JSON.stringify({ idempotencyKey: "cancel-p125-concurrent" });
  const request = () => fetch(`${baseUrl}/api/payments/${payment.id}/cancel`, {
    method: "POST",
    headers,
    body
  }).then(async (response) => ({ status: response.status, body: await response.json() }));

  const [first, second] = await Promise.all([request(), request()]);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal(gatewayCalls, 1);
  assert.equal(fixtureDb.orders.find((item) => item.id === order.id).status, "cancelled");
  const storedPayment = fixtureDb.payments.find((item) => item.id === payment.id);
  assert.equal(storedPayment.status, "refunded");
  assert.equal(storedPayment.amountRefunded, 500);
  const intents = fixtureDb.paymentIdempotencyIntents.filter((item) => item.key === "cancel-p125-concurrent");
  assert.equal(intents.length, 1);
  assert.equal(intents[0].status, "completed");
  assert.ok(fixtureDb.orderNotifications.some((item) => item.orderId === order.id && item.eventKey === "cancelled"));
  const outbox = fixtureDb.paymentOutbox.find((item) => item.orderId === order.id && item.eventKey === "cancelled");
  assert.ok(outbox);
  assert.equal(outbox.status, "completed");
});

/* --------------------------------------------------------------------------
   4. Retryable typed webhook state machine, out-of-order and lock isolation
   -------------------------------------------------------------------------- */
test("phase125: webhook failed state is retryable, processes outside DB lock and rejects only terminal replays", async (t) => {
  const order = buildOrder({ id: "p125-order-webhook" });
  const payment = buildPayment({
    id: "p125-payment-webhook",
    orderId: order.id,
    status: "requires_confirmation",
    provider: "razorpay",
    metadata: { gatewayOrderId: "order_p125_wh", gatewayPaymentId: "" }
  });
  fixtureDb = createFixtureDb({ orders: [order], payments: [payment] });

  const originalFetch = global.fetch;
  const originalRetries = process.env.RAZORPAY_MAX_RETRIES;
  const originalBackoff = process.env.RAZORPAY_RETRY_BASE_MS;
  t.after(() => {
    global.fetch = originalFetch;
    if (originalRetries === undefined) delete process.env.RAZORPAY_MAX_RETRIES; else process.env.RAZORPAY_MAX_RETRIES = originalRetries;
    if (originalBackoff === undefined) delete process.env.RAZORPAY_RETRY_BASE_MS; else process.env.RAZORPAY_RETRY_BASE_MS = originalBackoff;
  });
  process.env.RAZORPAY_MAX_RETRIES = "0";
  process.env.RAZORPAY_RETRY_BASE_MS = "1";

  const rawBody = buildPaymentWebhookBody({
    event: "evt_p125_authorized",
    eventName: "payment.authorized",
    payment: {
      id: "pay_p125_wh",
      order_id: "order_p125_wh",
      amount: 50000,
      currency: "INR",
      status: "authorized",
      method: "upi",
      notes: { internalPaymentId: payment.id, internalOrderId: order.id }
    }
  });
  const signature = signWebhookBody(rawBody);
  const eventHeaders = {
    "x-razorpay-signature": signature,
    "x-razorpay-event-id": "evt_p125_authorized"
  };

  // First delivery: gateway capture fails -> typed failed state, retryable.
  global.fetch = async (url, options) => {
    if (String(url).startsWith("https://api.razorpay.com/")) {
      return new Response(JSON.stringify({ error: { description: "gateway temporarily unavailable" } }), {
        status: 503,
        headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };
  const failed = await postWebhook(rawBody, eventHeaders);
  assert.equal(failed.response.status, 502);
  assert.equal(failed.body.retryable, true);
  let tracked = fixtureDb.paymentWebhookEvents.find((entry) => entry.id === "evt_p125_authorized");
  assert.equal(tracked.status, "failed");
  assert.equal(tracked.failureType, "gateway_error");
  assert.equal(tracked.retryable, true);
  assert.equal(fixtureDb.payments.find((item) => item.id === payment.id).status, "requires_confirmation");

  // Non-terminal failed events older than 90 days must survive retention.
  const pruned = prunePaymentWebhookEvents([
    { ...tracked, createdAt: "2025-01-01T00:00:00.000Z" },
    { id: "old-processed", status: "processed", createdAt: "2025-01-01T00:00:00.000Z" }
  ], { now: new Date("2026-12-27T00:00:00.000Z") });
  assert.ok(pruned.some((entry) => entry.id === "evt_p125_authorized"));
  assert.equal(pruned.some((entry) => entry.id === "old-processed"), false);
  assert.equal(WEBHOOK_EVENT_STATUSES.includes("pending"), true);
  assert.equal(WEBHOOK_EVENT_STATUSES.includes("failed"), true);
  assert.equal(WEBHOOK_EVENT_STATUSES.includes("processed"), true);

  // Retry: capture call releases lock before awaiting gateway fetch.
  let releaseCapture;
  let captureStarted;
  const captureStartedPromise = new Promise((resolve) => { captureStarted = resolve; });
  global.fetch = async (url, options) => {
    if (String(url).startsWith("https://api.razorpay.com/")) {
      captureStarted();
      await new Promise((resolve) => { releaseCapture = resolve; });
      return new Response(JSON.stringify({
        id: "pay_p125_wh",
        entity: "payment",
        order_id: "order_p125_wh",
        amount: 50000,
        currency: "INR",
        status: "captured",
        method: "upi"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };
  const retryPromise = postWebhook(rawBody, eventHeaders);
  try {
    await captureStartedPromise;
    let lockAcquired = false;
    const lockPromise = dbModule.withWriteLock(async () => { lockAcquired = true; });
    await Promise.race([
      lockPromise,
      delay(120).then(() => { throw new Error("DB write lock was held during the external capture call"); })
    ]);
    assert.equal(lockAcquired, true);
  } finally {
    if (releaseCapture) releaseCapture();
  }
  const retried = await retryPromise;
  assert.equal(retried.response.status, 200, JSON.stringify(retried.body));
  assert.equal(fixtureDb.payments.find((item) => item.id === payment.id).status, "captured");
  assert.equal(fixtureDb.payments.find((item) => item.id === payment.id).amountCaptured, 500);
  assert.equal(fixtureDb.orders.find((item) => item.id === order.id).paymentStatus, "paid");
  tracked = fixtureDb.paymentWebhookEvents.find((entry) => entry.id === "evt_p125_authorized");
  assert.equal(tracked.status, "processed");
  assert.equal(tracked.attemptCount, 2);

  // Once terminal, exact duplicate and rotated-id payload replays get 409.
  const duplicate = await postWebhook(rawBody, eventHeaders);
  assert.equal(duplicate.response.status, 409);
  assert.equal(duplicate.body.code, "WEBHOOK_REPLAY_DETECTED");
  const rotated = await postWebhook(rawBody, {
    "x-razorpay-signature": signature,
    "x-razorpay-event-id": "evt_p125_authorized_rotated"
  });
  assert.equal(rotated.response.status, 409);
  assert.equal(rotated.body.code, "WEBHOOK_REPLAY_DETECTED");
  tracked = fixtureDb.paymentWebhookEvents.find((entry) => entry.id === "evt_p125_authorized");
  assert.ok(Number(tracked.duplicateCount) >= 1);
  assert.equal(tracked.status, "processed");
});

test("phase125: out-of-order refund webhook is deferred until capture then safely replayed", async (t) => {
  const order = buildOrder({ id: "p125-order-ooo" });
  const payment = buildPayment({
    id: "p125-payment-ooo",
    orderId: order.id,
    status: "authorized",
    amountCaptured: 0,
    metadata: { gatewayOrderId: "order_p125_ooo", gatewayPaymentId: "pay_p125_ooo" }
  });
  fixtureDb = createFixtureDb({ orders: [order], payments: [payment] });
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });

  const refundBody = buildPaymentWebhookBody({
    event: "evt_p125_refund_ooo",
    eventName: "refund.processed",
    refund: {
      id: "rfnd_p125_ooo",
      payment_id: "pay_p125_ooo",
      amount: 50000,
      status: "processed"
    }
  });
  const refundHeaders = {
    "x-razorpay-signature": signWebhookBody(refundBody),
    "x-razorpay-event-id": "evt_p125_refund_ooo"
  };
  const deferred = await postWebhook(refundBody, refundHeaders);
  assert.equal(deferred.response.status, 503);
  assert.equal(deferred.body.retryable, true);
  let tracked = fixtureDb.paymentWebhookEvents.find((entry) => entry.id === "evt_p125_refund_ooo");
  assert.equal(tracked.status, "failed");
  assert.equal(tracked.failureType, "payment_not_captured");
  assert.equal(fixtureDb.payments.find((item) => item.id === payment.id).status, "authorized");

  // Capture event arrives and completes the payment.
  const captureBody = buildPaymentWebhookBody({
    event: "evt_p125_capture_ooo",
    eventName: "payment.captured",
    payment: {
      id: "pay_p125_ooo",
      order_id: "order_p125_ooo",
      amount: 50000,
      currency: "INR",
      status: "captured",
      method: "upi"
    },
    createdAt: 1766000100
  });
  const captured = await postWebhook(captureBody, {
    "x-razorpay-signature": signWebhookBody(captureBody),
    "x-razorpay-event-id": "evt_p125_capture_ooo"
  });
  assert.equal(captured.response.status, 200, JSON.stringify(captured.body));
  assert.equal(fixtureDb.payments.find((item) => item.id === payment.id).status, "captured");

  // Replaying the previously failed refund event is accepted and completes.
  const replayed = await postWebhook(refundBody, refundHeaders);
  assert.equal(replayed.response.status, 200, JSON.stringify(replayed.body));
  assert.equal(fixtureDb.payments.find((item) => item.id === payment.id).status, "refunded");
  assert.equal(fixtureDb.orders.find((item) => item.id === order.id).paymentStatus, "refunded");
  tracked = fixtureDb.paymentWebhookEvents.find((entry) => entry.id === "evt_p125_refund_ooo");
  assert.equal(tracked.status, "processed");
  assert.equal(tracked.attemptCount, 2);
});

test("phase125: confirmation notification is delivered through the outbox outside the DB write lock", async (t) => {
  const order = buildOrder({ id: "p125-order-notify", total: 250, subtotal: 250, paymentBreakdown: { amountDue: 250, giftCardAmount: 0, walletAmount: 0, settlementStatus: "none" } });
  order.items = [{ productId: PRODUCT_ID, name: "ElectroMart Phase 125 Phone", price: 250, quantity: 1, lineTotal: 250 }];
  const payment = buildPayment({
    id: "p125-payment-notify",
    orderId: order.id,
    provider: "simulated",
    method: "upi",
    status: "requires_confirmation",
    amount: 250,
    amountAuthorized: 0,
    metadata: {}
  });
  fixtureDb = createFixtureDb({ orders: [order], payments: [payment] });

  process.env.TWILIO_ACCOUNT_SID = "ACp125000000000000000000000000000";
  process.env.TWILIO_AUTH_TOKEN = "p125-twilio-auth-token";
  process.env.TWILIO_SMS_FROM = "+15550001111";
  process.env.ORDER_NOTIFICATION_SMS_MODE = "twilio";
  process.env.ORDER_NOTIFICATION_WHATSAPP_MODE = "disabled";
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
    delete process.env.TWILIO_ACCOUNT_SID;
    delete process.env.TWILIO_AUTH_TOKEN;
    delete process.env.TWILIO_SMS_FROM;
    process.env.ORDER_NOTIFICATION_SMS_MODE = "simulated";
    process.env.ORDER_NOTIFICATION_WHATSAPP_MODE = "simulated";
  });

  let releaseSms;
  let smsStarted;
  const smsStartedPromise = new Promise((resolve) => { smsStarted = resolve; });
  global.fetch = async (url, options) => {
    if (String(url).startsWith("https://api.twilio.com/")) {
      smsStarted();
      await new Promise((resolve) => { releaseSms = resolve; });
      return new Response(JSON.stringify({ sid: "SMp125outbox", status: "queued" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };

  const confirmPromise = fetch(`${baseUrl}/api/payments/${payment.id}/confirm`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${tokenFor(OWNER_ID)}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ details: {} })
  }).then(async (response) => ({ status: response.status, body: await response.json() }));
  try {
    await smsStartedPromise;
    let lockAcquired = false;
    await Promise.race([
      dbModule.withWriteLock(async () => { lockAcquired = true; }),
      delay(120).then(() => { throw new Error("DB write lock was held during the external SMS notification call"); })
    ]);
    assert.equal(lockAcquired, true);
  } finally {
    if (releaseSms) releaseSms();
  }
  const confirmed = await confirmPromise;
  assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
  assert.equal(fixtureDb.payments.find((item) => item.id === payment.id).status, "captured");
  assert.ok(fixtureDb.orderNotifications.some((item) => item.orderId === order.id && item.channel === "sms" && item.status === "sent"));
  const outbox = fixtureDb.paymentOutbox.find((item) => item.orderId === order.id && item.eventKey === "ordered");
  assert.ok(outbox);
  assert.equal(outbox.status, "completed");
  assert.ok(Number(outbox.attempts) >= 1);
});

/* --------------------------------------------------------------------------
   5. Admin 2FA matrix, bootstrap timing-safe compare and token hardening
   -------------------------------------------------------------------------- */
test("phase125: high-impact admin routes require a 2FA-verified admin session", async () => {
  const order = buildOrder({ id: "p125-order-admin" });
  const payment = buildPayment({ id: "p125-payment-admin", orderId: order.id, status: "captured", amountCaptured: 500 });
  fixtureDb = createFixtureDb({
    orders: [order],
    payments: [payment],
    afterSalesCases: [],
    backInStockRequests: [{ id: "p125-bis", userId: OWNER_ID, productId: PRODUCT_ID, status: "active" }]
  });

  const noMfaHeaders = authHeaders(ADMIN_ID);
  const matrix = [
    ["PATCH", `/api/admin/orders/${order.id}/status`, { status: "packed" }],
    ["PATCH", `/api/admin/orders/${order.id}/shipment`, { status: "packed", courierName: "ElectroMart Logistics", trackingNumber: "EM-P125-1" }],
    ["PATCH", "/api/admin/users/p125-owner/role", { role: "customer" }],
    ["PATCH", "/api/admin/inventory-settings", { defaultLowStockThreshold: 3 }],
    ["POST", "/api/admin/order-notifications/p125-notif/resend", {}],
    ["POST", `/api/admin/back-in-stock/notify/${PRODUCT_ID}`, {}],
    ["PATCH", "/api/admin/back-in-stock/requests/p125-bis/status", { status: "notified" }],
    ["POST", "/api/admin/media/upload-drive", {}],
    ["PATCH", "/api/admin/phone-verification-automation/settings", { channels: ["sms"] }],
    ["POST", "/api/admin/phone-verification-automation/run", {}]
  ];
  for (const [method, route, payload] of matrix) {
    const noMfa = await fetchJson(route, jsonOptions(method, noMfaHeaders, payload));
    assert.equal(noMfa.response.status, 403, `${method} ${route} must block plain admin tokens`);
    assert.equal(noMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED", `${method} ${route} must mention 2FA`);

    const noAuth = await fetchJson(route, jsonOptions(method, {}, payload));
    assert.equal(noAuth.response.status, 401, `${method} ${route} must require auth`);

    const customer = await fetchJson(route, jsonOptions(method, authHeaders(OWNER_ID), payload));
    assert.equal(customer.response.status, 403, `${method} ${route} must reject customers`);
  }

  // MFA-verified admin gets past the step-up gate (validation / not-found responses are fine).
  const allowed = await fetchJson(`/api/admin/orders/${order.id}/status`, jsonOptions("PATCH", adminMfaHeaders(), { status: "packed" }));
  assert.notEqual(allowed.response.status, 403, JSON.stringify(allowed.body));
  assert.equal(allowed.response.status, 200, JSON.stringify(allowed.body));

  for (const [method, route, payload] of matrix) {
    const response = await fetchJson(route, jsonOptions(method, adminMfaHeaders(), payload));
    assert.notEqual(response.response.status, 403, `${method} ${route} should accept an MFA-verified admin`);
  }

  // Admin refund/cancel on the payments API requires MFA as well.
  const refundNoMfa = await fetchJson(`/api/payments/${payment.id}/refund`, jsonOptions("POST", noMfaHeaders, {}));
  assert.equal(refundNoMfa.response.status, 403);
  assert.equal(refundNoMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");
});

test("phase125: admin bootstrap uses timing-safe secret comparison and never mints an MFA-verified token", async () => {
  fixtureDb = createFixtureDb({ users: [] });
  const wrong = await fetchJson("/api/auth/admin/bootstrap", jsonOptions("POST", {}, {
    name: "Bootstrap Admin",
    email: "bootstrap.phase125@electromart.test",
    mobile: "9876500125",
    address: "12 MG Road, New Delhi, Delhi 110001",
    password: "StrongPass#125",
    bootstrapSecret: "wrong-bootstrap-secret"
  }));
  assert.equal(wrong.response.status, 403);
  assert.match(wrong.body.message, /Invalid admin bootstrap secret/i);

  const wrongLength = await fetchJson("/api/auth/admin/bootstrap", jsonOptions("POST", {}, {
    name: "Bootstrap Admin",
    email: "bootstrap.phase125@electromart.test",
    mobile: "9876500125",
    address: "12 MG Road, New Delhi, Delhi 110001",
    password: "StrongPass#125",
    bootstrapSecret: "short"
  }));
  assert.equal(wrongLength.response.status, 403);
  assert.equal(fixtureDb.users.length, 0);

  const ok = await fetchJson("/api/auth/admin/bootstrap", jsonOptions("POST", {}, {
    name: "Bootstrap Admin",
    email: "bootstrap.phase125@electromart.test",
    mobile: "9876500125",
    address: "12 MG Road, New Delhi, Delhi 110001",
    password: "StrongPass#125",
    bootstrapSecret: BOOTSTRAP_SECRET
  }));
  assert.equal(ok.response.status, 201, JSON.stringify(ok.body));
  assert.ok(ok.body.token);
  const payload = verifyToken(ok.body.token);
  assert.equal(payload.role, "admin");
  assert.notEqual(payload.adminMfa, true, "bootstrap token must not bypass the 2FA step-up gate");

  const adminRoute = await fetchJson("/api/admin/dashboard", {
    headers: { Authorization: `Bearer ${ok.body.token}` }
  });
  assert.equal(adminRoute.response.status, 403);
  assert.equal(adminRoute.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  // Even if a caller passes adminTwoFactorVerified, non-admin tokens cannot claim adminMfa.
  const customerToken = signToken({ id: OWNER_ID, role: "customer", email: OWNER_EMAIL, sessionVersion: 1 }, {
    adminTwoFactorVerified: true
  });
  const customerPayload = verifyToken(customerToken);
  assert.notEqual(customerPayload.adminMfa, true);

  const authSource = fs.readFileSync(path.join(__dirname, "..", "src", "routes", "authRoutes.js"), "utf8");
  assert.match(authSource, /timingSafeEqual/);
  assert.equal(/providedSecret\s*!==\s*bootstrapSecret/.test(authSource), false);
});

/* --------------------------------------------------------------------------
   6. GST invoice discount reconciliation and webhook retention helper
   -------------------------------------------------------------------------- */
test("phase125: GST invoice reconciles coupon, loyalty, coins and exchange discounts", () => {
  const order = buildOrder({
    id: "p125-order-invoice",
    items: [
      { productId: PRODUCT_ID, name: "ElectroMart Phase 125 Phone", price: 100000, quantity: 1, lineTotal: 100000, gstRate: 0.18 }
    ],
    subtotal: 100000,
    discount: 10000,
    loyaltyDiscount: 5000,
    coinsDiscount: 2000,
    exchangeDiscount: 3000,
    shipping: 0,
    tax: 16200,
    total: 96200
  });
  const invoice = buildGstInvoice(order, { products: fixtureDb.products });
  assert.equal(invoice.currency, "INR");
  assert.equal(invoice.discount, 20000);
  assert.equal(invoice.couponDiscount, 10000);
  assert.equal(invoice.loyaltyDiscount, 5000);
  assert.equal(invoice.coinsDiscount, 2000);
  assert.equal(invoice.exchangeDiscount, 3000);
  assert.equal(invoice.totalDiscount, 20000);
  assert.equal(invoice.taxableValue, 80000);
  assert.equal(invoice.items.reduce((sum, line) => sum + line.taxableValue, 0), 80000);
  assert.equal(invoice.items.reduce((sum, line) => sum + line.discount, 0), 20000);
  assert.equal(invoice.taxTotal, 16200);
  assert.equal(invoice.grandTotal, 96200);
  assert.equal(invoice.total, 96200);

  // Without a declared total, taxable + shipping + tax reconciles cleanly.
  const fallbackOrder = { ...order, id: "p125-order-invoice-fallback", total: 0 };
  const fallbackInvoice = buildGstInvoice(fallbackOrder, { products: fixtureDb.products });
  assert.equal(fallbackInvoice.taxableValue, 80000);
  assert.equal(fallbackInvoice.grandTotal, 96200);
});

test("phase125: webhook retention keeps non-terminal events and caps terminal history", () => {
  const now = new Date("2026-12-27T00:00:00.000Z");
  const events = [
    { id: "failed-old", status: "failed", createdAt: "2025-01-01T00:00:00.000Z" },
    { id: "pending-old", status: "pending", createdAt: "2025-01-01T00:00:00.000Z" },
    { id: "processed-old", status: "processed", createdAt: "2025-01-01T00:00:00.000Z" },
    ...Array.from({ length: 205 }, (_, index) => ({
      id: `processed-${index}`,
      status: "processed",
      createdAt: new Date(now.getTime() - index * 60000).toISOString()
    }))
  ];
  const pruned = prunePaymentWebhookEvents(events, { now, maxTerminal: 200 });
  assert.ok(pruned.some((entry) => entry.id === "failed-old"));
  assert.ok(pruned.some((entry) => entry.id === "pending-old"));
  assert.equal(pruned.some((entry) => entry.id === "processed-old"), false);
  const terminal = pruned.filter((entry) => entry.status === "processed");
  assert.equal(terminal.length, 200);
  assert.equal(terminal.some((entry) => entry.id === "processed-0"), true);

  const dbSource = fs.readFileSync(path.join(__dirname, "..", "src", "lib", "db.js"), "utf8");
  assert.match(dbSource, /prunePaymentWebhookEvents/);
});
