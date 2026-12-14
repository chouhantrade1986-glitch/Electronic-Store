// Phase 68 — Language Settings & Cart Page parity contract.
// Locks:
//   1. Compact 6px 10px language radio rows + Currency / Region panel + full-width
//      browsing-trends product rail + personalized sign-in bar above the footer.
//   2. Cart empty state (hero card with #ffd814 Sign in + bordered Sign up, hidden
//      delivery/coupon/order summary, recently viewed right rail) and populated state.
//   3. Two bottom product rails + personalized sign-in strip.
//   4. 11-language copy coverage and 100% pure ElectroMart brand safety.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const visibleText = (html) =>
  html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

const langHtml = read('language-settings.html');
const cartHtml = read('cart.html');
const cartJs = read('cart.js');
const cartCss = read('cart.css');
const themeCss = read('amazon-theme.css');
const translations = read('translations.js');

// ===========================================================================
// 1. language-settings.html — compact rows, currency panel, rail, sign-in bar
// ===========================================================================
assert.ok(langHtml.includes('class="lang-options-list"'), 'language-settings must keep the 11-language list');
const rowRule = langHtml.match(/\.lang-option-row\s*\{[^}]*\}/s);
assert.ok(rowRule, 'language-settings must style .lang-option-row');
assert.match(rowRule[0], /padding:\s*6px\s+10px\s*;/, 'language radio rows must be compact (padding 6px 10px)');
const listRule = langHtml.match(/\.lang-options-list\s*\{[^}]*\}/s);
assert.ok(listRule, 'language-settings must style .lang-options-list');
assert.match(listRule[0], /gap:\s*[0-4]px\s*;/, 'the 11 language rows must use a tight vertical gap');
assert.equal(
  (langHtml.match(/<input type="radio" name="languagePref"/g) || []).length,
  11,
  'all 11 language radios must stay present'
);

assert.ok(langHtml.includes('id="currencyRegionPanel"'), 'language-settings must render the Currency / Region panel');
for (const token of ['data-i18n="p68_currency_region"', 'data-i18n="p68_currency_inr"', 'data-i18n="p68_region_india"']) {
  assert.ok(langHtml.includes(token), `Currency / Region panel must include ${token}`);
}
assert.ok(langHtml.includes('INR ₹ — Indian Rupee'), 'Currency panel must show INR ₹ — Indian Rupee');
assert.ok(langHtml.includes('>India<'), 'Currency panel must show India');
const currencyCss = langHtml.match(/\.lang-currency-panel\s*\{[^}]*\}/s);
assert.ok(currencyCss, 'language-settings must style .lang-currency-panel');

// Full-width browsing-trends rail below the language card.
assert.ok(langHtml.includes('id="langRecommendedRail"'), 'language-settings must render the browsing-trends rail');
assert.ok(langHtml.includes('data-i18n="p68_recommended_browsing_trends"'), 'rail heading must be translated');
assert.ok(langHtml.includes('class="amz-shelf-row"'), 'rail must use the shared shelf row');
assert.ok(langHtml.includes('class="amz-carousel-paddle prev"') && langHtml.includes('class="amz-carousel-paddle next"'), 'rail must include carousel paddles');
assert.ok(langHtml.includes('products-data.js'), 'language-settings must load the shared catalog');
assert.ok(langHtml.includes('homepage-products.js'), 'language-settings must load homepage-products.js');
assert.ok(langHtml.includes('EM_CATALOG'), 'language-settings rail must read EM_CATALOG');
const railCss = langHtml.match(/\.p68-lang-rail\s*\{[^}]*\}/s);
assert.ok(railCss, 'language-settings must style the full-width rail');
assert.match(railCss[0], /width:\s*100%\s*;/, 'the recommendation rail must span the full width');

const order = [
  'translations.js',
  'products-data.js',
  'universal-i18n-bus.js',
  'header.js',
  'shared-search.js',
  'homepage-products.js'
].map((file) => langHtml.indexOf(file));
for (let i = 1; i < order.length; i++) {
  assert.ok(order[i] > order[i - 1], 'language-settings scripts must load in canonical order');
}

// Personalized sign-in bar above the footer.
const recPos = langHtml.indexOf('class="recommendations-banner"');
const backTopPos = langHtml.indexOf('class="back-to-top"');
const footerPos = langHtml.indexOf('class="amazon-footer"');
assert.ok(recPos > -1 && backTopPos > recPos && footerPos > backTopPos, 'the personalized sign-in bar must sit above the footer');
assert.ok(langHtml.includes('data-i18n="recommendations_title"'), 'sign-in bar must keep the personalized recommendations heading');
assert.ok(langHtml.includes('data-i18n="sign_in"'), 'sign-in bar must keep the Sign in button');

