/* ==========================================================================
   ElectroMart - Phase 82 promo coupon engine & cart retention suite
   --------------------------------------------------------------------------
   Locks the Phase 82 contract:

     1. Coupons are evaluated by one server engine: percent rules honour the
        maximum discount cap, flat codes subtract an exact rupee amount and
        every code respects its minimum order amount.
     2. POST /api/coupons/validate returns the authoritative discount and
        payable total, is strictly rate limited and explains expired, exhausted
        and inactive codes without leaking the catalogue.
     3. Order creation re-validates the code, rejects a swapped or missing code
        as 400 INVALID_COUPON and a client-edited discount as
        400 PRICE_TAMPER_DETECTED, then records usage only for persisted orders.
     4. Seller Central coupon management is admin-only and additionally demands
        a session that already passed the 2FA step-up (adminMfa claim).

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const OWNER_ID = "phase82-owner";
const OWNER_EMAIL = "owner.phase82@electromart.test";
const ADMIN_ID = "phase82-admin";
const ADMIN_EMAIL = "admin.phase82@electromart.test";

const PHONE_ID = "phase82-phone";
const BUDGET_ID = "phase82-budget";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase82-coupons-jwt-secret-2026-abcdefghijkl",
  PII_ENCRYPTION_KEY: "phase82-coupons-pii-key-2026-abcdefghijkl",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase82coupons1234",
  RAZORPAY_KEY_SECRET: "phase82-coupons-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase82-coupons-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase82-coupons-otp-pepper-2026-abcdefghijkl",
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

function buildFixtureDb() {
  return {
    users: [
      buildUser(OWNER_ID, "Phase 82 Owner", OWNER_EMAIL, "customer", "+919800000821"),
      buildUser(ADMIN_ID, "Phase 82 Admin", ADMIN_EMAIL, "admin", "+919800000822")
    ],
    products: [
      {
        id: PHONE_ID,
        name: "ElectroMart Pulse 5G Phone",
        category: "mobile",
        price: 6000,
        gstRate: 0.18,
        stock: 50,
        status: "active"
      },
      {
        id: BUDGET_ID,
        name: "ElectroMart Buds Lite",
        category: "audio",
        price: 2000,
        gstRate: 0.18,
        stock: 50,
        status: "active"
      }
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
    adminAuditTrail: []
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
const { resetCouponValidateLimiter } = require("../src/routes/couponRoutes");
const { buildOrderPricing, listPublicCoupons: listLegacyPublicCoupons } = require("../src/lib/orderCommerce");
const {
  getDefaultCoupons,
  listCouponRecords,
  normalizeCouponRecord
} = require("../src/lib/couponEngine");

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

function storeCoupons(extra = []) {
  fixtureDb.coupons = [
    ...getDefaultCoupons().map((coupon) => normalizeCouponRecord(coupon)),
    ...extra.map((coupon) => normalizeCouponRecord(coupon))
  ];
}

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.beforeEach(() => {
  resetRateLimitStore();
  resetCouponValidateLimiter();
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
   1. Pure coupon engine
   -------------------------------------------------------------------------- */
test("phase82: percent coupons honour the cap and flat coupons subtract exactly", () => {
  const coupons = listCouponRecords({});
  assert.equal(coupons.length, 8);

  const items = [{ productId: PHONE_ID, quantity: 1 }];
  const capped = buildOrderPricing(items, fixtureDb.products, { couponCode: "save10", coupons });
  assert.equal(capped.ok, true);
  assert.equal(capped.subtotal, 6000);
  assert.equal(capped.couponCode, "SAVE10");
  assert.equal(capped.discount, 500, "10% of 6000 is 600 but the cap is 500");

  const audio = buildOrderPricing(items, fixtureDb.products, { couponCode: "AUDIO15", coupons });
  assert.equal(audio.ok, true);
  assert.equal(audio.discount, 750, "15% of 6000 is 900 but the cap is 750");

  const flat = buildOrderPricing(items, fixtureDb.products, { couponCode: "ELECTRO500", coupons });
  assert.equal(flat.ok, true);
  assert.equal(flat.discount, 500);
  assert.equal(flat.total, Number((flat.subtotal + flat.shipping + flat.tax - flat.discount).toFixed(2)));

  // Legacy callers that pass no coupon collection still see the launch offers.
  assert.equal(listLegacyPublicCoupons().length, 8);
});

