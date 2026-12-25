/*
 * Phase 111 - Customer Support Helpdesk, Price-Drop / Back-in-Stock Alerts
 *             and 11-language Pan-India INR (₹) formatting.
 */
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const exists = (file) => fs.existsSync(path.join(root, file));
const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex").toUpperCase();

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

console.log("======================================================================");
console.log("=== Phase 111 - Support Helpdesk, Alerts & INR Formatting ===");
console.log("======================================================================");

// 1. Required files
for (const file of [
  "inr-format.js",
  "help.html",
  "help.js",
  "product-detail.html",
  "product-detail.js",
  "wishlist.html",
  "wishlist.js",
  "admin-after-sales.html",
  "admin-after-sales.js",
  "translations.js",
  "backend/src/lib/supportCaseEngine.js",
  "backend/src/lib/alertSubscriptionEngine.js",
  "backend/src/routes/supportRoutes.js",
  "backend/src/routes/adminSupportRoutes.js",
  "backend/src/routes/alertRoutes.js",
  "backend/src/routes/adminAlertRoutes.js",
  "backend/tests/phase111-support-alerts.test.js"
]) {
  assert.ok(exists(file), `${file} must exist`);
}
console.log("  [PASS] Phase 111 frontend, backend and test files exist.");

// 2. Server mounts and price-drop dispatch hooks
const server = read("backend/src/server.js");
for (const marker of [
  'require("./routes/supportRoutes")',
  'require("./routes/adminSupportRoutes")',
  'require("./routes/alertRoutes")',
  'require("./routes/adminAlertRoutes")',
  'app.use("/api/support", supportRoutes)',
  'app.use("/api/admin/support", adminSupportRoutes)',
  'app.use("/api/alerts", alertRoutes)',
  'app.use("/api/admin/alerts", adminAlertRoutes)'
]) {
  assert.ok(server.includes(marker), `server.js must include ${marker}`);
}
const productRoutes = read("backend/src/routes/productRoutes.js");
assert.ok((productRoutes.match(/dispatchPriceDropAlerts/g) || []).length >= 2, "product price updates must dispatch price-drop alerts");
const catalogRoutes = read("backend/src/routes/catalogStudioRoutes.js");
assert.ok(catalogRoutes.includes("dispatchPriceDropAlerts"), "bulk catalog updates must dispatch price-drop alerts");
console.log("  [PASS] Server mounts and price-drop alert dispatch hooks verified.");

// 3. Backend support engine/routes reuse Phase 108 timeline + 2FA/audit/ownership
const supportEngine = read("backend/src/lib/supportCaseEngine.js");
for (const marker of [
  "buildAfterSalesTimelineEntry",
  "isFinalAfterSalesStatus",
  "SUPPORT_SLA_TARGETS",
  "createSupportTicket",
  "updateSupportTicket",
  "addSupportTimelineMessage",
  "computeSupportSla",
  "buildSupportSummary",
  "canAccessSupportTicket",
  "normalizeSupportTicket"
]) {
  assert.ok(supportEngine.includes(marker), `supportCaseEngine must include ${marker}`);
}
const supportRoutes = read("backend/src/routes/supportRoutes.js");
for (const marker of ["requireAuth", "sendForbiddenResource", "canAccessSupportTicket", "viewForCustomer", "details.internal === true", 'router.post("/tickets"', '/reply', '/close']) {
  assert.ok(supportRoutes.includes(marker), `supportRoutes must include ${marker}`);
}
const adminSupport = read("backend/src/routes/adminSupportRoutes.js");
for (const marker of ["requireAdmin", "requireAdminTwoFactorSession", "appendAdminAuditEntry", 'router.get("/tickets"', 'router.patch("/tickets/:id"', 'router.post("/tickets/:id/reply"', "buildSupportSummary"]) {
  assert.ok(adminSupport.includes(marker), `adminSupportRoutes must include ${marker}`);
}
console.log("  [PASS] Support helpdesk engine, ownership, 2FA, audit and internal-note filtering verified.");

