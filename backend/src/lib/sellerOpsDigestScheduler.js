/* ==========================================================================
   ElectroMart - Phase 122 idempotent daily seller digest scheduler
   --------------------------------------------------------------------------
   Runs the sales + low-stock/restock digest generator on a bounded interval
   using the existing write-lock + readDb/writeDb pattern. The generator is
   keyed by the Asia/Kolkata calendar date, so overlapping runs or cold-start
   retries can never duplicate a day's digest.
   ========================================================================== */
"use strict";

const db = require("./db");
const { runDailySellerDigest } = require("./sellerFinanceEngine");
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

function resolveSellerDigestSchedulerConfig(overrides = {}) {
  const rawMinutes = Number(
    overrides.intervalMinutes
    || process.env.SELLER_OPS_DIGEST_INTERVAL_MINUTES
    || 60
  );
  const intervalMinutes = Number.isFinite(rawMinutes) ? Math.max(1, rawMinutes) : 60;
  return {
    enabled: asBoolean(
      overrides.enabled !== undefined ? overrides.enabled : process.env.SELLER_OPS_DIGEST_AUTOMATION_ENABLED,
      true
    ),
    runOnStart: asBoolean(
      overrides.runOnStart !== undefined ? overrides.runOnStart : process.env.SELLER_OPS_DIGEST_RUN_ON_START,
      true
    ),
    intervalMs: intervalMinutes * 60 * 1000
  };
}

async function runScheduledSellerDigest(overrides = {}) {
  if (schedulerInFlight) {
    logInfo("seller_ops_digest_scheduler_skipped", { reason: "in-flight", trigger: overrides.trigger || "interval" });
    return null;
  }
  schedulerInFlight = true;
  let releaseLock = null;
  try {
    releaseLock = await db.acquireWriteLock();
    const currentDb = db.readDb();
    const now = overrides.now ? new Date(overrides.now) : new Date();
    const result = runDailySellerDigest(currentDb, {
      dateKey: overrides.dateKey,
      force: overrides.force === true,
      now,
      actor: overrides.actor || "scheduler",
      trigger: overrides.trigger || "scheduler"
    });
    if (result && result.mutated) {
      db.writeDb(currentDb);
    }
    logInfo("seller_ops_digest_scheduler_run", {
      trigger: overrides.trigger || "scheduler",
      dateKey: result && result.digest ? result.digest.dateKey : "",
      duplicate: Boolean(result && result.duplicate),
      mutated: Boolean(result && result.mutated)
    });
    return result;
  } catch (error) {
    logError("seller_ops_digest_scheduler_failed", {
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

function stopSellerDigestScheduler() {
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

function startSellerDigestScheduler(overrides = {}) {
  stopSellerDigestScheduler();
  const config = resolveSellerDigestSchedulerConfig(overrides);
  currentConfig = config;
  if (!config.enabled) {
    return null;
  }
  schedulerTimer = setInterval(() => {
    runScheduledSellerDigest({ trigger: "interval" });
  }, config.intervalMs);
  if (typeof schedulerTimer.unref === "function") schedulerTimer.unref();

  if (config.runOnStart) {
    schedulerStartupTimer = setTimeout(() => {
      runScheduledSellerDigest({ trigger: "startup" });
    }, 6000);
    if (typeof schedulerStartupTimer.unref === "function") schedulerStartupTimer.unref();
  }
  logInfo("seller_ops_digest_scheduler_enabled", {
    intervalMinutes: Math.round(config.intervalMs / 60000),
    runOnStart: config.runOnStart
  });
  return { stop: stopSellerDigestScheduler, config };
}

function getSellerDigestSchedulerStatus() {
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
  getSellerDigestSchedulerStatus,
  resolveSellerDigestSchedulerConfig,
  runScheduledSellerDigest,
  startSellerDigestScheduler,
  stopSellerDigestScheduler
};
