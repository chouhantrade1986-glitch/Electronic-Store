/* ==========================================================================
   Phase 132: Canonical GST Pricing Snapshot & Invoice Reconciliation
   --------------------------------------------------------------------------
   Contract:
     1. A single pure, paise-precise snapshot builder freezes order pricing:
        schemaVersion, taxPolicyVersion, currency INR, per-line HSN/GST rate,
        taxable value, CGST/SGST/IGST, explicit discount breakup (coupon,
        shipping coupon, loyalty, ElectroMart Coins, exchange quote), shipping,
        protection plan, grand total in paise and a SHA-256 snapshot hash.
     2. Accounting invariant in paise:
        sum(line.taxableValuePaise) + shipping.netPaise + totals.gstPaise
        === totals.grandTotalPaise
        across intra-state, inter-state, odd-paise rounding, shipping-only
        coupons and combined loyalty/coins/exchange discounts.
     3. Pinned Phase 81 / 104 / 114 / 119 / 125 invoice expectations remain
        intact on the deterministic legacy fallback path.
     4. gstInvoice.js and GET /api/invoices/:id treat a frozen snapshot as the
        single source of truth, flag declared tax/total drift and expose
        explicit reconciliation metadata; drift can be rejected.
     5. Backfill utility is deterministic and dry-run by default.
     6. Refund/return credit notes reference the frozen snapshot without
        mutating the original invoice number or snapshot.
     7. invoice.js / invoice.html render the canonical server breakdown with
        all 11 language labels; docs/GST-COMPLIANCE.md ships the compliance
        runbook (numbering, HSN summary, place of supply, GSTIN validation,
        GSTR-1/3B export, 8-year retention).
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const {
  toPaise,
  fromPaise,
  computeSnapshotHash,
  buildOrderPricingSnapshot,
  verifySnapshotHash,
  reconcileSnapshotWithOrder,
  planPricingSnapshotBackfill,
  backfillPricingSnapshots,
  buildGstCreditNote,
  ensureRefundCreditNote,
  ensureCreditNoteCollection
} = require("../src/lib/orderPricingSnapshot");
const {
  buildGstInvoice,
  buildGstCreditNote: buildCreditNoteFromInvoiceModule,
  backfillPricingSnapshots: backfillFromInvoiceModule
} = require("../src/lib/gstInvoice");
const { buildInvoiceSummary } = require("../src/routes/invoiceRoutes");

const REPO_ROOT = path.join(__dirname, "..", "..");
const LANGUAGES = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];

function makeProduct(overrides = {}) {
  return {
    id: "p132-phone",
    sku: "P132-PHONE",
    name: "ElectroMart Apex 5G Phone",
    brand: "ElectroMart",
    category: "mobile",
    price: 1000,
    gstRate: 0.18,
    hsnCode: "85171300",
    stock: 50,
    status: "active",
    ...overrides
  };
}

function makeOrder(overrides = {}) {
  return {
    id: "phase132-order-1",
    userId: "phase132-user-1",
    status: "processing",
    paymentStatus: "paid",
    paymentMethod: "upi",
    customerName: "Aarav Sharma",
    customerEmail: "aarav@example.test",
    shippingAddress: "12 Connaught Place, New Delhi, Delhi 110001",
    items: [{
      productId: "p132-phone",
      sku: "P132-PHONE",
      name: "ElectroMart Apex 5G Phone",
      price: 1000,
      quantity: 1,
      lineTotal: 1000,
      hsnCode: "85171300",
      gstRate: 0.18
    }],
    subtotal: 1000,
    shipping: 19,
    discount: 0,
    tax: 180,
    total: 1199,
    createdAt: "2026-12-20T10:00:00.000Z",
    ...overrides
  };
}

function assertInvariant(snapshot) {
  const lineTaxable = snapshot.lines.reduce((sum, line) => sum + line.taxableValuePaise, 0);
  const lineGst = snapshot.lines.reduce(
    (sum, line) => sum + line.cgstPaise + line.sgstPaise + line.igstPaise,
    0
  );
  assert.equal(lineGst, snapshot.totals.gstPaise, "sum of line GST must equal totals.gstPaise");
  assert.equal(
    lineTaxable + snapshot.shipping.netPaise + snapshot.totals.gstPaise,
    snapshot.totals.grandTotalPaise,
    "sum(line taxable) + net shipping + GST must equal grand total in paise"
  );
  assert.equal(
    snapshot.totals.cgstPaise + snapshot.totals.sgstPaise + snapshot.totals.igstPaise,
    snapshot.totals.gstPaise,
    "CGST + SGST + IGST must equal total GST"
  );
  assert.equal(
    snapshot.totals.graphPaise === undefined ? true : false,
    true,
    "snapshot must not contain undefined placeholder fields"
  );
}

/* --------------------------------------------------------------------------
   1. Pure paise helpers + frozen snapshot shape
   -------------------------------------------------------------------------- */
