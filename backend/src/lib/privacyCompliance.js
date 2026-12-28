/* ==========================================================================
   ElectroMart - Phase 133A DPDP Act 2023 & GDPR privacy compliance engine
   --------------------------------------------------------------------------
   Pure-ish domain helpers shared by /api/privacy routes and tests:

     - consent versioning / append-only audit ledger
     - authenticated data export with secret redaction
     - OTP step-up deletion that anonymizes PII while preserving statutory
       GST/order records for 8 years
     - grievance tickets with 48-hour acknowledgement and 15-day resolution
       SLA tracking

   No helper writes to disk directly; callers persist via writeDb(db).
   ========================================================================== */
"use strict";

const { randomUUID } = require("crypto");
const {
  createSecureOtpChallenge,
  verifySecureOtpChallenge
} = require("./otpSecurity");

const PRIVACY_CONSENT_VERSION = "dpdp-gdpr-2026.1";
const STATUTORY_RETENTION_YEARS = 8;
const GRIEVANCE_ACK_SLA_HOURS = 48;
const GRIEVANCE_RESOLUTION_SLA_DAYS = 15;
const GRIEVANCE_RESOLVED_STATUSES = new Set(["resolved", "closed", "rejected"]);
const GRIEVANCE_STATUSES = new Set(["open", "acknowledged", "in_progress", "escalated", "resolved", "closed", "rejected"]);
const SENSITIVE_KEY_PATTERN = /(password|passwd|secret|token|authorization|api[-_]?key|private[-_]?key|otp|codehash|passwordhash|salt|hash|twofactor|mfa|cvv|cardnumber|signature|cookie|sessionversion)/i;
const ORDER_PII_KEY_PATTERN = /^(?:customer(name|email|mobile|phone|address)|shippingaddress|billingaddress|deliveryaddress|contact(name|email|mobile|phone)|recipient(name|email|mobile|phone)|buyer(name|email|mobile|phone)|phone|email|address)$/i;

function ensurePrivacyCollections(db) {
  ["privacyConsents", "privacyGrievances", "privacyAuditLog"].forEach((name) => {
    if (!Array.isArray(db[name])) {
      db[name] = [];
    }
  });
  return db;
}

function parseTimeMs(value, fallbackMs) {
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : fallbackMs;
}

function appendPrivacyAudit(db, entry = {}) {
  ensurePrivacyCollections(db);
  const record = {
    id: String(entry.id || randomUUID()),
    action: String(entry.action || "privacy_event"),
    userId: String(entry.userId || ""),
    actorRole: String(entry.actorRole || "customer"),
    entityType: String(entry.entityType || "user"),
    entityId: String(entry.entityId || entry.userId || ""),
    metadata: entry.metadata && typeof entry.metadata === "object" ? { ...entry.metadata } : {},
    createdAt: String(entry.createdAt || new Date().toISOString())
  };
  db.privacyAuditLog.push(record);
  if (db.privacyAuditLog.length > 10000) {
    db.privacyAuditLog = db.privacyAuditLog.slice(-10000);
  }
  return record;
}

function listConsentsForUser(db, userId) {
  ensurePrivacyCollections(db);
  return db.privacyConsents
    .filter((entry) => entry && String(entry.userId || "") === String(userId))
    .slice()
    .sort((left, right) => parseTimeMs(left.createdAt, 0) - parseTimeMs(right.createdAt, 0));
}

function buildConsentSummary(db, userId) {
  const history = listConsentsForUser(db, userId);
  const latest = history.length > 0 ? history[history.length - 1] : null;
  return {
    consentVersion: PRIVACY_CONSENT_VERSION,
    currentConsent: latest || {
      userId: String(userId),
      version: PRIVACY_CONSENT_VERSION,
      essential: true,
      analytics: false,
      marketing: false,
      action: "not_recorded",
      source: "system",
      createdAt: null
    },
    history
  };
}

