/* ==========================================================================
   ElectroMart — sliding-window rate limiting (Phase 80)
   --------------------------------------------------------------------------
   Critical surfaces get their own per-IP budget so no single caller can brute
   force OTPs, spam checkout, or scrape the catalogue:

     auth     ->  10 requests / 15 minutes / IP   (/api/auth/*)
     checkout ->  20 requests / 10 minutes / IP   (/api/orders*, /api/payments*)
     general  -> 120 requests / 1 minute / IP     (/api/*)

   Design:
     • True sliding window: only requests inside the last `windowMs` count, so
       a burst at the end of one window cannot double the effective rate.
     • Key = scope + client IP (+ endpoint bucket), so a blocked OTP flood does
       not lock the same shopper out of browsing.
     • The store is an injectable interface (`hit(key, options)`); swap in a
       Redis-backed store in a multi-instance deployment and the limits stay
       globally consistent. The default in-memory store is bounded.
     • Violations are appended to `securityAuditLog` with only the pathway,
       scope and timing — never a password, OTP, token or request body.
   ========================================================================== */
"use strict";

const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { recordSecurityAuditEvent } = require("../lib/adminSecurity");
const { resolveClientIp } = require("./rateLimitMiddleware");

const RATE_LIMIT_PROFILES = Object.freeze({
  auth: Object.freeze({ windowMs: 15 * 60 * 1000, max: 10, label: "auth" }),
  checkout: Object.freeze({ windowMs: 10 * 60 * 1000, max: 20, label: "checkout" }),
  onboarding: Object.freeze({ windowMs: 15 * 60 * 1000, max: 5, label: "onboarding" }),
  telemetry: Object.freeze({ windowMs: 60 * 1000, max: 30, label: "telemetry" }),
  general: Object.freeze({ windowMs: 60 * 1000, max: 120, label: "general" })
});

const RATE_LIMIT_CODE = "RATE_LIMIT_EXCEEDED";
const RATE_LIMIT_MESSAGE = "Too many requests. Please try again later.";
const MIN_TRACKED_KEYS = 100;
const DEFAULT_TRACKED_KEYS = 10_000;
const MAX_TRACKED_KEYS = 50_000;

function clampTrackedKeys(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return DEFAULT_TRACKED_KEYS;
  }
  return Math.min(MAX_TRACKED_KEYS, Math.max(MIN_TRACKED_KEYS, Math.floor(parsed)));
}

/**
 * In-process sliding-window store. Bounded so a spoofed IP flood cannot grow
 * memory without limit; the oldest key is evicted when the cap is reached.
 */
class SlidingWindowStore {
  constructor(options = {}) {
    this.buckets = new Map();
    this.maxKeys = clampTrackedKeys(options.maxKeys);
  }

  hit(key, options = {}) {
    const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
    const windowMs = Math.max(1000, Number(options.windowMs || 60_000));
    const max = Math.max(1, Number(options.max || 1));
    const cutoff = now - windowMs;

    let timestamps = this.buckets.get(key) || [];
    let firstActive = 0;
    while (firstActive < timestamps.length && timestamps[firstActive] <= cutoff) {
      firstActive += 1;
    }
    if (firstActive > 0) {
      timestamps = timestamps.slice(firstActive);
    }

    if (timestamps.length >= max) {
      const resetAt = timestamps[0] + windowMs;
      this.buckets.set(key, timestamps);
      return {
        allowed: false,
        limit: max,
        remaining: 0,
        resetAt,
        retryAfterMs: Math.max(0, resetAt - now)
      };
    }

    timestamps.push(now);
    this.buckets.set(key, timestamps);
    if (this.buckets.size > this.maxKeys) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey !== undefined && oldestKey !== key) {
        this.buckets.delete(oldestKey);
      }
    }
    return {
      allowed: true,
      limit: max,
      remaining: Math.max(0, max - timestamps.length),
      resetAt: timestamps[0] + windowMs,
      retryAfterMs: 0
    };
  }

  size() {
    return this.buckets.size;
  }

  reset() {
    this.buckets.clear();
  }
}

const sharedStore = new SlidingWindowStore();

