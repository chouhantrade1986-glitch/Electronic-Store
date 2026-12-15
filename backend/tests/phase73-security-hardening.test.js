/* ==========================================================================
   ElectroMart — Phase 73 pre-launch security hardening (backend contracts)
   --------------------------------------------------------------------------
   Covers the four server-side guarantees:

     1. Browser security headers + strict origin allowlist
     2. Seller Central brute-force lockout, step-up 2FA, security audit trail
     3. Server-only order pricing with PRICE_TAMPER_DETECTED and the ₹99
        Express delivery fee
     4. Recursive request-body XSS sanitisation that preserves secrets
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const { once } = require("node:events");

const securityHeaders = require("../src/middleware/securityHeaders");
const sanitize = require("../src/middleware/sanitize");
const adminSecurity = require("../src/lib/adminSecurity");
const priceIntegrity = require("../src/lib/priceIntegrity");
const {
  BASE_SHIPPING_CHARGE,
  buildOrderPricing
} = require("../src/lib/orderCommerce");

const ADMIN_EMAIL = "admin.security@electromart.test";
const ADMIN_PASSWORD = "Adm1n#Secure!2026";
const ADMIN_MOBILE = "+919812345001";

function productionEnv(extra = {}) {
  return { NODE_ENV: "production", ...extra };
}

/* --------------------------------------------------------------------------
   1. Security headers + strict origin allowlist
   -------------------------------------------------------------------------- */
test("Phase 73 stamps the international browser security header baseline", () => {
  const headers = securityHeaders.buildSecurityHeaders(productionEnv());
  assert.equal(headers["X-Frame-Options"], "DENY");
  assert.equal(headers["X-Content-Type-Options"], "nosniff");
  assert.equal(headers["Referrer-Policy"], "strict-origin-when-cross-origin");
  assert.match(headers["Permissions-Policy"], /camera=\(\)/);
  assert.match(headers["Permissions-Policy"], /microphone=\(\)/);
  assert.match(headers["Permissions-Policy"], /geolocation=\(\)/);
  assert.match(headers["Permissions-Policy"], /payment=\(self\)/);
  assert.equal(headers["Cross-Origin-Opener-Policy"], "same-origin");
  assert.equal(headers["X-Permitted-Cross-Domain-Policies"], "none");
  assert.match(headers["Strict-Transport-Security"], /max-age=31536000; includeSubDomains; preload/);
});

test("Phase 73 never pins localhost to HTTPS (HSTS is production-only)", () => {
  const local = securityHeaders.buildSecurityHeaders({ NODE_ENV: "development" });
  assert.equal("Strict-Transport-Security" in local, false);
  const implicit = securityHeaders.buildSecurityHeaders({});
  assert.equal("Strict-Transport-Security" in implicit, false);
  const staging = securityHeaders.buildSecurityHeaders({ APP_RUNTIME_ENV: "staging" });
  assert.match(staging["Strict-Transport-Security"], /max-age=31536000/);
});

test("Phase 73 origin allowlist is strict in production and developer-friendly locally", () => {
  const production = securityHeaders.buildStrictOriginAllowlist(productionEnv());
  assert.ok(production.includes("https://electromart.in"));
  assert.ok(production.includes("https://www.electromart.in"));
  assert.ok(!production.includes("http://127.0.0.1:5500"));

  const configured = securityHeaders.buildStrictOriginAllowlist(productionEnv({
    PUBLIC_STORE_BASE_URL: "https://shop.electromart.in",
    PUBLIC_API_BASE_URL: "https://api.electromart.in",
    CORS_ALLOWED_ORIGINS: "https://seller.electromart.in,https://ops.electromart.in/path"
  }));
  assert.ok(configured.includes("https://shop.electromart.in"));
  assert.ok(configured.includes("https://api.electromart.in"));
  assert.ok(configured.includes("https://seller.electromart.in"));
  assert.ok(configured.includes("https://ops.electromart.in"));

  const local = securityHeaders.buildStrictOriginAllowlist({ NODE_ENV: "development" });
  assert.ok(local.includes("http://127.0.0.1:5500"));
  assert.ok(local.includes("http://localhost:5500"));

  assert.equal(securityHeaders.isOriginAllowed("https://electromart.in", production), true);
  assert.equal(securityHeaders.isOriginAllowed("https://electromart.in.evil.example", production), false);
  assert.equal(securityHeaders.isOriginAllowed("", production), false);
});

