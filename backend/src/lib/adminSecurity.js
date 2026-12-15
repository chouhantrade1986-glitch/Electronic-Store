/* ==========================================================================
   ElectroMart — Phase 73 Seller Central / Admin security
   --------------------------------------------------------------------------
   Protects the admin panel with two independent layers:

     1. Brute-force lockout — 5 failed password attempts lock the identifier
        for 30 minutes (per admin account, independent of IP rotation).
     2. Step-up 2FA — a correct password never returns a session on its own.
        A 6-digit email / WhatsApp / SMS OTP (Phase 71 engine, SHA-256 hashed,
        5-minute TTL, single use, 3-attempt lockout) must be verified first.

   Every outcome is written to the persistent `securityAuditLog` collection so
   failed attempts, lockouts and successful admin sessions are auditable.
   ========================================================================== */
const { randomUUID } = require("crypto");
const {
  createSecureOtpChallenge,
  normalizeOtpChannel,
  verifySecureOtpChallenge
} = require("./otpSecurity");

const ADMIN_MAX_FAILED_ATTEMPTS = 5;
const ADMIN_LOCKOUT_MS = 30 * 60 * 1000;
const ADMIN_2FA_PURPOSE = "admin";
const ADMIN_OTP_COLLECTION = "authOtpChallenges";
const ADMIN_AUDIT_LIMIT = 500;
const SECURITY_AUDIT_COLLECTION = "securityAuditLog";
const ADMIN_ROLES = new Set(["admin", "seller", "superadmin", "owner"]);

const failedAttempts = new Map();

function normalizeAdminIdentifier(value) {
  return String(value || "").trim().toLowerCase();
}

function isAdminRole(role) {
  return ADMIN_ROLES.has(String(role || "").trim().toLowerCase());
}

function getAdminLockStatus(identifier, options = {}) {
  const key = normalizeAdminIdentifier(identifier);
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const record = failedAttempts.get(key);
  if (!record) {
    return { locked: false, failures: 0, lockedUntil: null, retryAfterSeconds: 0 };
  }
  if (record.lockedUntil && record.lockedUntil > now) {
    return {
      locked: true,
      failures: record.failures,
      lockedUntil: new Date(record.lockedUntil).toISOString(),
      retryAfterSeconds: Math.ceil((record.lockedUntil - now) / 1000)
    };
  }
  if (record.lockedUntil && record.lockedUntil <= now) {
    failedAttempts.delete(key);
    return { locked: false, failures: 0, lockedUntil: null, retryAfterSeconds: 0 };
  }
  return {
    locked: false,
    failures: record.failures,
    lockedUntil: null,
    retryAfterSeconds: 0,
    attemptsRemaining: Math.max(0, ADMIN_MAX_FAILED_ATTEMPTS - record.failures)
  };
}

function registerAdminLoginFailure(identifier, options = {}) {
  const key = normalizeAdminIdentifier(identifier);
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const previous = failedAttempts.get(key);
  const failures = (previous && !previous.lockedUntil ? previous.failures : 0) + 1;
  const locked = failures >= ADMIN_MAX_FAILED_ATTEMPTS;
  const record = {
    failures,
    lockedUntil: locked ? now + ADMIN_LOCKOUT_MS : null,
    updatedAt: now
  };
  failedAttempts.set(key, record);
  return {
    locked,
    failures,
    attemptsRemaining: Math.max(0, ADMIN_MAX_FAILED_ATTEMPTS - failures),
    lockedUntil: record.lockedUntil ? new Date(record.lockedUntil).toISOString() : null,
    retryAfterSeconds: record.lockedUntil ? Math.ceil((record.lockedUntil - now) / 1000) : 0
  };
}

function clearAdminLoginFailures(identifier) {
  failedAttempts.delete(normalizeAdminIdentifier(identifier));
}

function resetAdminLoginGuard() {
  failedAttempts.clear();
}

