const { randomUUID } = require("crypto");
const { logError, logInfo, logWarn, sanitizeLogValue } = require("../lib/logger");
const { recordHttpRequest } = require("../lib/monitoring");
const { recordServerError } = require("../lib/errorBoundaryStore");
const { resolveClientIp } = require("./rateLimitMiddleware");

function normalizeRequestId(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return randomUUID();
  }
  return raw.slice(0, 120);
}

function attachRequestContext(req, res, next) {
  const requestId = normalizeRequestId(req.headers["x-request-id"]);
  req.requestId = requestId;
  req.requestStartedAt = Date.now();
  res.setHeader("X-Request-Id", requestId);
  next();
}

function buildRequestLogPayload(req, res, durationMs) {
  const statusCode = Number(res.statusCode || 0);
  return sanitizeLogValue({
    event: "http_request",
    requestId: String(req.requestId || ""),
    method: String(req.method || ""),
    path: String(req.originalUrl || req.url || ""),
    statusCode,
    status: statusCode,
    durationMs: Number.isFinite(Number(durationMs)) ? Math.max(0, Math.round(Number(durationMs))) : 0,
    ip: resolveClientIp(req),
    userId: String(req.user && req.user.id ? req.user.id : ""),
    userRole: String(req.user && req.user.role ? req.user.role : "")
  });
}

function requestLogger(req, res, next) {
  const startedAt = Number(req.requestStartedAt || Date.now());
  res.on("finish", () => {
    const payload = buildRequestLogPayload(req, res, Date.now() - startedAt);
    recordHttpRequest(payload);
    // Phase 76: severity follows the outcome so alerting can key off level
    // instead of parsing status codes out of a free-form line.
    const context = { requestId: payload.requestId };
    if (payload.statusCode >= 500) {
      logError(payload.event, payload, context);
      return;
    }
    if (payload.statusCode >= 400) {
      logWarn(payload.event, payload, context);
      return;
    }
    logInfo(payload.event, payload, context);
  });
  next();
}

function errorHandler(error, req, res, next) {
  if (res.headersSent) {
    return next(error);
  }

  const payload = {
    event: "http_error",
    requestId: String(req && req.requestId ? req.requestId : ""),
    method: String(req && req.method ? req.method : ""),
    path: String(req && (req.originalUrl || req.url) ? (req.originalUrl || req.url) : ""),
    errorType: String(error && error.name ? error.name : "Error"),
    errorCode: /^[a-z0-9_-]{1,64}$/i.test(String(error && error.code || ""))
      ? String(error.code)
      : ""
  };

  logError(payload.event, payload, { requestId: payload.requestId });
  // Phase 113: feed the bounded error-boundary store with a redacted event.
  try {
    recordServerError(error, {
      route: payload.path,
      code: payload.errorCode,
      action: payload.method
    });
  } catch (recordError) {}

  const requestId = String(req && req.requestId ? req.requestId : "");
  const status = Number(error && (error.status || error.statusCode)) || 0;
  const type = String(error && error.type ? error.type : "");
  if (type === "entity.too.large" || status === 413) {
    return res.status(413).json({
      message: "Request payload too large",
      requestId
    });
  }
  if (type === "entity.parse.failed" || (status === 400 && error instanceof SyntaxError)) {
    return res.status(400).json({
      message: "Invalid JSON payload",
      requestId
    });
  }
  return res.status(500).json({
    message: "Internal server error",
    requestId
  });
}

module.exports = {
  attachRequestContext,
  buildRequestLogPayload,
  errorHandler,
  normalizeRequestId,
  requestLogger
};