test("Phase 73 origin guard blocks unknown origins with 403 CORS_ORIGIN_DENIED", () => {
  const guard = securityHeaders.enforceOriginAllowlist(productionEnv());
  const makeRes = () => {
    const res = {
      statusCode: 200,
      body: null,
      headers: {},
      setHeader(name, value) { res.headers[name] = value; },
      status(code) { res.statusCode = code; return res; },
      json(payload) { res.body = payload; return res; }
    };
    return res;
  };

  let called = false;
  const blocked = makeRes();
  guard({ headers: { origin: "https://phishing.example" } }, blocked, () => { called = true; });
  assert.equal(called, false);
  assert.equal(blocked.statusCode, 403);
  assert.equal(blocked.body.code, "CORS_ORIGIN_DENIED");

  const allowed = makeRes();
  called = false;
  guard({ headers: { origin: "https://www.electromart.in" } }, allowed, () => { called = true; });
  assert.equal(called, true);
  assert.equal(allowed.headers["Access-Control-Allow-Origin"], "https://www.electromart.in");

  const sameOrigin = makeRes();
  called = false;
  guard({ headers: {} }, sameOrigin, () => { called = true; });
  assert.equal(called, true, "requests without an Origin header (server-to-server) must pass");
});

/* --------------------------------------------------------------------------
   2. Seller Central brute-force lockout + 2FA + audit trail
   -------------------------------------------------------------------------- */
test("Phase 73 locks Seller Central after 5 failed passwords for 30 minutes", () => {
  adminSecurity.resetAdminLoginGuard();
  const start = Date.UTC(2026, 11, 15, 9, 0, 0);
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    const result = adminSecurity.registerAdminLoginFailure(ADMIN_EMAIL, { now: start });
    assert.equal(result.locked, false);
    assert.equal(result.attemptsRemaining, 5 - attempt);
  }
  assert.equal(adminSecurity.getAdminLockStatus(ADMIN_EMAIL, { now: start }).locked, false);

  const fifth = adminSecurity.registerAdminLoginFailure(ADMIN_EMAIL.toUpperCase(), { now: start + 500 });
  assert.equal(fifth.locked, true);
  assert.equal(fifth.retryAfterSeconds, 1800);

  const locked = adminSecurity.getAdminLockStatus(ADMIN_EMAIL, { now: start + 500 + 60_000 });
  assert.equal(locked.locked, true);
  assert.equal(locked.retryAfterSeconds, 29 * 60);

  const expired = adminSecurity.getAdminLockStatus(ADMIN_EMAIL, { now: start + adminSecurity.ADMIN_LOCKOUT_MS + 1000 });
  assert.equal(expired.locked, false, "the lockout must expire after 30 minutes");

  adminSecurity.registerAdminLoginFailure(ADMIN_EMAIL, { now: start });
  adminSecurity.clearAdminLoginFailures(ADMIN_EMAIL);
  assert.equal(adminSecurity.getAdminLockStatus(ADMIN_EMAIL, { now: start }).locked, false);
  assert.equal(
    adminSecurity.getAdminLockStatus("someone.else@electromart.test", { now: start }).locked,
    false,
    "lockouts must be scoped per admin identifier"
  );
  adminSecurity.resetAdminLoginGuard();
});

