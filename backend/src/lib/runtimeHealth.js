const fs = require("fs");
const path = require("path");
const { getDbProvider, getSqliteDbPath, isSqliteProviderEnabled, readDb } = require("./db");
const { getSqliteNormalizationStatus, getSqliteDurabilityHealth } = require("./sqliteStore");
const { buildNotificationQueueSnapshot } = require("./notificationQueueState");
const { getTelemetryPersistenceStatus } = require("./telemetryPersistence");
const { resolveJwtSecret } = require("./auth");
const { getOrderReservationExpirySchedulerStatus } = require("./orderReservationExpiryScheduler");
const { getPhoneVerificationAutomationSchedulerStatus } = require("./phoneVerificationAutomationScheduler");
const { isRazorpayEnabled, resolveRazorpayConfig } = require("./razorpayGateway");
const { isDriveConfigured } = require("./googleDrive");
const catalogCache = require("./catalogCache");
const { resolveRuntimeProfile } = require("./runtimeMode");

let cachedPackageVersion = "";
function resolvePackageVersion() {
  if (cachedPackageVersion) {
    return cachedPackageVersion;
  }
  try {
    const packagePath = path.join(__dirname, "..", "..", "package.json");
    const packageJson = JSON.parse(fs.readFileSync(packagePath, "utf8"));
    cachedPackageVersion = String(packageJson.version || "unknown");
  } catch (error) {
    cachedPackageVersion = "unknown";
  }
  return cachedPackageVersion;
}

/**
 * Phase 76: build/commit metadata lets an on-call engineer answer "which
 * artefact is actually serving traffic?" straight from a probe.
 */
function buildBuildMetadata(env = process.env) {
  const serviceVersion = resolvePackageVersion();
  const releaseTag = String(env.RELEASE_TAG || env.APP_RELEASE_TAG || "").trim()
    || (serviceVersion && serviceVersion !== "unknown" ? `v${serviceVersion}` : "unknown");
  return {
    serviceVersion,
    releaseTag,
    commitSha: String(env.GIT_COMMIT_SHA || env.GITHUB_SHA || env.SOURCE_COMMIT_SHA || "").trim() || "unknown",
    buildTimestamp: String(env.BUILD_TIMESTAMP || env.BUILD_TIME || "").trim() || "unknown",
    nodeVersion: process.version,
    runtimeProfile: resolveRuntimeProfile(env)
  };
}

function toMegabytes(bytes) {
  return Number((Math.max(0, Number(bytes) || 0) / (1024 * 1024)).toFixed(2));
}

function buildMemorySnapshot(processMemoryUsage = () => process.memoryUsage()) {
  const usage = processMemoryUsage() || {};
  return {
    rssBytes: Math.max(0, Number(usage.rss) || 0),
    heapTotalBytes: Math.max(0, Number(usage.heapTotal) || 0),
    heapUsedBytes: Math.max(0, Number(usage.heapUsed) || 0),
    externalBytes: Math.max(0, Number(usage.external) || 0),
    arrayBuffersBytes: Math.max(0, Number(usage.arrayBuffers) || 0),
    rssMb: toMegabytes(usage.rss),
    heapUsedMb: toMegabytes(usage.heapUsed)
  };
}


function resolveTwilioChannelHealth(channel, env = process.env) {
  const normalizedChannel = String(channel || "").trim().toLowerCase() === "whatsapp" ? "whatsapp" : "sms";
  const accountSid = String(env.TWILIO_ACCOUNT_SID || "").trim();
  const authToken = String(env.TWILIO_AUTH_TOKEN || "").trim();
  const fromValue = normalizedChannel === "whatsapp"
    ? String(env.TWILIO_WHATSAPP_FROM || env.TWILIO_SMS_FROM || "").trim()
    : String(env.TWILIO_SMS_FROM || "").trim();
  const configured = Boolean(accountSid && authToken && fromValue);

  return {
    channel: normalizedChannel,
    configured,
    mode: configured ? "configured" : "disabled"
  };
}

