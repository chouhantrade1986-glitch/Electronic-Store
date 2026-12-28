const TAX_RATE = 0.18;
const BASE_SHIPPING_CHARGE = 19;

const {
  evaluateCouponStack,
  getDefaultCoupons
} = require("./couponEngine");

// Phase 82: the promo catalogue now lives in couponEngine so the storefront
// validation endpoint and order creation can never disagree. The legacy
// `COUPONS` map stays exported for the Phase 47 contracts.
const COUPONS = getDefaultCoupons().reduce((accumulator, coupon) => {
  accumulator[coupon.code] = {
    label: coupon.label,
    type: coupon.discountType,
    value: coupon.discountValue,
    maxDiscount: coupon.maxDiscountCap,
    minSubtotal: coupon.minOrderAmount,
    category: coupon.category,
    description: coupon.description
  };
  return accumulator;
}, {});

function listPublicCoupons() {
  return Object.entries(COUPONS).map(([code, c]) => ({
    code,
    label: c.label,
    type: c.type,
    value: c.value,
    maxDiscount: c.maxDiscount || null,
    minSubtotal: c.minSubtotal || 0,
    category: c.category || "all",
    description: c.description || c.label
  }));
}

function roundCurrency(value) {
  return Number((Number(value || 0) + Number.EPSILON).toFixed(2));
}

function normalizeCouponCode(value) {
  return String(value || "").trim().toUpperCase();
}

function normalizeQuantity(value, fallback = 1) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(1, Math.min(999, Math.floor(parsed)));
}

function normalizeStock(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Math.max(0, Math.floor(parsed));
}

function normalizeCorporateOrderDetails(value) {
  if (value === undefined || value === null) {
    return { ok: true, details: null };
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { ok: false, status: 400, message: "Corporate order details are invalid." };
  }

  const companyName = String(value.companyName || "").trim();
  const poNumber = String(value.poNumber || "").trim();
  const gstin = String(value.gstin || "").trim().toUpperCase();
  const billingAddress = String(value.billingAddress || "").trim();
  const requestBulkInvoice = value.requestBulkInvoice === true;
  const rawCreditTerms = value.creditTerms;
  const creditTermsRequested = value.creditTermsRequested === true
    || rawCreditTerms === true
    || Boolean(rawCreditTerms && typeof rawCreditTerms === "object" && !Array.isArray(rawCreditTerms) && rawCreditTerms.requested === true);

  if (companyName.length > 160 || poNumber.length > 80 || billingAddress.length > 500) {
    return { ok: false, status: 400, message: "Corporate order details exceed the allowed length." };
  }
  if ([companyName, poNumber, billingAddress].some((field) => /[\u0000-\u001f\u007f]/.test(field))) {
    return { ok: false, status: 400, message: "Corporate order details contain invalid characters." };
  }
  if (poNumber && !/^[A-Za-z0-9][A-Za-z0-9._/\- ]*$/.test(poNumber)) {
    return { ok: false, status: 400, message: "Purchase Order number contains invalid characters." };
  }
  if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
    return { ok: false, status: 400, message: "Enter a valid GSTIN format." };
  }
  if (requestBulkInvoice && (!companyName || !poNumber || !gstin || !billingAddress)) {
    return {
      ok: false,
      status: 400,
      message: "Company name, PO number, GSTIN, and billing address are required for a bulk invoice request."
    };
  }
  let creditTerms = null;
  if (creditTermsRequested) {
    if (!companyName || !gstin || !billingAddress) {
      return {
        ok: false,
        status: 400,
        message: "Company name, GSTIN, and billing address are required for corporate credit terms."
      };
    }
    const rawDays = value.creditTermsDays !== undefined
      ? value.creditTermsDays
      : (rawCreditTerms && typeof rawCreditTerms === "object" ? rawCreditTerms.termDays : undefined);
    let termDays = 30;
    if (rawDays !== undefined && rawDays !== null && rawDays !== "") {
      termDays = Number(rawDays);
      if (!Number.isInteger(termDays) || ![15, 30, 45, 60].includes(termDays)) {
        return { ok: false, status: 400, message: "Corporate credit terms must be 15, 30, 45 or 60 days." };
      }
    }
    creditTerms = {
      requested: true,
      termDays,
      status: "pending_approval"
    };
  }
  if (!companyName && !poNumber && !gstin && !billingAddress && !requestBulkInvoice && !creditTermsRequested) {
    return { ok: true, details: null };
  }

  return {
    ok: true,
    details: {
      companyName,
      poNumber,
      gstin,
      gstinVerificationStatus: gstin ? "pending_external_verification" : "not_provided",
      billingAddress,
      requestBulkInvoice,
      ...(creditTerms ? { creditTerms } : {})
    }
  };
}

