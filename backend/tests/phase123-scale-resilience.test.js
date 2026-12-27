/* ==========================================================================
   ElectroMart - Phase 123 Scale, Cold-Start & Telemetry Resilience suite
   --------------------------------------------------------------------------
   Locks the Phase 123 production contract:

     1. SQLite target validation refuses protected/non-SQLite paths and
        symlinks; opens use WAL, NORMAL sync, foreign keys and autocheckpoint;
        integrity, checkpoint and durability health work and close checkpoints.
     2. JSON -> SQLite migration is import-safe, dry-run first, refuses
        conflicts/unsafe targets/incomplete strict snapshots, and verifies
        checkpoint, integrity and collection counts when applied.
     3. Telemetry persistence is opt-in (unless production profile), bounded,
        atomically replaced, corrupt-safe and flushes on demand.
     4. Monitoring, Web Vitals, sanitized error reports and the notification
        queue persist and restore without leaking PII or destinations.
     5. Runtime health/readiness expose cold-start, durability and telemetry
        metadata while keeping error responses sanitized.
     6. PWA service worker update broadcast, localized update banner, offline
        saved-cart summary and 11-language i18n keys work end to end.
     7. Admin perf routes stay auth + 2FA gated/read-only/no-store and docs
        describe the free-tier durability and keep-alive strategy.

   No protected file (db.json, .env, opencode.json, openconfig.json) is ever
   read or written here; every datastore/state path is a disposable temp file.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const vm = require("vm");

const REPO_ROOT = path.join(__dirname, "..", "..");
const readRoot = (file) => fs.readFileSync(path.join(REPO_ROOT, file), "utf8");
const readBackend = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart|snapdeal|meesho|ajio)\b/i;
const LANGUAGES = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const PHASE123_I18N_KEYS = [
  "pwa_update_title",
  "pwa_update_desc",
  "pwa_update_btn",
  "pwa_update_dismiss",
  "pwa_offline_cart_saved_title",
  "pwa_offline_cart_saved_empty",
  "pwa_offline_cart_saved_items",
  "pwa_offline_cart_saved_total",
  "pwa_offline_cart_saved_open"
];

// Keep implicit telemetry writes off for this test process; explicit temp
// paths are passed wherever persistence behavior is under test.
process.env.TELEMETRY_PERSISTENCE = "disabled";

const sqliteStore = require("../src/lib/sqliteStore");
const migration = require("../src/jobs/migrateJsonToSqlite");
const telemetry = require("../src/lib/telemetryPersistence");
const notificationQueue = require("../src/lib/notificationQueueState");
const monitoring = require("../src/lib/monitoring");
const webVitals = require("../src/lib/webVitalsStore");
const errorBoundary = require("../src/lib/errorBoundaryStore");
const runtimeHealth = require("../src/lib/runtimeHealth");
const cacheHeaders = require("../src/middleware/cacheHeaders");

function makeTempDir(label) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `electromart-phase123-${label}-`));
}

function snapshotEnv(keys) {
  const saved = {};
  keys.forEach((key) => {
    saved[key] = Object.prototype.hasOwnProperty.call(process.env, key) ? process.env[key] : undefined;
  });
  return function restore() {
    keys.forEach((key) => {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    });
  };
}

function createFakeDom() {
  function createElement(tag) {
    const element = {
      tagName: String(tag || "div").toUpperCase(),
      children: [],
      parentNode: null,
      attrs: {},
      listeners: {},
      textContent: "",
      className: "",
      type: "",
      setAttribute(name, value) {
        this.attrs[String(name)] = String(value);
        if (String(name) === "class") this.className = String(value);
      },
      getAttribute(name) {
        return Object.prototype.hasOwnProperty.call(this.attrs, String(name)) ? this.attrs[String(name)] : null;
      },
      removeAttribute(name) {
        delete this.attrs[String(name)];
      },
      appendChild(child) {
        if (child.parentNode && child.parentNode !== this) child.parentNode.removeChild(child);
        child.parentNode = this;
        this.children.push(child);
        return child;
      },
      removeChild(child) {
        const index = this.children.indexOf(child);
        if (index >= 0) this.children.splice(index, 1);
        if (child) child.parentNode = null;
        return child;
      },
      contains(node) {
        if (node === this) return true;
        return this.children.some((child) => child.contains(node));
      },
      addEventListener(type, handler) {
        if (!this.listeners[type]) this.listeners[type] = [];
        this.listeners[type].push(handler);
      },
      dispatch(type, event) {
        (this.listeners[type] || []).forEach((handler) => handler(event || {}));
      },
      click() {
        this.dispatch("click", {});
      },
      querySelector(selector) {
        const match = String(selector).match(/^\[([^\]]+)\]$/);
        if (!match) return null;
        const attribute = match[1];
        const find = (node) => {
          for (const child of node.children) {
            if (Object.prototype.hasOwnProperty.call(child.attrs, attribute)) return child;
            const nested = find(child);
            if (nested) return nested;
          }
          return null;
        };
        return find(this);
      }
    };
    return element;
  }
  const body = createElement("body");
  const documentElement = createElement("html");
  const document = {
    readyState: "complete",
    body,
    documentElement,
    createElement,
    addEventListener() {},
    getElementById() {
      return null;
    }
  };
  return { body, documentElement, document };
}

function makeStorage(seed = {}) {
  const store = { ...seed };
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    setItem(key, value) {
      store[key] = String(value);
    },
    removeItem(key) {
      delete store[key];
    },
    _store: store
  };
}

function loadTranslations() {
  const code = readRoot("translations.js");
  const storage = makeStorage({ electromart_lang_v1: "en" });
  const mockDoc = {
    readyState: "complete",
    documentElement: { lang: "en", dir: "ltr", setAttribute() {} },
    body: {},
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    },
    getElementById() {
      return null;
    },
    addEventListener() {}
  };
  const mockWindow = {
    location: { pathname: "/", href: "https://electromart.in/" },
    localStorage: storage
  };
  const factory = new Function("window", "document", "localStorage", code);
  factory(mockWindow, mockDoc, storage);
  assert.ok(mockWindow.EM_TRANSLATIONS, "translations.js must expose window.EM_TRANSLATIONS");
  return mockWindow.EM_TRANSLATIONS;
}

test("Phase 123 SQLite target validation, WAL durability, checkpoint, integrity and graceful close", () => {
  const dir = makeTempDir("sqlite");
  const restoreEnv = snapshotEnv(["SQLITE_DB_PATH", "SQLITE_NORMALIZATION_MODE", "SQLITE_BUSY_TIMEOUT_MS"]);
  try {
    const sqlitePath = path.join(dir, "phase123.sqlite");
    assert.equal(sqliteStore.validateSqliteTargetPath(sqlitePath), path.resolve(sqlitePath));

    for (const badPath of [
      "",
      path.join(dir, "bad\u0000name.sqlite"),
      path.join(dir, "db.json"),
      path.join(dir, "db.json.bak"),
      path.join(dir, ".env"),
      path.join(dir, "opencode.json"),
      path.join(dir, "openconfig.json"),
      path.join(dir, "notes.txt"),
      path.join(dir, "no-extension")
    ]) {
      assert.throws(
        () => sqliteStore.validateSqliteTargetPath(badPath),
        (error) => error && error.code === "SQLITE_PATH_UNSAFE",
        `unsafe SQLite path must be refused: ${JSON.stringify(badPath)}`
      );
    }

    const directoryTarget = path.join(dir, "folder.sqlite");
    fs.mkdirSync(directoryTarget);
    assert.throws(
      () => sqliteStore.validateSqliteTargetPath(directoryTarget),
      (error) => error && error.code === "SQLITE_PATH_UNSAFE"
    );

    const symlinkTarget = path.join(dir, "link.sqlite");
    const realTarget = path.join(dir, "real-target.sqlite");
    fs.writeFileSync(realTarget, "", "utf8");
    try {
      fs.symlinkSync(realTarget, symlinkTarget);
      assert.throws(
        () => sqliteStore.validateSqliteTargetPath(symlinkTarget),
        (error) => error && error.code === "SQLITE_PATH_UNSAFE"
      );
    } catch (error) {
      if (!error || !["EPERM", "EACCES", "ENOSYS", "EINVAL"].includes(error.code)) throw error;
      /* Windows without symlink privilege: directory/extension checks still cover the guard. */
    }

    process.env.SQLITE_DB_PATH = directoryTarget;
    sqliteStore.closeSqliteDb();
    assert.throws(
      () => sqliteStore.getSqliteDb(),
      (error) => error && error.code === "SQLITE_PATH_UNSAFE"
    );

    process.env.SQLITE_DB_PATH = sqlitePath;
    const db = sqliteStore.getSqliteDb();
    assert.equal(db.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
    assert.equal(db.prepare("PRAGMA synchronous").get().synchronous, 1);
    assert.equal(db.prepare("PRAGMA foreign_keys").get().foreign_keys, 1);
    assert.equal(db.prepare("PRAGMA wal_autocheckpoint").get().wal_autocheckpoint, 1000);
    assert.ok(Number(db.prepare("PRAGMA busy_timeout").get().timeout) >= 1000);

    sqliteStore.writeSqliteSnapshot(
      {
        products: [
          {
            id: "p1",
            sku: "phase123-sku",
            name: "Phase 123 Phone",
            brand: "ElectroMart",
            category: "mobile",
            status: "active",
            segment: "b2c",
            price: 12999,
            stock: 4,
            updatedAt: "2026-12-27T00:00:00.000Z"
          }
        ],
        users: [{ id: "u1", email: "phase123@electromart.test", role: "customer" }],
        orders: []
      },
      { normalizationMode: "compat" }
    );

    const checkpoint = sqliteStore.checkpointSqliteDb(db, { mode: "TRUNCATE" });
    assert.equal(checkpoint.ok, true);
    assert.equal(checkpoint.mode, "TRUNCATE");
    assert.equal(checkpoint.busy, false);

    const integrity = sqliteStore.checkSqliteIntegrity(db);
    assert.equal(integrity.ok, true);
    assert.equal(integrity.integrity, "ok");

    const liveHealth = sqliteStore.getSqliteDurabilityHealth({
      path: sqlitePath,
      env: { ...process.env, SQLITE_DB_PATH: sqlitePath }
    });
    assert.equal(liveHealth.ok, true);
    assert.equal(liveHealth.filePresent, true);
    assert.equal(liveHealth.probed, true);
    assert.equal(liveHealth.journalMode, "wal");
    assert.equal(liveHealth.integrity, "ok");
    assert.ok(liveHealth.sizeBytes > 0);

    sqliteStore.closeSqliteDb();
    const closedIntegrity = sqliteStore.checkSqliteIntegrity();
    assert.equal(closedIntegrity.ok, false);
    assert.equal(closedIntegrity.skipped, true);
    assert.equal(closedIntegrity.errorCode, "SQLITE_NO_CONNECTION");

    const closedHealth = sqliteStore.getSqliteDurabilityHealth({ path: sqlitePath });
    assert.equal(closedHealth.ok, true);
    assert.equal(closedHealth.filePresent, true);
    assert.equal(closedHealth.probed, true);
    assert.equal(closedHealth.integrity, "ok");
    assert.equal(closedHealth.journalMode, "wal");

    const missingHealth = sqliteStore.getSqliteDurabilityHealth({ path: path.join(dir, "missing.sqlite") });
    assert.equal(missingHealth.ok, true);
    assert.equal(missingHealth.filePresent, false);
    assert.equal(missingHealth.probed, false);
    assert.equal(missingHealth.integrity, "not_probed");

    const unsafeHealth = sqliteStore.getSqliteDurabilityHealth({ path: path.join(dir, "db.json") });
    assert.equal(unsafeHealth.ok, false);
    assert.equal(unsafeHealth.errorCode, "SQLITE_PATH_UNSAFE");
    assert.equal(unsafeHealth.filePresent, false);
  } finally {
    sqliteStore.closeSqliteDb();
    restoreEnv();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 123 JSON to SQLite migration is safe, dry-run first and verifies apply", () => {
  const dir = makeTempDir("migration");
  const restoreEnv = snapshotEnv(["SQLITE_DB_PATH", "SQLITE_NORMALIZATION_MODE"]);
  try {
    assert.deepEqual(migration.parseArgs(["--apply", "--strict-normalization"]), {
      apply: true,
      strictNormalization: true
    });
    assert.deepEqual(migration.parseArgs([]), { apply: false, strictNormalization: false });

    const sourcePath = path.join(dir, "source.json");
    const targetPath = path.join(dir, "target.sqlite");
    const source = {
      products: [
        {
          id: "p1",
          sku: "phase123-migrate",
          name: "Migration Phone",
          brand: "ElectroMart",
          category: "mobile",
          status: "active",
          segment: "b2c",
          price: 999,
          stock: 2,
          updatedAt: "2026-12-27T00:00:00.000Z"
        }
      ],
      users: [{ id: "u1", email: "migrate@electromart.test", role: "customer" }],
      orders: [{ id: "o1", userId: "u1", status: "processing", paymentStatus: "paid", total: 999, items: [] }],
      orderNotifications: []
    };
    fs.writeFileSync(sourcePath, JSON.stringify(source), "utf8");

    const summary = migration.buildSummary(source);
    assert.equal(summary.products, 1);
    assert.equal(summary.users, 1);
    assert.equal(summary.orders, 1);
    assert.equal(summary.inventorySettings, 0);
    assert.equal(migration.verifyMigratedCollections(source, source).ok, true);
    const mismatch = migration.verifyMigratedCollections(source, { ...source, orders: [] });
    assert.equal(mismatch.ok, false);
    assert.deepEqual(mismatch.mismatches, [{ key: "orders", expected: 1, actual: 0 }]);

    const dryRun = migration.runMigration({ sourcePath, targetPath, apply: false, env: {} });
    assert.equal(dryRun.applyRequired, true);
    assert.equal(dryRun.migrated, false);
    assert.equal(dryRun.targetPath, path.resolve(targetPath));
    assert.equal(dryRun.summary.products, 1);
    assert.equal(dryRun.normalizationCoverage.fullyNormalized, true);
    assert.equal(fs.existsSync(targetPath), false, "dry-run must not create the SQLite target");

    assert.throws(
      () => migration.runMigration({ sourcePath: targetPath, targetPath, apply: false }),
      (error) => error && error.code === "SQLITE_MIGRATION_TARGET_CONFLICT"
    );
    assert.throws(
      () => migration.runMigration({ sourcePath, targetPath: path.join(dir, "out.json"), apply: false }),
      (error) => error && error.code === "SQLITE_PATH_UNSAFE"
    );
    assert.throws(
      () => migration.runMigration({ sourcePath: path.join(dir, "missing.json"), targetPath, apply: false }),
      (error) => error && error.code === "SQLITE_MIGRATION_SOURCE_MISSING"
    );

    const invalidPath = path.join(dir, "invalid.json");
    fs.writeFileSync(invalidPath, "{not-json", "utf8");
    assert.throws(
      () => migration.runMigration({ sourcePath: invalidPath, targetPath, apply: false }),
      (error) => error && error.code === "SQLITE_MIGRATION_SOURCE_INVALID_JSON"
    );

    const arrayPath = path.join(dir, "array.json");
    fs.writeFileSync(arrayPath, "[]", "utf8");
    assert.throws(
      () => migration.runMigration({ sourcePath: arrayPath, targetPath, apply: false }),
      (error) => error && error.code === "SQLITE_MIGRATION_SOURCE_INVALID"
    );

    const unnormalizedPath = path.join(dir, "unnormalized.json");
    fs.writeFileSync(unnormalizedPath, JSON.stringify({ ...source, legacyExtra: true }), "utf8");
    assert.throws(
      () => migration.runMigration({ sourcePath: unnormalizedPath, targetPath, apply: false, strictNormalization: true }),
      (error) => error && error.code === "SQLITE_NORMALIZATION_INCOMPLETE"
    );

    const applied = migration.runMigration({
      sourcePath,
      targetPath,
      apply: true,
      strictNormalization: true,
      env: { SQLITE_DB_PATH: targetPath }
    });
    assert.equal(applied.migrated, true);
    assert.equal(applied.applyRequired, false);
    assert.equal(applied.verification.ok, true);
    assert.equal(applied.durability.checkpoint.mode, "TRUNCATE");
    assert.equal(applied.durability.checkpoint.ok, true);
    assert.equal(applied.durability.integrity.ok, true);
    assert.equal(applied.durability.health.ok, true);
    assert.equal(applied.durability.health.integrity, "ok");
    assert.equal(fs.existsSync(targetPath), true);

    const { DatabaseSync } = require("node:sqlite");
    const verifyDb = new DatabaseSync(targetPath, { readOnly: true });
    try {
      assert.equal(Number(verifyDb.prepare("SELECT COUNT(*) AS count FROM products").get().count), 1);
      assert.equal(Number(verifyDb.prepare("SELECT COUNT(*) AS count FROM users").get().count), 1);
      assert.equal(Number(verifyDb.prepare("SELECT COUNT(*) AS count FROM orders").get().count), 1);
    } finally {
      verifyDb.close();
    }
  } finally {
    sqliteStore.closeSqliteDb();
    restoreEnv();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 123 telemetry persistence is opt-in, bounded, atomic and corrupt-safe", () => {
  const dir = makeTempDir("telemetry");
  try {
    assert.equal(telemetry.getTelemetryPersistenceStatus({ NODE_ENV: "test" }).enabled, false);
    assert.equal(telemetry.getTelemetryPersistenceStatus({ NODE_ENV: "production" }).enabled, true);
    assert.equal(
      telemetry.getTelemetryPersistenceStatus({ NODE_ENV: "production", TELEMETRY_PERSISTENCE: "disabled" }).enabled,
      false
    );

    const explicitPath = path.join(dir, "custom-state.json");
    assert.equal(
      telemetry.resolveTelemetryStatePath({ TELEMETRY_PERSISTENCE: "enabled", TELEMETRY_STATE_PATH: explicitPath }),
      path.resolve(explicitPath)
    );
    assert.equal(telemetry.resolveTelemetryStatePath({ NODE_ENV: "test" }), "");
    assert.equal(
      telemetry.resolveTelemetryStatePath({
        NODE_ENV: "production",
        TELEMETRY_PERSISTENCE: "false",
        TELEMETRY_STATE_PATH: explicitPath
      }),
      ""
    );
    assert.equal(
      telemetry.resolveTelemetryStatePath({ NODE_ENV: "production", TELEMETRY_STATE_DIR: dir }),
      path.resolve(path.join(dir, "telemetry-state.json"))
    );
    assert.equal(telemetry.validateTelemetryStatePath(path.join(dir, "db.json")), "");
    assert.equal(telemetry.validateTelemetryStatePath(path.join(dir, "notes.txt")), "");
    assert.equal(
      telemetry.validateTelemetryStatePath(path.join(dir, "ok.json")),
      path.resolve(path.join(dir, "ok.json"))
    );

    const status = telemetry.getTelemetryPersistenceStatus({
      TELEMETRY_PERSISTENCE: "enabled",
      TELEMETRY_STATE_PATH: explicitPath,
      TELEMETRY_PERSIST_INTERVAL_MS: "250",
      TELEMETRY_STATE_MAX_BYTES: "4096"
    });
    assert.equal(status.enabled, true);
    assert.equal(status.version, "phase123-v1");
    assert.equal(status.stateFilename, "custom-state.json");
    assert.equal(status.debounceMs, 250);
    assert.equal(status.maxBytes, 4096);

    const statePath = path.join(dir, "telemetry-state.json");
    const env = { TELEMETRY_PERSISTENCE: "enabled", TELEMETRY_STATE_PATH: statePath, TELEMETRY_STATE_MAX_BYTES: "4096" };

    const first = telemetry.persistTelemetrySectionNow(
      "monitoring",
      { totalRequests: 3, statusCodeCounts: { 200: 3 } },
      { statePath, env }
    );
    assert.equal(first.ok, true);
    assert.ok(first.bytes > 0);
    const second = telemetry.persistTelemetrySectionNow(
      "webVitals",
      { samples: [{ name: "lcp", value: 1800 }] },
      { statePath, env }
    );
    assert.equal(second.ok, true);

    const monitoringRead = telemetry.readPersistedTelemetrySection("monitoring", { statePath, env });
    assert.equal(monitoringRead.found, true);
    assert.equal(monitoringRead.section.totalRequests, 3);
    const vitalsRead = telemetry.readPersistedTelemetrySection("webVitals", { statePath, env });
    assert.equal(vitalsRead.found, true);
    assert.equal(vitalsRead.section.samples.length, 1);
    const whole = telemetry.readTelemetryStateFile(statePath, { env });
    assert.equal(whole.ok, true);
    assert.equal(whole.state.version, telemetry.TELEMETRY_VERSION);
    assert.deepEqual(fs.readdirSync(dir).filter((name) => name.endsWith(".tmp")), []);

    const tooLargeWrite = telemetry.writeTelemetryStateFileAtomic(
      statePath,
      { version: telemetry.TELEMETRY_VERSION, updatedAt: null, sections: { huge: { data: "x".repeat(6000) } } },
      { env }
    );
    assert.equal(tooLargeWrite.ok, false);
    assert.equal(tooLargeWrite.errorCode, "TELEMETRY_STATE_TOO_LARGE");
    assert.equal(
      telemetry.readPersistedTelemetrySection("monitoring", { statePath, env }).section.totalRequests,
      3,
      "oversized write must not replace the previous valid state"
    );

    const bigPath = path.join(dir, "big.json");
    fs.writeFileSync(bigPath, JSON.stringify({ sections: { huge: "x".repeat(6000) } }), "utf8");
    const bigRead = telemetry.readTelemetryStateFile(bigPath, { env });
    assert.equal(bigRead.ok, false);
    assert.equal(bigRead.errorCode, "TELEMETRY_STATE_TOO_LARGE");

    const corruptPath = path.join(dir, "corrupt.json");
    fs.writeFileSync(corruptPath, "{not-json", "utf8");
    const corruptRead = telemetry.readTelemetryStateFile(corruptPath, { env });
    assert.equal(corruptRead.ok, false);
    assert.equal(corruptRead.found, true);
    assert.equal(corruptRead.errorCode, "TELEMETRY_STATE_CORRUPT");
    const corruptSection = telemetry.readPersistedTelemetrySection("monitoring", { statePath: corruptPath, env });
    assert.equal(corruptSection.ok, false);
    assert.equal(corruptSection.enabled, true);
    const repaired = telemetry.persistTelemetrySectionNow("monitoring", { totalRequests: 1 }, { statePath: corruptPath, env });
    assert.equal(repaired.ok, true);
    assert.equal(telemetry.readPersistedTelemetrySection("monitoring", { statePath: corruptPath, env }).section.totalRequests, 1);

    const invalidValue = telemetry.persistTelemetrySectionNow("monitoring", ["bad"], { statePath, env });
    assert.equal(invalidValue.ok, false);
    assert.equal(invalidValue.errorCode, "TELEMETRY_SECTION_INVALID");
    const blockedWrite = telemetry.writeTelemetryStateFileAtomic(path.join(dir, "db.json"), { sections: {} }, { env });
    assert.equal(blockedWrite.ok, false);
    assert.equal(blockedWrite.errorCode, "TELEMETRY_PATH_INVALID");

    const queuedPath = path.join(dir, "queued.json");
    const queued = telemetry.queueTelemetrySectionWrite(
      "monitoring",
      () => ({ totalRequests: 7 }),
      { statePath: queuedPath, env, debounceMs: 60000 }
    );
    assert.equal(queued.queued, true);
    const flushed = telemetry.flushTelemetryPersistence({ statePath: queuedPath });
    assert.equal(flushed.ok, true);
    assert.equal(flushed.flushed, 1);
    assert.equal(telemetry.readPersistedTelemetrySection("monitoring", { statePath: queuedPath, env }).section.totalRequests, 7);
    const flushedAgain = telemetry.flushTelemetryPersistence({ statePath: queuedPath });
    assert.equal(flushedAgain.flushed, 0);
  } finally {
    telemetry.clearPendingTelemetryWritesForTesting();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 123 telemetry stores persist sanitized snapshots and restore after cold start", () => {
  const dir = makeTempDir("stores");
  const statePath = path.join(dir, "telemetry-state.json");
  const env = { TELEMETRY_PERSISTENCE: "enabled", TELEMETRY_STATE_PATH: statePath };
  try {
    // Monitoring request counters and normalized route keys.
    monitoring.resetMonitoringStateForTesting();
    monitoring.recordHttpRequest({ method: "GET", path: "/api/products?q=secret&token=abc", statusCode: 200, durationMs: 42 });
    monitoring.recordHttpRequest({ method: "POST", path: "/api/orders/123456?x=1", statusCode: 500, durationMs: 83 });
    assert.equal(monitoring.persistMetricsState({ statePath, env }).ok, true);
    monitoring.recordHttpRequest({ method: "GET", path: "/index.html", statusCode: 200, durationMs: 10 });
    monitoring.resetMonitoringStateForTesting();
    const restoredMetrics = monitoring.restoreMetricsState({ statePath, env });
    assert.equal(restoredMetrics.restored, true);
    assert.equal(restoredMetrics.records, 2);
    const metrics = monitoring.getMetricsSnapshot();
    assert.equal(metrics.requests.total, 2);
    assert.equal(metrics.requests.errors, 1);
    assert.equal(metrics.breakdown.statusCodes["200"], 1);
    assert.equal(metrics.breakdown.statusCodes["500"], 1);
    assert.equal(metrics.breakdown.topRoutes["GET /api/products"], 1);
    assert.equal(metrics.breakdown.topRoutes["POST /api/orders/:id"], 1);
    assert.equal(JSON.stringify(metrics).includes("secret"), false);

    // Web Vitals bounded ring buffer.
    webVitals.resetVitals();
    webVitals.recordVitalSamples([
      { name: "lcp", value: 1800, route: "/index.html?token=field-secret", lang: "hi", version: "phase123-test" },
      { name: "cls", value: 0.08, route: "/cart.html", lang: "en" },
      { name: "inp", value: 220, route: "/products.html", lang: "ta" }
    ]);
    assert.equal(webVitals.persistVitalsState({ statePath, env }).ok, true);
    webVitals.resetVitals();
    const restoredVitals = webVitals.restoreVitalsState({ statePath, env });
    assert.equal(restoredVitals.restored, 3);
    const vitalsSummary = webVitals.buildVitalsSummary();
    assert.equal(vitalsSummary.sampleCount, 3);
    assert.equal(vitalsSummary.metrics.lcp.p75, 1800);
    assert.equal(fs.readFileSync(statePath, "utf8").includes("token=field-secret"), false);

    // Sanitized error-boundary reports.
    errorBoundary.resetErrorReports();
    const acceptedErrors = errorBoundary.recordErrorReports([
      {
        kind: "runtime",
        name: "TypeError",
        message: "checkout failed for user@example.test Bearer abc.def.ghi",
        route: "/orders/123456?token=abc",
        lang: "hi",
        component: "Cart",
        action: "checkout",
        code: "E_TEST",
        occurredAt: "2026-12-27T01:00:00.000Z",
        version: "phase123-test"
      }
    ]);
    assert.equal(acceptedErrors.length, 1);
    assert.equal(errorBoundary.persistErrorBoundaryState({ statePath, env }).ok, true);
    errorBoundary.resetErrorReports();
    const restoredErrors = errorBoundary.restoreErrorBoundaryState({ statePath, env });
    assert.equal(restoredErrors.restored, 1);
    const recentErrors = errorBoundary.getRecentErrors(5);
    assert.equal(recentErrors.length, 1);
    assert.equal(recentErrors[0].route, "/orders/:id");
    assert.equal(recentErrors[0].message.includes("user@example.test"), false);
    assert.equal(recentErrors[0].message.includes("abc.def.ghi"), false);

    // Notification queue snapshot must never include destinations or bodies.
    const queueDb = {
      orderNotifications: [
        {
          id: "n1",
          orderId: "o1",
          eventKey: "order_confirmed",
          channel: "email",
          status: "queued",
          provider: "smtp",
          destination: "secret@example.test",
          to: "secret@example.test",
          email: "secret@example.test",
          phone: "+919876543210",
          subject: "Order secret",
          message: "body secret",
          text: "text secret",
          error: "smtp auth secret",
          createdAt: "2026-12-27T01:00:00.000Z",
          sentAt: null
        },
        {
          id: "n2",
          orderId: "o2",
          eventKey: "order_shipped",
          channel: "sms",
          status: "failed",
          provider: "twilio",
          destination: "+919999999999",
          error: "bad number secret",
          createdAt: "2026-12-27T02:00:00.000Z",
          sentAt: null
        },
        {
          id: "n3",
          orderId: "o3",
          eventKey: "order_delivered",
          channel: "whatsapp",
          status: "sent",
          createdAt: "2026-12-27T03:00:00.000Z",
          sentAt: "2026-12-27T03:01:00.000Z"
        }
      ]
    };
    const queuePersist = notificationQueue.persistNotificationQueueState(queueDb, { statePath, env });
    assert.equal(queuePersist.ok, true);
    const restoredQueue = notificationQueue.restoreNotificationQueueState({ statePath, env });
    assert.equal(restoredQueue.restored, true);
    assert.equal(restoredQueue.snapshot.total, 3);
    assert.equal(restoredQueue.snapshot.queued, 1);
    assert.equal(restoredQueue.snapshot.failed, 1);
    assert.equal(restoredQueue.snapshot.sent, 1);
    assert.equal(restoredQueue.snapshot.byStatus.queued, 1);
    assert.equal(restoredQueue.snapshot.byChannel.email, 1);
    assert.equal(restoredQueue.snapshot.recent.length, 2);
    assert.equal(restoredQueue.snapshot.recent[0].orderId, "o2");
    assert.equal(restoredQueue.snapshot.recent[0].hasError, true);

    const rawState = fs.readFileSync(statePath, "utf8");
    for (const secret of [
      "secret@example.test",
      "+919876543210",
      "+919999999999",
      "Order secret",
      "body secret",
      "text secret",
      "smtp auth secret",
      "bad number secret"
    ]) {
      assert.equal(rawState.includes(secret), false, `telemetry state must not contain ${secret}`);
    }

    const weird = notificationQueue.buildNotificationQueueSnapshot({
      orderNotifications: [{ id: "nx", status: "weird", channel: "pigeon" }]
    });
    assert.equal(weird.byStatus.unknown, 1);
    assert.equal(weird.byChannel.unknown, 1);
    assert.equal(notificationQueue.buildNotificationQueueSnapshot({}).total, 0);
  } finally {
    telemetry.clearPendingTelemetryWritesForTesting();
    monitoring.resetMonitoringStateForTesting();
    webVitals.resetVitals();
    errorBoundary.resetErrorReports();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 123 runtime health and readiness expose cold-start, durability and telemetry metadata", () => {
  const dir = makeTempDir("health");
  const sqlitePath = path.join(dir, "health.sqlite");
  const statePath = path.join(dir, "telemetry-state.json");
  const restoreEnv = snapshotEnv(["SQLITE_DB_PATH", "SQLITE_NORMALIZATION_MODE"]);
  try {
    process.env.SQLITE_DB_PATH = sqlitePath;
    sqliteStore.closeSqliteDb();
    const db = sqliteStore.getSqliteDb();
    sqliteStore.writeSqliteSnapshot(
      {
        products: [{ id: "p1", sku: "health-sku", name: "Health Phone", price: 999, stock: 2 }],
        users: [{ id: "u1", email: "health@electromart.test", role: "customer" }]
      },
      { normalizationMode: "compat" }
    );
    sqliteStore.checkpointSqliteDb(db, { mode: "PASSIVE" });
    sqliteStore.closeSqliteDb();

    const healthEnv = {
      NODE_ENV: "test",
      APP_RUNTIME_ENV: "test",
      TELEMETRY_PERSISTENCE: "enabled",
      TELEMETRY_STATE_PATH: statePath
    };
    const baseOptions = {
      now: "2026-12-27T08:00:00.000Z",
      processUptime: () => 2.4,
      env: healthEnv,
      getDbProvider: () => "sqlite",
      isSqliteProviderEnabled: () => true,
      getSqliteDbPath: () => sqlitePath,
      pathExists: (candidate) => candidate === sqlitePath || fs.existsSync(candidate),
      readDb: () => ({
        users: [{ id: "u1" }],
        products: [{ id: "p1" }],
        orderNotifications: [
          {
            id: "n1",
            orderId: "o1",
            channel: "email",
            status: "queued",
            createdAt: "2026-12-27T00:00:00.000Z",
            destination: "hidden@example.test"
          },
          {
            id: "n2",
            orderId: "o2",
            channel: "sms",
            status: "failed",
            createdAt: "2026-12-27T01:00:00.000Z",
            error: "hidden error"
          }
        ]
      }),
      getSqliteNormalizationStatus: () => ({
        mode: "compat",
        fullyNormalized: true,
        unmanagedTopLevelKeys: [],
        unmanagedNestedKeysByParent: {},
        appState: { rowCount: 0, hasFallbackState: false, keys: [] }
      }),
      resolveJwtSecret: () => "phase123-runtime-health-jwt-secret-2026-abcdefghij",
      getOrderReservationExpirySchedulerStatus: () => ({ healthy: true, enabled: true, inFlight: false, intervalMs: 30000 }),
      getPhoneVerificationAutomationSchedulerStatus: () => ({ healthy: true, enabled: false, active: false, inFlight: false, intervalMs: 0, channels: [] }),
      resolveRazorpayConfig: () => ({ provider: "simulated" }),
      isRazorpayEnabled: () => false,
      isDriveConfigured: () => false,
      getCatalogCacheStats: () => ({ entries: 0, hits: 0, misses: 0, hitRate: 0, defaultTtlMs: 15000 })
    };

    const snapshot = runtimeHealth.buildRuntimeHealthSnapshot(baseOptions);
    assert.equal(snapshot.ok, true);
    assert.equal(snapshot.status, "ok");
    assert.equal(snapshot.coldStart.strategy, "lazy-datastore-readiness-with-telemetry-restore");
    assert.equal(snapshot.coldStart.booting, true);
    assert.equal(snapshot.coldStart.telemetryPersistenceEnabled, true);
    assert.equal(snapshot.coldStart.sqliteDurabilityChecked, true);
    assert.equal(snapshot.dependencies.datastore.sqlite.durability.ok, true);
    assert.equal(snapshot.dependencies.datastore.sqlite.durability.filePresent, true);
    assert.equal(snapshot.dependencies.datastore.sqlite.durability.integrity, "ok");
    assert.equal(snapshot.dependencies.datastore.sqlite.durability.journalMode, "wal");
    assert.equal(snapshot.dependencies.telemetry.enabled, true);
    assert.equal(snapshot.dependencies.telemetry.version, "phase123-v1");
    assert.equal(snapshot.dependencies.notifications.queueAvailable, true);
    assert.equal(snapshot.dependencies.notifications.queue.total, 2);
    assert.equal(snapshot.dependencies.notifications.queue.failed, 1);
    assert.equal(JSON.stringify(snapshot.dependencies.notifications).includes("hidden@example.test"), false);
    assert.equal(JSON.stringify(snapshot.dependencies.notifications).includes("hidden error"), false);

    const degraded = runtimeHealth.buildRuntimeHealthSnapshot({
      ...baseOptions,
      getSqliteDurabilityHealth: () => ({
        ok: false,
        filePresent: true,
        probed: true,
        integrity: "failed",
        errorCode: "SQLITE_INTEGRITY_FAILED"
      })
    });
    assert.equal(degraded.ok, false);
    assert.equal(degraded.status, "degraded");
    assert.equal(degraded.dependencies.datastore.healthy, false);
    assert.equal(degraded.dependencies.datastore.sqlite.durability.errorCode, "SQLITE_INTEGRITY_FAILED");

    const ready = runtimeHealth.buildReadinessSnapshot({
      env: healthEnv,
      processUptime: () => 12,
      getDbProvider: () => "sqlite",
      readDb: () => ({ users: [{ id: "u1" }], products: [{ id: "p1" }] }),
      getCatalogCacheStats: () => ({ entries: 0, hits: 0, misses: 0, hitRate: 0, defaultTtlMs: 15000 })
    });
    assert.equal(ready.ok, true);
    assert.equal(ready.status, "ready");
    assert.equal(ready.checks.telemetry.enabled, true);
    assert.equal(ready.checks.telemetry.version, "phase123-v1");
    assert.equal(ready.checks.coldStart.strategy, "lazy-datastore-warm-on-first-read");
    assert.equal(ready.checks.coldStart.telemetryPersistenceEnabled, true);

    const failed = runtimeHealth.buildReadinessSnapshot({
      env: healthEnv,
      getDbProvider: () => "sqlite",
      readDb: () => {
        throw new Error(`cannot open ${sqlitePath} password=secret`);
      }
    });
    assert.equal(failed.ok, false);
    assert.equal(failed.status, "not_ready");
    assert.equal(failed.checks.datastore.ok, false);
    assert.equal(failed.checks.datastore.error, "datastore_unreadable");
    assert.equal(JSON.stringify(failed.checks.datastore).includes(sqlitePath), false);
    assert.equal(JSON.stringify(failed).includes("password=secret"), false);
    assert.equal(failed.checks.coldStart.ok, true);
    assert.equal(failed.checks.telemetry.ok, true);

    const serverSource = readBackend("src/server.js");
    assert.match(serverSource, /function restoreTelemetryStoresOnColdStart\(\)/);
    assert.match(serverSource, /function startServer\(options = \{\}\) \{\s*restoreTelemetryStoresOnColdStart\(\);\s*const app = createApp\(options\);/);
    assert.match(serverSource, /module\.exports = \{[\s\S]*restoreTelemetryStoresOnColdStart,[\s\S]*startServer/);
  } finally {
    sqliteStore.closeSqliteDb();
    restoreEnv();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Phase 123 service worker broadcasts updates and check-version responses safely", async () => {
  const swSource = readRoot("sw.js");
  new vm.Script(swSource, { filename: "sw.js" });
  assert.equal(swSource.includes('const PWA_VERSION = "phase112-v2";'), true);
  assert.equal(swSource.includes('const UPDATE_MESSAGE_TYPE = "UPDATE_AVAILABLE";'), true);
  assert.equal(swSource.includes("notifyClientsUpdateAvailable"), true);
  assert.doesNotMatch(swSource, FORBIDDEN_BRAND);

  const listeners = {};
  const deletedCaches = [];
  const postedToClients = [];
  let claimCount = 0;
  let skipWaitingCount = 0;
  let matchAllOptions = null;
  const selfObject = {
    location: { origin: "https://electromart.in" },
    addEventListener(type, handler) {
      listeners[type] = handler;
    },
    skipWaiting() {
      skipWaitingCount += 1;
      return Promise.resolve();
    },
    clients: {
      claim() {
        claimCount += 1;
        return Promise.resolve();
      },
      matchAll(options) {
        matchAllOptions = options;
        return Promise.resolve([
          { postMessage(message) { postedToClients.push(message); } },
          null,
          {}
        ]);
      }
    }
  };
  const caches = {
    keys() {
      return Promise.resolve([
        "electromart-static-phase96-old",
        "electromart-static-phase112-v2",
        "electromart-runtime-phase112-v2",
        "electromart-api-phase112-v2"
      ]);
    },
    delete(key) {
      deletedCaches.push(key);
      return Promise.resolve(true);
    },
    open() {
      return Promise.resolve({
        add() { return Promise.resolve(); },
        put() { return Promise.resolve(); },
        match() { return Promise.resolve(null); }
      });
    },
    match() {
      return Promise.resolve(null);
    }
  };
  const context = vm.createContext({
    self: selfObject,
    caches,
    console,
    Promise,
    URL,
    Response,
    Request,
    fetch: async () => new Response("", { status: 200 })
  });
  vm.runInContext(swSource, context, { filename: "sw.js" });

  assert.equal(typeof listeners.activate, "function");
  assert.equal(typeof listeners.message, "function");
  let activationPromise = null;
  listeners.activate({ waitUntil(promise) { activationPromise = promise; } });
  await activationPromise;
  assert.deepEqual(deletedCaches, ["electromart-static-phase96-old"]);
  assert.equal(claimCount, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(matchAllOptions)), { type: "window", includeUncontrolled: true });
  assert.deepEqual(JSON.parse(JSON.stringify(postedToClients)), [{ type: "UPDATE_AVAILABLE", version: "phase112-v2" }]);

  const sourceMessages = [];
  listeners.message({
    data: { type: "CHECK_VERSION" },
    source: { postMessage(message) { sourceMessages.push(message); } }
  });
  assert.deepEqual(JSON.parse(JSON.stringify(sourceMessages)), [{ type: "SW_VERSION", version: "phase112-v2" }]);

  listeners.message({
    data: { type: "SKIP_WAITING" },
    source: { postMessage() { sourceMessages.push({ type: "UNEXPECTED" }); } }
  });
  assert.equal(skipWaitingCount, 1);
  assert.equal(sourceMessages.length, 1);
});

test("Phase 123 PWA client shows localized update banner, respects RTL and refreshes offline cart", () => {
  const translations = loadTranslations();

  for (const lang of LANGUAGES) {
    assert.ok(translations[lang], `translations must include ${lang}`);
    for (const key of PHASE123_I18N_KEYS) {
      assert.equal(
        typeof translations[lang][key],
        "string",
        `${lang}.${key} must be a localized string`
      );
      assert.ok(translations[lang][key].trim().length > 0, `${lang}.${key} must not be empty`);
      assert.doesNotMatch(translations[lang][key], FORBIDDEN_BRAND);
    }
  }

  // Execute pwa.js against a lightweight fake DOM and verify behavior.
  const dom = createFakeDom();
  const storage = makeStorage({ electromart_lang_v1: "en", electromart_lang: "en" });
  const swListeners = {};
  const registered = [];
  const windowListeners = {};
  let reloadCount = 0;
  const fakeWindow = {
    localStorage: storage,
    location: {
      pathname: "/index.html",
      protocol: "https:",
      reload() {
        reloadCount += 1;
      }
    },
    isSecureContext: true,
    EM_TRANSLATIONS: translations,
    addEventListener(type, handler) {
      if (!windowListeners[type]) windowListeners[type] = [];
      windowListeners[type].push(handler);
    }
  };
  const fakeNavigator = {
    serviceWorker: {
      controller: null,
      addEventListener(type, handler) {
        if (!swListeners[type]) swListeners[type] = [];
        swListeners[type].push(handler);
      },
      register(url, options) {
        registered.push({ url, options });
        return Promise.resolve({
          addEventListener() {},
          installing: null
        });
      }
    }
  };
  const pwaContext = vm.createContext({
    window: fakeWindow,
    document: dom.document,
    navigator: fakeNavigator,
    localStorage: storage,
    console,
    Date,
    setTimeout,
    clearTimeout
  });
  vm.runInContext(readRoot("pwa.js"), pwaContext, { filename: "pwa.js" });

  assert.equal(registered.length, 1);
  assert.equal(registered[0].url, "sw.js");
  assert.equal(registered[0].options.scope, "./");
  assert.equal(typeof fakeWindow.EM_PWA.showUpdateBanner, "function");
  assert.equal(typeof fakeWindow.EM_PWA.removeUpdateBanner, "function");

  // Service worker message triggers the update banner.
  (swListeners.message || []).forEach((handler) => handler({ data: { type: "UPDATE_AVAILABLE", version: "phase112-v2" } }));
  assert.equal(dom.body.children.length, 1);
  const banner = dom.body.children[0];
  assert.equal(banner.className, "em-pwa-banner em-pwa-banner--update");
  assert.equal(banner.getAttribute("role"), "status");
  assert.equal(banner.getAttribute("aria-label"), translations.en.pwa_update_title);
  assert.equal(banner.querySelector("[data-em-pwa-update-title]").textContent, translations.en.pwa_update_title);
  assert.equal(banner.querySelector("[data-em-pwa-update-desc]").textContent, translations.en.pwa_update_desc);
  assert.equal(banner.querySelector("[data-em-pwa-update-reload]").textContent, translations.en.pwa_update_btn);
  assert.equal(banner.querySelector("[data-em-pwa-update-later]").textContent, translations.en.pwa_update_dismiss);

  // Language change updates copy and Urdu flips the document to RTL.
  storage.setItem("electromart_lang_v1", "ur");
  storage.setItem("electromart_lang", "ur");
  (windowListeners.languageChanged || []).forEach((handler) => handler({}));
  assert.equal(dom.documentElement.getAttribute("dir"), "rtl");
  assert.equal(banner.querySelector("[data-em-pwa-update-title]").textContent, translations.ur.pwa_update_title);
  assert.equal(banner.querySelector("[data-em-pwa-update-desc]").textContent, translations.ur.pwa_update_desc);

  banner.querySelector("[data-em-pwa-update-later]").click();
  assert.equal(dom.body.children.length, 0, "Later button must dismiss the update banner");

  fakeWindow.EM_PWA.showUpdateBanner();
  const secondBanner = dom.body.children[0];
  secondBanner.querySelector("[data-em-pwa-update-reload]").click();
  assert.equal(reloadCount, 1, "Reload button must reload the page");

  fakeWindow.EM_PWA.removeUpdateBanner();
  assert.equal(dom.body.children.length, 0);

  // offline.html inline script reads saved cart quantities and translates copy.
  const offlineSource = readRoot("offline.html");
  assert.match(offlineSource, /id="emOfflineCartSummary"/);
  assert.ok(offlineSource.includes('data-i18n="pwa_offline_cart_saved_title"'));
  assert.ok(offlineSource.includes('data-i18n="pwa_offline_cart_saved_empty"'));
  assert.ok(offlineSource.includes('data-i18n="pwa_offline_cart_saved_open"'));
  assert.ok(offlineSource.indexOf('src="translations.js"') < offlineSource.indexOf('src="footer.js"'));
  assert.doesNotMatch(
    offlineSource.replace(/<script[\s\S]*?<\/script>/gi, " "),
    FORBIDDEN_BRAND
  );
  const inlineMatch = offlineSource.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(inlineMatch, "offline.html must keep its inline retry/cart script");
  new vm.Script(inlineMatch[1], { filename: "offline-inline.js" });

  const countEl = {
    attrs: { "data-i18n": "pwa_offline_cart_saved_empty" },
    textContent: "",
    setAttribute(name, value) {
      this.attrs[name] = String(value);
    },
    removeAttribute(name) {
      delete this.attrs[name];
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    }
  };
  const retryEl = {
    handlers: {},
    addEventListener(type, handler) {
      this.handlers[type] = handler;
    }
  };
  const offlineStorage = makeStorage({ electromart_lang_v1: "en", electromart_lang: "en" });
  let offlineReloads = 0;
  const offlineWindowListeners = {};
  const offlineWindow = {
    localStorage: offlineStorage,
    EM_TRANSLATIONS: translations,
    location: {
      reload() {
        offlineReloads += 1;
      }
    },
    addEventListener(type, handler) {
      if (!offlineWindowListeners[type]) offlineWindowListeners[type] = [];
      offlineWindowListeners[type].push(handler);
    }
  };
  const offlineDocument = {
    getElementById(id) {
      if (id === "emOfflineCartCount") return countEl;
      if (id === "emOfflineRetry") return retryEl;
      return null;
    }
  };
  const offlineContext = vm.createContext({
    window: offlineWindow,
    document: offlineDocument,
    localStorage: offlineStorage,
    console,
    isFinite
  });
  vm.runInContext(inlineMatch[1], offlineContext, { filename: "offline-inline.js" });

  assert.equal(countEl.textContent, translations.en.pwa_offline_cart_saved_empty);
  assert.equal(countEl.getAttribute("data-i18n"), "pwa_offline_cart_saved_empty");

  offlineStorage.setItem("electromart_cart_v1", JSON.stringify({ p1: 2, p2: 1, p3: 0, p4: -1, p5: "3" }));
  offlineStorage.setItem("electromart_lang_v1", "hi");
  offlineStorage.setItem("electromart_lang", "hi");
  (offlineWindowListeners.languageChanged || []).forEach((handler) => handler({}));
  assert.equal(countEl.textContent, `6 ${translations.hi.pwa_offline_cart_saved_items}`);
  assert.equal(countEl.getAttribute("data-i18n"), null);

  offlineStorage.setItem("electromart_cart_v1", JSON.stringify({ p1: 1 }));
  (offlineWindowListeners.storage || []).forEach((handler) => handler({ key: "electromart_cart_v1" }));
  assert.equal(countEl.textContent, `1 ${translations.hi.pwa_offline_cart_saved_items}`);

  offlineStorage.setItem("electromart_cart_v1", "not-json");
  (offlineWindowListeners.storage || []).forEach((handler) => handler({ key: "electromart_cart_v1" }));
  assert.equal(countEl.textContent, translations.hi.pwa_offline_cart_saved_empty);
  assert.equal(countEl.getAttribute("data-i18n"), "pwa_offline_cart_saved_empty");

  retryEl.handlers.click();
  assert.equal(offlineReloads, 1);

  // cart.js offline notice is wired and styled for RTL.
  const cartSource = readRoot("cart.js");
  assert.match(cartSource, /function syncOfflineSavedCartNotice\(\)/);
  assert.match(cartSource, /window\.addEventListener\("online", syncOfflineSavedCartNotice\)/);
  assert.match(cartSource, /window\.addEventListener\("offline", syncOfflineSavedCartNotice\)/);
  assert.ok(cartSource.includes("emOfflineSavedCartNotice"));
  assert.ok(cartSource.includes("pwa_offline_cart_saved_items"));
  const pwaCss = readRoot("pwa.css");
  assert.ok(pwaCss.includes(".em-offline-saved-cart-notice"));
  assert.ok(pwaCss.includes('html[dir="rtl"] .em-offline-saved-cart-notice'));
});

test("Phase 123 admin perf gating, no-store policy, deployment docs and registry stay aligned", () => {
  const adminPerfSource = readBackend("src/routes/adminPerfRoutes.js");
  assert.match(adminPerfSource, /router\.use\(requireAuth, requireAdmin, requireAdminTwoFactorSession\);/);
  assert.doesNotMatch(adminPerfSource, /router\.(post|put|patch|delete)\(/);
  assert.match(adminPerfSource, /router\.get\("\/vitals"/);
  assert.match(adminPerfSource, /router\.get\("\/errors"/);

  for (const routePath of [
    "/api/perf/vitals",
    "/api/perf/errors",
    "/api/admin/perf/vitals",
    "/api/admin/perf/errors",
    "/api/health",
    "/api/health/ready"
  ]) {
    assert.equal(cacheHeaders.isNoStorePath(routePath), true, `${routePath} must be no-store`);
    assert.match(cacheHeaders.resolveCacheControl("GET", routePath), /no-store/);
  }

  const renderYaml = readRoot("render.yaml");
  assert.ok(renderYaml.includes("Phase 123 scale & cold-start resilience"));
  assert.doesNotMatch(renderYaml, FORBIDDEN_BRAND);
  const checklist = readRoot("GO_LIVE_CHECKLIST.md");
  const sectionIndex = checklist.indexOf("### 17.7 Scale, cold-start & telemetry resilience (Phase 123)");
  assert.ok(sectionIndex >= 0, "GO_LIVE_CHECKLIST.md must document Phase 123 operations");
  const section = checklist.slice(sectionIndex, sectionIndex + 2800);
  for (const needle of [
    "SQLite durability",
    "Non-mutating durability health",
    "Safe JSON -> SQLite migration",
    "Bounded telemetry persistence",
    "Cold-start restore",
    "Keep-alive"
  ]) {
    assert.ok(section.includes(needle), `Phase 123 checklist must include ${needle}`);
  }
  assert.doesNotMatch(section, FORBIDDEN_BRAND);

  const gitignore = readRoot(".gitignore");
  assert.ok(gitignore.includes("backend/src/data/telemetry-state.json"));
  assert.ok(gitignore.includes("backend/src/data/telemetry-state.json.*"));

  const registry = JSON.parse(readRoot(path.join("scripts", "ci", "active-regression-suite.json")));
  assert.equal(registry.phaseContracts.phase120, "backend/tests/phase120-cart-recovery.test.js");
  assert.equal(registry.phaseContracts.phase121, "backend/tests/phase121-referral-growth.test.js");
  assert.equal(registry.phaseContracts.phase122, "backend/tests/phase122-seller-ops-finance.test.js");
  assert.equal(registry.phaseContracts.phase123, "backend/tests/phase123-scale-resilience.test.js");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, registry.phaseContracts.phase123)));

  for (const file of [
    "backend/src/lib/telemetryPersistence.js",
    "backend/src/lib/notificationQueueState.js",
    "backend/src/lib/sqliteStore.js",
    "backend/src/jobs/migrateJsonToSqlite.js",
    "pwa.js",
    "sw.js",
    "offline.html",
    "cart.js",
    "pwa.css"
  ]) {
    assert.doesNotMatch(readRoot(file), FORBIDDEN_BRAND, `${file} must stay pure ElectroMart`);
  }
});
