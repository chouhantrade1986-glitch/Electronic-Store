/* ==========================================================================
   Phase 81 - GST tax invoice + live shipment tracking (frontend contract)
   --------------------------------------------------------------------------
   Verifies that the printable GST invoice and the customer tracking timeline
   are wired end to end without a browser:

     1. invoice.html exposes a Download / Print GST Invoice button and the
        printable seller / HSN / CGST-SGST-IGST table.
     2. invoice.css strips chrome (nav, header, footer, action bar) in print.
     3. invoice.js honours ?print=1, uses real courier data and category HSN.
     4. orders.js renders the five-step shipment progress bar, courier details
        and tracking events, and links to the print-ready invoice.
     5. Seller Central can update Confirmed -> Packed -> Shipped -> Out for
        delivery -> Delivered with courier, AWB and expected delivery date.
     6. All 11 Indian language dictionaries ship the new labels.
     7. No third-party marketplace branding leaks into customer-visible text.
   ========================================================================== */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const projectDir = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(projectDir, file), 'utf8');

console.log('==================================================');
console.log('Phase 81 - GST Invoice & Shipment Tracking Contract');
console.log('==================================================');

const invoiceHtml = read('invoice.html');
const invoiceCss = read('invoice.css');
const invoiceJs = read('invoice.js');
const ordersHtml = read('orders.html');
const ordersJs = read('orders.js');
const ordersCss = read('orders.css');
const adminHtml = read('admin-orders.html');
const adminJs = read('admin-orders.js');
const trackingJs = read('tracking.js');
const translationsCode = read('translations.js');

/* --------------------------------------------------------------------------
   1. Printable GST invoice markup
   -------------------------------------------------------------------------- */
assert(invoiceHtml.includes('id="printBtn"'), 'invoice.html must keep the printBtn control');
assert(
  /id="printBtn"[^>]*data-i18n="p81_print_invoice"/.test(invoiceHtml),
  'invoice.html print button must be wired to p81_print_invoice'
);
assert(
  invoiceHtml.includes('Download / Print GST Invoice'),
  'invoice.html must label the button "Download / Print GST Invoice"'
);
assert(invoiceHtml.includes('GSTIN/UIN:'), 'invoice.html must show GSTIN/UIN fields');
assert(invoiceHtml.includes('id="sellerGstin"'), 'invoice.html must render the seller GSTIN');
assert(invoiceHtml.includes('id="placeOfSupply"'), 'invoice.html must render the place of supply');
assert(invoiceHtml.includes('<th>HSN/SAC</th>'), 'invoice.html must include the HSN/SAC column');
assert(invoiceHtml.includes('<th>CGST Amt</th>'), 'invoice.html must include CGST amounts');
assert(invoiceHtml.includes('<th>SGST Amt</th>'), 'invoice.html must include SGST amounts');
assert(invoiceHtml.includes('<th>IGST Amt</th>'), 'invoice.html must include IGST amounts');
assert(invoiceHtml.includes('id="amountWords"'), 'invoice.html must print the amount in words');
assert(invoiceHtml.includes('id="trackingRefValue"'), 'invoice.html must print the courier tracking reference');
assert(
  /ElectroMart Retail Pvt\. Ltd\./.test(invoiceHtml),
  'invoice.html seller of record must be ElectroMart Retail Pvt. Ltd.'
);
console.log('  [PASS] invoice.html ships a full GST invoice layout with a print button.');

/* --------------------------------------------------------------------------
   2. Print stylesheet hides storefront chrome
   -------------------------------------------------------------------------- */
assert(invoiceCss.includes('@media print'), 'invoice.css must define print rules');
assert(/@page\s*\{[^}]*A4/i.test(invoiceCss), 'invoice.css must target an A4 page');
assert(/\.no-print[\s\S]*?display:\s*none\s*!important/i.test(invoiceCss), 'print CSS must hide .no-print chrome');
assert(/@media print[\s\S]*?footer[\s\S]*?display:\s*none/i.test(invoiceCss), 'print CSS must hide the footer');
assert(/@media print[\s\S]*?header[\s\S]*?display:\s*none/i.test(invoiceCss), 'print CSS must hide the header');
console.log('  [PASS] invoice.css hides navigation, header and footer for A4 printing.');

/* --------------------------------------------------------------------------
   3. invoice.js print mode, courier data and category HSN
   -------------------------------------------------------------------------- */
