/*
 * Phase 112 (Final) — Core Web Vitals RUM, Bundle/Asset Splitting,
 *                     Safe Offline PWA Caching & Enterprise Grand Audit.
 */
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { spawnSync } = require("node:child_process");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const exists = (file) => fs.existsSync(path.join(root, file));
const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex").toUpperCase();

const LANGS = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;

console.log("======================================================================");
console.log("=== Phase 112 (Final) — CWV, Splitting, PWA & Grand Audit ============");
console.log("======================================================================");

(async () => {
// 1. Required files + backend wiring
for (const file of [
  "web-vitals.js",
  "bundle-split.js",
  "chunks/vitals-report.js",
  "chunks/route-prefetch.js",
  "sw.js",
  "manifest.webmanifest",
  "offline.html",
  "inr-format.js",
  "backend/src/lib/webVitalsStore.js",
  "backend/src/routes/perfRoutes.js",
  "backend/src/routes/adminPerfRoutes.js",
  "backend/scripts/enterprise-grand-audit.js",
  "backend/tests/phase112-perf-vitals.test.js"
]) {
  assert.ok(exists(file), `${file} must exist`);
}
const server = read("backend/src/server.js");
for (const marker of [
  'require("./routes/perfRoutes")',
  'require("./routes/adminPerfRoutes")',
  'app.use("/api/perf", perfRoutes)',
  'app.use("/api/admin/perf", adminPerfRoutes)'
]) {
  assert.ok(server.includes(marker), `server.js must include ${marker}`);
}
const adminPerf = read("backend/src/routes/adminPerfRoutes.js");
for (const marker of ["requireAuth", "requireAdmin", "requireAdminTwoFactorSession"]) {
  assert.ok(adminPerf.includes(marker), `adminPerfRoutes must gate with ${marker}`);
}
const cacheHeaders = read("backend/src/middleware/cacheHeaders.js");
assert.ok(cacheHeaders.includes('"/api/perf"'), "cacheHeaders must mark /api/perf no-store");
const pkg = JSON.parse(read("backend/package.json"));
assert.equal(pkg.scripts["audit:enterprise"], "node scripts/enterprise-grand-audit.js");
assert.equal(pkg.scripts["audit:enterprise:live"], "node scripts/enterprise-grand-audit.js --live");
console.log("  [PASS] Phase 112 files, RUM endpoints, admin 2FA gate and audit scripts exist.");

// 2. Every storefront document loads the split loader + RUM collector deferred
const htmlFiles = fs.readdirSync(root).filter((file) => file.endsWith(".html"));
let documents = 0;
for (const file of htmlFiles) {
  const html = read(file);
  if (!/<html[\s>]/i.test(html) || file === "header.html") continue;
  documents += 1;
  assert.ok(html.includes('src="bundle-split.js?v=20261226a" defer'), `${file} must load deferred bundle-split.js`);
  assert.ok(html.includes('src="web-vitals.js?v=20261226a" defer'), `${file} must load deferred web-vitals.js`);
  if (html.includes("translations.js")) {
    assert.ok(html.includes("inr-format.js"), `${file} must keep the shared INR formatter`);
  }
  assert.ok(html.indexOf("bundle-split.js?v=20261226a") < html.indexOf("web-vitals.js?v=20261226a"), `${file} must load bundle-split.js before web-vitals.js`);
  assert.ok(html.indexOf("web-vitals.js?v=20261226a") < html.indexOf("</body>"), `${file} must place web-vitals.js before </body>`);
}
assert.ok(documents >= 98, `expected at least 98 documents, saw ${documents}`);
console.log(`  [PASS] ${documents} documents load deferred RUM + split loader while preserving INR helper.`);

// 3. Web Vitals collector sandbox: classification, snapshot privacy and lazy chunk hand-off
const vitalsWindow = {
  location: { pathname: "/product-detail.html", href: "https://electromart.in/product-detail.html?id=secret#x" },
  document: { readyState: "loading", visibilityState: "visible", addEventListener() {} },
  navigator: {},
  localStorage: { getItem: (key) => (key === "electromart_lang_v1" ? "hi" : null), setItem() {} },
  addEventListener() {},
  setTimeout() { return 1; },
  clearTimeout() {},
  EMCleared: false
};
const loadedChunks = [];
vitalsWindow.EMBundleSplit = {
  loadChunk(name) {
    loadedChunks.push(name);
    return Promise.resolve({ send(snapshot, options) { vitalsSent.push({ snapshot, options }); return Promise.resolve(true); } });
  }
};
const vitalsSent = [];
vm.runInNewContext(read("web-vitals.js"), {
  window: vitalsWindow,
  document: vitalsWindow.document,
  localStorage: vitalsWindow.localStorage,
  navigator: vitalsWindow.navigator,
  setTimeout: vitalsWindow.setTimeout,
  clearTimeout: vitalsWindow.clearTimeout,
  console,
  Date,
  Math,
  Number,
  String,
  Array,
  Object,
  JSON
});
const vitals = vitalsWindow.EMWebVitals;
assert.ok(vitals, "web-vitals.js must expose window.EMWebVitals");
assert.equal(vitals.VERSION, "phase112-v1");
assert.equal(vitals.ENDPOINT, "/api/perf/vitals");
assert.equal(vitals.classify("lcp", 1900), "good");
assert.equal(vitals.classify("lcp", 3000), "needs-improvement");
assert.equal(vitals.classify("lcp", 4500), "poor");
assert.equal(vitals.classify("cls", 0.05), "good");
assert.equal(vitals.classify("inp", 600), "poor");
vitals.record("lcp", 2100);
vitals.record("cls", 0.03);
vitals.record("inp", 85);
const snap = vitals.snapshot();
assert.equal(snap.route, "/product-detail.html", "snapshot must strip query/hash");
assert.equal(snap.lang, "hi");
assert.equal(snap.metrics.length, 3);
assert.equal(snap.metrics.find((m) => m.name === "lcp").rating, "good");
assert.equal(JSON.stringify(snap).includes("secret"), false, "snapshot must never leak query strings");
const flushResult = vitals.flush();
assert.equal(flushResult.metrics.length, 3);
await new Promise((resolve) => setImmediate(resolve));
assert.deepEqual(loadedChunks, ["vitals-report"], "flush must lazy-load the vitals-report split chunk");
assert.equal(vitalsSent.length, 1, "lazy reporter must receive the snapshot");
assert.equal(vitalsSent[0].options.endpoint, "/api/perf/vitals");
console.log("  [PASS] Web Vitals collector classifies LCP/CLS/INP, strips query data and delegates to split reporter.");

// 4. Split reporter chunk: sanitizes, posts and queues retry only when needed
const reporterWindow = {
  localStorage: { getItem: () => null, setItem() {} },
  addEventListener() {},
  fetch: async (url, options) => {
    reporterCalls.push({ url, options });
    return { ok: true };
  },
  console
};
const reporterCalls = [];
vm.runInNewContext(read("chunks/vitals-report.js"), {
  window: reporterWindow,
  localStorage: reporterWindow.localStorage,
  addEventListener() {},
  fetch: reporterWindow.fetch,
  console,
  URL,
  JSON,
  String,
  Number,
  Array,
  Object,
  Math,
  Promise
});
const reporter = reporterWindow.EMVitalsReporter;
assert.ok(reporter, "vitals-report chunk must expose EMVitalsReporter");
const sanitized = reporter.sanitize({
  route: "/index.html?token=abc#frag",
  lang: "ta",
  metrics: [{ name: "lcp", value: 1800 }, { name: "bad", value: 1 }, { name: "cls", value: 0.02 }]
});
assert.equal(sanitized.route, "/index.html");
assert.equal(sanitized.metrics.length, 2);
assert.equal(await reporter.send({ route: "/index.html", lang: "en", metrics: [{ name: "lcp", value: 1700 }] }), true);
assert.equal(reporterCalls.length, 1);
assert.equal(reporterCalls[0].url, "/api/perf/vitals");
assert.equal(reporterCalls[0].options.method, "POST");
assert.equal(JSON.parse(reporterCalls[0].options.body).metrics[0].name, "lcp");
console.log("  [PASS] Split vitals reporter sanitizes and posts to the same-origin beacon endpoint.");

// 5. Bundle split loader sandbox
const splitNodes = [];
const splitWindow = {
  location: { pathname: "/index.html", href: "https://electromart.in/index.html" },
  document: {
    readyState: "complete",
    head: { appendChild(node) { splitNodes.push(node); } },
    documentElement: { appendChild(node) { splitNodes.push(node); } },
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        attributes: {},
        setAttribute(key, value) { this.attributes[key] = value; },
        hasAttribute(key) { return key in this.attributes; }
      };
    },
    addEventListener() {},
    querySelector() { return null; }
  },
  setTimeout() { return 1; },
  requestIdleCallback() { return 1; },
  console
};
vm.runInNewContext(read("bundle-split.js"), {
  window: splitWindow,
  document: splitWindow.document,
  setTimeout: splitWindow.setTimeout,
  requestIdleCallback: splitWindow.requestIdleCallback,
  console,
  encodeURIComponent
});
const split = splitWindow.EMBundleSplit;
assert.ok(split, "bundle-split.js must expose window.EMBundleSplit");
assert.equal(split.VERSION, "20261226a");
assert.ok(split.CHUNKS["vitals-report"], "CHUNKS must declare vitals-report");
assert.ok(split.CHUNKS["route-prefetch"], "CHUNKS must declare route-prefetch");
assert.equal(split.withVersion("chunks/vitals-report.js", "20261226a"), "chunks/vitals-report.js?v=20261226a");
const chunkPromise = split.loadChunk("vitals-report");
const injected = splitNodes.find((node) => node.tagName === "SCRIPT");
assert.ok(injected, "loadChunk must inject a script tag");
assert.equal(injected.src, "chunks/vitals-report.js?v=20261226a");
assert.equal(injected.async, true);
assert.equal(injected.attributes["data-em-chunk"], "vitals-report");
injected.onload();
assert.equal(await chunkPromise, true);
assert.equal(split.isLoaded("vitals-report"), true);
await assert.rejects(() => split.loadChunk("missing"), /Unknown ElectroMart chunk/);
console.log("  [PASS] Bundle split loader injects versioned async chunks, dedupes and rejects unknown chunks.");

