/* ==========================================================================
   ElectroMart - Phase 133A Ops Alerting & DPDP/GDPR Privacy Hardening suite
   --------------------------------------------------------------------------
   Locks the Phase 133A contract:
     1. `/api/metrics` still rejects anonymous/customer callers but accepts a
        scoped internal service token; `runAlertPolicyCheck` never fails with
        401 because it can probe metrics via a direct internal call or token.
     2. Alert rule matrix covers payment/webhook failures, reconciliation
        mismatches, disputes, stale backups, restore drill failure, SQLite
        integrity/WAL, disk usage, readiness failure and 5xx rate.
     3. Real outbound delivery adapters (Slack/Discord/webhook/SMTP) with
        redaction, retry/backoff, dead-letter persistence and a delivery drill.
     4. Authenticated, IDOR-safe `GET /api/privacy/export` with redacted secrets.
     5. OTP-step-up `POST /api/privacy/delete` anonymizes PII while preserving
        8-year statutory GST/order records and writing an audit trail.
     6. Server-side consent versioning/audit ledger, grievance submission with
        48h/15-day SLA tracking and admin-visible SLA breaches.
     7. Retention purge dry-run/apply for expired OTPs, processed webhook
        events, stale back-in-stock and telemetry records.
     8. Compliance docs, incident runbook, 11-language privacy labels,
        additive privacy.html controls, manifest, roadmap and SQLite schema.

   Protected data files are never read or written by this suite.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { once } = require("events");

const REPO_ROOT = path.join(__dirname, "..", "..");
const OWNER_ID = "phase133-owner";
const OTHER_ID = "phase133-other";
const ADMIN_ID = "phase133-admin";
const OWNER_EMAIL = "owner.phase133@electromart.test";
const OTHER_EMAIL = "other.phase133@electromart.test";
const ADMIN_EMAIL = "admin.phase133@electromart.test";
const INTERNAL_TOKEN = "phase133-internal-service-token-abcdefghijklmnop";
const P133_I18N_KEYS = [
  "p133_privacy_ledger_title",
  "p133_privacy_ledger_body",
  "p133_consent_version",
  "p133_save_server_consent",
  "p133_export_server_data",
  "p133_request_delete_otp",
  "p133_delete_otp_placeholder",
  "p133_delete_confirm",
  "p133_confirm_delete",
  "p133_grievance_title",
  "p133_grievance_body",
  "p133_grievance_category",
  "p133_grievance_subject",
  "p133_grievance_description",
  "p133_submit_grievance",
  "p133_status_consent_saved",
  "p133_status_export_ready",
  "p133_status_delete_otp_sent",
  "p133_status_delete_complete",
  "p133_status_grievance_submitted",
  "p133_login_required"
];

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase133-jwt-secret-2026-abcdefghijklmnop",
  PII_ENCRYPTION_KEY: "phase133-pii-key-2026-abcdefghijklmnop",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart.in",
  PUBLIC_API_BASE_URL: "https://electromart.in/api",
  CORS_ALLOWED_ORIGINS: "https://electromart.in",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase133abcdef",
  RAZORPAY_KEY_SECRET: "phase133-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase133-razorpay-webhook-secret-2026",
  GSTIN_PROVIDER: "cleartax",
  GSTIN_API_KEY: "phase133-cleartax-api-key-2026",
  OTP_HASH_PEPPER: "phase133-otp-pepper-2026-abcdefghijkl",
  PHONE_VERIFICATION_MODE: "simulated",
  ORDER_NOTIFICATION_SMS_MODE: "simulated",
  ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated",
  ORDER_NOTIFICATION_EMAIL_MODE: "simulated",
  ALLOW_PASSWORD_AUTH_FALLBACK: "false",
  ALLOW_SEEDED_DEMO_USERS: "false",
  ALERT_INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN,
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

function daysAgo(days, fromMs = Date.now()) {
  return new Date(fromMs - days * 24 * 60 * 60 * 1000).toISOString();
}

function buildFixtureDb() {
  const now = Date.now();
  return {
    users: [
      {
        id: OWNER_ID,
        name: "Phase 133 Owner",
        email: OWNER_EMAIL,
        mobile: "+919800001331",
        role: "customer",
        sessionVersion: 1,
        passwordHash: "hash-secret-owner-133",
        passwordSalt: "salt-secret-owner-133",
        address: "1 Privacy Road, New Delhi 110001",
        addresses: [{ label: "Home", line1: "1 Privacy Road", city: "New Delhi", pincode: "110001" }],
        security: { twoFactorSecret: "TOTP-SECRET-OWNER-133", backupCodes: ["998877"] },
        socialConsent: { version: "2026-12-15", provider: "google", grantedAt: daysAgo(90, now) },
        authActivity: [{ event: "login", ip: "10.0.0.133", at: daysAgo(5, now) }],
        createdAt: "2024-01-01T00:00:00.000Z"
      },
      {
        id: OTHER_ID,
        name: "Phase 133 Other",
        email: OTHER_EMAIL,
        mobile: "+919800001332",
        role: "customer",
        sessionVersion: 1,
        passwordHash: "hash-secret-other-133",
        passwordSalt: "salt-secret-other-133",
        address: "2 Private Lane, Pune 411001",
        security: { twoFactorSecret: "TOTP-SECRET-OTHER-133" },
        createdAt: "2024-02-01T00:00:00.000Z"
      },
      {
        id: ADMIN_ID,
        name: "Phase 133 Admin",
        email: ADMIN_EMAIL,
        mobile: "+919800001333",
        role: "admin",
        sessionVersion: 1,
        passwordHash: "hash-secret-admin-133",
        passwordSalt: "salt-secret-admin-133",
        security: {},
        createdAt: "2024-01-01T00:00:00.000Z"
      }
    ],
    products: [],
    orders: [
      {
        id: "order-owner-1",
        userId: OWNER_ID,
        customerName: "Phase 133 Owner",
        customerEmail: OWNER_EMAIL,
        customerMobile: "+919800001331",
        shippingAddress: "1 Privacy Road, New Delhi 110001",
        billingAddress: "1 Privacy Road, New Delhi 110001",
        items: [{ productId: "prod-133", name: "ElectroMart Phone", quantity: 1, price: 1999, lineTotal: 1999 }],
        subtotal: 1999,
        tax: 359.82,
        shipping: 0,
        total: 2358.82,
        status: "Delivered",
        paymentStatus: "paid",
        paymentId: "pay_owner_133_1",
        invoiceNumber: "EM-INV-133-0001",
        createdAt: daysAgo(40, now),
        updatedAt: daysAgo(38, now)
      },
      {
        id: "order-owner-2",
        userId: OWNER_ID,
        customerName: "Phase 133 Owner",
        customerEmail: OWNER_EMAIL,
        customerMobile: "+919800001331",
        shippingAddress: "1 Privacy Road, New Delhi 110001",
        items: [{ productId: "prod-133b", name: "ElectroMart Cable", quantity: 1, price: 500, lineTotal: 500 }],
        subtotal: 500,
        tax: 90,
        shipping: 0,
        total: 590,
        status: "Cancelled",
        paymentStatus: "refunded",
        createdAt: daysAgo(20, now),
        updatedAt: daysAgo(19, now)
      },
      {
        id: "order-other-1",
        userId: OTHER_ID,
        customerName: "Phase 133 Other",
        customerEmail: OTHER_EMAIL,
        customerMobile: "+919800001332",
        shippingAddress: "2 Private Lane, Pune 411001",
        items: [{ productId: "prod-133c", name: "ElectroMart Charger", quantity: 1, price: 777, lineTotal: 777 }],
        subtotal: 777,
        tax: 139.86,
        shipping: 0,
        total: 916.86,
        status: "Delivered",
        paymentStatus: "paid",
        createdAt: daysAgo(15, now),
        updatedAt: daysAgo(14, now)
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
    paymentWebhookEvents: [],
    privacyConsents: [
      {
        id: "consent-seed-owner",
        userId: OWNER_ID,
        version: "dpdp-gdpr-2026.1",
        essential: true,
        analytics: false,
        marketing: false,
        action: "granted",
        source: "seed",
        createdAt: daysAgo(10, now)
      },
      {
        id: "consent-seed-other",
        userId: OTHER_ID,
        version: "dpdp-gdpr-2026.1",
        essential: true,
        analytics: true,
        marketing: false,
        action: "granted",
        source: "seed",
        createdAt: daysAgo(10, now)
      }
    ],
    privacyGrievances: [
      {
        id: "grievance-other-1",
        ticketId: "GRV-OTHER-SEED-1",
        userId: OTHER_ID,
        email: OTHER_EMAIL,
        category: "privacy",
        subject: "Seed grievance for SLA breach",
        description: "Old open grievance used to verify SLA breach reporting.",
        status: "open",
        createdAt: daysAgo(20, now),
        updatedAt: daysAgo(20, now),
        timeline: [{ status: "open", at: daysAgo(20, now), note: "Submitted" }]
      }
    ],
    privacyAuditLog: [],
    backInStockRequests: [],
    backInStockNotifications: [],
    telemetryEvents: [],
    securityAuditLog: [],
    adminAuditTrail: [],
    trustScoreEvents: [],
    trustScoreProfiles: {},
    paymentSourceReservations: [],
    exchangeQuotes: [],
    payments: [],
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
const { resetRateLimitStore } = require("../src/middleware/rateLimiter");
const {
  evaluateAlertRules,
  resolveAlertDeliveryConfig,
  resolveAlertPolicyConfig,
  redactAlertPayload,
  deliverAlertPayload,
  readAlertDeadLetters,
  runAlertDeliveryDrill
} = require("../src/lib/alertingPolicy");
const { runAlertPolicyCheck } = require("../src/jobs/runAlertPolicyCheck");
const {
  runPrivacyRetentionPurge
} = require("../src/lib/privacyRetention");
const {
  resolvePrivacyRetentionSchedulerConfig,
  runPrivacyRetentionPurgeNow,
  startPrivacyRetentionScheduler,
  stopPrivacyRetentionScheduler
} = require("../src/lib/privacyRetentionScheduler");
const { getManagedTableDefinitions } = require("../src/lib/sqliteStore");
const { OTP_PURPOSES } = require("../src/lib/otpSecurity");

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

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.beforeEach(() => {
  fixtureDb = buildFixtureDb();
  resetRateLimitStore();
});

test.after(async () => {
  stopPrivacyRetentionScheduler();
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
   1. Metrics probe fix: scoped internal token + direct internal snapshot
   -------------------------------------------------------------------------- */
