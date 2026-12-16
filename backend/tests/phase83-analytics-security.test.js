/* ==========================================================================
   ElectroMart - Phase 83 seller analytics, anomaly detection & low-stock guard
   --------------------------------------------------------------------------
   Locks the Phase 83 contract:

     1. GET /api/admin/analytics/summary demands auth + admin role + a 2FA
        verified session (`adminMfa`) and is never cached.
     2. Revenue maths excludes cancelled and refunded orders, top products and
        the daily trend only count net revenue.
     3. Anomaly detection flags cancellation spikes, refund spikes, high-value
        order bursts and repeated failed/tamper security events.
     4. Lean-launch stock: 2 units is healthy, 1 unit is "Last Unit Remaining"
        (default threshold 1) and 0 is out of stock.
     5. Order placement is atomic: two simultaneous buyers of the last unit
        produce one 201 and one 409 OUT_OF_STOCK.
     6. PATCH /api/admin/products/:id/stock validates integers, logs to the
        admin audit trail and invalidates the public catalog cache.

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const OWNER_ID = "phase83-owner";
const OWNER_EMAIL = "owner.phase83@electromart.test";
const RIVAL_ID = "phase83-rival";
const RIVAL_EMAIL = "rival.phase83@electromart.test";
const ADMIN_ID = "phase83-admin";
const ADMIN_EMAIL = "admin.phase83@electromart.test";

const PHONE_ID = "phase83-phone";
const BUDS_ID = "phase83-buds";
const LAPTOP_ID = "phase83-laptop";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase83-analytics-jwt-secret-2026-abcdefghij",
  PII_ENCRYPTION_KEY: "phase83-analytics-pii-key-2026-abcdefghij",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase83analytics1234",
  RAZORPAY_KEY_SECRET: "phase83-analytics-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase83-analytics-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase83-analytics-otp-pepper-2026-abcdefghij",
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
      buildUser(OWNER_ID, "Phase 83 Owner", OWNER_EMAIL, "customer", "+919800000831"),
      buildUser(RIVAL_ID, "Phase 83 Rival", RIVAL_EMAIL, "customer", "+919800000832"),
      buildUser(ADMIN_ID, "Phase 83 Admin", ADMIN_EMAIL, "admin", "+919800000833")
    ],
    products: [
      buildProduct(PHONE_ID, "ElectroMart Pulse 5G Phone", 6000, 50),
      buildProduct(BUDS_ID, "ElectroMart Buds Lite", 2000, 50),
      buildProduct(LAPTOP_ID, "ElectroMart AirBook 14", 45000, 1)
    ],
    orders: [],
    coupons: [],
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
const catalogCache = require("../src/lib/catalogCache");
const {
  buildAnalyticsSummary,
  buildInventoryAlerts,
  classifyStockState,
  detectAnomalies,
  validateStockUpdate
} = require("../src/lib/sellerAnalytics");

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
  return authHeaders(ADMIN_ID, extra, { adminTwoFactorVerified: true, adminTwoFactorVerifiedAt: "2026-12-16T10:00:00.000Z" });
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

function order(id, total, status, options = {}) {
  return {
    id,
    userId: OWNER_ID,
    status,
    paymentStatus: options.paymentStatus || "paid",
    total,
    items: options.items || [],
    createdAt: options.createdAt || new Date().toISOString()
  };
}

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.beforeEach(() => {
  resetRateLimitStore();
  catalogCache.reset();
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
   1. 2FA-protected analytics endpoint
   -------------------------------------------------------------------------- */