function isPurchasableProduct(product) {
  const status = String(product && product.status ? product.status : "active").trim().toLowerCase();
  return status === "active";
}

function evaluateCoupon(code, subtotal, shipping, coupons, options = {}) {
  const normalized = normalizeCouponCode(code);
  const list = Array.isArray(coupons) && coupons.length
    ? coupons
    : getDefaultCoupons();
  const result = evaluateCouponStack(normalized, subtotal, shipping, list, options);
  return {
    code: result.code,
    couponCode: result.couponCode || "",
    couponCodes: result.couponCodes || [],
    valid: result.valid,
    amount: result.amount,
    reason: result.reason || "",
    coupon: result.coupon,
    coupons: result.coupons || [],
    breakdown: result.breakdown || [],
    message: result.message
  };
}

function buildOrderPricing(items, products, options = {}) {
  const requestedItems = Array.isArray(items) ? items : [];
  if (!requestedItems.length) {
    return {
      ok: false,
      status: 400,
      message: "Add at least one valid item before placing an order."
    };
  }

  const productMap = new Map(
    (Array.isArray(products) ? products : []).map((product) => [String(product && product.id ? product.id : ""), product])
  );
  const enrichedItems = [];

  // Phase 83: aggregate duplicate lines per SKU so two rows of the same product
  // can never pass their individual stock check and oversell the last unit.
  const requestedQuantities = new Map();
  requestedItems.forEach((rawItem) => {
    const productId = String(rawItem && rawItem.productId ? rawItem.productId : "").trim();
    if (!productId) return;
    const quantity = normalizeQuantity(rawItem && rawItem.quantity, 1);
    requestedQuantities.set(productId, (requestedQuantities.get(productId) || 0) + quantity);
  });

  for (const rawItem of requestedItems) {
    const productId = String(rawItem && rawItem.productId ? rawItem.productId : "").trim();
    const quantity = normalizeQuantity(rawItem && rawItem.quantity, 1);
    const product = productMap.get(productId);

    if (!product) {
      return {
        ok: false,
        status: 404,
        message: `Product ${productId || "item"} was not found.`
      };
    }

    if (!isPurchasableProduct(product)) {
      return {
        ok: false,
        status: 409,
        message: `${product.name || "This product"} is not available for purchase right now.`
      };
    }

    const minimumOrderQuantity = Math.max(0, Math.floor(Number(product.moq || 0)));
    if (String(product.segment || "").trim().toLowerCase() === "b2b" && minimumOrderQuantity > 0 && quantity < minimumOrderQuantity) {
      return {
        ok: false,
        status: 400,
        message: `Minimum order quantity for ${product.name || "this product"} is ${minimumOrderQuantity}.`
      };
    }

    const availableStock = normalizeStock(product.stock);
    const requestedQuantity = requestedQuantities.get(productId) || quantity;
    if (availableStock < requestedQuantity) {
      return {
        ok: false,
        status: 409,
        code: "OUT_OF_STOCK",
        message: availableStock <= 0
          ? `${product.name || "This product"} is out of stock.`
          : `Only ${availableStock} unit(s) of ${product.name || "this product"} are available right now.`
      };
    }

    const price = roundCurrency(product.price);
    const gstRate = typeof product.gstRate === "number" ? product.gstRate : 0.18;
    const hsnCode = product.hsnCode || (String(product.category || "").toLowerCase().includes("battery") ? "85076000" : "84713010");
    const protectionPlan = rawItem && rawItem.protectionPlan && typeof rawItem.protectionPlan === "object"
      ? {
        ...rawItem.protectionPlan,
        price: roundCurrency(Math.max(0, Number(rawItem.protectionPlan.price || 0)))
      }
      : null;
    const protectionPrice = protectionPlan ? protectionPlan.price : 0;
    enrichedItems.push({
      productId: String(product.id),
      sku: String(product.sku || ""),
      name: String(product.name || "Product"),
      brand: String(product.brand || ""),
      category: String(product.category || "").trim().toLowerCase(),
      price,
      quantity,
      stockReserved: quantity,
      hsnCode,
      gstRate,
      ...(protectionPlan ? { protectionPlan } : {}),
      lineTotal: roundCurrency((price + protectionPrice) * quantity)
    });
  }

  const subtotal = roundCurrency(enrichedItems.reduce((sum, item) => sum + item.lineTotal, 0));
  const expressFee = roundCurrency(Math.max(0, Number(options.expressFee || 0)));
  const shipping = roundCurrency(enrichedItems.length ? BASE_SHIPPING_CHARGE + expressFee : 0);
  const couponContext = {
    ...(options.context && typeof options.context === "object" ? options.context : {}),
    categories: Array.isArray(options.categories)
      ? options.categories
      : enrichedItems.map((item) => item.category).filter(Boolean),
    brands: Array.isArray(options.brands)
      ? options.brands
      : enrichedItems.map((item) => item.brand).filter(Boolean),
    productIds: Array.isArray(options.productIds)
      ? options.productIds
      : enrichedItems.map((item) => item.productId),
    paymentMethod: options.paymentMethod || (options.context && options.context.paymentMethod) || "",
    firstOrder: options.firstOrder !== undefined
      ? options.firstOrder
      : Boolean(options.context && options.context.firstOrder),
    stackingEnabled: options.stackingEnabled !== false
  };
  const effectiveCouponCode = normalizeCouponCode(options.couponCode || options.autoApplyCoupon || "");
  const couponResult = evaluateCoupon(effectiveCouponCode, subtotal, shipping, options.coupons, couponContext);

  if (effectiveCouponCode && !couponResult.valid) {
    const stackingCode = String(couponResult.code || "").startsWith("STACKING_")
      ? couponResult.code
      : "";
    return {
      ok: false,
      status: 400,
      code: stackingCode || (couponResult.reason === "min_order" ? "COUPON_MIN_ORDER" : "INVALID_COUPON"),
      reason: couponResult.reason || "invalid",
      message: couponResult.message || "Invalid coupon code.",
      coupon: couponResult
    };
  }

  // Phase 119: a stacked promo can combine a shipping voucher with a rupee
  // discount. Classify each component from the server breakdown so GST is
  // reduced only by product discounts, regardless of the code order.
  const couponViews = Array.isArray(couponResult.coupons) && couponResult.coupons.length
    ? couponResult.coupons
    : (couponResult.coupon ? [couponResult.coupon] : []);
  const couponTypeByCode = new Map(
    couponViews
      .filter((entry) => entry && entry.code)
      .map((entry) => [normalizeCouponCode(entry.code), entry.type || entry.discountType || "flat"])
  );
  const couponBreakdown = Array.isArray(couponResult.breakdown) && couponResult.breakdown.length
    ? couponResult.breakdown
    : (couponResult.valid && couponResult.coupon
      ? [{ code: couponResult.coupon.code, amount: couponResult.amount }]
      : []);
  const shippingComponentDiscount = couponResult.valid
    ? roundCurrency(couponBreakdown.reduce((sum, entry) => {
      const code = normalizeCouponCode(entry && entry.code);
      return couponTypeByCode.get(code) === "shipping"
        ? sum + Number(entry && entry.amount || 0)
        : sum;
    }, 0))
    : 0;
  const totalCouponDiscount = couponResult.valid ? Number(couponResult.amount || 0) : 0;
  const nonShippingDiscount = couponResult.valid
    ? roundCurrency(Math.max(0, totalCouponDiscount - Math.min(totalCouponDiscount, shippingComponentDiscount)))
    : 0;
  const discountRatio = subtotal > 0 ? Math.max(0, 1 - (nonShippingDiscount / subtotal)) : 1;

  let totalGst = 0;
  const gstBreakdownByRate = {};

  for (const item of enrichedItems) {
    const discountedItemTotal = item.lineTotal * discountRatio;
    const rate = typeof item.gstRate === "number" ? item.gstRate : TAX_RATE;
    const itemGst = discountedItemTotal * rate;
    totalGst += itemGst;

    const rateKey = String(Math.round(rate * 100));
    gstBreakdownByRate[rateKey] = (gstBreakdownByRate[rateKey] || 0) + itemGst;
  }

  const taxableSubtotal = roundCurrency(Math.max(0, subtotal - nonShippingDiscount));
  const tax = roundCurrency(totalGst);
  const discount = roundCurrency(couponResult.valid ? couponResult.amount : 0);
  const couponDiscount = roundCurrency(nonShippingDiscount);
  const shippingCouponDiscount = roundCurrency(Math.min(discount, Math.max(0, shippingComponentDiscount)));
  const total = roundCurrency(subtotal + shipping + tax - discount);

  return {
    ok: true,
    items: enrichedItems,
    subtotal,
    shipping,
    expressFee,
    tax,
    total,
    discount,
    couponDiscount,
    shippingCouponDiscount,
    couponCode: couponResult.valid ? (couponResult.couponCode || (couponResult.coupon && couponResult.coupon.code) || couponResult.code) : "",
    couponCodes: couponResult.valid
      ? (couponResult.coupons && couponResult.coupons.length
        ? couponResult.coupons.map((entry) => entry.code)
        : [couponResult.code])
      : [],
    couponBreakdown: couponResult.breakdown || [],
    coupon: couponResult,
    taxableSubtotal,
    gstBreakdownByRate
  };
}

