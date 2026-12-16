/* ==========================================================================
   Phase 83 - Seller analytics, anomaly alerts and lean-launch stock guard
   --------------------------------------------------------------------------
   Verifies the Phase 83 wiring without a browser:

     1. The backend ships the analytics lib + route, mounted before the admin
        router, with admin auth, adminMfa enforcement and no-store caching.
     2. Restock endpoint lives in the 2FA-gated admin router, validates whole
        units, audits the mutation and invalidates the catalog cache.
     3. Order placement revalidates stock with an aggregated, atomic check.
     4. Seller Central (admin-dashboard.html and admin.html) renders the
        "Sales & Security Insights" panel with quick restock controls.
     5. admin-insights.js reads the summary endpoint with a bearer token,
        handles the 2FA locked state and patches product stock.
     6. All 11 Indian languages ship every Phase 83 label.
     7. No third-party marketplace branding leaks into customer-visible copy.
   ========================================================================== */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const projectDir = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(projectDir, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(projectDir, file));

console.log('==================================================');
console.log('Phase 83 - Seller Analytics & Low-Stock Guard Contract');
console.log('==================================================');

/* --------------------------------------------------------------------------
   1. Backend analytics engine + route
   -------------------------------------------------------------------------- */
assert(exists('backend/src/lib/sellerAnalytics.js'), 'sellerAnalytics.js must exist');
assert(exists('backend/src/routes/adminAnalyticsRoutes.js'), 'adminAnalyticsRoutes.js must exist');
assert(exists('backend/src/server.js'), 'server.js must exist');

const sellerAnalytics = read('backend/src/lib/sellerAnalytics.js');
const analyticsRoutes = read('backend/src/routes/adminAnalyticsRoutes.js');
const adminRoutes = read('backend/src/routes/adminRoutes.js');
const serverJs = read('backend/src/server.js');
const orderCommerce = read('backend/src/lib/orderCommerce.js');
const orderRoutes = read('backend/src/routes/orderRoutes.js');

assert(sellerAnalytics.includes('buildAnalyticsSummary'), 'analytics lib must export buildAnalyticsSummary');
assert(sellerAnalytics.includes('buildInventoryAlerts'), 'analytics lib must expose inventory alerts');
assert(sellerAnalytics.includes('detectAnomalies'), 'analytics lib must expose anomaly detection');
assert(sellerAnalytics.includes('normalizeStockThreshold'), 'analytics lib must normalise stock thresholds');
assert(/DEFAULT_LOW_STOCK_THRESHOLD\s*=\s*1/.test(sellerAnalytics), 'lean-launch default threshold must be 1');
assert(sellerAnalytics.includes('cancellation_spike'), 'cancellation anomaly must be flagged');
assert(sellerAnalytics.includes('refund_spike'), 'refund anomaly must be flagged');
assert(sellerAnalytics.includes('high_value_order_burst'), 'high-value order burst must be flagged');
assert(sellerAnalytics.includes('security_attempt_spike'), 'security attempt spike must be flagged');

assert(analyticsRoutes.includes('requireAuth'), 'analytics route must require auth');
assert(analyticsRoutes.includes('requireAdmin'), 'analytics route must require the admin role');
assert(analyticsRoutes.includes('requireAdminTwoFactorSession'), 'analytics route must require a 2FA session');
assert(analyticsRoutes.includes('/summary'), 'analytics route must expose GET /summary');
assert(analyticsRoutes.includes('no-store'), 'analytics responses must be uncached');
assert(serverJs.includes('adminAnalyticsRoutes'), 'server.js must mount the analytics router');
assert(
  serverJs.indexOf('/api/admin/analytics') !== -1
    && serverJs.indexOf('/api/admin/analytics') < serverJs.indexOf('"/api/admin", adminRoutes'),
  'analytics router must mount before the generic admin router'
);
console.log('  [PASS] 2FA-gated analytics lib, route and mount order verified.');

/* --------------------------------------------------------------------------
   2. Restock endpoint, atomic oversell guard
   -------------------------------------------------------------------------- */
