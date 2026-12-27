/* ==========================================================================
   ElectroMart - Phase 122 seller finance & order ops automation suite
   --------------------------------------------------------------------------
   Locks the Phase 122 contract:

     1. Auditable bulk CSV exports for orders, refunds and GST tax splits
        (CGST/SGST vs IGST) in Pan-India INR with formula-injection defense.
     2. Idempotent daily sales + low-stock/restock digest keyed by the India
        (Asia/Kolkata) calendar date, plus the bounded digest scheduler.
     3. Deterministic courier and COD/prepaid RTO risk scoring with localized
        admin status labels across all 11 Indian languages.
     4. Admin finance/ops routes enforce auth + admin role + step-up 2FA,
        write audit entries on every export/risk view/digest run and never
        leak caches. Existing invoice and dispatch endpoints stay intact.

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const CUSTOMER_ID = "phase122-customer";
const CUSTOMER_EMAIL = "customer.phase122@electromart.test";
const RISK_USER_ID = "phase122-risk-customer";
const RISK_EMAIL = "risk.phase122@electromart.test";
const ADMIN_ID = "phase122-admin";
const ADMIN_EMAIL = "admin.phase122@electromart.test";

const INTRA_ORDER_ID = "p122-order-intra";
const INTER_ORDER_ID = "p122-order-inter";
const CANCELLED_ORDER_ID = "p122-order-cancelled";
const RETURNED_ORDER_ID = "p122-order-returned";
const OLD_DELIVERED_ORDER_ID = "p122-order-old-delivered";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase122-seller-ops-jwt-secret-2026-abcdefghij",
  PII_ENCRYPTION_KEY: "phase122-seller-ops-pii-key-2026-abcdefghij",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase122ops1234",
  RAZORPAY_KEY_SECRET: "phase122-seller-ops-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase122-seller-ops-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase122-seller-ops-otp-pepper-2026-abcdefghij",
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
  SELLER_OPS_DIGEST_RUN_ON_START: "false"
};

const previousEnv = {};
Object.keys(ENV_OVERRIDES).forEach((key) => {
  previousEnv[key] = process.env[key];
  process.env[key] = ENV_OVERRIDES[key];
});

const {
  EXPORT_KINDS,
  RTO_HIGH_RISK_THRESHOLD,
  RTO_RISK_LABELS,
  SELLER_FINANCE_CSV_CONTENT_TYPE,
  SUPPORTED_SELLER_OPS_LANGUAGES,
  buildGstTaxExportCsv,
  buildOrdersCsv,
  buildRefundsCsv,
  buildRtoRiskReport,
  buildSellerFinanceExport,
  calculateOrderRtoRisk,
  dateKeyInIndia,
  escapeCsvCell,
  formatInrSafe,
  runDailySellerDigest,
  scoreOrderRtoRisk,
  validateExportRange
} = require("../src/lib/sellerFinanceEngine");
const {
  SUPPORTED_SELLER_OPS_LANGUAGES: TEMPLATE_LANGUAGES,
  RTO_LABEL_KEYS,
  buildLocalizedRtoStatusLabels,
  getRtoRiskLabel,
  getRtoRiskLabels,
  normalizeSellerOpsLanguage
} = require("../src/lib/sellerOpsTemplates");
const {
  getSellerDigestSchedulerStatus,
  resolveSellerDigestSchedulerConfig,
  runScheduledSellerDigest,
  startSellerDigestScheduler,
  stopSellerDigestScheduler
} = require("../src/lib/sellerOpsDigestScheduler");
const { normalizeNotificationPreferences } = require("../src/lib/notificationPreferences");
const { formatInr } = require("../src/lib/cartRecoveryTemplates");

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
      buildUser(CUSTOMER_ID, "Phase 122 Customer", CUSTOMER_EMAIL, "customer", "+919800012201"),
      buildUser(RISK_USER_ID, "Phase 122 Risk Customer", RISK_EMAIL, "customer", "+919800012202"),
      buildUser(ADMIN_ID, "Phase 122 Admin", ADMIN_EMAIL, "admin", "+919800012203")
    ],
    products: [
      {
        id: "p122-mobile",
        sku: "EM-P122-MOB",
        name: "ElectroMart Nova 5G Smartphone",
        brand: "ElectroMart",
        category: "mobile",
        price: 10000,
        gstRate: 0.18,
        stock: 0,
        status: "active"
      },
      {
        id: "p122-laptop",
        sku: "EM-P122-LAP",
        name: "ElectroMart AirBook Pro 14 Laptop",
        brand: "ElectroMart",
        category: "laptop",
        price: 50000,
        gstRate: 0.18,
        stock: 1,
        status: "active"
      },
      {
        id: "p122-earbuds",
        sku: "EM-P122-BUD",
        name: "ElectroMart SoundPods Earbuds",
        brand: "ElectroMart",
        category: "audio",
        price: 2000,
        gstRate: 0.18,
        stock: 12,
        status: "active"
      }
    ],
    orders: [
      {
        id: INTRA_ORDER_ID,
        userId: CUSTOMER_ID,
        customerEmail: CUSTOMER_EMAIL,
        customerName: "Phase 122 Customer",
        items: [
          { productId: "p122-mobile", name: "ElectroMart Nova 5G Smartphone", quantity: 1, price: 10000, lineTotal: 10000 }
        ],
        shippingAddress: "12 Connaught Place, New Delhi, Delhi 110001",
        paymentMethod: "upi",
        paymentStatus: "paid",
        status: "delivered",
        courierName: "Delhivery",
        subtotal: 10000,
        discount: 0,
        shipping: 0,
        tax: 1800,
        total: 11800,
        updatedAt: "2026-12-27T05:00:00.000Z",
        createdAt: "2026-12-27T04:30:00.000Z"
      },
      {
        id: INTER_ORDER_ID,
        userId: CUSTOMER_ID,
        customerEmail: CUSTOMER_EMAIL,
        customerName: "Phase 122 Customer",
        items: [
          { productId: "p122-laptop", name: "ElectroMart AirBook Pro 14 Laptop", quantity: 1, price: 50000, lineTotal: 50000 }
        ],
        shippingAddress: "45 Residency Road, Bengaluru, Karnataka 560025",
        paymentMethod: "cod",
        paymentStatus: "pending",
        status: "processing",
        courierName: "BlueDart",
        subtotal: 50000,
        discount: 0,
        shipping: 0,
        tax: 9000,
        total: 59000,
        createdAt: "2026-12-27T06:00:00.000Z"
      },
      {
        id: CANCELLED_ORDER_ID,
        userId: RISK_USER_ID,
        customerEmail: RISK_EMAIL,
        customerName: "Phase 122 Risk Customer",
        items: [
          { productId: "p122-earbuds", name: "ElectroMart SoundPods Earbuds", quantity: 1, price: 2000, lineTotal: 2000 }
        ],
        shippingAddress: "12 Connaught Place, New Delhi, Delhi 110001",
        paymentMethod: "cod",
        paymentStatus: "pending",
        status: "cancelled",
        courierName: "BlueDart",
        subtotal: 2000,
        discount: 0,
        shipping: 0,
        tax: 360,
        total: 2360,
        createdAt: "2026-12-27T06:30:00.000Z"
      },
      {
        id: RETURNED_ORDER_ID,
        userId: RISK_USER_ID,
        customerEmail: RISK_EMAIL,
        customerName: "Phase 122 Risk Customer",
        items: [
          { productId: "p122-earbuds", name: "ElectroMart SoundPods Earbuds", quantity: 1, price: 2000, lineTotal: 2000 }
        ],
        shippingAddress: "Sector 9, Gurugram, Haryana 122001",
        paymentMethod: "cash on delivery",
        paymentStatus: "pending",
        status: "returned",
        courierName: "BlueDart",
        subtotal: 2000,
        discount: 0,
        shipping: 0,
        tax: 360,
        total: 2360,
        createdAt: "2026-12-19T05:00:00.000Z"
      },
      {
        id: OLD_DELIVERED_ORDER_ID,
        userId: CUSTOMER_ID,
        customerEmail: CUSTOMER_EMAIL,
        customerName: "Phase 122 Customer",
        items: [
          { productId: "p122-earbuds", name: "ElectroMart SoundPods Earbuds", quantity: 1, price: 2000, lineTotal: 2000 }
        ],
        shippingAddress: "12 Connaught Place, New Delhi, Delhi 110001",
        paymentMethod: "upi",
        paymentStatus: "paid",
        status: "delivered",
        courierName: "Delhivery",
        subtotal: 2000,
        discount: 0,
        shipping: 0,
        tax: 360,
        total: 2360,
        createdAt: "2026-12-18T05:00:00.000Z"
      }
    ],
    afterSalesCases: [
      {
        id: "p122-refund-1",
        rmaNumber: "RMA-122-1",
        orderId: INTRA_ORDER_ID,
        type: "return",
        resolution: "refund",
        status: "refunded",
        refundStatus: "refunded",
        reason: "Damaged screen, 5\" crack",
        refundAmount: 1800,
        refundDestination: "source",
        refundSettlementId: "SETTLE-122-1",
        refundedAt: "2026-12-27T07:00:00.000Z",
        createdAt: "2026-12-26T07:00:00.000Z",
        updatedAt: "2026-12-27T07:00:00.000Z"
      },
      {
        id: "p122-refund-rejected",
        rmaNumber: "RMA-122-2",
        orderId: INTER_ORDER_ID,
        type: "return",
        resolution: "refund",
        status: "rejected",
        refundStatus: "rejected",
        reason: "Outside return window",
        refundAmount: 500,
        refundDestination: "source",
        refundedAt: "2026-12-27T08:00:00.000Z",
        createdAt: "2026-12-26T08:00:00.000Z"
      }
    ],
    inventorySettings: {
      defaultLowStockThreshold: 2,
      restockTarget: 5
    },
    adminAuditTrail: [],
    sellerDailyDigests: [],
    sellerOpsEvents: [],
    inventoryReservations: [],
    orderNotifications: [],
    coupons: [],
    authOtpChallenges: [],
    orderOtpChallenges: [],
    securityAuditLog: [],
    paymentSourceReservations: [],
    payments: [],
    paymentWebhookEvents: [],
    loyaltyLedger: [],
    coinsLedger: []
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

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  stopSellerDigestScheduler();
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
  stopSellerDigestScheduler();
  resetRateLimitStore();
});

test("phase122: CSV escaping neutralizes spreadsheet formulas and quotes fields", () => {
  assert.equal(escapeCsvCell("=1+1"), "'=1+1");
  assert.equal(escapeCsvCell("+SUM(A1)"), "'+SUM(A1)");
  assert.equal(escapeCsvCell("@cmd"), "'@cmd");
  assert.equal(escapeCsvCell("-2+3"), "'-2+3");
  assert.equal(escapeCsvCell("-500"), "-500");
  assert.equal(escapeCsvCell("a,\"b\"\nc"), "\"a,\"\"b\"\"\nc\"");
  assert.equal(escapeCsvCell(null), "");
  assert.equal(escapeCsvCell(undefined), "");
});

test("phase122: orders and GST CSV exports split CGST/SGST vs IGST in INR with date checks", () => {
  const db = buildFixtureDb();
  assert.deepEqual(EXPORT_KINDS, ["orders", "refunds", "gst"]);
  assert.equal(SELLER_FINANCE_CSV_CONTENT_TYPE, "text/csv; charset=utf-8");
  assert.equal(formatInrSafe(11800), formatInr(11800));
  assert.equal(formatInrSafe(11800), "₹11,800");

  const invalidRange = validateExportRange({ from: "2026-12-30", to: "2026-12-01" });
  assert.equal(invalidRange.ok, false);
  assert.equal(invalidRange.status, 400);
  assert.equal(invalidRange.code, "INVALID_EXPORT_DATE_RANGE");

  const badKind = buildSellerFinanceExport(db, "customers");
  assert.equal(badKind.ok, false);
  assert.equal(badKind.code, "INVALID_EXPORT_KIND");

  const ranged = buildSellerFinanceExport(db, "orders", {
    from: "2026-12-27",
    to: "2026-12-27"
  });
  assert.equal(ranged.ok, true);
  assert.equal(ranged.kind, "orders");
  assert.equal(ranged.currency, "INR");
  assert.equal(ranged.rowCount, 3);
  assert.equal(ranged.totals.totalInr, 73160);
  assert.equal(ranged.totals.cgstInr, 1080);
  assert.equal(ranged.totals.sgstInr, 1080);
  assert.equal(ranged.totals.igstInr, 9000);
  assert.match(ranged.csv, /^order_id,created_at,status,/);
  assert.match(ranged.csv, new RegExp(INTRA_ORDER_ID));
  assert.match(ranged.csv, new RegExp(CANCELLED_ORDER_ID));
  assert.match(ranged.csv, /"₹11,800"/);
  assert.doesNotMatch(ranged.csv, new RegExp(RETURNED_ORDER_ID));
  assert.doesNotMatch(ranged.csv, new RegExp(OLD_DELIVERED_ORDER_ID));

  const filteredStatus = buildOrdersCsv(db.orders, { status: "cancelled", products: db.products });
  assert.equal(filteredStatus.ok, true);
  assert.equal(filteredStatus.rowCount, 1);
  assert.match(filteredStatus.csv, new RegExp(CANCELLED_ORDER_ID));

  const gst = buildGstTaxExportCsv(db.orders, db.products, {
    from: "2026-12-27",
    to: "2026-12-27"
  });
  assert.equal(gst.ok, true);
  assert.equal(gst.rowCount, 2);
  assert.equal(gst.totals.invoiceCount, 2);
  assert.equal(gst.totals.cgstInr, 900);
  assert.equal(gst.totals.sgstInr, 900);
  assert.equal(gst.totals.igstInr, 9000);
  assert.equal(gst.totals.taxTotalInr, 10800);
  assert.match(gst.csv, /^invoice_number,order_id,issued_at,place_of_supply,/);
  assert.match(gst.csv, new RegExp(`INV-${INTRA_ORDER_ID}[^\\r\\n]*CGST_SGST,10000,9,900,9,900,0,0,1800,11800,"₹11,800"`));
  assert.match(gst.csv, new RegExp(`INV-${INTER_ORDER_ID}[^\\r\\n]*IGST,50000,0,0,0,0,18,9000,9000,59000,"₹59,000"`));

  const interOnly = buildGstTaxExportCsv(db.orders, db.products, {
    taxType: "IGST",
    from: "2026-12-27",
    to: "2026-12-27"
  });
  assert.equal(interOnly.rowCount, 1);
  assert.equal(interOnly.totals.igstInr, 9000);
  assert.equal(interOnly.totals.cgstInr, 0);
});

test("phase122: refunds CSV exports settled refunds in INR, excludes rejected cases and validates ranges", () => {
  const db = buildFixtureDb();
  const refunds = buildRefundsCsv(db, { from: "2026-12-27", to: "2026-12-27" });
  assert.equal(refunds.ok, true);
  assert.equal(refunds.kind, "refunds");
  assert.equal(refunds.currency, "INR");
  assert.equal(refunds.rowCount, 1);
  assert.equal(refunds.totals.refundCount, 1);
  assert.equal(refunds.totals.refundAmountInr, 1800);
  assert.match(refunds.csv, /^case_id,rma_number,order_id,type,resolution,status,reason,/);
  assert.match(refunds.csv, /p122-refund-1,RMA-122-1,p122-order-intra/);
  assert.match(refunds.csv, /"Damaged screen, 5"" crack"/);
  assert.match(refunds.csv, /"₹1,800"/);
  assert.doesNotMatch(refunds.csv, /p122-refund-rejected/);

  const allRefunds = buildSellerFinanceExport(db, "refunds", {});
  assert.equal(allRefunds.ok, true);
  assert.equal(allRefunds.rowCount, 1);

  const invalid = buildRefundsCsv(db, { from: "not-a-date" });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, "INVALID_EXPORT_DATE_RANGE");
});

test("phase122: daily digest is idempotent per IST date and surfaces low-stock/restock alerts", () => {
  const db = buildFixtureDb();
  assert.equal(dateKeyInIndia("2026-12-27T18:45:00.000Z"), "2026-12-28");
  assert.equal(dateKeyInIndia("2026-12-27T18:20:00.000Z"), "2026-12-27");

  const invalid = runDailySellerDigest(db, { dateKey: "27-12-2026" });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.status, 400);
  assert.equal(invalid.code, "INVALID_DIGEST_DATE");
  assert.equal(db.sellerDailyDigests.length, 0);

  const first = runDailySellerDigest(db, {
    dateKey: "2026-12-27",
    now: "2026-12-27T10:00:00.000Z",
    actor: "admin.phase122@electromart.test",
    trigger: "test"
  });
  assert.equal(first.ok, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.mutated, true);
  const digest = first.digest;
  assert.equal(digest.id, "SD-2026-12-27");
  assert.equal(digest.kind, "electromart-seller-daily-digest");
  assert.equal(digest.currency, "INR");
  assert.equal(digest.timezone, "Asia/Kolkata");
  assert.equal(digest.sales.totalOrders, 3);
  assert.equal(digest.sales.netOrders, 2);
  assert.equal(digest.sales.cancelledOrRefundedOrders, 1);
  assert.equal(digest.sales.grossOrderValueInr, 70800);
  assert.equal(digest.sales.grossOrderValueFormatted, "₹70,800");
  assert.equal(digest.sales.refundCount, 1);
  assert.equal(digest.sales.refundAmountInr, 1800);
  assert.equal(digest.sales.refundAmountFormatted, "₹1,800");
  assert.equal(digest.sales.netRevenueInr, 69000);
  assert.equal(digest.sales.netRevenueFormatted, "₹69,000");
  assert.equal(digest.sales.averageOrderValueInr, 35400);
  assert.equal(digest.sales.codOrders, 1);
  assert.equal(digest.sales.prepaidOrders, 1);
  assert.equal(digest.sales.codRevenueInr, 59000);
  assert.equal(digest.sales.prepaidRevenueInr, 11800);
  assert.equal(digest.sales.tax.taxableValueInr, 60000);
  assert.equal(digest.sales.tax.cgstInr, 900);
  assert.equal(digest.sales.tax.sgstInr, 900);
  assert.equal(digest.sales.tax.igstInr, 9000);
  assert.equal(digest.sales.tax.taxTotalInr, 10800);
  assert.equal(digest.sales.topProducts.length, 2);
  assert.equal(digest.inventory.threshold, 2);
  assert.equal(digest.inventory.restockTarget, 5);
  assert.equal(digest.inventory.counts.out, 1);
  assert.equal(digest.inventory.counts.low, 1);
  assert.equal(digest.inventory.counts.healthy, 1);
  assert.equal(digest.inventory.restockRecommendations.length, 2);
  assert.equal(digest.inventory.restockRecommendations[0].status, "out");
  assert.equal(digest.inventory.restockRecommendations[0].urgency, "critical");
  assert.equal(digest.inventory.restockRecommendations[1].status, "low");
  assert.equal(digest.inventory.restockRecommendations[1].urgency, "high");
  assert.equal(digest.inventory.totalRestockUnits, 9);
  assert.match(digest.message, /ElectroMart daily seller digest 2026-12-27/);
  assert.match(digest.message, /₹70,800/);
  assert.match(digest.message, /₹1,800/);
  assert.doesNotMatch(digest.message, FORBIDDEN_BRAND);
  assert.equal(db.sellerDailyDigests.length, 1);
  assert.equal(db.sellerOpsEvents.some((event) => event.type === "seller_daily_digest_generated"), true);

  const second = runDailySellerDigest(db, {
    dateKey: "2026-12-27",
    now: "2026-12-27T11:00:00.000Z",
    actor: "system",
    trigger: "interval"
  });
  assert.equal(second.ok, true);
  assert.equal(second.duplicate, true);
  assert.equal(second.alreadyGenerated, true);
  assert.equal(second.mutated, false);
  assert.equal(second.digest.revision, 1);
  assert.equal(db.sellerDailyDigests.length, 1);
  assert.equal(db.sellerOpsEvents.filter((event) => event.type === "seller_daily_digest_generated").length, 1);

  const forced = runDailySellerDigest(db, {
    dateKey: "2026-12-27",
    now: "2026-12-27T12:00:00.000Z",
    force: true,
    actor: "admin",
    trigger: "admin"
  });
  assert.equal(forced.ok, true);
  assert.equal(forced.duplicate, false);
  assert.equal(forced.mutated, true);
  assert.equal(forced.digest.revision, 2);
  assert.equal(db.sellerDailyDigests.length, 1);
});

test("phase122: courier & RTO risk scoring separates COD/prepaid risk levels deterministically", () => {
  const low = scoreOrderRtoRisk({
    id: "risk-low",
    total: 2500,
    paymentMethod: "upi",
    paymentStatus: "paid",
    shippingAddress: "12 Connaught Place, New Delhi, Delhi 110001",
    shippingState: "Delhi",
    phoneVerified: true,
    courierName: "Delhivery"
  });
  assert.equal(low.ok, true);
  assert.equal(low.currency, "INR");
  assert.equal(low.paymentMode, "prepaid");
  assert.equal(low.isPrepaid, true);
  assert.equal(low.riskTier, "low");
  assert.equal(low.actionKey, "prepaid_safe");
  assert.equal(low.actionLabel, "Prepaid - standard dispatch");
  assert.equal(low.riskScore < 35, true);
  assert.match(low.reasons.map((item) => item.code).join(","), /prepaid_order/);
  assert.match(low.reasons.map((item) => item.code).join(","), /customer_verified/);

  const medium = scoreOrderRtoRisk({
    id: "risk-medium",
    total: 2500,
    paymentMethod: "cod",
    paymentStatus: "pending",
    shippingAddress: "12 Connaught Place, New Delhi, Delhi 110001",
    phoneVerified: true,
    courierName: "Delhivery"
  });
  assert.equal(medium.paymentMode, "cod");
  assert.equal(medium.isCod, true);
  assert.equal(medium.riskTier, "medium");
  assert.equal(medium.actionKey, "cod_verify");
  assert.equal(medium.requiresCodVerification, true);
  assert.equal(medium.recommendPrepaidOnly, true);
  assert.equal(medium.riskScore >= 35 && medium.riskScore < RTO_HIGH_RISK_THRESHOLD, true);

  const high = scoreOrderRtoRisk({
    id: "risk-high",
    total: 65000,
    paymentMethod: "cash on delivery",
    paymentStatus: "pending",
    shippingAddress: {
      line1: "H No 4",
      city: "Patna",
      state: "Bihar",
      pincode: "80"
    },
    courierName: "BlueDart"
  }, {
    language: "hi",
    customerHistory: { rtoOrders: 2, cancelledOrders: 2 },
    courierRtoRate: 0.22
  });
  assert.equal(high.isCod, true);
  assert.equal(high.riskTier, "high");
  assert.equal(high.riskScore >= RTO_HIGH_RISK_THRESHOLD, true);
  assert.equal(high.actionKey, "blocked_cod");
  assert.equal(high.statusLabel, "COD ब्लॉक - केवल प्रीपेड");
  assert.equal(high.riskTierLabel, "उच्च RTO जोखिम");
  assert.equal(high.paymentModeLabel, "कैश ऑन डिलीवरी");
  assert.equal(high.requiresManualReview, true);
  assert.equal(high.recommendPrepaidOnly, true);
  const reasonCodes = high.reasons.map((item) => item.code);
  ["cod_order", "high_value_order", "missing_pincode", "customer_unverified", "prior_rto_history", "prior_cancellation_history", "weak_courier_performance"].forEach((code) => {
    assert.equal(reasonCodes.includes(code), true, `missing risk reason ${code}`);
  });
  assert.equal(calculateOrderRtoRisk === scoreOrderRtoRisk, true);

  const db = buildFixtureDb();
  const report = buildRtoRiskReport(db, { language: "te", limit: 3 });
  assert.equal(report.ok, true);
  assert.equal(report.kind, "electromart-courier-rto-risk-report");
  assert.equal(report.language, "te");
  assert.equal(report.summary.totalOrders, db.orders.length);
  assert.equal(report.summary.codOrders, 3);
  assert.equal(report.summary.prepaidOrders, 2);
  assert.equal(report.orderScores.length, 3);
  assert.equal(report.courierPerformance.length, 2);
  assert.equal(report.statusLabels.high, RTO_RISK_LABELS.te.high);
  assert.equal(report.statusLabels.courier_poor, RTO_RISK_LABELS.te.courier_poor);
  assert.doesNotMatch(JSON.stringify(report), FORBIDDEN_BRAND);
});

test("phase122: RTO status labels and translations cover all 11 Indian languages without forbidden brands", () => {
  assert.deepEqual(SUPPORTED_SELLER_OPS_LANGUAGES, [
    "en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"
  ]);
  assert.deepEqual(TEMPLATE_LANGUAGES, SUPPORTED_SELLER_OPS_LANGUAGES);
  assert.equal(normalizeSellerOpsLanguage("HI"), "hi");
  assert.equal(normalizeSellerOpsLanguage("unknown"), "en");
  assert.equal(getRtoRiskLabel("xx", "high"), RTO_RISK_LABELS.en.high);
  assert.equal(getRtoRiskLabel("gu", "missing", "low"), RTO_RISK_LABELS.gu.low);
  assert.equal(getRtoRiskLabels("pa").labels.low, RTO_RISK_LABELS.pa.low);

  const all = buildLocalizedRtoStatusLabels();
  assert.equal(Object.keys(all).length, 11);
  SUPPORTED_SELLER_OPS_LANGUAGES.forEach((language) => {
    assert.ok(RTO_RISK_LABELS[language], `missing labels for ${language}`);
    RTO_LABEL_KEYS.forEach((key) => {
      const value = RTO_RISK_LABELS[language][key];
      assert.equal(typeof value, "string", `${language}.${key} must be a string`);
      assert.ok(value.trim().length > 0, `${language}.${key} must not be empty`);
      assert.doesNotMatch(value, FORBIDDEN_BRAND);
    });
    assert.equal(all[language].language, language);
    assert.equal(typeof all[language].high, "string");
  });

  const translationsPath = path.join(__dirname, "..", "..", "translations.js");
  const translationsSource = fs.readFileSync(translationsPath, "utf8");
  const blockStart = translationsSource.indexOf("var PHASE122_SELLER_OPS_I18N");
  const blockEnd = translationsSource.indexOf("/* PHASE122_SELLER_OPS_I18N_END */");
  assert.equal(blockStart > 0, true);
  assert.equal(blockEnd > blockStart, true);
  const phase122Block = translationsSource.slice(blockStart, blockEnd);
  assert.match(phase122Block, /seller_ops_rto_low:/);
  assert.match(phase122Block, /seller_ops_action_blocked_cod:/);
  assert.match(phase122Block, /seller_ops_export_orders:/);
  assert.match(phase122Block, /seller_ops_digest_title:/);
  assert.equal((phase122Block.match(/seller_ops_rto_low:/g) || []).length, 11);
  assert.doesNotMatch(phase122Block, FORBIDDEN_BRAND);
});

