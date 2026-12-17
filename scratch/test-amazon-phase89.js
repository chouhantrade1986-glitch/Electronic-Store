const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const html = read("index.html");
const theme = read("amazon-theme.css");
const script = read("script.js");
const homepageProducts = read("homepage-products.js");

const shortcuts = html.match(/<section\b[^>]*class="[^"]*\bhome-category-shortcuts\b[^"]*"[^>]*>[\s\S]*?<\/section>/);
assert.ok(shortcuts, "homepage must include the category shortcut section");
const shortcutSvgs = [...shortcuts[0].matchAll(/<svg\b([^>]*)>/g)];
assert.equal(shortcutSvgs.length, 6, "each category shortcut must have one icon");
for (const [, attributes] of shortcutSvgs) {
  assert.ok(/\bwidth="28"/.test(attributes), "every category icon must declare a 28px width");
  assert.ok(/\bheight="28"/.test(attributes), "every category icon must declare a 28px height");
}

const cssRule = (selector) => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rule = theme.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`));
  assert.ok(rule, `amazon-theme.css must define ${selector}`);
  return rule[1];
};
const shortcutsCss = cssRule(".home-category-shortcuts");
for (const declaration of [
  /display:\s*flex\s*!important/i,
  /flex-direction:\s*row\s*!important/i,
  /flex-wrap:\s*nowrap\s*!important/i,
  /gap:\s*12px/i,
  /overflow-x:\s*auto/i,
  /align-items:\s*center/i,
  /padding:\s*12px\s+16px/i
]) {
  assert.ok(declaration.test(shortcutsCss), "category shortcut section must remain a compact horizontal rail");
}
const iconCss = cssRule(".home-category-shortcut svg");
for (const declaration of [
  /width:\s*28px\s*!important/i,
  /height:\s*28px\s*!important/i,
  /max-width:\s*28px\s*!important/i,
  /max-height:\s*28px\s*!important/i,
  /flex-shrink:\s*0/i,
  /display:\s*block/i
]) {
  assert.ok(declaration.test(iconCss), "category SVG dimensions must be strictly constrained");
}
const shortcutCardCss = cssRule(".home-category-shortcut");
for (const declaration of [
  /min-width:\s*112px/i,
  /max-width:\s*145px/i,
  /padding:\s*10px\s+12px/i,
  /border-radius:\s*10px/i,
  /flex-shrink:\s*0/i
]) {
  assert.ok(declaration.test(shortcutCardCss), "category shortcut pills must keep their compact size");
}
assert.ok(/display:\s*flex/i.test(cssRule(".home-category-shortcuts-grid")), "shortcut links must stay in a horizontal row");

const timerMarkup = html.match(/<div id="liveDealTimer"[^>]*>[\s\S]*?<\/div>/);
assert.ok(timerMarkup, "Today's Top Deals must include the live countdown");
assert.ok(/role="timer"[^>]*aria-live="off"/.test(timerMarkup[0]), "countdown must be accessible without announcing every second");
assert.ok(/data-i18n="p88_deal_ends_in"[^>]*>Deal ends in<\/span>/.test(timerMarkup[0]), "countdown label must have an English fallback and translation key");
assert.ok(/data-deal-countdown-value[^>]*>23:59:59<\/span>/.test(timerMarkup[0]), "countdown must show a visible fallback before JavaScript runs");
assert.ok(/<h2[^>]*data-i18n="todays_hot_deals"[^>]*>Today's Top Deals<\/h2>[\s\S]*?id="liveDealTimer"/.test(html), "countdown must sit next to the Today's Top Deals heading");
const timerCss = cssRule("#liveDealTimer.countdown-timer");
assert.ok(/display:\s*inline-flex/i.test(timerCss), "deal countdown must render inline beside its heading");
assert.ok(/font-variant-numeric:\s*tabular-nums/i.test(timerCss), "countdown digits must use tabular numerals");
const countdownFunction = script.match(/function startHomeDealCountdown\(\) \{[\s\S]*?\n\}/);
assert.ok(countdownFunction, "script.js must initialize the homepage countdown");
assert.ok(/data-deal-countdown-value/.test(countdownFunction[0]), "countdown logic must update only the visible timer value");
assert.ok(/setInterval\(updateTimer,\s*1000\)/.test(countdownFunction[0]), "countdown must tick once per second");

assert.ok(/class="[^"]*limited-time-deal-badge[^"]*"[^>]*data-i18n="limited_time_deal"/.test(html), "initial deal cards must render the translated limited-time badge");
assert.ok(/class="[^"]*limited-time-deal-badge/.test(script), "script.js deal renderer must render limited-time badges");
assert.ok(/class="[^"]*limited-time-deal-badge/.test(homepageProducts), "homepage-products.js deal renderer must render limited-time badges");
const dealBadgeCss = cssRule(".limited-time-deal-badge");
assert.ok(/background:\s*#cc0c39\s*!important/i.test(dealBadgeCss), "limited-time badges must use the crimson ElectroMart deal color");
assert.ok(/color:\s*#ffffff\s*!important/i.test(dealBadgeCss), "limited-time badges must use white text");
assert.ok(/font-weight:\s*700/i.test(dealBadgeCss), "limited-time badge text must be bold");

const signInSection = html.match(/<section\b[^>]*id="homeSignInRecommendation"[^>]*>/);
assert.ok(signInSection, "homepage must include the personalized sign-in recommendation");
assert.doesNotMatch(signInSection[0], /\shidden(?:\s|>)/, "sign-in recommendation must not be hidden by default");
assert.ok(html.indexOf(signInSection[0]) < html.indexOf('<footer class="site-footer">'), "sign-in recommendation must stay outside the replaceable universal footer");
assert.ok(/\.home-signin-recommendation\s*\{[^}]*display:\s*flex/s.test(theme), "sign-in recommendation must render as a visible centered strip");
assert.ok(/href="login\.html"[^>]*data-i18n="p88_sign_in"/.test(html), "sign-in recommendation must use the login page");
assert.ok(/href="register\.html"[^>]*data-i18n="p88_start_here"/.test(html), "new customers must have a registration link");
assert.ok(/Number\.isFinite\(expiresAt\)\s*&&\s*expiresAt\s*>\s*Date\.now\(\)/.test(script), "sessions with an expiry must be active before hiding the recommendation strip");
assert.ok(/session\.authenticated\s*===\s*true/.test(script) && /strip\.hidden\s*=\s*authenticated/.test(script), "only a confirmed authenticated session may hide the recommendation strip");

console.log("Phase 89 homepage regression contract passed.");
