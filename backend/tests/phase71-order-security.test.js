const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const {
  OTP_LOCKOUT_MS,
  OTP_MAX_REQUESTS_PER_WINDOW,
  OTP_RESEND_COOLDOWN_MS,
  OTP_TTL_MS,
  createSecureOtpChallenge,
  digestOtp,
  verifySecureOtpChallenge
} = require("../src/lib/otpSecurity");
const {
  COD_TRUST_THRESHOLD,
  computeTrustProfile,
  evaluateOrderGuardrails,
  recordOrderOutcome,
  recordTrustEvent
} = require("../src/lib/trustScore");
const {
  PICKUP_HOLD_HOURS,
  buildHoldUntil,
  buildPickupQuote,
  evaluateReturnRequest,
  lockOrderSerialNumbers,
  normalizeFulfillment
} = require("../src/lib/pickupRules");
const {
  AUTH_OTP_REQUEST_COOLDOWN_MS,
  AUTH_OTP_TTL_MS,
  createAuthOtpChallenge,
  normalizeAuthOtpChallenge
} = require("../src/lib/authOtp");

function emptyOtpDb() {
  return { orderOtpChallenges: [], users: [], orders: [], afterSalesCases: [] };
}

test("Phase 71 secure OTP stores only a SHA-256 digest with a 5-minute TTL", async () => {
  const db = emptyOtpDb();
  const now = Date.parse("2026-12-15T10:00:00.000Z");
  const created = await createSecureOtpChallenge(db, {
    collection: "orderOtpChallenges",
    purpose: "order",
    channel: "email",
    destination: "customer@electromart.in",
    userId: "user-1",
    orderId: "",
    now
  });

  assert.equal(created.ok, true);
  assert.match(created.otpPreview, /^\d{6}$/);
  assert.equal(OTP_TTL_MS, 5 * 60 * 1000);
  assert.equal(OTP_RESEND_COOLDOWN_MS, 30 * 1000);

  const stored = db.orderOtpChallenges[0];
  assert.equal(stored.codeHash, digestOtp(created.otpPreview));
  assert.equal(stored.codeHash.length, 64);
  assert.equal(stored.code, undefined, "plaintext OTP codes must never be persisted");
  assert.equal(stored.expiresAt, new Date(now + OTP_TTL_MS).toISOString());
  assert.equal(stored.status, "pending");

  const verified = verifySecureOtpChallenge(db, {
    collection: "orderOtpChallenges",
    purpose: "order",
    challengeId: created.challenge.id,
    code: created.otpPreview,
    now: now + 1000
  });
  assert.equal(verified.ok, true);
  assert.equal(db.orderOtpChallenges[0].status, "used");

  const replay = verifySecureOtpChallenge(db, {
    collection: "orderOtpChallenges",
    purpose: "order",
    challengeId: created.challenge.id,
    code: created.otpPreview,
    now: now + 2000
  });
  assert.equal(replay.ok, false);
  assert.equal(replay.status, 409, "a used OTP can never be replayed");
});

test("Phase 71 OTP enforces 30-second cooldown and 3 requests per 10 minutes", async () => {
  const db = emptyOtpDb();
  const now = Date.parse("2026-12-15T11:00:00.000Z");
  const base = {
    collection: "orderOtpChallenges",
    purpose: "cancel",
    channel: "email",
    destination: "guard@electromart.in",
    userId: "user-1",
    orderId: "order-1"
  };

  const first = await createSecureOtpChallenge(db, { ...base, now });
  assert.equal(first.ok, true);

  const cooldown = await createSecureOtpChallenge(db, { ...base, now: now + 10 * 1000 });
  assert.equal(cooldown.ok, false);
  assert.equal(cooldown.status, 429);
  assert.ok(cooldown.resendAvailableAt);

  // Advance past the cooldown but stay inside the 10-minute request window.
  const second = await createSecureOtpChallenge(db, { ...base, now: now + 31 * 1000 });
  assert.equal(second.ok, true);
  const third = await createSecureOtpChallenge(db, { ...base, now: now + 65 * 1000 });
  assert.equal(third.ok, true);

  const fourth = await createSecureOtpChallenge(db, { ...base, now: now + 95 * 1000 });
  assert.equal(fourth.ok, false);
  assert.equal(fourth.status, 429);
  assert.match(fourth.message, /Too many OTP requests/i);
  assert.equal(OTP_MAX_REQUESTS_PER_WINDOW, 3);
});

