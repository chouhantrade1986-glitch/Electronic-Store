/* ==========================================================================
   ElectroMart — Phase 83 seller analytics & anomaly engine
   --------------------------------------------------------------------------
   Read-only intelligence for Seller Central. Everything here is pure: the
   route reads the datastore once and hands plain arrays to these helpers, so
   the numbers can be unit tested without a server or a database.

   Business context: the store launches lean with 1–2 units per SKU. A stock
   level of 2 is therefore healthy inventory, *not* an alarm. Only
   `stock <= (product.lowStockThreshold ?? 1)` (and `stock > 0`) is a
   "Last Unit Remaining" warning, while `stock === 0` is always out of stock.
   ========================================================================== */
"use strict";

const DEFAULT_LOW_STOCK_THRESHOLD = 1;
const DEFAULT_TREND_DAYS = 7;
const ALLOWED_TREND_DAYS = [7, 30];

const ANOMALY_WINDOW_HOURS = 24;
const CANCELLATION_SPIKE_MIN_ORDERS = 4;
const CANCELLATION_SPIKE_RATE = 0.3;
const CANCELLATION_SPIKE_RECENT_COUNT = 3;
const REFUND_SPIKE_RECENT_COUNT = 3;
const REFUND_SPIKE_RATE = 0.2;
const SECURITY_ATTEMPT_ALERT_THRESHOLD = 5;
const HIGH_VALUE_ORDER_THRESHOLD = 50000;
const HIGH_VALUE_BURST_MIN_ORDERS = 3;
const HIGH_VALUE_BURST_WINDOW_MS = 10 * 60 * 1000;

const SECURITY_SIGNAL_PATTERN = /(fail|tamper|replay|rate[_-]?limit|brute|unauthor|forbidden|fraud|lockout)/i;

function asNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function roundCurrency(value) {
  return Number((asNumber(value) + Number.EPSILON).toFixed(2));
}

function normalizeToken(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeStockLevel(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.floor(parsed));
}

function normalizeStockThreshold(value, fallback = DEFAULT_LOW_STOCK_THRESHOLD) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.floor(parsed));
}

/**
 * Lean-launch stock classification.
 *   stock === 0                     → "out"
 *   0 < stock <= threshold          → "last_unit" (default threshold 1)
 *   stock >  threshold              → "healthy" (2 units is healthy!)
 */
function classifyStockState(product) {
  const source = product && typeof product === "object" ? product : {};
  const stock = normalizeStockLevel(source.stock);
  const threshold = normalizeStockThreshold(source.lowStockThreshold, DEFAULT_LOW_STOCK_THRESHOLD);
  let status = "healthy";
  if (stock <= 0) {
    status = "out";
  } else if (stock <= threshold) {
    status = "last_unit";
  }
  return {
    id: String(source.id || ""),
    name: String(source.name || "Product"),
    sku: String(source.sku || ""),
    category: String(source.category || ""),
    price: roundCurrency(source.price),
    stock,
    lowStockThreshold: threshold,
    status,
    restockTarget: normalizeStockThreshold(source.restockTarget, Math.max(threshold + 1, 5))
  };
}

/**
 * Splits the catalogue into last-unit alerts, out-of-stock alerts and a
 * healthy bucket. Launching with two units per product produces zero alerts.
 */
function buildInventoryAlerts(products = []) {
  const rows = (Array.isArray(products) ? products : []).map(classifyStockState);
  const lastUnit = rows.filter((row) => row.status === "last_unit");
  const outOfStock = rows.filter((row) => row.status === "out");
  const healthy = rows.filter((row) => row.status === "healthy");
  return {
    counts: {
      total: rows.length,
      healthy: healthy.length,
      lastUnit: lastUnit.length,
      outOfStock: outOfStock.length
    },
    lastUnit,
    outOfStock,
    healthy: healthy.map((row) => row.id)
  };
}

function isRefundedOrder(order) {
  const paymentStatus = normalizeToken(order && order.paymentStatus);
  const refundStatus = normalizeToken(order && order.refundStatus);
  return (order && order.refunded === true)
    || paymentStatus === "refunded"
    || refundStatus === "refunded"
    || refundStatus === "partial_refund";
}

function isCancelledOrder(order) {
  return normalizeToken(order && order.status) === "cancelled";
}