function buildRuntimeHealthSnapshot(options = {}) {
  const nowIso = options.now ? new Date(options.now).toISOString() : new Date().toISOString();
  const readDbFn = typeof options.readDb === "function" ? options.readDb : readDb;
  const getDbProviderFn = typeof options.getDbProvider === "function" ? options.getDbProvider : getDbProvider;
  const isSqliteProviderEnabledFn = typeof options.isSqliteProviderEnabled === "function"
    ? options.isSqliteProviderEnabled
    : isSqliteProviderEnabled;
  const getSqliteDbPathFn = typeof options.getSqliteDbPath === "function" ? options.getSqliteDbPath : getSqliteDbPath;
  const getSqliteNormalizationStatusFn = typeof options.getSqliteNormalizationStatus === "function"
    ? options.getSqliteNormalizationStatus
    : getSqliteNormalizationStatus;
  const getSqliteDurabilityHealthFn = typeof options.getSqliteDurabilityHealth === "function"
    ? options.getSqliteDurabilityHealth
    : getSqliteDurabilityHealth;
  const getTelemetryPersistenceStatusFn = typeof options.getTelemetryPersistenceStatus === "function"
    ? options.getTelemetryPersistenceStatus
    : getTelemetryPersistenceStatus;
  const resolveJwtSecretFn = typeof options.resolveJwtSecret === "function" ? options.resolveJwtSecret : resolveJwtSecret;
  const getOrderSchedulerStatusFn = typeof options.getOrderReservationExpirySchedulerStatus === "function"
    ? options.getOrderReservationExpirySchedulerStatus
    : getOrderReservationExpirySchedulerStatus;
  const getPhoneSchedulerStatusFn = typeof options.getPhoneVerificationAutomationSchedulerStatus === "function"
    ? options.getPhoneVerificationAutomationSchedulerStatus
    : getPhoneVerificationAutomationSchedulerStatus;
  const resolveRazorpayConfigFn = typeof options.resolveRazorpayConfig === "function"
    ? options.resolveRazorpayConfig
    : resolveRazorpayConfig;
  const isRazorpayEnabledFn = typeof options.isRazorpayEnabled === "function"
    ? options.isRazorpayEnabled
    : isRazorpayEnabled;
  const isDriveConfiguredFn = typeof options.isDriveConfigured === "function"
    ? options.isDriveConfigured
    : isDriveConfigured;
  const pathExistsFn = typeof options.pathExists === "function" ? options.pathExists : fs.existsSync;
  const processUptime = typeof options.processUptime === "function" ? options.processUptime : () => process.uptime();
  const processMemoryUsage = typeof options.processMemoryUsage === "function"
    ? options.processMemoryUsage
    : () => process.memoryUsage();
  const getCatalogCacheStatsFn = typeof options.getCatalogCacheStats === "function"
    ? options.getCatalogCacheStats
    : () => catalogCache.stats();
  const env = options.env && typeof options.env === "object" ? options.env : process.env;

  const storageProvider = String(getDbProviderFn() || "json").trim().toLowerCase() || "json";

  const datastore = {
    healthy: true,
    provider: storageProvider
  };

  if (isSqliteProviderEnabledFn()) {
    const sqlitePath = String(getSqliteDbPathFn() || "").trim();
    datastore.sqlite = {
      path: sqlitePath,
      filePresent: sqlitePath ? Boolean(pathExistsFn(sqlitePath)) : false
    };
    try {
      const durability = getSqliteDurabilityHealthFn({
        env,
        path: sqlitePath,
        pathExists: pathExistsFn
      });
      datastore.sqlite.durability = durability;
      if (durability && durability.ok === false && durability.filePresent === true) {
        datastore.healthy = false;
      }
    } catch (error) {
      datastore.sqlite.durability = {
        ok: false,
        filePresent: datastore.sqlite.filePresent,
        probed: false,
        integrity: "unavailable",
        errorCode: "SQLITE_DURABILITY_UNAVAILABLE"
      };
    }
  }

  let loadedDb = null;
  try {
    const db = readDbFn();
    loadedDb = db;
    const usersCount = Array.isArray(db && db.users) ? db.users.length : 0;
    const productsCount = Array.isArray(db && db.products) ? db.products.length : 0;
    datastore.summary = {
      users: usersCount,
      products: productsCount
    };
    if (isSqliteProviderEnabledFn()) {
      datastore.normalization = getSqliteNormalizationStatusFn(db);
    }
  } catch (error) {
    datastore.healthy = false;
    datastore.error = String(error && error.message ? error.message : error);
  }

  let telemetry = {
    enabled: false,
    version: "phase123-v1"
  };
  try {
    telemetry = {
      ...getTelemetryPersistenceStatusFn(env),
      ok: true
    };
  } catch (error) {
    telemetry = {
      enabled: false,
      version: "phase123-v1",
      ok: false,
      errorCode: "TELEMETRY_STATUS_UNAVAILABLE"
    };
  }

  const notifications = {
    queueAvailable: Boolean(loadedDb)
  };
  if (loadedDb) {
    try {
      notifications.queue = buildNotificationQueueSnapshot(loadedDb, { maxRecent: 10 });
    } catch (error) {
      notifications.queueAvailable = false;
    }
  }

  const auth = {
    healthy: true
  };
  try {
    resolveJwtSecretFn();
  } catch (error) {
    auth.healthy = false;
    auth.error = String(error && error.message ? error.message : error);
  }

  const orderReservationScheduler = getOrderSchedulerStatusFn() || {};
  const phoneVerificationScheduler = getPhoneSchedulerStatusFn() || {};

  const razorpayConfig = resolveRazorpayConfigFn() || {};
  const razorpay = {
    provider: String(razorpayConfig.provider || "simulated").trim().toLowerCase() || "simulated",
    enabled: isRazorpayEnabledFn()
  };

  const integrations = {
    razorpay,
    drive: {
      configured: isDriveConfiguredFn()
    },
    twilio: {
      sms: resolveTwilioChannelHealth("sms"),
      whatsapp: resolveTwilioChannelHealth("whatsapp")
    }
  };

  const criticalDependencies = [
    datastore.healthy === true,
    auth.healthy === true,
    orderReservationScheduler.healthy === true
  ];
  const ok = criticalDependencies.every(Boolean);
  const uptimeSeconds = Math.max(0, Math.round(Number(processUptime()) || 0));

  return {
    ok,
    status: ok ? "ok" : "degraded",
    service: "electromart-backend",
    timestamp: nowIso,
    uptimeSeconds,
    storageProvider,
    build: buildBuildMetadata(env),
    memory: buildMemorySnapshot(processMemoryUsage),
    catalogCache: getCatalogCacheStatsFn(),
    coldStart: {
      strategy: "lazy-datastore-readiness-with-telemetry-restore",
      booting: uptimeSeconds <= 5,
      telemetryPersistenceEnabled: telemetry.enabled === true,
      sqliteDurabilityChecked: Boolean(datastore.sqlite && datastore.sqlite.durability)
    },
    dependencies: {
      datastore,
      auth,
      schedulers: {
        orderReservation: orderReservationScheduler,
        phoneVerification: phoneVerificationScheduler
      },
      integrations,
      telemetry,
      notifications
    }
  };
}

