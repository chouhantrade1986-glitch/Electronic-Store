/* ==========================================================================
   Phase 82 - promo coupons + abandoned-cart recovery (frontend contract)
   --------------------------------------------------------------------------
   Verifies the storefront wiring without a browser:

     1. index.html loads app.js and index-inline.css styles the recovery bar.
     2. app.js mirrors a non-empty cart into electromart_abandoned_cart_v1 with
        count, subtotal and timestamps, and clears the record when empty.
     3. The recovery bar offers the translated title, item count, subtotal,
        one-click Proceed to Checkout and a dismiss control.
     4. cart.html / checkout.html expose an "Apply Promo Code" box whose apply
        button is wired to POST /api/coupons/validate with an offline fallback.
     5. Order completion clears the abandoned-cart record from both cart.js and
        checkout.js.
     6. All 11 Indian languages ship every Phase 82 label.
     7. No third-party marketplace branding leaks into customer-visible copy.
   ========================================================================== */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const projectDir = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(projectDir, file), 'utf8');

console.log('==================================================');
console.log('Phase 82 - Promo Coupons & Cart Retention Contract');
console.log('==================================================');

const indexHtml = read('index.html');
const indexCss = read('index-inline.css');
const appJs = read('app.js');
const cartHtml = read('cart.html');
const cartJs = read('cart.js');
const checkoutHtml = read('checkout.html');
const checkoutJs = read('checkout.js');
const translationsCode = read('translations.js');

/* --------------------------------------------------------------------------
   1. Homepage wiring
   -------------------------------------------------------------------------- */
assert(indexHtml.includes('<script src="app.js'), 'index.html must load app.js');
assert(indexHtml.includes('index-inline.css'), 'index.html must load the shared stylesheet');
assert(indexCss.includes('.em-abandoned-cart-bar'), 'index-inline.css must style the recovery bar');
assert(indexCss.includes('.em-abandoned-cart-cta'), 'index-inline.css must style the checkout CTA');
assert(!/em-abandoned-cart-bar[\s\S]{0,80}<style/i.test(indexHtml), 'the banner must not add inline <style>');
console.log('  [PASS] Homepage loads app.js and the recovery-bar stylesheet.');

/* --------------------------------------------------------------------------
   2. app.js tracking behaviour (executed in a minimal DOM sandbox)
   -------------------------------------------------------------------------- */
function createElementStub(tagName) {
  return {
    tagName,
    id: '',
    className: '',
    textContent: '',
    href: '',
    type: '',
    style: {},
    children: [],
    attributes: {},
    handlers: {},
    parentNode: null,
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    addEventListener(name, handler) {
      this.handlers[name] = handler;
    }
  };
}

function createSandbox(initialStorage) {
  const localStorageData = new Map(Object.entries(initialStorage));
  const sessionStorageData = new Map();
  const storage = {
    getItem: (key) => (localStorageData.has(key) ? localStorageData.get(key) : null),
    setItem: (key, value) => localStorageData.set(key, String(value)),
    removeItem: (key) => localStorageData.delete(key)
  };
  const session = {
    getItem: (key) => (sessionStorageData.has(key) ? sessionStorageData.get(key) : null),
    setItem: (key, value) => sessionStorageData.set(key, String(value)),
    removeItem: (key) => sessionStorageData.delete(key)
  };
  const body = createElementStub('body');
  body.insertBefore = (node) => {
    body.firstChild = node;
    node.parentNode = body;
    return node;
  };
  body.removeChild = (node) => {
    if (body.firstChild === node) body.firstChild = null;
    node.parentNode = null;
    return node;
  };
  body.firstChild = null;
  const document = {
    readyState: 'complete',
    body,
    documentElement: { lang: 'en', dir: 'ltr' },
    createElement: createElementStub,
    getElementById: (id) => (body.firstChild && body.firstChild.id === id ? body.firstChild : null),
    querySelector: () => null,
    addEventListener: () => {}
  };
  const window = {
    addEventListener: () => {},
    EM_TRANSLATIONS: {
      en: { p82_abandoned_title: 'Items waiting in your ElectroMart cart' }
    }
  };
  const sandbox = {
    window,
    document,
    localStorage: storage,
    sessionStorage: session,
    Intl,
    console,
    setTimeout,
    clearTimeout
  };
  sandbox.globalThis = sandbox;
  window.localStorage = storage;
  window.document = document;
  window.EM_CATALOG = [
    { id: 'p82-a', name: 'ElectroMart Pulse 5G Phone', price: 500 },
    { id: 'p82-b', name: 'ElectroMart Buds Lite', price: 150 }
  ];
  window.EM_CATALOG_MAP = new Map(window.EM_CATALOG.map((product) => [product.id, product]));
  vm.runInNewContext(appJs, sandbox, { filename: 'app.js' });
  return { sandbox, localStorageData, sessionStorageData, body };
}

