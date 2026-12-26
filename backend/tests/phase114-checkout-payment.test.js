/* ==========================================================================
   ElectroMart - Phase 114 checkout, payment and data-store consistency suite
   --------------------------------------------------------------------------
   Locks the Phase 114 contract:

     1. Payment lifecycle guards: payment intents are blocked for cancelled,
        already-paid/refunded orders, captured payments, COD-authorized method
        switches and conflicting active payment attempts; same-method retries
        stay idempotent.
     2. Payment confirmation/refund hardening: order ownership checks, gateway
        failed/cancelled/refunded states, captured amount clamping and refund
        amount clamping with gateway failure protection.
     3. POST /api/payments/intent does not persist or mutate the store when the
        lifecycle blocks the request.
     4. Order notification hooks retry failed/muted records but skip duplicate
        records already marked sent.
     5. Razorpay gateway mapping tolerates missing/malformed entities and maps
        failed refunds to a failed status.
     6. SQLite and JSON read paths return safe fallbacks for malformed rows,
        tables, snapshots and backup serialization.
     7. Frontend invoice helpers normalize malformed orders and split odd-paise
        CGST+SGST consistently with gstInvoice.js.

   `backend/src/data/db.json` and its backup are never read or written:
   readDb / writeDb are replaced with an in-memory fixture before routes load.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { once } = require("node:events");

const previousEnv = {};
const ENV_OVERRIDES = {
  NODE_ENV: "test",
  DB_PROVIDER: "json",
  JWT_SECRET: "phase114-checkout-payment-jwt-secret-2026-abcdefghijkl",
  PII_ENCRYPTION_KEY: "phase114-checkout-payment-pii-key-2026-abcdefghijkl",
  PAYMENT_PROVIDER: "simulated",
  ORDER_NOTIFICATION_EMAIL_MODE: "simulated",
  ORDER_NOTIFICATION_SMS_MODE: "simulated",
  ORDER_NOTIFICATION_WHATSAPP_MODE: "simulated"
};
Object.keys(ENV_OVERRIDES).forEach((key) => {
  previousEnv[key] = process.env[key];
  process.env[key] = ENV_OVERRIDES[key];
});

const {
  cancelOrderPayments,
  confirmPayment,
  createPaymentIntent,
  refundPayment
} = require("../src/lib/paymentLifecycle");
const {
  fromSubunits,
  mapRazorpayPaymentEntity,
  mapRazorpayRefundEntity,
  toSubunits,
  verifyRazorpayCheckoutSignature
} = require("../src/lib/razorpayGateway");
const { dispatchOrderStatusNotification } = require("../src/lib/orderNotifications");
const sqliteStore = require("../src/lib/sqliteStore");
const {
  getSqliteOrderById,
  listSqliteOrders
} = require("../src/lib/sqliteOrdersPayments");
const dbModule = require("../src/lib/db");
const { buildGstInvoice } = require("../src/lib/gstInvoice");

test.after(() => {
  Object.entries(previousEnv).forEach(([key, value]) => {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  });
});

function buildDb(extra = {}) {
  return {
    users: [],
    products: [],
    orders: [],
    payments: [],
    orderNotifications: [],
    giftCards: [],
    giftCardRedemptions: [],
    paymentSourceReservations: [],
    sequenceCounters: {},
    ...extra
  };
}

function buildOrder(overrides = {}) {
  return {
    id: "phase114-order-1",
    userId: "phase114-user-1",
    status: "processing",
    paymentStatus: "pending",
    paymentMethod: "upi",
    total: 500,
    subtotal: 500,
    shipping: 0,
    tax: 0,
    createdAt: "2026-12-20T10:00:00.000Z",
    items: [{ productId: "phase114-product", name: "Phase 114 Phone", price: 500, quantity: 1 }],
    statusHistory: [{ status: "processing", key: "ordered", label: "Order placed", at: "2026-12-20T10:00:00.000Z", createdAt: "2026-12-20T10:00:00.000Z" }],
    ...overrides
  };
}

function buildPayment(overrides = {}) {
  return {
    id: "phase114-payment-1",
    orderId: "phase114-order-1",
    userId: "phase114-user-1",
    method: "upi",
    provider: "simulated",
    status: "authorized",
    amount: 500,
    currency: "INR",
    attempt: 1,
    amountAuthorized: 500,
    amountCaptured: 0,
    amountRefunded: 0,
    createdAt: "2026-12-20T10:01:00.000Z",
    updatedAt: "2026-12-20T10:01:00.000Z",
    timeline: [],
    metadata: {},
    ...overrides
  };
}

function withTempSqlite(fileName) {
  const previousProvider = process.env.DB_PROVIDER;
  const previousSqlitePath = process.env.SQLITE_DB_PATH;
  const previousNormalizationMode = process.env.SQLITE_NORMALIZATION_MODE;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "electromart-phase114-"));
  const sqlitePath = path.join(tempDir, fileName);

  process.env.DB_PROVIDER = "sqlite";
  process.env.SQLITE_DB_PATH = sqlitePath;
  process.env.SQLITE_NORMALIZATION_MODE = "compat";
  sqliteStore.closeSqliteDb();

  return () => {
    sqliteStore.closeSqliteDb();
    if (typeof previousProvider === "string") process.env.DB_PROVIDER = previousProvider;
    else delete process.env.DB_PROVIDER;
    if (typeof previousSqlitePath === "string") process.env.SQLITE_DB_PATH = previousSqlitePath;
    else delete process.env.SQLITE_DB_PATH;
    if (typeof previousNormalizationMode === "string") process.env.SQLITE_NORMALIZATION_MODE = previousNormalizationMode;
    else delete process.env.SQLITE_NORMALIZATION_MODE;
    fs.rmSync(tempDir, { recursive: true, force: true });
  };
}

/* --------------------------------------------------------------------------
   1. Payment intent lifecycle guards
   -------------------------------------------------------------------------- */