test("Phase 71 OTP locks for 15 minutes after 3 incorrect attempts and expires strictly", async () => {
  const db = emptyOtpDb();
  const now = Date.parse("2026-12-15T12:00:00.000Z");
  const created = await createSecureOtpChallenge(db, {
    collection: "orderOtpChallenges",
    purpose: "return",
    channel: "sms",
    destination: "+919876543210",
    userId: "user-1",
    orderId: "order-9",
    now
  });
  assert.equal(created.ok, true);

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const failed = verifySecureOtpChallenge(db, {
      collection: "orderOtpChallenges",
      purpose: "return",
      challengeId: created.challenge.id,
      code: "000000" === created.otpPreview ? "111111" : "000000",
      now: now + attempt * 1000
    });
    assert.equal(failed.ok, false);
    if (attempt === 3) {
      assert.equal(failed.status, 423);
      assert.ok(failed.lockedUntil);
    }
  }

  const lockedRecord = db.orderOtpChallenges.find((item) => item.id === created.challenge.id);
  assert.equal(lockedRecord.status, "locked");
  assert.ok(Date.parse(lockedRecord.lockedUntil) - (now + 3000) === OTP_LOCKOUT_MS);

  const lockedVerify = verifySecureOtpChallenge(db, {
    collection: "orderOtpChallenges",
    purpose: "return",
    challengeId: created.challenge.id,
    code: created.otpPreview,
    now: now + 4000
  });
  assert.equal(lockedVerify.ok, false);
  assert.equal(lockedVerify.status, 423);

  const expiredDb = emptyOtpDb();
  const expiring = await createSecureOtpChallenge(expiredDb, {
    collection: "orderOtpChallenges",
    purpose: "order",
    channel: "email",
    destination: "expire@electromart.in",
    now
  });
  const afterExpiry = verifySecureOtpChallenge(expiredDb, {
    collection: "orderOtpChallenges",
    purpose: "order",
    challengeId: expiring.challenge.id,
    code: expiring.otpPreview,
    now: now + OTP_TTL_MS + 1
  });
  assert.equal(afterExpiry.ok, false);
  assert.match(afterExpiry.message, /expired/i);
});

