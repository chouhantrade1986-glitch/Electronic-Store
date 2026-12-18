/* ==========================================================================
   ElectroMart — Phase 82 smart promo coupon engine
   --------------------------------------------------------------------------
   Every promo code is validated on the server. The browser may ask "what would
   this code give me?" and Seller Central may create or toggle codes, but the
   rupee amount that reaches an invoice is always recomputed here.

   A coupon record carries:

     code             A-Z, 0-9, "_" and "-" (3-24 characters)
     discountType     "percent" | "flat"   (legacy "shipping" codes still work)
     discountValue    percentage points or a flat INR amount
     minOrderAmount   cart subtotal required before the code unlocks
     maxDiscountCap   upper bound for percentage codes (null = no cap)
     expiresAt        ISO timestamp or null (never expires)
     usageLimit       maximum redemptions or null (unlimited)
     usedCount        redemptions recorded by orderRoutes
     active           Seller Central kill switch

   Rejection reasons are explicit so the storefront can explain the problem
   without leaking whether a code exists: invalid, inactive, expired, exhausted
   or below-minimum. The order route turns any rejected code into
   `400 INVALID_COUPON`, and priceIntegrity turns a client-altered discount into
   `400 PRICE_TAMPER_DETECTED`.
   ========================================================================== */
"use strict";

const INVALID_COUPON_CODE = "INVALID_COUPON";
const MIN_ORDER_COUPON_CODE = "COUPON_MIN_ORDER";
const MAX_COUPON_CODE_LENGTH = 24;
const COUPON_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,23}$/;
const ADMIN_DISCOUNT_TYPES = Object.freeze(["percent", "flat"]);
const ENGINE_DISCOUNT_TYPES = Object.freeze(["percent", "flat", "shipping"]);
const COUPON_MONEY_TOLERANCE = 0.01;

/* The eight launch offers keep their historical behaviour, now expressed as
   full coupon records so Seller Central can edit or disable them. */
const DEFAULT_COUPONS = Object.freeze([
  {
    code: "SAVE10",
    discountType: "percent",
    discountValue: 10,
    maxDiscountCap: 500,
    minOrderAmount: 500,
    label: "10% off up to Rs 500",
    category: "all",
    description: "Get 10% instant discount up to Rs 500 on all electronics orders above Rs 500."
  },
  {
    code: "FREESHIP",
    discountType: "shipping",
    discountValue: 19,
    maxDiscountCap: null,
    minOrderAmount: 0,
    label: "Free standard shipping",
    category: "all",
    description: "Enjoy zero shipping charges on your order with no minimum spend."
  },
  {
    code: "WELCOME250",
    discountType: "flat",
    discountValue: 250,
    maxDiscountCap: null,
    minOrderAmount: 2000,
    label: "Rs 250 off on orders above Rs 2,000",
    category: "all",
    description: "Flat Rs 250 discount on your purchase of Rs 2,000 or more."
  },
  {
    code: "ELECTRO500",
    discountType: "flat",
    discountValue: 500,
    maxDiscountCap: null,
    minOrderAmount: 5000,
    label: "Rs 500 off on orders above Rs 5,000",
    category: "all",
    description: "Mega savings: flat Rs 500 off on orders of Rs 5,000 and above."
  },
  {
    code: "AUDIO15",
    discountType: "percent",
    discountValue: 15,
    maxDiscountCap: 750,
    minOrderAmount: 1500,
    label: "15% off audio gear up to Rs 750",
    category: "audio",
    description: "Save 15% up to Rs 750 on premium headphones, earbuds, and speakers."
  },
  {
    code: "LAPTOP1000",
    discountType: "flat",
    discountValue: 1000,
    maxDiscountCap: null,
    minOrderAmount: 25000,
    label: "Rs 1,000 flat discount on laptops & computers",
    category: "laptops",
    description: "Flat Rs 1,000 discount on flagship laptops, desktops, and computing rigs."
  },
  {
    code: "TECH100",
    discountType: "flat",
    discountValue: 100,
    maxDiscountCap: null,
    minOrderAmount: 999,
    label: "Rs 100 off on tech accessories",
    category: "accessories",
    description: "Save Rs 100 on cables, chargers, cases, and tech peripherals above Rs 999."
  },
  {
    code: "PRIMEEXTRA",
    discountType: "flat",
    discountValue: 300,
    maxDiscountCap: null,
    minOrderAmount: 3500,
    label: "Extra Rs 300 off on orders above Rs 3,500",
    category: "all",
    description: "Special savings bonus: Rs 300 off on carts over Rs 3,500."
  }
]);

