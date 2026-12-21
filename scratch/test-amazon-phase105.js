const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const html = read("index.html");
const theme = read("amazon-theme.css");
const inline = read("index-inline.css");
const styles = read("styles.css");
const script = read("script.js");
const homepageProducts = read("homepage-products.js");
const promoBanners = read("promo-banners.js");

// ---------------------------------------------------------------------------
// 1. Hero carousel: high-resolution art, responsive srcset and LCP priority
// ---------------------------------------------------------------------------
const heroImgs = [...html.matchAll(/<img\b[^>]*w=1600[^>]*>/gi)].map((m) => m[0]);
assert.equal(heroImgs.length, 3, "index.html must keep exactly three high-resolution hero banners");
for (const tag of heroImgs) {
  assert.match(tag, /\?w=1600&q=85/, "hero banner src must request w=1600&q=85");
  assert.match(
    tag,
    /srcset="[^"]*w=800&q=80 800w[^"]*w=1200&q=85 1200w[^"]*w=1600&q=85 1600w"/,
    "hero banners must ship the 800/1200/1600 responsive srcset"
  );
  assert.match(tag, /sizes="[^"]+"/, "hero banners must declare a sizes attribute");
  assert.match(tag, /loading="eager"/, "hero banners must stay eager for LCP");
  assert.match(tag, /decoding="async"/, "hero banners must decode asynchronously");
  assert.match(tag, /width="1600"/, "hero banners must declare the 1600px intrinsic width");
  assert.match(tag, /height="1200"/, "hero banners must declare the 1200px intrinsic height");
}
assert.match(heroImgs[0], /fetchpriority="high"/, "the first hero banner must carry fetchpriority=high");

// ---------------------------------------------------------------------------
// 2. No legacy low-resolution homepage image URLs remain
// ---------------------------------------------------------------------------
for (const needle of ["w=600&q=80", "w=300&q=80", "w=150&q=80", "w=160&q=80", "w=400&q=80"]) {
  assert.equal(html.includes(needle), false, `index.html must not retain the legacy low-res URL ${needle}`);
}
for (const needle of ["w=250&q=80", "w=300&q=80", "w=400&q=80"]) {
  assert.equal(homepageProducts.includes(needle), false, `homepage-products.js must not retain ${needle}`);
}
assert.ok(
  (homepageProducts.match(/w=450&q=85/g) || []).length >= 20,
  "homepage-products.js fallback catalog must request w=450&q=85 imagery"
);
assert.equal(script.includes("w=1800"), false, "script.js hero backdrops must no longer request w=1800");
assert.ok(script.includes("function upgradeHomeImageUrl("), "script.js must expose the high-res URL upgrader");
assert.ok(
  (script.match(/w=1600&q=85/g) || []).length >= 8,
  "script.js hero backdrop map must request w=1600&q=85"
);
assert.ok(script.includes('width="450" height="450"'), "script.js shelf cards must declare 450px intrinsic media");
assert.ok(promoBanners.includes("'1600'") && promoBanners.includes("'1200'"), "promo-banners.js managed slides must default to 1600x1200 media");

// Homepage static tiers: 500px for quad/category tiles, 450px for rails and history.
assert.ok((html.match(/w=500&q=85/g) || []).length >= 24, "quad and department tiles must request w=500&q=85");
assert.ok((html.match(/w=450&q=85/g) || []).length >= 12, "deal, keep-shopping and history images must request w=450&q=85");