test("phase133: metrics alert probe uses direct internal call or scoped token without weakening /api/metrics", async () => {
  const anonymous = await fetchJson("/api/metrics");
  assert.equal(anonymous.response.status, 401);

  const wrongToken = await fetchJson("/api/metrics", {
    headers: { "x-em-internal-token": "wrong-phase133-token" }
  });
  assert.equal(wrongToken.response.status, 401);

  const internal = await fetchJson("/api/metrics", {
    headers: { "x-em-internal-token": INTERNAL_TOKEN }
  });
  assert.equal(internal.response.status, 200);
  assert.equal(typeof internal.body.requests, "object");

  const customer = await fetchJson("/api/metrics", { headers: authHeaders(OWNER_ID) });
  assert.equal(customer.response.status, 403);

  const admin = await fetchJson("/api/metrics", { headers: authHeaders(ADMIN_ID) });
  assert.equal(admin.response.status, 200);

  const nowIso = new Date().toISOString();
  const freshBackup = { version: 1, entries: [{ id: "backup-fresh", createdAt: nowIso }] };
  const direct = await runAlertPolicyCheck({
    metricsMode: "direct",
    healthSnapshot: { ok: true, service: "electromart-backend", status: "ok" },
    getMetricsSnapshot: () => ({
      requests: {
        lastFiveMinutes: 120,
        errorRateLastFiveMinutes: 0.5,
        duration: { averageMs: 85, maxMs: 240 }
      }
    }),
    backupManifest: freshBackup,
    env: {},
    now: nowIso
  });
  assert.equal(direct.source.metricsProbe, "internal");
  assert.equal(direct.alerts.some((item) => item.id === "backend-monitoring-endpoint-unreachable"), false);
  assert.equal(direct.hasAlerts, false);

  const remote = await runAlertPolicyCheck({
    apiBaseUrl: `${baseUrl}/api`,
    metricsMode: "remote",
    backupManifest: freshBackup,
    env: { ...process.env, ALERT_INTERNAL_SERVICE_TOKEN: INTERNAL_TOKEN },
    now: nowIso
  });
  assert.equal(remote.source.metricsProbe, "remote-token");
  assert.equal(remote.alerts.some((item) => item.id === "backend-monitoring-endpoint-unreachable"), false);
});

