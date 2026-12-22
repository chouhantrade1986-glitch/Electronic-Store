/*
 * Phase 107 - SEO schema, sitemap hardening and final production audit:
 *   1. Phase 102-107 routes and pages are present and wired.
 *   2. Dynamic/static /sitemap.xml and /robots.txt cover the required public routes.
 *   3. JSON-LD Product/Organization, canonical, OpenGraph and lazy/sized images hold.
 *   4. All 11 Indian language dictionaries are complete with zero raw-key leaks.
 *   5. Zero third-party marketplace brand leaks in customer-facing surfaces.
 *   6. Protected local files have zero hash drift.
 */
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const exists = (file) => fs.existsSync(path.join(root, file));
const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex").toUpperCase();

const LANGS = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;
const SITE = "https://electromart.in";

console.log("======================================================================");
console.log("=== Phase 107 - SEO Schema, Sitemap Hardening & Final Production ====");
console.log("======================================================================");

// 1. Phase 102-107 route / page presence
const requiredFiles = [
  // Phase 102 flagship image upgrade + live visual verification
  "index.html",
  "product-detail.html",
  "product-detail.js",
  // Phase 103 admin catalog studio
  "admin-catalog.html",
  "backend/src/routes/catalogStudioRoutes.js",
  // Phase 104 national dispatch desk + GST invoice engine
  "admin-dispatch.html",
  "admin-dispatch.js",
  "backend/src/routes/dispatchRoutes.js",
  // Phase 105 homepage white-background studio frames
  "index.html",
  // Phase 106 pan-India logistics matrix + seller KYC
  "admin-logistics.html",
  "admin-logistics.js",
  "seller-onboarding.html",
  "seller-onboarding.js",
  "backend/src/lib/logisticsMatrix.js",
  "backend/src/routes/logisticsRoutes.js",
  // Phase 107 SEO + sitemap hardening
  "deals.html",
  "backend/src/lib/seoCatalog.js",
  "backend/src/routes/seoRoutes.js",
  "sitemap.xml",
  "robots.txt"
];
for (const file of requiredFiles) {
  assert.ok(exists(file), `${file} must exist`);
}
const server = read("backend/src/server.js");
assert.match(server, /app\.use\(seoRoutes\)/);
assert.match(server, /app\.use\("\/api", logisticsRoutes\)/);
assert.match(server, /app\.use\("\/api\/admin", dispatchRoutes\)/);
assert.match(server, /app\.use\("\/api\/admin", catalogStudioRoutes\)/);
const shared = read("admin-shared.js");
for (const marker of ["admin-catalog.html", "admin-dispatch.html", "admin-logistics.html"]) {
  assert.ok(shared.includes(marker), `admin-shared.js must register ${marker}`);
}
const homeHtml = read("index.html");
assert.match(homeHtml, /<img[^>]+srcset="[^"]+"/, "Phase 102/105 homepage must keep responsive srcset images");
assert.match(homeHtml, /<img[^>]+sizes="[^"]+"/, "Phase 102/105 homepage must keep sizes attributes");
assert.match(homeHtml, /loading="eager"[^>]*width="1600"[^>]*height="1200"/, "Phase 105 hero must keep explicit studio dimensions");
assert.match(read("product-detail.js"), /"@type": "Product"/, "Phase 102/75 product detail must emit Product JSON-LD");
console.log("  [PASS] Phase 102-107 routes, pages and backend mounts verified.");

// 2. Sitemap + robots crawl contract (static files and backend builders)
const seoCatalog = require(path.join(root, "backend/src/lib/seoCatalog.js"));
const corePaths = new Set(seoCatalog.CORE_PAGES.map((page) => page.path));
for (const requiredPath of [
  "/index.html",
  "/products.html",
  "/computers.html",
  "/printers.html",
  "/deals.html",
  "/seller-onboarding.html",
  "/product-detail.html"
]) {
  assert.ok(corePaths.has(requiredPath), `CORE_PAGES must include ${requiredPath}`);
}
assert.ok(seoCatalog.ROBOTS_ALLOW.includes("/seller-onboarding.html"), "ROBOTS_ALLOW must allow seller-onboarding.html");
assert.ok(seoCatalog.ROBOTS_DISALLOW.includes("/seller"), "ROBOTS_DISALLOW must keep the legacy /seller guard");

