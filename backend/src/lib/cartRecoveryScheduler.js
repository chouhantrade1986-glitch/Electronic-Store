/* ==========================================================================
   ElectroMart - Phase 120 idempotent cart recovery scheduler
   --------------------------------------------------------------------------
   Runs the abandoned-cart sweep on a bounded interval using the existing
   write-lock + readDb/writeDb pattern. The sweep itself is idempotent, so
   overlapping runs or cold-start retries can never send the same stage twice.
   ========================================================================== */
"use strict";

const { acquireWriteLock, readDb, writeDb } = require("./db");
const { runCartRecoverySweep } = require("./cartRecoveryEngine");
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

function resolveSchedulerConfig(overrides = {}) {
  const intervalMinutes = Math.max(
    1,
    Number(overrides.intervalMinutes || process.env.CART_RECOVERY_AUTOMATION_INTERVAL_MINUTES || 15) || 15
  );
  return {
    enabled: asBoolean(
      overrides.enabled !== undefined ? overrides.enabled : process.env.CART_RECOVERY_AUTOMATION_ENABLED,
      true
    ),
    runOnStart: asBoolean(
      overrides.runOnStart !== undefined ? overrides.runOnStart : process.env.CART_RECOVERY_AUTOMATION_RUN_ON_START,
      true
    ),
    intervalMs: intervalMinutes * 60 * 1000
  };
}

async function runScheduledCartRecoverySweep(overrides = {}) {
  if (schedulerInFlight) {
    logInfo("cart_recovery_scheduler_skipped", { reason: "in-flight", trigger: overrides.trigger || "interval" });
    return null;
  }
  schedulerInFlight = true;
  let releaseLock = null;
  try {
    releaseLock = await acquireWriteLock();
    const db = readDb();
    const result = await runCartRecoverySweep(db, {
      trigger: overrides.trigger || "scheduler",
      actor: overrides.actor || "scheduler"
    });
    writeDb(db);
    logInfo("cart_recovery_scheduler_run", {
      trigger: overrides.trigger || "scheduler",
      scanned: result.scanned,
      due: result.due,
      sent: result.sent,
      recovered: result.recovered,
      attributedRevenue: result.attributedRevenue
    });
    return result;
  } catch (error) {
    logError("cart_recovery_scheduler_failed", {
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

function stopCartRecoveryScheduler() {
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

function startCartRecoveryScheduler(overrides = {}) {
  stopCartRecoveryScheduler();
  const config = resolveSchedulerConfig(overrides);
  currentConfig = config;
  if (!config.enabled) {
    return null;
  }
  schedulerTimer = setInterval(() => {
    runScheduledCartRecoverySweep({ trigger: "interval" });
  }, config.intervalMs);
  if (typeof schedulerTimer.unref === "function") schedulerTimer.unref();

  if (config.runOnStart) {
    schedulerStartupTimer = setTimeout(() => {
      runScheduledCartRecoverySweep({ trigger: "startup" });
    }, 5000);
    if (typeof schedulerStartupTimer.unref === "function") schedulerStartupTimer.unref();
  }
  logInfo("cart_recovery_scheduler_enabled", {
    intervalMinutes: Math.round(config.intervalMs / 60000),
    runOnStart: config.runOnStart
  });
  return { stop: stopCartRecoveryScheduler, config };
}

function getCartRecoverySchedulerStatus() {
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
  getCartRecoverySchedulerStatus,
  resolveSchedulerConfig,
  runScheduledCartRecoverySweep,
  startCartRecoveryScheduler,
  stopCartRecoveryScheduler
};
