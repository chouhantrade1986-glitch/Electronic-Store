/* ==========================================================================
   ElectroMart — Phase 97 Smart Product Comparison Drawer & EMI Calculator
   --------------------------------------------------------------------------
   Locks the Phase 97 feature contract:

     1. Compare controller enforces a hard maximum of 3 products, dedupes,
        validates input, persists to storage and hydrates safely.
     2. Comparison highlights best price, best discount and top rating and
        renders Price, Discount, Rating, Stock Availability, Category/Brand
        and Key Specs rows.
     3. Shared card scanner enhances product cards with a Compare toggle and
        the floating bar + accessible modal render, dismiss and clear safely.
     4. PDP EMI & Savings Calculator supports tenures 3/6/9/12/18/24, exact
        reducing-balance EMI math, No-Cost vs Standard previews, MRP savings
        and eligibility bounds.
     5. All 47 Phase 97 keys exist in all 11 languages with pure ElectroMart
        branding, zero raw-key leaks and correct regional scripts.
     6. HTML, CSS and script wiring is present on storefront card pages,
        including product-detail.html, and deliberately absent on compare.html.
   ========================================================================== */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

console.log('======================================================================');
console.log('=== Phase 97 — Product Comparison Drawer & Interactive EMI ===========');
console.log('======================================================================');

function visibleText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
const LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;
const EN_KEYS = [
  'p97_compare', 'p97_compare_added', 'p97_compare_added_toast', 'p97_compare_bar_label',
  'p97_compare_bar_title', 'p97_compare_best_discount', 'p97_compare_best_price',
  'p97_compare_best_rating', 'p97_compare_browse', 'p97_compare_category_brand',
  'p97_compare_clear_all', 'p97_compare_close', 'p97_compare_discount', 'p97_compare_dismiss',
  'p97_compare_empty', 'p97_compare_feature', 'p97_compare_in_stock', 'p97_compare_key_specs',
  'p97_compare_limit', 'p97_compare_modal_label', 'p97_compare_modal_title', 'p97_compare_now',
  'p97_compare_out_of_stock', 'p97_compare_price', 'p97_compare_rating', 'p97_compare_remove',
  'p97_compare_remove_named', 'p97_compare_removed_toast', 'p97_compare_selected', 'p97_compare_stock',
  'p97_emi_hub_link', 'p97_emi_ineligible', 'p97_emi_interest', 'p97_emi_months',
  'p97_emi_mrp_savings_label', 'p97_emi_no_cost', 'p97_emi_per_month', 'p97_emi_rate_note',
  'p97_emi_savings_badge', 'p97_emi_selected_tenure', 'p97_emi_standard', 'p97_emi_subtitle',
  'p97_emi_tenure_aria', 'p97_emi_tenure_group', 'p97_emi_title', 'p97_emi_total',
  'p97_emi_updated'
];

/* --------------------------------------------------------------------------
   1. Files, syntax and dictionary coverage (11 languages, pure branding)
   -------------------------------------------------------------------------- */
