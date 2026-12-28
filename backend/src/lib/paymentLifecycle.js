const { randomUUID } = require("crypto");
const { appendOrderStatusEvent } = require("./orderStatus");
const { releaseInventoryForOrder } = require("./orderCommerce");
const {
  finalizeOrderPaymentSources,
  releaseOrderPaymentSources,
  refundOrderPaymentSources,
  revokeGiftCardsForOrder
} = require("./giftCards");

const { deriveDisputeHold, normalizeDisputeStatus } = require("./paymentWebhookState");

const ONLINE_PAYMENT_METHODS = new Set(["upi", "card", "netbanking"]);
const ACTIVE_PAYMENT_STATUSES = new Set(["pending", "requires_confirmation", "authorized"]);
const FINAL_PAYMENT_STATUSES = new Set(["captured", "failed", "cancelled", "refunded", "partially_refunded"]);
const REFUNDABLE_PAYMENT_STATUSES = new Set(["captured", "partially_refunded"]);
const PARTIAL_REFUND_STATUSES = new Set(["partially_refunded"]);

function toIsoDate(value) {
  const date = new Date(value || new Date().toISOString());
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString();
  }
  return date.toISOString();
}

function asMoney(value) {
  const parsed = Number(value || 0);
  if (!Number.isFinite(parsed)) {
    return 0;
  }
  return Number(parsed.toFixed(2));
}

function normalizePaymentMethod(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (ONLINE_PAYMENT_METHODS.has(raw)) {
    return raw;
  }
  return "cod";
}

function isOnlinePaymentMethod(value) {
  return ONLINE_PAYMENT_METHODS.has(normalizePaymentMethod(value));
}

function normalizePaymentStatus(value, method = "cod") {
  const normalizedMethod = normalizePaymentMethod(method);
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "paid") {
    return "captured";
  }
  if (raw === "pending" && isOnlinePaymentMethod(normalizedMethod)) {
    return "requires_confirmation";
  }
  if ([
    "requires_confirmation",
    "authorized",
    "captured",
    "partial_paid",
    "payment_mismatch",
    "failed",
    "cancelled",
    "refund_pending",
    "partially_refunded",
    "refunded"
  ].includes(raw)) {
    return raw;
  }
  return normalizedMethod === "cod" ? "authorized" : "requires_confirmation";
}

function mapPaymentStatusToOrderStatus(paymentStatus) {
  const status = normalizePaymentStatus(paymentStatus);
  if (status === "captured") {
    return "paid";
  }
  if (status === "requires_confirmation") {
    return "pending";
  }
  return status;
}

function buildPaymentEvent(status, message, createdAt, extra = {}) {
  const normalizedStatus = normalizePaymentStatus(status);
  return {
    status: normalizedStatus,
    message: String(message || "").trim() || defaultEventMessage(normalizedStatus),
    createdAt: toIsoDate(createdAt),
    ...(extra && typeof extra === "object" ? extra : {})
  };
}

function defaultEventMessage(status) {
  if (status === "requires_confirmation") {
    return "Payment attempt created.";
  }
  if (status === "authorized") {
    return "Payment authorized.";
  }
  if (status === "captured") {
    return "Payment captured successfully.";
  }
  if (status === "failed") {
    return "Payment failed.";
  }
  if (status === "partial_paid") {
    return "Partial payment captured. Balance is still due.";
  }
  if (status === "payment_mismatch") {
    return "Payment verification failed due to a mismatch.";
  }
  if (status === "cancelled") {
    return "Payment closed.";
  }
  if (status === "refund_pending") {
    return "Refund initiated.";
  }
  if (status === "partially_refunded") {
    return "Partial refund completed.";
  }
  if (status === "refunded") {
    return "Refund completed.";
  }
  return "Payment updated.";
}

function normalizePaymentTimeline(source, status, createdAt) {
  const rawTimeline = Array.isArray(source && source.timeline) ? source.timeline : [];
  const normalized = rawTimeline
    .map((entry) => {
      const entryStatus = normalizePaymentStatus(entry && entry.status ? entry.status : status);
      return buildPaymentEvent(entryStatus, entry && entry.message ? entry.message : "", entry && entry.createdAt ? entry.createdAt : createdAt, {
        code: entry && entry.code ? String(entry.code) : undefined
      });
    })
    .filter(Boolean)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  if (!normalized.length) {
    normalized.push(buildPaymentEvent(status, "", createdAt));
  }

  return normalized;
}

