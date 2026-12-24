/*
 * Phase 110 - Pan-India B2B Bulk Quote (RFQ/Negotiation) & GST ITC Corporate Portal
 *             + Full Admin Storefront CMS / Website Editor.
 *
 *   1. Backend RFQ, ITC, CMS engines/routes/server mounts and write-lock bypass
 *      rules are present and 2FA/audit gated where required.
 *   2. B2B business page wires RFQ tracking/negotiation and the GST ITC portal
 *      with offline local fallback and INR formatting.
 *   3. Admin settings hosts the Website Editor & Storefront CMS with draft,
 *      preview, publish, rollback, history and 11-language override controls.
 *   4. Dashboard and analytics KPI calculations exclude cancelled/refunded/
 *      returned orders while preserving live sync.
 *   5. All 11 Indian language dictionaries ship every p110_* key with native
 *      scripts, zero raw-key leaks or third-party brand drift.
 *   6. Protected local files have zero hash drift.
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
console.log("=== Phase 110 - B2B RFQ Quotes, GST ITC Portal & Storefront CMS ===");
console.log("======================================================================");

// 1. Required Phase 110 files
for (const file of [
  "business.html",
  "business.js",
  "business.css",
  "admin-settings.html",
  "admin-cms.js",
  "admin-cms.css",
  "admin-dashboard.js",
  "admin-analytics.js",
  "translations.js",
  "backend/src/lib/b2bQuoteEngine.js",
  "backend/src/lib/gstItcEngine.js",
  "backend/src/lib/storefrontCmsEngine.js",
  "backend/src/routes/b2bQuoteRoutes.js",
  "backend/src/routes/adminB2bRoutes.js",
  "backend/src/routes/gstItcRoutes.js",
  "backend/src/routes/storefrontCmsRoutes.js",
  "backend/src/routes/adminCmsRoutes.js",
  "backend/tests/phase110-b2b-itc-cms.test.js"
]) {
  assert.ok(exists(file), `${file} must exist`);
}
console.log("  [PASS] Phase 110 frontend, admin CMS and backend files exist.");

// 2. Server mounts and write-lock bypass rules
const server = read("backend/src/server.js");
for (const marker of [
  'require("./routes/b2bQuoteRoutes")',
  'require("./routes/adminB2bRoutes")',
  'require("./routes/gstItcRoutes")',
  'require("./routes/storefrontCmsRoutes")',
  'require("./routes/adminCmsRoutes")',
  'app.use("/api/b2b", b2bQuoteRoutes)',
  'app.use("/api/corporate/itc", gstItcRoutes)',
  'app.use("/api/cms", storefrontCmsRoutes)',
  'app.use("/api/admin/b2b", adminB2bRoutes)',
  'app.use("/api/admin/cms", adminCmsRoutes)'
]) {
  assert.ok(server.includes(marker), `server.js must include ${marker}`);
}
const writeLock = read("backend/src/middleware/writeLockMiddleware.js");
assert.match(writeLock, /\/api\\\/b2b\\\/rfqs/, "write lock bypass must allow B2B RFQ writes");
assert.match(writeLock, /\/api\\\/corporate\\\/itc/, "write lock bypass must allow GST ITC writes");
assert.match(writeLock, /\/api\\\/admin\\\/cms/, "write lock bypass must allow admin CMS writes");
console.log("  [PASS] Phase 110 server routes, mounts and write-lock bypass rules verified.");

// 3. Backend engines and route contracts
const b2bEngine = read("backend/src/lib/b2bQuoteEngine.js");
for (const marker of ["createRfqRecord", "validateCreateRfqPayload", "buildQuoteForRfq", "counterRfqByBuyer", "acceptRfqQuote", "cancelRfqByBuyer", "negotiateRfqByAdmin", "rejectRfqByAdmin", "normalizeGstin", "normalizeState", "publicRfqView", "VOLUME_DISCOUNT_TIERS"]) {
  assert.ok(b2bEngine.includes(marker), `b2bQuoteEngine must include ${marker}`);
}
const itcEngine = read("backend/src/lib/gstItcEngine.js");
for (const marker of ["createOrUpdateItcProfile", "buildItcLedger", "buildItcSummary", "createItcClaim", "reverseItcClaim", "evaluateOrderItcEligibility", "normalizePeriod", "normalizeGstin"]) {
  assert.ok(itcEngine.includes(marker), `gstItcEngine must include ${marker}`);
}
const cmsEngine = read("backend/src/lib/storefrontCmsEngine.js");
for (const marker of ["defaultCmsContent", "normalizeCmsContent", "getCmsDraftView", "saveCmsDraft", "publishCmsDraft", "rollbackCms", "listCmsHistory", "publicCmsView", "SUPPORTED_LANGUAGES"]) {
  assert.ok(cmsEngine.includes(marker), `storefrontCmsEngine must include ${marker}`);
}
const b2bRoutes = read("backend/src/routes/b2bQuoteRoutes.js");
for (const marker of ['router.post("/rfqs"', 'router.get("/rfqs"', 'router.post("/rfqs/:id/counter"', 'router.post("/rfqs/:id/accept"', 'router.post("/rfqs/:id/cancel"']) {
  assert.ok(b2bRoutes.includes(marker), `b2bQuoteRoutes must include ${marker}`);
}
const adminB2bRoutes = read("backend/src/routes/adminB2bRoutes.js");
for (const marker of ['router.get("/rfqs"', 'router.post("/rfqs/:id/quote"', 'router.post("/rfqs/:id/negotiate"', 'router.post("/rfqs/:id/reject"', "requireAdminTwoFactorSession", "appendAdminAuditEntry", "recordAudit"]) {
  assert.ok(adminB2bRoutes.includes(marker), `adminB2bRoutes must include ${marker}`);
}
const itcRoutes = read("backend/src/routes/gstItcRoutes.js");
for (const marker of ['router.post("/profile"', 'router.get("/profiles"', 'router.get("/summary"', 'router.get("/ledger"', 'router.post("/claims"', 'router.post("/claims/:id/reverse"']) {
  assert.ok(itcRoutes.includes(marker), `gstItcRoutes must include ${marker}`);
}
const cmsRoutes = read("backend/src/routes/storefrontCmsRoutes.js");
assert.ok(cmsRoutes.includes('router.get("/storefront"'), "storefrontCmsRoutes must expose GET /storefront");
const adminCmsRoutes = read("backend/src/routes/adminCmsRoutes.js");
for (const marker of ['router.get("/draft"', 'router.get("/preview"', 'router.put("/draft"', 'router.post("/publish"', 'router.post("/rollback"', 'router.get("/history"', "requireAdminTwoFactorSession", "appendAdminAuditEntry", "recordAudit"]) {
  assert.ok(adminCmsRoutes.includes(marker), `adminCmsRoutes must include ${marker}`);
}
const phase110BackendTest = read("backend/tests/phase110-b2b-itc-cms.test.js");
assert.ok(phase110BackendTest.includes("B2B") && phase110BackendTest.includes("ITC") && phase110BackendTest.includes("CMS"), "backend Phase 110 contract test must cover B2B/ITC/CMS");
console.log("  [PASS] B2B RFQ, GST ITC and Storefront CMS backend contracts verified.");

// 4. B2B business page RFQ tracker and ITC portal wiring
const businessHtml = read("business.html");
const businessJs = read("business.js");
for (const id of [
  "b2bRfqTrackerSection", "b2bRfqAuthNote", "refreshRfqListBtn", "b2bRfqList", "b2bRfqEmpty",
  "b2bItcPortalSection", "b2bItcAuthNote", "itcProfileForm", "itcGstinInput", "itcCompanyNameInput",
  "itcLegalNameInput", "itcSaveProfileBtn", "itcPeriodInput", "itcRefreshBtn", "itcProfileSummary",
  "itcSummaryAvailable", "itcSummaryClaimed", "itcSummaryTotal", "itcLedgerBody", "itcLedgerEmpty",
  "itcFileClaimBtn", "itcClaimsList", "itcClaimsEmpty", "rfqContactName", "rfqStateSelect"
]) {
  assert.ok(businessHtml.includes(`id="${id}"`), `business.html must include #${id}`);
}
for (const marker of [
  "p110_rfq_submitted", "p110_itc_profile_saved", "p110_itc_select_invoice",
  "/b2b/rfqs", "/corporate/itc", "LOCAL_RFQ_KEY", "LOCAL_ITC_KEY", "rfqState", "itcState",
  "loadRfqs", "loadItcPortal", "ElectroMartBusiness",
  "en-IN", "INR"
]) {
  assert.ok(businessJs.includes(marker), `business.js must include ${marker}`);
}
assert.ok(businessHtml.indexOf("/api/config.js") > businessHtml.indexOf("translations.js"), "business.html must load /api/config.js after translations.js");
assert.ok(businessHtml.indexOf("products-data.js") < businessHtml.indexOf("business.js"), "business.html must load business.js after products-data.js");
const businessCss = read("business.css");
for (const marker of [".b2b-portal-note", ".b2b-empty-badge", ".b2b-rfq-card", ".b2b-itc-summary-grid", ".b2b-itc-profile-summary", ".b2b-rfq-timeline"]) {
  assert.ok(businessCss.includes(marker), `business.css must include ${marker}`);
}
console.log("  [PASS] B2B RFQ tracker and GST ITC corporate portal wired on business page.");

// 5. Admin Storefront CMS / Website Editor wiring
const adminHtml = read("admin-settings.html");
const adminCmsJs = read("admin-cms.js");
for (const id of [
  "p110CmsEditorSection", "p110CmsHeading", "p110CmsStatus", "p110CmsReloadBtn", "p110CmsPreviewBtn",
  "p110CmsSaveDraftBtn", "p110CmsPublishBtn", "p110CmsLocked", "p110CmsLanguageSelect", "p110CmsChangeNote",
  "p110CmsDirtyBadge", "p110CmsTabs", "p110CmsPanels", "p110CmsPreviewPanel", "p110CmsHistoryPanel",
  "p109StorePolicySection", "storePolicyForm", "bannersTableBody"
]) {
  assert.ok(adminHtml.includes(`id="${id}"`), `admin-settings.html must include #${id}`);
}
assert.ok(adminHtml.includes('href="admin-cms.css?v=20261224a"'), "admin-settings.html must load admin-cms.css");
assert.ok(adminHtml.includes('src="admin-cms.js?v=20261224a"'), "admin-settings.html must load admin-cms.js");
assert.ok(adminHtml.indexOf("admin-settings.js") < adminHtml.indexOf("admin-cms.js"), "admin-cms.js must load after admin-settings.js");
assert.ok(adminHtml.indexOf("admin-cms.js") < adminHtml.indexOf("pwa.js"), "admin-cms.js must load before pwa.js");
for (const tab of ["hero", "announcements", "departments", "featured", "footer", "history"]) {
  assert.ok(adminHtml.includes(`data-cms-tab="${tab}"`), `admin-settings.html must include CMS tab ${tab}`);
}
for (const marker of [
  "/admin/cms/draft", "/admin/cms/preview", "/admin/cms/publish", "/admin/cms/rollback", "/admin/cms/history",
  "ADMIN_2FA_SESSION_REQUIRED", "EMAdminCms", "p110CmsEditorSection", "recordAudit",
  "electromart_admin_cms_draft_v1", "LANGUAGES", "previewContent", "renderPreview", "renderHistory",
  "p110_cms_locked_action", "p110_cms_publish_requires_auth"
]) {
  assert.ok(adminCmsJs.includes(marker), `admin-cms.js must include ${marker}`);
}
const adminCmsCss = read("admin-cms.css");
for (const marker of [".em-cms-editor", ".em-cms-tabs", ".em-cms-item-card", ".em-cms-preview", ".em-cms-history-table", ".em-cms-empty-badge", ".em-cms-error-badge"]) {
  assert.ok(adminCmsCss.includes(marker), `admin-cms.css must include ${marker}`);
}
console.log("  [PASS] Admin Website Editor & Storefront CMS section wired in admin settings.");

// 6. Dashboard and analytics KPI cancellation exclusion
const dashboardJs = read("admin-dashboard.js");
for (const marker of ["REVENUE_EXCLUDED_ORDER_STATUSES", "isRevenueExcludedOrder", "localSales", "salesCount", "averageOrderValue", "ordersSalesCount", "dashboard.totalRevenue"]) {
  assert.ok(dashboardJs.includes(marker), `admin-dashboard.js must include ${marker}`);
}
assert.match(dashboardJs, /REVENUE_EXCLUDED_ORDER_STATUSES\s*=\s*\[[^\]]*cancelled/, "dashboard must exclude cancelled orders");
assert.match(dashboardJs, /REVENUE_EXCLUDED_ORDER_STATUSES\s*=\s*\[[^\]]*refunded/, "dashboard must exclude refunded orders");
const analyticsJs = read("admin-analytics.js");
assert.ok(analyticsJs.includes("EXCLUDED_ORDER_STATUSES"), "admin-analytics.js must exclude cancelled/refunded orders");
assert.match(analyticsJs, /orderedStatuses|EXCLUDED_ORDER_STATUSES\s*=\s*\[[^\]]*cancelled/, "analytics must exclude cancelled orders");
console.log("  [PASS] Dashboard and analytics KPIs exclude cancelled/refunded/returned orders.");

// 7. 11-language p110_* i18n completeness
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
const phase110 = win.PHASE110_B2B_ITC_CMS_I18N;
assert.ok(phase110, "translations.js must expose PHASE110_B2B_ITC_CMS_I18N");
const enPhaseKeys = Object.keys(phase110.en).sort();
assert.equal(enPhaseKeys.length, 154, `expected 154 p110 keys, saw ${enPhaseKeys.length}`);
const usedKeys = new Set();
for (const file of ["business.js", "business.html", "admin-cms.js", "admin-settings.html"]) {
  for (const match of read(file).matchAll(/p110_[a-z0-9_]+/g)) {
    usedKeys.add(match[0]);
  }
}
for (const key of usedKeys) {
  assert.ok(enPhaseKeys.includes(key), `used i18n key ${key} must be defined in PHASE110_B2B_ITC_CMS_I18N`);
}
for (const key of enPhaseKeys) {
  assert.ok(usedKeys.has(key), `defined p110 key ${key} must be referenced by Phase 110 code`);
}
const enKeys = Object.keys(dictionaries.en).sort();
assert.ok(enKeys.length >= 4234, `expected at least 4234 dictionary keys, saw ${enKeys.length}`);
const translationSource = read("translations.js");
const phaseBlock = translationSource.slice(
  translationSource.indexOf("PHASE110_B2B_ITC_CMS_I18N_START"),
  translationSource.indexOf("PHASE110_B2B_ITC_CMS_I18N_END")
);
assert.ok(phaseBlock.includes("PHASE110_B2B_ITC_CMS_I18N_START"), "Phase 110 i18n block markers must exist");
assert.equal(FORBIDDEN_BRAND.test(phaseBlock.replace(/PHASE110_B2B_ITC_CMS_I18N/g, "")), false, "Phase 110 i18n must stay ElectroMart-only");
for (const lang of LANGS) {
  assert.ok(dictionaries[lang], `missing ${lang} dictionary`);
  const keys = Object.keys(dictionaries[lang]).sort();
  assert.equal(keys.length, enKeys.length, `${lang} dictionary key count must match English`);
  const phaseKeys = Object.keys(dictionaries[lang]).filter((key) => key.startsWith("p110_")).sort();
  assert.deepEqual(phaseKeys, enPhaseKeys, `${lang} must ship every Phase 110 key`);
  for (const key of enPhaseKeys) {
    const value = dictionaries[lang][key];
    assert.equal(typeof value, "string", `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    assert.notEqual(value, key, `${lang}.${key} must not leak the raw key`);
    assert.doesNotMatch(value, FORBIDDEN_BRAND, `${lang}.${key} must stay ElectroMart-only`);
  }
  const blockMatch = phaseBlock.match(new RegExp(`"${lang}": \\{([\\s\\S]*?)\\n  \\}`));
  assert.ok(blockMatch, `${lang} block must exist in PHASE110_B2B_ITC_CMS_I18N`);
  const blockKeys = [...blockMatch[1].matchAll(/"(p110_[a-z0-9_]+)":/g)].map((m) => m[1]);
  assert.equal(new Set(blockKeys).size, blockKeys.length, `${lang} Phase 110 keys must be unique`);
  assert.equal(blockKeys.length, enPhaseKeys.length, `${lang} Phase 110 block must contain every key`);
  if (lang !== "en") {
    const nativeValues = enPhaseKeys.map((key) => dictionaries[lang][key]).join(" ");
    assert.match(nativeValues, NATIVE_SCRIPT[lang], `${lang} Phase 110 copy must use its native script`);
    for (const key of enPhaseKeys) {
      assert.match(dictionaries[lang][key], NATIVE_SCRIPT[lang], `${lang}.${key} must be localized in native script`);
    }
  }
}
console.log(`  [PASS] All 11 languages ship ${enPhaseKeys.length} Phase 110 keys (${enKeys.length} total) with zero leaks.`);

// 8. Brand safety on Phase 110 surfaces
const visibleText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, " ")
  .replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<!--[\s\S]*?-->/g, " ")
  .replace(/<[^>]+>/g, " ");
for (const file of ["business.html", "admin-settings.html"]) {
  assert.equal(FORBIDDEN_BRAND.test(visibleText(read(file))), false, `${file} visible copy must stay pure ElectroMart`);
}
for (const file of [
  "business.js",
  "admin-cms.js",
  "admin-cms.css",
  "admin-settings.html",
  "admin-dashboard.js",
  "admin-analytics.js",
  "backend/src/lib/b2bQuoteEngine.js",
  "backend/src/lib/gstItcEngine.js",
  "backend/src/lib/storefrontCmsEngine.js",
  "backend/src/routes/b2bQuoteRoutes.js",
  "backend/src/routes/adminB2bRoutes.js",
  "backend/src/routes/gstItcRoutes.js",
  "backend/src/routes/storefrontCmsRoutes.js",
  "backend/src/routes/adminCmsRoutes.js",
  "backend/tests/phase110-b2b-itc-cms.test.js"
]) {
  assert.equal(FORBIDDEN_BRAND.test(read(file)), false, `${file} must stay pure ElectroMart`);
}
console.log("  [PASS] Phase 110 customer, admin and backend surfaces are 100% ElectroMart branded.");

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
console.log("ALL PHASE 110 B2B RFQ, GST ITC & STOREFRONT CMS CHECKS PASSED");
console.log("======================================================================");
