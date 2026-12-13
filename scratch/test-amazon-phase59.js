const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

console.log('======================================================================');
console.log('=== Phase 59 — Homepage Category Shelves & Horizontal Deal Rails   ===');
console.log('======================================================================');

const LANGUAGES = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const PHASE59_KEYS = [
  'section_shop_departments',
  'cat_laptops_computers',
  'cat_desktops_monitors',
  'cat_printers_ink',
  'cat_accessories_storage',
  'item_desktops',
  'item_motherboards',
  'item_components',
  'item_ink_tank',
  'item_laser_printers',
  'item_all_in_one',
  'item_ink_toner',
  'item_ultrabooks',
  'item_workstations',
  'item_touch_laptops',
  'btn_shop_computers',
  'btn_shop_printers',
  'btn_shop_accessories',
  'section_bestselling_laptops'
];

// ---------------------------------------------------------------------------
// 1. Four responsive category shelf cards, each with a 2x2 sub-category grid.
// ---------------------------------------------------------------------------
const indexHtml = read('index.html');
assert.ok(indexHtml.includes('class="amz-category-shelves"'), 'homepage must render the category shelves section');

const shelvesStart = indexHtml.indexOf('class="amz-category-shelves"');
const shelvesEnd = indexHtml.indexOf('id="homeDealsGrid"');
assert.ok(shelvesStart > -1 && shelvesEnd > shelvesStart, 'category shelves must sit before the deals rail');
const shelvesHtml = indexHtml.slice(shelvesStart, shelvesEnd);

const cardMatches = [...shelvesHtml.matchAll(/<article class="amz-cat-card"[\s\S]*?<\/article>/g)];
assert.equal(cardMatches.length, 4, 'category shelves must contain exactly 4 cards');

const HUB_ORDER = ['laptops.html', 'computers.html', 'printers.html', 'products.html'];
cardMatches.forEach((match, index) => {
  const card = match[0];
  assert.ok(card.includes(`href="${HUB_ORDER[index]}"`), `card ${index + 1} must link to ${HUB_ORDER[index]}`);
  const tiles = (card.match(/class="amz-cat-tile"/g) || []).length;
  assert.equal(tiles, 4, `card ${index + 1} must render a 2x2 grid of 4 sub-category tiles`);
  assert.ok(card.includes('class="amz-cat-link"'), `card ${index + 1} must expose a shop-all link`);
  assert.ok(/data-i18n="cat_[a-z_]+"/.test(card), `card ${index + 1} must have a translated heading`);
});

for (const hub of HUB_ORDER) {
  assert.ok(shelvesHtml.includes(`href="${hub}"`), `category shelves must link to ${hub}`);
}

// ---------------------------------------------------------------------------
// 2. Horizontal scroll rails: Today's Top Deals + Bestselling Laptops.
// ---------------------------------------------------------------------------
assert.ok(indexHtml.includes("Today's Top Deals"), "deals rail heading must read Today's Top Deals");
assert.ok(indexHtml.includes('data-i18n="todays_hot_deals"'), 'deals rail heading keeps the existing i18n key');

function assertRail(id, label) {
  const at = indexHtml.indexOf(`id="${id}"`);
  assert.ok(at > -1, `${label} rail container #${id} must exist`);
  const before = indexHtml.slice(Math.max(0, at - 700), at);
  const after = indexHtml.slice(at, at + 700);
  assert.ok(/class="amz-carousel-paddle prev"/.test(before), `${label} rail must render a left arrow`);
  assert.ok(/class="amz-carousel-paddle next"/.test(after), `${label} rail must render a right arrow`);
}
assertRail('homeDealsGrid', "Today's Top Deals");
assertRail('homeBestsellingRail', 'Bestselling Laptops & Components');

assert.ok(
  indexHtml.includes('data-i18n="section_bestselling_laptops"'),
  'bestselling rail must expose the new translated heading'
);
assert.ok(
  indexHtml.includes('id="homeBestsellingRail"'),
  'bestselling rail must expose #homeBestsellingRail for the renderer'
);

