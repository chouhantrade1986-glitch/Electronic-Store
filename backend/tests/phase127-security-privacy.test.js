/* ==========================================================================
   ElectroMart - Phase 127 Security Perimeter, Privacy & Compliance suite
   --------------------------------------------------------------------------
   Locks the Phase 127 contract:

     1. Public seller onboarding uses unguessable IDs, capability tokens,
        masked DTOs, leak-safe duplicate responses and route-specific limits.
     2. Admin logistics reads/simulators require a 2FA admin session.
     3. trust proxy / client-IP resolution is bounded against XFF spoofing.
     4. Rate-limit stores are key-capped and onboarding/telemetry profiles exist.
     5. Oversized bodies answer 413; raw-body UTF-8 copying is webhook-only.
     6. `/api/metrics` is admin-only; health/config disclosure is trimmed.
     7. Sanitizer depth >= 12 and the blanket `state` bypass are closed.
     8. CSP removes `unsafe-inline` from style-src via hashed inline styles.
     9. Production/staging reject GSTIN_PROVIDER=simulated in env policy and
        fail closed in both onboarding and B2B GSTIN verification.
    10. A controlled non-destructive remediation runbook is published.

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { once } = require("node:events");

const OWNER_ID = "phase127-owner";
const OWNER_EMAIL = "owner.phase127@electromart.test";
const ADMIN_ID = "phase127-admin";
const ADMIN_EMAIL = "admin.phase127@electromart.test";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase127-jwt-secret-2026-abcdefghijklmnop",
  PII_ENCRYPTION_KEY: "phase127-pii-key-2026-abcdefghijklmnop",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart.in",
  PUBLIC_API_BASE_URL: "https://electromart.in/api",
  CORS_ALLOWED_ORIGINS: "https://electromart.in",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase127abcdef",
  RAZORPAY_KEY_SECRET: "phase127-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase127-razorpay-webhook-secret-2026",
  GSTIN_PROVIDER: "cleartax",
  GSTIN_API_KEY: "phase127-cleartax-api-key-2026",
  OTP_HASH_PEPPER: "phase127-otp-pepper-2026-abcdefghijkl",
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
        name: "Phase 127 Owner",
        email: OWNER_EMAIL,
        mobile: "+919800001271",
        role: "customer",
        sessionVersion: 1,
        security: {},
        authActivity: [],
        createdAt: "2024-01-01T00:00:00.000Z"
      },
      {
        id: ADMIN_ID,
        name: "Phase 127 Admin",
        email: ADMIN_EMAIL,
        mobile: "+919800001272",
        role: "admin",
        sessionVersion: 1,
        security: {},
        authActivity: [],
        createdAt: "2024-01-01T00:00:00.000Z"
      }
    ],
    products: [],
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
    sellerApplications: []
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
const { validateRuntimeEnvPolicy } = require("../src/lib/envPolicy");
const {
  verifyGstin,
  isGstinVerificationAvailable
} = require("../src/lib/gstinVerification");
const {
  buildContentSecurityPolicy
} = require("../src/middleware/securityHeaders");
const {
  createMemoryRateLimiter,
  resolveClientIp,
  resolveTrustProxyHops
} = require("../src/middleware/rateLimitMiddleware");
const {
  RATE_LIMIT_PROFILES,
  SlidingWindowStore,
  resetRateLimitStore
} = require("../src/middleware/rateLimiter");
const {
  isPreservedField,
  sanitizeValue
} = require("../src/middleware/sanitize");
const {
  buildPublicHealthSnapshot
} = require("../src/lib/runtimeHealth");
const {
  shouldCaptureRawBody
} = require("../src/server");

const app = createApp();
let server;
let baseUrl = "";

function tokenFor(userId, options = {}) {
  const user = fixtureDb.users.find((item) => item.id === userId);
  return signToken(user, options);
}

function authHeaders(userId, extra = {}, tokenOptions = {}) {
  return { Authorization: `Bearer ${tokenFor(userId, tokenOptions)}`, ...extra };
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

function sellerPayload(overrides = {}) {
  return {
    legalName: "Sahyadri Electronics Private Limited",
    brandName: "Sahyadri Tech",
    email: "seller.phase127@sahyadritech.in",
    phone: "9876501271",
    category: "electronics",
    gstin: "27AAPFU0939F1ZV",
    pan: "AAPFU0939F",
    ifsc: "HDFC0001234",
    bankAccountName: "Sahyadri Electronics Private Limited",
    bankAccountNumber: "50100123456789",
    pincode: "411001",
    state: "Maharashtra",
    city: "Pune",
    termsAccepted: true,
    ...overrides
  };
}

function postJson(urlPath, payload, headers = {}) {
  return fetchJson(urlPath, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload)
  });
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
   1. Seller onboarding: IDs, capability token, masked DTO, duplicate safety
   -------------------------------------------------------------------------- */
