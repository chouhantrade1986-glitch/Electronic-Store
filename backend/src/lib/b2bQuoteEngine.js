/* ==========================================================================
   ElectroMart - Phase 110 Pan-India B2B bulk quote & RFQ negotiation engine
   --------------------------------------------------------------------------
   Server-authoritative request-for-quote records live in `db.b2bRfqs`.
   Buyers submit catalog-backed or custom hardware requests, ElectroMart
   admins issue GST-aware quotes, and both sides negotiate with a complete
   timeline until the buyer accepts or cancels. Every amount is INR and the
   pricing is always recomputed on the server from validated line items.
   ========================================================================== */
"use strict";

const { randomBytes } = require("crypto");
const {
  GST_STATE_CODES,
  isValidGstinFormat
} = require("./gstinVerification");
const {
  INDIAN_STATES,
  normalizeStateName
} = require("./gstInvoice");

const CURRENCY = "INR";
const SELLER_STATE = "Delhi";
const MIN_QUANTITY = 5;
const MAX_QUANTITY = 100000;
const MAX_ITEMS = 50;
const MAX_QUOTE_VALID_DAYS = 60;
const DEFAULT_QUOTE_VALID_DAYS = 7;
const MAX_NEGOTIATION_ENTRIES = 100;
const MAX_QUOTE_HISTORY = 50;
const MAX_FOLLOW_UP_HISTORY = 50;

const VOLUME_DISCOUNT_TIERS = Object.freeze([
  Object.freeze({ id: "tier-100", label: "Enterprise 100+ Units (15% Off)", minQuantity: 100, discountRate: 0.15, discountPercent: 15 }),
  Object.freeze({ id: "tier-50", label: "Corporate 50+ Units (12% Off)", minQuantity: 50, discountRate: 0.12, discountPercent: 12 }),
  Object.freeze({ id: "tier-25", label: "Business 25+ Units (8% Off)", minQuantity: 25, discountRate: 0.08, discountPercent: 8 }),
  Object.freeze({ id: "tier-10", label: "Starter Bulk 10+ Units (5% Off)", minQuantity: 10, discountRate: 0.05, discountPercent: 5 }),
  Object.freeze({ id: "tier-1", label: "Standard Wholesale (0% Off)", minQuantity: 1, discountRate: 0, discountPercent: 0 })
]);

const ACTIVE_RFQ_STATUSES = new Set(["submitted", "quoted", "negotiating"]);
const FINAL_RFQ_STATUSES = new Set(["accepted", "rejected", "cancelled", "expired"]);
const RFQ_FOLLOW_UP_STATUSES = Object.freeze([
  "pending_review",
  "awaiting_buyer",
  "follow_up_scheduled",
  "buyer_requested",
  "escalated",
  "expired_renewal_needed",
  "closed_won",
  "closed_lost"
]);
const BUYER_ALLOWED_FOLLOW_UP_STATUSES = new Set(["buyer_requested", "follow_up_scheduled"]);
const ADMIN_ALLOWED_FOLLOW_UP_STATUSES = new Set([
  "pending_review",
  "awaiting_buyer",
  "follow_up_scheduled",
  "escalated",
  "expired_renewal_needed"
]);

function roundCurrency(value) {
  return Number((Number(value || 0) + Number.EPSILON).toFixed(2));
}

