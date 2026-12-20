/* ==========================================================================
   ElectroMart — Phase 99 extended contract
   --------------------------------------------------------------------------
   Locks the expanded Phase 99 deliverables:
     1. Below-the-fold "From the Manufacturer / A+ Brand Highlights" section
        and "Compare with Similar Items" table rendered from normalized data.
     2. Exchange selector inline brand / condition-tier estimate and instant
        effective-price recalculation.
     3. "Add a Protection Plan" checkbox add-on with cart/checkout live
        `protection:updated` refresh and GST invoice metadata.
     4. ElectroMart Coins invoice display compatibility.
     5. All 30 `p99x_*` extended labels in 11 Indian languages while keeping
        the Phase 99 36-key contract intact.
   ========================================================================== */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

console.log('======================================================================');
console.log('=== Phase 99 extended — A+, Compare, Protection & Exchange ==========');
console.log('======================================================================');

const LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;
const P99X_KEYS = [
  'p99x_exchange_selector_title',
  'p99x_exchange_selector_subtitle',
  'p99x_exchange_brand_label',
  'p99x_exchange_condition_label',
  'p99x_exchange_estimate_label',
  'p99x_exchange_effective_label',
  'p99x_compare_title',
  'p99x_compare_subtitle',
  'p99x_compare_feature_col',
  'p99x_compare_rating',
  'p99x_compare_price',
  'p99x_compare_key_specs',
  'p99x_compare_warranty',
  'p99x_compare_add_to_cart',
  'p99x_compare_added',
  'p99x_compare_out_of_stock',
  'p99x_compare_this_item',
  'p99x_aplus_from_manufacturer',
  'p99x_aplus_title',
  'p99x_aplus_story',
  'p99x_aplus_specs_title',
  'p99x_aplus_warranty_title',
  'p99x_aplus_assurance_title',
  'p99x_aplus_assurance_text',
  'p99x_warranty_renewed',
  'p99x_warranty_default',
  'p99x_protection_title',
  'p99x_protection_help',
  'p99x_protection_add_label',
  'p99x_protection_add_hint'
];

/* --------------------------------------------------------------------------
   1. Syntax checks
   -------------------------------------------------------------------------- */
for (const file of ['product-detail.js', 'cart.js', 'checkout.js', 'invoice.js', 'translations.js']) {
  new vm.Script(read(file), { filename: file });
}
console.log('  [PASS] Phase 99 extended scripts parse cleanly.');

/* --------------------------------------------------------------------------
   2. i18n coverage
   -------------------------------------------------------------------------- */
