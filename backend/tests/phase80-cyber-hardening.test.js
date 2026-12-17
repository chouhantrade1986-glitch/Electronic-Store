/* ==========================================================================
   ElectroMart — Phase 80 cyber-hardening suite (isolated sandbox)
   --------------------------------------------------------------------------
   Locks the post-launch security contract:

     1. every response carries a strict CSP (default-src 'self', hashed inline
        scripts, frame-ancestors 'none', object-src 'none', base-uri 'self')
     2. sliding-window rate limits answer 429 RATE_LIMIT_EXCEEDED with
        Retry-After and log the violation without sensitive data
     3. cross-user order / invoice reads answer 403 FORBIDDEN_RESOURCE_ACCESS
     4. open-redirect payloads are rejected by the backend and the browser
        validator, while internal paths still work
     5. Razorpay webhooks reject bad signatures (400) and replayed event ids or
        byte-identical payloads (409 WEBHOOK_REPLAY_DETECTED)

   The on-disk `backend/src/data/db.json` is never read or written: `readDb` /
   `writeDb` are replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { once } = require("node:events");

const OWNER_ID = "phase80-owner";
const OWNER_EMAIL = "owner.phase80@electromart.test";
const OTHER_ID = "phase80-other";
const OTHER_EMAIL = "other.phase80@electromart.test";
const ADMIN_ID = "phase80-admin";
const ORDER_ID = "phase80-order-1";
const WEBHOOK_SECRET = "phase80-cyber-webhook-secret-2026";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase80-cyber-jwt-secret-2026-abcdefghijkl",
  PII_ENCRYPTION_KEY: "phase80-cyber-pii-key-2026-abcdefghijkl",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase80cyber1234",
  RAZORPAY_KEY_SECRET: "phase80-cyber-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: WEBHOOK_SECRET,
  OTP_HASH_PEPPER: "phase80-cyber-otp-pepper-2026-abcdefghijkl",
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

function buildFixtureDb() {
  return {
    users: [
      {
        id: OWNER_ID,
        name: "Phase 80 Owner",
        email: OWNER_EMAIL,
        mobile: "+919800000801",
        role: "customer",
        sessionVersion: 1,
        security: {},
        authActivity: [],
        createdAt: "2024-01-01T00:00:00.000Z"
      },
      {
        id: OTHER_ID,
        name: "Phase 80 Other",
        email: OTHER_EMAIL,
        mobile: "+919800000802",
        role: "customer",
        sessionVersion: 1,
        security: {},
        authActivity: [],
        createdAt: "2024-01-01T00:00:00.000Z"
      },
      {
        id: ADMIN_ID,
        name: "Phase 80 Admin",
        email: "admin.phase80@electromart.test",
        mobile: "+919800000803",
        role: "admin",
        sessionVersion: 1,
        security: {},
        authActivity: [],
        createdAt: "2024-01-01T00:00:00.000Z"
      }
    ],
    products: [],
    orders: [
      {
        id: ORDER_ID,
        userId: OWNER_ID,
        customerEmail: OWNER_EMAIL,
        items: [
          { productId: "phase80-p1", name: "ElectroMart Test Item", quantity: 1, price: 999, lineTotal: 999 }
        ],
        shippingAddress: "Phase 80 Test Street, Jaipur",
        paymentMethod: "cod",
        paymentStatus: "pending",
        status: "processing",
        subtotal: 999,
        discount: 0,
        shipping: 0,
        tax: 180,
        total: 1179,
        statusHistory: [],
        createdAt: "2026-12-01T10:00:00.000Z"
      }
    ],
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
    paymentWebhookEvents: []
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
const {
  RATE_LIMIT_CODE,
  RATE_LIMIT_PROFILES,
  SlidingWindowStore,
  createRateLimiter,
  resetRateLimitStore
} = require("../src/middleware/rateLimiter");
const {
  buildContentSecurityPolicy
} = require("../src/middleware/securityHeaders");
const {
  canAccessOrderResource,
  findForeignIdentityClaim
} = require("../src/lib/resourceOwnership");
const {
  isSafeRedirectTarget,
  sanitizeRedirectTarget
} = require("../src/lib/safeRedirect");
const { buildInvoiceSummary } = require("../src/routes/invoiceRoutes");

const app = createApp();
let server;
let baseUrl = "";

function tokenFor(userId) {
  const user = fixtureDb.users.find((item) => item.id === userId);
  return signToken(user);
}

function authHeaders(userId, extra = {}) {
  return { Authorization: `Bearer ${tokenFor(userId)}`, ...extra };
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

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.beforeEach(() => {
  resetRateLimitStore();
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
   1. Strict Content-Security-Policy
   -------------------------------------------------------------------------- */
