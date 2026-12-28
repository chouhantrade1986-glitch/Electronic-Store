/* ==========================================================================
   ElectroMart - Phase 131 lean daily payment reconciliation
   --------------------------------------------------------------------------
   Builds an internal, read-only day report that compares each ElectroMart
   order against its captured payment amount and refunded amount, without
   writing to the datastore. Mismatches become alert rows for Seller Central
   and the route layer appends an admin audit entry when mismatches exist.

   All amounts are INR (`Rs`) formatted from paise-preserving numbers already
   stored on payments/orders; no external Settlement API calls are made.
   ========================================================================== */
"use strict";

const ISSUE_MESSAGES = Object.freeze({
  order_paid_without_capture: "Order is marked paid but no captured payment amount is recorded.",
  captured_amount_mismatch: "Captured payment amount does not match the order total.",
  refund_exceeds_capture: "Refunded amount exceeds the captured payment amount.",
  payment_captured_order_not_paid: "Payment is captured but the order is not marked paid."
});

function toMoney(value) {
  const parsed = Number(value || 0);
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Number(parsed.toFixed(2));
}

function isValidReportDate(value) {
  const raw = String(value || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return false;
  }
  const parsed = new Date(`${raw}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === raw;
}

function resolveReportDate(value) {
  if (isValidReportDate(value)) {
    return String(value).trim();
  }
  return new Date().toISOString().slice(0, 10);
}

function dateOf(value) {
  if (!value) {
    return "";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  return parsed.toISOString().slice(0, 10);
}

function recordMatchesDate(record, dateKeys, date) {
  if (!record || typeof record !== "object") {
    return false;
  }
  return dateKeys.some((key) => dateOf(record[key]) === date);
}

function latestTimestamp(record) {
  if (!record || typeof record !== "object") {
    return 0;
  }
  return Math.max(
    new Date(record.updatedAt || 0).getTime() || 0,
    new Date(record.capturedAt || 0).getTime() || 0,
    new Date(record.createdAt || 0).getTime() || 0
  );
}

function buildEntry(order, payment) {
  const orderPaymentStatus = String(order && order.paymentStatus ? order.paymentStatus : "").trim().toLowerCase();
  const paymentStatus = String(payment && payment.status ? payment.status : "").trim().toLowerCase();
  const orderTotal = toMoney(order && order.total);
  const capturedAmount = payment ? toMoney(payment.amountCaptured) : 0;
  const refundedAmount = payment ? toMoney(payment.amountRefunded) : 0;
  const netAmount = toMoney(capturedAmount - refundedAmount);
  const disputeStatus = String(
    (payment && payment.disputeStatus)
    || (order && order.disputeStatus)
    || "none"
  ).trim().toLowerCase() || "none";
  const disputeHold = Boolean((payment && payment.disputeHold) || (order && order.disputeHold));
  const issues = [];
  const orderMarkedPaid = ["paid", "captured", "partially_refunded", "refunded"].includes(orderPaymentStatus);
  const paymentCapturedLike = ["captured", "partially_refunded", "refunded"].includes(paymentStatus);

  if (orderMarkedPaid && capturedAmount <= 0.005) {
    issues.push({
      code: "order_paid_without_capture",
      message: ISSUE_MESSAGES.order_paid_without_capture
    });
  }
  if (capturedAmount > 0.005 && orderTotal > 0 && Math.abs(capturedAmount - orderTotal) > 0.01) {
    issues.push({
      code: "captured_amount_mismatch",
      message: ISSUE_MESSAGES.captured_amount_mismatch
    });
  }
  if (refundedAmount > capturedAmount + 0.01) {
    issues.push({
      code: "refund_exceeds_capture",
      message: ISSUE_MESSAGES.refund_exceeds_capture
    });
  }
  if (capturedAmount > 0.005 && paymentCapturedLike && order && !orderMarkedPaid) {
    issues.push({
      code: "payment_captured_order_not_paid",
      message: ISSUE_MESSAGES.payment_captured_order_not_paid
    });
  }

  return {
    orderId: String(order && order.id ? order.id : (payment && payment.orderId ? payment.orderId : "")).trim(),
    paymentId: String(payment && payment.id ? payment.id : "").trim(),
    gatewayPaymentId: String(
      payment && payment.metadata && payment.metadata.gatewayPaymentId
        ? payment.metadata.gatewayPaymentId
        : ""
    ).trim(),
    orderPaymentStatus,
    paymentStatus,
    orderTotal,
    capturedAmount,
    refundedAmount,
    netAmount,
    disputeStatus,
    disputeHold,
    currency: "INR",
    issues,
    issueCodes: issues.map((issue) => issue.code)
  };
}

function buildDailyReconciliationReport(db, options = {}) {
  const source = db && typeof db === "object" ? db : {};
  const date = resolveReportDate(options.date);
  const orders = Array.isArray(source.orders) ? source.orders.filter((item) => item && typeof item === "object") : [];
  const payments = Array.isArray(source.payments) ? source.payments.filter((item) => item && typeof item === "object") : [];

  const ordersById = new Map(orders.map((order) => [String(order.id || "").trim(), order]));
  const orderDateKeys = ["createdAt", "paymentUpdatedAt"];
  const paymentDateKeys = ["createdAt", "capturedAt", "refundedAt", "authorizedAt", "failedAt"];

  const matchingOrderIds = new Set();
  orders.forEach((order) => {
    if (recordMatchesDate(order, orderDateKeys, date)) {
      matchingOrderIds.add(String(order.id || "").trim());
    }
  });

  const paymentsByOrder = new Map();
  const matchingPaymentOrderIds = new Set();
  payments.forEach((payment) => {
    const orderId = String(payment.orderId || "").trim();
    if (!paymentsByOrder.has(orderId)) {
      paymentsByOrder.set(orderId, []);
    }
    paymentsByOrder.get(orderId).push(payment);
    if (orderId && recordMatchesDate(payment, paymentDateKeys, date)) {
      matchingPaymentOrderIds.add(orderId);
    }
  });

  const allOrderIds = new Set([...matchingOrderIds, ...matchingPaymentOrderIds]);
  const entries = [];
  allOrderIds.forEach((orderId) => {
    const order = ordersById.get(orderId) || null;
    const orderPayments = (paymentsByOrder.get(orderId) || []).slice().sort((left, right) => latestTimestamp(right) - latestTimestamp(left));
    const datedPayments = orderPayments.filter((payment) => recordMatchesDate(payment, paymentDateKeys, date));
    // Prefer a payment touched on the report date, otherwise the freshest
    // payment linked to an order created on the report date.
    const payment = datedPayments[0] || (order && recordMatchesDate(order, orderDateKeys, date) ? orderPayments[0] : null) || null;
    if (!order && !payment) {
      return;
    }
    entries.push(buildEntry(order, payment));
  });

  entries.sort((left, right) => String(left.orderId || "").localeCompare(String(right.orderId || "")));

  const alerts = [];
  entries.forEach((entry) => {
    entry.issues.forEach((issue) => {
      alerts.push({
        code: issue.code,
        message: issue.message,
        severity: "warning",
        orderId: entry.orderId,
        paymentId: entry.paymentId,
        orderPaymentStatus: entry.orderPaymentStatus,
        paymentStatus: entry.paymentStatus
      });
    });
  });

  const totalCaptured = toMoney(entries.reduce((sum, entry) => sum + entry.capturedAmount, 0));
  const totalRefunded = toMoney(entries.reduce((sum, entry) => sum + entry.refundedAmount, 0));
  const totalNet = toMoney(entries.reduce((sum, entry) => sum + entry.netAmount, 0));
  const mismatchEntries = entries.filter((entry) => entry.issues.length > 0);
  const mismatchCodes = [...new Set(alerts.map((alert) => alert.code))].sort();

  return {
    date,
    timezone: "UTC",
    currency: "INR",
    generatedAt: new Date().toISOString(),
    summary: {
      totalEntries: entries.length,
      matchedCount: entries.length - mismatchEntries.length,
      mismatchCount: mismatchEntries.length,
      alertCount: alerts.length,
      mismatchCodes,
      totalCaptured,
      totalRefunded,
      totalNet
    },
    entries,
    alerts
  };
}

function escapeCsvCell(value) {
  const raw = value === undefined || value === null ? "" : String(value);
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, "\"\"")}"`;
  }
  return raw;
}