// 4. Backend alert engine/routes ownership + history
const alertEngine = read("backend/src/lib/alertSubscriptionEngine.js");
for (const marker of [
  "createOrUpdatePriceAlert",
  "dispatchPriceDropAlerts",
  "runPriceDropAlertCheck",
  "createBackInStockSubscription",
  "listNotificationHistory",
  "markNotificationRead",
  "markAllNotificationsRead",
  "buildAlertSummary",
  "canManagePriceAlert"
]) {
  assert.ok(alertEngine.includes(marker), `alertSubscriptionEngine must include ${marker}`);
}
const alertRoutes = read("backend/src/routes/alertRoutes.js");
for (const marker of ["requireAuth", "sendForbiddenResource", 'router.post("/price-drop"', 'router.patch("/price-drop/:id"', 'router.delete("/price-drop/:id"', 'router.post("/back-in-stock"', 'router.get("/history"', 'router.post("/history/:id/read"', 'router.post("/history/read-all"']) {
  assert.ok(alertRoutes.includes(marker), `alertRoutes must include ${marker}`);
}
const adminAlerts = read("backend/src/routes/adminAlertRoutes.js");
for (const marker of ["requireAdminTwoFactorSession", "appendAdminAuditEntry", 'router.post("/price-drop/run"', 'router.patch("/back-in-stock/:id/status"', 'router.post("/back-in-stock/:productId/notify"']) {
  assert.ok(adminAlerts.includes(marker), `adminAlertRoutes must include ${marker}`);
}
console.log("  [PASS] Alert subscription engine, ownership/IDOR checks and admin routes verified.");

// 5. Shared INR formatter and HTML inclusion
const inrSource = read("inr-format.js");
for (const marker of ["global.EMCurrency", "Intl.NumberFormat", "en-IN", "INR", "formatINR", "formatCurrency"]) {
  assert.ok(inrSource.includes(marker), `inr-format.js must include ${marker}`);
}
const inrWin = {};
new Function("window", inrSource)(inrWin);
assert.ok(inrWin.EMCurrency && typeof inrWin.EMCurrency.format === "function", "EMCurrency.format must be exposed");
const formatted = inrWin.EMCurrency.format(123456, { maximumFractionDigits: 0 });
assert.ok(formatted.includes("₹") && formatted.includes("1,23,456"), `EMCurrency.format must use Indian grouping and ₹, got ${formatted}`);
const htmlFiles = fs.readdirSync(root).filter((name) => name.endsWith(".html"));
for (const file of htmlFiles) {
  const html = read(file);
  if (html.includes("translations.js")) {
    assert.ok(html.includes("inr-format.js"), `${file} must load inr-format.js`);
  }
}
const wiredFiles = [
  ["admin-shared.js", "formatCurrency"],
  ["business.js", "window.EMCurrency.format"],
  ["admin-after-sales.js", "window.EMCurrency.format"],
  ["admin-catalog.js", "window.EMCurrency.format"],
  ["admin-insights.js", "global.EMCurrency.format"],
  ["admin-dashboard.js", "window.EMCurrency.format"],
  ["admin-settings.js", "window.EMCurrency.format"],
  ["admin-cms.js", "global.EMCurrency.format"],
  ["wishlist.js", "window.EMCurrency.format"],
  ["returns.js", "window.EMCurrency.format"],
  ["product-detail.js", "window.EMCurrency.format"],
  ["cart.js", "window.EMCurrency.format"],
  ["checkout.js", "window.EMCurrency.format"],
  ["orders.js", "window.EMCurrency.format"],
  ["tracking.js", "window.EMCurrency.format"]
];
for (const [file, marker] of wiredFiles) {
  assert.ok(read(file).includes(marker), `${file} must wire ${marker}`);
}
console.log(`  [PASS] INR formatter shared across ${htmlFiles.length} HTML files and ${wiredFiles.length} scripts verified.`);

