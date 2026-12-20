/*
 * Phase 100 — Final milestone contract:
 *   1. Flagship predictive search with categories, trending queries, ARIA combobox
 *      and localized suggestion copy.
 *   2. "All" drawer shortcuts for ElectroMart Plus and Currency.
 *   3. Cart Save for Later scoped per user/session with legacy migration + escaping.
 *   4. Order tracking ETA window, courier/AWB badges and quick GST invoice/return actions.
 *   5. Hardened PIN estimator (header, PDP, checkout) with ETA/COD/Express badges.
 *   6. Payment gateway readiness checks + idempotency guard + split validation.
 *   7. All 40 Phase 100 labels localized across 11 languages, brand-pure.
 *   8. Phase 100.1 hotfix: 800px tablet search bar/predictive listbox stay
 *      >= 240px wide and fresh-session PDP defaults to English (lang="en").
 */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const LANGS = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;
const NATIVE_BRAND_FORBIDDEN = /अमेज़न|अमेजन|अमेजॉन|അമേസാൻ|அமேசான்|అమెజాన్|ಅಮೆಜಾನ್|অ্যামাজন|ਐਮਾਜ਼ਾਨ|એમેઝોન|ایمیزون/i;

const sharedSearch = read("shared-search.js");
const sharedSearchCss = read("shared-search.css");
const headerJs = read("header.js");
const headerHtml = read("header.html");
const cartJs = read("cart.js");
const ordersJs = read("orders.js");
const ordersCss = read("orders.css");
const pdpJs = read("product-detail.js");
const pdpHtml = read("product-detail.html");
const pdpCss = read("product-detail.css");
const checkoutJs = read("checkout.js");
const checkoutHtml = read("checkout.html");
const checkoutCss = read("checkout.css");
const themeCss = read("amazon-theme.css");
const translationsSrc = read("translations.js");

const PHASE100_KEYS = [
  "p100_search_placeholder",
  "p100_search_aria",
  "p100_clear_search",
  "p100_trending_searches",
  "p100_search_categories",
  "p100_search_suggestions",
  "p100_search_products",
  "p100_see_all_results",
  "p100_results_count",
  "p100_search_empty_title",
  "p100_search_empty_desc",
  "p100_view",
  "p100_clear",
  "p100_remove_history_aria",
  "p100_search_in_category",
  "p100_currency_quick_link",
  "p100_saved_item_aria",
  "p100_move_to_cart_aria",
  "p100_order_eta_window",
  "p100_order_delivered_on",
  "p100_courier_badge",
  "p100_awb_badge",
  "p100_quick_actions",
  "p100_gst_invoice",
  "p100_return_replace",
  "p100_order_tracking_aria",
  "p100_pin_serviceable",
  "p100_pin_eta",
  "p100_pin_cod_eligible",
  "p100_pin_cod_unavailable",
  "p100_pin_express_eligible",
  "p100_pin_express_standard",
  "p100_pin_invalid",
  "p100_checkout_pin_invalid",
  "p100_gateway_ready",
  "p100_gateway_fallback",
  "p100_gateway_razorpay_ready",
  "p100_gateway_idempotency_ready",
  "p100_payment_split_ready",
  "p100_payment_split_mismatch"
];
const PLACEHOLDER_KEYS = {
  p100_see_all_results: ["{query}"],
  p100_results_count: ["{count}"],
  p100_search_empty_desc: ["{query}"],
  p100_remove_history_aria: ["{value}"],
  p100_search_in_category: ["{category}"],
  p100_saved_item_aria: ["{title}"],
  p100_move_to_cart_aria: ["{title}"],
  p100_order_eta_window: ["{eta}"],
  p100_order_delivered_on: ["{date}"],
  p100_pin_eta: ["{date}"]
};

/* 1. Syntax checks on edited scripts */
for (const file of [
  "shared-search.js",
  "header.js",
  "cart.js",
  "orders.js",
  "product-detail.js",
  "checkout.js",
  "translations.js"
]) {
  new vm.Script(read(file), { filename: file });
}

