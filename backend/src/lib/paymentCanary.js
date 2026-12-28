/* ==========================================================================
   ElectroMart - Phase 131 payment canary release controls
   --------------------------------------------------------------------------
   Guards Razorpay checkout rollout in production and staging:

     PAYMENT_CANARY_KILL_SWITCH=true      emergency stop (highest priority)
     PAYMENT_CANARY_ENABLED=false         feature flag off
     PAYMENT_CANARY_ALLOWLIST=order,user  explicit order/user allowlist
     PAYMENT_CANARY_PERCENT=25            deterministic percentage rollout
     PAYMENT_CANARY_MAX_ORDER_INR=5000    per-order cap
     PAYMENT_CANARY_DAILY_CAP_INR=50000   daily captured volume cap

   Everything defaults to enabled/100% when no canary variables are set so
   local, test and staging flows remain unchanged until operators opt in.
   ========================================================================== */
"use strict";

const { createHash } = require("crypto");

const CANARY_ENV_KEYS = Object.freeze([
  "PAYMENT_CANARY_ENABLED",
  "PAYMENT_CANARY_KILL_SWITCH",
  "PAYMENT_CANARY_ALLOWLIST",
  "PAYMENT_CANARY_PERCENT",
  "PAYMENT_CANARY_MAX_ORDER_INR",
  "PAYMENT_CANARY_DAILY_CAP_INR"
]);

const FALSE_TOKENS = new Set(["false", "0", "off", "no", "disabled"]);
const TRUE_TOKENS = new Set(["true", "1", "on", "yes", "enabled"]);

function normalizeToken(value) {
  return String(value === undefined || value === null ? "" : value).trim().toLowerCase();
}

function isTruthyToken(value) {
  return TRUE_TOKENS.has(normalizeToken(value));
}

function isFalsyToken(value) {
  return FALSE_TOKENS.has(normalizeToken(value));
}

function parseNonNegativeNumber(value, fallback) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return fallback;
  }
  return parsed;
}

function parseAllowlist(rawValue) {
  if (Array.isArray(rawValue)) {
    return [...new Set(rawValue.map((item) => String(item || "").trim()).filter(Boolean))];
  }
  return [...new Set(
    String(rawValue || "")
      .split(/[\s,;|]+/)
      .map((item) => item.trim())
      .filter(Boolean)
  )];
}

function resolvePaymentCanaryConfig(env = process.env) {
  const source = env && typeof env === "object" ? env : {};
  const killSwitch = isTruthyToken(source.PAYMENT_CANARY_KILL_SWITCH);
  const enabledRaw = source.PAYMENT_CANARY_ENABLED;
  const enabled = enabledRaw === undefined || enabledRaw === null || String(enabledRaw).trim() === ""
    ? true
    : !isFalsyToken(enabledRaw);
  const percentExplicit = source.PAYMENT_CANARY_PERCENT !== undefined
    && source.PAYMENT_CANARY_PERCENT !== null
    && String(source.PAYMENT_CANARY_PERCENT).trim() !== "";
  const percentRaw = parseNonNegativeNumber(source.PAYMENT_CANARY_PERCENT, 100);
  const percent = Math.min(100, Math.max(0, percentRaw));
  const maxOrderInr = parseNonNegativeNumber(source.PAYMENT_CANARY_MAX_ORDER_INR, 0);
  const dailyCapInr = parseNonNegativeNumber(source.PAYMENT_CANARY_DAILY_CAP_INR, 0);
  return {
    killSwitch,
    enabled,
    allowlist: parseAllowlist(source.PAYMENT_CANARY_ALLOWLIST),
    percent,
    percentExplicit,
    maxOrderInr,
    dailyCapInr
  };
}

function allowlistCandidates(order, user) {
  return [
    order && order.id,
    order && order.userId,
    user && user.id,
    user && user.email
  ]
    .map((item) => String(item || "").trim())
    .filter(Boolean);
}

function rolloutBucket(seed) {
  const digest = createHash("sha256").update(String(seed || "")).digest("hex");
  return parseInt(digest.slice(0, 8), 16) % 100;
}

