/* ==========================================================================
   ElectroMart - Phase 133A privacy retention purge engine
   --------------------------------------------------------------------------
   Removes only records that have passed a documented retention window:

     - expired/terminal authentication and order OTP challenges (30 days)
     - terminal payment webhook events (90 days, retryable events preserved)
     - stale back-in-stock requests and notifications (180 days)
     - stale telemetry/vitals arrays (30 days)

   `apply` defaults to false (dry-run) so operators can inspect counts first.
   Statutory order, GST invoice, payment, dispute and privacy audit records are
   intentionally NEVER touched by this purge.
   ========================================================================== */
"use strict";

const { prunePaymentWebhookEvents } = require("./paymentWebhookState");

const DAY_MS = 24 * 60 * 60 * 1000;
const TERMINAL_OTP_STATUSES = new Set(["used", "expired", "superseded", "locked", "failed"]);
const TERMINAL_TELEMETRY_ARRAYS = [
  "telemetryEvents",
  "perfVitals",
  "webVitalsEvents",
  "errorBoundaryReports",
  "analyticsEvents"
];

function toPositiveNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function resolvePrivacyRetentionConfig(env = process.env, overrides = {}) {
  const source = env && typeof env === "object" ? env : {};
  return {
    otpRetentionDays: toPositiveNumber(overrides.otpRetentionDays !== undefined ? overrides.otpRetentionDays : source.PRIVACY_RETENTION_OTP_DAYS, 30),
    otpExpiredGraceMs: toPositiveNumber(overrides.otpExpiredGraceMs !== undefined ? overrides.otpExpiredGraceMs : source.PRIVACY_RETENTION_OTP_EXPIRED_GRACE_HOURS, 24) * 60 * 60 * 1000,
    webhookRetentionDays: toPositiveNumber(overrides.webhookRetentionDays !== undefined ? overrides.webhookRetentionDays : source.PRIVACY_RETENTION_WEBHOOK_DAYS, 90),
    backInStockRetentionDays: toPositiveNumber(overrides.backInStockRetentionDays !== undefined ? overrides.backInStockRetentionDays : source.PRIVACY_RETENTION_BACK_IN_STOCK_DAYS, 180),
    telemetryRetentionDays: toPositiveNumber(overrides.telemetryRetentionDays !== undefined ? overrides.telemetryRetentionDays : source.PRIVACY_RETENTION_TELEMETRY_DAYS, 30),
    webhookMaxTerminal: toPositiveNumber(overrides.webhookMaxTerminal !== undefined ? overrides.webhookMaxTerminal : source.PRIVACY_RETENTION_WEBHOOK_MAX_TERMINAL, 200)
  };
}

function parseTimestamp(value) {
  if (value === undefined || value === null || value === "") {
    return NaN;
  }
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : NaN;
}