// ---------------------------------------------------------------------------
// 3. Hero geometry: 520px desktop stage, smooth fade and 90px quad overlap
// ---------------------------------------------------------------------------
assert.match(theme, /\.hero-carousel\s*\{[^}]*min-height:\s*520px/, "amazon-theme.css must keep the 520px hero stage");
assert.match(
  theme,
  /\.hero-slide\s*\{[^}]*min-height:\s*440px\s*!important;[^}]*height:\s*520px\s*!important;[^}]*max-height:\s*520px\s*!important;[^}]*padding:\s*1\.5rem 2rem 5\.5rem 2rem\s*!important;/s,
  "desktop hero slides must lock to the 480-540px target band (520px)"
);
assert.match(
  theme,
  /\.hero-carousel\.hero-carousel--amazon::after\s*\{[^}]*height:\s*220px\s*!important;[^}]*linear-gradient\(to bottom, rgba\(227,\s*230,\s*230,\s*0\) 0%, rgba\(227,\s*230,\s*230,\s*0\.35\) 45%, #e3e6e6 100%\)\s*!important;/s,
  "hero bottom fade must smoothly blend into the #e3e6e6 storefront canvas"
);
assert.match(
  theme,
  /@media \(max-width: 900px\)\s*\{\s*\.hero-carousel\.hero-carousel--amazon::after\s*\{\s*height:\s*60px\s*!important;/s,
  "mobile hero fade must shrink to 60px"
);
assert.match(
  theme,
  /\.amz-hero-quad-grid\s*\{[^}]*position:\s*relative\s*!important;[^}]*z-index:\s*6\s*!important;[^}]*margin:\s*-90px auto 24px\s*!important;/s,
  "desktop category spotlight grid must overlap the hero by 90px and stack above the fade"
);
assert.match(
  theme,
  /@media \(max-width: 900px\)\s*\{[\s\S]*?\.amz-hero-quad-grid\s*\{[^}]*margin:\s*16px auto 24px\s*!important;/,
  "mobile category spotlight grid must clear the hero without negative overlap"
);
assert.match(
  html,
  /<\/section>\s*<!-- Phase 105: Category spotlight cards overlapping the hero carousel -->\s*<section class="amz-hero-quad-grid"[\s\S]*?<\/section>\s*<!-- Phase 86: Customer Trust & Security Strip -->\s*<section class="em-trust-strip"/,
  "category spotlight grid must sit between the hero carousel and the trust strip"
);

// ---------------------------------------------------------------------------
// 4. White studio frames for 4-column quad cards and 2x2 sub-tiles
// ---------------------------------------------------------------------------
assert.match(theme, /\.amz-quad-card\s*\{[^}]*min-height:\s*420px\s*!important;/s, "quad cards must be at least 420px tall");
assert.match(
  theme,
  /\.amz-quad-thumb-wrap\s*\{[^}]*height:\s*150px\s*!important;[^}]*background:\s*#ffffff\s*!important;[^}]*padding:\s*10px\s*!important;[^}]*border:\s*1px solid #e8ebeb\s*!important;[^}]*box-sizing:\s*border-box\s*!important;[^}]*box-shadow:/s,
  "quad sub-tile frames must be 150px white studio boxes with 10px padding, border and elevation"
);
assert.match(
  theme,
  /\.amz-quad-thumb-wrap img,\s*\.amz-quad-grid-inner a img\s*\{[^}]*object-fit:\s*contain\s*!important;[^}]*background:\s*#ffffff\s*!important;/s,
  "quad sub-tile images must use object-fit: contain on white"
);
assert.match(inline, /\.amz-cat-card\s*\{[^}]*min-height:\s*420px;/s, "department shelf cards must be at least 420px tall");
assert.match(
  inline,
  /\.amz-cat-thumb\s*\{[^}]*aspect-ratio:\s*1 \/ 1;[^}]*background:\s*#ffffff;[^}]*padding:\s*10px;[^}]*border:\s*1px solid #e8ebeb;[^}]*box-shadow:[^}]*box-sizing:\s*border-box;/s,
  "department 2x2 tiles must be white studio frames with 10px padding, border and elevation"
);
assert.match(
  inline,
  /\.amz-cat-thumb img\s*\{[^}]*object-fit:\s*contain;[^}]*background:\s*#ffffff;/s,
  "department tile images must use object-fit: contain on white"
);
const quadTileClasses = ["013", "017", "021", "025", "032", "036", "040", "044", "056", "060", "064", "068"];
for (const cls of quadTileClasses) {
  const re = new RegExp(
    `\\.index-inline-style-${cls}\\s*\\{[^}]*height:\\s*150px\\s*!important;[^}]*background:\\s*#ffffff\\s*!important;[^}]*padding:\\s*10px\\s*!important;`
  );
  assert.match(inline, re, `quad sub-tile .index-inline-style-${cls} must be a 150px white padded studio frame`);
}

