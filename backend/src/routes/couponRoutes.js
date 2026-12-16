/* ==========================================================================
   ElectroMart — Phase 82 promo coupon validation route
   --------------------------------------------------------------------------
   `POST /api/coupons/validate` is the only public coupon surface:

     • Strict rate limiting (5 attempts / minute / IP) makes code enumeration
       and brute forcing impractical. The limiter is a memory sliding window,
       so a blocked attempt never writes to the datastore.
     • The discount and payable total are recomputed on the server. When the
       caller sends cart items the catalogue prices are used, otherwise the
       supplied subtotal is only used to explain the offer — the order route
       always re-validates against the catalogue.
     • Rejections are explicit (`INVALID_COUPON` / `COUPON_MIN_ORDER`) and never
       reveal whether a different code exists.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb } = require("../lib/db");
const { createMemoryRateLimiter } = require("../middleware/rateLimitMiddleware");
const {
  INVALID_COUPON_CODE,
  MIN_ORDER_COUPON_CODE,
  listPublicCoupons,
  roundCurrency,
  validateCouponForCart
} = require("../lib/couponEngine");
const { BASE_SHIPPING_CHARGE, buildOrderPricing } = require("../lib/orderCommerce");

const COUPON_VALIDATE_MAX_ATTEMPTS = 5;
const COUPON_VALIDATE_WINDOW_MS = 60 * 1000;

const couponValidateLimiter = createMemoryRateLimiter({
  namespace: "coupons-validate",
  windowMs: COUPON_VALIDATE_WINDOW_MS,
  max: COUPON_VALIDATE_MAX_ATTEMPTS,
  message: "Too many promo code attempts. Please wait a minute before trying again."
});

const router = express.Router();

function normalizeItems(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => ({
      productId: String(item && item.productId || "").trim(),
      quantity: Math.max(1, Math.min(999, Math.floor(Number(item && item.quantity) || 1)))
    }))
    .filter((item) => item.productId);
}

function resolveShipping(body) {
  const raw = body && body.shipping;
  if (raw === undefined || raw === null || raw === "") return BASE_SHIPPING_CHARGE;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? roundCurrency(Math.max(0, parsed)) : BASE_SHIPPING_CHARGE;
}

function buildRejectionPayload(result, errorCode) {
  return {
    ok: false,
    valid: false,
    errorCode,
    reason: result.reason || "invalid",
    message: result.message || "This promo code is not valid on ElectroMart.",
    discount: 0,
    amount: 0,
    subtotal: roundCurrency(result.subtotal || 0),
    shipping: roundCurrency(result.shipping || 0),
    total: roundCurrency(result.total || 0),
    coupon: result.coupon || null
  };
}

router.get("/", (req, res) => {
  const db = readDb();
  const coupons = listPublicCoupons(db);
  return res.json({
    ok: true,
    count: coupons.length,
    coupons
  });
});

router.post("/validate", couponValidateLimiter, (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const code = String(body.code || "").trim();
  const items = normalizeItems(body.items);
  const shipping = resolveShipping(body);
  const db = readDb();

  // Preferred path: price the real catalogue so the answer is authoritative.
  if (items.length) {
    const pricing = buildOrderPricing(items, Array.isArray(db.products) ? db.products : [], {
      couponCode: code,
      coupons: Array.isArray(db.coupons) && db.coupons.length ? db.coupons : undefined
    });

    if (pricing.ok) {
      return res.json({
        ok: true,
        valid: true,
        couponCode: pricing.couponCode,
        reason: "applied",
        message: pricing.coupon && pricing.coupon.message
          ? pricing.coupon.message
          : `${pricing.couponCode} applied`,
        discount: roundCurrency(pricing.discount),
        amount: roundCurrency(pricing.discount),
        subtotal: roundCurrency(pricing.subtotal),
        shipping: roundCurrency(pricing.shipping),
        tax: roundCurrency(pricing.tax),
        total: roundCurrency(pricing.total),
        coupon: pricing.coupon && pricing.coupon.coupon ? pricing.coupon.coupon : null,
        pricedFromCatalogue: true
      });
    }

    if (pricing.code === INVALID_COUPON_CODE || pricing.code === MIN_ORDER_COUPON_CODE) {
      const couponResult = pricing.coupon || {};
      return res.status(pricing.status || 400).json({
        ...buildRejectionPayload({
          ...couponResult,
          reason: couponResult.reason || pricing.reason,
          message: pricing.message,
          subtotal: couponResult.subtotal,
          shipping: couponResult.shipping,
          total: couponResult.total
        }, pricing.code),
        pricedFromCatalogue: true
      });
    }
    // Catalogue problems (stock, unpurchasable item) must not block the promo
    // box from explaining the offer — order creation still enforces them.
  }

  const result = validateCouponForCart(db, {
    code,
    subtotal: body.subtotal,
    shipping
  });

  if (result.valid) {
    return res.json({
      ok: true,
      valid: true,
      couponCode: result.code,
      reason: "applied",
      message: result.message,
      discount: roundCurrency(result.discount),
      amount: roundCurrency(result.amount),
      subtotal: roundCurrency(result.subtotal),
      shipping: roundCurrency(result.shipping),
      total: roundCurrency(result.total),
      coupon: result.coupon,
      pricedFromCatalogue: false
    });
  }

  return res.status(result.status || 400).json({
    ...buildRejectionPayload(result, result.errorCode || INVALID_COUPON_CODE),
    pricedFromCatalogue: false
  });
});

function resetCouponValidateLimiter() {
  if (couponValidateLimiter && couponValidateLimiter._store) {
    couponValidateLimiter._store.clear();
  }
}

module.exports = router;
module.exports.couponValidateLimiter = couponValidateLimiter;
module.exports.resetCouponValidateLimiter = resetCouponValidateLimiter;
module.exports.COUPON_VALIDATE_MAX_ATTEMPTS = COUPON_VALIDATE_MAX_ATTEMPTS;
module.exports.COUPON_VALIDATE_WINDOW_MS = COUPON_VALIDATE_WINDOW_MS;
