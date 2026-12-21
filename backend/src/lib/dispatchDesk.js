/* ==========================================================================
   ElectroMart - Phase 104 National Order Operations & Dispatch Desk helpers
   --------------------------------------------------------------------------
   Pure, side-effect-free building blocks shared by the dispatch API routes and
   the Seller Central Dispatch Desk UI:

     - Pan-India courier partners (Delhivery, BlueDart, Shiprocket, DTDC,
       Ecom Express), AWB generation + validation and manifest numbering.
     - PIN-code -> Indian state inference so inter-state (IGST) vs intra-state
       (CGST + SGST) can be derived from the shipping PIN even when the order
       has no explicit state field.
     - Dispatch lifecycle: Confirmed -> Packed -> Manifested -> In Transit ->
       Out for Delivery -> Delivered.
     - Enhanced GST tax invoice built on top of the Phase 81 invoice engine,
       including seller warehouse state, optional B2B GSTIN validation, HSN
       summary, tax split and INR amount in words, plus a printable HTML view.
     - Dispatch / AWB customer alert templates in all 11 Indian languages.

   No third-party marketplace branding. All amounts remain in Indian Rupees.
   ========================================================================== */
"use strict";

const {
  SELLER_PROFILE,
  INDIAN_STATES,
  INDIAN_STATE_CODES,
  normalizeStateName,
  stateCodeFor,
  extractStateName,
  formatAmountInWords,
  buildGstInvoice
} = require("./gstInvoice");

const INDIAN_LANGUAGES = Object.freeze([
  "en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"
]);

const COURIER_PARTNERS = Object.freeze([
  Object.freeze({
    id: "delhivery",
    name: "Delhivery",
    code: "DLV",
    awbPrefix: "DLV",
    serviceLevels: ["Surface", "Express", "Air"],
    trackingUrl: "https://www.delhivery.com/track/package/{awb}"
  }),
  Object.freeze({
    id: "bluedart",
    name: "BlueDart",
    code: "BDT",
    awbPrefix: "BD",
    serviceLevels: ["Air", "Express", "Surface"],
    trackingUrl: "https://www.bluedart.com/tracking/{awb}"
  }),
  Object.freeze({
    id: "shiprocket",
    name: "Shiprocket",
    code: "SRK",
    awbPrefix: "SR",
    serviceLevels: ["Surface", "Express", "Air"],
    trackingUrl: "https://www.shiprocket.in/shipment-tracking/{awb}"
  }),
  Object.freeze({
    id: "dtdc",
    name: "DTDC",
    code: "DTD",
    awbPrefix: "DTDC",
    serviceLevels: ["Surface", "Express"],
    trackingUrl: "https://www.dtdc.in/tracking/tracking.asp?strCnno={awb}"
  }),
  Object.freeze({
    id: "ecom-express",
    name: "Ecom Express",
    code: "ECM",
    awbPrefix: "EE",
    serviceLevels: ["Surface", "Express"],
    trackingUrl: "https://www.ecomexpress.in/tracking/?awb_field={awb}"
  })
]);

const DISPATCH_STAGES = Object.freeze([
  "confirmed",
  "packed",
  "manifested",
  "in_transit",
  "out_for_delivery",
  "delivered"
]);

const DISPATCH_STAGE_LABELS = Object.freeze({
  confirmed: "Confirmed",
  packed: "Packed",
  manifested: "Manifested",
  in_transit: "In Transit",
  out_for_delivery: "Out for Delivery",
  delivered: "Delivered",
  cancelled: "Cancelled"
});

const DISPATCH_STAGE_TO_ORDER_STATUS = Object.freeze({
  confirmed: "processing",
  packed: "packed",
  manifested: "packed",
  in_transit: "shipped",
  out_for_delivery: "out_for_delivery",
  delivered: "delivered",
  cancelled: "cancelled"
});

const ORDER_STATUS_TO_DISPATCH_STAGE = Object.freeze({
  pending: "confirmed",
  processing: "confirmed",
  confirmed: "confirmed",
  packed: "packed",
  manifested: "manifested",
  shipped: "in_transit",
  in_transit: "in_transit",
  out_for_delivery: "out_for_delivery",
  delivered: "delivered",
  cancelled: "cancelled"
});

const STAGE_ALIASES = Object.freeze({
  confirmed: "confirmed",
  processing: "confirmed",
  order_confirmed: "confirmed",
  pending: "confirmed",
  packed: "packed",
  pack: "packed",
  ready_to_ship: "packed",
  manifested: "manifested",
  manifest: "manifested",
  in_transit: "in_transit",
  shipped: "in_transit",
  ship: "in_transit",
  out_for_delivery: "out_for_delivery",
  outfordelivery: "out_for_delivery",
  delivered: "delivered",
  completed: "delivered",
  cancelled: "cancelled",
  canceled: "cancelled"
});

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

/* --------------------------------------------------------------------------
   PIN code -> state inference (first two digits of Indian PIN codes)
   -------------------------------------------------------------------------- */
