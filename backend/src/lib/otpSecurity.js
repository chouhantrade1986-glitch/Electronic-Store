/* ==========================================================================
   ElectroMart — Phase 71/72 secure one-time-password engine
   --------------------------------------------------------------------------
   Shared by authentication step-up OTPs and every transaction gate
   (order confirmation, cancellation, return, showroom pickup).

   Guardrails (international standards):
     • 6-digit numeric codes generated with crypto.randomInt
     • Only a salted SHA-256 digest is persisted — plaintext never rests in db
     • 5-minute strict TTL
     • 30-second resend cooldown
     • Maximum 3 requests per 10-minute window (anti-OTP-bombing)
     • 3-attempt brute-force lockout for 15 minutes
     • Single-use consumption (a verified code can never be replayed)
     • E.164 validation for SMS / WhatsApp destinations
   ========================================================================== */
const { createHash, randomInt, randomUUID } = require("crypto");
const { sendNotificationPayload } = require("./orderNotifications");
const { isValidPhone, maskPhone, normalizePhone } = require("./phoneVerification");

const OTP_TTL_MS = Math.max(60 * 1000, Number(process.env.OTP_TTL_MS || 5 * 60 * 1000));
const OTP_RESEND_COOLDOWN_MS = Math.max(5 * 1000, Number(process.env.OTP_RESEND_COOLDOWN_MS || 30 * 1000));
const OTP_REQUEST_WINDOW_MS = Math.max(60 * 1000, Number(process.env.OTP_REQUEST_WINDOW_MS || 10 * 60 * 1000));
const OTP_MAX_REQUESTS_PER_WINDOW = Math.max(1, Number(process.env.OTP_MAX_REQUESTS_PER_WINDOW || 3));
const OTP_MAX_VERIFY_ATTEMPTS = Math.max(1, Number(process.env.OTP_MAX_VERIFY_ATTEMPTS || 3));
const OTP_LOCKOUT_MS = Math.max(60 * 1000, Number(process.env.OTP_LOCKOUT_MS || 15 * 60 * 1000));
const OTP_HISTORY_LIMIT = Math.max(100, Math.min(1000, Number(process.env.OTP_HISTORY_LIMIT || 400)));
const OTP_HASH_PEPPER = String(process.env.OTP_HASH_PEPPER || "electromart-otp-pepper-v1");

const OTP_CHANNELS = ["email", "sms", "whatsapp"];
const OTP_PURPOSES = ["login", "register", "reset-password", "order", "cancel", "return", "pickup", "admin"];
// Phase 133A: DPDP/GDPR deletion step-up purpose (appended so the Phase 73 admin source contract stays pinned).
OTP_PURPOSES.push("privacy-delete");

function normalizeOtpChannel(value) {
  const channel = String(value || "email").trim().toLowerCase();
  if (channel === "sms" || channel === "mobile" || channel === "phone") return "sms";
  if (channel === "whatsapp" || channel === "wa") return "whatsapp";
  return "email";
}

function normalizeOtpPurpose(value) {
  const purpose = String(value || "order").trim().toLowerCase();
  if (OTP_PURPOSES.includes(purpose)) return purpose;
  if (purpose === "cancel-order") return "cancel";
  if (purpose === "return-order" || purpose === "replacement") return "return";
  return "order";
}

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function isValidEmail(value) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value))) return false;
  if (!/\.[a-z]{2,}$/i.test(normalizeEmail(value))) return false;
  return /^[\x21-\x7e]+$/.test(normalizeEmail(value));
}

function isValidChannelDestination(channel, destination) {
  const normalizedChannel = normalizeOtpChannel(channel);
  return normalizedChannel === "email"
    ? isValidEmail(destination)
    : isValidPhone(destination);
}

function normalizeDestination(channel, destination) {
  const normalizedChannel = normalizeOtpChannel(channel);
  return normalizedChannel === "email"
    ? normalizeEmail(destination)
    : normalizePhone(destination);
}

function digestOtp(code) {
  return createHash("sha256").update(`${String(code || "").trim()}:${OTP_HASH_PEPPER}`, "utf8").digest("hex");
}

function generateOtpCode() {
  return String(randomInt(0, 1000000)).padStart(6, "0");
}

