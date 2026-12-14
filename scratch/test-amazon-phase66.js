// Phase 66 — Video audit visual polish contract.
// Locks the four recording-verified fixes:
//   1. 'All' department drawer close (×) button unclipped and clickable.
//   2. cart.html right-rail consolidation on every desktop width >= 960px.
//   3. Bright, distinct Printers & Ink quad-box thumbnails.
//   4. Full-width responsive 'Keep shopping for' card grid.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// --- 1. Department drawer close button -------------------------------------
const theme = read('amazon-theme.css');
const header = read('header.js');

assert.ok(header.includes('id="deptClose"'), 'header.js must render the floating #deptClose button');
assert.ok(
  header.includes('document.body.appendChild(deptClose)'),
  'header.js must lift #deptClose to <body> so no ancestor clips it'
);

assert.match(
  theme,
  /\.dept-close-btn\s*\{[^}]*?top:\s*14px\s*!important;[^}]*?left:\s*376px\s*!important;/s,
  'LTR #deptClose must sit at left: 376px; top: 14px'
);
assert.doesNotMatch(
  theme,
  /\.dept-close-btn\s*\{[^}]*?left:\s*380px/s,
  'LTR #deptClose must no longer use the clipping left: 380px offset'
);
assert.match(
  theme,
  /html\[dir="rtl"\]\s+\.dept-close-btn\s*\{[^}]*?left:\s*auto\s*!important;[^}]*?right:\s*376px\s*!important;[^}]*?top:\s*14px\s*!important;/s,
  'RTL #deptClose must mirror to right: 376px; left: auto; top: 14px'
);
assert.match(
  theme,
  /\.dept-close-btn\s*\{[^}]*?position:\s*fixed\s*!important;/s,
  '#deptClose must stay viewport-fixed'
);

// --- 2. cart.html right summary rail ---------------------------------------
const cartHtml = read('cart.html');
const cartCss = read('cart.css');

assert.ok(cartHtml.includes('<aside class="cart-summary">'), 'cart.html must keep the right summary rail');
const railStart = cartHtml.indexOf('<aside class="cart-summary">');
const railEnd = cartHtml.indexOf('</aside>', railStart);
assert.ok(railStart !== -1 && railEnd > railStart, 'cart.html summary rail must be a closed <aside>');
const rail = cartHtml.slice(railStart, railEnd);

for (const token of [
  'id="summaryItems"',
  'id="totalValue"',
  'class="delivery-box"',
  'class="coupon-box"',
  'data-i18n="order_summary"',
  'id="orderTotalValue"'
]) {
  assert.ok(rail.includes(token), `cart summary rail must contain ${token}`);
}

for (const block of ['delivery-box', 'coupon-box']) {
  const occurrences = (cartHtml.match(new RegExp(`class="${block}"`, 'g')) || []).length;
  assert.equal(occurrences, 1, `cart.html must render exactly one ${block} block (found ${occurrences})`);
}
assert.equal(
  (cartHtml.match(/data-i18n="order_summary"/g) || []).length,
  1,
  'cart.html must render exactly one Order Summary block'
);

const themeCartMain = theme.match(/\.cart-main\s*\{[^}]*\}/s);
const cssCartMain = cartCss.match(/\.cart-main\s*\{[^}]*\}/s);
assert.ok(themeCartMain, 'amazon-theme.css must define .cart-main');
assert.ok(cssCartMain, 'cart.css must define .cart-main');
for (const [name, rule] of [['amazon-theme.css', themeCartMain[0]], ['cart.css', cssCartMain[0]]]) {
  assert.match(
    rule,
    /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+320px/,
    `${name} .cart-main must be the 2-column 1fr / 320px rail`
  );
  assert.doesNotMatch(rule, /340px/, `${name} .cart-main must not regress to the 340px rail`);
}