const translationsSrc = read('translations.js');
const i18nWin = { location: { pathname: '/product-detail.html' } };
const i18nDoc = {
  readyState: 'complete',
  documentElement: { lang: 'en', setAttribute() {} },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  getElementById() { return null; },
  addEventListener() {}
};
vm.runInNewContext(translationsSrc, {
  window: i18nWin,
  document: i18nDoc,
  localStorage: { getItem: () => 'en', setItem() {} },
  console
});
const dictionaries = i18nWin.EM_TRANSLATIONS;
const extendedI18n = i18nWin.PHASE99X_EXTENDED_I18N;
assert.ok(extendedI18n && typeof extendedI18n === 'object', 'translations.js must expose PHASE99X_EXTENDED_I18N');
assert.ok(i18nWin.PHASE99_REVIEWS_QA_COINS_I18N, 'translations.js must keep PHASE99_REVIEWS_QA_COINS_I18N');
LANGS.forEach((lang) => {
  const dict = dictionaries[lang];
  assert.ok(dict && typeof dict === 'object', `missing dictionary for ${lang}`);
  P99X_KEYS.forEach((key) => {
    const value = dict[key];
    assert.equal(typeof value, 'string', `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    assert.notEqual(value.trim(), key, `${lang}.${key} must not leak the raw key`);
    assert.doesNotMatch(value, FORBIDDEN_BRAND, `${lang}.${key} must stay ElectroMart branded`);
    assert.doesNotMatch(value, /\bundefined\b|\bnull\b/i, `${lang}.${key} must not leak undefined/null`);
  });
  assert.ok(dict.p99x_aplus_story.includes('{brand}'), `${lang} A+ story must include {brand}`);
  assert.ok(dict.p99x_aplus_story.includes('{name}'), `${lang} A+ story must include {name}`);
  const p99Keys = Object.keys(dict).filter((key) => /^p99_/.test(key));
  assert.equal(p99Keys.length, 36, `${lang} must retain exactly 36 p99_* keys`);
  const extendedKeys = Object.keys(dict).filter((key) => /^p99x_/.test(key));
  assert.equal(extendedKeys.length, P99X_KEYS.length, `${lang} must expose all ${P99X_KEYS.length} p99x_* keys`);
});
assert.notEqual(dictionaries.hi.p99x_compare_title, dictionaries.en.p99x_compare_title, 'Hindi compare title must be localized');
assert.match(dictionaries.ta.p99x_aplus_title, /[\u0B80-\u0BFF]/, 'Tamil A+ title must use Tamil script');
assert.match(dictionaries.ur.p99x_protection_add_label, /[\u0600-\u06FF]/, 'Urdu protection label must use Urdu script');
console.log('  [PASS] All 11 Indian languages ship every p99x_* extended label with placeholders.');

/* --------------------------------------------------------------------------
   3. A+ Brand Content & Compare with Similar Items
   -------------------------------------------------------------------------- */
const pdpHtml = read('product-detail.html');
const pdpJs = read('product-detail.js');
const pdpCss = read('product-detail.css');

[
  'id="aplusBrandBlock"',
  'aria-labelledby="aplusBrandTitle"',
  'id="compareSimilarBlock"',
  'id="compareSimilarTableWrap"',
  'id="compareSimilarTable"',
  'id="compareSimilarTitle"',
  'data-i18n="p99x_compare_title"',
  'data-i18n="p99x_compare_subtitle"'
].forEach((token) => {
  assert.ok(pdpHtml.includes(token), `product-detail.html must include ${token}`);
});

const detailIndex = pdpHtml.indexOf('<section id="productDetail"');
const detailCloseIndex = pdpHtml.indexOf('</section>', detailIndex);
const aplusIndex = pdpHtml.indexOf('id="aplusBrandBlock"');
const compareIndex = pdpHtml.indexOf('id="compareSimilarBlock"');
assert.ok(detailIndex >= 0 && detailCloseIndex > detailIndex, 'productDetail section must exist');
assert.ok(aplusIndex > detailCloseIndex, 'A+ brand block must sit outside #productDetail');
assert.ok(compareIndex > detailCloseIndex, 'Compare with Similar block must sit outside #productDetail');
assert.ok(compareIndex > aplusIndex, 'Compare block should follow the A+ brand block');

[
  'function getPdpWarrantySummary',
  'function renderAplusBrandContent',
  'function getSimilarCandidatePool',
  'function selectSimilarProducts',
  'function renderCompareSimilarItems',
  'From the Manufacturer',
  'normalizeProductView(product)',
  'getProductCategoryFamily',
  'data-compare-add-id',
  'addProductToCart(targetId, 1)',
  '.slice(0, 3)',
  'renderAplusBrandContent(product);',
  'renderCompareSimilarItems(product);',
  'renderCompareSimilarItems(product, mergedRemote);',
  'escapeHtml(',
  'escapeAttribute('
].forEach((token) => {
  assert.ok(pdpJs.includes(token), `product-detail.js must contain ${token}`);
});
assert.ok(
  pdpJs.includes('renderAplusBrandContent(product);') &&
  pdpJs.includes('renderCompareSimilarItems(product);') &&
  pdpJs.indexOf('renderAplusBrandContent(product);') > pdpJs.indexOf('function renderProduct(product)'),
  'renderProduct must invoke the A+ and Compare renderers'
);
assert.ok(
  /pdp-aplus-brand/.test(pdpCss) &&
  /pdp-compare-similar-table/.test(pdpCss) &&
  /pdp-compare-add-btn/.test(pdpCss) &&
  /pdp-aplus-spec-card/.test(pdpCss),
  'product-detail.css must style the A+ cards and compare table'
);

// Verify same-category selection returns at most 3 similar items.
const selectStart = pdpJs.indexOf('function selectSimilarProducts');
const selectEnd = pdpJs.indexOf('function renderCompareSimilarItems', selectStart);
assert.ok(selectStart >= 0 && selectEnd > selectStart, 'selectSimilarProducts must exist');
const selectCtx = {
  normalizeProductView: (p) => p,
  getProductCategoryFamily: (p) => String(p.category || ''),
  mergeProductListsById: (...lists) => lists.flat()
};
vm.createContext(selectCtx);
vm.runInContext(`${pdpJs.slice(selectStart, selectEnd)}\nthis.selectSimilarProducts = selectSimilarProducts;`, selectCtx);
const currentProduct = { id: 'cur', category: 'laptop', brand: 'ElectroMart', price: 50000, rating: 4.5, stock: 5 };
const candidatePool = [
  { id: 'cur', category: 'laptop', price: 50000 },
  { id: 'a', category: 'laptop', price: 48000, rating: 4.2, stock: 4 },
  { id: 'b', category: 'laptop', price: 52000, rating: 4.8, stock: 8 },
  { id: 'c', category: 'laptop', price: 45000, rating: 4.0, stock: 0 },
  { id: 'd', category: 'laptop', price: 51000, rating: 4.9, stock: 2 },
  { id: 'e', category: 'audio', price: 51000, rating: 5.0, stock: 2 }
];
const selected = selectCtx.selectSimilarProducts(currentProduct, candidatePool);
assert.equal(selected.length, 3, 'Compare table must include at most 3 similar products');
assert.ok(selected.every((item) => item.id !== 'cur'), 'Compare candidates must exclude the current product');
assert.ok(selected.every((item) => item.category === 'laptop'), 'Compare should prefer same-category products');
console.log('  [PASS] A+ Brand Content and Compare with Similar Items (max 3 same-category) verified.');

/* --------------------------------------------------------------------------
   4. Exchange selector inline estimate
   -------------------------------------------------------------------------- */
[
  'id="pdpExchangeEstimatePanel"',
  'id="pdpExchangeEstimateBrand"',
  'id="pdpExchangeEstimateCondition"',
  'id="pdpExchangeEstimateValue"',
  'id="pdpExchangeEffectivePrice"',
  'data-i18n="p99x_exchange_brand_label"',
  'data-i18n="p99x_exchange_condition_label"',
  'data-i18n="p99x_exchange_estimate_label"',
  'data-i18n="p99x_exchange_effective_label"'
].forEach((token) => {
  assert.ok(pdpHtml.includes(token), `product-detail.html must include ${token}`);
});
[
  'function getPdpExchangeConditionTier',
  'function renderExchangeEstimate',
  'conditionTier: getPdpExchangeConditionTier(condition)',
  'pdpExchangeEstimateBrand',
  'pdpExchangeEstimateCondition',
  'pdpExchangeEstimateValue',
  'pdpExchangeEffectivePrice',
  'renderExchangeEstimate(currentEx)',
  'renderExchangeEstimate(null)'
].forEach((token) => {
  assert.ok(pdpJs.includes(token), `product-detail.js must contain ${token}`);
});
assert.ok(
  pdpJs.includes('PDP_EXCHANGE_STORAGE_KEY = "electromart_exchange_cart_v1"') &&
  pdpJs.includes('id="pdpExchangeSelectorCard"') === false,
  'Phase 30 exchange storage token must stay intact'
);
assert.ok(pdpJs.includes('function renderPdpExchangeWidget') && pdpJs.includes('function openExchangeModal'), 'Phase 30 exchange functions must remain');
const tierStart = pdpJs.indexOf('function getPdpExchangeConditionTier');
const tierEnd = pdpJs.indexOf('function getPdpWarrantySummary', tierStart);
assert.ok(tierStart >= 0 && tierEnd > tierStart, 'getPdpExchangeConditionTier must exist');
const tierCtx = { asCleanText: (v, fallback = '') => String(v == null ? fallback : v).trim() || fallback };
vm.createContext(tierCtx);
vm.runInContext(`${pdpJs.slice(tierStart, tierEnd)}\nthis.tier = getPdpExchangeConditionTier;`, tierCtx);
assert.match(tierCtx.tier({ power: 'yes', screen: 'flawless', body: 'flawless' }), /Excellent/);
assert.match(tierCtx.tier({ power: 'yes', screen: 'minor', body: 'flawless' }), /Very Good/);
assert.match(tierCtx.tier({ power: 'no', screen: 'flawless', body: 'flawless' }), /Fair/);
assert.match(tierCtx.tier({ power: 'yes', screen: 'cracked', body: 'heavy' }), /Fair/);
console.log('  [PASS] Exchange selector inline brand/condition tier estimate and effective price recalculation verified.');

/* --------------------------------------------------------------------------
   5. Add a Protection Plan checkbox + live cart/checkout/invoice wiring
   -------------------------------------------------------------------------- */
[
  'id="protectionPlanWidget"',
  'data-i18n="sub_warranty"'
].forEach((token) => {
  assert.ok(pdpHtml.includes(token), `product-detail.html must include ${token}`);
});
[
  'id="protectionPlanCheckbox"',
  'id="protectionPlanChoices"',
  'data-i18n="p99x_protection_add_label"',
  'data-i18n="p99x_protection_help"',
  'data-i18n="p99x_protection_add_hint"',
  'setSelectedProtection(product.id, planId)',
  'setSelectedProtection(product.id, null)',
  'protection:updated',
  '_pdpProtectionUpdatedBound'
].forEach((token) => {
  // The widget is rendered from JS strings, so HTML-escaped IDs appear in JS.
  assert.ok(pdpJs.includes(token), `product-detail.js must contain ${token}`);
});
assert.ok(pdpJs.includes('checkbox') && pdpJs.includes('Add a Protection Plan'), 'Protection widget must present an Add a Protection Plan checkbox');
assert.ok(pdpJs.includes('ELECTROMART_PROTECTION_PLANS'), 'Protection widget must use the warranty plan catalog');

const cartJs = read('cart.js');
const checkoutJs = read('checkout.js');
const invoiceJs = read('invoice.js');
const invoiceHtml = read('invoice.html');
assert.ok(cartJs.includes('protection:updated') && cartJs.includes('renderCart()'), 'cart.js must refresh live on protection:updated');
assert.ok(checkoutJs.includes('protection:updated') && checkoutJs.includes('refreshCheckoutState()'), 'checkout.js must refresh live on protection:updated');
assert.ok(cartJs.includes('protectionPlan') && checkoutJs.includes('protectionPlan'), 'cart and checkout must preserve protectionPlan metadata');
assert.ok(cartJs.includes('buildProtectionLine') && checkoutJs.includes('buildProtectionLine'), 'cart and checkout must use buildProtectionLine');
assert.ok(invoiceJs.includes('protectionPlan') && invoiceJs.includes('sacCode') && invoiceJs.includes('isProtectionPlan'), 'invoice.js must render protection service metadata');
assert.ok(invoiceJs.includes('coinsRedeemed') && invoiceJs.includes('coinsDiscount'), 'invoice.js must normalize ElectroMart Coins fields');
assert.ok(invoiceHtml.includes('id="coinsRow"') && invoiceHtml.includes('id="coinsValue"'), 'invoice.html must expose the ElectroMart Coins summary row');
assert.ok(invoiceHtml.includes('ElectroMart Coins Redeemed'), 'invoice.html must label the ElectroMart Coins redemption row');
assert.ok(pdpCss.includes('.protection-plan-choices') && pdpCss.includes('.protection-toggle'), 'product-detail.css must style the protection checkbox UI');
console.log('  [PASS] Protection Plan checkbox, live cart/checkout refresh and invoice metadata/coins display verified.');

/* --------------------------------------------------------------------------
   6. Brand safety for extended payloads
   -------------------------------------------------------------------------- */
const extendedSnippets = [
  ...P99X_KEYS.map((key) => LANGS.map((lang) => dictionaries[lang][key]).join('\n')),
  pdpHtml.slice(aplusIndex, pdpHtml.indexOf('id="frequentlyViewedTogether"', compareIndex)),
  pdpJs.slice(pdpJs.indexOf('function getPdpExchangeConditionTier'), pdpJs.indexOf('function renderAplusBrandContent')),
  pdpJs.slice(pdpJs.indexOf('function renderAplusBrandContent'), pdpJs.indexOf('window.renderCompareSimilarItems')),
  pdpJs.slice(pdpJs.indexOf('function renderExchangeEstimate'), pdpJs.indexOf('function restoreNormalPrice')),
  pdpJs.slice(pdpJs.indexOf('function renderProtectionAddon'), pdpJs.indexOf('window.renderProtectionAddon')),
  pdpCss.slice(pdpCss.indexOf('Phase 99 extended — A+'))
].join('\n');
assert.doesNotMatch(extendedSnippets, FORBIDDEN_BRAND, 'Extended Phase 99 payloads must stay 100% ElectroMart branded');
console.log('  [PASS] All extended customer-visible copy is 100% ElectroMart branded.');

console.log('======================================================================');
console.log('✓ ALL PHASE 99 EXTENDED CHECKS PASSED');
console.log('======================================================================');
