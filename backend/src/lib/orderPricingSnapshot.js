/* ==========================================================================
   ElectroMart - Phase 132 canonical GST pricing snapshot
   --------------------------------------------------------------------------
   One pure, paise-precise accounting engine shared by order creation,
   GST invoices, refund credit notes and legacy backfill tooling.

   Accounting model (all amounts are integer paise):
     gross lines
       - non-shipping coupon (proportionally across lines)  -> GST base
       = GST base per line
       + per-line GST at HSN/rate (CGST+SGST intra-state, IGST inter-state)
       - loyalty / ElectroMart Coins / exchange discounts
         (post-tax payment discounts allocated across lines)
       = line taxable value
     sum(line taxable) + net shipping + GST === grand total

   Shipping coupons reduce only the shipping charge and never reduce GST.
   The snapshot is frozen with a SHA-256 hash so every downstream document
   (invoice, credit note, GSTR export) can prove it was not rewritten.
   ========================================================================== */
"use strict";

const crypto = require("crypto");

const SNAPSHOT_SCHEMA_VERSION = "132.1";
const TAX_POLICY_VERSION = "GST-IN-2026.1";
const SNAPSHOT_CURRENCY = "INR";
const SELLER_STATE = "Delhi";
const DEFAULT_GST_RATE_PERCENT = 18;
const PROTECTION_SAC_CODE = "998714";

const INDIAN_STATES = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry"
];

const INDIAN_STATE_CODES = Object.freeze({
  "andhra pradesh": "37",
  "arunachal pradesh": "12",
  assam: "18",
  bihar: "10",
  chhattisgarh: "22",
  goa: "30",
  gujarat: "24",
  haryana: "06",
  "himachal pradesh": "02",
  jharkhand: "20",
  karnataka: "29",
  kerala: "32",
  "madhya pradesh": "23",
  maharashtra: "27",
  manipur: "14",
  meghalaya: "17",
  mizoram: "15",
  nagaland: "13",
  odisha: "21",
  punjab: "03",
  rajasthan: "08",
  sikkim: "11",
  "tamil nadu": "33",
  telangana: "36",
  tripura: "16",
  "uttar pradesh": "09",
  uttarakhand: "05",
  "west bengal": "19",
  delhi: "07",
  chandigarh: "04",
  puducherry: "34",
  "jammu and kashmir": "01",
  ladakh: "38",
  "andaman and nicobar islands": "35",
  lakshadweep: "31",
  "dadra and nagar haveli and daman and diu": "26"
});

const GSTIN_FORMAT = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

function toPaise(value) {
  if (value === null || value === undefined || value === "") {
    return 0;
  }
  const amount = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
  if (!Number.isFinite(amount)) {
    return 0;
  }
  const scaled = amount * 100;
  return scaled >= 0
    ? Math.round(scaled + Number.EPSILON)
    : Math.round(scaled - Number.EPSILON);
}

function fromPaise(paise) {
  const value = Number(paise);
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value) / 100;
}

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function safeNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeStateName(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }
  const match = INDIAN_STATES.find((state) => state.toLowerCase() === raw.toLowerCase());
  if (match) {
    return match;
  }
  const prefix = INDIAN_STATES.find((state) => raw.toLowerCase().startsWith(state.toLowerCase()));
  return prefix || raw;
}

function stateCodeFor(stateName) {
  const normalized = normalizeStateName(stateName);
  if (!normalized) {
    return "";
  }
  if (normalized.toLowerCase() === SELLER_STATE.toLowerCase()) {
    return "07";
  }
  return INDIAN_STATE_CODES[normalized.toLowerCase()] || "";
}

function normalizeAddressText(address) {
  if (!address) {
    return "";
  }
  if (typeof address === "string") {
    return address;
  }
  if (typeof address === "object") {
    return [
      address.addressLine || address.address || "",
      address.city || "",
      address.state || "",
      address.pincode || address.pinCode || ""
    ].filter(Boolean).join(", ");
  }
  return String(address);
}

function extractStateName(address) {
  if (address && typeof address === "object") {
    const explicit = String(address.state || address.stateName || "").trim();
    if (explicit) {
      return normalizeStateName(explicit);
    }
  }
  const text = normalizeAddressText(address);
  if (!text) {
    return "";
  }
  const candidates = [...INDIAN_STATES].sort((left, right) => right.length - left.length);
  for (const state of candidates) {
    const pattern = new RegExp(`(^|[,\\s])${escapeRegExp(state)}($|[,\\s0-9])`, "i");
    if (pattern.test(text)) {
      return state;
    }
  }
  const segments = text.split(",").map((part) => part.trim()).filter(Boolean);
  if (segments.length >= 2) {
    const candidate = segments[segments.length - 2].replace(/\b\d{5,6}\b/g, "").trim();
    if (candidate) {
      return normalizeStateName(candidate);
    }
  }
  return "";
}

function resolveGstRatePercent(item, product) {
  const candidates = [
    item && item.gstRate,
    item && item.gstPercent,
    product && product.gstRate
  ];
  for (const candidate of candidates) {
    const value = Number(candidate);
    if (!Number.isFinite(value) || value <= 0) {
      continue;
    }
    return value <= 1 ? round2(value * 100) : round2(value);
  }
  return DEFAULT_GST_RATE_PERCENT;
}