const PIN_PREFIX_STATE = Object.freeze({
  11: "Delhi",
  12: "Haryana",
  13: "Haryana",
  14: "Punjab",
  15: "Punjab",
  16: "Punjab",
  17: "Himachal Pradesh",
  18: "Jammu and Kashmir",
  19: "Jammu and Kashmir",
  20: "Uttar Pradesh",
  21: "Uttar Pradesh",
  22: "Uttar Pradesh",
  23: "Uttar Pradesh",
  24: "Uttar Pradesh",
  25: "Uttar Pradesh",
  26: "Uttar Pradesh",
  27: "Uttar Pradesh",
  28: "Uttar Pradesh",
  30: "Rajasthan",
  31: "Rajasthan",
  32: "Rajasthan",
  33: "Rajasthan",
  34: "Rajasthan",
  36: "Gujarat",
  37: "Gujarat",
  38: "Gujarat",
  39: "Gujarat",
  40: "Maharashtra",
  41: "Maharashtra",
  42: "Maharashtra",
  43: "Maharashtra",
  44: "Maharashtra",
  45: "Madhya Pradesh",
  46: "Madhya Pradesh",
  47: "Madhya Pradesh",
  48: "Madhya Pradesh",
  49: "Chhattisgarh",
  50: "Telangana",
  51: "Andhra Pradesh",
  52: "Andhra Pradesh",
  53: "Andhra Pradesh",
  56: "Karnataka",
  57: "Karnataka",
  58: "Karnataka",
  59: "Karnataka",
  60: "Tamil Nadu",
  61: "Tamil Nadu",
  62: "Tamil Nadu",
  63: "Tamil Nadu",
  64: "Tamil Nadu",
  67: "Kerala",
  68: "Kerala",
  69: "Kerala",
  70: "West Bengal",
  71: "West Bengal",
  72: "West Bengal",
  73: "West Bengal",
  74: "West Bengal",
  75: "Odisha",
  76: "Odisha",
  77: "Odisha",
  78: "Assam",
  79: "Assam",
  80: "Bihar",
  81: "Bihar",
  82: "Bihar",
  83: "Bihar",
  84: "Bihar",
  85: "Bihar",
  90: "Uttar Pradesh",
  91: "Uttar Pradesh",
  92: "Uttar Pradesh",
  93: "Uttar Pradesh",
  94: "Uttar Pradesh",
  95: "Uttar Pradesh",
  96: "Uttar Pradesh",
  97: "Uttar Pradesh",
  98: "Uttar Pradesh",
  99: "Uttar Pradesh"
});

const NE_PIN_STATE = Object.freeze({
  790: "Arunachal Pradesh",
  791: "Arunachal Pradesh",
  792: "Arunachal Pradesh",
  793: "Meghalaya",
  794: "Meghalaya",
  795: "Manipur",
  796: "Mizoram",
  797: "Nagaland",
  798: "Tripura"
});

/* --------------------------------------------------------------------------
   Basic helpers
   -------------------------------------------------------------------------- */
function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatInr(value) {
  const amount = Number(value);
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return `\u20B9${safe.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2
    })}`;
  } catch (error) {
    return `\u20B9${safe.toFixed(2)}`;
  }
}

function normalizeLanguage(value) {
  const lang = String(value || "en").trim().toLowerCase();
  return INDIAN_LANGUAGES.includes(lang) ? lang : "en";
}

/* --------------------------------------------------------------------------
   Courier partner + AWB + manifest helpers
   -------------------------------------------------------------------------- */
function listCourierPartners() {
  return COURIER_PARTNERS.map((partner) => ({ ...partner, serviceLevels: [...partner.serviceLevels] }));
}

function findCourierPartner(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) {
    return null;
  }
  const normalized = raw.replace(/[\s_]+/g, "-");
  return COURIER_PARTNERS.find((partner) => {
    return partner.id === normalized
      || partner.id === raw
      || partner.name.toLowerCase() === raw
      || partner.code.toLowerCase() === raw
      || partner.awbPrefix.toLowerCase() === raw
      || partner.name.toLowerCase().replace(/[\s-]+/g, "") === raw.replace(/[\s-]+/g, "");
  }) || null;
}

function normalizeAwb(value) {
  return String(value || "").trim().toUpperCase().replace(/\s+/g, "");
}

function validateAwb(value, courierId) {
  const awb = normalizeAwb(value);
  if (!awb) {
    return { ok: false, awb: "", message: "AWB tracking number is required." };
  }
  if (awb.length < 8 || awb.length > 32) {
    return { ok: false, awb, message: "AWB tracking number must be 8 to 32 characters long." };
  }
  if (!/^[A-Z0-9][A-Z0-9-]*[A-Z0-9]$/.test(awb)) {
    return { ok: false, awb, message: "AWB tracking number may contain only letters, digits and hyphens." };
  }
  const partner = courierId ? findCourierPartner(courierId) : null;
  if (partner && !awb.startsWith(partner.awbPrefix) && !/^\d{8,}$/.test(awb)) {
    // Allow carrier-format numeric AWBs; otherwise recommend the partner prefix.
    if (!awb.startsWith("EM")) {
      return {
        ok: false,
        awb,
        message: `AWB for ${partner.name} should start with ${partner.awbPrefix} (or be an 8+ digit carrier number).`
      };
    }
  }
  return { ok: true, awb, message: "" };
}

function generateAwb(courierId, existingAwbs = []) {
  const partner = findCourierPartner(courierId) || COURIER_PARTNERS[0];
  const existing = new Set((Array.isArray(existingAwbs) ? existingAwbs : []).map(normalizeAwb));
  const now = new Date();
  const datePart = [
    String(now.getUTCFullYear()).slice(-2),
    String(now.getUTCMonth() + 1).padStart(2, "0"),
    String(now.getUTCDate()).padStart(2, "0")
  ].join("");
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const randomPart = String(Math.floor(100000 + Math.random() * 900000));
    const candidate = `${partner.awbPrefix}${datePart}${randomPart}`;
    if (!existing.has(candidate)) {
      return candidate;
    }
  }
  return `${partner.awbPrefix}${Date.now().toString().slice(-10)}`;
}

