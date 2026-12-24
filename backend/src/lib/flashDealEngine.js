/* ==========================================================================
   ElectroMart - Phase 109 Flash Deal Scheduler & atomic claim engine
   --------------------------------------------------------------------------
   Deals live in `db.flashDeals`. Scheduling validates the product, price,
   window, stock ceiling and overlap rules before anything persists. Claims are
   processed inside the global write lock, so stock, claimed counters and
   per-customer limits are checked and decremented atomically.
   ========================================================================== */
"use strict";

const crypto = require("crypto");

const MAX_PER_USER_LIMIT = 5;
const MAX_DEAL_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

function roundCurrency(value) {
  return Number((Number(value || 0) + Number.EPSILON).toFixed(2));
}

function parseDateMs(value) {
  if (value === undefined || value === null || value === "") return null;
  const ms = Date.parse(String(value));
  return Number.isFinite(ms) ? ms : null;
}

function normalizeStock(value) {
  const parsed = Math.floor(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function ensureFlashDealCollections(db) {
  if (!db || typeof db !== "object") return { deals: [], claims: [] };
  if (!Array.isArray(db.flashDeals)) db.flashDeals = [];
  if (!Array.isArray(db.flashDealClaims)) db.flashDealClaims = [];
  return { deals: db.flashDeals, claims: db.flashDealClaims };
}

function normalizeFlashDealRecord(input, now = Date.now()) {
  const source = input && typeof input === "object" ? input : {};
  const startsAtMs = parseDateMs(source.startsAt);
  const endsAtMs = parseDateMs(source.endsAt);
  const stockTotal = Math.max(0, Math.floor(Number(source.stockTotal) || 0));
  const stockClaimed = Math.min(
    stockTotal,
    Math.max(0, Math.floor(Number(source.stockClaimed) || 0))
  );
  const dealPrice = roundCurrency(Math.max(0, Number(source.dealPrice) || 0));
  const originalPrice = roundCurrency(Math.max(0, Number(source.originalPrice) || 0));
  const discountPercent = originalPrice > 0 && dealPrice > 0 && dealPrice < originalPrice
    ? Math.round((1 - dealPrice / originalPrice) * 100)
    : 0;
  let status = "ended";
  if (startsAtMs !== null && endsAtMs !== null) {
    if (Number(now) < startsAtMs) {
      status = "upcoming";
    } else if (Number(now) > endsAtMs) {
      status = "ended";
    } else if (stockClaimed >= stockTotal) {
      status = "sold_out";
    } else {
      status = "live";
    }
  }
  return {
    id: String(source.id || "").trim(),
    productId: String(source.productId || "").trim(),
    title: String(source.title || source.name || "").trim(),
    subtitle: String(source.subtitle || "").trim(),
    image: String(source.image || "").trim(),
    dealPrice,
    originalPrice,
    discountPercent,
    startsAt: startsAtMs !== null ? new Date(startsAtMs).toISOString() : null,
    endsAt: endsAtMs !== null ? new Date(endsAtMs).toISOString() : null,
    stockTotal,
    stockClaimed,
    stockRemaining: Math.max(0, stockTotal - stockClaimed),
    perUserLimit: Math.max(1, Math.min(MAX_PER_USER_LIMIT, Math.floor(Number(source.perUserLimit) || 1))),
    active: source.active !== false,
    status,
    createdAt: source.createdAt ? String(source.createdAt) : null,
    updatedAt: source.updatedAt ? String(source.updatedAt) : null,
    currency: "INR"
  };
}

function publicFlashDealView(deal) {
  const normalized = normalizeFlashDealRecord(deal);
  const product = deal && deal.availableProductStock !== undefined
    ? { stock: deal.availableProductStock }
    : null;
  return {
    ...normalized,
    ...(product ? { availableProductStock: product.stock } : {})
  };
}

function listFlashDealRecords(db, options = {}) {
  const { deals } = ensureFlashDealCollections(db);
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  return deals.map((record) => normalizeFlashDealRecord(record, now));
}

function listPublicFlashDeals(db, options = {}) {
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const products = Array.isArray(db && db.products) ? db.products : [];
  const includeEnded = options.includeEnded === true;
  return ensureFlashDealCollections(db).deals
    .map((record) => normalizeFlashDealRecord(record, now))
    .filter((deal) => deal.active !== false && (includeEnded || deal.status !== "ended"))
    .map((deal) => {
      const product = products.find((entry) => String(entry && entry.id || "") === deal.productId) || null;
      return {
        ...publicFlashDealView(deal),
        productName: product ? String(product.name || deal.title) : deal.title,
        brand: product ? String(product.brand || "") : String(deal.subtitle || ""),
        category: product ? String(product.category || "") : "",
        image: deal.image || (product ? String(product.image || "") : ""),
        availableProductStock: product ? Math.max(0, Math.floor(Number(product.stock) || 0)) : 0
      };
    })
    .sort((left, right) => {
      const order = { live: 0, upcoming: 1, sold_out: 2, ended: 3 };
      return (order[left.status] ?? 9) - (order[right.status] ?? 9)
        || String(left.startsAt || "").localeCompare(String(right.startsAt || ""));
    });
}

function validateFlashDealPayload(db, input = {}, options = {}) {
  const existing = options.existing || null;
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const body = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const errors = [];
  const pick = (camel, snake, fallback) => {
    if (body[camel] !== undefined) return body[camel];
    if (snake && body[snake] !== undefined) return body[snake];
    return fallback;
  };

  const products = Array.isArray(db && db.products) ? db.products : [];
  const productId = String(pick("productId", "product_id", existing && existing.productId) || "").trim();
  const product = products.find((entry) => String(entry && entry.id || "") === productId) || null;
  if (!product) errors.push("Choose a valid ElectroMart catalogue product.");

  const title = String(pick("title", null, existing && existing.title) || (product && product.name) || "").trim().slice(0, 120);
  if (!title) errors.push("Flash deal title is required.");

  const startsAtRaw = pick("startsAt", "start_at", existing && existing.startsAt);
  const endsAtRaw = pick("endsAt", "end_at", existing && existing.endsAt);
  const startsAtMs = parseDateMs(startsAtRaw);
  const endsAtMs = parseDateMs(endsAtRaw);
  if (startsAtMs === null) errors.push("startsAt must be a valid ISO date.");
  if (endsAtMs === null) errors.push("endsAt must be a valid ISO date.");
  if (startsAtMs !== null && endsAtMs !== null) {
    if (endsAtMs <= startsAtMs) errors.push("endsAt must be after startsAt.");
    else if (endsAtMs - startsAtMs > MAX_DEAL_WINDOW_MS) errors.push("A flash deal window cannot exceed 30 days.");
    if (endsAtMs <= now && !(existing && existing.endsAt && parseDateMs(existing.endsAt) > now)) {
      errors.push("endsAt must be in the future.");
    }
  }

  const originalPrice = roundCurrency(Math.max(0, Number(product && product.price) || 0));
  const dealPriceRaw = pick("dealPrice", "deal_price", existing && existing.dealPrice);
  const dealPrice = roundCurrency(Number(dealPriceRaw));
  if (!Number.isFinite(dealPrice) || dealPrice <= 0) {
    errors.push("dealPrice must be a positive amount.");
  } else if (originalPrice > 0 && dealPrice >= originalPrice) {
    errors.push("dealPrice must be lower than the catalogue price.");
  }

  const claimed = existing ? Math.max(0, Math.floor(Number(existing.stockClaimed) || 0)) : 0;
  const stockRaw = pick("stockTotal", "stock_limit", existing && existing.stockTotal);
  const stockTotal = Math.floor(Number(stockRaw));
  const availableStock = product ? Math.max(0, Math.floor(Number(product.stock) || 0)) + claimed : 0;
  if (!Number.isFinite(stockTotal) || stockTotal < 1 || Math.floor(stockTotal) !== stockTotal) {
    errors.push("stockTotal must be a positive whole number.");
  } else if (stockTotal < claimed) {
    errors.push(`stockTotal cannot be lower than ${claimed} already claimed units.`);
  } else if (product && stockTotal > availableStock) {
    errors.push(`stockTotal cannot exceed the ${availableStock} units available in stock.`);
  }

  const perUserRaw = pick("perUserLimit", "per_user_limit", existing && existing.perUserLimit);
  const perUserLimit = Math.floor(Number(perUserRaw === undefined || perUserRaw === null || perUserRaw === "" ? 1 : perUserRaw));
  if (!Number.isFinite(perUserLimit) || perUserLimit < 1 || perUserLimit > MAX_PER_USER_LIMIT) {
    errors.push(`perUserLimit must be between 1 and ${MAX_PER_USER_LIMIT}.`);
  }

  const active = body.active === undefined ? (existing ? existing.active !== false : true) : body.active === true;
  if (body.active !== undefined && typeof body.active !== "boolean") {
    errors.push("active must be true or false.");
  }

  if (startsAtMs !== null && endsAtMs !== null && endsAtMs > startsAtMs && productId) {
    const others = ensureFlashDealCollections(db).deals
      .filter((entry) => entry && String(entry.id || "") !== String(existing && existing.id || "") && entry.active !== false)
      .map((entry) => normalizeFlashDealRecord(entry, now));
    const overlap = others.find((entry) =>
      entry.productId === productId
      && entry.startsAt && entry.endsAt
      && entry.status !== "ended"
      && parseDateMs(entry.startsAt) < endsAtMs
      && startsAtMs < parseDateMs(entry.endsAt)
    );
    if (overlap) {
      errors.push("This product already has an overlapping scheduled flash deal.");
    }
  }

  if (errors.length) {
    return { ok: false, status: 400, code: "INVALID_FLASH_DEAL", errors, message: errors[0] };
  }

  return {
    ok: true,
    record: {
      id: existing && existing.id ? String(existing.id) : `FD-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      productId,
      title,
      subtitle: String(pick("subtitle", null, existing && existing.subtitle) || "").trim().slice(0, 200),
      image: String(pick("image", null, existing && existing.image) || (product && product.image) || "").trim().slice(0, 500),
      dealPrice,
      originalPrice,
      startsAt: new Date(startsAtMs).toISOString(),
      endsAt: new Date(endsAtMs).toISOString(),
      stockTotal,
      stockClaimed: claimed,
      perUserLimit,
      active,
      createdAt: existing && existing.createdAt ? existing.createdAt : new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString()
    }
  };
}

function createFlashDealRecord(db, payload = {}, options = {}) {
  const collections = ensureFlashDealCollections(db);
  const validation = validateFlashDealPayload(db, payload, options);
  if (!validation.ok) return validation;
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const stored = { ...validation.record, createdAt: new Date(now).toISOString(), updatedAt: new Date(now).toISOString() };
  collections.deals.push(stored);
  return {
    ok: true,
    status: 201,
    deal: normalizeFlashDealRecord(stored, now)
  };
}

function updateFlashDealRecord(db, id, payload = {}, options = {}) {
  const collections = ensureFlashDealCollections(db);
  const target = String(id || "").trim();
  const index = collections.deals.findIndex((entry) => String(entry && entry.id || "") === target);
  if (index === -1) return { ok: false, status: 404, code: "FLASH_DEAL_NOT_FOUND", message: "Flash deal not found." };
  const existing = normalizeFlashDealRecord(collections.deals[index], options.now);
  const validation = validateFlashDealPayload(db, payload, { ...options, existing });
  if (!validation.ok) return validation;
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const stored = {
    ...validation.record,
    stockClaimed: existing.stockClaimed,
    createdAt: existing.createdAt || stored.createdAt,
    updatedAt: new Date(now).toISOString()
  };
  collections.deals[index] = stored;
  return { ok: true, status: 200, deal: normalizeFlashDealRecord(stored, now) };
}

function deleteFlashDealRecord(db, id) {
  const collections = ensureFlashDealCollections(db);
  const target = String(id || "").trim();
  const index = collections.deals.findIndex((entry) => String(entry && entry.id || "") === target);
  if (index === -1) return { ok: false, status: 404, code: "FLASH_DEAL_NOT_FOUND", message: "Flash deal not found." };
  const [removed] = collections.deals.splice(index, 1);
  return { ok: true, status: 200, deletedId: target, deal: normalizeFlashDealRecord(removed) };
}

function claimFlashDeal(db, id, params = {}) {
  const collections = ensureFlashDealCollections(db);
  const now = Number.isFinite(Number(params.now)) ? Number(params.now) : Date.now();
  const userId = String(params.userId || "").trim();
  const quantity = Math.floor(Number(params.quantity === undefined ? 1 : params.quantity));
  if (!userId) return { ok: false, status: 401, code: "AUTH_REQUIRED", message: "Sign in to claim a flash deal." };
  if (!Number.isFinite(quantity) || quantity < 1) {
    return { ok: false, status: 400, code: "INVALID_QUANTITY", message: "Quantity must be a positive whole number." };
  }
  const raw = collections.deals.find((entry) => String(entry && entry.id || "") === String(id || "").trim());
  if (!raw) return { ok: false, status: 404, code: "FLASH_DEAL_NOT_FOUND", message: "Flash deal not found." };
  const deal = normalizeFlashDealRecord(raw, now);
  if (deal.active === false) {
    return { ok: false, status: 409, code: "FLASH_DEAL_INACTIVE", message: "This flash deal is not active." };
  }
  if (deal.status === "upcoming") {
    return { ok: false, status: 409, code: "FLASH_DEAL_NOT_STARTED", message: "This flash deal has not started yet.", startsAt: deal.startsAt };
  }
  if (deal.status === "ended") {
    return { ok: false, status: 409, code: "FLASH_DEAL_ENDED", message: "This flash deal has ended.", endsAt: deal.endsAt };
  }
  if (deal.status === "sold_out" || deal.stockRemaining < quantity) {
    return { ok: false, status: 409, code: "FLASH_DEAL_SOLD_OUT", message: "This flash deal allocation is sold out.", stockRemaining: deal.stockRemaining };
  }
  const userClaimed = collections.claims
    .filter((claim) => claim && claim.dealId === deal.id && claim.userId === userId)
    .reduce((sum, claim) => sum + Math.max(0, Math.floor(Number(claim.quantity) || 0)), 0);
  if (userClaimed + quantity > deal.perUserLimit) {
    return { ok: false, status: 429, code: "FLASH_DEAL_LIMIT_REACHED", message: `Each customer can claim up to ${deal.perUserLimit} unit(s) of this flash deal.`, perUserLimit: deal.perUserLimit };
  }
  const product = (Array.isArray(db.products) ? db.products : [])
    .find((entry) => String(entry && entry.id || "") === deal.productId);
  if (!product) {
    return { ok: false, status: 404, code: "PRODUCT_NOT_FOUND", message: "The deal product is no longer available." };
  }
  const productStock = Math.max(0, Math.floor(Number(product.stock) || 0));
  if (productStock < quantity) {
    return { ok: false, status: 409, code: "OUT_OF_STOCK", message: "Insufficient product stock to claim this flash deal." };
  }
  raw.stockClaimed = Math.min(deal.stockTotal, deal.stockClaimed + quantity);
  raw.updatedAt = new Date(now).toISOString();
  product.stock = productStock - quantity;
  const claim = {
    id: `FDC-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    dealId: deal.id,
    productId: deal.productId,
    userId,
    quantity,
    claimedAt: new Date(now).toISOString()
  };
  collections.claims.push(claim);
  return {
    ok: true,
    status: 201,
    deal: normalizeFlashDealRecord(raw, now),
    productStock: product.stock,
    claim
  };
}

module.exports = {
  MAX_DEAL_WINDOW_MS,
  MAX_PER_USER_LIMIT,
  claimFlashDeal,
  createFlashDealRecord,
  deleteFlashDealRecord,
  ensureFlashDealCollections,
  listFlashDealRecords,
  listPublicFlashDeals,
  normalizeFlashDealRecord,
  publicFlashDealView,
  updateFlashDealRecord,
  validateFlashDealPayload
};
