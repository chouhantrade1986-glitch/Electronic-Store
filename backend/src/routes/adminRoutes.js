const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAdmin, requireAdminTwoFactorSession, requireAuth } = require("../middleware/authMiddleware");
const {
  createCouponRecord,
  deleteCouponRecord,
  listCouponRecords,
  updateCouponRecord
} = require("../lib/couponEngine");
const {
  applyBulkUpdate,
  buildInventoryAlerts,
  validateBulkUpdatePayload
} = require("../lib/inventoryAutomation");
const {
  createBannerRecord,
  deleteBannerRecord,
  listBannerRecords,
  updateBannerRecord
} = require("../lib/promoBanners");
const {
  getStoreSettings,
  publicStoreSettings,
  updateStoreSettings
} = require("../lib/storeSettings");
const {
  createFlashDealRecord,
  deleteFlashDealRecord,
  listFlashDealRecords,
  updateFlashDealRecord
} = require("../lib/flashDealEngine");
const { classifyStockState, validateStockUpdate } = require("../lib/sellerAnalytics");
const catalogCache = require("../lib/catalogCache");
const { isDriveConfigured, parseDataUrl, uploadBufferToDrive } = require("../lib/googleDrive");
const {
  ensureBackInStockCollections,
  dispatchBackInStockNotifications,
  setBackInStockRequestStatus,
  getBackInStockDemandSummary,
  listBackInStockRequests
} = require("../lib/backInStock");
const { appendOrderStatusEvent, withNormalizedOrderStatusHistory } = require("../lib/orderStatus");
const {
  buildTrackingEvent,
  normalizeShipmentStatus,
  normalizeTracking,
  validateShipmentUpdate
} = require("../lib/shipmentTracking");
const { changeUserRole } = require("../lib/adminAccounts");
const { listOrderNotifications, resendOrderNotification } = require("../lib/orderNotifications");
const {
  beginPaymentIntent,
  completePaymentIntent,
  enqueueNotificationOutbox,
  ensurePaymentIdempotencyIntentCollection,
  ensurePaymentOutboxCollection,
  failPaymentIntent,
  flushPaymentOutboxEntry,
  resolveIdempotencyKey
} = require("../lib/paymentResilience");
const { phoneVerificationPublicView } = require("../lib/phoneVerification");
const {
  getPhoneVerificationAutomationSnapshot
} = require("../lib/phoneVerificationAutomation");
const { executePhoneVerificationAutomationJob } = require("../lib/phoneVerificationAutomationJob");
const {
  creditLoyaltyForDeliveredOrder,
  refundLoyaltyForCancelledOrder
} = require("../lib/loyaltyLedger");
const {
  creditCoinsForDeliveredOrder,
  refundCoinsForCancelledOrder
} = require("../lib/coinsLedger");
const {
  releaseInventoryForOrder,
  reReserveInventoryForOrder
} = require("../lib/orderCommerce");
const {
  cancelOrderPayments,
  getLatestPaymentForOrder,
  isOrderPaymentCleared,
  refundPayment
} = require("../lib/paymentLifecycle");
const {
  createRazorpayRefund,
  isRazorpayEnabled,
  mapRazorpayRefundEntity
} = require("../lib/razorpayGateway");
const { deriveDisputeHold, normalizeDisputeStatus } = require("../lib/paymentWebhookState");
const {
  buildDailyReconciliationReport,
  buildReconciliationCsv,
  isValidReportDate
} = require("../lib/paymentReconciliation");
const {
  ensurePhoneVerificationAutomationSettings,
  normalizePhoneVerificationAutomationSettings
} = require("../lib/phoneVerificationAutomationSettings");
const { startPhoneVerificationAutomationScheduler } = require("../lib/phoneVerificationAutomationScheduler");
const {
  AFTER_SALES_RESOLUTION_LABELS,
  REFUND_DESTINATION_LABELS,
  buildAfterSalesSummary,
  createAfterSalesCase,
  ensureAfterSalesCollections,
  getAfterSalesStatusesForType,
  isFinalAfterSalesStatus,
  normalizeAfterSalesCase,
  normalizeAfterSalesResolution,
  normalizeAfterSalesStatus,
  normalizeAfterSalesType,
  normalizeRefundDestination,
  updateAfterSalesCase
} = require("../lib/afterSalesCases");
const { settleAfterSalesRefund, settlementStatusOf, roundMoney } = require("../lib/refundSettlement");
const {
  appendAdminAuditEntry,
  ensureAdminAuditTrailCollection,
  listAdminAuditTrail,
  summarizeAdminAuditTrail
} = require("../lib/adminAuditTrail");
const {
  getSqliteProductById,
  isSqliteProductQueriesEnabled,
  listSqliteProducts
} = require("../lib/sqliteProducts");
const {
  getSqliteOrderById,
  getSqliteLatestPaymentForOrder,
  isSqliteOrderPaymentQueriesEnabled,
  listSqliteOrders,
  writeSqliteOrderPaymentCollections
} = require("../lib/sqliteOrdersPayments");
const { buildBuildMetadata } = require("../lib/runtimeHealth");

const piiEncryption = require("../middleware/piiEncryption");
const router = express.Router();

router.use(requireAuth, requireAdmin);

const MAX_MEDIA_UPLOAD_ITEMS = 15;
const MAX_IMAGE_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_VIDEO_UPLOAD_BYTES = 50 * 1024 * 1024;
/**
 * Phase 113 - single source of truth for revenue eligibility. Cancelled,
 * canceled, returned, refunded and failed orders never count as revenue even
 * when a payment was previously authorised. Dashboard, sales and analytics
 * read this helper so client/server totals cannot drift.
 */
const REVENUE_EXCLUDED_ORDER_STATUSES = ["cancelled", "canceled", "returned", "refunded", "failed"];

function normalizeOrderToken(value) {
  return String(value || "").trim().toLowerCase();
}

function isRevenueExcludedOrder(order) {
  if (!order || typeof order !== "object") return true;
  const status = normalizeOrderToken(order.status || order.orderStatus);
  if (REVENUE_EXCLUDED_ORDER_STATUSES.includes(status)) return true;
  if (order.refunded === true) return true;
  const paymentStatus = normalizeOrderToken(order.paymentStatus);
  if (paymentStatus === "refunded" || paymentStatus === "cancelled" || paymentStatus === "canceled" || paymentStatus === "failed") {
    return true;
  }
  const refundStatus = normalizeOrderToken(order.refundStatus);
  if (refundStatus === "refunded" || refundStatus === "partial_refund") return true;
  return false;
}

function isRevenueEligibleOrder(order) {
  if (!order || typeof order !== "object") return false;
  if (isRevenueExcludedOrder(order)) return false;
  const paymentStatus = normalizeOrderToken(order.paymentStatus);
  return paymentStatus === "paid" || paymentStatus === "authorized";
}

function buildReleaseMetadata() {
  return buildBuildMetadata(process.env);
}

function createHttpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function recordAdminAudit(db, req, entry = {}) {
  ensureAdminAuditTrailCollection(db);
  return appendAdminAuditEntry(db, {
    actorId: req && req.user && req.user.id ? req.user.id : "",
    actorEmail: req && req.user && req.user.email ? req.user.email : "",
    actorName: req && req.user && req.user.name ? req.user.name : "",
    requestId: req && req.requestId ? req.requestId : "",
    ip: String(req && req.ip ? req.ip : "").split(",")[0].trim(),
    ...entry
  });
}

function asNumber(value) {
  return Number(value || 0);
}

function persistAdminMutation(db, collections) {
  if (isSqliteOrderPaymentQueriesEnabled()) {
    if (collections.some((collection) => ["users", "giftCards", "giftCardRedemptions", "paymentSourceReservations", "loyaltyLedger", "coinsLedger", "creditNotes", "paymentIdempotencyIntents", "paymentOutbox"].includes(collection))) {
      writeDb(db);
      return;
    }
    writeSqliteOrderPaymentCollections(db, collections);
    return;
  }
  writeDb(db);
}

function normalizeCategoryToken(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) {
    return "";
  }
  if (raw === "accessories") {
    return "accessory";
  }
  return raw.replace(/[\s_]+/g, "-");
}

function normalizeCollectionValues(value, fallbackCategory = "") {
  const list = Array.isArray(value)
    ? value
    : String(value || "").split(/[;|,]+/);
  const normalized = list
    .map((item) => normalizeCategoryToken(item))
    .filter(Boolean)
    .filter((item) => item !== "all" && item !== "all-products");
  const fallback = normalizeCategoryToken(fallbackCategory);
  if (fallback && !normalized.includes(fallback)) {
    normalized.unshift(fallback);
  }
  return [...new Set(normalized)].slice(0, 8);
}

function normalizeThreshold(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return Math.max(0, Math.floor(Number(fallback || 0)));
  }
  return Math.max(0, Math.floor(parsed));
}

function normalizeInventorySettings(rawSettings, products = []) {
  const settings = rawSettings && typeof rawSettings === "object" ? rawSettings : {};
  const categoryThresholdsRaw = settings.categoryThresholds && typeof settings.categoryThresholds === "object"
    ? settings.categoryThresholds
    : {};
  const categories = new Set(
    (Array.isArray(products) ? products : [])
      .map((product) => normalizeCategoryToken(product && product.category))
      .filter(Boolean)
  );

  Object.keys(categoryThresholdsRaw).forEach((key) => {
    const normalized = normalizeCategoryToken(key);
    if (normalized) {
      categories.add(normalized);
    }
  });

  const normalizedThresholds = {};
  Array.from(categories).sort().forEach((category) => {
    normalizedThresholds[category] = normalizeThreshold(
      categoryThresholdsRaw[category],
      settings.defaultLowStockThreshold
    );
  });

  return {
    defaultLowStockThreshold: normalizeThreshold(settings.defaultLowStockThreshold, 5),
    restockTarget: normalizeThreshold(settings.restockTarget, 10),
    categoryThresholds: normalizedThresholds
  };
}

function isoDay(date) {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildRevenueSeries(orders, days = 7) {
  const now = new Date();
  const dayMap = new Map();

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - offset);
    dayMap.set(isoDay(day), {
      date: isoDay(day),
      revenue: 0,
      orders: 0
    });
  }

  orders.forEach((order) => {
    if (!order.createdAt) {
      return;
    }
    const key = isoDay(order.createdAt);
    const slot = dayMap.get(key);
    if (!slot) {
      return;
    }
    slot.revenue += asNumber(order.total);
    slot.orders += 1;
  });

  return Array.from(dayMap.values());
}

function countBy(items, keySelector, allowed = []) {
  const counts = Object.create(null);
  allowed.forEach((key) => {
    counts[key] = 0;
  });

  items.forEach((item) => {
    const key = keySelector(item);
    if (!key) {
      return;
    }
    counts[key] = (counts[key] || 0) + 1;
  });

  return counts;
}

function topProducts(orders, limit = 5) {
  const productMap = new Map();

  orders.forEach((order) => {
    (order.items || []).forEach((item) => {
      const key = item.productId || item.name || "unknown";
      const prev = productMap.get(key) || {
        productId: item.productId || null,
        name: item.name || "Unknown",
        quantity: 0,
        revenue: 0
      };
      const quantity = asNumber(item.quantity || 1);
      const lineTotal = asNumber(item.lineTotal || asNumber(item.price) * quantity);
      prev.quantity += quantity;
      prev.revenue += lineTotal;
      productMap.set(key, prev);
    });
  });

  return Array.from(productMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, limit);
}

