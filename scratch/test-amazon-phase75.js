/* ==========================================================================
   ElectroMart — Phase 75 SEO, dynamic sitemap, robots and JSON-LD contracts
   --------------------------------------------------------------------------
   Browser-facing half of Phase 75:

     1. Every full HTML document declares exactly one canonical URL, meta
        description, robots directive, OpenGraph set (type/title/description/
        url/image) and a Twitter card.
     2. Private surfaces (admin, checkout, account, cart, auth, QA fixtures)
        are noindex; public storefront pages are index,follow.
     3. index.html ships valid Organization + WebSite (SearchAction) JSON-LD
        and every JSON-LD block in the repo parses as strict JSON.
     4. product-detail.html rewrites canonical/meta/OG/Twitter and emits Product
        + BreadcrumbList JSON-LD from the live product payload (INR offers,
        availability, aggregateRating only when reviews exist).
     5. The committed sitemap.xml covers every indexable catalogue product and
        robots.txt keeps the required crawl contract.
   ========================================================================== */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));

console.log('======================================================================');
console.log('=== Phase 75 — SEO, Sitemap, Robots & Structured Data ================');
console.log('======================================================================');

const SITE = 'https://electromart.in';
const HTML_FILES = fs.readdirSync(root).filter((file) => file.endsWith('.html')).sort();
const PRIVATE_PAGES = new Set([
  'account.html', 'auth.html', 'cart.html', 'checkout.html', 'orders.html',
  'tracking.html', 'thank-you.html', 'invoice.html', 'wishlist.html',
  'registry.html', 'language-settings.html', 'login.html', 'register.html',
  'forgot-password.html', 'compare.html', 'review.html', 'product.html'
]);

function headOf(html) {
  const match = /<head[\s>][\s\S]*?<\/head>/i.exec(html);
  return match ? match[0] : '';
}

function firstMatch(source, regex) {
  const match = regex.exec(source);
  return match ? match[1] : null;
}

function countMatches(source, regex) {
  return (source.match(regex) || []).length;
}

/* --------------------------------------------------------------------------
   1 + 2. Static metadata on every document
   -------------------------------------------------------------------------- */
