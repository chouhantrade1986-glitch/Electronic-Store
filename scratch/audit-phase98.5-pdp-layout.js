/*
 * Phase 98.5 — Multi-product unified PDP layout audit.
 * Read-only: serves static files with qa-static-server.js and fulfills /api
 * from backend/src/data/db.json in memory. Never starts the backend and
 * never writes to protected data files.
 */
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { chromium } = require("playwright");

const ROOT = path.join(__dirname, "..");
const PORT = Number(process.env.PHASE985_AUDIT_PORT || 5597);
const BASE_URL = `http://127.0.0.1:${PORT}`;
const DB_PATH = path.join(ROOT, "backend", "src", "data", "db.json");

const PRODUCT_IDS = [
  "1",
  "2",
  "3",
  "10",
  "7",
  "product_94e9ae8d-8cd3-8896-ecd7-505e3c9411a3",
  "product_76f9b9bd-1058-3895-8518-e65d720c15ed",
  "product_bef496fc-84ac-3be6-69af-23d30e2c9a5f",
  "product_80d6aecb-3b45-0b88-213a-488d5ddda382",
  "product_e897dca4-bfca-6be0-1333-8dde0078f711",
  "product_6e6fc5d8-8f02-0312-e007-60ee101494a0",
  "product_8d4b557d-5a5d-db36-7d65-52f16e20b4b7",
  "product_26f0c785-4139-cb9b-b3b4-8a5788f08824",
  "product_65219785-ab7a-33f7-a402-1bdbd6084e19",
  "product_6a7f74d8-3457-08b8-05a5-74ab0583e202",
  "product_c5367fc4-ca38-9435-27dc-8d383b5faa59",
  "product_fbe32c0d-728f-0471-e75c-8e2a881c5580",
  "0c07520c-4b32-40b7-b4e2-7cd9976ee2d2"
];

const CONFIGS = [
  { name: "desktop-en", width: 1440, height: 1000, lang: "en", layout: "three-col-ltr" },
  { name: "tablet-en", width: 768, height: 1024, lang: "en", layout: "single-col" },
  { name: "mobile-en", width: 375, height: 812, lang: "en", layout: "single-col" },
  { name: "desktop-ur", width: 1440, height: 1000, lang: "ur", layout: "three-col-rtl" }
];

const IMAGE_FIXTURE = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'><rect width='1' height='1' fill='#f3f3f3'/></svg>";
const REVIEW_FIXTURE = {
  summary: {
    average: 4.5,
    count: 2,
    histogram: [
      { stars: 5, count: 1, percentage: 50 },
      { stars: 4, count: 1, percentage: 50 },
      { stars: 3, count: 0, percentage: 0 },
      { stars: 2, count: 0, percentage: 0 },
      { stars: 1, count: 0, percentage: 0 }
    ]
  },
  reviews: [
    { id: "audit-review-1", reviewerName: "ElectroMart Customer", rating: 5, title: "Reliable performance", comment: "Works consistently for everyday use.", verifiedPurchase: true, helpfulCount: 4, createdAt: "2026-10-15T10:00:00.000Z" },
    { id: "audit-review-2", reviewerName: "ElectroMart Customer", rating: 4, title: "Good value", comment: "Setup was straightforward and the build feels solid.", verifiedPurchase: true, helpfulCount: 2, createdAt: "2026-10-10T10:00:00.000Z" }
  ]
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(`${BASE_URL}/product-detail.html`);
      if (response.ok) return;
    } catch (_) {}
    await sleep(100);
  }
  throw new Error("qa-static-server failed to start for the PDP audit.");
}

