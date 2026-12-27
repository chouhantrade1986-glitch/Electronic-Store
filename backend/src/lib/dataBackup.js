const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");
const {
  dbBackupPath,
  dbPath,
  getDbProvider,
  getSqliteDbPath,
  readDb
} = require("./db");
const { encryptPiiFields } = require("../middleware/piiEncryption");
const { getManagedTableDefinitions } = require("./sqliteStore");
const {
  buildFieldEncryptionMetadata,
  buildFileEncryptionMetadata,
  buildNoEncryptionMetadata,
  encryptBackupBuffer,
  isBackupEncryptionConfigured
} = require("./backupCrypto");

const DAY_MS = 24 * 60 * 60 * 1000;
const SQLITE_HEADER = "SQLite format 3\u0000";
let manifestWriteCounter = 0;

function asBoolean(value, fallback) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "off"].includes(normalized)) {
    return false;
  }
  return fallback;
}

function toPositiveInteger(value, fallback, min = 1) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(min, Math.floor(parsed));
}

function toPositiveNumber(value, fallback, min = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(min, parsed);
}

function formatBackupId(dateValue = new Date()) {
  const date = dateValue instanceof Date ? dateValue : new Date(dateValue);
  const iso = date.toISOString();
  return iso
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

function resolveSourceVersion(env = process.env) {
  let backendVersion = "unknown";
  try {
    const packagePath = path.join(__dirname, "..", "..", "package.json");
    const packageJson = JSON.parse(fs.readFileSync(packagePath, "utf8"));
    backendVersion = String(packageJson.version || "unknown");
  } catch (error) {
    backendVersion = "unknown";
  }

  return {
    backendVersion,
    commitSha: String(env.GITHUB_SHA || env.SOURCE_COMMIT_SHA || "").trim(),
    nodeVersion: process.version
  };
}

function resolveBackupConfig(env = process.env, overrides = {}) {
  const rootDir = path.resolve(
    String(
      overrides.rootDir
      || env.BACKUP_ROOT_DIR
      || path.join(__dirname, "..", "..", "backups")
    ).trim()
  );
  const maxBackups = toPositiveInteger(
    overrides.maxBackups !== undefined ? overrides.maxBackups : env.BACKUP_RETENTION_MAX_BACKUPS,
    14,
    1
  );
  const maxAgeDaysRaw = toPositiveNumber(
    overrides.maxAgeDays !== undefined ? overrides.maxAgeDays : env.BACKUP_RETENTION_MAX_AGE_DAYS,
    14,
    0
  );
  const maxAgeDays = maxAgeDaysRaw > 0 ? maxAgeDaysRaw : Number.POSITIVE_INFINITY;
  const includeJsonBackup = asBoolean(
    overrides.includeJsonBackup !== undefined ? overrides.includeJsonBackup : env.BACKUP_INCLUDE_JSON_BAK,
    true
  );
  const includeCompatibilitySnapshot = asBoolean(
    overrides.includeCompatibilitySnapshot !== undefined
      ? overrides.includeCompatibilitySnapshot
      : env.BACKUP_INCLUDE_COMPATIBILITY_SNAPSHOT,
    true
  );
  const checksumAlgorithm = String(overrides.checksumAlgorithm || "sha256").trim().toLowerCase() || "sha256";
  const manifestFileName = String(overrides.manifestFileName || "backup-manifest.json").trim() || "backup-manifest.json";

  return {
    rootDir,
    runsDir: path.join(rootDir, "runs"),
    manifestPath: path.join(rootDir, manifestFileName),
    manifestFileName,
    maxBackups,
    maxAgeDays,
    includeJsonBackup,
    includeCompatibilitySnapshot,
    checksumAlgorithm
  };
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function hashBuffer(buffer, algorithm = "sha256") {
  return crypto.createHash(algorithm).update(buffer).digest("hex");
}

function hashFile(filePath, algorithm = "sha256") {
  const contents = fs.readFileSync(filePath);
  return hashBuffer(contents, algorithm);
}

function writeAtomicFile(filePath, contents) {
  ensureDir(path.dirname(filePath));
  manifestWriteCounter += 1;
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${manifestWriteCounter}.tmp`;
  const payload = Buffer.isBuffer(contents) ? contents : Buffer.from(String(contents), "utf8");
  try {
    const fd = fs.openSync(tempPath, "w");
    try {
      fs.writeFileSync(fd, payload);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tempPath, filePath);
  } finally {
    if (fs.existsSync(tempPath)) {
      fs.rmSync(tempPath, { force: true });
    }
  }
}

function safeReadManifest(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { version: 1, entries: [] };
    }
    const entries = Array.isArray(parsed.entries) ? parsed.entries : [];
    return {
      version: 1,
      entries
    };
  } catch (error) {
    return { version: 1, entries: [] };
  }
}

function writeManifest(filePath, payload) {
  writeAtomicFile(filePath, `${JSON.stringify(payload, null, 2)}\n`);
}

function isPathInside(parentPath, targetPath) {
  const parent = path.resolve(parentPath);
  const target = path.resolve(targetPath);
  if (target === parent) {
    return true;
  }
  return target.startsWith(`${parent}${path.sep}`);
}

function normalizeRunDirectoryName(backupId, provider) {
  const safeProvider = String(provider || "unknown")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-") || "unknown";
  return `${backupId}-${safeProvider}`;
}

function computeSnapshotParity(snapshot) {
  const collections = {};
  if (snapshot && typeof snapshot === "object" && !Array.isArray(snapshot)) {
    Object.keys(snapshot).forEach((key) => {
      const value = snapshot[key];
      if (Array.isArray(value)) {
        collections[key] = value.length;
      }
    });
  }
  const values = Object.values(collections);
  return {
    collections,
    totalCollections: Object.keys(collections).length,
    totalRows: values.reduce((sum, count) => sum + Number(count || 0), 0)
  };
}

function resolveCollectionKeyForTable(tableName, definitions) {
  const config = Object.values(definitions || {}).find((item) => item && item.table === tableName);
  if (config && !config.nestedKey && config.key) {
    return String(config.key);
  }
  return tableName;
}

function inspectSqliteDatabase(filePath, definitions = getManagedTableDefinitions()) {
  let handle = null;
  try {
    handle = new DatabaseSync(filePath, { readOnly: true });
    const integrityRows = handle.prepare("PRAGMA integrity_check").all() || [];
    const integrityValues = integrityRows.map((row) => String(Object.values(row)[0] || ""));
    const integrityOk = integrityValues.length === 1 && integrityValues[0].trim().toLowerCase() === "ok";
    const tableRows = handle.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC"
    ).all();
    const tables = tableRows.map((row) => String(row.name || ""));
    const collections = {};
    tables.forEach((tableName) => {
      const quoted = `"${String(tableName).replace(/"/g, '""')}"`;
      const countRow = handle.prepare(`SELECT COUNT(*) AS count FROM ${quoted}`).get() || {};
      const key = resolveCollectionKeyForTable(tableName, definitions);
      collections[key] = Number(countRow.count || 0);
    });
    const values = Object.values(collections);
    return {
      ok: integrityOk,
      integrity: integrityOk ? "ok" : "failed",
      tables,
      parity: {
        collections,
        totalCollections: Object.keys(collections).length,
        totalRows: values.reduce((sum, count) => sum + Number(count || 0), 0)
      }
    };
  } catch (error) {
    return {
      ok: false,
      integrity: "failed",
      errorCode: "SQLITE_SNAPSHOT_INSPECT_FAILED",
      message: error && error.message ? error.message : String(error),
      tables: [],
      parity: {
        collections: {},
        totalCollections: 0,
        totalRows: 0
      }
    };
  } finally {
    if (handle) {
      try {
        handle.close();
      } catch (error) {
        /* ignore close errors */
      }
    }
  }
}

