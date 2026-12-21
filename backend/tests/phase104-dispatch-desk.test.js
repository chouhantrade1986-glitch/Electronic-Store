/* ==========================================================================
   ElectroMart - Phase 104 National Order Operations & Dispatch Desk suite
   --------------------------------------------------------------------------
   Locks the pure dispatch-desk contract without reading or writing db.json:
     1. Courier partners (Delhivery, BlueDart, Shiprocket, DTDC, Ecom Express),
        AWB generation/validation and manifest numbering.
     2. PIN-code -> Indian state inference and IGST vs CGST + SGST selection
        from seller warehouse state vs customer place of supply.
     3. Dispatch lifecycle Confirmed -> Packed -> Manifested -> In Transit ->
        Out for Delivery -> Delivered with forward-only transitions.
     4. Enhanced GST invoice: seller GSTIN, optional B2B buyer GSTIN, HSN
        summary, INR amount in words and printable HTML.
     5. WhatsApp / SMS / Email alert templates in all 11 Indian languages.
     6. Write-lock bypass rules for dispatch mutations.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  listCourierPartners,
  findCourierPartner,
  validateAwb,
  generateAwb,
  generateManifestNumber,
  inferStateFromPincode,
  resolvePlaceOfSupply,
  normalizeDispatchStage,
  resolveDispatchStage,
  stageToOrderStatus,
  validateDispatchTransition,
  stageRequiresAwb,
  isValidGstin,
  buildDispatchInvoice,
  renderInvoiceHtml,
  buildAlertTemplates,
  buildDispatchOrderView,
  INDIAN_LANGUAGES
} = require("../src/lib/dispatchDesk");
const { shouldBypassGlobalWriteLock } = require("../src/middleware/writeLockMiddleware");

const PRODUCTS = [
  { id: "p104-mobile", name: "ElectroMart Nova 5G Smartphone", category: "mobile", price: 20000, gstRate: 0.18, hsnCode: "85171300" },
  { id: "p104-laptop", name: "ElectroMart AirBook Pro 14 Laptop", category: "laptop", price: 60000, gstRate: 0.18, hsnCode: "84713010" }
];

function makeOrder(overrides = {}) {
  return {
    id: "P104-ORD-1",
    createdAt: "2026-12-10T09:00:00.000Z",
    customerName: "Asha Verma",
    customerEmail: "asha@example.com",
    customerPhone: "+919876543210",
    customer: { name: "Asha Verma", email: "asha@example.com", phone: "+919876543210" },
    items: [
      { productId: "p104-mobile", name: "ElectroMart Nova 5G Smartphone", quantity: 1, price: 20000 },
      { productId: "p104-laptop", name: "ElectroMart AirBook Pro 14 Laptop", quantity: 1, price: 60000 }
    ],
    shippingAddress: { addressLine: "MG Road", city: "Bengaluru", state: "Karnataka", pincode: "560001" },
    paymentMethod: "upi",
    paymentStatus: "paid",
    status: "processing",
    tax: 14400,
    total: 94400,
    ...overrides
  };
}

test("Phase 104 courier partners cover all five Pan-India carriers", () => {
  const partners = listCourierPartners();
  assert.deepEqual(
    partners.map((partner) => partner.name),
    ["Delhivery", "BlueDart", "Shiprocket", "DTDC", "Ecom Express"]
  );
  for (const partner of partners) {
    assert.ok(partner.id && partner.awbPrefix && partner.trackingUrl.includes("{awb}"));
  }
  assert.equal(findCourierPartner("blue dart").id, "bluedart");
  assert.equal(findCourierPartner("Ecom Express").id, "ecom-express");
  assert.equal(findCourierPartner("unknown-carrier"), null);
});

test("Phase 104 AWB generation and validation enforce carrier rules", () => {
  const generated = generateAwb("delhivery", []);
  assert.match(generated, /^DLV\d{12}$/);
  assert.equal(validateAwb(generated, "delhivery").ok, true);
  assert.equal(validateAwb("", "delhivery").ok, false);
  assert.equal(validateAwb("SHORT", "delhivery").ok, false);
  assert.equal(validateAwb("DLV-2026-0001", "delhivery").ok, true);
  assert.equal(validateAwb("BD261221123456", "bluedart").ok, true);
  assert.equal(validateAwb("BD261221123456", "delhivery").ok, false);
  assert.equal(validateAwb("123456789012", "dtdc").ok, true);
  assert.equal(validateAwb("has spaces!", "dtdc").ok, false);
  const unique = generateAwb("bluedart", [generated]);
  assert.match(unique, /^BD\d{12}$/);
  assert.match(generateManifestNumber(), /^MAN-\d{8}-\d{4}$/);
});

test("Phase 104 PIN inference resolves place of supply for all regions", () => {
  assert.equal(inferStateFromPincode("110001"), "Delhi");
  assert.equal(inferStateFromPincode("560025"), "Karnataka");
  assert.equal(inferStateFromPincode("400001"), "Maharashtra");
  assert.equal(inferStateFromPincode("700001"), "West Bengal");
  assert.equal(inferStateFromPincode("600001"), "Tamil Nadu");
  assert.equal(inferStateFromPincode("500001"), "Telangana");
  assert.equal(inferStateFromPincode("793001"), "Meghalaya");
  assert.equal(inferStateFromPincode("000000"), "");

  const pinOnlyOrder = makeOrder({ shippingAddress: { addressLine: "Indiranagar", pincode: "560038" } });
  assert.equal(resolvePlaceOfSupply(pinOnlyOrder), "Karnataka");
  const explicit = makeOrder({ shippingAddress: { state: "Maharashtra", pincode: "400001" } });
  assert.equal(resolvePlaceOfSupply(explicit), "Maharashtra");
});

test("Phase 104 dispatch lifecycle maps forward stages onto order statuses", () => {
  assert.deepEqual(
    ["confirmed", "packed", "manifested", "in_transit", "out_for_delivery", "delivered"].map(stageToOrderStatus),
    ["processing", "packed", "packed", "shipped", "out_for_delivery", "delivered"]
  );
  assert.equal(normalizeDispatchStage("In Transit"), "in_transit");
  assert.equal(resolveDispatchStage({ status: "shipped" }), "in_transit");
  assert.equal(resolveDispatchStage({ status: "processing" }), "confirmed");
  assert.equal(validateDispatchTransition("confirmed", "packed").ok, true);
  assert.equal(validateDispatchTransition("packed", "manifested").ok, true);
  assert.equal(validateDispatchTransition("in_transit", "packed").ok, false);
  assert.equal(validateDispatchTransition("cancelled", "packed").ok, false);
  assert.equal(validateDispatchTransition("packed", "cancelled").ok, false);
  assert.equal(stageRequiresAwb("manifested"), true);
  assert.equal(stageRequiresAwb("packed"), false);
});

test("Phase 104 invoice engine splits IGST vs CGST + SGST from warehouse and place of supply", () => {
  const interState = makeOrder();
  const igstInvoice = buildDispatchInvoice(interState, { products: PRODUCTS });
  assert.equal(igstInvoice.taxType, "IGST");
  assert.equal(igstInvoice.taxTypeLabel, "IGST");
  assert.equal(igstInvoice.isInterState, true);
  assert.equal(igstInvoice.igstTotal, 14400);
  assert.equal(igstInvoice.cgstTotal, 0);
  assert.equal(igstInvoice.sgstTotal, 0);
  assert.equal(igstInvoice.warehouseState, "Delhi");
  assert.equal(igstInvoice.placeOfSupply, "Karnataka");
  assert.equal(igstInvoice.sellerGstin, igstInvoice.seller.gstin);
  assert.match(igstInvoice.sellerGstin, /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/);
  assert.equal(igstInvoice.amountInWords, "Rupees Ninety Four Thousand Four Hundred Only");
  assert.equal(igstInvoice.hsnSummary.length, 2);
  assert.deepEqual(igstInvoice.hsnSummary.map((row) => row.hsnCode).sort(), ["84713010", "85171300"]);

  const intraInvoice = buildDispatchInvoice(makeOrder({
    shippingAddress: { addressLine: "Bandra", city: "Mumbai", state: "Maharashtra", pincode: "400050" }
  }), { products: PRODUCTS, warehouseState: "Maharashtra" });
  assert.equal(intraInvoice.taxType, "CGST_SGST");
  assert.equal(intraInvoice.isInterState, false);
  assert.equal(intraInvoice.cgstTotal, 7200);
  assert.equal(intraInvoice.sgstTotal, 7200);
  assert.equal(intraInvoice.igstTotal, 0);
  assert.equal(intraInvoice.warehouseState, "Maharashtra");
  assert.equal(intraInvoice.placeOfSupply, "Maharashtra");
});

test("Phase 104 invoice validates optional B2B GSTIN and renders printable HTML", () => {
  assert.equal(isValidGstin("27AAECE1234F1Z5"), true);
  assert.equal(isValidGstin("not-a-gstin"), false);
  const invoice = buildDispatchInvoice(makeOrder({
    buyerGstin: "27AAECE1234F1Z5",
    businessName: "Verma Electronics LLP"
  }), { products: PRODUCTS });
  assert.equal(invoice.invoiceType, "B2B");
  assert.equal(invoice.buyerGstin, "27AAECE1234F1Z5");
  assert.equal(invoice.buyer.gstinStatus, "valid");
  assert.equal(invoice.buyer.businessName, "Verma Electronics LLP");

  const invalidBuyer = buildDispatchInvoice(makeOrder({ buyerGstin: "BADGSTIN" }), { products: PRODUCTS });
  assert.equal(invalidBuyer.invoiceType, "B2C");
  assert.equal(invalidBuyer.buyerGstin, "URP");
  assert.equal(invalidBuyer.buyer.gstinStatus, "invalid");

  const html = renderInvoiceHtml(invoice);
  assert.match(html, /ElectroMart/);
  assert.match(html, /TAX INVOICE/);
  assert.match(html, /IGST/);
  assert.match(html, /85171300/);
  assert.match(html, /Rupees Ninety Four Thousand Four Hundred Only/);
  assert.match(html, /GSTIN:/);
  assert.match(html, /window\.print\(\)/);
  assert.doesNotMatch(html, /\b(amazon|flipkart|snapdeal|myntra|meesho)\b/i);
});

test("Phase 104 customer alert templates cover WhatsApp, SMS and Email in 11 languages", () => {
  const order = makeOrder({
    courierName: "Delhivery",
    trackingNumber: "DLV261221123456",
    estimatedDelivery: "2026-12-24T00:00:00.000Z"
  });
  assert.equal(INDIAN_LANGUAGES.length, 11);
  for (const language of INDIAN_LANGUAGES) {
    const templates = buildAlertTemplates(order, { language });
    assert.equal(templates.language, language);
    for (const channel of ["whatsapp", "sms", "email"]) {
      const payload = templates.channels[channel];
      assert.ok(payload.subject.trim().length > 0, `${language}.${channel} subject`);
      assert.ok(payload.text.includes("ElectroMart"), `${language}.${channel} brand`);
      assert.ok(payload.text.includes("P104-ORD-1"), `${language}.${channel} order id`);
      assert.ok(payload.text.includes("DLV261221123456"), `${language}.${channel} AWB`);
      assert.ok(payload.text.includes("Delhivery"), `${language}.${channel} courier`);
      assert.doesNotMatch(payload.text, /\b(amazon|flipkart|snapdeal|myntra|meesho)\b/i);
    }
    assert.equal(templates.channels.whatsapp.destination, "+919876543210");
    assert.equal(templates.channels.email.destination, "asha@example.com");
  }
  const fallback = buildAlertTemplates(order, { language: "xx" });
  assert.equal(fallback.language, "en");
});

test("Phase 104 dispatch order view and write-lock bypass contract", () => {
  const view = buildDispatchOrderView(makeOrder({ courierName: "Delhivery", trackingNumber: "DLV261221123456" }));
  assert.equal(view.dispatchStage, "confirmed");
  assert.equal(view.taxType, "IGST");
  assert.equal(view.warehouseState, "Delhi");
  assert.equal(view.placeOfSupply, "Karnataka");
  assert.equal(view.pincode, "560001");
  assert.equal(view.awb, "DLV261221123456");
  assert.equal(view.itemCount, 2);

  assert.equal(shouldBypassGlobalWriteLock("POST", "/api/admin/dispatch/orders/P104-ORD-1/assign"), true);
  assert.equal(shouldBypassGlobalWriteLock("POST", "/api/admin/dispatch/orders/P104-ORD-1/status"), true);
  assert.equal(shouldBypassGlobalWriteLock("POST", "/api/admin/dispatch/orders/P104-ORD-1/alerts/trigger"), true);
  assert.equal(shouldBypassGlobalWriteLock("POST", "/api/admin/dispatch/manifests"), true);
  assert.equal(shouldBypassGlobalWriteLock("GET", "/api/admin/dispatch/orders"), false);
});
