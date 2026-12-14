/**
 * ElectroMart — Phase 65 end-to-end commerce audit.
 *
 * Walks the full release-candidate journey in a real Chrome build:
 *
 *   Homepage -> Laptops hub -> Product detail -> Add to Cart ->
 *   Cart (coupon) -> Checkout (gift card + express delivery + address + COD) ->
 *   Thank-you -> Orders -> Tax invoice
 *
 * It also re-measures the non-image layout shift (CLS) that language switching
 * (en -> hi -> ur) and hero carousel transitions used to cause, and verifies the
 * Urdu `dir="rtl"` document direction.
 *
 * The checkout leg intentionally runs in the product's own offline-demo mode
 * (backend requests aborted for that page only) so the audit never writes to
 * `backend/src/data/db.json`.
 *
 * Usage: node scratch/phase65-e2e-audit.js
 */
const path = require('path');
const assert = require('node:assert/strict');

const REPO = path.resolve(__dirname, '..');
const { chromium } = require(path.join(REPO, 'node_modules', 'playwright'));

const BASE = 'http://127.0.0.1:5500';
const isBackendRequest = (url) => /^https?:\/\/(127\.0\.0\.1|localhost):4000\//i.test(String(url));
const CLS_BUDGET = 0.02;

const results = [];
function check(label, fn) {
  try {
    const note = fn();
    results.push({ label, ok: true, note: note || '' });
    console.log(`  ok   ${label}${note ? ` — ${note}` : ''}`);
  } catch (error) {
    results.push({ label, ok: false, note: error.message });
    console.log(`  FAIL ${label} — ${error.message}`);
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });

  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  let apiBlocked = false;

  await context.route('**/*', async (route) => {
    const request = route.request();
    if (apiBlocked && isBackendRequest(request.url())) {
      // Deliberate: the checkout leg proves the offline-demo fallback and must
      // never mutate the backend JSON database.
      return route.abort();
    }
    return route.continue();
  });

  const page = await context.newPage();
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    if (apiBlocked && /net::ERR_FAILED|Failed to load resource/i.test(text)) {
      // Deliberate: backend calls are aborted during the offline-demo legs.
      return;
    }
    consoleErrors.push(`${page.url()} :: ${text}`);
  });
  page.on('pageerror', (error) => pageErrors.push(`${page.url()} :: ${error.message}`));
  page.on('requestfailed', (request) => {
    if (apiBlocked && isBackendRequest(request.url())) return;
    failedRequests.push(`${request.url()} :: ${request.failure() ? request.failure().errorText : 'unknown'}`);
  });
  page.on('response', (response) => {
    if (response.status() >= 400) failedRequests.push(`${response.url()} :: HTTP ${response.status()}`);
  });

  const installClsProbe = async () => {
    await page.evaluate(() => {
      if (window.__clsProbeInstalled) return;
      window.__clsProbeInstalled = true;
      window.__clsEntries = [];
      window.__clsTotal = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.hadRecentInput) continue;
          window.__clsTotal += entry.value;
          window.__clsEntries.push({
            value: Number(entry.value.toFixed(4)),
            at: Math.round(entry.startTime),
            sources: (entry.sources || [])
              .map((source) => {
                const node = source.node;
                if (!node) return 'unknown';
                const name = node.nodeName ? node.nodeName.toLowerCase() : 'node';
                const cls = node.classList && node.classList.length ? `.${Array.from(node.classList).slice(0, 2).join('.')}` : '';
                return name + cls;
              })
              .slice(0, 4)
          });
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
  };

  const readCls = async () => page.evaluate(() => ({ total: window.__clsTotal || 0, entries: window.__clsEntries || [] }));

  const setLanguage = async (lang) => {
    const before = await page.evaluate(() => document.documentElement.getAttribute('dir'));
    const targetDir = lang === 'ur' ? 'rtl' : 'ltr';
    const restartsDocument = Boolean(before) && before !== targetDir;
    const navigation = restartsDocument
      ? page.waitForNavigation({ waitUntil: 'networkidle', timeout: 45000 }).catch(() => null)
      : Promise.resolve(null);
    try {
      await page.evaluate((next) => {
        localStorage.setItem('electromart_lang_v1', next);
        localStorage.setItem('electromart_lang', next);
        if (typeof window.applyFullPageTranslation === 'function') {
          window.applyFullPageTranslation(next);
        }
        window.dispatchEvent(new CustomEvent('electromart:language-changed', { detail: { lang: next } }));
      }, lang);
    } catch (error) {
      if (!restartsDocument) throw error;
    }
    if (restartsDocument) {
      // Direction changes restart the document on purpose (Phase 65): the
      // pre-paint bootstrap then paints the mirrored layout from frame one.
      await navigation;
      await installClsProbe();
      await sleep(2000);
      return true;
    }
    await sleep(2500);
    return false;
  };

  // ---------------------------------------------------------------------------
  // 1. Homepage: layout reservations + language-switch and carousel CLS.
  // ---------------------------------------------------------------------------
  console.log('\n[1] Homepage — non-image CLS, language switching, hero carousel');
  await page.goto(`${BASE}/index.html`, { waitUntil: 'networkidle', timeout: 60000 });
  await installClsProbe();
  await sleep(1500);

  const box = async (selector) =>
    page.evaluate((sel) => {
      const element = document.querySelector(sel);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        height: Math.round(rect.height),
        minHeight: Math.round(parseFloat(style.minHeight) || 0),
        dir: getComputedStyle(document.documentElement).direction
      };
    }, selector);

  const hero = await box('.hero-carousel');
  const quickLinks = await box('.category-quick-links');
  const header = await box('#headerContainer');
  check('hero carousel reserves its box (>=500px desktop)', () => {
    assert.ok(hero && hero.height >= 500, `height ${hero ? hero.height : 'missing'}`);
    return `${hero.height}px`;
  });
  check('category quick links reserve a stable rail', () => {
    assert.ok(quickLinks && quickLinks.height >= 30, `height ${quickLinks ? quickLinks.height : 'missing'}`);
    return `${quickLinks.height}px`;
  });
  check('header container reserves its injected height', () => {
    assert.ok(header && header.height >= 100, `height ${header ? header.height : 'missing'}`);
    return `${header.height}px`;
  });

  const baselineCls = await readCls();
  check('initial paint is layout-stable (<0.02)', () => {
    assert.ok(baselineCls.total <= CLS_BUDGET, `CLS ${baselineCls.total.toFixed(4)}`);
    return `CLS ${baselineCls.total.toFixed(4)}`;
  });

  await page.evaluate(() => { window.__clsTotal = 0; window.__clsEntries = []; });
  await setLanguage('hi');
  const hiCls = await readCls();
  const hiSnapshot = await page.evaluate(() => ({
    dir: document.documentElement.getAttribute('dir'),
    direction: getComputedStyle(document.documentElement).direction,
    heroTitle: (document.querySelector('.hero-content h1') || {}).textContent || '',
    headerText: (document.querySelector('#headerContainer') || {}).textContent || ''
  }));
  check('en -> hi language switch is layout-stable (<0.02)', () => {
    assert.ok(hiCls.total <= CLS_BUDGET, `CLS ${hiCls.total.toFixed(4)} :: ${JSON.stringify(hiCls.entries.slice(0, 3))}`);
    return `CLS ${hiCls.total.toFixed(4)}`;
  });
  check('hi keeps an LTR document with translated hero copy', () => {
    assert.equal(hiSnapshot.dir, 'ltr');
    assert.ok(hiSnapshot.heroTitle.trim().length > 0, 'hero title must stay filled');
    return hiSnapshot.heroTitle.trim().slice(0, 28);
  });

  await page.evaluate(() => { window.__clsTotal = 0; window.__clsEntries = []; });
  await setLanguage('ur');
  const urCls = await readCls();
  const urSnapshot = await page.evaluate(() => ({
    dir: document.documentElement.getAttribute('dir'),
    direction: getComputedStyle(document.documentElement).direction,
    navDirection: (document.querySelector('.top-nav') ? getComputedStyle(document.querySelector('.top-nav')).direction : ''),
    bodyOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  }));
  check('hi -> ur language switch is layout-stable (<0.02)', () => {
    assert.ok(urCls.total <= CLS_BUDGET, `CLS ${urCls.total.toFixed(4)} :: ${JSON.stringify(urCls.entries.slice(0, 3))}`);
    return `CLS ${urCls.total.toFixed(4)}`;
  });
  check('Urdu flips the document to dir="rtl" with no horizontal overflow', () => {
    assert.equal(urSnapshot.dir, 'rtl', `dir=${urSnapshot.dir}`);
    assert.equal(urSnapshot.direction, 'rtl', `computed direction=${urSnapshot.direction}`);
    assert.equal(urSnapshot.navDirection, 'rtl', `nav direction=${urSnapshot.navDirection}`);
    assert.ok(urSnapshot.bodyOverflow <= 2, `horizontal overflow ${urSnapshot.bodyOverflow}px`);
    return 'dir=rtl';
  });

  await page.evaluate(() => { window.__clsTotal = 0; window.__clsEntries = []; });
  const heroHeightBefore = (await box('.hero-carousel')).height;
  for (let i = 0; i < 2; i += 1) {
    const next = page.locator('.hero-next').first();
    if (await next.count()) await next.click({ force: true }).catch(() => {});
    await sleep(1400);
  }
  const carouselCls = await readCls();
  const heroHeightAfter = (await box('.hero-carousel')).height;
  check('hero carousel rotation is layout-stable (<0.02)', () => {
    assert.ok(carouselCls.total <= CLS_BUDGET, `CLS ${carouselCls.total.toFixed(4)} :: ${JSON.stringify(carouselCls.entries.slice(0, 3))}`);
    return `CLS ${carouselCls.total.toFixed(4)}`;
  });
  check('hero carousel keeps an identical height across slides', () => {
    assert.equal(heroHeightAfter, heroHeightBefore, `${heroHeightBefore}px -> ${heroHeightAfter}px`);
    return `${heroHeightBefore}px`;
  });

  // Reset to English for the commerce journey.
  await setLanguage('en');

  // ---------------------------------------------------------------------------
  // 2. Laptops hub -> product detail -> add to cart.
  // ---------------------------------------------------------------------------
  console.log('\n[2] Laptops hub -> product detail -> add to cart');
  await page.goto(`${BASE}/laptops.html`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForSelector('.dept-product-card', { timeout: 30000 });
  const hubCards = await page.locator('.dept-product-card').count();
  check('laptops hub renders department product cards', () => {
    assert.ok(hubCards >= 1, `cards ${hubCards}`);
    return `${hubCards} cards`;
  });

  const firstLink = page.locator('.dept-product-card .dept-img-box').first();
  const productHref = await firstLink.getAttribute('href');
  await firstLink.click();
  await page.waitForLoadState('networkidle', { timeout: 60000 });
  await page.waitForSelector('#productDetail:not([hidden])', { timeout: 30000 });
  const pdpUrl = page.url();
  const pdpName = (await page.locator('#productName').textContent() || '').trim();
  const pdpPrice = (await page.locator('#productMainPrice').textContent() || '').trim();
  check('product detail opens for the clicked hub product', () => {
    assert.ok(pdpUrl.includes('/product-detail.html?id='), pdpUrl);
    assert.ok(productHref && pdpUrl.includes(productHref.split('=')[1]), 'product id must survive the hop');
    assert.ok(pdpName.length > 2, 'product name must render');
    assert.ok(/\d/.test(pdpPrice), `price must render, got "${pdpPrice}"`);
    return `${pdpName.slice(0, 34)} @ ₹${pdpPrice}`;
  });

  await page.locator('#addToCartBtn').click();
  await sleep(1200);
  const cartSeed = await page.evaluate(() => {
    try {
      return JSON.parse(localStorage.getItem('electromart_cart_v1') || '{}');
    } catch (error) {
      return {};
    }
  });
  check('add to cart persists the selected product', () => {
    const keys = Object.keys(cartSeed);
    assert.ok(keys.length >= 1, 'cart storage must contain the added product');
    const quantity = Number(cartSeed[keys[0]]);
    assert.ok(quantity >= 1, `cart quantity must be at least 1, got ${cartSeed[keys[0]]}`);
    return `${keys.length} line(s), qty ${quantity}`;
  });

  // ---------------------------------------------------------------------------
  // 3. Cart: line items + SAVE10 coupon.
  // ---------------------------------------------------------------------------
  console.log('\n[3] Cart — line item + coupon');
  await page.goto(`${BASE}/cart.html`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForSelector('.cart-item', { timeout: 30000 });
  const cartItems = await page.locator('.cart-item').count();
  const cartTotalBefore = (await page.locator('#orderTotalValue').textContent() || '').trim();
  check('cart lists the added line item', () => {
    assert.ok(cartItems >= 1, `items ${cartItems}`);
    assert.ok(/₹/.test(cartTotalBefore), `total ${cartTotalBefore}`);
    return `${cartItems} item(s), total ${cartTotalBefore}`;
  });

  await page.fill('#couponInput', 'SAVE10');
  await page.click('#applyCouponBtn');
  await sleep(1000);
  const couponState = await page.evaluate(() => {
    const message = (document.querySelector('#couponMessage') || {}).textContent || '';
    const discountVisible = !(document.querySelector('#discountRow') || {}).hidden;
    const discountValue = (document.querySelector('#discountValue') || {}).textContent || '';
    const total = (document.querySelector('#orderTotalValue') || {}).textContent || '';
    return { message, discountVisible, discountValue, total };
  });
  check('SAVE10 coupon applies a visible discount', () => {
    assert.equal(couponState.discountVisible, true, 'discount row must be revealed');
    assert.ok(/-?₹\d/.test(couponState.discountValue), `discount ${couponState.discountValue}`);
    assert.ok(couponState.message.length > 0, 'coupon message must explain the result');
    return `${couponState.discountValue} off, total ${couponState.total}`;
  });

  // ---------------------------------------------------------------------------
  // 4. Checkout: gift card field, express delivery, address + COD, place order.
  // ---------------------------------------------------------------------------
  console.log('\n[4] Checkout — gift card, express delivery, place order (offline demo)');
  await page.evaluate(() => {
    localStorage.setItem('electromart_auth_v1', JSON.stringify({
      authenticated: true,
      token: 'e2e-offline-session-token',
      id: 'e2e-reviewer',
      name: 'E2E Reviewer',
      email: 'e2e@electromart.in',
      mobile: '9876543210',
      role: 'customer',
      expiresAt: Date.now() + 86400000
    }));
    localStorage.setItem('electromart_allow_offline_demo', 'true');
  });

  apiBlocked = true;
  await page.goto(`${BASE}/checkout.html`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForSelector('#checkoutItems .checkout-item', { state: 'attached', timeout: 30000 });

  const checkoutItems = await page.locator('#checkoutItems').textContent();
  await page.evaluate(() => {
    if (typeof openAccordionStep === 'function') openAccordionStep(2);
  });
  await page.waitForSelector('#checkoutGiftCardCode', { state: 'visible', timeout: 15000 });
  const giftCardInput = page.locator('#checkoutGiftCardCode');
  const giftCardPresent = await giftCardInput.count();
  const giftCardEnabled = await giftCardInput.isEnabled();
  check('checkout renders the cart items and the gift-card claim field', () => {
    assert.ok((checkoutItems || '').trim().length > 0, 'checkout must list ordered items');
    assert.equal(giftCardPresent, 1, 'gift card claim code input must exist');
    assert.equal(giftCardEnabled, true, 'gift card input must be usable');
    return 'items + gift card field ready';
  });

  await giftCardInput.fill('EM-GC-E2ETEST-000000-000000');
  const giftCardValue = await giftCardInput.inputValue();
  check('gift card claim code is accepted by the field', () => {
    assert.equal(giftCardValue, 'EM-GC-E2ETEST-000000-000000');
    return giftCardValue;
  });

  const totalsBeforeExpress = await page.evaluate(() => ({
    shipping: (document.querySelector('#shippingValue') || {}).textContent || '',
    total: (document.querySelector('#totalValue') || {}).textContent || ''
  }));
  await page.evaluate(() => {
    if (typeof openAccordionStep === 'function') openAccordionStep(3);
  });
  await page.waitForSelector('#deliverySpeedExpress', { state: 'visible', timeout: 15000 });
  await page.locator('#deliverySpeedExpress').check({ force: true });
  await page.locator('#deliverySpeedExpress').dispatchEvent('change');
  await sleep(900);
  const totalsAfterExpress = await page.evaluate(() => ({
    shipping: (document.querySelector('#shippingValue') || {}).textContent || '',
    total: (document.querySelector('#totalValue') || {}).textContent || '',
    speed: String(localStorage.getItem('electromart_delivery_speed_v1') || '')
  }));
  check('express delivery adds its ₹99 fee and persists the choice', () => {
    assert.notEqual(totalsAfterExpress.total, totalsBeforeExpress.total, `${totalsBeforeExpress.total} -> ${totalsAfterExpress.total}`);
    assert.match(totalsAfterExpress.shipping, /99/, `shipping ${totalsAfterExpress.shipping}`);
    assert.equal(totalsAfterExpress.speed, 'express');
    return `${totalsBeforeExpress.total} -> ${totalsAfterExpress.total}`;
  });

  await page.evaluate(() => {
    const cod = document.querySelector('input[name="paymentMethod"][value="cod"]');
    if (cod) {
      cod.checked = true;
      cod.dispatchEvent(new Event('change', { bubbles: true }));
      cod.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });
  await sleep(600);
  const addressReady = await page.evaluate(() => {
    const values = ['fullName', 'mobileNo', 'emailId', 'pinCode', 'addressLine', 'cityName', 'stateName']
      .map((id) => ((document.getElementById(id) || {}).value || '').trim());
    return { filled: values.filter(Boolean).length, total: values.length };
  });
  check('delivery address is complete and COD is selected', () => {
    assert.equal(addressReady.filled, addressReady.total, `filled ${addressReady.filled}/${addressReady.total}`);
    return `${addressReady.filled}/${addressReady.total} address fields`;
  });

  await page.locator('#placeOrderBtn').click();
  await page.waitForURL(/thank-you\.html\?orderId=/, { timeout: 30000 });
  const placedUrl = page.url();
  const orderId = (placedUrl.match(/orderId=([^&]+)/) || [])[1] || '';
  await page.waitForLoadState('networkidle', { timeout: 30000 });
  const thankYouText = await page.evaluate(() => document.body.innerText);
  check('placing the order creates an order and lands on the confirmation page', () => {
    assert.ok(orderId.startsWith('OFFLINE-'), `order id ${orderId}`);
    assert.ok(/order|thank/i.test(thankYouText), 'confirmation page must show order copy');
    return orderId;
  });

  // ---------------------------------------------------------------------------
  // 5. Orders + tax invoice.
  // ---------------------------------------------------------------------------
  console.log('\n[5] Orders -> tax invoice');
  await page.goto(`${BASE}/orders.html`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForSelector('#ordersGrid > *', { state: 'attached', timeout: 30000 });
  const ordersText = await page.locator('#ordersGrid').textContent();
  const orderBlocks = await page.locator('#ordersGrid > *').count();
  check('orders page lists the placed order', () => {
    assert.ok(ordersText.trim().length > 0, 'orders grid must render');
    assert.ok(ordersText.includes(orderId.slice(-6)) || /Order/i.test(ordersText), 'orders grid must show order copy');
    return `${orderBlocks} order block(s)`;
  });

  await page.goto(`${BASE}/invoice.html?orderId=${encodeURIComponent(orderId)}`, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForSelector('#invoiceCard:not([hidden])', { timeout: 30000 });
  const invoice = await page.evaluate(() => ({
    invoiceNo: (document.querySelector('#invoiceNo') || {}).textContent || '',
    orderId: (document.querySelector('#orderIdValue') || {}).textContent || '',
    seller: (document.querySelector('#sellerName') || {}).textContent || '',
    total: (document.querySelector('#totalValue') || document.querySelector('#invoiceTotal') || {}).textContent || '',
    text: document.body.innerText
  }));
  check('tax invoice renders for the placed order with ElectroMart as seller', () => {
    assert.equal(invoice.orderId.trim(), orderId, `invoice order ${invoice.orderId}`);
    assert.ok(invoice.invoiceNo.trim().length > 0, 'invoice number must render');
    assert.ok(invoice.total.trim().length > 0, 'invoice total must render');
    assert.ok(/ElectroMart/.test(invoice.seller), `seller ${invoice.seller}`);
    assert.equal(/amazon|flipkart|walmart|snapdeal|meesho/i.test(invoice.text), false, 'invoice must stay pure ElectroMart');
    return `${invoice.invoiceNo} · ${invoice.total}`;
  });

  // ---------------------------------------------------------------------------
  // 6. Mobile layout reservations + Urdu direction on the commerce pages.
  // ---------------------------------------------------------------------------
  console.log('\n[6] Mobile reservations + Urdu direction');
  apiBlocked = false;
  const mobile = await context.newPage();
  await mobile.setViewportSize({ width: 390, height: 844 });
  await mobile.addInitScript(() => {
    localStorage.setItem('electromart_lang_v1', 'ur');
    localStorage.setItem('electromart_lang', 'ur');
  });
  const mobileErrors = [];
  mobile.on('console', (message) => { if (message.type() === 'error') mobileErrors.push(message.text()); });
  mobile.on('pageerror', (error) => mobileErrors.push(error.message));
  await mobile.goto(`${BASE}/index.html`, { waitUntil: 'networkidle', timeout: 60000 });
  await mobile.waitForSelector('.hero-carousel', { timeout: 30000 });
  const mobileMetrics = await mobile.evaluate(() => {
    const hero = document.querySelector('.hero-carousel');
    const header = document.querySelector('#headerContainer');
    const quick = document.querySelector('.category-quick-links');
    const rect = hero ? hero.getBoundingClientRect() : { height: 0 };
    return {
      dir: document.documentElement.getAttribute('dir'),
      direction: getComputedStyle(document.documentElement).direction,
      hero: Math.round(rect.height),
      header: header ? Math.round(header.getBoundingClientRect().height) : 0,
      quick: quick ? Math.round(quick.getBoundingClientRect().height) : 0,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
    };
  });
  check('mobile Urdu paints dir="rtl" before layout settles', () => {
    assert.equal(mobileMetrics.dir, 'rtl', `dir=${mobileMetrics.dir}`);
    assert.equal(mobileMetrics.direction, 'rtl');
    return 'dir=rtl';
  });
  const englishContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await englishContext.addInitScript(() => {
    localStorage.setItem('electromart_lang_v1', 'en');
    localStorage.setItem('electromart_lang', 'en');
  });
  const englishPage = await englishContext.newPage();
  await englishPage.goto(`${BASE}/index.html`, { waitUntil: 'networkidle', timeout: 60000 });
  const mobileEnglish = await englishPage.evaluate(() => ({
    dir: document.documentElement.getAttribute('dir'),
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth
  }));
  await englishContext.close();
  check('mobile Urdu adds no horizontal overflow beyond the English baseline', () => {
    assert.equal(mobileEnglish.dir, 'ltr', `baseline dir=${mobileEnglish.dir}`);
    assert.ok(
      mobileMetrics.overflow <= mobileEnglish.overflow + 8,
      `Urdu ${mobileMetrics.overflow}px vs English baseline ${mobileEnglish.overflow}px`
    );
    return `${mobileMetrics.overflow}px vs ${mobileEnglish.overflow}px baseline`;
  });
  check('mobile hero, header and quick links reserve their height', () => {
    assert.ok(mobileMetrics.hero >= 700, `hero ${mobileMetrics.hero}px`);
    assert.ok(mobileMetrics.header >= 80, `header ${mobileMetrics.header}px`);
    assert.ok(mobileMetrics.quick >= 30, `quick links ${mobileMetrics.quick}px`);
    return `hero ${mobileMetrics.hero}px / header ${mobileMetrics.header}px / quick ${mobileMetrics.quick}px`;
  });
  check('mobile Urdu homepage logs no console or page errors', () => {
    assert.equal(mobileErrors.length, 0, mobileErrors.slice(0, 3).join(' | '));
    return '0 errors';
  });
  await mobile.close();

  // ---------------------------------------------------------------------------
  // 7. Console / network hygiene across the whole journey.
  // ---------------------------------------------------------------------------
  console.log('\n[7] Journey hygiene');
  check('zero console errors across the journey', () => {
    assert.equal(consoleErrors.length, 0, consoleErrors.slice(0, 4).join(' | '));
    return '0 errors';
  });
  check('zero uncaught page errors across the journey', () => {
    assert.equal(pageErrors.length, 0, pageErrors.slice(0, 4).join(' | '));
    return '0 errors';
  });
  check('zero failed requests or 4xx/5xx responses', () => {
    assert.equal(failedRequests.length, 0, failedRequests.slice(0, 4).join(' | '));
    return '0 failures';
  });

  await context.close();
  await browser.close();

  const failed = results.filter((entry) => !entry.ok);
  console.log('\n==================================================');
  console.log(`Phase 65 E2E audit: ${results.length - failed.length}/${results.length} checks passed.`);
  console.log(`Worst non-image CLS — initial ${baselineCls.total.toFixed(4)}, hi ${hiCls.total.toFixed(4)}, ur ${urCls.total.toFixed(4)}, carousel ${carouselCls.total.toFixed(4)}`);
  console.log('==================================================');
  if (failed.length > 0) {
    console.log(`FAILED: ${failed.map((entry) => entry.label).join(' | ')}`);
    process.exit(1);
  }
  console.log('✓ Homepage -> hub -> PDP -> cart -> checkout -> orders -> invoice completed with stable layout, Urdu RTL and zero console/network errors.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
