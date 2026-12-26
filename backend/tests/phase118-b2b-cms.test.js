/* ==========================================================================
   ElectroMart — Phase 118 B2B RFQ Pipeline, Bulk Tier Pricing, GST ITC
   Consistency & Seasonal Storefront CMS Presets Contract Suite
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..", "..");
const OWNER_ID = "phase118-owner";
const RIVAL_ID = "phase118-rival";
const ADMIN_ID = "phase118-admin";
const PHONE_ID = "phase118-phone";
const LAPTOP_ID = "phase118-laptop";
const GSTIN = "27AAACA1234A1Z5";
const LANGUAGES = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart)\b/i;

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase118-b2b-cms-jwt-secret-2026-abcdefghijkl",
  PII_ENCRYPTION_KEY: "phase118-b2b-cms-pii-key-2026-abcdefghijkl",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase118portal1234",
  RAZORPAY_KEY_SECRET: "phase118-portal-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase118-portal-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase118-portal-otp-pepper-2026-abcdefghijkl",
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
      buildUser(OWNER_ID, "Phase 118 Owner", "owner.phase118@electromart.test", "customer", "+919800001181"),
      buildUser(RIVAL_ID, "Phase 118 Rival", "rival.phase118@electromart.test", "customer", "+919800001182"),
      buildUser(ADMIN_ID, "Phase 118 Admin", "admin.phase118@electromart.test", "admin", "+919800001183")
    ],
    products: [
      {
        id: PHONE_ID,
        name: "ElectroMart Pulse 5G Phone",
        category: "mobile",
        brand: "ElectroMart",
        sku: "EM-P118-PHONE",
        hsnCode: "85171300",
        price: 10000,
        gstRate: 0.18,
        stock: 500,
        status: "active"
      },
      {
        id: LAPTOP_ID,
        name: "ElectroMart UltraBook 14",
        category: "laptops",
        brand: "ElectroMart",
        sku: "EM-P118-LAPTOP",
        hsnCode: "84713010",
        price: 50000,
        gstRate: 0.18,
        stock: 500,
        status: "active"
      }
    ],
    orders: [
      {
        id: "phase118-order-oct",
        userId: OWNER_ID,
        status: "delivered",
        paymentStatus: "paid",
        items: [
          { productId: PHONE_ID, name: "ElectroMart Pulse 5G Phone", price: 10000, quantity: 1, gstRate: 0.18, lineTotal: 10000 }
        ],
        shippingAddress: "Bandra, Mumbai, Maharashtra 400050",
        subTotal: 10000,
        shipping: 0,
        tax: 1800,
        total: 11800,
        corporateDetails: { companyName: "Acme Traders Pvt Ltd", gstin: GSTIN, placeOfSupply: "Maharashtra" },
        createdAt: "2026-10-10T08:00:00.000Z"
      },
      {
        id: "phase118-order-nov",
        userId: OWNER_ID,
        status: "delivered",
        paymentStatus: "paid",
        items: [
          { productId: LAPTOP_ID, name: "ElectroMart UltraBook 14", price: 50000, quantity: 1, gstRate: 0.18, lineTotal: 50000 }
        ],
        shippingAddress: "Connaught Place, New Delhi 110001",
        subTotal: 50000,
        shipping: 0,
        tax: 9000,
        total: 59000,
        corporateDetails: { companyName: "Acme Traders Pvt Ltd", gstin: GSTIN, placeOfSupply: "Delhi" },
        createdAt: "2026-11-15T08:00:00.000Z"
      }
    ],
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
    adminAuditTrail: [],
    b2bRfqs: [],
    itcProfiles: [],
    itcClaims: [],
    storefrontCms: null
  };
}

let fixtureDb = buildFixtureDb();
const dbModule = require("../src/lib/db");
dbModule.readDb = () => structuredClone(fixtureDb);
dbModule.writeDb = (nextDb) => {
  fixtureDb = structuredClone(nextDb);
};
dbModule.ensureSeedData = () => {};

const b2bQuoteEngine = require("../src/lib/b2bQuoteEngine");
const gstItcEngine = require("../src/lib/gstItcEngine");
const storefrontCmsEngine = require("../src/lib/storefrontCmsEngine");
const { createApp } = require("../src/server");
const { signToken } = require("../src/lib/auth");
const { resetRateLimitStore } = require("../src/middleware/rateLimiter");
const { resetCouponValidateLimiter } = require("../src/routes/couponRoutes");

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
    adminTwoFactorVerifiedAt: "2026-12-26T10:00:00.000Z"
  });
}

async function fetchJson(urlPath, options = {}) {
  const response = await fetch(`${baseUrl}${urlPath}`, options);
  const text = await response.text();
  let body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch (error) {
    body = { raw: text };
  }
  return { response, body };
}

function jsonOptions(method, headers, payload) {
  return {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      ...headers
    },
    body: payload === undefined ? undefined : JSON.stringify(payload)
  };
}

test.before(async () => {
  resetRateLimitStore();
  resetCouponValidateLimiter();
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/api`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  Object.keys(ENV_OVERRIDES).forEach((key) => {
    if (previousEnv[key] === undefined) delete process.env[key];
    else process.env[key] = previousEnv[key];
  });
});

test.beforeEach(() => {
  fixtureDb = buildFixtureDb();
  resetRateLimitStore();
});

/* --------------------------------------------------------------------------
   1. Bulk tier pricing calculations & dry-run estimator
   -------------------------------------------------------------------------- */
