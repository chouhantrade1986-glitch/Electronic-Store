/* ==========================================================================
   ElectroMart - Phase 133B Checkout/B2B UX & Accessibility (frontend contract)
   --------------------------------------------------------------------------
   Verifies the customer-facing half of Phase 133B:
     1. Checkout exposes B2B business invoice fields (company, GSTIN, PO,
        billing address, bulk invoice request, credit terms) with labels,
        validation hooks and 11-language `p133b_*` copy.
     2. Online payment failure shows a retry/resume panel without dropping the
        pending order context; retry uses the same idempotent order.
     3. COD vs online payment and OTP delivery notices are rendered.
     4. Cart and checkout render a unified INR breakdown (product value,
        coupon, loyalty, coins, exchange, protection plan, shipping,
        CGST/SGST/IGST, grand total).
     5. Invoice renders corporate buyer/PO/credit terms and uses frozen
        snapshot fields; all three pages support RTL, keyboard focus and
        mobile layouts.
   ========================================================================== */
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const checkoutHtml = read("checkout.html");
const checkoutJs = read("checkout.js");
const checkoutCss = read("checkout.css");
const cartHtml = read("cart.html");
const cartJs = read("cart.js");
const cartCss = read("cart.css");
const invoiceHtml = read("invoice.html");
const invoiceJs = read("invoice.js");
const invoiceCss = read("invoice.css");

console.log("=== Phase 133B Checkout/B2B UX & Accessibility ===");

// 1. B2B checkout fields and labels
[
  'id="b2bBusinessSection"',
  'id="b2bCompanyName"',
  'id="b2bGstin"',
  'id="b2bGstinError"',
  'id="b2bPoNumber"',
  'id="b2bBillingAddress"',
  'id="b2bRequestBulkInvoice"',
  'id="b2bCreditTermsRequest"',
  'id="b2bCreditTermDays"',
  'id="b2bCreditIndicator"'
].forEach((needle) => {
  assert.ok(checkoutHtml.includes(needle), `checkout.html must include ${needle}`);
});
assert.match(checkoutHtml, /<label[^>]*for="b2bCompanyName"/, "B2B company field must have an explicit label");
assert.match(checkoutHtml, /<label[^>]*for="b2bGstin"/, "B2B GSTIN field must have an explicit label");
assert.match(checkoutHtml, /<label[^>]*for="b2bPoNumber"/, "B2B PO number field must have an explicit label");
assert.match(checkoutHtml, /<label[^>]*for="b2bBillingAddress"/, "B2B billing address field must have an explicit label");
assert.match(checkoutHtml, /id="b2bGstin"[^>]*aria-describedby="b2bGstinError b2bBusinessNote"/, "B2B GSTIN input must reference its error and help text");
assert.match(checkoutHtml, /id="b2bGstinError"[^>]*role="alert"[^>]*aria-live="polite"/, "B2B GSTIN error must be announced");
assert.ok(checkoutHtml.includes('data-i18n="p133b_business_invoice_title"'), "checkout.html must use 11-language business invoice title");
assert.ok(checkoutHtml.includes('data-i18n="p133b_gstin"'));
assert.ok(checkoutHtml.includes('data-i18n="p133b_po_number"'));
assert.ok(checkoutHtml.includes('data-i18n="p133b_credit_terms_request"'));
assert.ok(checkoutHtml.includes('data-i18n="p133b_bulk_invoice_request"'));