function isNetRevenueOrder(order) {
  if (!order || typeof order !== "object") return false;
  if (isCancelledOrder(order)) return false;
  if (isRefundedOrder(order)) return false;
  return true;
}

function computeRevenueSummary(orders = []) {
  let grossRevenue = 0;
  let netRevenue = 0;
  let cancelledRevenue = 0;
  let refundedRevenue = 0;
  let netOrderCount = 0;
  let cancelledOrderCount = 0;
  let refundedOrderCount = 0;

  (Array.isArray(orders) ? orders : []).forEach((order) => {
    const total = roundCurrency(order && order.total);
    grossRevenue = roundCurrency(grossRevenue + total);
    if (isCancelledOrder(order)) {
      cancelledRevenue = roundCurrency(cancelledRevenue + total);
      cancelledOrderCount += 1;
      return;
    }
    if (isRefundedOrder(order)) {
      refundedRevenue = roundCurrency(refundedRevenue + total);
      refundedOrderCount += 1;
      return;
    }
    netRevenue = roundCurrency(netRevenue + total);
    netOrderCount += 1;
  });

  return {
    grossRevenue: roundCurrency(grossRevenue),
    netRevenue: roundCurrency(netRevenue),
    cancelledRevenue: roundCurrency(cancelledRevenue),
    refundedRevenue: roundCurrency(refundedRevenue),
    netOrderCount,
    cancelledOrderCount,
    refundedOrderCount,
    averageOrderValue: netOrderCount ? roundCurrency(netRevenue / netOrderCount) : 0
  };
}

function countOrdersByStatus(orders = []) {
  const counts = {};
  (Array.isArray(orders) ? orders : []).forEach((order) => {
    const status = normalizeToken(order && order.status) || "processing";
    counts[status] = (counts[status] || 0) + 1;
  });
  return counts;
}

function countOpenOrders(orders = []) {
  const terminal = new Set(["delivered", "cancelled", "refunded", "returned"]);
  return (Array.isArray(orders) ? orders : []).filter((order) => {
    const status = normalizeToken(order && order.status) || "processing";
    return !terminal.has(status);
  }).length;
}

function buildTopProducts(orders = [], limit = 5) {
  const aggregate = new Map();
  (Array.isArray(orders) ? orders : [])
    .filter((order) => isNetRevenueOrder(order))
    .forEach((order) => {
      (Array.isArray(order.items) ? order.items : []).forEach((item) => {
        const productId = String(item && item.productId || item && item.id || "").trim();
        if (!productId) return;
        const quantity = Math.max(1, Math.floor(asNumber(item.quantity) || 1));
        const lineTotal = roundCurrency(
          item && item.lineTotal !== undefined
            ? item.lineTotal
            : asNumber(item && item.price) * quantity
        );
        const current = aggregate.get(productId) || {
          productId,
          name: String(item && item.name || "Product"),
          quantity: 0,
          revenue: 0
        };
        current.quantity += quantity;
        current.revenue = roundCurrency(current.revenue + lineTotal);
        aggregate.set(productId, current);
      });
    });

  return Array.from(aggregate.values())
    .sort((left, right) => right.revenue - left.revenue || right.quantity - left.quantity)
    .slice(0, limit);
}

function dayKeyFrom(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

/**
 * Daily revenue series ending today (UTC day keys). Only net revenue orders
 * contribute, so cancelled/refunded orders never inflate the chart.
 */
function buildRevenueTrend(orders = [], options = {}) {
  const days = ALLOWED_TREND_DAYS.includes(Number(options.days))
    ? Number(options.days)
    : DEFAULT_TREND_DAYS;
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const end = new Date(now);
  const buckets = new Map();

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate() - offset));
    buckets.set(day.toISOString().slice(0, 10), { date: day.toISOString().slice(0, 10), revenue: 0, orders: 0 });
  }

  (Array.isArray(orders) ? orders : [])
    .filter((order) => isNetRevenueOrder(order))
    .forEach((order) => {
      const key = dayKeyFrom(order && order.createdAt);
      const bucket = key ? buckets.get(key) : null;
      if (!bucket) return;
      bucket.revenue = roundCurrency(bucket.revenue + roundCurrency(order.total));
      bucket.orders += 1;
    });

  return {
    days,
    totalRevenue: roundCurrency(Array.from(buckets.values()).reduce((sum, slot) => sum + slot.revenue, 0)),
    series: Array.from(buckets.values())
  };
}