test("phase83: analytics summary requires admin role and a 2FA session", async () => {
  const anonymous = await fetchJson("/api/admin/analytics/summary");
  assert.equal(anonymous.response.status, 401);

  const customer = await fetchJson("/api/admin/analytics/summary", { headers: authHeaders(OWNER_ID) });
  assert.equal(customer.response.status, 403);

  const adminWithoutMfa = await fetchJson("/api/admin/analytics/summary", { headers: authHeaders(ADMIN_ID) });
  assert.equal(adminWithoutMfa.response.status, 403);
  assert.equal(adminWithoutMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const adminWithMfa = await fetchJson("/api/admin/analytics/summary", { headers: adminMfaHeaders() });
  assert.equal(adminWithMfa.response.status, 200, JSON.stringify(adminWithMfa.body));
  assert.equal(adminWithMfa.body.ok, true);
  assert.match(String(adminWithMfa.response.headers.get("cache-control")), /no-store/i);
  assert.ok(adminWithMfa.body.inventory, "summary must include inventory alerts");
  assert.ok(adminWithMfa.body.anomalies, "summary must include anomaly detection");
});

/* --------------------------------------------------------------------------
   2. Revenue, order mix, top products and trend
   -------------------------------------------------------------------------- */
test("phase83: revenue maths excludes cancelled and refunded orders", () => {
  const now = Date.parse("2026-12-16T12:00:00.000Z");
  const orders = [
    order("a", 1180, "processing", {
      createdAt: "2026-12-16T09:00:00.000Z",
      items: [{ productId: PHONE_ID, name: "ElectroMart Pulse 5G Phone", price: 1000, quantity: 1, lineTotal: 1000 }]
    }),
    order("b", 2360, "delivered", {
      createdAt: "2026-12-15T10:00:00.000Z",
      items: [{ productId: BUDS_ID, name: "ElectroMart Buds Lite", price: 1000, quantity: 2, lineTotal: 2000 }]
    }),
    order("c", 5900, "cancelled", { createdAt: "2026-12-16T11:00:00.000Z" }),
    order("d", 1180, "delivered", { paymentStatus: "refunded", createdAt: "2026-12-14T11:00:00.000Z" })
  ];

  const summary = buildAnalyticsSummary({ orders, products: [], now });

  assert.equal(summary.revenue.grossRevenue, 10620);
  assert.equal(summary.revenue.netRevenue, 3540, "cancelled and refunded orders are excluded");
  assert.equal(summary.revenue.cancelledRevenue, 5900);
  assert.equal(summary.revenue.refundedRevenue, 1180);
  assert.equal(summary.revenue.netOrderCount, 2);
  assert.equal(summary.revenue.averageOrderValue, 1770);
  assert.equal(summary.orders.total, 4);
  assert.equal(summary.orders.active, 1);
  assert.equal(summary.orders.byStatus.processing, 1);
  assert.equal(summary.orders.byStatus.delivered, 2);
  assert.equal(summary.orders.byStatus.cancelled, 1);

  assert.equal(summary.topProducts[0].productId, BUDS_ID, "Buds revenue 2000 beats phone 1000");
  assert.equal(summary.topProducts[0].quantity, 2);
  assert.equal(summary.topProducts[1].productId, PHONE_ID);

  assert.equal(summary.revenueTrend7Days.series.length, 7);
  assert.equal(summary.revenueTrend30Days.series.length, 30);
  const today = summary.revenueTrend7Days.series.find((slot) => slot.date === "2026-12-16");
  assert.equal(today.revenue, 1180, "cancelled order never enters the trend");
  const sevenDayTotal = summary.revenueTrend7Days.series.reduce((sum, slot) => sum + slot.revenue, 0);
  assert.equal(sevenDayTotal, 3540);
});

/* --------------------------------------------------------------------------
   3. Anomaly detection
   -------------------------------------------------------------------------- */
test("phase83: anomaly engine flags cancellation spikes and high-value bursts", () => {
  const now = Date.parse("2026-12-16T12:00:00.000Z");
  const cancellationSummary = detectAnomalies({
    now,
    orders: [
      order("c1", 100, "cancelled", { createdAt: "2026-12-16T09:00:00.000Z" }),
      order("c2", 100, "cancelled", { createdAt: "2026-12-16T09:10:00.000Z" }),
      order("c3", 100, "cancelled", { createdAt: "2026-12-16T09:20:00.000Z" }),
      order("c4", 100, "delivered", { createdAt: "2026-12-16T09:30:00.000Z" })
    ]
  });
  assert.equal(cancellationSummary.riskLevel, "high");
  const cancellationFlag = cancellationSummary.flags.find((flag) => flag.code === "cancellation_spike");
  assert.ok(cancellationFlag, "cancellation spike must be reported");
  assert.equal(cancellationFlag.count, 3);

  const burstSummary = detectAnomalies({
    now,
    orders: [
      order("h1", 60000, "processing", { createdAt: "2026-12-16T10:00:00.000Z" }),
      order("h2", 70000, "processing", { createdAt: "2026-12-16T10:04:00.000Z" }),
      order("h3", 80000, "processing", { createdAt: "2026-12-16T10:08:00.000Z" })
    ]
  });
  assert.ok(
    burstSummary.flags.some((flag) => flag.code === "high_value_order_burst"),
    "three high-value orders inside ten minutes must be flagged"
  );

  const cleanSummary = detectAnomalies({
    now,
    orders: [
      order("n1", 1000, "delivered", { createdAt: "2026-12-16T09:00:00.000Z" }),
      order("n2", 2000, "processing", { createdAt: "2026-12-16T10:00:00.000Z" })
    ]
  });
  assert.equal(cleanSummary.riskLevel, "normal");
  assert.equal(cleanSummary.count, 0);
});

test("phase83: repeated failed payment and tamper events raise a security anomaly", () => {
  const now = Date.parse("2026-12-16T12:00:00.000Z");
  const events = [
    { eventKey: "payment_failed", outcome: "failure", createdAt: "2026-12-16T11:00:00.000Z" },
    { eventKey: "order_price_tamper", outcome: "blocked", createdAt: "2026-12-16T11:05:00.000Z" },
    { eventKey: "coupon_bruteforce", outcome: "failure", createdAt: "2026-12-16T11:10:00.000Z" },
    { eventKey: "order_otp_rejected", outcome: "rejected", createdAt: "2026-12-16T11:15:00.000Z" },
    { eventKey: "webhook_replay_blocked", outcome: "blocked", createdAt: "2026-12-16T11:20:00.000Z" }
  ];

  const flagged = detectAnomalies({ now, orders: [], securityAuditLog: events });
  const securityFlag = flagged.flags.find((flag) => flag.code === "security_attempt_spike");
  assert.ok(securityFlag, "five suspicious security events must be flagged");
  assert.equal(securityFlag.count, 5);
  assert.equal(flagged.riskLevel, "medium");

  const stale = events.map((event) => ({ ...event, createdAt: "2026-11-01T00:00:00.000Z" }));
  const ignored = detectAnomalies({ now, orders: [], securityAuditLog: stale });
  assert.equal(ignored.count, 0, "events outside the 24 hour window are ignored");
});

/* --------------------------------------------------------------------------
   4. Lean-launch low stock thresholds
   -------------------------------------------------------------------------- */
test("phase83: two units is healthy, one unit is the last unit, zero is out of stock", () => {
  assert.equal(classifyStockState({ stock: 2 }).status, "healthy", "launching with 2 units is not an alarm");
  assert.equal(classifyStockState({ stock: 1 }).status, "last_unit");
  assert.equal(classifyStockState({ stock: 0 }).status, "out");
  assert.equal(classifyStockState({ stock: -3 }).status, "out");
  assert.equal(
    classifyStockState({ stock: 2, lowStockThreshold: 2 }).status,
    "last_unit",
    "a per-product threshold of 2 marks the last two units"
  );

  const alerts = buildInventoryAlerts([
    { id: "p1", name: "Healthy Two Units", stock: 2 },
    { id: "p2", name: "Healthy Five Units", stock: 5 },
    { id: "p3", name: "Last Unit", stock: 1 },
    { id: "p4", name: "Gone", stock: 0 }
  ]);
  assert.equal(alerts.counts.total, 4);
  assert.equal(alerts.counts.healthy, 2);
  assert.equal(alerts.counts.lastUnit, 1);
  assert.equal(alerts.counts.outOfStock, 1);
  assert.deepEqual(alerts.lastUnit.map((row) => row.id), ["p3"]);
  assert.deepEqual(alerts.outOfStock.map((row) => row.id), ["p4"]);
});

/* --------------------------------------------------------------------------
   5. Atomic oversell protection
   -------------------------------------------------------------------------- */
test("phase83: two simultaneous buyers cannot oversell the last unit", async () => {
  const phone = fixtureDb.products.find((product) => product.id === PHONE_ID);
  phone.stock = 1;

  const payload = {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  };

  const [first, second] = await Promise.all([
    postJson("/api/orders", payload, authHeaders(OWNER_ID)),
    postJson("/api/orders", payload, authHeaders(RIVAL_ID))
  ]);

  const statuses = [first.response.status, second.response.status].sort((left, right) => left - right);
  assert.deepEqual(statuses, [201, 409], `expected one success and one 409, got ${statuses.join(",")}`);

  const rejected = first.response.status === 409 ? first : second;
  assert.equal(rejected.body.code, "OUT_OF_STOCK");
  assert.equal(fixtureDb.orders.length, 1, "only the winning order is persisted");
  assert.equal(
    fixtureDb.products.find((product) => product.id === PHONE_ID).stock,
    0,
    "the last unit is reserved exactly once"
  );
});

test("phase83: duplicate lines for the same SKU cannot bypass the stock check", () => {
  const { buildOrderPricing } = require("../src/lib/orderCommerce");
  const products = [{ ...buildProduct(PHONE_ID, "ElectroMart Pulse 5G Phone", 6000, 1) }];
  const pricing = buildOrderPricing([
    { productId: PHONE_ID, quantity: 1 },
    { productId: PHONE_ID, quantity: 1 }
  ], products);

  assert.equal(pricing.ok, false);
  assert.equal(pricing.status, 409);
  assert.equal(pricing.code, "OUT_OF_STOCK");
  assert.equal(products[0].stock, 1, "failed pricing never mutates stock");
});

/* --------------------------------------------------------------------------
   6. Restock endpoint: validation, audit trail, cache invalidation
   -------------------------------------------------------------------------- */
test("phase83: restock endpoint is 2FA gated and validates whole units", async () => {
  const anonymous = await patchJson(`/api/admin/products/${PHONE_ID}/stock`, { stock: 10 });
  assert.equal(anonymous.response.status, 401);

  const adminWithoutMfa = await patchJson(
    `/api/admin/products/${PHONE_ID}/stock`,
    { stock: 10 },
    authHeaders(ADMIN_ID)
  );
  assert.equal(adminWithoutMfa.response.status, 403);
  assert.equal(adminWithoutMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const customer = await patchJson(
    `/api/admin/products/${PHONE_ID}/stock`,
    { stock: 10 },
    authHeaders(OWNER_ID)
  );
  assert.equal(customer.response.status, 403);

  for (const badStock of [-1, 1.5, "abc", null]) {
    const invalid = await patchJson(
      `/api/admin/products/${PHONE_ID}/stock`,
      { stock: badStock },
      adminMfaHeaders()
    );
    assert.equal(invalid.response.status, 400, `stock ${badStock} must be rejected`);
    assert.equal(invalid.body.code, "INVALID_STOCK_UPDATE");
    assert.ok(Array.isArray(invalid.body.errors) && invalid.body.errors.length > 0);
  }

  const invalidThreshold = await patchJson(
    `/api/admin/products/${PHONE_ID}/stock`,
    { stock: 3, lowStockThreshold: -2 },
    adminMfaHeaders()
  );
  assert.equal(invalidThreshold.response.status, 400);

  const missing = await patchJson(
    "/api/admin/products/unknown-product/stock",
    { stock: 3 },
    adminMfaHeaders()
  );
  assert.equal(missing.response.status, 404);
  assert.equal(missing.body.code, "PRODUCT_NOT_FOUND");

  assert.equal(validateStockUpdate({ stock: 0 }).ok, true, "zero stock is valid (out of stock)");
  assert.equal(validateStockUpdate({ stock: "7" }).stock, 7, "numeric strings are coerced");
});

test("phase83: a valid restock updates stock, audit trail and catalog cache", async () => {
  const before = fixtureDb.products.find((product) => product.id === PHONE_ID);
  before.stock = 0;
  catalogCache.set("catalog?page=1", { products: [] });
  const generationBefore = catalogCache.stats().generation;

  const result = await patchJson(
    `/api/admin/products/${PHONE_ID}/stock`,
    { stock: 4, lowStockThreshold: 2 },
    adminMfaHeaders()
  );

  assert.equal(result.response.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.ok, true);
  assert.equal(result.body.product.stock, 4);
  assert.equal(result.body.product.lowStockThreshold, 2);
  assert.equal(result.body.product.status, "healthy");
  assert.equal(result.body.restored, true);

  const stored = fixtureDb.products.find((product) => product.id === PHONE_ID);
  assert.equal(stored.stock, 4);
  assert.equal(stored.lowStockThreshold, 2);

  const audit = fixtureDb.adminAuditTrail.find((entry) => entry.actionKey === "product_stock_updated");
  assert.ok(audit, "stock changes must be written to the admin audit trail");
  assert.equal(audit.entityId, PHONE_ID);
  assert.equal(audit.details.stock, 4);
  assert.equal(audit.details.previousStock, 0);
  assert.equal(audit.actorId, ADMIN_ID);

  const generationAfter = catalogCache.stats().generation;
  assert.ok(generationAfter > generationBefore, "catalog cache generation must advance after a restock");
  assert.equal(catalogCache.size(), 0, "cached catalog payloads are dropped after a restock");
});
