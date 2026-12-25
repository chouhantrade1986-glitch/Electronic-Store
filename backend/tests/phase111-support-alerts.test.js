/* ==========================================================================
   ElectroMart - Phase 111 Customer Support Helpdesk and server-backed
   Price-Drop / Back-in-Stock alert subscriptions contract suite
   --------------------------------------------------------------------------
   Locks the full server contract:

     1. Support helpdesk reuses the Phase 108 case/timeline engine: customers
        create/reply/close their own tickets, admin triage updates status,
        priority, assignee and SLA state with 2FA + audit trail entries.
     2. Price-drop alert subscriptions are server-backed, ownership isolated,
        update targets and trigger notifications when product prices drop via
        PUT /api/products/:id or Catalog Studio bulk updates.
     3. Back-in-stock subscriptions attach to signed-in shoppers, notify via
        the existing dispatch pipeline and share a unified notification
        history with mark-read / mark-all-read management.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");

const OWNER_ID = "phase111-owner";
const OWNER_EMAIL = "owner.phase111@electromart.test";
const RIVAL_ID = "phase111-rival";
const RIVAL_EMAIL = "rival.phase111@electromart.test";
const ADMIN_ID = "phase111-admin";
const ADMIN_EMAIL = "admin.phase111@electromart.test";

const PHONE_ID = "phase111-phone";
const HEADPHONE_ID = "phase111-headphones";
const ORDER_ID = "phase111-order-owner";
const RIVAL_ORDER_ID = "phase111-order-rival";

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  APP_RUNTIME_ENV: "production",
  JWT_SECRET: "phase111-support-alerts-jwt-secret-2026-abcdefghijkl",
  PII_ENCRYPTION_KEY: "phase111-support-alerts-pii-key-2026-abcdefghijkl",
  DB_PROVIDER: "json",
  PUBLIC_STORE_BASE_URL: "https://electromart-k4oy.onrender.com",
  PUBLIC_API_BASE_URL: "https://electromart-k4oy.onrender.com/api",
  CORS_ALLOWED_ORIGINS: "https://electromart-k4oy.onrender.com",
  PAYMENT_PROVIDER: "razorpay",
  RAZORPAY_KEY_ID: "rzp_test_phase111alerts1234",
  RAZORPAY_KEY_SECRET: "phase111-alerts-razorpay-key-secret-2026",
  RAZORPAY_WEBHOOK_SECRET: "phase111-alerts-webhook-secret-2026",
  OTP_HASH_PEPPER: "phase111-alerts-otp-pepper-2026-abcdefghijkl",
  PHONE_VERIFICATION_MODE: "simulated",
  ORDER_NOTIFICATION_SMS_MODE: "simulated",
  ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated",
  BACK_IN_STOCK_EMAIL_MODE: "simulated",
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
      buildUser(OWNER_ID, "Phase 111 Owner", OWNER_EMAIL, "customer", "+919800001111"),
      buildUser(RIVAL_ID, "Phase 111 Rival", RIVAL_EMAIL, "customer", "+919800001112"),
      buildUser(ADMIN_ID, "Phase 111 Admin", ADMIN_EMAIL, "admin", "+919800001113")
    ],
    products: [
      {
        id: PHONE_ID,
        name: "ElectroMart Pulse 5G Phone",
        category: "mobile",
        brand: "ElectroMart",
        sku: "EM-P111-PHONE",
        hsnCode: "85171300",
        price: 12000,
        listPrice: 14000,
        gstRate: 0.18,
        stock: 50,
        status: "active",
        image: "https://electromart.in/images/pulse5g.png"
      },
      {
        id: HEADPHONE_ID,
        name: "ElectroMart SoundCore Buds",
        category: "audio",
        brand: "ElectroMart",
        sku: "EM-P111-BUDS",
        hsnCode: "85183000",
        price: 2999,
        listPrice: 3499,
        gstRate: 0.18,
        stock: 0,
        status: "active",
        image: "https://electromart.in/images/soundcore.png"
      }
    ],
    orders: [
      {
        id: ORDER_ID,
        userId: OWNER_ID,
        customerEmail: OWNER_EMAIL,
        status: "delivered",
        paymentStatus: "paid",
        items: [
          { productId: PHONE_ID, name: "ElectroMart Pulse 5G Phone", price: 12000, quantity: 1, lineTotal: 12000 }
        ],
        total: 12000,
        createdAt: "2026-11-20T08:00:00.000Z"
      },
      {
        id: RIVAL_ORDER_ID,
        userId: RIVAL_ID,
        customerEmail: RIVAL_EMAIL,
        status: "delivered",
        paymentStatus: "paid",
        items: [
          { productId: PHONE_ID, name: "ElectroMart Pulse 5G Phone", price: 12000, quantity: 1, lineTotal: 12000 }
        ],
        total: 12000,
        createdAt: "2026-11-21T08:00:00.000Z"
      }
    ],
    coupons: [],
    flashDeals: [],
    flashDealClaims: [],
    inventoryReservations: [],
    orderNotifications: [],
    afterSalesCases: [],
    supportTickets: [],
    priceAlerts: [],
    alertNotifications: [],
    backInStockRequests: [],
    backInStockNotifications: [],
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
  fixtureDb.supportTickets = [];
  fixtureDb.priceAlerts = [];
  fixtureDb.alertNotifications = [];
  fixtureDb.backInStockRequests = [];
  fixtureDb.backInStockNotifications = [];
  fixtureDb.adminAuditTrail = [];
  const phone = fixtureDb.products.find((item) => item.id === PHONE_ID);
  phone.price = 12000;
  phone.stock = 50;
  const buds = fixtureDb.products.find((item) => item.id === HEADPHONE_ID);
  buds.price = 2999;
  buds.stock = 0;
  resetRateLimitStore();
});

/* --------------------------------------------------------------------------
   1. Support helpdesk (Phase 108 timeline reuse)
   -------------------------------------------------------------------------- */
