// Phase 67 — Video audit UI polish contract.
// Locks the four recording-verified fixes end-to-end:
//   1. 'All' drawer close (×) is fully visible right of the 365px panel in LTR and RTL.
//   2. cart.html keeps one consolidated Amazon-style summary rail at >= 960px.
//   3. Printers & Ink quad-box ships four bright, distinct catalog product thumbnails.
//   4. #keepShoppingGrid spans the full shelf width with repeat(auto-fit, minmax(210px, 1fr)).
// Also verifies 100% pure ElectroMart branding and 11-language label coverage.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const visibleText = (html) =>
  html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');

const theme = read('amazon-theme.css');
const header = read('header.js');
const indexHtml = read('index.html');
const indexInline = read('index-inline.css');
const cartHtml = read('cart.html');
const cartCss = read('cart.css');
const translations = read('translations.js');

// ===========================================================================
// 1. 'All' drawer close (×) button — unclipped, above the drawer, LTR + RTL
// ===========================================================================
assert.ok(header.includes('id="deptMainPanel"'), 'header.js must render #deptMainPanel');
assert.ok(header.includes('id="deptClose"'), 'header.js must render the floating #deptClose button');
assert.ok(
  header.includes('if (deptClose && deptClose.parentNode !== document.body) document.body.appendChild(deptClose);'),
  'header.js must lift #deptClose to <body> so no ancestor can clip it'
);
assert.ok(
  header.includes('id="deptCloseInside"'),
  'header.js must keep the inside close button as the mobile fallback'
);

const drawerRule = theme.match(/(?:^|\n)\.dept-sidebar\s*\{([^}]*)\}/);
assert.ok(drawerRule, 'amazon-theme.css must style the .dept-sidebar drawer');
assert.match(drawerRule[1], /width:\s*365px\s*!important;/, 'the All drawer must stay 365px wide');
assert.match(drawerRule[1], /left:\s*0\s*!important;/, 'LTR drawer must slide in from the left');
const drawerZ = drawerRule[1].match(/z-index:\s*(\d+)/);
assert.ok(drawerZ, 'the All drawer must declare a z-index');

const closeRule = theme.match(/(?:^|\n)\.dept-close-btn\s*\{([^}]*)\}/);
assert.ok(closeRule, 'amazon-theme.css must style .dept-close-btn');
const closeCss = closeRule[1];
assert.match(closeCss, /position:\s*fixed\s*!important;/, '#deptClose must stay viewport-fixed');
assert.match(closeCss, /top:\s*14px\s*!important;/, 'LTR #deptClose must sit at top: 14px');
assert.match(closeCss, /left:\s*376px\s*!important;/, 'LTR #deptClose must sit at left: 376px');
assert.match(closeCss, /width:\s*36px\s*!important;/, '#deptClose must be a 36px target');
assert.match(closeCss, /height:\s*36px\s*!important;/, '#deptClose must be a 36px target');
const closeZ = closeCss.match(/z-index:\s*(\d+)/);
assert.ok(closeZ, '#deptClose must declare a z-index');
assert.ok(
  Number(closeZ[1]) > Number(drawerZ[1]),
  `#deptClose z-index (${closeZ[1]}) must sit above the drawer (${drawerZ[1]})`
);
// 376px leaves an 11px gap after the 365px panel; the 36px button ends at 412px,
// so the whole × is on screen without touching the panel.
assert.ok(376 >= 365 && 376 - 365 <= 24, '#deptClose must clear the drawer with a small gap');
assert.ok(376 + 36 <= 1440, '#deptClose must be fully visible on a 1440px desktop viewport');
assert.doesNotMatch(
  closeRule[0],
  /left:\s*380px/,
  'LTR #deptClose must not regress to the clipping left: 380px offset'
);

const rtlClose = theme.match(/html\[dir="rtl"\]\s+\.dept-close-btn\s*\{[^}]*\}/s);
assert.ok(rtlClose, 'amazon-theme.css must mirror #deptClose for html[dir="rtl"]');
assert.match(rtlClose[0], /left:\s*auto\s*!important;/, 'RTL #deptClose must reset left to auto');
assert.match(rtlClose[0], /right:\s*376px\s*!important;/, 'RTL #deptClose must sit at right: 376px');
assert.match(rtlClose[0], /top:\s*14px\s*!important;/, 'RTL #deptClose must stay at top: 14px');

// ===========================================================================
// 2. cart.html — one consolidated right-hand summary rail at >= 960px
// ===========================================================================
assert.equal(
  (cartHtml.match(/<aside class="cart-summary">/g) || []).length,
  1,
  'cart.html must render exactly one summary rail'
);
const railStart = cartHtml.indexOf('<aside class="cart-summary">');
const railEnd = cartHtml.indexOf('</aside>', railStart);
assert.ok(railStart !== -1 && railEnd > railStart, 'the cart summary rail must be a closed <aside>');
const rail = cartHtml.slice(railStart, railEnd);