test("phase82: minimum order amount and unknown codes are rejected by the engine", () => {
  const coupons = listCouponRecords({});
  const belowMinimum = buildOrderPricing(
    [{ productId: BUDGET_ID, quantity: 1 }],
    fixtureDb.products,
    { couponCode: "ELECTRO500", coupons }
  );
  assert.equal(belowMinimum.ok, false);
  assert.equal(belowMinimum.status, 400);
  assert.equal(belowMinimum.code, "COUPON_MIN_ORDER");
  assert.match(belowMinimum.message, /Add Rs 3000\.00 more/);

  const unknown = buildOrderPricing(
    [{ productId: PHONE_ID, quantity: 1 }],
    fixtureDb.products,
    { couponCode: "GHOST99", coupons }
  );
  assert.equal(unknown.ok, false);
  assert.equal(unknown.code, "INVALID_COUPON");
});

/* --------------------------------------------------------------------------
   2. Public validation endpoint
   -------------------------------------------------------------------------- */
test("phase82: POST /api/coupons/validate returns the server discount and total", async () => {
  const valid = await postJson("/api/coupons/validate", {
    code: "SAVE10",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(valid.response.status, 200, JSON.stringify(valid.body));
  assert.equal(valid.body.ok, true);
  assert.equal(valid.body.valid, true);
  assert.equal(valid.body.couponCode, "SAVE10");
  assert.equal(valid.body.discount, 500);
  assert.equal(valid.body.subtotal, 6000);
  assert.equal(valid.body.total, 6509);
  assert.equal(valid.body.pricedFromCatalogue, true);
  assert.equal(valid.response.headers.get("x-ratelimit-limit"), "5");

  const belowMinimum = await postJson("/api/coupons/validate", {
    code: "ELECTRO500",
    items: [{ productId: BUDGET_ID, quantity: 1 }]
  });
  assert.equal(belowMinimum.response.status, 400);
  assert.equal(belowMinimum.body.ok, false);
  assert.equal(belowMinimum.body.errorCode, "COUPON_MIN_ORDER");
  assert.match(belowMinimum.body.message, /Add Rs 3000\.00 more/);

  const empty = await postJson("/api/coupons/validate", { code: "" });
  assert.equal(empty.response.status, 400);
  assert.equal(empty.body.errorCode, "INVALID_COUPON");

  const catalogue = await fetchJson("/api/coupons");
  assert.equal(catalogue.response.status, 200);
  assert.equal(catalogue.body.count, 8);
  assert.ok(catalogue.body.coupons.every((coupon) => coupon.active === true));
});

test("phase82: expired, exhausted and inactive coupons are rejected with INVALID_COUPON", async () => {
  storeCoupons([
    {
      code: "EXPIRED10",
      discountType: "percent",
      discountValue: 10,
      minOrderAmount: 0,
      expiresAt: "2020-01-01T00:00:00.000Z",
      active: true
    },
    {
      code: "LIMITED1",
      discountType: "flat",
      discountValue: 50,
      minOrderAmount: 0,
      usageLimit: 1,
      usedCount: 1,
      active: true
    },
    {
      code: "OFF50",
      discountType: "flat",
      discountValue: 50,
      minOrderAmount: 0,
      active: false
    }
  ]);

  const expired = await postJson("/api/coupons/validate", {
    code: "EXPIRED10",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(expired.response.status, 400);
  assert.equal(expired.body.errorCode, "INVALID_COUPON");
  assert.equal(expired.body.reason, "expired");

  const exhausted = await postJson("/api/coupons/validate", {
    code: "LIMITED1",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(exhausted.response.status, 400);
  assert.equal(exhausted.body.reason, "exhausted");

  const inactive = await postJson("/api/coupons/validate", {
    code: "OFF50",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(inactive.response.status, 400);
  assert.equal(inactive.body.reason, "inactive");

  const catalogue = await fetchJson("/api/coupons");
  const codes = catalogue.body.coupons.map((coupon) => coupon.code);
  assert.equal(codes.includes("EXPIRED10"), false);
  assert.equal(codes.includes("LIMITED1"), false);
  assert.equal(codes.includes("OFF50"), false);
});

test("phase82: the validate endpoint is strictly rate limited per client", async () => {
  const statuses = [];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const result = await postJson("/api/coupons/validate", { code: "SAVE10", subtotal: 6000 });
    statuses.push(result.response.status);
    if (attempt === 5) {
      assert.equal(result.body.code, "RATE_LIMIT_EXCEEDED");
      assert.ok(Number(result.body.retryAfterSeconds) >= 1);
      assert.equal(result.response.headers.get("retry-after"), String(result.body.retryAfterSeconds));
    }
  }
  assert.deepEqual(statuses.slice(0, 5), [200, 200, 200, 200, 200]);
  assert.equal(statuses[5], 429);
  assert.equal(fixtureDb.orders.length, 0, "validation never creates orders");
});

/* --------------------------------------------------------------------------
   3. Order creation re-validates the coupon
   -------------------------------------------------------------------------- */
test("phase82: order creation rejects withdrawn coupons and client-edited discounts", async () => {
  const headers = authHeaders(OWNER_ID);
  const place = (payload) => postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PHONE_ID, quantity: 1 }],
    ...payload
  }, headers);

  const unknown = await place({ couponCode: "GHOST99" });
  assert.equal(unknown.response.status, 400);
  assert.equal(unknown.body.code, "INVALID_COUPON");
  assert.equal(fixtureDb.orders.length, 0);

  storeCoupons([{
    code: "EXPIRED10",
    discountType: "percent",
    discountValue: 10,
    minOrderAmount: 0,
    expiresAt: "2020-01-01T00:00:00.000Z",
    active: true
  }]);
  const expired = await place({ couponCode: "EXPIRED10" });
  assert.equal(expired.response.status, 400);
  assert.equal(expired.body.code, "INVALID_COUPON");
  assert.equal(fixtureDb.orders.length, 0);

  // Client claims a Rs 100 discount while the server computed Rs 500.
  const tampered = await place({ couponCode: "SAVE10", discount: 100 });
  assert.equal(tampered.response.status, 400);
  assert.equal(tampered.body.code, "PRICE_TAMPER_DETECTED");
  assert.ok(tampered.body.mismatches.some((entry) => entry.field === "discount"));
  assert.equal(fixtureDb.orders.length, 0);
});

test("phase82: a valid coupon powers the order and records redemption usage", async () => {
  const headers = authHeaders(OWNER_ID);
  const result = await postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PHONE_ID, quantity: 1 }],
    couponCode: "SAVE10"
  }, headers);

  assert.equal(result.response.status, 201, JSON.stringify(result.body));
  assert.equal(result.body.couponCode, "SAVE10");
  assert.equal(result.body.discount, 500);
  assert.equal(fixtureDb.orders.length, 1);
  assert.equal(fixtureDb.orders[0].couponCode, "SAVE10");

  const redeemed = fixtureDb.coupons.find((coupon) => coupon.code === "SAVE10");
  assert.ok(redeemed, "the seeded collection is persisted after the first redemption");
  assert.equal(redeemed.usedCount, 1);
  assert.equal(redeemed.lastOrderId, result.body.id);

  // A second order still sees the persisted coupon with the updated counter.
  const catalogue = await fetchJson("/api/coupons");
  const live = catalogue.body.coupons.find((coupon) => coupon.code === "SAVE10");
  assert.equal(live.usedCount, 1);
});