assert(adminRoutes.includes('"/products/:id/stock"'), 'adminRoutes.js must expose PATCH /products/:id/stock');
assert(adminRoutes.includes('requireAdminTwoFactorSession'), 'restock must require a 2FA session');
assert(adminRoutes.includes('validateStockUpdate'), 'restock must validate its payload');
assert(adminRoutes.includes('product_stock_updated'), 'restock must write an audit entry');
assert(adminRoutes.includes('catalogCache.invalidate'), 'restock must invalidate the catalog cache');
assert(adminRoutes.includes('PRODUCT_NOT_FOUND'), 'restock must 404 unknown products');
assert(adminRoutes.includes('INVALID_STOCK_UPDATE'), 'restock must reject invalid units');

assert(orderCommerce.includes('requestedQuantities'), 'order pricing must aggregate duplicate SKU lines');
assert(orderCommerce.includes('OUT_OF_STOCK'), 'stock failures must return OUT_OF_STOCK');
assert(orderCommerce.includes('quantities.set(productId'), 'inventory reservation must aggregate per SKU');
assert(orderRoutes.includes('inventory.code'), 'order route must propagate the OUT_OF_STOCK code');
console.log('  [PASS] Restock validation, audit logging, cache invalidation and atomic stock guard verified.');

/* --------------------------------------------------------------------------
   3. Seller Central panel markup
   -------------------------------------------------------------------------- */
const dashboardHtml = read('admin-dashboard.html');
const portalHtml = read('admin.html');
const insightsCss = read('admin-insights.css');
const insightsJs = read('admin-insights.js');

[dashboardHtml, portalHtml].forEach((html, index) => {
  const label = index === 0 ? 'admin-dashboard.html' : 'admin.html';
  assert(html.includes('id="emInsightsPanel"'), `${label} must render the insights panel`);
  assert(html.includes('data-i18n="p83_insights_title"'), `${label} must translate the panel title`);
  assert(html.includes('id="emInsightsGross"'), `${label} must show gross revenue`);
  assert(html.includes('id="emInsightsNet"'), `${label} must show net revenue`);
  assert(html.includes('id="emInsightsActive"'), `${label} must show active orders`);
  assert(html.includes('id="emInsightsStockList"'), `${label} must show stock alerts`);
  assert(html.includes('id="emInsightsAnomalyList"'), `${label} must show anomaly alerts`);
  assert(html.includes('id="emInsightsLocked"'), `${label} must show the 2FA locked notice`);
  assert(html.includes('admin-insights.css'), `${label} must load the insights stylesheet`);
  assert(html.includes('admin-insights.js'), `${label} must load the insights script`);
});

assert(insightsCss.includes('.em-insights-panel'), 'insights stylesheet must style the panel');
assert(insightsCss.includes('.em-insights-restock'), 'insights stylesheet must style quick restock');
assert(insightsCss.includes('.badge-last-unit'), 'insights stylesheet must style last-unit badges');
console.log('  [PASS] Seller Central renders the Sales & Security Insights panel.');

/* --------------------------------------------------------------------------
   4. admin-insights.js behaviour (static contract + vm smoke test)
   -------------------------------------------------------------------------- */
assert(insightsJs.includes('/admin/analytics/summary'), 'insights script must call the summary endpoint');
assert(insightsJs.includes('/admin/products/'), 'insights script must call the restock endpoint');
assert(insightsJs.includes('"/stock"') || insightsJs.includes('/stock"'), 'restock path must end with /stock');
assert(insightsJs.includes('"PATCH"') || insightsJs.includes("method: \"PATCH\""), 'restock must use PATCH');
assert(insightsJs.includes('Authorization'), 'insights script must send the bearer token');
assert(insightsJs.includes('ADMIN_2FA_SESSION_REQUIRED'), 'insights script must handle the 2FA locked state');
assert(insightsJs.includes('EMAdminInsights'), 'insights script must expose window.EMAdminInsights');
assert(insightsJs.includes('p83_last_unit_badge'), 'insights script must render the last-unit badge key');
assert(insightsJs.includes('p83_anomaly_cancellation_spike'), 'insights script must map anomaly codes to labels');