function evaluatePaymentCanary(input = {}) {
  const order = input.order && typeof input.order === "object" ? input.order : {};
  const user = input.user && typeof input.user === "object" ? input.user : {};
  const amount = Math.max(0, Number(input.amount || 0) || 0);
  const dailyVolumeInr = Math.max(0, Number(input.dailyVolumeInr || 0) || 0);
  const config = resolvePaymentCanaryConfig(input.env || process.env);

  if (config.killSwitch) {
    return {
      allowed: false,
      code: "PAYMENT_KILL_SWITCH_ACTIVE",
      statusCode: 503,
      message: "Online payments are temporarily paused by the ElectroMart payment kill-switch. Please retry shortly or choose Cash on Delivery."
    };
  }
  if (!config.enabled) {
    return {
      allowed: false,
      code: "PAYMENT_CANARY_DISABLED",
      statusCode: 503,
      message: "Online payments are temporarily disabled for rollout. Please retry shortly or choose Cash on Delivery."
    };
  }

  const candidates = allowlistCandidates(order, user);
  const allowlistMatched = config.allowlist.length > 0
    && candidates.some((candidate) => config.allowlist.includes(candidate));

  if (config.allowlist.length > 0 && !allowlistMatched) {
    // An allowlist is an explicit cohort gate during partial rollout. An
    // operator can still promote the rollout to an explicit full 100% launch.
    if (!(config.percentExplicit && config.percent >= 100)) {
      return {
        allowed: false,
        code: "PAYMENT_CANARY_RESTRICTED",
        statusCode: 503,
        message: "Online payments are currently limited to an allowlisted canary cohort."
      };
    }
  }

  if (!allowlistMatched && config.percent < 100) {
    const seed = `${String(order.id || "")}|${String(user.id || order.userId || "")}`;
    if (rolloutBucket(seed) >= config.percent) {
      return {
        allowed: false,
        code: "PAYMENT_CANARY_RESTRICTED",
        statusCode: 503,
        message: "Online payments are currently enabled for a limited percentage of orders."
      };
    }
  }

  if (config.maxOrderInr > 0 && amount > config.maxOrderInr) {
    return {
      allowed: false,
      code: "PAYMENT_CANARY_ORDER_CAP",
      statusCode: 503,
      message: `Online payments are currently limited to orders up to Rs ${config.maxOrderInr.toFixed(2)} during canary rollout.`,
      maxOrderInr: config.maxOrderInr
    };
  }

  if (config.dailyCapInr > 0 && (dailyVolumeInr + amount) > config.dailyCapInr + 0.005) {
    return {
      allowed: false,
      code: "PAYMENT_CANARY_DAILY_CAP",
      statusCode: 503,
      message: "Online payments have reached the daily canary volume cap. Please retry after midnight or choose Cash on Delivery.",
      dailyCapInr: config.dailyCapInr
    };
  }

  return {
    allowed: true,
    code: "PAYMENT_CANARY_ALLOWED",
    statusCode: 200,
    config
  };
}

function isSameUtcDate(value, dateKey) {
  if (!value) {
    return false;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }
  return parsed.toISOString().slice(0, 10) === dateKey;
}

function computeDailyCanaryVolume(db, now = new Date()) {
  const dateKey = (now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()).toISOString().slice(0, 10);
  const payments = Array.isArray(db && db.payments) ? db.payments : [];
  return Number(payments.reduce((sum, payment) => {
    if (!payment || typeof payment !== "object") {
      return sum;
    }
    const status = String(payment.status || "").trim().toLowerCase();
    const capturedLike = status === "captured" || status === "partially_refunded" || status === "refunded";
    if (!capturedLike) {
      return sum;
    }
    const timestamp = payment.capturedAt || payment.createdAt || payment.updatedAt;
    if (!isSameUtcDate(timestamp, dateKey)) {
      return sum;
    }
    const amount = Number(payment.amountCaptured || payment.amount || 0) || 0;
    return sum + Math.max(0, amount);
  }, 0).toFixed(2));
}

module.exports = {
  CANARY_ENV_KEYS,
  computeDailyCanaryVolume,
  evaluatePaymentCanary,
  resolvePaymentCanaryConfig
};
