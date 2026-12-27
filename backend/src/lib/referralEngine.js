/* ==========================================================================
   ElectroMart - Phase 121 referral & affiliate growth engine
   --------------------------------------------------------------------------
   Server-authoritative referral programme:

     - Every shopper gets a stable ElectroMart referral code stored in
       `db.referralProfiles`.
     - A new shopper can attach one referral code inside the configured
       attribution window (`db.referralAttributions`).
     - The first qualifying, non-cancelled order credits the referrer in
       ElectroMart Pay Wallet (`user.walletBalance`) and the new shopper in
       ElectroMart Coins (`db.coinsLedger`), both in INR (₹) with caps.
     - Self-referrals, duplicate accounts (same account / email / mobile) and
       duplicate devices are rejected before any attribution is stored.
     - Every wallet/coin credit is written to `db.referralPayouts` using an
       idempotency key so retries or repeated order hooks never double-pay.
     - Share payloads are localized in all 11 supported Indian languages.
   ========================================================================== */
"use strict";

const { createHash, randomBytes, randomUUID } = require("crypto");
const { appendCoinEntry } = require("./coinsLedger");
const { formatInr, roundInr } = require("./cartRecoveryTemplates");
const {
  SUPPORTED_REFERRAL_LANGUAGES,
  buildAllReferralSharePayloads,
  buildReferralSharePayload,
  normalizeReferralLanguage
} = require("./referralShareTemplates");

const DEFAULT_REFERRAL_SETTINGS = Object.freeze({
  enabled: true,
  attributionWindowDays: 30,
  referrerRewardPercent: 5,
  referrerMaxRewardInr: 500,
  refereeRewardPercent: 2,
  refereeMaxRewardCoins: 100,
  maxQualifiedReferralsPerReferrer: 20,
  maxPayoutPerReferrerInr: 5000,
  coinsInrValue: 1,
  minOrderTotalInr: 0
});

const REFERRAL_ATTRIBUTION_STATUSES = Object.freeze([
  "pending",
  "qualified",
  "rewarded",
  "rejected",
  "expired"
]);

const INELIGIBLE_ORDER_STATUSES = Object.freeze([
  "cancelled",
  "canceled",
  "returned",
  "refunded",
  "failed"
]);

const MAX_REFERRAL_EVENTS = 1000;

function asNumber(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function cleanText(value, maxLength) {
  const text = String(value === undefined || value === null ? "" : value).trim();
  return typeof maxLength === "number" ? text.slice(0, maxLength) : text;
}

function normalizeEmail(value) {
  return cleanText(value).toLowerCase();
}

function normalizeDigits(value) {
  return cleanText(value).replace(/[^\d]/g, "");
}

function toIso(value, fallback = new Date().toISOString()) {
  const parsed = new Date(value || fallback);
  if (Number.isNaN(parsed.getTime())) {
    const fallbackDate = new Date(fallback);
    return Number.isNaN(fallbackDate.getTime()) ? new Date().toISOString() : fallbackDate.toISOString();
  }
  return parsed.toISOString();
}

function toMs(value, fallback = 0) {
  const parsed = Date.parse(String(value || ""));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function hashIdentifier(kind, value) {
  const raw = String(value === undefined || value === null ? "" : value).trim();
  if (!raw) return "";
  return createHash("sha256").update(`electromart:${kind}:${raw}`).digest("hex");
}

function normalizeReferralCode(value) {
  return cleanText(value).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 24);
}

function normalizeReferralSettings(value = {}) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const enabled = source.enabled === undefined
    ? DEFAULT_REFERRAL_SETTINGS.enabled
    : !(source.enabled === false || String(source.enabled).toLowerCase() === "false");
  return {
    enabled,
    attributionWindowDays: clamp(
      Math.floor(asNumber(source.attributionWindowDays, DEFAULT_REFERRAL_SETTINGS.attributionWindowDays)),
      1,
      180
    ),
    referrerRewardPercent: clamp(
      asNumber(source.referrerRewardPercent, DEFAULT_REFERRAL_SETTINGS.referrerRewardPercent),
      0,
      20
    ),
    referrerMaxRewardInr: clamp(
      roundInr(source.referrerMaxRewardInr, DEFAULT_REFERRAL_SETTINGS.referrerMaxRewardInr),
      0,
      5000
    ),
    refereeRewardPercent: clamp(
      asNumber(source.refereeRewardPercent, DEFAULT_REFERRAL_SETTINGS.refereeRewardPercent),
      0,
      20
    ),
    refereeMaxRewardCoins: clamp(
      Math.floor(asNumber(source.refereeMaxRewardCoins, DEFAULT_REFERRAL_SETTINGS.refereeMaxRewardCoins)),
      0,
      1000
    ),
    maxQualifiedReferralsPerReferrer: clamp(
      Math.floor(asNumber(source.maxQualifiedReferralsPerReferrer, DEFAULT_REFERRAL_SETTINGS.maxQualifiedReferralsPerReferrer)),
      1,
      1000
    ),
    maxPayoutPerReferrerInr: clamp(
      roundInr(source.maxPayoutPerReferrerInr, DEFAULT_REFERRAL_SETTINGS.maxPayoutPerReferrerInr),
      0,
      100000
    ),
    coinsInrValue: clamp(
      asNumber(source.coinsInrValue, DEFAULT_REFERRAL_SETTINGS.coinsInrValue),
      0.01,
      100
    ),
    minOrderTotalInr: clamp(
      roundInr(source.minOrderTotalInr, DEFAULT_REFERRAL_SETTINGS.minOrderTotalInr),
      0,
      100000
    )
  };
}

function ensureReferralCollections(db) {
  if (!db || typeof db !== "object") return null;
  if (!Array.isArray(db.referralProfiles)) db.referralProfiles = [];
  if (!Array.isArray(db.referralAttributions)) db.referralAttributions = [];
  if (!Array.isArray(db.referralPayouts)) db.referralPayouts = [];
  if (!Array.isArray(db.referralEvents)) db.referralEvents = [];
  db.referralSettings = normalizeReferralSettings(db.referralSettings || {});
  return {
    profiles: db.referralProfiles,
    attributions: db.referralAttributions,
    payouts: db.referralPayouts,
    events: db.referralEvents,
    settings: db.referralSettings
  };
}

function resolveReferralSettings(db, overrides = {}) {
  ensureReferralCollections(db);
  return normalizeReferralSettings({
    ...(db && db.referralSettings ? db.referralSettings : {}),
    ...(overrides && typeof overrides === "object" ? overrides : {})
  });
}

