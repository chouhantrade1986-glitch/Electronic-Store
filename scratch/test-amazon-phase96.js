/* ==========================================================================
   ElectroMart — Phase 96 Performance, SEO, PWA Polish & 11-Language QA Audit
   --------------------------------------------------------------------------
   Locks the frontend-facing half of Phase 96:

     1. Manifest, versioned service worker, icons and offline shell form a
        complete, installable, pure-ElectroMart PWA.
     2. Every storefront document wires the manifest, theme color, Apple touch
        icon, pwa.css and a deferred pwa.js (plus safe non-critical deferrals).
     3. Technical SEO: complete metadata survives, homepage ships Organization
        + WebSite SearchAction, product-detail builds Product/Offer live, and
        all department/category pages carry a valid static BreadcrumbList.
     4. robots.txt / sitemap.xml stay canonical, pure and free of localhost.
     5. Performance attributes stay intact: lazy/async offscreen imagery,
        fetchpriority="high" for LCP hero media, no unsized <img> in pwa.js.
     6. All 11 languages (en, hi, ta, te, kn, ml, bn, mr, ur, pa, gu) cover
        every HTML/dictionary/PWA key with zero raw-key leaks and zero missing
        entries; Urdu is RTL, the other ten are LTR, branding is 100% pure.
   ========================================================================== */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));

console.log('======================================================================');
console.log('=== Phase 96 — Performance, SEO, PWA & 11-Language Final QA =========');
console.log('======================================================================');

const LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const SITE = 'https://electromart.in';
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;

const HTML_FILES = fs.readdirSync(root).filter((file) => file.endsWith('.html')).sort();
const DOCUMENTS = HTML_FILES.filter((file) => file !== 'header.html');

function headOf(html) {
  const match = /<head[\s>][\s\S]*?<\/head>/i.exec(html);
  return match ? match[0] : '';
}

function visibleText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/* --------------------------------------------------------------------------
   1. PWA manifest, icons and offline shell exist and are complete
   -------------------------------------------------------------------------- */
for (const file of [
  'manifest.webmanifest',
  'sw.js',
  'pwa.js',
  'pwa.css',
  'offline.html',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png'
]) {
  assert.ok(exists(file), `${file} must exist`);
}

