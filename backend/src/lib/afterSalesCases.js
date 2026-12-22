const { randomBytes, randomUUID } = require("crypto");

const AFTER_SALES_TYPES = new Set(["return", "refund", "exchange"]);
const AFTER_SALES_RESOLUTIONS = new Set(["return", "replacement", "refund"]);
const REFUND_DESTINATIONS = new Set(["original", "wallet", "coins"]);
const AFTER_SALES_REASONS = new Set([
  "damaged",
  "defective",
  "wrong_item",
  "missing_parts",
  "not_as_described",
  "no_longer_needed",
  "size_issue",
  "other"
]);

const FINAL_AFTER_SALES_STATUSES = new Set([
  "rejected",
  "refunded",
  "exchange_completed",
  "closed"
]);

const AFTER_SALES_STATUS_FLOW = {
  refund: new Set(["requested", "approved", "rejected", "refund_pending", "refunded", "closed"]),
  return: new Set(["requested", "approved", "rejected", "pickup_scheduled", "in_transit", "received", "refund_pending", "refunded", "closed"]),
  exchange: new Set(["requested", "approved", "rejected", "pickup_scheduled", "in_transit", "received", "exchange_processing", "exchange_shipped", "exchange_completed", "closed"])
};

const AFTER_SALES_STATUS_LABELS = {
  requested: "Requested",
  approved: "Approved",
  rejected: "Rejected",
  pickup_scheduled: "Pickup scheduled",
  in_transit: "In transit",
  received: "Received",
  refund_pending: "Refund pending",
  refunded: "Refunded",
  exchange_processing: "Exchange processing",
  exchange_shipped: "Exchange shipped",
  exchange_completed: "Exchange completed",
  closed: "Closed"
};

const AFTER_SALES_REASON_LABELS = {
  damaged: "Damaged item",
  defective: "Defective item",
  wrong_item: "Wrong item received",
  missing_parts: "Missing parts or accessories",
  not_as_described: "Not as described",
  no_longer_needed: "No longer needed",
  size_issue: "Size or fit issue",
  other: "Other"
};

const AFTER_SALES_RESOLUTION_LABELS = {
  return: "Return",
  replacement: "Replacement",
  refund: "Refund"
};

const REFUND_DESTINATION_LABELS = {
  original: "Original payment method",
  wallet: "ElectroMart Pay Wallet",
  coins: "ElectroMart Coins"
};

function toIsoDate(value) {
  const date = new Date(value || new Date().toISOString());
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString();
  }
  return date.toISOString();
}

function asMoney(value, fallback = 0) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return Number(fallback || 0);
  }
  return Number(parsed.toFixed(2));
}

function normalizeAfterSalesType(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "replacement") {
    return "exchange";
  }
  return AFTER_SALES_TYPES.has(raw) ? raw : "return";
}

function normalizeAfterSalesResolution(value, type = "return") {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "replacement" || raw === "exchange") {
    return "replacement";
  }
  if (raw === "refund") {
    return "refund";
  }
  if (raw === "return") {
    return "return";
  }
  const normalizedType = normalizeAfterSalesType(type);
  if (normalizedType === "exchange") {
    return "replacement";
  }
  if (normalizedType === "refund") {
    return "refund";
  }
  return "return";
}

function normalizeRefundDestination(value, fallback = "wallet") {
  const raw = String(value || "").trim().toLowerCase();
  if (["original", "source", "source-account", "source_account", "razorpay", "refund_original"].includes(raw)) {
    return "original";
  }
  if (["wallet", "pay", "electromart_pay", "wallet_balance", "refund_wallet"].includes(raw)) {
    return "wallet";
  }
  if (["coins", "coin", "electromart_coins", "refund_coins"].includes(raw)) {
    return "coins";
  }
  const normalizedFallback = String(fallback || "wallet").trim().toLowerCase();
  return REFUND_DESTINATIONS.has(normalizedFallback) ? normalizedFallback : "wallet";
}

