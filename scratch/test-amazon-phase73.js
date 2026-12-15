// Phase 73 - Pre-launch security hardening
// Locks:
//   1. Every API response carries the international browser-security header
//      baseline (frame DENY, nosniff, strict-origin-when-cross-origin referrer,
//      Permissions-Policy) and HSTS only in staging / production.
//   2. Cross-origin callers must appear on a strict allowlist built from
//      electromart.in plus the configured origins; anything else is 403
//      CORS_ORIGIN_DENIED.
//   3. Seller Central sign-in locks the identifier for 30 minutes after 5 failed
//      passwords and always demands a step-up Email / WhatsApp / SMS 2FA code
//      before a session token is minted, with a persistent audit trail.
//   4. Order money is server-computed: client tampering with unit price, line
//      total, subtotal, tax, shipping, discount or total is rejected with
//      400 PRICE_TAMPER_DETECTED, and Express delivery is a server-side ₹99 fee.
//   5. Request bodies are recursively sanitised against stored XSS while
//      passwords, OTPs, tokens and secrets stay byte-exact.
//   6. The go-live checklist documents the Cloudflare WAF and pre-launch gates.
//   7. All new copy exists in the 11 ElectroMart languages, brand-pure.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));

const LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const FORBIDDEN = /\b(amazon|amazons|flipkart|snapdeal|meesho|alibaba|aliexpress|temu|shein|ebay)\b/i;

// ===========================================================================
// 1. HTTP security headers + strict origin allowlist
// ===========================================================================
assert.ok(exists(path.join('backend', 'src', 'middleware', 'securityHeaders.js')), 'backend/src/middleware/securityHeaders.js must exist');
const securityHeadersPath = path.join(root, 'backend', 'src', 'middleware', 'securityHeaders.js');
const securityHeaders = require(securityHeadersPath);

assert.equal(securityHeaders.BASE_SECURITY_HEADERS['X-Frame-Options'], 'DENY');
assert.equal(securityHeaders.BASE_SECURITY_HEADERS['X-Content-Type-Options'], 'nosniff');
assert.equal(securityHeaders.BASE_SECURITY_HEADERS['Referrer-Policy'], 'strict-origin-when-cross-origin');
assert.match(securityHeaders.BASE_SECURITY_HEADERS['Permissions-Policy'], /camera=\(\)/);
assert.match(securityHeaders.BASE_SECURITY_HEADERS['Permissions-Policy'], /microphone=\(\)/);
assert.match(securityHeaders.BASE_SECURITY_HEADERS['Permissions-Policy'], /geolocation=\(\)/);
assert.equal(securityHeaders.BASE_SECURITY_HEADERS['X-Permitted-Cross-Domain-Policies'], 'none');
assert.equal(securityHeaders.BASE_SECURITY_HEADERS['Cross-Origin-Opener-Policy'], 'same-origin');
assert.ok(
  !('Strict-Transport-Security' in securityHeaders.buildSecurityHeaders({ NODE_ENV: 'development' })),
  'HSTS must never be sent on a local development profile'
);
assert.match(
  securityHeaders.buildSecurityHeaders({ NODE_ENV: 'production' })['Strict-Transport-Security'],
  /max-age=31536000/,
  'HSTS must be emitted in production with a one-year max-age'
);
assert.match(securityHeaders.buildSecurityHeaders({ APP_RUNTIME_ENV: 'staging' })['Strict-Transport-Security'], /includeSubDomains/);