for (const file of ['compare-drawer.js', 'compare-drawer.css', 'pdp-emi-calculator.js']) {
  assert.ok(fs.existsSync(path.join(root, file)), `${file} must exist`);
}
for (const file of ['compare-drawer.js', 'pdp-emi-calculator.js', 'product-detail.js', 'translations.js']) {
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

const scriptKeySet = new Set();
for (const file of ['compare-drawer.js', 'pdp-emi-calculator.js', 'product-detail.html']) {
  for (const match of read(file).matchAll(/\bp97_(?:compare|emi)[a-z0-9_]*\b/g)) {
    if (match[0] === 'p97_compare_') continue;
    scriptKeySet.add(match[0]);
  }
}
for (const key of EN_KEYS) {
  assert.ok(scriptKeySet.has(key), `Phase 97 script contract is missing key ${key}`);
}
assert.equal(EN_KEYS.length, 47, 'Phase 97 key inventory must remain stable');
for (const lang of LANGS) {
  const dict = dictionaries[lang];
  assert.ok(dict && typeof dict === 'object', `missing dictionary for ${lang}`);
  for (const key of EN_KEYS) {
    const value = dict[key];
    assert.equal(typeof value, 'string', `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    assert.notEqual(value.trim(), key, `${lang}.${key} must not leak the raw key`);
    assert.doesNotMatch(value, FORBIDDEN_BRAND, `${lang}.${key} must not mention third-party marketplaces`);
  }
  assert.ok(lang === 'en' || /\{[a-z]+\}/.test(dict.p97_compare_selected) === /\{[a-z]+\}/.test(dictionaries.en.p97_compare_selected), `${lang} compare count placeholder must match English`);
  const p97Keys = Object.keys(dict).filter((key) => /^p97_/.test(key));
  assert.ok(p97Keys.length >= EN_KEYS.length, `${lang} must expose all Phase 97 keys`);
}
assert.notEqual(dictionaries.hi.p97_compare, dictionaries.en.p97_compare, 'Hindi Compare label must be localized');
assert.notEqual(dictionaries.ta.p97_emi_title, dictionaries.en.p97_emi_title, 'Tamil EMI title must be localized');
assert.notEqual(dictionaries.ur.p97_emi_title, dictionaries.en.p97_emi_title, 'Urdu EMI title must be localized');
assert.match(dictionaries.hi.p97_emi_title, /[\u0900-\u097F]/, 'Hindi EMI title must use Devanagari');
assert.match(dictionaries.ta.p97_emi_title, /[\u0B80-\u0BFF]/, 'Tamil EMI title must use Tamil script');
assert.match(dictionaries.te.p97_compare, /[\u0C00-\u0C7F]/, 'Telugu Compare label must use Telugu script');
assert.match(dictionaries.kn.p97_compare, /[\u0C80-\u0CFF]/, 'Kannada Compare label must use Kannada script');
assert.match(dictionaries.ml.p97_compare, /[\u0D00-\u0D7F]/, 'Malayalam Compare label must use Malayalam script');
assert.match(dictionaries.bn.p97_compare, /[\u0980-\u09FF]/, 'Bengali Compare label must use Bengali script');
assert.match(dictionaries.mr.p97_compare, /[\u0900-\u097F]/, 'Marathi Compare label must use Devanagari');
assert.match(dictionaries.ur.p97_compare, /[\u0600-\u06FF]/, 'Urdu Compare label must use Urdu script');
assert.match(dictionaries.pa.p97_compare, /[\u0A00-\u0A7F]/, 'Punjabi Compare label must use Gurmukhi');
assert.match(dictionaries.gu.p97_compare, /[\u0A80-\u0AFF]/, 'Gujarati Compare label must use Gujarati script');
for (const value of [...Object.values(dictionaries.en).filter((v) => typeof v === 'string' && /^p97_/.test(v))]) {
  assert.doesNotMatch(value, /\bundefined\b|\bnull\b/i, 'English Phase 97 copy must not leak undefined/null');
}
assert.ok(translationsSrc.includes('Phase 97'), 'translations.js must keep the Phase 97 dictionary block');
console.log(`  [PASS] All 11 languages cover ${EN_KEYS.length} Phase 97 keys with pure ElectroMart branding.`);

/* --------------------------------------------------------------------------
   2. Static HTML / CSS wiring across storefront and PDP
   -------------------------------------------------------------------------- */
const STOREFRONT_PAGES = [
  'index.html', 'products.html', 'best-sellers.html', 'todays-deals.html', 'wishlist.html',
  'computers.html', 'laptops.html', 'printers.html', 'desktops.html', 'laptop.html', 'printer.html',
  'renewed.html', 'smarthome.html', 'creator-studio.html', 'live-shopping.html', 'buy-again.html',
  'brands.html', 'loyalty.html', 'product-detail.html',
  'barebone-desktop.html', 'branded-desktop.html', 'cabinet.html', 'cabinet-fan.html', 'cpu-fan.html',
  'cpu-processor.html', 'desktop-ram-memory.html', 'graphics-card-gpu.html', 'motherboard.html',
  'power-supply-smps.html', 'ups-ups-batteries.html'
];
for (const file of STOREFRONT_PAGES) {
  const html = read(file);
  assert.ok(html.includes('compare-drawer.css?v=20261218a'), `${file} must load compare-drawer.css`);
  assert.ok(html.includes('compare-drawer.js?v=20261218a'), `${file} must load compare-drawer.js`);
  const cssIndex = html.indexOf('compare-drawer.css?v=20261218a');
  const headEnd = html.indexOf('</head>');
  assert.ok(cssIndex > -1 && cssIndex < headEnd, `${file} compare CSS must live in <head>`);
  const jsIndex = html.indexOf('compare-drawer.js?v=20261218a');
  const bodyStart = html.indexOf('<body');
  assert.ok(jsIndex > bodyStart, `${file} compare script must live inside <body>`);
}
const comparePage = read('compare.html');
assert.ok(!comparePage.includes('compare-drawer.js'), 'compare.html must keep the Phase 19 compare hub without collision');
assert.ok(!comparePage.includes('compare-drawer.css'), 'compare.html must not load the Phase 97 drawer styles');
const compareDrawerSource = read('compare-drawer.js');
const compareSkipLine = compareDrawerSource.split('\n').find((line) => line.includes('.test(path)') && line.includes('compare'));
assert.ok(compareSkipLine && compareSkipLine.includes('html$'), 'compare-drawer.js must guard compare.html auto-enhancement with a path expression');

const pdpHtml = read('product-detail.html');
for (const id of [
  'pdpEMICallout', 'pdpEmiCalculator', 'pdpEmiResults', 'pdpEmiEligibilityNote', 'pdpEmiRateNote',
  'pdpEmiNoCostMonthly', 'pdpEmiNoCostTotal', 'pdpEmiStandardMonthly', 'pdpEmiStandardTotal',
  'pdpEmiInterest', 'pdpEmiMrpSavings', 'pdpEmiSavingsPercent', 'pdpEmiSelectedTenure', 'pdpEmiResultStatus',
  'pdpEmiTenureGroupLabel'
]) {
  assert.ok(pdpHtml.includes(`id="${id}"`), `product-detail.html must include #${id}`);
}
for (const tenure of [3, 6, 9, 12, 18, 24]) {
  assert.ok(pdpHtml.includes(`data-emi-tenure="${tenure}"`), `PDP EMI calculator must offer ${tenure}-month tenure`);
}
assert.ok(pdpHtml.indexOf('id="pdpEMICallout"') < pdpHtml.indexOf('id="pdpEmiCalculator"'), 'EMI calculator must follow the EMI callout');
assert.ok(pdpHtml.indexOf('pdp-emi-calculator.js?v=20261218a') > -1, 'product-detail.html must load pdp-emi-calculator.js');
assert.ok(pdpHtml.indexOf('pdp-emi-calculator.js?v=20261218a') < pdpHtml.indexOf('product-detail.js?v=20261218a'), 'pdp-emi-calculator.js must load before product-detail.js');
assert.ok(pdpHtml.includes('<script src="renewed.js"></script>'), 'Protected exact renewed.js script tag must stay intact');
assert.ok(pdpHtml.includes('ElectroMart\'s <span class="ac-accent">Choice</span>'), 'ElectroMart Choice badge markup must stay intact');
assert.doesNotMatch(visibleText(pdpHtml), FORBIDDEN_BRAND, 'product-detail.html visible copy must stay pure ElectroMart');
assert.ok(read('product-detail.js').includes('window.renderPdpEmiCalculator(product)'), 'product-detail.js must call the Phase 97 EMI renderer');

const drawerCss = read('compare-drawer.css');
for (const token of [
  '.em-compare-toggle', '.em-compare-bar', '.em-compare-modal', '.em-compare-dialog',
  '.em-compare-table', '.em-compare-best-cell', '.em-compare-best-badge',
  '[hidden]', ':focus-visible', 'prefers-reduced-motion', '@media (max-width: 720px)',
  'html[dir="rtl"]'
]) {
  assert.ok(drawerCss.includes(token), `compare-drawer.css must include ${token}`);
}
const pdpCss = read('product-detail.css');
for (const token of [
  '.pdp-emi-calculator', '.pdp-emi-calc-tenures', '.pdp-emi-tenure-btn', '.pdp-emi-plan--nocost',
  '.pdp-emi-calc-savings', 'prefers-reduced-motion', '@media (max-width: 420px)'
]) {
  assert.ok(pdpCss.includes(token), `product-detail.css must include ${token}`);
}
console.log(`  [PASS] ${STOREFRONT_PAGES.length} storefront pages + PDP EMI markup/styles/scripts wired cleanly.`);

/* --------------------------------------------------------------------------
   3. Minimal DOM kit for runtime contract tests
   -------------------------------------------------------------------------- */
function createStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(String(key)); },
    _map: map
  };
}

