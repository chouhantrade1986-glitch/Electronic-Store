'use strict';

// ElectroMart regression: 'All' (All Departments) drawer full-height + outside-click close,
// and language switcher dropdown (all 11 languages) unclipped.
// Verifies CSS + JS wiring across amazon-theme.css, index-inline.css, header.html,
// header.js, menu-manager.js, universal-i18n-bus.js and scratch/run_all_tests.js CI sync.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
let passed = 0;
let failed = 0;
const failures = [];

function check(condition, message) {
  if (condition) {
    passed++;
    console.log(`  \u2713 PASS: ${message}`);
  } else {
    failed++;
    failures.push(message);
    console.error(`  \u2717 FAIL: ${message}`);
  }
}

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

const theme = read('amazon-theme.css');
const indexInline = read('index-inline.css');
const headerHtml = read('header.html');
const headerJs = read('header.js');
const menuManager = read('menu-manager.js');
const i18nBus = read('universal-i18n-bus.js');
const runAllTests = read('scratch/run_all_tests.js');
const smokeSuite = read('.github/workflows/smoke-suite.yml');
const releaseGuardrails = read('.github/workflows/release-guardrails.yml');

const LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];

console.log('\n=== ElectroMart Header Drawer & Language Dropdown Regression ===\n');

// ---------- 1. All Departments drawer: full-height, unclipped ----------
console.log('1. All (All Departments) side drawer full-height + unclipped:');

check(/\.dept-sidebar\b[^}]*position:\s*fixed/is.test(theme),
  "'.dept-sidebar' uses position: fixed");
check(/\.dept-sidebar\b[^}]*top:\s*0/is.test(theme),
  "'.dept-sidebar' top: 0");
check(/\.dept-sidebar\b[^}]*bottom:\s*0/is.test(theme),
  "'.dept-sidebar' bottom: 0");
check(/\.dept-sidebar\b[^}]*height:\s*100vh/is.test(theme),
  "'.dept-sidebar' height: 100vh");
check(/\.dept-sidebar\b[^}]*max-height:\s*100vh/is.test(theme),
  "'.dept-sidebar' max-height: 100vh");
check(/\.dept-sidebar\b[^}]*overflow-y:\s*auto/is.test(theme),
  "'.dept-sidebar' overflow-y: auto");
check(/\.dept-sidebar\b[^}]*z-index:\s*10000\b/is.test(theme),
  "'.dept-sidebar' z-index: 10000");

check(/\.dept-overlay\b[^}]*position:\s*fixed/is.test(theme),
  "'.dept-overlay' uses position: fixed");
check(/\.dept-overlay\b[^}]*inset:\s*0/is.test(theme),
  "'.dept-overlay' inset: 0 (full-screen backdrop)");
check(/\.dept-overlay\b[^}]*height:\s*100vh/is.test(theme),
  "'.dept-overlay' full-screen height 100vh");
check(/\.dept-overlay\b[^}]*z-index:\s*9999\b/is.test(theme),
  "'.dept-overlay' backdrop z-index: 9999");

// header/nav not clipping overflowing dropdowns / drawer
check(/\.site-header\b[^}]*overflow:\s*visible/is.test(theme) || /\.site-header\b[^}]*overflow:\s*visible/is.test(indexInline),
  "'.site-header' does not clip with overflow:hidden (overflow: visible)");
check(!/\.site-header\b[^}]*overflow-x:\s*hidden/is.test(theme),
  "'.site-header' has no overflow-x:hidden clipping");
check(/\.top-nav\b[^}]*overflow:\s*visible/is.test(theme),
  "'.top-nav' overflow: visible");
check(/\.nav-actions\b[^}]*overflow:\s*visible/is.test(theme),
  "'.nav-actions' overflow: visible");

// 'All' trigger wiring + drawer markup
check(/id="deptTrigger"/.test(headerHtml) || /id="deptTrigger"/.test(headerJs),
  "'All' (All Departments) trigger #deptTrigger present");
check(/data-i18n="all"/.test(headerHtml) || /data-i18n="all"/.test(headerJs),
  "'All' label wired (data-i18n=\"all\")");
check(/id="deptSidebar"/.test(headerHtml) && /id="deptSidebar"/.test(headerJs),
  "drawer #deptSidebar present in header.html and injected header");
check(/id="deptOverlay"/.test(headerHtml) && /id="deptOverlay"/.test(headerJs),
  "backdrop #deptOverlay present in header.html and injected header");
