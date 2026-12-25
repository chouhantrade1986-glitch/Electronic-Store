/* ==========================================================================
   ElectroMart - Phase 111 Customer Support Helpdesk engine
   --------------------------------------------------------------------------
   Reuses the Phase 108 after-sales case/timeline primitives
   (buildAfterSalesTimelineEntry / isFinalAfterSalesStatus) so every support
   ticket carries an append-only timeline, SLA due timestamps and deterministic
   status metadata for customer tracking and Seller Central triage.
   ========================================================================== */
"use strict";

const { randomBytes, randomUUID } = require("crypto");
const {
  buildAfterSalesTimelineEntry,
  isFinalAfterSalesStatus
} = require("./afterSalesCases");

const SUPPORT_CATEGORIES = new Set([
  "order",
  "payment",
  "refund",
  "delivery",
  "product",
  "account",
  "other"
]);

const SUPPORT_STATUSES = new Set([
  "open",
  "triaged",
  "in_progress",
  "waiting_customer",
  "escalated",
  "resolved",
  "closed"
]);

const SUPPORT_PRIORITIES = new Set(["low", "normal", "high", "urgent"]);

const SUPPORT_STATUS_LABELS = {
  open: "Open",
  triaged: "Triaged",
  in_progress: "In progress",
  waiting_customer: "Waiting on customer",
  escalated: "Escalated",
  resolved: "Resolved",
  closed: "Closed"
};

const SUPPORT_PRIORITY_LABELS = {
  low: "Low",
  normal: "Normal",
  high: "High",
  urgent: "Urgent"
};

const SUPPORT_CATEGORY_LABELS = {
  order: "Order help",
  payment: "Payment issue",
  refund: "Refund status",
  delivery: "Delivery / tracking",
  product: "Product question",
  account: "Account & security",
  other: "Other"
};

// SLA targets in minutes. First response is measured from creation to the
// first staff reply; resolution is measured from creation to resolved.
const SUPPORT_SLA_TARGETS = {
  urgent: { firstResponseMinutes: 30, resolutionMinutes: 240 },
  high: { firstResponseMinutes: 60, resolutionMinutes: 480 },
  normal: { firstResponseMinutes: 120, resolutionMinutes: 1440 },
  low: { firstResponseMinutes: 480, resolutionMinutes: 2880 }
};

const SUPPORT_FINAL_STATUSES = new Set(["resolved", "closed"]);

function asDateMs(value, fallback) {
  const ms = Date.parse(String(value || ""));
  if (Number.isFinite(ms)) return ms;
  return fallback !== undefined ? fallback : 0;
}

function toIsoDate(value, fallback) {
  const ms = asDateMs(value, NaN);
  if (Number.isFinite(ms)) return new Date(ms).toISOString();
  const fallbackMs = asDateMs(fallback, NaN);
  if (Number.isFinite(fallbackMs)) return new Date(fallbackMs).toISOString();
  return new Date().toISOString();
}

function cleanText(value, maxLength) {
  const text = String(value === undefined || value === null ? "" : value).trim();
  if (!text) return "";
  return typeof maxLength === "number" ? text.slice(0, maxLength) : text;
}

function normalizeSupportCategory(value) {
  const raw = cleanText(value).toLowerCase();
  return SUPPORT_CATEGORIES.has(raw) ? raw : "other";
}

function normalizeSupportStatus(value) {
  const raw = cleanText(value).toLowerCase().replace(/[\s-]+/g, "_");
  return SUPPORT_STATUSES.has(raw) ? raw : "open";
}

function normalizeSupportPriority(value) {
  const raw = cleanText(value).toLowerCase();
  return SUPPORT_PRIORITIES.has(raw) ? raw : "normal";
}

function isFinalSupportStatus(status) {
  return SUPPORT_FINAL_STATUSES.has(normalizeSupportStatus(status));
}

function generateTicketNumber(createdAt, seed) {
  const date = new Date(toIsoDate(createdAt));
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const tail = String(seed || randomBytes(5).toString("hex")).replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 4) || "0000";
  return `EM-SUP-${y}${m}${d}-${tail}`;
}

function ensureSupportCollections(db) {
  if (!db || typeof db !== "object") return [];
  if (!Array.isArray(db.supportTickets)) {
    db.supportTickets = [];
  }
  return db.supportTickets;
}

