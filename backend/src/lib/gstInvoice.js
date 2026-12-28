/* ==========================================================================
   ElectroMart - GST invoice builder (Phase 81)
   --------------------------------------------------------------------------
   Pure, side-effect-free helpers that turn an order record into a printable
   GST tax invoice. The same module powers GET /api/invoices/:id and the
   `invoice.html` client, so the numbers a shopper prints always match the
   numbers the backend reports.

   Rules implemented:
     - Seller of record is always ElectroMart Retail Pvt. Ltd. (GSTIN
       07ABCDE1234F1Z5, Delhi state code 07).
     - HSN codes are category aware: mobile / smartphone -> 8517,
       laptop / computer / tablet -> 8471, otherwise the catalog hsnCode.
     - Intra-state supply (buyer state === Delhi) -> CGST 9% + SGST 9%.
       Inter-state supply -> IGST 18%.
     - Grand total stays in INR and is never multiplied / divided.
   ========================================================================== */
"use strict";

const {
  SNAPSHOT_SCHEMA_VERSION,
  TAX_POLICY_VERSION,
  fromPaise,
  verifySnapshotHash,
  reconcileSnapshotWithOrder,
  buildGstCreditNote,
  planPricingSnapshotBackfill,
  backfillPricingSnapshots
} = require("./orderPricingSnapshot");

const INVOICE_CURRENCY = "INR";

const SELLER_PROFILE = Object.freeze({
  legalName: "ElectroMart Retail Pvt. Ltd.",
  tradeName: "ElectroMart",
  website: "electromart.in",
  address: "Okhla Industrial Area Phase II, New Delhi, Delhi - 110020",
  city: "New Delhi",
  state: "Delhi",
  stateCode: "07",
  gstin: "07ABCDE1234F1Z5",
  pan: "ABCDE1234F",
  email: "billing@electromart.in",
  phone: "+91 11 4000 8100",
  country: "IN"
});

const HSN_MOBILE = "8517";
const HSN_COMPUTING = "8471";
const DEFAULT_GST_RATE = 18;
const PAYMENT_DUE_DAYS = 7;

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

function toAmount(value) {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0;
}

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function sum(values) {
  return values.reduce((total, value) => total + Number(value || 0), 0);
}

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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

/* --------------------------------------------------------------------------
   Place of supply / buyer state
   -------------------------------------------------------------------------- */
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

  // Longest first so "Andhra Pradesh" wins over a stray "Pradesh" token.
  const candidates = [...INDIAN_STATES].sort((left, right) => right.length - left.length);
  for (const state of candidates) {
    const pattern = new RegExp(`(^|[,\\s])${escapeRegExp(state)}($|[,\\s0-9])`, "i");
    if (pattern.test(text)) {
      return state;
    }
  }

  // Fallback: the second-last comma segment usually carries the state.
  const segments = text.split(",").map((part) => part.trim()).filter(Boolean);
  if (segments.length >= 2) {
    const candidate = segments[segments.length - 2].replace(/\b\d{5,6}\b/g, "").trim();
    if (candidate) {
      return normalizeStateName(candidate);
    }
  }
  return "";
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
  if (String(stateName || "").toLowerCase() === SELLER_PROFILE.state.toLowerCase()) {
    return SELLER_PROFILE.stateCode;
  }
  const codes = INDIAN_STATE_CODES;
  return codes[String(stateName || "").toLowerCase()] || "";
}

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

/* --------------------------------------------------------------------------
   HSN + GST rate resolution
   -------------------------------------------------------------------------- */
function resolveHsnCode({ item, product } = {}) {
  const source = item || {};
  const catalog = product || {};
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
    return HSN_MOBILE;
  }
  if (/laptop|notebook|computer|desktop|tablet|macbook|chromebook/.test(haystack)) {
    return HSN_COMPUTING;
  }
  return HSN_MOBILE;
}

