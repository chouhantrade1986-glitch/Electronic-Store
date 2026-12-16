/* ==========================================================================
   Phase 85 - Loyalty rewards ledger + wishlist price-drop (frontend contract)
   --------------------------------------------------------------------------
   Verifies the storefront wiring without a browser:

     1. Backend ships the append-only loyalty ledger, authenticated no-store
        balance route with IDOR guard, order redemption/refund and delivered
        earn hooks.
     2. Wishlist saves a price snapshot on every add path and renders an
        explicit "Price Dropped by Rs X!" callout when the current catalog
        price is lower than the saved price.
     3. Checkout and Account surface a subtle ElectroMart Loyalty Points pill;
        checkout can redeem points in one click and sends only the points
        count (`loyaltyPointsToRedeem`) to the server.
     4. All 11 Indian languages ship every Phase 85 label with placeholders.
     5. No third-party marketplace branding leaks into customer-visible copy.
   ========================================================================== */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const projectDir = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(projectDir, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(projectDir, file));

console.log('==================================================');
console.log('Phase 85 - Loyalty Rewards & Wishlist Price Drop Contract');
console.log('==================================================');

const FORBIDDEN_VISIBLE_BRAND_REGEX = /\b(amazon|amazons)\b|एमेज़ॉन|एमाज़ॉन|அமேசான்|అమెజాన్|ಅಮೆಜಾನ್|ആമസോൺ|আমাজন|ॲमेझॉन|ایمیزون|ਅਮੇਜ਼ਨ|એમેઝોન/i;

/* --------------------------------------------------------------------------
   1. Backend ledger, balance route, order/admin integration
   -------------------------------------------------------------------------- */
assert(exists('backend/src/lib/loyaltyLedger.js'), 'loyaltyLedger.js must exist');
assert(exists('backend/src/routes/loyaltyRoutes.js'), 'loyaltyRoutes.js must exist');

const ledgerJs = read('backend/src/lib/loyaltyLedger.js');
const loyaltyRoutesJs = read('backend/src/routes/loyaltyRoutes.js');
const serverJs = read('backend/src/server.js');
const dbJs = read('backend/src/lib/db.js');
const priceIntegrityJs = read('backend/src/lib/priceIntegrity.js');
const orderRoutesJs = read('backend/src/routes/orderRoutes.js');
const adminRoutesJs = read('backend/src/routes/adminRoutes.js');
const cacheHeadersJs = read('backend/src/middleware/cacheHeaders.js');

[
  'LOYALTY_LEDGER_COLLECTION',
  'calculateEarnedPoints',
  'calculateLoyaltyDiscount',
  'calculateMaxRedeemablePoints',
  'validateLoyaltyRedemption',
  'creditLoyaltyForDeliveredOrder',
  'redeemLoyaltyPointsForOrder',
  'refundLoyaltyForCancelledOrder',
  'getLoyaltyBalance',
  'getLoyaltySummary'
].forEach((token) => {
  assert(ledgerJs.includes(token), `loyaltyLedger.js must expose ${token}`);
});
assert(/LOYALTY_EARN_RUPEES_PER_POINT\s*=\s*100/.test(ledgerJs), 'earn rate must be 1 point per Rs 100');
assert(/LOYALTY_REDEMPTION_INR_PER_POINT\s*=\s*1/.test(ledgerJs), 'redemption value must be 1 point = Rs 1');
assert(/LOYALTY_MAX_REDEMPTION_SUBTOTAL_SHARE\s*=\s*0\.20?/.test(ledgerJs), 'redemption cap must be 20% of subtotal');
assert(ledgerJs.includes('INSUFFICIENT_LOYALTY_POINTS'), 'insufficient balance code must exist');
assert(ledgerJs.includes('LOYALTY_REDEMPTION_LIMIT_CODE'), 'redemption limit code must exist');
assert(ledgerJs.includes('idempotencyKey'), 'ledger entries must carry an idempotency key');
assert(ledgerJs.includes('ledger.push('), 'ledger must be append-only (push only)');

assert(loyaltyRoutesJs.includes('requireAuth'), 'loyalty balance route must require auth');
assert(loyaltyRoutesJs.includes('router.get("/balance"'), 'loyalty route must expose GET /balance');
assert(loyaltyRoutesJs.includes('findForeignIdentityClaim'), 'loyalty route must block foreign userId claims');
assert(loyaltyRoutesJs.includes('FORBIDDEN_RESOURCE_ACCESS') || loyaltyRoutesJs.includes('buildForbiddenResourcePayload'), 'loyalty IDOR must return FORBIDDEN_RESOURCE_ACCESS');
assert(loyaltyRoutesJs.includes('no-store'), 'loyalty balance response must be no-store');
assert(loyaltyRoutesJs.includes('/balance/:userId'), 'loyalty route must guard path userId IDOR');