test("Phase 71 WhatsApp OTP accepts E.164 numbers and rejects invalid destinations", async () => {
  const db = emptyOtpDb();
  const ok = await createSecureOtpChallenge(db, {
    collection: "orderOtpChallenges",
    purpose: "pickup",
    channel: "whatsapp",
    destination: "+971501234567",
    userId: "user-ae"
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.channel, "whatsapp");
  assert.equal(db.orderOtpChallenges[0].channel, "whatsapp");
  assert.match(db.orderOtpChallenges[0].destinationMasked, /\*+/);

  const bad = await createSecureOtpChallenge(db, {
    collection: "orderOtpChallenges",
    purpose: "pickup",
    channel: "whatsapp",
    destination: "12345"
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 400);
  assert.match(bad.message, /E\.164/);
});

test("Phase 71 authentication OTPs use the 5-minute, 30-second, WhatsApp-ready contract", async () => {
  const db = { authOtpChallenges: [], users: [] };
  const result = await createAuthOtpChallenge(db, {
    purpose: "register",
    channel: "whatsapp",
    destination: "+919812345678",
    identifier: "social:google:+919812345678",
    pendingUser: { name: "Social Customer", mobile: "+919812345678", email: "social@electromart.in" }
  });

  assert.equal(result.ok, true);
  assert.equal(AUTH_OTP_TTL_MS, 5 * 60 * 1000);
  assert.equal(AUTH_OTP_REQUEST_COOLDOWN_MS, 30 * 1000);
  const stored = db.authOtpChallenges[0];
  assert.equal(stored.channel, "whatsapp");
  assert.equal(stored.code, undefined);
  assert.equal(stored.codeHash.length, 64);
  assert.equal(stored.pendingUser.mobile, "+919812345678");

  const normalized = normalizeAuthOtpChallenge(stored);
  assert.equal(normalized.purpose, "register");
  assert.equal(normalized.pendingUser.name, "Social Customer");
});

test("Phase 71 Smart Trust Score rewards clean prepaid deliveries and blocks COD below 40", () => {
  const now = Date.parse("2026-12-15T13:00:00.000Z");
  const db = {
    users: [
      { id: "trusted", createdAt: new Date(now - 90 * 86400000).toISOString() },
      { id: "risky", createdAt: new Date(now - 90 * 86400000).toISOString() },
      { id: "new", createdAt: new Date(now - 2 * 86400000).toISOString() }
    ],
    orders: [],
    afterSalesCases: [],
    trustScoreEvents: []
  };

  for (let index = 0; index < 6; index += 1) {
    recordTrustEvent(db, "trusted", { type: "clean_prepaid_delivery", orderId: `o-${index}`, now });
  }
  const trusted = computeTrustProfile(db, "trusted", { now });
  assert.equal(trusted.score, 100, "clean prepaid deliveries are capped at +30 bonus");
  assert.equal(trusted.tier, "trusted");
  assert.equal(trusted.codDisabled, false);
  assert.equal(trusted.oneClickEligible, true);

  for (let index = 0; index < 4; index += 1) {
    recordTrustEvent(db, "risky", { type: "abusive_cod_cancellation", orderId: `r-${index}`, now });
  }
  const risky = computeTrustProfile(db, "risky", { now });
  assert.ok(risky.score < COD_TRUST_THRESHOLD);
  assert.equal(risky.codDisabled, true);
  assert.match(risky.codDisabledReason, /below 40|rapid COD/i);
  assert.equal(risky.rapidCodCancellations, 4);

  const newAccount = computeTrustProfile(db, "new", { now });
  assert.equal(newAccount.isNewAccount, true);

  const trustedUpi = evaluateOrderGuardrails(db, "trusted", {
    orderTotal: 4999,
    paymentMethod: "upi",
    now
  });
  assert.equal(trustedUpi.requiresOrderOtp, false, "trusted prepaid customers keep 1-Click checkout");

  const trustedCod = evaluateOrderGuardrails(db, "trusted", {
    orderTotal: 4999,
    paymentMethod: "cod",
    now
  });
  assert.equal(trustedCod.requiresOrderOtp, true, "COD always requires step-up OTP");

  const highValue = evaluateOrderGuardrails(db, "trusted", {
    orderTotal: 10000,
    paymentMethod: "upi",
    now
  });
  assert.equal(highValue.requiresOrderOtp, true);
  assert.ok(highValue.reasons.includes("high-value"));

  const blocked = evaluateOrderGuardrails(db, "risky", {
    orderTotal: 999,
    paymentMethod: "cod",
    now
  });
  assert.equal(blocked.codBlocked, true);
});

test("Phase 71 order outcomes adjust the trust score for COD cancellations", () => {
  const db = {
    users: [{ id: "u1", createdAt: new Date(Date.now() - 90 * 86400000).toISOString() }],
    orders: [],
    afterSalesCases: [],
    trustScoreEvents: []
  };
  const order = { id: "order-1", userId: "u1", paymentMethod: "cod", status: "cancelled" };
  recordOrderOutcome(db, order, { status: "cancelled", reason: "changed mind" });
  const profile = computeTrustProfile(db, "u1");
  assert.equal(profile.score, 55);
  assert.equal(profile.rapidCodCancellations, 1);
});

test("Phase 71 showroom pickup adds a 48-hour hold, Govt ID rule and locking serial numbers", () => {
  const from = new Date("2026-12-15T09:00:00.000Z");
  assert.equal(PICKUP_HOLD_HOURS, 48);
  assert.equal(buildHoldUntil(from), "2026-12-17T09:00:00.000Z");
  assert.equal(normalizeFulfillment("BOPIS"), "pickup");

  const lowValue = buildPickupQuote({}, { storeCode: "BLR-WH", orderTotal: 4999 });
  assert.equal(lowValue.govtIdRequired, false);
  assert.equal(lowValue.pickupStoreCode, "BLR-WH");
  assert.equal(lowValue.holdHours, 48);

  const highValue = buildPickupQuote({}, { storeCode: "DEL-CP", orderTotal: 12999 });
  assert.equal(highValue.govtIdRequired, true);
  assert.ok(highValue.idTypes.includes("aadhaar"));

  const order = {
    id: "order-abc-123",
    items: [
      { productId: "p-1", name: "Laptop", category: "laptop" },
      { productId: "p-2", name: "Phone", category: "mobile" }
    ]
  };
  const first = lockOrderSerialNumbers(order, { at: from.toISOString() });
  assert.equal(first.length, 2);
  assert.match(first[0].serialNumber, /^EM-/);
  assert.match(first[1].serialNumber, /^\d{15}$/);
  const snapshot = JSON.stringify(first);
  const second = lockOrderSerialNumbers(order, { at: from.toISOString() });
  assert.equal(JSON.stringify(second), snapshot, "serial numbers lock once and never change");
});

test("Phase 71 returns require a serial match, seal declaration, restocking fee and source refund", () => {
  const db = { afterSalesCases: [] };
  const order = {
    id: "order-return-1",
    userId: "u1",
    status: "delivered",
    total: 20000,
    items: [{ productId: "p-1", name: "Laptop", category: "laptop" }]
  };
  lockOrderSerialNumbers(order, { at: "2026-12-15T09:00:00.000Z" });
  const serialNumber = order.serialNumbers[0].serialNumber;

  const missingSerial = evaluateReturnRequest(db, order, {
    type: "return",
    reason: "no_longer_needed",
    tamperSealAccepted: true
  });
  assert.equal(missingSerial.ok, false);
  assert.match(missingSerial.message, /serial number or IMEI/i);

  const mismatch = evaluateReturnRequest(db, order, {
    type: "return",
    reason: "no_longer_needed",
    serialNumber: "WRONG-SERIAL",
    tamperSealAccepted: true
  });
  assert.equal(mismatch.ok, false);
  assert.match(mismatch.message, /does not match/i);

  const missingDeclaration = evaluateReturnRequest(db, order, {
    type: "return",
    reason: "damaged",
    serialNumber,
    tamperSealAccepted: false
  });
  assert.equal(missingDeclaration.ok, false);
  assert.match(missingDeclaration.message, /tamper-evident seal/i);

  const opened = evaluateReturnRequest(db, order, {
    type: "return",
    reason: "no_longer_needed",
    serialNumber,
    sealIntact: false,
    opened: true,
    tamperSealAccepted: true
  });
  assert.equal(opened.ok, true);
  assert.equal(opened.feeRate, 0.10);
  assert.equal(opened.feeAmount, 2000);
  assert.equal(opened.refundAmount, 18000);
  assert.equal(opened.refundMethod, "source-account");
  assert.match(opened.refundMethodLabel, /no counter cash/i);

  db.afterSalesCases.push({ orderId: order.id, type: "return", status: "requested" });
  const duplicate = evaluateReturnRequest(db, order, {
    type: "return",
    reason: "no_longer_needed",
    serialNumber,
    tamperSealAccepted: true
  });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.status, 409);
  assert.match(duplicate.message, /Duplicate claims are rejected/);
});

test("Phase 71 social sign-in enforces OAuth state/nonce, GDPR consent and phone step-up", async () => {
  const previousDbProvider = process.env.DB_PROVIDER;
  const previousJwtSecret = process.env.JWT_SECRET;
  const previousPiiEncryptionKey = process.env.PII_ENCRYPTION_KEY;
  process.env.DB_PROVIDER = "json";
  process.env.JWT_SECRET = "phase71-social-route-test-secret-2026";
  process.env.PII_ENCRYPTION_KEY = "phase71-social-pii-test-secret-2026-32chars";

  const dbModule = require("../src/lib/db");
  const originalReadDb = dbModule.readDb;
  const originalWriteDb = dbModule.writeDb;
  let fixtureDb = {
    users: [],
    authOtpChallenges: [],
    socialAuthStates: [],
    orderNotifications: []
  };
  dbModule.readDb = () => structuredClone(fixtureDb);
  dbModule.writeDb = (nextDb) => {
    fixtureDb = structuredClone(nextDb);
  };

  const express = require("express");
  const authRoutes = require("../src/routes/authRoutes");
  const app = express();
  app.use(express.json());
  app.use("/api/auth", authRoutes);

  let server;
  let baseUrl;
  try {
    server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    baseUrl = `http://127.0.0.1:${server.address().port}`;

    const authorize = await fetch(`${baseUrl}/api/auth/social/authorize?provider=google`);
    assert.equal(authorize.status, 200);
    const handshake = await authorize.json();
    assert.match(handshake.state, /^[A-Za-z0-9_-]{16,128}$/);
    assert.match(handshake.nonce, /^[A-Za-z0-9_-]{16,128}$/);
    assert.equal(handshake.consentVersion, "2026-12-15");

    const noConsent = await fetch(`${baseUrl}/api/auth/social`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "google", state: handshake.state, nonce: handshake.nonce })
    });
    assert.equal(noConsent.status, 428);
    assert.equal((await noConsent.json()).code, "GDPR_CONSENT_REQUIRED");

    const badState = await fetch(`${baseUrl}/api/auth/social`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "google", gdprConsent: true, state: "invalid", nonce: "invalid" })
    });
    assert.equal(badState.status, 400);
    assert.equal((await badState.json()).code, "OAUTH_STATE_INVALID");

    const noPhoneOtp = await fetch(`${baseUrl}/api/auth/social`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "google",
        gdprConsent: true,
        state: handshake.state,
        nonce: handshake.nonce
      })
    });
    assert.equal(noPhoneOtp.status, 428);
    assert.equal((await noPhoneOtp.json()).code, "SOCIAL_PHONE_OTP_REQUIRED");

    const invalidMobile = await fetch(`${baseUrl}/api/auth/social/otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "google", mobile: "123", channel: "whatsapp" })
    });
    assert.equal(invalidMobile.status, 400);

    const otpResponse = await fetch(`${baseUrl}/api/auth/social/otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "google", mobile: "+919812345678", channel: "whatsapp" })
    });
    assert.equal(otpResponse.status, 200);
    const otpPayload = await otpResponse.json();
    assert.match(otpPayload.otpPreview, /^\d{6}$/);
    assert.equal(otpPayload.channel, "whatsapp");
    assert.match(otpPayload.phoneMasked, /\*+/);

    const cooldown = await fetch(`${baseUrl}/api/auth/social/otp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "google", mobile: "+919812345678", channel: "whatsapp" })
    });
    assert.equal(cooldown.status, 429);

    // A fresh handshake is required because state is single-use.
    const secondHandshake = await (await fetch(`${baseUrl}/api/auth/social/authorize?provider=google`)).json();
    const success = await fetch(`${baseUrl}/api/auth/social`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "google",
        gdprConsent: true,
        state: secondHandshake.state,
        nonce: secondHandshake.nonce,
        phoneVerificationChallengeId: otpPayload.challengeId,
        phoneVerificationCode: otpPayload.otpPreview
      })
    });
    assert.equal(success.status, 200);
    const session = await success.json();
    assert.equal(session.createdAccount, true);
    assert.equal(session.consentVersion, "2026-12-15");
    assert.equal(session.user.phoneVerification.isVerified, true);
    assert.equal(session.user.mobile, "+919812345678");
    assert.equal(fixtureDb.users.length, 1);
    assert.equal(fixtureDb.users[0].phoneVerification.verifiedForMobile, "+919812345678");
    assert.equal(fixtureDb.users[0].socialConsent.version, "2026-12-15");

    const replay = await fetch(`${baseUrl}/api/auth/social`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        provider: "google",
        gdprConsent: true,
        state: secondHandshake.state,
        nonce: secondHandshake.nonce
      })
    });
    assert.equal(replay.status, 409);
    assert.equal((await replay.json()).code, "OAUTH_STATE_INVALID");
  } finally {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
      });
    }
    dbModule.readDb = originalReadDb;
    dbModule.writeDb = originalWriteDb;
    if (previousDbProvider === undefined) delete process.env.DB_PROVIDER;
    else process.env.DB_PROVIDER = previousDbProvider;
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousJwtSecret;
    if (previousPiiEncryptionKey === undefined) delete process.env.PII_ENCRYPTION_KEY;
    else process.env.PII_ENCRYPTION_KEY = previousPiiEncryptionKey;
  }
});
