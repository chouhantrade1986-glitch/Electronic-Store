/* ==========================================================================
   ElectroMart - Phase 122 seller finance & order ops automation engine
   --------------------------------------------------------------------------
   Pure, side-effect-light helpers behind the Seller Central finance and
   operations automation surface:

     - Auditable bulk CSV exports for orders, after-sales refunds and GST
       tax splits (CGST / SGST / IGST) in Pan-India INR with spreadsheet
       formula-injection protection.
     - Idempotent daily sales + low-stock/restock digest generator keyed by
       the India (Asia/Kolkata) calendar date so retries never duplicate it.
     - Deterministic courier & RTO risk scoring for COD and prepaid orders,
       with admin status labels localized across all 11 Indian languages.
     - Courier performance scorecard with RTO rates and localized status.

   No third-party marketplace branding. All amounts stay in Indian Rupees.
   ========================================================================== */
"use strict";

const { randomUUID } = require("crypto");
const { buildGstInvoice, extractStateName } = require("./gstInvoice");
const { buildInventoryAlerts } = require("./inventoryAutomation");
const { formatInr } = require("./cartRecoveryTemplates");
const {
  SUPPORTED_SELLER_OPS_LANGUAGES,
  RTO_RISK_LABELS,
  normalizeSellerOpsLanguage,
  getRtoRiskLabels,
  getRtoRiskLabel
} = require("./sellerOpsTemplates");

const SELLER_FINANCE_CURRENCY = "INR";
const SELLER_FINANCE_TIMEZONE = "Asia/Kolkata";
const SELLER_FINANCE_CSV_CONTENT_TYPE = "text/csv; charset=utf-8";
const MAX_DAILY_DIGESTS = 90;
const MAX_SELLER_OPS_EVENTS = 1000;
const EXPORT_KINDS = Object.freeze(["orders", "refunds", "gst"]);

const RTO_HIGH_RISK_THRESHOLD = 65;
const RTO_MEDIUM_RISK_THRESHOLD = 35;

const RTO_ORDER_STATUSES = new Set([
  "returned",
  "rto",
  "return_to_origin",
  "refused",
  "undelivered",
  "failed_delivery"
]);
const CANCELLED_ORDER_STATUSES = new Set(["cancelled", "canceled"]);
const REFUNDED_ORDER_STATUSES = new Set(["refunded"]);
const PAID_PAYMENT_STATUSES = new Set(["paid", "authorized", "captured", "settled", "completed"]);

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function roundInrAmount(value) {
  return Math.round((asNumber(value, 0) + Number.EPSILON) * 100) / 100;
}

function formatInrSafe(value) {
  const amount = roundInrAmount(value);
  if (amount < 0) {
    return `-${formatInr(Math.abs(amount))}`;
  }
  return formatInr(amount);
}

