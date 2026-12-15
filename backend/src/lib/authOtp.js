/* ==========================================================================
   ElectroMart — Phase 71 authentication OTP façade
   --------------------------------------------------------------------------
   The authentication flows (register / sign-in / password reset) now share
   the Phase 71 secure OTP engine. That gives every international channel —
   WhatsApp, SMS and email — the same guardrails:

     • SHA-256 hashed single-use 6-digit codes (no plaintext at rest)
     • 5-minute strict TTL
     • 30-second resend cooldown
     • maximum 3 requests per 10 minutes (anti-OTP-bombing)
     • 3-attempt brute-force lockout for 15 minutes
     • WhatsApp as a first-class global channel next to SMS and email
   ========================================================================== */
const {
  createSecureOtpChallenge,
  ensureOtpCollection,
  normalizeChallenge,
  normalizeOtpChannel,
  verifySecureOtpChallenge
} = require("./otpSecurity");
const { maskPhone, normalizePhone } = require("./phoneVerification");

const AUTH_OTP_COLLECTION = "authOtpChallenges";
const AUTH_OTP_TTL_MS = Math.max(60 * 1000, Number(process.env.AUTH_OTP_TTL_MS || 5 * 60 * 1000));
const AUTH_OTP_REQUEST_COOLDOWN_MS = Math.max(5 * 1000, Number(process.env.AUTH_OTP_REQUEST_COOLDOWN_MS || 30 * 1000));
const AUTH_OTP_MAX_VERIFY_ATTEMPTS = Math.max(1, Number(process.env.AUTH_OTP_MAX_VERIFY_ATTEMPTS || 3));
const AUTH_OTP_MAX_REQUESTS_PER_WINDOW = Math.max(1, Number(process.env.AUTH_OTP_MAX_REQUESTS_PER_WINDOW || 3));
const AUTH_OTP_REQUEST_WINDOW_MS = Math.max(60 * 1000, Number(process.env.AUTH_OTP_REQUEST_WINDOW_MS || 10 * 60 * 1000));
const AUTH_OTP_LOCKOUT_MS = Math.max(60 * 1000, Number(process.env.AUTH_OTP_LOCKOUT_MS || 15 * 60 * 1000));

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value));
}

function maskEmail(value) {
  const normalized = normalizeEmail(value);
  const [localPart, domain] = normalized.split("@");
  if (!localPart || !domain) {
    return "N/A";
  }
  if (localPart.length <= 2) {
    return `${localPart[0] || "*"}*@${domain}`;
  }
  return `${localPart.slice(0, 2)}${"*".repeat(Math.max(2, localPart.length - 2))}@${domain}`;
}

function normalizeAuthOtpPurpose(value) {
  const purpose = String(value || "").trim().toLowerCase();
  if (purpose === "register") return "register";
  if (["reset-password", "password-reset", "forgot-password", "reset"].includes(purpose)) {
    return "reset-password";
  }
  return "login";
}

function normalizeAuthOtpChannel(value) {
  return normalizeOtpChannel(value);
}

function normalizeAuthOtpStatus(value) {
  const status = String(value || "pending").trim().toLowerCase();
  return ["pending", "used", "failed", "superseded", "expired", "locked"].includes(status) ? status : "pending";
}

function normalizePendingUserDraft(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  return {
    name: String(source.name || "").trim(),
    email: normalizeEmail(source.email || ""),
    mobile: normalizePhone(source.mobile || ""),
    address: String(source.address || "").trim(),
    passwordHash: String(source.passwordHash || ""),
    role: "customer"
  };
}

function normalizeAuthOtpChallenge(value = {}) {
  const source = value && typeof value === "object" ? value : {};
  const collection = ensureOtpCollection({ authOtpChallenges: [source] }, AUTH_OTP_COLLECTION);
  const base = normalizeChallenge(collection[0] || source, AUTH_OTP_COLLECTION);
  const pendingUserSource = source.pendingUser || (source.metadata && source.metadata.pendingUser) || {};
  return {
    ...base,
    purpose: normalizeAuthOtpPurpose(base.purpose),
    status: normalizeAuthOtpStatus(base.status),
    identifier: String(source.identifier || (source.metadata && source.metadata.identifier) || "").trim().toLowerCase(),
    pendingUser: normalizePendingUserDraft(pendingUserSource),
    codeHash: String(source.codeHash || ""),
    destinationMasked: source.destinationMasked
      ? String(source.destinationMasked)
      : base.channel === "email"
        ? maskEmail(base.destination)
        : maskPhone(base.destination)
  };
}

function ensureAuthOtpCollection(db) {
  return ensureOtpCollection(db, AUTH_OTP_COLLECTION);
}

async function createAuthOtpChallenge(db, params = {}) {
  const purpose = normalizeAuthOtpPurpose(params.purpose);
  const channel = normalizeAuthOtpChannel(params.channel);
  const pendingUser = normalizePendingUserDraft(params.pendingUser);
  const result = await createSecureOtpChallenge(db, {
    collection: AUTH_OTP_COLLECTION,
    purpose,
    channel,
    destination: params.destination,
    userId: params.userId,
    metadata: {
      identifier: String(params.identifier || "").trim().toLowerCase(),
      ...(pendingUser.name || pendingUser.email || pendingUser.mobile ? { pendingUser } : {})
    },
    purposeLabel: purpose === "register"
      ? "create your account"
      : purpose === "reset-password"
        ? "reset your password"
        : "sign in",
    eventLabel: purpose === "register"
      ? "Registration OTP"
      : purpose === "reset-password"
        ? "Password Reset OTP"
        : "Sign-in OTP"
  });

  if (!result.ok) {
    return result;
  }

  // Mirror the pending draft and identifier at the top level so the auth
  // routes can finish registration without re-reading encrypted metadata.
  const index = db[AUTH_OTP_COLLECTION].findIndex((item) => item && item.id === result.challenge.id);
  if (index >= 0) {
    db[AUTH_OTP_COLLECTION][index] = {
      ...db[AUTH_OTP_COLLECTION][index],
      identifier: String(params.identifier || "").trim().toLowerCase(),
      ...(pendingUser.name || pendingUser.email || pendingUser.mobile ? { pendingUser } : {})
    };
  }

  return {
    ...result,
    challenge: normalizeAuthOtpChallenge(index >= 0 ? db[AUTH_OTP_COLLECTION][index] : result.challenge)
  };
}

function verifyAuthOtpChallenge(db, params = {}) {
  const purpose = normalizeAuthOtpPurpose(params.purpose);
  const result = verifySecureOtpChallenge(db, {
    collection: AUTH_OTP_COLLECTION,
    purpose,
    challengeId: params.challengeId,
    code: params.code
  });

  if (!result.ok) {
    return result;
  }

  return {
    ...result,
    purpose,
    challenge: normalizeAuthOtpChallenge(result.challenge)
  };
}

module.exports = {
  AUTH_OTP_LOCKOUT_MS,
  AUTH_OTP_MAX_REQUESTS_PER_WINDOW,
  AUTH_OTP_MAX_VERIFY_ATTEMPTS,
  AUTH_OTP_REQUEST_COOLDOWN_MS,
  AUTH_OTP_REQUEST_WINDOW_MS,
  AUTH_OTP_TTL_MS,
  createAuthOtpChallenge,
  ensureAuthOtpCollection,
  normalizeAuthOtpChannel,
  normalizeAuthOtpChallenge,
  normalizePendingUserDraft,
  verifyAuthOtpChallenge
};
