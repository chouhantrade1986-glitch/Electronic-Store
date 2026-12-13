const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

console.log('======================================================================');
console.log('=== ElectroMart Unified Amazon-Clone Theme & Department Hub Audit  ===');
console.log('======================================================================');

// 1. Department hub HTML structure, script placement inside </body>, canonical order, footer & Barlow font
const deptPages = ['computers.html', 'laptops.html', 'printers.html'];
const canonicalScripts = [
  'translations.js',
  'products-data.js',
  'universal-i18n-bus.js',
  'header.js',
  'menu-manager.js',
  'auth-state.js',
  'shared-search.js'
];

for (const pg of deptPages) {
  const html = read(pg);
  const bodyClose = html.lastIndexOf('</body>');
  assert.ok(bodyClose > -1, `${pg} must have </body>`);
  const afterBody = html.slice(bodyClose);
  assert.ok(!/<script/i.test(afterBody), `${pg} must have ZERO <script> tags outside </body>`);

  assert.match(html, /fonts\.googleapis\.com\/css2\?family=Barlow/, `${pg} must load Barlow font`);
  assert.match(html, /amazon-theme\.css/, `${pg} must load amazon-theme.css`);
  assert.match(html, /department-hub\.css/, `${pg} must load department-hub.css`);
  assert.match(html, /id=["']headerContainer["']/, `${pg} must mount #headerContainer`);
  assert.match(html, /<footer class=["']site-footer["']/, `${pg} must render shared .site-footer`);

  const scripts = [...html.matchAll(/<script[^>]*src=["']([^"']+)["']/gi)].map((m) => m[1].split('?')[0]);
  const idxs = canonicalScripts.map((name) => scripts.findIndex((s) => s.endsWith(name)));
  idxs.forEach((idx, i) => {
    assert.ok(idx > -1, `${pg} must include ${canonicalScripts[i]}`);
    if (i > 0) {
      assert.ok(idx > idxs[i - 1], `${pg} must load ${canonicalScripts[i]} after ${canonicalScripts[i - 1]}`);
    }
  });
}
console.log('  ✓ 1. computers.html, laptops.html, printers.html HTML5 validity, footer, Barlow & script order passed.');

// 2. Department Hub CSS 2-col layout, sidebar rail, compact brand strip & card tokens
const deptCss = read('department-hub.css');
assert.match(deptCss, /grid-template-columns:\s*240px minmax\(0,\s*1fr\)/, 'department-hub.css must use 240px left sidebar + 1fr main grid on desktop');
assert.match(deptCss, /aside\.dept-sidebar-rail/, 'department-hub.css must style aside.dept-sidebar-rail');
assert.match(deptCss, /\.dept-brand-strip/, 'department-hub.css must style compact .dept-brand-strip');
assert.match(deptCss, /@media\s*\(max-width:\s*899px\)/, 'department-hub.css must collapse cleanly below 900px');
assert.match(deptCss, /\.dept-deal-badge/, 'department-hub.css must style .dept-deal-badge');
assert.match(deptCss, /\.dept-mrp[\s\S]*?text-decoration:\s*line-through/, 'department-hub.css must style strikethrough .dept-mrp');
assert.match(deptCss, /\.dept-free/, 'department-hub.css must style .dept-free');
assert.match(deptCss, /var\(--em-market-cta-primary/, 'department-hub.css must consume --em-market-cta-primary token');
console.log('  ✓ 2. department-hub.css 2-col desktop grid, responsive collapse & Amazon deal card styles passed.');

// 3. Department Hub JS functional behavior (cart object map, accurate deptMatch, real partMatch, PDP links)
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
    createElement: () => ({ style: {}, classList: { toggle: () => {}, add: () => {}, remove: () => {} }, appendChild: () => {}, querySelector: () => null })
  },
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  },
  CustomEvent: function (name, init) { this.type = name; this.detail = init && init.detail; },
  URLSearchParams
};
ctx.window.dispatchEvent = () => {};
vm.createContext(ctx);
vm.runInContext(read('catalog-brands.js'), ctx);
vm.runInContext(read('department-hub.js'), ctx);

const hub = ctx.window.ElectroMartDepartmentHub;
assert.ok(hub, 'department-hub.js must expose window.ElectroMartDepartmentHub');

// ThinkPad battery must go to laptops, NOT printers (substring "ink" regression check)
const thinkpadBattery = { id: 'tp1', name: '00HW046 Laptop Battery for Lenovo ThinkPad X1', category: 'laptop-battery', brand: 'Lenovo', price: 3999, status: 'active' };
const laserPrinter = { id: 'pr1', name: 'HP LaserJet Pro MFP M126a Printer', category: 'all-printer', brand: 'HP', price: 21090, status: 'active' };
const i3Cpu = { id: 'cpu1', name: 'Intel Core i3 (12th Gen) i3-12100 Processor', category: 'all-cartridge', brand: 'intel', price: 17999, status: 'active' };
const phone = { id: 'mob1', name: 'Nimbus Phone X Smartphone 5G', category: 'mobile', brand: 'Nimbus', price: 29990, status: 'active' };
const ssd = { id: 'ssd1', name: 'Adata Ultimate 480 GB Solid State Drive (SU650)', category: 'adata', brand: 'ADATA', price: 2499, status: 'active' };

assert.strictEqual(hub.deptMatch(thinkpadBattery, 'printers'), false, 'ThinkPad battery must NOT match printers');
assert.strictEqual(hub.deptMatch(thinkpadBattery, 'laptops'), true, 'ThinkPad battery must match laptops');
assert.strictEqual(hub.deptMatch(laserPrinter, 'printers'), true, 'HP LaserJet must match printers');
assert.strictEqual(hub.deptMatch(i3Cpu, 'printers'), false, 'Intel Core i3 processor must NOT match printers');
assert.strictEqual(hub.deptMatch(i3Cpu, 'computers'), true, 'Intel Core i3 processor must match computers');
assert.strictEqual(hub.deptMatch(phone, 'computers'), false, 'Smartphone must NOT match computers');
assert.strictEqual(hub.deptMatch(ssd, 'computers'), true, 'SSD must match computers');

assert.strictEqual(hub.partMatch(ssd, 'Internal SSDs & Storage', 'computers'), true, 'partMatch must filter SSDs');
assert.strictEqual(hub.partMatch(i3Cpu, 'Internal SSDs & Storage', 'computers'), false, 'partMatch must exclude CPU from SSDs');

// Phase 58: laptop model families must reach the laptops hub even when the upstream
// category is a generic bucket, and must not leak into computers; peripherals stay out.
const aspire = { id: 'asp1', name: 'Acer Aspire 5 A515-45-R4KX Ryzen 5 5500U 8 GB 512 GB SSD', category: 'accessory', brand: 'Acer', price: 54990, status: 'active' };
const tufLaptop = { id: 'tuf1', name: 'ASUS TUF Gaming F15 FX506HEB Intel Core i5 GTX 1650', category: 'asus-store', brand: 'ASUS', price: 72990, status: 'active' };
const rogMouse = { id: 'm1', name: 'ASUS ROG Strix Impact Gaming Mouse', category: 'accessory', brand: 'ASUS', price: 2499, status: 'active' };
assert.strictEqual(hub.deptMatch(aspire, 'laptops'), true, 'Acer Aspire laptop must match laptops despite a generic "accessory" category');
assert.strictEqual(hub.deptMatch(aspire, 'computers'), false, 'Acer Aspire laptop must not leak into computers');
assert.strictEqual(hub.deptMatch(tufLaptop, 'laptops'), true, 'ASUS TUF gaming laptop must match laptops');
assert.strictEqual(hub.deptMatch(tufLaptop, 'computers'), false, 'ASUS TUF laptop must not leak into computers');
assert.strictEqual(hub.deptMatch(rogMouse, 'laptops'), false, 'ROG gaming mouse must NOT match laptops');

// Cart map contract check: must preserve/write { [id]: qty } map, NOT array
store.electromart_cart_v1 = JSON.stringify({ existingItem: 2 });
hub.addCart(ssd, null);
const updatedCart = JSON.parse(store.electromart_cart_v1);
assert.strictEqual(Array.isArray(updatedCart), false, 'electromart_cart_v1 must remain an object map');
assert.strictEqual(updatedCart.existingItem, 2, 'addCart must preserve existing cart items');
assert.strictEqual(updatedCart.ssd1, 1, 'addCart must add qty 1 for clicked product');

const deptJs = read('department-hub.js');
assert.match(deptJs, /product-detail\.html\?id=/, 'Product cards must link to product-detail.html');
assert.match(deptJs, /product-placeholder\.svg/, 'Product images must have safe placeholder fallback');
assert.match(deptJs, /FREE Delivery by ElectroMart/, 'Product cards must display FREE Delivery by ElectroMart');
assert.match(deptJs, /Limited time deal/, 'Product cards must display Limited time deal badge');
console.log('  ✓ 3. department-hub.js cart map, deptMatch, partMatch & PDP linking contracts passed.');

// 4. Legacy link alignment in active navigation & homepage
for (const activeFile of ['header.html', 'header.js', 'index.html', 'homepage-products.js']) {
  const txt = read(activeFile);
  assert.ok(!/href=["'](?:laptop|printer|desktops)\.html|url:\s*['"](?:laptop|printer|desktops)\.html|link:\s*["'](?:laptop|printer|desktops)\.html/.test(txt),
    `${activeFile} must route department links to computers.html / laptops.html / printers.html instead of legacy singular filenames`);
}
for (const [legacy, target] of [['desktops.html', 'computers.html'], ['laptop.html', 'laptops.html'], ['printer.html', 'printers.html']]) {
  const h = read(legacy);
  assert.ok(h.includes(`rel="canonical" href="https://electromart.in/${target}"`), `${legacy} must declare canonical URL to ${target}`);
}
console.log('  ✓ 4. Active navigation & homepage links unified to computers.html / laptops.html / printers.html.');

// 5. Storefront Page-by-Page Theme Consistency across all 11 core pages
const corePages = [
  'index.html', 'products.html', 'product-detail.html', 'cart.html', 'checkout.html',
  'orders.html', 'account.html', 'coupons.html', 'buy-again.html', 'gift-cards.html', 'corporate-gifting.html'
];
for (const pg of corePages) {
  const html = read(pg);
  assert.match(html, /amazon-theme\.css/, `${pg} must load amazon-theme.css`);
  assert.match(html, /shared-search\.css/, `${pg} must load shared-search.css`);
  assert.match(html, /id=["']headerContainer["']|<header class=["']site-header["']/, `${pg} must use shared storefront header`);
  assert.match(html, /fonts\.googleapis\.com\/css2\?family=Barlow/, `${pg} must load Barlow font matching --em-market-font`);
}

// Verify products.css does not override amazon-theme.css cart badge or lower sticky header z-index
const productsCss = read('products.css');
const siteHdrMatch = productsCss.match(/\.site-header\s*\{([^}]*)\}/);
assert.ok(siteHdrMatch && /z-index:\s*1000/.test(siteHdrMatch[1]), 'products.css .site-header must keep z-index: 1000');
assert.ok(!/background:\s*linear-gradient\(180deg,\s*#bfdbfe/i.test(productsCss), 'products.css must not override .cart-link with legacy BestBuy blue/yellow gradient');

// Verify header.html & header.js have 7 quick links and 4 drawer sections
const headerHtml = read('header.html');
const headerJs = read('header.js');
const qLinksHtml = (headerHtml.match(/<a[^>]*class="category-quick-link[^"]*"/g) || []).length;
const qLinksJs = (headerJs.match(/<a[^>]*class="category-quick-link[^"]*"/g) || []).length;
assert.strictEqual(qLinksHtml, 7, `header.html must have 7 sub-nav quick links, found ${qLinksHtml}`);
assert.strictEqual(qLinksJs, 7, `header.js must have 7 sub-nav quick links, found ${qLinksJs}`);
assert.strictEqual((headerHtml.match(/<section class="dept-section/g) || []).length, 4, 'header.html must have 4 drawer sections');
assert.strictEqual((headerJs.match(/<section class="dept-section/g) || []).length, 4, 'header.js must have 4 drawer sections');
console.log('  ✓ 5. Core storefront 11-page theme consistency, products.css header fix & 7-link/4-section nav verified.');

// 6. Pure ElectroMart customer-facing branding
for (const pg of [...deptPages, ...corePages]) {
  const visible = read(pg)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ');
  assert.ok(!/\bAmazon\b|अमेज़न|अमेजन/i.test(visible), `${pg} visible text must be 100% pure ElectroMart branding`);
}
console.log('  ✓ 6. 100% pure ElectroMart visible branding verified across all 14 audited pages.');

// 7. Mobile header overflow contract (390px-class viewports)
const themeCss = read('amazon-theme.css');
const mobileHeaderMatch = themeCss.match(/@media \(max-width: 600px\) \{([\s\S]*?)\n\}/);
assert.ok(mobileHeaderMatch, 'amazon-theme.css must define a <=600px compact header block');
const mobileHeaderBlock = mobileHeaderMatch[1];
assert.match(mobileHeaderBlock, /\.top-nav[\s\S]*?flex-wrap:\s*wrap/, 'compact header must let the header row wrap instead of overflowing');
assert.match(mobileHeaderBlock, /#locationTrigger[\s\S]*?deliver-to-prefix[\s\S]*?display:\s*none/, 'compact header must collapse the deliver-to copy so the 294px location button shrinks to its pin');
assert.match(mobileHeaderBlock, /\.search-stack[\s\S]*?flex:\s*1 1 100%/, 'compact header must give the search bar its own full-width row');
assert.match(headerHtml, /id="locationTrigger"[^>]*aria-label="Deliver to location"/, 'header.html location trigger needs an accessible label once its text collapses');
assert.match(headerJs, /id="locationTrigger"[^>]*aria-label="Deliver to location"/, 'header.js location trigger needs an accessible label once its text collapses');
assert.match(headerJs, /id="locationTrigger"[\s\S]{0,220}nav-location-icon/, 'header.js location trigger must render the pin icon when the text collapses');
console.log('  ✓ 7. <=600px compact header contract (wrap, icon-only location, full-width search) verified.');

console.log('\n=== ALL UNIFIED STOREFRONT THEME & DEPARTMENT HUB AUDIT CHECKS PASSED ===');