test("phase118: bulk tier pricing computes exact INR tiers and guards empty items", async () => {
  const emptyTotals = b2bQuoteEngine.computeQuoteTotals({ items: [], deliveryState: "Maharashtra", gstin: GSTIN });
  assert.equal(emptyTotals.totalQuantity, 0);
  assert.equal(emptyTotals.volumeDiscountRate, 0);
  assert.equal(emptyTotals.total, 0);
  assert.equal(emptyTotals.totalFormatted, "₹0");

  const tier50 = b2bQuoteEngine.computeQuoteTotals({
    items: [
      { productId: PHONE_ID, name: "Phone", quantity: 30, unitPrice: 10000, gstRate: 0.18 },
      { productId: LAPTOP_ID, name: "Cable", quantity: 20, unitPrice: 1000, gstRate: 0.18 }
    ],
    deliveryState: "Delhi",
    gstin: GSTIN,
    applyBulkTier: true
  });
  assert.equal(tier50.totalQuantity, 50);
  assert.equal(tier50.volumeDiscountRate, 0.12);
  assert.equal(tier50.bulkTier.applied, true);
  assert.equal(tier50.discountSource, "bulk_tier");
  assert.equal(tier50.subtotal, 320000);
  assert.equal(tier50.discountAmount, 38400);
  assert.equal(tier50.taxableValue, 281600);
  assert.equal(tier50.supplyType, "intra_state");
  assert.equal(tier50.cgst + tier50.sgst, tier50.gstAmount);
  assert.equal(tier50.igst, 0);
  assert.equal(tier50.totalFormatted.startsWith("₹"), true);

  const anonTiers = await fetchJson("/b2b/tiers");
  assert.equal(anonTiers.response.status, 401);

  const authTiers = await fetchJson("/b2b/tiers", { headers: authHeaders(OWNER_ID) });
  assert.equal(authTiers.response.status, 200);
  assert.equal(authTiers.body.currency, "INR");
  assert.equal(authTiers.body.tiers[0].minQuantity, 100);
  assert.equal(authTiers.body.followUpStatuses.includes("escalated"), true);

  const est = await fetchJson("/b2b/rfqs/estimate", jsonOptions("POST", authHeaders(OWNER_ID), {
    deliveryState: "Maharashtra",
    gstin: GSTIN,
    items: [{ productId: PHONE_ID, quantity: 25 }]
  }));
  assert.equal(est.response.status, 200);
  assert.equal(est.body.estimate.volumeDiscountRate, 0.08);
  assert.equal(est.body.estimate.discountAmount, 20000);
  assert.equal(est.body.estimate.taxableValue, 230000);
  assert.equal(est.body.estimate.igst, 41400);
  assert.equal(est.body.estimate.total, 271400);
  assert.equal(est.body.estimate.totalFormatted, "₹2,71,400");
  assert.equal(fixtureDb.b2bRfqs.length, 0);
});

