/* ==========================================================================
   ElectroMart - Phase 133B Checkout / B2B UX & Accessibility suite
   --------------------------------------------------------------------------
   Locks the Phase 133B contract:
     1. B2B buyer GSTIN validation, Purchase Order capture, corporate
        credit-terms indicator and bulk-invoice request are normalized,
        persisted on the order and mirrored on the corporate invoice record.
     2. Online payment failure/retry/resume state is derived from the order
        and its payment attempts without creating duplicate orders; retry
        keeps the same order id through idempotent replay.
     3. GST invoices carry the frozen snapshot totals plus corporate buyer
        identity, PO number, credit-terms indicator and payment terms.
     4. Frozen pricing snapshot breakdown is the single source for the
        unified cart/checkout/invoice INR summary fields.
     5. Frontend pages, translations (11 languages), manifest, roadmap and
        operational documentation are updated for Phase 133B.
   Protected files are never read or written by this suite.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const { normalizeCorporateOrderDetails } = require("../src/lib/orderCommerce");
const { buildPaymentResumeState } = require("../src/lib/checkoutResume");
const { buildOrderPricingSnapshot } = require("../src/lib/orderPricingSnapshot");
const { buildGstInvoice } = require("../src/lib/gstInvoice");

const REPO_ROOT = path.join(__dirname, "..", "..");
const readRoot = (relativePath) => fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
const LANGUAGES = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const P133B_I18N_KEYS = [
  "p133b_business_invoice_title",
  "p133b_business_invoice_note",
  "p133b_company_name",
  "p133b_gstin",
  "p133b_gstin_invalid",
  "p133b_po_number",
  "p133b_billing_address",
  "p133b_bulk_invoice_request",
  "p133b_credit_terms_request",
  "p133b_credit_terms_days",
  "p133b_credit_terms_pending",
  "p133b_credit_terms_not_requested",
  "p133b_payment_retry_title",
  "p133b_payment_retry_message",
  "p133b_payment_retry_button",
  "p133b_payment_resume_button",
  "p133b_payment_window_closed",
  "p133b_cod_notice",
  "p133b_online_notice",
  "p133b_otp_delivery_notice",
  "p133b_inr_breakdown_title",
  "p133b_product_value",
  "p133b_coupon_discount",
  "p133b_loyalty_discount",
  "p133b_coins_discount",
  "p133b_exchange_discount",
  "p133b_protection_plan",
  "p133b_shipping",
  "p133b_cgst",
  "p133b_sgst",
  "p133b_igst",
  "p133b_grand_total",
  "p133b_purchase_order",
  "p133b_payment_terms",
  "p133b_company",
  "p133b_credit_terms_label",
  "p133b_secure_a11y_note",
  "p133b_continue_payment"
];

function makeProduct(overrides = {}) {
  return {
    id: "p133b-laptop",
    sku: "P133B-LAP",
    name: "ElectroMart Business Laptop",
    brand: "ElectroMart",
    category: "laptop",
    price: 25000,
    gstRate: 0.18,
    hsnCode: "84713010",
    stock: 20,
    status: "active",
    ...overrides
  };
}

/* --------------------------------------------------------------------------
   1. B2B GSTIN / PO / credit-terms / bulk-invoice normalization
   -------------------------------------------------------------------------- */