function resolveGstRatePercent(item, product) {
  const candidates = [
    item && item.gstRate,
    product && product.gstRate
  ];
  for (const candidate of candidates) {
    const value = Number(candidate);
    if (!Number.isFinite(value) || value <= 0) {
      continue;
    }
    // Catalog records store 0.18; API payloads may already be 18.
    return value <= 1 ? round2(value * 100) : round2(value);
  }
  return DEFAULT_GST_RATE;
}

/* --------------------------------------------------------------------------
   Indian numbering words (Rupees ... Only)
   -------------------------------------------------------------------------- */
const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
  "Seventeen", "Eighteen", "Nineteen"
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function wordsBelowHundred(value) {
  const number = Math.floor(Number(value) || 0);
  if (number < 20) {
    return ONES[number];
  }
  const tens = Math.floor(number / 10);
  const ones = number % 10;
  return `${TENS[tens]}${ones ? ` ${ONES[ones]}` : ""}`.trim();
}

function wordsBelowThousand(value) {
  const number = Math.floor(Number(value) || 0);
  if (number < 100) {
    return wordsBelowHundred(number);
  }
  const hundreds = Math.floor(number / 100);
  const rest = number % 100;
  return `${ONES[hundreds]} Hundred${rest ? ` ${wordsBelowHundred(rest)}` : ""}`.trim();
}

function numberToIndianWords(value) {
  let number = Math.floor(Math.abs(Number(value) || 0));
  if (number === 0) {
    return "Zero";
  }
  const parts = [];
  const crore = Math.floor(number / 10000000);
  number %= 10000000;
  const lakh = Math.floor(number / 100000);
  number %= 100000;
  const thousand = Math.floor(number / 1000);
  number %= 1000;

  if (crore) parts.push(`${numberToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${wordsBelowHundred(lakh)} Lakh`);
  if (thousand) parts.push(`${wordsBelowThousand(thousand)} Thousand`);
  if (number) parts.push(wordsBelowThousand(number));
  return parts.join(" ").trim();
}

function formatAmountInWords(value) {
  const amount = toAmount(value);
  const rupees = Math.floor(amount);
  const paise = Math.round((amount - rupees) * 100);
  const rupeeWords = `${numberToIndianWords(rupees)} Rupee${rupees === 1 ? "" : "s"}`;
  if (!paise) {
    return `Rupees ${numberToIndianWords(rupees)} Only`;
  }
  return `Rupees ${numberToIndianWords(rupees)} and ${numberToIndianWords(paise)} Paise Only`;
}

/* --------------------------------------------------------------------------
   Phase 132 canonical snapshot invoice
   -------------------------------------------------------------------------- */