function createFakeDom() {
  class FakeElement {
    constructor(tagName, doc) {
      this.tagName = String(tagName || 'div').toUpperCase();
      this.nodeType = 1;
      this.doc = doc;
      this.attrs = Object.create(null);
      this.children = [];
      this.parentNode = null;
      this.hidden = false;
      this.textContent = '';
      this._innerHTML = '';
      this._id = '';
      this._classes = new Set();
      this._listeners = Object.create(null);
      const self = this;
      this.classList = {
        add() { for (const name of arguments) self._classes.add(name); },
        remove() { for (const name of arguments) self._classes.delete(name); },
        contains(name) { return self._classes.has(name); },
        toggle(name, force) {
          const next = force === undefined ? !self._classes.has(name) : Boolean(force);
          if (next) self._classes.add(name); else self._classes.delete(name);
          return next;
        }
      };
    }
    get id() { return this._id; }
    set id(value) {
      this._id = String(value || '');
      if (this.doc && this._id) this.doc.byId[this._id] = this;
    }
    get className() { return Array.from(this._classes).join(' '); }
    set className(value) {
      this._classes = new Set(String(value || '').split(/\s+/).filter(Boolean));
    }
    set innerHTML(value) {
      this._innerHTML = String(value == null ? '' : value);
    }
    get innerHTML() { return this._innerHTML; }
    setAttribute(name, value) {
      const key = String(name);
      if (key === 'id') { this.id = value; return; }
      if (key === 'class') { this.className = value; return; }
      this.attrs[key] = String(value);
    }
    getAttribute(name) {
      const key = String(name);
      if (key === 'id') return this._id || null;
      if (key === 'class') return this.className || null;
      return Object.prototype.hasOwnProperty.call(this.attrs, key) ? this.attrs[key] : null;
    }
    hasAttribute(name) { return this.getAttribute(name) !== null; }
    appendChild(child) {
      if (!child) return child;
      child.parentNode = this;
      this.children.push(child);
      if (child._id && this.doc) this.doc.byId[child._id] = child;
      return child;
    }
    addEventListener(type, handler) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(handler);
    }
    contains(node) {
      let current = node;
      while (current) {
        if (current === this) return true;
        current = current.parentNode;
      }
      return false;
    }
    _findAll(predicate, out) {
      out = out || [];
      for (const child of this.children) {
        if (predicate(child)) out.push(child);
        child._findAll(predicate, out);
      }
      return out;
    }
    _matchesSimple(selector) {
      selector = String(selector || '').trim();
      if (!selector) return false;
      if (selector.startsWith('.')) return this._classes.has(selector.slice(1));
      if (selector.startsWith('#')) return this._id === selector.slice(1);
      return this.tagName === selector.toUpperCase();
    }
    querySelectorAll(selector) {
      const parts = String(selector || '').split(',').map((part) => part.trim()).filter(Boolean);
      return this._findAll((child) => parts.some((part) => child._matchesSimple(part)));
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] || null;
    }
    focus() { if (this.doc) this.doc.activeElement = this; }
  }

  const doc = {
    readyState: 'complete',
    byId: Object.create(null),
    listeners: Object.create(null),
    activeElement: null,
    _cards: [],
    _toggleButtons: [],
    createElement(tagName) { return new FakeElement(tagName, doc); },
    getElementById(id) { return doc.byId[id] || null; },
    addEventListener(type, handler) {
      if (!doc.listeners[type]) doc.listeners[type] = [];
      doc.listeners[type].push(handler);
    },
    querySelectorAll(selector) {
      if (String(selector).includes('[data-em-compare-toggle]')) return doc._toggleButtons;
      return doc._cards;
    },
    querySelector() { return null; }
  };
  doc.body = new FakeElement('body', doc);
  return { doc, FakeElement };
}

/* --------------------------------------------------------------------------
   4. Compare drawer pure controller, math, highlights and extraction
   -------------------------------------------------------------------------- */
const drawerStorage = createStorage();
const compareDom = createFakeDom();
for (const id of ['emCompareModalTitle', 'emCompareModalDesc', 'emCompareModalClose', 'emCompareModalBody', 'emCompareToast']) {
  const stub = compareDom.doc.createElement('div');
  stub.id = id;
}
let storageListener = null;
const compareSandbox = {
  document: compareDom.doc,
  localStorage: drawerStorage,
  EM_TRANSLATIONS: dictionaries,
  TRANSLATIONS: dictionaries,
  location: { pathname: '/products.html' },
  setTimeout: () => 1,
  clearTimeout() {},
  addEventListener(type, handler) { if (type === 'storage') storageListener = handler; },
  console
};
vm.createContext(compareSandbox);
vm.runInContext(read('compare-drawer.js'), compareSandbox);
const CompareDrawer = compareSandbox.ElectroMartCompareDrawer;
assert.ok(CompareDrawer, 'window.ElectroMartCompareDrawer must be exposed');
assert.equal(CompareDrawer.STORAGE_KEY, 'electromart_compare_drawer_v1');
assert.equal(CompareDrawer.MAX_COMPARE_ITEMS, 3);