function computeSupportSla(ticket, now = new Date()) {
  const normalizedPriority = normalizeSupportPriority(ticket && ticket.priority);
  const targets = SUPPORT_SLA_TARGETS[normalizedPriority] || SUPPORT_SLA_TARGETS.normal;
  const createdAtMs = asDateMs(ticket && ticket.createdAt, Date.now());
  const nowMs = now instanceof Date ? now.getTime() : asDateMs(now, Date.now());
  const firstResponseDueMs = createdAtMs + targets.firstResponseMinutes * 60 * 1000;
  const resolutionDueMs = createdAtMs + targets.resolutionMinutes * 60 * 1000;
  const firstResponseAtMs = asDateMs(ticket && ticket.firstResponseAt, NaN);
  const resolvedAtMs = asDateMs(ticket && ticket.resolvedAt, NaN);
  const final = isFinalSupportStatus(ticket && ticket.status);

  const firstResponseBreached = Number.isFinite(firstResponseAtMs)
    ? firstResponseAtMs > firstResponseDueMs
    : (!final && nowMs > firstResponseDueMs);
  const resolutionBreached = Number.isFinite(resolvedAtMs)
    ? resolvedAtMs > resolutionDueMs
    : (final ? false : nowMs > resolutionDueMs);

  let state = "on_track";
  if (firstResponseBreached || resolutionBreached) {
    state = "breached";
  } else if (final) {
    state = "met";
  } else if (
    (!Number.isFinite(firstResponseAtMs) && firstResponseDueMs - nowMs <= 30 * 60 * 1000)
    || resolutionDueMs - nowMs <= 60 * 60 * 1000
  ) {
    state = "due_soon";
  } else if (Number.isFinite(firstResponseAtMs) && nowMs > resolutionDueMs) {
    state = "breached";
  }

  return {
    state,
    label: state === "breached" ? "SLA breached" : state === "due_soon" ? "SLA due soon" : state === "met" ? "SLA met" : "On track",
    priority: normalizedPriority,
    targets,
    firstResponseDueAt: new Date(firstResponseDueMs).toISOString(),
    resolutionDueAt: new Date(resolutionDueMs).toISOString(),
    firstResponseBreached,
    resolutionBreached,
    firstResponseRemainingMinutes: Math.round((firstResponseDueMs - nowMs) / 60000),
    resolutionRemainingMinutes: Math.round((resolutionDueMs - nowMs) / 60000)
  };
}

function buildSupportTimelineEntry(status, createdAt, note, overrides = {}) {
  return buildAfterSalesTimelineEntry(normalizeSupportStatus(status), createdAt, note, {
    label: overrides.label || SUPPORT_STATUS_LABELS[normalizeSupportStatus(status)] || "Update",
    actor: overrides.actor || "system",
    details: overrides.details || null
  });
}

function normalizeSupportTicket(item = {}) {
  const createdAt = toIsoDate(item.createdAt);
  const status = normalizeSupportStatus(item.status);
  const priority = normalizeSupportPriority(item.priority || item.severity);
  const category = normalizeSupportCategory(item.category);
  const id = cleanText(item.id) || randomUUID();
  const ticketNumber = cleanText(item.ticketNumber) || generateTicketNumber(createdAt, id.replace(/-/g, ""));
  const rawTimeline = Array.isArray(item.timeline) ? item.timeline : [];
  const timeline = rawTimeline
    .map((entry) => buildSupportTimelineEntry(
      entry && entry.status,
      entry && entry.createdAt ? entry.createdAt : createdAt,
      entry && entry.note ? entry.note : "",
      {
        label: entry && entry.label ? entry.label : "",
        actor: entry && entry.actor ? entry.actor : "system",
        details: entry && entry.details && typeof entry.details === "object" ? entry.details : null
      }
    ))
    .sort((left, right) => asDateMs(left.createdAt) - asDateMs(right.createdAt));

  if (!timeline.length) {
    timeline.push(buildSupportTimelineEntry(status, createdAt, item.message || item.subject || "", {
      actor: item.requestedBy || "customer"
    }));
  }

  const normalized = {
    id,
    ticketNumber,
    userId: cleanText(item.userId),
    customerName: cleanText(item.customerName || item.name) || "ElectroMart Customer",
    customerEmail: cleanText(item.customerEmail || item.email).toLowerCase(),
    customerMobile: cleanText(item.customerMobile || item.mobile, 32),
    orderId: cleanText(item.orderId && item.orderId !== "N/A" ? item.orderId : "", 80),
    category,
    subject: cleanText(item.subject, 160) || "Support request",
    message: cleanText(item.message, 4000),
    priority,
    status,
    assignedTo: cleanText(item.assignedTo || item.assignee, 120),
    source: cleanText(item.source, 40) || "help-center",
    tags: Array.isArray(item.tags) ? item.tags.map((tag) => cleanText(tag, 40)).filter(Boolean).slice(0, 8) : [],
    firstResponseAt: item.firstResponseAt ? toIsoDate(item.firstResponseAt) : "",
    resolvedAt: item.resolvedAt ? toIsoDate(item.resolvedAt) : "",
    closedAt: item.closedAt ? toIsoDate(item.closedAt) : "",
    createdAt,
    updatedAt: toIsoDate(item.updatedAt || createdAt),
    timeline
  };

  if (isFinalSupportStatus(status) && !normalized.resolvedAt && status === "resolved") {
    normalized.resolvedAt = normalized.updatedAt;
  }
  if (status === "closed" && !normalized.closedAt) {
    normalized.closedAt = normalized.updatedAt;
  }
  if (typeof item.isFinal === "boolean" && !normalized.resolvedAt && item.isFinal) {
    normalized.resolvedAt = normalized.updatedAt;
  }
  return normalized;
}

