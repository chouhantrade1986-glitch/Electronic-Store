const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));

console.log('======================================================================');
console.log('=== Phase 65 — Commerce E2E Audit & Non-Image CLS Stability ==========');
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

// ---------------------------------------------------------------------------
// 1. Pre-paint language direction: the storefront must know its direction
//    before the first stylesheet-dependent layout is committed.
// ---------------------------------------------------------------------------
assert.ok(exists('i18n-direction-bootstrap.js'), 'i18n-direction-bootstrap.js must exist');
const bootstrap = read('i18n-direction-bootstrap.js');
assert.ok(bootstrap.includes('electromart_lang_v1'), 'the bootstrap must read the canonical language key');
assert.ok(bootstrap.includes('electromart_lang'), 'the bootstrap must fall back to the legacy language key');
assert.match(bootstrap, /\[\s*"en"\s*,\s*"hi"/, 'the bootstrap must enumerate the 11 supported languages');
for (const direction of ['"rtl"', '"ltr"']) {
  assert.ok(bootstrap.includes(direction), `the bootstrap must be able to apply ${direction}`);
}
assert.match(
  bootstrap,
  /document\.documentElement/,
  'the bootstrap must write the direction onto <html>'
);

for (const page of CORE_PAGES) {
  const html = read(page);
  const tagIndex = html.indexOf('i18n-direction-bootstrap.js');
  assert.ok(tagIndex !== -1, `${page} must load the pre-paint direction bootstrap`);
  const headClose = html.indexOf('</head>');
  assert.ok(tagIndex < headClose, `${page} must load the bootstrap inside <head>, before first paint`);
  const translationsTag = html.search(/<script[^>]+src="translations\.js/i);
  assert.ok(translationsTag > headClose, `${page} must keep translations.js in the canonical end-of-body position`);
}

for (const page of ['invoice.html', 'thank-you.html']) {
  const html = read(page);
  const tagIndex = html.indexOf('i18n-direction-bootstrap.js');
  assert.ok(tagIndex !== -1, `${page} (commerce journey) must load the pre-paint direction bootstrap`);
  assert.ok(tagIndex < html.indexOf('</head>'), `${page} must load the bootstrap inside <head>`);
}

// ---------------------------------------------------------------------------
// 2. Reserved boxes: header, hero carousel, hero copy and the quick-link rail
//    keep their height so injected header markup, translated copy and slide
//    changes cannot move the rest of the page.
// ---------------------------------------------------------------------------
const theme = read('amazon-theme.css');
const inline = read('index-inline.css');
assert.match(theme, /#headerContainer\s*\{[^}]*min-height:\s*117px/, 'amazon-theme.css must reserve the 117px header height');
assert.match(theme, /\.hero-carousel\s*\{[^}]*min-height:\s*520px/, 'amazon-theme.css must reserve the 520px hero stage');
assert.match(theme, /\.hero-slide\s*\{[^}]*min-height:\s*440px/, 'amazon-theme.css must keep every hero slide reserved');
assert.match(theme, /\.category-quick-links\s*\{[^}]*min-height:\s*36px/, 'amazon-theme.css must reserve the quick-link rail');

assert.match(inline, /#headerContainer\s*\{[^}]*min-height:\s*117px/, 'index-inline.css must reserve the header height');
assert.match(inline, /\.hero-carousel\s*\{[^}]*min-height:\s*520px/, 'index-inline.css must reserve the hero stage');
assert.match(inline, /\.hero-slide,\s*[\r\n]+\.hero-slide\.active\s*\{[^}]*min-height:\s*520px/, 'index-inline.css must reserve equal hero slide heights');
assert.match(inline, /\.hero-content\s*\{[^}]*min-height:\s*325px/, 'index-inline.css must reserve the hero copy block');
assert.match(inline, /\.hero-content h1\s*\{[^}]*min-height:\s*2\.2em/, 'index-inline.css must reserve headline lines');
assert.match(inline, /\.hero-content p\s*\{[^}]*min-height:\s*2\.8em/, 'index-inline.css must reserve subtitle lines');
assert.match(inline, /\.category-quick-links\s*\{[^}]*min-height:\s*36px/, 'index-inline.css must reserve the quick-link rail');
assert.match(
  inline,
  /@media \(max-width: 900px\)\s*\{[\s\S]*?#headerContainer\s*\{[^}]*min-height:\s*92px/,
  'index-inline.css must reserve the 92px mobile header'
);
assert.match(
  inline,
  /@media \(max-width: 900px\)\s*\{[\s\S]*?min-height:\s*500px/,
  'index-inline.css must reserve the mobile hero stage'
);
assert.match(
  inline,
  /\.index-inline-style-050\s*\{[^}]*height:\s*210px/,
  'index-inline.css must pin the ElectroMart Plus promo image height'
);

// ---------------------------------------------------------------------------
// 3. Direction changes restart the document instead of mirroring it in place.
// ---------------------------------------------------------------------------
const translations = read('translations.js');
assert.ok(
  translations.includes('applyEarlyLanguageDirection'),
  'translations.js must keep the early direction guard for pages without the head bootstrap'
);
assert.ok(
  translations.includes('electromart_direction_reload_v1'),
  'translations.js must mark direction restarts so they can never loop'
);
assert.match(
  translations,
  /currentDir\s*!==\s*targetDir/,
  'translations.js must detect a real LTR <-> RTL change before reloading'
);
assert.match(
  translations,
  /persistedLang\s*===\s*selectedLang/,
  'only a persisted language choice may restart the document (preview stays live)'
);
assert.ok(
  translations.includes('window.location.reload()'),
  'a direction change must restart the document so the pre-paint bootstrap wins'
);
assert.ok(
  translations.indexOf('window.location.reload()') < translations.indexOf('document.querySelectorAll("[data-i18n]")'),
  'the direction restart must happen before any translated text is written'
);

// The runtime language switchers must not flip `dir` before the guard runs.
const bus = read('universal-i18n-bus.js');
assert.ok(bus.includes('documentElement.dir'), 'universal-i18n-bus.js must still expose a document direction path');
const busApply = bus.indexOf('window.applyFullPageTranslation(lang)');
const busFallbackDir = bus.indexOf('document.documentElement.dir = lang === "ur"');
assert.ok(busApply !== -1, 'the language flyout must route through applyFullPageTranslation');
assert.ok(busFallbackDir > busApply, 'the bus must only set dir itself in the no-translator fallback');

const script = read('script.js');
const supportedLanguages = script.match(/const EM_SUPPORTED_LANGUAGES = \[[^\]]*\];/);
assert.ok(supportedLanguages, 'script.js must declare EM_SUPPORTED_LANGUAGES');
const languagePreference = script.slice(
  script.indexOf('function loadLanguagePreference'),
  script.indexOf('function loadLanguagePreference') + 2600
);
assert.ok(
  languagePreference.includes('EM_SUPPORTED_LANGUAGES'),
  'loadLanguagePreference must validate against EM_SUPPORTED_LANGUAGES'
);
for (const code of ['"en"', '"hi"', '"ta"', '"te"', '"kn"', '"ml"', '"bn"', '"mr"', '"ur"', '"pa"', '"gu"']) {
  assert.ok(supportedLanguages[0].includes(code), `EM_SUPPORTED_LANGUAGES must accept ${code}`);
}
assert.ok(
  /let currentLang\s*=/.test(script) && /let currentLang[\s\S]{0,420}?electromart_lang_v1/.test(script),
  'script.js must initialise currentLang from the persisted preference'
);

// ---------------------------------------------------------------------------
// 4. The Phase 65 browser audit covers the whole commerce journey.
// ---------------------------------------------------------------------------
assert.ok(exists('scratch/phase65-e2e-audit.js'), 'scratch/phase65-e2e-audit.js must exist');
const audit = read('scratch/phase65-e2e-audit.js');
for (const leg of [
  'index.html',
  'laptops.html',
  'product-detail.html',
  'cart.html',
  'checkout.html',
  'orders.html',
  'invoice.html'
]) {
  assert.ok(audit.includes(leg), `the E2E audit must visit ${leg}`);
}
for (const signal of ['#addToCartBtn', 'SAVE10', '#checkoutGiftCardCode', '#deliverySpeedExpress', "dir=\"rtl\"".replace(/\\/g, '')]) {
  const needle = signal === 'dir="rtl"' ? 'rtl' : signal;
  assert.ok(audit.includes(needle), `the E2E audit must assert ${needle}`);
}
assert.match(audit, /layout-shift/, 'the audit must measure layout-shift entries');
assert.match(audit, /console errors|consoleErrors/, 'the audit must fail on console errors');
assert.match(audit, /failedRequests/, 'the audit must fail on failed requests');
assert.ok(audit.includes('electromart_allow_offline_demo'), 'checkout must run in offline-demo mode so db.json is never written');
assert.ok(audit.includes('apiBlocked'), 'the audit must block the backend during the checkout leg');

// ---------------------------------------------------------------------------
// 5. Release documentation is signed for v1.0.0-rc1.
// ---------------------------------------------------------------------------
const goLive = read('GO_LIVE_CHECKLIST.md');
const deployment = read('DEPLOYMENT_GUIDE.md');
const status = read('PROJECT_STATUS.md');
assert.ok(goLive.includes('v1.0.0-rc1'), 'GO_LIVE_CHECKLIST.md must name the v1.0.0-rc1 release candidate');
assert.ok(goLive.includes('101 / 101'), 'GO_LIVE_CHECKLIST.md must expect 101 frontend suites');
assert.ok(goLive.includes('node scratch/test-amazon-phase65.js'), 'GO_LIVE_CHECKLIST.md must list the Phase 65 contract');
assert.ok(goLive.includes('node scratch/phase65-e2e-audit.js'), 'GO_LIVE_CHECKLIST.md must list the Phase 65 E2E audit');
assert.ok(deployment.includes('101 frontend suites'), 'DEPLOYMENT_GUIDE.md must reference 101 frontend suites');
assert.ok(status.includes('v1.0.0-rc1'), 'PROJECT_STATUS.md must record the v1.0.0-rc1 sign-off');
assert.ok(status.includes('101 / 101'), 'PROJECT_STATUS.md must record 101/101 frontend suites');

// ---------------------------------------------------------------------------
// 6. The Phase 65 contract stays registered in the regression runner.
// ---------------------------------------------------------------------------
assert.ok(
  read('scratch/run_all_tests.js').includes('test-amazon-phase65.js'),
  'scratch/run_all_tests.js must register test-amazon-phase65.js'
);

// ---------------------------------------------------------------------------
// 7. 100% pure ElectroMart branding on everything the audit touches.
// ---------------------------------------------------------------------------
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart|snapdeal|meesho)\b/i;
for (const file of ['index.html', 'laptops.html', 'product-detail.html', 'cart.html', 'checkout.html', 'orders.html', 'invoice.html']) {
  const visibleText = read(file)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
  assert.equal(FORBIDDEN_BRAND.test(visibleText), false, `${file} must not leak third-party marketplace branding`);
}
for (const file of ['i18n-direction-bootstrap.js']) {
  assert.equal(FORBIDDEN_BRAND.test(read(file)), false, `${file} must not mention a third-party marketplace`);
}

console.log('✓ Phase 65 pre-paint direction, reserved shop boxes, restart-on-direction, E2E audit and rc1 docs hold.');