function normalizePaymentRecord(source) {
  const method = normalizePaymentMethod(source && source.method);
  const createdAt = toIsoDate(source && source.createdAt ? source.createdAt : new Date().toISOString());
  const status = normalizePaymentStatus(source && source.status, method);
  const amount = asMoney(source && source.amount);
  return {
    id: String(source && source.id ? source.id : randomUUID()),
    orderId: String(source && source.orderId ? source.orderId : "").trim(),
    userId: String(source && source.userId ? source.userId : "").trim(),
    method,
    provider: String(source && source.provider ? source.provider : method === "cod" ? "offline" : "simulated").trim().toLowerCase(),
    status,
    amount,
    currency: String(source && source.currency ? source.currency : "INR").trim().toUpperCase() || "INR",
    attempt: Math.max(1, Number.isFinite(Number(source && source.attempt)) ? Number(source.attempt) : 1),
    amountAuthorized: asMoney(source && source.amountAuthorized),
    amountCaptured: asMoney(source && source.amountCaptured),
    amountRefunded: asMoney(source && source.amountRefunded),
    gatewayReference: String(source && source.gatewayReference ? source.gatewayReference : "").trim(),
    receiptId: String(source && source.receiptId ? source.receiptId : "").trim(),
    lastMessage: String(source && source.lastMessage ? source.lastMessage : "").trim(),
    failureCode: String(source && source.failureCode ? source.failureCode : "").trim(),
    failureMessage: String(source && source.failureMessage ? source.failureMessage : "").trim(),
    createdAt,
    updatedAt: toIsoDate(source && source.updatedAt ? source.updatedAt : createdAt),
    authorizedAt: source && source.authorizedAt ? toIsoDate(source.authorizedAt) : "",
    capturedAt: source && source.capturedAt ? toIsoDate(source.capturedAt) : "",
    failedAt: source && source.failedAt ? toIsoDate(source.failedAt) : "",
    refundedAt: source && source.refundedAt ? toIsoDate(source.refundedAt) : "",
    metadata: source && source.metadata && typeof source.metadata === "object" ? { ...source.metadata } : {},
    timeline: normalizePaymentTimeline(source, status, createdAt)
  };
}

function ensurePaymentCollections(db) {
  if (!Array.isArray(db.payments)) {
    db.payments = [];
    return db.payments;
  }
  db.payments.forEach((payment, index) => {
    db.payments[index] = Object.assign(payment, normalizePaymentRecord(payment));
  });
  return db.payments;
}

function sortPaymentsNewestFirst(payments) {
  return [...payments].sort((left, right) => new Date(right.updatedAt || right.createdAt || 0).getTime() - new Date(left.updatedAt || left.createdAt || 0).getTime());
}

function listPaymentsForOrder(db, orderId) {
  ensurePaymentCollections(db);
  const normalizedOrderId = String(orderId || "").trim();
  return sortPaymentsNewestFirst(db.payments.filter((payment) => payment.orderId === normalizedOrderId));
}

function getLatestPaymentForOrder(db, orderId, predicate = null) {
  const payments = listPaymentsForOrder(db, orderId);
  if (typeof predicate !== "function") {
    return payments[0] || null;
  }
  return payments.find((payment) => predicate(payment)) || null;
}

function appendPaymentEvent(payment, status, message, createdAt, extra = {}) {
  const event = buildPaymentEvent(status, message, createdAt, extra);
  payment.timeline = Array.isArray(payment.timeline) ? payment.timeline : [];
  payment.timeline.push(event);
  payment.timeline = payment.timeline
    .slice(-30)
    .sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());
  payment.lastMessage = event.message;
  payment.updatedAt = event.createdAt;
  return payment.timeline;
}

function updateOrderPaymentState(order, nextStatus, options = {}) {
  order.paymentStatus = String(nextStatus || order.paymentStatus || "pending").trim().toLowerCase() || "pending";
  order.paymentUpdatedAt = toIsoDate(options.at || new Date().toISOString());
  if (options.paymentId) {
    order.latestPaymentId = String(options.paymentId).trim();
  }
  if (options.clearFailure) {
    delete order.paymentFailure;
  }
  if (options.failure) {
    order.paymentFailure = {
      code: String(options.failure.code || "").trim(),
      message: String(options.failure.message || "").trim(),
      at: toIsoDate(options.failure.at || options.at || new Date().toISOString()),
      paymentId: String(options.failure.paymentId || options.paymentId || order.latestPaymentId || "").trim()
    };
  }
}

function applyGatewayMetadata(payment, gatewayResult = {}) {
  if (!gatewayResult || typeof gatewayResult !== "object") {
    return payment;
  }
  payment.metadata = payment.metadata && typeof payment.metadata === "object" ? payment.metadata : {};
  if (gatewayResult.provider) {
    payment.provider = String(gatewayResult.provider).trim().toLowerCase() || payment.provider;
  }
  if (gatewayResult.gatewayOrderId) {
    const gatewayOrderId = String(gatewayResult.gatewayOrderId).trim();
    payment.gatewayReference = gatewayOrderId;
    payment.metadata.gatewayOrderId = gatewayOrderId;
  }
  if (gatewayResult.gatewayPaymentId) {
    payment.metadata.gatewayPaymentId = String(gatewayResult.gatewayPaymentId).trim();
  }
  if (gatewayResult.gatewayRefundId) {
    payment.metadata.gatewayRefundId = String(gatewayResult.gatewayRefundId).trim();
  }
  if (gatewayResult.gatewayStatus) {
    payment.metadata.gatewayStatus = String(gatewayResult.gatewayStatus).trim().toLowerCase();
  }
  if (gatewayResult.gatewayMethod) {
    payment.metadata.gatewayMethod = String(gatewayResult.gatewayMethod).trim().toLowerCase();
  }
  if (gatewayResult.gatewayFee !== undefined) {
    payment.metadata.gatewayFee = Number(gatewayResult.gatewayFee || 0);
  }
  if (gatewayResult.gatewayTax !== undefined) {
    payment.metadata.gatewayTax = Number(gatewayResult.gatewayTax || 0);
  }
  if (gatewayResult.gatewayPayload && typeof gatewayResult.gatewayPayload === "object") {
    payment.metadata.lastGatewayPayload = { ...gatewayResult.gatewayPayload };
  }
  if (gatewayResult.email) {
    payment.metadata.customerEmail = String(gatewayResult.email).trim();
  }
  if (gatewayResult.contact) {
    payment.metadata.customerContact = String(gatewayResult.contact).trim();
  }
  return payment;
}

