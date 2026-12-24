/* ==========================================================================
   ElectroMart - Phase 110 Pan-India B2B bulk quotes, GST ITC portal and
   Storefront CMS / Visual Editor contract suite
   --------------------------------------------------------------------------
   Locks the full server contract:

     1. Server-backed RFQ creation, ownership isolation, GST-aware quoting,
        buyer/admin negotiation timelines, acceptance/cancellation and audit.
     2. GST Input Tax Credit corporate profile, eligible invoice ledger
        (cancelled/refunded/unpaid/other-GSTIN excluded), period-wise claim
        filing, duplicate-claim guard and claim reversal.
     3. Versioned storefront CMS: 2FA-gated draft save, draft privacy, publish,
        rollback to any published version, version history, 11-language
        overrides, unsafe href sanitization and audit trail entries.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");

const OWNER_ID = "phase110-owner";
const OWNER_EMAIL = "owner.phase110@electromart.test";
const RIVAL_ID = "phase110-rival";
const RIVAL_EMAIL = "rival.phase110@electromart.test";
const ADMIN_ID = "phase110-admin";
const ADMIN_EMAIL = "admin.phase110@electromart.test";

const PHONE_ID = "phase110-phone";
const LAPTOP_ID = "phase110-laptop";
const GSTIN = "27AAACA1234A1Z5";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase110-b2b-itc-cms-jwt-secret-2026-abcdefghijkl",
  PII_ENCRYPTION_KEY: "phase110-b2b-itc-cms-pii-key-2026-abcdefghijkl",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase110portal1234",
  RAZORPAY_KEY_SECRET: "phase110-portal-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase110-portal-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase110-portal-otp-pepper-2026-abcdefghijkl",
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
      buildUser(OWNER_ID, "Phase 110 Owner", OWNER_EMAIL, "customer", "+919800001101"),
      buildUser(RIVAL_ID, "Phase 110 Rival", RIVAL_EMAIL, "customer", "+919800001102"),
      buildUser(ADMIN_ID, "Phase 110 Admin", ADMIN_EMAIL, "admin", "+919800001103")
    ],
    products: [
      {
        id: PHONE_ID,
        name: "ElectroMart Pulse 5G Phone",
        category: "mobile",
        brand: "ElectroMart",
        sku: "EM-P110-PHONE",
        hsnCode: "85171300",
        price: 6000,
        gstRate: 0.18,
        stock: 200,
        status: "active"
      },
      {
        id: LAPTOP_ID,
        name: "ElectroMart UltraBook 14",
        category: "laptops",
        brand: "ElectroMart",
        sku: "EM-P110-LAPTOP",
        hsnCode: "84713010",
        price: 50000,
        gstRate: 0.18,
        stock: 200,
        status: "active"
      }
    ],
    orders: [
      {
        id: "phase110-order-eligible",
        userId: OWNER_ID,
        status: "delivered",
        paymentStatus: "paid",
        items: [
          { productId: PHONE_ID, name: "ElectroMart Pulse 5G Phone", price: 6000, quantity: 2, gstRate: 0.18, lineTotal: 12000 }
        ],
        shippingAddress: "Bandra, Mumbai, Maharashtra 400050",
        subTotal: 12000,
        shipping: 0,
        tax: 2160,
        total: 14160,
        corporateDetails: { companyName: "Acme Traders Pvt Ltd", gstin: GSTIN, placeOfSupply: "Maharashtra" },
        createdAt: "2026-11-10T08:00:00.000Z"
      },
      {
        id: "phase110-order-cancelled",
        userId: OWNER_ID,
        status: "cancelled",
        paymentStatus: "paid",
        items: [
          { productId: PHONE_ID, name: "ElectroMart Pulse 5G Phone", price: 6000, quantity: 1, gstRate: 0.18, lineTotal: 6000 }
        ],
        shippingAddress: "Bandra, Mumbai, Maharashtra 400050",
        tax: 1080,
        total: 7080,
        corporateDetails: { companyName: "Acme Traders Pvt Ltd", gstin: GSTIN },
        createdAt: "2026-11-11T08:00:00.000Z"
      },
      {
        id: "phase110-order-refunded",
        userId: OWNER_ID,
        status: "delivered",
        paymentStatus: "paid",
        refundStatus: "refunded",
        items: [
          { productId: PHONE_ID, name: "ElectroMart Pulse 5G Phone", price: 6000, quantity: 1, gstRate: 0.18, lineTotal: 6000 }
        ],
        shippingAddress: "Bandra, Mumbai, Maharashtra 400050",
        tax: 1080,
        total: 7080,
        corporateDetails: { companyName: "Acme Traders Pvt Ltd", gstin: GSTIN },
        createdAt: "2026-11-12T08:00:00.000Z"
      },
      {
        id: "phase110-order-pending",
        userId: OWNER_ID,
        status: "processing",
        paymentStatus: "pending",
        items: [
          { productId: LAPTOP_ID, name: "ElectroMart UltraBook 14", price: 50000, quantity: 1, gstRate: 0.18, lineTotal: 50000 }
        ],
        shippingAddress: "Connaught Place, New Delhi 110001",
        tax: 9000,
        total: 59000,
        corporateDetails: { companyName: "Acme Traders Pvt Ltd", gstin: GSTIN },
        createdAt: "2026-11-13T08:00:00.000Z"
      },
      {
        id: "phase110-order-other-gstin",
        userId: OWNER_ID,
        status: "delivered",
        paymentStatus: "paid",
        items: [
          { productId: LAPTOP_ID, name: "ElectroMart UltraBook 14", price: 50000, quantity: 1, gstRate: 0.18, lineTotal: 50000 }
        ],
        shippingAddress: "Ahmadabad, Gujarat 380001",
        tax: 9000,
        total: 59000,
        corporateDetails: { companyName: "Other Buyer", gstin: "24AAACB1234B1Z5" },
        createdAt: "2026-11-14T08:00:00.000Z"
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

const dbModule = require("../src/lib/db");
dbModule.readDb = () => structuredClone(fixtureDb);
dbModule.writeDb = (nextDb) => {
  fixtureDb = structuredClone(nextDb);
};
dbModule.ensureSeedData = () => {};
let fixtureDb = buildFixtureDb();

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
  return authHeaders(ADMIN_ID, extra, { adminTwoFactorVerified: true, adminTwoFactorVerifiedAt: "2026-12-20T10:00:00.000Z" });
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
  fixtureDb.b2bRfqs = [];
  fixtureDb.itcProfiles = [];
  fixtureDb.itcClaims = [];
  fixtureDb.storefrontCms = null;
  fixtureDb.adminAuditTrail = [];
  resetRateLimitStore();
});

/* --------------------------------------------------------------------------
   1. B2B RFQ + GST-aware quoting + negotiation + audit
   -------------------------------------------------------------------------- */
