/* ==========================================================================
   ElectroMart — static SEO file generator (Phase 75)

   Regenerates the committed fallback `sitemap.xml` and `robots.txt` from the
   same builders the backend uses. It only READS `backend/src/data/db.json`
   (never writes it) and writes the two files at the repo root.

   Usage: node scratch/generate-seo-files.js
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");
const { buildRobotsTxt, buildSitemapXml, isIndexableProduct } = require("../backend/src/lib/seoCatalog");

const ROOT = path.join(__dirname, "..");
const DB_PATH = path.join(ROOT, "backend", "src", "data", "db.json");

const snapshot = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
const products = Array.isArray(snapshot.products) ? snapshot.products.filter(isIndexableProduct) : [];

const sitemap = buildSitemapXml(products, { baseUrl: "https://electromart.in" });
const robots = buildRobotsTxt({ baseUrl: "https://electromart.in" });

fs.writeFileSync(path.join(ROOT, "sitemap.xml"), sitemap, "utf8");
fs.writeFileSync(path.join(ROOT, "robots.txt"), robots, "utf8");

console.log(`Wrote sitemap.xml (${products.length} indexable products) and robots.txt`);
