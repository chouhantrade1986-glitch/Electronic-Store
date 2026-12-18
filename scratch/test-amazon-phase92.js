const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const cartHtml = read("cart.html");
const checkoutHtml = read("checkout.html");
const cartJs = read("cart.js");
const checkoutJs = read("checkout.js");
const theme = read("amazon-theme.css");
const translationsSource = read("translations.js");

const progressFunction = cartJs.match(
  /const FREE_DELIVERY_THRESHOLD = 999;[\s\S]*?function calculateFreeDeliveryProgress\(subtotal\) \{[\s\S]*?\n\}/
);
assert.ok(progressFunction, "cart.js must expose free-delivery progress math for the ₹999 threshold");
const calculateFreeDeliveryProgress = new Function(
  `${progressFunction[0]}; return calculateFreeDeliveryProgress;`
)();
assert.deepEqual(
  JSON.parse(JSON.stringify(calculateFreeDeliveryProgress(0))),
  { threshold: 999, remaining: 999, percent: 0, qualifies: false },
  "an empty cart must show the full remaining amount"
);
assert.deepEqual(
  JSON.parse(JSON.stringify(calculateFreeDeliveryProgress(500))),
  { threshold: 999, remaining: 499, percent: 50, qualifies: false },
  "progress must be calculated against ₹999"
);
assert.deepEqual(
  JSON.parse(JSON.stringify(calculateFreeDeliveryProgress(999))),
  { threshold: 999, remaining: 0, percent: 100, qualifies: true },
  "a subtotal at the threshold must qualify"
);
assert.deepEqual(
  JSON.parse(JSON.stringify(calculateFreeDeliveryProgress(1200))),
  { threshold: 999, remaining: 0, percent: 100, qualifies: true },
  "progress must remain capped above the threshold"
);
const deliveryDateFunction = cartJs.match(
  /const CART_FAST_DELIVERY_PREFIXES = new Set\(([\s\S]*?)\);[\s\S]*?(function estimateCartDeliveryDate\(pincode, today = new Date\(\)\) \{[\s\S]*?\n\})/
);
assert.ok(deliveryDateFunction, "cart.js must estimate delivery dates from a valid saved pincode");
const estimateCartDeliveryDate = new Function(
  "CART_FAST_DELIVERY_PREFIXES",
  `${deliveryDateFunction[2]}; return estimateCartDeliveryDate;`
)(new Set(JSON.parse(deliveryDateFunction[1])));
assert.equal(estimateCartDeliveryDate("302029", new Date(2026, 0, 1)).days, 1, "Jaipur pincode should receive next-day delivery");
assert.equal(estimateCartDeliveryDate("123456", new Date(2026, 0, 1)).days, 2, "other valid pincodes should receive a 2–4 day estimate");
assert.equal(estimateCartDeliveryDate("012345", new Date(2026, 0, 1)), null, "invalid pincodes must not receive an estimate");
assert.match(cartHtml, /id="freeDeliveryBar"[^>]*hidden/, "the cart must retain its initially hidden progress bar");
assert.match(theme, /\.amz-fd-progress-fill[\s\S]*?transition:\s*width/, "the delivery progress fill must animate");
assert.match(theme, /\.amz-fd-text[\s\S]*?font-variant-numeric:\s*tabular-nums/, "the remaining delivery amount must use tabular numerals");