test("phase133b: B2B corporate details validate GSTIN, capture PO, credit terms and bulk invoice request", () => {
  const result = normalizeCorporateOrderDetails({
    companyName: "Acme Traders Pvt Ltd",
    poNumber: "PO-2026-133B",
    gstin: "27aaaca1234a1z5",
    billingAddress: "Bandra Kurla Complex, Mumbai, Maharashtra",
    requestBulkInvoice: true,
    creditTermsRequested: true,
    creditTermsDays: 45
  });

  assert.equal(result.ok, true);
  assert.equal(result.details.poNumber, "PO-2026-133B");
  assert.equal(result.details.gstin, "27AAACA1234A1Z5");
  assert.equal(result.details.gstinVerificationStatus, "pending_external_verification");
  assert.equal(result.details.requestBulkInvoice, true);
  assert.deepEqual(result.details.creditTerms, {
    requested: true,
    termDays: 45,
    status: "pending_approval"
  });

  const defaultTerm = normalizeCorporateOrderDetails({
    companyName: "Acme Traders Pvt Ltd",
    poNumber: "PO-2026-133C",
    gstin: "27AAACA1234A1Z5",
    billingAddress: "Mumbai",
    creditTerms: { requested: true }
  });
  assert.equal(defaultTerm.ok, true);
  assert.equal(defaultTerm.details.creditTerms.termDays, 30);
  assert.equal(defaultTerm.details.creditTerms.status, "pending_approval");

  const invalidGstin = normalizeCorporateOrderDetails({
    companyName: "Acme Traders Pvt Ltd",
    poNumber: "PO-2026-133D",
    gstin: "27AAACA1234A1Z",
    billingAddress: "Mumbai",
    creditTermsRequested: true
  });
  assert.equal(invalidGstin.ok, false);
  assert.equal(invalidGstin.status, 400);
  assert.match(invalidGstin.message, /GSTIN/i);

  const missingPoForBulk = normalizeCorporateOrderDetails({
    companyName: "Acme Traders Pvt Ltd",
    gstin: "27AAACA1234A1Z5",
    billingAddress: "Mumbai",
    requestBulkInvoice: true
  });
  assert.equal(missingPoForBulk.ok, false);
  assert.equal(missingPoForBulk.status, 400);

  const invalidTermDays = normalizeCorporateOrderDetails({
    companyName: "Acme Traders Pvt Ltd",
    poNumber: "PO-2026-133E",
    gstin: "27AAACA1234A1Z5",
    billingAddress: "Mumbai",
    creditTermsRequested: true,
    creditTermsDays: 17
  });
  assert.equal(invalidTermDays.ok, false);
  assert.equal(invalidTermDays.status, 400);

  // Legacy payload without credit terms keeps the exact existing shape.
  const legacy = normalizeCorporateOrderDetails({
    companyName: "Acme Technologies Pvt Ltd",
    poNumber: "PO-2026-001",
    gstin: "27AAACA1234A1Z5",
    billingAddress: "Mumbai, Maharashtra",
    requestBulkInvoice: true
  });
  assert.equal(legacy.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(legacy.details, "creditTerms"), false);
});

/* --------------------------------------------------------------------------
   2. Payment failure / retry / resume state without duplicate orders
   -------------------------------------------------------------------------- */