function recordPrivacyConsent(db, userId, body = {}, options = {}) {
  ensurePrivacyCollections(db);
  const nowIso = String(options.now || new Date().toISOString());
  const analytics = body.analytics === true;
  const marketing = body.marketing === true;
  const source = String(body.source || "api").trim().slice(0, 60) || "api";
  const previous = listConsentsForUser(db, userId).pop() || null;
  const previousActive = Boolean(previous && (previous.analytics === true || previous.marketing === true));
  const nextActive = analytics || marketing;
  let action = "updated";
  if (!nextActive && previousActive) {
    action = "withdrawn";
  } else if (nextActive && !previousActive) {
    action = "granted";
  } else if (!previous) {
    action = "granted";
  } else if (previous.analytics === analytics && previous.marketing === marketing) {
    action = "updated";
  }
  const consent = {
    id: randomUUID(),
    userId: String(userId),
    version: PRIVACY_CONSENT_VERSION,
    essential: true,
    analytics,
    marketing,
    action,
    source,
    createdAt: nowIso,
    updatedAt: nowIso
  };
  db.privacyConsents.push(consent);
  const user = db.users && db.users.find((item) => item && String(item.id) === String(userId));
  if (user) {
    user.privacyConsent = {
      version: PRIVACY_CONSENT_VERSION,
      essential: true,
      analytics,
      marketing,
      action,
      updatedAt: nowIso
    };
  }
  const audit = appendPrivacyAudit(db, {
    action: "privacy_consent_recorded",
    userId,
    actorRole: "customer",
    entityType: "privacy_consent",
    entityId: consent.id,
    metadata: {
      version: PRIVACY_CONSENT_VERSION,
      essential: true,
      analytics,
      marketing,
      action,
      source
    },
    createdAt: nowIso
  });
  return { consent, audit };
}

function sanitizeForExport(value, key = "") {
  if (key && SENSITIVE_KEY_PATTERN.test(String(key))) {
    return undefined;
  }
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => sanitizeForExport(item, ""))
      .filter((item) => item !== undefined);
  }
  if (value && typeof value === "object") {
    if (value instanceof Date) {
      return value.toISOString();
    }
    const output = {};
    Object.entries(value).forEach(([entryKey, entryValue]) => {
      const sanitized = sanitizeForExport(entryValue, entryKey);
      if (sanitized !== undefined) {
        output[entryKey] = sanitized;
      }
    });
    return output;
  }
  return value;
}

function buildPrivacyExport(db, userId, options = {}) {
  ensurePrivacyCollections(db);
  const nowIso = String(options.now || new Date().toISOString());
  const user = (db.users || []).find((item) => item && String(item.id) === String(userId));
  if (!user) {
    return null;
  }
  const rawProfile = {
    id: user.id,
    name: user.name || "",
    email: user.email || "",
    mobile: user.mobile || "",
    address: user.address || "",
    addresses: Array.isArray(user.addresses) ? user.addresses : [],
    role: user.role || "customer",
    organizationId: user.organizationId || "",
    emailVerified: Boolean(user.emailVerified),
    phoneVerified: Boolean(user.phoneVerified),
    socialConsent: user.socialConsent || null,
    privacyConsent: user.privacyConsent || null,
    createdAt: user.createdAt || null,
    updatedAt: user.updatedAt || null
  };
  const profile = sanitizeForExport(rawProfile, "");
  const orders = (db.orders || [])
    .filter((order) => order && String(order.userId || "") === String(userId))
    .map((order) => sanitizeForExport(order, ""));
  const consents = listConsentsForUser(db, userId).map((entry) => sanitizeForExport(entry, ""));
  const grievances = (db.privacyGrievances || [])
    .filter((entry) => entry && String(entry.userId || "") === String(userId))
    .map((entry) => decorateGrievance(entry, nowIso));
  return {
    exportedAt: nowIso,
    formatVersion: "phase133a-1",
    subjectUserId: String(userId),
    consentVersion: PRIVACY_CONSENT_VERSION,
    retention: {
      statutoryRetentionYears: STATUTORY_RETENTION_YEARS,
      statutoryBasis: "GST and accounting record retention (8 years)",
      orderRecordsRetainedAfterDeletion: true,
      note: "Deletion anonymizes personal identifiers while retaining statutory financial records for 8 years."
    },
    profile,
    orders,
    consents,
    grievances
  };
}

