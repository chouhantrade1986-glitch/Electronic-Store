const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const scratchDir = __dirname;
const files = fs.readdirSync(scratchDir).filter(f => f.startsWith('test-') && f.endsWith('.js'));
if (!files.includes('test-amazon-phase48.js')) {
  throw new Error('Phase 48 Buy Again contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase49.js')) {
  throw new Error('Phase 49 recommendations contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase50.js')) {
  throw new Error('Phase 50 reviews contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase51.js')) {
  throw new Error('Phase 51 security, ratings, and community contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase52.js')) {
  throw new Error('Phase 52 storefront theme and visual baseline contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase58.js')) {
  throw new Error('Phase 58 PDP buy box parity and cart performance contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase59.js')) {
  throw new Error('Phase 59 homepage category shelves and horizontal deal rails contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase60.js')) {
  throw new Error('Phase 60 department hub facets, sort, pagination and card parity contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase61.js')) {
  throw new Error('Phase 61 cart, checkout, orders end-to-end parity contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase62.js')) {
  throw new Error('Phase 62 accessibility, keyboard navigation and Urdu RTL contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase63.js')) {
  throw new Error('Phase 63 production go-live and release readiness contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase64.js')) {
  throw new Error('Phase 64 performance and visual-baseline hardening contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase65.js')) {
  throw new Error('Phase 65 commerce E2E audit and non-image CLS stability contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase66.js')) {
  throw new Error('Phase 66 video audit visual polish contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase67.js')) {
  throw new Error('Phase 67 video audit UI polish contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase68.js')) {
  throw new Error('Phase 68 language settings and cart parity contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase69.js')) {
  throw new Error('Phase 69 universal storefront footer contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase70.js')) {
  throw new Error('Phase 70 global auth, social sign-in and Conditions of Use contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase71.js')) {
  throw new Error('Phase 71/72 international OTP, trust score, pickup and return rules contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase73.js')) {
  throw new Error('Phase 73 pre-launch security hardening (headers, admin 2FA, price integrity, XSS) contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase74.js')) {
  throw new Error('Phase 74 performance & Core Web Vitals (lazy media, compression, cache headers, catalog cache) contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase75.js')) {
  throw new Error('Phase 75 SEO, dynamic sitemap, robots.txt and JSON-LD structured data contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase81.js')) {
  throw new Error('Phase 81 GST invoice and live shipment tracking contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase82.js')) {
  throw new Error('Phase 82 promo coupon engine and abandoned-cart recovery contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase83.js')) {
  throw new Error('Phase 83 seller analytics, anomaly detection and lean-launch stock guard contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase85.js')) {
  throw new Error('Phase 85 loyalty rewards ledger and wishlist price-drop contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase86.js')) {
  throw new Error('Phase 86 resilient storefront and trust strip contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase88.js')) {
  throw new Error('Phase 88 homepage UX and multilingual storefront contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase89.js')) {
  throw new Error('Phase 89 homepage rendering regressions contract must be registered in the frontend regression run.');
}
if (!files.includes('test-phase90-api-smoke-otp.js')) {
  throw new Error('Phase 90 API smoke order-security contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase91.js')) {
  throw new Error('Phase 91 PDP conversion contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase92.js')) {
  throw new Error('Phase 92 cart and checkout conversion contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase93.js')) {
  throw new Error('Phase 93 visual search and product quick-filter contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase94.js')) {
  throw new Error('Phase 94 order tracking, GST invoice, and return wizard contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase95.js')) {
  throw new Error('Phase 95 admin inventory automation, bulk editor, and coupon/banner manager contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase96.js')) {
  throw new Error('Phase 96 performance, SEO, PWA polish and 11-language final QA contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase97.js')) {
  throw new Error('Phase 97 product comparison drawer and interactive EMI calculator contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase98.js')) {
  throw new Error('Phase 98 custom PC builder and frequently bought together contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase99.js')) {
  throw new Error('Phase 99 verified reviews, product Q&A and ElectroMart Coins contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase98.5.js')) {
  throw new Error('Phase 98.5 unified PDP architecture and duplicate-style cleanup contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase99-extended.js')) {
  throw new Error('Phase 99 extended A+, Compare Similar, Protection Plan and Exchange Estimate contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase100.js')) {
  throw new Error('Phase 100 final milestone flagship search, save-for-later, live tracking, PIN estimator and gateway readiness contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase105.js')) {
  throw new Error('Phase 105 homepage image sizing and white-background studio frame contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase106.js')) {
  throw new Error('Phase 106 Pan-India logistics zone matrix and seller KYC onboarding contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase107.js')) {
  throw new Error('Phase 107 SEO schema, sitemap hardening and final production audit contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase108.js')) {
  throw new Error('Phase 108 unified self-service returns, RMA and idempotent refund contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase109.js')) {
  throw new Error('Phase 109 promo engine, server-backed bank EMI calculator and flash deal scheduler contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase110.js')) {
  throw new Error('Phase 110 B2B RFQ quotes, GST ITC portal and admin storefront CMS contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase111.js')) {
  throw new Error('Phase 111 support helpdesk, price-drop/back-in-stock alerts and INR formatting contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase112.js')) {
  throw new Error('Phase 112 Core Web Vitals, bundle splitting, safe offline PWA caching and final enterprise grand audit contract must be registered in the frontend regression run.');
}
if (!files.includes('test-amazon-phase113.js')) {
  throw new Error('Phase 113 production truth and observability contract must be registered in the frontend regression run.');
}

console.log(`Running ${files.length} test suites...`);
let passed = 0;
let failed = 0;
const failedTests = [];

for (const file of files) {
  const fullPath = path.join(scratchDir, file);
  try {
    execSync(`node "${fullPath}"`, { stdio: 'pipe' });
    console.log(`  ✓ PASS: ${file}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ FAIL: ${file}`);
    console.error(err.stdout ? err.stdout.toString() : '');
    console.error(err.stderr ? err.stderr.toString() : '');
    failed++;
    failedTests.push(file);
  }
}

console.log(`\n==================================================`);
console.log(`SUMMARY: ${passed} passed, ${failed} failed out of ${files.length} test suites.`);
console.log(`==================================================`);

if (failed > 0) {
  process.exit(1);
}


// Phase 53: Deployment Readiness
require('./test-deployment-readiness.js');