function readUploadMaxBytes(mimeType) {
  const type = String(mimeType || "").toLowerCase();
  if (type.startsWith("video/")) {
    return MAX_VIDEO_UPLOAD_BYTES;
  }
  return MAX_IMAGE_UPLOAD_BYTES;
}

function enrichAfterSalesCase(db, caseItem) {
  const normalizedCase = normalizeAfterSalesCase(caseItem);
  const order = isSqliteOrderPaymentQueriesEnabled()
    ? getSqliteOrderById(normalizedCase.orderId)
    : (Array.isArray(db.orders) ? db.orders.find((item) => item.id === normalizedCase.orderId) : null);
  const user = Array.isArray(db.users) ? db.users.find((item) => item.id === normalizedCase.userId) : null;
  const latestPayment = order
    ? (isSqliteOrderPaymentQueriesEnabled() ? getSqliteLatestPaymentForOrder(order.id) : getLatestPaymentForOrder(db, order.id))
    : null;
  return {
    ...normalizedCase,
    customerName: normalizedCase.customerName || (user && user.name ? user.name : "Unknown"),
    customerEmail: normalizedCase.customerEmail || (user && user.email ? user.email : ""),
    customerMobile: normalizedCase.customerMobile || (user && user.mobile ? user.mobile : ""),
    orderTotal: Number(order && order.total ? order.total : normalizedCase.refundAmount || 0),
    orderStatusCurrent: String(order && order.status ? order.status : normalizedCase.orderStatusAtRequest || "").trim().toLowerCase(),
    paymentStatusCurrent: String(order && order.paymentStatus ? order.paymentStatus : "").trim().toLowerCase(),
    paymentMethodCurrent: String(order && order.paymentMethod ? order.paymentMethod : normalizedCase.paymentMethod || "").trim().toLowerCase(),
    latestPaymentId: latestPayment ? latestPayment.id : "",
    latestPaymentRecordStatus: latestPayment ? latestPayment.status : "",
    final: isFinalAfterSalesStatus(normalizedCase.status),
    statusOptions: getAfterSalesStatusesForType(normalizedCase.type)
  };
}

router.get("/coupons", requireAdminTwoFactorSession, (req, res) => {
  const db = readDb();
  const coupons = listCouponRecords(db);
  return res.json({
    ok: true,
    count: coupons.length,
    coupons
  });
});

router.post("/coupons", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const result = await withWriteLock(async () => {
    const db = readDb();
    const created = createCouponRecord(db, req.body || {});
    if (!created.ok) {
      return created;
    }
    recordAdminAudit(db, req, {
      category: "coupons",
      actionKey: "coupon_created",
      actionLabel: "Promo code created",
      entityType: "coupon",
      entityId: created.coupon.code,
      summary: `Created promo ${created.coupon.code} (${created.coupon.discountType} ${created.coupon.discountValue}).`,
      details: {
        code: created.coupon.code,
        discountType: created.coupon.discountType,
        discountValue: created.coupon.discountValue,
        minOrderAmount: created.coupon.minOrderAmount,
        maxDiscountCap: created.coupon.maxDiscountCap,
        expiresAt: created.coupon.expiresAt,
        usageLimit: created.coupon.usageLimit
      }
    });
    writeDb(db);
    return created;
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ...(result.code ? { code: result.code } : {}),
      ...(result.errors ? { errors: result.errors } : {}),
      message: result.message || "Unable to create this promo code."
    });
  }
  return res.status(result.status || 201).json({ ok: true, coupon: result.coupon });
});

router.patch("/coupons/:code", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const code = String(req.params.code || "").trim();
  const result = await withWriteLock(async () => {
    const db = readDb();
    const updated = updateCouponRecord(db, code, req.body || {});
    if (!updated.ok) {
      return updated;
    }
    recordAdminAudit(db, req, {
      category: "coupons",
      actionKey: "coupon_updated",
      actionLabel: "Promo code updated",
      entityType: "coupon",
      entityId: updated.coupon.code,
      summary: `Updated promo ${updated.coupon.code} (active=${updated.coupon.active}).`,
      details: {
        code: updated.coupon.code,
        active: updated.coupon.active,
        discountValue: updated.coupon.discountValue,
        expiresAt: updated.coupon.expiresAt,
        usageLimit: updated.coupon.usageLimit
      }
    });
    writeDb(db);
    return updated;
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ...(result.code ? { code: result.code } : {}),
      ...(result.errors ? { errors: result.errors } : {}),
      message: result.message || "Unable to update this promo code."
    });
  }
  return res.json({ ok: true, coupon: result.coupon });
});

router.delete("/coupons/:code", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const code = String(req.params.code || "").trim();
  const result = await withWriteLock(async () => {
    const db = readDb();
    const deleted = deleteCouponRecord(db, code);
    if (!deleted.ok) {
      return deleted;
    }
    recordAdminAudit(db, req, {
      category: "coupons",
      actionKey: "coupon_deleted",
      actionLabel: "Promo code deleted",
      entityType: "coupon",
      entityId: deleted.deletedCode,
      summary: `Deleted promo ${deleted.deletedCode}.`,
      details: {
        code: deleted.deletedCode,
        discountType: deleted.coupon && deleted.coupon.discountType,
        discountValue: deleted.coupon && deleted.coupon.discountValue
      }
    });
    writeDb(db);
    return deleted;
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ...(result.code ? { code: result.code } : {}),
      message: result.message || "Unable to delete this promo code."
    });
  }
  return res.json({ ok: true, deletedCode: result.deletedCode });
});

router.get("/banners", requireAdminTwoFactorSession, (req, res) => {
  const db = readDb();
  const banners = listBannerRecords(db);
  return res.json({
    ok: true,
    count: banners.length,
    banners
  });
});

router.post("/banners", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const result = await withWriteLock(async () => {
    const db = readDb();
    const created = createBannerRecord(db, req.body || {});
    if (!created.ok) {
      return created;
    }
    recordAdminAudit(db, req, {
      category: "storefront",
      actionKey: "banner_created",
      actionLabel: "Promo banner created",
      entityType: "banner",
      entityId: created.banner.id,
      summary: `Created promo banner "${created.banner.title}" (active=${created.banner.active}).`,
      details: {
        bannerId: created.banner.id,
        title: created.banner.title,
        badge: created.banner.badge,
        ctaLink: created.banner.ctaLink,
        active: created.banner.active
      }
    });
    writeDb(db);
    return created;
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ...(result.code ? { code: result.code } : {}),
      ...(result.errors ? { errors: result.errors } : {}),
      message: result.message || "Unable to create this banner."
    });
  }
  return res.status(result.status || 201).json({ ok: true, banner: result.banner });
});

router.patch("/banners/:id", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const bannerId = String(req.params.id || "").trim();
  const result = await withWriteLock(async () => {
    const db = readDb();
    const updated = updateBannerRecord(db, bannerId, req.body || {});
    if (!updated.ok) {
      return updated;
    }
    recordAdminAudit(db, req, {
      category: "storefront",
      actionKey: "banner_updated",
      actionLabel: "Promo banner updated",
      entityType: "banner",
      entityId: updated.banner.id,
      summary: `Updated promo banner "${updated.banner.title}" (active=${updated.banner.active}).`,
      details: {
        bannerId: updated.banner.id,
        title: updated.banner.title,
        badge: updated.banner.badge,
        ctaLink: updated.banner.ctaLink,
        active: updated.banner.active
      }
    });
    writeDb(db);
    return updated;
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ...(result.code ? { code: result.code } : {}),
      ...(result.errors ? { errors: result.errors } : {}),
      message: result.message || "Unable to update this banner."
    });
  }
  return res.json({ ok: true, banner: result.banner });
});

router.delete("/banners/:id", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const bannerId = String(req.params.id || "").trim();
  const result = await withWriteLock(async () => {
    const db = readDb();
    const deleted = deleteBannerRecord(db, bannerId);
    if (!deleted.ok) {
      return deleted;
    }
    recordAdminAudit(db, req, {
      category: "storefront",
      actionKey: "banner_deleted",
      actionLabel: "Promo banner deleted",
      entityType: "banner",
      entityId: deleted.deletedId,
      summary: `Deleted promo banner "${deleted.banner ? deleted.banner.title : deleted.deletedId}".`,
      details: {
        bannerId: deleted.deletedId,
        title: deleted.banner ? deleted.banner.title : ""
      }
    });
    writeDb(db);
    return deleted;
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ...(result.code ? { code: result.code } : {}),
      message: result.message || "Unable to delete this banner."
    });
  }
  return res.json({ ok: true, deletedId: result.deletedId });
});

router.get("/store-settings", requireAdminTwoFactorSession, (req, res) => {
  const db = readDb();
  const settings = getStoreSettings(db);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    storeSettings: publicStoreSettings(settings)
  });
});

router.patch("/store-settings", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const result = await withWriteLock(async () => {
    const db = readDb();
    const updated = updateStoreSettings(db, req.body || {});
    if (!updated.ok) {
      return updated;
    }
    db.storeSettings = updated.settings;
    recordAdminAudit(db, req, {
      category: "storefront",
      actionKey: "store_settings_updated",
      actionLabel: "Store settings updated",
      entityType: "store_settings",
      entityId: "store-settings",
      summary: "Updated storefront shipping, COD, promo stacking and auto-apply settings.",
      details: {
        codEnabled: updated.settings.codEnabled,
        codMaxAmount: updated.settings.codMaxAmount,
        autoApplyEnabled: updated.settings.autoApplyEnabled,
        autoApplyCoupon: updated.settings.autoApplyCoupon,
        stackingEnabled: updated.settings.stackingEnabled,
        campaigns: updated.settings.campaigns
      }
    });
    writeDb(db);
    return updated;
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ...(result.code ? { code: result.code } : {}),
      ...(result.errors ? { errors: result.errors } : {}),
      message: result.message || "Unable to update store settings."
    });
  }
  res.setHeader("Cache-Control", "no-store");
  return res.json({ ok: true, storeSettings: result.publicSettings });
});

router.get("/flash-deals", requireAdminTwoFactorSession, (req, res) => {
  const db = readDb();
  const deals = listFlashDealRecords(db);
  res.setHeader("Cache-Control", "no-store");
  return res.json({ ok: true, count: deals.length, deals });
});

router.post("/flash-deals", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const result = await withWriteLock(async () => {
    const db = readDb();
    const created = createFlashDealRecord(db, req.body || {});
    if (!created.ok) {
      return created;
    }
    recordAdminAudit(db, req, {
      category: "storefront",
      actionKey: "flash_deal_created",
      actionLabel: "Flash deal scheduled",
      entityType: "flash_deal",
      entityId: created.deal.id,
      summary: `Scheduled flash deal "${created.deal.title}" for ${created.deal.productId}.`,
      details: {
        dealId: created.deal.id,
        productId: created.deal.productId,
        dealPrice: created.deal.dealPrice,
        stockTotal: created.deal.stockTotal,
        startsAt: created.deal.startsAt,
        endsAt: created.deal.endsAt,
        perUserLimit: created.deal.perUserLimit
      }
    });
    writeDb(db);
    return created;
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ...(result.code ? { code: result.code } : {}),
      ...(result.errors ? { errors: result.errors } : {}),
      message: result.message || "Unable to schedule this flash deal."
    });
  }
  return res.status(201).json({ ok: true, deal: result.deal });
});

