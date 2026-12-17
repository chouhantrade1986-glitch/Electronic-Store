const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const html = read("index.html");
const script = read("script.js");
const theme = read("amazon-theme.css");
const translations = read("translations.js");

const locales = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const translationKeys = [
  "p88_quick_categories",
  "p88_category_smartphones",
  "p88_category_laptops",
  "p88_category_audio",
  "p88_category_smart_tvs",
  "p88_category_printers",
  "p88_category_gaming",
  "p88_deal_ends_in",
  "p88_limited_time_deal",
  "p88_save_percent",
  "p88_personalized_recommendations",
  "p88_sign_in",
  "p88_new_customer",
  "p88_start_here"
];
const dictionary = translations.match(/var PHASE88_HOME_UX_I18N = \{([\s\S]*?)\n\};/);
assert.ok(dictionary, "translations.js must define the Phase 88 homepage UX dictionary");

for (const locale of locales) {
  const localeBlock = dictionary[1].match(new RegExp(`\\b${locale}:\\s*\\{([\\s\\S]*?)\\r?\\n[ \\t]*\\}(?:,\\r?\\n|\\r?$)`));
  assert.ok(localeBlock, `${locale} Phase 88 translations must exist`);
  for (const key of translationKeys) {
    const value = localeBlock[1].match(new RegExp(`\\b${key}:\\s*"([^"]+)"`));
    assert.ok(value, `${key} must have a non-empty ${locale} translation`);
    assert.doesNotMatch(value[1], /amazon|अमेज़न|अमेजन|अमेजॉन/i, `${key} ${locale} translation must keep pure ElectroMart branding`);
  }
}

assert.match(html, /<section[^>]*class="[^"]*home-category-shortcuts[^"]*"[^>]*>/, "homepage must include a quick category shortcut strip");
const categories = [
  ["mobile", "p88_category_smartphones"],
  ["laptop", "p88_category_laptops"],
  ["audio", "p88_category_audio"],
  ["tv-%26-home-cinema", "p88_category_smart_tvs"],
  ["printer", "p88_category_printers"],
  ["accessory", "p88_category_gaming"]
];
for (const [category, key] of categories) {
  assert.match(
    html,
    new RegExp(`<a\\b[^>]*href="products\\.html\\?category=${category.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>[\\s\\S]*?data-i18n="${key}"`),
    `${key} shortcut must link to the ${category} product category`
  );
}
assert.match(html, /<svg\b[^>]*aria-hidden="true"/, "shortcut SVGs must be decorative to assistive technology");

assert.match(html, /id="liveDealTimer"[^>]*role="timer"[^>]*aria-live="off"/, "deal countdown must be an accessible, non-interrupting timer");
assert.match(script, /function startHomeDealCountdown[\s\S]*?padStart\(2,\s*"0"\)[\s\S]*?setInterval/, "deal countdown must update live in HH:MM:SS format");
assert.match(script, /p88_deal_ends_in/, "deal countdown must use its translated label");
assert.match(script, /function productCard\(product\)[\s\S]*?product-limited-deal[\s\S]*?product-savings-pill/, "discounted product cards must render translated deal and savings pills");
assert.match(script, /p88_save_percent[\s\S]*?discountPercent/, "savings pill must display the calculated discount percentage");