test("Phase 73 security audit trail records events without leaking secrets", () => {
  const db = {};
  adminSecurity.recordSecurityAuditEvent(db, {
    eventKey: "admin_login_failed",
    outcome: "failure",
    identifier: ADMIN_EMAIL,
    ip: "203.0.113.7",
    userAgent: "Mozilla/5.0",
    requestId: "req-1",
    detail: "Attempt 1 of 5."
  });
  const events = adminSecurity.listSecurityAuditEvents(db);
  assert.equal(events.length, 1);
  assert.equal(events[0].eventKey, "admin_login_failed");
  assert.equal(events[0].outcome, "failure");
  assert.equal(events[0].ip, "203.0.113.7");
  assert.match(events[0].createdAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(JSON.stringify(events).includes(ADMIN_PASSWORD), false);
  assert.equal(Object.keys(events[0]).some((key) => /password|otp|token/i.test(key)), false);
  assert.equal(adminSecurity.listSecurityAuditEvents(db, { eventKey: "admin_login_success" }).length, 0);
});

test("Phase 73 /api/auth/admin/login enforces lockout, step-up 2FA and audit logging", async () => {
  const previousDbProvider = process.env.DB_PROVIDER;
  const previousJwtSecret = process.env.JWT_SECRET;
  const previousPiiKey = process.env.PII_ENCRYPTION_KEY;
  process.env.DB_PROVIDER = "json";
  process.env.JWT_SECRET = "phase73-admin-security-test-secret-2026";
  process.env.PII_ENCRYPTION_KEY = "phase73-admin-pii-test-secret-2026-32chars";

  adminSecurity.resetAdminLoginGuard();

  const dbModule = require("../src/lib/db");
  const originalReadDb = dbModule.readDb;
  const originalWriteDb = dbModule.writeDb;
  let fixtureDb = {
    users: [
      {
        id: "admin-user-73",
        name: "ElectroMart Security Admin",
        email: ADMIN_EMAIL,
        mobile: ADMIN_MOBILE,
        role: "admin",
        passwordHash: bcrypt.hashSync(ADMIN_PASSWORD, 10),
        sessionVersion: 1,
        security: {},
        authActivity: []
      },
      {
        id: "customer-user-73",
        name: "Regular Shopper",
        email: "shopper@electromart.test",
        mobile: "+919812345002",
        role: "customer",
        passwordHash: bcrypt.hashSync(ADMIN_PASSWORD, 10),
        sessionVersion: 1,
        security: {},
        authActivity: []
      }
    ],
    authOtpChallenges: [],
    securityAuditLog: [],
    orderNotifications: []
  };
  dbModule.readDb = () => structuredClone(fixtureDb);
  dbModule.writeDb = (nextDb) => {
    fixtureDb = structuredClone(nextDb);
  };

  const express = require("express");
  const authRoutes = require("../src/routes/authRoutes");
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);

  let server;
  try {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const post = (path, body) => fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });

    const missing = await post("/api/auth/admin/login", { emailOrMobile: ADMIN_EMAIL });
    assert.equal(missing.status, 400);

    const nonAdmin = await post("/api/auth/admin/login", {
      emailOrMobile: "shopper@electromart.test",
      password: ADMIN_PASSWORD
    });
    assert.equal(nonAdmin.status, 401);
    assert.equal((await nonAdmin.json()).code, "ADMIN_LOGIN_FAILED");

    const wrongPassword = await post("/api/auth/admin/login", {
      emailOrMobile: ADMIN_EMAIL,
      password: "totally-wrong-password"
    });
    assert.equal(wrongPassword.status, 401);
    const wrongPayload = await wrongPassword.json();
    assert.equal(wrongPayload.code, "ADMIN_LOGIN_FAILED");
    assert.equal(wrongPayload.attemptsRemaining, 4);

    // Four more failures must lock the account for 30 minutes.
    for (let attempt = 2; attempt <= 4; attempt += 1) {
      const response = await post("/api/auth/admin/login", {
        emailOrMobile: ADMIN_EMAIL,
        password: `wrong-password-${attempt}`
      });
      assert.equal(response.status, 401);
    }
    const locking = await post("/api/auth/admin/login", {
      emailOrMobile: ADMIN_EMAIL,
      password: "wrong-password-5"
    });
    assert.equal(locking.status, 423);
    const lockedPayload = await locking.json();
    assert.equal(lockedPayload.code, "ADMIN_LOGIN_LOCKED");
    assert.equal(lockedPayload.retryAfterSeconds, 1800);

    const stillLocked = await post("/api/auth/admin/login", {
      emailOrMobile: ADMIN_EMAIL,
      password: ADMIN_PASSWORD
    });
    assert.equal(stillLocked.status, 423, "a correct password must not bypass an active lockout");

    const auditKeys = fixtureDb.securityAuditLog.map((entry) => entry.eventKey);
    assert.ok(auditKeys.includes("admin_login_failed"));
    assert.ok(auditKeys.includes("admin_login_locked"));
    assert.equal(JSON.stringify(fixtureDb.securityAuditLog).includes(ADMIN_PASSWORD), false);

    // Clear the in-memory lock (a real operator waits 30 minutes) and retry.
    adminSecurity.resetAdminLoginGuard();

    const challenged = await post("/api/auth/admin/login", {
      emailOrMobile: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      otpChannel: "email"
    });
    assert.equal(challenged.status, 428);
    const challengePayload = await challenged.json();
    assert.equal(challengePayload.code, "ADMIN_2FA_REQUIRED");
    assert.match(challengePayload.challengeId, /^[A-Za-z0-9-]{8,}$/);
    assert.match(challengePayload.otpPreview, /^\d{6}$/);
    assert.equal(challengePayload.channel, "email");
    assert.ok(!JSON.stringify(challengePayload).includes("password"));

    const stored = fixtureDb.authOtpChallenges;
    assert.equal(stored.length, 1);
    assert.equal(stored[0].purpose, "admin");
    assert.equal(stored[0].code, undefined, "the plaintext 2FA code must never be persisted");
    assert.match(String(stored[0].codeHash || stored[0].digest || ""), /^[a-f0-9]{64}$/);

    const badCode = await post("/api/auth/admin/login", {
      emailOrMobile: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      otpChannel: "email",
      otpChallengeId: challengePayload.challengeId,
      otpCode: "000000" === challengePayload.otpPreview ? "111111" : "000000"
    });
    assert.equal(badCode.status, 400);
    assert.equal((await badCode.json()).code, "ADMIN_2FA_INVALID");

    const verified = await post("/api/auth/admin/login", {
      emailOrMobile: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      otpChannel: "email",
      otpChallengeId: challengePayload.challengeId,
      otpCode: challengePayload.otpPreview
    });
    assert.equal(verified.status, 200);
    const session = await verified.json();
    assert.match(session.token, /^[\w-]+\.[\w-]+\.[\w-]+$/);
    assert.equal(session.twoFactorVerified, true);
    assert.equal(session.user.role, "admin");
    assert.equal(session.lockoutPolicy.maxFailedAttempts, 5);
    assert.equal(session.lockoutPolicy.lockoutMinutes, 30);

    const successEvents = fixtureDb.securityAuditLog.filter((entry) => entry.eventKey === "admin_login_success");
    assert.equal(successEvents.length, 1);
    assert.equal(successEvents[0].actorEmail, ADMIN_EMAIL);
    assert.ok(fixtureDb.securityAuditLog.some((entry) => entry.eventKey === "admin_2fa_challenged"));
    assert.ok(fixtureDb.securityAuditLog.some((entry) => entry.eventKey === "admin_2fa_failed"));

    // A used challenge must never be replayable.
    const replay = await post("/api/auth/admin/login", {
      emailOrMobile: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      otpChannel: "email",
      otpChallengeId: challengePayload.challengeId,
      otpCode: challengePayload.otpPreview
    });
    assert.equal(replay.status, 409);
    assert.equal((await replay.json()).code, "ADMIN_2FA_INVALID");
  } finally {
    dbModule.readDb = originalReadDb;
    dbModule.writeDb = originalWriteDb;
    adminSecurity.resetAdminLoginGuard();
    if (server) {
      server.close();
      await once(server, "close");
    }
    process.env.DB_PROVIDER = previousDbProvider;
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousJwtSecret;
    if (previousPiiKey === undefined) delete process.env.PII_ENCRYPTION_KEY;
    else process.env.PII_ENCRYPTION_KEY = previousPiiKey;
  }
});

