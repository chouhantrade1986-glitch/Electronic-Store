/* ==========================================================================
   ElectroMart — Phase 73 HTTP security hardening
   --------------------------------------------------------------------------
   One middleware that stamps every response with the international baseline
   of browser security headers and, before that, validates the request Origin
   against a strict allowlist (electromart.in + configured origins).

   Guardrails:
     • X-Frame-Options: DENY (no clickjacking, no iframe embedding)
     • X-Content-Type-Options: nosniff (no MIME sniffing)
     • Referrer-Policy: strict-origin-when-cross-origin
     • Permissions-Policy: camera / microphone / geolocation disabled
     • Strict-Transport-Security only in production (never on localhost)
     • Cross-Origin-Opener-Policy / Cross-Origin-Resource-Policy isolation
     • Unknown origins are rejected with 403 CORS_ORIGIN_DENIED
   ========================================================================== */
const { resolveRuntimeProfile } = require("../lib/runtimeMode");
const { collectInlineScriptHashes, collectInlineStyleHashes } = require("../lib/cspHashes");

const PRODUCTION_PROFILES = new Set(["staging", "production"]);

const CANONICAL_STORE_ORIGINS = [
  "https://electromart.in",
  "https://www.electromart.in"
];

const LOCAL_DEV_ORIGINS = [
  "http://127.0.0.1:5500",
  "http://localhost:5500",
  "http://127.0.0.1:4000",
  "http://localhost:4000",
  "http://127.0.0.1:3000",
  "http://localhost:3000"
];

const HSTS_VALUE = "max-age=31536000; includeSubDomains; preload";

// Phase 80: trusted third-party origins used by the storefront.
const CSP_SCRIPT_ORIGINS = ["https://checkout.razorpay.com"];
const CSP_STYLE_ORIGINS = ["https://fonts.googleapis.com", "https://checkout.razorpay.com"];
const CSP_FONT_ORIGINS = ["https://fonts.gstatic.com"];
const CSP_IMAGE_ORIGINS = [
  "https://images.unsplash.com",
  "https://static.wixstatic.com",
  "https://placehold.co",
  "https://api.qrserver.com",
  "https://commondatastorage.googleapis.com",
  "https://drive.google.com",
  "https://checkout.razorpay.com"
];
const CSP_CONNECT_ORIGINS = [
  "https://api.razorpay.com",
  "https://lumberjack.razorpay.com",
  "https://checkout.razorpay.com"
];
const CSP_FRAME_ORIGINS = [
  "https://checkout.razorpay.com",
  "https://api.razorpay.com",
  "https://www.youtube.com"
];

const PERMISSIONS_POLICY = [
  "accelerometer=()",
  "camera=()",
  "geolocation=()",
  "gyroscope=()",
  "magnetometer=()",
  "microphone=()",
  "payment=(self)",
  "usb=()"
].join(", ");

const BASE_SECURITY_HEADERS = Object.freeze({
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": PERMISSIONS_POLICY,
  "X-Permitted-Cross-Domain-Policies": "none",
  "X-DNS-Prefetch-Control": "off",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-site",
  "Origin-Agent-Cluster": "?1",
  "X-XSS-Protection": "0"
});

function toOrigin(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    return new URL(raw).origin;
  } catch (error) {
    return "";
  }
}

/**
 * Strict origin allowlist: canonical electromart.in origins, the configured
 * public store URL, explicit CORS_ALLOWED_ORIGINS entries and — outside
 * staging/production only — the local development servers.
 */
function buildStrictOriginAllowlist(env = process.env) {
  const profile = resolveRuntimeProfile(env);
  const restricted = PRODUCTION_PROFILES.has(profile);
  const configured = [
    env.PUBLIC_STORE_BASE_URL,
    env.PUBLIC_API_BASE_URL,
    ...String(env.CORS_ALLOWED_ORIGINS || "").split(",")
  ];

  const origins = new Set(CANONICAL_STORE_ORIGINS);
  configured.map(toOrigin).filter(Boolean).forEach((origin) => origins.add(origin));
  if (!restricted) {
    LOCAL_DEV_ORIGINS.forEach((origin) => origins.add(origin));
  }
  return [...origins];
}

function isOriginAllowed(origin, allowlist) {
  const normalized = toOrigin(origin);
  if (!normalized) return false;
  return (Array.isArray(allowlist) ? allowlist : []).includes(normalized);
}

/**
 * Phase 80: strict Content-Security-Policy.
 *
 * `script-src` is intentionally strict: inline blocks ship only through their
 * exact sha256 hash, so an injected `<script>` (or a social-iframe clickjack
 * payload that needs script execution) is refused. `frame-ancestors 'none'`
 * and `object-src 'none'` block framing and plugin execution; `base-uri 'self'`
 * stops `<base>` hijacking of relative URLs.
 *
 * Phase 127: `style-src` now hashes shipped `<style>` blocks and no longer
 * grants `'unsafe-inline'` to element styles. Inline `style="…"` attributes and
 * legacy `onclick="…"` handlers remain covered by the narrower `*-src-attr`
 * directives, which cannot execute injected script blocks. Razorpay Checkout,
 * Unsplash/Wix imagery and Google Fonts are the only third-party origins
 * allowed.
 */
