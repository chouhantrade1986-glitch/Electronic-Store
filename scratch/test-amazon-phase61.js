const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

console.log('======================================================================');
console.log('=== Phase 61 — Cart → Checkout → Orders End-to-End UX Parity ===');
console.log('======================================================================');

const LANGUAGES = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const PHASE61_KEYS = [
  'p61_qty_decrease',
  'p61_qty_increase',
  'p61_delivery_speed_title',
  'p61_standard_delivery',
  'p61_standard_eta',
  'p61_express_delivery',
  'p61_express_eta',
  'p61_express_fee_note',
  'p61_instruments_title',
  'p61_instrument_coupon',
  'p61_instrument_gift_card',
  'p61_instrument_wallet',
  'p61_instrument_none',
  'p61_view_invoice',
  'p61_order_progress',
  'p61_free_delivery',
  'p61_express_fee_label'
];

// ---------------------------------------------------------------------------
// 1. Cart page: #ffd814 Proceed to Buy rail, gift checkbox, FREE Delivery,
//    and clean quantity steppers wired through cart.js.
// ---------------------------------------------------------------------------
const cartHtml = read('cart.html');
assert.ok(cartHtml.includes('id="checkoutBtn"'), 'cart.html must keep the Proceed to Buy CTA');
assert.match(cartHtml, /id="checkoutBtn"[^>]*class="[^"]*amz-btn-primary/, 'Proceed to Buy must use the shared primary CTA class');
assert.ok(cartHtml.includes('id="giftOrderCheck"'), 'cart.html must keep the gift order checkbox');
assert.ok(cartHtml.includes('id="summaryFdQualifier"'), 'cart.html must keep the FREE Delivery eligibility indicator');
assert.ok(cartHtml.includes('data-i18n="free_delivery_qualified"'), 'cart FREE Delivery indicator must be translated');
assert.ok(cartHtml.includes('id="summaryItems"'), 'cart summary must keep the item count line');
assert.ok(cartHtml.includes('id="totalValue"'), 'cart summary must keep the subtotal total line');
assert.ok(cartHtml.includes('id="orderTotalValue"'), 'cart summary must keep the order total line');