function generateManifestNumber() {
  const now = new Date();
  const stamp = [
    now.getUTCFullYear(),
    String(now.getUTCMonth() + 1).padStart(2, "0"),
    String(now.getUTCDate()).padStart(2, "0")
  ].join("");
  const randomPart = String(Math.floor(1000 + Math.random() * 9000));
  return `MAN-${stamp}-${randomPart}`;
}

/* --------------------------------------------------------------------------
   Address / PIN / state resolution
   -------------------------------------------------------------------------- */
function extractPincode(order = {}) {
  const candidates = [
    order && order.shippingAddress && typeof order.shippingAddress === "object"
      ? (order.shippingAddress.pincode || order.shippingAddress.pinCode || order.shippingAddress.zip)
      : "",
    order && order.customer && order.customer.pincode,
    order && order.pincode,
    order && typeof order.shippingAddress === "string" ? order.shippingAddress : "",
    order && order.customer && typeof order.customer.address === "string" ? order.customer.address : ""
  ];
  for (const candidate of candidates) {
    const match = String(candidate || "").match(/\b([1-9][0-9]{5})\b/);
    if (match) {
      return match[1];
    }
  }
  return "";
}

function inferStateFromPincode(pincode) {
  const pin = String(pincode || "").trim();
  if (!/^[1-9][0-9]{5}$/.test(pin)) {
    return "";
  }
  const firstThree = pin.slice(0, 3);
  if (NE_PIN_STATE[firstThree]) {
    return NE_PIN_STATE[firstThree];
  }
  const firstTwo = Number(pin.slice(0, 2));
  return PIN_PREFIX_STATE[firstTwo] || "";
}

function resolvePlaceOfSupply(order = {}, options = {}) {
  const address = order && order.shippingAddress;
  const explicitState = options.placeOfSupply
    || (address && typeof address === "object" && (address.state || address.stateName))
    || (order && order.customer && order.customer.state)
    || (order && order.placeOfSupply)
    || "";
  const normalizedExplicit = normalizeStateName(explicitState);
  if (normalizedExplicit) {
    return normalizedExplicit;
  }
  const extracted = extractStateName(address);
  if (extracted) {
    const normalizedExtracted = normalizeStateName(extracted);
    const isKnownState = INDIAN_STATES.some((state) => state.toLowerCase() === String(normalizedExtracted || "").toLowerCase());
    if (isKnownState) {
      return normalizedExtracted;
    }
  }
  const pinState = inferStateFromPincode(extractPincode(order));
  if (pinState) {
    return pinState;
  }
  return normalizeStateName(options.fallbackState || SELLER_PROFILE.state) || SELLER_PROFILE.state;
}

function resolveWarehouseState(order = {}, options = {}) {
  const raw = options.warehouseState
    || (order && order.warehouseState)
    || (order && order.dispatch && order.dispatch.warehouseState)
    || (order && order.fulfillmentWarehouseState)
    || SELLER_PROFILE.state;
  return normalizeStateName(raw) || SELLER_PROFILE.state;
}

/* --------------------------------------------------------------------------
   Dispatch lifecycle
   -------------------------------------------------------------------------- */
function normalizeDispatchStage(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) {
    return "";
  }
  if (DISPATCH_STAGES.includes(raw)) {
    return raw;
  }
  const canonical = raw.replace(/[\s-]+/g, "_");
  if (DISPATCH_STAGES.includes(canonical) || canonical === "cancelled") {
    return canonical;
  }
  return STAGE_ALIASES[raw] || STAGE_ALIASES[canonical] || "";
}

function resolveDispatchStage(order = {}) {
  const explicit = normalizeDispatchStage(order && order.dispatchStage);
  if (explicit) {
    return explicit;
  }
  const mapped = normalizeDispatchStage(order && order.status);
  return mapped || "confirmed";
}

function stageToOrderStatus(stage) {
  const normalized = normalizeDispatchStage(stage);
  return DISPATCH_STAGE_TO_ORDER_STATUS[normalized] || "processing";
}

function validateDispatchTransition(currentStage, nextStage) {
  const current = normalizeDispatchStage(currentStage) || "confirmed";
  const next = normalizeDispatchStage(nextStage);
  if (!next) {
    return { ok: false, message: "Invalid dispatch stage." };
  }
  if (current === "cancelled") {
    return { ok: false, message: "Cancelled orders cannot be moved in the dispatch desk." };
  }
  if (next === "cancelled") {
    return { ok: false, message: "Use the order status endpoint to cancel an order." };
  }
  if (current === next) {
    return { ok: true, value: next };
  }
  const currentIndex = DISPATCH_STAGES.indexOf(current);
  const nextIndex = DISPATCH_STAGES.indexOf(next);
  if (currentIndex === -1 || nextIndex === -1) {
    return { ok: false, message: "Invalid dispatch stage transition." };
  }
  if (nextIndex < currentIndex) {
    return { ok: false, message: `Cannot move an order backward from ${DISPATCH_STAGE_LABELS[current]} to ${DISPATCH_STAGE_LABELS[next]}.` };
  }
  return { ok: true, value: next };
}

function stageRequiresAwb(stage) {
  return ["manifested", "in_transit", "out_for_delivery", "delivered"].includes(normalizeDispatchStage(stage));
}

/* --------------------------------------------------------------------------
   GST invoice engine (IGST vs CGST + SGST)
   -------------------------------------------------------------------------- */
