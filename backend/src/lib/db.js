const fs = require("fs");
const path = require("path");
const { normalizeNotificationPreferences } = require("./notificationPreferences");
const {
  normalizeAuthActivityList,
  normalizeSecurityPreferences,
  normalizeSessionVersion
} = require("./authSecurity");
const { normalizePhoneVerificationState } = require("./phoneVerification");
const { normalizePhoneVerificationAutomationSettings } = require("./phoneVerificationAutomationSettings");
const { normalizePaymentRecord } = require("./paymentLifecycle");
const { prunePaymentWebhookEvents } = require("./paymentWebhookState");
const {
  normalizePhoneVerificationAutomationRunEntry,
  normalizePhoneVerificationReminderRecord
} = require("./phoneVerificationAutomation");
const {
  createSeededDemoUsers,
  normalizeSeededDemoMetadata
} = require("./demoUsers");
const {
  applyAdminProvisioningPolicy,
  assertAdminProvisioningGuardrails
} = require("./adminProvisioningGuardrails");
const { ensureAdminAuditTrailCollection } = require("./adminAuditTrail");
const { ensureAfterSalesCollections } = require("./afterSalesCases");
const {
  bootstrapSqliteFromJsonFile,
  getDbProvider,
  getSqliteDbPath,
  isSqliteProviderEnabled,
  readSqliteSnapshot,
  writeSqliteSnapshot
} = require("./sqliteStore");
const { isProductionRuntime } = require("./runtimeMode");
const { decryptPiiFields, encryptPiiFields } = require("../middleware/piiEncryption");
const { normalizeCatalogProductCategories } = require("./catalogCategoryNormalization");

const dbPath = path.join(__dirname, "..", "data", "db.json");
const dbBackupPath = `${dbPath}.bak`;
let tempFileCounter = 0;

function resolveJsonDbPaths(env = process.env) {
  const override = String(env && (env.EM_DB_JSON_PATH || env.DB_JSON_PATH) || "").trim();
  const primaryPath = override ? path.resolve(override) : dbPath;
  return {
    primaryPath,
    backupPath: `${primaryPath}.bak`
  };
}

function nextTempPath(targetPath) {
  tempFileCounter += 1;
  return `${targetPath}.${process.pid}.${Date.now()}.${tempFileCounter}.tmp`;
}

let writeLockTail = Promise.resolve();
let activeWriteLockCount = 0;

const sampleProducts = [
  {
    id: "1",
    name: "AstraBook Pro 14",
    brand: "AstraTech",
    category: "laptop",
    segment: "b2c",
    price: 999,
    rating: 4.6,
    stock: 24,
    image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80"
  },
  {
    id: "2",
    name: "Nimbus Phone X",
    brand: "Nimbus",
    category: "mobile",
    segment: "b2c",
    price: 749,
    rating: 4.5,
    stock: 40,
    image: "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=80"
  },
  {
    id: "3",
    name: "Pulse ANC Headphones",
    brand: "PulseWave",
    category: "audio",
    segment: "b2c",
    price: 179,
    rating: 4.4,
    stock: 65,
    image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80"
  },
  {
    id: "7",
    name: "Vector Gaming Laptop",
    brand: "Vector",
    category: "laptop",
    segment: "b2c",
    price: 1299,
    rating: 4.8,
    stock: 10,
    image: "https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=900&q=80"
  },
  {
    id: "9",
    name: "Office Laptop Bundle (10 Units)",
    brand: "AstraTech",
    category: "laptop",
    segment: "b2b",
    price: 8690,
    rating: 4.7,
    stock: 8,
    moq: 10,
    image: "https://images.unsplash.com/photo-1517336714739-489689fd1ca8?auto=format&fit=crop&w=900&q=80"
  },
  {
    id: "10",
    name: "Retail Smartphone Pack (25 Units)",
    brand: "Nimbus",
    category: "mobile",
    segment: "b2b",
    price: 15499,
    rating: 4.5,
    stock: 6,
    moq: 25,
    image: "https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=900&q=80"
  }
];