function withinWindow(value, now, windowMs) {
  const time = new Date(value || 0).getTime();
  if (!Number.isFinite(time)) return false;
  return now - time <= windowMs && now - time >= 0;
}

function detectCancellationAnomaly(orders, now) {
  const list = Array.isArray(orders) ? orders : [];
  const total = list.length;
  if (!total) return null;
  const cancelled = list.filter(isCancelledOrder).length;
  const recentCancelled = list.filter((order) => isCancelledOrder(order)
    && withinWindow(order.createdAt, now, ANOMALY_WINDOW_HOURS * 60 * 60 * 1000)).length;
  const rate = total ? cancelled / total : 0;
  const spike = (total >= CANCELLATION_SPIKE_MIN_ORDERS && rate >= CANCELLATION_SPIKE_RATE)
    || recentCancelled >= CANCELLATION_SPIKE_RECENT_COUNT;
  if (!spike) return null;
  return {
    code: "cancellation_spike",
    severity: rate >= 0.5 || recentCancelled >= 5 ? "high" : "medium",
    count: cancelled,
    windowHours: ANOMALY_WINDOW_HOURS,
    message: `${cancelled} of ${total} orders were cancelled (${Math.round(rate * 100)}%). Review pricing, stock or payment issues before the launch traffic scales.`
  };
}

function detectRefundAnomaly(orders, now) {
  const list = Array.isArray(orders) ? orders : [];
  const total = list.length;
  if (!total) return null;
  const refunded = list.filter(isRefundedOrder).length;
  const recentRefunded = list.filter((order) => isRefundedOrder(order)
    && withinWindow(order.createdAt, now, ANOMALY_WINDOW_HOURS * 60 * 60 * 1000)).length;
  const rate = total ? refunded / total : 0;
  const spike = recentRefunded >= REFUND_SPIKE_RECENT_COUNT || rate >= REFUND_SPIKE_RATE;
  if (!spike) return null;
  return {
    code: "refund_spike",
    severity: rate >= 0.35 || recentRefunded >= 5 ? "high" : "medium",
    count: refunded,
    windowHours: ANOMALY_WINDOW_HOURS,
    message: `${refunded} of ${total} orders were refunded (${Math.round(rate * 100)}%). Check product quality notes and delivery SLAs.`
  };
}

function detectHighValueBurst(orders, now) {
  const candidates = (Array.isArray(orders) ? orders : [])
    .filter((order) => isNetRevenueOrder(order) && roundCurrency(order.total) >= HIGH_VALUE_ORDER_THRESHOLD)
    .map((order) => ({ order, time: new Date(order.createdAt || 0).getTime() }))
    .filter((entry) => Number.isFinite(entry.time) && withinWindow(entry.time, now, ANOMALY_WINDOW_HOURS * 60 * 60 * 1000))
    .sort((left, right) => left.time - right.time);

  for (let index = 0; index < candidates.length; index += 1) {
    const windowEnd = candidates[index].time + HIGH_VALUE_BURST_WINDOW_MS;
    const inWindow = candidates.filter((entry) => entry.time >= candidates[index].time && entry.time <= windowEnd);
    if (inWindow.length >= HIGH_VALUE_BURST_MIN_ORDERS) {
      return {
        code: "high_value_order_burst",
        severity: "high",
        count: inWindow.length,
        windowHours: ANOMALY_WINDOW_HOURS,
        message: `${inWindow.length} high-value orders (₹50,000+) landed within 10 minutes. Verify buyer intent before dispatch to avoid card-testing fraud.`
      };
    }
  }
  return null;
}

function detectSecurityAnomaly(securityAuditLog, now) {
  const events = (Array.isArray(securityAuditLog) ? securityAuditLog : [])
    .filter((event) => withinWindow(event && event.createdAt, now, ANOMALY_WINDOW_HOURS * 60 * 60 * 1000));
  const suspicious = events.filter((event) => {
    const outcome = normalizeToken(event && event.outcome);
    const eventKey = String(event && event.eventKey || "");
    const failed = ["failure", "failed", "blocked", "denied", "locked", "rejected"].includes(outcome);
    return failed || SECURITY_SIGNAL_PATTERN.test(eventKey);
  });
  if (suspicious.length < SECURITY_ATTEMPT_ALERT_THRESHOLD) return null;
  return {
    code: "security_attempt_spike",
    severity: suspicious.length >= SECURITY_ATTEMPT_ALERT_THRESHOLD * 2 ? "high" : "medium",
    count: suspicious.length,
    windowHours: ANOMALY_WINDOW_HOURS,
    message: `${suspicious.length} failed payment, tamper or blocked security events were recorded in the last ${ANOMALY_WINDOW_HOURS} hours. Review the audit trail and keep 2FA enforcement on.`
  };
}