const prodAllowlist = securityHeaders.buildStrictOriginAllowlist({ NODE_ENV: 'production' });
assert.ok(prodAllowlist.includes('https://electromart.in'), 'the canonical ElectroMart origin must be allowlisted');
assert.ok(prodAllowlist.includes('https://www.electromart.in'), 'the www ElectroMart origin must be allowlisted');
assert.ok(
  !prodAllowlist.includes('http://127.0.0.1:5500'),
  'production must not allowlist local development origins'
);
const configuredAllowlist = securityHeaders.buildStrictOriginAllowlist({
  NODE_ENV: 'production',
  PUBLIC_STORE_BASE_URL: 'https://shop.electromart.in',
  CORS_ALLOWED_ORIGINS: 'https://seller.electromart.in, https://ops.electromart.in/'
});
assert.ok(configuredAllowlist.includes('https://shop.electromart.in'), 'PUBLIC_STORE_BASE_URL must be allowlisted');
assert.ok(configuredAllowlist.includes('https://seller.electromart.in'), 'CORS_ALLOWED_ORIGINS entries must be allowlisted');
assert.ok(configuredAllowlist.includes('https://ops.electromart.in'), 'CORS_ALLOWED_ORIGINS entries must be normalised to an origin');
const devAllowlist = securityHeaders.buildStrictOriginAllowlist({ NODE_ENV: 'development' });
assert.ok(devAllowlist.includes('http://127.0.0.1:5500'), 'local development origins must be allowlisted outside production');
assert.ok(securityHeaders.isOriginAllowed('https://electromart.in', prodAllowlist));
assert.ok(!securityHeaders.isOriginAllowed('https://evil.example', prodAllowlist));
assert.equal(securityHeaders.toOrigin('https://electromart.in/cart.html?x=1'), 'https://electromart.in');

// The strict origin guard must answer 403 CORS_ORIGIN_DENIED and pass allowed callers.
function fakeResponse() {
  const headers = {};
  return {
    statusCode: 200,
    body: null,
    headers,
    setHeader(name, value) { headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; }
  };
}
const guard = securityHeaders.enforceOriginAllowlist({ NODE_ENV: 'production' });
let guardNext = false;
const blockedRes = fakeResponse();
guard({ headers: { origin: 'https://attacker.example' } }, blockedRes, () => { guardNext = true; });
assert.equal(guardNext, false, 'unknown origins must never reach the next middleware');
assert.equal(blockedRes.statusCode, 403);
assert.equal(blockedRes.body.code, 'CORS_ORIGIN_DENIED');
const allowedRes = fakeResponse();
guardNext = false;
guard({ headers: { origin: 'https://electromart.in' } }, allowedRes, () => { guardNext = true; });
assert.equal(guardNext, true, 'allowlisted origins must continue');
assert.equal(allowedRes.headers['Access-Control-Allow-Origin'], 'https://electromart.in');
const noOriginRes = fakeResponse();
guardNext = false;
guard({ headers: {} }, noOriginRes, () => { guardNext = true; });
assert.equal(guardNext, true, 'same-origin / non-browser requests without Origin must continue');

const serverSource = read(path.join('backend', 'src', 'server.js'));
assert.match(serverSource, /require\("\.\/middleware\/securityHeaders"\)/, 'server.js must mount the security headers middleware');
assert.match(serverSource, /app\.use\(securityHeadersMiddleware\(process\.env\)\);/, 'security headers must be applied to every response');
assert.match(serverSource, /app\.use\(enforceOriginAllowlist\(process\.env\)\);/, 'server.js must enforce the strict origin allowlist');
assert.ok(
  serverSource.indexOf('app.use(enforceOriginAllowlist(') < serverSource.indexOf('app.use(cors('),
  'the strict origin guard must run before the permissive CORS options'
);
assert.match(serverSource, /sanitizeRequestBody/, 'server.js must register the request-body sanitiser');

// ===========================================================================
// 2. Seller Central brute-force lockout + step-up 2FA + audit trail
// ===========================================================================
assert.ok(exists(path.join('backend', 'src', 'lib', 'adminSecurity.js')), 'backend/src/lib/adminSecurity.js must exist');
const adminSecurity = require(path.join(root, 'backend', 'src', 'lib', 'adminSecurity.js'));
assert.equal(adminSecurity.ADMIN_MAX_FAILED_ATTEMPTS, 5);
assert.equal(adminSecurity.ADMIN_LOCKOUT_MS, 30 * 60 * 1000);
assert.equal(adminSecurity.ADMIN_2FA_PURPOSE, 'admin');
assert.ok(adminSecurity.ADMIN_ROLES.has('admin'));

