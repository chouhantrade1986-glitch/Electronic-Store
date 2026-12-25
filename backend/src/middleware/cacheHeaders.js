/* ==========================================================================
   ElectroMart — response cache policy (Phase 74)
   --------------------------------------------------------------------------
   One place decides how cacheable a response is, so a new route can never
   accidentally inherit the wrong behaviour:

     • `/api/auth`, `/api/orders`, `/api/admin`, `/api/payments`, plus every
       other account-scoped API  ->  `no-store` (never written to any cache)
     • public catalog reads (`GET /api/products`, detail, reviews, Q&A)
       ->  short `max-age` with `stale-while-revalidate` so the CDN can absorb
           traffic spikes while still refreshing quickly
     • versioned static assets (`/assets/app.3f9c2a1b.js`, `site.css?v=42`)
       ->  one year, `immutable`
     • everything else (HTML shells, unknown API routes) -> `no-cache` or
       `no-store` depending on sensitivity.
   ========================================================================== */
"use strict";

const IMMUTABLE_ASSET_CACHE = "public, max-age=31536000, immutable";
const PUBLIC_CATALOG_CACHE = "public, max-age=15, stale-while-revalidate=60";
const PRIVATE_API_CACHE = "no-store, no-cache, must-revalidate";
const DEFAULT_DOCUMENT_CACHE = "no-cache";

const NO_STORE_PREFIXES = [
  "/api/auth",
  "/api/orders",
  "/api/invoices",
  "/api/admin",
  "/api/payments",
  "/api/exchange",
  "/api/corporate",
  "/api/loyalty",
  "/api/coins",
  "/api/gift-cards",
  "/api/health",
  "/api/metrics",
  "/api/config.js",
  "/api/perf"
];

const PUBLIC_CATALOG_PREFIX = "/api/products";
const PUBLIC_CATALOG_EXCLUSIONS = [
  "/back-in-stock",
  "/unsubscribe"
];

const VERSIONED_ASSET_EXTENSION = /\.(?:js|css|mjs|woff2?|ttf|otf|png|jpe?g|webp|avif|gif|svg|ico)$/i;
const HASHED_ASSET_NAME = /[.-][0-9a-f]{8,}\.(?:js|css|mjs|woff2?|png|jpe?g|webp|avif|svg)$/i;

function normalizePath(value) {
  const raw = String(value || "/");
  const withoutQuery = raw.split("?")[0].split("#")[0];
  return withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
}

function hasVersionQuery(search) {
  return /(?:^\?|&)(?:v|ver|version|build|hash)=[^&]+/i.test(String(search || ""));
}

/**
 * A request path is a "versioned asset" when it either carries a `?v=` style
 * pointer or embeds a content hash in the filename. Those files can be cached
 * forever because publishing a new build changes the URL.
 */
function isVersionedAsset(requestPath) {
  const raw = String(requestPath || "");
  const pathname = normalizePath(raw);
  if (!VERSIONED_ASSET_EXTENSION.test(pathname)) return false;
  if (HASHED_ASSET_NAME.test(pathname)) return true;
  const query = raw.includes("?") ? raw.slice(raw.indexOf("?")) : "";
  return hasVersionQuery(query);
}

function isNoStorePath(requestPath) {
  const pathname = normalizePath(requestPath).toLowerCase();
  return NO_STORE_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function isPublicCatalogPath(requestPath) {
  const pathname = normalizePath(requestPath).toLowerCase();
  if (!(pathname === PUBLIC_CATALOG_PREFIX || pathname.startsWith(`${PUBLIC_CATALOG_PREFIX}/`))) {
    return false;
  }
  return !PUBLIC_CATALOG_EXCLUSIONS.some((token) => pathname.includes(token));
}

/**
 * Resolve the `Cache-Control` value for a request. Returns `null` when the
 * middleware should leave the header alone (non-GET/HEAD methods).
 */
function resolveCacheControl(method, requestPath) {
  const verb = String(method || "GET").toUpperCase();
  if (verb !== "GET" && verb !== "HEAD") return null;

  const pathname = normalizePath(requestPath);

  if (isNoStorePath(pathname)) return PRIVATE_API_CACHE;
  if (pathname.startsWith("/api/")) {
    if (isPublicCatalogPath(pathname)) return PUBLIC_CATALOG_CACHE;
    return PRIVATE_API_CACHE;
  }
  if (isVersionedAsset(requestPath)) return IMMUTABLE_ASSET_CACHE;
  return DEFAULT_DOCUMENT_CACHE;
}

function cacheHeadersMiddleware() {
  return function cacheHeaders(req, res, next) {
    const value = resolveCacheControl(req.method, req.originalUrl || req.url || "/");
    if (value) {
      res.setHeader("Cache-Control", value);
      if (value === PUBLIC_CATALOG_CACHE) {
        res.setHeader("Vary", "Accept-Encoding");
      }
    }
    next();
  };
}

module.exports = {
  DEFAULT_DOCUMENT_CACHE,
  IMMUTABLE_ASSET_CACHE,
  PRIVATE_API_CACHE,
  PUBLIC_CATALOG_CACHE,
  cacheHeadersMiddleware,
  hasVersionQuery,
  isNoStorePath,
  isPublicCatalogPath,
  isVersionedAsset,
  resolveCacheControl
};