const manifestRaw = read('manifest.webmanifest');
const manifest = JSON.parse(manifestRaw);
assert.equal(manifest.id, '/', 'manifest id must be the site root');
assert.equal(manifest.name, 'ElectroMart — India\'s Electronics Store');
assert.equal(manifest.short_name, 'ElectroMart');
assert.ok(String(manifest.description || '').length >= 60, 'manifest description must be meaningful');
assert.equal(manifest.start_url, '/index.html?source=pwa');
assert.equal(manifest.scope, '/');
assert.equal(manifest.display, 'standalone');
assert.match(String(manifest.theme_color || ''), /^#[0-9a-f]{6}$/i);
assert.match(String(manifest.background_color || ''), /^#[0-9a-f]{6}$/i);

const manifestIcons = Array.isArray(manifest.icons) ? manifest.icons : [];
assert.ok(manifestIcons.length >= 3, 'manifest must declare app icons');
assert.ok(manifestIcons.some((icon) => icon.sizes === '192x192'), 'manifest must declare a 192x192 icon');
assert.ok(manifestIcons.some((icon) => icon.sizes === '512x512'), 'manifest must declare a 512x512 icon');
assert.ok(manifestIcons.some((icon) => String(icon.purpose || '').includes('maskable')), 'manifest must declare a maskable icon');
for (const icon of manifestIcons) {
  assert.equal(icon.type, 'image/png', 'manifest icon must be image/png');
  assert.match(String(icon.src || ''), /^\/icons\/[a-z0-9-]+\.png$/);
  const iconFile = String(icon.src).replace(/^\//, '');
  assert.ok(exists(iconFile), `manifest icon must exist: ${icon.src}`);
  const bytes = fs.readFileSync(path.join(root, iconFile));
  assert.equal(bytes.slice(0, 8).toString('hex'), '89504e470d0a1a0a', `${icon.src} must be a valid PNG`);
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  assert.equal(icon.sizes, `${width}x${height}`, `${icon.src} dimensions must match manifest`);
}

const shortcuts = Array.isArray(manifest.shortcuts) ? manifest.shortcuts : [];
assert.ok(shortcuts.length >= 3, 'manifest must ship install shortcuts');
for (const page of ['todays-deals.html', 'orders.html', 'cart.html']) {
  const shortcut = shortcuts.find((item) => String(item.url || '').startsWith(`/${page}`));
  assert.ok(shortcut, `manifest shortcuts must include ${page}`);
  assert.ok(String(shortcut.name || '').trim(), `shortcut for ${page} must be named`);
  assert.ok(String(shortcut.description || '').trim(), `shortcut for ${page} must be described`);
}
console.log('  [PASS] PWA manifest, shortcuts and PNG icons verified.');

/* --------------------------------------------------------------------------
   2. Service worker: versioned caches, SWR, offline strategies & cleanup
   -------------------------------------------------------------------------- */
const sw = read('sw.js');
new vm.Script(sw, { filename: 'sw.js' });
for (const needle of [
  'PWA_VERSION',
  'STATIC_CACHE',
  'RUNTIME_CACHE',
  'API_CACHE',
  'offline.html',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'staleWhileRevalidate',
  'networkFirstApi',
  'networkFirstNavigation',
  'request.method !== "GET"',
  'url.pathname.startsWith("/api/")',
  'offline: true',
  'error: "OFFLINE"',
  'status: 503',
  'self.skipWaiting()',
  'self.clients.claim()',
  'self.addEventListener("install"',
  'self.addEventListener("activate"',
  'self.addEventListener("fetch"'
]) {
  assert.ok(sw.includes(needle), `sw.js must implement ${needle}`);
}
assert.match(sw, /caches\s*\.keys\(/, 'activate must enumerate caches for stale cleanup');
assert.match(sw, /caches\s*\.delete\(/, 'activate must delete stale caches');
assert.match(sw, /const CACHEABLE_API_PATHS = \[[^\]]*"\/api\/products"/, 'sw.js must whitelist products API caching');
assert.doesNotMatch(sw, FORBIDDEN_BRAND, 'sw.js must not mention third-party marketplaces');
console.log('  [PASS] Service worker versioning, SWR, offline fallbacks and cleanup verified.');

/* --------------------------------------------------------------------------
   3. PWA client: lazy registration, install prompt, snooze + i18n behaviour
   -------------------------------------------------------------------------- */
const pwa = read('pwa.js');
new vm.Script(pwa, { filename: 'pwa.js' });
assert.ok(!/<img\b/i.test(pwa), 'pwa.js must never inject unsized <img> tags');
for (const needle of [
  'beforeinstallprompt',
  'preventDefault',
  'navigator.serviceWorker',
  'register("sw.js"',
  'electromart_pwa_install_snooze_v1',
  'DISMISS_MS = 7 * 24 * 60 * 60 * 1000',
  'window.localStorage',
  'pwa_install_title',
  'pwa_install_desc',
  'pwa_install_btn',
  'pwa_install_dismiss',
  'pwa_install_close_aria',
  'appinstalled',
  'languageChanged',
  'window.addEventListener("load"',
  '["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"]'
]) {
  assert.ok(pwa.includes(needle), `pwa.js must implement ${needle}`);
}
assert.match(pwa, /lang === "ur" \? "rtl" : "ltr"/, 'pwa.js must mirror Urdu RTL direction');
assert.doesNotMatch(pwa, FORBIDDEN_BRAND, 'pwa.js must not mention third-party marketplaces');

const pwaCss = read('pwa.css');
assert.ok(pwaCss.includes('.em-pwa-banner'), 'pwa.css must style the install banner');
assert.ok(pwaCss.includes('html[dir="rtl"] .em-pwa-banner'), 'pwa.css must mirror the banner for Urdu RTL');
assert.ok(pwaCss.includes('prefers-reduced-motion: reduce'), 'pwa.css must respect reduced motion');
assert.doesNotMatch(pwaCss, FORBIDDEN_BRAND, 'pwa.css must not mention third-party marketplaces');

// Execute pwa.js in a sandbox to verify SW registration and the 7-day snooze.
const storeMap = new Map();
const storage = {
  getItem: (key) => (storeMap.has(key) ? storeMap.get(key) : null),
  setItem: (key, value) => storeMap.set(key, String(value)),
  removeItem: (key) => storeMap.delete(key)
};
const registered = [];
const winMock = {
  location: { protocol: 'https:', pathname: '/index.html' },
  isSecureContext: true,
  localStorage: storage,
  addEventListener() {}
};
const docMock = {
  readyState: 'complete',
  body: null,
  documentElement: { setAttribute() {} },
  addEventListener() {},
  createElement() {
    return {
      className: '',
      setAttribute() {},
      appendChild() {},
      addEventListener() {},
      querySelector() { return null; }
    };
  }
};
vm.runInNewContext(pwa, {
  window: winMock,
  document: docMock,
  navigator: {
    serviceWorker: {
      register(script, options) {
        registered.push({ script, options });
        return Promise.resolve({});
      }
    }
  },
  localStorage: storage,
  console
});
assert.equal(registered.length, 1, 'pwa.js must register the service worker once');
assert.equal(registered[0].script, 'sw.js', 'pwa.js must register sw.js');
assert.ok(winMock.EM_PWA, 'pwa.js must expose window.EM_PWA');
assert.equal(winMock.EM_PWA.SNOOZE_KEY, 'electromart_pwa_install_snooze_v1');
assert.equal(winMock.EM_PWA.DISMISS_MS, 7 * 24 * 60 * 60 * 1000);
assert.equal(winMock.EM_PWA.isSnoozed(), false, 'fresh visitors must not be snoozed');
winMock.EM_PWA.snooze();
const snoozedUntil = Number(storeMap.get('electromart_pwa_install_snooze_v1'));
assert.ok(snoozedUntil > Date.now(), 'snooze must persist a future timestamp');
assert.equal(winMock.EM_PWA.isSnoozed(), true, 'a snoozed visitor must be suppressed');
console.log('  [PASS] PWA client registration, install prompt suppression and styling verified.');

/* --------------------------------------------------------------------------
   4. Offline fallback shell metadata, scripts and branding
   -------------------------------------------------------------------------- */
const offline = read('offline.html');
const offlineHead = headOf(offline);
assert.ok(offlineHead, 'offline.html must have a complete <head>');
assert.match(offlineHead, /<title>[^<]*ElectroMart[^<]*<\/title>/i);
assert.match(offlineHead, /<meta[^>]+name="description"[^>]+content="[^"]{40,}"/i);
assert.match(offlineHead, /<link[^>]+rel="canonical"[^>]+href="https:\/\/electromart\.in\/offline\.html"/i);
assert.match(offlineHead, /<meta[^>]+name="robots"[^>]+content="index, follow/i);
assert.match(offlineHead, /rel="manifest"\s+href="manifest\.webmanifest"/);
assert.match(offlineHead, /property="og:title"/);
assert.match(offlineHead, /property="og:description"/);
assert.match(offlineHead, /property="og:url"[^>]+content="https:\/\/electromart\.in\/offline\.html"/);
assert.match(offlineHead, /name="twitter:card"/);
for (const key of [
  'pwa_offline_title',
  'pwa_offline_desc',
  'pwa_offline_retry',
  'pwa_offline_home',
  'pwa_offline_deals',
  'pwa_offline_orders',
  'pwa_offline_cart',
  'pwa_offline_help'
]) {
  assert.ok(offline.includes(`data-i18n="${key}"`), `offline.html must localize ${key}`);
}
assert.ok(offline.includes('id="emOfflineRetry"'), 'offline.html must expose the retry button');
assert.match(offline, /emOfflineRetry[\s\S]*?location\.reload\(\)/, 'offline retry must reload the page');
assert.ok(offline.includes('src="translations.js"'), 'offline.html must load translations.js');
assert.ok(offline.includes('src="universal-i18n-bus.js"'), 'offline.html must load the i18n bus');
assert.ok(offline.indexOf('src="translations.js"') < offline.indexOf('src="footer.js"'), 'translations.js must precede footer.js');
assert.match(offline, /<script\s+src="pwa\.js\?v=20261218a"\s+defer><\/script>/, 'offline.html must load deferred pwa.js');
assert.ok(offline.includes('<footer class="site-footer">'), 'offline.html must keep the universal footer mount');
assert.ok(offline.includes('"@type": "WebPage"'), 'offline.html must declare WebPage JSON-LD');
assert.ok(visibleText(offline).includes('ElectroMart'), 'offline.html must be visibly ElectroMart-branded');
assert.doesNotMatch(visibleText(offline), FORBIDDEN_BRAND, 'offline.html visible text must be ElectroMart-only');
console.log('  [PASS] Offline fallback shell metadata, scripts and branding verified.');

/* --------------------------------------------------------------------------
   5. Every full storefront document wires the PWA shell
   -------------------------------------------------------------------------- */
assert.ok(DOCUMENTS.length >= 93, `expected at least 93 full HTML documents, saw ${DOCUMENTS.length}`);
for (const file of DOCUMENTS) {
  const html = read(file);
  const head = headOf(html);
  assert.ok(head, `${file} must ship a complete <head>`);
  assert.match(head, /rel="manifest"\s+href="manifest\.webmanifest"/, `${file} must link the manifest in <head>`);
  assert.match(head, /<meta[^>]+name="theme-color"[^>]+content="#0f172a"/i, `${file} must declare theme-color #0f172a`);
  assert.match(head, /<link[^>]+rel="apple-touch-icon"[^>]+href="icons\/icon-192\.png"/i, `${file} must declare the Apple touch icon`);
  assert.match(head, /<link[^>]+rel="stylesheet"[^>]+href="pwa\.css\?v=20261218a"/, `${file} must load versioned pwa.css in <head>`);
  assert.match(html, /<script\s+src="pwa\.js\?v=20261218a"\s+defer><\/script>/, `${file} must load deferred pwa.js`);
  assert.ok(html.indexOf('pwa.js?v=20261218a') < html.indexOf('</body>'), `${file} must place pwa.js before </body>`);

  // Technical SEO baseline stays complete on every document.
  assert.equal((head.match(/<link[^>]+rel="canonical"/gi) || []).length, 1, `${file} must declare exactly one canonical`);
  assert.match(head, /<meta[^>]+name="description"[^>]+content="[^"]{40,}"/i, `${file} must declare a descriptive meta description`);
  assert.match(head, /<meta[^>]+name="robots"[^>]+content="[^"]+"/i, `${file} must declare a robots directive`);
  assert.match(head, /property="og:title"/, `${file} must declare og:title`);
  assert.match(head, /property="og:type"/, `${file} must declare og:type`);
  assert.match(head, /property="og:url"/, `${file} must declare og:url`);
  assert.match(head, /property="og:image"/, `${file} must declare og:image`);
  assert.match(head, /(?:name|property)="twitter:card"/i, `${file} must declare a Twitter card`);
}
console.log(`  [PASS] All ${DOCUMENTS.length} storefront documents wire manifest, PWA assets and SEO metadata.`);

/* --------------------------------------------------------------------------
   6. Structured data & JSON-LD contracts
   -------------------------------------------------------------------------- */
const indexJsonLd = [...read('index.html').matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)]
  .map((match) => JSON.parse(match[1]));
const organization = indexJsonLd.find((block) => block['@type'] === 'Organization');
const website = indexJsonLd.find((block) => block['@type'] === 'WebSite');
assert.ok(organization, 'index.html must declare Organization JSON-LD');
assert.ok(website, 'index.html must declare WebSite JSON-LD');
assert.equal(organization.name, 'ElectroMart');
assert.equal(website.name, 'ElectroMart');
const searchAction = website.potentialAction;
assert.equal(searchAction && searchAction['@type'], 'SearchAction');
assert.equal(searchAction.target && searchAction.target.urlTemplate, `${SITE}/products.html?search={search_term_string}`);
assert.equal(searchAction['query-input'], 'required name=search_term_string');

const pdpSource = read('product-detail.js');
for (const needle of [
  'function applyProductSeo',
  'function buildProductSeoPayload',
  'applyProductSeo(product)',
  '"@type": "Product"',
  '"@type": "Offer"',
  '"@type": "BreadcrumbList"',
  'priceCurrency: "INR"',
  'https://schema.org/InStock',
  'https://schema.org/OutOfStock',
  'pdpProductJsonLd',
  'pdpBreadcrumbJsonLd'
]) {
  assert.ok(pdpSource.includes(needle), `product-detail.js must implement dynamic SEO token: ${needle}`);
}

const BREADCRUMB_PAGES = [
  'computers.html', 'laptops.html', 'printers.html', 'desktops.html', 'laptop.html',
  'gaming.html', 'products.html', 'catalogs.html', 'brands.html', 'best-sellers.html',
  'todays-deals.html', 'coupons.html', 'renewed.html', 'smarthome.html',
  'barebone-desktop.html', 'branded-desktop.html', 'cabinet.html', 'cabinet-fan.html',
  'cpu-fan.html', 'cpu-processor.html', 'desktop-ram-memory.html', 'graphics-card-gpu.html',
  'motherboard.html', 'power-supply-smps.html', 'printer.html', 'ups-ups-batteries.html'
];

let jsonLdBlocks = 0;
for (const file of HTML_FILES) {
  const html = read(file);
  for (const match of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    jsonLdBlocks += 1;
    let parsed;
    assert.doesNotThrow(() => {
      parsed = JSON.parse(match[1]);
    }, `${file} ships invalid JSON-LD`);
    assert.equal(parsed['@context'], 'https://schema.org', `${file} JSON-LD must use schema.org`);
    assert.ok(parsed['@type'], `${file} JSON-LD must declare @type`);
  }
}
assert.ok(jsonLdBlocks >= 30, `expected JSON-LD blocks across SEO surfaces, saw ${jsonLdBlocks}`);

let breadcrumbCount = 0;
for (const file of BREADCRUMB_PAGES) {
  const html = read(file);
  const blocks = [...html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => JSON.parse(match[1]))
    .filter((block) => block['@type'] === 'BreadcrumbList');
  assert.equal(blocks.length, 1, `${file} must ship exactly one static BreadcrumbList`);
  const breadcrumb = blocks[0];
  assert.equal(breadcrumb['@context'], 'https://schema.org');
  const items = breadcrumb.itemListElement;
  assert.ok(Array.isArray(items) && items.length >= 2, `${file} BreadcrumbList must have at least two items`);
  const canonical = /<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i.exec(headOf(html));
  assert.ok(canonical, `${file} must declare a canonical URL`);
  items.forEach((item, index) => {
    assert.equal(item['@type'], 'ListItem', `${file} breadcrumb item must be a ListItem`);
    assert.equal(item.position, index + 1, `${file} breadcrumb positions must be sequential`);
    assert.ok(typeof item.name === 'string' && item.name.trim().length > 0, `${file} breadcrumb item needs a name`);
    assert.match(String(item.item || ''), /^https:\/\/electromart\.in\//, `${file} breadcrumb item must be absolute`);
  });
  assert.equal(items[0].name, 'Home', `${file} breadcrumb must start at Home`);
  assert.equal(items[items.length - 1].item, canonical[1], `${file} breadcrumb must end at its canonical URL`);
  breadcrumbCount += 1;
}
assert.equal(breadcrumbCount, BREADCRUMB_PAGES.length, 'all expected department/category pages must have breadcrumbs');
console.log('  [PASS] Organization/WebSite, live Product/Offer and static BreadcrumbList JSON-LD verified.');

/* --------------------------------------------------------------------------
   7. robots.txt and sitemap.xml purity
   -------------------------------------------------------------------------- */
const robots = read('robots.txt');
assert.match(robots, /^User-agent: \*/m, 'robots.txt must declare a wildcard user-agent');
assert.match(robots, /^Allow: \/$/m, 'robots.txt must allow the public storefront');
for (const blocked of ['/admin', '/checkout', '/account', '/cart', '/api/', '/backend/', '/qa-']) {
  assert.ok(robots.includes(`Disallow: ${blocked}`), `robots.txt must disallow ${blocked}`);
}
assert.match(robots, /^Sitemap: https:\/\/electromart\.in\/sitemap\.xml$/m, 'robots.txt must point to the canonical sitemap');
assert.doesNotMatch(robots, /localhost|127\.0\.0\.1/i, 'robots.txt must not leak local origins');
assert.doesNotMatch(robots, FORBIDDEN_BRAND, 'robots.txt must be ElectroMart-only');

const sitemap = read('sitemap.xml');
assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
assert.match(sitemap, /<loc>https:\/\/electromart\.in\/<\/loc>/);
for (const url of ['products.html', 'computers.html', 'laptops.html', 'printers.html', 'todays-deals.html']) {
  assert.ok(sitemap.includes(`<loc>${SITE}/${url}</loc>`), `sitemap must include ${url}`);
}
assert.ok(sitemap.includes('<loc>https://electromart.in/product-detail.html?id='), 'sitemap must include product URLs');
assert.doesNotMatch(sitemap, /localhost|127\.0\.0\.1/i, 'sitemap must not leak local origins');
assert.doesNotMatch(sitemap, FORBIDDEN_BRAND, 'sitemap must be ElectroMart-only');
console.log('  [PASS] robots.txt and sitemap.xml purity verified.');

/* --------------------------------------------------------------------------
   8. Frontend performance: images, fetchpriority and deferred scripts
   -------------------------------------------------------------------------- */
let imageCount = 0;
for (const file of HTML_FILES) {
  const html = read(file);
  for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    imageCount += 1;
    const loading = /loading="([^"]+)"/i.exec(tag);
    const decoding = /decoding="([^"]+)"/i.exec(tag);
    assert.ok(loading && /^(lazy|eager)$/i.test(loading[1]), `${file} image must declare loading="lazy|eager"`);
    assert.ok(decoding && decoding[1].toLowerCase() === 'async', `${file} image must decode asynchronously`);
    assert.match(tag, /\balt="/i, `${file} image must keep alt text`);
    if (/loading="eager"/i.test(tag)) {
      const isHero = file === 'index.html' && /[?&]w=1600/i.test(tag);
      assert.ok(isHero || /fetchpriority="high"/i.test(tag), `${file} eager image must be hero/LCP with fetchpriority="high"`);
    }
  }
}
assert.ok(imageCount >= 60, `expected storefront imagery, saw ${imageCount}`);
const homeHeroes = [...read('index.html').matchAll(/<img\b[^>]*w=1600[^>]*>/gi)].map((m) => m[0]);
assert.ok(homeHeroes.length >= 3, 'index.html must keep the three hero banners');
assert.match(homeHeroes[0], /fetchpriority="high"/i, 'first homepage hero must carry fetchpriority="high"');

const DEFERRED_SCRIPTS = [
  'pwa.js',
  'recommendations.js',
  'cart.js',
  'checkout.js',
  'orders.js',
  'wishlist.js',
  'products.js',
  'loyalty.js',
  'todays-deals.js',
  'emi.js',
  'subscriptions.js'
];
let deferredChecked = 0;
for (const file of DOCUMENTS) {
  const html = read(file);
  for (const match of html.matchAll(/<script\b[^>]*src="([^"]+)"[^>]*>/gi)) {
    const tag = match[0];
    const src = match[1].split('?')[0];
    if (!DEFERRED_SCRIPTS.includes(src)) continue;
    // Skip the protected legacy exact tag if any page still needs it sync.
    if (src === 'wishlist.js' && tag === '<script src="wishlist.js"></script>') continue;
    deferredChecked += 1;
    assert.match(tag, /\bdefer\b/i, `${file} must defer non-critical script ${src}`);
  }
}
assert.ok(deferredChecked >= 20, `expected deferred non-critical script tags, saw ${deferredChecked}`);
// Preserve the exact protected tags previous phases rely on.
assert.ok(read('index.html').includes('<script src="footer.js"></script>'), 'Protected exact footer.js script tag must stay intact');
assert.ok(read('product-detail.html').includes('<script src="renewed.js"></script>'), 'Protected exact renewed.js script tag must stay intact');
console.log(`  [PASS] ${imageCount} images keep lazy/async/high-priority rules and ${deferredChecked} non-critical scripts are deferred.`);

/* --------------------------------------------------------------------------
   9. 11-language final QA: key coverage, RTL/LTR, dictionary & brand purity
   -------------------------------------------------------------------------- */
const translationsSrc = read('translations.js');
const win = { location: { pathname: '/index.html' } };
const doc = {
  readyState: 'complete',
  documentElement: { lang: 'en', setAttribute() {} },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  getElementById() { return null; },
  addEventListener() {}
};
vm.runInNewContext(translationsSrc, {
  window: win,
  document: doc,
  localStorage: { getItem: () => 'en', setItem() {} },
  console
});
const dictionaries = win.EM_TRANSLATIONS;
assert.ok(dictionaries && typeof dictionaries === 'object', 'translations.js must expose EM_TRANSLATIONS');
for (const lang of LANGS) {
  assert.ok(dictionaries[lang] && typeof dictionaries[lang] === 'object', `missing translation dictionary for ${lang}`);
}

const PWA_KEYS = [
  'pwa_install_title', 'pwa_install_desc', 'pwa_install_btn',
  'pwa_install_dismiss', 'pwa_install_close_aria'
];
const OFFLINE_KEYS = [
  'pwa_offline_title', 'pwa_offline_desc', 'pwa_offline_retry', 'pwa_offline_home',
  'pwa_offline_deals', 'pwa_offline_orders', 'pwa_offline_cart', 'pwa_offline_help'
];

const htmlKeySet = new Set();
for (const file of HTML_FILES) {
  const html = read(file);
  for (const match of html.matchAll(/data-i18n(?:-[a-z-]+)?="([^"]+)"/gi)) {
    if (match[1].trim()) htmlKeySet.add(match[1].trim());
  }
}
const requiredKeys = new Set(htmlKeySet);
for (const lang of LANGS) {
  for (const key of Object.keys(dictionaries[lang])) requiredKeys.add(key);
}
for (const key of [...PWA_KEYS, ...OFFLINE_KEYS]) requiredKeys.add(key);
assert.ok(requiredKeys.size >= 3300, `expected full i18n key universe, saw ${requiredKeys.size}`);
assert.ok(htmlKeySet.size >= 2000, `expected HTML data-i18n coverage, saw ${htmlKeySet.size}`);