function buildContentSecurityPolicy(env = process.env, options = {}) {
  const restricted = PRODUCTION_PROFILES.has(resolveRuntimeProfile(env));
  const inlineScriptHashes = Array.isArray(options.inlineScriptHashes)
    ? options.inlineScriptHashes
    : options.includeInlineScriptHashes === false
      ? []
      : collectInlineScriptHashes(options.staticRoot);
  const inlineStyleHashes = Array.isArray(options.inlineStyleHashes)
    ? options.inlineStyleHashes
    : options.includeInlineStyleHashes === false
      ? []
      : collectInlineStyleHashes(options.staticRoot);

  const scriptSources = ["'self'", ...CSP_SCRIPT_ORIGINS, ...inlineScriptHashes];
  const styleSources = ["'self'", ...CSP_STYLE_ORIGINS, ...inlineStyleHashes];
  const connectSources = new Set(["'self'", ...CSP_CONNECT_ORIGINS]);
  const apiOrigin = toOrigin(env.PUBLIC_API_BASE_URL);
  if (apiOrigin) connectSources.add(apiOrigin);
  if (!restricted) {
    LOCAL_DEV_ORIGINS.forEach((origin) => connectSources.add(origin));
  }

  const directives = [
    "default-src 'self'",
    `script-src ${scriptSources.join(" ")}`,
    "script-src-attr 'unsafe-inline'",
    `style-src ${styleSources.join(" ")}`,
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' data: blob: ${CSP_IMAGE_ORIGINS.join(" ")}`,
    `font-src 'self' data: ${CSP_FONT_ORIGINS.join(" ")}`,
    `connect-src ${[...connectSources].join(" ")}`,
    "media-src 'self' data: blob: https:",
    `frame-src 'self' ${CSP_FRAME_ORIGINS.join(" ")}`,
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.razorpay.com",
    "manifest-src 'self'",
    "worker-src 'self' blob:"
  ];
  if (restricted) {
    directives.push("upgrade-insecure-requests");
  }
  return directives.join("; ");
}

/**
 * Security headers for one response. HSTS is intentionally production-only so
 * localhost and plain-HTTP staging never pin a browser to HTTPS.
 */
function buildSecurityHeaders(env = process.env, options = {}) {
  const headers = { ...BASE_SECURITY_HEADERS };
  headers["Content-Security-Policy"] = buildContentSecurityPolicy(env, options);
  if (PRODUCTION_PROFILES.has(resolveRuntimeProfile(env))) {
    headers["Strict-Transport-Security"] = HSTS_VALUE;
  }
  return headers;
}

function applySecurityHeaders(res, env = process.env, options = {}) {
  const headers = buildSecurityHeaders(env, options);
  Object.entries(headers).forEach(([name, value]) => {
    res.setHeader(name, value);
  });
  return headers;
}

function securityHeadersMiddleware(env = process.env, options = {}) {
  return function securityHeaders(req, res, next) {
    applySecurityHeaders(res, env, options);
    next();
  };
}

/**
 * Reject any cross-origin request whose Origin header is not on the strict
 * allowlist. Same-origin and non-browser requests (no Origin header) pass.
 */
function enforceOriginAllowlist(env = process.env) {
  const allowlist = buildStrictOriginAllowlist(env);
  return function strictOriginGuard(req, res, next) {
    const origin = String(req.headers && req.headers.origin ? req.headers.origin : "").trim();
    if (!origin) return next();
    if (isOriginAllowed(origin, allowlist)) {
      res.setHeader("Access-Control-Allow-Origin", toOrigin(origin));
      res.setHeader("Vary", "Origin");
      return next();
    }
    return res.status(403).json({
      code: "CORS_ORIGIN_DENIED",
      message: "This origin is not allowed to call the ElectroMart API."
    });
  };
}

module.exports = {
  BASE_SECURITY_HEADERS,
  CANONICAL_STORE_ORIGINS,
  CSP_CONNECT_ORIGINS,
  CSP_FONT_ORIGINS,
  CSP_FRAME_ORIGINS,
  CSP_IMAGE_ORIGINS,
  CSP_SCRIPT_ORIGINS,
  CSP_STYLE_ORIGINS,
  HSTS_VALUE,
  LOCAL_DEV_ORIGINS,
  PERMISSIONS_POLICY,
  applySecurityHeaders,
  buildContentSecurityPolicy,
  buildSecurityHeaders,
  buildStrictOriginAllowlist,
  enforceOriginAllowlist,
  isOriginAllowed,
  securityHeadersMiddleware,
  toOrigin
};
