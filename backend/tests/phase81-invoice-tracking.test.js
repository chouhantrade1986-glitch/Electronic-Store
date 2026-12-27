/* ==========================================================================
   ElectroMart - Phase 81 GST invoice & shipment tracking suite (sandbox)
   --------------------------------------------------------------------------
   Locks the Phase 81 contract:

     1. GST invoices expose ElectroMart seller details, category-aware HSN
        codes (8517 mobile / 8471 computing) and CGST+SGST 9%+9% for intra-state
        supply or IGST 18% for inter-state supply.
     2. The invoice endpoint keeps the Phase 80 IDOR guard: only the owning
        shopper or an admin may read an invoice.
     3. Seller Central can move an order along Confirmed -> Packed -> Shipped ->
        Out for Delivery -> Delivered with courier name, AWB number and an
        expected delivery date, and every change lands on trackingEvents.
     4. Customers receive the normalized tracking payload from
        GET /api/orders/:id.

   `backend/src/data/db.json` is never read or written: readDb / writeDb are
   replaced with an in-memory fixture before the app is loaded.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { once } = require("node:events");

const OWNER_ID = "phase81-owner";
const OWNER_EMAIL = "owner.phase81@electromart.test";
const OTHER_ID = "phase81-other";
const OTHER_EMAIL = "other.phase81@electromart.test";
const ADMIN_ID = "phase81-admin";
const ADMIN_EMAIL = "admin.phase81@electromart.test";

const INTRA_ORDER_ID = "phase81-order-intra";
const INTER_ORDER_ID = "phase81-order-inter";
const SHIP_ORDER_ID = "phase81-order-ship";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase81-invoice-jwt-secret-2026-abcdefghijkl",
  PII_ENCRYPTION_KEY: "phase81-invoice-pii-key-2026-abcdefghijkl",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase81invoice1234",
  RAZORPAY_KEY_SECRET: "phase81-invoice-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase81-invoice-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase81-invoice-otp-pepper-2026-abcdefghijkl",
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
      buildUser(OWNER_ID, "Phase 81 Owner", OWNER_EMAIL, "customer", "+919800000811"),
      buildUser(OTHER_ID, "Phase 81 Other", OTHER_EMAIL, "customer", "+919800000812"),
      buildUser(ADMIN_ID, "Phase 81 Admin", ADMIN_EMAIL, "admin", "+919800000813")
    ],
    products: [
      {
        id: "phase81-mobile",
        name: "ElectroMart Nova 5G Smartphone",
        category: "mobile",
        price: 10000,
        gstRate: 0.18,
        stock: 50
      },
      {
        id: "phase81-laptop",
        name: "ElectroMart AirBook Pro 14 Laptop",
        category: "laptop",
        price: 50000,
        gstRate: 0.18,
        stock: 20
      }
    ],
    orders: [
      {
        id: INTRA_ORDER_ID,
        userId: OWNER_ID,
        customerEmail: OWNER_EMAIL,
        customerName: "Phase 81 Owner",
        items: [
          { productId: "phase81-mobile", name: "ElectroMart Nova 5G Smartphone", quantity: 1, price: 10000, lineTotal: 10000 },
          { productId: "phase81-laptop", name: "ElectroMart AirBook Pro 14 Laptop", quantity: 1, price: 50000, lineTotal: 50000 }
        ],
        shippingAddress: "12 MG Road, Connaught Place, New Delhi, Delhi 110001",
        paymentMethod: "upi",
        paymentStatus: "paid",
        status: "processing",
        subtotal: 60000,
        discount: 0,
        shipping: 0,
        tax: 10800,
        total: 70800,
        statusHistory: [],
        createdAt: "2026-12-01T10:00:00.000Z"
      },
      {
        id: INTER_ORDER_ID,
        userId: OWNER_ID,
        customerEmail: OWNER_EMAIL,
        customerName: "Phase 81 Owner",
        items: [
          { productId: "phase81-mobile", name: "ElectroMart Nova 5G Smartphone", quantity: 2, price: 10000, lineTotal: 20000 }
        ],
        shippingAddress: "45 Residency Road, Bengaluru, Karnataka 560025",
        paymentMethod: "card",
        paymentStatus: "paid",
        status: "processing",
        subtotal: 20000,
        discount: 0,
        shipping: 0,
        tax: 3600,
        total: 23600,
        statusHistory: [],
        createdAt: "2026-12-02T10:00:00.000Z"
      },
      {
        id: SHIP_ORDER_ID,
        userId: OWNER_ID,
        customerEmail: OWNER_EMAIL,
        customerName: "Phase 81 Owner",
        items: [
          { productId: "phase81-mobile", name: "ElectroMart Nova 5G Smartphone", quantity: 1, price: 10000, lineTotal: 10000 }
        ],
        shippingAddress: "12 MG Road, Connaught Place, New Delhi, Delhi 110001",
        paymentMethod: "upi",
        paymentStatus: "paid",
        status: "processing",
        subtotal: 10000,
        discount: 0,
        shipping: 0,
        tax: 1800,
        total: 11800,
        statusHistory: [],
        createdAt: "2026-12-03T10:00:00.000Z"
      }
    ],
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
const { buildGstInvoice, SELLER_PROFILE, resolveHsnCode } = require("../src/lib/gstInvoice");
const {
  SHIPMENT_STATUS_FLOW,
  normalizeShipmentStatus,
  normalizeTracking
} = require("../src/lib/shipmentTracking");
const { buildInvoiceSummary } = require("../src/routes/invoiceRoutes");

const app = createApp();
let server;
let baseUrl = "";

function tokenFor(userId) {
  const user = fixtureDb.users.find((item) => item.id === userId);
  if (user && user.role === "admin") {
    return signToken(user, {
      adminTwoFactorVerified: true,
      adminTwoFactorVerifiedAt: "2026-12-26T10:00:00.000Z"
    });
  }
  return signToken(user);
}

function authHeaders(userId, extra = {}) {
  return { Authorization: `Bearer ${tokenFor(userId)}`, ...extra };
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

test.before(async () => {
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.beforeEach(() => {
  resetRateLimitStore();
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
   1. Pure GST invoice builder
   -------------------------------------------------------------------------- */