function resolveHsnCode({ item, product, isProtectionPlan } = {}) {
  const source = item || {};
  const catalog = product || {};
  if (isProtectionPlan) {
    return String(
      source.sacCode
      || (source.protectionPlan && source.protectionPlan.sacCode)
      || source.hsnSac
      || source.hsnCode
      || PROTECTION_SAC_CODE
    ).trim() || PROTECTION_SAC_CODE;
  }
  const direct = String(source.hsnCode || source.hsnSac || catalog.hsnCode || "").trim();
  if (direct) {
    return direct;
  }
  const haystack = [
    catalog.category,
    source.category,
    source.name,
    catalog.name
  ].filter(Boolean).join(" ").toLowerCase();
  if (/mobile|smartphone|cellphone|cellular|feature phone/.test(haystack)) {
    return "8517";
  }
  if (/laptop|notebook|computer|desktop|tablet|macbook|chromebook/.test(haystack)) {
    return "8471";
  }
  return "8517";
}

function isProtectionPlanItem(item) {
  if (!item || typeof item !== "object") {
    return false;
  }
  const productId = String(item.productId || item.id || "");
  return item.isProtectionPlan === true
    || Boolean(item.protectionPlan === true)
    || productId.startsWith("protection:");
}

function canonicalize(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => canonicalize(entry));
  }
  if (value && typeof value === "object") {
    const sorted = {};
    Object.keys(value).sort().forEach((key) => {
      if (value[key] !== undefined) {
        sorted[key] = canonicalize(value[key]);
      }
    });
    return sorted;
  }
  return value;
}

function canonicalJson(value) {
  return JSON.stringify(canonicalize(value));
}

function computeSnapshotHash(snapshot) {
  const source = snapshot && typeof snapshot === "object" ? snapshot : {};
  const withoutHash = { ...source };
  delete withoutHash.snapshotHash;
  delete withoutHash.creditNoteHash;
  return crypto.createHash("sha256").update(canonicalJson(withoutHash)).digest("hex");
}

function verifySnapshotHash(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || typeof snapshot.snapshotHash !== "string") {
    return false;
  }
  return snapshot.snapshotHash === computeSnapshotHash(snapshot);
}

function deepFreeze(value) {
  if (!value || typeof value !== "object" || Object.isFrozen(value)) {
    return value;
  }
  Object.keys(value).forEach((key) => deepFreeze(value[key]));
  return Object.freeze(value);
}

function allocateProportionally(totalPaise, weights, caps) {
  const lines = Array.isArray(weights) ? weights : [];
  const result = lines.map(() => 0);
  const total = Math.max(0, Math.round(safeNumber(totalPaise, 0)));
  if (!lines.length || total <= 0) {
    return result;
  }
  const safeCaps = lines.map((_, index) => {
    if (Array.isArray(caps) && caps[index] !== undefined) {
      return Math.max(0, Math.round(safeNumber(caps[index], 0)));
    }
    return Number.MAX_SAFE_INTEGER;
  });
  const totalWeight = lines.reduce((sum, weight) => sum + Math.max(0, safeNumber(weight, 0)), 0);
  if (totalWeight <= 0) {
    let remaining = total;
    lines.forEach((_, index) => {
      const share = Math.min(safeCaps[index], remaining);
      result[index] = share;
      remaining -= share;
    });
    return result;
  }
  let allocated = 0;
  lines.forEach((weight, index) => {
    const isLast = index === lines.length - 1;
    const rawShare = isLast ? total - allocated : Math.round((total * Math.max(0, safeNumber(weight, 0))) / totalWeight);
    const share = Math.max(0, Math.min(safeCaps[index], Math.min(rawShare, total - allocated)));
    result[index] = share;
    allocated += share;
  });
  // Distribute any rounding residue where capacity remains.
  if (allocated < total) {
    let remaining = total - allocated;
    for (let index = lines.length - 1; index >= 0 && remaining > 0; index -= 1) {
      const capacity = safeCaps[index] - result[index];
      if (capacity > 0) {
        const add = Math.min(capacity, remaining);
        result[index] += add;
        remaining -= add;
      }
    }
  }
  return result;
}

