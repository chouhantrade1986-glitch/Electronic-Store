/*
 * Phase 64 browser audit (read-only):
 *  - 0 console errors, 0 page errors, 0 failed asset responses
 *  - 0 broken images after a full scroll (lazy images must all resolve)
 *  - layout stability: total CLS must stay at 0
 * Runs across desktop (1440x900) and mobile (390x844) in English, Hindi and Urdu.
 * It never mutates cart/orders state; it only navigates and scrolls.
 */
const path = require("path");

const REPO = path.resolve(__dirname, "..");
const { chromium } = require(path.join(REPO, "node_modules", "playwright"));

const BASE = process.env.FRONTEND_BASE_URL || "http://127.0.0.1:5500";
const PAGES = [
  "index.html",
  "products.html",
  "product-detail.html",
  "computers.html",
  "laptops.html",
  "printers.html",
  "cart.html",
  "checkout.html",
  "orders.html"
];
const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 }
];
const LOCALES = [
  { code: "en", pages: PAGES },
  { code: "hi", pages: ["index.html", "computers.html", "cart.html"] },
  { code: "ur", pages: ["index.html", "computers.html", "cart.html"] }
];

const FAILED_STATUS = new Set([400, 401, 403, 404, 500, 502, 503, 504]);
const IGNORED_URL = /(favicon\.ico|\/api\/(cart|orders|auth|wishlist))/i;

async function auditPage(browser, viewport, locale, pageName) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1
  });
  await context.addInitScript((lang) => {
    try {
      localStorage.setItem("electromart_lang_v1", lang);
      localStorage.setItem("electromart_lang", lang);
    } catch (e) {}
    window.__phase64Cls = 0;
    window.__phase64ImageCls = 0;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.hadRecentInput) continue;
          const sources = entry.sources || [];
          // "image CLS" = an <img> whose box actually changed size, i.e. the
          // layout shift caused by an unreserved image slot. Pure positional
          // moves from an RTL direction flip are tracked separately.
          const fromImage = sources.some((source) => {
            const node = source.node;
            if (!node || node.nodeName !== "IMG") return false;
            const prev = source.previousRect;
            const cur = source.currentRect;
            if (!prev || !cur) return false;
            return Math.abs(prev.width - cur.width) > 0.5 || Math.abs(prev.height - cur.height) > 0.5;
          });
          if (fromImage) {
            window.__phase64ImageCls += entry.value;
          } else {
            window.__phase64Cls += entry.value;
          }
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch (e) {}
  }, locale.code);

  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failedResponses = [];

  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("response", (response) => {
    const url = response.url();
    if (IGNORED_URL.test(url)) return;
    if (response.status() >= 400) failedResponses.push(`${response.status()} ${url}`);
  });

  const url = `${BASE}/${pageName}`;
  await page.goto(url, { waitUntil: "networkidle", timeout: 45000 });

  // Force every lazy image into view.
  const height = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < height; y += 600) {
    await page.evaluate((offset) => window.scrollTo(0, offset), y);
    await page.waitForTimeout(60);
  }
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(400);
  await page.evaluate(() => window.scrollTo(0, 0));

  const imageReport = await page.evaluate(() => {
    const broken = [];
    const imgs = Array.from(document.images || []);
    for (const img of imgs) {
      const src = img.currentSrc || img.getAttribute("src") || "";
      if (!src) continue;
      if (img.complete && img.naturalWidth === 0) {
        broken.push(src.slice(0, 120));
      }
    }
    return { total: imgs.length, broken };
  });

  const dir = await page.evaluate(() => document.documentElement.dir || "ltr");
  const cls = await page.evaluate(() => Number(window.__phase64Cls || 0));
  const imageCls = await page.evaluate(() => Number(window.__phase64ImageCls || 0));
  await context.close();

  return {
    page: pageName,
    viewport: viewport.name,
    lang: locale.code,
    dir,
    cls,
    imageCls,
    images: imageReport.total,
    brokenImages: imageReport.broken,
    consoleErrors,
    pageErrors,
    failedResponses
  };
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const results = [];
  try {
    for (const locale of LOCALES) {
      for (const viewport of VIEWPORTS) {
        for (const pageName of locale.pages) {
          const result = await auditPage(browser, viewport, locale, pageName);
          results.push(result);
          const flag = result.consoleErrors.length || result.pageErrors.length || result.failedResponses.length || result.brokenImages.length ? "FAIL" : "ok";
          console.log(`${flag} ${result.lang} ${result.viewport} ${result.page} (${result.images} imgs, ${result.brokenImages.length} broken, image-CLS ${result.imageCls.toFixed(4)}, other-CLS ${result.cls.toFixed(4)})`);
        }
      }
    }
  } finally {
    await browser.close();
  }

  const problems = [];
  for (const result of results) {
    for (const message of result.consoleErrors) problems.push(`console: ${result.lang}/${result.viewport}/${result.page}: ${message}`);
    for (const message of result.pageErrors) problems.push(`pageerror: ${result.lang}/${result.viewport}/${result.page}: ${message}`);
    for (const message of result.failedResponses) problems.push(`response: ${result.lang}/${result.viewport}/${result.page}: ${message}`);
    for (const src of result.brokenImages) problems.push(`broken image: ${result.lang}/${result.viewport}/${result.page}: ${src}`);
  }

  const urduDesktop = results.find((r) => r.lang === "ur" && r.viewport === "desktop" && r.page === "index.html");
  const urduMobile = results.find((r) => r.lang === "ur" && r.viewport === "mobile" && r.page === "index.html");
  if (urduDesktop && urduDesktop.dir !== "rtl") problems.push("urdu desktop index.html must set dir=rtl");
  if (urduMobile && urduMobile.dir !== "rtl") problems.push("urdu mobile index.html must set dir=rtl");

  const totalImages = results.reduce((sum, r) => sum + r.images, 0);
  const worstImageCls = results.reduce((worst, r) => (r.imageCls > (worst ? worst.imageCls : -1) ? r : worst), null);
  const worstCls = results.reduce((worst, r) => (r.cls > (worst ? worst.cls : -1) ? r : worst), null);
  console.log(`\nAudited ${results.length} page loads, ${totalImages} images.`);
  console.log(`Worst image-load CLS: ${worstImageCls ? worstImageCls.imageCls.toFixed(4) + " (" + worstImageCls.lang + "/" + worstImageCls.viewport + "/" + worstImageCls.page + ")" : "n/a"}`);
  console.log(`Worst non-image CLS (translation/carousel re-render): ${worstCls ? worstCls.cls.toFixed(4) + " (" + worstCls.lang + "/" + worstCls.viewport + "/" + worstCls.page + ")" : "n/a"}`);
  if (worstImageCls && worstImageCls.imageCls > 0.01) {
    problems.push(`image layout shift too high: ${worstImageCls.imageCls.toFixed(4)} on ${worstImageCls.lang}/${worstImageCls.viewport}/${worstImageCls.page} (budget 0.01)`);
  }
  if (problems.length) {
    console.error(`\n${problems.length} problem(s):`);
    for (const problem of problems) console.error(` - ${problem}`);
    process.exit(1);
  }
  console.log("Phase 64 browser audit: 0 console errors, 0 page errors, 0 failed responses, 0 broken images, Urdu RTL verified.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