// 6. Frontend helpdesk, PDP alert, wishlist alert center and admin panels
const helpHtml = read("help.html");
for (const marker of ['id="helpdeskSection"', 'id="supportTicketsList"', 'id="ticketPrioritySelect"', 'id="refreshSupportTicketsBtn"']) {
  assert.ok(helpHtml.includes(marker), `help.html must include ${marker}`);
}
const helpJs = read("help.js");
for (const marker of ["/support/tickets", "supportTicketsList", "setupSupportHelpdesk", "HELP_CATEGORY_MAP", "escapeHelpHtml", "/reply", "/close"]) {
  assert.ok(helpJs.includes(marker), `help.js must include ${marker}`);
}
const pdpHtml = read("product-detail.html");
for (const marker of ['id="priceDropAlertPanel"', 'id="priceDropAlertForm"', 'id="priceDropTargetInput"', "wishlist.html#priceAlertsSection"]) {
  assert.ok(pdpHtml.includes(marker), `product-detail.html must include ${marker}`);
}
const pdpJs = read("product-detail.js");
for (const marker of ["/alerts/price-drop", "submitPriceDropAlert", "submitPriceDropAlert(currentProductRecord)", "Authorization"]) {
  assert.ok(pdpJs.includes(marker), `product-detail.js must include ${marker}`);
}
const wishHtml = read("wishlist.html");
for (const marker of ['id="priceAlertsSection"', 'id="priceAlertsList"', 'id="backInStockAlertsList"', 'id="notificationHistoryList"', 'id="markAllNotificationsReadBtn"', 'id="refreshAlertCenterBtn"']) {
  assert.ok(wishHtml.includes(marker), `wishlist.html must include ${marker}`);
}
const wishJs = read("wishlist.js");
for (const marker of ["loadAlertCenter", "renderAlertCenter", "readAlertAuthToken", "escapeAlertHtml", "/alerts/history/read-all", "data-alert-price-toggle", "data-alert-history-read"]) {
  assert.ok(wishJs.includes(marker), `wishlist.js must include ${marker}`);
}
const adminHtml = read("admin-after-sales.html");
for (const marker of [
  'id="supportHelpdeskSection"', 'id="supportTicketsTableBody"', 'id="supportTriageModal"', 'id="supportTriageTicketId"',
  'id="supportTriageStatus"', 'id="supportTriagePriority"', 'id="supportTriageNoteInput"', 'id="supportTriageReplyInput"',
  'id="saveSupportTriageBtn"', 'id="sendSupportReplyBtn"', 'id="adminAlertsSection"', 'id="adminPriceAlertsTableBody"',
  'id="adminBackInStockTableBody"', 'id="adminAlertHistoryTableBody"', 'id="runPriceDropCheckBtn"', 'id="refreshAlertsBtn"'
]) {
  assert.ok(adminHtml.includes(marker), `admin-after-sales.html must include ${marker}`);
}
const adminJs = read("admin-after-sales.js");
for (const marker of ["/admin/support/tickets", "/admin/alerts", "saveSupportTriage", "sendSupportReply", "loadAdminAlerts", "X-Admin-2FA-Session", "EM_ADMIN.recordAudit"]) {
  assert.ok(adminJs.includes(marker), `admin-after-sales.js must include ${marker}`);
}
assert.equal(/localStorage\.setItem\([^)]*claims/i.test(adminJs), false, "admin-after-sales.js must not write claims to localStorage");
console.log("  [PASS] Customer helpdesk, PDP alerts, wishlist alert center and admin panels wired.");