test("phase122: digest scheduler runs idempotently and respects enablement config", async () => {
  const defaults = resolveSellerDigestSchedulerConfig({ enabled: true, runOnStart: false });
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.runOnStart, false);
  assert.equal(defaults.intervalMs, 60 * 60 * 1000);
  assert.equal(resolveSellerDigestSchedulerConfig({ enabled: "false" }).enabled, false);

  const first = await runScheduledSellerDigest({
    dateKey: "2026-12-27",
    now: "2026-12-27T10:00:00.000Z",
    trigger: "test"
  });
  assert.equal(first.ok, true);
  assert.equal(first.mutated, true);
  assert.equal(fixtureDb.sellerDailyDigests.length, 1);
  const second = await runScheduledSellerDigest({
    dateKey: "2026-12-27",
    now: "2026-12-27T10:05:00.000Z",
    trigger: "test"
  });
  assert.equal(second.ok, true);
  assert.equal(second.duplicate, true);
  assert.equal(second.mutated, false);
  assert.equal(fixtureDb.sellerDailyDigests.length, 1);

  assert.equal(startSellerDigestScheduler({ enabled: false }), null);
  assert.equal(getSellerDigestSchedulerStatus().enabled, false);
  const started = startSellerDigestScheduler({ enabled: true, runOnStart: false, intervalMinutes: 30 });
  assert.ok(started && typeof started.stop === "function");
  const status = getSellerDigestSchedulerStatus();
  assert.equal(status.enabled, true);
  assert.equal(status.active, true);
  assert.equal(status.intervalMs, 30 * 60 * 1000);
  stopSellerDigestScheduler();
  assert.equal(getSellerDigestSchedulerStatus().active, false);
});