/* --------------------------------------------------------------------------
   3. Server-side price integrity + Express delivery fee
   -------------------------------------------------------------------------- */
test("Phase 73 rejects client-tampered order amounts with PRICE_TAMPER_DETECTED", () => {
  const pricing = {
    items: [{ productId: "sku-1", price: 24999, quantity: 1, lineTotal: 24999, gstRate: 0.18 }],
    subtotal: 24999,
    shipping: BASE_SHIPPING_CHARGE + priceIntegrity.EXPRESS_DELIVERY_FEE,
    expressFee: priceIntegrity.EXPRESS_DELIVERY_FEE,
    tax: 4499.82,
    discount: 2499.9,
    total: 27097.92
  };

  const clean = priceIntegrity.assertServerPricedOrder({
    body: { items: [{ productId: "sku-1", quantity: 1 }], deliverySpeed: "express" },
    pricing
  });
  assert.equal(clean.ok, true);
  assert.deepEqual(clean.mismatches, []);

  const cases = [
    { items: [{ productId: "sku-1", quantity: 1, price: 1 }] },
    { items: [{ productId: "sku-1", quantity: 1, unitPrice: 1 }] },
    { items: [{ productId: "sku-1", quantity: 1, lineTotal: 1 }] },
    { items: [{ productId: "sku-1", quantity: 1 }], subtotal: 1 },
    { items: [{ productId: "sku-1", quantity: 1 }], tax: 0 },
    { items: [{ productId: "sku-1", quantity: 1 }], shipping: 0 },
    { items: [{ productId: "sku-1", quantity: 1 }], discount: 24999 },
    { items: [{ productId: "sku-1", quantity: 1 }], total: 1 },
    { items: [{ productId: "sku-1", quantity: 1 }], grandTotal: 1 }
  ];
  for (const body of cases) {
    const result = priceIntegrity.assertServerPricedOrder({ body, pricing });
    assert.equal(result.ok, false, `tampered payload must be rejected: ${JSON.stringify(body)}`);
    assert.equal(result.code, "PRICE_TAMPER_DETECTED");
    assert.ok(result.mismatches.length >= 1);
    assert.match(result.message, /server-side prices/);
  }

  // Gift-card and wallet tenders are recomputed by the payment-source engine,
  // so a client value is ignored instead of blocking a legitimate order.
  for (const field of priceIntegrity.SERVER_ONLY_AMOUNT_FIELDS) {
    const ignored = priceIntegrity.assertServerPricedOrder({
      body: { items: [{ productId: "sku-1", quantity: 1 }], [field]: 24999 },
      pricing
    });
    assert.equal(ignored.ok, true, `${field} must be ignored, not trusted`);
  }

  const withinTolerance = priceIntegrity.assertServerPricedOrder({
    body: { items: [{ productId: "sku-1", quantity: 1, price: 24999.004 }], total: 27097.921 },
    pricing
  });
  assert.equal(withinTolerance.ok, true, "sub-paisa rounding noise must not be treated as tampering");
});