// ---------------------------------------------------------------------------
// 5. White studio frames for deal, bestseller, browsing-history and keep-shopping rails
// ---------------------------------------------------------------------------
assert.match(
  theme,
  /\.amz-shelf-img-wrap\s*\{[^}]*height:\s*200px\s*!important;[^}]*background:\s*#ffffff\s*!important;[^}]*padding:\s*10px\s*!important;[^}]*border:\s*1px solid #e8ebeb\s*!important;/s,
  "shelf image stages must be 200px white studio frames with 10px padding and a border"
);
assert.match(
  theme,
  /\.amz-shelf-img-wrap img\s*\{[^}]*width:\s*100%\s*!important;[^}]*height:\s*100%\s*!important;[^}]*object-fit:\s*contain\s*!important;[^}]*background:\s*#ffffff\s*!important;/s,
  "shelf images must fill the white frame with object-fit: contain"
);
assert.match(
  theme,
  /#homeBrowsingHistoryRow \.amz-history-card,\s*#homeBrowsingHistoryRow > a\s*\{[^}]*flex:\s*0 0 190px\s*!important;[^}]*min-height:\s*300px\s*!important;[^}]*border-radius:\s*8px\s*!important;[^}]*padding:\s*12px\s*!important;[^}]*box-shadow:/s,
  "browsing history cards must be enlarged white framed cards"
);
for (const cls of ["088", "091", "094", "097"]) {
  assert.match(
    inline,
    new RegExp(
      `\\.index-inline-style-${cls}\\s*\\{[^}]*height:\\s*200px\\s*!important;[^}]*object-fit:\\s*contain\\s*!important;[^}]*background:\\s*#ffffff\\s*!important;[^}]*padding:\\s*12px\\s*!important;`
    ),
    `keep-shopping image .index-inline-style-${cls} must be a 200px white padded studio frame`
  );
}
assert.match(
  inline,
  /\.index-inline-style-103\s*\{[^}]*height:\s*200px\s*!important;[^}]*object-fit:\s*contain\s*!important;[^}]*background:\s*#ffffff\s*!important;[^}]*padding:\s*10px\s*!important;/,
  "deal strip images must be 200px white studio frames"
);
for (const cls of ["122", "129", "136", "143", "150", "157", "164", "171"]) {
  assert.match(
    inline,
    new RegExp(
      `\\.index-inline-style-${cls}\\s*\\{[^}]*height:\\s*200px\\s*!important;[^}]*background:\\s*#ffffff\\s*!important;[^}]*padding:\\s*10px\\s*!important;`
    ),
    `browsing history stage .index-inline-style-${cls} must be a 200px white padded frame`
  );
}
for (const cls of ["123", "130", "137", "144", "151", "158", "165", "172"]) {
  assert.match(
    inline,
    new RegExp(`\\.index-inline-style-${cls}\\s*\\{[^}]*object-fit:\\s*contain\\s*!important;[^}]*background:\\s*#ffffff\\s*!important;`),
    `browsing history image .index-inline-style-${cls} must be contained on white`
  );
}

// ---------------------------------------------------------------------------
// 6. Fallback renderers and skeleton loading
// ---------------------------------------------------------------------------
assert.ok(
  (homepageProducts.match(/height:\s*200px/g) || []).length >= 3,
  "homepage-products.js fallback cards must reserve 200px image stages"
);
assert.ok(homepageProducts.includes("em-hp-history-frame"), "homepage-products.js history cards must use the white studio frame class");
assert.ok(
  (homepageProducts.match(/width="450" height="450"/g) || []).length >= 5,
  "homepage-products.js fallback images must declare 450px intrinsic dimensions"
);
assert.match(styles, /\.em-skeleton-img\s*\{[^}]*height:\s*200px;[^}]*aspect-ratio:\s*1;/s, "skeleton image block must match the 200px image stage");
assert.match(styles, /@keyframes em-skeleton-shimmer/, "skeleton shimmer animation must remain defined");
assert.match(
  styles,
  /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.em-skeleton-block\s*\{[^}]*animation:\s*none;/,
  "skeleton shimmer must respect reduced motion"
);
assert.match(script, /function renderHomeShelfSkeleton[\s\S]*?em-skeleton-card/, "homepage shelves must render skeleton cards while loading");
assert.equal(
  /em-skeleton-card[\s\S]{0,400}product-placeholder\.svg/.test(script),
  false,
  "skeleton cards must not flash a raw SVG placeholder"
);

// ---------------------------------------------------------------------------
// 7. Phase 105 audit harness must remain available for re-verification
// ---------------------------------------------------------------------------
assert.ok(
  fs.existsSync(path.join(root, "scratch", "phase105-visual-benchmark-audit.js")),
  "Phase 105 visual benchmark audit script must be present"
);

console.log("Phase 105 homepage image sizing & white-background studio frames contract passed.");