function telemetryTimestamp(entry) {
  if (!entry || typeof entry !== "object") {
    return NaN;
  }
  const candidates = [
    entry.createdAt,
    entry.timestamp,
    entry.receivedAt,
    entry.recordedAt,
    entry.at,
    entry.time
  ];
  for (const candidate of candidates) {
    const parsed = parseTimestamp(candidate);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return NaN;
}

function processCollection(db, collectionName, predicate, apply) {
  const source = Array.isArray(db[collectionName]) ? db[collectionName] : [];
  const kept = [];
  let removed = 0;
  source.forEach((entry) => {
    if (predicate(entry)) {
      removed += 1;
    } else {
      kept.push(entry);
    }
  });
  if (apply && removed > 0) {
    db[collectionName] = kept;
  }
  return {
    scanned: source.length,
    removed,
    retained: kept.length
  };
}

function isPurgeableOtp(entry, nowMs, config) {
  if (!entry || typeof entry !== "object") {
    return true;
  }
  const createdAt = parseTimestamp(entry.createdAt);
  const expiresAt = parseTimestamp(entry.expiresAt);
  const status = String(entry.status || "").trim().toLowerCase();
  const otpCutoff = nowMs - config.otpRetentionDays * DAY_MS;
  // Rolling 30-day retention: terminal (used/expired/...) challenges older
  // than the cutoff are purged, and any challenge whose expiry is older than
  // the cutoff is purged even if it was left pending.
  if (Number.isFinite(createdAt) && createdAt < otpCutoff && TERMINAL_OTP_STATUSES.has(status)) {
    return true;
  }
  if (Number.isFinite(createdAt) && createdAt < otpCutoff && Number.isFinite(expiresAt) && expiresAt < nowMs) {
    return true;
  }
  if (!Number.isFinite(createdAt) && Number.isFinite(expiresAt) && expiresAt < otpCutoff) {
    return true;
  }
  if (!Number.isFinite(createdAt) && !Number.isFinite(expiresAt) && TERMINAL_OTP_STATUSES.has(status)) {
    return true;
  }
  return false;
}

function runPrivacyRetentionPurge(db, options = {}) {
  if (!db || typeof db !== "object") {
    throw new Error("A datastore snapshot is required for privacy retention purge.");
  }
  const apply = options.apply === true;
  const nowInput = options.now !== undefined ? options.now : new Date().toISOString();
  const parsedNow = parseTimestamp(nowInput);
  const nowMs = Number.isFinite(parsedNow) ? parsedNow : Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const config = resolvePrivacyRetentionConfig(options.env || process.env, options);
  const collections = {};

  collections.authOtpChallenges = processCollection(
    db,
    "authOtpChallenges",
    (entry) => isPurgeableOtp(entry, nowMs, config),
    apply
  );
  collections.orderOtpChallenges = processCollection(
    db,
    "orderOtpChallenges",
    (entry) => isPurgeableOtp(entry, nowMs, config),
    apply
  );

  // Payment webhook events reuse the Phase 125 retry-safe pruning helper.
  const webhookSource = Array.isArray(db.paymentWebhookEvents) ? db.paymentWebhookEvents : [];
  const prunedWebhooks = prunePaymentWebhookEvents(webhookSource, {
    now: nowMs,
    maxAgeMs: config.webhookRetentionDays * DAY_MS,
    maxTerminal: config.webhookMaxTerminal
  });
  if (apply && prunedWebhooks.length !== webhookSource.length) {
    db.paymentWebhookEvents = prunedWebhooks;
  }
  collections.paymentWebhookEvents = {
    scanned: webhookSource.length,
    removed: Math.max(0, webhookSource.length - prunedWebhooks.length),
    retained: prunedWebhooks.length
  };

  const backInStockCutoff = nowMs - config.backInStockRetentionDays * DAY_MS;
  collections.backInStockRequests = processCollection(
    db,
    "backInStockRequests",
    (entry) => {
      if (!entry || typeof entry !== "object") {
        return true;
      }
      const createdAt = parseTimestamp(entry.createdAt);
      const status = String(entry.status || "").trim().toLowerCase();
      if (status === "active" || status === "pending") {
        return false;
      }
      return Number.isFinite(createdAt) && createdAt < backInStockCutoff;
    },
    apply
  );
  collections.backInStockNotifications = processCollection(
    db,
    "backInStockNotifications",
    (entry) => {
      if (!entry || typeof entry !== "object") {
        return true;
      }
      const createdAt = parseTimestamp(entry.createdAt);
      const status = String(entry.status || "").trim().toLowerCase();
      if (status === "pending" || status === "queued") {
        return false;
      }
      return Number.isFinite(createdAt) && createdAt < backInStockCutoff;
    },
    apply
  );

  const telemetryCutoff = nowMs - config.telemetryRetentionDays * DAY_MS;
  TERMINAL_TELEMETRY_ARRAYS.forEach((collectionName) => {
    if (!Array.isArray(db[collectionName])) {
      return;
    }
    collections[collectionName] = processCollection(
      db,
      collectionName,
      (entry) => {
        const timestamp = telemetryTimestamp(entry);
        return Number.isFinite(timestamp) && timestamp < telemetryCutoff;
      },
      apply
    );
  });

  const totals = Object.values(collections).reduce((accumulator, counts) => {
    accumulator.scanned += counts.scanned;
    accumulator.removed += counts.removed;
    accumulator.retained += counts.retained;
    return accumulator;
  }, { scanned: 0, removed: 0, retained: 0 });

  return {
    dryRun: !apply,
    apply,
    executedAt: nowIso,
    config: {
      otpRetentionDays: config.otpRetentionDays,
      webhookRetentionDays: config.webhookRetentionDays,
      backInStockRetentionDays: config.backInStockRetentionDays,
      telemetryRetentionDays: config.telemetryRetentionDays
    },
    collections,
    totals
  };
}

module.exports = {
  resolvePrivacyRetentionConfig,
  runPrivacyRetentionPurge
};
