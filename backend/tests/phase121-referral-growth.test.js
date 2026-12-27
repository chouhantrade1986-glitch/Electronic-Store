/* ==========================================================================
   ElectroMart - Phase 121 referral & affiliate growth suite
   --------------------------------------------------------------------------
   Locks the Phase 121 contract:

     1. Localized referral share payloads cover all 11 Indian languages with
        INR formatting and 100% ElectroMart branding.
     2. Referral codes are stable, collision-safe and attribution is recorded
        inside a bounded attribution window.
     3. Self-referral, duplicate account/email/mobile and duplicate device
        attempts are rejected before attribution is stored.
     4. Rewards are capped in INR, credited once to the referrer's Pay Wallet
        and the referee's Coins ledger, and rejected after the window expires.
     5. Customer and admin routes enforce auth, ownership and admin step-up
        2FA; admin ledger views/settings are written to the audit trail.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const REFERRER_ID = "phase121-referrer";
const REFERRER_EMAIL = "referrer.phase121@electromart.test";
const REFEREE_ID = "phase121-referee";
const REFEREE_EMAIL = "referee.phase121@electromart.test";
const ADMIN_ID = "phase121-admin";
const ADMIN_EMAIL = "admin.phase121@electromart.test";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase121-referral-jwt-secret-2026-abcdefghij",
  PII_ENCRYPTION_KEY: "phase121-referral-pii-key-2026-abcdefghij",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase121ref1234",
  RAZORPAY_KEY_SECRET: "phase121-referral-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase121-referral-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase121-referral-otp-pepper-2026-abcdefghij",
  PHONE_VERIFICATION_MODE: "simulated",
  ORDER_NOTIFICATION_EMAIL_MODE: "simulated",
  ORDER_NOTIFICATION_SMS_MODE: "simulated",
  ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated",
  ALLOW_PASSWORD_AUTH_FALLBACK: "false",
  ALLOW_SEEDED_DEMO_USERS: "false",
  GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL: "",
  GOOGLE_DRIVE_PRIVATE_KEY: "",
  GOOGLE_DRIVE_PARENT_FOLDER_ID: "",
  GOOGLE_DRIVE_CATEGORY_FOLDER_MAP_JSON: ""
};

const previousEnv = {};
Object.keys(ENV_OVERRIDES).forEach((key) => {
  previousEnv[key] = process.env[key];
  process.env[key] = ENV_OVERRIDES[key];
});

const {
  REFERRAL_SHARE_TEMPLATES,
  SUPPORTED_REFERRAL_LANGUAGES,
  buildAllReferralSharePayloads,
  buildReferralSharePayload
} = require("../src/lib/referralShareTemplates");
const { formatInr } = require("../src/lib/cartRecoveryTemplates");
const {
  buildReferralAdminSummary,
  calculateReferralRewards,
  findReferralProfileByCode,
  generateReferralCode,
  listUserReferrals,
  normalizeReferralAttribution,
  normalizeReferralSettings,
  qualifyReferralForOrder,
  recordReferralAttribution,
  resolveReferralSettings,
  updateReferralSettings
} = require("../src/lib/referralEngine");
const { getCoinsSummary } = require("../src/lib/coinsLedger");
const { normalizeNotificationPreferences } = require("../src/lib/notificationPreferences");

const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart)\b/i;

function buildUser(id, name, email, role, mobile, extra = {}) {
  return {
    id,
    name,
    email,
    mobile,
    role,
    walletBalance: extra.walletBalance || 0,
    deviceFingerprint: extra.deviceFingerprint || `device-${id}`,
    sessionVersion: 1,
    security: {},
    authActivity: [],
    notificationPreferences: normalizeNotificationPreferences({}),
    phoneVerification: extra.phoneVerification || {},
    createdAt: "2024-01-01T00:00:00.000Z"
  };
}

function buildFixtureDb() {
  return {
    users: [
      buildUser(REFERRER_ID, "Phase 121 Referrer", REFERRER_EMAIL, "customer", "+919800002101", {
        walletBalance: 100,
        deviceFingerprint: "device-referrer-121"
      }),
      buildUser(REFEREE_ID, "Phase 121 Referee", REFEREE_EMAIL, "customer", "+919800002102", {
        deviceFingerprint: "device-referee-121"
      }),
      buildUser(ADMIN_ID, "Phase 121 Admin", ADMIN_EMAIL, "admin", "+919800002103", {
        deviceFingerprint: "device-admin-121"
      })
    ],
    products: [
      {
        id: "p121",
        name: "ElectroMart AstraBook 14",
        brand: "AstraTech",
        category: "laptop",
        price: 20000,
        gstRate: 0.18,
        stock: 20,
        status: "active"
      }
    ],
    orders: [],
    coupons: [],
    inventoryReservations: [],
    orderNotifications: [],
    afterSalesCases: [],
    giftCards: [],
    giftCardRedemptions: [],
    corporateInvoices: [],
    authOtpChallenges: [],
    orderOtpChallenges: [],
    securityAuditLog: [],
    trustScoreEvents: [],
    trustScoreProfiles: {},
    paymentSourceReservations: [],
    exchangeQuotes: [],
    payments: [],
    paymentWebhookEvents: [],
    loyaltyLedger: [],
    coinsLedger: [],
    adminAuditTrail: [],
    referralProfiles: [],
    referralAttributions: [],
    referralPayouts: [],
    referralEvents: [],
    referralSettings: {}
  };
}

const dbModule = require("../src/lib/db");
const originalReadDb = dbModule.readDb;
const originalWriteDb = dbModule.writeDb;
const originalEnsureSeedData = dbModule.ensureSeedData;
let fixtureDb = buildFixtureDb();
dbModule.readDb = () => structuredClone(fixtureDb);
dbModule.writeDb = (nextDb) => {
  fixtureDb = structuredClone(nextDb);
};
dbModule.ensureSeedData = () => {};

const { createApp } = require("../src/server");
const { signToken } = require("../src/lib/auth");
const { resetRateLimitStore } = require("../src/middleware/rateLimiter");

const app = createApp();
let server;
let baseUrl = "";

function tokenFor(userId, options) {
  const user = fixtureDb.users.find((item) => item.id === userId);
  return signToken(user, options);
}

function authHeaders(userId, extra = {}, tokenOptions) {
  return { Authorization: `Bearer ${tokenFor(userId, tokenOptions)}`, ...extra };
}

function adminMfaHeaders(extra = {}) {
  return authHeaders(ADMIN_ID, extra, {
    adminTwoFactorVerified: true,
    adminTwoFactorVerifiedAt: "2026-12-27T10:00:00.000Z"
  });
}

async function fetchJson(urlPath, options = {}) {
  const response = await fetch(`${baseUrl}${urlPath}`, options);
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch (error) {
    body = { raw: text };
  }
  return { response, body };
}

function postJson(urlPath, payload, headers = {}) {
  return fetchJson(urlPath, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload)
  });
}

function patchJson(urlPath, payload, headers = {}) {
  return fetchJson(urlPath, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(payload)
  });
}

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  resetRateLimitStore();
  await new Promise((resolve) => server.close(resolve));
  dbModule.readDb = originalReadDb;
  dbModule.writeDb = originalWriteDb;
  dbModule.ensureSeedData = originalEnsureSeedData;
  Object.keys(ENV_OVERRIDES).forEach((key) => {
    if (previousEnv[key] === undefined) delete process.env[key];
    else process.env[key] = previousEnv[key];
  });
});

test.beforeEach(() => {
  fixtureDb = buildFixtureDb();
  resetRateLimitStore();
});

test("phase121: localized referral share payloads cover all 11 languages, INR and ElectroMart branding", () => {
  assert.deepEqual(SUPPORTED_REFERRAL_LANGUAGES, [
    "en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"
  ]);
  assert.equal(formatInr(123456.5), "₹1,23,456.5");
  assert.equal(formatInr(0), "₹0");

  SUPPORTED_REFERRAL_LANGUAGES.forEach((language) => {
    const template = REFERRAL_SHARE_TEMPLATES[language];
    assert.ok(template, `missing template for ${language}`);
    ["title", "subject", "shareMessage", "shortMessage", "rewardSummary", "cta", "terms"].forEach((key) => {
      assert.equal(typeof template[key], "string", `${language}.${key} must be a string`);
      assert.ok(template[key].trim().length > 0, `${language}.${key} must not be empty`);
    });

    const payload = buildReferralSharePayload({
      language,
      name: "Asha",
      code: "EMREF123",
      link: "https://electromart-k4oy.onrender.com/?ref=EMREF123",
      referrerRewardInr: 500,
      refereeRewardCoins: 100,
      referrerCapInr: 5000,
      refereeCapCoins: 100,
      windowDays: 30
    });
    assert.equal(payload.language, language);
    assert.equal(payload.reward.currency, "INR");
    assert.equal(payload.reward.referrerRewardFormatted, "₹500");
    assert.equal(payload.reward.referrerCapFormatted, "₹5,000");
    assert.equal(payload.reward.refereeCapCoins, 100);
    assert.match(payload.message, /EMREF123/);
    assert.match(payload.message, /ElectroMart/);
    assert.match(payload.message, /₹500/);
    assert.match(payload.shortMessage, /EMREF123/);
    assert.match(payload.shortMessage, /ElectroMart/);
    assert.match(payload.terms, /30/);
    assert.match(payload.rewardSummary, /₹5,000/);
    assert.doesNotMatch(
      `${payload.title}\n${payload.subject}\n${payload.message}\n${payload.shortMessage}\n${payload.rewardSummary}\n${payload.cta}\n${payload.terms}`,
      FORBIDDEN_BRAND
    );
  });

  const all = buildAllReferralSharePayloads({
    name: "Asha",
    code: "EMALL123",
    referrerRewardInr: 200,
    refereeRewardCoins: 50
  });
  assert.equal(Object.keys(all).length, 11);
  assert.equal(all.gu.language, "gu");
  assert.match(all.pa.message, /ElectroMart/);
});

test("phase121: referral codes are stable, unique and discoverable by normalized code", () => {
  const db = buildFixtureDb();
  const referrer = db.users.find((user) => user.id === REFERRER_ID);
  const first = generateReferralCode(db, referrer);
  const second = generateReferralCode(db, REFERRER_ID);
  assert.match(first.code, /^EM[A-Z0-9]{5,}$/);
  assert.equal(first.code, second.code);
  assert.equal(db.referralProfiles.length, 1);
  assert.equal(first.userId, REFERRER_ID);
  assert.equal(first.emailHash.length, 64);
  assert.equal(first.mobileHash.length, 64);
  assert.equal(first.deviceFingerprintHashes.length, 1);

  const found = findReferralProfileByCode(db, `  ${first.code.toLowerCase()}  `);
  assert.equal(found.code, first.code);

  const codes = new Set([first.code]);
  for (let index = 0; index < 12; index += 1) {
    const extraUser = buildUser(
      `phase121-extra-${index}`,
      `Phase 121 Extra ${index}`,
      `extra${index}.phase121@electromart.test`,
      "customer",
      `+9198000031${String(index).padStart(2, "0")}`,
      { deviceFingerprint: `device-extra-${index}` }
    );
    db.users.push(extraUser);
    const profile = generateReferralCode(db, extraUser);
    assert.equal(codes.has(profile.code), false, `duplicate code generated: ${profile.code}`);
    codes.add(profile.code);
  }
  assert.equal(db.referralProfiles.length, 13);
});

test("phase121: attribution rejects self-referral, duplicates and duplicate devices inside the window", () => {
  const db = buildFixtureDb();
  const referrer = db.users.find((user) => user.id === REFERRER_ID);
  const referee = db.users.find((user) => user.id === REFEREE_ID);
  const profile = generateReferralCode(db, referrer);
  const at = "2026-12-27T10:00:00.000Z";

  const self = recordReferralAttribution(db, referrer, { code: profile.code }, { now: at });
  assert.equal(self.ok, false);
  assert.equal(self.status, 409);
  assert.equal(self.code, "SELF_REFERRAL_NOT_ALLOWED");
  assert.equal(db.referralAttributions.length, 0);

  const sameEmailUser = buildUser(
    "phase121-same-email",
    "Phase 121 Same Email",
    REFERRER_EMAIL,
    "customer",
    "+919800004101"
  );
  db.users.push(sameEmailUser);
  const sameEmail = recordReferralAttribution(db, sameEmailUser, { code: profile.code }, { now: at });
  assert.equal(sameEmail.ok, false);
  assert.equal(sameEmail.code, "SELF_REFERRAL_NOT_ALLOWED");

  const sameMobileUser = buildUser(
    "phase121-same-mobile",
    "Phase 121 Same Mobile",
    "samemobile.phase121@electromart.test",
    "customer",
    "+919800002101"
  );
  db.users.push(sameMobileUser);
  const sameMobile = recordReferralAttribution(db, sameMobileUser, { code: profile.code }, { now: at });
  assert.equal(sameMobile.ok, false);
  assert.equal(sameMobile.code, "SELF_REFERRAL_NOT_ALLOWED");

  const referrerDeviceUser = buildUser(
    "phase121-referrer-device",
    "Phase 121 Referrer Device",
    "referrerdevice.phase121@electromart.test",
    "customer",
    "+919800004102",
    { deviceFingerprint: "device-referrer-121" }
  );
  db.users.push(referrerDeviceUser);
  const deviceGuard = recordReferralAttribution(db, referrerDeviceUser, {
    code: profile.code,
    deviceFingerprint: "device-referrer-121"
  }, { now: at });
  assert.equal(deviceGuard.ok, false);
  assert.equal(deviceGuard.status, 409);
  assert.equal(deviceGuard.code, "DUPLICATE_DEVICE_DETECTED");
  assert.equal(db.referralAttributions.length, 0);

  const applied = recordReferralAttribution(db, referee, {
    eventId: "evt-attr-1",
    code: ` ${profile.code.toLowerCase()} `,
    deviceFingerprint: "device-referee-121"
  }, { now: at });
  assert.equal(applied.ok, true);
  assert.equal(applied.status, 201);
  assert.equal(applied.duplicate, false);
  assert.equal(applied.attribution.status, "pending");
  assert.equal(applied.attribution.currency, "INR");
  assert.equal(applied.windowDays, 30);
  assert.equal(applied.expiresAt, "2027-01-26T10:00:00.000Z");
  assert.equal(db.referralAttributions.length, 1);

  const duplicateEvent = recordReferralAttribution(db, referee, {
    eventId: "evt-attr-1",
    code: profile.code
  }, { now: "2026-12-27T10:05:00.000Z" });
  assert.equal(duplicateEvent.ok, true);
  assert.equal(duplicateEvent.duplicate, true);
  assert.equal(duplicateEvent.mutated, false);
  assert.equal(duplicateEvent.attribution.id, applied.attribution.id);
  assert.equal(db.referralAttributions.length, 1);

  const duplicateAccount = recordReferralAttribution(db, referee, {
    eventId: "evt-attr-2",
    code: profile.code
  }, { now: at });
  assert.equal(duplicateAccount.ok, false);
  assert.equal(duplicateAccount.status, 409);
  assert.equal(duplicateAccount.code, "DUPLICATE_REFERRAL_ACCOUNT");

  const sameEmailAsReferee = buildUser(
    "phase121-referee-email",
    "Phase 121 Referee Email",
    REFEREE_EMAIL,
    "customer",
    "+919800004103"
  );
  db.users.push(sameEmailAsReferee);
  const duplicateEmail = recordReferralAttribution(db, sameEmailAsReferee, {
    eventId: "evt-attr-3",
    code: profile.code
  }, { now: at });
  assert.equal(duplicateEmail.ok, false);
  assert.equal(duplicateEmail.code, "DUPLICATE_REFERRAL_ACCOUNT");

  const sameDeviceAsReferee = buildUser(
    "phase121-referee-device",
    "Phase 121 Referee Device",
    "refereedevice.phase121@electromart.test",
    "customer",
    "+919800004104",
    { deviceFingerprint: "device-referee-121" }
  );
  db.users.push(sameDeviceAsReferee);
  const duplicateDevice = recordReferralAttribution(db, sameDeviceAsReferee, {
    eventId: "evt-attr-4",
    code: profile.code
  }, { now: at });
  assert.equal(duplicateDevice.ok, false);
  assert.equal(duplicateDevice.code, "DUPLICATE_DEVICE_DETECTED");
  assert.equal(db.referralAttributions.length, 1);

  const missingCode = recordReferralAttribution(db, referee, { code: "" }, { now: at });
  assert.equal(missingCode.ok, false);
  assert.equal(missingCode.status, 400);
  const unknownCode = recordReferralAttribution(db, referee, { code: "EMNOTREAL" }, { now: at });
  assert.equal(unknownCode.ok, false);
  assert.equal(unknownCode.status, 404);
});

test("phase121: reward calculation applies INR caps and minimum order rules", () => {
  const settings = normalizeReferralSettings({
    referrerRewardPercent: 5,
    referrerMaxRewardInr: 500,
    refereeRewardPercent: 2,
    refereeMaxRewardCoins: 100,
    coinsInrValue: 1,
    minOrderTotalInr: 500
  });

  const capped = calculateReferralRewards(20000, settings);
  assert.equal(capped.eligible, true);
  assert.equal(capped.currency, "INR");
  assert.equal(capped.referrerWalletInr, 500);
  assert.equal(capped.referrerWalletFormatted, "₹500");
  assert.equal(capped.refereeCoins, 100);
  assert.equal(capped.refereeCoinsFormatted, "₹100");
  assert.equal(capped.refereeCoinsInr, 100);
  assert.equal(capped.totalRewardInr, 600);
  assert.equal(capped.totalRewardFormatted, "₹600");

  const standard = calculateReferralRewards(1000, settings);
  assert.equal(standard.referrerWalletInr, 50);
  assert.equal(standard.refereeCoins, 20);
  assert.equal(standard.totalRewardInr, 70);

  const belowMinimum = calculateReferralRewards(400, settings);
  assert.equal(belowMinimum.eligible, false);
  assert.equal(belowMinimum.totalRewardInr, 0);

  assert.equal(resolveReferralSettings({ referralSettings: { attributionWindowDays: 500 } }).attributionWindowDays, 180);
  assert.equal(resolveReferralSettings({ referralSettings: { attributionWindowDays: 0 } }).attributionWindowDays, 1);
});

test("phase121: qualifying order credits wallet and coins once and expires after the window", () => {
  const db = buildFixtureDb();
  const referrer = db.users.find((user) => user.id === REFERRER_ID);
  const referee = db.users.find((user) => user.id === REFEREE_ID);
  const profile = generateReferralCode(db, referrer);
  const attributedAt = "2026-12-27T10:00:00.000Z";
  const applied = recordReferralAttribution(db, referee, {
    eventId: "evt-qualify",
    code: profile.code
  }, { now: attributedAt });
  assert.equal(applied.ok, true);

  const cancelled = qualifyReferralForOrder(db, {
    id: "order-cancelled",
    userId: REFEREE_ID,
    total: 20000,
    status: "cancelled",
    createdAt: "2026-12-27T11:00:00.000Z"
  });
  assert.equal(cancelled.qualified, false);
  assert.equal(cancelled.mutated, false);
  assert.equal(cancelled.reason, "ineligible-order-status");

  const qualified = qualifyReferralForOrder(db, {
    id: "order-qualified",
    userId: REFEREE_ID,
    total: 20000,
    status: "processing",
    createdAt: "2026-12-29T10:00:00.000Z"
  });
  assert.equal(qualified.ok, true);
  assert.equal(qualified.qualified, true);
  assert.equal(qualified.mutated, true);
  assert.equal(qualified.rewards.currency, "INR");
  assert.equal(qualified.rewards.referrerWalletInr, 500);
  assert.equal(qualified.rewards.referrerWalletFormatted, "₹500");
  assert.equal(qualified.rewards.refereeCoins, 100);
  assert.equal(qualified.rewards.refereeCoinsFormatted, "₹100");
  assert.equal(qualified.rewards.totalRewardInr, 600);
  assert.equal(qualified.payouts.length, 2);
  assert.equal(referrer.walletBalance, 600);
  assert.equal(getCoinsSummary(db, REFEREE_ID).balance, 100);
  assert.equal(db.referralPayouts.length, 2);
  assert.equal(db.referralAttributions[0].status, "rewarded");

  const repeat = qualifyReferralForOrder(db, {
    id: "order-qualified",
    userId: REFEREE_ID,
    total: 20000,
    status: "processing",
    createdAt: "2026-12-29T10:05:00.000Z"
  });
  assert.equal(repeat.ok, true);
  assert.equal(repeat.duplicate, true);
  assert.equal(repeat.mutated, false);
  assert.equal(referrer.walletBalance, 600);
  assert.equal(getCoinsSummary(db, REFEREE_ID).balance, 100);
  assert.equal(db.referralPayouts.length, 2);

  const referrerOverview = listUserReferrals(db, referrer, {
    language: "hi",
    baseUrl: "https://electromart-k4oy.onrender.com"
  });
  assert.equal(referrerOverview.ok, true);
  assert.equal(referrerOverview.referralCode, profile.code);
  assert.equal(referrerOverview.language, "hi");
  assert.equal(referrerOverview.supportedLanguages.length, 11);
  assert.equal(Object.keys(referrerOverview.sharePayloads).length, 11);
  assert.match(referrerOverview.share.message, /ElectroMart/);
  assert.match(referrerOverview.share.message, /₹500/);
  assert.equal(referrerOverview.stats.rewardedReferrals, 1);
  assert.equal(referrerOverview.stats.walletEarnedInr, 500);
  assert.equal(referrerOverview.stats.totalEarnedInr, 500);
  assert.equal(referrerOverview.payouts.length, 1);
  assert.equal(referrerOverview.payouts[0].amountFormatted, "₹500");
  assert.equal(referrerOverview.referrals[0].status, "rewarded");

  const refereeOverview = listUserReferrals(db, referee);
  assert.equal(refereeOverview.ownAttribution.status, "rewarded");
  assert.equal(refereeOverview.stats.coinsEarned, 100);
  assert.equal(refereeOverview.stats.coinsEarnedInr, 100);
  assert.equal(refereeOverview.stats.totalEarnedInr, 100);
  assert.equal(refereeOverview.payouts[0].kind, "coins");

  const adminSummary = buildReferralAdminSummary(db);
  assert.equal(adminSummary.currency, "INR");
  assert.equal(adminSummary.kind, "electromart-referral-payout-ledger");
  assert.equal(adminSummary.counts.rewarded, 1);
  assert.equal(adminSummary.counts.creditedPayouts, 2);
  assert.equal(adminSummary.ledger.walletCreditedInr, 500);
  assert.equal(adminSummary.ledger.coinsCreditedInr, 100);
  assert.equal(adminSummary.ledger.totalCreditedInr, 600);
  assert.equal(adminSummary.ledger.totalCreditedFormatted, "₹600");
  assert.equal(adminSummary.ledger.coinsIssued, 100);
  assert.equal(adminSummary.attributions.attributedOrderValueInr, 20000);
  assert.equal(adminSummary.topReferrers.length, 1);
  assert.equal(adminSummary.topReferrers[0].rewardPaidInr, 500);
  assert.equal(adminSummary.recentPayouts[0].idempotencyKey.length > 0, true);
  assert.equal(adminSummary.shareTemplateLanguages.length, 11);

  const expiredDb = buildFixtureDb();
  const expiredReferrer = expiredDb.users.find((user) => user.id === REFERRER_ID);
  const expiredReferee = expiredDb.users.find((user) => user.id === REFEREE_ID);
  const expiredProfile = generateReferralCode(expiredDb, expiredReferrer);
  const expiredAttribution = recordReferralAttribution(expiredDb, expiredReferee, {
    eventId: "evt-expired",
    code: expiredProfile.code
  }, { now: attributedAt });
  assert.equal(expiredAttribution.ok, true);

  const expired = qualifyReferralForOrder(expiredDb, {
    id: "order-expired",
    userId: REFEREE_ID,
    total: 20000,
    status: "processing",
    createdAt: "2027-01-27T10:00:00.000Z"
  });
  assert.equal(expired.ok, false);
  assert.equal(expired.qualified, false);
  assert.equal(expired.status, 409);
  assert.equal(expired.code, "REFERRAL_ATTRIBUTION_EXPIRED");
  assert.equal(expired.mutated, true);
  assert.equal(expired.attribution.status, "expired");
  assert.equal(expiredDb.referralAttributions[0].status, "expired");
  assert.equal(expiredReferrer.walletBalance, 100);
  assert.equal(getCoinsSummary(expiredDb, REFEREE_ID).balance, 0);
  assert.equal(expiredDb.referralPayouts.length, 0);
  assert.equal(expiredDb.referralEvents.some((entry) => entry.type === "referral_expired"), true);
});

test("phase121: referrer payout cap and qualified referral cap are enforced", () => {
  const db = buildFixtureDb();
  const referrer = db.users.find((user) => user.id === REFERRER_ID);
  const profile = generateReferralCode(db, referrer);
  updateReferralSettings(db, {
    maxPayoutPerReferrerInr: 550,
    maxQualifiedReferralsPerReferrer: 2
  }, { actor: "phase121-test" });

  const referees = [0, 1, 2].map((index) => {
    const user = buildUser(
      `phase121-cap-${index}`,
      `Phase 121 Cap ${index}`,
      `cap${index}.phase121@electromart.test`,
      "customer",
      `+91980000510${index}`,
      { deviceFingerprint: `device-cap-${index}` }
    );
    db.users.push(user);
    const attribution = recordReferralAttribution(db, user, {
      eventId: `evt-cap-${index}`,
      code: profile.code
    }, { now: "2026-12-27T10:00:00.000Z" });
    assert.equal(attribution.ok, true);
    return user;
  });

  const first = qualifyReferralForOrder(db, {
    id: "order-cap-1",
    userId: referees[0].id,
    total: 20000,
    status: "processing",
    createdAt: "2026-12-28T10:00:00.000Z"
  });
  assert.equal(first.qualified, true);
  assert.equal(first.rewards.referrerWalletInr, 500);
  assert.equal(first.rewards.capped, false);

  const second = qualifyReferralForOrder(db, {
    id: "order-cap-2",
    userId: referees[1].id,
    total: 20000,
    status: "processing",
    createdAt: "2026-12-28T11:00:00.000Z"
  });
  assert.equal(second.qualified, true);
  assert.equal(second.rewards.referrerWalletInr, 50);
  assert.equal(second.rewards.capped, true);
  assert.equal(second.rewards.refereeCoins, 100);

  const third = qualifyReferralForOrder(db, {
    id: "order-cap-3",
    userId: referees[2].id,
    total: 20000,
    status: "processing",
    createdAt: "2026-12-28T12:00:00.000Z"
  });
  assert.equal(third.ok, false);
  assert.equal(third.code, "REFERRER_REFERRAL_CAP_REACHED");
  assert.equal(third.rejected, undefined);
  assert.equal(third.attribution.status, "rejected");
  assert.equal(referrer.walletBalance, 650);
  assert.equal(getCoinsSummary(db, referees[0].id).balance, 100);
  assert.equal(getCoinsSummary(db, referees[1].id).balance, 100);
  assert.equal(getCoinsSummary(db, referees[2].id).balance, 0);
  assert.equal(db.referralPayouts.length, 4);
  assert.equal(buildReferralAdminSummary(db).counts.rejected >= 1, true);

  const capDb = buildFixtureDb();
  const capReferrer = capDb.users.find((user) => user.id === REFERRER_ID);
  const capProfile = generateReferralCode(capDb, capReferrer);
  updateReferralSettings(capDb, {
    maxPayoutPerReferrerInr: 5000,
    maxQualifiedReferralsPerReferrer: 1
  }, { actor: "phase121-test" });
  const capReferees = [0, 1].map((index) => {
    const user = buildUser(
      `phase121-qcap-${index}`,
      `Phase 121 QCap ${index}`,
      `qcap${index}.phase121@electromart.test`,
      "customer",
      `+91980000610${index}`,
      { deviceFingerprint: `device-qcap-${index}` }
    );
    capDb.users.push(user);
    assert.equal(recordReferralAttribution(capDb, user, {
      eventId: `evt-qcap-${index}`,
      code: capProfile.code
    }, { now: "2026-12-27T10:00:00.000Z" }).ok, true);
    return user;
  });
  const okay = qualifyReferralForOrder(capDb, {
    id: "order-qcap-1",
    userId: capReferees[0].id,
    total: 1000,
    status: "processing",
    createdAt: "2026-12-28T10:00:00.000Z"
  });
  assert.equal(okay.qualified, true);
  const overLimit = qualifyReferralForOrder(capDb, {
    id: "order-qcap-2",
    userId: capReferees[1].id,
    total: 1000,
    status: "processing",
    createdAt: "2026-12-28T11:00:00.000Z"
  });
  assert.equal(overLimit.ok, false);
  assert.equal(overLimit.code, "REFERRER_REFERRAL_CAP_REACHED");
  assert.equal(overLimit.attribution.status, "rejected");
  assert.equal(capReferrer.walletBalance, 150);
  assert.equal(capDb.referralPayouts.length, 2);
});

test("phase121: HTTP referral routes are authenticated, ownership-safe and admin 2FA audited", async () => {
  const anonymous = await fetchJson("/api/referrals");
  assert.equal(anonymous.response.status, 401);

  const overview = await fetchJson("/api/referrals", {
    headers: authHeaders(REFERRER_ID)
  });
  assert.equal(overview.response.status, 200);
  assert.equal(overview.body.ok, true);
  assert.equal(overview.body.currency, "INR");
  assert.equal(overview.body.supportedLanguages.length, 11);
  assert.equal(Object.keys(overview.body.sharePayloads).length, 11);
  assert.match(overview.body.share.title, /ElectroMart/);
  assert.match(overview.response.headers.get("cache-control") || "", /no-store/);
  assert.equal(fixtureDb.referralProfiles.length, 1);
  const referralCode = overview.body.referralCode;

  const share = await fetchJson("/api/referrals/share?lang=hi&all=1", {
    headers: authHeaders(REFERRER_ID)
  });
  assert.equal(share.response.status, 200);
  assert.equal(share.body.language, "hi");
  assert.match(share.body.share.message, /ElectroMart/);
  assert.match(share.body.share.message, new RegExp(referralCode));
  assert.match(share.body.share.message, /₹/);
  assert.equal(Object.keys(share.body.sharePayloads).length, 11);
  assert.doesNotMatch(JSON.stringify(share.body), FORBIDDEN_BRAND);

  const foreignQuery = await fetchJson(`/api/referrals?userId=${REFEREE_ID}`, {
    headers: authHeaders(REFERRER_ID)
  });
  assert.equal(foreignQuery.response.status, 403);
  assert.equal(foreignQuery.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const foreignBody = await postJson("/api/referrals/attribute", {
    userId: REFEREE_ID,
    code: referralCode,
    eventId: "http-foreign"
  }, authHeaders(REFERRER_ID));
  assert.equal(foreignBody.response.status, 403);
  assert.equal(foreignBody.body.code, "FORBIDDEN_RESOURCE_ACCESS");
  assert.equal(fixtureDb.referralAttributions.length, 0);

  const self = await postJson("/api/referrals/attribute", {
    code: referralCode,
    eventId: "http-self"
  }, authHeaders(REFERRER_ID));
  assert.equal(self.response.status, 409);
  assert.equal(self.body.code, "SELF_REFERRAL_NOT_ALLOWED");

  const attributed = await postJson("/api/referrals/attribute", {
    code: referralCode,
    eventId: "http-attributed"
  }, authHeaders(REFEREE_ID));
  assert.equal(attributed.response.status, 201);
  assert.equal(attributed.body.ok, true);
  assert.equal(attributed.body.duplicate, false);
  assert.equal(attributed.body.currency, "INR");
  assert.equal(attributed.body.attribution.status, "pending");
  assert.equal(attributed.body.windowDays, 30);
  assert.equal(
    new Date(attributed.body.expiresAt).getTime() - new Date(attributed.body.attribution.attributedAt).getTime(),
    30 * 24 * 60 * 60 * 1000
  );
  assert.match(attributed.response.headers.get("cache-control") || "", /no-store/);

  const duplicate = await postJson("/api/referrals/claim", {
    code: referralCode,
    eventId: "http-attributed"
  }, authHeaders(REFEREE_ID));
  assert.equal(duplicate.response.status, 200);
  assert.equal(duplicate.body.duplicate, true);
  assert.equal(fixtureDb.referralAttributions.length, 1);

  const payouts = await fetchJson("/api/referrals/payouts", {
    headers: authHeaders(REFEREE_ID)
  });
  assert.equal(payouts.response.status, 200);
  assert.equal(payouts.body.currency, "INR");
  assert.equal(Array.isArray(payouts.body.payouts), true);
  assert.equal(fixtureDb.referralAttributions.length, 1);
  const attribution = normalizeReferralAttribution(fixtureDb.referralAttributions[0]);
  assert.equal(attribution.status, "pending");

  const coinsBalance = await fetchJson("/api/coins/balance", {
    headers: authHeaders(REFEREE_ID)
  });
  assert.equal(coinsBalance.response.status, 200);
  assert.equal(coinsBalance.body.ok, true);
  const loyaltyBalance = await fetchJson("/api/loyalty/balance", {
    headers: authHeaders(REFEREE_ID)
  });
  assert.equal(loyaltyBalance.response.status, 200);
  assert.equal(loyaltyBalance.body.ok, true);

  const anonymousAdmin = await fetchJson("/api/admin/referrals");
  assert.equal(anonymousAdmin.response.status, 401);

  const customerAdmin = await fetchJson("/api/admin/referrals", {
    headers: authHeaders(REFERRER_ID)
  });
  assert.equal(customerAdmin.response.status, 403);

  const noMfaAdmin = await fetchJson("/api/admin/referrals", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(noMfaAdmin.response.status, 403);
  assert.equal(noMfaAdmin.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const adminLedger = await fetchJson("/api/admin/referrals", {
    headers: adminMfaHeaders()
  });
  assert.equal(adminLedger.response.status, 200);
  assert.equal(adminLedger.body.ok, true);
  assert.equal(adminLedger.body.currency, "INR");
  assert.equal(adminLedger.body.kind, "electromart-referral-payout-ledger");
  assert.equal(adminLedger.body.auditLogged, true);
  assert.equal(adminLedger.body.supportedLanguages.length, 11);
  assert.equal(adminLedger.body.shareTemplateLanguages.length, 11);
  assert.match(adminLedger.response.headers.get("cache-control") || "", /no-store/);
  assert.equal(
    fixtureDb.adminAuditTrail.some((entry) => entry && entry.actionKey === "referral_payout_ledger_viewed"),
    true
  );
  assert.equal(
    fixtureDb.adminAuditTrail.some((entry) => entry && entry.actorId === ADMIN_ID && entry.category === "referrals"),
    true
  );

  const adminPayouts = await fetchJson("/api/admin/referrals/payouts", {
    headers: adminMfaHeaders()
  });
  assert.equal(adminPayouts.response.status, 200);
  assert.equal(adminPayouts.body.currency, "INR");

  const customerPatch = await patchJson("/api/admin/referrals/settings", {
    attributionWindowDays: 45
  }, authHeaders(REFERRER_ID));
  assert.equal(customerPatch.response.status, 403);

  const updatedSettings = await patchJson("/api/admin/referrals/settings", {
    attributionWindowDays: 45,
    referrerMaxRewardInr: 400,
    refereeMaxRewardCoins: 80,
    maxQualifiedReferralsPerReferrer: 5
  }, adminMfaHeaders());
  assert.equal(updatedSettings.response.status, 200);
  assert.equal(updatedSettings.body.ok, true);
  assert.equal(updatedSettings.body.settings.attributionWindowDays, 45);
  assert.equal(updatedSettings.body.settings.referrerMaxRewardInr, 400);
  assert.equal(updatedSettings.body.settings.refereeMaxRewardCoins, 80);
  assert.equal(updatedSettings.body.summary.settings.attributionWindowDays, 45);
  assert.equal(
    fixtureDb.adminAuditTrail.some((entry) => entry && entry.actionKey === "referral_settings_updated"),
    true
  );
  assert.equal(
    fixtureDb.referralEvents.some((entry) => entry && entry.type === "referral_settings_updated"),
    true
  );
  assert.match(JSON.stringify(updatedSettings.body), /INR/);
});