function normalizeGstin(value) {
  const raw = String(value || "").trim().toUpperCase();
  return raw;
}

function isValidGstin(value) {
  return GSTIN_REGEX.test(normalizeGstin(value));
}

function buildDispatchInvoice(order = {}, options = {}) {
  const warehouseState = resolveWarehouseState(order, options);
  const placeOfSupply = resolvePlaceOfSupply(order, {
    placeOfSupply: options.placeOfSupply,
    fallbackState: warehouseState
  });
  const products = Array.isArray(options.products) ? options.products : [];
  const invoice = buildGstInvoice(order, {
    products,
    sellerState: warehouseState,
    placeOfSupply
  });

  const rawBuyerGstin = normalizeGstin(
    options.buyerGstin
    || order.buyerGstin
    || order.customerGstin
    || (order.customer && order.customer.gstin)
    || (order.shippingAddress && typeof order.shippingAddress === "object" && order.shippingAddress.gstin)
    || ""
  );
  const buyerGstinValid = isValidGstin(rawBuyerGstin);
  invoice.buyer.gstin = buyerGstinValid ? rawBuyerGstin : "URP";
  invoice.buyer.gstinStatus = buyerGstinValid ? "valid" : (rawBuyerGstin ? "invalid" : "unregistered");
  invoice.buyer.businessName = String(
    order.businessName
    || order.companyName
    || (order.customer && order.customer.companyName)
    || ""
  ).trim();

  const isIntraState = invoice.taxType === "CGST_SGST";
  invoice.warehouse = {
    name: String(options.warehouseName || order.warehouseName || "ElectroMart Delhi Fulfilment Centre"),
    state: warehouseState,
    stateCode: stateCodeFor(warehouseState),
    gstin: SELLER_PROFILE.gstin
  };
  invoice.warehouseState = warehouseState;
  invoice.warehouseStateCode = stateCodeFor(warehouseState);
  invoice.sellerGstin = SELLER_PROFILE.gstin;
  invoice.buyerGstin = invoice.buyer.gstin;
  invoice.taxTypeLabel = isIntraState ? "CGST + SGST" : "IGST";
  invoice.isInterState = !isIntraState;
  invoice.invoiceType = buyerGstinValid ? "B2B" : "B2C";
  invoice.amountInWords = formatAmountInWords(invoice.grandTotal || invoice.total || 0);
  invoice.hsnSummary = buildHsnSummary(invoice.items || []);
  invoice.dispatch = {
    courierName: String(order.courierName || order.courier || (order.dispatch && order.dispatch.courierName) || ""),
    trackingNumber: String(order.trackingNumber || order.awb || (order.dispatch && order.dispatch.awb) || ""),
    estimatedDelivery: String(order.estimatedDelivery || (order.dispatch && order.dispatch.estimatedDelivery) || ""),
    stage: resolveDispatchStage(order),
    manifestId: String(order.manifestId || (order.dispatch && order.dispatch.manifestId) || "")
  };
  invoice.printedAt = new Date().toISOString();
  return invoice;
}

function buildHsnSummary(items = []) {
  const groups = new Map();
  items.forEach((item) => {
    const hsn = String(item.hsnCode || item.hsnSac || "").trim() || "8517";
    const rate = round2(Number(item.gstRate || 0));
    const key = `${hsn}|${rate}`;
    const existing = groups.get(key) || {
      hsnCode: hsn,
      gstRate: rate,
      taxableValue: 0,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      total: 0
    };
    existing.taxableValue = round2(existing.taxableValue + Number(item.taxableValue || 0));
    existing.cgstAmount = round2(existing.cgstAmount + Number(item.cgstAmount || 0));
    existing.sgstAmount = round2(existing.sgstAmount + Number(item.sgstAmount || 0));
    existing.igstAmount = round2(existing.igstAmount + Number(item.igstAmount || 0));
    existing.total = round2(existing.total + Number(item.total || 0));
    groups.set(key, existing);
  });
  return Array.from(groups.values());
}

