const express = require("express");
const bcrypt = require("bcryptjs");
const { randomUUID, timingSafeEqual } = require("crypto");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { signToken } = require("../lib/auth");
const { requireAuth } = require("../middleware/authMiddleware");
const { createMemoryRateLimiter, resolveClientIp } = require("../middleware/rateLimitMiddleware");
const {
  appendAuthActivity,
  authActivityPublicView,
  defaultSecurityPreferences,
  normalizeSecurityPreferences,
  normalizeSessionVersion
} = require("../lib/authSecurity");
const { normalizeNotificationPreferences } = require("../lib/notificationPreferences");
const { sendTestNotification } = require("../lib/orderNotifications");
const {
  SEEDED_DEMO_USER_BLOCK_MESSAGE,
  isSeededDemoUserBlocked
} = require("../lib/demoUsers");
const {
  createOrPromoteRealAdmin,
  hasRealAdminAccount
} = require("../lib/adminAccounts");
const {
  hasValidAdminBootstrapSecret,
  resolveAdminBootstrapSecret
} = require("../lib/adminProvisioningGuardrails");
const {
  AUTH_OTP_REQUEST_COOLDOWN_MS,
  createAuthOtpChallenge,
  normalizeAuthOtpChannel,
  normalizePendingUserDraft,
  verifyAuthOtpChallenge
} = require("../lib/authOtp");
const {
  PHONE_VERIFICATION_MODE,
  clearPhoneVerificationChallenge,
  createPhoneVerificationChallenge,
  isPhoneVerifiedForCurrentMobile,
  isValidPhone,
  normalizePhone,
  normalizePhoneVerificationState,
  phoneVerificationPublicView,
  sendPhoneVerificationCode,
  verifyPhoneCode
} = require("../lib/phoneVerification");
const {
  ADMIN_LOCKOUT_MS,
  ADMIN_MAX_FAILED_ATTEMPTS,
  clearAdminLoginFailures,
  getAdminLockStatus,
  isAdminRole,
  normalizeAdminIdentifier,
  recordSecurityAuditEvent,
  registerAdminLoginFailure,
  requestAdminTwoFactorOtp,
  verifyAdminTwoFactorOtp
} = require("../lib/adminSecurity");
const { logInfo } = require("../lib/logger");
const {
  DEFAULT_REDIRECT,
  isSafeRedirectTarget,
  sanitizeRedirectTarget
} = require("../lib/safeRedirect");
const {
  FORBIDDEN_RESOURCE_CODE,
  FORBIDDEN_RESOURCE_MESSAGE,
  findForeignIdentityClaim
} = require("../lib/resourceOwnership");

const piiEncryption = require("../middleware/piiEncryption");
const router = express.Router();
const PASSWORD_AUTH_FALLBACK_ENABLED = String(process.env.ALLOW_PASSWORD_AUTH_FALLBACK || "").trim().toLowerCase() === "true";
const AUTH_IP_WINDOW_MS = 15 * 60 * 1000;
const SOCIAL_PROVIDER_LABELS = { google: "Google", facebook: "Facebook", apple: "Apple" };
const SOCIAL_STATE_TTL_MS = 10 * 60 * 1000;
const GDPR_CONSENT_VERSION = "2026-12-15";
const OAUTH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;
const SOCIAL_OTP_PURPOSE = "login";

function authRequestIdentifier(req) {
  const body = req && req.body && typeof req.body === "object" ? req.body : {};
  const purpose = String(body.purpose || "").trim().toLowerCase() || "login";
  const channel = normalizeAuthOtpChannel(body.channel);
  let identifier = "";

  if (purpose === "register") {
    identifier = channel === "sms"
      ? normalizePhone(body.mobile || "")
      : normalizeEmail(body.email || "");
  } else if (req && req.path && req.path.includes("password-reset")) {
    identifier = channel === "sms"
      ? normalizePhone(body.emailOrMobile || "")
      : normalizeEmail(body.emailOrMobile || "");
  } else {
    identifier = normalizeLoginIdentifier(body.emailOrMobile || "", channel);
  }

  return `${resolveClientIp(req)}|${purpose}|${identifier || "unknown"}`;
}

function authVerifyIdentifier(req) {
  const body = req && req.body && typeof req.body === "object" ? req.body : {};
  const purpose = String(body.purpose || "").trim().toLowerCase() || "login";
  const challengeId = String(body.challengeId || "").trim();
  const identifier = String(body.emailOrMobile || "").trim().toLowerCase();
  return `${resolveClientIp(req)}|${purpose}|${challengeId || identifier || "unknown"}`;
}

const adminBootstrapLimiter = createMemoryRateLimiter({
  namespace: "auth-admin-bootstrap",
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: "Too many admin bootstrap attempts. Please try again later."
});

const authOtpRequestLimiter = createMemoryRateLimiter({
  namespace: "auth-otp-request",
  windowMs: AUTH_IP_WINDOW_MS,
  max: 8,
  keyGenerator: authRequestIdentifier,
  message: "Too many OTP requests for this account. Please wait before trying again."
});

const authOtpVerifyLimiter = createMemoryRateLimiter({
  namespace: "auth-otp-verify",
  windowMs: AUTH_IP_WINDOW_MS,
  max: 18,
  keyGenerator: authVerifyIdentifier,
  message: "Too many OTP verification attempts. Please wait before trying again."
});

const passwordResetRequestLimiter = createMemoryRateLimiter({
  namespace: "password-reset-request",
  windowMs: AUTH_IP_WINDOW_MS,
  max: 6,
  keyGenerator: authRequestIdentifier,
  message: "Too many password reset requests. Please wait before trying again."
});

function passwordLoginIdentifier(req) {
  const body = req && req.body && typeof req.body === "object" ? req.body : {};
  const identifier = String(body.emailOrMobile || "").trim().toLowerCase();
  return `${resolveClientIp(req)}|${identifier || "unknown"}`;
}

const passwordLoginLimiter = createMemoryRateLimiter({
  namespace: "auth-password-login",
  windowMs: AUTH_IP_WINDOW_MS,
  max: 10,
  keyGenerator: passwordLoginIdentifier,
  message: "Too many sign-in attempts. Please wait before trying again."
});

const adminLoginLimiter = createMemoryRateLimiter({
  namespace: "auth-admin-login",
  windowMs: AUTH_IP_WINDOW_MS,
  max: 12,
  keyGenerator: passwordLoginIdentifier,
  message: "Too many Seller Central sign-in attempts. Please wait before trying again."
});

