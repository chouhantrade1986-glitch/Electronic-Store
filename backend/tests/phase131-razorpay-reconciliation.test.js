/* ==========================================================================
   ElectroMart - Phase 131 Razorpay sandbox E2E, disputes & daily reconciliation
   --------------------------------------------------------------------------
   Locks the Phase 131 contract:

     1. Staging rzp_test_ sandbox lifecycle: order -> payment intent ->
        signature verification -> payment.captured webhook -> paid order ->
        invoice readiness, plus failed payment and gateway timeout/retry.
     2. Production hard-fail for rzp_test_ credentials in runtime policy and
        preflight checks (staging still allows rzp_test_).
     3. Typed webhook handling for payment.dispute.created/updated/closed,
        refund.failed and record-only settlement.processed with an admin-2FA
        review queue, resolution/acknowledgement endpoints and audit trail.
     4. Full and partial refunds (gateway route and webhooks), cumulative
        amountRefunded, duplicate replay and out-of-order webhook deferral.
     5. Lean daily order-vs-captured-payment-vs-refund reconciliation JSON and
        CSV export with mismatch detection and audit alerting.
     6. Canary rollout controls: kill switch, feature flag, allowlist,
        percentage and per-order/daily INR caps.
     7. Redacted Razorpay sandbox E2E smoke harness that never leaks secrets.
     8. Roadmap, manifest and operational kill-switch/rollback runbooks.

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { once } = require("node:events");

const OWNER_ID = "p131-owner";
const OWNER_EMAIL = "owner.phase131@electromart.test";
const ADMIN_ID = "p131-admin";
const ADMIN_EMAIL = "admin.phase131@electromart.test";
const PRODUCT_ID = "p131-product";
const WEBHOOK_SECRET = "phase131-webhook-secret-2026-abcdefghijkl";
const KEY_ID = "rzp_test_phase131abcdef";
const KEY_SECRET = "phase131-razorpay-key-secret-2026";
const BOOTSTRAP_SECRET = "phase131-bootstrap-secret-2026-abcdefghijkl";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "staging",
  JWT_SECRET: "phase131-jwt-secret-2026-abcdefghijklmnop",
  PII_ENCRYPTION_KEY: "phase131-pii-key-2026-abcdefghijklmnop",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://staging.electromart.test",
  PUBLIC_API_BASE_URL: "https://api.staging.electromart.test/api",
  CORS_ALLOWED_ORIGINS: "https://staging.electromart.test",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: KEY_ID,
  RAZORPAY_KEY_SECRET: KEY_SECRET,
  RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
  OTP_HASH_PEPPER: "phase131-otp-pepper-2026-abcdefghijkl",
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

const CANARY_ENV_KEYS = [
  "PAYMENT_CANARY_ENABLED",
  "PAYMENT_CANARY_KILL_SWITCH",
  "PAYMENT_CANARY_ALLOWLIST",
  "PAYMENT_CANARY_PERCENT",
  "PAYMENT_CANARY_MAX_ORDER_INR",
  "PAYMENT_CANARY_DAILY_CAP_INR"
];

const previousEnv = {};
Object.keys(ENV_OVERRIDES).forEach((key) => {
  previousEnv[key] = process.env[key];
  process.env[key] = ENV_OVERRIDES[key];
});
CANARY_ENV_KEYS.forEach((key) => {
  previousEnv[key] = process.env[key];
  delete process.env[key];
});

function createFixtureDb(overrides = {}) {
  return {
    users: [
      {
        id: OWNER_ID,
        name: "Phase 131 Owner",
        email: OWNER_EMAIL,
        mobile: "9876543210",
        role: "customer",
        sessionVersion: 1,
        walletBalance: 0,
        phoneVerification: {
          verifiedAt: "2026-12-01T10:00:00.000Z",
          verifiedForMobile: "9876543210"
        },
        notificationPreferences: {
          emailEnabled: true,
          smsEnabled: false,
          whatsappEnabled: false,
          orderShipped: true,
          orderDelivered: true,
          orderCancelled: true
        },
        createdAt: "2026-01-01T00:00:00.000Z"
      },
      {
        id: ADMIN_ID,
        name: "Phase 131 Admin",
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
        name: "ElectroMart Phase 131 Phone",
        brand: "ElectroMart",
        category: "mobile",
        price: 500,
        stock: 50,
        gstRate: 0.18,
        status: "active"
      }
    ],
    orders: [],
    payments: [],
    coupons: [],
    flashDeals: [],
    flashDealClaims: [],
    inventoryReservations: [],
    orderNotifications: [],
    paymentWebhookEvents: [],
    paymentIdempotencyIntents: [],
    paymentOutbox: [],
    afterSalesCases: [],
    giftCards: [],
    giftCardRedemptions: [],
    corporateInvoices: [],
    corporateRegistries: [],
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
    id: "p131-order-1",
    userId: OWNER_ID,
    customerEmail: OWNER_EMAIL,
    customerName: "Phase 131 Owner",
    items: [
      {
        productId: PRODUCT_ID,
        name: "ElectroMart Phase 131 Phone",
        price: 500,
        quantity: 1,
        lineTotal: 500,
        gstRate: 0.18
      }
    ],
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
    statusHistory: [
      {
        key: "ordered",
        status: "processing",
        label: "Order placed",
        createdAt: "2026-12-28T10:00:00.000Z",
        inferred: false
      }
    ],
    createdAt: "2026-12-28T10:00:00.000Z",
    updatedAt: "2026-12-28T10:00:00.000Z",
    ...overrides
  };
}

function buildPayment(overrides = {}) {
  return {
    id: "p131-payment-1",
    orderId: "p131-order-1",
    userId: OWNER_ID,
    method: "upi",
    provider: "razorpay",
    status: "captured",
    amount: 500,
    currency: "INR",
    attempt: 1,
    amountAuthorized: 500,
    amountCaptured: 500,
    amountRefunded: 0,
    gatewayReference: "order_p131_1",
    metadata: {
      gatewayOrderId: "order_p131_1",
      gatewayPaymentId: "pay_p131_1"
    },
    createdAt: "2026-12-28T10:00:00.000Z",
    updatedAt: "2026-12-28T10:00:00.000Z",
    capturedAt: "2026-12-28T10:01:00.000Z",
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
const { signToken } = require("../src/lib/auth");
const { resetRateLimitStore } = require("../src/middleware/rateLimiter");
const {
  validateRuntimeEnvPolicy,
  assertRuntimeEnvPolicyConfigured
} = require("../src/lib/envPolicy");
const {
  buildDailyReconciliationReport,
  buildReconciliationCsv
} = require("../src/lib/paymentReconciliation");
const {
  evaluatePaymentCanary,
  resolvePaymentCanaryConfig
} = require("../src/lib/paymentCanary");
const {
  confirmPayment,
  refundPayment
} = require("../src/lib/paymentLifecycle");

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
    adminTwoFactorVerifiedAt: "2026-12-28T09:00:00.000Z"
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

function signWebhookBody(rawBody, secret = WEBHOOK_SECRET) {
  return crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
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

function buildWebhookBody({ event = "", eventName, payment = null, refund = null, dispute = null, settlement = null, createdAt = 1766916000 }) {
  const payload = {};
  if (payment) payload.payment = { entity: payment };
  if (refund) payload.refund = { entity: refund };
  if (dispute) payload.dispute = { entity: dispute };
  if (settlement) payload.settlement = { entity: settlement };
  return JSON.stringify({
    event: eventName,
    id: event || undefined,
    created_at: createdAt,
    payload
  });
}

function signCheckout(orderId, paymentId, secret = KEY_SECRET) {
  return crypto
    .createHmac("sha256", secret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
}

function restoreCanaryEnv() {
  CANARY_ENV_KEYS.forEach((key) => {
    if (previousEnv[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = previousEnv[key];
    }
  });
}

test.before(async () => {
  resetRateLimitStore();
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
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
  restoreCanaryEnv();
});

test.beforeEach(() => {
  fixtureDb = createFixtureDb();
  resetRateLimitStore();
  process.env.PAYMENT_PROVIDER = "razorpay";
  process.env.RAZORPAY_KEY_ID = KEY_ID;
  process.env.RAZORPAY_KEY_SECRET = KEY_SECRET;
  process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.RAZORPAY_TIMEOUT_MS = "500";
  process.env.RAZORPAY_MAX_RETRIES = "0";
  process.env.RAZORPAY_RETRY_BASE_MS = "1";
  process.env.ORDER_NOTIFICATION_SMS_MODE = "simulated";
  process.env.ORDER_NOTIFICATION_WHATSAPP_MODE = "simulated";
  process.env.ORDER_NOTIFICATION_EMAIL_MODE = "simulated";
  CANARY_ENV_KEYS.forEach((key) => {
    delete process.env[key];
  });
});

/* --------------------------------------------------------------------------
   1. Staging rzp_test_ sandbox end-to-end lifecycle
   -------------------------------------------------------------------------- */