function renderInvoiceHtml(invoice = {}) {
  const inv = invoice && typeof invoice === "object" ? invoice : {};
  const items = Array.isArray(inv.items) ? inv.items : [];
  const seller = inv.seller || {};
  const buyer = inv.buyer || {};
  const warehouse = inv.warehouse || {};
  const dispatch = inv.dispatch || {};
  const isIntra = inv.taxType === "CGST_SGST";

  const itemRows = items.map((item, index) => `
      <tr>
        <td class="num">${index + 1}</td>
        <td>
          <strong>${escapeHtml(item.name || "Item")}</strong><br />
          <span class="muted">SKU: ${escapeHtml(item.productId || "N/A")}</span>
        </td>
        <td class="num">${escapeHtml(item.hsnCode || "8517")}</td>
        <td class="num">${escapeHtml(item.quantity || 1)}</td>
        <td class="num">${escapeHtml(formatInr(item.unitPrice || 0))}</td>
        <td class="num">${escapeHtml(formatInr(item.taxableValue || 0))}</td>
        <td class="num">${escapeHtml(item.gstRate || 0)}%</td>
        <td class="num">${escapeHtml(formatInr(item.cgstAmount || 0))}</td>
        <td class="num">${escapeHtml(formatInr(item.sgstAmount || 0))}</td>
        <td class="num">${escapeHtml(formatInr(item.igstAmount || 0))}</td>
        <td class="num"><strong>${escapeHtml(formatInr(item.total || 0))}</strong></td>
      </tr>
    `).join("");

  const hsnRows = (Array.isArray(inv.hsnSummary) ? inv.hsnSummary : []).map((row) => `
      <tr>
        <td>${escapeHtml(row.hsnCode)}</td>
        <td class="num">${escapeHtml(row.gstRate)}%</td>
        <td class="num">${escapeHtml(formatInr(row.taxableValue))}</td>
        <td class="num">${escapeHtml(formatInr(row.cgstAmount))}</td>
        <td class="num">${escapeHtml(formatInr(row.sgstAmount))}</td>
        <td class="num">${escapeHtml(formatInr(row.igstAmount))}</td>
        <td class="num"><strong>${escapeHtml(formatInr(row.total))}</strong></td>
      </tr>
    `).join("");

  const taxRows = isIntra
    ? `
        <tr><td>CGST Total</td><td class="num">${escapeHtml(formatInr(inv.cgstTotal || 0))}</td></tr>
        <tr><td>SGST Total</td><td class="num">${escapeHtml(formatInr(inv.sgstTotal || 0))}</td></tr>
      `
    : `<tr><td>IGST Total</td><td class="num">${escapeHtml(formatInr(inv.igstTotal || 0))}</td></tr>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>ElectroMart GST Tax Invoice ${escapeHtml(inv.invoiceNumber || "")}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; padding: 24px; font-family: Arial, Helvetica, sans-serif; color: #0f172a; background: #f8fafc; }
    .sheet { max-width: 1080px; margin: 0 auto; background: #ffffff; border: 1px solid #dbe3ec; border-radius: 12px; padding: 28px; }
    .top { display: flex; justify-content: space-between; gap: 20px; border-bottom: 2px solid #0f172a; padding-bottom: 16px; }
    .brand { font-size: 1.6rem; font-weight: 800; color: #0f172a; margin: 0; }
    .tag { font-size: 0.78rem; color: #475569; margin-top: 4px; }
    .title { text-align: right; }
    .title h1 { margin: 0; font-size: 1.25rem; letter-spacing: 0.5px; color: #0f172a; }
    .badge { display: inline-block; margin-top: 6px; padding: 4px 10px; border-radius: 999px; background: #eef2ff; color: #1e3a8a; font-size: 0.75rem; font-weight: 700; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; margin-top: 18px; }
    .box { border: 1px solid #dbe3ec; border-radius: 10px; padding: 12px 14px; font-size: 0.84rem; line-height: 1.55; background: #fbfdff; }
    .box h2 { margin: 0 0 6px; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.4px; color: #475569; }
    .meta { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-top: 14px; font-size: 0.8rem; }
    .meta div { border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px; background: #ffffff; }
    .meta span { display: block; color: #64748b; font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.3px; }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; font-size: 0.78rem; }
    th, td { border: 1px solid #dbe3ec; padding: 7px 8px; vertical-align: top; }
    th { background: #0f172a; color: #ffffff; text-align: left; font-weight: 700; }
    td.num, th.num { text-align: right; white-space: nowrap; }
    .muted { color: #64748b; font-size: 0.72rem; }
    .summary { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(260px, 0.8fr); gap: 16px; margin-top: 16px; }
    .totals td { border: none; padding: 4px 0; }
    .totals .grand td { border-top: 2px solid #0f172a; padding-top: 8px; font-size: 1rem; font-weight: 800; }
    .words { margin-top: 12px; padding: 10px 12px; border-radius: 8px; background: #f0fdf4; border: 1px solid #bbf7d0; font-size: 0.84rem; font-weight: 700; color: #166534; }
    .declaration { margin-top: 16px; font-size: 0.75rem; color: #475569; line-height: 1.5; }
    .actions { max-width: 1080px; margin: 0 auto 14px; display: flex; justify-content: flex-end; gap: 10px; }
    .btn { border: none; border-radius: 8px; padding: 10px 16px; font-weight: 700; cursor: pointer; background: #0f172a; color: #ffffff; }
    .btn.secondary { background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; }
    @media (max-width: 760px) {
      body { padding: 10px; }
      .sheet { padding: 16px; }
      .top, .summary { display: block; }
      .title { text-align: left; margin-top: 12px; }
      .grid, .meta { grid-template-columns: 1fr; }
      table { display: block; overflow-x: auto; }
    }
    @media print {
      body { padding: 0; background: #ffffff; }
      .actions { display: none !important; }
      .sheet { border: none; border-radius: 0; padding: 0; max-width: none; }
    }
  </style>
</head>
<body>
  <div class="actions">
    <button type="button" class="btn secondary" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <main class="sheet">
    <div class="top">
      <div>
        <h1 class="brand">ElectroMart</h1>
        <div class="tag">${escapeHtml(seller.legalName || "ElectroMart Retail Pvt. Ltd.")}</div>
        <div class="tag">${escapeHtml(seller.address || "")}</div>
        <div class="tag">GSTIN: ${escapeHtml(seller.gstin || "")} | PAN: ${escapeHtml(seller.pan || "")}</div>
        <div class="tag">${escapeHtml(seller.email || "")} | ${escapeHtml(seller.phone || "")}</div>
      </div>
      <div class="title">
        <h1>TAX INVOICE</h1>
        <div class="tag">Invoice No: ${escapeHtml(inv.invoiceNumber || "")}</div>
        <div class="tag">Order ID: ${escapeHtml(inv.orderId || "")}</div>
        <div class="tag">Date: ${escapeHtml(String(inv.issuedAt || "").slice(0, 10))}</div>
        <span class="badge">${escapeHtml(inv.taxTypeLabel || (isIntra ? "CGST + SGST" : "IGST"))}</span>
      </div>
    </div>

    <div class="grid">
      <section class="box">
        <h2>Seller / Warehouse</h2>
        <strong>${escapeHtml(seller.legalName || "ElectroMart Retail Pvt. Ltd.")}</strong><br />
        Warehouse: ${escapeHtml(warehouse.name || "ElectroMart Fulfilment Centre")}<br />
        Warehouse State: ${escapeHtml(inv.warehouseState || seller.state || "Delhi")} (${escapeHtml(inv.warehouseStateCode || seller.stateCode || "07")})<br />
        Seller GSTIN: ${escapeHtml(seller.gstin || "")}<br />
        Place of Supply: ${escapeHtml(inv.placeOfSupply || "")} (${escapeHtml(inv.placeOfSupplyCode || "")})
      </section>
      <section class="box">
        <h2>Buyer / Shipping Address</h2>
        <strong>${escapeHtml(buyer.name || inv.customerName || "Customer")}</strong><br />
        ${escapeHtml(inv.shippingAddress || "")}<br />
        ${buyer.mobile ? `Phone: ${escapeHtml(buyer.mobile)}<br />` : ""}
        ${buyer.email ? `Email: ${escapeHtml(buyer.email)}<br />` : ""}
        Buyer GSTIN: ${escapeHtml(buyer.gstin || "URP")} ${buyer.gstinStatus === "valid" ? "(B2B)" : "(B2C / URP)"}<br />
        Invoice Type: ${escapeHtml(inv.invoiceType || "B2C")}
      </section>
    </div>

    <div class="meta">
      <div><span>Payment Method</span>${escapeHtml(String(inv.paymentMethod || "Prepaid").toUpperCase())}</div>
      <div><span>Payment Status</span>${escapeHtml(inv.paymentStatus || "paid")}</div>
      <div><span>Courier Partner</span>${escapeHtml(dispatch.courierName || "Pending")}</div>
      <div><span>AWB Tracking</span>${escapeHtml(dispatch.trackingNumber || "Pending")}</div>
    </div>

    <table>
      <thead>
        <tr>
          <th class="num">#</th>
          <th>Item Description</th>
          <th class="num">HSN/SAC</th>
          <th class="num">Qty</th>
          <th class="num">Unit Price</th>
          <th class="num">Taxable Value</th>
          <th class="num">GST Rate</th>
          <th class="num">CGST Amt</th>
          <th class="num">SGST Amt</th>
          <th class="num">IGST Amt</th>
          <th class="num">Total</th>
        </tr>
      </thead>
      <tbody>
        ${itemRows}
      </tbody>
    </table>

    <div class="summary">
      <section>
        <table>
          <thead>
            <tr>
              <th>HSN/SAC</th>
              <th class="num">GST Rate</th>
              <th class="num">Taxable Value</th>
              <th class="num">CGST</th>
              <th class="num">SGST</th>
              <th class="num">IGST</th>
              <th class="num">Total</th>
            </tr>
          </thead>
          <tbody>${hsnRows}</tbody>
        </table>
      </section>
      <section class="box">
        <h2>Tax Summary</h2>
        <table class="totals">
          <tbody>
            <tr><td>Taxable Value</td><td class="num">${escapeHtml(formatInr(inv.taxableValue || 0))}</td></tr>
            <tr><td>Discount</td><td class="num">${escapeHtml(formatInr(inv.discount || 0))}</td></tr>
            <tr><td>Shipping</td><td class="num">${escapeHtml(formatInr(inv.shipping || 0))}</td></tr>
            ${taxRows}
            <tr class="grand"><td>Grand Total (INR)</td><td class="num">${escapeHtml(formatInr(inv.grandTotal || inv.total || 0))}</td></tr>
          </tbody>
        </table>
      </section>
    </div>

    <div class="words">Amount in Words: ${escapeHtml(inv.amountInWords || formatAmountInWords(inv.grandTotal || 0))}</div>
    <p class="declaration">${escapeHtml(inv.declaration || "We declare that this invoice shows the actual price of the goods/services described and that all particulars are true and correct as per GST requirements.")}</p>
  </main>
</body>
</html>`;
}

