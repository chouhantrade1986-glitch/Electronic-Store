#!/usr/bin/env node
/* ==========================================================================
   ElectroMart — production preflight validator (Phase 77)
   --------------------------------------------------------------------------
   Answers one question before a release: "is this environment actually safe
   to serve real customers?" It never writes to the datastore.

   Checks:
     • NODE_ENV / JWT_SECRET / PII_ENCRYPTION_KEY
     • PUBLIC_STORE_BASE_URL / PUBLIC_API_BASE_URL / CORS_ALLOWED_ORIGINS
     • payment provider + Razorpay credentials
     • OTP pepper and SMS/WhatsApp delivery configuration
     • admin bootstrap policy and password-auth fallback
     • datastore provider / SQLite strict normalisation
     • db.json readability (read-only JSON parse, no mutation)

   Usage:
     npm run preflight:prod              # strict: exits 1 on any failure
     npm run preflight:prod -- --audit   # report only, always exit 0
     npm run preflight:prod -- --json    # machine-readable report

   Exit codes: 0 = pass (or audit), 1 = blocking failure (or --strict warn).
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");

const DEFAULT_DB_PATH = path.join(__dirname, "..", "src", "data", "db.json");
const DEFAULT_PROFILE = "production";

const WEAK_SECRET_VALUES = new Set([
  "secret",
  "password",
  "passwd",
  "changeme",
  "change-me",
  "test",
  "testing",
  "admin",
  "jwtsecret",
  "jwt-secret",
  "development",
  "dev-secret-change-me",
  "replace-with-strong-secret",
  "electromart",
  "electromart-secret",
  "123456",
  "12345678",
  "qwerty"
]);

const PLACEHOLDER_TOKENS = [
  "changeme",
  "change-me",
  "example",
  "paste_",
  "placeholder",
  "replace-me",
  "replace-with-strong-secret",
  "your_",
  "your-"
];

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0"]);
const VALID_DB_PROVIDERS = new Set(["json", "sqlite"]);
const VALID_PAYMENT_PROVIDERS = new Set(["simulated", "razorpay"]);
const VALID_PHONE_MODES = new Set(["simulated", "twilio", "disabled"]);
const VALID_MESSAGE_MODES = new Set(["simulated", "twilio", "disabled"]);

function normalizeToken(value) {
  return String(value || "").trim().toLowerCase();
}

function isConfigured(value) {
  return String(value || "").trim().length > 0;
}

function looksWeakSecret(value, minLength = 32) {
  const raw = String(value || "").trim();
  if (!raw) {
    return true;
  }
  const normalized = raw.toLowerCase();
  if (WEAK_SECRET_VALUES.has(normalized)) {
    return true;
  }
  if (PLACEHOLDER_TOKENS.some((token) => normalized.includes(token))) {
    return true;
  }
  if (raw.length < minLength) {
    return true;
  }
  if (/^(.)\1+$/.test(raw)) {
    return true;
  }
  return false;
}

function parseUrl(value) {
  try {
    return new URL(String(value || "").trim());
  } catch (error) {
    return null;
  }
}

function addCheck(checks, id, label, status, detail) {
  checks.push({ id, label, status, detail });
}

function checkPresence(env, checks, key, label) {
  if (!isConfigured(env[key])) {
    addCheck(checks, key, label, "fail", `${key} is not set.`);
    return false;
  }
  addCheck(checks, key, label, "pass", `${key} is set.`);
  return true;
}

function checkSecret(env, checks, key, label, minLength = 32) {
  const value = String(env[key] || "").trim();
  if (!value) {
    addCheck(checks, key, label, "fail", `${key} is not set.`);
    return false;
  }
  if (looksWeakSecret(value, minLength)) {
    addCheck(checks, key, label, "warn", `${key} is set but looks weak/default (length ${value.length}, expected >= ${minLength} random characters).`);
    return false;
  }
  addCheck(checks, key, label, "pass", `${key} is set with a strong value.`);
  return true;
}

function checkHttpsUrl(env, checks, key, label, options = {}) {
  const value = String(env[key] || "").trim();
  if (!value) {
    addCheck(checks, key, label, "fail", `${key} is not set.`);
    return false;
  }
  const url = parseUrl(value);
  if (!url) {
    addCheck(checks, key, label, "fail", `${key} must be a valid absolute URL.`);
    return false;
  }

  const problems = [];
  if (url.protocol !== "https:") {
    problems.push("must use https");
  }
  if (LOCAL_HOSTNAMES.has(url.hostname.toLowerCase()) || url.hostname.toLowerCase().endsWith(".local")) {
    problems.push("must not point to localhost");
  }
  if (url.username || url.password) {
    problems.push("must not include credentials");
  }
  if (options.requireApiPath && !/\/api\/?$/i.test(url.pathname)) {
    problems.push("path must end with /api");
  }

  if (problems.length > 0) {
    addCheck(checks, key, label, "fail", `${key} is invalid: ${problems.join("; ")}.`);
    return false;
  }
  addCheck(checks, key, label, "pass", `${key} is a valid public HTTPS URL.`);
  return true;
}

function checkCorsAllowlist(env, checks) {
  const key = "CORS_ALLOWED_ORIGINS";
  const raw = String(env[key] || "").trim();
  if (!raw) {
    addCheck(checks, key, "CORS allowlist", "fail", `${key} is not set; production must name the allowed storefront origins.`);
    return;
  }

  const entries = raw.split(",").map((item) => item.trim()).filter(Boolean);
  if (entries.length === 0) {
    addCheck(checks, key, "CORS allowlist", "fail", `${key} does not contain any origin.`);
    return;
  }

  const invalid = entries.filter((entry) => {
    const url = parseUrl(entry);
    if (!url) return true;
    if (url.protocol !== "https:") return true;
    if (LOCAL_HOSTNAMES.has(url.hostname.toLowerCase())) return true;
    if (url.username || url.password) return true;
    return false;
  });

  if (invalid.length > 0) {
    addCheck(checks, key, "CORS allowlist", "fail", `${key} contains invalid or insecure origins: ${invalid.join(", ")}.`);
    return;
  }
  addCheck(checks, key, "CORS allowlist", "pass", `${entries.length} HTTPS origin(s) allowed.`);
}

function checkPaymentConfig(env, checks) {
  const provider = normalizeToken(env.PAYMENT_PROVIDER || "simulated") || "simulated";
  if (!VALID_PAYMENT_PROVIDERS.has(provider)) {
    addCheck(checks, "PAYMENT_PROVIDER", "Payment provider", "fail", "PAYMENT_PROVIDER must be one of: simulated, razorpay.");
    return;
  }
  if (provider !== "razorpay") {
    addCheck(checks, "PAYMENT_PROVIDER", "Payment provider", "fail", "PAYMENT_PROVIDER=simulated is not allowed in production; set PAYMENT_PROVIDER=razorpay.");
    return;
  }
  addCheck(checks, "PAYMENT_PROVIDER", "Payment provider", "pass", "PAYMENT_PROVIDER=razorpay.");

  const keyId = String(env.RAZORPAY_KEY_ID || "").trim();
  if (!keyId) {
    addCheck(checks, "RAZORPAY_KEY_ID", "Razorpay key id", "fail", "RAZORPAY_KEY_ID is not set.");
  } else if (!/^rzp_(?:live|test)_[A-Za-z0-9]+$/i.test(keyId)) {
    addCheck(checks, "RAZORPAY_KEY_ID", "Razorpay key id", "warn", "RAZORPAY_KEY_ID does not look like a Razorpay key id (rzp_live_... / rzp_test_...).");
  } else if (!/^rzp_live_/i.test(keyId)) {
    addCheck(checks, "RAZORPAY_KEY_ID", "Razorpay key id", "fail", "RAZORPAY_KEY_ID is an rzp_test_ key; production payments require a live key.");
  } else {
    addCheck(checks, "RAZORPAY_KEY_ID", "Razorpay key id", "pass", "Live Razorpay key id configured.");
  }

  checkSecret(env, checks, "RAZORPAY_KEY_SECRET", "Razorpay key secret", 16);
  checkSecret(env, checks, "RAZORPAY_WEBHOOK_SECRET", "Razorpay webhook secret", 16);
}

function checkMessagingConfig(env, checks) {
  checkSecret(env, checks, "OTP_HASH_PEPPER", "OTP hash pepper", 16);
  if (normalizeToken(env.OTP_HASH_PEPPER) === "electromart-otp-pepper-v1") {
    addCheck(checks, "OTP_HASH_PEPPER", "OTP hash pepper", "warn", "OTP_HASH_PEPPER is still the public development default; rotate it before launch.");
  }

  const phoneMode = normalizeToken(env.PHONE_VERIFICATION_MODE || "simulated") || "simulated";
  const smsMode = normalizeToken(env.ORDER_NOTIFICATION_SMS_MODE || "simulated") || "simulated";
  const whatsappMode = normalizeToken(env.ORDER_NOTIFICATION_WHATSAPP_MODE || "simulated") || "simulated";

  if (!VALID_PHONE_MODES.has(phoneMode)) {
    addCheck(checks, "PHONE_VERIFICATION_MODE", "Phone verification mode", "fail", "PHONE_VERIFICATION_MODE must be one of: simulated, twilio, disabled.");
  } else {
    addCheck(checks, "PHONE_VERIFICATION_MODE", "Phone verification mode", "pass", `PHONE_VERIFICATION_MODE=${phoneMode}.`);
  }
  [smsMode, whatsappMode].forEach((mode, index) => {
    const key = index === 0 ? "ORDER_NOTIFICATION_SMS_MODE" : "ORDER_NOTIFICATION_WHATSAPP_MODE";
    if (!VALID_MESSAGE_MODES.has(mode)) {
      addCheck(checks, key, "Order notification mode", "fail", `${key} must be one of: simulated, twilio, disabled.`);
    }
  });

  const requiresTwilio = phoneMode === "twilio" || smsMode === "twilio" || whatsappMode === "twilio";
  if (requiresTwilio) {
    checkPresence(env, checks, "TWILIO_ACCOUNT_SID", "Twilio account SID");
    checkSecret(env, checks, "TWILIO_AUTH_TOKEN", "Twilio auth token", 16);
    if (phoneMode === "twilio" || smsMode === "twilio") {
      checkPresence(env, checks, "TWILIO_SMS_FROM", "Twilio SMS sender");
    }
    if (whatsappMode === "twilio" && !isConfigured(env.TWILIO_WHATSAPP_FROM) && !isConfigured(env.TWILIO_SMS_FROM)) {
      addCheck(checks, "TWILIO_WHATSAPP_FROM", "Twilio WhatsApp sender", "fail", "TWILIO_WHATSAPP_FROM or TWILIO_SMS_FROM is required for WhatsApp delivery.");
    }
  } else if (phoneMode === "simulated" || smsMode === "simulated" || whatsappMode === "simulated") {
    addCheck(checks, "OTP_DELIVERY", "OTP / order messaging", "warn", "At least one OTP or order-notification channel is simulated; real customers will not receive codes or updates.");
  }

  if (normalizeToken(env.STRICT_LIVE_DELIVERY) === "true") {
    const emailBack = normalizeToken(env.BACK_IN_STOCK_EMAIL_MODE || "simulated") || "simulated";
    const emailOrder = normalizeToken(env.ORDER_NOTIFICATION_EMAIL_MODE || env.BACK_IN_STOCK_EMAIL_MODE || "simulated") || "simulated";
    const problems = [];
    if (phoneMode !== "twilio") problems.push(`PHONE_VERIFICATION_MODE=${phoneMode}`);
    if (smsMode !== "twilio") problems.push(`ORDER_NOTIFICATION_SMS_MODE=${smsMode}`);
    if (whatsappMode !== "twilio") problems.push(`ORDER_NOTIFICATION_WHATSAPP_MODE=${whatsappMode}`);
    if (!["sendgrid", "smtp"].includes(emailBack)) problems.push(`BACK_IN_STOCK_EMAIL_MODE=${emailBack}`);
    if (!["sendgrid", "smtp"].includes(emailOrder)) problems.push(`ORDER_NOTIFICATION_EMAIL_MODE=${emailOrder}`);
    if (problems.length > 0) {
      addCheck(checks, "STRICT_LIVE_DELIVERY", "Strict live delivery providers", "fail", `STRICT_LIVE_DELIVERY=true requires live OTP and notification providers; simulated/disabled modes found: ${problems.join(", ")}.`);
    } else {
      addCheck(checks, "STRICT_LIVE_DELIVERY", "Strict live delivery providers", "pass", "Live OTP and notification providers are configured.");
    }
  }
}

function checkAdminPolicy(env, checks) {
  if (isConfigured(env.ADMIN_BOOTSTRAP_SECRET)) {
    checkSecret(env, checks, "ADMIN_BOOTSTRAP_SECRET", "Admin bootstrap secret", 32);
  } else {
    addCheck(checks, "ADMIN_BOOTSTRAP_SECRET", "Admin bootstrap secret", "pass", "Not set (optional once the admin account exists).");
  }

  if (normalizeToken(env.ALLOW_PASSWORD_AUTH_FALLBACK) === "true") {
    addCheck(checks, "ALLOW_PASSWORD_AUTH_FALLBACK", "Password auth fallback", "fail", "ALLOW_PASSWORD_AUTH_FALLBACK must remain false in production.");
  } else {
    addCheck(checks, "ALLOW_PASSWORD_AUTH_FALLBACK", "Password auth fallback", "pass", "Password auth fallback is disabled.");
  }
}

function checkDatastoreConfig(env, checks) {
  const provider = normalizeToken(env.DB_PROVIDER || "json") || "json";
  if (!VALID_DB_PROVIDERS.has(provider)) {
    addCheck(checks, "DB_PROVIDER", "Datastore provider", "fail", "DB_PROVIDER must be one of: json, sqlite.");
    return;
  }
  addCheck(checks, "DB_PROVIDER", "Datastore provider", "pass", `DB_PROVIDER=${provider}.`);

  if (provider === "sqlite") {
    const mode = normalizeToken(env.SQLITE_NORMALIZATION_MODE || "compat") || "compat";
    if (mode !== "strict") {
      addCheck(checks, "SQLITE_NORMALIZATION_MODE", "SQLite normalisation", "fail", "SQLITE_NORMALIZATION_MODE must be strict in production when DB_PROVIDER=sqlite.");
    } else {
      addCheck(checks, "SQLITE_NORMALIZATION_MODE", "SQLite normalisation", "pass", "Strict normalisation enabled.");
    }
  }
}

function checkDbJsonReadable(dbPath, checks) {
  const targetPath = path.resolve(dbPath || DEFAULT_DB_PATH);
  if (!fs.existsSync(targetPath)) {
    addCheck(checks, "db_json", "db.json readability", "fail", `Datastore not found at ${targetPath}.`);
    return;
  }

  let stat;
  try {
    stat = fs.statSync(targetPath);
  } catch (error) {
    addCheck(checks, "db_json", "db.json readability", "fail", "Datastore exists but cannot be stat'ed.");
    return;
  }
  if (!stat.isFile() || stat.size <= 0) {
    addCheck(checks, "db_json", "db.json readability", "fail", "Datastore is empty or not a regular file.");
    return;
  }

  let parsed;
  try {
    // Read-only parse. The validator must never call writeDb/ensureSeedData.
    parsed = JSON.parse(fs.readFileSync(targetPath, "utf8"));
  } catch (error) {
    addCheck(checks, "db_json", "db.json readability", "fail", "Datastore is not valid JSON.");
    return;
  }

  const products = Array.isArray(parsed && parsed.products) ? parsed.products.length : null;
  if (products === null) {
    addCheck(checks, "db_json", "db.json readability", "warn", "Datastore parses but has no products array.");
    return;
  }
  addCheck(checks, "db_json", "db.json readability", "pass", `Datastore readable (${products} products, ${stat.size} bytes).`);
}

function checkRuntimePolicy(env, checks) {
  let validateRuntimeEnvPolicy;
  try {
    ({ validateRuntimeEnvPolicy } = require("../src/lib/envPolicy"));
  } catch (error) {
    addCheck(checks, "runtime_policy", "Runtime environment policy", "warn", "Runtime policy validator is unavailable in this checkout.");
    return;
  }

  const policy = validateRuntimeEnvPolicy({
    ...env,
    APP_RUNTIME_ENV: "production",
    NODE_ENV: "production"
  });
  if (policy.errors.length > 0) {
    addCheck(checks, "runtime_policy", "Runtime environment policy", "fail", policy.errors.join(" | "));
    return;
  }
  addCheck(checks, "runtime_policy", "Runtime environment policy", "pass", "Production environment policy satisfied.");
}

function summarize(checks) {
  return checks.reduce((accumulator, check) => {
    accumulator[check.status] += 1;
    accumulator.total += 1;
    return accumulator;
  }, { pass: 0, warn: 0, fail: 0, total: 0 });
}

/**
 * Run every preflight check. Pure with respect to the datastore: the only
 * datastore access is a read-only JSON parse.
 */