test("phase110: B2B RFQ creation validates payload, isolates buyers and supports full quote negotiation", async () => {
  const anonymous = await fetchJson("/b2b/rfqs", jsonOptions("POST", {}, {}));
  assert.equal(anonymous.response.status, 401);

  const invalid = await fetchJson("/b2b/rfqs", jsonOptions("POST", authHeaders(OWNER_ID), {
    companyName: "Acme Traders Pvt Ltd",
    contactName: "Priya Sharma",
    contactEmail: "priya@acme.test",
    contactPhone: "+919810001122",
    gstin: "INVALID",
    deliveryCity: "Mumbai",
    deliveryState: "Maharashtra",
    items: [{ productId: PHONE_ID, quantity: 2 }]
  }));
  assert.equal(invalid.response.status, 400);
  assert.equal(invalid.body.code, "INVALID_RFQ_PAYLOAD");

  const created = await fetchJson("/b2b/rfqs", jsonOptions("POST", authHeaders(OWNER_ID), {
    companyName: "Acme Traders Pvt Ltd",
    contactName: "Priya Sharma",
    contactEmail: "priya@acme.test",
    contactPhone: "+919810001122",
    gstin: GSTIN,
    deliveryCity: "Mumbai",
    deliveryState: "Maharashtra",
    notes: "Need 10 phones for branch rollout.",
    items: [{ productId: PHONE_ID, quantity: 10 }]
  }));
  assert.equal(created.response.status, 201);
  assert.equal(created.body.ok, true);
  const rfqId = created.body.rfq.id;
  assert.match(rfqId, /^EM-RFQ-[0-9A-F]{12}$/);
  assert.equal(created.body.rfq.status, "submitted");
  assert.equal(created.body.rfq.items[0].unitPrice, 6000);
  assert.equal(created.body.rfq.negotiation.length, 1);

  const ownList = await fetchJson("/b2b/rfqs", { headers: authHeaders(OWNER_ID) });
  assert.equal(ownList.response.status, 200);
  assert.equal(ownList.body.count, 1);

  const rivalRead = await fetchJson(`/b2b/rfqs/${rfqId}`, { headers: authHeaders(RIVAL_ID) });
  assert.equal(rivalRead.response.status, 403);
  assert.equal(rivalRead.body.code, "FORBIDDEN_RFQ_ACCESS");

  const adminNoMfa = await fetchJson(`/admin/b2b/rfqs/${rfqId}/quote`, jsonOptions("POST", authHeaders(ADMIN_ID), {
    items: [{ productId: PHONE_ID, quantity: 10, unitPrice: 6000 }],
    discountPercent: 5
  }));
  assert.equal(adminNoMfa.response.status, 403);
  assert.equal(adminNoMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const quoted = await fetchJson(`/admin/b2b/rfqs/${rfqId}/quote`, jsonOptions("POST", adminMfaHeaders(), {
    items: [{ productId: PHONE_ID, quantity: 10, unitPrice: 6000 }],
    discountPercent: 5,
    paymentTerms: "30% advance, 70% on dispatch",
    deliveryTerms: "Delivered Mumbai within 5 days"
  }));
  assert.equal(quoted.response.status, 201);
  assert.equal(quoted.body.rfq.status, "quoted");
  const quote = quoted.body.quote;
  assert.equal(quote.version, 1);
  assert.equal(quote.subtotal, 60000);
  assert.equal(quote.discountAmount, 3000);
  assert.equal(quote.taxableValue, 57000);
  assert.equal(quote.igst, 10260);
  assert.equal(quote.cgst, 0);
  assert.equal(quote.total, 67260);
  assert.equal(quote.supplyType, "inter_state");
  assert.equal(quote.itcEligible, true);
  assert.equal(quoted.body.rfq.currentQuote.validUntil !== null, true);

  const counter = await fetchJson(`/b2b/rfqs/${rfqId}/counter`, jsonOptions("POST", authHeaders(OWNER_ID), {
    proposedTotal: 65000,
    message: "Can we close at INR 65000?"
  }));
  assert.equal(counter.response.status, 200);
  assert.equal(counter.body.rfq.status, "negotiating");
  assert.equal(counter.body.rfq.negotiation[counter.body.rfq.negotiation.length - 1].proposedTotal, 65000);

  const adminNegotiate = await fetchJson(`/admin/b2b/rfqs/${rfqId}/negotiate`, jsonOptions("POST", adminMfaHeaders(), {
    items: [{ productId: PHONE_ID, quantity: 10, unitPrice: 5850 }],
    discountPercent: 0,
    notes: "Best enterprise rate for 10 units."
  }));
  assert.equal(adminNegotiate.response.status, 201);
  assert.equal(adminNegotiate.body.quote.version, 2);
  assert.equal(adminNegotiate.body.quote.total, 69030);

  const accepted = await fetchJson(`/b2b/rfqs/${rfqId}/accept`, jsonOptions("POST", authHeaders(OWNER_ID), {}));
  assert.equal(accepted.response.status, 200);
  assert.equal(accepted.body.rfq.status, "accepted");
  assert.equal(accepted.body.rfq.acceptedAt !== null, true);

  const closedQuote = await fetchJson(`/admin/b2b/rfqs/${rfqId}/quote`, jsonOptions("POST", adminMfaHeaders(), {
    items: [{ productId: PHONE_ID, quantity: 10, unitPrice: 6000 }]
  }));
  assert.equal(closedQuote.response.status, 409);
  assert.equal(closedQuote.body.code, "RFQ_NOT_EDITABLE");

  const adminList = await fetchJson("/admin/b2b/rfqs", { headers: adminMfaHeaders() });
  assert.equal(adminList.response.status, 200);
  assert.equal(adminList.body.count, 1);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.entityId === rfqId && entry.actionKey === "b2b_rfq_quote_issued"));
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.entityId === rfqId && entry.actionKey === "b2b_rfq_negotiated"));
});