function buildCanonicalGstInvoice(order, snapshot, options = {}) {
  const o = order && typeof order === "object" ? order : {};
  const opts = options && typeof options === "object" ? options : {};
  if (!verifySnapshotHash(snapshot)) {
    const error = new Error("Frozen pricing snapshot hash verification failed.");
    error.code = "INVOICE_SNAPSHOT_HASH_MISMATCH";
    error.status = 409;
    throw error;
  }

  const reconciliationResult = reconcileSnapshotWithOrder(o, snapshot);
  const reconciliation = {
    source: "canonical_snapshot",
    status: reconciliationResult.driftDetected ? "drift_detected" : "reconciled",
    consistent: reconciliationResult.consistent,
    driftDetected: reconciliationResult.driftDetected,
    rejected: false,
    mismatches: reconciliationResult.mismatches,
    declared: {
      subtotal: toAmount(o.subtotal),
      shipping: toAmount(o.shipping),
      discount: toAmount(o.discount),
      tax: toAmount(o.tax),
      total: toAmount(o.total),
      couponDiscount: toAmount(o.couponDiscount),
      shippingCouponDiscount: toAmount(o.shippingCouponDiscount),
      loyaltyDiscount: toAmount(o.loyaltyDiscount),
      coinsDiscount: toAmount(o.coinsDiscount),
      exchangeDiscount: toAmount(o.exchangeDiscount)
    },
    computed: {
      subtotal: fromPaise(snapshot.totals.subtotalPaise),
      shipping: fromPaise(snapshot.shipping.grossPaise),
      discount: fromPaise(snapshot.discounts.couponPaise + snapshot.discounts.shippingCouponPaise),
      tax: fromPaise(snapshot.totals.gstPaise),
      total: fromPaise(snapshot.totals.grandTotalPaise),
      taxableValue: fromPaise(snapshot.totals.taxableValuePaise)
    },
    snapshotHash: snapshot.snapshotHash,
    schemaVersion: snapshot.schemaVersion,
    taxPolicyVersion: snapshot.taxPolicyVersion
  };
  if (reconciliationResult.driftDetected && opts.rejectDrift) {
    const error = new Error("Declared order pricing does not match the frozen pricing snapshot.");
    error.code = "INVOICE_DRIFT_DETECTED";
    error.status = 409;
    error.reconciliation = { ...reconciliation, rejected: true };
    throw error;
  }

  const totals = snapshot.totals || {};
  const discounts = snapshot.discounts || {};
  const shippingInfo = snapshot.shipping || {};
  const protectionPlans = snapshot.protectionPlans || {};
  const taxType = String(snapshot.taxType || "CGST_SGST");
  const intraState = taxType === "CGST_SGST";
  const placeOfSupply = String(snapshot.placeOfSupply || SELLER_PROFILE.state);
  const sellerState = String(snapshot.sellerState || SELLER_PROFILE.state);

  const lines = (Array.isArray(snapshot.lines) ? snapshot.lines : []).map((line, index) => {
    const raw = line && typeof line === "object" ? line : {};
    const gstRate = Number(raw.gstRatePercent) || 0;
    const item = {
      sl: index + 1,
      productId: String(raw.productId || ""),
      name: String(raw.name || "Item"),
      quantity: Number(raw.quantity || 1) || 1,
      unitPrice: fromPaise(raw.unitPricePaise),
      lineTotal: fromPaise(raw.grossPaise),
      discount: fromPaise(raw.discountPaise),
      couponDiscount: fromPaise(raw.couponDiscountPaise),
      postTaxDiscount: fromPaise(raw.postTaxDiscountPaise),
      taxableValue: fromPaise(raw.taxableValuePaise),
      hsnCode: String(raw.hsnCode || ""),
      gstRate,
      cgstRate: Number(raw.cgstRatePercent) || 0,
      cgstAmount: fromPaise(raw.cgstPaise),
      sgstRate: Number(raw.sgstRatePercent) || 0,
      sgstAmount: fromPaise(raw.sgstPaise),
      igstRate: Number(raw.igstRatePercent) || 0,
      igstAmount: fromPaise(raw.igstPaise),
      total: fromPaise(raw.totalPaise),
      isProtectionPlan: raw.isProtectionPlan === true
    };
    if (raw.parentProductId) {
      item.parentProductId = String(raw.parentProductId);
    }
    if (raw.protectionPlan && typeof raw.protectionPlan === "object") {
      item.protectionPlan = raw.protectionPlan;
    }
    return item;
  });

  const subtotal = fromPaise(totals.subtotalPaise);
  const taxableValue = fromPaise(totals.taxableValuePaise);
  const couponDiscount = fromPaise(discounts.couponPaise);
  const shippingCouponDiscount = fromPaise(discounts.shippingCouponPaise);
  const loyaltyDiscount = fromPaise(discounts.loyaltyPaise);
  const coinsDiscount = fromPaise(discounts.coinsPaise);
  const exchangeDiscount = fromPaise(discounts.exchangePaise);
  const discount = round2(couponDiscount + loyaltyDiscount + coinsDiscount + exchangeDiscount);
  const shipping = fromPaise(shippingInfo.grossPaise);
  const shippingNet = fromPaise(shippingInfo.netPaise);
  const cgstTotal = fromPaise(totals.cgstPaise);
  const sgstTotal = fromPaise(totals.sgstPaise);
  const igstTotal = fromPaise(totals.igstPaise);
  const gstTotal = fromPaise(totals.gstPaise);
  const grandTotal = fromPaise(totals.grandTotalPaise);
  const protectionPlanTotal = fromPaise(protectionPlans.totalPaise !== undefined ? protectionPlans.totalPaise : totals.protectionPlanPaise);
  const issuedAt = String(o.createdAt || snapshot.createdAt || o.updatedAt || new Date().toISOString());
  const invoiceDate = new Date(issuedAt);
  const dueDate = new Date(
    (Number.isNaN(invoiceDate.getTime()) ? new Date() : invoiceDate).getTime() + PAYMENT_DUE_DAYS * 86400000
  ).toISOString();
  const buyer = {
    name: String(o.customerName || o.customer && o.customer.name || "Customer"),
    email: String(o.customerEmail || o.customer && o.customer.email || ""),
    mobile: String(o.customerPhone || o.customer && o.customer.phone || ""),
    address: normalizeAddressText(o.shippingAddress),
    gstin: String(snapshot.buyerGstin || "").trim() || "URP",
    state: placeOfSupply,
    stateCode: stateCodeFor(placeOfSupply)
  };
  const breakdown = {
    subtotalPaise: Number(totals.subtotalPaise || 0),
    taxableValuePaise: Number(totals.taxableValuePaise || 0),
    couponDiscountPaise: Number(discounts.couponPaise || 0),
    shippingCouponPaise: Number(discounts.shippingCouponPaise || 0),
    loyaltyDiscountPaise: Number(discounts.loyaltyPaise || 0),
    coinsDiscountPaise: Number(discounts.coinsPaise || 0),
    exchangeDiscountPaise: Number(discounts.exchangePaise || 0),
    totalDiscountPaise: Number(discounts.couponPaise || 0) + Number(discounts.loyaltyPaise || 0) + Number(discounts.coinsPaise || 0) + Number(discounts.exchangePaise || 0),
    protectionPlanPaise: Number(protectionPlans.totalPaise !== undefined ? protectionPlans.totalPaise : totals.protectionPlanPaise || 0),
    shippingPaise: Number(shippingInfo.grossPaise || 0),
    shippingNetPaise: Number(shippingInfo.netPaise || 0),
    cgstPaise: Number(totals.cgstPaise || 0),
    sgstPaise: Number(totals.sgstPaise || 0),
    igstPaise: Number(totals.igstPaise || 0),
    gstPaise: Number(totals.gstPaise || 0),
    grandTotalPaise: Number(totals.grandTotalPaise || 0)
  };

  return {
    id: `INV-${o.id}`,
    invoiceNumber: `INV-${o.id}`,
    orderId: String(o.id || ""),
    status: String(o.status || ""),
    paymentStatus: String(o.paymentStatus || ""),
    paymentMethod: String(o.paymentMethod || ""),
    currency: INVOICE_CURRENCY,
    issuedAt,
    invoiceDate,
    dueDate,
    orderDate: issuedAt,
    customerName: buyer.name,
    shippingAddress: buyer.address,
    placeOfSupply,
    placeOfSupplyCode: stateCodeFor(placeOfSupply),
    taxType,
    seller: {
      legalName: SELLER_PROFILE.legalName,
      tradeName: SELLER_PROFILE.tradeName,
      address: SELLER_PROFILE.address,
      state: sellerState,
      stateCode: stateCodeFor(sellerState) || SELLER_PROFILE.stateCode,
      gstin: SELLER_PROFILE.gstin,
      pan: SELLER_PROFILE.pan,
      email: SELLER_PROFILE.email,
      phone: SELLER_PROFILE.phone
    },
    buyer,
    items: lines,
    subtotal,
    discount,
    couponDiscount,
    shippingCouponDiscount,
    loyaltyDiscount,
    coinsDiscount,
    exchangeDiscount,
    totalDiscount: discount,
    shipping,
    shippingNet,
    taxableValue,
    protectionPlanTotal,
    breakdown,
    cgstRate: intraState ? 9 : 0,
    sgstRate: intraState ? 9 : 0,
    igstRate: intraState ? 0 : 18,
    cgstTotal,
    sgstTotal,
    igstTotal,
    taxTotal: gstTotal,
    tax: gstTotal,
    gstRate: taxableValue > 0 ? round2((gstTotal / taxableValue) * 100) : 0,
    total: grandTotal,
    grandTotal,
    couponCode: String(snapshot.couponCode || o.couponCode || ""),
    couponCodes: Array.isArray(snapshot.couponCodes) ? snapshot.couponCodes : [],
    pricingSnapshot: snapshot,
    reconciliation,
    amountInWords: formatAmountInWords(grandTotal),
    declaration:
      "We declare that this invoice shows the actual price of the goods/services described and that all particulars are true and correct as per GST requirements."
  };
}