const cartState = { 'p82-a': 2, 'p82-b': 1 };
const catalogState = { 'p82-a': { price: 500 }, 'p82-b': { price: 150 } };
const running = createSandbox({
  electromart_cart_v1: JSON.stringify(cartState),
  electromart_catalog_v1: JSON.stringify(catalogState)
});

assert(running.sandbox.window.EMAbandonedCart, 'app.js must expose window.EMAbandonedCart');
const abandonedRaw = running.localStorageData.get('electromart_abandoned_cart_v1');
assert(abandonedRaw, 'app.js must persist the abandoned cart record');
const abandoned = JSON.parse(abandonedRaw);
assert.strictEqual(abandoned.count, 3, 'abandoned record must sum quantities');
assert.strictEqual(abandoned.subtotal, 1150, 'abandoned record must total catalogue prices');
assert.strictEqual(abandoned.currency, 'INR');
assert.ok(Date.parse(abandoned.createdAt), 'abandoned record must stamp createdAt');
assert.ok(Date.parse(abandoned.updatedAt), 'abandoned record must stamp updatedAt');
assert.strictEqual(abandoned.items.length, 2, 'abandoned record must list cart lines');

const bar = running.body.firstChild;
assert(bar, 'app.js must paint the recovery bar for a non-empty cart');
assert.strictEqual(bar.id, 'emAbandonedCartBar');

function flattenElement(node) {
  if (!node || typeof node !== 'object') return '';
  const own = [
    node.id,
    node.className,
    node.textContent,
    node.href,
    Object.entries(node.attributes || {}).map(([key, value]) => `${key}=${value}`).join(' ')
  ].join(' ');
  const children = Array.isArray(node.children) ? node.children.map(flattenElement).join(' ') : '';
  return `${own} ${children}`;
}

const barMarkup = flattenElement(bar);
assert(barMarkup.includes('p82_abandoned_title'), 'recovery bar must carry the translated title key');
assert(barMarkup.includes('checkout.html'), 'recovery bar must link to checkout.html');
assert(barMarkup.includes('p82_abandoned_cta'), 'recovery bar must carry the translated CTA');
assert(barMarkup.includes('p82_abandoned_dismiss'), 'recovery bar must carry the translated dismiss label');

running.sandbox.window.EMAbandonedCart.refresh();
assert(
  running.localStorageData.get('electromart_abandoned_cart_v1'),
  'refreshing a non-empty cart keeps the record'
);

running.localStorageData.set('electromart_cart_v1', JSON.stringify({}));
running.sandbox.window.EMAbandonedCart.refresh();
assert.strictEqual(
  running.localStorageData.has('electromart_abandoned_cart_v1'),
  false,
  'an empty cart must clear the abandoned record'
);
assert.strictEqual(running.body.firstChild, null, 'an empty cart must remove the recovery bar');

const dismissed = createSandbox({
  electromart_cart_v1: JSON.stringify(cartState),
  electromart_catalog_v1: JSON.stringify(catalogState)
});
dismissed.sessionStorageData.set('electromart_abandoned_cart_dismissed_v1', 'true');
dismissed.sandbox.window.EMAbandonedCart.refresh();
assert.strictEqual(dismissed.body.firstChild, null, 'a dismissed bar must stay hidden for the session');
console.log('  [PASS] app.js tracks, totals, paints and clears the abandoned cart.');

/* --------------------------------------------------------------------------
   3. Promo box markup on cart and checkout
   -------------------------------------------------------------------------- */
[['cart.html', cartHtml], ['checkout.html', checkoutHtml]].forEach(([file, html]) => {
  assert(html.includes('id="couponInput"'), `${file} must keep the coupon input`);
  assert(html.includes('id="applyCouponBtn"'), `${file} must keep the apply button`);
  assert(html.includes('data-i18n="p82_apply_promo_title"'), `${file} must render the Apply Promo Code heading`);
  assert(html.includes('Apply Promo Code'), `${file} must show the English heading`);
  assert(html.includes('data-i18n="p82_promo_label"'), `${file} must translate the promo label`);
  assert(html.includes('data-i18n-placeholder="p82_promo_placeholder"'), `${file} must translate the placeholder`);
});
console.log('  [PASS] cart.html and checkout.html ship the Apply Promo Code box.');

/* --------------------------------------------------------------------------
   4. Server-validated apply handlers + retention cleanup
   -------------------------------------------------------------------------- */
