const {
  queueTelemetrySectionWrite,
  readPersistedTelemetrySection
} = require("./telemetryPersistence");

const PROCESS_STARTED_AT_MS = Date.now();
const PROCESS_STARTED_AT = new Date(PROCESS_STARTED_AT_MS).toISOString();
const REQUEST_WINDOW_MS = 5 * 60 * 1000;
const TELEMETRY_SECTION = "monitoring";
const MAX_PERSISTED_MAP_ENTRIES = 50;

const state = {
  totalRequests: 0,
  totalErrors: 0,
  totalDurationMs: 0,
  maxDurationMs: 0,
  statusCodeCounts: new Map(),
  routeCounts: new Map(),
  recentRequestTimestamps: [],
  recentErrorTimestamps: []
};

function isLikelyIdToken(value) {
  const token = String(value || "").trim();
  if (!token) {
    return false;
  }
  if (/^\d+$/.test(token)) {
    return true;
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token)) {
    return true;
  }
  if (token.length >= 16 && /^[a-z0-9_-]+$/i.test(token)) {
    return true;
  }
  return false;
}

function normalizeRoutePath(value) {
  const source = String(value || "").split("?")[0].trim();
  if (!source) {
    return "/";
  }
  const normalized = source
    .split("/")
    .map((segment) => {
      const token = String(segment || "").trim();
      if (!token) {
        return "";
      }
      return isLikelyIdToken(token) ? ":id" : token;
    })
    .join("/");
  return normalized.startsWith("/") ? normalized : `/${normalized}`;
}

function purgeOldSamples(samples, nowMs) {
  const cutoff = nowMs - REQUEST_WINDOW_MS;
  while (samples.length > 0 && samples[0] < cutoff) {
    samples.shift();
  }
}

function incrementCount(map, key) {
  const normalizedKey = String(key || "").trim() || "unknown";
  map.set(normalizedKey, Number(map.get(normalizedKey) || 0) + 1);
}

function mapToObject(map, limit = 50) {
  return [...map.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .slice(0, limit)
    .reduce((accumulator, [key, count]) => {
      accumulator[key] = count;
      return accumulator;
    }, {});
}

function countSince(samples, cutoffMs) {
  let count = 0;
  for (let index = samples.length - 1; index >= 0; index -= 1) {
    if (samples[index] < cutoffMs) {
      break;
    }
    count += 1;
  }
  return count;
}

function recordHttpRequest(payload = {}) {
  const nowMs = Date.now();
  const method = String(payload.method || "GET").trim().toUpperCase() || "GET";
  const route = normalizeRoutePath(payload.path);
  const routeKey = `${method} ${route}`;
  const statusCode = Number(payload.statusCode || 0);
  const durationMs = Math.max(0, Number(payload.durationMs || 0));

  state.totalRequests += 1;
  state.totalDurationMs += durationMs;
  state.maxDurationMs = Math.max(state.maxDurationMs, durationMs);
  incrementCount(state.routeCounts, routeKey);
  incrementCount(state.statusCodeCounts, Number.isFinite(statusCode) && statusCode > 0 ? String(statusCode) : "unknown");

  state.recentRequestTimestamps.push(nowMs);
  purgeOldSamples(state.recentRequestTimestamps, nowMs);

  if (statusCode >= 500 || statusCode === 0) {
    state.totalErrors += 1;
    state.recentErrorTimestamps.push(nowMs);
    purgeOldSamples(state.recentErrorTimestamps, nowMs);
  } else {
    purgeOldSamples(state.recentErrorTimestamps, nowMs);
  }
  scheduleMetricsPersistence();
}

function buildMetricsPersistenceSnapshot() {
  return {
    version: "phase123-v1",
    totalRequests: Math.max(0, Math.floor(state.totalRequests)),
    totalErrors: Math.max(0, Math.floor(state.totalErrors)),
    totalDurationMs: Math.max(0, Number(state.totalDurationMs) || 0),
    maxDurationMs: Math.max(0, Number(state.maxDurationMs) || 0),
    statusCodeCounts: mapToObject(state.statusCodeCounts, MAX_PERSISTED_MAP_ENTRIES),
    routeCounts: mapToObject(state.routeCounts, MAX_PERSISTED_MAP_ENTRIES)
  };
}

function scheduleMetricsPersistence(options = {}) {
  return queueTelemetrySectionWrite(TELEMETRY_SECTION, buildMetricsPersistenceSnapshot, options);
}

function persistMetricsState(options = {}) {
  return scheduleMetricsPersistence({ ...options, immediate: options.immediate !== false });
}

function toBoundedCounter(value, max = 1_000_000_000) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;
  return Math.min(Math.floor(numeric), max);
}