function typeForResolution(resolution) {
  const normalized = normalizeAfterSalesResolution(resolution);
  if (normalized === "replacement") {
    return "exchange";
  }
  if (normalized === "refund") {
    return "refund";
  }
  return "return";
}

function normalizeAfterSalesReason(value) {
  const raw = String(value || "").trim().toLowerCase();
  return AFTER_SALES_REASONS.has(raw) ? raw : "other";
}

function normalizeAfterSalesStatus(value, type = "return") {
  const normalizedType = normalizeAfterSalesType(type);
  const raw = String(value || "").trim().toLowerCase();
  const allowed = AFTER_SALES_STATUS_FLOW[normalizedType];
  if (allowed && allowed.has(raw)) {
    return raw;
  }
  return "requested";
}

function getAfterSalesStatusesForType(type) {
  const normalizedType = normalizeAfterSalesType(type);
  return Array.from(AFTER_SALES_STATUS_FLOW[normalizedType] || []);
}

function generateRmaNumber(createdAt = new Date().toISOString(), seed = "") {
  const date = new Date(createdAt);
  const stamp = Number.isNaN(date.getTime())
    ? new Date().toISOString().slice(0, 10).replace(/-/g, "")
    : date.toISOString().slice(0, 10).replace(/-/g, "");
  const seedToken = String(seed || "").replace(/[^a-f0-9]/gi, "").toUpperCase();
  const token = seedToken.length >= 6
    ? seedToken.slice(0, 6)
    : randomBytes(3).toString("hex").toUpperCase();
  return `EM-RMA-${stamp}-${token}`;
}

function normalizePickupSlot(value) {
  if (!value) {
    return "";
  }
  if (typeof value === "object") {
    const source = value || {};
    const normalized = {
      date: String(source.date || source.pickupDate || "").trim().slice(0, 40),
      slot: String(source.slot || source.timeSlot || "").trim().slice(0, 40),
      label: String(source.label || "").trim().slice(0, 120)
    };
    if (!normalized.date && !normalized.slot && !normalized.label) {
      return "";
    }
    return normalized;
  }
  return String(value || "").trim().slice(0, 120);
}

function normalizePickupAddress(value) {
  if (!value) {
    return null;
  }
  if (typeof value === "object") {
    const source = value || {};
    const normalized = {
      fullName: String(source.fullName || source.name || "").trim().slice(0, 120),
      addressLine: String(source.addressLine || source.address || source.line1 || "").trim().slice(0, 240),
      city: String(source.city || "").trim().slice(0, 80),
      state: String(source.state || "").trim().slice(0, 80),
      pincode: String(source.pincode || source.pinCode || source.zip || "").trim().slice(0, 16),
      phone: String(source.phone || source.mobile || "").trim().slice(0, 32)
    };
    if (!Object.values(normalized).some(Boolean)) {
      return null;
    }
    return normalized;
  }
  const text = String(value || "").trim().slice(0, 400);
  return text || null;
}

function buildAfterSalesTimelineEntry(status, createdAt, note = "", overrides = {}) {
  const entry = {
    status: String(status || "").trim().toLowerCase(),
    label: String(overrides.label || AFTER_SALES_STATUS_LABELS[status] || status || "Update"),
    note: String(note || "").trim(),
    createdAt: toIsoDate(createdAt),
    actor: String(overrides.actor || "").trim() || "system"
  };
  if (overrides.details && typeof overrides.details === "object") {
    entry.details = { ...overrides.details };
  }
  return entry;
}