function isSqliteFile(filePath) {
  try {
    const stats = fs.statSync(filePath);
    if (!stats.isFile() || stats.size < 16) {
      return false;
    }
    const header = Buffer.alloc(16);
    const fd = fs.openSync(filePath, "r");
    try {
      fs.readSync(fd, header, 0, 16, 0);
    } finally {
      fs.closeSync(fd);
    }
    return header.toString("utf8") === SQLITE_HEADER;
  } catch (error) {
    return false;
  }
}

function createSqliteConsistentSnapshot(sourcePath) {
  if (!isSqliteFile(sourcePath)) {
    return {
      ok: false,
      fallback: true,
      snapshotMethod: "file-copy-fallback",
      consistentSnapshot: false,
      checkpoint: {
        ok: false,
        skipped: true,
        mode: "FULL",
        busy: false,
        log: -1,
        checkpointed: -1,
        errorCode: "SQLITE_HEADER_INVALID"
      },
      integrity: "unavailable",
      parity: {
        collections: {},
        totalCollections: 0,
        totalRows: 0
      }
    };
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "electromart-backup-snapshot-"));
  const snapshotPath = path.join(workDir, "snapshot.sqlite");
  let connection = null;
  try {
    connection = new DatabaseSync(sourcePath);
    connection.exec("PRAGMA busy_timeout = 5000;");
    let checkpoint = {
      ok: false,
      skipped: false,
      mode: "FULL",
      busy: false,
      log: -1,
      checkpointed: -1,
      errorCode: ""
    };
    try {
      const row = connection.prepare("PRAGMA wal_checkpoint(FULL)").get() || {};
      const busy = Number(row.busy !== undefined ? row.busy : 0) !== 0;
      checkpoint = {
        ok: !busy,
        skipped: false,
        mode: "FULL",
        busy,
        log: Number(row.log !== undefined ? row.log : -1),
        checkpointed: Number(row.checkpointed !== undefined ? row.checkpointed : -1),
        errorCode: busy ? "SQLITE_CHECKPOINT_BUSY" : ""
      };
    } catch (checkpointError) {
      checkpoint = {
        ok: false,
        skipped: false,
        mode: "FULL",
        busy: false,
        log: -1,
        checkpointed: -1,
        errorCode: "SQLITE_CHECKPOINT_FAILED"
      };
    }
    connection.prepare("VACUUM INTO ?").run(snapshotPath);
    connection.close();
    connection = null;

    const inspection = inspectSqliteDatabase(snapshotPath);
    if (!inspection.ok) {
      throw new Error(`SQLite snapshot integrity check failed: ${inspection.integrity}`);
    }
    return {
      ok: true,
      fallback: false,
      snapshotPath,
      workDir,
      snapshotMethod: "vacuum-into",
      consistentSnapshot: true,
      checkpoint,
      integrity: inspection.integrity,
      tables: inspection.tables,
      parity: inspection.parity
    };
  } catch (error) {
    if (connection) {
      try {
        connection.close();
      } catch (closeError) {
        /* ignore */
      }
    }
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch (cleanupError) {
      /* ignore */
    }
    throw error;
  }
}

