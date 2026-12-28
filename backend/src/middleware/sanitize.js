/* ==========================================================================
   ElectroMart — Phase 73 recursive XSS / HTML sanitisation
   --------------------------------------------------------------------------
   User submitted text (reviews, Q&A, addresses, cancellation and return
   reasons, gift messages, corporate notes) is sanitised before any route
   handler can persist it. Secrets never pass through the stripper so
   passwords, OTP codes, tokens, signatures and API keys stay byte-exact.

   Rules:
     • <script>, <style>, <iframe>, <object>, <embed> blocks removed with content
     • every remaining HTML tag stripped
     • javascript:, vbscript: and data:text/html: payloads defused
     • NUL / control characters removed (newlines and tabs preserved)
     • recursive across nested objects and arrays, depth limited
   ========================================================================== */

const MAX_SANITIZE_DEPTH = 12;
const MAX_TEXT_LENGTH = 20000;
// Offline admin product uploads persist compressed raster images as base64
// data URLs. Only allow the three safe raster formats used by the uploader
// and never let HTML/SVG payloads through this exemption.
const SAFE_RASTER_DATA_URL_PATTERN = /^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i;
const MAX_RASTER_DATA_URL_LENGTH = 15 * 1024 * 1024;

const BLOCK_ELEMENT_PATTERN = /<\s*(script|style|iframe|object|embed|template|noscript)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi;
const DANGLING_BLOCK_PATTERN = /<\s*\/?\s*(script|style|iframe|object|embed|template|noscript)\b[^>]*>/gi;
const ANY_TAG_PATTERN = /<\/?[a-z][^>]*>/gi;
const SCRIPT_PROTOCOL_PATTERN = /(?:javascript|vbscript)\s*:/gi;
const DANGEROUS_DATA_PATTERN = /data\s*:\s*(?:text\/html|application\/xhtml\+xml|image\/svg\+xml)/gi;
const EVENT_HANDLER_PATTERN = /\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi;
const CONTROL_CHAR_PATTERN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

/**
 * Field names that must never be rewritten — a password or OTP is compared
 * byte-for-byte by bcrypt / SHA-256 and any stripping would break sign-in.
 */
const PRESERVED_FIELD_PATTERN = /^(password|confirm_?password|current_?password|new_?password|password_?hash|old_?password|otp|otp_?code|otp_?challenge_?id|challenge_?id|code_?hash|token|access_?token|refresh_?token|id_?token|auth_?token|authorization|jwt|secret|client_?secret|api_?key|apikey|private_?key|signature|razorpay_?signature|razorpay_?payment_?id|idempotency_?key|cvv|card_?number|nonce)$/i;

function isPreservedField(key) {
  return PRESERVED_FIELD_PATTERN.test(String(key || "").trim());
}

function isSafeRasterDataUrl(value) {
  if (typeof value !== "string") return false;
  if (!value || value.length > MAX_RASTER_DATA_URL_LENGTH) return false;
  return SAFE_RASTER_DATA_URL_PATTERN.test(value);
}

function sanitizeText(value) {
  if (typeof value !== "string") return value;
  let output = value;
  if (!output) return output;
  if (isSafeRasterDataUrl(output)) return output;

  output = output.replace(CONTROL_CHAR_PATTERN, "");
  output = output.replace(BLOCK_ELEMENT_PATTERN, " ");
  output = output.replace(DANGLING_BLOCK_PATTERN, " ");
  output = output.replace(ANY_TAG_PATTERN, " ");
  output = output.replace(EVENT_HANDLER_PATTERN, " ");
  output = output.replace(SCRIPT_PROTOCOL_PATTERN, "blocked:");
  output = output.replace(DANGEROUS_DATA_PATTERN, "blocked:");
  output = output.replace(/[ \t]{2,}/g, " ");

  if (output.length > MAX_TEXT_LENGTH) {
    output = output.slice(0, MAX_TEXT_LENGTH);
  }
  return output;
}

function sanitizeObject(value, depth = 0) {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return sanitizeText(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  // Fail closed beyond the supported nesting depth: returning the raw subtree
  // here would let a deeply nested payload bypass HTML stripping entirely.
  if (depth >= MAX_SANITIZE_DEPTH) return null;

  if (Array.isArray(value)) {
    return value.map((item) => sanitizeObject(item, depth + 1));
  }

  if (typeof value === "object") {
    const output = {};
    Object.entries(value).forEach(([key, item]) => {
      output[key] = isPreservedField(key) ? item : sanitizeObject(item, depth + 1);
    });
    return output;
  }

  return value;
}

function sanitizeRequestBody(req, res, next) {
  if (req && req.body && typeof req.body === "object") {
    req.body = sanitizeObject(req.body);
  }
  next();
}

function sanitizeValue(value) {
  return sanitizeObject(value);
}

module.exports = {
  MAX_SANITIZE_DEPTH,
  MAX_TEXT_LENGTH,
  MAX_RASTER_DATA_URL_LENGTH,
  SAFE_RASTER_DATA_URL_PATTERN,
  PRESERVED_FIELD_PATTERN,
  isPreservedField,
  isSafeRasterDataUrl,
  sanitizeObject,
  sanitizeRequestBody,
  sanitizeText,
  sanitizeValue
};
