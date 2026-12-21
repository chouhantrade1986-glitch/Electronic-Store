/*
 * Phase 106 - Pan-India Logistics Zone Matrix & Seller KYC Onboarding contract:
 *   1. admin-logistics.html wires PWA/SEO head, script order and 11-language keys.
 *   2. admin-logistics.js exposes four-zone matrix, PIN simulator and KYC queue.
 *   3. admin-logistics.css is responsive (mobile + RTL) with table overflow.
 *   4. seller-onboarding.html is public, indexable, footer-enabled and SEO complete.
 *   5. seller-onboarding.js validates GSTIN/PAN/IFSC/PIN/State and lifecycle.
 *   6. admin-shared.js registers Logistics & KYC nav; footer links to seller onboarding.
 *   7. Backend routes mount, admin + 2FA gated and write-lock aware.
 *   8. All 157 p106_* keys exist in all 11 dictionaries, zero raw keys, pure brand.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const exists = (file) => fs.existsSync(path.join(root, file));

const LANGS = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;

console.log("======================================================================");
console.log("=== Phase 106 - Pan-India Logistics Zone Matrix & Seller KYC QA ====");
console.log("======================================================================");

for (const file of [
  "admin-logistics.html",
  "admin-logistics.js",
  "admin-logistics.css",
  "seller-onboarding.html",
  "seller-onboarding.js",
  "seller-onboarding.css",
  "backend/src/lib/logisticsMatrix.js",
  "backend/src/routes/logisticsRoutes.js",
  "backend/tests/phase106-logistics-kyc.test.js"
]) {
  assert.ok(exists(file), `${file} must exist`);
}

const html = read("admin-logistics.html");
const js = read("admin-logistics.js");
const css = read("admin-logistics.css");
const sellerHtml = read("seller-onboarding.html");
const sellerJs = read("seller-onboarding.js");
const sellerCss = read("seller-onboarding.css");
const shared = read("admin-shared.js");
const footer = read("footer.js");
const server = read("backend/src/server.js");
const routes = read("backend/src/routes/logisticsRoutes.js");
const writeLock = read("backend/src/middleware/writeLockMiddleware.js");

// 1. Admin HTML contract
const head = (/<head[\s>][\s\S]*?<\/head>/i.exec(html) || [""])[0];
assert.match(head, /rel="manifest"\s+href="manifest\.webmanifest"/);
assert.match(head, /name="theme-color"[^>]+content="#0f172a"/i);
assert.match(head, /rel="apple-touch-icon"[^>]+href="icons\/icon-192\.png"/i);
assert.match(head, /href="pwa\.css\?v=20261218a"/);
assert.match(html, /<script\s+src="pwa\.js\?v=20261218a"\s+defer><\/script>/);
assert.match(head, /rel="canonical"\s+href="https:\/\/electromart\.in\/admin-logistics\.html"/);
assert.match(head, /name="robots"[^>]+content="noindex, nofollow"/);
assert.match(head, /property="og:title"/);
assert.match(head, /name="twitter:card"/);
assert.match(html, /href="admin-logistics\.css\?v=20261221b"/);
assert.ok(html.indexOf("translations.js") < html.indexOf("products-data.js"));
assert.ok(html.indexOf("products-data.js") < html.indexOf("admin-shared.js"));
assert.ok(html.indexOf("admin-shared.js") < html.indexOf("admin-logistics.js"));
assert.ok(html.indexOf("admin-logistics.js") < html.indexOf("</body>"));
for (const marker of ["p106ZoneGrid", "p106ZoneSla_local", "p106ZoneRate_local", "p106ZoneSla_metro", "p106ZoneRate_metro", "p106ZoneSla_rest", "p106ZoneRate_rest", "p106ZoneSla_special", "p106ZoneRate_special", "p106FreeThreshold", "p106CodEnabled", "p106SimPincode", "p106RunSimBtn", "p106SellersTable", "p106SellersBody"]) {
  assert.ok(html.includes(marker), `admin-logistics.html must include #${marker}`);
}
for (const zoneLabel of ["Local / Intra-City", "Metro-to-Metro", "Rest of India", "North-East", "Ladakh"]) {
  assert.ok(html.includes(zoneLabel), `admin-logistics.html must describe ${zoneLabel}`);
}
assert.doesNotMatch(html.replace(/amazon-theme\.css/g, ""), FORBIDDEN_BRAND, "admin-logistics.html must be ElectroMart-only");
console.log("  [PASS] admin-logistics.html metadata, four-zone matrix, simulator and queue verified.");

// 2. Admin JS contract
assert.doesNotMatch(js, FORBIDDEN_BRAND, "admin-logistics.js must be ElectroMart-only");
for (const endpoint of ["/admin/logistics/config", "/admin/logistics/sellers", "/admin/logistics/simulate", "/lifecycle"]) {
  assert.ok(js.includes(endpoint), `admin-logistics.js must call ${endpoint}`);
}
for (const hook of [
  "window.EMLogisticsAdmin",
  "inferZoneFromPincode",
  "calculateLocalQuote",
  "renderTopbar('logistics')",
  "pending_kyc",
  "verified",
  "active_partner",
  "commissionTier",
  "validateGstin",
  "validatePan",
  "validateIfsc"
]) {
  assert.ok(js.includes(hook), `admin-logistics.js must include ${hook}`);
}
assert.ok(new vm.Script(js, { filename: "admin-logistics.js" }), "admin-logistics.js must parse cleanly");
console.log("  [PASS] admin-logistics.js zone config, simulator, KYC queue and lifecycle hooks verified.");

// 3. Admin CSS contract
assert.doesNotMatch(css, FORBIDDEN_BRAND, "admin-logistics.css must be ElectroMart-only");
assert.match(css, /html\[dir="rtl"\]/);
assert.match(css, /@media \(max-width: 600px\)/);
assert.match(css, /overflow-x: auto/);
assert.match(css, /min-width: 0/);
console.log("  [PASS] admin-logistics.css responsive, RTL and table overflow rules verified.");

// 4. Seller onboarding public HTML contract
const sHead = (/<head[\s>][\s\S]*?<\/head>/i.exec(sellerHtml) || [""])[0];
assert.match(sHead, /rel="canonical"\s+href="https:\/\/electromart\.in\/seller-onboarding\.html"/);
assert.match(sHead, /name="robots"[^>]+content="index, follow/);
assert.match(sHead, /name="description"[^>]+content="[^"]{40,}"/);
assert.match(sHead, /property="og:title"/);
assert.match(sHead, /name="twitter:card"/);
assert.match(sellerHtml, /<script\s+src="footer\.js"><\/script>/);
assert.equal((sellerHtml.match(/<script\s+src="footer\.js"><\/script>/g) || []).length, 1, "footer.js must load exactly once");
assert.ok(sellerHtml.indexOf("translations.js") < sellerHtml.indexOf("footer.js"), "footer.js must load after translations.js");
assert.ok(sellerHtml.indexOf("translations.js") < sellerHtml.indexOf("products-data.js"));
assert.ok(sellerHtml.indexOf("products-data.js") < sellerHtml.indexOf("universal-i18n-bus.js"));
assert.ok(sellerHtml.indexOf("universal-i18n-bus.js") < sellerHtml.indexOf("header.js"));
assert.ok(sellerHtml.indexOf("header.js") < sellerHtml.indexOf("seller-onboarding.js"));
for (const marker of ["p106SellerForm", "p106Gstin", "p106Pan", "p106Ifsc", "p106State", "p106Pincode", "p106Terms", "p106SuccessBox", "p106TrackSection"]) {
  assert.ok(sellerHtml.includes(marker), `seller-onboarding.html must include #${marker}`);
}
assert.doesNotMatch(sellerHtml.replace(/amazon-theme\.css/g, ""), FORBIDDEN_BRAND, "seller-onboarding.html must be ElectroMart-only");
console.log("  [PASS] seller-onboarding.html public indexable SEO head, footer and KYC form verified.");

// 5. Seller onboarding JS contract
assert.doesNotMatch(sellerJs, FORBIDDEN_BRAND, "seller-onboarding.js must be ElectroMart-only");
for (const hook of [
  "window.EMSellerOnboarding",
  "validateGstin",
  "validatePan",
  "validateIfsc",
  "validatePincode",
  "validateIndianState",
  "validateSellerForm",
  "submitApplication",
  "trackApplication",
  "INDIAN_STATES_AND_UTS",
  "pending_kyc"
]) {
  assert.ok(sellerJs.includes(hook), `seller-onboarding.js must include ${hook}`);
}
assert.ok(new vm.Script(sellerJs, { filename: "seller-onboarding.js" }), "seller-onboarding.js must parse cleanly");
assert.doesNotMatch(sellerCss, FORBIDDEN_BRAND, "seller-onboarding.css must be ElectroMart-only");
assert.match(sellerCss, /html\[dir="rtl"\]/);
assert.match(sellerCss, /@media \(max-width: 600px\)/);
console.log("  [PASS] seller-onboarding.js KYC validators, lifecycle and responsive RTL CSS verified.");

// 6. Navigation + footer links
assert.match(shared, /id:\s*'logistics',\s*file:\s*'admin-logistics\.html'/);
assert.match(shared, /key:\s*'p106_logistics_desk'/);
assert.match(footer, /href="seller-onboarding\.html"/);
assert.ok(read("index.html").includes('href="seller-onboarding.html" data-i18n="footer_sell"'), "index.html footer must link to seller-onboarding.html");
console.log("  [PASS] admin nav and Sell on ElectroMart footer links verified.");

// 7. Backend routes, 2FA and write-lock contract
assert.match(server, /require\("\.\/routes\/logisticsRoutes"\)/);
assert.match(server, /app\.use\("\/api", logisticsRoutes\)/);
assert.match(routes, /router\.get\("\/logistics\/zones"/);
assert.match(routes, /router\.post\("\/logistics\/quote"/);
assert.match(routes, /router\.post\("\/seller\/onboarding"/);
assert.match(routes, /router\.get\("\/seller\/onboarding\/:id"/);
for (const marker of [
  'router.put("/admin/logistics/config", requireAuth, requireAdmin, requireAdminTwoFactorSession',
  '"/admin/logistics/sellers/:id/lifecycle",'
]) {
  const idx = routes.indexOf(marker);
  assert.ok(idx >= 0, `logisticsRoutes.js must define ${marker}`);
  const rest = routes.slice(idx);
  const nextRoute = rest.slice(marker.length).search(/\nrouter\.(get|post|put)\(/);
  const snippet = nextRoute === -1 ? rest : rest.slice(0, marker.length + nextRoute);
  assert.match(snippet, /withWriteLock/);
  assert.match(snippet, /recordAdminAudit\(/);
  assert.match(snippet, /writeDb\(db\)/);
}
assert.match(writeLock, /logistics\\\/config/);
assert.match(writeLock, /seller\\\/onboarding/);
console.log("  [PASS] Backend logistics routes, 2FA gating, write-lock and audit verified.");

// 8. i18n contract
const win = { location: { pathname: "/admin-logistics.html" } };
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
  console
});
const dictionaries = win.EM_TRANSLATIONS;
assert.ok(dictionaries && dictionaries.en, "translations.js must expose EM_TRANSLATIONS");

const htmlKeys = [...new Set([
  ...[...html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/gi)].map((m) => m[1]),
  ...[...sellerHtml.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/gi)].map((m) => m[1])
])];
const jsKeys = [...new Set([
  ...[...js.matchAll(/p106_[a-z0-9_]+/g)].map((m) => m[0]),
  ...[...sellerJs.matchAll(/p106_[a-z0-9_]+/g)].map((m) => m[0])
])].filter((key) => key !== "p106_zone_");
const allKeys = [...new Set([...htmlKeys, ...jsKeys])];
const p106Keys = allKeys.filter((key) => key.startsWith("p106_"));
assert.equal(p106Keys.length, 157, `expected 157 Phase 106 keys, saw ${p106Keys.length}`);
for (const lang of LANGS) {
  assert.ok(dictionaries[lang], `missing ${lang} dictionary`);
  for (const key of allKeys) {
    const value = dictionaries[lang][key];
    assert.equal(typeof value, "string", `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    assert.notEqual(value, key, `${lang}.${key} must not leak the raw key`);
    assert.doesNotMatch(value, FORBIDDEN_BRAND, `${lang}.${key} must be ElectroMart-only`);
  }
}
assert.match(dictionaries.hi.p106_logistics_desk, /[\u0900-\u097F]/);
assert.match(dictionaries.ta.p106_logistics_desk, /[\u0B80-\u0BFF]/);
assert.match(dictionaries.ur.p106_logistics_desk, /[\u0600-\u06FF]/);
assert.match(dictionaries.gu.p106_logistics_desk, /[\u0A80-\u0AFF]/);
assert.match(dictionaries.pa.p106_logistics_desk, /[\u0A00-\u0A7F]/);
const defs = (read("translations.js").match(/"p106_[a-z0-9_]+"\s*:/g) || []).length;
assert.equal(defs, 157 * 11, "Phase 106 i18n block must contain exactly one definition per key per language");
console.log(`  [PASS] All 11 languages cover ${p106Keys.length} p106_* keys with zero duplicates, raw leaks or brand drift.`);

console.log("======================================================================");
console.log("ALL PHASE 106 PAN-INDIA LOGISTICS & SELLER KYC CONTRACT CHECKS PASSED");
console.log("======================================================================");
