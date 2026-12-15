/* ==========================================================================
   ElectroMart — Phase 71/72 Showroom & Warehouse Pickup / Return rules
   --------------------------------------------------------------------------
   BOPIS (Buy Online, Pick Up In Store) and BORIS (Buy Online, Return In Store)
   guardrails:

     • Showroom / warehouse pickup is offered alongside home delivery.
     • A 6-digit Store Pickup OTP is generated and a 48-hour holding window
       starts as soon as the order is ready for collection.
     • Original government photo ID must be presented at the counter for any
       high-value electronics order (≥ ₹10,000).
     • Product Serial Number / IMEI is locked onto the invoice at dispatch.
     • Returns require an Open-Box serial / IMEI + tamper-evident seal
       declaration, a warehouse serial match and duplicate-claim rejection.
     • Opened, non-defective returns attract a 5–10% restocking fee.
     • Refunds go back to the original payment source only — zero counter cash.
   ========================================================================== */
const { randomInt, randomUUID } = require("crypto");

const PICKUP_HOLD_HOURS = 48;
const HIGH_VALUE_ID_THRESHOLD = 10000;
const RESTOCKING_FEE_MIN_RATE = 0.05;
const RESTOCKING_FEE_MAX_RATE = 0.10;
const REFUND_METHOD_SOURCE_ACCOUNT = "source-account";

const PICKUP_STORES = [
  { code: "DEL-CP", name: "ElectroMart Showroom — Connaught Place, New Delhi", type: "showroom", city: "New Delhi", idRequired: true },
  { code: "BLR-WH", name: "ElectroMart Warehouse — Whitefield, Bengaluru", type: "warehouse", city: "Bengaluru", idRequired: true },
  { code: "BOM-AN", name: "ElectroMart Showroom — Andheri East, Mumbai", type: "showroom", city: "Mumbai", idRequired: true },
  { code: "HYD-GC", name: "ElectroMart Warehouse — Gachibowli, Hyderabad", type: "warehouse", city: "Hyderabad", idRequired: true }
];

const GOVT_ID_TYPES = ["aadhaar", "passport", "driving_licence", "voter_id", "pan"];

const NON_DEFECTIVE_REASONS = ["no_longer_needed", "size_issue", "other", "not_as_described"];

function normalizePickupStore(value) {
  const code = String(value || "").trim().toUpperCase();
  return PICKUP_STORES.find((store) => store.code === code) || PICKUP_STORES[0];
}

function listPickupStores() {
  return PICKUP_STORES.map((store) => ({ ...store }));
}

function normalizeFulfillment(value) {
  const mode = String(value || "delivery").trim().toLowerCase();
  return mode === "pickup" || mode === "bopis" ? "pickup" : "delivery";
}

function buildPickupQuote(order = {}, options = {}) {
  const total = Math.max(0, Number(options.orderTotal !== undefined ? options.orderTotal : order.total) || 0);
  const store = normalizePickupStore(options.storeCode || order.pickupStoreCode);
  const idRequired = total >= HIGH_VALUE_ID_THRESHOLD;
  return {
    fulfillment: "pickup",
    pickupStoreCode: store.code,
    pickupStoreName: store.name,
    pickupStoreType: store.type,
    pickupCity: store.city,
    holdHours: PICKUP_HOLD_HOURS,
    govtIdRequired: idRequired,
    idTypes: idRequired ? [...GOVT_ID_TYPES] : [],
    note: idRequired
      ? "Bring the original government photo ID used for this order. Photo or digital copies are not accepted for high-value electronics."
      : "Bring the pickup OTP and the registered mobile number to the counter."
  };
}

function buildHoldUntil(fromDate = new Date()) {
  const from = fromDate instanceof Date ? fromDate : new Date(fromDate);
  const base = Number.isFinite(from.getTime()) ? from.getTime() : Date.now();
  return new Date(base + PICKUP_HOLD_HOURS * 60 * 60 * 1000).toISOString();
}

function isPickupExpired(order, now = Date.now()) {
  const holdUntil = Date.parse(order && order.pickupHoldUntil ? order.pickupHoldUntil : 0);
  return Number.isFinite(holdUntil) && holdUntil > 0 && holdUntil <= now;
}

function generateSerialNumber(order, item, index) {
  const orderToken = String(order && order.id ? order.id : randomUUID()).replace(/[^a-z0-9]/gi, "").slice(0, 6).toUpperCase();
  const productToken = String(item && (item.productId || item.id) ? (item.productId || item.id) : "0")
    .replace(/[^a-z0-9]/gi, "")
    .slice(0, 4)
    .toUpperCase()
    .padStart(4, "0");
  const category = String(item && item.category ? item.category : "").trim().toLowerCase();
  if (category === "mobile" || category === "smartphones") {
    return `356${String(randomInt(0, 1000000000000)).padStart(12, "0")}`.slice(0, 15);
  }
  return `EM-${orderToken}-${productToken}-${String(index + 1).padStart(2, "0")}-${String(randomInt(0, 100000)).padStart(5, "0")}`;
}

/**
 * Lock a serial / IMEI onto every order line at dispatch time. Idempotent.
 */
function lockOrderSerialNumbers(order, options = {}) {
  if (!order || typeof order !== "object") return [];
  const items = Array.isArray(order.items) ? order.items : [];
  if (Array.isArray(order.serialNumbers) && order.serialNumbers.length === items.length) {
    return order.serialNumbers;
  }
  const lockedAt = String(options.at || new Date().toISOString());
  order.serialNumbers = items.map((item, index) => ({
    productId: String(item.productId || item.id || ""),
    productName: String(item.name || item.title || "ElectroMart item"),
    serialNumber: String(item.serialNumber || generateSerialNumber(order, item, index)),
    lockedAt,
    invoiceLocked: true
  }));
  return order.serialNumbers;
}