function buildBlockedPaymentIntentResult(order, status, message, extra = {}) {
  return {
    ok: false,
    blocked: true,
    status,
    message,
    payment: null,
    order,
    created: false,
    reused: false,
    ...extra
  };
}

function createPaymentIntent(db, order, user, options = {}) {
  ensurePaymentCollections(db);

  if (!order || typeof order !== "object") {
    return buildBlockedPaymentIntentResult(order, 404, "Order not found.");
  }

  const method = normalizePaymentMethod(options.method || order.paymentMethod);
  const createdAt = toIsoDate(options.at || new Date().toISOString());
  const orderStatus = String(order.status || "").trim().toLowerCase();
  const orderPaymentStatus = String(order.paymentStatus || "").trim().toLowerCase();
  if (orderStatus === "cancelled") {
    return buildBlockedPaymentIntentResult(order, 409, "Cancelled orders cannot receive payment intents.");
  }
  if (orderPaymentStatus === "paid" || orderPaymentStatus === "captured") {
    return buildBlockedPaymentIntentResult(order, 409, "This order is already paid.");
  }
  if (orderPaymentStatus === "refunded" || orderPaymentStatus === "refund_pending") {
    return buildBlockedPaymentIntentResult(order, 409, "Refunded orders require a fresh checkout.");
  }

  const latestPayment = getLatestPaymentForOrder(db, order.id);
  if (latestPayment) {
    if (latestPayment.status === "captured") {
      return buildBlockedPaymentIntentResult(order, 409, "This order is already paid.", { payment: latestPayment });
    }
    if (latestPayment.status === "refunded" || latestPayment.status === "refund_pending") {
      return buildBlockedPaymentIntentResult(order, 409, "Refunded orders require a fresh checkout.", { payment: latestPayment });
    }
    if (latestPayment.status === "authorized" && latestPayment.method === "cod" && method !== "cod") {
      return buildBlockedPaymentIntentResult(order, 409, "This order is already confirmed for Cash on Delivery. Place a fresh order to switch payment methods.", { payment: latestPayment });
    }
  }

  const latestActivePayment = getLatestPaymentForOrder(db, order.id, (payment) => {
    return payment.method === method && ACTIVE_PAYMENT_STATUSES.has(payment.status);
  });
  if (!latestActivePayment) {
    const conflictingActivePayment = getLatestPaymentForOrder(db, order.id, (payment) => {
      return payment.method !== method && ACTIVE_PAYMENT_STATUSES.has(payment.status);
    });
    if (conflictingActivePayment) {
      return buildBlockedPaymentIntentResult(order, 409, "Complete or cancel the active payment attempt before switching payment methods.", { payment: conflictingActivePayment });
    }
  }

  if (latestActivePayment) {
    updateOrderPaymentState(order, mapPaymentStatusToOrderStatus(latestActivePayment.status), {
      at: createdAt,
      paymentId: latestActivePayment.id,
      clearFailure: true
    });
    return {
      ok: true,
      payment: latestActivePayment,
      created: false,
      reused: true
    };
  }
  const payment = normalizePaymentRecord({
    id: randomUUID(),
    orderId: order.id,
    userId: user && user.id ? user.id : order.userId,
    method,
    provider: options.provider || (method === "cod" ? "offline" : "simulated"),
    status: method === "cod" ? "authorized" : "requires_confirmation",
    amount: asMoney(order && order.paymentBreakdown && order.paymentBreakdown.amountDue !== undefined
      ? order.paymentBreakdown.amountDue
      : order.total || 0),
    attempt: Math.max(1, Number(latestPayment && latestPayment.attempt ? latestPayment.attempt : 0) + 1),
    createdAt,
    updatedAt: createdAt,
    authorizedAt: method === "cod" ? createdAt : "",
    amountAuthorized: method === "cod"
      ? asMoney(order && order.paymentBreakdown && order.paymentBreakdown.amountDue !== undefined
        ? order.paymentBreakdown.amountDue
        : order.total || 0)
      : 0,
    metadata: options.metadata && typeof options.metadata === "object" ? options.metadata : {},
    receiptId: `PAY-${String(order.id).slice(0, 8).toUpperCase()}-${Date.now()}`,
    lastMessage: method === "cod" ? "Cash on delivery order confirmed." : "Payment attempt created."
  });

  if (method === "cod") {
    payment.timeline = [
      buildPaymentEvent("authorized", "Cash on delivery order confirmed.", createdAt)
    ];
  } else {
    payment.timeline = [
      buildPaymentEvent("requires_confirmation", "Payment attempt created.", createdAt)
    ];
  }

  db.payments.push(payment);
  updateOrderPaymentState(order, mapPaymentStatusToOrderStatus(payment.status), {
    at: createdAt,
    paymentId: payment.id,
    clearFailure: true
  });

  return {
    ok: true,
    payment,
    created: true,
    reused: false
  };
}