function normalizeCouponSplit(order, grossShippingPaise) {
  const source = order && typeof order === "object" ? order : {};
  const hasExplicitShipping = source.shippingCouponDiscount !== undefined && source.shippingCouponDiscount !== null;
  const hasExplicitCoupon = source.couponDiscount !== undefined && source.couponDiscount !== null;
  if (hasExplicitCoupon || hasExplicitShipping) {
    const coupon = Math.max(0, toPaise(source.couponDiscount !== undefined ? source.couponDiscount : Math.max(0, toPaise(source.discount) - toPaise(source.shippingCouponDiscount))));
    const shippingCoupon = Math.max(0, toPaise(source.shippingCouponDiscount !== undefined ? source.shippingCouponDiscount : Math.max(0, toPaise(source.discount) - coupon)));
    return {
      couponPaise: coupon,
      shippingCouponPaise: Math.min(shippingCoupon, grossShippingPaise)
    };
  }
  const declaredDiscount = Math.max(0, toPaise(source.discount));
  const couponCode = String(source.couponCode || "").toUpperCase();
  const codes = Array.isArray(source.couponCodes)
    ? source.couponCodes.map((code) => String(code || "").toUpperCase())
    : couponCode.split(",").map((code) => code.trim()).filter(Boolean);
  const hasFreeShipping = codes.includes("FREESHIP") || couponCode.includes("FREESHIP");
  if (hasFreeShipping && declaredDiscount > 0) {
    const breakdown = Array.isArray(source.couponBreakdown) ? source.couponBreakdown : [];
    const shippingEntry = breakdown.find((entry) => String(entry && entry.code || "").toUpperCase() === "FREESHIP");
    const shippingComponent = shippingEntry
      ? Math.min(toPaise(shippingEntry.amount), grossShippingPaise)
      : Math.min(declaredDiscount, grossShippingPaise);
    const shippingCoupon = Math.max(0, shippingComponent);
    return {
      couponPaise: Math.max(0, declaredDiscount - shippingCoupon),
      shippingCouponPaise: shippingCoupon
    };
  }
  return {
    couponPaise: declaredDiscount,
    shippingCouponPaise: 0
  };
}

function buildRawLines(order, products) {
  const productList = Array.isArray(products) ? products : [];
  const productMap = new Map(
    productList
      .filter((product) => product && product.id !== undefined)
      .map((product) => [String(product.id), product])
  );
  const rawItems = Array.isArray(order && order.items) ? order.items : [];
  const lines = [];

  const pushLine = (entry) => {
    lines.push({
      sl: lines.length + 1,
      productId: String(entry.productId || ""),
      sku: String(entry.sku || ""),
      name: String(entry.name || "Item"),
      category: String(entry.category || ""),
      brand: String(entry.brand || ""),
      quantity: entry.quantity,
      unitPricePaise: entry.unitPricePaise,
      grossPaise: entry.grossPaise,
      hsnCode: entry.hsnCode,
      gstRatePercent: entry.gstRatePercent,
      classification: entry.classification,
      isProtectionPlan: entry.classification === "protection_plan",
      parentProductId: entry.parentProductId || "",
      protectionPlan: entry.protectionPlan || null
    });
  };

  rawItems.forEach((rawItem, index) => {
    if (!rawItem || typeof rawItem !== "object") {
      return;
    }
    const quantity = Math.max(1, safeNumber(rawItem.quantity || rawItem.qty, 1));
    if (isProtectionPlanItem(rawItem)) {
      const unitPrice = safeNumber(rawItem.price !== undefined ? rawItem.price : rawItem.unitPrice, 0);
      const lineTotal = rawItem.lineTotal !== undefined
        ? safeNumber(rawItem.lineTotal, unitPrice * quantity)
        : unitPrice * quantity;
      pushLine({
        productId: String(rawItem.productId || rawItem.id || `protection-line-${index + 1}`),
        sku: String(rawItem.sku || "PROTECT"),
        name: String(rawItem.name || "ElectroMart Protect Plan"),
        category: "protection_plan",
        brand: "ElectroMart",
        quantity,
        unitPricePaise: toPaise(unitPrice),
        grossPaise: Math.max(0, toPaise(lineTotal)),
        hsnCode: resolveHsnCode({ item: { ...rawItem, sacCode: rawItem.sacCode || rawItem.hsnSac }, isProtectionPlan: true }),
        gstRatePercent: resolveGstRatePercent(rawItem, null),
        classification: "protection_plan",
        parentProductId: rawItem.parentProductId || rawItem.parentId || "",
        protectionPlan: rawItem.protectionPlan && typeof rawItem.protectionPlan === "object"
          ? rawItem.protectionPlan
          : { id: rawItem.planId || "", name: rawItem.name || "ElectroMart Protect Plan", sacCode: rawItem.sacCode || PROTECTION_SAC_CODE }
      });
      return;
    }

    const productId = String(rawItem.productId || rawItem.id || "");
    const product = productMap.get(productId) || null;
    const unitPrice = safeNumber(
      rawItem.price !== undefined ? rawItem.price : rawItem.unitPrice,
      product ? safeNumber(product.price, 0) : 0
    );
    const baseLineTotal = unitPrice * quantity;
    const suppliedLineTotal = rawItem.lineTotal !== undefined
      ? safeNumber(rawItem.lineTotal, baseLineTotal)
      : (rawItem.total !== undefined ? safeNumber(rawItem.total, baseLineTotal) : baseLineTotal);
    const hsnCode = resolveHsnCode({ item: rawItem, product });
    const gstRatePercent = resolveGstRatePercent(rawItem, product);
    const protection = rawItem.protectionPlan && typeof rawItem.protectionPlan === "object"
      ? rawItem.protectionPlan
      : null;
    const protectionPrice = protection ? Math.max(0, safeNumber(protection.price, 0)) : 0;
    const protectionTotalPaise = toPaise(protectionPrice) * quantity;

    let productLineTotalPaise = toPaise(suppliedLineTotal);
    let nestedProtectionPaise = 0;
    if (protection && protectionTotalPaise > 0) {
      const basePaise = toPaise(baseLineTotal);
      if (productLineTotalPaise >= basePaise + protectionTotalPaise - 2) {
        // Some clients send lineTotal already inclusive of the protection plan.
        productLineTotalPaise = basePaise;
        nestedProtectionPaise = protectionTotalPaise;
      } else {
        nestedProtectionPaise = protectionTotalPaise;
      }
    }

    pushLine({
      productId,
      sku: String(rawItem.sku || (product && product.sku) || ""),
      name: String(rawItem.name || (product && product.name) || rawItem.title || "Item"),
      category: String(rawItem.category || (product && product.category) || ""),
      brand: String(rawItem.brand || (product && product.brand) || ""),
      quantity,
      unitPricePaise: toPaise(unitPrice),
      grossPaise: Math.max(0, productLineTotalPaise),
      hsnCode,
      gstRatePercent,
      classification: "goods"
    });

    if (protection && nestedProtectionPaise > 0) {
      pushLine({
        productId: `protection:${protection.id || "plan"}:${productId || index + 1}`,
        sku: "PROTECT",
        name: String(protection.name || "ElectroMart Protect Plan"),
        category: "protection_plan",
        brand: "ElectroMart",
        quantity,
        unitPricePaise: toPaise(protectionPrice),
        grossPaise: nestedProtectionPaise,
        hsnCode: String(protection.sacCode || PROTECTION_SAC_CODE),
        gstRatePercent: resolveGstRatePercent(protection.gstRate !== undefined ? protection : { gstRate: 0.18 }, null),
        classification: "protection_plan",
        parentProductId: productId,
        protectionPlan: {
          id: String(protection.id || ""),
          name: String(protection.name || "ElectroMart Protect Plan"),
          pricePaise: toPaise(protectionPrice),
          sacCode: String(protection.sacCode || PROTECTION_SAC_CODE)
        }
      });
    }
  });

  return lines;
}