adminSecurity.resetAdminLoginGuard();
const start = 1_700_000_000_000;
for (let attempt = 1; attempt <= 4; attempt += 1) {
  const failure = adminSecurity.registerAdminLoginFailure('admin@electromart.com', { now: start });
  assert.equal(failure.locked, false, `attempt ${attempt} must not lock the account yet`);
}
assert.equal(adminSecurity.getAdminLockStatus('admin@electromart.com', { now: start }).locked, false);
const fifthFailure = adminSecurity.registerAdminLoginFailure('ADMIN@electromart.com', { now: start + 1000 });
assert.equal(fifthFailure.locked, true, 'the fifth failed password must lock the account');
assert.equal(fifthFailure.retryAfterSeconds, 1800);
const lockedStatus = adminSecurity.getAdminLockStatus('admin@electromart.com', { now: start + 2000 });
assert.equal(lockedStatus.locked, true);
assert.equal(lockedStatus.retryAfterSeconds, 1799);
assert.equal(
  adminSecurity.getAdminLockStatus('admin@electromart.com', { now: start + adminSecurity.ADMIN_LOCKOUT_MS + 5000 }).locked,
  false,
  'the lockout must expire after 30 minutes'
);
adminSecurity.resetAdminLoginGuard();

const adminSecuritySource = read(path.join('backend', 'src', 'lib', 'adminSecurity.js'));
assert.match(adminSecuritySource, /requestAdminTwoFactorOtp/, 'adminSecurity must mint step-up 2FA OTPs');
assert.match(adminSecuritySource, /createSecureOtpChallenge/, 'admin 2FA must reuse the Phase 71 secure OTP engine');
assert.match(adminSecuritySource, /verifySecureOtpChallenge/, 'admin 2FA must verify through the secure OTP engine');
assert.match(adminSecuritySource, /securityAuditLog/, 'admin security events must persist to securityAuditLog');
assert.ok(!/password/i.test(adminSecuritySource.split('recordSecurityAuditEvent')[1].split('listSecurityAuditEvents')[0].slice(0, 1200)), 'audit records must never carry a password');

const authRoutesSource = read(path.join('backend', 'src', 'routes', 'authRoutes.js'));
assert.match(authRoutesSource, /router\.post\("\/admin\/login"/, 'auth routes must expose POST /api/auth/admin/login');
assert.match(authRoutesSource, /ADMIN_LOGIN_LOCKED/, 'locked admin accounts must return ADMIN_LOGIN_LOCKED');
assert.match(authRoutesSource, /ADMIN_2FA_REQUIRED/, 'a correct admin password must demand step-up 2FA');
assert.match(authRoutesSource, /ADMIN_2FA_INVALID/, 'wrong 2FA codes must be rejected explicitly');
assert.match(authRoutesSource, /ADMIN_2FA_MISMATCH/, 'a 2FA code minted for another account must be rejected');
assert.match(authRoutesSource, /status\(423\)/, 'locked accounts must answer HTTP 423');
assert.match(authRoutesSource, /status\(428\)/, 'missing 2FA must answer HTTP 428');
assert.match(authRoutesSource, /admin_login_success/, 'successful admin sign-ins must be audited');
assert.match(authRoutesSource, /isAdminRole\(user\.role\)/, 'the admin endpoint must refuse non-admin roles');
assert.ok(
  authRoutesSource.indexOf('verifyAdminTwoFactorOtp') < authRoutesSource.indexOf('twoFactorVerified: true'),
  'a session token may only be issued after 2FA verification'
);

const otpSecuritySource = read(path.join('backend', 'src', 'lib', 'otpSecurity.js'));
assert.match(otpSecuritySource, /"pickup",\s*"admin"\]/, 'the admin 2FA purpose must be registered in the OTP engine');

