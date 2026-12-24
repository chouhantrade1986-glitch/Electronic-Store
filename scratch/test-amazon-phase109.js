/*
 * Phase 109 - Smart Promo/Coupon Engine, Bank EMI Calculator & Flash Deal Scheduler:
 *   1. Store policy, campaign kill switches, coupon targeting/stacking/auto-apply
 *      and COD guardrails are server-backed with 2FA-gated admin control.
 *   2. Checkout consumes /api/settings, auto-apply and stacked coupon validation
 *      while preserving deterministic local fallbacks.
 *   3. Bank EMI hub ships optional server sync (banks/calculate/eligibility/mandate)
 *      with offline fallback intact.
 *   4. Flash deal hub syncs /api/flash-deals, exposes claim actions and preserves
 *      the static fallback deals.
 *   5. All 11 Indian language dictionaries ship every p109_* key with native scripts,
 *      zero raw-key leaks or third-party brand drift.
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
console.log("=== Phase 109 - Promo Engine, Bank EMI & Flash Deal Scheduler ===");
console.log("======================================================================");

// 1. Required Phase 109 files and backend mounts
for (const file of [
  "admin-settings.html",
  "admin-settings.js",
  "checkout.js",
  "emi.html",
  "emi.js",
  "todays-deals.html",
  "todays-deals.js",
  "translations.js",
  "backend/src/lib/emiEngine.js",
  "backend/src/lib/flashDealEngine.js",
  "backend/src/lib/storeSettings.js",
  "backend/src/routes/emiRoutes.js",
  "backend/src/routes/flashDealRoutes.js",
  "backend/src/routes/storeSettingsRoutes.js",
  "backend/tests/phase109-promo-emi-flash.test.js"
]) {
  assert.ok(exists(file), `${file} must exist`);
}
const server = read("backend/src/server.js");
assert.match(server, /require\("\.\/routes\/storeSettingsRoutes"\)/, "server.js must require storeSettingsRoutes");
assert.match(server, /require\("\.\/routes\/emiRoutes"\)/, "server.js must require emiRoutes");
assert.match(server, /require\("\.\/routes\/flashDealRoutes"\)/, "server.js must require flashDealRoutes");
assert.match(server, /app\.use\("\/api\/settings",\s*storeSettingsRoutes\)/, "server.js must mount /api/settings");
assert.match(server, /app\.use\("\/api\/emi",\s*emiRoutes\)/, "server.js must mount /api/emi");
assert.match(server, /app\.use\("\/api\/flash-deals",\s*flashDealRoutes\)/, "server.js must mount /api/flash-deals");
console.log("  [PASS] Phase 109 files, routes and server mounts verified.");

// 2. Store settings, coupons and COD backend contract markers
const storeSettings = read("backend/src/lib/storeSettings.js");
assert.match(storeSettings, /codEnabled/, "storeSettings must manage codEnabled");
assert.match(storeSettings, /codMaxAmount/, "storeSettings must manage codMaxAmount");
assert.match(storeSettings, /autoApplyEnabled/, "storeSettings must manage autoApplyEnabled");
assert.match(storeSettings, /autoApplyCoupon/, "storeSettings must manage autoApplyCoupon");
assert.match(storeSettings, /stackingEnabled/, "storeSettings must manage stackingEnabled");
assert.match(storeSettings, /campaigns/, "storeSettings must manage campaign kill switches");
assert.match(storeSettings, /freeShippingThreshold/, "storeSettings must keep the shipping threshold");
const couponEngine = read("backend/src/lib/couponEngine.js");
for (const marker of ["STORE_CAMPAIGN_COUPONS", "ELECTRO10", "FESTIVE500", "FREESHIP", "resolveCouponList", "stackGroup", "autoApply", "firstOrderOnly", "productIds", "paymentMethods"]) {
  assert.ok(couponEngine.includes(marker), `couponEngine must include ${marker}`);
}
assert.match(couponEngine, /targetingHasRules|normalizeCouponTargeting/, "couponEngine must evaluate targeting rules");
const couponRoutes = read("backend/src/routes/couponRoutes.js");
assert.match(couponRoutes, /router\.post\("\/auto-apply"/, "couponRoutes must expose POST /auto-apply");
assert.match(couponRoutes, /router\.post\("\/validate"/, "couponRoutes must keep POST /validate");
const orderCommerce = read("backend/src/lib/orderCommerce.js");
assert.match(orderCommerce, /BASE_SHIPPING_CHARGE\s*=\s*19/, "orderCommerce must keep INR base shipping 19");
assert.match(orderCommerce, /stackingEnabled/, "orderCommerce must honour store stacking policy");
assert.match(orderCommerce, /couponBreakdown/, "orderCommerce must persist coupon breakdowns");
const orderRoutes = read("backend/src/routes/orderRoutes.js");
assert.match(orderRoutes, /COD_NOT_AVAILABLE/, "orderRoutes must enforce COD policy");
assert.match(orderRoutes, /getStoreSettings\(db\)/, "orderRoutes must read store settings");
assert.match(orderRoutes, /storeSettings\.codMaxAmount/, "orderRoutes must enforce the COD maximum");
const adminRoutes = read("backend/src/routes/adminRoutes.js");
assert.match(adminRoutes, /router\.get\("\/store-settings",\s*requireAdminTwoFactorSession/, "admin GET /store-settings must require 2FA");
assert.match(adminRoutes, /router\.patch\("\/store-settings",\s*requireAdminTwoFactorSession/, "admin PATCH /store-settings must require 2FA");
assert.match(adminRoutes, /router\.post\("\/flash-deals",\s*requireAdminTwoFactorSession/, "admin POST /flash-deals must require 2FA");
assert.match(adminRoutes, /router\.patch\("\/flash-deals\/:id",\s*requireAdminTwoFactorSession/, "admin PATCH /flash-deals/:id must require 2FA");
assert.match(adminRoutes, /router\.delete\("\/flash-deals\/:id",\s*requireAdminTwoFactorSession/, "admin DELETE /flash-deals/:id must require 2FA");
assert.ok((adminRoutes.slice(adminRoutes.indexOf('router.patch("/store-settings"')).match(/recordAdminAudit\(/g) || []).length >= 1, "admin store policy updates must be audited");
console.log("  [PASS] Server store policy, coupon targeting/stacking and COD guardrails verified.");

// 3. Admin UI wiring for store policy and coupon rules
const adminHtml = read("admin-settings.html");
const adminJs = read("admin-settings.js");
for (const id of ["p109StorePolicySection", "storePolicyForm", "codEnabled", "codMaxAmount", "autoApplyEnabled", "autoApplyCoupon", "stackingEnabled", "campaignToggleELECTRO10", "campaignToggleFESTIVE500", "campaignToggleFREESHIP", "saveStorePolicyBtn", "newCouponStackGroup", "newCouponPriority", "newCouponStackable", "newCouponExclusive", "newCouponAutoApply", "newCouponCategories", "newCouponBrands", "newCouponProductIds", "newCouponPaymentMethods", "newCouponFirstOrderOnly"]) {
  assert.ok(adminHtml.includes(`id="${id}"`), `admin-settings.html must include #${id}`);
}
for (const marker of ["normalizeCampaignMap", "normalizeStorePolicySettings", "readStorePolicyForm", "loadServerStoreSettings", "saveStorePolicy", "/admin/store-settings", "ADMIN_2FA_SESSION_REQUIRED", "EMAdminPromoManager"]) {
  assert.ok(adminJs.includes(marker), `admin-settings.js must include ${marker}`);
}
assert.ok(adminHtml.indexOf("translations.js") < adminHtml.indexOf("admin-settings.js"), "admin-settings.js must load after translations.js");
console.log("  [PASS] Admin store policy and coupon rule controls are phase 109 wired.");

// 4. Checkout wiring: store policy, auto-apply, stacking and COD
const checkoutJs = read("checkout.js");
for (const marker of [
  "STORE_POLICY_STORAGE_KEY",
  "DEFAULT_STORE_POLICY",
  "normalizeStorePolicy",
  "fetchStoreSettings",
  "evaluateCodAvailability",
  "requestAutoApplyCoupon",
  "applyServerAutoCouponIfEligible",
  "COD_NOT_AVAILABLE",
  "/coupons/validate",
  "requestServerCouponValidation",
  "/coupons/auto-apply",
  "/settings",
  "useWalletBalance:",
  "/gift-cards/balance",
  "ELECTRO10",
  "FESTIVE500",
  "p109_checkout_stacking_blocked"
]) {
  assert.ok(checkoutJs.includes(marker), `checkout.js must include ${marker}`);
}
assert.match(checkoutJs, /window\.ElectroMartCheckout\s*=\s*Object\.freeze\(\{[\s\S]*evaluateCodAvailability[\s\S]*\}\)/, "checkout.js must expose evaluateCodAvailability on window.ElectroMartCheckout");
assert.match(checkoutJs, /getPricingBreakdown[\s\S]*freeShippingThreshold/, "checkout pricing must use store policy shipping threshold");
console.log("  [PASS] Checkout store policy, auto-apply, stacking guard and COD guard wired.");

// 5. Server-backed EMI hub wiring and offline fallback
const emiRoutes = read("backend/src/routes/emiRoutes.js");
for (const marker of ['router.get("/banks"', 'router.get("/offers"', 'router.post("/calculate"', 'router.post("/eligibility"', 'router.post("/mandate"', "INVALID_EMI_INPUT", "Cache-Control"]) {
  assert.ok(emiRoutes.includes(marker), `emiRoutes must include ${marker}`);
}
const emiJs = read("emi.js");
for (const marker of ["resolveEmiApiBase", "syncServerBanks", "syncServerCalculation", "syncServerEligibility", "syncServerMandate", "getServerSyncState", "/emi/banks", "/emi/calculate", "/emi/eligibility", "/emi/mandate", "emiServerSyncNote", "typeof root.fetch === 'function'"]) {
  assert.ok(emiJs.includes(marker), `emi.js must include ${marker}`);
}
const emiHtml = read("emi.html");
assert.ok(emiHtml.includes('id="emiServerSyncNote"'), "emi.html must include #emiServerSyncNote");
assert.ok(emiHtml.indexOf('id="emiStatus"') < emiHtml.indexOf('id="emiServerSyncNote"'), "EMI sync note must follow the main status");
assert.ok(emiHtml.indexOf("translations.js") < emiHtml.indexOf("emi.js"), "emi.js must load after translations.js");
for (const script of ["products-data.js", "universal-i18n-bus.js", "header.js", "menu-manager.js", "auth-state.js", "shared-search.js"]) {
  assert.ok(emiHtml.includes(script), `emi.html must keep ${script}`);
}
console.log("  [PASS] EMI hub server sync bridge and offline fallback verified.");

// 6. Flash deal scheduler and atomic claim wiring
const flashRoutes = read("backend/src/routes/flashDealRoutes.js");
for (const marker of ['router.get("/"', 'router.post("/:id/claim", requireAuth', "serverTime"]) {
  assert.ok(flashRoutes.includes(marker), `flashDealRoutes must include ${marker}`);
}
const flashEngine = read("backend/src/lib/flashDealEngine.js");
assert.match(flashEngine, /`FD-\$\{/, "flashDealEngine must generate FD- deal ids");
assert.match(flashEngine, /stockClaimed|stockRemaining/, "flashDealEngine must track claimed stock");
for (const code of ["AUTH_REQUIRED", "FLASH_DEAL_SOLD_OUT", "FLASH_DEAL_LIMIT_REACHED"]) {
  assert.ok(flashEngine.includes(code), `flashDealEngine must return ${code}`);
}
const dealsJs = read("todays-deals.js");
for (const marker of ["syncServerFlashDeals", "claimServerFlashDeal", "EM_FLASH_DEALS_SYNC", "EM_LIGHTNING_DEALS", "flash-deal-claim-btn", "flashDealSyncStatus", "/flash-deals", "/claim", "p109_flash_deals_soldout", "p109_flash_deals_login"]) {
  assert.ok(dealsJs.includes(marker), `todays-deals.js must include ${marker}`);
}
const dealsHtml = read("todays-deals.html");
assert.ok(dealsHtml.includes('id="flashDealSyncStatus"'), "todays-deals.html must include #flashDealSyncStatus");
assert.ok(dealsHtml.indexOf("translations.js") < dealsHtml.indexOf("todays-deals.js"), "todays-deals.js must load after translations.js");
for (const script of ["products-data.js", "universal-i18n-bus.js", "header.js", "menu-manager.js", "shared-search.js"]) {
  assert.ok(dealsHtml.includes(script), `todays-deals.html must keep ${script}`);
}
console.log("  [PASS] Flash deal scheduler, live sync and claim actions verified.");

// 7. 11-language p109_* i18n completeness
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
const phase109 = win.PHASE109_PROMO_EMI_FLASH_I18N;
assert.ok(phase109, "translations.js must expose PHASE109_PROMO_EMI_FLASH_I18N");
const enPhaseKeys = Object.keys(phase109.en).sort();
assert.equal(enPhaseKeys.length, 43, `expected 43 p109 keys, saw ${enPhaseKeys.length}`);
const sourceFiles = [
  "admin-settings.html",
  "admin-settings.js",
  "checkout.js",
  "emi.html",
  "emi.js",
  "todays-deals.html",
  "todays-deals.js"
];
const usedKeys = new Set();
for (const file of sourceFiles) {
  for (const match of read(file).matchAll(/p109_[a-z0-9_]+/g)) {
    usedKeys.add(match[0]);
  }
}
for (const key of usedKeys) {
  assert.ok(enPhaseKeys.includes(key), `used i18n key ${key} must be defined in PHASE109_PROMO_EMI_FLASH_I18N`);
}
const enKeys = Object.keys(dictionaries.en).sort();
assert.ok(enKeys.length >= 4080, `expected at least 4080 dictionary keys, saw ${enKeys.length}`);
const phaseBlock = read("translations.js").slice(
  read("translations.js").indexOf("PHASE109_PROMO_EMI_FLASH_I18N_START"),
  read("translations.js").indexOf("PHASE109_PROMO_EMI_FLASH_I18N_END")
);
assert.ok(phaseBlock.includes("PHASE109_PROMO_EMI_FLASH_I18N_START"), "Phase 109 i18n block markers must exist");
assert.equal(FORBIDDEN_BRAND.test(phaseBlock.replace(/PHASE109_PROMO_EMI_FLASH_I18N/g, "")), false, "Phase 109 i18n must stay ElectroMart-only");
for (const lang of LANGS) {
  assert.ok(dictionaries[lang], `missing ${lang} dictionary`);
  const keys = Object.keys(dictionaries[lang]).sort();
  assert.equal(keys.length, enKeys.length, `${lang} dictionary key count must match English`);
  const phaseKeys = Object.keys(dictionaries[lang]).filter((key) => key.startsWith("p109_")).sort();
  assert.deepEqual(phaseKeys, enPhaseKeys, `${lang} must ship every Phase 109 key`);
  for (const key of enPhaseKeys) {
    const value = dictionaries[lang][key];
    assert.equal(typeof value, "string", `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    assert.notEqual(value, key, `${lang}.${key} must not leak the raw key`);
    assert.doesNotMatch(value, FORBIDDEN_BRAND, `${lang}.${key} must stay ElectroMart-only`);
  }
  const blockMatch = phaseBlock.match(new RegExp(`"${lang}": \\{([\\s\\S]*?)\\n  \\}`));
  assert.ok(blockMatch, `${lang} block must exist in PHASE109_PROMO_EMI_FLASH_I18N`);
  const blockKeys = [...blockMatch[1].matchAll(/"(p109_[a-z0-9_]+)":/g)].map((m) => m[1]);
  assert.equal(new Set(blockKeys).size, blockKeys.length, `${lang} Phase 109 keys must be unique`);
  if (lang !== "en") {
    const nativeValues = enPhaseKeys.map((key) => dictionaries[lang][key]).join(" ");
    assert.match(nativeValues, NATIVE_SCRIPT[lang], `${lang} Phase 109 copy must use its native script`);
  }
}
console.log(`  [PASS] All 11 languages ship ${enPhaseKeys.length} Phase 109 keys (${enKeys.length} total) with zero leaks.`);

// 8. Brand safety on Phase 109 surfaces (visible HTML text and new JS)
const visibleText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, " ")
  .replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<!--[\s\S]*?-->/g, " ")
  .replace(/<[^>]+>/g, " ");
for (const file of ["emi.html", "todays-deals.html"]) {
  assert.equal(FORBIDDEN_BRAND.test(visibleText(read(file))), false, `${file} visible copy must stay pure ElectroMart`);
}
for (const file of [
  "checkout.js",
  "emi.js",
  "todays-deals.js",
  "backend/src/lib/emiEngine.js",
  "backend/src/lib/flashDealEngine.js",
  "backend/src/lib/storeSettings.js",
  "backend/src/routes/emiRoutes.js",
  "backend/src/routes/flashDealRoutes.js",
  "backend/src/routes/storeSettingsRoutes.js",
  "backend/tests/phase109-promo-emi-flash.test.js"
]) {
  assert.equal(FORBIDDEN_BRAND.test(read(file)), false, `${file} must stay pure ElectroMart`);
}
console.log("  [PASS] Phase 109 customer, checkout and backend surfaces are 100% ElectroMart branded.");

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
console.log("ALL PHASE 109 PROMO ENGINE, BANK EMI & FLASH DEAL CHECKS PASSED");
console.log("======================================================================");