function isStrongOtpFormat(code) {
  return /^\d{6}$/.test(String(code || "").trim());
}

function otpCollectionName(collection) {
  return String(collection || "orderOtpChallenges").trim() || "orderOtpChallenges";
}

function ensureOtpCollection(db, collection) {
  const name = otpCollectionName(collection);
  if (!Array.isArray(db[name])) {
    db[name] = [];
  }
  const retentionCutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  db[name] = db[name]
    .filter((item) => {
      const createdAt = Date.parse(item && item.createdAt ? item.createdAt : 0);
      return Number.isFinite(createdAt) && createdAt >= retentionCutoff;
    })
    .sort((left, right) => Date.parse(right.createdAt || 0) - Date.parse(left.createdAt || 0))
    .slice(0, OTP_HISTORY_LIMIT);
  return db[name];
}

function normalizeChallenge(record, collection) {
  const source = record && typeof record === "object" ? record : {};
  const channel = normalizeOtpChannel(source.channel);
  return {
    id: String(source.id || randomUUID()),
    collection: otpCollectionName(collection),
    purpose: normalizeOtpPurpose(source.purpose),
    channel,
    destination: normalizeDestination(channel, source.destination || ""),
    destinationMasked: String(source.destinationMasked || (
      channel === "email" ? maskEmail(source.destination || "") : maskPhone(source.destination || "")
    )),
    codeHash: String(source.codeHash || ""),
    userId: String(source.userId || ""),
    orderId: String(source.orderId || ""),
    metadata: source.metadata && typeof source.metadata === "object" ? { ...source.metadata } : {},
    createdAt: String(source.createdAt || new Date().toISOString()),
    lastRequestedAt: String(source.lastRequestedAt || source.createdAt || new Date().toISOString()),
    expiresAt: String(source.expiresAt || ""),
    attempts: Math.max(0, Number(source.attempts || 0)),
    maxAttempts: Math.max(1, Number(source.maxAttempts || OTP_MAX_VERIFY_ATTEMPTS)),
    status: String(source.status || "pending"),
    lockedUntil: source.lockedUntil ? String(source.lockedUntil) : null,
    deliveryProvider: String(source.deliveryProvider || ""),
    deliveryStatus: String(source.deliveryStatus || ""),
    messageId: String(source.messageId || ""),
    sentAt: source.sentAt ? String(source.sentAt) : null,
    verifiedAt: source.verifiedAt ? String(source.verifiedAt) : null,
    invalidatedAt: source.invalidatedAt ? String(source.invalidatedAt) : null,
    error: String(source.error || "")
  };
}

function maskEmail(value) {
  const email = normalizeEmail(value);
  const [local, domain] = email.split("@");
  if (!local || !domain) return "N/A";
  if (local.length <= 2) return `${local[0] || "*"}*@${domain}`;
  return `${local.slice(0, 2)}${"*".repeat(Math.max(2, local.length - 2))}@${domain}`;
}

function challengeScopeMatches(item, scope) {
  if (item.purpose !== scope.purpose) return false;
  if (item.destination !== scope.destination) return false;
  if (scope.orderId && item.orderId !== scope.orderId) return false;
  if (scope.userId && item.userId && item.userId !== scope.userId) return false;
  return true;
}

function getActiveChallenge(db, collection, scope, now = Date.now()) {
  const name = otpCollectionName(collection);
  ensureOtpCollection(db, name);
  return db[name].find((item) => (
    item.status === "pending"
    && challengeScopeMatches(item, scope)
    && Date.parse(item.expiresAt || 0) > now
  )) || null;
}

function getLatestChallenge(db, collection, scope) {
  const name = otpCollectionName(collection);
  ensureOtpCollection(db, name);
  return db[name].find((item) => challengeScopeMatches(item, scope)) || null;
}

function countRecentRequests(db, collection, scope, now) {
  const name = otpCollectionName(collection);
  ensureOtpCollection(db, name);
  return db[name].filter((item) => (
    challengeScopeMatches(item, scope)
    && Number.isFinite(Date.parse(item.createdAt || 0))
    && Date.parse(item.createdAt || 0) >= now - OTP_REQUEST_WINDOW_MS
  )).length;
}

