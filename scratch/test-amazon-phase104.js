/*
 * Phase 104 - National Order Operations & Dispatch Desk contract:
 *   1. admin-dispatch.html wires PWA/SEO head, script order and 11-language keys.
 *   2. admin-dispatch.js exposes courier assignment, AWB, lifecycle, manifests,
 *      GST invoice preview/print/download and multilingual alert previews.
 *   3. admin-dispatch.css is responsive (mobile + RTL) and contains table overflow.
 *   4. admin-shared.js registers the Dispatch Desk department navigation entry.
 *   5. Backend dispatch routes are mounted, admin + 2FA gated and write-lock aware.
 *   6. All 122 p104_* keys exist in all 11 dictionaries, zero raw keys, pure brand.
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
console.log("=== Phase 104 - National Order Operations & Dispatch Desk QA ========");
console.log("======================================================================");

for (const file of [
  "admin-dispatch.html",
  "admin-dispatch.js",
  "admin-dispatch.css",
  "backend/src/lib/dispatchDesk.js",
  "backend/src/routes/dispatchRoutes.js",
  "backend/tests/phase104-dispatch-desk.test.js"
]) {
  assert.ok(exists(file), `${file} must exist`);
}

const html = read("admin-dispatch.html");
const js = read("admin-dispatch.js");
const css = read("admin-dispatch.css");
const shared = read("admin-shared.js");
const server = read("backend/src/server.js");
const routes = read("backend/src/routes/dispatchRoutes.js");
const writeLock = read("backend/src/middleware/writeLockMiddleware.js");
const gstInvoice = read("backend/src/lib/gstInvoice.js");

// 1. HTML contract
const head = (/<head[\s>][\s\S]*?<\/head>/i.exec(html) || [""])[0];
assert.match(head, /rel="manifest"\s+href="manifest\.webmanifest"/);
assert.match(head, /name="theme-color"[^>]+content="#0f172a"/i);
assert.match(head, /rel="apple-touch-icon"[^>]+href="icons\/icon-192\.png"/i);
assert.match(head, /href="pwa\.css\?v=20261218a"/);
assert.match(html, /<script\s+src="pwa\.js\?v=20261218a"\s+defer><\/script>/);
assert.match(head, /rel="canonical"\s+href="https:\/\/electromart\.in\/admin-dispatch\.html"/);
assert.match(head, /name="robots"[^>]+content="noindex, nofollow"/);
assert.match(head, /property="og:title"/);
assert.match(head, /name="twitter:card"/);
assert.match(html, /href="admin-dispatch\.css\?v=20261221b"/);
assert.ok(html.indexOf("translations.js") < html.indexOf("products-data.js"));
assert.ok(html.indexOf("products-data.js") < html.indexOf("admin-shared.js"));
assert.ok(html.indexOf("admin-shared.js") < html.indexOf("admin-dispatch.js"));
assert.ok(html.indexOf("admin-dispatch.js") < html.indexOf("</body>"));
for (const marker of ["p104OrdersTable", "p104ManifestModal", "p104InvoiceModal", "p104AlertModal", "p104KpiTotal", "p104OrdersBody"]) {
  assert.ok(html.includes(marker), `admin-dispatch.html must include #${marker}`);
}
assert.doesNotMatch(html.replace(/amazon-theme\.css/g, ""), FORBIDDEN_BRAND, "admin-dispatch.html must be ElectroMart-only");
console.log("  [PASS] admin-dispatch.html metadata, script order, modals and branding verified.");

// 2. JS contract
assert.doesNotMatch(js, FORBIDDEN_BRAND, "admin-dispatch.js must be ElectroMart-only");
for (const partner of ["Delhivery", "BlueDart", "Shiprocket", "DTDC", "Ecom Express"]) {
  assert.ok(js.includes(partner), `admin-dispatch.js must support ${partner}`);
  assert.ok(routes.includes(partner), `dispatchRoutes.js must support ${partner}`);
}
for (const stage of ["confirmed", "packed", "manifested", "in_transit", "out_for_delivery", "delivered"]) {
  assert.ok(js.includes(stage), `admin-dispatch.js must handle stage ${stage}`);
}
for (const endpoint of [
  "/admin/dispatch/couriers",
  "/admin/dispatch/orders",
  "/admin/dispatch/manifests",
  "/assign",
  "/status",
  "/invoice",
  "/alerts",
  "/alerts/trigger"
]) {
  assert.ok(js.includes(endpoint), `admin-dispatch.js must call ${endpoint}`);
}
for (const hook of [
  "window.EMDispatchDesk",
  "buildLocalInvoice",
  "buildLocalInvoiceHtml",
  "buildLocalAlerts",
  "generateLocalAwb",
  "validateAwb",
  "inferStateFromPincode",
  "renderTopbar('dispatch')"
]) {
  assert.ok(js.includes(hook), `admin-dispatch.js must expose ${hook}`);
}
const script = new vm.Script(js, { filename: "admin-dispatch.js" });
assert.ok(script, "admin-dispatch.js must parse cleanly");
console.log("  [PASS] admin-dispatch.js courier, AWB, lifecycle, invoice, manifest and alert contracts verified.");

// 3. CSS contract
assert.doesNotMatch(css, FORBIDDEN_BRAND, "admin-dispatch.css must be ElectroMart-only");
assert.match(css, /html\[dir="rtl"\]/);
assert.match(css, /@media \(max-width: 600px\)/);
assert.match(css, /overflow-x: auto/);
assert.match(css, /min-width: 0/);
assert.match(css, /@media print/);
console.log("  [PASS] admin-dispatch.css responsive, RTL, table overflow and print rules verified.");

// 4. Shared department navigation
assert.match(shared, /id:\s*'dispatch',\s*file:\s*'admin-dispatch\.html'/);
assert.match(shared, /key:\s*'p104_dispatch_desk'/);
assert.match(shared, /localStorage\.setItem\('electromart_lang_v1', lang\)/);
console.log("  [PASS] admin-shared.js registers Dispatch Desk department navigation.");

// 5. Backend route + 2FA + write lock + invoice override contract
assert.match(server, /require\("\.\/routes\/dispatchRoutes"\)/);
assert.match(server, /app\.use\("\/api\/admin", dispatchRoutes\)/);
assert.match(routes, /router\.use\(requireAuth, requireAdmin\)/);
for (const mutation of ["/dispatch/orders/:id/assign", "/dispatch/orders/:id/status", "/dispatch/manifests", "/dispatch/orders/:id/alerts/trigger"]) {
  const marker = `router.post("${mutation}", requireAdminTwoFactorSession`;
  const idx = routes.indexOf(marker);
  assert.ok(idx >= 0, `dispatchRoutes.js must define ${mutation} behind requireAdminTwoFactorSession`);
  const rest = routes.slice(idx);
  const nextRoute = rest.slice(marker.length).search(/\nrouter\.(get|post)\(/);
  const snippet = nextRoute === -1 ? rest : rest.slice(0, marker.length + nextRoute);
  assert.match(snippet, /withWriteLock/, `${mutation} must take the write lock inside the handler`);
  assert.match(snippet, /recordAdminAudit\(/, `${mutation} must record an admin audit entry`);
}
assert.match(routes, /readDb\(\)/);
assert.match(routes, /writeDb\(db\)/);
assert.match(routes, /recordAdminAudit\(/);
assert.match(writeLock, /dispatch\\\/orders/);
assert.match(writeLock, /dispatch\\\/manifests/);
assert.match(gstInvoice, /options\.sellerState \|\| options\.warehouseState/);
assert.match(gstInvoice, /options\.placeOfSupply/);
assert.match(gstInvoice, /state: sellerState/);
console.log("  [PASS] Backend dispatch routes, 2FA gating, write-lock bypass and invoice engine verified.");

// 6. i18n contract
const win = { location: { pathname: "/admin-dispatch.html" } };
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

const htmlKeys = [...new Set([...html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/gi)].map((m) => m[1]))];
const jsKeys = [...new Set([...js.matchAll(/p104_[a-z0-9_]+/g)].map((m) => m[0]))].filter((key) => key !== "p104_stage_");
const allKeys = [...new Set([...htmlKeys, ...jsKeys])];
const p104Keys = allKeys.filter((key) => key.startsWith("p104_"));
assert.equal(p104Keys.length, 122, `expected 122 Phase 104 keys, saw ${p104Keys.length}`);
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
assert.match(dictionaries.hi.p104_dispatch_desk, /[\u0900-\u097F]/);
assert.match(dictionaries.ta.p104_dispatch_desk, /[\u0B80-\u0BFF]/);
assert.match(dictionaries.ur.p104_dispatch_desk, /[\u0600-\u06FF]/);
assert.match(dictionaries.gu.p104_dispatch_desk, /[\u0A80-\u0AFF]/);
const defs = (read("translations.js").match(/"p104_[a-z0-9_]+"\s*:/g) || []).length;
assert.equal(defs, 122 * 11, "Phase 104 i18n block must contain exactly one definition per key per language");
console.log(`  [PASS] All 11 languages cover ${allKeys.length} p104_* keys with zero duplicates, raw leaks or brand drift.`);

console.log("======================================================================");
console.log("ALL PHASE 104 NATIONAL DISPATCH DESK CONTRACT CHECKS PASSED");
console.log("======================================================================");