function normalizeAfterSalesCase(item = {}) {
  const rawType = String(item.type || "").trim().toLowerCase();
  const resolution = normalizeAfterSalesResolution(item.resolution, rawType || "return");
  const type = rawType && AFTER_SALES_TYPES.has(rawType)
    ? rawType
    : typeForResolution(resolution);
  const createdAt = toIsoDate(item.createdAt || new Date().toISOString());
  const status = normalizeAfterSalesStatus(item.status, type);
  const id = String(item.id || randomUUID());
  const rmaNumber = String(item.rmaNumber || "").trim() || generateRmaNumber(createdAt, id.replace(/-/g, ""));
  const timeline = Array.isArray(item.timeline) ? item.timeline : [];
  const normalizedTimeline = timeline
    .map((entry) => buildAfterSalesTimelineEntry(
      normalizeAfterSalesStatus(entry && entry.status, type),
      entry && entry.createdAt ? entry.createdAt : createdAt,
      entry && entry.note ? entry.note : "",
      {
        label: entry && entry.label ? entry.label : "",
        actor: entry && entry.actor ? entry.actor : "",
        details: entry && entry.details && typeof entry.details === "object" ? entry.details : null
      }
    ))
    .sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime());

  if (!normalizedTimeline.length) {
    normalizedTimeline.push(buildAfterSalesTimelineEntry(status, createdAt, item.note, {
      actor: item.requestedBy || "customer",
      details: {
        rmaNumber,
        resolution,
        refundDestination: normalizeRefundDestination(item.refundDestination, "wallet")
      }
    }));
  }

  return {
    id,
    rmaNumber,
    orderId: String(item.orderId || "").trim(),
    userId: String(item.userId || "").trim(),
    type,
    resolution,
    reason: normalizeAfterSalesReason(item.reason),
    status,
    requestedBy: String(item.requestedBy || "customer").trim().toLowerCase() || "customer",
    customerName: String(item.customerName || "").trim(),
    customerEmail: String(item.customerEmail || "").trim().toLowerCase(),
    customerMobile: String(item.customerMobile || "").trim(),
    refundAmount: asMoney(item.refundAmount, 0),
    currency: String(item.currency || "INR").trim().toUpperCase() || "INR",
    paymentMethod: String(item.paymentMethod || "").trim().toLowerCase(),
    refundDestination: normalizeRefundDestination(item.refundDestination, "wallet"),
    refundDestinationLabel: REFUND_DESTINATION_LABELS[normalizeRefundDestination(item.refundDestination, "wallet")],
    resolutionLabel: AFTER_SALES_RESOLUTION_LABELS[resolution],
    refundStatus: String(item.refundStatus || "").trim().toLowerCase(),
    refundedAt: item.refundedAt ? toIsoDate(item.refundedAt) : "",
    refundSettlementId: String(item.refundSettlementId || "").trim(),
    refundSettlement: item.refundSettlement && typeof item.refundSettlement === "object" ? { ...item.refundSettlement } : null,
    pickupSlot: normalizePickupSlot(item.pickupSlot),
    pickupAddress: normalizePickupAddress(item.pickupAddress),
    orderStatusAtRequest: String(item.orderStatusAtRequest || "").trim().toLowerCase(),
    note: String(item.note || "").trim(),
    adminNote: String(item.adminNote || "").trim(),
    resolutionNote: String(item.resolutionNote || "").trim(),
    items: Array.isArray(item.items) ? item.items : [],
    paymentUpdate: item.paymentUpdate && typeof item.paymentUpdate === "object" ? { ...item.paymentUpdate } : null,
    serialNumber: String(item.serialNumber || "").trim(),
    serialVerified: item.serialVerified === true,
    sealIntact: item.sealIntact === true,
    opened: item.opened === true,
    tamperSealAccepted: item.tamperSealAccepted === true,
    restockingFeeRate: asMoney(item.restockingFeeRate, 0),
    restockingFee: asMoney(item.restockingFee, 0),
    refundMethod: String(item.refundMethod || "").trim(),
    refundMethodLabel: String(item.refundMethodLabel || "").trim(),
    warehouseQcStatus: String(item.warehouseQcStatus || "").trim(),
    duplicateClaimKey: String(item.duplicateClaimKey || "").trim(),
    createdAt,
    updatedAt: toIsoDate(item.updatedAt || createdAt),
    timeline: normalizedTimeline
  };
}

