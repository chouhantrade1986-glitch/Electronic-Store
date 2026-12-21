/* ==========================================================================
   ElectroMart - Phase 104 National Order Operations & Dispatch Desk routes
   --------------------------------------------------------------------------
   Admin + 2FA gated operations for Pan-India dispatch:

     GET  /api/admin/dispatch/couriers                 - courier partners + rules
     GET  /api/admin/dispatch/orders                   - dispatch queue
     GET  /api/admin/dispatch/orders/:id               - single dispatch order
     GET  /api/admin/dispatch/orders/:id/invoice       - GST invoice JSON
     GET  /api/admin/dispatch/orders/:id/invoice/html  - printable GST invoice
     GET  /api/admin/dispatch/orders/:id/alerts        - alert template preview
     GET  /api/admin/dispatch/manifests                - manifest history
     POST /api/admin/dispatch/orders/:id/assign        - courier + AWB assignment
     POST /api/admin/dispatch/orders/:id/status        - lifecycle stage update
     POST /api/admin/dispatch/manifests                - manifest batch creation
     POST /api/admin/dispatch/orders/:id/alerts/trigger - record alert dispatch

   All mutations take the write lock inside the handler and persist through
   writeDb(); tests replace readDb/writeDb with an in-memory fixture so
   backend/src/data/db.json is never touched.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAuth, requireAdmin, requireAdminTwoFactorSession } = require("../middleware/authMiddleware");
const { appendAdminAuditEntry, ensureAdminAuditTrailCollection } = require("../lib/adminAuditTrail");
const { appendOrderStatusEvent, withNormalizedOrderStatusHistory } = require("../lib/orderStatus");
const { buildTrackingEvent, normalizeTracking } = require("../lib/shipmentTracking");
const {
  isSqliteOrderPaymentQueriesEnabled,
  listSqliteOrders
} = require("../lib/sqliteOrdersPayments");
const {
  isSqliteProductQueriesEnabled,
  listSqliteProducts
} = require("../lib/sqliteProducts");
const {
  listCourierPartners,
  findCourierPartner,
  normalizeAwb,
  validateAwb,
  generateAwb,
  generateManifestNumber,
  resolvePlaceOfSupply,
  resolveWarehouseState,
  normalizeDispatchStage,
  resolveDispatchStage,
  stageToOrderStatus,
  validateDispatchTransition,
  stageRequiresAwb,
  buildDispatchInvoice,
  renderInvoiceHtml,
  buildAlertTemplates,
  buildDispatchOrderView,
  INDIAN_LANGUAGES
} = require("../lib/dispatchDesk");

const router = express.Router();
router.use(requireAuth, requireAdmin);

const MAX_MANIFEST_ORDERS = 100;

function createHttpError(status, message, code) {
  const error = new Error(message);
  error.status = status;
  if (code) error.code = code;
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

function loadOrders(db) {
  if (isSqliteOrderPaymentQueriesEnabled()) {
    const sqliteOrders = listSqliteOrders({});
    if (Array.isArray(sqliteOrders) && sqliteOrders.length > 0) {
      return sqliteOrders;
    }
  }
  return Array.isArray(db && db.orders) ? db.orders : [];
}

function loadProducts(db) {
  if (isSqliteProductQueriesEnabled()) {
    const sqliteProducts = listSqliteProducts();
    if (Array.isArray(sqliteProducts) && sqliteProducts.length > 0) {
      return sqliteProducts;
    }
  }
  return Array.isArray(db && db.products) ? db.products : [];
}

function findOrder(db, orderId) {
  const id = String(orderId || "").trim();
  if (!id) {
    return null;
  }
  const orders = loadOrders(db);
  let order = orders.find((item) => String(item && item.id || "") === id) || null;
  if (!order && isSqliteOrderPaymentQueriesEnabled()) {
    order = listSqliteOrders({}).find((item) => String(item && item.id || "") === id) || null;
  }
  if (order && !(Array.isArray(db.orders) && db.orders.some((item) => String(item && item.id || "") === id))) {
    db.orders = Array.isArray(db.orders) ? db.orders : [];
    db.orders.push(order);
  }
  return order;
}

function ensureCollections(db) {
  if (!Array.isArray(db.dispatchManifests)) db.dispatchManifests = [];
  if (!Array.isArray(db.dispatchAlertLog)) db.dispatchAlertLog = [];
  return db;
}

function normalizeIsoDate(value) {
  if (!value) {
    return "";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  return parsed.toISOString();
}

function buildOrderInvoice(order, db, options = {}) {
  return buildDispatchInvoice(order, {
    products: loadProducts(db),
    warehouseState: options.warehouseState,
    placeOfSupply: options.placeOfSupply,
    buyerGstin: options.buyerGstin
  });
}

/* --------------------------------------------------------------------------
   Read endpoints
   -------------------------------------------------------------------------- */
