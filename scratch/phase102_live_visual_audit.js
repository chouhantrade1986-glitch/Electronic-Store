const { chromium } = require("playwright");

const BASE = "https://electromart-k4oy.onrender.com";
const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 1000 },
  { name: "mobile", width: 390, height: 844 },
  { name: "mobile-ur", width: 390, height: 844, lang: "ur" }
];

const PAGES = [
  { path: "/", label: "Homepage" },
  { path: "/products.html", label: "All Products" },
  { path: "/product-detail.html?id=1", label: "PDP AstraBook" },
  { path: "/product-detail.html?id=product_1773480601002", label: "PDP OrbitX Monitor" },
  { path: "/product-detail.html?id=product_1772722039220", label: "PDP Lenovo (no image)" },
];

async function gatherIssues(page, ctxLabel) {
  const issues = [];

  // Console errors
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      issues.push({ type: "console-error", text: msg.text(), location: ctxLabel });
    }
  });
  page.on("pageerror", (err) => {
    issues.push({ type: "page-error", text: err.message, location: ctxLabel });
  });
  page.on("requestfailed", (req) => {
    issues.push({ type: "request-failed", url: req.url(), failure: req.failure ? req.failure.errorText : "unknown", location: ctxLabel });
  });
  page.on("response", (res) => {
    if (res.status() >= 400 && res.request().resourceType() !== "favicon") {
      issues.push({ type: "http-error", url: res.url(), status: res.status(), location: ctxLabel });
    }
  });

  return issues;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const allResults = [];

  for (const vp of VIEWPORTS) {
    const ctxOpts = {
      viewport: { width: vp.width, height: vp.height },
      locale: vp.lang === "ur" ? "ur-PK" : "en-IN"
    };
    if (vp.lang === "ur") {
      ctxOpts.extraHTTPHeaders = { "accept-language": "ur-PK,ur;q=0.9" };
    }
    const context = await browser.newContext(ctxOpts);
    // Set Urdu language via localStorage before navigation; the page's own
    // i18n-direction-bootstrap.js will apply dir="rtl" from localStorage.
    if (vp.lang === "ur") {
      await context.addInitScript(() => {
        localStorage.setItem("electromart_lang_v1", "ur");
        localStorage.setItem("electromart_lang", "ur");
      });
    }

    const page = await context.newPage();
    const pageIssues = [];

    // Collect runtime issues
    page.on("console", (msg) => {
      if (msg.type() === "error") pageIssues.push({ type: "console-error", text: msg.text(), viewport: vp.name });
    });
    page.on("pageerror", (err) => pageIssues.push({ type: "page-error", text: err.message, viewport: vp.name }));
    page.on("requestfailed", (req) => pageIssues.push({ type: "request-failed", url: req.url(), failure: req.failure ? req.failure.errorText : "unknown", viewport: vp.name }));

    for (const pg of PAGES) {
      const url = BASE + pg.path;
      const pageIssuesForPage = [];
      page.on("console", (msg) => {
        if (msg.type() === "error") pageIssuesForPage.push({ type: "console-error", text: msg.text(), page: pg.label });
      });
      page.on("pageerror", (err) => pageIssuesForPage.push({ type: "page-error", text: err.message, page: pg.label }));
      const onResponse = (res) => {
        if (res.status() >= 400 && res.request().resourceType() !== "favicon") {
          pageIssuesForPage.push({ type: "http-error", url: res.url(), status: res.status(), page: pg.label });
        }
      };
      page.on("response", onResponse);

      let title = "";
      let overflow = false;
      let sw = 0, vw = 0;
      let images = [];

      try {
        const res = await page.goto(url, { waitUntil: "domcontentloaded", timeout: 60000 });
        title = await page.title();
        if (res && res.status() >= 400) {
          pageIssuesForPage.push({ type: "http-error", url, status: res.status(), page: pg.label });
        }

        // Wait a bit for images to load, then scroll to trigger lazy images.
        await page.waitForTimeout(2000);
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await page.waitForTimeout(1200);
        await page.evaluate(() => window.scrollTo(0, 0));

        // Horizontal overflow
        const dims = await page.evaluate(() => ({
          sw: document.documentElement.scrollWidth,
          vw: document.documentElement.clientWidth,
          lang: document.documentElement.getAttribute("lang"),
          dir: document.documentElement.getAttribute("dir")
        }));
        sw = dims.sw; vw = dims.vw;
        if (dims.sw > dims.vw + 2) {
          overflow = true;
          pageIssuesForPage.push({ type: "horizontal-overflow", detail: `${dims.sw}>${dims.vw}`, page: pg.label, lang: dims.lang, dir: dims.dir });
        }

        // Check main image stage size on PDP
        if (pg.label.startsWith("PDP")) {
          const stageInfo = await page.evaluate(() => {
            const stage = document.getElementById("productImageStage");
            const img = document.getElementById("productImage");
            const zoomPane = document.getElementById("imageZoomPane");
            const zoomLens = document.getElementById("imageZoomLens");
            const fullscreen = document.getElementById("fullscreenViewer");
            return {
              stageWidth: stage ? stage.clientWidth : 0,
              stageHeight: stage ? stage.clientHeight : 0,
              imgSrc: img ? img.currentSrc || img.src : "",
              imgNaturalW: img ? img.naturalWidth : 0,
              imgNaturalH: img ? img.naturalHeight : 0,
              zoomPaneExists: !!zoomPane,
              zoomLensExists: !!zoomLens,
              fullscreenExists: !!fullscreen
            };
          });
          images.push(stageInfo);
          const isDesktop = vp.width >= 768;
          const minStage = isDesktop ? 460 : 340;
          const maxStage = isDesktop ? 560 : 400;
          if (stageInfo.stageWidth < minStage || stageInfo.stageWidth > maxStage) {
            pageIssuesForPage.push({ type: "image-stage-size", detail: `stage width ${stageInfo.stageWidth}px (expected ${minStage}-${maxStage}px for ${isDesktop ? "desktop" : "mobile"})`, page: pg.label });
          }
          if (stageInfo.imgNaturalW === 0 && stageInfo.imgSrc && !stageInfo.imgSrc.includes("placeholder")) {
            pageIssuesForPage.push({ type: "image-not-loaded", detail: stageInfo.imgSrc, page: pg.label });
          }
        }

        // Check images on homepage/category pages
        const imgAudit = await page.evaluate(() => {
          const imgs = Array.from(document.querySelectorAll("img"));
          return imgs.map((img) => ({
            src: img.currentSrc || img.src,
            naturalW: img.naturalWidth,
            naturalH: img.naturalHeight,
            w: img.clientWidth,
            h: img.clientHeight,
            isPlaceholder: img.src.includes("placeholder") || img.src.includes("product-placeholder"),
            loading: img.getAttribute("loading") || "",
            alt: img.alt || ""
          }));
        });
        const broken = imgAudit.filter((i) => i.naturalW === 0 && i.loading !== "lazy" && !i.isPlaceholder && i.src && !i.src.includes("data:") && i.w > 0);
        if (broken.length) {
          pageIssuesForPage.push({ type: "broken-images", count: broken.length, samples: broken.slice(0, 5).map((b) => b.src), page: pg.label });
        }
        images = images.concat(imgAudit.filter((i) => !i.isPlaceholder).slice(0, 6).map((i) => ({ ...i, page: pg.label })));

        // Check for raw i18n keys
        const rawKeys = await page.evaluate(() => {
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          const keys = [];
          const keyRe = /^[a-z0-9_]+(?:_[a-z0-9_]+)+$/;
          let node;
          while ((node = walker.nextNode())) {
            const text = node.textContent.trim();
            if (text.length > 2 && keyRe.test(text) && !text.includes("electromart")) {
              keys.push(text);
            }
          }
          return keys;
        });
        if (rawKeys.length) {
          pageIssuesForPage.push({ type: "raw-i18n-keys", keys: rawKeys.slice(0, 10), page: pg.label });
        }

        // Check for third-party marketplace names
        const brandScan = await page.evaluate(() => {
          const text = document.body.innerText || "";
          const lower = text.toLowerCase();
          const brands = ["amazon", "flipkart", "ebay", "myntra", "ajio", "snapdeal"];
          const found = [];
          for (const b of brands) {
            if (lower.includes(b)) found.push(b);
          }
          return found;
        });
        if (brandScan.length) {
          pageIssuesForPage.push({ type: "third-party-brand", brands: brandScan, page: pg.label });
        }

      } catch (err) {
        pageIssuesForPage.push({ type: "navigation-error", page: pg.label, message: err.message });
      }
      page.off("response", onResponse);

      allResults.push({
        viewport: vp.name,
        lang: vp.lang || "en",
        page: pg.label,
        url,
        title,
        sw,
        vw,
        overflow,
        issues: pageIssuesForPage,
        imageInfo: images.filter((i) => i.page === pg.label)
      });
    }

    await context.close();
  }

  await browser.close();

  // Print summary
  console.log("=== PHASE 102 LIVE VISUAL AUDIT ===");
  console.log(`Viewports tested: ${VIEWPORTS.map((v) => v.name).join(", ")}`);
  console.log(`Pages tested: ${PAGES.map((p) => p.label).join(", ")}\n`);

  let totalBad = 0;
  for (const r of allResults) {
    const hasIssues = r.overflow || r.issues.length > 0;
    if (hasIssues) totalBad++;
    const status = hasIssues ? "ISSUES" : "clean";
    console.log(`[${status}] ${r.viewport}/${r.lang} ${r.page} (${r.title}) sw=${r.sw} vw=${r.vw}`);
    for (const issue of r.issues) {
      console.log(`    - ${issue.type}: ${issue.detail || issue.text || issue.message || JSON.stringify(issue).slice(0, 120)}`);
    }
    if (r.imageInfo.length) {
      for (const ii of r.imageInfo) {
        if (ii.type === "image-stage-size") continue;
        console.log(`    img: ${ii.src} nat=${ii.naturalW}x${ii.naturalH} disp=${ii.w}x${ii.h} ph=${ii.isPlaceholder}`);
      }
    }
  }

  console.log(`\n=== SUMMARY: ${allResults.length} page/viewport combos, ${totalBad} with issues ===`);
  process.exit(totalBad > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error("AUDIT FAILED:", err);
  process.exit(1);
});
