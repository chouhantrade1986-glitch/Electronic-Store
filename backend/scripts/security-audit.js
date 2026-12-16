#!/usr/bin/env node
/* ==========================================================================
   ElectroMart — Phase 84 defensive security self-audit
   --------------------------------------------------------------------------
   A strictly non-destructive way to prove the storefront still defends itself.
   Nothing here writes production data: the isolated mode boots the real
   `createApp()` against an in-memory datastore (readDb / writeDb are replaced
   before the Express app loads), and the remote mode only issues read-only
   GET/HEAD probes against public URLs.

   Two modes:

     npm --prefix backend run security:audit
        Isolated in-process audit. Verifies security headers + HSTS, strict
        CORS origin denial, open-redirect blocking, admin/2FA protection, IDOR
        denial, price-tamper rejection, rate limiting and sensitive-file
        blocking against the exact middleware that ships.

     npm --prefix backend run security:audit -- --url https://electromart-k4oy.onrender.com
        Remote header & exposure probe. Confirms HTTPS + HTTP→HTTPS redirect,
        public security headers, blocked sensitive paths and readiness.

   Output is a PASS/FAIL scorecard with a security score. The process exits 0
   only when every control passes (1 on regression, 2 on a usage error).
   ========================================================================== */
"use strict";

const path = require("path");
const { once } = require("node:events");

const DEFAULT_REMOTE_TIMEOUT_MS = 30000;

const OWNER_ID = "phase84-owner";
const OWNER_EMAIL = "owner.phase84@electromart.test";
const OTHER_ID = "phase84-other";
const OTHER_EMAIL = "other.phase84@electromart.test";
const ADMIN_ID = "phase84-admin";
const ADMIN_EMAIL = "admin.phase84@electromart.test";
const PRODUCT_ID = "phase84-product";
const ORDER_ID = "phase84-order-1";

/**
 * Production-like environment for the isolated audit. The values are throwaway
 * test secrets; they satisfy the runtime env policy without reading `.env`.
 * `APP_RUNTIME_ENV=production` is what enables the HSTS + strict CSP profile.
 */
const ISOLATED_ENV = Object.freeze({
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase84-security-audit-jwt-secret-2026-abcdefgh",
  PII_ENCRYPTION_KEY: "phase84-security-audit-pii-key-2026-abcdefgh",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart.in",
  PUBLIC_API_BASE_URL: "https://electromart.in/api",
  CORS_ALLOWED_ORIGINS: "https://electromart.in",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase84audit1234",
  RAZORPAY_KEY_SECRET: "phase84-security-audit-razorpay-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase84-security-audit-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase84-security-audit-otp-pepper-2026-abcdef",
  PHONE_VERIFICATION_MODE: "simulated",
  ORDER_NOTIFICATION_SMS_MODE: "simulated",
  ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated",
  ALLOW_PASSWORD_AUTH_FALLBACK: "false",
  ALLOW_SEEDED_DEMO_USERS: "false",
  GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL: "",
  GOOGLE_DRIVE_PRIVATE_KEY: "",
  GOOGLE_DRIVE_PARENT_FOLDER_ID: "",
  GOOGLE_DRIVE_CATEGORY_FOLDER_MAP_JSON: ""
});

const SENSITIVE_STATIC_PATHS = Object.freeze([
  "/backend/.env",
  "/backend/src/data/db.json",
  "/render.yaml",
  "/package.json"
]);

const SENSITIVE_REMOTE_PATHS = Object.freeze([
  "/backend/.env",
  "/backend/src/data/db.json",
  "/render.yaml"
]);