/**
 * Phase 127: public-safe health projection. Paths, provider internals, error
 * strings, secret metadata and scheduler timestamps stay on the server and are
 * never returned to anonymous callers of `/api/health`.
 */
function buildPublicHealthSnapshot(snapshot = {}) {
  const source = snapshot && typeof snapshot === "object" ? snapshot : {};
  const buildSource = source.build && typeof source.build === "object" ? source.build : {};
  const memorySource = source.memory && typeof source.memory === "object" ? source.memory : {};
  const cacheSource = source.catalogCache && typeof source.catalogCache === "object" ? source.catalogCache : {};
  const dependenciesSource = source.dependencies && typeof source.dependencies === "object"
    ? source.dependencies
    : {};
  const datastore = dependenciesSource.datastore && typeof dependenciesSource.datastore === "object"
    ? dependenciesSource.datastore
    : {};
  const auth = dependenciesSource.auth && typeof dependenciesSource.auth === "object"
    ? dependenciesSource.auth
    : {};
  const schedulers = dependenciesSource.schedulers && typeof dependenciesSource.schedulers === "object"
    ? dependenciesSource.schedulers
    : {};
  const projectScheduler = (value) => ({
    healthy: Boolean(value && typeof value === "object" && value.healthy === true)
  });
  const datastoreHealthy = datastore.healthy === true;
  const authHealthy = auth.healthy === true;
  const publicOk = datastoreHealthy && authHealthy;

  return {
    ok: publicOk,
    status: publicOk ? "ok" : "degraded",
    service: String(source.service || "electromart-backend"),
    timestamp: String(source.timestamp || new Date().toISOString()),
    uptimeSeconds: Math.max(0, Math.round(Number(source.uptimeSeconds) || 0)),
    build: {
      serviceVersion: String(buildSource.serviceVersion || "unknown"),
      releaseTag: String(buildSource.releaseTag || "unknown"),
      commitSha: String(buildSource.commitSha || "unknown")
    },
    memory: {
      rssBytes: Math.max(0, Number(memorySource.rssBytes) || 0),
      heapUsedBytes: Math.max(0, Number(memorySource.heapUsedBytes) || 0)
    },
    catalogCache: {
      entries: Math.max(0, Number(cacheSource.entries) || 0),
      hitRate: Number.isFinite(Number(cacheSource.hitRate)) ? Number(cacheSource.hitRate) : 0,
      defaultTtlMs: Math.max(0, Number(cacheSource.defaultTtlMs) || 0)
    },
    dependencies: {
      datastore: {
        healthy: datastore.healthy === true
      },
      auth: {
        healthy: auth.healthy === true
      },
      schedulers: {
        orderReservation: projectScheduler(schedulers.orderReservation),
        phoneVerification: projectScheduler(schedulers.phoneVerification)
      }
    }
  };
}