// 6. Route prefetch chunk: public only, skips admin/auth/checkout/API and Save-Data
const prefetchNodes = [];
const prefetchWindow = {
  location: { pathname: "/index.html", href: "https://electromart.in/index.html", origin: "https://electromart.in" },
  navigator: {},
  document: {
    readyState: "complete",
    head: { appendChild(node) { prefetchNodes.push(node); } },
    documentElement: { appendChild(node) { prefetchNodes.push(node); } },
    addEventListener() {},
    createElement(tag) {
      return {
        tagName: tag.toUpperCase(),
        attributes: {},
        setAttribute(key, value) { this.attributes[key] = value; },
        hasAttribute(key) { return key in this.attributes; }
      };
    }
  },
  setTimeout(callback) { callback(); return 1; },
  clearTimeout() {},
  URL,
  console
};
vm.runInNewContext(read("chunks/route-prefetch.js"), {
  window: prefetchWindow,
  document: prefetchWindow.document,
  location: prefetchWindow.location,
  navigator: prefetchWindow.navigator,
  URL,
  setTimeout: prefetchWindow.setTimeout,
  clearTimeout: prefetchWindow.clearTimeout,
  console
});
const pf = prefetchWindow.EMRoutePrefetch;
assert.ok(pf, "route-prefetch chunk must expose EMRoutePrefetch");
assert.equal(pf.isEligibleUrl("/products.html"), true);
assert.equal(pf.isEligibleUrl("/products.html?id=1"), true);
assert.equal(pf.isEligibleUrl("/admin.html"), false, "admin pages must never be prefetched");
assert.equal(pf.isEligibleUrl("/admin-catalog.html"), false, "admin pages must never be prefetched");
assert.equal(pf.isEligibleUrl("/auth.html"), false, "auth pages must never be prefetched");
assert.equal(pf.isEligibleUrl("/checkout.html"), false, "checkout must never be prefetched");
assert.equal(pf.isEligibleUrl("/account.html"), false, "account must never be prefetched");
assert.equal(pf.isEligibleUrl("/api/products"), false, "APIs must never be prefetched");
assert.equal(pf.prefetch("/products.html"), true);
const prefetchLink = prefetchNodes.find((node) => node.tagName === "LINK");
assert.ok(prefetchLink, "prefetch must append a link rel=prefetch");
assert.equal(prefetchLink.rel, "prefetch");
assert.equal(prefetchLink.href, "https://electromart.in/products.html");
assert.equal(prefetchLink.attributes["data-em-prefetch"], "route");
assert.equal(pf.prefetch("/products.html"), false, "duplicate prefetch must be skipped");
prefetchWindow.navigator = { connection: { saveData: true, effectiveType: "4g" } };
assert.equal(pf.connectionAllowsPrefetch(), false, "Save-Data must disable route prefetch");
prefetchWindow.navigator = { connection: { saveData: false, effectiveType: "2g" } };
assert.equal(pf.connectionAllowsPrefetch(), false, "2g connections must disable route prefetch");
console.log("  [PASS] Route prefetch warms public storefront links only and respects Save-Data/slow networks.");

