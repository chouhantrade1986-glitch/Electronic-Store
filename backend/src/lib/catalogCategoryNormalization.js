/* ==========================================================================
   ElectroMart - Phase 103 read-time ASUS category normalization
   --------------------------------------------------------------------------
   The protected `db.json` / `db.json.bak` snapshots still classify five
   ASUS laptop SKUs as `accessory`, while `default-catalog.json` and the
   storefront category tree expect `asus-laptop`.

   This module is strictly non-destructive: it never writes to disk. The
   datastore loader applies it to the in-memory snapshot returned by
   `readDb()`, so every read path (storefront API, admin catalogue studio,
   inventory alerts) resolves the canonical `asus-laptop` category while the
   protected JSON snapshots stay byte-for-byte untouched.
   ========================================================================== */
"use strict";

const ASUS_LAPTOP_CATEGORY = "asus-laptop";

const ASUS_LAPTOP_SKUS = Object.freeze([
  "ASUS-ROG-ZEPHYRUS-G14-GA401II-BM131TS",
  "ASUS-TUF-GAMING-A15--FA566IC-HN008T",
  "ASUS-VIVOBOOK-GAMING-F571LH-BQ429T",
  "ASUS-VIVOBOOK-K15-OLED--K513EA-L503TS",
  "ASUS-VIVOBOOK--M515DA-BQ322TS"
]);

const ASUS_LAPTOP_SKU_SET = new Set(ASUS_LAPTOP_SKUS.map((sku) => sku.toUpperCase()));

function normalizeSkuToken(value) {
  return String(value == null ? "" : value).trim().toUpperCase();
}

function isAsusLaptopSku(sku) {
  return ASUS_LAPTOP_SKU_SET.has(normalizeSkuToken(sku));
}

/**
 * Returns a normalized shallow copy of a product when its SKU belongs to the
 * canonical ASUS laptop list; otherwise returns the original reference.
 */
function normalizeProductCategory(product) {
  if (!product || typeof product !== "object") {
    return product;
  }
  if (!isAsusLaptopSku(product.sku)) {
    return product;
  }
  if (product.category === ASUS_LAPTOP_CATEGORY) {
    return product;
  }
  return {
    ...product,
    category: ASUS_LAPTOP_CATEGORY
  };
}

/**
 * Normalizes a product collection without mutating the source array or its
 * product objects. Non-array input is returned untouched.
 */
function normalizeCatalogProductCategories(products) {
  if (!Array.isArray(products)) {
    return products;
  }
  return products.map(normalizeProductCategory);
}

module.exports = {
  ASUS_LAPTOP_CATEGORY,
  ASUS_LAPTOP_SKUS,
  isAsusLaptopSku,
  normalizeCatalogProductCategories,
  normalizeProductCategory
};