test("phase80: every response carries a strict anti-clickjacking CSP", async () => {
  const { response } = await fetchJson("/api/health/ready");
  assert.equal(response.status, 200);

  const csp = String(response.headers.get("content-security-policy") || "");
  assert.ok(csp, "Content-Security-Policy header must be present");
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /base-uri 'self'/);
  assert.match(csp, /form-action 'self'/);

  // Third-party origins actually used by the storefront.
  assert.match(csp, /script-src [^;]*https:\/\/checkout\.razorpay\.com/);
  assert.match(csp, /style-src [^;]*https:\/\/fonts\.googleapis\.com/);
  assert.match(csp, /font-src [^;]*https:\/\/fonts\.gstatic\.com/);
  assert.match(csp, /img-src [^;]*https:\/\/images\.unsplash\.com/);
  assert.match(csp, /img-src [^;]*https:\/\/static\.wixstatic\.com/);
  assert.match(csp, /connect-src [^;]*https:\/\/api\.razorpay\.com/);

  // Inline <script> blocks ship only as exact hashes; unsafe-inline is not
  // granted to element scripts (only to legacy inline handlers/styles).
  assert.match(csp, /script-src [^;]*'sha256-/);
  assert.doesNotMatch(csp, /script-src [^;]*'unsafe-inline'/);
  assert.match(csp, /script-src-attr 'unsafe-inline'/);
  assert.match(csp, /upgrade-insecure-requests/);

  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("phase80: CSP hashes match the shipped inline scripts and ignore injected ones", () => {
  const htmlPath = path.join(__dirname, "..", "..", "index.html");
  const html = fs.readFileSync(htmlPath, "utf8");
  const inlineBlocks = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => match[1])
    .filter((block) => block.trim());
  assert.ok(inlineBlocks.length > 0, "index.html must contain inline scripts to hash");

  const expected = inlineBlocks.map((block) => {
    const digest = crypto
      .createHash("sha256")
      .update(String(block).replace(/\r\n?/g, "\n"), "utf8")
      .digest("base64");
    return `'sha256-${digest}'`;
  });
  const csp = buildContentSecurityPolicy({ NODE_ENV: "production", APP_RUNTIME_ENV: "production" });
  expected.forEach((token) => {
    assert.ok(csp.includes(token), `CSP must allow the shipped inline script ${token}`);
  });

  const injected = crypto
    .createHash("sha256")
    .update("alert(document.cookie)", "utf8")
    .digest("base64");
  assert.equal(csp.includes(`'sha256-${injected}'`), false);
});

/* --------------------------------------------------------------------------
   2. Sliding-window rate limiting
   -------------------------------------------------------------------------- */
test("phase80: rate limit profiles match the documented budgets", () => {
  assert.equal(RATE_LIMIT_PROFILES.auth.max, 10);
  assert.equal(RATE_LIMIT_PROFILES.auth.windowMs, 15 * 60 * 1000);
  assert.equal(RATE_LIMIT_PROFILES.checkout.max, 20);
  assert.equal(RATE_LIMIT_PROFILES.checkout.windowMs, 10 * 60 * 1000);
  assert.equal(RATE_LIMIT_PROFILES.general.max, 120);
  assert.equal(RATE_LIMIT_PROFILES.general.windowMs, 60 * 1000);
});

test("phase80: sliding window store blocks bursts and releases the oldest hit", () => {
  const store = new SlidingWindowStore();
  const options = { windowMs: 10_000, max: 3 };

  assert.equal(store.hit("ip-a", { ...options, now: 1_000 }).allowed, true);
  assert.equal(store.hit("ip-a", { ...options, now: 2_000 }).allowed, true);
  assert.equal(store.hit("ip-a", { ...options, now: 3_000 }).allowed, true);

  const blocked = store.hit("ip-a", { ...options, now: 4_000 });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterMs > 0);

  // At 11_001 the first hit (1_000) has slid out of the window.
  assert.equal(store.hit("ip-a", { ...options, now: 11_001 }).allowed, true);
  // A different client is never affected.
  assert.equal(store.hit("ip-b", { ...options, now: 11_001 }).allowed, true);
});