assert(serverJs.includes('loyaltyRoutes'), 'server.js must import the loyalty router');
assert(/\/api\/loyalty/.test(serverJs), 'server.js must mount /api/loyalty');
assert(/\/api\/loyalty/.test(cacheHeadersJs), 'cache headers must mark /api/loyalty private/no-store');
assert(dbJs.includes('db.loyaltyLedger = []'), 'ensureSeedData must initialise db.loyaltyLedger');

assert(priceIntegrityJs.includes('assertLoyaltyRedemptionIntegrity'), 'price integrity must assert loyalty redemption');
assert(priceIntegrityJs.includes('authorizeLoyaltyRedemption'), 'price integrity must authorize loyalty redemption');
assert(priceIntegrityJs.includes('LOYALTY_POINT_FIELDS'), 'price integrity must watch client point fields');
assert(priceIntegrityJs.includes('LOYALTY_DISCOUNT_FIELDS'), 'price integrity must watch client discount fields');

assert(orderRoutesJs.includes('assertLoyaltyRedemptionIntegrity'), 'order creation must validate loyalty integrity');
assert(orderRoutesJs.includes('authorizeLoyaltyRedemption'), 'order creation must authorize against the ledger');
assert(orderRoutesJs.includes('redeemLoyaltyPointsForOrder'), 'order creation must deduct points atomically');
assert(orderRoutesJs.includes('refundLoyaltyForCancelledOrder'), 'order cancel must refund redeemed points');
assert(orderRoutesJs.includes('"loyaltyLedger"'), 'order routes must persist the loyalty ledger');
assert(orderRoutesJs.includes('loyaltyRedemption'), 'order creation must resolve the loyalty redemption');

assert(adminRoutesJs.includes('creditLoyaltyForDeliveredOrder'), 'admin delivered transition must credit points');
assert(adminRoutesJs.includes('refundLoyaltyForCancelledOrder'), 'admin cancel transition must refund points');
assert(adminRoutesJs.includes('"loyaltyLedger"'), 'admin routes must persist the loyalty ledger');
console.log('  [PASS] Backend loyalty ledger, balance API, order redemption/refund and delivery earn wiring verified.');

/* --------------------------------------------------------------------------
   2. Wishlist saved-price snapshot and price-drop callout
   -------------------------------------------------------------------------- */
const wishlistJs = read('wishlist.js');
const wishlistCss = read('wishlist.css');
const productsJs = read('products.js');
const productDetailJs = read('product-detail.js');
const scriptJs = read('script.js');

assert(wishlistJs.includes('PRICE_SNAPSHOT_STORAGE_KEY = "electromart_wishlist_price_snapshots_v1"'), 'wishlist must use the saved-price snapshot storage key');
assert(wishlistJs.includes('savedPrice'), 'wishlist must normalize savedPrice snapshots');
assert(wishlistJs.includes('loadPriceSnapshots'), 'wishlist must load price snapshots');
assert(wishlistJs.includes('priceDropAmount'), 'wishlist must compute priceDropAmount');
assert(wishlistJs.includes('priceDropPercent'), 'wishlist must compute priceDropPercent');
assert(wishlistJs.includes('price < savedPrice'), 'price drop must compare current price against savedPrice');
assert(wishlistJs.includes('amz-price-drop-callout'), 'wishlist card must render the price-drop callout');
assert(wishlistJs.includes('data-price-drop-amount'), 'wishlist callout must expose the drop amount');
assert(wishlistJs.includes('p85_wishlist_price_drop_amount'), 'wishlist callout must use the translated drop key');
assert(wishlistJs.includes('p85_wishlist_price_drop_since'), 'wishlist callout must show the percent drop');
assert(wishlistJs.includes('removePriceSnapshot'), 'removing a wishlist item must clear its snapshot');
assert(wishlistJs.includes('loadPriceSnapshots,\n    savePriceSnapshots'), 'wishlist engine must expose snapshot helpers for QA');

assert(wishlistCss.includes('.amz-price-drop-callout'), 'wishlist.css must style the price-drop callout');
assert(wishlistCss.includes('.amz-price-drop-arrow'), 'wishlist.css must style the drop arrow');
assert(wishlistCss.includes('.amz-price-drop-since'), 'wishlist.css must style the percent label');

