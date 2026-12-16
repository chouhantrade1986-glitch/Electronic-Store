const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

console.log('======================================================================');
console.log('=== Phase 63 — Final Production Go-Live & Release Readiness ==========');
console.log('======================================================================');

// ---------------------------------------------------------------------------
// 1. Bilingual GO-LIVE checklist exists and covers the required runbook.
// ---------------------------------------------------------------------------
const checklist = read('GO_LIVE_CHECKLIST.md');
assert.ok(/[\u0900-\u097F]/.test(checklist), 'GO_LIVE_CHECKLIST.md must include Hindi (Devanagari) copy');
assert.match(checklist, /ElectroMart/i, 'GO_LIVE_CHECKLIST.md must use ElectroMart branding');

for (const token of [
  'Render',
  'Railway',
  'Docker',
  'NODE_ENV=production',
  'PII_ENCRYPTION_KEY',
  'JWT_SECRET',
  'openssl rand -hex 32',
  'electromart.in',
  'api.electromart.in',
  '/api/health',
  'DNS',
  'Rollback',
  'Go-Live',
  '101 / 101',
  '175 / 175',
  '13 / 13'
]) {
  assert.ok(checklist.includes(token), `GO_LIVE_CHECKLIST.md must document "${token}"`);
}
assert.ok(
  checklist.includes('backend/src/data/db.json'),
  'GO_LIVE_CHECKLIST.md must warn that protected db.json is never committed'
);