const authHtml = read('auth.html');
assert.match(authHtml, /id="admin2faPanel"/, 'auth.html must render the Seller Central 2FA panel');
assert.match(authHtml, /id="admin2faChannel"/, 'the 2FA panel must let the admin choose a channel');
assert.match(authHtml, /id="admin2faCode"/, 'the 2FA panel must capture the 6-digit code');
assert.match(authHtml, /data-i18n="p73_admin_2fa_title"/, 'the 2FA panel title must be translatable');
const authJs = read('auth.js');
assert.match(authJs, /submitAdminLogin/, 'auth.js must post to the admin login endpoint');
assert.match(authJs, /"\/auth\/admin\/login"/, 'auth.js must call /auth/admin/login');
assert.match(authJs, /ADMIN_2FA_REQUIRED/, 'auth.js must react to the 2FA challenge');
assert.match(authJs, /authMode === "admin"/, 'auth.js must branch for admin mode');
const authCss = read('auth.css');
assert.match(authCss, /\.admin-2fa-panel/, 'auth.css must style the 2FA panel');
const adminShared = read('admin-shared.js');
assert.match(adminShared, /auth\.html\?mode=admin/, 'Seller Central pages must send anonymous users to the admin sign-in');

// ===========================================================================
// 3. Server-side price integrity + Express delivery fee
// ===========================================================================
assert.ok(exists(path.join('backend', 'src', 'lib', 'priceIntegrity.js')), 'backend/src/lib/priceIntegrity.js must exist');
const priceIntegrity = require(path.join(root, 'backend', 'src', 'lib', 'priceIntegrity.js'));
assert.equal(priceIntegrity.PRICE_TAMPER_CODE, 'PRICE_TAMPER_DETECTED');
assert.equal(priceIntegrity.EXPRESS_DELIVERY_FEE, 99, 'Express delivery must be a server-side ₹99 fee');

const serverPricing = {
  items: [
    { productId: 'p-1', price: 24999, quantity: 1, lineTotal: 24999, gstRate: 0.18 }
  ],
  subtotal: 24999,
  shipping: 118,
  expressFee: 99,
  tax: 4499.82,
  discount: 0,
  total: 29616.82
};
const cleanOrder = priceIntegrity.assertServerPricedOrder({
  body: { items: [{ productId: 'p-1', quantity: 1 }], deliverySpeed: 'express' },
  pricing: serverPricing
});
assert.equal(cleanOrder.ok, true, 'a server-priced order with no client amounts must pass');

const tamperedPrice = priceIntegrity.assertServerPricedOrder({
  body: { items: [{ productId: 'p-1', quantity: 1, price: 1 }], total: 1, deliverySpeed: 'express' },
  pricing: serverPricing
});
assert.equal(tamperedPrice.ok, false);
assert.equal(tamperedPrice.code, 'PRICE_TAMPER_DETECTED');
assert.ok(tamperedPrice.mismatches.some((item) => item.field === 'price'), 'unit price tampering must be reported');
assert.ok(tamperedPrice.mismatches.some((item) => item.field === 'total'), 'total tampering must be reported');

const tamperedDiscount = priceIntegrity.assertServerPricedOrder({
  body: { items: [{ productId: 'p-1', quantity: 1 }], discount: 20000 },
  pricing: serverPricing
});
assert.equal(tamperedDiscount.ok, false, 'a forged discount must be rejected');

const ignoredTender = priceIntegrity.assertServerPricedOrder({
  body: { items: [{ productId: 'p-1', quantity: 1 }], giftCardAmount: 5000, walletAmount: 5000 },
  pricing: serverPricing
});
assert.equal(ignoredTender.ok, true, 'gift-card and wallet tenders are recomputed by the payment engine');