function getFailureFromDetails(method, details = {}) {
  const normalizedMethod = normalizePaymentMethod(method);
  const forceStatus = String(details.forceStatus || "").trim().toLowerCase();
  if (forceStatus === "failed") {
    return {
      code: "forced_failure",
      message: "Payment was declined during gateway simulation."
    };
  }

  if (normalizedMethod === "card") {
    const cardNumber = String(details.cardNumber || "").replace(/\D+/g, "");
    if (cardNumber.endsWith("0002")) {
      return {
        code: "card_declined",
        message: "Card payment was declined by the issuing bank."
      };
    }
    if (cardNumber.endsWith("9995")) {
      return {
        code: "insufficient_funds",
        message: "Card payment failed due to insufficient funds."
      };
    }
  }

  if (normalizedMethod === "upi") {
    const upiId = String(details.upiId || "").trim().toLowerCase();
    if (upiId.includes("fail") || upiId.includes("blocked")) {
      return {
        code: "upi_declined",
        message: "UPI payment request was declined."
      };
    }
  }

  if (normalizedMethod === "netbanking") {
    const bankName = String(details.bankName || "").trim().toLowerCase();
    if (bankName.includes("fail") || bankName.includes("down")) {
      return {
        code: "bank_unavailable",
        message: "Net banking payment failed because the bank session could not be completed."
      };
    }
  }

  return null;
}