test("phase133b: payment resume state covers pending, failed retry, paid, COD and OTP notices", () => {
  const pending = buildPaymentResumeState({
    id: "order-pending",
    paymentMethod: "upi",
    paymentStatus: "pending",
    status: "processing",
    total: 1500
  }, []);
  assert.equal(pending.online, true);
  assert.equal(pending.state, "pending_payment");
  assert.equal(pending.canResume, true);
  assert.equal(pending.canRetry, false);
  assert.equal(pending.nextAction, "resume_payment");
  assert.equal(pending.notices.payment, "online_payment_pending");
  assert.equal(pending.notices.otp, "otp_not_required");

  const failed = buildPaymentResumeState({
    id: "order-failed",
    paymentMethod: "card",
    paymentStatus: "pending",
    status: "processing",
    total: 1500
  }, [
    { id: "pay-1", orderId: "order-failed", status: "failed", failureCode: "GATEWAY_DECLINED", failureMessage: "Card declined", updatedAt: "2026-12-29T10:00:00.000Z" },
    { id: "pay-2", orderId: "order-failed", status: "failed", failureCode: "TIMEOUT", failureMessage: "Gateway timeout", updatedAt: "2026-12-29T10:05:00.000Z" }
  ]);
  assert.equal(failed.state, "failed_retryable");
  assert.equal(failed.canRetry, true);
  assert.equal(failed.canResume, true);
  assert.equal(failed.failedAttempts, 2);
  assert.equal(failed.lastFailure.code, "TIMEOUT");
  assert.equal(failed.lastFailure.message, "Gateway timeout");
  assert.equal(failed.nextAction, "retry_payment");
  assert.equal(failed.notices.payment, "online_payment_failed");

  const paid = buildPaymentResumeState({
    id: "order-paid",
    paymentMethod: "upi",
    paymentStatus: "paid",
    status: "processing",
    total: 1500
  }, [{ id: "pay-3", orderId: "order-paid", status: "captured" }]);
  assert.equal(paid.state, "paid");
  assert.equal(paid.canRetry, false);
  assert.equal(paid.canResume, false);
  assert.equal(paid.nextAction, "none");
  assert.equal(paid.notices.payment, "online_secure_payment");

  const cod = buildPaymentResumeState({
    id: "order-cod",
    paymentMethod: "cod",
    paymentStatus: "authorized",
    status: "processing",
    total: 12000
  }, []);
  assert.equal(cod.online, false);
  assert.equal(cod.state, "cod");
  assert.equal(cod.nextAction, "pay_on_delivery");
  assert.equal(cod.notices.payment, "cod_pay_on_delivery");
  assert.equal(cod.notices.otp, "otp_required_for_order");

  const codVerified = buildPaymentResumeState({
    id: "order-cod-verified",
    paymentMethod: "cod",
    paymentStatus: "authorized",
    total: 12000,
    orderOtpVerifiedAt: "2026-12-29T10:00:00.000Z",
    orderOtpChannel: "whatsapp"
  }, []);
  assert.equal(codVerified.notices.otp, "otp_verified");
  assert.equal(codVerified.otpChannel, "whatsapp");

  const onlineHighValue = buildPaymentResumeState({
    id: "order-high",
    paymentMethod: "netbanking",
    paymentStatus: "pending",
    total: 15000
  }, []);
  assert.equal(onlineHighValue.notices.otp, "otp_required_for_order");

  const cancelled = buildPaymentResumeState({
    id: "order-cancelled",
    paymentMethod: "upi",
    paymentStatus: "pending",
    status: "cancelled",
    total: 1500
  }, []);
  assert.equal(cancelled.state, "cancelled");
  assert.equal(cancelled.canRetry, false);
  assert.equal(cancelled.canResume, false);
  assert.equal(cancelled.nextAction, "restart_checkout");
});

/* --------------------------------------------------------------------------
   3. Invoice carries snapshot breakdown + corporate B2B identity
   -------------------------------------------------------------------------- */
test("phase133b: GST invoice includes corporate buyer, PO, credit terms and frozen snapshot totals", () => {
  const product = makeProduct();
  const corporateDetails = {
    companyName: "Acme Traders Pvt Ltd",
    poNumber: "PO-2026-133B",
    gstin: "27AAACA1234A1Z5",
    gstinVerificationStatus: "pending_external_verification",
    billingAddress: "Bandra Kurla Complex, Mumbai, Maharashtra",
    requestBulkInvoice: true,
    creditTerms: { requested: true, termDays: 45, status: "pending_approval" }
  };
  const order = {
    id: "order-b2b-invoice",
    createdAt: "2026-12-29T10:00:00.000Z",
    status: "processing",
    paymentStatus: "pending",
    paymentMethod: "upi",
    shippingAddress: "Name: Buyer | Address: Mumbai, Maharashtra 400051",
    items: [{ productId: product.id, name: product.name, price: product.price, quantity: 1, hsnCode: product.hsnCode, gstRate: product.gstRate }],
    shipping: 0,
    discount: 0,
    total: 29500,
    corporateDetails
  };
  const snapshot = buildOrderPricingSnapshot(order, { products: [product], createdAt: order.createdAt });
  const orderWithSnapshot = { ...order, pricingSnapshot: snapshot, total: snapshot.totals.grandTotalPaise / 100, tax: snapshot.totals.gstPaise / 100, subtotal: snapshot.totals.subtotalPaise / 100 };
  const invoice = buildGstInvoice(orderWithSnapshot, {
    products: [product],
    placeOfSupply: "Maharashtra"
  });

  assert.equal(invoice.buyer.gstin, "27AAACA1234A1Z5");
  assert.equal(invoice.buyer.companyName, "Acme Traders Pvt Ltd");
  assert.equal(invoice.purchaseOrderNumber, "PO-2026-133B");
  assert.deepEqual(invoice.creditTerms, corporateDetails.creditTerms);
  assert.match(invoice.paymentTerms, /Credit/i);
  assert.match(invoice.paymentTerms, /45/);
  assert.equal(invoice.breakdown.grandTotalPaise, snapshot.totals.grandTotalPaise);
  assert.equal(invoice.breakdown.cgstPaise + invoice.breakdown.sgstPaise + invoice.breakdown.igstPaise, invoice.breakdown.gstPaise);
  assert.equal(invoice.grandTotal, snapshot.totals.grandTotalPaise / 100);
  assert.equal(invoice.placeOfSupply, "Maharashtra");
});