assert.equal(priceIntegrity.resolveDeliverySpeed({ deliverySpeed: 'express' }), 'express');
assert.equal(priceIntegrity.resolveExpressDeliveryFee({ deliverySpeed: 'express' }), 99);
assert.equal(priceIntegrity.resolveExpressDeliveryFee({ deliverySpeed: 'standard' }), 0);
assert.equal(priceIntegrity.resolveExpressDeliveryFee({}), 0, 'legacy payloads must keep the standard fee');

const orderCommerceSource = read(path.join('backend', 'src', 'lib', 'orderCommerce.js'));
assert.match(orderCommerceSource, /expressFee/, 'buildOrderPricing must accept the server-side express fee');
assert.match(orderCommerceSource, /BASE_SHIPPING_CHARGE \+ expressFee/, 'express delivery must add the server fee to shipping');
const orderRoutesSource = read(path.join('backend', 'src', 'routes', 'orderRoutes.js'));
assert.match(orderRoutesSource, /assertServerPricedOrder/, 'POST /api/orders must assert server pricing');
assert.match(orderRoutesSource, /PRICE_TAMPER_DETECTED|priceIntegrity\.code/, 'tampered orders must return the tamper code');
assert.match(orderRoutesSource, /resolveExpressDeliveryFee/, 'the order route must resolve the express fee server-side');
assert.match(orderRoutesSource, /order_price_tamper_rejected/, 'price tampering must be logged');
const checkoutSource = read('checkout.js');
assert.match(checkoutSource, /deliverySpeed/, 'checkout must declare the delivery speed to the server');

// ===========================================================================
// 4. Request-body XSS sanitiser
// ===========================================================================
assert.ok(exists(path.join('backend', 'src', 'middleware', 'sanitize.js')), 'backend/src/middleware/sanitize.js must exist');
const sanitize = require(path.join(root, 'backend', 'src', 'middleware', 'sanitize.js'));

const cleanedReview = sanitize.sanitizeText('<script>alert(1)</script>Great laptop <b>indeed</b>');
assert.ok(!/<script/i.test(cleanedReview), 'script blocks must be removed');
assert.ok(!/<b>/i.test(cleanedReview), 'HTML tags must be stripped');
assert.match(cleanedReview, /Great laptop/);
assert.ok(!/javascript:/i.test(sanitize.sanitizeText('<a href="javascript:alert(1)">click</a>')), 'javascript: payloads must be defused');
assert.ok(!/data:text\/html/i.test(sanitize.sanitizeText('<img src="data:text/html;base64,PHNjcmlwdD4=">')), 'data:text/html payloads must be defused');
assert.ok(!/<iframe/i.test(sanitize.sanitizeText('<iframe src="https://evil.example"></iframe>')), 'iframes must be removed');
assert.ok(!/\u0000/.test(sanitize.sanitizeText('bad\u0000text')), 'NUL bytes must be stripped');

const sanitizedBody = sanitize.sanitizeValue({
  reviewTitle: '<img src=x onerror=alert(1)>Nice',
  password: '<keep>Pa$$w0rd</keep>',
  otpCode: '<123456>',
  token: 'Bearer<abc>',
  address: { line1: '<script>evil()</script>12 MG Road', pincode: '560001' },
  reasons: ['<b>Not needed</b>'],
  quantity: 2
});
assert.ok(!/onerror/i.test(sanitizedBody.reviewTitle), 'event handlers must be stripped');
assert.equal(sanitizedBody.password, '<keep>Pa$$w0rd</keep>', 'passwords must never be rewritten');
assert.equal(sanitizedBody.otpCode, '<123456>', 'OTP codes must never be rewritten');
assert.equal(sanitizedBody.token, 'Bearer<abc>', 'tokens must never be rewritten');
assert.match(sanitizedBody.address.line1, /12 MG Road/);
assert.ok(!/<script/i.test(sanitizedBody.address.line1), 'nested objects must be sanitised');
assert.equal(sanitizedBody.address.pincode, '560001', 'plain numbers must survive');
assert.ok(!/<b>/i.test(sanitizedBody.reasons[0]), 'arrays must be sanitised');
assert.equal(sanitizedBody.quantity, 2, 'numbers must survive untouched');
assert.equal(sanitize.isPreservedField('password'), true);
assert.equal(sanitize.isPreservedField('reviewTitle'), false);

