/* ==========================================================================
   ElectroMart — safe redirect validation (Phase 80)
   --------------------------------------------------------------------------
   Login, social-auth and marketing links accept a `redirect` / `next` query
   parameter. Without validation an attacker can turn
   `auth.html?redirect=/…` into an open redirect and bounce a freshly signed-in
   shopper to a phishing clone of the store.

   This module only ever returns a *relative* ElectroMart path:

     /products.html                 -> allowed
     product-detail.html?id=em-1    -> allowed
     /checkout.html?step=payment    -> allowed
     https://evil.example           -> rejected (absolute URL)
     //evil.example                 -> rejected (protocol-relative URL)
     /\evil.example                 -> rejected (backslash trick)
     %2F%2Fevil.example             -> rejected (percent-encoded protocol-relative)
     javascript:alert(1)            -> rejected (script scheme)
     data:text/html,<script>…       -> rejected (data scheme)

   The same contract is mirrored in the browser by `safe-redirect.js` so the
   client never navigates somewhere the server would not.
   ========================================================================== */
"use strict";

const DEFAULT_REDIRECT = "/";
const MAX_REDIRECT_LENGTH = 512;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;
const SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/i;

function decodeOnce(value) {
  try {
    return decodeURIComponent(value);
  } catch (error) {
    return null;
  }
}

function isSafeRedirectCandidate(candidate) {
  const value = String(candidate || "");
  if (!value) return false;
  if (value.length > MAX_REDIRECT_LENGTH) return false;
  if (value.startsWith("//")) return false;
  if (value.includes("\\")) return false;
  if (CONTROL_CHARACTERS.test(value)) return false;
  if (SCHEME_PATTERN.test(value)) return false;
  return true;
}

/**
 * True only for relative, same-site redirect targets. Absolute URLs,
 * protocol-relative URLs, script/data schemes, backslash tricks and encoded
 * variants of all of the above are rejected.
 */
function isSafeRedirectTarget(target) {
  const raw = String(target === null || target === undefined ? "" : target).trim();
  if (!raw) return false;
  if (!isSafeRedirectCandidate(raw)) return false;
  const decoded = decodeOnce(raw);
  if (decoded === null) return false;
  // Re-validate after one decode so `%2F%2Fevil.example` and `javascript%3A…`
  // cannot slip through.
  return isSafeRedirectCandidate(decoded.trim());
}

/**
 * Returns the target when it is safe, otherwise the fallback (default `/`).
 */
function sanitizeRedirectTarget(target, fallback = DEFAULT_REDIRECT) {
  return isSafeRedirectTarget(target) ? String(target).trim() : fallback;
}

/**
 * Resolves a validated relative path against a trusted base URL. Used by
 * server-side handlers that must hand the browser a fully-qualified, same-site
 * location.
 */
function buildSafeRedirectUrl(baseUrl, target, fallback = DEFAULT_REDIRECT) {
  const safeTarget = sanitizeRedirectTarget(target, fallback);
  let origin = "";
  try {
    origin = new URL(String(baseUrl || "")).origin;
  } catch (error) {
    origin = "";
  }
  if (!origin) {
    return safeTarget;
  }
  try {
    const resolved = new URL(safeTarget, `${origin}/`);
    return resolved.origin === origin ? resolved.toString() : `${origin}/`;
  } catch (error) {
    return `${origin}/`;
  }
}

module.exports = {
  DEFAULT_REDIRECT,
  MAX_REDIRECT_LENGTH,
  buildSafeRedirectUrl,
  isSafeRedirectTarget,
  sanitizeRedirectTarget
};