function findUserById(db, userId) {
  const id = cleanText(userId);
  if (!id) return null;
  return (Array.isArray(db && db.users) ? db.users : []).find((user) => user && String(user.id || "") === id) || null;
}

function resolveUser(db, userOrId) {
  if (userOrId && typeof userOrId === "object" && userOrId.id) {
    return findUserById(db, userOrId.id) || userOrId;
  }
  return findUserById(db, userOrId);
}

function collectRawDeviceIds(user, extra = []) {
  const values = [];
  if (user && typeof user === "object") {
    if (user.deviceFingerprint) values.push(user.deviceFingerprint);
    ["deviceFingerprints", "deviceIds", "knownDeviceIds"].forEach((key) => {
      if (Array.isArray(user[key])) values.push(...user[key]);
    });
  }
  if (Array.isArray(extra)) values.push(...extra);
  return [...new Set(values.map((item) => cleanText(item)).filter(Boolean))];
}

function collectDeviceHashes(user, extra = []) {
  return [...new Set(collectRawDeviceIds(user, extra).map((item) => hashIdentifier("device", item)).filter(Boolean))];
}

function normalizeReferralProfile(profile) {
  const source = profile && typeof profile === "object" ? profile : {};
  return {
    id: cleanText(source.id) || randomUUID(),
    userId: cleanText(source.userId),
    code: normalizeReferralCode(source.code),
    emailHash: cleanText(source.emailHash),
    mobileHash: cleanText(source.mobileHash),
    deviceFingerprintHashes: Array.isArray(source.deviceFingerprintHashes)
      ? [...new Set(source.deviceFingerprintHashes.map((item) => cleanText(item)).filter(Boolean))]
      : [],
    totalReferrals: Math.max(0, Math.floor(asNumber(source.totalReferrals, 0))),
    qualifiedReferrals: Math.max(0, Math.floor(asNumber(source.qualifiedReferrals, 0))),
    totalRewardInr: roundInr(source.totalRewardInr, 0),
    totalWalletRewardInr: roundInr(source.totalWalletRewardInr, 0),
    createdAt: toIso(source.createdAt),
    updatedAt: toIso(source.updatedAt, source.createdAt),
    lastReferralAt: source.lastReferralAt ? toIso(source.lastReferralAt) : ""
  };
}

function deterministicReferralCode(user) {
  const seed = String(
    (user && user.id)
    || (user && user.email)
    || (user && user.mobile)
    || randomUUID()
  );
  const digest = createHash("sha256").update(`electromart-referral:${seed}`).digest("hex");
  const token = parseInt(digest.slice(0, 10), 16).toString(36).toUpperCase().padStart(7, "0").slice(-7);
  return `EM${token}`;
}

function getOrCreateReferralProfile(db, userOrId, options = {}) {
  const collections = ensureReferralCollections(db);
  if (!collections) return null;
  const user = resolveUser(db, userOrId);
  if (!user || !cleanText(user.id)) return null;
  const userId = cleanText(user.id);
  let profile = db.referralProfiles.find((entry) => entry && cleanText(entry.userId) === userId);
  if (!profile) {
    let code = deterministicReferralCode(user);
    let attempt = 0;
    while (db.referralProfiles.some((entry) => entry && normalizeReferralCode(entry.code) === code && cleanText(entry.userId) !== userId)) {
      attempt += 1;
      const suffix = parseInt(
        createHash("sha256").update(`electromart-referral-collision:${userId}:${attempt}`).digest("hex").slice(0, 6),
        16
      ).toString(36).toUpperCase().padStart(3, "0").slice(-3);
      code = `${deterministicReferralCode(user)}${suffix}`.slice(0, 16);
    }
    profile = normalizeReferralProfile({
      id: randomUUID(),
      userId,
      code,
      emailHash: hashIdentifier("email", normalizeEmail(user.email)),
      mobileHash: hashIdentifier("mobile", normalizeDigits(user.mobile || user.phone)),
      deviceFingerprintHashes: collectDeviceHashes(user, options.deviceFingerprint ? [options.deviceFingerprint] : []),
      createdAt: options.at || new Date().toISOString(),
      updatedAt: options.at || new Date().toISOString()
    });
    db.referralProfiles.push(profile);
    return profile;
  }
  const normalized = normalizeReferralProfile(profile);
  const nextEmailHash = hashIdentifier("email", normalizeEmail(user.email));
  const nextMobileHash = hashIdentifier("mobile", normalizeDigits(user.mobile || user.phone));
  const nextDeviceHashes = collectDeviceHashes(user, options.deviceFingerprint ? [options.deviceFingerprint] : []);
  if (nextEmailHash) normalized.emailHash = nextEmailHash;
  if (nextMobileHash) normalized.mobileHash = nextMobileHash;
  const mergedDevices = [...new Set([...normalized.deviceFingerprintHashes, ...nextDeviceHashes])];
  if (mergedDevices.length !== normalized.deviceFingerprintHashes.length) {
    normalized.deviceFingerprintHashes = mergedDevices;
    normalized.updatedAt = toIso(options.at || new Date().toISOString());
  }
  const index = db.referralProfiles.indexOf(profile);
  if (index >= 0) db.referralProfiles[index] = normalized;
  return normalized;
}

function generateReferralCode(db, userOrId, options = {}) {
  return getOrCreateReferralProfile(db, userOrId, options);
}

function findReferralProfileByCode(db, rawCode) {
  ensureReferralCollections(db);
  const code = normalizeReferralCode(rawCode);
  if (!code) return null;
  const stored = db.referralProfiles.find((entry) => entry && normalizeReferralCode(entry.code) === code);
  if (stored) {
    const index = db.referralProfiles.indexOf(stored);
    const normalized = normalizeReferralProfile(stored);
    if (index >= 0) db.referralProfiles[index] = normalized;
    return normalized;
  }
  const users = Array.isArray(db.users) ? db.users : [];
  for (const user of users) {
    if (!user || !cleanText(user.id)) continue;
    if (deterministicReferralCode(user) !== code) continue;
    const profile = getOrCreateReferralProfile(db, user);
    if (profile && profile.code === code) return profile;
  }
  return null;
}