test("Phase 73 computes the ₹99 Express delivery fee on the server", () => {
  assert.equal(priceIntegrity.EXPRESS_DELIVERY_FEE, 99);
  assert.equal(priceIntegrity.resolveDeliverySpeed({ deliverySpeed: "express" }), "express");
  assert.equal(priceIntegrity.resolveDeliverySpeed({ deliverySpeed: "EXPRESS" }), "express");
  assert.equal(priceIntegrity.resolveDeliverySpeed({ deliverySlot: { speed: "express" } }), "express");
  assert.equal(priceIntegrity.resolveDeliverySpeed({ expressDelivery: true }), "express");
  assert.equal(priceIntegrity.resolveDeliverySpeed({}), "standard");
  assert.equal(priceIntegrity.resolveExpressDeliveryFee({ deliverySpeed: "express" }), 99);
  assert.equal(priceIntegrity.resolveExpressDeliveryFee({}), 0, "legacy payloads keep the standard charge");

  const products = [{ id: "sku-1", name: "ElectroMart UltraBook 14", price: 24999, stock: 10, gstRate: 0.18 }];
  const standard = buildOrderPricing([{ productId: "sku-1", quantity: 1 }], products, {});
  const express = buildOrderPricing([{ productId: "sku-1", quantity: 1 }], products, { expressFee: 99 });
  assert.equal(standard.ok, true);
  assert.equal(express.ok, true);
  assert.equal(standard.expressFee, 0);
  assert.equal(express.expressFee, 99);
  assert.equal(express.shipping - standard.shipping, 99, "Express delivery must add exactly ₹99 to shipping");
  assert.equal(express.total - standard.total, 99);
  assert.equal(standard.shipping, BASE_SHIPPING_CHARGE);
});