function clampNumber(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function normalizeToken(value) {
  return String(value === undefined || value === null ? "" : value).trim().toLowerCase();
}

function normalizeOrderStatus(order) {
  return normalizeToken(order && order.status);
}

function toValidDate(value) {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toIso(value, fallback = new Date().toISOString()) {
  const parsed = toValidDate(value || fallback);
  return parsed ? parsed.toISOString() : new Date().toISOString();
}

/**
 * India calendar date key (YYYY-MM-DD in Asia/Kolkata). Uses the fixed
 * +05:30 IST offset so it works even on runtimes without full ICU data.
 */
function dateKeyInIndia(value = new Date()) {
  const parsed = toValidDate(value || new Date());
  const safe = parsed || new Date();
  const shifted = new Date(safe.getTime() + 5.5 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

function normalizeDateKey(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return Number.isNaN(Date.parse(`${raw}T00:00:00Z`)) ? "" : raw;
  }
  const parsed = toValidDate(raw);
  return parsed ? dateKeyInIndia(parsed) : "";
}

function ensureSellerFinanceCollections(db) {
  if (!db || typeof db !== "object") return db;
  if (!Array.isArray(db.orders)) db.orders = [];
  if (!Array.isArray(db.products)) db.products = [];
  if (!Array.isArray(db.afterSalesCases)) db.afterSalesCases = [];
  if (!Array.isArray(db.sellerDailyDigests)) db.sellerDailyDigests = [];
  if (!Array.isArray(db.sellerOpsEvents)) db.sellerOpsEvents = [];
  if (!db.inventorySettings || typeof db.inventorySettings !== "object") db.inventorySettings = {};
  return db;
}

function recordSellerOpsEvent(db, type, details = {}) {
  if (!db || typeof db !== "object") return null;
  ensureSellerFinanceCollections(db);
  const entry = {
    id: `SOE-${randomUUID()}`,
    type: String(type || "seller_ops_event"),
    currency: SELLER_FINANCE_CURRENCY,
    createdAt: toIso(details.createdAt || new Date()),
    ...details
  };
  db.sellerOpsEvents.unshift(entry);
  db.sellerOpsEvents = db.sellerOpsEvents.slice(0, MAX_SELLER_OPS_EVENTS);
  return entry;
}

/* ==========================================================================
   CSV export helpers (orders, refunds, GST tax splits)
   ========================================================================== */

function escapeCsvCell(value) {
  let text = value === undefined || value === null ? "" : String(value);
  if (/^[=+@\t\r]/.test(text) || (/^-/.test(text) && !/^-\d+(\.\d+)?$/.test(text))) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    text = `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function buildCsvDocument(columns, rows) {
  const header = columns.map((column) => escapeCsvCell(column.label)).join(",");
  const body = rows.map((row) => columns
    .map((column) => escapeCsvCell(typeof column.value === "function" ? column.value(row) : row[column.key]))
    .join(","));
  return [header, ...body].join("\r\n");
}

function parseRangeBoundary(value, endOfDay = false) {
  if (value === undefined || value === null || String(value).trim() === "") {
    return null;
  }
  const raw = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const suffix = endOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z";
    const parsed = Date.parse(`${raw}${suffix}`);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : NaN;
}

function validateExportRange(options = {}) {
  const fromMs = parseRangeBoundary(options.from, false);
  const toMs = parseRangeBoundary(options.to, true);
  const errors = [];
  if (Number.isNaN(fromMs)) errors.push("from must be a valid date.");
  if (Number.isNaN(toMs)) errors.push("to must be a valid date.");
  if (errors.length === 0 && fromMs !== null && toMs !== null && fromMs > toMs) {
    errors.push("from must be earlier than or equal to to.");
  }
  if (errors.length) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_EXPORT_DATE_RANGE",
      message: "Export date range is invalid.",
      errors
    };
  }
  return {
    ok: true,
    fromMs,
    toMs,
    from: options.from ? String(options.from).trim() : "",
    to: options.to ? String(options.to).trim() : ""
  };
}

function isWithinExportRange(value, range) {
  if (!range || (range.fromMs === null && range.toMs === null)) {
    return true;
  }
  const parsed = Date.parse(String(value || ""));
  if (!Number.isFinite(parsed)) {
    return false;
  }
  if (range.fromMs !== null && parsed < range.fromMs) return false;
  if (range.toMs !== null && parsed > range.toMs) return false;
  return true;
}

function buildTaxInvoiceForRow(order, products = []) {
  try {
    return buildGstInvoice(order, { products });
  } catch (error) {
    return null;
  }
}

function buildOrdersCsv(orders = [], options = {}) {
  const range = validateExportRange(options);
  if (!range.ok) return range;
  const products = Array.isArray(options.products) ? options.products : [];
  const statusFilter = normalizeToken(options.status);
  const filtered = (Array.isArray(orders) ? orders : [])
    .filter((order) => order && typeof order === "object")
    .filter((order) => isWithinExportRange(order.createdAt || order.orderedAt, range))
    .filter((order) => !statusFilter || statusFilter === "all" || normalizeOrderStatus(order) === statusFilter)
    .slice()
    .sort((left, right) => (
      Date.parse(String(left.createdAt || "")) - Date.parse(String(right.createdAt || ""))
      || String(left.id || "").localeCompare(String(right.id || ""))
    ));

  const totals = {
    orderCount: filtered.length,
    totalInr: 0,
    taxInr: 0,
    cgstInr: 0,
    sgstInr: 0,
    igstInr: 0,
    currency: SELLER_FINANCE_CURRENCY
  };

  const rows = filtered.map((order) => {
    const invoice = buildTaxInvoiceForRow(order, products);
    const total = roundInrAmount(order.total);
    const taxTotal = roundInrAmount(invoice ? invoice.taxTotal : order.tax);
    const cgst = roundInrAmount(invoice ? invoice.cgstTotal : 0);
    const sgst = roundInrAmount(invoice ? invoice.sgstTotal : 0);
    const igst = roundInrAmount(invoice ? invoice.igstTotal : 0);
    totals.totalInr = roundInrAmount(totals.totalInr + total);
    totals.taxInr = roundInrAmount(totals.taxInr + taxTotal);
    totals.cgstInr = roundInrAmount(totals.cgstInr + cgst);
    totals.sgstInr = roundInrAmount(totals.sgstInr + sgst);
    totals.igstInr = roundInrAmount(totals.igstInr + igst);
    const items = Array.isArray(order.items) ? order.items : [];
    return {
      orderId: String(order.id || ""),
      createdAt: toIso(order.createdAt || order.orderedAt),
      status: String(order.status || ""),
      paymentMethod: String(order.paymentMethod || ""),
      paymentStatus: String(order.paymentStatus || ""),
      currency: SELLER_FINANCE_CURRENCY,
      itemCount: items.reduce((sum, item) => sum + Math.max(1, Math.floor(asNumber(item && item.quantity, 1))), 0),
      subtotalInr: roundInrAmount(order.subtotal),
      discountInr: roundInrAmount(order.discount),
      shippingInr: roundInrAmount(order.shipping),
      taxInr: taxTotal,
      totalInr: total,
      totalFormatted: formatInrSafe(total),
      cgstInr: cgst,
      sgstInr: sgst,
      igstInr: igst,
      taxType: invoice ? invoice.taxType : "",
      couponCode: String(order.couponCode || "")
    };
  });

  const columns = [
    { key: "orderId", label: "order_id" },
    { key: "createdAt", label: "created_at" },
    { key: "status", label: "status" },
    { key: "paymentMethod", label: "payment_method" },
    { key: "paymentStatus", label: "payment_status" },
    { key: "currency", label: "currency" },
    { key: "itemCount", label: "item_count" },
    { key: "subtotalInr", label: "subtotal_inr" },
    { key: "discountInr", label: "discount_inr" },
    { key: "shippingInr", label: "shipping_inr" },
    { key: "taxInr", label: "tax_inr" },
    { key: "totalInr", label: "total_inr" },
    { key: "totalFormatted", label: "total_formatted" },
    { key: "cgstInr", label: "cgst_inr" },
    { key: "sgstInr", label: "sgst_inr" },
    { key: "igstInr", label: "igst_inr" },
    { key: "taxType", label: "tax_type" },
    { key: "couponCode", label: "coupon_code" }
  ];

  return {
    ok: true,
    kind: "orders",
    currency: SELLER_FINANCE_CURRENCY,
    filename: "electromart-orders.csv",
    contentType: SELLER_FINANCE_CSV_CONTENT_TYPE,
    columns: columns.map((column) => column.key),
    rowCount: rows.length,
    totals,
    csv: buildCsvDocument(columns, rows)
  };
}

function isRefundRelatedCase(caseItem) {
  if (!caseItem || typeof caseItem !== "object") return false;
  const status = normalizeToken(caseItem.status);
  if (status === "rejected") return false;
  const refundStatus = normalizeToken(caseItem.refundStatus);
  const type = normalizeToken(caseItem.type);
  const resolution = normalizeToken(caseItem.resolution);
  return asNumber(caseItem.refundAmount) > 0
    || type === "refund"
    || resolution === "refund"
    || status.includes("refund")
    || refundStatus.includes("refund");
}

function buildRefundsCsv(dbOrCases = {}, options = {}) {
  const range = validateExportRange(options);
  if (!range.ok) return range;
  const cases = Array.isArray(dbOrCases)
    ? dbOrCases
    : (dbOrCases && Array.isArray(dbOrCases.afterSalesCases) ? dbOrCases.afterSalesCases : []);
  const statusFilter = normalizeToken(options.status);
  const filtered = cases
    .filter(isRefundRelatedCase)
    .filter((caseItem) => isWithinExportRange(caseItem.refundedAt || caseItem.updatedAt || caseItem.createdAt, range))
    .filter((caseItem) => !statusFilter || statusFilter === "all"
      || normalizeToken(caseItem.status) === statusFilter
      || normalizeToken(caseItem.refundStatus) === statusFilter)
    .slice()
    .sort((left, right) => (
      Date.parse(String(left.createdAt || "")) - Date.parse(String(right.createdAt || ""))
      || String(left.id || "").localeCompare(String(right.id || ""))
    ));

  const totals = {
    refundCount: filtered.length,
    refundAmountInr: 0,
    currency: SELLER_FINANCE_CURRENCY
  };

  const rows = filtered.map((caseItem) => {
    const amount = roundInrAmount(caseItem.refundAmount);
    totals.refundAmountInr = roundInrAmount(totals.refundAmountInr + amount);
    return {
      caseId: String(caseItem.id || ""),
      rmaNumber: String(caseItem.rmaNumber || ""),
      orderId: String(caseItem.orderId || ""),
      type: String(caseItem.type || ""),
      resolution: String(caseItem.resolution || ""),
      status: String(caseItem.status || ""),
      reason: String(caseItem.reason || ""),
      createdAt: toIso(caseItem.createdAt),
      refundedAt: caseItem.refundedAt ? toIso(caseItem.refundedAt) : "",
      refundAmountInr: amount,
      refundAmountFormatted: formatInrSafe(amount),
      currency: SELLER_FINANCE_CURRENCY,
      refundDestination: String(caseItem.refundDestination || ""),
      refundStatus: String(caseItem.refundStatus || ""),
      settlementId: String(caseItem.refundSettlementId || "")
    };
  });

  const columns = [
    { key: "caseId", label: "case_id" },
    { key: "rmaNumber", label: "rma_number" },
    { key: "orderId", label: "order_id" },
    { key: "type", label: "type" },
    { key: "resolution", label: "resolution" },
    { key: "status", label: "status" },
    { key: "reason", label: "reason" },
    { key: "createdAt", label: "created_at" },
    { key: "refundedAt", label: "refunded_at" },
    { key: "refundAmountInr", label: "refund_amount_inr" },
    { key: "refundAmountFormatted", label: "refund_amount_formatted" },
    { key: "currency", label: "currency" },
    { key: "refundDestination", label: "refund_destination" },
    { key: "refundStatus", label: "refund_status" },
    { key: "settlementId", label: "settlement_id" }
  ];

  return {
    ok: true,
    kind: "refunds",
    currency: SELLER_FINANCE_CURRENCY,
    filename: "electromart-refunds.csv",
    contentType: SELLER_FINANCE_CSV_CONTENT_TYPE,
    columns: columns.map((column) => column.key),
    rowCount: rows.length,
    totals,
    csv: buildCsvDocument(columns, rows)
  };
}

function buildGstTaxExportCsv(orders = [], products = [], options = {}) {
  const range = validateExportRange(options);
  if (!range.ok) return range;
  const taxTypeFilter = normalizeToken(options.taxType).replace(/[\s+]+/g, "_");
  const filtered = (Array.isArray(orders) ? orders : [])
    .filter((order) => order && typeof order === "object")
    .filter((order) => !CANCELLED_ORDER_STATUSES.has(normalizeOrderStatus(order)))
    .filter((order) => isWithinExportRange(order.createdAt || order.orderedAt, range))
    .slice()
    .sort((left, right) => (
      Date.parse(String(left.createdAt || "")) - Date.parse(String(right.createdAt || ""))
      || String(left.id || "").localeCompare(String(right.id || ""))
    ));

  const totals = {
    invoiceCount: 0,
    taxableValueInr: 0,
    cgstInr: 0,
    sgstInr: 0,
    igstInr: 0,
    taxTotalInr: 0,
    grandTotalInr: 0,
    currency: SELLER_FINANCE_CURRENCY
  };

  const rows = [];
  filtered.forEach((order) => {
    const invoice = buildTaxInvoiceForRow(order, Array.isArray(products) ? products : []);
    if (!invoice) return;
    if (taxTypeFilter && taxTypeFilter !== "all" && normalizeToken(invoice.taxType) !== taxTypeFilter) {
      return;
    }
    const row = {
      invoiceNumber: String(invoice.invoiceNumber || ""),
      orderId: String(invoice.orderId || order.id || ""),
      issuedAt: toIso(invoice.issuedAt || order.createdAt),
      placeOfSupply: String(invoice.placeOfSupply || ""),
      placeOfSupplyCode: String(invoice.placeOfSupplyCode || ""),
      sellerState: String(invoice.seller && invoice.seller.state || ""),
      taxType: String(invoice.taxType || ""),
      taxableValueInr: roundInrAmount(invoice.taxableValue),
      cgstRate: roundInrAmount(invoice.cgstRate),
      cgstInr: roundInrAmount(invoice.cgstTotal),
      sgstRate: roundInrAmount(invoice.sgstRate),
      sgstInr: roundInrAmount(invoice.sgstTotal),
      igstRate: roundInrAmount(invoice.igstRate),
      igstInr: roundInrAmount(invoice.igstTotal),
      taxTotalInr: roundInrAmount(invoice.taxTotal),
      grandTotalInr: roundInrAmount(invoice.grandTotal),
      grandTotalFormatted: formatInrSafe(invoice.grandTotal)
    };
    totals.invoiceCount += 1;
    totals.taxableValueInr = roundInrAmount(totals.taxableValueInr + row.taxableValueInr);
    totals.cgstInr = roundInrAmount(totals.cgstInr + row.cgstInr);
    totals.sgstInr = roundInrAmount(totals.sgstInr + row.sgstInr);
    totals.igstInr = roundInrAmount(totals.igstInr + row.igstInr);
    totals.taxTotalInr = roundInrAmount(totals.taxTotalInr + row.taxTotalInr);
    totals.grandTotalInr = roundInrAmount(totals.grandTotalInr + row.grandTotalInr);
    rows.push(row);
  });

  const columns = [
    { key: "invoiceNumber", label: "invoice_number" },
    { key: "orderId", label: "order_id" },
    { key: "issuedAt", label: "issued_at" },
    { key: "placeOfSupply", label: "place_of_supply" },
    { key: "placeOfSupplyCode", label: "place_of_supply_code" },
    { key: "sellerState", label: "seller_state" },
    { key: "taxType", label: "tax_type" },
    { key: "taxableValueInr", label: "taxable_value_inr" },
    { key: "cgstRate", label: "cgst_rate" },
    { key: "cgstInr", label: "cgst_inr" },
    { key: "sgstRate", label: "sgst_rate" },
    { key: "sgstInr", label: "sgst_inr" },
    { key: "igstRate", label: "igst_rate" },
    { key: "igstInr", label: "igst_inr" },
    { key: "taxTotalInr", label: "tax_total_inr" },
    { key: "grandTotalInr", label: "grand_total_inr" },
    { key: "grandTotalFormatted", label: "grand_total_formatted" }
  ];

  return {
    ok: true,
    kind: "gst",
    currency: SELLER_FINANCE_CURRENCY,
    filename: "electromart-gst-tax-splits.csv",
    contentType: SELLER_FINANCE_CSV_CONTENT_TYPE,
    columns: columns.map((column) => column.key),
    rowCount: rows.length,
    totals,
    csv: buildCsvDocument(columns, rows)
  };
}

function buildSellerFinanceExport(db, kind, options = {}) {
  const normalizedKind = normalizeToken(kind);
  if (!EXPORT_KINDS.includes(normalizedKind)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_EXPORT_KIND",
      message: "Choose orders, refunds or gst for the seller finance export."
    };
  }
  ensureSellerFinanceCollections(db);
  if (normalizedKind === "orders") {
    return buildOrdersCsv(db.orders, { ...options, products: db.products });
  }
  if (normalizedKind === "refunds") {
    return buildRefundsCsv(db, options);
  }
  return buildGstTaxExportCsv(db.orders, db.products, options);
}

/* ==========================================================================
   Courier & RTO risk scoring helpers
   ========================================================================== */

function isCodPaymentMethod(order = {}) {
  const method = normalizeToken(
    order.paymentMode
    || order.paymentMethod
    || order.payment
    || order.method
  );
  const token = method.replace(/[\s-]+/g, "_");
  return token === "cash_on_delivery"
    || method === "cod"
    || method === "cash"
    || method.includes("cod");
}

function isCancelledOrRefundedOrder(order = {}) {
  const status = normalizeOrderStatus(order);
  const paymentStatus = normalizeToken(order.paymentStatus);
  const refundStatus = normalizeToken(order.refundStatus);
  return CANCELLED_ORDER_STATUSES.has(status)
    || REFUNDED_ORDER_STATUSES.has(status)
    || paymentStatus === "refunded"
    || refundStatus === "refunded"
    || refundStatus === "partial_refund"
    || order.refunded === true;
}

function extractOrderAddressText(order = {}) {
  const address = order.shippingAddress || order.address || order.deliveryAddress || "";
  if (address && typeof address === "object") {
    return [
      address.line1 || address.addressLine || address.address || "",
      address.city || "",
      address.state || address.stateName || "",
      address.pincode || address.pinCode || address.zip || ""
    ].filter(Boolean).join(", ");
  }
  return String(address || "").trim();
}

function orderHasValidPincode(order = {}, addressText = "") {
  const direct = String(
    order.pincode
    || order.shippingPincode
    || order.postalCode
    || (order.shippingAddress && typeof order.shippingAddress === "object" && (order.shippingAddress.pincode || order.shippingAddress.pinCode))
    || ""
  ).trim();
  if (/^\d{6}$/.test(direct)) return true;
  return /\b\d{6}\b/.test(addressText);
}

function orderHasState(order = {}, addressText = "") {
  if (String(order.shippingState || order.state || order.customerState || "").trim()) {
    return true;
  }
  if (order.shippingAddress && typeof order.shippingAddress === "object"
    && String(order.shippingAddress.state || order.shippingAddress.stateName || "").trim()) {
    return true;
  }
  return Boolean(extractStateName(addressText));
}

function resolveRiskTier(score) {
  if (score >= RTO_HIGH_RISK_THRESHOLD) return "high";
  if (score >= RTO_MEDIUM_RISK_THRESHOLD) return "medium";
  return "low";
}

function scoreOrderRtoRisk(order = {}, options = {}) {
  const source = order && typeof order === "object" ? order : {};
  const language = normalizeSellerOpsLanguage(options.language || source.language || "en");
  const isCod = options.paymentMode !== undefined
    ? normalizeToken(options.paymentMode) === "cod"
    : isCodPaymentMethod(source);
  const paymentMode = isCod ? "cod" : "prepaid";
  const total = Math.max(0, roundInrAmount(source.total));
  const addressText = extractOrderAddressText(source);
  const hasPincode = orderHasValidPincode(source, addressText);
  const hasState = orderHasState(source, addressText);
  const paymentStatus = normalizeToken(source.paymentStatus);
  const paidLike = PAID_PAYMENT_STATUSES.has(paymentStatus);
  const customerVerified = options.customerVerified === true
    || source.phoneVerified === true
    || source.customerPhoneVerified === true
    || source.mobileVerified === true;
  const history = options.customerHistory && typeof options.customerHistory === "object"
    ? options.customerHistory
    : (options.history && typeof options.history === "object" ? options.history : {});
  const rtoHistory = Math.max(0, Math.floor(asNumber(
    history.rtoOrders !== undefined ? history.rtoOrders : history.rtoCount,
    0
  )));
  const cancelledHistory = Math.max(0, Math.floor(asNumber(
    history.cancelledOrders !== undefined ? history.cancelledOrders : history.cancelledCount,
    0
  )));
  const courierRtoRate = clampNumber(asNumber(options.courierRtoRate, 0), 0, 1);
  const orderStatus = normalizeOrderStatus(source);

  let score = 10;
  const reasons = [];
  const addReason = (code, label, points) => {
    score += points;
    reasons.push({ code, label, points });
  };

  if (isCod) {
    addReason("cod_order", "Cash on Delivery order", 30);
  } else {
    addReason("prepaid_order", "Prepaid order", -4);
  }

  if (total >= 50000) {
    addReason("high_value_order", "High-value order (INR 50,000+)", 22);
  } else if (total >= 20000) {
    addReason("mid_value_order", "Mid-value order (INR 20,000+)", 15);
  } else if (total >= 5000) {
    addReason("elevated_value_order", "Elevated-value order (INR 5,000+)", 8);
  } else if (total >= 1000) {
    addReason("standard_value_order", "Standard-value order", 4);
  }

  if (!isCod && !paidLike) {
    addReason("payment_not_settled", "Prepaid payment is not settled yet", 8);
  }

  if (!hasPincode) {
    addReason("missing_pincode", "Delivery PIN code missing or invalid", 14);
  } else if (addressText.replace(/\s+/g, " ").trim().length < 18) {
    addReason("short_address", "Delivery address is incomplete", 6);
  }
  if (!hasState) {
    addReason("missing_state", "Delivery state could not be inferred", 4);
  }
  if (customerVerified) {
    addReason("customer_verified", "Customer mobile is verified", -8);
  } else {
    addReason("customer_unverified", "Customer mobile is not verified", 5);
  }
  if (rtoHistory > 0) {
    addReason("prior_rto_history", `${rtoHistory} prior RTO/returned order(s)`, Math.min(24, rtoHistory * 10));
  }
  if (cancelledHistory > 0) {
    addReason("prior_cancellation_history", `${cancelledHistory} prior cancelled order(s)`, Math.min(12, cancelledHistory * 4));
  }
  if (courierRtoRate > 0.15) {
    addReason("weak_courier_performance", "Courier RTO rate is above 15%", 14);
  } else if (courierRtoRate > 0.08) {
    addReason("watch_courier_performance", "Courier RTO rate is above 8%", 8);
  } else if (courierRtoRate > 0.03) {
    addReason("courier_rto_baseline", "Courier has a small RTO baseline", 3);
  }
  if (RTO_ORDER_STATUSES.has(orderStatus)) {
    addReason("order_rto_status", "Order is already marked returned/RTO", 18);
  } else if (CANCELLED_ORDER_STATUSES.has(orderStatus)) {
    addReason("order_cancelled_status", "Order was cancelled", 10);
  }

  score = clampNumber(Math.round(score), 0, 100);
  const riskTier = resolveRiskTier(score);
  let actionKey;
  let recommendPrepaidOnly = false;
  let requiresCodVerification = false;
  let requiresManualReview = false;

  if (riskTier === "high") {
    if (isCod) {
      actionKey = "blocked_cod";
      recommendPrepaidOnly = true;
      requiresCodVerification = true;
      requiresManualReview = true;
    } else {
      actionKey = "manual_review";
      requiresManualReview = true;
    }
  } else if (riskTier === "medium") {
    if (isCod) {
      actionKey = "cod_verify";
      requiresCodVerification = true;
      recommendPrepaidOnly = true;
    } else {
      actionKey = "manual_review";
      requiresManualReview = true;
    }
  } else {
    actionKey = isCod ? "standard_dispatch" : "prepaid_safe";
  }

  return {
    ok: true,
    orderId: String(source.id || ""),
    currency: SELLER_FINANCE_CURRENCY,
    totalInr: total,
    totalFormatted: formatInrSafe(total),
    language,
    supportedLanguages: [...SUPPORTED_SELLER_OPS_LANGUAGES],
    paymentMode,
    paymentModeKey: paymentMode,
    paymentModeLabel: getRtoRiskLabel(language, paymentMode),
    isCod,
    isPrepaid: !isCod,
    riskScore: score,
    riskTier,
    riskTierLabel: getRtoRiskLabel(language, riskTier),
    actionKey,
    actionLabel: getRtoRiskLabel(language, actionKey),
    statusKey: actionKey,
    statusLabel: getRtoRiskLabel(language, actionKey),
    recommendPrepaidOnly,
    requiresCodVerification,
    requiresManualReview,
    courierName: String(source.courierName || source.courier || (source.dispatch && source.dispatch.courierName) || "Unassigned").trim() || "Unassigned",
    reasons
  };
}

function buildCustomerRiskHistory(orders = []) {
  const history = new Map();
  (Array.isArray(orders) ? orders : []).forEach((order) => {
    const userId = String(order && (order.userId || order.customerId) || "").trim();
    if (!userId) return;
    const entry = history.get(userId) || {
      totalOrders: 0,
      rtoOrders: 0,
      cancelledOrders: 0
    };
    entry.totalOrders += 1;
    const status = normalizeOrderStatus(order);
    if (RTO_ORDER_STATUSES.has(status)) entry.rtoOrders += 1;
    if (CANCELLED_ORDER_STATUSES.has(status)) entry.cancelledOrders += 1;
    history.set(userId, entry);
  });
  return history;
}

function courierNameForOrder(order = {}) {
  return String(
    order.courierName
    || order.courier
    || (order.dispatch && order.dispatch.courierName)
    || "Unassigned"
  ).trim() || "Unassigned";
}

function computeCourierStats(orders = []) {
  const stats = new Map();
  (Array.isArray(orders) ? orders : []).forEach((order) => {
    const courierName = courierNameForOrder(order);
    const entry = stats.get(courierName) || {
      courierName,
      totalOrders: 0,
      codOrders: 0,
      rtoOrders: 0,
      cancelledOrders: 0,
      deliveredOrders: 0
    };
    entry.totalOrders += 1;
    if (isCodPaymentMethod(order)) entry.codOrders += 1;
    const status = normalizeOrderStatus(order);
    if (RTO_ORDER_STATUSES.has(status)) entry.rtoOrders += 1;
    if (CANCELLED_ORDER_STATUSES.has(status)) entry.cancelledOrders += 1;
    if (status === "delivered") entry.deliveredOrders += 1;
    stats.set(courierName, entry);
  });
  stats.forEach((entry, key) => {
    entry.rtoRate = entry.totalOrders ? roundInrAmount(entry.rtoOrders / entry.totalOrders) : 0;
    entry.deliveryRate = entry.totalOrders ? roundInrAmount(entry.deliveredOrders / entry.totalOrders) : 0;
    entry.performanceKey = entry.rtoRate > 0.15
      ? "courier_poor"
      : (entry.rtoRate > 0.05 ? "courier_watch" : "courier_reliable");
    stats.set(key, entry);
  });
  return stats;
}

function buildRtoRiskReport(db, options = {}) {
  const source = db && typeof db === "object" ? db : {};
  const orders = Array.isArray(source.orders) ? source.orders : [];
  const language = normalizeSellerOpsLanguage(options.language || "en");
  const limit = clampNumber(Math.floor(asNumber(options.limit, 50)), 1, 200);
  const customerHistory = buildCustomerRiskHistory(orders);
  const courierStats = computeCourierStats(orders);
  const scoredOrders = orders
    .filter((order) => order && typeof order === "object")
    .map((order) => {
      const userId = String(order.userId || order.customerId || "").trim();
      const courier = courierNameForOrder(order);
      return scoreOrderRtoRisk(order, {
        language,
        customerHistory: userId ? customerHistory.get(userId) : {},
        courierRtoRate: courierStats.has(courier) ? courierStats.get(courier).rtoRate : 0
      });
    })
    .sort((left, right) => (
      right.riskScore - left.riskScore
      || right.totalInr - left.totalInr
      || left.orderId.localeCompare(right.orderId)
    ));

  const summary = {
    totalOrders: scoredOrders.length,
    lowRisk: scoredOrders.filter((entry) => entry.riskTier === "low").length,
    mediumRisk: scoredOrders.filter((entry) => entry.riskTier === "medium").length,
    highRisk: scoredOrders.filter((entry) => entry.riskTier === "high").length,
    codOrders: scoredOrders.filter((entry) => entry.isCod).length,
    prepaidOrders: scoredOrders.filter((entry) => entry.isPrepaid).length,
    highRiskCodOrders: scoredOrders.filter((entry) => entry.isCod && entry.riskTier === "high").length,
    codVerificationRequired: scoredOrders.filter((entry) => entry.requiresCodVerification).length,
    prepaidOnlyRecommended: scoredOrders.filter((entry) => entry.recommendPrepaidOnly).length,
    averageRiskScore: scoredOrders.length
      ? roundInrAmount(scoredOrders.reduce((sum, entry) => sum + entry.riskScore, 0) / scoredOrders.length)
      : 0,
    currency: SELLER_FINANCE_CURRENCY
  };

  const courierPerformance = Array.from(courierStats.values())
    .map((entry) => ({
      courierName: entry.courierName,
      totalOrders: entry.totalOrders,
      codOrders: entry.codOrders,
      rtoOrders: entry.rtoOrders,
      cancelledOrders: entry.cancelledOrders,
      deliveredOrders: entry.deliveredOrders,
      rtoRate: entry.rtoRate,
      deliveryRate: entry.deliveryRate,
      performanceKey: entry.performanceKey,
      statusLabel: getRtoRiskLabel(language, entry.performanceKey),
      language
    }))
    .sort((left, right) => (
      right.rtoRate - left.rtoRate
      || right.totalOrders - left.totalOrders
      || left.courierName.localeCompare(right.courierName)
    ));

  return {
    ok: true,
    kind: "electromart-courier-rto-risk-report",
    generatedAt: toIso(options.now || new Date()),
    currency: SELLER_FINANCE_CURRENCY,
    language,
    supportedLanguages: [...SUPPORTED_SELLER_OPS_LANGUAGES],
    statusLabels: getRtoRiskLabels(language).labels,
    summary,
    courierPerformance,
    scoredOrderCount: scoredOrders.length,
    orderScores: scoredOrders.slice(0, limit)
  };
}

/* ==========================================================================
   Daily sales + low-stock/restock digest generator (idempotent per IST day)
   ========================================================================== */

function buildTopSellingProductsForDay(orders = [], limit = 5) {
  const aggregate = new Map();
  orders.forEach((order) => {
    (Array.isArray(order.items) ? order.items : []).forEach((item) => {
      const productId = String(item && (item.productId || item.id) || "").trim();
      if (!productId) return;
      const quantity = Math.max(1, Math.floor(asNumber(item.quantity, 1)));
      const lineTotal = roundInrAmount(item.lineTotal !== undefined
        ? item.lineTotal
        : asNumber(item.price) * quantity);
      const current = aggregate.get(productId) || {
        productId,
        name: String(item.name || "Product"),
        quantity: 0,
        revenueInr: 0
      };
      current.quantity += quantity;
      current.revenueInr = roundInrAmount(current.revenueInr + lineTotal);
      aggregate.set(productId, current);
    });
  });
  return Array.from(aggregate.values())
    .sort((left, right) => right.revenueInr - left.revenueInr || right.quantity - left.quantity)
    .slice(0, limit)
    .map((entry) => ({
      ...entry,
      revenueFormatted: formatInrSafe(entry.revenueInr)
    }));
}

function buildDailySellerDigest(db, options = {}) {
  ensureSellerFinanceCollections(db);
  const now = toValidDate(options.now) || new Date();
  const dateKey = normalizeDateKey(options.dateKey || options.date) || dateKeyInIndia(now);
  const orders = db.orders.filter((order) => order && dateKeyInIndia(order.createdAt || order.orderedAt) === dateKey);
  const netOrders = orders.filter((order) => !isCancelledOrRefundedOrder(order));
  const payments = { codOrders: 0, prepaidOrders: 0, codRevenueInr: 0, prepaidRevenueInr: 0 };
  const tax = { taxableValueInr: 0, cgstInr: 0, sgstInr: 0, igstInr: 0, taxTotalInr: 0 };
  let grossOrderValueInr = 0;

  netOrders.forEach((order) => {
    const total = roundInrAmount(order.total);
    grossOrderValueInr = roundInrAmount(grossOrderValueInr + total);
    if (isCodPaymentMethod(order)) {
      payments.codOrders += 1;
      payments.codRevenueInr = roundInrAmount(payments.codRevenueInr + total);
    } else {
      payments.prepaidOrders += 1;
      payments.prepaidRevenueInr = roundInrAmount(payments.prepaidRevenueInr + total);
    }
    const invoice = buildTaxInvoiceForRow(order, db.products);
    if (invoice) {
      tax.taxableValueInr = roundInrAmount(tax.taxableValueInr + invoice.taxableValue);
      tax.cgstInr = roundInrAmount(tax.cgstInr + invoice.cgstTotal);
      tax.sgstInr = roundInrAmount(tax.sgstInr + invoice.sgstTotal);
      tax.igstInr = roundInrAmount(tax.igstInr + invoice.igstTotal);
      tax.taxTotalInr = roundInrAmount(tax.taxTotalInr + invoice.taxTotal);
    }
  });

  const dayRefunds = db.afterSalesCases
    .filter((caseItem) => caseItem && !normalizeToken(caseItem.status).includes("rejected"))
    .filter((caseItem) => dateKeyInIndia(caseItem.refundedAt || caseItem.updatedAt || caseItem.createdAt) === dateKey)
    .filter((caseItem) => asNumber(caseItem.refundAmount) > 0);
  const refundAmountInr = roundInrAmount(dayRefunds.reduce((sum, item) => sum + asNumber(item.refundAmount), 0));
  const netRevenueInr = roundInrAmount(grossOrderValueInr - refundAmountInr);
  const inventory = buildInventoryAlerts(db.products, db.inventorySettings || {});
  const restockRecommendations = inventory.alerts.map((alert) => ({
    ...alert,
    urgency: alert.status === "out" ? "critical" : "high"
  }));
  const totalRestockUnits = restockRecommendations.reduce((sum, item) => sum + item.suggestedRestock, 0);
  const riskReport = buildRtoRiskReport(db, { language: "en", limit: 1, now });

  const digest = {
    id: `SD-${dateKey}`,
    kind: "electromart-seller-daily-digest",
    schemaVersion: 1,
    dateKey,
    timezone: SELLER_FINANCE_TIMEZONE,
    currency: SELLER_FINANCE_CURRENCY,
    generatedAt: now.toISOString(),
    actor: String(options.actor || "system"),
    trigger: String(options.trigger || "manual"),
    revision: 1,
    sales: {
      totalOrders: orders.length,
      netOrders: netOrders.length,
      cancelledOrRefundedOrders: orders.length - netOrders.length,
      grossOrderValueInr,
      grossOrderValueFormatted: formatInrSafe(grossOrderValueInr),
      refundCount: dayRefunds.length,
      refundAmountInr,
      refundAmountFormatted: formatInrSafe(refundAmountInr),
      netRevenueInr,
      netRevenueFormatted: formatInrSafe(netRevenueInr),
      averageOrderValueInr: netOrders.length ? roundInrAmount(grossOrderValueInr / netOrders.length) : 0,
      averageOrderValueFormatted: formatInrSafe(netOrders.length ? grossOrderValueInr / netOrders.length : 0),
      ...payments,
      codRevenueFormatted: formatInrSafe(payments.codRevenueInr),
      prepaidRevenueFormatted: formatInrSafe(payments.prepaidRevenueInr),
      tax: {
        ...tax,
        taxTotalFormatted: formatInrSafe(tax.taxTotalInr),
        cgstFormatted: formatInrSafe(tax.cgstInr),
        sgstFormatted: formatInrSafe(tax.sgstInr),
        igstFormatted: formatInrSafe(tax.igstInr)
      },
      topProducts: buildTopSellingProductsForDay(netOrders)
    },
    inventory: {
      threshold: inventory.threshold,
      restockTarget: inventory.restockTarget,
      counts: inventory.counts,
      lowStock: inventory.lowStock,
      outOfStock: inventory.outOfStock,
      restockRecommendations,
      totalRestockUnits
    },
    risk: {
      highRiskOrders: riskReport.summary.highRisk,
      codOrders: riskReport.summary.codOrders,
      highRiskCodOrders: riskReport.summary.highRiskCodOrders,
      statusLabels: riskReport.statusLabels
    }
  };
  digest.message = `ElectroMart daily seller digest ${dateKey}: ${digest.sales.netOrders} net order(s), ${digest.sales.grossOrderValueFormatted} gross sales, ${digest.sales.refundAmountFormatted} refunds, ${digest.inventory.counts.out} out-of-stock and ${digest.inventory.counts.low} low-stock item(s). Restock ${digest.inventory.totalRestockUnits} unit(s).`;
  return digest;
}

function runDailySellerDigest(db, options = {}) {
  ensureSellerFinanceCollections(db);
  const requestedDate = options.dateKey || options.date;
  const normalizedDate = requestedDate !== undefined && requestedDate !== null && String(requestedDate).trim() !== ""
    ? normalizeDateKey(requestedDate)
    : "";
  if (requestedDate !== undefined && requestedDate !== null && String(requestedDate).trim() !== "" && !normalizedDate) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_DIGEST_DATE",
      message: "Use a valid date (YYYY-MM-DD) for the seller digest."
    };
  }
  const now = toValidDate(options.now) || new Date();
  const dateKey = normalizedDate || dateKeyInIndia(now);
  const existingIndex = db.sellerDailyDigests.findIndex((entry) => entry && entry.dateKey === dateKey);
  const existing = existingIndex >= 0 ? db.sellerDailyDigests[existingIndex] : null;
  const force = options.force === true;

  if (existing && !force) {
    return {
      ok: true,
      duplicate: true,
      alreadyGenerated: true,
      mutated: false,
      currency: SELLER_FINANCE_CURRENCY,
      digest: existing
    };
  }

  const digest = buildDailySellerDigest(db, {
    dateKey,
    now,
    actor: options.actor || "system",
    trigger: options.trigger || "manual"
  });
  if (existing) {
    digest.revision = Math.max(1, asNumber(existing.revision, 1)) + 1;
    digest.createdAt = existing.createdAt || existing.generatedAt || digest.generatedAt;
    db.sellerDailyDigests.splice(existingIndex, 1, digest);
  } else {
    digest.createdAt = digest.generatedAt;
    db.sellerDailyDigests.unshift(digest);
  }
  db.sellerDailyDigests = db.sellerDailyDigests
    .sort((left, right) => String(right.dateKey).localeCompare(String(left.dateKey)))
    .slice(0, MAX_DAILY_DIGESTS);

  recordSellerOpsEvent(db, "seller_daily_digest_generated", {
    createdAt: now.toISOString(),
    dateKey,
    revision: digest.revision,
    actor: digest.actor,
    trigger: digest.trigger,
    netOrders: digest.sales.netOrders,
    netRevenueInr: digest.sales.netRevenueInr,
    lowStockCount: digest.inventory.counts.low,
    outOfStockCount: digest.inventory.counts.out,
    restockUnits: digest.inventory.totalRestockUnits
  });

  return {
    ok: true,
    duplicate: false,
    alreadyGenerated: false,
    mutated: true,
    currency: SELLER_FINANCE_CURRENCY,
    digest
  };
}

function getLatestSellerDigest(db) {
  ensureSellerFinanceCollections(db);
  const digests = db.sellerDailyDigests
    .filter((entry) => entry && typeof entry === "object")
    .slice()
    .sort((left, right) => String(right.dateKey).localeCompare(String(left.dateKey)));
  return {
    ok: true,
    currency: SELLER_FINANCE_CURRENCY,
    count: digests.length,
    latest: digests[0] || null,
    digests: digests.slice(0, 30)
  };
}

module.exports = {
  EXPORT_KINDS,
  RTO_HIGH_RISK_THRESHOLD,
  RTO_MEDIUM_RISK_THRESHOLD,
  RTO_RISK_LABELS,
  SELLER_FINANCE_CSV_CONTENT_TYPE,
  SELLER_FINANCE_CURRENCY,
  SELLER_FINANCE_TIMEZONE,
  SUPPORTED_SELLER_OPS_LANGUAGES,
  buildCsvDocument,
  buildDailySellerDigest,
  buildGstTaxExportCsv,
  buildOrdersCsv,
  buildRefundsCsv,
  buildRtoRiskReport,
  buildSellerFinanceExport,
  calculateOrderRtoRisk: scoreOrderRtoRisk,
  courierNameForOrder,
  dateKeyInIndia,
  ensureSellerFinanceCollections,
  escapeCsvCell,
  formatInrSafe,
  getLatestSellerDigest,
  isCancelledOrRefundedOrder,
  isCodPaymentMethod,
  normalizeDateKey,
  recordSellerOpsEvent,
  runDailySellerDigest,
  scoreOrderRtoRisk,
  validateExportRange
};