/* 2. Predictive search */
assert.ok(sharedSearch.includes("P100_TRENDING_QUERIES"), "shared search must define curated trending queries");
assert.match(sharedSearch, /const P100_TRENDING_QUERIES = \[[\s\S]*?"gaming laptop"[\s\S]*?"wireless headphones"/);
assert.ok(sharedSearch.includes('type: "trending"'), "trending suggestions must carry a trending type");
for (const key of [
  "p100_trending_searches",
  "p100_search_categories",
  "p100_search_suggestions",
  "p100_search_products",
  "p100_see_all_results",
  "p100_results_count",
  "p100_search_empty_title",
  "p100_search_empty_desc",
  "p100_remove_history_aria",
  "p100_search_in_category",
  "p100_view",
  "p100_clear",
  "p100_clear_search",
  "p100_search_placeholder",
  "p100_search_aria"
]) {
  assert.ok(sharedSearch.includes(key), `shared-search.js must use the ${key} translation key`);
}
assert.match(sharedSearch, /type: "category"/, "search must include category prediction suggestions");
assert.match(sharedSearch, /setAttribute\("role",\s*"combobox"\)/, "search input must use combobox role");
assert.match(sharedSearch, /setAttribute\("aria-autocomplete",\s*"list"\)/, "search input must declare list autocomplete");
assert.match(sharedSearch, /setAttribute\("aria-haspopup",\s*"listbox"\)/, "search input must declare listbox popup");
assert.match(sharedSearch, /addEventListener\("paste"/, "pasted queries must trigger predictive suggestions");
assert.match(sharedSearch, /"trending"/, "keyboard and click activation must recognise trending items");
assert.match(sharedSearchCss, /\.suggestion-footer/, "shared-search.css must style the see-all footer");
assert.match(sharedSearchCss, /\.suggestion-trending/, "shared-search.css must style trending suggestions");
assert.match(sharedSearchCss, /html\[dir="rtl"\][\s\S]*?\.suggestion-item/, "shared-search.css must support RTL suggestions");
assert.match(sharedSearchCss, /@media \(prefers-reduced-motion: reduce\)/, "shared-search.css must respect reduced motion");

/* 3. Drawer shortcut links (header.js + header.html) */
for (const [label, src] of [["header.js", headerJs], ["header.html", headerHtml]]) {
  const programsSection = src.match(/dept-section-programs[\s\S]*?<\/section>/);
  assert.ok(programsSection, `${label} must retain the Programs drawer section`);
  assert.match(programsSection[0], /href="prime\.html"[^>]*data-i18n="prime_nav_link"/, `${label} must add ElectroMart Plus in Programs`);
  assert.ok(src.includes('data-i18n="p100_currency_quick_link"'), `${label} must add the Currency quick link`);
  assert.match(src, /href="language-settings\.html#currencyRegionPanel"[^>]*data-i18n="p100_currency_quick_link"/, `${label} currency link must target the currency settings panel`);
  assert.equal((src.match(/class="dept-section(?:\s|")/g) || []).length, 4, `${label} must keep exactly 4 drawer sections`);
}

/* 4. Cart Save for Later scoping */
assert.ok(cartJs.includes("SAVED_STORAGE_SCOPES_FIELD"), "cart.js must version saved-for-later storage by scope");
assert.match(cartJs, /function resolveSavedScopeId\(user\) \{[\s\S]*?\n\}/, "cart.js must expose a pure saved scope resolver");
assert.match(cartJs, /function getSavedForLaterScopeId\(\) \{[\s\S]*?electromart_auth_v1[\s\S]*?\n\}/, "cart.js must scope saved items by auth session");
assert.match(cartJs, /version:\s*2/, "cart.js must write a versioned saved-for-later envelope");
assert.match(cartJs, /electromart:auth-changed/, "cart.js must refresh saved items on auth changes");
assert.match(cartJs, /SAVED_STORAGE_KEY[\s\S]*?storage/, "cart.js must sync saved items across tabs");
assert.ok(cartJs.includes("p100_saved_item_aria") && cartJs.includes("p100_move_to_cart_aria"), "saved item cards must use localized ARIA labels");
assert.ok(!/fetch\([^)]*db\.json/.test(cartJs), "cart.js must never mutate db.json");

const scopeFn = cartJs.match(/function resolveSavedScopeId\(user\) \{[\s\S]*?\n\}/);
assert.ok(scopeFn, "resolveSavedScopeId must be extractable");
const resolveSavedScopeId = new Function(`return (${scopeFn[0]});`)();
assert.equal(resolveSavedScopeId(null), "guest");
assert.equal(resolveSavedScopeId({ id: "USR-42" }), "user:usr-42");
assert.equal(resolveSavedScopeId({ user: { email: "Buyer@ElectroMart.in" } }), "user:buyer@electromart.in");

/* 5. Orders tracking enhancements */
for (const key of [
  "p100_order_eta_window",
  "p100_order_delivered_on",
  "p100_courier_badge",
  "p100_awb_badge",
  "p100_quick_actions",
  "p100_gst_invoice",
  "p100_return_replace",
  "p100_order_tracking_aria"
]) {
  assert.ok(ordersJs.includes(key), `orders.js must use the ${key} translation key`);
}
assert.match(ordersJs, /p100OrdersT/, "orders.js must define a localized orders helper");
assert.match(ordersJs, /class="p100-courier-badge"/, "order stepper must show a courier badge");
assert.match(ordersJs, /class="p100-awb-badge"/, "order stepper must show an AWB badge");
assert.match(ordersJs, /class="p100-eta-window"/, "order stepper must show the ETA window");
assert.match(ordersJs, /class="p100-quick-actions"/, "order cards must include quick actions");
assert.match(ordersJs, /class="[^"]*p100-return-trigger/, "delivered orders must expose a one-click return/replacement trigger");
assert.match(ordersJs, /class="[^"]*p100-gst-invoice/, "orders must expose a one-click GST invoice link");
assert.match(ordersJs, /event\.target\.closest\("\.p100-return-trigger"\)/, "quick return trigger must open the return wizard");
assert.match(ordersJs, /openP94ReturnDialog\(orderId\)/, "quick return trigger must reuse the Phase 94 dialog");
assert.match(ordersCss, /\.p100-quick-actions/, "orders.css must style quick actions");
assert.match(ordersCss, /\.p100-return-trigger/, "orders.css must style the return trigger");
assert.match(ordersCss, /html\[dir="rtl"\]\s+\.p100-quick-actions/, "orders.css must mirror quick actions in RTL");
assert.ok(!/innerHTML\s*=\s*`[^`]*\$\{order\.shipTo\}/.test(ordersJs), "quick actions must escape order values");

