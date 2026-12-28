const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DatabaseSync } = require("node:sqlite");
const { formatBackupId, resolveBackupConfig } = require("./dataBackup");
const {
  decryptBackupBuffer,
  isEncryptedBackupBuffer
} = require("./backupCrypto");
const { decryptPiiFields } = require("../middleware/piiEncryption");
const { getManagedTableDefinitions } = require("./sqliteStore");
const {
  downloadRemoteManifest,
  downloadRemoteObject,
  resolveOffsiteBackupConfig
} = require("./offsiteBackup");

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

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function safeReadJson(filePath, fallback) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    return JSON.parse(raw);
  } catch (error) {
    return fallback;
  }
}

let atomicWriteCounter = 0;

function writeBufferAtomic(filePath, payload) {
  ensureDir(path.dirname(filePath));
  atomicWriteCounter += 1;
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${atomicWriteCounter}.tmp`;
  const buffer = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload || ""), "utf8");
  try {
    const fd = fs.openSync(tempPath, "w");
    try {
      fs.writeFileSync(fd, buffer);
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

function writeJson(filePath, payload) {
  writeBufferAtomic(filePath, `${JSON.stringify(payload, null, 2)}\n`);
}

function hashFile(filePath, algorithm = "sha256") {
  const buffer = fs.readFileSync(filePath);
  return crypto.createHash(algorithm).update(buffer).digest("hex");
}

function resolveRestoreDrillConfig(env = process.env, overrides = {}) {
  const backupConfig = resolveBackupConfig(env, {
    rootDir: overrides.rootDir !== undefined ? overrides.rootDir : env.BACKUP_ROOT_DIR
  });
  const rootDir = backupConfig.rootDir;
  return {
    rootDir,
    manifestPath: backupConfig.manifestPath,
    drillsDir: path.join(rootDir, "restore-drills"),
    historyPath: path.join(rootDir, "restore-drill-history.json"),
    verifyChecksums: asBoolean(
      overrides.verifyChecksums !== undefined ? overrides.verifyChecksums : env.RESTORE_DRILL_VERIFY_CHECKSUMS,
      true
    ),
    smokeCheckEnabled: asBoolean(
      overrides.smokeCheckEnabled !== undefined ? overrides.smokeCheckEnabled : env.RESTORE_DRILL_ENABLE_SMOKE_CHECK,
      true
    ),
    historyMaxEntries: toPositiveInteger(
      overrides.historyMaxEntries !== undefined ? overrides.historyMaxEntries : env.RESTORE_DRILL_HISTORY_MAX_ENTRIES,
      60,
      1
    )
  };
}

function readBackupManifest(filePath) {
  const payload = safeReadJson(filePath, null);
  if (!payload || typeof payload !== "object") {
    return { version: 1, entries: [] };
  }
  return {
    version: 1,
    entries: Array.isArray(payload.entries) ? payload.entries : []
  };
}

function selectBackupEntry(manifest, backupId = "") {
  const entries = Array.isArray(manifest && manifest.entries) ? manifest.entries : [];
  if (entries.length === 0) {
    throw new Error("Backup manifest has no entries. Run `npm run job:backup` first.");
  }
  const requested = String(backupId || "").trim();
  if (!requested) {
    return entries[0];
  }
  const match = entries.find((entry) => String(entry && entry.id ? entry.id : "") === requested);
  if (!match) {
    throw new Error(`Backup id "${requested}" not found in manifest.`);
  }
  return match;
}

function verifyBackupEntryFiles(entry, verifyChecksums = true) {
  const files = Array.isArray(entry && entry.files) ? entry.files : [];
  if (files.length === 0) {
    return {
      passed: false,
      checks: [{
        file: "",
        passed: false,
        reason: "No files listed in selected backup entry."
      }]
    };
  }

  const checks = files.map((item) => {
    const sourcePath = String(item && item.backupPath ? item.backupPath : "").trim();
    const checksumAlgorithm = String(item && item.checksumAlgorithm ? item.checksumAlgorithm : "sha256").trim().toLowerCase() || "sha256";
    const expectedChecksum = String(item && item.checksum ? item.checksum : "").trim().toLowerCase();
    if (!sourcePath || !fs.existsSync(sourcePath)) {
      return {
        file: sourcePath,
        kind: String(item && item.kind ? item.kind : ""),
        passed: false,
        reason: "Backup artifact is missing."
      };
    }
    if (!verifyChecksums) {
      return {
        file: sourcePath,
        kind: String(item && item.kind ? item.kind : ""),
        passed: true,
        reason: "Checksum verification skipped."
      };
    }
    const actualChecksum = hashFile(sourcePath, checksumAlgorithm);
    const matched = actualChecksum.toLowerCase() === expectedChecksum;
    return {
      file: sourcePath,
      kind: String(item && item.kind ? item.kind : ""),
      passed: matched,
      checksumAlgorithm,
      expectedChecksum,
      actualChecksum,
      reason: matched ? "Checksum verified." : "Checksum mismatch."
    };
  });

  return {
    passed: checks.every((item) => item.passed === true),
    checks
  };
}

function materializeRestoredArtifact(item, sourcePath, restoredPath) {
  const encryptionMode = String(
    item && item.encryption && item.encryption.mode ? item.encryption.mode : ""
  ).trim().toLowerCase();

  if (encryptionMode === "file") {
    const decrypted = decryptBackupBuffer(fs.readFileSync(sourcePath));
    writeBufferAtomic(restoredPath, decrypted);
    return {
      decrypted: true,
      encryptionMode: "file"
    };
  }

  if (encryptionMode === "pii-fields") {
    const parsed = JSON.parse(fs.readFileSync(sourcePath, "utf8").replace(/^\uFEFF/, ""));
    const decrypted = decryptPiiFields(parsed);
    writeBufferAtomic(restoredPath, `${JSON.stringify(decrypted, null, 2)}\n`);
    return {
      decrypted: true,
      encryptionMode: "pii-fields"
    };
  }

  const raw = fs.readFileSync(sourcePath);
  if (isEncryptedBackupBuffer(raw)) {
    writeBufferAtomic(restoredPath, decryptBackupBuffer(raw));
    return {
      decrypted: true,
      encryptionMode: "file"
    };
  }
  writeBufferAtomic(restoredPath, raw);
  return {
    decrypted: false,
    encryptionMode: encryptionMode || "none"
  };
}

function materializeRestoredArtifactFromBuffer(item, rawBuffer, restoredPath) {
  const encryptionMode = String(
    item && item.encryption && item.encryption.mode ? item.encryption.mode : ""
  ).trim().toLowerCase();
  const buffer = Buffer.isBuffer(rawBuffer) ? rawBuffer : Buffer.from(rawBuffer || "");

  if (encryptionMode === "file" || isEncryptedBackupBuffer(buffer)) {
    const decrypted = decryptBackupBuffer(buffer);
    writeBufferAtomic(restoredPath, decrypted);
    return {
      decrypted: true,
      encryptionMode: "file"
    };
  }

  if (encryptionMode === "pii-fields") {
    const parsed = JSON.parse(buffer.toString("utf8").replace(/^\uFEFF/, ""));
    const decrypted = decryptPiiFields(parsed);
    writeBufferAtomic(restoredPath, `${JSON.stringify(decrypted, null, 2)}\n`);
    return {
      decrypted: true,
      encryptionMode: "pii-fields"
    };
  }

  writeBufferAtomic(restoredPath, buffer);
  return {
    decrypted: false,
    encryptionMode: encryptionMode || "none"
  };
}

function copyBackupArtifacts(entry, destinationDir) {
  const files = Array.isArray(entry && entry.files) ? entry.files : [];
  const artifactsDir = path.join(destinationDir, "artifacts");
  ensureDir(artifactsDir);

  return files.map((item) => {
    const sourcePath = String(item && item.backupPath ? item.backupPath : "").trim();
    const fileName = String(path.basename(sourcePath || `${item.kind || "artifact"}.bin`)).trim() || "artifact.bin";
    const restoredPath = path.join(artifactsDir, fileName);
    const materialized = materializeRestoredArtifact(item, sourcePath, restoredPath);
    return {
      kind: String(item && item.kind ? item.kind : ""),
      sourcePath,
      restoredPath: path.resolve(restoredPath),
      checksum: String(item && item.checksum ? item.checksum : ""),
      checksumAlgorithm: String(item && item.checksumAlgorithm ? item.checksumAlgorithm : "sha256"),
      sizeBytes: Number(item && item.sizeBytes ? item.sizeBytes : 0),
      encryption: item && item.encryption ? item.encryption : { mode: "none", keyCompatible: false },
      decrypted: materialized.decrypted
    };
  });
}

function runJsonSmokeCheck(filePath, checkName) {
  try {
    const payload = JSON.parse(fs.readFileSync(filePath, "utf8"));
    const isObject = payload && typeof payload === "object" && !Array.isArray(payload);
    const hasUsers = Array.isArray(payload && payload.users);
    const hasProducts = Array.isArray(payload && payload.products);
    return {
      name: checkName,
      passed: Boolean(isObject && hasUsers && hasProducts),
      details: {
        usersCount: hasUsers ? payload.users.length : null,
        productsCount: hasProducts ? payload.products.length : null
      }
    };
  } catch (error) {
    return {
      name: checkName,
      passed: false,
      details: {
        message: error && error.message ? error.message : String(error)
      }
    };
  }
}

function runSqliteSmokeCheck(filePath) {
  let db = null;
  try {
    db = new DatabaseSync(filePath);
    const tableRows = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('users', 'products') ORDER BY name ASC"
    ).all();
    const tableNames = tableRows.map((item) => String(item && item.name ? item.name : ""));
    if (!tableNames.includes("users") || !tableNames.includes("products")) {
      return {
        name: "sqlite-schema-check",
        passed: false,
        details: {
          tablesFound: tableNames
        }
      };
    }
    const usersCount = Number(db.prepare("SELECT COUNT(*) AS count FROM users").get().count || 0);
    const productsCount = Number(db.prepare("SELECT COUNT(*) AS count FROM products").get().count || 0);
    return {
      name: "sqlite-schema-check",
      passed: true,
      details: {
        usersCount,
        productsCount
      }
    };
  } catch (error) {
    return {
      name: "sqlite-schema-check",
      passed: false,
      details: {
        message: error && error.message ? error.message : String(error)
      }
    };
  } finally {
    if (db) {
      db.close();
    }
  }
}

function resolveCollectionKeyForTable(tableName, definitions) {
  const config = Object.values(definitions || {}).find((item) => item && item.table === tableName && !item.nestedKey);
  if (config && config.key) {
    return String(config.key);
  }
  return String(tableName);
}

function computeJsonParity(payload) {
  const collections = {};
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    Object.keys(payload).forEach((key) => {
      if (Array.isArray(payload[key])) {
        collections[key] = payload[key].length;
      }
    });
  }
  return collections;
}

function inspectRestoredSqlite(filePath) {
  let db = null;
  try {
    db = new DatabaseSync(filePath, { readOnly: true });
    const integrityRows = db.prepare("PRAGMA integrity_check").all() || [];
    const integrityValues = integrityRows.map((row) => String(Object.values(row)[0] || ""));
    const integrityOk = integrityValues.length === 1 && integrityValues[0].trim().toLowerCase() === "ok";
    const tableRows = db.prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC"
    ).all();
    const definitions = getManagedTableDefinitions();
    const collections = {};
    tableRows.map((row) => String(row.name || "")).forEach((tableName) => {
      const quoted = `"${tableName.replace(/"/g, '""')}"`;
      const row = db.prepare(`SELECT COUNT(*) AS count FROM ${quoted}`).get() || {};
      collections[resolveCollectionKeyForTable(tableName, definitions)] = Number(row.count || 0);
    });
    return {
      ok: true,
      integrity: integrityOk ? "ok" : "failed",
      tables: tableRows.map((row) => String(row.name || "")),
      collections
    };
  } catch (error) {
    return {
      ok: false,
      integrity: "failed",
      message: error && error.message ? error.message : String(error),
      tables: [],
      collections: {}
    };
  } finally {
    if (db) {
      try {
        db.close();
      } catch (error) {
        /* ignore close errors */
      }
    }
  }
}