test("phase81: GST invoice identifies ElectroMart and splits CGST+SGST for intra-state supply", () => {
  const order = fixtureDb.orders.find((item) => item.id === INTRA_ORDER_ID);
  const invoice = buildGstInvoice(order, { products: fixtureDb.products });

  assert.equal(invoice.id, `INV-${INTRA_ORDER_ID}`);
  assert.equal(invoice.currency, "INR");
  assert.equal(invoice.seller.legalName, SELLER_PROFILE.legalName);
  assert.equal(invoice.seller.legalName, "ElectroMart Retail Pvt. Ltd.");
  assert.equal(invoice.seller.gstin, "07ABCDE1234F1Z5");
  assert.equal(invoice.seller.state, "Delhi");
  assert.equal(invoice.placeOfSupply, "Delhi");
  assert.equal(invoice.taxType, "CGST_SGST");

  // Category-aware HSN: mobile 8517, laptop 8471.
  const mobileLine = invoice.items.find((item) => item.productId === "phase81-mobile");
  const laptopLine = invoice.items.find((item) => item.productId === "phase81-laptop");
  assert.equal(mobileLine.hsnCode, "8517");
  assert.equal(laptopLine.hsnCode, "8471");

  assert.equal(invoice.taxableValue, 60000);
  assert.equal(invoice.taxTotal, 10800);
  assert.equal(invoice.cgstTotal, 5400);
  assert.equal(invoice.sgstTotal, 5400);
  assert.equal(invoice.igstTotal, 0);
  assert.equal(invoice.cgstRate, 9);
  assert.equal(invoice.sgstRate, 9);
  assert.equal(invoice.igstRate, 0);
  assert.equal(invoice.grandTotal, 70800);
  assert.equal(invoice.shipping, 0);
  assert.match(invoice.amountInWords, /^Rupees /);
  assert.match(invoice.amountInWords, /Only$/);

  // Backwards compatibility for the Phase 80 invoice endpoint.
  assert.equal(invoice.orderId, INTRA_ORDER_ID);
  assert.equal(invoice.total, 70800);
  assert.equal(invoice.tax, 10800);
  assert.equal(buildInvoiceSummary(order, { products: fixtureDb.products }).id, `INV-${INTRA_ORDER_ID}`);
});

