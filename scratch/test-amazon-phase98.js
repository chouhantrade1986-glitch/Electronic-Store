/* ==========================================================================
   ElectroMart — Phase 98 Custom PC Builder & Frequently Bought Together
   --------------------------------------------------------------------------
   Locks the Phase 98 feature contract:

     1. pc-builder.html is responsive, accessible and loads scripts in the
        canonical ElectroMart order with all seven component slots, summary,
        compatibility badges and cart actions.
     2. pc-builder.js dynamically normalizes and merges /api/products items
        with safe INR fallbacks, filters overpriced/incompatible catalog items
        and exposes slot selection state.
     3. Compatibility engine validates missing essentials, CPU socket,
        DDR3/DDR4/DDR5 memory, estimated wattage vs SMPS and optional GPU.
     4. Bundle totals, localStorage persistence, shareable URL state and
        one-click Add Complete Build to Cart are verified.
     5. product-detail.js renders Frequently Bought Together with two relevant
        accessories, live totals/savings and Add Selected Bundle to Cart.
     6. All 55 Phase 98 labels exist in 11 languages with pure ElectroMart
        branding and no raw-key leaks.
   ========================================================================== */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

console.log('======================================================================');
console.log('=== Phase 98 — Custom PC Builder & Frequently Bought Together ========');
console.log('======================================================================');

const LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;
const EN_KEYS = [
  'p98_builder_title', 'p98_builder_subtitle', 'p98_select_components', 'p98_build_summary',
  'p98_slot_cpu', 'p98_slot_motherboard', 'p98_slot_ram', 'p98_slot_storage', 'p98_slot_gpu',
  'p98_slot_cabinet', 'p98_slot_psu', 'p98_select_placeholder', 'p98_no_gpu_option', 'p98_not_selected',
  'p98_total_mrp', 'p98_bundle_price', 'p98_total_savings', 'p98_estimated_load',
  'p98_add_build_cart', 'p98_build_added', 'p98_save_build', 'p98_copy_share', 'p98_share_copied',
  'p98_reset', 'p98_build_saved', 'p98_compat_title', 'p98_status_ok', 'p98_status_warn', 'p98_status_error',
  'p98_missing_parts', 'p98_essentials_complete', 'p98_socket_mismatch', 'p98_socket_match',
  'p98_ram_mismatch', 'p98_ram_warn_ddr3', 'p98_ram_match', 'p98_psu_low', 'p98_psu_headroom', 'p98_psu_ok',
  'p98_case_mismatch', 'p98_gpu_none', 'p98_bundle_note', 'p98_catalog_note', 'p98_build_incomplete',
  'p98_fbt_title', 'p98_fbt_subtitle', 'p98_fbt_add_selected', 'p98_fbt_selected_total',
  'p98_fbt_total_savings', 'p98_fbt_select_one', 'p98_fbt_added', 'p98_fbt_this_item', 'p98_fbt_accessory',
  'p98_fbt_bundle_label', 'p98_share_ready'
];
const KEY_PLACEHOLDERS = {
  p98_missing_parts: ['{parts}'],
  p98_socket_mismatch: ['{cpuSocket}', '{boardSocket}'],
  p98_socket_match: ['{socket}'],
  p98_ram_mismatch: ['{ramType}', '{boardType}'],
  p98_ram_match: ['{ramType}'],
  p98_psu_low: ['{psu}', '{load}'],
  p98_psu_headroom: ['{psu}', '{load}'],
  p98_psu_ok: ['{psu}', '{load}'],
  p98_case_mismatch: ['{formFactor}'],
  p98_bundle_note: ['{percent}']
};

/* --------------------------------------------------------------------------
   1. Syntax + 11-language dictionary completeness
   -------------------------------------------------------------------------- */
for (const file of ['pc-builder.js', 'pc-builder.css', 'pc-builder.html', 'product-detail.js', 'translations.js', 'amazon-theme.css']) {
  assert.ok(fs.existsSync(path.join(root, file)), `${file} must exist`);
}
for (const file of ['pc-builder.js', 'product-detail.js', 'translations.js']) {
  new vm.Script(read(file), { filename: file });
}