/* --------------------------------------------------------------------------
   2. B2B RFQ follow-up statuses, filtering & expiry persistence
   -------------------------------------------------------------------------- */
test("phase118: B2B RFQ follow-up pipeline validates transitions, filters and logs audits", async () => {
  const created = await fetchJson("/b2b/rfqs", jsonOptions("POST", authHeaders(OWNER_ID), {
    companyName: "Acme Traders Pvt Ltd",
    contactName: "Priya Sharma",
    contactEmail: "priya@acme.test",
    contactPhone: "+919810001122",
    gstin: GSTIN,
    deliveryCity: "Mumbai",
    deliveryState: "Maharashtra",
    items: [{ productId: PHONE_ID, quantity: 25 }]
  }));
  assert.equal(created.response.status, 201);
  const rfqId = created.body.rfq.id;
  assert.equal(created.body.rfq.followUpStatus, "pending_review");

  const quoted = await fetchJson(`/admin/b2b/rfqs/${rfqId}/quote`, jsonOptions("POST", adminMfaHeaders(), {
    applyBulkTier: true,
    notes: "Bulk tier 8% quote issued."
  }));
  assert.equal(quoted.response.status, 201);
  assert.equal(quoted.body.rfq.followUpStatus, "awaiting_buyer");
  assert.equal(quoted.body.quote.bulkTier.applied, true);
  assert.equal(quoted.body.quote.discountAmount, 20000);

  const buyerFollowUp = await fetchJson(`/b2b/rfqs/${rfqId}/follow-up`, jsonOptions("POST", authHeaders(OWNER_ID), {
    followUpStatus: "buyer_requested",
    note: "Please confirm Mumbai delivery slot for next week."
  }));
  assert.equal(buyerFollowUp.response.status, 200);
  assert.equal(buyerFollowUp.body.rfq.followUpStatus, "buyer_requested");
  assert.equal(buyerFollowUp.body.rfq.followUpCount, 1);

  const badBuyerStatus = await fetchJson(`/b2b/rfqs/${rfqId}/follow-up`, jsonOptions("POST", authHeaders(OWNER_ID), {
    followUpStatus: "escalated",
    note: "Buyers cannot force internal escalation."
  }));
  assert.equal(badBuyerStatus.response.status, 400);
  assert.equal(badBuyerStatus.body.code, "INVALID_FOLLOW_UP_STATUS");

  const rivalFollowUp = await fetchJson(`/b2b/rfqs/${rfqId}/follow-up`, jsonOptions("POST", authHeaders(RIVAL_ID), {
    followUpStatus: "buyer_requested",
    note: "Unauthorized"
  }));
  assert.equal(rivalFollowUp.response.status, 403);

  const adminNoMfa = await fetchJson(`/admin/b2b/rfqs/${rfqId}/follow-up`, jsonOptions("POST", authHeaders(ADMIN_ID), {
    followUpStatus: "escalated"
  }));
  assert.equal(adminNoMfa.response.status, 403);
  assert.equal(adminNoMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const nextWeek = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  const adminFollowUp = await fetchJson(`/admin/b2b/rfqs/${rfqId}/follow-up`, jsonOptions("POST", adminMfaHeaders(), {
    followUpStatus: "escalated",
    nextFollowUpAt: nextWeek,
    note: "Assigned enterprise logistics specialist."
  }));
  assert.equal(adminFollowUp.response.status, 200);
  assert.equal(adminFollowUp.body.rfq.followUpStatus, "escalated");
  assert.equal(adminFollowUp.body.rfq.followUpCount, 2);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "b2b_rfq_follow_up_updated" && entry.entityId === rfqId));

  const badDate = await fetchJson(`/admin/b2b/rfqs/${rfqId}/follow-up`, jsonOptions("POST", adminMfaHeaders(), {
    followUpStatus: "follow_up_scheduled",
    nextFollowUpAt: "2020-01-01T00:00:00.000Z"
  }));
  assert.equal(badDate.response.status, 400);
  assert.equal(badDate.body.code, "INVALID_FOLLOW_UP_PAYLOAD");

  const filteredBuyer = await fetchJson("/b2b/rfqs?status=quoted&followUpStatus=escalated", { headers: authHeaders(OWNER_ID) });
  assert.equal(filteredBuyer.response.status, 200);
  assert.equal(filteredBuyer.body.count, 1);

  const badFilter = await fetchJson("/admin/b2b/rfqs?status=not_a_real_status", { headers: adminMfaHeaders() });
  assert.equal(badFilter.response.status, 400);
  assert.equal(badFilter.body.code, "INVALID_RFQ_FILTER");

  const accepted = await fetchJson(`/b2b/rfqs/${rfqId}/accept`, jsonOptions("POST", authHeaders(OWNER_ID), {}));
  assert.equal(accepted.response.status, 200);
  assert.equal(accepted.body.rfq.followUpStatus, "closed_won");

  const lockedFollowUp = await fetchJson(`/b2b/rfqs/${rfqId}/follow-up`, jsonOptions("POST", authHeaders(OWNER_ID), {
    followUpStatus: "buyer_requested",
    note: "Too late"
  }));
  assert.equal(lockedFollowUp.response.status, 409);
  assert.equal(lockedFollowUp.body.code, "RFQ_CLOSED_FOLLOW_UP_LOCKED");
});