function resolveEndpointBucket(req) {
  const baseUrl = String((req && req.baseUrl) || "").trim().toLowerCase();
  if (baseUrl) {
    const baseSegments = baseUrl.split("/").filter(Boolean);
    if (baseSegments[0] === "api" && baseSegments[1] === "auth") {
      const originalPath = String((req && (req.originalUrl || req.path)) || "/")
        .split(/[?#]/, 1)[0]
        .toLowerCase();
      const endpoint = originalPath.split("/").filter(Boolean)[baseSegments.length];
      if (endpoint) {
        return `${baseUrl}/${endpoint.replace(/[^a-z0-9_-]/g, "")}`;
      }
    }
    return baseUrl.replace(/[^a-z0-9/_-]/g, "").slice(0, 80) || "/api";
  }
  const path = String((req && req.path) || "/").trim().toLowerCase();
  const segments = path.split("/").filter(Boolean).slice(0, 2);
  return segments.length ? `/${segments.join("/")}` : "/";
}

function defaultKeyGenerator(req) {
  return `${resolveClientIp(req)}|${resolveEndpointBucket(req)}`;
}

function buildAuditEvent(req, details = {}) {
  const headers = (req && req.headers) || {};
  const clientIp = resolveClientIp(req);
  return {
    eventKey: "rate_limit_exceeded",
    outcome: "blocked",
    actorId: String((req && req.user && req.user.id) || ""),
    // Deliberately excludes email, body, tokens, OTPs and query strings.
    ip: clientIp,
    userAgent: String(headers["user-agent"] || "").slice(0, 300),
    requestId: String(
      (req && req.requestId)
      || (req && typeof req.get === "function" ? req.get("x-request-id") : "")
      || ""
    ),
    detail: [
      `scope=${String(details.namespace || "api")}`,
      `path=${String((req && req.path) || "").slice(0, 120) || "/"}`,
      `limit=${Number(details.max || 0)}/${Math.max(1, Math.round(Number(details.windowMs || 0) / 1000))}s`
    ].join(" ")
  };
}

function defaultAuditLogger(event) {
  // Serialise with every other datastore mutation; a lost audit row is worse
  // than a slightly delayed one, but a failed audit must never break the 429.
  Promise.resolve()
    .then(() => withWriteLock(async () => {
      const db = readDb();
      recordSecurityAuditEvent(db, event);
      writeDb(db);
    }))
    .catch(() => {});
}

/**
 * Builds a rate-limit middleware.
 *
 * @param {object} options
 * @param {"auth"|"checkout"|"general"} [options.profile] preset budget
 * @param {number} [options.windowMs] override window
 * @param {number} [options.max] override request budget
 * @param {string} [options.namespace] key namespace (defaults to the profile)
 * @param {object} [options.store] sliding-window store (`hit` + `reset`)
 * @param {function} [options.keyGenerator] custom client key
 * @param {function|false} [options.audit] violation logger; `false` disables it
 */
function createRateLimiter(options = {}) {
  const preset = RATE_LIMIT_PROFILES[options.profile] || null;
  const windowMs = Math.max(1000, Number(options.windowMs || (preset && preset.windowMs) || 60_000));
  const max = Math.max(1, Number(options.max || (preset && preset.max) || 10));
  const namespace = String(options.namespace || (preset ? `api-${preset.label}` : "api")).trim() || "api";
  const store = options.store && typeof options.store.hit === "function"
    ? options.store
    : sharedStore;
  const keyGenerator = typeof options.keyGenerator === "function"
    ? options.keyGenerator
    : defaultKeyGenerator;
  const audit = options.audit === false
    ? null
    : typeof options.audit === "function"
      ? options.audit
      : defaultAuditLogger;
  const auditedWindows = new Map();

  const middleware = function rateLimiter(req, res, next) {
    const now = Date.now();
    const clientKey = String(keyGenerator(req) || "").trim() || resolveClientIp(req);
    const storeKey = `${namespace}:${clientKey}`;
    const result = store.hit(storeKey, { windowMs, max, now });

    res.setHeader("X-RateLimit-Limit", String(result.limit));
    res.setHeader("X-RateLimit-Remaining", String(result.remaining));
    res.setHeader("X-RateLimit-Reset", String(Math.ceil(result.resetAt / 1000)));
    res.setHeader("X-RateLimit-Policy", `${result.limit};w=${Math.max(1, Math.floor(windowMs / 1000))}`);
    res.setHeader("X-RateLimit-Scope", namespace);

    if (result.allowed) {
      return next();
    }

    const retryAfterSeconds = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
    res.setHeader("Retry-After", String(retryAfterSeconds));

    // Only one audit entry per blocked window per key, so an attacker cannot
    // amplify disk writes by hammering the same endpoint.
    if (audit && auditedWindows.get(storeKey) !== result.resetAt) {
      auditedWindows.set(storeKey, result.resetAt);
      if (auditedWindows.size > 5_000) {
        auditedWindows.delete(auditedWindows.keys().next().value);
      }
      try {
        audit(buildAuditEvent(req, { namespace, max, windowMs }));
      } catch (error) {
        // Never fail the response because the audit sink failed.
      }
    }

    return res.status(429).json({
      code: RATE_LIMIT_CODE,
      message: RATE_LIMIT_MESSAGE,
      retryAfterSeconds
    });
  };

  middleware._store = store;
  middleware._options = { windowMs, max, namespace };
  return middleware;
}

module.exports = {
  RATE_LIMIT_CODE,
  RATE_LIMIT_MESSAGE,
  RATE_LIMIT_PROFILES,
  SlidingWindowStore,
  buildAuditEvent,
  createRateLimiter,
  defaultKeyGenerator,
  resetRateLimitStore: () => sharedStore.reset(),
  resolveEndpointBucket
};
