/* ==========================================================================
   ElectroMart - Phase 133B checkout payment retry/resume state
   --------------------------------------------------------------------------
   Pure helpers that describe whether an online payment can be retried or
   resumed, the last gateway failure, and the COD/online + OTP delivery
   notices surfaced by the checkout UI. Read-only: never mutates orders or
   payments and never creates a new order.
   ========================================================================== */
"use strict";

const ONLINE_PAYMENT_METHODS = new Set(["upi", "card", "netbanking", "emi", "razorpay", "wallet"]);
const OTP_THRESHOLD_INR = 10000;

function normalizeMethod(value) {
  return String(value || "cod").trim().toLowerCase() || "cod";
}

function normalizePaymentStatus(value) {
  return String(value || "").trim().toLowerCase();
}

function paymentStatusOf(payment) {
  return normalizePaymentStatus(payment && (payment.status || payment.paymentStatus));
}

function paymentFailureTime(payment) {
  const raw = payment && (payment.updatedAt || payment.failedAt || payment.createdAt || payment.at);
  const time = raw ? new Date(raw).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
}

function buildLastFailure(payment) {
  if (!payment) return null;
  return {
    code: String(payment.failureCode || payment.code || "payment_failed").trim() || "payment_failed",
    message: String(payment.failureMessage || payment.message || "Payment failed. Please try again.").trim() || "Payment failed. Please try again.",
    at: String(payment.updatedAt || payment.failedAt || payment.createdAt || payment.at || "").trim()
  };
}

function resolveOtpNotice(order) {
  const verifiedAt = String(order && order.orderOtpVerifiedAt ? order.orderOtpVerifiedAt : "").trim();
  if (verifiedAt) {
    return {
      notice: "otp_verified",
      channel: String(order.orderOtpChannel || order.otpChannel || "").trim().toLowerCase()
    };
  }
  const total = Math.max(0, Number(order && order.total) || 0);
  const method = normalizeMethod(order && order.paymentMethod);
  const requiresOtp = method === "cod" || total >= OTP_THRESHOLD_INR;
  return {
    notice: requiresOtp ? "otp_required_for_order" : "otp_not_required",
    channel: String(order && (order.orderOtpChannel || order.otpChannel) || "").trim().toLowerCase()
  };
}

function buildPaymentResumeState(order = {}, payments = []) {
  const o = order && typeof order === "object" ? order : {};
  const orderId = String(o.id || "").trim();
  const paymentMethod = normalizeMethod(o.paymentMethod);
  const online = ONLINE_PAYMENT_METHODS.has(paymentMethod) && paymentMethod !== "cod";
  const orderStatus = String(o.status || "").trim().toLowerCase();
  const paymentStatus = normalizePaymentStatus(o.paymentStatus);
  const relatedPayments = (Array.isArray(payments) ? payments : [])
    .filter((payment) => payment && (
      String(payment.orderId || "").trim() === orderId
      || (o.id && String(payment.orderId || "").trim() === String(o.id))
    ));
  const failedPayments = relatedPayments
    .filter((payment) => paymentStatusOf(payment) === "failed")
    .sort((left, right) => paymentFailureTime(right) - paymentFailureTime(left));
  const lastFailure = failedPayments.length ? buildLastFailure(failedPayments[0]) : null;
  const otp = resolveOtpNotice(o);

  let state = "pending_payment";
  let canRetry = false;
  let canResume = false;
  let nextAction = "resume_payment";
  let paymentNotice = online ? "online_payment_pending" : "cod_pay_on_delivery";

  if (paymentStatus === "paid" || paymentStatus === "captured" || orderStatus === "delivered") {
    state = "paid";
    canRetry = false;
    canResume = false;
    nextAction = "none";
    paymentNotice = online ? "online_secure_payment" : "cod_pay_on_delivery";
  } else if (orderStatus === "cancelled") {
    state = "cancelled";
    canRetry = false;
    canResume = false;
    nextAction = "restart_checkout";
    paymentNotice = online ? "online_payment_failed" : "cod_pay_on_delivery";
  } else if (!online) {
    state = "cod";
    canRetry = false;
    canResume = false;
    nextAction = "pay_on_delivery";
    paymentNotice = "cod_pay_on_delivery";
  } else if (failedPayments.length > 0) {
    state = "failed_retryable";
    canRetry = true;
    canResume = true;
    nextAction = "retry_payment";
    paymentNotice = "online_payment_failed";
  } else {
    state = "pending_payment";
    canRetry = false;
    canResume = true;
    nextAction = "resume_payment";
    paymentNotice = "online_payment_pending";
  }

  return {
    orderId,
    paymentMethod,
    paymentStatus,
    orderStatus,
    methodGroup: online ? "online" : (paymentMethod === "cod" ? "cod" : "other"),
    online,
    state,
    canRetry,
    canResume,
    failedAttempts: failedPayments.length,
    lastFailure,
    nextAction,
    notices: {
      payment: paymentNotice,
      otp: otp.notice
    },
    otpChannel: otp.channel
  };
}

module.exports = {
  ONLINE_PAYMENT_METHODS,
  OTP_THRESHOLD_INR,
  buildPaymentResumeState
};
