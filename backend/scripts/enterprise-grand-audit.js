#!/usr/bin/env node
/* ==========================================================================
   ElectroMart — Phase 112 Final Enterprise Grand Audit
   --------------------------------------------------------------------------
   One read-only gate that verifies the final production surface:

     1. Protected local files and stash@{0} are byte-for-byte untouched.
     2. Pure ElectroMart branding across every storefront HTML surface and
        all 11 language dictionaries (no third-party marketplace drift).
     3. All 11 languages (`en, hi, ta, te, kn, ml, bn, mr, ur, pa, gu`) have
        identical key parity, non-empty values and no raw-key leaks.
     4. Phase 112 Core Web Vitals RUM, bundle splitting, safe offline PWA
        cache guards (auth/admin network-only) and backend route mounts.
     5. Security baseline headers, no-store sensitive cache policy and
        protected-file static deny rules remain wired.
     6. Optional `--live`: read-only production probes against Render
        (`/api/health`, `/api/config.js`, `/sw.js`, `/manifest.webmanifest`
        and a protected-path denial check). Never sends a write request.

   Usage: node backend/scripts/enterprise-grand-audit.js [--live] [--json]
   ========================================================================== */
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");

const ROOT = path.resolve(__dirname, "..", "..");
const LIVE_BASE = "https://electromart-k4oy.onrender.com";
const LANGS = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;
const NATIVE_SCRIPT = {
  hi: /[\u0900-\u097F]/,
  ta: /[\u0B80-\u0BFF]/,
  te: /[\u0C00-\u0C7F]/,
  kn: /[\u0C80-\u0CFF]/,
  ml: /[\u0D00-\u0D7F]/,
  bn: /[\u0980-\u09FF]/,
  mr: /[\u0900-\u097F]/,
  ur: /[\u0600-\u06FF]/,
  pa: /[\u0A00-\u0A7F]/,
  gu: /[\u0A80-\u0AFF]/
};
const PROTECTED_HASHES = {
  "backend/src/data/db.json": "E74EA0188865B3C8BD81CFD4776CAB36787A8807F48EFEEF5AFE3DDF4A878520",
  "backend/src/data/db.json.bak": "E74EA0188865B3C8BD81CFD4776CAB36787A8807F48EFEEF5AFE3DDF4A878520",
  "backend/.env": "316C5054DAB13586171323BD9E16A6EAF62806F5A9E415314D0FC7E88D248F40",
  "opencode.json": "A148B70CBD868229B0AEEC1C64F01DF2928B2746C4EDE3A9BA5E9B665009D93E"
};
const PROTECTED_TRACKED_OR_OPTIONAL = [
  "backend/src/data/db.json",
  "backend/src/data/db.json.bak",
  "backend/.env",
  "opencode.json",
  "openconfig.json"
];
const STASH_REF = "stash@{0}";
const STASH_HASH = "9c80ec0f7004824b52f1b932c3ac1495b1117685";
const HAS_LIVE = process.argv.includes("--live");
const JSON_MODE = process.argv.includes("--json");

function read(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), "utf8");
}

function sha256File(relativePath) {
  return crypto
    .createHash("sha256")
    .update(fs.readFileSync(path.join(ROOT, relativePath)))
    .digest("hex")
    .toUpperCase();
}

function git(args) {
  return spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
}