function buildOrderPricingSnapshot(order = {}, options = {}) {
  const o = order && typeof order === "object" ? order : {};
  const opts = options && typeof options === "object" ? options : {};
  const products = Array.isArray(opts.products) ? opts.products : [];
  const sellerState = normalizeStateName(opts.sellerState || opts.warehouseState || o.warehouseState) || SELLER_STATE;
  const placeOfSupply = normalizeStateName(
    opts.placeOfSupply
    || o.placeOfSupply
    || o.place_of_supply
    || extractStateName(o.shippingAddress)
    || extractStateName(o.billingAddress)
  ) || sellerState;
  const intraState = placeOfSupply.toLowerCase() === sellerState.toLowerCase();

  const baseLines = buildRawLines(o, products);
  const subtotalPaise = baseLines.reduce((sum, line) => sum + line.grossPaise, 0);
  const shippingGrossPaise = Math.max(0, toPaise(o.shipping));
  const expressFeePaise = Math.max(0, toPaise(o.expressDeliveryFee));
  const shippingBasePaise = Math.max(0, shippingGrossPaise - expressFeePaise);
  const couponSplit = normalizeCouponSplit(o, shippingGrossPaise);
  const couponPaise = Math.min(couponSplit.couponPaise, subtotalPaise);
  const shippingCouponPaise = Math.min(couponSplit.shippingCouponPaise, shippingGrossPaise);
  const shippingNetPaise = Math.max(0, shippingGrossPaise - shippingCouponPaise);

  const lineCouponShares = allocateProportionally(
    couponPaise,
    baseLines.map((line) => line.grossPaise),
    baseLines.map((line) => line.grossPaise)
  );

  const requestedLoyaltyPaise = Math.max(0, toPaise(
    o.loyaltyDiscount !== undefined ? o.loyaltyDiscount : (o.loyalty && o.loyalty.discount)
  ));
  const requestedCoinsPaise = Math.max(0, toPaise(o.coinsDiscount));
  const requestedExchangePaise = Math.max(0, toPaise(o.exchangeDiscount));

  const gstBases = baseLines.map((line, index) => Math.max(0, line.grossPaise - lineCouponShares[index]));
  const gstBaseTotalPaise = gstBases.reduce((sum, value) => sum + value, 0);
  const requestedPostTaxTotal = requestedLoyaltyPaise + requestedCoinsPaise + requestedExchangePaise;
  const appliedPostTaxTotal = Math.min(requestedPostTaxTotal, gstBaseTotalPaise);

  let loyaltyPaise = requestedLoyaltyPaise;
  let coinsPaise = requestedCoinsPaise;
  let exchangePaise = requestedExchangePaise;
  if (requestedPostTaxTotal > appliedPostTaxTotal && requestedPostTaxTotal > 0) {
    loyaltyPaise = Math.floor((requestedLoyaltyPaise * appliedPostTaxTotal) / requestedPostTaxTotal);
    coinsPaise = Math.floor((requestedCoinsPaise * appliedPostTaxTotal) / requestedPostTaxTotal);
    exchangePaise = appliedPostTaxTotal - loyaltyPaise - coinsPaise;
  }
  const postTaxTotalPaise = loyaltyPaise + coinsPaise + exchangePaise;
  const linePostTaxShares = allocateProportionally(
    postTaxTotalPaise,
    gstBases,
    gstBases
  );

  const lines = baseLines.map((line, index) => {
    const gstBasePaise = gstBases[index];
    const lineTaxPaise = gstBasePaise > 0
      ? Math.round((gstBasePaise * line.gstRatePercent) / 100)
      : 0;
    let cgstPaise = 0;
    let sgstPaise = 0;
    let igstPaise = 0;
    if (intraState) {
      cgstPaise = Math.ceil(lineTaxPaise / 2);
      sgstPaise = lineTaxPaise - cgstPaise;
    } else {
      igstPaise = lineTaxPaise;
    }
    const postTaxSharePaise = linePostTaxShares[index];
    const taxableValuePaise = Math.max(0, gstBasePaise - postTaxSharePaise);
    const discountPaise = lineCouponShares[index] + postTaxSharePaise;
    const totalPaise = taxableValuePaise + lineTaxPaise;
    return {
      sl: line.sl,
      productId: line.productId,
      sku: line.sku,
      name: line.name,
      category: line.category,
      brand: line.brand,
      quantity: line.quantity,
      unitPricePaise: line.unitPricePaise,
      grossPaise: line.grossPaise,
      hsnCode: line.hsnCode,
      gstRatePercent: line.gstRatePercent,
      gstBasePaise,
      cgstRatePercent: intraState ? round2(line.gstRatePercent / 2) : 0,
      cgstPaise,
      sgstRatePercent: intraState ? round2(line.gstRatePercent / 2) : 0,
      sgstPaise,
      igstRatePercent: intraState ? 0 : line.gstRatePercent,
      igstPaise,
      gstPaise: lineTaxPaise,
      couponDiscountPaise: lineCouponShares[index],
      postTaxDiscountPaise: postTaxSharePaise,
      discountPaise,
      taxableValuePaise,
      totalPaise,
      classification: line.classification,
      isProtectionPlan: line.isProtectionPlan === true,
      ...(line.parentProductId ? { parentProductId: line.parentProductId } : {}),
      ...(line.protectionPlan ? { protectionPlan: line.protectionPlan } : {})
    };
  });

  const totals = lines.reduce((accumulator, line) => {
    accumulator.taxableValuePaise += line.taxableValuePaise;
    accumulator.cgstPaise += line.cgstPaise;
    accumulator.sgstPaise += line.sgstPaise;
    accumulator.igstPaise += line.igstPaise;
    accumulator.gstPaise += line.gstPaise;
    return accumulator;
  }, {
    taxableValuePaise: 0,
    cgstPaise: 0,
    sgstPaise: 0,
    igstPaise: 0,
    gstPaise: 0
  });

  const grandTotalPaise = totals.taxableValuePaise + shippingNetPaise + totals.gstPaise;
  const protectionLines = lines.filter((line) => line.isProtectionPlan === true);
  const protectionPlanTotalPaise = protectionLines.reduce((sum, line) => sum + line.grossPaise, 0);
  const buyerGstin = String(
    o.buyerGstin
    || o.customerGstin
    || (o.corporateDetails && o.corporateDetails.gstin)
    || ""
  ).trim().toUpperCase();

  const snapshot = {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    taxPolicyVersion: TAX_POLICY_VERSION,
    currency: SNAPSHOT_CURRENCY,
    orderId: String(o.id || ""),
    createdAt: String(opts.createdAt || o.createdAt || new Date().toISOString()),
    sellerState,
    placeOfSupply,
    placeOfSupplyCode: stateCodeFor(placeOfSupply),
    taxType: intraState ? "CGST_SGST" : "IGST",
    buyerGstin: buyerGstin || "",
    buyerGstinValid: buyerGstin ? GSTIN_FORMAT.test(buyerGstin) : false,
    couponCode: String(o.couponCode || ""),
    couponCodes: Array.isArray(o.couponCodes)
      ? o.couponCodes.map((code) => String(code || ""))
      : String(o.couponCode || "").split(",").map((code) => code.trim()).filter(Boolean),
    lines,
    discounts: {
      couponPaise,
      shippingCouponPaise,
      loyaltyPaise,
      coinsPaise,
      exchangePaise,
      postTaxTotalPaise,
      totalPaise: couponPaise + shippingCouponPaise + loyaltyPaise + coinsPaise + exchangePaise
    },
    shipping: {
      basePaise: shippingBasePaise,
      expressFeePaise,
      grossPaise: shippingGrossPaise,
      couponDiscountPaise: shippingCouponPaise,
      netPaise: shippingNetPaise
    },
    protectionPlans: {
      totalPaise: protectionPlanTotalPaise,
      count: protectionLines.length,
      items: protectionLines.map((line) => ({
        lineSl: line.sl,
        productId: line.productId,
        parentProductId: line.parentProductId || "",
        name: line.name,
        sacCode: line.hsnCode,
        quantity: line.quantity,
        pricePaise: line.unitPricePaise,
        grossPaise: line.grossPaise,
        hsnCode: line.hsnCode,
        gstRatePercent: line.gstRatePercent
      }))
    },
    totals: {
      subtotalPaise,
      gstBasePaise: gstBaseTotalPaise,
      taxableValuePaise: totals.taxableValuePaise,
      shippingPaise: shippingNetPaise,
      cgstPaise: totals.cgstPaise,
      sgstPaise: totals.sgstPaise,
      igstPaise: totals.igstPaise,
      gstPaise: totals.gstPaise,
      couponDiscountPaise: couponPaise,
      shippingCouponDiscountPaise: shippingCouponPaise,
      loyaltyDiscountPaise: loyaltyPaise,
      coinsDiscountPaise: coinsPaise,
      exchangeDiscountPaise: exchangePaise,
      protectionPlanPaise: protectionPlanTotalPaise,
      discountPaise: couponPaise + loyaltyPaise + coinsPaise + exchangePaise,
      grandTotalPaise
    }
  };

  snapshot.snapshotHash = computeSnapshotHash(snapshot);
  return deepFreeze(snapshot);
}