function normalizeInventoryReservation(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    deductedAt: source.deductedAt ? String(source.deductedAt) : null,
    releasedAt: source.releasedAt ? String(source.releasedAt) : null,
    releasedReason: source.releasedReason ? String(source.releasedReason) : ""
  };
}

function ensureInventoryReservation(order) {
  if (!order || typeof order !== "object") {
    return normalizeInventoryReservation({});
  }
  order.inventoryReservation = normalizeInventoryReservation(order.inventoryReservation);
  return order.inventoryReservation;
}

function syncLegacyInventoryReservations(db, order, status, options = {}) {
  if (!db || !Array.isArray(db.inventoryReservations) || !order) {
    return;
  }
  const orderId = String(order.id || "").trim();
  const at = options.at || new Date().toISOString();
  db.inventoryReservations.forEach((entry) => {
    if (!entry || typeof entry !== "object") {
      return;
    }
    if (String(entry.orderId || "") !== orderId) {
      return;
    }
    if (status === "released") {
      if (String(entry.status || "").toLowerCase() === "released") {
        return;
      }
      entry.status = "released";
      entry.releasedAt = at;
      entry.releasedReason = String(options.reason || "cancelled");
      entry.updatedAt = at;
      return;
    }
    if (!entry.status) {
      entry.status = "reserved";
      entry.updatedAt = at;
    }
  });
}