const passwordRegisterLimiter = createMemoryRateLimiter({
  namespace: "auth-password-register",
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: "Too many registration attempts. Please try again later."
});

const passwordResetConfirmLimiter = createMemoryRateLimiter({
  namespace: "password-reset-confirm",
  windowMs: AUTH_IP_WINDOW_MS,
  max: 12,
  keyGenerator: authVerifyIdentifier,
  message: "Too many password reset attempts. Please wait before trying again."
});

const phoneVerificationRequestLimiter = createMemoryRateLimiter({
  namespace: "phone-verification-request",
  windowMs: AUTH_IP_WINDOW_MS,
  max: 6,
  keyGenerator: (req) => `${resolveClientIp(req)}|${String(req && req.user && req.user.id ? req.user.id : "guest")}`,
  message: "Too many phone verification requests. Please wait before trying again."
});

const phoneVerificationConfirmLimiter = createMemoryRateLimiter({
  namespace: "phone-verification-confirm",
  windowMs: AUTH_IP_WINDOW_MS,
  max: 12,
  keyGenerator: (req) => `${resolveClientIp(req)}|${String(req && req.user && req.user.id ? req.user.id : "guest")}`,
  message: "Too many phone verification attempts. Please wait before trying again."
});

const changePasswordLimiter = createMemoryRateLimiter({
  namespace: "account-change-password",
  windowMs: AUTH_IP_WINDOW_MS,
  max: 8,
  keyGenerator: (req) => `${resolveClientIp(req)}|${String(req && req.user && req.user.id ? req.user.id : "guest")}`,
  message: "Too many password change attempts. Please wait before trying again."
});

const logoutAllLimiter = createMemoryRateLimiter({
  namespace: "account-logout-all",
  windowMs: AUTH_IP_WINDOW_MS,
  max: 5,
  keyGenerator: (req) => `${resolveClientIp(req)}|${String(req && req.user && req.user.id ? req.user.id : "guest")}`,
  message: "Too many session reset attempts. Please wait before trying again."
});

function normalizeEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(value));
}

function normalizeLoginIdentifier(value, channel) {
  const normalizedChannel = normalizeAuthOtpChannel(channel);
  return normalizedChannel !== "email"
    ? normalizePhone(value || "")
    : normalizeEmail(value || "");
}

function mapOtpChannelToClient(channel) {
  return normalizeAuthOtpChannel(channel) === "sms" ? "mobile" : "email";
}

function findUserByIdentifier(db, identifier) {
  const raw = String(identifier || "").trim();
  const normalizedEmail = normalizeEmail(raw);
  const normalizedMobile = normalizePhone(raw);
  return db.users.find(
    (item) =>
      item.email.toLowerCase() === normalizedEmail ||
      normalizePhone(item.mobile) === normalizedMobile
  ) || null;
}

function buildOtpResponse(result, channel) {
  const challenge = result.challenge || {};
  const requestedAt = new Date(challenge.lastRequestedAt || challenge.createdAt || 0).getTime();
  const resendAvailableAt = result.resendAvailableAt || (Number.isFinite(requestedAt)
    ? new Date(requestedAt + AUTH_OTP_REQUEST_COOLDOWN_MS).toISOString()
    : null);
  return {
    message: result.message,
    challengeId: challenge.id || "",
    channel: mapOtpChannelToClient(channel),
    destinationMasked: challenge.destinationMasked || "",
    expiresAt: challenge.expiresAt || "",
    resendAvailableAt,
    otpPreview: result.otpPreview
  };
}

function rejectLegacyPasswordAuth(res) {
  return res.status(410).json({
    message: "Password-only auth is disabled. Use /auth/otp/request and /auth/otp/verify, or explicitly enable ALLOW_PASSWORD_AUTH_FALLBACK=true for legacy tooling."
  });
}

function rejectBlockedSeededDemoUser(res) {
  return res.status(403).json({ message: SEEDED_DEMO_USER_BLOCK_MESSAGE });
}

function rejectInvalidBootstrapSecret(res) {
  return res.status(403).json({ message: "Invalid admin bootstrap secret." });
}

function authUserPayload(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    mobile: user.mobile,
    role: user.role,
    address: user.address,
    notificationPreferences: normalizeNotificationPreferences(user.notificationPreferences),
    securityPreferences: normalizeSecurityPreferences(user.securityPreferences || defaultSecurityPreferences()),
    phoneVerification: phoneVerificationPublicView(user)
  };
}

function recordAuthEvent(req, user, eventKey, eventLabel, note = "", actor = "user") {
  if (!user) {
    return;
  }
  appendAuthActivity(user, {
    eventKey,
    eventLabel,
    note,
    actor,
    ip: resolveClientIp(req),
    userAgent: String(req && req.headers && req.headers["user-agent"] ? req.headers["user-agent"] : "").trim(),
    createdAt: new Date().toISOString()
  });
}

function ensureSocialAuthStateCollection(db) {
  if (!Array.isArray(db.socialAuthStates)) {
    db.socialAuthStates = [];
  }
  const cutoff = Date.now() - SOCIAL_STATE_TTL_MS * 2;
  db.socialAuthStates = db.socialAuthStates
    .filter((item) => Date.parse(item && item.createdAt ? item.createdAt : 0) >= cutoff)
    .sort((left, right) => Date.parse(right.createdAt || 0) - Date.parse(left.createdAt || 0))
    .slice(0, 500);
  return db.socialAuthStates;
}

function isValidOauthToken(value) {
  return OAUTH_TOKEN_PATTERN.test(String(value || "").trim());
}

function buildSocialOauthHandshake(provider) {
  const now = Date.now();
  return {
    provider,
    state: randomUUID().replace(/-/g, ""),
    nonce: randomUUID().replace(/-/g, ""),
    consentVersion: GDPR_CONSENT_VERSION,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + SOCIAL_STATE_TTL_MS).toISOString(),
    usedAt: null
  };
}