function createApiHandler(products, productMap) {
  return (route) => {
    const request = route.request();
    const resourceType = request.resourceType();
    const url = request.url();

    if (resourceType === "image") {
      return route.fulfill({ status: 200, contentType: "image/svg+xml", body: IMAGE_FIXTURE });
    }
    if (/fonts\.googleapis\.com/i.test(url)) {
      return route.fulfill({ status: 200, contentType: "text/css", body: "" });
    }
    if (/fonts\.gstatic\.com/i.test(url)) {
      return route.fulfill({ status: 200, contentType: "font/woff2", body: Buffer.alloc(0) });
    }

    let parsed;
    try {
      parsed = new URL(url);
    } catch (_) {
      return route.continue();
    }
    const pathname = parsed.pathname;
    const isApi = parsed.port === "4000" || pathname.startsWith("/api/");
    if (!isApi) {
      return route.continue();
    }

    const headers = {
      "content-type": "application/json",
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "*"
    };
    const json = (body) => route.fulfill({ status: 200, headers, body: JSON.stringify(body) });

    if (/\/products\/[^/]+\/reviews(?:\?|$)/.test(pathname)) {
      return json(REVIEW_FIXTURE);
    }
    if (/\/reviews(?:\?|$)/.test(pathname)) {
      return json(REVIEW_FIXTURE);
    }
    if (/\/questions(?:\/|\?|$)/.test(pathname)) {
      return json({ questions: [] });
    }
    if (/\/products\/[^/]+\/back-in-stock-request(?:\?|$)/.test(pathname)) {
      return json({ ok: true });
    }
    if (/\/exchange\/quote(?:\?|$)/.test(pathname)) {
      return json({ ok: true, quote: null });
    }
    const productMatch = pathname.match(/\/products\/([^/]+)$/);
    if (productMatch) {
      const id = decodeURIComponent(productMatch[1]);
      const product = productMap.get(String(id));
      if (product) return json(product);
      return route.fulfill({ status: 404, headers, body: JSON.stringify({ message: "Not found" }) });
    }
    if (/\/products(?:\?|$)/.test(pathname)) {
      return json({ count: products.length, products });
    }
    return json({ ok: true, items: [], products: [], questions: [], reviews: [] });
  };
}