function buildDeletionConsentEntry(db, userId, nowIso) {
  ensurePrivacyCollections(db);
  return {
    id: randomUUID(),
    userId: String(userId),
    version: PRIVACY_CONSENT_VERSION,
    essential: true,
    analytics: false,
    marketing: false,
    action: "withdrawn",
    source: "account-deletion",
    createdAt: nowIso,
    updatedAt: nowIso
  };
}

function anonymizePiiString(value, replacement = "REDACTED") {
  return typeof value === "string" && value.trim() ? replacement : value;
}

function anonymizeOrderPii(order, context) {
  const source = order && typeof order === "object" ? order : {};
  const createdAtMs = parseTimeMs(source.createdAt, Date.now());
  const retentionUntil = new Date(createdAtMs);
  retentionUntil.setUTCFullYear(retentionUntil.getUTCFullYear() + STATUTORY_RETENTION_YEARS);
  const next = { ...source };
  const directReplacements = {
    customerName: "Deleted Customer",
    customerEmail: context.anonymizedEmail,
    customerMobile: "",
    customerPhone: "",
    shippingAddress: "REDACTED - statutory retention record",
    billingAddress: "REDACTED - statutory retention record",
    deliveryAddress: "REDACTED - statutory retention record",
    contactName: "Deleted Customer",
    contactEmail: context.anonymizedEmail,
    contactMobile: "",
    contactPhone: "",
    recipientName: "Deleted Customer",
    recipientPhone: "",
    buyerName: "Deleted Customer",
    buyerEmail: context.anonymizedEmail,
    buyerPhone: "",
    phone: "",
    email: context.anonymizedEmail,
    address: "REDACTED - statutory retention record"
  };
  Object.entries(directReplacements).forEach(([key, value]) => {
    if (Object.prototype.hasOwnProperty.call(next, key)) {
      next[key] = value;
    }
  });
  const scrubNested = (value, depth) => {
    if (depth > 6 || value === null || value === undefined) {
      return value;
    }
    if (Array.isArray(value)) {
      return value.map((item) => scrubNested(item, depth + 1));
    }
    if (typeof value === "object") {
      const output = {};
      Object.entries(value).forEach(([key, entryValue]) => {
        if (ORDER_PII_KEY_PATTERN.test(key)) {
          if (/email$/i.test(key)) {
            output[key] = context.anonymizedEmail;
          } else if (/(name)$/i.test(key)) {
            output[key] = "Deleted Customer";
          } else {
            output[key] = "REDACTED";
          }
          return;
        }
        output[key] = scrubNested(entryValue, depth + 1);
      });
      return output;
    }
    return value;
  };
  const scrubbed = scrubNested(next, 0);
  return {
    ...scrubbed,
    anonymized: true,
    anonymizedAt: context.nowIso,
    statutoryRetentionYears: STATUTORY_RETENTION_YEARS,
    retentionClass: "statutory-financial",
    retentionUntil: retentionUntil.toISOString(),
    retentionBasis: "GST and accounting record retention (8 years)"
  };
}