function reconcileSnapshotWithOrder(order, snapshot) {
  const o = order && typeof order === "object" ? order : {};
  const s = snapshot && typeof snapshot === "object" ? snapshot : {};
  const mismatches = [];
  const add = (field, declaredPaise, expectedPaise) => {
    if (!Number.isFinite(declaredPaise) || !Number.isFinite(expectedPaise)) {
      return;
    }
    if (Math.round(declaredPaise) !== Math.round(expectedPaise)) {
      mismatches.push({
        field,
        declaredPaise: Math.round(declaredPaise),
        expectedPaise: Math.round(expectedPaise),
        declared: fromPaise(declaredPaise),
        expected: fromPaise(expectedPaise)
      });
    }
  };
  const totals = s.totals && typeof s.totals === "object" ? s.totals : {};
  const discounts = s.discounts && typeof s.discounts === "object" ? s.discounts : {};
  const shipping = s.shipping && typeof s.shipping === "object" ? s.shipping : {};

  // Internal accounting invariant.
  if (Array.isArray(s.lines) && s.lines.length > 0) {
    const lineTaxable = s.lines.reduce((sum, line) => sum + safeNumber(line.taxableValuePaise, 0), 0);
    const lineGst = s.lines.reduce(
      (sum, line) => sum + safeNumber(line.cgstPaise, 0) + safeNumber(line.sgstPaise, 0) + safeNumber(line.igstPaise, 0),
      0
    );
    if (lineTaxable !== safeNumber(totals.taxableValuePaise, 0)) {
      mismatches.push({
        field: "snapshot.lines.taxableValuePaise",
        declaredPaise: lineTaxable,
        expectedPaise: safeNumber(totals.taxableValuePaise, 0)
      });
    }
    if (lineGst !== safeNumber(totals.gstPaise, 0)) {
      mismatches.push({
        field: "snapshot.lines.gstPaise",
        declaredPaise: lineGst,
        expectedPaise: safeNumber(totals.gstPaise, 0)
      });
    }
    const invariantTotal = lineTaxable + safeNumber(shipping.netPaise, 0) + lineGst;
    if (invariantTotal !== safeNumber(totals.grandTotalPaise, 0)) {
      mismatches.push({
        field: "snapshot.invariant",
        declaredPaise: invariantTotal,
        expectedPaise: safeNumber(totals.grandTotalPaise, 0)
      });
    }
  }

  const check = (field, value, expectedPaise) => {
    if (value === undefined || value === null || value === "") {
      return;
    }
    add(field, toPaise(value), expectedPaise);
  };
  check("subtotal", o.subtotal, totals.subtotalPaise);
  check("shipping", o.shipping, shipping.grossPaise);
  check("discount", o.discount, safeNumber(discounts.couponPaise, 0) + safeNumber(discounts.shippingCouponPaise, 0));
  check("tax", o.tax, totals.gstPaise);
  check("total", o.total, totals.grandTotalPaise);
  check("couponDiscount", o.couponDiscount, discounts.couponPaise);
  check("shippingCouponDiscount", o.shippingCouponDiscount, discounts.shippingCouponPaise);
  check("loyaltyDiscount", o.loyaltyDiscount, discounts.loyaltyPaise);
  check("coinsDiscount", o.coinsDiscount, discounts.coinsPaise);
  check("exchangeDiscount", o.exchangeDiscount, discounts.exchangePaise);
  if (o.placeOfSupply && s.placeOfSupply
    && normalizeStateName(o.placeOfSupply).toLowerCase() !== normalizeStateName(s.placeOfSupply).toLowerCase()) {
    mismatches.push({
      field: "placeOfSupply",
      declared: String(o.placeOfSupply),
      expected: String(s.placeOfSupply)
    });
  }

  return {
    consistent: mismatches.length === 0,
    driftDetected: mismatches.length > 0,
    mismatches
  };
}

