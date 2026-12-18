const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const html = read("product-detail.html");
const script = read("product-detail.js");
const theme = read("amazon-theme.css");
const translationsSource = read("translations.js");

const locales = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const translationKeys = [
  "p91_delivery_label",
  "p91_delivery_pincode_placeholder",
  "p91_check_delivery",
  "p91_enter_pincode",
  "p91_invalid_pincode",
  "p91_save_pincode_error",
  "p91_delivery_fast",
  "p91_delivery_standard",
  "p91_bundle_title",
  "p91_bundle_accessory",
  "p91_bundle_total",
  "p91_bundle_savings",
  "p91_bundle_add_all",
  "p91_bundle_added",
  "p91_bundle_select_one",
  "p91_emi_starts_at",
  "p91_per_month",
  "p91_view_plans",
  "p91_bank_offers",
  "p91_payment_offers",
  "p91_emi_modal_title",
  "p91_emi_tenure",
  "p91_emi_monthly",
  "p91_emi_no_cost",
  "p91_emi_standard",
  "p91_bank_offer_terms",
  "p91_emi_disclaimer",
  "p91_close"
];

const utilityMatch = script.match(
  /const PDP_CONVERSION_UTILS = Object\.freeze\(\{([\s\S]*?)\r?\n\}\);\r?\nwindow\.ElectroMart/
);
assert.ok(utilityMatch, "product-detail.js must expose isolated PDP conversion utilities");
const utilities = new Function(
  "PDP_FAST_DELIVERY_PREFIXES",
  `return Object.freeze({${utilityMatch[1]}});`
)(new Set(["11", "30", "38", "40", "41", "50", "56", "60", "70", "80"]));

assert.equal(utilities.isValidPincode("302029"), true, "Jaipur pincode must be accepted");
assert.equal(utilities.isValidPincode("110001"), true, "Delhi pincode must be accepted");
assert.equal(utilities.isValidPincode("012345"), false, "Indian pincodes cannot start with zero");
assert.equal(utilities.isValidPincode("11000"), false, "pincodes must contain exactly six digits");
assert.equal(utilities.isValidPincode("1100a1"), false, "pincodes must contain only digits");
assert.equal(utilities.estimateDelivery("302029", new Date(2026, 0, 1)).days, 1, "Jaipur should receive the next-day estimate");
assert.equal(utilities.estimateDelivery("110001", new Date(2026, 0, 1)).days, 1, "Delhi should receive the next-day estimate");
assert.ok([2, 3, 4].includes(utilities.estimateDelivery("123456", new Date(2026, 0, 1)).days), "other valid pincodes should receive a 2–4 day estimate");
assert.deepEqual(
  JSON.parse(JSON.stringify(utilities.calculateBundleTotals([
    { price: 100, listPrice: 120 },
    { price: 50, listPrice: 70 }
  ]))),
  { totalPrice: 150, totalSavings: 40 },
  "bundle totals must sum selected prices and their list-price savings"
);
assert.deepEqual(
  JSON.parse(JSON.stringify(utilities.calculateBundleTotals([]))),
  { totalPrice: 0, totalSavings: 0 },
  "an empty selection must not produce a negative or stale total"
);

for (const id of ["pdpDeliveryPincode", "pdpCheckDelivery", "pdpDeliveryEstimate", "pdpFinanceModal", "pdpEmiTrigger", "pdpBankOffersTrigger"]) {
  assert.ok(html.includes(`id="${id}"`), `product-detail.html must include #${id}`);
}
assert.match(html, /product-detail\.js\?v=20261218a/, "PDP must use a refreshed script URL so browsers do not reuse the pre-fix handler bundle");
assert.match(html, /id="pdpDeliveryPincode"[^>]*maxlength="6"/, "delivery pincode input must cap input at six characters");
assert.match(html, /id="pdpFinanceModal"[^>]*<dialog|<dialog[^>]*id="pdpFinanceModal"/, "finance details must use an accessible native dialog");
assert.match(html, /aria-labelledby="pdpFinanceModalTitle"/, "finance dialog must have an accessible title");
for (const key of ["p91_emi_tenure", "p91_emi_no_cost", "p91_emi_standard", "p91_bank_offer_terms", "p91_emi_disclaimer"]) {
  assert.ok(html.includes(`data-i18n="${key}"`), `finance dialog must translate ${key}`);
}
assert.match(script, /PDP_FINANCE_TENURES\s*=\s*\[3,\s*6,\s*9,\s*12\]/, "EMI drawer must include 3, 6, 9 and 12 month plans");
assert.match(script, /function renderFrequentlyBoughtTogether[\s\S]*?data-pdp-bundle[\s\S]*?p91_bundle_add_all/, "bundle renderer must offer selected products and a single Add All action");
assert.match(script, /PDP_CONVERSION_UTILS\.calculateBundleTotals/, "bundle renderer must calculate the selected combined price and savings");
assert.match(script, /localStorage\.setItem\(["']electromart_delivery_pincode["']/, "a valid delivery pincode must use the existing shared location key");
assert.match(script, /function renderPdpFinanceModal[\s\S]*?PDP_FINANCE_TENURES\.map[\s\S]*?calculatePdpEmi/, "finance dialog must render standard and no-cost EMI estimates for each tenure");
assert.match(script, /showModal\(\)/, "finance dialog must open using the native modal API");
assert.match(script, /bindPdpDeliveryChecker\(\);\r?\nbindPdpFinanceDialog\(\);\r?\ninitProductPage\(\);/, "delivery and finance controls must bind during initial page startup");

for (const selector of [".pdp-delivery-checker", ".pdp-bundle-items", ".pdp-finance-dialog", ".pdp-finance-trigger"]) {
  assert.ok(theme.includes(selector), `amazon-theme.css must style ${selector}`);
}
assert.match(theme, /pdp-bundle-items[\s\S]*?overflow-x:\s*auto/, "the product bundle rail must remain usable on narrow screens");
assert.match(theme, /:focus-visible/, "new PDP controls must retain visible keyboard focus");

const translationWindow = { location: { pathname: "/product-detail.html" } };
const translationDocument = {
  readyState: "complete",
  documentElement: { lang: "en", setAttribute() {} },
  querySelectorAll: () => [],
  querySelector: () => null,
  getElementById: () => null,
  addEventListener() {}
};
new Function("window", "document", "localStorage", translationsSource)(
  translationWindow,
  translationDocument,
  { getItem: () => "en", setItem() {} }
);
const translations = translationWindow.EM_TRANSLATIONS;
assert.ok(translations, "translations.js must expose the ElectroMart dictionaries");

const forbiddenBrand = /\b(amazon|amazons|flipkart|walmart|snapdeal|meesho)\b/i;
for (const locale of locales) {
  assert.ok(translations[locale], `${locale} translation dictionary must exist`);
  for (const key of translationKeys) {
    const value = translations[locale][key];
    assert.equal(typeof value, "string", `${key} must have a ${locale} translation`);
    assert.ok(value.trim(), `${key} must not be blank in ${locale}`);
    assert.doesNotMatch(value, forbiddenBrand, `${key} in ${locale} must preserve pure ElectroMart branding`);
  }
}

console.log("Phase 91 PDP conversion contract passed.");