function product(id, price, mrp, rating, stock, extra) {
  return Object.assign({
    id,
    name: 'Product ' + id,
    brand: 'ElectroMart',
    category: 'Laptops',
    price,
    mrp,
    rating,
    stock,
    inStock: stock > 0,
    image: id + '.svg',
    url: 'product-detail.html?id=' + id,
    specs: '16GB RAM'
  }, extra || {});
}

const A = product('A', 50000, 60000, 4.2, 5, { brand: 'ElectroMart', category: 'Laptops', specs: '16GB RAM' });
const B = product('B', 40000, 50000, 4.8, 0, { brand: 'ElectroMart', category: 'Ultrabooks', specs: '8GB RAM', inStock: false });
const C = product('C', 30000, 45000, 4.5, 2, { brand: 'NovaTech', category: 'Chromebooks', specs: '4GB RAM', inStock: true });
const D = product('D', 25000, 25000, 4.0, 1);

const isolatedStorage = createStorage();
const controller = CompareDrawer.createController({ storage: isolatedStorage });
assert.equal(controller.maxItems, 3);
assert.equal(controller.toggle(A).added, true);
assert.equal(controller.toggle(B).added, true);
assert.equal(controller.toggle(A).removed, true, 'toggling a selected product must remove it');
assert.equal(controller.isSelected('A'), false);
assert.equal(controller.toggle(A).added, true);
assert.equal(controller.toggle(C).added, true);
const limitResult = controller.toggle(D);
assert.equal(limitResult.ok, false, '4th product must be rejected');
assert.equal(limitResult.reason, 'limit');
assert.equal(controller.getAll().length, 3, 'compare list must never exceed 3 items');
assert.equal(JSON.parse(isolatedStorage.getItem(CompareDrawer.STORAGE_KEY)).length, 3, 'persistence must store exactly 3 items');
const duplicate = controller.toggle(Object.assign({}, A, { name: 'A duplicate' }));
assert.equal(duplicate.removed, true, 'duplicate ID must toggle/remove instead of duplicating');
assert.equal(controller.getAll().length, 2);
assert.equal(controller.toggle(D).added, true);
assert.equal(controller.getAll().length, 3);
assert.equal(controller.remove('B').removed, true);
assert.equal(controller.getAll().length, 2);
const hydrated = CompareDrawer.createController({ storage: isolatedStorage });
assert.deepEqual(Array.from(hydrated.getAll()).map((item) => item.id).sort(), ['C', 'D'], 'controller must hydrate persisted selections');

const overflowStorage = createStorage({
  [CompareDrawer.STORAGE_KEY]: JSON.stringify([A, B, C, D, { id: '' }, null])
});
const overflow = CompareDrawer.createController({ storage: overflowStorage });
assert.equal(overflow.getAll().length, 3, 'stale storage with >3 entries must be clamped safely');
const corruptStorage = createStorage({ [CompareDrawer.STORAGE_KEY]: '{not valid json' });
assert.equal(CompareDrawer.createController({ storage: corruptStorage }).getAll().length, 0, 'corrupt storage must not crash');

assert.equal(CompareDrawer.toggleProduct(A).added, true, 'default drawer must add A');
assert.equal(CompareDrawer.toggleProduct(B).added, true, 'default drawer must add B');
assert.equal(CompareDrawer.toggleProduct(C).added, true, 'default drawer must add C');
assert.equal(CompareDrawer.isSelected('A'), true, '1st selected product must be visible on the drawer');
assert.equal(CompareDrawer.toggleProduct(D).ok, false, 'API must also block a 4th selection');
assert.equal(CompareDrawer.getItems().length, 3);

const highlights = CompareDrawer.computeHighlights([A, B, C]);
assert.equal(highlights.bestPriceId, 'C', 'lowest price must be highlighted');
assert.equal(highlights.bestRatingId, 'B', 'highest rating must be highlighted');
assert.equal(highlights.bestDiscountId, 'C', 'highest discount percentage must be highlighted');
const rows = CompareDrawer.buildComparisonRows([A, B, C]);
assert.deepEqual(Array.from(rows).map((row) => row.key), ['price', 'discount', 'rating', 'stock', 'categoryBrand', 'specs']);
const rowByKey = Object.fromEntries(Array.from(rows).map((row) => [row.key, row]));
const cellValues = (rowKey, field) => Array.from(rowByKey[rowKey].values).map((cell) => cell[field]);
assert.deepEqual(cellValues('price', 'display'), ['₹50,000', '₹40,000', '₹30,000']);
assert.deepEqual(cellValues('price', 'isBest'), [false, false, true]);
assert.deepEqual(cellValues('discount', 'display'), ['-17%', '-20%', '-33%']);
assert.deepEqual(cellValues('discount', 'isBest'), [false, false, true]);
assert.deepEqual(cellValues('rating', 'display'), ['4.2 ★', '4.8 ★', '4.5 ★']);
assert.deepEqual(cellValues('rating', 'isBest'), [false, true, false]);
assert.deepEqual(cellValues('stock', 'display'), ['In Stock', 'Out of Stock', 'In Stock']);
assert.equal(rowByKey.categoryBrand.values[2].display, 'Chromebooks · NovaTech');
assert.equal(rowByKey.specs.values[0].display, '16GB RAM');
assert.ok(CompareDrawer.discountPercent({ price: 45999, mrp: 59999 }) === 23, 'discount percentage must round correctly');
assert.equal(CompareDrawer.validateProduct({ id: 'X', price: '12000', mrp: '9000' }).mrp, 12000, 'MRP below price must clamp up to price');