assert.match(html, /id="homeSignInRecommendation"[^>]*class="[^"]*home-signin-recommendation[^"]*"/, "personalized sign-in strip must be present");
assert.doesNotMatch(html.match(/<section[^>]*id="homeSignInRecommendation"[^>]*>/)?.[0] || "", /\shidden(?:\s|>)/, "personalized sign-in strip must be visible by default");
assert.ok(
  html.indexOf('id="homeSignInRecommendation"') < html.indexOf('class="footer-top"'),
  "personalized sign-in strip must appear above the Back-to-Top bar"
);
assert.match(html, /href="login\.html"[^>]*data-i18n="p88_sign_in"/, "sign-in CTA must link to login.html");
assert.match(html, /href="register\.html"[^>]*data-i18n="p88_start_here"/, "new-customer CTA must link to register.html");
assert.match(script, /function syncHomeSignInRecommendation[\s\S]*?ElectroMartAuth\.readSession[\s\S]*?\.hidden\s*=/, "sign-in strip visibility must follow authenticated session state");
assert.match(script, /electromart:auth-changed/, "sign-in strip must respond to same-tab authentication changes");
assert.match(script, /addEventListener\(["']storage["']/, "sign-in strip must respond to cross-tab authentication changes");

const countdownFunction = script.match(/function startHomeDealCountdown\(\) \{[\s\S]*?\n\}/);
const countdownValue = {
  textContent: "23:59:59"
};
const countdownElement = {
  attributes: {},
  querySelector: (selector) => selector === "[data-deal-countdown-value]" ? countdownValue : null,
  setAttribute(name, value) {
    this.attributes[name] = value;
  }
};
const countdownEvents = {};
let countdownTick;
let countdownDelay;
let clearedInterval;
const countdownWindow = {
  setInterval(callback, delay) {
    countdownTick = callback;
    countdownDelay = delay;
    return 17;
  },
  clearInterval(id) {
    clearedInterval = id;
  },
  addEventListener(name, callback) {
    countdownEvents[name] = callback;
  }
};
const startCountdown = new Function(
  "window",
  "document",
  "t",
  `${countdownFunction[0]}; return startHomeDealCountdown;`
)(countdownWindow, { getElementById: () => countdownElement }, () => "Deal ends in");
startCountdown();
assert.match(countdownValue.textContent, /^\d{2}:\d{2}:\d{2}$/, "countdown must show a live HH:MM:SS value");
assert.equal(countdownDelay, 1000, "countdown must refresh once per second");
assert.match(countdownElement.attributes["aria-label"], /^Deal ends in \d{2}:\d{2}:\d{2}$/, "countdown must expose its translated live value to assistive technology");
countdownTick();
countdownEvents.pagehide();
assert.equal(clearedInterval, 17, "countdown interval must be cleared when leaving the page");

const authFunction = script.match(/function syncHomeSignInRecommendation\(\) \{[\s\S]*?\n\}/);
const signInStrip = { hidden: false };
let authSession = { authenticated: true, expiresAt: Date.now() + 60000 };
const syncRecommendation = new Function(
  "window",
  "document",
  `${authFunction[0]}; return syncHomeSignInRecommendation;`
)({ ElectroMartAuth: { readSession: () => authSession } }, { getElementById: () => signInStrip });
syncRecommendation();
assert.equal(signInStrip.hidden, true, "recommendation strip must remain hidden for a signed-in customer");
authSession = null;
syncRecommendation();
assert.equal(signInStrip.hidden, false, "recommendation strip must appear for a signed-out customer");
authSession = { authenticated: true, expiresAt: Date.now() - 1000 };
syncRecommendation();
assert.equal(signInStrip.hidden, false, "expired sessions must not hide the sign-in recommendation");
authSession = { authenticated: true, expiresAt: "invalid" };
syncRecommendation();
assert.equal(signInStrip.hidden, false, "invalid session expiry must not hide the sign-in recommendation");

for (const selector of [".home-category-shortcuts", ".home-category-shortcut", ".product-limited-deal", ".product-savings-pill", ".home-signin-recommendation"]) {
  assert.ok(theme.includes(selector), `amazon-theme.css must style ${selector}`);
}
assert.match(theme, /product-card\.has-limited-deal:hover[\s\S]*?translateY\(-3px\)/, "discounted product cards must have a subtle hover lift");
assert.match(theme, /@media \(max-width:\s*640px\)[\s\S]*?home-category-shortcuts/, "category shortcuts must adapt to mobile");
assert.match(theme, /prefers-reduced-motion/, "homepage hover motion must respect reduced-motion preferences");

console.log("Phase 88 homepage UX contract passed.");
