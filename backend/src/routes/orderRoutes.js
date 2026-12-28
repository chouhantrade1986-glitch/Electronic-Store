const express = require("express");
const { createHash, randomUUID } = require("crypto");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const {
  canAccessOrderResource,
  sendForbiddenResource
} = require("../lib/resourceOwnership");
const { appendOrderStatusEvent, withNormalizedOrderStatusHistory } = require("../lib/orderStatus");
const { normalizeTracking } = require("../lib/shipmentTracking");
const { buildPaymentResumeState } = require("../lib/checkoutResume");
const { dispatchOrderStatusNotification, listOrderNotificationsForUser } = require("../lib/orderNotifications");
const {
  beginPaymentIntent,
  completePaymentIntent,
  enqueueNotificationOutbox,
  ensurePaymentIdempotencyIntentCollection,
  ensurePaymentOutboxCollection,
  failPaymentIntent,
  flushPaymentOutboxEntry,
  resolveIdempotencyKey,
  runIdempotentPaymentOperation
} = require("../lib/paymentResilience");
const {
  getSqliteLatestPaymentForOrder,
  getSqliteOrderById,
  isSqliteOrderPaymentQueriesEnabled,
  listSqliteOrders,
  writeSqliteOrderPaymentCollections
} = require("../lib/sqliteOrdersPayments");
const {
  buildOrderPricing,
  normalizeCorporateOrderDetails,
  releaseInventoryForOrder,
  reserveInventoryForOrder
} = require("../lib/orderCommerce");
const {
  buildOrderPricingSnapshot,
  fromPaise
} = require("../lib/orderPricingSnapshot");
const {
  finalizeOrderPaymentSources,
  reserveOrderPaymentSources,
  releaseOrderPaymentSources,
  issueGiftCardsForOrder
} = require("../lib/giftCards");
const {
  cancelOrderPayments,
  getLatestPaymentForOrder,
  isOnlinePaymentMethod
} = require("../lib/paymentLifecycle");
const {
  createRazorpayRefund,
  isRazorpayEnabled,
  mapRazorpayRefundEntity
} = require("../lib/razorpayGateway");
const { buildReservationUntil } = require("../lib/orderReservationMaintenance");
const {
  evaluateOrderGuardrails,
  getTrustProfile,
  recordOrderOutcome,
  recordTrustEvent
} = require("../lib/trustScore");
const {
  ensureOrderOtpCollection,
  recordTransactionOtpAttempt,
  requestTransactionOtp,
  verifyTransactionOtp
} = require("../lib/orderOtp");
const {
  buildHoldUntil,
  buildPickupQuote,
  evaluateReturnRequest,
  isPickupExpired,
  listPickupStores,
  lockOrderSerialNumbers,
  normalizeFulfillment,
  normalizePickupStore
} = require("../lib/pickupRules");
const {
  AFTER_SALES_REASON_LABELS,
  AFTER_SALES_RESOLUTION_LABELS,
  AFTER_SALES_STATUS_LABELS,
  REFUND_DESTINATION_LABELS,
  canCustomerRequestAfterSalesForOrder,
  createAfterSalesCase,
  ensureAfterSalesCollections,
  getAfterSalesStatusesForType,
  isFinalAfterSalesStatus,
  normalizeAfterSalesCase,
  normalizeAfterSalesResolution,
  normalizeAfterSalesType,
  normalizeRefundDestination,
  typeForResolution
} = require("../lib/afterSalesCases");
const { logError, logInfo } = require("../lib/logger");
const {
  assertCoinRedemptionIntegrity,
  assertCouponIntegrity,
  assertLoyaltyRedemptionIntegrity,
  assertServerPricedOrder,
  authorizeCoinRedemption,
  authorizeLoyaltyRedemption,
  resolveDeliverySpeed,
  resolveExpressDeliveryFee
} = require("../lib/priceIntegrity");
const {
  creditLoyaltyForDeliveredOrder,
  redeemLoyaltyPointsForOrder,
  refundLoyaltyForCancelledOrder
} = require("../lib/loyaltyLedger");
const {
  redeemCoinsForOrder,
  refundCoinsForCancelledOrder
} = require("../lib/coinsLedger");
const {
  consumeCouponUsage,
  listCouponRecords,
  listPublicCoupons: listEnginePublicCoupons,
  resolveCouponList,
  validateCouponForCart
} = require("../lib/couponEngine");
const { markCartRecoveredForOrder } = require("../lib/cartRecoveryEngine");
const { qualifyReferralForOrder } = require("../lib/referralEngine");
const { getStoreSettings } = require("../lib/storeSettings");

const piiEncryption = require("../middleware/piiEncryption");
const { encryptPiiValue } = piiEncryption;
const catalogCache = require("../lib/catalogCache");
const router = express.Router();

// Phase 74: placing an order reserves stock and cancellations release it, so
// every successful mutation drops the cached catalog snapshots (stock levels
// are rendered next to prices in the public listing).
router.use((req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") {
    return next();
  }
  res.on("finish", () => {
    if (res.statusCode < 400) {
      catalogCache.invalidate(`orders:${req.method.toLowerCase()}:${req.originalUrl || req.path}`);
    }
  });
  return next();
});

function createHttpError(status, message, code) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
  return error;
}

function persistOrderRouteMutation(db, collections) {
  if (isSqliteOrderPaymentQueriesEnabled()) {
    if (collections.some((collection) => ["users", "giftCards", "giftCardRedemptions", "paymentSourceReservations", "corporateInvoices", "loyaltyLedger", "coinsLedger", "paymentIdempotencyIntents", "paymentOutbox"].includes(collection))) {
      writeDb(db);
      return;
    }
    writeSqliteOrderPaymentCollections(db, collections);
    return;
  }
  writeDb(db);
}

function buildOrderRequestFingerprint({
  items,
  shippingAddress,
  paymentMethod,
  couponCode,
  deliverySlot,
  expectedSubtotal,
  exchangeQuoteIds,
  giftCardClaimCode,
  useWalletBalance,
  corporateDetails,
  fulfillment = "delivery",
  pickupStoreCode = "",
  deliverySpeed = "standard",
  coinsToRedeem = 0
}) {
  const payload = {
    items: items.map((item) => ({
      productId: String(item && item.productId || "").trim(),
      quantity: Number(item && item.quantity),
      ...(item && item.giftCard ? {
        giftCard: {
          recipientName: String(item.giftCard.recipientName || ""),
          recipientEmail: String(item.giftCard.recipientEmail || ""),
          senderName: String(item.giftCard.senderName || ""),
          giftMessage: String(item.giftCard.giftMessage || ""),
          templateId: String(item.giftCard.templateId || ""),
          deliveryDate: String(item.giftCard.deliveryDate || "")
        }
      } : {})
    })),
    shippingAddress: String(shippingAddress || ""),
    paymentMethod: String(paymentMethod || "cod").trim().toLowerCase(),
    couponCode: String(couponCode || "").trim().toUpperCase(),
    deliverySlot: deliverySlot || null,
    expectedSubtotal: expectedSubtotal === undefined || expectedSubtotal === null ? null : Number(expectedSubtotal),
    giftCardClaimCodeHash: String(giftCardClaimCode || "").trim()
      ? createHash("sha256").update(String(giftCardClaimCode).trim().toUpperCase()).digest("hex")
      : "",
    useWalletBalance: useWalletBalance === true,
    corporateDetails: corporateDetails || null,
    fulfillment: String(fulfillment || "delivery"),
    pickupStoreCode: String(pickupStoreCode || ""),
    deliverySpeed: String(deliverySpeed || "standard"),
    coinsToRedeem: Number(coinsToRedeem || 0),
    exchangeDiscount: 0,
    exchangeDetails: [],
    ...(exchangeQuoteIds.length ? { exchangeQuoteIds: [...exchangeQuoteIds].sort() } : {})
  };
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function normalizeGiftCardPurchaseItems(items, paymentMethod) {
  const products = [];
  const normalizedItems = [];
  let containsGiftCard = false;

  for (const rawItem of items) {
    const productId = String(rawItem && rawItem.productId || "").trim();
    const giftCardMatch = productId.match(/^EM-GC-(\d{3,5})$/);
    if (!giftCardMatch) {
      if (productId.startsWith("EM-GC-") || (rawItem && rawItem.giftCard)) {
        return {
          ok: false,
          status: 400,
          message: "Gift card purchase details are invalid."
        };
      }
      normalizedItems.push(rawItem);
      continue;
    }

    containsGiftCard = true;
    const amount = Number(giftCardMatch[1]);
    const quantity = Number(rawItem.quantity);
    if (!Number.isInteger(amount) || amount < 100 || amount > 10000
      || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      return {
        ok: false,
        status: 400,
        message: "Gift card amount or quantity is outside the allowed limit."
      };
    }
    if (!isOnlinePaymentMethod(paymentMethod)) {
      return {
        ok: false,
        status: 400,
        message: "Gift cards must be paid for using an online payment method."
      };
    }

    const details = rawItem.giftCard && typeof rawItem.giftCard === "object" ? rawItem.giftCard : {};
    const recipientName = String(details.recipientName || "").trim();
    const recipientEmail = String(details.recipientEmail || "").trim().toLowerCase();
    const senderName = String(details.senderName || "").trim();
    const giftMessage = String(details.giftMessage || "").trim();
    const templateId = String(details.templateId || "festival").trim();
    const deliveryDate = String(details.deliveryDate || "").trim();
    if (recipientName.length > 120 || senderName.length > 120 || giftMessage.length > 500
      || !/^[a-z0-9_-]{1,40}$/i.test(templateId)
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail) || recipientEmail.length > 254
      || (deliveryDate && (!/^\d{4}-\d{2}-\d{2}$/.test(deliveryDate) || Number.isNaN(Date.parse(`${deliveryDate}T00:00:00Z`))))) {
      return {
        ok: false,
        status: 400,
        message: "Gift card recipient details are invalid."
      };
    }

    products.push({
      id: productId,
      name: `ElectroMart E-Gift Card (₹${amount})`,
      price: amount,
      stock: 100000,
      status: "active",
      category: "gift-card",
      gstRate: 0.18
    });
    normalizedItems.push({
      productId,
      quantity,
      giftCard: {
        recipientName: recipientName || "Recipient",
        recipientEmail,
        senderName,
        giftMessage,
        templateId,
        deliveryDate
      }
    });
  }

  return { ok: true, products, items: normalizedItems, containsGiftCard };
}