// Card data extraction fallback (works even when product is not in EM_CATALOG).
const fakeCard = {
  className: 'product-card',
  textContent: 'ElectroMart Test Laptop ₹45,999 ₹59,999 4.4',
  getAttribute(name) { return name === 'data-product-id' ? 'card-77' : null; },
  querySelector(selector) {
    if (selector === 'img') return { getAttribute: () => 'laptop.jpg' };
    if (selector.includes('.price-now')) return { textContent: '₹45,999', getAttribute: () => null };
    if (selector.includes('.list-price-inline')) return { textContent: '₹59,999' };
    if (selector.includes('.dept-rating')) return { textContent: '4.4 out of 5' };
    if (selector.includes('.product-brand')) return { textContent: 'by ElectroMart' };
    if (selector.includes('.dept-category')) return { textContent: 'Laptops' };
    if (selector.includes('.amz-shelf-product-title')) return { textContent: 'ElectroMart Test Laptop' };
    return null;
  },
  querySelectorAll(selector) {
    if (selector.includes('.dept-spec')) return [{ textContent: '16GB DDR4' }, { textContent: '512GB SSD' }];
    return [];
  }
};
const extracted = CompareDrawer.extractProductFromCard(fakeCard, 'card-77');
assert.ok(extracted, 'extractProductFromCard must parse card DOM without catalog metadata');
assert.equal(extracted.id, 'card-77');
assert.equal(extracted.name, 'ElectroMart Test Laptop');
assert.equal(extracted.brand, 'ElectroMart');
assert.equal(extracted.category, 'Laptops');
assert.equal(extracted.price, 45999);
assert.equal(extracted.mrp, 59999);
assert.equal(extracted.rating, 4.4);
assert.equal(extracted.specs, '16GB DDR4 · 512GB SSD');
assert.equal(extracted.inStock, true);
assert.equal(extracted.image, 'laptop.jpg');

// Runtime bar, modal, toggle sync and scanner.
assert.equal(compareDom.doc.getElementById('emCompareBar').hidden, false, 'floating bar must be visible with 3 selections');
const barHtml = compareDom.doc.getElementById('emCompareBar').innerHTML;
assert.equal(compareDom.doc.getElementById('emCompareBar').getAttribute('aria-label'), dictionaries.en.p97_compare_bar_label, 'bar must set accessible label');
assert.equal(compareDom.doc.getElementById('emCompareBar').getAttribute('role'), 'region', 'bar must expose region role');
assert.ok(barHtml.includes('Compare Now'), 'bar must render Compare Now');
assert.ok(barHtml.includes('Clear All'), 'bar must render Clear All');
assert.ok(barHtml.includes('3 of 3 selected') || barHtml.includes('3 of 3'), 'bar must show selection count');
assert.equal((barHtml.match(/data-em-compare-remove=/g) || []).length, 3, 'bar must render a remove button per selected product');
assert.equal((barHtml.match(/<img /g) || []).length, 3, 'bar must render a thumbnail per selected product');
assert.match(barHtml, /width="40" height="40" loading="lazy" decoding="async"/, 'bar thumbnails must be sized, lazy and async');

CompareDrawer.openModal();
assert.equal(compareDom.doc.getElementById('emCompareModal').hidden, false, 'modal must open');
assert.equal(compareDom.doc.body.classList.contains('em-compare-modal-open'), true, 'modal must lock body scroll');
assert.equal(compareDom.doc.getElementById('emCompareModalTitle').textContent, dictionaries.en.p97_compare_modal_title);
assert.equal(compareDom.doc.getElementById('emCompareModalDesc').textContent, dictionaries.en.p97_compare_modal_label);
assert.equal(compareDom.doc.getElementById('emCompareModalClose').getAttribute('aria-label'), dictionaries.en.p97_compare_close);
const modalHtml = compareDom.doc.getElementById('emCompareModalBody').innerHTML;
for (const expected of [
  'data-compare-row="price"', 'data-compare-row="discount"', 'data-compare-row="rating"',
  'data-compare-row="stock"', 'data-compare-row="categoryBrand"', 'data-compare-row="specs"',
  'em-compare-best-badge', 'Best Price', 'Top Rated', 'Best Discount',
  '₹50,000', '₹40,000', '₹30,000', '-17%', '-20%', '-33%', '4.2 ★', '4.8 ★', '4.5 ★',
  'In Stock', 'Out of Stock', 'Chromebooks · NovaTech', '16GB RAM', 'data-product-id="A"',
  'product-detail.html?id=A'
]) {
  assert.ok(modalHtml.includes(expected), `modal must render ${expected}`);
}
assert.ok(modalHtml.includes('data-best="price"'), 'modal must flag the best-price cell');
assert.ok(modalHtml.includes('data-best="rating"'), 'modal must flag the top-rated cell');
assert.match(modalHtml, /class="em-compare-product-remove"[^>]*aria-label="Remove Product A from comparison"/, 'modal remove buttons must be labelled');
CompareDrawer.closeModal();
assert.equal(compareDom.doc.getElementById('emCompareModal').hidden, true, 'modal must close');
assert.equal(compareDom.doc.body.classList.contains('em-compare-modal-open'), false, 'modal close must release scroll lock');

// Scanner must enhance cards once with a labelled Compare toggle.
const scanCard = compareDom.doc.createElement('article');
scanCard.className = 'product-card';
scanCard.setAttribute('data-product-id', 'card-77');
const scanHost = compareDom.doc.createElement('div');
scanHost.className = 'content';
scanCard.appendChild(scanHost);
scanCard.querySelector = (selector) => (String(selector).includes('.content') ? scanHost : null);
compareDom.doc._cards = [scanCard];
CompareDrawer.scanCards();
assert.equal(scanCard.getAttribute('data-em-compare-enhanced'), 'true', 'scanner must mark enhanced cards');
assert.equal(scanHost.children.length, 1, 'scanner must inject exactly one toggle wrapper');
const toggleWrap = scanHost.children[0];
assert.ok(toggleWrap.className.includes('em-compare-toggle-wrap'));
const toggleBtn = toggleWrap.children[0];
assert.equal(toggleBtn.getAttribute('data-em-compare-toggle'), 'card-77');
assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false');
assert.ok(toggleBtn.innerHTML.includes('Compare'), 'toggle must show the Compare label');
CompareDrawer.scanCards();
assert.equal(scanHost.children.length, 1, 'scanner must be idempotent');

