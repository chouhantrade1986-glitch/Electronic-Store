/* ==========================================================================
   ElectroMart - Phase 95 admin inventory automation engine
   --------------------------------------------------------------------------
   Pure, dependency-free helpers used by the Seller Central Alert Center and
   the bulk catalogue editor:

     - Inventory classification: 0 units = "out", 0 < stock <= threshold =
       "low", everything else = "healthy". The threshold is configurable
       (default 5) and category overrides are honoured when provided.
     - Alert summary: counts + sorted alert rows with a suggested restock
       target for the dashboard widget.
     - Bulk update validation / application: percentage or flat price
       adjustments, discount percentage changes and stock set/increment. Every
       target is validated before any product is mutated so a malformed or
       loss-making operation can never leave a partial write behind.
   ========================================================================== */
"use strict";

const DEFAULT_LOW_STOCK_THRESHOLD = 5;
const DEFAULT_RESTOCK_TARGET = 10;
const MAX_BULK_UPDATE_IDS = 200;

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function roundCurrency(value) {
  return Number((asNumber(value) + Number.EPSILON).toFixed(2));
}

function normalizeThreshold(value, fallback = DEFAULT_LOW_STOCK_THRESHOLD) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(0, Math.floor(parsed));
}

function normalizeCategoryToken(value) {
  return String(value || "").trim().toLowerCase().replace(/[\s_]+/g, "-");
}

function normalizeInventoryConfig(settings = {}) {
  const source = settings && typeof settings === "object" ? settings : {};
  const rawThresholds = source.categoryThresholds && typeof source.categoryThresholds === "object"
    ? source.categoryThresholds
    : {};
  const categoryThresholds = {};
  Object.keys(rawThresholds).forEach((key) => {
    const token = normalizeCategoryToken(key);
    if (!token) return;
    categoryThresholds[token] = normalizeThreshold(
      rawThresholds[key],
      normalizeThreshold(source.defaultLowStockThreshold, DEFAULT_LOW_STOCK_THRESHOLD)
    );
  });
  return {
    defaultLowStockThreshold: normalizeThreshold(source.defaultLowStockThreshold, DEFAULT_LOW_STOCK_THRESHOLD),
    restockTarget: normalizeThreshold(source.restockTarget, DEFAULT_RESTOCK_TARGET),
    categoryThresholds
  };
}

function thresholdForCategory(config, category) {
  const token = normalizeCategoryToken(category);
  if (token && Object.prototype.hasOwnProperty.call(config.categoryThresholds, token)) {
    return config.categoryThresholds[token];
  }
  return config.defaultLowStockThreshold;
}

function classifyInventoryStatus(stock, threshold = DEFAULT_LOW_STOCK_THRESHOLD) {
  const level = Math.max(0, Math.floor(asNumber(stock, 0)));
  const limit = normalizeThreshold(threshold, DEFAULT_LOW_STOCK_THRESHOLD);
  if (level <= 0) return "out";
  if (level <= limit) return "low";
  return "healthy";
}

function buildInventoryAlerts(products = [], settings = {}) {
  const config = normalizeInventoryConfig(settings);
  const rows = (Array.isArray(products) ? products : []).map((product) => {
    const source = product && typeof product === "object" ? product : {};
    const stock = Math.max(0, Math.floor(asNumber(source.stock, 0)));
    const lowStockThreshold = thresholdForCategory(config, source.category);
    const status = classifyInventoryStatus(stock, lowStockThreshold);
    const restockTarget = Math.max(config.restockTarget, lowStockThreshold + 1);
    return {
      id: String(source.id || ""),
      name: String(source.name || "Product"),
      sku: String(source.sku || ""),
      category: String(source.category || ""),
      price: roundCurrency(source.price),
      stock,
      lowStockThreshold,
      restockTarget,
      suggestedRestock: Math.max(0, restockTarget - stock),
      status
    };
  });

  const severityRank = { out: 0, low: 1, healthy: 2 };
  const sortAlerts = (left, right) => (
    severityRank[left.status] - severityRank[right.status]
    || left.stock - right.stock
    || left.name.localeCompare(right.name)
  );

  const outOfStock = rows.filter((row) => row.status === "out").sort(sortAlerts);
  const lowStock = rows.filter((row) => row.status === "low").sort(sortAlerts);
  const healthy = rows.filter((row) => row.status === "healthy");

  return {
    threshold: config.defaultLowStockThreshold,
    restockTarget: config.restockTarget,
    categoryThresholds: config.categoryThresholds,
    counts: {
      total: rows.length,
      healthy: healthy.length,
      low: lowStock.length,
      out: outOfStock.length
    },
    outOfStock,
    lowStock,
    healthy: healthy.map((row) => row.id),
    alerts: [...outOfStock, ...lowStock]
  };
}