function normalizeReferralAttribution(attribution) {
  const source = attribution && typeof attribution === "object" ? attribution : {};
  const status = cleanText(source.status).toLowerCase();
  return {
    id: cleanText(source.id) || randomUUID(),
    eventId: cleanText(source.eventId, 128),
    referralCode: normalizeReferralCode(source.referralCode || source.code),
    referrerId: cleanText(source.referrerId),
    referredUserId: cleanText(source.referredUserId),
    referredEmailHash: cleanText(source.referredEmailHash),
    referredMobileHash: cleanText(source.referredMobileHash),
    deviceFingerprintHash: cleanText(source.deviceFingerprintHash),
    status: REFERRAL_ATTRIBUTION_STATUSES.includes(status) ? status : "pending",
    attributedAt: toIso(source.attributedAt),
    expiresAt: toIso(source.expiresAt),
    windowDays: Math.max(1, Math.floor(asNumber(source.windowDays, DEFAULT_REFERRAL_SETTINGS.attributionWindowDays))),
    qualifiedAt: source.qualifiedAt ? toIso(source.qualifiedAt) : "",
    rejectedAt: source.rejectedAt ? toIso(source.rejectedAt) : "",
    expiredAt: source.expiredAt ? toIso(source.expiredAt) : "",
    rejectionCode: cleanText(source.rejectionCode, 80),
    rejectionReason: cleanText(source.rejectionReason, 300),
    orderId: cleanText(source.orderId, 128),
    orderTotal: roundInr(source.orderTotal, 0),
    currency: "INR",
    referrerWalletInr: roundInr(source.referrerWalletInr, 0),
    refereeCoins: Math.max(0, Math.floor(asNumber(source.refereeCoins, 0))),
    totalRewardInr: roundInr(source.totalRewardInr, 0),
    updatedAt: toIso(source.updatedAt || source.attributedAt)
  };
}

function publicAttributionView(attribution) {
  const item = normalizeReferralAttribution(attribution);
  return {
    id: item.id,
    referralCode: item.referralCode,
    status: item.status,
    attributedAt: item.attributedAt,
    expiresAt: item.expiresAt,
    windowDays: item.windowDays,
    qualifiedAt: item.qualifiedAt || null,
    rejectedAt: item.rejectedAt || null,
    expiredAt: item.expiredAt || null,
    rejectionCode: item.rejectionCode || "",
    rejectionReason: item.rejectionReason || "",
    orderId: item.orderId || "",
    orderTotal: item.orderTotal,
    orderTotalFormatted: formatInr(item.orderTotal),
    currency: "INR",
    referrerWalletInr: item.referrerWalletInr,
    referrerWalletFormatted: formatInr(item.referrerWalletInr),
    refereeCoins: item.refereeCoins,
    refereeCoinsFormatted: formatInr(item.refereeCoins),
    totalRewardInr: item.totalRewardInr,
    totalRewardFormatted: formatInr(item.totalRewardInr),
    updatedAt: item.updatedAt
  };
}

function normalizeReferralPayout(payout) {
  const source = payout && typeof payout === "object" ? payout : {};
  const kind = cleanText(source.kind).toLowerCase() === "coins" ? "coins" : "wallet";
  const role = cleanText(source.role).toLowerCase() === "referee" ? "referee" : "referrer";
  const coins = Math.max(0, Math.floor(asNumber(source.coins, 0)));
  const amountInr = roundInr(source.amountInr !== undefined ? source.amountInr : coins, 0);
  return {
    id: cleanText(source.id) || randomUUID(),
    attributionId: cleanText(source.attributionId),
    userId: cleanText(source.userId),
    referralCode: normalizeReferralCode(source.referralCode),
    role,
    kind,
    orderId: cleanText(source.orderId, 128),
    amountInr,
    coins,
    currency: "INR",
    status: cleanText(source.status, 30) || "credited",
    idempotencyKey: cleanText(source.idempotencyKey, 160),
    createdAt: toIso(source.createdAt)
  };
}

function publicPayoutView(payout) {
  const item = normalizeReferralPayout(payout);
  return {
    id: item.id,
    attributionId: item.attributionId,
    referralCode: item.referralCode,
    role: item.role,
    kind: item.kind,
    orderId: item.orderId || "",
    amountInr: item.amountInr,
    amountFormatted: formatInr(item.amountInr),
    coins: item.coins,
    currency: "INR",
    status: item.status,
    createdAt: item.createdAt
  };
}

function recordReferralEvent(db, entry = {}) {
  ensureReferralCollections(db);
  const record = {
    id: randomUUID(),
    type: cleanText(entry.type, 60) || "referral_event",
    attributionId: cleanText(entry.attributionId),
    referrerId: cleanText(entry.referrerId),
    referredUserId: cleanText(entry.referredUserId),
    orderId: cleanText(entry.orderId, 128),
    code: cleanText(entry.code, 60),
    at: toIso(entry.at),
    details: entry.details && typeof entry.details === "object" ? entry.details : {}
  };
  db.referralEvents.unshift(record);
  if (db.referralEvents.length > MAX_REFERRAL_EVENTS) {
    db.referralEvents.length = MAX_REFERRAL_EVENTS;
  }
  return record;
}

function identityFingerprint(user) {
  return {
    userId: cleanText(user && user.id),
    email: normalizeEmail(user && user.email),
    emailHash: hashIdentifier("email", normalizeEmail(user && user.email)),
    mobileDigits: normalizeDigits(user && (user.mobile || user.phone)),
    mobileHash: hashIdentifier("mobile", normalizeDigits(user && (user.mobile || user.phone)))
  };
}

