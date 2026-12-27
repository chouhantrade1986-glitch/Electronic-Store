/* ==========================================================================
   ElectroMart - Phase 123 bounded telemetry persistence
   --------------------------------------------------------------------------
   Persists small, already-sanitized telemetry sections (request metrics,
   Web Vitals, error-boundary reports and notification-queue metadata) into
   one atomically replaced JSON file. No PII, request bodies, query strings,
   auth headers or protected datastore files are ever written or read here.

   Persistence is disabled unless explicitly configured or running in a
   production profile, so unit tests and development never leave local
   telemetry files behind. Callers receive status objects and no raw
   filesystem errors are surfaced to HTTP clients.
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");

const STATE_FILENAME = "telemetry-state.json";
const DEFAULT_MAX_BYTES = 256 * 1024;
const DEFAULT_DEBOUNCE_MS = 750;
const TELEMETRY_VERSION = "phase123-v1";
const BLOCKED_BASENAMES = new Set([
  "db.json",
  "db.json.bak",
  ".env",
  "opencode.json",
  "openconfig.json"
]);

const pendingWrites = new Map();

function normalizeBoolFlag(value) {
  const token = String(value === undefined || value === null ? "" : value).trim().toLowerCase();
  if (["1", "true", "yes", "on", "enabled"].includes(token)) return true;
  if (["0", "false", "no", "off", "disabled"].includes(token)) return false;
  return null;
}

function validateTelemetryStatePath(rawPath) {
  const source = String(rawPath || "").trim();
  if (!source || source.includes("\u0000")) return "";
  const resolved = path.resolve(source);
  const basename = path.basename(resolved).toLowerCase();
  if (BLOCKED_BASENAMES.has(basename)) return "";
  if (!/\.json$/i.test(basename)) return "";
  return resolved;
}

function resolveDefaultStateDirectory(env = process.env) {
  const sqlitePath = String(env && env.SQLITE_DB_PATH ? env.SQLITE_DB_PATH : "").trim();
  if (sqlitePath) {
    return path.dirname(path.resolve(sqlitePath));
  }
  return path.join(__dirname, "..", "data");
}

function resolveTelemetryStatePath(env = process.env) {
  const safeEnv = env && typeof env === "object" ? env : {};
  if (normalizeBoolFlag(safeEnv.TELEMETRY_PERSISTENCE) === false) {
    return "";
  }
  const explicitPath = validateTelemetryStatePath(safeEnv.TELEMETRY_STATE_PATH);
  if (explicitPath) {
    return explicitPath;
  }
  const explicitDirectory = String(safeEnv.TELEMETRY_STATE_DIR || "").trim();
  const nodeEnv = String(safeEnv.NODE_ENV || "").trim().toLowerCase();
  const runtimeEnv = String(safeEnv.APP_RUNTIME_ENV || "").trim().toLowerCase();
  const forceEnabled = normalizeBoolFlag(safeEnv.TELEMETRY_PERSISTENCE) === true;
  const productionProfile = nodeEnv === "production" || runtimeEnv === "production";
  if (!forceEnabled && !productionProfile) {
    return "";
  }
  if (nodeEnv === "test" && !forceEnabled) {
    return "";
  }
  const baseDirectory = explicitDirectory
    ? path.resolve(explicitDirectory)
    : resolveDefaultStateDirectory(safeEnv);
  return validateTelemetryStatePath(path.join(baseDirectory, STATE_FILENAME));
}

function resolveDebounceMs(env = process.env) {
  const parsed = Number.parseInt(String((env && env.TELEMETRY_PERSIST_INTERVAL_MS) || ""), 10);
  if (Number.isFinite(parsed) && parsed >= 0) {
    return Math.min(parsed, 60000);
  }
  return DEFAULT_DEBOUNCE_MS;
}

function resolveMaxBytes(env = process.env) {
  const parsed = Number.parseInt(String((env && env.TELEMETRY_STATE_MAX_BYTES) || ""), 10);
  if (Number.isFinite(parsed) && parsed >= 2048) {
    return Math.min(parsed, 4 * 1024 * 1024);
  }
  return DEFAULT_MAX_BYTES;
}

function getTelemetryPersistenceStatus(env = process.env) {
  const statePath = resolveTelemetryStatePath(env);
  return {
    enabled: Boolean(statePath),
    version: TELEMETRY_VERSION,
    stateFilename: statePath ? path.basename(statePath) : "",
    debounceMs: resolveDebounceMs(env),
    maxBytes: resolveMaxBytes(env)
  };
}

function emptyState() {
  return {
    version: TELEMETRY_VERSION,
    updatedAt: null,
    sections: {}
  };
}

function normalizePersistedState(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const sections = parsed.sections && typeof parsed.sections === "object" && !Array.isArray(parsed.sections)
    ? parsed.sections
    : {};
  return {
    version: TELEMETRY_VERSION,
    updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : null,
    sections: { ...sections }
  };
}

function readTelemetryStateFile(statePath, options = {}) {
  const safePath = validateTelemetryStatePath(statePath);
  if (!safePath) {
    return { ok: false, found: false, state: null, errorCode: "TELEMETRY_PATH_INVALID" };
  }
  const maxBytes = resolveMaxBytes(options.env || process.env);
  let raw;
  try {
    const stats = fs.statSync(safePath);
    if (!stats.isFile()) {
      return { ok: false, found: false, state: null, errorCode: "TELEMETRY_STATE_NOT_FILE" };
    }
    if (stats.size > maxBytes) {
      return { ok: false, found: true, state: null, errorCode: "TELEMETRY_STATE_TOO_LARGE" };
    }
    raw = fs.readFileSync(safePath, "utf8");
  } catch (error) {
    if (error && error.code === "ENOENT") {
      return { ok: true, found: false, state: null };
    }
    return { ok: false, found: false, state: null, errorCode: "TELEMETRY_STATE_UNREADABLE" };
  }
  try {
    const state = normalizePersistedState(JSON.parse(raw));
    if (!state) {
      return { ok: false, found: true, state: null, errorCode: "TELEMETRY_STATE_CORRUPT" };
    }
    return { ok: true, found: true, state };
  } catch (error) {
    return { ok: false, found: true, state: null, errorCode: "TELEMETRY_STATE_CORRUPT" };
  }
}

function writeTelemetryStateFileAtomic(statePath, state, options = {}) {
  const safePath = validateTelemetryStatePath(statePath);
  if (!safePath) {
    return { ok: false, bytes: 0, errorCode: "TELEMETRY_PATH_INVALID" };
  }
  const maxBytes = resolveMaxBytes(options.env || process.env);
  let serialized;
  try {
    serialized = `${JSON.stringify(state, null, 2)}\n`;
  } catch (error) {
    return { ok: false, bytes: 0, errorCode: "TELEMETRY_STATE_UNSERIALIZABLE" };
  }
  const bytes = Buffer.byteLength(serialized, "utf8");
  if (bytes > maxBytes) {
    return { ok: false, bytes, errorCode: "TELEMETRY_STATE_TOO_LARGE" };
  }
  const tempPath = `${safePath}.${process.pid}.${Date.now()}.tmp`;
  let fd = null;
  try {
    fs.mkdirSync(path.dirname(safePath), { recursive: true });
    fd = fs.openSync(tempPath, "w", 0o600);
    fs.writeSync(fd, serialized, 0, "utf8");
    try {
      fs.fsyncSync(fd);
    } catch (error) {
      /* Some filesystems refuse fsync on tmpfs; rename still publishes. */
    }
    fs.closeSync(fd);
    fd = null;
    try {
      fs.renameSync(tempPath, safePath);
    } catch (error) {
      if (error && (error.code === "EPERM" || error.code === "EEXIST" || error.code === "EACCES")) {
        try {
          fs.rmSync(safePath, { force: true });
        } catch (removeError) {
          /* ignore */
        }
        fs.renameSync(tempPath, safePath);
      } else {
        throw error;
      }
    }
    return { ok: true, bytes };
  } catch (error) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch (closeError) {
        /* ignore */
      }
    }
    try {
      fs.rmSync(tempPath, { force: true });
    } catch (cleanupError) {
      /* ignore */
    }
    return { ok: false, bytes: 0, errorCode: "TELEMETRY_STATE_UNWRITABLE" };
  }
}