check(/Hello,?/.test(headerHtml) || /hello_sign_in_menu/.test(headerHtml) || /hello_sign_in_menu/.test(headerJs),
  "drawer shows 'Hello, sign in' region");
check(/Trending/.test(headerHtml) || /menu_trending/.test(headerHtml) || /menu_trending/.test(headerJs),
  "drawer shows 'Trending'");

// Streamlined top bar: exactly the 7 most useful primary links next to the All button.
console.log('\n1b. Streamlined 7-link top sub-nav + no right-edge clipping:');
const PRIMARY_LINKS = [
  'todays_deals', 'best_sellers', 'buy_again_nav_label', 'nav_coupons',
  'nav_gift_cards', 'prime_nav_link', 'customer_service'
];
for (const [label, src] of [['header.html', headerHtml], ['header.js', headerJs]]) {
  const quick = (src.match(/<div class="category-quick-links">([\s\S]*?)<\/div>/i) || [, ''])[1] || '';
  const linkCount = (quick.match(/class="category-quick-link/g) || []).length;
  check(linkCount === 7, `${label}: top sub-nav has exactly 7 primary links (found ${linkCount})`);
  check(PRIMARY_LINKS.every((k) => quick.includes(`data-i18n="${k}"`)),
    `${label}: top sub-nav contains ${PRIMARY_LINKS.join(', ')}`);
  check(quick.includes('ElectroMart Plus'), `${label}: visible 'Prime' replaced with 'ElectroMart Plus'`);
  check(!/category-nav-promo/.test(src), `${label}: no extra promo strip on top bar`);
  check(!/overflow:\s*hidden/.test(quick), `${label}: no overflow:hidden on top bar (no right-edge clipping)`);
}
check(!/👑 Prime/.test(headerHtml + headerJs), 'no visible 👑 Prime label anywhere in header');
check(!/data-i18n="prime_nav_link"[^>]*>\s*(?:👑\s*)?Prime/.test(headerHtml + headerJs),
  'no visible Prime label on ElectroMart Plus link');

// ---------- 2. Outside-click close + Escape ----------
console.log('\n2. Outside-click + Escape closing:');

const headerSrc = headerJs + '\n' + menuManager;
check(/addEventListener\(\s*['"]click['"]/.test(headerSrc),
  'document-level click handler present');
check(/closeSidebar\s*\(/.test(headerJs),
  'closeSidebar() exists in header.js');
check(/deptOverlay[\s\S]{0,80}addEventListener\(\s*['"]click['"][\s\S]{0,40}closeSidebar/.test(headerJs),
  'clicking backdrop (#deptOverlay) closes drawer');
check(/\.contains\(\s*e\.target\s*\)/.test(headerSrc) || /\.contains\(\s*target\s*\)/.test(headerSrc),
  'clicks inside drawer are ignored for outside-close');
check(/deptSidebar\.contains/.test(headerSrc),
  '#deptSidebar.contains(...) used to detect inside vs outside');
check(/e\.key\s*===\s*['"]Escape['"]/.test(headerSrc) || /key\s*===\s*['"]Escape['"]/.test(headerSrc),
  'Escape key closes drawer');
check(/classList\.remove\(\s*['"]open['"]\s*\)/.test(headerJs),
  'drawer .open class removed on close');
check(/setAttribute\(\s*['"]hidden['"]\s*,\s*['"]['"]\s*\)/.test(headerJs),
  'drawer hidden restored on close');

// ---------- 3. Language switcher dropdown: all 11 languages, unclipped ----------
console.log('\n3. Language switcher dropdown (11 languages) unclipped:');

check(/\.nav-lang-dropdown-wrap\b[^}]*position:\s*relative/is.test(theme),
  "'.nav-lang-dropdown-wrap' position: relative");
check(/\.nav-lang-dropdown-wrap\b[^}]*overflow:\s*visible/is.test(theme),
  "'.nav-lang-dropdown-wrap' overflow: visible");
check(/\.lang-flyout-menu\b[^}]*position:\s*absolute/is.test(theme),
  "'.lang-flyout-menu' position: absolute");
check(/\.lang-flyout-menu\b[^}]*z-index:\s*9998\b/is.test(theme),
  "'.lang-flyout-menu' z-index: 9998");
check(/\.lang-flyout-menu\b[^}]*max-height:\s*80vh/is.test(theme),
  "'.lang-flyout-menu' max-height: 80vh");
check(/\.lang-flyout-menu\b[^}]*overflow-y:\s*auto/is.test(theme),
  "'.lang-flyout-menu' overflow-y: auto");
check(/\.lang-flyout-menu\b[^}]*height:\s*auto/is.test(theme),
  "'.lang-flyout-menu' height: auto");

for (const [label, src] of [['header.html', headerHtml], ['header.js', headerJs]]) {
  const allPresent = LANGS.every((lang) => src.includes(`value="${lang}"`));
  check(allPresent, `${label}: all 11 headerLangRadio languages present (${LANGS.join(', ')})`);
  const itemCount = (src.match(/lang-flyout-item/g) || []).length;
  check(itemCount >= 11, `${label}: at least 11 .lang-flyout-item entries (found ${itemCount})`);
  check(src.includes('name="headerLangRadio"'), `${label}: headerLangRadio radio group present`);
}

check(/applyFullPageTranslation|applyTranslations|applyGlobalThemeTranslation/.test(i18nBus + headerJs),
  'language change triggers full translation re-apply');
check(/electromart_lang_v1/.test(headerJs + i18nBus) && /electromart_lang\b/.test(headerJs + i18nBus),
  'dual-write language storage keys electromart_lang_v1 + electromart_lang');
check(/preventDefault/.test(i18nBus) || /addEventListener\(\s*['"]click['"]/.test(i18nBus),
  'universal-i18n-bus.js wires language dropdown (click + preventDefault)');

// 'All' drawer organized into 4 clean sections (menu-manager syncs them).
console.log('\n3b. All drawer 4 clean sections:');
const SECTION_KEYS = ['menu_trending', 'menu_shop_department', 'menu_programs', 'menu_help_settings'];
for (const [label, src] of [['header.html', headerHtml], ['header.js', headerJs]]) {
  const sectionCount = (src.match(/class="dept-section(?:\s|")/g) || []).length;
  check(sectionCount === 4, `${label}: drawer has 4 clean .dept-section blocks (found ${sectionCount})`);
  check(SECTION_KEYS.every((k) => src.includes(`data-i18n="${k}"`)),
    `${label}: 4 section headers ${SECTION_KEYS.join(', ')}`);
  const RESTORED_KEYS = [
    'all_products', 'nav_emi', 'nav_subscriptions', 'nav_loyalty', 'nav_edu',
    'nav_gaming', 'nav_launchpad', 'nav_tradein', 'fast_delivery',
    'nav_corporate_gifting', 'business_gst_invoicing', 'nav_coupons', 'nav_gift_cards'
  ];
  check(RESTORED_KEYS.every((k) => src.includes(`data-i18n="${k}"`)),
    `${label}: removed top-bar links preserved inside drawer (all_products, nav_emi, nav_subscriptions, nav_loyalty, nav_edu, nav_gaming, nav_launchpad, nav_tradein, fast_delivery, B2B/corporate gifting)`);
}
check(menuManager.includes('syncDrawerMenuItems'), 'menu-manager.js syncDrawerMenuItems syncs drawer');
check(menuManager.includes('dept-section') || menuManager.includes('menu_trending') || menuManager.includes('menu_programs'),
  'menu-manager.js syncs the 4 drawer sections');

// ---------- 4. CI sync (scratch/run_all_tests.js + smoke-suite.yml) ----------
console.log('\n4. scratch/run_all_tests.js & Smoke Suite CI sync:');

check(runAllTests.includes("startsWith('test-')") && runAllTests.includes("endsWith('.js')"),
  'run_all_tests auto-discovers scratch/test-*.js');
check(runAllTests.includes('test-deployment-readiness.js'),
  'run_all_tests keeps Phase 53 deployment-readiness check aligned');
check(/npm run smoke/.test(smokeSuite),
  'Smoke Suite CI runs smoke (npm run smoke)');
check(/npm run test:frontend/.test(releaseGuardrails),
  'Release Guardrails runs the centralized frontend regression command');
check(/npm run verify:hygiene/.test(releaseGuardrails),
  'Release Guardrails runs repository hygiene guardrails');
check(/npm run test:unit/.test(releaseGuardrails),
  'Release Guardrails runs backend unit tests');
check(fs.existsSync(path.join(ROOT, 'scratch', 'test-deployment-readiness.js')),
  'scratch/test-deployment-readiness.js exists');

// ---------- Brand safety ----------
console.log('\n5. Brand safety:');
check(read('amazon-theme.css').includes('ElectroMart') || read('header.html').includes('ElectroMart'),
  'ElectroMart branding present');

console.log(`\n=== Results: ${passed} passed, ${failed} failed ===\n`);
if (failures.length) {
  console.error('Failures:\n - ' + failures.join('\n - '));
}
process.exit(failed > 0 ? 1 : 0);