test("phase132: paise helpers are exact and snapshot shape is frozen with SHA-256 hash", () => {
  assert.equal(toPaise(100.01), 10001);
  assert.equal(toPaise("0.1"), 10);
  assert.equal(toPaise(1999.99), 199999);
  assert.equal(toPaise("bad"), 0);
  assert.equal(fromPaise(10001), 100.01);
  assert.equal(fromPaise(0), 0);

  const order = makeOrder();
  const snapshot = buildOrderPricingSnapshot(order, { products: [makeProduct()] });
  assert.equal(snapshot.schemaVersion, "132.1");
  assert.match(String(snapshot.taxPolicyVersion), /GST-IN/);
  assert.equal(snapshot.currency, "INR");
  assert.match(snapshot.snapshotHash, /^[a-f0-9]{64}$/);
  assert.equal(snapshot.snapshotHash, computeSnapshotHash(snapshot));
  assert.equal(verifySnapshotHash(snapshot), true);

  assert.equal(snapshot.lines.length, 1);
  const line = snapshot.lines[0];
  assert.equal(line.hsnCode, "85171300");
  assert.equal(line.gstRatePercent, 18);
  assert.equal(line.grossPaise, 100000);
  assert.equal(line.taxableValuePaise, 100000);
  assert.equal(line.cgstPaise, 9000);
  assert.equal(line.sgstPaise, 9000);
  assert.equal(line.igstPaise, 0);
  assert.equal(snapshot.totals.subtotalPaise, 100000);
  assert.equal(snapshot.shipping.grossPaise, 1900);
  assert.equal(snapshot.shipping.netPaise, 1900);
  assert.equal(snapshot.totals.taxableValuePaise, 100000);
  assert.equal(snapshot.totals.gstPaise, 18000);
  assert.equal(snapshot.totals.cgstPaise, 9000);
  assert.equal(snapshot.totals.sgstPaise, 9000);
  assert.equal(snapshot.totals.grandTotalPaise, 119900);
  assert.equal(snapshot.placeOfSupply, "Delhi");
  assert.equal(snapshot.taxType, "CGST_SGST");
  assertInvariant(snapshot);

  // Frozen objects cannot be mutated accidentally.
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Object.isFrozen(snapshot.lines[0]), true);
  assert.equal(Object.isFrozen(snapshot.totals), true);
  assert.equal(Object.isFrozen(snapshot.discounts), true);

  // Same order input always yields the same hash (deterministic).
  const again = buildOrderPricingSnapshot(order, { products: [makeProduct()] });
  assert.equal(again.snapshotHash, snapshot.snapshotHash);
});

test("phase132: inter-state supply uses IGST and odd-paise CGST split matches frontend splitter", () => {
  const interOrder = makeOrder({
    id: "phase132-inter",
    shippingAddress: "42 MG Road, Bengaluru, Karnataka 560001"
  });
  const inter = buildOrderPricingSnapshot(interOrder, { products: [makeProduct()] });
  assert.equal(inter.placeOfSupply, "Karnataka");
  assert.equal(inter.taxType, "IGST");
  assert.equal(inter.totals.cgstPaise, 0);
  assert.equal(inter.totals.sgstPaise, 0);
  assert.equal(inter.totals.igstPaise, 18000);
  assert.equal(inter.lines[0].igstPaise, 18000);
  assertInvariant(inter);

  const oddOrder = makeOrder({
    id: "phase132-odd",
    items: [{
      productId: "p132-odd",
      name: "Odd Paise Item",
      price: 150.05,
      quantity: 1,
      lineTotal: 150.05,
      hsnSac: "84713010",
      gstRate: 0.18
    }],
    subtotal: 150.05,
    shipping: 0,
    tax: 27.01,
    total: 177.06
  });
  const odd = buildOrderPricingSnapshot(oddOrder, { products: [] });
  assert.equal(odd.lines[0].taxableValuePaise, 15005);
  assert.equal(odd.totals.gstPaise, 2701);
  assert.equal(odd.totals.cgstPaise, 1351);
  assert.equal(odd.totals.sgstPaise, 1350);
  assert.equal(odd.totals.grandTotalPaise, 17706);
  assertInvariant(odd);
});