function planPricingSnapshotBackfill(db, options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const orders = Array.isArray(db && db.orders) ? db.orders : [];
  const products = Array.isArray(opts.products)
    ? opts.products
    : (Array.isArray(db && db.products) ? db.products : []);
  const planned = [];
  let existing = 0;
  let missing = 0;
  orders.forEach((order) => {
    if (!order || typeof order !== "object") {
      return;
    }
    if (order.pricingSnapshot && typeof order.pricingSnapshot === "object") {
      existing += 1;
      return;
    }
    missing += 1;
    const snapshot = buildOrderPricingSnapshot(order, { products });
    const reconciliation = reconcileSnapshotWithOrder(order, snapshot);
    planned.push({
      orderId: String(order.id || ""),
      snapshotHash: snapshot.snapshotHash,
      grandTotalPaise: snapshot.totals.grandTotalPaise,
      declaredTotalPaise: toPaise(order.total),
      driftDetected: reconciliation.driftDetected,
      mismatches: reconciliation.mismatches
    });
  });
  return {
    ok: true,
    dryRun: true,
    scanned: orders.length,
    existing,
    missing,
    applied: 0,
    planned
  };
}

function backfillPricingSnapshots(db, options = {}) {
  const opts = options && typeof options === "object" ? options : {};
  const dryRun = opts.dryRun !== false && opts.apply !== true;
  const report = planPricingSnapshotBackfill(db, opts);
  if (dryRun) {
    return report;
  }
  const products = Array.isArray(opts.products)
    ? opts.products
    : (Array.isArray(db && db.products) ? db.products : []);
  const orders = Array.isArray(db && db.orders) ? db.orders : [];
  let applied = 0;
  orders.forEach((order) => {
    if (!order || typeof order !== "object") {
      return;
    }
    if (order.pricingSnapshot && typeof order.pricingSnapshot === "object") {
      return;
    }
    order.pricingSnapshot = buildOrderPricingSnapshot(order, { products });
    applied += 1;
  });
  return {
    ...report,
    dryRun: false,
    applied
  };
}

