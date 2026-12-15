/* ==========================================================================
   ElectroMart — Phase 75 SEO, sitemap and structured-data contracts (backend)
   --------------------------------------------------------------------------
   Guarantees:

     1. `GET /sitemap.xml` lists every core page and every indexable product
        with <lastmod>, <changefreq> and <priority>, and never leaks
        draft/inactive/deleted rows.
     2. `GET /robots.txt` allows the storefront while blocking admin, seller,
        checkout, account and the API, and points at the canonical sitemap.
     3. The committed static fallback files stay byte-compatible with the
        builders and are valid XML / robots syntax.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { once } = require("node:events");

const seoCatalog = require("../src/lib/seoCatalog");

const ROOT = path.join(__dirname, "..", "..");

const FIXTURE_PRODUCTS = [
  {
    id: "p-75-active",
    name: "ElectroMart Aero 14",
    brand: "ElectroMart",
    price: 74990,
    status: "active",
    updatedAt: "2026-11-02T08:15:00.000Z"
  },
  {
    id: "p-75-legacy",
    name: "ElectroMart Studio 27",
    brand: "ElectroMart",
    price: 32990,
    updatedAt: "2026-10-20T07:00:00.000Z"
  },
  { id: "p-75-draft", name: "Unreleased", status: "draft", updatedAt: "2026-12-01T00:00:00.000Z" },
  { id: "p-75-inactive", name: "Retired", status: "inactive" },
  { id: "p-75-deleted", name: "Gone", status: "deleted" }
];

/* --------------------------------------------------------------------------
   1. Sitemap builder
   -------------------------------------------------------------------------- */