/* --------------------------------------------------------------------------
   2. Discount classification invariant matrix
   -------------------------------------------------------------------------- */
test("phase132: shipping-only coupon never reduces taxable value or GST", () => {
  const base = makeOrder({
    id: "phase132-ship-base",
    items: [{
      productId: "p132-phone",
      name: "ElectroMart Apex 5G Phone",
      price: 6000,
      quantity: 1,
      lineTotal: 6000,
      gstRate: 0.18,
      category: "mobile"
    }],
    subtotal: 6000,
    shipping: 19,
    discount: 0,
    tax: 1080,
    total: 7099
  });
  const baseSnapshot = buildOrderPricingSnapshot(base, { products: [makeProduct({ price: 6000 })] });
  const freeShip = buildOrderPricingSnapshot({
    ...base,
    id: "phase132-freeship",
    couponCode: "FREESHIP",
    discount: 19,
    couponDiscount: 0,
    shippingCouponDiscount: 19,
    total: 7080
  }, { products: [makeProduct({ price: 6000 })] });

  assert.equal(freeShip.discounts.couponPaise, 0);
  assert.equal(freeShip.discounts.shippingCouponPaise, 1900);
  assert.equal(freeShip.shipping.grossPaise, 1900);
  assert.equal(freeShip.shipping.netPaise, 0);
  assert.equal(freeShip.totals.taxableValuePaise, baseSnapshot.totals.taxableValuePaise);
  assert.equal(freeShip.totals.gstPaise, baseSnapshot.totals.gstPaise);
  assert.equal(freeShip.totals.gstPaise, 108000);
  assert.equal(freeShip.totals.grandTotalPaise, 708000);
  assertInvariant(freeShip);
  assert.equal(JSON.stringify(freeShip).includes("FREESHIP"), true);
});

test("phase132: combined coupon, loyalty, coins and exchange discounts reconcile to pinned Phase 125 values", () => {
  const order = makeOrder({
    id: "phase132-combined",
    items: [{
      productId: "p132-phone",
      name: "ElectroMart Phase 125 Phone",
      price: 100000,
      quantity: 1,
      lineTotal: 100000,
      gstRate: 0.18
    }],
    subtotal: 100000,
    discount: 10000,
    loyaltyDiscount: 5000,
    coinsDiscount: 2000,
    exchangeDiscount: 3000,
    shipping: 0,
    tax: 16200,
    total: 96200
  });
  const snapshot = buildOrderPricingSnapshot(order, { products: [makeProduct({ price: 100000 })] });
  assert.equal(snapshot.discounts.couponPaise, 1000000);
  assert.equal(snapshot.discounts.loyaltyPaise, 500000);
  assert.equal(snapshot.discounts.coinsPaise, 200000);
  assert.equal(snapshot.discounts.exchangePaise, 300000);
  assert.equal(snapshot.discounts.totalPaise, 2000000);
  assert.equal(snapshot.totals.taxableValuePaise, 8000000);
  assert.equal(snapshot.totals.gstPaise, 1620000);
  assert.equal(snapshot.totals.grandTotalPaise, 9620000);
  assert.equal(snapshot.lines.reduce((sum, line) => sum + line.discountPaise, 0), 2000000);
  assertInvariant(snapshot);

  // Snapshot mode on the same order yields the same pinned Phase 125 invoice values.
  const canonicalOrder = { ...order, pricingSnapshot: snapshot };
  const invoice = buildGstInvoice(canonicalOrder, { products: [makeProduct({ price: 100000 })] });
  assert.equal(invoice.discount, 20000);
  assert.equal(invoice.couponDiscount, 10000);
  assert.equal(invoice.loyaltyDiscount, 5000);
  assert.equal(invoice.coinsDiscount, 2000);
  assert.equal(invoice.exchangeDiscount, 3000);
  assert.equal(invoice.totalDiscount, 20000);
  assert.equal(invoice.taxableValue, 80000);
  assert.equal(invoice.items.reduce((sum, line) => sum + line.taxableValue, 0), 80000);
  assert.equal(invoice.items.reduce((sum, line) => sum + line.discount, 0), 20000);
  assert.equal(invoice.taxTotal, 16200);
  assert.equal(invoice.grandTotal, 96200);
  assert.equal(invoice.total, 96200);
});