function normalizeExchangeDetails(rawDetails = []) {
  if (!Array.isArray(rawDetails)) {
    return [];
  }

  return rawDetails
    .map((entry) => {
      if (!entry || typeof entry !== "object") {
        return null;
      }
      const discountAmount = Number(entry.discountAmount || entry.finalValue || 0);
      if (!Number.isFinite(discountAmount) || discountAmount <= 0) {
        return null;
      }
      return {
        targetProductId: String(entry.targetProductId || entry.productId || "").trim(),
        targetProductName: String(entry.targetProductName || entry.productName || "").trim(),
        exchangeDeviceName: String(entry.exchangeDeviceName || entry.deviceName || "").trim(),
        category: String(entry.category || "").trim(),
        brand: String(entry.brand || "").trim(),
        imei: String(entry.imei || "").trim(),
        discountAmount: Math.max(0, discountAmount),
        status: String(entry.status || "pending_pickup").trim() || "pending_pickup"
      };
    })
    .filter(Boolean);
}

function formatAfterSalesTypeLabel(type) {
  const value = String(type || "").trim().toLowerCase();
  if (!value) {
    return "Request";
  }
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function buildAfterSalesCaseView(caseItem) {
  const normalizedCase = normalizeAfterSalesCase(caseItem);
  const timeline = Array.isArray(normalizedCase.timeline)
    ? [...normalizedCase.timeline].sort((left, right) => new Date(left.createdAt || 0).getTime() - new Date(right.createdAt || 0).getTime())
    : [];
  const latestUpdate = timeline.length ? timeline[timeline.length - 1] : null;
  return {
    ...normalizedCase,
    timeline,
    typeLabel: formatAfterSalesTypeLabel(normalizedCase.type),
    resolutionLabel: AFTER_SALES_RESOLUTION_LABELS[normalizedCase.resolution] || formatAfterSalesTypeLabel(normalizedCase.resolution),
    reasonLabel: AFTER_SALES_REASON_LABELS[normalizedCase.reason] || formatAfterSalesTypeLabel(normalizedCase.reason),
    statusLabel: AFTER_SALES_STATUS_LABELS[normalizedCase.status] || formatAfterSalesTypeLabel(normalizedCase.status),
    refundDestinationLabel: REFUND_DESTINATION_LABELS[normalizedCase.refundDestination] || formatAfterSalesTypeLabel(normalizedCase.refundDestination),
    latestUpdate,
    final: isFinalAfterSalesStatus(normalizedCase.status),
    statusOptions: getAfterSalesStatusesForType(normalizedCase.type)
  };
}

function withOrderAfterSales(db, order) {
  ensureAfterSalesCollections(db);
  const publicOrder = { ...withNormalizedOrderStatusHistory(order) };
  delete publicOrder.idempotencyKey;
  delete publicOrder.idempotencyFingerprint;
  const afterSalesCases = db.afterSalesCases
    .filter((item) => item.orderId === order.id)
    .map((item) => buildAfterSalesCaseView(item))
    .sort((left, right) => new Date(right.updatedAt || right.createdAt || 0).getTime() - new Date(left.updatedAt || left.createdAt || 0).getTime());
  const openCase = afterSalesCases.find((item) => !item.final) || null;
  return {
    ...publicOrder,
    ...normalizeTracking(publicOrder),
    afterSalesCases,
    openAfterSalesCaseId: openCase ? openCase.id : "",
    canRequestAfterSales: canCustomerRequestAfterSalesForOrder(order) && !openCase,
    paymentResume: buildPaymentResumeState(publicOrder, Array.isArray(db.payments) ? db.payments : [])
  };
}

router.post("/", requireAuth, piiEncryption, async (req, res) => {
  const {
    items = [],
    shippingAddress = "",
    paymentMethod = "cod",
    couponCode = "",
    deliverySlot = null,
    reservationUntil = "",
    expectedSubtotal,
    exchangeDiscount: rawExchangeDiscount,
    exchangeDetails: rawExchangeDetails,
    exchangeQuoteId: rawExchangeQuoteId,
    exchangeQuoteIds: rawExchangeQuoteIds,
    giftCardClaimCode = "",
    useWalletBalance = false,
    corporateDetails: rawCorporateDetails,
    idempotencyKey: bodyIdempotencyKey = "",
    fulfillment: rawFulfillment = "delivery",
    pickupStoreCode = "",
    orderOtpChallengeId = "",
    orderOtpCode = "",
    otpChannel = ""
  } = req.body || {};
  const fulfillment = normalizeFulfillment(rawFulfillment);
  const deliverySpeed = resolveDeliverySpeed(req.body || {});
  const expressFee = resolveExpressDeliveryFee(req.body || {});
  const pickupStore = fulfillment === "pickup" ? normalizePickupStore(pickupStoreCode) : null;
  const effectiveShippingAddress = fulfillment === "pickup"
    ? (String(shippingAddress || "").trim() || `Showroom pickup at ${pickupStore.name} (${pickupStore.code})`)
    : String(shippingAddress || "").trim();
  if (!Array.isArray(items) || items.length === 0 || !effectiveShippingAddress) {
    return res.status(400).json({ message: "Invalid order payload" });
  }
  if (fulfillment === "pickup" && pickupStoreCode && normalizePickupStore(pickupStoreCode).code !== String(pickupStoreCode).trim().toUpperCase()) {
    return res.status(400).json({ message: "The selected showroom or warehouse is not available for pickup." });
  }

  const idempotencyKey = String(req.get("Idempotency-Key") || bodyIdempotencyKey || "").trim();
  if (idempotencyKey.length > 128) {
    return res.status(400).json({ message: "Idempotency key must be 128 characters or fewer." });
  }

  const db = readDb();
  const corporateOrder = normalizeCorporateOrderDetails(rawCorporateDetails);
  if (!corporateOrder.ok) {
    return res.status(corporateOrder.status || 400).json({ message: corporateOrder.message });
  }
  if (!Array.isArray(db.corporateInvoices)) db.corporateInvoices = [];
  if ((Number(rawExchangeDiscount || 0) > 0) || (Array.isArray(rawExchangeDetails) && rawExchangeDetails.length > 0)) {
    return res.status(400).json({
      message: "Client-supplied exchange discounts are not accepted. Provide server-issued exchange quote IDs."
    });
  }
  const rawQuoteIds = Array.isArray(rawExchangeQuoteIds)
    ? rawExchangeQuoteIds
    : [rawExchangeQuoteId || rawExchangeQuoteIds];
  const exchangeQuoteIds = rawQuoteIds.map((quoteId) => String(quoteId || "").trim()).filter(Boolean);
  if (new Set(exchangeQuoteIds).size !== exchangeQuoteIds.length) {
    return res.status(400).json({ message: "An exchange quote can only be used once per order." });
  }

  const giftCardPurchase = normalizeGiftCardPurchaseItems(items, paymentMethod);
  if (!giftCardPurchase.ok) {
    return res.status(giftCardPurchase.status || 400).json({ message: giftCardPurchase.message });
  }
  const normalizedGiftCardClaimCode = String(giftCardClaimCode || "").trim();
  const shouldUseWalletBalance = useWalletBalance === true || String(paymentMethod || "").trim().toLowerCase() === "wallet";
  if (giftCardPurchase.containsGiftCard && normalizedGiftCardClaimCode) {
    return res.status(400).json({ message: "Gift card purchases cannot be paid with another gift card." });
  }
  const orderItems = giftCardPurchase.items;
  const requestedCoins = Number(
    (req.body && (req.body.coinsToRedeem ?? req.body.redeemCoins ?? req.body.coinsApplied ?? req.body.electromartCoinsToRedeem)) || 0
  );
  const requestFingerprint = buildOrderRequestFingerprint({
    items: orderItems,
    shippingAddress: effectiveShippingAddress,
    paymentMethod,
    couponCode,
    deliverySlot,
    expectedSubtotal,
    exchangeQuoteIds,
    giftCardClaimCode: normalizedGiftCardClaimCode,
    useWalletBalance: shouldUseWalletBalance,
    corporateDetails: corporateOrder.details,
    fulfillment,
    pickupStoreCode: pickupStore ? pickupStore.code : "",
    deliverySpeed,
    coinsToRedeem: requestedCoins
  });
  if (idempotencyKey) {
    const existingOrder = (Array.isArray(db.orders) ? db.orders : []).find((item) =>
      item.userId === req.user.id && item.idempotencyKey === idempotencyKey
    );
    if (existingOrder) {
      if (existingOrder.idempotencyFingerprint !== requestFingerprint) {
        return res.status(409).json({ message: "Idempotency key was already used for a different order." });
      }
      return res.status(200).json({
        ...withOrderAfterSales(db, existingOrder),
        notification: { skipped: true, reason: "idempotent-replay" },
        idempotentReplay: true
      });
    }
  }

  const storeSettings = getStoreSettings(db);
  const normalizedPaymentMethod = String(paymentMethod || "cod").trim().toLowerCase();
  const hasPriorOrder = (Array.isArray(db.orders) ? db.orders : [])
    .some((entry) => entry && entry.userId === req.user.id);
  const firstOrder = !hasPriorOrder;
  const pricing = buildOrderPricing(orderItems, [...db.products, ...giftCardPurchase.products], {
    couponCode,
    expressFee,
    coupons: resolveCouponList(db),
    paymentMethod: normalizedPaymentMethod,
    firstOrder,
    stackingEnabled: storeSettings.stackingEnabled !== false
  });
  if (!pricing.ok) {
    return res.status(pricing.status || 400).json({
      ...(pricing.code ? { code: pricing.code } : {}),
      ...(pricing.reason ? { reason: pricing.reason } : {}),
      message: pricing.message || "Unable to create order."
    });
  }
  const couponIntegrity = assertCouponIntegrity({ body: req.body || {}, pricing });
  if (!couponIntegrity.ok) {
    logInfo("order_coupon_rejected", {
      userId: req.user.id,
      clientCode: couponIntegrity.clientCode,
      serverCode: couponIntegrity.serverCode
    }, {
      requestId: req.requestId
    });
    return res.status(400).json({
      code: couponIntegrity.code,
      message: couponIntegrity.message
    });
  }
  // Phase 85: loyalty redemption is re-priced on the server before comparing
  // any client-supplied amounts. Invalid/tampered points or discount claims
  // fail as PRICE_TAMPER_DETECTED; valid requests are checked against the
  // append-only ledger and the 20% subtotal cap.
  const loyaltyIntegrity = assertLoyaltyRedemptionIntegrity({ body: req.body || {} });
  if (!loyaltyIntegrity.ok) {
    logInfo("order_loyalty_tamper_rejected", {
      userId: req.user.id,
      mismatches: loyaltyIntegrity.mismatches
    }, {
      requestId: req.requestId
    });
    return res.status(400).json({
      code: loyaltyIntegrity.code,
      message: loyaltyIntegrity.message,
      mismatches: loyaltyIntegrity.mismatches
    });
  }
  let loyaltyRedemption = { ok: true, points: 0, discount: 0 };
  if (loyaltyIntegrity.points > 0) {
    loyaltyRedemption = authorizeLoyaltyRedemption(db, {
      userId: req.user.id,
      points: loyaltyIntegrity.points,
      subtotal: pricing.subtotal
    });
    if (!loyaltyRedemption.ok) {
      return res.status(loyaltyRedemption.status || 400).json({
        code: loyaltyRedemption.code,
        message: loyaltyRedemption.message,
        ...(loyaltyRedemption.balance !== undefined ? { balance: loyaltyRedemption.balance } : {}),
        ...(loyaltyRedemption.shortfall !== undefined ? { shortfall: loyaltyRedemption.shortfall } : {}),
        ...(loyaltyRedemption.maxRedeemablePoints !== undefined
          ? { maxRedeemablePoints: loyaltyRedemption.maxRedeemablePoints }
          : {})
      });
    }
    pricing.loyaltyPoints = loyaltyRedemption.points;
    pricing.loyaltyDiscount = loyaltyRedemption.discount;
    pricing.total = Math.max(
      0,
      Math.round((Number(pricing.total || 0) - Number(loyaltyRedemption.discount || 0)) * 100) / 100
    );
  }
  // Phase 99: ElectroMart Coins redemption (1 Coin = Rs 1, 10% subtotal cap)
  // is validated against the append-only Coins ledger after loyalty points.
  const coinsIntegrity = assertCoinRedemptionIntegrity({ body: req.body || {} });
  if (!coinsIntegrity.ok) {
    logInfo("order_coins_tamper_rejected", {
      userId: req.user.id,
      mismatches: coinsIntegrity.mismatches
    }, {
      requestId: req.requestId
    });
    return res.status(400).json({
      code: coinsIntegrity.code,
      message: coinsIntegrity.message,
      mismatches: coinsIntegrity.mismatches
    });
  }
  let coinRedemption = { ok: true, coins: 0, discount: 0 };
  if (coinsIntegrity.coins > 0) {
    coinRedemption = authorizeCoinRedemption(db, {
      userId: req.user.id,
      coins: coinsIntegrity.coins,
      subtotal: pricing.subtotal
    });
    if (!coinRedemption.ok) {
      return res.status(coinRedemption.status || 400).json({
        code: coinRedemption.code,
        message: coinRedemption.message,
        ...(coinRedemption.balance !== undefined ? { balance: coinRedemption.balance } : {}),
        ...(coinRedemption.shortfall !== undefined ? { shortfall: coinRedemption.shortfall } : {}),
        ...(coinRedemption.maxRedeemableCoins !== undefined
          ? { maxRedeemableCoins: coinRedemption.maxRedeemableCoins }
          : {})
      });
    }
    pricing.coinsRedeemed = coinRedemption.coins;
    pricing.coinsDiscount = coinRedemption.discount;
    pricing.total = Math.max(
      0,
      Math.round((Number(pricing.total || 0) - Number(coinRedemption.discount || 0)) * 100) / 100
    );
  }
  const priceIntegrity = assertServerPricedOrder({ body: req.body || {}, pricing });
  if (!priceIntegrity.ok) {
    logInfo("order_price_tamper_rejected", {
      userId: req.user.id,
      mismatches: priceIntegrity.mismatches
    }, {
      requestId: req.requestId
    });
    return res.status(400).json({
      code: priceIntegrity.code,
      message: priceIntegrity.message,
      mismatches: priceIntegrity.mismatches
    });
  }
  pricing.items.forEach((pricedItem, index) => {
    if (String(orderItems[index] && orderItems[index].productId || "").startsWith("EM-GC-")) {
      pricedItem.isGiftCard = true;
      pricedItem.giftCard = orderItems[index].giftCard;
    }
  });
  if (expectedSubtotal !== undefined && expectedSubtotal !== null) {
    const parsedExpectedSubtotal = Number(expectedSubtotal);
    if (!Number.isFinite(parsedExpectedSubtotal) || parsedExpectedSubtotal < 0) {
      return res.status(400).json({ message: "Expected cart subtotal must be a non-negative number." });
    }
    if (Math.abs(parsedExpectedSubtotal - pricing.subtotal) > 0.01) {
      return res.status(409).json({
        code: "CART_CHANGED",
        message: "Your cart prices have changed. Review the updated subtotal before placing your order."
      });
    }
  }

  if (normalizedPaymentMethod === "cod") {
    if (storeSettings.codEnabled === false) {
      return res.status(403).json({
        code: "COD_NOT_AVAILABLE",
        message: "Cash on Delivery is disabled for this store right now.",
        codDisabled: true,
        reasons: ["store-settings-cod-disabled"]
      });
    }
    if (storeSettings.codMaxAmount > 0 && pricing.total > storeSettings.codMaxAmount) {
      return res.status(403).json({
        code: "COD_NOT_AVAILABLE",
        message: `Cash on Delivery is available only for orders up to Rs ${Number(storeSettings.codMaxAmount).toFixed(2)}. Choose a prepaid payment method to continue.`,
        codDisabled: true,
        codMaxAmount: storeSettings.codMaxAmount,
        reasons: ["store-settings-cod-limit"]
      });
    }
  }

  const guardrails = evaluateOrderGuardrails(db, req.user.id, {
    orderTotal: pricing.total,
    paymentMethod: normalizedPaymentMethod
  });
  if (guardrails.codBlocked) {
    return res.status(403).json({
      code: "COD_NOT_AVAILABLE",
      message: guardrails.codBlockedReason,
      trustScore: guardrails.profile.score,
      codDisabled: true,
      reasons: guardrails.reasons
    });
  }

  let orderOtpVerification = null;
  if (guardrails.requiresOrderOtp) {
    const challengeId = String(orderOtpChallengeId || "").trim();
    const code = String(orderOtpCode || "").trim();
    if (!challengeId || !code) {
      return res.status(428).json({
        code: "ORDER_OTP_REQUIRED",
        message: "A 6-digit order confirmation OTP is required for Cash on Delivery, high-value or new/low-trust orders.",
        requiresOrderOtp: true,
        reasons: guardrails.reasons,
        trustScore: guardrails.profile.score,
        orderTotal: pricing.total
      });
    }
    orderOtpVerification = verifyTransactionOtp(db, {
      purpose: "order",
      challengeId,
      code,
      orderId: ""
    });
    recordTransactionOtpAttempt(db, {
      purpose: "order",
      userId: req.user.id,
      challengeId,
      channel: otpChannel || "whatsapp",
      outcome: orderOtpVerification.ok ? "verified" : "rejected",
      message: orderOtpVerification.ok ? "" : orderOtpVerification.message
    });
    if (!orderOtpVerification.ok) {
      writeDb(db);
      return res.status(orderOtpVerification.status || 400).json({
        code: "ORDER_OTP_INVALID",
        message: orderOtpVerification.message,
        attemptsRemaining: orderOtpVerification.attemptsRemaining
      });
    }
    if (orderOtpVerification.challenge && String(orderOtpVerification.challenge.userId || "") !== String(req.user.id)) {
      writeDb(db);
      return res.status(403).json({ code: "ORDER_OTP_MISMATCH", message: "This order OTP belongs to a different account." });
    }
  }

  const orderProductIds = new Set(orderItems.map((item) => String(item && item.productId || "").trim()));
  const availableQuotes = Array.isArray(db.exchangeQuotes) ? db.exchangeQuotes : [];
  const exchangeQuotes = [];
  for (const quoteId of exchangeQuoteIds) {
    const quote = availableQuotes.find((entry) => String(entry && entry.id || "") === quoteId);
    if (!quote) {
      return res.status(404).json({ message: "Exchange quote not found or expired. Request a new quote." });
    }
    if (quote.userId !== req.user.id) {
      return res.status(403).json({ message: "This exchange quote belongs to another account." });
    }
    if (quote.status !== "PENDING" || !Number.isFinite(Date.parse(quote.expiresAt)) || Date.parse(quote.expiresAt) <= Date.now()) {
      return res.status(409).json({ message: "This exchange quote is no longer available. Request a new quote." });
    }
    if (!orderProductIds.has(String(quote.targetProductId || ""))) {
      return res.status(400).json({ message: "The product linked to this exchange quote must be in the order." });
    }
    const targetLine = pricing.items.find((item) => String(item.productId) === String(quote.targetProductId));
    if (!targetLine || Number(quote.discountAmount || 0) > Number(targetLine.lineTotal || 0)) {
      return res.status(409).json({ message: "The exchange quote exceeds the current target item price. Request a new quote." });
    }
    if (exchangeQuotes.some((entry) => String(entry.targetProductId) === String(quote.targetProductId))) {
      return res.status(400).json({ message: "Only one exchange quote may be applied to each order item." });
    }
    exchangeQuotes.push(quote);
  }

  const rawExchangeImeiByQuote = req.body && req.body.exchangeImeiByQuote && typeof req.body.exchangeImeiByQuote === "object"
    ? req.body.exchangeImeiByQuote
    : {};
  if (Object.keys(rawExchangeImeiByQuote).some((quoteId) => !exchangeQuoteIds.includes(quoteId))) {
    return res.status(400).json({ message: "IMEI values may only be provided for exchange quotes in this order." });
  }
  const encryptedImeiByQuote = {};
  for (const quote of exchangeQuotes) {
    const imei = String(rawExchangeImeiByQuote[quote.id] || "").trim();
    const validImei = quote.category === "smartphones"
      ? /^\d{15}$/.test(imei)
      : /^[A-Za-z0-9]{6,18}$/.test(imei);
    if (!validImei) {
      return res.status(400).json({ message: "Enter a valid device IMEI or serial number for each exchange quote." });
    }
    try {
      encryptedImeiByQuote[quote.id] = encryptPiiValue(imei);
    } catch (error) {
      return res.status(503).json({ message: "Secure exchange identifier storage is not configured." });
    }
  }

  const createdAt = new Date().toISOString();
  const effectiveExchangeDiscount = exchangeQuotes.reduce((sum, quote) => sum + Number(quote.discountAmount || 0), 0);
  const orderId = randomUUID();
  // Phase 132: freeze the canonical paise-precise pricing snapshot at order
  // creation. It becomes the single source of truth for invoices, credit notes
  // and reconciliation; declared order totals are written from it so a fresh
  // order can never drift from its own snapshot.
  const pricingSnapshot = buildOrderPricingSnapshot({
    id: orderId,
    createdAt,
    items: pricing.items,
    shippingAddress: effectiveShippingAddress,
    shipping: pricing.shipping,
    expressDeliveryFee: expressFee,
    discount: pricing.discount,
    couponDiscount: pricing.couponDiscount,
    shippingCouponDiscount: pricing.shippingCouponDiscount,
    couponCode: pricing.couponCode,
    couponCodes: pricing.couponCodes,
    loyaltyDiscount: Number(loyaltyRedemption.discount || 0),
    coinsDiscount: Number(coinRedemption.discount || 0),
    exchangeDiscount: effectiveExchangeDiscount,
    buyerGstin: corporateOrder.details && corporateOrder.details.gstin ? corporateOrder.details.gstin : ""
  }, {
    products: [...db.products, ...giftCardPurchase.products],
    createdAt
  });
  const settledTotals = pricingSnapshot.totals;
  const settledDiscounts = pricingSnapshot.discounts;
  const settledShipping = pricingSnapshot.shipping;
  const finalOrderTotal = fromPaise(settledTotals.grandTotalPaise);
  const exchangeDetails = exchangeQuotes.map((quote) => ({
    targetProductId: String(quote.targetProductId),
    targetProductName: pricing.items.find((item) => String(item.productId) === String(quote.targetProductId))?.name || "",
    exchangeDeviceName: String(quote.modelName || "Device"),
    category: String(quote.category || ""),
    brand: String(quote.brand || ""),
    discountAmount: Number(quote.discountAmount),
    quoteId: String(quote.id),
    imeiEncrypted: encryptedImeiByQuote[quote.id],
    status: "pending_pickup"
  }));
  const effectiveReservationUntil = buildReservationUntil(paymentMethod, reservationUntil, createdAt);
  const issuedGiftCards = [];
  let encryptedShippingAddress;
  try {
    encryptedShippingAddress = encryptPiiValue(effectiveShippingAddress);
  } catch (error) {
    logError("order_shipping_address_encryption_failed", {
      message: error && error.message ? error.message : String(error)
    }, {
      requestId: req.requestId
    });
    return res.status(503).json({
      message: "Secure address storage is not configured. Please contact support."
    });
  }
  const order = {
    id: orderId,
    userId: req.user.id,
    items: pricing.items,
    shippingAddress: encryptedShippingAddress,
    paymentMethod,
    couponCode: pricing.couponCode,
    couponCodes: pricing.couponCodes,
    discount: fromPaise(settledDiscounts.couponPaise + settledDiscounts.shippingCouponPaise),
    couponDiscount: fromPaise(settledDiscounts.couponPaise),
    shippingCouponDiscount: fromPaise(settledDiscounts.shippingCouponPaise),
    loyaltyPointsRedeemed: Number(loyaltyRedemption.points || 0),
    loyaltyDiscount: fromPaise(settledDiscounts.loyaltyPaise),
    coinsRedeemed: Number(coinRedemption.coins || 0),
    coinsDiscount: fromPaise(settledDiscounts.coinsPaise),
    deliverySlot,
    reservationUntil: effectiveReservationUntil,
    paymentStatus: "pending",
    status: "processing",
    subtotal: fromPaise(settledTotals.subtotalPaise),
    shipping: fromPaise(settledShipping.grossPaise),
    tax: fromPaise(settledTotals.gstPaise),
    total: finalOrderTotal,
    pricingSnapshot,
    exchangeDiscount: fromPaise(settledDiscounts.exchangePaise),
    exchangeDetails: exchangeDetails.length > 0 ? exchangeDetails : null,
    ...(corporateOrder.details ? { corporateDetails: corporateOrder.details } : {}),
    ...(corporateOrder.details && corporateOrder.details.requestBulkInvoice
      ? { bulkInvoiceRequestId: randomUUID() }
      : {}),
    paymentBreakdown: {
      giftCardAmount: 0,
      walletAmount: 0,
      amountDue: finalOrderTotal,
      settlementStatus: "none"
    },
    ...(idempotencyKey ? { idempotencyKey, idempotencyFingerprint: requestFingerprint } : {}),
    fulfillment,
    deliverySpeed,
    expressDeliveryFee: expressFee,
    ...(pickupStore ? {
      pickup: {
        ...buildPickupQuote({ total: finalOrderTotal }, { storeCode: pickupStore.code, orderTotal: finalOrderTotal }),
        holdUntil: buildHoldUntil(createdAt)
      },
      pickupStoreCode: pickupStore.code,
      pickupStoreName: pickupStore.name,
      pickupHoldUntil: buildHoldUntil(createdAt),
      pickupGovtIdRequired: finalOrderTotal >= 10000
    } : {}),
    ...(orderOtpVerification ? {
      orderOtpVerifiedAt: orderOtpVerification.verifiedAt,
      orderOtpChannel: String(orderOtpVerification.challenge && orderOtpVerification.challenge.channel || otpChannel || "")
    } : {}),
    trustScoreAtOrder: guardrails.profile.score,
    createdAt
  };
  lockOrderSerialNumbers(order, { at: createdAt });
  order.statusHistory = appendOrderStatusEvent(order, "processing", createdAt);

  const inventory = reserveInventoryForOrder(db, order, { at: createdAt });
  if (!inventory.ok) {
    // Phase 83: the whole order POST runs inside the global write lock, so this
    // aggregated stock check is atomic — the second buyer of the last unit gets
    // 409 OUT_OF_STOCK instead of silently overselling the catalogue.
    return res.status(inventory.status || 409).json({
      ...(inventory.code ? { code: inventory.code } : {}),
      message: inventory.message || "Unable to reserve inventory for this order."
    });
  }

  const paymentSources = reserveOrderPaymentSources(db, {
    orderId: order.id,
    userId: req.user.id,
    claimCode: normalizedGiftCardClaimCode,
    orderTotal: finalOrderTotal,
    useWalletBalance: shouldUseWalletBalance,
    expiresAt: effectiveReservationUntil,
    at: createdAt
  });
  if (!paymentSources.ok) {
    releaseInventoryForOrder(db, order, { reason: "payment-source-invalid", at: createdAt });
    return res.status(paymentSources.status || 400).json({ message: paymentSources.message || "Unable to apply payment sources." });
  }
  if (String(paymentMethod || "").trim().toLowerCase() === "wallet" && paymentSources.amountDue > 0) {
    releaseOrderPaymentSources(db, order.id, createdAt);
    releaseInventoryForOrder(db, order, { reason: "wallet-balance-insufficient", at: createdAt });
    return res.status(402).json({
      code: "WALLET_INSUFFICIENT",
      message: "Your ElectroMart Pay balance does not cover the remaining order amount. Choose another payment method or apply more gift card balance."
    });
  }

  order.paymentBreakdown = {
    giftCardAmount: Number(paymentSources.giftCardAmount || 0),
    walletAmount: Number(paymentSources.walletAmount || 0),
    amountDue: Number(paymentSources.amountDue || 0),
    settlementStatus: paymentSources.reservationId ? "reserved" : "none",
    ...(paymentSources.walletBalanceRemaining !== null && paymentSources.walletBalanceRemaining !== undefined
      ? { walletBalanceRemaining: Number(paymentSources.walletBalanceRemaining) }
      : {})
  };
  if (paymentSources.amountDue === 0) {
    const finalized = finalizeOrderPaymentSources(db, order.id, createdAt);
    if (!finalized.ok) {
      releaseOrderPaymentSources(db, order.id, createdAt);
      releaseInventoryForOrder(db, order, { reason: "payment-source-finalization-failed", at: createdAt });
      return res.status(finalized.status || 409).json({ message: finalized.message || "Unable to finalize checkout payment sources." });
    }
    order.paymentStatus = "paid";
    order.paymentBreakdown.settlementStatus = paymentSources.reservationId ? "captured" : "none";
    issuedGiftCards.push(...issueGiftCardsForOrder(db, order, { at: createdAt }));
  } else if (String(paymentMethod || "").trim().toLowerCase() === "cod") {
    order.paymentStatus = "authorized";
    if (paymentSources.reservationId) {
      const finalized = finalizeOrderPaymentSources(db, order.id, createdAt);
      if (!finalized.ok) {
        releaseOrderPaymentSources(db, order.id, createdAt);
        releaseInventoryForOrder(db, order, { reason: "payment-source-finalization-failed", at: createdAt });
        return res.status(finalized.status || 409).json({ message: finalized.message || "Unable to finalize checkout payment sources." });
      }
      order.paymentBreakdown.settlementStatus = "captured";
    }
  }

  exchangeQuotes.forEach((quote) => {
    quote.status = "USED";
    quote.usedAt = createdAt;
    quote.orderId = order.id;
  });
  if (order.bulkInvoiceRequestId) {
    db.corporateInvoices.push({
      id: order.bulkInvoiceRequestId,
      orderId: order.id,
      userId: req.user.id,
      companyName: corporateOrder.details.companyName,
      poNumber: corporateOrder.details.poNumber,
      gstin: corporateOrder.details.gstin,
      billingAddress: corporateOrder.details.billingAddress,
      gstinVerificationStatus: corporateOrder.details.gstinVerificationStatus,
      ...(corporateOrder.details.creditTerms ? { creditTerms: corporateOrder.details.creditTerms } : {}),
      status: "requested",
      requestedAt: createdAt
    });
  }
  db.orders.push(order);
  markCartRecoveredForOrder(db, req.user.id, order, { source: "order-route" });
  // Phase 121: qualify any pending referral attribution for this order. The
  // helper is idempotent and capped, and must never block order creation.
  let referralQualification = null;
  try {
    referralQualification = qualifyReferralForOrder(db, order, {
      now: order.createdAt || createdAt
    });
  } catch (error) {
    referralQualification = null;
  }
  // Phase 85: deduct redeemed points atomically under the order write lock
  // (all validations above used this same ledger snapshot). A duplicate call
  // for the same orderId is refused/no-op, so points can never double-spend.
  let loyaltyLedgerEntry = null;
  if (Number(loyaltyRedemption.points || 0) > 0) {
    const loyaltyDebit = redeemLoyaltyPointsForOrder(db, {
      userId: req.user.id,
      orderId: order.id,
      points: loyaltyRedemption.points,
      subtotal: pricing.subtotal,
      at: createdAt
    });
    if (!loyaltyDebit.ok) {
      return res.status(loyaltyDebit.status || 400).json({
        code: loyaltyDebit.code || "INSUFFICIENT_LOYALTY_POINTS",
        message: loyaltyDebit.message || "Unable to redeem loyalty points for this order."
      });
    }
    loyaltyLedgerEntry = loyaltyDebit.entry || null;
    order.loyaltyBalanceAfter = Number(loyaltyDebit.balanceAfter || 0);
  }
  // Phase 99: deduct redeemed ElectroMart Coins atomically from the Coins ledger.
  let coinLedgerEntry = null;
  if (Number(coinRedemption.coins || 0) > 0) {
    const coinDebit = redeemCoinsForOrder(db, {
      userId: req.user.id,
      orderId: order.id,
      coins: coinRedemption.coins,
      subtotal: pricing.subtotal,
      at: createdAt
    });
    if (!coinDebit.ok) {
      return res.status(coinDebit.status || 400).json({
        code: coinDebit.code || "INSUFFICIENT_COINS",
        message: coinDebit.message || "Unable to redeem ElectroMart Coins for this order."
      });
    }
    coinLedgerEntry = coinDebit.entry || null;
    order.coinsBalanceAfter = Number(coinDebit.balanceAfter || 0);
  }
  // Phase 82: only a persisted order redeems a promo code.
  const couponConsumption = pricing.couponCode
    ? consumeCouponUsage(db, pricing.couponCode, { orderId: order.id, at: createdAt })
    : null;
  let pickupOtpDelivery = null;
  if (pickupStore) {
    const dbUser = (db.users || []).find((item) => item && item.id === req.user.id) || req.user;
    const preferredChannel = String(otpChannel || "").trim().toLowerCase() || "whatsapp";
    const pickupChannel = preferredChannel === "email"
      ? "email"
      : (dbUser && dbUser.mobile ? preferredChannel : "email");
    pickupOtpDelivery = await requestTransactionOtp(db, {
      purpose: "pickup",
      order,
      user: dbUser,
      channel: pickupChannel
    });
    if (pickupOtpDelivery && pickupOtpDelivery.ok) {
      order.pickupOtpChallengeId = pickupOtpDelivery.challengeId;
      order.pickupOtpChannel = pickupChannel;
      order.pickupOtpSentAt = new Date().toISOString();
    }
  }
  const notification = order.paymentStatus !== "paid" && isOnlinePaymentMethod(paymentMethod)
    ? { skipped: true, reason: "awaiting-payment-confirmation" }
    : await dispatchOrderStatusNotification(db, order, {
      eventKey: "ordered",
      triggeredBy: "order-create",
      triggeredFrom: "checkout"
    });
  persistOrderRouteMutation(db, [
    "orders",
    ...(order.bulkInvoiceRequestId ? ["corporateInvoices"] : []),
    "products",
    "orderNotifications",
    ...(exchangeQuotes.length ? ["exchangeQuotes"] : []),
    ...(pickupOtpDelivery ? ["orderOtpChallenges"] : []),
    ...(couponConsumption && couponConsumption.ok ? ["coupons"] : []),
    ...(loyaltyLedgerEntry ? ["loyaltyLedger"] : []),
    ...(coinLedgerEntry ? ["coinsLedger"] : []),
    ...(referralQualification && referralQualification.mutated
      ? ["users", "coinsLedger", "referralAttributions", "referralPayouts", "referralProfiles", "referralEvents"]
      : []),
    ...(paymentSources.reservationId ? ["users", "giftCards", "giftCardRedemptions", "paymentSourceReservations"] : [])
  ]);
  logInfo("order_created", {
    orderId: order.id,
    userId: req.user.id,
    paymentMethod: String(order.paymentMethod || "").trim().toLowerCase(),
    total: Number(order.total || 0),
    notificationSkipped: notification && notification.skipped === true
  }, {
    requestId: req.requestId
  });
  return res.status(201).json({
    ...withOrderAfterSales(db, order),
    ...(issuedGiftCards.length ? { giftCards: issuedGiftCards } : {}),
    ...(pickupStore ? {
      pickup: {
        ...order.pickup,
        otpChallengeId: order.pickupOtpChallengeId || "",
        otpChannel: order.pickupOtpChannel || "",
        otpDestinationMasked: pickupOtpDelivery && pickupOtpDelivery.challenge
          ? pickupOtpDelivery.challenge.destinationMasked
          : "",
        otpPreview: pickupOtpDelivery ? pickupOtpDelivery.otpPreview : undefined,
        otpSent: Boolean(pickupOtpDelivery && pickupOtpDelivery.ok),
        otpMessage: pickupOtpDelivery ? pickupOtpDelivery.message : ""
      }
    } : {}),
    trustScore: guardrails.profile,
    notification
  });
});

router.get("/my", requireAuth, (req, res) => {
  const db = readDb();
  const orderSource = isSqliteOrderPaymentQueriesEnabled()
    ? listSqliteOrders({ userId: req.user.id })
    : db.orders;
  const orders = orderSource
    .filter((order) => order.userId === req.user.id)
    .map((order) => withOrderAfterSales(db, order));
  return res.json({ count: orders.length, orders });
});

router.get("/notifications", requireAuth, (req, res) => {
  const db = readDb();
  const notifications = listOrderNotificationsForUser(db, req.user, Number(req.query.limit || 50));
  const counts = notifications.reduce((accumulator, item) => {
    const key = String(item.status || "queued");
    accumulator[key] = (accumulator[key] || 0) + 1;
    return accumulator;
  }, {});
  return res.json({
    count: notifications.length,
    counts,
    notifications
  });
});

router.get("/coupons", (req, res) => {
  const db = readDb();
  const coupons = listEnginePublicCoupons(db);
  return res.json({
    ok: true,
    count: coupons.length,
    coupons
  });
});

router.post("/coupons/validate", (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const code = String(body.code || "").trim();
  const subtotal = Number(body.subtotal || 0);
  const shipping = Number(body.shipping !== undefined ? body.shipping : 19);
  const result = validateCouponForCart(readDb(), {
    code,
    subtotal,
    shipping,
    paymentMethod: body.paymentMethod,
    categories: body.categories,
    brands: body.brands,
    productIds: body.productIds,
    firstOrder: body.firstOrder === true,
    stackingEnabled: body.stackingEnabled !== false
  });
  return res.status(result.status || (result.valid ? 200 : 400)).json({
    ok: result.valid,
    valid: result.valid,
    ...(result.valid ? { couponCode: result.code } : { errorCode: result.errorCode }),
    code: result.code,
    amount: result.amount,
    discount: result.discount,
    reason: result.reason,
    coupon: result.coupon,
    message: result.message
  });
});

router.get("/pickup/stores", (req, res) => {
  return res.json({
    ok: true,
    holdHours: 48,
    highValueIdThreshold: 10000,
    stores: listPickupStores()
  });
});

router.get("/trust-profile", requireAuth, (req, res) => {
  const db = readDb();
  return res.json(getTrustProfile(db, req.user.id));
});

router.post("/otp/request", requireAuth, piiEncryption, async (req, res) => {
  const db = readDb();
  const user = (db.users || []).find((item) => item && item.id === req.user.id) || null;
  if (!user) {
    return res.status(404).json({ message: "Account not found." });
  }
  const purpose = String((req.body && req.body.purpose) || "order").trim().toLowerCase();
  const channel = String((req.body && req.body.channel) || "whatsapp").trim().toLowerCase();
  const orderId = String((req.body && req.body.orderId) || "").trim();
  let order = null;

  if (purpose === "order") {
    order = {
      id: "",
      total: Number((req.body && req.body.orderTotal) || 0),
      paymentMethod: String((req.body && req.body.paymentMethod) || "cod")
    };
  } else {
    order = (db.orders || []).find((item) => item && item.id === orderId) || null;
    if (!order) {
      return res.status(404).json({ message: "Order not found." });
    }
    if (!canAccessOrderResource(req.user, order)) {
      return sendForbiddenResource(res);
    }
  }

  const result = await requestTransactionOtp(db, { purpose, order, user, channel });
  writeDb(db);
  if (!result.ok) {
    return res.status(result.status || 400).json({
      message: result.message,
      resendAvailableAt: result.resendAvailableAt || null,
      retryAfterSeconds: result.retryAfterSeconds || null,
      lockedUntil: result.lockedUntil || null
    });
  }
  return res.json({
    ok: true,
    purpose: result.purpose,
    challengeId: result.challengeId,
    channel: result.channel || channel,
    channelLabel: channel === "whatsapp" ? "WhatsApp" : channel === "sms" ? "SMS" : "Email",
    destinationMasked: result.challenge ? result.challenge.destinationMasked : "",
    expiresAt: result.expiresAt || "",
    resendAvailableAt: result.resendAvailableAt || "",
    otpPreview: result.otpPreview,
    message: result.message
  });
});

router.post("/:id/cancel/otp", requireAuth, piiEncryption, async (req, res) => {
  const db = readDb();
  const order = (db.orders || []).find((item) => item && item.id === req.params.id);
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }
  if (!canAccessOrderResource(req.user, order)) {
    return sendForbiddenResource(res);
  }
  if (order.status === "delivered") {
    return res.status(400).json({ message: "Delivered orders cannot be cancelled" });
  }
  if (order.status === "cancelled") {
    return res.status(409).json({ message: "Order is already cancelled." });
  }
  const user = (db.users || []).find((item) => item && item.id === order.userId) || null;
  const profile = getTrustProfile(db, order.userId);
  const postDispatch = ["shipped", "out_for_delivery", "in_transit"].includes(String(order.status || "").toLowerCase());
  const result = await requestTransactionOtp(db, {
    purpose: "cancel",
    order,
    user,
    channel: String((req.body && req.body.channel) || "whatsapp")
  });
  writeDb(db);
  if (!result.ok) {
    return res.status(result.status || 400).json({
      message: result.message,
      resendAvailableAt: result.resendAvailableAt || null
    });
  }
  return res.json({
    ok: true,
    challengeId: result.challengeId,
    destinationMasked: result.challenge ? result.challenge.destinationMasked : "",
    expiresAt: result.expiresAt || "",
    resendAvailableAt: result.resendAvailableAt || "",
    otpPreview: result.otpPreview,
    requiresOtp: postDispatch || profile.score < 40,
    postDispatch,
    trustScore: profile.score,
    message: result.message
  });
});