test("Phase 73 POST /api/orders refuses tampered totals before inventory or money moves", async () => {
  const previousDbProvider = process.env.DB_PROVIDER;
  const previousJwtSecret = process.env.JWT_SECRET;
  const previousPiiKey = process.env.PII_ENCRYPTION_KEY;
  process.env.DB_PROVIDER = "json";
  process.env.JWT_SECRET = "phase73-order-pricing-test-secret-2026";
  process.env.PII_ENCRYPTION_KEY = "phase73-order-pii-test-secret-2026-32chars";

  const dbModule = require("../src/lib/db");
  const originalReadDb = dbModule.readDb;
  const originalWriteDb = dbModule.writeDb;
  const fixtureUser = {
    id: "order-user-73",
    name: "Pricing Guard Shopper",
    email: "pricing.shopper@electromart.test",
    mobile: "+919812345003",
    role: "customer",
    sessionVersion: 1,
    security: {},
    authActivity: []
  };
  let fixtureDb = {
    users: [fixtureUser],
    products: [
      {
        id: "p73-laptop",
        sku: "EM-P73-LAPTOP",
        name: "ElectroMart UltraBook 14",
        price: 24999,
        stock: 8,
        gstRate: 0.18,
        category: "laptops",
        status: "active"
      }
    ],
    orders: [],
    coupons: [],
    inventoryReservations: [],
    orderNotifications: [],
    afterSalesCases: [],
    giftCards: [],
    corporateInvoices: [],
    authOtpChallenges: [],
    securityAuditLog: []
  };
  dbModule.readDb = () => structuredClone(fixtureDb);
  dbModule.writeDb = (nextDb) => {
    fixtureDb = structuredClone(nextDb);
  };

  const { signToken } = require("../src/lib/auth");
  // authMiddleware captures readDb at require time, so reload it against the
  // fixture store instead of the on-disk database.
  delete require.cache[require.resolve("../src/middleware/authMiddleware")];
  delete require.cache[require.resolve("../src/routes/orderRoutes")];
  const express = require("express");
  const orderRoutes = require("../src/routes/orderRoutes");
  const app = express();
  app.use(express.json());
  app.use("/api/orders", orderRoutes);

  let server;
  try {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const token = signToken(fixtureUser);
    const placeOrder = (body) => fetch(`${baseUrl}/api/orders`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({
        shippingAddress: "42 MG Road, Bengaluru 560001",
        paymentMethod: "cod",
        items: [{ productId: "p73-laptop", quantity: 1 }],
        ...body
      })
    });

    const tampered = await placeOrder({ total: 1, subtotal: 1 });
    assert.equal(tampered.status, 400);
    const tamperedPayload = await tampered.json();
    assert.equal(tamperedPayload.code, "PRICE_TAMPER_DETECTED");
    assert.ok(tamperedPayload.mismatches.some((entry) => entry.field === "total"));
    assert.equal(fixtureDb.orders.length, 0, "a tampered order must never be persisted");

    const tamperedItem = await placeOrder({ items: [{ productId: "p73-laptop", quantity: 1, price: 1 }] });
    assert.equal(tamperedItem.status, 400);
    assert.equal((await tamperedItem.json()).code, "PRICE_TAMPER_DETECTED");

    const honest = await placeOrder({ deliverySpeed: "express" });
    assert.notEqual(honest.status, 400, "an untampered order must not be treated as tampering");
    const honestPayload = await honest.json();
    assert.notEqual(honestPayload.code, "PRICE_TAMPER_DETECTED");
    // Phase 71 still gates this high-value order behind an OTP — but the server
    // already priced it, including the ₹99 Express delivery fee.
    assert.equal(honest.status, 428);
    assert.equal(honestPayload.code, "ORDER_OTP_REQUIRED");
    assert.equal(honestPayload.orderTotal, 29616.82, "the server total must include the ₹99 Express fee");
    assert.equal(fixtureDb.orders.length, 0, "no order is persisted before the OTP gate passes");
  } finally {
    dbModule.readDb = originalReadDb;
    dbModule.writeDb = originalWriteDb;
    if (server) {
      server.close();
      await once(server, "close");
    }
    process.env.DB_PROVIDER = previousDbProvider;
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousJwtSecret;
    if (previousPiiKey === undefined) delete process.env.PII_ENCRYPTION_KEY;
    else process.env.PII_ENCRYPTION_KEY = previousPiiKey;
  }
});