function ensureAfterSalesCollections(db) {
  if (!Array.isArray(db.afterSalesCases)) {
    db.afterSalesCases = [];
    return db.afterSalesCases;
  }
  db.afterSalesCases = db.afterSalesCases.map((item) => normalizeAfterSalesCase(item));
  return db.afterSalesCases;
}

function isFinalAfterSalesStatus(status) {
  return FINAL_AFTER_SALES_STATUSES.has(String(status || "").trim().toLowerCase());
}

function resolveDeliveredWindowTimestamp(order) {
  const source = order && typeof order === "object" ? order : {};
  if (source.deliveredAt) {
    return source.deliveredAt;
  }
  const trackingEvents = Array.isArray(source.trackingEvents) ? source.trackingEvents : [];
  const deliveredTrackingEvent = trackingEvents.find(
    (entry) => String(entry && entry.status || "").trim().toLowerCase() === "delivered" && (entry.at || entry.timestamp)
  );
  if (deliveredTrackingEvent) {
    return deliveredTrackingEvent.at || deliveredTrackingEvent.timestamp;
  }
  const statusHistory = Array.isArray(source.statusHistory) ? source.statusHistory : [];
  const deliveredHistoryEvent = statusHistory.find(
    (entry) => String(entry && entry.status || "").trim().toLowerCase() === "delivered" && (entry.at || entry.timestamp)
  );
  if (deliveredHistoryEvent) {
    return deliveredHistoryEvent.at || deliveredHistoryEvent.timestamp;
  }
  return source.createdAt || source.orderedAt || "";
}

function canCustomerRequestAfterSalesForOrder(order, now = new Date()) {
  const source = order && typeof order === "object" ? order : {};
  const status = String(source.status || "").trim().toLowerCase();
  const paymentStatus = String(source.paymentStatus || "").trim().toLowerCase();
  if (!source.id || status !== "delivered") {
    return false;
  }
  if (paymentStatus !== "paid" && paymentStatus !== "authorized") {
    return false;
  }
  const anchorRaw = resolveDeliveredWindowTimestamp(source);
  const anchorMs = Date.parse(String(anchorRaw || ""));
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(String(now || ""));
  if (!Number.isFinite(anchorMs) || !Number.isFinite(nowMs)) {
    return false;
  }
  if (anchorMs > nowMs) {
    return false;
  }
  return (nowMs - anchorMs) <= (7 * 24 * 60 * 60 * 1000);
}

function getOpenAfterSalesCaseForOrder(db, orderId) {
  ensureAfterSalesCollections(db);
  const normalizedOrderId = String(orderId || "").trim();
  return db.afterSalesCases.find((item) => item.orderId === normalizedOrderId && !isFinalAfterSalesStatus(item.status)) || null;
}