assert(invoiceJs.includes('window.print()'), 'invoice.js must call window.print()');
assert(invoiceJs.includes('print=1'), 'invoice.js must document the ?print=1 deep link');
assert(invoiceJs.includes('wantsPrintMode'), 'invoice.js must expose print-mode detection');
assert(invoiceJs.includes('courierName'), 'invoice.js must read courierName from the order');
assert(invoiceJs.includes('trackingNumber'), 'invoice.js must read trackingNumber from the order');
assert(invoiceJs.includes('estimatedDelivery'), 'invoice.js must read estimatedDelivery from the order');
assert(invoiceJs.includes('"8517"'), 'invoice.js must map mobiles to HSN 8517');
assert(invoiceJs.includes('"8471"'), 'invoice.js must map computing devices to HSN 8471');
assert(invoiceJs.includes('84713010'), 'invoice.js must retain the legacy laptop HSN fallback');
assert(invoiceJs.includes('SELLER_INFO'), 'invoice.js must keep the ElectroMart seller block');
assert(invoiceJs.includes('07ABCDE1234F1Z5'), 'invoice.js must use the ElectroMart GSTIN');
console.log('  [PASS] invoice.js prints on demand with real courier and GST data.');

/* --------------------------------------------------------------------------
   4. Customer order tracking timeline
   -------------------------------------------------------------------------- */
assert(ordersJs.includes('P81_SHIPMENT_STEPS'), 'orders.js must declare the five-step shipment chain');
['processing', 'packed', 'shipped', 'out_for_delivery', 'delivered'].forEach((status) => {
  assert(
    new RegExp(`key:\\s*"${status}"`).test(ordersJs),
    `orders.js shipment chain must include ${status}`
  );
});
assert(ordersJs.includes('p81-shipment-progress'), 'orders.js must render the p81 shipment panel');
assert(ordersJs.includes('p81-progress-fill'), 'orders.js must render a progress bar fill');
assert(ordersJs.includes('p81-progress-step'), 'orders.js must render step nodes');
assert(ordersJs.includes('p81-courier-grid'), 'orders.js must render courier details');
assert(ordersJs.includes('trackingEvents'), 'orders.js must render tracking events');
assert(ordersJs.includes('courierName'), 'orders.js must surface the courier name');
assert(ordersJs.includes('trackingNumber'), 'orders.js must surface the AWB number');
assert(ordersJs.includes('estimatedDelivery'), 'orders.js must surface the expected delivery date');
assert(
  ordersJs.includes('invoice.html?orderId=') && ordersJs.includes('print=1'),
  'orders.js must link to the print-ready GST invoice'
);
assert(ordersJs.includes('p81-invoice-print'), 'orders.js must bind the invoice print button');
assert(ordersCss.includes('.p81-progress-track'), 'orders.css must style the progress track');
assert(ordersCss.includes('.p81-progress-step'), 'orders.css must style the step nodes');
assert(ordersCss.includes('.p81-courier-grid'), 'orders.css must style the courier grid');
console.log('  [PASS] orders page renders the live shipment progress bar and courier details.');

/* --------------------------------------------------------------------------
   5. Seller Central shipment editor
   -------------------------------------------------------------------------- */
assert(/value="processing"/.test(adminHtml), 'admin-orders.html must offer Confirmed');
assert(/value="packed"/.test(adminHtml), 'admin-orders.html must offer Packed');
assert(/value="shipped"/.test(adminHtml), 'admin-orders.html must offer Shipped');
assert(/value="out_for_delivery"/.test(adminHtml), 'admin-orders.html must offer Out for Delivery');
assert(/value="delivered"/.test(adminHtml), 'admin-orders.html must offer Delivered');
assert(adminHtml.includes('id="modalOrderEta"'), 'admin-orders.html must capture the expected delivery date');
assert(adminHtml.includes('id="modalOrderNote"'), 'admin-orders.html must capture a shipment note');
assert(adminHtml.includes('id="adminPrintInvoiceLink"'), 'admin-orders.html must link the printable invoice');
assert(adminJs.includes('/shipment'), 'admin-orders.js must call the shipment API');
assert(adminJs.includes('estimatedDelivery'), 'admin-orders.js must persist the expected delivery date');
assert(adminJs.includes('trackingEvents'), 'admin-orders.js must append tracking events');
assert(adminJs.includes('applyLocalShipmentUpdate'), 'admin-orders.js must keep an offline fallback');
assert(adminJs.includes('07ABCDE1234F1Z5'), 'admin-orders.js invoice preview must use the ElectroMart GSTIN');
assert(adminJs.includes('adminHsnForItem'), 'admin-orders.js invoice preview must resolve HSN codes');
console.log('  [PASS] Seller Central drives the full shipment chain with courier and ETA.');