for (const [file, html] of [["cart.html", cartHtml], ["checkout.html", checkoutHtml]]) {
  assert.ok(html.includes('id="viewAvailableCouponsBtn"'), `${file} must offer the available coupon selector`);
  assert.ok(html.includes('id="availableCouponsDialog"'), `${file} must include the accessible coupon dialog`);
  assert.ok(html.includes('id="availableCouponsList"'), `${file} must provide a coupon-list target`);
  assert.match(html, /aria-labelledby="availableCouponsTitle"/, `${file} coupon dialog must have an accessible title`);
}
assert.match(cartJs, /\/coupons["'`]/, "cart.js must fetch the active public coupon list");
assert.match(checkoutJs, /\/coupons["'`]/, "checkout.js must fetch the active public coupon list");
assert.match(cartJs, /applyCouponBtn\.click\(\)/, "selecting a cart coupon must use the existing server-validated apply flow");
assert.match(checkoutJs, /applyCouponBtn\.click\(\)/, "selecting a checkout coupon must use the existing server-validated apply flow");
assert.match(cartJs, /coupon\.active === false/, "cart coupon choices must exclude inactive codes");
assert.match(checkoutJs, /coupon\.active === false/, "checkout coupon choices must exclude inactive codes");

const savedFunctions = cartJs.slice(
  cartJs.indexOf("function saveForLater(productId)"),
  cartJs.indexOf("function removeSavedItem(productId)")
);
assert.ok(cartJs.includes('localStorage.setItem(SAVED_STORAGE_KEY'), "saved items must persist in localStorage");
let cartMap = { "101": 2 };
let savedMap = {};
let unselectedMap = {};
const saveHelpers = new Function(
  "loadCartMap",
  "saveCartMap",
  "loadUnselectedMap",
  "saveUnselectedMap",
  "loadSavedMap",
  "saveSavedMap",
  "renderCart",
  `${savedFunctions}; return { saveForLater, moveToCart };`
)(
  () => cartMap,
  (value) => { cartMap = { ...value }; },
  () => unselectedMap,
  (value) => { unselectedMap = { ...value }; },
  () => savedMap,
  (value) => { savedMap = { ...value }; },
  () => {}
);
saveHelpers.saveForLater("101");
assert.deepEqual(cartMap, {}, "Save for Later must remove the selected item from the active cart");
assert.deepEqual(savedMap, { "101": 2 }, "Save for Later must preserve the item quantity");
saveHelpers.moveToCart("101");
assert.deepEqual(savedMap, {}, "Move to Cart must remove the item from the saved shelf");
assert.deepEqual(cartMap, { "101": 2 }, "Move to Cart must restore the saved quantity");

assert.match(cartJs, /electromart_delivery_pincode/, "cart delivery estimates must use the shared saved pincode");
assert.match(cartJs, /class="cart-item-delivery"/, "cart product cards must render delivery estimates");
assert.match(cartJs, /class="item-stock"[\s\S]*?stockLabel/, "cart product cards must render a stock-aware badge");
assert.match(cartHtml, /id="savedForLaterSection"[\s\S]*?id="savedItemsList"/, "the saved-items shelf must remain below the active cart");

const marker = "var PHASE92_CART_CONVERSION_I18N = ";
const start = translationsSource.indexOf(marker);
assert.notEqual(start, -1, "translations.js must define the Phase 92 locale dictionary");
const objectStart = translationsSource.indexOf("{", start);
let depth = 0;
let objectEnd = -1;
for (let index = objectStart; index < translationsSource.length; index += 1) {
  if (translationsSource[index] === "{") depth += 1;
  if (translationsSource[index] === "}") {
    depth -= 1;
    if (depth === 0) {
      objectEnd = index;
      break;
    }
  }
}
assert.ok(objectEnd > objectStart, "Phase 92 locale dictionary must be complete");
const dictionary = new Function(`return (${translationsSource.slice(objectStart, objectEnd + 1)});`)();
const locales = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const keys = [
  "p92_view_coupons",
  "p92_available_coupons",
  "p92_coupon_empty",
  "p92_coupon_load_error",
  "p92_coupon_loading",
  "p92_coupon_apply",
  "p92_coupon_minimum",
  "p92_in_stock",
  "p92_out_of_stock",
  "p92_delivery_estimate",
  "p92_delivery_estimate_at_checkout",
  "p92_close_dialog"
];
for (const locale of locales) {
  assert.ok(dictionary[locale], `Phase 92 translations must include ${locale}`);
  for (const key of keys) {
    assert.equal(typeof dictionary[locale][key], "string", `${locale} must define ${key}`);
    assert.ok(dictionary[locale][key].trim(), `${locale}.${key} must not be empty`);
  }
  assert.ok(dictionary[locale].p92_coupon_minimum.includes("{amount}"), `${locale} coupon minimum copy must include the amount placeholder`);
  assert.ok(dictionary[locale].p92_delivery_estimate.includes("{date}"), `${locale} delivery copy must include the date placeholder`);
}

console.log("Phase 92 cart and checkout conversion contract passed.");