const sitemapXml = read("sitemap.xml");
const sitemapUrls = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const sitemapUrlSet = new Set(sitemapUrls);
assert.equal(sitemapUrlSet.size, sitemapUrls.length, "sitemap URLs must be unique");
for (const route of [
  "/index.html",
  "/products.html",
  "/computers.html",
  "/printers.html",
  "/deals.html",
  "/seller-onboarding.html",
  "/product-detail.html"
]) {
  assert.ok(sitemapUrlSet.has(`${SITE}${route}`), `sitemap.xml must cover ${route}`);
}
assert.ok(sitemapUrls.some((url) => url.startsWith(`${SITE}/product-detail.html?id=`)), "sitemap.xml must include product detail routes");
const urlBlocks = sitemapXml.match(/<url>[\s\S]*?<\/url>/g) || [];
assert.equal(urlBlocks.length, sitemapUrls.length, "every sitemap URL must be a complete <url> block");
for (const block of urlBlocks) {
  assert.match(block, /<loc>https:\/\/electromart\.in\/[^<]*<\/loc>/);
  assert.match(block, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  assert.match(block, /<changefreq>(always|hourly|daily|weekly|monthly|yearly|never)<\/changefreq>/);
  assert.match(block, /<priority>(1\.0|0\.[0-9])<\/priority>/);
}
const robots = read("robots.txt");
const robotsLines = robots.split(/\r?\n/);
assert.ok(robotsLines.includes("User-agent: *"));
assert.ok(robotsLines.includes("Allow: /"));
assert.ok(robotsLines.includes("Allow: /seller-onboarding.html"), "robots.txt must allow the public seller onboarding page");
for (const blocked of ["/admin", "/seller", "/checkout", "/account", "/api/"]) {
  assert.ok(robotsLines.includes(`Disallow: ${blocked}`), `robots.txt must disallow ${blocked}`);
}
assert.ok(robotsLines.includes(`Sitemap: ${SITE}/sitemap.xml`));

const dynamicSitemap = seoCatalog.buildSitemapXml(
  [{ id: "phase107-product", status: "active", updatedAt: "2026-12-21T00:00:00.000Z" }],
  { baseUrl: SITE }
);
for (const route of ["/index.html", "/products.html", "/computers.html", "/printers.html", "/deals.html", "/seller-onboarding.html"]) {
  assert.ok(dynamicSitemap.includes(`<loc>${SITE}${route}</loc>`), `dynamic sitemap must cover ${route}`);
}
assert.ok(dynamicSitemap.includes(`${SITE}/product-detail.html?id=phase107-product`));
const dynamicRobots = seoCatalog.buildRobotsTxt({ baseUrl: SITE });
assert.ok(dynamicRobots.includes("Allow: /seller-onboarding.html"));
assert.ok(dynamicRobots.includes("Disallow: /seller"));
const seoRoutes = read("backend/src/routes/seoRoutes.js");
assert.match(seoRoutes, /router\.get\("\/sitemap\.xml"/);
assert.match(seoRoutes, /router\.get\("\/robots\.txt"/);
console.log(`  [PASS] Static and dynamic sitemap (${sitemapUrls.length} URLs) and robots.txt verified.`);

// 3. SEO head, JSON-LD, OpenGraph and image sizing/lazy-loading
const dealsHtml = read("deals.html");
assert.match(dealsHtml, /<link rel="canonical" href="https:\/\/electromart\.in\/todays-deals\.html"/, "deals.html alias canonical must target todays-deals.html");
assert.match(dealsHtml, /name="robots"[^>]+content="index, follow/);
assert.match(dealsHtml, /<script src="footer\.js"><\/script>/);
assert.equal((dealsHtml.match(/<script src="footer\.js"><\/script>/g) || []).length, 1, "deals.html must load footer.js exactly once");

const jsonLdBlocks = [...homeHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
assert.ok(jsonLdBlocks.length >= 2, "index.html must ship Organization and WebSite JSON-LD");
const parsedLd = jsonLdBlocks.map((raw) => JSON.parse(raw));
assert.ok(parsedLd.some((ld) => ld["@type"] === "Organization" && ld["@context"] === "https://schema.org"), "index.html must include Organization JSON-LD");
assert.ok(parsedLd.some((ld) => ld["@type"] === "WebSite"), "index.html must include WebSite JSON-LD");
const homeHead = (/<head[\s>][\s\S]*?<\/head>/i.exec(homeHtml) || [""])[0];
for (const needle of [
  /<link rel="canonical" href="https:\/\/electromart\.in\/"/,
  /property="og:type"/,
  /property="og:title"/,
  /property="og:description"/,
  /property="og:url"/,
  /property="og:image"/,
  /(?:property|name)="twitter:card"/,
  /rel="manifest"\s+href="manifest\.webmanifest"/,
  /name="theme-color"[^>]+content="#0f172a"/
]) {
  assert.match(homeHead, needle, `index.html head must satisfy ${needle}`);
}
const productHtml = read("product-detail.html");
assert.match(productHtml, /<link rel="canonical"/);
assert.match(productHtml, /property="og:title"/);
assert.match(productHtml, /property="og:image"/);
assert.match(read("product-detail.js"), /application\/ld\+json/);
const homeImgs = [...homeHtml.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
assert.ok(homeImgs.length > 0, "index.html must contain images");
for (const img of homeImgs) {
  assert.match(img, /\bsrc="[^"]+"/, "every image needs a non-empty src");
  assert.match(img, /\balt="[^"]*"/, "every image needs an alt attribute");
  assert.match(img, /\bloading="(lazy|eager)"/, "every image needs loading=lazy|eager");
  assert.match(img, /\bdecoding="async"/, "every image needs decoding=async");
  assert.match(img, /\bwidth="\d+"/, "every image needs explicit numeric width");
  assert.match(img, /\bheight="\d+"/, "every image needs explicit numeric height");
}
console.log("  [PASS] JSON-LD Product/Organization, canonical, OpenGraph and sized lazy images verified.");

// 4. 11-language i18n completeness
const win = { location: { pathname: "/index.html" } };
const doc = {
  readyState: "complete",
  documentElement: { lang: "en", setAttribute() {} },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  getElementById() { return null; },
  addEventListener() {}
};
vm.runInNewContext(read("translations.js"), {
  window: win,
  document: doc,
  localStorage: { getItem: () => "en", setItem() {} },
  console
});
const dictionaries = win.EM_TRANSLATIONS;
assert.ok(dictionaries && dictionaries.en, "translations.js must expose EM_TRANSLATIONS");
const enKeys = Object.keys(dictionaries.en).sort();
assert.ok(enKeys.length >= 3996, `expected at least 3996 dictionary keys, saw ${enKeys.length}`);
for (const lang of LANGS) {
  assert.ok(dictionaries[lang], `missing ${lang} dictionary`);
  const keys = Object.keys(dictionaries[lang]).sort();
  assert.equal(keys.length, enKeys.length, `${lang} dictionary key count must match English`);
  for (const key of enKeys) {
    const value = dictionaries[lang][key];
    assert.equal(typeof value, "string", `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    if (/^p\d+_/.test(key)) {
      assert.notEqual(value, key, `${lang}.${key} must not leak the raw key`);
    }
    assert.doesNotMatch(value, FORBIDDEN_BRAND, `${lang}.${key} must stay ElectroMart-only`);
  }
}
assert.match(dictionaries.hi.sell_on_electromart || dictionaries.hi.footer_sell || dictionaries.hi.p106_sell_hero_title, /[\u0900-\u097F]/);
assert.match(dictionaries.ta.p106_sell_hero_title, /[\u0B80-\u0BFF]/);
assert.match(dictionaries.te.p106_sell_hero_title, /[\u0C00-\u0C7F]/);
assert.match(dictionaries.kn.p106_sell_hero_title, /[\u0C80-\u0CFF]/);
assert.match(dictionaries.ml.p106_sell_hero_title, /[\u0D00-\u0D7F]/);
assert.match(dictionaries.bn.p106_sell_hero_title, /[\u0980-\u09FF]/);
assert.match(dictionaries.mr.p106_sell_hero_title, /[\u0900-\u097F]/);
assert.match(dictionaries.ur.p106_sell_hero_title, /[\u0600-\u06FF]/);
assert.match(dictionaries.pa.p106_sell_hero_title, /[\u0A00-\u0A7F]/);
assert.match(dictionaries.gu.p106_sell_hero_title, /[\u0A80-\u0AFF]/);
for (const lang of LANGS) {
  assert.equal(Object.keys(dictionaries[lang]).filter((key) => key.startsWith("p106_")).length, 157, `${lang} must keep all 157 Phase 106 keys`);
}
console.log(`  [PASS] All 11 languages cover ${enKeys.length} keys each with zero missing/raw/brand-drift values.`);

// 5. Zero third-party brand leaks in customer-facing surfaces
const visibleText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, " ")
  .replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<!--[\s\S]*?-->/g, " ")
  .replace(/<[^>]+>/g, " ");
for (const file of [
  "index.html",
  "products.html",
  "computers.html",
  "printers.html",
  "todays-deals.html",
  "deals.html",
  "seller-onboarding.html",
  "admin-logistics.html"
]) {
  assert.equal(FORBIDDEN_BRAND.test(visibleText(read(file))), false, `${file} visible copy must stay pure ElectroMart`);
}
for (const file of [
  "sitemap.xml",
  "robots.txt",
  "backend/src/lib/seoCatalog.js",
  "admin-logistics.js",
  "seller-onboarding.js"
]) {
  assert.equal(FORBIDDEN_BRAND.test(read(file)), false, `${file} must stay pure ElectroMart`);
}
console.log("  [PASS] Zero third-party marketplace brand leaks across public and Phase 106/107 surfaces.");

// 6. Protected local files: zero hash drift
const PROTECTED_HASHES = {
  "backend/src/data/db.json": "E74EA0188865B3C8BD81CFD4776CAB36787A8807F48EFEEF5AFE3DDF4A878520",
  "backend/src/data/db.json.bak": "E74EA0188865B3C8BD81CFD4776CAB36787A8807F48EFEEF5AFE3DDF4A878520",
  "backend/.env": "316C5054DAB13586171323BD9E16A6EAF62806F5A9E415314D0FC7E88D248F40",
  "opencode.json": "A148B70CBD868229B0AEEC1C64F01DF2928B2746C4EDE3A9BA5E9B665009D93E"
};
for (const [file, expected] of Object.entries(PROTECTED_HASHES)) {
  assert.ok(exists(file), `${file} must remain present`);
  assert.equal(sha256(file), expected, `${file} must not drift`);
}
console.log("  [PASS] Protected files db.json, db.json.bak, backend/.env and opencode.json are unchanged.");

console.log("======================================================================");
console.log("ALL PHASE 107 SEO, SITEMAP & FINAL PRODUCTION AUDIT CHECKS PASSED");
console.log("======================================================================");
