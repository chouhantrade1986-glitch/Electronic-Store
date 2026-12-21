/* ==========================================================================
   ElectroMart - Phase 102 Admin Catalog Studio routes
   --------------------------------------------------------------------------
   Read-heavy catalogue health, export/import and completeness tooling for
   Seller Central. All mutating endpoints are admin + 2FA gated and never
   write `db.json` directly from the frontend test harness - tests replace
   `readDb`/`writeDb` with an in-memory fixture.

   Endpoints:
     GET    /api/admin/catalog/health        - catalogue health validation
     GET    /api/admin/catalog/export        - CSV export of the catalogue
     POST   /api/admin/catalog/import        - CSV import (draft, validated)
     GET    /api/admin/catalog/completeness  - per-product completeness scores
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAuth, requireAdmin, requireAdminTwoFactorSession } = require("../middleware/authMiddleware");
const { appendAdminAuditEntry, ensureAdminAuditTrailCollection } = require("../lib/adminAuditTrail");
const catalogCache = require("../lib/catalogCache");
const { normalizeCategoryToken, validateBulkUpdatePayload, applyBulkUpdate, buildInventoryAlerts } = require("../lib/inventoryAutomation");
const { normalizeSku } = require("./productRoutes");

const router = express.Router();
router.use(requireAuth, requireAdmin);

const VALID_GST_SLABS = new Set([0, 5, 12, 18, 28]);
const DEFAULT_LOW_STOCK_THRESHOLD = 5;

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function roundCurrency(value) {
  return Number((asNumber(value) + Number.EPSILON).toFixed(2));
}

function escapeCsv(value) {
  const raw = String(value == null ? "" : value);
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function normalizeGstSlab(value) {
  const slab = asNumber(value);
  return VALID_GST_SLABS.has(slab) ? slab : 18;
}

function productCompleteness(product) {
  const score = {
    name: Boolean(product.name && product.name.trim()),
    brand: Boolean(product.brand && product.brand.trim()),
    category: Boolean(product.category && product.category.trim()),
    price: Boolean(Number.isFinite(product.price) && product.price > 0),
    listPrice: Boolean(Number.isFinite(product.listPrice) && product.listPrice > product.price),
    hsn: Boolean(/^\d{8}$/.test(String(product.hsnCode || "").trim())),
    gst: Boolean(VALID_GST_SLABS.has(asNumber(product.gstRate * 100))),
    sku: Boolean(product.sku && product.sku.trim()),
    image: Boolean(product.image && product.image.trim()),
    description: Boolean(product.description && product.description.trim()),
    keywords: Boolean(Array.isArray(product.keywords) && product.keywords.length > 0),
    specs: Boolean(Array.isArray(product.specs) && product.specs.length > 0),
    about: Boolean(Array.isArray(product.aboutThisItem) && product.aboutThisItem.length > 0),
    stock: Boolean(Number.isFinite(product.stock) && product.stock >= 0)
  };
  const present = Object.values(score).filter(Boolean).length;
  return { score, percent: Math.round((present / Object.keys(score).length) * 100) };
}

function catalogueHealth(products) {
  const issues = [];
  const seenSkus = new Map();
  const seenIds = new Map();

  products.forEach((product, index) => {
    const id = String(product.id || "");
    const sku = String(product.sku || "").toUpperCase().trim();
    const price = asNumber(product.price);
    const listPrice = asNumber(product.listPrice);
    const stock = asNumber(product.stock);
    const hsn = String(product.hsnCode || "").trim();
    const gst = asNumber(product.gstRate * 100);
    const image = String(product.image || "").trim();
    const description = String(product.description || "").trim();

    if (!id) issues.push({ index, productId: id, code: "MISSING_ID", severity: "error", message: "Product is missing an ID." });
    else { seenIds.set(id, (seenIds.get(id) || 0) + 1); }

    if (!sku && !id) issues.push({ index, productId: id, code: "MISSING_SKU", severity: "error", message: "Product has no SKU or ID." });
    if (sku) {
      if (seenSkus.has(sku)) {
        issues.push({ index, productId: id, code: "DUPLICATE_SKU", severity: "error", message: `Duplicate SKU "${sku}" first seen at index ${seenSkus.get(sku)}.` });
      } else {
        seenSkus.set(sku, index);
      }
    }

    if (!Number.isFinite(price) || price <= 0) {
      issues.push({ index, productId: id, code: "INVALID_PRICE", severity: "error", message: `Selling price must be greater than zero (got ${price}).` });
    }
    if (!Number.isFinite(listPrice) || listPrice < price) {
      issues.push({ index, productId: id, code: "INVALID_LIST_PRICE", severity: "warn", message: `M.R.P. must be greater than selling price.` });
    }
    if (!Number.isInteger(stock) || stock < 0) {
      issues.push({ index, productId: id, code: "INVALID_STOCK", severity: "error", message: `Stock must be a non-negative whole number.` });
    }
    if (!/^\d{8}$/.test(hsn)) {
      issues.push({ index, productId: id, code: "INVALID_HSN", severity: "error", message: `HSN code must be 8 digits (got "${hsn}").` });
    }
    if (!VALID_GST_SLABS.has(gst)) {
      issues.push({ index, productId: id, code: "INVALID_GST", severity: "warn", message: `GST slab must be 0/5/12/18/28 percent (got ${gst}).` });
    }
    if (!image) {
      issues.push({ index, productId: id, code: "MISSING_IMAGE", severity: "error", message: "Product has no primary image URL." });
    } else if (/^data:image\//i.test(image)) {
      issues.push({ index, productId: id, code: "DATA_URI_IMAGE", severity: "warn", message: "Primary image is an inline data URI; upload a media URL instead." });
    }
    if (!description) {
      issues.push({ index, productId: id, code: "MISSING_DESCRIPTION", severity: "warn", message: "Product has no description." });
    }
  });

  const duplicates = [];
  seenIds.forEach((count, id) => { if (count > 1) duplicates.push(id); });

  const errorCount = issues.filter((i) => i.severity === "error").length;
  const warnCount = issues.filter((i) => i.severity === "warn").length;
  const healthy = products.length - (errorCount > 0 ? 0 : 0);

  return {
    ok: errorCount === 0,
    total: products.length,
    issues,
    summary: {
      errors: errorCount,
      warnings: warnCount,
      duplicateIds: duplicates,
      healthyProducts: products.length - errorCount - warnCount
    }
  };
}

router.get("/catalog/health", (req, res) => {
  const db = readDb();
  const products = Array.isArray(db.products) ? db.products : [];
  const health = catalogueHealth(products);
  return res.json({
    ok: true,
    generatedAt: new Date().toISOString(),
    ...health
  });
});

router.get("/catalog/completeness", (req, res) => {
  const db = readDb();
  const products = Array.isArray(db.products) ? db.products : [];
  const results = products.map((product) => {
    const completeness = productCompleteness(product);
    return {
      id: String(product.id || ""),
      name: String(product.name || "Product"),
      sku: String(product.sku || ""),
      category: String(product.category || ""),
      brand: String(product.brand || ""),
      ...completeness
    };
  });
  const average = results.length
    ? Math.round(results.reduce((sum, item) => sum + item.percent, 0) / results.length)
    : 0;
  return res.json({
    ok: true,
    averageCompleteness: average,
    total: results.length,
    products: results
  });
});

router.get("/catalog/export", (req, res) => {
  const db = readDb();
  const products = Array.isArray(db.products) ? db.products : [];
  const headers = [
    "id", "name", "brand", "category", "segment", "price", "listPrice", "gstRate", "hsnCode",
    "sku", "stock", "rating", "moq", "status", "fulfillment", "featured", "image", "description",
    "keywords", "variants", "specs", "aboutThisItem", "aPlusHighlights", "galleryImages"
  ];
  const rows = products.map((product) => {
    const arrayToCsv = (value) => {
      if (!Array.isArray(value)) return "";
      return value.map((item) => {
        if (typeof item === "object" && item !== null) {
          return JSON.stringify(item);
        }
        return String(item);
      }).join("; ");
    };
    return [
      escapeCsv(product.id),
      escapeCsv(product.name),
      escapeCsv(product.brand),
      escapeCsv(product.category),
      escapeCsv(product.segment),
      String(product.price || ""),
      String(product.listPrice || ""),
      String(product.gstRate || ""),
      escapeCsv(product.hsnCode),
      escapeCsv(product.sku),
      String(product.stock || ""),
      String(product.rating || ""),
      String(product.moq || ""),
      escapeCsv(product.status),
      escapeCsv(product.fulfillment),
      String(Boolean(product.featured)),
      escapeCsv(product.image),
      escapeCsv(product.description),
      arrayToCsv(product.keywords),
      arrayToCsv(product.variants),
      arrayToCsv(product.specs),
      arrayToCsv(product.aboutThisItem),
      arrayToCsv(product.aPlusHighlights),
      arrayToCsv(product.galleryImages)
    ].join(",");
  });
  const csv = [headers.join(","), ...rows].join("\n");
  res.set("Content-Type", "text/csv; charset=utf-8");
  res.set("Content-Disposition", "attachment; filename=electromart_catalog_export.csv");
  res.set("Cache-Control", "no-store");
  return res.send(csv);
});

router.post("/catalog/import", requireAdminTwoFactorSession, async (req, res) => {
  const result = await withWriteLock(async () => {
    const db = readDb();
    const body = req.body || {};
    const csvText = String(body.csv || "");
    const lines = csvText.split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (lines.length < 2) {
      return { ok: false, status: 400, code: "EMPTY_IMPORT", message: "CSV must contain a header and at least one row." };
    }

    const header = lines[0].split(",").map((h) => h.trim().replace(/^"|"$/g, ""));
    const indexOf = (name) => header.indexOf(name);
    const created = [];
    const errors = [];
    const existingSkus = new Set(
      (Array.isArray(db.products) ? db.products : [])
        .map((p) => String(p.sku || "").toUpperCase().trim())
        .filter(Boolean)
    );

    for (let rowIndex = 1; rowIndex < lines.length; rowIndex++) {
      const values = lines[rowIndex].split(",");
      const get = (name) => {
        const idx = indexOf(name);
        return idx === -1 ? "" : (values[idx] || "").trim().replace(/^"|"$/g, "");
      };
      const name = get("name");
      const brand = get("brand");
      const category = get("category");
      const price = asNumber(get("price"));
      const listPrice = asNumber(get("listPrice")) || price;
      const stock = Math.max(0, Math.floor(asNumber(get("stock"), 0)));
      const hsnCode = get("hsnCode");
      const gstRate = normalizeGstSlab(get("gstRate")) / 100;
      const sku = get("sku") || normalizeSku({ sku: "" });
      const image = get("image");
      const description = get("description");

      const rowErrors = [];
      if (!name) rowErrors.push("missing name");
      if (!brand) rowErrors.push("missing brand");
      if (!category) rowErrors.push("missing category");
      if (!Number.isFinite(price) || price <= 0) rowErrors.push("invalid price");
      if (!/^\d{8}$/.test(hsnCode)) rowErrors.push("invalid HSN");
      if (!VALID_GST_SLABS.has(asNumber(gstRate * 100))) rowErrors.push("invalid GST");
      if (existingSkus.has(sku)) rowErrors.push(`duplicate SKU ${sku}`);

      if (rowErrors.length) {
        errors.push({ row: rowIndex + 1, sku: sku || "(none)", errors: rowErrors });
        continue;
      }

      existingSkus.add(sku);
      const product = {
        id: sku,
        name,
        brand,
        category,
        segment: "b2c",
        price: roundCurrency(price),
        listPrice: roundCurrency(listPrice > price ? listPrice : price * 1.15),
        gstRate,
        hsnCode,
        sku,
        stock,
        rating: 0,
        moq: 0,
        status: "active",
        fulfillment: "fbm",
        featured: false,
        image,
        description,
        keywords: [],
        variants: [],
        specs: [],
        aboutThisItem: [],
        aPlusHighlights: [],
        galleryImages: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      created.push(product);
    }

    if (errors.length) {
      return { ok: false, status: 400, code: "IMPORT_VALIDATION_ERROR", errors, message: `${errors.length} row(s) failed validation.` };
    }

    if (!created.length) {
      return { ok: false, status: 400, code: "NO_VALID_ROWS", message: "No valid rows to import." };
    }

    db.products.push(...created);
    recordAdminAudit(db, req, {
      category: "catalog",
      actionKey: "products_imported",
      actionLabel: "Products imported via CSV",
      entityType: "product_bulk",
      entityId: created.slice(0, 3).map((p) => p.id).join(","),
      summary: `Imported ${created.length} product(s) via CSV (draft, staged in memory).`,
      details: { importedCount: created.length, importedIds: created.map((p) => p.id), errorCount: errors.length }
    });
    writeDb(db);
    catalogCache.invalidate("admin-catalog-import");

    return { ok: true, status: 201, importedCount: created.length, products: created, errors: [] };
  });

  if (!result.ok) {
    return res.status(result.status || 400).json({
      code: result.code,
      errors: result.errors,
      message: result.message || "Unable to import catalogue."
    });
  }
  return res.status(result.status || 201).json({
    ok: true,
    importedCount: result.importedCount,
    products: result.products,
    errors: result.errors || []
  });
});

function recordAdminAudit(db, req, entry = {}) {
  ensureAdminAuditTrailCollection(db);
  return appendAdminAuditEntry(db, {
    actorId: req && req.user && req.user.id ? req.user.id : "",
    actorEmail: req && req.user && req.user.email ? req.user.email : "",
    actorName: req && req.user && req.user.name ? req.user.name : "",
    requestId: req && req.requestId ? req.requestId : "",
    ip: String(req && req.ip ? req.ip : "").split(",")[0].trim(),
    ...entry
  });
}

module.exports = router;