function buildSupportTicketView(ticket, now = new Date()) {
  const normalized = normalizeSupportTicket(ticket);
  const sla = computeSupportSla(normalized, now);
  return {
    ...normalized,
    categoryLabel: SUPPORT_CATEGORY_LABELS[normalized.category] || "Other",
    priorityLabel: SUPPORT_PRIORITY_LABELS[normalized.priority] || "Normal",
    statusLabel: SUPPORT_STATUS_LABELS[normalized.status] || "Open",
    final: isFinalSupportStatus(normalized.status),
    sla,
    latestUpdate: normalized.timeline.length ? normalized.timeline[normalized.timeline.length - 1] : null,
    statusOptions: Array.from(SUPPORT_STATUSES),
    priorityOptions: Array.from(SUPPORT_PRIORITIES)
  };
}

function createSupportTicket(db, user, payload = {}) {
  ensureSupportCollections(db);
  if (!user || !user.id) {
    return { ok: false, status: 401, message: "Sign in to open a support ticket." };
  }
  const subject = cleanText(payload.subject, 160);
  const message = cleanText(payload.message, 4000);
  if (!subject) {
    return { ok: false, status: 400, code: "SUPPORT_SUBJECT_REQUIRED", message: "A ticket subject is required." };
  }
  if (!message) {
    return { ok: false, status: 400, code: "SUPPORT_MESSAGE_REQUIRED", message: "A ticket description is required." };
  }
  const now = new Date().toISOString();
  const id = randomUUID();
  const createdAt = toIsoDate(now);
  const ticketNumber = generateTicketNumber(createdAt, id.replace(/-/g, ""));
  const category = normalizeSupportCategory(payload.category);
  const priority = normalizeSupportPriority(payload.priority);
  const initialStatus = payload.status ? normalizeSupportStatus(payload.status) : "open";
  const ticket = normalizeSupportTicket({
    id,
    ticketNumber,
    userId: user.id,
    customerName: cleanText(payload.customerName || user.name) || "ElectroMart Customer",
    customerEmail: cleanText(payload.customerEmail || user.email).toLowerCase(),
    customerMobile: cleanText(payload.customerMobile || user.mobile, 32),
    orderId: payload.orderId,
    category,
    subject,
    message,
    priority,
    status: initialStatus,
    assignedTo: payload.assignedTo,
    source: payload.source || "help-center",
    tags: payload.tags,
    createdAt,
    updatedAt: createdAt,
    timeline: [buildSupportTimelineEntry(initialStatus, createdAt, message, {
      label: "Ticket created",
      actor: cleanText(payload.customerEmail || user.email).toLowerCase() || "customer",
      details: { category, priority, source: payload.source || "help-center" }
    })]
  });
  db.supportTickets.push(ticket);
  return { ok: true, status: 201, ticket: normalizeSupportTicket(ticket) };
}

function canAccessSupportTicket(user, ticket) {
  if (!user || !ticket) return false;
  if (user.role === "admin") return true;
  const userId = cleanText(user.id);
  const ticketUserId = cleanText(ticket.userId);
  if (userId && ticketUserId && userId === ticketUserId) return true;
  const email = cleanText(user.email).toLowerCase();
  const ticketEmail = cleanText(ticket.customerEmail).toLowerCase();
  return Boolean(email && ticketEmail && email === ticketEmail);
}