function splitGstPaise(gstPaise, taxType) {
  const total = Math.max(0, Math.round(safeNumber(gstPaise, 0)));
  if (String(taxType) === "IGST") {
    return { cgstPaise: 0, sgstPaise: 0, igstPaise: total };
  }
  const cgstPaise = Math.ceil(total / 2);
  return { cgstPaise, sgstPaise: total - cgstPaise, igstPaise: 0 };
}

function buildGstCreditNote(order = {}, params = {}) {
  const o = order && typeof order === "object" ? order : {};
  const p = params && typeof params === "object" ? params : {};
  const products = Array.isArray(p.products) ? p.products : [];
  let snapshot = o.pricingSnapshot && typeof o.pricingSnapshot === "object" ? o.pricingSnapshot : null;
  if (snapshot) {
    if (!verifySnapshotHash(snapshot)) {
      const error = new Error("Frozen pricing snapshot hash verification failed.");
      error.code = "INVOICE_SNAPSHOT_HASH_MISMATCH";
      error.status = 409;
      throw error;
    }
  } else {
    snapshot = buildOrderPricingSnapshot(o, { products, createdAt: p.issuedAt || o.createdAt });
  }
  const originalGrandTotalPaise = Math.max(0, safeNumber(snapshot.totals && snapshot.totals.grandTotalPaise, 0));
  const requestedAmountPaise = p.amount !== undefined && p.amount !== null
    ? toPaise(p.amount)
    : originalGrandTotalPaise;
  if (!(requestedAmountPaise > 0) || requestedAmountPaise > originalGrandTotalPaise) {
    const error = new Error("Credit note refund amount must be greater than zero and within the original invoice total.");
    error.code = "INVALID_CREDIT_NOTE_AMOUNT";
    error.status = 400;
    throw error;
  }
  const refundAmountPaise = Math.min(requestedAmountPaise, originalGrandTotalPaise);
  const isFullRefund = refundAmountPaise >= originalGrandTotalPaise;
  const ratio = isFullRefund ? 1 : refundAmountPaise / originalGrandTotalPaise;
  const issuedAt = String(p.issuedAt || p.at || new Date().toISOString());
  const caseId = String(p.caseId || "").trim();
  const refundId = String(p.refundId || p.settlementId || "").trim();
  const identity = caseId || refundId || "FULL";
  const creditNoteNumber = `CN-${String(o.id || snapshot.orderId || "ORDER")}-${identity}`;

  let taxableValuePaise;
  let shippingPaise;
  let gstPaise;
  if (isFullRefund) {
    taxableValuePaise = safeNumber(snapshot.totals.taxableValuePaise, 0);
    shippingPaise = safeNumber(snapshot.shipping && snapshot.shipping.netPaise, 0);
    gstPaise = safeNumber(snapshot.totals.gstPaise, 0);
  } else {
    // Partial credit notes settle the refunded amount against taxable value
    // and GST only; the residue keeps totalPaise === refundAmountPaise.
    shippingPaise = 0;
    gstPaise = Math.round(safeNumber(snapshot.totals.gstPaise, 0) * ratio);
    taxableValuePaise = Math.max(0, refundAmountPaise - gstPaise);
  }
  const gstSplit = isFullRefund
    ? {
        cgstPaise: safeNumber(snapshot.totals.cgstPaise, 0),
        sgstPaise: safeNumber(snapshot.totals.sgstPaise, 0),
        igstPaise: safeNumber(snapshot.totals.igstPaise, 0)
      }
    : splitGstPaise(gstPaise, snapshot.taxType);

  const snapshotLines = Array.isArray(snapshot.lines) ? snapshot.lines : [];
  const lineTaxableShares = allocateProportionally(
    taxableValuePaise,
    snapshotLines.map((line) => line.taxableValuePaise),
    snapshotLines.map((line) => line.taxableValuePaise)
  );
  const lineGstShares = allocateProportionally(
    gstPaise,
    snapshotLines.map((line) => line.gstPaise),
    snapshotLines.map((line) => line.gstPaise)
  );
  const lines = snapshotLines.map((line, index) => {
    const lineTaxablePaise = lineTaxableShares[index];
    const lineGstPaise = lineGstShares[index];
    const split = splitGstPaise(lineGstPaise, snapshot.taxType);
    return {
      sl: index + 1,
      productId: line.productId,
      name: line.name,
      hsnCode: line.hsnCode,
      quantity: line.quantity,
      gstRatePercent: line.gstRatePercent,
      taxableValuePaise: lineTaxablePaise,
      cgstPaise: split.cgstPaise,
      sgstPaise: split.sgstPaise,
      igstPaise: split.igstPaise,
      gstPaise: lineGstPaise,
      totalPaise: lineTaxablePaise + lineGstPaise,
      isProtectionPlan: line.isProtectionPlan === true
    };
  });

  const creditNote = {
    id: creditNoteNumber,
    creditNoteNumber,
    documentType: "GST_CREDIT_NOTE",
    type: "CREDIT_NOTE",
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    taxPolicyVersion: TAX_POLICY_VERSION,
    currency: SNAPSHOT_CURRENCY,
    orderId: String(o.id || snapshot.orderId || ""),
    originalInvoiceNumber: `INV-${String(o.id || snapshot.orderId || "")}`,
    originalSnapshotHash: snapshot.snapshotHash,
    originalSnapshotSchemaVersion: snapshot.schemaVersion,
    originalSnapshotTaxPolicyVersion: snapshot.taxPolicyVersion,
    originalGrandTotalPaise,
    issuedAt,
    reason: String(p.reason || p.resolution || "Customer refund"),
    caseId,
    refundId,
    settlementId: String(p.settlementId || ""),
    refundDestination: String(p.destination || ""),
    isFullRefund,
    ratio: Math.round(ratio * 1000000) / 1000000,
    placeOfSupply: snapshot.placeOfSupply,
    placeOfSupplyCode: snapshot.placeOfSupplyCode,
    taxType: snapshot.taxType,
    buyerGstin: snapshot.buyerGstin || "",
    lines,
    taxableValuePaise,
    shippingPaise,
    cgstPaise: gstSplit.cgstPaise,
    sgstPaise: gstSplit.sgstPaise,
    igstPaise: gstSplit.igstPaise,
    gstPaise,
    totalPaise: taxableValuePaise + shippingPaise + gstPaise,
    amountPaise: refundAmountPaise,
    refundAmountPaise
  };
  creditNote.creditNoteHash = computeSnapshotHash(creditNote);
  return deepFreeze(creditNote);
}