test("phase80: limiter answers 429 RATE_LIMIT_EXCEEDED, Retry-After and audits safely", async () => {
  const express = require("express");
  const auditEvents = [];
  const testApp = express();
  testApp.set("trust proxy", 1);
  testApp.get("/probe", createRateLimiter({
    profile: "general",
    max: 2,
    windowMs: 60_000,
    store: new SlidingWindowStore(),
    audit: (event) => auditEvents.push(event)
  }), (req, res) => res.json({ ok: true }));

  const testServer = testApp.listen(0, "127.0.0.1");
  await once(testServer, "listening");
  const localBase = `http://127.0.0.1:${testServer.address().port}`;
  try {
    assert.equal((await fetch(`${localBase}/probe`)).status, 200);
    assert.equal((await fetch(`${localBase}/probe`)).status, 200);

    const blocked = await fetch(`${localBase}/probe`, {
      // A password/OTP/token in the query string must never reach the audit log.
      headers: {
        "User-Agent": "phase80-probe/1.0",
        "X-Request-Id": "phase80-req-1"
      }
    });
    assert.equal(blocked.status, 429);
    assert.ok(Number(blocked.headers.get("retry-after")) >= 1);
    assert.equal(blocked.headers.get("x-ratelimit-limit"), "2");
    assert.equal(blocked.headers.get("x-ratelimit-remaining"), "0");
    const payload = await blocked.json();
    assert.equal(payload.code, RATE_LIMIT_CODE);
    assert.equal(payload.code, "RATE_LIMIT_EXCEEDED");
    assert.ok(payload.retryAfterSeconds >= 1);

    assert.equal(auditEvents.length, 1, "one audit entry per blocked window");
    const serialized = JSON.stringify(auditEvents[0]);
    assert.equal(auditEvents[0].eventKey, "rate_limit_exceeded");
    assert.equal(auditEvents[0].outcome, "blocked");
    assert.match(auditEvents[0].detail, /scope=api-general/);
    assert.match(auditEvents[0].detail, /path=\/probe/);
    assert.doesNotMatch(serialized, /password|otp|token|secret/i);
  } finally {
    testServer.close();
    await once(testServer, "close");
  }
});