test("phase110: B2B RFQ buyer cancel and admin reject close records cleanly", async () => {
  const created = await fetchJson("/b2b/rfqs", jsonOptions("POST", authHeaders(OWNER_ID), {
    companyName: "Acme Traders Pvt Ltd",
    contactName: "Priya Sharma",
    contactEmail: "priya@acme.test",
    contactPhone: "+919810001122",
    gstin: GSTIN,
    deliveryCity: "Mumbai",
    deliveryState: "Maharashtra",
    items: [{ productId: LAPTOP_ID, quantity: 5 }]
  }));
  assert.equal(created.response.status, 201);
  const canceled = await fetchJson(`/b2b/rfqs/${created.body.rfq.id}/cancel`, jsonOptions("POST", authHeaders(OWNER_ID), {
    message: "Requirement deferred to next quarter."
  }));
  assert.equal(canceled.response.status, 200);
  assert.equal(canceled.body.rfq.status, "cancelled");

  const second = await fetchJson("/b2b/rfqs", jsonOptions("POST", authHeaders(OWNER_ID), {
    companyName: "Acme Traders Pvt Ltd",
    contactName: "Priya Sharma",
    contactEmail: "priya@acme.test",
    contactPhone: "+919810001122",
    gstin: GSTIN,
    deliveryCity: "Mumbai",
    deliveryState: "Maharashtra",
    items: [{ productId: LAPTOP_ID, quantity: 6 }]
  }));
  const rejected = await fetchJson(`/admin/b2b/rfqs/${second.body.rfq.id}/reject`, jsonOptions("POST", adminMfaHeaders(), {
    reason: "Requested volume is temporarily unavailable."
  }));
  assert.equal(rejected.response.status, 200);
  assert.equal(rejected.body.rfq.status, "rejected");
});

