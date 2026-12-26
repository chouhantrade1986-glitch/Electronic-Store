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
const {
  isMalformedCategorySlug,
  normalizeCategorySlug
} = require("../lib/catalogCategoryNormalization");
const { ensureAlertCollections, dispatchPriceDropAlerts } = require("../lib/alertSubscriptionEngine");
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

function gstPercentOf(product) {
  const raw = asNumber(product && product.gstRate, 0);
  const percent = raw > 1 ? raw : raw * 100;
  return Math.round(percent * 100) / 100;
}

/**
 * RFC-4180-style CSV parser: handles quoted fields, escaped quotes and
 * embedded newlines without splitting quoted commas.
 */
function parseCsvRows(csvText) {
  const text = String(csvText || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else if (ch === "\r") {
      if (text[i + 1] !== "\n") {
        row.push(field);
        field = "";
        rows.push(row);
        row = [];
      }
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => String(cell).trim().length > 0));
}

function generateImportSku(rowIndex) {
  const stamp = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `EM-${stamp}-${rowIndex}-${rand}`;
}

function productCompleteness(product) {
  const score = {
    name: Boolean(product.name && product.name.trim()),
    brand: Boolean(product.brand && product.brand.trim()),
    category: Boolean(normalizeCategorySlug(product.category)),
    price: Boolean(Number.isFinite(product.price) && product.price > 0),
    listPrice: Boolean(Number.isFinite(product.listPrice) && product.listPrice > product.price),
    hsn: Boolean(/^\d{8}$/.test(String(product.hsnCode || "").trim())),
    gst: Boolean(VALID_GST_SLABS.has(gstPercentOf(product))),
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
    const gst = gstPercentOf(product);
    const image = String(product.image || "").trim();
    const description = String(product.description || "").trim();
    const rawCategory = String(product.category || "").trim();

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
    if (!rawCategory) {
      issues.push({ index, productId: id, code: "MISSING_CATEGORY", severity: "error", message: "Product is missing a category." });
    } else if (isMalformedCategorySlug(rawCategory)) {
      const normalizedCategory = normalizeCategorySlug(rawCategory);
      issues.push({
        index,
        productId: id,
        code: "MALFORMED_CATEGORY",
        severity: "warn",
        message: `Category "${rawCategory}" is not canonical${normalizedCategory ? ` (expected "${normalizedCategory}")` : ""}.`
      });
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
  const flaggedIndexes = new Set(issues.map((issue) => issue.index));

  return {
    ok: errorCount === 0,
    total: products.length,
    issues,
    summary: {
      errors: errorCount,
      warnings: warnCount,
      duplicateIds: duplicates,
      healthyProducts: products.filter((_, index) => !flaggedIndexes.has(index)).length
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
      category: normalizeCategorySlug(product.category) || String(product.category || ""),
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
      escapeCsv(normalizeCategorySlug(product.category) || product.category),
      escapeCsv(product.segment),
      String(product.price || ""),
      String(product.listPrice || ""),
      String(gstPercentOf(product)),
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
    const rows = parseCsvRows(csvText);
    if (rows.length < 2) {
      return { ok: false, status: 400, code: "EMPTY_IMPORT", message: "CSV must contain a header and at least one row." };
    }

    const header = rows[0].map((h) => String(h || "").trim());
    const indexOf = (name) => header.indexOf(name);
    const created = [];
    const errors = [];
    const existingSkus = new Set(
      (Array.isArray(db.products) ? db.products : [])
        .map((p) => String(p.sku || "").toUpperCase().trim())
        .filter(Boolean)
    );
    const existingIds = new Set(
      (Array.isArray(db.products) ? db.products : [])
        .map((p) => String(p.id || "").trim())
        .filter(Boolean)
    );

    for (let rowIndex = 1; rowIndex < rows.length; rowIndex += 1) {
      const values = rows[rowIndex];
      const get = (name) => {
        const idx = indexOf(name);
        return idx === -1 ? "" : String(values[idx] == null ? "" : values[idx]).trim();
      };
      const name = get("name");
      const brand = get("brand");
      const rawCategory = get("category");
      const category = normalizeCategorySlug(rawCategory);
      const price = asNumber(get("price"), NaN);
      const listPriceInput = get("listPrice");
      const listPrice = listPriceInput === "" ? price * 1.15 : asNumber(listPriceInput, NaN);
      const stockInput = get("stock");
      const stock = stockInput === "" ? 0 : Number(stockInput);
      const hsnCode = get("hsnCode");
      const gstInput = get("gstRate");
      const gstSlab = gstInput === "" ? 18 : asNumber(gstInput, NaN);
      const sku = get("sku") || generateImportSku(rowIndex);
      const image = get("image");
      const description = get("description");

      const rowErrors = [];
      if (!name) rowErrors.push("missing name");
      if (!brand) rowErrors.push("missing brand");
      if (!category) rowErrors.push("missing category");
      if (!Number.isFinite(price) || price <= 0) rowErrors.push("invalid price");
      if (!Number.isFinite(listPrice) || listPrice < price) rowErrors.push("listPrice must be >= price");
      if (!Number.isFinite(stock) || !Number.isInteger(stock) || stock < 0) rowErrors.push("invalid stock");
      if (!/^\d{8}$/.test(hsnCode)) rowErrors.push("invalid HSN");
      if (!VALID_GST_SLABS.has(gstSlab)) rowErrors.push("invalid GST");
      if (existingSkus.has(sku.toUpperCase())) rowErrors.push(`duplicate SKU ${sku}`);

      if (rowErrors.length) {
        errors.push({ row: rowIndex + 1, sku: sku || "(none)", errors: rowErrors });
        continue;
      }

      let productId = sku;
      let suffix = 1;
      while (existingIds.has(productId)) {
        productId = `${sku}-${suffix}`;
        suffix += 1;
      }
      existingIds.add(productId);
      existingSkus.add(sku.toUpperCase());

      const product = {
        id: productId,
        name,
        brand,
        category,
        segment: "b2c",
        price: roundCurrency(price),
        listPrice: roundCurrency(listPrice),
        gstRate: gstSlab / 100,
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

    if (!created.length) {
      return {
        ok: false,
        status: 400,
        code: errors.length ? "IMPORT_VALIDATION_ERROR" : "NO_VALID_ROWS",
        errors,
        message: errors.length
          ? `${errors.length} row(s) failed validation.`
          : "No valid rows to import."
      };
    }

    db.products.push(...created);
    recordAdminAudit(db, req, {
      category: "catalog",
      actionKey: "products_imported",
      actionLabel: "Products imported via CSV",
      entityType: "product_bulk",
      entityId: created.slice(0, 3).map((p) => p.id).join(","),
      summary: `Imported ${created.length} product(s) via CSV; skipped ${errors.length} invalid row(s).`,
      details: { importedCount: created.length, skippedCount: errors.length, importedIds: created.map((p) => p.id), errorCount: errors.length }
    });
    writeDb(db);
    catalogCache.invalidate("admin-catalog-import");

    return {
      ok: true,
      status: 201,
      importedCount: created.length,
      skippedCount: errors.length,
      products: created,
      errors
    };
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
    skippedCount: result.skippedCount || 0,
    products: result.products,
    errors: result.errors || []
  });
});

/**
 * Phase 103 - inline quick stock & price bulk editor.
 * Accepts per-product rows with selling price, M.R.P., stock and GST slab.
 * Every row is validated before the first mutation so a malformed row never
 * leaves a partial write behind. Admin + 2FA gated.
 */
router.post("/catalog/bulk-update", requireAdminTwoFactorSession, async (req, res) => {
  const result = await withWriteLock(async () => {
    const db = readDb();
    const body = req.body || {};
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) {
      return { ok: false, status: 400, code: "EMPTY_BULK_UPDATE", message: "At least one product row is required." };
    }
    if (items.length > 250) {
      return { ok: false, status: 400, code: "TOO_MANY_ROWS", message: "Update at most 250 products per batch." };
    }

    const products = Array.isArray(db.products) ? db.products : [];
    const byId = new Map(products.map((product) => [String(product.id), product]));
    const seen = new Set();
    const errors = [];
    const planned = [];

    items.forEach((raw, index) => {
      const item = raw && typeof raw === "object" ? raw : {};
      const id = String(item.id == null ? "" : item.id).trim();
      const rowErrors = [];
      const product = byId.get(id);

      if (!id) rowErrors.push("missing product id");
      else if (!product) rowErrors.push("product not found");
      if (id && seen.has(id)) rowErrors.push("duplicate product row");
      if (id) seen.add(id);

      const hasPrice = item.price !== undefined && item.price !== null && item.price !== "";
      const hasListPrice = item.listPrice !== undefined && item.listPrice !== null && item.listPrice !== "";
      const hasStock = item.stock !== undefined && item.stock !== null && item.stock !== "";
      const hasGst = item.gstPercent !== undefined || item.gstRate !== undefined;
      const hasHsn = item.hsnCode !== undefined && item.hsnCode !== null && item.hsnCode !== "";

      if (!hasPrice && !hasListPrice && !hasStock && !hasGst && !hasHsn) {
        rowErrors.push("no changes supplied");
      }

      let price = product ? asNumber(product.price, 0) : 0;
      if (hasPrice) {
        price = asNumber(item.price, NaN);
        if (!Number.isFinite(price) || price <= 0) rowErrors.push("price must be greater than zero");
      }

      let listPrice = product ? asNumber(product.listPrice, 0) : 0;
      if (hasListPrice) {
        listPrice = asNumber(item.listPrice, NaN);
        if (!Number.isFinite(listPrice) || listPrice <= 0) rowErrors.push("listPrice must be greater than zero");
      }
      if (Number.isFinite(price) && Number.isFinite(listPrice) && listPrice < price) {
        rowErrors.push("listPrice must be greater than or equal to price");
      }

      let stock = product ? Math.floor(asNumber(product.stock, 0)) : 0;
      if (hasStock) {
        const stockNum = Number(item.stock);
        if (!Number.isFinite(stockNum) || !Number.isInteger(stockNum) || stockNum < 0) {
          rowErrors.push("stock must be a non-negative whole number");
        } else {
          stock = stockNum;
        }
      }

      let gstSlab = product ? gstPercentOf(product) : 18;
      if (hasGst) {
        const rawGst = item.gstPercent !== undefined ? Number(item.gstPercent) : Number(item.gstRate);
        const percent = item.gstPercent === undefined && Number.isFinite(rawGst) && rawGst <= 1
          ? rawGst * 100
          : rawGst;
        const rounded = Math.round(percent * 100) / 100;
        if (!VALID_GST_SLABS.has(rounded)) rowErrors.push("GST slab must be 0/5/12/18/28 percent");
        else gstSlab = rounded;
      }

      let hsnCode = product ? String(product.hsnCode || "").trim() : "";
      if (hasHsn) {
        hsnCode = String(item.hsnCode || "").trim();
        if (!/^\d{8}$/.test(hsnCode)) rowErrors.push("HSN code must be 8 digits");
      }

      if (rowErrors.length) {
        errors.push({ index, id, errors: rowErrors });
        return;
      }

      const next = {
        ...product,
        price: roundCurrency(price),
        listPrice: roundCurrency(listPrice),
        stock,
        gstRate: gstSlab / 100,
        hsnCode,
        updatedAt: new Date().toISOString()
      };
      planned.push({ id, next });
    });

    if (errors.length) {
      return {
        ok: false,
        status: 400,
        code: "BULK_UPDATE_VALIDATION_ERROR",
        errors,
        message: `${errors.length} row(s) failed validation.`
      };
    }

    const replacements = new Map(planned.map((item) => [item.id, item.next]));
    db.products = products.map((product) => replacements.get(String(product.id)) || product);
    ensureAlertCollections(db);
    const priceAlertSummary = { matched: 0, sent: 0, queued: 0, failed: 0 };
    planned.forEach((item) => {
      const prior = byId.get(item.id);
      if (!prior || !(Number(item.next.price) > 0) || !(Number(prior.price) > Number(item.next.price))) return;
      try {
        const result = dispatchPriceDropAlerts(db, item.next, { previousPrice: Number(prior.price) });
        priceAlertSummary.matched += Number(result.matched || 0);
        priceAlertSummary.sent += Number(result.sent || 0);
        priceAlertSummary.queued += Number(result.queued || 0);
        priceAlertSummary.failed += Number(result.failed || 0);
      } catch (error) {
        priceAlertSummary.failed += 1;
      }
    });
    recordAdminAudit(db, req, {
      category: "catalog",
      actionKey: "products_bulk_price_stock_updated",
      actionLabel: "Products bulk price & stock updated",
      entityType: "product_bulk",
      entityId: planned.slice(0, 3).map((item) => item.id).join(","),
      targetIds: planned.map((item) => item.id),
      summary: `Updated price/stock for ${planned.length} product(s).`,
      details: {
        updatedCount: planned.length,
        taxMode: String(body.taxMode || "inclusive"),
        productIds: planned.map((item) => item.id),
        priceAlerts: priceAlertSummary
      }
    });
    writeDb(db);
    catalogCache.invalidate("admin-catalog-bulk-update");

    return {
      ok: true,
      status: 200,
      updatedCount: planned.length,
      products: planned.map((item) => item.next)
    };
  });

  if (!result.ok) {
    return res.status(result.status || 400).json({
      code: result.code,
      errors: result.errors,
      message: result.message || "Unable to apply bulk update."
    });
  }
  return res.json({
    ok: true,
    updatedCount: result.updatedCount,
    products: result.products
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