// ===========================================================================
// 2. cart.html — empty/populated structure + bottom rails + sign-in strip
// ===========================================================================
assert.ok(cartHtml.includes('<aside class="cart-summary">'), 'cart.html must keep the 320px summary rail');
for (const token of [
  'id="cartSummaryFilled"',
  'id="cartSummaryEmpty"',
  'id="cartRecentlyViewedList"',
  'data-i18n="p68_recently_viewed_title"',
  'id="cartDeliveryBox"',
  'id="cartCouponBox"',
  'id="orderSummaryBlock"'
]) {
  assert.ok(cartHtml.includes(token), `cart.html must include ${token}`);
}

assert.ok(cartHtml.includes('id="cartRecommendationRails"'), 'cart.html must render the bottom recommendation rails');
assert.ok(cartHtml.includes('id="cartRecentBoughtRail"'), 'cart.html must render the recent-history rail');
assert.ok(cartHtml.includes('id="cartRecommendedRail"'), 'cart.html must render the shopping-trends rail');
assert.ok(cartHtml.includes('data-i18n="p68_recent_history_bought"'), 'recent-history rail heading must be translated');
assert.ok(cartHtml.includes('data-i18n="p68_shopping_trends"'), 'shopping-trends rail heading must be translated');
for (const railId of ['cartRecentBoughtRail', 'cartRecommendedRail']) {
  const start = cartHtml.indexOf(`id="${railId}"`);
  const wrapperStart = cartHtml.lastIndexOf('amz-carousel-wrapper', start);
  assert.ok(wrapperStart > -1, `${railId} must sit inside a carousel wrapper`);
}
assert.ok(cartHtml.includes('id="cartSignInStrip"'), 'cart.html must render the personalized sign-in strip');
assert.ok(cartHtml.includes('data-i18n="recommendations_title"'), 'cart sign-in strip must keep the personalized heading');
assert.ok(cartHtml.includes('data-i18n="sign_in"'), 'cart sign-in strip must keep the Sign in CTA');

// ===========================================================================
// 3. cart.js — empty-state switching, hero CTAs, recently viewed, rails
// ===========================================================================
assert.match(cartJs, /cartSummaryFilledEl\.hidden\s*=\s*isEmpty/, 'cart.js must hide the buy box when the cart is empty');
assert.match(cartJs, /cartSummaryEmptyEl\.hidden\s*=\s*!isEmpty/, 'cart.js must show the recently viewed rail when empty');
assert.match(cartJs, /deliveryBox\.hidden\s*=\s*isEmpty/, 'cart.js must hide Delivery Estimate when empty');
assert.match(cartJs, /couponBox\.hidden\s*=\s*isEmpty/, 'cart.js must hide Coupon code when empty');
assert.match(cartJs, /orderSummaryBlock\.hidden\s*=\s*isEmpty/, 'cart.js must hide Order Summary when empty');

for (const token of [
  'id="emptyCartDealsBtn"',
  'id="emptyCartSignInBtn"',
  'id="emptyCartSignUpBtn"',
  'amz-empty-cart-hero',
  'amz-empty-deals-btn',
  'amz-empty-signin-btn',
  'amz-empty-signup-btn',
  'data-i18n="p68_shop_todays_deals"',
  'data-i18n="p68_sign_in_account"',
  'data-i18n="p68_sign_up_now"'
]) {
  assert.ok(cartJs.includes(token), `cart.js empty hero must include ${token}`);
}

assert.ok(cartJs.includes('electromart_recently_viewed_v1'), 'recently viewed rail must read the recently viewed store');
assert.ok(cartJs.includes('recentlyViewedCard'), 'cart.js must render compact recently viewed cards');
assert.ok(cartJs.includes('amz-recent-add-btn'), 'recently viewed cards must include Add to Cart buttons');
assert.ok(cartJs.includes('data-action="rail-add"'), 'rails must wire Add to Cart via rail-add');
assert.ok(cartJs.includes('addRailProductToCart'), 'cart.js must implement rail Add to Cart');
assert.ok(cartJs.includes('EM_CATALOG'), 'cart rails must render from EM_CATALOG');
assert.ok(cartJs.includes('cartRecentBoughtRail'), 'cart.js must populate the recent-history rail');
assert.ok(cartJs.includes('cartRecommendedRail'), 'cart.js must populate the shopping-trends rail');
assert.ok(cartJs.includes('renderCartSupportRails(currentLang, true)'), 'empty state must render the recently viewed rail');
assert.ok(cartJs.includes('renderCartSupportRails(currentLang, false)'), 'populated state must refresh the bottom rails');

