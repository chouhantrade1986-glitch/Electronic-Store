const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

console.log('======================================================================');
console.log('=== Phase 58 — PDP 3-Column Buy Box Parity & Cart Perf Regression  ===');
console.log('======================================================================');

// 1. PDP three-column shell: media | details | buy box, with a mobile collapse.
const pdpCss = read('product-detail.css');
assert.match(
  pdpCss,
  /\.product-detail\s*\{[^}]*grid-template-columns:\s*minmax\(280px,\s*600px\)\s+minmax\(320px,\s*1fr\)\s+290px/s,
  'PDP must render the canonical 3-column grid (media 600px | details flex | buy box 290px)'
);
assert.match(
  pdpCss,
  /@media\s*\(max-width:\s*1180px\)\s*\{[\s\S]*?\.product-detail\s*\{\s*grid-template-columns:\s*1fr;/s,
  'PDP 3-column grid must collapse to a single column at <=1180px'
);

// 2. Buy box markup + theme parity with the storefront buy box.
const pdpHtml = read('product-detail.html');
for (const token of [
  'class="buy-box amazon-buybox" id="amazonBuyBox"',
  'id="buyBoxPrice"',
  'id="buyBoxMrp"',
  'id="buyBoxSavings"',
  'id="taxInfo"',
  'id="qtySelect"',
  'id="addToCartBtn"',
  'class="buy-now-btn amazon-btn-buynow"'
]) {
  assert.ok(pdpHtml.includes(token), `PDP buy box must expose ${token}`);
}

const mediaIdx = pdpHtml.indexOf('class="product-media"');
const detailIdx = pdpHtml.indexOf('class="product-info"');
const buyBoxIdx = pdpHtml.indexOf('id="amazonBuyBox"');
assert.ok(mediaIdx > -1, 'PDP must render the product media column');
assert.ok(detailIdx > mediaIdx, 'PDP details column must follow the media column');
assert.ok(buyBoxIdx > detailIdx, 'PDP buy box must be the third (right-most) column');

const themeCss = read('amazon-theme.css');
assert.match(themeCss, /\.amazon-buybox\s*\{[^}]*position:\s*sticky\s*!important/s, 'Buy box must stick while scrolling');
assert.match(themeCss, /\.amazon-buybox\s*\{[^}]*max-width:\s*290px/s, 'Buy box column must stay 290px wide for layout parity');

// 3. Cart must never block DOMContentLoaded with a synchronous parse-time render.
const cartJs = read('cart.js');
assert.match(
  cartJs,
  /document\.addEventListener\("DOMContentLoaded",\s*\(\)\s*=>\s*window\.requestAnimationFrame\(renderCart\),\s*\{\s*once:\s*true\s*\}\)/,
  'Cart must defer the initial render to the next frame after DOMContentLoaded'
);
assert.match(cartJs, /window\.requestAnimationFrame\(renderCart\)/, 'Cart must schedule renderCart through requestAnimationFrame');
assert.match(
  cartJs,
  /\}\s*else\s*\{\s*renderCart\(\);\s*\}\s*$/,
  'Cart may only call renderCart() synchronously when requestAnimationFrame is unavailable'
);
assert.match(cartJs, /let pendingTranslationFrame = 0;/, 'Cart must coalesce post-render translation passes');
assert.match(cartJs, /function scheduleTranslationRefresh\(\)/, 'Cart must expose a deferred translation refresh helper');
assert.match(cartJs, /pendingTranslationFrame = setTimeout\(/, 'Cart translation refresh must run in its own macrotask');
assert.ok(
  !/if \(typeof window\.applyFullPageTranslation === "function"\) \{\s*window\.applyFullPageTranslation\(currentLang\);/.test(cartJs),
  'Cart must not run applyFullPageTranslation inline inside renderCart'
);

// 4. The i18n bus must not synchronously re-run page renderers on language change.
const i18nBus = read('universal-i18n-bus.js');
assert.match(i18nBus, /const rerender = \(\) => \{/, 'i18n bus must wrap page re-renderers in a deferred function');
assert.match(i18nBus, /window\.requestAnimationFrame\(rerender\)/, 'i18n bus must schedule re-renderers via requestAnimationFrame');
const rerenderBlock = i18nBus.slice(i18nBus.indexOf('const rerender'));
assert.ok(
  rerenderBlock.indexOf('window.renderCart()') > rerenderBlock.indexOf('const rerender'),
  'renderCart re-render must live inside the deferred rerender block'
);

// 5. Laptop family classifier: model families reach the laptops hub even when the
//    upstream category is a generic bucket, without leaking into computers.
const store = {};
const ctx = {
  window: {
    location: { search: '', hostname: '127.0.0.1', protocol: 'http:' },
    EM_CATALOG: [],
    EMCatalogBrands: null
  },
  document: {
    getElementById: () => null,
    querySelector: () => null,
    createElement: () => ({
      style: {},
      classList: { toggle: () => {}, add: () => {}, remove: () => {} },
      appendChild: () => {},
      querySelector: () => null
    })
  },
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  },
  CustomEvent: function (name, init) { this.type = name; this.detail = init && init.detail; },
  URLSearchParams,
  console
};
ctx.window.dispatchEvent = () => {};
vm.createContext(ctx);
vm.runInContext(read('catalog-brands.js'), ctx);
vm.runInContext(read('department-hub.js'), ctx);
const hub = ctx.window.ElectroMartDepartmentHub;

const aspire = { id: 'aspire', name: 'Acer Aspire 5 A515-45-R4KX Ryzen 5 5500U 8 GB 512 GB SSD', category: 'accessory', brand: 'Acer', price: 54990 };
const tuf = { id: 'tuf', name: 'ASUS TUF Gaming F15 FX506HEB Intel Core i5 GTX 1650', category: 'asus-store', brand: 'ASUS', price: 72990 };
const mouse = { id: 'mouse', name: 'ASUS ROG Strix Impact Gaming Mouse', category: 'accessory', brand: 'ASUS', price: 2499 };
assert.equal(hub.deptMatch(aspire, 'laptops'), true, 'Acer Aspire must match the laptops hub');
assert.equal(hub.deptMatch(aspire, 'computers'), false, 'Acer Aspire must not leak into computers');
assert.equal(hub.deptMatch(tuf, 'laptops'), true, 'ASUS TUF must match the laptops hub');
assert.equal(hub.deptMatch(tuf, 'computers'), false, 'ASUS TUF must not leak into computers');
assert.equal(hub.deptMatch(mouse, 'laptops'), false, 'A gaming mouse must not match the laptops hub');

// 6. Every shipped favicon reference must resolve to a real asset.
const indexHtml = read('index.html');
assert.ok(!/href="\/favicon-32x32\.png"/.test(indexHtml), 'index.html must not reference a missing 32x32 favicon');
assert.ok(!/href="\/favicon-16x16\.png"/.test(indexHtml), 'index.html must not reference a missing 16x16 favicon');
assert.ok(!/href="\/apple-touch-icon\.png"/.test(indexHtml), 'index.html must not reference a missing apple-touch-icon');
assert.match(indexHtml, /<link rel="icon" href="favicon\.ico" type="image\/x-icon"/, 'index.html must use the shipped favicon.ico');
assert.ok(fs.existsSync(path.join(root, 'favicon.ico')), 'favicon.ico must exist on disk');

// 7. Product data fallbacks must cover sparse catalog rows.
const productDetailJs = read('product-detail.js');
assert.match(productDetailJs, /const FALLBACK_IMAGE_URL = "\.\/product-placeholder\.svg";/, 'PDP must fall back to product-placeholder.svg for missing images');
assert.match(productDetailJs, /const fallbackDescription = `/, 'PDP must synthesize a description when the catalog row is empty');
assert.match(read('department-hub.js'), /\|\|\s*"product-placeholder\.svg"/, 'Department hub must fall back to product-placeholder.svg for missing images');
const catalogBrands = read('catalog-brands.js');
for (const fn of ['normalizeBrand', 'departmentFor', 'subCategoryFor']) {
  assert.ok(catalogBrands.includes(fn + ':'), `catalog-brands.js must export ${fn}`);
}

console.log('  ✓ PASS: PDP 3-column buy box parity + cart deferral + hub classifier + favicon + fallbacks');
console.log('==================================================');
console.log('PHASE 58 CONTRACT PASSED (100%)');
console.log('==================================================');