function roundCurrency(value) {
  return Number((Number(value || 0) + Number.EPSILON).toFixed(2));
}

function toMoney(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeCouponCode(value) {
  return String(value === null || value === undefined ? "" : value).trim().toUpperCase();
}

function isValidCouponCodeFormat(code) {
  const normalized = normalizeCouponCode(code);
  return normalized.length >= 3
    && normalized.length <= MAX_COUPON_CODE_LENGTH
    && COUPON_CODE_PATTERN.test(normalized);
}

function isCouponActive(coupon) {
  return Boolean(coupon) && coupon.active !== false;
}

function isCouponExpired(coupon, now = Date.now()) {
  if (!coupon || !coupon.expiresAt) return false;
  const expiresAt = Date.parse(coupon.expiresAt);
  if (!Number.isFinite(expiresAt)) return false;
  return expiresAt <= Number(now);
}

function isCouponExhausted(coupon) {
  if (!coupon) return false;
  const limit = Number(coupon.usageLimit);
  if (!Number.isFinite(limit) || limit <= 0) return false;
  return Number(coupon.usedCount || 0) >= limit;
}

/**
 * Normalises a stored or seeded coupon into the engine shape. Accepts the
 * legacy `type` / `value` / `minSubtotal` / `maxDiscount` field names so the
 * historical orderCommerce catalogue keeps working untouched.
 */
function normalizeCouponRecord(input = {}, options = {}) {
  const source = input && typeof input === "object" ? input : {};
  const code = normalizeCouponCode(source.code);
  const discountType = String(source.discountType || source.type || "flat").trim().toLowerCase();
  const discountValue = roundCurrency(Math.max(0, toMoney(source.discountValue !== undefined ? source.discountValue : source.value, 0)));
  const rawCap = source.maxDiscountCap !== undefined ? source.maxDiscountCap : source.maxDiscount;
  const maxDiscountCap = rawCap === null || rawCap === undefined || rawCap === ""
    ? null
    : roundCurrency(Math.max(0, toMoney(rawCap, 0)));
  const minOrderAmount = roundCurrency(Math.max(
    0,
    toMoney(source.minOrderAmount !== undefined ? source.minOrderAmount : source.minSubtotal, 0)
  ));
  const usageLimit = source.usageLimit === null || source.usageLimit === undefined || source.usageLimit === ""
    ? null
    : Math.max(1, Math.floor(toMoney(source.usageLimit, 1)));
  const expiresAt = source.expiresAt ? String(source.expiresAt) : null;

  return {
    id: String(source.id || code || "").trim(),
    code,
    discountType: ENGINE_DISCOUNT_TYPES.includes(discountType) ? discountType : "flat",
    discountValue,
    minOrderAmount,
    maxDiscountCap,
    expiresAt,
    usageLimit,
    usedCount: Math.max(0, Math.floor(toMoney(source.usedCount, 0))),
    active: source.active !== false,
    label: String(source.label || `${code} promo`).trim(),
    category: String(source.category || "all").trim().toLowerCase() || "all",
    description: String(source.description || source.label || `${code} promo code`).trim(),
    source: String(source.source || (options.source || "catalog")).trim(),
    createdAt: String(source.createdAt || "").trim() || null,
    updatedAt: String(source.updatedAt || "").trim() || null
  };
}

function getDefaultCoupons() {
  return DEFAULT_COUPONS.map((coupon) => normalizeCouponRecord({ ...coupon, source: "default" }));
}

/**
 * The coupon collection lives in `db.coupons` when Seller Central has created
 * or edited a code. Until then the seeded launch offers are served read-only,
 * so `backend/src/data/db.json` never needs to change.
 */
function listCouponRecords(db) {
  const stored = db && Array.isArray(db.coupons) ? db.coupons : [];
  if (!stored.length) {
    return getDefaultCoupons();
  }
  return stored.map((coupon) => normalizeCouponRecord(coupon, { source: "seller-central" }));
}

function findCouponRecord(db, code) {
  const normalized = normalizeCouponCode(code);
  if (!normalized) return null;
  return listCouponRecords(db).find((coupon) => coupon.code === normalized) || null;
}

function ensureCouponCollection(db) {
  if (!db || typeof db !== "object") return [];
  if (!Array.isArray(db.coupons)) {
    db.coupons = [];
  }
  return db.coupons;
}

/**
 * Seeds the persisted collection from the launch offers the first time Seller
 * Central edits anything, so usage counters survive restarts.
 */
function ensureSeededCouponCollection(db, now = new Date().toISOString()) {
  const collection = ensureCouponCollection(db);
  if (!collection.length) {
    getDefaultCoupons().forEach((coupon) => {
      collection.push({
        ...coupon,
        createdAt: now,
        updatedAt: now
      });
    });
  }
  return collection;
}

function computeCouponAmount(coupon, subtotal, shipping) {
  const safeSubtotal = roundCurrency(Math.max(0, toMoney(subtotal, 0)));
  const safeShipping = roundCurrency(Math.max(0, toMoney(shipping, 0)));
  if (!coupon) return 0;

  let amount = 0;
  if (coupon.discountType === "percent") {
    amount = safeSubtotal * (Number(coupon.discountValue || 0) / 100);
    if (coupon.maxDiscountCap !== null && coupon.maxDiscountCap !== undefined) {
      amount = Math.min(amount, Number(coupon.maxDiscountCap));
    }
  } else if (coupon.discountType === "shipping") {
    amount = Math.min(safeShipping, Number(coupon.discountValue || 0));
  } else {
    amount = Number(coupon.discountValue || 0);
  }

  // A discount can never exceed what the shopper is paying today.
  return roundCurrency(Math.max(0, Math.min(safeSubtotal + safeShipping, amount)));
}

function publicCouponView(coupon) {
  if (!coupon) return null;
  return {
    code: coupon.code,
    label: coupon.label,
    discountType: coupon.discountType,
    // Legacy aliases consumed by cart.js / checkout.js.
    type: coupon.discountType,
    discountValue: coupon.discountValue,
    value: coupon.discountValue,
    minOrderAmount: coupon.minOrderAmount,
    minSubtotal: coupon.minOrderAmount,
    maxDiscountCap: coupon.maxDiscountCap,
    maxDiscount: coupon.maxDiscountCap,
    category: coupon.category,
    description: coupon.description,
    expiresAt: coupon.expiresAt,
    usageLimit: coupon.usageLimit,
    usedCount: coupon.usedCount,
    active: coupon.active
  };
}

function rejection(reason, code, message, coupon, extra = {}) {
  return {
    ok: false,
    valid: false,
    code: normalizeCouponCode(code),
    amount: 0,
    discount: 0,
    reason,
    coupon: publicCouponView(coupon),
    message,
    ...extra
  };
}

/**
 * Pure evaluator: given a coupon record and the cart figures, decide whether it
 * applies and how much it is worth. Used by both the storefront validation
 * endpoint and order creation, so the two can never disagree.
 */
function evaluateCouponRecord(coupon, subtotal, shipping, options = {}) {
  const normalized = coupon ? coupon.code : normalizeCouponCode(options.code);
  const safeSubtotal = roundCurrency(Math.max(0, toMoney(subtotal, 0)));
  const safeShipping = roundCurrency(Math.max(0, toMoney(shipping, 0)));
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();

  if (!coupon) {
    return rejection("invalid", normalized, "This promo code is not valid on ElectroMart.", null, {
      subtotal: safeSubtotal,
      shipping: safeShipping,
      total: roundCurrency(safeSubtotal + safeShipping)
    });
  }

  if (!isCouponActive(coupon)) {
    return rejection("inactive", normalized, `${normalized} is no longer available.`, coupon, {
      subtotal: safeSubtotal,
      shipping: safeShipping,
      total: roundCurrency(safeSubtotal + safeShipping)
    });
  }

  if (isCouponExpired(coupon, now)) {
    return rejection("expired", normalized, `${normalized} expired on ${new Date(coupon.expiresAt).toISOString().slice(0, 10)}.`, coupon, {
      subtotal: safeSubtotal,
      shipping: safeShipping,
      total: roundCurrency(safeSubtotal + safeShipping)
    });
  }

  if (isCouponExhausted(coupon)) {
    return rejection("exhausted", normalized, `${normalized} has reached its redemption limit.`, coupon, {
      subtotal: safeSubtotal,
      shipping: safeShipping,
      total: roundCurrency(safeSubtotal + safeShipping)
    });
  }

  if (safeSubtotal < Number(coupon.minOrderAmount || 0)) {
    const remaining = roundCurrency(Number(coupon.minOrderAmount || 0) - safeSubtotal);
    return rejection(
      "min_order",
      normalized,
      `Add Rs ${remaining.toFixed(2)} more to use ${normalized}.`,
      coupon,
      {
        subtotal: safeSubtotal,
        shipping: safeShipping,
        total: roundCurrency(safeSubtotal + safeShipping),
        remainingAmount: remaining,
        minOrderAmount: Number(coupon.minOrderAmount || 0)
      }
    );
  }

  const amount = computeCouponAmount(coupon, safeSubtotal, safeShipping);
  return {
    ok: true,
    valid: true,
    code: normalized,
    amount,
    discount: amount,
    reason: "applied",
    coupon: publicCouponView(coupon),
    message: `${normalized} applied: ${coupon.label}`,
    subtotal: safeSubtotal,
    shipping: safeShipping,
    total: roundCurrency(Math.max(0, safeSubtotal + safeShipping - amount))
  };
}

function evaluateCouponAgainstList(code, subtotal, shipping, coupons, options = {}) {
  const normalized = normalizeCouponCode(code);
  if (!normalized) {
    return {
      ok: false,
      valid: false,
      code: "",
      amount: 0,
      discount: 0,
      reason: "empty",
      coupon: null,
      message: "",
      subtotal: roundCurrency(toMoney(subtotal, 0)),
      shipping: roundCurrency(toMoney(shipping, 0)),
      total: roundCurrency(toMoney(subtotal, 0) + toMoney(shipping, 0))
    };
  }
  const list = Array.isArray(coupons) ? coupons.map((coupon) => normalizeCouponRecord(coupon)) : [];
  const coupon = list.find((entry) => entry.code === normalized) || null;
  return evaluateCouponRecord(coupon, subtotal, shipping, { ...options, code: normalized });
}

function validateCouponForCart(db, params = {}) {
  const code = normalizeCouponCode(params.code);
  const subtotal = Math.max(0, toMoney(params.subtotal, 0));
  const shipping = Math.max(0, toMoney(params.shipping, 0));
  if (!code) {
    return {
      ok: false,
      status: 400,
      errorCode: INVALID_COUPON_CODE,
      code: "",
      reason: "empty",
      message: "Enter a promo code to continue.",
      valid: false,
      discount: 0,
      amount: 0,
      subtotal: roundCurrency(subtotal),
      shipping: roundCurrency(shipping),
      total: roundCurrency(subtotal + shipping),
      coupon: null
    };
  }

  const result = evaluateCouponAgainstList(code, subtotal, shipping, listCouponRecords(db), params);
  if (result.valid) {
    return { ...result, status: 200, errorCode: "" };
  }
  if (result.reason === "min_order") {
    return { ...result, status: 400, errorCode: MIN_ORDER_COUPON_CODE };
  }
  return { ...result, status: 400, errorCode: INVALID_COUPON_CODE };
}

function validateCouponPayload(payload = {}, options = {}) {
  const partial = options.partial === true;
  const body = payload && typeof payload === "object" ? payload : {};
  const errors = [];
  const record = {};

  const hasCode = Object.prototype.hasOwnProperty.call(body, "code");
  if (!partial || hasCode) {
    const code = normalizeCouponCode(body.code);
    if (!code) {
      errors.push("Promo code is required.");
    } else if (!isValidCouponCodeFormat(code)) {
      errors.push("Promo code must be 3-24 characters using A-Z, 0-9, '_' or '-'.");
    } else {
      record.code = code;
    }
  }

  const rawType = body.discountType !== undefined ? body.discountType : body.type;
  if (!partial || rawType !== undefined) {
    const discountType = String(rawType || "").trim().toLowerCase();
    if (!ADMIN_DISCOUNT_TYPES.includes(discountType)) {
      errors.push("Discount type must be either 'percent' or 'flat'.");
    } else {
      record.discountType = discountType;
    }
  }

  const rawValue = body.discountValue !== undefined ? body.discountValue : body.value;
  if (!partial || rawValue !== undefined) {
    const discountValue = Number(rawValue);
    if (!Number.isFinite(discountValue) || discountValue <= 0) {
      errors.push("Discount value must be a positive number.");
    } else if ((record.discountType || String(rawType || "").toLowerCase()) === "percent" && discountValue > 100) {
      errors.push("Percentage discounts cannot exceed 100%.");
    } else {
      record.discountValue = roundCurrency(discountValue);
    }
  }

  if (!partial || body.minOrderAmount !== undefined || body.minSubtotal !== undefined) {
    const minOrderAmount = Number(body.minOrderAmount !== undefined ? body.minOrderAmount : body.minSubtotal || 0);
    if (!Number.isFinite(minOrderAmount) || minOrderAmount < 0) {
      errors.push("Minimum order amount must be zero or more.");
    } else {
      record.minOrderAmount = roundCurrency(minOrderAmount);
    }
  }

  if (!partial || body.maxDiscountCap !== undefined || body.maxDiscount !== undefined) {
    const rawCap = body.maxDiscountCap !== undefined ? body.maxDiscountCap : body.maxDiscount;
    if (rawCap === null || rawCap === undefined || rawCap === "") {
      record.maxDiscountCap = null;
    } else {
      const cap = Number(rawCap);
      if (!Number.isFinite(cap) || cap <= 0) {
        errors.push("Maximum discount cap must be a positive amount or empty.");
      } else {
        record.maxDiscountCap = roundCurrency(cap);
      }
    }
  }

  if (!partial || body.expiresAt !== undefined) {
    if (body.expiresAt === null || body.expiresAt === undefined || body.expiresAt === "") {
      record.expiresAt = null;
    } else {
      const parsed = Date.parse(String(body.expiresAt));
      if (!Number.isFinite(parsed)) {
        errors.push("Expiry must be a valid date.");
      } else {
        record.expiresAt = new Date(parsed).toISOString();
      }
    }
  }

  if (!partial || body.usageLimit !== undefined) {
    if (body.usageLimit === null || body.usageLimit === undefined || body.usageLimit === "") {
      record.usageLimit = null;
    } else {
      const limit = Number(body.usageLimit);
      if (!Number.isFinite(limit) || limit < 1) {
        errors.push("Usage limit must be a positive whole number or empty.");
      } else {
        record.usageLimit = Math.floor(limit);
      }
    }
  }

  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") {
      errors.push("Active must be true or false.");
    } else {
      record.active = body.active;
    }
  }

  if (body.label !== undefined) {
    const label = String(body.label || "").trim();
    if (label.length > 120) {
      errors.push("Label must be 120 characters or fewer.");
    } else {
      record.label = label;
    }
  }

  if (body.description !== undefined) {
    const description = String(body.description || "").trim();
    if (description.length > 280) {
      errors.push("Description must be 280 characters or fewer.");
    } else {
      record.description = description;
    }
  }

  if (body.category !== undefined) {
    record.category = String(body.category || "all").trim().toLowerCase() || "all";
  }

  return { ok: errors.length === 0, errors, record };
}