test("phase132: protection plan line/SAC breakup is explicit in snapshot and invoice", () => {
  const nestedOrder = makeOrder({
    id: "phase132-protect-nested",
    items: [{
      productId: "p132-phone",
      name: "ElectroMart Apex 5G Phone",
      price: 1000,
      quantity: 1,
      lineTotal: 1000,
      gstRate: 0.18,
      protectionPlan: {
        id: "extended_warranty_1y",
        name: "ElectroMart Protect 1-Year Extended Hardware Warranty",
        price: 899,
        sacCode: "998714"
      }
    }],
    subtotal: 1899,
    shipping: 19,
    tax: 341.82,
    total: 2259.82
  });
  const nested = buildOrderPricingSnapshot(nestedOrder, { products: [makeProduct()] });
  assert.equal(nested.lines.length, 2);
  const planLine = nested.lines.find((line) => line.isProtectionPlan === true);
  assert.ok(planLine, "protection plan must be an explicit line");
  assert.equal(planLine.hsnCode, "998714");
  assert.equal(planLine.grossPaise, 89900);
  assert.equal(planLine.gstRatePercent, 18);
  assert.equal(nested.protectionPlans.totalPaise, 89900);
  assert.equal(nested.totals.subtotalPaise, 189900);
  assertInvariant(nested);

  const invoice = buildGstInvoice(
    { ...nestedOrder, pricingSnapshot: nested },
    { products: [makeProduct()] }
  );
  assert.equal(invoice.protectionPlanTotal, 899);
  assert.equal(invoice.breakdown.protectionPlanPaise, 89900);
  assert.ok(invoice.items.some((line) => line.isProtectionPlan === true && line.hsnCode === "998714"));
});

/* --------------------------------------------------------------------------
   3. Canonical invoice authority, reconciliation metadata and drift rejection
   -------------------------------------------------------------------------- */
test("phase132: frozen snapshot is authoritative and declared tax/total drift is flagged or rejected", () => {
  const order = makeOrder();
  const product = makeProduct();
  const snapshot = buildOrderPricingSnapshot(order, { products: [product] });

  // Tamper only the declared order fields; the snapshot stays intact.
  const driftedOrder = {
    ...order,
    pricingSnapshot: snapshot,
    tax: 5,
    total: 1,
    discount: 77
  };

  const invoice = buildGstInvoice(driftedOrder, { products: [product] });
  assert.equal(invoice.taxTotal, 18000 / 100, "declared tax must not override frozen snapshot");
  assert.equal(invoice.total, 1199, "declared total must not override frozen snapshot");
  assert.equal(invoice.grandTotal, 1199);
  assert.equal(invoice.reconciliation.source, "canonical_snapshot");
  assert.equal(invoice.reconciliation.driftDetected, true);
  assert.equal(invoice.reconciliation.consistent, false);
  assert.equal(invoice.reconciliation.rejected, false);
  assert.equal(invoice.reconciliation.snapshotHash, snapshot.snapshotHash);
  assert.equal(invoice.reconciliation.schemaVersion, "132.1");
  assert.ok(invoice.reconciliation.mismatches.some((entry) => entry.field === "tax"));
  assert.ok(invoice.reconciliation.mismatches.some((entry) => entry.field === "total"));
  assert.equal(invoice.pricingSnapshot.snapshotHash, snapshot.snapshotHash);

  assert.throws(
    () => buildGstInvoice(driftedOrder, { products: [product], rejectDrift: true }),
    (error) => error && error.code === "INVOICE_DRIFT_DETECTED" && error.status === 409
  );

  // Tampered snapshot hash is rejected outright.
  const tamperedSnapshot = { ...snapshot, totals: { ...snapshot.totals, grandTotalPaise: 1 } };
  assert.equal(verifySnapshotHash(tamperedSnapshot), false);
  assert.throws(
    () => buildGstInvoice({ ...order, pricingSnapshot: tamperedSnapshot }, { products: [product] }),
    (error) => error && error.code === "INVOICE_SNAPSHOT_HASH_MISMATCH" && error.status === 409
  );

  // Endpoint summary preserves canonical reconciliation.
  const summary = buildInvoiceSummary(
    { ...driftedOrder },
    { products: [product] }
  );
  assert.equal(summary.reconciliation.driftDetected, true);
  assert.equal(summary.total, 1199);
  const routeSource = fs.readFileSync(path.join(REPO_ROOT, "backend", "src", "routes", "invoiceRoutes.js"), "utf8");
  assert.match(routeSource, /reconciliation/);
  assert.match(routeSource, /pricingSnapshot/);
  assert.match(routeSource, /rejectDrift/);
});

