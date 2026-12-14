// Phase 66 — Real headless Chrome audit of live language switching (all 11 languages).
// Verifies the header flyout radio AND language-settings.html translate visible
// page text immediately into the target script, persist both storage keys,
// update <html lang> / dir and the header pill (IN HI, IN TA, ...).
const path = require('node:path');
const { chromium } = require('playwright');

const BASE = process.env.EM_BASE_URL || 'http://127.0.0.1:5500';
const LANGUAGES = [
  { code: 'en', name: 'English', script: /[A-Za-z]/, sample: /Great Indian Festival|Today's Deals|Bestselling/i },
  { code: 'hi', name: 'Hindi', script: /[\u0900-\u097F]/ },
  { code: 'ta', name: 'Tamil', script: /[\u0B80-\u0BFF]/ },
  { code: 'te', name: 'Telugu', script: /[\u0C00-\u0C7F]/ },
  { code: 'kn', name: 'Kannada', script: /[\u0C80-\u0CFF]/ },
  { code: 'ml', name: 'Malayalam', script: /[\u0D00-\u0D7F]/ },
  { code: 'bn', name: 'Bengali', script: /[\u0980-\u09FF]/ },
  { code: 'mr', name: 'Marathi', script: /[\u0900-\u097F]/ },
  { code: 'ur', name: 'Urdu', script: /[\u0600-\u06FF]/ },
  { code: 'pa', name: 'Punjabi', script: /[\u0A00-\u0A7F]/ },
  { code: 'gu', name: 'Gujarati', script: /[\u0A80-\u0AFF]/ }
];

let passed = 0;
let failed = 0;
function check(cond, label) {
  if (cond) {
    passed++;
    console.log('  ok   ' + label);
  } else {
    failed++;
    console.log('  FAIL ' + label);
  }
}

async function pageTextSnapshot(page) {
  return page.evaluate(() => ({
    lang: document.documentElement.lang,
    dir: document.documentElement.dir,
    pill: (document.querySelector('.lang-text') || document.querySelector('#currentLangCode') || {}).textContent || '',
    heading: (document.querySelector('.hero-content h1') || document.querySelector('h1') || {}).textContent || '',
    rail: (document.querySelector('.category-quick-link') || document.querySelector('.amz-shelf-title') || {}).textContent || '',
    storedV1: localStorage.getItem('electromart_lang_v1'),
    storedLegacy: localStorage.getItem('electromart_lang'),
    url: location.href
  }));
}

async function selectInHeader(page, lang) {
  const picker = page.locator('.nav-lang-picker').first();
  if (await picker.count()) {
    try { await picker.click({ timeout: 3000 }); } catch (e) {}
    await page.waitForTimeout(150);
  }
  const radio = page.locator(`input[name="headerLangRadio"][value="${lang}"]`);
  try {
    await radio.check({ force: true, timeout: 5000 });
  } catch (e) {
    // A direction flip to/from Urdu reloads the document mid-click.
    await page.evaluate((code) => {
      const input = document.querySelector(`input[name="headerLangRadio"][value="${code}"]`);
      if (input) {
        input.checked = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }, lang).catch(() => {});
  }
  await page.waitForLoadState('load').catch(() => {});
  await page.waitForTimeout(900);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const consoleErrors = [];
  const pageErrors = [];

  console.log('\n[1] Fresh visit -> click each of the 11 header flyout languages');
  for (const entry of LANGUAGES) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    if (entry.code === 'en') {
      // Start on Hindi so clicking English proves a real visible change.
      await context.addInitScript(() => {
        localStorage.setItem('electromart_lang_v1', 'hi');
        localStorage.setItem('electromart_lang', 'hi');
      });
    }
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`${entry.code}: ${m.text()}`); });
    page.on('pageerror', (e) => pageErrors.push(`${entry.code}: ${e.message}`));
    await page.goto(`${BASE}/index.html`, { waitUntil: 'networkidle' });
    await selectInHeader(page, entry.code);
    const snap = await pageTextSnapshot(page);
    const visible = `${snap.heading} ${snap.rail}`;
    check(snap.lang === entry.code, `${entry.code}: <html lang> is ${entry.code} (got ${snap.lang})`);
    check(snap.dir === (entry.code === 'ur' ? 'rtl' : 'ltr'), `${entry.code}: dir is ${entry.code === 'ur' ? 'rtl' : 'ltr'} (got ${snap.dir})`);
    check(snap.storedV1 === entry.code && snap.storedLegacy === entry.code, `${entry.code}: both storage keys written`);
    check(snap.pill.trim().toUpperCase() === entry.code.toUpperCase(), `${entry.code}: header pill shows ${entry.code.toUpperCase()} (got ${snap.pill.trim()})`);
    if (entry.code === 'en') {
      check(entry.sample.test(visible), `en: visible page text is English ("${visible.trim().slice(0, 60)}")`);
    } else {
      check(entry.script.test(visible), `${entry.code}: visible page text is in ${entry.name} script ("${visible.trim().slice(0, 48)}")`);
    }
    await context.close();
  }

  console.log('\n[2] Sequential LTR switching without any reload (hi -> ta -> te -> kn -> ml -> bn -> mr -> pa -> gu -> en)');
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`seq: ${m.text()}`); });
    page.on('pageerror', (e) => pageErrors.push(`seq: ${e.message}`));
    await page.goto(`${BASE}/index.html`, { waitUntil: 'networkidle' });
    const startedUrl = page.url();
    const sequence = ['hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'pa', 'gu', 'en'];
    for (const code of sequence) {
      const entry = LANGUAGES.find((l) => l.code === code);
      await selectInHeader(page, code);
      const snap = await pageTextSnapshot(page);
      const visible = `${snap.heading} ${snap.rail}`;
      const ok = snap.lang === code && snap.storedV1 === code && snap.storedLegacy === code &&
        (code === 'en' ? entry.sample.test(visible) : entry.script.test(visible));
      check(ok, `sequence -> ${code}: lang/storage/text updated (${visible.trim().slice(0, 34)})`);
      check(page.url() === startedUrl, `sequence -> ${code}: no document reload for ${code === 'en' ? 'LTR' : 'LTR'} switch`);
    }
    await context.close();
  }

  console.log('\n[3] language-settings.html live preview for all 11 languages');
  {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`settings: ${m.text()}`); });
    page.on('pageerror', (e) => pageErrors.push(`settings: ${e.message}`));
    await page.goto(`${BASE}/language-settings.html`, { waitUntil: 'networkidle' });
    for (const entry of LANGUAGES) {
      try {
        await page.locator(`input[name="languagePref"][value="${entry.code}"]`).check({ force: true });
      } catch (e) {
        await page.evaluate((code) => {
          const input = document.querySelector(`input[name="languagePref"][value="${code}"]`);
          if (input) {
            input.checked = true;
            input.dispatchEvent(new Event('change', { bubbles: true }));
          }
        }, entry.code);
      }
      await page.waitForTimeout(350);
      const snap = await page.evaluate(() => ({
        lang: document.documentElement.lang,
        dir: document.documentElement.dir,
        pill: (document.querySelector('.lang-text') || {}).textContent || '',
        heading: (document.querySelector('h1') || {}).textContent || ''
      }));
      if (entry.code === 'en') {
        check(snap.lang === 'en' && /Language Settings/i.test(snap.heading), `settings en: heading translated ("${snap.heading.trim()}")`);
      } else {
        check(snap.lang === entry.code && entry.script.test(snap.heading), `settings ${entry.code}: heading in ${entry.name} script ("${snap.heading.trim().slice(0, 34)}")`);
      }
      check(snap.pill.trim().toUpperCase() === entry.code.toUpperCase(), `settings ${entry.code}: header pill shows ${entry.code.toUpperCase()}`);
      check(snap.dir === (entry.code === 'ur' ? 'rtl' : 'ltr'), `settings ${entry.code}: dir is ${entry.code === 'ur' ? 'rtl' : 'ltr'}`);
    }
    await context.close();
  }

  await browser.close();

  console.log('\n[4] Console hygiene');
  check(consoleErrors.length === 0, `zero console errors (${consoleErrors.length})`);
  check(pageErrors.length === 0, `zero uncaught page errors (${pageErrors.length})`);
  if (consoleErrors.length) console.log('   ' + consoleErrors.slice(0, 5).join('\n   '));
  if (pageErrors.length) console.log('   ' + pageErrors.slice(0, 5).join('\n   '));

  console.log('\n==================================================');
  console.log(`Phase 66 language audit: ${passed} passed, ${failed} failed.`);
  console.log('==================================================');
  process.exit(failed > 0 ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