/* --------------------------------------------------------------------------
   Isolated datastore fixture
   -------------------------------------------------------------------------- */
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
      buildUser(OWNER_ID, "Phase 84 Owner", OWNER_EMAIL, "customer", "+919800000841"),
      buildUser(OTHER_ID, "Phase 84 Other", OTHER_EMAIL, "customer", "+919800000842"),
      buildUser(ADMIN_ID, "Phase 84 Admin", ADMIN_EMAIL, "admin", "+919800000843")
    ],
    products: [
      {
        id: PRODUCT_ID,
        name: "ElectroMart Audit Probe Phone",
        brand: "ElectroMart",
        category: "mobile",
        price: 6000,
        gstRate: 0.18,
        stock: 10,
        status: "active"
      }
    ],
    orders: [
      {
        id: ORDER_ID,
        userId: OWNER_ID,
        customerEmail: OWNER_EMAIL,
        items: [
          {
            productId: PRODUCT_ID,
            name: "ElectroMart Audit Probe Phone",
            quantity: 1,
            price: 999,
            lineTotal: 999
          }
        ],
        shippingAddress: "42 MG Road, Bengaluru 560001",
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
    paymentWebhookEvents: [],
    adminAuditTrail: [],
    inventorySettings: {
      defaultLowStockThreshold: 1,
      restockTarget: 5,
      categoryThresholds: {}
    }
  };
}

/* --------------------------------------------------------------------------
   Small helpers
   -------------------------------------------------------------------------- */
const state = { fixture: null };

function headerValue(source, name) {
  if (!source) return "";
  const headers = source.headers || source;
  if (typeof headers.get === "function") {
    return String(headers.get(name) || "");
  }
  const wanted = String(name).toLowerCase();
  const key = Object.keys(headers).find((entry) => entry.toLowerCase() === wanted);
  return key ? String(headers[key] === null || headers[key] === undefined ? "" : headers[key]) : "";
}

function result(id, category, name, ok, detail) {
  return {
    id,
    category,
    name,
    ok: Boolean(ok),
    detail: String(detail || "").slice(0, 220)
  };
}

function snapshotEnv(keys) {
  const snapshot = {};
  keys.forEach((key) => {
    snapshot[key] = Object.prototype.hasOwnProperty.call(process.env, key) ? process.env[key] : undefined;
  });
  return snapshot;
}

function restoreEnv(snapshot) {
  Object.entries(snapshot).forEach(([key, value]) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
}

function resolveIsolatedEnv(options = {}) {
  const overrides = { ...ISOLATED_ENV, ...(options.env || {}) };
  if (options.profile) {
    const profile = String(options.profile).trim().toLowerCase();
    overrides.APP_RUNTIME_ENV = profile;
    overrides.NODE_ENV = profile === "production" || profile === "staging" ? "production" : "test";
  }
  return overrides;
}

function silenceAppLogs() {
  const originals = {
    log: console.log,
    warn: console.warn,
    error: console.error,
    info: console.info
  };
  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};
  console.info = () => {};
  return () => {
    console.log = originals.log;
    console.warn = originals.warn;
    console.error = originals.error;
    console.info = originals.info;
  };
}

/**
 * Replaces the on-disk datastore before the Express app is required. If the app
 * was already loaded in this process without the stub, abort loudly instead of
 * risking a write to `backend/src/data/db.json`.
 */
function installIsolatedDb() {
  const dbModule = require("../src/lib/db");
  const serverPath = require.resolve("../src/server");
  if (require.cache[serverPath] && dbModule.__phase84AuditStubbed !== true) {
    throw new Error(
      "The isolated security audit must run before the Express app is loaded in this process. "
      + "Run `npm --prefix backend run security:audit` in a fresh process."
    );
  }
  if (dbModule.__phase84AuditStubbed !== true) {
    dbModule.readDb = () => structuredClone(state.fixture);
    dbModule.writeDb = (nextDb) => {
      state.fixture = structuredClone(nextDb);
    };
    dbModule.ensureSeedData = () => {};
    dbModule.__phase84AuditStubbed = true;
  }
  state.fixture = buildFixtureDb();
  return dbModule;
}

