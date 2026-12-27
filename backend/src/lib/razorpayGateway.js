const crypto = require("crypto");

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

function resolveStoreBrandName() {
  return String(process.env.STORE_BRAND_NAME || "ElectroMart").trim() || "ElectroMart";
}

function resolveStorePrimaryColor() {
  return String(process.env.STORE_PRIMARY_COLOR || "#0f766e").trim() || "#0f766e";
}

function resolvePublicStoreBaseUrl() {
  return String(process.env.PUBLIC_STORE_BASE_URL || "http://localhost:5500").trim().replace(/\/+$/, "");
}

function resolveRazorpayConfig() {
  return {
    provider: String(process.env.PAYMENT_PROVIDER || "simulated").trim().toLowerCase(),
    keyId: String(process.env.RAZORPAY_KEY_ID || "").trim(),
    keySecret: String(process.env.RAZORPAY_KEY_SECRET || "").trim(),
    webhookSecret: String(process.env.RAZORPAY_WEBHOOK_SECRET || "").trim()
  };
}

function maskKey(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.length <= 8) {
    return `${raw.slice(0, 2)}***${raw.slice(-2)}`;
  }
  return `${raw.slice(0, 8)}...${raw.slice(-4)}`;
}

function validateRazorpayConfig(config = resolveRazorpayConfig()) {
  const provider = String(config.provider || "simulated").trim().toLowerCase();
  const issues = [];

  if (provider !== "razorpay") {
    return {
      valid: true,
      provider: "simulated",
      mode: "simulated",
      keyIdMasked: "",
      hasKeySecret: Boolean(config.keySecret),
      hasWebhookSecret: Boolean(config.webhookSecret),
      issues: []
    };
  }

  const keyId = String(config.keyId || "").trim();
  const keySecret = String(config.keySecret || "").trim();
  const webhookSecret = String(config.webhookSecret || "").trim();

  let mode = "unknown";
  if (keyId.startsWith("rzp_live_")) {
    mode = "live";
  } else if (keyId.startsWith("rzp_test_")) {
    mode = "test";
  }

  if (!keyId) {
    issues.push("RAZORPAY_KEY_ID is missing.");
  } else if (mode === "unknown") {
    issues.push("RAZORPAY_KEY_ID should start with 'rzp_live_' or 'rzp_test_'.");
  }

  if (!keySecret) {
    issues.push("RAZORPAY_KEY_SECRET is missing.");
  } else if (keySecret.length < 8) {
    issues.push("RAZORPAY_KEY_SECRET appears too short.");
  }

  if (!webhookSecret) {
    issues.push("RAZORPAY_WEBHOOK_SECRET is unconfigured (webhook verification will be disabled).");
  }

  const valid = Boolean(keyId && keySecret && mode !== "unknown");

  return {
    valid,
    provider: "razorpay",
    mode,
    keyIdMasked: maskKey(keyId),
    hasKeySecret: Boolean(keySecret),
    hasWebhookSecret: Boolean(webhookSecret),
    issues
  };
}

function getValidatedRazorpayConfig(overrides = {}) {
  const base = resolveRazorpayConfig();
  const merged = { ...base, ...overrides };
  const validation = validateRazorpayConfig(merged);
  return {
    config: merged,
    validation
  };
}

function getPaymentGatewayConfig() {
  const config = resolveRazorpayConfig();
  const validation = validateRazorpayConfig(config);
  const enabled = isRazorpayEnabled() && validation.valid;
  return {
    provider: enabled ? "razorpay" : "simulated",
    keyId: enabled ? config.keyId : "",
    razorpayEnabled: enabled,
    mode: enabled ? validation.mode : "simulated",
    onlineCheckoutLabel: enabled ? "Razorpay Secure Checkout" : "Built-in payment flow"
  };
}

function isRazorpayEnabled() {
  const config = resolveRazorpayConfig();
  return config.provider === "razorpay" && Boolean(config.keyId && config.keySecret);
}

function assertRazorpayEnabled() {
  if (!isRazorpayEnabled()) {
    const error = new Error("Razorpay is not configured on this backend.");
    error.status = 503;
    throw error;
  }
}

function safeMoneyNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function toSubunits(amount) {
  return Math.max(0, Math.round(safeMoneyNumber(amount) * 100));
}

function fromSubunits(amount) {
  return Number((safeMoneyNumber(amount) / 100).toFixed(2));
}

function delayMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function readPositiveIntEnv(name, fallback, allowZero = false) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0 || (!allowZero && parsed === 0)) {
    return fallback;
  }
  return Math.floor(parsed);
}

async function callRazorpayApi(path, options = {}) {
  assertRazorpayEnabled();
  const config = resolveRazorpayConfig();
  const method = String(options.method || "GET").trim().toUpperCase();
  const headers = {
    Authorization: `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString("base64")}`
  };
  let body;

  if (options.body && method !== "GET") {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.body);
  }
  const idempotencyKey = String(options.idempotencyKey || "").trim();
  if (idempotencyKey) {
    headers["X-Razorpay-Idempotency-Key"] = idempotencyKey.slice(0, 120);
  }

  const timeoutMs = readPositiveIntEnv("RAZORPAY_TIMEOUT_MS", 10000);
  const maxRetries = readPositiveIntEnv("RAZORPAY_MAX_RETRIES", 2, true);
  const retryBaseMs = readPositiveIntEnv("RAZORPAY_RETRY_BASE_MS", 150, true);
  const url = `${RAZORPAY_API_BASE}${path}`;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        controller.abort();
      } catch (error) {
        // ignore abort errors
      }
    }, timeoutMs);
    if (typeof timer.unref === "function") {
      timer.unref();
    }

    let response;
    let text;
    try {
      response = await fetch(url, {
        method,
        headers,
        body,
        signal: controller.signal
      });
      text = await response.text();
    } catch (error) {
      clearTimeout(timer);
      const aborted = timedOut || (error && (error.name === "AbortError" || error.code === "ABORT_ERR"));
      const retryable = aborted || !error || !error.status || error.status >= 500 || error.status === 429 || error.status === 408;
      const normalized = aborted
        ? Object.assign(new Error("Razorpay request timed out."), {
          code: "RAZORPAY_TIMEOUT",
          status: 504,
          retryable: true
        })
        : Object.assign(new Error(error && error.message ? error.message : "Razorpay network request failed."), {
          code: error && error.code ? error.code : "RAZORPAY_NETWORK_ERROR",
          status: error && error.status ? error.status : 502,
          retryable
        });
      if (normalized.retryable && attempt < maxRetries) {
        await delayMs(retryBaseMs * (2 ** attempt));
        continue;
      }
      throw normalized;
    }
    clearTimeout(timer);

    let payload = {};
    try {
      payload = text ? JSON.parse(text) : {};
    } catch (error) {
      payload = { raw: text };
    }

    if (!response.ok) {
      const errorMessage = payload && payload.error && payload.error.description
        ? payload.error.description
        : (payload && payload.message ? payload.message : `Razorpay request failed with status ${response.status}.`);
      const error = new Error(errorMessage);
      error.status = response.status;
      error.payload = payload;
      error.retryable = response.status === 408 || response.status === 429 || response.status >= 500;
      if (error.retryable && attempt < maxRetries) {
        await delayMs(retryBaseMs * (2 ** attempt));
        continue;
      }
      throw error;
    }

    return payload;
  }

  const fallbackError = new Error("Razorpay request failed after retries.");
  fallbackError.status = 502;
  fallbackError.retryable = true;
  throw fallbackError;
}

async function createRazorpayOrder(payment, order, user) {
  const receipt = payment.receiptId || `PAY-${String(payment.id || "").slice(0, 8).toUpperCase()}`;
  const payload = await callRazorpayApi("/orders", {
    method: "POST",
    idempotencyKey: `order:${String(payment && payment.id ? payment.id : receipt)}`,
    body: {
      amount: toSubunits(payment.amount || order.total),
      currency: String(payment.currency || "INR").trim().toUpperCase() || "INR",
      receipt: receipt.slice(0, 40),
      notes: {
        internalOrderId: String(order && order.id ? order.id : "").slice(0, 40),
        internalPaymentId: String(payment && payment.id ? payment.id : "").slice(0, 40),
        internalUserId: String(user && user.id ? user.id : order && order.userId ? order.userId : "").slice(0, 40),
        preferredMethod: String(payment && payment.method ? payment.method : order && order.paymentMethod ? order.paymentMethod : "").slice(0, 40)
      }
    }
  });

  return payload;
}