router.patch("/flash-deals/:id", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const dealId = String(req.params.id || "").trim();
  const result = await withWriteLock(async () => {
    const db = readDb();
    const updated = updateFlashDealRecord(db, dealId, req.body || {});
    if (!updated.ok) {
      return updated;
    }
    recordAdminAudit(db, req, {
      category: "storefront",
      actionKey: "flash_deal_updated",
      actionLabel: "Flash deal updated",
      entityType: "flash_deal",
      entityId: updated.deal.id,
      summary: `Updated flash deal "${updated.deal.title}" (active=${updated.deal.active}).`,
      details: {
        dealId: updated.deal.id,
        dealPrice: updated.deal.dealPrice,
        stockTotal: updated.deal.stockTotal,
        startsAt: updated.deal.startsAt,
        endsAt: updated.deal.endsAt,
        active: updated.deal.active
      }
    });
    writeDb(db);
    return updated;
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ...(result.code ? { code: result.code } : {}),
      ...(result.errors ? { errors: result.errors } : {}),
      message: result.message || "Unable to update this flash deal."
    });
  }
  return res.json({ ok: true, deal: result.deal });
});

router.delete("/flash-deals/:id", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const dealId = String(req.params.id || "").trim();
  const result = await withWriteLock(async () => {
    const db = readDb();
    const deleted = deleteFlashDealRecord(db, dealId);
    if (!deleted.ok) {
      return deleted;
    }
    recordAdminAudit(db, req, {
      category: "storefront",
      actionKey: "flash_deal_deleted",
      actionLabel: "Flash deal deleted",
      entityType: "flash_deal",
      entityId: deleted.deletedId,
      summary: `Deleted flash deal ${deleted.deletedId}.`,
      details: {
        dealId: deleted.deletedId,
        title: deleted.deal ? deleted.deal.title : ""
      }
    });
    writeDb(db);
    return deleted;
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ...(result.code ? { code: result.code } : {}),
      message: result.message || "Unable to delete this flash deal."
    });
  }
  return res.json({ ok: true, deletedId: result.deletedId });
});

router.get("/dashboard", requireAdminTwoFactorSession, (req, res) => {
  const db = readDb();
  ensureBackInStockCollections(db);
  const orderSource = isSqliteOrderPaymentQueriesEnabled() ? listSqliteOrders({}) : db.orders;
  const eligibleRevenueOrders = orderSource.filter((order) => isRevenueEligibleOrder(order));
  const excludedRevenueOrders = orderSource.filter((order) => {
    const paymentStatus = normalizeOrderToken(order && order.paymentStatus);
    const paidLike = paymentStatus === "paid" || paymentStatus === "authorized";
    return paidLike && !isRevenueEligibleOrder(order);
  });
  const totalRevenue = eligibleRevenueOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);
  const averageOrderValue = eligibleRevenueOrders.length > 0 ? totalRevenue / eligibleRevenueOrders.length : 0;

  const summary = {
    ok: true,
    generatedAt: new Date().toISOString(),
    users: db.users.length,
    products: db.products.length,
    orders: orderSource.length,
    payments: db.payments.length,
    totalRevenue,
    revenueEligibleOrders: eligibleRevenueOrders.length,
    excludedRevenueOrders: excludedRevenueOrders.length,
    averageOrderValue,
    revenueExcludedStatuses: REVENUE_EXCLUDED_ORDER_STATUSES.slice(),
    openBackInStockRequests: db.backInStockRequests.filter((item) => String(item.status || "open") === "open").length,
    release: buildReleaseMetadata()
  };

  return res.json(summary);
});

router.get("/users", (req, res) => {
  const db = readDb();
  const users = db.users.map((user) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    mobile: user.mobile,
    role: user.role,
    phoneVerification: phoneVerificationPublicView(user)
  }));
  return res.json({ count: users.length, users });
});

router.patch("/users/:id/role", requireAdminTwoFactorSession, (req, res) => {
  const db = readDb();
  const roleResult = changeUserRole(db, req.params.id, req.body && req.body.role, {
    actorId: req.user && req.user.id,
    actorEmail: req.user && req.user.email,
    actorName: req.user && req.user.name,
    requestId: req.requestId,
    ip: req.ip,
    source: "admin_api"
  });

  if (!roleResult.ok) {
    return res.status(roleResult.status || 400).json({ message: roleResult.message });
  }
  if (roleResult.changed) {
    writeDb(db);
  }
  return res.json({
    changed: roleResult.changed,
    previousRole: roleResult.previousRole,
    role: roleResult.nextRole,
    user: {
      id: String(roleResult.user.id || ""),
      name: String(roleResult.user.name || ""),
      email: String(roleResult.user.email || ""),
      role: String(roleResult.user.role || "")
    }
  });
});

router.get("/audit-trail", (req, res) => {
  const db = readDb();
  const payload = listAdminAuditTrail(db, {
    limit: req.query.limit,
    category: req.query.category,
    search: req.query.search
  });
  return res.json({
    ok: true,
    generatedAt: new Date().toISOString(),
    source: "server",
    count: payload.filteredCount,
    totalCount: payload.totalCount,
    summary: summarizeAdminAuditTrail(ensureAdminAuditTrailCollection(db)),
    release: buildReleaseMetadata(),
    entries: payload.entries
  });
});

router.get("/orders", (req, res) => {
  const db = readDb();
  const orderSource = isSqliteOrderPaymentQueriesEnabled() ? listSqliteOrders({}) : db.orders;
  return res.json({
    count: orderSource.length,
    orders: orderSource.map((order) => withNormalizedOrderStatusHistory(order))
  });
});

router.get("/after-sales", requireAdminTwoFactorSession, (req, res) => {
  const db = readDb();
  ensureAfterSalesCollections(db);
  const query = String(req.query.search || "").trim().toLowerCase();
  const type = normalizeAfterSalesType(req.query.type || "");
  const status = String(req.query.status || "all").trim().toLowerCase();
  const typeFilter = String(req.query.type || "all").trim().toLowerCase();
  const destinationFilter = String(req.query.refundDestination || "all").trim().toLowerCase();
  const items = db.afterSalesCases
    .map((item) => enrichAfterSalesCase(db, item))
    .filter((item) => {
      const typeMatch = typeFilter === "all" || item.type === type;
      const statusMatch = status === "all" || item.status === status;
      const destinationMatch = destinationFilter === "all" || item.refundDestination === destinationFilter;
      const haystack = [
        item.id,
        item.rmaNumber,
        item.orderId,
        item.customerName,
        item.customerEmail,
        item.reason,
        item.resolution,
        item.refundDestination,
        item.status
      ].join(" ").toLowerCase();
      const queryMatch = !query || haystack.includes(query);
      return typeMatch && statusMatch && destinationMatch && queryMatch;
    })
    .sort((left, right) => new Date(right.updatedAt || right.createdAt || 0).getTime() - new Date(left.updatedAt || left.createdAt || 0).getTime());

  return res.json({
    ok: true,
    count: items.length,
    summary: buildAfterSalesSummary(db.afterSalesCases),
    cases: items
  });
});

router.post("/after-sales", requireAdminTwoFactorSession, piiEncryption, (req, res) => {
  const db = readDb();
  ensureAfterSalesCollections(db);
  const orderId = String(req.body && req.body.orderId ? req.body.orderId : "").trim();
  if (!orderId) {
    return res.status(400).json({ message: "Order ID is required." });
  }

  const order = Array.isArray(db.orders) ? db.orders.find((item) => item.id === orderId) : null;
  if (!order) {
    return res.status(404).json({ message: "Order not found." });
  }
  if (String(order.status || "").trim().toLowerCase() === "cancelled") {
    return res.status(409).json({ message: "Cancelled orders cannot open a new after-sales case." });
  }

  const requestedType = req.body && req.body.type;
  const requestedResolution = req.body && req.body.resolution;
  const hasExplicitResolution = requestedResolution !== undefined && requestedResolution !== null && String(requestedResolution).trim() !== "";
  const resolution = hasExplicitResolution
    ? normalizeAfterSalesResolution(requestedResolution, requestedType || "return")
    : normalizeAfterSalesResolution(undefined, requestedType || "return");
  const refundDestination = normalizeRefundDestination(
    req.body && (req.body.refundDestination || req.body.refundMethod),
    "wallet"
  );
  const user = Array.isArray(db.users) ? db.users.find((item) => item.id === order.userId) : null;
  const result = createAfterSalesCase(db, order, {
    type: requestedType,
    resolution,
    reason: req.body && req.body.reason,
    refundDestination,
    pickupSlot: req.body && req.body.pickupSlot,
    pickupAddress: req.body && req.body.pickupAddress !== undefined && req.body.pickupAddress !== null
      ? req.body.pickupAddress
      : (order.shippingAddress || null),
    requestedBy: req.body && req.body.requestedBy ? req.body.requestedBy : "admin",
    customerName: user && user.name ? user.name : "",
    customerEmail: user && user.email ? user.email : "",
    customerMobile: user && user.mobile ? user.mobile : "",
    note: req.body && req.body.note ? req.body.note : "",
    adminNote: req.body && req.body.adminNote ? req.body.adminNote : "",
    refundAmount: req.body && req.body.refundAmount !== undefined ? req.body.refundAmount : order.total,
    currency: "INR"
  });

  if (!result.ok) {
    return res.status(result.status || 400).json({ message: result.message });
  }

  recordAdminAudit(db, req, {
    category: "after_sales",
    actionKey: "after_sales_case_created",
    actionLabel: "After-sales case created",
    entityType: "after_sales_case",
    entityId: result.caseItem && result.caseItem.id ? result.caseItem.id : "",
    orderId,
    caseId: result.caseItem && result.caseItem.id ? result.caseItem.id : "",
    summary: `Opened ${String(result.caseItem && result.caseItem.type ? result.caseItem.type : "after-sales")} case for order ${orderId}.`,
    details: {
      rmaNumber: result.caseItem && result.caseItem.rmaNumber ? result.caseItem.rmaNumber : "",
      type: result.caseItem && result.caseItem.type ? result.caseItem.type : "",
      resolution: result.caseItem && result.caseItem.resolution ? result.caseItem.resolution : "",
      refundDestination: result.caseItem && result.caseItem.refundDestination ? result.caseItem.refundDestination : "",
      reason: result.caseItem && result.caseItem.reason ? result.caseItem.reason : "",
      requestedBy: req.body && req.body.requestedBy ? req.body.requestedBy : "admin",
      refundAmount: req.body && req.body.refundAmount !== undefined ? Number(req.body.refundAmount) : Number(order.total || 0)
    }
  });
  persistAdminMutation(db, ["afterSalesCases", "adminAuditTrail"]);
  return res.status(result.status || 201).json({
    message: "After-sales case created successfully.",
    rmaNumber: result.caseItem.rmaNumber,
    caseItem: enrichAfterSalesCase(db, result.caseItem),
    summary: buildAfterSalesSummary(db.afterSalesCases)
  });
});