function addSupportTimelineMessage(ticket, params = {}) {
  const normalized = normalizeSupportTicket(ticket);
  const now = toIsoDate(params.at || new Date().toISOString());
  const actorRole = cleanText(params.actorRole || params.authorType, 32).toLowerCase() || "customer";
  const message = cleanText(params.message, 4000);
  const entry = buildSupportTimelineEntry(
    params.status || normalized.status,
    now,
    message,
    {
      label: params.label || (actorRole === "admin" ? "Support reply" : "Customer reply"),
      actor: cleanText(params.actor || actorRole, 120) || actorRole,
      details: {
        authorType: actorRole,
        internal: params.internal === true,
        status: normalizeSupportStatus(params.status || normalized.status)
      }
    }
  );
  normalized.timeline.push(entry);
  normalized.updatedAt = now;
  if (actorRole === "admin" && !normalized.firstResponseAt) {
    normalized.firstResponseAt = now;
  }
  if (params.status) {
    normalized.status = normalizeSupportStatus(params.status);
    if (normalized.status === "resolved") normalized.resolvedAt = now;
    if (normalized.status === "closed") normalized.closedAt = now;
  }
  return normalized;
}

function updateSupportTicket(ticket, patch = {}, options = {}) {
  if (!ticket) {
    return { ok: false, status: 404, message: "Support ticket not found." };
  }
  const normalized = normalizeSupportTicket(ticket);
  const now = toIsoDate(options.at || new Date().toISOString());
  const actor = cleanText(options.actor || patch.actor || "admin", 120) || "admin";
  const previousStatus = normalized.status;
  const previousPriority = normalized.priority;
  const nextStatus = patch.status !== undefined && patch.status !== null && cleanText(patch.status)
    ? normalizeSupportStatus(patch.status)
    : normalized.status;
  const nextPriority = patch.priority !== undefined && patch.priority !== null && cleanText(patch.priority)
    ? normalizeSupportPriority(patch.priority)
    : normalized.priority;
  const statusProvided = patch.status !== undefined && patch.status !== null && cleanText(patch.status);
  const priorityProvided = patch.priority !== undefined && patch.priority !== null && cleanText(patch.priority);
  const assigneeProvided = patch.assignedTo !== undefined || patch.assignee !== undefined;
  const nextAssignee = assigneeProvided
    ? cleanText(patch.assignedTo !== undefined ? patch.assignedTo : patch.assignee, 120)
    : normalized.assignedTo;
  const note = cleanText(patch.note || patch.adminNote || patch.message, 4000);
  const reply = cleanText(patch.reply, 4000);
  const messageText = reply || note;
  const majorChange = statusProvided && nextStatus !== previousStatus;
  const priorityChange = priorityProvided && nextPriority !== previousPriority;
  const assigneeChange = assigneeProvided && nextAssignee !== normalized.assignedTo;
  const hasChange = majorChange || priorityChange || assigneeChange || Boolean(note) || Boolean(reply);

  if (!hasChange) {
    return { ok: false, status: 400, code: "SUPPORT_NO_CHANGES", message: "Provide a status, priority, assignee, reply or note." };
  }

  const changed = [];
  if (majorChange) changed.push(`status ${previousStatus} -> ${nextStatus}`);
  if (priorityChange) changed.push(`priority ${previousPriority} -> ${nextPriority}`);
  if (assigneeChange) changed.push(`assignee ${normalized.assignedTo || "unassigned"} -> ${nextAssignee || "unassigned"}`);

  normalized.status = nextStatus;
  normalized.priority = nextPriority;
  normalized.assignedTo = nextAssignee;
  normalized.updatedAt = now;
  if (messageText) {
    const isInternal = reply ? false : patch.internal !== false;
    const entryStatus = nextStatus;
    normalized.timeline.push(buildSupportTimelineEntry(entryStatus, now, messageText, {
      label: reply ? "Support reply" : `Triage note: ${SUPPORT_STATUS_LABELS[nextStatus] || nextStatus}`,
      actor,
      details: {
        authorType: "admin",
        internal: isInternal,
        status: nextStatus,
        priority: nextPriority,
        assignedTo: nextAssignee,
        previousStatus,
        previousPriority
      }
    }));
  } else {
    normalized.timeline.push(buildSupportTimelineEntry(nextStatus, now, changed.join("; ") || "Ticket updated", {
      label: `Status: ${SUPPORT_STATUS_LABELS[nextStatus] || nextStatus}`,
      actor,
      details: {
        authorType: "admin",
        internal: true,
        status: nextStatus,
        priority: nextPriority,
        assignedTo: nextAssignee,
        previousStatus,
        previousPriority
      }
    }));
  }
  if (!normalized.firstResponseAt && (reply || majorChange || note)) {
    normalized.firstResponseAt = now;
  }
  if (nextStatus === "resolved" && !normalized.resolvedAt) {
    normalized.resolvedAt = now;
  }
  if (nextStatus === "closed" && !normalized.closedAt) {
    normalized.closedAt = now;
  }
  if (nextStatus !== "resolved" && nextStatus !== "closed") {
    normalized.resolvedAt = "";
    normalized.closedAt = "";
  }
  return {
    ok: true,
    status: 200,
    ticket: normalizeSupportTicket(normalized),
    previousStatus,
    previousPriority,
    changed
  };
}

