/* ==========================================================================
   ElectroMart — Phase 96 PWA, static-hosting & security-header contracts
   --------------------------------------------------------------------------
   Locks the backend-facing half of Phase 96:

     1. manifest.webmanifest, sw.js, offline.html, pwa.js/pwa.css and the PNG
        icons are real, valid, pure ElectroMart assets.
     2. The public static allowlist serves the PWA shell while still blocking
        secrets, db.json, config files and backend sources.
     3. Versioned PWA assets get immutable caching and the service worker
        entrypoint stays revalidated (no-cache), while HTML fallback is
        served with no-cache.
     4. CSP allows the Service Worker + web app manifest and carries the
        sha256 hash for the offline page's inline retry handler.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { once } = require("node:events");

const ROOT = path.join(__dirname, "..", "..");
const readRoot = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");
const readBackend = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

const { isPublicStaticRequestPath, createPublicStaticMiddleware } = require("../src/lib/publicStatic");
const { resolveCacheControl } = require("../src/middleware/cacheHeaders");
const { collectInlineScriptHashes, computeScriptHash, extractInlineScripts } = require("../src/lib/cspHashes");
const { buildContentSecurityPolicy, buildSecurityHeaders } = require("../src/middleware/securityHeaders");

test("Phase 96 PWA manifest and icons are complete, valid and ElectroMart-only", () => {
  const manifestRaw = readRoot("manifest.webmanifest");
  const manifest = JSON.parse(manifestRaw);
  assert.equal(manifest.name, "ElectroMart — India's Electronics Store");
  assert.equal(manifest.short_name, "ElectroMart");
  assert.ok(String(manifest.description || "").length >= 60, "manifest description must be meaningful");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.theme_color, "#0f172a");
  assert.equal(manifest.background_color, "#ffffff");
  assert.match(String(manifest.start_url || ""), /^\/index\.html/);
  assert.equal(manifest.scope, "/");

  const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
  const sizes = icons.map((icon) => icon.sizes);
  for (const required of ["192x192", "512x512"]) {
    assert.ok(sizes.includes(required), "manifest must declare a " + required + " icon");
  }
  for (const icon of icons) {
    assert.match(String(icon.src || ""), /^\/icons\/[a-z0-9-]+\.png$/);
    const file = path.join(ROOT, icon.src.replace(/^\//, ""));
    assert.ok(fs.existsSync(file), "manifest icon must exist: " + icon.src);
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.slice(0, 8).toString("hex"), "89504e470d0a1a0a", "icon must have a valid PNG signature");
    const width = bytes.readUInt32BE(16);
    const height = bytes.readUInt32BE(20);
    assert.equal(icon.sizes, width + "x" + height, icon.src + " dimensions must match manifest");
    assert.equal(icon.type, "image/png");
  }
  assert.ok(icons.some((icon) => String(icon.purpose || "").includes("maskable")), "manifest must include a maskable icon");

  const shortcuts = Array.isArray(manifest.shortcuts) ? manifest.shortcuts : [];
  assert.ok(shortcuts.length >= 3, "manifest must ship install shortcuts");
  const shortcutUrls = shortcuts.map((shortcut) => String(shortcut.url || ""));
  for (const page of ["todays-deals.html", "orders.html", "cart.html"]) {
    assert.ok(shortcutUrls.some((url) => url.startsWith("/" + page)), "manifest shortcut must open " + page);
  }
  assert.doesNotMatch(manifestRaw, /\b(amazon|flipkart|walmart|snapdeal|meesho|ajio)\b/i);
});

test("Phase 96 service worker implements versioned caches, SWR, offline API fallback and cleanup", () => {
  const sw = readRoot("sw.js");
  new vm.Script(sw, { filename: "sw.js" });

  for (const needle of [
    "PWA_VERSION",
    "STATIC_CACHE",
    "RUNTIME_CACHE",
    "API_CACHE",
    "offline.html",
    "manifest.webmanifest",
    "icons/icon-192.png",
    "icons/icon-512.png",
    'addEventListener("install"',
    'addEventListener("activate"',
    'addEventListener("fetch"',
    "skipWaiting",
    "clients.claim",
    "staleWhileRevalidate",
    "networkFirstApi",
    "networkFirstNavigation",
    "request.method !== \"GET\"",
    "url.pathname.startsWith(\"/api/\")",
    "offline: true",
    "error: \"OFFLINE\"",
    "status: 503"
  ]) {
    assert.ok(sw.includes(needle), "sw.js must implement " + needle);
  }
  assert.match(sw, /caches\s*\.keys\(/, "activate must enumerate caches for cleanup");
  assert.match(sw, /caches\s*\.delete\(/, "activate must delete stale caches");
  assert.match(sw, /const CACHEABLE_API_PATHS = \[[^\]]*\/api\/products/);
  assert.doesNotMatch(sw, /\b(amazon|flipkart|walmart|snapdeal|meesho|ajio)\b/i);
});

test("Phase 96 PWA client prompt is lazy, localized and safe", () => {
  const pwa = readRoot("pwa.js");
  new vm.Script(pwa, { filename: "pwa.js" });
  assert.ok(!/<img\b/i.test(pwa), "pwa.js must not inject unsized img tags");
  for (const needle of [
    "beforeinstallprompt",
    "preventDefault",
    "navigator.serviceWorker",
    'register("sw.js"',
    "electromart_pwa_install_snooze_v1",
    "localStorage",
    "try",
    "catch",
    "pwa_install_title",
    "pwa_install_desc",
    "pwa_install_btn",
    "pwa_install_dismiss",
    "pwa_install_close_aria",
    "appinstalled",
    '["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"]'
  ]) {
    assert.ok(pwa.includes(needle), "pwa.js must implement " + needle);
  }
  assert.match(pwa, /window\.addEventListener\(["']load["']/);
  assert.match(pwa, /lang === "ur" \? "rtl" : "ltr"/);
  assert.doesNotMatch(pwa, /\b(amazon|flipkart|walmart|snapdeal|meesho|ajio)\b/i);

  const css = readRoot("pwa.css");
  assert.ok(css.includes(".em-pwa-banner"), "pwa.css must style the install banner");
  assert.ok(css.includes('html[dir="rtl"] .em-pwa-banner'), "pwa.css must mirror the banner in Urdu RTL");
  assert.ok(css.includes("prefers-reduced-motion: reduce"), "pwa.css must respect reduced motion");
});

test("Phase 96 offline fallback has complete SEO metadata, safe retry and pure branding", () => {
  const offline = readRoot("offline.html");
  const visible = offline
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ");
  assert.match(visible, /ElectroMart/);
  assert.doesNotMatch(visible, /\b(amazon|flipkart|walmart|snapdeal|meesho|ajio)\b/i);
  for (const needle of [
    "pwa_offline_title",
    "pwa_offline_desc",
    "pwa_offline_retry",
    "pwa_offline_home",
    "pwa_offline_deals",
    "pwa_offline_orders",
    "pwa_offline_cart",
    "pwa_offline_help",
    "emOfflineRetry",
    'rel="manifest"',
    'rel="canonical"',
    'property="og:title"',
    'twitter:card',
    '"@type": "WebPage"'
  ]) {
    assert.ok(offline.includes(needle), "offline.html must include " + needle);
  }
  assert.ok(offline.includes('src="translations.js"'));
  assert.ok(offline.indexOf('src="translations.js"') < offline.indexOf('src="footer.js"'));
});

test("Phase 96 public static hosting serves PWA assets and blocks private files", async () => {
  for (const allowed of [
    "/manifest.webmanifest",
    "/sw.js",
    "/offline.html",
    "/pwa.js",
    "/pwa.css",
    "/icons/icon-192.png",
    "/icons/icon-512.png",
    "/icons/maskable-512.png"
  ]) {
    assert.equal(isPublicStaticRequestPath(allowed), true, allowed + " must be publicly served");
  }
  for (const blocked of [
    "/backend/src/data/db.json",
    "/backend/.env",
    "/opencode.json",
    "/openconfig.json",
    "/package.json",
    "/.env",
    "/icons/../backend/src/data/db.json",
    "/%2e%2e/backend/.env",
    "/scratch/run_all_tests.js"
  ]) {
    assert.equal(isPublicStaticRequestPath(blocked), false, blocked + " must stay blocked");
  }

  const tempRoot = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "electromart-phase96-"));
  fs.writeFileSync(path.join(tempRoot, "offline.html"), "<h1>ElectroMart Offline</h1>", "utf8");
  fs.writeFileSync(path.join(tempRoot, "manifest.webmanifest"), JSON.stringify({ name: "ElectroMart" }), "utf8");
  fs.writeFileSync(path.join(tempRoot, "sw.js"), "self.addEventListener('fetch', () => {});", "utf8");
  fs.mkdirSync(path.join(tempRoot, "icons"), { recursive: true });
  fs.writeFileSync(path.join(tempRoot, "icons", "icon-192.png"), Buffer.from("89504e470d0a1a0a", "hex"));
  fs.mkdirSync(path.join(tempRoot, "backend"), { recursive: true });
  fs.writeFileSync(path.join(tempRoot, "backend", "secret.txt"), "secret", "utf8");

  const express = require("express");
  const app = express();
  app.use(createPublicStaticMiddleware({ rootDir: tempRoot }));
  app.use((req, res) => res.status(404).json({ message: "Route not found" }));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = "http://127.0.0.1:" + server.address().port;
  try {
    for (const [url, expected] of [
      ["/manifest.webmanifest", "ElectroMart"],
      ["/sw.js", "addEventListener"],
      ["/offline.html", "ElectroMart Offline"],
      ["/icons/icon-192.png", null]
    ]) {
      const response = await fetch(base + url);
      assert.equal(response.status, 200, url + " must be served");
      if (expected) assert.match(await response.text(), new RegExp(expected));
      else await response.arrayBuffer();
    }
    for (const blocked of ["/backend/secret.txt", "/package.json"]) {
      const response = await fetch(base + blocked);
      assert.equal(response.status, 404, blocked + " must not be served");
      await response.json();
    }
  } finally {
    server.close();
    await once(server, "close");
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("Phase 96 cache policy keeps sw.js revalidated and CSP hashes offline inline script", () => {
  assert.equal(resolveCacheControl("GET", "/sw.js"), "no-cache");
  assert.equal(resolveCacheControl("GET", "/manifest.webmanifest"), "no-cache");
  assert.equal(resolveCacheControl("GET", "/pwa.css?v=20261218a"), "public, max-age=31536000, immutable");
  assert.equal(resolveCacheControl("GET", "/pwa.js?v=20261218a"), "public, max-age=31536000, immutable");
  assert.equal(resolveCacheControl("GET", "/icons/icon-192.png?v=20261218a"), "public, max-age=31536000, immutable");

  const offline = readRoot("offline.html");
  const inlineBlocks = extractInlineScripts(offline);
  assert.ok(inlineBlocks.length >= 1, "offline.html must contain its inline retry handler");
  const offlineHashes = inlineBlocks.map(computeScriptHash);
  const collected = collectInlineScriptHashes(ROOT);
  for (const hash of offlineHashes) {
    assert.ok(collected.includes(hash), "CSP hash collection must include the offline retry handler");
  }

  const headers = buildSecurityHeaders({ APP_RUNTIME_ENV: "production", PUBLIC_API_BASE_URL: "https://electromart.in/api" });
  const csp = headers["Content-Security-Policy"];
  assert.match(csp, /manifest-src 'self'/);
  assert.match(csp, /worker-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /object-src 'none'/);
  for (const hash of offlineHashes) assert.ok(csp.includes(hash), "CSP must carry offline inline hash " + hash);
  assert.equal(buildContentSecurityPolicy({ APP_RUNTIME_ENV: "production" }).includes("upgrade-insecure-requests"), true);
});
