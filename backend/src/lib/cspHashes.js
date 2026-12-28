/* ==========================================================================
   ElectroMart — CSP inline-script hashes (Phase 80)
   --------------------------------------------------------------------------
   The storefront contains a small number of inline `<script>` blocks (hero
   slider, redirect shims, structured-data helpers). A strict
   `script-src 'self'` policy would block them, while adding `'unsafe-inline'`
   would also let an injected `<script>` run.

   Instead we hash every inline block once at startup and publish those hashes
   in the CSP. Browsers then execute exactly the scripts that ship with
   ElectroMart and refuse anything injected at runtime (including XSS payloads
   that re-use the tag but not the exact bytes).

   Notes:
     • HTML parsing normalises CRLF to LF, so hashes are computed on
       LF-normalised source.
     • `<script src=…>` and non-JS data blocks (application/ld+json, etc.) are
       skipped — they are governed by other CSP directives or not executed.
   ========================================================================== */
"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const DEFAULT_STATIC_ROOT = path.join(__dirname, "..", "..", "..");

const EXECUTABLE_SCRIPT_TYPES = new Set([
  "",
  "text/javascript",
  "application/javascript",
  "application/x-javascript",
  "module"
]);

const cache = new Map();
const styleCache = new Map();

function normalizeScriptSource(source) {
  return String(source || "").replace(/\r\n?/g, "\n");
}

function computeScriptHash(source) {
  const digest = crypto
    .createHash("sha256")
    .update(normalizeScriptSource(source), "utf8")
    .digest("base64");
  return `'sha256-${digest}'`;
}

function computeStyleHash(source) {
  const digest = crypto
    .createHash("sha256")
    .update(normalizeScriptSource(source), "utf8")
    .digest("base64");
  return `'sha256-${digest}'`;
}

function extractInlineScripts(html) {
  const blocks = [];
  const pattern = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match = pattern.exec(String(html || ""));
  while (match) {
    const attributes = String(match[1] || "");
    const body = String(match[2] || "");
    if (!/\bsrc\s*=/i.test(attributes)) {
      const typeMatch = attributes.match(/\btype\s*=\s*["']?([^"'\s>]+)/i);
      const type = typeMatch ? String(typeMatch[1]).trim().toLowerCase() : "";
      if (EXECUTABLE_SCRIPT_TYPES.has(type) && body.trim()) {
        blocks.push(body);
      }
    }
    match = pattern.exec(String(html || ""));
  }
  return blocks;
}

function extractInlineStyles(html) {
  const blocks = [];
  const pattern = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
  let match = pattern.exec(String(html || ""));
  while (match) {
    const body = String(match[1] || "");
    if (body.trim()) {
      blocks.push(body);
    }
    match = pattern.exec(String(html || ""));
  }
  return blocks;
}

/**
 * Scans every root-level HTML file once and returns the sorted, de-duplicated
 * sha256 CSP tokens. Results are cached per directory.
 */
function collectInlineScriptHashes(rootDir = DEFAULT_STATIC_ROOT) {
  const resolvedRoot = path.resolve(String(rootDir || DEFAULT_STATIC_ROOT));
  if (cache.has(resolvedRoot)) {
    return cache.get(resolvedRoot);
  }

  const hashes = new Set();
  let entries = [];
  try {
    entries = fs.readdirSync(resolvedRoot, { withFileTypes: true });
  } catch (error) {
    entries = [];
  }

  entries
    .filter((entry) => entry.isFile() && /\.html?$/i.test(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name))
    .forEach((entry) => {
      try {
        const html = fs.readFileSync(path.join(resolvedRoot, entry.name), "utf8");
        extractInlineScripts(html).forEach((block) => hashes.add(computeScriptHash(block)));
      } catch (error) {
        // An unreadable page must never take the backend down; it simply loses
        // its hash and the browser refuses unknown inline code.
      }
    });

  const result = Object.freeze([...hashes].sort());
  cache.set(resolvedRoot, result);
  return result;
}

function collectInlineStyleHashes(rootDir = DEFAULT_STATIC_ROOT) {
  const resolvedRoot = path.resolve(String(rootDir || DEFAULT_STATIC_ROOT));
  if (styleCache.has(resolvedRoot)) {
    return styleCache.get(resolvedRoot);
  }

  const hashes = new Set();
  let entries = [];
  try {
    entries = fs.readdirSync(resolvedRoot, { withFileTypes: true });
  } catch (error) {
    entries = [];
  }

  entries
    .filter((entry) => entry.isFile() && /\.html?$/i.test(entry.name))
    .sort((left, right) => left.name.localeCompare(right.name))
    .forEach((entry) => {
      try {
        const html = fs.readFileSync(path.join(resolvedRoot, entry.name), "utf8");
        extractInlineStyles(html).forEach((block) => hashes.add(computeStyleHash(block)));
      } catch (error) {
        // An unreadable page must never take the backend down.
      }
    });

  const result = Object.freeze([...hashes].sort());
  styleCache.set(resolvedRoot, result);
  return result;
}

function resetInlineScriptHashCache() {
  cache.clear();
  styleCache.clear();
}

/**
 * Wraps an explicit list of script sources into CSP tokens. Useful for tests
 * and for environments that serve pages from a different directory.
 */
function buildHashTokensFromSources(sources = []) {
  return [...new Set((Array.isArray(sources) ? sources : []).map(computeScriptHash))].sort();
}

function buildStyleHashTokensFromSources(sources = []) {
  return [...new Set((Array.isArray(sources) ? sources : []).map(computeStyleHash))].sort();
}

module.exports = {
  DEFAULT_STATIC_ROOT,
  buildHashTokensFromSources,
  buildStyleHashTokensFromSources,
  collectInlineScriptHashes,
  collectInlineStyleHashes,
  computeScriptHash,
  computeStyleHash,
  extractInlineScripts,
  extractInlineStyles,
  normalizeScriptSource,
  resetInlineScriptHashCache
};
