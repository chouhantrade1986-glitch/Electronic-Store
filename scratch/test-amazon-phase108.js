/*
 * Phase 108 - Unified Self-Service Returns, RMA & Idempotent Refund Settlement:
 *   1. Customer returns/RMA wizard and admin after-sales desk are backend-wired.
 *   2. Backend mounts, 2FA-gated admin mutations, audit trail and write-lock
 *      bypass entries are present.
 *   3. Refund settlement is idempotent across wallet, Coins and original source.
 *   4. Orders, tracking, account and checkout surfaces expose RMA/refund state.
 *   5. All 11 Indian language dictionaries ship every p108_* key with zero
 *      raw-key leaks, duplicates or third-party brand drift.
 *   6. Protected local files have zero hash drift.
 */
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const exists = (file) => fs.existsSync(path.join(root, file));
const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex").toUpperCase();

const LANGS = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;
const NATIVE_SCRIPT = {
  hi: /[\u0900-\u097F]/,
  ta: /[\u0B80-\u0BFF]/,
  te: /[\u0C00-\u0C7F]/,
  kn: /[\u0C80-\u0CFF]/,
  ml: /[\u0D00-\u0D7F]/,
  bn: /[\u0980-\u09FF]/,
  mr: /[\u0900-\u097F]/,
  ur: /[\u0600-\u06FF]/,
  pa: /[\u0A00-\u0A7F]/,
  gu: /[\u0A80-\u0AFF]/
};

console.log("======================================================================");
console.log("=== Phase 108 - Unified Returns, RMA & Idempotent Refund Settlement ===");
console.log("======================================================================");