const AUDIT_EVALUATOR = () => {
  const issues = [];
  const detail = document.querySelector("#productDetail");
  if (!detail) return { issues: ["Missing #productDetail"] };
  const info = detail.querySelector(".product-info");
  const media = detail.querySelector(".product-media");
  const buyColumn = detail.querySelector(".pdp-buy-column");
  const buyBox = document.querySelector("#amazonBuyBox");
  const vw = document.documentElement.clientWidth;

  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
  };
  const isRendered = (el) => {
    if (!el) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const isInsideScroller = (el) => {
    let node = el.parentElement;
    while (node && node !== document.body) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowX) || /(auto|scroll)/.test(style.overflowY)) return true;
      node = node.parentElement;
    }
    return false;
  };

  if (detail.hidden) issues.push("#productDetail is still hidden");
  if (!isRendered(media)) issues.push(".product-media is not rendered");
  if (!isRendered(info)) issues.push(".product-info is not rendered");
  if (!isRendered(buyColumn)) issues.push(".pdp-buy-column is not rendered");
  if (!isRendered(buyBox)) issues.push("#amazonBuyBox is not rendered");

  // Canonical three-child shell ordering.
  const directChildren = Array.from(detail.children).filter((el) => el.tagName !== "SCRIPT" && el.tagName !== "STYLE");
  if (directChildren.length !== 3) issues.push(`.product-detail must have 3 direct children, found ${directChildren.length}`);
  if (directChildren[0] !== media) issues.push("First PDP column must be .product-media");
  if (directChildren[1] !== info) issues.push("Second PDP column must be .product-info");
  if (directChildren[2] !== buyColumn) issues.push("Third PDP column must be .pdp-buy-column");

  // Required placements.
  for (const selector of ["#productBreadcrumb", "#amazonPriceBlock", "#pdpTrustStrip", "#pdpVariants", "#offersBlock", "#detailInfoTable"]) {
    const el = document.querySelector(selector);
    if (!el) issues.push(`Missing ${selector}`);
    else if (!info || !info.contains(el)) issues.push(`${selector} must live inside .product-info`);
  }
  for (const selector of ["#amazonBuyBox", "#frequentlyBoughtContainer"]) {
    const el = document.querySelector(selector);
    if (!el) issues.push(`Missing ${selector}`);
    else if (!buyColumn || !buyColumn.contains(el)) issues.push(`${selector} must live inside .pdp-buy-column`);
  }
  const trustItems = document.querySelectorAll("#pdpTrustStrip .pdp-trust-item");
  if (trustItems.length !== 4) issues.push(`Trust strip must render 4 items, found ${trustItems.length}`);
  const variants = document.querySelector("#pdpVariants");
  if (variants) {
    if (!variants.hidden && !document.querySelectorAll("#pdpVariantList .pdp-variant-chip").length) {
      issues.push("Visible #pdpVariants has no option chips");
    }
    if (variants.hidden && document.querySelectorAll("#pdpVariantList .pdp-variant-chip").length) {
      issues.push("Hidden #pdpVariants still contains option chips");
    }
  }

  // Unique DOM ids.
  const seen = new Map();
  const duplicates = [];
  document.querySelectorAll("[id]").forEach((el) => {
    seen.set(el.id, (seen.get(el.id) || 0) + 1);
  });
  seen.forEach((count, id) => {
    if (count > 1) duplicates.push(id);
  });
  if (duplicates.length) issues.push(`Duplicate DOM ids: ${duplicates.slice(0, 6).join(", ")}`);

  // No leaked placeholder values in rendered PDP text.
  const visibleText = detail.innerText || "";
  if (/\bundefined\b/.test(visibleText)) issues.push("Visible PDP text contains undefined");
  if (/\bNaN\b/.test(visibleText)) issues.push("Visible PDP text contains NaN");
  if (/\[object Object\]/.test(visibleText)) issues.push("Visible PDP text contains [object Object]");

  // Horizontal overflow inside the PDP layout surface (header/footer are shared chrome).
  const mainSurface = document.querySelector("main.detail-main");
  if (mainSurface && mainSurface.scrollWidth > mainSurface.clientWidth + 1) {
    issues.push(`PDP main overflow: scrollWidth ${mainSurface.scrollWidth} > ${mainSurface.clientWidth}`);
  }
  if (detail.scrollWidth > detail.clientWidth + 1) {
    issues.push(`PDP shell overflow: scrollWidth ${detail.scrollWidth} > ${detail.clientWidth}`);
  }
  const offenders = [];
  document.querySelectorAll("[data-i18n], h1, h2, h3, button, a, label").forEach((el) => {
    if (offenders.length >= 6) return;
    if (el.closest(".site-header")) return;
    if (isInsideScroller(el)) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return;
    if (r.left < -1 || r.right > vw + 1) {
      offenders.push(`${el.tagName}${el.id ? `#${el.id}` : ""}:${(el.textContent || "").trim().slice(0, 24)}[${Math.round(r.left)},${Math.round(r.right)}]`);
    }
  });
  if (offenders.length) issues.push(`Elements outside viewport: ${offenders.join(" | ")}`);

  const rMedia = rectOf(media);
  const rInfo = rectOf(info);
  const rBuy = rectOf(buyColumn);
  const rBox = rectOf(buyBox);
  const boxPosition = buyBox ? getComputedStyle(buyBox).position : "";
  const detailDirection = getComputedStyle(detail).direction;
  const htmlDir = document.documentElement.getAttribute("dir") || "ltr";

  if (!rMedia || !rInfo || !rBuy || !rBox) {
    issues.push("Missing geometry for PDP columns");
  } else {
    if (rMedia.left < -1 || rMedia.right > vw + 1) issues.push("Media column exceeds viewport");
    if (rInfo.left < -1 || rInfo.right > vw + 1) issues.push("Info column exceeds viewport");
    if (rBuy.left < -1 || rBuy.right > vw + 1) issues.push("Buy column exceeds viewport");
  }

  // Key controls must be visible and horizontally inside the viewport.
  for (const selector of ["#addToCartBtn", "#qtySelect", "#pdpDeliveryPincode", "#pdpCheckDelivery", "#buyBoxPrice", "#saveWishlistBtn"]) {
    const el = document.querySelector(selector);
    if (!el) {
      issues.push(`Missing control ${selector}`);
      continue;
    }
    const r = rectOf(el);
    if (!r || r.width <= 0 || r.height <= 0) issues.push(`Control ${selector} is not rendered`);
    else if (r.left < -1 || r.right > vw + 1) issues.push(`Control ${selector} escapes viewport [${Math.round(r.left)},${Math.round(r.right)}]`);
  }

  return {
    issues,
    vw,
    htmlDir,
    detailDirection,
    boxPosition,
    rects: { media: rMedia, info: rInfo, buyColumn: rBuy, buyBox: rBox },
    variantCount: variants && !variants.hidden ? document.querySelectorAll("#pdpVariantList .pdp-variant-chip").length : 0,
    priceText: (document.querySelector("#productMainPrice") || {}).textContent || "",
    nameText: (document.querySelector("#productName") || {}).textContent || ""
  };
};