test("phase111: support ticket creation validates payload, checks order ownership and timeline", async () => {
  const anonymous = await fetchJson("/support/tickets/my");
  assert.equal(anonymous.response.status, 401);

  const missingSubject = await fetchJson("/support/tickets", jsonOptions("POST", authHeaders(OWNER_ID), {
    category: "order",
    message: "My phone has not arrived yet."
  }));
  assert.equal(missingSubject.response.status, 400);
  assert.equal(missingSubject.body.code, "SUPPORT_SUBJECT_REQUIRED");

  const foreignOrder = await fetchJson("/support/tickets", jsonOptions("POST", authHeaders(OWNER_ID), {
    category: "order",
    subject: "Where is my order?",
    message: "Checking another shopper's order should fail.",
    orderId: RIVAL_ORDER_ID
  }));
  assert.equal(foreignOrder.response.status, 403);
  assert.equal(foreignOrder.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const created = await fetchJson("/support/tickets", jsonOptions("POST", authHeaders(OWNER_ID), {
    category: "delivery",
    priority: "high",
    subject: "Delayed delivery for my phone",
    message: "The tracking link has not moved for two days.",
    orderId: ORDER_ID
  }));
  assert.equal(created.response.status, 201);
  assert.equal(created.body.ok, true);
  assert.match(created.body.ticket.ticketNumber, /^EM-SUP-\d{8}-[A-Z0-9]{4}$/);
  assert.equal(created.body.ticket.status, "open");
  assert.equal(created.body.ticket.priority, "high");
  assert.equal(created.body.ticket.orderId, ORDER_ID);
  assert.equal(created.body.ticket.timeline.length, 1);
  assert.equal(created.body.ticket.sla.priority, "high");
  assert.equal(created.body.ticket.sla.targets.firstResponseMinutes, 60);
  assert.equal(created.body.summary.openCases, 1);

  const listMine = await fetchJson("/support/tickets/my", { headers: authHeaders(OWNER_ID) });
  assert.equal(listMine.response.status, 200);
  assert.equal(listMine.body.count, 1);
  assert.equal(listMine.body.tickets[0].subject, "Delayed delivery for my phone");

  const listRival = await fetchJson("/support/tickets/my", { headers: authHeaders(RIVAL_ID) });
  assert.equal(listRival.response.status, 200);
  assert.equal(listRival.body.count, 0);

  const ticketId = created.body.ticket.id;
  const foreignRead = await fetchJson(`/support/tickets/${ticketId}`, { headers: authHeaders(RIVAL_ID) });
  assert.equal(foreignRead.response.status, 403);
  assert.equal(foreignRead.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const foreignReply = await fetchJson(`/support/tickets/${ticketId}/reply`, jsonOptions("POST", authHeaders(RIVAL_ID), {
    message: "Trying to inject a reply."
  }));
  assert.equal(foreignReply.response.status, 403);
  assert.equal(foreignReply.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const reply = await fetchJson(`/support/tickets/${ticketId}/reply`, jsonOptions("POST", authHeaders(OWNER_ID), {
    message: "Adding the invoice number EM-INV-111."
  }));
  assert.equal(reply.response.status, 200);
  assert.equal(reply.body.ticket.timeline.length, 2);
  assert.equal(reply.body.ticket.timeline[1].details.authorType, "customer");

  const closed = await fetchJson(`/support/tickets/${ticketId}/close`, jsonOptions("POST", authHeaders(OWNER_ID), {}));
  assert.equal(closed.response.status, 200);
  assert.equal(closed.body.ticket.status, "closed");
  assert.ok(closed.body.ticket.closedAt);

  const replyClosed = await fetchJson(`/support/tickets/${ticketId}/reply`, jsonOptions("POST", authHeaders(OWNER_ID), {
    message: "One more message."
  }));
  assert.equal(replyClosed.response.status, 409);
  assert.equal(replyClosed.body.code, "SUPPORT_TICKET_CLOSED");
});

test("phase111: admin support triage requires 2FA, updates SLA metadata and writes audit entries", async () => {
  const created = await fetchJson("/support/tickets", jsonOptions("POST", authHeaders(OWNER_ID), {
    category: "refund",
    priority: "normal",
    subject: "Refund not received",
    message: "My refund was promised last week.",
    orderId: ORDER_ID
  }));
  assert.equal(created.response.status, 201);
  const ticketId = created.body.ticket.id;

  const noMfa = await fetchJson("/admin/support/tickets", { headers: authHeaders(ADMIN_ID) });
  assert.equal(noMfa.response.status, 403);
  assert.equal(noMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");

  const customerList = await fetchJson("/admin/support/tickets", { headers: authHeaders(OWNER_ID) });
  assert.equal(customerList.response.status, 403);

  const list = await fetchJson("/admin/support/tickets", { headers: adminMfaHeaders() });
  assert.equal(list.response.status, 200);
  assert.equal(list.body.count, 1);
  assert.equal(list.body.summary.total, 1);
  assert.equal(list.body.summary.openCases, 1);
  assert.equal(list.body.labels.statuses.open, "Open");

  const filtered = await fetchJson("/admin/support/tickets?priority=normal&status=open&search=refund", { headers: adminMfaHeaders() });
  assert.equal(filtered.response.status, 200);
  assert.equal(filtered.body.count, 1);

  const triage = await fetchJson(`/admin/support/tickets/${ticketId}`, jsonOptions("PATCH", adminMfaHeaders(), {
    status: "in_progress",
    priority: "urgent",
    assignedTo: "Neha Support Lead",
    note: "Escalated to refunds desk."
  }));
  assert.equal(triage.response.status, 200);
  assert.equal(triage.body.ticket.status, "in_progress");
  assert.equal(triage.body.ticket.priority, "urgent");
  assert.equal(triage.body.ticket.assignedTo, "Neha Support Lead");
  assert.ok(triage.body.ticket.firstResponseAt);
  assert.ok(triage.body.ticket.timeline.length >= 2);
  const lastEntry = triage.body.ticket.timeline[triage.body.ticket.timeline.length - 1];
  assert.equal(lastEntry.details.authorType, "admin");
  assert.equal(lastEntry.details.previousStatus, "open");
  assert.equal(triage.body.ticket.sla.targets.firstResponseMinutes, 30);

  const reply = await fetchJson(`/admin/support/tickets/${ticketId}/reply`, jsonOptions("POST", adminMfaHeaders(), {
    message: "Refund reference generated and shared with the bank.",
    status: "resolved"
  }));
  assert.equal(reply.response.status, 200);
  assert.equal(reply.body.ticket.status, "resolved");
  assert.ok(reply.body.ticket.resolvedAt);

  const auditActions = fixtureDb.adminAuditTrail.map((entry) => entry.actionKey);
  assert.ok(auditActions.includes("support_ticket_updated"));
  assert.ok(auditActions.includes("support_ticket_replied"));

  const slaFilter = await fetchJson("/admin/support/tickets?sla=met", { headers: adminMfaHeaders() });
  assert.equal(slaFilter.response.status, 200);
  assert.equal(slaFilter.body.count, 1);

  const closed = await fetchJson(`/admin/support/tickets/${ticketId}`, jsonOptions("PATCH", adminMfaHeaders(), {
    status: "closed",
    priority: "urgent",
    assignedTo: "Neha Support Lead"
  }));
  assert.equal(closed.response.status, 200);
  assert.equal(closed.body.ticket.status, "closed");
  assert.ok(closed.body.ticket.closedAt);
  assert.equal(closed.body.summary.closed, 1);
});

/* --------------------------------------------------------------------------
   2. Price-drop alert subscriptions + notification history
   -------------------------------------------------------------------------- */
test("phase111: price-drop alerts validate target, isolate owners and notify on product price drop", async () => {
  const anonymous = await fetchJson("/alerts/price-drop");
  assert.equal(anonymous.response.status, 401);

  const missingProduct = await fetchJson("/alerts/price-drop", jsonOptions("POST", authHeaders(OWNER_ID), {
    productId: "does-not-exist",
    targetPrice: 10000
  }));
  assert.equal(missingProduct.response.status, 404);
  assert.equal(missingProduct.body.code, "PRODUCT_NOT_FOUND");

  const tooHigh = await fetchJson("/alerts/price-drop", jsonOptions("POST", authHeaders(OWNER_ID), {
    productId: PHONE_ID,
    targetPrice: 13000
  }));
  assert.equal(tooHigh.response.status, 400);
  assert.equal(tooHigh.body.code, "INVALID_TARGET_PRICE");

  const created = await fetchJson("/alerts/price-drop", jsonOptions("POST", authHeaders(OWNER_ID), {
    productId: PHONE_ID,
    targetPrice: 10000
  }));
  assert.equal(created.response.status, 201);
  assert.equal(created.body.ok, true);
  assert.equal(created.body.duplicate, false);
  assert.equal(created.body.alert.status, "active");
  assert.equal(created.body.alert.targetPrice, 10000);
  assert.equal(created.body.alert.product.name, "ElectroMart Pulse 5G Phone");
  assert.equal(created.body.summary.activePriceAlerts, 1);
  const alertId = created.body.alert.id;

  const duplicate = await fetchJson("/alerts/price-drop", jsonOptions("POST", authHeaders(OWNER_ID), {
    productId: PHONE_ID,
    targetPrice: 9500
  }));
  assert.equal(duplicate.response.status, 200);
  assert.equal(duplicate.body.duplicate, true);
  assert.equal(duplicate.body.alert.id, alertId);
  assert.equal(duplicate.body.alert.targetPrice, 9500);
  assert.ok(duplicate.body.alert.history.some((entry) => entry.event === "target_updated"));

  const rivalList = await fetchJson("/alerts/price-drop", { headers: authHeaders(RIVAL_ID) });
  assert.equal(rivalList.response.status, 200);
  assert.equal(rivalList.body.count, 0);

  const foreignPatch = await fetchJson(`/alerts/price-drop/${alertId}`, jsonOptions("PATCH", authHeaders(RIVAL_ID), {
    targetPrice: 5000
  }));
  assert.equal(foreignPatch.response.status, 403);
  assert.equal(foreignPatch.body.code, "FORBIDDEN_RESOURCE_ACCESS");

  const foreignDelete = await fetchJson(`/alerts/price-drop/${alertId}`, jsonOptions("DELETE", authHeaders(RIVAL_ID), {}));
  assert.equal(foreignDelete.response.status, 403);

  const rivalWatch = await fetchJson("/alerts/price-drop", jsonOptions("POST", authHeaders(RIVAL_ID), {
    productId: PHONE_ID,
    targetPrice: 11000
  }));
  assert.equal(rivalWatch.response.status, 201);

  const adminRunNoMfa = await fetchJson("/admin/alerts/price-drop/run", jsonOptions("POST", authHeaders(ADMIN_ID), {
    productId: PHONE_ID,
    previousPrice: 12000
  }));
  assert.equal(adminRunNoMfa.response.status, 403);

  const beforeDrop = await fetchJson("/alerts/history", { headers: authHeaders(OWNER_ID) });
  assert.equal(beforeDrop.body.count, 0);

  // Price drops to 9000 through the admin product update route: both watches
  // meet their targets and queue notifications.
  const productUpdate = await fetchJson(`/products/${PHONE_ID}`, jsonOptions("PUT", authHeaders(ADMIN_ID), {
    name: "ElectroMart Pulse 5G Phone",
    brand: "ElectroMart",
    category: "mobile",
    sku: "EM-P111-PHONE",
    hsnCode: "85171300",
    price: 9000,
    listPrice: 14000,
    gstRate: 0.18,
    stock: 50,
    status: "active"
  }));
  assert.equal(productUpdate.response.status, 200);
  assert.equal(productUpdate.body.priceAlerts.matched, 2);
  assert.equal(productUpdate.body.priceAlerts.sent, 2);

  const ownerAlerts = await fetchJson("/alerts/price-drop", { headers: authHeaders(OWNER_ID) });
  assert.equal(ownerAlerts.response.status, 200);
  assert.equal(ownerAlerts.body.alerts[0].status, "notified");
  assert.equal(ownerAlerts.body.alerts[0].lastNotifiedPrice, 9000);
  assert.equal(ownerAlerts.body.alerts[0].currentPrice, 9000);
  assert.equal(ownerAlerts.body.alerts[0].priceDropFromSubscribe, 3000);
  assert.equal(ownerAlerts.body.alerts[0].priceDropPercent, 25);

  const history = await fetchJson("/alerts/history?alertType=price_drop&read=unread", { headers: authHeaders(OWNER_ID) });
  assert.equal(history.response.status, 200);
  assert.equal(history.body.count, 1);
  assert.equal(history.body.unread, 1);
  assert.equal(history.body.history[0].alertType, "price_drop");
  assert.equal(history.body.history[0].newPrice, 9000);
  assert.equal(history.body.history[0].previousPrice, 12000);
  const notificationId = history.body.history[0].id;

  const foreignRead = await fetchJson(`/alerts/history/${notificationId}/read`, jsonOptions("POST", authHeaders(RIVAL_ID), {}));
  assert.equal(foreignRead.response.status, 403);

  const markRead = await fetchJson(`/alerts/history/${notificationId}/read`, jsonOptions("POST", authHeaders(OWNER_ID), {}));
  assert.equal(markRead.response.status, 200);
  assert.equal(markRead.body.notification.read, true);
  assert.equal(markRead.body.summary.unreadNotifications, 0);

  const readAll = await fetchJson("/alerts/history/read-all", jsonOptions("POST", authHeaders(OWNER_ID), {}));
  assert.equal(readAll.response.status, 200);
  assert.equal(readAll.body.ok, true);

  const adminAlerts = await fetchJson("/admin/alerts", { headers: adminMfaHeaders() });
  assert.equal(adminAlerts.response.status, 200);
  assert.equal(adminAlerts.body.priceAlerts.length, 2);
  assert.equal(adminAlerts.body.history.length, 2);
  assert.ok(adminAlerts.body.labels.alertTypes.some((item) => item.value === "price_drop"));

  const adminRun = await fetchJson("/admin/alerts/price-drop/run", jsonOptions("POST", adminMfaHeaders(), {
    productId: PHONE_ID,
    previousPrice: 9000,
    force: true
  }));
  assert.equal(adminRun.response.status, 200);
  assert.equal(adminRun.body.ok, true);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "price_drop_alerts_run"));

  const cancel = await fetchJson(`/alerts/price-drop/${alertId}`, jsonOptions("DELETE", authHeaders(OWNER_ID), {}));
  assert.equal(cancel.response.status, 200);
  assert.equal(cancel.body.alert.status, "cancelled");

  const adminPatch = await fetchJson(`/admin/alerts/price-drop/${alertId}`, jsonOptions("PATCH", adminMfaHeaders(), {
    status: "active",
    targetPrice: 8800
  }));
  assert.equal(adminPatch.response.status, 200);
  assert.equal(adminPatch.body.alert.status, "active");
  assert.equal(adminPatch.body.alert.targetPrice, 8800);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "price_alert_updated"));
});