router.post("/:id/return/otp", requireAuth, piiEncryption, async (req, res) => {
  const db = readDb();
  const order = (db.orders || []).find((item) => item && item.id === req.params.id);
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }
  if (!canAccessOrderResource(req.user, order)) {
    return sendForbiddenResource(res);
  }
  const user = (db.users || []).find((item) => item && item.id === order.userId) || null;
  const result = await requestTransactionOtp(db, {
    purpose: "return",
    order,
    user,
    channel: String((req.body && req.body.channel) || "whatsapp")
  });
  writeDb(db);
  if (!result.ok) {
    return res.status(result.status || 400).json({
      message: result.message,
      resendAvailableAt: result.resendAvailableAt || null
    });
  }
  return res.json({
    ok: true,
    challengeId: result.challengeId,
    destinationMasked: result.challenge ? result.challenge.destinationMasked : "",
    expiresAt: result.expiresAt || "",
    resendAvailableAt: result.resendAvailableAt || "",
    otpPreview: result.otpPreview,
    serialNumbers: Array.isArray(order.serialNumbers) ? order.serialNumbers : [],
    message: result.message
  });
});

router.get("/:id", requireAuth, (req, res) => {
  const db = readDb();
  const order = isSqliteOrderPaymentQueriesEnabled()
    ? getSqliteOrderById(req.params.id)
    : db.orders.find((item) => item.id === req.params.id);
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }
  if (!canAccessOrderResource(req.user, order)) {
    return sendForbiddenResource(res);
  }
  return res.json(withOrderAfterSales(db, order));
});

