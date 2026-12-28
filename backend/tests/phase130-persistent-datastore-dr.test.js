/* ==========================================================================
   ElectroMart - Phase 130 Render Blueprint Split, Persistent SQLite &
   Offsite Backup/Restore contract
   --------------------------------------------------------------------------
   Locks the Phase 130 contract:
     1. Free/demo render.yaml is staging + simulated + JSON/compat while the
        paid render.production.yaml enables /var/data persistent SQLite strict,
        autoDeploy: false, STRICT_LIVE_DELIVERY=true and dashboard-managed
        Razorpay live keys.
     2. Runtime env policy + production preflight hard-fail rzp_test_ keys and
        missing live OTP/notification providers when STRICT_LIVE_DELIVERY=true,
        while preserving simulated-provider preflight when strict live delivery
        is off.
     3. SQLite strict mode persists money-critical paymentIdempotencyIntents
        and paymentOutbox as managed tables and only allows explicitly
        allowlisted non-financial app_state fallback keys.
     4. JSON to SQLite migration validates a real-shape snapshot with a
        dry-run simulation (integrity + collection parity), cuts over safely
        with a source backup, and verifies applied parity/integrity.
     5. Verified backups upload encrypted artifacts + manifest + checksum to
        S3/R2/GCS-compatible object storage with retention pruning, remote
        restore drills materialize and verify remote artifacts, and alerts fire
        when the newest backup is older than 26 hours.
     6. Roadmap, manifest and operational docs stay aligned.
   Protected data files are never read or written by this suite.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");

const REPO_ROOT = path.join(__dirname, "..", "..");
const readRoot = (relativePath) => fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");

const { validateRuntimeEnvPolicy } = require("../src/lib/envPolicy");
const { runPreflight } = require("../scripts/preflight-check");
const sqliteStore = require("../src/lib/sqliteStore");
const migration = require("../src/jobs/migrateJsonToSqlite");
const { createVerifiedBackup } = require("../src/lib/backupManager");
const { runRestoreDrill } = require("../src/lib/dataRestoreDrill");
const { evaluateAlertRules, resolveAlertPolicyConfig } = require("../src/lib/alertingPolicy");

const ENV_KEYS = [
  "DB_PROVIDER",
  "SQLITE_DB_PATH",
  "SQLITE_NORMALIZATION_MODE",
  "EM_DB_JSON_PATH",
  "DB_JSON_PATH",
  "PII_ENCRYPTION_KEY",
  "BACKUP_ROOT_DIR",
  "BACKUP_OFFSITE_PROVIDER",
  "BACKUP_OFFSITE_BUCKET",
  "BACKUP_OFFSITE_REGION",
  "BACKUP_OFFSITE_ENDPOINT",
  "BACKUP_OFFSITE_ACCESS_KEY_ID",
  "BACKUP_OFFSITE_SECRET_ACCESS_KEY",
  "BACKUP_OFFSITE_PREFIX",
  "BACKUP_OFFSITE_RETENTION_DAYS",
  "ALLOW_SEEDED_DEMO_USERS"
];

const STRONG_SECRETS = {
  JWT_SECRET: "phase130-production-jwt-secret-strong-value-2026",
  PII_ENCRYPTION_KEY: "phase130-production-pii-key-strong-value-2026",
  OTP_HASH_PEPPER: "phase130-production-otp-pepper-strong-2026",
  RAZORPAY_KEY_ID: "rzp_live_Phase130Key",
  RAZORPAY_KEY_SECRET: "phase130-razorpay-key-secret-strong-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase130-razorpay-webhook-secret-strong-2026",
  TWILIO_ACCOUNT_SID: "ACphase130twilioaccount",
  TWILIO_AUTH_TOKEN: "phase130-twilio-auth-token-strong-2026",
  TWILIO_SMS_FROM: "+919999999999",
  TWILIO_WHATSAPP_FROM: "+919999999999",
  SENDGRID_API_KEY: "SG.phase130.sendgrid.secret.key",
  SENDGRID_FROM_EMAIL: "orders@electromart.in",
  ADMIN_BOOTSTRAP_SECRET: "phase130-admin-bootstrap-secret-strong-2026",
  BACKUP_OFFSITE_ACCESS_KEY_ID: "phase130-offsite-access-key",
  BACKUP_OFFSITE_SECRET_ACCESS_KEY: "phase130-offsite-secret-access-key"
};

function snapshotEnv() {
  return Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));
}

function restoreEnv(snapshot) {
  ENV_KEYS.forEach((key) => {
    if (snapshot[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = snapshot[key];
    }
  });
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `electromart-phase130-${prefix}-`));
}

function parseBlueprintEnv(text) {
  const env = {};
  const lines = String(text || "").split(/\r?\n/);
  let currentKey = "";
  lines.forEach((line) => {
    const keyMatch = line.match(/^\s*-\s*key:\s*([A-Z0-9_]+)\s*$/);
    if (keyMatch) {
      currentKey = keyMatch[1];
      return;
    }
    if (!currentKey) {
      return;
    }
    const valueMatch = line.match(/^\s*value:\s*(.+?)\s*$/);
    if (valueMatch) {
      let value = valueMatch[1].trim();
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      env[currentKey] = value;
      currentKey = "";
      return;
    }
    if (/^\s*sync:\s*false\s*$/.test(line)) {
      env[currentKey] = STRONG_SECRETS[currentKey] || `phase130-strong-secret-value-for-${currentKey}`;
      currentKey = "";
    }
  });
  return env;
}

function withBlueprintSecrets(env) {
  const merged = { ...env };
  Object.entries(STRONG_SECRETS).forEach(([key, value]) => {
    if (!merged[key] || String(merged[key]).includes("replace") || String(merged[key]).includes("changeme")) {
      merged[key] = value;
    }
  });
  return merged;
}

test("phase130: render.yaml is staging/simulated/demo and render.production.yaml is persistent SQLite strict live", () => {
  const demoYaml = readRoot("render.yaml");
  assert.match(demoYaml, /plan:\s*free/);
  assert.match(demoYaml, /autoDeploy:\s*true/);
  assert.doesNotMatch(demoYaml, /^\s*disk:/m);
  assert.match(demoYaml, /key:\s*APP_RUNTIME_ENV[\s\S]{0,80}?value:\s*staging/);
  assert.match(demoYaml, /key:\s*DB_PROVIDER[\s\S]{0,80}?value:\s*json/);
  assert.match(demoYaml, /key:\s*SQLITE_NORMALIZATION_MODE[\s\S]{0,80}?value:\s*compat/);
  assert.match(demoYaml, /key:\s*PAYMENT_PROVIDER[\s\S]{0,80}?value:\s*simulated/);
  assert.ok(demoYaml.includes("Phase 130"), "render.yaml must document the Phase 130 blueprint split");

  const prodPath = path.join(REPO_ROOT, "render.production.yaml");
  assert.equal(fs.existsSync(prodPath), true, "render.production.yaml must exist");
  const prodYaml = fs.readFileSync(prodPath, "utf8");
  assert.match(prodYaml, /plan:\s*(?:starter|standard|pro|professional)/i);
  assert.doesNotMatch(prodYaml, /plan:\s*free/);
  assert.match(prodYaml, /autoDeploy:\s*false/);
  assert.match(prodYaml, /mountPath:\s*\/var\/data/);
  assert.match(prodYaml, /key:\s*APP_RUNTIME_ENV[\s\S]{0,80}?value:\s*production/);
  assert.match(prodYaml, /key:\s*DB_PROVIDER[\s\S]{0,80}?value:\s*sqlite/);
  assert.match(prodYaml, /key:\s*SQLITE_NORMALIZATION_MODE[\s\S]{0,80}?value:\s*strict/);
  assert.match(prodYaml, /key:\s*SQLITE_DB_PATH[\s\S]{0,100}?value:\s*\/var\/data\//);
  assert.match(prodYaml, /key:\s*BACKUP_ROOT_DIR[\s\S]{0,100}?value:\s*\/var\/data\//);
  assert.match(prodYaml, /key:\s*STRICT_LIVE_DELIVERY[\s\S]{0,80}?value:\s*"?true"?/);
  assert.match(prodYaml, /key:\s*PAYMENT_PROVIDER[\s\S]{0,80}?value:\s*razorpay/);
  for (const secretKey of [
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "RAZORPAY_WEBHOOK_SECRET",
    "JWT_SECRET",
    "PII_ENCRYPTION_KEY",
    "OTP_HASH_PEPPER",
    "TWILIO_AUTH_TOKEN",
    "SENDGRID_API_KEY",
    "BACKUP_OFFSITE_SECRET_ACCESS_KEY"
  ]) {
    assert.match(prodYaml, new RegExp(`${secretKey}[\\s\\S]{0,80}?sync:\\s*false`), `${secretKey} must stay dashboard-managed`);
  }
  assert.doesNotMatch(prodYaml, /rzp_test_/);

  const demoEnv = withBlueprintSecrets(parseBlueprintEnv(demoYaml));
  const demoPolicy = validateRuntimeEnvPolicy(demoEnv);
  assert.equal(demoPolicy.ok, true, demoPolicy.errors.join("\n"));
  assert.equal(demoPolicy.runtimeProfile, "staging");

  const prodEnv = withBlueprintSecrets(parseBlueprintEnv(prodYaml));
  const prodPolicy = validateRuntimeEnvPolicy(prodEnv);
  assert.equal(prodPolicy.ok, true, prodPolicy.errors.join("\n"));
  assert.equal(prodPolicy.runtimeProfile, "production");
});

test("phase130: preflight hard-fails production rzp_test_ keys and strict live delivery gaps, preserving strict-off simulated preflight", () => {
  const tempDir = makeTempDir("preflight");
  const dbPath = path.join(tempDir, "db.json");
  fs.writeFileSync(dbPath, JSON.stringify({ users: [], products: [{ id: "p1" }] }, null, 2), "utf8");
  try {
    const prodYaml = readRoot("render.production.yaml");
    const prodEnv = withBlueprintSecrets(parseBlueprintEnv(prodYaml));
    const passing = runPreflight({ env: prodEnv, dbPath, profile: "production" });
    assert.equal(passing.ok, true, JSON.stringify(passing.checks.filter((check) => check.status === "fail")));

    const testKeyEnv = { ...prodEnv, RAZORPAY_KEY_ID: "rzp_test_Phase130SandboxOnly" };
    const testKeyPolicy = validateRuntimeEnvPolicy(testKeyEnv);
    assert.equal(testKeyPolicy.ok, false);
    assert.match(testKeyPolicy.errors.join("\n"), /rzp_test_|live key/i);
    const testKeyReport = runPreflight({ env: testKeyEnv, dbPath, profile: "production" });
    assert.equal(testKeyReport.ok, false);
    assert.ok(testKeyReport.checks.some((check) => check.status === "fail" && /RAZORPAY_KEY_ID|rzp_test_/i.test(`${check.id} ${check.detail}`)));

    const incompleteLiveEnv = {
      ...prodEnv,
      PHONE_VERIFICATION_MODE: "simulated",
      ORDER_NOTIFICATION_SMS_MODE: "simulated",
      ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated",
      BACK_IN_STOCK_EMAIL_MODE: "simulated",
      ORDER_NOTIFICATION_EMAIL_MODE: "simulated"
    };
    const livePolicy = validateRuntimeEnvPolicy(incompleteLiveEnv);
    assert.equal(livePolicy.ok, false);
    assert.match(livePolicy.errors.join("\n"), /STRICT_LIVE_DELIVERY|live OTP|live notification|simulated/i);
    const liveReport = runPreflight({ env: incompleteLiveEnv, dbPath, profile: "production" });
    assert.equal(liveReport.ok, false);

    // With strict live delivery off, the existing production + live Razorpay +
    // simulated OTP/SMS/WhatsApp contract must remain valid (Phase 77).
    const strictOffEnv = {
      ...prodEnv,
      DB_PROVIDER: "json",
      SQLITE_DB_PATH: "",
      SQLITE_NORMALIZATION_MODE: "compat",
      STRICT_LIVE_DELIVERY: "false",
      PHONE_VERIFICATION_MODE: "simulated",
      ORDER_NOTIFICATION_SMS_MODE: "simulated",
      ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated",
      BACK_IN_STOCK_EMAIL_MODE: "simulated",
      ORDER_NOTIFICATION_EMAIL_MODE: "simulated"
    };
    const strictOffReport = runPreflight({ env: strictOffEnv, dbPath, profile: "production" });
    assert.equal(strictOffReport.ok, true, JSON.stringify(strictOffReport.checks.filter((check) => check.status === "fail")));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("phase130: SQLite strict mode manages payment intents/outbox and only allowlists non-financial app_state fallback", () => {
  const tempDir = makeTempDir("sqlite-strict");
  const envBefore = snapshotEnv();
  const sqlitePath = path.join(tempDir, "strict.sqlite");
  const piiKey = "phase130-pii-encryption-test-key-32-bytes";
  try {
    process.env.DB_PROVIDER = "sqlite";
    process.env.SQLITE_DB_PATH = sqlitePath;
    process.env.SQLITE_NORMALIZATION_MODE = "strict";
    process.env.PII_ENCRYPTION_KEY = piiKey;
    process.env.ALLOW_SEEDED_DEMO_USERS = "false";
    sqliteStore.closeSqliteDb();

    const definitions = sqliteStore.getManagedTableDefinitions();
    assert.ok(definitions.paymentIdempotencyIntents, "paymentIdempotencyIntents must be a managed table");
    assert.ok(definitions.paymentOutbox, "paymentOutbox must be a managed table");
    assert.equal(definitions.paymentIdempotencyIntents.table, "payment_idempotency_intents");
    assert.equal(definitions.paymentOutbox.table, "payment_outbox");
    const schema = sqliteStore.getManagedStateSchema();
    assert.ok(schema.topLevelKeys.includes("paymentIdempotencyIntents"));
    assert.ok(schema.topLevelKeys.includes("paymentOutbox"));
    assert.ok(Array.isArray(sqliteStore.STRICT_APP_STATE_FALLBACK_ALLOWLIST));
    assert.ok(sqliteStore.STRICT_APP_STATE_FALLBACK_ALLOWLIST.includes("phoneVerification"));

    const fixture = {
      products: [{
        id: "p1",
        sku: "EM-P130",
        name: "AstraBook Pro 14",
        brand: "AstraTech",
        category: "laptop",
        status: "active",
        segment: "b2c",
        price: 59999,
        stock: 5,
        updatedAt: "2026-12-28T00:00:00.000Z"
      }],
      users: [{
        id: "u1",
        name: "Phase130 Customer",
        email: "phase130-customer@example.test",
        role: "customer",
        updatedAt: "2026-12-28T00:01:00.000Z"
      }],
      orders: [{
        id: "o1",
        userId: "u1",
        status: "processing",
        paymentStatus: "paid",
        createdAt: "2026-12-28T00:02:00.000Z",
        updatedAt: "2026-12-28T00:02:00.000Z"
      }],
      paymentIdempotencyIntents: [{
        id: "intent-1",
        key: "order:o1:pay",
        operation: "createOrder",
        paymentId: "pay1",
        orderId: "o1",
        amount: 59999,
        currency: "INR",
        provider: "razorpay",
        gatewayPaymentId: "pay_gateway_1",
        gatewayRefundId: "",
        status: "completed",
        attempts: 1,
        responseStatus: 200,
        responseBody: { ok: true },
        lastError: "",
        createdAt: "2026-12-28T00:03:00.000Z",
        updatedAt: "2026-12-28T00:03:00.000Z",
        completedAt: "2026-12-28T00:03:00.000Z"
      }],
      paymentOutbox: [{
        id: "outbox-1",
        dedupeKey: "o1:ordered",
        orderId: "o1",
        userId: "u1",
        eventKey: "ordered",
        triggeredBy: "payment-captured",
        triggeredFrom: "razorpay-webhook",
        status: "pending",
        attempts: 1,
        notification: { delivered: false },
        lastError: "",
        createdAt: "2026-12-28T00:04:00.000Z",
        updatedAt: "2026-12-28T00:04:00.000Z",
        completedAt: ""
      }],
      phoneVerification: {
        pendingCode: "654321",
        pendingMobile: "+919812345678",
        verifiedForMobile: "+919800000001"
      }
    };

    const coverage = sqliteStore.summarizeNormalizationCoverage(fixture);
    assert.equal(coverage.fullyNormalized, true);
    assert.deepEqual(coverage.allowlistedTopLevelKeys, ["phoneVerification"]);
    assert.deepEqual(coverage.blockingUnmanagedTopLevelKeys, []);

    sqliteStore.writeSqliteSnapshot(fixture);
    const dbHandle = sqliteStore.getSqliteDb();
    const tableNames = dbHandle.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('payment_idempotency_intents', 'payment_outbox') ORDER BY name"
    ).all().map((row) => String(row.name));
    assert.deepEqual(tableNames, ["payment_idempotency_intents", "payment_outbox"]);
    assert.equal(Number(dbHandle.prepare("SELECT COUNT(*) AS count FROM payment_idempotency_intents").get().count), 1);
    assert.equal(Number(dbHandle.prepare("SELECT COUNT(*) AS count FROM payment_outbox").get().count), 1);
    assert.ok(sqliteStore.getSqliteAppStateSummary().keys.includes("phoneVerification"));

    const restored = require("../src/lib/db").readDb();
    assert.deepEqual(restored.paymentIdempotencyIntents, fixture.paymentIdempotencyIntents);
    assert.deepEqual(restored.paymentOutbox, fixture.paymentOutbox);
    assert.deepEqual(restored.phoneVerification, fixture.phoneVerification);

    assert.throws(
      () => sqliteStore.writeSqliteSnapshot({
        ...fixture,
        unregisteredMoneyLedger: [{ id: "rogue-1", amount: 100 }]
      }),
      (error) => error && error.code === "SQLITE_NORMALIZATION_INCOMPLETE"
    );
  } finally {
    sqliteStore.closeSqliteDb();
    restoreEnv(envBefore);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("phase130: JSON to SQLite migration dry-runs real-shape snapshot with integrity/parity and cuts over safely", () => {
  const tempDir = makeTempDir("migration");
  const envBefore = snapshotEnv();
  const sourcePath = path.join(tempDir, "source.json");
  const targetPath = path.join(tempDir, "target.sqlite");
  try {
    const schema = sqliteStore.getManagedStateSchema();
    const definitions = sqliteStore.getManagedTableDefinitions();
    const fixture = {};
    schema.topLevelKeys.forEach((key) => {
      const configs = Object.values(definitions).filter((item) => item.key === key);
      if (key === "paymentIdempotencyIntents") {
        fixture[key] = [{
          id: "mig-intent-1",
          key: "mig-key-1",
          operation: "createOrder",
          orderId: "mig-o1",
          paymentId: "mig-pay1",
          amount: 1999,
          currency: "INR",
          provider: "razorpay",
          status: "completed",
          attempts: 1,
          createdAt: "2026-12-28T01:00:00.000Z",
          updatedAt: "2026-12-28T01:00:00.000Z"
        }];
      } else if (key === "paymentOutbox") {
        fixture[key] = [{
          id: "mig-outbox-1",
          dedupeKey: "mig-o1:ordered",
          orderId: "mig-o1",
          userId: "mig-u1",
          eventKey: "ordered",
          status: "pending",
          attempts: 0,
          createdAt: "2026-12-28T01:01:00.000Z",
          updatedAt: "2026-12-28T01:01:00.000Z"
        }];
      } else if (configs.some((item) => item.nestedKey)) {
        fixture[key] = {};
        configs.forEach((item) => {
          fixture[key][item.nestedKey] = (item.kind === "nestedCollection")
            ? [{ id: `${item.nestedKey}-1`, status: "success", startedAt: "2026-12-28T01:02:00.000Z" }]
            : { updatedAt: "2026-12-28T01:02:00.000Z" };
        });
      } else if (configs.some((item) => item.kind === "singleton")) {
        fixture[key] = { updatedAt: "2026-12-28T01:03:00.000Z" };
      } else {
        fixture[key] = [{
          id: `${key}-1`,
          name: `${key} fixture`,
          email: `${key}@example.test`,
          status: "active",
          createdAt: "2026-12-28T01:04:00.000Z",
          updatedAt: "2026-12-28T01:04:00.000Z"
        }];
      }
    });
    fixture.products[0] = {
      id: "mig-p1",
      sku: "EM-MIG-1",
      name: "Migration Laptop",
      brand: "AstraTech",
      category: "laptop",
      status: "active",
      segment: "b2c",
      price: 45000,
      stock: 3,
      updatedAt: "2026-12-28T01:05:00.000Z"
    };
    fixture.users[0] = {
      id: "mig-u1",
      email: "migrate@example.test",
      role: "customer",
      updatedAt: "2026-12-28T01:05:00.000Z"
    };
    fixture.orders[0] = {
      id: "mig-o1",
      userId: "mig-u1",
      status: "processing",
      paymentStatus: "paid",
      createdAt: "2026-12-28T01:05:00.000Z",
      updatedAt: "2026-12-28T01:05:00.000Z"
    };
    fixture.phoneVerification = { pendingCode: "123456", verifiedForMobile: "" };
    fs.writeFileSync(sourcePath, `${JSON.stringify(fixture, null, 2)}\n`, "utf8");

    assert.ok(migration.MIGRATION_COLLECTION_KEYS.includes("paymentIdempotencyIntents"));
    assert.ok(migration.MIGRATION_COLLECTION_KEYS.includes("paymentOutbox"));
    const summary = migration.buildSummary(fixture);
    assert.equal(summary.paymentIdempotencyIntents, 1);
    assert.equal(summary.paymentOutbox, 1);

    const dryRun = migration.runMigration({
      sourcePath,
      targetPath,
      apply: false,
      strictNormalization: true,
      env: {}
    });
    assert.equal(dryRun.applyRequired, true);
    assert.equal(dryRun.migrated, false);
    assert.equal(fs.existsSync(targetPath), false, "dry-run must not create the target");
    assert.equal(dryRun.normalizationCoverage.fullyNormalized, true);
    assert.ok(dryRun.simulation);
    assert.equal(dryRun.simulation.ok, true);
    assert.equal(dryRun.simulation.integrity.ok, true);
    assert.equal(dryRun.simulation.verification.ok, true);

    const applied = migration.runMigration({
      sourcePath,
      targetPath,
      apply: true,
      strictNormalization: true,
      env: { SQLITE_DB_PATH: targetPath, SQLITE_NORMALIZATION_MODE: "strict" }
    });
    assert.equal(applied.migrated, true);
    assert.equal(applied.verification.ok, true);
    assert.equal(applied.durability.integrity.ok, true);
    assert.ok(applied.cutover && applied.cutover.sourceBackupPath);
    assert.equal(fs.existsSync(applied.cutover.sourceBackupPath), true);
    assert.deepEqual(JSON.parse(fs.readFileSync(applied.cutover.sourceBackupPath, "utf8")), fixture);

    sqliteStore.closeSqliteDb();
    const verifyDb = new DatabaseSync(targetPath, { readOnly: true });
    try {
      const integrity = verifyDb.prepare("PRAGMA integrity_check").all().map((row) => String(Object.values(row)[0]));
      assert.deepEqual(integrity, ["ok"]);
      assert.equal(Number(verifyDb.prepare("SELECT COUNT(*) AS count FROM payment_idempotency_intents").get().count), 1);
      assert.equal(Number(verifyDb.prepare("SELECT COUNT(*) AS count FROM payment_outbox").get().count), 1);
    } finally {
      verifyDb.close();
    }
  } finally {
    sqliteStore.closeSqliteDb();
    restoreEnv(envBefore);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function createFakeS3Fetch() {
  const objects = new Map();
  const requests = [];
  const fixedNow = "2026-12-28T12:00:00.000Z";
  async function fakeFetch(url, options = {}) {
    const method = String(options.method || "GET").toUpperCase();
    const parsed = new URL(String(url));
    const key = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
    const headers = {};
    new Headers(options.headers || {}).forEach((value, name) => {
      headers[name.toLowerCase()] = value;
    });
    requests.push({ method, url: String(url), headers, body: options.body });
    if (method === "PUT") {
      const body = Buffer.isBuffer(options.body)
        ? options.body
        : Buffer.from(typeof options.body === "string" ? options.body : String(options.body || ""), "utf8");
      objects.set(key, {
        body,
        headers: { ...headers },
        lastModified: fixedNow
      });
      return new Response(null, { status: 200, headers: { etag: '"fake-etag"' } });
    }
    if (method === "HEAD") {
      const entry = objects.get(key);
      if (!entry) {
        return new Response(null, { status: 404 });
      }
      return new Response(null, {
        status: 200,
        headers: {
          "content-length": String(entry.body.length),
          etag: '"fake-etag"',
          "x-amz-meta-sha256": String(entry.headers["x-amz-meta-sha256"] || "")
        }
      });
    }
    if (method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    if (method === "GET") {
      if (parsed.searchParams.get("list-type") === "2") {
        const prefix = parsed.searchParams.get("prefix") || "";
        const contents = [...objects.entries()]
          .filter(([objectKey]) => objectKey.startsWith(prefix))
          .map(([objectKey, entry]) => `<Contents><Key>${escapeXml(objectKey)}</Key><LastModified>${entry.lastModified}</LastModified><Size>${entry.body.length}</Size></Contents>`)
          .join("");
        return new Response(`<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><IsTruncated>false</IsTruncated>${contents}</ListBucketResult>`, {
          status: 200,
          headers: { "content-type": "application/xml" }
        });
      }
      const entry = objects.get(key);
      if (!entry) {
        return new Response("missing", { status: 404 });
      }
      return new Response(entry.body, {
        status: 200,
        headers: { "content-length": String(entry.body.length) }
      });
    }
    return new Response("unsupported", { status: 405 });
  }
  return { objects, requests, fetch: fakeFetch };
}

test("phase130: encrypted offsite backup upload/retention, remote restore drill, tamper fail-closed and >26h stale alert", async () => {
  const tempDir = makeTempDir("offsite");
  const envBefore = snapshotEnv();
  const piiKey = "phase130-offsite-pii-encryption-key-32b";
  const backupRoot = path.join(tempDir, "backups");
  const jsonPrimaryPath = path.join(tempDir, "db.json");
  const backupIdTime = "2026-12-28T12:00:00.000Z";
  const offsiteEnv = {
    PII_ENCRYPTION_KEY: piiKey,
    BACKUP_OFFSITE_PROVIDER: "r2",
    BACKUP_OFFSITE_BUCKET: "electromart-dr-test",
    BACKUP_OFFSITE_ENDPOINT: "https://phase130-test.r2.cloudflarestorage.com",
    BACKUP_OFFSITE_ACCESS_KEY_ID: "phase130-test-access-key",
    BACKUP_OFFSITE_SECRET_ACCESS_KEY: "phase130-test-secret-key",
    BACKUP_OFFSITE_PREFIX: "prod/electromart",
    BACKUP_OFFSITE_RETENTION_DAYS: "30"
  };
  try {
    process.env.PII_ENCRYPTION_KEY = piiKey;
    const sourceSnapshot = {
      users: [{ id: "u1", name: "Offsite Customer", email: "offsite@example.test", role: "customer" }],
      products: [{ id: "p1", name: "Offsite Laptop", category: "laptop" }],
      orders: [{ id: "o1", userId: "u1", status: "processing", paymentStatus: "paid" }]
    };
    fs.writeFileSync(jsonPrimaryPath, `${JSON.stringify(sourceSnapshot, null, 2)}\n`, "utf8");
    const fake = createFakeS3Fetch();
    fake.objects.set("prod/electromart/stale-old-backup.json", {
      body: Buffer.from("old", "utf8"),
      headers: {},
      lastModified: "2026-01-01T00:00:00.000Z"
    });

    const backup = await createVerifiedBackup({
      provider: "json",
      now: backupIdTime,
      sourcePaths: { jsonPrimaryPath },
      configOverrides: { rootDir: backupRoot, includeJsonBackup: false, maxBackups: 5, maxAgeDays: 30 },
      env: offsiteEnv,
      offsiteFetch: fake.fetch
    });

    assert.equal(backup.ok, true);
    assert.ok(backup.offsite && backup.offsite.enabled === true);
    assert.equal(backup.offsite.provider, "r2");
    assert.equal(backup.offsite.bucket, "electromart-dr-test");
    assert.match(backup.offsite.manifestKey, /^prod\/electromart\/.*manifest\.json$/);
    assert.equal(backup.offsite.files.length, backup.files.length);
    assert.ok(backup.offsite.files.every((item) => /^[a-f0-9]{64}$/i.test(item.checksum)));
    assert.ok(backup.verification.ok);
    assert.ok(fake.requests.some((request) => request.method === "PUT" && request.headers["x-amz-server-side-encryption"] === "AES256"));
    assert.ok(fake.requests.some((request) => request.method === "HEAD"));
    assert.ok(fake.objects.has(backup.offsite.manifestKey));

    const localManifest = JSON.parse(fs.readFileSync(backup.manifestPath, "utf8"));
    assert.equal(localManifest.entries[0].offsite.provider, "r2");
    assert.equal(localManifest.entries[0].files.every((item) => typeof item.offsiteKey === "string"), true);

    const uploadedArtifact = fake.objects.get(localManifest.entries[0].files[0].offsiteKey);
    assert.ok(uploadedArtifact);
    assert.equal(uploadedArtifact.body.toString("utf8").includes("offsite@example.test"), false, "offsite artifact must remain encrypted");
    assert.match(uploadedArtifact.body.toString("utf8"), /v1:/);

    const remoteManifest = JSON.parse(fake.objects.get(backup.offsite.manifestKey).body.toString("utf8"));
    assert.equal(remoteManifest.entries[0].id, backup.backupId);
    assert.equal(remoteManifest.entries[0].files[0].checksum, localManifest.entries[0].files[0].checksum);
    assert.equal(remoteManifest.offsiteRetention.retentionDays, 30);
    assert.equal(fake.objects.has("prod/electromart/stale-old-backup.json"), false, "retention must prune objects older than retention window");
    assert.equal(backup.offsite.retention.deletedKeys.includes("prod/electromart/stale-old-backup.json"), true);

    // Simulate total local loss: remove local runs + local manifest, restore only from offsite.
    fs.rmSync(path.join(backupRoot, "runs"), { recursive: true, force: true });
    fs.rmSync(backup.manifestPath, { force: true });

    const drill = await runRestoreDrill({
      backupId: backup.backupId,
      now: "2026-12-28T12:30:00.000Z",
      configOverrides: { rootDir: backupRoot },
      env: offsiteEnv,
      offsiteFetch: fake.fetch,
      restoreFromOffsite: true
    });
    assert.equal(drill.ok, true, drill.error);
    assert.equal(drill.source, "offsite");
    assert.equal(drill.smoke.passed, true);
    assert.ok(drill.restore.restoredFiles.length >= 1);
    const restoredPrimary = drill.restore.restoredFiles.find((item) => item.kind === "json-primary");
    assert.ok(restoredPrimary);
    assert.ok(fs.existsSync(restoredPrimary.restoredPath));
    const restoredPayload = JSON.parse(fs.readFileSync(restoredPrimary.restoredPath, "utf8"));
    assert.equal(restoredPayload.users[0].email, "offsite@example.test");

    // Tampering with a remote artifact must fail the remote restore closed.
    const artifactKey = localManifest.entries[0].files[0].offsiteKey;
    const original = fake.objects.get(artifactKey);
    fake.objects.set(artifactKey, { ...original, body: Buffer.from('{"tampered":true}', "utf8") });
    const tamperedDrill = await runRestoreDrill({
      backupId: backup.backupId,
      now: "2026-12-28T12:40:00.000Z",
      configOverrides: { rootDir: backupRoot },
      env: offsiteEnv,
      offsiteFetch: fake.fetch,
      restoreFromOffsite: true
    });
    assert.equal(tamperedDrill.ok, false);
    assert.match(String(tamperedDrill.error || ""), /checksum|verification/i);

    // Remote upload HEAD mismatch fails closed with BACKUP_VERIFICATION_FAILED.
    const secondRoot = path.join(tempDir, "backups-bad-upload");
    const badFetch = async (url, options = {}) => {
      const method = String(options.method || "GET").toUpperCase();
      if (method === "HEAD") {
        return new Response(null, {
          status: 200,
          headers: { "content-length": "999999", "x-amz-meta-sha256": "deadbeef" }
        });
      }
      return fake.fetch(url, options);
    };
    await assert.rejects(
      async () => createVerifiedBackup({
        provider: "json",
        now: "2026-12-28T12:50:00.000Z",
        sourcePaths: { jsonPrimaryPath },
        configOverrides: { rootDir: secondRoot, includeJsonBackup: false },
        env: offsiteEnv,
        offsiteFetch: badFetch
      }),
      (error) => error && error.code === "BACKUP_VERIFICATION_FAILED"
    );

    const staleConfig = resolveAlertPolicyConfig({ ALERT_BACKUP_MAX_AGE_HOURS: "26" });
    assert.equal(staleConfig.backupMaxAgeHours, 26);
    const staleReport = evaluateAlertRules({
      healthSnapshot: { ok: true, service: "electromart-backend", status: "ok" },
      metricsSnapshot: { requests: { lastFiveMinutes: 0 } },
      backupManifest: {
        entries: [{ id: "backup-old", createdAt: "2026-12-27T09:00:00.000Z" }]
      },
      config: staleConfig,
      now: "2026-12-28T12:00:00.000Z"
    });
    const staleAlert = staleReport.alerts.find((item) => item.id === "backup-stale");
    assert.ok(staleAlert, "backup older than 26h must raise backup-stale");
    assert.equal(staleAlert.threshold.value, 26);
    assert.ok(Number(staleAlert.threshold.actual) > 26);
    assert.match(staleAlert.runbookUrl, /backup/i);

    const freshReport = evaluateAlertRules({
      healthSnapshot: { ok: true, service: "electromart-backend", status: "ok" },
      metricsSnapshot: { requests: { lastFiveMinutes: 0 } },
      backupManifest: {
        entries: [{ id: "backup-fresh", createdAt: "2026-12-27T11:30:00.000Z" }]
      },
      config: staleConfig,
      now: "2026-12-28T12:00:00.000Z"
    });
    assert.equal(freshReport.alerts.some((item) => item.id === "backup-stale"), false);
  } finally {
    restoreEnv(envBefore);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test("phase130: roadmap, manifest and operational docs record Phase 130 persistent datastore DR", () => {
  const manifest = JSON.parse(readRoot("scripts/ci/active-regression-suite.json"));
  assert.equal(manifest.phaseContracts.phase130, "backend/tests/phase130-persistent-datastore-dr.test.js");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, manifest.phaseContracts.phase130)));
  assert.match(readRoot("ROADMAP.md"), /- \[x\] \*\*Phase 130:\*\*/);
  const guide = readRoot("DEPLOYMENT_GUIDE.md");
  assert.ok(guide.includes("Phase 130"));
  assert.ok(guide.includes("render.production.yaml"));
  assert.ok(guide.includes("77 backend test files"));
  const goLive = readRoot("GO_LIVE_CHECKLIST.md");
  assert.ok(goLive.includes("Phase 130"));
  assert.ok(goLive.includes("render.production.yaml"));
  assert.ok(goLive.includes("26"));
  const status = readRoot("PROJECT_STATUS.md");
  assert.ok(status.includes("Phase 130"));
  assert.ok(status.includes("77 backend test files"));
});