/* --------------------------------------------------------------------------
   3. GST ITC summary & period consistency
   -------------------------------------------------------------------------- */
test("phase118: GST ITC summary scopes claims per period and prioritizes active claims", async () => {
  await fetchJson("/corporate/itc/profile", jsonOptions("POST", authHeaders(OWNER_ID), {
    companyName: "Acme Traders Pvt Ltd",
    gstin: GSTIN
  }));

  const filedOct = await fetchJson("/corporate/itc/claims", jsonOptions("POST", authHeaders(OWNER_ID), {
    gstin: GSTIN,
    orderIds: ["phase118-order-oct"]
  }));
  assert.equal(filedOct.response.status, 201);
  assert.equal(filedOct.body.claim.period, "2026-10");

  // Reversed claim pushed out-of-order + second filed claim must never shadow active claim.
  const profile = gstItcEngine.findItcProfile(fixtureDb, { id: OWNER_ID }, GSTIN);
  fixtureDb.itcClaims.push({
    id: "EM-ITC-CLM-STALE",
    userId: OWNER_ID,
    profileId: profile.id,
    gstin: GSTIN,
    period: "2026-10",
    orderIds: ["phase118-order-oct"],
    totalItc: 1800,
    status: "reversed",
    filedAt: "2026-10-12T00:00:00.000Z"
  });

  const novSummary = await fetchJson(`/corporate/itc/summary?gstin=${GSTIN}&period=2026-11`, {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(novSummary.response.status, 200);
  assert.equal(novSummary.body.summary.entryCount, 1);
  assert.equal(novSummary.body.summary.availableItc, 9000);
  assert.equal(novSummary.body.summary.claimedItc, 0);
  assert.equal(novSummary.body.summary.claimCount, 0);
  assert.equal(novSummary.body.summary.totalClaimedItc, 0);
  assert.equal(novSummary.body.claims.length, 0);
  assert.equal(novSummary.body.summary.summaryConsistent, true);
  assert.equal(novSummary.body.summary.availableItcFormatted, "₹9,000");

  const octClaims = await fetchJson(`/corporate/itc/claims?gstin=${GSTIN}&period=2026-10&status=filed`, {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(octClaims.response.status, 200);
  assert.equal(octClaims.body.count, 1);
  assert.equal(octClaims.body.summary.claimedItc, 1800);
  assert.equal(octClaims.body.summary.totalClaimedItc, 1800);
  assert.equal(octClaims.body.summary.availableItc, 0);
  assert.equal(octClaims.body.summary.summaryConsistent, true);
});

/* --------------------------------------------------------------------------
   4. Seasonal/festive CMS presets, 11-language fallbacks, INR & CSS
   -------------------------------------------------------------------------- */
test("phase118: seasonal CMS presets keep 11-language fallbacks, INR copy, 2FA & CSS rules", async () => {
  const presetsPublic = await fetchJson("/cms/presets?lang=hi");
  assert.equal(presetsPublic.response.status, 200);
  assert.match(String(presetsPublic.response.headers.get("cache-control")), /no-store/);
  assert.equal(presetsPublic.body.currency, "INR");
  assert.equal(presetsPublic.body.language, "hi");
  assert.ok(presetsPublic.body.count >= 5);
  assert.ok(presetsPublic.body.presets.some((item) => item.id === "diwali_festival"));
  for (const preset of presetsPublic.body.presets) {
    assert.equal(FORBIDDEN_BRAND.test(JSON.stringify(preset)), false);
  }

  for (const language of LANGUAGES) {
    const res = storefrontCmsEngine.listSeasonalPresets({ language });
    assert.equal(res.language, language);
    const diwali = res.presets.find((item) => item.id === "diwali_festival");
    assert.ok(diwali && diwali.badge.includes("₹"), `${language} badge must use INR`);
    assert.ok(diwali.previewHero && diwali.previewHero.title.length > 0);
  }

  const fallback = await fetchJson("/cms/presets?lang=fr");
  assert.equal(fallback.response.status, 200);
  assert.equal(fallback.body.language, "en");

  const anonApply = await fetchJson("/admin/cms/presets/apply", jsonOptions("POST", authHeaders(ADMIN_ID), {
    presetId: "diwali_festival"
  }));
  assert.equal(anonApply.response.status, 403);
  assert.equal(anonApply.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const missingPreset = await fetchJson("/admin/cms/presets/apply", jsonOptions("POST", adminMfaHeaders(), {
    presetId: "does_not_exist"
  }));
  assert.equal(missingPreset.response.status, 404);
  assert.equal(missingPreset.body.code, "CMS_PRESET_NOT_FOUND");

  const applied = await fetchJson("/admin/cms/presets/apply", jsonOptions("POST", adminMfaHeaders(), {
    presetId: "diwali_festival",
    language: "hi"
  }));
  assert.equal(applied.response.status, 200);
  assert.equal(applied.body.presetId, "diwali_festival");
  assert.equal(applied.body.hasUnpublishedChanges, true);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "cms_preset_applied"));

  // Draft preset stays private until published.
  const beforePublish = await fetchJson("/cms/storefront?lang=hi");
  assert.equal(beforePublish.response.status, 200);
  assert.equal(beforePublish.body.published, false);
  assert.equal(beforePublish.body.preset.id, "default_evergreen");

  const published = await fetchJson("/admin/cms/publish", jsonOptions("POST", adminMfaHeaders(), { note: "Publish Diwali preset" }));
  assert.equal(published.response.status, 200);

  const afterPublish = await fetchJson("/cms/storefront?lang=ta");
  assert.equal(afterPublish.response.status, 200);
  assert.equal(afterPublish.body.published, true);
  assert.equal(afterPublish.body.currency, "INR");
  assert.equal(afterPublish.body.language, "ta");
  assert.equal(afterPublish.body.preset.id, "diwali_festival");
  assert.ok(afterPublish.body.preset.badge.includes("₹"));

  const cmsCss = fs.readFileSync(path.join(ROOT, "admin-cms.css"), "utf8");
  assert.match(cmsCss, /\.em-cms-preset-bar/);
  assert.match(cmsCss, /\.em-cms-preset-grid/);
  assert.match(cmsCss, /\.em-cms-preset-card\.is-active/);
  assert.match(cmsCss, /\.em-cms-preview-hero\.preset-diwali_festival/);
});