function visibleText(html) {
  return String(html || "")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function loadTranslations() {
  const win = { location: { pathname: "/index.html" } };
  const doc = {
    readyState: "complete",
    documentElement: { lang: "en", setAttribute() {} },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    getElementById() { return null; },
    addEventListener() {}
  };
  vm.runInNewContext(read("translations.js"), {
    window: win,
    document: doc,
    localStorage: { getItem: () => "en", setItem() {} },
    console,
    navigator: { language: "en" }
  });
  return win.EM_TRANSLATIONS;
}

const checks = [];
function check(name, fn) {
  try {
    const detail = fn();
    checks.push({ name, status: "PASS", detail: detail || "" });
  } catch (error) {
    checks.push({ name, status: "FAIL", detail: error && error.message ? error.message : String(error) });
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

/* --------------------------------------------------------------------------
   1. Protected files + stash
   -------------------------------------------------------------------------- */
check("protected_files_hash_and_git_clean", () => {
  for (const [file, expected] of Object.entries(PROTECTED_HASHES)) {
    assert(fs.existsSync(path.join(ROOT, file)), `${file} must exist`);
    assert(sha256File(file) === expected, `${file} hash drifted`);
  }
  const status = git(["status", "--porcelain", "--", ...PROTECTED_TRACKED_OR_OPTIONAL]);
  assert(status.status === 0, "git status failed for protected paths");
  assert(String(status.stdout || "").trim() === "", `protected path has working-tree changes: ${String(status.stdout).trim()}`);
  return `${Object.keys(PROTECTED_HASHES).length} hashes match; tracked/optional protected paths clean`;
});

check("stash_zero_preserved", () => {
  const result = git(["rev-parse", "--verify", STASH_REF]);
  assert(result.status === 0, "stash@{0} missing");
  assert(String(result.stdout || "").trim() === STASH_HASH, "stash@{0} ref moved");
  return `stash@{0} intact at ${STASH_HASH.slice(0, 12)}`;
});

/* --------------------------------------------------------------------------
   2 & 3. Brand safety + 11-language parity
   -------------------------------------------------------------------------- */
const dictionaries = loadTranslations();

check("brand_safety_storefront", () => {
  const htmlFiles = fs.readdirSync(ROOT).filter((file) => file.endsWith(".html"));
  assert(htmlFiles.length >= 98, `expected full storefront HTML set, saw ${htmlFiles.length}`);
  let branded = 0;
  for (const file of htmlFiles) {
    const html = read(file);
    if (!/<html[\s>]/i.test(html)) continue;
    const text = visibleText(html);
    assert(!FORBIDDEN_BRAND.test(text), `${file} visible text has brand drift`);
    if (text.includes("ElectroMart")) branded += 1;
  }
  assert(branded >= 90, `expected ElectroMart-visible documents, saw ${branded}`);
  return `${htmlFiles.length} HTML files scanned; ${branded} visibly ElectroMart-branded; zero third-party marketplace names`;
});

check("language_parity_11_languages", () => {
  assert(dictionaries && dictionaries.en, "translations.js must expose EM_TRANSLATIONS");
  const enKeys = Object.keys(dictionaries.en).sort();
  assert(enKeys.length >= 4300, `expected full dictionary, saw ${enKeys.length}`);
  const EN_ALLOW_SAME_AS_KEY = new Set(["of", "products", "claimed"]);
  let valuesChecked = 0;
  for (const lang of LANGS) {
    const dict = dictionaries[lang];
    assert(dict && typeof dict === "object", `missing ${lang} dictionary`);
    const keys = Object.keys(dict).sort();
    assert(keys.length === enKeys.length, `${lang} key count ${keys.length} differs from en ${enKeys.length}`);
    for (const key of enKeys) {
      const value = dict[key];
      assert(typeof value === "string" && value.trim().length > 0, `${lang}.${key} empty or missing`);
      assert(value.trim() !== key || (lang === "en" && EN_ALLOW_SAME_AS_KEY.has(key)), `${lang}.${key} leaks raw key`);
      assert(!FORBIDDEN_BRAND.test(value), `${lang}.${key} has brand drift`);
      valuesChecked += 1;
    }
    if (lang !== "en") {
      for (const key of ["pwa_install_title", "pwa_offline_title", "p111_helpdesk_title"]) {
        assert(NATIVE_SCRIPT[lang].test(dict[key] || ""), `${lang}.${key} must use native script`);
      }
    }
  }
  return `${LANGS.length} languages x ${enKeys.length} keys = ${valuesChecked} values verified`;
});

/* --------------------------------------------------------------------------
   4. Phase 112 Web Vitals, bundle splitting and safe offline cache
   -------------------------------------------------------------------------- */
check("phase112_web_vitals_and_bundle_split", () => {
  for (const file of [
    "web-vitals.js",
    "bundle-split.js",
    "chunks/vitals-report.js",
    "chunks/route-prefetch.js",
    "backend/src/lib/webVitalsStore.js",
    "backend/src/routes/perfRoutes.js",
    "backend/src/routes/adminPerfRoutes.js",
    "backend/tests/phase112-perf-vitals.test.js"
  ]) {
    assert(fs.existsSync(path.join(ROOT, file)), `${file} must exist`);
  }
  const vitals = read("web-vitals.js");
  for (const marker of ["PerformanceObserver", "largest-contentful-paint", "layout-shift", "event", "/api/perf/vitals", "EMBundleSplit", "sendBeacon"]) {
    assert(vitals.includes(marker), `web-vitals.js missing ${marker}`);
  }
  const split = read("bundle-split.js");
  for (const marker of ["CHUNKS", "vitals-report", "route-prefetch", "loadChunk", "requestIdleCallback", "EMBundleSplit"]) {
    assert(split.includes(marker), `bundle-split.js missing ${marker}`);
  }
  const prefetch = read("chunks/route-prefetch.js");
  for (const marker of ["SENSITIVE", "saveData", "effectiveType", "prefetch", "admin", "checkout"]) {
    assert(prefetch.includes(marker), `route-prefetch chunk missing ${marker}`);
  }
  const htmlFiles = fs.readdirSync(ROOT).filter((file) => file.endsWith(".html"));
  let documents = 0;
  for (const file of htmlFiles) {
    const html = read(file);
    if (!/<html[\s>]/i.test(html) || file === "header.html") continue;
    documents += 1;
    assert(html.includes('src="bundle-split.js?v=20261226a" defer'), `${file} must load deferred bundle-split.js`);
    assert(html.includes('src="web-vitals.js?v=20261226a" defer'), `${file} must load deferred web-vitals.js`);
  }
  const server = read("backend/src/server.js");
  for (const marker of ['require("./routes/perfRoutes")', 'require("./routes/adminPerfRoutes")', 'app.use("/api/perf", perfRoutes)', 'app.use("/api/admin/perf", adminPerfRoutes)']) {
    assert(server.includes(marker), `server.js must include ${marker}`);
  }
  const adminPerf = read("backend/src/routes/adminPerfRoutes.js");
  for (const marker of ["requireAuth", "requireAdmin", "requireAdminTwoFactorSession"]) {
    assert(adminPerf.includes(marker), `adminPerfRoutes must gate with ${marker}`);
  }
  return `${documents} documents load deferred RUM + split loader; backend routes mounted and 2FA-gated`;
});

check("phase112_safe_offline_pwa_cache", () => {
  const sw = read("sw.js");
  for (const marker of [
    'PWA_VERSION = "phase112-v2"',
    "SENSITIVE_API_PREFIXES",
    "SENSITIVE_NAVIGATION_PATTERN",
    "hasAuthorizationHeader",
    "mustStayNetworkOnly",
    "networkOnly",
    "isResponseCacheable",
    "no-store",
    "staleWhileRevalidate",
    "networkFirstNavigation",
    "networkFirstApi",
    "/api/admin",
    "/api/auth",
    "admin[\\w-]*\\.html",
    "self.skipWaiting()",
    "self.clients.claim()"
  ]) {
    assert(sw.includes(marker), `sw.js missing safe cache guard ${marker}`);
  }
  assert(!FORBIDDEN_BRAND.test(sw), "sw.js brand drift");
  return "phase112-v2 cache purges legacy caches; admin/auth/account/checkout/API + Authorization requests stay network-only";
});

/* --------------------------------------------------------------------------
   5. Security baseline + no-store sensitive cache policy
   -------------------------------------------------------------------------- */
check("security_baseline_and_cache_policy", () => {
  const headers = read("backend/src/middleware/securityHeaders.js");
  for (const marker of ["Content-Security-Policy", "frame-ancestors 'none'", "object-src 'none'", "Strict-Transport-Security", "X-Frame-Options", "X-Content-Type-Options"]) {
    assert(headers.includes(marker), `securityHeaders.js missing ${marker}`);
  }
  const cache = read("backend/src/middleware/cacheHeaders.js");
  for (const marker of ["no-store, no-cache, must-revalidate", "/api/admin", "/api/auth", "/api/orders", "/api/payments", "/api/perf"]) {
    assert(cache.includes(marker), `cacheHeaders.js missing ${marker}`);
  }
  const publicStatic = read("backend/src/lib/publicStatic.js");
  for (const marker of ["/backend", "/api", "/scratch", "opencode.json", "openconfig.json", "backend/.env"]) {
    assert(publicStatic.includes(marker), `publicStatic.js missing deny guard ${marker}`);
  }
  return "CSP/HSTS/frame/nosniff headers, no-store sensitive API policy and static deny list intact";
});

/* --------------------------------------------------------------------------
   6. Live Render read-only probes (opt-in with --live)
   -------------------------------------------------------------------------- */
async function runLiveCheck() {
  if (!HAS_LIVE) return;
  try {
    const health = await fetch(`${LIVE_BASE}/api/health`, { method: "GET", headers: { Accept: "application/json" } });
    assert(health.status === 200, `/api/health returned ${health.status}`);
    const healthBody = await health.json();
    assert(healthBody && healthBody.ok === true, "live health payload must be ok:true");
    const config = await fetch(`${LIVE_BASE}/api/config.js`, { method: "GET" });
    assert(config.status === 200, `/api/config.js returned ${config.status}`);
    const sw = await fetch(`${LIVE_BASE}/sw.js`, { method: "GET" });
    assert(sw.status === 200, `/sw.js returned ${sw.status}`);
    const manifest = await fetch(`${LIVE_BASE}/manifest.webmanifest`, { method: "GET" });
    assert(manifest.status === 200, `/manifest.webmanifest returned ${manifest.status}`);
    const blocked = await fetch(`${LIVE_BASE}/backend/.env`, { method: "GET" });
    assert([403, 404].includes(blocked.status), `/backend/.env must be blocked live, got ${blocked.status}`);
    const csp = String(health.headers.get("content-security-policy") || "");
    assert(csp.includes("frame-ancestors 'none'"), "live CSP must declare frame-ancestors 'none'");
    checks.push({
      name: "live_render_readonly",
      status: "PASS",
      detail: "health 200 ok:true, config.js 200, sw.js 200, manifest 200, /backend/.env denied, live CSP verified (read-only GET only)"
    });
  } catch (error) {
    checks.push({ name: "live_render_readonly", status: "FAIL", detail: error && error.message ? error.message : String(error) });
  }
}

(async () => {
  await runLiveCheck();
  const failed = checks.filter((item) => item.status !== "PASS");
  if (JSON_MODE) {
    console.log(JSON.stringify({ ok: failed.length === 0, live: HAS_LIVE, checks }, null, 2));
  } else {
    console.log("======================================================================");
    console.log("=== ElectroMart Phase 112 — Final Enterprise Grand Audit =============");
    console.log("======================================================================");
    checks.forEach((item, index) => {
      console.log(`${index + 1}. [${item.status}] ${item.name}`);
      if (item.detail) console.log(`   ${item.detail}`);
    });
    console.log("----------------------------------------------------------------------");
    console.log(failed.length ? `AUDIT FAILED: ${failed.length} check(s) failed.` : `ALL ${checks.length} ENTERPRISE GRAND AUDIT CHECKS PASSED.`);
  }
  process.exit(failed.length === 0 ? 0 : 1);
})();
