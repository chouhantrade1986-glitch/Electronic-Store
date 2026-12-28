/* ==========================================================================
   ElectroMart - Phase 108 idempotent after-sales refund settlement
   --------------------------------------------------------------------------
   One orchestrator settles an approved after-sales refund exactly once:

     original  Razorpay refund (or internal captured payment) via the payment
               lifecycle, preserving the 503 guard when Razorpay is disabled.
     wallet    Instant credit to `user.walletBalance` (ElectroMart Pay wallet).
     coins     Explicit, disclosed credit to the append-only Coins ledger
               (1 Coin = Rs 1).

   Idempotency is keyed by the after-sales case id (`RS-<caseId>`) and guarded
   per order so retries or a second case for the same order can never credit
   the shopper twice.
   ========================================================================== */
"use strict";

const {
  REFUND_DESTINATION_LABELS,
  ensureAfterSalesCollections,
  normalizeRefundDestination
} = require("./afterSalesCases");
const { creditCoinsForAfterSalesRefund } = require("./coinsLedger");
const {
  creditWalletForAfterSalesRefund,
  ensureGiftCardCollections
} = require("./giftCards");
const {
  appendPaymentEvent,
  ensurePaymentCollections,
  getLatestPaymentForOrder,
  refundPayment,
  updateOrderPaymentState
} = require("./paymentLifecycle");
const {
  createRazorpayRefund,
  isRazorpayEnabled,
  mapRazorpayRefundEntity
} = require("./razorpayGateway");
const {
  beginPaymentIntent,
  completePaymentIntent,
  ensurePaymentIdempotencyIntentCollection,
  failPaymentIntent
} = require("./paymentResilience");
const { ensureRefundCreditNote } = require("./orderPricingSnapshot");

const REFUND_SETTLEMENT_PREFIX = "RS-";