function runPreflight(options = {}) {
  const env = options.env && typeof options.env === "object" ? options.env : process.env;
  const profile = String(options.profile || DEFAULT_PROFILE).trim() || DEFAULT_PROFILE;
  const dbPath = options.dbPath || DEFAULT_DB_PATH;
  const checks = [];

  const nodeEnv = normalizeToken(env.NODE_ENV);
  if (!nodeEnv) {
    addCheck(checks, "NODE_ENV", "Node environment", "fail", "NODE_ENV is not set.");
  } else if (nodeEnv !== "production") {
    addCheck(checks, "NODE_ENV", "Node environment", "fail", `NODE_ENV=${nodeEnv} but a production release requires NODE_ENV=production.`);
  } else {
    addCheck(checks, "NODE_ENV", "Node environment", "pass", "NODE_ENV=production.");
  }

  checkSecret(env, checks, "JWT_SECRET", "JWT signing secret", 32);
  checkSecret(env, checks, "PII_ENCRYPTION_KEY", "PII encryption key", 32);
  checkHttpsUrl(env, checks, "PUBLIC_STORE_BASE_URL", "Public store URL");
  checkHttpsUrl(env, checks, "PUBLIC_API_BASE_URL", "Public API URL", { requireApiPath: true });
  checkCorsAllowlist(env, checks);
  checkPaymentConfig(env, checks);
  checkMessagingConfig(env, checks);
  checkAdminPolicy(env, checks);
  checkDatastoreConfig(env, checks);
  checkDbJsonReadable(dbPath, checks);
  checkRuntimePolicy(env, checks);

  const summary = summarize(checks);
  return {
    ok: summary.fail === 0,
    profile,
    generatedAt: new Date().toISOString(),
    summary,
    checks
  };
}

