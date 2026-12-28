/* ==========================================================================
   ElectroMart - Phase 133A scheduled privacy retention purge
   --------------------------------------------------------------------------
   Runs the dry-run-safe retention purge on a bounded interval under the
   existing write lock so it cannot race with order/payment writes.
   ========================================================================== */
"use strict";

const { acquireWriteLock, readDb, writeDb } = require("./db");
const { runPrivacyRetentionPurge } = require("./privacyRetention");
const { logError, logInfo } = require("./logger");

let schedulerTimer = null;
let schedulerStartupTimer = null;
let schedulerInFlight = false;
let currentConfig = null;

function asBoolean(value, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function resolvePrivacyRetentionSchedulerConfig(overrides = {}) {
  const env = overrides.env && typeof overrides.env === "object" ? overrides.env : process.env;
  const intervalMinutes = Math.max(
    1,
    Number(overrides.intervalMinutes || env.PRIVACY_RETENTION_INTERVAL_MINUTES || 1440) || 1440
  );
  return {
    enabled: asBoolean(
      overrides.enabled !== undefined ? overrides.enabled : env.PRIVACY_RETENTION_SCHEDULER_ENABLED,
      true
    ),
    runOnStart: asBoolean(
      overrides.runOnStart !== undefined ? overrides.runOnStart : env.PRIVACY_RETENTION_RUN_ON_START,
      false
    ),
    apply: asBoolean(
      overrides.apply !== undefined ? overrides.apply : env.PRIVACY_RETENTION_APPLY,
      true
    ),
    intervalMs: intervalMinutes * 60 * 1000
  };
}

async function runPrivacyRetentionPurgeNow(overrides = {}) {
  if (schedulerInFlight) {
    logInfo("privacy_retention_scheduler_skipped", { reason: "in-flight", trigger: overrides.trigger || "interval" });
    return null;
  }
  schedulerInFlight = true;
  let releaseLock = null;
  try {
    const config = resolvePrivacyRetentionSchedulerConfig(overrides);
    const apply = overrides.apply !== undefined ? overrides.apply === true : config.apply;
    releaseLock = await acquireWriteLock();
    const db = readDb();
    const result = runPrivacyRetentionPurge(db, {
      apply,
      now: overrides.now || new Date().toISOString(),
      env: overrides.env || process.env
    });
    if (apply && result.totals.removed > 0) {
      writeDb(db);
    }
    logInfo("privacy_retention_scheduler_run", {
      trigger: overrides.trigger || "scheduler",
      dryRun: result.dryRun,
      scanned: result.totals.scanned,
      removed: result.totals.removed
    });
    return result;
  } catch (error) {
    logError("privacy_retention_scheduler_failed", {
      message: error && error.message ? error.message : String(error)
    });
    return null;
  } finally {
    if (releaseLock) {
      releaseLock();
    }
    schedulerInFlight = false;
  }
}

function stopPrivacyRetentionScheduler() {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
  if (schedulerStartupTimer) {
    clearTimeout(schedulerStartupTimer);
    schedulerStartupTimer = null;
  }
  currentConfig = null;
}

function startPrivacyRetentionScheduler(overrides = {}) {
  stopPrivacyRetentionScheduler();
  const config = resolvePrivacyRetentionSchedulerConfig(overrides);
  currentConfig = config;
  if (!config.enabled) {
    return null;
  }
  schedulerTimer = setInterval(() => {
    runPrivacyRetentionPurgeNow({ trigger: "interval" });
  }, config.intervalMs);
  if (typeof schedulerTimer.unref === "function") schedulerTimer.unref();

  if (config.runOnStart) {
    schedulerStartupTimer = setTimeout(() => {
      runPrivacyRetentionPurgeNow({ trigger: "startup" });
    }, 5000);
    if (typeof schedulerStartupTimer.unref === "function") schedulerStartupTimer.unref();
  }
  logInfo("privacy_retention_scheduler_enabled", {
    intervalMinutes: Math.round(config.intervalMs / 60000),
    runOnStart: config.runOnStart,
    apply: config.apply
  });
  return { stop: stopPrivacyRetentionScheduler, config };
}

function getPrivacyRetentionSchedulerStatus() {
  const enabled = Boolean(currentConfig && currentConfig.enabled);
  const active = Boolean(schedulerTimer || schedulerStartupTimer);
  return {
    healthy: enabled ? active : true,
    enabled,
    active,
    inFlight: schedulerInFlight === true,
    intervalMs: Number(currentConfig && currentConfig.intervalMs ? currentConfig.intervalMs : 0)
  };
}

module.exports = {
  getPrivacyRetentionSchedulerStatus,
  resolvePrivacyRetentionSchedulerConfig,
  runPrivacyRetentionPurgeNow,
  startPrivacyRetentionScheduler,
  stopPrivacyRetentionScheduler
};
