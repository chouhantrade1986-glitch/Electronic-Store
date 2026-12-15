/* ==========================================================================
   ElectroMart — lightweight in-memory catalog cache (Phase 74)
   --------------------------------------------------------------------------
   Read-heavy public catalog endpoints (product listings and product detail)
   are served from a short-lived in-memory snapshot instead of re-reading and
   re-filtering the 751-product catalog on every request.

   The cache is intentionally tiny and dependency free:

     • TTL based (default 15s, tunable through CATALOG_CACHE_TTL_MS)
     • keyed by a stable, parameter-sorted string
     • invalidated wholesale whenever products or inventory change (admin
       product mutations and order placement / cancellation)
     • observable through hit/miss/eviction counters for monitoring

   It is a *response* cache: callers store the JSON payload they would have
   sent, so a hit avoids the whole filter/sort pipeline.
   ========================================================================== */
"use strict";

const DEFAULT_TTL_MS = 15_000;
const DEFAULT_MAX_ENTRIES = 250;

let entries = new Map();
let generation = 0;
let hits = 0;
let misses = 0;
let expiredEvictions = 0;
let sizeEvictions = 0;
let invalidations = 0;
let lastInvalidation = null;

function resolveDefaultTtl(options = {}) {
  if (Number.isFinite(options.ttlMs) && options.ttlMs > 0) {
    return Math.round(options.ttlMs);
  }
  const fromEnv = Number(process.env.CATALOG_CACHE_TTL_MS);
  if (Number.isFinite(fromEnv) && fromEnv > 0) {
    return Math.round(fromEnv);
  }
  return DEFAULT_TTL_MS;
}

/**
 * Build a deterministic cache key. Object keys are sorted so that
 * `?a=1&b=2` and `?b=2&a=1` resolve to the same entry, and empty/undefined
 * values are dropped so the default request and an explicit blank filter share
 * a single snapshot.
 */
function buildKey(namespace, params = {}) {
  const prefix = String(namespace || "catalog").trim() || "catalog";
  const parts = [];
  if (params && typeof params === "object") {
    for (const key of Object.keys(params).sort()) {
      const value = params[key];
      if (value === undefined || value === null || value === "") continue;
      parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
    }
  }
  return parts.length ? `${prefix}?${parts.join("&")}` : prefix;
}

function nowFrom(options = {}) {
  return Number.isFinite(options.now) ? options.now : Date.now();
}

function get(key, options = {}) {
  if (!key) {
    misses += 1;
    return null;
  }
  const entry = entries.get(key);
  if (!entry) {
    misses += 1;
    return null;
  }
  if (entry.expiresAt <= nowFrom(options)) {
    entries.delete(key);
    expiredEvictions += 1;
    misses += 1;
    return null;
  }
  hits += 1;
  entry.lastHitAt = nowFrom(options);
  return entry.value;
}

function set(key, value, options = {}) {
  if (!key) return null;
  const ttlMs = resolveDefaultTtl(options);
  const createdAt = nowFrom(options);
  const maxEntries = Number.isFinite(options.maxEntries) && options.maxEntries > 0
    ? Math.round(options.maxEntries)
    : DEFAULT_MAX_ENTRIES;

  entries.set(key, {
    value,
    createdAt,
    expiresAt: createdAt + ttlMs,
    ttlMs,
    lastHitAt: null
  });

  // Bound memory: drop the oldest insertion order entries when full.
  while (entries.size > maxEntries) {
    const oldestKey = entries.keys().next().value;
    if (oldestKey === undefined) break;
    entries.delete(oldestKey);
    sizeEvictions += 1;
  }
  return value;
}

/**
 * Synchronous get-or-load helper. `loader` runs only on a miss, so callers can
 * keep their existing pricing/filter code untouched.
 */
function getOrSet(key, loader, options = {}) {
  const cached = get(key, options);
  if (cached !== null && cached !== undefined) {
    return { value: cached, cached: true };
  }
  const value = typeof loader === "function" ? loader() : loader;
  set(key, value, options);
  return { value, cached: false };
}

/**
 * Drop every snapshot. Called after product writes and inventory movements so
 * a freshly edited price or stock level is never served from a stale payload.
 */
function invalidate(reason = "manual") {
  const removed = entries.size;
  entries = new Map();
  generation += 1;
  invalidations += 1;
  lastInvalidation = {
    reason: String(reason || "manual").slice(0, 160),
    removed,
    at: new Date().toISOString()
  };
  return removed;
}

function stats() {
  const live = entries.size;
  return {
    entries: live,
    hits,
    misses,
    expiredEvictions,
    sizeEvictions,
    invalidations,
    generation,
    lastInvalidation,
    defaultTtlMs: resolveDefaultTtl(),
    hitRate: hits + misses === 0 ? 0 : Number((hits / (hits + misses)).toFixed(4))
  };
}

function peek(key) {
  const entry = entries.get(key);
  return entry ? entry.value : undefined;
}

function size() {
  return entries.size;
}

/** Test helper: clear values *and* counters. */
function reset() {
  entries = new Map();
  generation = 0;
  hits = 0;
  misses = 0;
  expiredEvictions = 0;
  sizeEvictions = 0;
  invalidations = 0;
  lastInvalidation = null;
}

module.exports = {
  DEFAULT_MAX_ENTRIES,
  DEFAULT_TTL_MS,
  buildKey,
  get,
  getOrSet,
  invalidate,
  peek,
  reset,
  resolveDefaultTtl,
  set,
  size,
  stats
};