function ensureCreditNoteCollection(db) {
  if (!db || typeof db !== "object") {
    return [];
  }
  if (!Array.isArray(db.creditNotes)) {
    db.creditNotes = [];
  }
  return db.creditNotes;
}

function ensureRefundCreditNote(db, order, params = {}) {
  const collection = ensureCreditNoteCollection(db);
  const o = order && typeof order === "object" ? order : {};
  const p = params && typeof params === "object" ? params : {};
  const caseId = String(p.caseId || "").trim();
  const refundId = String(p.refundId || p.settlementId || "").trim();
  const existing = collection.find((note) => note && (
    (caseId && String(note.caseId || "") === caseId)
    || (refundId && (String(note.refundId || "") === refundId || String(note.settlementId || "") === refundId))
  ));
  const attachToOrder = (note) => {
    if (!Array.isArray(o.creditNotes)) {
      o.creditNotes = [];
    }
    if (!o.creditNotes.some((entry) => entry && entry.creditNoteNumber === note.creditNoteNumber)) {
      o.creditNotes.push(note);
    }
    return note;
  };
  if (existing) {
    return attachToOrder(existing);
  }
  const note = buildGstCreditNote(o, {
    ...p,
    products: Array.isArray(p.products) ? p.products : (Array.isArray(db && db.products) ? db.products : [])
  });
  collection.push(note);
  return attachToOrder(note);
}

module.exports = {
  SNAPSHOT_SCHEMA_VERSION,
  TAX_POLICY_VERSION,
  SNAPSHOT_CURRENCY,
  DEFAULT_GST_RATE_PERCENT,
  PROTECTION_SAC_CODE,
  GSTIN_FORMAT,
  toPaise,
  fromPaise,
  normalizeStateName,
  stateCodeFor,
  extractStateName,
  resolveHsnCode,
  resolveGstRatePercent,
  canonicalize,
  computeSnapshotHash,
  verifySnapshotHash,
  reconcileSnapshotWithOrder,
  buildOrderPricingSnapshot,
  planPricingSnapshotBackfill,
  backfillPricingSnapshots,
  buildGstCreditNote,
  ensureCreditNoteCollection,
  ensureRefundCreditNote
};