/* --------------------------------------------------------------------------
   Customer alert templates (WhatsApp / SMS / Email) in 11 languages
   -------------------------------------------------------------------------- */
const ALERT_MESSAGES = Object.freeze({
  en: {
    subject: "Your ElectroMart order {orderId} has been dispatched",
    message: "Hello {name}, your ElectroMart order {orderId} has been dispatched via {courier}. AWB: {awb}. Expected delivery: {eta}. Track: {trackingUrl}"
  },
  hi: {
    subject: "आपका ElectroMart ऑर्डर {orderId} डिस्पैच हो गया है",
    message: "नमस्ते {name}, आपका ElectroMart ऑर्डर {orderId} {courier} के माध्यम से डिस्पैच हो गया है। AWB: {awb}। संभावित डिलीवरी: {eta}। ट्रैक करें: {trackingUrl}"
  },
  ta: {
    subject: "உங்கள் ElectroMart ஆர்டர் {orderId} அனுப்பப்பட்டது",
    message: "வணக்கம் {name}, உங்கள் ElectroMart ஆர்டர் {orderId} {courier} மூலம் அனுப்பப்பட்டது. AWB: {awb}. எதிர்பார்க்கப்படும் டெலிவரி: {eta}. கண்காணிக்க: {trackingUrl}"
  },
  te: {
    subject: "మీ ElectroMart ఆర్డర్ {orderId} డిస్పాచ్ అయింది",
    message: "నమస్తే {name}, మీ ElectroMart ఆర్డర్ {orderId} {courier} ద్వారా డిస్పాచ్ అయింది. AWB: {awb}. అంచనా డెలివరీ: {eta}. ట్రాక్ చేయండి: {trackingUrl}"
  },
  kn: {
    subject: "ನಿಮ್ಮ ElectroMart ಆರ್ಡರ್ {orderId} ಡಿಸ್ಪ್ಯಾಚ್ ಆಗಿದೆ",
    message: "ನಮಸ್ಕಾರ {name}, ನಿಮ್ಮ ElectroMart ಆರ್ಡರ್ {orderId} {courier} ಮೂಲಕ ಡಿಸ್ಪ್ಯಾಚ್ ಆಗಿದೆ. AWB: {awb}. ನಿರೀಕ್ಷಿತ ಡೆಲಿವರಿ: {eta}. ಟ್ರ್ಯಾಕ್ ಮಾಡಿ: {trackingUrl}"
  },
  ml: {
    subject: "നിങ്ങളുടെ ElectroMart ഓർഡർ {orderId} ഡിസ്പാച്ച് ചെയ്തു",
    message: "നമസ്കാരം {name}, നിങ്ങളുടെ ElectroMart ഓർഡർ {orderId} {courier} വഴി ഡിസ്പാച്ച് ചെയ്തു. AWB: {awb}. പ്രതീക്ഷിത ഡെലിവറി: {eta}. ട്രാക്ക് ചെയ്യുക: {trackingUrl}"
  },
  bn: {
    subject: "আপনার ElectroMart অর্ডার {orderId} ডিসপ্যাচ হয়েছে",
    message: "নমস্কার {name}, আপনার ElectroMart অর্ডার {orderId} {courier}-এর মাধ্যমে ডিসপ্যাচ হয়েছে। AWB: {awb}। প্রত্যাশিত ডেলিভারি: {eta}। ট্র্যাক করুন: {trackingUrl}"
  },
  mr: {
    subject: "तुमचा ElectroMart ऑर्डर {orderId} डिस्पॅच झाला आहे",
    message: "नमस्कार {name}, तुमचा ElectroMart ऑर्डर {orderId} {courier} मार्फत डिस्पॅच झाला आहे. AWB: {awb}. अपेक्षित डिलिव्हरी: {eta}. ट्रॅक करा: {trackingUrl}"
  },
  ur: {
    subject: "آپ کا ElectroMart آرڈر {orderId} ڈسپیچ ہو گیا ہے",
    message: "السلام علیکم {name}، آپ کا ElectroMart آرڈر {orderId} {courier} کے ذریعے ڈسپیچ ہو گیا ہے۔ AWB: {awb}۔ متوقع ڈیلیوری: {eta}۔ ٹریک کریں: {trackingUrl}"
  },
  pa: {
    subject: "ਤੁਹਾਡਾ ElectroMart ਆਰਡਰ {orderId} ਡਿਸਪੈਚ ਹੋ ਗਿਆ ਹੈ",
    message: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ {name}, ਤੁਹਾਡਾ ElectroMart ਆਰਡਰ {orderId} {courier} ਰਾਹੀਂ ਡਿਸਪੈਚ ਹੋ ਗਿਆ ਹੈ। AWB: {awb}। ਅਨੁਮਾਨਿਤ ਡਿਲੀਵਰੀ: {eta}। ਟਰੈਕ ਕਰੋ: {trackingUrl}"
  },
  gu: {
    subject: "તમારો ElectroMart ઓર્ડર {orderId} ડિસ્પેચ થઈ ગયો છે",
    message: "નમસ્તે {name}, તમારો ElectroMart ઓર્ડર {orderId} {courier} દ્વારા ડિસ્પેચ થઈ ગયો છે. AWB: {awb}. અપેક્ષિત ડિલિવરી: {eta}. ટ્રેક કરો: {trackingUrl}"
  }
});