function reserveInventoryForOrder(db, order, options = {}) {
  const reservation = ensureInventoryReservation(order);
  if (reservation.deductedAt && !reservation.releasedAt) {
    return {
      ok: true,
      alreadyReserved: true,
      reservation
    };
  }

  const adjustments = [];
  // Phase 83: stock is validated per SKU against the *summed* quantity, inside
  // the write lock held by serializeDbMutations, so two simultaneous buyers can
  // never both reserve the last unit.
  const quantities = new Map();
  const names = new Map();
  for (const item of Array.isArray(order && order.items) ? order.items : []) {
    if (item && item.isGiftCard === true) {
      continue;
    }
    const productId = String(item && item.productId || "");
    const quantity = normalizeQuantity(item && item.quantity, 1);
    quantities.set(productId, (quantities.get(productId) || 0) + quantity);
    if (!names.has(productId)) {
      names.set(productId, String(item && item.name || ""));
    }
  }

  for (const [productId, quantity] of quantities) {
    const product = (db.products || []).find((entry) => String(entry && entry.id ? entry.id : "") === productId);
    if (!product) {
      return {
        ok: false,
        status: 404,
        message: `${names.get(productId) || "A product"} is no longer available.`
      };
    }
    const availableStock = normalizeStock(product.stock);
    if (availableStock < quantity) {
      return {
        ok: false,
        status: 409,
        code: "OUT_OF_STOCK",
        message: availableStock <= 0
          ? `${product.name || "This product"} is out of stock.`
          : `Insufficient stock for ${product.name || "this product"}. Available: ${availableStock}.`
      };
    }
    adjustments.push({ product, quantity });
  }

  adjustments.forEach(({ product, quantity }) => {
    product.stock = normalizeStock(product.stock) - quantity;
  });

  order.inventoryReservation = normalizeInventoryReservation({
    deductedAt: options.at || new Date().toISOString(),
    releasedAt: null,
    releasedReason: ""
  });
  syncLegacyInventoryReservations(db, order, "reserved", options);

  return {
    ok: true,
    alreadyReserved: false,
    reservation: order.inventoryReservation
  };
}

