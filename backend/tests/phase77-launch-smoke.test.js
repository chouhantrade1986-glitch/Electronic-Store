/* ==========================================================================
   ElectroMart — Phase 77 final launch smoke suite (isolated sandbox)
   --------------------------------------------------------------------------
   Boots the real Express application (the same `createApp()` used by
   `server.js`) against an in-memory fixture datastore and walks the critical
   launch path:

     1. health + readiness probes, security headers, strict CORS allowlist
     2. sitemap.xml / robots.txt and the cached public catalog listing
     3. price-tamper rejection vs. a valid, persisted, retrievable order
     4. Seller Central brute-force lockout and mandatory 2FA step-up

   The on-disk `backend/src/data/db.json` is never read or written by this
   suite; `readDb`/`writeDb` are replaced before the app is constructed.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const bcrypt = require("bcryptjs");
const { once } = require("node:events");

const ADMIN_EMAIL = "launch.admin@electromart.test";
const ADMIN_MOBILE = "+919812345777";
const ADMIN_PASSWORD = "Launch#Admin!2026";
const CUSTOMER_ID = "launch-customer-77";
const CUSTOMER_EMAIL = "launch.shopper@electromart.test";
const PRODUCT_ID = "p77-phone";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  // Exercise the same strict runtime profile that ships: HSTS, the origin
  // allowlist and CORS restriction only activate in staging/production.
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase77-launch-smoke-jwt-secret-2026-abcdef",
  PII_ENCRYPTION_KEY: "phase77-launch-smoke-pii-key-2026-abcdefgh",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart.in",
  PUBLIC_API_BASE_URL: "https://electromart.in/api",
  CORS_ALLOWED_ORIGINS: "https://electromart.in,https://www.electromart.in",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_live_smoketest123",
  RAZORPAY_KEY_SECRET: "phase77-launch-smoke-razorpay-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase77-launch-smoke-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase77-launch-smoke-otp-pepper-2026-abcdef",
  PHONE_VERIFICATION_MODE: "simulated",
  ORDER_NOTIFICATION_SMS_MODE: "simulated",
  ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated",
  ALLOW_PASSWORD_AUTH_FALLBACK: "false",
  ALLOW_SEEDED_DEMO_USERS: "false",
  // The checked-in backend/.env ships Google Drive placeholders; production
  // policy rejects them, so the smoke suite runs with Drive disabled.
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

function buildFixtureDb() {
  return {
    users: [
      {
        id: "launch-admin-77",
        name: "ElectroMart Launch Admin",
        email: ADMIN_EMAIL,
        mobile: ADMIN_MOBILE,
        role: "admin",
        passwordHash: bcrypt.hashSync(ADMIN_PASSWORD, 10),
        sessionVersion: 1,
        security: {},
        authActivity: [],
        createdAt: "2024-01-01T00:00:00.000Z"
      },
      {
        id: CUSTOMER_ID,
        name: "Launch Day Shopper",
        email: CUSTOMER_EMAIL,
        mobile: "+919812345778",
        role: "customer",
        sessionVersion: 1,
        security: {},
        authActivity: [],
        createdAt: "2024-01-01T00:00:00.000Z"
      }
    ],
    products: [
      {
        id: PRODUCT_ID,
        sku: "EM-P77-PHONE",
        name: "ElectroMart Pulse 5G",
        brand: "ElectroMart",
        price: 4999,
        stock: 25,
        rating: 4.6,
        gstRate: 0.18,
        category: "mobiles",
        segment: "b2c",
        status: "active",
        keywords: ["pulse", "5g", "phone"],
        image: "https://electromart.in/assets/p77-phone.webp"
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
    exchangeQuotes: []
  };
}

// Replace the datastore before the app (and therefore every route module that
// destructures `readDb`/`writeDb`) is loaded.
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
const adminSecurity = require("../src/lib/adminSecurity");
const { signToken } = require("../src/lib/auth");
const catalogCache = require("../src/lib/catalogCache");
const {
  startOrderReservationExpiryScheduler,
  stopOrderReservationExpiryScheduler
} = require("../src/lib/orderReservationExpiryScheduler");
const { runPreflight } = require("../scripts/preflight-check");

const app = createApp();
let server;
let baseUrl = "";

test.before(async () => {
  // `startServer()` boots the background schedulers before serving traffic and
  // the liveness probe treats the order-reservation scheduler as a critical
  // dependency. Mirror that lifecycle here so health reflects production.
  startOrderReservationExpiryScheduler();

  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) {
    server.close();
    await once(server, "close");
  }
  stopOrderReservationExpiryScheduler();
  dbModule.readDb = originalReadDb;
  dbModule.writeDb = originalWriteDb;
  dbModule.ensureSeedData = originalEnsureSeedData;
  Object.entries(previousEnv).forEach(([key, value]) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
});

function postJson(urlPath, body, headers = {}) {
  return fetch(`${baseUrl}${urlPath}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body)
  });
}

/* --------------------------------------------------------------------------
   1. Health, readiness, security headers and the strict CORS allowlist
   -------------------------------------------------------------------------- */