function buildReconciliationCsv(report) {
  const safeReport = report && typeof report === "object" ? report : {};
  const entries = Array.isArray(safeReport.entries) ? safeReport.entries : [];
  const header = [
    "orderId",
    "paymentId",
    "orderPaymentStatus",
    "paymentStatus",
    "orderTotal",
    "capturedAmount",
    "refundedAmount",
    "netAmount",
    "disputeStatus",
    "issueCodes"
  ];
  const lines = [header.join(",")];
  entries.forEach((entry) => {
    const row = [
      entry.orderId,
      entry.paymentId,
      entry.orderPaymentStatus,
      entry.paymentStatus,
      toMoney(entry.orderTotal).toFixed(2),
      toMoney(entry.capturedAmount).toFixed(2),
      toMoney(entry.refundedAmount).toFixed(2),
      toMoney(entry.netAmount).toFixed(2),
      entry.disputeStatus,
      Array.isArray(entry.issueCodes) ? entry.issueCodes.join("|") : ""
    ];
    lines.push(row.map(escapeCsvCell).join(","));
  });
  return `${lines.join("\r\n")}\r\n`;
}

module.exports = {
  ISSUE_MESSAGES,
  buildDailyReconciliationReport,
  buildReconciliationCsv,
  isValidReportDate,
  resolveReportDate
};
