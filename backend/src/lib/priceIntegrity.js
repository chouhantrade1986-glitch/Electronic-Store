/* ==========================================================================
   ElectroMart — Phase 73 server-side price & coupon integrity
   --------------------------------------------------------------------------
   Every rupee on an ElectroMart invoice is computed on the server from the
   catalogue, the GST rules and the coupon engine. The browser may only send
   product ids and quantities.

   If a request still contains a client-computed amount (unit price, line
   total, subtotal, tax, shipping, express fee, coupon discount, gift-card or
   wallet deduction, order total) and it disagrees with the server figure, the
   order is rejected with 400 PRICE_TAMPER_DETECTED before inventory or money
   moves.

   Express delivery is also a server rule: choosing express adds a flat
   ₹99 fee regardless of what the browser displays.
   ========================================================================== */

const {
  LOYALTY_INSUFFICIENT_CODE,
  LOYALTY_REDEMPTION_INR_PER_POINT,
  LOYALTY_REDEMPTION_LIMIT_CODE,
  calculateLoyaltyDiscount,
  calculateMaxRedeemablePoints,
  validateLoyaltyRedemption
} = require("./loyaltyLedger");
const {
  COINS_INSUFFICIENT_CODE,
  COINS_REDEMPTION_LIMIT_CODE,
  calculateCoinsDiscount,
  calculateMaxRedeemableCoins,
  validateCoinRedemption
} = require("./coinsLedger");

const PRICE_TAMPER_CODE = "PRICE_TAMPER_DETECTED";
const INVALID_COUPON_CODE = "INVALID_COUPON";
const EXPRESS_DELIVERY_FEE = 99;
const MONEY_TOLERANCE = 0.01;
const LOYALTY_POINT_FIELDS = ["loyaltyPoints", "redeemLoyaltyPoints", "loyaltyPointsToRedeem", "pointsToRedeem"];
const LOYALTY_DISCOUNT_FIELDS = ["loyaltyDiscount", "loyaltyRedemptionValue", "loyaltyPointsValue", "loyaltyDiscountAmount"];
const COINS_REDEEM_FIELDS = ["coinsToRedeem", "redeemCoins", "electromartCoinsToRedeem", "coinsApplied"];
const COINS_DISCOUNT_FIELDS = ["coinsDiscount", "coinDiscount", "coinsRedemptionValue"];

const ITEM_PRICE_FIELDS = ["price", "unitPrice", "unit_price", "lineTotal", "line_total"];
const ORDER_MONEY_FIELDS = {
  subtotal: "subtotal",
  tax: "tax",
  gst: "tax",
  shipping: "shipping",
  shippingFee: "shipping",
  deliveryFee: "shipping",
  discount: "discount",
  couponDiscount: "discount",
  total: "total",
  grandTotal: "total"
};
// These amounts belong to the payment-source engine, which recomputes them from
// the stored gift-card balance and wallet, so a client value is always ignored
// rather than trusted. They are listed here for documentation and audits.
const SERVER_ONLY_AMOUNT_FIELDS = ["giftCardAmount", "walletAmount", "amountDue", "cashback", "storeCredit"];

