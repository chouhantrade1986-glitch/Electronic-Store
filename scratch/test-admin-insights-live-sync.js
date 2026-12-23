'use strict';

/*
 * Focused contract: Seller Central insights auto-load + dashboard live KPI sync
 * and Add Product deep-link. Verifies real 2FA bearer tokens are used (never
 * the demo token), 4 KPI cards populate, fallback KPIs hide the locked notice,
 * and all 11 Indian languages ship the load-failure label.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];

function makeElement() {
  return {
    textContent: '',
    hidden: false,
    className: '',
    children: [],
    appendChild(child) { this.children.push(child); },
    setAttribute() {},
    addEventListener() {}
  };
}

function createHarness(token, respond) {
  const elements = {};
  const getElement = (selector) => {
    if (!elements[selector]) elements[selector] = makeElement();
    return elements[selector];
  };
  const panel = { querySelector(selector) { return getElement(selector); } };
  const requests = [];
  const win = {
    EM_TRANSLATIONS: {
      en: {
        p83_locked_2fa: 'locked',
        p83_loading: 'loading',
        p83_updated_at: 'updated',
        p83_load_failed: 'failed'
      }
    },
    localStorage: {
      getItem(key) {
        if (key === 'electromart_auth_v1' && token !== null && token !== undefined) {
          return JSON.stringify({ token });
        }
        return null;
      }
    },
    document: {
      readyState: 'loading',
      querySelector(selector) { return selector === '#emInsightsPanel' ? panel : null; },
      addEventListener() {},
      createElement() { return makeElement(); }
    },
    fetch: async (url, init) => {
      requests.push({ url, init });
      return respond(url, init);
    },
    Intl
  };
  win.window = win;
  const context = {
    window: win,
    document: win.document,
    localStorage: win.localStorage,
    fetch: win.fetch,
    Intl,
    console
  };
  vm.createContext(context);
  vm.runInContext(read('admin-insights.js'), context);
  return { win, elements, requests };
}

(async () => {
  const source = read('admin-insights.js');
  assert.ok(source.includes('demo_admin_jwt_token'), 'insights script must explicitly reject the demo token');
  assert.ok(source.includes('applyFallbackKpis'), 'insights script must expose fallback KPI sync');
  assert.ok(source.includes('p83_load_failed'), 'insights script must distinguish load failure from 2FA lock');

  // 1. Real 2FA admin token auto-loads all four KPIs and hides the locked notice.
  const okHarness = createHarness('real-admin-jwt', async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      generatedAt: '2026-12-23T10:00:00.000Z',
      revenue: { grossRevenue: 12345, netRevenue: 11000 },
      orders: { active: 3 },
      averageOrderValue: 4115,
      inventory: { counts: { healthy: 5 }, lastUnit: [], outOfStock: [] },
      anomalies: { flags: [], riskLevel: 'normal' }
    })
  }));
  await okHarness.win.EMAdminInsights.load();
  assert.equal(okHarness.requests.length, 1, 'real token must trigger one analytics request');
  assert.ok(okHarness.requests[0].url.endsWith('/admin/analytics/summary'), 'must call analytics summary endpoint');
  assert.equal(okHarness.requests[0].init.headers.Authorization, 'Bearer real-admin-jwt', 'must send real bearer token');
  assert.equal(okHarness.elements['#emInsightsGross'].textContent, '₹12,345', 'gross KPI must render live INR value');
  assert.equal(okHarness.elements['#emInsightsNet'].textContent, '₹11,000', 'net KPI must render live INR value');
  assert.equal(okHarness.elements['#emInsightsActive'].textContent, '3', 'active orders KPI must render live value');
  assert.equal(okHarness.elements['#emInsightsAverage'].textContent, '₹4,115', 'average order KPI must render live INR value');
  assert.equal(okHarness.elements['#emInsightsLocked'].hidden, true, 'locked notice must be hidden after live load');
  const okState = okHarness.win.EMAdminInsights.getState();
  assert.equal(okState.loaded, true);
  assert.equal(okState.locked, false);

  // 2. Demo/missing token never calls the API and keeps the 2FA locked message.
  for (const token of ['demo_admin_jwt_token', null]) {
    const lockedHarness = createHarness(token, async () => ({ ok: true, status: 200, json: async () => ({}) }));
    await lockedHarness.win.EMAdminInsights.load();
    assert.equal(lockedHarness.requests.length, 0, 'demo/missing token must not call analytics API');
    assert.equal(lockedHarness.elements['#emInsightsLocked'].hidden, false, 'locked notice must show without real token');
    assert.equal(lockedHarness.elements['#emInsightsUpdated'].textContent, 'locked', 'meta must show 2FA lock copy');
    assert.equal(lockedHarness.win.EMAdminInsights.getState().locked, true);
  }

  // 3. Dashboard live fallback populates all four KPIs and hides the lock.
  const fallbackHarness = createHarness('real-admin-jwt', async () => ({
    ok: false,
    status: 403,
    json: async () => ({ code: 'ADMIN_2FA_SESSION_REQUIRED' })
  }));
  const applied = fallbackHarness.win.EMAdminInsights.applyFallbackKpis({
    gross: 90000,
    net: 85000,
    active: 7,
    average: 18000,
    generatedAt: '2026-12-23T10:05:00.000Z'
  });
  assert.equal(applied, true, 'fallback KPI sync must apply when summary is not loaded');
  assert.equal(fallbackHarness.elements['#emInsightsGross'].textContent, '₹90,000');
  assert.equal(fallbackHarness.elements['#emInsightsNet'].textContent, '₹85,000');
  assert.equal(fallbackHarness.elements['#emInsightsActive'].textContent, '7');
  assert.equal(fallbackHarness.elements['#emInsightsAverage'].textContent, '₹18,000');
  assert.equal(fallbackHarness.elements['#emInsightsLocked'].hidden, true, 'fallback sync must hide locked notice');
  await fallbackHarness.win.EMAdminInsights.load();
  assert.equal(fallbackHarness.elements['#emInsightsLocked'].hidden, true, 'late 2FA failure must not re-lock populated KPIs');

  // 4. Non-2FA load failure shows the localized failure message, not a fake lock.
  const failedHarness = createHarness('real-admin-jwt', async () => { throw new Error('offline'); });
  await failedHarness.win.EMAdminInsights.load();
  assert.equal(failedHarness.elements['#emInsightsUpdated'].textContent, 'failed');
  assert.equal(failedHarness.elements['#emInsightsLocked'].hidden, true);

  // 5. Dashboard wires live sync into all four insight cards; listing deep-link opens modal.
  const dashboardJs = read('admin-dashboard.js');
  ['applyFallbackKpis', 'emInsightsNet', 'emInsightsAverage', 'averageOrderValue', 'salesCount', 'isRealAdminToken']
    .forEach((marker) => assert.ok(dashboardJs.includes(marker), `admin-dashboard.js must include ${marker}`));
  const listingJs = read('admin-listing.js');
  assert.ok(listingJs.includes("params.get('action') === 'add'"), 'listing must read ?action=add');
  assert.ok(listingJs.includes('openAddProductModal();'), 'listing must auto-open Add Product modal');
  assert.ok(read('auth.html').includes('auth.js?v=20261223b'), 'auth.html must cache-bust the admin 2FA login script');

  // 6. All 11 languages ship the failure label with equal dictionary key counts.
  const context = { window: {}, console };
  vm.createContext(context);
  vm.runInContext(read('translations.js'), context);
  const dictionary = context.window.EM_TRANSLATIONS;
  const enCount = Object.keys(dictionary.en).length;
  for (const lang of LANGS) {
    assert.equal(Object.keys(dictionary[lang]).length, enCount, `${lang} key count must match English`);
    assert.ok(String(dictionary[lang].p83_load_failed || '').trim(), `${lang}.p83_load_failed must be translated`);
  }

  console.log('ALL ADMIN INSIGHTS LIVE SYNC + CLEAN NAV CONTRACT CHECKS PASSED');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