function consumeSocialOauthState(db, params = {}) {
  ensureSocialAuthStateCollection(db);
  const state = String(params.state || "").trim();
  const nonce = String(params.nonce || "").trim();
  const provider = String(params.provider || "").trim().toLowerCase();
  if (!isValidOauthToken(state) || !isValidOauthToken(nonce)) {
    return { ok: false, status: 400, message: "A valid OAuth state and nonce are required for social sign-in." };
  }
  const index = db.socialAuthStates.findIndex((item) => String(item.state || "") === state);
  if (index === -1) {
    return { ok: false, status: 400, message: "OAuth state was not issued by ElectroMart. Restart the sign-in flow." };
  }
  const record = db.socialAuthStates[index];
  if (String(record.provider || "") !== provider) {
    return { ok: false, status: 400, message: "OAuth state does not match the selected provider." };
  }
  if (String(record.nonce || "") !== nonce) {
    return { ok: false, status: 400, message: "OAuth nonce verification failed. Restart the sign-in flow." };
  }
  if (record.usedAt) {
    return { ok: false, status: 409, message: "This OAuth state has already been used. Restart the sign-in flow." };
  }
  if (Date.parse(record.expiresAt || 0) <= Date.now()) {
    return { ok: false, status: 400, message: "OAuth state expired. Restart the sign-in flow." };
  }
  db.socialAuthStates[index] = { ...record, usedAt: new Date().toISOString() };
  return { ok: true, record: db.socialAuthStates[index] };
}

