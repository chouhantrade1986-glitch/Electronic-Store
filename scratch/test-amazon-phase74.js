/* ==========================================================================
   ElectroMart — Phase 74 Performance & Core Web Vitals (frontend contracts)
   --------------------------------------------------------------------------
   Verifies the browser-facing half of Phase 74:

     1. Every storefront <img> declares a loading strategy, async decoding,
        explicit intrinsic width/height and alt text (CLS = 0 risk).
     2. Hero / LCP images stay eager with fetchpriority="high"; everything
        below the fold loads lazily.
     3. Every runtime renderer emits the same protective attributes.
     4. Reserved image boxes in CSS stay in place.
     5. Backend perf modules (catalog cache, compression, cache headers) are
        wired and behave; static assets get immutable caching.
   ========================================================================== */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));

console.log('======================================================================');
console.log('=== Phase 74 — Performance & Core Web Vitals Optimization ============');
console.log('======================================================================');

const HTML_FILES = fs.readdirSync(root).filter((file) => file.endsWith('.html'));
const IMG_TAG = /<img\b[^>]*>/gi;

// Runtime scripts actually loaded by a storefront page (external CDNs skipped).
const RUNTIME_SCRIPTS = new Set();
for (const file of HTML_FILES) {
  const html = read(file);
  for (const match of html.matchAll(/<script[^>]+src="([^"]+)"/gi)) {
    const src = match[1].trim();
    if (!src || /^https?:/i.test(src) || src.startsWith('//')) continue;
    const clean = src.split('?')[0];
    if (exists(clean) && clean.endsWith('.js')) RUNTIME_SCRIPTS.add(clean);
  }
}

function attr(tag, name) {
  const match = new RegExp(`${name}="([^"]*)"`, 'i').exec(tag);
  return match ? match[1] : null;
}

// ---------------------------------------------------------------------------
// 1. Static HTML media: every image is lazy-or-hero, async, sized and labelled.
// ---------------------------------------------------------------------------
let staticImageCount = 0;
const eagerImages = [];
for (const file of HTML_FILES) {
  const html = read(file);
  for (const tag of html.match(IMG_TAG) || []) {
    staticImageCount += 1;
    const label = `${file}: ${tag.slice(0, 120)}`;

    assert.match(tag, /decoding="async"/i, `${label} — every <img> must decode asynchronously`);
    const loading = attr(tag, 'loading');
    assert.ok(loading && /^(lazy|eager)$/i.test(loading), `${label} — every <img> must declare loading="lazy|eager"`);
    assert.ok(attr(tag, 'alt') !== null, `${label} — every <img> must keep an alt attribute`);

    const width = attr(tag, 'width');
    const height = attr(tag, 'height');
    assert.match(String(width), /^\d+$/, `${label} — intrinsic width must be an explicit pixel value`);
    assert.match(String(height), /^\d+$/, `${label} — intrinsic height must be an explicit pixel value`);
    assert.ok(Number(width) > 0 && Number(height) > 0, `${label} — width/height must be positive`);

    assert.doesNotMatch(tag, /src=""\s/i, `${label} — an empty src would paint a broken-image glyph`);
    if (/^eager$/i.test(loading)) eagerImages.push({ file, tag });
  }
}
assert.ok(staticImageCount > 40, `expected the storefront to ship many images, saw ${staticImageCount}`);

// Eager loading is reserved for genuine above-the-fold / LCP media. Every other
// eager image must justify itself with fetchpriority="high".
for (const { file, tag } of eagerImages) {
  const isHomeHero = file === 'index.html' && /[?&]w=1600/i.test(tag);
  const isLcp = /fetchpriority="high"/i.test(tag);
  assert.ok(isHomeHero || isLcp, `${file}: eager loading is only allowed for hero/LCP media — ${tag.slice(0, 120)}`);
}