/* --------------------------------------------------------------------------
   4. Route integration: corporate persistence, idempotent retry, resume state
   -------------------------------------------------------------------------- */
test("phase133b: POST /api/orders persists B2B credit terms, supports idempotent retry and exposes paymentResume", async () => {
  const previousDbProvider = process.env.DB_PROVIDER;
  const previousJwtSecret = process.env.JWT_SECRET;
  const previousPiiEncryptionKey = process.env.PII_ENCRYPTION_KEY;
  process.env.DB_PROVIDER = "json";
  process.env.JWT_SECRET = "phase133b-order-route-secret-2026";
  process.env.PII_ENCRYPTION_KEY = "phase133b-order-route-pii-key-2026-32chars";

  const dbModule = require("../src/lib/db");
  const originalReadDb = dbModule.readDb;
  const originalWriteDb = dbModule.writeDb;
  let fixtureDb;

  const createFixtureDb = () => ({
    users: [
      { id: "customer-133b", role: "customer", email: "buyer@example.test", sessionVersion: 1, walletBalance: 0 }
    ],
    products: [{ id: "product-133b", name: "Business Laptop", price: 2500, gstRate: 0.18, hsnCode: "84713010", stock: 10, status: "active" }],
    orders: [],
    exchangeQuotes: [],
    payments: [],
    giftCards: [],
    giftCardRedemptions: [],
    paymentSourceReservations: [],
    orderNotifications: [],
    corporateInvoices: [],
    afterSalesCases: []
  });
  fixtureDb = createFixtureDb();

  dbModule.readDb = () => structuredClone(fixtureDb);
  dbModule.writeDb = (nextDb) => {
    fixtureDb = structuredClone(nextDb);
  };

  const express = require("express");
  const { once } = require("node:events");
  const { signToken } = require("../src/lib/auth");
  const piiEncryption = require("../src/middleware/piiEncryption");
  const { serializeDbMutations } = require("../src/middleware/writeLockMiddleware");
  const orderRoutes = require("../src/routes/orderRoutes");

  const app = express();
  app.use(express.json());
  app.use(piiEncryption);
  app.use(serializeDbMutations);
  app.use("/api/orders", orderRoutes);

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const apiBaseUrl = `http://127.0.0.1:${server.address().port}`;
  const token = signToken({ id: "customer-133b", role: "customer", sessionVersion: 1 });
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json"
  };
  const payload = {
    items: [{ productId: "product-133b", quantity: 1 }],
    shippingAddress: "Name: Buyer | Address: Mumbai, Maharashtra 400051",
    paymentMethod: "upi",
    expectedSubtotal: 2500,
    idempotencyKey: "phase133b-retry-key-1",
    corporateDetails: {
      companyName: "Acme Traders Pvt Ltd",
      poNumber: "PO-2026-133B",
      gstin: "27aaaca1234a1z5",
      billingAddress: "Bandra Kurla Complex, Mumbai, Maharashtra",
      requestBulkInvoice: true,
      creditTermsRequested: true,
      creditTermsDays: 45
    }
  };

  try {
    const first = await fetch(`${apiBaseUrl}/api/orders`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    });
    const firstBody = await first.json();
    assert.equal(first.status, 201);
    assert.equal(firstBody.corporateDetails.gstin, "27AAACA1234A1Z5");
    assert.equal(firstBody.corporateDetails.poNumber, "PO-2026-133B");
    assert.deepEqual(firstBody.corporateDetails.creditTerms, {
      requested: true,
      termDays: 45,
      status: "pending_approval"
    });
    assert.ok(firstBody.bulkInvoiceRequestId);
    assert.equal(firstBody.paymentResume.state, "pending_payment");
    assert.equal(firstBody.paymentResume.canResume, true);
    assert.equal(firstBody.paymentResume.notices.payment, "online_payment_pending");
    assert.equal(fixtureDb.orders.length, 1);
    assert.equal(fixtureDb.corporateInvoices.length, 1);
    assert.equal(fixtureDb.corporateInvoices[0].orderId, firstBody.id);
    assert.deepEqual(fixtureDb.corporateInvoices[0].creditTerms, {
      requested: true,
      termDays: 45,
      status: "pending_approval"
    });
    assert.equal(fixtureDb.corporateInvoices[0].poNumber, "PO-2026-133B");

    // Retry with the same idempotency key must replay the same order (no duplicate).
    const retry = await fetch(`${apiBaseUrl}/api/orders`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload)
    });
    const retryBody = await retry.json();
    assert.equal(retry.status, 200);
    assert.equal(retryBody.id, firstBody.id);
    assert.equal(retryBody.idempotentReplay, true);
    assert.equal(fixtureDb.orders.length, 1);
    assert.equal(fixtureDb.corporateInvoices.length, 1);

    // Failed payment attempt surfaces retryable resume state on order fetch.
    fixtureDb.payments.push({
      id: "pay-failed-133b",
      orderId: firstBody.id,
      userId: "customer-133b",
      amount: 29500,
      status: "failed",
      provider: "razorpay",
      failureCode: "GATEWAY_DECLINED",
      failureMessage: "Card declined",
      updatedAt: "2026-12-29T10:05:00.000Z"
    });
    const fetched = await fetch(`${apiBaseUrl}/api/orders/${encodeURIComponent(firstBody.id)}`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const fetchedBody = await fetched.json();
    assert.equal(fetched.status, 200);
    assert.equal(fetchedBody.paymentResume.state, "failed_retryable");
    assert.equal(fetchedBody.paymentResume.canRetry, true);
    assert.equal(fetchedBody.paymentResume.lastFailure.code, "GATEWAY_DECLINED");
    assert.equal(fetchedBody.paymentResume.notices.payment, "online_payment_failed");

    // Invalid GSTIN is rejected without creating an order or invoice.
    const invalid = await fetch(`${apiBaseUrl}/api/orders`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...payload,
        idempotencyKey: "phase133b-bad-gstin",
        corporateDetails: { ...payload.corporateDetails, gstin: "INVALID-GSTIN" }
      })
    });
    assert.equal(invalid.status, 400);
    assert.equal(fixtureDb.orders.length, 1);
    assert.equal(fixtureDb.corporateInvoices.length, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    dbModule.readDb = originalReadDb;
    dbModule.writeDb = originalWriteDb;
    if (previousDbProvider === undefined) delete process.env.DB_PROVIDER; else process.env.DB_PROVIDER = previousDbProvider;
    if (previousJwtSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = previousJwtSecret;
    if (previousPiiEncryptionKey === undefined) delete process.env.PII_ENCRYPTION_KEY; else process.env.PII_ENCRYPTION_KEY = previousPiiEncryptionKey;
  }
});

