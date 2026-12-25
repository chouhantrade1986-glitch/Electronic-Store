/* ==========================================================================
   ElectroMart - Phase 111 Seller Central support triage desk
   --------------------------------------------------------------------------
   Mounted at /api/admin/support. Every route is admin + step-up 2FA gated
   (requireAdminTwoFactorSession) and every mutation writes an admin audit
   trail entry so triage, SLA status changes and replies stay accountable.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb } = require("../lib/db");
const { requireAdmin, requireAdminTwoFactorSession, requireAuth } = require("../middleware/authMiddleware");
const { appendAdminAuditEntry, ensureAdminAuditTrailCollection } = require("../lib/adminAuditTrail");
const {
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_PRIORITY_LABELS,
  SUPPORT_STATUS_LABELS,
  addSupportTimelineMessage,
  buildSupportSummary,
  buildSupportTicketView,
  createSupportTicket,
  ensureSupportCollections,
  listSupportTickets,
  normalizeSupportPriority,
  normalizeSupportTicket,
  updateSupportTicket
} = require("../lib/supportCaseEngine");

const router = express.Router();

router.use(requireAuth, requireAdmin, requireAdminTwoFactorSession);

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

function findTicket(db, id) {
  const key = String(id || "").trim();
  return db.supportTickets.find((item) =>
    item && (String(item.id || "") === key || String(item.ticketNumber || "") === key)
  ) || null;
}

router.get("/tickets", (req, res) => {
  const db = readDb();
  ensureSupportCollections(db);
  const tickets = listSupportTickets(db, {
    status: req.query.status || "all",
    priority: req.query.priority || "all",
    category: req.query.category || "all",
    sla: req.query.sla || "all",
    search: req.query.search || ""
  });
  return res.json({
    ok: true,
    count: tickets.length,
    summary: buildSupportSummary(db.supportTickets),
    filteredSummary: buildSupportSummary(tickets),
    tickets,
    labels: {
      categories: SUPPORT_CATEGORY_LABELS,
      priorities: SUPPORT_PRIORITY_LABELS,
      statuses: SUPPORT_STATUS_LABELS
    }
  });
});

router.get("/tickets/:id", (req, res) => {
  const db = readDb();
  ensureSupportCollections(db);
  const ticket = findTicket(db, req.params.id);
  if (!ticket) {
    return res.status(404).json({ code: "SUPPORT_TICKET_NOT_FOUND", message: "Support ticket not found." });
  }
  return res.json({ ok: true, ticket: buildSupportTicketView(ticket) });
});

router.post("/tickets", (req, res) => {
  const db = readDb();
  ensureSupportCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const targetUser = body.userId
    ? (Array.isArray(db.users) ? db.users.find((item) => item && item.id === String(body.userId)) : null)
    : null;
  const actor = targetUser || { id: req.user.id, name: body.customerName || "Walk-in Customer", email: body.customerEmail || "" };
  const result = createSupportTicket(db, actor, {
    ...body,
    customerName: body.customerName || actor.name,
    customerEmail: body.customerEmail || actor.email,
    source: body.source || "admin-desk"
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({ code: result.code || "SUPPORT_TICKET_INVALID", message: result.message });
  }
  recordAdminAudit(db, req, {
    category: "support",
    actionKey: "support_ticket_created",
    actionLabel: "Support ticket created",
    entityType: "support_ticket",
    entityId: result.ticket.id,
    ticketNumber: result.ticket.ticketNumber,
    summary: `Opened support ticket ${result.ticket.ticketNumber} (${result.ticket.subject}).`,
    details: { category: result.ticket.category, priority: result.ticket.priority, orderId: result.ticket.orderId }
  });
  writeDb(db);
  return res.status(201).json({
    ok: true,
    message: "Support ticket created.",
    ticket: buildSupportTicketView(result.ticket),
    summary: buildSupportSummary(db.supportTickets)
  });
});

router.patch("/tickets/:id", (req, res) => {
  const db = readDb();
  ensureSupportCollections(db);
  const ticket = findTicket(db, req.params.id);
  if (!ticket) {
    return res.status(404).json({ code: "SUPPORT_TICKET_NOT_FOUND", message: "Support ticket not found." });
  }
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const result = updateSupportTicket(ticket, body, {
    actor: req.user.email || "admin",
    at: new Date().toISOString()
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({ code: result.code || "SUPPORT_TICKET_INVALID", message: result.message });
  }
  const index = db.supportTickets.findIndex((item) => item.id === ticket.id);
  db.supportTickets[index] = normalizeSupportTicket(result.ticket);
  const sla = buildSupportTicketView(db.supportTickets[index]).sla;
  recordAdminAudit(db, req, {
    category: "support",
    actionKey: "support_ticket_updated",
    actionLabel: "Support ticket triaged",
    entityType: "support_ticket",
    entityId: ticket.id,
    ticketNumber: result.ticket.ticketNumber,
    summary: `Support ticket ${result.ticket.ticketNumber} updated: ${result.changed.join("; ") || result.ticket.status}.`,
    details: {
      previousStatus: result.previousStatus,
      status: result.ticket.status,
      previousPriority: result.previousPriority,
      priority: result.ticket.priority,
      assignedTo: result.ticket.assignedTo,
      slaState: sla.state,
      slaBreached: sla.firstResponseBreached || sla.resolutionBreached
    }
  });
  writeDb(db);
  return res.json({
    ok: true,
    message: "Support ticket updated.",
    ticket: buildSupportTicketView(db.supportTickets[index]),
    summary: buildSupportSummary(db.supportTickets)
  });
});

router.post("/tickets/:id/reply", (req, res) => {
  const db = readDb();
  ensureSupportCollections(db);
  const ticket = findTicket(db, req.params.id);
  if (!ticket) {
    return res.status(404).json({ code: "SUPPORT_TICKET_NOT_FOUND", message: "Support ticket not found." });
  }
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const reply = String(body.message || body.reply || "").trim();
  if (!reply) {
    return res.status(400).json({ code: "SUPPORT_REPLY_REQUIRED", message: "Reply message is required." });
  }
  const normalized = normalizeSupportTicket(ticket);
  const nextStatus = body.status
    ? String(body.status).trim()
    : (normalized.status === "open" || normalized.status === "triaged" ? "in_progress" : normalized.status);
  const updated = addSupportTimelineMessage(normalized, {
    message: reply,
    actorRole: "admin",
    actor: req.user.email || "admin",
    status: nextStatus,
    internal: body.internal === true,
    label: "Support reply"
  });
  if (body.priority) {
    updated.priority = normalizeSupportPriority(body.priority);
  }
  const index = db.supportTickets.findIndex((item) => item.id === ticket.id);
  db.supportTickets[index] = normalizeSupportTicket(updated);
  recordAdminAudit(db, req, {
    category: "support",
    actionKey: "support_ticket_replied",
    actionLabel: "Support reply sent",
    entityType: "support_ticket",
    entityId: ticket.id,
    ticketNumber: ticket.ticketNumber,
    summary: `Replied to support ticket ${ticket.ticketNumber} (${db.supportTickets[index].status}).`,
    details: {
      status: db.supportTickets[index].status,
      internal: body.internal === true,
      priority: db.supportTickets[index].priority
    }
  });
  writeDb(db);
  return res.json({
    ok: true,
    message: "Support reply sent.",
    ticket: buildSupportTicketView(db.supportTickets[index]),
    summary: buildSupportSummary(db.supportTickets)
  });
});

module.exports = router;