function checkReferralGuards(db, referrerUser, referredUser, input = {}) {
  const referrer = identityFingerprint(referrerUser);
  const referred = identityFingerprint(referredUser);
  if (!referrer.userId || !referred.userId) {
    return { ok: false, status: 404, code: "REFERRAL_ACCOUNT_NOT_FOUND", message: "Referral account was not found." };
  }
  if (referrer.userId === referred.userId) {
    return { ok: false, status: 409, code: "SELF_REFERRAL_NOT_ALLOWED", message: "You cannot use your own referral code." };
  }
  if (referrer.email && referred.email && referrer.email === referred.email) {
    return { ok: false, status: 409, code: "SELF_REFERRAL_NOT_ALLOWED", message: "Referral email matches the referring account." };
  }
  if (referrer.mobileDigits && referred.mobileDigits && referrer.mobileDigits === referred.mobileDigits) {
    return { ok: false, status: 409, code: "SELF_REFERRAL_NOT_ALLOWED", message: "Referral mobile number matches the referring account." };
  }

  const referrerProfile = getOrCreateReferralProfile(db, referrerUser);
  const explicitDevice = cleanText(input.deviceFingerprint || input.deviceId);
  const referrerDeviceHashes = new Set([
    ...collectDeviceHashes(referrerUser, input.referrerDevices || []),
    ...((referrerProfile && referrerProfile.deviceFingerprintHashes) || [])
  ]);
  const referredDeviceHashes = collectDeviceHashes(referredUser, explicitDevice ? [explicitDevice] : []);
  if (referredDeviceHashes.some((value) => referrerDeviceHashes.has(value))) {
    return { ok: false, status: 409, code: "DUPLICATE_DEVICE_DETECTED", message: "This device has already been used with the referring account." };
  }
  const explicitDeviceHash = explicitDevice ? hashIdentifier("device", explicitDevice) : "";
  if (explicitDeviceHash && referrerDeviceHashes.has(explicitDeviceHash)) {
    return { ok: false, status: 409, code: "DUPLICATE_DEVICE_DETECTED", message: "This device has already been used with the referring account." };
  }

  const attributions = db.referralAttributions
    .map((entry) => normalizeReferralAttribution(entry))
    .filter((entry) => !input.excludeAttributionId || entry.id !== input.excludeAttributionId);
  const duplicateAccount = attributions.find((entry) =>
    entry.referredUserId === referred.userId
    || (referred.emailHash && entry.referredEmailHash === referred.emailHash)
    || (referred.mobileHash && entry.referredMobileHash === referred.mobileHash)
  );
  if (duplicateAccount) {
    return { ok: false, status: 409, code: "DUPLICATE_REFERRAL_ACCOUNT", message: "This account has already been referred." };
  }
  const deviceCandidates = new Set([...referredDeviceHashes, ...(explicitDeviceHash ? [explicitDeviceHash] : [])]);
  const duplicateDevice = attributions.find((entry) =>
    entry.deviceFingerprintHash && deviceCandidates.has(entry.deviceFingerprintHash)
  );
  if (duplicateDevice) {
    return { ok: false, status: 409, code: "DUPLICATE_DEVICE_DETECTED", message: "This device has already been used for another referral." };
  }
  return { ok: true, referrerProfile, explicitDeviceHash };
}

function recordReferralAttribution(db, userOrId, payload = {}, options = {}) {
  ensureReferralCollections(db);
  const referredUser = resolveUser(db, userOrId);
  if (!referredUser || !cleanText(referredUser.id)) {
    return { ok: false, status: 401, code: "AUTH_REQUIRED", message: "Sign in to use a referral code." };
  }
  const settings = resolveReferralSettings(db);
  if (!settings.enabled) {
    return { ok: false, status: 403, code: "REFERRAL_PROGRAM_DISABLED", message: "Referral rewards are currently unavailable." };
  }
  const body = payload && typeof payload === "object" ? payload : {};
  const eventId = cleanText(body.eventId || body.idempotencyKey || options.eventId, 128);
  if (eventId) {
    const duplicate = db.referralAttributions
      .map((entry) => normalizeReferralAttribution(entry))
      .find((entry) => entry.eventId === eventId && entry.referredUserId === cleanText(referredUser.id));
    if (duplicate) {
      return {
        ok: true,
        status: 200,
        duplicate: true,
        mutated: false,
        attribution: publicAttributionView(duplicate),
        expiresAt: duplicate.expiresAt,
        windowDays: duplicate.windowDays
      };
    }
  }
  const rawCode = body.code || body.referralCode || body.ref || "";
  const code = normalizeReferralCode(rawCode);
  if (!code) {
    return { ok: false, status: 400, code: "REFERRAL_CODE_REQUIRED", message: "Enter a valid ElectroMart referral code." };
  }
  const profile = findReferralProfileByCode(db, code);
  if (!profile) {
    return { ok: false, status: 404, code: "REFERRAL_CODE_NOT_FOUND", message: "Referral code was not found." };
  }
  const referrerUser = findUserById(db, profile.userId);
  if (!referrerUser) {
    return { ok: false, status: 404, code: "REFERRAL_ACCOUNT_NOT_FOUND", message: "Referring account was not found." };
  }
  const deviceFingerprint = cleanText(body.deviceFingerprint || body.deviceId || options.deviceFingerprint);
  const guard = checkReferralGuards(db, referrerUser, referredUser, { deviceFingerprint });
  if (!guard.ok) return guard;

  const nowIso = toIso(options.now || body.now || new Date().toISOString());
  const nowMs = toMs(nowIso, Date.now());
  const expiresAt = new Date(nowMs + settings.attributionWindowDays * 24 * 60 * 60 * 1000).toISOString();
  const referredIdentity = identityFingerprint(referredUser);
  const attribution = normalizeReferralAttribution({
    id: randomUUID(),
    eventId,
    referralCode: profile.code,
    referrerId: cleanText(referrerUser.id),
    referredUserId: cleanText(referredUser.id),
    referredEmailHash: referredIdentity.emailHash,
    referredMobileHash: referredIdentity.mobileHash,
    deviceFingerprintHash: guard.explicitDeviceHash || "",
    status: "pending",
    attributedAt: nowIso,
    expiresAt,
    windowDays: settings.attributionWindowDays,
    updatedAt: nowIso
  });
  db.referralAttributions.push(attribution);
  if (guard.referrerProfile) {
    const profileIndex = db.referralProfiles.findIndex((entry) => entry && cleanText(entry.userId) === attribution.referrerId);
    const refreshedProfile = normalizeReferralProfile(guard.referrerProfile);
    refreshedProfile.totalReferrals += 1;
    refreshedProfile.lastReferralAt = nowIso;
    refreshedProfile.updatedAt = nowIso;
    if (profileIndex >= 0) db.referralProfiles[profileIndex] = refreshedProfile;
  }
  recordReferralEvent(db, {
    type: "referral_attributed",
    attributionId: attribution.id,
    referrerId: attribution.referrerId,
    referredUserId: attribution.referredUserId,
    code: attribution.referralCode,
    at: nowIso
  });
  return {
    ok: true,
    status: 201,
    duplicate: false,
    mutated: true,
    attribution: publicAttributionView(attribution),
    expiresAt,
    windowDays: settings.attributionWindowDays
  };
}

function calculateReferralRewards(orderTotal, settingsValue = {}) {
  const settings = normalizeReferralSettings(settingsValue);
  const orderAmount = roundInr(Math.max(0, asNumber(orderTotal, 0)), 0);
  const eligible = orderAmount > 0 && orderAmount >= settings.minOrderTotalInr;
  let referrerWalletInr = 0;
  let refereeCoins = 0;
  if (eligible) {
    referrerWalletInr = Math.min(
      roundInr(orderAmount * (settings.referrerRewardPercent / 100), 0),
      settings.referrerMaxRewardInr
    );
    const rawCoins = Math.floor((orderAmount * (settings.refereeRewardPercent / 100)) / settings.coinsInrValue);
    refereeCoins = Math.min(Math.max(0, rawCoins), settings.refereeMaxRewardCoins);
  }
  const refereeCoinsInr = roundInr(refereeCoins * settings.coinsInrValue, 0);
  const totalRewardInr = roundInr(referrerWalletInr + refereeCoinsInr, 0);
  return {
    eligible,
    orderTotal: orderAmount,
    orderTotalFormatted: formatInr(orderAmount),
    currency: "INR",
    referrerWalletInr,
    referrerWalletFormatted: formatInr(referrerWalletInr),
    refereeCoins,
    refereeCoinsInr,
    refereeCoinsFormatted: formatInr(refereeCoins),
    refereeCoinsInrFormatted: formatInr(refereeCoinsInr),
    totalRewardInr,
    totalRewardFormatted: formatInr(totalRewardInr),
    settings
  };
}

