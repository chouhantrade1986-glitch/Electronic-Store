/* ==========================================================================
   ElectroMart - Phase 109 promo engine, EMI calculator & flash deals suite
   --------------------------------------------------------------------------
   Locks the Phase 109 contract:

     1. Store settings expose shipping/COD/auto-apply/stacking policy and
        campaign toggles; admin updates demand admin role plus 2FA session.
     2. Store campaign coupons ELECTRO10, FESTIVE500 and FREESHIP validate,
        respect targeting, stacking groups, auto-apply and kill switches.
     3. Stacked orders re-price on the server, persist the stacked code and
        increment persisted coupon usage; COD honours store settings.
     4. Server-backed EMI calculations, bank offers, eligibility and mandates
        are deterministic and validate inputs strictly.
     5. Flash deal scheduling validates windows/stock/overlaps, and claims
        mutate deal counters, claims and product stock atomically under the
        write lock (including two concurrent claims for the last unit).
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");

const OWNER_ID = "phase109-owner";
const OWNER_EMAIL = "owner.phase109@electromart.test";
const RIVAL_ID = "phase109-rival";
const RIVAL_EMAIL = "rival.phase109@electromart.test";
const THIRD_ID = "phase109-third";
const THIRD_EMAIL = "third.phase109@electromart.test";
const ADMIN_ID = "phase109-admin";
const ADMIN_EMAIL = "admin.phase109@electromart.test";

const PHONE_ID = "phase109-phone";
const AUDIO_ID = "phase109-audio";
const LAPTOP_ID = "phase109-laptop";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase109-promo-emi-flash-jwt-secret-2026-abcdefghijkl",
  PII_ENCRYPTION_KEY: "phase109-promo-emi-flash-pii-key-2026-abcdefghijkl",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase109promo1234",
  RAZORPAY_KEY_SECRET: "phase109-promo-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase109-promo-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase109-promo-otp-pepper-2026-abcdefghijkl",
  PHONE_VERIFICATION_MODE: "simulated",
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

function buildUser(id, name, email, role, mobile) {
  return {
    id,
    name,
    email,
    mobile,
    role,
    sessionVersion: 1,
    security: {},
    authActivity: [],
    createdAt: "2024-01-01T00:00:00.000Z"
  };
}

function buildFixtureDb() {
  return {
    users: [
      buildUser(OWNER_ID, "Phase 109 Owner", OWNER_EMAIL, "customer", "+919800001091"),
      buildUser(RIVAL_ID, "Phase 109 Rival", RIVAL_EMAIL, "customer", "+919800001092"),
      buildUser(THIRD_ID, "Phase 109 Third", THIRD_EMAIL, "customer", "+919800001093"),
      buildUser(ADMIN_ID, "Phase 109 Admin", ADMIN_EMAIL, "admin", "+919800001094")
    ],
    products: [
      {
        id: PHONE_ID,
        name: "ElectroMart Pulse 5G Phone",
        category: "mobile",
        brand: "ElectroMart",
        price: 6000,
        gstRate: 0.18,
        stock: 50,
        status: "active"
      },
      {
        id: AUDIO_ID,
        name: "ElectroMart Studio Headphones",
        category: "audio",
        brand: "ElectroMart Audio",
        price: 2000,
        gstRate: 0.18,
        stock: 50,
        status: "active"
      },
      {
        id: LAPTOP_ID,
        name: "ElectroMart UltraBook 14",
        category: "laptops",
        brand: "ElectroMart Computing",
        price: 60000,
        gstRate: 0.18,
        stock: 50,
        status: "active"
      }
    ],
    orders: [],
    coupons: [],
    flashDeals: [],
    flashDealClaims: [],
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
    adminAuditTrail: []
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
const { resetCouponValidateLimiter } = require("../src/routes/couponRoutes");
const emiEngine = require("../src/lib/emiEngine");
const { getStoreSettings, updateStoreSettings } = require("../src/lib/storeSettings");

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
  return authHeaders(ADMIN_ID, extra, { adminTwoFactorVerified: true, adminTwoFactorVerifiedAt: "2026-12-16T10:00:00.000Z" });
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

function deleteJson(urlPath, headers = {}) {
  return fetchJson(urlPath, { method: "DELETE", headers });
}

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.beforeEach(() => {
  resetRateLimitStore();
  resetCouponValidateLimiter();
  fixtureDb = buildFixtureDb();
});

test.after(async () => {
  if (server) {
    server.close();
    await once(server, "close");
  }
  dbModule.readDb = originalReadDb;
  dbModule.writeDb = originalWriteDb;
  dbModule.ensureSeedData = originalEnsureSeedData;
  Object.entries(previousEnv).forEach(([key, value]) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
});

/* --------------------------------------------------------------------------
   1. Store settings & admin 2FA
   -------------------------------------------------------------------------- */