[productsJs, productDetailJs, scriptJs].forEach((source, index) => {
  const label = ['products.js', 'product-detail.js', 'script.js'][index];
  assert(source.includes('electromart_wishlist_price_snapshots_v1'), `${label} must write the price snapshot store`);
  assert(source.includes('recordWishlistPriceSnapshot(key)'), `${label} must snapshot the price when adding to wishlist`);
  assert(source.includes('removeWishlistPriceSnapshot(key)'), `${label} must clear the snapshot when removing from wishlist`);
});
console.log('  [PASS] Wishlist saves price snapshots and renders the proven price-drop callout.');

/* --------------------------------------------------------------------------
   3. Checkout + Account loyalty pills and 1-click redemption
   -------------------------------------------------------------------------- */
const checkoutHtml = read('checkout.html');
const checkoutJs = read('checkout.js');
const accountHtml = read('account.html');
const accountJs = read('account.js');
const sharedUiCss = read('shared-ui.css');

[
  'id="checkoutLoyaltyBox"',
  'id="loyaltyBalancePill"',
  'id="loyaltyBalanceValue"',
  'id="applyLoyaltyBtn"',
  'id="loyaltyRedeemMessage"',
  'id="loyaltyDiscountRow"',
  'id="loyaltyDiscountValue"',
  'data-i18n="p85_loyalty_balance_pill"',
  'data-i18n="p85_redeem_points"',
  'data-i18n="p85_loyalty_discount_label"'
].forEach((token) => {
  assert(checkoutHtml.includes(token), `checkout.html must include ${token}`);
});

assert(accountHtml.includes('id="accountLoyaltyPill"'), 'account.html must include the loyalty pill');
assert(accountHtml.includes('id="accountLoyaltyBalance"'), 'account.html must expose the loyalty balance value');
assert(accountHtml.includes('data-i18n="p85_loyalty_balance_pill"'), 'account.html must translate the loyalty pill');

