/* ==========================================================================
   ElectroMart - Phase 111 customer support helpdesk routes
   --------------------------------------------------------------------------
   Mounted at /api/support. Every read and mutation proves ticket ownership:
   shoppers only see and update their own tickets; foreign ticket ids answer
   403 FORBIDDEN_RESOURCE_ACCESS. Tickets share the Phase 108 timeline shape.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const { sendForbiddenResource } = require("../lib/resourceOwnership");
const {
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_PRIORITY_LABELS,
  SUPPORT_STATUS_LABELS,
  addSupportTimelineMessage,
  buildSupportSummary,
  buildSupportTicketView,
  canAccessSupportTicket,
  createSupportTicket,
  ensureSupportCollections,
  listSupportTickets,
  normalizeSupportTicket,
  updateSupportTicket
} = require("../lib/supportCaseEngine");

const router = express.Router();
router.use(requireAuth);

function findTicket(db, id) {
  const key = String(id || "").trim();
  if (!key) return null;
  return db.supportTickets.find((item) =>
    item && (String(item.id || "") === key || String(item.ticketNumber || "") === key)
  ) || null;
}

function viewFor(ticket) {
  return buildSupportTicketView(ticket);
}

// Customers must never see internal triage notes; keep only the timeline
// entries explicitly meant for the shopper.
function viewForCustomer(ticket) {
  const view = buildSupportTicketView(ticket);
  const timeline = (view.timeline || []).filter((entry) => !(entry && entry.details && entry.details.internal === true));
  return {
    ...view,
    timeline: timeline.length ? timeline : (view.timeline || []).slice(0, 1),
    latestUpdate: timeline.length ? timeline[timeline.length - 1] : null
  };
}

router.get("/tickets/my", (req, res) => {
  const db = readDb();
  ensureSupportCollections(db);
  const tickets = listSupportTickets(db, {
    userId: req.user.id,
    status: req.query.status || "all",
    category: req.query.category || "all",
    search: req.query.search || ""
  }).map(viewForCustomer);
  return res.json({
    ok: true,
    count: tickets.length,
    summary: buildSupportSummary(tickets),
    tickets
  });
});

router.get("/tickets/:id", (req, res) => {
  const db = readDb();
  ensureSupportCollections(db);
  const ticket = findTicket(db, req.params.id);
  if (!ticket) {
    return res.status(404).json({ code: "SUPPORT_TICKET_NOT_FOUND", message: "Support ticket not found." });
  }
  if (!canAccessSupportTicket(req.user, ticket)) {
    return sendForbiddenResource(res);
  }
  return res.json({
    ok: true,
    ticket: viewForCustomer(ticket),
    labels: {
      categories: SUPPORT_CATEGORY_LABELS,
      priorities: SUPPORT_PRIORITY_LABELS,
      statuses: SUPPORT_STATUS_LABELS
    }
  });
});

router.post("/tickets", (req, res) => {
  const db = readDb();
  ensureSupportCollections(db);
  const orderId = String(req.body && req.body.orderId ? req.body.orderId : "").trim();
  if (orderId) {
    const order = (Array.isArray(db.orders) ? db.orders : []).find((item) => item && item.id === orderId);
    if (!order) {
      return res.status(404).json({ code: "ORDER_NOT_FOUND", message: "Linked order was not found." });
    }
    const owns = String(order.userId || "") === String(req.user.id || "");
    if (!owns && req.user.role !== "admin") {
      return sendForbiddenResource(res);
    }
  }
  const result = createSupportTicket(db, req.user, {
    ...(req.body && typeof req.body === "object" ? req.body : {}),
    orderId,
    source: "help-center"
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      code: result.code || "SUPPORT_TICKET_INVALID",
      message: result.message || "Unable to create support ticket."
    });
  }
  writeDb(db);
  return res.status(201).json({
    ok: true,
    message: "Support ticket created. Our team will respond as per SLA.",
    ticket: viewForCustomer(result.ticket),
    summary: buildSupportSummary(db.supportTickets.filter((item) => String(item.userId || "") === String(req.user.id || "")))
  });
});

router.post("/tickets/:id/reply", (req, res) => {
  const db = readDb();
  ensureSupportCollections(db);
  const ticket = findTicket(db, req.params.id);
  if (!ticket) {
    return res.status(404).json({ code: "SUPPORT_TICKET_NOT_FOUND", message: "Support ticket not found." });
  }
  if (!canAccessSupportTicket(req.user, ticket)) {
    return sendForbiddenResource(res);
  }
  const normalized = normalizeSupportTicket(ticket);
  if (normalized.status === "closed") {
    return res.status(409).json({ code: "SUPPORT_TICKET_CLOSED", message: "This ticket is closed. Open a new ticket for further help." });
  }
  const message = String(req.body && req.body.message ? req.body.message : "").trim();
  if (!message) {
    return res.status(400).json({ code: "SUPPORT_REPLY_REQUIRED", message: "Reply message is required." });
  }
  const nextStatus = normalized.status === "waiting_customer" || normalized.status === "resolved"
    ? "in_progress"
    : normalized.status;
  const updated = addSupportTimelineMessage(normalized, {
    message,
    actorRole: "customer",
    actor: req.user.email || "customer",
    status: nextStatus,
    label: "Customer reply"
  });
  const index = db.supportTickets.findIndex((item) => item.id === ticket.id);
  db.supportTickets[index] = normalizeSupportTicket(updated);
  writeDb(db);
  return res.json({
    ok: true,
    message: "Reply added to your support ticket.",
    ticket: viewForCustomer(db.supportTickets[index])
  });
});

router.post("/tickets/:id/close", (req, res) => {
  const db = readDb();
  ensureSupportCollections(db);
  const ticket = findTicket(db, req.params.id);
  if (!ticket) {
    return res.status(404).json({ code: "SUPPORT_TICKET_NOT_FOUND", message: "Support ticket not found." });
  }
  if (!canAccessSupportTicket(req.user, ticket)) {
    return sendForbiddenResource(res);
  }
  const result = updateSupportTicket(ticket, { status: "closed", note: "Closed by customer." }, {
    actor: req.user.email || "customer",
    at: new Date().toISOString()
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({ code: result.code || "SUPPORT_TICKET_INVALID", message: result.message });
  }
  const index = db.supportTickets.findIndex((item) => item.id === ticket.id);
  db.supportTickets[index] = normalizeSupportTicket(result.ticket);
  writeDb(db);
  return res.json({
    ok: true,
    message: "Support ticket closed.",
    ticket: viewForCustomer(db.supportTickets[index])
  });
});

module.exports = router;