test("phase131: staging sandbox order -> intent -> signature verify -> payment.captured webhook -> paid order -> invoice ready", async (t) => {
  const originalFetch = global.fetch;
  let lastOrderAmountSubunits = 0;
  let gatewayOrderCalls = 0;
  let gatewayPaymentCalls = 0;
  t.after(() => {
    global.fetch = originalFetch;
  });

  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === "https://api.razorpay.com/v1/orders") {
      gatewayOrderCalls += 1;
      const payload = JSON.parse(String(options.body || "{}"));
      lastOrderAmountSubunits = Number(payload.amount || 0);
      return new Response(JSON.stringify({
        id: "order_rzp_131",
        entity: "order",
        amount: lastOrderAmountSubunits,
        currency: "INR",
        receipt: payload.receipt,
        status: "created"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (target === "https://api.razorpay.com/v1/payments/pay_rzp_131") {
      gatewayPaymentCalls += 1;
      return new Response(JSON.stringify({
        id: "pay_rzp_131",
        entity: "payment",
        order_id: "order_rzp_131",
        amount: lastOrderAmountSubunits,
        amount_captured: lastOrderAmountSubunits,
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

  const created = await fetchJson("/api/orders", jsonOptions("POST", authHeaders(OWNER_ID), {
    items: [{ productId: PRODUCT_ID, quantity: 1 }],
    shippingAddress: "12 MG Road, New Delhi, Delhi 110001",
    paymentMethod: "upi"
  }));
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  const orderId = created.body.id;
  assert.ok(orderId);
  assert.equal(created.body.paymentStatus, "pending");
  const orderTotal = Number(created.body.total);
  assert.ok(orderTotal >= 500);

  const intent = await fetchJson("/api/payments/intent", jsonOptions("POST", authHeaders(OWNER_ID), {
    orderId,
    method: "upi"
  }));
  assert.equal(intent.response.status, 201, JSON.stringify(intent.body));
  assert.equal(intent.body.provider, "razorpay");
  assert.equal(intent.body.gatewayReference, "order_rzp_131");
  assert.equal(intent.body.checkoutProvider, "razorpay");
  assert.equal(intent.body.checkout.key, KEY_ID);
  assert.equal(gatewayOrderCalls, 1);
  const paymentId = intent.body.id;
  assert.ok(paymentId);

  // Invalid checkout signature is rejected before any gateway lookup.
  const badConfirm = await fetchJson(`/api/payments/${paymentId}/confirm`, jsonOptions("POST", authHeaders(OWNER_ID), {
    details: {
      razorpay_order_id: "order_rzp_131",
      razorpay_payment_id: "pay_rzp_131",
      razorpay_signature: "0".repeat(64)
    }
  }));
  assert.equal(badConfirm.response.status, 400, JSON.stringify(badConfirm.body));
  assert.equal(gatewayPaymentCalls, 0);

  // Valid signature -> live capture -> paid order.
  const confirmed = await fetchJson(`/api/payments/${paymentId}/confirm`, jsonOptions("POST", authHeaders(OWNER_ID), {
    details: {
      razorpay_order_id: "order_rzp_131",
      razorpay_payment_id: "pay_rzp_131",
      razorpay_signature: signCheckout("order_rzp_131", "pay_rzp_131")
    }
  }));
  assert.equal(confirmed.response.status, 200, JSON.stringify(confirmed.body));
  assert.equal(confirmed.body.status, "captured");
  assert.equal(confirmed.body.amountCaptured, orderTotal);
  assert.equal(confirmed.body.order.paymentStatus, "paid");
  assert.equal(fixtureDb.orders.find((item) => item.id === orderId).paymentStatus, "paid");
  assert.equal(gatewayPaymentCalls, 1);

  // payment.captured webhook is idempotent and a duplicate replay is blocked.
  const webhookBody = buildWebhookBody({
    event: "evt_p131_captured",
    eventName: "payment.captured",
    payment: {
      id: "pay_rzp_131",
      order_id: "order_rzp_131",
      amount: lastOrderAmountSubunits,
      amount_captured: lastOrderAmountSubunits,
      currency: "INR",
      status: "captured",
      method: "upi",
      notes: { internalOrderId: orderId, internalPaymentId: paymentId }
    }
  });
  const webhookHeaders = {
    "x-razorpay-signature": signWebhookBody(webhookBody),
    "x-razorpay-event-id": "evt_p131_captured"
  };
  const webhook = await postWebhook(webhookBody, webhookHeaders);
  assert.equal(webhook.response.status, 200, JSON.stringify(webhook.body));
  assert.equal(fixtureDb.orders.find((item) => item.id === orderId).paymentStatus, "paid");
  const replay = await postWebhook(webhookBody, webhookHeaders);
  assert.equal(replay.response.status, 409);
  assert.equal(replay.body.code, "WEBHOOK_REPLAY_DETECTED");
  const tracked = fixtureDb.paymentWebhookEvents.find((entry) => entry.id === "evt_p131_captured");
  assert.equal(tracked.status, "processed");
  assert.ok(Number(tracked.duplicateCount) >= 1);

  // Invoice readiness after the sandbox payment is captured.
  const invoice = await fetchJson(`/api/invoices/${orderId}`, {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(invoice.response.status, 200, JSON.stringify(invoice.body));
  assert.equal(invoice.body.ok, true);
  assert.equal(invoice.body.invoice.currency, "INR");
  assert.equal(invoice.body.invoice.grandTotal, orderTotal);
});

/* --------------------------------------------------------------------------
   2. Failed payment and gateway timeout/retry
   -------------------------------------------------------------------------- */
test("phase131: failed sandbox payment cancels the order and frees inventory", async (t) => {
  const order = buildOrder({
    id: "p131-order-fail",
    items: [{ productId: PRODUCT_ID, name: "ElectroMart Phase 131 Phone", price: 500, quantity: 1, lineTotal: 500 }]
  });
  const payment = buildPayment({
    id: "p131-payment-fail",
    orderId: order.id,
    status: "requires_confirmation",
    amountAuthorized: 0,
    amountCaptured: 0,
    metadata: { gatewayOrderId: "order_p131_fail", gatewayPaymentId: "pay_p131_fail" }
  });
  fixtureDb = createFixtureDb({
    orders: [order],
    payments: [payment],
    inventoryReservations: [
      {
        id: "res-p131-fail",
        orderId: order.id,
        productId: PRODUCT_ID,
        quantity: 1,
        status: "reserved",
        createdAt: order.createdAt
      }
    ]
  });

  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
  });
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === "https://api.razorpay.com/v1/payments/pay_p131_fail") {
      return new Response(JSON.stringify({
        id: "pay_p131_fail",
        entity: "payment",
        order_id: "order_p131_fail",
        amount: 50000,
        currency: "INR",
        status: "failed",
        error_code: "BAD_REQUEST",
        error_description: "Payment declined by issuing bank",
        method: "upi"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };

  const failed = await fetchJson(`/api/payments/${payment.id}/confirm`, jsonOptions("POST", authHeaders(OWNER_ID), {
    details: {
      provider: "razorpay",
      status: "failed",
      razorpay_payment_id: "pay_p131_fail",
      error: { code: "BAD_REQUEST", description: "Payment declined by issuing bank" }
    }
  }));
  assert.equal(failed.response.status, 402, JSON.stringify(failed.body));
  assert.equal(failed.body.retryable, true);
  const storedPayment = fixtureDb.payments.find((item) => item.id === payment.id);
  assert.equal(storedPayment.status, "failed");
  assert.equal(storedPayment.failureCode, "BAD_REQUEST");
  const storedOrder = fixtureDb.orders.find((item) => item.id === order.id);
  assert.equal(storedOrder.status, "cancelled");
  assert.equal(storedOrder.paymentStatus, "failed");
  assert.equal(fixtureDb.inventoryReservations.find((item) => item.id === "res-p131-fail").status, "released");
});

test("phase131: gateway timeout is retryable and the next intent succeeds after transient 503", async (t) => {
  const order = buildOrder({ id: "p131-order-timeout" });
  fixtureDb = createFixtureDb({ orders: [order], payments: [] });
  const originalFetch = global.fetch;
  let mode = "timeout";
  let attempts = 0;
  t.after(() => {
    global.fetch = originalFetch;
  });

  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === "https://api.razorpay.com/v1/orders") {
      attempts += 1;
      if (mode === "timeout") {
        return await new Promise((resolve, reject) => {
          options.signal.addEventListener("abort", () => {
            const error = new Error("aborted");
            error.name = "AbortError";
            reject(error);
          }, { once: true });
        });
      }
      if (mode === "flaky" && attempts <= 3) {
        return new Response(JSON.stringify({ error: { description: "temporary gateway outage" } }), {
          status: 503,
          headers: { "Content-Type": "application/json" }
        });
      }
      const payload = JSON.parse(String(options.body || "{}"));
      return new Response(JSON.stringify({
        id: "order_p131_retry",
        entity: "order",
        amount: payload.amount,
        currency: "INR",
        receipt: payload.receipt,
        status: "created"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };

  process.env.RAZORPAY_TIMEOUT_MS = "40";
  process.env.RAZORPAY_MAX_RETRIES = "0";
  const timedOut = await fetchJson("/api/payments/intent", jsonOptions("POST", authHeaders(OWNER_ID), {
    orderId: order.id,
    method: "upi"
  }));
  assert.equal(timedOut.response.status, 504, JSON.stringify(timedOut.body));
  assert.match(timedOut.body.message, /timed out/i);
  const pendingAfterTimeout = fixtureDb.payments.find((item) => item.orderId === order.id);
  assert.ok(pendingAfterTimeout);
  assert.equal(pendingAfterTimeout.gatewayReference, "");
  assert.equal(pendingAfterTimeout.metadata.gatewayProvisioning, undefined);

  mode = "flaky";
  attempts = 1;
  process.env.RAZORPAY_TIMEOUT_MS = "500";
  process.env.RAZORPAY_MAX_RETRIES = "2";
  process.env.RAZORPAY_RETRY_BASE_MS = "1";
  const retried = await fetchJson("/api/payments/intent", jsonOptions("POST", authHeaders(OWNER_ID), {
    orderId: order.id,
    method: "upi"
  }));
  assert.equal(retried.response.status, 200, JSON.stringify(retried.body));
  assert.equal(retried.body.gatewayReference, "order_p131_retry");
  assert.equal(retried.body.provider, "razorpay");
  assert.equal(attempts, 4);
});

/* --------------------------------------------------------------------------
   3. Production hard-fail for rzp_test_ credentials
   -------------------------------------------------------------------------- */
test("phase131: production runtime and preflight hard-fail rzp_test_ keys while staging allows them", () => {
  const baseEnv = {
    ...ENV_OVERRIDES,
    NODE_ENV: "production",
    APP_RUNTIME_ENV: "production",
    PAYMENT_PROVIDER: "razorpay",
    RAZORPAY_KEY_ID: "rzp_test_production_forbidden",
    RAZORPAY_KEY_SECRET: KEY_SECRET,
    RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
    STRICT_LIVE_DELIVERY: "false"
  };

  const productionReport = validateRuntimeEnvPolicy(baseEnv);
  assert.equal(productionReport.ok, false);
  assert.ok(
    productionReport.errors.some((item) => /rzp_test_.*not.*production|live key/i.test(item)),
    JSON.stringify(productionReport.errors)
  );
  assert.throws(
    () => assertRuntimeEnvPolicyConfigured(baseEnv),
    (error) => {
      assert.equal(error.code, "ENV_POLICY_INVALID");
      assert.match(error.message, /rzp_test_/);
      return true;
    }
  );

  const stagingReport = validateRuntimeEnvPolicy({
    ...baseEnv,
    APP_RUNTIME_ENV: "staging"
  });
  assert.equal(stagingReport.ok, true, JSON.stringify(stagingReport.errors));
  assert.equal(
    stagingReport.errors.some((item) => /rzp_test_/i.test(item)),
    false
  );

  const { runPreflight } = require("../scripts/preflight-check");
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "em-phase131-preflight-"));
  const tempDbPath = path.join(tempDir, "db.json");
  fs.writeFileSync(tempDbPath, JSON.stringify(createFixtureDb()));
  try {
    const report = runPreflight({
      env: {
        ...baseEnv,
        DB_PROVIDER: "json"
      },
      profile: "production",
      dbPath: tempDbPath
    });
    assert.equal(report.ok, false);
    const razorpayCheck = report.checks.find((check) => check.id === "RAZORPAY_KEY_ID");
    assert.ok(razorpayCheck, JSON.stringify(report.checks));
    assert.equal(razorpayCheck.status, "fail");
    assert.match(razorpayCheck.message, /rzp_test_/i);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

/* --------------------------------------------------------------------------
   4. Dispute / refund.failed / settlement.processed webhooks + admin-2FA queue
   -------------------------------------------------------------------------- */
test("phase131: dispute webhooks flag payment and order, write audit trail and resolve through admin-2FA endpoints", async () => {
  const order = buildOrder({ id: "p131-order-dispute", paymentStatus: "paid" });
  const payment = buildPayment({
    id: "p131-payment-dispute",
    orderId: order.id,
    metadata: { gatewayOrderId: "order_p131_dispute", gatewayPaymentId: "pay_p131_dispute" }
  });
  fixtureDb = createFixtureDb({ orders: [order], payments: [payment] });

  const disputeEntity = {
    id: "disp_p131_1",
    payment_id: "pay_p131_dispute",
    amount: 50000,
    currency: "INR",
    status: "open",
    reason_code: "fraud",
    reason_description: "Cardholder raised an unauthorized charge dispute",
    created_at: 1766916000
  };

  const createdBody = buildWebhookBody({
    event: "evt_p131_dispute_created",
    eventName: "payment.dispute.created",
    dispute: disputeEntity
  });
  const created = await postWebhook(createdBody, {
    "x-razorpay-signature": signWebhookBody(createdBody),
    "x-razorpay-event-id": "evt_p131_dispute_created"
  });
  assert.equal(created.response.status, 200, JSON.stringify(created.body));
  assert.equal(created.body.outcome, "dispute-created");
  let storedPayment = fixtureDb.payments.find((item) => item.id === payment.id);
  let storedOrder = fixtureDb.orders.find((item) => item.id === order.id);
  assert.equal(storedPayment.disputeStatus, "open");
  assert.equal(storedPayment.disputeHold, true);
  assert.equal(storedPayment.dispute.id, "disp_p131_1");
  assert.equal(storedOrder.disputeHold, true);
  assert.equal(storedOrder.disputeStatus, "open");
  assert.equal(storedOrder.disputeCaseId, "disp_p131_1");
  assert.ok(fixtureDb.adminAuditTrail.some((entry) =>
    entry.actionKey === "payment_dispute_created"
    && entry.orderId === order.id
    && entry.paymentId === payment.id
    && entry.actorEmail === "razorpay-webhook@electromart.in"
  ));

  const updatedBody = buildWebhookBody({
    event: "evt_p131_dispute_updated",
    eventName: "payment.dispute.updated",
    dispute: { ...disputeEntity, status: "under_review", notes: "Merchant evidence requested" }
  });
  const updated = await postWebhook(updatedBody, {
    "x-razorpay-signature": signWebhookBody(updatedBody),
    "x-razorpay-event-id": "evt_p131_dispute_updated"
  });
  assert.equal(updated.response.status, 200, JSON.stringify(updated.body));
  assert.equal(updated.body.outcome, "dispute-updated");
  storedPayment = fixtureDb.payments.find((item) => item.id === payment.id);
  assert.equal(storedPayment.disputeStatus, "under_review");
  assert.equal(storedPayment.disputeHold, true);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "payment_dispute_updated"));

  // Review queue requires admin 2FA.
  const noMfaQueue = await fetchJson("/api/admin/payments/disputes", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(noMfaQueue.response.status, 403);
  assert.equal(noMfaQueue.body.code, "ADMIN_2FA_SESSION_REQUIRED");
  const customerQueue = await fetchJson("/api/admin/payments/disputes", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(customerQueue.response.status, 403);

  const queue = await fetchJson("/api/admin/payments/disputes", {
    headers: adminMfaHeaders()
  });
  assert.equal(queue.response.status, 200, JSON.stringify(queue.body));
  assert.equal(queue.body.ok, true);
  assert.ok(queue.body.count >= 1);
  const queuedCase = queue.body.cases.find((item) => item.paymentId === payment.id);
  assert.ok(queuedCase, JSON.stringify(queue.body));
  assert.equal(queuedCase.kind, "dispute");
  assert.equal(queuedCase.status, "under_review");
  assert.equal(queuedCase.hold, true);
  assert.equal(queuedCase.orderId, order.id);

  const noMfaResolve = await fetchJson(`/api/admin/payments/disputes/${payment.id}/resolve`, jsonOptions("PATCH", authHeaders(ADMIN_ID), {
    status: "won",
    resolution: "Evidence accepted by issuer"
  }));
  assert.equal(noMfaResolve.response.status, 403);
  assert.equal(noMfaResolve.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const resolved = await fetchJson(`/api/admin/payments/disputes/${payment.id}/resolve`, jsonOptions("PATCH", adminMfaHeaders(), {
    status: "won",
    resolution: "Evidence accepted by issuer",
    note: "Chargeback reversed in merchant favour."
  }));
  assert.equal(resolved.response.status, 200, JSON.stringify(resolved.body));
  assert.equal(resolved.body.ok, true);
  storedPayment = fixtureDb.payments.find((item) => item.id === payment.id);
  storedOrder = fixtureDb.orders.find((item) => item.id === order.id);
  assert.equal(storedPayment.disputeStatus, "won");
  assert.equal(storedPayment.disputeHold, false);
  assert.equal(storedOrder.disputeHold, false);
  assert.equal(storedOrder.disputeStatus, "won");
  assert.ok(storedPayment.dispute.resolvedAt);
  assert.equal(storedPayment.dispute.resolvedBy, ADMIN_ID);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) =>
    entry.actionKey === "payment_dispute_resolved"
    && entry.actorId === ADMIN_ID
    && entry.paymentId === payment.id
  ));

  const closedBody = buildWebhookBody({
    event: "evt_p131_dispute_closed",
    eventName: "payment.dispute.closed",
    dispute: { ...disputeEntity, status: "won", closed_at: 1766917000 }
  });
  const closed = await postWebhook(closedBody, {
    "x-razorpay-signature": signWebhookBody(closedBody),
    "x-razorpay-event-id": "evt_p131_dispute_closed"
  });
  assert.equal(closed.response.status, 200, JSON.stringify(closed.body));
  assert.equal(closed.body.outcome, "dispute-closed");
  storedPayment = fixtureDb.payments.find((item) => item.id === payment.id);
  assert.equal(storedPayment.disputeStatus, "won");
  assert.equal(storedPayment.disputeHold, false);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "payment_dispute_closed"));
});

test("phase131: refund.failed flags payment/order for review and settlement.processed is record-only", async (t) => {
  const order = buildOrder({ id: "p131-order-refundfail", paymentStatus: "paid" });
  const payment = buildPayment({
    id: "p131-payment-refundfail",
    orderId: order.id,
    metadata: { gatewayOrderId: "order_p131_refundfail", gatewayPaymentId: "pay_p131_refundfail" }
  });
  fixtureDb = createFixtureDb({ orders: [order], payments: [payment] });

  const originalFetch = global.fetch;
  let razorpayApiCalls = 0;
  t.after(() => {
    global.fetch = originalFetch;
  });
  global.fetch = async (url, options = {}) => {
    if (String(url).startsWith("https://api.razorpay.com/")) {
      razorpayApiCalls += 1;
    }
    return originalFetch(url, options);
  };

  const failedBody = buildWebhookBody({
    event: "evt_p131_refund_failed",
    eventName: "refund.failed",
    refund: {
      id: "rfnd_p131_failed",
      entity: "refund",
      payment_id: "pay_p131_refundfail",
      amount: 20000,
      currency: "INR",
      status: "failed",
      error_code: "BAD_REQUEST",
      error_description: "Beneficiary bank rejected the refund"
    }
  });
  const failed = await postWebhook(failedBody, {
    "x-razorpay-signature": signWebhookBody(failedBody),
    "x-razorpay-event-id": "evt_p131_refund_failed"
  });
  assert.equal(failed.response.status, 200, JSON.stringify(failed.body));
  assert.equal(failed.body.outcome, "refund-failed");
  let storedPayment = fixtureDb.payments.find((item) => item.id === payment.id);
  let storedOrder = fixtureDb.orders.find((item) => item.id === order.id);
  assert.equal(storedPayment.status, "captured");
  assert.equal(storedPayment.amountRefunded, 0);
  assert.equal(storedPayment.refundReviewRequired, true);
  assert.equal(storedPayment.refundFailure.refundId, "rfnd_p131_failed");
  assert.equal(storedPayment.refundFailure.code, "BAD_REQUEST");
  assert.match(storedPayment.refundFailure.message, /rejected/i);
  assert.equal(storedOrder.refundReviewRequired, true);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) =>
    entry.actionKey === "refund_failed_received"
    && entry.paymentId === payment.id
  ));

  const noMfaAck = await fetchJson(`/api/admin/payments/refund-failures/${payment.id}/acknowledge`, jsonOptions("POST", authHeaders(ADMIN_ID), {
    resolution: "Bank confirmed failure"
  }));
  assert.equal(noMfaAck.response.status, 403);
  assert.equal(noMfaAck.body.code, "ADMIN_2FA_SESSION_REQUIRED");
  const acknowledged = await fetchJson(`/api/admin/payments/refund-failures/${payment.id}/acknowledge`, jsonOptions("POST", adminMfaHeaders(), {
    resolution: "Bank confirmed failure; customer contacted for alternate refund.",
    note: "Manual follow-up logged."
  }));
  assert.equal(acknowledged.response.status, 200, JSON.stringify(acknowledged.body));
  storedPayment = fixtureDb.payments.find((item) => item.id === payment.id);
  storedOrder = fixtureDb.orders.find((item) => item.id === order.id);
  assert.equal(storedPayment.refundReviewRequired, false);
  assert.equal(storedOrder.refundReviewRequired, false);
  assert.ok(storedPayment.refundFailure.acknowledgedAt);
  assert.equal(storedPayment.refundFailure.acknowledgedBy, ADMIN_ID);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) =>
    entry.actionKey === "refund_failure_acknowledged"
    && entry.actorId === ADMIN_ID
    && entry.paymentId === payment.id
  ));

  const settlementBody = buildWebhookBody({
    event: "evt_p131_settlement",
    eventName: "settlement.processed",
    settlement: {
      id: "setl_p131_1",
      entity: "settlement",
      amount: 45000,
      currency: "INR",
      status: "processed",
      fees: 1000,
      tax: 180,
      utr: "UTR-P131-001",
      created_at: 1766916000
    }
  });
  const settlement = await postWebhook(settlementBody, {
    "x-razorpay-signature": signWebhookBody(settlementBody),
    "x-razorpay-event-id": "evt_p131_settlement"
  });
  assert.equal(settlement.response.status, 200, JSON.stringify(settlement.body));
  assert.equal(settlement.body.outcome, "settlement-recorded");
  assert.equal(settlement.body.recorded, true);
  assert.equal(razorpayApiCalls, 0, "settlement.processed must be record-only (no Settlement API call)");
  const tracked = fixtureDb.paymentWebhookEvents.find((entry) => entry.id === "evt_p131_settlement");
  assert.equal(tracked.status, "processed");
  assert.equal(tracked.outcome, "settlement-recorded");
  assert.equal(tracked.settlementSummary.settlementId, "setl_p131_1");
  assert.equal(tracked.settlementSummary.amount, 450);
  assert.equal(tracked.settlementSummary.fees, 10);
  assert.equal(tracked.settlementSummary.tax, 1.8);
  assert.equal(tracked.settlementSummary.utr, "UTR-P131-001");

  const noMfaSettlements = await fetchJson("/api/admin/payments/settlements", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(noMfaSettlements.response.status, 403);
  assert.equal(noMfaSettlements.body.code, "ADMIN_2FA_SESSION_REQUIRED");
  const settlements = await fetchJson("/api/admin/payments/settlements", {
    headers: adminMfaHeaders()
  });
  assert.equal(settlements.response.status, 200, JSON.stringify(settlements.body));
  assert.equal(settlements.body.ok, true);
  assert.ok(settlements.body.settlements.some((item) =>
    item.eventId === "evt_p131_settlement"
    && item.settlementId === "setl_p131_1"
    && item.amount === 450
  ));
});

/* --------------------------------------------------------------------------
   5. Full/partial refunds, duplicate replay and out-of-order webhooks
   -------------------------------------------------------------------------- */
test("phase131: partial and full refunds accumulate through the admin-2FA gateway route", async (t) => {
  const order = buildOrder({ id: "p131-order-partial", paymentStatus: "paid" });
  const payment = buildPayment({
    id: "p131-payment-partial",
    orderId: order.id,
    metadata: { gatewayOrderId: "order_p131_partial", gatewayPaymentId: "pay_p131_partial" }
  });
  const admin = fixtureDb.users.find((item) => item.id === ADMIN_ID);
  assert.ok(admin);
  fixtureDb = createFixtureDb({ orders: [order], payments: [payment] });

  const originalFetch = global.fetch;
  const gatewayCalls = [];
  t.after(() => {
    global.fetch = originalFetch;
  });
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === "https://api.razorpay.com/v1/payments/pay_p131_partial/refund") {
      const payload = JSON.parse(String(options.body || "{}"));
      const index = gatewayCalls.length + 1;
      gatewayCalls.push({ url: target, options, payload });
      return new Response(JSON.stringify({
        id: `rfnd_p131_part_${index}`,
        entity: "refund",
        payment_id: "pay_p131_partial",
        amount: payload.amount,
        status: "processed"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };

  const first = await fetchJson(`/api/payments/${payment.id}/refund`, jsonOptions("POST", adminMfaHeaders(), {
    amount: 200,
    idempotencyKey: "refund-p131-partial-1"
  }));
  assert.equal(first.response.status, 200, JSON.stringify(first.body));
  assert.equal(first.body.status, "partially_refunded");
  assert.equal(first.body.amountRefunded, 200);
  assert.equal(gatewayCalls.length, 1);
  assert.equal(gatewayCalls[0].payload.amount, 20000);
  assert.equal(gatewayCalls[0].options.headers["X-Razorpay-Idempotency-Key"], "refund-p131-partial-1");
  let storedPayment = fixtureDb.payments.find((item) => item.id === payment.id);
  let storedOrder = fixtureDb.orders.find((item) => item.id === order.id);
  assert.equal(storedPayment.status, "partially_refunded");
  assert.equal(storedPayment.amountRefunded, 200);
  assert.equal(storedPayment.amountCaptured, 500);
  assert.equal(storedOrder.paymentStatus, "partially_refunded");
  assert.equal(storedOrder.refundStatus, "partial_refund");

  const second = await fetchJson(`/api/payments/${payment.id}/refund`, jsonOptions("POST", adminMfaHeaders(), {
    amount: 300,
    idempotencyKey: "refund-p131-partial-2"
  }));
  assert.equal(second.response.status, 200, JSON.stringify(second.body));
  assert.equal(second.body.status, "refunded");
  assert.equal(second.body.amountRefunded, 500);
  assert.equal(gatewayCalls.length, 2);
  assert.equal(gatewayCalls[1].payload.amount, 30000);
  storedPayment = fixtureDb.payments.find((item) => item.id === payment.id);
  storedOrder = fixtureDb.orders.find((item) => item.id === order.id);
  assert.equal(storedPayment.status, "refunded");
  assert.equal(storedPayment.amountRefunded, 500);
  assert.equal(storedOrder.paymentStatus, "refunded");
  assert.equal(storedOrder.refundStatus, "refunded");

  const overRefund = await fetchJson(`/api/payments/${payment.id}/refund`, jsonOptions("POST", adminMfaHeaders(), {
    amount: 100,
    idempotencyKey: "refund-p131-partial-3"
  }));
  assert.equal(overRefund.response.status, 200, JSON.stringify(overRefund.body));
  const storedAfter = fixtureDb.payments.find((item) => item.id === payment.id);
  assert.equal(storedAfter.amountRefunded, 500);
  assert.equal(gatewayCalls.length, 2, "fully refunded payment must not call the gateway again");
});

test("phase131: partial refund webhooks accumulate, duplicate replay is 409 and out-of-order refund waits for capture", async (t) => {
  const orderA = buildOrder({ id: "p131-order-wh-refund", paymentStatus: "paid" });
  const paymentA = buildPayment({
    id: "p131-payment-wh-refund",
    orderId: orderA.id,
    metadata: { gatewayOrderId: "order_p131_wh_refund", gatewayPaymentId: "pay_p131_wh_refund" }
  });
  const orderB = buildOrder({ id: "p131-order-wh-ooo", paymentStatus: "requires_confirmation", status: "processing" });
  const paymentB = buildPayment({
    id: "p131-payment-wh-ooo",
    orderId: orderB.id,
    status: "authorized",
    amountCaptured: 0,
    metadata: { gatewayOrderId: "order_p131_wh_ooo", gatewayPaymentId: "pay_p131_wh_ooo" }
  });
  fixtureDb = createFixtureDb({
    orders: [orderA, orderB],
    payments: [paymentA, paymentB]
  });
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
  });

  const firstRefundBody = buildWebhookBody({
    event: "evt_p131_refund_partial",
    eventName: "refund.processed",
    refund: {
      id: "rfnd_p131_wh_1",
      payment_id: "pay_p131_wh_refund",
      amount: 20000,
      status: "processed"
    }
  });
  const firstHeaders = {
    "x-razorpay-signature": signWebhookBody(firstRefundBody),
    "x-razorpay-event-id": "evt_p131_refund_partial"
  };
  const first = await postWebhook(firstRefundBody, firstHeaders);
  assert.equal(first.response.status, 200, JSON.stringify(first.body));
  let storedPayment = fixtureDb.payments.find((item) => item.id === paymentA.id);
  let storedOrder = fixtureDb.orders.find((item) => item.id === orderA.id);
  assert.equal(storedPayment.status, "partially_refunded");
  assert.equal(storedPayment.amountRefunded, 200);
  assert.equal(storedOrder.paymentStatus, "partially_refunded");
  assert.equal(storedOrder.refundStatus, "partial_refund");

  const duplicate = await postWebhook(firstRefundBody, firstHeaders);
  assert.equal(duplicate.response.status, 409);
  assert.equal(duplicate.body.code, "WEBHOOK_REPLAY_DETECTED");
  storedPayment = fixtureDb.payments.find((item) => item.id === paymentA.id);
  assert.equal(storedPayment.amountRefunded, 200);

  const secondBody = buildWebhookBody({
    event: "evt_p131_refund_final",
    eventName: "refund.processed",
    refund: {
      id: "rfnd_p131_wh_2",
      payment_id: "pay_p131_wh_refund",
      amount: 30000,
      status: "processed"
    }
  });
  const second = await postWebhook(secondBody, {
    "x-razorpay-signature": signWebhookBody(secondBody),
    "x-razorpay-event-id": "evt_p131_refund_final"
  });
  assert.equal(second.response.status, 200, JSON.stringify(second.body));
  storedPayment = fixtureDb.payments.find((item) => item.id === paymentA.id);
  storedOrder = fixtureDb.orders.find((item) => item.id === orderA.id);
  assert.equal(storedPayment.status, "refunded");
  assert.equal(storedPayment.amountRefunded, 500);
  assert.equal(storedOrder.paymentStatus, "refunded");

  // Out-of-order: refund.processed arrives before payment capture.
  const earlyRefundBody = buildWebhookBody({
    event: "evt_p131_refund_ooo",
    eventName: "refund.processed",
    refund: {
      id: "rfnd_p131_wh_ooo",
      payment_id: "pay_p131_wh_ooo",
      amount: 50000,
      status: "processed"
    }
  });
  const earlyHeaders = {
    "x-razorpay-signature": signWebhookBody(earlyRefundBody),
    "x-razorpay-event-id": "evt_p131_refund_ooo"
  };
  const early = await postWebhook(earlyRefundBody, earlyHeaders);
  assert.equal(early.response.status, 503, JSON.stringify(early.body));
  assert.equal(early.body.retryable, true);
  assert.equal(early.body.code, "PAYMENT_NOT_CAPTURED");
  let trackedEarly = fixtureDb.paymentWebhookEvents.find((entry) => entry.id === "evt_p131_refund_ooo");
  assert.equal(trackedEarly.status, "failed");
  assert.equal(trackedEarly.failureType, "payment_not_captured");

  const captureBody = buildWebhookBody({
    event: "evt_p131_capture_after_ooo",
    eventName: "payment.captured",
    payment: {
      id: "pay_p131_wh_ooo",
      order_id: "order_p131_wh_ooo",
      amount: 50000,
      amount_captured: 50000,
      currency: "INR",
      status: "captured",
      method: "upi"
    },
    createdAt: 1766916100
  });
  const captured = await postWebhook(captureBody, {
    "x-razorpay-signature": signWebhookBody(captureBody),
    "x-razorpay-event-id": "evt_p131_capture_after_ooo"
  });
  assert.equal(captured.response.status, 200, JSON.stringify(captured.body));
  assert.equal(fixtureDb.payments.find((item) => item.id === paymentB.id).status, "captured");

  const replayed = await postWebhook(earlyRefundBody, earlyHeaders);
  assert.equal(replayed.response.status, 200, JSON.stringify(replayed.body));
  storedPayment = fixtureDb.payments.find((item) => item.id === paymentB.id);
  storedOrder = fixtureDb.orders.find((item) => item.id === orderB.id);
  assert.equal(storedPayment.status, "refunded");
  assert.equal(storedPayment.amountRefunded, 500);
  assert.equal(storedOrder.paymentStatus, "refunded");
  trackedEarly = fixtureDb.paymentWebhookEvents.find((entry) => entry.id === "evt_p131_refund_ooo");
  assert.equal(trackedEarly.status, "processed");
  assert.equal(trackedEarly.attemptCount, 2);

  // Existing Phase 125/114 direct lifecycle contract remains intact.
  const directOrder = buildOrder({ id: "p131-order-direct", paymentStatus: "paid" });
  const directPayment = buildPayment({ id: "p131-payment-direct", orderId: directOrder.id, amountCaptured: 500 });
  const directDb = createFixtureDb({ orders: [directOrder], payments: [directPayment] });
  const directResult = refundPayment(directDb, directPayment, directOrder, {
    gatewayResult: { provider: "razorpay", status: "refunded", gatewayRefundId: "rfnd_direct_1", amountRefunded: 9999 }
  });
  assert.equal(directResult.ok, true);
  assert.equal(directPayment.status, "refunded");
  assert.equal(directPayment.amountRefunded, 500);
  assert.equal(directOrder.paymentStatus, "refunded");

  const mismatchOrder = buildOrder({ id: "p131-order-mismatch-confirm", total: 500 });
  const mismatchPayment = buildPayment({
    id: "p131-payment-mismatch-confirm",
    orderId: mismatchOrder.id,
    status: "authorized",
    amountCaptured: 0
  });
  const mismatchDb = createFixtureDb({ orders: [mismatchOrder], payments: [mismatchPayment] });
  const mismatch = confirmPayment(mismatchDb, mismatchPayment, mismatchOrder, {
    gatewayResult: { provider: "razorpay", status: "captured", amountCaptured: 300, currency: "INR" }
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, "PAYMENT_MISMATCH");
  assert.equal(mismatch.reason, "partial_payment");
  assert.equal(mismatchPayment.status, "partial_paid");
});

/* --------------------------------------------------------------------------
   6. Daily reconciliation report JSON/CSV + mismatch alerting
   -------------------------------------------------------------------------- */
test("phase131: daily reconciliation detects mismatches and exports admin-2FA JSON/CSV with audit alert", async () => {
  const orders = [
    buildOrder({
      id: "p131-rec-good",
      paymentStatus: "paid",
      total: 500,
      createdAt: "2026-12-28T09:00:00.000Z"
    }),
    buildOrder({
      id: "p131-rec-paid-no-capture",
      paymentStatus: "paid",
      total: 700,
      createdAt: "2026-12-28T09:05:00.000Z"
    }),
    buildOrder({
      id: "p131-rec-amount-mismatch",
      paymentStatus: "paid",
      total: 800,
      createdAt: "2026-12-28T09:10:00.000Z"
    }),
    buildOrder({
      id: "p131-rec-refund-over",
      paymentStatus: "refunded",
      total: 500,
      createdAt: "2026-12-28T09:15:00.000Z"
    }),
    buildOrder({
      id: "p131-rec-captured-unpaid",
      paymentStatus: "pending",
      total: 400,
      createdAt: "2026-12-28T09:20:00.000Z"
    })
  ];
  const payments = [
    buildPayment({
      id: "p131-rec-pay-good",
      orderId: "p131-rec-good",
      amount: 500,
      amountCaptured: 500,
      amountRefunded: 0,
      createdAt: "2026-12-28T09:00:00.000Z",
      capturedAt: "2026-12-28T09:01:00.000Z",
      metadata: { gatewayPaymentId: "pay_rec_good" }
    }),
    buildPayment({
      id: "p131-rec-pay-no-capture",
      orderId: "p131-rec-paid-no-capture",
      status: "authorized",
      amount: 700,
      amountCaptured: 0,
      amountRefunded: 0,
      createdAt: "2026-12-28T09:05:00.000Z",
      metadata: { gatewayPaymentId: "pay_rec_no_capture" }
    }),
    buildPayment({
      id: "p131-rec-pay-amount-mismatch",
      orderId: "p131-rec-amount-mismatch",
      amount: 800,
      amountCaptured: 600,
      amountRefunded: 0,
      createdAt: "2026-12-28T09:10:00.000Z",
      capturedAt: "2026-12-28T09:11:00.000Z",
      metadata: { gatewayPaymentId: "pay_rec_amount_mismatch" }
    }),
    buildPayment({
      id: "p131-rec-pay-refund-over",
      orderId: "p131-rec-refund-over",
      status: "refunded",
      amount: 500,
      amountCaptured: 500,
      amountRefunded: 650,
      createdAt: "2026-12-28T09:15:00.000Z",
      capturedAt: "2026-12-28T09:16:00.000Z",
      refundedAt: "2026-12-28T09:20:00.000Z",
      metadata: { gatewayPaymentId: "pay_rec_refund_over" }
    }),
    buildPayment({
      id: "p131-rec-pay-captured-unpaid",
      orderId: "p131-rec-captured-unpaid",
      status: "captured",
      amount: 400,
      amountCaptured: 400,
      amountRefunded: 0,
      createdAt: "2026-12-28T09:20:00.000Z",
      capturedAt: "2026-12-28T09:21:00.000Z",
      metadata: { gatewayPaymentId: "pay_rec_captured_unpaid" }
    }),
    // Previous day entry must not bleed into the daily report.
    buildPayment({
      id: "p131-rec-pay-previous-day",
      orderId: "p131-rec-previous-day",
      status: "captured",
      amount: 999,
      amountCaptured: 999,
      amountRefunded: 0,
      createdAt: "2026-12-27T09:00:00.000Z",
      capturedAt: "2026-12-27T09:01:00.000Z",
      metadata: { gatewayPaymentId: "pay_rec_previous" }
    })
  ];
  fixtureDb = createFixtureDb({ orders, payments });

  const noMfa = await fetchJson("/api/admin/payments/reconciliation?date=2026-12-28&format=json", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(noMfa.response.status, 403);
  assert.equal(noMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");
  const customer = await fetchJson("/api/admin/payments/reconciliation?date=2026-12-28&format=json", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(customer.response.status, 403);

  const jsonReport = await fetchJson("/api/admin/payments/reconciliation?date=2026-12-28&format=json", {
    headers: adminMfaHeaders()
  });
  assert.equal(jsonReport.response.status, 200, JSON.stringify(jsonReport.body));
  assert.equal(jsonReport.body.ok, true);
  const report = jsonReport.body.report;
  assert.equal(report.date, "2026-12-28");
  assert.equal(report.currency, "INR");
  assert.equal(report.summary.mismatchCount >= 4, true, JSON.stringify(report.summary));
  assert.equal(report.entries.some((item) => item.orderId === "p131-rec-previous-day"), false);
  const goodEntry = report.entries.find((item) => item.orderId === "p131-rec-good");
  assert.ok(goodEntry);
  assert.deepEqual(goodEntry.issues, []);
  assert.equal(goodEntry.capturedAmount, 500);
  assert.equal(goodEntry.refundedAmount, 0);
  const issueCodes = report.alerts.map((alert) => alert.code);
  assert.ok(issueCodes.includes("order_paid_without_capture"), JSON.stringify(issueCodes));
  assert.ok(issueCodes.includes("captured_amount_mismatch"), JSON.stringify(issueCodes));
  assert.ok(issueCodes.includes("refund_exceeds_capture"), JSON.stringify(issueCodes));
  assert.ok(issueCodes.includes("payment_captured_order_not_paid"), JSON.stringify(issueCodes));
  assert.ok(report.alerts.some((alert) => alert.orderId === "p131-rec-paid-no-capture"));
  assert.ok(fixtureDb.adminAuditTrail.some((entry) =>
    entry.actionKey === "payment_reconciliation_mismatch_alert"
    && entry.actorId === ADMIN_ID
    && String(entry.details.reportDate || "") === "2026-12-28"
  ));

  const csvResponse = await fetch(`${baseUrl}/api/admin/payments/reconciliation?date=2026-12-28&format=csv`, {
    headers: adminMfaHeaders()
  });
  const csv = await csvResponse.text();
  assert.equal(csvResponse.status, 200);
  assert.match(csvResponse.headers.get("content-type") || "", /text\/csv/i);
  assert.match(csvResponse.headers.get("content-disposition") || "", /attachment/i);
  assert.match(csv, /orderId,paymentId,orderPaymentStatus,paymentStatus,orderTotal,capturedAmount,refundedAmount,netAmount,disputeStatus,issueCodes/);
  assert.match(csv, /p131-rec-amount-mismatch/);
  assert.match(csv, /captured_amount_mismatch/);
  assert.equal(csv.includes("p131-rec-previous-day"), false);

  // Helper-level contract for the report/CSV builder.
  const directReport = buildDailyReconciliationReport(fixtureDb, { date: "2026-12-28" });
  assert.equal(directReport.summary.mismatchCount, report.summary.mismatchCount);
  const directCsv = buildReconciliationCsv(directReport);
  assert.match(directCsv, /p131-rec-good/);
});

/* --------------------------------------------------------------------------
   7. Canary rollout controls: kill switch, allowlist, percentage and caps
   -------------------------------------------------------------------------- */
test("phase131: canary kill switch, allowlist, percentage and INR caps gate Razorpay intents", async (t) => {
  const order = buildOrder({
    id: "p131-order-canary",
    total: 500,
    paymentBreakdown: { giftCardAmount: 0, walletAmount: 0, amountDue: 500, settlementStatus: "none" }
  });
  fixtureDb = createFixtureDb({ orders: [order], payments: [] });
  const originalFetch = global.fetch;
  let gatewayCalls = 0;
  t.after(() => {
    global.fetch = originalFetch;
  });
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target === "https://api.razorpay.com/v1/orders") {
      gatewayCalls += 1;
      const payload = JSON.parse(String(options.body || "{}"));
      return new Response(JSON.stringify({
        id: `order_canary_${gatewayCalls}`,
        entity: "order",
        amount: payload.amount,
        currency: "INR",
        receipt: payload.receipt,
        status: "created"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    return originalFetch(url, options);
  };

  // Kill switch blocks before any gateway call.
  process.env.PAYMENT_CANARY_KILL_SWITCH = "true";
  const killed = await fetchJson("/api/payments/intent", jsonOptions("POST", authHeaders(OWNER_ID), {
    orderId: order.id,
    method: "upi"
  }));
  assert.equal(killed.response.status, 503, JSON.stringify(killed.body));
  assert.equal(killed.body.code, "PAYMENT_KILL_SWITCH_ACTIVE");
  assert.equal(gatewayCalls, 0);
  assert.equal(fixtureDb.payments.length, 0);

  // Feature flag disabled blocks too.
  delete process.env.PAYMENT_CANARY_KILL_SWITCH;
  process.env.PAYMENT_CANARY_ENABLED = "false";
  const disabled = await fetchJson("/api/payments/intent", jsonOptions("POST", authHeaders(OWNER_ID), {
    orderId: order.id,
    method: "upi"
  }));
  assert.equal(disabled.response.status, 503, JSON.stringify(disabled.body));
  assert.equal(disabled.body.code, "PAYMENT_CANARY_DISABLED");
  assert.equal(gatewayCalls, 0);

  // Allowlist mismatch blocks.
  delete process.env.PAYMENT_CANARY_ENABLED;
  process.env.PAYMENT_CANARY_ALLOWLIST = "p131-order-someone-else";
  const notAllowlisted = await fetchJson("/api/payments/intent", jsonOptions("POST", authHeaders(OWNER_ID), {
    orderId: order.id,
    method: "upi"
  }));
  assert.equal(notAllowlisted.response.status, 503, JSON.stringify(notAllowlisted.body));
  assert.equal(notAllowlisted.body.code, "PAYMENT_CANARY_RESTRICTED");
  assert.equal(gatewayCalls, 0);

  // Allowlisted order passes percentage 0 because allowlist takes precedence.
  process.env.PAYMENT_CANARY_ALLOWLIST = order.id;
  process.env.PAYMENT_CANARY_PERCENT = "0";
  const allowlisted = await fetchJson("/api/payments/intent", jsonOptions("POST", authHeaders(OWNER_ID), {
    orderId: order.id,
    method: "upi"
  }));
  assert.equal(allowlisted.response.status, 201, JSON.stringify(allowlisted.body));
  assert.equal(gatewayCalls, 1);
  const paymentId = allowlisted.body.id;
  assert.ok(paymentId);

  // Reset to a fresh pending order for percentage/caps checks.
  fixtureDb = createFixtureDb({ orders: [order], payments: [] });
  delete process.env.PAYMENT_CANARY_ALLOWLIST;
  process.env.PAYMENT_CANARY_PERCENT = "0";
  const excluded = await fetchJson("/api/payments/intent", jsonOptions("POST", authHeaders(OWNER_ID), {
    orderId: order.id,
    method: "upi"
  }));
  assert.equal(excluded.response.status, 503, JSON.stringify(excluded.body));
  assert.equal(excluded.body.code, "PAYMENT_CANARY_RESTRICTED");

  // Per-order cap blocks amounts above the configured limit.
  process.env.PAYMENT_CANARY_PERCENT = "100";
  process.env.PAYMENT_CANARY_MAX_ORDER_INR = "400";
  const overOrderCap = await fetchJson("/api/payments/intent", jsonOptions("POST", authHeaders(OWNER_ID), {
    orderId: order.id,
    method: "upi"
  }));
  assert.equal(overOrderCap.response.status, 503, JSON.stringify(overOrderCap.body));
  assert.equal(overOrderCap.body.code, "PAYMENT_CANARY_ORDER_CAP");

  // Daily cap counts today's captured/payment volume.
  delete process.env.PAYMENT_CANARY_MAX_ORDER_INR;
  const todayIso = new Date().toISOString();
  const existingPayment = buildPayment({
    id: "p131-canary-existing",
    orderId: "p131-order-existing",
    amount: 300,
    amountCaptured: 300,
    createdAt: todayIso,
    capturedAt: todayIso,
    updatedAt: todayIso
  });
  fixtureDb = createFixtureDb({
    orders: [order, buildOrder({ id: "p131-order-existing", paymentStatus: "paid", total: 300 })],
    payments: [existingPayment]
  });
  process.env.PAYMENT_CANARY_DAILY_CAP_INR = "400";
  const overDailyCap = await fetchJson("/api/payments/intent", jsonOptions("POST", authHeaders(OWNER_ID), {
    orderId: order.id,
    method: "upi"
  }));
  assert.equal(overDailyCap.response.status, 503, JSON.stringify(overDailyCap.body));
  assert.equal(overDailyCap.body.code, "PAYMENT_CANARY_DAILY_CAP");

  // Helper-level config/allowlist sanity.
  const config = resolvePaymentCanaryConfig({
    PAYMENT_CANARY_ENABLED: "true",
    PAYMENT_CANARY_ALLOWLIST: "order-a, user-b",
    PAYMENT_CANARY_PERCENT: "25",
    PAYMENT_CANARY_MAX_ORDER_INR: "1000",
    PAYMENT_CANARY_DAILY_CAP_INR: "5000"
  });
  assert.equal(config.enabled, true);
  assert.equal(config.percent, 25);
  assert.equal(config.maxOrderInr, 1000);
  assert.equal(config.dailyCapInr, 5000);
  const decision = evaluatePaymentCanary({
    order: { id: "order-c", userId: "user-c" },
    user: { id: "user-c" },
    amount: 500,
    dailyVolumeInr: 0,
    env: {
      PAYMENT_CANARY_ENABLED: "true",
      PAYMENT_CANARY_ALLOWLIST: "order-a, user-b",
      PAYMENT_CANARY_PERCENT: "100"
    }
  });
  assert.equal(decision.allowed, true);
  const denied = evaluatePaymentCanary({
    order: { id: "order-c", userId: "user-c" },
    user: { id: "user-c" },
    amount: 500,
    dailyVolumeInr: 0,
    env: {
      PAYMENT_CANARY_ENABLED: "true",
      PAYMENT_CANARY_ALLOWLIST: "order-a, user-b"
    }
  });
  assert.equal(denied.allowed, false);
  assert.equal(denied.code, "PAYMENT_CANARY_RESTRICTED");
});

/* --------------------------------------------------------------------------
   8. Redacted sandbox smoke harness, manifest and runbooks
   -------------------------------------------------------------------------- */
test("phase131: Razorpay smoke harness is import-safe, sandbox-only and never leaks secrets", async (t) => {
  const smokeModule = require("../src/jobs/runRazorpaySmokeTest");
  assert.equal(typeof smokeModule.runRazorpaySandboxE2E, "function");
  assert.equal(typeof smokeModule.maskKey, "function");

  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
  });
  let fetchCalls = 0;
  global.fetch = async (url) => {
    const target = String(url);
    fetchCalls += 1;
    if (target === "https://api.razorpay.com/v1/orders") {
      return new Response(JSON.stringify({
        id: "order_smoke_p131",
        entity: "order",
        amount: 100,
        currency: "INR",
        status: "created",
        receipt: "SMOKE-P131"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (target === "https://api.razorpay.com/v1/payments/pay_smoke_p131") {
      return new Response(JSON.stringify({
        id: "pay_smoke_p131",
        entity: "payment",
        order_id: "order_smoke_p131",
        amount: 100,
        amount_captured: 100,
        currency: "INR",
        status: "captured",
        method: "upi"
      }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    throw new Error(`Unexpected fetch: ${target}`);
  };

  const summary = await smokeModule.runRazorpaySandboxE2E({
    amount: 1,
    method: "upi",
    gatewayPaymentId: "pay_smoke_p131"
  });
  assert.equal(summary.ok, true);
  assert.equal(summary.mode, "sandbox");
  assert.equal(summary.provider, "razorpay");
  assert.equal(summary.gatewayOrderId, "order_smoke_p131");
  assert.equal(summary.signatureVerified, true);
  assert.equal(summary.webhookSignatureVerified, true);
  assert.ok(fetchCalls >= 2);
  const serialized = JSON.stringify(summary);
  assert.equal(serialized.includes(KEY_SECRET), false, "summary must redact RAZORPAY_KEY_SECRET");
  assert.equal(serialized.includes(WEBHOOK_SECRET), false, "summary must redact RAZORPAY_WEBHOOK_SECRET");
  assert.equal(serialized.includes(KEY_ID), false, "summary must mask RAZORPAY_KEY_ID");
  assert.match(summary.keyIdPreview, /^rzp_te/);

  const previousKey = process.env.RAZORPAY_KEY_ID;
  process.env.RAZORPAY_KEY_ID = "rzp_live_shouldrefuse1234";
  try {
    await assert.rejects(
      () => smokeModule.runRazorpaySandboxE2E({ amount: 1, method: "upi" }),
      (error) => {
        assert.equal(error.code, "SANDBOX_KEY_REQUIRED");
        return true;
      }
    );
  } finally {
    process.env.RAZORPAY_KEY_ID = previousKey;
  }
});

test("phase131: roadmap, manifest and operational runbooks document Phase 131 controls", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "scripts", "ci", "active-regression-suite.json"), "utf8"));
  assert.equal(manifest.phaseContracts.phase131, "backend/tests/phase131-razorpay-reconciliation.test.js");
  assert.ok(fs.existsSync(path.join(__dirname, "..", "..", manifest.phaseContracts.phase131)));

  const roadmap = fs.readFileSync(path.join(__dirname, "..", "..", "ROADMAP.md"), "utf8");
  assert.match(roadmap, /- \[x\] \*\*Phase 131:\*\*/);

  const goLive = fs.readFileSync(path.join(__dirname, "..", "..", "GO_LIVE_CHECKLIST.md"), "utf8");
  assert.ok(goLive.includes("Phase 131"));
  assert.match(goLive, /PAYMENT_CANARY_KILL_SWITCH/);
  assert.match(goLive, /PAYMENT_CANARY_ALLOWLIST/);
  assert.match(goLive, /PAYMENT_CANARY_DAILY_CAP_INR/);
  assert.match(goLive, /rollback/i);
  assert.match(goLive, /settlement\.processed/i);

  const guide = fs.readFileSync(path.join(__dirname, "..", "..", "DEPLOYMENT_GUIDE.md"), "utf8");
  assert.ok(guide.includes("Phase 131"));
  assert.match(guide, /PAYMENT_CANARY_KILL_SWITCH/);
  assert.match(guide, /kill-switch|kill switch/i);
  assert.match(guide, /rollback/i);
  assert.match(guide, /\/api\/admin\/payments\/reconciliation/);

  const status = fs.readFileSync(path.join(__dirname, "..", "..", "PROJECT_STATUS.md"), "utf8");
  assert.ok(status.includes("Phase 131"));
});