// 7. Service worker safe offline caching: auth/admin freshness preserved
class MockResponse {
  constructor(body, options = {}) {
    this.body = body;
    this.status = options.status || 200;
    this.ok = this.status >= 200 && this.status < 300;
    this.type = options.type || "basic";
    this.headers = {
      _map: Object.entries(options.headers || {}).reduce((acc, [k, v]) => {
        acc[k.toLowerCase()] = String(v);
        return acc;
      }, {}),
      get(name) { return this._map[String(name).toLowerCase()] || null; }
    };
  }
  clone() {
    return new MockResponse(this.body, { status: this.status, type: this.type, headers: this.headers._map });
  }
}
const swListeners = {};
const cacheStores = new Map();
const cacheOps = [];
function openCache(name) {
  if (!cacheStores.has(name)) cacheStores.set(name, new Map());
  return Promise.resolve({
    put(request, response) {
      cacheOps.push({ op: "put", cache: name, url: request.url });
      cacheStores.get(name).set(request.url, response);
      return Promise.resolve();
    },
    match(request) {
      const url = typeof request === "string" ? request : request.url;
      cacheOps.push({ op: "match", cache: name, url });
      return Promise.resolve(cacheStores.get(name).get(url) || null);
    },
    add(request) {
      const url = typeof request === "string" ? request : request.url;
      cacheStores.get(name).set(url, new MockResponse("precache:" + url));
      return Promise.resolve();
    }
  });
}
const swNetworkCalls = [];
let swResponder = null;
const swSelf = {
  location: { origin: "https://electromart.in" },
  addEventListener(type, handler) { swListeners[type] = handler; },
  skipWaiting() { return Promise.resolve(); },
  clients: { claim() { return Promise.resolve(); } }
};
const swSandbox = {
  self: swSelf,
  caches: {
    open: openCache,
    keys: () => Promise.resolve(Array.from(cacheStores.keys())),
    delete: (key) => { cacheStores.delete(key); return Promise.resolve(true); },
    match: (request) => {
      const url = typeof request === "string" ? request : request.url;
      for (const store of cacheStores.values()) {
        if (store.has(url)) return Promise.resolve(store.get(url));
      }
      return Promise.resolve(undefined);
    }
  },
  fetch: async (request) => {
    swNetworkCalls.push(request);
    if (swResponder) return swResponder(request);
    return new MockResponse("fresh:" + request.url, { status: 200, headers: { "Cache-Control": "no-cache" } });
  },
  Response: MockResponse,
  Request: class MockRequest { constructor(url) { this.url = url; } },
  URL,
  console,
  Promise,
  Set,
  Map,
  Array,
  Object,
  String,
  Number,
  JSON
};
swSandbox.self.caches = swSandbox.caches;
vm.runInNewContext(read("sw.js"), swSandbox);
assert.ok(swListeners.install && swListeners.activate && swListeners.fetch, "sw.js must register lifecycle listeners");
// Activate purges legacy Phase 96 caches
cacheStores.set("electromart-runtime-phase96-v1", new Map());
const activateWait = [];
swListeners.activate({ waitUntil(promise) { activateWait.push(promise); } });
await Promise.all(activateWait);
assert.equal(cacheStores.has("electromart-runtime-phase96-v1"), false, "activate must purge legacy caches");

