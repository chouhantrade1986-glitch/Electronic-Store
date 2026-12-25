/* ==========================================================================
   ElectroMart — Phase 113 lightweight client error-boundary telemetry
   --------------------------------------------------------------------------
   Captures uncaught errors, unhandled promise rejections and manual boundary
   reports, scrubs PII/secrets locally, keeps a tiny bounded queue and beacons
   sanitized payloads to `/api/perf/errors` (in-memory server buffer only).
   Never reads cookies/auth headers and never sends query strings, emails,
   phone numbers, tokens or raw URLs.
   ========================================================================== */
(function (global) {
  "use strict";

  var VERSION = "phase113-v1";
  var ENDPOINT = "/api/perf/errors";
  var MAX_PENDING = 20;
  var MAX_MESSAGE_LENGTH = 240;
  var MAX_ROUTE_LENGTH = 120;
  var SUPPORTED_LANGS = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
  var pending = [];
  var installed = false;
  var flushTimer = null;
  var flushing = false;

  function scrubText(value, maxLength) {
    var text = String(value === null || value === undefined ? "" : value);
    text = text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    text = text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]");
    text = text.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[token]");
    text = text.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]");
    text = text.replace(/(?:\+?91[-\s]?)?[6-9]\d{9}\b/g, "[phone]");
    text = text.replace(/\b(token|auth|key|secret|password|passwd|otp|code|email|phone|q|search)=[^&#\s]*/gi, "$1=[redacted]");
    text = text.replace(/https?:\/\/[^\s"'<>]+/gi, function (rawUrl) {
      try {
        var parsed = new URL(rawUrl);
        return parsed.origin + parsed.pathname;
      } catch (error) {
        return "[url]";
      }
    });
    text = text.replace(/\b(?:\d[ -]*?){13,19}\b/g, "[number]");
    text = text.replace(/\s+/g, " ").trim();
    if (!text) return "";
    return text.slice(0, Math.max(1, Number(maxLength) || MAX_MESSAGE_LENGTH));
  }

  function sanitizeMessage(value, maxLength) {
    return scrubText(value, maxLength || MAX_MESSAGE_LENGTH);
  }

  function sanitizeRoute(value) {
    var route = String(value || "/").split("?")[0].split("#")[0].trim();
    route = route.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, "");
    if (route.charAt(0) !== "/") route = "/" + route;
    route = route.replace(/\/{2,}/g, "/");
    route = route.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, ":email");
    route = route.replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, ":token");
    route = route.replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(?=\/|$)/gi, "/:id");
    route = route.replace(/\/\d{2,}(?=\/|$)/g, "/:id");
    route = route.replace(/\/[A-Za-z0-9_-]{24,}(?=\/|$)/g, "/:id");
    if (!route || route.length > MAX_ROUTE_LENGTH) route = route.slice(0, MAX_ROUTE_LENGTH) || "/";
    return route;
  }

  function currentLanguage() {
    try {
      var raw = global.localStorage && (
        global.localStorage.getItem("electromart_lang_v1") ||
        global.localStorage.getItem("electromart_lang")
      );
      var lang = String(raw || "en").trim().toLowerCase();
      return SUPPORTED_LANGS.indexOf(lang) !== -1 ? lang : "en";
    } catch (error) {
      return "en";
    }
  }

  function currentRoute() {
    try {
      if (global.location && global.location.pathname) return sanitizeRoute(global.location.pathname);
    } catch (error) {}
    return "/";
  }

  function normalizeKind(value) {
    var kind = String(value || "").trim().toLowerCase();
    if (kind === "unhandledrejection" || kind === "promise" || kind === "rejection") return "unhandledrejection";
    if (kind === "resource") return "resource";
    if (kind === "boundary") return "boundary";
    if (kind === "server") return "server";
    return "error";
  }

  function normalizeCode(value) {
    var code = String(value || "").trim();
    return /^[A-Za-z0-9_.-]{1,64}$/.test(code) ? code : "";
  }

  function normalizeReport(input, defaults) {
    var source = input && typeof input === "object" ? input : { message: String(input || "") };
    var base = defaults && typeof defaults === "object" ? defaults : {};
    var name = scrubText(source.name || source.errorName || (source.error && source.error.name) || base.name || "Error", 60) || "Error";
    var rawMessage = source.message ||
      source.errorMessage ||
      (typeof source.error === "string" ? source.error : "") ||
      (source.reason && (source.reason.message || source.reason)) ||
      "";
    var message = sanitizeMessage(rawMessage) || "Unknown client error";
    var occurredAt = new Date(source.occurredAt || source.timestamp || Date.now());
    return {
      kind: normalizeKind(source.kind || source.type || source.source || base.kind),
      name: name,
      message: message,
      route: sanitizeRoute(source.route || source.path || base.route || currentRoute()),
      lang: currentLanguage(),
      component: scrubText(source.component || source.boundary || base.component || "", 80),
      action: scrubText(source.action || base.action || "", 80),
      code: normalizeCode(source.code || base.code),
      version: scrubText(source.version || base.version || VERSION, 40) || VERSION,
      occurredAt: Number.isNaN(occurredAt.getTime()) ? new Date().toISOString() : occurredAt.toISOString()
    };
  }

  function record(input, defaults) {
    var report = normalizeReport(input, defaults);
    if (!report) return null;
    pending.push(report);
    while (pending.length > MAX_PENDING) pending.shift();
    scheduleFlush();
    return report;
  }

  function report(errorOrMessage, context) {
    var contextValue = context && typeof context === "object" ? context : {};
    var source = errorOrMessage && typeof errorOrMessage === "object"
      ? {
        name: errorOrMessage.name || contextValue.name,
        message: errorOrMessage.message || String(errorOrMessage || ""),
        kind: contextValue.kind,
        route: contextValue.route,
        component: contextValue.component,
        action: contextValue.action,
        code: errorOrMessage.code || contextValue.code
      }
      : { message: String(errorOrMessage || ""), kind: contextValue.kind || "boundary" };
    return record(source, contextValue);
  }

  function captureBoundary(component, error, action) {
    return report(error, {
      kind: "boundary",
      component: component || "client-boundary",
      action: action || ""
    });
  }

  function scheduleFlush() {
    if (flushTimer || flushing) return;
    if (typeof global.setTimeout !== "function") return;
    try {
      flushTimer = global.setTimeout(function () {
        flushTimer = null;
        flush();
      }, 600);
    } catch (error) {
      flushTimer = null;
    }
  }

  function flush() {
    if (flushing || !pending.length || typeof global.fetch !== "function") {
      return Promise.resolve(0);
    }
    if (global.navigator && global.navigator.onLine === false) {
      return Promise.resolve(0);
    }
    flushing = true;
    var batch = pending.slice(0, MAX_PENDING);
    pending = pending.slice(batch.length);
    return Promise.resolve()
      .then(function () {
        return global.fetch(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ errors: batch, version: VERSION }),
          keepalive: true,
          credentials: "omit"
        });
      })
      .then(function (response) {
        flushing = false;
        if (!response || !response.ok) {
          pending = batch.concat(pending).slice(-MAX_PENDING);
          return 0;
        }
        return batch.length;
      })
      .catch(function () {
        flushing = false;
        pending = batch.concat(pending).slice(-MAX_PENDING);
        return 0;
      });
  }

  function install() {
    if (installed) return api;
    installed = true;
    if (typeof global.addEventListener === "function") {
      global.addEventListener("error", function (event) {
        var target = event && event.target;
        if (target && target !== global && (target.tagName === "SCRIPT" || target.tagName === "LINK" || target.tagName === "IMG")) {
          report("Resource failed to load: " + String(target.tagName || ""), {
            kind: "resource",
            component: target.tagName || "resource",
            route: currentRoute()
          });
          return;
        }
        var error = event && (event.error || event.message);
        if (!error) return;
        record({
          kind: "error",
          name: error && error.name ? error.name : "Error",
          message: error && error.message ? error.message : String(error),
          component: "window-error",
          route: currentRoute()
        });
      });
      global.addEventListener("unhandledrejection", function (event) {
        var reason = event && event.reason;
        record({
          kind: "unhandledrejection",
          name: reason && reason.name ? reason.name : "UnhandledRejection",
          message: reason && reason.message ? reason.message : String(reason || "Unhandled promise rejection"),
          component: "promise-boundary",
          route: currentRoute()
        });
      });
    }
    return api;
  }

  function getPending() {
    return pending.slice();
  }

  function clear() {
    pending = [];
  }

  var api = {
    VERSION: VERSION,
    ENDPOINT: ENDPOINT,
    MAX_PENDING: MAX_PENDING,
    sanitizeMessage: sanitizeMessage,
    sanitizeRoute: sanitizeRoute,
    normalizeReport: normalizeReport,
    record: record,
    report: report,
    captureBoundary: captureBoundary,
    flush: flush,
    install: install,
    getPending: getPending,
    clear: clear
  };

  global.EMErrorBoundary = api;
  if (!global.EMErrorBoundaryNoAutoInstall) {
    install();
  }
})(typeof window !== "undefined" ? window : this);