router.patch("/after-sales/:id", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const requestedStatus = String(req.body && req.body.status ? req.body.status : "").trim().toLowerCase();
  const requestedTypeRaw = String(req.body && req.body.type ? req.body.type : "").trim().toLowerCase();

  if (!requestedStatus) {
    return res.status(400).json({ message: "Status is required." });
  }

  try {
    const settlementIntentKey = `RS-${String(req.params.id || "").trim()}`;
    let precomputedGatewayRefund = null;
    const preclaim = await withWriteLock(async () => {
      const preDb = readDb();
      ensureAfterSalesCollections(preDb);
      ensurePaymentIdempotencyIntentCollection(preDb);
      const preCase = preDb.afterSalesCases.find((item) => item.id === req.params.id);
      if (!preCase) {
        return { skip: true };
      }
      const preOrder = preDb.orders.find((item) => item.id === preCase.orderId);
      if (!preOrder) {
        return { skip: true };
      }
      const preNextType = requestedTypeRaw ? normalizeAfterSalesType(requestedTypeRaw) : preCase.type;
      const preNextStatus = normalizeAfterSalesStatus(requestedStatus, preNextType);
      if (!(preNextStatus === "refund_pending" || preNextStatus === "refunded")) {
        return { skip: true };
      }
      const preExistingStatus = settlementStatusOf(preCase);
      if (
        (preCase.refundSettlement && typeof preCase.refundSettlement === "object"
          && (preCase.refundSettlement.settlementId || preExistingStatus))
        || preExistingStatus === "refunded"
        || preExistingStatus === "pending"
      ) {
        return { skip: true };
      }
      const otherSettled = preDb.afterSalesCases.find((item) => {
        if (!item || item.id === preCase.id) return false;
        if (String(item.orderId || "") !== String(preOrder.id || "")) return false;
        const status = settlementStatusOf(item);
        return status === "refunded" || status === "pending";
      });
      if (otherSettled) {
        return { skip: true };
      }
      const preDestination = normalizeRefundDestination(
        req.body && req.body.refundDestination !== undefined
          ? req.body.refundDestination
          : preCase.refundDestination,
        preCase.refundDestination || "wallet"
      );
      if (preDestination !== "original") {
        return { skip: true };
      }
      const preLatestPayment = getLatestPaymentForOrder(preDb, preOrder.id);
      if (
        !preLatestPayment
        || preLatestPayment.provider !== "razorpay"
        || preLatestPayment.status !== "captured"
        || !isRazorpayEnabled()
      ) {
        return { skip: true };
      }
      const preGatewayPaymentId = String(
        preLatestPayment.metadata && preLatestPayment.metadata.gatewayPaymentId
          ? preLatestPayment.metadata.gatewayPaymentId
          : ""
      ).trim();
      if (!preGatewayPaymentId) {
        return { skip: true };
      }
      const rawPreAmount = req.body && req.body.refundAmount !== undefined
        ? req.body.refundAmount
        : preCase.refundAmount;
      const preAmount = roundMoney(rawPreAmount);
      if (!Number.isFinite(Number(rawPreAmount)) || preAmount <= 0) {
        return { skip: true };
      }
      beginPaymentIntent(preDb, {
        key: settlementIntentKey,
        operation: "after_sales_refund",
        paymentId: preLatestPayment.id || "",
        orderId: preOrder.id || "",
        amount: preAmount,
        currency: preLatestPayment.currency || "INR",
        provider: preLatestPayment.provider || "razorpay",
        gatewayPaymentId: preGatewayPaymentId
      });
      persistAdminMutation(preDb, ["paymentIdempotencyIntents"]);
      return {
        skip: false,
        gatewayPaymentId: preGatewayPaymentId,
        amount: preAmount,
        orderId: preOrder.id || ""
      };
    });

    if (!preclaim.skip) {
      try {
        const preGatewayRefund = await createRazorpayRefund(preclaim.gatewayPaymentId, {
          amount: preclaim.amount,
          idempotencyKey: settlementIntentKey,
          notes: {
            internalOrderId: String(preclaim.orderId || "").slice(0, 40),
            afterSalesCaseId: String(req.params.id || "").slice(0, 40),
            refundSettlementId: String(settlementIntentKey || "").slice(0, 40)
          }
        });
        precomputedGatewayRefund = mapRazorpayRefundEntity(preGatewayRefund);
      } catch (error) {
        await withWriteLock(async () => {
          const failedDb = readDb();
          ensurePaymentIdempotencyIntentCollection(failedDb);
          failPaymentIntent(failedDb, settlementIntentKey, error);
          persistAdminMutation(failedDb, ["paymentIdempotencyIntents"]);
        });
        return res.status(error.status || 502).json({
          message: error.message || "Unable to initiate gateway refund."
        });
      }
    }

    const committed = await withWriteLock(async () => {
      const currentDb = readDb();
      ensureAfterSalesCollections(currentDb);
      let caseItem = currentDb.afterSalesCases.find((item) => item.id === req.params.id);
      if (!caseItem) {
        throw createHttpError(404, "After-sales case not found.");
      }
      const previousStatus = String(caseItem.status || "");
      const previousType = String(caseItem.type || "");

      const order = currentDb.orders.find((item) => item.id === caseItem.orderId);
      if (!order) {
        throw createHttpError(404, "Linked order not found.");
      }

      const nextType = requestedTypeRaw ? normalizeAfterSalesType(requestedTypeRaw) : caseItem.type;
      const nextStatus = normalizeAfterSalesStatus(requestedStatus, nextType);
      let settlement = null;
      let paymentUpdate = null;

      if (nextStatus === "refund_pending" || nextStatus === "refunded") {
        const destination = normalizeRefundDestination(
          req.body && req.body.refundDestination !== undefined
            ? req.body.refundDestination
            : caseItem.refundDestination,
          caseItem.refundDestination || "wallet"
        );
        settlement = await settleAfterSalesRefund(currentDb, {
          caseItem,
          order,
          amount: req.body && req.body.refundAmount !== undefined ? req.body.refundAmount : caseItem.refundAmount,
          destination,
          at: new Date().toISOString(),
          gatewayRefundResult: precomputedGatewayRefund
        });
        if (!settlement.ok) {
          throw createHttpError(settlement.status || 409, settlement.message || "Unable to process refund for this case.");
        }
        paymentUpdate = settlement.paymentUpdate || null;
        caseItem = currentDb.afterSalesCases.find((item) => item.id === req.params.id) || caseItem;
      }

      const effectiveStatus = settlement
        ? (settlement.refunded ? "refunded" : "refund_pending")
        : nextStatus;
      const result = updateAfterSalesCase(caseItem, {
        status: effectiveStatus,
        resolution: req.body && req.body.resolution,
        refundDestination: req.body && req.body.refundDestination,
        pickupSlot: req.body && req.body.pickupSlot,
        pickupAddress: req.body && req.body.pickupAddress,
        adminNote: req.body && req.body.adminNote,
        resolutionNote: req.body && req.body.resolutionNote,
        refundAmount: req.body && req.body.refundAmount,
        actor: req.user && req.user.email ? req.user.email : "admin",
        note: req.body && req.body.note,
        paymentUpdate: settlement
          ? {
            paymentId: paymentUpdate && paymentUpdate.payment
              ? paymentUpdate.payment.id
              : (settlement.settlement && settlement.settlement.paymentId) || "",
            settlementId: settlement.settlementId,
            destination: settlement.destination,
            status: settlement.refunded ? "refunded" : "refund_pending",
            message: settlement.message || "",
            refunded: settlement.refunded === true,
            amountRefunded: settlement.amount
          }
          : null,
        refundStatus: settlement ? settlement.status : undefined,
        refundedAt: settlement && settlement.refunded
          ? ((settlement.settlement && settlement.settlement.settledAt) || settlement.at)
          : undefined,
        refundSettlementId: settlement ? settlement.settlementId : undefined,
        refundSettlement: settlement ? settlement.settlement : undefined
      });

      if (!result.ok) {
        throw createHttpError(result.status || 400, result.message || "Unable to update after-sales case.");
      }

      recordAdminAudit(currentDb, req, {
        category: "after_sales",
        actionKey: "after_sales_case_updated",
        actionLabel: "After-sales case updated",
        entityType: "after_sales_case",
        entityId: caseItem.id,
        orderId: caseItem.orderId,
        caseId: caseItem.id,
        summary: `Moved ${caseItem.type} case ${caseItem.id.slice(0, 8)} from ${previousStatus || "unknown"} to ${caseItem.status}.`,
        details: {
          rmaNumber: caseItem.rmaNumber,
          previousStatus,
          status: caseItem.status,
          previousType,
          type: caseItem.type,
          resolution: caseItem.resolution,
          refundDestination: caseItem.refundDestination,
          adminNote: req.body && req.body.adminNote ? req.body.adminNote : "",
          resolutionNote: req.body && req.body.resolutionNote ? req.body.resolutionNote : ""
        }
      });
      if (settlement) {
        const auditPaymentId = paymentUpdate && paymentUpdate.payment
          ? paymentUpdate.payment.id
          : (settlement.settlement && settlement.settlement.paymentId) || "";
        recordAdminAudit(currentDb, req, {
          category: "refund",
          actionKey: "after_sales_refund_updated",
          actionLabel: "Refund updated from after-sales case",
          entityType: "payment",
          entityId: auditPaymentId || settlement.settlementId,
          orderId: order.id,
          paymentId: auditPaymentId,
          caseId: caseItem.id,
          summary: `Refund ${settlement.status} via ${settlement.destination} (${settlement.settlementId}) for order ${order.id}.`,
          details: {
            caseType: caseItem.type,
            caseStatus: caseItem.status,
            refundAmount: settlement.amount,
            refundDestination: settlement.destination,
            refundDestinationLabel: REFUND_DESTINATION_LABELS[settlement.destination] || settlement.destination,
            resolutionLabel: AFTER_SALES_RESOLUTION_LABELS[caseItem.resolution] || caseItem.resolution,
            settlementId: settlement.settlementId,
            refundStatus: settlement.status,
            duplicate: settlement.duplicate === true,
            gatewayRefundId: settlement.settlement && settlement.settlement.gatewayRefundId ? settlement.settlement.gatewayRefundId : "",
            paymentStatus: paymentUpdate && paymentUpdate.payment ? paymentUpdate.payment.status : settlement.status,
            refunded: settlement.refunded === true
          }
        });
      }

      persistAdminMutation(currentDb, [
        "orders",
        "payments",
        "afterSalesCases",
        "creditNotes",
        "paymentIdempotencyIntents",
        "adminAuditTrail",
        "users",
        "giftCards",
        "giftCardRedemptions",
        "paymentSourceReservations",
        "coinsLedger"
      ]);
      return {
        status: 200,
        body: {
          message: "After-sales case updated successfully.",
          caseItem: enrichAfterSalesCase(currentDb, caseItem),
          paymentUpdate,
          refundSettlement: settlement ? settlement.settlement : null,
          settlementId: settlement ? settlement.settlementId : "",
          summary: buildAfterSalesSummary(currentDb.afterSalesCases)
        }
      };
    });

    return res.status(committed.status).json(committed.body);
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.message || "Unable to update after-sales case."
    });
  }
});

