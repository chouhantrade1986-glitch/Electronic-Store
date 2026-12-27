const fs = require("fs");
const path = require("path");
const {
  dbPath,
  getSqliteDbPath
} = require("../lib/db");
const {
  checkpointSqliteDb,
  checkSqliteIntegrity,
  closeSqliteDb,
  getSqliteDurabilityHealth,
  importJsonSnapshotToSqlite,
  readSqliteSnapshot,
  summarizeNormalizationCoverage,
  validateSqliteTargetPath
} = require("../lib/sqliteStore");

const MIGRATION_COLLECTION_KEYS = Object.freeze([
  "products",
  "users",
  "orders",
  "payments",
  "afterSalesCases",
  "corporateInvoices",
  "corporateRegistries",
  "adminAuditTrail",
  "orderNotifications",
  "paymentWebhookEvents",
  "authOtpChallenges",
  "backInStockRequests",
  "backInStockNotifications",
  "phoneVerificationReminders"
]);

function createMigrationError(code, message, details) {
  const error = new Error(message);
  error.code = code;
  if (details !== undefined) {
    error.details = details;
  }
  return error;
}

function parseArgs(argv = []) {
  return {
    apply: argv.includes("--apply"),
    strictNormalization: argv.includes("--strict-normalization")
  };
}

function readJsonSnapshot(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    throw createMigrationError("SQLITE_MIGRATION_SOURCE_UNREADABLE", "Source JSON database could not be read.");
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw createMigrationError("SQLITE_MIGRATION_SOURCE_INVALID_JSON", "Source JSON database is not valid JSON.");
  }
}

function buildSummary(snapshot) {
  const safe = snapshot && typeof snapshot === "object" ? snapshot : {};
  return {
    products: Array.isArray(safe.products) ? safe.products.length : 0,
    users: Array.isArray(safe.users) ? safe.users.length : 0,
    orders: Array.isArray(safe.orders) ? safe.orders.length : 0,
    payments: Array.isArray(safe.payments) ? safe.payments.length : 0,
    afterSalesCases: Array.isArray(safe.afterSalesCases) ? safe.afterSalesCases.length : 0,
    corporateInvoices: Array.isArray(safe.corporateInvoices) ? safe.corporateInvoices.length : 0,
    corporateRegistries: Array.isArray(safe.corporateRegistries) ? safe.corporateRegistries.length : 0,
    adminAuditTrail: Array.isArray(safe.adminAuditTrail) ? safe.adminAuditTrail.length : 0,
    orderNotifications: Array.isArray(safe.orderNotifications) ? safe.orderNotifications.length : 0,
    paymentWebhookEvents: Array.isArray(safe.paymentWebhookEvents) ? safe.paymentWebhookEvents.length : 0,
    authOtpChallenges: Array.isArray(safe.authOtpChallenges) ? safe.authOtpChallenges.length : 0,
    backInStockRequests: Array.isArray(safe.backInStockRequests) ? safe.backInStockRequests.length : 0,
    backInStockNotifications: Array.isArray(safe.backInStockNotifications) ? safe.backInStockNotifications.length : 0,
    phoneVerificationReminders: Array.isArray(safe.phoneVerificationReminders) ? safe.phoneVerificationReminders.length : 0,
    inventorySettings: safe.inventorySettings && typeof safe.inventorySettings === "object" ? 1 : 0,
    automationJobs: safe.automationJobs && typeof safe.automationJobs === "object" ? 1 : 0,
    automationSettings: safe.automationSettings && typeof safe.automationSettings === "object" ? 1 : 0,
    automationRunHistory: safe.automationRunHistory && typeof safe.automationRunHistory === "object" ? 1 : 0
  };
}

function verifyMigratedCollections(sourceSnapshot, migratedSnapshot) {
  const source = sourceSnapshot && typeof sourceSnapshot === "object" ? sourceSnapshot : {};
  const migrated = migratedSnapshot && typeof migratedSnapshot === "object" ? migratedSnapshot : {};
  const mismatches = [];
  for (const key of MIGRATION_COLLECTION_KEYS) {
    const sourceCount = Array.isArray(source[key]) ? source[key].length : 0;
    const migratedCount = Array.isArray(migrated[key]) ? migrated[key].length : 0;
    if (sourceCount !== migratedCount) {
      mismatches.push({ key, expected: sourceCount, actual: migratedCount });
    }
  }
  return {
    ok: mismatches.length === 0,
    mismatches
  };
}