function confirmPayment(db, payment, order, options = {}) {
  ensurePaymentCollections(db);
  if (!payment || typeof payment !== "object" || !order || typeof order !== "object") {
    return {
      ok: false,
      status: 404,
      payment: payment || null,
      order: order || null,
      message: "Payment or order not found."
    };
  }

  const at = toIsoDate(options.at || new Date().toISOString());
  const normalizedPayment = Object.assign(payment, normalizePaymentRecord(payment));
  if (normalizedPayment.orderId && order.id && String(normalizedPayment.orderId) !== String(order.id)) {
    return {
      ok: false,
      status: 409,
      payment: normalizedPayment,
      order,
      message: "Payment does not belong to this order."
    };
  }
  const gatewayResult = options.gatewayResult && typeof options.gatewayResult === "object" ? options.gatewayResult : null;
  applyGatewayMetadata(normalizedPayment, gatewayResult);

  const providerFailure = gatewayResult && gatewayResult.failure && typeof gatewayResult.failure === "object"
    ? {
      code: String(gatewayResult.failure.code || "").trim() || "gateway_failure",
      message: String(gatewayResult.failure.message || "").trim() || "Payment failed at the gateway."
    }
    : null;
  const currentOrderStatus = String(order && order.status ? order.status : "").trim().toLowerCase();
  const gatewayStatus = gatewayResult && gatewayResult.status ? normalizePaymentStatus(gatewayResult.status, normalizedPayment.method) : "";
  const gatewayDeclined = gatewayStatus === "failed" || gatewayStatus === "cancelled";
  const failure = providerFailure
    || (gatewayDeclined ? {
      code: String(gatewayResult.failureCode || "gateway_payment_failed").trim() || "gateway_payment_failed",
      message: String(gatewayResult.failureMessage || (gatewayStatus === "cancelled" ? "Payment was cancelled at the gateway." : "Payment failed at the gateway.")).trim()
        || "Payment failed at the gateway."
    } : null)
    || getFailureFromDetails(normalizedPayment.method, options.details);
  const successStatus = gatewayStatus === "captured" ? "captured" : "";

  if (currentOrderStatus === "cancelled") {
    if (!FINAL_PAYMENT_STATUSES.has(normalizedPayment.status)) {
      normalizedPayment.status = "cancelled";
      appendPaymentEvent(normalizedPayment, "cancelled", "Payment attempt closed because the order was already cancelled.", at);
    }
    updateOrderPaymentState(order, order.paymentStatus || "cancelled", {
      at,
      paymentId: normalizedPayment.id
    });
    return {
      ok: false,
      status: 409,
      payment: normalizedPayment,
      order,
      message: "Cancelled orders cannot be confirmed for payment."
    };
  }

  if (normalizedPayment.status === "captured") {
    finalizeOrderPaymentSources(db, order.id, at);
    updateOrderPaymentState(order, "paid", {
      at,
      paymentId: normalizedPayment.id,
      clearFailure: true
    });
    return {
      ok: true,
      payment: normalizedPayment,
      order,
      alreadyProcessed: true
    };
  }

  if (normalizedPayment.status === "refunded" || normalizedPayment.status === "refund_pending") {
    return {
      ok: false,
      status: 409,
      payment: normalizedPayment,
      order,
      message: "Refunded payments cannot be confirmed again."
    };
  }

  if (normalizedPayment.status === "failed" || normalizedPayment.status === "cancelled") {
    return {
      ok: false,
      status: 409,
      payment: normalizedPayment,
      order,
      message: "This payment attempt is closed. Create a new payment intent to retry."
    };
  }

  const orderPaymentStatus = String(order.paymentStatus || "").trim().toLowerCase();
  if (orderPaymentStatus === "paid" || orderPaymentStatus === "captured" || orderPaymentStatus === "refunded" || orderPaymentStatus === "refund_pending") {
    return {
      ok: false,
      status: 409,
      payment: normalizedPayment,
      order,
      message: orderPaymentStatus === "paid" || orderPaymentStatus === "captured"
        ? "This order is already paid."
        : "Refunded orders cannot be confirmed for payment."
    };
  }

  if (gatewayStatus === "refunded" || gatewayStatus === "refund_pending") {
    return {
      ok: false,
      status: 409,
      payment: normalizedPayment,
      order,
      message: "Refunded payments cannot be confirmed again."
    };
  }

  if (failure) {
    normalizedPayment.status = "failed";
    normalizedPayment.failedAt = at;
    normalizedPayment.failureCode = failure.code;
    normalizedPayment.failureMessage = failure.message;
    appendPaymentEvent(normalizedPayment, "failed", failure.message, at, { code: failure.code });

    updateOrderPaymentState(order, "failed", {
      at,
      paymentId: normalizedPayment.id,
      failure: {
        ...failure,
        at,
        paymentId: normalizedPayment.id
      }
    });

    if (String(order.status || "").toLowerCase() !== "cancelled") {
      order.status = "cancelled";
      order.statusHistory = appendOrderStatusEvent(order, "cancelled", at, {
        label: "Payment failed - order closed"
      });
      releaseInventoryForOrder(db, order, {
        reason: "payment-failed",
        at
      });
    }
    releaseOrderPaymentSources(db, order.id, at);

    return {
      ok: false,
      status: 402,
      payment: normalizedPayment,
      order,
      retryable: true,
      message: `${failure.message} The order was cancelled and inventory was released.`
    };
  }

  // Phase 125: exact INR / paise / order-total reconciliation before capture.
  const expectedAmount = asMoney(normalizedPayment.amount);
  const paymentCurrency = String(normalizedPayment.currency || "INR").trim().toUpperCase() || "INR";
  const gatewayCurrency = gatewayResult && gatewayResult.currency !== undefined && gatewayResult.currency !== null && String(gatewayResult.currency).trim() !== ""
    ? String(gatewayResult.currency).trim().toUpperCase()
    : "INR";
  const rejectMismatch = (reason, code, message, statusPatch = {}) => {
    normalizedPayment.status = statusPatch.paymentStatus || "payment_mismatch";
    normalizedPayment.failureCode = code;
    normalizedPayment.failureMessage = message;
    if (statusPatch.amountCaptured !== undefined) {
      normalizedPayment.amountCaptured = statusPatch.amountCaptured;
    }
    appendPaymentEvent(normalizedPayment, normalizedPayment.status, message, at, { code });
    const orderFailure = {
      code: "payment_mismatch",
      message,
      at,
      paymentId: normalizedPayment.id
    };
    updateOrderPaymentState(order, statusPatch.orderPaymentStatus || "payment_mismatch", {
      at,
      paymentId: normalizedPayment.id,
      failure: orderFailure
    });
    return {
      ok: false,
      status: 409,
      code: "PAYMENT_MISMATCH",
      reason,
      message,
      payment: normalizedPayment,
      order
    };
  };

  if (paymentCurrency !== "INR" || gatewayCurrency !== "INR") {
    return rejectMismatch(
      "currency_mismatch",
      "currency_mismatch",
      `Payment currency ${paymentCurrency !== "INR" ? paymentCurrency : gatewayCurrency} is not supported. Only INR is accepted.`
    );
  }

  const hasPrepaidSplit = Boolean(
    order && order.paymentBreakdown
    && (asMoney(order.paymentBreakdown.giftCardAmount) > 0 || asMoney(order.paymentBreakdown.walletAmount) > 0)
  );
  const authoritativeOrderAmount = hasPrepaidSplit
    ? asMoney(order.paymentBreakdown.amountDue)
    : asMoney(order && order.total);
  if (authoritativeOrderAmount > 0 && Math.abs(expectedAmount - authoritativeOrderAmount) > 0.005) {
    return rejectMismatch(
      "order_total_mismatch",
      "order_total_mismatch",
      `Payment amount Rs ${expectedAmount.toFixed(2)} does not match the order total Rs ${authoritativeOrderAmount.toFixed(2)}.`
    );
  }

  const reportedCaptured = gatewayResult && gatewayResult.amountCaptured !== undefined
    ? asMoney(gatewayResult.amountCaptured)
    : expectedAmount;
  const effectiveReported = reportedCaptured > 0 ? reportedCaptured : expectedAmount;
  if (expectedAmount > 0 && effectiveReported + 0.005 < expectedAmount) {
    return rejectMismatch(
      "partial_payment",
      "payment_mismatch",
      `Only Rs ${effectiveReported.toFixed(2)} of Rs ${expectedAmount.toFixed(2)} was captured. The remaining balance is still due.`,
      {
        paymentStatus: "partial_paid",
        orderPaymentStatus: "partial_paid",
        amountCaptured: effectiveReported
      }
    );
  }
  const capturedAmount = expectedAmount > 0
    ? Math.min(effectiveReported, expectedAmount)
    : Math.max(0, effectiveReported);
  normalizedPayment.metadata = normalizedPayment.metadata && typeof normalizedPayment.metadata === "object"
    ? normalizedPayment.metadata
    : {};
  if (expectedAmount > 0 && reportedCaptured > expectedAmount + 0.005) {
    normalizedPayment.metadata.overpaymentDetected = {
      reportedCaptured,
      expectedAmount,
      capturedAmount,
      currency: paymentCurrency,
      detectedAt: at
    };
  }
  normalizedPayment.status = successStatus || "captured";
  normalizedPayment.capturedAt = at;
  normalizedPayment.amountCaptured = capturedAmount;
  normalizedPayment.amountAuthorized = Math.max(asMoney(normalizedPayment.amountAuthorized), capturedAmount);
  normalizedPayment.failureCode = "";
  normalizedPayment.failureMessage = "";
  appendPaymentEvent(normalizedPayment, "captured", "Payment captured successfully.", at);

  updateOrderPaymentState(order, "paid", {
    at,
    paymentId: normalizedPayment.id,
    clearFailure: true
  });
  finalizeOrderPaymentSources(db, order.id, at);

  return {
    ok: true,
    payment: normalizedPayment,
    order,
    alreadyProcessed: false
  };
}