router.get("/order-notifications", (req, res) => {
  const db = readDb();
  const notifications = listOrderNotifications(db, Number(req.query.limit || 100));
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

router.get("/phone-verification-automation", (req, res) => {
  const db = readDb();
  return res.json(getPhoneVerificationAutomationSnapshot(db, Number(req.query.limit || 50)));
});

router.patch("/phone-verification-automation/settings", requireAdminTwoFactorSession, piiEncryption, (req, res) => {
  const db = readDb();
  const currentSettings = ensurePhoneVerificationAutomationSettings(db);
  const channels = Array.isArray(req.body && req.body.channels) ? req.body.channels : [];
  if (Array.isArray(req.body && req.body.channels) && channels.length === 0) {
    return res.status(400).json({ message: "Select at least one reminder channel." });
  }

  const nextSettings = normalizePhoneVerificationAutomationSettings(
    {
      ...currentSettings,
      ...(req.body || {}),
      updatedAt: new Date().toISOString(),
      updatedBy: req.user && req.user.email ? req.user.email : "admin"
    },
    currentSettings
  );
  db.automationSettings.phoneVerificationReminder = nextSettings;
  writeDb(db);
  startPhoneVerificationAutomationScheduler();
  return res.json({
    message: "Phone verification automation settings saved.",
    ...getPhoneVerificationAutomationSnapshot(db, Number(req.query.limit || 50))
  });
});

router.post("/phone-verification-automation/run", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const result = await executePhoneVerificationAutomationJob({
    limit: Number(req.body && req.body.limit ? req.body.limit : 25),
    actor: req.user && req.user.email ? req.user.email : "admin",
    trigger: "admin"
  });
  return res.status(result.status || 200).json({
    message: result.message,
    run: result,
    ...(result.snapshot || {})
  });
});

router.post("/order-notifications/:id/resend", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const db = readDb();
  const result = await resendOrderNotification(db, req.params.id, {
    triggeredBy: "admin-resend",
    triggeredFrom: "admin-dashboard"
  });
  if (!result.ok) {
    if (result.notification) {
      writeDb(db);
    }
    return res.status(result.status || 500).json({
      message: result.message || "Unable to resend notification.",
      notification: result.notification || null
    });
  }
  recordAdminAudit(db, req, {
    category: "notification",
    actionKey: "order_notification_resent",
    actionLabel: "Order notification resent",
    entityType: "order_notification",
    entityId: result.notification && result.notification.id ? result.notification.id : req.params.id,
    orderId: result.notification && result.notification.orderId ? result.notification.orderId : "",
    summary: `Resent ${String(result.notification && result.notification.channel ? result.notification.channel : "order")} notification${result.notification && result.notification.orderId ? ` for order ${result.notification.orderId}` : ""}.`,
    details: {
      channel: result.notification && result.notification.channel ? result.notification.channel : "",
      status: result.notification && result.notification.status ? result.notification.status : "",
      provider: result.notification && result.notification.provider ? result.notification.provider : "",
      eventKey: result.notification && result.notification.eventKey ? result.notification.eventKey : ""
    }
  });
  writeDb(db);
  return res.json({
    message: result.message,
    notification: result.notification
  });
});

router.get("/sales", (req, res) => {
  const db = readDb();
  const usersById = new Map(db.users.map((user) => [user.id, user]));
  const orderSource = isSqliteOrderPaymentQueriesEnabled() ? listSqliteOrders({}) : db.orders;
  const paidLikeOrders = orderSource.filter((order) => {
    const paymentStatus = normalizeOrderToken(order && order.paymentStatus);
    return paymentStatus === "paid" || paymentStatus === "authorized";
  });
  const salesOrders = paidLikeOrders
    .filter((order) => isRevenueEligibleOrder(order))
    .map((order) => {
      const customer = usersById.get(order.userId) || {};
      return {
        orderId: order.id,
        userId: order.userId,
        customerName: customer.name || "Unknown",
        customerEmail: customer.email || "N/A",
        itemCount: Array.isArray(order.items)
          ? order.items.reduce((sum, item) => sum + asNumber(item.quantity || 1), 0)
          : 0,
        total: asNumber(order.total),
        paymentStatus: order.paymentStatus || "pending",
        orderStatus: order.status || "processing",
        createdAt: order.createdAt || null
      };
    })
    .sort((a, b) => {
      const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return bTime - aTime;
    });

  const totalRevenue = salesOrders.reduce((sum, sale) => sum + asNumber(sale.total), 0);
  return res.json({
    ok: true,
    generatedAt: new Date().toISOString(),
    count: salesOrders.length,
    totalRevenue,
    averageOrderValue: salesOrders.length > 0 ? totalRevenue / salesOrders.length : 0,
    excludedRevenueOrders: Math.max(0, paidLikeOrders.length - salesOrders.length),
    revenueExcludedStatuses: REVENUE_EXCLUDED_ORDER_STATUSES.slice(),
    sales: salesOrders
  });
});

router.get("/catalog", (req, res) => {
  const db = readDb();
  const productSource = isSqliteProductQueriesEnabled() ? listSqliteProducts({ status: "all" }) : db.products;
  const inventorySettings = normalizeInventorySettings(db.inventorySettings, productSource);
  const products = productSource
    .map((product) => ({
      categoryToken: normalizeCategoryToken(product.category || "other"),
      id: product.id,
      name: product.name,
      brand: product.brand,
      category: product.category || "other",
      segment: product.segment || "b2c",
      price: asNumber(product.price),
      listPrice: asNumber(product.listPrice || product.price),
      stock: asNumber(product.stock),
      rating: asNumber(product.rating),
      moq: asNumber(product.moq || 0),
      sku: String(product.sku || ""),
      status: String(product.status || "active"),
      fulfillment: String(product.fulfillment || "fbm"),
      featured: Boolean(product.featured),
      description: String(product.description || ""),
      keywords: Array.isArray(product.keywords) ? product.keywords : [],
      collections: normalizeCollectionValues(product.collections, product.category),
      image: String(product.image || "")
    }))
    .map((product) => ({
      ...product,
      lowStockThreshold: normalizeThreshold(
        inventorySettings.categoryThresholds[product.categoryToken],
        inventorySettings.defaultLowStockThreshold
      ),
      discountPercent: product.listPrice > 0 && product.listPrice > product.price
        ? Number((((product.listPrice - product.price) / product.listPrice) * 100).toFixed(1))
        : 0,
      inventoryStatus: product.stock <= 0
        ? "out"
        : (product.stock <= normalizeThreshold(
          inventorySettings.categoryThresholds[product.categoryToken],
          inventorySettings.defaultLowStockThreshold
        ) ? "low" : "healthy")
    }))
    .map(({ categoryToken, ...product }) => product)
    .sort((a, b) => a.name.localeCompare(b.name));

  const totalInventoryValue = products.reduce((sum, item) => sum + item.price * item.stock, 0);
  return res.json({
    count: products.length,
    totalInventoryValue,
    inventorySettings,
    products
  });
});

router.get("/inventory-settings", (req, res) => {
  const db = readDb();
  const productSource = isSqliteProductQueriesEnabled() ? listSqliteProducts({ status: "all" }) : db.products;
  return res.json(normalizeInventorySettings(db.inventorySettings, productSource));
});

router.patch("/inventory-settings", requireAdminTwoFactorSession, piiEncryption, (req, res) => {
  const db = readDb();
  const productSource = isSqliteProductQueriesEnabled() ? listSqliteProducts({ status: "all" }) : db.products;
  const nextSettings = normalizeInventorySettings(req.body || {}, productSource);
  db.inventorySettings = nextSettings;
  recordAdminAudit(db, req, {
    category: "catalog",
    actionKey: "inventory_settings_updated",
    actionLabel: "Inventory settings updated",
    entityType: "inventory_settings",
    entityId: "default",
    summary: `Inventory thresholds updated. Default low stock ${nextSettings.defaultLowStockThreshold}, restock target ${nextSettings.restockTarget}.`,
    details: {
      defaultLowStockThreshold: nextSettings.defaultLowStockThreshold,
      restockTarget: nextSettings.restockTarget,
      categoryThresholdCount: Object.keys(nextSettings.categoryThresholds || {}).length
    }
  });
  writeDb(db);
  return res.json(nextSettings);
});

/**
 * Phase 95 - Seller Central Alert Center feed.
 * Admin-only (session guard is enforced by the router) and never cached so a
 * restock or threshold change is reflected immediately. Respects the
 * configurable default/category low-stock thresholds.
 */
router.get("/inventory/alerts", (req, res) => {
  const db = readDb();
  const productSource = isSqliteProductQueriesEnabled() ? listSqliteProducts({ status: "all" }) : db.products;
  const settings = normalizeInventorySettings(db.inventorySettings, productSource);
  const alerts = buildInventoryAlerts(productSource, settings);
  return res.json({
    ok: true,
    generatedAt: new Date().toISOString(),
    threshold: alerts.threshold,
    restockTarget: alerts.restockTarget,
    categoryThresholds: alerts.categoryThresholds,
    counts: alerts.counts,
    alerts: alerts.alerts,
    lowStock: alerts.lowStock,
    outOfStock: alerts.outOfStock,
    healthy: alerts.healthy
  });
});

/**
 * Phase 95 - bulk catalogue editor endpoint.
 * 2FA-gated, validates every operation before touching a product, writes one
 * audit entry with the targeted product ids and invalidates the public
 * catalog cache once.
 */
router.post("/products/bulk-update", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const result = await withWriteLock(async () => {
    const db = readDb();
    const validation = validateBulkUpdatePayload(req.body || {});
    if (!validation.ok) {
      return {
        ok: false,
        status: 400,
        code: "INVALID_BULK_UPDATE",
        errors: validation.errors,
        message: validation.errors[0]
      };
    }
    const applied = applyBulkUpdate(Array.isArray(db.products) ? db.products : [], validation);
    if (!applied.ok) {
      return applied;
    }
    recordAdminAudit(db, req, {
      category: "catalog",
      actionKey: "products_bulk_updated",
      actionLabel: "Products bulk updated",
      entityType: "product_bulk",
      entityId: validation.ids.slice(0, 3).join(","),
      targetIds: validation.ids,
      summary: `Bulk updated ${applied.updatedCount} product(s).`,
      details: {
        productIds: validation.ids,
        updatedCount: applied.updatedCount,
        ...(validation.price ? { price: validation.price } : {}),
        ...(validation.discountPercent !== undefined ? { discountPercent: validation.discountPercent } : {}),
        ...(validation.stock ? { stock: validation.stock } : {})
      }
    });
    writeDb(db);
    const invalidatedEntries = catalogCache.invalidate("admin-products-bulk-update");
    return {
      ok: true,
      status: 200,
      updatedCount: applied.updatedCount,
      cacheInvalidatedEntries: invalidatedEntries,
      changes: applied.changes
    };
  });

  if (!result.ok) {
    return res.status(result.status || 400).json({
      ...(result.code ? { code: result.code } : {}),
      ...(result.errors ? { errors: result.errors } : {}),
      ...(result.missingIds ? { missingIds: result.missingIds } : {}),
      message: result.message || "Unable to apply this bulk update."
    });
  }
  return res.json({
    ok: true,
    updatedCount: result.updatedCount,
    cacheInvalidatedEntries: result.cacheInvalidatedEntries,
    changes: result.changes
  });
});

/**
 * Phase 83 — lean-launch restock endpoint.
 * Stock must be a non-negative integer; `lowStockThreshold` is optional and
 * defaults to the per-product lean-launch value of 1. Every accepted mutation
 * is written to the admin audit trail and invalidates the public catalog cache
 * so the storefront sees the new stock immediately.
 */
router.patch("/products/:id/stock", requireAdminTwoFactorSession, piiEncryption, (req, res) => {
  const db = readDb();
  const productId = String(req.params.id || "").trim();
  const product = (Array.isArray(db.products) ? db.products : [])
    .find((entry) => String(entry && entry.id || "") === productId);
  if (!product) {
    return res.status(404).json({
      code: "PRODUCT_NOT_FOUND",
      message: "This product is not in the ElectroMart catalog."
    });
  }

  const validation = validateStockUpdate(req.body || {});
  if (!validation.ok) {
    return res.status(400).json({
      code: "INVALID_STOCK_UPDATE",
      message: "Enter a whole number of units (0 or more) for stock.",
      errors: validation.errors
    });
  }

  const previousStock = Number(product.stock || 0);
  const previousThreshold = product.lowStockThreshold;
  product.stock = validation.stock;
  if (validation.lowStockThreshold !== undefined) {
    product.lowStockThreshold = validation.lowStockThreshold;
  }
  const stockState = classifyStockState(product);
  const restored = previousStock <= 0 && validation.stock > 0;

  recordAdminAudit(db, req, {
    category: "catalog",
    actionKey: "product_stock_updated",
    actionLabel: "Product stock updated",
    entityType: "product",
    entityId: productId,
    summary: `${product.name || "Product"} stock set to ${product.stock} (was ${previousStock}). Status: ${stockState.status}.`,
    details: {
      previousStock,
      stock: product.stock,
      previousLowStockThreshold: previousThreshold === undefined ? null : previousThreshold,
      lowStockThreshold: stockState.lowStockThreshold,
      status: stockState.status,
      restored
    }
  });
  writeDb(db);
  const invalidatedEntries = catalogCache.invalidate("admin-product-stock-update");

  return res.json({
    ok: true,
    cacheInvalidatedEntries: invalidatedEntries,
    product: {
      id: productId,
      name: String(product.name || ""),
      sku: String(product.sku || ""),
      stock: stockState.stock,
      lowStockThreshold: stockState.lowStockThreshold,
      status: stockState.status
    },
    previous: {
      stock: previousStock,
      lowStockThreshold: previousThreshold === undefined ? null : previousThreshold
    },
    restored
  });
});

