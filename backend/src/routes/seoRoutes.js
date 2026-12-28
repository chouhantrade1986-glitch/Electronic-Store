/* ==========================================================================
   ElectroMart - SEO endpoints (Phase 75, hardened in Phase 117)
   --------------------------------------------------------------------------
   Serves the crawl + structured-data + social contract from the live catalogue:

     GET /sitemap.xml              -> every core page + every indexable product
     GET /robots.txt               -> public store crawlable, admin/account blocked
     GET /llms.txt                 -> curated LLM/storefront guide (11 languages)
     GET /manifest.webmanifest     -> PWA manifest localized with RTL-aware
                                      lang/dir for the requested ?lang=
     GET /seo/product/:id(.json)   -> canonical, OG/Twitter, Product/Breadcrumb
                                      JSON-LD and INR share payload for a product

   All responses are public and cacheable; the backend generates them from the
   current catalogue so new products appear without a deploy. Non-indexable
   (draft/inactive/deleted/archived/trash) products return 404 for metadata.
   ========================================================================== */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const express = require("express");
const { readDb } = require("../lib/db");
const {
  isSqliteProductQueriesEnabled,
  listSqliteProducts
} = require("../lib/sqliteProducts");
const {
  buildLlmsTxt,
  buildLocalizedManifest,
  buildProductSeoPayload,
  buildRobotsTxt,
  buildSitemapXml,
  isIndexableProduct,
  normalizeSiteBaseUrl,
  SITE_NAME
} = require("../lib/seoCatalog");

const router = express.Router();

const SEO_CACHE_CONTROL = "public, max-age=3600, stale-while-revalidate=86400";
const PRODUCT_SEO_CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=3600";
const MANIFEST_PATH = path.join(__dirname, "..", "..", "..", "manifest.webmanifest");

function loadCatalogue() {
  if (isSqliteProductQueriesEnabled()) {
    return listSqliteProducts();
  }
  const db = readDb();
  return Array.isArray(db && db.products) ? db.products : [];
}

function siteBaseUrl() {
  // Canonical URLs always use the configured public store domain (default
  // electromart.in) so sitemaps/robots/metadata are identical across dev,
  // staging and production and never leak a localhost host header.
  return normalizeSiteBaseUrl(process.env.PUBLIC_STORE_BASE_URL);
}

function findIndexableProduct(catalogue, rawId) {
  let id = String(rawId == null ? "" : rawId).replace(/\.json$/i, "").trim();
  try {
    id = decodeURIComponent(id);
  } catch (error) {
    return null;
  }
  if (!id) return null;
  const list = Array.isArray(catalogue) ? catalogue : [];
  return list.find((product) => (
    product
    && product.id != null
    && String(product.id) === id
    && isIndexableProduct(product)
  )) || null;
}

router.get("/sitemap.xml", (req, res) => {
  const products = loadCatalogue().filter(isIndexableProduct);
  const xml = buildSitemapXml(products, { baseUrl: siteBaseUrl(req) });
  return res
    .status(200)
    .type("application/xml")
    .set("Cache-Control", SEO_CACHE_CONTROL)
    .send(xml);
});

router.get("/robots.txt", (req, res) => {
  const body = buildRobotsTxt({ baseUrl: siteBaseUrl(req) });
  return res
    .status(200)
    .type("text/plain")
    .set("Cache-Control", SEO_CACHE_CONTROL)
    .send(body);
});

router.get("/llms.txt", (req, res) => {
  const body = buildLlmsTxt({ baseUrl: siteBaseUrl(req) });
  return res
    .status(200)
    .type("text/plain")
    .set("Cache-Control", SEO_CACHE_CONTROL)
    .send(body);
});

router.get("/manifest.webmanifest", (req, res) => {
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  } catch (error) {
    return res.status(404).json({ message: "Manifest not found" });
  }
  const language = typeof req.query.lang === "string" ? req.query.lang : "";
  const localized = buildLocalizedManifest(manifest, { language });
  return res
    .status(200)
    .type("application/manifest+json")
    .set("Cache-Control", "no-cache")
    .send(JSON.stringify(localized));
});

router.get("/seo/product/:id", (req, res) => {
  const product = findIndexableProduct(loadCatalogue(), req.params.id);
  if (!product) {
    return res.status(404).json({ message: "Product not found" });
  }
  const payload = buildProductSeoPayload(product, {
    baseUrl: siteBaseUrl(req),
    language: req.query.lang
  });
  return res
    .status(200)
    .set("Cache-Control", PRODUCT_SEO_CACHE_CONTROL)
    .json(payload);
});

/* Defensive helper exposed for tests and for the static sitemap generator. */
router.SITE_NAME = SITE_NAME;
router.PRODUCT_SEO_CACHE_CONTROL = PRODUCT_SEO_CACHE_CONTROL;
router.findIndexableProduct = findIndexableProduct;

module.exports = router;
module.exports.loadCatalogue = loadCatalogue;
module.exports.siteBaseUrl = siteBaseUrl;
module.exports.SEO_CACHE_CONTROL = SEO_CACHE_CONTROL;
module.exports.PRODUCT_SEO_CACHE_CONTROL = PRODUCT_SEO_CACHE_CONTROL;