function ensureSecurityAuditLog(db) {
  if (!db || typeof db !== "object") return [];
  if (!Array.isArray(db[SECURITY_AUDIT_COLLECTION])) {
    db[SECURITY_AUDIT_COLLECTION] = [];
  }
  db[SECURITY_AUDIT_COLLECTION] = db[SECURITY_AUDIT_COLLECTION].slice(0, ADMIN_AUDIT_LIMIT);
  return db[SECURITY_AUDIT_COLLECTION];
}

/**
 * Append one immutable security event. Values are flattened to strings so the
 * audit trail can never leak a password, OTP or token into the snapshot.
 */
function recordSecurityAuditEvent(db, entry = {}) {
  const log = ensureSecurityAuditLog(db);
  const record = {
    id: randomUUID(),
    eventKey: String(entry.eventKey || "security_event").trim().toLowerCase() || "security_event",
    outcome: String(entry.outcome || "info").trim().toLowerCase() || "info",
    actorId: String(entry.actorId || ""),
    actorEmail: String(entry.actorEmail || "").trim().toLowerCase(),
    identifier: String(entry.identifier || "").trim().toLowerCase(),
    ip: String(entry.ip || "").trim(),
    userAgent: String(entry.userAgent || "").trim().slice(0, 300),
    requestId: String(entry.requestId || ""),
    detail: String(entry.detail || "").slice(0, 500),
    createdAt: new Date().toISOString()
  };
  log.unshift(record);
  db[SECURITY_AUDIT_COLLECTION] = log.slice(0, ADMIN_AUDIT_LIMIT);
  return record;
}

function listSecurityAuditEvents(db, options = {}) {
  const entries = ensureSecurityAuditLog(db);
  const limit = Math.max(1, Math.min(250, Number(options.limit || 100) || 100));
  const eventKey = String(options.eventKey || "").trim().toLowerCase();
  return (eventKey ? entries.filter((item) => item.eventKey === eventKey) : entries).slice(0, limit);
}

function resolveAdminOtpDestination(user, channel) {
  const normalizedChannel = normalizeOtpChannel(channel);
  if (normalizedChannel === "email") {
    return String(user && user.email ? user.email : "").trim().toLowerCase();
  }
  return String(user && user.mobile ? user.mobile : "").trim();
}

async function requestAdminTwoFactorOtp(db, params = {}) {
  const user = params.user || {};
  const channel = normalizeOtpChannel(params.channel || "email");
  const destination = resolveAdminOtpDestination(user, channel);
  if (!destination) {
    return {
      ok: false,
      status: 400,
      message: channel === "email"
        ? "This admin account has no email address for two-factor verification."
        : "This admin account has no mobile number for WhatsApp or SMS verification."
    };
  }
  return createSecureOtpChallenge(db, {
    collection: ADMIN_OTP_COLLECTION,
    purpose: ADMIN_2FA_PURPOSE,
    channel,
    destination,
    userId: String(user.id || ""),
    metadata: { adminLogin: true },
    purposeLabel: "complete Seller Central two-factor verification",
    eventLabel: "Seller Central 2FA OTP"
  });
}

function verifyAdminTwoFactorOtp(db, params = {}) {
  return verifySecureOtpChallenge(db, {
    collection: ADMIN_OTP_COLLECTION,
    purpose: ADMIN_2FA_PURPOSE,
    challengeId: params.challengeId,
    code: params.code
  });
}

module.exports = {
  ADMIN_2FA_PURPOSE,
  ADMIN_AUDIT_LIMIT,
  ADMIN_LOCKOUT_MS,
  ADMIN_MAX_FAILED_ATTEMPTS,
  ADMIN_OTP_COLLECTION,
  ADMIN_ROLES,
  SECURITY_AUDIT_COLLECTION,
  clearAdminLoginFailures,
  ensureSecurityAuditLog,
  getAdminLockStatus,
  isAdminRole,
  listSecurityAuditEvents,
  normalizeAdminIdentifier,
  recordSecurityAuditEvent,
  registerAdminLoginFailure,
  requestAdminTwoFactorOtp,
  resetAdminLoginGuard,
  resolveAdminOtpDestination,
  verifyAdminTwoFactorOtp
};