router.post("/:id/after-sales", requireAuth, piiEncryption, async (req, res) => {
  try {
    const committed = await withWriteLock(async () => {
      const currentDb = readDb();
      ensureAfterSalesCollections(currentDb);
      const order = currentDb.orders.find((item) => item.id === req.params.id);
      if (!order) {
        throw createHttpError(404, "Order not found");
      }
      if (!canAccessOrderResource(req.user, order)) {
        throw createHttpError(403, "You do not have permission to access this resource.", "FORBIDDEN_RESOURCE_ACCESS");
      }
      if (!canCustomerRequestAfterSalesForOrder(order)) {
        throw createHttpError(409, "This order is not eligible for a new return, refund, or exchange request.");
      }

      const requestedTypeRaw = String((req.body && req.body.type) || "").trim().toLowerCase();
      const requestedResolutionRaw = req.body && req.body.resolution;
      const hasExplicitResolution = requestedResolutionRaw !== undefined
        && requestedResolutionRaw !== null
        && String(requestedResolutionRaw).trim() !== "";
      const requestedResolution = hasExplicitResolution
        ? normalizeAfterSalesResolution(requestedResolutionRaw, requestedTypeRaw || "return")
        : normalizeAfterSalesResolution(undefined, requestedTypeRaw || "return");
      const requestedType = hasExplicitResolution
        ? typeForResolution(requestedResolution)
        : normalizeAfterSalesType(requestedTypeRaw || "return");
      const requestedReason = String((req.body && req.body.reason) || "other").trim().toLowerCase();
      const requestedRefundDestination = normalizeRefundDestination(
        req.body && (req.body.refundDestination || req.body.refundMethod),
        "wallet"
      );
      const requestedPickupSlot = req.body && req.body.pickupSlot !== undefined ? req.body.pickupSlot : "";
      const requestedPickupAddress = req.body && req.body.pickupAddress !== undefined && req.body.pickupAddress !== null
        ? req.body.pickupAddress
        : (order.shippingAddress || null);
      const returnLike = ["return", "refund", "exchange"].includes(requestedType);
      let returnVerdict = null;

      if (returnLike && req.user.role !== "admin") {
        const challengeId = String((req.body && (req.body.returnOtpChallengeId || req.body.returnOtpId)) || "").trim();
        const returnOtp = String((req.body && (req.body.returnOtpCode || req.body.returnOtp)) || "").trim();
        if (!challengeId || !returnOtp) {
          throw createHttpError(428, "A 6-digit return verification OTP is required before a return, refund or replacement request can be opened.");
        }
        const otpResult = verifyTransactionOtp(currentDb, {
          purpose: "return",
          challengeId,
          code: returnOtp,
          orderId: order.id
        });
        recordTransactionOtpAttempt(currentDb, {
          purpose: "return",
          orderId: order.id,
          userId: order.userId,
          challengeId,
          outcome: otpResult.ok ? "verified" : "rejected",
          message: otpResult.ok ? "" : otpResult.message
        });
        if (!otpResult.ok) {
          throw createHttpError(otpResult.status || 400, otpResult.message);
        }
        if (otpResult.challenge && String(otpResult.challenge.userId || "") !== String(order.userId)) {
          throw createHttpError(403, "This return OTP belongs to a different account.");
        }

        lockOrderSerialNumbers(order, { at: order.createdAt || new Date().toISOString() });
        returnVerdict = evaluateReturnRequest(currentDb, order, {
          type: requestedType,
          reason: requestedReason,
          serialNumber: req.body && (req.body.serialNumber || req.body.imei),
          sealIntact: req.body && req.body.sealIntact,
          opened: req.body && req.body.opened,
          tamperSealAccepted: Boolean(req.body && req.body.tamperSealAccepted)
        });
        if (!returnVerdict.ok) {
          throw createHttpError(returnVerdict.status || 400, returnVerdict.message);
        }
      }

      const user = currentDb.users.find((item) => item.id === order.userId) || null;
      const result = createAfterSalesCase(currentDb, order, {
        type: requestedType,
        resolution: requestedResolution,
        reason: requestedReason,
        refundDestination: requestedRefundDestination,
        pickupSlot: requestedPickupSlot,
        pickupAddress: requestedPickupAddress,
        requestedBy: req.user.role === "admin" ? "admin" : "customer",
        customerName: user && user.name ? user.name : req.user.name || "",
        customerEmail: user && user.email ? user.email : req.user.email || "",
        customerMobile: user && user.mobile ? user.mobile : "",
        note: req.body && req.body.note ? req.body.note : "",
        refundAmount: returnVerdict
          ? returnVerdict.refundAmount
          : req.body && req.body.refundAmount !== undefined
            ? req.body.refundAmount
            : order.total,
        currency: "INR"
      });

      if (!result.ok) {
        throw createHttpError(result.status || 400, result.message || "Unable to submit after-sales request.");
      }

      if (returnVerdict) {
        result.caseItem.serialNumber = returnVerdict.serial ? returnVerdict.serial.serialNumber : "";
        result.caseItem.serialVerified = true;
        result.caseItem.sealIntact = returnVerdict.sealIntact;
        result.caseItem.opened = returnVerdict.opened;
        result.caseItem.tamperSealAccepted = true;
        result.caseItem.restockingFeeRate = returnVerdict.feeRate;
        result.caseItem.restockingFee = returnVerdict.feeAmount;
        result.caseItem.refundAmount = returnVerdict.refundAmount;
        result.caseItem.refundMethod = returnVerdict.refundMethod;
        result.caseItem.refundMethodLabel = returnVerdict.refundMethodLabel;
        result.caseItem.warehouseQcStatus = "pending_serial_match";
        result.caseItem.duplicateClaimKey = `${order.id}:${returnVerdict.serial ? returnVerdict.serial.serialNumber : ""}`;
      }

      writeDb(currentDb);
      const caseView = buildAfterSalesCaseView(result.caseItem);
      return {
        status: result.status || 201,
        body: {
          message: returnVerdict
            ? returnVerdict.message
            : "Your after-sales request has been submitted.",
          rmaNumber: result.caseItem.rmaNumber,
          returnRules: returnVerdict,
          caseItem: caseView,
          order: withOrderAfterSales(currentDb, order)
        }
      };
    });

    return res.status(committed.status).json(committed.body);
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.message || "Unable to submit after-sales request.",
      ...(error.code === "FORBIDDEN_RESOURCE_ACCESS" ? { code: error.code } : {})
    });
  }
});