test("phase109: public store settings and 2FA-gated admin updates", async () => {
  const publicSettings = await fetchJson("/api/settings");
  assert.equal(publicSettings.response.status, 200);
  assert.equal(publicSettings.response.headers.get("cache-control"), "no-store");
  assert.equal(publicSettings.body.ok, true);
  assert.equal(publicSettings.body.storeSettings.codEnabled, true);
  assert.equal(publicSettings.body.storeSettings.codMaxAmount, 50000);
  assert.equal(publicSettings.body.storeSettings.stackingEnabled, true);
  assert.deepEqual(
    publicSettings.body.storeSettings.campaigns.map((entry) => entry.code),
    ["ELECTRO10", "FESTIVE500", "FREESHIP"]
  );

  const noAuth = await patchJson("/api/admin/store-settings", { codEnabled: false });
  assert.equal(noAuth.response.status, 401);

  const noMfa = await patchJson("/api/admin/store-settings", { codEnabled: false }, authHeaders(ADMIN_ID));
  assert.equal(noMfa.response.status, 403);
  assert.equal(noMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const updated = await patchJson("/api/admin/store-settings", {
    codEnabled: false,
    codMaxAmount: 25000,
    autoApplyEnabled: true,
    autoApplyCoupon: "electro10",
    stackingEnabled: false,
    campaigns: { ELECTRO10: { enabled: false } }
  }, adminMfaHeaders());
  assert.equal(updated.response.status, 200, JSON.stringify(updated.body));
  assert.equal(updated.body.storeSettings.codEnabled, false);
  assert.equal(updated.body.storeSettings.codMaxAmount, 25000);
  assert.equal(updated.body.storeSettings.autoApplyCoupon, "ELECTRO10");
  assert.equal(updated.body.storeSettings.stackingEnabled, false);
  assert.equal(fixtureDb.storeSettings.codEnabled, false);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "store_settings_updated"));

  const invalid = await patchJson("/api/admin/store-settings", {
    campaigns: { UNKNOWN1: { enabled: true } }
  }, adminMfaHeaders());
  assert.equal(invalid.response.status, 400);
  assert.ok(invalid.body.errors.some((message) => /Unknown campaign code/i.test(message)));

  const afterPublic = await fetchJson("/api/settings");
  assert.equal(afterPublic.body.storeSettings.stackingEnabled, false);
  assert.equal(afterPublic.body.storeSettings.campaigns.find((entry) => entry.code === "ELECTRO10").enabled, false);
});

/* --------------------------------------------------------------------------
   2. Campaigns, targeting, stacking and auto-apply
   -------------------------------------------------------------------------- */