const translationsSrc = read('translations.js');
const i18nWin = { location: { pathname: '/index.html' } };
const i18nDoc = {
  readyState: 'complete',
  documentElement: { lang: 'en', setAttribute() {} },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  getElementById() { return null; },
  addEventListener() {}
};
vm.runInNewContext(translationsSrc, {
  window: i18nWin,
  document: i18nDoc,
  localStorage: { getItem: () => 'en', setItem() {} },
  console
});
const dictionaries = i18nWin.EM_TRANSLATIONS;
assert.ok(dictionaries && typeof dictionaries === 'object', 'translations.js must expose EM_TRANSLATIONS');
assert.ok(i18nWin.PHASE98_PC_BUILDER_FBT_I18N, 'translations.js must expose PHASE98_PC_BUILDER_FBT_I18N');
assert.ok(translationsSrc.includes('Phase 98'), 'translations.js must keep the Phase 98 dictionary block');

for (const lang of LANGS) {
  const dict = dictionaries[lang];
  assert.ok(dict && typeof dict === 'object', `missing dictionary for ${lang}`);
  for (const key of EN_KEYS) {
    const value = dict[key];
    assert.equal(typeof value, 'string', `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    assert.notEqual(value.trim(), key, `${lang}.${key} must not leak the raw key`);
    assert.doesNotMatch(value, FORBIDDEN_BRAND, `${lang}.${key} must not mention third-party marketplaces`);
    assert.doesNotMatch(value, /\bundefined\b|\bnull\b/i, `${lang}.${key} must not leak undefined/null`);
  }
  for (const [key, placeholders] of Object.entries(KEY_PLACEHOLDERS)) {
    for (const placeholder of placeholders) {
      assert.ok(dict[key].includes(placeholder), `${lang}.${key} must preserve the ${placeholder} placeholder`);
    }
  }
  const p98Keys = Object.keys(dict).filter((key) => /^p98_/.test(key));
  assert.equal(p98Keys.length, EN_KEYS.length, `${lang} must expose all ${EN_KEYS.length} Phase 98 keys`);
}
assert.equal(EN_KEYS.length, 55, 'Phase 98 translation inventory must stay stable');
assert.notEqual(dictionaries.hi.p98_builder_title, dictionaries.en.p98_builder_title, 'Hindi builder title must be localized');
assert.notEqual(dictionaries.ta.p98_fbt_title, dictionaries.en.p98_fbt_title, 'Tamil FBT title must be localized');
assert.notEqual(dictionaries.ur.p98_add_build_cart, dictionaries.en.p98_add_build_cart, 'Urdu cart CTA must be localized');
assert.match(dictionaries.hi.p98_builder_title, /[\u0900-\u097F]/, 'Hindi builder title must use Devanagari');
assert.match(dictionaries.ta.p98_builder_title, /[\u0B80-\u0BFF]/, 'Tamil builder title must use Tamil script');
assert.match(dictionaries.te.p98_builder_title, /[\u0C00-\u0C7F]/, 'Telugu builder title must use Telugu script');
assert.match(dictionaries.kn.p98_builder_title, /[\u0C80-\u0CFF]/, 'Kannada builder title must use Kannada script');
assert.match(dictionaries.ml.p98_builder_title, /[\u0D00-\u0D7F]/, 'Malayalam builder title must use Malayalam script');
assert.match(dictionaries.bn.p98_builder_title, /[\u0980-\u09FF]/, 'Bengali builder title must use Bengali script');
assert.match(dictionaries.mr.p98_builder_title, /[\u0900-\u097F]/, 'Marathi builder title must use Devanagari');
assert.match(dictionaries.ur.p98_builder_title, /[\u0600-\u06FF]/, 'Urdu builder title must use Urdu script');
assert.match(dictionaries.pa.p98_builder_title, /[\u0A00-\u0A7F]/, 'Punjabi builder title must use Gurmukhi');
assert.match(dictionaries.gu.p98_builder_title, /[\u0A80-\u0AFF]/, 'Gujarati builder title must use Gujarati script');
assert.equal(i18nWin.PHASE98_PC_BUILDER_FBT_I18N.en.p98_builder_title, 'Custom PC Builder', 'English builder title must stay canonical');
console.log(`  [PASS] All 11 languages cover ${EN_KEYS.length} Phase 98 keys with pure ElectroMart branding.`);

/* --------------------------------------------------------------------------
   2. Static HTML / CSS / script-order contract
   -------------------------------------------------------------------------- */
const html = read('pc-builder.html');
const requiredIds = [
  'cpuSelect', 'motherboardSelect', 'ramSelect', 'storageSelect', 'gpuSelect', 'caseSelect', 'psuSelect',
  'summaryList', 'totalPrice', 'pcTotalMrp', 'pcBundlePrice', 'pcTotalSavings', 'pcEstimatedLoad',
  'compatibilityBox', 'pcStatusPill', 'pcBuildStatus', 'addBuildBtn', 'saveBuildBtn', 'copyBuildBtn', 'resetBuildBtn'
];
for (const id of requiredIds) {
  assert.ok(html.includes(`id="${id}"`), `pc-builder.html must include #${id}`);
}
const scriptOrder = [
  'translations.js', 'products-data.js', 'universal-i18n-bus.js', 'header.js', 'menu-manager.js',
  'auth-state.js', 'shared-search.js', 'pc-builder.js'
];
let previousScriptIndex = -1;
for (const src of scriptOrder) {
  const index = html.indexOf(`<script src="${src}`);
  assert.ok(index > previousScriptIndex, `${src} must be loaded after the previous canonical script`);
  assert.ok(index > html.indexOf('<body'), `${src} must be loaded inside <body>`);
  previousScriptIndex = index;
}
const dataI18nKeys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((match) => match[1]);
assert.ok(dataI18nKeys.length >= 18, 'pc-builder.html must mark its UI labels with data-i18n');
for (const key of dataI18nKeys) {
  assert.equal(typeof dictionaries.en[key], 'string', `pc-builder.html data-i18n key ${key} must exist in all dictionaries`);
}
const visibleHtml = html
  .replace(/<!--[\s\S]*?-->/g, ' ')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();
assert.doesNotMatch(visibleHtml, FORBIDDEN_BRAND, 'pc-builder.html visible copy must stay pure ElectroMart');
assert.doesNotMatch(read('pc-builder.js'), FORBIDDEN_BRAND, 'pc-builder.js must stay pure ElectroMart');
assert.doesNotMatch(read('pc-builder.css'), FORBIDDEN_BRAND, 'pc-builder.css must stay pure ElectroMart');

const builderCss = read('pc-builder.css');
for (const token of [
  '.pc-slot-grid', '.pc-status-pill', '.pc-badge--ok', '.pc-badge--warn', '.pc-badge--error',
  '.pc-btn--primary', ':focus-visible', 'prefers-reduced-motion', 'html[dir="rtl"]', '@media (max-width: 900px)',
  '@media (max-width: 620px)'
]) {
  assert.ok(builderCss.includes(token), `pc-builder.css must include ${token}`);
}
assert.ok(html.includes('pc-builder.css'), 'pc-builder.html must load pc-builder.css');
assert.ok(read('amazon-theme.css').includes('.pdp-bundle-subtitle'), 'amazon-theme.css must style the Phase 98 FBT subtitle');
console.log('  [PASS] PC Builder HTML, responsive CSS and canonical script loading verified.');

/* --------------------------------------------------------------------------
   3. PDP Frequently Bought Together source contract
   -------------------------------------------------------------------------- */
const pdpSource = read('product-detail.js');
const fbtStart = pdpSource.indexOf('function renderFrequentlyBoughtTogether');
const fbtEnd = pdpSource.indexOf('\nfunction ', fbtStart + 10);
const fbtSource = pdpSource.slice(fbtStart, fbtEnd > fbtStart ? fbtEnd : fbtStart + 9000);
assert.ok(fbtStart > -1, 'product-detail.js must define renderFrequentlyBoughtTogether');
for (const token of [
  'window.getBundleRecommendations', 'data-pdp-bundle', 'data-p98-fbt-bundle', 'bundleCurrentCheckbox',
  'bundleAccCheckbox', 'bundleAccCheckbox2', 'bundleTotalPrice', 'bundleSavings', 'addBundleBtn', 'bundleStatus',
  'PDP_CONVERSION_UTILS.calculateBundleTotals', 'p98_fbt_title', 'p98_fbt_subtitle', 'p98_fbt_add_selected',
  'p91_bundle_add_all', 'addProductToCart', 'syncCartCount', 'updateBundleTotals', 'checked'
]) {
  assert.ok(fbtSource.includes(token), `FBT renderer must include ${token}`);
}
assert.match(fbtSource, /candidates\.slice\(0,\s*2\)/, 'FBT must recommend exactly two relevant accessories');
assert.match(fbtSource, /querySelectorAll\("\[data-pdp-bundle\]:checked"\)/, 'FBT must recompute totals from checked boxes');
const pdpHtml = read('product-detail.html');
assert.ok(pdpHtml.includes('id="frequentlyBoughtContainer"'), 'PDP must render into #frequentlyBoughtContainer');
assert.ok(pdpHtml.includes('bundle-engine.js'), 'PDP must load the bundle recommendation engine');
console.log('  [PASS] Product-detail Frequently Bought Together markup and live recompute contract verified.');

/* --------------------------------------------------------------------------
   4. Runtime PC Builder engine (catalog, compatibility, totals, cart, DOM)
   -------------------------------------------------------------------------- */
function createStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
    _map: map
  };
}