function runMigration(options = {}) {
  const args = {
    apply: options.apply !== undefined ? Boolean(options.apply) : parseArgs(options.argv || process.argv.slice(2)).apply,
    strictNormalization: options.strictNormalization !== undefined
      ? Boolean(options.strictNormalization)
      : parseArgs(options.argv || process.argv.slice(2)).strictNormalization
  };
  const env = options.env && typeof options.env === "object" ? options.env : process.env;
  const sourcePath = path.resolve(options.sourcePath || dbPath);
  const rawTarget = options.targetPath || getSqliteDbPath(env);
  const sqlitePath = validateSqliteTargetPath(rawTarget);

  if (path.resolve(sourcePath).toLowerCase() === sqlitePath.toLowerCase()) {
    throw createMigrationError(
      "SQLITE_MIGRATION_TARGET_CONFLICT",
      "Source JSON database and SQLite target must be different files."
    );
  }

  if (!fs.existsSync(sourcePath)) {
    throw createMigrationError(
      "SQLITE_MIGRATION_SOURCE_MISSING",
      `Source JSON database not found at ${sourcePath}`
    );
  }

  const snapshot = readJsonSnapshot(sourcePath);
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    throw createMigrationError("SQLITE_MIGRATION_SOURCE_INVALID", "Source JSON database must contain a JSON object.");
  }
  const summary = buildSummary(snapshot);
  const normalizationCoverage = summarizeNormalizationCoverage(snapshot);

  if (args.strictNormalization && !normalizationCoverage.fullyNormalized) {
    throw createMigrationError(
      "SQLITE_NORMALIZATION_INCOMPLETE",
      `Snapshot is not fully normalized for SQLite migration. ${JSON.stringify({
        unmanagedTopLevelKeys: normalizationCoverage.unmanagedTopLevelKeys,
        unmanagedNestedKeysByParent: normalizationCoverage.unmanagedNestedKeysByParent
      })}`
    );
  }

  const report = {
    applyRequired: !args.apply,
    migrated: false,
    strictNormalization: args.strictNormalization,
    sourcePath,
    targetPath: sqlitePath,
    summary,
    normalizationCoverage
  };

  if (!args.apply) {
    return report;
  }

  const previousSqlitePath = process.env.SQLITE_DB_PATH;
  const previousNormalizationMode = process.env.SQLITE_NORMALIZATION_MODE;
  const targetChanged = String(previousSqlitePath || "") !== sqlitePath;
  try {
    closeSqliteDb();
    if (targetChanged) {
      process.env.SQLITE_DB_PATH = sqlitePath;
    }
    if (args.strictNormalization) {
      process.env.SQLITE_NORMALIZATION_MODE = "strict";
    }
    importJsonSnapshotToSqlite(snapshot, {
      normalizationMode: args.strictNormalization ? "strict" : undefined,
      env
    });
    const checkpoint = checkpointSqliteDb(null, { mode: "TRUNCATE" });
    const integrity = checkSqliteIntegrity();
    const migratedSnapshot = readSqliteSnapshot();
    const verification = verifyMigratedCollections(snapshot, migratedSnapshot);
    if (!integrity.ok || !verification.ok) {
      throw createMigrationError(
        "SQLITE_MIGRATION_VERIFY_FAILED",
        "Migrated SQLite snapshot failed integrity or collection verification.",
        { integrity, verification }
      );
    }
    const reportResult = {
      ...report,
      applyRequired: false,
      migrated: true,
      verification,
      durability: {
        checkpoint,
        integrity,
        health: null
      }
    };
    closeSqliteDb();
    reportResult.durability.health = getSqliteDurabilityHealth({
      path: sqlitePath,
      env: { ...env, SQLITE_DB_PATH: sqlitePath }
    });
    return reportResult;
  } finally {
    closeSqliteDb();
    if (previousSqlitePath === undefined) {
      delete process.env.SQLITE_DB_PATH;
    } else {
      process.env.SQLITE_DB_PATH = previousSqlitePath;
    }
    if (previousNormalizationMode === undefined) {
      delete process.env.SQLITE_NORMALIZATION_MODE;
    } else {
      process.env.SQLITE_NORMALIZATION_MODE = previousNormalizationMode;
    }
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const report = runMigration(args);
  if (!report.migrated) {
    // eslint-disable-next-line no-console
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(report, null, 2));
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    const code = error && error.code ? String(error.code) : "";
    // eslint-disable-next-line no-console
    console.error(code ? `SQLite migration failed (${code}).` : "Unable to migrate JSON data to SQLite.");
    process.exit(1);
  }
}

module.exports = {
  MIGRATION_COLLECTION_KEYS,
  buildSummary,
  main,
  parseArgs,
  readJsonSnapshot,
  runMigration,
  verifyMigratedCollections
};