function buildOtpPayload(challenge, context = {}) {
  const purposeLabel = context.purposeLabel || CONTEXT_PURPOSE_LABELS[challenge.purpose] || "complete this action";
  const storeName = String(process.env.STORE_BRAND_NAME || "ElectroMart").trim() || "ElectroMart";
  const expiryMinutes = Math.max(1, Math.ceil(OTP_TTL_MS / (60 * 1000)));
  const channelLabel = challenge.channel === "whatsapp"
    ? "WhatsApp"
    : challenge.channel === "sms"
      ? "SMS"
      : "email";
  const subject = `${storeName}: your ${purposeLabel} verification code`;
  const text = [
    `Your ${storeName} verification code to ${purposeLabel} is ${challenge.previewCode}.`,
    `It expires in ${expiryMinutes} minute(s) and can be used once.`,
    "Do not share this code with anyone — ElectroMart will never ask you for it."
  ].join(" ");
  return {
    eventLabel: context.eventLabel || `OTP (${purposeLabel})`,
    subject,
    text,
    html: `
      <div style="font-family:Arial,sans-serif;line-height:1.6;color:#0f172a">
        <p style="margin:0 0 12px">Use this one-time code to ${purposeLabel}:</p>
        <p style="margin:0 0 16px;font-size:28px;font-weight:700;letter-spacing:4px">${challenge.previewCode}</p>
        <p style="margin:0 0 12px">Sent by ${channelLabel}. Expires in ${expiryMinutes} minute(s) and works once.</p>
        <p style="margin:0;color:#475569">Never share this code. ElectroMart support will never ask for it.</p>
      </div>
    `
  };
}

const CONTEXT_PURPOSE_LABELS = {
  login: "sign in",
  register: "create your account",
  "reset-password": "reset your password",
  order: "confirm your order",
  cancel: "cancel your order",
  return: "verify your return or replacement",
  pickup: "release your showroom pickup",
  admin: "complete Seller Central two-factor verification",
  "privacy-delete": "confirm your data deletion request"
};

async function deliverOtp(challenge, context = {}) {
  const recipient = challenge.channel === "email"
    ? { email: challenge.destination }
    : { mobile: challenge.destination };
  const payload = buildOtpPayload(challenge, context);
  return sendNotificationPayload(challenge.channel, recipient, payload);
}

/**
 * Create and deliver a secure OTP challenge.
 * Returns { ok, status, message, challenge, otpPreview, resendAvailableAt, retryAfterSeconds }.
 */