/* --------------------------------------------------------------------------
   Invoice builder (legacy deterministic fallback + Phase 132 canonical path)
   -------------------------------------------------------------------------- */
function attachCorporateInvoiceFields(invoice, order) {
  const o = order && typeof order === "object" ? order : {};
  const details = o.corporateDetails && typeof o.corporateDetails === "object" && !Array.isArray(o.corporateDetails)
    ? o.corporateDetails
    : null;
  if (!details) {
    return invoice;
  }
  const creditTerms = details.creditTerms && typeof details.creditTerms === "object"
    ? {
      requested: details.creditTerms.requested === true,
      termDays: Number(details.creditTerms.termDays || 30),
      status: String(details.creditTerms.status || "pending_approval")
    }
    : null;
  const buyer = invoice.buyer && typeof invoice.buyer === "object" ? { ...invoice.buyer } : {};
  if (details.companyName) {
    buyer.companyName = String(details.companyName).trim();
    buyer.name = buyer.companyName;
  }
  if (details.gstin && (!buyer.gstin || buyer.gstin === "URP")) {
    buyer.gstin = String(details.gstin).trim().toUpperCase();
  }
  if (details.billingAddress) {
    buyer.billingAddress = String(details.billingAddress).trim();
  }
  invoice.buyer = buyer;
  invoice.purchaseOrderNumber = String(details.poNumber || "").trim();
  invoice.creditTerms = creditTerms;
  invoice.bulkInvoiceRequested = details.requestBulkInvoice === true;
  if (creditTerms && creditTerms.requested) {
    invoice.paymentTerms = `Corporate Credit: ${creditTerms.termDays} days (${creditTerms.status.replace(/_/g, " ")})`;
  } else if (details.requestBulkInvoice === true) {
    invoice.paymentTerms = "Bulk invoice requested; payment due on receipt";
  }
  return invoice;
}