function detectAnomalies(input = {}) {
  const now = Number.isFinite(input.now) ? input.now : Date.now();
  const orders = Array.isArray(input.orders) ? input.orders : [];
  const candidates = [
    detectCancellationAnomaly(orders, now),
    detectRefundAnomaly(orders, now),
    detectHighValueBurst(orders, now),
    detectSecurityAnomaly(input.securityAuditLog, now)
  ].filter(Boolean);

  const highCount = candidates.filter((anomaly) => anomaly.severity === "high").length;
  return {
    generatedAt: new Date(now).toISOString(),
    riskLevel: highCount > 0 ? "high" : candidates.length > 0 ? "medium" : "normal",
    count: candidates.length,
    flags: candidates
  };
}

/**
 * Full Seller Central payload. `days` switches the headline trend between the
 * 7-day and 30-day window without another catalogue read.
 */
function buildAnalyticsSummary(input = {}) {
  const now = Number.isFinite(input.now) ? input.now : Date.now();
  const orders = Array.isArray(input.orders) ? input.orders : [];
  const products = Array.isArray(input.products) ? input.products : [];
  const days = ALLOWED_TREND_DAYS.includes(Number(input.days)) ? Number(input.days) : DEFAULT_TREND_DAYS;
  const revenue = computeRevenueSummary(orders);
  const inventory = buildInventoryAlerts(products);
  const anomalies = detectAnomalies({ orders, securityAuditLog: input.securityAuditLog, now });

  return {
    generatedAt: new Date(now).toISOString(),
    currency: "INR",
    revenue,
    orders: {
      total: orders.length,
      active: countOpenOrders(orders),
      byStatus: countOrdersByStatus(orders)
    },
    paidOrderCount: revenue.netOrderCount,
    averageOrderValue: revenue.averageOrderValue,
    topProducts: buildTopProducts(orders),
    revenueTrend: buildRevenueTrend(orders, { days, now }),
    revenueTrend7Days: buildRevenueTrend(orders, { days: 7, now }),
    revenueTrend30Days: buildRevenueTrend(orders, { days: 30, now }),
    inventory,
    anomalies,
    riskLevel: anomalies.riskLevel
  };
}

/**
 * Validates `PATCH /api/admin/products/:id/stock`. Stock is mandatory and must
 * be a non-negative integer; the optional threshold uses the lean-launch
 * default of 1 when omitted.
 */
function validateStockUpdate(payload = {}) {
  const body = payload && typeof payload === "object" ? payload : {};
  const errors = [];
  let stock = null;
  let lowStockThreshold;

  if (body.stock === undefined || body.stock === null || body.stock === "") {
    errors.push("stock is required");
  } else {
    const parsed = Number(body.stock);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
      errors.push("stock must be a non-negative integer");
    } else {
      stock = parsed;
    }
  }

  if (body.lowStockThreshold !== undefined && body.lowStockThreshold !== null && body.lowStockThreshold !== "") {
    const parsed = Number(body.lowStockThreshold);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 0) {
      errors.push("lowStockThreshold must be a non-negative integer");
    } else {
      lowStockThreshold = parsed;
    }
  }

  if (errors.length) {
    return { ok: false, errors };
  }
  return { ok: true, stock, lowStockThreshold };
}

module.exports = {
  ANOMALY_WINDOW_HOURS,
  DEFAULT_LOW_STOCK_THRESHOLD,
  DEFAULT_TREND_DAYS,
  HIGH_VALUE_ORDER_THRESHOLD,
  SECURITY_ATTEMPT_ALERT_THRESHOLD,
  buildAnalyticsSummary,
  buildInventoryAlerts,
  buildRevenueTrend,
  buildTopProducts,
  classifyStockState,
  computeRevenueSummary,
  countOrdersByStatus,
  detectAnomalies,
  normalizeStockLevel,
  normalizeStockThreshold,
  roundCurrency,
  validateStockUpdate
};