function formatINR(value) {
  const numeric = roundCurrency(Math.max(0, Number(value) || 0));
  const wholeAmount = Math.abs(numeric - Math.round(numeric)) < 1e-9;
  const fixed = wholeAmount ? numeric.toFixed(0) : numeric.toFixed(2);
  const parts = fixed.split(".");
  const whole = parts[0];
  const lastThree = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest
    ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${lastThree}`
    : lastThree;
  return `₹${grouped}${parts[1] ? `.${parts[1]}` : ""}`;
}

function normalizeText(value, maxLength = 500) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, maxLength);
}

function normalizeGstin(value) {
  return normalizeText(value, 15).toUpperCase().replace(/\s+/g, "");
}

function normalizeEmail(value) {
  return normalizeText(value, 254).toLowerCase();
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isPhone(value) {
  const compact = normalizeText(value, 24).replace(/[\s()-]/g, "");
  return /^(\+?91)?[6-9]\d{9}$/.test(compact);
}

function normalizeGstRate(value, fallback = 0.18) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  const rate = parsed > 1 ? parsed / 100 : parsed;
  return Math.min(0.28, Math.max(0, Math.round(rate * 10000) / 10000));
}

function normalizeState(value) {
  const raw = normalizeText(value, 80);
  if (!raw) return "";
  if (/^\d{2}$/.test(raw)) return GST_STATE_CODES[raw] || "";
  const named = INDIAN_STATES.find((state) => state.toLowerCase() === raw.toLowerCase())
    || INDIAN_STATES.find((state) => raw.toLowerCase().startsWith(state.toLowerCase()));
  return normalizeStateName(named || raw);
}

function statesMatch(left, right) {
  return normalizeState(left).toLowerCase() === normalizeState(right).toLowerCase();
}

function parseDateMs(value) {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : null;
}

function resolveBulkTier(quantity) {
  const qty = Math.floor(Number(quantity) || 0);
  if (!Number.isFinite(qty) || qty <= 0) {
    return VOLUME_DISCOUNT_TIERS[VOLUME_DISCOUNT_TIERS.length - 1];
  }
  return VOLUME_DISCOUNT_TIERS.find((entry) => qty >= entry.minQuantity)
    || VOLUME_DISCOUNT_TIERS[VOLUME_DISCOUNT_TIERS.length - 1];
}

function volumeDiscountRate(quantity) {
  return resolveBulkTier(quantity).discountRate;
}

function defaultFollowUpStatusFor(status) {
  const normalized = String(status || "").trim().toLowerCase();
  if (normalized === "quoted") return "awaiting_buyer";
  if (normalized === "negotiating") return "follow_up_scheduled";
  if (normalized === "accepted") return "closed_won";
  if (normalized === "rejected" || normalized === "cancelled") return "closed_lost";
  if (normalized === "expired") return "expired_renewal_needed";
  return "pending_review";
}

function ensureB2bCollections(db) {
  if (!db || typeof db !== "object") {
    return { rfqs: [], itcProfiles: [], itcClaims: [] };
  }
  if (!Array.isArray(db.b2bRfqs)) db.b2bRfqs = [];
  if (!Array.isArray(db.itcProfiles)) db.itcProfiles = [];
  if (!Array.isArray(db.itcClaims)) db.itcClaims = [];
  return { rfqs: db.b2bRfqs, itcProfiles: db.itcProfiles, itcClaims: db.itcClaims };
}

function resolveCatalogProduct(db, productId) {
  const key = normalizeText(productId, 120);
  if (!key) return null;
  const products = Array.isArray(db && db.products) ? db.products : [];
  const lower = key.toLowerCase();
  return products.find((product) => {
    if (!product || typeof product !== "object") return false;
    const id = String(product.id || "").toLowerCase();
    const sku = String(product.sku || "").toLowerCase();
    return id === lower || (sku && sku === lower);
  }) || null;
}

function normalizeRfqItem(db, rawItem) {
  const source = rawItem && typeof rawItem === "object" ? rawItem : {};
  const quantity = Number(source.quantity !== undefined ? source.quantity : source.qty);
  if (!Number.isInteger(quantity) || quantity < MIN_QUANTITY || quantity > MAX_QUANTITY) {
    return { ok: false, error: `Each item quantity must be an integer between ${MIN_QUANTITY} and ${MAX_QUANTITY}.` };
  }
  const productId = normalizeText(source.productId || source.id, 120);
  const catalogProduct = productId ? resolveCatalogProduct(db, productId) : null;
  if (productId && !catalogProduct) {
    const explicitName = normalizeText(source.name || source.productName, 180);
    if (!explicitName) {
      return { ok: false, error: `Unknown catalog product ${productId}.` };
    }
    return {
      ok: true,
      item: {
        productId: "",
        name: explicitName,
        category: normalizeText(source.category, 80) || "Custom B2B Hardware",
        brand: "ElectroMart",
        quantity,
        unitPrice: 0,
        gstRate: normalizeGstRate(source.gstRate, 0.18),
        hsnCode: normalizeText(source.hsnCode, 16) || "",
        catalogBacked: false
      }
    };
  }

  if (!catalogProduct) {
    const name = normalizeText(source.name || source.productName || source.category, 180);
    if (!name) {
      return { ok: false, error: "Each RFQ item needs a productId or hardware name." };
    }
    return {
      ok: true,
      item: {
        productId: "",
        name,
        category: normalizeText(source.category, 80) || "Custom B2B Hardware",
        brand: "ElectroMart",
        quantity,
        unitPrice: 0,
        gstRate: normalizeGstRate(source.gstRate, 0.18),
        hsnCode: normalizeText(source.hsnCode, 16) || "",
        catalogBacked: false
      }
    };
  }

  return {
    ok: true,
    item: {
      productId: String(catalogProduct.id),
      name: normalizeText(catalogProduct.name || source.name, 180) || "ElectroMart Product",
      category: normalizeText(catalogProduct.category, 80),
      brand: normalizeText(catalogProduct.brand, 80) || "ElectroMart",
      quantity,
      unitPrice: roundCurrency(Math.max(0, Number(catalogProduct.price) || 0)),
      gstRate: normalizeGstRate(catalogProduct.gstRate, 0.18),
      hsnCode: normalizeText(catalogProduct.hsnCode, 16) || "",
      catalogBacked: true
    }
  };
}

function normalizeRfqItems(db, rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > MAX_ITEMS) {
    return { ok: false, error: `RFQ must contain between 1 and ${MAX_ITEMS} line items.` };
  }
  const items = [];
  for (const rawItem of rawItems) {
    const parsed = normalizeRfqItem(db, rawItem);
    if (!parsed.ok) return parsed;
    const existing = parsed.item.productId
      ? items.find((entry) => entry.productId && entry.productId === parsed.item.productId)
      : null;
    if (existing) {
      existing.quantity += parsed.item.quantity;
      if (existing.quantity > MAX_QUANTITY) {
        return { ok: false, error: `Combined quantity for ${existing.name} exceeds ${MAX_QUANTITY}.` };
      }
    } else {
      items.push(parsed.item);
    }
  }
  return { ok: true, items };
}

function validateCreateRfqPayload(db, payload = {}) {
  const source = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const errors = [];
  const companyName = normalizeText(source.companyName || source.company, 160);
  const contactName = normalizeText(source.contactName || source.name, 120);
  const contactEmail = normalizeEmail(source.contactEmail || source.email);
  const contactPhone = normalizeText(source.contactPhone || source.phone, 24);
  const gstin = normalizeGstin(source.gstin);
  const deliveryCity = normalizeText(source.deliveryCity || source.city, 100);
  const rawState = source.deliveryState || source.state;
  const deliveryState = /^\d{2}$/.test(String(rawState || "").trim())
    ? (GST_STATE_CODES[String(rawState).trim()] || "")
    : normalizeState(rawState);
  const notes = normalizeText(source.notes || source.message, 2000);

  if (companyName.length < 2) errors.push("companyName is required.");
  if (contactName.length < 2) errors.push("contactName is required.");
  if (!isEmail(contactEmail)) errors.push("A valid contactEmail is required.");
  if (!isPhone(contactPhone)) errors.push("A valid Indian contactPhone is required.");
  if (!isValidGstinFormat(gstin)) errors.push("A valid 15-character GSTIN is required.");
  if (deliveryCity.length < 2) errors.push("deliveryCity is required.");
  if (!deliveryState) errors.push("deliveryState is required.");

  const itemResult = normalizeRfqItems(db, source.items);
  if (!itemResult.ok) errors.push(itemResult.error);

  if (errors.length) {
    return { ok: false, status: 400, code: "INVALID_RFQ_PAYLOAD", errors, message: errors[0] };
  }
  return {
    ok: true,
    data: {
      companyName,
      contactName,
      contactEmail,
      contactPhone,
      gstin,
      deliveryCity,
      deliveryState,
      notes,
      items: itemResult.items
    }
  };
}

function computeQuoteTotals(input = {}) {
  const source = input && typeof input === "object" ? input : {};
  const deliveryState = normalizeState(source.deliveryState || source.state) || "";
  const sellerState = normalizeState(source.sellerState) || SELLER_STATE;
  const intraState = statesMatch(deliveryState || sellerState, sellerState);
  const rawItems = Array.isArray(source.items) ? source.items : [];

  const lines = rawItems.map((rawItem, index) => {
    const item = rawItem && typeof rawItem === "object" ? rawItem : {};
    const quantity = Math.max(1, Math.floor(Number(item.quantity) || 0));
    const unitPrice = roundCurrency(Math.max(0, Number(item.unitPrice) || 0));
    const lineTotal = roundCurrency(unitPrice * quantity);
    const gstRate = normalizeGstRate(item.gstRate, 0.18);
    return {
      productId: normalizeText(item.productId, 120),
      name: normalizeText(item.name, 180) || `Item ${index + 1}`,
      category: normalizeText(item.category, 80),
      quantity,
      unitPrice,
      lineTotal,
      taxableValue: lineTotal,
      discountAmount: 0,
      gstRate,
      hsnCode: normalizeText(item.hsnCode, 16),
      cgst: 0,
      sgst: 0,
      igst: 0,
      total: lineTotal
    };
  });

  const subtotal = roundCurrency(lines.reduce((sum, line) => sum + line.lineTotal, 0));
  const totalQuantity = lines.reduce((sum, line) => sum + line.quantity, 0);
  const resolvedTier = lines.length ? resolveBulkTier(totalQuantity) : resolveBulkTier(0);
  let discountAmount = 0;
  let discountSource = "none";
  if (source.discountPercent !== undefined && source.discountPercent !== null && source.discountPercent !== "") {
    const pct = Number(source.discountPercent);
    if (Number.isFinite(pct) && pct >= 0 && pct <= 90) {
      discountAmount = roundCurrency(subtotal * (pct / 100));
      discountSource = pct > 0 ? "percent" : "none";
    }
  } else if (source.discountAmount !== undefined && source.discountAmount !== null && source.discountAmount !== "") {
    const requested = Number(source.discountAmount);
    if (Number.isFinite(requested) && requested >= 0) {
      discountAmount = roundCurrency(Math.min(subtotal, requested));
      discountSource = discountAmount > 0 ? "amount" : "none";
    }
  } else if (source.applyBulkTier === true || source.pricingMode === "bulk_tier") {
    discountAmount = roundCurrency(subtotal * resolvedTier.discountRate);
    discountSource = discountAmount > 0 ? "bulk_tier" : "none";
  }
  discountAmount = roundCurrency(Math.max(0, Math.min(subtotal, discountAmount)));

  let remainingDiscount = discountAmount;
  lines.forEach((line, index) => {
    const isLast = index === lines.length - 1;
    const share = subtotal > 0
      ? (isLast ? remainingDiscount : roundCurrency(Math.min(line.lineTotal, (discountAmount * line.lineTotal) / subtotal)))
      : 0;
    line.discountAmount = roundCurrency(share);
    line.taxableValue = roundCurrency(Math.max(0, line.lineTotal - share));
    line.netUnitPrice = line.quantity > 0 ? roundCurrency(line.taxableValue / line.quantity) : line.unitPrice;
    remainingDiscount = roundCurrency(Math.max(0, remainingDiscount - share));
  });

  let cgst = 0;
  let sgst = 0;
  let igst = 0;
  lines.forEach((line) => {
    const lineTax = roundCurrency(line.taxableValue * line.gstRate);
    if (intraState) {
      line.cgst = roundCurrency(lineTax / 2);
      line.sgst = roundCurrency(lineTax - line.cgst);
      line.igst = 0;
      cgst = roundCurrency(cgst + line.cgst);
      sgst = roundCurrency(sgst + line.sgst);
    } else {
      line.cgst = 0;
      line.sgst = 0;
      line.igst = lineTax;
      igst = roundCurrency(igst + line.igst);
    }
    line.total = roundCurrency(line.taxableValue + line.cgst + line.sgst + line.igst);
  });

  const taxableValue = roundCurrency(lines.reduce((sum, line) => sum + line.taxableValue, 0));
  const gstAmount = roundCurrency(cgst + sgst + igst);
  const total = roundCurrency(taxableValue + gstAmount);
  const gstin = normalizeGstin(source.gstin);
  const itcEligible = isValidGstinFormat(gstin);

  return {
    currency: CURRENCY,
    supplyType: intraState ? "intra_state" : "inter_state",
    sellerState,
    placeOfSupply: deliveryState || sellerState,
    items: lines,
    totalQuantity,
    subtotal,
    discountAmount,
    discountSource,
    taxableValue,
    cgst,
    sgst,
    igst,
    gstAmount,
    total,
    subtotalFormatted: formatINR(subtotal),
    discountAmountFormatted: formatINR(discountAmount),
    taxableValueFormatted: formatINR(taxableValue),
    gstAmountFormatted: formatINR(gstAmount),
    totalFormatted: formatINR(total),
    itcEligible,
    volumeDiscountRate: resolvedTier.discountRate,
    bulkTier: {
      id: resolvedTier.id,
      label: resolvedTier.label,
      minQuantity: resolvedTier.minQuantity,
      totalQuantity,
      discountRate: resolvedTier.discountRate,
      discountPercent: resolvedTier.discountPercent,
      suggestedDiscountAmount: roundCurrency(subtotal * resolvedTier.discountRate),
      applied: discountSource === "bulk_tier"
    }
  };
}

function estimateBulkQuote(db, payload = {}) {
  const source = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const rawItems = Array.isArray(source.items) ? source.items : [];
  if (!rawItems.length || rawItems.length > MAX_ITEMS) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_BULK_ESTIMATE",
      message: `Provide between 1 and ${MAX_ITEMS} items for a bulk pricing estimate.`
    };
  }
  const resolvedItems = [];
  for (const rawItem of rawItems) {
    const item = rawItem && typeof rawItem === "object" ? rawItem : {};
    const quantity = Number(item.quantity !== undefined ? item.quantity : item.qty);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_BULK_ESTIMATE",
        message: `Each estimate quantity must be an integer between 1 and ${MAX_QUANTITY}.`
      };
    }
    const productId = normalizeText(item.productId || item.id, 120);
    const catalogProduct = productId ? resolveCatalogProduct(db, productId) : null;
    const rawUnitPrice = item.unitPrice !== undefined ? item.unitPrice : item.price;
    const unitPrice = catalogProduct
      ? roundCurrency(Math.max(0, Number(catalogProduct.price) || 0))
      : roundCurrency(Math.max(0, Number(rawUnitPrice) || 0));
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_BULK_ESTIMATE",
        message: "Provide a valid catalog productId or positive unitPrice."
      };
    }
    resolvedItems.push({
      productId: catalogProduct ? String(catalogProduct.id) : productId,
      name: normalizeText((catalogProduct && catalogProduct.name) || item.name, 180) || "ElectroMart Product",
      category: normalizeText((catalogProduct && catalogProduct.category) || item.category, 80),
      quantity,
      unitPrice,
      gstRate: normalizeGstRate(catalogProduct ? catalogProduct.gstRate : item.gstRate, 0.18),
      hsnCode: normalizeText((catalogProduct && catalogProduct.hsnCode) || item.hsnCode, 16)
    });
  }
  const rawState = source.deliveryState || source.state || SELLER_STATE;
  const deliveryState = normalizeState(rawState) || SELLER_STATE;
  const estimate = computeQuoteTotals({
    items: resolvedItems,
    deliveryState,
    sellerState: source.sellerState || SELLER_STATE,
    gstin: source.gstin,
    discountPercent: source.discountPercent,
    discountAmount: source.discountAmount,
    applyBulkTier: source.applyBulkTier !== false
  });
  return { ok: true, status: 200, estimate };
}

function validateQuotePayload(db, rfq, payload = {}, now = Date.now()) {
  const source = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const errors = [];
  const requestedItems = Array.isArray(source.items) && source.items.length ? source.items : rfq.items;
  if (!Array.isArray(requestedItems) || requestedItems.length === 0 || requestedItems.length > MAX_ITEMS) {
    errors.push("Quote must contain valid line items.");
  }

  const items = [];
  for (const rawItem of Array.isArray(requestedItems) ? requestedItems : []) {
    const item = rawItem && typeof rawItem === "object" ? rawItem : {};
    const product = normalizeText(item.productId, 120) ? resolveCatalogProduct(db, item.productId) : null;
    const quantity = Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      errors.push("Quote item quantity must be a positive integer within limits.");
      continue;
    }
    const rawUnitPrice = item.unitPrice !== undefined ? item.unitPrice : item.price;
    const unitPrice = Number(rawUnitPrice !== undefined ? rawUnitPrice : (product && product.price));
    if (!Number.isFinite(unitPrice) || unitPrice <= 0 || unitPrice > 10000000) {
      errors.push(`Quote item ${normalizeText(item.name || item.productId, 80) || "item"} needs a valid unitPrice.`);
      continue;
    }
    const gstRate = normalizeGstRate(
      item.gstRate !== undefined ? item.gstRate : (product && product.gstRate),
      0.18
    );
    items.push({
      productId: product ? String(product.id) : normalizeText(item.productId, 120),
      name: normalizeText(item.name || (product && product.name), 180) || "ElectroMart Product",
      category: normalizeText(item.category || (product && product.category), 80),
      quantity,
      unitPrice: roundCurrency(unitPrice),
      gstRate,
      hsnCode: normalizeText(item.hsnCode || (product && product.hsnCode), 16)
    });
  }

  let validUntilMs = now + DEFAULT_QUOTE_VALID_DAYS * 24 * 60 * 60 * 1000;
  if (source.validUntil !== undefined && source.validUntil !== null && source.validUntil !== "") {
    const parsed = parseDateMs(source.validUntil);
    if (parsed === null || parsed <= now) {
      errors.push("validUntil must be a future ISO date.");
    } else if (parsed > now + MAX_QUOTE_VALID_DAYS * 24 * 60 * 60 * 1000) {
      errors.push(`validUntil cannot be more than ${MAX_QUOTE_VALID_DAYS} days ahead.`);
    } else {
      validUntilMs = parsed;
    }
  }

  let discountAmount = source.discountAmount;
  if (source.discountPercent !== undefined && source.discountPercent !== null && source.discountPercent !== "") {
    const pct = Number(source.discountPercent);
    if (!Number.isFinite(pct) || pct < 0 || pct > 90) {
      errors.push("discountPercent must be between 0 and 90.");
    }
  } else if (discountAmount !== undefined && discountAmount !== null && discountAmount !== "") {
    const amount = Number(discountAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      errors.push("discountAmount must be zero or positive.");
    }
  }

  const paymentTerms = normalizeText(source.paymentTerms, 500) || "50% advance, 50% on dispatch";
  const deliveryTerms = normalizeText(source.deliveryTerms, 500) || "Ex-works Delhi; freight quoted separately";
  const notes = normalizeText(source.notes, 2000);

  if (errors.length) {
    return { ok: false, status: 400, code: "INVALID_QUOTE_PAYLOAD", errors, message: errors[0] };
  }

  const totals = computeQuoteTotals({
    items,
    deliveryState: rfq.deliveryState,
    gstin: rfq.gstin,
    discountAmount,
    discountPercent: source.discountPercent,
    applyBulkTier: Boolean(source.applyBulkTier),
    pricingMode: normalizeText(source.pricingMode, 32),
    sellerState: source.sellerState || SELLER_STATE
  });

  return {
    ok: true,
    data: {
      calc: totals,
      validUntil: new Date(validUntilMs).toISOString(),
      paymentTerms,
      deliveryTerms,
      notes
    }
  };
}

function appendNegotiationEntry(rfq, entry, now = Date.now()) {
  if (!Array.isArray(rfq.negotiation)) rfq.negotiation = [];
  rfq.negotiation.push({
    id: `NEG-${randomBytes(4).toString("hex").toUpperCase()}`,
    actorRole: entry.actorRole,
    actorId: entry.actorId || "",
    actorName: entry.actorName || "",
    action: entry.action,
    message: normalizeText(entry.message, 1000),
    proposedTotal: entry.proposedTotal !== undefined && Number.isFinite(Number(entry.proposedTotal))
      ? roundCurrency(Number(entry.proposedTotal))
      : null,
    quoteVersion: entry.quoteVersion !== undefined ? entry.quoteVersion : null,
    createdAt: new Date(now).toISOString()
  });
  if (rfq.negotiation.length > MAX_NEGOTIATION_ENTRIES) {
    rfq.negotiation = rfq.negotiation.slice(-MAX_NEGOTIATION_ENTRIES);
  }
}

function publicRfqView(record, options = {}) {
  if (!record || typeof record !== "object") return null;
  const clone = JSON.parse(JSON.stringify(record));
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  if (ACTIVE_RFQ_STATUSES.has(clone.status)
    && clone.currentQuote
    && clone.currentQuote.validUntil
    && parseDateMs(clone.currentQuote.validUntil) !== null
    && parseDateMs(clone.currentQuote.validUntil) < now) {
    clone.status = "expired";
    clone.followUpStatus = "expired_renewal_needed";
    clone.updatedAt = new Date(now).toISOString();
  }
  clone.followUpStatus = clone.followUpStatus && RFQ_FOLLOW_UP_STATUSES.includes(clone.followUpStatus)
    ? clone.followUpStatus
    : defaultFollowUpStatusFor(clone.status);
  if (!Array.isArray(clone.followUpHistory)) clone.followUpHistory = [];
  if (clone.nextFollowUpAt === undefined) clone.nextFollowUpAt = null;
  clone.followUpCount = clone.followUpHistory.length;
  clone.expired = clone.status === "expired";
  clone.currency = CURRENCY;
  return clone;
}

function createRfqRecord(db, payload, user, options = {}) {
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const validation = validateCreateRfqPayload(db, payload);
  if (!validation.ok) return validation;
  const collections = ensureB2bCollections(db);
  const record = {
    id: `EM-RFQ-${randomBytes(6).toString("hex").toUpperCase()}`,
    userId: String(user && user.id || ""),
    userName: normalizeText(user && user.name, 120),
    userEmail: normalizeEmail(user && user.email),
    ...validation.data,
    status: "submitted",
    followUpStatus: "pending_review",
    nextFollowUpAt: null,
    followUpHistory: [],
    currentQuote: null,
    quoteHistory: [],
    negotiation: [],
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
    acceptedAt: null,
    cancelledAt: null
  };
  appendNegotiationEntry(record, {
    actorRole: "buyer",
    actorId: record.userId,
    actorName: record.contactName,
    action: "submitted",
    message: "RFQ submitted for ElectroMart Enterprise quotation."
  }, now);
  collections.rfqs.push(record);
  return { ok: true, status: 201, rfq: publicRfqView(record, { now }) };
}

function buildQuoteForRfq(db, rfq, payload, actor, options = {}) {
  if (!rfq || typeof rfq !== "object") {
    return { ok: false, status: 404, code: "RFQ_NOT_FOUND", message: "RFQ not found." };
  }
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  if (["accepted", "rejected", "cancelled"].includes(rfq.status)) {
    return { ok: false, status: 409, code: "RFQ_NOT_EDITABLE", message: "This RFQ is closed and cannot receive a fresh quote." };
  }
  const validation = validateQuotePayload(db, rfq, payload, now);
  if (!validation.ok) return validation;
  const data = validation.data;
  const version = (rfq.currentQuote && Number(rfq.currentQuote.version) || 0) + 1;
  const quote = {
    quoteId: `EM-QT-${randomBytes(6).toString("hex").toUpperCase()}`,
    version,
    currency: CURRENCY,
    ...data.calc,
    validUntil: data.validUntil,
    paymentTerms: data.paymentTerms,
    deliveryTerms: data.deliveryTerms,
    notes: data.notes,
    createdBy: String(actor && actor.id || ""),
    createdByName: normalizeText(actor && actor.name, 120),
    createdAt: new Date(now).toISOString()
  };
  if (!Array.isArray(rfq.quoteHistory)) rfq.quoteHistory = [];
  rfq.quoteHistory.push(quote);
  if (rfq.quoteHistory.length > MAX_QUOTE_HISTORY) {
    rfq.quoteHistory = rfq.quoteHistory.slice(-MAX_QUOTE_HISTORY);
  }
  rfq.currentQuote = quote;
  rfq.status = "quoted";
  rfq.followUpStatus = "awaiting_buyer";
  rfq.nextFollowUpAt = data.validUntil;
  rfq.updatedAt = new Date(now).toISOString();
  rfq.expiredAt = null;
  appendNegotiationEntry(rfq, {
    actorRole: "admin",
    actorId: String(actor && actor.id || ""),
    actorName: normalizeText(actor && actor.name, 120) || "ElectroMart Enterprise Desk",
    action: "quote",
    message: data.notes || `ElectroMart quote v${version} issued for ${formatINR(quote.total)}.`,
    proposedTotal: quote.total,
    quoteVersion: version
  }, now);
  return { ok: true, status: 201, rfq: publicRfqView(rfq, { now }), quote };
}

function counterRfqByBuyer(rfq, payload, user, options = {}) {
  if (!rfq || typeof rfq !== "object") {
    return { ok: false, status: 404, code: "RFQ_NOT_FOUND", message: "RFQ not found." };
  }
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const body = payload && typeof payload === "object" ? payload : {};
  const message = normalizeText(body.message || body.notes, 1000);
  const proposedRaw = body.proposedTotal !== undefined ? body.proposedTotal : body.targetTotal;
  const proposedTotal = proposedRaw !== undefined && proposedRaw !== null && proposedRaw !== ""
    ? Number(proposedRaw)
    : null;
  if (!message && proposedTotal === null) {
    return { ok: false, status: 400, code: "INVALID_NEGOTIATION", message: "Share a counter-offer total or a note for ElectroMart." };
  }
  if (proposedTotal !== null && (!Number.isFinite(proposedTotal) || proposedTotal <= 0 || proposedTotal > 1000000000)) {
    return { ok: false, status: 400, code: "INVALID_NEGOTIATION", message: "Counter-offer total must be a positive amount." };
  }
  const display = publicRfqView(rfq, { now });
  if (display.status === "expired") {
    rfq.status = "expired";
    rfq.followUpStatus = "expired_renewal_needed";
    rfq.expiredAt = rfq.expiredAt || new Date(now).toISOString();
    rfq.updatedAt = new Date(now).toISOString();
    return { ok: false, status: 409, code: "QUOTE_EXPIRED", message: "This quote has expired. Request a follow-up for a fresh ElectroMart quote." };
  }
  if (!["quoted", "negotiating"].includes(display.status)) {
    return { ok: false, status: 409, code: "RFQ_NOT_NEGOTIABLE", message: "Only quoted RFQs can be negotiated." };
  }
  rfq.status = "negotiating";
  rfq.followUpStatus = "follow_up_scheduled";
  rfq.updatedAt = new Date(now).toISOString();
  appendNegotiationEntry(rfq, {
    actorRole: "buyer",
    actorId: String(user && user.id || rfq.userId || ""),
    actorName: normalizeText(user && user.name, 120) || rfq.contactName,
    action: "counter",
    message,
    proposedTotal,
    quoteVersion: rfq.currentQuote ? rfq.currentQuote.version : null
  }, now);
  return { ok: true, status: 200, rfq: publicRfqView(rfq, { now }) };
}

function negotiateRfqByAdmin(db, rfq, payload, actor, options = {}) {
  if (!rfq || typeof rfq !== "object") {
    return { ok: false, status: 404, code: "RFQ_NOT_FOUND", message: "RFQ not found." };
  }
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const body = payload && typeof payload === "object" ? payload : {};
  if (body.quote && typeof body.quote === "object") {
    return buildQuoteForRfq(db, rfq, body.quote, actor, { now });
  }
  if (Array.isArray(body.items) && body.items.length) {
    return buildQuoteForRfq(db, rfq, body, actor, { now });
  }
  const message = normalizeText(body.message || body.notes, 1000);
  const proposedRaw = body.proposedTotal !== undefined ? body.proposedTotal : body.revisedTotal;
  const proposedTotal = proposedRaw !== undefined && proposedRaw !== null && proposedRaw !== ""
    ? Number(proposedRaw)
    : null;
  if (!message && proposedTotal === null) {
    return { ok: false, status: 400, code: "INVALID_NEGOTIATION", message: "Enter a negotiation note or revised total." };
  }
  if (proposedTotal !== null && (!Number.isFinite(proposedTotal) || proposedTotal <= 0 || proposedTotal > 1000000000)) {
    return { ok: false, status: 400, code: "INVALID_NEGOTIATION", message: "Revised total must be a positive amount." };
  }
  if (["accepted", "rejected", "cancelled"].includes(rfq.status)) {
    return { ok: false, status: 409, code: "RFQ_NOT_NEGOTIABLE", message: "This RFQ is already closed." };
  }
  rfq.status = "negotiating";
  rfq.followUpStatus = body.followUpStatus && ADMIN_ALLOWED_FOLLOW_UP_STATUSES.has(String(body.followUpStatus).trim().toLowerCase())
    ? String(body.followUpStatus).trim().toLowerCase()
    : "awaiting_buyer";
  rfq.updatedAt = new Date(now).toISOString();
  appendNegotiationEntry(rfq, {
    actorRole: "admin",
    actorId: String(actor && actor.id || ""),
    actorName: normalizeText(actor && actor.name, 120) || "ElectroMart Enterprise Desk",
    action: "counter",
    message,
    proposedTotal,
    quoteVersion: rfq.currentQuote ? rfq.currentQuote.version : null
  }, now);
  return { ok: true, status: 200, rfq: publicRfqView(rfq, { now }) };
}

function acceptRfqQuote(rfq, user, options = {}) {
  if (!rfq || typeof rfq !== "object") {
    return { ok: false, status: 404, code: "RFQ_NOT_FOUND", message: "RFQ not found." };
  }
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const view = publicRfqView(rfq, { now });
  if (view.status === "expired") {
    rfq.status = "expired";
    rfq.followUpStatus = "expired_renewal_needed";
    rfq.expiredAt = rfq.expiredAt || new Date(now).toISOString();
    rfq.updatedAt = new Date(now).toISOString();
    return { ok: false, status: 409, code: "QUOTE_EXPIRED", message: "This quote has expired. Ask ElectroMart for a revised quote." };
  }
  if (!["quoted", "negotiating"].includes(rfq.status) || !rfq.currentQuote) {
    return { ok: false, status: 409, code: "RFQ_NOT_ACCEPTABLE", message: "There is no active quote to accept." };
  }
  rfq.status = "accepted";
  rfq.followUpStatus = "closed_won";
  rfq.nextFollowUpAt = null;
  rfq.acceptedAt = new Date(now).toISOString();
  rfq.updatedAt = new Date(now).toISOString();
  appendNegotiationEntry(rfq, {
    actorRole: "buyer",
    actorId: String(user && user.id || rfq.userId || ""),
    actorName: normalizeText(user && user.name, 120) || rfq.contactName,
    action: "accept",
    message: "Buyer accepted the ElectroMart quote.",
    proposedTotal: rfq.currentQuote.total,
    quoteVersion: rfq.currentQuote.version
  }, now);
  return { ok: true, status: 200, rfq: publicRfqView(rfq, { now }) };
}

function cancelRfqByBuyer(rfq, user, payload, options = {}) {
  if (!rfq || typeof rfq !== "object") {
    return { ok: false, status: 404, code: "RFQ_NOT_FOUND", message: "RFQ not found." };
  }
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  if (["accepted", "rejected", "cancelled"].includes(rfq.status)) {
    return { ok: false, status: 409, code: "RFQ_NOT_CANCELLABLE", message: "This RFQ can no longer be cancelled." };
  }
  const body = payload && typeof payload === "object" ? payload : {};
  rfq.status = "cancelled";
  rfq.followUpStatus = "closed_lost";
  rfq.nextFollowUpAt = null;
  rfq.cancelledAt = new Date(now).toISOString();
  rfq.updatedAt = new Date(now).toISOString();
  appendNegotiationEntry(rfq, {
    actorRole: "buyer",
    actorId: String(user && user.id || rfq.userId || ""),
    actorName: normalizeText(user && user.name, 120) || rfq.contactName,
    action: "cancel",
    message: normalizeText(body.message || "Buyer cancelled the RFQ.", 1000)
  }, now);
  return { ok: true, status: 200, rfq: publicRfqView(rfq, { now }) };
}

function rejectRfqByAdmin(rfq, payload, actor, options = {}) {
  if (!rfq || typeof rfq !== "object") {
    return { ok: false, status: 404, code: "RFQ_NOT_FOUND", message: "RFQ not found." };
  }
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  if (["accepted", "rejected", "cancelled"].includes(rfq.status)) {
    return { ok: false, status: 409, code: "RFQ_ALREADY_CLOSED", message: "This RFQ is already closed." };
  }
  const body = payload && typeof payload === "object" ? payload : {};
  rfq.status = "rejected";
  rfq.followUpStatus = "closed_lost";
  rfq.nextFollowUpAt = null;
  rfq.updatedAt = new Date(now).toISOString();
  appendNegotiationEntry(rfq, {
    actorRole: "admin",
    actorId: String(actor && actor.id || ""),
    actorName: normalizeText(actor && actor.name, 120) || "ElectroMart Enterprise Desk",
    action: "reject",
    message: normalizeText(body.message || body.reason || "ElectroMart closed this quote request.", 1000)
  }, now);
  return { ok: true, status: 200, rfq: publicRfqView(rfq, { now }) };
}

function updateRfqFollowUp(rfq, payload, actor, options = {}) {
  if (!rfq || typeof rfq !== "object") {
    return { ok: false, status: 404, code: "RFQ_NOT_FOUND", message: "RFQ not found." };
  }
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const display = publicRfqView(rfq, { now });
  if (["accepted", "rejected", "cancelled"].includes(display.status)) {
    return {
      ok: false,
      status: 409,
      code: "RFQ_CLOSED_FOLLOW_UP_LOCKED",
      message: "Closed RFQs cannot be updated for follow-up."
    };
  }
  const isAdmin = Boolean(actor && actor.role === "admin");
  const body = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const defaultTarget = isAdmin ? "follow_up_scheduled" : "buyer_requested";
  const rawStatus = normalizeText(body.followUpStatus || body.status || defaultTarget, 48).toLowerCase();
  const allowedSet = isAdmin ? ADMIN_ALLOWED_FOLLOW_UP_STATUSES : BUYER_ALLOWED_FOLLOW_UP_STATUSES;
  if (!allowedSet.has(rawStatus)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_FOLLOW_UP_STATUS",
      message: `Unsupported follow-up status "${rawStatus}".`
    };
  }

  let nextFollowUpAt = rfq.nextFollowUpAt || null;
  if (body.nextFollowUpAt !== undefined) {
    if (body.nextFollowUpAt === null || body.nextFollowUpAt === "") {
      nextFollowUpAt = null;
    } else {
      const parsed = parseDateMs(body.nextFollowUpAt);
      if (parsed === null || parsed <= now || parsed > now + MAX_QUOTE_VALID_DAYS * 24 * 60 * 60 * 1000) {
        return {
          ok: false,
          status: 400,
          code: "INVALID_FOLLOW_UP_PAYLOAD",
          message: `nextFollowUpAt must be a future ISO date within ${MAX_QUOTE_VALID_DAYS} days.`
        };
      }
      nextFollowUpAt = new Date(parsed).toISOString();
    }
  }

  const note = normalizeText(body.note || body.message, 1000);
  if (!note && !body.nextFollowUpAt && rawStatus === (rfq.followUpStatus || "")) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_FOLLOW_UP_PAYLOAD",
      message: "Provide a follow-up status, date or note."
    };
  }

  if (display.status === "expired") {
    rfq.status = "expired";
    rfq.expiredAt = rfq.expiredAt || new Date(now).toISOString();
  }
  rfq.followUpStatus = rawStatus;
  rfq.nextFollowUpAt = nextFollowUpAt;
  rfq.updatedAt = new Date(now).toISOString();
  if (!Array.isArray(rfq.followUpHistory)) rfq.followUpHistory = [];
  const iso = new Date(now).toISOString();
  const actorRole = isAdmin ? "admin" : "buyer";
  const actorName = normalizeText(actor && actor.name, 120)
    || (isAdmin ? "ElectroMart Enterprise Desk" : rfq.contactName);
  const entry = {
    id: `FUP-${randomBytes(4).toString("hex").toUpperCase()}`,
    actorRole,
    actorId: String(actor && actor.id || ""),
    actorName,
    followUpStatus: rawStatus,
    nextFollowUpAt,
    note: note || `Follow-up status set to ${rawStatus}.`,
    createdAt: iso
  };
  rfq.followUpHistory.push(entry);
  if (rfq.followUpHistory.length > MAX_FOLLOW_UP_HISTORY) {
    rfq.followUpHistory = rfq.followUpHistory.slice(-MAX_FOLLOW_UP_HISTORY);
  }
  appendNegotiationEntry(rfq, {
    actorRole,
    actorId: entry.actorId,
    actorName: entry.actorName,
    action: "follow_up",
    message: entry.note,
    quoteVersion: rfq.currentQuote ? rfq.currentQuote.version : null
  }, now);

  return { ok: true, status: 200, rfq: publicRfqView(rfq, { now }), followUp: entry };
}

function findRfqRecord(db, id) {
  const key = normalizeText(id, 120);
  if (!key) return null;
  const { rfqs } = ensureB2bCollections(db);
  return rfqs.find((rfq) => rfq && String(rfq.id) === key) || null;
}

function listRfqRecords(db, user, options = {}) {
  const { rfqs } = ensureB2bCollections(db);
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const isAdmin = Boolean(user && user.role === "admin");
  const filterStatus = normalizeText(options.status, 40).toLowerCase();
  const filterFollowUp = normalizeText(options.followUpStatus, 48).toLowerCase();
  return rfqs
    .filter((rfq) => isAdmin || (rfq && rfq.userId === String(user && user.id || "")))
    .map((rfq) => publicRfqView(rfq, { now }))
    .filter((view) => {
      if (filterStatus && String(view.status || "").toLowerCase() !== filterStatus) return false;
      if (filterFollowUp && String(view.followUpStatus || "").toLowerCase() !== filterFollowUp) return false;
      return true;
    })
    .sort((left, right) => new Date(right.updatedAt || right.createdAt).getTime() - new Date(left.updatedAt || left.createdAt).getTime());
}

function canAccessRfq(user, rfq) {
  if (!user || !rfq) return false;
  if (user.role === "admin") return true;
  return String(rfq.userId || "") === String(user.id || "");
}

module.exports = {
  ACTIVE_RFQ_STATUSES,
  ADMIN_ALLOWED_FOLLOW_UP_STATUSES,
  BUYER_ALLOWED_FOLLOW_UP_STATUSES,
  CURRENCY,
  DEFAULT_QUOTE_VALID_DAYS,
  FINAL_RFQ_STATUSES,
  MAX_FOLLOW_UP_HISTORY,
  MAX_ITEMS,
  MAX_QUANTITY,
  MAX_QUOTE_VALID_DAYS,
  MIN_QUANTITY,
  RFQ_FOLLOW_UP_STATUSES,
  SELLER_STATE,
  VOLUME_DISCOUNT_TIERS,
  acceptRfqQuote,
  buildQuoteForRfq,
  canAccessRfq,
  cancelRfqByBuyer,
  computeQuoteTotals,
  counterRfqByBuyer,
  createRfqRecord,
  defaultFollowUpStatusFor,
  ensureB2bCollections,
  estimateBulkQuote,
  findRfqRecord,
  formatINR,
  listRfqRecords,
  negotiateRfqByAdmin,
  normalizeGstin,
  normalizeGstRate,
  normalizeState,
  publicRfqView,
  rejectRfqByAdmin,
  resolveBulkTier,
  updateRfqFollowUp,
  validateCreateRfqPayload,
  validateQuotePayload,
  volumeDiscountRate
};