function formatReport(report) {
  const lines = [
    `ElectroMart production preflight (profile: ${report.profile})`,
    "=".repeat(62)
  ];
  report.checks.forEach((check) => {
    const badge = check.status === "pass" ? "PASS" : check.status === "warn" ? "WARN" : "FAIL";
    lines.push(`[${badge}] ${check.label}: ${check.detail}`);
  });
  lines.push("-".repeat(62));
  lines.push(`Summary: ${report.summary.pass} passed, ${report.summary.warn} warning(s), ${report.summary.fail} failed (${report.summary.total} checks).`);
  lines.push(`Result: ${report.ok ? "PASS" : "FAIL"}`);
  return lines.join("\n");
}

function parseArgs(argv = []) {
  const options = {
    profile: DEFAULT_PROFILE,
    audit: false,
    json: false,
    strict: false,
    dbPath: ""
  };

  argv.forEach((arg) => {
    const raw = String(arg || "").trim();
    if (!raw) return;
    if (raw === "--audit") {
      options.audit = true;
      return;
    }
    if (raw === "--json") {
      options.json = true;
      return;
    }
    if (raw === "--strict") {
      options.strict = true;
      return;
    }
    if (raw.startsWith("--profile=")) {
      options.profile = raw.split("=").slice(1).join("=").trim() || DEFAULT_PROFILE;
      return;
    }
    if (raw.startsWith("--db-path=")) {
      options.dbPath = raw.split("=").slice(1).join("=").trim();
    }
  });

  return options;
}

function main(argv = process.argv.slice(2), logger = console) {
  require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
  const args = parseArgs(argv);
  const report = runPreflight({ env: process.env, profile: args.profile, dbPath: args.dbPath || undefined });
  report.audit = args.audit === true;

  if (args.json) {
    logger.log(JSON.stringify(report, null, 2));
  } else {
    logger.log(formatReport(report));
    if (args.audit) {
      logger.log("Audit mode: reporting only, exit code forced to 0.");
    }
  }

  const blocking = report.summary.fail > 0 || (args.strict && report.summary.warn > 0);
  if (blocking && !args.audit) {
    process.exitCode = 1;
  }
  return report;
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(`Preflight validator crashed: ${error && error.message ? error.message : error}`);
    process.exit(1);
  }
}

module.exports = {
  DEFAULT_DB_PATH,
  formatReport,
  looksWeakSecret,
  main,
  parseArgs,
  runPreflight
};
