const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { buildLogEntry, logAudit, logWarn } = require("../src/lib/logger");
const { errorHandler } = require("../src/middleware/requestContextMiddleware");
const { buildReadinessSnapshot, buildRuntimeHealthSnapshot } = require("../src/lib/runtimeHealth");
const { createVerifiedBackup, verifyArtifact } = require("../src/lib/backupManager");
const { parseBackupArgs } = require("../scripts/backup-db");

const BACKEND_VERSION = require("../package.json").version;

function createTempWorkspace() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "electromart-phase76-"));
}

function writeJson(filePath, payload) {
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
}

function createResponseDouble() {
  return {
    headers: {},
    statusCode: 200,
    body: null,
    headersSent: false,
    setHeader(name, value) {
      this.headers[String(name)] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
}

test("logWarn and logAudit emit JSON records with their severity", () => {
  const lines = [];
  const originalWarn = console.warn;
  const originalLog = console.log;
  console.warn = (...args) => lines.push(args.join(" "));
  console.log = (...args) => lines.push(args.join(" "));

  try {
    logWarn("catalog_cache_stale", { entries: 3 });
    logAudit("admin_refund_recorded", { amount: 1999 });
  } finally {
    console.warn = originalWarn;
    console.log = originalLog;
  }

  assert.equal(lines.length, 2);
  const warnEntry = JSON.parse(lines[0]);
  const auditEntry = JSON.parse(lines[1]);
  assert.equal(warnEntry.level, "warn");
  assert.equal(warnEntry.event, "catalog_cache_stale");
  assert.equal(warnEntry.entries, 3);
  assert.match(warnEntry.timestamp, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(auditEntry.level, "audit");
  assert.equal(auditEntry.event, "admin_refund_recorded");
  assert.equal(auditEntry.amount, 1999);
});

test("structured logs redact credentials, OTPs and card data recursively", () => {
  const entry = buildLogEntry("audit", "payment_attempt", {
    password: "hunter2",
    accessToken: "tok_live_123",
    otp: "123456",
    authorization: "Bearer top-secret",
    clientSecret: "shh",
    cardNumber: "4111111111111111",
    cvv: "123",
    nested: {
      refreshToken: "refresh-token-value",
      otpCode: "999999",
      apiKey: "api-key-value"
    }
  });
  const serialized = JSON.stringify(entry);

  [
    "hunter2",
    "tok_live_123",
    "123456",
    "Bearer top-secret",
    "shh",
    "4111111111111111",
    "refresh-token-value",
    "999999",
    "api-key-value"
  ].forEach((secret) => {
    assert.equal(serialized.includes(secret), false, `secret leaked: ${secret}`);
  });

  assert.equal(entry.password, "[REDACTED]");
  assert.equal(entry.otp, "[REDACTED]");
  assert.equal(entry.cardNumber, "[REDACTED]");
  assert.equal(entry.cvv, "[REDACTED]");
  assert.equal(entry.nested.refreshToken, "[REDACTED]");
});

test("errorHandler returns safe JSON with requestId and never leaks the stack", () => {
  const req = {
    requestId: "trace-phase76",
    method: "POST",
    originalUrl: "/api/checkout"
  };
  const res = createResponseDouble();
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(args.join(" "));

  try {
    const error = new Error("card 4111111111111111 rejected");
    error.stack = "Error: card 4111111111111111 rejected\n    at secret.js:1:1";
    errorHandler(error, req, res, () => {});
  } finally {
    console.error = originalError;
  }

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    message: "Internal server error",
    requestId: "trace-phase76"
  });
  const bodyText = JSON.stringify(res.body);
  assert.equal(bodyText.includes("4111111111111111"), false);
  assert.equal(bodyText.includes("secret.js"), false);
  assert.equal(logged.join("\n").includes("4111111111111111"), false);
  assert.equal(logged.join("\n").includes("secret.js"), false);
});

test("health snapshot exposes uptime, memory, cache stats and build metadata", () => {
  const snapshot = buildRuntimeHealthSnapshot({
    now: "2026-12-16T08:00:00.000Z",
    processUptime: () => 321.7,
    processMemoryUsage: () => ({
      rss: 104857600,
      heapTotal: 52428800,
      heapUsed: 26214400,
      external: 1048576,
      arrayBuffers: 524288
    }),
    getCatalogCacheStats: () => ({
      entries: 12,
      hits: 30,
      misses: 6,
      hitRate: 0.8333,
      defaultTtlMs: 15000
    }),
    env: {
      NODE_ENV: "production",
      GIT_COMMIT_SHA: "abc1234"
    },
    getDbProvider: () => "json",
    isSqliteProviderEnabled: () => false,
    readDb: () => ({ users: [{ id: "u1" }], products: [{ id: "p1" }] }),
    resolveJwtSecret: () => "test-secret",
    getOrderReservationExpirySchedulerStatus: () => ({ healthy: true }),
    getPhoneVerificationAutomationSchedulerStatus: () => ({ healthy: true }),
    resolveRazorpayConfig: () => ({ provider: "simulated" }),
    isRazorpayEnabled: () => false,
    isDriveConfigured: () => false
  });

  assert.equal(snapshot.ok, true);
  assert.equal(snapshot.status, "ok");
  assert.equal(snapshot.uptimeSeconds, 322);
  assert.equal(snapshot.memory.rssBytes, 104857600);
  assert.equal(snapshot.memory.rssMb, 100);
  assert.equal(snapshot.memory.heapUsedMb, 25);
  assert.equal(snapshot.build.serviceVersion, BACKEND_VERSION);
  assert.equal(snapshot.build.commitSha, "abc1234");
  assert.equal(snapshot.build.runtimeProfile, "production");
  assert.equal(snapshot.catalogCache.entries, 12);
  assert.equal(snapshot.catalogCache.hitRate, 0.8333);
});

test("readiness probe reports ready after a non-mutating datastore read", () => {
  const snapshot = buildReadinessSnapshot({
    now: "2026-12-16T08:00:00.000Z",
    processUptime: () => 42,
    processMemoryUsage: () => ({ rss: 20971520, heapTotal: 10485760, heapUsed: 5242880, external: 0 }),
    getCatalogCacheStats: () => ({ entries: 4, hitRate: 0.5, defaultTtlMs: 15000 }),
    getDbProvider: () => "json",
    readDb: () => ({ users: [], products: [{ id: "p1" }] }),
    env: { NODE_ENV: "test" }
  });

  assert.equal(snapshot.ok, true);
  assert.equal(snapshot.status, "ready");
  assert.equal(snapshot.uptimeSeconds, 42);
  assert.equal(snapshot.checks.datastore.ok, true);
  assert.equal(snapshot.checks.datastore.readable, true);
  assert.equal(snapshot.checks.datastore.products, 1);
  assert.equal(snapshot.checks.catalogCache.entries, 4);
  assert.equal(snapshot.checks.catalogCache.hitRate, 0.5);
});

test("readiness probe fails closed with a sanitized datastore error", () => {
  const snapshot = buildReadinessSnapshot({
    now: "2026-12-16T08:00:00.000Z",
    processUptime: () => 5,
    processMemoryUsage: () => ({ rss: 0 }),
    getCatalogCacheStats: () => ({ entries: 0, hitRate: 0, defaultTtlMs: 15000 }),
    getDbProvider: () => "sqlite",
    readDb: () => {
      throw new Error("EACCES: C:/private/electromart.sqlite");
    },
    env: { NODE_ENV: "production" }
  });

  assert.equal(snapshot.ok, false);
  assert.equal(snapshot.status, "not_ready");
  assert.equal(snapshot.checks.datastore.readable, false);
  assert.equal(snapshot.checks.datastore.error, "datastore_unreadable");
  const serialized = JSON.stringify(snapshot);
  assert.equal(serialized.includes("EACCES"), false);
  assert.equal(serialized.includes("C:/private"), false);
});

test("createVerifiedBackup writes JSON snapshots and proves their integrity", () => {
  const tempDir = createTempWorkspace();
  try {
    const jsonPrimaryPath = path.join(tempDir, "db.json");
    const jsonBackupPath = path.join(tempDir, "db.json.bak");
    writeJson(jsonPrimaryPath, { users: [{ id: "u1" }], products: [{ id: "p1" }] });
    writeJson(jsonBackupPath, { users: [{ id: "u1" }], products: [{ id: "p1" }, { id: "p2" }] });

    const result = createVerifiedBackup({
      provider: "json",
      now: "2026-12-16T09:00:00.000Z",
      sourcePaths: { jsonPrimaryPath, jsonBackupPath },
      configOverrides: {
        rootDir: path.join(tempDir, "backups"),
        maxBackups: 14,
        maxAgeDays: 30
      }
    });

    assert.equal(result.ok, true);
    assert.equal(result.verification.ok, true);
    assert.equal(result.verification.checked, 2);
    assert.equal(result.verification.failures.length, 0);
    assert.equal(result.verification.artifacts.every((item) => item.ok), true);
    assert.equal(result.verification.artifacts.every((item) => item.sizeBytes > 0), true);
    assert.equal(result.files.every((item) => /^[a-f0-9]{64}$/i.test(item.checksum)), true);

    const manifest = JSON.parse(fs.readFileSync(result.manifestPath, "utf8"));
    assert.equal(manifest.retention.maxBackups, 14);
    assert.equal(manifest.entries.length, 1);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("verifyArtifact rejects corrupt SQLite headers, empty and invalid JSON files", () => {
  const tempDir = createTempWorkspace();
  try {
    const goodSqlite = path.join(tempDir, "good.sqlite");
    fs.writeFileSync(
      goodSqlite,
      Buffer.concat([Buffer.from("SQLite format 3\u0000", "utf8"), Buffer.alloc(64, 1)])
    );
    assert.equal(verifyArtifact({ kind: "sqlite-database", backupPath: goodSqlite }).ok, true);

    const badSqlite = path.join(tempDir, "bad.sqlite");
    fs.writeFileSync(badSqlite, "not-a-real-sqlite-file", "utf8");
    const badResult = verifyArtifact({ kind: "sqlite-database", backupPath: badSqlite });
    assert.equal(badResult.ok, false);
    assert.equal(badResult.reason, "invalid_sqlite_header");

    const emptyJson = path.join(tempDir, "empty.json");
    fs.writeFileSync(emptyJson, "", "utf8");
    assert.equal(verifyArtifact({ kind: "json-primary", backupPath: emptyJson }).reason, "empty");

    const invalidJson = path.join(tempDir, "broken.json");
    fs.writeFileSync(invalidJson, "{not-json", "utf8");
    assert.equal(verifyArtifact({ kind: "json-primary", backupPath: invalidJson }).reason, "invalid_json");

    const missing = verifyArtifact({ kind: "json-primary", backupPath: path.join(tempDir, "missing.json") });
    assert.equal(missing.ok, false);
    assert.equal(missing.reason, "missing");
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("createVerifiedBackup applies the retention window and prunes older runs", () => {
  const tempDir = createTempWorkspace();
  try {
    const jsonPrimaryPath = path.join(tempDir, "db.json");
    const backupsRoot = path.join(tempDir, "backups");
    writeJson(jsonPrimaryPath, { users: [{ id: "u1" }], products: [] });

    ["10:00", "10:10", "10:20"].forEach((clock) => {
      createVerifiedBackup({
        provider: "json",
        now: `2026-12-16T${clock}:00.000Z`,
        sourcePaths: { jsonPrimaryPath },
        configOverrides: {
          rootDir: backupsRoot,
          maxBackups: 2,
          maxAgeDays: 365,
          includeJsonBackup: false
        }
      });
    });

    const runFolders = fs
      .readdirSync(path.join(backupsRoot, "runs"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory());
    assert.equal(runFolders.length, 2);

    const manifest = JSON.parse(fs.readFileSync(path.join(backupsRoot, "backup-manifest.json"), "utf8"));
    assert.equal(manifest.entries.length, 2);
    assert.equal(manifest.retention.maxBackups, 2);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("backup CLI argument parser supports dry-run, provider and retention flags", () => {
  const parsed = parseBackupArgs([
    "--dry-run",
    "--provider=json",
    "--root-dir=C:/tmp/electromart-backups",
    "--max-backups=30",
    "--max-age-days=21",
    "--include-json-bak=false"
  ]);

  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.provider, "json");
  assert.equal(parsed.configOverrides.rootDir, "C:/tmp/electromart-backups");
  assert.equal(parsed.configOverrides.maxBackups, 30);
  assert.equal(parsed.configOverrides.maxAgeDays, 21);
  assert.equal(parsed.configOverrides.includeJsonBackup, "false");
});
