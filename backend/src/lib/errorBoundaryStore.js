/* ==========================================================================
   ElectroMart - Phase 113 lightweight error-boundary telemetry store
   --------------------------------------------------------------------------
   Bounded in-memory ring buffer for client runtime errors and Express error
   boundary events. Stores no database rows, cookies, IP addresses, auth
   headers, query strings or raw request/response bodies. Every free-form
   message is redacted and truncated before it enters memory.
   ========================================================================== */
"use strict";

const crypto = require("crypto");
const {
  queueTelemetrySectionWrite,
  readPersistedTelemetrySection,
  persistTelemetrySectionNow
} = require("./telemetryPersistence");

const TELEMETRY_SECTION = "errorReports";
const MAX_REPORTS = 300;
const MAX_BATCH = 25;
const MAX_MESSAGE_LENGTH = 240;
const MAX_ROUTE_LENGTH = 120;
const SUPPORTED_LANGS = Object.freeze(["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"]);
const SUPPORTED_KINDS = Object.freeze(["error", "unhandledrejection", "boundary", "resource", "server"]);

const REPORTS = [];

function normalizeKind(value) {
  const kind = String(value || "").trim().toLowerCase();
  if (SUPPORTED_KINDS.includes(kind)) return kind;
  if (kind === "promise" || kind === "rejection") return "unhandledrejection";
  if (kind === "window" || kind === "client" || kind === "exception") return "error";
  if (kind === "express" || kind === "http") return "server";
  return "error";
}

function normalizeLanguage(value) {
  const lang = String(value || "en").trim().toLowerCase();
  return SUPPORTED_LANGS.includes(lang) ? lang : "en";
}

function normalizeRoute(value) {
  let route = String(value || "/").split("?")[0].split("#")[0].trim();
  route = route.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, "");
  if (!route.startsWith("/")) route = `/${route}`;
  route = route.replace(/\/{2,}/g, "/");
  route = route.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ":email");
  route = route.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, ":token");
  route = route.replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?=\/|$)/gi, "/:id");
  route = route.replace(/\/\d{2,}(?=\/|$)/g, "/:id");
  route = route.replace(/\/[A-Za-z0-9_-]{24,}(?=\/|$)/g, "/:id");
  if (!route || route.length > MAX_ROUTE_LENGTH) route = route.slice(0, MAX_ROUTE_LENGTH) || "/";
  return route;
}