class FakeElement {
  constructor(id) {
    this.id = id;
    this.innerHTML = '';
    this.textContent = '';
    this.value = '';
    this.className = '';
    this.title = '';
    this.disabled = false;
    this.attributes = Object.create(null);
    this.listeners = Object.create(null);
  }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  addEventListener(type, handler) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(handler);
  }
  dispatch(type, event) {
    (this.listeners[type] || []).forEach((handler) => handler(event || { target: this }));
  }
}

const elementIds = requiredIds.concat([
  'pcCatalogNote', 'pcBundleNote', 'buildTier', 'cartCount', 'checkoutHeaderItemCount'
]);
const elementMap = new Map(elementIds.map((id) => [id, new FakeElement(id)]));
const docListeners = Object.create(null);
const fakeDoc = {
  readyState: 'loading',
  documentElement: { lang: 'en', setAttribute() {} },
  getElementById(id) { return elementMap.get(id) || null; },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  addEventListener(type, handler) {
    if (!docListeners[type]) docListeners[type] = [];
    docListeners[type].push(handler);
  }
};
const fakeStorage = createStorage();
let syncCartCountCalls = 0;
const winListeners = Object.create(null);
const fakeWin = {
  location: {
    protocol: 'http:',
    hostname: 'localhost',
    port: '5500',
    origin: 'http://localhost:5500',
    pathname: '/pc-builder.html',
    search: ''
  },
  EM_TRANSLATIONS: dictionaries,
  addEventListener(type, handler) {
    if (!winListeners[type]) winListeners[type] = [];
    winListeners[type].push(handler);
  },
  dispatchEvent() { return true; },
  history: { replaceState() {} },
  syncCartCount() { syncCartCountCalls += 1; }
};