// ---------------------------------------------------------------------------
// 2. Render blueprint is production-aligned.
// ---------------------------------------------------------------------------
const renderYaml = read('render.yaml');
assert.match(renderYaml, /type:\s*web/, 'render.yaml must declare a web service');
assert.match(renderYaml, /healthCheckPath:\s*\/api\/health/, 'render.yaml health check must target /api/health');
assert.match(renderYaml, /startCommand:\s*npm --prefix backend start/, 'render.yaml must start the backend via npm start');
assert.match(renderYaml, /NODE_ENV\s*\n?\s*value:\s*production/, 'render.yaml must force NODE_ENV=production');
assert.match(renderYaml, /NODE_VERSION\s*\n?\s*value:\s*["']?24["']?/, 'render.yaml must pin a Node 24 runtime');
assert.match(renderYaml, /plan:\s*free/, 'render.yaml must stay on the zero-cost free plan');
for (const key of ['PII_ENCRYPTION_KEY', 'JWT_SECRET', 'OTP_HASH_PEPPER']) {
  assert.ok(renderYaml.includes(key), `render.yaml must declare ${key}`);
  assert.match(renderYaml, new RegExp(`${key}[\\s\\S]{0,40}sync:\\s*false`), `${key} must be a platform-managed secret`);
}
for (const key of ['PUBLIC_STORE_BASE_URL', 'PUBLIC_API_BASE_URL', 'CORS_ALLOWED_ORIGINS']) {
  assert.ok(renderYaml.includes(key), `render.yaml must declare ${key}`);
}

// ---------------------------------------------------------------------------
// 3. Dockerfile is production-aligned and Node-24 based (node:sqlite).
// ---------------------------------------------------------------------------
const dockerfile = read('Dockerfile');
assert.match(dockerfile, /FROM\s+node:(22|24)-alpine/, 'Dockerfile must use a Node 22+ alpine image');
assert.ok(!/FROM\s+node:(1[0-9]|20)-alpine/.test(dockerfile), 'Dockerfile must not use a pre-node:sqlite runtime');
assert.match(dockerfile, /ENV NODE_ENV=production/, 'Dockerfile must set NODE_ENV=production');
assert.match(dockerfile, /EXPOSE\s+4000/, 'Dockerfile must expose port 4000');
assert.match(dockerfile, /HEALTHCHECK[\s\S]*?\/api\/health/, 'Dockerfile healthcheck must hit /api/health');
assert.match(dockerfile, /CMD\s+\["node",\s*"backend\/src\/server\.js"\]/, 'Dockerfile must start backend/src/server.js');
assert.match(dockerfile, /USER\s+electromart/, 'Dockerfile must run as a non-root user');

// ---------------------------------------------------------------------------
// 4. .dockerignore keeps secrets and local data out of the image.
// ---------------------------------------------------------------------------
const dockerignore = read('.dockerignore');
for (const pattern of [
  'backend/.env',
  'backend/src/data/db.json',
  'backend/src/data/db.json.bak',
  'backend/src/data/*.sqlite',
  'scratch/',
  'qa-reports/',
  'node_modules/',
  'opencode.json'
]) {
  assert.ok(dockerignore.includes(pattern), `.dockerignore must exclude ${pattern}`);
}

// ---------------------------------------------------------------------------
// 5. /api/health endpoint + runtime snapshot shape.
// ---------------------------------------------------------------------------
const serverJs = read('backend/src/server.js');
assert.match(serverJs, /app\.get\("\/api\/health"/, 'server.js must expose GET /api/health');
assert.match(serverJs, /buildRuntimeHealthSnapshot\(\)/, 'health endpoint must use buildRuntimeHealthSnapshot');
assert.match(serverJs, /snapshot\.ok\s*\?\s*200\s*:\s*503/, 'health endpoint must return 503 when degraded');
assert.match(serverJs, /app\.get\("\/api\/config\.js"/, 'server.js must expose /api/config.js');

const runtimeHealth = read('backend/src/lib/runtimeHealth.js');
assert.ok(runtimeHealth.includes('electromart-backend'), 'runtime health must identify the ElectroMart backend service');
assert.ok(runtimeHealth.includes('criticalDependencies'), 'runtime health must aggregate critical dependencies');
assert.ok(runtimeHealth.includes('resolveJwtSecret'), 'runtime health must validate JWT configuration');

// ---------------------------------------------------------------------------
// 6. SQLite normalization schema covers gift cards + payment sources, so the
//    live snapshot is fully managed without editing the protected db.json.
// ---------------------------------------------------------------------------
const sqliteStore = require('../backend/src/lib/sqliteStore');
const fixture = {
  giftCards: [{ id: 'gc-1', orderId: 'o-1', buyerUserId: 'u-1', status: 'active', amount: 500, balance: 500 }],
  giftCardRedemptions: [{ id: 'gr-1', reservationId: 'r-1', giftCardId: 'gc-1', orderId: 'o-1', status: 'captured' }],
  paymentSourceReservations: [{ id: 'r-1', orderId: 'o-1', userId: 'u-1', status: 'reserved', amountDue: 0 }],
  corporateRegistries: [{ id: 'cr-1', createdBy: 'u-1', organizationId: 'org-1' }],
  corporateInvoices: [{ id: 'ci-1', orderId: 'o-1', status: 'requested' }]
};
const coverage = sqliteStore.summarizeNormalizationCoverage(fixture);
assert.equal(coverage.fullyNormalized, true, 'gift card and payment-source collections must be managed by the SQLite schema');
for (const key of ['giftCards', 'giftCardRedemptions', 'paymentSourceReservations']) {
  assert.ok(coverage.managedTopLevelKeys.includes(key), `${key} must be a managed top-level key`);
}

// The protected live snapshot is also fully normalized (read-only inspection).
const liveSnapshot = JSON.parse(read('backend/src/data/db.json'));
assert.equal(
  sqliteStore.summarizeNormalizationCoverage(liveSnapshot).fullyNormalized,
  true,
  'the current db.json snapshot must be fully covered by the managed schema'
);

// ---------------------------------------------------------------------------
// 7. Runtime requirement is declared consistently.
// ---------------------------------------------------------------------------
for (const pkg of ['package.json', 'backend/package.json']) {
  const parsed = JSON.parse(read(pkg));
  assert.ok(parsed.engines && parsed.engines.node, `${pkg} must declare engines.node`);
  assert.match(parsed.engines.node, /22\.13|2[4-9]|[3-9][0-9]/, `${pkg} engines.node must require 22.13+`);
}

// ---------------------------------------------------------------------------
// 8. Deployment guide reflects the Phase 62 assets and Phase 63 metrics.
// ---------------------------------------------------------------------------
const guide = read('DEPLOYMENT_GUIDE.md');
assert.ok(guide.includes('101 frontend suites'), 'DEPLOYMENT_GUIDE.md must reference 101 frontend suites');
assert.ok(guide.includes('175 backend unit tests'), 'DEPLOYMENT_GUIDE.md must reference 175 backend unit tests');
assert.ok(guide.includes('Phase 62'), 'DEPLOYMENT_GUIDE.md must reference Phase 62 accessibility assets');
assert.ok(guide.includes('skip-to-content'), 'DEPLOYMENT_GUIDE.md must document the skip-to-content asset');
assert.match(guide, /22\.13\+?/, 'DEPLOYMENT_GUIDE.md must state the Node 22.13+ requirement');
assert.ok(guide.includes('electromart.in'), 'DEPLOYMENT_GUIDE.md must document the electromart.in domain');

// ---------------------------------------------------------------------------
// 9. Phase 62 accessibility contracts remain in the release assets.
// ---------------------------------------------------------------------------
assert.ok(read('header.js').includes('amz-skip-link'), 'header.js must still inject the skip-to-content link');
assert.ok(read('universal-i18n-bus.js').includes('documentElement.dir'), 'i18n bus must still sync document direction');
for (const sheet of ['amazon-theme.css', 'department-hub.css', 'cart.css', 'checkout.css', 'orders.css']) {
  assert.ok(read(sheet).includes('html[dir="rtl"]'), `${sheet} must still ship Urdu RTL rules`);
}
const translationsWindow = { location: { pathname: '/index.html' } };
const translationsDoc = {
  readyState: 'complete',
  documentElement: { lang: 'en', setAttribute: function (k, v) { this[k] = v; } },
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
  assert.ok(translations[lang] && translations[lang].p62_skip_to_content, `p62_skip_to_content must exist in ${lang}`);
}

// ---------------------------------------------------------------------------
// 10. 100% ElectroMart branding in deployment/release documents.
// ---------------------------------------------------------------------------
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart|snapdeal|meesho)\b/i;
// Internal identifiers inside code spans (e.g. `amazon-theme.css`) are allowed by
// the project rules; scan only customer-facing prose.
const visibleProse = (source) => source
  .replace(/```[\s\S]*?```/g, ' ')
  .replace(/`[^`]*`/g, ' ');
for (const file of ['GO_LIVE_CHECKLIST.md', 'DEPLOYMENT_GUIDE.md', 'render.yaml', 'Dockerfile', '.dockerignore']) {
  assert.ok(!FORBIDDEN_BRAND.test(visibleProse(read(file))), `${file} must not contain third-party marketplace branding`);
}
for (const lang of Object.keys(translations)) {
  for (const [key, value] of Object.entries(translations[lang])) {
    if (typeof value !== 'string') continue;
    assert.ok(!FORBIDDEN_BRAND.test(value), `translation ${lang}.${key} must be pure ElectroMart`);
  }
}

console.log('✓ Phase 63 production go-live, health, deployment and brand-safety contracts hold.');