const EN_ALLOW_SAME_AS_KEY = new Set(['of', 'products', 'claimed']);
let checkedValues = 0;
for (const lang of LANGS) {
  const dict = dictionaries[lang];
  for (const key of requiredKeys) {
    const value = dict[key];
    assert.equal(typeof value, 'string', `${lang}.${key} must be a translated string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    assert.ok(!/^(undefined|null)$/i.test(value.trim()), `${lang}.${key} must not leak ${value}`);
    if (value === key && !(lang === 'en' && EN_ALLOW_SAME_AS_KEY.has(key))) {
      assert.fail(`${lang}.${key} leaks the raw key as its value`);
    }
    assert.doesNotMatch(value, FORBIDDEN_BRAND, `${lang}.${key} must not mention third-party marketplaces`);
    checkedValues += 1;
  }
  for (const key of [...PWA_KEYS, ...OFFLINE_KEYS]) {
    assert.ok(key in dict, `${lang} must include Phase 96 key ${key}`);
  }
}
// A few spot checks that the final QA block really landed in non-Latin scripts.
assert.match(dictionaries.hi.pwa_install_title, /[\u0900-\u097F]/, 'Hindi PWA install title must be Devanagari');
assert.match(dictionaries.ta.pwa_offline_title, /[\u0B80-\u0BFF]/, 'Tamil offline title must be Tamil script');
assert.match(dictionaries.ur.pwa_install_title, /[\u0600-\u06FF]/, 'Urdu PWA install title must be Urdu script');
assert.match(dictionaries.gu.pwa_install_title, /[\u0A80-\u0AFF]/, 'Gujarati PWA install title must be Gujarati script');

// Direction contract: pre-paint bootstrap plus runtime toggle handle all 11.
const bootstrap = read('i18n-direction-bootstrap.js');
for (const lang of LANGS) {
  assert.ok(bootstrap.includes(`"${lang}"`), `direction bootstrap must know ${lang}`);
}
assert.match(bootstrap, /lang === "ur" \? "rtl" : "ltr"/, 'bootstrap must map Urdu to rtl and the other ten to ltr');
assert.ok(bootstrap.includes('electromart_lang_v1') && bootstrap.includes('electromart_lang'), 'bootstrap must read both canonical language keys');

console.log(`  [PASS] All 11 languages cover ${requiredKeys.size} keys each (${checkedValues} values checked) with zero missing/raw keys; Urdu RTL + 10 LTR verified.`);
console.log('  [PASS] Phase 96 brand purity verified: ElectroMart-only customer copy and translations.');

console.log('======================================================================');
console.log('✓ ALL PHASE 96 PERFORMANCE, SEO, PWA & 11-LANGUAGE QA CHECKS PASSED');
console.log('======================================================================');