function createCouponRecord(db, payload = {}, options = {}) {
  const validation = validateCouponPayload(payload, { partial: false });
  if (!validation.ok) {
    return { ok: false, status: 400, errors: validation.errors, message: validation.errors[0] };
  }

  const existing = findCouponRecord(db, validation.record.code);
  if (existing) {
    return {
      ok: false,
      status: 409,
      code: "COUPON_EXISTS",
      message: `${validation.record.code} already exists. Edit the existing promo instead.`
    };
  }

  const now = String(options.now || new Date().toISOString());
  const collection = ensureSeededCouponCollection(db, now);
  const record = normalizeCouponRecord({
    ...validation.record,
    usedCount: 0,
    active: validation.record.active !== false,
    source: "seller-central",
    createdAt: now,
    updatedAt: now
  }, { source: "seller-central" });

  collection.push(record);
  return { ok: true, status: 201, coupon: publicCouponView(record), record };
}

function updateCouponRecord(db, codeOrId, patch = {}, options = {}) {
  const target = normalizeCouponCode(codeOrId);
  if (!target) {
    return { ok: false, status: 400, message: "A promo code is required." };
  }
  const collection = ensureSeededCouponCollection(db, String(options.now || new Date().toISOString()));
  const index = collection.findIndex((coupon) => {
    const record = normalizeCouponRecord(coupon);
    return record.code === target || String(record.id) === String(codeOrId);
  });
  if (index === -1) {
    return { ok: false, status: 404, code: "COUPON_NOT_FOUND", message: `${target} was not found.` };
  }

  const current = normalizeCouponRecord(collection[index]);
  const validation = validateCouponPayload(patch, { partial: true });
  if (!validation.ok) {
    return { ok: false, status: 400, errors: validation.errors, message: validation.errors[0] };
  }

  const next = normalizeCouponRecord({
    ...current,
    ...validation.record,
    code: current.code,
    usedCount: current.usedCount,
    updatedAt: String(options.now || new Date().toISOString())
  }, { source: current.source || "seller-central" });
  collection[index] = next;
  return { ok: true, status: 200, coupon: publicCouponView(next), record: next };
}