// 2. Payment retry / resume and notices
[
  'id="paymentRetryPanel"',
  'id="paymentRetryTitle"',
  'id="paymentRetryMessage"',
  'id="paymentRetryBtn"',
  'id="paymentResumeBtn"',
  'id="paymentMethodNotice"',
  'id="otpDeliveryNotice"'
].forEach((needle) => {
  assert.ok(checkoutHtml.includes(needle), `checkout.html must include ${needle}`);
});
assert.match(checkoutHtml, /id="paymentRetryPanel"[^>]*role="status"[^>]*aria-live="assertive"/, "payment retry panel must be a live region");
assert.match(checkoutHtml, /id="paymentRetryPanel"[^>]*hidden/, "payment retry panel starts hidden");
assert.ok(checkoutHtml.includes('data-i18n="p133b_payment_retry_title"'));
assert.ok(checkoutHtml.includes('data-i18n="p133b_payment_retry_button"'));
assert.ok(checkoutHtml.includes('data-i18n="p133b_payment_resume_button"'));
assert.ok(checkoutJs.includes("function buildPaymentResumeState") || checkoutJs.includes("paymentResume") || checkoutJs.includes("buildClientPaymentResumeState"), "checkout.js must model payment resume state");
assert.ok(checkoutJs.includes("function collectCorporateDetails"), "checkout.js must collect B2B corporate details");
assert.ok(checkoutJs.includes("function validateCorporateDetails"), "checkout.js must validate B2B details before order placement");
assert.ok(checkoutJs.includes("/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/"), "checkout.js must validate the 15-character GSTIN format");
assert.ok(checkoutJs.includes("corporateDetails"), "checkout.js must send corporateDetails in the order payload");
assert.ok(checkoutJs.includes("p133b_cod_notice"), "checkout.js must show the COD notice");
assert.ok(checkoutJs.includes("p133b_online_notice"), "checkout.js must show the online payment notice");
assert.ok(checkoutJs.includes("p133b_otp_delivery_notice"), "checkout.js must show the OTP delivery notice");
assert.ok(checkoutJs.includes("function showPaymentRetryPanel"), "checkout.js must render the payment retry panel");
assert.ok(checkoutJs.includes("function persistPendingGatewayOrderContext"), "checkout.js must persist pending gateway order context for resume");
assert.ok(checkoutJs.includes("function restorePendingGatewayOrderContext"), "checkout.js must restore pending gateway order context after reload");
assert.ok(checkoutJs.includes("function retryPendingOnlinePayment"), "checkout.js must offer a retry handler");
assert.ok(checkoutJs.includes("p133b_payment_retry_message"), "checkout.js must explain the retry state");
// On gateway failure the pending order context must stay available for retry/resume.
assert.equal(/else if \(checkoutOutcome\.failed\) \{[\s\S]{0,700}?pendingGatewayOrderContext = null;/.test(checkoutJs), false, "gateway failure must not drop the pending order context");
assert.ok(checkoutJs.includes("clearPendingGatewayOrderContext"), "successful checkout must clear the persisted pending context");

// 3. Unified INR breakdown rows across cart/checkout/invoice
[
  'id="checkoutProductValue"',
  'id="checkoutProtectionPlanRow"',
  'id="checkoutCgstRow"',
  'id="checkoutSgstRow"',
  'id="checkoutIgstRow"'
].forEach((needle) => {
  assert.ok(checkoutHtml.includes(needle), `checkout.html must include unified summary element ${needle}`);
});
[
  'id="cartProtectionPlanRow"',
  'id="cartCgstRow"',
  'id="cartSgstRow"',
  'id="cartIgstRow"',
  'id="cartLoyaltyDiscountRow"',
  'id="cartCoinsDiscountRow"'
].forEach((needle) => {
  assert.ok(cartHtml.includes(needle), `cart.html must include unified summary element ${needle}`);
});
[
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
  "p133b_grand_total"
].forEach((key) => {
  assert.ok(checkoutHtml.includes(`data-i18n="${key}"`), `checkout.html must label ${key}`);
});
[
  "p133b_product_value",
  "p133b_protection_plan",
  "p133b_cgst",
  "p133b_sgst",
  "p133b_igst",
  "p133b_grand_total"
].forEach((key) => {
  assert.ok(cartHtml.includes(`data-i18n="${key}"`), `cart.html must label ${key}`);
});
assert.ok(checkoutJs.includes("protectionPlanTotal"), "checkout pricing breakdown must expose protection plan total");
assert.ok(checkoutJs.includes("cgst:") && checkoutJs.includes("sgst:") && checkoutJs.includes("igst:"), "checkout pricing breakdown must expose CGST/SGST/IGST split");
assert.ok(cartJs.includes("protectionPlanTotal"), "cart pricing breakdown must expose protection plan total");
assert.ok(cartJs.includes("cgst:") && cartJs.includes("sgst:") && cartJs.includes("igst:"), "cart pricing breakdown must expose CGST/SGST/IGST split");
assert.ok(checkoutJs.includes("checkoutCgstValue") && checkoutJs.includes("checkoutSgstValue") && checkoutJs.includes("checkoutIgstValue"), "checkout.js must render CGST/SGST/IGST values");
assert.ok(cartJs.includes("cartCgstValue") && cartJs.includes("cartSgstValue") && cartJs.includes("cartIgstValue"), "cart.js must render CGST/SGST/IGST values");

// 4. Invoice B2B polish
[
  'id="buyerCompanyName"',
  'id="purchaseOrderRow"',
  'id="purchaseOrderValue"',
  'id="creditTermsRow"',
  'id="creditTermsValue"',
  'id="paymentTermsLine"'
].forEach((needle) => {
  assert.ok(invoiceHtml.includes(needle), `invoice.html must include ${needle}`);
});
assert.match(invoiceHtml, /id="invoiceMessage"[^>]*role="status"[^>]*aria-live="polite"/, "invoice message must be a polite live region");
assert.ok(invoiceJs.includes("purchaseOrderNumber"), "invoice.js must render the order PO number");
assert.ok(invoiceJs.includes("creditTerms"), "invoice.js must render the corporate credit-terms indicator");
assert.ok(invoiceJs.includes("buyer.companyName") || invoiceJs.includes("corporateDetails.companyName"), "invoice.js must render the corporate buyer name");
assert.ok(invoiceJs.includes("p133b_purchase_order"), "invoice.js must label PO with 11-language key");
assert.ok(invoiceJs.includes("p133b_payment_terms"), "invoice.js must label payment terms with 11-language key");
assert.ok(invoiceJs.includes("grandTotal") && invoiceJs.includes("taxableValue"), "invoice.js must keep frozen snapshot breakdown fields");

// 5. Mobile, RTL and accessibility polish
[checkoutCss, cartCss, invoiceCss].forEach((css, index) => {
  const file = ["checkout.css", "cart.css", "invoice.css"][index];
  assert.ok(/@media\s*\(max-width:[^)]*\)/.test(css), `${file} must keep responsive mobile breakpoints`);
  assert.ok(css.includes("[dir=\"rtl\"]"), `${file} must style Urdu RTL layouts`);
  assert.ok(css.includes(":focus-visible"), `${file} must provide visible keyboard focus styles`);
});
assert.ok(checkoutCss.includes(".b2b-checkout-section"), "checkout.css must style the B2B section");
assert.ok(checkoutCss.includes(".payment-retry-panel"), "checkout.css must style the payment retry panel");
assert.ok(checkoutCss.includes("min-height: 44px"), "checkout.css must keep 44px touch targets on mobile");
assert.ok(checkoutCss.includes("@media (prefers-reduced-motion: reduce)"), "checkout.css must respect reduced motion");
[
  "i18n-direction-bootstrap.js",
  'name="viewport"'
].forEach((needle) => {
  assert.ok(checkoutHtml.includes(needle), `checkout.html must keep ${needle}`);
  assert.ok(cartHtml.includes(needle), `cart.html must keep ${needle}`);
  assert.ok(invoiceHtml.includes(needle), `invoice.html must keep ${needle}`);
});
// No new third-party marketplace branding in the Phase 133B additions.
const addedCheckout = checkoutHtml.slice(checkoutHtml.indexOf('id="b2bBusinessSection"'));
assert.equal(/Amazon/i.test(addedCheckout), false, "Phase 133B checkout markup must stay pure ElectroMart branding");

console.log("[PASS] Phase 133B checkout/B2B/accessibility frontend contract verified.");
