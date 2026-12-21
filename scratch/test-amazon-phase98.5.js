/* ==========================================================================
   ElectroMart — Phase 98.5 Unified PDP Architecture Contract
   --------------------------------------------------------------------------
   Locks the single deterministic flagship PDP:
     1. Canonical 3-column shell (media | info | 290px sticky buy column) with
        breadcrumb, trust strip, variants, offers and product info in the
        center column and the buy box + FBT bundle in the right column.
     2. One PDP stylesheet source of truth in product-detail.css; duplicate
        conflicting Phase 6 / buy-box blocks removed from amazon-theme.css.
     3. Universal product normalization adapter handles rich, minimal and
        malformed rows without undefined/NaN/empty output.
     4. Variant selector runtime renders accessible chips and hides cleanly.
     5. New labels shipped across all 11 Indian languages.
   ========================================================================== */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

console.log("======================================================================");
console.log("=== Phase 98.5 — Unified PDP Architecture & Style Deduplication =====");
console.log("======================================================================");

const LANGS = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|snapdeal|myntra|meesho|walmart|ajio)\b/i;

// 1. Parse every touched surface.
const html = read("product-detail.html");
const pdpCss = read("product-detail.css");
const themeCss = read("amazon-theme.css");
const pdpJs = read("product-detail.js");
const translationsSrc = read("translations.js");

for (const [file, source] of [
  ["product-detail.js", pdpJs],
  ["translations.js", translationsSrc]
]) {
  new vm.Script(source, { filename: file });
}
console.log("  [PASS] product-detail.js and translations.js parse cleanly.");

// 2. Canonical PDP HTML structure.
for (const token of [
  'class="pdp-trust-strip" id="pdpTrustStrip"',
  'id="pdpVariants" class="pdp-variants"',
  'id="pdpVariantsTitle" class="pdp-variants-title"',
  'id="pdpVariantList" class="pdp-variant-list"',
  'id="pdpVariantStatus" class="pdp-variant-status"',
  'class="pdp-buy-column" id="pdpBuyColumn"',
  'class="buy-box amazon-buybox" id="amazonBuyBox"',
  'class="detail-card amazon-offers-card"',
  'class="detail-card amazon-services-card"',
  'class="detail-card amazon-reviews-card"'
]) {
  assert.ok(html.includes(token), `product-detail.html must expose ${token}`);
}
assert.equal((html.match(/class="pdp-trust-item"/g) || []).length, 4, "Trust strip must have exactly 4 items");
for (const trustKey of ["free_delivery_badge", "replacement_badge", "warranty_badge", "payment_secure"]) {
  assert.ok(html.includes(`data-i18n="${trustKey}"`), `Trust strip must bind ${trustKey}`);
}
assert.ok(html.includes('id="pdpVariants" class="pdp-variants" aria-labelledby="pdpVariantsTitle" hidden'), "Variants panel starts hidden");

// Breadcrumb / offers / info table live in the center .product-info column.
const infoStart = html.indexOf('<div class="product-info">');
const infoEnd = html.indexOf('<div class="pdp-buy-column" id="pdpBuyColumn">');
assert.ok(infoStart > -1 && infoEnd > infoStart, "Center info column must precede the buy column");
const infoHtml = html.slice(infoStart, infoEnd);
for (const inner of ['id="productBreadcrumb"', 'id="pdpTrustStrip"', 'id="pdpVariants"', 'id="offersBlock"', 'id="detailInfoTable"']) {
  assert.ok(infoHtml.includes(inner), `${inner} must live inside .product-info`);
}
assert.ok(infoHtml.indexOf('id="productBreadcrumb"') < infoHtml.indexOf('<h1 id="productName">'), "Breadcrumb must render above the PDP title");

// Buy box + FBT bundle live inside the third .pdp-buy-column.
const buyStart = html.indexOf('<div class="pdp-buy-column" id="pdpBuyColumn">');
const buyEnd = html.indexOf('</section>', html.indexOf('id="frequentlyBoughtContainer"'));
assert.ok(buyStart > infoStart && buyStart === infoEnd && buyEnd > buyStart, "Buy column must wrap the buy box and FBT section");
const buyHtml = html.slice(buyStart, buyEnd + "</section>".length);
assert.ok(buyHtml.includes('id="amazonBuyBox"'), "Buy column must contain #amazonBuyBox");
assert.ok(buyHtml.includes('id="frequentlyBoughtContainer"'), "Buy column must contain #frequentlyBoughtContainer");