// Language switching must re-render translated bar copy.
compareSandbox.localStorage.setItem('electromart_lang_v1', 'hi');
compareSandbox.localStorage.setItem('electromart_lang', 'hi');
CompareDrawer.refresh();
assert.ok(compareDom.doc.getElementById('emCompareBar').innerHTML.includes(dictionaries.hi.p97_compare_clear_all), 'bar must localize to Hindi');
assert.ok(compareDom.doc.getElementById('emCompareBar').innerHTML.includes(dictionaries.hi.p97_compare_now), 'Compare Now must localize to Hindi');
compareSandbox.localStorage.setItem('electromart_lang_v1', 'en');
compareSandbox.localStorage.setItem('electromart_lang', 'en');
CompareDrawer.refresh();

// Storage sync event must reload cross-tab state.
assert.ok(storageListener, 'storage event listener must be registered');
drawerStorage.setItem(CompareDrawer.STORAGE_KEY, JSON.stringify([A, B]));
storageListener({ key: CompareDrawer.STORAGE_KEY });
assert.equal(CompareDrawer.getItems().length, 2, 'storage events must hydrate the drawer');
assert.equal(compareDom.doc.getElementById('emCompareBar').hidden, false, 'synced selections must show the bar');
assert.equal((compareDom.doc.getElementById('emCompareBar').innerHTML.match(/data-em-compare-remove=/g) || []).length, 2, 'synced bar must render the new selection count');

// Dismissible floating bar and empty state.
const clickListeners = compareDom.doc.listeners.click || [];
assert.ok(clickListeners.length > 0, 'document click handler must be registered');
const dummyDismiss = { getAttribute: () => null };
const dismissTarget = {
  nodeType: 1,
  closest(selector) { return selector === '#emCompareBarDismiss' ? dummyDismiss : null; }
};
clickListeners[0]({ target: dismissTarget, preventDefault() {} });
assert.equal(compareDom.doc.getElementById('emCompareBar').hidden, true, 'dismiss button must hide the floating bar');
CompareDrawer.clearAll();
assert.equal(CompareDrawer.getItems().length, 0, 'Clear All must empty the compare list');
assert.equal(JSON.parse(drawerStorage.getItem(CompareDrawer.STORAGE_KEY)).length, 0, 'Clear All must persist empty list');
CompareDrawer.renderModal();
assert.ok(compareDom.doc.getElementById('emCompareModalBody').innerHTML.includes(dictionaries.en.p97_compare_empty), 'empty modal must show empty state');
assert.ok(compareDom.doc.getElementById('emCompareModalBody').innerHTML.includes('products.html'), 'empty modal must link to browse products');
console.log('  [PASS] Compare drawer max-3 enforcement, persistence, highlights, modal, scanner and bar verified.');

/* --------------------------------------------------------------------------
   5. PDP EMI & Savings Calculator: math, tenures, render and eligibility
   -------------------------------------------------------------------------- */
const emiMathSandbox = {
  localStorage: createStorage(),
  EM_TRANSLATIONS: dictionaries,
  console
};
vm.createContext(emiMathSandbox);
vm.runInContext(read('pdp-emi-calculator.js'), emiMathSandbox);
const PdpEmi = emiMathSandbox.ElectroMartPdpEmi;
assert.ok(PdpEmi, 'window.ElectroMartPdpEmi must be exposed');
assert.deepEqual(Array.from(PdpEmi.TENURES), [3, 6, 9, 12, 18, 24], 'tenures must be 3/6/9/12/18/24');
assert.equal(PdpEmi.DEFAULT_TENURE, 9);
assert.equal(PdpEmi.ILLUSTRATIVE_RATE, 13.5);
assert.ok(emiMathSandbox.ElectroMart && emiMathSandbox.ElectroMart.PdpEmiCalculator === PdpEmi, 'ElectroMart namespace must expose PdpEmiCalculator');

function expectedReducingEmi(principal, annualRate, months) {
  const monthlyRate = annualRate / 12 / 100;
  if (monthlyRate === 0) return principal / months;
  const growth = Math.pow(1 + monthlyRate, months);
  return (principal * monthlyRate * growth) / (growth - 1);
}
let previousNoCost = Infinity;
let previousStandard = Infinity;
for (const months of [3, 6, 9, 12, 18, 24]) {
  const plan = PdpEmi.buildPlan(100000, 120000, months, 13.5);
  const expectedMonthly = expectedReducingEmi(100000, 13.5, months);
  assert.equal(plan.tenureMonths, months);
  assert.ok(Math.abs(plan.standardMonthly - expectedMonthly) < 1e-6, `${months}-month EMI must match reducing-balance formula`);
  assert.equal(plan.standardMonthlyRounded, Math.floor(expectedMonthly + 0.5), `${months}-month rounded EMI must match`);
  assert.equal(plan.monthlyInstallment, Math.floor(expectedMonthly + 0.5), `${months}-month monthlyInstallment must be rounded`);
  assert.equal(plan.standardTotal, Math.round(expectedMonthly * months), `${months}-month total must round total payable`);
  assert.ok(Math.abs(plan.standardInterest - (expectedMonthly * months - 100000)) < 1e-6, `${months}-month interest must equal total minus principal`);
  assert.equal(plan.noCostMonthly, 100000 / months, `${months}-month No-Cost EMI must split principal evenly`);
  assert.equal(plan.noCostMonthlyRounded, Math.floor(100000 / months + 0.5));
  assert.equal(plan.noCostTotal, 100000);
  assert.equal(plan.noCostInterest, 0);
  assert.equal(plan.totalPayable, plan.standardTotal);
  assert.equal(plan.mrpSavings, 20000, 'MRP savings must equal list price minus selling price');
  assert.equal(plan.mrpSavingsPercent, 17, 'MRP savings percent must round to nearest integer');
  assert.equal(plan.eligible, true);
  assert.ok(plan.noCostMonthly < previousNoCost || months === 3, 'longer tenure must reduce No-Cost instalment');
  assert.ok(plan.standardMonthly < previousStandard || months === 3, 'longer tenure must reduce Standard EMI');
  previousNoCost = plan.noCostMonthly;
  previousStandard = plan.standardMonthly;
}
const zeroInterest = PdpEmi.calculateStandardEmi(120000, 0, 12);
assert.equal(zeroInterest.monthlyInstallment, 10000);
assert.equal(zeroInterest.totalAmount, 120000);
assert.equal(zeroInterest.totalInterest, 0);
const API = PdpEmi.calculateEmi({ price: 60000, listPrice: 75000, tenure: 6, annualRate: 13.5 });
assert.equal(API.tenureMonths, 6);
assert.equal(API.noCostMonthly, 10000);
assert.equal(PdpEmi.buildPlan(9999, 9999, 9, 13.5).eligible, false, 'price below ₹10,000 must be ineligible');
assert.equal(PdpEmi.buildPlan(10000, 10000, 9, 13.5).eligible, true, '₹10,000 minimum must be eligible');
assert.equal(PdpEmi.buildPlan(10000000, 10000000, 9, 13.5).eligible, true, '₹1,00,00,000 maximum must be eligible');
assert.equal(PdpEmi.buildPlan(10000001, 10000001, 9, 13.5).eligible, false, 'price above ₹1,00,00,000 must be ineligible');
assert.equal(PdpEmi.buildPlan(50000, 50000, 9, 13.5).mrpSavings, 0, 'MRP savings must never be negative');
assert.equal(PdpEmi.formatMoney(45999.4), '₹45,999');