/* 6. PIN estimator hardening across header, PDP, checkout */
for (const token of [
  "isValidIndianPincode",
  "evaluatePincodeDelivery",
  "p100LocationHints",
  "renderLocationDeliveryHints",
  "p100_pin_eta",
  "p100_pin_cod_eligible",
  "p100_pin_express_eligible"
]) {
  assert.ok(headerJs.includes(token), `header.js must include ${token}`);
}
assert.match(headerJs, /window\.P100_HEADER_PINCODE\s*=/, "header.js must expose pincode helpers for audits");
assert.ok(headerJs.includes("electromart_delivery_eta_v1"), "header.js must persist the delivery ETA summary");
assert.match(headerJs, /id="p100LocationHints"/, "header modal template must include the PIN hints container");
assert.match(headerJs, /\/\^\[1-9\]\[0-9\]\{5\}\$\//, "header PIN validation must use the strict 6-digit Indian PIN regex");
const pdpUtils = pdpJs.match(/const PDP_FAST_DELIVERY_PREFIXES = [^\n]+\nconst PDP_CONVERSION_UTILS = Object\.freeze\(\{[\s\S]*?\n\}\);/);
assert.ok(pdpUtils, "PDP conversion utilities must remain present");
assert.match(pdpUtils[0], /getDeliveryServiceability\(pincode, today = new Date\(\)\)/, "PDP utilities must expose serviceability");
const pdpUtilityObject = new Function(`${pdpUtils[0].replace(/^const PDP_FAST_DELIVERY_PREFIXES/, "var PDP_FAST_DELIVERY_PREFIXES").replace("const PDP_CONVERSION_UTILS =", "var PDP_CONVERSION_UTILS =")}; return PDP_CONVERSION_UTILS;`)();
const fastPdp = pdpUtilityObject.getDeliveryServiceability("110001", new Date(2026, 0, 5));
assert.equal(fastPdp.serviceable, true);
assert.equal(fastPdp.expressEligible, true);
assert.equal(fastPdp.codEligible, true);
const standardPdp = pdpUtilityObject.getDeliveryServiceability("700001", new Date(2026, 0, 5));
assert.equal(standardPdp.serviceable, true);
const invalidPdp = pdpUtilityObject.getDeliveryServiceability("011001");
assert.equal(invalidPdp.valid, false);
assert.equal(invalidPdp.serviceable, false);
assert.ok(pdpJs.includes("pdpDeliveryBadges") && pdpJs.includes("p100_pin_serviceable"), "PDP estimator must render localized PIN badges");
assert.ok(pdpHtml.includes('id="pdpDeliveryBadges"'), "product-detail.html must mount the delivery badges");
assert.ok(pdpHtml.includes('aria-describedby="pdpDeliveryEstimate pdpDeliveryBadges"'), "PDP PIN input must describe both estimate and badges");
assert.ok(pdpCss.includes(".pdp-delivery-badges"), "product-detail.css must style the badges");
assert.ok(pdpCss.includes('html[dir="rtl"] .pdp-delivery-badges'), "product-detail.css must support RTL badges");

for (const token of [
  "PAYMENT_GATEWAY_METHODS",
  "evaluateCheckoutPincode",
  "evaluatePaymentSplitReadiness",
  "evaluatePaymentGatewayReadiness",
  "ensureCheckoutIdempotencyGuard",
  "renderPaymentGatewayReadiness",
  "renderCheckoutPinEstimate",
  "window.ElectroMartCheckout",
  "gatewayReadinessStatus",
  "p100_checkout_pin_invalid",
  "p100_gateway_razorpay_ready",
  "p100_gateway_fallback",
  "p100_gateway_idempotency_ready",
  "p100_payment_split_ready",
  "p100_payment_split_mismatch"
]) {
  assert.ok(checkoutJs.includes(token), `checkout.js must include ${token}`);
}
assert.match(checkoutJs, /function isAddressValid\(\) \{[\s\S]*?evaluateCheckoutPincode\([\s\S]*?\n\}/, "checkout address validation must validate the PIN code");
assert.match(checkoutJs, /const activeIdempotencyKey = ensureCheckoutIdempotencyGuard\(\)/, "checkout order placement must run the idempotency guard");
assert.match(checkoutJs, /function evaluateCheckoutPincode\(pin, today = new Date\(\)\) \{[\s\S]*?\n\}/);
assert.match(checkoutJs, /function evaluatePaymentSplitReadiness\(\{[\s\S]*?\n\}/);
assert.match(checkoutJs, /function evaluatePaymentGatewayReadiness\(config = \{\}\) \{[\s\S]*?\n\}/);
const methodsConst = checkoutJs.match(/const PAYMENT_GATEWAY_METHODS = Object\.freeze\(\[[\s\S]*?\]\);/);
const pinEvalFn = checkoutJs.match(/function evaluateCheckoutPincode\(pin, today = new Date\(\)\) \{[\s\S]*?\n\}/);
const splitEvalFn = checkoutJs.match(/function evaluatePaymentSplitReadiness\(\{[\s\S]*?\n\}/);
const gatewayEvalFn = checkoutJs.match(/function evaluatePaymentGatewayReadiness\(config = \{\}\) \{[\s\S]*?\n\}/);
assert.ok(methodsConst && pinEvalFn && splitEvalFn && gatewayEvalFn, "checkout pure readiness helpers must be extractable");
const checkoutHelpers = new Function(`
  ${methodsConst[0]}
  ${pinEvalFn[0]}
  ${splitEvalFn[0]}
  ${gatewayEvalFn[0]}
  return { evaluateCheckoutPincode, evaluatePaymentSplitReadiness, evaluatePaymentGatewayReadiness };
`)();
const pinFast = checkoutHelpers.evaluateCheckoutPincode("110001", new Date(2026, 0, 5));
assert.equal(pinFast.valid, true);
assert.equal(pinFast.serviceable, true);
assert.equal(pinFast.expressEligible, true);
assert.equal(pinFast.codEligible, true);
assert.equal(pinFast.days, 1);
for (const badPin of ["", "011001", "11000", "1100001", "11000a", "9999999"]) {
  const result = checkoutHelpers.evaluateCheckoutPincode(badPin);
  assert.equal(result.valid, false, `${badPin} must be rejected`);
  assert.equal(result.serviceable, false, `${badPin} must be unserviceable`);
}
const pinStandard = checkoutHelpers.evaluateCheckoutPincode("700001", new Date(2026, 0, 5));
assert.equal(pinStandard.valid, true);
assert.equal(pinStandard.expressEligible, false);
assert.ok(pinStandard.days >= 2 && pinStandard.days <= 4, "standard PIN ETA must be 2-4 days");

const splitValid = checkoutHelpers.evaluatePaymentSplitReadiness({ subtotal: 1000, total: 1180, coins: 100, method: "upi", methodValid: true });
assert.equal(splitValid.valid, true);
assert.equal(splitValid.coinsWithinCap, true);
assert.equal(splitValid.payable, 1080);
assert.equal(checkoutHelpers.evaluatePaymentSplitReadiness({ subtotal: 1000, total: 1180, coins: 101, method: "upi", methodValid: true }).valid, false, "coins over the 10% cap must fail validation");
assert.equal(checkoutHelpers.evaluatePaymentSplitReadiness({ subtotal: 1000, total: 1180, coins: 50, method: "card", methodValid: false }).valid, false, "invalid card details must fail readiness");
assert.equal(checkoutHelpers.evaluatePaymentSplitReadiness({ subtotal: 1000, total: 1180, coins: 50, method: "crypto", methodValid: true }).methodSupported, false, "unsupported payment methods must fail readiness");
for (const method of ["upi", "card", "netbanking", "emi", "cod", "wallet"]) {
  assert.equal(checkoutHelpers.evaluatePaymentSplitReadiness({ subtotal: 2000, total: 2360, coins: 100, method, methodValid: true }).valid, true, `${method} must be a supported readiness method`);
}
const gatewayLive = checkoutHelpers.evaluatePaymentGatewayReadiness({ provider: "razorpay", keyId: "rzp_live_demo", mode: "live" });
assert.equal(gatewayLive.razorpayReady, true);
assert.equal(gatewayLive.fallback, false);
const gatewayFallback = checkoutHelpers.evaluatePaymentGatewayReadiness({ provider: "simulated" });
assert.equal(gatewayFallback.provider, "simulated");
assert.equal(gatewayFallback.fallback, true);
assert.equal(gatewayFallback.onlineReady, true);
const gatewayNoKey = checkoutHelpers.evaluatePaymentGatewayReadiness({ provider: "razorpay", keyId: "" });
assert.equal(gatewayNoKey.fallback, true, "missing key must gracefully fall back");

assert.ok(checkoutHtml.includes('id="pinCodeError"'), "checkout.html must include the inline PIN error");
assert.ok(checkoutHtml.includes('id="checkoutPinBadges"'), "checkout.html must include PIN eligibility badges");
assert.ok(checkoutHtml.includes('id="gatewayReadinessStatus"'), "checkout.html must include gateway readiness status");
assert.match(checkoutHtml, /id="checkoutPinBadges"[^>]*role="status"[^>]*aria-live="polite"/, "checkout PIN badges must be announced");
assert.match(checkoutCss, /\.checkout-pin-badges/, "checkout.css must style PIN badges");
assert.match(checkoutCss, /\.p100-gateway-readiness/, "checkout.css must style readiness status");
assert.match(themeCss, /\.p100-pin-badge/, "amazon-theme.css must style shared PIN badges");
assert.match(themeCss, /\.p100-location-hints/, "amazon-theme.css must style header PIN hints");
assert.match(themeCss, /html\[dir="rtl"\] \.p100-location-hints/, "amazon-theme.css must mirror header PIN hints in RTL");

/* 7. Translations: 40 keys x 11 languages, native scripts, no forbidden brands */
const i18nWin = { location: { pathname: "/index.html" } };
const i18nDoc = {
  readyState: "complete",
  documentElement: { lang: "en", setAttribute() {} },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  getElementById() { return null; },
  addEventListener() {}
};
vm.runInNewContext(translationsSrc, {
  window: i18nWin,
  document: i18nDoc,
  localStorage: { getItem: () => "en", setItem() {} },
  console
});
const dictionaries = i18nWin.EM_TRANSLATIONS;
assert.ok(dictionaries && typeof dictionaries === "object", "translations.js must expose EM_TRANSLATIONS");
assert.ok(i18nWin.PHASE100_GOLIVE_I18N, "translations.js must expose PHASE100_GOLIVE_I18N");
assert.ok(translationsSrc.includes("Phase 100"), "translations.js must include the Phase 100 dictionary block");
assert.equal(PHASE100_KEYS.length, 40, "Phase 100 translation inventory must stay stable");

const SCRIPT_RANGES = {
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
for (const lang of LANGS) {
  const dict = dictionaries[lang];
  assert.ok(dict && typeof dict === "object", `missing dictionary for ${lang}`);
  for (const key of PHASE100_KEYS) {
    const value = dict[key];
    assert.equal(typeof value, "string", `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    assert.notEqual(value.trim(), key, `${lang}.${key} must not leak the raw key`);
    assert.doesNotMatch(value, FORBIDDEN_BRAND, `${lang}.${key} must not mention third-party marketplaces`);
    assert.doesNotMatch(value, NATIVE_BRAND_FORBIDDEN, `${lang}.${key} must not use forbidden native-script brands`);
    assert.doesNotMatch(value, /\bundefined\b|\bnull\b/i, `${lang}.${key} must not leak undefined/null`);
  }
  for (const [key, placeholders] of Object.entries(PLACEHOLDER_KEYS)) {
    for (const placeholder of placeholders) {
      assert.ok(dict[key].includes(placeholder), `${lang}.${key} must keep the ${placeholder} placeholder`);
    }
  }
  if (lang !== "en") {
    assert.match(dict.p100_search_products, SCRIPT_RANGES[lang], `${lang} search products label must use its native script`);
    assert.match(dict.p100_pin_serviceable, SCRIPT_RANGES[lang], `${lang} PIN serviceable label must use its native script`);
    assert.match(dict.p100_gateway_razorpay_ready, SCRIPT_RANGES[lang], `${lang} gateway label must use its native script`);
  }
  const p99Keys = Object.keys(dict).filter((key) => /^p99_/.test(key));
  assert.equal(p99Keys.length, 36, `${lang} must keep exactly 36 Phase 99 keys`);
}
assert.notEqual(dictionaries.hi.p100_search_products, dictionaries.en.p100_search_products, "Hindi labels must be localized");
assert.notEqual(dictionaries.ur.p100_currency_quick_link, dictionaries.en.p100_currency_quick_link, "Urdu labels must be localized");

/* 8. Phase 100.1 hotfix contracts */
for (const [label, css] of [["amazon-theme.css", themeCss], ["shared-search.css", sharedSearchCss]]) {
  assert.match(css, /@media \(min-width:\s*601px\) and \(max-width:\s*900px\)[\s\S]*?\.search-stack[\s\S]*?flex:\s*1 1 100%\s*!important/, `${label} must keep the tablet search on its own full-width row`);
  assert.match(css, /@media \(min-width:\s*601px\) and \(max-width:\s*900px\)[\s\S]*?form\[data-shared-search="1"\][\s\S]*?min-width:\s*min\(100%,\s*260px\)\s*!important/, `${label} must give the tablet search bar a >=260px minimum width`);
}
assert.ok(!/localStorage\.getItem\("electromart_lang"\)\s*\|\|\s*"hi"/.test(pdpJs), "product-detail.js must default missing language preference to English");
assert.match(pdpJs, /document\.addEventListener\("DOMContentLoaded",[\s\S]*?localStorage\.getItem\("electromart_lang_v1"\)\s*\|\|\s*localStorage\.getItem\("electromart_lang"\)\s*\|\|\s*"en"/, "product-detail.js DOMContentLoaded must fall back to en");
for (const file of ["products-data.js", "review.js", "translations.js"]) {
  assert.ok(!/localStorage\.getItem\("electromart_lang"\)\s*\|\|\s*"hi"/.test(read(file)), `${file} must default missing language preference to English`);
}

/* 9. Brand safety and security hygiene in new code */
const forbiddenSnippets = [
  /fetch\([^)]*db\.json/,
  /localStorage\.setItem\([^)]*db\.json/,
  /document\.write\(/,
  /eval\(/
];
for (const [file, src] of [["shared-search.js", sharedSearch], ["header.js", headerJs], ["cart.js", cartJs], ["orders.js", ordersJs], ["product-detail.js", pdpJs], ["checkout.js", checkoutJs]]) {
  for (const pattern of forbiddenSnippets) {
    assert.ok(!pattern.test(src), `${file} must not include forbidden pattern ${pattern}`);
  }
}

async function runPhase1001RuntimeAssertions() {
  const { chromium } = require("playwright");
  const { createStaticServer } = require("../qa-static-server");
  const server = createStaticServer({ root });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const prepareContext = async (viewport) => {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.route("**/*", (route) => {
      const type = route.request().resourceType();
      if (type === "font" || type === "image") {
        return route.abort();
      }
      return route.continue();
    });
    await page.route("**/api/**", (route) => route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ items: [], products: [], questions: [], reviews: [], summary: { average: 0, count: 0, histogram: [] } })
    }));
    return { context, page };
  };
  try {
    const { context, page } = await prepareContext({ width: 800, height: 600 });
    await page.goto(`${baseUrl}/index.html`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForSelector("#searchInput", { timeout: 15000 });
    await page.waitForFunction(() => {
      const input = document.getElementById("searchInput");
      const form = input && input.closest("form");
      return Boolean(form && form.getBoundingClientRect().width >= 240);
    }, { timeout: 15000 });
    await page.evaluate(() => {
      const input = document.getElementById("searchInput");
      input.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
      setter.call(input, "gaming");
      input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: "gaming" }));
    });
    await page.waitForSelector(".search-suggestions:not([hidden])[role=\"listbox\"] [data-suggestion-type]", { timeout: 15000 });
    const searchLayout = await page.evaluate(() => {
      const input = document.getElementById("searchInput");
      const form = input.closest("form");
      const listbox = document.querySelector(".search-suggestions[role=\"listbox\"]");
      return {
        formWidth: form.getBoundingClientRect().width,
        inputWidth: input.getBoundingClientRect().width,
        listboxWidth: listbox.getBoundingClientRect().width,
        expanded: input.getAttribute("aria-expanded")
      };
    });
    assert.ok(searchLayout.formWidth >= 240, `800px search form must be >= 240px wide (got ${searchLayout.formWidth})`);
    assert.ok(searchLayout.inputWidth >= 240, `800px search input must be >= 240px wide (got ${searchLayout.inputWidth})`);
    assert.ok(searchLayout.listboxWidth >= 240, `800px predictive listbox must be >= 240px wide (got ${searchLayout.listboxWidth})`);
    assert.equal(searchLayout.expanded, "true", "predictive search input must report aria-expanded=true");
    await context.close();

    const pdpSession = await prepareContext({ width: 1280, height: 900 });
    await pdpSession.page.goto(`${baseUrl}/product-detail.html?id=1`, { waitUntil: "domcontentloaded", timeout: 30000 });
    await pdpSession.page.waitForFunction(() => document.documentElement.lang === "en", { timeout: 15000 });
    const freshPdp = await pdpSession.page.evaluate(() => ({
      lang: document.documentElement.lang,
      dir: document.documentElement.dir,
      storedV1: localStorage.getItem("electromart_lang_v1"),
      stored: localStorage.getItem("electromart_lang")
    }));
    assert.equal(freshPdp.lang, "en", "fresh-session PDP must default to lang=en");
    assert.equal(freshPdp.dir, "ltr", "fresh-session PDP must default to ltr");
    assert.equal(freshPdp.storedV1, null, "fresh-session PDP must not invent a stored language preference");
    await pdpSession.page.evaluate(() => {
      localStorage.setItem("electromart_lang_v1", "ur");
      localStorage.setItem("electromart_lang", "ur");
    });
    await pdpSession.page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
    await pdpSession.page.waitForFunction(() => document.documentElement.lang === "ur" && document.documentElement.dir === "rtl", { timeout: 15000 });
    assert.equal(await pdpSession.page.evaluate(() => document.documentElement.lang), "ur", "explicit Urdu preference must be preserved on PDP");
    await pdpSession.context.close();
  } finally {
    await browser.close().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
  }
}

runPhase1001RuntimeAssertions()
  .then(() => {
    console.log("Phase 100 flagship search, save-for-later, tracking, PIN, gateway and Phase 100.1 responsive/locale contract passed.");
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