async function dispatchSw(request) {
  let responsePromise = null;
  swListeners.fetch({
    request,
    respondWith(promise) { responsePromise = promise; },
    waitUntil(promise) { responsePromise = responsePromise || promise; }
  });
  if (!responsePromise) return null;
  return responsePromise;
}

// 7a. Admin navigation is network-only and never cached
cacheOps.length = 0;
swNetworkCalls.length = 0;
swResponder = () => new MockResponse("<html>admin fresh</html>", { status: 200, headers: { "Cache-Control": "no-store" } });
const adminReq = {
  url: "https://electromart.in/admin.html",
  method: "GET",
  mode: "navigate",
  destination: "document",
  cache: "default",
  headers: { get: () => null }
};
const adminRes = await dispatchSw(adminReq);
assert.equal(adminRes.body, "<html>admin fresh</html>");
assert.equal(swNetworkCalls.length, 1);
assert.equal(cacheOps.filter((op) => op.op === "put").length, 0, "admin navigation must never be written to cache");
assert.equal(cacheOps.filter((op) => op.op === "match").length, 0, "admin navigation must never be served from cache");

// 7b. Auth API is network-only and never cached/read
cacheOps.length = 0;
swNetworkCalls.length = 0;
swResponder = () => new MockResponse(JSON.stringify({ token: "fresh" }), { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const authReq = {
  url: "https://electromart.in/api/auth/me",
  method: "GET",
  mode: "cors",
  destination: "",
  cache: "default",
  headers: { get: () => null }
};
await dispatchSw(authReq);
assert.equal(swNetworkCalls.length, 1);
assert.equal(cacheOps.filter((op) => op.op === "put").length, 0, "auth API must never be cached");
assert.equal(cacheOps.filter((op) => op.op === "match").length, 0, "auth API must never read cache");

// 7c. Authorization-bearing request bypasses cache completely
cacheOps.length = 0;
const authHeaderReq = {
  url: "https://electromart.in/api/products",
  method: "GET",
  mode: "cors",
  destination: "",
  cache: "default",
  headers: { get: (name) => (String(name).toLowerCase() === "authorization" ? "Bearer secret" : null) }
};
await dispatchSw(authHeaderReq);
assert.equal(cacheOps.filter((op) => op.op === "put").length, 0, "Authorization requests must never be cached");

// 7d. Public catalog API is network-first and cached
cacheOps.length = 0;
swResponder = () => new MockResponse(JSON.stringify({ ok: true, products: [] }), { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=15" } });
const catalogReq = {
  url: "https://electromart.in/api/products",
  method: "GET",
  mode: "cors",
  destination: "",
  cache: "default",
  headers: { get: () => null }
};
const catalogRes = await dispatchSw(catalogReq);
assert.equal(catalogRes.status, 200);
assert.ok(cacheOps.some((op) => op.op === "put" && op.cache.includes("electromart-api-phase112-v2")), "public catalog API may be cached");

// 7e. Public navigation with no-store response must NOT be cached
cacheOps.length = 0;
swResponder = () => new MockResponse("<html>fresh</html>", { status: 200, headers: { "Cache-Control": "no-store" } });
const noStoreReq = {
  url: "https://electromart.in/index.html",
  method: "GET",
  mode: "navigate",
  destination: "document",
  cache: "default",
  headers: { get: () => null }
};
await dispatchSw(noStoreReq);
assert.equal(cacheOps.filter((op) => op.op === "put").length, 0, "no-store responses must never enter cache");

// 7f. Public navigation with cacheable response may be runtime-cached
cacheOps.length = 0;
swResponder = () => new MockResponse("<html>public storefront</html>", { status: 200, headers: { "Cache-Control": "no-cache" } });
const publicReq = {
  url: "https://electromart.in/laptops.html",
  method: "GET",
  mode: "navigate",
  destination: "document",
  cache: "default",
  headers: { get: () => null }
};
const publicRes = await dispatchSw(publicReq);
assert.equal(publicRes.status, 200);
assert.ok(cacheOps.some((op) => op.op === "put" && op.cache.includes("electromart-runtime-phase112-v2")), "public storefront navigation may be runtime-cached");

// 7g. Non-GET requests are never intercepted
let nonGetIntercepted = false;
swListeners.fetch({
  request: { url: "https://electromart.in/api/orders", method: "POST", headers: { get: () => null } },
  respondWith() { nonGetIntercepted = true; },
  waitUntil() {}
});
assert.equal(nonGetIntercepted, false, "non-GET requests must pass straight to the network");
console.log("  [PASS] Service worker keeps admin/auth/Authorization/no-store network-only and caches only safe public assets.");

// 8. Final Enterprise Grand Audit script runs green locally
const audit = spawnSync(process.execPath, [path.join(root, "backend/scripts/enterprise-grand-audit.js"), "--json"], {
  cwd: root,
  encoding: "utf8",
  timeout: 60000
});
assert.equal(audit.status, 0, `enterprise grand audit must pass locally: ${audit.stdout || audit.stderr}`);
const auditReport = JSON.parse(audit.stdout);
assert.equal(auditReport.ok, true);
assert.ok(auditReport.checks.length >= 6);
assert.ok(auditReport.checks.every((item) => item.status === "PASS"));
console.log(`  [PASS] Enterprise grand audit script passed ${auditReport.checks.length}/${auditReport.checks.length} checks.`);

// 9. 11-language parity remains intact; new files carry zero brand drift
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
const dict = win.EM_TRANSLATIONS;
const enKeys = Object.keys(dict.en).sort();
assert.ok(enKeys.length >= 4300, `expected full dictionary, saw ${enKeys.length}`);
const EN_ALLOW_SAME_AS_KEY = new Set(["of", "products", "claimed"]);
for (const lang of LANGS) {
  assert.ok(dict[lang], `missing ${lang} dictionary`);
  assert.equal(Object.keys(dict[lang]).length, enKeys.length, `${lang} key parity`);
  for (const key of enKeys) {
    const value = dict[lang][key];
    assert.equal(typeof value, "string", `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must be non-empty`);
    assert.ok(value.trim() !== key || (lang === "en" && EN_ALLOW_SAME_AS_KEY.has(key)), `${lang}.${key} must be translated`);
    assert.equal(FORBIDDEN_BRAND.test(value), false, `${lang}.${key} brand drift`);
  }
}
const newFiles = [
  "web-vitals.js",
  "bundle-split.js",
  "chunks/vitals-report.js",
  "chunks/route-prefetch.js",
  "sw.js",
  "backend/src/lib/webVitalsStore.js",
  "backend/src/routes/perfRoutes.js",
  "backend/src/routes/adminPerfRoutes.js",
  "backend/tests/phase112-perf-vitals.test.js"
];
for (const file of newFiles) {
  assert.equal(FORBIDDEN_BRAND.test(read(file)), false, `${file} must stay 100% ElectroMart`);
}
console.log(`  [PASS] 11 languages x ${enKeys.length} keys intact; Phase 112 assets are 100% ElectroMart branded.`);

// 10. Protected files + stash@{0} untouched
const PROTECTED_HASHES = {
  "backend/src/data/db.json": "E74EA0188865B3C8BD81CFD4776CAB36787A8807F48EFEEF5AFE3DDF4A878520",
  "backend/src/data/db.json.bak": "E74EA0188865B3C8BD81CFD4776CAB36787A8807F48EFEEF5AFE3DDF4A878520",
  "backend/.env": "316C5054DAB13586171323BD9E16A6EAF62806F5A9E415314D0FC7E88D248F40",
  "opencode.json": "A148B70CBD868229B0AEEC1C64F01DF2928B2746C4EDE3A9BA5E9B665009D93E"
};
for (const [file, expected] of Object.entries(PROTECTED_HASHES)) {
  assert.ok(exists(file), `${file} must exist`);
  assert.equal(sha256(file), expected, `${file} hash drifted`);
}
const stash = spawnSync("git", ["rev-parse", "--verify", "stash@{0}"], { cwd: root, encoding: "utf8" });
assert.equal(stash.status, 0, "stash@{0} must remain present");
assert.equal(stash.stdout.trim(), "9c80ec0f7004824b52f1b932c3ac1495b1117685", "stash@{0} must remain untouched");
console.log("  [PASS] Protected file hashes and stash@{0} are unchanged.");

console.log("======================================================================");
console.log("ALL PHASE 112 CORE WEB VITALS, SPLITTING, PWA & GRAND AUDIT CHECKS PASSED");
console.log("======================================================================");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