function buildSupportSummary(tickets = []) {
  const summary = {
    total: 0,
    open: 0,
    triaged: 0,
    in_progress: 0,
    waiting_customer: 0,
    escalated: 0,
    resolved: 0,
    closed: 0,
    slaBreached: 0,
    slaDueSoon: 0,
    slaMet: 0
  };
  const now = new Date();
  tickets.forEach((raw) => {
    const ticket = normalizeSupportTicket(raw);
    summary.total += 1;
    summary[ticket.status] = (summary[ticket.status] || 0) + 1;
    const sla = computeSupportSla(ticket, now);
    if (sla.state === "breached") summary.slaBreached += 1;
    else if (sla.state === "due_soon") summary.slaDueSoon += 1;
    else if (sla.state === "met") summary.slaMet += 1;
  });
  summary.openCases = summary.open + summary.triaged + summary.in_progress + summary.waiting_customer + summary.escalated;
  return summary;
}

function listSupportTickets(db, filters = {}) {
  ensureSupportCollections(db);
  const search = cleanText(filters.search).toLowerCase();
  const status = cleanText(filters.status).toLowerCase();
  const priority = cleanText(filters.priority).toLowerCase();
  const category = cleanText(filters.category).toLowerCase();
  const slaState = cleanText(filters.sla).toLowerCase();
  const userId = cleanText(filters.userId);
  const orderId = cleanText(filters.orderId);
  const now = filters.now instanceof Date ? filters.now : new Date();

  return db.supportTickets
    .map((item) => buildSupportTicketView(item, now))
    .filter((ticket) => {
      if (userId && ticket.userId !== userId) return false;
      if (orderId && ticket.orderId !== orderId) return false;
      if (status && status !== "all" && !(status === "open_cases" ? ["open", "triaged", "in_progress", "waiting_customer", "escalated"].includes(ticket.status) : ticket.status === status)) return false;
      if (priority && priority !== "all" && ticket.priority !== priority) return false;
      if (category && category !== "all" && ticket.category !== category) return false;
      if (slaState && slaState !== "all" && ticket.sla.state !== slaState) return false;
      if (!search) return true;
      const haystack = [
        ticket.id,
        ticket.ticketNumber,
        ticket.subject,
        ticket.message,
        ticket.customerName,
        ticket.customerEmail,
        ticket.orderId,
        ticket.assignedTo,
        ticket.category,
        ticket.priority,
        ticket.status
      ].join(" ").toLowerCase();
      return haystack.includes(search);
    })
    .sort((left, right) => asDateMs(right.updatedAt || right.createdAt) - asDateMs(left.updatedAt || left.createdAt));
}

module.exports = {
  SUPPORT_CATEGORIES,
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_FINAL_STATUSES,
  SUPPORT_PRIORITIES,
  SUPPORT_PRIORITY_LABELS,
  SUPPORT_SLA_TARGETS,
  SUPPORT_STATUSES,
  SUPPORT_STATUS_LABELS,
  addSupportTimelineMessage,
  buildSupportSummary,
  buildSupportTicketView,
  buildSupportTimelineEntry,
  canAccessSupportTicket,
  computeSupportSla,
  createSupportTicket,
  ensureSupportCollections,
  generateTicketNumber,
  isFinalSupportStatus,
  listSupportTickets,
  normalizeSupportCategory,
  normalizeSupportPriority,
  normalizeSupportStatus,
  normalizeSupportTicket,
  updateSupportTicket
};