// ===========================================================================
// 5. Go-live checklist documents the pre-launch / Cloudflare WAF gates
// ===========================================================================
const goLive = read('GO_LIVE_CHECKLIST.md');
assert.match(goLive, /Pre-Launch & Cloudflare WAF Security Checklist/, 'GO_LIVE_CHECKLIST.md must document the pre-launch security checklist');
assert.match(goLive, /Full \(strict\)/, 'Cloudflare SSL/TLS mode must be pinned to Full (strict)');
assert.match(goLive, /WAF managed rules/i, 'Cloudflare WAF managed rules must be required');
assert.match(goLive, /PRICE_TAMPER_DETECTED/, 'the checklist must reference price-tamper protection');
assert.match(goLive, /ADMIN_LOGIN_LOCKED/, 'the checklist must reference the admin lockout');
assert.match(goLive, /106\/106/, 'the checklist must record the Phase 73 suite count');

// ===========================================================================
// 6. Brand safety + 11-language i18n
// ===========================================================================
const P73_KEYS = [
  'p73_admin_2fa_title',
  'p73_admin_2fa_copy',
  'p73_admin_2fa_channel',
  'p73_admin_2fa_code_label',
  'p73_admin_2fa_resend'
];

const translations = read('translations.js');
assert.ok(translations.includes('PHASE73_ADMIN_SECURITY_I18N'), 'translations.js must define PHASE73_ADMIN_SECURITY_I18N');

const sandbox = { window: {} };
// eslint-disable-next-line no-new-func
new Function('window', 'localStorage', translations)(
  sandbox.window,
  { getItem: () => null, setItem: () => {} }
);
const dict = sandbox.window.EM_TRANSLATIONS;
assert.ok(dict, 'translations.js must populate window.EM_TRANSLATIONS');
for (const lang of LANGS) {
  assert.ok(dict[lang], `translations.js must define the ${lang} dictionary`);
  for (const key of P73_KEYS) {
    assert.ok(
      typeof dict[lang][key] === 'string' && dict[lang][key].trim().length > 0,
      `Phase 73 key ${key} is missing for "${lang}"`
    );
    assert.ok(!FORBIDDEN.test(dict[lang][key]), `Phase 73 copy must stay pure ElectroMart in "${lang}"`);
  }
}

/**
 * Customer-visible text only: comments, script/style blocks and every markup
 * attribute (legacy `amazon-theme.css` asset names stay internal) are dropped
 * before the third-party marketplace scan.
 */
function visibleText(html) {
  return String(html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ');
}

assert.ok(!FORBIDDEN.test(visibleText(read('auth.html'))), 'auth.html customer-visible text must stay 100% pure ElectroMart');
assert.ok(!FORBIDDEN.test(read('auth.js')), 'auth.js strings must stay 100% pure ElectroMart');
for (const file of [
  path.join('backend', 'src', 'middleware', 'securityHeaders.js'),
  path.join('backend', 'src', 'middleware', 'sanitize.js'),
  path.join('backend', 'src', 'lib', 'adminSecurity.js'),
  path.join('backend', 'src', 'lib', 'priceIntegrity.js')
]) {
  assert.ok(!FORBIDDEN.test(read(file)), `${file} must stay 100% pure ElectroMart`);
}

console.log('Phase 73 pre-launch security hardening: all checks passed.');