assert(cartJs.includes('/coupons/validate'), 'cart.js must call the coupon validate endpoint');
assert(cartJs.includes('requestServerCouponValidation'), 'cart.js must use the server validation helper');
assert(cartJs.includes('serverDiscount'), 'cart.js must cache the server discount');
assert(cartJs.includes('Checking promo code'), 'cart.js must show a checking state');
assert(cartJs.includes('evaluateCoupon(code, subtotal, shipping)'), 'cart.js must keep the offline fallback');
assert(cartJs.includes('"electromart_abandoned_cart_v1"'), 'cart.js must clear the abandoned record when emptied');
assert(cartJs.includes('ELECTRO500') && cartJs.includes('AUDIO15'), 'cart.js must mirror all launch coupons');

assert(checkoutJs.includes('/coupons/validate'), 'checkout.js must call the coupon validate endpoint');
assert(checkoutJs.includes('requestServerCouponValidation'), 'checkout.js must use the server validation helper');
assert(checkoutJs.includes('serverDiscount'), 'checkout.js must cache the server discount');
assert(checkoutJs.includes('evaluateCoupon(code, breakdown.subtotal, breakdown.shipping)'), 'checkout.js must keep the offline fallback');
assert(checkoutJs.includes('"electromart_abandoned_cart_v1"'), 'checkout.js must clear the abandoned record on order completion');
console.log('  [PASS] Apply handlers validate on the server and clear retention state on completion.');

/* --------------------------------------------------------------------------
   5. i18n: 11 Indian languages
   -------------------------------------------------------------------------- */
const marker = 'var PHASE82_COUPON_RETENTION_I18N = ';
const startIndex = translationsCode.indexOf(marker);
assert(startIndex !== -1, 'translations.js must declare PHASE82_COUPON_RETENTION_I18N');
const objectStart = translationsCode.indexOf('{', startIndex);
let depth = 0;
let objectEnd = -1;
for (let index = objectStart; index < translationsCode.length; index += 1) {
  const char = translationsCode[index];
  if (char === '{') depth += 1;
  if (char === '}') {
    depth -= 1;
    if (depth === 0) {
      objectEnd = index;
      break;
    }
  }
}
assert(objectEnd > objectStart, 'PHASE82_COUPON_RETENTION_I18N must be a complete object literal');
const dictionary = new Function(`return (${translationsCode.slice(objectStart, objectEnd + 1)});`)();

const languages = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const requiredKeys = [
  'p82_apply_promo_title',
  'p82_promo_label',
  'p82_promo_placeholder',
  'p82_apply',
  'p82_remove_coupon',
  'p82_checking',
  'p82_abandoned_title',
  'p82_abandoned_body',
  'p82_abandoned_cta',
  'p82_abandoned_dismiss'
];
languages.forEach((lang) => {
  assert(dictionary[lang], `Phase 82 dictionary must include "${lang}"`);
  requiredKeys.forEach((key) => {
    assert(
      typeof dictionary[lang][key] === 'string' && dictionary[lang][key].trim().length > 0,
      `Phase 82 "${lang}" dictionary must define ${key}`
    );
  });
  assert(
    dictionary[lang].p82_abandoned_body.includes('{count}') &&
      dictionary[lang].p82_abandoned_body.includes('{subtotal}'),
    `Phase 82 "${lang}" recovery copy must keep the count and subtotal placeholders`
  );
});
console.log(`  [PASS] All ${languages.length} Indian languages ship every Phase 82 label.`);

/* --------------------------------------------------------------------------
   6. Brand safety on the new customer-visible strings
   -------------------------------------------------------------------------- */
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho)\b/i;
const newStrings = [];
languages.forEach((lang) => {
  Object.keys(dictionary[lang] || {}).forEach((key) => {
    newStrings.push(`${lang}:${key}:${dictionary[lang][key]}`);
  });
});
const violations = newStrings.filter((entry) => FORBIDDEN_BRAND.test(entry));
assert.strictEqual(violations.length, 0, `Phase 82 strings must stay ElectroMart branded: ${violations.join(', ')}`);

const visibleHtml = [cartHtml, checkoutHtml]
  .join('\n')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<script[\s\S]*?<\/script>/gi, '')
  .match(/>([^<]+)</g) || [];
const brandViolations = visibleHtml
  .map((entry) => entry.slice(1, -1).trim())
  .filter((text) => text && FORBIDDEN_BRAND.test(text));
assert.strictEqual(brandViolations.length, 0, `Phase 82 markup must stay ElectroMart branded: ${brandViolations.join(', ')}`);
console.log('  [PASS] Phase 82 customer-visible copy is 100% ElectroMart branded.');

console.log('\n✅ Phase 82 promo coupons & cart retention contract passed.\n');
