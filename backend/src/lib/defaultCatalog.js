/* ==========================================================================
   ElectroMart - Phase 86 read-only default catalog hydration
   --------------------------------------------------------------------------
   Render's free tier runs on an ephemeral disk. If the runtime datastore has
   no active products yet (cold start / fresh container / empty seed), the
   storefront should still boot with a populated, curated ElectroMart catalog.

   This module is strictly read-only:
     - it reads the committed `backend/src/data/default-catalog.json`
     - it never calls `readDb`/`writeDb` and never touches `db.json`
     - every call returns fresh defensive copies so route-level sorting or
       filtering can never mutate the shared snapshot
   ========================================================================== */
const fs = require("fs");
const path = require("path");

const DEFAULT_CATALOG_PATH = path.join(__dirname, "..", "data", "default-catalog.json");

let cachedCatalog = null;

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeDefaultProduct(product) {
  if (!product || typeof product !== "object") {
    return null;
  }
  const id = String(product.id || "").trim();
  const name = String(product.name || "").trim();
  const price = Number(product.price);
  const image = String(product.image || "").trim();
  if (!id || !name || !Number.isFinite(price) || price <= 0 || !image) {
    return null;
  }
  const listPrice = Number(product.listPrice);
  const rating = Number(product.rating);
  const stock = Number(product.stock);
  return {
    ...product,
    id,
    name,
    brand: String(product.brand || "ElectroMart").trim(),
    category: String(product.category || "accessory").trim().toLowerCase(),
    segment: String(product.segment || "b2c").trim().toLowerCase() === "b2b" ? "b2b" : "b2c",
    status: "active",
    currency: "INR",
    price,
    listPrice: Number.isFinite(listPrice) && listPrice >= price ? listPrice : price,
    rating: Number.isFinite(rating) && rating > 0 ? rating : 4.2,
    stock: Number.isFinite(stock) && stock > 0 ? stock : 10,
    moq: Number(product.moq) > 0 ? Number(product.moq) : 0,
    image,
    keywords: Array.isArray(product.keywords) ? product.keywords : [],
    collections: Array.isArray(product.collections)
      ? product.collections
      : [String(product.category || "accessory").trim().toLowerCase()].filter(Boolean)
  };
}

function loadCatalogSnapshot() {
  if (Array.isArray(cachedCatalog)) {
    return cachedCatalog;
  }
  const raw = fs.readFileSync(DEFAULT_CATALOG_PATH, "utf8");
  const parsed = JSON.parse(raw);
  const products = Array.isArray(parsed && parsed.products) ? parsed.products : [];
  cachedCatalog = products.map(normalizeDefaultProduct).filter(Boolean);
  if (cachedCatalog.length === 0) {
    cachedCatalog = null;
    throw new Error("The read-only ElectroMart default catalog has no valid products.");
  }
  return cachedCatalog;
}

function getDefaultCatalogProducts() {
  return cloneJson(loadCatalogSnapshot());
}

function findDefaultCatalogProduct(productId) {
  const wanted = String(productId == null ? "" : productId);
  if (!wanted) {
    return null;
  }
  const match = loadCatalogSnapshot().find((product) => String(product.id) === wanted);
  return match ? cloneJson(match) : null;
}

function hydrateProductsIfEmpty(products, options = {}) {
  const list = Array.isArray(products) ? products : [];
  const status = String(options.status == null ? "active" : options.status).trim().toLowerCase() || "active";
  const storefrontStatus = status === "active" || status === "all";
  if (list.length > 0 || !storefrontStatus) {
    return {
      products: list,
      hydrated: false,
      source: "live"
    };
  }
  const fallback = getDefaultCatalogProducts();
  return {
    products: fallback.slice(0, 480),
    hydrated: fallback.length > 0,
    source: fallback.length > 0 ? "default-memory" : "live"
  };
}

module.exports = {
  DEFAULT_CATALOG_PATH,
  getDefaultCatalogProducts,
  findDefaultCatalogProduct,
  hydrateProductsIfEmpty
};