function scrubSensitiveText(value, maxLength = MAX_MESSAGE_LENGTH) {
  let text = String(value === null || value === undefined ? "" : value);
  text = text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]");
  text = text.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[token]");
  text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]");
  text = text.replace(/(?:\+?91[-\s]?)?[6-9]\d{9}\b/g, "[phone]");
  text = text.replace(/\b(token|auth|key|secret|password|passwd|otp|code|email|phone|q|search)=[^&#\s]*/gi, "$1=[redacted]");
  text = text.replace(/https?:\/\/[^\s"'<>]+/gi, (rawUrl) => {
    try {
      const parsed = new URL(rawUrl);
      return `${parsed.origin}${parsed.pathname}`;
    } catch (error) {
      return "[url]";
    }
  });
  text = text.replace(/\b(?:\d[ -]*?){13,19}\b/g, "[number]");
  text = text.replace(/\s+/g, " ").trim();
  if (!text) return "";
  return text.slice(0, Math.max(1, Number(maxLength) || MAX_MESSAGE_LENGTH));
}

function normalizeCode(value) {
  const code = String(value || "").trim();
  return /^[A-Za-z0-9_.-]{1,64}$/.test(code) ? code : "";
}

function normalizeVersion(value) {
  return scrubSensitiveText(value || "phase113-v1", 40) || "phase113-v1";
}

function buildFingerprint(parts) {
  return crypto
    .createHash("sha256")
    .update([parts.kind, parts.route, parts.name, parts.message].join("|"))
    .digest("hex")
    .slice(0, 16);
}

function normalizeErrorReport(input, defaults = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const source = input;
  const base = defaults && typeof defaults === "object" ? defaults : {};
  const nameSource = source.name || source.errorName || (source.error && source.error.name) || base.name || "Error";
  const rawMessage = source.message
    || source.errorMessage
    || (typeof source.error === "string" ? source.error : "")
    || (source.reason && (source.reason.message || source.reason))
    || "";
  const message = scrubSensitiveText(rawMessage, MAX_MESSAGE_LENGTH) || "Unknown client error";
  const kind = normalizeKind(source.kind || source.type || source.source || base.kind);
  const route = normalizeRoute(source.route || source.path || base.route || "/");
  const report = {
    kind,
    name: scrubSensitiveText(nameSource, 60) || "Error",
    message,
    route,
    lang: normalizeLanguage(source.lang || base.lang),
    component: scrubSensitiveText(source.component || source.boundary || base.component || "", 80),
    action: scrubSensitiveText(source.action || base.action || "", 80),
    code: normalizeCode(source.code || base.code),
    version: normalizeVersion(source.version || base.version || "phase113-v1"),
    occurredAt: (() => {
      const parsed = new Date(source.occurredAt || source.timestamp || Date.now());
      return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
    })(),
    receivedAt: new Date().toISOString()
  };
  report.fingerprint = buildFingerprint(report);
  return report;
}

function normalizeErrorBatch(payload) {
  const body = payload && typeof payload === "object" ? payload : {};
  const list = Array.isArray(body)
    ? body
    : (Array.isArray(body.errors) ? body.errors : (Array.isArray(body.reports) ? body.reports : (Array.isArray(body.items) ? body.items : [])));
  const defaults = {
    route: body.route,
    lang: body.lang,
    version: body.version,
    kind: body.kind,
    component: body.component
  };
  const reports = [];
  for (const item of list.slice(0, MAX_BATCH)) {
    const normalized = normalizeErrorReport(item, defaults);
    if (normalized) reports.push(normalized);
  }
  return reports;
}

function recordErrorReports(reports) {
  const input = Array.isArray(reports) ? reports : [reports];
  const accepted = [];
  for (const report of input) {
    const normalized = normalizeErrorReport(report);
    if (!normalized) continue;
    REPORTS.push(normalized);
    accepted.push(normalized);
  }
  while (REPORTS.length > MAX_REPORTS) REPORTS.shift();
  if (accepted.length > 0) scheduleErrorBoundaryPersistence();
  return accepted;
}

function buildErrorPersistenceSnapshot() {
  return {
    version: "phase123-v1",
    reports: REPORTS.slice(-MAX_REPORTS).map((report) => ({
      kind: report.kind,
      name: report.name,
      message: report.message,
      route: report.route,
      lang: report.lang,
      component: report.component,
      action: report.action,
      code: report.code,
      version: report.version,
      occurredAt: report.occurredAt,
      receivedAt: report.receivedAt
    }))
  };
}

function scheduleErrorBoundaryPersistence(options = {}) {
  return queueTelemetrySectionWrite(TELEMETRY_SECTION, buildErrorPersistenceSnapshot, options);
}

function persistErrorBoundaryState(options = {}) {
  return persistTelemetrySectionNow(TELEMETRY_SECTION, buildErrorPersistenceSnapshot, options);
}

function restoreErrorBoundaryState(options = {}) {
  const result = readPersistedTelemetrySection(TELEMETRY_SECTION, options);
  if (!result.ok || !result.found || !result.section) {
    return {
      restored: 0,
      errorCode: result.errorCode || ""
    };
  }
  const persisted = Array.isArray(result.section.reports) ? result.section.reports.slice(-MAX_REPORTS) : [];
  if (!persisted.length) {
    return { restored: 0, errorCode: "" };
  }
  REPORTS.length = 0;
  let restored = 0;
  for (const report of persisted) {
    const normalized = normalizeErrorReport(report);
    if (!normalized) continue;
    if (report && typeof report.receivedAt === "string") {
      const received = new Date(report.receivedAt);
      if (!Number.isNaN(received.getTime())) normalized.receivedAt = received.toISOString();
    }
    REPORTS.push(normalized);
    restored += 1;
  }
  while (REPORTS.length > MAX_REPORTS) REPORTS.shift();
  return { restored, errorCode: "" };
}

function recordServerError(error, context = {}) {
  const source = error && typeof error === "object" ? error : { message: String(error || "") };
  const report = normalizeErrorReport({
    kind: "server",
    name: source.name || "ServerError",
    message: source.message || "Unhandled server error",
    code: source.code || context.code || "",
    route: context.route || context.path || "/",
    component: context.component || "express-error-boundary",
    action: context.action || "",
    version: context.version || "server",
    occurredAt: context.occurredAt || new Date().toISOString()
  });
  if (!report) return null;
  const accepted = recordErrorReports([report]);
  return accepted[0] || null;
}

function getRecentErrors(limit = 20) {
  const max = Math.max(1, Math.min(MAX_REPORTS, Number(limit) || 20));
  return REPORTS.slice(-max).reverse().map((item) => ({ ...item }));
}

function buildErrorSummary(options = {}) {
  const limit = Math.max(1, Math.min(50, Number(options.limit) || 10));
  const groups = new Map();
  const countsByKind = {};
  const countsByRoute = {};
  REPORTS.forEach((report) => {
    countsByKind[report.kind] = (countsByKind[report.kind] || 0) + 1;
    countsByRoute[report.route] = (countsByRoute[report.route] || 0) + 1;
    const existing = groups.get(report.fingerprint);
    if (!existing) {
      groups.set(report.fingerprint, {
        fingerprint: report.fingerprint,
        kind: report.kind,
        name: report.name,
        message: report.message,
        route: report.route,
        component: report.component,
        count: 1,
        firstSeenAt: report.occurredAt,
        lastSeenAt: report.occurredAt
      });
      return;
    }
    existing.count += 1;
    if (report.occurredAt < existing.firstSeenAt) existing.firstSeenAt = report.occurredAt;
    if (report.occurredAt > existing.lastSeenAt) existing.lastSeenAt = report.occurredAt;
  });
  const topIssues = Array.from(groups.values())
    .sort((left, right) => right.count - left.count || String(right.lastSeenAt).localeCompare(String(left.lastSeenAt)))
    .slice(0, limit);
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    totalReports: REPORTS.length,
    maxReports: MAX_REPORTS,
    uniqueIssues: groups.size,
    countsByKind,
    countsByRoute,
    topIssues,
    recent: getRecentErrors(limit)
  };
}

function resetErrorReports() {
  REPORTS.length = 0;
}

module.exports = {
  MAX_REPORTS,
  MAX_BATCH,
  MAX_MESSAGE_LENGTH,
  SUPPORTED_LANGS,
  SUPPORTED_KINDS,
  buildErrorPersistenceSnapshot,
  buildErrorSummary,
  buildFingerprint,
  getRecentErrors,
  normalizeErrorBatch,
  normalizeErrorReport,
  normalizeKind,
  normalizeLanguage,
  normalizeRoute,
  persistErrorBoundaryState,
  recordErrorReports,
  recordServerError,
  resetErrorReports,
  restoreErrorBoundaryState,
  scheduleErrorBoundaryPersistence,
  scrubSensitiveText
};