function validateBulkUpdatePayload(payload = {}) {
  const body = payload && typeof payload === "object" ? payload : {};
  const errors = [];
  let ids = [];

  if (!Array.isArray(body.ids)) {
    errors.push("Select at least one product.");
  } else {
    ids = [...new Set(body.ids.map((item) => String(item || "").trim()).filter(Boolean))];
    if (!ids.length) {
      errors.push("Select at least one product.");
    } else if (ids.length > MAX_BULK_UPDATE_IDS) {
      errors.push(`Select at most ${MAX_BULK_UPDATE_IDS} products at once.`);
    }
  }

  const normalized = { ids };
  let operationCount = 0;

  if (body.price !== undefined && body.price !== null) {
    const price = body.price;
    if (typeof price !== "object" || Array.isArray(price)) {
      errors.push("Price adjustment must be an object with a mode and value.");
    } else {
      const mode = String(price.mode || "").trim().toLowerCase();
      const value = Number(price.value);
      if (mode !== "percent" && mode !== "flat") {
        errors.push("Price adjustment mode must be 'percent' or 'flat'.");
      } else if (!Number.isFinite(value) || value === 0) {
        errors.push("Price adjustment value must be a non-zero number.");
      } else if (mode === "percent" && value <= -100) {
        errors.push("Percentage price reduction must be greater than -100%.");
      } else {
        normalized.price = { mode, value: roundCurrency(value) };
        operationCount += 1;
      }
    }
  }

  if (body.discountPercent !== undefined && body.discountPercent !== null && body.discountPercent !== "") {
    const discount = Number(body.discountPercent);
    if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
      errors.push("Discount percentage must be between 0 and 100.");
    } else {
      normalized.discountPercent = Number(discount.toFixed(2));
      operationCount += 1;
    }
  }

  if (body.stock !== undefined && body.stock !== null) {
    const stock = body.stock;
    if (typeof stock !== "object" || Array.isArray(stock)) {
      errors.push("Stock update must be an object with a mode and value.");
    } else {
      const mode = String(stock.mode || "").trim().toLowerCase();
      const value = Number(stock.value);
      if (mode !== "set" && mode !== "increment") {
        errors.push("Stock update mode must be 'set' or 'increment'.");
      } else if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
        errors.push("Stock value must be a non-negative whole number.");
      } else {
        normalized.stock = { mode, value };
        operationCount += 1;
      }
    }
  }

  if (operationCount === 0 && errors.length === 0) {
    errors.push("Choose at least one price, discount or stock change.");
  }

  return {
    ok: errors.length === 0,
    errors,
    ids,
    ...(normalized.price ? { price: normalized.price } : {}),
    ...(normalized.discountPercent !== undefined ? { discountPercent: normalized.discountPercent } : {}),
    ...(normalized.stock ? { stock: normalized.stock } : {})
  };
}

/**
 * Applies a validated bulk operation atomically. All product lookups and
 * resulting price/stock checks happen before the first mutation.
 */
function applyBulkUpdate(products = [], validation = {}) {
  if (!validation || validation.ok !== true) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_BULK_UPDATE",
      message: (validation && validation.errors && validation.errors[0]) || "Invalid bulk update."
    };
  }

  const list = Array.isArray(products) ? products : [];
  const byId = new Map();
  list.forEach((product) => {
    if (product && product.id !== undefined) {
      byId.set(String(product.id), product);
    }
  });

  const ids = Array.isArray(validation.ids) ? validation.ids : [];
  const missingIds = ids.filter((id) => !byId.has(String(id)));
  if (missingIds.length) {
    return {
      ok: false,
      status: 404,
      code: "PRODUCT_NOT_FOUND",
      message: "Some selected products are no longer in the ElectroMart catalog.",
      missingIds
    };
  }

  const planned = [];
  for (const id of ids) {
    const product = byId.get(String(id));
    const currentPrice = roundCurrency(product.price);
    const currentStock = Math.max(0, Math.floor(asNumber(product.stock, 0)));
    const currentDiscount = asNumber(product.discountPercent, 0);

    let nextPrice = currentPrice;
    if (validation.price) {
      if (validation.price.mode === "percent") {
        nextPrice = roundCurrency(currentPrice * (1 + validation.price.value / 100));
      } else {
        nextPrice = roundCurrency(currentPrice + validation.price.value);
      }
      if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
        return {
          ok: false,
          status: 400,
          code: "INVALID_PRICE_RESULT",
          message: `Price adjustment would make ${product.name || id} zero or negative.`
        };
      }
    }

    let nextStock = currentStock;
    if (validation.stock) {
      nextStock = validation.stock.mode === "set"
        ? validation.stock.value
        : currentStock + validation.stock.value;
      if (!Number.isFinite(nextStock) || nextStock < 0) {
        return {
          ok: false,
          status: 400,
          code: "INVALID_BULK_UPDATE",
          message: "Stock update result must be zero or more units."
        };
      }
      nextStock = Math.floor(nextStock);
    }

    const nextDiscount = validation.discountPercent !== undefined
      ? validation.discountPercent
      : currentDiscount;

    planned.push({
      product,
      change: {
        id: String(product.id),
        previousPrice: currentPrice,
        price: nextPrice,
        previousStock: currentStock,
        stock: nextStock,
        previousDiscountPercent: currentDiscount,
        discountPercent: nextDiscount
      }
    });
  }

  const appliedAt = new Date().toISOString();
  planned.forEach(({ product, change }) => {
    if (validation.price) product.price = change.price;
    if (validation.stock) product.stock = change.stock;
    if (validation.discountPercent !== undefined) product.discountPercent = change.discountPercent;
    if (product.updatedAt !== undefined) product.updatedAt = appliedAt;
  });

  return {
    ok: true,
    status: 200,
    updatedCount: planned.length,
    changes: planned.map((item) => item.change)
  };
}

module.exports = {
  DEFAULT_LOW_STOCK_THRESHOLD,
  DEFAULT_RESTOCK_TARGET,
  MAX_BULK_UPDATE_IDS,
  applyBulkUpdate,
  buildInventoryAlerts,
  classifyInventoryStatus,
  normalizeCategoryToken,
  normalizeInventoryConfig,
  normalizeThreshold,
  roundCurrency,
  validateBulkUpdatePayload
};