function buildArtifactRecord(params) {
  const payload = Buffer.isBuffer(params.payload) ? params.payload : Buffer.from(String(params.payload || ""), "utf8");
  const backupPath = String(params.backupPath || "").trim();
  const dryRun = params.dryRun === true;
  if (!dryRun && backupPath) {
    writeAtomicFile(backupPath, payload);
  }
  return {
    kind: String(params.kind || "artifact").trim() || "artifact",
    sourcePath: params.sourcePath ? path.resolve(params.sourcePath) : params.sourcePath,
    backupPath: backupPath ? path.resolve(backupPath) : "",
    sizeBytes: payload.length,
    checksumAlgorithm: params.checksumAlgorithm,
    checksum: hashBuffer(payload, params.checksumAlgorithm),
    encryption: params.encryption || buildNoEncryptionMetadata(),
    ...(params.parity ? { parity: params.parity } : {})
  };
}

function copySourceFile(params = {}) {
  const sourcePath = String(params.sourcePath || "").trim();
  if (!sourcePath || !fs.existsSync(sourcePath)) {
    return null;
  }

  const checksumAlgorithm = String(params.checksumAlgorithm || "sha256").trim().toLowerCase() || "sha256";
  const backupRoot = String(params.backupRoot || "").trim();
  const dryRun = params.dryRun === true;
  const kind = String(params.kind || "artifact").trim() || "artifact";
  const targetFileName = String(params.targetFileName || path.basename(sourcePath)).trim() || path.basename(sourcePath);
  const backupPath = backupRoot ? path.join(backupRoot, targetFileName) : "";
  const rawBuffer = fs.readFileSync(sourcePath);
  const encrypted = params.encryptFile === true;
  const payload = encrypted ? encryptBackupBuffer(rawBuffer) : rawBuffer;
  return buildArtifactRecord({
    kind,
    sourcePath,
    backupPath,
    payload,
    checksumAlgorithm,
    dryRun,
    encryption: encrypted ? buildFileEncryptionMetadata() : (params.encryption || buildNoEncryptionMetadata())
  });
}