test("phase127: seller onboarding uses unguessable IDs, capability token and masked DTOs", async () => {
  const payload = sellerPayload();
  const created = await postJson("/api/seller/onboarding", payload);
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.ok, true);

  const applicationView = created.body.application;
  const capabilityToken = created.body.capabilityToken;
  assert.match(String(applicationView.id), /^EM-SELLER-[0-9a-f-]{36}$/i);
  assert.match(String(capabilityToken), /^[0-9a-f]{64}$/i);
  assert.equal(applicationView.id.includes(String(Date.now()).slice(0, 8)), false);

  const viewText = JSON.stringify(applicationView);
  [
    payload.email,
    payload.phone,
    payload.gstin,
    payload.pan,
    payload.ifsc,
    payload.bankAccountNumber,
    capabilityToken
  ].forEach((secret) => {
    assert.equal(viewText.includes(secret), false, `view must not leak ${secret}`);
  });
  assert.ok(applicationView.bankAccountMasked.endsWith("6789"));
  assert.ok(applicationView.emailMasked || applicationView.email.includes("*"));
  assert.ok(applicationView.gstinMasked || applicationView.gstin.includes("*"));
  assert.ok(applicationView.panMasked || applicationView.pan.includes("*"));
  assert.ok(applicationView.ifscMasked || applicationView.ifsc.includes("*"));

  const stored = fixtureDb.sellerApplications.find((item) => item.id === applicationView.id);
  assert.ok(stored, "application must be persisted");
  assert.equal(JSON.stringify(stored).includes(capabilityToken), false, "only a capability token hash may be stored");
  assert.ok(stored.capabilityTokenHash, "capability token hash must be stored");
  assert.notEqual(stored.capabilityTokenHash, capabilityToken);

  const missingToken = await fetchJson(`/api/seller/onboarding/${applicationView.id}`);
  assert.equal(missingToken.response.status, 404);
  assert.equal(missingToken.body.ok, false);

  const wrongToken = await fetchJson(`/api/seller/onboarding/${applicationView.id}`, {
    headers: { "x-seller-capability-token": "0".repeat(64) }
  });
  assert.equal(wrongToken.response.status, 404);
  assert.deepEqual(wrongToken.body, missingToken.body, "unknown ID and bad token must be indistinguishable");

  const lookup = await fetchJson(`/api/seller/onboarding/${applicationView.id}`, {
    headers: { "x-seller-capability-token": capabilityToken }
  });
  assert.equal(lookup.response.status, 200);
  assert.equal(lookup.body.ok, true);
  const lookupText = JSON.stringify(lookup.body);
  [payload.email, payload.phone, payload.gstin, payload.pan, payload.ifsc, payload.bankAccountNumber].forEach((secret) => {
    assert.equal(lookupText.includes(secret), false, `status lookup must mask ${secret}`);
  });
});

test("phase127: duplicate seller onboarding responses are generic and non-enumerating", async () => {
  const duplicateByPan = await postJson("/api/seller/onboarding", sellerPayload({
    email: "another.seller.phase127@sahyadritech.in",
    phone: "9876501272"
  }));
  assert.equal(duplicateByPan.response.status, 409);
  assert.equal(duplicateByPan.body.ok, false);
  assert.equal(duplicateByPan.body.code, "SELLER_APPLICATION_CONFLICT");
  const serialized = JSON.stringify(duplicateByPan.body);
  assert.equal(serialized.includes("GSTIN"), false);
  assert.equal(serialized.includes("PAN"), false);
  assert.equal(serialized.includes("27AAPFU0939F1ZV"), false);
  assert.equal(duplicateByPan.body.message, "Unable to submit seller application with the provided details. Please verify your information or contact support.");
});

