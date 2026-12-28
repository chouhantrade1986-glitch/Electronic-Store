/* ==========================================================================
   ElectroMart — public static storefront hosting (Phase 78)
   --------------------------------------------------------------------------
   Render's free tier exposes exactly one web service, so the same Express
   process that answers `/api/*` must also serve the storefront HTML/CSS/JS.
   Serving the repository root directly would leak `backend/.env`,
   `backend/src/data/db.json`, `opencode.json`, build scripts and logs, so this
   module only lets a narrow allowlist of frontend file types through and
   rejects every private directory, dotfile and config file.

   The API and SEO routers are mounted before this middleware, so `/api/*`,
   `/sitemap.xml` and `/robots.txt` keep their own handlers.

   Phase 115 guardrails: `/` always resolves to `index.html` (never a
   directory listing / "Index of /"), `index` is fixed to `index.html`, and
   any dotfile/dot-directory segment such as `/.env` or `/.git/config` is
   rejected with a 404 from the JSON fallback instead of being served.

   Phase 116 hygiene: `scratch/` (QA suites) and `legacy-archive/` (retained
   history only) are explicitly denied and never part of the runtime surface.

   Phase 117 SEO: `/llms.txt`, `/sitemap.xml` and `/robots.txt` are served by
   `seoRoutes` above this middleware; `/seo/` metadata endpoints stay dynamic
   and are never served as static files.
   ========================================================================== */
"use strict";

const path = require("path");
const express = require("express");

const PUBLIC_STATIC_ROOT = path.join(__dirname, "..", "..", "..");

// Directories that must never be exposed by the storefront static handler.
const PUBLIC_STATIC_DENY_PREFIXES = Object.freeze([
  "/api",
  "/backend",
  "/.git",
  "/.github",
  "/.opencode",
  "/.vscode",
  "/node_modules",
  "/scratch",
  "/scripts",
  "/seo",
  "/tools",
  "/imports",
  "/qa-reports",
  "/qa-baselines",
  "/release-evidence",
  "/legacy-archive",
  "/docs"
]);

// Extensionless files that would otherwise be served as-is.
const PUBLIC_STATIC_DENY_FILES = Object.freeze([
  "/dockerfile",
  "/procfile",
  "/makefile",
  "/cname",
  "/opencode.json",
  "/openconfig.json",
  "/package.json",
  "/package-lock.json",
  "/render.yaml",
  "/.dockerignore",
  "/.gitignore",
  "/.env",
  "/header.html",
  "/header"
]);

// Only real storefront asset types. `.json` is deliberately absent so
// `package.json` / `opencode.json` can never be fetched over HTTP.
const PUBLIC_STATIC_EXTENSIONS = Object.freeze([
  ".html",
  ".htm",
  ".css",
  ".js",
  ".mjs",
  ".svg",
  ".ico",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".avif",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".eot",
  ".xml",
  ".txt",
  ".map",
  ".webmanifest",
  ".mp4",
  ".webm"
]);

const PUBLIC_STATIC_EXTENSION_SET = new Set(PUBLIC_STATIC_EXTENSIONS);

function normalizeRequestPath(requestPath) {
  let decoded = String(requestPath || "/");
  try {
    decoded = decodeURIComponent(decoded);
  } catch (error) {
    return null;
  }
  // Reject double-encoded traversal / separators after one decode.
  if (/%2e|%2f|%5c/i.test(decoded)) {
    return null;
  }
  const unified = decoded.replace(/\\/g, "/");
  const segments = unified.split("/").filter((segment) => segment.length > 0);
  if (segments.some((segment) => segment === ".." || segment === "." || segment.startsWith("."))) {
    return null;
  }
  return `/${segments.join("/")}`.toLowerCase();
}

function isPublicStaticRequestPath(requestPath) {
  const normalized = normalizeRequestPath(requestPath);
  if (!normalized) return false;
  if (normalized === "/") return true;

  const deniedPrefix = PUBLIC_STATIC_DENY_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`)
  );
  if (deniedPrefix) return false;
  if (PUBLIC_STATIC_DENY_FILES.includes(normalized)) return false;

  const extension = path.extname(normalized);
  if (extension) {
    return PUBLIC_STATIC_EXTENSION_SET.has(extension);
  }
  // Extensionless paths resolve through express.static `extensions: ["html"]`.
  return true;
}

/**
 * Express middleware that serves the storefront from the repository root while
 * keeping every private path out of reach. Non-GET/HEAD requests fall through
 * to the API/404 handlers untouched.
 */
function createPublicStaticMiddleware(options = {}) {
  const rootDir = options.rootDir || PUBLIC_STATIC_ROOT;
  const serveStatic = express.static(rootDir, {
    index: "index.html",
    extensions: ["html"],
    dotfiles: "deny",
    etag: true,
    lastModified: true,
    setHeaders(res, filePath) {
      if (/\.html?$/i.test(filePath)) {
        res.setHeader("Cache-Control", "no-cache");
      } else {
        res.setHeader("Cache-Control", "public, max-age=3600");
      }
    }
  });

  return function publicStatic(req, res, next) {
    if (req.method !== "GET" && req.method !== "HEAD") {
      return next();
    }
    if (!isPublicStaticRequestPath(req.path)) {
      return next();
    }
    return serveStatic(req, res, next);
  };
}

module.exports = {
  PUBLIC_STATIC_DENY_FILES,
  PUBLIC_STATIC_DENY_PREFIXES,
  PUBLIC_STATIC_EXTENSIONS,
  PUBLIC_STATIC_ROOT,
  createPublicStaticMiddleware,
  isPublicStaticRequestPath,
  normalizeRequestPath
};
