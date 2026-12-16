/* ==========================================================================
   ElectroMart - shipment tracking helpers (Phase 81)
   --------------------------------------------------------------------------
   Single source of truth for the fulfilment chain shown to shoppers and used
   by Seller Central:

     Confirmed -> Packed -> Shipped -> Out for Delivery -> Delivered
     (plus the terminal "cancelled" state)

   Legacy orders keep working: courier details fall back to `courier` / `awb`
   and tracking events are derived from `statusHistory` when no explicit
   `trackingEvents` array exists.
   ========================================================================== */
"use strict";

const SHIPMENT_STATUS_FLOW = Object.freeze([
  "processing",
  "packed",
  "shipped",
  "out_for_delivery",
  "delivered"
]);

const SHIPMENT_STATUS_LABELS = Object.freeze({
  processing: "Order confirmed",
  packed: "Packed",
  shipped: "Shipped",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled"
});

const SHIPMENT_PROGRESS_PERCENT = Object.freeze({
  processing: 10,
  packed: 30,
  shipped: 60,
  out_for_delivery: 85,
  delivered: 100,
  cancelled: 0
});

const STATUS_ALIASES = Object.freeze({
  confirmed: "processing",
  order_confirmed: "processing",
  order_placed: "processing",
  placed: "processing",
  ordered: "processing",
  preparing: "processing",
  preparing_for_dispatch: "processing",
  "preparing for dispatch": "processing",
  pack: "packed",
  packed: "packed",
  "ready to ship": "packed",
  ready_to_ship: "packed",
  ship: "shipped",
  shipped: "shipped",
  in_transit: "shipped",
  "in transit": "shipped",
  out_for_delivery: "out_for_delivery",
  outfordelivery: "out_for_delivery",
  "out for delivery": "out_for_delivery",
  out_for_delivery_today: "out_for_delivery",
  delivered: "delivered",
  completed: "delivered",
  cancelled: "cancelled",
  canceled: "cancelled"
});

function normalizeShipmentStatus(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) {
    return "";
  }
  if (SHIPMENT_STATUS_FLOW.includes(raw) || raw === "cancelled") {
    return raw;
  }
  const canonical = raw.replace(/[\s-]+/g, "_");
  if (SHIPMENT_STATUS_FLOW.includes(canonical) || canonical === "cancelled") {
    return canonical;
  }
  return STATUS_ALIASES[raw]
    || STATUS_ALIASES[canonical]
    || STATUS_ALIASES[raw.replace(/\s+/g, "")]
    || "";
}

function toIso(value, fallback = "") {
  if (!value) {
    return fallback;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return fallback;
  }
  return date.toISOString();
}

function buildTrackingEvent(input = {}) {
  const status = normalizeShipmentStatus(input.status);
  if (!status) {
    return null;
  }
  return {
    status,
    label: String(input.label || SHIPMENT_STATUS_LABELS[status] || status),
    note: String(input.note || "").trim(),
    location: String(input.location || "").trim(),
    courierName: String(input.courierName || "").trim(),
    trackingNumber: String(input.trackingNumber || "").trim(),
    at: toIso(input.at || input.createdAt, new Date().toISOString()),
    source: String(input.source || "seller-central")
  };
}

function deriveEventsFromStatusHistory(order) {
  const history = Array.isArray(order && order.statusHistory) ? order.statusHistory : [];
  const events = [];
  history.forEach((entry) => {
    const key = String(entry && (entry.key || entry.status) || "");
    const status = normalizeShipmentStatus(key);
    if (!status) {
      return;
    }
    events.push(buildTrackingEvent({
      status,
      at: entry.createdAt || order.createdAt,
      label: entry.label || "",
      source: "status-history"
    }));
  });
  return events.filter(Boolean);
}

function dedupeEvents(events) {
  const byStatus = new Map();
  events.forEach((event) => {
    if (!event) {
      return;
    }
    const previous = byStatus.get(event.status);
    if (!previous || new Date(event.at).getTime() >= new Date(previous.at).getTime()) {
      byStatus.set(event.status, event);
    }
  });
  return Array.from(byStatus.values())
    .sort((left, right) => new Date(left.at).getTime() - new Date(right.at).getTime());
}

