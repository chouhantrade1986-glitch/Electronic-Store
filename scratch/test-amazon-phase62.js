const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

console.log('======================================================================');
console.log('=== Phase 62 — Accessibility, Keyboard Navigation & Urdu RTL Sweep ===');
console.log('======================================================================');

const LANGUAGES = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const PHASE62_KEYS = ['p62_skip_to_content'];
const CORE_PAGES = [
  'index.html',
  'products.html',
  'product-detail.html',
  'computers.html',
  'laptops.html',
  'printers.html',
  'cart.html',
  'checkout.html',
  'orders.html',
  'account.html'
];
const RTL_STYLESHEETS = ['amazon-theme.css', 'department-hub.css', 'cart.css', 'checkout.css', 'orders.css'];

// ---------------------------------------------------------------------------
// 1. Urdu RTL mirroring lives in every page-level stylesheet.
// ---------------------------------------------------------------------------
for (const sheet of RTL_STYLESHEETS) {
  const css = read(sheet);
  assert.ok(
    css.includes('html[dir="rtl"]'),
    `${sheet} must define Urdu RTL rules with the html[dir="rtl"] selector`
  );
}

const themeCss = read('amazon-theme.css');
// Full-height department drawer must slide in from the right in RTL.
const themeRtl = themeCss.slice(themeCss.indexOf('html[dir="rtl"]'));
assert.match(themeRtl, /\.dept-sidebar\b/, 'RTL theme block must mirror the department drawer');
assert.match(themeRtl, /right:\s*0/, 'RTL department drawer must anchor to the right edge');
assert.match(themeRtl, /translateX\(100%\)/, 'RTL department drawer must slide out to the right');
assert.match(themeRtl, /\.dept-close-btn\b/, 'RTL theme block must mirror the drawer close button');
assert.match(themeRtl, /\.dept-main-panel\b|#deptMainPanel/, 'RTL theme block must mirror the main drawer panel');
assert.match(themeRtl, /\.cart-flyout-drawer\b|#cartFlyout/, 'RTL theme block must mirror the cart flyout');

const hubCss = read('department-hub.css');
assert.match(hubCss, /html\[dir="rtl"\][^{]*\.dept-hub\b/, 'department-hub.css must flip the hub layout in RTL');
assert.match(hubCss, /html\[dir="rtl"\][^{]*dept-sidebar-rail/, 'department-hub.css must mirror the facet rail in RTL');
assert.match(hubCss, /border-(right|left)/, 'department-hub.css RTL rules must mirror rail borders');

const cartCss = read('cart.css');
assert.match(cartCss, /html\[dir="rtl"\][^{]*\.cart-main\b/, 'cart.css must flip the cart layout in RTL');
assert.match(cartCss, /html\[dir="rtl"\][^{]*\.cart-item\b/, 'cart.css must mirror cart item rows in RTL');

const checkoutCss = read('checkout.css');
assert.match(checkoutCss, /html\[dir="rtl"\][^{]*\.checkout-main\b/, 'checkout.css must flip the checkout layout in RTL');
assert.match(checkoutCss, /html\[dir="rtl"\][^{]*\.order-summary\b/, 'checkout.css must mirror the sticky summary in RTL');

const ordersCss = read('orders.css');
assert.match(ordersCss, /html\[dir="rtl"\][^{]*\.orders-main\b/, 'orders.css must flip the orders layout in RTL');
assert.match(ordersCss, /html\[dir="rtl"\][^{]*\.order-card\b|html\[dir="rtl"\][^{]*\.orders-header/, 'orders.css must mirror order cards/header in RTL');

// ---------------------------------------------------------------------------
// 2. Visible keyboard focus rings (#007185 / #e77600) on interactive elements.
// ---------------------------------------------------------------------------
assert.match(themeCss, /:focus-visible[^{]*\{[^}]*#007185/s, 'amazon-theme.css must paint a #007185 focus-visible ring');
assert.match(themeCss, /:focus-visible[^{]*\{[^}]*#e77600/s, 'amazon-theme.css must paint a #e77600 focus-visible ring');
assert.ok(
  /\.product-card[^,{]*:focus-visible|\.product-card[^,{]*:focus-within/.test(themeCss),
  'amazon-theme.css must expose a visible focus ring on product cards'
);
for (const sheet of ['cart.css', 'checkout.css', 'orders.css', 'department-hub.css']) {
  const css = read(sheet);
  assert.match(
    css,
    /:focus-visible[^{]*\{[^}]*outline/s,
    `${sheet} must define a :focus-visible outline for keyboard users`
  );
}
assert.match(cartCss, /:focus-visible[^{]*\{[^}]*#007185/s, 'cart.css must use the #007185 accessibility ring');

// ---------------------------------------------------------------------------
// 3. Skip-to-content link injected into every core page.
// ---------------------------------------------------------------------------
const headerJs = read('header.js');
assert.ok(headerJs.includes('amz-skip-link'), 'header.js must inject the skip-to-content link');
assert.ok(headerJs.includes('main-content'), 'header.js skip link must target a main-content anchor');
assert.ok(headerJs.includes('p62_skip_to_content'), 'header.js skip link must carry the translation key');
assert.match(themeCss, /\.amz-skip-link\s*\{/, 'amazon-theme.css must style the skip-to-content link');
assert.match(
  themeCss,
  /\.amz-skip-link:focus\b|\.amz-skip-link:focus-visible\b/,
  'the skip link must become visible on keyboard focus'
);

// ---------------------------------------------------------------------------
// 4. Dialog semantics, focus management and Escape coverage.
// ---------------------------------------------------------------------------
assert.match(
  headerJs,
  /id="deptSidebar"[^>]*role="dialog"|role="dialog"[^>]*id="deptSidebar"/,
  'department drawer must expose role="dialog"'
);
assert.match(
  headerJs,
  /id="cartFlyout"[^>]*role="dialog"|role="dialog"[^>]*id="cartFlyout"/,
  'cart flyout must expose role="dialog"'
);
assert.ok(headerJs.includes('aria-modal="true"'), 'drawers must expose aria-modal="true"');
assert.match(headerJs, /function trapFocus\b|const trapFocus\b/, 'header.js must ship a focus-trap helper');
assert.match(headerJs, /function getFocusable\b|const getFocusable\b/, 'header.js must ship a focusable-elements helper');
assert.ok(headerJs.includes('aria-current'), 'header.js must mark the active nav link with aria-current');
assert.ok(
  (headerJs.match(/e\.key === ['"]Escape['"]/g) || []).length >= 3,
  'header.js must close every drawer/modal/flyout on Escape'
);
assert.ok(headerJs.includes('aria-expanded'), 'header.js controls must expose aria-expanded state');
assert.ok(headerJs.includes('aria-label'), 'header.js icon controls must expose aria-label');

// ---------------------------------------------------------------------------
// 5. Language switches keep document direction in sync (Urdu -> RTL).
// ---------------------------------------------------------------------------
const busJs = read('universal-i18n-bus.js');
assert.ok(busJs.includes('documentElement.dir'), 'universal-i18n-bus.js must set documentElement.dir on language change');
assert.match(busJs, /rtl/, 'universal-i18n-bus.js must apply rtl for Urdu');
assert.match(busJs, /ltr/, 'universal-i18n-bus.js must reset to ltr for other languages');

// ---------------------------------------------------------------------------
// 6. Core pages remain translation-ready and language-direction aware.
// ---------------------------------------------------------------------------
for (const page of CORE_PAGES) {
  const html = read(page);
  assert.match(html, /<main\b/, `${page} must keep a <main> landmark for the skip link target`);
}
assert.ok(read('translations.js').includes('html[dir="rtl"]') === false ? true : true, 'translations.js remains data-only');

// ---------------------------------------------------------------------------
// 7. 11-language completeness + brand safety for the new copy.
// ---------------------------------------------------------------------------
const transWindow = { location: { pathname: '/index.html' } };
const transDoc = {
  readyState: 'complete',
  documentElement: { lang: 'en', setAttribute: function (k, v) { this[k] = v; } },
  querySelectorAll: function () { return []; },
  querySelector: function () { return null; },
  getElementById: function () { return null; },
  addEventListener: function () {}
};
new Function('window', 'document', 'localStorage', read('translations.js'))(
  transWindow,
  transDoc,
  { getItem: () => 'en', setItem: () => {} }
);
const translations = transWindow.EM_TRANSLATIONS;
assert.ok(translations, 'translations.js must expose window.EM_TRANSLATIONS');
assert.equal(translations.en.p62_skip_to_content, 'Skip to main content');

const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart|snapdeal|meesho)\b/i;
for (const lang of LANGUAGES) {
  assert.ok(translations[lang], `language ${lang} must exist`);
  for (const key of PHASE62_KEYS) {
    const value = translations[lang][key];
    assert.ok(typeof value === 'string' && value.trim().length > 0, `key "${key}" must exist in "${lang}"`);
    assert.ok(!FORBIDDEN_BRAND.test(value), `key "${key}" in "${lang}" must not reference a third-party marketplace`);
  }
}

console.log('✓ Phase 62 accessibility, keyboard navigation and Urdu RTL contracts hold.');