function releaseInventoryForOrder(db, order, options = {}) {
  const reservation = ensureInventoryReservation(order);
  if (!reservation.deductedAt || reservation.releasedAt) {
    syncLegacyInventoryReservations(db, order, "released", options);
    return {
      ok: true,
      alreadyReleased: true,
      reservation
    };
  }

  for (const item of Array.isArray(order && order.items) ? order.items : []) {
    if (item && item.isGiftCard === true) {
      continue;
    }
    const product = (db.products || []).find((entry) => String(entry && entry.id ? entry.id : "") === String(item.productId || ""));
    if (!product) {
      continue;
    }
    product.stock = normalizeStock(product.stock) + normalizeQuantity(item.quantity, 1);
  }

  order.inventoryReservation = normalizeInventoryReservation({
    deductedAt: reservation.deductedAt,
    releasedAt: options.at || new Date().toISOString(),
    releasedReason: String(options.reason || "cancelled")
  });
  syncLegacyInventoryReservations(db, order, "released", options);

  return {
    ok: true,
    alreadyReleased: false,
    reservation: order.inventoryReservation
  };
}

function reReserveInventoryForOrder(db, order, options = {}) {
  const reservation = ensureInventoryReservation(order);
  if (!reservation.releasedAt) {
    return {
      ok: true,
      alreadyReserved: true,
      reservation
    };
  }

  const adjustments = [];
  const quantities = new Map();
  const names = new Map();
  for (const item of Array.isArray(order && order.items) ? order.items : []) {
    if (item && item.isGiftCard === true) {
      continue;
    }
    const productId = String(item && item.productId || "");
    const quantity = normalizeQuantity(item && item.quantity, 1);
    quantities.set(productId, (quantities.get(productId) || 0) + quantity);
    if (!names.has(productId)) {
      names.set(productId, String(item && item.name || ""));
    }
  }

  for (const [productId, quantity] of quantities) {
    const product = (db.products || []).find((entry) => String(entry && entry.id ? entry.id : "") === productId);
    if (!product) {
      return {
        ok: false,
        status: 404,
        message: `${names.get(productId) || "A product"} is no longer available to re-open this order.`
      };
    }
    const availableStock = normalizeStock(product.stock);
    if (availableStock < quantity) {
      return {
        ok: false,
        status: 409,
        code: "OUT_OF_STOCK",
        message: `Cannot re-open order. ${product.name || "A product"} only has ${availableStock} unit(s) available now.`
      };
    }
    adjustments.push({ product, quantity });
  }

  adjustments.forEach(({ product, quantity }) => {
    product.stock = normalizeStock(product.stock) - quantity;
  });

  order.inventoryReservation = normalizeInventoryReservation({
    deductedAt: reservation.deductedAt || options.at || new Date().toISOString(),
    releasedAt: null,
    releasedReason: ""
  });

  return {
    ok: true,
    alreadyReserved: false,
    reservation: order.inventoryReservation
  };
}

module.exports = {
  BASE_SHIPPING_CHARGE,
  COUPONS,
  TAX_RATE,
  buildOrderPricing,
  ensureInventoryReservation,
  evaluateCoupon,
  listPublicCoupons,
  normalizeCorporateOrderDetails,
  normalizeCouponCode,
  normalizeInventoryReservation,
  normalizeStock,
  releaseInventoryForOrder,
  reReserveInventoryForOrder,
  reserveInventoryForOrder,
  roundCurrency
};