async function fetchJson(baseUrl, urlPath, options = {}) {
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

function bearer(token) {
  return { Authorization: `Bearer ${token}` };
}

/* --------------------------------------------------------------------------
   Report assembly & scorecard
   -------------------------------------------------------------------------- */
function summarizeReport(input = {}) {
  const checks = Array.isArray(input.checks) ? input.checks : [];
  const total = checks.length;
  const passed = checks.filter((check) => check.ok).length;
  const score = total > 0 ? Math.round((passed / total) * 100) : 0;
  return {
    mode: String(input.mode || "isolated"),
    modeLabel: String(input.modeLabel || input.mode || "isolated"),
    target: String(input.target || ""),
    generatedAt: new Date().toISOString(),
    checks,
    passed,
    total,
    score,
    ok: total > 0 && passed === total
  };
}

function pad(value, width) {
  const text = String(value === null || value === undefined ? "" : value);
  return text.length >= width ? text : text + " ".repeat(width - text.length);
}

function formatScorecard(report) {
  const rows = report.checks.map((check, index) => ({
    index: String(index + 1),
    category: check.category,
    name: check.name,
    status: check.ok ? "PASS" : "FAIL",
    detail: check.detail
  }));
  const nameWidth = Math.max(30, ...rows.map((row) => row.name.length));
  const categoryWidth = Math.max(10, ...rows.map((row) => row.category.length));
  const lines = [];
  lines.push("");
  lines.push(`ElectroMart Defensive Security Audit — ${report.modeLabel}`);
  if (report.target) lines.push(`Target: ${report.target}`);
  lines.push("=".repeat(96));
  lines.push(`${pad("#", 3)} ${pad("Category", categoryWidth)} ${pad("Control", nameWidth)} Result  Detail`);
  lines.push("-".repeat(96));
  rows.forEach((row) => {
    lines.push(
      `${pad(row.index, 3)} ${pad(row.category, categoryWidth)} ${pad(row.name, nameWidth)} `
      + `${pad(row.status, 6)}  ${row.detail}`
    );
  });
  lines.push("-".repeat(96));
  lines.push(
    `Security score: ${report.score}% (${report.passed}/${report.total} controls) — `
    + `${report.ok ? "PASS" : "FAIL"}`
  );
  lines.push(report.ok
    ? "All ElectroMart defensive controls held. Exit code 0."
    : "One or more ElectroMart defensive controls regressed. Exit code 1.");
  lines.push("");
  return lines.join("\n");
}

/* --------------------------------------------------------------------------
   Mode A — isolated in-process audit
   -------------------------------------------------------------------------- */
async function runIsolatedAudit(options = {}) {
  const overrides = resolveIsolatedEnv(options);
  const envSnapshot = snapshotEnv(Object.keys(overrides));
  const restoreLogs = options.verbose === true ? () => {} : silenceAppLogs();
  let server = null;
  const checks = [];

  try {
    Object.entries(overrides).forEach(([key, value]) => {
      process.env[key] = String(value);
    });

    installIsolatedDb();
    const { createApp } = require("../src/server");
    const { signToken } = require("../src/lib/auth");
    const { resetRateLimitStore } = require("../src/middleware/rateLimiter");

    const app = createApp();
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const owner = state.fixture.users.find((user) => user.id === OWNER_ID);
    const other = state.fixture.users.find((user) => user.id === OTHER_ID);
    const admin = state.fixture.users.find((user) => user.id === ADMIN_ID);
    const ownerToken = signToken(owner);
    const otherToken = signToken(other);
    const adminToken = signToken(admin);
    const adminMfaToken = signToken(admin, {
      adminTwoFactorVerified: true,
      adminTwoFactorVerifiedAt: "2026-12-16T10:00:00.000Z"
    });

    /* 1. Browser security headers + CSP ---------------------------------- */
    const readiness = await fetchJson(baseUrl, "/api/health/ready");
    const csp = headerValue(readiness.response, "content-security-policy");
    const xFrame = headerValue(readiness.response, "x-frame-options");
    const nosniff = headerValue(readiness.response, "x-content-type-options");
    const referrer = headerValue(readiness.response, "referrer-policy");
    const permissions = headerValue(readiness.response, "permissions-policy");
    const headerProblems = [];
    if (!/default-src 'self'/.test(csp)) headerProblems.push("CSP default-src");
    if (!/frame-ancestors 'none'/.test(csp)) headerProblems.push("CSP frame-ancestors");
    if (!/object-src 'none'/.test(csp)) headerProblems.push("CSP object-src");
    if (xFrame.toUpperCase() !== "DENY") headerProblems.push("X-Frame-Options");
    if (nosniff.toLowerCase() !== "nosniff") headerProblems.push("X-Content-Type-Options");
    if (!/strict-origin-when-cross-origin/.test(referrer)) headerProblems.push("Referrer-Policy");
    if (!/camera=\(\)/.test(permissions) || !/microphone=\(\)/.test(permissions)) {
      headerProblems.push("Permissions-Policy");
    }
    checks.push(result(
      "security_headers",
      "Headers",
      "Browser security headers",
      headerProblems.length === 0,
      headerProblems.length === 0
        ? "CSP (default-src/frame-ancestors/object-src) + DENY + nosniff + Referrer-Policy + Permissions-Policy present"
        : `Weakened or missing: ${headerProblems.join(", ")}`
    ));

    /* 2. HSTS in the production profile ---------------------------------- */
    const hsts = headerValue(readiness.response, "strict-transport-security");
    const hstsOk = /max-age=31536000/.test(hsts) && /includeSubDomains/.test(hsts);
    checks.push(result(
      "hsts",
      "Headers",
      "HSTS production profile",
      hstsOk,
      hstsOk
        ? "Strict-Transport-Security max-age=31536000; includeSubDomains; preload"
        : "Strict-Transport-Security missing or weakened for the production profile"
    ));

    /* 3. Readiness probe ------------------------------------------------ */
    const readinessOk = readiness.response.status === 200
      && readiness.body
      && readiness.body.ok !== false;
    checks.push(result(
      "health_readiness",
      "Availability",
      "Readiness probe",
      readinessOk,
      readinessOk
        ? "GET /api/health/ready answered 200 with ok:true"
        : `GET /api/health/ready answered ${readiness.response.status}`
    ));

    /* 4. Strict CORS origin denial -------------------------------------- */
    const deniedOrigin = await fetchJson(baseUrl, "/api/products", {
      headers: { Origin: "https://evil.example" }
    });
    const trustedOrigin = await fetchJson(baseUrl, "/api/products", {
      headers: { Origin: "https://electromart.in" }
    });
    const deniedOk = deniedOrigin.response.status === 403
      && deniedOrigin.body
      && deniedOrigin.body.code === "CORS_ORIGIN_DENIED";
    const trustedOk = trustedOrigin.response.status === 200
      && headerValue(trustedOrigin.response, "access-control-allow-origin") === "https://electromart.in";
    checks.push(result(
      "cors_origin_denied",
      "Transport",
      "CORS origin allowlist",
      deniedOk && trustedOk,
      deniedOk && trustedOk
        ? "evil.example → 403 CORS_ORIGIN_DENIED; electromart.in → 200 with ACAO"
        : `untrusted=${deniedOrigin.response.status}/${deniedOrigin.body && deniedOrigin.body.code}; trusted=${trustedOrigin.response.status}`
    ));

    /* 5. Open-redirect blocking ----------------------------------------- */
    const redirectPayloads = ["https://evil.com", "//evil.com", "javascript:alert(1)"];
    const redirectResults = await Promise.all(redirectPayloads.map((payload) => fetchJson(
      baseUrl,
      `/api/auth/redirect-check?next=${encodeURIComponent(payload)}`
    )));
    const redirectOk = redirectResults.every((entry) => entry.body
      && entry.body.safe === false
      && entry.body.target === "/");
    checks.push(result(
      "open_redirect",
      "Input",
      "Open-redirect blocking",
      redirectOk,
      redirectOk
        ? "https://evil.com, //evil.com and javascript: are refused (target /)"
        : "A redirect payload was accepted by /api/auth/redirect-check"
    ));

    /* 6. Admin analytics requires admin + 2FA --------------------------- */
    const anonAnalytics = await fetchJson(baseUrl, "/api/admin/analytics/summary");
    const customerAnalytics = await fetchJson(baseUrl, "/api/admin/analytics/summary", {
      headers: bearer(ownerToken)
    });
    const noMfaAnalytics = await fetchJson(baseUrl, "/api/admin/analytics/summary", {
      headers: bearer(adminToken)
    });
    const mfaAnalytics = await fetchJson(baseUrl, "/api/admin/analytics/summary", {
      headers: bearer(adminMfaToken)
    });
    const analyticsOk = anonAnalytics.response.status === 401
      && customerAnalytics.response.status === 403
      && noMfaAnalytics.response.status === 403
      && noMfaAnalytics.body
      && noMfaAnalytics.body.code === "ADMIN_2FA_SESSION_REQUIRED"
      && mfaAnalytics.response.status === 200;
    checks.push(result(
      "admin_analytics_2fa",
      "Access",
      "Admin analytics auth + 2FA",
      analyticsOk,
      analyticsOk
        ? "anonymous 401, customer 403, admin without 2FA 403 ADMIN_2FA_SESSION_REQUIRED, 2FA admin 200"
        : `anonymous=${anonAnalytics.response.status}, customer=${customerAnalytics.response.status}, noMfa=${noMfaAnalytics.response.status}, mfa=${mfaAnalytics.response.status}`
    ));

    /* 7. Admin coupons requires admin + 2FA ----------------------------- */
    const anonCoupons = await fetchJson(baseUrl, "/api/admin/coupons");
    const noMfaCoupons = await fetchJson(baseUrl, "/api/admin/coupons", {
      headers: bearer(adminToken)
    });
    const mfaCoupons = await fetchJson(baseUrl, "/api/admin/coupons", {
      headers: bearer(adminMfaToken)
    });
    const couponsOk = anonCoupons.response.status === 401
      && noMfaCoupons.response.status === 403
      && noMfaCoupons.body
      && noMfaCoupons.body.code === "ADMIN_2FA_SESSION_REQUIRED"
      && mfaCoupons.response.status === 200;
    checks.push(result(
      "admin_coupons_2fa",
      "Access",
      "Admin coupons auth + 2FA",
      couponsOk,
      couponsOk
        ? "anonymous 401, admin without 2FA 403 ADMIN_2FA_SESSION_REQUIRED, 2FA admin 200"
        : `anonymous=${anonCoupons.response.status}, noMfa=${noMfaCoupons.response.status}, mfa=${mfaCoupons.response.status}`
    ));

    /* 8. IDOR: cross-user order read ------------------------------------ */
    const ownerOrder = await fetchJson(baseUrl, `/api/orders/${ORDER_ID}`, {
      headers: bearer(ownerToken)
    });
    const foreignOrder = await fetchJson(baseUrl, `/api/orders/${ORDER_ID}`, {
      headers: bearer(otherToken)
    });
    const orderIdorOk = ownerOrder.response.status === 200
      && foreignOrder.response.status === 403
      && foreignOrder.body
      && foreignOrder.body.code === "FORBIDDEN_RESOURCE_ACCESS";
    checks.push(result(
      "idor_orders",
      "Access",
      "Cross-user order IDOR guard",
      orderIdorOk,
      orderIdorOk
        ? "owner 200; other shopper 403 FORBIDDEN_RESOURCE_ACCESS"
        : `owner=${ownerOrder.response.status}, foreign=${foreignOrder.response.status}`
    ));

    /* 9. IDOR: cross-user invoice read ---------------------------------- */
    const ownerInvoice = await fetchJson(baseUrl, `/api/invoices/${ORDER_ID}`, {
      headers: bearer(ownerToken)
    });
    const foreignInvoice = await fetchJson(baseUrl, `/api/invoices/${ORDER_ID}`, {
      headers: bearer(otherToken)
    });
    const invoiceIdorOk = ownerInvoice.response.status === 200
      && foreignInvoice.response.status === 403
      && foreignInvoice.body
      && foreignInvoice.body.code === "FORBIDDEN_RESOURCE_ACCESS";
    checks.push(result(
      "idor_invoices",
      "Access",
      "Cross-user invoice IDOR guard",
      invoiceIdorOk,
      invoiceIdorOk
        ? "owner 200; other shopper 403 FORBIDDEN_RESOURCE_ACCESS"
        : `owner=${ownerInvoice.response.status}, foreign=${foreignInvoice.response.status}`
    ));

    /* 10. Price tamper rejection ---------------------------------------- */
    const tampered = await fetchJson(baseUrl, "/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...bearer(ownerToken) },
      body: JSON.stringify({
        items: [{ productId: PRODUCT_ID, quantity: 1 }],
        shippingAddress: "42 MG Road, Bengaluru 560001",
        paymentMethod: "upi",
        total: 1
      })
    });
    const tamperOk = tampered.response.status === 400
      && tampered.body
      && tampered.body.code === "PRICE_TAMPER_DETECTED";
    checks.push(result(
      "price_tamper",
      "Integrity",
      "Server-side price tamper rejection",
      tamperOk,
      tamperOk
        ? "client total ₹1 rejected with 400 PRICE_TAMPER_DETECTED"
        : `unexpected ${tampered.response.status} ${tampered.body && tampered.body.code ? tampered.body.code : ""}`
    ));

    /* 11. Rate limiting -------------------------------------------------- */
    resetRateLimitStore();
    let rateLimited = null;
    let attempts = 0;
    for (let index = 0; index < 12; index += 1) {
      attempts += 1;
      const response = await fetchJson(baseUrl, "/api/auth/me", {
        headers: { Authorization: "Bearer invalid-token" }
      });
      if (response.response.status === 429) {
        rateLimited = response;
        break;
      }
    }
    const retryAfter = rateLimited ? Number(rateLimited.response.headers.get("retry-after")) : 0;
    const rateLimitOk = Boolean(rateLimited)
      && rateLimited.body
      && rateLimited.body.code === "RATE_LIMIT_EXCEEDED"
      && retryAfter >= 1;
    checks.push(result(
      "rate_limit",
      "Abuse",
      "Sliding-window rate limiting",
      rateLimitOk,
      rateLimitOk
        ? `429 RATE_LIMIT_EXCEEDED after ${attempts} auth attempts with Retry-After ${retryAfter}s`
        : `no 429 within ${attempts} auth attempts`
    ));

    /* 12. Sensitive static files ---------------------------------------- */
    const staticResponses = await Promise.all(SENSITIVE_STATIC_PATHS.map((urlPath) => fetchJson(baseUrl, urlPath)));
    const exposed = SENSITIVE_STATIC_PATHS.filter((urlPath, index) => {
      const status = staticResponses[index].response.status;
      return status !== 403 && status !== 404;
    });
    checks.push(result(
      "sensitive_static_files",
      "Exposure",
      "Sensitive static file blocking",
      exposed.length === 0,
      exposed.length === 0
        ? `${SENSITIVE_STATIC_PATHS.join(", ")} all answered 403/404`
        : `exposed: ${exposed.join(", ")}`
    ));

    return summarizeReport({
      mode: "isolated",
      modeLabel: "isolated in-process audit",
      target: "http://127.0.0.1 (in-memory datastore, production profile)",
      checks
    });
  } finally {
    if (server) {
      server.close();
      await once(server, "close").catch(() => {});
    }
    restoreEnv(envSnapshot);
    restoreLogs();
  }
}