function compareCollectionParity(expectedCollections, actualCollections) {
  const expected = expectedCollections && typeof expectedCollections === "object" ? expectedCollections : null;
  const actual = actualCollections && typeof actualCollections === "object" ? actualCollections : {};
  if (!expected || Object.keys(expected).length === 0) {
    return {
      matched: true,
      expected: expected || {},
      actual,
      mismatches: []
    };
  }
  const mismatches = [];
  const keys = new Set([...Object.keys(expected), ...Object.keys(actual)]);
  keys.forEach((key) => {
    const expectedValue = Object.prototype.hasOwnProperty.call(expected, key) ? Number(expected[key]) : undefined;
    const actualValue = Object.prototype.hasOwnProperty.call(actual, key) ? Number(actual[key]) : undefined;
    if (expectedValue !== actualValue) {
      mismatches.push({
        collection: key,
        expected: expectedValue === undefined ? null : expectedValue,
        actual: actualValue === undefined ? null : actualValue
      });
    }
  });
  return {
    matched: mismatches.length === 0,
    expected,
    actual,
    mismatches
  };
}

function computeRestoreParity(entry, restoredArtifacts = []) {
  const provider = String(entry && entry.provider ? entry.provider : "").trim().toLowerCase();
  const expectedCollections = entry && entry.parity && entry.parity.collections
    ? entry.parity.collections
    : null;

  if (provider === "sqlite") {
    const sqliteArtifact = restoredArtifacts.find((item) => item.kind === "sqlite-database");
    if (!sqliteArtifact) {
      return {
        ok: false,
        provider,
        integrity: "failed",
        collectionsMatch: false,
        expected: expectedCollections || {},
        actual: {},
        mismatches: [{ collection: "*", expected: "sqlite-database", actual: "missing" }]
      };
    }
    const inspection = inspectRestoredSqlite(sqliteArtifact.restoredPath);
    const comparison = compareCollectionParity(expectedCollections, inspection.collections);
    return {
      ok: inspection.ok && inspection.integrity === "ok" && comparison.matched,
      provider,
      integrity: inspection.integrity,
      integrityError: inspection.message || "",
      collectionsMatch: comparison.matched,
      expected: comparison.expected,
      actual: comparison.actual,
      mismatches: comparison.mismatches
    };
  }

  if (provider === "json") {
    const primaryArtifact = restoredArtifacts.find((item) => item.kind === "json-primary");
    if (!primaryArtifact) {
      return {
        ok: false,
        provider,
        integrity: "not-applicable",
        collectionsMatch: false,
        expected: expectedCollections || {},
        actual: {},
        mismatches: [{ collection: "*", expected: "json-primary", actual: "missing" }]
      };
    }
    let payload = null;
    let parseError = "";
    try {
      payload = JSON.parse(fs.readFileSync(primaryArtifact.restoredPath, "utf8").replace(/^\uFEFF/, ""));
    } catch (error) {
      parseError = error && error.message ? error.message : String(error);
    }
    const inspection = { ok: !parseError, integrity: parseError ? "failed" : "ok", collections: computeJsonParity(payload), message: parseError };
    const comparison = compareCollectionParity(expectedCollections, inspection.collections);
    return {
      ok: inspection.ok && comparison.matched,
      provider,
      integrity: inspection.integrity,
      integrityError: inspection.message || "",
      collectionsMatch: comparison.matched,
      expected: comparison.expected,
      actual: comparison.actual,
      mismatches: comparison.mismatches
    };
  }

  return {
    ok: true,
    provider,
    integrity: "not-applicable",
    collectionsMatch: true,
    expected: expectedCollections || {},
    actual: {},
    mismatches: []
  };
}

