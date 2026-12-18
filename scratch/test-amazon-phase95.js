/* ==========================================================================
   Phase 95 - Admin Dashboard & Inventory Automation (frontend contract)
   --------------------------------------------------------------------------
   Verifies the Phase 95 wiring without a browser:

     1. Backend ships the inventory automation engine, bulk-update route,
        promo coupon CRUD, promo banner CRUD + public /api/banners endpoint,
        all behind admin auth / 2FA session gating where required.
     2. Seller Central dashboard renders Inventory Health + Alert Center and
        admin-dashboard.js reads /admin/inventory/alerts, supports All / Low /
        Out filters, one-click restock and the 2FA locked state.
     3. Catalog page ships multi-select checkboxes + sticky bulk editor bar
        with live preview, validation (no zero/negative prices), bulk API
        submission and local offline fallback.
     4. Settings page ships Coupon Manager and Storefront Banner Manager with
        safe banner-link validation and 2FA locked notices.
     5. Homepage promo banners use the external safe-DOM controller with the
        shipped static slides as fallback.
     6. All 11 languages ship every Phase 95 label (129 keys) with ElectroMart
        branding only.
   ========================================================================== */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const projectDir = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(projectDir, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(projectDir, file));

console.log('==================================================');
console.log('Phase 95 - Admin Dashboard & Inventory Automation Contract');
console.log('==================================================');

const FORBIDDEN_BRAND_REGEX = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho)\b/i;

/* --------------------------------------------------------------------------
   1. Backend static wiring
   -------------------------------------------------------------------------- */
assert(exists('backend/src/lib/inventoryAutomation.js'), 'inventoryAutomation.js must exist');
assert(exists('backend/src/lib/promoBanners.js'), 'promoBanners.js must exist');
assert(exists('backend/src/routes/bannerRoutes.js'), 'bannerRoutes.js must exist');
assert(exists('backend/tests/phase95-admin-inventory-automation.test.js'), 'Phase 95 backend test must exist');

const adminRoutesJs = read('backend/src/routes/adminRoutes.js');
const serverJs = read('backend/src/server.js');
const writeLockJs = read('backend/src/middleware/writeLockMiddleware.js');
const couponEngineJs = read('backend/src/lib/couponEngine.js');
const bannerRoutesJs = read('backend/src/routes/bannerRoutes.js');
const promoBannersLib = read('backend/src/lib/promoBanners.js');
const inventoryLib = read('backend/src/lib/inventoryAutomation.js');

assert(inventoryLib.includes('classifyInventoryStatus'), 'inventory automation must classify stock status');
assert(inventoryLib.includes('buildInventoryAlerts'), 'inventory automation must build alert summaries');
assert(inventoryLib.includes('validateBulkUpdatePayload'), 'inventory automation must validate bulk updates');
assert(inventoryLib.includes('DEFAULT_LOW_STOCK_THRESHOLD = 5'), 'default low-stock threshold must be 5');

[
  'router.get("/inventory/alerts"',
  'router.post("/products/bulk-update", requireAdminTwoFactorSession',
  'router.patch("/products/:id/stock", requireAdminTwoFactorSession',
  'router.get("/coupons", requireAdminTwoFactorSession',
  'router.post("/coupons", requireAdminTwoFactorSession',
  'router.patch("/coupons/:code", requireAdminTwoFactorSession',
  'router.delete("/coupons/:code", requireAdminTwoFactorSession',
  'router.get("/banners", requireAdminTwoFactorSession',
  'router.post("/banners", requireAdminTwoFactorSession',
  'router.patch("/banners/:id", requireAdminTwoFactorSession',
  'router.delete("/banners/:id", requireAdminTwoFactorSession'
].forEach((token) => {
  assert(adminRoutesJs.includes(token), `adminRoutes.js must include ${token}`);
});

assert(adminRoutesJs.includes('INVALID_BULK_UPDATE'), 'bulk update must reject invalid payloads');
assert(adminRoutesJs.includes('products_bulk_updated'), 'bulk update must write audit entry');
assert(adminRoutesJs.includes('catalogCache.invalidate'), 'bulk update must invalidate catalog cache');
assert(couponEngineJs.includes('deleteCouponRecord'), 'coupon engine must expose deleteCouponRecord');
assert(serverJs.includes('bannerRoutes'), 'server.js must import bannerRoutes');
assert(serverJs.includes('app.use("/api/banners", bannerRoutes)'), 'server.js must mount /api/banners');
assert(bannerRoutesJs.includes('router.get("/"'), 'bannerRoutes.js must expose GET /');
assert(promoBannersLib.includes('UNSAFE_BANNER_LINK'), 'banner lib must reject unsafe links');
assert(writeLockJs.includes('products\\/bulk-update'), 'bulk update must be registered with write lock');
assert(writeLockJs.includes('admin\\/banners'), 'banner mutations must be registered with write lock');
assert(writeLockJs.includes('admin\\/coupons'), 'coupon mutations must be registered with write lock');
console.log('  [PASS] Backend Phase 95 routes, engines, 2FA gating, audit and cache invalidation verified.');

/* --------------------------------------------------------------------------
   2. Dashboard markup + controller static wiring
   -------------------------------------------------------------------------- */
const dashboardHtml = read('admin-dashboard.html');
const dashboardJs = read('admin-dashboard.js');
const adminCss = read('admin-dashboard.css');

[
  'id="emInventoryHealthPanel"',
  'data-em-inventory="phase95"',
  'id="emInventoryHealthyCount"',
  'id="emInventoryLowCount"',
  'id="emInventoryOutCount"',
  'id="emInventoryTotalCount"',
  'id="emInventoryThresholdValue"',
  'id="emInventoryHealthyBar"',
  'id="emInventoryLowBar"',
  'id="emInventoryOutBar"',
  'id="emAlertCenter"',
  'data-em-alert-center="phase95"',
  'id="emAlertRefresh"',
  'id="emAlertMeta"',
  'id="emAlertFilterAll"',
  'id="emAlertFilterLow"',
  'id="emAlertFilterOut"',
  'data-alert-filter="all"',
  'data-alert-filter="low"',
  'data-alert-filter="out"',
  'id="emAlertList"',
  'id="emAlertEmpty"',
  'id="emAlertLocked"'
].forEach((token) => {
  assert(dashboardHtml.includes(token), `admin-dashboard.html must include ${token}`);
});
assert(dashboardHtml.includes('data-i18n="p95_inventory_health_title"'), 'dashboard must localize inventory health title');
assert(dashboardHtml.includes('data-i18n="p95_alert_center_title"'), 'dashboard must localize alert center title');

assert(dashboardJs.includes('EMAdminInventoryAlerts'), 'admin-dashboard.js must expose window.EMAdminInventoryAlerts');
assert(dashboardJs.includes('/admin/inventory/alerts'), 'dashboard must call inventory alerts endpoint');
assert(dashboardJs.includes('/admin/products/') && dashboardJs.includes('/stock'), 'dashboard must call stock restock endpoint');
assert(dashboardJs.includes('ADMIN_2FA_SESSION_REQUIRED'), 'dashboard must handle 2FA locked responses');
assert(dashboardJs.includes('data-alert-filter') || dashboardJs.includes("getAttribute('data-alert-filter')"), 'dashboard must bind filter chips');
assert(adminCss.includes('.em-alert-item'), 'admin-dashboard.css must style alert items');
assert(adminCss.includes('.em-inventory-health'), 'admin-dashboard.css must style inventory health panel');
console.log('  [PASS] Dashboard Inventory Health + Alert Center markup and wiring verified.');

/* --------------------------------------------------------------------------
   3. Catalog bulk editor markup + static wiring
   -------------------------------------------------------------------------- */
const listingHtml = read('admin-listing.html');
const listingJs = read('admin-listing.js');

