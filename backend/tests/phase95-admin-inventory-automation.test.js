/* ==========================================================================
   ElectroMart - Phase 95 Admin Dashboard & Inventory Automation
   --------------------------------------------------------------------------
   Locks the Phase 95 backend contract:

     1. Inventory alerts classify Out-of-Stock (0) and Low-Stock
        (0 < stock <= threshold, default 5, configurable) for the admin
        Alert Center and expose summary counts.
     2. POST /api/admin/products/bulk-update is admin + 2FA gated, validates
        percentage/flat price adjustments (never zero or negative), discount
        percentage updates and stock set/increment, writes audit entries and
        invalidates the public catalog cache.
     3. Promo coupon management supports create, toggle/update and delete while
        staying wired to the public checkout validation endpoint.
     4. Storefront promo banners can be created, toggled, edited and deleted
        by Seller Central (2FA gated) and served publicly only when active.
     5. Unsafe CTA links and malformed payloads are rejected server-side.

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");

const ADMIN_ID = "phase95-admin";
const ADMIN_EMAIL = "admin.phase95@electromart.test";
const CUSTOMER_ID = "phase95-customer";
const CUSTOMER_EMAIL = "customer.phase95@electromart.test";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase95-inventory-jwt-secret-2026-abcdefghij",
  PII_ENCRYPTION_KEY: "phase95-inventory-pii-key-2026-abcdefghij",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase95inventory1234",
  RAZORPAY_KEY_SECRET: "phase95-inventory-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase95-inventory-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase95-inventory-otp-pepper-2026-abcdefghij",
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

function buildProduct(id, name, price, listPrice, stock, extra = {}) {
  return {
    id,
    name,
    brand: "ElectroMart",
    category: "laptop",
    price,
    listPrice,
    gstRate: 0.18,
    stock,
    status: "active",
    ...extra
  };
}

function buildFixtureDb() {
  return {
    users: [
      buildUser(ADMIN_ID, "Phase 95 Admin", ADMIN_EMAIL, "admin", "+919800000951"),
      buildUser(CUSTOMER_ID, "Phase 95 Customer", CUSTOMER_EMAIL, "customer", "+919800000952")
    ],
    products: [
      buildProduct("p1", "AstraBook Pro 14", 1000, 1250, 0),
      buildProduct("p2", "Nimbus Phone X", 2000, 2500, 3),
      buildProduct("p3", "Pulse Smart TV", 5000, 6000, 10),
      buildProduct("p4", "Budget Buds", 100, 150, 2, { category: "audio" })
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
    promoBanners: [],
    inventorySettings: {
      defaultLowStockThreshold: 5,
      restockTarget: 10,
      categoryThresholds: {}
    }
  };
}

const dbModule = require("../src/lib/db");
dbModule.readDb = () => structuredClone(fixtureDb);
dbModule.writeDb = (nextDb) => {
  fixtureDb = structuredClone(nextDb);
};
dbModule.ensureSeedData = () => {};

const { createApp } = require("../src/server");
const { signToken } = require("../src/lib/auth");
const { resetRateLimitStore } = require("../src/middleware/rateLimiter");
const { resetCouponValidateLimiter } = require("../src/routes/couponRoutes");
const catalogCache = require("../src/lib/catalogCache");
const {
  classifyInventoryStatus,
  buildInventoryAlerts,
  validateBulkUpdatePayload
} = require("../src/lib/inventoryAutomation");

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
    adminTwoFactorVerifiedAt: "2026-12-18T10:00:00.000Z"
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

function deleteJson(urlPath, headers = {}) {
  return fetchJson(urlPath, {
    method: "DELETE",
    headers
  });
}

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  resetRateLimitStore();
  resetCouponValidateLimiter();
  await new Promise((resolve) => server.close(resolve));
  Object.keys(ENV_OVERRIDES).forEach((key) => {
    if (previousEnv[key] === undefined) delete process.env[key];
    else process.env[key] = previousEnv[key];
  });
});

test.beforeEach(() => {
  fixtureDb = buildFixtureDb();
  resetCouponValidateLimiter();
  catalogCache.reset();
});

test("phase95: inventory status boundary classification honours configurable threshold", () => {
  assert.equal(classifyInventoryStatus(0, 5), "out");
  assert.equal(classifyInventoryStatus(-1, 5), "out");
  assert.equal(classifyInventoryStatus(1, 5), "low");
  assert.equal(classifyInventoryStatus(5, 5), "low");
  assert.equal(classifyInventoryStatus(6, 5), "healthy");
  assert.equal(classifyInventoryStatus(3, 2), "healthy");
  assert.equal(classifyInventoryStatus(2, 2), "low");

  const summary = buildInventoryAlerts(fixtureDb.products, { defaultLowStockThreshold: 5 });
  assert.equal(summary.threshold, 5);
  assert.equal(summary.counts.total, 4);
  assert.equal(summary.counts.out, 1);
  assert.equal(summary.counts.low, 2);
  assert.equal(summary.counts.healthy, 1);
  assert.deepEqual(summary.outOfStock.map((item) => item.id), ["p1"]);
  assert.deepEqual(summary.lowStock.map((item) => item.id).sort(), ["p2", "p4"]);

  const stricter = buildInventoryAlerts(fixtureDb.products, { defaultLowStockThreshold: 2 });
  assert.equal(stricter.threshold, 2);
  assert.equal(stricter.counts.low, 1);
  assert.equal(stricter.counts.healthy, 2);
  assert.deepEqual(stricter.lowStock.map((item) => item.id), ["p4"]);
});

test("phase95: GET /api/admin/inventory/alerts returns admin-only inventory alerts and settings", async () => {
  const anonymous = await fetchJson("/api/admin/inventory/alerts");
  assert.equal(anonymous.response.status, 401);

  const customer = await fetchJson("/api/admin/inventory/alerts", {
    headers: authHeaders(CUSTOMER_ID)
  });
  assert.equal(customer.response.status, 403);

  const admin = await fetchJson("/api/admin/inventory/alerts", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(admin.response.status, 200);
  assert.equal(admin.body.ok, true);
  assert.equal(admin.body.threshold, 5);
  assert.equal(admin.body.counts.total, 4);
  assert.equal(admin.body.counts.out, 1);
  assert.equal(admin.body.counts.low, 2);
  assert.equal(admin.body.counts.healthy, 1);
  assert.equal(admin.body.alerts.length, 3);
  assert.match(admin.response.headers.get("cache-control") || "", /no-store/);

  const updated = await patchJson("/api/admin/inventory-settings", {
    defaultLowStockThreshold: 2,
    restockTarget: 12
  }, authHeaders(ADMIN_ID));
  assert.equal(updated.response.status, 200);
  assert.equal(updated.body.defaultLowStockThreshold, 2);

  const after = await fetchJson("/api/admin/inventory/alerts", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(after.response.status, 200);
  assert.equal(after.body.threshold, 2);
  assert.equal(after.body.counts.low, 1);
  assert.equal(after.body.counts.healthy, 2);
});

test("phase95: bulk update payload validation rejects malformed operations", () => {
  assert.equal(validateBulkUpdatePayload({}).ok, false);
  assert.equal(validateBulkUpdatePayload({ ids: [] }).ok, false);
  assert.equal(validateBulkUpdatePayload({ ids: ["p1"] }).ok, false);
  assert.equal(validateBulkUpdatePayload({ ids: ["p1"], price: { mode: "percent", value: -100 } }).ok, false);
  assert.equal(validateBulkUpdatePayload({ ids: ["p1"], price: { mode: "unknown", value: 5 } }).ok, false);
  assert.equal(validateBulkUpdatePayload({ ids: ["p1"], stock: { mode: "set", value: -1 } }).ok, false);
  assert.equal(validateBulkUpdatePayload({ ids: ["p1"], stock: { mode: "increment", value: 1.5 } }).ok, false);
  assert.equal(validateBulkUpdatePayload({ ids: ["p1"], discountPercent: 101 }).ok, false);
  assert.equal(validateBulkUpdatePayload({ ids: ["p1"], discountPercent: -1 }).ok, false);
  const ok = validateBulkUpdatePayload({
    ids: ["p1", "p1"],
    price: { mode: "percent", value: -10 },
    discountPercent: 15,
    stock: { mode: "increment", value: 5 }
  });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.ids, ["p1"]);
});

test("phase95: POST /api/admin/products/bulk-update is 2FA gated and updates price/discount/stock atomically", async () => {
  const payload = {
    ids: ["p1", "p2"],
    price: { mode: "percent", value: -10 },
    discountPercent: 15,
    stock: { mode: "increment", value: 5 }
  };

  const noAuth = await postJson("/api/admin/products/bulk-update", payload);
  assert.equal(noAuth.response.status, 401);

  const noMfa = await postJson("/api/admin/products/bulk-update", payload, authHeaders(ADMIN_ID));
  assert.equal(noMfa.response.status, 403);
  assert.equal(noMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  catalogCache.set("phase95-bulk-cache", { stale: true });
  assert.equal(catalogCache.size(), 1);

  const updated = await postJson("/api/admin/products/bulk-update", payload, adminMfaHeaders());
  assert.equal(updated.response.status, 200);
  assert.equal(updated.body.ok, true);
  assert.equal(updated.body.updatedCount, 2);
  assert.ok(updated.body.cacheInvalidatedEntries >= 1);
  assert.equal(catalogCache.size(), 0);

  const byId = Object.fromEntries(fixtureDb.products.map((item) => [item.id, item]));
  assert.equal(byId.p1.price, 900);
  assert.equal(byId.p1.stock, 5);
  assert.equal(byId.p1.discountPercent, 15);
  assert.equal(byId.p2.price, 1800);
  assert.equal(byId.p2.stock, 8);
  assert.equal(byId.p2.discountPercent, 15);
  assert.equal(byId.p3.price, 5000);
  assert.equal(byId.p3.stock, 10);
  assert.equal(byId.p4.price, 100);

  const audit = fixtureDb.adminAuditTrail.find((entry) => entry.actionKey === "products_bulk_updated");
  assert.ok(audit, "bulk update must write an admin audit entry");
  assert.equal(audit.category, "catalog");
  assert.equal(audit.entityType, "product_bulk");
  assert.ok(Array.isArray(audit.targetIds) && audit.targetIds.includes("p1"));

  const flat = await postJson("/api/admin/products/bulk-update", {
    ids: ["p3"],
    price: { mode: "flat", value: 250 },
    stock: { mode: "set", value: 42 }
  }, adminMfaHeaders());
  assert.equal(flat.response.status, 200);
  const p3 = fixtureDb.products.find((item) => item.id === "p3");
  assert.equal(p3.price, 5250);
  assert.equal(p3.stock, 42);

  const discountOnly = await postJson("/api/admin/products/bulk-update", {
    ids: ["p1"],
    discountPercent: 25
  }, adminMfaHeaders());
  assert.equal(discountOnly.response.status, 200);
  assert.equal(fixtureDb.products.find((item) => item.id === "p1").discountPercent, 25);
});

test("phase95: bulk update rejects zero/negative results and unknown products without partial writes", async () => {
  const before = structuredClone(fixtureDb.products);

  const zero = await postJson("/api/admin/products/bulk-update", {
    ids: ["p1", "p4"],
    price: { mode: "flat", value: -100 }
  }, adminMfaHeaders());
  assert.equal(zero.response.status, 400);
  assert.equal(zero.body.code, "INVALID_PRICE_RESULT");
  assert.deepEqual(fixtureDb.products, before, "a rejected bulk update must not partially mutate products");

  const negativePercent = await postJson("/api/admin/products/bulk-update", {
    ids: ["p1"],
    price: { mode: "percent", value: -100 }
  }, adminMfaHeaders());
  assert.equal(negativePercent.response.status, 400);
  assert.deepEqual(fixtureDb.products, before);

  const invalidStock = await postJson("/api/admin/products/bulk-update", {
    ids: ["p1"],
    stock: { mode: "set", value: -2 }
  }, adminMfaHeaders());
  assert.equal(invalidStock.response.status, 400);
  assert.equal(invalidStock.body.code, "INVALID_BULK_UPDATE");

  const unknown = await postJson("/api/admin/products/bulk-update", {
    ids: ["p1", "missing-sku"],
    price: { mode: "flat", value: 10 }
  }, adminMfaHeaders());
  assert.equal(unknown.response.status, 404);
  assert.equal(unknown.body.code, "PRODUCT_NOT_FOUND");
  assert.deepEqual(fixtureDb.products, before);

  const empty = await postJson("/api/admin/products/bulk-update", {
    ids: [],
    price: { mode: "flat", value: 10 }
  }, adminMfaHeaders());
  assert.equal(empty.response.status, 400);
  assert.equal(empty.body.code, "INVALID_BULK_UPDATE");
});

test("phase95: admin coupon CRUD drives public checkout validation", async () => {
  const createPayload = {
    code: "P95SAVE20",
    discountType: "percent",
    discountValue: 20,
    minOrderAmount: 1000,
    maxDiscountCap: 300,
    expiresAt: "2027-12-31T23:59:59.000Z",
    usageLimit: 50,
    label: "20% off up to Rs 300"
  };

  const noMfa = await postJson("/api/admin/coupons", createPayload, authHeaders(ADMIN_ID));
  assert.equal(noMfa.response.status, 403);
  assert.equal(noMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const created = await postJson("/api/admin/coupons", createPayload, adminMfaHeaders());
  assert.equal(created.response.status, 201);
  assert.equal(created.body.ok, true);
  assert.equal(created.body.coupon.code, "P95SAVE20");
  assert.equal(created.body.coupon.active, true);

  const validated = await postJson("/api/coupons/validate", {
    code: "P95SAVE20",
    subtotal: 2000,
    shipping: 40
  });
  assert.equal(validated.response.status, 200);
  assert.equal(validated.body.valid, true);
  assert.equal(validated.body.discount, 300);
  assert.equal(validated.body.total, 1740);

  const toggled = await patchJson("/api/admin/coupons/P95SAVE20", { active: false }, adminMfaHeaders());
  assert.equal(toggled.response.status, 200);
  assert.equal(toggled.body.coupon.active, false);

  const publicAfterToggle = await fetchJson("/api/coupons");
  assert.equal(publicAfterToggle.response.status, 200);
  assert.equal(publicAfterToggle.body.coupons.some((coupon) => coupon.code === "P95SAVE20"), false);

  const rejected = await postJson("/api/coupons/validate", {
    code: "P95SAVE20",
    subtotal: 2000,
    shipping: 40
  });
  assert.equal(rejected.response.status, 400);
  assert.equal(rejected.body.valid, false);

  const updated = await patchJson("/api/admin/coupons/P95SAVE20", {
    active: true,
    discountValue: 15,
    maxDiscountCap: 250
  }, adminMfaHeaders());
  assert.equal(updated.response.status, 200);
  assert.equal(updated.body.coupon.discountValue, 15);
  assert.equal(updated.body.coupon.maxDiscountCap, 250);

  const noMfaDelete = await deleteJson("/api/admin/coupons/P95SAVE20", authHeaders(ADMIN_ID));
  assert.equal(noMfaDelete.response.status, 403);

  const deleted = await deleteJson("/api/admin/coupons/P95SAVE20", adminMfaHeaders());
  assert.equal(deleted.response.status, 200);
  assert.equal(deleted.body.ok, true);
  assert.equal(deleted.body.deletedCode, "P95SAVE20");

  const missing = await deleteJson("/api/admin/coupons/P95SAVE20", adminMfaHeaders());
  assert.equal(missing.response.status, 404);
  assert.equal(missing.body.code, "COUPON_NOT_FOUND");

  const audit = fixtureDb.adminAuditTrail.find((entry) => entry.actionKey === "coupon_deleted");
  assert.ok(audit, "coupon delete must be audited");
});

test("phase95: storefront banner CRUD is 2FA gated, validated and public list shows active banners only", async () => {
  const emptyPublic = await fetchJson("/api/banners");
  assert.equal(emptyPublic.response.status, 200);
  assert.deepEqual(emptyPublic.body.banners, []);

  const noAuthAdmin = await fetchJson("/api/admin/banners");
  assert.equal(noAuthAdmin.response.status, 401);

  const noMfaList = await fetchJson("/api/admin/banners", { headers: authHeaders(ADMIN_ID) });
  assert.equal(noMfaList.response.status, 403);
  assert.equal(noMfaList.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const noMfaCreate = await postJson("/api/admin/banners", {
    title: "Great ElectroMart Festival",
    active: true
  }, authHeaders(ADMIN_ID));
  assert.equal(noMfaCreate.response.status, 403);

  const missingTitle = await postJson("/api/admin/banners", {
    title: "",
    subtitle: "Missing title"
  }, adminMfaHeaders());
  assert.equal(missingTitle.response.status, 400);
  assert.equal(missingTitle.body.code, "INVALID_BANNER");

  const unsafeLink = await postJson("/api/admin/banners", {
    title: "Unsafe Banner",
    subtitle: "Should be blocked",
    ctaLink: "javascript:alert(1)"
  }, adminMfaHeaders());
  assert.equal(unsafeLink.response.status, 400);
  assert.equal(unsafeLink.body.code, "UNSAFE_BANNER_LINK");

  const dataLink = await postJson("/api/admin/banners", {
    title: "Data Banner",
    ctaLink: "data:text/html,<script>alert(1)</script>"
  }, adminMfaHeaders());
  assert.equal(dataLink.response.status, 400);

  const created = await postJson("/api/admin/banners", {
    title: "Great ElectroMart Festival",
    subtitle: "Up to 70% off on laptops and audio",
    ctaLabel: "Shop Deals",
    ctaLink: "products.html?category=laptop",
    badge: "Festival Sale",
    active: true
  }, adminMfaHeaders());
  assert.equal(created.response.status, 201);
  assert.equal(created.body.ok, true);
  assert.ok(created.body.banner.id);
  assert.equal(created.body.banner.title, "Great ElectroMart Festival");
  assert.equal(created.body.banner.active, true);
  const bannerId = created.body.banner.id;

  const inactive = await postJson("/api/admin/banners", {
    title: "Draft Banner",
    subtitle: "Coming soon",
    ctaLink: "https://electromart.in/products.html",
    active: false
  }, adminMfaHeaders());
  assert.equal(inactive.response.status, 201);

  const publicList = await fetchJson("/api/banners");
  assert.equal(publicList.response.status, 200);
  assert.equal(publicList.body.count, 1);
  assert.equal(publicList.body.banners.length, 1);
  assert.equal(publicList.body.banners[0].id, bannerId);

  const adminList = await fetchJson("/api/admin/banners", { headers: adminMfaHeaders() });
  assert.equal(adminList.response.status, 200);
  assert.equal(adminList.body.count, 2);

  const updated = await patchJson(`/api/admin/banners/${bannerId}`, {
    title: "Great ElectroMart Festival — Extended",
    subtitle: "Extra savings this weekend",
    badge: "Extended",
    active: false
  }, adminMfaHeaders());
  assert.equal(updated.response.status, 200);
  assert.equal(updated.body.banner.title, "Great ElectroMart Festival — Extended");
  assert.equal(updated.body.banner.active, false);

  const publicAfterOff = await fetchJson("/api/banners");
  assert.equal(publicAfterOff.body.count, 0);

  const reEnable = await patchJson(`/api/admin/banners/${bannerId}`, { active: true }, adminMfaHeaders());
  assert.equal(reEnable.response.status, 200);
  assert.equal(reEnable.body.banner.active, true);

  const unsafePatch = await patchJson(`/api/admin/banners/${bannerId}`, {
    ctaLink: "javascript:void(0)"
  }, adminMfaHeaders());
  assert.equal(unsafePatch.response.status, 400);
  assert.equal(unsafePatch.body.code, "UNSAFE_BANNER_LINK");

  const audit = fixtureDb.adminAuditTrail.find((entry) => entry.actionKey === "banner_created");
  assert.ok(audit, "banner creation must be audited");

  const deleted = await deleteJson(`/api/admin/banners/${bannerId}`, adminMfaHeaders());
  assert.equal(deleted.response.status, 200);
  assert.equal(deleted.body.ok, true);

  const missingDelete = await deleteJson(`/api/admin/banners/${bannerId}`, adminMfaHeaders());
  assert.equal(missingDelete.response.status, 404);
  assert.equal(missingDelete.body.code, "BANNER_NOT_FOUND");
});