test("phase81: inter-state supply charges IGST 18% instead of CGST+SGST", () => {
  const order = fixtureDb.orders.find((item) => item.id === INTER_ORDER_ID);
  const invoice = buildGstInvoice(order, { products: fixtureDb.products });

  assert.equal(invoice.placeOfSupply, "Karnataka");
  assert.equal(invoice.taxType, "IGST");
  assert.equal(invoice.igstTotal, 3600);
  assert.equal(invoice.igstRate, 18);
  assert.equal(invoice.cgstTotal, 0);
  assert.equal(invoice.sgstTotal, 0);
  assert.equal(invoice.cgstRate, 0);
  assert.equal(invoice.items[0].hsnCode, "8517");
  assert.equal(invoice.grandTotal, 23600);
});

test("phase81: HSN resolution is category aware and falls back to the catalog code", () => {
  assert.equal(resolveHsnCode({ item: { name: "Smartphone" }, product: { category: "mobile" } }), "8517");
  assert.equal(resolveHsnCode({ item: { name: "Notebook" }, product: { category: "laptop" } }), "8471");
  assert.equal(resolveHsnCode({ item: { name: "Tablet" }, product: { category: "tablet" } }), "8471");
  assert.equal(
    resolveHsnCode({ item: { hsnCode: "85076000", name: "Battery" }, product: { category: "accessory" } }),
    "85076000"
  );
});

test("phase81: shipment status normalization accepts the five-step delivery chain", () => {
  assert.deepEqual(SHIPMENT_STATUS_FLOW, ["processing", "packed", "shipped", "out_for_delivery", "delivered"]);
  assert.equal(normalizeShipmentStatus("Confirmed"), "processing");
  assert.equal(normalizeShipmentStatus("Packed"), "packed");
  assert.equal(normalizeShipmentStatus("Out for Delivery"), "out_for_delivery");
  assert.equal(normalizeShipmentStatus("out-for-delivery"), "out_for_delivery");
  assert.equal(normalizeShipmentStatus("delivered"), "delivered");
  assert.equal(normalizeShipmentStatus("nonsense"), "");
});

/* --------------------------------------------------------------------------
   2. Invoice endpoint + IDOR guard
   -------------------------------------------------------------------------- */