function rejectAttribution(db, attribution, code, message, nowIso) {
  attribution.status = "rejected";
  attribution.rejectionCode = cleanText(code, 80);
  attribution.rejectionReason = cleanText(message, 300);
  attribution.rejectedAt = nowIso;
  attribution.updatedAt = nowIso;
  recordReferralEvent(db, {
    type: "referral_rejected",
    attributionId: attribution.id,
    referrerId: attribution.referrerId,
    referredUserId: attribution.referredUserId,
    code: attribution.referralCode,
    at: nowIso,
    details: { rejectionCode: attribution.rejectionCode }
  });
  return {
    ok: false,
    status: 409,
    code: attribution.rejectionCode,
    message: attribution.rejectionReason,
    qualified: false,
    mutated: true,
    attribution: publicAttributionView(attribution)
  };
}

function appendReferralPayout(db, entry = {}) {
  ensureReferralCollections(db);
  const normalized = normalizeReferralPayout(entry);
  if (normalized.idempotencyKey) {
    const existing = db.referralPayouts
      .map((item) => normalizeReferralPayout(item))
      .find((item) => item.idempotencyKey === normalized.idempotencyKey);
    if (existing) return { ...existing, duplicate: true };
  }
  db.referralPayouts.push(normalized);
  return { ...normalized, duplicate: false };
}