function writeCompatibilitySnapshot(params = {}) {
  const snapshot = params.snapshot && typeof params.snapshot === "object" ? params.snapshot : {};
  const backupRoot = String(params.backupRoot || "").trim();
  const targetFileName = String(params.targetFileName || "compatibility-db.json").trim() || "compatibility-db.json";
  const checksumAlgorithm = String(params.checksumAlgorithm || "sha256").trim().toLowerCase() || "sha256";
  const dryRun = params.dryRun === true;
  const encrypted = isBackupEncryptionConfigured(params.env || process.env);
  const storedSnapshot = encrypted ? encryptPiiFields(snapshot) : snapshot;
  const serialized = `${JSON.stringify(storedSnapshot, null, 2)}\n`;
  const backupPath = backupRoot ? path.join(backupRoot, targetFileName) : "";
  return buildArtifactRecord({
    kind: "compatibility-json-snapshot",
    sourcePath: "runtime-snapshot",
    backupPath,
    payload: serialized,
    checksumAlgorithm,
    dryRun,
    encryption: encrypted ? buildFieldEncryptionMetadata() : buildNoEncryptionMetadata(),
    parity: computeSnapshotParity(snapshot)
  });
}

function readJsonSnapshotArtifact(sourcePath, params = {}) {
  const raw = fs.readFileSync(sourcePath, "utf8");
  const checksumAlgorithm = String(params.checksumAlgorithm || "sha256").trim().toLowerCase() || "sha256";
  const targetFileName = String(params.targetFileName || path.basename(sourcePath)).trim() || path.basename(sourcePath);
  const backupPath = params.backupRoot ? path.join(params.backupRoot, targetFileName) : "";
  let parsed = null;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (error) {
    parsed = null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return buildArtifactRecord({
      kind: params.kind,
      sourcePath,
      backupPath,
      payload: raw,
      checksumAlgorithm,
      dryRun: params.dryRun === true,
      encryption: buildNoEncryptionMetadata()
    });
  }
  const encrypted = isBackupEncryptionConfigured(params.env || process.env);
  const storedSnapshot = encrypted ? encryptPiiFields(parsed) : parsed;
  const serialized = `${JSON.stringify(storedSnapshot, null, 2)}\n`;
  return buildArtifactRecord({
    kind: params.kind,
    sourcePath,
    backupPath,
    payload: serialized,
    checksumAlgorithm,
    dryRun: params.dryRun === true,
    encryption: encrypted ? buildFieldEncryptionMetadata() : buildNoEncryptionMetadata(),
    parity: computeSnapshotParity(parsed)
  });
}

function planRetention(entries = [], config = {}, nowValue = new Date()) {
  const nowMs = nowValue instanceof Date ? nowValue.getTime() : new Date(nowValue).getTime();
  const maxBackups = Math.max(1, Number(config.maxBackups || 1));
  const maxAgeMs = Number.isFinite(Number(config.maxAgeDays)) ? Number(config.maxAgeDays) * DAY_MS : Number.POSITIVE_INFINITY;
  const sorted = [...entries].sort((left, right) => {
    const leftTime = new Date(left && left.createdAt ? left.createdAt : 0).getTime();
    const rightTime = new Date(right && right.createdAt ? right.createdAt : 0).getTime();
    return rightTime - leftTime;
  });

  const kept = [];
  const pruned = [];
  sorted.forEach((entry, index) => {
    const createdAtMs = new Date(entry && entry.createdAt ? entry.createdAt : 0).getTime();
    const ageExceeded = Number.isFinite(maxAgeMs)
      && Number.isFinite(createdAtMs)
      && createdAtMs > 0
      && nowMs - createdAtMs > maxAgeMs;
    const countExceeded = index >= maxBackups;
    if (ageExceeded || countExceeded) {
      pruned.push(entry);
      return;
    }
    kept.push(entry);
  });

  return {
    kept,
    pruned
  };
}