test("phase127: admin logistics routes require a 2FA admin session", async () => {
  const noMfa = await fetchJson("/api/admin/logistics/config", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(noMfa.response.status, 403);
  assert.equal(noMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const sellersNoMfa = await fetchJson("/api/admin/logistics/sellers", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(sellersNoMfa.response.status, 403);
  assert.equal(sellersNoMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const simulateNoMfa = await postJson("/api/admin/logistics/simulate", { pincode: "110001" }, authHeaders(ADMIN_ID));
  assert.equal(simulateNoMfa.response.status, 403);
  assert.equal(simulateNoMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const mfaHeaders = authHeaders(ADMIN_ID, {}, { adminTwoFactorVerified: true });
  const configWithMfa = await fetchJson("/api/admin/logistics/config", { headers: mfaHeaders });
  assert.equal(configWithMfa.response.status, 200);
  assert.equal(configWithMfa.body.ok, true);

  const sellersWithMfa = await fetchJson("/api/admin/logistics/sellers", { headers: mfaHeaders });
  assert.equal(sellersWithMfa.response.status, 200);
  assert.equal(sellersWithMfa.body.count >= 1, true);
  const sellerListText = JSON.stringify(sellersWithMfa.body);
  assert.equal(sellerListText.includes("27AAPFU0939F1ZV"), false);
  assert.equal(sellerListText.includes("seller.phase127@sahyadritech.in"), false);
});

/* --------------------------------------------------------------------------
   2. Client IP trust boundary and bounded rate-limit storage
   -------------------------------------------------------------------------- */
test("phase127: XFF spoofing cannot override the bounded trusted-hop client IP", () => {
  assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: "1" }), 1);
  assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: "99" }), 5);
  assert.equal(resolveTrustProxyHops({ TRUST_PROXY_HOPS: "invalid" }), 1);

  const request = {
    app: { get: () => 1 },
    headers: { "x-forwarded-for": "198.51.100.77, 203.0.113.9" },
    ip: "203.0.113.9",
    socket: { remoteAddress: "10.0.0.1" }
  };
  assert.equal(resolveClientIp(request, { trustedProxyHops: 1 }), "203.0.113.9");

  const singleHopSpoof = resolveClientIp({
    app: { get: () => 2 },
    headers: { "x-forwarded-for": "198.51.100.77, 203.0.113.9, 10.0.0.1" },
    ip: "203.0.113.9",
    socket: { remoteAddress: "10.0.0.1" }
  }, { trustedProxyHops: 2 });
  assert.equal(singleHopSpoof, "203.0.113.9");

  const garbage = resolveClientIp({
    app: { get: () => 1 },
    headers: { "x-forwarded-for": "<script>alert(1)</script>" },
    ip: "10.0.0.1",
    socket: { remoteAddress: "10.0.0.1" }
  }, { trustedProxyHops: 1 });
  assert.equal(garbage, "10.0.0.1");
});

test("phase127: rate-limit storage is key-capped and exposes strict route profiles", () => {
  assert.ok(RATE_LIMIT_PROFILES.telemetry, "telemetry profile must exist");
  assert.ok(RATE_LIMIT_PROFILES.onboarding, "onboarding profile must exist");
  assert.ok(RATE_LIMIT_PROFILES.telemetry.max < RATE_LIMIT_PROFILES.general.max);
  assert.ok(RATE_LIMIT_PROFILES.onboarding.max <= 10);
  assert.ok(RATE_LIMIT_PROFILES.onboarding.windowMs >= 15 * 60 * 1000);

  const oversized = new SlidingWindowStore({ maxKeys: 10_000_000 });
  assert.ok(oversized.maxKeys <= 50_000, "store cap must itself be bounded");
  const store = new SlidingWindowStore({ maxKeys: 100 });
  for (let index = 0; index < 500; index += 1) {
    store.hit(`key-${index}`, { windowMs: 60_000, max: 5, now: 1_000 + index });
  }
  assert.ok(store.size() <= 100);

  const limiter = createMemoryRateLimiter({
    namespace: "phase127-bounded",
    windowMs: 60_000,
    max: 100,
    maxKeys: 100
  });
  const res = {
    headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status() { return this; },
    json() { return this; }
  };
  for (let index = 0; index < 500; index += 1) {
    const octet = index % 250;
    limiter({ headers: {}, ip: `10.0.${Math.floor(index / 250)}.${octet}` }, res, () => {});
  }
  assert.ok(limiter._store.size <= 100, "in-memory limiter store must stay key-capped");
});