router.patch("/:id/cancel", requireAuth, piiEncryption, async (req, res) => {
  const db = readDb();
  const order = db.orders.find((item) => item.id === req.params.id);
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }
  if (!canAccessOrderResource(req.user, order)) {
    return sendForbiddenResource(res);
  }
  if (order.status === "delivered") {
    return res.status(400).json({ message: "Delivered orders cannot be cancelled" });
  }
  if (order.status === "cancelled") {
    return res.json({
      message: "Order is already cancelled.",
      ...withNormalizedOrderStatusHistory(order),
      notification: { skipped: true, reason: "already-cancelled" }
    });
  }

  const cancellationReason = String(
    (req.body && (req.body.reason || req.body.cancellationReason)) || ""
  ).trim();
  if (!cancellationReason) {
    return res.status(400).json({
      code: "CANCELLATION_REASON_REQUIRED",
      message: "Select or enter a cancellation reason before cancelling this order."
    });
  }

  const cancellationProfile = getTrustProfile(db, order.userId);
  const postDispatch = ["shipped", "out_for_delivery", "in_transit"].includes(String(order.status || "").toLowerCase());
  const cancelOtpRequired = postDispatch || cancellationProfile.score < 40 || cancellationProfile.codDisabled;
  let cancelOtpVerifiedAt = "";
  if (cancelOtpRequired && req.user.role !== "admin") {
    const challengeId = String(
      (req.body && (req.body.cancelOtpChallengeId || req.body.cancellationOtpChallengeId)) || ""
    ).trim();
    const cancelOtp = String(
      (req.body && (req.body.cancelOtpCode || req.body.cancellationOtp)) || ""
    ).trim();
    if (!challengeId || !cancelOtp) {
      return res.status(428).json({
        code: "CANCEL_OTP_REQUIRED",
        message: "A 6-digit cancellation OTP is required for post-dispatch or flagged accounts.",
        requiresCancelOtp: true,
        postDispatch,
        trustScore: cancellationProfile.score
      });
    }
    const verification = verifyTransactionOtp(db, {
      purpose: "cancel",
      challengeId,
      code: cancelOtp,
      orderId: order.id
    });
    recordTransactionOtpAttempt(db, {
      purpose: "cancel",
      orderId: order.id,
      userId: order.userId,
      challengeId,
      outcome: verification.ok ? "verified" : "rejected",
      message: verification.ok ? "" : verification.message
    });
    if (!verification.ok) {
      writeDb(db);
      return res.status(verification.status || 400).json({
        code: "CANCEL_OTP_INVALID",
        message: verification.message,
        attemptsRemaining: verification.attemptsRemaining
      });
    }
    if (verification.challenge && String(verification.challenge.userId || "") !== String(order.userId)) {
      writeDb(db);
      return res.status(403).json({ code: "CANCEL_OTP_MISMATCH", message: "This cancellation OTP belongs to a different account." });
    }
    cancelOtpVerifiedAt = verification.verifiedAt || new Date().toISOString();
  }
  if (!Array.isArray(db.orderCancellationLog)) db.orderCancellationLog = [];
  db.orderCancellationLog.unshift({
    id: randomUUID(),
    orderId: order.id,
    userId: order.userId,
    reason: cancellationReason,
    postDispatch,
    otpRequired: cancelOtpRequired,
    otpVerifiedAt: cancelOtpVerifiedAt || null,
    statusAtRequest: String(order.status || ""),
    createdAt: new Date().toISOString()
  });
  db.orderCancellationLog = db.orderCancellationLog.slice(0, 500);
  writeDb(db);

  const idempotencyKey = resolveIdempotencyKey(req, `order-cancel:${String(order.id || "").trim()}`);
  const runCancellation = async () => {
    const phaseOne = await withWriteLock(async () => {
      const currentDb = readDb();
      ensurePaymentIdempotencyIntentCollection(currentDb);
      ensurePaymentOutboxCollection(currentDb);
      const currentOrder = currentDb.orders.find((item) => item.id === req.params.id);
      if (!currentOrder) {
        throw createHttpError(404, "Order not found");
      }
      if (!canAccessOrderResource(req.user, currentOrder)) {
        throw createHttpError(403, "You do not have permission to access this resource.", "FORBIDDEN_RESOURCE_ACCESS");
      }
      if (currentOrder.status === "delivered") {
        throw createHttpError(400, "Delivered orders cannot be cancelled");
      }
      if (currentOrder.status === "cancelled") {
        return {
          alreadyCancelled: true,
          status: 200,
          body: {
            message: "Order is already cancelled.",
            ...withOrderAfterSales(currentDb, currentOrder),
            notification: { skipped: true, reason: "already-cancelled" }
          }
        };
      }

      const latestPayment = isSqliteOrderPaymentQueriesEnabled()
        ? getSqliteLatestPaymentForOrder(currentOrder.id)
        : getLatestPaymentForOrder(currentDb, currentOrder.id);
      const needsGateway = Boolean(
        latestPayment
        && latestPayment.provider === "razorpay"
        && latestPayment.status === "captured"
      );
      if (needsGateway && !isRazorpayEnabled()) {
        throw createHttpError(503, "Razorpay refund is not configured on this backend.");
      }
      const gatewayPaymentId = String(
        latestPayment && latestPayment.metadata && latestPayment.metadata.gatewayPaymentId
          ? latestPayment.metadata.gatewayPaymentId
          : ""
      ).trim();
      if (needsGateway && !gatewayPaymentId) {
        throw createHttpError(409, "Gateway payment reference missing for refund.");
      }
      const amount = Number(
        (latestPayment && (latestPayment.amountCaptured || latestPayment.amount)) || 0
      );
      beginPaymentIntent(currentDb, {
        key: idempotencyKey,
        operation: "order_cancel_refund",
        paymentId: latestPayment ? latestPayment.id : "",
        orderId: currentOrder.id,
        amount,
        currency: (latestPayment && latestPayment.currency) || "INR",
        provider: (latestPayment && latestPayment.provider) || "simulated",
        gatewayPaymentId
      });
      persistOrderRouteMutation(currentDb, ["paymentIdempotencyIntents"]);
      return {
        alreadyCancelled: false,
        needsGateway,
        gatewayPaymentId,
        amount,
        paymentId: latestPayment ? latestPayment.id : ""
      };
    });

    if (phaseOne.alreadyCancelled) {
      return { status: phaseOne.status, body: phaseOne.body };
    }

    let refundGatewayResult = null;
    if (phaseOne.needsGateway) {
      try {
        const gatewayRefund = await createRazorpayRefund(phaseOne.gatewayPaymentId, {
          amount: phaseOne.amount,
          idempotencyKey,
          notes: {
            internalOrderId: String(order.id || "").slice(0, 40),
            internalPaymentId: String(phaseOne.paymentId || "").slice(0, 40)
          }
        });
        refundGatewayResult = mapRazorpayRefundEntity(gatewayRefund);
      } catch (error) {
        await withWriteLock(async () => {
          const failedDb = readDb();
          ensurePaymentIdempotencyIntentCollection(failedDb);
          failPaymentIntent(failedDb, idempotencyKey, error);
          persistOrderRouteMutation(failedDb, ["paymentIdempotencyIntents"]);
        });
        return {
          status: error.status || 502,
          body: {
            message: error.message || "Unable to initiate payment refund for this cancellation."
          }
        };
      }
    }

    const committed = await withWriteLock(async () => {
      const currentDb = readDb();
      ensurePaymentIdempotencyIntentCollection(currentDb);
      ensurePaymentOutboxCollection(currentDb);
      const currentOrder = currentDb.orders.find((item) => item.id === req.params.id);
      if (!currentOrder) {
        throw createHttpError(404, "Order not found");
      }
      if (!canAccessOrderResource(req.user, currentOrder)) {
        throw createHttpError(403, "You do not have permission to access this resource.", "FORBIDDEN_RESOURCE_ACCESS");
      }
      if (currentOrder.status === "delivered") {
        throw createHttpError(400, "Delivered orders cannot be cancelled");
      }
      if (currentOrder.status === "cancelled") {
        return {
          status: 200,
          body: {
            message: "Order is already cancelled.",
            ...withOrderAfterSales(currentDb, currentOrder),
            notification: { skipped: true, reason: "already-cancelled" }
          }
        };
      }

      const currentLatestPayment = getLatestPaymentForOrder(currentDb, currentOrder.id);
      if (
        currentLatestPayment
        && currentLatestPayment.provider === "razorpay"
        && currentLatestPayment.status === "captured"
        && !refundGatewayResult
      ) {
        throw createHttpError(409, "Payment state changed during cancellation. Retry the cancellation request.");
      }

      currentOrder.status = "cancelled";
      currentOrder.cancellationReason = cancellationReason;
      currentOrder.cancelOtpVerifiedAt = cancelOtpVerifiedAt || null;
      currentOrder.refundMethod = "source-account";
      const cancelledAt = new Date().toISOString();
      currentOrder.statusHistory = appendOrderStatusEvent(currentOrder, "cancelled", cancelledAt);
      recordOrderOutcome(currentDb, currentOrder, {
        status: "cancelled",
        reason: cancellationReason
      });
      releaseInventoryForOrder(currentDb, currentOrder, {
        reason: "customer-cancel",
        at: cancelledAt
      });
      const paymentUpdate = cancelOrderPayments(currentDb, currentOrder, {
        at: cancelledAt,
        refundGatewayResult
      });
      // Phase 85: return every loyalty point redeemed on this order exactly once.
      const loyaltyRefund = refundLoyaltyForCancelledOrder(currentDb, currentOrder, {
        at: cancelledAt
      });
      const coinRefund = refundCoinsForCancelledOrder(currentDb, currentOrder, {
        at: cancelledAt
      });
      const outboxEntry = enqueueNotificationOutbox(currentDb, {
        orderId: currentOrder.id,
        eventKey: "cancelled",
        userId: currentOrder.userId,
        triggeredBy: "order-cancel",
        triggeredFrom: "customer"
      });
      const notification = outboxEntry
        ? { queued: true, outboxId: outboxEntry.id }
        : { skipped: true, reason: "notification-not-required" };
      const gatewayRefundId = String(
        (refundGatewayResult && refundGatewayResult.gatewayRefundId)
        || (paymentUpdate && paymentUpdate.payment && paymentUpdate.payment.metadata && paymentUpdate.payment.metadata.gatewayRefundId)
        || ""
      );
      completePaymentIntent(currentDb, idempotencyKey, {
        gatewayRefundId,
        gatewayPaymentId: phaseOne.gatewayPaymentId,
        responseStatus: 200
      });
      persistOrderRouteMutation(currentDb, [
        "orders",
        "payments",
        "products",
        "orderNotifications",
        "paymentOutbox",
        "paymentIdempotencyIntents",
        "users",
        "giftCards",
        "giftCardRedemptions",
        "paymentSourceReservations",
        "orderCancellationLog",
        "orderOtpChallenges",
        "trustScoreEvents",
        "trustScoreProfiles",
        "loyaltyLedger",
        "coinsLedger"
      ]);
      return {
        outboxId: outboxEntry ? outboxEntry.id : "",
        status: 200,
        body: {
          ...withOrderAfterSales(currentDb, currentOrder),
          cancellationReason,
          refundMethod: "source-account",
          cancelOtpRequired,
          notification,
          paymentUpdate,
          ...(loyaltyRefund && loyaltyRefund.refunded
            ? { loyaltyRefund: { points: loyaltyRefund.points, balance: loyaltyRefund.balance } }
            : {}),
          ...(coinRefund && coinRefund.refunded
            ? { coinsRefund: { coins: coinRefund.coins, balance: coinRefund.balance } }
            : {})
        }
      };
    });

    if (committed.outboxId) {
      try {
        committed.body.notification = await flushPaymentOutboxEntry(committed.outboxId);
      } catch (error) {
        committed.body.notification = { queued: true, outboxId: committed.outboxId };
      }
    }
    return { status: committed.status, body: committed.body };
  };

  try {
    const committed = await runIdempotentPaymentOperation(idempotencyKey, runCancellation);
    return res.status(committed.status).json(committed.body);
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.message || "Unable to cancel order.",
      ...(error.code === "FORBIDDEN_RESOURCE_ACCESS" ? { code: error.code } : {})
    });
  }
});

module.exports = router;