test("phase132: deterministic legacy fallback preserves pinned Phase 81 and Phase 125 invoices while flagging drift", () => {
  // Phase 81 intra-state fixture shape (no snapshot).
  const phase81Order = makeOrder({
    id: "phase132-legacy-intra",
    items: [
      { productId: "phase81-mobile", name: "ElectroMart Smartphone", price: 10000, quantity: 4, lineTotal: 40000, hsnCode: "8517", gstRate: 0.18 },
      { productId: "phase81-laptop", name: "ElectroMart Notebook", price: 5000, quantity: 4, lineTotal: 20000, hsnCode: "8471", gstRate: 0.18 }
    ],
    subtotal: 60000,
    shipping: 0,
    discount: 0,
    tax: 10800,
    total: 70800
  });
  const legacy = buildGstInvoice(phase81Order, { products: [] });
  assert.equal(legacy.taxableValue, 60000);
  assert.equal(legacy.taxTotal, 10800);
  assert.equal(legacy.cgstTotal, 5400);
  assert.equal(legacy.sgstTotal, 5400);
  assert.equal(legacy.grandTotal, 70800);
  assert.equal(legacy.reconciliation.source, "legacy_fallback");
  assert.equal(legacy.reconciliation.driftDetected, false);
  assert.match(legacy.reconciliation.status, /legacy/);

  const phase125Order = {
    ...makeOrder({
      id: "phase132-legacy-125",
      items: [{ productId: "p132-phone", name: "ElectroMart Phase 125 Phone", price: 100000, quantity: 1, lineTotal: 100000, gstRate: 0.18 }],
      subtotal: 100000,
      discount: 10000,
      loyaltyDiscount: 5000,
      coinsDiscount: 2000,
      exchangeDiscount: 3000,
      shipping: 0,
      tax: 16200,
      total: 96200
    })
  };
  const legacy125 = buildGstInvoice(phase125Order, { products: [makeProduct({ price: 100000 })] });
  assert.equal(legacy125.discount, 20000);
  assert.equal(legacy125.taxableValue, 80000);
  assert.equal(legacy125.taxTotal, 16200);
  assert.equal(legacy125.grandTotal, 96200);

  // Legacy declared-total fallback when total is zero.
  const fallback125 = buildGstInvoice({ ...phase125Order, total: 0 }, { products: [makeProduct({ price: 100000 })] });
  assert.equal(fallback125.taxableValue, 80000);
  assert.equal(fallback125.grandTotal, 96200);

  // Legacy drift is detectable and can be rejected explicitly.
  const legacyDrift = buildGstInvoice({ ...phase81Order, tax: 999, total: 5 }, { products: [] });
  assert.equal(legacyDrift.reconciliation.source, "legacy_fallback");
  assert.equal(legacyDrift.reconciliation.driftDetected, true);
  assert.throws(
    () => buildGstInvoice({ ...phase81Order, tax: 999, total: 5 }, { products: [], rejectDrift: true }),
    (error) => error && error.code === "INVOICE_DRIFT_DETECTED"
  );
});

/* --------------------------------------------------------------------------
   4. Dry-run backfill utility
   -------------------------------------------------------------------------- */