function fillTemplate(template, vars) {
  let output = String(template || "");
  Object.keys(vars || {}).forEach((key) => {
    output = output.replace(new RegExp(`\\{${key}\\}`, "g"), String(vars[key] == null ? "" : vars[key]));
  });
  return output;
}

function buildTrackingUrl(order = {}, awb = "") {
  const trackingNumber = String(awb || order.trackingNumber || order.awb || "").trim();
  return `https://electromart.in/tracking.html?orderId=${encodeURIComponent(String(order.id || ""))}${trackingNumber ? `&awb=${encodeURIComponent(trackingNumber)}` : ""}`;
}

function buildAlertTemplates(order = {}, options = {}) {
  const language = normalizeLanguage(options.language || order.language || order.preferredLanguage || "en");
  const pack = ALERT_MESSAGES[language] || ALERT_MESSAGES.en;
  const customer = order.customer && typeof order.customer === "object" ? order.customer : {};
  const customerName = String(
    options.customerName
    || order.customerName
    || customer.name
    || "Customer"
  ).trim();
  const courierName = String(
    options.courierName
    || order.courierName
    || order.courier
    || (order.dispatch && order.dispatch.courierName)
    || "ElectroMart Logistics"
  ).trim();
  const awb = String(
    options.awb
    || order.trackingNumber
    || order.awb
    || (order.dispatch && order.dispatch.awb)
    || ""
  ).trim() || "Pending";
  const etaRaw = options.eta || order.estimatedDelivery || (order.dispatch && order.dispatch.estimatedDelivery) || "";
  const eta = etaRaw ? String(etaRaw).slice(0, 10) : "3-5 business days";
  const trackingUrl = buildTrackingUrl(order, awb);
  const vars = {
    name: customerName,
    orderId: String(order.id || ""),
    courier: courierName,
    awb,
    eta,
    trackingUrl,
    total: formatInr(order.total || 0)
  };
  const subject = fillTemplate(pack.subject, vars);
  const message = fillTemplate(pack.message, vars);
  const phone = String(customer.phone || order.customerPhone || "").trim();
  const email = String(customer.email || order.customerEmail || "").trim();

  return {
    language,
    languageLabel: language.toUpperCase(),
    orderId: String(order.id || ""),
    recipient: { name: customerName, phone, email },
    channels: {
      whatsapp: {
        channel: "whatsapp",
        subject,
        text: message,
        destination: phone
      },
      sms: {
        channel: "sms",
        subject,
        text: `${message}`.slice(0, 480),
        destination: phone
      },
      email: {
        channel: "email",
        subject,
        text: message,
        destination: email,
        html: `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#0f172a"><h2 style="margin:0 0 10px;color:#0f172a">ElectroMart</h2><p>${escapeHtml(message)}</p><p style="font-size:12px;color:#64748b">ElectroMart Seller Central dispatch notification</p></div>`
      }
    }
  };
}

