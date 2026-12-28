require("dotenv").config();

const crypto = require("crypto");
const { randomUUID } = require("crypto");
const {
  createRazorpayOrder,
  fetchRazorpayPayment,
  resolveRazorpayConfig,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature
} = require("../lib/razorpayGateway");

function parseArgs(argv = []) {
  const options = {
    amount: 1,
    method: "upi"
  };

  argv.forEach((arg) => {
    const value = String(arg || "").trim();
    if (!value) {
      return;
    }
    if (value.startsWith("--amount=")) {
      const parsed = Number(value.split("=").slice(1).join("="));
      if (Number.isFinite(parsed) && parsed > 0) {
        options.amount = Number(parsed.toFixed(2));
      }
      return;
    }
    if (value.startsWith("--method=")) {
      const method = String(value.split("=").slice(1).join("=")).trim().toLowerCase();
      if (method) {
        options.method = method;
      }
    }
  });

  return options;
}

function maskKey(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }
  if (raw.length <= 8) {
    return `${raw.slice(0, 2)}***${raw.slice(-2)}`;
  }
  return `${raw.slice(0, 8)}...${raw.slice(-4)}`;
}

function buildHmacHex(secret, payload) {
  return crypto.createHmac("sha256", String(secret || "")).update(String(payload || "")).digest("hex");
}

async function runRazorpaySandboxE2E(options = {}) {
  const config = resolveRazorpayConfig();
  if (!String(config.keyId || "").startsWith("rzp_test_")) {
    const error = new Error("Razorpay sandbox E2E requires a staging rzp_test_ key ID. Live keys are refused.");
    error.code = "SANDBOX_KEY_REQUIRED";
    throw error;
  }
  if (!config.keySecret) {
    const error = new Error("Razorpay sandbox E2E requires RAZORPAY_KEY_SECRET.");
    error.code = "SANDBOX_SECRET_REQUIRED";
    throw error;
  }

  const amount = Number.isFinite(Number(options.amount)) && Number(options.amount) > 0
    ? Number(Number(options.amount).toFixed(2))
    : 1;
  const method = String(options.method || "upi").trim().toLowerCase() || "upi";
  const now = Date.now();
  const payment = {
    id: randomUUID(),
    receiptId: `SMOKE-${now}`,
    amount,
    currency: "INR",
    method
  };
  const order = {
    id: `smoke-order-${now}`,
    total: amount,
    paymentMethod: method,
    userId: `smoke-user-${now}`
  };
  const user = {
    id: order.userId,
    name: "ElectroMart Smoke Test",
    email: process.env.SMOKE_TEST_EMAIL || "smoke-test@electromart.local",
    mobile: process.env.SMOKE_TEST_MOBILE || ""
  };

  const gatewayOrder = await createRazorpayOrder(payment, order, user);
  const gatewayOrderId = String(gatewayOrder && gatewayOrder.id ? gatewayOrder.id : "").trim();
  if (!gatewayOrderId) {
    const error = new Error("Razorpay sandbox order creation did not return an order id.");
    error.code = "SANDBOX_ORDER_FAILED";
    throw error;
  }

  const gatewayPaymentId = String(options.gatewayPaymentId || "").trim();
  let gatewayPayment = null;
  let signatureVerified = false;
  let webhookSignatureVerified = false;
  let webhookEventId = `evt_smoke_${now}`;
  if (gatewayPaymentId) {
    gatewayPayment = await fetchRazorpayPayment(gatewayPaymentId);
    const checkoutSignature = buildHmacHex(config.keySecret, `${gatewayOrderId}|${gatewayPaymentId}`);
    signatureVerified = verifyRazorpayCheckoutSignature({
      razorpay_order_id: gatewayOrderId,
      razorpay_payment_id: gatewayPaymentId,
      razorpay_signature: checkoutSignature
    });
    const webhookBody = JSON.stringify({
      event: "payment.captured",
      id: webhookEventId,
      payload: {
        payment: {
          entity: {
            id: gatewayPaymentId,
            order_id: gatewayOrderId,
            amount: Math.round(amount * 100),
            currency: "INR",
            status: String(gatewayPayment && gatewayPayment.status ? gatewayPayment.status : "captured"),
            method
          }
        }
      }
    });
    if (config.webhookSecret) {
      const webhookSignature = buildHmacHex(config.webhookSecret, webhookBody);
      webhookSignatureVerified = verifyRazorpayWebhookSignature(webhookBody, webhookSignature);
    }
  }

  return {
    ok: true,
    mode: "sandbox",
    provider: "razorpay",
    providerMode: config.provider === "razorpay" ? "configured" : "forced-for-smoke-test",
    keyIdPreview: maskKey(config.keyId),
    amount,
    currency: payment.currency,
    method: payment.method,
    gatewayOrderId,
    gatewayOrderStatus: gatewayOrder.status || "created",
    receipt: gatewayOrder.receipt || payment.receiptId,
    gatewayPaymentId: gatewayPayment ? gatewayPaymentId : "",
    gatewayPaymentStatus: gatewayPayment && gatewayPayment.status ? gatewayPayment.status : "",
    signatureVerified,
    webhookSignatureVerified,
    webhookEventId: gatewayPaymentId ? webhookEventId : ""
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const summary = await runRazorpaySandboxE2E(options);
  // eslint-disable-next-line no-console
  console.log("Razorpay sandbox credential smoke test passed.");
  // eslint-disable-next-line no-console
  console.log(JSON.stringify(summary, null, 2));
}

if (require.main === module) {
  main().catch((error) => {
    // eslint-disable-next-line no-console
    console.error(error && error.stack ? error.stack : error);
    process.exitCode = 1;
  });
}

module.exports = {
  maskKey,
  parseArgs,
  runRazorpaySandboxE2E
};