test("phase114: payment intents block cancelled, paid and refunded orders", () => {
  const cancelledDb = buildDb({ orders: [buildOrder({ status: "cancelled" })] });
  const cancelled = createPaymentIntent(cancelledDb, cancelledDb.orders[0], { id: "phase114-user-1" }, { method: "upi" });
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.blocked, true);
  assert.equal(cancelled.status, 409);
  assert.match(cancelled.message, /Cancelled orders/i);
  assert.equal(cancelledDb.payments.length, 0);

  for (const paymentStatus of ["paid", "captured", "refunded", "refund_pending"]) {
    const order = buildOrder({ paymentStatus });
    const db = buildDb({ orders: [order] });
    const result = createPaymentIntent(db, order, { id: "phase114-user-1" }, { method: "upi" });
    assert.equal(result.ok, false, `${paymentStatus} order must be blocked`);
    assert.equal(result.status, 409);
    assert.equal(db.payments.length, 0);
  }

  const missingOrder = createPaymentIntent(buildDb(), null, { id: "phase114-user-1" }, { method: "upi" });
  assert.equal(missingOrder.ok, false);
  assert.equal(missingOrder.status, 404);
});

test("phase114: payment intents block captured/refunded latest payments and COD method switches", () => {
  const capturedOrder = buildOrder();
  const capturedDb = buildDb({
    orders: [capturedOrder],
    payments: [buildPayment({ status: "captured", amountCaptured: 500 })]
  });
  const captured = createPaymentIntent(capturedDb, capturedOrder, { id: "phase114-user-1" }, { method: "upi" });
  assert.equal(captured.ok, false);
  assert.equal(captured.status, 409);
  assert.match(captured.message, /already paid/i);
  assert.equal(capturedDb.payments.length, 1);

  const codOrder = buildOrder({ paymentMethod: "cod", paymentStatus: "authorized" });
  const codDb = buildDb({
    orders: [codOrder],
    payments: [buildPayment({ method: "cod", provider: "offline", status: "authorized" })]
  });
  const switchToUpi = createPaymentIntent(codDb, codOrder, { id: "phase114-user-1" }, { method: "upi" });
  assert.equal(switchToUpi.ok, false);
  assert.equal(switchToUpi.status, 409);
  assert.match(switchToUpi.message, /Cash on Delivery/i);
  assert.equal(codDb.payments.length, 1);

  const sameCod = createPaymentIntent(codDb, codOrder, { id: "phase114-user-1" }, { method: "cod" });
  assert.equal(sameCod.ok, true);
  assert.equal(sameCod.reused, true);
  assert.equal(sameCod.payment.id, "phase114-payment-1");
  assert.equal(codDb.payments.length, 1);

  const codCancel = cancelOrderPayments(codDb, codOrder);
  assert.equal(codCancel.ok, true);
  assert.equal(codCancel.cancelled, true);
  assert.equal(codDb.payments[0].status, "cancelled");
  assert.equal(codOrder.paymentStatus, "cancelled");
});

