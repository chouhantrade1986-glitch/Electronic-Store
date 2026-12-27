/* ==========================================================================
   ElectroMart - Phase 123 persisted notification-queue telemetry
   --------------------------------------------------------------------------
   Builds a bounded, PII-free snapshot of `orderNotifications` (status and
   channel counters plus recent metadata only - never destinations, emails,
   phone numbers, subjects, message bodies or error strings) and persists it
   through the bounded telemetry file. The authoritative queue remains in the
   main ElectroMart datastore; this snapshot keeps operators informed across
   cold starts and restarts.
   ========================================================================== */
"use strict";

const {
  queueTelemetrySectionWrite,
  readPersistedTelemetrySection,
  persistTelemetrySectionNow
} = require("./telemetryPersistence");

const TELEMETRY_SECTION = "notificationQueue";
const MAX_RECENT_QUEUE_ITEMS = 50;
const QUEUE_STATUSES = Object.freeze(["queued", "sent", "failed", "muted", "pending", "skipped"]);

function normalizeStatus(value) {
  const status = String(value || "").trim().toLowerCase();
  return QUEUE_STATUSES.includes(status) ? status : "unknown";
}

function normalizeChannel(value) {
  const channel = String(value || "email").trim().toLowerCase();
  return ["email", "sms", "whatsapp"].includes(channel) ? channel : "unknown";
}

function normalizeToken(value, maxLength = 80) {
  return String(value || "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, maxLength);
}

function normalizeTimestamp(value) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function buildNotificationQueueSnapshot(db, options = {}) {
  const maxRecent = Math.max(1, Math.min(MAX_RECENT_QUEUE_ITEMS, Number(options.maxRecent) || MAX_RECENT_QUEUE_ITEMS));
  const list = Array.isArray(db && db.orderNotifications) ? db.orderNotifications : [];
  const byStatus = {};
  const byChannel = {};
  const recent = [];
  let queued = 0;
  let failed = 0;
  let sent = 0;
  let muted = 0;

  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const status = normalizeStatus(item.status);
    const channel = normalizeChannel(item.channel);
    byStatus[status] = (byStatus[status] || 0) + 1;
    byChannel[channel] = (byChannel[channel] || 0) + 1;
    if (status === "queued") queued += 1;
    if (status === "failed") failed += 1;
    if (status === "sent") sent += 1;
    if (status === "muted") muted += 1;
    if (status === "queued" || status === "failed" || status === "pending") {
      recent.push({
        id: normalizeToken(item.id, 80),
        orderId: normalizeToken(item.orderId, 80),
        eventKey: normalizeToken(item.eventKey, 60),
        channel,
        status,
        provider: normalizeToken(item.provider, 40),
        createdAt: normalizeTimestamp(item.createdAt),
        sentAt: normalizeTimestamp(item.sentAt),
        hasError: Boolean(item.error)
      });
    }
  }

  recent.sort((left, right) => String(right.createdAt || "").localeCompare(String(left.createdAt || "")));

  return {
    version: "phase123-v1",
    total: list.length,
    queued,
    failed,
    sent,
    muted,
    byStatus,
    byChannel,
    recent: recent.slice(0, maxRecent)
  };
}

function persistNotificationQueueState(db, options = {}) {
  return persistTelemetrySectionNow(TELEMETRY_SECTION, buildNotificationQueueSnapshot(db, options), options);
}

function scheduleNotificationQueuePersistence(db, options = {}) {
  return queueTelemetrySectionWrite(
    TELEMETRY_SECTION,
    () => buildNotificationQueueSnapshot(db, options),
    options
  );
}

function restoreNotificationQueueState(options = {}) {
  const result = readPersistedTelemetrySection(TELEMETRY_SECTION, options);
  if (!result.ok || !result.found || !result.section) {
    return {
      restored: false,
      snapshot: null,
      errorCode: result.errorCode || ""
    };
  }
  const source = result.section;
  const recent = Array.isArray(source.recent) ? source.recent.slice(0, MAX_RECENT_QUEUE_ITEMS) : [];
  return {
    restored: true,
    snapshot: {
      version: "phase123-v1",
      total: Math.max(0, Math.floor(Number(source.total) || 0)),
      queued: Math.max(0, Math.floor(Number(source.queued) || 0)),
      failed: Math.max(0, Math.floor(Number(source.failed) || 0)),
      sent: Math.max(0, Math.floor(Number(source.sent) || 0)),
      muted: Math.max(0, Math.floor(Number(source.muted) || 0)),
      byStatus: source.byStatus && typeof source.byStatus === "object" ? source.byStatus : {},
      byChannel: source.byChannel && typeof source.byChannel === "object" ? source.byChannel : {},
      recent: recent.map((item) => ({
        id: normalizeToken(item && item.id, 80),
        orderId: normalizeToken(item && item.orderId, 80),
        eventKey: normalizeToken(item && item.eventKey, 60),
        channel: normalizeChannel(item && item.channel),
        status: normalizeStatus(item && item.status),
        provider: normalizeToken(item && item.provider, 40),
        createdAt: normalizeTimestamp(item && item.createdAt),
        sentAt: normalizeTimestamp(item && item.sentAt),
        hasError: Boolean(item && item.hasError)
      }))
    },
    errorCode: ""
  };
}

module.exports = {
  MAX_RECENT_QUEUE_ITEMS,
  QUEUE_STATUSES,
  TELEMETRY_SECTION,
  buildNotificationQueueSnapshot,
  normalizeChannel,
  normalizeStatus,
  persistNotificationQueueState,
  restoreNotificationQueueState,
  scheduleNotificationQueuePersistence
};
