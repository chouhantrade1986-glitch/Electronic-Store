/* ==========================================================================
   ElectroMart — SEO endpoints (Phase 75)
   --------------------------------------------------------------------------
   Serves the crawl contract from the live catalogue:

     GET /sitemap.xml  -> every core page + every indexable product
     GET /robots.txt   -> public store crawlable, admin/account blocked

   Both responses are public and cacheable for an hour; the backend keeps
   generating them from the current catalogue so new products appear without a
   deploy.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb } = require("../lib/db");
const {
  isSqliteProductQueriesEnabled,
  listSqliteProducts
} = require("../lib/sqliteProducts");
const {
  buildRobotsTxt,
  buildSitemapXml,
  isIndexableProduct,
  normalizeSiteBaseUrl,
  SITE_NAME
} = require("../lib/seoCatalog");

const router = express.Router();

const SEO_CACHE_CONTROL = "public, max-age=3600, stale-while-revalidate=86400";

function loadCatalogue() {
  if (isSqliteProductQueriesEnabled()) {
    return listSqliteProducts();
  }
  const db = readDb();
  return Array.isArray(db && db.products) ? db.products : [];
}

function siteBaseUrl() {
  // Canonical URLs always use the configured public store domain (default
  // electromart.in) so sitemaps/robots are identical across dev, staging and
  // production and never leak a localhost host header.
  return normalizeSiteBaseUrl(process.env.PUBLIC_STORE_BASE_URL);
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

/* Defensive helper exposed for tests and for the static sitemap generator. */
router.SITE_NAME = SITE_NAME;

module.exports = router;
module.exports.loadCatalogue = loadCatalogue;
module.exports.siteBaseUrl = siteBaseUrl;
module.exports.SEO_CACHE_CONTROL = SEO_CACHE_CONTROL;