[
  'id="selectAllCatalogRows"',
  'id="bulkActionBar"',
  'data-em-bulk-editor="phase95"',
  'id="bulkSelectedCount"',
  'id="bulkClearSelectionBtn"',
  'id="bulkPriceMode"',
  'id="bulkPriceValue"',
  'id="bulkDiscountPercent"',
  'id="bulkStockMode"',
  'id="bulkStockValue"',
  'id="bulkPreview"',
  'id="bulkApplyBtn"'
].forEach((token) => {
  assert(listingHtml.includes(token), `admin-listing.html must include ${token}`);
});
assert(listingHtml.includes('class="em-bulk-select-cell"'), 'listing table must add bulk select column');
assert((listingHtml.match(/<th\b/g) || []).length === 9, 'listing table must have 9 header columns');
assert(listingJs.includes('colspan="9"'), 'listing empty state must span 9 columns');
assert(listingJs.includes('EMAdminBulkEditor'), 'admin-listing.js must expose window.EMAdminBulkEditor');
assert(listingJs.includes('/admin/products/bulk-update'), 'listing must call bulk-update endpoint');
assert(listingJs.includes('ADMIN_2FA_SESSION_REQUIRED'), 'bulk editor must handle 2FA locked responses');
assert(listingJs.includes('catalog-row-checkbox'), 'listing rows must render row checkboxes');
assert(listingJs.includes('em-row-restock-btn'), 'listing rows must render inline restock controls');
console.log('  [PASS] Catalog bulk editor markup and wiring verified.');

/* --------------------------------------------------------------------------
   4. Settings coupon/banner manager markup + static wiring
   -------------------------------------------------------------------------- */
const settingsHtml = read('admin-settings.html');
const settingsJs = read('admin-settings.js');

[
  'id="couponManagerSection"',
  'id="couponManagerLocked"',
  'id="couponManagerMeta"',
  'id="couponsTableBody"',
  'id="addCouponModal"',
  'id="editCouponCode"',
  'id="newCouponCode"',
  'id="newCouponDiscountType"',
  'id="newCouponDiscount"',
  'id="newCouponMinOrder"',
  'id="newCouponMaxCap"',
  'id="newCouponExpiresAt"',
  'id="newCouponUsageLimit"',
  'id="newCouponActive"',
  'id="bannerManagerSection"',
  'id="bannerManagerLocked"',
  'id="bannerManagerMeta"',
  'id="openAddBannerBtn"',
  'id="bannersTableBody"',
  'id="bannerModal"',
  'id="editBannerId"',
  'id="newBannerTitle"',
  'id="newBannerSubtitle"',
  'id="newBannerBadge"',
  'id="newBannerCtaLabel"',
  'id="newBannerCtaLink"',
  'id="newBannerActive"'
].forEach((token) => {
  assert(settingsHtml.includes(token), `admin-settings.html must include ${token}`);
});
assert(settingsJs.includes('EMAdminPromoManager'), 'admin-settings.js must expose window.EMAdminPromoManager');
assert(settingsJs.includes('/admin/coupons'), 'settings must call /admin/coupons');
assert(settingsJs.includes('/admin/banners'), 'settings must call /admin/banners');
assert(settingsJs.includes('ADMIN_2FA_SESSION_REQUIRED'), 'settings managers must handle 2FA locked responses');
assert(settingsJs.includes('isSafeBannerLink'), 'settings must validate banner links');
console.log('  [PASS] Settings coupon & banner manager markup and wiring verified.');

/* --------------------------------------------------------------------------
   5. Homepage promo banners controller + fallback
   -------------------------------------------------------------------------- */
assert(exists('promo-banners.js'), 'promo-banners.js must exist');
const indexHtml = read('index.html');
const indexCss = read('index-inline.css');
const promoBannersJs = read('promo-banners.js');