/* --------------------------------------------------------------------------
   2. Alert rule matrix
   -------------------------------------------------------------------------- */
test("phase133: alert rules cover payment, webhook, reconciliation, disputes, backup, restore, SQLite, disk, readiness and 5xx", () => {
  const nowMs = Date.parse("2026-12-29T10:00:00.000Z");
  const now = new Date(nowMs).toISOString();
  const config = resolveAlertPolicyConfig({});
  const healthyMetrics = {
    requests: {
      lastFiveMinutes: 120,
      errorRateLastFiveMinutes: 0.5,
      duration: { averageMs: 120, maxMs: 600 }
    }
  };
  const healthyOps = {
    paymentFailures: 0,
    webhookFailures: 0,
    reconciliationMismatches: 0,
    disputesOpen: 0,
    restoreDrill: { ok: true, status: "passed", lastRunAt: daysAgo(1, nowMs) },
    sqlite: { integrityOk: true, walOk: true },
    disk: { usagePercent: 42 },
    readiness: { ok: true, status: "ready" }
  };
  const healthyBackup = {
    entries: [{ id: "backup-fresh", createdAt: daysAgo(1, nowMs) }]
  };

  const healthy = evaluateAlertRules({
    healthSnapshot: { ok: true, service: "electromart-backend", status: "ok" },
    metricsSnapshot: healthyMetrics,
    backupManifest: healthyBackup,
    operationsSnapshot: healthyOps,
    config,
    now
  });
  assert.equal(healthy.hasAlerts, false, JSON.stringify(healthy.alerts));

  const failing = evaluateAlertRules({
    healthSnapshot: { ok: true, service: "electromart-backend", status: "ok" },
    metricsSnapshot: {
      requests: {
        lastFiveMinutes: 300,
        errorRateLastFiveMinutes: 12.5,
        duration: { averageMs: 2500, maxMs: 8000 }
      }
    },
    backupManifest: {
      entries: [{ id: "backup-stale", createdAt: daysAgo(30, nowMs) }]
    },
    operationsSnapshot: {
      paymentFailures: 4,
      webhookFailures: 3,
      reconciliationMismatches: 2,
      disputesOpen: 2,
      restoreDrill: { ok: false, status: "failed", lastRunAt: daysAgo(1, nowMs) },
      sqlite: {
        integrityOk: false,
        walOk: false,
        integrity: "failed",
        walCheckpoint: "failed"
      },
      disk: { usagePercent: 94.5 },
      readiness: { ok: false, status: "not_ready" }
    },
    config,
    now
  });

  const ids = failing.alerts.map((item) => item.id);
  [
    "backend-http-error-rate-high",
    "backend-http-latency-avg-high",
    "backend-http-latency-max-high",
    "backup-stale",
    "payment-failure-detected",
    "payment-webhook-failure-detected",
    "payment-reconciliation-mismatch",
    "payment-dispute-open",
    "restore-drill-failed",
    "sqlite-integrity-failed",
    "sqlite-wal-failed",
    "disk-usage-high",
    "backend-readiness-failed"
  ].forEach((expectedId) => {
    assert.ok(ids.includes(expectedId), `missing alert ${expectedId}; got ${ids.join(", ")}`);
  });
  failing.alerts.forEach((item) => {
    assert.equal(typeof item.runbookUrl, "string");
    assert.ok(item.runbookUrl.includes("#"), `alert ${item.id} must link to a runbook anchor`);
    assert.ok(item.escalationTargets.length > 0);
  });
});

/* --------------------------------------------------------------------------
   3. Outbound alert delivery, redaction, retries, dead letters and drill
   -------------------------------------------------------------------------- */