function anonymizeUserData(db, userId, options = {}) {
  ensurePrivacyCollections(db);
  const nowIso = String(options.now || new Date().toISOString());
  const users = Array.isArray(db.users) ? db.users : [];
  const userIndex = users.findIndex((item) => item && String(item.id) === String(userId));
  if (userIndex < 0) {
    return { ok: false, status: 404, code: "USER_NOT_FOUND", message: "Account not found." };
  }
  const user = users[userIndex];
  const previousEmail = String(user.email || "").trim().toLowerCase();
  const anonymizedEmail = `deleted+${String(userId).toLowerCase()}@privacy.electromart.in`;
  const nextSessionVersion = Math.max(1, Number(user.sessionVersion || 1) || 1) + 1;
  const anonymizedUser = {
    id: user.id,
    role: user.role || "customer",
    createdAt: user.createdAt || nowIso,
    updatedAt: nowIso,
    sessionVersion: nextSessionVersion,
    name: "Deleted Customer",
    email: anonymizedEmail,
    mobile: "",
    address: "",
    addresses: [],
    passwordHash: "",
    passwordSalt: "",
    security: {},
    socialConsent: null,
    authActivity: [],
    privacyConsent: {
      version: PRIVACY_CONSENT_VERSION,
      essential: true,
      analytics: false,
      marketing: false,
      action: "withdrawn",
      updatedAt: nowIso
    },
    emailVerified: false,
    phoneVerified: false,
    twoFactorEnabled: false,
    anonymized: true,
    anonymizedAt: nowIso,
    deletedAt: nowIso,
    privacyDeletionStatus: "anonymized"
  };
  if (user.organizationId) {
    anonymizedUser.organizationId = user.organizationId;
  }
  users[userIndex] = anonymizedUser;

  let ordersAnonymized = 0;
  let ordersPreserved = 0;
  if (Array.isArray(db.orders)) {
    db.orders = db.orders.map((order) => {
      if (!order || typeof order !== "object") {
        return order;
      }
      const belongsToUser = String(order.userId || "") === String(userId)
        || (previousEmail && String(order.customerEmail || "").trim().toLowerCase() === previousEmail);
      if (!belongsToUser) {
        return order;
      }
      ordersAnonymized += 1;
      ordersPreserved += 1;
      return anonymizeOrderPii(order, { anonymizedEmail, nowIso });
    });
  }

  if (Array.isArray(db.backInStockRequests)) {
    db.backInStockRequests = db.backInStockRequests.filter(
      (item) => !(item && previousEmail && String(item.email || "").trim().toLowerCase() === previousEmail)
    );
  }
  if (Array.isArray(db.backInStockNotifications)) {
    db.backInStockNotifications = db.backInStockNotifications.filter(
      (item) => !(item && previousEmail && String(item.email || "").trim().toLowerCase() === previousEmail)
    );
  }
  if (Array.isArray(db.privacyGrievances)) {
    db.privacyGrievances = db.privacyGrievances.map((grievance) => {
      if (!grievance || String(grievance.userId || "") !== String(userId)) {
        return grievance;
      }
      return {
        ...grievance,
        email: anonymizedEmail,
        description: "[redacted on account deletion]",
        updatedAt: nowIso
      };
    });
  }

  db.privacyConsents.push(buildDeletionConsentEntry(db, userId, nowIso));
  const audit = appendPrivacyAudit(db, {
    action: "privacy_delete_completed",
    userId,
    actorRole: "customer",
    entityType: "user",
    entityId: userId,
    metadata: {
      ordersPreserved,
      ordersAnonymized,
      statutoryRetentionYears: STATUTORY_RETENTION_YEARS,
      sessionVersion: nextSessionVersion,
      source: String(options.source || "api")
    },
    createdAt: nowIso
  });

  return {
    ok: true,
    anonymized: true,
    anonymizedAt: nowIso,
    retained: {
      statutoryRetentionYears: STATUTORY_RETENTION_YEARS,
      ordersPreserved,
      retentionClass: "statutory-financial"
    },
    auditId: audit.id
  };
}

async function requestPrivacyDeleteOtp(db, user, body = {}, options = {}) {
  ensurePrivacyCollections(db);
  if (!user) {
    return { ok: false, status: 401, message: "Unauthorized" };
  }
  const channel = String(body.channel || "email").trim().toLowerCase();
  const normalizedChannel = channel === "sms" || channel === "mobile" ? "sms"
    : channel === "whatsapp" || channel === "wa" ? "whatsapp"
      : "email";
  const destination = normalizedChannel === "email" ? user.email : user.mobile;
  const result = await createSecureOtpChallenge(db, {
    collection: "authOtpChallenges",
    purpose: "privacy-delete",
    channel: normalizedChannel,
    destination,
    userId: user.id,
    metadata: { action: "privacy-delete" },
    purposeLabel: "confirm your data deletion request",
    eventLabel: "Privacy Deletion OTP",
    now: options.nowMs
  });
  if (!result.ok) {
    return {
      ok: false,
      status: result.status || 400,
      code: "DELETE_OTP_FAILED",
      message: result.message || "Unable to send deletion OTP.",
      resendAvailableAt: result.resendAvailableAt,
      retryAfterSeconds: result.retryAfterSeconds,
      lockedUntil: result.lockedUntil
    };
  }
  appendPrivacyAudit(db, {
    action: "privacy_delete_otp_requested",
    userId: user.id,
    actorRole: "customer",
    entityType: "auth_otp",
    entityId: result.challenge.id,
    metadata: { channel: normalizedChannel, destinationMasked: result.destinationMasked }
  });
  return {
    ok: true,
    status: 200,
    message: "Deletion verification code sent.",
    challengeId: result.challenge.id,
    channel: result.channel,
    destinationMasked: result.destinationMasked,
    expiresAt: result.expiresAt,
    resendAvailableAt: result.resendAvailableAt,
    otpPreview: result.otpPreview
  };
}