assert.match(
  theme,
  /@media \(max-width: 959px\)[\s\S]*?\.cart-main\s*\{[^}]*grid-template-columns:\s*1fr/s,
  'amazon-theme.css must keep the 2-column cart rail at every width >= 960px'
);
assert.match(
  cartCss,
  /@media \(max-width: 959px\)[\s\S]*?\.cart-main\s*\{[^}]*grid-template-columns:\s*1fr/s,
  'cart.css must stack the cart only below 960px'
);
assert.doesNotMatch(
  theme,
  /@media \(max-width: 992px\)[\s\S]*?\.cart-main\s*\{/s,
  'amazon-theme.css must not collapse the cart rail at 992px'
);

// --- 3. Printers & Ink quad-box thumbnails ---------------------------------
const indexHtml = read('index.html');
const printerAssets = [
  '9db3dd_4edeec931cdc47fcb6b6f77724c831fb', // Canon PIXMA ink tank
  '9db3dd_313e39ed3a4c4a109546aab8efd3fe7f', // HP LaserJet
  '9db3dd_2b4683351d09441892bf61e919b969a1', // HP LaserJet Tank MFP (All-in-One)
  '9db3dd_37814211037443d494e8230c7bab58f5'  // 12A toner cartridge
];
for (const asset of printerAssets) {
  assert.ok(indexHtml.includes(asset), `Printers & Ink shelf must use verified catalog asset ${asset}`);
}

for (const alt of ['Ink Tank Printers', 'Laser Printers', 'All-in-One Printers', 'Ink and Toner']) {
  const tag = indexHtml.match(new RegExp(`<img[^>]+alt="${alt}"[^>]*>`));
  assert.ok(tag, `Printers & Ink shelf must render the ${alt} thumbnail`);
  assert.match(tag[0], /loading="lazy"/, `${alt} thumbnail must stay lazy-loaded`);
  assert.match(tag[0], /decoding="async"/, `${alt} thumbnail must stay async-decoded`);
  assert.match(
    tag[0],
    /onerror="[^"]*product-placeholder\.svg/,
    `${alt} thumbnail must fall back to product-placeholder.svg`
  );
}

for (const retired of ['photo-1612817159949-195b6eb9e31a', 'photo-1622434641406-a158123450f9']) {
  assert.ok(
    !indexHtml.includes(retired),
    `index.html must not reuse the dark/duplicated Unsplash photo ${retired}`
  );
}

// --- 4. 'Keep shopping for' width ------------------------------------------
const indexInline = read('index-inline.css');
assert.ok(indexHtml.includes('id="keepShoppingGrid"'), "index.html must expose #keepShoppingGrid");

const keepRule = indexInline.match(/\.index-inline-style-086\s*\{[^}]*\}/s);
assert.ok(keepRule, 'index-inline.css must style the keep-shopping container');
assert.match(keepRule[0], /display:\s*grid\s*!important/, '#keepShoppingGrid must be a grid');
assert.match(
  keepRule[0],
  /grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(210px,\s*1fr\)\)\s*!important/,
  '#keepShoppingGrid must use repeat(auto-fit, minmax(210px, 1fr))'
);
assert.doesNotMatch(
  keepRule[0],
  /overflow-x:\s*auto/,
  '#keepShoppingGrid must not scroll horizontally inside the shelf'
);
assert.doesNotMatch(
  indexInline,
  /flex:\s*0 0 160px/,
  'keep-shopping tiles must not stay pinned at 160px'
);

// --- 5. Live language switching for all 11 languages ----------------------
// Bug: picking hi/ta/te/kn/ml/bn/mr/pa/gu in the header flyout only updated the
// radio. header.js called applyTranslations() with no argument, so script.js
// re-applied its stale module-scoped `currentLang` and the page stayed in the
// previous language (only ur, which reloads for RTL, and en appeared to work).
const scriptJs = read('script.js');
const bus = read('universal-i18n-bus.js');
const langSettings = read('language-settings.html');