assert(checkoutJs.includes('/loyalty/balance'), 'checkout.js must fetch the server loyalty balance');
assert(checkoutJs.includes('cache: "no-store"') || checkoutJs.includes("cache: 'no-store'"), 'checkout loyalty fetch must disable cache');
assert(checkoutJs.includes('loyaltyPointsToRedeem'), 'checkout order payload must send loyaltyPointsToRedeem');
assert(checkoutJs.includes('LOYALTY_MAX_REDEMPTION_SUBTOTAL_SHARE = 0.20'), 'checkout must mirror the 20% redemption cap');
assert(checkoutJs.includes('LOYALTY_INR_PER_POINT = 1'), 'checkout must mirror 1 point = Rs 1');
assert(checkoutJs.includes('getMaxRedeemableLoyaltyPoints'), 'checkout must clamp redeemable points');
assert(checkoutJs.includes('renderLoyaltyUi'), 'checkout must render the loyalty widget state');
assert(checkoutJs.includes('applyLoyaltyBtn.addEventListener("click"'), 'checkout must wire the one-click redeem button');
assert(checkoutJs.includes('fetchAuthoritativeLoyaltyBalance'), 'checkout startup must load the server balance');
assert(checkoutJs.includes('p85_loyalty_applied_msg'), 'checkout must show the translated applied message');
assert(checkoutJs.includes('p85_loyalty_no_balance_msg'), 'checkout must show the translated zero balance message');
assert(checkoutJs.includes('p85_loyalty_max_msg'), 'checkout must show the translated max redeem message');
assert(!/orderPayload\s*=\s*\{[\s\S]{0,1500}loyaltyDiscount\s*:/.test(checkoutJs), 'checkout must never send a client-claimed loyaltyDiscount');

assert(accountJs.includes('/loyalty/balance'), 'account.js must fetch the server loyalty balance');
assert(accountJs.includes('loadLoyaltyBalance'), 'account.js must run the loyalty balance loader');
assert(accountJs.includes('Authorization'), 'account.js must send the bearer token');

[
  '.em-loyalty-pill',
  '.em-loyalty-box',
  '.em-loyalty-box-head',
  '.em-loyalty-redeem-btn',
  '.em-loyalty-message'
].forEach((selector) => {
  assert(sharedUiCss.includes(selector), `shared-ui.css must style ${selector}`);
});
console.log('  [PASS] Checkout + Account loyalty pills, redemption flow and styles verified.');

/* --------------------------------------------------------------------------
   4. Translations: all 11 languages carry all Phase 85 keys
   -------------------------------------------------------------------------- */
const translationsCode = read('translations.js');
const sandbox = {
  window: {},
  document: {
    addEventListener: () => {},
    querySelectorAll: () => [],
    getElementById: () => null,
    querySelector: () => null,
    documentElement: { setAttribute: () => {} }
  },
  localStorage: {
    getItem: () => 'en',
    setItem: () => {}
  }
};
vm.createContext(sandbox);
vm.runInContext(translationsCode, sandbox);
const translations = sandbox.window.EM_TRANSLATIONS;
assert(translations, 'EM_TRANSLATIONS must exist');

const languages = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
const requiredKeys = [
  'p85_loyalty_balance_pill',
  'p85_loyalty_title',
  'p85_redeem_points',
  'p85_remove_points',
  'p85_loyalty_discount_label',
  'p85_loyalty_applied_msg',
  'p85_loyalty_no_balance_msg',
  'p85_loyalty_max_msg',
  'p85_loyalty_unavailable_msg',
  'p85_loyalty_earn_note',
  'p85_loyalty_redeemed_chip',
  'p85_wishlist_price_drop_amount',
  'p85_wishlist_price_drop_since'
];
const placeholderKeys = [
  'p85_loyalty_applied_msg',
  'p85_loyalty_max_msg',
  'p85_wishlist_price_drop_amount',
  'p85_wishlist_price_drop_since'
];

languages.forEach((lang) => {
  assert(translations[lang], `Language "${lang}" must exist`);
  requiredKeys.forEach((key) => {
    const value = translations[lang][key];
    assert(typeof value === 'string' && value.trim().length > 0, `${lang}.${key} must be a non-empty translation`);
    assert(!FORBIDDEN_VISIBLE_BRAND_REGEX.test(value), `${lang}.${key} must not contain third-party marketplace branding`);
  });
  assert(translations[lang].p85_loyalty_applied_msg.includes('{x}'), `${lang} applied message must keep {x}`);
  assert(translations[lang].p85_loyalty_applied_msg.includes('{y}'), `${lang} applied message must keep {y}`);
  placeholderKeys
    .filter((key) => key !== 'p85_loyalty_applied_msg')
    .forEach((key) => {
      assert(translations[lang][key].includes('{x}'), `${lang}.${key} must keep the {x} placeholder`);
    });
  assert(
    /electromart|इलेक्ट्रो|இலக்ட்ரோ|ఎలక్ట్రో|ಎಲೆಕ್ಟ್ರೋ|ഇലക്ട്രോ|ইলেক্ট্রো|इलेक्ट्रो|الیکٹرو|ਇਲੈਕਟ੍ਰੋ|ઇલેક્ટ્રો/i.test(translations[lang].p85_loyalty_balance_pill)
      || /लॉयल्टी|லாயல்டி|లాయల్టీ|ಲಾಯಲ್ಟಿ|ലോയൽറ്റി|লয়্যালটি|लॉयल्टी|لائلٹی|ਲੌਇਲਟੀ|લોયલ્ટી/.test(translations[lang].p85_loyalty_balance_pill),
    `${lang} loyalty pill must use ElectroMart loyalty wording`
  );
});
console.log(`  [PASS] All ${languages.length} Indian languages ship every Phase 85 loyalty and price-drop label.`);

/* --------------------------------------------------------------------------
   5. Brand safety on new customer-visible copy
   -------------------------------------------------------------------------- */
['checkout.html', 'account.html'].forEach((file) => {
  const stripped = read(file)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  const textMatches = stripped.match(/>([^<]+)</g) || [];
  textMatches.forEach((match) => {
    const text = match.slice(1, -1).trim();
    assert(!FORBIDDEN_VISIBLE_BRAND_REGEX.test(text), `${file} visible text must be ElectroMart only: ${text}`);
  });
  const attrRegex = /(?:alt|title|placeholder|aria-label)=["']([^"']+)["']/gi;
  let attrMatch;
  while ((attrMatch = attrRegex.exec(stripped)) !== null) {
    assert(!FORBIDDEN_VISIBLE_BRAND_REGEX.test(attrMatch[1]), `${file} visible attribute must be ElectroMart only: ${attrMatch[1]}`);
  }
});
['checkout.js', 'account.js', 'wishlist.js'].forEach((file) => {
  const additions = read(file)
    .split('\n')
    .filter((line) => /p85_|loyalty|price-drop|priceDrop|savedPrice/i.test(line))
    .join('\n');
  assert(!FORBIDDEN_VISIBLE_BRAND_REGEX.test(additions), `${file} Phase 85 copy must be ElectroMart only`);
});
console.log('  [PASS] All Phase 85 customer-visible copy is 100% ElectroMart branded.');

console.log('\n? Phase 85 loyalty rewards & wishlist price-drop contract passed.\n');