test("launch smoke: health and readiness probes are green with security headers", async () => {
  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  const payload = await health.json();

  assert.equal(payload.ok, true);
  assert.equal(payload.status, "ok");
  assert.equal(payload.service, "electromart-backend");
  assert.equal(typeof payload.uptimeSeconds, "number");
  assert.equal(typeof payload.memory.rssBytes, "number");
  assert.equal(typeof payload.build.serviceVersion, "string");
  assert.equal(typeof payload.build.commitSha, "string");
  assert.equal(typeof payload.catalogCache.entries, "number");
  assert.equal(payload.dependencies.datastore.healthy, true);

  assert.match(health.headers.get("cache-control"), /no-store/);
  assert.equal(health.headers.get("x-frame-options"), "DENY");
  assert.equal(health.headers.get("x-content-type-options"), "nosniff");
  assert.equal(health.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
  assert.ok(health.headers.get("x-request-id"));

  const ready = await fetch(`${baseUrl}/api/health/ready`);
  assert.equal(ready.status, 200);
  const readyPayload = await ready.json();
  assert.equal(readyPayload.ok, true);
  assert.equal(readyPayload.status, "ready");
  assert.equal(readyPayload.checks.datastore.readable, true);
  assert.equal(readyPayload.checks.datastore.products, 1);
  assert.match(ready.headers.get("cache-control"), /no-store/);
});

test("launch smoke: CORS allowlist accepts ElectroMart and blocks unknown origins", async () => {
  const blocked = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: "https://phishing.example" }
  });
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json()).code, "CORS_ORIGIN_DENIED");

  const allowed = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: "https://www.electromart.in" }
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get("access-control-allow-origin"), "https://www.electromart.in");
  await allowed.json();
});

/* --------------------------------------------------------------------------
   2. SEO crawl contract and the cached public catalogue
   -------------------------------------------------------------------------- */
test("launch smoke: sitemap, robots and public catalogue answer with cache policy", async () => {
  catalogCache.reset();

  const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
  assert.equal(sitemap.status, 200);
  assert.match(String(sitemap.headers.get("content-type")), /xml/);
  assert.match(String(sitemap.headers.get("cache-control")), /max-age=3600/);
  const sitemapBody = await sitemap.text();
  assert.match(sitemapBody, /^<\?xml/);
  assert.ok(sitemapBody.includes(`https://electromart.in/product-detail.html?id=${PRODUCT_ID}`));

  const robots = await fetch(`${baseUrl}/robots.txt`);
  assert.equal(robots.status, 200);
  assert.match(String(robots.headers.get("content-type")), /text\/plain/);
  const robotsBody = await robots.text();
  assert.ok(robotsBody.includes("Sitemap: https://electromart.in/sitemap.xml"));
  assert.ok(robotsBody.includes("Disallow: /admin"));

  const listing = await fetch(`${baseUrl}/api/products`);
  assert.equal(listing.status, 200);
  const listingBody = await listing.json();
  assert.equal(listingBody.count, 1);
  assert.equal(listingBody.products[0].id, PRODUCT_ID);
  assert.ok(["MISS", "HIT"].includes(listing.headers.get("x-catalog-cache")));
  assert.match(String(listing.headers.get("cache-control")), /public/);
  assert.match(String(listing.headers.get("cache-control")), /max-age=15/);

  const second = await fetch(`${baseUrl}/api/products`);
  assert.equal(second.status, 200);
  assert.equal(second.headers.get("x-catalog-cache"), "HIT");
  await second.json();
});

/* --------------------------------------------------------------------------
   3. Price integrity + a valid order that is persisted and retrievable
   -------------------------------------------------------------------------- */