function checkLayout(result, config) {
  const issues = [...result.issues];
  const { media, info, buyColumn, buyBox } = result.rects || {};
  if (!media || !info || !buyColumn || !buyBox) return issues;

  if (config.layout === "three-col-ltr") {
    if (media.right > info.left + 2) issues.push(`Media overlaps info (${media.right} > ${info.left})`);
    if (info.right > buyColumn.left + 2) issues.push(`Info overlaps buy column (${info.right} > ${buyColumn.left})`);
    if (Math.abs(media.top - info.top) > 8) issues.push("Media and info columns are not top-aligned");
    if (Math.abs(info.top - buyBox.top) > 8) issues.push("Info and buy box are not top-aligned");
    if (buyColumn.width < 270 || buyColumn.width > 305) issues.push(`Buy column width ${buyColumn.width} is not ~290px`);
    if (buyBox.width < 270 || buyBox.width > 305) issues.push(`Buy box width ${buyBox.width} is not ~290px`);
    if (result.boxPosition !== "sticky") issues.push(`Buy box position at 1440px must be sticky, got ${result.boxPosition}`);
    if (result.detailDirection !== "ltr") issues.push(`Expected LTR direction, got ${result.detailDirection}`);
  } else if (config.layout === "three-col-rtl") {
    if (result.htmlDir !== "rtl") issues.push(`Urdu page must set html[dir="rtl"], got ${result.htmlDir}`);
    if (result.detailDirection !== "rtl") issues.push(`Urdu PDP must mirror to RTL, got ${result.detailDirection}`);
    if (media.left < info.right - 2) issues.push(`RTL media overlaps info (${media.left} < ${info.right})`);
    if (info.left < buyColumn.right - 2) issues.push(`RTL info overlaps buy column (${info.left} < ${buyColumn.right})`);
    if (Math.abs(media.top - info.top) > 8) issues.push("RTL media and info columns are not top-aligned");
    if (buyColumn.width < 270 || buyColumn.width > 305) issues.push(`RTL buy column width ${buyColumn.width} is not ~290px`);
    if (result.boxPosition !== "sticky") issues.push(`RTL buy box position at 1440px must be sticky, got ${result.boxPosition}`);
  } else {
    if (media.bottom > info.top + 2) issues.push(`Single-column media overlaps info (${media.bottom} > ${info.top})`);
    if (info.bottom > buyColumn.top + 2) issues.push(`Single-column info overlaps buy column (${info.bottom} > ${buyColumn.top})`);
    if (buyColumn.width < 260) issues.push(`Collapsed buy column width ${buyColumn.width} is too narrow`);
    if (result.boxPosition === "sticky") issues.push("Buy box must not stay sticky once collapsed to one column");
  }
  return issues;
}