/**
 * Phase 76 readiness probe: unlike `/api/health` (a broad diagnostics snapshot)
 * this answers the single question a load balancer asks — "can this instance
 * serve reads from its datastore right now?" — using a non-mutating read.
 */
function buildReadinessSnapshot(options = {}) {
  const nowIso = options.now ? new Date(options.now).toISOString() : new Date().toISOString();
  const readDbFn = typeof options.readDb === "function" ? options.readDb : readDb;
  const getDbProviderFn = typeof options.getDbProvider === "function" ? options.getDbProvider : getDbProvider;
  const processUptime = typeof options.processUptime === "function" ? options.processUptime : () => process.uptime();
  const processMemoryUsage = typeof options.processMemoryUsage === "function"
    ? options.processMemoryUsage
    : () => process.memoryUsage();
  const getCatalogCacheStatsFn = typeof options.getCatalogCacheStats === "function"
    ? options.getCatalogCacheStats
    : () => catalogCache.stats();
  const getTelemetryPersistenceStatusFn = typeof options.getTelemetryPersistenceStatus === "function"
    ? options.getTelemetryPersistenceStatus
    : getTelemetryPersistenceStatus;
  const env = options.env && typeof options.env === "object" ? options.env : process.env;

  const provider = String(getDbProviderFn() || "json").trim().toLowerCase() || "json";
  const checks = {};
  let datastoreOk = true;

  try {
    const db = readDbFn();
    const users = Array.isArray(db && db.users) ? db.users.length : 0;
    const products = Array.isArray(db && db.products) ? db.products.length : 0;
    checks.datastore = {
      ok: true,
      provider,
      readable: true,
      users,
      products
    };
  } catch (error) {
    datastoreOk = false;
    // Never echo the driver message: it can contain a filesystem path or PII.
    checks.datastore = {
      ok: false,
      provider,
      readable: false,
      error: "datastore_unreadable"
    };
  }

  const cache = getCatalogCacheStatsFn() || {};
  checks.catalogCache = {
    ok: true,
    entries: Math.max(0, Number(cache.entries) || 0),
    hitRate: Number.isFinite(Number(cache.hitRate)) ? Number(cache.hitRate) : 0,
    defaultTtlMs: Math.max(0, Number(cache.defaultTtlMs) || 0)
  };

  let telemetry = { enabled: false, version: "phase123-v1" };
  try {
    const status = getTelemetryPersistenceStatusFn(env);
    telemetry = {
      enabled: status && status.enabled === true,
      version: status && status.version ? status.version : "phase123-v1"
    };
  } catch (error) {
    telemetry = { enabled: false, version: "phase123-v1" };
  }
  checks.telemetry = {
    ok: true,
    enabled: telemetry.enabled,
    version: telemetry.version
  };

  const uptimeSeconds = Math.max(0, Math.round(Number(processUptime()) || 0));
  checks.coldStart = {
    ok: true,
    strategy: "lazy-datastore-warm-on-first-read",
    uptimeSeconds,
    telemetryPersistenceEnabled: telemetry.enabled
  };

  const ok = datastoreOk;
  return {
    ok,
    status: ok ? "ready" : "not_ready",
    service: "electromart-backend",
    timestamp: nowIso,
    uptimeSeconds,
    build: buildBuildMetadata(env),
    memory: buildMemorySnapshot(processMemoryUsage),
    checks
  };
}

module.exports = {
  buildBuildMetadata,
  buildMemorySnapshot,
  buildPublicHealthSnapshot,
  buildReadinessSnapshot,
  buildRuntimeHealthSnapshot,
  resolveTwilioChannelHealth
};