function findSerialForOrder(order, serialNumber) {
  const needle = String(serialNumber || "").trim().toUpperCase();
  if (!needle) return null;
  const serials = Array.isArray(order && order.serialNumbers) ? order.serialNumbers : [];
  return serials.find((entry) => String(entry.serialNumber || "").toUpperCase() === needle) || null;
}

function hasOpenDuplicateClaim(db, orderId) {
  const cases = Array.isArray(db && db.afterSalesCases) ? db.afterSalesCases : [];
  return cases.some((caseItem) => (
    String(caseItem.orderId || "") === String(orderId || "")
    && ["requested", "approved", "pickup_scheduled", "in_transit", "received", "refund_pending"].includes(String(caseItem.status || "").toLowerCase())
  ));
}

function hasHistoricalRefundForSerial(db, serialNumber) {
  const needle = String(serialNumber || "").trim().toUpperCase();
  if (!needle) return false;
  const cases = Array.isArray(db && db.afterSalesCases) ? db.afterSalesCases : [];
  return cases.some((caseItem) => (
    String(caseItem.serialNumber || "").toUpperCase() === needle
    && ["refunded", "closed", "approved", "received", "refund_pending"].includes(String(caseItem.status || "").toLowerCase())
  ));
}

function restockingFeeRate(reason, sealIntact, type) {
  const normalizedType = String(type || "return").trim().toLowerCase();
  if (normalizedType === "refund" || normalizedType === "exchange") {
    // Defective / damaged replacements never attract a fee.
    if (NON_DEFECTIVE_REASONS.includes(String(reason || "").toLowerCase())) {
      return sealIntact ? 0 : RESTOCKING_FEE_MIN_RATE;
    }
    return 0;
  }
  if (NON_DEFECTIVE_REASONS.includes(String(reason || "").toLowerCase())) {
    return sealIntact ? RESTOCKING_FEE_MIN_RATE : RESTOCKING_FEE_MAX_RATE;
  }
  return 0;
}

/**
 * Evaluate a return / replacement request against the warehouse rules.
 * Returns { ok, status, message, feeRate, feeAmount, refundAmount, refundMethod, serial }.
 */
function evaluateReturnRequest(db, order, params = {}) {
  const type = String(params.type || "return").trim().toLowerCase();
  const reason = String(params.reason || "other").trim().toLowerCase();
  const serialNumber = String(params.serialNumber || params.imei || "").trim();
  const sealIntact = params.sealIntact === true || String(params.sealIntact || "").toLowerCase() === "true";
  const opened = params.opened === true || String(params.opened || "").toLowerCase() === "true" || !sealIntact;

  if (hasOpenDuplicateClaim(db, order && order.id)) {
    return {
      ok: false,
      status: 409,
      message: "An open return, refund or replacement request already exists for this order. Duplicate claims are rejected."
    };
  }

  if (!serialNumber) {
    return {
      ok: false,
      status: 400,
      message: "Enter the Open-Box serial number or IMEI printed on the product and invoice."
    };
  }

  const serialEntry = findSerialForOrder(order, serialNumber);
  if (!serialEntry) {
    return {
      ok: false,
      status: 409,
      message: "The serial number or IMEI does not match the unit dispatched for this order."
    };
  }

  if (hasHistoricalRefundForSerial(db, serialNumber)) {
    return {
      ok: false,
      status: 409,
      message: "This serial number has already been refunded or replaced. Duplicate claims are rejected."
    };
  }

  if (params.tamperSealAccepted !== true) {
    return {
      ok: false,
      status: 400,
      message: "Confirm the tamper-evident seal declaration before requesting a return or replacement."
    };
  }

  const orderTotal = Math.max(0, Number(order && order.total) || 0);
  const feeRate = restockingFeeRate(reason, sealIntact, type);
  const feeAmount = Number((orderTotal * feeRate).toFixed(2));
  const refundAmount = Math.max(0, Number((orderTotal - feeAmount).toFixed(2)));

  return {
    ok: true,
    status: 200,
    serial: serialEntry,
    sealIntact,
    opened,
    feeRate,
    feeAmount,
    refundAmount,
    refundMethod: REFUND_METHOD_SOURCE_ACCOUNT,
    refundMethodLabel: "Original payment source only — no counter cash refunds.",
    warehouseQcRequired: true,
    message: feeRate > 0
      ? `Opened, non-defective return accepted with a ${(feeRate * 100).toFixed(0)}% restocking fee. Warehouse QC and serial match required before refund.`
      : "Return accepted. Warehouse QC and serial match required before refund to the original payment source."
  };
}

module.exports = {
  GOVT_ID_TYPES,
  HIGH_VALUE_ID_THRESHOLD,
  NON_DEFECTIVE_REASONS,
  PICKUP_HOLD_HOURS,
  PICKUP_STORES,
  REFUND_METHOD_SOURCE_ACCOUNT,
  RESTOCKING_FEE_MAX_RATE,
  RESTOCKING_FEE_MIN_RATE,
  buildHoldUntil,
  buildPickupQuote,
  evaluateReturnRequest,
  findSerialForOrder,
  generateSerialNumber,
  hasHistoricalRefundForSerial,
  hasOpenDuplicateClaim,
  isPickupExpired,
  listPickupStores,
  lockOrderSerialNumbers,
  normalizeFulfillment,
  normalizePickupStore,
  restockingFeeRate
};