function completePrivacyDeletion(db, userId, body = {}, options = {}) {
  ensurePrivacyCollections(db);
  const nowIso = String(options.now || new Date().toISOString());
  if (body.confirm !== true) {
    return {
      ok: false,
      status: 400,
      code: "DELETION_CONFIRMATION_REQUIRED",
      message: "Explicit deletion confirmation is required."
    };
  }
  const challengeId = String(body.challengeId || body.otpChallengeId || "").trim();
  const code = String(body.otp || body.code || "").trim();
  if (!challengeId || !/^\d{6}$/.test(code)) {
    return {
      ok: false,
      status: 400,
      code: "DELETE_OTP_REQUIRED",
      message: "A valid 6-digit deletion OTP and challenge id are required."
    };
  }
  const existingChallenge = (db.authOtpChallenges || []).find((item) => item && String(item.id) === challengeId);
  if (existingChallenge && String(existingChallenge.userId || "") !== String(userId)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN_RESOURCE_ACCESS",
      message: "You do not have permission to access this resource."
    };
  }
  const verification = verifySecureOtpChallenge(db, {
    collection: "authOtpChallenges",
    purpose: "privacy-delete",
    challengeId,
    code
  });
  if (!verification.ok) {
    return {
      ok: false,
      status: verification.status || 400,
      code: "DELETE_OTP_INVALID",
      message: verification.message || "Invalid or expired deletion OTP.",
      attemptsRemaining: verification.attemptsRemaining,
      lockedUntil: verification.lockedUntil
    };
  }
  const challengeUserId = String(verification.challenge && verification.challenge.userId || "");
  if (challengeUserId && challengeUserId !== String(userId)) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN_RESOURCE_ACCESS",
      message: "You do not have permission to access this resource."
    };
  }
  const result = anonymizeUserData(db, userId, { now: nowIso, source: "otp-delete" });
  if (!result.ok) {
    return result;
  }
  return {
    ...result,
    status: 200,
    message: "Personal data anonymized. Statutory order and GST records are retained for 8 years."
  };
}

function defaultGrievanceDueDates(createdAtIso) {
  const createdMs = parseTimeMs(createdAtIso, Date.now());
  return {
    acknowledgmentDueAt: new Date(createdMs + GRIEVANCE_ACK_SLA_HOURS * 60 * 60 * 1000).toISOString(),
    resolutionDueAt: new Date(createdMs + GRIEVANCE_RESOLUTION_SLA_DAYS * 24 * 60 * 60 * 1000).toISOString()
  };
}

