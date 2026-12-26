/* ==========================================================================
   ElectroMart — Phase 117 SEO, Schema.org & Social Conversion contracts
   --------------------------------------------------------------------------
   Locks the Phase 117 deliverables:

     1. Hardened `seoCatalog` builders: llms.txt, robots.txt, canonical/OG/
        Twitter metadata, Product + BreadcrumbList JSON-LD with INR (₹) offers
        and 11-language social share payloads with safe fallback.
     2. `seoRoutes` serves /llms.txt and /seo/product/:id(.json) from the live
        catalogue with cache headers and no localhost leakage.
     3. Key storefront templates (index, products, product-detail) carry
        canonical, OpenGraph/Twitter and strict-parsed JSON-LD structured data.
     4. `social-share.js` is dependency-free, pure ElectroMart branded, uses
        Indian Rupee formatting and supports all 11 languages.
     5. Static robots.txt / llms.txt match the live builders and private paths
        stay blocked from both crawlers and static hosting.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { once } = require("node:events");

const ROOT = path.resolve(__dirname, "..", "..");
const seoCatalog = require("../src/lib/seoCatalog");
const publicStatic = require("../src/lib/publicStatic");
const shareHelper = require(path.join(ROOT, "social-share.js"));

const LANGUAGES = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart)\b/i;

const FIXTURE_PRODUCTS = [
  {
    id: "p-117-active",
    name: "ElectroMart UltraBook 14",
    description: "Thin and light laptop with full-HD display and 16GB RAM.",
    price: 74990,
    stock: 12,
    category: "Laptops",
    brand: "ElectroMart",
    image: "/images/products/ultrabook.png",
    rating: 4.6,
    reviewCount: 128,
    status: "active"
  },
  {
    id: "p-117-draft",
    name: "Draft Laptop",
    price: 49990,
    stock: 0,
    category: "Laptops",
    status: "draft"
  }
];

function stripBom(value) {
  return String(value || "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
}

function extractJsonLd(html) {
  const blocks = [];
  const pattern = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    blocks.push(JSON.parse(match[1]));
  }
  return blocks;
}

function readRoot(relativePath) {
  return fs.readFileSync(path.join(ROOT, relativePath), "utf8");
}

/* --------------------------------------------------------------------------
   1. SEO builders & structured data
   -------------------------------------------------------------------------- */
test("Phase 117 product SEO payload exposes canonical, OG/Twitter, JSON-LD and INR price", () => {
  const product = FIXTURE_PRODUCTS[0];
  const seo = seoCatalog.buildProductSeoPayload(product, {
    baseUrl: "https://electromart.in",
    language: "hi"
  });

  assert.equal(seo.siteName, "ElectroMart");
  assert.equal(seo.canonical, "https://electromart.in/product-detail.html?id=p-117-active");
  assert.equal(seo.priceFormatted, "₹74,990");
  assert.equal(seo.currency, "INR");
  assert.equal(seo.title, "ElectroMart UltraBook 14 - ElectroMart");

  assert.equal(seo.meta.canonical, seo.canonical);
  assert.equal(seo.meta.robots, "index, follow, max-image-preview:large");
  assert.equal(seo.meta.openGraph["og:type"], "product");
  assert.equal(seo.meta.openGraph["og:url"], seo.canonical);
  assert.equal(seo.meta.openGraph["og:site_name"], "ElectroMart");
  assert.equal(seo.meta.twitter["twitter:card"], "summary_large_image");
  assert.equal(seo.meta.twitter["twitter:url"], seo.canonical);

  assert.equal(seo.productLd["@context"], "https://schema.org");
  assert.equal(seo.productLd["@type"], "Product");
  assert.equal(seo.productLd.offers["@type"], "Offer");
  assert.equal(seo.productLd.offers.priceCurrency, "INR");
  assert.equal(seo.productLd.offers.price, 74990);
  assert.equal(seo.productLd.offers.availability, "https://schema.org/InStock");
  assert.equal(seo.productLd.aggregateRating.ratingValue, 4.6);
  assert.equal(seo.breadcrumbLd["@type"], "BreadcrumbList");
  assert.equal(seo.breadcrumbLd.itemListElement.length, 3);
  assert.equal(seo.breadcrumbLd.itemListElement[2].item, seo.canonical);

  assert.equal(seo.share.language, "hi");
  assert.equal(seo.share.priceFormatted, "₹74,990");
  assert.ok(seo.share.whatsappUrl.startsWith("https://wa.me/?text="));
  assert.ok(seo.share.text.includes("₹74,990"));
});