function refundPayment(db, payment, order, options = {}) {
  ensurePaymentCollections(db);
  if (!payment || typeof payment !== "object" || !order || typeof order !== "object") {
    return {
      ok: false,
      status: 404,
      payment: payment || null,
      order: order || null,
      message: "Payment or order not found."
    };
  }
  const at = toIsoDate(options.at || new Date().toISOString());
  const normalizedPayment = Object.assign(payment, normalizePaymentRecord(payment));
  if (normalizedPayment.orderId && order.id && String(normalizedPayment.orderId) !== String(order.id)) {
    return {
      ok: false,
      status: 409,
      payment: normalizedPayment,
      order,
      message: "Payment does not belong to this order."
    };
  }
  const gatewayResult = options.gatewayResult && typeof options.gatewayResult === "object" ? options.gatewayResult : null;
  applyGatewayMetadata(normalizedPayment, gatewayResult);

  if (normalizedPayment.status === "refunded") {
    refundOrderPaymentSources(db, order.id, at);
    revokeGiftCardsForOrder(db, order.id, at);
    updateOrderPaymentState(order, "refunded", {
      at,
      paymentId: normalizedPayment.id,
      clearFailure: true
    });
    order.refundStatus = "refunded";
    return {
      ok: true,
      payment: normalizedPayment,
      order,
      alreadyProcessed: true,
      refunded: true,
      message: "Payment is already refunded."
    };
  }

  const refundStatus = gatewayResult && gatewayResult.status
    ? String(gatewayResult.status).trim().toLowerCase()
    : "refunded";
  if (refundStatus === "failed" || refundStatus === "cancelled" || refundStatus === "rejected") {
    return {
      ok: false,
      status: 409,
      payment: normalizedPayment,
      order,
      message: "Refund could not be completed by the payment gateway."
    };
  }
  const pendingRefund = refundStatus === "refund_pending" || refundStatus === "pending" || refundStatus === "created" || refundStatus === "processed_pending";

  if (normalizedPayment.status === "refund_pending" && (pendingRefund || !gatewayResult)) {
    updateOrderPaymentState(order, "refund_pending", {
      at,
      paymentId: normalizedPayment.id,
      clearFailure: true
    });
    order.refundStatus = "refund_pending";
    return {
      ok: true,
      payment: normalizedPayment,
      order,
      alreadyProcessed: true,
      refunded: false,
      message: "Refund is already in progress."
    };
  }

  if (!REFUNDABLE_PAYMENT_STATUSES.has(normalizedPayment.status) && normalizedPayment.status !== "refund_pending") {
    return {
      ok: false,
      status: 409,
      payment: normalizedPayment,
      order,
      message: "Only captured payments can be refunded."
    };
  }

  const capturedAmount = asMoney(normalizedPayment.amountCaptured || normalizedPayment.amount);
  if (!(capturedAmount > 0)) {
    return {
      ok: false,
      status: 409,
      payment: normalizedPayment,
      order,
      message: "Captured refundable amount is missing for this payment."
    };
  }

  const refunds = Array.isArray(normalizedPayment.refunds)
    ? normalizedPayment.refunds.map((entry) => ({ ...entry }))
    : [];
  const completedRefundTotal = asMoney(
    refunds
      .filter((entry) => entry && ["processed", "refunded", "completed"].includes(String(entry.status || "").toLowerCase()))
      .reduce((sum, entry) => sum + asMoney(entry.amount), 0)
  );
  const accumulatedRefunded = Math.max(asMoney(normalizedPayment.amountRefunded), completedRefundTotal);
  const rawRequested = gatewayResult && gatewayResult.amountRefunded !== undefined && gatewayResult.amountRefunded !== null
    ? asMoney(gatewayResult.amountRefunded)
    : (options.amount !== undefined && options.amount !== null ? asMoney(options.amount) : 0);
  const remainingRefundable = Math.max(0, asMoney(capturedAmount - accumulatedRefunded));
  const gatewayRefundId = String(
    (gatewayResult && gatewayResult.gatewayRefundId)
    || (normalizedPayment.metadata && normalizedPayment.metadata.gatewayRefundId)
    || ""
  ).trim();
  const requestedRefund = rawRequested > 0 ? rawRequested : remainingRefundable;
  const refundAmount = Math.min(Math.max(requestedRefund, 0), remainingRefundable);

  if (gatewayRefundId) {
    const existingRefund = refunds.find((entry) => entry && String(entry.refundId || "") === gatewayRefundId);
    if (existingRefund && ["processed", "refunded", "completed"].includes(String(existingRefund.status || "").toLowerCase())) {
      return {
        ok: true,
        payment: normalizedPayment,
        order,
        alreadyProcessed: true,
        refunded: normalizedPayment.status === "refunded",
        message: normalizedPayment.status === "refunded" ? "Payment is already refunded." : "Refund is already processed."
      };
    }
  }

  if (pendingRefund) {
    const pendingEntry = {
      refundId: gatewayRefundId,
      amount: refundAmount > 0 ? refundAmount : requestedRefund,
      status: "pending",
      createdAt: at,
      updatedAt: at
    };
    const existingIndex = gatewayRefundId
      ? refunds.findIndex((entry) => entry && String(entry.refundId || "") === gatewayRefundId)
      : -1;
    if (existingIndex >= 0) {
      refunds[existingIndex] = { ...refunds[existingIndex], ...pendingEntry };
    } else {
      refunds.push(pendingEntry);
    }
    normalizedPayment.refunds = refunds;
    normalizedPayment.status = "refund_pending";
    normalizedPayment.amountRefunded = accumulatedRefunded;
    appendPaymentEvent(
      normalizedPayment,
      "refund_pending",
      "Refund initiated with the payment gateway.",
      at
    );
    updateOrderPaymentState(order, "refund_pending", {
      at,
      paymentId: normalizedPayment.id,
      clearFailure: true
    });
    order.refundStatus = "refund_pending";
    return {
      ok: true,
      payment: normalizedPayment,
      order,
      refunded: false,
      alreadyProcessed: false,
      message: "Refund initiated successfully."
    };
  }

  if (refundAmount <= 0) {
    return {
      ok: true,
      payment: normalizedPayment,
      order,
      alreadyProcessed: true,
      refunded: normalizedPayment.status === "refunded",
      message: normalizedPayment.status === "refunded" ? "Payment is already refunded." : "No refundable amount remains."
    };
  }

  const totalRefunded = asMoney(Math.min(capturedAmount, accumulatedRefunded + refundAmount));
  const fullyRefunded = totalRefunded >= capturedAmount - 0.005;
  const nextStatus = fullyRefunded ? "refunded" : "partially_refunded";
  const refundEntry = {
    refundId: gatewayRefundId,
    amount: refundAmount,
    status: "processed",
    createdAt: at,
    updatedAt: at,
    processedAt: at
  };
  const existingIndex = gatewayRefundId
    ? refunds.findIndex((entry) => entry && String(entry.refundId || "") === gatewayRefundId)
    : -1;
  if (existingIndex >= 0) {
    refunds[existingIndex] = { ...refunds[existingIndex], ...refundEntry };
  } else {
    refunds.push(refundEntry);
  }
  normalizedPayment.refunds = refunds;
  normalizedPayment.status = nextStatus;
  normalizedPayment.refundedAt = at;
  normalizedPayment.amountRefunded = totalRefunded;
  if (fullyRefunded) {
    normalizedPayment.metadata = normalizedPayment.metadata && typeof normalizedPayment.metadata === "object"
      ? normalizedPayment.metadata
      : {};
    if (gatewayRefundId) {
      normalizedPayment.metadata.gatewayRefundId = gatewayRefundId;
    }
  }
  appendPaymentEvent(
    normalizedPayment,
    nextStatus,
    fullyRefunded ? "Refund completed to the original payment method." : "Partial refund completed to the original payment method.",
    at
  );

  updateOrderPaymentState(order, nextStatus, {
    at,
    paymentId: normalizedPayment.id,
    clearFailure: true
  });
  order.refundStatus = fullyRefunded ? "refunded" : "partial_refund";
  if (fullyRefunded) {
    refundOrderPaymentSources(db, order.id, at);
    revokeGiftCardsForOrder(db, order.id, at);
  }

  return {
    ok: true,
    payment: normalizedPayment,
    order,
    refunded: fullyRefunded,
    partiallyRefunded: !fullyRefunded,
    alreadyProcessed: false,
    message: fullyRefunded ? "Refund processed successfully." : "Partial refund processed successfully."
  };
}