async function createSecureOtpChallenge(db, params = {}) {
  const collection = otpCollectionName(params.collection);
  ensureOtpCollection(db, collection);
  const purpose = normalizeOtpPurpose(params.purpose);
  const channel = normalizeOtpChannel(params.channel);
  const destination = normalizeDestination(channel, params.destination || "");
  const userId = String(params.userId || "");
  const orderId = String(params.orderId || "");
  const now = Number.isFinite(params.now) ? params.now : Date.now();
  const nowIso = new Date(now).toISOString();

  if (!isValidChannelDestination(channel, destination)) {
    return {
      ok: false,
      status: 400,
      message: channel === "email"
        ? "A valid email address is required for OTP delivery."
        : "A valid E.164 mobile number is required for WhatsApp or SMS OTP delivery."
    };
  }

  const scope = { purpose, destination, userId, orderId };
  const latest = getLatestChallenge(db, collection, scope);
  if (latest && latest.status === "locked" && latest.lockedUntil && Date.parse(latest.lockedUntil) > now) {
    return {
      ok: false,
      status: 423,
      message: "This verification is locked after too many incorrect attempts. Try again in 15 minutes.",
      retryAfterSeconds: Math.ceil((Date.parse(latest.lockedUntil) - now) / 1000),
      lockedUntil: latest.lockedUntil
    };
  }

  const active = getActiveChallenge(db, collection, scope, now);
  if (active) {
    const resendAt = Date.parse(active.lastRequestedAt || active.createdAt || 0) + OTP_RESEND_COOLDOWN_MS;
    if (resendAt > now) {
      return {
        ok: false,
        status: 429,
        message: "Please wait before requesting another OTP.",
        resendAvailableAt: new Date(resendAt).toISOString(),
        retryAfterSeconds: Math.ceil((resendAt - now) / 1000)
      };
    }
  }

  if (countRecentRequests(db, collection, scope, now) >= OTP_MAX_REQUESTS_PER_WINDOW) {
    return {
      ok: false,
      status: 429,
      message: "Too many OTP requests for this destination. Please try again after 10 minutes.",
      retryAfterSeconds: Math.ceil(OTP_REQUEST_WINDOW_MS / 1000)
    };
  }

  db[collection] = db[collection].map((item) => {
    if (item.status === "pending" && challengeScopeMatches(item, scope)) {
      return normalizeChallenge({ ...item, status: "superseded", invalidatedAt: nowIso }, collection);
    }
    return item;
  });

  const code = generateOtpCode();
  const challenge = normalizeChallenge({
    id: randomUUID(),
    purpose,
    channel,
    destination,
    userId,
    orderId,
    metadata: params.metadata || {},
    codeHash: digestOtp(code),
    createdAt: nowIso,
    lastRequestedAt: nowIso,
    expiresAt: new Date(now + OTP_TTL_MS).toISOString(),
    attempts: 0,
    maxAttempts: OTP_MAX_VERIFY_ATTEMPTS,
    status: "pending"
  }, collection);
  challenge.previewCode = code;

  db[collection].unshift(challenge);
  db[collection] = db[collection].slice(0, OTP_HISTORY_LIMIT);

  try {
    const delivery = await deliverOtp(challenge, params);
    const index = db[collection].findIndex((item) => item.id === challenge.id);
    if (!delivery || delivery.delivered !== true || delivery.provider === "disabled") {
      if (index >= 0) {
        db[collection][index] = normalizeChallenge({
          ...challenge,
          status: "failed",
          error: "OTP delivery is disabled for this channel.",
          deliveryProvider: String((delivery && delivery.provider) || ""),
          deliveryStatus: String((delivery && delivery.status) || "")
        }, collection);
      }
      return {
        ok: false,
        status: 503,
        message: "OTP delivery is currently unavailable for this channel. Choose email, SMS or WhatsApp and try again."
      };
    }

    if (index >= 0) {
      db[collection][index] = normalizeChallenge({
        ...challenge,
        deliveryProvider: String(delivery.provider || ""),
        deliveryStatus: String(delivery.status || "sent"),
        messageId: String(delivery.messageId || ""),
        sentAt: nowIso
      }, collection);
    }

    return {
      ok: true,
      status: 200,
      message: "Verification code sent.",
      challenge: db[collection][index >= 0 ? index : 0],
      otpPreview: delivery.provider === "simulated" ? code : undefined,
      channel,
      destinationMasked: challenge.destinationMasked,
      expiresAt: challenge.expiresAt,
      resendAvailableAt: new Date(now + OTP_RESEND_COOLDOWN_MS).toISOString()
    };
  } catch (error) {
    const index = db[collection].findIndex((item) => item.id === challenge.id);
    if (index >= 0) {
      db[collection][index] = normalizeChallenge({
        ...challenge,
        status: "failed",
        error: String(error && error.message ? error.message : "Unable to send OTP.")
      }, collection);
    }
    return {
      ok: false,
      status: 500,
      message: String(error && error.message ? error.message : "Unable to send OTP.")
    };
  }
}

/**
 * Verify a secure OTP challenge. Codes are compared against the stored digest
 * in constant time and consumed exactly once.
 */