test("phase109: ELECTRO10, FESTIVE500 and FREESHIP validate server-side", async () => {
  const campaigns = await fetchJson("/api/coupons/campaigns");
  assert.equal(campaigns.response.status, 200);
  assert.equal(campaigns.body.count, 3);
  assert.deepEqual(campaigns.body.coupons.map((coupon) => coupon.code).sort(), ["ELECTRO10", "FESTIVE500", "FREESHIP"]);

  const electro = await postJson("/api/coupons/validate", {
    code: "ELECTRO10",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(electro.response.status, 200, JSON.stringify(electro.body));
  assert.equal(electro.body.couponCode, "ELECTRO10");
  assert.equal(electro.body.discount, 500, "10% of 6000 is capped at 500");

  const festive = await postJson("/api/coupons/validate", {
    code: "FESTIVE500",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(festive.response.status, 200);
  assert.equal(festive.body.discount, 500);

  const freeShip = await postJson("/api/coupons/validate", {
    code: "FREESHIP",
    items: [{ productId: AUDIO_ID, quantity: 1 }]
  });
  assert.equal(freeShip.response.status, 200);
  assert.equal(freeShip.body.discount, 19);

  // Disabling a campaign or turning stacking off is enforced by the engine.
  const off = updateStoreSettings(fixtureDb, { campaigns: { ELECTRO10: { enabled: false } } });
  fixtureDb.storeSettings = off.settings;
  const disabled = await postJson("/api/coupons/validate", {
    code: "ELECTRO10",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(disabled.response.status, 400);
  assert.equal(disabled.body.errorCode, "INVALID_COUPON");

  const campaignsAfter = await fetchJson("/api/coupons/campaigns");
  assert.equal(campaignsAfter.body.count, 2);
  assert.equal(campaignsAfter.body.coupons.some((coupon) => coupon.code === "ELECTRO10"), false);

  fixtureDb.storeSettings = updateStoreSettings(fixtureDb, { stackingEnabled: false }).settings;
  const stackingOff = await postJson("/api/coupons/validate", {
    code: "SAVE10,FESTIVE500",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(stackingOff.response.status, 400);
  assert.equal(stackingOff.body.errorCode, "STACKING_NOT_ALLOWED");
});

test("phase109: stacking, stack groups and targeting are enforced on custom coupons", async () => {
  const create = (payload) => postJson("/api/admin/coupons", payload, adminMfaHeaders());
  const audioOnly = await create({
    code: "AUDIOONLY",
    discountType: "flat",
    discountValue: 200,
    minOrderAmount: 500,
    active: true,
    stackable: true,
    stackGroup: "category",
    targeting: { categories: ["audio"] }
  });
  assert.equal(audioOnly.response.status, 201, JSON.stringify(audioOnly.body));
  assert.deepEqual(audioOnly.body.coupon.targeting.categories, ["audio"]);

  const upiOnly = await create({
    code: "UPIONLY",
    discountType: "flat",
    discountValue: 150,
    minOrderAmount: 0,
    stackable: true,
    stackGroup: "payment",
    targeting: { paymentMethods: ["upi"], firstOrderOnly: true }
  });
  assert.equal(upiOnly.response.status, 201, JSON.stringify(upiOnly.body));

  const wrongCategory = await postJson("/api/coupons/validate", {
    code: "AUDIOONLY",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(wrongCategory.response.status, 400);
  assert.equal(wrongCategory.body.reason, "not_eligible");

  const rightCategory = await postJson("/api/coupons/validate", {
    code: "AUDIOONLY",
    items: [{ productId: AUDIO_ID, quantity: 1 }]
  });
  assert.equal(rightCategory.response.status, 200, JSON.stringify(rightCategory.body));
  assert.equal(rightCategory.body.discount, 200);

  const wrongPayment = await postJson("/api/coupons/validate", {
    code: "UPIONLY",
    items: [{ productId: PHONE_ID, quantity: 1 }],
    paymentMethod: "cod",
    firstOrder: true
  });
  assert.equal(wrongPayment.response.status, 400);
  assert.equal(wrongPayment.body.reason, "not_eligible");

  const repeatCustomer = await postJson("/api/coupons/validate", {
    code: "UPIONLY",
    items: [{ productId: PHONE_ID, quantity: 1 }],
    paymentMethod: "upi",
    firstOrder: false
  });
  assert.equal(repeatCustomer.response.status, 400);
  assert.equal(repeatCustomer.body.reason, "not_eligible");

  const eligible = await postJson("/api/coupons/validate", {
    code: "UPIONLY",
    items: [{ productId: PHONE_ID, quantity: 1 }],
    paymentMethod: "upi",
    firstOrder: true
  });
  assert.equal(eligible.response.status, 200, JSON.stringify(eligible.body));
  assert.equal(eligible.body.discount, 150);

  // ELECTRO10 + FREESHIP combine (different stack groups).
  resetCouponValidateLimiter();
  const stacked = await postJson("/api/coupons/validate", {
    code: "ELECTRO10+FREESHIP",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(stacked.response.status, 200, JSON.stringify(stacked.body));
  assert.equal(stacked.body.couponCode, "ELECTRO10,FREESHIP");
  assert.equal(stacked.body.discount, 519);
  assert.equal(stacked.body.couponBreakdown.length, 2);

  // FESTIVE500 is non-stackable.
  const nonStackable = await postJson("/api/coupons/validate", {
    code: "ELECTRO10+FESTIVE500",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(nonStackable.response.status, 400);
  assert.equal(nonStackable.body.errorCode, "STACKING_NOT_ALLOWED");

  // Same stack group conflicts.
  const twin = await create({
    code: "AUDIOBONUS",
    discountType: "flat",
    discountValue: 100,
    minOrderAmount: 0,
    active: true,
    stackable: true,
    stackGroup: "category"
  });
  assert.equal(twin.response.status, 201);
  const conflict = await postJson("/api/coupons/validate", {
    code: "AUDIOONLY+AUDIOBONUS",
    items: [{ productId: AUDIO_ID, quantity: 1 }]
  });
  assert.equal(conflict.response.status, 400);
  assert.equal(conflict.body.errorCode, "STACKING_CONFLICT");
});

test("phase109: auto-apply respects settings and picks the best eligible offer", async () => {
  const none = await postJson("/api/coupons/auto-apply", {
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(none.response.status, 200);
  assert.equal(none.body.autoApplied, false);
  assert.equal(none.body.discount, 0);

  fixtureDb.storeSettings = updateStoreSettings(fixtureDb, {
    autoApplyEnabled: true,
    autoApplyCoupon: ""
  }).settings;
  const auto = await postJson("/api/coupons/auto-apply", {
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(auto.response.status, 200, JSON.stringify(auto.body));
  assert.equal(auto.body.autoApplied, true);
  assert.equal(auto.body.couponCode, "ELECTRO10");
  assert.equal(auto.body.discount, 500);

  fixtureDb.storeSettings = updateStoreSettings(fixtureDb, { autoApplyCoupon: "FESTIVE500" }).settings;
  const forced = await postJson("/api/coupons/auto-apply", {
    items: [{ productId: LAPTOP_ID, quantity: 1 }]
  });
  assert.equal(forced.body.couponCode, "FESTIVE500");
  assert.equal(forced.body.discount, 500);

  fixtureDb.storeSettings = updateStoreSettings(fixtureDb, {
    autoApplyEnabled: false
  }).settings;
  const disabled = await postJson("/api/coupons/auto-apply", {
    items: [{ productId: PHONE_ID, quantity: 1 }]
  });
  assert.equal(disabled.body.autoApplied, false);
});

/* --------------------------------------------------------------------------
   3. Stacked order revalidation & COD store settings
   -------------------------------------------------------------------------- */
test("phase109: stacked order persists code, discounts and increments usage", async () => {
  const created = await postJson("/api/admin/coupons", {
    code: "FLAT100X",
    discountType: "flat",
    discountValue: 100,
    minOrderAmount: 0,
    usageLimit: 2,
    active: true,
    stackable: true,
    stackGroup: "manual"
  }, adminMfaHeaders());
  assert.equal(created.response.status, 201, JSON.stringify(created.body));

  const order = await postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PHONE_ID, quantity: 1 }],
    couponCode: "FLAT100X+ELECTRO10"
  }, authHeaders(OWNER_ID));
  assert.equal(order.response.status, 201, JSON.stringify(order.body));
  assert.equal(order.body.couponCode, "FLAT100X,ELECTRO10");
  assert.equal(order.body.discount, 600);
  assert.equal(fixtureDb.orders.length, 1);
  const persisted = fixtureDb.coupons.find((coupon) => coupon.code === "FLAT100X");
  assert.equal(persisted.usedCount, 1);
  assert.equal(persisted.lastOrderId, order.body.id);

  const nonStackable = await postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PHONE_ID, quantity: 1 }],
    couponCode: "ELECTRO10+FESTIVE500"
  }, authHeaders(OWNER_ID));
  assert.equal(nonStackable.response.status, 400);
  assert.equal(nonStackable.body.code, "STACKING_NOT_ALLOWED");
  assert.equal(fixtureDb.orders.length, 1);
});

test("phase109: COD is blocked by store settings and oversize COD carts", async () => {
  const headers = authHeaders(OWNER_ID);
  const place = (payload) => postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "cod",
    items: [{ productId: PHONE_ID, quantity: 1 }],
    ...payload
  }, headers);

  fixtureDb.storeSettings = updateStoreSettings(fixtureDb, { codEnabled: false }).settings;
  const disabled = await place({});
  assert.equal(disabled.response.status, 403);
  assert.equal(disabled.body.code, "COD_NOT_AVAILABLE");
  assert.ok(disabled.body.reasons.includes("store-settings-cod-disabled"));

  fixtureDb.storeSettings = updateStoreSettings(fixtureDb, {
    codEnabled: true,
    codMaxAmount: 1000
  }).settings;
  const overLimit = await place({});
  assert.equal(overLimit.response.status, 403);
  assert.equal(overLimit.body.code, "COD_NOT_AVAILABLE");
  assert.ok(overLimit.body.reasons.includes("store-settings-cod-limit"));
  assert.equal(fixtureDb.orders.length, 0);

  const prepaid = await postJson("/api/orders", {
    shippingAddress: "42 MG Road, Bengaluru 560001",
    paymentMethod: "upi",
    items: [{ productId: PHONE_ID, quantity: 1 }]
  }, headers);
  assert.equal(prepaid.response.status, 201, JSON.stringify(prepaid.body));
});

/* --------------------------------------------------------------------------
   4. Server-backed EMI calculator
   -------------------------------------------------------------------------- */
test("phase109: EMI calculate, offers, eligibility and mandates are deterministic", async () => {
  const banks = await fetchJson("/api/emi/banks");
  assert.equal(banks.response.status, 200);
  assert.equal(banks.body.count, 6);
  assert.deepEqual(banks.body.supportedTenures, [3, 6, 9, 12, 18, 24]);

  const calc = await postJson("/api/emi/calculate", {
    principal: 60000,
    annualRate: 13.5,
    tenureMonths: 9,
    bankCode: "HDFC"
  });
  assert.equal(calc.response.status, 200, JSON.stringify(calc.body));
  const hdfc = emiEngine.getBankByCode("HDFC");
  const effective = (hdfc.baseRateHundredths - 25) / 100;
  const expected = emiEngine.calculateEmi({ principal: 60000, annualRate: effective, tenureMonths: 9 });
  assert.equal(calc.body.plan.monthlyInstallment, expected.monthlyInstallment);
  assert.equal(calc.body.plan.totalAmount, expected.monthlyInstallment * 9);
  assert.equal(calc.body.schedule.length, 9);
  assert.equal(calc.body.schedule[8].isLast, true);
  assert.equal(calc.body.zeroCostEligible, true);

  const invalidPrincipal = await postJson("/api/emi/calculate", { principal: 5000, annualRate: 12, tenureMonths: 9 });
  assert.equal(invalidPrincipal.response.status, 400);
  assert.equal(invalidPrincipal.body.code, "INVALID_EMI_INPUT");

  const ineligibleBank = await postJson("/api/emi/calculate", {
    principal: 10000,
    annualRate: 13,
    tenureMonths: 24,
    bankCode: "KOTAK"
  });
  assert.equal(ineligibleBank.response.status, 400);
  assert.equal(ineligibleBank.body.code, "EMI_BANK_NOT_ELIGIBLE");

  const offers = await fetchJson("/api/emi/offers?principal=120000&tenureMonths=6");
  assert.equal(offers.response.status, 200, JSON.stringify(offers.body));
  assert.ok(offers.body.count >= 3);
  const rates = offers.body.offers.map((offer) => offer.effectiveRate);
  assert.deepEqual(rates, rates.slice().sort((a, b) => a - b));
  assert.ok(offers.body.offers.some((offer) => offer.bankCode === "SBI" && offer.zeroCostEligible === true));

  const eligible = await postJson("/api/emi/eligibility", {
    pan: "ABCDE1234F",
    phone: "9876543210",
    email: "buyer@electromart.test",
    amount: 60000
  });
  assert.equal(eligible.response.status, 200);
  assert.equal(eligible.body.ok, true);
  assert.equal(typeof eligible.body.eligible, "boolean");
  assert.equal(eligible.body.creditLimit, emiEngine.creditLimitForPan("ABCDE1234F"));

  const badEligibility = await postJson("/api/emi/eligibility", {
    pan: "BAD",
    phone: "123",
    email: "not-an-email",
    amount: 500
  });
  assert.equal(badEligibility.response.status, 200);
  assert.equal(badEligibility.body.eligible, false);
  assert.equal(badEligibility.body.reasonKey, "emi_eligibility_bad_pan");

  const mandatePayload = {
    bankCode: "HDFC",
    accountNumber: "50100123456789",
    ifsc: "HDFC0001234",
    maxAmount: 65000,
    frequency: "monthly"
  };
  const mandate = await postJson("/api/emi/mandate", mandatePayload);
  assert.equal(mandate.response.status, 200, JSON.stringify(mandate.body));
  assert.match(mandate.body.mandateId, /^EM-MND-[0-9A-Z]{6}$/);
  const repeat = await postJson("/api/emi/mandate", mandatePayload);
  assert.equal(repeat.body.mandateId, mandate.body.mandateId, "mandate ID is deterministic");

  const mismatch = await postJson("/api/emi/mandate", {
    ...mandatePayload,
    ifsc: "ICIC0001234"
  });
  assert.equal(mismatch.response.status, 400);
  assert.equal(mismatch.body.reasonKey, "emi_mandate_bank_mismatch");
});

/* --------------------------------------------------------------------------
   5. Flash deal scheduler & atomic claims
   -------------------------------------------------------------------------- */
test("phase109: admin flash deal validation and lifecycle", async () => {
  const now = Date.now();
  const payload = {
    productId: PHONE_ID,
    title: "ElectroMart Midnight Flash",
    subtitle: "Two hours only",
    dealPrice: 4999,
    stockTotal: 2,
    perUserLimit: 1,
    startsAt: new Date(now - 60000).toISOString(),
    endsAt: new Date(now + 3600000).toISOString(),
    active: true
  };

  const noAuth = await postJson("/api/admin/flash-deals", payload);
  assert.equal(noAuth.response.status, 401);
  const noMfa = await postJson("/api/admin/flash-deals", payload, authHeaders(ADMIN_ID));
  assert.equal(noMfa.response.status, 403);
  assert.equal(noMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const badWindow = await postJson("/api/admin/flash-deals", {
    ...payload,
    endsAt: new Date(now - 120000).toISOString()
  }, adminMfaHeaders());
  assert.equal(badWindow.response.status, 400);
  assert.equal(badWindow.body.code, "INVALID_FLASH_DEAL");

  const tooMuchStock = await postJson("/api/admin/flash-deals", {
    ...payload,
    stockTotal: 51
  }, adminMfaHeaders());
  assert.equal(tooMuchStock.response.status, 400);
  assert.match(tooMuchStock.body.message, /cannot exceed/i);

  const badPrice = await postJson("/api/admin/flash-deals", {
    ...payload,
    dealPrice: 6000
  }, adminMfaHeaders());
  assert.equal(badPrice.response.status, 400);

  const created = await postJson("/api/admin/flash-deals", payload, adminMfaHeaders());
  assert.equal(created.response.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.deal.status, "live");
  assert.equal(created.body.deal.stockRemaining, 2);
  assert.equal(created.body.deal.currency, "INR");
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "flash_deal_created"));

  const overlap = await postJson("/api/admin/flash-deals", {
    ...payload,
    title: "Overlapping deal"
  }, adminMfaHeaders());
  assert.equal(overlap.response.status, 400);
  assert.match(overlap.body.message, /overlapping/i);

  const list = await fetchJson("/api/admin/flash-deals", { headers: adminMfaHeaders() });
  assert.equal(list.response.status, 200);
  assert.equal(list.body.count, 1);

  const publicList = await fetchJson("/api/flash-deals");
  assert.equal(publicList.response.status, 200);
  assert.equal(publicList.body.count, 1);
  assert.equal(publicList.body.deals[0].productId, PHONE_ID);
  assert.equal(publicList.body.deals[0].availableProductStock, 50);

  const patched = await patchJson(`/api/admin/flash-deals/${created.body.deal.id}`, {
    active: false
  }, adminMfaHeaders());
  assert.equal(patched.response.status, 200, JSON.stringify(patched.body));
  assert.equal(patched.body.deal.active, false);

  const publicAfter = await fetchJson("/api/flash-deals");
  assert.equal(publicAfter.body.count, 0);

  const deleted = await deleteJson(`/api/admin/flash-deals/${created.body.deal.id}`, adminMfaHeaders());
  assert.equal(deleted.response.status, 200);
  assert.equal(fixtureDb.flashDeals.length, 0);
});

test("phase109: flash deal claims enforce per-user limit and stock", async () => {
  const now = Date.now();
  const created = await postJson("/api/admin/flash-deals", {
    productId: PHONE_ID,
    title: "ElectroMart Midnight Flash",
    dealPrice: 4999,
    stockTotal: 2,
    perUserLimit: 1,
    startsAt: new Date(now - 60000).toISOString(),
    endsAt: new Date(now + 3600000).toISOString(),
    active: true
  }, adminMfaHeaders());
  const dealId = created.body.deal.id;

  const anonymous = await postJson(`/api/flash-deals/${dealId}/claim`, { quantity: 1 });
  assert.equal(anonymous.response.status, 401);

  const first = await postJson(`/api/flash-deals/${dealId}/claim`, { quantity: 1 }, authHeaders(OWNER_ID));
  assert.equal(first.response.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.deal.stockRemaining, 1);
  assert.equal(first.body.productStock, 49);
  assert.equal(fixtureDb.products.find((product) => product.id === PHONE_ID).stock, 49);
  assert.equal(fixtureDb.flashDealClaims.length, 1);

  const repeat = await postJson(`/api/flash-deals/${dealId}/claim`, { quantity: 1 }, authHeaders(OWNER_ID));
  assert.equal(repeat.response.status, 429);
  assert.equal(repeat.body.code, "FLASH_DEAL_LIMIT_REACHED");
  assert.equal(fixtureDb.flashDealClaims.length, 1);

  const rival = await postJson(`/api/flash-deals/${dealId}/claim`, { quantity: 1 }, authHeaders(RIVAL_ID));
  assert.equal(rival.response.status, 201, JSON.stringify(rival.body));
  assert.equal(rival.body.deal.stockRemaining, 0);
  assert.equal(fixtureDb.products.find((product) => product.id === PHONE_ID).stock, 48);

  const soldOut = await postJson(`/api/flash-deals/${dealId}/claim`, { quantity: 1 }, authHeaders(THIRD_ID));
  assert.equal(soldOut.response.status, 409);
  assert.equal(soldOut.body.code, "FLASH_DEAL_SOLD_OUT");
  assert.equal(fixtureDb.products.find((product) => product.id === PHONE_ID).stock, 48);
});

test("phase109: concurrent flash claims for the last unit are atomic", async () => {
  const now = Date.now();
  const created = await postJson("/api/admin/flash-deals", {
    productId: PHONE_ID,
    title: "ElectroMart Last Unit",
    dealPrice: 4999,
    stockTotal: 1,
    perUserLimit: 1,
    startsAt: new Date(now - 60000).toISOString(),
    endsAt: new Date(now + 3600000).toISOString(),
    active: true
  }, adminMfaHeaders());
  const dealId = created.body.deal.id;

  const [left, right] = await Promise.all([
    postJson(`/api/flash-deals/${dealId}/claim`, { quantity: 1 }, authHeaders(OWNER_ID)),
    postJson(`/api/flash-deals/${dealId}/claim`, { quantity: 1 }, authHeaders(RIVAL_ID))
  ]);
  const statuses = [left.response.status, right.response.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [201, 409]);
  const persistedDeal = fixtureDb.flashDeals.find((deal) => deal.id === dealId);
  assert.equal(persistedDeal.stockClaimed, 1);
  assert.equal(fixtureDb.flashDealClaims.length, 1);
  assert.equal(fixtureDb.products.find((product) => product.id === PHONE_ID).stock, 49);
});