const cartJs = read('cart.js');
assert.ok(cartJs.includes('data-action="qty-step"'), 'cart.js must render quantity stepper buttons');
assert.ok(cartJs.includes('data-step="-1"'), 'quantity stepper must render a decrease control');
assert.ok(cartJs.includes('data-step="1"'), 'quantity stepper must render an increase control');
assert.ok(cartJs.includes('p61_qty_decrease'), 'quantity stepper must translate the decrease label');
assert.ok(cartJs.includes('p61_qty_increase'), 'quantity stepper must translate the increase label');
assert.match(cartJs, /action === "qty-step"/, 'cart.js click delegation must handle qty-step');
assert.match(cartJs, /Math\.max\(1,\s*Math\.min\(10,/, 'quantity stepper must clamp between 1 and 10');
assert.ok(cartJs.includes('class="amz-qty-stepper"'), 'cart.js must wrap the quantity select in an amz-qty-stepper');

const cartCss = read('cart.css');
assert.match(cartCss, /\.amz-qty-stepper\s*\{/, 'cart.css must style the quantity stepper wrapper');
assert.match(cartCss, /\.amz-qty-step-btn\s*\{/, 'cart.css must style the quantity stepper buttons');
assert.match(cartCss, /#ffd814/i, 'cart.css must keep the #ffd814 CTA token');

const themeCss = read('amazon-theme.css');
assert.match(themeCss, /#checkoutBtn\s*\{[^}]*background:\s*#ffd814/s, 'Proceed to Buy must stay #ffd814');

// ---------------------------------------------------------------------------
// 2. Checkout page: delivery speed cards, instrument chips, sticky INR rail.
// ---------------------------------------------------------------------------
const checkoutHtml = read('checkout.html');
assert.ok(checkoutHtml.includes('id="deliverySpeedStandard"'), 'checkout.html must render the Standard Delivery card');
assert.ok(checkoutHtml.includes('id="deliverySpeedExpress"'), 'checkout.html must render the Express Delivery card');
assert.ok(checkoutHtml.includes('name="deliverySpeed"'), 'delivery speed cards must share a radio group');
assert.ok(checkoutHtml.includes('class="amz-delivery-speed-card'), 'delivery speed cards must use the shared card class');
assert.ok(checkoutHtml.includes('data-i18n="p61_standard_delivery"'), 'Standard Delivery must be translated');
assert.ok(checkoutHtml.includes('data-i18n="p61_express_delivery"'), 'Express Delivery must be translated');
assert.ok(checkoutHtml.includes('id="deliverySpeedHelp"'), 'checkout must explain the express fee');
assert.ok(checkoutHtml.includes('id="checkoutInstrumentChips"'), 'checkout must render the instrument chip row');
assert.ok(checkoutHtml.includes('id="instrumentChipCoupon"'), 'instrument chips must include the coupon chip');
assert.ok(checkoutHtml.includes('id="instrumentChipGiftCard"'), 'instrument chips must include the gift card chip');
assert.ok(checkoutHtml.includes('id="instrumentChipWallet"'), 'instrument chips must include the wallet chip');
assert.ok(checkoutHtml.includes('id="instrumentChipEmpty"'), 'instrument chips must include the empty state');
assert.match(checkoutHtml, /id="placeOrderBtn"[^>]*class="[^"]*amz-btn-primary/, 'Place your order must keep the primary CTA class');
for (const id of ['summaryItems', 'subtotalValue', 'shippingValue', 'discountValue', 'totalValue']) {
  assert.ok(checkoutHtml.includes(`id="${id}"`), `checkout summary must keep INR line #${id}`);
}

const checkoutCss = read('checkout.css');
assert.match(checkoutCss, /\.amz-delivery-speed-card\s*\{/, 'checkout.css must style delivery speed cards');
assert.match(checkoutCss, /\.amz-instrument-chips\s*\{/, 'checkout.css must style the instrument chip row');
assert.match(checkoutCss, /\.amz-instrument-chip\s*\{/, 'checkout.css must style individual instrument chips');
assert.match(checkoutCss, /\.order-summary\s*\{[^}]*position:\s*sticky/s, 'checkout order summary must stay sticky');

const checkoutJs = read('checkout.js');
assert.ok(checkoutJs.includes('DELIVERY_SPEED_STORAGE_KEY'), 'checkout.js must persist the delivery speed choice');
assert.match(checkoutJs, /function getDeliverySpeed\(/, 'checkout.js must expose getDeliverySpeed');
assert.match(checkoutJs, /expressFee/, 'checkout pricing must add the express delivery fee');
assert.ok(checkoutJs.includes('renderInstrumentChips'), 'checkout.js must render instrument chips');
assert.ok(checkoutJs.includes('instrumentChipCoupon'), 'checkout.js must update the coupon chip');
assert.ok(checkoutJs.includes('instrumentChipGiftCard'), 'checkout.js must update the gift card chip');
assert.ok(checkoutJs.includes('instrumentChipWallet'), 'checkout.js must update the wallet chip');

// ---------------------------------------------------------------------------
// 3. Orders + invoice parity: header bars, tracking steps, buy again, invoice.
// ---------------------------------------------------------------------------
const ordersJs = read('orders.js');
for (const token of [
  'data-i18n="order_placed_label"',
  'data-i18n="total_label"',
  'data-i18n="ship_to_label"',
  'data-i18n="order_num_label"'
]) {
  assert.ok(ordersJs.includes(token), `orders.js order header must keep ${token}`);
}
assert.ok(ordersJs.includes('amz-buy-again-inline-btn'), 'orders.js must keep the Buy it again pill');
assert.ok(ordersJs.includes('amz-tracking-stepper'), 'orders.js must keep the Track Package progress stepper');
assert.ok(ordersJs.includes('p61_view_invoice'), 'orders.js must translate the View Invoice link');
assert.ok(ordersJs.includes('track_milestone_ordered'), 'orders.js track steps must stay translated');

assert.ok(read('orders.html').includes('amazon-theme.css'), 'orders.html must load the shared theme');
const invoiceHtml = read('invoice.html');
assert.ok(invoiceHtml.includes('id="invoiceCard"'), 'invoice.html must keep the printable invoice card');
assert.ok(invoiceHtml.includes('id="printBtn"'), 'invoice.html must keep the print/download action');

// ---------------------------------------------------------------------------
// 4. 11-language completeness + brand safety of the new copy.
// ---------------------------------------------------------------------------
const transWindow = { location: { pathname: '/checkout.html' } };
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
assert.equal(translations.en.p61_standard_delivery, 'Standard Delivery');
assert.equal(translations.en.p61_express_delivery, 'Express Delivery');
assert.equal(translations.en.p61_view_invoice, 'View Invoice');
assert.equal(translations.hi.p61_instrument_coupon, 'कूपन');
assert.equal(translations.hi.p61_view_invoice, 'इनवॉइस देखें');

const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart|snapdeal|meesho)\b/i;
for (const lang of LANGUAGES) {
  assert.ok(translations[lang], `language ${lang} must exist`);
  for (const key of PHASE61_KEYS) {
    const value = translations[lang][key];
    assert.ok(typeof value === 'string' && value.trim().length > 0, `key "${key}" must exist in "${lang}"`);
    assert.ok(!FORBIDDEN_BRAND.test(value), `key "${key}" in "${lang}" must not reference a third-party marketplace`);
  }
}

// Visible text nodes in the three touched pages must stay 100% ElectroMart.
for (const page of ['cart.html', 'checkout.html', 'orders.html']) {
  const stripped = read(page)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  const textNodes = stripped.match(/>([^<]+)</g) || [];
  for (const node of textNodes) {
    const text = node.slice(1, -1).trim();
    assert.ok(!FORBIDDEN_BRAND.test(text), `${page} visible text must not reference a third-party marketplace: "${text}"`);
  }
}

console.log('  ✓ PASS: cart #ffd814 rail + quantity steppers + checkout speed/instrument chips + orders header/tracking/invoice + 11-language i18n');
console.log('==================================================');
console.log('PHASE 61 CONTRACT PASSED (100%)');
console.log('==================================================');
