/* ==========================================================================
   ElectroMart - Phase 124 B2B corporate growth, festive bundles & attribution
   --------------------------------------------------------------------------
   Locks the Phase 124 release contract:

     1. Corporate onboarding with GSTIN validation, buyer seats and role-based
        seat management (owner protected, max 10 active seats).
     2. Credit-terms request flow (requested / approved / rejected / cancelled)
        with admin-only step-up 2FA review and audit trail.
     3. B2B tiered price-list CSV in INR (₹) with formula-injection defense,
        no-store headers and buyer/admin exports.
     4. Campaign/coupon ROI attribution from revenue-eligible orders with
        stacked-coupon discount splitting and INR formatting.
     5. Localized festive bundle metadata across all 11 Indian languages and
        matching translations.js keys.
     6. Route ordering, registry, brand safety and admin audit guarantees.

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const REPO_ROOT = path.join(__dirname, "..", "..");
const readRoot = (file) => fs.readFileSync(path.join(REPO_ROOT, file), "utf8");
const readBackend = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart|snapdeal|meesho|ajio)\b/i;
const INR = "\u20b9";
const LANGUAGES = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const PHASE124_I18N_KEYS = [
  "b2b_growth_title",
  "b2b_growth_subtitle",
  "b2b_growth_price_list_cta",
  "b2b_growth_credit_terms_cta",
  "b2b_growth_seat_management",
  "b2b_growth_attribution_title",
  "festive_bundle_section_title",
  "festive_bundle_badge",
  "festive_bundle_quote_cta",
  "festive_bundle_gst_note"
];

const OWNER_ID = "phase124-owner";
const OWNER_EMAIL = "owner.phase124@electromart.test";
const BUYER_ID = "phase124-buyer";
const BUYER_EMAIL = "buyer.phase124@electromart.test";
const FINANCE_ID = "phase124-finance";
const FINANCE_EMAIL = "finance.phase124@electromart.test";
const OUTSIDER_ID = "phase124-outsider";
const OUTSIDER_EMAIL = "outsider.phase124@electromart.test";
const ADMIN_ID = "phase124-admin";
const ADMIN_EMAIL = "admin.phase124@electromart.test";
const OWNER_GSTIN = "07ABCDE1234F1Z5";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase124-b2b-growth-jwt-secret-2026-abcdefghij",
  PII_ENCRYPTION_KEY: "phase124-b2b-growth-pii-key-2026-abcdefghij",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase124growth1234",
  RAZORPAY_KEY_SECRET: "phase124-b2b-growth-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase124-b2b-growth-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase124-b2b-growth-otp-pepper-2026-abcdefghij",
  PHONE_VERIFICATION_MODE: "simulated",
  ORDER_NOTIFICATION_EMAIL_MODE: "simulated",
  ORDER_NOTIFICATION_SMS_MODE: "simulated",
  ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated",
  ALLOW_PASSWORD_AUTH_FALLBACK: "false",
  ALLOW_SEEDED_DEMO_USERS: "false",
  GOOGLE_DRIVE_SERVICE_ACCOUNT_EMAIL: "",
  GOOGLE_DRIVE_PRIVATE_KEY: "",
  GOOGLE_DRIVE_PARENT_FOLDER_ID: "",
  GOOGLE_DRIVE_CATEGORY_FOLDER_MAP_JSON: "",
  SELLER_OPS_DIGEST_AUTOMATION_ENABLED: "false",
  SELLER_OPS_DIGEST_RUN_ON_START: "false",
  TELEMETRY_PERSISTENCE: "disabled"
};

const previousEnv = {};
Object.keys(ENV_OVERRIDES).forEach((key) => {
  previousEnv[key] = process.env[key];
  process.env[key] = ENV_OVERRIDES[key];
});

const {
  FESTIVE_BUNDLES,
  MAX_CORPORATE_SEATS,
  SUPPORTED_GROWTH_LANGUAGES,
  getFestiveBundleMeta,
  listFestiveBundles,
  normalizeGrowthLanguage
} = require("../src/lib/b2bGrowthEngine");
const { escapeCsvCell } = require("../src/lib/sellerFinanceEngine");
const { shouldBypassGlobalWriteLock } = require("../src/middleware/writeLockMiddleware");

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
    createdAt: "2025-01-01T00:00:00.000Z"
  };
}

function buildFixtureDb() {
  return {
    users: [
      buildUser(OWNER_ID, "Phase 124 Owner", OWNER_EMAIL, "customer", "+919800012501"),
      buildUser(BUYER_ID, "Phase 124 Buyer", BUYER_EMAIL, "customer", "+919800012502"),
      buildUser(FINANCE_ID, "Phase 124 Finance", FINANCE_EMAIL, "customer", "+919800012503"),
      buildUser(OUTSIDER_ID, "Phase 124 Outsider", OUTSIDER_EMAIL, "customer", "+919800012504"),
      buildUser(ADMIN_ID, "Phase 124 Admin", ADMIN_EMAIL, "admin", "+919800012505")
    ],
    products: [
      {
        id: "p124-laptop-formula",
        sku: "EM-P124-FORM",
        name: "=SUM(A1)",
        brand: "ElectroMart",
        category: "laptop",
        segment: "b2b",
        price: 50000,
        gstRate: 0.18,
        moq: 10,
        status: "active"
      },
      {
        id: "p124-laptop-pro",
        sku: "EM-P124-PRO",
        name: "ElectroMart Pro, 14\" Laptop",
        brand: "ElectroMart",
        category: "laptop",
        segment: "b2b",
        price: 75000,
        gstRate: 0.18,
        moq: 5,
        status: "active"
      },
      {
        id: "p124-audio-plus",
        sku: "EM-P124-AUD",
        name: "+1 Free ElectroMart Audio Offer",
        brand: "ElectroMart",
        category: "audio",
        segment: "b2b",
        price: 2000,
        gstRate: 0.18,
        moq: 20,
        status: "active"
      },
      {
        id: "p124-mobile",
        sku: "EM-P124-MOB",
        name: "ElectroMart Nova 5G Smartphone",
        brand: "ElectroMart",
        category: "mobile",
        segment: "b2c",
        price: 15000,
        gstRate: 0.12,
        moq: 1,
        status: "active"
      },
      {
        id: "p124-archived",
        sku: "EM-P124-ARC",
        name: "ElectroMart Archived Display",
        brand: "ElectroMart",
        category: "monitor",
        segment: "b2b",
        price: 9999,
        gstRate: 0.18,
        moq: 1,
        status: "archived"
      }
    ],
    orders: [
      {
        id: "p124-order-1",
        subtotal: 50000,
        discount: 5000,
        couponCode: "ELECTRO10",
        status: "delivered",
        paymentStatus: "paid",
        items: [{ name: "ElectroMart Pro Laptop", quantity: 2, price: 25000, lineTotal: 50000 }],
        createdAt: "2026-12-01T05:00:00.000Z"
      },
      {
        id: "p124-order-2",
        subtotal: 20000,
        discount: 1000,
        couponCode: "ELECTRO10,FESTIVE500",
        status: "shipped",
        paymentStatus: "paid",
        items: [{ name: "ElectroMart Monitor", quantity: 4, price: 5000, lineTotal: 20000 }],
        createdAt: "2026-12-02T05:00:00.000Z"
      },
      {
        id: "p124-order-3",
        subtotal: 10000,
        discount: 500,
        couponCode: "electro10, festive500, freeship",
        status: "delivered",
        paymentStatus: "paid",
        items: [{ name: "ElectroMart Audio", quantity: 3, price: 3333.33, lineTotal: 10000 }],
        createdAt: "2026-12-03T05:00:00.000Z"
      },
      {
        id: "p124-order-4",
        subtotal: 8000,
        discount: 0,
        status: "delivered",
        paymentStatus: "paid",
        items: [{ name: "ElectroMart Accessory", quantity: 1, price: 8000, lineTotal: 8000 }],
        createdAt: "2026-12-04T05:00:00.000Z"
      },
      {
        id: "p124-order-5",
        subtotal: 12000,
        discount: 1200,
        couponCode: "B2BGROW15",
        status: "delivered",
        paymentStatus: "paid",
        items: [{ name: "ElectroMart Router", quantity: 2, price: 6000, lineTotal: 12000 }],
        createdAt: "2026-12-05T05:00:00.000Z"
      },
      {
        id: "p124-order-cancelled",
        subtotal: 99999,
        discount: 9999,
        couponCode: "ELECTRO10",
        status: "cancelled",
        paymentStatus: "pending",
        items: [{ name: "Cancelled", quantity: 9, price: 11111, lineTotal: 99999 }],
        createdAt: "2026-12-06T05:00:00.000Z"
      },
      {
        id: "p124-order-refunded",
        subtotal: 50000,
        discount: 5000,
        couponCode: "FESTIVE500",
        status: "delivered",
        paymentStatus: "refunded",
        items: [{ name: "Refunded", quantity: 5, price: 10000, lineTotal: 50000 }],
        createdAt: "2026-12-07T05:00:00.000Z"
      },
      {
        id: "p124-order-returned",
        subtotal: 7000,
        discount: 100,
        couponCode: "FREESHIP",
        status: "returned",
        paymentStatus: "paid",
        items: [{ name: "Returned", quantity: 1, price: 7000, lineTotal: 7000 }],
        createdAt: "2026-12-08T05:00:00.000Z"
      },
      {
        id: "p124-order-failed",
        subtotal: 9000,
        discount: 900,
        couponCode: "ELECTRO10",
        status: "failed",
        paymentStatus: "pending",
        items: [{ name: "Failed", quantity: 1, price: 9000, lineTotal: 9000 }],
        createdAt: "2026-12-09T05:00:00.000Z"
      },
      {
        id: "p124-order-partial-refund",
        subtotal: 3000,
        discount: 300,
        couponCode: "ELECTRO10",
        status: "delivered",
        paymentStatus: "paid",
        refundStatus: "partial_refund",
        items: [{ name: "Partial refund", quantity: 1, price: 3000, lineTotal: 3000 }],
        createdAt: "2026-12-10T05:00:00.000Z"
      }
    ],
    coupons: [],
    adminAuditTrail: [],
    corporateAccounts: [],
    corporateCreditTerms: []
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

function adminHeaders(extra = {}) {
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
  return { response, body, text };
}

async function fetchText(urlPath, options = {}) {
  const response = await fetch(`${baseUrl}${urlPath}`, options);
  const text = await response.text();
  return { response, text };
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

async function onboard(overrides = {}) {
  const result = await postJson("/api/corporate/growth/accounts", {
    companyName: "ElectroMart Phase 124 Enterprises",
    gstin: OWNER_GSTIN,
    contactName: "Phase 124 Owner",
    contactEmail: OWNER_EMAIL,
    contactPhone: "+919800012501",
    industry: "IT Hardware",
    ...overrides
  }, authHeaders(OWNER_ID));
  assert.equal(result.response.status, 201, JSON.stringify(result.body));
  return result.body.account;
}

function loadTranslations() {
  const code = readRoot("translations.js");
  const store = { electromart_lang_v1: "en" };
  const storage = {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null;
    },
    setItem(key, value) {
      store[key] = String(value);
    },
    removeItem(key) {
      delete store[key];
    }
  };
  const mockDoc = {
    readyState: "complete",
    documentElement: { lang: "en", dir: "ltr", setAttribute() {} },
    body: {},
    querySelectorAll() {
      return [];
    },
    querySelector() {
      return null;
    },
    getElementById() {
      return null;
    },
    addEventListener() {}
  };
  const mockWindow = {
    location: { pathname: "/", href: "https://electromart.in/" },
    localStorage: storage
  };
  const factory = new Function("window", "document", "localStorage", code);
  factory(mockWindow, mockDoc, storage);
  assert.ok(mockWindow.EM_TRANSLATIONS, "translations.js must expose window.EM_TRANSLATIONS");
  return mockWindow;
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

test("Phase 124 festive bundle metadata is localized across all 11 Indian languages", () => {
  assert.deepEqual(SUPPORTED_GROWTH_LANGUAGES, LANGUAGES);
  assert.equal(normalizeGrowthLanguage("hi-IN"), "hi");
  assert.equal(normalizeGrowthLanguage("de"), "en");
  assert.equal(FESTIVE_BUNDLES.length, 3);

  LANGUAGES.forEach((lang) => {
    const catalog = listFestiveBundles(lang);
    assert.equal(catalog.ok, true);
    assert.equal(catalog.currency, "INR");
    assert.equal(catalog.language, lang);
    assert.equal(catalog.count, 3);
    assert.ok(catalog.sectionTitle && catalog.sectionTitle.trim().length > 0, `sectionTitle for ${lang}`);
    catalog.bundles.forEach((bundle) => {
      assert.equal(bundle.language, lang);
      assert.equal(bundle.currency, "INR");
      assert.ok(bundle.name.trim().length > 0, `bundle name for ${lang}`);
      assert.ok(bundle.tagline.trim().length > 0, `bundle tagline for ${lang}`);
      assert.ok(bundle.badge.includes(`${bundle.discountPercent}%`), `badge percent for ${lang}`);
      assert.ok(bundle.badge.includes(`${bundle.minUnits}+`), `badge units for ${lang}`);
      assert.ok(bundle.startingAtFormatted.startsWith(INR), `INR formatting for ${lang}`);
      assert.ok(bundle.cta.trim().length > 0);
      assert.ok(bundle.gstNote.trim().length > 0);
      assert.ok(Array.isArray(bundle.categories) && bundle.categories.length > 0);
    });
  });

  const hindiCatalog = listFestiveBundles("hi");
  const first = hindiCatalog.bundles[0];
  assert.equal(first.id, "diwali-workstation-pack");
  assert.notEqual(first.name, listFestiveBundles("en").bundles[0].name);
  assert.equal(getFestiveBundleMeta(first.id, "hi").name, first.name);
  assert.equal(getFestiveBundleMeta("missing-bundle", "hi"), null);
  assert.equal(listFestiveBundles("unknown").language, "en");

  const mockWindow = loadTranslations();
  const translations = mockWindow.EM_TRANSLATIONS;
  assert.ok(mockWindow.PHASE124_B2B_GROWTH_I18N, "Phase 124 i18n payload must be exposed");
  LANGUAGES.forEach((lang) => {
    assert.ok(translations[lang], `translations.${lang} must exist`);
    PHASE124_I18N_KEYS.forEach((key) => {
      assert.equal(
        typeof translations[lang][key],
        "string",
        `${lang}.${key} must be a translated string`
      );
      assert.ok(translations[lang][key].trim().length > 0, `${lang}.${key} must not be empty`);
      assert.equal(
        translations[lang][key],
        mockWindow.PHASE124_B2B_GROWTH_I18N[lang][key],
        `${lang}.${key} must match Phase 124 dictionary`
      );
    });
    const catalog = listFestiveBundles(lang);
    assert.equal(translations[lang].festive_bundle_section_title, catalog.sectionTitle);
    assert.equal(translations[lang].festive_bundle_quote_cta, catalog.bundles[0].cta);
    assert.equal(translations[lang].festive_bundle_gst_note, catalog.bundles[0].gstNote);
    assert.ok(translations[lang].festive_bundle_badge.includes("{percent}"));
    assert.ok(translations[lang].festive_bundle_badge.includes("{units}"));
  });

  for (const file of [
    "backend/src/lib/b2bGrowthEngine.js",
    "backend/src/routes/corporateGrowthRoutes.js",
    "backend/src/routes/adminB2bGrowthRoutes.js"
  ]) {
    const source = readRoot(file);
    assert.doesNotMatch(source, FORBIDDEN_BRAND, `${file} must stay pure ElectroMart`);
  }
  const translationsSource = readRoot("translations.js");
  const phase124Start = translationsSource.indexOf("const PHASE124_B2B_GROWTH_I18N");
  assert.ok(phase124Start > 0, "Phase 124 i18n block must exist in translations.js");
  const phase124Block = translationsSource.slice(phase124Start);
  assert.doesNotMatch(phase124Block, FORBIDDEN_BRAND, "Phase 124 translations must stay pure ElectroMart");
});

test("Phase 124 corporate onboarding, buyer seats and role-based access work end to end", async () => {
  const publicBundles = await fetchJson("/api/corporate/growth/festive-bundles?lang=ta");
  assert.equal(publicBundles.response.status, 200);
  assert.equal(publicBundles.response.headers.get("cache-control"), "no-store");
  assert.equal(publicBundles.body.language, "ta");
  assert.equal(publicBundles.body.count, 3);

  const anonymous = await fetchJson("/api/corporate/growth/accounts");
  assert.equal(anonymous.response.status, 401);

  const invalid = await postJson("/api/corporate/growth/accounts", {
    companyName: "A",
    gstin: "INVALID",
    contactEmail: "bad-email",
    contactPhone: "123"
  }, authHeaders(OWNER_ID));
  assert.equal(invalid.response.status, 400);
  assert.equal(invalid.body.ok, false);
  assert.equal(invalid.body.code, "INVALID_CORPORATE_ACCOUNT");
  assert.ok(Array.isArray(invalid.body.errors) && invalid.body.errors.length >= 4);

  const account = await onboard();
  assert.match(account.id, /^EM-CORP-[A-F0-9]{12}$/);
  assert.equal(account.status, "active");
  assert.equal(account.currency, "INR");
  assert.equal(account.gstin, OWNER_GSTIN);
  assert.equal(account.seatCount, 1);
  assert.equal(account.seats.length, 1);
  assert.equal(account.seats[0].role, "owner");
  assert.equal(account.seats[0].userId, OWNER_ID);
  const ownerSeatId = account.seats[0].id;
  assert.ok(ownerSeatId);

  const duplicateGstin = await postJson("/api/corporate/growth/accounts", {
    companyName: "Duplicate GSTIN Traders",
    gstin: OWNER_GSTIN,
    contactEmail: BUYER_EMAIL,
    contactPhone: "+919800012502"
  }, authHeaders(OWNER_ID));
  assert.equal(duplicateGstin.response.status, 409);
  assert.equal(duplicateGstin.body.code, "GSTIN_ALREADY_REGISTERED");

  const buyerSeatResult = await postJson(`/api/corporate/growth/accounts/${account.id}/seats`, {
    name: "Phase 124 Buyer",
    email: BUYER_EMAIL,
    role: "buyer"
  }, authHeaders(OWNER_ID));
  assert.equal(buyerSeatResult.response.status, 201);
  assert.equal(buyerSeatResult.response.headers.get("cache-control"), "no-store");
  assert.equal(buyerSeatResult.body.seat.userId, BUYER_ID);
  assert.equal(buyerSeatResult.body.seat.status, "active");
  const buyerSeatId = buyerSeatResult.body.seat.id;

  const financeSeatResult = await postJson(`/api/corporate/growth/accounts/${account.id}/seats`, {
    name: "Phase 124 Finance",
    email: FINANCE_EMAIL,
    role: "finance"
  }, authHeaders(OWNER_ID));
  assert.equal(financeSeatResult.response.status, 201);
  assert.equal(financeSeatResult.body.seat.role, "finance");

  const duplicateSeat = await postJson(`/api/corporate/growth/accounts/${account.id}/seats`, {
    name: "Duplicate Buyer",
    email: BUYER_EMAIL,
    role: "buyer"
  }, authHeaders(OWNER_ID));
  assert.equal(duplicateSeat.response.status, 409);
  assert.equal(duplicateSeat.body.code, "SEAT_ALREADY_EXISTS");

  const buyerCannotManage = await postJson(`/api/corporate/growth/accounts/${account.id}/seats`, {
    name: "Unauthorized Seat",
    email: "new.phase124@electromart.test",
    role: "buyer"
  }, authHeaders(BUYER_ID));
  assert.equal(buyerCannotManage.response.status, 403);
  assert.equal(buyerCannotManage.body.code, "CORPORATE_SEAT_FORBIDDEN");

  const outsiderView = await fetchJson(`/api/corporate/growth/accounts/${account.id}`, {
    headers: authHeaders(OUTSIDER_ID)
  });
  assert.equal(outsiderView.response.status, 403);
  assert.equal(outsiderView.body.code, "CORPORATE_ACCOUNT_FORBIDDEN");

  const outsiderList = await fetchJson("/api/corporate/growth/accounts", {
    headers: authHeaders(OUTSIDER_ID)
  });
  assert.equal(outsiderList.response.status, 200);
  assert.equal(outsiderList.body.count, 0);
  assert.deepEqual(outsiderList.body.accounts, []);

  const ownerProtected = await patchJson(
    `/api/corporate/growth/accounts/${account.id}/seats/${ownerSeatId}`,
    { role: "admin" },
    authHeaders(OWNER_ID)
  );
  assert.equal(ownerProtected.response.status, 409);
  assert.equal(ownerProtected.body.code, "OWNER_SEAT_PROTECTED");

  const ownerProtectedDelete = await fetchJson(
    `/api/corporate/growth/accounts/${account.id}/seats/${ownerSeatId}`,
    { method: "DELETE", headers: authHeaders(OWNER_ID) }
  );
  assert.equal(ownerProtectedDelete.response.status, 409);
  assert.equal(ownerProtectedDelete.body.code, "OWNER_SEAT_PROTECTED");

  const promoteBuyer = await patchJson(
    `/api/corporate/growth/accounts/${account.id}/seats/${buyerSeatId}`,
    { role: "admin" },
    authHeaders(OWNER_ID)
  );
  assert.equal(promoteBuyer.response.status, 200);
  assert.equal(promoteBuyer.body.seat.role, "admin");

  const financeCannotManage = await postJson(`/api/corporate/growth/accounts/${account.id}/seats`, {
    name: "Finance Added Seat",
    email: "finance-added.phase124@electromart.test",
    role: "buyer"
  }, authHeaders(FINANCE_ID));
  assert.equal(financeCannotManage.response.status, 403);
  assert.equal(financeCannotManage.body.code, "CORPORATE_SEAT_FORBIDDEN");

  const adminSeatAdds = await postJson(`/api/corporate/growth/accounts/${account.id}/seats`, {
    name: "Invited Buyer",
    email: "invited.phase124@electromart.test",
    role: "buyer"
  }, authHeaders(BUYER_ID));
  assert.equal(adminSeatAdds.response.status, 201);
  assert.equal(adminSeatAdds.body.seat.status, "invited");
  const invitedSeatId = adminSeatAdds.body.seat.id;

  const adminSeatRevokes = await fetchJson(
    `/api/corporate/growth/accounts/${account.id}/seats/${invitedSeatId}`,
    { method: "DELETE", headers: authHeaders(BUYER_ID) }
  );
  assert.equal(adminSeatRevokes.response.status, 200);
  assert.equal(adminSeatRevokes.body.seat.status, "revoked");
  assert.ok(adminSeatRevokes.body.seat.revokedAt);

  // Owner + buyer/admin + finance = 3 non-revoked seats. Add 7 more to hit 10.
  for (let index = 1; index <= MAX_CORPORATE_SEATS - 3; index += 1) {
    const added = await postJson(`/api/corporate/growth/accounts/${account.id}/seats`, {
      name: `Invited Seat ${index}`,
      email: `seat${index}.phase124@electromart.test`,
      role: "buyer"
    }, authHeaders(OWNER_ID));
    assert.equal(added.response.status, 201, JSON.stringify(added.body));
  }
  const overLimit = await postJson(`/api/corporate/growth/accounts/${account.id}/seats`, {
    name: "Extra Seat",
    email: "overlimit.phase124@electromart.test",
    role: "buyer"
  }, authHeaders(OWNER_ID));
  assert.equal(overLimit.response.status, 409);
  assert.equal(overLimit.body.code, "SEAT_LIMIT_REACHED");

  const ownerView = await fetchJson(`/api/corporate/growth/accounts/${account.id}`, {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(ownerView.response.status, 200);
  assert.equal(ownerView.response.headers.get("cache-control"), "no-store");
  assert.equal(ownerView.body.account.seatCount, MAX_CORPORATE_SEATS);

  const ownerList = await fetchJson("/api/corporate/growth/accounts", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(ownerList.response.status, 200);
  assert.equal(ownerList.body.count, 1);
  assert.equal(ownerList.body.accounts[0].id, account.id);

  const stored = fixtureDb.corporateAccounts.find((entry) => entry.id === account.id);
  assert.ok(stored, "corporate account must be persisted in db.corporateAccounts");
  assert.equal(stored.seats.length, 11, "revoked seat remains in history");
});

test("Phase 124 credit-terms requests require role access and 2FA admin review with audit", async () => {
  const account = await onboard();
  await postJson(`/api/corporate/growth/accounts/${account.id}/seats`, {
    name: "Phase 124 Buyer",
    email: BUYER_EMAIL,
    role: "buyer"
  }, authHeaders(OWNER_ID));
  await postJson(`/api/corporate/growth/accounts/${account.id}/seats`, {
    name: "Phase 124 Finance",
    email: FINANCE_EMAIL,
    role: "finance"
  }, authHeaders(OWNER_ID));

  const buyerForbidden = await postJson(
    `/api/corporate/growth/accounts/${account.id}/credit-terms`,
    { requestedLimitInr: 500000, requestedTermDays: 30 },
    authHeaders(BUYER_ID)
  );
  assert.equal(buyerForbidden.response.status, 403);
  assert.equal(buyerForbidden.body.code, "CREDIT_TERMS_FORBIDDEN");

  const invalidLimit = await postJson(
    `/api/corporate/growth/accounts/${account.id}/credit-terms`,
    { requestedLimitInr: 5000, requestedTermDays: 30 },
    authHeaders(FINANCE_ID)
  );
  assert.equal(invalidLimit.response.status, 400);
  assert.equal(invalidLimit.body.code, "INVALID_CREDIT_TERMS_REQUEST");

  const created = await postJson(
    `/api/corporate/growth/accounts/${account.id}/credit-terms`,
    {
      requestedLimitInr: 500000,
      requestedTermDays: 30,
      purchaseOrderRef: "PO-124-001",
      businessNote: "Q3 laptop refresh for 120 employees."
    },
    authHeaders(FINANCE_ID)
  );
  assert.equal(created.response.status, 201);
  assert.equal(created.response.headers.get("cache-control"), "no-store");
  assert.equal(created.body.request.status, "requested");
  assert.equal(created.body.request.requestedLimitInr, 500000);
  assert.equal(created.body.request.requestedLimitFormatted, `${INR}5,00,000`);
  assert.equal(created.body.request.requestedBy, FINANCE_ID);
  assert.equal(created.body.request.purchaseOrderRef, "PO-124-001");
  const firstRequestId = created.body.request.id;

  const pendingDuplicate = await postJson(
    `/api/corporate/growth/accounts/${account.id}/credit-terms`,
    { requestedLimitInr: 200000, requestedTermDays: 15 },
    authHeaders(OWNER_ID)
  );
  assert.equal(pendingDuplicate.response.status, 409);
  assert.equal(pendingDuplicate.body.code, "CREDIT_TERMS_REQUEST_PENDING");

  const buyerList = await fetchJson(
    `/api/corporate/growth/accounts/${account.id}/credit-terms`,
    { headers: authHeaders(BUYER_ID) }
  );
  assert.equal(buyerList.response.status, 200);
  assert.equal(buyerList.body.count, 1);
  assert.equal(buyerList.body.requests[0].id, firstRequestId);

  const outsiderList = await fetchJson(
    `/api/corporate/growth/accounts/${account.id}/credit-terms`,
    { headers: authHeaders(OUTSIDER_ID) }
  );
  assert.equal(outsiderList.response.status, 403);

  const adminNoAuth = await fetchJson("/api/admin/b2b/growth/credit-terms");
  assert.equal(adminNoAuth.response.status, 401);
  const adminCustomer = await fetchJson("/api/admin/b2b/growth/credit-terms", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(adminCustomer.response.status, 403);
  const adminNoMfa = await fetchJson("/api/admin/b2b/growth/credit-terms", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(adminNoMfa.response.status, 403);
  assert.equal(adminNoMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const adminList = await fetchJson("/api/admin/b2b/growth/credit-terms?status=requested", {
    headers: adminHeaders()
  });
  assert.equal(adminList.response.status, 200);
  assert.equal(adminList.response.headers.get("cache-control"), "no-store");
  assert.equal(adminList.body.count, 1);
  assert.equal(adminList.body.requests[0].id, firstRequestId);
  assert.equal(adminList.body.auditLogged, true);

  const invalidFilter = await fetchJson("/api/admin/b2b/growth/credit-terms?status=bogus", {
    headers: adminHeaders()
  });
  assert.equal(invalidFilter.response.status, 400);
  assert.equal(invalidFilter.body.code, "INVALID_CREDIT_TERMS_FILTER");

  const approved = await postJson(
    `/api/admin/b2b/growth/credit-terms/${firstRequestId}/approve`,
    {
      approvedLimitInr: 450000,
      approvedTermDays: 45,
      note: "Approved after GSTIN and PO verification."
    },
    adminHeaders()
  );
  assert.equal(approved.response.status, 200);
  assert.equal(approved.body.request.status, "approved");
  assert.equal(approved.body.request.approvedLimitInr, 450000);
  assert.equal(approved.body.request.approvedLimitFormatted, `${INR}4,50,000`);
  assert.equal(approved.body.request.approvedTermDays, 45);
  assert.equal(approved.body.request.reviewedBy, ADMIN_ID);
  assert.equal(approved.body.account.creditTerms.approvedLimitInr, 450000);
  assert.equal(approved.body.account.creditTerms.approvedTermDays, 45);
  assert.equal(approved.body.account.creditTerms.requestId, firstRequestId);

  const approveAgain = await postJson(
    `/api/admin/b2b/growth/credit-terms/${firstRequestId}/approve`,
    { approvedLimitInr: 450000, approvedTermDays: 45 },
    adminHeaders()
  );
  assert.equal(approveAgain.response.status, 409);
  assert.equal(approveAgain.body.code, "CREDIT_TERMS_ALREADY_REVIEWED");

  const secondRequest = await postJson(
    `/api/corporate/growth/accounts/${account.id}/credit-terms`,
    { requestedLimitInr: 200000, requestedTermDays: 15, businessNote: "Branch office pilot." },
    authHeaders(OWNER_ID)
  );
  assert.equal(secondRequest.response.status, 201);
  const secondRequestId = secondRequest.body.request.id;

  const rejected = await postJson(
    `/api/admin/b2b/growth/credit-terms/${secondRequestId}/reject`,
    { note: "Insufficient trade references." },
    adminHeaders()
  );
  assert.equal(rejected.response.status, 200);
  assert.equal(rejected.body.request.status, "rejected");
  assert.equal(rejected.body.request.reviewNote, "Insufficient trade references.");
  assert.equal(rejected.body.account.creditTerms.approvedLimitInr, 450000);

  const thirdRequest = await postJson(
    `/api/corporate/growth/accounts/${account.id}/credit-terms`,
    { requestedLimitInr: 100000, requestedTermDays: 30 },
    authHeaders(OWNER_ID)
  );
  assert.equal(thirdRequest.response.status, 201);
  const thirdRequestId = thirdRequest.body.request.id;

  const cancelled = await postJson(
    `/api/corporate/growth/accounts/${account.id}/credit-terms/${thirdRequestId}/cancel`,
    {},
    authHeaders(OWNER_ID)
  );
  assert.equal(cancelled.response.status, 200);
  assert.equal(cancelled.body.request.status, "cancelled");
  assert.equal(cancelled.body.request.cancelledBy, OWNER_ID);
  assert.ok(cancelled.body.request.cancelledAt);

  const approveCancelled = await postJson(
    `/api/admin/b2b/growth/credit-terms/${thirdRequestId}/approve`,
    { approvedLimitInr: 100000, approvedTermDays: 30 },
    adminHeaders()
  );
  assert.equal(approveCancelled.response.status, 409);
  assert.equal(approveCancelled.body.code, "CREDIT_TERMS_ALREADY_REVIEWED");

  const history = await fetchJson(
    `/api/corporate/growth/accounts/${account.id}/credit-terms`,
    { headers: authHeaders(OWNER_ID) }
  );
  assert.equal(history.response.status, 200);
  assert.equal(history.body.count, 3);
  const statusesById = Object.fromEntries(history.body.requests.map((item) => [item.id, item.status]));
  assert.equal(statusesById[firstRequestId], "approved");
  assert.equal(statusesById[secondRequestId], "rejected");
  assert.equal(statusesById[thirdRequestId], "cancelled");

  const invalidStatus = await postJson(
    `/api/admin/b2b/growth/accounts/${account.id}/status`,
    { status: "paused" },
    adminHeaders()
  );
  assert.equal(invalidStatus.response.status, 400);
  assert.equal(invalidStatus.body.code, "INVALID_CORPORATE_STATUS");

  const suspended = await postJson(
    `/api/admin/b2b/growth/accounts/${account.id}/status`,
    { status: "suspended", note: "Compliance review pending." },
    adminHeaders()
  );
  assert.equal(suspended.response.status, 200);
  assert.equal(suspended.body.account.status, "suspended");
  assert.equal(suspended.body.auditLogged, true);

  const suspendedRequest = await postJson(
    `/api/corporate/growth/accounts/${account.id}/credit-terms`,
    { requestedLimitInr: 100000, requestedTermDays: 30 },
    authHeaders(OWNER_ID)
  );
  assert.equal(suspendedRequest.response.status, 409);
  assert.equal(suspendedRequest.body.code, "CORPORATE_ACCOUNT_SUSPENDED");

  const adminAccounts = await fetchJson("/api/admin/b2b/growth/accounts?search=phase%20124", {
    headers: adminHeaders()
  });
  assert.equal(adminAccounts.response.status, 200);
  assert.equal(adminAccounts.response.headers.get("cache-control"), "no-store");
  assert.equal(adminAccounts.body.count, 1);
  assert.equal(adminAccounts.body.accounts[0].id, account.id);
  assert.equal(adminAccounts.body.auditLogged, true);

  const auditKeys = fixtureDb.adminAuditTrail.map((entry) => entry.actionKey);
  for (const expectedKey of [
    "b2b_corporate_accounts_viewed",
    "b2b_credit_terms_viewed",
    "b2b_credit_terms_approved",
    "b2b_credit_terms_rejected",
    "b2b_corporate_account_status_updated"
  ]) {
    assert.ok(auditKeys.includes(expectedKey), `missing audit action ${expectedKey}`);
  }
  const approvalAudit = fixtureDb.adminAuditTrail.find((entry) => entry.actionKey === "b2b_credit_terms_approved");
  assert.equal(approvalAudit.category, "b2b_growth");
  assert.equal(approvalAudit.actorId, ADMIN_ID);
  assert.equal(approvalAudit.details.currency, "INR");
  assert.equal(approvalAudit.details.approvedLimitInr, 450000);
});

test("Phase 124 B2B price-list CSV uses INR tiers, formula defense, no-store and audit", async () => {
  assert.equal(escapeCsvCell("=1+1"), "'=1+1");
  assert.equal(escapeCsvCell("+SUM(A1)"), "'+SUM(A1)");
  assert.equal(escapeCsvCell("@cmd"), "'@cmd");
  assert.equal(escapeCsvCell("-2+3"), "'-2+3");
  assert.equal(escapeCsvCell("-500"), "-500");

  const anonymous = await fetchJson("/api/corporate/growth/price-list.csv");
  assert.equal(anonymous.response.status, 401);

  const invalidSegment = await fetchJson("/api/corporate/growth/price-list.csv?segment=unknown", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(invalidSegment.response.status, 400);
  assert.equal(invalidSegment.body.code, "INVALID_PRICE_LIST_SEGMENT");

  const buyerCsv = await fetchText("/api/corporate/growth/price-list.csv?segment=b2b", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(buyerCsv.response.status, 200);
  assert.equal(buyerCsv.response.headers.get("content-type"), "text/csv; charset=utf-8");
  assert.equal(buyerCsv.response.headers.get("cache-control"), "no-store");
  assert.equal(buyerCsv.response.headers.get("x-content-type-options"), "nosniff");
  assert.match(
    buyerCsv.response.headers.get("content-disposition") || "",
    /^attachment; filename="electromart-b2b-price-list-\d{4}-\d{2}-\d{2}-b2b\.csv"$/
  );
  const buyerLines = buyerCsv.text.split("\r\n");
  assert.equal(buyerLines.length, 4, "header + 3 active B2B products");
  assert.ok(buyerLines[0].includes("Product ID"));
  assert.ok(buyerLines[0].includes("Base Price (INR)"));
  assert.ok(buyerLines[0].includes("Tier 100+ Units (15% Off) Unit Price (INR)"));
  assert.ok(buyerLines[0].includes("Tier 1 (1+ Units) Unit Price (INR)"));
  assert.ok(buyerCsv.text.includes(",=SUM(A1),".replace(",=", ",'=")), "formula product name must be neutralized");
  assert.ok(buyerCsv.text.includes("'+1 Free ElectroMart Audio Offer"), "leading plus must be neutralized");
  assert.ok(buyerCsv.text.includes("\"ElectroMart Pro, 14\"\" Laptop\""), "commas/quotes must be CSV escaped");
  assert.ok(buyerCsv.text.includes("\"₹50,000\""), "base price must be INR formatted");
  assert.ok(buyerCsv.text.includes("₹42,500"), "tier-100 price must be 15% off");
  assert.ok(buyerCsv.text.includes("₹44,000"), "tier-50 price must be 12% off");
  assert.ok(buyerCsv.text.includes("₹46,000"), "tier-25 price must be 8% off");
  assert.ok(buyerCsv.text.includes("₹47,500"), "tier-10 price must be 5% off");
  assert.ok(!buyerCsv.text.includes("ElectroMart Nova 5G Smartphone"));
  assert.ok(!buyerCsv.text.includes("ElectroMart Archived Display"));
  assert.doesNotMatch(buyerCsv.text, FORBIDDEN_BRAND);

  const buyerB2cCsv = await fetchText("/api/corporate/growth/price-list.csv?segment=b2c", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(buyerB2cCsv.response.status, 200);
  assert.equal(buyerB2cCsv.text.split("\r\n").length, 2);
  assert.ok(buyerB2cCsv.text.includes("ElectroMart Nova 5G Smartphone"));
  assert.ok(buyerB2cCsv.text.includes("₹15,000"));

  const adminNoAuth = await fetchText("/api/admin/b2b/growth/price-list.csv");
  assert.equal(adminNoAuth.response.status, 401);
  const adminCustomer = await fetchText("/api/admin/b2b/growth/price-list.csv", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(adminCustomer.response.status, 403);
  const adminNoMfa = await fetchText("/api/admin/b2b/growth/price-list.csv", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(adminNoMfa.response.status, 403);

  const adminCsv = await fetchText("/api/admin/b2b/growth/price-list.csv?segment=all", {
    headers: adminHeaders()
  });
  assert.equal(adminCsv.response.status, 200);
  assert.equal(adminCsv.response.headers.get("content-type"), "text/csv; charset=utf-8");
  assert.equal(adminCsv.response.headers.get("cache-control"), "no-store");
  assert.equal(adminCsv.response.headers.get("x-content-type-options"), "nosniff");
  assert.match(
    adminCsv.response.headers.get("content-disposition") || "",
    /^attachment; filename="electromart-b2b-price-list-\d{4}-\d{2}-\d{2}-all\.csv"$/
  );
  assert.equal(adminCsv.text.split("\r\n").length, 5, "header + 4 active products across segments");
  assert.ok(!adminCsv.text.includes("ElectroMart Archived Display"));
  assert.ok(adminCsv.text.includes("'=SUM(A1)"));
  assert.doesNotMatch(adminCsv.text, FORBIDDEN_BRAND);

  const exportAudit = fixtureDb.adminAuditTrail.find((entry) => entry.actionKey === "b2b_price_list_csv_exported");
  assert.ok(exportAudit, "admin CSV export must write an audit entry");
  assert.equal(exportAudit.category, "b2b_growth");
  assert.equal(exportAudit.details.currency, "INR");
  assert.equal(exportAudit.details.rowCount, 4);
  assert.equal(exportAudit.details.segment, "all");
});

test("Phase 124 campaign/coupon attribution excludes ineligible orders and splits stacked codes", async () => {
  const noAuth = await fetchJson("/api/admin/b2b/growth/attribution");
  assert.equal(noAuth.response.status, 401);

  const customer = await fetchJson("/api/admin/b2b/growth/attribution", {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(customer.response.status, 403);

  const noMfa = await fetchJson("/api/admin/b2b/growth/attribution", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(noMfa.response.status, 403);
  assert.equal(noMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const result = await fetchJson("/api/admin/b2b/growth/attribution", {
    headers: adminHeaders()
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.response.headers.get("cache-control"), "no-store");
  const summary = result.body;
  assert.equal(summary.ok, true);
  assert.equal(summary.auditLogged, true);
  assert.equal(summary.currency, "INR");
  assert.equal(summary.ordersAnalyzed, 10);
  assert.equal(summary.eligibleOrders, 5);
  assert.equal(summary.excludedOrders, 5);
  assert.equal(summary.attributedOrders, 4);
  assert.equal(summary.unattributedEligibleOrders, 1);
  assert.equal(summary.totals.grossRevenueInr, 92000);
  assert.equal(summary.totals.discountInr, 7700);
  assert.equal(summary.totals.netRevenueInr, 84300);
  assert.equal(summary.totals.unitsAttributed, 11);
  assert.equal(summary.totals.revenuePerDiscountRupee, 10.95);
  assert.equal(summary.totals.grossRevenueFormatted, `${INR}92,000`);
  assert.equal(summary.totals.discountFormatted, `${INR}7,700`);
  assert.equal(summary.totals.netRevenueFormatted, `${INR}84,300`);
  assert.equal(summary.topCampaign.code, "ELECTRO10");
  assert.equal(summary.topCampaign.name, "10% off up to Rs 500");

  const byCode = Object.fromEntries(summary.byCode.map((entry) => [entry.code, entry]));
  assert.equal(byCode.ELECTRO10.ordersCount, 3);
  assert.equal(byCode.ELECTRO10.unitsSold, 5);
  assert.equal(byCode.ELECTRO10.grossRevenueInr, 63333.33);
  assert.equal(byCode.ELECTRO10.discountInr, 5666.67);
  assert.equal(byCode.ELECTRO10.netRevenueInr, 57666.66);
  assert.equal(byCode.ELECTRO10.source, "campaign");
  assert.equal(byCode.ELECTRO10.enabled, true);

  assert.equal(byCode.FESTIVE500.ordersCount, 2);
  assert.equal(byCode.FESTIVE500.unitsSold, 3);
  assert.equal(byCode.FESTIVE500.grossRevenueInr, 13333.33);
  assert.equal(byCode.FESTIVE500.discountInr, 666.67);
  assert.equal(byCode.FESTIVE500.netRevenueInr, 12666.66);

  assert.equal(byCode.FREESHIP.ordersCount, 1);
  assert.equal(byCode.FREESHIP.unitsSold, 1);
  assert.equal(byCode.FREESHIP.grossRevenueInr, 3333.34);
  assert.equal(byCode.FREESHIP.discountInr, 166.66);
  assert.equal(byCode.FREESHIP.netRevenueInr, 3166.68);

  assert.equal(byCode.B2BGROW15.ordersCount, 1);
  assert.equal(byCode.B2BGROW15.unitsSold, 2);
  assert.equal(byCode.B2BGROW15.grossRevenueInr, 12000);
  assert.equal(byCode.B2BGROW15.discountInr, 1200);
  assert.equal(byCode.B2BGROW15.netRevenueInr, 10800);
  assert.equal(byCode.B2BGROW15.source, "order_attributed");

  assert.equal(byCode.SAVE10.ordersCount, 0);
  assert.equal(byCode.SAVE10.source, "catalog");
  assert.equal(byCode.SAVE10.netRevenueInr, 0);
  assert.equal(byCode.SAVE10.revenuePerDiscountRupee, null);

  const audit = fixtureDb.adminAuditTrail.find((entry) => entry.actionKey === "b2b_campaign_attribution_viewed");
  assert.ok(audit, "attribution view must be audited");
  assert.equal(audit.category, "b2b_growth");
  assert.equal(audit.actorId, ADMIN_ID);
  assert.equal(audit.details.ordersAnalyzed, 10);
  assert.equal(audit.details.excludedOrders, 5);
  assert.equal(audit.details.topCampaign, "ELECTRO10");
  assert.equal(audit.details.currency, "INR");
});

test("Phase 124 routes are mounted before legacy routers and registry registers the contract", () => {
  const serverSource = readBackend("src/server.js");
  const corporateGrowthIndex = serverSource.indexOf('app.use("/api/corporate/growth", corporateGrowthRoutes);');
  const corporateIndex = serverSource.indexOf('app.use("/api/corporate", corporateRoutes);');
  const adminGrowthIndex = serverSource.indexOf('app.use("/api/admin/b2b/growth", adminB2bGrowthRoutes);');
  const adminB2bIndex = serverSource.indexOf('app.use("/api/admin/b2b", adminB2bRoutes);');
  assert.ok(corporateGrowthIndex >= 0 && corporateIndex >= 0);
  assert.ok(adminGrowthIndex >= 0 && adminB2bIndex >= 0);
  assert.ok(corporateGrowthIndex < corporateIndex, "growth buyer router must mount before /api/corporate");
  assert.ok(adminGrowthIndex < adminB2bIndex, "growth admin router must mount before /api/admin/b2b");

  const adminSource = readBackend("src/routes/adminB2bGrowthRoutes.js");
  assert.match(adminSource, /router\.use\(requireAuth, requireAdmin, requireAdminTwoFactorSession\);/);
  assert.match(adminSource, /res\.setHeader\("Cache-Control", "no-store"\)/);
  assert.match(adminSource, /appendAdminAuditEntry/);
  assert.doesNotMatch(adminSource, FORBIDDEN_BRAND);

  const buyerSource = readBackend("src/routes/corporateGrowthRoutes.js");
  assert.match(buyerSource, /router\.get\(\["\/festive-bundles", "\/festive-bundles\.json"\]/);
  const authGuardIndex = buyerSource.indexOf("router.use(requireAuth);");
  const priceListIndex = buyerSource.indexOf('router.get(["/price-list", "/price-list.csv"]');
  assert.ok(authGuardIndex >= 0 && priceListIndex > authGuardIndex, "price list must stay authenticated");
  assert.doesNotMatch(buyerSource, FORBIDDEN_BRAND);

  const registry = JSON.parse(readRoot(path.join("scripts", "ci", "active-regression-suite.json")));
  assert.equal(
    registry.phaseContracts.phase124,
    "backend/tests/phase124-b2b-festive-growth.test.js"
  );
  assert.ok(fs.existsSync(path.join(REPO_ROOT, registry.phaseContracts.phase124)));

  for (const [method, routePath] of [
    ["POST", "/api/corporate/growth/accounts"],
    ["POST", "/api/corporate/growth/accounts/EM-CORP-1/seats"],
    ["PATCH", "/api/corporate/growth/accounts/EM-CORP-1/seats/SEAT-1"],
    ["DELETE", "/api/corporate/growth/accounts/EM-CORP-1/seats/SEAT-1"],
    ["POST", "/api/corporate/growth/accounts/EM-CORP-1/credit-terms"],
    ["POST", "/api/corporate/growth/accounts/EM-CORP-1/credit-terms/EM-CREDIT-1/cancel"],
    ["POST", "/api/admin/b2b/growth/accounts/EM-CORP-1/status"],
    ["POST", "/api/admin/b2b/growth/credit-terms/EM-CREDIT-1/approve"],
    ["POST", "/api/admin/b2b/growth/credit-terms/EM-CREDIT-1/reject"]
  ]) {
    assert.equal(
      shouldBypassGlobalWriteLock(method, routePath),
      true,
      `${method} ${routePath} must take the write lock inside its handler`
    );
  }
  assert.equal(shouldBypassGlobalWriteLock("POST", "/api/corporate/growth/accounts/EM-CORP-1/unknown"), false);
});