assert(indexHtml.includes('<script src="promo-banners.js?v=20261218a"></script>'), 'index.html must load promo-banners.js');
assert((indexHtml.match(/class="hero-slide\b/g) || []).length >= 3, 'index.html must keep 3 static fallback hero slides');
assert(indexHtml.includes('id="heroIndicators"'), 'index.html must keep hero indicators');
assert(!indexHtml.includes("querySelectorAll('.hero-slide')") && !indexHtml.includes('querySelectorAll(".hero-slide")'), 'inline hero carousel script must be removed from index.html');
assert(indexCss.includes('.em-promo-slide .hero-content'), 'index-inline.css must style managed promo slides');
assert(indexCss.includes('.em-hero-badge'), 'index-inline.css must style managed promo badges');
assert(promoBannersJs.includes('window.EMPromoBanners'), 'promo-banners.js must expose window.EMPromoBanners');
assert(promoBannersJs.includes('/banners'), 'promo-banners.js must read /api/banners');
assert(!promoBannersJs.includes('innerHTML'), 'promo-banners.js must render managed banners with DOM APIs only');
console.log('  [PASS] Homepage managed banners controller and static fallback verified.');

/* --------------------------------------------------------------------------
   6. i18n: 11 languages x every Phase 95 key
   -------------------------------------------------------------------------- */
const translationsSource = read('translations.js');
const marker = 'var PHASE95_ADMIN_AUTOMATION_I18N = ';
const startIndex = translationsSource.indexOf(marker);
assert(startIndex !== -1, 'translations.js must declare PHASE95_ADMIN_AUTOMATION_I18N');
const objectStart = translationsSource.indexOf('{', startIndex);
let depth = 0;
let objectEnd = -1;
for (let index = objectStart; index < translationsSource.length; index += 1) {
  const char = translationsSource[index];
  if (char === '{') depth += 1;
  if (char === '}') {
    depth -= 1;
    if (depth === 0) {
      objectEnd = index;
      break;
    }
  }
}
assert(objectEnd > objectStart, 'PHASE95_ADMIN_AUTOMATION_I18N must be a complete object literal');
const dictionary = new Function(`return (${translationsSource.slice(objectStart, objectEnd + 1)});`)();
assert(translationsSource.includes('Object.assign(dictionarySet[lang], PHASE95_ADMIN_AUTOMATION_I18N[lang])'), 'Phase 95 dictionary must merge into EM_TRANSLATIONS/TRANSLATIONS');

const languageList = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const enKeys = Object.keys(dictionary.en || {}).sort();
assert.strictEqual(enKeys.length, 129, 'Phase 95 dictionary must define all 129 keys');
assert(enKeys.every((key) => /^p95_[a-z0-9_]+$/.test(key)), 'Phase 95 keys must use the p95_ prefix');

// Every p95_ key referenced by the Phase 95 UI/controller must exist in en.
const referencedKeys = new Set();
[
  'admin-dashboard.html', 'admin-dashboard.js', 'admin-dashboard.css',
  'admin-listing.html', 'admin-listing.js',
  'admin-settings.html', 'admin-settings.js',
  'promo-banners.js'
].forEach((file) => {
  const source = read(file);
  const matches = source.match(/p95_[a-z0-9_]+/g) || [];
  matches.forEach((key) => referencedKeys.add(key));
});
const missingKeys = [...referencedKeys].filter((key) => !dictionary.en[key]).sort();
assert.strictEqual(missingKeys.length, 0, `UI references missing Phase 95 keys: ${missingKeys.join(', ')}`);
assert.strictEqual(referencedKeys.size, enKeys.length, 'All Phase 95 dictionary keys should be referenced by the UI');

// Static HTML data-i18n p95 keys must all exist.
[dashboardHtml, listingHtml, settingsHtml].forEach((html, index) => {
  const label = ['admin-dashboard.html', 'admin-listing.html', 'admin-settings.html'][index];
  const matches = html.match(/data-i18n="(p95_[a-z0-9_]+)"/g) || [];
  matches.forEach((attr) => {
    const key = attr.slice('data-i18n="'.length, -1);
    assert(dictionary.en[key], `${label} uses untranslated key ${key}`);
  });
});

languageList.forEach((lang) => {
  assert(dictionary[lang], `Phase 95 dictionary missing "${lang}"`);
  assert.deepStrictEqual(Object.keys(dictionary[lang]).sort(), enKeys, `Phase 95 "${lang}" keys must match English`);
  enKeys.forEach((key) => {
    const value = dictionary[lang][key];
    assert(typeof value === 'string' && value.trim().length > 0, `${lang}.${key} must be a non-empty translation`);
    assert(!FORBIDDEN_BRAND_REGEX.test(value), `${lang}.${key} must stay ElectroMart branded`);
  });
});
console.log(`  [PASS] All ${languageList.length} Indian languages ship all ${enKeys.length} Phase 95 labels.`);

/* --------------------------------------------------------------------------
   7. Brand safety: no third-party marketplace brand in new HTML/JS copy
   -------------------------------------------------------------------------- */
[dashboardHtml, listingHtml, settingsHtml].forEach((html, index) => {
  const label = ['admin-dashboard.html', 'admin-listing.html', 'admin-settings.html'][index];
  const stripped = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  const textMatches = stripped.match(/>([^<]+)</g) || [];
  textMatches.forEach((match) => {
    const text = match.slice(1, -1).trim();
    assert(!FORBIDDEN_BRAND_REGEX.test(text), `${label} visible text must be ElectroMart only: ${text}`);
  });
  const attrRegex = /(?:alt|title|placeholder|aria-label)=["']([^"']+)["']/gi;
  let attrMatch;
  while ((attrMatch = attrRegex.exec(stripped)) !== null) {
    assert(!FORBIDDEN_BRAND_REGEX.test(attrMatch[1]), `${label} visible attribute must be ElectroMart only: ${attrMatch[1]}`);
  }
});
[dashboardJs, listingJs, settingsJs, promoBannersJs].forEach((source, index) => {
  const label = ['admin-dashboard.js', 'admin-listing.js', 'admin-settings.js', 'promo-banners.js'][index];
  assert(!FORBIDDEN_BRAND_REGEX.test(source), `${label} must stay ElectroMart branded`);
});
console.log('  [PASS] Phase 95 admin/storefront copy is 100% ElectroMart branded.');

/* ==========================================================================
   8. Minimal DOM harness for VM behavior checks
   ========================================================================== */
class MiniElement {
  constructor(tag) {
    this.tagName = String(tag || 'div').toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attributes = {};
    this.listeners = {};
    this.dataset = {};
    this.style = {};
    this.className = '';
    this.id = '';
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.hidden = false;
    this.indeterminate = false;
    this._text = '';
    this.isFragment = false;
    const self = this;
    this.classList = {
      toggle(name, force) {
        const tokens = self.className.split(/\s+/).filter(Boolean);
        const has = tokens.includes(name);
        const next = force === undefined ? !has : Boolean(force);
        if (next && !has) tokens.push(name);
        if (!next && has) tokens.splice(tokens.indexOf(name), 1);
        self.className = tokens.join(' ');
        return next;
      },
      contains(name) {
        return self.className.split(/\s+/).includes(name);
      },
      add(name) { this.toggle(name, true); },
      remove(name) { this.toggle(name, false); }
    };
  }

  get textContent() {
    if (this.children.length) return this.children.map((child) => child.textContent).join('');
    return this._text;
  }

  set textContent(value) {
    this._text = String(value === null || value === undefined ? '' : value);
    this.children = [];
  }

  set innerHTML(value) {
    this._innerHTML = String(value);
  }

  get innerHTML() {
    return this._innerHTML || '';
  }

  appendChild(node) {
    if (!node) return node;
    if (node.isFragment) {
      const fragmentChildren = node.children.slice();
      node.children = [];
      fragmentChildren.forEach((child) => this.appendChild(child));
      return node;
    }
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    this.children.push(node);
    return node;
  }

  insertBefore(node, reference) {
    if (!node) return node;
    if (node.isFragment) {
      const fragmentChildren = node.children.slice();
      node.children = [];
      fragmentChildren.forEach((child) => this.insertBefore(child, reference));
      return node;
    }
    const idx = this.children.indexOf(reference);
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    if (idx < 0) this.children.push(node);
    else this.children.splice(idx, 0, node);
    return node;
  }

  removeChild(node) {
    const idx = this.children.indexOf(node);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      node.parentNode = null;
    }
    return node;
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name === 'id') this.id = String(value);
    if (name === 'class') this.className = String(value);
    if (name.startsWith('data-')) {
      const prop = name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
      this.dataset[prop] = String(value);
    }
  }

  getAttribute(name) {
    if (name === 'id' && this.id) return this.id;
    return Object.prototype.hasOwnProperty.call(this.attributes, name) ? this.attributes[name] : null;
  }

  removeAttribute(name) {
    delete this.attributes[name];
  }

  addEventListener(type, handler) {
    if (!this.listeners[type]) this.listeners[type] = [];
    this.listeners[type].push(handler);
  }

  removeEventListener(type, handler) {
    if (!this.listeners[type]) return;
    this.listeners[type] = this.listeners[type].filter((item) => item !== handler);
  }

  trigger(type, event) {
    const handlers = (this.listeners[type] || []).slice();
    const payload = Object.assign({ type, target: this, preventDefault() {}, stopPropagation() {} }, event || {});
    let result;
    handlers.forEach((handler) => { result = handler(payload); });
    return result;
  }

  matches(selector) {
    const selectors = selector.split(',').map((item) => item.trim()).filter(Boolean);
    return selectors.some((part) => {
      if (part.startsWith('.')) {
        return this.className.split(/\s+/).includes(part.slice(1));
      }
      const attrMatch = part.match(/^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/);
      if (attrMatch) {
        if (!Object.prototype.hasOwnProperty.call(this.attributes, attrMatch[1])) return false;
        return attrMatch[2] === undefined || this.attributes[attrMatch[1]] === attrMatch[2];
      }
      return this.tagName === part.toUpperCase();
    });
  }

  querySelectorAll(selector) {
    const results = [];
    const walk = (node) => {
      node.children.forEach((child) => {
        if (child.matches && child.matches(selector)) results.push(child);
        walk(child);
      });
    };
    walk(this);
    return results;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  cloneNode(deep) {
    const clone = new MiniElement(this.tagName);
    clone.className = this.className;
    clone.id = this.id;
    clone.attributes = { ...this.attributes };
    clone.dataset = { ...this.dataset };
    clone._text = this._text;
    if (deep) {
      this.children.forEach((child) => clone.appendChild(child.cloneNode(true)));
    }
    return clone;
  }
}

function createDom() {
  const elementsById = new Map();
  const root = new MiniElement('document');

  function make(tag) {
    return new MiniElement(tag);
  }

  function register(element, id) {
    if (id) {
      element.id = id;
      element.attributes.id = id;
      elementsById.set(id, element);
    }
    return element;
  }

  function getElementById(id) {
    const key = String(id);
    if (!elementsById.has(key)) {
      const el = make('div');
      register(el, key);
    }
    return elementsById.get(key);
  }

  function querySelectorAll(selector) {
    const found = new Set();
    root.querySelectorAll(selector).forEach((el) => found.add(el));
    elementsById.forEach((el) => {
      if (el.matches(selector)) found.add(el);
      el.querySelectorAll(selector).forEach((child) => found.add(child));
    });
    return [...found];
  }

  const document = {
    readyState: 'loading',
    hidden: false,
    createElement: (tag) => make(tag),
    createDocumentFragment: () => {
      const fragment = make('#fragment');
      fragment.isFragment = true;
      return fragment;
    },
    getElementById,
    querySelector: (selector) => querySelectorAll(selector)[0] || null,
    querySelectorAll,
    addEventListener() {},
    removeEventListener() {},
    documentElement: { setAttribute() {} }
  };

  return { document, getElementById, register, make };
}

function createStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    map,
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
    clear() { map.clear(); }
  };
}

function createSandbox(options) {
  const opts = options || {};
  const dom = opts.dom || createDom();
  const storage = opts.storage || createStorage(opts.initialStorage);
  const document = dom.document;
  document.readyState = opts.readyState || 'loading';
  const windowObj = {
    document,
    localStorage: storage,
    location: opts.location || { protocol: 'https:', origin: 'https://electromart.in', host: 'electromart.in' },
    EM_TRANSLATIONS: { en: dictionary.en },
    TRANSLATIONS: undefined,
    matchMedia: opts.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })),
    addEventListener() {},
    removeEventListener() {},
    console
  };
  if (opts.fetch) windowObj.fetch = opts.fetch;
  if (opts.EM_ADMIN) windowObj.EM_ADMIN = opts.EM_ADMIN;
  const sandbox = windowObj;
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.document = document;
  sandbox.localStorage = storage;
  sandbox.console = console;
  sandbox.Intl = Intl;
  sandbox.setTimeout = setTimeout;
  sandbox.clearTimeout = clearTimeout;
  sandbox.setInterval = opts.setInterval || (() => 1);
  sandbox.clearInterval = opts.clearInterval || (() => {});
  sandbox.navigator = { userAgent: 'node-test' };
  return { sandbox, dom, storage };
}

function loadInto(sandbox, file) {
  vm.createContext(sandbox);
  vm.runInContext(read(file), sandbox, { filename: file });
  return sandbox;
}

function findDescendant(rootNode, predicate) {
  const stack = [...rootNode.children];
  while (stack.length) {
    const node = stack.shift();
    if (predicate(node)) return node;
    stack.push(...node.children);
  }
  return null;
}

function setValues(dom, values) {
  Object.keys(values).forEach((id) => {
    const el = dom.getElementById(id);
    el.value = String(values[id]);
  });
}