test("phase132: legacy fallback backfill utility is deterministic and dry-run by default", () => {
  const canonicalOrder = makeOrder({ id: "phase132-has-snapshot" });
  const snapshot = buildOrderPricingSnapshot(canonicalOrder, { products: [makeProduct()] });
  const db = {
    orders: [
      { ...canonicalOrder, pricingSnapshot: snapshot },
      makeOrder({ id: "phase132-missing-snapshot" }),
      makeOrder({
        id: "phase132-missing-drift",
        tax: 999,
        total: 5,
        shippingAddress: "42 MG Road, Bengaluru, Karnataka 560001"
      })
    ],
    products: [makeProduct()]
  };
  const beforeSnapshotHash = snapshot.snapshotHash;
  const dryRun = backfillPricingSnapshots(db, { dryRun: true });
  assert.equal(dryRun.dryRun, true);
  assert.equal(dryRun.scanned, 3);
  assert.equal(dryRun.missing, 2);
  assert.equal(dryRun.applied, 0);
  assert.equal(dryRun.planned.length, 2);
  assert.equal(db.orders[1].pricingSnapshot, undefined, "dry-run must not mutate orders");
  assert.equal(db.orders[2].pricingSnapshot, undefined);
  assert.ok(dryRun.planned.every((entry) => /^[a-f0-9]{64}$/.test(entry.snapshotHash)));
  assert.ok(dryRun.planned.some((entry) => entry.driftDetected === true));

  // Default mode is dry-run too.
  const defaultRun = planPricingSnapshotBackfill(db);
  assert.equal(defaultRun.dryRun, true);
  assert.equal(db.orders[1].pricingSnapshot, undefined);

  const applied = backfillPricingSnapshots(db, { dryRun: false });
  assert.equal(applied.dryRun, false);
  assert.equal(applied.applied, 2);
  assert.equal(db.orders[0].pricingSnapshot.snapshotHash, beforeSnapshotHash, "existing snapshot must not change");
  assert.equal(db.orders[1].pricingSnapshot.snapshotHash, dryRun.planned.find((entry) => entry.orderId === "phase132-missing-snapshot").snapshotHash);
  assert.equal(verifySnapshotHash(db.orders[1].pricingSnapshot), true);
  assert.equal(verifySnapshotHash(db.orders[2].pricingSnapshot), true);
  assert.equal(backfillFromInvoiceModule(db, { dryRun: true }).missing, 0, "idempotent after apply");
});

/* --------------------------------------------------------------------------
   5. Credit notes referencing frozen snapshot without mutating original
   -------------------------------------------------------------------------- */