function deleteCouponRecord(db, codeOrId, options = {}) {
  const target = normalizeCouponCode(codeOrId);
  if (!target) {
    return { ok: false, status: 400, code: "INVALID_COUPON", message: "A promo code is required." };
  }
  const collection = ensureSeededCouponCollection(db, String(options.now || new Date().toISOString()));
  const index = collection.findIndex((coupon) => {
    const record = normalizeCouponRecord(coupon);
    return record.code === target || String(record.id) === String(codeOrId);
  });
  if (index === -1) {
    return { ok: false, status: 404, code: "COUPON_NOT_FOUND", message: `${target} was not found.` };
  }
  const [removed] = collection.splice(index, 1);
  const record = normalizeCouponRecord(removed);
  return {
    ok: true,
    status: 200,
    deletedCode: record.code,
    coupon: publicCouponView(record),
    record
  };
}

function consumeCouponUsage(db, code, meta = {}) {
  const normalized = normalizeCouponCode(code);
  if (!normalized) return { ok: false, reason: "empty" };
  const collection = ensureSeededCouponCollection(db);
  const index = collection.findIndex((coupon) => normalizeCouponCode(coupon.code) === normalized);
  if (index === -1) return { ok: false, reason: "invalid" };

  const record = normalizeCouponRecord(collection[index]);
  if (isCouponExhausted(record) || !isCouponActive(record) || isCouponExpired(record)) {
    return { ok: false, reason: "unavailable" };
  }

  const at = String(meta.at || new Date().toISOString());
  collection[index] = {
    ...collection[index],
    usedCount: Number(record.usedCount || 0) + 1,
    updatedAt: at,
    ...(meta.orderId ? { lastOrderId: String(meta.orderId) } : {})
  };
  return { ok: true, usedCount: collection[index].usedCount, coupon: publicCouponView(collection[index]) };
}

