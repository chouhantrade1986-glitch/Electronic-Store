/* ==========================================================================
   ElectroMart — browser-side safe redirect validator (Phase 80)
   --------------------------------------------------------------------------
   Mirrors backend/src/lib/safeRedirect.js. Login, registration and social-auth
   pages call `ElectroMartSafeRedirect.sanitize(...)` before navigating so a
   crafted `?redirect=` / `?next=` value cannot send a shopper to an external
   phishing page:

     safe:    /products.html, index.html, checkout.html?step=payment
     blocked: https://evil.example, //evil.example, /\evil.example,
              %2F%2Fevil.example, javascript:alert(1), data:text/html,…

   Exposed as `window.ElectroMartSafeRedirect` and as a CommonJS export so the
   same contract is unit-testable under Node.
   ========================================================================== */
(function attachSafeRedirect(globalScope) {
  "use strict";

  var DEFAULT_REDIRECT = "index.html";
  var MAX_REDIRECT_LENGTH = 512;
  var SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:/i;
  var CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/;

  function decodeOnce(value) {
    try {
      return decodeURIComponent(value);
    } catch (error) {
      return null;
    }
  }

  function isSafeCandidate(candidate) {
    var value = String(candidate || "");
    if (!value) return false;
    if (value.length > MAX_REDIRECT_LENGTH) return false;
    if (value.indexOf("//") === 0) return false;
    if (value.indexOf("\\") !== -1) return false;
    if (CONTROL_CHARACTERS.test(value)) return false;
    if (SCHEME_PATTERN.test(value)) return false;
    return true;
  }

  function isSafeRedirectTarget(target) {
    var raw = String(target === null || target === undefined ? "" : target).trim();
    if (!raw) return false;
    if (!isSafeCandidate(raw)) return false;
    var decoded = decodeOnce(raw);
    if (decoded === null) return false;
    return isSafeCandidate(decoded.trim());
  }

  function sanitizeRedirectTarget(target, fallback) {
    var defaultTarget = fallback === undefined ? DEFAULT_REDIRECT : fallback;
    return isSafeRedirectTarget(target) ? String(target).trim() : defaultTarget;
  }

  var api = {
    DEFAULT_REDIRECT: DEFAULT_REDIRECT,
    MAX_REDIRECT_LENGTH: MAX_REDIRECT_LENGTH,
    isSafeRedirectTarget: isSafeRedirectTarget,
    sanitizeRedirectTarget: sanitizeRedirectTarget
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  if (globalScope) {
    globalScope.ElectroMartSafeRedirect = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