test("Phase 75 sitemap lists core pages and indexable products only", () => {
  const xml = seoCatalog.buildSitemapXml(FIXTURE_PRODUCTS, { baseUrl: "https://electromart.in" });
  assert.match(xml, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  assert.match(xml, /<\/urlset>/);

  // Core storefront + department + legal surfaces.
  for (const needle of [
    "https://electromart.in/",
    "https://electromart.in/products.html",
    "https://electromart.in/laptop.html",
    "https://electromart.in/printer.html",
    "https://electromart.in/gaming.html",
    "https://electromart.in/showroom.html",
    "https://electromart.in/terms.html"
  ]) {
    assert.ok(xml.includes(`<loc>${needle}</loc>`), `sitemap must list ${needle}`);
  }

  // Active + legacy (no status) products are crawled.
  assert.ok(xml.includes("<loc>https://electromart.in/product-detail.html?id=p-75-active</loc>"));
  assert.ok(xml.includes("<loc>https://electromart.in/product-detail.html?id=p-75-legacy</loc>"));
  assert.ok(xml.includes("<lastmod>2026-11-02</lastmod>"));

  // Draft / inactive / deleted rows never leak.
  for (const excluded of ["p-75-draft", "p-75-inactive", "p-75-deleted"]) {
    assert.equal(xml.includes(excluded), false, `${excluded} must stay out of the sitemap`);
  }

  // Every <url> block is complete.
  const urlBlocks = xml.match(/<url>[\s\S]*?<\/url>/g) || [];
  assert.ok(urlBlocks.length >= seoCatalog.CORE_PAGES.length + 2);
  for (const block of urlBlocks) {
    assert.match(block, /<loc>[^<]+<\/loc>/);
    assert.match(block, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
    assert.match(block, /<changefreq>(always|hourly|daily|weekly|monthly|yearly|never)<\/changefreq>/);
    assert.match(block, /<priority>(1\.0|0\.[0-9])<\/priority>/);
  }

  // No unescaped ampersands / stray markup.
  assert.doesNotMatch(xml, /&(?!amp;|lt;|gt;|quot;|apos;|#\d+;)/);
  assert.equal((xml.match(/<url>/g) || []).length, (xml.match(/<\/url>/g) || []).length);
});

test("Phase 75 sitemap escapes XML and normalises dates", () => {
  assert.equal(seoCatalog.escapeXml("A&B <C> \"D\" 'E'"), "A&amp;B &lt;C&gt; &quot;D&quot; &apos;E&apos;");
  assert.equal(seoCatalog.toIsoDate("2026-05-04T10:20:30.000Z"), "2026-05-04");
  assert.equal(seoCatalog.toIsoDate("not-a-date", "2026-12-15"), "2026-12-15");
  assert.equal(seoCatalog.toIsoDate(undefined), seoCatalog.DEFAULT_LASTMOD);

  const xml = seoCatalog.buildSitemapXml([
    { id: "x&y", name: "Ampersand", status: "active", updatedAt: "2026-01-01" }
  ], { baseUrl: "https://electromart.in" });
  assert.match(xml, /<loc>https:\/\/electromart\.in\/product-detail\.html\?id=x%26y<\/loc>/);
});

test("Phase 75 sitemap isIndexableProduct mirrors storefront status rules", () => {
  assert.equal(seoCatalog.isIndexableProduct({ id: "1", status: "active" }), true);
  assert.equal(seoCatalog.isIndexableProduct({ id: "1" }), true);
  assert.equal(seoCatalog.isIndexableProduct({ id: "1", status: "DRAFT" }), false);
  assert.equal(seoCatalog.isIndexableProduct({ id: "1", status: "inactive" }), false);
  assert.equal(seoCatalog.isIndexableProduct({ id: "1", status: "deleted" }), false);
  assert.equal(seoCatalog.isIndexableProduct({ id: "" }), false);
  assert.equal(seoCatalog.isIndexableProduct(null), false);
});

/* --------------------------------------------------------------------------
   2. robots.txt builder
   -------------------------------------------------------------------------- */
test("Phase 75 robots.txt allows the store and blocks private surfaces", () => {
  const robots = seoCatalog.buildRobotsTxt({ baseUrl: "https://electromart.in" });
  assert.match(robots, /^# ElectroMart robots\.txt/);
  assert.match(robots, /User-agent: \*/);
  assert.match(robots, /Allow: \//);
  for (const blocked of ["/admin", "/seller", "/checkout", "/account", "/api/"]) {
    assert.ok(
      robots.split("\n").includes(`Disallow: ${blocked}`),
      `robots.txt must disallow ${blocked}`
    );
  }
  assert.match(robots, /Sitemap: https:\/\/electromart\.in\/sitemap\.xml/);
});

/* --------------------------------------------------------------------------
   3. Route integration
   -------------------------------------------------------------------------- */
test("Phase 75 sitemap and robots endpoints serve the live catalogue", async () => {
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
    const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
    assert.equal(sitemap.status, 200);
    assert.match(String(sitemap.headers.get("content-type")), /application\/xml/);
    assert.match(String(sitemap.headers.get("cache-control")), /max-age=3600/);
    const xml = await sitemap.text();
    assert.match(xml, /<loc>https:\/\/electromart\.in\/product-detail\.html\?id=p-75-active<\/loc>/);
    assert.equal(xml.includes("p-75-draft"), false);
    assert.ok(xml.includes("<loc>https://electromart.in/products.html</loc>"));

    const robots = await fetch(`${baseUrl}/robots.txt`);
    assert.equal(robots.status, 200);
    assert.match(String(robots.headers.get("content-type")), /text\/plain/);
    const body = await robots.text();
    assert.ok(body.split("\n").includes("Disallow: /admin"));
    assert.ok(body.split("\n").includes("Disallow: /api/"));
    assert.match(body, /Sitemap: https:\/\/electromart\.in\/sitemap\.xml/);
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

test("Phase 75 server mounts SEO routes before the API and the 404 fallback", () => {
  const serverSource = fs.readFileSync(path.join(ROOT, "backend", "src", "server.js"), "utf8");
  const seoIndex = serverSource.indexOf("app.use(seoRoutes)");
  const authIndex = serverSource.indexOf('app.use("/api/auth"');
  const notFoundIndex = serverSource.indexOf("Route not found");
  assert.ok(seoIndex > -1, "server.js must mount seoRoutes");
  assert.ok(seoIndex < authIndex, "sitemap/robots must be reachable before the API");
  assert.ok(seoIndex < notFoundIndex, "sitemap/robots must not fall into the 404 handler");
});

/* --------------------------------------------------------------------------
   4. Committed static fallback (served by the frontend host / CDN)
   -------------------------------------------------------------------------- */
test("Phase 75 static sitemap.xml and robots.txt match the crawl contract", () => {
  const sitemap = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");
  assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>/);
  assert.match(sitemap, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  for (const needle of [
    "https://electromart.in/",
    "https://electromart.in/products.html",
    "https://electromart.in/laptop.html",
    "https://electromart.in/showroom.html",
    "https://electromart.in/workspace-builder.html",
    "https://electromart.in/customer-media.html",
    "https://electromart.in/buy-again.html",
    "https://electromart.in/warranty.html",
    "https://electromart.in/renewed.html",
    "https://electromart.in/terms.html",
    "https://electromart.in/computers.html",
    "https://electromart.in/printers.html"
  ]) {
    assert.ok(sitemap.includes(`<loc>${needle}</loc>`), `static sitemap must list ${needle}`);
  }
  const productEntries = sitemap.match(/product-detail\.html\?id=/g) || [];
  assert.ok(productEntries.length >= 700, `static sitemap must include the full catalogue, saw ${productEntries.length}`);
  assert.doesNotMatch(sitemap, /&(?!amp;|lt;|gt;|quot;|apos;|#\d+;)/);

  const robots = fs.readFileSync(path.join(ROOT, "robots.txt"), "utf8");
  assert.match(robots, /User-agent: \*/);
  assert.ok(robots.split("\n").includes("Disallow: /checkout"));
  assert.ok(robots.split("\n").includes("Disallow: /account"));
  assert.match(robots, /Sitemap: https:\/\/electromart\.in\/sitemap\.xml/);
});