/* --------------------------------------------------------------------------
   3. Back-in-stock subscriptions + notification history
   -------------------------------------------------------------------------- */
test("phase111: back-in-stock subscriptions attach to shoppers, notify on restock and manage history", async () => {
  const inStock = await fetchJson("/alerts/back-in-stock", jsonOptions("POST", authHeaders(OWNER_ID), {
    productId: PHONE_ID
  }));
  assert.equal(inStock.response.status, 409);
  assert.equal(inStock.body.code, "PRODUCT_IN_STOCK");

  const subscribed = await fetchJson("/alerts/back-in-stock", jsonOptions("POST", authHeaders(OWNER_ID), {
    productId: HEADPHONE_ID,
    quantityDesired: 2
  }));
  assert.equal(subscribed.response.status, 201);
  assert.equal(subscribed.body.ok, true);
  assert.equal(subscribed.body.subscription.productId, HEADPHONE_ID);
  assert.equal(subscribed.body.subscription.userId, OWNER_ID);

  const listMine = await fetchJson("/alerts/back-in-stock", { headers: authHeaders(OWNER_ID) });
  assert.equal(listMine.response.status, 200);
  assert.equal(listMine.body.count, 1);
  assert.equal(listMine.body.subscriptions[0].alertType, "back_in_stock");
  const subscriptionId = listMine.body.subscriptions[0].id;

  const rivalList = await fetchJson("/alerts/back-in-stock", { headers: authHeaders(RIVAL_ID) });
  assert.equal(rivalList.body.count, 0);

  const foreignCancel = await fetchJson(`/alerts/back-in-stock/${subscriptionId}`, jsonOptions("DELETE", authHeaders(RIVAL_ID), {}));
  assert.equal(foreignCancel.response.status, 403);

  const adminList = await fetchJson("/admin/alerts", { headers: adminMfaHeaders() });
  assert.equal(adminList.response.status, 200);
  assert.equal(adminList.body.backInStock.length, 1);

  const adminStatus = await fetchJson(`/admin/alerts/back-in-stock/${subscriptionId}/status`, jsonOptions("PATCH", adminMfaHeaders(), {
    status: "queued"
  }));
  assert.equal(adminStatus.response.status, 200);
  assert.equal(adminStatus.body.request.status, "queued");

  // Restock the product through admin product update: dispatch pipeline notifies.
  const restock = await fetchJson(`/products/${HEADPHONE_ID}`, jsonOptions("PUT", authHeaders(ADMIN_ID), {
    name: "ElectroMart SoundCore Buds",
    brand: "ElectroMart",
    category: "audio",
    sku: "EM-P111-BUDS",
    hsnCode: "85183000",
    price: 2999,
    listPrice: 3499,
    gstRate: 0.18,
    stock: 15,
    status: "active"
  }));
  assert.equal(restock.response.status, 200);
  assert.equal(restock.body.backInStock.sent, 1);

  const history = await fetchJson("/alerts/history?alertType=back_in_stock", { headers: authHeaders(OWNER_ID) });
  assert.equal(history.response.status, 200);
  assert.equal(history.body.count, 1);
  assert.equal(history.body.history[0].productName, "ElectroMart SoundCore Buds");
  const backNotificationId = history.body.history[0].id;

  const rivalHistory = await fetchJson("/alerts/history", { headers: authHeaders(RIVAL_ID) });
  assert.equal(rivalHistory.body.count, 0);

  const foreignRead = await fetchJson(`/alerts/history/${backNotificationId}/read`, jsonOptions("POST", authHeaders(RIVAL_ID), {}));
  assert.equal(foreignRead.response.status, 403);

  const read = await fetchJson(`/alerts/history/${backNotificationId}/read`, jsonOptions("POST", authHeaders(OWNER_ID), {}));
  assert.equal(read.response.status, 200);
  assert.equal(read.body.notification.read, true);

  const cancel = await fetchJson(`/alerts/back-in-stock/${subscriptionId}`, jsonOptions("DELETE", authHeaders(OWNER_ID), {}));
  assert.equal(cancel.response.status, 200);
  assert.equal(cancel.body.message, "Back-in-stock alert cancelled.");

  // Manual admin notify route re-dispatches and is audited.
  const manualNotify = await fetchJson(`/admin/alerts/back-in-stock/${HEADPHONE_ID}/notify`, jsonOptions("POST", adminMfaHeaders(), {}));
  assert.equal(manualNotify.response.status, 200);
  assert.equal(manualNotify.body.ok, true);
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "back_in_stock_notifications_sent"));
  assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "back_in_stock_alert_updated"));

  // Non-2FA admin deny on the admin alert surface.
  const noMfa = await fetchJson("/admin/alerts", { headers: authHeaders(ADMIN_ID) });
  assert.equal(noMfa.response.status, 403);
  assert.equal(noMfa.body.code, "ADMIN_2FA_SESSION_REQUIRED");
});