test("phase133: alert delivery adapters redact secrets, retry with backoff, dead-letter failures and run a drill", async () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "em-phase133-alerts-"));
  const deadLetterFile = path.join(tempDir, "dead-letters.json");
  try {
    const env = {
      ALERT_SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/T133/B133/XXXX",
      ALERT_DISCORD_WEBHOOK_URL: "https://discord.com/api/webhooks/133/phase133-secret",
      ALERT_WEBHOOK_URL: "https://alerts.electromart.in/hook",
      ALERT_EMAIL_RECIPIENTS: "ops-oncall@electromart.in,security@electromart.in",
      SMTP_HOST: "smtp.electromart.in",
      SMTP_PORT: "587",
      SMTP_SECURE: "false",
      SMTP_USER: "alerts@electromart.in",
      SMTP_PASS: "smtp-secret-pass-133",
      SMTP_FROM_EMAIL: "alerts@electromart.in",
      ALERT_DEAD_LETTER_FILE: deadLetterFile,
      ALERT_DELIVERY_MAX_ATTEMPTS: "3",
      ALERT_DELIVERY_RETRY_BASE_MS: "20"
    };
    const config = resolveAlertDeliveryConfig(env);
    assert.equal(config.smtp.configured, true);
    assert.equal(config.smtp.host, "smtp.electromart.in");
    assert.deepEqual(config.emailRecipients, ["ops-oncall@electromart.in", "security@electromart.in"]);
    assert.equal(config.deadLetterFile, deadLetterFile);
    const channels = config.webhookTargets.map((target) => target.channel).sort();
    assert.deepEqual(channels, ["discord", "slack", "webhook"]);

    const rawPayload = {
      id: "payment-failure-detected",
      severity: "high",
      service: "electromart-backend",
      summary: "Payment capture failure token=summary-secret password=summary-pass",
      context: {
        safe: "visible-context",
        token: "ctx-token-secret",
        apiKey: "ctx-api-key-secret",
        nested: {
          razorpayKeySecret: "ctx-razorpay-secret",
          url: "https://alerts.electromart.in/cb?token=query-secret&ok=1"
        }
      },
      stack: "Error: Authorization: Bearer stack-secret-value"
    };
    const redacted = redactAlertPayload(rawPayload);
    const redactedText = JSON.stringify(redacted);
    [
      "summary-secret",
      "summary-pass",
      "ctx-token-secret",
      "ctx-api-key-secret",
      "ctx-razorpay-secret",
      "query-secret",
      "stack-secret-value"
    ].forEach((secret) => {
      assert.equal(redactedText.includes(secret), false, `redacted payload leaked ${secret}`);
    });
    assert.ok(redactedText.includes("visible-context"));
    assert.equal(redacted.id, "payment-failure-detected");

    const attempts = [];
    const sleeps = [];
    const retryResult = await deliverAlertPayload(rawPayload, {
      env: {},
      webhookTargets: [{ url: "https://alerts.electromart.in/hook", channel: "webhook" }],
      emailRecipients: [],
      maxAttempts: 3,
      retryBaseMs: 20,
      sleep: async (ms) => { sleeps.push(ms); },
      fetchImpl: async (url, init) => {
        attempts.push({ url, body: init && init.body ? String(init.body) : "" });
        if (attempts.length < 3) {
          return { ok: false, status: 500, text: async () => "temporary failure" };
        }
        return { ok: true, status: 200, text: async () => "ok" };
      }
    });
    assert.equal(retryResult.ok, true);
    assert.equal(attempts.length, 3);
    assert.equal(sleeps.length, 2);
    assert.ok(sleeps[0] >= 20);
    assert.ok(sleeps[1] > sleeps[0], "retry backoff must increase between attempts");
    assert.equal(attempts[0].body.includes("ctx-token-secret"), false);
    assert.equal(attempts[0].body.includes("visible-context"), true);

    const failedDelivery = await deliverAlertPayload(rawPayload, {
      env: {},
      webhookTargets: [{ url: "https://alerts.electromart.in/hook", channel: "webhook" }],
      emailRecipients: [],
      maxAttempts: 2,
      retryBaseMs: 5,
      deadLetterFile,
      sleep: async () => {},
      fetchImpl: async () => ({ ok: false, status: 503, text: async () => "down" })
    });
    assert.equal(failedDelivery.ok, false);
    assert.equal(failedDelivery.deadLetters.length, 1);
    assert.equal(fs.existsSync(deadLetterFile), true);
    const deadLetters = readAlertDeadLetters({ deadLetterFile });
    assert.equal(deadLetters.length, 1);
    assert.equal(deadLetters[0].payload.id, "payment-failure-detected");
    assert.equal(deadLetters[0].attempts, 2);
    assert.equal(JSON.stringify(deadLetters[0]).includes("ctx-token-secret"), false);

    const mailCalls = [];
    const smtpResult = await deliverAlertPayload(rawPayload, {
      env: {},
      webhookTargets: [],
      emailRecipients: ["ops-oncall@electromart.in"],
      maxAttempts: 1,
      smtp: {
        configured: true,
        host: "smtp.electromart.in",
        port: 587,
        secure: false,
        user: "alerts@electromart.in",
        pass: "smtp-secret-pass-133",
        from: "alerts@electromart.in"
      },
      smtpTransport: {
        sendMail: async (mail) => {
          mailCalls.push(mail);
          return { messageId: "smtp-phase133-ok" };
        }
      },
      sleep: async () => {}
    });
    assert.equal(smtpResult.ok, true);
    assert.equal(mailCalls.length, 1);
    assert.equal(mailCalls[0].to, "ops-oncall@electromart.in");
    assert.match(mailCalls[0].subject, /ElectroMart/);
    assert.equal(String(mailCalls[0].text).includes("ctx-token-secret"), false);

    const drillCalls = [];
    const drill = await runAlertDeliveryDrill({
      env,
      fetchImpl: async (url, init) => {
        drillCalls.push({ url, body: init && init.body ? String(init.body) : "" });
        return { ok: true, status: 200, text: async () => "ok" };
      },
      smtpTransport: {
        sendMail: async (mail) => {
          drillCalls.push({ mail });
          return { messageId: "drill-mail-ok" };
        }
      },
      sleep: async () => {},
      now: "2026-12-29T10:30:00.000Z"
    });
    assert.equal(drill.drill, true);
    assert.equal(drill.ok, true);
    assert.ok(drill.deliveredCount >= 4, "drill must exercise slack, discord, webhook and SMTP");
    assert.equal(drill.failedCount, 0);
    assert.ok(drillCalls.length >= 4);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

/* --------------------------------------------------------------------------
   4. Privacy export: authentication, IDOR protection and secret redaction
   -------------------------------------------------------------------------- */
test("phase133: privacy export is authenticated, IDOR-safe and redacts secrets", async () => {
  const anonymous = await fetchJson("/api/privacy/export");
  assert.equal(anonymous.response.status, 401);

  const exported = await fetchJson("/api/privacy/export", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(exported.response.status, 200, JSON.stringify(exported.body));
  assert.match(String(exported.response.headers.get("cache-control") || ""), /no-store/);
  assert.equal(exported.body.ok, true);
  assert.equal(exported.body.data.profile.id, OWNER_ID);
  assert.equal(exported.body.data.profile.email, OWNER_EMAIL);
  assert.equal(exported.body.data.orders.length, 2);
  assert.ok(exported.body.data.orders.every((order) => order.userId === OWNER_ID));
  assert.equal(exported.body.data.consents.length, 1);
  assert.equal(exported.body.data.grievances.length, 0);
  assert.equal(exported.body.data.retention.statutoryRetentionYears, 8);

  const serialized = JSON.stringify(exported.body);
  [
    "hash-secret-owner-133",
    "salt-secret-owner-133",
    "TOTP-SECRET-OWNER-133",
    "998877",
    OTHER_EMAIL,
    OTHER_ID,
    "order-other-1"
  ].forEach((forbidden) => {
    assert.equal(serialized.includes(forbidden), false, `export must not disclose ${forbidden}`);
  });

  const idor = await fetchJson(`/api/privacy/export?userId=${encodeURIComponent(OTHER_ID)}`, {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(idor.response.status, 403);
  assert.equal(idor.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  assert.equal(
    fixtureDb.privacyAuditLog.some((entry) => entry.action === "privacy_export" && entry.userId === OWNER_ID),
    true,
    "export must write a privacy audit entry"
  );
});

/* --------------------------------------------------------------------------
   5. OTP step-up deletion: anonymize PII, preserve statutory records
   -------------------------------------------------------------------------- */
test("phase133: privacy delete requires OTP step-up, anonymizes PII and preserves 8-year statutory records", async () => {
  const preDeletionToken = tokenFor(OWNER_ID);
  const requested = await postJson("/api/privacy/delete/otp", {
    channel: "email",
    confirm: true
  }, authHeaders(OWNER_ID));
  assert.equal(requested.response.status, 200, JSON.stringify(requested.body));
  assert.equal(requested.body.ok, true);
  assert.match(String(requested.body.challengeId), /^[0-9a-f-]{36}$/i);
  assert.match(String(requested.body.otpPreview), /^\d{6}$/);
  assert.equal(JSON.stringify(requested.body).includes(OWNER_EMAIL), false);

  const wrongOtp = requested.body.otpPreview === "000000" ? "111111" : "000000";
  const rejected = await postJson("/api/privacy/delete", {
    challengeId: requested.body.challengeId,
    otp: wrongOtp,
    confirm: true
  }, authHeaders(OWNER_ID));
  assert.equal(rejected.response.status, 400);
  assert.equal(fixtureDb.users.find((user) => user.id === OWNER_ID).deletedAt, undefined);

  // Re-request is subject to cooldown, so verify the original challenge with the right code.
  const deleted = await postJson("/api/privacy/delete", {
    challengeId: requested.body.challengeId,
    otp: requested.body.otpPreview,
    confirm: true
  }, authHeaders(OWNER_ID));
  assert.equal(deleted.response.status, 200, JSON.stringify(deleted.body));
  assert.equal(deleted.body.ok, true);
  assert.equal(deleted.body.anonymized, true);
  assert.equal(deleted.body.retained.statutoryRetentionYears, 8);
  assert.equal(deleted.body.retained.ordersPreserved, 2);
  assert.equal(typeof deleted.body.anonymizedAt, "string");

  const anonymizedUser = fixtureDb.users.find((user) => user.id === OWNER_ID);
  assert.equal(anonymizedUser.anonymized, true);
  assert.equal(anonymizedUser.name, "Deleted Customer");
  assert.equal(anonymizedUser.mobile, "");
  assert.equal(anonymizedUser.passwordHash, "");
  assert.equal(anonymizedUser.passwordSalt, "");
  assert.equal(anonymizedUser.address, "");
  assert.equal(anonymizedUser.email.includes(OWNER_EMAIL), false);
  assert.equal(anonymizedUser.sessionVersion, 2);
  assert.equal(anonymizedUser.deletedAt !== undefined, true);
  const userText = JSON.stringify(anonymizedUser);
  ["hash-secret-owner-133", "salt-secret-owner-133", "TOTP-SECRET-OWNER-133", "+919800001331"].forEach((secret) => {
    assert.equal(userText.includes(secret), false, `anonymized user leaked ${secret}`);
  });

  const ownerOrders = fixtureDb.orders.filter((order) => order.userId === OWNER_ID);
  assert.equal(ownerOrders.length, 2);
  const firstOrder = ownerOrders.find((order) => order.id === "order-owner-1");
  assert.equal(firstOrder.total, 2358.82);
  assert.equal(firstOrder.subtotal, 1999);
  assert.equal(firstOrder.invoiceNumber, "EM-INV-133-0001");
  assert.equal(firstOrder.paymentId, "pay_owner_133_1");
  assert.equal(firstOrder.items.length, 1);
  assert.equal(firstOrder.anonymized, true);
  assert.equal(firstOrder.statutoryRetentionYears, 8);
  assert.equal(firstOrder.retentionClass, "statutory-financial");
  assert.equal(typeof firstOrder.retentionUntil, "string");
  const orderText = JSON.stringify(ownerOrders);
  [
    OWNER_EMAIL,
    "+919800001331",
    "Phase 133 Owner",
    "1 Privacy Road, New Delhi 110001"
  ].forEach((pii) => {
    assert.equal(orderText.includes(pii), false, `preserved order record leaked ${pii}`);
  });

  const otherOrder = fixtureDb.orders.find((order) => order.id === "order-other-1");
  assert.equal(otherOrder.customerEmail, OTHER_EMAIL);
  assert.equal(otherOrder.anonymized, undefined);

  const otherUser = fixtureDb.users.find((user) => user.id === OTHER_ID);
  assert.equal(otherUser.name, "Phase 133 Other");
  assert.equal(otherUser.email, OTHER_EMAIL);

  assert.equal(
    fixtureDb.privacyAuditLog.some((entry) => entry.action === "privacy_delete_completed" && entry.userId === OWNER_ID),
    true,
    "delete must write a privacy audit entry"
  );

  const oldTokenCall = await fetchJson("/api/privacy/export", {
    headers: { Authorization: `Bearer ${preDeletionToken}` }
  });
  assert.equal(oldTokenCall.response.status, 401, "session version bump must revoke pre-deletion tokens");
});

/* --------------------------------------------------------------------------
   6. Consent ledger + grievance SLA tracking + admin SLA visibility
   -------------------------------------------------------------------------- */
test("phase133: consent ledger is versioned/audited and grievance tickets enforce SLA and IDOR checks", async () => {
  const anonymizedConsent = await postJson("/api/privacy/consent", {
    analytics: true,
    marketing: false,
    source: "privacy-page"
  }, authHeaders(OWNER_ID));
  assert.equal(anonymizedConsent.response.status, 200, JSON.stringify(anonymizedConsent.body));
  assert.equal(anonymizedConsent.body.ok, true);
  assert.equal(anonymizedConsent.body.consentVersion, "dpdp-gdpr-2026.1");
  assert.equal(anonymizedConsent.body.consent.version, "dpdp-gdpr-2026.1");
  assert.equal(anonymizedConsent.body.consent.essential, true);
  assert.equal(anonymizedConsent.body.consent.analytics, true);
  assert.equal(anonymizedConsent.body.consent.action, "granted");

  const withdrawn = await postJson("/api/privacy/consent", {
    analytics: false,
    marketing: false,
    source: "privacy-page"
  }, authHeaders(OWNER_ID));
  assert.equal(withdrawn.response.status, 200);
  assert.equal(withdrawn.body.consent.analytics, false);
  assert.equal(withdrawn.body.consent.action, "withdrawn");

  const consentGet = await fetchJson("/api/privacy/consent", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(consentGet.response.status, 200);
  assert.equal(consentGet.body.consentVersion, "dpdp-gdpr-2026.1");
  assert.equal(consentGet.body.currentConsent.analytics, false);
  assert.ok(consentGet.body.history.length >= 3);
  assert.ok(consentGet.body.history.every((entry) => entry.userId === OWNER_ID));
  assert.equal(
    fixtureDb.privacyAuditLog.some((entry) => entry.action === "privacy_consent_recorded" && entry.userId === OWNER_ID),
    true
  );

  const createdGrievance = await postJson("/api/privacy/grievance", {
    category: "privacy",
    subject: "Data correction request",
    description: "Please correct my saved delivery address."
  }, authHeaders(OWNER_ID));
  assert.equal(createdGrievance.response.status, 201, JSON.stringify(createdGrievance.body));
  assert.equal(createdGrievance.body.ok, true);
  const grievance = createdGrievance.body.grievance;
  assert.match(String(grievance.ticketId), /^GRV-/);
  assert.equal(grievance.status, "open");
  assert.equal(grievance.sla.acknowledgmentDueAt, new Date(Date.parse(grievance.createdAt) + 48 * 60 * 60 * 1000).toISOString());
  assert.equal(grievance.sla.resolutionDueAt, new Date(Date.parse(grievance.createdAt) + 15 * 24 * 60 * 60 * 1000).toISOString());
  assert.equal(grievance.sla.acknowledgmentBreached, false);
  assert.equal(grievance.sla.resolutionBreached, false);

  const list = await fetchJson("/api/privacy/grievance", { headers: authHeaders(OWNER_ID) });
  assert.equal(list.response.status, 200);
  assert.equal(list.body.grievances.length, 1);
  assert.equal(list.body.grievances[0].ticketId, grievance.ticketId);

  const foreign = await fetchJson("/api/privacy/grievance/grievance-other-1", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(foreign.response.status, 403);
  assert.equal(foreign.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const ownOther = await fetchJson("/api/privacy/grievance/grievance-other-1", {
    headers: authHeaders(OTHER_ID)
  });
  assert.equal(ownOther.response.status, 200);
  assert.equal(ownOther.body.grievance.ticketId, "GRV-OTHER-SEED-1");

  const adminDenied = await fetchJson("/api/privacy/admin/grievances", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(adminDenied.response.status, 403);

  const adminList = await fetchJson("/api/privacy/admin/grievances", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(adminList.response.status, 200);
  const seeded = adminList.body.grievances.find((item) => item.id === "grievance-other-1");
  assert.ok(seeded);
  assert.equal(seeded.sla.resolutionBreached, true);
  assert.equal(seeded.sla.acknowledgmentBreached, true);
  assert.ok(adminList.body.summary.resolutionBreaches >= 1);

  const resolved = await patchJson("/api/privacy/admin/grievances/grievance-other-1", {
    status: "resolved",
    resolutionSummary: "Address record verified and corrected."
  }, authHeaders(ADMIN_ID));
  assert.equal(resolved.response.status, 200, JSON.stringify(resolved.body));
  assert.equal(resolved.body.grievance.status, "resolved");
  assert.equal(typeof resolved.body.grievance.resolvedAt, "string");

  const resolvedByCustomer = await patchJson("/api/privacy/admin/grievances/grievance-other-1", {
    status: "open"
  }, authHeaders(OWNER_ID));
  assert.equal(resolvedByCustomer.response.status, 403);
});

/* --------------------------------------------------------------------------
   7. Retention purge dry-run/apply + scheduler wiring
   -------------------------------------------------------------------------- */
test("phase133: retention purge dry-run reports without mutating and apply removes only stale records", async () => {
  const nowMs = Date.parse("2026-12-29T12:00:00.000Z");
  const nowIso = new Date(nowMs).toISOString();
  const db = {
    authOtpChallenges: [
      { id: "auth-old", purpose: "login", status: "used", createdAt: daysAgo(45, nowMs), expiresAt: daysAgo(45, nowMs) },
      { id: "auth-fresh", purpose: "login", status: "used", createdAt: daysAgo(2, nowMs), expiresAt: daysAgo(2, nowMs) },
      { id: "auth-pending", purpose: "login", status: "pending", createdAt: nowIso, expiresAt: new Date(nowMs + 300000).toISOString() }
    ],
    orderOtpChallenges: [
      { id: "order-old", purpose: "cancel", status: "expired", createdAt: daysAgo(60, nowMs), expiresAt: daysAgo(60, nowMs) },
      { id: "order-fresh", purpose: "cancel", status: "expired", createdAt: daysAgo(1, nowMs), expiresAt: daysAgo(1, nowMs) }
    ],
    paymentWebhookEvents: [
      { id: "wh-old-processed", event: "payment.captured", status: "processed", createdAt: daysAgo(120, nowMs) },
      { id: "wh-fresh-processed", event: "payment.captured", status: "processed", createdAt: daysAgo(5, nowMs) },
      { id: "wh-old-failed", event: "payment.failed", status: "failed", createdAt: daysAgo(200, nowMs) }
    ],
    backInStockRequests: [
      { id: "bis-old", productId: "p1", email: "old@electromart.test", status: "notified", createdAt: daysAgo(200, nowMs) },
      { id: "bis-fresh", productId: "p1", email: "fresh@electromart.test", status: "active", createdAt: daysAgo(10, nowMs) }
    ],
    backInStockNotifications: [
      { id: "bisn-old", requestId: "bis-old", productId: "p1", email: "old@electromart.test", status: "sent", createdAt: daysAgo(200, nowMs) },
      { id: "bisn-fresh", requestId: "bis-fresh", productId: "p1", email: "fresh@electromart.test", status: "sent", createdAt: daysAgo(5, nowMs) }
    ],
    telemetryEvents: [
      { id: "tel-old", type: "perf", createdAt: daysAgo(90, nowMs) },
      { id: "tel-fresh", type: "perf", createdAt: daysAgo(2, nowMs) }
    ],
    webVitalsEvents: [
      { id: "vital-old", metric: "LCP", createdAt: daysAgo(60, nowMs) },
      { id: "vital-fresh", metric: "LCP", createdAt: daysAgo(1, nowMs) }
    ]
  };
  const before = JSON.stringify(db);

  const dry = runPrivacyRetentionPurge(db, { now: nowIso, apply: false });
  assert.equal(dry.dryRun, true);
  assert.equal(dry.apply, false);
  assert.equal(dry.collections.authOtpChallenges.removed, 1);
  assert.equal(dry.collections.orderOtpChallenges.removed, 1);
  assert.equal(dry.collections.paymentWebhookEvents.removed, 1);
  assert.equal(dry.collections.backInStockRequests.removed, 1);
  assert.equal(dry.collections.backInStockNotifications.removed, 1);
  assert.equal(dry.collections.telemetryEvents.removed, 1);
  assert.equal(dry.collections.webVitalsEvents.removed, 1);
  assert.ok(dry.totals.removed >= 7);
  assert.equal(JSON.stringify(db), before, "dry-run must not mutate the snapshot");

  const applied = runPrivacyRetentionPurge(db, { now: nowIso, apply: true });
  assert.equal(applied.dryRun, false);
  assert.equal(applied.apply, true);
  assert.equal(applied.totals.removed, dry.totals.removed);
  assert.deepEqual(db.authOtpChallenges.map((item) => item.id), ["auth-fresh", "auth-pending"]);
  assert.deepEqual(db.orderOtpChallenges.map((item) => item.id), ["order-fresh"]);
  assert.deepEqual(db.paymentWebhookEvents.map((item) => item.id).sort(), ["wh-fresh-processed", "wh-old-failed"]);
  assert.deepEqual(db.backInStockRequests.map((item) => item.id), ["bis-fresh"]);
  assert.deepEqual(db.backInStockNotifications.map((item) => item.id), ["bisn-fresh"]);
  assert.deepEqual(db.telemetryEvents.map((item) => item.id), ["tel-fresh"]);
  assert.deepEqual(db.webVitalsEvents.map((item) => item.id), ["vital-fresh"]);

  const schedulerConfig = resolvePrivacyRetentionSchedulerConfig({
    enabled: true,
    intervalMinutes: 60,
    runOnStart: false
  });
  assert.equal(schedulerConfig.enabled, true);
  assert.equal(schedulerConfig.intervalMs, 60 * 60 * 1000);
  assert.equal(startPrivacyRetentionScheduler({ enabled: false }), null);
  stopPrivacyRetentionScheduler();
  assert.equal(typeof startPrivacyRetentionScheduler, "function");
  assert.equal(typeof stopPrivacyRetentionScheduler, "function");

  // Scheduler run-now path uses the shared write-lock + readDb/writeDb pattern.
  fixtureDb.authOtpChallenges.push({
    id: "scheduler-old-otp",
    purpose: "login",
    status: "used",
    createdAt: "2024-01-01T00:00:00.000Z",
    expiresAt: "2024-01-01T00:05:00.000Z"
  });
  fixtureDb.telemetryEvents.push({
    id: "scheduler-old-telemetry",
    type: "perf",
    createdAt: "2024-01-01T00:00:00.000Z"
  });
  const scheduled = await runPrivacyRetentionPurgeNow({ apply: true, trigger: "test" });
  assert.ok(scheduled);
  assert.ok(scheduled.totals.removed >= 2);
  assert.equal(fixtureDb.authOtpChallenges.some((item) => item.id === "scheduler-old-otp"), false);
  assert.equal(fixtureDb.telemetryEvents.some((item) => item.id === "scheduler-old-telemetry"), false);
});

/* --------------------------------------------------------------------------
   8. Compliance docs, runbook, 11-language UI, manifest, roadmap and SQLite
   -------------------------------------------------------------------------- */
test("phase133: compliance docs, runbook, 11-language privacy UI, manifest, roadmap and SQLite schema are updated", () => {
  const readRoot = (relativePath) => fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");

  const dpdpDoc = readRoot("docs/DPDP-GDPR-COMPLIANCE.md");
  [
    "DPDP Act 2023",
    "GDPR",
    "dpdp-gdpr-2026.1",
    "/api/privacy/export",
    "/api/privacy/delete",
    "/api/privacy/consent",
    "/api/privacy/grievance",
    "8-year",
    "48 hours",
    "15 days",
    "Processor DPA Checklist",
    "Breach Notification",
    "Retention Purge"
  ].forEach((needle) => {
    assert.ok(dpdpDoc.includes(needle), `docs/DPDP-GDPR-COMPLIANCE.md must document ${needle}`);
  });

  const gdprDoc = readRoot("docs/GDPR-COMPLIANCE.md");
  ["Phase 133A", "DPDP Act 2023", "/api/privacy/export", "/api/privacy/delete", "Processor DPA Checklist"].forEach((needle) => {
    assert.ok(gdprDoc.includes(needle), `docs/GDPR-COMPLIANCE.md must document ${needle}`);
  });

  const runbook = readRoot("PRODUCTION-INCIDENT-RUNBOOK.md");
  [
    "Alert Delivery Drill",
    "Dead-Letter",
    "payment-failure-detected",
    "payment-webhook-failure-detected",
    "payment-reconciliation-mismatch",
    "payment-dispute-open",
    "restore-drill-failed",
    "sqlite-integrity-failed",
    "sqlite-wal-failed",
    "disk-usage-high",
    "backend-readiness-failed",
    "backend-http-error-rate-high",
    "backup-stale",
    "private-token",
    "x-em-internal-token"
  ].forEach((needle) => {
    assert.ok(runbook.includes(needle), `PRODUCTION-INCIDENT-RUNBOOK.md must document ${needle}`);
  });

  const privacyHtml = readRoot("privacy.html");
  [
    "privacyHub",
    "consentCard",
    "saveConsentBtn",
    "exportDataBtn",
    "deleteDataBtn",
    "grievanceCard",
    "dataRightsStatus",
    "serverConsentBtn",
    "exportServerDataBtn",
    "requestDeleteOtpBtn",
    "confirmDeleteBtn",
    "grievanceForm",
    "submitGrievanceBtn",
    "grievanceStatus",
    "privacyServerStatus",
    "consentVersionLabel",
    "privacyLedgerStatus",
    "electromart_auth_v1"
  ].forEach((needle) => {
    assert.ok(privacyHtml.includes(needle), `privacy.html must include ${needle}`);
  });
  assert.equal(/Amazon/i.test(privacyHtml), false, "privacy.html must remain ElectroMart brand-safe");

  const translations = readRoot("translations.js");
  const phase133Start = translations.indexOf("const PHASE133_PRIVACY_I18N = {");
  assert.ok(phase133Start >= 0, "translations.js must define PHASE133_PRIVACY_I18N");
  const phase133Block = translations.slice(phase133Start);
  P133_I18N_KEYS.forEach((key) => {
    const occurrences = phase133Block.split(`${key}:`).length - 1;
    assert.ok(occurrences >= 11, `${key} must be translated in all 11 languages (found ${occurrences})`);
  });

  const manifest = JSON.parse(readRoot("scripts/ci/active-regression-suite.json"));
  assert.equal(manifest.phaseContracts.phase133, "backend/tests/phase133-observability-privacy.test.js");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, manifest.phaseContracts.phase133)));

  const roadmap = readRoot("ROADMAP.md");
  assert.match(roadmap, /- \[x\] \*\*Phase 133A \(Pre-live mandatory\):\*\*/);

  const managed = getManagedTableDefinitions();
  ["privacyConsents", "privacyGrievances", "privacyAuditLog"].forEach((key) => {
    assert.ok(managed[key], `sqlite managed tables must register ${key}`);
  });
  const sqliteSource = readRoot("backend/src/lib/sqliteStore.js");
  ["privacy_consents", "privacy_grievances", "privacy_audit_log"].forEach((table) => {
    assert.ok(sqliteSource.includes(`CREATE TABLE IF NOT EXISTS ${table} (`), `sqliteStore.js must create ${table}`);
  });

  assert.equal(OTP_PURPOSES.includes("privacy-delete"), true);

  const statusDoc = readRoot("PROJECT_STATUS.md");
  assert.ok(statusDoc.includes("Phase 133A"), "PROJECT_STATUS.md must document Phase 133A");
  const guideDoc = readRoot("DEPLOYMENT_GUIDE.md");
  assert.ok(guideDoc.includes("Phase 133A"), "DEPLOYMENT_GUIDE.md must document Phase 133A");
  const goLiveDoc = readRoot("GO_LIVE_CHECKLIST.md");
  assert.ok(goLiveDoc.includes("Phase 133A"), "GO_LIVE_CHECKLIST.md must document Phase 133A");
});