// ---------------------------------------------------------------------------
// 3. Responsive shelf + CTA styling and CTA colour tokens.
// ---------------------------------------------------------------------------
const combinedCss = [read('index-inline.css'), read('amazon-theme.css'), read('styles.css')].join('\n');
assert.match(
  combinedCss,
  /\.amz-category-shelves\s*\{[^}]*grid-template-columns:\s*repeat\(4/s,
  'category shelves must use a 4-column desktop grid'
);
assert.match(
  combinedCss,
  /@media\s*\(max-width:\s*1200px\)\s*\{[\s\S]*?\.amz-category-shelves\s*\{[^}]*grid-template-columns:\s*repeat\(2/s,
  'category shelves must collapse to 2 columns on tablets'
);
assert.match(
  combinedCss,
  /@media\s*\(max-width:\s*768px\)\s*\{[\s\S]*?\.amz-category-shelves\s*\{[^}]*grid-template-columns:\s*(1fr|repeat\(1)/s,
  'category shelves must collapse to a single column on phones'
);
assert.match(
  combinedCss,
  /\.amz-cat-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2/s,
  'each category card must use a 2x2 sub-category grid'
);
assert.match(combinedCss, /\.amz-cat-card\s*\{/, 'category cards must be styled');
assert.match(combinedCss, /#ffd814/i, 'CTA add-to-cart token #ffd814 must be defined');
assert.match(combinedCss, /#ffa41c/i, 'CTA hover token #ffa41c must be defined');

// ---------------------------------------------------------------------------
// 4. Renderer contract for the bestselling rail.
// ---------------------------------------------------------------------------
const hpJs = read('homepage-products.js');
assert.match(hpJs, /const HOMEPAGE_BESTSELLERS\s*=\s*\[/, 'homepage-products.js must define HOMEPAGE_BESTSELLERS');
assert.ok(
  hpJs.includes('getElementById("homeBestsellingRail")'),
  'homepage-products.js must render into #homeBestsellingRail'
);
assert.match(
  hpJs,
  /\.amz-deal-strip-row,\s*\.amz-shelf-row,\s*#homeTopPicksGrid,\s*#homeDealsGrid,\s*#homeBestsellingRail/,
  'carousel paddles must be wired to the bestselling rail'
);
assert.match(hpJs, /window\.HOMEPAGE_BESTSELLERS\s*=\s*HOMEPAGE_BESTSELLERS/, 'bestselling data must be exported for reuse');

// Execute the homepage renderer against a lightweight DOM mock.
const translationCode = read('translations.js');
const transWindow = { location: { pathname: '/index.html' } };
const transDoc = {
  readyState: 'complete',
  documentElement: { lang: 'en', setAttribute: function (k, v) { this[k] = v; } },
  querySelectorAll: function () { return []; },
  querySelector: function () { return null; },
  getElementById: function () { return null; },
  addEventListener: function () {}
};
new Function('window', 'document', 'localStorage', translationCode)(
  transWindow,
  transDoc,
  { getItem: () => 'hi', setItem: () => {} }
);
const translations = transWindow.EM_TRANSLATIONS;
assert.ok(translations, 'translations.js must expose window.EM_TRANSLATIONS');

assert.equal(translations.en.section_bestselling_laptops, 'Bestselling Laptops & Components');
assert.equal(translations.hi.section_bestselling_laptops, 'सबसे ज़्यादा बिकने वाले लैपटॉप और कंपोनेंट्स');
assert.equal(translations.hi.cat_laptops_computers, 'लैपटॉप और कंप्यूटर');
assert.equal(translations.hi.cat_desktops_monitors, 'डेस्कटॉप और मॉनिटर');
assert.equal(translations.hi.cat_printers_ink, 'प्रिंटर और स्याही');
assert.equal(translations.hi.cat_accessories_storage, 'एक्सेसरीज़ और स्टोरेज');

for (const lang of LANGUAGES) {
  assert.ok(translations[lang], `language ${lang} must exist`);
  for (const key of PHASE59_KEYS) {
    const value = translations[lang][key];
    assert.ok(typeof value === 'string' && value.trim().length > 0, `key "${key}" must exist in "${lang}"`);
    assert.ok(!/amazon/i.test(value), `key "${key}" in "${lang}" must not reference a third-party marketplace`);
  }
}

const elements = {
  homeBestsellingRail: { innerHTML: '' },
  homeDealsGrid: { innerHTML: '' }
};
const hpWindow = { EM_TRANSLATIONS: translations, location: { pathname: '/index.html' } };
const hpDocument = {
  readyState: 'complete',
  getElementById: (id) => elements[id] || null,
  querySelectorAll: () => [],
  addEventListener: () => {}
};
new Function('window', 'document', 'localStorage', hpJs)(
  hpWindow,
  hpDocument,
  { getItem: () => 'hi', setItem: () => {} }
);

assert.ok(Array.isArray(hpWindow.HOMEPAGE_BESTSELLERS), 'HOMEPAGE_BESTSELLERS must be an array');
assert.equal(hpWindow.HOMEPAGE_BESTSELLERS.length, 8, 'bestselling rail must ship 8 curated cards');
for (const item of hpWindow.HOMEPAGE_BESTSELLERS) {
  assert.ok(item.price > 0 && item.mrp > item.price, 'every bestselling card must carry INR price and MRP');
  assert.equal(item.dealBadgeKey, 'limited_time_deal', 'every bestselling card must show a Limited time deal badge');
  for (const lang of LANGUAGES) {
    assert.ok(item.title[lang] && item.title[lang].trim().length, `bestselling title must exist in ${lang}`);
  }
}

hpWindow.renderHomepageProducts('hi');
const railHtml = elements.homeBestsellingRail.innerHTML;
assert.ok(railHtml.includes('amz-shelf-card'), 'bestselling rail must render shelf cards');
assert.equal(
  (railHtml.match(/class="amz-shelf-card"/g) || []).length,
  8,
  'bestselling rail must render all 8 cards'
);
assert.ok(railHtml.includes('सीमित समय की डील'), 'bestselling cards must show the Hindi Limited time deal badge');
assert.ok(railHtml.includes('₹'), 'bestselling cards must show INR rupee pricing');
assert.ok(railHtml.includes('लैपटॉप'), 'bestselling cards must render Hindi product titles');
assert.ok(!railHtml.includes('Add to Cart'), 'Hindi bestselling rail must not leak English CTA text');

console.log('  ✓ PASS: 4-card category shelves + 2x2 tiles + bestsellers rail + 11-language i18n');
console.log('==================================================');
console.log('PHASE 59 CONTRACT PASSED (100%)');
console.log('==================================================');