test("phase132: full and partial refund credit notes reference the frozen snapshot without mutating it", () => {
  const order = makeOrder({
    id: "phase132-credit",
    total: 1199,
    items: [
      {
        productId: "p132-phone",
        name: "ElectroMart Apex 5G Phone",
        price: 1000,
        quantity: 1,
        lineTotal: 1000,
        gstRate: 0.18,
        hsnCode: "85171300"
      },
      {
        productId: "p132-buds",
        name: "ElectroMart Buds",
        price: 100,
        quantity: 1,
        lineTotal: 100,
        gstRate: 0.18,
        hsnCode: "85183000"
      }
    ],
    subtotal: 1100,
    shipping: 19,
    tax: 198,
    total: 1317
  });
  const productA = makeProduct();
  const productB = makeProduct({ id: "p132-buds", sku: "P132-BUDS", name: "ElectroMart Buds", category: "audio", price: 100 });
  const snapshot = buildOrderPricingSnapshot(order, { products: [productA, productB] });
  const frozenOrder = { ...order, pricingSnapshot: snapshot };
  const originalSnapshotJson = JSON.stringify(snapshot);
  const originalInvoiceNumber = `INV-${order.id}`;

  const full = buildGstCreditNote(frozenOrder, {
    caseId: "case-132-full",
    refundId: "refund-132-full",
    amount: fromPaise(snapshot.totals.grandTotalPaise),
    reason: "Customer return - full refund",
    issuedAt: "2026-12-21T10:00:00.000Z"
  });
  assert.match(full.creditNoteNumber, /^CN-/);
  assert.equal(full.originalInvoiceNumber, originalInvoiceNumber);
  assert.equal(full.originalSnapshotHash, snapshot.snapshotHash);
  assert.equal(full.currency, "INR");
  assert.equal(full.schemaVersion, "132.1");
  assert.equal(full.refundAmountPaise, snapshot.totals.grandTotalPaise);
  assert.equal(full.totalPaise, snapshot.totals.grandTotalPaise);
  assert.equal(full.taxableValuePaise, snapshot.totals.taxableValuePaise);
  assert.equal(full.gstPaise, snapshot.totals.gstPaise);
  assert.equal(full.cgstPaise + full.sgstPaise + full.igstPaise, full.gstPaise);
  assert.equal(full.lines.length, snapshot.lines.length);
  assert.equal(full.lines.reduce((sum, line) => sum + line.taxableValuePaise, 0), full.taxableValuePaise);
  assert.equal(full.lines.reduce((sum, line) => sum + line.gstPaise, 0), full.gstPaise);
  assert.equal(buildCreditNoteFromInvoiceModule(frozenOrder, { caseId: "case-132-full", amount: fromPaise(snapshot.totals.grandTotalPaise) }).creditNoteNumber, full.creditNoteNumber);

  const halfAmount = fromPaise(Math.round(snapshot.totals.grandTotalPaise / 2));
  const partial = buildGstCreditNote(frozenOrder, {
    caseId: "case-132-partial",
    refundId: "refund-132-partial",
    amount: halfAmount,
    reason: "Partial return",
    issuedAt: "2026-12-22T10:00:00.000Z"
  });
  assert.equal(partial.isFullRefund, false);
  assert.equal(partial.originalInvoiceNumber, originalInvoiceNumber);
  assert.equal(partial.originalSnapshotHash, snapshot.snapshotHash);
  assert.equal(partial.refundAmountPaise, toPaise(halfAmount));
  assert.equal(partial.totalPaise, partial.taxableValuePaise + partial.gstPaise);
  assert.equal(partial.cgstPaise + partial.sgstPaise + partial.igstPaise, partial.gstPaise);
  assert.ok(partial.totalPaise <= toPaise(halfAmount) + 1);
  assert.notEqual(partial.creditNoteNumber, full.creditNoteNumber);

  // Original invoice number and frozen snapshot are never mutated.
  assert.equal(JSON.stringify(frozenOrder.pricingSnapshot), originalSnapshotJson);
  assert.equal(verifySnapshotHash(frozenOrder.pricingSnapshot), true);
  assert.equal(frozenOrder.id, order.id);
  const invoice = buildGstInvoice(frozenOrder, { products: [productA, productB] });
  assert.equal(invoice.invoiceNumber, originalInvoiceNumber);

  // Idempotent storage by case id.
  const db = { orders: [frozenOrder], creditNotes: [] };
  ensureCreditNoteCollection(db);
  const first = ensureRefundCreditNote(db, frozenOrder, {
    caseId: "case-132-full",
    refundId: "refund-132-full",
    amount: fromPaise(snapshot.totals.grandTotalPaise),
    reason: "Customer return - full refund",
    issuedAt: "2026-12-21T10:00:00.000Z"
  });
  const second = ensureRefundCreditNote(db, frozenOrder, {
    caseId: "case-132-full",
    refundId: "refund-132-full",
    amount: fromPaise(snapshot.totals.grandTotalPaise),
    reason: "Customer return - full refund",
    issuedAt: "2026-12-21T10:00:00.000Z"
  });
  assert.equal(db.creditNotes.length, 1);
  assert.equal(first.creditNoteNumber, second.creditNoteNumber);
  assert.equal(frozenOrder.creditNotes.length, 1);
  assert.equal(frozenOrder.pricingSnapshot.snapshotHash, snapshot.snapshotHash);

  const refundSource = fs.readFileSync(path.join(REPO_ROOT, "backend", "src", "lib", "refundSettlement.js"), "utf8");
  assert.match(refundSource, /ensureRefundCreditNote/);
});

/* --------------------------------------------------------------------------
   6. Frontend canonical rendering + 11-language labels
   -------------------------------------------------------------------------- */