function removePrunedArtifacts(entries = [], rootDir, dryRun = false) {
  const removed = [];
  entries.forEach((entry) => {
    const backupRoot = String(entry && entry.backupRoot ? entry.backupRoot : "").trim();
    if (!backupRoot || !isPathInside(rootDir, backupRoot)) {
      return;
    }
    if (!fs.existsSync(backupRoot)) {
      removed.push({
        id: String(entry && entry.id ? entry.id : ""),
        backupRoot: path.resolve(backupRoot),
        removed: true,
        existed: false
      });
      return;
    }
    if (!dryRun) {
      fs.rmSync(backupRoot, { recursive: true, force: true });
    }
    removed.push({
      id: String(entry && entry.id ? entry.id : ""),
      backupRoot: path.resolve(backupRoot),
      removed: true,
      existed: true
    });
  });
  return removed;
}

function runDatastoreBackup(options = {}) {
  const env = options.env || process.env;
  const config = resolveBackupConfig(env, options.configOverrides || {});
  const now = options.now instanceof Date ? options.now : (options.now ? new Date(options.now) : new Date());
  const dryRun = options.dryRun === true;
  const provider = String(options.provider || getDbProvider() || "json").trim().toLowerCase() || "json";
  const backupId = String(options.backupId || formatBackupId(now)).trim();
  const backupRoot = path.join(config.runsDir, normalizeRunDirectoryName(backupId, provider));
  const sourcePaths = {
    jsonPrimaryPath: options.sourcePaths && options.sourcePaths.jsonPrimaryPath ? options.sourcePaths.jsonPrimaryPath : dbPath,
    jsonBackupPath: options.sourcePaths && options.sourcePaths.jsonBackupPath ? options.sourcePaths.jsonBackupPath : dbBackupPath,
    sqlitePath: options.sourcePaths && options.sourcePaths.sqlitePath ? options.sourcePaths.sqlitePath : getSqliteDbPath()
  };

  if (!dryRun) {
    ensureDir(backupRoot);
  }

  const files = [];
  let parity = computeSnapshotParity({});
  let checkpoint = {
    ok: false,
    skipped: true,
    mode: "FULL",
    busy: false,
    log: -1,
    checkpointed: -1
  };
  let consistency = {
    snapshotMethod: "atomic-file",
    consistentSnapshot: true
  };
  let sqliteInfo = null;
  let sqliteSnapshot = null;

  try {
    if (provider === "sqlite") {
      sqliteSnapshot = createSqliteConsistentSnapshot(sourcePaths.sqlitePath);
      checkpoint = sqliteSnapshot.checkpoint;
      consistency = {
        snapshotMethod: sqliteSnapshot.snapshotMethod,
        consistentSnapshot: sqliteSnapshot.consistentSnapshot
      };
      if (sqliteSnapshot.ok) {
        const rawBuffer = fs.readFileSync(sqliteSnapshot.snapshotPath);
        const encryptFile = isBackupEncryptionConfigured(env);
        const payload = encryptFile ? encryptBackupBuffer(rawBuffer, env) : rawBuffer;
        files.push(buildArtifactRecord({
          kind: "sqlite-database",
          sourcePath: sourcePaths.sqlitePath,
          backupPath: path.join(backupRoot, path.basename(sourcePaths.sqlitePath)),
          payload,
          checksumAlgorithm: config.checksumAlgorithm,
          dryRun,
          encryption: encryptFile ? buildFileEncryptionMetadata() : buildNoEncryptionMetadata()
        }));
        parity = sqliteSnapshot.parity;
      } else if (fs.existsSync(sourcePaths.sqlitePath)) {
        const fallbackArtifact = copySourceFile({
          sourcePath: sourcePaths.sqlitePath,
          backupRoot,
          checksumAlgorithm: config.checksumAlgorithm,
          dryRun,
          kind: "sqlite-database",
          targetFileName: path.basename(sourcePaths.sqlitePath),
          encryptFile: isBackupEncryptionConfigured(env),
          env
        });
        if (fallbackArtifact) {
          files.push(fallbackArtifact);
        }
      }

      if (config.includeCompatibilitySnapshot) {
        const snapshot = typeof options.readCompatibilitySnapshot === "function"
          ? options.readCompatibilitySnapshot()
          : readDb();
        const compatArtifact = writeCompatibilitySnapshot({
          snapshot,
          backupRoot,
          checksumAlgorithm: config.checksumAlgorithm,
          dryRun,
          targetFileName: "compatibility-db.json",
          env
        });
        files.push(compatArtifact);
        if (!sqliteSnapshot || !sqliteSnapshot.ok) {
          parity = computeSnapshotParity(snapshot);
        }
      }

      sqliteInfo = {
        consistentSnapshot: Boolean(sqliteSnapshot && sqliteSnapshot.consistentSnapshot),
        snapshotMethod: sqliteSnapshot ? sqliteSnapshot.snapshotMethod : "file-copy-fallback",
        checkpoint,
        integrity: sqliteSnapshot ? sqliteSnapshot.integrity : "unavailable",
        tables: sqliteSnapshot && Array.isArray(sqliteSnapshot.tables) ? sqliteSnapshot.tables : []
      };
    } else {
      const primaryJsonArtifact = fs.existsSync(sourcePaths.jsonPrimaryPath)
        ? readJsonSnapshotArtifact(sourcePaths.jsonPrimaryPath, {
          kind: "json-primary",
          backupRoot,
          checksumAlgorithm: config.checksumAlgorithm,
          dryRun,
          env
        })
        : null;
      if (primaryJsonArtifact) {
        files.push(primaryJsonArtifact);
        parity = primaryJsonArtifact.parity || parity;
      }

      if (config.includeJsonBackup && fs.existsSync(sourcePaths.jsonBackupPath)) {
        const backupJsonArtifact = readJsonSnapshotArtifact(sourcePaths.jsonBackupPath, {
          kind: "json-backup",
          backupRoot,
          checksumAlgorithm: config.checksumAlgorithm,
          dryRun,
          env
        });
        files.push(backupJsonArtifact);
      }
      consistency = {
        snapshotMethod: "atomic-json-snapshot",
        consistentSnapshot: true
      };
    }

    if (files.length === 0) {
      throw new Error(`No datastore artifacts found for provider "${provider}".`);
    }

    const totalSizeBytes = files.reduce((sum, item) => sum + Number(item && item.sizeBytes ? item.sizeBytes : 0), 0);
    const createdAt = now.toISOString();
    const backupEntry = {
      id: backupId,
      createdAt,
      provider,
      backupRoot: path.resolve(backupRoot),
      totalSizeBytes,
      fileCount: files.length,
      files,
      parity,
      ...(provider === "sqlite" && sqliteInfo ? { sqlite: sqliteInfo } : {}),
      sourceVersion: resolveSourceVersion(env)
    };

    const manifest = safeReadManifest(config.manifestPath);
    const retentionPlan = planRetention([backupEntry, ...(manifest.entries || [])], config, now);
    const removedEntries = removePrunedArtifacts(retentionPlan.pruned, config.rootDir, dryRun);
    const manifestPayload = {
      version: 1,
      updatedAt: createdAt,
      retention: {
        maxBackups: config.maxBackups,
        maxAgeDays: Number.isFinite(config.maxAgeDays) ? config.maxAgeDays : null
      },
      entries: retentionPlan.kept
    };

    if (!dryRun) {
      writeManifest(config.manifestPath, manifestPayload);
    }

    return {
      ok: true,
      dryRun,
      createdAt,
      backupId,
      provider,
      backupRoot: path.resolve(backupRoot),
      totalSizeBytes,
      fileCount: files.length,
      files,
      parity,
      checkpoint,
      consistency,
      ...(sqliteInfo ? { sqlite: sqliteInfo } : {}),
      manifestPath: path.resolve(config.manifestPath),
      retention: {
        maxBackups: config.maxBackups,
        maxAgeDays: Number.isFinite(config.maxAgeDays) ? config.maxAgeDays : null,
        keptEntries: retentionPlan.kept.length,
        prunedEntries: removedEntries.length
      },
      pruned: removedEntries
    };
  } finally {
    if (sqliteSnapshot && sqliteSnapshot.workDir) {
      try {
        fs.rmSync(sqliteSnapshot.workDir, { recursive: true, force: true });
      } catch (cleanupError) {
        /* ignore temp cleanup errors */
      }
    }
  }
}

module.exports = {
  computeSnapshotParity,
  formatBackupId,
  planRetention,
  resolveBackupConfig,
  runDatastoreBackup
};