function createAfterSalesCase(db, order, input = {}) {
  ensureAfterSalesCollections(db);
  if (!order || !order.id) {
    return {
      ok: false,
      status: 404,
      message: "Order not found."
    };
  }

  const existing = getOpenAfterSalesCaseForOrder(db, order.id);
  if (existing) {
    return {
      ok: false,
      status: 409,
      message: "An open after-sales case already exists for this order.",
      caseItem: existing
    };
  }

  const hasExplicitType = input.type !== undefined && input.type !== null && String(input.type).trim() !== "";
  const resolution = normalizeAfterSalesResolution(
    input.resolution,
    hasExplicitType ? input.type : "return"
  );
  const type = hasExplicitType ? normalizeAfterSalesType(input.type) : typeForResolution(resolution);
  const reason = normalizeAfterSalesReason(input.reason);
  const createdAt = toIsoDate(input.createdAt || new Date().toISOString());
  const id = randomUUID();
  const rmaNumber = generateRmaNumber(createdAt, id.replace(/-/g, ""));
  const refundDestination = normalizeRefundDestination(input.refundDestination, "wallet");
  const pickupSlot = normalizePickupSlot(input.pickupSlot);
  const pickupAddress = normalizePickupAddress(input.pickupAddress);
  const initialDetails = {
    rmaNumber,
    resolution,
    refundDestination,
    pickupSlot,
    pickupAddress
  };
  const caseItem = normalizeAfterSalesCase({
    id,
    rmaNumber,
    orderId: order.id,
    userId: order.userId,
    type,
    resolution,
    reason,
    status: "requested",
    requestedBy: input.requestedBy || "customer",
    customerName: input.customerName || "",
    customerEmail: input.customerEmail || "",
    customerMobile: input.customerMobile || "",
    refundAmount: input.refundAmount !== undefined ? input.refundAmount : order.total,
    currency: input.currency || "INR",
    paymentMethod: order.paymentMethod,
    refundDestination,
    pickupSlot,
    pickupAddress,
    orderStatusAtRequest: order.status,
    note: input.note || "",
    adminNote: input.adminNote || "",
    items: Array.isArray(order.items) ? order.items : [],
    createdAt,
    updatedAt: createdAt,
    timeline: [
      buildAfterSalesTimelineEntry("requested", createdAt, input.note, {
        actor: input.requestedBy || "customer",
        details: initialDetails
      }),
      buildAfterSalesTimelineEntry("requested", createdAt, `RMA ${rmaNumber} issued for ${AFTER_SALES_RESOLUTION_LABELS[resolution] || resolution} (${REFUND_DESTINATION_LABELS[refundDestination] || refundDestination}).`, {
        actor: "system",
        label: "RMA issued",
        details: initialDetails
      })
    ]
  });

  db.afterSalesCases.push(caseItem);
  return {
    ok: true,
    status: 201,
    caseItem
  };
}

function updateAfterSalesCase(caseItem, input = {}) {
  const normalizedCase = normalizeAfterSalesCase(caseItem);
  const allowedStatuses = getAfterSalesStatusesForType(normalizedCase.type);
  const rawNextStatus = String(input.status || "").trim().toLowerCase();
  if (!allowedStatuses.includes(rawNextStatus)) {
    return {
      ok: false,
      status: 400,
      message: "Invalid after-sales status for this case type."
    };
  }
  const nextStatus = normalizeAfterSalesStatus(rawNextStatus, normalizedCase.type);

  const updatedAt = toIsoDate(input.updatedAt || new Date().toISOString());
  const nextAdminNote = input.adminNote !== undefined ? String(input.adminNote || "").trim() : normalizedCase.adminNote;
  const nextResolutionNote = input.resolutionNote !== undefined ? String(input.resolutionNote || "").trim() : normalizedCase.resolutionNote;
  const nextRefundAmount = input.refundAmount !== undefined
    ? asMoney(input.refundAmount, normalizedCase.refundAmount)
    : normalizedCase.refundAmount;
  const nextResolution = input.resolution !== undefined
    ? normalizeAfterSalesResolution(input.resolution, normalizedCase.type)
    : normalizedCase.resolution;
  const nextRefundDestination = input.refundDestination !== undefined
    ? normalizeRefundDestination(input.refundDestination, normalizedCase.refundDestination)
    : normalizedCase.refundDestination;
  const nextPickupSlot = input.pickupSlot !== undefined ? normalizePickupSlot(input.pickupSlot) : normalizedCase.pickupSlot;
  const nextPickupAddress = input.pickupAddress !== undefined ? normalizePickupAddress(input.pickupAddress) : normalizedCase.pickupAddress;
  const actor = String(input.actor || "admin").trim() || "admin";
  const eventNoteParts = [];
  if (String(input.note || "").trim()) {
    eventNoteParts.push(String(input.note).trim());
  }
  if (input.resolutionNote !== undefined && nextResolutionNote) {
    eventNoteParts.push(`Resolution: ${nextResolutionNote}`);
  }
  if (input.paymentUpdate && input.paymentUpdate.message) {
    eventNoteParts.push(String(input.paymentUpdate.message).trim());
  }
  const details = {
    rmaNumber: normalizedCase.rmaNumber,
    resolution: nextResolution,
    refundDestination: nextRefundDestination,
    refundAmount: nextRefundAmount
  };
  if (input.paymentUpdate && typeof input.paymentUpdate === "object") {
    details.settlementId = String(input.paymentUpdate.settlementId || "").trim();
    details.paymentStatus = String(input.paymentUpdate.status || "").trim();
  }

  normalizedCase.status = nextStatus;
  normalizedCase.resolution = nextResolution;
  normalizedCase.refundDestination = nextRefundDestination;
  normalizedCase.refundDestinationLabel = REFUND_DESTINATION_LABELS[nextRefundDestination];
  normalizedCase.pickupSlot = nextPickupSlot;
  normalizedCase.pickupAddress = nextPickupAddress;
  normalizedCase.adminNote = nextAdminNote;
  normalizedCase.resolutionNote = nextResolutionNote;
  normalizedCase.refundAmount = nextRefundAmount;
  normalizedCase.updatedAt = updatedAt;
  normalizedCase.paymentUpdate = input.paymentUpdate && typeof input.paymentUpdate === "object"
    ? { ...input.paymentUpdate }
    : normalizedCase.paymentUpdate;
  if (input.refundStatus !== undefined) {
    normalizedCase.refundStatus = String(input.refundStatus || "").trim().toLowerCase();
  }
  if (input.refundedAt !== undefined) {
    normalizedCase.refundedAt = input.refundedAt ? toIsoDate(input.refundedAt) : "";
  }
  if (input.refundSettlementId !== undefined) {
    normalizedCase.refundSettlementId = String(input.refundSettlementId || "").trim();
  }
  if (input.refundSettlement && typeof input.refundSettlement === "object") {
    normalizedCase.refundSettlement = { ...input.refundSettlement };
  }
  normalizedCase.timeline.push(buildAfterSalesTimelineEntry(nextStatus, updatedAt, eventNoteParts.join(" "), {
    actor,
    details
  }));
  normalizedCase.timeline = normalizedCase.timeline
    .sort((left, right) => new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime())
    .slice(-50);

  Object.assign(caseItem, normalizedCase);
  return {
    ok: true,
    caseItem
  };
}

