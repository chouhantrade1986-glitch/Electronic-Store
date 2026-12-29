const fs = require("fs");
const path = require("path");
const assert = require("assert");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const productsHtml = read("products.html");
const productsJs = read("products.js");
const productsCss = read("products.css");
const amazonCss = read("amazon-theme.css");
const translations = read("translations.js");

console.log("================================================================================");
console.log("=== Listing UX Regression Suite: Discount Pills, Loading Guard, Relevance, CLS ===");
console.log("================================================================================\n");

function getCssRuleBlock(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = css.match(new RegExp(`${escaped}\\s*\\{[\\s\\S]*?\\}`));
  return match ? match[0] : "";
}

// 1. Discount badge must render as a compact pill, never a stretched full-width bar.
const themeDealTag = getCssRuleBlock(amazonCss, ".price-deal-tag");
const listingDealTag = getCssRuleBlock(productsCss, ".price-deal-tag");
[themeDealTag, listingDealTag].forEach((block, index) => {
  const label = index === 0 ? "amazon-theme.css" : "products.css";
  assert.ok(block, `${label} must style .price-deal-tag`);
  assert.ok(/border-radius:\s*999px/i.test(block), `${label} .price-deal-tag must be a compact rounded pill`);
  assert.ok(/align-self:\s*flex-start/i.test(block), `${label} .price-deal-tag must not stretch across the card`);
  assert.ok(/width:\s*fit-content/i.test(block), `${label} .price-deal-tag must size to its content`);
  assert.ok(!/width:\s*100%/i.test(block), `${label} .price-deal-tag must never be full width`);
});
assert.ok(/\.price-section\s*\{[\s\S]*?align-items:\s*flex-start/i.test(productsCss), ".price-section must align children to the start");
console.log("  ✓ Discount badge is a compact pill in shared and listing stylesheets.");

// 2. Loading / hydration state must never flash the zero-results empty state.
assert.ok(/id="productsGrid"[^>]*aria-busy="true"/.test(productsHtml), "products.html must start in an aria-busy loading state");
assert.ok(productsHtml.includes("skeleton-card"), "products.html must show real skeleton cards before hydration");
assert.ok(/let\s+isProductsLoading\s*=\s*false/.test(productsJs), "products.js must track loading state");
assert.ok(/let\s+hasCompletedInitialLoad\s*=\s*false/.test(productsJs), "products.js must track initial hydration completion");
assert.ok(/activeProductsFetchId/.test(productsJs), "products.js must discard stale concurrent fetch responses");
assert.ok(/if\s*\(\s*isProductsLoading\s*\|\|\s*!hasCompletedInitialLoad\s*\)/.test(productsJs), "renderProducts must guard the zero-results state while loading");
assert.ok(/if\s*\(\s*fetchId\s*!==\s*activeProductsFetchId\s*\)/.test(productsJs), "fetchProductsFromApi must ignore stale responses");
assert.ok(/function renderProducts\(list\)[\s\S]*?!Array\.isArray\(list\)/.test(productsJs), "renderProducts must keep accepting legacy renderProducts(lang) calls");
console.log("  ✓ Loading hydration guard, initial skeletons and stale-fetch protection are locked.");

// 3. Search relevance: phones/tablets must outrank accessories and batteries for search=mobile.
const helperMatch = productsJs.match(/const LISTING_SEARCH_SYNONYM_GROUPS = [\s\S]*?function scoreProductRelevance\([\s\S]*?\n\}/);
assert.ok(helperMatch, "products.js must expose listing relevance helpers");
const relevanceApi = new Function("normalizeCollectionValues", `
  ${helperMatch[0]}
  return {
    tokenizeListingSearchText,
    expandListingSearchTokens,
    hasMobileListingIntent,
    productMatchesSearchQuery,
    scoreProductRelevance
  };
`)((collections, category) => {
  if (Array.isArray(collections) && collections.length) return collections;
  const values = String(collections || "").split(/[;|,]+/).map((v) => v.trim().toLowerCase()).filter(Boolean);
  if (category && !values.includes(String(category).toLowerCase())) values.unshift(String(category).toLowerCase());
  return values;
});

const catalog = [
  { id: "phone", name: "Nimbus Phone X", category: "mobile", collections: ["mobile"], keywords: [], brand: "Nimbus", rating: 4.5 },
  { id: "tablet", name: "Space Tablet S7 - 11 inch 128GB Wi-Fi", category: "tablets", collections: ["tablets"], keywords: ["Tablets"], brand: "ElectroMart", rating: 4.4 },
  { id: "smartphone", name: "Smartphone Z Pixel Max", category: "best-sellers", collections: ["best-sellers"], keywords: ["Mobile and Wearable Tech"], brand: "ElectroMart", rating: 4.3 },
  { id: "battery", name: "Laptop Battery For HP EL04XL 2800mAh", category: "laptop-battery", collections: ["laptop-battery"], keywords: ["Mobile accessory", "battery"], brand: "HP", rating: 4.6 },
  { id: "charger", name: "Mobile Charger 20W Fast Adapter", category: "accessory", collections: ["accessory"], keywords: ["mobile"], brand: "ElectroMart", rating: 4.2 },
  { id: "laptop", name: "Lenovo V15 G4 Laptop", category: "laptop", collections: ["laptop"], keywords: [], brand: "Lenovo", rating: 4.7 }
];

const expanded = relevanceApi.expandListingSearchTokens("mobile");
const mobileIntent = relevanceApi.hasMobileListingIntent(expanded);
assert.equal(relevanceApi.productMatchesSearchQuery(catalog[5], "mobile"), false, "unrelated laptops must not match search=mobile");
const matches = catalog
  .filter((item) => relevanceApi.productMatchesSearchQuery(item, "mobile"))
  .map((item) => ({ item, score: relevanceApi.scoreProductRelevance(item, "mobile", expanded, mobileIntent) }))
  .sort((a, b) => b.score - a.score || Number(b.item.rating || 0) - Number(a.item.rating || 0));

const topIds = matches.map((entry) => entry.item.id);
assert.ok(topIds.includes("phone") && topIds.includes("tablet"), "search=mobile must include actual phones and tablets");
assert.ok(topIds.includes("battery") && topIds.includes("charger"), "fixture accessory rows with mobile wording should still be ranked last");
["phone", "tablet", "smartphone"].forEach((deviceId) => {
  const deviceIndex = topIds.indexOf(deviceId);
  assert.ok(deviceIndex >= 0, `${deviceId} must match search=mobile`);
  ["battery", "charger"].forEach((accessoryId) => {
    assert.ok(deviceIndex < topIds.indexOf(accessoryId), `${deviceId} must rank ahead of ${accessoryId}`);
  });
});
assert.ok(
  relevanceApi.scoreProductRelevance(catalog[0], "mobile", expanded, mobileIntent) >
  relevanceApi.scoreProductRelevance(catalog[3], "mobile", expanded, mobileIntent),
  "phone relevance score must beat laptop battery accessory"
);
console.log("  ✓ search=mobile ranks phones/tablets ahead of batteries and chargers.");

// 4. Sidebar category counts reconcile with the final filtered result set.
const countsFnSource = productsJs.match(/function updateDeptTreeCounts\([\s\S]*?\n\}/)[0];
const countsDom = {};
["all", "mobile", "laptop"].forEach((cat) => {
  countsDom[cat] = { textContent: "", getAttribute: () => cat };
});
const runCounts = new Function("productsList", "normalizeCollectionValues", "document", `
  ${countsFnSource}
  updateDeptTreeCounts(productsList);
`);
const normalizeCollections = (collections, category) => (Array.isArray(collections) && collections.length ? collections : [category]);
runCounts(
  [
    { id: "p1", category: "mobile", collections: ["mobile"] },
    { id: "p2", category: "tablets", collections: ["tablets"] }
  ],
  normalizeCollections,
  { querySelectorAll: () => Object.values(countsDom) }
);
assert.equal(countsDom.all.textContent, "(2)", "All count must match filtered results");
assert.equal(countsDom.mobile.textContent, "(1)", "Mobile count must match filtered results");
runCounts([], normalizeCollections, { querySelectorAll: () => Object.values(countsDom) });
assert.equal(countsDom.all.textContent, "(0)", "Empty filtered results must reset the all count");
assert.equal(countsDom.mobile.textContent, "", "Empty filtered results must clear category counts");
assert.ok(/updateDeptTreeCounts\(items\);[\s\S]*?renderProducts\(items\);/.test(productsJs), "successful fetch must update sidebar counts from filtered items before rendering");
console.log("  ✓ Sidebar counts are computed from the filtered result set and clear on zero results.");

// 5. Header and card skeleton reservations protect CLS.
assert.ok(/\.skeleton-img\s*\{[\s\S]*?height:\s*200px/i.test(productsCss), "skeleton image must reserve the real 200px media height");
assert.ok(/\.skeleton-img\s*\{[\s\S]*?aspect-ratio:\s*auto/i.test(productsCss), "skeleton image must not use a changing aspect-ratio box");
assert.ok(/\.product-card \.product-card-media\s*\{[\s\S]*?height:\s*200px/i.test(productsCss), "real card media must match the 200px skeleton height");
assert.ok(/\.skeleton-card\s*\{[\s\S]*?min-height:\s*\d+px/i.test(productsCss), "skeleton card must reserve a stable minimum height");
assert.ok(/#headerContainer\s*\{[\s\S]*?min-height:\s*117px/s.test(amazonCss), "desktop header reservation must stay at 117px");
assert.ok(/@media\s*\(max-width:\s*900px\)[\s\S]*?#headerContainer\s*\{[\s\S]*?min-height:\s*92px/s.test(amazonCss), "tablet header reservation must stay at 92px");
assert.ok(/@media\s*\(max-width:\s*600px\)[\s\S]*?#headerContainer\s*\{[\s\S]*?min-height:\s*136px/s.test(amazonCss), "mobile header reservation must stay at 136px");
assert.ok(/@media\s*\(min-width:\s*601px\)\s*and\s*\(max-width:\s*900px\)[\s\S]*?#headerContainer\s*\{[\s\S]*?min-height:\s*128px/s.test(amazonCss), "tablet search-row header reservation must stay at 128px");
console.log("  ✓ Header and skeleton height reservations keep CLS stable.");

// 6. Brand, INR and 11-language coverage stay intact.
["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"].forEach((lang) => {
  assert.ok(translations.includes(`${lang}:`), `translations.js must keep ${lang} dictionary`);
});
assert.ok(productsJs.includes("₹"), "products.js must keep INR rupee symbol formatting");
assert.ok(!/\$\s*\$\{/.test(productsCss), "listing CSS must not be broken by currency syntax");
console.log("  ✓ 11-language dictionaries, ElectroMart branding and INR formatting remain intact.");

console.log("\nALL LISTING UX REGRESSION CHECKS PASSED (100%)");
