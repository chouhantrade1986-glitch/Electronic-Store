const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));

console.log('======================================================================');
console.log('=== Phase 64 — Performance & Visual-Baseline Hardening ===============');
console.log('======================================================================');

const CORE_PAGES = [
  'index.html',
  'products.html',
  'product-detail.html',
  'computers.html',
  'laptops.html',
  'printers.html',
  'cart.html',
  'checkout.html',
  'orders.html'
];
const RENDERERS = [
  'products.js',
  'homepage-products.js',
  'department-hub.js',
  'product-detail.js',
  'cart.js',
  'checkout.js',
  'orders.js'
];

// ---------------------------------------------------------------------------
// 1. Every static <img> across the nine core storefront pages decodes async,
//    and carries an explicit loading strategy (eager above the fold, lazy below).
// ---------------------------------------------------------------------------
for (const page of CORE_PAGES) {
  assert.ok(exists(page), `${page} must exist`);
  const html = read(page);
  const tags = html.match(/<img\b[^>]*>/gi) || [];
  for (const tag of tags) {
    assert.match(tag, /decoding="async"/i, `${page}: every <img> must declare decoding="async" — ${tag.slice(0, 90)}`);
    assert.match(tag, /loading="(lazy|eager)"/i, `${page}: every <img> must declare a loading strategy — ${tag.slice(0, 90)}`);
    assert.match(tag, /alt="/i, `${page}: every <img> must keep an alt attribute — ${tag.slice(0, 90)}`);
    assert.doesNotMatch(tag, /src=""/i, `${page}: no render-time empty src (broken image) allowed — ${tag.slice(0, 90)}`);
  }
}

// Hero / LCP images stay eager with a high fetch priority.
const homeHtml = read('index.html');
const heroTags = (homeHtml.match(/<img\b[^>]*w=1600[^>]*>/gi) || []);
assert.ok(heroTags.length >= 3, 'index.html must keep its three hero banner images');
for (const tag of heroTags) {
  assert.match(tag, /loading="eager"/i, 'hero banner images must stay eager for LCP');
  assert.match(tag, /decoding="async"/i, 'hero banner images must decode async');
  assert.match(tag, /srcset="/i, 'hero banner images must ship a responsive srcset');
}
assert.ok(
  /fetchpriority="high"/i.test(heroTags[0]),
  'the first hero image must carry fetchpriority="high" for LCP'
);
const belowFoldHero = /loading="eager"[\s\S]{0,200}?w=(?:300|450|500)/i.test(homeHtml);
assert.equal(belowFoldHero, false, 'below-the-fold shelf thumbnails must not be eager');

// All shelf / category thumbnails below the hero stay lazy.
const shelfTags = (homeHtml.match(/<img\b[^>]*w=500[^>]*>/gi) || []);
assert.ok(shelfTags.length >= 10, 'index.html must keep its category shelf thumbnails');
for (const tag of shelfTags) {
  assert.match(tag, /loading="lazy"/i, 'category shelf thumbnails must load lazily');
  assert.match(tag, /decoding="async"/i, 'category shelf thumbnails must decode async');
}

// ---------------------------------------------------------------------------
// 2. Every dynamically rendered product image is lazy + async + fallback-guarded,
//    so a slow or 404 image can never leave a broken-image glyph.
// ---------------------------------------------------------------------------
assert.ok(exists('product-placeholder.svg'), 'product-placeholder.svg must exist for broken-image fallbacks');
for (const file of RENDERERS) {
  const source = read(file);
  const tags = source.match(/<img\b[^>]*>/gi) || [];
  assert.ok(tags.length > 0, `${file} must render product images`);
  for (const tag of tags) {
    assert.match(tag, /loading="lazy"/i, `${file}: rendered <img> must be lazy — ${tag.slice(0, 90)}`);
    assert.match(tag, /decoding="async"/i, `${file}: rendered <img> must decode async — ${tag.slice(0, 90)}`);
    assert.match(tag, /onerror="/i, `${file}: rendered <img> needs an onerror fallback — ${tag.slice(0, 90)}`);
  }
}

// ---------------------------------------------------------------------------
// 3. Reserved image boxes keep CLS at zero while images stream in.
// ---------------------------------------------------------------------------
const amazonTheme = read('amazon-theme.css');
assert.ok(
  /\.product-card \.thumb-link\s*\{[^}]*aspect-ratio:\s*1\s*\/\s*1/.test(amazonTheme),
  'amazon-theme.css must reserve a 1:1 product-card image box'
);
assert.ok(
  /\.cart-item \.item-thumb\s*\{[^}]*height:\s*140px/.test(amazonTheme),
  'amazon-theme.css must reserve the 140px cart thumbnail box'
);

const indexInline = read('index-inline.css');
assert.ok(
  /\.amz-cat-thumb\s*\{[^}]*aspect-ratio:\s*1\s*\/\s*1/.test(indexInline),
  'index-inline.css must reserve a square category thumbnail box'
);
assert.ok(
  /\.hero-slide img\s*\{[^}]*aspect-ratio:\s*4\s*\/\s*3/.test(indexInline),
  'index-inline.css must reserve the hero image box with a 4:3 aspect ratio'
);

const deptHubCss = read('department-hub.css');
assert.ok(
  /\.dept-product-card \.dept-img-box\s*\{[^}]*height:\s*165px/.test(deptHubCss),
  'department-hub.css must reserve the 165px department card image box'
);

const productDetailCss = read('product-detail.css');
assert.ok(
  /\.product-media > img\s*\{[^}]*height:\s*520px/.test(productDetailCss),
  'product-detail.css must reserve the 520px main image stage'
);

for (const sheet of ['checkout.css', 'orders.css', 'cart.css']) {
  const css = read(sheet);
  assert.match(css, /(width|height):\s*\d+px/, `${sheet} must size its line-item images explicitly`);
}

// ---------------------------------------------------------------------------
// 4. Department hubs share a warm sessionStorage catalog snapshot so
//    computers -> laptops -> printers paint without a second network hop.
// ---------------------------------------------------------------------------
const hubSource = read('department-hub.js');
assert.ok(hubSource.includes('electromart_hub_catalog_v1'), 'department-hub.js must use a named catalog cache key');
assert.ok(hubSource.includes('sessionStorage'), 'department-hub.js must persist its catalog in sessionStorage');
assert.ok(/CATALOG_CACHE_TTL_MS/.test(hubSource), 'department-hub.js must bound cache freshness with a TTL');
assert.ok(
  hubSource.indexOf('readCatalogCache()') < hubSource.indexOf('fetch(apiBase()'),
  'department-hub.js must consult the cache before issuing the /products request'
);
assert.ok(
  /cachedCatalog[\s\S]{0,120}?return;/.test(hubSource),
  'department-hub.js must short-circuit the network when a warm cache exists'
);

// Functional check: load the hub engine in a sandbox and round-trip the cache.
const sessionStore = new Map();
const sandboxSessionStorage = {
  getItem: (key) => (sessionStore.has(key) ? sessionStore.get(key) : null),
  setItem: (key, value) => { sessionStore.set(key, String(value)); },
  removeItem: (key) => { sessionStore.delete(key); }
};
const sandboxLocalStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {}
};
const sandboxDocument = {
  readyState: 'complete',
  getElementById: () => null,
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => ({ style: {}, setAttribute: () => {}, appendChild: () => {}, classList: { add: () => {}, remove: () => {} } }),
  addEventListener: () => {},
  body: { appendChild: () => {}, classList: { add: () => {}, remove: () => {} } }
};
const sandboxWindow = {
  location: { pathname: '/computers.html', search: '', hostname: '127.0.0.1', protocol: 'http:' },
  navigator: { language: 'en' },
  addEventListener: () => {},
  dispatchEvent: () => {},
  __ELECTROMART_CONFIG__: {}
};
new Function(
  'window',
  'document',
  'sessionStorage',
  'localStorage',
  'URLSearchParams',
  'CustomEvent',
  'fetch',
  hubSource
)(
  sandboxWindow,
  sandboxDocument,
  sandboxSessionStorage,
  sandboxLocalStorage,
  URLSearchParams,
  function SandboxCustomEvent() {},
  undefined
);

const hubApi = sandboxWindow.ElectroMartDepartmentHub;
assert.ok(hubApi, 'department-hub.js must expose window.ElectroMartDepartmentHub');
assert.equal(typeof hubApi.readCatalogCache, 'function', 'hub must expose readCatalogCache');
assert.equal(typeof hubApi.writeCatalogCache, 'function', 'hub must expose writeCatalogCache');
assert.equal(typeof hubApi.init, 'function', 'hub must expose init');

const fixtureProducts = [
  { id: '1', name: 'Dell Inspiron Desktop', brand: 'Dell', category: 'desktop', price: 54990 },
  { id: '2', name: 'Nimbus Book Air', brand: 'Nimbus', category: 'laptop', price: 74990 }
];
hubApi.writeCatalogCache(fixtureProducts);
assert.ok(sessionStore.has('electromart_hub_catalog_v1'), 'writing the cache must persist to sessionStorage');
assert.equal(hubApi.readCatalogCache().length, 2, 'the cache must round-trip both products');

// Expired snapshots must be discarded instead of served stale.
const expiredStore = new Map();
expiredStore.set('electromart_hub_catalog_v1', JSON.stringify({
  savedAt: Date.now() - (31 * 60 * 1000),
  items: fixtureProducts
}));
const expiredWindow = Object.assign({}, sandboxWindow, { ElectroMartDepartmentHub: undefined });
new Function('window', 'document', 'sessionStorage', 'localStorage', 'URLSearchParams', 'CustomEvent', 'fetch', hubSource)(
  expiredWindow,
  sandboxDocument,
  {
    getItem: (key) => (expiredStore.has(key) ? expiredStore.get(key) : null),
    setItem: (key, value) => { expiredStore.set(key, String(value)); },
    removeItem: (key) => { expiredStore.delete(key); }
  },
  sandboxLocalStorage,
  URLSearchParams,
  function SandboxCustomEvent() {},
  undefined
);
assert.equal(expiredWindow.ElectroMartDepartmentHub.readCatalogCache(), null, 'expired catalog snapshots must be dropped');
assert.equal(expiredStore.has('electromart_hub_catalog_v1'), false, 'expired snapshots must be removed from sessionStorage');

// ---------------------------------------------------------------------------
// 5. Homepage keeps an in-memory catalog mirror (no repeated localStorage JSON parses).
// ---------------------------------------------------------------------------
const homeSource = read('homepage-products.js');
assert.ok(homeSource.includes('homepageCatalogMemoryCache'), 'homepage-products.js must keep an in-memory catalog cache');
assert.ok(homeSource.includes('EMHomepageCatalogCache'), 'homepage-products.js must expose its catalog cache');
assert.ok(
  /function readCatalogMap\(\)/.test(homeSource) && /function writeCatalogMap\(/.test(homeSource),
  'homepage-products.js must centralise catalog read/write through helpers'
);
const directCatalogWrites = homeSource.match(/localStorage\.setItem\("electromart_catalog_v1"/g) || [];
assert.equal(
  directCatalogWrites.length,
  1,
  'homepage-products.js must write the catalog through writeCatalogMap only'
);

// ---------------------------------------------------------------------------
// 6. Visual baseline manifest integrity (13 screenshots, hashes match bytes).
// ---------------------------------------------------------------------------
const manifestPath = path.join(root, 'qa-baselines/ui/baseline-manifest.json');
assert.ok(fs.existsSync(manifestPath), 'qa-baselines/ui/baseline-manifest.json must exist');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
assert.equal(manifest.files.length, 13, 'the visual baseline manifest must track exactly 13 screenshots');
for (const entry of manifest.files) {
  const baselineFile = path.join(root, 'qa-baselines/ui', entry.name);
  const reportFile = path.join(root, 'qa-reports/ui', entry.name);
  assert.ok(fs.existsSync(baselineFile), `baseline image ${entry.name} must be committed`);
  assert.ok(fs.existsSync(reportFile), `report image ${entry.name} must exist for verification`);
  const bytes = fs.readFileSync(baselineFile);
  assert.equal(bytes.length, entry.bytes, `${entry.name} byte size must match the manifest`);
  const digest = crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase();
  assert.equal(digest, entry.sha256, `${entry.name} sha256 must match the manifest`);
  const reportDigest = crypto.createHash('sha256').update(fs.readFileSync(reportFile)).digest('hex').toUpperCase();
  assert.equal(reportDigest, entry.sha256, `${entry.name} report screenshot must still match its baseline`);
}
for (const localeShot of ['qa-phase52-coupons-hi-desktop.png', 'qa-phase52-buy-again-ur-desktop.png', 'qa-phase52-buy-again-hi-mobile.png', 'qa-phase52-coupons-ur-mobile.png']) {
  assert.ok(
    manifest.files.some((entry) => entry.name === localeShot),
    `the baseline manifest must lock the localized ${localeShot} capture`
  );
}

// ---------------------------------------------------------------------------
// 7. Console hygiene: the visual QA harness fails the run on any page error.
// ---------------------------------------------------------------------------
const uiSmoke = read('qa-ui-smoke.js');
assert.ok(uiSmoke.includes('consoleErrors'), 'qa-ui-smoke.js must collect console errors');
assert.ok(/page\.on\("pageerror"/.test(uiSmoke), 'qa-ui-smoke.js must capture page errors');
assert.ok(
  /consoleErrors\.length\) throw/.test(uiSmoke),
  'qa-ui-smoke.js must fail the run when console errors are recorded'
);
assert.ok(
  /response\.status\(\) >= 400/.test(uiSmoke),
  'qa-ui-smoke.js must flag HTTP 4xx/5xx responses (broken assets)'
);

// ---------------------------------------------------------------------------
// 8. Script loading order stays canonical on every core page.
// ---------------------------------------------------------------------------
const CANONICAL = ['translations.js', 'products-data.js', 'universal-i18n-bus.js', 'header.js', 'menu-manager.js', 'auth-state.js', 'shared-search.js'];
for (const page of CORE_PAGES) {
  const html = read(page);
  let cursor = -1;
  for (const script of CANONICAL) {
    const index = html.indexOf(`src="${script}"`);
    if (index === -1) continue;
    assert.ok(index > cursor, `${page}: ${script} must load after the preceding canonical script`);
    cursor = index;
  }
  assert.ok(
    html.indexOf('products-data.js') === -1 || html.indexOf('products-data.js') > html.indexOf('translations.js'),
    `${page}: products-data.js must load after translations.js`
  );
}

// ---------------------------------------------------------------------------
// 9. Console-hygiene fixes from the Phase 64 browser audit stay in place.
// ---------------------------------------------------------------------------
const productsSource = read('products.js');
assert.ok(
  /function syncQuickViewDrawerTargets\(\)/.test(productsSource),
  'products.js must define syncQuickViewDrawerTargets (was an undefined reference at runtime)'
);
assert.ok(
  /if \(!Array\.isArray\(list\)\)/.test(productsSource),
  'renderProducts must tolerate the legacy renderProducts(lang) signature'
);
assert.ok(
  /if \(!storeGrid\) return;/.test(read('script.js')),
  'script.js renderStores must guard a missing #storeGrid instead of throwing'
);
for (const file of ['header.js', 'recommendations.js']) {
  assert.equal(
    read(file).includes('images/placeholder-product.png'),
    false,
    `${file} must not reference the missing images/placeholder-product.png asset`
  );
}
assert.equal(
  read('header.js').includes('photo-1588508065123-287b28e018ea'),
  false,
  'header.js must not reuse the retired Unsplash photo that returns HTTP 404'
);

// ---------------------------------------------------------------------------
// 10. i18n integrity: all 11 languages keep every Phase 60-63 key.
// ---------------------------------------------------------------------------
const translationsWindow = { location: { pathname: '/index.html' } };
const translationsDoc = {
  readyState: 'complete',
  documentElement: { lang: 'en', setAttribute: function (key, value) { this[key] = value; } },
  querySelectorAll: function () { return []; },
  querySelector: function () { return null; },
  getElementById: function () { return null; },
  addEventListener: function () {}
};
new Function('window', 'document', 'localStorage', read('translations.js'))(
  translationsWindow,
  translationsDoc,
  { getItem: () => 'en', setItem: () => {} }
);
const translations = translationsWindow.EM_TRANSLATIONS;
assert.ok(translations, 'translations.js must expose window.EM_TRANSLATIONS');
for (const lang of ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu']) {
  assert.ok(translations[lang], `translations must include ${lang}`);
  for (const key of ['p62_skip_to_content', 'dept_in_stock', 'dept_add_to_cart']) {
    assert.ok(translations[lang][key], `translations.${lang}.${key} must exist`);
  }
}

// ---------------------------------------------------------------------------
// 11. 100% pure ElectroMart branding in the performance surface.
// ---------------------------------------------------------------------------
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart|snapdeal|meesho)\b/i;
for (const lang of Object.keys(translations)) {
  for (const [key, value] of Object.entries(translations[lang])) {
    if (typeof value !== 'string') continue;
    assert.ok(!FORBIDDEN_BRAND.test(value), `translation ${lang}.${key} must stay pure ElectroMart`);
  }
}
for (const file of ['index.html', 'products.html', 'product-detail.html', 'computers.html', 'laptops.html', 'printers.html', 'cart.html', 'checkout.html', 'orders.html']) {
  // Internal CSS/DOM identifiers keep legacy "amazon" names by project rule;
  // only customer-visible text nodes must be pure ElectroMart.
  const visibleText = read(file)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  assert.equal(FORBIDDEN_BRAND.test(visibleText), false, `${file} must not leak third-party marketplace branding in visible text`);
}

console.log('✓ Phase 64 lazy/async images, layout stability, catalog caching, baselines and brand safety hold.');
