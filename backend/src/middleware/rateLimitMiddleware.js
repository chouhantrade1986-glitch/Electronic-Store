const { isIP } = require("net");

const DEFAULT_TRUST_PROXY_HOPS = 1;
const MAX_TRUST_PROXY_HOPS = 5;
const MIN_MEMORY_RATE_LIMIT_KEYS = 100;
const DEFAULT_MEMORY_RATE_LIMIT_KEYS = 10_000;
const MAX_MEMORY_RATE_LIMIT_KEYS = 50_000;
const MAX_FORWARDED_HEADER_LENGTH = 2048;

function clampInteger(value, min, max, fallback) {
  if (value === "" || value === null || value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const rounded = Math.floor(parsed);
  if (rounded < 0) return fallback;
  return Math.min(max, Math.max(min, rounded));
}

function resolveTrustProxyHops(env = process.env) {
  const raw = env && typeof env === "object" ? env.TRUST_PROXY_HOPS : undefined;
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return DEFAULT_TRUST_PROXY_HOPS;
  }
  const parsed = Number(String(raw).trim());
  if (!Number.isFinite(parsed) || parsed < 0) {
    return DEFAULT_TRUST_PROXY_HOPS;
  }
  return Math.min(MAX_TRUST_PROXY_HOPS, Math.max(0, Math.floor(parsed)));
}

function normalizeIp(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const withoutPrefix = raw.startsWith("::ffff:") ? raw.slice("::ffff:".length) : raw;
  return isIP(withoutPrefix) ? withoutPrefix : "";
}

function resolveRequestTrustProxyHops(req, options = {}) {
  if (options && options.trustedProxyHops !== undefined) {
    return clampInteger(options.trustedProxyHops, 0, MAX_TRUST_PROXY_HOPS, DEFAULT_TRUST_PROXY_HOPS);
  }
  if (req && req.app && typeof req.app.get === "function") {
    try {
      const configured = req.app.get("trust proxy");
      if (typeof configured === "number") {
        return clampInteger(configured, 0, MAX_TRUST_PROXY_HOPS, DEFAULT_TRUST_PROXY_HOPS);
      }
    } catch (error) {
      // Fall through to the bounded default.
    }
  }
  return DEFAULT_TRUST_PROXY_HOPS;
}

function resolveBoundedForwardedIp(req, hops) {
  if (!hops || hops <= 0) return "";
  const raw = req && req.headers && req.headers["x-forwarded-for"]
    ? String(req.headers["x-forwarded-for"])
    : "";
  if (!raw || raw.length > MAX_FORWARDED_HEADER_LENGTH) return "";
  const entries = raw
    .split(",")
    .map((entry) => normalizeIp(entry))
    .filter(Boolean);
  if (!entries.length) return "";
  const index = Math.max(0, entries.length - Math.max(1, hops));
  return entries[index];
}

function resolveClientIp(req, options = {}) {
  const hops = resolveRequestTrustProxyHops(req, options);
  const forwardedIp = resolveBoundedForwardedIp(req, hops);
  if (forwardedIp) return forwardedIp;

  const socketIp = normalizeIp(req && req.socket && req.socket.remoteAddress)
    || normalizeIp(req && req.connection && req.connection.remoteAddress);
  const requestIp = normalizeIp(req && req.ip);
  if (socketIp) return socketIp;
  if (requestIp) return requestIp;
  return "unknown";
}

function normalizeRetryAfterSeconds(ms) {
  const value = Math.ceil(Math.max(0, Number(ms || 0)) / 1000);
  return Number.isFinite(value) ? value : 0;
}

function resolveMaxKeys(options = {}) {
  return clampInteger(
    options.maxKeys,
    MIN_MEMORY_RATE_LIMIT_KEYS,
    MAX_MEMORY_RATE_LIMIT_KEYS,
    DEFAULT_MEMORY_RATE_LIMIT_KEYS
  );
}

function enforceStoreCapacity(store, maxKeys, now, incomingKey) {
  if (store.size < maxKeys) return;
  if (store.has(incomingKey)) return;
  for (const [key, value] of store.entries()) {
    if (!value || value.resetAt <= now) {
      store.delete(key);
    }
  }
  while (store.size >= maxKeys) {
    const oldestKey = store.keys().next().value;
    if (oldestKey === undefined) break;
    store.delete(oldestKey);
  }
}

function buildLimiterState(store, key, windowMs, now) {
  const current = store.get(key);
  if (!current || current.resetAt <= now) {
    const next = {
      count: 0,
      resetAt: now + windowMs
    };
    store.set(key, next);
    return next;
  }
  return current;
}

function createMemoryRateLimiter(options = {}) {
  const windowMs = Math.max(1000, Number(options.windowMs || 60_000));
  const max = Math.max(1, Number(options.max || 10));
  const namespace = String(options.namespace || "global").trim() || "global";
  const message = String(options.message || "Too many requests. Please try again later.").trim();
  const keyGenerator = typeof options.keyGenerator === "function"
    ? options.keyGenerator
    : (req) => resolveClientIp(req);
  const statusCode = Number(options.statusCode || 429);
  const maxKeys = resolveMaxKeys(options);
  const store = new Map();

  const middleware = (req, res, next) => {
    const now = Date.now();
    const derivedKey = String(keyGenerator(req) || "").trim() || resolveClientIp(req);
    const storeKey = `${namespace}:${derivedKey}`;
    enforceStoreCapacity(store, maxKeys, now, storeKey);
    const bucket = buildLimiterState(store, storeKey, windowMs, now);

    if (bucket.count >= max) {
      const retryAfterSeconds = normalizeRetryAfterSeconds(bucket.resetAt - now);
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.setHeader("X-RateLimit-Limit", String(max));
      res.setHeader("X-RateLimit-Remaining", "0");
      res.setHeader("X-RateLimit-Reset", String(bucket.resetAt));
      return res.status(statusCode).json({
        code: "RATE_LIMIT_EXCEEDED",
        message,
        retryAfterSeconds
      });
    }

    bucket.count += 1;
    res.setHeader("X-RateLimit-Limit", String(max));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, max - bucket.count)));
    res.setHeader("X-RateLimit-Reset", String(bucket.resetAt));
    return next();
  };

  middleware._store = store;
  middleware._options = { windowMs, max, namespace, message, statusCode, maxKeys };
  return middleware;
}

module.exports = {
  DEFAULT_MEMORY_RATE_LIMIT_KEYS,
  DEFAULT_TRUST_PROXY_HOPS,
  MAX_MEMORY_RATE_LIMIT_KEYS,
  MAX_TRUST_PROXY_HOPS,
  createMemoryRateLimiter,
  resolveClientIp,
  resolveTrustProxyHops
};