// Column order: media < info < buy box; no duplicate ids in the document.
const mediaIndex = html.indexOf('class="product-media"');
assert.ok(mediaIndex > -1 && mediaIndex < infoStart && infoStart < buyStart, "PDP columns must be ordered media, info, buy column");
const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
const duplicateIds = ids.filter((id, index) => ids.indexOf(id) !== index);
assert.deepEqual(duplicateIds, [], `product-detail.html must not contain duplicate ids: ${duplicateIds.join(", ")}`);
console.log("  [PASS] Canonical 3-column PDP HTML structure verified.");

// 3. Single canonical PDP stylesheet and theme deduplication.
assert.match(
  pdpCss,
  /\.product-detail\s*\{[^}]*grid-template-columns:\s*minmax\(280px,\s*600px\)\s+minmax\(320px,\s*1fr\)\s+290px/s,
  "PDP shell must keep the canonical 3-column grid"
);
assert.match(
  pdpCss,
  /@media\s*\(max-width:\s*1180px\)\s*\{[\s\S]*?\.product-detail\s*\{\s*grid-template-columns:\s*1fr;/s,
  "PDP shell must collapse to one column at <=1180px"
);
for (const token of [
  ".pdp-trust-strip",
  ".pdp-variants",
  ".pdp-variant-chip--selected",
  ".pdp-buy-column",
  ".amazon-buybox",
  ".amazon-offers-card",
  ".amazon-services-card",
  ".amazon-reviews-2col",
  "html[dir=\"rtl\"] .product-detail",
  "prefers-reduced-motion"
]) {
  assert.ok(pdpCss.includes(token), `product-detail.css must own ${token}`);
}
assert.ok(pdpCss.includes(".pdp-buy-column .pdp-bundle-layout"), "product-detail.css must make FBT readable in the narrow buy column");
assert.ok(pdpCss.includes(".pdp-buy-column .pdp-bundle-item"), "product-detail.css must restack FBT items in the narrow buy column");

// Theme keeps only the sticky 290px parity contract and compatibility tokens.
assert.ok(themeCss.includes("AMAZON INDIA PRODUCT DETAIL PAGE (PDP) SUITE (PHASE 6)"), "Theme must keep the Phase 6 compatibility header");
assert.equal((themeCss.match(/AMAZON INDIA PRODUCT DETAIL PAGE \(PDP\) SUITE \(PHASE 6\)/g) || []).length, 1, "Phase 6 header must appear once");
assert.equal((themeCss.match(/\.amazon-buybox\s*\{/g) || []).length, 1, "Theme must define .amazon-buybox exactly once");
assert.match(themeCss, /\.amazon-buybox\s*\{[^}]*position:\s*sticky\s*!important/s, "Theme buy box must stay sticky");
assert.match(themeCss, /\.amazon-buybox\s*\{[^}]*max-width:\s*290px/s, "Theme buy box must stay 290px wide");
for (const token of [".ac-badge-pill", ".amazon-offers-card", ".amazon-offer-card", ".amazon-services-card", ".amazon-trust-grid", ".trust-badge-icon", ".amazon-reviews-2col", ".amazon-btn-cart", ".amazon-btn-buynow"]) {
  assert.ok(themeCss.includes(token), `Theme compatibility token missing: ${token}`);
}
assert.ok(!themeCss.includes("grid-template-columns: 52px 1fr !important"), "Duplicate Phase 6 media grid override must be removed from theme");
assert.ok(!themeCss.includes("grid-template-columns: 320px minmax(0, 1fr) !important"), "Duplicate Phase 6 reviews grid override must be removed from theme");
assert.equal((themeCss.match(/\.amazon-reviews-2col\s*\{/g) || []).length, 0, "Reviews grid must only be defined in product-detail.css");
console.log("  [PASS] Single-source PDP stylesheet and theme deduplication verified.");

// 4. Translations across all 11 languages.
const i18nWin = { location: { pathname: "/product-detail.html" } };
const i18nDoc = {
  readyState: "complete",
  documentElement: { lang: "en", setAttribute() {}, getAttribute: () => null },
  querySelectorAll() { return []; },
  querySelector() { return null; },
  getElementById() { return null; },
  addEventListener() {}
};
vm.runInNewContext(translationsSrc, {
  window: i18nWin,
  document: i18nDoc,
  localStorage: { getItem: () => "en", setItem() {} },
  console
});
const dictionaries = i18nWin.EM_TRANSLATIONS;
assert.ok(dictionaries && typeof dictionaries === "object", "EM_TRANSLATIONS must exist");
assert.ok(i18nWin.PHASE985_PDP_I18N, "translations.js must expose PHASE985_PDP_I18N");
assert.ok(
  i18nWin.PHASE99_REVIEWS_QA_COINS_I18N &&
    i18nWin.PHASE99_REVIEWS_QA_COINS_I18N.en &&
    Object.keys(i18nWin.PHASE99_REVIEWS_QA_COINS_I18N.en).length === 36,
  "Appending Phase 98.5 must not disturb Phase 99 exports"
);
assert.equal(dictionaries.en.p985_variants_title, "Available options", "English variants title mismatch");
assert.equal(dictionaries.en.p985_variant_selected, "{label} selected", "English selected pattern mismatch");
for (const lang of LANGS) {
  assert.ok(dictionaries[lang], `Missing dictionary for ${lang}`);
  for (const key of ["p985_variants_title", "p985_variant_selected"]) {
    const value = dictionaries[lang][key];
    assert.equal(typeof value, "string", `${lang}.${key} must be a string`);
    assert.ok(value.trim().length > 0, `${lang}.${key} must not be empty`);
    assert.ok(!FORBIDDEN_BRAND.test(value), `${lang}.${key} must stay ElectroMart-branded`);
    assert.equal(i18nWin.PHASE985_PDP_I18N[lang][key], value, `${lang}.${key} must match the attached dictionary`);
  }
  assert.ok(dictionaries[lang].p985_variant_selected.includes("{label}"), `${lang}.p985_variant_selected must preserve {label}`);
}
assert.ok(/[\u0900-\u097F]/.test(dictionaries.hi.p985_variants_title), "Hindi label must be localized");
assert.ok(/[\u0600-\u06FF]/.test(dictionaries.ur.p985_variants_title), "Urdu label must be localized");
console.log("  [PASS] Phase 98.5 labels exist in all 11 languages without third-party branding.");

// 5. Universal adapter + variant renderer in a mock DOM environment.
const makeEl = (id) => ({
  id,
  hidden: false,
  textContent: "",
  innerHTML: "",
  style: {},
  classList: { add() {}, remove() {}, toggle() {} },
  setAttribute() {},
  getAttribute: () => "",
  removeAttribute() {},
  querySelectorAll: () => [],
  querySelector: () => makeEl("child"),
  addEventListener() {},
  pause() {},
  play: () => Promise.resolve()
});
const elements = new Map();
const sandbox = {
  console,
  URL,
  URLSearchParams,
  AbortController,
  TextEncoder,
  setTimeout,
  clearTimeout,
  setInterval: () => 0,
  clearInterval() {},
  requestAnimationFrame: () => 0,
  location: { protocol: "http:", hostname: "127.0.0.1", port: "5500", search: "", href: "http://127.0.0.1:5500/product-detail.html" },
  localStorage: { getItem: (key) => (String(key).includes("lang") ? "hi" : null), setItem() {} },
  navigator: { language: "hi", sendBeacon: () => true },
  fetch: () => Promise.reject(new Error("offline test harness")),
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
  document: {
    title: "",
    body: { style: {}, classList: { add() {}, remove() {} }, appendChild() {} },
    documentElement: { lang: "hi", dir: "ltr", style: {}, setAttribute() {}, getAttribute: () => null },
    getElementById: (id) => (elements.has(id) ? elements.get(id) : makeEl(id)),
    querySelector: () => makeEl("query"),
    querySelectorAll: () => [],
    createElement: () => makeEl("created"),
    addEventListener() {}
  }
};
sandbox.window = sandbox;
sandbox.addEventListener = () => {};
vm.createContext(sandbox);
vm.runInContext(translationsSrc, sandbox, { filename: "translations.js" });
vm.runInContext(read("products-data.js"), sandbox, { filename: "products-data.js" });
vm.runInContext(pdpJs, sandbox, { filename: "product-detail.js" });

const normalize = sandbox.window.normalizeProductView;
assert.equal(typeof normalize, "function", "window.normalizeProductView must be exposed");
assert.equal(typeof sandbox.window.renderPdpVariants, "function", "window.renderPdpVariants must be exposed");

// 5a. Sparse / malformed row never leaks NaN, undefined or empty media.
const sparse = normalize({
  id: "sparse-98-5",
  name: "  ",
  price: "not-a-number",
  listPrice: NaN,
  rating: Infinity,
  reviewCount: "many",
  stock: -4,
  moq: "x",
  description: null,
  images: null,
  media: null,
  keywords: null,
  variants: ["Black", { label: "Silver", available: false }, null, { name: "" }]
});
for (const field of ["price", "listPrice", "discountPercent", "rating", "reviewCount", "stock", "moq"]) {
  assert.ok(Number.isFinite(sparse[field]), `Sparse ${field} must stay finite`);
}
assert.equal(sparse.price, 0, "Invalid price normalizes to 0");
assert.equal(sparse.listPrice, 0, "Invalid list price normalizes to 0");
assert.equal(sparse.discountPercent, 0, "Zero price yields zero discount");
assert.equal(sparse.rating, 0, "Non-finite rating clamps to 0");
assert.equal(sparse.stock, 0, "Negative stock clamps to 0");
assert.equal(sparse.name, "Product #sparse-98-5", "Blank name gets deterministic id-based fallback");
assert.equal(normalize({}).name, "Unknown Product", "Completely empty row gets deterministic fallback");
assert.equal(sparse.category, "accessory", "Missing category falls back to accessory");
assert.equal(sparse.segment, "b2c", "Missing segment falls back to b2c");
assert.equal(sparse.brand, "Generic", "Missing brand falls back to Generic");
assert.ok(typeof sparse.image === "string" && sparse.image.length > 0, "Image fallback must be non-empty");
assert.ok(Array.isArray(sparse.images) && sparse.images.length > 0, "Images array must never be empty");
assert.ok(Array.isArray(sparse.media) && sparse.media.length > 0, "Media array must never be empty");
assert.ok(Array.isArray(sparse.specs) && sparse.specs.length === 0, "Missing specs normalize to []");
assert.equal(sparse.variants.length, 2, "Empty/malformed variants are dropped");
assert.equal(sparse.variants[0].label, "Black");
assert.equal(sparse.variants[0].selected, true, "First available variant is selected by default");
assert.equal(sparse.variants[1].available, false, "Unavailable variant flag is preserved");
assert.ok(!/NaN|undefined|\[object Object\]/.test(JSON.stringify(sparse)), "Normalized sparse JSON must not contain NaN/undefined");
assert.ok(!/NaN|undefined|\[object Object\]/.test(JSON.stringify(sparse.images)), "Normalized images must not contain placeholder strings");

// 5b. Rich localized rows retain specs/images and deterministic pricing.
const rich = normalize({
  id: "rich-98-5",
  name: "Rich Flagship",
  price: 1000,
  listPrice: 1500,
  rating: 4.7,
  reviewCount: 12,
  stock: 5,
  aboutSpecs: { en: ["Alpha Display", "Beta Battery"], hi: ["अल्फा डिस्प्ले"] },
  image: "https://example.com/a.jpg",
  images: ["https://example.com/a.jpg", "https://example.com/b.jpg", "https://example.com/a.jpg"],
  variants: [
    { id: "v1", label: "128 GB", selected: false, available: true },
    { id: "v2", label: "256 GB", selected: true, available: false }
  ],
  keywords: "alpha, beta; gamma"
});
assert.equal(rich.discountPercent, 33, "Discount percent rounds from 1000/1500 to 33%");
assert.equal(rich.listPrice, 1500);
assert.deepEqual([...rich.specs], ["Alpha Display", "Beta Battery"], "Object aboutSpecs normalize to an array");
assert.equal(rich.images.length, 2, "Duplicate images are removed");
assert.equal(rich.images[0], "https://example.com/a.jpg");
assert.equal(rich.variants.length, 2);
assert.equal(rich.variants[0].selected, true, "Unavailable selected option is replaced by the first available option");
assert.equal(rich.variants[1].available, false);
assert.deepEqual([...rich.keywords], ["alpha", "beta", "gamma"], "Keyword strings normalize to arrays");
assert.ok(!/undefined|NaN/.test(JSON.stringify(rich)), "Normalized rich JSON must be clean");

// 5c. List price below selling price clamps and never produces negative discounts.
const clamped = normalize({ id: "clamp", name: "Clamp", price: 500, listPrice: 400 });
assert.equal(clamped.listPrice, 500, "MRP never drops below selling price");
assert.equal(clamped.discountPercent, 0, "No negative discount percent");
const zeroMrp = normalize({ id: "zero", name: "Zero", price: 0, listPrice: 0 });
assert.equal(Number.isFinite(zeroMrp.listPrice), true);
assert.equal(zeroMrp.discountPercent, 0);

// 5d. Variant renderer hides empty panels and renders accessible escaped chips.
const variantsBlock = makeEl("pdpVariants");
const variantsList = makeEl("pdpVariantList");
const variantsStatus = makeEl("pdpVariantStatus");
elements.set("pdpVariants", variantsBlock);
elements.set("pdpVariantList", variantsList);
elements.set("pdpVariantStatus", variantsStatus);
variantsBlock.hidden = false;
variantsList.innerHTML = "stale";
sandbox.window.renderPdpVariants({ variants: [] }, { p985_variant_selected: "{label} selected" });
assert.equal(variantsBlock.hidden, true, "Variant panel hides when no variants exist");
assert.equal(variantsList.innerHTML, "", "Hidden variant panel clears stale chips");
assert.equal(variantsStatus.textContent, "", "Hidden variant panel clears stale status");

sandbox.window.renderPdpVariants({
  variants: [
    { id: "v1", label: "128 GB", value: "128gb", selected: true, available: true },
    { id: "v2", label: "<img src=x onerror=alert(1)>", value: "evil", selected: false, available: true },
    { id: "v3", label: "Unavailable", value: "out", selected: false, available: false }
  ]
}, { p985_variant_selected: "{label} selected" });
assert.equal(variantsBlock.hidden, false, "Variant panel shows when variants exist");
assert.ok(variantsList.innerHTML.includes("pdp-variant-chip--selected"), "Selected variant chip keeps active class");
assert.ok(variantsList.innerHTML.includes('aria-pressed="true"'), "Selected variant exposes aria-pressed=true");
assert.ok(variantsList.innerHTML.includes('disabled'), "Unavailable variant renders disabled");
assert.ok(!variantsList.innerHTML.includes("<img"), "Variant labels must be HTML-escaped");
assert.ok(variantsList.innerHTML.includes("&lt;img"), "Escaped variant label must be present");
assert.equal(variantsStatus.textContent, "128 GB selected", "Status reflects the selected locale pattern");
console.log("  [PASS] Universal PDP normalization adapter and variant renderer verified.");

// 6. Runtime renderer normalization hook and localized spec fallback.
assert.match(pdpJs, /function renderProduct\(product\) \{\r?\n\s*product = normalizeProductView\(product\);/, "renderProduct must normalize incoming rows");
assert.ok(pdpJs.includes("renderPdpVariants(product, t);"), "renderProduct must render the variant selector");
assert.ok(pdpJs.includes("const localizedSpecs = window.getLocalizedSpecs ? window.getLocalizedSpecs(product, currentLang) : [];"), "Existing localizedSpecs contract must stay intact");
assert.ok(pdpJs.includes("Array.isArray(product.specs) && product.specs.length"), "Spec fallback must merge normalized API specs");

// 7. PRODUCT_STATUS documentation touchpoint is updated after the audit (read-only contract for docs).
assert.ok(fs.existsSync(path.join(root, "PROJECT_STATUS.md")), "PROJECT_STATUS.md must exist for status refresh");
console.log("  [PASS] Runtime hooks and documentation touchpoints verified.");

console.log("\nALL PHASE 98.5 UNIFIED PDP ARCHITECTURE CHECKS PASSED!");
console.log("======================================================================\n");