const originalDescriptors = {};
for (const [name, value] of [['window', fakeWin], ['document', fakeDoc], ['localStorage', fakeStorage], ['fetch', undefined]]) {
  originalDescriptors[name] = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
const builder = require(path.join(root, 'pc-builder.js'));
assert.ok(builder && typeof builder.evaluateBuild === 'function', 'pc-builder.js must export the builder API');

(async () => {
  assert.deepEqual(builder.SLOT_DEFS.map((slot) => slot.key), ['cpu', 'motherboard', 'ram', 'storage', 'gpu', 'cabinet', 'psu']);
  assert.deepEqual([...builder.REQUIRED_SLOTS].sort(), ['cabinet', 'cpu', 'motherboard', 'psu', 'ram', 'storage']);
  assert.equal(builder.REQUIRED_SLOTS.includes('gpu'), false, 'graphics card must stay optional');

  for (const slot of builder.SLOT_DEFS) {
    const items = builder.FALLBACK_COMPONENTS[slot.key];
    assert.ok(Array.isArray(items) && items.length >= 3, `fallback catalog must provide options for ${slot.key}`);
    for (const item of items) {
      assert.ok(item.id && item.name, `${slot.key} fallback item must have id and name`);
      assert.ok(Number(item.price) > 0, `${slot.key} fallback ${item.id} must be priced in INR`);
      assert.ok(Number(item.mrp) >= Number(item.price), `${slot.key} fallback ${item.id} MRP must be >= price`);
    }
  }

  assert.equal(builder.matchesSlotProduct({ name: 'Intel Core i5 Laptop Processor' }, 'cpu'), false, 'laptop CPUs must be excluded');
  assert.equal(builder.matchesSlotProduct({ name: 'ASUS Prime B550M-A Motherboard' }, 'motherboard'), true);
  assert.equal(builder.matchesSlotProduct({ name: 'Corsair Vengeance 16GB DDR4 Desktop RAM' }, 'ram'), true);
  assert.equal(builder.matchesSlotProduct({ name: 'Portable External SSD 1TB' }, 'storage'), false);
  assert.equal(builder.matchesSlotProduct({ name: 'Cooler Master MWE 550 Power Supply' }, 'psu'), true);
  assert.equal(builder.matchesSlotProduct({ name: 'Mechanical Gaming Mouse' }, 'cabinet'), false);

  const h610 = builder.normalizeApiProduct({ id: 'api-mb', name: 'Gigabyte H610M H DDR4 Motherboard', price: 15200, listPrice: 18000 }, 'motherboard');
  assert.equal(h610.socket, 'LGA1700');
  assert.equal(h610.ramType, 'DDR4');
  assert.equal(h610.source, 'catalog');
  assert.equal(h610.mrp, 18000);
  assert.equal(builder.normalizeApiProduct({ id: 'b550', name: 'ASUS Prime B550M-A Motherboard', price: 8999 }, 'motherboard').socket, 'AM4');
  assert.equal(builder.normalizeApiProduct({ id: 'b650', name: 'Gigabyte B650M DS3H Motherboard', price: 14999 }, 'motherboard').socket, 'AM5');
  assert.equal(builder.normalizeApiProduct({ id: 'cx650', name: 'Corsair CX650 Power Supply', price: 5499 }, 'psu').watt, 650);
  assert.equal(builder.normalizeApiProduct({ id: 'huge', name: 'Luxury Gaming Cabinet', price: 489930 }, 'cabinet'), null, 'overpriced catalog anomalies must be filtered');

  const fixture = [
    { id: 'api-cpu', name: 'Intel Core i3-12100 Processor', price: 17999, listPrice: 20999, category: 'CPU', stock: 5, rating: 4.4 },
    { id: 'api-mb', name: 'Gigabyte H610M H DDR4 Motherboard', price: 15200, listPrice: 18000, category: 'Motherboard', stock: 5 },
    { id: 'api-ram', name: 'ADATA DDR4 16GB Desktop Memory', price: 15000, listPrice: 18000, category: 'RAM', stock: 6 },
    { id: 'api-ssd', name: 'WD Blue 1TB NVMe SSD', price: 4599, listPrice: 5999, category: 'Storage', stock: 8 },
    { id: 'api-psu', name: 'Cooler Master MWE 550 Power Supply', price: 4299, listPrice: 5299, category: 'PSU', stock: 8 },
    { id: 'api-case', name: 'Ant Esports 211 Air Cabinet', price: 2999, listPrice: 3999, category: 'Cabinet', stock: 8 },
    { id: 'api-gpu', name: 'Colorful GeForce GTX 1650 4GB Graphics Card', price: 25200, listPrice: 30000, category: 'GPU', stock: 4 },
    { id: 'api-huge', name: 'Luxury Gaming Cabinet', price: 489930, category: 'Cabinet', stock: 1 }
  ];
  const fixtureCatalog = builder.buildCatalog(fixture);
  for (const slot of builder.SLOT_DEFS) {
    assert.ok(fixtureCatalog[slot.key].length >= 4, `merged catalog for ${slot.key} must contain catalog + fallback items`);
    const ids = fixtureCatalog[slot.key].map((item) => String(item.id));
    assert.equal(new Set(ids).size, ids.length, `${slot.key} catalog must not contain duplicate ids`);
  }
  assert.ok(fixtureCatalog.cpu.some((item) => item.id === 'api-cpu' && item.source === 'catalog'));
  assert.ok(fixtureCatalog.cpu.some((item) => item.id === 'em-pc-cpu-i3-12100' && item.source === 'fallback'));
  assert.equal(fixtureCatalog.cabinet.some((item) => item.id === 'api-huge'), false, 'price-anomaly cabinet must not enter the catalog');

  const findItem = (slot, id) => builder.FALLBACK_COMPONENTS[slot].find((item) => item.id === id);
  const cpuI3 = findItem('cpu', 'em-pc-cpu-i3-12100');
  const cpuR5 = findItem('cpu', 'em-pc-cpu-r5-5600');
  const mbH610 = findItem('motherboard', 'em-pc-mb-h610m');
  const ramDdr4 = findItem('ram', 'em-pc-ram-16-ddr4');
  const ramDdr3 = findItem('ram', 'em-pc-ram-8-ddr3');
  const storageItem = builder.FALLBACK_COMPONENTS.storage[0];
  const cabinetItem = builder.FALLBACK_COMPONENTS.cabinet[0];
  const psu450 = findItem('psu', 'em-pc-psu-450');
  const psu550 = findItem('psu', 'em-pc-psu-550');
  const gpu3060 = findItem('gpu', 'em-pc-gpu-rtx3060');
  const partsOk = { cpu: cpuI3, motherboard: mbH610, ram: ramDdr4, storage: storageItem, cabinet: cabinetItem, psu: psu550 };

  const emptyEval = builder.evaluateBuild({});
  assert.equal(emptyEval.ok, false);
  assert.equal(emptyEval.status, 'error');
  assert.equal(emptyEval.missing.length, 6, 'all six essential slots must be reported missing');
  assert.ok(emptyEval.badges.some((badge) => badge.code === 'p98_missing_parts' && badge.level === 'error'));

  const okEval = builder.evaluateBuild(partsOk);
  assert.equal(okEval.ok, true);
  assert.equal(okEval.status, 'ok');
  assert.equal(okEval.estimatedWattage, 150, '90W base + 60W CPU = 150W estimated load');
  assert.ok(okEval.badges.some((badge) => badge.id === 'socket' && badge.level === 'ok'));
  assert.ok(okEval.badges.some((badge) => badge.id === 'ram' && badge.level === 'ok'));
  assert.ok(okEval.badges.some((badge) => badge.id === 'psu' && badge.level === 'ok'));
  assert.ok(okEval.badges.some((badge) => badge.id === 'gpu' && badge.code === 'p98_gpu_none'));

  const socketBad = builder.evaluateBuild({ ...partsOk, cpu: cpuR5 });
  assert.equal(socketBad.ok, false);
  assert.equal(socketBad.status, 'error');
  assert.ok(socketBad.badges.some((badge) => badge.id === 'socket' && badge.level === 'error' && badge.code === 'p98_socket_mismatch'));

  const ramBad = builder.evaluateBuild({ ...partsOk, ram: ramDdr3 });
  assert.equal(ramBad.ok, false);
  assert.ok(ramBad.badges.some((badge) => badge.id === 'ram' && badge.level === 'error' && badge.code === 'p98_ram_mismatch'));

  const ddr3Board = { ...mbH610, ramType: 'DDR3' };
  const ddr3Eval = builder.evaluateBuild({ ...partsOk, motherboard: ddr3Board, ram: ramDdr3 });
  assert.equal(ddr3Eval.ok, true, 'DDR3 match is a warning, not a hard blocker');
  assert.equal(ddr3Eval.status, 'warn');
  assert.ok(ddr3Eval.badges.some((badge) => badge.id === 'ram' && badge.level === 'warn' && badge.code === 'p98_ram_warn_ddr3'));

  const heavyGpu = { ...gpu3060, power: 400 };
  const psuLow = builder.evaluateBuild({ ...partsOk, gpu: heavyGpu, psu: psu450 });
  assert.equal(psuLow.ok, false);
  assert.ok(psuLow.badges.some((badge) => badge.id === 'psu' && badge.level === 'error' && badge.code === 'p98_psu_low'));

  const tightPsu = { ...psu550, watt: 350 };
  const headroomEval = builder.evaluateBuild({ ...partsOk, gpu: gpu3060, psu: tightPsu });
  assert.equal(headroomEval.status, 'warn');
  assert.equal(headroomEval.estimatedWattage, 320);
  assert.ok(headroomEval.badges.some((badge) => badge.id === 'psu' && badge.level === 'warn' && badge.code === 'p98_psu_headroom'));

  const smallCase = { ...cabinetItem, supportedFormFactors: ['ITX'] };
  const caseEval = builder.evaluateBuild({ ...partsOk, cabinet: smallCase });
  assert.equal(caseEval.status, 'warn');
  assert.ok(caseEval.badges.some((badge) => badge.id === 'cabinet' && badge.level === 'warn' && badge.code === 'p98_case_mismatch'));

  const totals = builder.calculateBundleTotals({
    cpu: { price: 1000, mrp: 1500 },
    motherboard: { price: 2000, mrp: 2500 }
  });
  assert.equal(totals.totalMrp, 4000);
  assert.equal(totals.componentTotal, 3000);
  assert.equal(totals.bundlePrice, 2850, 'ElectroMart bundle price applies the 5% build discount');
  assert.equal(totals.totalSavings, 1150);
  assert.equal(totals.itemCount, 2);
  assert.deepEqual(builder.calculateBundleTotals({}), {
    totalMrp: 0, componentTotal: 0, bundlePrice: 0, totalSavings: 0, savingsPercent: 0, itemCount: 0
  });

  const selections = {
    cpu: cpuI3.id, motherboard: mbH610.id, ram: ramDdr4.id, storage: storageItem.id,
    gpu: '', cabinet: cabinetItem.id, psu: psu550.id
  };
  const query = builder.encodeSelections(selections);
  assert.ok(query.includes('cpu=em-pc-cpu-i3-12100'));
  const decoded = builder.decodeSelections('?' + query);
  for (const slot of builder.SLOT_DEFS) {
    assert.equal(decoded[slot.key], selections[slot.key], `${slot.key} must survive share URL encode/decode`);
  }
  const shareUrl = builder.buildShareUrl(selections, { origin: 'https://electromart.in', pathname: '/pc-builder.html' });
  assert.equal(shareUrl, `https://electromart.in/pc-builder.html?${query}`);
  const sanitized = builder.sanitizeSelections(builder.buildCatalog([]), { cpu: 'unknown-id', motherboard: mbH610.id });
  assert.equal(sanitized.cpu, '');
  assert.equal(sanitized.motherboard, mbH610.id);

  const saveStore = createStorage();
  assert.equal(builder.saveState(saveStore, selections), true);
  assert.ok(saveStore.getItem(builder.BUILDER_STORAGE_KEY).includes('em-pc-cpu-i3-12100'));
  const loaded = builder.loadSavedState(saveStore);
  assert.equal(loaded.cpu, selections.cpu);
  assert.equal(loaded.psu, selections.psu);

  const cartStore = createStorage();
  const resolvedParts = builder.resolveSelections(builder.buildCatalog([]), selections);
  const addResult = builder.addBuildToCart(resolvedParts, cartStore);
  assert.equal(addResult.ok, true);
  assert.equal(addResult.added.length, 6);
  const cart = JSON.parse(cartStore.getItem(builder.CART_STORAGE_KEY));
  const savedCatalog = JSON.parse(cartStore.getItem(builder.CATALOG_STORAGE_KEY));
  assert.equal(cart[cpuI3.id], 1);
  assert.equal(cart[psu550.id], 1);
  assert.equal(savedCatalog[cpuI3.id].price, cpuI3.price);
  assert.equal(savedCatalog[cpuI3.id].listPrice, cpuI3.mrp);
  builder.addBuildToCart(resolvedParts, cartStore);
  assert.equal(JSON.parse(cartStore.getItem(builder.CART_STORAGE_KEY))[cpuI3.id], 2);
  const badCartStore = createStorage();
  const badAdd = builder.addBuildToCart({ cpu: cpuI3 }, badCartStore);
  assert.equal(badAdd.ok, false);
  assert.equal(badCartStore.getItem(builder.CART_STORAGE_KEY), null, 'incomplete builds must never mutate the cart');

  assert.match(builder.translate('p98_builder_title', {}, 'hi'), /[\u0900-\u097F]/);
  assert.equal(builder.translate('p98_missing_parts', { parts: 'RAM' }, 'en'), 'Missing essential parts: RAM');
  assert.equal(builder.translate('p98_psu_low', { psu: 350, load: 500 }, 'en'), 'Power supply 350W is below the estimated 500W load.');

  /* Live DOM initialization, slot selection and summary/cart wiring */
  builder.init();
  await Promise.resolve();
  await Promise.resolve();
  builder._applyCatalog(fixture);

  const cpuSelect = elementMap.get('cpuSelect');
  const caseSelect = elementMap.get('caseSelect');
  assert.ok(cpuSelect.innerHTML.includes('em-pc-cpu-i3-12100'), 'CPU dropdown must include catalog fallback options');
  assert.ok(cpuSelect.innerHTML.includes('api-cpu'), 'CPU dropdown must include normalized API options');
  assert.equal(caseSelect.innerHTML.includes('api-huge'), false, 'filtered cabinet must not render in the dropdown');
  assert.equal(elementMap.get('addBuildBtn').disabled, true, 'Add Build must start disabled on an empty build');

  const chooseSlot = (slot, id) => {
    const def = builder.SLOT_DEFS.find((entry) => entry.key === slot);
    const select = elementMap.get(def.selectId);
    select.value = id;
    select.dispatch('change');
  };
  chooseSlot('cpu', cpuI3.id);
  assert.equal(builder.getState().selections.cpu, cpuI3.id, 'slot change must update builder state');
  assert.ok(elementMap.get('summaryList').innerHTML.includes('Intel Core i3-12100'), 'summary must list the chosen CPU');
  chooseSlot('motherboard', mbH610.id);
  chooseSlot('ram', ramDdr4.id);
  chooseSlot('storage', storageItem.id);
  chooseSlot('cabinet', cabinetItem.id);
  chooseSlot('psu', psu550.id);

  const liveState = builder.getState();
  const liveParts = builder.resolveSelections(liveState.catalog, liveState.selections);
  const liveTotals = builder.calculateBundleTotals(liveParts);
  assert.equal(liveTotals.itemCount, 6);
  assert.equal(elementMap.get('totalPrice').textContent, builder.formatMoney(liveTotals.bundlePrice));
  assert.equal(elementMap.get('pcTotalMrp').textContent, builder.formatMoney(liveTotals.totalMrp));
  assert.equal(elementMap.get('pcBundlePrice').textContent, builder.formatMoney(liveTotals.bundlePrice));
  assert.equal(elementMap.get('pcTotalSavings').textContent, builder.formatMoney(liveTotals.totalSavings));
  assert.equal(elementMap.get('pcEstimatedLoad').textContent, '150W');
  assert.equal(elementMap.get('addBuildBtn').disabled, false, 'complete compatible build must enable Add Complete Build to Cart');
  assert.match(elementMap.get('compatibilityBox').innerHTML, /pc-badge--ok/);
  const persisted = JSON.parse(fakeStorage.getItem(builder.BUILDER_STORAGE_KEY));
  assert.equal(persisted.selections.cpu, cpuI3.id, 'slot selections must persist to localStorage');

  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (callback) => { callback(); return 0; };
  elementMap.get('addBuildBtn').dispatch('click');
  globalThis.setTimeout = realSetTimeout;
  assert.equal(elementMap.get('pcBuildStatus').textContent, dictionaries.en.p98_build_added);
  const liveCart = JSON.parse(fakeStorage.getItem(builder.CART_STORAGE_KEY));
  assert.equal(liveCart[cpuI3.id], 1, 'Add Complete Build must write selected components to the cart');
  assert.ok(syncCartCountCalls >= 1, 'Add Complete Build must sync the header cart count');

  console.log('  [PASS] PC Builder catalog, compatibility, totals, persistence, share URL, DOM and cart verified.');
  console.log('======================================================================');
  console.log('✓ ALL PHASE 98 CUSTOM PC BUILDER & FBT CHECKS PASSED');
  console.log('======================================================================');
})().catch((error) => {
  for (const [name, descriptor] of Object.entries(originalDescriptors)) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
  console.error(error);
  process.exit(1);
});