function toIsoDate(value) {
  const date = new Date(value || new Date().toISOString());
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

function roundMoney(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Number(parsed.toFixed(2));
}

function buildSettlementId(caseId) {
  return `${REFUND_SETTLEMENT_PREFIX}${String(caseId || "").trim()}`;
}

function attachRefundCreditNote(db, order, params = {}) {
  const options = params && typeof params === "object" ? params : {};
  const caseId = String(options.caseId || "").trim();
  const amount = roundMoney(options.amount);
  if (!caseId || !(amount > 0)) {
    return null;
  }
  try {
    return ensureRefundCreditNote(db, order, {
      caseId,
      refundId: String(options.settlementId || "").trim(),
      settlementId: String(options.settlementId || "").trim(),
      amount,
      destination: String(options.destination || ""),
      reason: String(options.reason || "Customer refund"),
      issuedAt: toIsoDate(options.at)
    });
  } catch (error) {
    return null;
  }
}

function settlementStatusOf(caseItem) {
  if (!caseItem || typeof caseItem !== "object") return "";
  const settlement = caseItem.refundSettlement && typeof caseItem.refundSettlement === "object"
    ? caseItem.refundSettlement
    : null;
  const raw = String(
    (settlement && settlement.status)
    || caseItem.refundStatus
    || ""
  ).trim().toLowerCase();
  if (raw === "refunded" || raw === "completed" || raw === "settled") return "refunded";
  if (raw === "pending" || raw === "refund_pending" || raw === "initiated") return "pending";
  return raw;
}

function buildDuplicateResult(caseItem, settlementId, fallback = {}) {
  const existing = caseItem.refundSettlement && typeof caseItem.refundSettlement === "object"
    ? caseItem.refundSettlement
    : null;
  const status = settlementStatusOf(caseItem) === "pending" ? "pending" : "refunded";
  const refunded = status === "refunded";
  const destination = normalizeRefundDestination(
    (existing && existing.destination) || caseItem.refundDestination || fallback.destination,
    "wallet"
  );
  const amount = roundMoney(
    existing && existing.amount !== undefined
      ? existing.amount
      : (caseItem.refundAmount !== undefined ? caseItem.refundAmount : fallback.amount)
  );
  const at = toIsoDate(fallback.at);
  const settlement = existing
    ? { ...existing, duplicate: true }
    : {
        settlementId: caseItem.refundSettlementId || settlementId,
        destination,
        destinationLabel: REFUND_DESTINATION_LABELS[destination] || destination,
        amount,
        status,
        refunded,
        duplicate: true,
        provider: "legacy",
        paymentId: caseItem.paymentUpdate && caseItem.paymentUpdate.paymentId ? caseItem.paymentUpdate.paymentId : "",
        gatewayRefundId: "",
        reference: caseItem.refundSettlementId || settlementId,
        settledAt: refunded ? toIsoDate(caseItem.refundedAt || at) : "",
        initiatedAt: toIsoDate(caseItem.refundedAt || at),
        message: refunded ? "Refund has already been settled for this case." : "Refund is already pending for this case."
      };
  return {
    ok: true,
    duplicate: true,
    refunded,
    status,
    settlementId: settlement.settlementId || settlementId,
    destination,
    amount,
    settlement,
    paymentUpdate: null,
    at,
    message: settlement.message || (refunded ? "Refund has already been settled for this case." : "Refund is already pending for this case.")
  };
}

async function settleAfterSalesRefund(db, params = {}) {
  if (!db || typeof db !== "object") {
    return { ok: false, status: 500, message: "Unable to settle refund without a data store." };
  }
  ensureAfterSalesCollections(db);
  ensureGiftCardCollections(db);
  ensurePaymentCollections(db);

  const caseItem = params.caseItem;
  const order = params.order;
  if (!caseItem || !order) {
    return { ok: false, status: 400, message: "After-sales case and linked order are required." };
  }

  const caseId = String(caseItem.id || "").trim();
  const orderId = String(order.id || "").trim();
  if (!caseId || !orderId) {
    return { ok: false, status: 400, message: "After-sales case or order reference is missing." };
  }

  const destination = normalizeRefundDestination(
    params.destination !== undefined ? params.destination : caseItem.refundDestination,
    caseItem.refundDestination || "wallet"
  );
  const rawAmount = params.amount !== undefined ? params.amount : caseItem.refundAmount;
  const amount = roundMoney(rawAmount);
  if (!Number.isFinite(Number(rawAmount)) || amount <= 0) {
    return { ok: false, status: 400, message: "Refund amount must be greater than zero." };
  }

  const at = toIsoDate(params.at);
  const settlementId = buildSettlementId(caseId);
  const userId = String(order.userId || caseItem.userId || "").trim();

  // Retrying the same case is always an idempotent no-op.
  const existingStatus = settlementStatusOf(caseItem);
  if (
    (caseItem.refundSettlement && typeof caseItem.refundSettlement === "object" && (caseItem.refundSettlement.settlementId || existingStatus))
    || existingStatus === "refunded"
    || existingStatus === "pending"
  ) {
    return buildDuplicateResult(caseItem, settlementId, { destination, amount, at });
  }

  // A different case that already settled a refund for this order blocks any
  // second payout, regardless of destination.
  const otherSettledCase = db.afterSalesCases.find((item) => {
    if (!item || item.id === caseId) return false;
    if (String(item.orderId || "") !== orderId) return false;
    const status = settlementStatusOf(item);
    return status === "refunded" || status === "pending";
  });
  if (otherSettledCase) {
    return {
      ok: false,
      status: 409,
      message: "A refund has already been settled for this order.",
      existingCaseId: otherSettledCase.id
    };
  }

  const latestPayment = getLatestPaymentForOrder(db, orderId);

  if (destination === "wallet") {
    const credit = creditWalletForAfterSalesRefund(db, {
      caseId,
      orderId,
      userId,
      amount,
      at
    });
    if (!credit.ok) {
      return credit;
    }
    if (credit.duplicate && credit.entry && String(credit.entry.caseId || "") && String(credit.entry.caseId) !== caseId) {
      return {
        ok: false,
        status: 409,
        message: "A wallet refund has already been credited for this order."
      };
    }

    let paymentUpdate = null;
    if (latestPayment) {
      latestPayment.metadata = latestPayment.metadata && typeof latestPayment.metadata === "object"
        ? latestPayment.metadata
        : {};
      latestPayment.metadata.refundDestination = "wallet";
      latestPayment.metadata.refundSettlementId = settlementId;
      latestPayment.status = "refunded";
      latestPayment.refundedAt = at;
      latestPayment.amountRefunded = amount;
      appendPaymentEvent(latestPayment, "refunded", "Refund credited to ElectroMart Pay Wallet.", at);
      updateOrderPaymentState(order, "refunded", {
        at,
        paymentId: latestPayment.id,
        clearFailure: true
      });
      paymentUpdate = {
        ok: true,
        payment: latestPayment,
        order,
        refunded: true,
        alreadyProcessed: credit.duplicate === true,
        message: credit.duplicate
          ? "Wallet refund was already credited for this case."
          : "Refund credited to ElectroMart Pay Wallet."
      };
    } else {
      updateOrderPaymentState(order, "refunded", { at });
    }

    const settlement = {
      settlementId,
      destination: "wallet",
      destinationLabel: REFUND_DESTINATION_LABELS.wallet,
      amount,
      status: "refunded",
      refunded: true,
      duplicate: credit.duplicate === true,
      provider: "wallet",
      paymentId: latestPayment ? latestPayment.id : "",
      gatewayRefundId: "",
      reference: credit.entry ? credit.entry.id : settlementId,
      walletBalanceAfter: credit.balance,
      settledAt: at,
      initiatedAt: at,
      message: credit.duplicate
        ? "Wallet refund was already credited for this case."
        : "Refund credited to ElectroMart Pay Wallet."
    };
    const creditNote = attachRefundCreditNote(db, order, {
      caseId,
      settlementId,
      amount,
      destination: "wallet",
      reason: params.reason || caseItem.reason || caseItem.resolution || "Customer refund",
      at
    });
    if (creditNote) {
      settlement.creditNoteNumber = creditNote.creditNoteNumber;
    }
    return {
      ok: true,
      duplicate: credit.duplicate === true,
      refunded: true,
      status: "refunded",
      settlementId,
      destination: "wallet",
      amount,
      settlement,
      creditNote,
      paymentUpdate,
      at,
      message: settlement.message
    };
  }

  if (destination === "coins") {
    const credit = creditCoinsForAfterSalesRefund(db, {
      caseId,
      orderId,
      userId,
      amount,
      at
    });
    if (!credit.ok) {
      return credit;
    }
    if (
      credit.duplicate
      && credit.entry
      && String(credit.entry.idempotencyKey || "") !== `coins:after_sales_refund:${caseId}`
    ) {
      return {
        ok: false,
        status: 409,
        message: "An ElectroMart Coins refund has already been credited for this order."
      };
    }

    let paymentUpdate = null;
    if (latestPayment) {
      latestPayment.metadata = latestPayment.metadata && typeof latestPayment.metadata === "object"
        ? latestPayment.metadata
        : {};
      latestPayment.metadata.refundDestination = "coins";
      latestPayment.metadata.refundSettlementId = settlementId;
      latestPayment.status = "refunded";
      latestPayment.refundedAt = at;
      latestPayment.amountRefunded = amount;
      appendPaymentEvent(latestPayment, "refunded", "Refund credited as ElectroMart Coins.", at);
      updateOrderPaymentState(order, "refunded", {
        at,
        paymentId: latestPayment.id,
        clearFailure: true
      });
      paymentUpdate = {
        ok: true,
        payment: latestPayment,
        order,
        refunded: true,
        alreadyProcessed: credit.duplicate === true,
        message: credit.duplicate
          ? "Coins refund was already credited for this case."
          : "Refund credited as ElectroMart Coins."
      };
    } else {
      updateOrderPaymentState(order, "refunded", { at });
    }

    const settlement = {
      settlementId,
      destination: "coins",
      destinationLabel: REFUND_DESTINATION_LABELS.coins,
      amount,
      coins: credit.coins,
      status: "refunded",
      refunded: true,
      duplicate: credit.duplicate === true,
      provider: "coins",
      paymentId: latestPayment ? latestPayment.id : "",
      gatewayRefundId: "",
      reference: credit.entry ? credit.entry.id : settlementId,
      coinsBalanceAfter: credit.balance,
      settledAt: at,
      initiatedAt: at,
      message: credit.duplicate
        ? "Coins refund was already credited for this case."
        : "Refund credited as ElectroMart Coins."
    };
    const creditNote = attachRefundCreditNote(db, order, {
      caseId,
      settlementId,
      amount,
      destination: "coins",
      reason: params.reason || caseItem.reason || caseItem.resolution || "Customer refund",
      at
    });
    if (creditNote) {
      settlement.creditNoteNumber = creditNote.creditNoteNumber;
    }
    return {
      ok: true,
      duplicate: credit.duplicate === true,
      refunded: true,
      status: "refunded",
      settlementId,
      destination: "coins",
      amount,
      settlement,
      creditNote,
      paymentUpdate,
      at,
      message: settlement.message
    };
  }

  // destination === "original"
  if (!latestPayment) {
    return { ok: false, status: 409, message: "No payment record found for this order." };
  }
  if (latestPayment.provider === "razorpay" && latestPayment.status === "captured" && !isRazorpayEnabled()) {
    return { ok: false, status: 503, message: "Razorpay refund is not configured on this backend." };
  }

  let refundGatewayResult = params.gatewayRefundResult || null;
  const gatewayPaymentId = String(
    latestPayment && latestPayment.metadata && latestPayment.metadata.gatewayPaymentId
      ? latestPayment.metadata.gatewayPaymentId
      : ""
  ).trim();
  if (!refundGatewayResult && latestPayment.provider === "razorpay" && latestPayment.status === "captured" && isRazorpayEnabled()) {
    if (!gatewayPaymentId) {
      return { ok: false, status: 409, message: "Gateway payment reference missing for refund." };
    }
    ensurePaymentIdempotencyIntentCollection(db);
    beginPaymentIntent(db, {
      key: settlementId,
      operation: "after_sales_refund",
      paymentId: latestPayment.id || "",
      orderId: order.id || "",
      amount,
      currency: latestPayment.currency || "INR",
      provider: latestPayment.provider || "razorpay",
      gatewayPaymentId
    });
    try {
      const gatewayRefund = await createRazorpayRefund(gatewayPaymentId, {
        amount,
        idempotencyKey: settlementId,
        notes: {
          internalOrderId: String(order.id || "").slice(0, 40),
          afterSalesCaseId: String(caseId || "").slice(0, 40),
          refundSettlementId: String(settlementId || "").slice(0, 40)
        }
      });
      refundGatewayResult = mapRazorpayRefundEntity(gatewayRefund);
    } catch (error) {
      failPaymentIntent(db, settlementId, error);
      return {
        ok: false,
        status: error.status || 502,
        message: error.message || "Unable to initiate gateway refund."
      };
    }
  }

  const paymentUpdate = refundPayment(db, latestPayment, order, {
    at,
    gatewayResult: refundGatewayResult
  });
  if (!paymentUpdate.ok) {
    failPaymentIntent(db, settlementId, new Error(paymentUpdate.message || "refund_failed"));
    return {
      ok: false,
      status: paymentUpdate.status || 409,
      message: paymentUpdate.message || "Unable to process refund for this case."
    };
  }

  const refunded = Boolean(paymentUpdate.payment && paymentUpdate.payment.status === "refunded");
  const status = refunded ? "refunded" : "pending";
  const gatewayRefundId = String(
    paymentUpdate.payment && paymentUpdate.payment.metadata && paymentUpdate.payment.metadata.gatewayRefundId
      ? paymentUpdate.payment.metadata.gatewayRefundId
      : (refundGatewayResult && refundGatewayResult.gatewayRefundId) || ""
  ).trim();
  completePaymentIntent(db, settlementId, {
    gatewayRefundId,
    gatewayPaymentId,
    responseStatus: 200
  });
  const settledAmount = roundMoney(
    paymentUpdate.payment && paymentUpdate.payment.amountRefunded !== undefined
      ? paymentUpdate.payment.amountRefunded
      : amount
  );
  const settlement = {
    settlementId,
    destination: "original",
    destinationLabel: REFUND_DESTINATION_LABELS.original,
    amount: settledAmount,
    status,
    refunded,
    duplicate: paymentUpdate.alreadyProcessed === true,
    provider: String(latestPayment.provider || "internal"),
    paymentId: paymentUpdate.payment ? paymentUpdate.payment.id : latestPayment.id,
    gatewayRefundId,
    reference: gatewayRefundId || (paymentUpdate.payment ? paymentUpdate.payment.id : settlementId),
    settledAt: refunded ? at : "",
    initiatedAt: at,
    message: paymentUpdate.message || (refunded
      ? "Refund completed to the original payment method."
      : "Refund initiated with the payment gateway.")
  };

  const creditNote = refunded
    ? attachRefundCreditNote(db, order, {
        caseId,
        settlementId: settledAmount > 0 ? settlementId : "",
        amount: settledAmount,
        destination: "original",
        reason: params.reason || caseItem.reason || caseItem.resolution || "Customer refund",
        at
      })
    : null;
  if (creditNote) {
    settlement.creditNoteNumber = creditNote.creditNoteNumber;
  }
  return {
    ok: true,
    duplicate: paymentUpdate.alreadyProcessed === true,
    refunded,
    status,
    settlementId,
    destination: "original",
    amount: settledAmount,
    settlement,
    creditNote,
    paymentUpdate,
    at,
    message: settlement.message
  };
}

module.exports = {
  REFUND_SETTLEMENT_PREFIX,
  buildSettlementId,
  roundMoney,
  settleAfterSalesRefund,
  settlementStatusOf
};