function buildGstInvoice(order = {}, options = {}) {
  const o = order && typeof order === "object" ? order : {};
  const opts = options && typeof options === "object" ? options : {};
  const snapshot = o.pricingSnapshot && typeof o.pricingSnapshot === "object" ? o.pricingSnapshot : null;
  const invoice = snapshot
    ? buildCanonicalGstInvoice(o, snapshot, opts)
    : buildLegacyGstInvoice(o, opts);
  return attachCorporateInvoiceFields(invoice, o);
}

function buildLegacyGstInvoice(order = {}, options = {}) {
  const o = order && typeof order === "object" ? order : {};
  const products = Array.isArray(options.products) ? options.products : [];
  const productMap = new Map();
  products.forEach((product) => {
    if (product && product.id !== undefined) {
      productMap.set(String(product.id), product);
    }
  });

  const rawItems = Array.isArray(o.items) ? o.items : [];
  // Phase 104: allow Seller Central to evaluate a non-Delhi warehouse state
  // and an explicitly resolved place of supply (for example PIN-derived).
  const sellerState = normalizeStateName(options.sellerState || options.warehouseState || o.warehouseState)
    || SELLER_PROFILE.state;
  const placeOfSupply = normalizeStateName(options.placeOfSupply)
    || extractStateName(o.shippingAddress)
    || sellerState;
  const intraState = String(placeOfSupply).toLowerCase() === sellerState.toLowerCase();

  const lines = rawItems.map((rawItem, index) => {
    const item = rawItem && typeof rawItem === "object" ? rawItem : {};
    const productId = String(item.productId || item.id || "");
    const product = productMap.get(productId) || null;
    const quantity = Number(item.quantity || item.qty || 1) || 1;
    const unitPrice = toAmount(item.price !== undefined ? item.price : item.unitPrice);
    const explicitLineTotal = item.lineTotal !== undefined
      ? item.lineTotal
      : item.total;
    const lineTotal = toAmount(explicitLineTotal !== undefined ? explicitLineTotal : unitPrice * quantity);
    const gstRate = resolveGstRatePercent(item, product);
    return {
      sl: index + 1,
      productId,
      name: String(item.name || (product && product.name) || item.title || "Item"),
      quantity,
      unitPrice,
      lineTotal,
      discount: 0,
      taxableValue: lineTotal,
      hsnCode: resolveHsnCode({ item, product }),
      gstRate,
      cgstRate: 0,
      cgstAmount: 0,
      sgstRate: 0,
      sgstAmount: 0,
      igstRate: 0,
      igstAmount: 0,
      total: lineTotal
    };
  });

  const grossLines = round2(sum(lines.map((line) => line.lineTotal)));
  const shipping = toAmount(o.shipping);
  // Phase 125: reconcile every checkout discount component exactly once.
  const couponDiscount = Math.max(0, toAmount(o.discount));
  const loyaltyDiscount = Math.max(0, toAmount(
    o.loyaltyDiscount !== undefined ? o.loyaltyDiscount : (o.loyalty && o.loyalty.discount)
  ));
  const coinsDiscount = Math.max(0, toAmount(o.coinsDiscount));
  const exchangeDiscount = Math.max(0, toAmount(o.exchangeDiscount));
  const combinedDiscount = round2(couponDiscount + loyaltyDiscount + coinsDiscount + exchangeDiscount);
  const discountInput = Math.min(combinedDiscount, grossLines > 0 ? grossLines : combinedDiscount);
  const discount = Math.max(0, discountInput);

  // Allocate the order-level discount proportionally across line items.
  if (grossLines > 0 && discount > 0) {
    let remaining = discount;
    lines.forEach((line, index) => {
      const isLast = index === lines.length - 1;
      const share = isLast
        ? round2(Math.min(line.lineTotal, remaining))
        : round2(Math.min(line.lineTotal, (discount * line.lineTotal) / grossLines));
      line.discount = share;
      line.taxableValue = round2(Math.max(0, line.lineTotal - share));
      remaining = round2(Math.max(0, remaining - share));
    });
  }

  const taxableValue = round2(sum(lines.map((line) => line.taxableValue)));

  // The stored order tax is authoritative; fall back to an 18% computation.
  const declaredTax = toAmount(o.tax);
  const computedTax = round2(sum(lines.map((line) => (line.taxableValue * line.gstRate) / 100)));
  const taxTotal = declaredTax > 0 ? declaredTax : computedTax;

  // Allocate GST proportionally to each line's taxable value x rate.
  const weights = lines.map((line) => line.taxableValue * (line.gstRate / 100));
  const weightSum = sum(weights);
  let remainingTax = taxTotal;
  lines.forEach((line, index) => {
    const isLast = index === lines.length - 1;
    let lineTax;
    if (isLast) {
      lineTax = round2(Math.max(0, remainingTax));
    } else if (weightSum > 0) {
      lineTax = round2((taxTotal * weights[index]) / weightSum);
    } else if (lines.length > 0) {
      lineTax = round2(taxTotal / lines.length);
    } else {
      lineTax = 0;
    }
    lineTax = round2(Math.min(lineTax, Math.max(0, remainingTax)));
    remainingTax = round2(Math.max(0, remainingTax - lineTax));

    const halfRate = round2(line.gstRate / 2);
    if (intraState) {
      const cgst = round2(lineTax / 2);
      line.cgstRate = halfRate;
      line.cgstAmount = cgst;
      line.sgstRate = halfRate;
      line.sgstAmount = round2(lineTax - cgst);
      line.igstRate = 0;
      line.igstAmount = 0;
    } else {
      line.cgstRate = 0;
      line.cgstAmount = 0;
      line.sgstRate = 0;
      line.sgstAmount = 0;
      line.igstRate = round2(line.gstRate);
      line.igstAmount = lineTax;
    }
    line.total = round2(line.taxableValue + lineTax);
  });

  // Guard: the last line absorbs any rounding residue so totals reconcile.
  if (lines.length > 0) {
    const allocatedTax = round2(sum(lines.map((line) => line.cgstAmount + line.sgstAmount + line.igstAmount)));
    const residue = round2(taxTotal - allocatedTax);
    if (residue !== 0) {
      const last = lines[lines.length - 1];
      if (intraState) {
        last.sgstAmount = round2(last.sgstAmount + residue);
      } else {
        last.igstAmount = round2(last.igstAmount + residue);
      }
      last.total = round2(last.taxableValue + last.cgstAmount + last.sgstAmount + last.igstAmount);
    }
  }

  const gstTotal = round2(sum(lines.map((line) => line.cgstAmount + line.sgstAmount + line.igstAmount)));
  const cgstTotal = round2(sum(lines.map((line) => line.cgstAmount)));
  const sgstTotal = round2(sum(lines.map((line) => line.sgstAmount)));
  const igstTotal = round2(sum(lines.map((line) => line.igstAmount)));
  const declaredTotal = toAmount(o.total);
  const grandTotal = declaredTotal > 0 ? declaredTotal : round2(taxableValue + shipping + gstTotal);
  const issuedAt = String(o.createdAt || o.updatedAt || new Date().toISOString());
  const invoiceDate = new Date(issuedAt);
  const dueDate = new Date(
    (Number.isNaN(invoiceDate.getTime()) ? new Date() : invoiceDate).getTime() + PAYMENT_DUE_DAYS * 86400000
  ).toISOString();

  const buyer = {
    name: String(o.customerName || o.customer && o.customer.name || "Customer"),
    email: String(o.customerEmail || o.customer && o.customer.email || ""),
    mobile: String(o.customerPhone || o.customer && o.customer.phone || ""),
    address: normalizeAddressText(o.shippingAddress),
    gstin: String(o.buyerGstin || o.customerGstin || "").trim() || "URP",
    state: placeOfSupply,
    stateCode: stateCodeFor(placeOfSupply)
  };

  // Phase 132: deterministic legacy reconciliation. Declared order fields are
  // compared with the pure legacy computation so drifted records can be
  // flagged (or rejected) without rewriting the pinned legacy invoice math.
  const legacyDeclared = {
    subtotal: toAmount(o.subtotal),
    shipping: toAmount(o.shipping),
    discount: toAmount(o.discount),
    tax: toAmount(o.tax),
    total: toAmount(o.total)
  };
  const legacyComputed = {
    subtotal: grossLines,
    shipping,
    discount,
    tax: computedTax,
    total: round2(taxableValue + shipping + computedTax)
  };
  const legacyMismatches = [];
  const addLegacyMismatch = (field, declared, computed) => {
    if (Math.abs(round2(declared) - round2(computed)) >= 0.005) {
      legacyMismatches.push({ field, declared, computed });
    }
  };
  const hasDeclared = (value) => value !== undefined && value !== null && value !== "";
  if (hasDeclared(o.subtotal)) addLegacyMismatch("subtotal", legacyDeclared.subtotal, legacyComputed.subtotal);
  if (hasDeclared(o.shipping)) addLegacyMismatch("shipping", legacyDeclared.shipping, legacyComputed.shipping);
  if (hasDeclared(o.tax) && legacyDeclared.tax > 0) addLegacyMismatch("tax", legacyDeclared.tax, legacyComputed.tax);
  if (hasDeclared(o.total) && legacyDeclared.total > 0) addLegacyMismatch("total", legacyDeclared.total, legacyComputed.total);
  const legacyReconciliation = {
    source: "legacy_fallback",
    status: "legacy_fallback",
    consistent: legacyMismatches.length === 0,
    driftDetected: legacyMismatches.length > 0,
    rejected: false,
    mismatches: legacyMismatches,
    declared: legacyDeclared,
    computed: legacyComputed,
    snapshotHash: null,
    schemaVersion: null,
    taxPolicyVersion: TAX_POLICY_VERSION
  };
  if (legacyReconciliation.driftDetected && options.rejectDrift) {
    const error = new Error("Declared order pricing does not match the legacy invoice computation.");
    error.code = "INVOICE_DRIFT_DETECTED";
    error.status = 409;
    error.reconciliation = { ...legacyReconciliation, rejected: true };
    throw error;
  }

  return {
    id: `INV-${o.id}`,
    invoiceNumber: `INV-${o.id}`,
    orderId: String(o.id || ""),
    status: String(o.status || ""),
    paymentStatus: String(o.paymentStatus || ""),
    paymentMethod: String(o.paymentMethod || ""),
    currency: INVOICE_CURRENCY,
    issuedAt,
    invoiceDate,
    dueDate,
    orderDate: issuedAt,
    customerName: buyer.name,
    shippingAddress: buyer.address,
    placeOfSupply,
    placeOfSupplyCode: stateCodeFor(placeOfSupply),
    taxType: intraState ? "CGST_SGST" : "IGST",
    seller: {
      legalName: SELLER_PROFILE.legalName,
      tradeName: SELLER_PROFILE.tradeName,
      address: SELLER_PROFILE.address,
      state: sellerState,
      stateCode: stateCodeFor(sellerState) || SELLER_PROFILE.stateCode,
      gstin: SELLER_PROFILE.gstin,
      pan: SELLER_PROFILE.pan,
      email: SELLER_PROFILE.email,
      phone: SELLER_PROFILE.phone
    },
    buyer,
    items: lines,
    subtotal: grossLines,
    discount,
    couponDiscount,
    loyaltyDiscount,
    coinsDiscount,
    exchangeDiscount,
    totalDiscount: discount,
    shipping,
    taxableValue,
    cgstRate: intraState ? 9 : 0,
    sgstRate: intraState ? 9 : 0,
    igstRate: intraState ? 0 : 18,
    cgstTotal,
    sgstTotal,
    igstTotal,
    taxTotal: gstTotal,
    tax: gstTotal,
    gstRate: taxableValue > 0 ? round2((gstTotal / taxableValue) * 100) : 0,
    total: grandTotal,
    grandTotal,
    reconciliation: legacyReconciliation,
    amountInWords: formatAmountInWords(grandTotal),
    declaration:
      "We declare that this invoice shows the actual price of the goods/services described and that all particulars are true and correct as per GST requirements."
  };
}

module.exports = {
  INVOICE_CURRENCY,
  SELLER_PROFILE,
  INDIAN_STATES,
  INDIAN_STATE_CODES,
  PAYMENT_DUE_DAYS,
  HSN_MOBILE,
  HSN_COMPUTING,
  DEFAULT_GST_RATE,
  SNAPSHOT_SCHEMA_VERSION,
  TAX_POLICY_VERSION,
  normalizeStateName,
  stateCodeFor,
  extractStateName,
  resolveHsnCode,
  resolveGstRatePercent,
  numberToIndianWords,
  formatAmountInWords,
  buildGstInvoice,
  buildGstCreditNote,
  planPricingSnapshotBackfill,
  backfillPricingSnapshots
};