test("phase114: payment intents reuse same-method attempts and block conflicting active methods", () => {
  const order = buildOrder();
  const db = buildDb({
    orders: [order],
    payments: [buildPayment({ method: "upi", status: "requires_confirmation" })]
  });

  const reused = createPaymentIntent(db, order, { id: "phase114-user-1" }, { method: "upi" });
  assert.equal(reused.ok, true);
  assert.equal(reused.reused, true);
  assert.equal(reused.created, false);
  assert.equal(db.payments.length, 1);

  const conflict = createPaymentIntent(db, order, { id: "phase114-user-1" }, { method: "card" });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 409);
  assert.match(conflict.message, /active payment attempt/i);
  assert.equal(conflict.payment.id, "phase114-payment-1");
  assert.equal(db.payments.length, 1);
});

/* --------------------------------------------------------------------------
   2. Payment confirmation and refund hardening
   -------------------------------------------------------------------------- */
test("phase114: confirmPayment validates ownership and rejects gateway refund states", () => {
  const missing = confirmPayment(buildDb(), null, null, {});
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 404);

  const order = buildOrder();
  const db = buildDb({ orders: [order], payments: [buildPayment({ orderId: "different-order" })] });
  const mismatch = confirmPayment(db, db.payments[0], order, {});
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.status, 409);
  assert.match(mismatch.message, /does not belong/i);

  const refundOrder = buildOrder();
  const refundDb = buildDb({ orders: [refundOrder], payments: [buildPayment({ status: "authorized" })] });
  const refundedGateway = confirmPayment(refundDb, refundDb.payments[0], refundOrder, {
    gatewayResult: { provider: "razorpay", status: "refunded" }
  });
  assert.equal(refundedGateway.ok, false);
  assert.equal(refundedGateway.status, 409);
  assert.match(refundedGateway.message, /Refunded payments/i);
});

test("phase114: confirmPayment treats gateway failed/cancelled states as failures", () => {
  const order = buildOrder();
  const payment = buildPayment({ status: "requires_confirmation" });
  const db = buildDb({ orders: [order], payments: [payment] });
  const result = confirmPayment(db, payment, order, {
    gatewayResult: { provider: "razorpay", status: "cancelled", failureMessage: "Cancelled at gateway" }
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, 402);
  assert.equal(result.retryable, true);
  assert.equal(payment.status, "failed");
  assert.equal(order.status, "cancelled");
  assert.equal(order.paymentStatus, "failed");
});

test("phase114: confirmPayment rejects payment on an already-paid order and clamps captured amount", () => {
  const paidOrder = buildOrder({ paymentStatus: "paid" });
  const pendingPayment = buildPayment({ status: "authorized" });
  const paidDb = buildDb({ orders: [paidOrder], payments: [pendingPayment] });
  const alreadyPaid = confirmPayment(paidDb, pendingPayment, paidOrder, {});
  assert.equal(alreadyPaid.ok, false);
  assert.equal(alreadyPaid.status, 409);
  assert.match(alreadyPaid.message, /already paid/i);
  assert.equal(pendingPayment.status, "authorized");

  const order = buildOrder();
  const payment = buildPayment({ status: "authorized", amount: 500, amountCaptured: 0 });
  const db = buildDb({ orders: [order], payments: [payment] });
  const result = confirmPayment(db, payment, order, {
    gatewayResult: { provider: "razorpay", status: "captured", amountCaptured: 9999 }
  });
  assert.equal(result.ok, true);
  assert.equal(order.paymentStatus, "paid");
  assert.equal(payment.status, "captured");
  assert.equal(payment.amountCaptured, 500);
  assert.ok(payment.amountAuthorized >= payment.amountCaptured);
});

test("phase114: refundPayment validates ownership, captured amount and gateway refund failure", () => {
  const missing = refundPayment(buildDb(), null, null, {});
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 404);

  const order = buildOrder({ paymentStatus: "paid" });
  const mismatchDb = buildDb({ orders: [order], payments: [buildPayment({ status: "captured", orderId: "other-order" })] });
  const mismatch = refundPayment(mismatchDb, mismatchDb.payments[0], order, {});
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.status, 409);

  const zeroOrder = buildOrder({ paymentStatus: "paid" });
  const zeroPayment = buildPayment({ status: "captured", amount: 0, amountCaptured: 0 });
  const zeroDb = buildDb({ orders: [zeroOrder], payments: [zeroPayment] });
  const zeroResult = refundPayment(zeroDb, zeroPayment, zeroOrder, {});
  assert.equal(zeroResult.ok, false);
  assert.equal(zeroResult.status, 409);
  assert.match(zeroResult.message, /refundable amount/i);

  const failOrder = buildOrder({ paymentStatus: "paid" });
  const failPayment = buildPayment({ status: "captured", amountCaptured: 500 });
  const failDb = buildDb({ orders: [failOrder], payments: [failPayment] });
  const failedRefund = refundPayment(failDb, failPayment, failOrder, {
    gatewayResult: { provider: "razorpay", status: "failed" }
  });
  assert.equal(failedRefund.ok, false);
  assert.equal(failedRefund.status, 409);
  assert.equal(failPayment.status, "captured");
  assert.equal(failOrder.paymentStatus, "paid");

  const capOrder = buildOrder({ paymentStatus: "paid" });
  const capPayment = buildPayment({ status: "captured", amountCaptured: 500 });
  const capDb = buildDb({ orders: [capOrder], payments: [capPayment] });
  const cappedRefund = refundPayment(capDb, capPayment, capOrder, {
    gatewayResult: { provider: "razorpay", status: "refunded", amountRefunded: 9999 }
  });
  assert.equal(cappedRefund.ok, true);
  assert.equal(cappedRefund.refunded, true);
  assert.equal(capPayment.status, "refunded");
  assert.equal(capPayment.amountRefunded, 500);
  assert.equal(capOrder.paymentStatus, "refunded");
});