// Runtime render on a fake PDP DOM.
const emiDom = createFakeDom();
const emiDoc = emiDom.doc;
const emiSection = emiDoc.createElement('section');
emiSection.id = 'pdpEmiCalculator';
emiSection.hidden = true;
const tenureButtons = [3, 6, 9, 12, 18, 24].map((months) => {
  const button = emiDoc.createElement('button');
  button.setAttribute('data-emi-tenure', String(months));
  button.setAttribute('aria-pressed', months === 9 ? 'true' : 'false');
  button.className = months === 9 ? 'pdp-emi-tenure-btn is-active' : 'pdp-emi-tenure-btn';
  emiSection.appendChild(button);
  return button;
});
emiSection.querySelectorAll = (selector) => (String(selector) === '[data-emi-tenure]' ? tenureButtons : []);
const emiIds = [
  'pdpEmiResults', 'pdpEmiEligibilityNote', 'pdpEmiRateNote', 'pdpEmiNoCostMonthly',
  'pdpEmiNoCostTotal', 'pdpEmiStandardMonthly', 'pdpEmiStandardTotal', 'pdpEmiInterest',
  'pdpEmiMrpSavings', 'pdpEmiSavingsPercent', 'pdpEmiSelectedTenure', 'pdpEmiResultStatus'
];
for (const id of emiIds) {
  const node = emiDoc.createElement('div');
  node.id = id;
}
const emiStorage = createStorage();
const emiSandbox = {
  document: emiDoc,
  localStorage: emiStorage,
  EM_TRANSLATIONS: dictionaries,
  TRANSLATIONS: dictionaries,
  setTimeout: () => 1,
  clearTimeout() {},
  console
};
vm.createContext(emiSandbox);
vm.runInContext(read('pdp-emi-calculator.js'), emiSandbox);
const PdpRuntime = emiSandbox.ElectroMartPdpEmi;
assert.equal(typeof emiSandbox.renderPdpEmiCalculator, 'function', 'window.renderPdpEmiCalculator must be exposed');
assert.equal(typeof emiSandbox.calculatePdpEmiPlan, 'function', 'window.calculatePdpEmiPlan must be exposed');

const renderPlan = PdpRuntime.renderPdpEmiCalculator({ price: 100000, mrp: 120000, name: 'Test Laptop' });
assert.ok(renderPlan, 'calculator must render for a priced product');
assert.equal(emiSection.hidden, false, 'calculator must unhide for a priced product');
assert.equal(emiSection.getAttribute('data-tenure'), '9', 'default tenure must be 9 months');
assert.equal(emiDoc.getElementById('pdpEmiResults').hidden, false);
assert.equal(emiDoc.getElementById('pdpEmiEligibilityNote').hidden, true);
assert.equal(emiDoc.getElementById('pdpEmiNoCostMonthly').textContent, '₹11,111 /mo');
assert.equal(emiDoc.getElementById('pdpEmiNoCostTotal').textContent, '₹1,00,000');
assert.equal(emiDoc.getElementById('pdpEmiStandardMonthly').textContent, '₹11,745 /mo');
assert.equal(emiDoc.getElementById('pdpEmiStandardTotal').textContent, '₹1,05,709');
assert.equal(emiDoc.getElementById('pdpEmiInterest').textContent, '₹5,709');
assert.equal(emiDoc.getElementById('pdpEmiMrpSavings').textContent, '₹20,000');
assert.equal(emiDoc.getElementById('pdpEmiSavingsPercent').textContent, 'You save 17% vs M.R.P.');
assert.equal(emiDoc.getElementById('pdpEmiSelectedTenure').textContent, '9 months at 13.5% p.a. illustrative');
assert.equal(emiDoc.getElementById('pdpEmiResultStatus').textContent, 'EMI calculation updated');
assert.ok(emiDoc.getElementById('pdpEmiRateNote').textContent.includes('13.5%'));
assert.equal(tenureButtons[2].getAttribute('aria-pressed'), 'true', 'default 9-month button must be pressed');
assert.equal(tenureButtons[2].classList.contains('is-active'), true);
assert.equal(tenureButtons[2].textContent, '9 months');
assert.equal(tenureButtons[0].textContent, '3 months');
assert.equal(tenureButtons[5].textContent, '24 months');