test("phase82: an exhausted coupon can never be redeemed twice", async () => {
  storeCoupons([{
    code: "LIMITED1",
    discountType: "flat",
    discountValue: 50,
    minOrderAmount: 0,
    usageLimit: 1,
    usedCount: 1,
    active: true
  }]);

  const result = await postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PHONE_ID, quantity: 1 }],
    couponCode: "LIMITED1"
  }, authHeaders(OWNER_ID));

  assert.equal(result.response.status, 400);
  assert.equal(result.body.code, "INVALID_COUPON");
  assert.equal(fixtureDb.orders.length, 0);
});

/* --------------------------------------------------------------------------
   4. Seller Central coupon management
   -------------------------------------------------------------------------- */
test("phase82: coupon admin endpoints require admin role and a 2FA session", async () => {
  const anonymous = await fetchJson("/api/admin/coupons");
  assert.equal(anonymous.response.status, 401);

  const customer = await fetchJson("/api/admin/coupons", { headers: authHeaders(OWNER_ID) });
  assert.equal(customer.response.status, 403);

  const adminWithoutMfa = await fetchJson("/api/admin/coupons", { headers: authHeaders(ADMIN_ID) });
  assert.equal(adminWithoutMfa.response.status, 403);
  assert.equal(adminWithoutMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const adminWithMfa = await fetchJson("/api/admin/coupons", { headers: adminMfaHeaders() });
  assert.equal(adminWithMfa.response.status, 200);
  assert.equal(adminWithMfa.body.count, 8);

  const customerCreate = await postJson("/api/admin/coupons", {
    code: "NOPE10",
    discountType: "flat",
    discountValue: 10
  }, authHeaders(OWNER_ID));
  assert.equal(customerCreate.response.status, 403);
});

test("phase82: Seller Central can create, validate and retire a promo code", async () => {
  const created = await postJson("/api/admin/coupons", {
    code: "P82PROMO",
    discountType: "percent",
    discountValue: 20,
    maxDiscountCap: 150,
    minOrderAmount: 100,
    usageLimit: 5,
    active: true,
    label: "Phase 82 launch offer"
  }, adminMfaHeaders());

  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.coupon.code, "P82PROMO");
  assert.equal(created.body.coupon.usedCount, 0);
  assert.ok(fixtureDb.coupons.some((coupon) => coupon.code === "P82PROMO"));
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.entityId === "P82PROMO"));

  const duplicate = await postJson("/api/admin/coupons", {
    code: "P82PROMO",
    discountType: "flat",
    discountValue: 10
  }, adminMfaHeaders());
  assert.equal(duplicate.response.status, 409);
  assert.equal(duplicate.body.code, "COUPON_EXISTS");

  const invalid = await postJson("/api/admin/coupons", {
    code: "BADCODE",
    discountType: "percent",
    discountValue: 150
  }, adminMfaHeaders());
  assert.equal(invalid.response.status, 400);
  assert.ok(Array.isArray(invalid.body.errors));

  const validated = await postJson("/api/coupons/validate", {
    code: "P82PROMO",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(validated.response.status, 200);
  assert.equal(validated.body.discount, 150, "20% of 6000 is 1200 but the cap is 150");

  const retired = await patchJson("/api/admin/coupons/P82PROMO", { active: false }, adminMfaHeaders());
  assert.equal(retired.response.status, 200);
  assert.equal(retired.body.coupon.active, false);

  const afterRetire = await postJson("/api/coupons/validate", {
    code: "P82PROMO",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(afterRetire.response.status, 400);
  assert.equal(afterRetire.body.reason, "inactive");

  const missing = await patchJson("/api/admin/coupons/UNKNOWN1", { active: false }, adminMfaHeaders());
  assert.equal(missing.response.status, 404);
  assert.equal(missing.body.code, "COUPON_NOT_FOUND");
});