test("phase80: auth, checkout and general limits are enforced on the live app", async () => {
  // auth: 10 allowed, 11th blocked (invalid tokens still consume the budget)
  for (let index = 0; index < 10; index += 1) {
    const { response } = await fetchJson("/api/auth/me", { headers: { Authorization: "Bearer invalid" } });
    assert.equal(response.status, 401);
  }
  const authBlocked = await fetchJson("/api/auth/me", { headers: { Authorization: "Bearer invalid" } });
  assert.equal(authBlocked.response.status, 429);
  assert.equal(authBlocked.body.code, "RATE_LIMIT_EXCEEDED");
  assert.ok(Number(authBlocked.response.headers.get("retry-after")) > 0);

  const profileSave = await fetchJson("/api/auth/profile", {
    method: "PATCH",
    headers: authHeaders(OWNER_ID, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      name: "Phase 80 Owner Updated",
      email: OWNER_EMAIL,
      mobile: "+919800000801",
      address: "Phase 80 Test Street, Jaipur"
    })
  });
  assert.equal(profileSave.response.status, 200, "profile saves must not inherit another auth endpoint's exhausted budget");

  resetRateLimitStore();

  // checkout: 20 allowed, 21st blocked
  for (let index = 0; index < 20; index += 1) {
    const { response } = await fetchJson("/api/orders/my", { headers: { Authorization: "Bearer invalid" } });
    assert.equal(response.status, 401);
  }
  const checkoutBlocked = await fetchJson("/api/orders/my", { headers: { Authorization: "Bearer invalid" } });
  assert.equal(checkoutBlocked.response.status, 429);
  assert.equal(checkoutBlocked.body.code, "RATE_LIMIT_EXCEEDED");

  resetRateLimitStore();

  // general: 120 allowed, 121st blocked
  for (let index = 0; index < 120; index += 1) {
    const { response } = await fetchJson("/api/products");
    assert.equal(response.status, 200);
  }
  const generalBlocked = await fetchJson("/api/products");
  assert.equal(generalBlocked.response.status, 429);
  assert.equal(generalBlocked.body.code, "RATE_LIMIT_EXCEEDED");
});

/* --------------------------------------------------------------------------
   3. IDOR / ownership enforcement
   -------------------------------------------------------------------------- */
test("phase80: ownership helper matches id, email and verified admin only", () => {
  const order = { id: "o1", userId: OWNER_ID, customerEmail: OWNER_EMAIL };
  assert.equal(canAccessOrderResource({ id: OWNER_ID, email: OWNER_EMAIL, role: "customer" }, order), true);
  assert.equal(canAccessOrderResource({ id: OTHER_ID, email: OTHER_EMAIL, role: "customer" }, order), false);
  assert.equal(canAccessOrderResource({ id: "someone", email: OWNER_EMAIL.toUpperCase(), role: "customer" }, order), true);
  assert.equal(canAccessOrderResource({ id: ADMIN_ID, email: "admin@x", role: "admin" }, order), true);
  assert.equal(canAccessOrderResource({ id: "...", email: "", role: "customer" }, { id: "o2", userId: OWNER_ID }), false);
  assert.equal(canAccessOrderResource(null, order), false);

  assert.equal(
    findForeignIdentityClaim({ user: { id: OWNER_ID }, body: { userId: OTHER_ID }, query: {} }),
    OTHER_ID
  );
  assert.equal(
    findForeignIdentityClaim({ user: { id: OWNER_ID }, body: { userId: OWNER_ID }, query: {} }),
    ""
  );
});