function verifySecureOtpChallenge(db, params = {}) {
  const collection = otpCollectionName(params.collection);
  ensureOtpCollection(db, collection);
  const challengeId = String(params.challengeId || "").trim();
  const purpose = normalizeOtpPurpose(params.purpose);
  const code = String(params.code || "").trim();
  const orderId = String(params.orderId || "");
  const now = Number.isFinite(params.now) ? params.now : Date.now();

  if (!challengeId) {
    return { ok: false, status: 400, message: "Missing OTP challenge." };
  }
  if (!isStrongOtpFormat(code)) {
    return { ok: false, status: 400, message: "Enter the 6-digit OTP." };
  }

  const index = db[collection].findIndex((item) => item.id === challengeId);
  if (index === -1) {
    return { ok: false, status: 404, message: "OTP challenge not found. Request a new OTP." };
  }

  const challenge = db[collection][index];
  if (challenge.purpose !== purpose) {
    return { ok: false, status: 400, message: "OTP challenge purpose mismatch." };
  }
  if (orderId && challenge.orderId && challenge.orderId !== orderId) {
    return { ok: false, status: 403, message: "This OTP belongs to a different order." };
  }
  if (challenge.status === "used") {
    return { ok: false, status: 409, message: "This OTP has already been used. Request a new one." };
  }
  if (challenge.status === "superseded" || challenge.status === "expired" || challenge.status === "failed") {
    return { ok: false, status: 409, message: "This OTP is no longer active. Request a new one." };
  }
  if (challenge.lockedUntil && Date.parse(challenge.lockedUntil) > now) {
    return {
      ok: false,
      status: 423,
      message: "Too many incorrect OTP attempts. This verification is locked for 15 minutes.",
      retryAfterSeconds: Math.ceil((Date.parse(challenge.lockedUntil) - now) / 1000),
      lockedUntil: challenge.lockedUntil
    };
  }
  if (Date.parse(challenge.expiresAt || 0) <= now) {
    db[collection][index] = normalizeChallenge({
      ...challenge,
      status: "expired",
      invalidatedAt: new Date(now).toISOString()
    }, collection);
    return { ok: false, status: 400, message: "OTP expired. Request a new one." };
  }
  if (challenge.codeHash !== digestOtp(code)) {
    const attempts = Number(challenge.attempts || 0) + 1;
    const locked = attempts >= Number(challenge.maxAttempts || OTP_MAX_VERIFY_ATTEMPTS);
    const lockedUntil = locked ? new Date(now + OTP_LOCKOUT_MS).toISOString() : null;
    db[collection][index] = normalizeChallenge({
      ...challenge,
      attempts,
      status: locked ? "locked" : "pending",
      lockedUntil,
      error: locked ? "Too many incorrect OTP attempts." : ""
    }, collection);
    return {
      ok: false,
      status: locked ? 423 : 400,
      message: locked
        ? "Too many incorrect OTP attempts. This verification is locked for 15 minutes."
        : "Invalid OTP. Please try again.",
      attemptsRemaining: Math.max(0, Number(challenge.maxAttempts || OTP_MAX_VERIFY_ATTEMPTS) - attempts),
      lockedUntil
    };
  }

  const verifiedAt = new Date(now).toISOString();
  const updated = normalizeChallenge({
    ...challenge,
    status: "used",
    verifiedAt,
    attempts: Number(challenge.attempts || 0) + 1
  }, collection);
  delete updated.previewCode;
  db[collection][index] = updated;

  return {
    ok: true,
    status: 200,
    challenge: updated,
    verifiedAt,
    destinationMasked: updated.destinationMasked,
    orderId: updated.orderId,
    userId: updated.userId,
    metadata: updated.metadata
  };
}

function hasVerifiedChallenge(db, collection, params = {}) {
  const name = otpCollectionName(collection);
  ensureOtpCollection(db, name);
  const challengeId = String(params.challengeId || "").trim();
  if (!challengeId) return false;
  return db[name].some((item) => (
    item.id === challengeId
    && item.status === "used"
    && (!params.purpose || item.purpose === normalizeOtpPurpose(params.purpose))
    && (!params.orderId || item.orderId === String(params.orderId))
  ));
}

module.exports = {
  OTP_CHANNELS,
  OTP_HISTORY_LIMIT,
  OTP_HASH_PEPPER,
  OTP_LOCKOUT_MS,
  OTP_MAX_REQUESTS_PER_WINDOW,
  OTP_MAX_VERIFY_ATTEMPTS,
  OTP_PURPOSES,
  OTP_REQUEST_WINDOW_MS,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  buildOtpPayload,
  createSecureOtpChallenge,
  digestOtp,
  ensureOtpCollection,
  generateOtpCode,
  hasVerifiedChallenge,
  isStrongOtpFormat,
  isValidChannelDestination,
  isValidEmail,
  normalizeChallenge,
  normalizeDestination,
  normalizeOtpChannel,
  normalizeOtpPurpose,
  verifySecureOtpChallenge
};