/* --------------------------------------------------------------------------
   6. Shared tracking page honours real courier data
   -------------------------------------------------------------------------- */
assert(trackingJs.includes('order.courierName'), 'tracking.js must read courierName');
assert(trackingJs.includes('order.trackingNumber'), 'tracking.js must read trackingNumber');
assert(trackingJs.includes('trackingEvents'), 'tracking.js must render real tracking events');
console.log('  [PASS] tracking.html renders backend courier data and scan history.');

/* --------------------------------------------------------------------------
   7. i18n: 11 Indian languages
   -------------------------------------------------------------------------- */
const marker = 'var PHASE81_INVOICE_TRACKING_I18N = ';
const startIndex = translationsCode.indexOf(marker);
assert(startIndex !== -1, 'translations.js must declare PHASE81_INVOICE_TRACKING_I18N');
const objectStart = translationsCode.indexOf('{', startIndex);
let depth = 0;
let objectEnd = -1;
for (let index = objectStart; index < translationsCode.length; index += 1) {
  const char = translationsCode[index];
  if (char === '{') depth += 1;
  if (char === '}') {
    depth -= 1;
    if (depth === 0) {
      objectEnd = index;
      break;
    }
  }
}
assert(objectEnd > objectStart, 'PHASE81_INVOICE_TRACKING_I18N must be a complete object literal');

// eslint-disable-next-line no-new-func
const dictionary = new Function(`return (${translationsCode.slice(objectStart, objectEnd + 1)});`)();

const languages = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const requiredKeys = [
  'p81_print_invoice',
  'p81_duplicate_copy',
  'p81_back_to_orders',
  'p81_shipment_progress',
  'p81_step_confirmed',
  'p81_step_packed',
  'p81_step_shipped',
  'p81_step_out_for_delivery',
  'p81_step_delivered',
  'p81_step_cancelled',
  'p81_courier',
  'p81_tracking_number',
  'p81_estimated_delivery',
  'p81_invoice_title',
  'p81_seller_gstin',
  'p81_place_of_supply',
  'p81_hsn',
  'p81_cgst',
  'p81_sgst',
  'p81_igst'
];

languages.forEach((lang) => {
  assert(dictionary[lang], `Phase 81 dictionary must include "${lang}"`);
  requiredKeys.forEach((key) => {
    assert(
      typeof dictionary[lang][key] === 'string' && dictionary[lang][key].trim().length > 0,
      `Phase 81 "${lang}" dictionary must define ${key}`
    );
  });
});
console.log(`  [PASS] All ${languages.length} Indian languages ship every Phase 81 label.`);

/* --------------------------------------------------------------------------
   8. Brand safety on the new customer-visible strings
   -------------------------------------------------------------------------- */
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho)\b/i;
const newStrings = [];
languages.forEach((lang) => {
  Object.keys(dictionary[lang] || {}).forEach((key) => {
    newStrings.push(`${lang}:${key}:${dictionary[lang][key]}`);
  });
});
const violations = newStrings.filter((entry) => FORBIDDEN_BRAND.test(entry));
assert.strictEqual(
  violations.length,
  0,
  `Phase 81 strings must stay 100% ElectroMart branded: ${violations.join(', ')}`
);

const invoiceVisibleText = invoiceHtml
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<script[\s\S]*?<\/script>/gi, '')
  .match(/>([^<]+)</g) || [];
const invoiceBrandViolations = invoiceVisibleText
  .map((entry) => entry.slice(1, -1).trim())
  .filter((text) => text && FORBIDDEN_BRAND.test(text));
assert.strictEqual(
  invoiceBrandViolations.length,
  0,
  `invoice.html must not expose third-party marketplace branding: ${invoiceBrandViolations.join(', ')}`
);
console.log('  [PASS] Phase 81 customer-visible copy is 100% ElectroMart branded.');

console.log('\n✅ Phase 81 GST invoice & shipment tracking contract passed.\n');