assert.match(
  scriptJs,
  /const EM_SUPPORTED_LANGUAGES = \["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"\];/,
  'script.js must declare the 11 shipped languages once'
);
assert.match(
  scriptJs,
  /function applyTranslations\(lang\)\s*\{[\s\S]*?currentLang = EM_SUPPORTED_LANGUAGES\.indexOf\(requestedLang\) !== -1\s*\?\s*requestedLang\s*:\s*loadLanguagePreference\(\);/,
  'applyTranslations(lang) must adopt the language being applied instead of the stale currentLang'
);
assert.match(
  scriptJs,
  /function setElectroMartLanguage\(lang\)\s*\{[\s\S]*?saveLanguagePreference\(nextLang\);[\s\S]*?applyTranslations\(nextLang\);/,
  'EMSetLanguage must persist both keys and apply the requested language'
);
assert.ok(
  scriptJs.includes('window.EMSetLanguage = setElectroMartLanguage;'),
  'script.js must expose window.EMSetLanguage'
);
assert.ok(
  scriptJs.includes('window.applyTranslations = applyTranslations;'),
  'script.js must expose window.applyTranslations so the flyout shares one pipeline'
);
const saveLangPref = scriptJs.match(/function saveLanguagePreference\(lang\)\s*\{[\s\S]*?\n\}/);
assert.ok(saveLangPref, 'script.js must keep saveLanguagePreference()');
assert.match(
  saveLangPref[0],
  /localStorage\.setItem\(LANGUAGE_STORAGE_KEY, val\);[\s\S]*?localStorage\.setItem\("electromart_lang", val\);/,
  'saveLanguagePreference must write both electromart_lang_v1 and electromart_lang'
);
for (const hook of ['window.EMRenderShopByBrand', 'window.EMRefreshDepartmentHub']) {
  assert.ok(scriptJs.includes(hook), `language switches must re-render generated rails via ${hook}`);
}

assert.match(
  header,
  /if \(e\.target && e\.target\.name === 'headerLangRadio'\)[\s\S]*?window\.applyTranslations\(nextLang\);/,
  'header.js flyout must pass the selected language to applyTranslations'
);
assert.match(
  header,
  /e\.target\.id === 'footerLanguageSelect'[\s\S]*?window\.applyTranslations\(nextLang\);/,
  'header.js footer selector must pass the selected language to applyTranslations'
);
assert.ok(
  header.includes("document.documentElement.lang = nextLang;"),
  'header.js must update <html lang> before translating'
);

assert.match(
  bus,
  /if \(typeof window\.applyTranslations === "function"\) \{\s*window\.applyTranslations\(lang\);/,
  'universal-i18n-bus.js must route through applyTranslations(lang) so currentLang stays in sync'
);
assert.ok(
  !bus.includes('localStorage.getItem("electromart_lang") || "hi"'),
  'universal-i18n-bus.js must not default to Hindi when no language is stored'
);

assert.match(
  langSettings,
  /input\[name="languagePref"\][\s\S]*?window\.applyFullPageTranslation\(previewLang\);[\s\S]*?window\.applyTranslations\(previewLang\);/,
  'language-settings.html must preview every language live'
);
assert.match(
  langSettings,
  /if \(typeof window\.EMSetLanguage === "function"\) \{\s*window\.EMSetLanguage\(newLang\);/,
  'language-settings.html save path must use EMSetLanguage'
);

// --- Brand safety on the touched customer-facing pages ---------------------
const visibleText = (html) =>
  html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

for (const file of ['index.html', 'cart.html']) {
  const text = visibleText(read(file));
  assert.doesNotMatch(
    text,
    /\b(amazon|flipkart|walmart|snapdeal|meesho|ajio)\b/i,
    `${file} must stay 100% pure ElectroMart in customer-visible text`
  );
}

// --- Release docs -----------------------------------------------------------
const status = read('PROJECT_STATUS.md');
assert.ok(status.includes('Phase 66'), 'PROJECT_STATUS.md must record the Phase 66 video audit polish');
assert.ok(
  status.includes('101 / 101') || status.includes('101/101'),
  'PROJECT_STATUS.md must record the 101/101 frontend suite score'
);

console.log('Phase 66 video audit polish: all checks passed.');
