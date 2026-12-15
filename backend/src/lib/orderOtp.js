/* ==========================================================================
   ElectroMart — Phase 71 transaction OTP gates
   --------------------------------------------------------------------------
   Thin, purpose-aware wrapper around the secure OTP engine for the three
   money-moving customer actions:

     • ORDER  → order confirmation before COD / high-value / low-trust orders
     • CANCEL → cancellation OTP for post-dispatch or flagged accounts
     • RETURN → return / replacement verification before a case is opened

   All challenges live in `db.orderOtpChallenges`, are single-use, and carry
   the order id so a code minted for one order can never authorise another.
   ========================================================================== */
const { randomUUID } = require("crypto");
const {
  createSecureOtpChallenge,
  ensureOtpCollection,
  normalizeOtpChannel,
  verifySecureOtpChallenge
} = require("./otpSecurity");

const ORDER_OTP_COLLECTION = "orderOtpChallenges";
const TRANSACTION_OTP_PURPOSES = ["order", "cancel", "return", "pickup"];

const TRANSACTION_LABELS = {
  order: {
    purposeLabel: "confirm your order",
    eventLabel: "Order confirmation OTP",
    requestMessage: "Order confirmation OTP sent."
  },
  cancel: {
    purposeLabel: "cancel your order",
    eventLabel: "Cancellation OTP",
    requestMessage: "Cancellation OTP sent."
  },
  return: {
    purposeLabel: "verify your return or replacement",
    eventLabel: "Return verification OTP",
    requestMessage: "Return verification OTP sent."
  },
  pickup: {
    purposeLabel: "release your showroom pickup",
    eventLabel: "Store pickup OTP",
    requestMessage: "Store pickup OTP sent."
  }
};

function normalizeTransactionPurpose(value) {
  const purpose = String(value || "order").trim().toLowerCase();
  return TRANSACTION_OTP_PURPOSES.includes(purpose) ? purpose : "order";
}

function ensureOrderOtpCollection(db) {
  return ensureOtpCollection(db, ORDER_OTP_COLLECTION);
}

function resolveOtpDestination(user, channel) {
  const normalizedChannel = normalizeOtpChannel(channel);
  if (normalizedChannel === "email") {
    return String(user && user.email ? user.email : "").trim().toLowerCase();
  }
  return String(user && (user.mobile || user.phone) ? (user.mobile || user.phone) : "").trim();
}

function buildOrderOtpContext(purpose, user, channel, order) {
  const labels = TRANSACTION_LABELS[purpose] || TRANSACTION_LABELS.order;
  const destination = resolveOtpDestination(user, channel);
  return {
    collection: ORDER_OTP_COLLECTION,
    purpose,
    channel: normalizeOtpChannel(channel),
    destination,
    userId: String(user && user.id ? user.id : ""),
    orderId: String(order && order.id ? order.id : ""),
    metadata: {
      orderTotal: Number(order && order.total ? order.total : 0),
      paymentMethod: String(order && order.paymentMethod ? order.paymentMethod : ""),
      ...labels
    },
    purposeLabel: labels.purposeLabel,
    eventLabel: labels.eventLabel
  };
}

async function requestTransactionOtp(db, params = {}) {
  const purpose = normalizeTransactionPurpose(params.purpose);
  const order = params.order || null;
  const user = params.user || null;

  if (!order || (!order.id && purpose !== "order")) {
    return { ok: false, status: 404, message: "Order not found." };
  }
  if (!user) {
    return { ok: false, status: 404, message: "Account not found for this order." };
  }

  const context = buildOrderOtpContext(purpose, user, params.channel, order);
  const result = await createSecureOtpChallenge(db, context);
  if (!result.ok) {
    return result;
  }

  return {
    ...result,
    purpose,
    orderId: order.id,
    challengeId: result.challenge && result.challenge.id ? result.challenge.id : "",
    message: (TRANSACTION_LABELS[purpose] || TRANSACTION_LABELS.order).requestMessage,
    holdUntil: order.pickupHoldUntil || null
  };
}

function verifyTransactionOtp(db, params = {}) {
  const purpose = normalizeTransactionPurpose(params.purpose);
  const result = verifySecureOtpChallenge(db, {
    collection: ORDER_OTP_COLLECTION,
    purpose,
    challengeId: params.challengeId,
    code: params.code,
    orderId: params.orderId
  });
  if (!result.ok) {
    return result;
  }
  return { ...result, purpose };
}

function recordTransactionOtpAttempt(db, params = {}) {
  ensureOrderOtpCollection(db);
  if (!Array.isArray(db.orderOtpAudit)) db.orderOtpAudit = [];
  db.orderOtpAudit.unshift({
    id: randomUUID(),
    purpose: normalizeTransactionPurpose(params.purpose),
    orderId: String(params.orderId || ""),
    userId: String(params.userId || ""),
    channel: normalizeOtpChannel(params.channel),
    outcome: String(params.outcome || "unknown"),
    message: String(params.message || ""),
    createdAt: new Date().toISOString()
  });
  db.orderOtpAudit = db.orderOtpAudit.slice(0, 500);
  return db.orderOtpAudit[0];
}

module.exports = {
  ORDER_OTP_COLLECTION,
  TRANSACTION_LABELS,
  TRANSACTION_OTP_PURPOSES,
  buildOrderOtpContext,
  ensureOrderOtpCollection,
  normalizeTransactionPurpose,
  recordTransactionOtpAttempt,
  requestTransactionOtp,
  resolveOtpDestination,
  verifyTransactionOtp
};
