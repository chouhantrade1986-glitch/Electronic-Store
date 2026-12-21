const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const sharedSearch = read("shared-search.js");
const sharedSearchCss = read("shared-search.css");
const productsHtml = read("products.html");
const homeHtml = read("index.html");
const productsJs = read("products.js");
const scriptJs = read("script.js");
const theme = read("amazon-theme.css");
const translationsSource = read("translations.js");

const suggestionRendererMatch = sharedSearch.match(
  /function renderSuggestionItem\(item, query\) \{[\s\S]*?\n  \}/
);
assert.ok(suggestionRendererMatch, "shared search must render suggestions through its product renderer");
assert.match(suggestionRendererMatch[0], /suggestion-rating/, "product suggestions must include a rating badge");
assert.match(suggestionRendererMatch[0], /suggestion-category/, "product suggestions must include a category pill");
assert.match(suggestionRendererMatch[0], /width="40"[^>]*height="40"/, "product thumbnails must be 40 by 40 pixels");
const escapeHtml = (value) => String(value ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");
const highlightQuery = (text) => escapeHtml(text);
const renderSuggestionItem = new Function(
  "escapeHtml",
  "highlightQuery",
  `return (${suggestionRendererMatch[0]});`
)(escapeHtml, highlightQuery);
const suggestionMarkup = renderSuggestionItem({
  type: "product",
  value: "sku-1",
  label: "ElectroBook",
  image: "https://images.example.test/electrobook.jpg",
  priceText: "₹4,999",
  ratingText: "4.5",
  ratingLabel: "Rated 4.5 out of 5",
  categoryText: "Laptops"
}, "electro");
assert.match(suggestionMarkup, /suggestion-thumb/);
assert.match(suggestionMarkup, /suggestion-rating[^>]*>[^<]*★[^<]*4\.5/);
assert.match(suggestionMarkup, /suggestion-category[^>]*>Laptops/);
assert.match(suggestionMarkup, /₹4,999/);
assert.match(sharedSearch, /bindSuggestionImageFallbacks/);
assert.match(sharedSearchCss, /\.suggestion-thumb\.is-fallback::after/);
assert.match(productsJs, /usesSharedSearchAutocomplete/);
assert.match(scriptJs, /usesSharedSearchAutocomplete/);
assert.match(productsJs, /searchSuggestions && !usesSharedSearchAutocomplete/);
assert.match(scriptJs, /searchSuggestions && !usesSharedSearchAutocomplete/);
for (const key of ["ArrowDown", "ArrowUp", "Escape", "Enter"]) {
  assert.ok(sharedSearch.includes(`"${key}"`), `shared search must retain ${key} keyboard navigation`);
}

const quickFilterFunction = productsJs.match(
  /function filterProductsByQuickFilters\(products, activeFilters\) \{[\s\S]*?\n\}/
);
assert.ok(quickFilterFunction, "products.js must define deterministic quick-filter logic");
const filterProductsByQuickFilters = new Function(
  `return (${quickFilterFunction[0]});`
)();
const products = [
  { id: "deal-rating-stock", price: 4999, listPrice: 5999, rating: 4.2, stock: 5 },
  { id: "deal-price-boundary", price: 5000, listPrice: 7000, rating: 3.9, stock: 1 },
  { id: "rating-price-boundary", price: 25000, listPrice: 25000, rating: 4.6, stock: 2 },
  { id: "out-of-stock", price: 900, listPrice: 1000, rating: 4.5, stock: 0 },
  { id: "unknown-stock", price: 3000, listPrice: 3000, rating: 4.1 }
];
const idsFor = (filters) => filterProductsByQuickFilters(products, filters).map((item) => item.id);
assert.deepEqual(idsFor([]), products.map((item) => item.id), "no quick filters must preserve the product set");
assert.deepEqual(idsFor(["deals"]), ["deal-rating-stock", "deal-price-boundary", "out-of-stock"]);
assert.deepEqual(idsFor(["rating-4"]), ["deal-rating-stock", "rating-price-boundary", "out-of-stock", "unknown-stock"]);
assert.deepEqual(idsFor(["price-under-5000"]), ["deal-rating-stock", "deal-price-boundary", "out-of-stock", "unknown-stock"]);
assert.deepEqual(idsFor(["price-under-25000"]), ["deal-rating-stock", "deal-price-boundary", "rating-price-boundary", "out-of-stock", "unknown-stock"]);
assert.deepEqual(idsFor(["in-stock"]), ["deal-rating-stock", "deal-price-boundary", "rating-price-boundary"]);
assert.deepEqual(idsFor(["rating-4", "price-under-5000", "in-stock"]), ["deal-rating-stock"]);
assert.match(productsJs, /applyQuickProductFilters/);
assert.match(productsJs, /syncQuickFilterChips/);
assert.match(productsJs, /quickFiltersClear/);

for (const [id, filter] of [
  ["quickFilterDeals", "deals"],
  ["quickFilterRating", "rating-4"],
  ["quickFilterUnder5000", "price-under-5000"],
  ["quickFilterUnder25000", "price-under-25000"],
  ["quickFilterInStock", "in-stock"]
]) {
  assert.match(productsHtml, new RegExp(`id="${id}"[^>]*data-quick-filter="${filter}"`));
}
assert.match(productsHtml, /id="quickFiltersClear"[^>]*hidden/);
assert.match(productsHtml, /data-i18n="p93_quick_filters"/);
assert.match(productsHtml, /id="openMobileFilters"[^>]*aria-controls="productsFilterPanel"/);
assert.match(productsHtml, /id="applyMobileFilters"/);
assert.match(productsHtml, /id="mobileFiltersBackdrop"[^>]*hidden/);
assert.match(productsHtml, /id="productsFilterPanel"[^>]*aria-labelledby="productsFilterTitle"/);
assert.match(theme, /@media \(max-width: 768px\)[\s\S]*?\.products-main \.results-layout #productsFilterPanel\.is-mobile-open/);
assert.match(theme, /#mobileFiltersBackdrop\[hidden\]/);
assert.match(productsJs, /setMobileFiltersOpen/);
assert.match(productsJs, /event\.key === "Escape"[\s\S]*?setMobileFiltersOpen\(false\)/);
assert.match(productsJs, /document\.activeElement === dialogTitle/);
assert.match(productsJs, /params\.get\("q"\)/, "initial quick filtering must preserve existing q query support");
assert.match(productsJs, /params\.get\("category"\)/, "initial quick filtering must preserve existing category query support");
assert.match(productsHtml, /products\.js\?v=20261218b/);
assert.match(homeHtml, /script\.js\?v=20261221a/);

const marker = "var PHASE93_SEARCH_FILTERS_I18N = ";
const start = translationsSource.indexOf(marker);
assert.notEqual(start, -1, "translations.js must define the Phase 93 locale dictionary");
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
assert.ok(objectEnd > objectStart, "Phase 93 locale dictionary must be complete");
const dictionary = new Function(`return (${translationsSource.slice(objectStart, objectEnd + 1)});`)();
const locales = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const keys = [
  "p93_quick_filters",
  "p93_filter_today_deals",
  "p93_filter_rating_4",
  "p93_filter_under_5000",
  "p93_filter_under_25000",
  "p93_filter_in_stock",
  "p93_clear_filters",
  "p93_filters_sort",
  "p93_apply_filters",
  "p93_close_filters",
  "p93_search_rating_aria",
  "p93_search_category_aria"
];
for (const locale of locales) {
  assert.ok(dictionary[locale], `Phase 93 translations must include ${locale}`);
  for (const key of keys) {
    assert.equal(typeof dictionary[locale][key], "string", `${locale} must define ${key}`);
    assert.ok(dictionary[locale][key].trim(), `${locale}.${key} must not be empty`);
  }
  assert.ok(dictionary[locale].p93_search_rating_aria.includes("{rating}"), `${locale} rating label must include its value`);
  assert.ok(dictionary[locale].p93_search_category_aria.includes("{category}"), `${locale} category label must include its value`);
}

const htmlFiles = fs.readdirSync(root).filter((file) => file.endsWith(".html"));
for (const file of htmlFiles) {
  const html = read(file);
  if (html.includes("shared-search.js")) {
    assert.match(html, /shared-search\.js\?v=20261218a/, `${file} must load the refreshed shared search renderer`);
  }
  if (html.includes("shared-search.css")) {
    assert.match(html, /shared-search\.css\?v=20261218a/, `${file} must load refreshed shared search styles`);
  }
}

console.log("Phase 93 visual search and quick-filter contract passed.");