// The hero carousel keeps three eager banners and the first one is the LCP.
const home = read('index.html');
const heroTags = home.match(/<img\b[^>]*w=1600[^>]*>/gi) || [];
assert.equal(heroTags.length, 3, 'index.html must keep exactly three hero banner images');
for (const tag of heroTags) {
  assert.match(tag, /loading="eager"/i, 'hero banners must stay eager for LCP');
  assert.match(tag, /decoding="async"/i);
  assert.match(tag, /srcset="/i, 'hero banners must ship a responsive srcset');
}
assert.match(heroTags[0], /fetchpriority="high"/i, 'the first hero image must carry fetchpriority="high"');
assert.equal(
  /loading="eager"[\s\S]{0,200}?w=(?:300|450|500)/i.test(home),
  false,
  'below-the-fold shelf thumbnails must never be eager'
);

// Product detail keeps its LCP image eager + high priority, everything else lazy.
const pdp = read('product-detail.html');
const mainImage = (pdp.match(/<img id="productImage"[^>]*>/i) || [])[0];
assert.ok(mainImage, 'product-detail.html must keep its main product image');
assert.match(mainImage, /loading="eager"/);
assert.match(mainImage, /fetchpriority="high"/);
assert.match(mainImage, /width="\d+"/);

// ---------------------------------------------------------------------------
// 2. Runtime renderers emit the same protective attributes on every image.
// ---------------------------------------------------------------------------
assert.ok(RUNTIME_SCRIPTS.size > 40, `expected many runtime scripts, saw ${RUNTIME_SCRIPTS.size}`);
let renderedImageCount = 0;
const rendererFiles = [];
for (const file of RUNTIME_SCRIPTS) {
  const source = read(file);
  const tags = source.match(IMG_TAG) || [];
  if (!tags.length) continue;
  rendererFiles.push(file);
  for (const tag of tags) {
    renderedImageCount += 1;
    const label = `${file}: ${tag.slice(0, 120)}`;
    assert.match(tag, /loading="lazy"/i, `${label} — rendered product/banner media must be lazy`);
    assert.match(tag, /decoding="async"/i, `${label} — rendered media must decode async`);
    assert.match(tag, /width="\d+"/i, `${label} — rendered media needs an intrinsic width (CLS)`);
    assert.match(tag, /height="\d+"/i, `${label} — rendered media needs an intrinsic height (CLS)`);
  }
}
assert.ok(rendererFiles.length >= 25, `expected at least 25 image renderers, saw ${rendererFiles.length}`);
assert.ok(renderedImageCount >= 60, `expected at least 60 rendered image templates, saw ${renderedImageCount}`);

// ---------------------------------------------------------------------------
// 3. Reserved image boxes stay in the CSS so no image can shift the layout.
// ---------------------------------------------------------------------------
const themeCss = read('amazon-theme.css');
assert.match(
  themeCss,
  /\.product-card \.thumb-link\s*\{[^}]*aspect-ratio:\s*1\s*\/\s*1/,
  'amazon-theme.css must reserve the 1:1 product-card image box'
);
assert.match(
  themeCss,
  /\.cart-item \.item-thumb\s*\{[^}]*height:\s*140px/,
  'amazon-theme.css must reserve the cart thumbnail box'
);
const indexInlineCss = read('index-inline.css');
assert.match(
  indexInlineCss,
  /\.hero-slide img\s*\{[^}]*aspect-ratio:\s*4\s*\/\s*3/,
  'index-inline.css must reserve the hero image box'
);
assert.match(
  indexInlineCss,
  /\.amz-cat-thumb\s*\{[^}]*aspect-ratio:\s*1\s*\/\s*1/,
  'index-inline.css must reserve the category thumbnail box'
);
assert.match(
  read('product-detail.css'),
  /\.product-media > img\s*\{[^}]*height:\s*520px/,
  'product-detail.css must reserve the main image stage'
);

// ---------------------------------------------------------------------------
// 4. Backend performance modules are present and wired before the routes.
// ---------------------------------------------------------------------------
for (const file of [
  'backend/src/lib/catalogCache.js',
  'backend/src/middleware/compression.js',
  'backend/src/middleware/cacheHeaders.js',
  'backend/tests/phase74-performance.test.js'
]) {
  assert.ok(exists(file), `${file} must exist`);
}

const serverSource = read('backend/src/server.js');
const corsIndex = serverSource.indexOf('app.use(cors(');
const compressionIndex = serverSource.indexOf('app.use(compressionMiddleware(');
const cacheIndex = serverSource.indexOf('app.use(cacheHeadersMiddleware(');
const productIndex = serverSource.indexOf('app.use("/api/products"');
const orderIndex = serverSource.indexOf('app.use("/api/orders"');
assert.ok(compressionIndex > corsIndex, 'compression must wrap every route response');
assert.ok(cacheIndex > compressionIndex, 'cache policy must come after compression');
assert.ok(cacheIndex < productIndex && cacheIndex < orderIndex, 'cache policy must run before the routes');

// Dependency-free: compression must use node:zlib, not an extra npm package.
const compressionSource = read('backend/src/middleware/compression.js');
assert.match(compressionSource, /require\("zlib"\)/);
assert.equal(/require\("compression"\)/.test(compressionSource), false, 'no extra compression dependency is required');

// Catalog cache invalidates from both product mutations and order placement.
const productRoutes = read('backend/src/routes/productRoutes.js');
const orderRoutes = read('backend/src/routes/orderRoutes.js');
assert.match(productRoutes, /catalogCache\.invalidate\(/);
assert.match(orderRoutes, /catalogCache\.invalidate\(/);
assert.match(productRoutes, /catalogCache\.get\(cacheKey\)/);
assert.match(productRoutes, /status\)\.toLowerCase\(\) !== "all"/);
assert.match(productRoutes, /X-Catalog-Cache/);

// ---------------------------------------------------------------------------
// 5. Functional smoke of the cache + header policy (shared implementation).
// ---------------------------------------------------------------------------
const catalogCache = require('../backend/src/lib/catalogCache');
const { resolveCacheControl } = require('../backend/src/middleware/cacheHeaders');
const { pickEncoding } = require('../backend/src/middleware/compression');
const staticServer = require('../qa-static-server');

catalogCache.reset();
const key = catalogCache.buildKey('phase74:functional', { b: 2, a: 1 });
assert.equal(key, catalogCache.buildKey('phase74:functional', { a: 1, b: 2 }), 'cache keys must be parameter-stable');
catalogCache.set(key, { count: 3 }, { ttlMs: 5000 });
assert.deepEqual(catalogCache.get(key), { count: 3 });
assert.equal(catalogCache.stats().hits, 1);
catalogCache.invalidate('phase74-test');
assert.equal(catalogCache.get(key), null);
assert.equal(catalogCache.size(), 0);
catalogCache.reset();

assert.equal(pickEncoding('br, gzip'), 'br');
assert.equal(pickEncoding('gzip'), 'gzip');
assert.equal(pickEncoding(''), 'identity');
assert.match(resolveCacheControl('GET', '/api/products'), /stale-while-revalidate=60/);
assert.match(resolveCacheControl('GET', '/api/orders'), /no-store/);
assert.match(resolveCacheControl('GET', '/api/auth/login'), /no-store/);
assert.match(resolveCacheControl('GET', '/api/admin/dashboard'), /no-store/);
assert.match(resolveCacheControl('GET', '/assets/app.3f9c2a1b.js'), /immutable/);
assert.equal(staticServer.resolveCacheControl('/site.css?v=42', false), 'public, max-age=31536000, immutable');
assert.equal(staticServer.resolveCacheControl('/index.html', false), 'no-cache');
assert.equal(staticServer.resolveCacheControl('/index.html', true), 'no-store');

// ---------------------------------------------------------------------------
// 6. Q&A / review payloads remain untouched by the performance layer, and the
//    11-language dictionary keeps ElectroMart-only branding.
// ---------------------------------------------------------------------------
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart|snapdeal|meesho)\b/i;
for (const file of ['index.html', 'product-detail.html', 'products.html', 'checkout.html', 'orders.html']) {
  const visibleText = read(file)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  assert.equal(FORBIDDEN_BRAND.test(visibleText), false, `${file} must stay 100% pure ElectroMart`);
}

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
const LANGUAGES = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const phase73Keys = Object.keys(translations.en).filter((key) => key.startsWith('p73_'));
assert.ok(phase73Keys.length >= 5, 'Phase 73 admin security keys must survive');
for (const lang of LANGUAGES) {
  assert.ok(translations[lang], `translations must include ${lang}`);
  for (const key of phase73Keys) {
    assert.ok(translations[lang][key], `translations.${lang}.${key} must stay in sync`);
  }
}
for (const lang of LANGUAGES) {
  for (const [key, value] of Object.entries(translations[lang])) {
    if (typeof value !== 'string') continue;
    assert.equal(FORBIDDEN_BRAND.test(value), false, `translation ${lang}.${key} must stay pure ElectroMart`);
  }
}

console.log(`✓ Phase 74: ${staticImageCount} static + ${renderedImageCount} rendered images are lazy/async/sized,`);
console.log('  compression + cache policy + TTL catalog cache are wired, and branding stays pure ElectroMart.');