function qualifyReferralForOrder(db, order, options = {}) {
  ensureReferralCollections(db);
  if (!order || typeof order !== "object" || !cleanText(order.id) || !cleanText(order.userId)) {
    return { ok: false, qualified: false, mutated: false, reason: "missing-order" };
  }
  const orderId = cleanText(order.id, 128);
  const referredUserId = cleanText(order.userId);
  const orderStatus = cleanText(order.status).toLowerCase();
  if (INELIGIBLE_ORDER_STATUSES.includes(orderStatus)) {
    return { ok: true, qualified: false, mutated: false, reason: "ineligible-order-status" };
  }
  const settings = resolveReferralSettings(db);
  if (!settings.enabled) {
    return { ok: true, qualified: false, mutated: false, reason: "referral-program-disabled" };
  }
  const nowIso = toIso(options.now || order.createdAt || new Date().toISOString());
  const nowMs = toMs(nowIso, Date.now());
  const normalizedAttributions = db.referralAttributions.map((entry) => normalizeReferralAttribution(entry));
  const alreadyRewarded = normalizedAttributions.find((entry) =>
    entry.referredUserId === referredUserId
    && entry.orderId === orderId
    && ["rewarded", "qualified"].includes(entry.status)
  );
  if (alreadyRewarded) {
    return {
      ok: true,
      qualified: true,
      duplicate: true,
      mutated: false,
      reason: "already-rewarded",
      attribution: publicAttributionView(alreadyRewarded),
      rewards: {
        currency: "INR",
        referrerWalletInr: alreadyRewarded.referrerWalletInr,
        referrerWalletFormatted: formatInr(alreadyRewarded.referrerWalletInr),
        refereeCoins: alreadyRewarded.refereeCoins,
        refereeCoinsFormatted: formatInr(alreadyRewarded.refereeCoins),
        totalRewardInr: alreadyRewarded.totalRewardInr,
        totalRewardFormatted: formatInr(alreadyRewarded.totalRewardInr)
      }
    };
  }
  const pending = normalizedAttributions
    .map((entry, index) => ({ entry, index }))
    .filter(({ entry }) => entry.referredUserId === referredUserId && entry.status === "pending")
    .sort((left, right) => toMs(right.entry.attributedAt) - toMs(left.entry.attributedAt))[0];
  if (!pending) {
    return { ok: true, qualified: false, mutated: false, reason: "no-pending-referral" };
  }
  const attribution = pending.entry;
  const attributionIndex = db.referralAttributions.findIndex((entry) =>
    entry && normalizeReferralAttribution(entry).id === attribution.id
  );

  if (nowMs > toMs(attribution.expiresAt, nowMs)) {
    attribution.status = "expired";
    attribution.expiredAt = nowIso;
    attribution.rejectionCode = "REFERRAL_ATTRIBUTION_EXPIRED";
    attribution.rejectionReason = "The referral attribution window has expired.";
    attribution.updatedAt = nowIso;
    if (attributionIndex >= 0) db.referralAttributions[attributionIndex] = attribution;
    recordReferralEvent(db, {
      type: "referral_expired",
      attributionId: attribution.id,
      referrerId: attribution.referrerId,
      referredUserId: attribution.referredUserId,
      orderId,
      code: attribution.referralCode,
      at: nowIso
    });
    return {
      ok: false,
      status: 409,
      code: "REFERRAL_ATTRIBUTION_EXPIRED",
      message: "The referral attribution window has expired.",
      qualified: false,
      mutated: true,
      attribution: publicAttributionView(attribution)
    };
  }

  const referrerUser = findUserById(db, attribution.referrerId);
  const referredUser = findUserById(db, referredUserId);
  if (!referrerUser || !referredUser) {
    if (attributionIndex >= 0) db.referralAttributions[attributionIndex] = attribution;
    return rejectAttribution(db, attribution, "REFERRAL_ACCOUNT_NOT_FOUND", "Referral account was not found.", nowIso);
  }
  const guard = checkReferralGuards(db, referrerUser, referredUser, {
    deviceFingerprint: options.deviceFingerprint || "",
    excludeAttributionId: attribution.id
  });
  if (!guard.ok) {
    if (attributionIndex >= 0) db.referralAttributions[attributionIndex] = attribution;
    return rejectAttribution(db, attribution, guard.code, guard.message, nowIso);
  }

  const qualifiedCount = normalizedAttributions.filter((entry) =>
    entry.referrerId === attribution.referrerId
    && ["qualified", "rewarded"].includes(entry.status)
  ).length;
  if (qualifiedCount >= settings.maxQualifiedReferralsPerReferrer) {
    if (attributionIndex >= 0) db.referralAttributions[attributionIndex] = attribution;
    return rejectAttribution(
      db,
      attribution,
      "REFERRER_REFERRAL_CAP_REACHED",
      `This referrer has reached the limit of ${settings.maxQualifiedReferralsPerReferrer} rewarded referrals.`,
      nowIso
    );
  }

  const orderTotal = roundInr(
    asNumber(
      order.total !== undefined && order.total !== null
        ? order.total
        : (order.orderTotal !== undefined ? order.orderTotal : order.subtotal),
      0
    ),
    0
  );
  const rewards = calculateReferralRewards(orderTotal, settings);
  if (!rewards.eligible || rewards.totalRewardInr <= 0) {
    if (attributionIndex >= 0) db.referralAttributions[attributionIndex] = attribution;
    return rejectAttribution(
      db,
      attribution,
      "REWARD_BELOW_MINIMUM",
      "This order does not qualify for a referral reward.",
      nowIso
    );
  }

  const referrerPayouts = db.referralPayouts
    .map((entry) => normalizeReferralPayout(entry))
    .filter((entry) => entry.userId === attribution.referrerId && entry.role === "referrer" && entry.status === "credited");
  const paidToReferrerInr = roundInr(
    referrerPayouts.reduce((sum, entry) => sum + asNumber(entry.amountInr, 0), 0),
    0
  );
  const remainingReferrerCapInr = Math.max(0, roundInr(settings.maxPayoutPerReferrerInr - paidToReferrerInr, 0));
  if (remainingReferrerCapInr <= 0) {
    if (attributionIndex >= 0) db.referralAttributions[attributionIndex] = attribution;
    return rejectAttribution(
      db,
      attribution,
      "REFERRER_PAYOUT_CAP_REACHED",
      "The referrer payout cap has been reached.",
      nowIso
    );
  }
  const referrerWalletInr = Math.min(rewards.referrerWalletInr, remainingReferrerCapInr);
  const refereeCoins = rewards.refereeCoins;
  const refereeCoinsInr = roundInr(refereeCoins * settings.coinsInrValue, 0);
  const totalRewardInr = roundInr(referrerWalletInr + refereeCoinsInr, 0);
  if (totalRewardInr <= 0) {
    if (attributionIndex >= 0) db.referralAttributions[attributionIndex] = attribution;
    return rejectAttribution(
      db,
      attribution,
      "REWARD_BELOW_MINIMUM",
      "This order does not qualify for a referral reward.",
      nowIso
    );
  }

  const payouts = [];
  if (referrerWalletInr > 0) {
    const walletKey = `referral:wallet:${attribution.id}`;
    const existingWallet = db.referralPayouts
      .map((entry) => normalizeReferralPayout(entry))
      .find((entry) => entry.idempotencyKey === walletKey);
    if (!existingWallet) {
      referrerUser.walletBalance = roundInr(asNumber(referrerUser.walletBalance, 0) + referrerWalletInr, 0);
    }
    const payout = appendReferralPayout(db, {
      id: randomUUID(),
      attributionId: attribution.id,
      userId: attribution.referrerId,
      referralCode: attribution.referralCode,
      role: "referrer",
      kind: "wallet",
      orderId,
      amountInr: referrerWalletInr,
      coins: 0,
      currency: "INR",
      status: "credited",
      idempotencyKey: walletKey,
      createdAt: nowIso
    });
    payouts.push(publicPayoutView(payout));
  }
  if (refereeCoins > 0) {
    const coinKey = `referral:coins:${attribution.id}`;
    const existingCoin = (db.coinsLedger || []).find((entry) => entry && entry.idempotencyKey === coinKey);
    if (!existingCoin) {
      appendCoinEntry(db, {
        userId: attribution.referredUserId,
        orderId,
        type: "earn",
        coins: refereeCoins,
        delta: refereeCoins,
        reason: "referral_referee_reward",
        idempotencyKey: coinKey,
        createdAt: nowIso,
        orderTotal
      });
    }
    const payout = appendReferralPayout(db, {
      id: randomUUID(),
      attributionId: attribution.id,
      userId: attribution.referredUserId,
      referralCode: attribution.referralCode,
      role: "referee",
      kind: "coins",
      orderId,
      amountInr: refereeCoinsInr,
      coins: refereeCoins,
      currency: "INR",
      status: "credited",
      idempotencyKey: `referral:payout:coins:${attribution.id}`,
      createdAt: nowIso
    });
    payouts.push(publicPayoutView(payout));
  }

  attribution.status = "rewarded";
  attribution.qualifiedAt = nowIso;
  attribution.orderId = orderId;
  attribution.orderTotal = orderTotal;
  attribution.referrerWalletInr = referrerWalletInr;
  attribution.refereeCoins = refereeCoins;
  attribution.totalRewardInr = totalRewardInr;
  attribution.updatedAt = nowIso;
  attribution.rejectionCode = "";
  attribution.rejectionReason = "";
  if (attributionIndex >= 0) db.referralAttributions[attributionIndex] = attribution;

  const profileIndex = db.referralProfiles.findIndex((entry) =>
    entry && cleanText(entry.userId) === attribution.referrerId
  );
  if (profileIndex >= 0) {
    const profile = normalizeReferralProfile(db.referralProfiles[profileIndex]);
    profile.qualifiedReferrals = qualifiedCount + 1;
    profile.totalRewardInr = roundInr(profile.totalRewardInr + referrerWalletInr, 0);
    profile.totalWalletRewardInr = roundInr(profile.totalWalletRewardInr + referrerWalletInr, 0);
    profile.updatedAt = nowIso;
    db.referralProfiles[profileIndex] = profile;
  }
  recordReferralEvent(db, {
    type: "referral_rewarded",
    attributionId: attribution.id,
    referrerId: attribution.referrerId,
    referredUserId: attribution.referredUserId,
    orderId,
    code: attribution.referralCode,
    at: nowIso,
    details: {
      orderTotal,
      referrerWalletInr,
      refereeCoins,
      totalRewardInr,
      currency: "INR"
    }
  });
  return {
    ok: true,
    qualified: true,
    duplicate: false,
    mutated: true,
    attribution: publicAttributionView(attribution),
    payouts,
    rewards: {
      eligible: true,
      orderTotal,
      orderTotalFormatted: formatInr(orderTotal),
      currency: "INR",
      referrerWalletInr,
      referrerWalletFormatted: formatInr(referrerWalletInr),
      refereeCoins,
      refereeCoinsFormatted: formatInr(refereeCoins),
      refereeCoinsInr,
      refereeCoinsInrFormatted: formatInr(refereeCoinsInr),
      totalRewardInr,
      totalRewardFormatted: formatInr(totalRewardInr),
      capped: referrerWalletInr < rewards.referrerWalletInr
    }
  };
}