let documentCount = 0;
let publicCount = 0;
let privateCount = 0;
for (const file of HTML_FILES) {
  if (file === 'header.html') continue; // shared markup fragment, no <head>
  const html = read(file);
  const head = headOf(html);
  assert.ok(head, `${file} must ship a complete <head>`);
  documentCount += 1;

  const label = `${file}`;
  assert.equal(countMatches(head, /<title[\s>]/gi), 1, `${label} must declare exactly one <title>`);
  assert.equal(
    countMatches(head, /<meta[^>]+name=["']description["'][^>]*>/gi),
    1,
    `${label} must declare exactly one meta description`
  );
  assert.equal(countMatches(head, /<link[^>]+rel=["']canonical["'][^>]*>/gi), 1, `${label} must declare exactly one canonical`);
  assert.equal(countMatches(head, /<meta[^>]+name=["']robots["'][^>]*>/gi), 1, `${label} must declare exactly one robots directive`);
  assert.equal(countMatches(head, /property=["']og:title["']/gi), 1, `${label} must declare og:title`);
  assert.equal(countMatches(head, /property=["']og:description["']/gi), 1, `${label} must declare og:description`);
  assert.equal(countMatches(head, /property=["']og:type["']/gi), 1, `${label} must declare og:type`);
  assert.equal(countMatches(head, /property=["']og:url["']/gi), 1, `${label} must declare og:url`);
  assert.equal(countMatches(head, /property=["']og:image["']/gi), 1, `${label} must declare og:image`);
  assert.equal(countMatches(head, /(?:name|property)=["']twitter:card["']/gi), 1, `${label} must declare a Twitter card`);

  const description = firstMatch(head, /<meta[^>]+name=["']description["'][^>]*content="([^"]*)"/i);
  assert.ok(description && description.trim().length >= 40, `${label} meta description must be descriptive`);

  const canonical = firstMatch(head, /<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i);
  assert.ok(canonical && canonical.startsWith(`${SITE}/`), `${label} canonical must be an absolute ${SITE} URL`);

  const ogUrl = firstMatch(head, /property=["']og:url["'][^>]*content=["']([^"']+)["']/i);
  assert.equal(ogUrl, canonical, `${label} og:url must match the canonical URL`);

  const ogImage = firstMatch(head, /property=["']og:image["'][^>]*content=["']([^"']+)["']/i);
  assert.match(ogImage || '', /^https?:\/\//, `${label} og:image must be an absolute image URL`);

  const robots = firstMatch(head, /<meta[^>]+name=["']robots["'][^>]*content=["']([^"']+)["']/i) || '';
  const isPrivate = PRIVATE_PAGES.has(file) || /^admin/.test(file) || /^qa-/.test(file);
  if (isPrivate) {
    privateCount += 1;
    assert.match(robots, /noindex/i, `${label} is a private surface and must be noindex`);
  } else {
    publicCount += 1;
    assert.match(robots, /index/i, `${label} is a public page and must be indexable`);
    assert.doesNotMatch(robots, /noindex/i, `${label} must not be noindex`);
  }
}
assert.ok(documentCount >= 90, `expected the full storefront document set, saw ${documentCount}`);
assert.ok(publicCount >= 55, `expected many public pages, saw ${publicCount}`);
assert.ok(privateCount >= 15, `expected the private surfaces to be classified, saw ${privateCount}`);

/* --------------------------------------------------------------------------
   3. Structured data: every JSON-LD block must parse, index.html must expose
      Organization + WebSite (with a working SearchAction).
   -------------------------------------------------------------------------- */
const JSON_LD_BLOCK = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
let jsonLdBlocks = 0;
for (const file of HTML_FILES) {
  const html = read(file);
  for (const match of html.matchAll(JSON_LD_BLOCK)) {
    jsonLdBlocks += 1;
    let parsed;
    assert.doesNotThrow(() => {
      parsed = JSON.parse(match[1]);
    }, `${file} ships an invalid JSON-LD block`);
    assert.equal(parsed['@context'], 'https://schema.org', `${file} JSON-LD must use the schema.org context`);
    assert.ok(parsed['@type'], `${file} JSON-LD must declare @type`);
  }
}
assert.ok(jsonLdBlocks >= 2, 'at least the Organization and WebSite blocks must exist');

const indexJsonLd = [...read('index.html').matchAll(JSON_LD_BLOCK)].map((match) => JSON.parse(match[1]));
const organization = indexJsonLd.find((block) => block['@type'] === 'Organization');
const website = indexJsonLd.find((block) => block['@type'] === 'WebSite');
assert.ok(organization, 'index.html must declare Organization JSON-LD');
assert.ok(website, 'index.html must declare WebSite JSON-LD');
assert.equal(organization.name, 'ElectroMart');
assert.equal(organization.url, `${SITE}/`);
assert.match(String(organization.logo && organization.logo.url), /^https:\/\/electromart\.in\/.+\.svg$/, 'Organization logo must be the shipped ElectroMart logo');
assert.ok(exists('logo.svg'), 'logo.svg must exist for the Organization schema');
assert.equal(website.name, 'ElectroMart');
assert.equal(website.url, `${SITE}/`);
assert.equal(website.publisher && website.publisher['@id'], `${SITE}/#organization`);
const searchAction = website.potentialAction;
assert.equal(searchAction && searchAction['@type'], 'SearchAction');
assert.match(
  String(searchAction.target && searchAction.target.urlTemplate),
  /^https:\/\/electromart\.in\/products\.html\?search=\{search_term_string\}$/,
  'WebSite SearchAction must target the real storefront search URL'
);
assert.equal(searchAction['query-input'], 'required name=search_term_string');
for (const lang of ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu']) {
  assert.ok(
    Array.isArray(organization.contactPoint.availableLanguage)
      && organization.contactPoint.availableLanguage.includes(lang),
    `Organization schema must advertise the ${lang} support language`
  );
}

/* --------------------------------------------------------------------------
   4. Product-detail dynamic SEO + Product/BreadcrumbList JSON-LD
   -------------------------------------------------------------------------- */
const pdpSource = read('product-detail.js');
for (const needle of [
  'function applyProductSeo',
  'function buildProductSeoPayload',
  'upsertCanonicalLink',
  'upsertSeoMeta',
  'upsertJsonLdScript',
  'pdpProductJsonLd',
  'pdpBreadcrumbJsonLd',
  '"@type": "Product"',
  '"@type": "BreadcrumbList"',
  '"@type": "Offer"',
  'priceCurrency: "INR"',
  'aggregateRating',
  'https://schema.org/InStock',
  'https://schema.org/OutOfStock',
  'window.applyProductSeo = applyProductSeo',
  'applyProductSeo(product)'
]) {
  assert.ok(pdpSource.includes(needle), `product-detail.js must implement Phase 75 SEO: missing ${needle}`);
}

// Extract the pure builders and exercise them without a DOM.
const builderStart = pdpSource.indexOf('const SEO_SITE_ORIGIN');
const builderEnd = pdpSource.indexOf('function applyProductSeo');
assert.ok(builderStart > -1 && builderEnd > builderStart);
const builderBlock = pdpSource.slice(builderStart, builderEnd);
const buildProductSeoPayload = new Function(`${builderBlock}\nreturn buildProductSeoPayload;`)();
assert.equal(typeof buildProductSeoPayload, 'function');

const liveProduct = {
  id: '75-A&B',
  name: 'ElectroMart Aero 14',
  brand: 'ElectroMart',
  category: 'laptop',
  sku: 'EM-AERO-14',
  price: 74990,
  stock: 7,
  rating: 4.6,
  reviewCount: 128,
  image: 'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?w=900',
  description: '14-inch performance laptop with 32 GB RAM and 1 TB SSD.'
};
const seo = buildProductSeoPayload(liveProduct, 'ElectroMart Aero 14', liveProduct.description);
assert.equal(seo.canonical, `${SITE}/product-detail.html?id=75-A%26B`, 'canonical must encode the product id');
assert.equal(seo.productLd['@type'], 'Product');
assert.equal(seo.productLd.name, 'ElectroMart Aero 14');
assert.equal(seo.productLd.sku, 'EM-AERO-14');
assert.equal(seo.productLd.brand.name, 'ElectroMart');
assert.equal(seo.productLd.offers['@type'], 'Offer');
assert.equal(seo.productLd.offers.priceCurrency, 'INR');
assert.equal(seo.productLd.offers.price, 74990);
assert.equal(seo.productLd.offers.availability, 'https://schema.org/InStock');
assert.equal(seo.productLd.offers.url, seo.canonical);
assert.equal(seo.productLd.aggregateRating['@type'], 'AggregateRating');
assert.equal(seo.productLd.aggregateRating.reviewCount, 128);
assert.equal(seo.productLd.image[0], liveProduct.image);
assert.equal(seo.breadcrumbLd['@type'], 'BreadcrumbList');
assert.equal(seo.breadcrumbLd.itemListElement.length, 3);
assert.deepEqual(
  seo.breadcrumbLd.itemListElement.map((item) => item.position),
  [1, 2, 3]
);

const outOfStock = buildProductSeoPayload(
  { id: '75-out', name: 'ElectroMart Reserved', price: 999, stock: 0, image: 'product-placeholder.svg' },
  'ElectroMart Reserved',
  ''
);
assert.equal(outOfStock.productLd.offers.availability, 'https://schema.org/OutOfStock');
assert.equal(outOfStock.productLd.aggregateRating, undefined, 'no reviews must mean no aggregateRating');
assert.equal(outOfStock.productLd.image[0], `${SITE}/product-placeholder.svg`, 'relative images must resolve against the store origin');

/* --------------------------------------------------------------------------
   5. Sitemap + robots crawl contract
   -------------------------------------------------------------------------- */
assert.ok(exists('backend/src/lib/seoCatalog.js'), 'seoCatalog.js must exist');
assert.ok(exists('backend/src/routes/seoRoutes.js'), 'seoRoutes.js must exist');
assert.ok(exists('backend/tests/phase75-seo.test.js'), 'phase75 backend tests must exist');

const serverSource = read('backend/src/server.js');
const seoMount = serverSource.indexOf('app.use(seoRoutes)');
const apiMount = serverSource.indexOf('app.use("/api/auth"');
const fallback = serverSource.indexOf('Route not found');
assert.ok(seoMount > -1, 'server.js must mount the SEO routes');
assert.ok(seoMount < apiMount && seoMount < fallback, 'SEO routes must answer before the API and 404 handler');

const sitemapXml = read('sitemap.xml');
assert.match(sitemapXml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
assert.match(sitemapXml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
assert.match(sitemapXml, /<\/urlset>\s*$/);
assert.doesNotMatch(sitemapXml, /&(?!amp;|lt;|gt;|quot;|apos;|#\d+;)/, 'sitemap must escape XML entities');

const sitemapUrls = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
const sitemapUrlSet = new Set(sitemapUrls);
assert.equal(sitemapUrlSet.size, sitemapUrls.length, 'sitemap URLs must be unique');
for (const required of ['/', '/products.html', '/laptop.html', '/printers.html', '/gaming.html', '/renewed.html', '/showroom.html', '/customer-media.html', '/buy-again.html', '/warranty.html', '/terms.html']) {
  assert.ok(sitemapUrlSet.has(`${SITE}${required}`), `sitemap must list ${required}`);
}
const urlBlocks = sitemapXml.match(/<url>[\s\S]*?<\/url>/g) || [];
assert.equal(urlBlocks.length, sitemapUrls.length);
for (const block of urlBlocks) {
  assert.match(block, /<loc>https:\/\/electromart\.in\/[^<]*<\/loc>/, 'every sitemap entry needs an absolute ElectroMart URL');
  assert.match(block, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  assert.match(block, /<changefreq>(always|hourly|daily|weekly|monthly|yearly|never)<\/changefreq>/);
  assert.match(block, /<priority>(1\.0|0\.[0-9])<\/priority>/);
}

// Cross-check against the real catalogue (read-only): every indexable product is
// present and no draft/inactive/deleted product leaks in.
const snapshot = JSON.parse(read('backend/src/data/db.json'));
const catalogue = Array.isArray(snapshot.products) ? snapshot.products : [];
const hiddenStatuses = new Set(['draft', 'inactive', 'deleted', 'archived', 'trash']);
const indexable = catalogue.filter((product) => product && product.id != null && !hiddenStatuses.has(String(product.status || 'active').toLowerCase()));
const hidden = catalogue.filter((product) => product && product.id != null && hiddenStatuses.has(String(product.status || 'active').toLowerCase()));
assert.ok(indexable.length >= 700, `expected the full catalogue, saw ${indexable.length}`);
for (const product of indexable) {
  assert.ok(
    sitemapUrlSet.has(`${SITE}/product-detail.html?id=${encodeURIComponent(String(product.id))}`),
    `sitemap must list indexable product ${product.id}`
  );
}
for (const product of hidden) {
  assert.equal(
    sitemapUrlSet.has(`${SITE}/product-detail.html?id=${encodeURIComponent(String(product.id))}`),
    false,
    `sitemap must not list ${product.status} product ${product.id}`
  );
}

const robots = read('robots.txt');
assert.match(robots, /^# ElectroMart robots\.txt/);
const robotsLines = robots.split(/\r?\n/);
assert.ok(robotsLines.includes('User-agent: *'));
assert.ok(robotsLines.includes('Allow: /'));
for (const blocked of ['/admin', '/seller', '/checkout', '/account', '/api/']) {
  assert.ok(robotsLines.includes(`Disallow: ${blocked}`), `robots.txt must disallow ${blocked}`);
}
assert.ok(robotsLines.includes(`Sitemap: ${SITE}/sitemap.xml`), 'robots.txt must point at the canonical sitemap');

/* --------------------------------------------------------------------------
   6. Documentation + pure ElectroMart branding
   -------------------------------------------------------------------------- */
const goLive = read('GO_LIVE_CHECKLIST.md');
assert.match(goLive, /## 14\. SEO & Search Console Verification/, 'GO_LIVE_CHECKLIST.md must document the SEO section');
for (const needle of ['sitemap.xml', 'robots.txt', 'JSON-LD', 'Search Console', 'canonical']) {
  assert.ok(goLive.includes(needle), `GO_LIVE_CHECKLIST.md SEO section must mention ${needle}`);
}

const FORBIDDEN_BRAND = /\b(amazon|flipkart|walmart|snapdeal|meesho)\b/i;
for (const file of ['index.html', 'product-detail.html', 'products.html']) {
  const visibleText = read(file)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  assert.equal(FORBIDDEN_BRAND.test(visibleText), false, `${file} must stay 100% pure ElectroMart`);
}
for (const file of ['sitemap.xml', 'robots.txt', 'logo.svg']) {
  assert.equal(FORBIDDEN_BRAND.test(read(file)), false, `${file} must stay 100% pure ElectroMart`);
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
for (const lang of ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu']) {
  assert.ok(translations[lang], `translations must include ${lang}`);
  for (const [key, value] of Object.entries(translations[lang])) {
    if (typeof value !== 'string') continue;
    assert.equal(FORBIDDEN_BRAND.test(value), false, `translation ${lang}.${key} must stay pure ElectroMart`);
  }
}

console.log(`✓ Phase 75: ${documentCount} documents carry canonical + description + OG/Twitter (${publicCount} public, ${privateCount} noindex),`);
console.log(`  ${sitemapUrls.length} sitemap URLs cover ${indexable.length} indexable products, robots.txt blocks private surfaces,`);
console.log('  index ships Organization/WebSite JSON-LD and product-detail emits Product + BreadcrumbList in INR.');
