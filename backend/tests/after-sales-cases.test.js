const test = require("node:test");
const assert = require("node:assert/strict");

const {
  canCustomerRequestAfterSalesForOrder,
  createAfterSalesCase,
  getOpenAfterSalesCaseForOrder,
  updateAfterSalesCase
} = require("../src/lib/afterSalesCases");

test("createAfterSalesCase creates a requested case and blocks duplicate open cases", () => {
  const db = { afterSalesCases: [] };
  const order = {
    id: "order-1",
    userId: "user-1",
    paymentMethod: "card",
    status: "delivered",
    total: 199,
    items: [{ productId: "p1", quantity: 1 }]
  };

  const created = createAfterSalesCase(db, order, {
    type: "refund",
    reason: "damaged",
    requestedBy: "customer",
    customerEmail: "customer@example.com"
  });

  assert.equal(created.ok, true);
  assert.equal(created.caseItem.status, "requested");
  assert.equal(created.caseItem.type, "refund");
  assert.equal(getOpenAfterSalesCaseForOrder(db, "order-1").id, created.caseItem.id);

  const duplicate = createAfterSalesCase(db, order, {
    type: "exchange",
    reason: "wrong_item"
  });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.status, 409);
});

test("updateAfterSalesCase enforces type-specific statuses", () => {
  const caseItem = {
    id: "case-1",
    orderId: "order-1",
    userId: "user-1",
    type: "refund",
    reason: "damaged",
    status: "requested",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    timeline: []
  };

  const invalid = updateAfterSalesCase(caseItem, {
    status: "exchange_processing"
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.status, 400);

  const valid = updateAfterSalesCase(caseItem, {
    status: "refund_pending",
    actor: "admin"
  });
  assert.equal(valid.ok, true);
  assert.equal(caseItem.status, "refund_pending");
  assert.equal(Array.isArray(caseItem.timeline), true);
  assert.ok(caseItem.timeline.length >= 1);
});

test("canCustomerRequestAfterSalesForOrder enforces the seven-day delivered-order return window", () => {
  const now = new Date("2026-12-18T12:00:00.000Z");
  assert.equal(canCustomerRequestAfterSalesForOrder({
    id: "recent-delivered-order",
    status: "delivered",
    paymentStatus: "paid",
    deliveredAt: "2026-12-12T12:00:00.000Z"
  }, now), true);

  assert.equal(canCustomerRequestAfterSalesForOrder({
    id: "last-day-order",
    status: "delivered",
    paymentStatus: "authorized",
    deliveredAt: "2026-12-11T12:00:00.000Z"
  }, now), true);

  assert.equal(canCustomerRequestAfterSalesForOrder({
    id: "expired-delivered-order",
    status: "delivered",
    paymentStatus: "paid",
    deliveredAt: "2026-12-11T11:59:59.999Z"
  }, now), false);

  assert.equal(canCustomerRequestAfterSalesForOrder({
    id: "not-yet-delivered-order",
    status: "processing",
    paymentStatus: "paid",
    createdAt: "2026-12-18T11:00:00.000Z"
  }, now), false);

  assert.equal(canCustomerRequestAfterSalesForOrder({
    id: "undated-delivered-order",
    status: "delivered",
    paymentStatus: "paid"
  }, now), false);

  assert.equal(canCustomerRequestAfterSalesForOrder({
    id: "future-delivered-order",
    status: "delivered",
    paymentStatus: "paid",
    deliveredAt: "2026-12-19T12:00:00.000Z"
  }, now), false);

  assert.equal(canCustomerRequestAfterSalesForOrder({
    id: "unpaid-delivered-order",
    status: "delivered",
    paymentStatus: "pending",
    deliveredAt: "2026-12-17T12:00:00.000Z"
  }, now), false);

  assert.equal(canCustomerRequestAfterSalesForOrder({
    id: "cancelled-order",
    status: "cancelled",
    paymentStatus: "paid",
    deliveredAt: "2026-12-17T12:00:00.000Z"
  }, now), false);
});

test("legacy delivered orders use their order timestamp as a bounded return-window fallback", () => {
  const now = new Date("2026-12-18T12:00:00.000Z");
  assert.equal(canCustomerRequestAfterSalesForOrder({
    id: "recent-legacy-order",
    status: "delivered",
    paymentStatus: "paid",
    createdAt: "2026-12-17T12:00:00.000Z"
  }, now), true);

  assert.equal(canCustomerRequestAfterSalesForOrder({
    id: "old-legacy-order",
    status: "delivered",
    paymentStatus: "paid",
    createdAt: "2026-12-01T12:00:00.000Z"
  }, now), false);
});