function mergeSectionIntoState(state, section, data) {
  const safeSection = String(section || "").trim();
  if (!safeSection) return null;
  const next = state && typeof state === "object"
    ? { ...emptyState(), ...state, sections: { ...(state.sections || {}) } }
    : emptyState();
  next.version = TELEMETRY_VERSION;
  next.updatedAt = new Date().toISOString();
  if (data && typeof data === "object" && !Array.isArray(data)) {
    next.sections[safeSection] = data;
  } else {
    delete next.sections[safeSection];
  }
  return next;
}

function resolveSectionValue(valueOrProvider, options = {}) {
  if (typeof valueOrProvider === "function") {
    try {
      return valueOrProvider(options);
    } catch (error) {
      return undefined;
    }
  }
  return valueOrProvider;
}

function persistTelemetrySectionNow(section, valueOrProvider, options = {}) {
  const env = options.env || process.env;
  const statePath = validateTelemetryStatePath(options.statePath) || resolveTelemetryStatePath(env);
  if (!statePath) {
    return { ok: false, enabled: false, errorCode: "TELEMETRY_PERSISTENCE_DISABLED" };
  }
  const value = resolveSectionValue(valueOrProvider, options);
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, enabled: true, errorCode: "TELEMETRY_SECTION_INVALID" };
  }
  const existing = readTelemetryStateFile(statePath, { env });
  const baseState = existing.ok && existing.state ? existing.state : emptyState();
  const nextState = mergeSectionIntoState(baseState, section, value);
  const writeResult = writeTelemetryStateFileAtomic(statePath, nextState, { env });
  return {
    ok: writeResult.ok === true,
    enabled: true,
    bytes: writeResult.bytes || 0,
    errorCode: writeResult.errorCode || ""
  };
}