test("phase81: invoice endpoint serves GST payload to the owner and blocks everybody else", async () => {
  const owner = await fetchJson(`/api/invoices/${INTRA_ORDER_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(owner.response.status, 200);
  const invoice = owner.body.invoice;
  assert.equal(invoice.id, `INV-${INTRA_ORDER_ID}`);
  assert.equal(invoice.taxType, "CGST_SGST");
  assert.equal(invoice.cgstTotal, 5400);
  assert.equal(invoice.sgstTotal, 5400);
  assert.equal(invoice.seller.gstin, "07ABCDE1234F1Z5");
  assert.equal(invoice.items[0].hsnCode, "8517");
  assert.equal(invoice.total, 70800);
  assert.match(String(owner.response.headers.get("cache-control") || ""), /no-store/);

  const foreign = await fetchJson(`/api/invoices/INV-${INTRA_ORDER_ID}`, { headers: authHeaders(OTHER_ID) });
  assert.equal(foreign.response.status, 403);
  assert.equal(foreign.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const anonymous = await fetchJson(`/api/invoices/${INTRA_ORDER_ID}`);
  assert.equal(anonymous.response.status, 401);

  const admin = await fetchJson(`/api/invoices/${INTRA_ORDER_ID}`, { headers: authHeaders(ADMIN_ID) });
  assert.equal(admin.response.status, 200);
});

/* --------------------------------------------------------------------------
   3. Seller Central shipment updates
   -------------------------------------------------------------------------- */
test("phase81: Seller Central moves an order through the tracking chain", async () => {
  const packed = await fetchJson(`/api/admin/orders/${SHIP_ORDER_ID}/shipment`, {
    method: "PATCH",
    headers: authHeaders(ADMIN_ID, { "Content-Type": "application/json" }),
    body: JSON.stringify({
      status: "packed",
      courierName: "ElectroMart Logistics",
      trackingNumber: "EM-IN-8100001",
      estimatedDelivery: "2026-12-08T00:00:00.000Z"
    })
  });
  assert.equal(packed.response.status, 200);
  assert.equal(packed.body.status, "packed");
  assert.equal(packed.body.courierName, "ElectroMart Logistics");
  assert.equal(packed.body.trackingNumber, "EM-IN-8100001");
  assert.equal(packed.body.estimatedDelivery, "2026-12-08T00:00:00.000Z");
  assert.ok(Array.isArray(packed.body.trackingEvents));
  assert.equal(packed.body.trackingEvents.at(-1).status, "packed");
  assert.equal(packed.body.statusHistory.at(-1).key, "packed");

  const shipped = await fetchJson(`/api/admin/orders/${SHIP_ORDER_ID}/shipment`, {
    method: "PATCH",
    headers: authHeaders(ADMIN_ID, { "Content-Type": "application/json" }),
    body: JSON.stringify({ status: "out_for_delivery", note: "Reached the local delivery hub" })
  });
  assert.equal(shipped.response.status, 200);
  assert.equal(shipped.body.status, "out_for_delivery");
  assert.equal(shipped.body.courierName, "ElectroMart Logistics");
  assert.equal(shipped.body.trackingNumber, "EM-IN-8100001");
  assert.equal(shipped.body.trackingEvents.at(-1).status, "out_for_delivery");
  assert.equal(shipped.body.trackingEvents.at(-1).note, "Reached the local delivery hub");

  // The customer sees the same courier + timeline through the order API.
  const customerOrder = await fetchJson(`/api/orders/${SHIP_ORDER_ID}`, { headers: authHeaders(OWNER_ID) });
  assert.equal(customerOrder.response.status, 200);
  assert.equal(customerOrder.body.status, "out_for_delivery");
  assert.equal(customerOrder.body.courierName, "ElectroMart Logistics");
  assert.equal(customerOrder.body.trackingNumber, "EM-IN-8100001");
  assert.equal(customerOrder.body.estimatedDelivery, "2026-12-08T00:00:00.000Z");
  assert.ok(Array.isArray(customerOrder.body.trackingEvents));
  assert.deepEqual(
    customerOrder.body.trackingEvents.map((event) => event.status).slice(-2),
    ["packed", "out_for_delivery"]
  );
});

test("phase81: shipment updates reject bad status, missing tracking and non-admins", async () => {
  const customerAttempt = await fetchJson(`/api/admin/orders/${SHIP_ORDER_ID}/shipment`, {
    method: "PATCH",
    headers: authHeaders(OWNER_ID, { "Content-Type": "application/json" }),
    body: JSON.stringify({ status: "packed" })
  });
  assert.equal(customerAttempt.response.status, 403);

  const invalidStatus = await fetchJson(`/api/admin/orders/${SHIP_ORDER_ID}/shipment`, {
    method: "PATCH",
    headers: authHeaders(ADMIN_ID, { "Content-Type": "application/json" }),
    body: JSON.stringify({ status: "teleported" })
  });
  assert.equal(invalidStatus.response.status, 400);
  assert.match(String(invalidStatus.body.message || ""), /status/i);

  const missingTracking = await fetchJson(`/api/admin/orders/${SHIP_ORDER_ID}/shipment`, {
    method: "PATCH",
    headers: authHeaders(ADMIN_ID, { "Content-Type": "application/json" }),
    body: JSON.stringify({ status: "shipped" })
  });
  assert.equal(missingTracking.response.status, 400);
  assert.match(String(missingTracking.body.message || ""), /tracking/i);

  const badEta = await fetchJson(`/api/admin/orders/${SHIP_ORDER_ID}/shipment`, {
    method: "PATCH",
    headers: authHeaders(ADMIN_ID, { "Content-Type": "application/json" }),
    body: JSON.stringify({ status: "packed", estimatedDelivery: "not-a-date" })
  });
  assert.equal(badEta.response.status, 400);
  assert.match(String(badEta.body.message || ""), /delivery/i);

  const unknownOrder = await fetchJson("/api/admin/orders/phase81-does-not-exist/shipment", {
    method: "PATCH",
    headers: authHeaders(ADMIN_ID, { "Content-Type": "application/json" }),
    body: JSON.stringify({ status: "packed" })
  });
  assert.equal(unknownOrder.response.status, 404);
});

test("phase81: tracking payload derives courier details and events from legacy orders", () => {
  const tracking = normalizeTracking({
    status: "shipped",
    courier: "ElectroMart Express",
    trackingNumber: "EM-IN-LEGACY",
    createdAt: "2026-12-01T10:00:00.000Z",
    statusHistory: [
      { key: "ordered", createdAt: "2026-12-01T10:00:00.000Z" },
      { key: "packed", createdAt: "2026-12-02T10:00:00.000Z" },
      { key: "shipped", createdAt: "2026-12-03T10:00:00.000Z" }
    ]
  });
  assert.equal(tracking.courierName, "ElectroMart Express");
  assert.equal(tracking.trackingNumber, "EM-IN-LEGACY");
  assert.deepEqual(tracking.trackingEvents.map((event) => event.status), [
    "processing",
    "packed",
    "shipped"
  ]);
  assert.equal(tracking.currentStatus, "shipped");
  assert.equal(tracking.progressPercent, 60);
});

test("phase81: frontend and invoice markup ship the printable GST contract", () => {
  const root = path.join(__dirname, "..", "..");
  const fs = require("fs");
  const invoiceHtml = fs.readFileSync(path.join(root, "invoice.html"), "utf8");
  const invoiceCss = fs.readFileSync(path.join(root, "invoice.css"), "utf8");
  const invoiceJs = fs.readFileSync(path.join(root, "invoice.js"), "utf8");
  const ordersJs = fs.readFileSync(path.join(root, "orders.js"), "utf8");
  const adminHtml = fs.readFileSync(path.join(root, "admin-orders.html"), "utf8");
  const adminJs = fs.readFileSync(path.join(root, "admin-orders.js"), "utf8");

  assert.match(invoiceHtml, /id="printBtn"/);
  assert.match(invoiceHtml, /data-i18n="p81_print_invoice"/);
  assert.match(invoiceCss, /@media print/);
  assert.match(invoiceCss, /\.no-print/);
  assert.match(invoiceJs, /window\.print\(\)/);
  assert.match(invoiceJs, /print=1/);

  assert.match(ordersJs, /courierName/);
  assert.match(ordersJs, /trackingEvents/);
  assert.match(ordersJs, /p81-progress/);
  assert.match(ordersJs, /invoice\.html\?orderId=/);

  assert.match(adminHtml, /value="packed"/);
  assert.match(adminHtml, /value="out_for_delivery"/);
  assert.match(adminHtml, /id="modalOrderEta"/);
  assert.match(adminJs, /estimatedDelivery/);
  assert.match(adminJs, /\/shipment/);
});