for (const token of [
  'id="summaryItems"',
  'id="totalValue"',
  'class="delivery-box"',
  'class="coupon-box"',
  'data-i18n="order_summary"',
  'id="subtotalValue"',
  'id="shippingValue"',
  'id="orderTotalValue"'
]) {
  assert.ok(rail.includes(token), `the consolidated summary rail must contain ${token}`);
}

for (const block of ['delivery-box', 'coupon-box']) {
  const occurrences = (cartHtml.match(new RegExp(`class="${block}"`, 'g')) || []).length;
  assert.equal(occurrences, 1, `cart.html must render exactly one ${block} block (found ${occurrences})`);
}
assert.equal(
  (cartHtml.match(/data-i18n="order_summary"/g) || []).length,
  1,
  'cart.html must render exactly one Order Summary block'
);
assert.ok(
  !cartHtml.slice(0, railStart).includes('data-i18n="order_summary"'),
  'no Order Summary block may stack under the empty cart listing'
);
// The bottom subtotal is the Amazon-style listing row, not a second summary rail.
const bottomSubtotal = cartHtml.slice(cartHtml.indexOf('id="cartBottomSubtotal"'), railStart);
assert.ok(
  bottomSubtotal.includes('id="cartBottomSubtotalValue"') &&
    !bottomSubtotal.includes('delivery-box') &&
    !bottomSubtotal.includes('coupon-box'),
  'the listing subtotal row must not duplicate delivery/coupon/order summary blocks'
);