function normalizeReadSnapshot(db) {
  if (db && typeof db === "object" && Array.isArray(db.products)) {
    // Phase 103: non-destructive read-time category normalization. The
    // protected db.json snapshots are never rewritten by this rule.
    db.products = normalizeCatalogProductCategories(db.products);
  }
  return db;
}

function readDb() {
  const jsonPaths = resolveJsonDbPaths();
  if (isSqliteProviderEnabled()) {
    bootstrapSqliteFromJsonFile(jsonPaths.primaryPath);
    return normalizeReadSnapshot(decryptPiiFields(readSqliteSnapshot()));
  }

  const primary = readDbFile(jsonPaths.primaryPath);
  let primaryError = primary.ok ? null : primary.error;
  if (primary.ok) {
    try {
      return normalizeReadSnapshot(decryptPiiFields(primary.data));
    } catch (error) {
      primaryError = error;
    }
  }

  const backup = readDbFile(jsonPaths.backupPath);
  if (backup.ok) {
    try {
      return normalizeReadSnapshot(decryptPiiFields(backup.data));
    } catch (_backupError) {
      // fall through to the primary snapshot error
    }
  }

  throw primaryError || new Error("Unable to read database snapshot.");
}

function writeDb(db) {
  const encryptedDb = encryptPiiFields(db);
  if (isSqliteProviderEnabled()) {
    writeSqliteSnapshot(encryptedDb);
    return;
  }
  persistSerializedDb(JSON.stringify(encryptedDb, null, 2));
}

function readDbFile(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const cleanRaw = raw ? raw.replace(/^\uFEFF/, "") : "{}";
    return {
      ok: true,
      data: JSON.parse(cleanRaw)
    };
  } catch (error) {
    return {
      ok: false,
      error
    };
  }
}

function writeFileWithFsync(filePath, contents) {
  const fd = fs.openSync(filePath, "w");
  try {
    fs.writeFileSync(fd, contents, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function writeAtomicFileSafely(targetPath, contents) {
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const tempPath = nextTempPath(targetPath);
  try {
    writeFileWithFsync(tempPath, contents);
    fs.renameSync(tempPath, targetPath);
  } finally {
    if (fs.existsSync(tempPath)) {
      fs.rmSync(tempPath, { force: true });
    }
  }
}

function persistSerializedDb(serializedDb) {
  const { primaryPath, backupPath } = resolveJsonDbPaths();
  const primaryTempPath = nextTempPath(primaryPath);
  let backupTempPath = "";
  let wroteBackup = false;
  try {
    fs.mkdirSync(path.dirname(primaryPath), { recursive: true });
    writeFileWithFsync(primaryTempPath, serializedDb);
    if (fs.existsSync(primaryPath)) {
      const previousSnapshot = fs.readFileSync(primaryPath, "utf8");
      backupTempPath = nextTempPath(backupPath);
      writeFileWithFsync(backupTempPath, serializeEncryptedBackup(previousSnapshot));
      fs.renameSync(backupTempPath, backupPath);
      wroteBackup = true;
    }
    fs.renameSync(primaryTempPath, primaryPath);
  } finally {
    if (fs.existsSync(primaryTempPath)) {
      fs.rmSync(primaryTempPath, { force: true });
    }
    if (backupTempPath && !wroteBackup && fs.existsSync(backupTempPath)) {
      fs.rmSync(backupTempPath, { force: true });
    }
  }
}

function serializeEncryptedBackup(snapshotContents) {
  const cleanSnapshot = String(snapshotContents || "{}").replace(/^\uFEFF/, "");
  try {
    const snapshot = JSON.parse(cleanSnapshot);
    if (!snapshot || typeof snapshot !== "object") {
      return JSON.stringify({}, null, 2);
    }
    return JSON.stringify(encryptPiiFields(snapshot), null, 2);
  } catch (error) {
    return JSON.stringify({}, null, 2);
  }
}

async function acquireWriteLock() {
  let releaseLock = null;
  const currentLock = new Promise((resolve) => {
    releaseLock = resolve;
  });
  const previousLock = writeLockTail;
  writeLockTail = previousLock.then(() => currentLock, () => currentLock);
  await previousLock;

  activeWriteLockCount += 1;
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    activeWriteLockCount = Math.max(0, activeWriteLockCount - 1);
    releaseLock();
  };
}

function createWriteLockDrainTimeout(timeoutMs) {
  const error = new Error(`Write lock drain timed out after ${timeoutMs}ms.`);
  error.code = "WRITE_LOCK_DRAIN_TIMEOUT";
  return error;
}

async function drainWriteLocks({ timeoutMs = 10000 } = {}) {
  const numericTimeout = Number(timeoutMs);
  const limitMs = Number.isFinite(numericTimeout) && numericTimeout > 0 ? numericTimeout : 10000;
  const deadline = Date.now() + limitMs;

  while (true) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw createWriteLockDrainTimeout(limitMs);
    }
    const tailSnapshot = writeLockTail;
    let timeoutHandle = null;
    try {
      await Promise.race([
        tailSnapshot,
        new Promise((_, reject) => {
          timeoutHandle = setTimeout(() => reject(createWriteLockDrainTimeout(limitMs)), remainingMs);
          if (typeof timeoutHandle.unref === "function") {
            timeoutHandle.unref();
          }
        })
      ]);
    } finally {
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
      }
    }
    if (writeLockTail === tailSnapshot && activeWriteLockCount === 0) {
      return { drained: true, pending: 0 };
    }
  }
}

