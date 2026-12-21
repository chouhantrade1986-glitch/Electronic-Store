const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const html = read("index.html");
const script = read("script.js");
const styles = read("styles.css");
const amazonTheme = read("amazon-theme.css");
const translations = read("translations.js");

assert.match(
  html,
  /<\/section>\s*<!-- Phase 105: Category spotlight cards overlapping the hero carousel -->\s*<section class="amz-hero-quad-grid"[\s\S]*?<\/section>\s*<!-- Phase 86: Customer Trust & Security Strip -->\s*<section class="em-trust-strip"/,
  "the category spotlight grid must sit between the hero carousel and the ElectroMart trust strip"
);
assert.equal((html.match(/class="em-trust-pillar"/g) || []).length, 4, "the trust strip must contain four pillars");

const quadGridStart = amazonTheme.indexOf(".amz-hero-quad-grid {");
const quadGridEnd = amazonTheme.indexOf("/* Amazon Quad Card Styling */", quadGridStart);
assert.ok(quadGridStart >= 0 && quadGridEnd > quadGridStart, "the category spotlight grid styles must be defined");
const quadGridStyles = amazonTheme.slice(quadGridStart, quadGridEnd);
assert.match(quadGridStyles, /margin:\s*-90px\s+auto\s+24px\s*!important;/, "Phase 105 category cards must overlap the hero carousel by 90px on desktop");
assert.match(quadGridStyles, /z-index:\s*6\s*!important;/, "overlapping category cards must stack above the hero fade");
assert.match(quadGridStyles, /@media \(max-width: 900px\)[\s\S]*?margin:\s*16px\s+auto\s+24px\s*!important;/, "mobile category cards must clear the hero without negative overlap");

const trustDictionary = translations.match(/var PHASE86_STORE_TRUST_I18N = \{([\s\S]*?)\n\};/);
assert.ok(trustDictionary, "translations.js must define the Phase 86 trust dictionary");
const locales = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const trustKeys = [
  "p86_trust_heading",
  "p86_trust_genuine_title",
  "p86_trust_gst_title",
  "p86_trust_secure_title",
  "p86_trust_replacement_title"
];
for (const locale of locales) {
  assert.match(trustDictionary[1], new RegExp(`\\b${locale}:\\s*\\{`), `${locale} trust translations must exist`);
}
for (const key of trustKeys) {
  assert.equal(
    (trustDictionary[1].match(new RegExp(`\\b${key}:`, "g")) || []).length,
    locales.length,
    `${key} must be translated in all 11 languages`
  );
}

for (const shelfId of ["homeDealsGrid", "homeTopPicksGrid", "homeBestsellingRail"]) {
  assert.ok(script.includes(`"${shelfId}"`), `${shelfId} must receive loading placeholders and guaranteed cards`);
}
assert.match(script, /fetch\(`\$\{API_BASE_URL\}\/products\?status=active`\)/, "the homepage must hydrate from the active product API");
assert.match(script, /function renderHomeShelfSkeleton[\s\S]*?em-skeleton-card/, "the homepage must show skeleton cards while loading");
assert.match(script, /function renderGuaranteedHomeShelves[\s\S]*?homeShelfCardMarkup/, "the homepage must refill its shelves from product data");
assert.match(script, /function homeShelfCardMarkup[\s\S]*?<img src="\$\{safeImage\}"/, "homepage cards must render product images");
assert.match(script, /amz-shelf-stars[\s\S]*?toFixed\(1\)/, "homepage cards must render product ratings");
assert.match(script, /<sup>&#8377;<\/sup>\$\{price\.toLocaleString\("en-IN"\)\}/, "homepage cards must render INR prices");
assert.match(script, /onclick="addToCart\(/, "homepage cards must have working Add to Cart controls");

assert.match(
  html,
  /id="quickViewModal"[^>]*aria-hidden="true"[^>]*\shidden(?:\s|>)/,
  "the quick-view modal must start hidden and inaccessible"
);
assert.match(
  html,
  /id="quickViewImage"[^>]*src="product-placeholder\.svg"/,
  "the hidden quick-view image must have a valid placeholder before opening"
);

const legacyCopyrights = /©\s*(?:1996-2026|2026,?\s*ElectroMart(?:\.in|\.com),?\s*Inc\.)/i;
for (const file of fs.readdirSync(root).filter((entry) => entry.endsWith(".html"))) {
  assert.doesNotMatch(read(file), legacyCopyrights, `${file} must not retain the legacy copyright`);
}
const copyright = "© 2026 ElectroMart Retail Pvt. Ltd. All rights reserved.";
assert.ok(read("footer.js").includes(copyright), "the shared footer must use the updated ElectroMart copyright");
assert.ok(read("script.js").includes(copyright), "the homepage fallback footer copy must use the updated copyright");
assert.ok(read("translations.js").includes(copyright), "translated footers must use the updated copyright");

for (const selector of [".em-trust-strip", ".em-trust-pillar", ".em-skeleton-card"]) {
  assert.ok(styles.includes(selector), `styles.css must style ${selector}`);
}
assert.match(styles, /prefers-reduced-motion/, "skeleton motion must respect reduced-motion preferences");

console.log("Phase 86 storefront polish contract passed.");