test("launch smoke: tampered order is rejected while a valid order is persisted", async () => {
  const customer = fixtureDb.users.find((user) => user.id === CUSTOMER_ID);
  const token = signToken(customer);
  const authHeaders = { Authorization: `Bearer ${token}` };

  const placeOrder = (overrides = {}) => postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PRODUCT_ID, quantity: 1 }],
    ...overrides
  }, authHeaders);

  const tampered = await placeOrder({ total: 1, subtotal: 1 });
  assert.equal(tampered.status, 400);
  const tamperedBody = await tampered.json();
  assert.equal(tamperedBody.code, "PRICE_TAMPER_DETECTED");
  assert.ok(tamperedBody.mismatches.some((entry) => entry.field === "total"));
  assert.equal(fixtureDb.orders.length, 0, "a tampered order must never be persisted");

  const tamperedItem = await placeOrder({ items: [{ productId: PRODUCT_ID, quantity: 1, price: 1 }] });
  assert.equal(tamperedItem.status, 400);
  assert.equal((await tamperedItem.json()).code, "PRICE_TAMPER_DETECTED");
  assert.equal(fixtureDb.orders.length, 0);

  const valid = await placeOrder();
  const validBody = await valid.json();
  assert.equal(valid.status, 201, JSON.stringify(validBody));
  assert.equal(typeof validBody.id, "string");
  assert.ok(validBody.id.length > 0);
  assert.equal(validBody.userId, CUSTOMER_ID);
  assert.equal(validBody.paymentMethod, "upi");
  assert.ok(Number(validBody.total) > 0);
  assert.equal(fixtureDb.orders.length, 1);
  assert.equal(fixtureDb.orders[0].id, validBody.id);

  const lookup = await fetch(`${baseUrl}/api/orders/${encodeURIComponent(validBody.id)}`, {
    headers: authHeaders
  });
  assert.equal(lookup.status, 200);
  const lookupBody = await lookup.json();
  assert.equal(lookupBody.id, validBody.id);
  assert.equal(lookupBody.userId, CUSTOMER_ID);
});

/* --------------------------------------------------------------------------
   4. Seller Central brute-force lockout + mandatory 2FA step-up
   -------------------------------------------------------------------------- */
test("launch smoke: admin login locks after 5 failures and requires 2FA", async () => {
  adminSecurity.resetAdminLoginGuard();

  const first = await postJson("/api/auth/admin/login", {
    emailOrMobile: ADMIN_EMAIL,
    password: "wrong-launch-password-1"
  });
  assert.equal(first.status, 401);
  const firstBody = await first.json();
  assert.equal(firstBody.code, "ADMIN_LOGIN_FAILED");
  assert.equal(firstBody.attemptsRemaining, 4);

  for (let attempt = 2; attempt <= 4; attempt += 1) {
    const response = await postJson("/api/auth/admin/login", {
      emailOrMobile: ADMIN_EMAIL,
      password: `wrong-launch-password-${attempt}`
    });
    assert.equal(response.status, 401);
    await response.json();
  }

  const locking = await postJson("/api/auth/admin/login", {
    emailOrMobile: ADMIN_EMAIL,
    password: "wrong-launch-password-5"
  });
  assert.equal(locking.status, 423);
  const lockedBody = await locking.json();
  assert.equal(lockedBody.code, "ADMIN_LOGIN_LOCKED");
  assert.equal(lockedBody.retryAfterSeconds, 1800);

  const correctWhileLocked = await postJson("/api/auth/admin/login", {
    emailOrMobile: ADMIN_EMAIL,
    password: ADMIN_PASSWORD
  });
  assert.equal(correctWhileLocked.status, 423, "a correct password must not bypass an active lockout");
  await correctWhileLocked.json();

  assert.ok(fixtureDb.securityAuditLog.some((entry) => entry.eventKey === "admin_login_locked"));
  assert.equal(JSON.stringify(fixtureDb.securityAuditLog).includes(ADMIN_PASSWORD), false);

  // An operator would wait 30 minutes; clear the in-memory guard for the 2FA leg.
  adminSecurity.resetAdminLoginGuard();

  const challenged = await postJson("/api/auth/admin/login", {
    emailOrMobile: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    otpChannel: "email"
  });
  assert.equal(challenged.status, 428);
  const challenge = await challenged.json();
  assert.equal(challenge.code, "ADMIN_2FA_REQUIRED");
  assert.match(String(challenge.challengeId), /^[A-Za-z0-9-]{8,}$/);
  assert.match(String(challenge.otpPreview), /^\d{6}$/);
  assert.equal(challenge.channel, "email");

  const storedChallenges = fixtureDb.authOtpChallenges;
  assert.equal(storedChallenges.length, 1);
  assert.equal(storedChallenges[0].purpose, "admin");
  assert.equal(storedChallenges[0].code, undefined, "the plaintext 2FA code must never be persisted");

  const badCode = await postJson("/api/auth/admin/login", {
    emailOrMobile: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    otpChannel: "email",
    otpChallengeId: challenge.challengeId,
    otpCode: challenge.otpPreview === "000000" ? "111111" : "000000"
  });
  assert.equal(badCode.status, 400);
  assert.equal((await badCode.json()).code, "ADMIN_2FA_INVALID");

  const verified = await postJson("/api/auth/admin/login", {
    emailOrMobile: ADMIN_EMAIL,
    password: ADMIN_PASSWORD,
    otpChannel: "email",
    otpChallengeId: challenge.challengeId,
    otpCode: challenge.otpPreview
  });
  assert.equal(verified.status, 200);
  const session = await verified.json();
  assert.equal(session.twoFactorVerified, true);
  assert.equal(session.user.role, "admin");
  assert.match(String(session.token), /^[\w-]+\.[\w-]+\.[\w-]+$/);

  const auditKeys = fixtureDb.securityAuditLog.map((entry) => entry.eventKey);
  assert.ok(auditKeys.includes("admin_2fa_challenged"));
  assert.ok(auditKeys.includes("admin_2fa_failed"));
  assert.ok(auditKeys.includes("admin_login_success"));

  adminSecurity.resetAdminLoginGuard();
});