// Click a tenure button through the delegated document listener.
const clickHandler = (emiDoc.listeners.click || [])[0];
assert.equal(typeof clickHandler, 'function', 'EMI tenure click handler must be bound');
const btn12 = tenureButtons[3];
clickHandler({
  target: btn12,
  preventDefault() {}
});
assert.equal(PdpRuntime.getSelectedTenure(), 12, 'clicking 12 months must update selected tenure');
assert.equal(emiSection.getAttribute('data-tenure'), '12');
assert.equal(btn12.getAttribute('aria-pressed'), 'true');
assert.equal(btn12.classList.contains('is-active'), true);
assert.equal(tenureButtons[2].getAttribute('aria-pressed'), 'false');
const expected12 = expectedReducingEmi(100000, 13.5, 12);
assert.equal(emiDoc.getElementById('pdpEmiStandardMonthly').textContent, `₹${Math.floor(expected12 + 0.5).toLocaleString('en-IN')} /mo`);
assert.equal(emiDoc.getElementById('pdpEmiInterest').textContent, `₹${Math.round(expected12 * 12 - 100000).toLocaleString('en-IN')}`);
assert.equal(emiDoc.getElementById('pdpEmiSelectedTenure').textContent, '12 months at 13.5% p.a. illustrative');

// Language change re-renders localized month labels and per-month suffix.
emiStorage.setItem('electromart_lang_v1', 'hi');
emiStorage.setItem('electromart_lang', 'hi');
const languageChangeHandler = (emiDoc.listeners.languageChanged || [])[0];
assert.equal(typeof languageChangeHandler, 'function', 'EMI calculator must listen for languageChanged');
languageChangeHandler();
assert.equal(tenureButtons[0].textContent, dictionaries.hi.p97_emi_months.replace('{count}', '3'));
assert.ok(emiDoc.getElementById('pdpEmiNoCostMonthly').textContent.endsWith(' ' + dictionaries.hi.p97_emi_per_month), 'per-month suffix must localize to Hindi');
assert.ok(emiDoc.getElementById('pdpEmiSelectedTenure').textContent.includes('13.5'));
emiStorage.setItem('electromart_lang_v1', 'en');
emiStorage.setItem('electromart_lang', 'en');

// Ineligible and missing-price behavior.
const lowPlan = PdpRuntime.renderPdpEmiCalculator({ price: 5000, mrp: 7000 });
assert.equal(lowPlan.eligible, false);
assert.equal(emiDoc.getElementById('pdpEmiResults').hidden, true, 'results must hide when price is below EMI minimum');
assert.equal(emiDoc.getElementById('pdpEmiEligibilityNote').hidden, false, 'eligibility note must show below EMI minimum');
assert.equal(PdpRuntime.renderPdpEmiCalculator({ price: 0 }), null, 'zero price must not render');
assert.equal(emiSection.hidden, true, 'calculator must hide for zero price');
PdpRuntime.renderPdpEmiCalculator({ price: 100000, mrp: 120000 });
assert.equal(PdpRuntime.selectTenure(7), null, 'unsupported tenure must be rejected');
assert.equal(PdpRuntime.selectTenure(24).tenureMonths, 24, 'supported tenure must render');
assert.equal(emiDoc.getElementById('pdpEmiResults').hidden, false);
// Progressive enhancement check when hosted on product-detail.html.
assert.ok(read('product-detail.js').includes('renderPdpEmiCalculator'), 'PDP callout must delegate to the interactive calculator');
assert.ok(read('pdp-emi-calculator.js').includes('No-Cost EMI'), 'EMI module must document No-Cost EMI plan');
assert.ok(read('pdp-emi-calculator.js').includes('Standard EMI'), 'EMI module must document Standard EMI plan');
console.log('  [PASS] EMI calculator tenures, reducing-balance math, savings, eligibility and rendering verified.');

/* --------------------------------------------------------------------------
   6. Brand-safety sweep for all new/changed Phase 97 source
   -------------------------------------------------------------------------- */
const phase97Files = [
  'compare-drawer.js', 'compare-drawer.css', 'pdp-emi-calculator.js', 'product-detail.css'
];
for (const file of phase97Files) {
  const source = read(file);
  // Internal legacy CSS class identifiers (e.g. .amz-shelf-*) are protected
  // for compatibility and are never customer-visible; strip them before the
  // brand check while still flagging any visible marketplace copy.
  const sanitized = source.replace(/\.[a-z0-9_-]*(?:amazon|amz)[a-z0-9_-]*/gi, '');
  assert.doesNotMatch(sanitized, FORBIDDEN_BRAND, `${file} must not mention third-party marketplaces in customer copy`);
}
const drawerSource = read('compare-drawer.js');
for (const needle of [
  'ElectroMartCompareDrawer', 'p97_compare_modal_title', 'p97_compare_limit',
  'em-compare-bar', 'em-compare-modal', 'aria-modal', 'aria-pressed',
  'sessionStorage', 'localStorage', 'MutationObserver', 'ElectroMart'
]) {
  assert.ok(drawerSource.includes(needle), `compare-drawer.js must implement ${needle}`);
}
const emiSource = read('pdp-emi-calculator.js');
for (const needle of [
  'ElectroMartPdpEmi', 'ElectroMart.PdpEmiCalculator', 'TENURES = [3, 6, 9, 12, 18, 24]',
  'calculateStandardEmi', 'No-Cost EMI', 'Standard EMI', 'pdpEmiNoCostMonthly'
]) {
  assert.ok(emiSource.includes(needle), `pdp-emi-calculator.js must implement ${needle}`);
}
console.log('  [PASS] Phase 97 brand purity, accessibility tokens and API surface verified.');

console.log('======================================================================');
console.log('✓ ALL PHASE 97 PRODUCT COMPARISON & INTERACTIVE EMI CHECKS PASSED');
console.log('======================================================================');