test("phase127: onboarding and telemetry endpoints enforce route-specific rate limits", async () => {
  for (let index = 0; index < RATE_LIMIT_PROFILES.onboarding.max; index += 1) {
    const { response } = await postJson("/api/seller/onboarding", {});
    assert.equal(response.status, 400);
  }
  const blocked = await postJson("/api/seller/onboarding", {});
  assert.equal(blocked.response.status, 429);
  assert.equal(blocked.body.code, "RATE_LIMIT_EXCEEDED");

  resetRateLimitStore();
  for (let index = 0; index < RATE_LIMIT_PROFILES.telemetry.max; index += 1) {
    const { response } = await postJson("/api/perf/vitals", {});
    assert.equal(response.status, 400);
  }
  const telemetryBlocked = await postJson("/api/perf/vitals", {});
  assert.equal(telemetryBlocked.response.status, 429);
  assert.equal(telemetryBlocked.body.code, "RATE_LIMIT_EXCEEDED");
});

/* --------------------------------------------------------------------------
   3. Body limits, raw-body scope, metrics protection, public disclosure
   -------------------------------------------------------------------------- */
test("phase127: oversized JSON payloads fail closed with 413 and raw-body capture is webhook-only", async () => {
  assert.equal(shouldCaptureRawBody("/api/payments/webhooks/razorpay"), true);
  assert.equal(shouldCaptureRawBody("/api/payments/webhooks/razorpay?x=1"), true);
  assert.equal(shouldCaptureRawBody("/api/logistics/quote"), false);
  assert.equal(shouldCaptureRawBody("/api/seller/onboarding"), false);

  const serverSource = fs.readFileSync(path.join(__dirname, "..", "src", "server.js"), "utf8");
  assert.equal(/128mb/i.test(serverSource), false, "the 128 MB global body limit must be gone");

  const huge = await postJson("/api/logistics/quote", {
    pincode: "110001",
    weightKg: 1,
    orderValue: 500,
    padding: "x".repeat(3 * 1024 * 1024)
  });
  assert.equal(huge.response.status, 413);
  assert.equal(huge.body.message, "Request payload too large");
  assert.equal(JSON.stringify(huge.body).includes("padding"), false);
});