async function createPaymentGatewayOrder(payment, order, user) {
  if (isRazorpayEnabled()) {
    return createRazorpayOrder(payment, order, user);
  }
  const receipt = (payment && payment.receiptId) || `PAY-${String(payment && payment.id ? payment.id : "").slice(0, 8).toUpperCase()}`;
  const amountSubunits = toSubunits((payment && payment.amount) || (order && order.total) || 0);
  return {
    id: `order_sim_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    entity: "order",
    amount: amountSubunits,
    amount_paid: 0,
    amount_due: amountSubunits,
    currency: String((payment && payment.currency) || "INR").trim().toUpperCase() || "INR",
    receipt: receipt.slice(0, 40),
    status: "created",
    attempts: 0,
    notes: {
      simulated: "true",
      internalOrderId: String(order && order.id ? order.id : "").slice(0, 40),
      internalPaymentId: String(payment && payment.id ? payment.id : "").slice(0, 40)
    },
    created_at: Math.floor(Date.now() / 1000)
  };
}

async function fetchRazorpayPayment(paymentId) {
  return callRazorpayApi(`/payments/${encodeURIComponent(String(paymentId || "").trim())}`);
}

async function captureRazorpayPayment(paymentId, amount, currency = "INR") {
  const normalizedPaymentId = String(paymentId || "").trim();
  const amountSubunits = toSubunits(amount);
  return callRazorpayApi(`/payments/${encodeURIComponent(normalizedPaymentId)}/capture`, {
    method: "POST",
    idempotencyKey: `capture:${normalizedPaymentId}:${amountSubunits}`,
    body: {
      amount: amountSubunits,
      currency: String(currency || "INR").trim().toUpperCase() || "INR"
    }
  });
}

async function createRazorpayRefund(paymentId, options = {}) {
  const normalizedPaymentId = String(paymentId || "").trim();
  const body = {};
  if (options.amount !== undefined && options.amount !== null) {
    body.amount = toSubunits(options.amount);
  }
  if (options.notes && typeof options.notes === "object") {
    body.notes = options.notes;
  }
  const idempotencyKey = String(options.idempotencyKey || "").trim()
    || `refund:${normalizedPaymentId}:${body.amount || 0}`;

  return callRazorpayApi(`/payments/${encodeURIComponent(normalizedPaymentId)}/refund`, {
    method: "POST",
    idempotencyKey,
    body
  });
}

function buildSignature(value, secret) {
  return crypto
    .createHmac("sha256", secret)
    .update(value)
    .digest("hex");
}

function safeCompare(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function verifyRazorpayCheckoutSignature(details = {}) {
  const config = resolveRazorpayConfig();
  if (!config.keySecret) {
    return false;
  }
  const source = details && typeof details === "object" ? details : {};
  const orderId = String(source.razorpay_order_id || source.orderId || "").trim();
  const paymentId = String(source.razorpay_payment_id || source.paymentId || "").trim();
  const signature = String(source.razorpay_signature || source.signature || "").trim();
  if (!orderId || !paymentId || !signature) {
    return false;
  }
  return safeCompare(buildSignature(`${orderId}|${paymentId}`, config.keySecret), signature);
}

function verifyRazorpayWebhookSignature(rawBody, signature) {
  const config = resolveRazorpayConfig();
  if (!config.webhookSecret) {
    return false;
  }
  const payload = typeof rawBody === "string" ? rawBody : "";
  if (!payload || !signature) {
    return false;
  }
  return safeCompare(buildSignature(payload, config.webhookSecret), String(signature).trim());
}

function buildRazorpayCheckoutPayload(payment, order, user) {
  const config = resolveRazorpayConfig();
  const gatewayOrderId = String(payment && payment.gatewayReference ? payment.gatewayReference : payment && payment.metadata ? payment.metadata.gatewayOrderId || "" : "").trim();
  return {
    provider: "razorpay",
    key: config.keyId,
    orderId: gatewayOrderId,
    amount: toSubunits(payment && payment.amount ? payment.amount : order && order.total ? order.total : 0),
    currency: String(payment && payment.currency ? payment.currency : "INR").trim().toUpperCase() || "INR",
    name: resolveStoreBrandName(),
    description: `Order EM-${String(order && order.id ? order.id : "").slice(0, 8).toUpperCase()}`,
    prefill: {
      name: String(user && user.name ? user.name : "").trim(),
      email: String(user && user.email ? user.email : "").trim(),
      contact: String(user && user.mobile ? user.mobile : "").trim()
    },
    notes: {
      internalOrderId: String(order && order.id ? order.id : ""),
      internalPaymentId: String(payment && payment.id ? payment.id : ""),
      preferredMethod: String(payment && payment.method ? payment.method : "")
    },
    theme: {
      color: resolveStorePrimaryColor()
    },
    callbackUrl: `${resolvePublicStoreBaseUrl()}/thank-you.html?orderId=${encodeURIComponent(String(order && order.id ? order.id : ""))}`
  };
}

function buildGatewayFailure(entity = {}) {
  const source = entity && typeof entity === "object" ? entity : {};
  return {
    code: String(source.error_code || source.code || "").trim() || "gateway_failure",
    message: String(source.error_description || source.description || source.error_reason || source.reason || "Payment failed at Razorpay.").trim()
  };
}

function summarizeGatewayEntity(entity = {}) {
  const source = entity && typeof entity === "object" ? entity : {};
  const summary = {
    id: source.id,
    entity: source.entity,
    status: source.status,
    order_id: source.order_id,
    amount: source.amount,
    method: source.method,
    fee: source.fee,
    tax: source.tax
  };
  if (source.error_code || source.error_description || source.error_reason) {
    summary.error = {
      code: source.error_code || "",
      description: source.error_description || "",
      reason: source.error_reason || ""
    };
  }
  return summary;
}

function mapRazorpayPaymentEntity(entity = {}) {
  const source = entity && typeof entity === "object" ? entity : {};
  const gatewayStatus = String(source.status || "").trim().toLowerCase();
  let status = "requires_confirmation";
  if (String(source.refund_status || "").trim().toLowerCase() === "full") {
    status = "refunded";
  } else if (gatewayStatus === "captured") {
    status = "captured";
  } else if (gatewayStatus === "authorized") {
    status = "authorized";
  } else if (gatewayStatus === "failed" || gatewayStatus === "cancelled" || gatewayStatus === "canceled") {
    status = "failed";
  }

  const amount = fromSubunits(source.amount !== undefined ? source.amount : 0);
  const capturedSubunits = source.amount_captured !== undefined
    ? source.amount_captured
    : (source.amount_paid !== undefined ? source.amount_paid : source.amount);
  const amountCaptured = status === "captured" ? fromSubunits(capturedSubunits || 0) : 0;

  return {
    provider: "razorpay",
    status,
    gatewayStatus,
    amount,
    amountCaptured,
    currency: String(source.currency || "INR").trim().toUpperCase() || "INR",
    gatewayOrderId: String(source.order_id || "").trim(),
    gatewayPaymentId: String(source.id || "").trim(),
    gatewayMethod: String(source.method || "").trim().toLowerCase(),
    gatewayFee: safeMoneyNumber(source.fee),
    gatewayTax: safeMoneyNumber(source.tax),
    email: String(source.email || "").trim(),
    contact: String(source.contact || "").trim(),
    failure: status === "failed" ? buildGatewayFailure(source) : null,
    gatewayPayload: summarizeGatewayEntity(source)
  };
}

function mapRazorpayRefundEntity(entity = {}) {
  const source = entity && typeof entity === "object" ? entity : {};
  const gatewayStatus = String(source.status || "").trim().toLowerCase();
  const refunded = gatewayStatus === "processed";
  const failed = gatewayStatus === "failed" || gatewayStatus === "cancelled" || gatewayStatus === "canceled" || gatewayStatus === "rejected";
  return {
    provider: "razorpay",
    status: failed ? "failed" : (refunded ? "refunded" : "refund_pending"),
    gatewayStatus,
    gatewayRefundId: String(source.id || "").trim(),
    amountRefunded: failed ? 0 : fromSubunits(source.amount || 0),
    gatewayPayload: {
      id: source.id,
      entity: source.entity,
      payment_id: source.payment_id,
      amount: source.amount,
      status: source.status
    }
  };
}

module.exports = {
  buildRazorpayCheckoutPayload,
  callRazorpayApi,
  captureRazorpayPayment,
  createPaymentGatewayOrder,
  createRazorpayOrder,
  createRazorpayRefund,
  fetchRazorpayPayment,
  fromSubunits,
  getPaymentGatewayConfig,
  getValidatedRazorpayConfig,
  isRazorpayEnabled,
  mapRazorpayPaymentEntity,
  mapRazorpayRefundEntity,
  resolveRazorpayConfig,
  toSubunits,
  validateRazorpayConfig,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature
};
