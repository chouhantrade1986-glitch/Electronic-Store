// Phase 71 / 72 - International WhatsApp OTP, OAuth/GDPR social compliance,
// Smart Trust Score, order / cancel / return step-up OTPs and showroom or
// warehouse pickup & return rules.
// Locks:
//   1. A single secure OTP engine hashes codes (SHA-256), expires in 5 minutes,
//      enforces a 30-second resend cooldown, 3 requests per 10 minutes and a
//      15-minute lockout after 3 incorrect attempts, for email, SMS and WhatsApp.
//   2. Authentication OTPs reuse the same engine and accept WhatsApp as a
//      first-class global channel.
//   3. Social sign-in enforces OAuth 2.0 state + nonce, an explicit GDPR /
//      international data-processing consent and a phone step-up OTP before a
//      new social account is created.
//   4. The Smart Trust Score (0-100) rewards clean prepaid deliveries, penalises
//      abusive COD cancellations and disables COD below 40 or after more than 3
//      rapid COD cancellations, while trusted prepaid keeps 1-Click checkout.
//   5. Orders, cancellations and returns are gated by purpose-scoped OTPs, and
//      cancellations always carry a mandatory reason that is logged.
//   6. Showroom / warehouse pickup adds a 6-digit Store Pickup OTP, a 48-hour
//      hold, original Govt photo ID for >= ₹10,000 orders and invoice-locked
//      serial / IMEI, with warehouse QC, duplicate-claim rejection, 5-10%
//      restocking fees and source-account-only refunds.
//   7. Every new copy exists in all 11 languages with pure ElectroMart branding.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));

const LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const FORBIDDEN = /\b(amazon|amazons|flipkart|snapdeal|meesho)\b/i;

// ===========================================================================
// 1. Secure OTP engine
// ===========================================================================
assert.ok(exists(path.join('backend', 'src', 'lib', 'otpSecurity.js')), 'backend/src/lib/otpSecurity.js must exist');
const otpSecurityPath = path.join(root, 'backend', 'src', 'lib', 'otpSecurity.js');
const otpSecurity = read(path.relative(root, otpSecurityPath));

