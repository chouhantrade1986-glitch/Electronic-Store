/* ==========================================================================
   ElectroMart - Phase 103/115 read-time ASUS + general category normalization
   --------------------------------------------------------------------------
   The protected `db.json` / `db.json.bak` snapshots still classify five
   ASUS laptop SKUs as `accessory`, while `default-catalog.json` and the
   storefront category tree expect `asus-laptop`.

   This module is strictly non-destructive: it never writes to disk. The
   datastore loader applies it to the in-memory snapshot returned by
   `readDb()`, so every read path (storefront API, admin catalogue studio,
   inventory alerts) resolves the canonical `asus-laptop` category while the
   protected JSON snapshots stay byte-for-byte untouched.

   Phase 115 adds canonical slug helpers shared by the Catalog Studio health,
   import, export and completeness routes so malformed aliases such as
   `accessories`, `computers`, `|` and `&` resolve consistently without
   touching legacy storefront collection keys.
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

const CATEGORY_ALIASES = Object.freeze({
  accessories: "accessory",
  computers: "computer",
  mobiles: "mobile",
  laptops: "laptop",
  printers: "printer"
});

function normalizeSkuToken(value) {
  return String(value == null ? "" : value).trim().toUpperCase();
}

function isAsusLaptopSku(sku) {
  return ASUS_LAPTOP_SKU_SET.has(normalizeSkuToken(sku));
}

/**
 * Canonical category slug used by Catalog Studio import/export/health.
 * Lowercases, trims, turns separators into single hyphens and resolves the
 * common plural aliases to the storefront's singular category tokens.
 */
function normalizeCategorySlug(value) {
  const raw = String(value == null ? "" : value).trim().toLowerCase();
  if (!raw) {
    return "";
  }
  const collapsed = raw
    .replace(/&/g, " and ")
    .replace(/[|]+/g, "-")
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "");
  return CATEGORY_ALIASES[collapsed] || collapsed;
}

/**
 * Flags category slugs that are missing or carry legacy malformed separators
 * (`|`, `&`), whitespace/underscore separators or uppercase characters.
 */
function isMalformedCategorySlug(value) {
  const raw = String(value == null ? "" : value).trim();
  if (!raw) {
    return true;
  }
  if (/[|&]/.test(raw) || /[\s_]/.test(raw)) {
    return true;
  }
  return raw !== raw.toLowerCase();
}

/**
 * Conservative read-time category normalization for legacy datastore rows.
 * Complex categories whose separator is embedded in storefront collection
 * keys are preserved as-is to keep existing filters and collection links
 * intact; simple aliases are resolved to their singular canonical token.
 */
function normalizeCatalogCategory(value) {
  const raw = String(value == null ? "" : value).trim();
  if (!raw) {
    return "";
  }
  const lower = raw.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(CATEGORY_ALIASES, lower)) {
    return CATEGORY_ALIASES[lower];
  }
  return raw;
}

/**
 * Returns a normalized shallow copy of a product when its SKU belongs to the
 * canonical ASUS laptop list or its simple category alias changes; otherwise
 * returns the original reference.
 */
function normalizeProductCategory(product) {
  if (!product || typeof product !== "object") {
    return product;
  }
  const nextCategory = isAsusLaptopSku(product.sku)
    ? ASUS_LAPTOP_CATEGORY
    : normalizeCatalogCategory(product.category);
  if (nextCategory === product.category) {
    return product;
  }
  return {
    ...product,
    category: nextCategory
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
  CATEGORY_ALIASES,
  isAsusLaptopSku,
  isMalformedCategorySlug,
  normalizeCatalogCategory,
  normalizeCatalogProductCategories,
  normalizeCategorySlug,
  normalizeProductCategory
};