function runPostRestoreSmokeCheck(entry, restoredArtifacts = [], precomputedParity = null) {
  const provider = String(entry && entry.provider ? entry.provider : "").trim().toLowerCase();
  const checks = [];
  const parity = precomputedParity || computeRestoreParity(entry, restoredArtifacts);

  if (provider === "sqlite") {
    const sqliteArtifact = restoredArtifacts.find((item) => item.kind === "sqlite-database");
    if (!sqliteArtifact) {
      checks.push({
        name: "sqlite-restore-artifact-present",
        passed: false,
        details: {
          message: "sqlite-database artifact missing after restore."
        }
      });
    } else {
      checks.push(runSqliteSmokeCheck(sqliteArtifact.restoredPath));
      checks.push({
        name: "sqlite-integrity-check",
        passed: parity.integrity === "ok",
        details: {
          integrity: parity.integrity,
          ...(parity.integrityError ? { message: parity.integrityError } : {})
        }
      });
      checks.push({
        name: "sqlite-collection-parity",
        passed: parity.collectionsMatch === true,
        details: {
          expected: parity.expected,
          actual: parity.actual,
          mismatches: parity.mismatches
        }
      });
    }

    const compatibilityArtifact = restoredArtifacts.find((item) => item.kind === "compatibility-json-snapshot");
    if (compatibilityArtifact) {
      checks.push(runJsonSmokeCheck(compatibilityArtifact.restoredPath, "compatibility-json-smoke"));
    }
  } else {
    const primaryJsonArtifact = restoredArtifacts.find((item) => item.kind === "json-primary");
    if (!primaryJsonArtifact) {
      checks.push({
        name: "json-primary-artifact-present",
        passed: false,
        details: {
          message: "json-primary artifact missing after restore."
        }
      });
    } else {
      checks.push(runJsonSmokeCheck(primaryJsonArtifact.restoredPath, "json-primary-smoke"));
      checks.push({
        name: "json-collection-parity",
        passed: parity.collectionsMatch === true,
        details: {
          expected: parity.expected,
          actual: parity.actual,
          mismatches: parity.mismatches
        }
      });
    }

    const jsonBackupArtifact = restoredArtifacts.find((item) => item.kind === "json-backup");
    if (jsonBackupArtifact) {
      checks.push(runJsonSmokeCheck(jsonBackupArtifact.restoredPath, "json-backup-smoke"));
    }
  }

  return {
    passed: checks.every((item) => item.passed === true),
    checks,
    parity
  };
}