function queueTelemetrySectionWrite(section, valueOrProvider, options = {}) {
  if (options.immediate === true) {
    return persistTelemetrySectionNow(section, valueOrProvider, options);
  }
  const env = options.env || process.env;
  const statePath = validateTelemetryStatePath(options.statePath) || resolveTelemetryStatePath(env);
  if (!statePath) {
    return { ok: false, queued: false, enabled: false, errorCode: "TELEMETRY_PERSISTENCE_DISABLED" };
  }
  const safeSection = String(section || "").trim();
  if (!safeSection) {
    return { ok: false, queued: false, enabled: true, errorCode: "TELEMETRY_SECTION_INVALID" };
  }
  let entry = pendingWrites.get(statePath);
  if (!entry) {
    entry = { timer: null, sections: new Map(), env };
    pendingWrites.set(statePath, entry);
  }
  entry.env = env;
  entry.sections.set(safeSection, valueOrProvider);
  if (!entry.timer) {
    const delay = options.debounceMs !== undefined
      ? Math.max(0, Math.min(60000, Number(options.debounceMs) || 0))
      : resolveDebounceMs(env);
    entry.timer = setTimeout(() => {
      try {
        flushTelemetryPersistence({ statePath });
      } catch (error) {
        /* Telemetry persistence must never crash the process. */
      }
    }, delay);
    if (entry.timer && typeof entry.timer.unref === "function") {
      entry.timer.unref();
    }
  }
  return { ok: true, queued: true, enabled: true };
}

function flushTelemetryPersistence(options = {}) {
  const results = [];
  const onlyPath = validateTelemetryStatePath(options.statePath);
  for (const [statePath, entry] of [...pendingWrites.entries()]) {
    if (onlyPath && statePath !== onlyPath) continue;
    if (entry.timer) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    const env = entry.env || process.env;
    const existing = readTelemetryStateFile(statePath, { env });
    let state = existing.ok && existing.state ? existing.state : emptyState();
    let changed = false;
    for (const [section, provider] of entry.sections.entries()) {
      const value = resolveSectionValue(provider, { env, statePath });
      if (value && typeof value === "object" && !Array.isArray(value)) {
        state = mergeSectionIntoState(state, section, value);
        changed = true;
      }
    }
    if (changed) {
      const result = writeTelemetryStateFileAtomic(statePath, state, { env });
      results.push({
        ok: result.ok === true,
        bytes: result.bytes || 0,
        errorCode: result.errorCode || ""
      });
    } else {
      results.push({ ok: true, bytes: 0, skipped: true });
    }
    pendingWrites.delete(statePath);
  }
  const failed = results.filter((item) => item.ok !== true);
  return {
    ok: failed.length === 0,
    flushed: results.length,
    results
  };
}

function clearPendingTelemetryWritesForTesting() {
  for (const entry of pendingWrites.values()) {
    if (entry.timer) clearTimeout(entry.timer);
  }
  pendingWrites.clear();
}

function readPersistedTelemetrySection(section, options = {}) {
  const env = options.env || process.env;
  const statePath = validateTelemetryStatePath(options.statePath) || resolveTelemetryStatePath(env);
  if (!statePath) {
    return { ok: false, enabled: false, found: false, section: null, errorCode: "TELEMETRY_PERSISTENCE_DISABLED" };
  }
  const safeSection = String(section || "").trim();
  if (!safeSection) {
    return { ok: false, enabled: true, found: false, section: null, errorCode: "TELEMETRY_SECTION_INVALID" };
  }
  const fileResult = readTelemetryStateFile(statePath, { env });
  if (!fileResult.ok) {
    return {
      ok: false,
      enabled: true,
      found: fileResult.found === true,
      section: null,
      errorCode: fileResult.errorCode || "TELEMETRY_STATE_UNREADABLE"
    };
  }
  if (!fileResult.found || !fileResult.state) {
    return { ok: true, enabled: true, found: false, section: null };
  }
  const value = fileResult.state.sections[safeSection];
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: true, enabled: true, found: false, section: null };
  }
  return {
    ok: true,
    enabled: true,
    found: true,
    section: value,
    updatedAt: fileResult.state.updatedAt || null
  };
}

module.exports = {
  DEFAULT_DEBOUNCE_MS,
  DEFAULT_MAX_BYTES,
  STATE_FILENAME,
  TELEMETRY_VERSION,
  clearPendingTelemetryWritesForTesting,
  flushTelemetryPersistence,
  getTelemetryPersistenceStatus,
  persistTelemetrySectionNow,
  queueTelemetrySectionWrite,
  readPersistedTelemetrySection,
  readTelemetryStateFile,
  resolveTelemetryStatePath,
  validateTelemetryStatePath,
  writeTelemetryStateFileAtomic
};