test("phase80: cross-user order and invoice reads are blocked with FORBIDDEN_RESOURCE_ACCESS", async () => {
  const ownerRead = await fetchJson(`/api/orders/${ORDER_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(ownerRead.response.status, 200);
  assert.equal(ownerRead.body.id, ORDER_ID);

  const foreignRead = await fetchJson(`/api/orders/${ORDER_ID}`, { headers: authHeaders(OTHER_ID) });
  assert.equal(foreignRead.response.status, 403);
  assert.equal(foreignRead.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const ownerInvoice = await fetchJson(`/api/invoices/${ORDER_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(ownerInvoice.response.status, 200);
  assert.equal(ownerInvoice.body.invoice.id, `INV-${ORDER_ID}`);
  assert.equal(ownerInvoice.body.invoice.total, 1179);
  assert.match(String(ownerInvoice.response.headers.get("cache-control") || ""), /no-store/);

  const foreignInvoice = await fetchJson(`/api/invoices/INV-${ORDER_ID}`, { headers: authHeaders(OTHER_ID) });
  assert.equal(foreignInvoice.response.status, 403);
  assert.equal(foreignInvoice.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const adminInvoice = await fetchJson(`/api/invoices/${ORDER_ID}`, { headers: authHeaders(ADMIN_ID) });
  assert.equal(adminInvoice.response.status, 200);

  const anonymous = await fetchJson(`/api/invoices/${ORDER_ID}`);
  assert.equal(anonymous.response.status, 401);

  const summary = buildInvoiceSummary(fixtureDb.orders[0]);
  assert.equal(summary.id, `INV-${ORDER_ID}`);
});

test("phase80: profile updates cannot target another account", async () => {
  const response = await fetch(`${baseUrl}/api/auth/profile`, {
    method: "PATCH",
    headers: authHeaders(OWNER_ID, { "Content-Type": "application/json" }),
    body: JSON.stringify({ userId: OTHER_ID, name: "Hijack", email: OWNER_EMAIL, mobile: "+919800000801", address: "x" })
  });
  assert.equal(response.status, 403);
  assert.equal((await response.json()).code, "FORBIDDEN_RESOURCE_ACCESS");
});

/* --------------------------------------------------------------------------
   4. Open-redirect protection
   -------------------------------------------------------------------------- */
test("phase80: safe redirects allow internal paths only", () => {
  const allowed = [
    "/",
    "/products.html",
    "/checkout.html?step=payment",
    "index.html",
    "product-detail.html?id=em-1&ref=home",
    "/account.html#orders"
  ];
  allowed.forEach((target) => {
    assert.equal(isSafeRedirectTarget(target), true, `${target} must be allowed`);
    assert.equal(sanitizeRedirectTarget(target), target);
  });

  const blocked = [
    "https://evil.example",
    "http://evil.example/path",
    "//evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "javascript%3Aalert(1)",
    "data:text/html,<script>alert(1)</script>",
    "%2F%2Fevil.example",
    "vbscript:msgbox(1)",
    "/products.html%0d%0aLocation:https://evil.example"
  ];
  blocked.forEach((target) => {
    assert.equal(isSafeRedirectTarget(target), false, `${target} must be rejected`);
    assert.equal(sanitizeRedirectTarget(target), "/");
    assert.equal(sanitizeRedirectTarget(target, "/index.html"), "/index.html");
  });
});

test("phase80: backend redirect-check refuses external targets", async () => {
  const safe = await fetchJson("/api/auth/redirect-check?next=%2Fproducts.html");
  assert.equal(safe.response.status, 200);
  assert.equal(safe.body.safe, true);
  assert.equal(safe.body.target, "/products.html");

  const unsafe = await fetchJson("/api/auth/redirect-check?next=https%3A%2F%2Fevil.example");
  assert.equal(unsafe.body.safe, false);
  assert.equal(unsafe.body.target, "/");

  const protocolRelative = await fetchJson("/api/auth/redirect-check?redirect=%2F%2Fevil.example");
  assert.equal(protocolRelative.body.safe, false);
});

test("phase80: browser safe-redirect validator mirrors the backend", () => {
  const browserValidator = require(path.join(__dirname, "..", "..", "safe-redirect.js"));
  assert.equal(browserValidator.isSafeRedirectTarget("/products.html"), true);
  assert.equal(browserValidator.isSafeRedirectTarget("checkout.html?step=payment"), true);
  assert.equal(browserValidator.isSafeRedirectTarget("https://evil.example"), false);
  assert.equal(browserValidator.isSafeRedirectTarget("//evil.example"), false);
  assert.equal(browserValidator.isSafeRedirectTarget("%2F%2Fevil.example"), false);
  assert.equal(browserValidator.isSafeRedirectTarget("javascript:alert(1)"), false);
  assert.equal(browserValidator.sanitizeRedirectTarget("javascript:alert(1)"), "index.html");

  const authSource = fs.readFileSync(path.join(__dirname, "..", "..", "auth.js"), "utf8");
  assert.match(authSource, /ElectroMartSafeRedirect/);
  const socialSource = fs.readFileSync(path.join(__dirname, "..", "..", "auth-social.js"), "utf8");
  assert.match(socialSource, /ElectroMartSafeRedirect/);
  const authHtml = fs.readFileSync(path.join(__dirname, "..", "..", "auth.html"), "utf8");
  assert.ok(authHtml.includes('src="safe-redirect.js"'));
});

/* --------------------------------------------------------------------------
   5. Razorpay webhook signature + replay guard
   -------------------------------------------------------------------------- */
function signWebhookBody(rawBody) {
  return crypto.createHmac("sha256", WEBHOOK_SECRET).update(rawBody).digest("hex");
}

function webhookBody(eventId) {
  return JSON.stringify({
    event: "payment.captured",
    id: eventId,
    created_at: 1766000000,
    payload: {
      payment: {
        entity: {
          id: "pay_phase80_unknown",
          order_id: "order_phase80_unknown",
          amount: 117900,
          currency: "INR",
          status: "captured",
          created_at: 1766000000
        }
      }
    }
  });
}

async function postWebhook(rawBody, headers = {}) {
  const response = await fetch(`${baseUrl}/api/payments/webhooks/razorpay`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: rawBody
  });
  const text = await response.text();
  return { response, body: text ? JSON.parse(text) : null };
}

test("phase80: webhook rejects a missing or forged signature", async () => {
  // The handler takes the write lock itself, so the global lock must bypass
  // this path or the two acquisitions deadlock the delivery.
  const { shouldBypassGlobalWriteLock } = require("../src/middleware/writeLockMiddleware");
  assert.equal(shouldBypassGlobalWriteLock("POST", "/api/payments/webhooks/razorpay"), true);
  assert.equal(shouldBypassGlobalWriteLock("POST", "/api/payments/webhooks/razorpay/"), true);

  const rawBody = webhookBody("evt_phase80_bad");
  const missing = await postWebhook(rawBody);
  assert.equal(missing.response.status, 400);
  assert.equal(missing.body.code, "WEBHOOK_SIGNATURE_INVALID");

  const forged = await postWebhook(rawBody, { "x-razorpay-signature": "deadbeef" });
  assert.equal(forged.response.status, 400);
  assert.equal(forged.body.code, "WEBHOOK_SIGNATURE_INVALID");
});

test("phase80: webhook rejects duplicate event ids and replayed payloads", async () => {
  const rawBody = webhookBody("evt_phase80_replay_1");
  const signature = signWebhookBody(rawBody);

  const first = await postWebhook(rawBody, {
    "x-razorpay-signature": signature,
    "x-razorpay-event-id": "evt_phase80_replay_1"
  });
  assert.equal(first.response.status, 202);
  assert.equal(first.body.skipped, true);

  const duplicateId = await postWebhook(rawBody, {
    "x-razorpay-signature": signature,
    "x-razorpay-event-id": "evt_phase80_replay_1"
  });
  assert.equal(duplicateId.response.status, 409);
  assert.equal(duplicateId.body.code, "WEBHOOK_REPLAY_DETECTED");

  // Same signed body, rotated event id -> still a replay.
  const replayedPayload = await postWebhook(rawBody, {
    "x-razorpay-signature": signature,
    "x-razorpay-event-id": "evt_phase80_replay_2"
  });
  assert.equal(replayedPayload.response.status, 409);
  assert.equal(replayedPayload.body.code, "WEBHOOK_REPLAY_DETECTED");

  const tracked = (fixtureDb.paymentWebhookEvents || []).find((entry) => entry.id === "evt_phase80_replay_1");
  assert.ok(tracked, "the first delivery must be recorded for forensics");
  assert.ok(Number(tracked.duplicateCount) >= 1);
});

/* --------------------------------------------------------------------------
   6. Documentation gate
   -------------------------------------------------------------------------- */
test("phase80: go-live checklist documents post-launch cyber defence", () => {
  const checklist = fs.readFileSync(path.join(__dirname, "..", "..", "GO_LIVE_CHECKLIST.md"), "utf8");
  assert.match(checklist, /## 18\./);
  assert.match(checklist, /Content-Security-Policy/);
  assert.match(checklist, /RATE_LIMIT_EXCEEDED/);
  assert.match(checklist, /FORBIDDEN_RESOURCE_ACCESS/);
  assert.match(checklist, /WEBHOOK_REPLAY_DETECTED/);
  assert.match(checklist, /open redirect/i);
});