test("Phase 117 non-indexable products are marked noindex and draft metadata is blocked", () => {
  assert.equal(seoCatalog.isIndexableProduct(FIXTURE_PRODUCTS[0]), true);
  assert.equal(seoCatalog.isIndexableProduct(FIXTURE_PRODUCTS[1]), false);
  const draftSeo = seoCatalog.buildProductSeoPayload(FIXTURE_PRODUCTS[1], {
    baseUrl: "https://electromart.in"
  });
  assert.equal(draftSeo.meta.robots, "noindex, nofollow");
});

test("Phase 117 share payload supports all 11 languages and safely falls back to English", () => {
  const product = FIXTURE_PRODUCTS[0];
  for (const language of LANGUAGES) {
    assert.ok(seoCatalog.SHARE_MESSAGE_TEMPLATES[language], `template missing for ${language}`);
    assert.ok(shareHelper.SHARE_MESSAGE_TEMPLATES[language], `frontend template missing for ${language}`);
    const payload = seoCatalog.buildSharePayload({
      product,
      language,
      baseUrl: "https://electromart.in"
    });
    assert.equal(payload.language, language);
    assert.ok(payload.text.includes("₹74,990"), `${language} share text must use INR`);
    assert.ok(payload.text.includes(product.name));
    assert.ok(payload.text.includes("ElectroMart"));
    assert.equal(payload.currency, "INR");
  }

  const fallbackBackend = seoCatalog.buildSharePayload({ product, language: "xx", baseUrl: "https://electromart.in" });
  assert.equal(fallbackBackend.language, "en");
  assert.ok(fallbackBackend.text.startsWith("Buy "));

  const fallbackFrontend = shareHelper.buildProductSharePayload(product, { language: "zz" });
  assert.equal(fallbackFrontend.language, "en");
  assert.equal(fallbackFrontend.priceFormatted, "₹74,990");

  const localFallback = shareHelper.buildProductSharePayload(product);
  assert.ok(LANGUAGES.includes(localFallback.language));
  assert.ok(localFallback.text.includes("₹74,990"));
});

test("Phase 117 share URLs are encoded, canonical and reject unsafe schemes", () => {
  const payload = seoCatalog.buildSharePayload({
    product: FIXTURE_PRODUCTS[0],
    language: "en",
    baseUrl: "https://electromart.in"
  });
  const decoded = decodeURIComponent(payload.whatsappUrl.split("text=")[1]);
  assert.ok(decoded.includes("₹74,990"));
  assert.ok(decoded.includes("https://electromart.in/product-detail.html?id=p-117-active"));
  assert.equal(payload.social.whatsapp, payload.whatsappUrl);
  assert.ok(payload.social.twitter.includes(encodeURIComponent(payload.url)));
  assert.ok(payload.social.email.startsWith("mailto:?"));

  const unsafe = seoCatalog.buildSharePayload({
    title: "Test <script>",
    price: "not-a-number",
    url: "javascript:alert(1)",
    language: "en",
    baseUrl: "https://electromart.in"
  });
  assert.equal(unsafe.url, "https://electromart.in/");
  assert.equal(unsafe.price, 0);
  assert.equal(unsafe.priceFormatted, "₹0");
  assert.equal(unsafe.title.includes("<script>"), false);

  const unsafeFrontend = shareHelper.buildSharePayload({
    title: "Test",
    price: 1234567.5,
    url: "javascript:alert(1)",
    language: "en"
  });
  assert.equal(unsafeFrontend.url, "https://electromart.in/");
  assert.equal(unsafeFrontend.priceFormatted, "₹12,34,567.50");
});