router.post("/admin/bootstrap", piiEncryption, adminBootstrapLimiter, (req, res) => {
  if (!hasValidAdminBootstrapSecret(process.env)) {
    return res.status(503).json({
      message: "ADMIN_BOOTSTRAP_SECRET is not configured securely on the backend."
    });
  }

  const bootstrapSecret = resolveAdminBootstrapSecret(process.env);
  const providedSecret = String(
    (req.body && req.body.bootstrapSecret)
    || req.headers["x-admin-bootstrap-secret"]
    || ""
  ).trim();
  const providedSecretBuffer = Buffer.from(providedSecret, "utf8");
  const bootstrapSecretBuffer = Buffer.from(bootstrapSecret, "utf8");
  const bootstrapSecretMatches = Boolean(providedSecret)
    && providedSecretBuffer.length === bootstrapSecretBuffer.length
    && timingSafeEqual(providedSecretBuffer, bootstrapSecretBuffer);
  if (!bootstrapSecretMatches) {
    return rejectInvalidBootstrapSecret(res);
  }

  const db = readDb();
  if (hasRealAdminAccount(db)) {
    return res.status(409).json({
      message: "A real admin account already exists. Use an authenticated admin-management flow instead."
    });
  }

  const result = createOrPromoteRealAdmin(db, req.body || {}, {
    promoteExisting: Boolean(req.body && req.body.promoteExisting),
    auditContext: {
      actorEmail: String(req && req.body && req.body.email ? req.body.email : "").trim().toLowerCase(),
      actorName: String(req && req.body && req.body.name ? req.body.name : "").trim(),
      ip: resolveClientIp(req),
      requestId: String(req.requestId || "").trim(),
      source: "bootstrap_api"
    }
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({ message: result.message });
  }

  recordAuthEvent(req, result.user, "admin_bootstrap", "Admin account bootstrapped", "", "system");
  writeDb(db);
  const token = signToken(result.user);
  return res.status(result.status || 201).json({
    message: result.message,
    token,
    user: authUserPayload(result.user),
    created: result.created === true,
    promoted: result.promoted === true
  });
});

router.post("/otp/request", piiEncryption, authOtpRequestLimiter, async (req, res) => {
  const { purpose, channel } = req.body || {};
  const normalizedPurpose = String(purpose || "").trim().toLowerCase() === "register" ? "register" : "login";
  const normalizedChannel = normalizeAuthOtpChannel(channel);
  const db = readDb();

  if (normalizedPurpose === "register") {
    const { name, email, mobile, password } = req.body || {};
    const address = String((req.body && req.body.address) || "").trim();
    const nextEmail = normalizeEmail(email);
    const nextMobile = normalizePhone(mobile);

    if (!name || !nextEmail || !nextMobile || !password) {
      return res.status(400).json({ message: "Missing required fields" });
    }
    if (!isValidEmail(nextEmail)) {
      return res.status(400).json({ message: "Enter a valid email address." });
    }
    if (!isValidPhone(nextMobile)) {
      return res.status(400).json({ message: "Enter a valid mobile number." });
    }

    const exists = db.users.some(
      (user) => user.email.toLowerCase() === nextEmail || normalizePhone(user.mobile) === nextMobile
    );
    if (exists) {
      return res.status(409).json({ message: "User already exists" });
    }

    const pendingUser = normalizePendingUserDraft({
      name,
      email: nextEmail,
      mobile: nextMobile,
      address,
      passwordHash: bcrypt.hashSync(String(password), 10)
    });
    const destination = normalizedChannel !== "email" ? nextMobile : nextEmail;
    const result = await createAuthOtpChallenge(db, {
      purpose: "register",
      channel: normalizedChannel,
      destination,
      identifier: destination,
      pendingUser
    });
    writeDb(db);
    if (!result.ok) {
      return res.status(result.status || 400).json({
        message: result.message,
        resendAvailableAt: result.resendAvailableAt || null
      });
    }
    const otpResponse = buildOtpResponse(result, normalizedChannel);
    logInfo("auth_otp_requested", {
      purpose: "register",
      channel: normalizedChannel,
      challengeId: otpResponse.challengeId
    }, {
      requestId: req.requestId
    });
    return res.json(otpResponse);
  }

  const { emailOrMobile, password } = req.body || {};
  if (!emailOrMobile || !password) {
    return res.status(400).json({ message: "Missing credentials" });
  }

  const identifier = normalizeLoginIdentifier(emailOrMobile, normalizedChannel);
  const user = findUserByIdentifier(db, identifier);
  if (isSeededDemoUserBlocked(user)) {
    return rejectBlockedSeededDemoUser(res);
  }
  if (!user || !bcrypt.compareSync(String(password), user.passwordHash)) {
    return res.status(401).json({ message: "Invalid credentials" });
  }

  const destination = normalizedChannel !== "email"
    ? normalizePhone(user.mobile)
    : normalizeEmail(user.email);
  const result = await createAuthOtpChallenge(db, {
    purpose: "login",
    channel: normalizedChannel,
    destination,
    identifier,
    userId: user.id
  });
  writeDb(db);
  if (!result.ok) {
    return res.status(result.status || 400).json({
      message: result.message,
      resendAvailableAt: result.resendAvailableAt || null
    });
  }
  const otpResponse = buildOtpResponse(result, normalizedChannel);
  logInfo("auth_otp_requested", {
    purpose: "login",
    channel: normalizedChannel,
    userId: user.id,
    challengeId: otpResponse.challengeId
  }, {
    requestId: req.requestId
  });
  return res.json(otpResponse);
});

router.post("/otp/verify", piiEncryption, authOtpVerifyLimiter, (req, res) => {
  const { purpose, challengeId, code, emailOrMobile, password } = req.body || {};
  const normalizedPurpose = String(purpose || "").trim().toLowerCase() === "register" ? "register" : "login";
  const db = readDb();
  const result = verifyAuthOtpChallenge(db, {
    purpose: normalizedPurpose,
    challengeId,
    code
  });

  if (!result.ok) {
    writeDb(db);
    return res.status(result.status || 400).json({ message: result.message });
  }

  if (normalizedPurpose === "register") {
    const pendingUser = normalizePendingUserDraft(result.challenge && result.challenge.pendingUser);
    if (!pendingUser.name || !pendingUser.email || !pendingUser.mobile || !pendingUser.passwordHash) {
      writeDb(db);
      return res.status(409).json({ message: "Registration details are incomplete. Request a new OTP." });
    }

    const exists = db.users.some(
      (user) => user.email.toLowerCase() === pendingUser.email || normalizePhone(user.mobile) === pendingUser.mobile
    );
    if (exists) {
      writeDb(db);
      return res.status(409).json({ message: "User already exists" });
    }

    const user = {
      id: randomUUID(),
      name: pendingUser.name,
      email: pendingUser.email,
      mobile: pendingUser.mobile,
      passwordHash: pendingUser.passwordHash,
      role: "customer",
      address: pendingUser.address,
      notificationPreferences: normalizeNotificationPreferences({}),
      securityPreferences: normalizeSecurityPreferences({}),
      sessionVersion: normalizeSessionVersion(1),
      authActivity: [],
      phoneVerification: normalizePhoneVerificationState({})
    };

    recordAuthEvent(req, user, "register", "Account created", "", "user");
    db.users.push(user);
    writeDb(db);
    const token = signToken(user);
    logInfo("auth_otp_verified", {
      purpose: "register",
      userId: user.id,
      role: user.role
    }, {
      requestId: req.requestId
    });
    return res.status(201).json({
      token,
      user: authUserPayload(user)
    });
  }

  if (!emailOrMobile || !password) {
    writeDb(db);
    return res.status(400).json({ message: "Missing credentials" });
  }

  const user = findUserByIdentifier(db, emailOrMobile);
  if (!user) {
    writeDb(db);
    return res.status(404).json({ message: "User not found" });
  }
  if (isSeededDemoUserBlocked(user)) {
    writeDb(db);
    return rejectBlockedSeededDemoUser(res);
  }
  if (user.id !== result.challenge.userId || !bcrypt.compareSync(String(password), user.passwordHash)) {
    writeDb(db);
    return res.status(401).json({ message: "Invalid credentials" });
  }

  recordAuthEvent(req, user, "login", "OTP sign-in", "", "user");
  writeDb(db);
  const token = signToken(user);
  logInfo("auth_otp_verified", {
    purpose: "login",
    userId: user.id,
    role: user.role
  }, {
    requestId: req.requestId
  });
  return res.json({
    token,
    user: authUserPayload(user)
  });
});

router.post("/password-reset/request", piiEncryption, passwordResetRequestLimiter, async (req, res) => {
  const { channel, emailOrMobile } = req.body || {};
  const normalizedChannel = normalizeAuthOtpChannel(channel);
  const identifier = normalizeLoginIdentifier(emailOrMobile, normalizedChannel);

  if (!identifier) {
    return res.status(400).json({ message: "Enter your email or mobile number." });
  }

  if (normalizedChannel === "email" && !isValidEmail(identifier)) {
    return res.status(400).json({ message: "Enter a valid email address." });
  }
  if (normalizedChannel !== "email" && !isValidPhone(identifier)) {
    return res.status(400).json({ message: "Enter a valid mobile number." });
  }

  const db = readDb();
  const user = findUserByIdentifier(db, identifier);
  if (!user) {
    return res.status(404).json({ message: "No account found for this email or mobile number." });
  }
  if (isSeededDemoUserBlocked(user)) {
    return rejectBlockedSeededDemoUser(res);
  }

  const destination = normalizedChannel !== "email"
    ? normalizePhone(user.mobile)
    : normalizeEmail(user.email);
  const result = await createAuthOtpChallenge(db, {
    purpose: "reset-password",
    channel: normalizedChannel,
    destination,
    identifier,
    userId: user.id
  });
  writeDb(db);
  if (!result.ok) {
    return res.status(result.status || 400).json({
      message: result.message,
      resendAvailableAt: result.resendAvailableAt || null
    });
  }
  return res.json(buildOtpResponse(result, normalizedChannel));
});

router.post("/password-reset/confirm", piiEncryption, passwordResetConfirmLimiter, async (req, res) => {
  const { channel, emailOrMobile, challengeId, code, newPassword } = req.body || {};
  const normalizedChannel = normalizeAuthOtpChannel(channel);
  const identifier = normalizeLoginIdentifier(emailOrMobile, normalizedChannel);

  if (!identifier) {
    return res.status(400).json({ message: "Enter your email or mobile number." });
  }
  if (!newPassword || String(newPassword).trim().length < 6) {
    return res.status(400).json({ message: "Enter a new password with at least 6 characters." });
  }

  try {
    const db = await readDb();
    const result = verifyAuthOtpChallenge(db, {
      purpose: "reset-password",
      challengeId,
      code
    });

    if (!result.ok) {
      writeDb(db);
      return res.status(result.status || 400).json({ message: result.message });
    }

    const user = findUserByIdentifier(db, identifier);
    if (!user) {
      await writeDb(db);
      return res.status(404).json({ message: "Account not found. Request a new OTP." });
    }
    if (isSeededDemoUserBlocked(user)) {
      await writeDb(db);
      return rejectBlockedSeededDemoUser(res);
    }
    if (user.id !== result.challenge.userId) {
      await writeDb(db);
      return res.status(401).json({ message: "This reset OTP does not match the selected account." });
    }

    user.passwordHash = bcrypt.hashSync(String(newPassword), 10);
    user.sessionVersion = normalizeSessionVersion((user.sessionVersion || 1) + 1);
    recordAuthEvent(req, user, "password_reset", "Password reset", "Password updated via OTP.", "user");
    await writeDb(db);
    return res.json({
      message: "Password reset successful. Sign in with your new password.",
      destinationMasked: normalizedChannel !== "email" ? user.mobile : user.email
    });
  } catch (error) {
    console.error("Error confirming password reset:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

router.post("/register", piiEncryption, passwordRegisterLimiter, async (req, res) => {
  if (!PASSWORD_AUTH_FALLBACK_ENABLED) {
    return rejectLegacyPasswordAuth(res);
  }

  const { name, email, mobile, password } = req.body || {};
  const address = String((req.body && req.body.address) || "").trim();

  if (!name || !email || !mobile || !password) {
    return res.status(400).json({ message: "Missing required fields" });
  }

  try {
    const db = await readDb();
    const normalizedEmail = normalizeEmail(email);
    const normalizedMobile = normalizePhone(mobile);

    const exists = db.users.some(
      (user) => user.email.toLowerCase() === normalizedEmail || normalizePhone(user.mobile) === normalizedMobile
    );
    if (exists) {
      return res.status(409).json({ message: "User already exists" });
    }

    const user = {
      id: randomUUID(),
      name,
      email: normalizedEmail,
      mobile: normalizedMobile,
      passwordHash: bcrypt.hashSync(String(password), 10),
      role: "customer",
      address,
      notificationPreferences: normalizeNotificationPreferences({}),
      securityPreferences: normalizeSecurityPreferences({}),
      sessionVersion: normalizeSessionVersion(1),
      authActivity: [],
      phoneVerification: normalizePhoneVerificationState({})
    };

    recordAuthEvent(req, user, "register", "Account created", "Legacy password-only flow.", "user");
    db.users.push(user);
    await writeDb(db);
    const token = signToken(user);
    return res.status(201).json({
      token,
      user: authUserPayload(user)
    });
  } catch (error) {
    console.error("Error during registration:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

router.post("/login", piiEncryption, passwordLoginLimiter, async (req, res) => {
  if (!PASSWORD_AUTH_FALLBACK_ENABLED) {
    return rejectLegacyPasswordAuth(res);
  }

  const { emailOrMobile, password } = req.body || {};

  if (!emailOrMobile || !password) {
    return res.status(400).json({ message: "Missing credentials" });
  }

  try {
    const db = await readDb();
    const user = findUserByIdentifier(db, emailOrMobile);

    if (isSeededDemoUserBlocked(user)) {
      return rejectBlockedSeededDemoUser(res);
    }

    if (!user || !bcrypt.compareSync(String(password), user.passwordHash)) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    recordAuthEvent(req, user, "login", "Password sign-in", "Legacy password-only flow.", "user");
    await writeDb(db);
    const token = signToken(user);
    return res.json({
      token,
      user: authUserPayload(user)
    });
  } catch (error) {
    console.error("Error during login:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

function adminAuditContext(req) {
  return {
    ip: resolveClientIp(req),
    userAgent: String(req && req.headers && req.headers["user-agent"] ? req.headers["user-agent"] : "").trim(),
    requestId: String(req && req.requestId ? req.requestId : "")
  };
}

router.post("/admin/login", piiEncryption, adminLoginLimiter, async (req, res) => {
  const body = req.body || {};
  const rawIdentifier = String(body.emailOrMobile || "").trim();
  const password = String(body.password || "");
  const otpChannel = normalizeAuthOtpChannel(body.otpChannel || body.channel || "email");
  const otpChallengeId = String(body.otpChallengeId || body.challengeId || "").trim();
  const otpCode = String(body.otpCode || body.code || "").trim();

  if (!rawIdentifier || !password) {
    return res.status(400).json({ message: "Admin email or mobile and password are required." });
  }

  const identifier = normalizeAdminIdentifier(rawIdentifier);
  const lock = getAdminLockStatus(identifier);
  if (lock.locked) {
    const db = await readDb();
    recordSecurityAuditEvent(db, {
      eventKey: "admin_login_locked",
      outcome: "blocked",
      identifier,
      detail: `Locked for ${lock.retryAfterSeconds}s after ${lock.failures} failed attempts.`,
      ...adminAuditContext(req)
    });
    await writeDb(db);
    return res.status(423).json({
      code: "ADMIN_LOGIN_LOCKED",
      message: `Too many failed Seller Central sign-in attempts. This account is locked for ${Math.ceil(lock.retryAfterSeconds / 60)} minute(s).`,
      lockedUntil: lock.lockedUntil,
      retryAfterSeconds: lock.retryAfterSeconds
    });
  }

  try {
    const db = await readDb();
    const user = findUserByIdentifier(db, rawIdentifier);
    const passwordValid = Boolean(
      user
      && user.passwordHash
      && bcrypt.compareSync(password, user.passwordHash)
      && isAdminRole(user.role)
    );

    if (!passwordValid) {
      const failure = registerAdminLoginFailure(identifier);
      recordSecurityAuditEvent(db, {
        eventKey: "admin_login_failed",
        outcome: failure.locked ? "locked" : "failure",
        identifier,
        actorId: user ? String(user.id || "") : "",
        actorEmail: user ? String(user.email || "") : "",
        detail: `Attempt ${failure.failures} of ${ADMIN_MAX_FAILED_ATTEMPTS}.`,
        ...adminAuditContext(req)
      });
      await writeDb(db);
      return res.status(failure.locked ? 423 : 401).json({
        code: failure.locked ? "ADMIN_LOGIN_LOCKED" : "ADMIN_LOGIN_FAILED",
        message: failure.locked
          ? "Too many failed Seller Central sign-in attempts. This account is locked for 30 minutes."
          : "Invalid Seller Central credentials.",
        attemptsRemaining: failure.attemptsRemaining,
        lockedUntil: failure.lockedUntil,
        retryAfterSeconds: failure.retryAfterSeconds
      });
    }

    // Password step passed — a session is only issued after the step-up 2FA.
    if (!otpChallengeId || !otpCode) {
      const challenge = await requestAdminTwoFactorOtp(db, { user, channel: otpChannel });
      if (!challenge.ok) {
        recordSecurityAuditEvent(db, {
          eventKey: "admin_2fa_unavailable",
          outcome: "failure",
          identifier,
          actorId: String(user.id || ""),
          actorEmail: String(user.email || ""),
          detail: String(challenge.message || "").slice(0, 200),
          ...adminAuditContext(req)
        });
        await writeDb(db);
        return res.status(challenge.status || 503).json({
          code: "ADMIN_2FA_UNAVAILABLE",
          message: challenge.message || "Two-factor verification is unavailable for this admin account.",
          retryAfterSeconds: challenge.retryAfterSeconds || null
        });
      }
      recordSecurityAuditEvent(db, {
        eventKey: "admin_2fa_challenged",
        outcome: "pending",
        identifier,
        actorId: String(user.id || ""),
        actorEmail: String(user.email || ""),
        detail: `Channel ${otpChannel}.`,
        ...adminAuditContext(req)
      });
      await writeDb(db);
      return res.status(428).json({
        code: "ADMIN_2FA_REQUIRED",
        message: `Enter the 6-digit code sent to ${challenge.challenge ? challenge.challenge.destinationMasked : "your registered contact"} to finish Seller Central sign-in.`,
        challengeId: challenge.challenge ? challenge.challenge.id : "",
        channel: otpChannel,
        destinationMasked: challenge.challenge ? challenge.challenge.destinationMasked : "",
        expiresAt: challenge.challenge ? challenge.challenge.expiresAt : "",
        resendAvailableAt: challenge.resendAvailableAt || null,
        otpPreview: challenge.otpPreview
      });
    }

    const verification = verifyAdminTwoFactorOtp(db, { challengeId: otpChallengeId, code: otpCode });
    if (!verification.ok) {
      recordSecurityAuditEvent(db, {
        eventKey: "admin_2fa_failed",
        outcome: "failure",
        identifier,
        actorId: String(user.id || ""),
        actorEmail: String(user.email || ""),
        detail: String(verification.message || "").slice(0, 200),
        ...adminAuditContext(req)
      });
      await writeDb(db);
      return res.status(verification.status || 400).json({
        code: "ADMIN_2FA_INVALID",
        message: verification.message || "Invalid two-factor code.",
        attemptsRemaining: verification.attemptsRemaining
      });
    }
    if (String(verification.challenge && verification.challenge.userId || "") !== String(user.id || "")) {
      recordSecurityAuditEvent(db, {
        eventKey: "admin_2fa_mismatch",
        outcome: "blocked",
        identifier,
        actorId: String(user.id || ""),
        actorEmail: String(user.email || ""),
        detail: "Two-factor challenge belonged to a different account.",
        ...adminAuditContext(req)
      });
      await writeDb(db);
      return res.status(403).json({
        code: "ADMIN_2FA_MISMATCH",
        message: "This two-factor code belongs to a different ElectroMart account."
      });
    }

    clearAdminLoginFailures(identifier);
    recordAuthEvent(req, user, "admin_login", "Seller Central sign-in", "Password and two-factor OTP verified.", "admin");
    recordSecurityAuditEvent(db, {
      eventKey: "admin_login_success",
      outcome: "success",
      identifier,
      actorId: String(user.id || ""),
      actorEmail: String(user.email || ""),
      detail: `Two-factor channel ${otpChannel}.`,
      ...adminAuditContext(req)
    });
    await writeDb(db);

    logInfo("admin_login_success", {
      userId: user.id,
      channel: otpChannel
    }, { requestId: req.requestId });

    return res.json({
      token: signToken(user, { adminTwoFactorVerified: true, adminTwoFactorVerifiedAt: new Date().toISOString() }),
      user: authUserPayload(user),
      twoFactorVerified: true,
      channel: otpChannel,
      lockoutPolicy: {
        maxFailedAttempts: ADMIN_MAX_FAILED_ATTEMPTS,
        lockoutMinutes: Math.round(ADMIN_LOCKOUT_MS / 60000)
      }
    });
  } catch (error) {
    console.error("Error during admin login:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

router.get("/social/authorize", async (req, res) => {
  const provider = String((req.query && req.query.provider) || "").trim().toLowerCase();
  const label = SOCIAL_PROVIDER_LABELS[provider];
  if (!label) {
    return res.status(400).json({ message: "Unsupported social provider." });
  }
  try {
    return await withWriteLock(async () => {
      const db = readDb();
      if (!Array.isArray(db.users)) {
        return res.status(500).json({ message: "Authentication store is unavailable." });
      }
      const handshake = buildSocialOauthHandshake(provider);
      ensureSocialAuthStateCollection(db).unshift(handshake);
      writeDb(db);
      return res.json({
        provider,
        state: handshake.state,
        nonce: handshake.nonce,
        consentVersion: GDPR_CONSENT_VERSION,
        expiresAt: handshake.expiresAt,
        scope: "openid email profile",
        responseType: "code",
        codeChallengeMethod: "S256",
        authorizationUrl: `/api/auth/social/callback?provider=${encodeURIComponent(provider)}&state=${encodeURIComponent(handshake.state)}&nonce=${encodeURIComponent(handshake.nonce)}`
      });
    });
  } catch (error) {
    console.error("Error during social authorize handshake:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

router.post("/social/otp", piiEncryption, authOtpRequestLimiter, async (req, res) => {
  const provider = String((req.body && req.body.provider) || "").trim().toLowerCase();
  const label = SOCIAL_PROVIDER_LABELS[provider];
  if (!label) {
    return res.status(400).json({ message: "Unsupported social provider." });
  }
  const channel = normalizeAuthOtpChannel((req.body && req.body.channel) || "whatsapp");
  const mobile = normalizePhone((req.body && req.body.mobile) || "");
  if (!isValidPhone(mobile)) {
    return res.status(400).json({
      message: "Enter a valid E.164 mobile number with 7 to 15 digits for WhatsApp or SMS verification."
    });
  }

  try {
    const db = readDb();
    if (!Array.isArray(db.users)) {
      return res.status(500).json({ message: "Authentication store is unavailable." });
    }
    const result = await createAuthOtpChallenge(db, {
      purpose: SOCIAL_OTP_PURPOSE,
      channel,
      destination: mobile,
      identifier: `social:${provider}:${mobile}`,
      pendingUser: {
        name: String((req.body && req.body.name) || "").trim(),
        mobile
      }
    });
    writeDb(db);
    if (!result.ok) {
      return res.status(result.status || 400).json({
        message: result.message,
        resendAvailableAt: result.resendAvailableAt || null
      });
    }
    const otpResponse = buildOtpResponse(result, channel);
    logInfo("auth_social_otp_requested", {
      provider,
      channel,
      challengeId: otpResponse.challengeId
    }, { requestId: req.requestId });
    return res.json({
      ...otpResponse,
      provider,
      channel,
      channelLabel: channel === "whatsapp" ? "WhatsApp" : channel === "sms" ? "SMS" : "Email",
      phoneMasked: (result.challenge && result.challenge.destinationMasked) || "",
      consentVersion: GDPR_CONSENT_VERSION
    });
  } catch (error) {
    console.error("Error during social OTP request:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

router.post("/social", piiEncryption, passwordLoginLimiter, async (req, res) => {
  const provider = String((req.body && req.body.provider) || "").trim().toLowerCase();
  const label = SOCIAL_PROVIDER_LABELS[provider];
  if (!label) {
    return res.status(400).json({ message: "Unsupported social provider." });
  }

  const stateCheckRequired = String(process.env.OAUTH_STATE_STRICT || "true").trim().toLowerCase() !== "false";
  const gdprConsent = Boolean(
    (req.body && req.body.gdprConsent === true)
    || (req.body && req.body.dataProcessingConsent === true)
  );
  if (!gdprConsent) {
    return res.status(428).json({
      code: "GDPR_CONSENT_REQUIRED",
      message: "Accept the international data-processing and GDPR consent notice before continuing with social sign-in."
    });
  }

  try {
    const db = readDb();
    if (!Array.isArray(db.users)) {
      return res.status(500).json({ message: "Authentication store is unavailable." });
    }

    if (stateCheckRequired) {
      const stateResult = consumeSocialOauthState(db, {
        state: req.body && req.body.state,
        nonce: req.body && req.body.nonce,
        provider
      });
      if (!stateResult.ok) {
        writeDb(db);
        return res.status(stateResult.status || 400).json({
          code: "OAUTH_STATE_INVALID",
          message: stateResult.message
        });
      }
    }

    const fallbackEmail = `${provider}.customer@electromart.in`;
    let user = db.users.find(
      (item) => item && item.socialProvider === provider && String(item.socialId || "").trim()
    );

    if (!user) {
      user = db.users.find(
        (item) => item && String(item.email || "").trim().toLowerCase() === fallbackEmail
      );
    }

    let createdAccount = false;
    if (!user) {
      // Step-up E.164 WhatsApp / SMS verification is mandatory before a new
      // social account is created, so an attacker cannot mint accounts.
      const challengeId = String(
        (req.body && (req.body.phoneVerificationChallengeId || req.body.whatsappOtpChallengeId || req.body.otpChallengeId)) || ""
      ).trim();
      const code = String(
        (req.body && (req.body.phoneVerificationCode || req.body.whatsappOtpCode || req.body.otpCode)) || ""
      ).trim();
      if (!challengeId || !code) {
        return res.status(428).json({
          code: "SOCIAL_PHONE_OTP_REQUIRED",
          message: "New social accounts must verify a WhatsApp or SMS OTP before sign-in completes."
        });
      }
      const verification = verifyAuthOtpChallenge(db, {
        purpose: SOCIAL_OTP_PURPOSE,
        challengeId,
        code
      });
      if (!verification.ok) {
        writeDb(db);
        return res.status(verification.status || 400).json({
          code: "SOCIAL_PHONE_OTP_INVALID",
          message: verification.message
        });
      }
      const pendingUser = normalizePendingUserDraft(verification.challenge && verification.challenge.pendingUser);
      const mobile = normalizePhone(pendingUser.mobile);
      const identifier = String(verification.challenge && verification.challenge.identifier || "");
      if (!mobile || identifier !== `social:${provider}:${mobile}`) {
        writeDb(db);
        return res.status(400).json({
          code: "SOCIAL_PHONE_MISMATCH",
          message: "The verified mobile number does not match this social sign-in attempt."
        });
      }

      const socialId = randomUUID();
      const verifiedAt = new Date().toISOString();
      user = {
        id: socialId,
        name: `${label} Customer`,
        email: fallbackEmail,
        mobile,
        role: "customer",
        address: "",
        socialProvider: provider,
        socialId,
        socialConsent: {
          provider,
          version: GDPR_CONSENT_VERSION,
          grantedAt: verifiedAt
        },
        notificationPreferences: normalizeNotificationPreferences({}),
        securityPreferences: normalizeSecurityPreferences({}),
        sessionVersion: normalizeSessionVersion(1),
        authActivity: [],
        phoneVerification: normalizePhoneVerificationState({
          verifiedForMobile: mobile,
          verifiedAt
        })
      };
      db.users.push(user);
      createdAccount = true;
    }

    user.socialProvider = user.socialProvider || provider;
    user.socialId = user.socialId || user.id;
    if (!user.socialConsent) {
      user.socialConsent = {
        provider,
        version: GDPR_CONSENT_VERSION,
        grantedAt: new Date().toISOString()
      };
    }
    recordAuthEvent(
      req,
      user,
      "social_login",
      `${label} sign-in`,
      createdAccount ? "Social account created after OTP step-up and GDPR consent." : "Social sign-in with GDPR consent.",
      "user"
    );
    writeDb(db);

    const token = signToken(user);
    return res.json({
      token,
      provider,
      createdAccount,
      consentVersion: GDPR_CONSENT_VERSION,
      stateVerified: stateCheckRequired,
      user: authUserPayload(user)
    });
  } catch (error) {
    console.error("Error during social sign-in:", error);
    return res.status(500).json({ message: "Internal server error" });
  }
});

/**
 * Phase 80: open-redirect guard. The auth pages ask this endpoint (and the
 * mirrored browser-side validator) before navigating after a successful login,
 * so `?redirect=https://evil.example`, `//evil.example` or `javascript:…` can
 * never bounce a shopper to an attacker-controlled page.
 */
router.get("/redirect-check", (req, res) => {
  const requested = String(
    (req.query && (req.query.next || req.query.redirect)) || ""
  ).trim();
  const safe = isSafeRedirectTarget(requested);
  return res.json({
    ok: true,
    safe,
    target: sanitizeRedirectTarget(requested, DEFAULT_REDIRECT)
  });
});

router.get("/me", requireAuth, (req, res) => {
  const db = readDb();
  const user = db.users.find((item) => item.id === req.user.id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  return res.json(authUserPayload(user));
});

router.get("/security", requireAuth, (req, res) => {
  const db = readDb();
  const user = db.users.find((item) => item.id === req.user.id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  return res.json({
    securityPreferences: normalizeSecurityPreferences(user.securityPreferences || defaultSecurityPreferences()),
    recentAuthActivity: authActivityPublicView(user, 12)
  });
});

router.patch("/security-preferences", requireAuth, piiEncryption, (req, res) => {
  const db = readDb();
  const user = db.users.find((item) => item.id === req.user.id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  user.securityPreferences = normalizeSecurityPreferences({
    ...(user.securityPreferences || defaultSecurityPreferences()),
    ...(req.body || {})
  });
  recordAuthEvent(req, user, "security_preferences", "Security settings updated", "", "user");
  writeDb(db);
  return res.json({
    message: "Security settings saved.",
    securityPreferences: user.securityPreferences,
    recentAuthActivity: authActivityPublicView(user, 12)
  });
});

router.post("/change-password", requireAuth, piiEncryption, changePasswordLimiter, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!currentPassword || !newPassword) {
    return res.status(400).json({ message: "Current password and new password are required." });
  }
  if (String(newPassword).trim().length < 6) {
    return res.status(400).json({ message: "New password must be at least 6 characters long." });
  }
  if (String(currentPassword) === String(newPassword)) {
    return res.status(400).json({ message: "Choose a different password than your current password." });
  }

  const db = readDb();
  const user = db.users.find((item) => item.id === req.user.id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }
  if (!bcrypt.compareSync(String(currentPassword), user.passwordHash)) {
    return res.status(401).json({ message: "Current password is incorrect." });
  }

  user.passwordHash = bcrypt.hashSync(String(newPassword), 10);
  user.sessionVersion = normalizeSessionVersion((user.sessionVersion || 1) + 1);
  recordAuthEvent(req, user, "password_change", "Password changed", "", "user");
  writeDb(db);

  const token = signToken(user);
  return res.json({
    message: "Password updated successfully.",
    token,
    user: authUserPayload(user),
    recentAuthActivity: authActivityPublicView(user, 12)
  });
});

router.post("/logout-all", requireAuth, piiEncryption, logoutAllLimiter, (req, res) => {
  const db = readDb();
  const user = db.users.find((item) => item.id === req.user.id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  user.sessionVersion = normalizeSessionVersion((user.sessionVersion || 1) + 1);
  recordAuthEvent(req, user, "logout_all", "Signed out from all devices", "", "user");
  writeDb(db);
  return res.json({
    message: "All active sessions have been signed out.",
    recentAuthActivity: authActivityPublicView(user, 12)
  });
});

router.patch("/notification-preferences", requireAuth, piiEncryption, (req, res) => {
  const db = readDb();
  const user = db.users.find((item) => item.id === req.user.id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const nextPreferences = normalizeNotificationPreferences(req.body || user.notificationPreferences);
  if ((nextPreferences.smsEnabled || nextPreferences.whatsappEnabled) && !isPhoneVerifiedForCurrentMobile(user)) {
    return res.status(409).json({
      message: "Verify your phone number before enabling SMS or WhatsApp notifications.",
      phoneVerification: phoneVerificationPublicView(user)
    });
  }
  user.notificationPreferences = nextPreferences;
  writeDb(db);
  return res.json({
    notificationPreferences: user.notificationPreferences,
    phoneVerification: phoneVerificationPublicView(user)
  });
});

router.patch("/profile", requireAuth, piiEncryption, (req, res) => {
  if (findForeignIdentityClaim(req)) {
    return res.status(403).json({
      code: FORBIDDEN_RESOURCE_CODE,
      message: FORBIDDEN_RESOURCE_MESSAGE
    });
  }
  const { name, email, mobile, address } = req.body || {};
  const db = readDb();
  const user = db.users.find((item) => item.id === req.user.id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const nextEmail = String(email || user.email).trim().toLowerCase();
  const nextMobile = normalizePhone(mobile || user.mobile);
  if (!name || !nextEmail || !nextMobile || !address) {
    return res.status(400).json({ message: "Name, email, mobile, and address are required." });
  }
  if (!isValidPhone(nextMobile)) {
    return res.status(400).json({ message: "Enter a valid phone number." });
  }

  const conflict = db.users.find((item) => {
    if (item.id === user.id) {
      return false;
    }
    return item.email.toLowerCase() === nextEmail || normalizePhone(item.mobile) === nextMobile;
  });
  if (conflict) {
    return res.status(409).json({ message: "Another account already uses this email or mobile number." });
  }

  const mobileChanged = normalizePhone(user.mobile) !== nextMobile;
  user.name = String(name).trim();
  user.email = nextEmail;
  user.mobile = nextMobile;
  user.address = String(address).trim();

  if (mobileChanged) {
    user.phoneVerification = clearPhoneVerificationChallenge(user.phoneVerification);
    user.phoneVerification.verifiedForMobile = "";
    user.phoneVerification.verifiedAt = null;
    user.notificationPreferences = normalizeNotificationPreferences({
      ...user.notificationPreferences,
      smsEnabled: false,
      whatsappEnabled: false
    });
  }

  writeDb(db);
  return res.json({
    message: mobileChanged
      ? "Profile saved. Phone verification was reset because your mobile number changed."
      : "Profile saved successfully.",
    user: authUserPayload(user)
  });
});

router.post("/phone-verification/request", requireAuth, piiEncryption, phoneVerificationRequestLimiter, async (req, res) => {
  const db = readDb();
  const user = db.users.find((item) => item.id === req.user.id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const previousVerificationState = normalizePhoneVerificationState(user.phoneVerification);
  const result = createPhoneVerificationChallenge(user);
  if (!result.ok) {
    return res.status(result.status || 400).json({
      message: result.message || "Unable to start phone verification.",
      phoneVerification: phoneVerificationPublicView(user)
    });
  }

  const delivery = await sendPhoneVerificationCode(user, result.code);
  if (!delivery.ok) {
    user.phoneVerification = previousVerificationState;
    return res.status(delivery.status || 500).json({
      message: delivery.message || "Unable to send verification code.",
      phoneVerification: phoneVerificationPublicView(user)
    });
  }

  writeDb(db);
  return res.json({
    message: delivery.message || "Verification code sent.",
    phoneVerification: phoneVerificationPublicView(user),
    otpPreview: PHONE_VERIFICATION_MODE === "simulated" ? delivery.otpPreview || result.code : undefined
  });
});

router.post("/phone-verification/confirm", requireAuth, piiEncryption, phoneVerificationConfirmLimiter, (req, res) => {
  const { code } = req.body || {};
  const db = readDb();
  const user = db.users.find((item) => item.id === req.user.id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const result = verifyPhoneCode(user, code);
  if (!result.ok) {
    if (result.status === 400 || result.status === 429) {
      writeDb(db);
    }
    return res.status(result.status || 400).json({
      message: result.message || "Unable to verify phone code.",
      phoneVerification: phoneVerificationPublicView(user)
    });
  }

  writeDb(db);
  return res.json({
    message: "Phone number verified successfully.",
    phoneVerification: phoneVerificationPublicView(user)
  });
});

router.post("/test-notification", requireAuth, piiEncryption, async (req, res) => {
  const db = readDb();
  const user = db.users.find((item) => item.id === req.user.id);
  if (!user) {
    return res.status(404).json({ message: "User not found" });
  }

  const result = await sendTestNotification(db, user, {
    triggeredBy: "customer-test",
    triggeredFrom: "account-page"
  });
  writeDb(db);
  return res.status(result.status || (result.ok ? 200 : 500)).json({
    message: result.message,
    notification: result.notification || null
  });
});

module.exports = router;