// ===========================================================================
// 4. cart.css — distinctive empty hero, compact rail, bottom rails, compact boxes
// ===========================================================================
assert.match(
  cartCss,
  /\.cart-page \[hidden\][\s\S]{0,200}display:\s*none\s*!important;/,
  'cart.css must enforce hidden boxes'
);
assert.match(cartCss, /\.amz-empty-cart-hero\s*\{[^}]*display:\s*flex/s, 'empty hero must be a flex card');
assert.match(cartCss, /\.amz-empty-signin-btn[^{]*\{[^}]*background:\s*#ffd814/s, 'empty-cart Sign in button must be #ffd814');
assert.match(cartCss, /\.amz-empty-signup-btn\s*\{[^}]*background:\s*#ffffff[^}]*border:\s*1px solid #d5d9d9/s, 'Sign up button must be clean and bordered');
assert.match(cartCss, /\.amz-recent-card\s*\{/, 'cart.css must style compact recently viewed cards');
assert.match(cartCss, /\.amz-cart-rails\s*\{/, 'cart.css must style the bottom recommendation rails');
assert.match(cartCss, /\.amz-cart-signin-strip\s*\{/, 'cart.css must style the personalized sign-in strip');
assert.match(cartCss, /\.cart-summary \.delivery-box,\s*\.cart-page \.cart-summary \.coupon-box\s*\{[^}]*padding:\s*8px 10px/s, 'delivery/coupon boxes must stay compact');
assert.match(themeCss, /#checkoutBtn\s*\{[^}]*background:\s*#ffd814/s, 'populated cart must keep the #ffd814 Proceed to Buy CTA');

// ===========================================================================
// 5. 11-language coverage for all new Phase 68 copy
// ===========================================================================
const PHASE68_KEYS = [
  'cart_empty',
  'p68_currency_region',
  'p68_currency_inr',
  'p68_region_india',
  'p68_recommended_browsing_trends',
  'p68_shop_todays_deals',
  'p68_sign_in_account',
  'p68_sign_up_now',
  'p68_empty_cart_desc',
  'p68_recently_viewed_title',
  'p68_recent_history_bought',
  'p68_shopping_trends'
];
const phase68Block = translations.slice(translations.indexOf('PHASE68_LANG_CART_I18N'));
assert.ok(phase68Block.length > 0, 'translations.js must define PHASE68_LANG_CART_I18N');
for (const key of PHASE68_KEYS) {
  const occurrences = phase68Block.split(`${key}:`).length - 1;
  assert.ok(occurrences >= 11, `${key} must be translated in all 11 languages (found ${occurrences})`);
}
for (const lang of ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu']) {
  assert.ok(new RegExp(`\\b${lang}:\\s*\\{`).test(phase68Block), `Phase 68 block must include ${lang}`);
}

// ===========================================================================
// 6. 100% pure ElectroMart brand safety
// ===========================================================================
for (const file of ['language-settings.html', 'cart.html']) {
  assert.doesNotMatch(
    visibleText(read(file)),
    /\b(amazon|flipkart|walmart|snapdeal|meesho|ajio)\b/i,
    `${file} must stay 100% pure ElectroMart in customer-visible text`
  );
}
assert.doesNotMatch(
  phase68Block,
  /\b(amazon|flipkart|walmart|snapdeal|meesho|ajio)\b/i,
  'Phase 68 translations must contain zero third-party marketplace names'
);

// ===========================================================================
// 7. Release docs record Phase 68 and the 102/102 score
// ===========================================================================
const status = read('PROJECT_STATUS.md');
assert.ok(status.includes('Phase 68'), 'PROJECT_STATUS.md must record Phase 68');
assert.ok(
  status.includes('102 / 102') || status.includes('102/102'),
  'PROJECT_STATUS.md must record the 102/102 frontend suite score'
);
assert.ok(status.includes('277 / 277'), 'PROJECT_STATUS.md must record 277/277 combined checks');

console.log('Phase 68 language settings & cart parity: all checks passed.');