function cancelOrderPayments(db, order, options = {}) {
  ensurePaymentCollections(db);
  const at = toIsoDate(options.at || new Date().toISOString());
  const refundablePayment = getLatestPaymentForOrder(db, order.id, (payment) => REFUNDABLE_PAYMENT_STATUSES.has(payment.status));

  if (refundablePayment) {
    return refundPayment(db, refundablePayment, order, {
      at,
      gatewayResult: options.refundGatewayResult
    });
  }

  const latestPayment = getLatestPaymentForOrder(db, order.id);
  if (!latestPayment) {
    updateOrderPaymentState(order, order.paymentMethod === "cod" ? "cancelled" : String(order.paymentStatus || "cancelled").toLowerCase() === "failed" ? "failed" : "cancelled", {
      at
    });
    const sourceReservation = (Array.isArray(db.paymentSourceReservations) ? db.paymentSourceReservations : [])
      .find((entry) => entry.orderId === String(order.id || ""));
    if (sourceReservation && sourceReservation.status === "captured") {
      refundOrderPaymentSources(db, order.id, at);
    } else {
      releaseOrderPaymentSources(db, order.id, at);
    }
    return {
      ok: true,
      payment: null,
      order,
      refunded: false,
      cancelled: true,
      message: "Order payment state closed without an active payment record."
    };
  }

  if (latestPayment.status === "refunded" || latestPayment.status === "refund_pending") {
    updateOrderPaymentState(order, mapPaymentStatusToOrderStatus(latestPayment.status), {
      at,
      paymentId: latestPayment.id,
      clearFailure: true
    });
    return {
      ok: true,
      payment: latestPayment,
      order,
      refunded: latestPayment.status === "refunded",
      cancelled: false,
      message: latestPayment.status === "refunded" ? "Payment is already refunded." : "Refund is already in progress."
    };
  }

  if (latestPayment.status === "failed") {
    updateOrderPaymentState(order, "failed", {
      at,
      paymentId: latestPayment.id,
      failure: {
        code: latestPayment.failureCode,
        message: latestPayment.failureMessage || latestPayment.lastMessage || "Payment failed.",
        at: latestPayment.failedAt || at,
        paymentId: latestPayment.id
      }
    });
    releaseOrderPaymentSources(db, order.id, at);
    return {
      ok: true,
      payment: latestPayment,
      order,
      refunded: false,
      cancelled: false,
      message: "Payment already failed before cancellation."
    };
  }

  if (latestPayment.status !== "cancelled") {
    latestPayment.status = "cancelled";
    appendPaymentEvent(
      latestPayment,
      "cancelled",
      latestPayment.method === "cod"
        ? "Cash on delivery collection closed because the order was cancelled."
        : "Payment attempt closed because the order was cancelled.",
      at
    );
  }

  updateOrderPaymentState(order, "cancelled", {
    at,
    paymentId: latestPayment.id,
    clearFailure: latestPayment.status !== "failed"
  });
  const sourceReservation = (Array.isArray(db.paymentSourceReservations) ? db.paymentSourceReservations : [])
    .find((entry) => entry.orderId === String(order.id || ""));
  if (sourceReservation && sourceReservation.status === "captured") {
    refundOrderPaymentSources(db, order.id, at);
  } else {
    releaseOrderPaymentSources(db, order.id, at);
  }

  return {
    ok: true,
    payment: latestPayment,
    order,
    refunded: false,
    cancelled: true,
    message: "Payment attempt closed."
  };
}

function isOrderPaymentCleared(order) {
  const status = String(order && order.paymentStatus ? order.paymentStatus : "").trim().toLowerCase();
  if (status === "paid") {
    return true;
  }
  return normalizePaymentMethod(order && order.paymentMethod) === "cod" && status === "authorized";
}

module.exports = {
  ACTIVE_PAYMENT_STATUSES,
  FINAL_PAYMENT_STATUSES,
  appendPaymentEvent,
  cancelOrderPayments,
  confirmPayment,
  createPaymentIntent,
  ensurePaymentCollections,
  getLatestPaymentForOrder,
  isOnlinePaymentMethod,
  isOrderPaymentCleared,
  normalizePaymentMethod,
  normalizePaymentRecord,
  refundPayment,
  updateOrderPaymentState
};