test("phase132: invoice frontend renders canonical breakdown rows and ships 11-language labels", () => {
  const invoiceHtml = fs.readFileSync(path.join(REPO_ROOT, "invoice.html"), "utf8");
  const invoiceJs = fs.readFileSync(path.join(REPO_ROOT, "invoice.js"), "utf8");

  for (const id of [
    "couponDiscountRow", "couponDiscountValue",
    "shippingCouponRow", "shippingCouponValue",
    "loyaltyRow", "loyaltyValue",
    "exchangeRow", "exchangeValue",
    "protectionPlanRow", "protectionPlanValue",
    "shippingValue", "subtotalValue", "cgstValue", "sgstValue", "igstValue", "totalValue"
  ]) {
    assert.match(invoiceHtml, new RegExp(`id="${id}"`), `invoice.html must expose #${id}`);
  }
  for (const key of [
    "p132_taxable_value", "p132_coupon_discount", "p132_shipping_coupon",
    "p132_loyalty_discount", "p132_exchange_discount", "p132_protection_plan",
    "p132_shipping", "p132_cgst", "p132_sgst", "p132_igst", "p132_grand_total"
  ]) {
    assert.match(invoiceHtml, new RegExp(`data-i18n="${key}"`), `invoice.html must label ${key}`);
    assert.match(invoiceJs, new RegExp(key), `invoice.js must reference ${key}`);
  }

  assert.match(invoiceJs, /fetchInvoiceFromApi/);
  assert.match(invoiceJs, /\/invoices\//);
  assert.match(invoiceJs, /canonicalInvoice/);
  assert.match(invoiceJs, /breakdown/);
  assert.match(invoiceJs, /renderCanonicalInvoice/);
  // Pinned standalone helpers stay present for Phase 114.
  assert.match(invoiceJs, /function calculateInvoiceTaxSplit\(taxAmount, sameState\) \{/);
  assert.match(invoiceJs, /function normalizeOrder\(order\) \{/);

  const translationsSource = fs.readFileSync(path.join(REPO_ROOT, "translations.js"), "utf8");
  const sandbox = {
    window: {},
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    document: {
      documentElement: { lang: "en", dir: "ltr" },
      querySelectorAll: () => [],
      addEventListener: () => {},
      getElementById: () => null
    },
    navigator: { language: "en" },
    console
  };
  sandbox.window = sandbox;
  sandbox.window.localStorage = sandbox.localStorage;
  sandbox.window.document = sandbox.document;
  sandbox.window.navigator = sandbox.navigator;
  vm.runInContext(translationsSource, vm.createContext(sandbox), { filename: "translations.js", timeout: 30000 });
  const dictionary = sandbox.window.EM_TRANSLATIONS;
  assert.ok(dictionary, "translations.js must expose EM_TRANSLATIONS");
  assert.deepEqual(Object.keys(dictionary).sort(), [...LANGUAGES].sort());
  const keys = Object.keys(dictionary.en).sort();
  for (const language of LANGUAGES) {
    assert.equal(Object.keys(dictionary[language]).length, keys.length, `${language} key parity`);
    for (const key of [
      "p132_taxable_value", "p132_coupon_discount", "p132_shipping_coupon",
      "p132_loyalty_discount", "p132_exchange_discount", "p132_protection_plan",
      "p132_shipping", "p132_cgst", "p132_sgst", "p132_igst", "p132_grand_total"
    ]) {
      assert.equal(typeof dictionary[language][key], "string", `${language}.${key} must exist`);
      assert.ok(dictionary[language][key].trim().length > 0, `${language}.${key} must be non-empty`);
    }
  }
  assert.notEqual(dictionary.hi.p132_grand_total, dictionary.en.p132_grand_total);
  assert.notEqual(dictionary.ta.p132_coupon_discount, dictionary.en.p132_coupon_discount);
});

/* --------------------------------------------------------------------------
   7. Compliance documentation, manifest and roadmap
   -------------------------------------------------------------------------- */
test("phase132: GST compliance documentation, manifest and roadmap are updated", () => {
  const docPath = path.join(REPO_ROOT, "docs", "GST-COMPLIANCE.md");
  assert.equal(fs.existsSync(docPath), true, "docs/GST-COMPLIANCE.md must exist");
  const doc = fs.readFileSync(docPath, "utf8");
  for (const needle of [
    "Invoice Numbering Series",
    "HSN Summary",
    "Place of Supply",
    "Buyer GSTIN Validation",
    "GSTR-1",
    "GSTR-3B",
    "8-year retention",
    "Credit Notes",
    "taxPolicyVersion",
    "snapshotHash"
  ]) {
    assert.ok(doc.includes(needle), `GST-COMPLIANCE.md must document ${needle}`);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "scripts", "ci", "active-regression-suite.json"), "utf8"));
  assert.equal(manifest.phaseContracts.phase132, "backend/tests/phase132-gst-invoice-reconciliation.test.js");
  const roadmap = fs.readFileSync(path.join(REPO_ROOT, "ROADMAP.md"), "utf8");
  assert.match(roadmap, /- \[x\] \*\*Phase 132:\*\*/);
});