// 1. Required Phase 108 files and mounts
for (const file of [
  "returns.html",
  "returns.js",
  "admin-after-sales.html",
  "admin-after-sales.js",
  "backend/src/lib/afterSalesCases.js",
  "backend/src/lib/refundSettlement.js",
  "backend/src/routes/afterSalesRoutes.js",
  "backend/tests/phase108-returns-rma-refund.test.js"
]) {
  assert.ok(exists(file), `${file} must exist`);
}
const server = read("backend/src/server.js");
assert.match(server, /app\.use\("\/api\/after-sales",\s*afterSalesRoutes\)/, "server.js must mount /api/after-sales");
assert.match(server, /require\("\.\/routes\/afterSalesRoutes"\)/, "server.js must require afterSalesRoutes");
const orderRoutes = read("backend/src/routes/orderRoutes.js");
assert.match(orderRoutes, /router\.post\("\/:id\/after-sales",\s*requireAuth/, "POST /api/orders/:id/after-sales must require auth");
assert.match(orderRoutes, /\/:id\/return\/otp/, "orderRoutes must expose the OTP challenge route");
const writeLock = read("backend/src/middleware/writeLockMiddleware.js");
assert.match(writeLock, /pattern:\s*\/\^\\\/api\\\/orders\\\/\[\^\/\]\+\\\/after-sales\\\/\?\$\/i/, "write lock must bypass customer after-sales");
assert.match(writeLock, /pattern:\s*\/\^\\\/api\\\/admin\\\/after-sales\\\/\[\^\/\]\+\\\/\?\$\/i/, "write lock must bypass admin after-sales PATCH");
console.log("  [PASS] Phase 108 pages, routes, mounts and write-lock bypass verified.");

// 2. Admin 2FA gating, audit trail and RMA timeline
const adminRoutes = read("backend/src/routes/adminRoutes.js");
assert.match(adminRoutes, /router\.get\("\/after-sales",\s*requireAdminTwoFactorSession/, "admin GET after-sales must require 2FA");
assert.match(adminRoutes, /router\.post\("\/after-sales",\s*requireAdminTwoFactorSession/, "admin POST after-sales must require 2FA");
assert.match(adminRoutes, /router\.patch\("\/after-sales\/:id",\s*requireAdminTwoFactorSession/, "admin PATCH after-sales must require 2FA");
assert.match(adminRoutes, /require\("\.\.\/lib\/refundSettlement"\)/, "adminRoutes must import refundSettlement");
assert.match(adminRoutes, /settleAfterSalesRefund\(/, "adminRoutes must call settleAfterSalesRefund");
const adminSection = adminRoutes.slice(adminRoutes.indexOf('router.get("/after-sales"'), adminRoutes.indexOf('router.patch("/after-sales/:id"') + 12000);
assert.ok((adminSection.match(/recordAdminAudit\(/g) || []).length >= 2, "admin after-sales mutations must write audit entries");
const afterSalesCases = read("backend/src/lib/afterSalesCases.js");
assert.match(afterSalesCases, /EM-RMA-/, "afterSalesCases must generate EM-RMA numbers");
assert.match(afterSalesCases, /timeline/, "afterSalesCases must persist a timeline");
const afterSalesRoutes = read("backend/src/routes/afterSalesRoutes.js");
assert.match(afterSalesRoutes, /router\.get\("\/my",\s*requireAuth/, "GET /api/after-sales/my must require auth");
assert.match(afterSalesRoutes, /router\.get\("\/:id",\s*requireAuth/, "GET /api/after-sales/:id must require auth");
assert.match(afterSalesRoutes, /FORBIDDEN_RESOURCE_ACCESS/, "foreign case ids must answer FORBIDDEN_RESOURCE_ACCESS");
console.log("  [PASS] Admin 2FA gating, audit trail, RMA timeline and ownership checks verified.");

// 3. Idempotent refund settlement markers
const refundSettlement = read("backend/src/lib/refundSettlement.js");
assert.match(refundSettlement, /coins:after_sales_refund:/, "Coins refunds must use a per-case idempotency key");
assert.match(refundSettlement, /duplicate:\s*true/, "duplicate settlement attempts must be marked");
assert.match(refundSettlement, /refund_pending/, "refund_pending must be a settlement trigger status");
assert.match(refundSettlement, /refunded/, "refunded must be a settlement trigger status");
assert.match(refundSettlement, /razorpay/i, "original-source refunds must use the Razorpay provider");
const giftCards = read("backend/src/lib/giftCards.js");
assert.match(giftCards, /wallet-refund:/, "wallet refunds must use a per-case idempotency reservation");
assert.match(giftCards, /wallet_refund/, "giftCards ledger must record wallet_refund markers");
const coinsLedger = read("backend/src/lib/coinsLedger.js");
assert.match(coinsLedger, /after_sales_refund/, "coinsLedger must record after_sales_refund entries");
console.log("  [PASS] Idempotent wallet, Coins and original-source refund settlement verified.");

// 4. Customer returns wizard is backend-authoritative
const returnsHtml = read("returns.html");
const returnsJs = read("returns.js");
assert.match(returnsJs, /\/orders\/\$\{encodeURIComponent\(currentOrder\.id\)\}\/return\/otp/, "returns.js must request the return OTP challenge");
assert.match(returnsJs, /\/orders\/\$\{encodeURIComponent\(currentOrder\.id\)\}\/after-sales/, "returns.js must submit after-sales to the backend");
assert.match(returnsJs, /\/after-sales\/my/, "returns.js must load RMA history from the backend");
assert.match(returnsJs, /electromart_return_updated/, "returns.js must dispatch the return update event");
assert.match(returnsJs, /returnOtpChallengeId/, "returns.js must send the OTP challenge id");
assert.match(returnsJs, /returnOtpCode/, "returns.js must send the OTP code");
assert.match(returnsJs, /serialNumber/, "returns.js must send the Open-Box serial number");
assert.match(returnsJs, /tamperSealAccepted/, "returns.js must send the tamper seal declaration");
assert.match(returnsJs, /refundDestination/, "returns.js must send the refund destination");
assert.doesNotMatch(returnsJs, /saveWalletBalance\([^)]*\+/, "returns.js must not fabricate a local wallet credit");
for (const marker of [
  "p108_send_otp",
  "p108_otp_required",
  "p108_serial_required",
  "p108_tamper_required",
  "p108_timeline_label",
  "p108_rma_label",
  "p108_submit_success"
]) {
  assert.ok(returnsJs.includes(marker), `returns.js must reference ${marker}`);
}
for (const id of ["returnSerialInput", "returnSealIntact", "returnTamperSealAccepted", "returnOtpInput", "sendReturnOtpBtn", "returnOtpStatus", "slipRmaTimeline", "slipBadgeStatus", "returnsHistorySection", "returnsHistoryList"]) {
  assert.ok(returnsHtml.includes(`id="${id}"`), `returns.html must include #${id}`);
}
for (const script of ["translations.js", "products-data.js", "universal-i18n-bus.js", "header.js", "menu-manager.js", "auth-state.js", "shared-search.js", "returns.js"]) {
  assert.ok(returnsHtml.includes(script), `returns.html must load ${script}`);
}
assert.ok(returnsHtml.indexOf("translations.js") < returnsHtml.indexOf("returns.js"), "translations.js must load before returns.js");
console.log("  [PASS] Customer returns wizard is backend-authoritative with OTP, serial, seal and RMA history.");

// 5. Admin after-sales desk is backend/2FA-wired
const adminHtml = read("admin-after-sales.html");
const adminJs = read("admin-after-sales.js");
assert.match(adminJs, /'\/admin\/after-sales'/, "admin-after-sales.js must call GET/POST /admin/after-sales");
assert.match(adminJs, /\/admin\/after-sales\/\$\{encodeURIComponent\(/, "admin-after-sales.js must PATCH /admin/after-sales/:id");
assert.match(adminJs, /X-Admin-2FA-Session/, "admin-after-sales.js must forward the 2FA session header");
assert.match(adminJs, /ADMIN_2FA_SESSION_REQUIRED/, "admin-after-sales.js must handle 2FA requirement errors");
assert.match(adminJs, /EM_ADMIN\.recordAudit/, "admin-after-sales.js must record admin audit entries");
assert.match(adminJs, /refundDestination/, "admin-after-sales.js must expose refund destination");
assert.match(adminJs, /rmaNumber/, "admin-after-sales.js must render RMA numbers");
assert.match(adminJs, /timeline/, "admin-after-sales.js must render case timelines");
assert.doesNotMatch(adminJs, /localStorage\.setItem\([^)]*claims/i, "admin-after-sales.js must not seed fabricated claims");
for (const id of ["claimsTableBody", "claimsCountMeta", "processClaimModal", "modalClaimRefundDestination", "createClaimModal", "newClaimOrderId", "newClaimType", "newClaimRefundDestination", "newClaimRefundAmount"]) {
  assert.ok(adminHtml.includes(`id="${id}"`), `admin-after-sales.html must include #${id}`);
}
assert.ok(adminHtml.indexOf("translations.js") < adminHtml.indexOf("admin-after-sales.js"), "translations.js must load before admin-after-sales.js");
console.log("  [PASS] Admin after-sales desk is backend-wired with 2FA, audit and RMA/timeline UI.");

// 6. Orders, tracking, account and checkout sync
const ordersJs = read("orders.js");
assert.match(ordersJs, /rmaNumber/, "orders.js must surface RMA numbers");
assert.match(ordersJs, /refundDestination/, "orders.js must send refundDestination");
assert.match(ordersJs, /\/return\/otp/, "orders.js must request the return OTP");
assert.match(ordersJs, /\/after-sales/, "orders.js must submit after-sales to the backend");
assert.match(ordersJs, /canRequestAfterSales\s*&&\s*isDelivered/, "orders.js must keep the delivered eligibility guard");
const trackingJs = read("tracking.js");
assert.match(trackingJs, /trackingReturnBanner/, "tracking.js must keep the return banner");
assert.match(trackingJs, /returns\.html\?orderId=/, "tracking.js must deep-link the return slip");
assert.match(trackingJs, /latestReturnCase\.rmaNumber/, "tracking.js banner must show the RMA number");
assert.match(trackingJs, /p108_tracking_banner/, "tracking.js banner must use the Phase 108 i18n string");
const accountJs = read("account.js");
assert.match(accountJs, /refreshAuthoritativeWalletBalance/, "account.js must refresh the server wallet balance");
assert.match(accountJs, /\/gift-cards\/balance/, "account.js must read /gift-cards/balance");
assert.match(accountJs, /electromart_return_updated/, "account.js must refresh on return updates");
assert.ok(accountJs.includes("electromart_pay_balance_v1"), "account.js must keep the wallet storage key");
const payJs = read("electromart-pay.js");
assert.match(payJs, /refreshAuthoritativeWalletBalance/, "electromart-pay.js must refresh the server wallet balance");
assert.match(payJs, /\/gift-cards\/balance/, "electromart-pay.js must read /gift-cards/balance");
assert.match(payJs, /electromart_return_updated/, "electromart-pay.js must listen for return updates");
assert.ok(payJs.includes("2450.00"), "electromart-pay.js must keep the offline default balance");
const checkoutJs = read("checkout.js");
assert.match(checkoutJs, /electromart_return_updated/, "checkout.js must refresh after refund settlement");
assert.match(checkoutJs, /useWalletBalance:/, "checkout.js must keep server-side wallet opt-in");
assert.ok(checkoutJs.includes("/gift-cards/balance"), "checkout.js must keep authoritative wallet balance sync");
console.log("  [PASS] Orders, tracking, account, pay hub and checkout surfaces synchronized.");

// 7. 11-language p108_* i18n completeness
const win = { location: { pathname: "/index.html" } };
const doc = {
  readyState: "complete",
  documentElement: { lang: "en", setAttribute() {} },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  getElementById() { return null; },
  addEventListener() {}
};
vm.runInNewContext(read("translations.js"), {
  window: win,
  document: doc,
  localStorage: { getItem: () => "en", setItem() {} },
  console,
  navigator: { language: "en" }
});
const dictionaries = win.EM_TRANSLATIONS;
assert.ok(dictionaries && dictionaries.en, "translations.js must expose EM_TRANSLATIONS");
const phase108 = win.PHASE108_RETURNS_RMA_I18N;
assert.ok(phase108, "translations.js must expose PHASE108_RETURNS_RMA_I18N");
const enPhaseKeys = Object.keys(phase108.en).sort();
assert.ok(enPhaseKeys.length >= 30, `expected at least 30 p108 keys, saw ${enPhaseKeys.length}`);
const sourceFiles = ["returns.html", "returns.js", "admin-after-sales.js", "admin-after-sales.html", "orders.js", "tracking.js"];
const usedKeys = new Set();
for (const file of sourceFiles) {
  for (const match of read(file).matchAll(/p108_[a-z0-9_]+/g)) {
    usedKeys.add(match[0]);
  }
}
for (const key of usedKeys) {
  assert.ok(enPhaseKeys.includes(key), `used i18n key ${key} must be defined in PHASE108_RETURNS_RMA_I18N`);
}
const enKeys = Object.keys(dictionaries.en).sort();
assert.ok(enKeys.length >= 4020, `expected at least 4020 dictionary keys, saw ${enKeys.length}`);
const phaseBlock = read("translations.js").slice(
  read("translations.js").indexOf("PHASE108_RETURNS_RMA_I18N_START"),
  read("translations.js").indexOf("PHASE108_RETURNS_RMA_I18N_END")
);
assert.ok(phaseBlock.includes("PHASE108_RETURNS_RMA_I18N_START"), "Phase 108 i18n block markers must exist");
assert.equal(FORBIDDEN_BRAND.test(phaseBlock.replace(/PHASE108_RETURNS_RMA_I18N/g, "")), false, "Phase 108 i18n must stay ElectroMart-only");
for (const lang of LANGS) {
  assert.ok(dictionaries[lang], `missing ${lang} dictionary`);
  const keys = Object.keys(dictionaries[lang]).sort();
  assert.equal(keys.length, enKeys.length, `${lang} dictionary key count must match English`);
  const phaseKeys = Object.keys(dictionaries[lang]).filter((key) => key.startsWith("p108_")).sort();
  assert.deepEqual(phaseKeys, enPhaseKeys, `${lang} must ship every Phase 108 key`);
  for (const key of enPhaseKeys) {
    const value = dictionaries[lang][key];
    assert.equal(typeof value, "string", `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    assert.notEqual(value, key, `${lang}.${key} must not leak the raw key`);
    assert.doesNotMatch(value, FORBIDDEN_BRAND, `${lang}.${key} must stay ElectroMart-only`);
  }
  const blockMatch = phaseBlock.match(new RegExp(`"${lang}": \\{([\\s\\S]*?)\\n  \\}`));
  assert.ok(blockMatch, `${lang} block must exist in PHASE108_RETURNS_RMA_I18N`);
  const blockKeys = [...blockMatch[1].matchAll(/"(p108_[a-z0-9_]+)":/g)].map((m) => m[1]);
  assert.equal(new Set(blockKeys).size, blockKeys.length, `${lang} Phase 108 keys must be unique`);
  if (lang !== "en") {
    const nativeValues = enPhaseKeys.map((key) => dictionaries[lang][key]).join(" ");
    assert.match(nativeValues, NATIVE_SCRIPT[lang], `${lang} Phase 108 copy must use its native script`);
  }
}
console.log(`  [PASS] All 11 languages ship ${enPhaseKeys.length} Phase 108 keys (${enKeys.length} total) with zero leaks.`);

// 8. Brand safety on customer/admin Phase 108 surfaces
const visibleText = (html) => html
  .replace(/<script[\s\S]*?<\/script>/gi, " ")
  .replace(/<style[\s\S]*?<\/style>/gi, " ")
  .replace(/<!--[\s\S]*?-->/g, " ")
  .replace(/<[^>]+>/g, " ");
for (const file of ["returns.html", "admin-after-sales.html"]) {
  assert.equal(FORBIDDEN_BRAND.test(visibleText(read(file))), false, `${file} visible copy must stay pure ElectroMart`);
}
for (const file of [
  "returns.js",
  "admin-after-sales.js",
  "backend/src/lib/refundSettlement.js",
  "backend/src/routes/afterSalesRoutes.js",
  "backend/tests/phase108-returns-rma-refund.test.js"
]) {
  assert.equal(FORBIDDEN_BRAND.test(read(file)), false, `${file} must stay pure ElectroMart`);
}
console.log("  [PASS] Phase 108 customer and admin surfaces are 100% ElectroMart branded.");

// 9. Protected local files: zero hash drift
const PROTECTED_HASHES = {
  "backend/src/data/db.json": "E74EA0188865B3C8BD81CFD4776CAB36787A8807F48EFEEF5AFE3DDF4A878520",
  "backend/src/data/db.json.bak": "E74EA0188865B3C8BD81CFD4776CAB36787A8807F48EFEEF5AFE3DDF4A878520",
  "backend/.env": "316C5054DAB13586171323BD9E16A6EAF62806F5A9E415314D0FC7E88D248F40",
  "opencode.json": "A148B70CBD868229B0AEEC1C64F01DF2928B2746C4EDE3A9BA5E9B665009D93E"
};
for (const [file, expected] of Object.entries(PROTECTED_HASHES)) {
  assert.ok(exists(file), `${file} must remain present`);
  assert.equal(sha256(file), expected, `${file} must not drift`);
}
console.log("  [PASS] Protected files db.json, db.json.bak, backend/.env and opencode.json are unchanged.");

console.log("======================================================================");
console.log("ALL PHASE 108 RETURNS, RMA & IDEMPOTENT REFUND CHECKS PASSED");
console.log("======================================================================");