function toMoney(value) {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeCouponCode(value) {
  const raw = String(value === null || value === undefined ? "" : value).trim().toUpperCase();
  if (!raw) return "";
  const seen = new Set();
  const codes = [];
  raw.split(/[,+]/).forEach((entry) => {
    const code = entry.trim();
    if (!code || seen.has(code)) return;
    seen.add(code);
    codes.push(code);
  });
  return codes.join(",");
}

function amountsDiffer(clientValue, serverValue) {
  return Math.abs(Number(clientValue) - Number(serverValue)) > MONEY_TOLERANCE;
}

function resolveDeliverySpeed(body = {}) {
  const direct = String(body && body.deliverySpeed || "").trim().toLowerCase();
  const slotSpeed = String(body && body.deliverySlot && body.deliverySlot.speed || "").trim().toLowerCase();
  const express = body && body.expressDelivery === true;
  const speed = direct || slotSpeed;
  if (speed === "express" || express) return "express";
  return "standard";
}

function resolveExpressDeliveryFee(body = {}) {
  return resolveDeliverySpeed(body) === "express" ? EXPRESS_DELIVERY_FEE : 0;
}

/**
 * Compare every client supplied amount with the server-computed pricing.
 * Returns { ok: true } or { ok: false, code, message, mismatches }.
 */
function assertServerPricedOrder(params = {}) {
  const body = params.body && typeof params.body === "object" ? params.body : {};
  const pricing = params.pricing && typeof params.pricing === "object" ? params.pricing : {};
  const serverItems = Array.isArray(pricing.items) ? pricing.items : [];
  const mismatches = [];

  const rawItems = Array.isArray(body.items) ? body.items : [];
  rawItems.forEach((rawItem, index) => {
    const serverItem = serverItems[index] || {};
    ITEM_PRICE_FIELDS.forEach((field) => {
      const clientValue = toMoney(rawItem && rawItem[field]);
      if (clientValue === null) return;
      const serverValue = field === "lineTotal" || field === "line_total"
        ? Number(serverItem.lineTotal || 0)
        : Number(serverItem.price || 0);
      if (amountsDiffer(clientValue, serverValue)) {
        mismatches.push({
          scope: "item",
          index,
          field,
          clientValue,
          serverValue: Number(serverValue.toFixed(2))
        });
      }
    });
  });

  Object.entries(ORDER_MONEY_FIELDS).forEach(([field, serverKey]) => {
    const clientValue = toMoney(body[field]);
    if (clientValue === null) return;
    const serverValue = Number(pricing[serverKey] || 0);
    if (amountsDiffer(clientValue, serverValue)) {
      mismatches.push({ scope: "order", field, clientValue, serverValue });
    }
  });

  if (mismatches.length === 0) {
    return { ok: true, code: "", message: "", mismatches: [] };
  }

  return {
    ok: false,
    code: PRICE_TAMPER_CODE,
    message: "This order was rejected because the submitted amounts did not match ElectroMart server-side prices. Refresh your cart and try again.",
    mismatches
  };
}

/**
 * Phase 82 — the promo code a browser sends must be exactly the code the
 * server priced. Expired, exhausted, inactive, deleted or silently swapped
 * codes are rejected as `INVALID_COUPON` before inventory or money moves; a
 * discount amount that disagrees with the server figure is rejected as
 * `PRICE_TAMPER_DETECTED` by assertServerPricedOrder.
 */
function assertCouponIntegrity(params = {}) {
  const body = params.body && typeof params.body === "object" ? params.body : {};
  const pricing = params.pricing && typeof params.pricing === "object" ? params.pricing : {};
  const clientCode = normalizeCouponCode(
    body.couponCode !== undefined ? body.couponCode : (body.promoCode !== undefined ? body.promoCode : body.coupon)
  );
  const serverCode = normalizeCouponCode(
    pricing.couponCode !== undefined
      ? pricing.couponCode
      : (pricing.coupon && pricing.coupon.code)
  );

  if (!clientCode && !serverCode) {
    return { ok: true, code: "", message: "", clientCode, serverCode };
  }

  if (clientCode && !serverCode) {
    return {
      ok: false,
      code: INVALID_COUPON_CODE,
      message: `${clientCode} could not be applied to this order. It may have expired, sold out or been withdrawn. Refresh your cart and try again.`,
      clientCode,
      serverCode
    };
  }

  if (clientCode !== serverCode) {
    return {
      ok: false,
      code: INVALID_COUPON_CODE,
      message: "The promo code submitted with this order does not match the code ElectroMart validated. Refresh your cart and try again.",
      clientCode,
      serverCode
    };
  }

  return { ok: true, code: "", message: "", clientCode, serverCode };
}

/**
 * Phase 85 - loyalty redemption integrity.
 *
 * The browser may ask to redeem a whole number of loyalty points. The server
 * alone converts those points into a rupee discount (1 point = Rs 1) and caps
 * the redemption at 20% of subtotal. Any non-integer/negative request or a
 * client-claimed discount that disagrees with the server conversion is a
 * tamper attempt (`PRICE_TAMPER_DETECTED`).
 */
function assertLoyaltyRedemptionIntegrity(params = {}) {
  const body = params.body && typeof params.body === "object" ? params.body : {};
  const mismatches = [];
  const presentPointValues = [];
  let points = 0;

  LOYALTY_POINT_FIELDS.forEach((field) => {
    if (!Object.prototype.hasOwnProperty.call(body, field)) return;
    const raw = body[field];
    if (raw === undefined || raw === null || raw === "") return;
    presentPointValues.push({ field, raw });
  });

  if (presentPointValues.length > 0) {
    const first = Number(presentPointValues[0].raw);
    if (!Number.isFinite(first) || !Number.isInteger(first) || first < 0) {
      mismatches.push({
        scope: "order",
        field: presentPointValues[0].field,
        clientValue: presentPointValues[0].raw,
        serverValue: 0
      });
    } else {
      points = first;
    }
  }

  presentPointValues.forEach(({ field, raw }) => {
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || !Number.isInteger(numeric) || numeric < 0 || numeric !== points) {
      if (!mismatches.some((entry) => entry.field === field)) {
        mismatches.push({
          scope: "order",
          field,
          clientValue: raw,
          serverValue: points
        });
      }
    }
  });

  const serverDiscount = calculateLoyaltyDiscount(points);
  LOYALTY_DISCOUNT_FIELDS.forEach((field) => {
    if (!Object.prototype.hasOwnProperty.call(body, field)) return;
    const raw = body[field];
    if (raw === undefined || raw === null || raw === "") return;
    const clientValue = toMoney(raw);
    if (clientValue === null || amountsDiffer(clientValue, serverDiscount)) {
      mismatches.push({
        scope: "order",
        field,
        clientValue: raw,
        serverValue: serverDiscount
      });
    }
  });

  if (mismatches.length > 0) {
    return {
      ok: false,
      code: PRICE_TAMPER_CODE,
      message: "The loyalty points or discount submitted with this order did not match ElectroMart server rules. Refresh your cart and try again.",
      points: 0,
      discount: 0,
      mismatches
    };
  }

  return {
    ok: true,
    code: "",
    message: "",
    points,
    discount: serverDiscount,
    mismatches: []
  };
}