router.get("/analytics", (req, res) => {
  const db = readDb();
  ensureBackInStockCollections(db);
  const productSource = isSqliteProductQueriesEnabled() ? listSqliteProducts({ status: "all" }) : db.products;
  const orderSource = isSqliteOrderPaymentQueriesEnabled() ? listSqliteOrders({}) : db.orders;
  const paidOrders = orderSource.filter((order) => isRevenueEligibleOrder(order));
  const totalRevenue = paidOrders.reduce((sum, order) => sum + asNumber(order.total), 0);
  const totalOrders = orderSource.length;
  const deliveredOrders = orderSource.filter((order) => order.status === "delivered").length;
  const cancelledOrders = orderSource.filter((order) => order.status === "cancelled").length;
  const openBackInStockRequests = db.backInStockRequests.filter((item) => String(item.status || "open") === "open").length;

  const todayKey = isoDay(new Date());
  const ordersToday = orderSource.filter((order) => order.createdAt && isoDay(new Date(order.createdAt)) === todayKey).length;

  return res.json({
    kpis: {
      averageOrderValue: paidOrders.length ? totalRevenue / paidOrders.length : 0,
      paidOrders: paidOrders.length,
      deliveredRate: totalOrders ? (deliveredOrders / totalOrders) * 100 : 0,
      cancellationRate: totalOrders ? (cancelledOrders / totalOrders) * 100 : 0,
      ordersToday,
      revenueLast7Days: buildRevenueSeries(paidOrders, 7).reduce((sum, slot) => sum + slot.revenue, 0),
      openBackInStockRequests
    },
    ordersByStatus: countBy(
      orderSource,
      (order) => order.status || "processing",
      ["processing", "shipped", "delivered", "cancelled"]
    ),
    paymentsByMethod: countBy(db.payments, (payment) => payment.method || "unknown"),
    revenueLast7Days: buildRevenueSeries(paidOrders, 7),
    topProducts: topProducts(paidOrders)
  });
});

router.get("/back-in-stock/requests", (req, res) => {
  const db = readDb();
  ensureBackInStockCollections(db);
  const requests = listBackInStockRequests(db, {
    search: req.query.search || "",
    status: req.query.status || "all"
  });
  const demandByProduct = getBackInStockDemandSummary(db).slice(0, 12);
  const statusCounts = {
    open: 0,
    notified: 0,
    queued: 0,
    closed: 0,
    unsubscribed: 0
  };
  db.backInStockRequests.forEach((item) => {
    const key = String(item.status || "open");
    statusCounts[key] = (statusCounts[key] || 0) + 1;
  });

  const recentNotifications = [...db.backInStockNotifications]
    .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
    .slice(0, 20);

  return res.json({
    count: requests.length,
    requests,
    demandByProduct,
    statusCounts,
    recentNotifications
  });
});

router.post("/back-in-stock/notify/:productId", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const db = readDb();
  ensureBackInStockCollections(db);
  const productId = String(req.params.productId || "");
  const product = isSqliteProductQueriesEnabled()
    ? getSqliteProductById(productId)
    : db.products.find((item) => String(item.id) === productId);
  if (!product) {
    return res.status(404).json({ message: "Product not found." });
  }
  if (asNumber(product.stock) <= 0) {
    return res.status(400).json({ message: "Cannot send notifications while product is out of stock." });
  }

  try {
    const summary = await dispatchBackInStockNotifications(db, product, {
      triggeredBy: "manual-notify",
      triggeredFrom: "admin-dashboard"
    });
    writeDb(db);
    return res.json({
      message: `Notifications processed. Sent: ${summary.sent}, Queued: ${summary.queued}, Failed: ${summary.failed}.`,
      summary
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Unable to process notifications." });
  }
});

router.patch("/back-in-stock/requests/:id/status", requireAdminTwoFactorSession, piiEncryption, (req, res) => {
  const db = readDb();
  ensureBackInStockCollections(db);
  const result = setBackInStockRequestStatus(db, req.params.id, req.body && req.body.status);
  if (!result.ok) {
    return res.status(result.status || 400).json({ message: result.message || "Unable to update request status." });
  }
  writeDb(db);
  return res.json(result.request);
});

router.post("/media/upload-drive", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const payload = req.body || {};
  const files = Array.isArray(payload.files) ? payload.files : [];
  const folderId = String(payload.folderId || "").trim();
  const category = String(payload.category || "").trim();

  if (!files.length) {
    return res.status(400).json({ message: "files array is required" });
  }
  if (files.length > MAX_MEDIA_UPLOAD_ITEMS) {
    return res.status(400).json({ message: `Maximum ${MAX_MEDIA_UPLOAD_ITEMS} files allowed per upload.` });
  }
  if (!isDriveConfigured()) {
    return res.status(503).json({
      message: "Google Drive upload is not configured. Set service account env variables on backend."
    });
  }

  try {
    const uploaded = [];

    for (let index = 0; index < files.length; index += 1) {
      const item = files[index] || {};
      const fileName = String(item.name || `upload-${Date.now()}-${index + 1}`).trim();
      const { mimeType: fromDataUrlMime, buffer } = parseDataUrl(item.dataUrl);
      const mimeType = String(item.mimeType || fromDataUrlMime || "application/octet-stream").toLowerCase();
      const maxBytes = readUploadMaxBytes(mimeType);

      if (buffer.length > maxBytes) {
        const maxMb = Math.round(maxBytes / (1024 * 1024));
        return res.status(413).json({ message: `"${fileName}" exceeds ${maxMb} MB upload limit.` });
      }

      const record = await uploadBufferToDrive({
        buffer,
        mimeType,
        fileName,
        parentFolderId: folderId,
        category
      });

      uploaded.push({
        id: record.id,
        name: record.name,
        mimeType: record.mimeType,
        size: record.size,
        url: record.directUrl,
        webViewLink: record.webViewLink
      });
    }

    return res.status(201).json({
      count: uploaded.length,
      uploaded
    });
  } catch (error) {
    const code = String(error && error.code ? error.code : "");
    if (code === "DRIVE_DEPENDENCY_MISSING") {
      return res.status(500).json({ message: "Install backend dependency: npm install googleapis" });
    }
    if (code === "DRIVE_NOT_CONFIGURED") {
      return res.status(503).json({ message: error.message || "Google Drive is not configured." });
    }
    return res.status(500).json({ message: error.message || "Google Drive upload failed." });
  }
});