function normalizeTracking(order = {}) {
  const courierName = String(
    order.courierName
      || order.courier
      || (order.tracking && order.tracking.carrier)
      || ""
  ).trim();
  const trackingNumber = String(
    order.trackingNumber
      || order.awb
      || (order.tracking && order.tracking.trackingId)
      || ""
  ).trim();
  const estimatedDelivery = toIso(order.estimatedDelivery, "");

  const rawEvents = Array.isArray(order.trackingEvents) ? order.trackingEvents : [];
  const events = dedupeEvents(
    rawEvents.length > 0
      ? rawEvents.map((event) => buildTrackingEvent(event)).filter(Boolean)
      : deriveEventsFromStatusHistory(order)
  );

  const currentStatus = normalizeShipmentStatus(order.status)
    || (events.length > 0 ? events[events.length - 1].status : "processing")
    || "processing";

  return {
    courierName,
    trackingNumber,
    estimatedDelivery,
    currentStatus,
    currentLabel: SHIPMENT_STATUS_LABELS[currentStatus] || currentStatus,
    stepIndex: SHIPMENT_STATUS_FLOW.indexOf(currentStatus),
    progressPercent: SHIPMENT_PROGRESS_PERCENT[currentStatus] !== undefined
      ? SHIPMENT_PROGRESS_PERCENT[currentStatus]
      : 10,
    isDelivered: currentStatus === "delivered",
    isCancelled: currentStatus === "cancelled",
    statusFlow: SHIPMENT_STATUS_FLOW.map((status) => ({
      status,
      label: SHIPMENT_STATUS_LABELS[status],
      completed: SHIPMENT_STATUS_FLOW.indexOf(status) <= SHIPMENT_STATUS_FLOW.indexOf(currentStatus),
      current: status === currentStatus
    })),
    trackingEvents: events
  };
}

function validateShipmentUpdate(payload, order = {}) {
  const body = payload && typeof payload === "object" ? payload : {};
  const nextStatus = body.status === undefined
    ? (normalizeShipmentStatus(order.status) || "processing")
    : normalizeShipmentStatus(body.status);

  if (!nextStatus) {
    return { ok: false, status: 400, message: "Invalid shipment status. Use confirmed, packed, shipped, out_for_delivery, delivered or cancelled." };
  }

  const courierName = String(
    body.courierName !== undefined ? body.courierName : (order.courierName || order.courier || "")
  ).trim();
  const trackingNumber = String(
    body.trackingNumber !== undefined ? body.trackingNumber : (order.trackingNumber || order.awb || "")
  ).trim();

  if (["shipped", "out_for_delivery", "delivered"].includes(nextStatus) && !trackingNumber) {
    return { ok: false, status: 400, message: "A tracking number is required before marking an order shipped." };
  }
  if (trackingNumber && trackingNumber.length > 64) {
    return { ok: false, status: 400, message: "Tracking number is too long." };
  }
  if (courierName && courierName.length > 80) {
    return { ok: false, status: 400, message: "Courier name is too long." };
  }

  const estimatedDeliveryRaw = body.estimatedDelivery !== undefined
    ? body.estimatedDelivery
    : order.estimatedDelivery;
  let estimatedDelivery = "";
  if (estimatedDeliveryRaw) {
    estimatedDelivery = toIso(estimatedDeliveryRaw, "");
    if (!estimatedDelivery) {
      return { ok: false, status: 400, message: "Estimated delivery date is invalid." };
    }
  }

  return {
    ok: true,
    value: {
      status: nextStatus,
      courierName,
      trackingNumber,
      estimatedDelivery,
      note: String(body.note || "").trim().slice(0, 240),
      location: String(body.location || "").trim().slice(0, 120)
    }
  };
}

module.exports = {
  SHIPMENT_STATUS_FLOW,
  SHIPMENT_STATUS_LABELS,
  SHIPMENT_PROGRESS_PERCENT,
  normalizeShipmentStatus,
  buildTrackingEvent,
  deriveEventsFromStatusHistory,
  normalizeTracking,
  validateShipmentUpdate
};
