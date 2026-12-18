const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const orders = read("orders.js");
const ordersHtml = read("orders.html");
const ordersCss = read("orders.css");
const invoice = read("invoice.js");
const invoiceHtml = read("invoice.html");
const translations = read("translations.js");

const stepsMatch = orders.match(/const P94_ORDER_STEPS = (\[[\s\S]*?\n\]);/);
assert.ok(stepsMatch, "orders.js must define the five customer order-tracking steps");
const steps = new Function(`return (${stepsMatch[1]});`)();
assert.deepEqual(steps.map((step) => step.label), [
  "Ordered",
  "Packed",
  "Shipped",
  "Out for delivery",
  "Delivered"
]);

const shipmentStateSource = orders.match(/function getP94ShipmentState\(order\) \{[\s\S]*?\n\}/);
assert.ok(shipmentStateSource, "orders.js must map the current order state to the five-step timeline");
const getP94ShipmentState = new Function(
  "P94_ORDER_STEPS",
  "normalizeShipmentStatusKey",
  `return (${shipmentStateSource[0]});`
)(steps, (value) => {
  const aliases = { processing: "processing", ordered: "processing", packed: "packed", shipped: "shipped", out_for_delivery: "out_for_delivery", delivered: "delivered", cancelled: "cancelled" };
  return aliases[String(value || "").toLowerCase()] || "";
});
assert.equal(getP94ShipmentState({ status: "processing" }).activeIndex, 0);
assert.equal(getP94ShipmentState({ status: "packed" }).activeIndex, 1);
assert.equal(getP94ShipmentState({ status: "shipped" }).activeIndex, 2);
assert.equal(getP94ShipmentState({ status: "out_for_delivery" }).activeIndex, 3);
assert.equal(getP94ShipmentState({ status: "delivered" }).activeIndex, 4);
assert.equal(getP94ShipmentState({ status: "cancelled" }).cancelled, true);
assert.equal(getP94ShipmentState({ status: "delivered", afterSalesCases: [{ type: "return", status: "requested" }] }).returned, true);
assert.match(orders, /renderP94ShipmentStepper\(order, \{ compact: true \}\)/, "each order card must show the visible stepper");
assert.match(orders, /renderP94ShipmentStepper\(order\)/, "order details must include the same five-step tracker");
assert.match(orders, /ElectroMart Logistics/);
assert.match(orders, /p94_tracking_number/);
assert.match(ordersCss, /\.p94-order-stepper/);
assert.match(ordersCss, /@media \(max-width: 640px\)[\s\S]*?p94-order-stepper/);

assert.match(invoiceHtml, /id="printBtn"/);
assert.match(invoiceHtml, /id="invoiceItems"/);
assert.match(invoiceHtml, /id="buyerGstin"/);
assert.match(invoiceHtml, /id="cgstValue"/);
assert.match(invoiceHtml, /id="sgstValue"/);
assert.match(invoiceHtml, /id="igstValue"/);
const taxSplitSource = invoice.match(/function calculateInvoiceTaxSplit\(taxAmount, sameState\) \{[\s\S]*?\n\}/);
assert.ok(taxSplitSource, "invoice.js must use a testable place-of-supply tax splitter");
const calculateInvoiceTaxSplit = new Function(`return (${taxSplitSource[0]});`)();
assert.deepEqual(calculateInvoiceTaxSplit(180, true), { cgstAmount: 90, sgstAmount: 90, igstAmount: 0 });
assert.deepEqual(calculateInvoiceTaxSplit(180, false), { cgstAmount: 0, sgstAmount: 0, igstAmount: 180 });
assert.match(invoice, /calculateInvoiceTaxSplit\(itemTax, sameState\)/);
assert.match(orders, /invoice\.html\?orderId=\$\{encodeURIComponent\(order\.id\)\}&print=1/);
assert.match(ordersHtml, /id="modalDownloadInvoiceLink"/);

assert.match(orders, /class="p94-return-open"/, "eligible delivered orders must expose the return wizard trigger");
assert.match(orders, /<dialog[^>]*class="p94-return-dialog"/, "return/replacement must use an accessible modal dialog");
assert.match(orders, /name="type"[\s\S]*value="exchange"[\s\S]*value="return"/);
assert.match(orders, /value="defective"[\s\S]*value="damaged"[\s\S]*value="wrong_item"[\s\S]*value="not_as_described"/);
assert.match(orders, /name="note"[^>]*|<textarea[^>]*name="note"/);
assert.match(orders, /showModal\(\)/);
assert.match(orders, /\/return\/otp/);
assert.match(orders, /\/after-sales/);
assert.match(orders, /canRequestAfterSales && isDelivered/);
assert.match(orders, /p94-return-close/);
assert.match(orders, /function refreshOrderTranslations\(\)[\s\S]*?applyFullPageTranslation/);
assert.match(orders, /refreshOrderTranslations\(\);\s*if \(typeof dialog\.showModal === "function"\)/);
assert.match(orders, /originalSubmitLabel/);

const dictionaryMarker = "var PHASE94_ORDER_EXPERIENCE_I18N = ";
const dictionaryStart = translations.indexOf(dictionaryMarker);
assert.notEqual(dictionaryStart, -1, "translations.js must define the Phase 94 locale dictionary");
const objectStart = translations.indexOf("{", dictionaryStart);
let depth = 0;
let objectEnd = -1;
for (let index = objectStart; index < translations.length; index += 1) {
  if (translations[index] === "{") depth += 1;
  if (translations[index] === "}") {
    depth -= 1;
    if (depth === 0) {
      objectEnd = index;
      break;
    }
  }
}
assert.ok(objectEnd > objectStart, "Phase 94 translation dictionary must be complete");
const localeDictionary = new Function(`return (${translations.slice(objectStart, objectEnd + 1)});`)();
const locales = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const keys = [
  "p94_order_tracking",
  "p94_step_ordered",
  "p94_step_packed",
  "p94_step_shipped",
  "p94_step_out_for_delivery",
  "p94_step_delivered",
  "p94_status_cancelled",
  "p94_status_returned",
  "p94_tracking_number",
  "p94_courier",
  "p94_estimated_delivery",
  "p94_return_action",
  "p94_return_title",
  "p94_return_window",
  "p94_request_type",
  "p94_replacement",
  "p94_refund_return",
  "p94_reason",
  "p94_reason_defective",
  "p94_reason_damaged",
  "p94_reason_wrong_item",
  "p94_reason_performance",
  "p94_comment",
  "p94_serial_number",
  "p94_seal_intact",
  "p94_return_declaration",
  "p94_submit_request",
  "p94_close",
  "p94_invoice_action",
  "p94_print_save_pdf"
];
for (const locale of locales) {
  assert.ok(localeDictionary[locale], `Phase 94 translations must include ${locale}`);
  for (const key of keys) {
    assert.equal(typeof localeDictionary[locale][key], "string", `${locale} must define ${key}`);
    assert.ok(localeDictionary[locale][key].trim(), `${locale}.${key} must not be blank`);
  }
}

console.log("Phase 94 order tracking, GST invoice, and return wizard contract passed.");