function listPublicCoupons(db) {
  return listCouponRecords(db)
    .filter((coupon) => isCouponActive(coupon) && !isCouponExpired(coupon) && !isCouponExhausted(coupon))
    .map((coupon) => publicCouponView(coupon));
}

function couponAmountsDiffer(clientValue, serverValue) {
  return Math.abs(Number(clientValue) - Number(serverValue)) > COUPON_MONEY_TOLERANCE;
}

module.exports = {
  ADMIN_DISCOUNT_TYPES,
  COUPON_CODE_PATTERN,
  COUPON_MONEY_TOLERANCE,
  DEFAULT_COUPONS,
  ENGINE_DISCOUNT_TYPES,
  INVALID_COUPON_CODE,
  MAX_COUPON_CODE_LENGTH,
  MIN_ORDER_COUPON_CODE,
  computeCouponAmount,
  consumeCouponUsage,
  couponAmountsDiffer,
  createCouponRecord,
  deleteCouponRecord,
  ensureCouponCollection,
  ensureSeededCouponCollection,
  evaluateCouponAgainstList,
  evaluateCouponRecord,
  findCouponRecord,
  getDefaultCoupons,
  isCouponActive,
  isCouponExhausted,
  isCouponExpired,
  isValidCouponCodeFormat,
  listCouponRecords,
  listPublicCoupons,
  normalizeCouponCode,
  normalizeCouponRecord,
  publicCouponView,
  roundCurrency,
  updateCouponRecord,
  validateCouponForCart,
  validateCouponPayload
};