const asPlain = (value) => JSON.parse(JSON.stringify(value));

/* ==========================================================================
   9. admin-dashboard.js behavior
   ========================================================================== */
(async () => {
  const catalog = [
    { id: 'p1', name: 'Alpha Phone', category: 'Mobiles', price: 1000, stock: 0 },
    { id: 'p2', name: 'Beta Earbuds', category: 'Mobiles', price: 500, stock: 3 },
    { id: 'p3', name: 'Gamma Tablet', category: 'Laptops', price: 5000, stock: 5 },
    { id: 'p4', name: 'Delta Laptop', category: 'Laptops', price: 20000, stock: 12 }
  ];
  const dom = createDom();
  const storage = createStorage({ electromart_auth_v1: JSON.stringify({ token: 'dash-token' }) });
  const toasts = [];
  const audits = [];
  const requests = [];
  let dashboardFetchImpl = async () => ({ ok: true, status: 200, json: async () => ({}) });

  const sandbox = createSandbox({
    dom,
    storage,
    readyState: 'loading',
    fetch: (url, init) => {
      requests.push({ url, init });
      return dashboardFetchImpl(url, init);
    },
    EM_ADMIN: {
      API_BASE_URL: 'https://electromart.in/api',
      getCatalog: () => catalog,
      getOrders: () => [],
      getSession: () => ({ token: 'dash-token' }),
      renderTopbar() {},
      formatCurrency: (value) => '₹' + Number(value).toFixed(2),
      formatDate: () => '18 Dec 2026',
      showToast: (message, type) => toasts.push({ message, type }),
      recordAudit: (...args) => audits.push(args)
    }
  });
  loadInto(sandbox.sandbox, 'admin-dashboard.js');
  const alertsApi = sandbox.sandbox.window.EMAdminInventoryAlerts;
  assert(alertsApi, 'admin-dashboard.js must register window.EMAdminInventoryAlerts');
  assert.strictEqual(typeof alertsApi.computeLocalAlerts, 'function');

  const local = alertsApi.computeLocalAlerts(catalog);
  assert.strictEqual(local.threshold, 5);
  assert.strictEqual(local.counts.total, 4);
  assert.strictEqual(local.counts.out, 1);
  assert.strictEqual(local.counts.low, 2);
  assert.strictEqual(local.counts.healthy, 1);
  assert.deepStrictEqual(asPlain(local.outOfStock).map((row) => row.id), ['p1']);
  assert.deepStrictEqual(asPlain(local.lowStock).map((row) => row.id).sort(), ['p2', 'p3']);
  assert.strictEqual(local.alerts[0].status, 'out');
  assert.strictEqual(local.alerts[0].restockTarget, 10);
  assert.strictEqual(local.alerts[0].suggestedRestock, 10);

  const custom = alertsApi.computeLocalAlerts(catalog, {
    defaultLowStockThreshold: 2,
    restockTarget: 12,
    categoryThresholds: { mobiles: 3 }
  });
  assert.strictEqual(custom.threshold, 2);
  assert.strictEqual(custom.counts.out, 1);
  assert.strictEqual(custom.counts.low, 1, 'only p2 (stock 3 <= Mobiles threshold 3) is low under the custom thresholds');
  // p3 stock 5 is healthy under default threshold 2, so p2 is the only low row and p3/p4 are healthy.
  assert.strictEqual(custom.counts.healthy, 2);

  const normalized = alertsApi.normalizePayload({
    threshold: 5,
    restockTarget: 10,
    counts: { total: 4, healthy: 1, low: 2, out: 1 },
    alerts: [
      { id: 'p1', name: 'Alpha Phone', stock: 0, status: 'out', lowStockThreshold: 5, restockTarget: 10 },
      { id: 'p2', name: 'Beta Earbuds', stock: 3, status: 'low', lowStockThreshold: 5, restockTarget: 10 }
    ]
  });
  assert.strictEqual(normalized.counts.out, 1);
  assert.strictEqual(normalized.counts.low, 2);
  assert.strictEqual(normalized.outOfStock[0].id, 'p1');

  function dynamicAlertsPayload() {
    const summary = alertsApi.computeLocalAlerts(catalog);
    return {
      ok: true,
      generatedAt: '2026-12-18T10:00:00.000Z',
      threshold: summary.threshold,
      restockTarget: summary.restockTarget,
      counts: summary.counts,
      alerts: summary.alerts,
      lowStock: summary.lowStock,
      outOfStock: summary.outOfStock
    };
  }

  dashboardFetchImpl = async (url, init) => {
    if (url.endsWith('/admin/inventory/alerts')) {
      return { ok: true, status: 200, json: async () => dynamicAlertsPayload() };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  await alertsApi.load();
  const getReq = requests.find((req) => req.url.endsWith('/admin/inventory/alerts'));
  assert(getReq, 'load() must fetch /admin/inventory/alerts');
  assert.strictEqual(getReq.init.headers.Authorization, 'Bearer dash-token');
  assert.strictEqual(alertsApi.getState().locked, false);
  assert.strictEqual(alertsApi.getState().data.counts.out, 1);
  assert.strictEqual(dom.getElementById('emInventoryOutCount').textContent, '1');
  assert.strictEqual(dom.getElementById('emInventoryLowCount').textContent, '2');
  assert.strictEqual(dom.getElementById('emInventoryThresholdValue').textContent, '5');
  assert.strictEqual(dom.getElementById('emInventoryOutBar').style.width, '25%');

  const alertList = dom.getElementById('emAlertList');
  assert.strictEqual(alertList.children.length, 3, 'all filter must render 3 alerts');
  alertsApi.setFilter('low');
  assert.strictEqual(alertList.children.length, 2, 'low filter must render 2 alerts');
  assert(alertList.children.every((item) => item.className.includes('status-low')));
  alertsApi.setFilter('out');
  assert.strictEqual(alertList.children.length, 1, 'out filter must render 1 alert');
  assert(alertList.children[0].className.includes('status-out'));
  assert.strictEqual(alertList.children[0].getAttribute('data-product-id'), 'p1');
  alertsApi.setFilter('all');

  // 2FA locked response keeps local alerts visible and shows the locked notice.
  dashboardFetchImpl = async () => ({ ok: false, status: 403, json: async () => ({ code: 'ADMIN_2FA_SESSION_REQUIRED' }) });
  await alertsApi.load();
  assert.strictEqual(alertsApi.getState().locked, true);
  assert.strictEqual(dom.getElementById('emAlertLocked').hidden, false);
  assert.strictEqual(dom.getElementById('emAlertList').children.length, 3, 'locked fallback must still show local alerts');

  // Inline one-click restock updates server, local catalog and refreshes alerts.
  dashboardFetchImpl = async (url, init) => {
    if (init && init.method === 'PATCH' && /\/admin\/products\/p1\/stock$/.test(url)) {
      return { ok: true, status: 200, json: async () => ({ ok: true, stock: 12 }) };
    }
    if (url.endsWith('/admin/inventory/alerts')) {
      return { ok: true, status: 200, json: async () => dynamicAlertsPayload() };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  await alertsApi.load();
  assert.strictEqual(alertsApi.getState().locked, false);
  assert.strictEqual(dom.getElementById('emAlertLocked').hidden, true);
  const outRow = dom.getElementById('emAlertList').children.find((item) => item.getAttribute('data-product-id') === 'p1');
  assert(outRow, 'restock test needs out-of-stock p1 row');
  const restockInput = findDescendant(outRow, (node) => node.className.includes('em-alert-restock-input'));
  const restockButton = findDescendant(outRow, (node) => node.className.includes('em-alert-restock-btn'));
  assert(restockInput && restockButton, 'alert row must render restock input and button');
  restockInput.value = '12';
  await restockButton.trigger('click');
  const patchReq = requests.find((req) => req.init && req.init.method === 'PATCH' && /\/admin\/products\/p1\/stock$/.test(req.url));
  assert(patchReq, 'restock must PATCH /admin/products/p1/stock');
  assert.deepStrictEqual(JSON.parse(patchReq.init.body), { stock: 12, lowStockThreshold: 5 });
  assert.strictEqual(patchReq.init.headers.Authorization, 'Bearer dash-token');
  assert.strictEqual(catalog[0].stock, 12, 'restocked product must update shared catalog');
  const persistedCatalog = JSON.parse(storage.getItem('electromart_catalog_v1'));
  assert.strictEqual(persistedCatalog.find((p) => p.id === 'p1').stock, 12);
  assert.strictEqual(alertsApi.getState().data.counts.out, 0);
  assert.strictEqual(alertsApi.getState().data.counts.healthy, 2);
  assert(toasts.some((toast) => toast.type === 'success'), 'restock must show success toast');
  console.log('  [PASS] Dashboard alerts classify, filter, fallback, lock and restock through VM behavior checks.');

  /* ========================================================================
     10. admin-listing.js bulk editor behavior
     ======================================================================== */
  const listCatalog = [
    { id: 'p1', name: 'Alpha Phone', category: 'Mobiles', brand: 'ElectroMart', price: 1000, listPrice: 1200, stock: 2 },
    { id: 'p2', name: 'Beta Earbuds', category: 'Mobiles', brand: 'ElectroMart', price: 250, listPrice: 300, stock: 0 },
    { id: 'p3', name: 'Gamma Tablet', category: 'Laptops', brand: 'ElectroMart', price: 5000, listPrice: 6000, stock: 10 }
  ];
  const listDom = createDom();
  const listStorage = createStorage({ electromart_auth_v1: JSON.stringify({ token: 'bulk-token' }) });
  const listToasts = [];
  const listAudits = [];
  const listRequests = [];
  let listFetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
  const listSandbox = createSandbox({
    dom: listDom,
    storage: listStorage,
    readyState: 'complete',
    fetch: (url, init) => {
      listRequests.push({ url, init });
      return listFetchImpl(url, init);
    },
    EM_ADMIN: {
      API_BASE_URL: '/api',
      getCatalog: () => listCatalog,
      getSession: () => ({ token: 'bulk-token' }),
      renderTopbar() {},
      formatCurrency: (value) => '₹' + Number(value).toFixed(0),
      formatDate: () => '18 Dec 2026',
      showToast: (message, type) => listToasts.push({ message, type }),
      recordAudit: (...args) => listAudits.push(args)
    }
  });
  loadInto(listSandbox.sandbox, 'admin-listing.js');
  const bulkApi = listSandbox.sandbox.window.EMAdminBulkEditor;
  assert(bulkApi, 'admin-listing.js must register window.EMAdminBulkEditor');
  const tbodyHtml = listDom.getElementById('catalogTableBody').innerHTML;
  assert(tbodyHtml.includes('catalog-row-checkbox'), 'catalog rows must render checkboxes');
  assert(tbodyHtml.includes('em-row-restock-btn'), 'catalog rows must render restock controls');
  assert(tbodyHtml.includes('data-pid="p1"'), 'catalog rows must carry product ids');

  const selectAll = listDom.getElementById('selectAllCatalogRows');
  selectAll.checked = true;
  selectAll.trigger('change');
  assert.deepStrictEqual([...bulkApi.getSelectedIds()].sort(), ['p1', 'p2', 'p3'], 'select-all must select every product on the page');
  assert.strictEqual(listDom.getElementById('bulkActionBar').hidden, false);

  setValues(listDom, {
    bulkPriceMode: 'percent',
    bulkPriceValue: '-10',
    bulkDiscountPercent: '',
    bulkStockMode: 'increment',
    bulkStockValue: '5'
  });
  const built = bulkApi.buildBulkPayload();
  assert.strictEqual(built.ok, true, 'valid percent + stock payload must pass: ' + built.errors.join(','));
  assert.deepStrictEqual(asPlain(built.payload.price), { mode: 'percent', value: -10 });
  assert.deepStrictEqual(asPlain(built.payload.stock), { mode: 'increment', value: 5 });
  assert.strictEqual(built.preview.count, 3);
  assert.strictEqual(built.preview.changedCount, 3);
  assert.strictEqual(built.preview.minPrice, 225);
  assert.strictEqual(built.preview.maxPrice, 4500);
  assert.strictEqual(bulkApi.validateBulkPayload, bulkApi.buildBulkPayload);

  function payloadWith(overrides) {
    return bulkApi.buildBulkPayload(Object.assign({
      priceMode: 'none', priceValueRaw: '', discountRaw: '', stockMode: 'none', stockValueRaw: ''
    }, overrides));
  }
  assert.strictEqual(payloadWith({ priceMode: 'percent', priceValueRaw: '-100' }).ok, false, 'percent -100 must be rejected');
  assert.strictEqual(payloadWith({ priceMode: 'flat', priceValueRaw: '-5000' }).ok, false, 'flat result <= 0 must be rejected');
  assert.strictEqual(payloadWith({ discountRaw: '101' }).ok, false, 'discount > 100 must be rejected');
  assert.strictEqual(payloadWith({ discountRaw: '-1' }).ok, false, 'negative discount must be rejected');
  assert.strictEqual(payloadWith({ stockMode: 'set', stockValueRaw: '1.5' }).ok, false, 'fractional stock must be rejected');
  assert.strictEqual(payloadWith({ stockMode: 'increment', stockValueRaw: '-1' }).ok, false, 'negative stock must be rejected');
  assert.strictEqual(payloadWith({}).ok, false, 'empty operation must be rejected');

  const changed = bulkApi.applyBulkLocally({
    ids: ['p1', 'p2'],
    price: { mode: 'flat', value: -50 },
    discountPercent: 15,
    stock: { mode: 'increment', value: 5 }
  });
  assert.strictEqual(changed, 2);
  assert.strictEqual(listCatalog[0].price, 950);
  assert.strictEqual(listCatalog[1].price, 200);
  assert.strictEqual(listCatalog[2].price, 5000, 'unselected product must not change');
  assert.strictEqual(listCatalog[0].discountPercent, 15);
  assert.strictEqual(listCatalog[1].stock, 5);
  assert.strictEqual(listCatalog[2].stock, 10);
  const storedCatalog = JSON.parse(listStorage.getItem('electromart_catalog_v1'));
  assert.strictEqual(storedCatalog.find((p) => p.id === 'p1').price, 950);

  // 2FA blocked bulk update must not mutate catalog or clear selection.
  setValues(listDom, {
    bulkPriceMode: 'percent',
    bulkPriceValue: '10',
    bulkDiscountPercent: '',
    bulkStockMode: 'set',
    bulkStockValue: '20'
  });
  selectAll.checked = true;
  selectAll.trigger('change');
  listFetchImpl = async () => ({ ok: false, status: 403, json: async () => ({ code: 'ADMIN_2FA_SESSION_REQUIRED' }) });
  await bulkApi.applyBulkUpdate();
  const blockedReq = listRequests[listRequests.length - 1];
  assert(blockedReq.url.endsWith('/admin/products/bulk-update'), 'bulk update must POST /admin/products/bulk-update');
  assert.strictEqual(blockedReq.init.method, 'POST');
  assert.strictEqual(blockedReq.init.headers.Authorization, 'Bearer bulk-token');
  assert.deepStrictEqual(JSON.parse(blockedReq.init.body), {
    ids: ['p1', 'p2', 'p3'],
    price: { mode: 'percent', value: 10 },
    stock: { mode: 'set', value: 20 }
  });
  assert.strictEqual(listCatalog[0].price, 950, '2FA locked bulk update must not mutate catalog');
  assert.strictEqual(bulkApi.getSelectedIds().length, 3, '2FA locked bulk update must keep selection');
  assert(listToasts.some((toast) => toast.type === 'error' && /6-digit/.test(toast.message)));

  listFetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, updatedCount: 3 }) });
  await bulkApi.applyBulkUpdate();
  assert.strictEqual(listCatalog[0].price, 1045);
  assert.strictEqual(listCatalog[1].price, 220);
  assert.strictEqual(listCatalog[2].price, 5500);
  assert.deepStrictEqual(listCatalog.map((p) => p.stock), [20, 20, 20]);
  assert.strictEqual(bulkApi.getSelectedIds().length, 0, 'successful bulk update must clear selection');
  assert.strictEqual(listDom.getElementById('bulkActionBar').hidden, true);
  assert(listToasts.some((toast) => toast.type === 'success'));

  // Offline fallback applies locally and audits.
  selectAll.checked = true;
  selectAll.trigger('change');
  setValues(listDom, {
    bulkPriceMode: 'flat',
    bulkPriceValue: '100',
    bulkDiscountPercent: '',
    bulkStockMode: 'none',
    bulkStockValue: ''
  });
  listFetchImpl = async () => { throw new Error('network down'); };
  await bulkApi.applyBulkUpdate();
  assert.strictEqual(listCatalog[0].price, 1145);
  assert.strictEqual(listCatalog[1].price, 320);
  assert(listAudits.some((entry) => entry[0] === 'PRODUCT_BULK_UPDATE'), 'offline bulk fallback must record audit');
  console.log('  [PASS] Bulk editor payload validation, live preview, 2FA lock, success update and offline fallback verified.');

  /* ========================================================================
     11. admin-settings.js coupon & banner managers behavior
     ======================================================================== */
  const settingsDom = createDom();
  const settingsStorage = createStorage({ electromart_auth_v1: JSON.stringify({ token: 'settings-token' }) });
  const settingsToasts = [];
  const settingsAudits = [];
  const settingsRequests = [];
  let settingsFetchImpl = async () => ({ ok: true, status: 200, json: async () => ({}) });
  const settingsSandbox = createSandbox({
    dom: settingsDom,
    storage: settingsStorage,
    readyState: 'loading',
    fetch: (url, init) => {
      settingsRequests.push({ url, init });
      return settingsFetchImpl(url, init);
    },
    EM_ADMIN: {
      API_BASE_URL: '/api',
      renderTopbar() {},
      formatCurrency: (value) => '₹' + Number(value).toFixed(0),
      formatDate: () => '18 Dec 2026',
      showToast: (message, type) => settingsToasts.push({ message, type }),
      recordAudit: (...args) => settingsAudits.push(args)
    }
  });
  loadInto(settingsSandbox.sandbox, 'admin-settings.js');
  const promoApi = settingsSandbox.sandbox.window.EMAdminPromoManager;
  assert(promoApi, 'admin-settings.js must register window.EMAdminPromoManager');

  [
    ['products.html', true],
    ['/products.html?search=tv', true],
    ['./products.html', true],
    ['?deal=1', true],
    ['#offers', true],
    ['https://electromart.in/deals', true],
    ['http://localhost:5500/index.html', true],
    ['javascript:alert(1)', false],
    ['JaVaScRiPt:alert(1)', false],
    ['data:text/html,<script>alert(1)</script>', false],
    ['//evil.example/path', false],
    ['products.html "onclick="x', false],
    ['products.html\\evil', false],
    ['vbscript:msgbox(1)', false],
    ['https://electromart.in/' + 'a'.repeat(600), false]
  ].forEach(([link, expected]) => {
    assert.strictEqual(promoApi.isSafeBannerLink(link), expected, `isSafeBannerLink(${link}) must be ${expected}`);
  });

  const normalizedCoupon = promoApi.normalizeCoupon({
    code: 'save20',
    discountType: 'percent',
    discountValue: 20,
    minOrderAmount: 499,
    maxDiscountCap: 150,
    expiresAt: '2027-12-31T23:59:59.000Z',
    usageLimit: 100,
    active: true,
    label: '20% off up to ₹150'
  });
  assert.strictEqual(normalizedCoupon.code, 'SAVE20');
  assert.strictEqual(normalizedCoupon.discountType, 'percent');
  assert.strictEqual(normalizedCoupon.discountValue, 20);
  assert.strictEqual(normalizedCoupon.minOrderAmount, 499);
  assert.strictEqual(normalizedCoupon.maxDiscountCap, 150);
  assert.strictEqual(normalizedCoupon.usageLimit, 100);
  assert.strictEqual(normalizedCoupon.active, true);
  const legacyCoupon = promoApi.normalizeCoupon({ code: 'festive10', discount: '10% off', minSubtotal: 999 });
  assert.strictEqual(legacyCoupon.code, 'FESTIVE10');
  assert.strictEqual(legacyCoupon.discountType, 'percent');
  assert.strictEqual(legacyCoupon.discountValue, 10);
  assert.strictEqual(legacyCoupon.minOrderAmount, 999);
  const normalizedBanner = promoApi.normalizeBanner({ title: '  Mega Fest  ', ctaLink: '' });
  assert.strictEqual(normalizedBanner.title, 'Mega Fest');
  assert.strictEqual(normalizedBanner.ctaLink, 'products.html');
  assert.strictEqual(normalizedBanner.active, true);

  function resetCouponInputs() {
    setValues(settingsDom, {
      editCouponCode: '',
      newCouponCode: 'SAVE20',
      newCouponDiscountType: 'percent',
      newCouponDiscount: '20',
      newCouponMinOrder: '499',
      newCouponMaxCap: '150',
      newCouponExpiresAt: '2027-12-31',
      newCouponUsageLimit: '100'
    });
    settingsDom.getElementById('newCouponActive').checked = true;
  }
  resetCouponInputs();
  const couponForm = promoApi.readCouponForm();
  assert.strictEqual(couponForm.ok, true, couponForm.errors.join(','));
  assert.deepStrictEqual(asPlain(couponForm.payload), {
    code: 'SAVE20',
    discountType: 'percent',
    discountValue: 20,
    minOrderAmount: 499,
    maxDiscountCap: 150,
    expiresAt: '2027-12-31T23:59:59.000Z',
    usageLimit: 100,
    active: true,
    label: '20% off up to ₹150'
  });

  function couponFormWith(overrides) {
    resetCouponInputs();
    setValues(settingsDom, overrides || {});
    return promoApi.readCouponForm();
  }
  assert.strictEqual(couponFormWith({ newCouponCode: 'AB' }).ok, false, 'short coupon code must fail');
  assert.strictEqual(couponFormWith({ newCouponCode: 'BAD CODE' }).ok, false, 'space in coupon code must fail');
  assert.strictEqual(couponFormWith({ newCouponDiscount: '101' }).ok, false, 'percent > 100 must fail');
  assert.strictEqual(couponFormWith({ newCouponDiscount: '0' }).ok, false, 'zero discount must fail');
  assert.strictEqual(couponFormWith({ newCouponMinOrder: '-1' }).ok, false, 'negative min order must fail');
  assert.strictEqual(couponFormWith({ newCouponMaxCap: '0' }).ok, false, 'zero cap must fail');
  assert.strictEqual(couponFormWith({ newCouponExpiresAt: 'not-a-date' }).ok, false, 'invalid expiry must fail');
  assert.strictEqual(couponFormWith({ newCouponUsageLimit: '0' }).ok, false, 'zero usage limit must fail');
  assert.strictEqual(couponFormWith({ newCouponDiscountType: 'flat', newCouponDiscount: '-5' }).ok, false, 'negative flat discount must fail');

  settingsFetchImpl = async (url, init) => {
    if (url.endsWith('/admin/coupons') && init.method === 'POST') {
      return { ok: true, status: 201, json: async () => ({ ok: true, coupon: Object.assign({ id: 'cp1' }, JSON.parse(init.body)) }) };
    }
    if (/\/admin\/coupons\/SAVE20$/.test(url) && init.method === 'PATCH') {
      const body = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ ok: true, coupon: Object.assign({ id: 'cp1', code: 'SAVE20', discountType: 'percent', discountValue: 20, minOrderAmount: 499, maxDiscountCap: 150, expiresAt: '2027-12-31T23:59:59.000Z', usageLimit: 100, label: '20% off up to ₹150' }, body) }) };
    }
    if (/\/admin\/coupons\/SAVE20$/.test(url) && init.method === 'DELETE') {
      return { ok: true, status: 200, json: async () => ({ ok: true, deletedCode: 'SAVE20' }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  resetCouponInputs();
  const savedCoupon = await promoApi.saveCoupon();
  assert.strictEqual(savedCoupon.ok, true, 'saveCoupon should succeed against API');
  const couponPost = settingsRequests.find((req) => req.url.endsWith('/admin/coupons') && req.init.method === 'POST');
  assert(couponPost, 'saveCoupon must POST /admin/coupons');
  assert.strictEqual(couponPost.init.headers.Authorization, 'Bearer settings-token');
  assert.strictEqual(promoApi.getState().coupons[0].code, 'SAVE20');
  const storedCoupons = JSON.parse(settingsStorage.getItem('electromart_promo_coupons_v1'));
  assert.strictEqual(storedCoupons[0].code, 'SAVE20');
  assert(settingsAudits.some((entry) => entry[0] === 'COUPON_CREATE'));

  const toggledCoupon = await promoApi.toggleCoupon('SAVE20');
  assert.strictEqual(toggledCoupon.ok, true);
  assert.strictEqual(promoApi.getState().coupons[0].active, false);
  const deletedCoupon = await promoApi.deleteCoupon('SAVE20');
  assert.strictEqual(deletedCoupon.ok, true);
  assert.strictEqual(promoApi.getState().coupons.length, 0);

  // Coupon 2FA lock: no optimistic mutation, locked notice visible.
  settingsFetchImpl = async () => ({ ok: false, status: 403, json: async () => ({ code: 'ADMIN_2FA_SESSION_REQUIRED', message: '2FA required' }) });
  resetCouponInputs();
  const lockedCoupon = await promoApi.saveCoupon();
  assert.strictEqual(lockedCoupon.ok, false);
  assert.strictEqual(lockedCoupon.locked, true);
  assert.strictEqual(promoApi.getState().locked.coupons, true);
  assert.strictEqual(settingsDom.getElementById('couponManagerLocked').hidden, false);
  assert.strictEqual(promoApi.getState().coupons.length, 0);

  // Offline coupon creation persists locally for continuity.
  settingsFetchImpl = async () => { throw new Error('offline'); };
  resetCouponInputs();
  setValues(settingsDom, { newCouponCode: 'LOCAL50', newCouponDiscountType: 'flat', newCouponDiscount: '50', newCouponMaxCap: '', newCouponUsageLimit: '', newCouponExpiresAt: '' });
  const offlineCoupon = await promoApi.saveCoupon();
  assert.strictEqual(offlineCoupon.ok, true);
  assert.strictEqual(offlineCoupon.offline, true);
  assert.strictEqual(promoApi.getState().coupons[0].code, 'LOCAL50');
  const offlineStored = JSON.parse(settingsStorage.getItem('electromart_promo_coupons_v1'));
  assert.strictEqual(offlineStored[0].code, 'LOCAL50');

  function resetBannerInputs() {
    setValues(settingsDom, {
      editBannerId: '',
      newBannerTitle: '<b>Mega Fest</b>',
      newBannerSubtitle: 'Up to 40% off on top brands',
      newBannerBadge: 'FESTIVE',
      newBannerCtaLabel: 'Shop Deals',
      newBannerCtaLink: 'products.html?deal=1'
    });
    settingsDom.getElementById('newBannerActive').checked = true;
  }
  resetBannerInputs();
  const bannerForm = promoApi.readBannerForm();
  assert.strictEqual(bannerForm.ok, true, bannerForm.errors.join(','));
  assert.deepStrictEqual(asPlain(bannerForm.payload), {
    title: '<b>Mega Fest</b>',
    subtitle: 'Up to 40% off on top brands',
    badge: 'FESTIVE',
    ctaLabel: 'Shop Deals',
    ctaLink: 'products.html?deal=1',
    active: true
  });

  function bannerFormWith(overrides) {
    resetBannerInputs();
    if (overrides && Object.prototype.hasOwnProperty.call(overrides, 'newBannerTitle') && overrides.newBannerTitle === null) {
      setValues(settingsDom, { newBannerTitle: '' });
    } else if (overrides) {
      setValues(settingsDom, overrides);
    }
    return promoApi.readBannerForm();
  }
  assert.strictEqual(bannerFormWith({ newBannerTitle: null }).ok, false, 'missing banner title must fail');
  assert.strictEqual(bannerFormWith({ newBannerTitle: 'x'.repeat(121) }).ok, false, 'title > 120 must fail');
  assert.strictEqual(bannerFormWith({ newBannerSubtitle: 'x'.repeat(241) }).ok, false, 'subtitle > 240 must fail');
  assert.strictEqual(bannerFormWith({ newBannerBadge: 'x'.repeat(49) }).ok, false, 'badge > 48 must fail');
  assert.strictEqual(bannerFormWith({ newBannerCtaLabel: 'x'.repeat(61) }).ok, false, 'CTA label > 60 must fail');
  assert.strictEqual(bannerFormWith({ newBannerCtaLink: 'javascript:alert(1)' }).ok, false, 'unsafe banner link must fail');
  assert.strictEqual(bannerFormWith({ newBannerCtaLink: '//evil.example' }).ok, false, 'protocol-relative banner link must fail');

  settingsFetchImpl = async (url, init) => {
    if (url.endsWith('/admin/banners') && init.method === 'POST') {
      return { ok: true, status: 201, json: async () => ({ ok: true, banner: Object.assign({ id: 'bnr1' }, JSON.parse(init.body)) }) };
    }
    if (/\/admin\/banners\/bnr1$/.test(url) && init.method === 'PATCH') {
      const body = JSON.parse(init.body);
      return { ok: true, status: 200, json: async () => ({ ok: true, banner: Object.assign({ id: 'bnr1', title: '<b>Mega Fest</b>', subtitle: 'Up to 40% off on top brands', badge: 'FESTIVE', ctaLabel: 'Shop Deals', ctaLink: 'products.html?deal=1' }, body) }) };
    }
    if (/\/admin\/banners\/bnr1$/.test(url) && init.method === 'DELETE') {
      return { ok: true, status: 200, json: async () => ({ ok: true, deletedId: 'bnr1' }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  resetBannerInputs();
  const savedBanner = await promoApi.saveBanner();
  assert.strictEqual(savedBanner.ok, true, 'saveBanner should succeed against API');
  const bannerPost = settingsRequests.find((req) => req.url.endsWith('/admin/banners') && req.init.method === 'POST');
  assert(bannerPost, 'saveBanner must POST /admin/banners');
  assert.strictEqual(bannerPost.init.headers.Authorization, 'Bearer settings-token');
  assert.strictEqual(promoApi.getState().banners[0].id, 'bnr1');
  const bannerTableHtml = settingsDom.getElementById('bannersTableBody').innerHTML;
  assert(bannerTableHtml.includes('&lt;b&gt;Mega Fest&lt;/b&gt;'), 'banner table must escape HTML in titles');
  assert(!bannerTableHtml.includes('<b>Mega Fest</b>'), 'banner table must not inject raw HTML');
  assert(settingsAudits.some((entry) => entry[0] === 'BANNER_CREATE'));

  const toggledBanner = await promoApi.toggleBanner('bnr1');
  assert.strictEqual(toggledBanner.ok, true);
  assert.strictEqual(promoApi.getState().banners[0].active, false);
  const deletedBanner = await promoApi.deleteBanner('bnr1');
  assert.strictEqual(deletedBanner.ok, true);
  assert.strictEqual(promoApi.getState().banners.length, 0);

  settingsFetchImpl = async () => ({ ok: false, status: 403, json: async () => ({ code: 'ADMIN_2FA_SESSION_REQUIRED', message: '2FA required' }) });
  resetBannerInputs();
  const lockedBanner = await promoApi.saveBanner();
  assert.strictEqual(lockedBanner.ok, false);
  assert.strictEqual(lockedBanner.locked, true);
  assert.strictEqual(promoApi.getState().locked.banners, true);
  assert.strictEqual(settingsDom.getElementById('bannerManagerLocked').hidden, false);
  assert.strictEqual(promoApi.getState().banners.length, 0);

  // API list loads for both managers.
  settingsFetchImpl = async (url) => {
    if (url.endsWith('/admin/coupons')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, coupons: [{ code: 'SUMMER25', discountType: 'percent', discountValue: 25, minOrderAmount: 299, maxDiscountCap: 200, active: true }] }) };
    }
    if (url.endsWith('/admin/banners')) {
      return { ok: true, status: 200, json: async () => ({ ok: true, banners: [{ id: 'bnr2', title: 'Summer Sale', subtitle: 'Cool deals', badge: 'HOT', ctaLabel: 'Shop Now', ctaLink: 'products.html?deal=summer', active: true }] }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  await promoApi.loadCoupons();
  await promoApi.loadBanners();
  assert.strictEqual(promoApi.getState().coupons[0].code, 'SUMMER25');
  assert.strictEqual(promoApi.getState().banners[0].title, 'Summer Sale');
  assert.strictEqual(settingsDom.getElementById('couponManagerLocked').hidden, true);
  assert.strictEqual(settingsDom.getElementById('bannerManagerLocked').hidden, true);
  console.log('  [PASS] Coupon and banner manager validation, CRUD, 2FA lock, safe-link and offline fallback verified.');

  /* ========================================================================
     12. promo-banners.js homepage controller behavior
     ======================================================================== */
  function buildPromoDom() {
    const promoDom = createDom();
    const carousel = promoDom.make('div');
    promoDom.register(carousel, 'heroCarousel');
    const prevBtn = promoDom.make('button');
    prevBtn.className = 'hero-prev';
    carousel.appendChild(prevBtn);
    const nextBtn = promoDom.make('button');
    nextBtn.className = 'hero-next';
    carousel.appendChild(nextBtn);
    ['night', 'sunrise', 'ocean'].forEach((variant) => {
      const slide = promoDom.make('div');
      slide.className = 'hero-slide index-inline-style-001' + (variant === 'night' ? ' active fade-in' : '');
      slide.setAttribute('data-hero-variant', variant);
      const img = promoDom.make('img');
      img.setAttribute('src', 'assets/hero-' + variant + '.png');
      img.setAttribute('width', '600');
      img.setAttribute('height', '450');
      slide.appendChild(img);
      carousel.appendChild(slide);
    });
    const indicators = promoDom.make('div');
    promoDom.register(indicators, 'heroIndicators');
    carousel.appendChild(indicators);
    return promoDom;
  }

  const promoDom = buildPromoDom();
  let promoFetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, banners: [] }) });
  const promoSandbox = createSandbox({
    dom: promoDom,
    readyState: 'loading',
    fetch: (url, init) => promoFetchImpl(url, init),
    setInterval: () => 123,
    clearInterval: () => {}
  });
  loadInto(promoSandbox.sandbox, 'promo-banners.js');
  const bannerApi = promoSandbox.sandbox.window.EMPromoBanners;
  assert(bannerApi, 'promo-banners.js must register window.EMPromoBanners');
  ['products.html', '/products.html?search=tv', '#offers', 'https://electromart.in/deals'].forEach((link) => {
    assert.strictEqual(bannerApi.isSafeBannerLink(link), true, `promo-banners must allow ${link}`);
  });
  ['javascript:alert(1)', 'data:text/html,x', '//evil.example', 'products.html "x', 'products.html\\x'].forEach((link) => {
    assert.strictEqual(bannerApi.isSafeBannerLink(link), false, `promo-banners must reject ${link}`);
  });
  const unsafeNormalized = bannerApi.normalizeBanner({
    id: 'x1', title: '  Deal  ', subtitle: 'Save', badge: 'NEW', ctaLabel: '', ctaLink: 'javascript:alert(1)', active: true
  });
  assert.strictEqual(unsafeNormalized.title, 'Deal');
  assert.strictEqual(unsafeNormalized.ctaLink, 'products.html');
  assert.strictEqual(unsafeNormalized.badge, 'NEW');

  bannerApi.init();
  assert.deepStrictEqual(
    { slides: bannerApi.getState().slides, managed: bannerApi.getState().managed, initialized: bannerApi.getState().initialized },
    { slides: 3, managed: false, initialized: true }
  );
  const carousel = promoDom.getElementById('heroCarousel');
  assert.strictEqual(promoDom.getElementById('heroIndicators').children.length, 3, 'homepage indicators must render one dot per slide');

  const applied = bannerApi.applyManagedBanners([
    { id: 'b1', title: 'Festive Carnival', subtitle: 'Up to 40% off', badge: 'FESTIVE', ctaLabel: 'Shop Deals', ctaLink: 'products.html?deal=festive', active: true },
    { id: 'b2', title: 'External Campaign', subtitle: 'Partner offers', badge: 'PARTNER', ctaLabel: 'Visit', ctaLink: 'https://electromart.in/deals', active: true },
    { id: 'b3', title: 'Hidden Draft', subtitle: 'Not live', badge: 'DRAFT', ctaLabel: 'Visit', ctaLink: 'products.html', active: false }
  ]);
  assert.strictEqual(applied, true, 'active managed banners must replace static slides');
  assert.strictEqual(bannerApi.getState().managed, true);
  assert.strictEqual(bannerApi.getState().slides, 2, 'inactive banners must be filtered out');
  const renderedSlides = carousel.querySelectorAll('.hero-slide');
  assert.strictEqual(renderedSlides.length, 2);
  assert(renderedSlides.every((slide) => slide.getAttribute('data-promo-banner') === 'true'));
  assert(renderedSlides[0].getAttribute('data-banner-id') === 'b1');
  assert(renderedSlides[0].className.includes('active'));
  assert.strictEqual(renderedSlides[0].querySelector('h1').textContent, 'Festive Carnival');
  assert.strictEqual(renderedSlides[0].querySelector('.em-hero-badge').textContent, 'FESTIVE');
  const cta1 = renderedSlides[0].querySelector('a');
  assert.strictEqual(cta1.textContent, 'Shop Deals');
  assert.strictEqual(cta1.getAttribute('href'), 'products.html?deal=festive');
  assert.strictEqual(cta1.getAttribute('target'), null, 'relative CTA must not open a new tab');
  const cta2 = renderedSlides[1].querySelector('a');
  assert.strictEqual(cta2.getAttribute('href'), 'https://electromart.in/deals');
  assert.strictEqual(cta2.getAttribute('target'), '_blank');
  assert.strictEqual(cta2.getAttribute('rel'), 'noopener noreferrer');
  assert.strictEqual(renderedSlides[0].querySelector('img').getAttribute('src'), 'assets/hero-night.png', 'managed slide must clone template image');
  assert.strictEqual(renderedSlides[0].querySelector('img').getAttribute('loading'), 'eager');
  assert.strictEqual(renderedSlides[1].querySelector('img').getAttribute('loading'), 'lazy');
  assert(!carousel.textContent.includes('Hidden Draft'), 'inactive banner must never render');
  assert.strictEqual(promoDom.getElementById('heroIndicators').children.length, 2, 'indicators must update for managed slides');
  assert.strictEqual(bannerApi.applyManagedBanners([]), false, 'empty managed list must leave current slides untouched');
  assert.strictEqual(carousel.querySelectorAll('.hero-slide').length, 2);

  bannerApi.showSlide(1);
  assert.strictEqual(bannerApi.getState().current, 1);
  assert(carousel.querySelectorAll('.hero-slide')[1].className.includes('active'));
  assert(!carousel.querySelectorAll('.hero-slide')[0].className.includes(' active'));
  bannerApi.destroy();

  // Managed fetch renders active banners, failed fetch keeps the static fallback.
  const promoDom2 = buildPromoDom();
  let promoFetches = 0;
  let promoFetch2 = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, banners: [{ id: 'b9', title: 'API Launch', subtitle: 'Live from server', badge: 'LIVE', ctaLabel: 'Shop Now', ctaLink: 'products.html', active: true }] }) });
  const promoSandbox2 = createSandbox({
    dom: promoDom2,
    readyState: 'loading',
    fetch: (url, init) => {
      promoFetches += 1;
      return promoFetch2(url, init);
    },
    setInterval: () => 456,
    clearInterval: () => {}
  });
  loadInto(promoSandbox2.sandbox, 'promo-banners.js');
  const bannerApi2 = promoSandbox2.sandbox.window.EMPromoBanners;
  bannerApi2.init();
  const loaded = await bannerApi2.loadManagedBanners();
  assert.strictEqual(loaded, true, 'loadManagedBanners must render banners from /api/banners');
  assert.strictEqual(promoFetches, 1);
  assert.strictEqual(bannerApi2.getState().slides, 1);
  assert.strictEqual(promoDom2.getElementById('heroCarousel').querySelector('h1').textContent, 'API Launch');
  promoFetch2 = async () => { throw new Error('offline'); };
  const failedLoad = await bannerApi2.loadManagedBanners();
  assert.strictEqual(failedLoad, false, 'failed banner fetch must not throw');
  assert.strictEqual(bannerApi2.getState().slides, 1, 'existing rendered banner remains on failed refresh');
  bannerApi2.destroy();

  // Fallback: fetch failure on initial load keeps static slides.
  const promoDom3 = buildPromoDom();
  const promoSandbox3 = createSandbox({
    dom: promoDom3,
    readyState: 'loading',
    fetch: async () => { throw new Error('offline'); },
    setInterval: () => 789,
    clearInterval: () => {}
  });
  loadInto(promoSandbox3.sandbox, 'promo-banners.js');
  const bannerApi3 = promoSandbox3.sandbox.window.EMPromoBanners;
  bannerApi3.init();
  assert.strictEqual(await bannerApi3.loadManagedBanners(), false);
  assert.strictEqual(bannerApi3.getState().slides, 3, 'static fallback slides must remain when API is offline');
  bannerApi3.destroy();
  console.log('  [PASS] Homepage promo banner safe links, managed rendering, filtering and static fallback verified.');

  console.log('\n✓ Phase 95 admin dashboard & inventory automation contract passed.\n');
})().catch((error) => {
  console.error('\n✗ Phase 95 contract FAILED:\n', error);
  process.exit(1);
});
