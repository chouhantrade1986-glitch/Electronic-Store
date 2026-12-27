const jwt = require("jsonwebtoken");

const DISALLOWED_JWT_SECRETS = new Set([
  "",
  "dev-secret-change-me",
  "replace-with-strong-secret",
  "changeme"
]);

const PLACEHOLDER_SECRET_TOKENS = [
  "changeme",
  "example",
  "paste_",
  "placeholder",
  "replace-me",
  "replace-with-strong-secret",
  "your_",
  "your-"
];

function looksLikePlaceholderSecret(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (!normalized) {
    return true;
  }
  return PLACEHOLDER_SECRET_TOKENS.some((token) => normalized.includes(token));
}

function resolveJwtSecret(env = process.env) {
  const secret = String(env.JWT_SECRET || "").trim();
  if (DISALLOWED_JWT_SECRETS.has(secret) || looksLikePlaceholderSecret(secret)) {
    const error = new Error("JWT_SECRET is required and must not use a default placeholder value.");
    error.code = "JWT_SECRET_REQUIRED";
    throw error;
  }
  return secret;
}

function assertJwtSecretConfigured(env = process.env) {
  return resolveJwtSecret(env);
}

function signToken(user, options = {}) {
  const payload = {
    sub: user.id,
    role: user.role,
    email: user.email,
    sessionVersion: Number.isFinite(Number(user && user.sessionVersion)) ? Math.max(1, Math.floor(Number(user.sessionVersion))) : 1
  };
  // Phase 82: Seller Central issues its session only after the step-up OTP, so
  // the token records that proof and privileged routes can demand it.
  if (user && user.role === "admin" && options && options.adminTwoFactorVerified === true) {
    payload.adminMfa = true;
    payload.adminMfaAt = String(options.adminTwoFactorVerifiedAt || new Date().toISOString());
  }
  return jwt.sign(payload, resolveJwtSecret(), { expiresIn: "7d" });
}

function verifyToken(token) {
  return jwt.verify(token, resolveJwtSecret());
}

module.exports = {
  assertJwtSecretConfigured,
  resolveJwtSecret,
  signToken,
  verifyToken
};