router.get("/dispatch/couriers", (req, res) => {
  return res.json({
    ok: true,
    couriers: listCourierPartners(),
    awbRules: {
      minLength: 8,
      maxLength: 32,
      allowed: "A-Z, 0-9 and hyphen"
    },
    stages: ["confirmed", "packed", "manifested", "in_transit", "out_for_delivery", "delivered"],
    languages: INDIAN_LANGUAGES
  });
});

router.get("/dispatch/orders", (req, res) => {
  const db = readDb();
  const orders = loadOrders(db);
  const views = orders.map((order) => buildDispatchOrderView(order));
  return res.json({
    ok: true,
    count: views.length,
    orders: views,
    manifests: Array.isArray(db.dispatchManifests) ? db.dispatchManifests.slice(0, 50) : []
  });
});

router.get("/dispatch/orders/:id", (req, res) => {
  const db = readDb();
  const order = findOrder(db, req.params.id);
  if (!order) {
    return res.status(404).json({ code: "ORDER_NOT_FOUND", message: "Order not found." });
  }
  return res.json({
    ok: true,
    order: buildDispatchOrderView(order),
    invoice: buildOrderInvoice(order, db, { warehouseState: req.query.warehouseState }),
    alerts: buildAlertTemplates(order, { language: req.query.language })
  });
});

router.get("/dispatch/orders/:id/invoice", (req, res) => {
  const db = readDb();
  const order = findOrder(db, req.params.id);
  if (!order) {
    return res.status(404).json({ code: "ORDER_NOT_FOUND", message: "Order not found." });
  }
  const invoice = buildOrderInvoice(order, db, {
    warehouseState: req.query.warehouseState,
    placeOfSupply: req.query.placeOfSupply,
    buyerGstin: req.query.buyerGstin
  });
  return res.json({ ok: true, invoice });
});

router.get("/dispatch/orders/:id/invoice/html", (req, res) => {
  const db = readDb();
  const order = findOrder(db, req.params.id);
  if (!order) {
    return res.status(404).type("text/plain").send("Order not found.");
  }
  const invoice = buildOrderInvoice(order, db, {
    warehouseState: req.query.warehouseState,
    placeOfSupply: req.query.placeOfSupply,
    buyerGstin: req.query.buyerGstin
  });
  const html = renderInvoiceHtml(invoice);
  if (String(req.query.download || "") === "1" || String(req.query.download || "").toLowerCase() === "true") {
    res.setHeader("Content-Disposition", `attachment; filename="ElectroMart-GST-Invoice-${String(order.id || "order").replace(/[^A-Za-z0-9_-]/g, "_")}.html"`);
  }
  res.type("html").send(html);
});

router.get("/dispatch/orders/:id/alerts", (req, res) => {
  const db = readDb();
  const order = findOrder(db, req.params.id);
  if (!order) {
    return res.status(404).json({ code: "ORDER_NOT_FOUND", message: "Order not found." });
  }
  const templates = buildAlertTemplates(order, {
    language: req.query.language,
    channel: req.query.channel,
    courierName: req.query.courierName,
    awb: req.query.awb
  });
  return res.json({ ok: true, ...templates });
});

router.get("/dispatch/manifests", (req, res) => {
  const db = readDb();
  const manifests = Array.isArray(db.dispatchManifests) ? db.dispatchManifests : [];
  return res.json({
    ok: true,
    count: manifests.length,
    manifests: manifests.slice(0, 100)
  });
});

/* --------------------------------------------------------------------------
   Courier assignment + AWB
   -------------------------------------------------------------------------- */