function updateReferralSettings(db, patch = {}, options = {}) {
  ensureReferralCollections(db);
  const previous = normalizeReferralSettings(db.referralSettings || {});
  const next = normalizeReferralSettings({ ...previous, ...(patch && typeof patch === "object" ? patch : {}) });
  db.referralSettings = next;
  const at = toIso(options.at || new Date().toISOString());
  recordReferralEvent(db, {
    type: "referral_settings_updated",
    at,
    details: {
      actor: cleanText(options.actor, 120),
      previous,
      next
    }
  });
  return next;
}

function listUserReferrals(db, userOrId, options = {}) {
  ensureReferralCollections(db);
  const user = resolveUser(db, userOrId);
  if (!user || !cleanText(user.id)) {
    return { ok: false, status: 401, code: "AUTH_REQUIRED", message: "Sign in to view referrals." };
  }
  const userId = cleanText(user.id);
  const profile = getOrCreateReferralProfile(db, user, {
    deviceFingerprint: options.deviceFingerprint || ""
  });
  const settings = resolveReferralSettings(db);
  const baseUrl = String(
    options.baseUrl
    || process.env.PUBLIC_STORE_BASE_URL
    || process.env.STORE_BASE_URL
    || "https://electromart.in"
  ).trim().replace(/\/+$/, "");
  const referralLink = `${baseUrl}/?ref=${encodeURIComponent(profile.code)}`;
  const language = normalizeReferralLanguage(
    options.language || user.preferredLanguage || user.language || "en"
  );
  const allAttributions = db.referralAttributions.map((entry) => normalizeReferralAttribution(entry));
  const referredByUser = allAttributions.filter((entry) => entry.referrerId === userId);
  const ownAttribution = allAttributions
    .filter((entry) => entry.referredUserId === userId)
    .sort((left, right) => toMs(right.attributedAt) - toMs(left.attributedAt))[0] || null;
  const payouts = db.referralPayouts
    .map((entry) => normalizeReferralPayout(entry))
    .filter((entry) => entry.userId === userId)
    .sort((left, right) => toMs(right.createdAt) - toMs(left.createdAt));
  const walletEarnedInr = roundInr(
    payouts.filter((entry) => entry.kind === "wallet" && entry.status === "credited")
      .reduce((sum, entry) => sum + asNumber(entry.amountInr, 0), 0),
    0
  );
  const coinsEarned = payouts
    .filter((entry) => entry.kind === "coins" && entry.status === "credited")
    .reduce((sum, entry) => sum + asNumber(entry.coins, 0), 0);
  const coinsEarnedInr = roundInr(
    payouts.filter((entry) => entry.kind === "coins" && entry.status === "credited")
      .reduce((sum, entry) => sum + asNumber(entry.amountInr, 0), 0),
    0
  );
  const shareDefaults = {
    name: user.name || "there",
    code: profile.code,
    link: referralLink,
    referrerRewardInr: settings.referrerMaxRewardInr,
    refereeRewardCoins: settings.refereeMaxRewardCoins,
    referrerCapInr: settings.referrerMaxRewardInr,
    refereeCapCoins: settings.refereeMaxRewardCoins,
    windowDays: settings.attributionWindowDays,
    storeName: "ElectroMart"
  };
  const sharePayloads = buildAllReferralSharePayloads(shareDefaults);
  const share = sharePayloads[language] || sharePayloads.en;
  return {
    ok: true,
    currency: "INR",
    userId,
    referralCode: profile.code,
    referralLink,
    language,
    supportedLanguages: [...SUPPORTED_REFERRAL_LANGUAGES],
    profile: {
      code: profile.code,
      createdAt: profile.createdAt,
      totalReferrals: referredByUser.length,
      qualifiedReferrals: referredByUser.filter((entry) => ["qualified", "rewarded"].includes(entry.status)).length,
      pendingReferrals: referredByUser.filter((entry) => entry.status === "pending").length,
      rejectedReferrals: referredByUser.filter((entry) => entry.status === "rejected").length,
      expiredReferrals: referredByUser.filter((entry) => entry.status === "expired").length
    },
    stats: {
      totalReferred: referredByUser.length,
      rewardedReferrals: referredByUser.filter((entry) => entry.status === "rewarded").length,
      pendingReferrals: referredByUser.filter((entry) => entry.status === "pending").length,
      rejectedReferrals: referredByUser.filter((entry) => entry.status === "rejected").length,
      walletEarnedInr,
      walletEarnedFormatted: formatInr(walletEarnedInr),
      coinsEarned,
      coinsEarnedInr,
      coinsEarnedFormatted: formatInr(coinsEarned),
      coinsEarnedInrFormatted: formatInr(coinsEarnedInr),
      totalEarnedInr: roundInr(walletEarnedInr + coinsEarnedInr, 0),
      totalEarnedFormatted: formatInr(walletEarnedInr + coinsEarnedInr),
      currency: "INR"
    },
    ownAttribution: ownAttribution ? publicAttributionView(ownAttribution) : null,
    referrals: referredByUser
      .sort((left, right) => toMs(right.attributedAt) - toMs(left.attributedAt))
      .slice(0, 25)
      .map(publicAttributionView),
    payouts: payouts.slice(0, 50).map(publicPayoutView),
    share,
    sharePayloads,
    economy: {
      attributionWindowDays: settings.attributionWindowDays,
      referrerRewardPercent: settings.referrerRewardPercent,
      referrerMaxRewardInr: settings.referrerMaxRewardInr,
      referrerMaxRewardFormatted: formatInr(settings.referrerMaxRewardInr),
      refereeRewardPercent: settings.refereeRewardPercent,
      refereeMaxRewardCoins: settings.refereeMaxRewardCoins,
      refereeMaxRewardCoinsFormatted: formatInr(settings.refereeMaxRewardCoins),
      maxQualifiedReferralsPerReferrer: settings.maxQualifiedReferralsPerReferrer,
      maxPayoutPerReferrerInr: settings.maxPayoutPerReferrerInr,
      maxPayoutPerReferrerFormatted: formatInr(settings.maxPayoutPerReferrerInr),
      coinsInrValue: settings.coinsInrValue,
      currency: "INR"
    }
  };
}

function maskEmail(email) {
  const normalized = normalizeEmail(email);
  if (!normalized || !normalized.includes("@")) return "";
  const [local, domain] = normalized.split("@");
  const visible = local.slice(0, 2);
  return `${visible}${"*".repeat(Math.max(1, local.length - visible.length))}@${domain}`;
}