/* --------------------------------------------------------------------------
   5. Production preflight validator (read-only, temp datastore)
   -------------------------------------------------------------------------- */
function createPreflightTempDb(payload) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "electromart-preflight-"));
  const dbPath = path.join(tempDir, "db.json");
  fs.writeFileSync(dbPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return { tempDir, dbPath };
}

test("launch smoke: production preflight passes a strong environment and reads db.json without mutation", () => {
  const { tempDir, dbPath } = createPreflightTempDb({ users: [], products: [{ id: "p1" }] });
  try {
    const before = fs.readFileSync(dbPath, "utf8");
    const report = runPreflight({
      env: {
        NODE_ENV: "production",
        APP_RUNTIME_ENV: "production",
        JWT_SECRET: "launch-preflight-jwt-secret-2026-strong-value-abc",
        PII_ENCRYPTION_KEY: "launch-preflight-pii-key-2026-strong-value-abcdef",
        PUBLIC_STORE_BASE_URL: "https://electromart.in",
        PUBLIC_API_BASE_URL: "https://electromart.in/api",
        CORS_ALLOWED_ORIGINS: "https://electromart.in,https://www.electromart.in",
        PAYMENT_PROVIDER: "razorpay",
        RAZORPAY_KEY_ID: "rzp_live_ABC123XYZ",
        RAZORPAY_KEY_SECRET: "launch-preflight-razorpay-secret-2026",
        RAZORPAY_WEBHOOK_SECRET: "launch-preflight-webhook-secret-2026",
        OTP_HASH_PEPPER: "launch-preflight-otp-pepper-2026-strong",
        PHONE_VERIFICATION_MODE: "simulated",
        ORDER_NOTIFICATION_SMS_MODE: "simulated",
        ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated",
        ALLOW_PASSWORD_AUTH_FALLBACK: "false",
        DB_PROVIDER: "json"
      },
      dbPath,
      profile: "production"
    });

    assert.equal(report.ok, true);
    assert.equal(report.summary.fail, 0);
    assert.ok(report.checks.some((check) => check.id === "JWT_SECRET" && check.status === "pass"));
    assert.ok(report.checks.some((check) => check.id === "db_json" && check.status === "pass"));
    assert.equal(fs.readFileSync(dbPath, "utf8"), before, "preflight must never mutate db.json");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("launch smoke: production preflight fails insecure settings and warns on weak secrets", () => {
  const { tempDir, dbPath } = createPreflightTempDb({ products: [{ id: "p1" }] });
  try {
    const report = runPreflight({
      env: {
        NODE_ENV: "development",
        JWT_SECRET: "changeme",
        PII_ENCRYPTION_KEY: "short",
        PUBLIC_STORE_BASE_URL: "http://localhost:5500",
        PUBLIC_API_BASE_URL: "not-a-url",
        CORS_ALLOWED_ORIGINS: "",
        PAYMENT_PROVIDER: "simulated",
        OTP_HASH_PEPPER: "electromart-otp-pepper-v1",
        DB_PROVIDER: "sqlite",
        SQLITE_NORMALIZATION_MODE: "compat",
        ALLOW_PASSWORD_AUTH_FALLBACK: "true"
      },
      dbPath,
      profile: "production"
    });

    assert.equal(report.ok, false);
    assert.ok(report.summary.fail >= 5);
    assert.ok(report.checks.some((check) => check.id === "JWT_SECRET" && check.status === "warn"));
    assert.ok(report.checks.some((check) => check.id === "OTP_HASH_PEPPER" && check.status === "warn"));
    assert.ok(report.checks.some((check) => check.id === "PUBLIC_STORE_BASE_URL" && check.status === "fail"));
    assert.ok(report.checks.some((check) => check.id === "ALLOW_PASSWORD_AUTH_FALLBACK" && check.status === "fail"));
    assert.ok(report.checks.some((check) => check.id === "db_json" && check.status === "pass"));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