/* --------------------------------------------------------------------------
   5. Frontend / i18n / manifest / roadmap / docs alignment
   -------------------------------------------------------------------------- */
test("phase133b: translations cover all 11 languages with key parity and INR formatting", () => {
  const translations = readRoot("translations.js");
  const start = translations.indexOf("const PHASE133B_CHECKOUT_B2B_I18N = {");
  assert.ok(start >= 0, "translations.js must define PHASE133B_CHECKOUT_B2B_I18N");
  const block = translations.slice(start);
  assert.match(block, /PHASE133B_CHECKOUT_B2B_I18N_END/);

  P133B_I18N_KEYS.forEach((key) => {
    const occurrences = block.split(`${key}:`).length - 1;
    assert.ok(occurrences >= 11, `${key} must be translated in all 11 languages (found ${occurrences})`);
  });
  assert.equal(/Rs\.?\s*\d/.test(block), false, "Phase 133B translations must use INR, never Rs amounts");

  const sandboxWindow = {};
  const sandbox = {
    window: sandboxWindow,
    document: {
      readyState: "loading",
      documentElement: { lang: "en", setAttribute() {} },
      addEventListener() {},
      querySelectorAll: () => [],
      querySelector: () => null
    },
    localStorage: { getItem: () => "en", setItem() {} },
    navigator: { language: "en-IN" },
    location: { pathname: "/checkout.html" }
  };
  vm.runInNewContext(translations, sandbox);
  const dictionaries = sandboxWindow.EM_TRANSLATIONS || sandboxWindow.TRANSLATIONS;
  assert.ok(dictionaries, "translations.js must expose dictionaries for vm consumers");
  LANGUAGES.forEach((lang) => {
    assert.ok(dictionaries[lang], `dictionary for ${lang} must exist`);
    P133B_I18N_KEYS.forEach((key) => {
      const value = dictionaries[lang][key];
      assert.equal(typeof value, "string", `${lang}.${key} must be a string`);
      assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    });
  });
  assert.equal(dictionaries.en.p133b_grand_total.includes("₹") || dictionaries.en.p133b_inr_breakdown_title.toLowerCase().includes("inr"), true, "English Phase 133B labels must make INR explicit");
});