/**
 * Phase 85 - validate a parsed redemption against the server-owned ledger and
 * the 20% subtotal cap. Call inside the write lock before deducting points.
 */
function authorizeLoyaltyRedemption(db, params = {}) {
  return validateLoyaltyRedemption(db, params);
}

/**
 * Phase 99 - ElectroMart Coins redemption integrity.
 *
 * The browser may ask to redeem a whole number of Coins. The server alone
 * converts Coins into a rupee discount (1 Coin = Rs 1) and caps redemption at
 * 10% of subtotal. Any non-integer/negative request or a client-claimed
 * discount that disagrees with the server conversion is a tamper attempt.
 */
function assertCoinRedemptionIntegrity(params = {}) {
  const body = params.body && typeof params.body === "object" ? params.body : {};
  const mismatches = [];
  const presentCoinValues = [];
  let coins = 0;

  COINS_REDEEM_FIELDS.forEach((field) => {
    if (!Object.prototype.hasOwnProperty.call(body, field)) return;
    const raw = body[field];
    if (raw === undefined || raw === null || raw === "") return;
    presentCoinValues.push({ field, raw });
  });

  if (presentCoinValues.length > 0) {
    const first = Number(presentCoinValues[0].raw);
    if (!Number.isFinite(first) || !Number.isInteger(first) || first < 0) {
      mismatches.push({
        scope: "order",
        field: presentCoinValues[0].field,
        clientValue: presentCoinValues[0].raw,
        serverValue: 0
      });
    } else {
      coins = first;
    }
  }

  presentCoinValues.forEach(({ field, raw }) => {
    const numeric = Number(raw);
    if (!Number.isFinite(numeric) || !Number.isInteger(numeric) || numeric < 0 || numeric !== coins) {
      if (!mismatches.some((entry) => entry.field === field)) {
        mismatches.push({
          scope: "order",
          field,
          clientValue: raw,
          serverValue: coins
        });
      }
    }
  });

  const serverDiscount = calculateCoinsDiscount(coins);
  COINS_DISCOUNT_FIELDS.forEach((field) => {
    if (!Object.prototype.hasOwnProperty.call(body, field)) return;
    const raw = body[field];
    if (raw === undefined || raw === null || raw === "") return;
    const clientValue = toMoney(raw);
    if (clientValue === null || amountsDiffer(clientValue, serverDiscount)) {
      mismatches.push({
        scope: "order",
        field,
        clientValue: raw,
        serverValue: serverDiscount
      });
    }
  });

  if (mismatches.length > 0) {
    return {
      ok: false,
      code: PRICE_TAMPER_CODE,
      message: "The ElectroMart Coins or discount submitted with this order did not match ElectroMart server rules. Refresh your cart and try again.",
      coins: 0,
      discount: 0,
      mismatches
    };
  }

  return {
    ok: true,
    code: "",
    message: "",
    coins,
    discount: serverDiscount,
    mismatches: []
  };
}

function authorizeCoinRedemption(db, params = {}) {
  return validateCoinRedemption(db, params);
}

module.exports = {
  COINS_DISCOUNT_FIELDS,
  COINS_INSUFFICIENT_CODE,
  COINS_REDEEM_FIELDS,
  COINS_REDEMPTION_LIMIT_CODE,
  EXPRESS_DELIVERY_FEE,
  INVALID_COUPON_CODE,
  ITEM_PRICE_FIELDS,
  LOYALTY_DISCOUNT_FIELDS,
  LOYALTY_INSUFFICIENT_CODE,
  LOYALTY_POINT_FIELDS,
  LOYALTY_REDEMPTION_INR_PER_POINT,
  LOYALTY_REDEMPTION_LIMIT_CODE,
  MONEY_TOLERANCE,
  ORDER_MONEY_FIELDS,
  PRICE_TAMPER_CODE,
  SERVER_ONLY_AMOUNT_FIELDS,
  amountsDiffer,
  assertCoinRedemptionIntegrity,
  assertCouponIntegrity,
  assertLoyaltyRedemptionIntegrity,
  assertServerPricedOrder,
  authorizeCoinRedemption,
  authorizeLoyaltyRedemption,
  calculateCoinsDiscount,
  calculateLoyaltyDiscount,
  calculateMaxRedeemableCoins,
  calculateMaxRedeemablePoints,
  normalizeCouponCode,
  resolveDeliverySpeed,
  resolveExpressDeliveryFee,
  toMoney
};