function decorateGrievance(grievance, nowIso = new Date().toISOString()) {
  const source = grievance && typeof grievance === "object" ? grievance : {};
  const nowMs = parseTimeMs(nowIso, Date.now());
  const createdMs = parseTimeMs(source.createdAt, nowMs);
  const defaults = defaultGrievanceDueDates(source.createdAt || new Date(createdMs).toISOString());
  const acknowledgmentDueAt = String(source.acknowledgmentDueAt || defaults.acknowledgmentDueAt);
  const resolutionDueAt = String(source.resolutionDueAt || defaults.resolutionDueAt);
  const status = String(source.status || "open").toLowerCase();
  const resolved = GRIEVANCE_RESOLVED_STATUSES.has(status);
  const ackDueMs = parseTimeMs(acknowledgmentDueAt, nowMs);
  const resolutionDueMs = parseTimeMs(resolutionDueAt, nowMs);
  const acknowledgedAtMs = source.acknowledgedAt ? parseTimeMs(source.acknowledgedAt, NaN) : NaN;
  const resolvedAtMs = source.resolvedAt ? parseTimeMs(source.resolvedAt, NaN) : NaN;
  const acknowledgmentBreached = Number.isFinite(acknowledgedAtMs)
    ? acknowledgedAtMs > ackDueMs
    : nowMs > ackDueMs;
  const resolutionBreached = resolved
    ? (Number.isFinite(resolvedAtMs) ? resolvedAtMs > resolutionDueMs : false)
    : nowMs > resolutionDueMs;
  return {
    ...source,
    status,
    acknowledgmentDueAt,
    resolutionDueAt,
    sla: {
      acknowledgmentDueAt,
      resolutionDueAt,
      acknowledgmentSlaHours: GRIEVANCE_ACK_SLA_HOURS,
      resolutionSlaDays: GRIEVANCE_RESOLUTION_SLA_DAYS,
      acknowledgmentBreached,
      resolutionBreached,
      resolved,
      overdue: Boolean(acknowledgmentBreached || resolutionBreached)
    }
  };
}

function createGrievance(db, user, body = {}, options = {}) {
  ensurePrivacyCollections(db);
  const nowIso = String(options.now || new Date().toISOString());
  const subject = String(body.subject || "").trim();
  const description = String(body.description || "").trim();
  const category = String(body.category || "general").trim().toLowerCase().slice(0, 40) || "general";
  if (!subject || subject.length > 200 || description.length < 5 || description.length > 4000) {
    return {
      ok: false,
      status: 400,
      code: "GRIEVANCE_FIELDS_REQUIRED",
      message: "A subject (up to 200 chars) and description (5-4000 chars) are required."
    };
  }
  const due = defaultGrievanceDueDates(nowIso);
  const id = randomUUID();
  const ticketId = `GRV-${Date.now().toString(36).toUpperCase()}-${id.slice(0, 6).toUpperCase()}`;
  const grievance = {
    id,
    ticketId,
    userId: String(user.id),
    email: String(user.email || ""),
    category,
    subject,
    description,
    orderId: String(body.orderId || "").trim().slice(0, 80),
    priority: category === "privacy" || category === "data-breach" ? "high" : "normal",
    status: "open",
    createdAt: nowIso,
    updatedAt: nowIso,
    acknowledgmentDueAt: due.acknowledgmentDueAt,
    resolutionDueAt: due.resolutionDueAt,
    timeline: [
      {
        status: "open",
        at: nowIso,
        note: "Grievance submitted",
        actor: "customer"
      }
    ]
  };
  db.privacyGrievances.push(grievance);
  appendPrivacyAudit(db, {
    action: "privacy_grievance_submitted",
    userId: user.id,
    actorRole: "customer",
    entityType: "grievance",
    entityId: ticketId,
    metadata: { category, priority: grievance.priority },
    createdAt: nowIso
  });
  return {
    ok: true,
    status: 201,
    grievance: decorateGrievance(grievance, nowIso)
  };
}

function listGrievancesForUser(db, userId, nowIso) {
  ensurePrivacyCollections(db);
  return db.privacyGrievances
    .filter((entry) => entry && String(entry.userId || "") === String(userId))
    .slice()
    .sort((left, right) => parseTimeMs(right.createdAt, 0) - parseTimeMs(left.createdAt, 0))
    .map((entry) => decorateGrievance(entry, nowIso));
}

function findGrievance(db, idOrTicket) {
  ensurePrivacyCollections(db);
  const target = String(idOrTicket || "").trim();
  return db.privacyGrievances.find(
    (entry) => entry && (String(entry.id) === target || String(entry.ticketId) === target)
  ) || null;
}