const sandbox = {
  window: {
    EM_TRANSLATIONS: { en: { p83_insights_title: 'Sales & Security Insights' } },
    localStorage: { getItem: () => null, setItem: () => {} },
    document: undefined
  },
  console
};
sandbox.window.document = {
  readyState: 'complete',
  querySelector: () => null,
  addEventListener: () => {},
  createElement: () => ({ className: '', textContent: '', appendChild: () => {}, setAttribute: () => {}, addEventListener: () => {} })
};
sandbox.window.fetch = async () => ({ ok: false, status: 403, json: async () => ({ code: 'ADMIN_2FA_SESSION_REQUIRED' }) });
sandbox.fetch = sandbox.window.fetch;
sandbox.Intl = Intl;
vm.runInNewContext(insightsJs, sandbox, { filename: 'admin-insights.js' });
assert(sandbox.window.EMAdminInsights, 'admin-insights.js must register window.EMAdminInsights');
assert.strictEqual(typeof sandbox.window.EMAdminInsights.load, 'function');
assert.strictEqual(sandbox.window.EMAdminInsights.restockPath, '/admin/products/:id/stock');
console.log('  [PASS] admin-insights.js loads cleanly and exposes its contract.');

/* --------------------------------------------------------------------------
   5. i18n: 11 Indian languages × every label
   -------------------------------------------------------------------------- */
const translationsCode = read('translations.js');
const marker = 'var PHASE83_ANALYTICS_SECURITY_I18N = ';
const startIndex = translationsCode.indexOf(marker);
assert(startIndex !== -1, 'translations.js must declare PHASE83_ANALYTICS_SECURITY_I18N');
const objectStart = translationsCode.indexOf('{', startIndex);
let depth = 0;
let objectEnd = -1;
for (let index = objectStart; index < translationsCode.length; index += 1) {
  const char = translationsCode[index];
  if (char === '{') depth += 1;
  if (char === '}') {
    depth -= 1;
    if (depth === 0) {
      objectEnd = index;
      break;
    }
  }
}
assert(objectEnd > objectStart, 'PHASE83_ANALYTICS_SECURITY_I18N must be a complete object literal');
const dictionary = new Function(`return (${translationsCode.slice(objectStart, objectEnd + 1)});`)();

const languages = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const requiredKeys = [
  'p83_insights_title',
  'p83_insights_subtitle',
  'p83_revenue_gross',
  'p83_revenue_net',
  'p83_active_orders',
  'p83_average_order',
  'p83_inventory_heading',
  'p83_last_unit_badge',
  'p83_out_of_stock_badge',
  'p83_healthy_stock',
  'p83_restock',
  'p83_restock_placeholder',
  'p83_restock_success',
  'p83_restock_failed',
  'p83_anomalies_heading',
  'p83_no_anomalies',
  'p83_locked_2fa',
  'p83_loading',
  'p83_refresh',
  'p83_updated_at',
  'p83_risk_high',
  'p83_risk_medium',
  'p83_risk_normal',
  'p83_anomaly_cancellation_spike',
  'p83_anomaly_refund_spike',
  'p83_anomaly_high_value_order_burst',
  'p83_anomaly_security_attempt_spike'
];

languages.forEach((lang) => {
  assert(dictionary[lang], `Phase 83 dictionary must include "${lang}"`);
  requiredKeys.forEach((key) => {
    assert(
      typeof dictionary[lang][key] === 'string' && dictionary[lang][key].trim().length > 0,
      `Phase 83 "${lang}" dictionary must define ${key}`
    );
  });
});
console.log(`  [PASS] All ${languages.length} Indian languages ship every Phase 83 label.`);

/* --------------------------------------------------------------------------
   6. Brand safety
   -------------------------------------------------------------------------- */
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho)\b/i;
const violations = [];
languages.forEach((lang) => {
  Object.keys(dictionary[lang] || {}).forEach((key) => {
    const value = `${lang}:${key}:${dictionary[lang][key]}`;
    if (FORBIDDEN_BRAND.test(value)) violations.push(value);
  });
});
assert.strictEqual(violations.length, 0, `Phase 83 translations must stay ElectroMart branded: ${violations.join(', ')}`);

[dashboardHtml, portalHtml].forEach((html, index) => {
  const label = index === 0 ? 'admin-dashboard.html' : 'admin.html';
  const visible = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .match(/>([^<]+)</g) || [];
  const leaks = visible
    .map((entry) => entry.slice(1, -1).trim())
    .filter((text) => text && FORBIDDEN_BRAND.test(text));
  assert.strictEqual(leaks.length, 0, `${label} must stay ElectroMart branded: ${leaks.join(', ')}`);
});
console.log('  [PASS] Phase 83 customer-visible copy is 100% ElectroMart branded.');

console.log('\n✅ Phase 83 seller analytics & low-stock guard contract passed.\n');