function normalizePersistedRouteKey(key) {
  const raw = String(key || "").trim();
  const separator = raw.indexOf(" ");
  if (separator <= 0) return "";
  const method = raw.slice(0, separator).trim().toUpperCase();
  if (!/^[A-Z]{1,10}$/.test(method)) return "";
  const route = normalizeRoutePath(raw.slice(separator + 1));
  return `${method} ${route}`;
}

function restoreMetricsState(options = {}) {
  const result = readPersistedTelemetrySection(TELEMETRY_SECTION, options);
  if (!result.ok || !result.found || !result.section) {
    return {
      restored: false,
      records: 0,
      errorCode: result.errorCode || ""
    };
  }
  const source = result.section;
  state.totalRequests = toBoundedCounter(source.totalRequests);
  state.totalErrors = Math.min(state.totalRequests, toBoundedCounter(source.totalErrors));
  state.totalDurationMs = Number.isFinite(Number(source.totalDurationMs)) && Number(source.totalDurationMs) > 0
    ? Number(source.totalDurationMs)
    : 0;
  state.maxDurationMs = Number.isFinite(Number(source.maxDurationMs)) && Number(source.maxDurationMs) > 0
    ? Number(source.maxDurationMs)
    : 0;
  state.statusCodeCounts.clear();
  state.routeCounts.clear();
  const statusSource = source.statusCodeCounts && typeof source.statusCodeCounts === "object" ? source.statusCodeCounts : {};
  Object.entries(statusSource).slice(0, MAX_PERSISTED_MAP_ENTRIES).forEach(([statusKey, count]) => {
    const key = String(statusKey || "").trim();
    if (!/^(?:\d{3}|unknown)$/.test(key)) return;
    const safeCount = toBoundedCounter(count);
    if (safeCount > 0) state.statusCodeCounts.set(key, safeCount);
  });
  const routeSource = source.routeCounts && typeof source.routeCounts === "object" ? source.routeCounts : {};
  Object.entries(routeSource).slice(0, MAX_PERSISTED_MAP_ENTRIES).forEach(([routeKey, count]) => {
    const normalizedKey = normalizePersistedRouteKey(routeKey);
    if (!normalizedKey) return;
    const safeCount = toBoundedCounter(count);
    if (safeCount > 0) state.routeCounts.set(normalizedKey, safeCount);
  });
  return {
    restored: true,
    records: state.totalRequests,
    errorCode: ""
  };
}

function getMetricsSnapshot() {
  const nowMs = Date.now();
  purgeOldSamples(state.recentRequestTimestamps, nowMs);
  purgeOldSamples(state.recentErrorTimestamps, nowMs);

  const requestsLastMinute = countSince(state.recentRequestTimestamps, nowMs - 60 * 1000);
  const requestsLastFiveMinutes = state.recentRequestTimestamps.length;
  const errorsLastFiveMinutes = state.recentErrorTimestamps.length;
  const avgDurationMs = state.totalRequests > 0
    ? Number((state.totalDurationMs / state.totalRequests).toFixed(2))
    : 0;
  const errorRateLastFiveMinutes = requestsLastFiveMinutes > 0
    ? Number(((errorsLastFiveMinutes / requestsLastFiveMinutes) * 100).toFixed(2))
    : 0;

  return {
    generatedAt: new Date(nowMs).toISOString(),
    process: {
      startedAt: PROCESS_STARTED_AT,
      uptimeSeconds: Math.max(0, Math.round(Number(process.uptime()) || 0)),
      pid: process.pid,
      memory: process.memoryUsage()
    },
    requests: {
      total: state.totalRequests,
      errors: state.totalErrors,
      lastMinute: requestsLastMinute,
      lastFiveMinutes: requestsLastFiveMinutes,
      perMinuteAverageLastFiveMinutes: Number((requestsLastFiveMinutes / 5).toFixed(2)),
      errorRateLastFiveMinutes,
      duration: {
        averageMs: avgDurationMs,
        maxMs: Number(state.maxDurationMs.toFixed(2))
      }
    },
    breakdown: {
      statusCodes: mapToObject(state.statusCodeCounts),
      topRoutes: mapToObject(state.routeCounts, 25)
    }
  };
}

function resetMonitoringStateForTesting() {
  state.totalRequests = 0;
  state.totalErrors = 0;
  state.totalDurationMs = 0;
  state.maxDurationMs = 0;
  state.statusCodeCounts.clear();
  state.routeCounts.clear();
  state.recentRequestTimestamps.length = 0;
  state.recentErrorTimestamps.length = 0;
}

module.exports = {
  buildMetricsPersistenceSnapshot,
  getMetricsSnapshot,
  normalizeRoutePath,
  persistMetricsState,
  recordHttpRequest,
  resetMonitoringStateForTesting,
  restoreMetricsState,
  scheduleMetricsPersistence
};
