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
 * Security headers for one response. HSTS is intentionally production-only so
 * localhost and plain-HTTP staging never pin a browser to HTTPS.
 */
function buildSecurityHeaders(env = process.env) {
  const headers = { ...BASE_SECURITY_HEADERS };
  if (PRODUCTION_PROFILES.has(resolveRuntimeProfile(env))) {
    headers["Strict-Transport-Security"] = HSTS_VALUE;
  }
  return headers;
}

function applySecurityHeaders(res, env = process.env) {
  const headers = buildSecurityHeaders(env);
  Object.entries(headers).forEach(([name, value]) => {
    res.setHeader(name, value);
  });
  return headers;
}

function securityHeadersMiddleware(env = process.env) {
  return function securityHeaders(req, res, next) {
    applySecurityHeaders(res, env);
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
  HSTS_VALUE,
  LOCAL_DEV_ORIGINS,
  PERMISSIONS_POLICY,
  applySecurityHeaders,
  buildSecurityHeaders,
  buildStrictOriginAllowlist,
  enforceOriginAllowlist,
  isOriginAllowed,
  securityHeadersMiddleware,
  toOrigin
};
