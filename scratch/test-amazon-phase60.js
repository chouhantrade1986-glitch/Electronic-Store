const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

console.log('======================================================================');
console.log('=== Phase 60 — Department Hub Facets, Sort, Pagination & Card Parity ===');
console.log('======================================================================');

const LANGUAGES = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const PHASE60_KEYS = [
  'dept_filter_category',
  'dept_filter_brand',
  'dept_filter_price',
  'dept_filter_rating',
  'dept_filter_rating_up',
  'dept_filter_clear_all',
  'dept_filter_search_placeholder',
  'dept_filter_shop_other',
  'dept_filter_shop_by_brand',
  'dept_sort_label',
  'dept_sort_featured',
  'dept_sort_price_asc',
  'dept_sort_price_desc',
  'dept_sort_rating',
  'dept_pagination_prev',
  'dept_pagination_next',
  'dept_pagination_label',
  'dept_pagination_page',
  'dept_results_range',
  'dept_results_zero',
  'dept_no_results_title',
  'dept_no_results_hint',
  'dept_deal_badge',
  'dept_in_stock',
  'dept_out_of_stock',
  'dept_free_delivery',
  'dept_add_to_cart',
  'dept_added_to_cart',
  'dept_items_count',
  'dept_price_all',
  'dept_price_under_1k',
  'dept_price_1k_10k',
  'dept_price_10k_40k',
  'dept_price_over_40k',
  'dept_title_computers',
  'dept_title_laptops',
  'dept_title_printers'
];

