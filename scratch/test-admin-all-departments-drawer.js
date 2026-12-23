'use strict';

/*
 * Shared Admin Shell contract: "All Departments" slide-out drawer, grouped
 * 11-department navigation, active-page highlighting, compact non-scrolling
 * quick-tabs and 11-language labels across every Seller Central admin page.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const ADMIN_PAGES = [
  'admin-after-sales.html',
  'admin-analytics.html',
  'admin-audit.html',
  'admin-catalog.html',
  'admin-dashboard.html',
  'admin-dispatch.html',
  'admin-listing.html',
  'admin-logistics.html',
  'admin-orders.html',
  'admin-settings.html',
  'admin-users.html'
];
const DRAWER_KEYS = [
  'admin_all_departments',
  'admin_close_menu',
  'admin_nav_menu_label',
  'admin_dept_group_operations',
  'admin_dept_group_catalog',
  'admin_dept_group_insights',
  'admin_dept_group_governance'
];
const DEPARTMENTS = [
  'admin-dashboard.html',
  'admin-orders.html',
  'admin-dispatch.html',
  'admin-logistics.html',
  'admin-listing.html',
  'admin-catalog.html',
  'admin-analytics.html',
  'admin-after-sales.html',
  'admin-users.html',
  'admin-audit.html',
  'admin-settings.html'
];

console.log('======================================================================');
console.log('=== Shared Admin Shell — All Departments Drawer & Compact Nav QA ====');
console.log('======================================================================');

// 1. Every admin page loads the shared shell stylesheet and updated script.
for (const page of ADMIN_PAGES) {
  const html = read(page);
  assert.ok(html.includes('admin-shared.css?v=20261223b'), `${page} must load admin-shared.css`);
  assert.ok(html.includes('admin-shared.js?v=20261223b'), `${page} must load updated admin-shared.js`);
  assert.ok(html.indexOf('translations.js') < html.indexOf('admin-shared.js'), `${page} must load translations before admin-shared.js`);
  assert.ok(html.includes('sellerHeaderContainer'), `${page} must keep the shared header mount`);
}
console.log('  [PASS] All 11 Seller Central pages load the shared drawer stylesheet and script.');

// 2. Shared JS registers all 11 departments, 4 groups and drawer controls.
const shared = read('admin-shared.js');
for (const file of DEPARTMENTS) {
  assert.ok(shared.includes(file), `admin-shared.js must register ${file}`);
}
for (const marker of [
  'adminDeptDrawerTrigger',
  'adminDeptDrawerBackdrop',
  'adminDeptDrawer',
  'adminDeptDrawerClose',
  'adminDeptDrawerTitle',
  'admin-dept-link',
  'admin-dept-drawer-open',
  "e.key !== 'Escape'",
  "setAttribute('aria-expanded'",
  "localStorage.setItem('electromart_lang_v1', lang)",
  "localStorage.setItem('electromart_lang', lang)"
]) {
  assert.ok(shared.includes(marker), `admin-shared.js must include ${marker}`);
}
for (const group of ['operations', 'catalog', 'insights', 'governance']) {
  assert.ok(shared.includes(`id: '${group}'`), `admin-shared.js must register the ${group} drawer group`);
}
console.log('  [PASS] admin-shared.js renders the grouped drawer, trigger, active highlight and close controls.');

// 3. Shared CSS renders a clean wrapping breadcrumb + quick-action bar with no
//    ellipsis, no hidden labels and no horizontal scrolling, plus the drawer/RTL.
const css = read('admin-shared.css');
assert.match(css, /\.amz-seller-dept-nav\s*\{[\s\S]*?overflow:\s*visible;/, 'department bar must never clip or scroll horizontally');
assert.doesNotMatch(css, /\.amz-seller-dept-nav\s*\{[\s\S]*?overflow-x:\s*auto;/, 'department bar must not rely on horizontal scrolling');
assert.match(css, /\.dept-nav-bar\s*\{[\s\S]*?flex-wrap:\s*wrap;/, 'department bar must wrap cleanly on narrow screens');
assert.match(css, /\.dept-nav-breadcrumb\s*\{[\s\S]*?display:\s*flex;/, 'bar must render a Seller Central breadcrumb');
assert.match(css, /\.dept-nav-actions\s*\{[\s\S]*?flex-wrap:\s*wrap;/, 'quick actions must wrap instead of scrolling');
assert.match(css, /\.dept-quick-action\s*\{[\s\S]*?white-space:\s*normal;/, 'quick actions must keep full text without clipping');
assert.doesNotMatch(css, /\.dept-nav-(quick|item)\b/, 'legacy truncated quick-tab classes must be removed');
assert.doesNotMatch(css, /\.dept-nav-item\s+\.dept-label\s*\{[\s\S]*?text-overflow:\s*ellipsis;/, 'department labels must never use ellipsis');
assert.doesNotMatch(css, /text-overflow:\s*ellipsis;/, 'admin shell must not truncate labels with ellipsis');
assert.match(css, /\.admin-dept-drawer\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?z-index:\s*2401;/, 'drawer must be a fixed overlay above the topbar');
assert.match(css, /html\[dir="rtl"\]\s+\.admin-dept-drawer/, 'drawer must support Urdu RTL');
assert.match(css, /html\[dir="rtl"\]\s+\.dept-nav-actions/, 'quick actions must support Urdu RTL');
assert.doesNotMatch(css, /@media \(max-width: 820px\)[\s\S]*?\.dept-nav-item\.dept-nav-secondary\s*\{[\s\S]*?display:\s*none;/, 'mobile must not hide department labels');
assert.doesNotMatch(css, /@media \(max-width: 600px\)[\s\S]*?\.dept-nav-quick \.dept-label\s*\{[\s\S]*?display:\s*none;/, 'small screens must keep full quick-action text');
console.log('  [PASS] admin-shared.css enforces a wrapping breadcrumb/quick-action bar, slide-out drawer and RTL rules.');

// 4. All 11 languages carry the drawer/group labels and equal dictionary key counts.
const container = { innerHTML: '' };
const win = { location: { pathname: '/admin-orders.html' } };
const doc = {
  readyState: 'complete',
  documentElement: { lang: 'en', setAttribute() {} },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  getElementById(id) { return id === 'sellerHeaderContainer' ? container : null; },
  addEventListener() {},
  body: { classList: { toggle() {}, remove() {} } }
};
const storage = { electromart_lang: 'en', electromart_lang_v1: 'en' };
const context = {
  window: win,
  document: doc,
  localStorage: {
    getItem(key) { return Object.prototype.hasOwnProperty.call(storage, key) ? storage[key] : null; },
    setItem(key, value) { storage[key] = String(value); },
    removeItem(key) { delete storage[key]; }
  },
  console,
  setTimeout
};
vm.createContext(context);
vm.runInContext(read('translations.js'), context);
vm.runInContext(shared, context);
const dictionaries = win.EM_TRANSLATIONS;
assert.ok(dictionaries && dictionaries.en, 'translations.js must expose EM_TRANSLATIONS');
const enKeyCount = Object.keys(dictionaries.en).length;
for (const lang of LANGS) {
  assert.ok(dictionaries[lang], `missing ${lang} dictionary`);
  assert.equal(Object.keys(dictionaries[lang]).length, enKeyCount, `${lang} dictionary key count must match English`);
  for (const key of DRAWER_KEYS) {
    const value = dictionaries[lang][key];
    assert.equal(typeof value, 'string', `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
  }
}
console.log(`  [PASS] All 11 languages carry ${DRAWER_KEYS.length} drawer labels with ${enKeyCount} equal keys each.`);

// 5. Runtime renderTopbar output has a clean breadcrumb + 4 full-text quick
//    actions, 11 drawer links, 4 groups and active state.
win.EM_ADMIN.renderTopbar('orders');
const markup = container.innerHTML;
assert.equal((markup.match(/class="dept-nav-item/g) || []).length, 0, 'legacy 11-link truncated quick-tabs must be removed');
assert.equal((markup.match(/class="dept-quick-action/g) || []).length, 4, 'bar must render 4 curated quick actions');
assert.equal((markup.match(/class="admin-dept-link/g) || []).length, 11, 'drawer must list all 11 departments');
assert.equal((markup.match(/class="admin-dept-group"/g) || []).length, 4, 'drawer must render 4 department groups');
assert.match(markup, /class="admin-dept-link active"[^>]*data-dept="orders"/, 'drawer must highlight the active department');
assert.match(markup, /class="dept-quick-action active"[^>]*data-quick-action="orders"/, 'active quick action must be highlighted');
assert.match(markup, /class="dept-nav-breadcrumb"[\s\S]*?Seller Central[\s\S]*?›[\s\S]*?Orders &amp; Fulfillment/, 'breadcrumb must show Seller Central and the active department');
assert.ok(markup.includes('data-quick-action="orders"') && markup.includes('>Orders<'), 'Orders quick action must render full text');
assert.ok(markup.includes('data-quick-action="catalog-studio"') && markup.includes('Catalog Studio'), 'Catalog Studio quick action must render full text');
assert.ok(markup.includes('data-quick-action="add-product"') && markup.includes('admin-listing.html?action=add') && markup.includes('Add Product'), 'Add Product quick action must deep-link to the add modal');
assert.ok(markup.includes('data-quick-action="storefront"') && markup.includes('Storefront'), 'Storefront quick action must render full text');
assert.ok(markup.includes('id="adminDeptDrawerTrigger"'), 'drawer trigger must be rendered');
assert.ok(markup.includes('☰'), 'trigger must show the menu icon');
assert.ok(!markup.includes('dept-nav-scroll'), 'legacy scrolling quick-tab wrapper must be removed');
assert.ok(!markup.includes('dept-nav-quick'), 'legacy quick-tab wrapper must be removed');
assert.ok(!markup.includes('text-overflow'), 'topbar markup must not rely on text-overflow truncation');
console.log('  [PASS] renderTopbar output exposes the grouped drawer, breadcrumb, active highlight and 4 full-text quick actions.');

console.log('\nALL SHARED ADMIN SHELL DRAWER CHECKS PASSED');