function buildReferralAdminSummary(db, options = {}) {
  ensureReferralCollections(db);
  const settings = resolveReferralSettings(db);
  const limit = clamp(Math.floor(asNumber(options.limit, 20)), 1, 100);
  const profiles = db.referralProfiles.map(normalizeReferralProfile);
  const attributions = db.referralAttributions.map(normalizeReferralAttribution);
  const payouts = db.referralPayouts
    .map(normalizeReferralPayout)
    .sort((left, right) => toMs(right.createdAt) - toMs(left.createdAt));
  const statusCounts = REFERRAL_ATTRIBUTION_STATUSES.reduce((accumulator, status) => {
    accumulator[status] = attributions.filter((entry) => entry.status === status).length;
    return accumulator;
  }, {});
  const creditedPayouts = payouts.filter((entry) => entry.status === "credited");
  const walletPayouts = creditedPayouts.filter((entry) => entry.kind === "wallet");
  const coinPayouts = creditedPayouts.filter((entry) => entry.kind === "coins");
  const walletCreditedInr = roundInr(walletPayouts.reduce((sum, entry) => sum + asNumber(entry.amountInr, 0), 0), 0);
  const coinsCreditedInr = roundInr(coinPayouts.reduce((sum, entry) => sum + asNumber(entry.amountInr, 0), 0), 0);
  const totalCreditedInr = roundInr(walletCreditedInr + coinsCreditedInr, 0);
  const coinsIssued = coinPayouts.reduce((sum, entry) => sum + asNumber(entry.coins, 0), 0);
  const rewarded = attributions.filter((entry) => entry.status === "rewarded");
  const attributedOrderValueInr = roundInr(
    rewarded.reduce((sum, entry) => sum + asNumber(entry.orderTotal, 0), 0),
    0
  );

  const byReferrer = new Map();
  rewarded.forEach((entry) => {
    const existing = byReferrer.get(entry.referrerId) || {
      referrerId: entry.referrerId,
      rewardedReferrals: 0,
      attributedOrderValueInr: 0,
      rewardPaidInr: 0
    };
    existing.rewardedReferrals += 1;
    existing.attributedOrderValueInr = roundInr(existing.attributedOrderValueInr + entry.orderTotal, 0);
    existing.rewardPaidInr = roundInr(existing.rewardPaidInr + entry.referrerWalletInr, 0);
    byReferrer.set(entry.referrerId, existing);
  });
  const topReferrers = [...byReferrer.values()]
    .sort((left, right) => right.rewardPaidInr - left.rewardPaidInr || right.rewardedReferrals - left.rewardedReferrals)
    .slice(0, 10)
    .map((entry) => {
      const referrer = findUserById(db, entry.referrerId) || {};
      return {
        referrerId: entry.referrerId,
        referrerName: cleanText(referrer.name, 120) || "ElectroMart Shopper",
        referrerEmailMasked: maskEmail(referrer.email),
        rewardedReferrals: entry.rewardedReferrals,
        attributedOrderValueInr: entry.attributedOrderValueInr,
        attributedOrderValueFormatted: formatInr(entry.attributedOrderValueInr),
        rewardPaidInr: entry.rewardPaidInr,
        rewardPaidFormatted: formatInr(entry.rewardPaidInr),
        currency: "INR"
      };
    });

  return {
    ok: true,
    kind: "electromart-referral-payout-ledger",
    generatedAt: toIso(options.now || new Date().toISOString()),
    currency: "INR",
    settings,
    counts: {
      profiles: profiles.length,
      attributions: attributions.length,
      pending: statusCounts.pending,
      qualified: statusCounts.qualified,
      rewarded: statusCounts.rewarded,
      rejected: statusCounts.rejected,
      expired: statusCounts.expired,
      payoutEntries: payouts.length,
      creditedPayouts: creditedPayouts.length
    },
    ledger: {
      currency: "INR",
      totalCreditedInr,
      totalCreditedFormatted: formatInr(totalCreditedInr),
      walletCreditedInr,
      walletCreditedFormatted: formatInr(walletCreditedInr),
      coinsCreditedInr,
      coinsCreditedFormatted: formatInr(coinsCreditedInr),
      coinsIssued,
      coinsIssuedFormatted: formatInr(coinsIssued),
      totalEntries: payouts.length,
      creditedEntries: creditedPayouts.length
    },
    attributions: {
      total: attributions.length,
      pending: statusCounts.pending,
      rewarded: statusCounts.rewarded,
      rejected: statusCounts.rejected,
      expired: statusCounts.expired,
      attributedOrderValueInr,
      attributedOrderValueFormatted: formatInr(attributedOrderValueInr)
    },
    topReferrers,
    recentPayouts: payouts.slice(0, limit).map((entry) => ({
      ...publicPayoutView(entry),
      userId: entry.userId,
      idempotencyKey: entry.idempotencyKey
    })),
    recentAttributions: attributions
      .slice()
      .sort((left, right) => toMs(right.updatedAt) - toMs(left.updatedAt))
      .slice(0, limit)
      .map((entry) => ({
        ...publicAttributionView(entry),
        referrerId: entry.referrerId,
        referredUserId: entry.referredUserId,
        referrerName: cleanText((findUserById(db, entry.referrerId) || {}).name, 120) || "ElectroMart Shopper",
        referredName: cleanText((findUserById(db, entry.referredUserId) || {}).name, 120) || "ElectroMart Shopper"
      })),
    recentEvents: db.referralEvents.slice(0, limit).map((entry) => ({ ...entry })),
    supportedLanguages: [...SUPPORTED_REFERRAL_LANGUAGES],
    shareTemplateLanguages: Object.keys(buildAllReferralSharePayloads({
      code: "ELECTROMART",
      link: "https://electromart.in/?ref=ELECTROMART"
    }))
  };
}

module.exports = {
  DEFAULT_REFERRAL_SETTINGS,
  REFERRAL_ATTRIBUTION_STATUSES,
  appendReferralPayout,
  buildReferralAdminSummary,
  calculateReferralRewards,
  checkReferralGuards,
  ensureReferralCollections,
  findReferralProfileByCode,
  generateReferralCode,
  getOrCreateReferralProfile,
  hashIdentifier,
  listUserReferrals,
  normalizeReferralAttribution,
  normalizeReferralCode,
  normalizeReferralPayout,
  normalizeReferralProfile,
  normalizeReferralSettings,
  publicAttributionView,
  publicPayoutView,
  qualifyReferralForOrder,
  recordReferralAttribution,
  recordReferralEvent,
  resolveReferralSettings,
  updateReferralSettings
};