// ---------------------------------------------------------------------------
// 1. Shared hub source contract.
// ---------------------------------------------------------------------------
const hubJs = read('department-hub.js');
assert.match(hubJs, /var PAGE_SIZE\s*=\s*24;/, 'department hubs must paginate at 24 cards per page');
assert.match(hubJs, /function sortItems\(/, 'department-hub.js must expose a pure sortItems helper');
assert.match(hubJs, /function filterItems\(/, 'department-hub.js must expose a pure filterItems helper');
assert.match(hubJs, /function paginate\(/, 'department-hub.js must expose a pure paginate helper');
assert.match(hubJs, /function brandFacetCounts\(/, 'department-hub.js must compute live brand facet counts');
for (const value of ['featured', 'price_asc', 'price_desc', 'rating']) {
  assert.ok(hubJs.includes(`value="${value}"`), `sort dropdown must expose the ${value} option`);
}
for (const token of ['dept-pagination', 'dept-page-prev', 'dept-page-next', 'dept-page-btn', 'dept-brand-checkbox']) {
  assert.ok(hubJs.includes(token), `department-hub.js must render ${token}`);
}
assert.ok(hubJs.includes('type = "checkbox"') || hubJs.includes('type="checkbox"'), 'brand facets must be checkboxes');
assert.ok(hubJs.includes('dept_results_range'), 'results bar must use the translated range template');
assert.match(hubJs, /function t\(key, fallback\)/, 'department hubs must translate generated copy via EM_TRANSLATIONS');
assert.ok(hubJs.includes('d.image') === false, 'no unresolved template placeholders may remain in the renderer');

// ---------------------------------------------------------------------------
// 2. Equal-height card + CTA CSS contract.
// ---------------------------------------------------------------------------
const hubCss = read('department-hub.css');
assert.match(hubCss, /\.dept-products-grid\s*\{[^}]*align-items:\s*stretch/s, 'product grid must stretch every card to the row height');
assert.match(hubCss, /\.dept-products-grid\s*\{[^}]*grid-auto-rows:\s*1fr/s, 'every product row must share one equal height');
assert.match(hubCss, /\.dept-product-card\s*\{[^}]*height:\s*100%/s, 'product cards must fill their grid cell height');
assert.match(hubCss, /\.btn-dept-cart\s*\{[^}]*margin-top:\s*auto/s, 'Add to Cart must be bottom-aligned in every card');
assert.match(hubCss, /#ffd814/i, 'Add to Cart must keep the #ffd814 CTA token');
assert.match(hubCss, /\.dept-mrp\s*\{[^}]*text-decoration:\s*line-through/s, 'M.R.P. must stay struck through');
assert.match(hubCss, /\.dept-pagination\s*\{/, 'department-hub.css must style the pagination bar');
assert.match(hubCss, /\.dept-brand-checkbox\s*\{/, 'department-hub.css must style brand checkboxes');
assert.match(hubCss, /\.dept-results-bar\s*\{/, 'department-hub.css must style the results/sort bar');

// ---------------------------------------------------------------------------
// 3. All three hubs load the shared engine and expose the root.
// ---------------------------------------------------------------------------
for (const page of ['computers.html', 'laptops.html', 'printers.html']) {
  const html = read(page);
  assert.ok(html.includes('department-hub.js'), `${page} must load the shared department-hub.js engine`);
  assert.ok(html.includes('id="deptHubRoot"'), `${page} must expose #deptHubRoot`);
  assert.ok(html.includes('translations.js'), `${page} must load the 11-language dictionary`);
}

// ---------------------------------------------------------------------------
// 4. Translation completeness + brand safety.
// ---------------------------------------------------------------------------
const transWindow = { location: { pathname: '/laptops.html' } };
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
assert.equal(translations.en.dept_sort_price_asc, 'Price: Low to High');
assert.equal(translations.en.dept_pagination_prev, 'Previous');
assert.equal(translations.en.dept_filter_brand, 'Brand');
assert.equal(translations.hi.dept_filter_brand, 'ब्रांड');
assert.equal(translations.hi.dept_sort_price_desc, 'कीमत: ज़्यादा से कम');
assert.equal(translations.hi.dept_pagination_next, 'अगला');

for (const lang of LANGUAGES) {
  assert.ok(translations[lang], `language ${lang} must exist`);
  for (const key of PHASE60_KEYS) {
    const value = translations[lang][key];
    assert.ok(typeof value === 'string' && value.trim().length > 0, `key "${key}" must exist in "${lang}"`);
    assert.ok(!/amazon/i.test(value), `key "${key}" in "${lang}" must not reference a third-party marketplace`);
  }
}

// ---------------------------------------------------------------------------
// 5. Functional behavior of the pure hub helpers.
// ---------------------------------------------------------------------------
const store = {};
const ctx = {
  window: {
    location: { search: '', hostname: '127.0.0.1', protocol: 'http:' },
    EM_CATALOG: [],
    EMCatalogBrands: null,
    EM_TRANSLATIONS: translations
  },
  document: {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => ({
      style: {},
      dataset: {},
      classList: { toggle: () => {}, add: () => {}, remove: () => {} },
      appendChild: () => {},
      querySelector: () => null,
      querySelectorAll: () => []
    })
  },
  localStorage: {
    getItem: (k) => (k in store ? store[k] : 'en'),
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
assert.ok(hub, 'department-hub.js must expose window.ElectroMartDepartmentHub');
assert.equal(hub.PAGE_SIZE, 24, 'hub must publish the 24-card page size');

// Build a deterministic 606-item laptop catalog (the production laptops hub size).
const catalog = [];
for (let i = 0; i < 606; i += 1) {
  const brand = ['Acer', 'ASUS', 'HP', 'Lenovo'][i % 4];
  catalog.push({
    id: 'lap-' + i,
    name: brand + ' Laptop Model ' + i,
    brand,
    category: 'laptop',
    price: 20000 + (i % 60) * 500,
    listPrice: 30000 + (i % 60) * 500,
    rating: 3 + (i % 3) * 0.5,
    stock: 5
  });
}

const page1 = hub.paginate(catalog, 1, hub.PAGE_SIZE);
assert.equal(page1.total, 606, 'pagination must report the full result total');
assert.equal(page1.totalPages, 26, '606 items at 24 per page must yield 26 pages');
assert.equal(page1.start, 1, 'first page must start at result 1');
assert.equal(page1.end, 24, 'first page must end at result 24');
assert.equal(page1.items.length, 24, 'first page must render exactly 24 cards');

const lastPage = hub.paginate(catalog, 26, hub.PAGE_SIZE);
assert.equal(lastPage.start, 601, 'last page must start at result 601');
assert.equal(lastPage.end, 606, 'last page must end at result 606');
assert.equal(lastPage.items.length, 6, 'last page must render the remaining 6 cards');

const clamped = hub.paginate(catalog, 99, hub.PAGE_SIZE);
assert.equal(clamped.page, 26, 'out-of-range pages must clamp to the last page');

const asc = hub.sortItems(catalog, 'price_asc');
assert.ok(asc[0].price <= asc[asc.length - 1].price, 'price_asc must order low to high');
assert.equal(asc[0].price, Math.min(...catalog.map((p) => p.price)), 'price_asc must start at the lowest price');
const desc = hub.sortItems(catalog, 'price_desc');
assert.ok(desc[0].price >= desc[desc.length - 1].price, 'price_desc must order high to low');
const rated = hub.sortItems(catalog, 'rating');
assert.ok(rated[0].rating >= rated[rated.length - 1].rating, 'rating sort must order high to low');

const cheap = hub.filterItems(catalog, { price: 'u1000' }, 'laptops');
assert.ok(cheap.every((p) => p.price < 1000), 'price facet must keep only matching prices');
const oneBrand = hub.filterItems(catalog, { brand: 'ASUS' }, 'laptops');
assert.ok(oneBrand.length === 152 && oneBrand.every((p) => p.brand === 'ASUS'), 'brand facet must filter to one brand');

const brandCounts = hub.brandFacetCounts(catalog, { brand: 'ASUS', price: 'all', minRating: 0, q: '', part: '' }, 'laptops');
assert.equal(brandCounts.Acer, 152, 'brand facet counts must stay live even while another brand is selected');
assert.equal(brandCounts.ASUS, 152, 'brand facet counts must include the selected brand');

const filteredCounts = hub.brandFacetCounts(
  catalog.filter((p) => p.price >= 20000 && p.price < 21000),
  { brand: '', price: 'all', minRating: 0, q: '', part: '' },
  'laptops'
);
assert.ok(Object.values(filteredCounts).reduce((sum, n) => sum + n, 0) <= catalog.length, 'facet counts must never exceed the visible base list');

console.log('  ✓ PASS: brand checkboxes + live counts + sort bar + 24/page pagination + equal-height cards + 11-language i18n');
console.log('==================================================');
console.log('PHASE 60 CONTRACT PASSED (100%)');
console.log('==================================================');