/* --------------------------------------------------------------------------
   4. Recursive request-body XSS sanitisation
   -------------------------------------------------------------------------- */
test("Phase 73 strips stored-XSS payloads from user generated text", () => {
  assert.equal(sanitize.sanitizeText("<script>alert(1)</script>Solid build").includes("<"), false);
  assert.match(sanitize.sanitizeText("<script>alert(1)</script>Solid build"), /Solid build/);
  assert.equal(/<b>/i.test(sanitize.sanitizeText("<b>Great</b>")), false);
  assert.equal(/onerror/i.test(sanitize.sanitizeText("<img src=x onerror=alert(1)>")), false);
  assert.equal(/javascript:/i.test(sanitize.sanitizeText("<a href=\"javascript:alert(1)\">x</a>")), false);
  assert.equal(/vbscript:/i.test(sanitize.sanitizeText("<a href=\"vbscript:msgbox(1)\">x</a>")), false);
  assert.equal(/data:text\/html/i.test(sanitize.sanitizeText("<img src=\"data:text/html;base64,PHNjcmlwdD4=\">")), false);
  assert.equal(/<iframe/i.test(sanitize.sanitizeText("<iframe src=\"https://evil.example\"></iframe>")), false);
  assert.equal(/<style/i.test(sanitize.sanitizeText("<style>body{display:none}</style>Hi")), false);
  assert.equal(sanitize.sanitizeText("line1\nline2").includes("\n"), true, "newlines must survive");
  assert.equal(sanitize.sanitizeText("bad\u0000text").includes("\u0000"), false);
  assert.equal(sanitize.sanitizeText("keep ₹24,999 price"), "keep ₹24,999 price");
  assert.equal(sanitize.sanitizeText(42), 42);
  assert.equal(sanitize.sanitizeText("x".repeat(25_000)).length, sanitize.MAX_TEXT_LENGTH);
});