/* --------------------------------------------------------------------------
   Dispatch order view
   -------------------------------------------------------------------------- */
function buildDispatchOrderView(order = {}) {
  const stage = resolveDispatchStage(order);
  const courierName = String(order.courierName || order.courier || (order.dispatch && order.dispatch.courierName) || "").trim();
  const courierPartner = findCourierPartner(order.courierId || (order.dispatch && order.dispatch.courierId) || courierName);
  const awb = String(order.trackingNumber || order.awb || (order.dispatch && order.dispatch.awb) || "").trim();
  const customer = order.customer && typeof order.customer === "object" ? order.customer : {};
  const warehouseState = resolveWarehouseState(order);
  const placeOfSupply = resolvePlaceOfSupply(order, { fallbackState: warehouseState });
  const pincode = extractPincode(order);
  const intraState = warehouseState.toLowerCase() === placeOfSupply.toLowerCase();
  const items = Array.isArray(order.items) ? order.items : [];
  return {
    id: String(order.id || ""),
    createdAt: String(order.createdAt || ""),
    updatedAt: String(order.updatedAt || ""),
    status: String(order.status || ""),
    dispatchStage: stage,
    dispatchStageLabel: DISPATCH_STAGE_LABELS[stage] || stage,
    customer: {
      name: String(order.customerName || customer.name || "Customer"),
      email: String(order.customerEmail || customer.email || ""),
      phone: String(order.customerPhone || customer.phone || ""),
      city: String(order.city || customer.city || ""),
      pincode
    },
    shippingAddress: order.shippingAddress || "",
    items,
    itemCount: items.reduce((sum, item) => sum + (Number(item && item.quantity) || 1), 0),
    total: Number(order.total || 0),
    paymentMethod: String(order.paymentMethod || ""),
    paymentStatus: String(order.paymentStatus || ""),
    courierId: courierPartner ? courierPartner.id : String(order.courierId || ""),
    courierName,
    courierPartner,
    trackingNumber: awb,
    awb,
    estimatedDelivery: String(order.estimatedDelivery || (order.dispatch && order.dispatch.estimatedDelivery) || ""),
    serviceLevel: String(order.serviceLevel || (order.dispatch && order.dispatch.serviceLevel) || "Surface"),
    manifestId: String(order.manifestId || (order.dispatch && order.dispatch.manifestId) || ""),
    warehouseState,
    warehouseStateCode: stateCodeFor(warehouseState),
    placeOfSupply,
    placeOfSupplyCode: stateCodeFor(placeOfSupply),
    pincode,
    taxType: intraState ? "CGST_SGST" : "IGST",
    taxTypeLabel: intraState ? "CGST + SGST" : "IGST",
    isInterState: !intraState,
    buyerGstin: String(order.buyerGstin || order.customerGstin || customer.gstin || "")
  };
}

module.exports = {
  INDIAN_LANGUAGES,
  COURIER_PARTNERS,
  DISPATCH_STAGES,
  DISPATCH_STAGE_LABELS,
  DISPATCH_STAGE_TO_ORDER_STATUS,
  ORDER_STATUS_TO_DISPATCH_STAGE,
  SELLER_WAREHOUSE: Object.freeze({
    name: "ElectroMart Delhi Fulfilment Centre",
    state: SELLER_PROFILE.state,
    stateCode: SELLER_PROFILE.stateCode,
    gstin: SELLER_PROFILE.gstin
  }),
  listCourierPartners,
  findCourierPartner,
  normalizeAwb,
  validateAwb,
  generateAwb,
  generateManifestNumber,
  extractPincode,
  inferStateFromPincode,
  resolvePlaceOfSupply,
  resolveWarehouseState,
  normalizeDispatchStage,
  resolveDispatchStage,
  stageToOrderStatus,
  validateDispatchTransition,
  stageRequiresAwb,
  normalizeGstin,
  isValidGstin,
  buildDispatchInvoice,
  buildHsnSummary,
  renderInvoiceHtml,
  buildAlertTemplates,
  buildDispatchOrderView,
  formatInr,
  escapeHtml
};