test("phase122: HTTP exports, RTO risk and digests are admin 2FA gated, audited and no-store", async () => {
  const anonymous = await fetchJson("/api/admin/seller-finance/exports/orders.csv");
  assert.equal(anonymous.response.status, 401);

  const customer = await fetchJson("/api/admin/seller-finance/exports/orders.csv", {
    headers: authHeaders(CUSTOMER_ID)
  });
  assert.equal(customer.response.status, 403);

  const noMfa = await fetchJson("/api/admin/seller-finance/exports/orders.csv", {
    headers: authHeaders(ADMIN_ID)
  });
  assert.equal(noMfa.response.status, 403);
  assert.equal(noMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const ordersCsv = await fetchText("/api/admin/seller-finance/exports/orders.csv?from=2026-12-27&to=2026-12-27", {
    headers: adminMfaHeaders()
  });
  assert.equal(ordersCsv.response.status, 200);
  assert.match(ordersCsv.response.headers.get("content-type") || "", /text\/csv/);
  assert.match(ordersCsv.response.headers.get("content-disposition") || "", /attachment; filename="electromart-orders.csv"/);
  assert.match(ordersCsv.response.headers.get("cache-control") || "", /no-store/);
  assert.equal(ordersCsv.response.headers.get("x-content-type-options"), "nosniff");
  assert.match(ordersCsv.text, /^order_id,created_at,status,/);
  assert.match(ordersCsv.text, new RegExp(INTRA_ORDER_ID));
  assert.match(ordersCsv.text, /"₹11,800"/);
  assert.equal(
    fixtureDb.adminAuditTrail.some((entry) => entry && entry.actionKey === "seller_finance_orders_csv_exported"
      && entry.actorId === ADMIN_ID && entry.category === "seller_finance"
      && entry.details && entry.details.rowCount === 3 && entry.details.currency === "INR"),
    true
  );

  const refundsCsv = await fetchText("/api/admin/seller-finance/exports/refunds?from=2026-12-27&to=2026-12-27", {
    headers: adminMfaHeaders()
  });
  assert.equal(refundsCsv.response.status, 200);
  assert.match(refundsCsv.response.headers.get("content-disposition") || "", /electromart-refunds\.csv/);
  assert.match(refundsCsv.text, /^case_id,rma_number,order_id,/);
  assert.match(refundsCsv.text, /p122-refund-1,RMA-122-1/);
  assert.match(refundsCsv.text, /"₹1,800"/);
  assert.match(refundsCsv.response.headers.get("cache-control") || "", /no-store/);
  assert.equal(
    fixtureDb.adminAuditTrail.some((entry) => entry && entry.actionKey === "seller_finance_refunds_csv_exported"), true
  );

  const gstCsv = await fetchText(`/api/admin/seller-finance/exports/gst?from=2026-12-27&to=2026-12-27&taxType=IGST`, {
    headers: adminMfaHeaders()
  });
  assert.equal(gstCsv.response.status, 200);
  assert.match(gstCsv.response.headers.get("content-disposition") || "", /electromart-gst-tax-splits\.csv/);
  assert.match(gstCsv.text, /^invoice_number,order_id,issued_at,/);
  assert.match(gstCsv.text, new RegExp(`INV-${INTER_ORDER_ID}`));
  assert.match(gstCsv.text, /IGST,50000,0,0,0,0,18,9000,9000,59000,"₹59,000"/);
  assert.doesNotMatch(gstCsv.text, new RegExp(INTRA_ORDER_ID));
  assert.equal(
    fixtureDb.adminAuditTrail.some((entry) => entry && entry.actionKey === "seller_finance_gst_csv_exported"
      && entry.details && entry.details.rowCount === 1), true
  );

  const badRange = await fetchJson("/api/admin/seller-finance/exports/orders?from=2026-12-30&to=2026-12-01", {
    headers: adminMfaHeaders()
  });
  assert.equal(badRange.response.status, 400);
  assert.equal(badRange.body.code, "INVALID_EXPORT_DATE_RANGE");

  const risk = await fetchJson("/api/admin/seller-finance/rto-risk?lang=hi&limit=2", {
    headers: adminMfaHeaders()
  });
  assert.equal(risk.response.status, 200);
  assert.equal(risk.body.ok, true);
  assert.equal(risk.body.language, "hi");
  assert.equal(risk.body.currency, "INR");
  assert.equal(risk.body.supportedLanguages.length, 11);
  assert.equal(risk.body.statusLabels.high, RTO_RISK_LABELS.hi.high);
  assert.equal(risk.body.statusLabels.blocked_cod, RTO_RISK_LABELS.hi.blocked_cod);
  assert.equal(risk.body.orderScores.length, 2);
  assert.equal(risk.body.auditLogged, true);
  assert.match(risk.response.headers.get("cache-control") || "", /no-store/);
  assert.equal(
    fixtureDb.adminAuditTrail.some((entry) => entry && entry.actionKey === "seller_ops_rto_risk_viewed"), true
  );
  assert.doesNotMatch(JSON.stringify(risk.body), FORBIDDEN_BRAND);

  const firstDigest = await postJson("/api/admin/seller-finance/digests/run", {
    dateKey: "2026-12-27",
    now: "2026-12-27T10:00:00.000Z"
  }, adminMfaHeaders());
  assert.equal(firstDigest.response.status, 200);
  assert.equal(firstDigest.body.ok, true);
  assert.equal(firstDigest.body.duplicate, false);
  assert.equal(firstDigest.body.mutated, true);
  assert.equal(firstDigest.body.digest.dateKey, "2026-12-27");
  assert.equal(firstDigest.body.digest.sales.netRevenueFormatted, "₹69,000");
  assert.equal(firstDigest.body.digest.inventory.totalRestockUnits, 9);
  assert.match(firstDigest.response.headers.get("cache-control") || "", /no-store/);

  const secondDigest = await postJson("/api/admin/seller-finance/digests/run", {
    dateKey: "2026-12-27",
    now: "2026-12-27T10:30:00.000Z"
  }, adminMfaHeaders());
  assert.equal(secondDigest.response.status, 200);
  assert.equal(secondDigest.body.duplicate, true);
  assert.equal(secondDigest.body.mutated, false);
  assert.equal(secondDigest.body.digest.revision, 1);
  assert.equal(fixtureDb.sellerDailyDigests.length, 1);

  const digests = await fetchJson("/api/admin/seller-finance/digests", {
    headers: adminMfaHeaders()
  });
  assert.equal(digests.response.status, 200);
  assert.equal(digests.body.ok, true);
  assert.equal(digests.body.count, 1);
  assert.equal(digests.body.latest.dateKey, "2026-12-27");
  assert.match(digests.response.headers.get("cache-control") || "", /no-store/);
  assert.equal(
    fixtureDb.adminAuditTrail.some((entry) => entry && entry.actionKey === "seller_daily_digest_generated"), true
  );
  assert.equal(
    fixtureDb.adminAuditTrail.some((entry) => entry && entry.actionKey === "seller_daily_digest_duplicate_checked"), true
  );
  const auditEntry = fixtureDb.adminAuditTrail.find((entry) => entry && entry.actionKey === "seller_daily_digest_generated");
  assert.equal(auditEntry.entityId, "2026-12-27");
  assert.equal(auditEntry.details.currency, "INR");
  assert.equal(auditEntry.details.duplicate, false);

  const invalidDigest = await postJson("/api/admin/seller-finance/digests/run", {
    dateKey: "27-12-2026"
  }, adminMfaHeaders());
  assert.equal(invalidDigest.response.status, 400);
  assert.equal(invalidDigest.body.code, "INVALID_DIGEST_DATE");

  const anonymousDigest = await postJson("/api/admin/seller-finance/digests/run", {}, {});
  assert.equal(anonymousDigest.response.status, 401);
});

test("phase122: existing GST invoice and dispatch endpoints stay intact", async () => {
  const intraInvoice = await fetchJson(`/api/invoices/${INTRA_ORDER_ID}`, {
    headers: authHeaders(CUSTOMER_ID)
  });
  assert.equal(intraInvoice.response.status, 200);
  assert.equal(intraInvoice.body.invoice.taxType, "CGST_SGST");
  assert.equal(intraInvoice.body.invoice.cgstTotal, 900);
  assert.equal(intraInvoice.body.invoice.sgstTotal, 900);
  assert.equal(intraInvoice.body.invoice.igstTotal, 0);

  const interInvoice = await fetchJson(`/api/invoices/INV-${INTER_ORDER_ID}`, {
    headers: authHeaders(CUSTOMER_ID)
  });
  assert.equal(interInvoice.response.status, 200);
  assert.equal(interInvoice.body.invoice.taxType, "IGST");
  assert.equal(interInvoice.body.invoice.igstTotal, 9000);
  assert.equal(interInvoice.body.invoice.cgstTotal, 0);

  const couriers = await fetchJson("/api/admin/dispatch/couriers", {
    headers: adminMfaHeaders()
  });
  assert.equal(couriers.response.status, 200);
  assert.equal(couriers.body.ok, true);
  assert.ok(couriers.body.couriers.length >= 5);

  const dispatchOrder = await fetchJson(`/api/admin/dispatch/orders/${INTRA_ORDER_ID}`, {
    headers: adminMfaHeaders()
  });
  assert.equal(dispatchOrder.response.status, 200);
  assert.equal(dispatchOrder.body.order.id, INTRA_ORDER_ID);
});