for (const [name, cssText] of [
  ['amazon-theme.css', theme],
  ['cart.css', cartCss]
]) {
  const main = cssText.match(/(?:^|\n)\.cart-main\s*\{([^}]*)\}/);
  assert.ok(main, `${name} must define .cart-main`);
  assert.match(
    main[1],
    /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+320px/,
    `${name} .cart-main must be the 2-column 1fr / 320px rail on desktop`
  );
  assert.doesNotMatch(main[1], /340px/, `${name} .cart-main must not regress to the 340px rail`);
  assert.match(
    cssText,
    /@media \(max-width: 959px\)[\s\S]*?\.cart-main\s*\{[^}]*grid-template-columns:\s*1fr/s,
    `${name} must stack the cart only below 960px`
  );
  assert.doesNotMatch(
    cssText,
    /@media \(max-width: (?:992|1080)px\)\s*\{\s*\.cart-main\s*\{/s,
    `${name} must not collapse the cart rail at 992/1080px`
  );
}

// --- 2b. Header cart count badge — high-contrast pill above the basket -----
for (const file of ['header.html', 'header.js']) {
  assert.ok(
    read(file).includes('<span id="cartCount" class="cart-count-badge">0</span>'),
    `${file} must render the cart count badge inside the cart icon container`
  );
}

const badgeRule = theme.match(
  /\.cart-link #cartCount,\s*\.cart-icon-container #cartCount,\s*\.cart-count-badge\s*\{([^}]*)\}/
);
assert.ok(badgeRule, 'amazon-theme.css must style the header cart count badge');
const badgeCss = badgeRule[1];
for (const [prop, value] of [
  ['background', '#f08804'],
  ['color', '#111111'],
  ['font-weight', '800'],
  ['font-size', '14px'],
  ['line-height', '1'],
  ['min-width', '20px'],
  ['height', '20px'],
  ['border-radius', '999px'],
  ['z-index', '5']
]) {
  assert.match(
    badgeCss,
    new RegExp(`${prop}:\\s*${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*!important;`),
    `the cart badge must set ${prop}: ${value} !important`
  );
}
assert.match(badgeCss, /padding:\s*2px 5px\s*!important;/, 'the cart badge must use 2px 5px padding');
assert.match(badgeCss, /border:\s*2px solid #131921\s*!important;/, 'the cart badge must use a 2px #131921 ring');
assert.doesNotMatch(badgeCss, /background:\s*transparent/, 'the cart badge must not be transparent');
assert.match(badgeCss, /position:\s*absolute\s*!important;/, 'the cart badge must float over the icon container');
assert.match(badgeCss, /width:\s*auto\s*!important;/, '10+ must widen the pill instead of overflowing a fixed width');
assert.match(badgeCss, /display:\s*inline-flex\s*!important;/, 'the cart badge must centre its digits');
assert.match(badgeCss, /align-items:\s*center\s*!important;/, 'the cart badge must vertically centre its digits');
assert.match(badgeCss, /justify-content:\s*center\s*!important;/, 'the cart badge must horizontally centre its digits');
assert.match(badgeCss, /box-sizing:\s*content-box\s*!important;/, 'the 20px pill must exclude border/padding so digits stay sharp');
const badgeTop = badgeCss.match(/top:\s*(-?\d+px)\s*!important;/);
assert.ok(badgeTop && Number.parseInt(badgeTop[1], 10) < 0, 'the cart badge must lift above the basket rim');
assert.match(badgeCss, /left:\s*\d+px\s*!important;/, 'LTR cart badge must be horizontally positioned');

const rtlBadge = theme.match(
  /html\[dir="rtl"\]\s+\.cart-link #cartCount,\s*html\[dir="rtl"\]\s+\.cart-icon-container #cartCount,\s*html\[dir="rtl"\]\s+\.cart-count-badge\s*\{[^}]*\}/s
);
assert.ok(rtlBadge, 'amazon-theme.css must mirror the cart badge for html[dir="rtl"]');
assert.match(rtlBadge[0], /left:\s*auto\s*!important;/, 'RTL cart badge must reset left to auto');
assert.match(rtlBadge[0], /right:\s*\d+px\s*!important;/, 'RTL cart badge must anchor from the right');

// The mobile header keeps the badge visible; only the "Cart" word is hidden.
assert.match(
  theme,
  /\.top-nav \.nav-actions \.cart-text\s*\{\s*display:\s*none\s*!important;/,
  'the 600px header must hide only the Cart label'
);
assert.doesNotMatch(
  theme,
  /\.cart-count-badge[^{]*\{[^}]*display:\s*none/,
  'the cart count badge must stay visible on 390px mobile headers'
);

// Phase 68 mobile header: two rows so the cart (and its pill) never leave the viewport.
const mobileFix = theme.match(
  /@media \(max-width: 600px\)\s*\{\s*\.site-header \.top-nav\.shared-search-ready,[\s\S]*?#headerContainer \{\s*min-height:\s*136px !important;\s*\}\s*\}/
);
assert.ok(mobileFix, 'amazon-theme.css must restore the two-row header at 390px');
assert.match(mobileFix[0], /flex-wrap:\s*wrap\s*!important;/, 'the 390px header must wrap into two rows');
assert.match(
  mobileFix[0],
  /\.top-nav \.deliver-btn\s*\{\s*width:\s*auto\s*!important;\s*min-width:\s*0\s*!important;/,
  'the location button must stop forcing the 100% mobile width'
);
assert.match(
  mobileFix[0],
  /\.top-nav \.nav-actions\s*\{[^}]*width:\s*auto\s*!important;/,
  'the nav actions must shrink to their icons instead of a 100% grid'
);
assert.match(
  mobileFix[0],
  /order:\s*10\s*!important;[\s\S]*?flex:\s*1 1 100%\s*!important;/,
  'the search bar must claim the second mobile row'
);
assert.match(
  mobileFix[0],
  /#headerContainer\s*\{\s*min-height:\s*136px !important;/,
  'the 390px header height must be reserved before header injection'
);

// ===========================================================================
// 3. Printers & Ink quad-box — four distinct, bright catalog thumbnails
// ===========================================================================
const printerCardStart = indexHtml.indexOf('data-i18n="cat_printers_ink"');
assert.ok(printerCardStart !== -1, 'index.html must render the Printers & Ink shelf card');
const printerCard = indexHtml.slice(printerCardStart, indexHtml.indexOf('</article>', printerCardStart));
assert.equal(
  (printerCard.match(/class="amz-cat-tile"/g) || []).length,
  4,
  'Printers & Ink must keep exactly four quad tiles'
);

const printerTiles = [
  { alt: 'Ink Tank Printers', asset: '9db3dd_4edeec931cdc47fcb6b6f77724c831fb' },
  { alt: 'Laser Printers', asset: '9db3dd_313e39ed3a4c4a109546aab8efd3fe7f' },
  { alt: 'All-in-One Printers', asset: '9db3dd_2b4683351d09441892bf61e919b969a1' },
  { alt: 'Ink and Toner', asset: '9db3dd_37814211037443d494e8230c7bab58f5' }
];
const printerSources = new Set();
for (const tile of printerTiles) {
  const tag = printerCard.match(new RegExp(`<img[^>]+alt="${tile.alt}"[^>]*>`));
  assert.ok(tag, `Printers & Ink must render the ${tile.alt} thumbnail`);
  assert.ok(tag[0].includes(tile.asset), `${tile.alt} must use the verified catalog asset ${tile.asset}`);
  assert.match(tag[0], /loading="lazy"/, `${tile.alt} must stay lazy-loaded`);
  assert.match(tag[0], /decoding="async"/, `${tile.alt} must stay async-decoded`);
  assert.match(
    tag[0],
    /onerror="[^"]*product-placeholder\.svg/,
    `${tile.alt} must fall back to product-placeholder.svg`
  );
  const src = tag[0].match(/src="([^"]+)"/);
  assert.ok(src, `${tile.alt} must declare a src`);
  assert.match(src[1], /^https:\/\/static\.wixstatic\.com\/media\//, `${tile.alt} must use a catalog CDN image`);
  printerSources.add(src[1]);
}
assert.equal(printerSources.size, 4, 'the four printer thumbnails must all be distinct images');

for (const retired of ['photo-1612817159949-195b6eb9e31a', 'photo-1622434641406-a158123450f9']) {
  assert.ok(
    !printerCard.includes(retired),
    `Printers & Ink must not reuse the dark/duplicated photo ${retired}`
  );
}

// ===========================================================================
// 4. #keepShoppingGrid — full-width responsive card grid
// ===========================================================================
assert.ok(indexHtml.includes('id="keepShoppingGrid"'), 'index.html must expose #keepShoppingGrid');
const keepRule = indexInline.match(/\.index-inline-style-086\s*\{[^}]*\}/s);
assert.ok(keepRule, 'index-inline.css must style the keep-shopping container');
assert.match(keepRule[0], /display:\s*grid\s*!important/, '#keepShoppingGrid must be a grid');
assert.match(
  keepRule[0],
  /grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(210px,\s*1fr\)\)\s*!important/,
  '#keepShoppingGrid must use repeat(auto-fit, minmax(210px, 1fr))'
);
assert.match(keepRule[0], /width:\s*100%|grid-template-columns/, '#keepShoppingGrid must span the container width');
assert.doesNotMatch(keepRule[0], /overflow-x:\s*auto/, '#keepShoppingGrid must not scroll horizontally');
assert.doesNotMatch(indexInline, /flex:\s*0 0 160px/, 'keep-shopping tiles must not stay pinned at 160px');

const keepStart = indexHtml.indexOf('id="keepShoppingGrid"');
const keepGrid = indexHtml.slice(keepStart, indexHtml.indexOf('</section>', keepStart));
assert.equal(
  (keepGrid.match(/<a href=/g) || []).length,
  4,
  '#keepShoppingGrid must render four spanning cards'
);
assert.equal(
  (keepGrid.match(/loading="lazy"/g) || []).length,
  4,
  'every keep-shopping thumbnail must stay lazy-loaded'
);
for (const tileClass of ['index-inline-style-087', 'index-inline-style-090', 'index-inline-style-093', 'index-inline-style-096']) {
  const rule = indexInline.match(new RegExp(`\\.${tileClass}\\s*\\{[^}]*\\}`, 's'));
  assert.ok(rule, `index-inline.css must style ${tileClass}`);
  assert.match(rule[0], /width:\s*100%\s*!important;/, `${tileClass} must fill its grid cell`);
  assert.match(rule[0], /min-width:\s*0\s*!important;/, `${tileClass} must shrink inside the grid`);
}

// ===========================================================================
// 5. 11-language label coverage for the polished surfaces
// ===========================================================================
for (const key of [
  'cat_printers_ink',
  'item_ink_tank',
  'item_laser_printers',
  'item_all_in_one',
  'item_ink_toner',
  'keep_shopping_for',
  'cat_gaming_laptops',
  'cat_smartphones_acc',
  'cat_wireless_audio',
  'cat_smartwatches'
]) {
  const occurrences = translations.split(`${key}:`).length - 1;
  assert.ok(occurrences >= 11, `${key} must be translated in all 11 languages (found ${occurrences})`);
}

// ===========================================================================
// 6. Brand safety on the touched customer-facing pages
// ===========================================================================
for (const file of ['index.html', 'cart.html']) {
  assert.doesNotMatch(
    visibleText(read(file)),
    /\b(amazon|flipkart|walmart|snapdeal|meesho|ajio)\b/i,
    `${file} must stay 100% pure ElectroMart in customer-visible text`
  );
}

// ===========================================================================
// 7. Release docs record Phase 67 and the 101/101 suite score
// ===========================================================================
const status = read('PROJECT_STATUS.md');
assert.ok(status.includes('Phase 67'), 'PROJECT_STATUS.md must record the Phase 67 UI polish');
assert.ok(
  status.includes('101 / 101') || status.includes('101/101'),
  'PROJECT_STATUS.md must record the 101/101 frontend suite score'
);
assert.ok(status.includes('276 / 276'), 'PROJECT_STATUS.md must record 276/276 combined checks');

const agentInstructions = read('AGENT_INSTRUCTIONS.md');
assert.ok(agentInstructions.includes('Phase 67'), 'AGENT_INSTRUCTIONS.md must document Phase 67');
assert.ok(
  agentInstructions.includes('101/101') || agentInstructions.includes('101 / 101'),
  'AGENT_INSTRUCTIONS.md must record the 101/101 suite score'
);

console.log('Phase 67 video audit UI polish: all checks passed.');