test("Phase 117 robots.txt and llms.txt builders harden discovery and block private paths", () => {
  const robots = seoCatalog.buildRobotsTxt({ baseUrl: "https://electromart.in" });
  for (const blocked of ["/admin", "/seller", "/checkout", "/account", "/api/", "/seo/", "/scratch/", "/legacy-archive/", "/scripts/"]) {
    assert.ok(robots.split("\n").includes(`Disallow: ${blocked}`), `robots must disallow ${blocked}`);
  }
  assert.match(robots, /Allow: \/llms\.txt/);
  assert.match(robots, /Sitemap: https:\/\/electromart\.in\/sitemap\.xml/);
  assert.equal(/localhost|127\.0\.0\.1/i.test(robots), false);

  const llms = seoCatalog.buildLlmsTxt({ baseUrl: "https://electromart.in" });
  assert.match(llms, /^# ElectroMart/);
  assert.match(llms, /Sitemap: https:\/\/electromart\.in\/sitemap\.xml/);
  assert.match(llms, /Robots: https:\/\/electromart\.in\/robots\.txt/);
  assert.match(llms, /llms\.txt/);
  assert.ok(llms.includes("₹74,990"));
  assert.ok(llms.includes("INR"));
  for (const language of LANGUAGES) {
    assert.ok(llms.includes(language), `llms.txt must list language ${language}`);
  }
  for (const [name, route] of [["All Products", "/products.html"], ["Seller Onboarding", "/seller-onboarding.html"], ["Privacy Policy", "/privacy.html"]]) {
    assert.ok(llms.includes(`[${name}](https://electromart.in${route})`));
  }
  assert.equal(/localhost|127\.0\.0\.1/i.test(llms), false);
});

/* --------------------------------------------------------------------------
   2. Static fallback files & template metadata
   -------------------------------------------------------------------------- */
test("Phase 117 static robots.txt and llms.txt match live builders", () => {
  const staticRobots = stripBom(readRoot("robots.txt"));
  const staticLlms = stripBom(readRoot("llms.txt"));
  assert.equal(staticRobots, seoCatalog.buildRobotsTxt({ baseUrl: "https://electromart.in" }));
  assert.equal(staticLlms, seoCatalog.buildLlmsTxt({ baseUrl: "https://electromart.in" }));
  assert.equal(/localhost|127\.0\.0\.1/i.test(staticRobots), false);
  assert.equal(/localhost|127\.0\.0\.1/i.test(staticLlms), false);
});

test("Phase 117 key templates carry canonical, OG/Twitter and strict JSON-LD", () => {
  const indexHtml = readRoot("index.html");
  const productsHtml = readRoot("products.html");
  const pdpHtml = readRoot("product-detail.html");

  for (const [file, html] of [["index.html", indexHtml], ["products.html", productsHtml], ["product-detail.html", pdpHtml]]) {
    assert.match(html, /<link rel="canonical" href="https:\/\/electromart\.in\//, `${file} canonical missing`);
    assert.match(html, /<meta property="og:title"/, `${file} og:title missing`);
    assert.match(html, /<meta property="og:description"/, `${file} og:description missing`);
    assert.match(html, /<meta property="og:image"/, `${file} og:image missing`);
    assert.match(html, /<meta (?:name|property)="twitter:card" content="summary_large_image"/, `${file} twitter:card missing`);
    assert.match(html, /<meta (?:name|property)="twitter:title"/, `${file} twitter:title missing`);
    assert.match(html, /<script src="social-share\.js\?v=20261226a"><\/script>/, `${file} must load social-share.js`);
    assert.match(html, /<script src="inr-format\.js/, `${file} must load inr-format.js`);

    const blocks = extractJsonLd(html);
    assert.ok(blocks.length >= 2, `${file} must carry JSON-LD blocks`);
    for (const block of blocks) {
      assert.equal(block["@context"], "https://schema.org", `${file} JSON-LD @context`);
      assert.ok(block["@type"], `${file} JSON-LD @type`);
    }
  }

  const indexTypes = new Set(extractJsonLd(indexHtml).map((block) => block["@type"]));
  for (const type of ["Organization", "WebSite", "WebPage", "BreadcrumbList"]) {
    assert.ok(indexTypes.has(type), `index.html JSON-LD must include ${type}`);
  }

  const productTypes = new Set(extractJsonLd(productsHtml).map((block) => block["@type"]));
  for (const type of ["BreadcrumbList", "CollectionPage"]) {
    assert.ok(productTypes.has(type), `products.html JSON-LD must include ${type}`);
  }

  const pdpBlocks = extractJsonLd(pdpHtml);
  const pdpProduct = pdpBlocks.find((block) => block["@type"] === "Product");
  const pdpBreadcrumb = pdpBlocks.find((block) => block["@type"] === "BreadcrumbList");
  assert.ok(pdpProduct, "product-detail.html must carry Product JSON-LD");
  assert.ok(pdpBreadcrumb, "product-detail.html must carry BreadcrumbList JSON-LD");
  assert.equal(pdpProduct.offers.priceCurrency, "INR");
  assert.equal(pdpProduct.offers["@type"], "Offer");
  assert.match(pdpHtml, /<meta property="product:price:currency" content="INR"/);
  assert.match(pdpHtml, /<meta property="og:image:width" content="1200"/);

  // Existing Phase 75 dynamic PDP SEO markers remain intact.
  const pdpJs = readRoot("product-detail.js");
  assert.ok(pdpJs.includes("pdpProductJsonLd"));
  assert.ok(pdpJs.includes("pdpBreadcrumbJsonLd"));
  assert.ok(pdpJs.includes("ELECTROMART_PDP_SEO"));
  assert.ok(pdpJs.includes("ELECTROMART_PDP_SHARE"));
  assert.ok(pdpJs.includes("ElectroMartShare"));
});

test("Phase 117 new SEO and share files stay pure ElectroMart branded", () => {
  const files = [
    "social-share.js",
    "backend/src/lib/seoCatalog.js",
    "backend/src/routes/seoRoutes.js",
    "llms.txt",
    "robots.txt"
  ];
  for (const file of files) {
    const content = readRoot(file);
    assert.equal(FORBIDDEN_BRAND.test(content), false, `${file} must not contain third-party marketplace names`);
  }
  for (const language of LANGUAGES) {
    assert.ok(readRoot("social-share.js").includes(language), `social-share.js missing ${language}`);
  }
});

/* --------------------------------------------------------------------------
   3. Frontend helper behaviour in a browser-like sandbox
   -------------------------------------------------------------------------- */
test("Phase 117 social-share.js works without global dependencies and exposes WhatsApp links", () => {
  for (const api of [shareHelper, globalThis.ElectroMartShare, globalThis.EMShare]) {
    assert.ok(api && typeof api.buildSharePayload === "function");
  }
  const payload = shareHelper.buildSharePayload({
    product: { id: "p-117-active", name: "UltraBook 14", price: 74990 },
    language: "ta"
  });
  assert.equal(payload.language, "ta");
  assert.equal(payload.priceFormatted, "₹74,990");
  assert.ok(payload.whatsappUrl.startsWith("https://wa.me/?text="));
  assert.ok(payload.copyText.endsWith(payload.url));
  assert.ok(payload.url.includes("/product-detail.html?id=p-117-active"));

  assert.equal(typeof shareHelper.buildWhatsAppUrl(payload), "string");
  assert.equal(shareHelper.buildWhatsAppUrl(payload), payload.whatsappUrl);
  assert.equal(shareHelper.buildSocialLinks(payload).whatsapp, payload.whatsappUrl);
  assert.equal(shareHelper.resolveLanguage("HI"), "hi");
  assert.equal(shareHelper.resolveLanguage("fr"), "en");
  assert.equal(shareHelper.normalizeLanguage("unsupported"), "en");
});

/* --------------------------------------------------------------------------
   4. Route integration & static-hosting guardrails
   -------------------------------------------------------------------------- */
test("Phase 117 SEO routes serve llms.txt and product SEO metadata from the live catalogue", async () => {
  const previousProvider = process.env.DB_PROVIDER;
  const previousBase = process.env.PUBLIC_STORE_BASE_URL;
  process.env.DB_PROVIDER = "json";
  delete process.env.PUBLIC_STORE_BASE_URL;

  const dbModule = require("../src/lib/db");
  const originalReadDb = dbModule.readDb;
  dbModule.readDb = () => ({ products: structuredClone(FIXTURE_PRODUCTS) });

  delete require.cache[require.resolve("../src/routes/seoRoutes")];
  const express = require("express");
  const seoRoutes = require("../src/routes/seoRoutes");
  const app = express();
  app.use(seoRoutes);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const llms = await fetch(`${baseUrl}/llms.txt`);
    assert.equal(llms.status, 200);
    assert.match(String(llms.headers.get("content-type")), /text\/plain/);
    assert.match(String(llms.headers.get("cache-control")), /max-age=3600/);
    const llmsBody = await llms.text();
    assert.match(llmsBody, /^# ElectroMart/);
    assert.ok(llmsBody.includes("₹74,990"));
    assert.equal(/localhost|127\.0\.0\.1/i.test(llmsBody), false);

    const productSeo = await fetch(`${baseUrl}/seo/product/p-117-active.json?lang=hi`);
    assert.equal(productSeo.status, 200);
    assert.match(String(productSeo.headers.get("content-type")), /application\/json/);
    assert.match(String(productSeo.headers.get("cache-control")), /max-age=300/);
    const payload = await productSeo.json();
    assert.equal(payload.canonical, "https://electromart.in/product-detail.html?id=p-117-active");
    assert.equal(payload.priceFormatted, "₹74,990");
    assert.equal(payload.productLd.offers.priceCurrency, "INR");
    assert.equal(payload.share.language, "hi");
    assert.equal(/localhost|127\.0\.0\.1/i.test(JSON.stringify(payload)), false);

    const withoutExtension = await fetch(`${baseUrl}/seo/product/p-117-active`);
    assert.equal(withoutExtension.status, 200);
    assert.equal((await withoutExtension.json()).name, "ElectroMart UltraBook 14");

    const draft = await fetch(`${baseUrl}/seo/product/p-117-draft.json`);
    assert.equal(draft.status, 404);
    const missing = await fetch(`${baseUrl}/seo/product/does-not-exist`);
    assert.equal(missing.status, 404);
  } finally {
    dbModule.readDb = originalReadDb;
    server.close();
    await once(server, "close");
    if (previousProvider === undefined) delete process.env.DB_PROVIDER;
    else process.env.DB_PROVIDER = previousProvider;
    if (previousBase === undefined) delete process.env.PUBLIC_STORE_BASE_URL;
    else process.env.PUBLIC_STORE_BASE_URL = previousBase;
  }
});

test("Phase 117 private SEO/static paths stay blocked from static hosting", () => {
  const blocked = [
    "/seo/product/p-117-active.json",
    "/seo/",
    "/scratch/run_all_tests.js",
    "/legacy-archive/index.html",
    "/backend/src/data/db.json",
    "/backend/.env"
  ];
  for (const requestPath of blocked) {
    assert.equal(
      publicStatic.isPublicStaticRequestPath(requestPath),
      false,
      `${requestPath} must not be served as a static file`
    );
  }
  assert.equal(publicStatic.isPublicStaticRequestPath("/llms.txt"), true);
  assert.equal(publicStatic.isPublicStaticRequestPath("/social-share.js"), true);
  assert.equal(publicStatic.isPublicStaticRequestPath("/robots.txt"), true);
});