test("phase127: /api/metrics is admin-only and public health/config disclose only safe fields", async () => {
  const anonymousMetrics = await fetchJson("/api/metrics");
  assert.equal(anonymousMetrics.response.status, 401);

  const customerMetrics = await fetchJson("/api/metrics", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(customerMetrics.response.status, 403);

  const adminMetrics = await fetchJson("/api/metrics", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(adminMetrics.response.status, 200);
  assert.match(String(adminMetrics.response.headers.get("cache-control") || ""), /no-store/);

  const health = await fetchJson("/api/health");
  assert.ok([200, 503].includes(health.response.status));
  assert.equal(health.body.ok, true);
  assert.equal(health.body.service, "electromart-backend");
  assert.equal(typeof health.body.memory.rssBytes, "number");
  assert.equal(typeof health.body.catalogCache.entries, "number");
  assert.equal(health.body.dependencies.datastore.healthy, true);
  const healthText = JSON.stringify(health.body);
  assert.equal(healthText.includes(ENV_OVERRIDES.JWT_SECRET), false);
  assert.equal(healthText.includes(ENV_OVERRIDES.PII_ENCRYPTION_KEY), false);
  assert.equal(healthText.includes("sqlite"), false);

  const config = await fetch(`${baseUrl}/api/config.js`);
  assert.equal(config.status, 200);
  const configText = await config.text();
  assert.match(configText, /apiBaseUrl/);
  [
    ENV_OVERRIDES.JWT_SECRET,
    ENV_OVERRIDES.PII_ENCRYPTION_KEY,
    ENV_OVERRIDES.RAZORPAY_KEY_SECRET,
    ENV_OVERRIDES.GSTIN_API_KEY
  ].forEach((secret) => {
    assert.equal(configText.includes(secret), false, `config.js must not leak ${secret}`);
  });

  const trimmed = buildPublicHealthSnapshot({
    ok: true,
    status: "ok",
    service: "electromart-backend",
    timestamp: "2026-12-27T00:00:00.000Z",
    uptimeSeconds: 12,
    storageProvider: "sqlite",
    build: {
      serviceVersion: "1.0.0",
      releaseTag: "v1.0.0",
      commitSha: "abc1234",
      buildTimestamp: "2026-12-27T00:00:00.000Z",
      nodeVersion: "v24.0.0",
      runtimeProfile: "production"
    },
    memory: {
      rssBytes: 1024,
      heapTotalBytes: 2048,
      heapUsedBytes: 512,
      externalBytes: 128,
      arrayBuffersBytes: 64,
      rssMb: 1,
      heapUsedMb: 0.5
    },
    catalogCache: {
      entries: 4,
      hits: 10,
      misses: 2,
      hitRate: 0.8,
      defaultTtlMs: 15000
    },
    coldStart: {
      strategy: "internal-strategy-detail",
      booting: false,
      telemetryPersistenceEnabled: true,
      sqliteDurabilityChecked: true
    },
    dependencies: {
      datastore: {
        healthy: true,
        provider: "sqlite",
        sqlite: { path: "C:/private/electromart.sqlite" },
        summary: { users: 3, products: 2 }
      },
      auth: { healthy: true, error: "JWT_SECRET internal details" },
      schedulers: {
        orderReservation: { healthy: true, lastRunAt: "2026-12-27T00:00:00.000Z" },
        phoneVerification: { healthy: true, lastRunAt: "2026-12-27T00:00:00.000Z" }
      },
      integrations: {
        razorpay: { provider: "razorpay", enabled: true, keyId: "rzp_secret_key" },
        drive: { configured: false },
        twilio: { sms: { configured: true, mode: "configured" }, whatsapp: { configured: false, mode: "disabled" } }
      },
      telemetry: { enabled: true, path: "C:/private/telemetry-state.json", ok: true },
      notifications: { queueAvailable: true, queue: { pending: 2 } }
    }
  });
  assert.equal(trimmed.ok, true);
  assert.equal(trimmed.memory.rssBytes, 1024);
  assert.equal(trimmed.catalogCache.entries, 4);
  assert.equal(trimmed.dependencies.datastore.healthy, true);
  const trimmedText = JSON.stringify(trimmed);
  [
    "C:/private",
    "electromart.sqlite",
    "telemetry-state.json",
    "JWT_SECRET internal",
    "rzp_secret_key",
    "lastRunAt",
    "internal-strategy-detail",
    "summary",
    "notifications"
  ].forEach((forbidden) => {
    assert.equal(trimmedText.includes(forbidden), false, `health disclosure must trim ${forbidden}`);
  });
});

/* --------------------------------------------------------------------------
   4. Sanitizer depth/state bypasses and CSP unsafe-inline reduction
   -------------------------------------------------------------------------- */
test("phase127: sanitizer closes depth-limit and blanket state-key bypasses", () => {
  assert.equal(isPreservedField("state"), false);
  assert.equal(isPreservedField("password"), true);
  assert.equal(isPreservedField("otpCode"), true);

  const statePayload = sanitizeValue({
    state: "<script>alert(1)</script>Maharashtra"
  });
  assert.equal(/<script/i.test(JSON.stringify(statePayload)), false);
  assert.match(String(statePayload.state), /Maharashtra/);

  let deep = { leaf: "<script>alert(1)</script>payload" };
  for (let index = 0; index < 20; index += 1) {
    deep = { nested: deep };
  }
  const sanitizedDeep = sanitizeValue(deep);
  const serialized = JSON.stringify(sanitizedDeep);
  assert.equal(/<script/i.test(serialized), false, "deep payloads must never bypass sanitization");
  assert.equal(serialized.includes("<"), false);
});

test("phase127: CSP drops style-src unsafe-inline by hashing shipped inline styles", () => {
  const csp = buildContentSecurityPolicy({ NODE_ENV: "production", APP_RUNTIME_ENV: "production" });
  assert.doesNotMatch(csp, /style-src [^;]*'unsafe-inline'/);
  assert.match(csp, /style-src [^;]*'sha256-/);
  assert.match(csp, /style-src [^;]*https:\/\/fonts\.googleapis\.com/);
  assert.doesNotMatch(csp, /script-src [^;]*'unsafe-inline'/);
  assert.match(csp, /script-src [^;]*'sha256-/);
  assert.match(csp, /script-src-attr 'unsafe-inline'/);
  assert.match(csp, /style-src-attr 'unsafe-inline'/);
});

/* --------------------------------------------------------------------------
   5. GSTIN provider policy in staging/production
   -------------------------------------------------------------------------- */
function strictEnv(overrides = {}) {
  return {
    ...ENV_OVERRIDES,
    JWT_SECRET: "phase127-strict-jwt-secret-2026-abcdefghijkl",
    PII_ENCRYPTION_KEY: "phase127-strict-pii-key-2026-abcdefghijkl",
    APP_RUNTIME_ENV: "production",
    ...overrides
  };
}

test("phase127: env policy rejects GSTIN_PROVIDER=simulated in staging and production", () => {
  const productionSimulated = validateRuntimeEnvPolicy(strictEnv({ GSTIN_PROVIDER: "simulated" }));
  assert.equal(productionSimulated.ok, false);
  assert.ok(productionSimulated.errors.some((message) => /GSTIN_PROVIDER=simulated/.test(message)));

  const stagingSimulated = validateRuntimeEnvPolicy(strictEnv({
    APP_RUNTIME_ENV: "staging",
    GSTIN_PROVIDER: "simulated"
  }));
  assert.equal(stagingSimulated.ok, false);
  assert.ok(stagingSimulated.errors.some((message) => /GSTIN_PROVIDER=simulated/.test(message)));

  const productionClearTax = validateRuntimeEnvPolicy(strictEnv({ GSTIN_PROVIDER: "cleartax" }));
  assert.equal(productionClearTax.ok, true, JSON.stringify(productionClearTax.errors));

  const productionUnset = validateRuntimeEnvPolicy(strictEnv({ GSTIN_PROVIDER: "" }));
  assert.equal(productionUnset.ok, true, JSON.stringify(productionUnset.errors));

  const localSimulated = validateRuntimeEnvPolicy(strictEnv({
    APP_RUNTIME_ENV: "local",
    NODE_ENV: "test",
    GSTIN_PROVIDER: "simulated"
  }));
  assert.equal(localSimulated.ok, true, JSON.stringify(localSimulated.errors));

  const invalidProvider = validateRuntimeEnvPolicy(strictEnv({ GSTIN_PROVIDER: "manual-bypass" }));
  assert.equal(invalidProvider.ok, false);
  assert.ok(invalidProvider.errors.some((message) => /GSTIN_PROVIDER must be one of/.test(message)));
});

test("phase127: production GSTIN verification and seller onboarding fail closed on simulated provider", async () => {
  const envSnapshot = {};
  ["APP_RUNTIME_ENV", "NODE_ENV", "GSTIN_PROVIDER"].forEach((key) => {
    envSnapshot[key] = process.env[key];
  });

  try {
    process.env.APP_RUNTIME_ENV = "production";
    process.env.NODE_ENV = "test";
    process.env.GSTIN_PROVIDER = "simulated";

    assert.equal(isGstinVerificationAvailable(), false);
    const verified = await verifyGstin("27ABCDE1234F1Z5");
    assert.equal(verified.ok, false);
    assert.equal(verified.status, "verification_unavailable");
    assert.equal(verified.provider, "simulated");

    const onboarding = await postJson("/api/seller/onboarding", sellerPayload({
      gstin: "29AABCS1429B1Z5",
      pan: "AABCS1429B",
      email: "blocked.phase127@sahyadritech.in",
      phone: "9876501273"
    }));
    assert.equal(onboarding.response.status, 503);
    assert.equal(onboarding.body.ok, false);
    assert.equal(onboarding.body.code, "GSTIN_PROVIDER_UNAVAILABLE");

    process.env.GSTIN_PROVIDER = "cleartax";
    assert.equal(isGstinVerificationAvailable(), true);
  } finally {
    Object.entries(envSnapshot).forEach(([key, value]) => {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
  }
});

/* --------------------------------------------------------------------------
   6. Controlled remediation runbook
   -------------------------------------------------------------------------- */
test("phase127: tracked protected-file and secret remediation runbook is documented", () => {
  const runbookPath = path.join(__dirname, "..", "..", "docs", "PHASE-127-SECURITY-REMEDIATION-RUNBOOK.md");
  const runbook = fs.readFileSync(runbookPath, "utf8");
  assert.match(runbook, /backend\/src\/data\/db\.json/);
  assert.match(runbook, /backend\/\.env/);
  assert.match(runbook, /opencode\.json/);
  assert.match(runbook, /openconfig\.json/);
  assert.match(runbook, /rotate/i);
  assert.match(runbook, /git rm --cached/i);
  assert.match(runbook, /history/i);
  assert.match(runbook, /non-destructive|without modifying/i);
  assert.match(runbook, /stash/i);
});