test("phase133b: manifest, roadmap and operational docs record Phase 133B and current baselines", () => {
  const manifest = JSON.parse(readRoot("scripts/ci/active-regression-suite.json"));
  assert.equal(manifest.phaseContracts.phase133b, "backend/tests/phase133b-checkout-b2b-ux.test.js");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, manifest.phaseContracts.phase133b)));

  const roadmap = readRoot("ROADMAP.md");
  assert.match(roadmap, /- \[x\] \*\*Phase 133B \(Post-live polish\):\*\*/);

  const frontendSuites = fs.readdirSync(path.join(REPO_ROOT, manifest.directories.frontend.path))
    .filter((name) => name.startsWith("test-") && name.endsWith(".js")).length;
  const backendSuites = fs.readdirSync(path.join(REPO_ROOT, manifest.directories.backend.path))
    .filter((name) => name.endsWith(".test.js")).length;

  const statusDoc = readRoot("PROJECT_STATUS.md");
  const guideDoc = readRoot("DEPLOYMENT_GUIDE.md");
  const goLiveDoc = readRoot("GO_LIVE_CHECKLIST.md");
  [statusDoc, guideDoc, goLiveDoc].forEach((doc, index) => {
    const label = ["PROJECT_STATUS.md", "DEPLOYMENT_GUIDE.md", "GO_LIVE_CHECKLIST.md"][index];
    assert.ok(doc.includes("Phase 133B"), `${label} must document Phase 133B`);
    assert.ok(doc.includes(`${frontendSuites} frontend suites`), `${label} must state ${frontendSuites} frontend suites`);
    assert.ok(doc.includes(`${backendSuites} backend test files`), `${label} must state ${backendSuites} backend test files`);
  });

  const checkoutHtml = readRoot("checkout.html");
  const cartHtml = readRoot("cart.html");
  const invoiceHtml = readRoot("invoice.html");
  [checkoutHtml, cartHtml, invoiceHtml].forEach((html) => {
    assert.ok(html.includes("i18n-direction-bootstrap.js"), "commerce pages must keep the pre-paint RTL direction bootstrap");
    assert.ok(html.includes("aria-live"), "commerce pages must expose live regions for assistive tech");
  });
  assert.equal(/Amazon/i.test(checkoutHtml.slice(checkoutHtml.indexOf("<!-- Phase 133B") >= 0 ? checkoutHtml.indexOf("<!-- Phase 133B") : 0)), false);
});