/* --------------------------------------------------------------------------
   2. GST ITC corporate portal
   -------------------------------------------------------------------------- */
test("phase110: ITC profile, eligible ledger, claim filing, duplicate guard and reversal", async () => {
  const anonymous = await fetchJson("/corporate/itc/profiles");
  assert.equal(anonymous.response.status, 401);

  const invalidProfile = await fetchJson("/corporate/itc/profile", jsonOptions("POST", authHeaders(OWNER_ID), {
    companyName: "Acme Traders Pvt Ltd",
    gstin: "BADGSTIN"
  }));
  assert.equal(invalidProfile.response.status, 400);
  assert.equal(invalidProfile.body.code, "INVALID_ITC_PROFILE");

  const profile = await fetchJson("/corporate/itc/profile", jsonOptions("POST", authHeaders(OWNER_ID), {
    companyName: "Acme Traders Pvt Ltd",
    legalName: "Acme Traders Private Limited",
    gstin: GSTIN
  }));
  assert.equal(profile.response.status, 201);
  assert.equal(profile.body.profile.gstin, GSTIN);
  assert.equal(profile.body.profile.state, "Maharashtra");

  const summary = await fetchJson(`/corporate/itc/summary?gstin=${GSTIN}`, {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(summary.response.status, 200);
  assert.equal(summary.body.summary.entryCount, 1);
  assert.equal(summary.body.summary.taxableValue, 12000);
  assert.equal(summary.body.summary.igst, 2160);
  assert.equal(summary.body.summary.totalItc, 2160);
  assert.equal(summary.body.summary.availableItc, 2160);
  assert.equal(summary.body.summary.claimedItc, 0);
  assert.equal(summary.body.ledger.length, 1);
  assert.equal(summary.body.ledger[0].orderId, "phase110-order-eligible");
  assert.equal(summary.body.ledger[0].claimStatus, "available");
  assert.deepEqual(summary.body.periods, ["2026-11"]);

  const filtered = await fetchJson(`/corporate/itc/ledger?gstin=${GSTIN}&period=2026-10`, {
    headers: authHeaders(OWNER_ID)
  });
  assert.equal(filtered.response.status, 200);
  assert.equal(filtered.body.count, 0);
  assert.equal(filtered.body.summary.totalItc, 0);

  const rivalSummary = await fetchJson(`/corporate/itc/summary?gstin=${GSTIN}`, {
    headers: authHeaders(RIVAL_ID)
  });
  assert.equal(rivalSummary.response.status, 404);

  const ineligibleClaim = await fetchJson("/corporate/itc/claims", jsonOptions("POST", authHeaders(OWNER_ID), {
    gstin: GSTIN,
    orderIds: ["phase110-order-cancelled"]
  }));
  assert.equal(ineligibleClaim.response.status, 400);
  assert.equal(ineligibleClaim.body.code, "ITC_INVOICE_INELIGIBLE");

  const claim = await fetchJson("/corporate/itc/claims", jsonOptions("POST", authHeaders(OWNER_ID), {
    gstin: GSTIN,
    orderIds: ["phase110-order-eligible"]
  }));
  assert.equal(claim.response.status, 201);
  assert.equal(claim.body.claim.status, "filed");
  assert.equal(claim.body.claim.period, "2026-11");
  assert.equal(claim.body.claim.totalItc, 2160);
  assert.equal(claim.body.summary.summary.availableItc, 0);
  assert.equal(claim.body.summary.summary.claimedItc, 2160);
  assert.equal(claim.body.claim.id.startsWith("EM-ITC-CLM-"), true);

  const duplicate = await fetchJson("/corporate/itc/claims", jsonOptions("POST", authHeaders(OWNER_ID), {
    gstin: GSTIN,
    orderIds: ["phase110-order-eligible"]
  }));
  assert.equal(duplicate.response.status, 409);
  assert.equal(duplicate.body.code, "ITC_ALREADY_CLAIMED");

  const reversed = await fetchJson(`/corporate/itc/claims/${claim.body.claim.id}/reverse`, jsonOptions("POST", authHeaders(OWNER_ID), {
    gstin: GSTIN
  }));
  assert.equal(reversed.response.status, 200);
  assert.equal(reversed.body.claim.status, "reversed");
  assert.equal(reversed.body.summary.summary.availableItc, 2160);
  assert.equal(reversed.body.summary.summary.claimedItc, 0);

  const refiled = await fetchJson("/corporate/itc/claims", jsonOptions("POST", authHeaders(OWNER_ID), {
    gstin: GSTIN,
    orderIds: ["phase110-order-eligible"]
  }));
  assert.equal(refiled.response.status, 201);
  assert.equal(refiled.body.summary.summary.availableItc, 0);
  assert.equal(refiled.body.claim.period, "2026-11");
});

/* --------------------------------------------------------------------------
   3. Storefront CMS / Visual Editor
   -------------------------------------------------------------------------- */
test("phase110: CMS draft privacy, 11-language overrides, publish, rollback, history and 2FA gates", async () => {
  const initialPublic = await fetchJson("/cms/storefront");
  assert.equal(initialPublic.response.status, 200);
  assert.equal(initialPublic.body.published, false);
  assert.equal(initialPublic.body.version, 0);
  assert.ok(Array.isArray(initialPublic.body.content.heroBanners));
  assert.equal(initialPublic.body.content.heroBanners.length >= 2, true);

  const noAuth = await fetchJson("/admin/cms/draft", { headers: {} });
  assert.equal(noAuth.response.status, 401);

  const adminNoMfa = await fetchJson("/admin/cms/draft", { headers: authHeaders(ADMIN_ID) });
  assert.equal(adminNoMfa.response.status, 403);
  assert.equal(adminNoMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const draftSave = await fetchJson("/admin/cms/draft", jsonOptions("PUT", adminMfaHeaders(), {
    changeNote: "Diwali campaign draft",
    content: {
      heroBanners: [
        {
          id: "hero-electromart-savings",
          enabled: true,
          image: "https://electromart.in/banner.jpg",
          href: "javascript:alert(1)",
          translations: {
            en: { title: "Diwali Mega Savings", subtitle: "Up to 40% off electronics", cta: "Shop Now" },
            hi: { title: "दिवाली महा बचत", subtitle: "इलेक्ट्रॉनिक्स पर 40% तक छूट", cta: "अभी खरीदें" },
            ta: { title: "தீபாவளி சேமிப்பு", subtitle: "40% வரை தள்ளுபடி", cta: "இப்போது வாங்க" },
            ur: { title: "دیوالی بچت", subtitle: "40% تک رعایت", cta: "ابھی خریدیں" }
          }
        }
      ],
      announcements: [
        {
          id: "announcement-diwali",
          enabled: true,
          href: "deals.html",
          translations: { en: "Diwali deals are live on ElectroMart", hi: "दिवाली डील्स अब लाइव हैं" }
        }
      ],
      departments: [
        {
          id: "dept-mobiles",
          icon: "📱",
          href: "products.html?category=mobile",
          translations: { en: "Mobiles", hi: "मोबाइल", ta: "மொபைல்கள்", bn: "মোবাইল" }
        }
      ],
      footer: {
        columns: [
          {
            id: "footer-shop",
            translations: { en: "Shop", hi: "शॉप" },
            links: [
              { id: "footer-link-deals", href: "deals.html", translations: { en: "Deals", hi: "डील्स" } }
            ]
          }
        ],
        notice: { id: "footer-notice", translations: { en: "GST invoices on every order", hi: "हर ऑर्डर पर GST इनवॉइस" } }
      }
    }
  }));
  assert.equal(draftSave.response.status, 200);
  assert.equal(draftSave.body.draft.version, 1);
  assert.equal(draftSave.body.published.version, 0);
  assert.equal(draftSave.body.hasUnpublishedChanges, true);
  const draftHero = draftSave.body.content.heroBanners[0];
  assert.equal(draftHero.href, "#", "unsafe javascript href must be sanitized");
  assert.equal(draftHero.translations.hi.title, "दिवाली महा बचत");
  assert.equal(draftHero.translations.ta.cta, "இப்போது வாங்க");
  assert.equal(draftHero.translations.ur.title, "دیوالی بچت");
  assert.equal(draftSave.body.content.departments[0].translations.bn.label, "মোবাইল");
  assert.equal(Object.keys(draftHero.translations).length, 11);

  const publicBeforePublish = await fetchJson("/cms/storefront");
  assert.equal(publicBeforePublish.body.published, false);
  assert.equal(publicBeforePublish.body.version, 0);
  assert.notEqual(publicBeforePublish.body.content.heroBanners[0].translations.hi.title, "दिवाली महा बचत");

  const preview = await fetchJson("/admin/cms/preview", { headers: adminMfaHeaders() });
  assert.equal(preview.response.status, 200);
  assert.equal(preview.body.preview, true);
  assert.equal(preview.body.draftVersion, 1);
  assert.equal(preview.body.content.heroBanners[0].translations.hi.title, "दिवाली महा बचत");

  const publishedV1 = await fetchJson("/admin/cms/publish", jsonOptions("POST", adminMfaHeaders(), {
    note: "Publish Diwali campaign"
  }));
  assert.equal(publishedV1.response.status, 200);
  assert.equal(publishedV1.body.published.version, 1);
  assert.equal(publishedV1.body.hasUnpublishedChanges, false);

  const publicAfterPublish = await fetchJson("/cms/storefront");
  assert.equal(publicAfterPublish.body.published, true);
  assert.equal(publicAfterPublish.body.version, 1);
  assert.equal(publicAfterPublish.body.content.heroBanners[0].translations.hi.title, "दिवाली महा बचत");
  assert.equal(publicAfterPublish.body.content.announcements[0].translations.hi.text, "दिवाली डील्स अब लाइव हैं");

  const draftV2 = await fetchJson("/admin/cms/draft", jsonOptions("PUT", adminMfaHeaders(), {
    content: {
      announcements: [
        {
          id: "announcement-diwali",
          enabled: true,
          href: "deals.html",
          translations: { en: "Winter clearance is live", hi: "विंटर सेल लाइव है" }
        }
      ]
    }
  }));
  assert.equal(draftV2.response.status, 200);
  assert.equal(draftV2.body.draft.version, 2);
  assert.equal(draftV2.body.content.heroBanners[0].translations.hi.title, "दिवाली महा बचत", "omitted sections must retain previous draft content");
  assert.equal(draftV2.body.content.announcements[0].translations.hi.text, "विंटर सेल लाइव है");

  const publishedV2 = await fetchJson("/admin/cms/publish", jsonOptions("POST", adminMfaHeaders(), {}));
  assert.equal(publishedV2.body.published.version, 2);
  const publicV2 = await fetchJson("/cms/storefront");
  assert.equal(publicV2.body.content.announcements[0].translations.hi.text, "विंटर सेल लाइव है");

  const rollback = await fetchJson("/admin/cms/rollback", jsonOptions("POST", adminMfaHeaders(), {
    version: 1,
    note: "Restore Diwali campaign"
  }));
  assert.equal(rollback.response.status, 200);
  assert.equal(rollback.body.rolledBackTo, 1);
  assert.equal(rollback.body.published.version, 3);
  assert.equal(rollback.body.content.announcements[0].translations.hi.text, "दिवाली डील्स अब लाइव हैं");

  const publicV3 = await fetchJson("/cms/storefront");
  assert.equal(publicV3.body.version, 3);
  assert.equal(publicV3.body.content.announcements[0].translations.hi.text, "दिवाली डील्स अब लाइव हैं");

  const missingRollback = await fetchJson("/admin/cms/rollback", jsonOptions("POST", adminMfaHeaders(), { version: 99 }));
  assert.equal(missingRollback.response.status, 404);
  assert.equal(missingRollback.body.code, "CMS_VERSION_NOT_FOUND");

  const history = await fetchJson("/admin/cms/history", { headers: adminMfaHeaders() });
  assert.equal(history.response.status, 200);
  const actions = history.body.entries.map((entry) => entry.action);
  assert.ok(actions.includes("draft_saved"));
  assert.ok(actions.includes("published"));
  assert.ok(actions.includes("rolled_back"));
  assert.equal(history.body.entries[0].action, "rolled_back");
  assert.equal(history.body.entries[0].targetVersion, 1);
  assert.ok(history.body.entries.some((entry) => entry.action === "published" && entry.version === 1 && entry.snapshot));

  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "cms_draft_saved"));
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "cms_published"));
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "cms_rolled_back"));

  const customerDraft = await fetchJson("/admin/cms/draft", jsonOptions("PUT", authHeaders(OWNER_ID), {
    content: { announcements: [] }
  }));
  assert.equal(customerDraft.response.status, 403);
});