function safeDrillIdSegment(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function loadDrillHistory(filePath) {
  const payload = safeReadJson(filePath, null);
  if (!payload || typeof payload !== "object") {
    return { version: 1, entries: [] };
  }
  return {
    version: 1,
    entries: Array.isArray(payload.entries) ? payload.entries : []
  };
}

function appendDrillHistory(filePath, entry, maxEntries) {
  const history = loadDrillHistory(filePath);
  const nextEntries = [entry, ...history.entries].slice(0, Math.max(1, Number(maxEntries || 1)));
  writeJson(filePath, {
    version: 1,
    updatedAt: new Date().toISOString(),
    entries: nextEntries
  });
}

function runLocalRestoreDrill(options = {}) {
  const env = options.env || process.env;
  const config = resolveRestoreDrillConfig(env, options.configOverrides || {});
  const startedAt = options.now ? new Date(options.now) : new Date();
  const startedAtIso = startedAt.toISOString();
  const drillId = `${formatBackupId(startedAt)}-restore-${safeDrillIdSegment(options.backupId || "latest") || "latest"}`;
  const drillRoot = path.join(config.drillsDir, drillId);
  const evidencePath = path.join(drillRoot, "restore-drill-evidence.json");

  let selectedBackup = null;
  let verification = null;
  let restoredArtifacts = [];
  let restoreParity = null;
  let smoke = null;
  let failureMessage = "";
  let ok = false;

  const stageTimers = {
    verifyMs: 0,
    restoreMs: 0,
    smokeMs: 0,
    totalMs: 0
  };
  const totalStartedMs = Date.now();

  try {
    const manifest = readBackupManifest(config.manifestPath);
    selectedBackup = selectBackupEntry(manifest, options.backupId || "");

    const verifyStartedMs = Date.now();
    verification = verifyBackupEntryFiles(selectedBackup, config.verifyChecksums);
    stageTimers.verifyMs = Math.max(0, Date.now() - verifyStartedMs);
    if (!verification.passed) {
      throw new Error("Backup artifact verification failed.");
    }

    const restoreStartedMs = Date.now();
    ensureDir(drillRoot);
    restoredArtifacts = copyBackupArtifacts(selectedBackup, drillRoot);
    stageTimers.restoreMs = Math.max(0, Date.now() - restoreStartedMs);

    restoreParity = computeRestoreParity(selectedBackup, restoredArtifacts);
    if (!restoreParity.ok) {
      throw new Error("Post-restore collection parity checks failed.");
    }

    const smokeStartedMs = Date.now();
    if (config.smokeCheckEnabled) {
      smoke = runPostRestoreSmokeCheck(selectedBackup, restoredArtifacts, restoreParity);
      if (!smoke.passed) {
        throw new Error("Post-restore smoke checks failed.");
      }
    } else {
      smoke = {
        passed: true,
        checks: [{
          name: "post-restore-smoke-skipped",
          passed: true,
          details: {
            reason: "Smoke checks disabled by configuration."
          }
        }],
        parity: restoreParity
      };
    }
    stageTimers.smokeMs = Math.max(0, Date.now() - smokeStartedMs);

    ok = true;
  } catch (error) {
    failureMessage = error && error.message ? error.message : String(error);
    if (!smoke) {
      smoke = {
        passed: false,
        checks: []
      };
    }
  }

  stageTimers.totalMs = Math.max(0, Date.now() - totalStartedMs);
  const finishedAtIso = new Date().toISOString();

  const evidence = {
    id: drillId,
    ok,
    status: ok ? "passed" : "failed",
    startedAt: startedAtIso,
    finishedAt: finishedAtIso,
    timings: stageTimers,
    backupManifestPath: path.resolve(config.manifestPath),
    backup: selectedBackup
      ? {
        id: String(selectedBackup.id || ""),
        createdAt: String(selectedBackup.createdAt || ""),
        provider: String(selectedBackup.provider || ""),
        backupRoot: String(selectedBackup.backupRoot || ""),
        fileCount: Number(selectedBackup.fileCount || 0),
        totalSizeBytes: Number(selectedBackup.totalSizeBytes || 0),
        parity: selectedBackup.parity || null
      }
      : null,
    verification: verification || {
      passed: false,
      checks: []
    },
    restore: {
      drillRoot: path.resolve(drillRoot),
      restoredFiles: restoredArtifacts,
      parity: restoreParity || {
        ok: false,
        provider: "",
        integrity: "failed",
        collectionsMatch: false,
        expected: {},
        actual: {},
        mismatches: []
      }
    },
    smoke: smoke || {
      passed: false,
      checks: []
    },
    error: failureMessage
  };

  writeJson(evidencePath, evidence);
  appendDrillHistory(config.historyPath, {
    id: evidence.id,
    status: evidence.status,
    ok: evidence.ok,
    startedAt: evidence.startedAt,
    finishedAt: evidence.finishedAt,
    drillRoot: evidence.restore.drillRoot,
    evidencePath: path.resolve(evidencePath),
    backupId: evidence.backup && evidence.backup.id ? evidence.backup.id : "",
    provider: evidence.backup && evidence.backup.provider ? evidence.backup.provider : "",
    totalMs: stageTimers.totalMs
  }, config.historyMaxEntries);

  return {
    ...evidence,
    evidencePath: path.resolve(evidencePath),
    historyPath: path.resolve(config.historyPath)
  };
}

async function runRemoteRestoreDrill(options = {}) {
  const env = options.env || process.env;
  const config = resolveRestoreDrillConfig(env, options.configOverrides || {});
  const offsiteConfig = resolveOffsiteBackupConfig(env, options.offsiteConfig || {});
  if (!offsiteConfig.enabled) {
    throw new Error("Offsite backup storage is not configured for remote restore drill.");
  }
  const startedAt = options.now ? new Date(options.now) : new Date();
  const startedAtIso = startedAt.toISOString();
  const drillId = `${formatBackupId(startedAt)}-remote-restore-${safeDrillIdSegment(options.backupId || "latest") || "latest"}`;
  const drillRoot = path.join(config.drillsDir, drillId);
  const evidencePath = path.join(drillRoot, "restore-drill-evidence.json");
  const fetchImpl = options.offsiteFetch || global.fetch;
  const verifyChecksums = config.verifyChecksums !== false;

  let selectedBackup = null;
  let remoteManifestKey = options.remoteManifestKey || "";
  let verification = null;
  let restoredArtifacts = [];
  let restoreParity = null;
  let smoke = null;
  let failureMessage = "";
  let ok = false;

  const stageTimers = {
    verifyMs: 0,
    restoreMs: 0,
    smokeMs: 0,
    totalMs: 0
  };
  const totalStartedMs = Date.now();

  try {
    const manifestResult = await downloadRemoteManifest({
      config: offsiteConfig,
      backupId: options.backupId || "",
      manifestKey: options.remoteManifestKey || "",
      fetchImpl
    });
    remoteManifestKey = manifestResult.manifestKey;
    selectedBackup = selectBackupEntry(manifestResult.manifest, options.backupId || "");

    const verifyStartedMs = Date.now();
    const files = Array.isArray(selectedBackup.files) ? selectedBackup.files : [];
    if (files.length === 0) {
      verification = { passed: false, checks: [], source: "offsite" };
      throw new Error("Remote backup manifest entry has no files.");
    }
    const downloaded = [];
    const checks = [];
    for (const item of files) {
      const offsiteKey = String(item && item.offsiteKey ? item.offsiteKey : "").trim();
      if (!offsiteKey) {
        checks.push({
          file: "",
          kind: String(item && item.kind ? item.kind : ""),
          passed: false,
          reason: "Remote backup artifact is missing offsiteKey."
        });
        continue;
      }
      let buffer;
      try {
        buffer = await downloadRemoteObject({ config: offsiteConfig, key: offsiteKey, fetchImpl });
      } catch (error) {
        checks.push({
          file: offsiteKey,
          kind: String(item && item.kind ? item.kind : ""),
          passed: false,
          reason: "Remote backup artifact download failed."
        });
        continue;
      }
      const checksumAlgorithm = String(item && item.checksumAlgorithm ? item.checksumAlgorithm : "sha256").trim().toLowerCase() || "sha256";
      const expectedChecksum = String(item && item.checksum ? item.checksum : "").trim().toLowerCase();
      const actualChecksum = crypto.createHash(checksumAlgorithm).update(buffer).digest("hex");
      const matched = !verifyChecksums || actualChecksum.toLowerCase() === expectedChecksum;
      checks.push({
        file: offsiteKey,
        kind: String(item && item.kind ? item.kind : ""),
        passed: matched,
        checksumAlgorithm,
        expectedChecksum,
        actualChecksum,
        reason: matched ? "Remote checksum verified." : "Checksum mismatch."
      });
      downloaded.push({ item, buffer, offsiteKey });
    }
    verification = {
      passed: checks.length === files.length && checks.every((check) => check.passed === true),
      checks,
      source: "offsite"
    };
    stageTimers.verifyMs = Math.max(0, Date.now() - verifyStartedMs);
    if (!verification.passed) {
      throw new Error("Remote backup artifact verification failed: checksum mismatch.");
    }

    const restoreStartedMs = Date.now();
    ensureDir(drillRoot);
    const artifactsDir = path.join(drillRoot, "artifacts");
    ensureDir(artifactsDir);
    restoredArtifacts = downloaded.map(({ item, buffer, offsiteKey }) => {
      const fileName = String(path.basename(offsiteKey || `${item.kind || "artifact"}.bin`)).trim() || "artifact.bin";
      const restoredPath = path.join(artifactsDir, fileName);
      const materialized = materializeRestoredArtifactFromBuffer(item, buffer, restoredPath);
      return {
        kind: String(item && item.kind ? item.kind : ""),
        sourcePath: offsiteKey,
        offsiteKey,
        restoredPath: path.resolve(restoredPath),
        checksum: String(item && item.checksum ? item.checksum : ""),
        checksumAlgorithm: String(item && item.checksumAlgorithm ? item.checksumAlgorithm : "sha256"),
        sizeBytes: Number(buffer.length),
        encryption: item && item.encryption ? item.encryption : { mode: "none", keyCompatible: false },
        decrypted: materialized.decrypted
      };
    });
    stageTimers.restoreMs = Math.max(0, Date.now() - restoreStartedMs);

    restoreParity = computeRestoreParity(selectedBackup, restoredArtifacts);
    if (!restoreParity.ok) {
      throw new Error("Post-restore collection parity checks failed.");
    }

    const smokeStartedMs = Date.now();
    if (config.smokeCheckEnabled) {
      smoke = runPostRestoreSmokeCheck(selectedBackup, restoredArtifacts, restoreParity);
      if (!smoke.passed) {
        throw new Error("Post-restore smoke checks failed.");
      }
    } else {
      smoke = {
        passed: true,
        checks: [{
          name: "post-restore-smoke-skipped",
          passed: true,
          details: {
            reason: "Smoke checks disabled by configuration."
          }
        }],
        parity: restoreParity
      };
    }
    stageTimers.smokeMs = Math.max(0, Date.now() - smokeStartedMs);
    ok = true;
  } catch (error) {
    failureMessage = error && error.message ? error.message : String(error);
    if (!smoke) {
      smoke = {
        passed: false,
        checks: []
      };
    }
  }

  stageTimers.totalMs = Math.max(0, Date.now() - totalStartedMs);
  const finishedAtIso = new Date().toISOString();

  const evidence = {
    id: drillId,
    ok,
    status: ok ? "passed" : "failed",
    source: "offsite",
    offsite: {
      provider: offsiteConfig.provider,
      bucket: offsiteConfig.bucket,
      prefix: offsiteConfig.prefix,
      manifestKey: remoteManifestKey
    },
    startedAt: startedAtIso,
    finishedAt: finishedAtIso,
    timings: stageTimers,
    backupManifestPath: remoteManifestKey,
    backup: selectedBackup
      ? {
        id: String(selectedBackup.id || ""),
        createdAt: String(selectedBackup.createdAt || ""),
        provider: String(selectedBackup.provider || ""),
        backupRoot: String(selectedBackup.backupRoot || ""),
        fileCount: Number(selectedBackup.fileCount || 0),
        totalSizeBytes: Number(selectedBackup.totalSizeBytes || 0),
        parity: selectedBackup.parity || null
      }
      : null,
    verification: verification || {
      passed: false,
      checks: [],
      source: "offsite"
    },
    restore: {
      drillRoot: path.resolve(drillRoot),
      restoredFiles: restoredArtifacts,
      parity: restoreParity || {
        ok: false,
        provider: "",
        integrity: "failed",
        collectionsMatch: false,
        expected: {},
        actual: {},
        mismatches: []
      }
    },
    smoke: smoke || {
      passed: false,
      checks: []
    },
    error: failureMessage
  };

  writeJson(evidencePath, evidence);
  appendDrillHistory(config.historyPath, {
    id: evidence.id,
    status: evidence.status,
    ok: evidence.ok,
    source: evidence.source,
    startedAt: evidence.startedAt,
    finishedAt: evidence.finishedAt,
    drillRoot: evidence.restore.drillRoot,
    evidencePath: path.resolve(evidencePath),
    backupId: evidence.backup && evidence.backup.id ? evidence.backup.id : "",
    provider: evidence.backup && evidence.backup.provider ? evidence.backup.provider : "",
    totalMs: stageTimers.totalMs
  }, config.historyMaxEntries);

  return {
    ...evidence,
    evidencePath: path.resolve(evidencePath),
    historyPath: path.resolve(config.historyPath)
  };
}

function runRestoreDrill(options = {}) {
  const env = options.env || process.env;
  const source = String(options.restoreSource || options.source || env.RESTORE_DRILL_SOURCE || "").trim().toLowerCase();
  if (options.restoreFromOffsite === true || source === "offsite" || source === "remote") {
    return runRemoteRestoreDrill(options);
  }
  return runLocalRestoreDrill(options);
}

module.exports = {
  readBackupManifest,
  resolveRestoreDrillConfig,
  runLocalRestoreDrill,
  runPostRestoreSmokeCheck,
  runRemoteRestoreDrill,
  runRestoreDrill,
  selectBackupEntry,
  verifyBackupEntryFiles
};
