/*
 * Phase 113 — Production Truth & Observability
 * Admin dashboard revenue eligibility, honest zero-states, consistent 2FA
 * headers, client/server error-boundary telemetry, release/health metadata
 * and 11-language dictionary parity.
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
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b|अमेज़न|अमेजन|अमेजॉन|அமேசான்|అమెజాన్|ಅಮೆಜಾನ್|ആമസോൺ|অ্যামাজন|अॅमझॉन|ایمیزون|ਅਮੇਜ਼ਨ|એમેઝોન/i;
const NATIVE_SCRIPTS = {
  hi: /[\u0900-\u097F]/,
  mr: /[\u0900-\u097F]/,
  ta: /[\u0B80-\u0BFF]/,
  te: /[\u0C00-\u0C7F]/,
  kn: /[\u0C80-\u0CFF]/,
  ml: /[\u0D00-\u0D7F]/,
  bn: /[\u0980-\u09FF]/,
  ur: /[\u0600-\u06FF]/,
  pa: /[\u0A00-\u0A7F]/,
  gu: /[\u0A80-\u0AFF]/
};

console.log("======================================================================");
console.log("=== Phase 113 — Production Truth & Observability =====================");
console.log("======================================================================");

// 1. Required files exist
for (const file of [
  "error-boundary.js",
  "admin-dashboard.js",
  "admin-dashboard.html",
  "admin-audit.js",
  "admin-audit.html",
  "translations.js",
  "backend/src/lib/errorBoundaryStore.js",
  "backend/src/routes/perfRoutes.js",
  "backend/src/routes/adminPerfRoutes.js",
  "backend/src/routes/adminRoutes.js",
  "backend/src/lib/runtimeHealth.js",
  "backend/tests/phase113-observability.test.js"
]) {
  assert.ok(exists(file), `${file} must exist`);
}
console.log("  [PASS] Phase 113 client telemetry, admin views, backend store/routes and tests exist.");

// 2. Dashboard honest copy, IDs and MFA header consistency
const dashboardHtml = read("admin-dashboard.html");
const dashboardJs = read("admin-dashboard.js");
for (const stale of [
  "+14% vs yesterday",
  "Awaiting Easy Ship pickup",
  "Units below threshold",
  "Requires staff inspection",
  "Good Standing | Top Rated",
  "3 tasks requiring action",
  "2 Unshipped",
  "751 active products",
  "751 SKUs",
  "+14% Growth",
  "1 Pending",
  "Easy Ship"
]) {
  assert.equal(dashboardHtml.includes(stale), false, `stale hardcoded copy must be removed: ${stale}`);
}
for (const id of [
  "kpiTodaysSales",
  "kpiSalesGrowth",
  "kpiPendingOrders",
  "kpiLowStock",
  "kpiPendingClaims",
  "kpiAccountHealth",
  "queueCountBadge",
  "cardOrdersBadge",
  "cardInventoryCount",
  "cardReturnsBadge",
  "cardInventoryDesc",
  "emDashboardReleaseStrip",
  "emDashboardHealthStatus",
  "emDashboardReleaseTag"
]) {
  assert.ok(dashboardHtml.includes(`id="${id}"`), `admin-dashboard.html must keep #${id}`);
}
assert.ok(dashboardJs.includes("X-Admin-2FA-Session"), "dashboard must send the 2FA session header");
assert.ok(dashboardJs.includes("function buildAdminHeaders"), "dashboard must centralize admin headers");
assert.ok(dashboardJs.includes("readAdminMfaSessionHeader"));
assert.ok(dashboardJs.includes("REVENUE_EXCLUDED_ORDER_STATUSES"));
assert.ok(dashboardJs.includes("isRevenueEligibleOrder"));
assert.ok(dashboardJs.includes("isRevenueExcludedOrder"));
assert.ok(dashboardJs.includes("function fetchAdminJson(path, options)"), "admin JSON fetch must accept retry options");
assert.ok(dashboardJs.includes("502") && dashboardJs.includes("503") && dashboardJs.includes("504"), "cold-start retries must cover 502/503/504");
assert.ok(dashboardJs.includes("p113_no_pending_actions"), "action queue must support honest zero state");
assert.ok(dashboardJs.includes("reportBoundaryError"), "dashboard errors must feed the client boundary");
assert.ok(dashboardHtml.includes("emDashboardReleaseStrip"));
console.log("  [PASS] Dashboard honest KPI/queue states, consistent 2FA headers and cold-start retry verified.");

// 3. Audit page release/health/telemetry panel and server trail wiring
const auditHtml = read("admin-audit.html");
const auditJs = read("admin-audit.js");
for (const id of [
  "kpiTotalAudit",
  "kpiOrderAudits",
  "kpiCatalogAudits",
  "kpiRefundAudits",
  "auditSearchInput",
  "auditCategoryFilter",
  "auditCountMeta",
  "auditTableBody",
  "refreshAuditBtn",
  "emReleaseHealthPanel",
  "emReleaseTag",
  "emReleaseVersion",
  "emReleaseCommit",
  "emHealthStatus",
  "emHealthUpdatedAt",
  "emErrorTelemetryStatus",
  "emAuditSourceStatus"
]) {
  assert.ok(auditHtml.includes(`id="${id}"`), `admin-audit.html must expose #${id}`);
}
assert.ok(auditJs.includes("/admin/audit-trail"));
assert.ok(auditJs.includes("/admin/perf/errors"));
assert.ok(auditJs.includes("/health"));
assert.ok(auditJs.includes("X-Admin-2FA-Session"));
assert.ok(auditJs.includes("p113_local_audit_locked"), "locked 2FA state must fall back honestly");
assert.ok(auditJs.includes("p113_local_audit_fallback"), "offline state must fall back honestly");
assert.ok(auditJs.includes("reportBoundaryError"));
console.log("  [PASS] Audit page release/health panel, server audit trail and telemetry summary wired with fallbacks.");

// 4. Script order and Phase 96/112 PWA/RUM markers preserved
for (const [label, html, pageScript] of [
  ["admin-dashboard.html", dashboardHtml, "admin-dashboard.js"],
  ["admin-audit.html", auditHtml, "admin-audit.js"]
]) {
  const boundaryIndex = html.indexOf("error-boundary.js?v=20261227a");
  const pageIndex = html.indexOf(`${pageScript}?v=20261227a`);
  const pwaIndex = html.indexOf('pwa.js?v=20261218a');
  const splitIndex = html.indexOf('bundle-split.js?v=20261226a');
  const vitalsIndex = html.indexOf('web-vitals.js?v=20261226a');
  const inrIndex = html.indexOf("inr-format.js?v=20261225a");
  assert.ok(boundaryIndex > 0, `${label} must load error-boundary.js`);
  assert.ok(pageIndex > boundaryIndex, `${label} must load error-boundary before ${pageScript}`);
  assert.ok(inrIndex > 0, `${label} must keep inr-format.js`);
  assert.ok(pwaIndex > 0 && splitIndex > 0 && vitalsIndex > 0, `${label} must keep PWA/split/vitals markers`);
  assert.ok(splitIndex < vitalsIndex, `${label} bundle-split must load before web-vitals`);
  assert.ok(html.includes('pwa.js?v=20261218a" defer'));
  assert.ok(html.includes('bundle-split.js?v=20261226a" defer'));
  assert.ok(html.includes('web-vitals.js?v=20261226a" defer'));
  assert.ok(html.includes('rel="manifest"'));
  assert.ok(html.includes('name="theme-color"'));
}
console.log("  [PASS] Admin pages keep manifest/PWA/RUM deferrals and load Phase 113 boundary before page scripts.");

// 5. Client error-boundary sandbox behavior
const pendingFetches = [];
const boundaryWindow = {
  location: { pathname: "/admin-dashboard.html" },
  localStorage: { getItem: (key) => (key === "electromart_lang_v1" ? "hi" : null) },
  navigator: { onLine: true },
  URL,
  setTimeout: (callback) => { callback(); return 1; },
  fetch: (url, options) => { pendingFetches.push({ url, options }); return Promise.resolve({ ok: true }); },
  addEventListener() {}
};
vm.runInNewContext(read("error-boundary.js"), {
  window: boundaryWindow,
  localStorage: boundaryWindow.localStorage,
  navigator: boundaryWindow.navigator,
  fetch: boundaryWindow.fetch,
  URL,
  setTimeout: boundaryWindow.setTimeout,
  console,
  JSON,
  String,
  Number,
  Array,
  Object,
  Date,
  Promise,
  RegExp,
  Math,
  encodeURIComponent
});
const boundary = boundaryWindow.EMErrorBoundary;
assert.ok(boundary, "error-boundary.js must expose window.EMErrorBoundary");
assert.equal(boundary.sanitizeRoute("/admin-dashboard.html?token=secret#top"), "/admin-dashboard.html");
assert.equal(boundary.sanitizeRoute("/orders/123456/items"), "/orders/:id/items");
const scrubbed = boundary.sanitizeMessage("Bearer abc.def.ghi user@example.test +919876543210 otp=99887766");
assert.equal(/abc\.def\.ghi|user@example\.test|9876543210|99887766/.test(scrubbed), false, "client scrub must remove PII/secrets");
const report = boundary.captureBoundary("admin-dashboard", new TypeError("load failed for user@example.test"), "loadAlerts");
assert.equal(report.kind, "boundary");
assert.equal(report.component, "admin-dashboard");
assert.equal(report.action, "loadAlerts");
assert.equal(report.lang, "hi");
assert.equal(report.route, "/admin-dashboard.html");
assert.equal(report.message.includes("user@example.test"), false);
for (let index = 0; index < boundary.MAX_PENDING + 12; index += 1) {
  boundary.report("Error " + index, { kind: "boundary", component: "test" });
}
assert.equal(boundary.getPending().length, boundary.MAX_PENDING, "client queue must stay bounded");
boundary.clear();
boundary.record({ kind: "promise", message: "offline fetch failed", route: "/cart.html?x=1" });
assert.equal(boundary.getPending()[0].kind, "unhandledrejection");
assert.equal(boundary.getPending()[0].route, "/cart.html");
console.log("  [PASS] Client error-boundary scrubs PII, bounds its queue and normalizes kinds/routes.");

// 6. Backend production-truth contracts
const adminRoutes = read("backend/src/routes/adminRoutes.js");
assert.ok(adminRoutes.includes("REVENUE_EXCLUDED_ORDER_STATUSES"));
assert.ok(adminRoutes.includes("isRevenueEligibleOrder(order)"));
assert.ok(adminRoutes.includes("revenueEligibleOrders: eligibleRevenueOrders.length"));
assert.ok(adminRoutes.includes("excludedRevenueOrders: excludedRevenueOrders.length"));
assert.ok(adminRoutes.includes("averageOrderValue"));
assert.ok(adminRoutes.includes("release: buildReleaseMetadata()"));
assert.ok(adminRoutes.includes("source: \"server\""));
const adminPerfRoutes = read("backend/src/routes/adminPerfRoutes.js");
assert.ok(adminPerfRoutes.includes("router.use(requireAuth, requireAdmin, requireAdminTwoFactorSession)"));
assert.ok(adminPerfRoutes.includes('router.get("/errors"'));
const perfRoutes = read("backend/src/routes/perfRoutes.js");
assert.ok(perfRoutes.includes('router.post("/errors"'));
assert.ok(perfRoutes.includes("INVALID_ERROR_REPORT"));
const runtimeHealth = read("backend/src/lib/runtimeHealth.js");
assert.ok(runtimeHealth.includes("releaseTag"));
assert.ok(runtimeHealth.includes("RELEASE_TAG"));
const errorStore = read("backend/src/lib/errorBoundaryStore.js");
assert.ok(errorStore.includes("MAX_REPORTS"));
assert.ok(errorStore.includes("recordServerError"));
assert.ok(read("backend/src/middleware/requestContextMiddleware.js").includes("recordServerError"));
console.log("  [PASS] Backend revenue eligibility, audit release metadata, 2FA-gated error summary and error store wired.");

// 7. 11-language Phase 113 dictionary parity, native scripts and brand safety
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
const p113 = win.PHASE113_PRODUCTION_TRUTH_I18N;
assert.ok(p113, "translations.js must expose PHASE113_PRODUCTION_TRUTH_I18N");
const p113Keys = Object.keys(p113.en);
assert.ok(p113Keys.length >= 45, `expected Phase 113 dictionary, saw ${p113Keys.length}`);
const frontendSource = [dashboardHtml, dashboardJs, auditHtml, auditJs].join("\n");
for (const key of p113Keys) {
  assert.ok(frontendSource.includes(key), `defined key must be referenced: ${key}`);
  assert.ok(key.startsWith("p113_"), `unexpected Phase 113 key prefix: ${key}`);
}
const referencedP113 = [...frontendSource.matchAll(/p113_[a-z0-9_]+/g)].map((match) => match[0]);
for (const key of new Set(referencedP113)) {
  assert.ok(p113Keys.includes(key), `referenced key must be defined: ${key}`);
}
const dict = win.EM_TRANSLATIONS;
for (const lang of LANGS) {
  assert.ok(p113[lang], `missing Phase 113 ${lang}`);
  assert.equal(Object.keys(p113[lang]).length, p113Keys.length, `${lang} Phase 113 key parity`);
  let nativeCount = 0;
  for (const key of p113Keys) {
    const value = p113[lang][key];
    assert.equal(typeof value, "string", `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must be non-empty`);
    assert.equal(FORBIDDEN_BRAND.test(value), false, `${lang}.${key} brand drift`);
    assert.equal(dict[lang][key], value, `${lang}.${key} must be merged into dictionaries`);
    if (lang !== "en") {
      if (NATIVE_SCRIPTS[lang].test(value)) nativeCount += 1;
    }
  }
  if (lang !== "en") {
    assert.ok(nativeCount / p113Keys.length >= 0.8, `${lang} Phase 113 values must use native script (${nativeCount}/${p113Keys.length})`);
  }
}
const enKeys = Object.keys(dict.en);
for (const lang of LANGS) {
  assert.equal(Object.keys(dict[lang]).length, enKeys.length, `${lang} full dictionary parity`);
}
for (const file of [
  "error-boundary.js",
  "backend/src/lib/errorBoundaryStore.js",
  "backend/src/routes/perfRoutes.js",
  "backend/src/routes/adminPerfRoutes.js",
  "backend/tests/phase113-observability.test.js"
]) {
  assert.equal(FORBIDDEN_BRAND.test(read(file)), false, `${file} must stay 100% ElectroMart branded`);
}
for (const file of ["admin-dashboard.html", "admin-audit.html"]) {
  const stripped = read(file)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "");
  const visibleText = (stripped.match(/>([^<]+)</g) || []).join(" ");
  assert.equal(FORBIDDEN_BRAND.test(visibleText), false, `${file} visible text must stay 100% ElectroMart branded`);
}
console.log(`  [PASS] 11 languages x ${p113Keys.length} Phase 113 keys (${enKeys.length} total each) with native scripts and pure ElectroMart branding.`);

// 8. Protected files + stash@{0} untouched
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
console.log("ALL PHASE 113 PRODUCTION TRUTH & OBSERVABILITY CHECKS PASSED");
console.log("======================================================================");