// 7. 11-language p111_* i18n completeness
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
const dictionaries = win.EM_TRANSLATIONS;
assert.ok(dictionaries && dictionaries.en, "translations.js must expose EM_TRANSLATIONS");
const phase111 = win.PHASE111_SUPPORT_ALERTS_I18N;
assert.ok(phase111, "translations.js must expose PHASE111_SUPPORT_ALERTS_I18N");
const enPhaseKeys = Object.keys(phase111.en).sort();
assert.equal(enPhaseKeys.length, 117, `expected 117 p111 keys, saw ${enPhaseKeys.length}`);
const usedKeys = new Set();
const dynamicPrefixes = new Set();
for (const file of ["admin-after-sales.html", "admin-after-sales.js", "help.html", "help.js", "product-detail.html", "product-detail.js", "wishlist.html", "wishlist.js"]) {
  for (const match of read(file).matchAll(/p111_[a-z0-9_]+/g)) {
    const token = match[0];
    if (token.endsWith("_")) dynamicPrefixes.add(token);
    else usedKeys.add(token);
  }
}
for (const key of usedKeys) {
  assert.ok(enPhaseKeys.includes(key), `used i18n key ${key} must be defined in PHASE111_SUPPORT_ALERTS_I18N`);
}
for (const key of enPhaseKeys) {
  const referenced = usedKeys.has(key) || Array.from(dynamicPrefixes).some((prefix) => key.startsWith(prefix));
  assert.ok(referenced, `defined p111 key ${key} must be referenced by Phase 111 code`);
}
const enKeys = Object.keys(dictionaries.en).sort();
const translationSource = read("translations.js");
const phaseBlock = translationSource.slice(
  translationSource.indexOf("PHASE111_SUPPORT_ALERTS_I18N_START"),
  translationSource.indexOf("PHASE111_SUPPORT_ALERTS_I18N_END")
);
assert.ok(phaseBlock.includes("PHASE111_SUPPORT_ALERTS_I18N_START"), "Phase 111 i18n block markers must exist");
assert.equal(FORBIDDEN_BRAND.test(phaseBlock.replace(/PHASE111_SUPPORT_ALERTS_I18N/g, "")), false, "Phase 111 i18n must stay ElectroMart-only");
for (const lang of LANGS) {
  assert.ok(dictionaries[lang], `missing ${lang} dictionary`);
  const keys = Object.keys(dictionaries[lang]).sort();
  assert.equal(keys.length, enKeys.length, `${lang} dictionary key count must match English`);
  const phaseKeys = Object.keys(dictionaries[lang]).filter((key) => key.startsWith("p111_")).sort();
  assert.deepEqual(phaseKeys, enPhaseKeys, `${lang} must ship every Phase 111 key`);
  for (const key of enPhaseKeys) {
    const value = dictionaries[lang][key];
    assert.equal(typeof value, "string", `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    assert.notEqual(value, key, `${lang}.${key} must not leak the raw key`);
    assert.doesNotMatch(value, FORBIDDEN_BRAND, `${lang}.${key} must stay ElectroMart-only`);
  }
  const blockMatch = phaseBlock.match(new RegExp(`"${lang}": \\{([\\s\\S]*?)\\n  \\}`));
  assert.ok(blockMatch, `${lang} block must exist in PHASE111_SUPPORT_ALERTS_I18N`);
  const blockKeys = [...blockMatch[1].matchAll(/"(p111_[a-z0-9_]+)":/g)].map((m) => m[1]);
  assert.equal(new Set(blockKeys).size, blockKeys.length, `${lang} Phase 111 keys must be unique`);
  assert.equal(blockKeys.length, enPhaseKeys.length, `${lang} Phase 111 block must contain every key`);
  if (lang !== "en") {
    for (const key of enPhaseKeys) {
      assert.match(dictionaries[lang][key], NATIVE_SCRIPT[lang], `${lang}.${key} must be localized in native script`);
    }
  }
}
console.log(`  [PASS] All 11 languages ship ${enPhaseKeys.length} Phase 111 keys (${enKeys.length} total) with native scripts and zero leaks.`);

// 8. Brand safety on Phase 111 surfaces
const visibleText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, " ")
  .replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<!--[\s\S]*?-->/g, " ")
  .replace(/<[^>]+>/g, " ");
for (const file of ["help.html", "product-detail.html", "wishlist.html", "admin-after-sales.html"]) {
  assert.equal(FORBIDDEN_BRAND.test(visibleText(read(file))), false, `${file} visible copy must stay pure ElectroMart`);
}
for (const file of [
  "inr-format.js",
  "backend/src/lib/supportCaseEngine.js",
  "backend/src/lib/alertSubscriptionEngine.js",
  "backend/src/routes/supportRoutes.js",
  "backend/src/routes/adminSupportRoutes.js",
  "backend/src/routes/alertRoutes.js",
  "backend/src/routes/adminAlertRoutes.js",
  "backend/tests/phase111-support-alerts.test.js"
]) {
  assert.equal(FORBIDDEN_BRAND.test(read(file)), false, `${file} must stay pure ElectroMart`);
}
console.log("  [PASS] Phase 111 customer, admin and backend surfaces are 100% ElectroMart branded.");

// 9. Protected local files: zero hash drift
const PROTECTED_HASHES = {
  "backend/src/data/db.json": "E74EA0188865B3C8BD81CFD4776CAB36787A8807F48EFEEF5AFE3DDF4A878520",
  "backend/src/data/db.json.bak": "E74EA0188865B3C8BD81CFD4776CAB36787A8807F48EFEEF5AFE3DDF4A878520",
  "backend/.env": "316C5054DAB13586171323BD9E16A6EAF62806F5A9E415314D0FC7E88D248F40",
  "opencode.json": "A148B70CBD868229B0AEEC1C64F01DF2928B2746C4EDE3A9BA5E9B665009D93E"
};
for (const [file, expected] of Object.entries(PROTECTED_HASHES)) {
  assert.ok(exists(file), `${file} must remain present`);
  assert.equal(sha256(file), expected, `${file} must not drift`);
}
console.log("  [PASS] Protected files db.json, db.json.bak, backend/.env and opencode.json are unchanged.");

console.log("======================================================================");
console.log("ALL PHASE 111 SUPPORT HELPDESK, ALERTS & INR FORMATTING CHECKS PASSED");
console.log("======================================================================");