assert.match(otpSecurity, /createHash\("sha256"\)/, 'OTP digests must use SHA-256');
assert.match(otpSecurity, /OTP_TTL_MS\s*=\s*Math\.max\([^;]*5\s*\*\s*60\s*\*\s*1000/, 'OTP TTL must default to 5 minutes');
assert.match(otpSecurity, /OTP_RESEND_COOLDOWN_MS\s*=\s*Math\.max\([^;]*30\s*\*\s*1000/, 'OTP resend cooldown must default to 30 seconds');
assert.match(otpSecurity, /OTP_MAX_REQUESTS_PER_WINDOW\s*=\s*Math\.max\([^;]*\|\|\s*3\)/, 'OTP requests must cap at 3 per window');
assert.match(otpSecurity, /OTP_REQUEST_WINDOW_MS\s*=\s*Math\.max\([^;]*10\s*\*\s*60\s*\*\s*1000/, 'OTP request window must be 10 minutes');
assert.match(otpSecurity, /OTP_MAX_VERIFY_ATTEMPTS\s*=\s*Math\.max\([^;]*\|\|\s*3\)/, 'OTP must lock after 3 incorrect attempts');
assert.match(otpSecurity, /OTP_LOCKOUT_MS\s*=\s*Math\.max\([^;]*15\s*\*\s*60\s*\*\s*1000/, 'OTP lockout must be 15 minutes');
assert.match(otpSecurity, /OTP_CHANNELS\s*=\s*\["email",\s*"sms",\s*"whatsapp"\]/, 'WhatsApp must be a first-class OTP channel');
assert.match(otpSecurity, /destinationMasked/, 'OTP challenges must expose a masked destination');
assert.match(otpSecurity, /normalizeChallenge\([\s\S]*?delete updated\.previewCode/, 'verified challenges must drop the demo preview code');
assert.ok(!/code:\s*code\b/.test(otpSecurity), 'plaintext OTP codes must never be persisted');

const otpModule = require(otpSecurityPath);
assert.equal(otpModule.OTP_TTL_MS, 5 * 60 * 1000);
assert.equal(otpModule.OTP_RESEND_COOLDOWN_MS, 30 * 1000);
assert.equal(otpModule.OTP_MAX_VERIFY_ATTEMPTS, 3);
assert.equal(otpModule.OTP_LOCKOUT_MS, 15 * 60 * 1000);
assert.deepEqual(otpModule.OTP_CHANNELS, ['email', 'sms', 'whatsapp']);
assert.equal(otpModule.OTP_MAX_REQUESTS_PER_WINDOW, 3);

// ===========================================================================
// 2. Authentication OTP façade (WhatsApp + same guardrails)
// ===========================================================================
const authOtp = read(path.join('backend', 'src', 'lib', 'authOtp.js'));
assert.match(authOtp, /require\("\.\/otpSecurity"\)/, 'authOtp.js must reuse the secure OTP engine');
assert.match(authOtp, /AUTH_OTP_TTL_MS[^;]*5\s*\*\s*60\s*\*\s*1000/, 'auth OTP TTL must be 5 minutes');
assert.match(authOtp, /AUTH_OTP_REQUEST_COOLDOWN_MS[^;]*30\s*\*\s*1000/, 'auth OTP resend cooldown must be 30 seconds');
assert.match(authOtp, /AUTH_OTP_MAX_VERIFY_ATTEMPTS[^;]*\|\|\s*3\)/, 'auth OTP must lock after 3 attempts');
assert.ok(!/code:\s*String\(source\.code/.test(authOtp), 'auth OTP must not persist plaintext codes');

// ===========================================================================
// 3. Social sign-in hardening
// ===========================================================================
const authRoutes = read(path.join('backend', 'src', 'routes', 'authRoutes.js'));
assert.match(authRoutes, /router\.get\("\/social\/authorize"/, 'auth routes must expose the OAuth authorize handshake');
assert.match(authRoutes, /randomUUID\(\)\.replace\(\/-\/g,\s*""\)/, 'state and nonce must be cryptographically random');
assert.match(authRoutes, /function consumeSocialOauthState/, 'OAuth state must be verified server-side');
assert.match(authRoutes, /nonce verification failed/i, 'OAuth nonce mismatch must be rejected');
assert.match(authRoutes, /already been used/i, 'OAuth state must be single-use');
assert.match(authRoutes, /GDPR_CONSENT_REQUIRED/, 'social sign-in must demand explicit GDPR consent');
assert.match(authRoutes, /SOCIAL_PHONE_OTP_REQUIRED/, 'new social accounts must complete a phone step-up OTP');
assert.match(authRoutes, /router\.post\("\/social\/otp"/, 'a dedicated social OTP endpoint must exist');
assert.match(authRoutes, /socialConsent/, 'social accounts must record the consent version');

const authSocial = read('auth-social.js');
assert.match(authSocial, /\/api\/auth\/social\/authorize/, 'auth-social.js must request the OAuth handshake');
assert.match(authSocial, /gdprConsent/, 'auth-social.js must send GDPR consent');
assert.match(authSocial, /state:\s*handshake/, 'auth-social.js must send the OAuth state');
assert.match(authSocial, /nonce:\s*handshake/, 'auth-social.js must send the OAuth nonce');
assert.match(authSocial, /p71_gdpr_consent_notice/, 'auth-social.js must render the translated consent notice');
assert.match(authSocial, /requestSocialPhoneOtp/, 'auth-social.js must support the WhatsApp / SMS step-up');
assert.ok(!FORBIDDEN.test(authSocial), 'auth-social.js must stay 100% pure ElectroMart');

// ===========================================================================
// 4. Smart Trust Score
// ===========================================================================
const trustScorePath = path.join(root, 'backend', 'src', 'lib', 'trustScore.js');
assert.ok(exists(path.relative(root, trustScorePath)), 'backend/src/lib/trustScore.js must exist');
const trustScore = read(path.relative(root, trustScorePath));
assert.match(trustScore, /COD_TRUST_THRESHOLD\s*=\s*40/, 'COD must be disabled below a trust score of 40');
assert.match(trustScore, /RAPID_COD_CANCELLATION_LIMIT\s*=\s*3/, 'COD must be disabled after more than 3 rapid cancellations');
assert.match(trustScore, /HIGH_VALUE_THRESHOLD\s*=\s*10000/, 'high-value step-up threshold must be ₹10,000');
assert.match(trustScore, /score \+= 5/, 'clean deliveries must add +5');
assert.match(trustScore, /score -= 15/, 'abusive COD cancellations and excessive returns must subtract 15');
assert.match(trustScore, /oneClickEligible/, 'trusted prepaid customers must keep 1-Click checkout');

const trustModule = require(trustScorePath);
assert.equal(trustModule.COD_TRUST_THRESHOLD, 40);
assert.equal(trustModule.HIGH_VALUE_THRESHOLD, 10000);
assert.equal(trustModule.RAPID_COD_CANCELLATION_LIMIT, 3);

// ===========================================================================
// 5. Order, cancel and return OTP gates
// ===========================================================================
const orderOtp = read(path.join('backend', 'src', 'lib', 'orderOtp.js'));
assert.match(orderOtp, /ORDER_OTP_COLLECTION\s*=\s*"orderOtpChallenges"/, 'order OTPs must live in orderOtpChallenges');
assert.match(orderOtp, /TRANSACTION_OTP_PURPOSES\s*=\s*\["order",\s*"cancel",\s*"return",\s*"pickup"\]/, 'order, cancel, return and pickup purposes must exist');
assert.match(orderOtp, /recordTransactionOtpAttempt/, 'OTP attempts must be audited');

const orderRoutes = read(path.join('backend', 'src', 'routes', 'orderRoutes.js'));
assert.match(orderRoutes, /router\.post\("\/otp\/request"/, 'POST /api/orders/otp/request must exist');
assert.match(orderRoutes, /ORDER_OTP_REQUIRED/, 'orders must demand a step-up OTP when required');
assert.match(orderRoutes, /COD_NOT_AVAILABLE/, 'COD must be blocked for low-trust accounts');
assert.match(orderRoutes, /router\.post\("\/:id\/cancel\/otp"/, 'POST /api/orders/:id/cancel/otp must exist');
assert.match(orderRoutes, /CANCELLATION_REASON_REQUIRED/, 'cancellations must require a reason');
assert.match(orderRoutes, /CANCEL_OTP_REQUIRED/, 'post-dispatch cancellations must require an OTP');
assert.match(orderRoutes, /orderCancellationLog/, 'cancellation attempts must be logged');
assert.match(orderRoutes, /router\.post\("\/:id\/return\/otp"/, 'POST /api/orders/:id/return/otp must exist');
assert.match(orderRoutes, /evaluateReturnRequest/, 'returns must run the pickup/return rules');
assert.match(orderRoutes, /orderCancellationLog\.unshift\(\{[\s\S]{0,300}?reason:\s*cancellationReason/, 'the cancellation log must store the reason');
assert.match(orderRoutes, /refundMethod:\s*"source-account"/, 'cancellation refunds must go to the source account');

// ===========================================================================
// 6. Showroom / warehouse pickup and return rules
// ===========================================================================
const pickupRulesPath = path.join(root, 'backend', 'src', 'lib', 'pickupRules.js');
assert.ok(exists(path.relative(root, pickupRulesPath)), 'backend/src/lib/pickupRules.js must exist');
const pickupRules = read(path.relative(root, pickupRulesPath));
assert.match(pickupRules, /PICKUP_HOLD_HOURS\s*=\s*48/, 'pickup holds must last 48 hours');
assert.match(pickupRules, /HIGH_VALUE_ID_THRESHOLD\s*=\s*10000/, 'Govt ID must be required from ₹10,000');
assert.match(pickupRules, /RESTOCKING_FEE_MIN_RATE\s*=\s*0\.05/, 'restocking fee minimum must be 5%');
assert.match(pickupRules, /RESTOCKING_FEE_MAX_RATE\s*=\s*0\.10/, 'restocking fee maximum must be 10%');
assert.match(pickupRules, /lockOrderSerialNumbers/, 'serial / IMEI must be locked to the order');
assert.match(pickupRules, /hasOpenDuplicateClaim/, 'duplicate claims must be rejected');
assert.match(pickupRules, /REFUND_METHOD_SOURCE_ACCOUNT/, 'refunds must use the source account');

const pickupModule = require(pickupRulesPath);
assert.equal(pickupModule.PICKUP_HOLD_HOURS, 48);
assert.equal(pickupModule.HIGH_VALUE_ID_THRESHOLD, 10000);
assert.equal(pickupModule.RESTOCKING_FEE_MIN_RATE, 0.05);
assert.equal(pickupModule.RESTOCKING_FEE_MAX_RATE, 0.10);

// ===========================================================================
// 7. Checkout, orders and invoice frontend
// ===========================================================================
const checkoutHtml = read('checkout.html');
assert.ok(checkoutHtml.includes('value="pickup"'), 'checkout must offer showroom / warehouse pickup');
assert.ok(checkoutHtml.includes('pickupStoreSelect'), 'checkout must let the customer choose a pickup store');
assert.ok(checkoutHtml.includes('pickupIdTypeSelect'), 'checkout must capture the government photo ID type');
assert.ok(checkoutHtml.includes('orderOtpPanel'), 'checkout must render the step-up OTP panel');
assert.ok(checkoutHtml.includes('orderOtpChannel'), 'checkout must let the customer pick WhatsApp, SMS or email');
assert.ok(checkoutHtml.includes('data-i18n="p71_fulfillment_title"'), 'checkout fulfillment copy must be translated');
assert.ok(checkoutHtml.includes('data-i18n="p71_cod_trust_note"'), 'COD trust copy must be translated');

const checkoutJs = read('checkout.js');
assert.match(checkoutJs, /fulfillment:\s*getSelectedFulfillment\(\)/, 'checkout must send the fulfillment mode');
assert.match(checkoutJs, /pickupStoreCode/, 'checkout must send the pickup store code');
assert.match(checkoutJs, /orderOtpChallengeId/, 'checkout must send the OTP challenge id');
assert.match(checkoutJs, /orderOtpCode/, 'checkout must send the OTP code');
assert.match(checkoutJs, /\/orders\/otp\/request/, 'checkout must request the order step-up OTP');
assert.match(checkoutJs, /ORDER_OTP_REQUIRED/, 'checkout must react to a backend OTP requirement');
assert.match(checkoutJs, /otpPreview/, 'checkout must surface the simulated demo OTP');

const ordersJs = read('orders.js');
assert.match(ordersJs, /cancellationReason/, 'orders.js must send a mandatory cancellation reason');
assert.match(ordersJs, /\/cancel\/otp/, 'orders.js must request the cancellation OTP');
assert.match(ordersJs, /CANCEL_OTP_REQUIRED/, 'orders.js must handle the cancel OTP requirement');
assert.match(ordersJs, /\/return\/otp/, 'orders.js must request the return OTP');
assert.match(ordersJs, /returnOtpChallengeId/, 'orders.js must send the return OTP challenge');
assert.match(ordersJs, /serialNumber/, 'orders.js must capture the Open-Box serial / IMEI');
assert.match(ordersJs, /tamperSealAccepted/, 'orders.js must capture the tamper-evident seal declaration');

const invoiceJs = read('invoice.js');
assert.match(invoiceJs, /serialNumbers/, 'invoice.js must read the locked serial / IMEI');
assert.match(invoiceJs, /Serial \/ IMEI/, 'invoice.js must print the serial / IMEI');
assert.match(invoiceJs, /invokePickup|invoicePickupBox/, 'invoice.js must render the pickup handover block');
const invoiceHtml = read('invoice.html');
assert.ok(invoiceHtml.includes('invoicePickupBox'), 'invoice.html must include the pickup handover block');
assert.ok(invoiceHtml.includes('Store Pickup OTP'), 'invoice.html must describe the Store Pickup OTP rule');

// ===========================================================================
// 8. Legal disclosure across terms, privacy and shipping policy
// ===========================================================================
for (const file of ['terms.html', 'privacy.html', 'shipping-policy.html']) {
  const html = read(file);
  assert.ok(/data-i18n="p71_/.test(html), `${file} must carry Phase 71 legal disclosures`);
  const visible = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  assert.ok(!FORBIDDEN.test(visible), `${file} visible text must stay 100% pure ElectroMart`);
}
assert.ok(read('terms.html').includes('p71_terms_otp_body'), 'terms.html must document the OTP rules');
assert.ok(read('terms.html').includes('p71_terms_pickup_body'), 'terms.html must document pickup / return rules');
assert.ok(read('privacy.html').includes('p71_privacy_otp_body'), 'privacy.html must document OTP data handling');
assert.ok(read('privacy.html').includes('p71_privacy_social_body'), 'privacy.html must document social consent');
assert.ok(read('shipping-policy.html').includes('p71_shipping_pickup_body'), 'shipping-policy.html must document BOPIS');
assert.ok(read('shipping-policy.html').includes('p71_shipping_return_body'), 'shipping-policy.html must document pickup returns');

// ===========================================================================
// 9. 11-language coverage for every Phase 71 key
// ===========================================================================
const translations = read('translations.js');
const P71_KEYS = [
  'p71_gdpr_consent_notice',
  'p71_social_stepup_label',
  'p71_fulfillment_title',
  'p71_fulfillment_delivery',
  'p71_fulfillment_delivery_note',
  'p71_fulfillment_pickup',
  'p71_fulfillment_pickup_note',
  'p71_pickup_store_label',
  'p71_pickup_id_label',
  'p71_pickup_rules_note',
  'p71_id_aadhaar',
  'p71_id_passport',
  'p71_id_driving_licence',
  'p71_id_voter_id',
  'p71_id_pan',
  'p71_order_otp_title',
  'p71_order_otp_help',
  'p71_otp_channel_label',
  'p71_otp_channel_whatsapp',
  'p71_otp_channel_sms',
  'p71_otp_channel_email',
  'p71_otp_send',
  'p71_otp_code_label',
  'p71_cod_trust_note',
  'p71_terms_otp_title',
  'p71_terms_otp_body',
  'p71_terms_pickup_title',
  'p71_terms_pickup_body',
  'p71_privacy_otp_title',
  'p71_privacy_otp_body',
  'p71_privacy_social_title',
  'p71_privacy_social_body',
  'p71_shipping_pickup_title',
  'p71_shipping_pickup_body',
  'p71_shipping_return_title',
  'p71_shipping_return_body'
];

assert.ok(translations.includes('PHASE71_TRUST_PICKUP_I18N'), 'translations.js must define PHASE71_TRUST_PICKUP_I18N');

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
  for (const key of P71_KEYS) {
    assert.ok(
      typeof dict[lang][key] === 'string' && dict[lang][key].trim().length > 0,
      `Phase 71 key ${key} is missing for "${lang}"`
    );
  }
  assert.ok(!FORBIDDEN.test(dict[lang].p71_terms_pickup_body), `Phase 71 copy must stay pure ElectroMart in "${lang}"`);
}

console.log('Phase 71/72 international OTP, trust score, pickup and return rules: all checks passed.');