test("Phase 73 sanitises nested bodies recursively while preserving secrets", () => {
  const input = {
    headline: "<script>steal()</script>Battery life",
    text: "Works <b>great</b> <a href=\"javascript:evil()\">here</a>",
    reviewerName: "Asha <i>R</i>",
    address: {
      line1: "<iframe src=\"https://evil.example\"></iframe>12 MG Road",
      city: "Bengaluru",
      pincode: "560001"
    },
    reasons: ["<b>Not needed</b>", ["<script>x</script>Damaged"]],
    cancelReason: "<img src=x onerror=alert(1)>Changed my mind",
    question: "<object data=\"x\"></object>Does it support USB-C?",
    rating: 5,
    password: "Pa$$<w0rd>",
    confirmPassword: "<same>",
    otpCode: "<123456>",
    otpChallengeId: "<challenge-1>",
    token: "Bearer <abc.def.ghi>",
    razorpaySignature: "<sig>",
    apiKey: "<key>",
    idempotencyKey: "P73-<idem>",
    nested: { deep: { deeper: [{ note: "<style>p{}</style>ok" }] } }
  };
  const output = sanitize.sanitizeValue(input);

  assert.equal(/<script/i.test(output.headline), false);
  assert.match(output.headline, /Battery life/);
  assert.equal(/<b>/i.test(output.text), false);
  assert.equal(/javascript:/i.test(output.text), false);
  assert.equal(/<i>/i.test(output.reviewerName), false);
  assert.equal(/<iframe/i.test(output.address.line1), false);
  assert.match(output.address.line1, /12 MG Road/);
  assert.equal(output.address.pincode, "560001");
  assert.equal(/<b>/i.test(output.reasons[0]), false);
  assert.equal(/<script/i.test(output.reasons[1][0]), false);
  assert.equal(/onerror/i.test(output.cancelReason), false);
  assert.equal(/<object/i.test(output.question), false);
  assert.equal(output.rating, 5);
  assert.equal(output.password, "Pa$$<w0rd>", "passwords must never be rewritten");
  assert.equal(output.confirmPassword, "<same>");
  assert.equal(output.otpCode, "<123456>", "OTP codes must never be rewritten");
  assert.equal(output.otpChallengeId, "<challenge-1>");
  assert.equal(output.token, "Bearer <abc.def.ghi>", "tokens must never be rewritten");
  assert.equal(output.razorpaySignature, "<sig>");
  assert.equal(output.apiKey, "<key>");
  assert.equal(output.idempotencyKey, "P73-<idem>");
  assert.equal(/<style/i.test(output.nested.deep.deeper[0].note), false);
  assert.match(output.nested.deep.deeper[0].note, /ok/);
  assert.equal(sanitize.isPreservedField("password"), true);
  assert.equal(sanitize.isPreservedField("productReview"), false);
});

test("Phase 73 sanitizeRequestBody rewrites req.body in place and always continues", () => {
  const req = { body: { question: "<script>x()</script>Is it covered?", password: "<secret>" } };
  let nextCalled = false;
  sanitize.sanitizeRequestBody(req, {}, () => { nextCalled = true; });
  assert.equal(nextCalled, true);
  assert.equal(/<script/i.test(req.body.question), false);
  assert.equal(req.body.password, "<secret>");

  const empty = {};
  let emptyNext = false;
  sanitize.sanitizeRequestBody(empty, {}, () => { emptyNext = true; });
  assert.equal(emptyNext, true, "bodies without a parsed payload must pass through");
});

test("Phase 73 server wires the security middleware in the safe order", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const serverSource = fs.readFileSync(path.join(__dirname, "..", "src", "server.js"), "utf8");
  const headerIndex = serverSource.indexOf("app.use(securityHeadersMiddleware(");
  const originIndex = serverSource.indexOf("app.use(enforceOriginAllowlist(");
  const corsIndex = serverSource.indexOf("app.use(cors(");
  const jsonIndex = serverSource.indexOf("app.use(express.json(");
  const sanitizeIndex = serverSource.indexOf("app.use(sanitizeRequestBody)");
  assert.ok(headerIndex > -1 && originIndex > -1 && corsIndex > -1 && jsonIndex > -1 && sanitizeIndex > -1);
  assert.ok(headerIndex < originIndex);
  assert.ok(originIndex < corsIndex, "the strict origin guard must run before CORS");
  assert.ok(jsonIndex < sanitizeIndex, "the sanitiser must run after body parsing");
});