async function withWriteLock(task) {
  let releaseLock = null;
  try {
    releaseLock = await acquireWriteLock();
    return await task();
  } finally {
    if (releaseLock) {
      releaseLock();
    }
  }
}

function shouldSeedDemoUsers() {
  if (isProductionRuntime(process.env)) {
    return false;
  }
  const raw = String(process.env.ALLOW_SEEDED_DEMO_USERS || "").trim().toLowerCase();
  return raw === "true";
}

function ensureSeedData() {
  const jsonPaths = resolveJsonDbPaths();
  const noJsonSnapshotYet = !isSqliteProviderEnabled()
    && !fs.existsSync(jsonPaths.primaryPath)
    && !fs.existsSync(jsonPaths.backupPath);
  const db = noJsonSnapshotYet ? {} : readDb();
  const beforeSnapshot = JSON.stringify(db);

  if (!db.users || db.users.length === 0) {
    db.users = shouldSeedDemoUsers() ? createSeededDemoUsers() : [];
  }

  db.users = db.users.map((user) => ({
    ...normalizeSeededDemoMetadata(user),
    notificationPreferences: normalizeNotificationPreferences(user.notificationPreferences),
    phoneVerification: normalizePhoneVerificationState(user.phoneVerification),
    securityPreferences: normalizeSecurityPreferences(user.securityPreferences),
    sessionVersion: normalizeSessionVersion(user.sessionVersion),
    authActivity: normalizeAuthActivityList(user.authActivity)
  }));

  if (!db.products || db.products.length === 0) {
    db.products = sampleProducts;
  }

  if (!db.orders) {
    db.orders = [];
  }

  if (!Array.isArray(db.corporateRegistries)) {
    db.corporateRegistries = [];
  }

  if (!Array.isArray(db.corporateInvoices)) {
    db.corporateInvoices = [];
  }

  if (!Array.isArray(db.exchangeQuotes)) {
    db.exchangeQuotes = [];
  }

  // Phase 133A: DPDP/GDPR privacy consent ledger, grievance queue and audit log.
  if (!Array.isArray(db.privacyConsents)) {
    db.privacyConsents = [];
  }
  if (!Array.isArray(db.privacyGrievances)) {
    db.privacyGrievances = [];
  }
  if (!Array.isArray(db.privacyAuditLog)) {
    db.privacyAuditLog = [];
  }

  // Phase 85: append-only loyalty points ledger (never rewritten in place).
  if (!Array.isArray(db.loyaltyLedger)) {
    db.loyaltyLedger = [];
  }

  // Phase 99: append-only ElectroMart Coins ledger (separate from loyalty).
  if (!Array.isArray(db.coinsLedger)) {
    db.coinsLedger = [];
  }

  ensureAfterSalesCollections(db);

  if (!db.payments) {
    db.payments = [];
  } else {
    db.payments = db.payments.map((payment) => normalizePaymentRecord(payment));
  }

  if (!db.backInStockRequests) {
    db.backInStockRequests = [];
  }

  if (!db.backInStockNotifications) {
    db.backInStockNotifications = [];
  }

  if (!Array.isArray(db.orderNotifications)) {
    db.orderNotifications = [];
  }

  ensureAdminAuditTrailCollection(db);
  // (Removed misplaced filter/slice lines above)
  if (!Array.isArray(db.paymentWebhookEvents)) {
    db.paymentWebhookEvents = [];
  } else {
    // Phase 125: prune old terminal webhook history while retaining retryable
    // failed/pending records for restart-safe deduplication.
    db.paymentWebhookEvents = prunePaymentWebhookEvents(db.paymentWebhookEvents);
  }

  if (!Array.isArray(db.paymentIdempotencyIntents)) {
    db.paymentIdempotencyIntents = [];
  }

  if (!Array.isArray(db.paymentOutbox)) {
    db.paymentOutbox = [];
  }

  if (!Array.isArray(db.phoneVerificationReminders)) {
    db.phoneVerificationReminders = [];
  } else {
    db.phoneVerificationReminders = db.phoneVerificationReminders.map((item) => normalizePhoneVerificationReminderRecord(item));
  }

  if (!db.automationJobs || typeof db.automationJobs !== "object") {
    db.automationJobs = {};
  }

  if (!db.automationSettings || typeof db.automationSettings !== "object") {
    db.automationSettings = {};
  }

  if (!db.automationRunHistory || typeof db.automationRunHistory !== "object") {
    db.automationRunHistory = {};
  }

  db.automationRunHistory.phoneVerificationReminder = Array.isArray(db.automationRunHistory.phoneVerificationReminder)
    ? db.automationRunHistory.phoneVerificationReminder
      .map((item) => normalizePhoneVerificationAutomationRunEntry(item))
      .slice(0, 120)
    : [];

  db.automationSettings.phoneVerificationReminder = normalizePhoneVerificationAutomationSettings(
    db.automationSettings.phoneVerificationReminder
  );

  if (!db.automationJobs.phoneVerificationReminder || typeof db.automationJobs.phoneVerificationReminder !== "object") {
    db.automationJobs.phoneVerificationReminder = {
      lastRunAt: null,
      lastFinishedAt: null,
      lastStatus: "idle",
      lastMessage: "Automation has not run yet.",
      lastTriggeredBy: "",
      lastSummary: {
        deliveredCount: 0,
        queuedCount: 0,
        failedCount: 0,
        skippedCount: 0,
        affectedUsers: 0
      }
    };
  }

  if (!db.inventorySettings || typeof db.inventorySettings !== "object") {
    db.inventorySettings = {
      defaultLowStockThreshold: 5,
      restockTarget: 10,
      categoryThresholds: {}
    };
  }

  applyAdminProvisioningPolicy(db, process.env);
  if (JSON.stringify(db) !== beforeSnapshot) {
    writeDb(db);
  }
  assertAdminProvisioningGuardrails(db, process.env);
}

module.exports = {
  acquireWriteLock,
  dbPath,
  dbBackupPath,
  drainWriteLocks,
  getDbProvider,
  getSqliteDbPath,
  isSqliteProviderEnabled,
  readDb,
  resolveJsonDbPaths,
  serializeEncryptedBackup,
  shouldSeedDemoUsers,
  withWriteLock,
  writeDb,
  ensureSeedData
};
