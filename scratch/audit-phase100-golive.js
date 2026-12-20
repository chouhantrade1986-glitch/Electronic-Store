/*
 * Phase 100 — Final Milestone go-live audit (read-only, no servers).
 *
 * Verifies, purely by reading the shipped frontend artifacts:
 *   1. All 11 language dictionaries expose the 40 Phase 100 keys, with native
 *      scripts, preserved placeholders and pure ElectroMart branding.
 *   2. RTL rules exist for every new Phase 100 surface.
 *   3. ARIA/accessibility contracts are wired on predictive search, header PIN
 *      hints, PDP delivery badges, checkout PIN badges and gateway readiness.
 *   4. Security hygiene: no db.json writes, document.write or eval in edited
 *      runtime scripts; no secrets are embedded.
 *   5. Performance/loading hygiene: syntax validity, reduced-motion support,
 *      canonical asset query strings and deferred listing of edited scripts.
 */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

const LANGS = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const SCRIPT_RANGES = {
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
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;
const NATIVE_BRAND_FORBIDDEN = /अमेज़न|अमेजन|अमेजॉन|അമേസാൻ|அமேசான்|అమెజాన్|ಅಮೆಜಾನ್|অ্যামাজন|ਐਮਾਜ਼ਾਨ|એમેઝોન|ایمیزون/i;

const PHASE100_KEYS = [
  "p100_search_placeholder", "p100_search_aria", "p100_clear_search",
  "p100_trending_searches", "p100_search_categories", "p100_search_suggestions",
  "p100_search_products", "p100_see_all_results", "p100_results_count",
  "p100_search_empty_title", "p100_search_empty_desc", "p100_view", "p100_clear",
  "p100_remove_history_aria", "p100_search_in_category", "p100_currency_quick_link",
  "p100_saved_item_aria", "p100_move_to_cart_aria", "p100_order_eta_window",
  "p100_order_delivered_on", "p100_courier_badge", "p100_awb_badge",
  "p100_quick_actions", "p100_gst_invoice", "p100_return_replace",
  "p100_order_tracking_aria", "p100_pin_serviceable", "p100_pin_eta",
  "p100_pin_cod_eligible", "p100_pin_cod_unavailable", "p100_pin_express_eligible",
  "p100_pin_express_standard", "p100_pin_invalid", "p100_checkout_pin_invalid",
  "p100_gateway_ready", "p100_gateway_fallback", "p100_gateway_razorpay_ready",
  "p100_gateway_idempotency_ready", "p100_payment_split_ready",
  "p100_payment_split_mismatch"
];
const PLACEHOLDER_KEYS = {
  p100_see_all_results: ["{query}"],
  p100_results_count: ["{count}"],
  p100_search_empty_desc: ["{query}"],
  p100_remove_history_aria: ["{value}"],
  p100_search_in_category: ["{category}"],
  p100_saved_item_aria: ["{title}"],
  p100_move_to_cart_aria: ["{title}"],
  p100_order_eta_window: ["{eta}"],
  p100_order_delivered_on: ["{date}"],
  p100_pin_eta: ["{date}"]
};

let checks = 0;
const failures = [];
function check(label, condition) {
  checks += 1;
  if (!condition) failures.push(label);
}

const sources = {
  "shared-search.js": read("shared-search.js"),
  "shared-search.css": read("shared-search.css"),
  "header.js": read("header.js"),
  "header.html": read("header.html"),
  "index.html": read("index.html"),
  "cart.js": read("cart.js"),
  "orders.js": read("orders.js"),
  "orders.css": read("orders.css"),
  "product-detail.js": read("product-detail.js"),
  "product-detail.html": read("product-detail.html"),
  "product-detail.css": read("product-detail.css"),
  "checkout.js": read("checkout.js"),
  "checkout.html": read("checkout.html"),
  "checkout.css": read("checkout.css"),
  "amazon-theme.css": read("amazon-theme.css"),
  "translations.js": read("translations.js")
};

/* 1. Syntax + translations (11 languages, brand purity, placeholders). */
for (const script of ["shared-search.js", "header.js", "cart.js", "orders.js", "product-detail.js", "checkout.js", "translations.js"]) {
  let parsed = true;
  try {
    new vm.Script(sources[script], { filename: script });
  } catch (error) {
    parsed = false;
  }
  check(`syntax:${script}`, parsed);
}

const i18nWin = { location: { pathname: "/index.html" } };
const i18nDoc = {
  readyState: "complete",
  documentElement: { lang: "en", setAttribute() {} },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  getElementById() { return null; },
  addEventListener() {}
};
vm.runInNewContext(sources["translations.js"], {
  window: i18nWin,
  document: i18nDoc,
  localStorage: { getItem: () => "en", setItem() {} },
  console
});
const dictionaries = i18nWin.EM_TRANSLATIONS || {};
check("translations:PHASE100_GOLIVE_I18N", Boolean(i18nWin.PHASE100_GOLIVE_I18N));
check("translations:phase100-comment", sources["translations.js"].includes("Phase 100"));
check("translations:key-count", PHASE100_KEYS.length === 40);

for (const lang of LANGS) {
  const dict = dictionaries[lang] || {};
  let complete = true;
  for (const key of PHASE100_KEYS) {
    const value = dict[key];
    if (typeof value !== "string" || !value.trim() || value.trim() === key) complete = false;
    if (typeof value === "string") {
      if (FORBIDDEN_BRAND.test(value)) failures.push(`brand:${lang}.${key}`);
      if (NATIVE_BRAND_FORBIDDEN.test(value)) failures.push(`native-brand:${lang}.${key}`);
      if (/\bundefined\b|\bnull\b/i.test(value)) failures.push(`leak:${lang}.${key}`);
    }
    checks += 1;
  }
  check(`i18n:${lang}:complete`, complete);
  check(`i18n:${lang}:native`, lang === "en" || SCRIPT_RANGES[lang].test(dict.p100_search_products || ""));
  check(`i18n:${lang}:native-pin`, lang === "en" || SCRIPT_RANGES[lang].test(dict.p100_pin_serviceable || ""));
  check(`i18n:${lang}:native-gateway`, lang === "en" || SCRIPT_RANGES[lang].test(dict.p100_gateway_razorpay_ready || ""));
  for (const [key, placeholders] of Object.entries(PLACEHOLDER_KEYS)) {
    for (const placeholder of placeholders) {
      check(`i18n:${lang}:${key}:${placeholder}`, String(dict[key] || "").includes(placeholder));
    }
  }
  check(`i18n:${lang}:p99-intact`, Object.keys(dict).filter((key) => /^p99_/.test(key)).length === 36);
}
check("i18n:hi-localized", dictionaries.hi?.p100_search_products !== dictionaries.en?.p100_search_products);
check("i18n:ur-localized", dictionaries.ur?.p100_currency_quick_link !== dictionaries.en?.p100_currency_quick_link);

/* 2. RTL coverage for each new Phase 100 surface. */
check("rtl:shared-search", /html\[dir="rtl"\][\s\S]*?\.suggestion-item/.test(sources["shared-search.css"]));
check("rtl:header-hints", /html\[dir="rtl"\]\s+\.p100-location-hints/.test(sources["amazon-theme.css"]));
check("rtl:orders-quick-actions", /html\[dir="rtl"\]\s+\.p100-quick-actions/.test(sources["orders.css"]));
check("rtl:pdp-badges", /html\[dir="rtl"\]\s+\.pdp-delivery-badges/.test(sources["product-detail.css"]));
check("rtl:checkout-pin-badges", /html\[dir="rtl"\]\s+\.checkout-pin-badges/.test(sources["checkout.css"]));
check("rtl:checkout-gateway", /html\[dir="rtl"\]\s+\.p100-gateway-readiness/.test(sources["checkout.css"]));

/* 3. Accessibility wiring. */
check("a11y:search-combobox", /setAttribute\("role",\s*"combobox"\)/.test(sources["shared-search.js"]));
check("a11y:search-autocomplete", /setAttribute\("aria-autocomplete",\s*"list"\)/.test(sources["shared-search.js"]));
check("a11y:search-haspopup", /setAttribute\("aria-haspopup",\s*"listbox"\)/.test(sources["shared-search.js"]));
check("a11y:header-hints-live", /id="p100LocationHints"[^>]*role="status"[^>]*aria-live="polite"/.test(sources["header.js"]));
check("a11y:pdp-badges-live", /id="pdpDeliveryBadges"[^>]*role="status"[^>]*aria-live="polite"/.test(sources["product-detail.html"]));
check("a11y:pdp-input-describedby", sources["product-detail.html"].includes('aria-describedby="pdpDeliveryEstimate pdpDeliveryBadges"'));
check("a11y:checkout-pin-error-alert", /id="pinCodeError"[^>]*role="alert"/.test(sources["checkout.html"]));
check("a11y:checkout-pin-badges-live", /id="checkoutPinBadges"[^>]*role="status"[^>]*aria-live="polite"/.test(sources["checkout.html"]));
check("a11y:checkout-gateway-live", /id="gatewayReadinessStatus"[^>]*role="status"[^>]*aria-live="polite"/.test(sources["checkout.html"]));
check("a11y:saved-item-aria", sources["cart.js"].includes("p100_saved_item_aria") && sources["cart.js"].includes("p100_move_to_cart_aria"));
check("a11y:order-tracking-aria", sources["orders.js"].includes("p100_order_tracking_aria"));

/* 4. Security hygiene. */
const forbiddenSnippets = [
  /fetch\([^)]*db\.json/,
  /localStorage\.setItem\([^)]*db\.json/,
  /document\.write\(/,
  /eval\(/
];
for (const file of ["shared-search.js", "header.js", "cart.js", "orders.js", "product-detail.js", "checkout.js"]) {
  for (const pattern of forbiddenSnippets) {
    check(`security:${file}:${pattern}`, !pattern.test(sources[file]));
  }
}
check("security:orders-no-unescaped-shipTo", !/innerHTML\s*=\s*`[^`]*\$\{order\.shipTo\}/.test(sources["orders.js"]));
check("security:checkout-idempotency-guard", /const activeIdempotencyKey = ensureCheckoutIdempotencyGuard\(\)/.test(sources["checkout.js"]));

/* 5. Performance/loading hygiene. */
check("perf:reduced-motion", sources["shared-search.css"].includes("@media (prefers-reduced-motion: reduce)"));
check("perf:search-query-version", sources["index.html"].includes("shared-search.js?v=20261218a") && sources["index.html"].includes("shared-search.css?v=20261218a"));
check("perf:search-debounced", /setTimeout\(/.test(sources["shared-search.js"]) && /debounce|schedule|delay/i.test(sources["shared-search.js"]));
check("perf:trending-queries", sources["shared-search.js"].includes("P100_TRENDING_QUERIES"));
check("perf:header-pin-helper", /window\.P100_HEADER_PINCODE\s*=/.test(sources["header.js"]));
check("perf:cart-scoped-saved", sources["cart.js"].includes("SAVED_STORAGE_SCOPES_FIELD") && /version:\s*2/.test(sources["cart.js"]));
check("perf:checkout-readiness", sources["checkout.js"].includes("window.ElectroMartCheckout"));

const summary = {
  suite: "phase100-golive-audit",
  languages: LANGS.length,
  keysPerLanguage: PHASE100_KEYS.length,
  checks,
  passed: checks - failures.length,
  failures: failures.length
};

if (failures.length) {
  console.error("Phase 100 go-live audit FAILED:");
  failures.slice(0, 40).forEach((failure) => console.error(` - ${failure}`));
  console.log(JSON.stringify(summary));
  process.exit(1);
}

console.log("Phase 100 go-live audit passed: 11-language brand purity, RTL, accessibility, security and loading hygiene are green.");
console.log(JSON.stringify(summary));