router.post("/dispatch/orders/:id/assign", requireAdminTwoFactorSession, async (req, res) => {
  try {
    const result = await withWriteLock(async () => {
      const db = ensureCollections(readDb());
      const order = findOrder(db, req.params.id);
      if (!order) {
        throw createHttpError(404, "Order not found.");
      }
      if (String(order.status || "").toLowerCase() === "cancelled") {
        throw createHttpError(409, "Cancelled orders cannot be assigned for dispatch.");
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const partner = findCourierPartner(body.courierId || body.courierName || body.courier);
      if (!partner) {
        throw createHttpError(400, "Choose a valid courier partner: Delhivery, BlueDart, Shiprocket, DTDC or Ecom Express.");
      }

      const orders = loadOrders(db);
      const existingAwbs = orders
        .filter((item) => String(item && item.id || "") !== String(order.id || ""))
        .map((item) => item && (item.trackingNumber || item.awb || (item.dispatch && item.dispatch.awb)) || "")
        .filter(Boolean);

      let awb = normalizeAwb(body.awb || body.trackingNumber || "");
      if (!awb) {
        awb = generateAwb(partner.id, existingAwbs);
      }
      const awbValidation = validateAwb(awb, partner.id);
      if (!awbValidation.ok) {
        throw createHttpError(400, awbValidation.message, "INVALID_AWB");
      }
      if (existingAwbs.map(normalizeAwb).includes(awbValidation.awb)) {
        throw createHttpError(409, "This AWB tracking number is already assigned to another order.", "DUPLICATE_AWB");
      }

      const estimatedDelivery = body.estimatedDelivery
        ? normalizeIsoDate(body.estimatedDelivery)
        : (order.estimatedDelivery || "");
      if (body.estimatedDelivery && !estimatedDelivery) {
        throw createHttpError(400, "Estimated delivery date is invalid.");
      }
      const warehouseState = resolveWarehouseState(order, { warehouseState: body.warehouseState });
      const serviceLevel = String(body.serviceLevel || order.serviceLevel || "Surface").trim().slice(0, 40) || "Surface";
      const at = new Date().toISOString();
      const previousCourier = order.courierName || order.courier || "";
      const previousAwb = order.trackingNumber || order.awb || "";

      order.courierId = partner.id;
      order.courierName = partner.name;
      order.courier = partner.name;
      order.trackingNumber = awbValidation.awb;
      order.awb = awbValidation.awb;
      order.serviceLevel = serviceLevel;
      order.estimatedDelivery = estimatedDelivery;
      order.warehouseState = warehouseState;
      order.dispatch = {
        ...(order.dispatch && typeof order.dispatch === "object" ? order.dispatch : {}),
        courierId: partner.id,
        courierName: partner.name,
        awb: awbValidation.awb,
        serviceLevel,
        warehouseState,
        assignedAt: at,
        assignedBy: req.user && (req.user.name || req.user.email) || "Admin"
      };
      order.dispatchStage = resolveDispatchStage(order);
      order.updatedAt = at;

      recordAdminAudit(db, req, {
        category: "order",
        actionKey: "dispatch_courier_assigned",
        actionLabel: "Courier and AWB assigned",
        entityType: "order",
        entityId: order.id,
        orderId: order.id,
        summary: `Assigned ${partner.name} (${awbValidation.awb}) to order ${order.id}.`,
        details: {
          courierId: partner.id,
          courierName: partner.name,
          previousCourier,
          awb: awbValidation.awb,
          previousAwb,
          warehouseState,
          estimatedDelivery
        }
      });
      writeDb(db);
      return {
        order: buildDispatchOrderView(order),
        tracking: normalizeTracking(order),
        awb: awbValidation.awb,
        generated: !body.awb && !body.trackingNumber
      };
    });
    return res.json({ ok: true, ...result });
  } catch (error) {
    return res.status(error.status || 500).json({
      ...(error.code ? { code: error.code } : {}),
      message: error.message || "Unable to assign courier."
    });
  }
});

/* --------------------------------------------------------------------------
   Dispatch lifecycle update
   -------------------------------------------------------------------------- */
router.post("/dispatch/orders/:id/status", requireAdminTwoFactorSession, async (req, res) => {
  try {
    const result = await withWriteLock(async () => {
      const db = ensureCollections(readDb());
      const order = findOrder(db, req.params.id);
      if (!order) {
        throw createHttpError(404, "Order not found.");
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const nextStage = normalizeDispatchStage(body.stage || body.status);
      if (!nextStage) {
        throw createHttpError(400, "Invalid dispatch stage.");
      }
      if (nextStage === "cancelled") {
        throw createHttpError(400, "Use the order status endpoint to cancel an order.");
      }
      const currentStage = resolveDispatchStage(order);
      const transition = validateDispatchTransition(currentStage, nextStage);
      if (!transition.ok) {
        throw createHttpError(409, transition.message, "INVALID_STAGE_TRANSITION");
      }
      if (stageRequiresAwb(nextStage) && !(order.trackingNumber || order.awb || (order.dispatch && order.dispatch.awb))) {
        throw createHttpError(409, "Assign a courier and AWB tracking number before moving to this dispatch stage.", "AWB_REQUIRED");
      }
      const paymentStatus = String(order.paymentStatus || "pending").toLowerCase();
      const paidStatuses = ["paid", "authorized", "captured", "cod_pending", "pending"];
      if (["in_transit", "out_for_delivery", "delivered"].includes(nextStage)
        && !paidStatuses.includes(paymentStatus)
        && paymentStatus !== "paid") {
        throw createHttpError(409, `Cannot move order to ${nextStage} while payment is ${paymentStatus || "pending"}.`);
      }

      const at = new Date().toISOString();
      const internalStatus = stageToOrderStatus(nextStage);
      const previousStatus = String(order.status || "processing");
      order.dispatchStage = nextStage;
      order.status = internalStatus;
      if (internalStatus !== previousStatus) {
        order.statusHistory = appendOrderStatusEvent(order, internalStatus, at, {
          label: nextStage === "manifested" ? "Manifested" : undefined
        });
      } else {
        order.statusHistory = withNormalizedOrderStatusHistory(order).statusHistory;
      }
      if (nextStage === "delivered" && !order.deliveredAt) {
        order.deliveredAt = at;
      }
      const event = buildTrackingEvent({
        status: internalStatus,
        at,
        note: String(body.note || (nextStage === "manifested" && order.manifestId ? `Manifested in ${order.manifestId}` : "")).slice(0, 240),
        location: String(body.location || "").slice(0, 120),
        courierName: order.courierName || order.courier || "",
        trackingNumber: order.trackingNumber || order.awb || "",
        source: "dispatch-desk"
      });
      const existingEvents = Array.isArray(order.trackingEvents) ? order.trackingEvents : [];
      order.trackingEvents = [
        ...existingEvents.filter((item) => !item || item.status !== internalStatus),
        event
      ].filter(Boolean);
      order.updatedAt = at;

      recordAdminAudit(db, req, {
        category: "order",
        actionKey: "dispatch_stage_updated",
        actionLabel: "Dispatch stage updated",
        entityType: "order",
        entityId: order.id,
        orderId: order.id,
        summary: `Order ${order.id} dispatch stage moved from ${currentStage} to ${nextStage}.`,
        details: {
          previousStage: currentStage,
          stage: nextStage,
          orderStatus: internalStatus,
          courierName: order.courierName || order.courier || "",
          trackingNumber: order.trackingNumber || order.awb || ""
        }
      });
      writeDb(db);
      return {
        order: buildDispatchOrderView(order),
        tracking: normalizeTracking(order),
        previousStage: currentStage,
        stage: nextStage
      };
    });
    return res.json({ ok: true, ...result });
  } catch (error) {
    return res.status(error.status || 500).json({
      ...(error.code ? { code: error.code } : {}),
      message: error.message || "Unable to update dispatch stage."
    });
  }
});

/* --------------------------------------------------------------------------
   Manifest batching
   -------------------------------------------------------------------------- */
router.post("/dispatch/manifests", requireAdminTwoFactorSession, async (req, res) => {
  try {
    const result = await withWriteLock(async () => {
      const db = ensureCollections(readDb());
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const rawOrderIds = Array.isArray(body.orderIds) ? body.orderIds : [];
      const orderIds = [...new Set(rawOrderIds.map((id) => String(id || "").trim()).filter(Boolean))];
      if (!orderIds.length) {
        throw createHttpError(400, "Select at least one order to manifest.");
      }
      if (orderIds.length > MAX_MANIFEST_ORDERS) {
        throw createHttpError(400, `A single manifest can contain at most ${MAX_MANIFEST_ORDERS} orders.`);
      }
      const partner = findCourierPartner(body.courierId || body.courierName || body.courier);
      const orders = loadOrders(db);
      const selected = [];
      const missing = [];
      for (const id of orderIds) {
        const order = orders.find((item) => String(item && item.id || "") === id);
        if (!order) {
          missing.push({ orderId: id, reason: "Order not found" });
          continue;
        }
        const stage = resolveDispatchStage(order);
        if (stage === "cancelled") {
          missing.push({ orderId: id, reason: "Cancelled order" });
          continue;
        }
        const orderCourier = findCourierPartner(order.courierId || (order.dispatch && order.dispatch.courierId) || order.courierName || order.courier);
        if (partner && orderCourier && orderCourier.id !== partner.id) {
          missing.push({ orderId: id, reason: `Assigned to ${orderCourier.name}, not ${partner.name}` });
          continue;
        }
        if (!partner && !orderCourier) {
          missing.push({ orderId: id, reason: "Courier not assigned" });
          continue;
        }
        const awb = normalizeAwb(order.trackingNumber || order.awb || (order.dispatch && order.dispatch.awb) || "");
        if (!awb) {
          missing.push({ orderId: id, reason: "AWB not assigned" });
          continue;
        }
        selected.push({ order, orderCourier: orderCourier || partner });
      }
      if (missing.length) {
        throw createHttpError(400, `Manifest cannot be created: ${missing.map((item) => `${item.orderId} (${item.reason})`).join("; ")}`, "MANIFEST_VALIDATION_FAILED");
      }
      const manifestPartner = partner || selected[0].orderCourier;
      if (!manifestPartner) {
        throw createHttpError(400, "Choose a valid courier partner for this manifest.");
      }
      const pickupDate = body.pickupDate ? normalizeIsoDate(body.pickupDate) : "";
      if (body.pickupDate && !pickupDate) {
        throw createHttpError(400, "Pickup date is invalid.");
      }
      const at = new Date().toISOString();
      const manifestNumber = generateManifestNumber();
      const manifest = {
        id: `manifest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        manifestNumber,
        courierId: manifestPartner.id,
        courierName: manifestPartner.name,
        pickupDate: pickupDate || at,
        notes: String(body.notes || "").slice(0, 300),
        warehouseState: resolveWarehouseState(selected[0].order, { warehouseState: body.warehouseState }),
        status: "manifested",
        totalShipments: selected.length,
        totalValue: Math.round(selected.reduce((sum, item) => sum + Number(item.order.total || 0), 0) * 100) / 100,
        orders: selected.map(({ order }) => ({
          orderId: String(order.id || ""),
          awb: normalizeAwb(order.trackingNumber || order.awb || (order.dispatch && order.dispatch.awb) || ""),
          customerName: buildDispatchOrderView(order).customer.name,
          pincode: buildDispatchOrderView(order).pincode,
          placeOfSupply: resolvePlaceOfSupply(order),
          total: Number(order.total || 0)
        })),
        createdAt: at,
        createdBy: req.user && (req.user.name || req.user.email) || "Admin"
      };

      selected.forEach(({ order }) => {
        const currentStage = resolveDispatchStage(order);
        const nextStage = ["confirmed", "packed"].includes(currentStage) ? "manifested" : currentStage;
        order.dispatch = {
          ...(order.dispatch && typeof order.dispatch === "object" ? order.dispatch : {}),
          courierId: manifestPartner.id,
          courierName: manifestPartner.name,
          awb: normalizeAwb(order.trackingNumber || order.awb || (order.dispatch && order.dispatch.awb) || ""),
          manifestId: manifest.manifestNumber,
          manifestCreatedAt: at
        };
        order.manifestId = manifest.manifestNumber;
        order.manifestNumber = manifest.manifestNumber;
        order.dispatchStage = nextStage;
        if (nextStage === "manifested") {
          order.status = "packed";
          order.statusHistory = appendOrderStatusEvent(order, "packed", at, { label: "Manifested" });
          const existingEvents = Array.isArray(order.trackingEvents) ? order.trackingEvents : [];
          const event = buildTrackingEvent({
            status: "packed",
            at,
            note: `Manifested in batch ${manifest.manifestNumber}`,
            location: manifestPartner.name,
            courierName: manifestPartner.name,
            trackingNumber: order.trackingNumber || order.awb || "",
            source: "dispatch-desk"
          });
          order.trackingEvents = [...existingEvents.filter((item) => !item || item.status !== "packed"), event].filter(Boolean);
        }
        order.updatedAt = at;
      });

      db.dispatchManifests.unshift(manifest);
      db.dispatchManifests = db.dispatchManifests.slice(0, 200);

      recordAdminAudit(db, req, {
        category: "order",
        actionKey: "dispatch_manifest_created",
        actionLabel: "Dispatch manifest created",
        entityType: "manifest",
        entityId: manifest.id,
        targetIds: manifest.orders.map((item) => item.orderId),
        summary: `Created manifest ${manifest.manifestNumber} with ${manifest.totalShipments} shipment(s) via ${manifestPartner.name}.`,
        details: {
          manifestNumber: manifest.manifestNumber,
          courierName: manifestPartner.name,
          totalShipments: manifest.totalShipments,
          orderIds: manifest.orders.map((item) => item.orderId)
        }
      });
      writeDb(db);
      return {
        manifest,
        orders: selected.map(({ order }) => buildDispatchOrderView(order))
      };
    });
    return res.status(201).json({ ok: true, ...result });
  } catch (error) {
    return res.status(error.status || 500).json({
      ...(error.code ? { code: error.code } : {}),
      message: error.message || "Unable to create manifest."
    });
  }
});

/* --------------------------------------------------------------------------
   Customer alert trigger (WhatsApp / SMS / Email)
   -------------------------------------------------------------------------- */
router.post("/dispatch/orders/:id/alerts/trigger", requireAdminTwoFactorSession, async (req, res) => {
  try {
    const result = await withWriteLock(async () => {
      const db = ensureCollections(readDb());
      const order = findOrder(db, req.params.id);
      if (!order) {
        throw createHttpError(404, "Order not found.");
      }
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const channel = String(body.channel || "whatsapp").trim().toLowerCase();
      if (!["whatsapp", "sms", "email"].includes(channel)) {
        throw createHttpError(400, "Alert channel must be whatsapp, sms or email.");
      }
      const templates = buildAlertTemplates(order, {
        language: body.language,
        courierName: body.courierName,
        awb: body.awb
      });
      const payload = templates.channels[channel];
      const at = new Date().toISOString();
      const record = {
        id: `dalert_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        orderId: String(order.id || ""),
        channel,
        language: templates.language,
        destination: payload.destination || "",
        subject: payload.subject,
        text: payload.text,
        status: "queued",
        provider: "seller-central-preview",
        triggeredBy: req.user && (req.user.name || req.user.email) || "Admin",
        triggeredFrom: "admin-dispatch",
        createdAt: at
      };
      db.dispatchAlertLog.unshift(record);
      db.dispatchAlertLog = db.dispatchAlertLog.slice(0, 500);
      order.lastDispatchAlertAt = at;
      order.lastDispatchAlertChannel = channel;
      order.updatedAt = at;

      recordAdminAudit(db, req, {
        category: "order",
        actionKey: "dispatch_alert_triggered",
        actionLabel: "Dispatch alert triggered",
        entityType: "order",
        entityId: order.id,
        orderId: order.id,
        summary: `Queued ${channel.toUpperCase()} dispatch alert for order ${order.id} in ${templates.language.toUpperCase()}.`,
        details: {
          channel,
          language: templates.language,
          destination: payload.destination || "",
          awb: templates.channels.whatsapp.text ? (order.trackingNumber || order.awb || "") : ""
        }
      });
      writeDb(db);
      return {
        alert: record,
        templates,
        order: buildDispatchOrderView(order)
      };
    });
    return res.json({ ok: true, ...result });
  } catch (error) {
    return res.status(error.status || 500).json({
      ...(error.code ? { code: error.code } : {}),
      message: error.message || "Unable to trigger dispatch alert."
    });
  }
});

module.exports = router;