function summarizeGrievances(grievances) {
  const summary = {
    total: grievances.length,
    open: 0,
    acknowledged: 0,
    inProgress: 0,
    escalated: 0,
    resolved: 0,
    closed: 0,
    acknowledgmentBreaches: 0,
    resolutionBreaches: 0
  };
  grievances.forEach((item) => {
    const status = String(item && item.status ? item.status : "open").toLowerCase();
    if (status === "open") summary.open += 1;
    else if (status === "acknowledged") summary.acknowledged += 1;
    else if (status === "in_progress") summary.inProgress += 1;
    else if (status === "escalated") summary.escalated += 1;
    else if (status === "resolved") summary.resolved += 1;
    else if (status === "closed" || status === "rejected") summary.closed += 1;
    if (item && item.sla && item.sla.acknowledgmentBreached) summary.acknowledgmentBreaches += 1;
    if (item && item.sla && item.sla.resolutionBreached) summary.resolutionBreaches += 1;
  });
  return summary;
}

function listAllGrievancesForAdmin(db, options = {}) {
  ensurePrivacyCollections(db);
  const nowIso = String(options.now || new Date().toISOString());
  return db.privacyGrievances
    .slice()
    .sort((left, right) => parseTimeMs(right.createdAt, 0) - parseTimeMs(left.createdAt, 0))
    .map((entry) => decorateGrievance(entry, nowIso));
}

function updateGrievanceByAdmin(db, idOrTicket, body = {}, adminUser = {}, options = {}) {
  ensurePrivacyCollections(db);
  const nowIso = String(options.now || new Date().toISOString());
  const target = findGrievance(db, idOrTicket);
  if (!target) {
    return { ok: false, status: 404, code: "GRIEVANCE_NOT_FOUND", message: "Grievance not found." };
  }
  const nextStatus = String(body.status || target.status || "open").trim().toLowerCase();
  if (!GRIEVANCE_STATUSES.has(nextStatus)) {
    return { ok: false, status: 400, code: "GRIEVANCE_STATUS_INVALID", message: "Invalid grievance status." };
  }
  target.status = nextStatus;
  target.updatedAt = nowIso;
  if (body.resolutionSummary !== undefined) {
    target.resolutionSummary = String(body.resolutionSummary || "").trim().slice(0, 2000);
  }
  if (["acknowledged", "in_progress", "escalated", "resolved", "closed", "rejected"].includes(nextStatus) && !target.acknowledgedAt) {
    target.acknowledgedAt = nowIso;
  }
  if (GRIEVANCE_RESOLVED_STATUSES.has(nextStatus) && !target.resolvedAt) {
    target.resolvedAt = nowIso;
  }
  if (!Array.isArray(target.timeline)) {
    target.timeline = [];
  }
  target.timeline.push({
    status: nextStatus,
    at: nowIso,
    note: String(body.note || body.resolutionSummary || "").trim().slice(0, 500),
    actor: String(adminUser && adminUser.email ? adminUser.email : "admin").toLowerCase()
  });
  appendPrivacyAudit(db, {
    action: "privacy_grievance_updated",
    userId: String(target.userId || ""),
    actorRole: "admin",
    actorEmail: String(adminUser && adminUser.email ? adminUser.email : "").toLowerCase(),
    entityType: "grievance",
    entityId: String(target.ticketId || target.id),
    metadata: { status: nextStatus },
    createdAt: nowIso
  });
  return { ok: true, status: 200, grievance: decorateGrievance(target, nowIso) };
}

module.exports = {
  GRIEVANCE_ACK_SLA_HOURS,
  GRIEVANCE_RESOLUTION_SLA_DAYS,
  PRIVACY_CONSENT_VERSION,
  STATUTORY_RETENTION_YEARS,
  anonymizeUserData,
  appendPrivacyAudit,
  buildConsentSummary,
  buildPrivacyExport,
  completePrivacyDeletion,
  createGrievance,
  decorateGrievance,
  defaultGrievanceDueDates,
  ensurePrivacyCollections,
  findGrievance,
  listAllGrievancesForAdmin,
  listConsentsForUser,
  listGrievancesForUser,
  recordPrivacyConsent,
  requestPrivacyDeleteOtp,
  sanitizeForExport,
  summarizeGrievances,
  updateGrievanceByAdmin
};