/* --------------------------------------------------------------------------
   3. Payment intent route does not persist blocked requests
   -------------------------------------------------------------------------- */
test("phase114: POST /api/payments/intent returns a blocked 409 without persisting", async (t) => {
  const express = require("express");
  const { signToken } = require("../src/lib/auth");
  const { serializeDbMutations } = require("../src/middleware/writeLockMiddleware");

  const originalReadDb = dbModule.readDb;
  const originalWriteDb = dbModule.writeDb;
  const originalEnsureSeedData = dbModule.ensureSeedData;

  const order = buildOrder({ id: "phase114-route-order", paymentStatus: "pending", paymentMethod: "upi" });
  const existingPayment = buildPayment({
    id: "phase114-route-payment",
    orderId: order.id,
    method: "upi",
    status: "authorized"
  });
  let fixtureDb = buildDb({
    users: [{
      id: "phase114-user-1",
      name: "Phase 114 Buyer",
      email: "buyer.phase114@electromart.test",
      mobile: "9876543210",
      role: "customer",
      sessionVersion: 1
    }],
    orders: [order],
    payments: [existingPayment]
  });
  let writeCalls = 0;

  dbModule.readDb = () => structuredClone(fixtureDb);
  dbModule.writeDb = (nextDb) => {
    writeCalls += 1;
    fixtureDb = structuredClone(nextDb);
  };
  dbModule.ensureSeedData = () => {};

  t.after(() => {
    dbModule.readDb = originalReadDb;
    dbModule.writeDb = originalWriteDb;
    dbModule.ensureSeedData = originalEnsureSeedData;
  });

  const app = express();
  app.use(express.json());
  app.use(serializeDbMutations);
  app.use("/api/payments", require("../src/routes/paymentRoutes"));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  const token = signToken({ id: "phase114-user-1", role: "customer", email: "buyer.phase114@electromart.test", sessionVersion: 1 });
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/payments/intent`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ orderId: "phase114-route-order", method: "card" })
  });
  assert.equal(response.status, 409);
  const body = await response.json();
  assert.equal(body.blocked, true);
  assert.match(body.message, /active payment attempt/i);
  assert.equal(body.payment.id, "phase114-route-payment");
  assert.equal(writeCalls, 0);
  assert.equal(fixtureDb.payments.length, 1);
  assert.equal(fixtureDb.orders[0].paymentStatus, "pending");
});

/* --------------------------------------------------------------------------
   4. Order notification duplicate and retry hooks
   -------------------------------------------------------------------------- */
test("phase114: notifications retry failed/muted attempts and skip sent duplicates", async () => {
  const order = {
    id: "phase114-notify-order",
    userId: "phase114-notify-user",
    status: "processing",
    paymentStatus: "paid",
    paymentMethod: "upi",
    total: 500,
    subtotal: 500,
    shipping: 0,
    tax: 0,
    items: [{ name: "Phase 114 Phone", quantity: 1, price: 500 }],
    statusHistory: [{
      status: "processing",
      key: "ordered",
      label: "Order placed",
      at: "2026-12-20T10:00:00.000Z",
      createdAt: "2026-12-20T10:00:00.000Z"
    }]
  };
  const user = {
    id: "phase114-notify-user",
    name: "Phase 114 Buyer",
    email: "buyer.phase114@electromart.test",
    mobile: "9876543210",
    notificationPreferences: { emailEnabled: true, smsEnabled: false, whatsappEnabled: false }
  };

  for (const priorStatus of ["failed", "muted"]) {
    const db = buildDb({
      users: [user],
      orders: [order],
      orderNotifications: [{
        id: `phase114-prior-${priorStatus}`,
        orderId: order.id,
        userId: user.id,
        channel: "email",
        eventKey: "ordered",
        eventLabel: "Order placed",
        status: priorStatus,
        eventCreatedAt: "2026-12-20T10:00:00.000Z"
      }]
    });
    const summary = await dispatchOrderStatusNotification(db, order, { eventKey: "ordered" });
    assert.equal(summary.delivered, true, `${priorStatus} prior record must allow retry`);
    const emailChannel = summary.channels.find((item) => item.channel === "email");
    assert.equal(emailChannel.delivered, true);
    assert.equal(emailChannel.skipped, false);
    const sentEmailRecords = db.orderNotifications.filter((item) => item.channel === "email" && item.status === "sent");
    assert.equal(sentEmailRecords.length, 1);
    assert.ok(db.orderNotifications.some((item) => item.id === `phase114-prior-${priorStatus}` && item.status === priorStatus));
  }

  const duplicateDb = buildDb({
    users: [user],
    orders: [order],
    orderNotifications: [{
      id: "phase114-sent-record",
      orderId: order.id,
      userId: user.id,
      channel: "email",
      eventKey: "ordered",
      eventLabel: "Order placed",
      status: "sent",
      eventCreatedAt: "2026-12-20T10:00:00.000Z"
    }]
  });
  const duplicateSummary = await dispatchOrderStatusNotification(duplicateDb, order, { eventKey: "ordered" });
  const duplicateEmail = duplicateSummary.channels.find((item) => item.channel === "email");
  assert.equal(duplicateEmail.reason, "duplicate");
  assert.equal(duplicateEmail.skipped, true);
  assert.equal(duplicateEmail.notificationId, "phase114-sent-record");
  assert.equal(duplicateDb.orderNotifications.filter((item) => item.channel === "email" && item.status === "sent").length, 1);
});

/* --------------------------------------------------------------------------
   5. Razorpay gateway mapping hardening
   -------------------------------------------------------------------------- */
test("phase114: razorpay gateway helpers tolerate malformed input and failed refunds", () => {
  assert.equal(toSubunits(99.99), 9999);
  assert.equal(toSubunits("not-a-number"), 0);
  assert.equal(toSubunits(null), 0);
  assert.equal(fromSubunits(9999), 99.99);
  assert.equal(fromSubunits("bad"), 0);
  assert.equal(verifyRazorpayCheckoutSignature(null), false);

  const emptyPayment = mapRazorpayPaymentEntity(null);
  assert.equal(emptyPayment.status, "requires_confirmation");
  assert.equal(emptyPayment.gatewayFee, 0);
  assert.equal(emptyPayment.failure, null);

  const failedPayment = mapRazorpayPaymentEntity({
    id: "pay_bad",
    order_id: "order_bad",
    status: "failed",
    error_code: "BAD_REQUEST",
    error_description: "Declined"
  });
  assert.equal(failedPayment.status, "failed");
  assert.equal(failedPayment.failure.code, "BAD_REQUEST");
  assert.match(failedPayment.failure.message, /Declined/);

  const cancelledPayment = mapRazorpayPaymentEntity({ status: "cancelled" });
  assert.equal(cancelledPayment.status, "failed");
  assert.ok(cancelledPayment.failure);

  const emptyRefund = mapRazorpayRefundEntity(null);
  assert.equal(emptyRefund.status, "refund_pending");
  assert.equal(emptyRefund.amountRefunded, 0);

  const failedRefund = mapRazorpayRefundEntity({ id: "rfnd_bad", status: "failed", amount: 50000 });
  assert.equal(failedRefund.status, "failed");
  assert.equal(failedRefund.amountRefunded, 0);

  const processedRefund = mapRazorpayRefundEntity({ id: "rfnd_ok", status: "processed", amount: 50000 });
  assert.equal(processedRefund.status, "refunded");
  assert.equal(processedRefund.amountRefunded, 500);
});

/* --------------------------------------------------------------------------
   6. SQLite and JSON store safe fallbacks
   -------------------------------------------------------------------------- */
test("phase114: SQLite read paths skip malformed rows and fall back safely", () => {
  const restore = withTempSqlite("phase114-malformed.sqlite");
  try {
    sqliteStore.writeSqliteSnapshot({
      products: [],
      users: [{ id: "phase114-u1", email: "phase114@example.test", role: "customer" }],
      orders: [
        { id: "phase114-o-valid", userId: "phase114-u1", status: "processing", paymentStatus: "pending" },
        { id: "phase114-o-broken", userId: "phase114-u1", status: "processing", paymentStatus: "pending" }
      ],
      payments: [{ id: "phase114-p-valid", orderId: "phase114-o-valid", status: "authorized", amount: 100 }],
      productQuestions: [
        { id: "phase114-q1", productId: "phase114-pr1", userId: "phase114-u1", question: "Working?", status: "published", createdAt: "2026-12-20T00:00:00.000Z" },
        { id: "phase114-q2", productId: "phase114-pr1", userId: "phase114-u1", question: "Broken?", status: "published", createdAt: "2026-12-20T00:00:00.000Z" }
      ],
      inventorySettings: { defaultLowStockThreshold: 5 },
      extraState: { enabled: true }
    });

    const rawDb = sqliteStore.getSqliteDb();
    rawDb.prepare("UPDATE orders SET json = ? WHERE id = ?").run("{broken", "phase114-o-broken");
    rawDb.prepare("UPDATE product_questions SET json = ? WHERE id = ?").run("{broken", "phase114-q2");
    rawDb.prepare("UPDATE inventory_settings SET json = ? WHERE singleton_key = ?").run("{broken", "default");
    rawDb.prepare("UPDATE app_state SET json = ? WHERE state_key = ?").run("{broken", "extraState");
    rawDb.prepare("INSERT OR REPLACE INTO app_state (state_key, json) VALUES (?, ?)")
      .run("inventorySettings", JSON.stringify({ defaultLowStockThreshold: 9 }));

    const orders = listSqliteOrders({ userId: "phase114-u1" });
    assert.equal(orders.length, 1);
    assert.equal(orders[0].id, "phase114-o-valid");
    assert.equal(getSqliteOrderById("phase114-o-broken"), null);

    const restored = sqliteStore.readSqliteSnapshot();
    assert.equal(restored.orders.length, 1);
    assert.equal(restored.orders[0].id, "phase114-o-valid");
    assert.equal(restored.productQuestions.length, 1);
    assert.equal(restored.productQuestions[0].id, "phase114-q1");
    assert.deepEqual(restored.inventorySettings, { defaultLowStockThreshold: 9 });
    assert.equal(restored.extraState, undefined);

    // A syntactically valid row with undecryptable PII ciphertext must also be skipped safely.
    rawDb.prepare("UPDATE orders SET json = ? WHERE id = ?").run(JSON.stringify({
      id: "phase114-o-broken",
      userId: "phase114-u1",
      shippingAddress: "v1:broken-ciphertext"
    }), "phase114-o-broken");
    assert.equal(getSqliteOrderById("phase114-o-broken"), null);
  } finally {
    restore();
  }
});

test("phase114: bootstrapSqliteFromJsonFile returns false for malformed JSON files", () => {
  const restore = withTempSqlite("phase114-bootstrap.sqlite");
  const malformedPath = path.join(path.dirname(process.env.SQLITE_DB_PATH), "malformed-db.json");
  try {
    fs.writeFileSync(malformedPath, "{not valid json", "utf8");
    assert.equal(sqliteStore.bootstrapSqliteFromJsonFile(malformedPath), false);
    const snapshot = sqliteStore.readSqliteSnapshot();
    assert.ok(snapshot && typeof snapshot === "object");
  } finally {
    restore();
  }
});

test("phase114: db backup serialization and JSON reads fall back safely", () => {
  assert.equal(dbModule.serializeEncryptedBackup("{not valid json"), "{}");
  assert.equal(dbModule.serializeEncryptedBackup("null"), "{}");

  const originalReadFileSync = fs.readFileSync;
  const previousProvider = process.env.DB_PROVIDER;
  process.env.DB_PROVIDER = "json";
  try {
    fs.readFileSync = function patchedReadFileSync(filePath, ...args) {
      const normalized = String(filePath).replace(/\\/g, "/");
      if (normalized.endsWith("/data/db.json")) {
        return "{broken-primary-snapshot";
      }
      if (normalized.endsWith("/data/db.json.bak")) {
        return JSON.stringify({
          products: [],
          users: [{ id: "phase114-backup-user", email: "backup@example.test", role: "customer" }],
          orders: []
        });
      }
      return originalReadFileSync.call(fs, filePath, ...args);
    };
    const snapshot = dbModule.readDb();
    assert.equal(snapshot.users[0].id, "phase114-backup-user");
    assert.deepEqual(snapshot.products, []);

    fs.readFileSync = function patchedBrokenReadFileSync(filePath, ...args) {
      const normalized = String(filePath).replace(/\\/g, "/");
      if (normalized.endsWith("/data/db.json") || normalized.endsWith("/data/db.json.bak")) {
        return "{broken-both-snapshots";
      }
      return originalReadFileSync.call(fs, filePath, ...args);
    };
    assert.throws(() => dbModule.readDb());
  } finally {
    fs.readFileSync = originalReadFileSync;
    if (previousProvider === undefined) delete process.env.DB_PROVIDER;
    else process.env.DB_PROVIDER = previousProvider;
  }
});

/* --------------------------------------------------------------------------
   7. Frontend checkout/invoice contracts and GST split consistency
   -------------------------------------------------------------------------- */
test("phase114: checkout and invoice helpers preserve contracts and reject malformed data", () => {
  const checkoutSource = fs.readFileSync(path.join(__dirname, "..", "..", "checkout.js"), "utf8");
  const invoiceSource = fs.readFileSync(path.join(__dirname, "..", "..", "invoice.js"), "utf8");

  for (const token of [
    "evaluateCheckoutPincode",
    "evaluatePaymentSplitReadiness",
    "evaluatePaymentGatewayReadiness",
    "ensureCheckoutIdempotencyGuard",
    "window.ElectroMartCheckout"
  ]) {
    assert.ok(checkoutSource.includes(token), `checkout.js must include ${token}`);
  }
  assert.match(checkoutSource, /const activeIdempotencyKey = ensureCheckoutIdempotencyGuard\(\)/);
  assert.match(checkoutSource, /error\.status === 409 && lowerMessage\.includes\("refunded"\)/);

  const taxSplitSource = invoiceSource.match(/function calculateInvoiceTaxSplit\(taxAmount, sameState\) \{[\s\S]*?\n\}/);
  assert.ok(taxSplitSource, "invoice.js must keep a standalone calculateInvoiceTaxSplit");
  const calculateInvoiceTaxSplit = new Function(`return (${taxSplitSource[0]});`)();
  assert.deepEqual(calculateInvoiceTaxSplit(180, true), { cgstAmount: 90, sgstAmount: 90, igstAmount: 0 });
  assert.deepEqual(calculateInvoiceTaxSplit(100.01, true), { cgstAmount: 50.01, sgstAmount: 50, igstAmount: 0 });
  assert.deepEqual(calculateInvoiceTaxSplit(180, false), { cgstAmount: 0, sgstAmount: 0, igstAmount: 180 });
  assert.deepEqual(calculateInvoiceTaxSplit(-5, true), { cgstAmount: 0, sgstAmount: 0, igstAmount: 0 });
  assert.deepEqual(calculateInvoiceTaxSplit("abc", true), { cgstAmount: 0, sgstAmount: 0, igstAmount: 0 });

  assert.match(invoiceSource, /function safeAmount\(value, fallback = 0\)/);
  assert.match(invoiceSource, /calculateInvoiceTaxSplit\(itemTax, sameState\)/);
  assert.match(invoiceSource, /if \(!order \|\| typeof order !== "object"\) \{\s*return;\s*\}/);

  const normalizeOrderSource = invoiceSource.match(/function normalizeOrder\(order\) \{[\s\S]*?\n\}/);
  assert.ok(normalizeOrderSource, "invoice.js must keep a standalone normalizeOrder");
  const normalizeOrder = new Function(
    "window",
    "normalizeStatusHistory",
    `return (${normalizeOrderSource[0]});`
  )({ EM_CATALOG: [] }, (history) => Array.isArray(history) ? history : []);

  const empty = normalizeOrder(null);
  assert.equal(empty.id, "");
  assert.deepEqual(empty.items, []);
  assert.equal(Number.isFinite(empty.subtotal), true);
  assert.equal(Number.isFinite(empty.total), true);

  const malformed = normalizeOrder({
    id: 123,
    subtotal: "not-a-number",
    shipping: "bad",
    tax: "NaN",
    total: "Infinity",
    discount: "bad",
    paymentMethod: null,
    items: [null, { name: "Phase 114 Phone", price: "499.5", quantity: "2", lineTotal: "bad" }]
  });
  assert.equal(malformed.id, "123");
  assert.equal(malformed.paymentMethod, "N/A");
  assert.equal(malformed.items.length, 1);
  assert.equal(malformed.items[0].quantity, 2);
  assert.equal(malformed.items[0].price, 499.5);
  assert.equal(malformed.items[0].lineTotal, 999);
  assert.equal(malformed.subtotal, 999);
  assert.equal(malformed.shipping, 19);
  assert.equal(malformed.items.some((item) => !Number.isFinite(item.lineTotal)), false);
  assert.equal(Number.isFinite(malformed.tax), true);
  assert.equal(Number.isFinite(malformed.total), true);
});

test("phase114: gstInvoice CGST+SGST split matches the frontend splitter for odd paise", () => {
  const invoiceSource = fs.readFileSync(path.join(__dirname, "..", "..", "invoice.js"), "utf8");
  const taxSplitSource = invoiceSource.match(/function calculateInvoiceTaxSplit\(taxAmount, sameState\) \{[\s\S]*?\n\}/);
  const calculateInvoiceTaxSplit = new Function(`return (${taxSplitSource[0]});`)();

  const intraOrder = {
    id: "phase114-gst-intra",
    status: "delivered",
    paymentStatus: "paid",
    paymentMethod: "upi",
    createdAt: "2026-12-20T10:00:00.000Z",
    shippingAddress: "1 Connaught Place, New Delhi, Delhi 110001",
    shipping: 0,
    discount: 0,
    subtotal: 100.01,
    tax: 100.01,
    total: 200.02,
    items: [{ productId: "phase114-gst-item", name: "GST Test Item", price: 100.01, quantity: 1, hsnSac: "84713010", gstRate: 0.18 }]
  };
  const intraInvoice = buildGstInvoice(intraOrder, { products: [] });
  assert.equal(intraInvoice.placeOfSupply, "Delhi");
  assert.equal(intraInvoice.taxType, "CGST_SGST");
  assert.equal(intraInvoice.taxTotal, 100.01);
  const frontendSplit = calculateInvoiceTaxSplit(intraInvoice.taxTotal, true);
  assert.equal(intraInvoice.cgstTotal, frontendSplit.cgstAmount);
  assert.equal(intraInvoice.sgstTotal, frontendSplit.sgstAmount);
  assert.equal(intraInvoice.igstTotal, 0);
  assert.equal(Number((intraInvoice.cgstTotal + intraInvoice.sgstTotal + intraInvoice.igstTotal).toFixed(2)), intraInvoice.taxTotal);

  const interOrder = {
    ...intraOrder,
    id: "phase114-gst-inter",
    shippingAddress: "42 MG Road, Bengaluru, Karnataka 560001",
    total: 200.02
  };
  const interInvoice = buildGstInvoice(interOrder, { products: [] });
  assert.equal(interInvoice.placeOfSupply, "Karnataka");
  assert.equal(interInvoice.taxType, "IGST");
  assert.equal(interInvoice.cgstTotal, 0);
  assert.equal(interInvoice.sgstTotal, 0);
  assert.equal(interInvoice.igstTotal, 100.01);
});