router.patch("/orders/:id/shipment", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  try {
    const committed = await withWriteLock(async () => {
      const currentDb = readDb();
      const currentOrder = currentDb.orders.find((item) => item.id === req.params.id);
      if (!currentOrder) {
        throw createHttpError(404, "Order not found");
      }

      const validation = validateShipmentUpdate(req.body, currentOrder);
      if (!validation.ok) {
        throw createHttpError(validation.status || 400, validation.message);
      }

      const {
        status,
        courierName,
        trackingNumber,
        estimatedDelivery,
        note,
        location
      } = validation.value;

      if (status === "cancelled") {
        throw createHttpError(400, "Use the order status endpoint to cancel an order.");
      }

      const previousStatus = String(currentOrder.status || "processing");
      const paymentStatus = String(currentOrder.paymentStatus || "pending").toLowerCase();
      if (previousStatus === "cancelled") {
        throw createHttpError(409, "Cancelled orders cannot be re-opened from Seller Central.");
      }
      if (
        ["packed", "shipped", "out_for_delivery", "delivered"].includes(status)
        && !isOrderPaymentCleared(currentOrder)
      ) {
        throw createHttpError(409, `Cannot mark this order as ${status} while payment is ${paymentStatus || "pending"}.`);
      }

      const at = new Date().toISOString();
      currentOrder.courierName = courierName || currentOrder.courierName || "";
      currentOrder.courier = currentOrder.courierName;
      currentOrder.trackingNumber = trackingNumber || "";
      currentOrder.estimatedDelivery = estimatedDelivery || "";
      if (status !== previousStatus) {
        currentOrder.status = status;
        currentOrder.statusHistory = appendOrderStatusEvent(currentOrder, status, at);
      } else {
        currentOrder.statusHistory = withNormalizedOrderStatusHistory(currentOrder).statusHistory;
      }
      if (status === "delivered" && !currentOrder.deliveredAt) {
        currentOrder.deliveredAt = at;
      }

      const event = buildTrackingEvent({
        status,
        at,
        note,
        location,
        courierName: currentOrder.courierName,
        trackingNumber: currentOrder.trackingNumber,
        source: "seller-central"
      });
      const existingEvents = Array.isArray(currentOrder.trackingEvents) ? currentOrder.trackingEvents : [];
      currentOrder.trackingEvents = [
        ...existingEvents.filter((item) => normalizeShipmentStatus(item && item.status) !== status),
        event
      ].filter(Boolean);
      currentOrder.updatedAt = at;

      // Phase 85: credit loyalty points once when the order reaches Delivered.
      const loyaltyCredit = status === "delivered"
        ? creditLoyaltyForDeliveredOrder(currentDb, currentOrder, { at })
        : null;
      // Phase 99: 2% back in ElectroMart Coins once per delivered order.
      const coinCredit = status === "delivered"
        ? creditCoinsForDeliveredOrder(currentDb, currentOrder, { at })
        : null;

      ensurePaymentOutboxCollection(currentDb);
      const outboxEntry = status !== previousStatus
        ? enqueueNotificationOutbox(currentDb, {
          orderId: currentOrder.id,
          eventKey: status,
          userId: currentOrder.userId,
          triggeredBy: "admin-shipment-update",
          triggeredFrom: "seller-central-orders"
        })
        : null;
      const notification = outboxEntry
        ? { queued: true, outboxId: outboxEntry.id }
        : { delivered: false, skipped: true, reason: "status-unchanged" };

      recordAdminAudit(currentDb, req, {
        category: "order",
        actionKey: "order_shipment_updated",
        actionLabel: "Order shipment updated",
        entityType: "order",
        entityId: currentOrder.id,
        orderId: currentOrder.id,
        summary: `Shipment for ${currentOrder.id} moved from ${previousStatus} to ${status}.`,
        details: {
          previousStatus,
          status,
          courierName: currentOrder.courierName,
          trackingNumber: currentOrder.trackingNumber,
          estimatedDelivery: currentOrder.estimatedDelivery,
          notificationStatus: notification && notification.failed
            ? "failed"
            : notification && notification.skipped
              ? "skipped"
              : notification && notification.delivered
                ? "sent"
                : "none"
        }
      });

      persistAdminMutation(currentDb, [
        "orders",
        "orderNotifications",
        "paymentOutbox",
        "adminAuditTrail",
        "users",
        ...(loyaltyCredit && loyaltyCredit.credited ? ["loyaltyLedger"] : []),
        ...(coinCredit && coinCredit.credited ? ["coinsLedger"] : [])
      ]);

      return {
        outboxId: outboxEntry ? outboxEntry.id : "",
        status: 200,
        body: {
          ...withNormalizedOrderStatusHistory(currentOrder),
          ...normalizeTracking(currentOrder),
          notification,
          ...(loyaltyCredit ? {
            loyalty: {
              credited: Boolean(loyaltyCredit.credited),
              duplicate: Boolean(loyaltyCredit.duplicate),
              points: Number(loyaltyCredit.points || 0),
              balance: loyaltyCredit.balance !== undefined ? Number(loyaltyCredit.balance) : undefined
            }
          } : {}),
          ...(coinCredit ? {
            coins: {
              credited: Boolean(coinCredit.credited),
              duplicate: Boolean(coinCredit.duplicate),
              coins: Number(coinCredit.coins || 0),
              balance: coinCredit.balance !== undefined ? Number(coinCredit.balance) : undefined
            }
          } : {})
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
    return res.status(committed.status).json(committed.body);
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.message || "Unable to update shipment tracking."
    });
  }
});

router.patch("/orders/:id/status", requireAdminTwoFactorSession, piiEncryption, async (req, res) => {
  const { status } = req.body || {};
  const allowed = ["processing", "packed", "shipped", "out_for_delivery", "delivered", "cancelled"];
  if (!allowed.includes(status)) {
    return res.status(400).json({ message: "Invalid status" });
  }

  const db = readDb();
  const order = db.orders.find((item) => item.id === req.params.id);
  if (!order) {
    return res.status(404).json({ message: "Order not found" });
  }

  const previousStatus = String(order.status || "processing");
  const paymentStatus = String(order.paymentStatus || "pending").toLowerCase();
  if ((status === "shipped" || status === "delivered") && !isOrderPaymentCleared(order)) {
    return res.status(409).json({
      message: `Cannot mark this order as ${status} while payment is ${paymentStatus || "pending"}.`
    });
  }
  if (previousStatus === "cancelled" && status !== "cancelled") {
    if (paymentStatus === "refunded" || paymentStatus === "refund_pending") {
      return res.status(409).json({
        message: "Refunded orders cannot be re-opened. Ask the customer to place a fresh order."
      });
    }
    if (paymentStatus === "failed" || paymentStatus === "cancelled" || paymentStatus === "pending") {
      return res.status(409).json({
        message: "This cancelled order does not have a cleared payment state and should not be re-opened."
      });
    }
  }

  const idempotencyKey = resolveIdempotencyKey(req, `admin-order-cancel:${String(order.id || "").trim()}`);
  let refundGatewayResult = null;
  let cancellationGatewayPaymentId = "";
  if (previousStatus !== "cancelled" && status === "cancelled") {
    const latestPayment = getLatestPaymentForOrder(db, order.id);
    if (latestPayment && latestPayment.provider === "razorpay" && latestPayment.status === "captured" && !isRazorpayEnabled()) {
      return res.status(503).json({ message: "Razorpay refund is not configured on this backend." });
    }
    if (latestPayment && latestPayment.provider === "razorpay" && latestPayment.status === "captured" && isRazorpayEnabled()) {
      const gatewayPaymentId = String(latestPayment && latestPayment.metadata && latestPayment.metadata.gatewayPaymentId ? latestPayment.metadata.gatewayPaymentId : "").trim();
      if (!gatewayPaymentId) {
        return res.status(409).json({ message: "Gateway payment reference missing for refund." });
      }
      cancellationGatewayPaymentId = gatewayPaymentId;
      await withWriteLock(async () => {
        const intentDb = readDb();
        ensurePaymentIdempotencyIntentCollection(intentDb);
        beginPaymentIntent(intentDb, {
          key: idempotencyKey,
          operation: "admin_order_cancel_refund",
          paymentId: latestPayment.id || "",
          orderId: order.id,
          amount: Number(latestPayment.amountCaptured || latestPayment.amount || 0),
          currency: latestPayment.currency || "INR",
          provider: latestPayment.provider || "razorpay",
          gatewayPaymentId
        });
        persistAdminMutation(intentDb, ["paymentIdempotencyIntents"]);
      });
      try {
        const gatewayRefund = await createRazorpayRefund(gatewayPaymentId, {
          amount: latestPayment.amountCaptured || latestPayment.amount,
          idempotencyKey,
          notes: {
            internalOrderId: String(order.id || "").slice(0, 40),
            internalPaymentId: String(latestPayment.id || "").slice(0, 40)
          }
        });
        refundGatewayResult = mapRazorpayRefundEntity(gatewayRefund);
      } catch (error) {
        await withWriteLock(async () => {
          const failedDb = readDb();
          ensurePaymentIdempotencyIntentCollection(failedDb);
          failPaymentIntent(failedDb, idempotencyKey, error);
          persistAdminMutation(failedDb, ["paymentIdempotencyIntents"]);
        });
        return res.status(error.status || 502).json({
          message: error.message || "Unable to initiate payment refund for this cancellation."
        });
      }
    }
  }

  try {
    const committed = await withWriteLock(async () => {
      const currentDb = readDb();
      const currentOrder = currentDb.orders.find((item) => item.id === req.params.id);
      if (!currentOrder) {
        throw createHttpError(404, "Order not found");
      }

      const currentPreviousStatus = String(currentOrder.status || "processing");
      const currentPaymentStatus = String(currentOrder.paymentStatus || "pending").toLowerCase();
      if ((status === "shipped" || status === "delivered") && !isOrderPaymentCleared(currentOrder)) {
        throw createHttpError(409, `Cannot mark this order as ${status} while payment is ${currentPaymentStatus || "pending"}.`);
      }
      if (currentPreviousStatus === "cancelled" && status !== "cancelled") {
        if (currentPaymentStatus === "refunded" || currentPaymentStatus === "refund_pending") {
          throw createHttpError(409, "Refunded orders cannot be re-opened. Ask the customer to place a fresh order.");
        }
        if (currentPaymentStatus === "failed" || currentPaymentStatus === "cancelled" || currentPaymentStatus === "pending") {
          throw createHttpError(409, "This cancelled order does not have a cleared payment state and should not be re-opened.");
        }
        const reReserve = reReserveInventoryForOrder(currentDb, currentOrder, {
          reason: "admin-reopen",
          at: new Date().toISOString()
        });
        if (!reReserve.ok) {
          throw createHttpError(reReserve.status || 409, reReserve.message || "Unable to re-open order because stock is no longer available.");
        }
      }

      currentOrder.status = status;
      if (currentPreviousStatus !== status) {
        currentOrder.statusHistory = appendOrderStatusEvent(currentOrder, status);
      } else {
        currentOrder.statusHistory = withNormalizedOrderStatusHistory(currentOrder).statusHistory;
      }
      if (status === "delivered" && !currentOrder.deliveredAt) {
        currentOrder.deliveredAt = new Date().toISOString();
      }

      if (currentPreviousStatus !== "cancelled" && status === "cancelled") {
        const currentLatestPayment = getLatestPaymentForOrder(currentDb, currentOrder.id);
        if (
          currentLatestPayment
          && currentLatestPayment.provider === "razorpay"
          && currentLatestPayment.status === "captured"
          && !refundGatewayResult
        ) {
          throw createHttpError(409, "Payment state changed during cancellation. Retry the request.");
        }

        const cancelledAt = new Date().toISOString();
        releaseInventoryForOrder(currentDb, currentOrder, {
          reason: "admin-cancel",
          at: cancelledAt
        });
        const cancellationPayment = cancelOrderPayments(currentDb, currentOrder, {
          at: cancelledAt,
          refundGatewayResult
        });
        const cancellationRefundId = String(
          (refundGatewayResult && refundGatewayResult.gatewayRefundId)
          || (cancellationPayment && cancellationPayment.payment && cancellationPayment.payment.metadata && cancellationPayment.payment.metadata.gatewayRefundId)
          || ""
        );
        completePaymentIntent(currentDb, idempotencyKey, {
          gatewayRefundId: cancellationRefundId,
          gatewayPaymentId: cancellationGatewayPaymentId,
          responseStatus: 200
        });
      }

      // Phase 85: credit points once on Delivered and refund once on cancel.
      const loyaltyCredit = currentPreviousStatus !== status && status === "delivered"
        ? creditLoyaltyForDeliveredOrder(currentDb, currentOrder, {
          at: new Date().toISOString()
        })
        : null;
      const loyaltyRefund = currentPreviousStatus !== "cancelled" && status === "cancelled"
        ? refundLoyaltyForCancelledOrder(currentDb, currentOrder, {
          at: new Date().toISOString()
        })
        : null;
      // Phase 99: credit 2% Coins once on Delivered and refund once on cancel.
      const coinCredit = currentPreviousStatus !== status && status === "delivered"
        ? creditCoinsForDeliveredOrder(currentDb, currentOrder, {
          at: new Date().toISOString()
        })
        : null;
      const coinRefund = currentPreviousStatus !== "cancelled" && status === "cancelled"
        ? refundCoinsForCancelledOrder(currentDb, currentOrder, {
          at: new Date().toISOString()
        })
        : null;

      ensurePaymentOutboxCollection(currentDb);
      const outboxEntry = currentPreviousStatus !== status
        ? enqueueNotificationOutbox(currentDb, {
          orderId: currentOrder.id,
          eventKey: status,
          userId: currentOrder.userId,
          triggeredBy: "admin-order-status-update",
          triggeredFrom: "admin-dashboard"
        })
        : null;
      const notification = outboxEntry
        ? { queued: true, outboxId: outboxEntry.id }
        : { delivered: false, skipped: true, reason: "status-unchanged" };
      recordAdminAudit(currentDb, req, {
        category: "order",
        actionKey: "order_status_updated",
        actionLabel: "Order status updated",
        entityType: "order",
        entityId: currentOrder.id,
        orderId: currentOrder.id,
        summary: `Changed order ${currentOrder.id} from ${currentPreviousStatus} to ${status}.`,
        details: {
          previousStatus: currentPreviousStatus,
          status,
          paymentStatus: currentOrder.paymentStatus || "",
          notificationStatus: notification && notification.failed
            ? "failed"
            : notification && notification.skipped
              ? "skipped"
              : notification && notification.delivered
                ? "sent"
                : "none"
        }
      });
      if (currentPreviousStatus !== "cancelled" && status === "cancelled") {
        const refundedPayment = getLatestPaymentForOrder(currentDb, currentOrder.id);
        if (refundedPayment && (refundedPayment.status === "refund_pending" || refundedPayment.status === "refunded")) {
          recordAdminAudit(currentDb, req, {
            category: "refund",
            actionKey: "order_cancellation_refund_updated",
            actionLabel: "Cancellation refund updated",
            entityType: "payment",
            entityId: refundedPayment.id,
            orderId: currentOrder.id,
            paymentId: refundedPayment.id,
            summary: `Refund ${refundedPayment.status} for cancelled order ${currentOrder.id}.`,
            details: {
              paymentStatus: refundedPayment.status,
              amountRefunded: Number(refundedPayment.amountRefunded || 0),
              provider: refundedPayment.provider || "",
              method: refundedPayment.method || ""
            }
          });
        }
      }
      persistAdminMutation(currentDb, [
        "orders",
        "payments",
        "products",
        "orderNotifications",
        "paymentOutbox",
        "paymentIdempotencyIntents",
        "adminAuditTrail",
        "users",
        "giftCards",
        "giftCardRedemptions",
        "paymentSourceReservations",
        ...(loyaltyCredit && loyaltyCredit.credited ? ["loyaltyLedger"] : []),
        ...(loyaltyRefund && loyaltyRefund.refunded ? ["loyaltyLedger"] : []),
        ...(coinCredit && coinCredit.credited ? ["coinsLedger"] : []),
        ...(coinRefund && coinRefund.refunded ? ["coinsLedger"] : [])
      ]);
      return {
        outboxId: outboxEntry ? outboxEntry.id : "",
        status: 200,
        body: {
          ...withNormalizedOrderStatusHistory(currentOrder),
          notification,
          ...(loyaltyCredit ? {
            loyalty: {
              credited: Boolean(loyaltyCredit.credited),
              duplicate: Boolean(loyaltyCredit.duplicate),
              points: Number(loyaltyCredit.points || 0),
              balance: loyaltyCredit.balance !== undefined ? Number(loyaltyCredit.balance) : undefined
            }
          } : {}),
          ...(loyaltyRefund && loyaltyRefund.refunded
            ? { loyaltyRefund: { points: loyaltyRefund.points, balance: loyaltyRefund.balance } }
            : {}),
          ...(coinCredit ? {
            coins: {
              credited: Boolean(coinCredit.credited),
              duplicate: Boolean(coinCredit.duplicate),
              coins: Number(coinCredit.coins || 0),
              balance: coinCredit.balance !== undefined ? Number(coinCredit.balance) : undefined
            }
          } : {}),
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
    return res.status(committed.status).json(committed.body);
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.message || "Unable to update order status."
    });
  }
});

/* --------------------------------------------------------------------------
   Phase 131: Razorpay dispute queue, refund-failure acknowledgements,
   record-only settlements and lean daily reconciliation exports
   -------------------------------------------------------------------------- */
router.get("/payments/disputes", requireAdminTwoFactorSession, (req, res) => {
  const db = readDb();
  const payments = Array.isArray(db.payments) ? db.payments : [];
  const cases = [];
  payments.forEach((payment) => {
    if (!payment || typeof payment !== "object") {
      return;
    }
    const dispute = payment.dispute && typeof payment.dispute === "object" ? payment.dispute : null;
    const disputeStatus = String(payment.disputeStatus || (dispute && dispute.status) || "").trim().toLowerCase();
    if (dispute || disputeStatus || payment.disputeHold) {
      cases.push({
        kind: "dispute",
        paymentId: payment.id,
        orderId: payment.orderId || "",
        gatewayPaymentId: payment.metadata && payment.metadata.gatewayPaymentId ? payment.metadata.gatewayPaymentId : "",
        disputeId: dispute && dispute.id ? dispute.id : "",
        status: disputeStatus || "open",
        hold: Boolean(payment.disputeHold),
        amount: Number((dispute && dispute.amount) || payment.amount || 0),
        currency: String((dispute && dispute.currency) || payment.currency || "INR").toUpperCase(),
        reasonCode: dispute && dispute.reasonCode ? dispute.reasonCode : "",
        reasonDescription: dispute && dispute.reasonDescription ? dispute.reasonDescription : "",
        openedAt: dispute && dispute.createdAt ? dispute.createdAt : payment.createdAt || "",
        updatedAt: dispute && dispute.updatedAt ? dispute.updatedAt : payment.updatedAt || "",
        resolvedAt: dispute && dispute.resolvedAt ? dispute.resolvedAt : "",
        resolvedBy: dispute && dispute.resolvedBy ? dispute.resolvedBy : ""
      });
    }
    if (payment.refundReviewRequired || payment.refundFailure) {
      const failure = payment.refundFailure && typeof payment.refundFailure === "object" ? payment.refundFailure : {};
      cases.push({
        kind: "refund_failure",
        paymentId: payment.id,
        orderId: payment.orderId || "",
        gatewayPaymentId: payment.metadata && payment.metadata.gatewayPaymentId ? payment.metadata.gatewayPaymentId : "",
        refundId: failure.refundId || "",
        status: payment.refundReviewRequired ? "review_required" : String(failure.status || "failed"),
        hold: Boolean(payment.refundReviewRequired),
        amount: Number(failure.amount || 0),
        currency: String(payment.currency || "INR").toUpperCase(),
        code: failure.code || "",
        message: failure.message || "",
        receivedAt: failure.receivedAt || "",
        acknowledgedAt: failure.acknowledgedAt || "",
        acknowledgedBy: failure.acknowledgedBy || ""
      });
    }
  });
  return res.json({ ok: true, count: cases.length, cases });
});

router.patch("/payments/disputes/:paymentId/resolve", requireAdminTwoFactorSession, async (req, res) => {
  try {
    const result = await withWriteLock(async () => {
      const db = readDb();
      ensureAdminAuditTrailCollection(db);
      const payments = Array.isArray(db.payments) ? db.payments : [];
      const payment = payments.find((item) => item && item.id === req.params.paymentId);
      if (!payment) {
        return { status: 404, body: { ok: false, message: "Payment not found." } };
      }
      const order = (Array.isArray(db.orders) ? db.orders : []).find((item) => item && item.id === payment.orderId) || null;
      const status = normalizeDisputeStatus(req.body && req.body.status, "won");
      const hold = deriveDisputeHold(status);
      const at = new Date().toISOString();
      const existingDispute = payment.dispute && typeof payment.dispute === "object" ? payment.dispute : {};
      const resolution = String(req.body && req.body.resolution ? req.body.resolution : "").trim();
      const note = String(req.body && req.body.note ? req.body.note : "").trim();
      payment.dispute = {
        ...existingDispute,
        status,
        notes: note || existingDispute.notes || "",
        resolution,
        resolvedAt: at,
        resolvedBy: req.user && req.user.id ? req.user.id : "",
        updatedAt: at
      };
      payment.disputeStatus = status;
      payment.disputeHold = hold;
      payment.updatedAt = at;
      if (order) {
        order.disputeStatus = status;
        order.disputeHold = hold;
        order.disputeCaseId = payment.dispute.id || order.disputeCaseId || "";
        order.updatedAt = at;
      }
      recordAdminAudit(db, req, {
        category: "payment",
        actionKey: "payment_dispute_resolved",
        actionLabel: "Payment dispute resolved",
        entityType: "payment",
        entityId: payment.id,
        orderId: payment.orderId || "",
        paymentId: payment.id,
        caseId: payment.dispute.id || "",
        summary: `Dispute for payment ${payment.id} resolved as ${status}.`,
        details: {
          disputeId: payment.dispute.id || "",
          status,
          hold,
          resolution,
          note
        }
      });
      persistAdminMutation(db, ["payments", "orders", "adminAuditTrail"]);
      return {
        status: 200,
        body: {
          ok: true,
          payment,
          order,
          dispute: payment.dispute
        }
      };
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.message || "Unable to resolve payment dispute."
    });
  }
});

router.post("/payments/refund-failures/:paymentId/acknowledge", requireAdminTwoFactorSession, async (req, res) => {
  try {
    const result = await withWriteLock(async () => {
      const db = readDb();
      ensureAdminAuditTrailCollection(db);
      const payments = Array.isArray(db.payments) ? db.payments : [];
      const payment = payments.find((item) => item && item.id === req.params.paymentId);
      if (!payment) {
        return { status: 404, body: { ok: false, message: "Payment not found." } };
      }
      if (!payment.refundFailure && !payment.refundReviewRequired) {
        return { status: 409, body: { ok: false, message: "No refund failure is awaiting review for this payment." } };
      }
      const order = (Array.isArray(db.orders) ? db.orders : []).find((item) => item && item.id === payment.orderId) || null;
      const at = new Date().toISOString();
      const existingFailure = payment.refundFailure && typeof payment.refundFailure === "object" ? payment.refundFailure : {};
      const resolution = String(req.body && req.body.resolution ? req.body.resolution : "").trim();
      const note = String(req.body && req.body.note ? req.body.note : "").trim();
      payment.refundFailure = {
        ...existingFailure,
        acknowledgedAt: at,
        acknowledgedBy: req.user && req.user.id ? req.user.id : "",
        resolution,
        note
      };
      payment.refundReviewRequired = false;
      payment.updatedAt = at;
      if (order) {
        order.refundReviewRequired = false;
        order.updatedAt = at;
      }
      recordAdminAudit(db, req, {
        category: "refund",
        actionKey: "refund_failure_acknowledged",
        actionLabel: "Refund failure acknowledged",
        entityType: "payment",
        entityId: payment.id,
        orderId: payment.orderId || "",
        paymentId: payment.id,
        caseId: existingFailure.refundId || "",
        summary: `Refund failure for payment ${payment.id} acknowledged.`,
        details: {
          refundId: existingFailure.refundId || "",
          code: existingFailure.code || "",
          resolution,
          note
        }
      });
      persistAdminMutation(db, ["payments", "orders", "adminAuditTrail"]);
      return {
        status: 200,
        body: { ok: true, payment, order, refundFailure: payment.refundFailure }
      };
    });
    return res.status(result.status).json(result.body);
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.message || "Unable to acknowledge refund failure."
    });
  }
});

router.get("/payments/settlements", requireAdminTwoFactorSession, (req, res) => {
  const db = readDb();
  const events = Array.isArray(db.paymentWebhookEvents) ? db.paymentWebhookEvents : [];
  const settlements = events
    .filter((entry) => entry && entry.event === "settlement.processed" && entry.settlementSummary)
    .map((entry) => ({
      eventId: entry.id,
      eventStatus: entry.status,
      processedAt: entry.processedAt || entry.updatedAt || "",
      ...entry.settlementSummary
    }));
  return res.json({ ok: true, count: settlements.length, settlements });
});

router.get("/payments/reconciliation", requireAdminTwoFactorSession, async (req, res) => {
  try {
    const requestedDate = req.query && req.query.date ? String(req.query.date).trim() : "";
    if (requestedDate && !isValidReportDate(requestedDate)) {
      return res.status(400).json({ ok: false, code: "INVALID_REPORT_DATE", message: "date must be a valid YYYY-MM-DD value." });
    }
    const format = String(req.query && req.query.format ? req.query.format : "json").trim().toLowerCase() || "json";
    if (format !== "json" && format !== "csv") {
      return res.status(400).json({ ok: false, code: "INVALID_REPORT_FORMAT", message: "format must be json or csv." });
    }
    const result = await withWriteLock(async () => {
      const db = readDb();
      ensureAdminAuditTrailCollection(db);
      const report = buildDailyReconciliationReport(db, { date: requestedDate || undefined });
      if (report.alerts.length > 0) {
        recordAdminAudit(db, req, {
          category: "payment",
          actionKey: "payment_reconciliation_mismatch_alert",
          actionLabel: "Payment reconciliation mismatch alert",
          entityType: "report",
          entityId: `reconciliation-${report.date}`,
          status: "warning",
          summary: `Daily payment reconciliation for ${report.date} found ${report.summary.mismatchCount} mismatched order(s).`,
          details: {
            reportDate: report.date,
            mismatchCount: report.summary.mismatchCount,
            alertCount: report.summary.alertCount,
            mismatchCodes: report.summary.mismatchCodes
          }
        });
        persistAdminMutation(db, ["adminAuditTrail"]);
      }
      return { report };
    });
    if (format === "csv") {
      const csv = buildReconciliationCsv(result.report);
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="electromart-payment-reconciliation-${result.report.date}.csv"`);
      return res.status(200).send(csv);
    }
    return res.status(200).json({ ok: true, report: result.report });
  } catch (error) {
    return res.status(error.status || 500).json({
      message: error.message || "Unable to build payment reconciliation report."
    });
  }
});

module.exports = router;