async function main() {
  const db = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
  const products = Array.isArray(db.products) ? db.products : [];
  const productMap = new Map(products.map((p) => [String(p.id), p]));
  const missing = PRODUCT_IDS.filter((id) => !productMap.has(String(id)));
  if (missing.length) throw new Error(`Audit fixture ids missing from db.json: ${missing.join(", ")}`);
  if (PRODUCT_IDS.length < 15) throw new Error("Audit must cover at least 15 products.");

  const server = spawn(process.execPath, ["qa-static-server.js", String(PORT)], {
    cwd: ROOT,
    stdio: ["ignore", "pipe", "pipe"]
  });
  let browser;
  const failures = [];
  let checks = 0;

  try {
    await waitForServer();
    browser = await chromium.launch({ channel: "chrome", headless: true });
    const apiHandler = createApiHandler(products, productMap);

    for (const config of CONFIGS) {
      const context = await browser.newContext({ viewport: { width: config.width, height: config.height } });
      await context.addInitScript((lang) => {
        localStorage.setItem("electromart_lang_v1", lang);
        localStorage.setItem("electromart_lang", lang);
      }, config.lang);
      // Route must be installed before the first page is created.
      await context.route("**/*", apiHandler);
      const page = await context.newPage();
      const pageErrors = [];
      page.on("pageerror", (error) => pageErrors.push(`pageerror: ${error.message}`));
      page.on("console", (message) => {
        if (message.type() === "error") pageErrors.push(`console: ${message.text()}`);
      });
      page.on("response", (response) => {
        if (response.status() >= 400) pageErrors.push(`HTTP ${response.status()} ${response.url()}`);
      });

      for (const id of PRODUCT_IDS) {
        const product = productMap.get(String(id));
        pageErrors.length = 0;
        const label = `${config.name} | ${id} | ${product.category} | ${product.name}`;
        try {
          await page.goto(`${BASE_URL}/product-detail.html?id=${encodeURIComponent(id)}`, { waitUntil: "domcontentloaded" });
          await page.waitForFunction(() => {
            const detail = document.querySelector("#productDetail");
            const price = document.querySelector("#productMainPrice");
            return detail && !detail.hidden && price && String(price.textContent || "").trim().length > 0;
          }, { timeout: 20000 });
          await page.waitForTimeout(150);
          const evaluated = await page.evaluate(AUDIT_EVALUATOR);
          const issues = checkLayout(evaluated, config);
          issues.push(...pageErrors);
          checks += 1;
          if (issues.length) {
            failures.push({ label, issues });
            console.log(`FAIL ${label}`);
            issues.slice(0, 10).forEach((issue) => console.log(`   - ${issue}`));
          } else {
            const r = evaluated.rects;
            console.log(`PASS ${label} => cols ${Math.round(r.media.width)}/${Math.round(r.info.width)}/${Math.round(r.buyColumn.width)} box:${evaluated.boxPosition} dir:${evaluated.detailDirection}`);
          }
        } catch (error) {
          checks += 1;
          failures.push({ label, issues: [`Audit crashed: ${error.message}`, ...pageErrors] });
          console.log(`FAIL ${label}`);
          console.log(`   - Audit crashed: ${error.message}`);
          pageErrors.slice(0, 5).forEach((issue) => console.log(`   - ${issue}`));
        }
      }
      await context.close();
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill();
  }

  const summary = {
    suite: "phase98.5-pdp-layout-audit",
    products: PRODUCT_IDS.length,
    configs: CONFIGS.map((c) => `${c.width}x${c.height}:${c.lang}`),
    checks,
    failures: failures.length
  };
  console.log(`\nSUMMARY: ${checks - failures.length}/${checks} PDP layout checks passed across ${PRODUCT_IDS.length} products and ${CONFIGS.length} viewports/locales.`);
  if (failures.length) {
    console.log("Failure labels:", failures.map((f) => f.label).join("; "));
    process.exitCode = 1;
  }
  console.log(JSON.stringify(summary));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