function buildAfterSalesSummary(cases = []) {
  const summary = {
    total: 0,
    open: 0,
    refund: 0,
    return: 0,
    exchange: 0,
    requested: 0,
    approved: 0,
    refund_pending: 0,
    refunded: 0,
    exchange_processing: 0,
    exchange_completed: 0,
    rejected: 0
  };

  (Array.isArray(cases) ? cases : []).forEach((item) => {
    const type = normalizeAfterSalesType(item && item.type);
    const status = normalizeAfterSalesStatus(item && item.status, type);
    summary.total += 1;
    summary[type] = (summary[type] || 0) + 1;
    summary[status] = (summary[status] || 0) + 1;
    if (!isFinalAfterSalesStatus(status)) {
      summary.open += 1;
    }
  });

  return summary;
}

module.exports = {
  AFTER_SALES_REASON_LABELS,
  AFTER_SALES_RESOLUTIONS,
  AFTER_SALES_RESOLUTION_LABELS,
  AFTER_SALES_STATUS_LABELS,
  AFTER_SALES_TYPES,
  REFUND_DESTINATIONS,
  REFUND_DESTINATION_LABELS,
  buildAfterSalesSummary,
  buildAfterSalesTimelineEntry,
  canCustomerRequestAfterSalesForOrder,
  createAfterSalesCase,
  ensureAfterSalesCollections,
  generateRmaNumber,
  getAfterSalesStatusesForType,
  getOpenAfterSalesCaseForOrder,
  isFinalAfterSalesStatus,
  normalizeAfterSalesCase,
  normalizeAfterSalesReason,
  normalizeAfterSalesResolution,
  normalizeAfterSalesStatus,
  normalizeAfterSalesType,
  normalizePickupAddress,
  normalizePickupSlot,
  normalizeRefundDestination,
  typeForResolution,
  updateAfterSalesCase
};