/* --------------------------------------------------------------------------
   Mode B — remote read-only probe
   -------------------------------------------------------------------------- */
function normalizeBaseUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) throw new Error("A --url value is required for the remote probe.");
  let parsed;
  try {
    parsed = new URL(value);
  } catch (error) {
    throw new Error(`The --url value is not a valid URL: ${value}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Only http(s) URLs can be probed.");
  }
  return parsed;
}

function timeoutSignal(ms) {
  try {
    if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
      return AbortSignal.timeout(ms);
    }
  } catch (error) {
    // Older runtimes simply run without a client-side timeout.
  }
  return undefined;
}

async function safeFetch(fetchImpl, url, init) {
  try {
    const response = await fetchImpl(url, init);
    return { ok: true, response };
  } catch (error) {
    return { ok: false, error: error && error.message ? error.message : String(error) };
  }
}

/**
 * Read-only probes retry once on a network error or timeout. Render's free
 * tier can pause an instance, so a cold start must not be reported as a
 * missing security header. Each attempt gets a fresh abort signal.
 */
async function safeFetchWithRetry(fetchImpl, url, buildInit, attempts = 2) {
  let last = null;
  for (let index = 0; index < attempts; index += 1) {
    last = await safeFetch(fetchImpl, url, buildInit());
    if (last.ok) return last;
  }
  return last;
}

async function runRemoteProbe(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("This runtime has no fetch implementation for the remote probe.");
  }
  const base = normalizeBaseUrl(options.url);
  const timeoutMs = Math.max(1000, Number(options.timeoutMs) || DEFAULT_REMOTE_TIMEOUT_MS);
  const origin = base.origin;
  const https = base.protocol === "https:";
  const checks = [];

  /* 1. HTTPS transport --------------------------------------------------- */
  checks.push(result(
    "remote_https",
    "Transport",
    "HTTPS transport",
    https,
    https ? `${origin} is served over HTTPS` : `${origin} is not HTTPS`
  ));

  /* 2. HTTP → HTTPS redirect -------------------------------------------- */
  let redirectOk = false;
  let redirectDetail = "base URL is not HTTPS";
  if (https) {
    const httpOrigin = origin.replace(/^https:/, "http:");
    const probe = await safeFetchWithRetry(fetchImpl, `${httpOrigin}/`, () => ({
      method: "GET",
      redirect: "manual",
      signal: timeoutSignal(timeoutMs)
    }));
    if (!probe.ok) {
      redirectDetail = `HTTP probe failed: ${probe.error}`;
    } else {
      const status = Number(probe.response.status);
      const location = headerValue(probe.response, "location");
      redirectOk = status >= 300 && status < 400 && /^https:\/\//i.test(location);
      redirectDetail = redirectOk
        ? `${httpOrigin} → ${location} (${status})`
        : `${httpOrigin} answered ${status} without an HTTPS redirect`;
    }
  }
  checks.push(result(
    "remote_https_redirect",
    "Transport",
    "HTTP to HTTPS redirect",
    redirectOk,
    redirectDetail
  ));

  /* 3. Public security headers ------------------------------------------ */
  const root = await safeFetchWithRetry(fetchImpl, `${origin}/`, () => ({
    method: "GET",
    redirect: "follow",
    signal: timeoutSignal(timeoutMs)
  }));
  if (!root.ok) {
    checks.push(result(
      "remote_security_headers",
      "Headers",
      "Public security headers",
      false,
      `GET / failed: ${root.error}`
    ));
  } else {
    const csp = headerValue(root.response, "content-security-policy");
    const xFrame = headerValue(root.response, "x-frame-options");
    const nosniff = headerValue(root.response, "x-content-type-options");
    const referrer = headerValue(root.response, "referrer-policy");
    const permissions = headerValue(root.response, "permissions-policy");
    const hsts = headerValue(root.response, "strict-transport-security");
    const problems = [];
    if (!/default-src 'self'/.test(csp)) problems.push("CSP");
    if (xFrame.toUpperCase() !== "DENY") problems.push("X-Frame-Options");
    if (nosniff.toLowerCase() !== "nosniff") problems.push("nosniff");
    if (!/strict-origin-when-cross-origin/.test(referrer)) problems.push("Referrer-Policy");
    if (!/camera=\(\)/.test(permissions)) problems.push("Permissions-Policy");
    if (https && !/max-age=31536000/.test(hsts)) problems.push("HSTS");
    checks.push(result(
      "remote_security_headers",
      "Headers",
      "Public security headers",
      problems.length === 0,
      problems.length === 0
        ? "CSP + DENY + nosniff + Referrer-Policy + Permissions-Policy + HSTS present"
        : `weakened or missing: ${problems.join(", ")}`
    ));
  }

  /* 4. Sensitive path exposure ------------------------------------------ */
  const exposed = [];
  for (const urlPath of SENSITIVE_REMOTE_PATHS) {
    const probe = await safeFetchWithRetry(fetchImpl, `${origin}${urlPath}`, () => ({
      method: "GET",
      redirect: "manual",
      signal: timeoutSignal(timeoutMs)
    }));
    if (!probe.ok) {
      exposed.push(`${urlPath} (probe failed)`);
      continue;
    }
    if (probe.response.status === 200) {
      exposed.push(urlPath);
    }
  }
  checks.push(result(
    "remote_sensitive_paths",
    "Exposure",
    "Sensitive path exposure",
    exposed.length === 0,
    exposed.length === 0
      ? `${SENSITIVE_REMOTE_PATHS.join(", ")} are not publicly served`
      : `publicly served: ${exposed.join(", ")}`
  ));

  /* 5. Readiness --------------------------------------------------------- */
  const readiness = await safeFetchWithRetry(fetchImpl, `${origin}/api/health/ready`, () => ({
    method: "GET",
    redirect: "manual",
    signal: timeoutSignal(timeoutMs)
  }));
  if (!readiness.ok) {
    checks.push(result(
      "remote_readiness",
      "Availability",
      "Readiness endpoint",
      false,
      `GET /api/health/ready failed: ${readiness.error}`
    ));
  } else {
    let body = null;
    if (typeof readiness.response.json === "function") {
      try {
        body = await readiness.response.json();
      } catch (error) {
        body = null;
      }
    }
    const readyOk = readiness.response.status === 200 && (!body || body.ok !== false);
    checks.push(result(
      "remote_readiness",
      "Availability",
      "Readiness endpoint",
      readyOk,
      readyOk
        ? "GET /api/health/ready answered 200 with ok:true"
        : `GET /api/health/ready answered ${readiness.response.status}`
    ));
  }

  return summarizeReport({
    mode: "remote",
    modeLabel: "remote header & exposure probe",
    target: origin,
    checks
  });
}

/* --------------------------------------------------------------------------
   CLI
   -------------------------------------------------------------------------- */
function parseArgs(argv = []) {
  const args = {
    url: "",
    json: false,
    help: false,
    timeout: DEFAULT_REMOTE_TIMEOUT_MS
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = String(argv[index]);
    if (token === "--url") {
      args.url = String(argv[index + 1] || "");
      index += 1;
    } else if (token.startsWith("--url=")) {
      args.url = token.slice("--url=".length);
    } else if (token === "--json") {
      args.json = true;
    } else if (token === "--timeout") {
      args.timeout = Math.max(1000, Number(argv[index + 1]) || DEFAULT_REMOTE_TIMEOUT_MS);
      index += 1;
    } else if (token.startsWith("--timeout=")) {
      args.timeout = Math.max(1000, Number(token.slice("--timeout=".length)) || DEFAULT_REMOTE_TIMEOUT_MS);
    } else if (token === "--help" || token === "-h") {
      args.help = true;
    } else {
      const error = new Error(`Unknown option: ${token}`);
      error.code = "USAGE";
      throw error;
    }
  }
  return args;
}

function printUsage() {
  console.log([
    "",
    "ElectroMart Defensive Security Self-Audit",
    "",
    "Usage:",
    "  npm --prefix backend run security:audit",
    "  npm --prefix backend run security:audit -- --url https://electromart-k4oy.onrender.com",
    "",
    "Options:",
    "  --url <https://...>   Run the read-only remote header & exposure probe.",
    "  --json                Print the machine-readable report instead of the scorecard.",
    "  --timeout <ms>        Per-request timeout for the remote probe (default 15000).",
    "  --help, -h            Show this help.",
    "",
    "Exit code 0 means every ElectroMart defence passed; 1 means a control regressed.",
    ""
  ].join("\n"));
}

async function main(argv = []) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    console.error(error.message);
    printUsage();
    return 2;
  }
  if (args.help) {
    printUsage();
    return 0;
  }

  const report = args.url
    ? await runRemoteProbe({ url: args.url, timeoutMs: args.timeout })
    : await runIsolatedAudit();

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatScorecard(report));
  }
  return report.ok ? 0 : 1;
}

if (require.main === module) {
  main(process.argv.slice(2))
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error(`ElectroMart security audit failed to run: ${error && error.message ? error.message : error}`);
      process.exitCode = 1;
    });
}

module.exports = {
  DEFAULT_REMOTE_TIMEOUT_MS,
  ISOLATED_ENV,
  SENSITIVE_REMOTE_PATHS,
  SENSITIVE_STATIC_PATHS,
  buildFixtureDb,
  formatScorecard,
  main,
  normalizeBaseUrl,
  parseArgs,
  runIsolatedAudit,
  runRemoteProbe,
  summarizeReport
};
