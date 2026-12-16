// Phase 70 — Global multi-country auth, social sign-in and Conditions of Use.
// Locks:
//   1. terms.html exists as a real, translated Conditions of Use page and every
//      Conditions of Use link points at it.
//   2. auth.html / login.html / register.html render distraction-free: no
//      storefront header, no storefront footer, only the centred ElectroMart
//      logo, slim legal footer and white inputs with the #e77600 focus ring.
//   3. A shared auth-social.js provides the international country calling-code
//      selector, 7–15 digit phone validation, universal email validation and
//      working Google / Facebook / Apple buttons backed by /api/auth/social.
//   4. Registration collects only name, mobile, email and password.
//   5. All new copy exists in the 11 supported languages and stays 100% pure
//      ElectroMart.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (file) => fs.existsSync(path.join(root, file));

const AUTH_PAGES = ['auth.html', 'login.html', 'register.html'];
const LANGS = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];

const translations = read('translations.js');
const authSocial = read('auth-social.js');
const authCss = read('auth.css');
const headerJs = read('header.js');
const footerJs = read('footer.js');
const authRoutes = read(path.join('backend', 'src', 'routes', 'authRoutes.js'));

// ===========================================================================
// 1. Conditions of Use page
// ===========================================================================
assert.ok(exists('terms.html'), 'terms.html must exist');
const termsHtml = read('terms.html');
assert.match(termsHtml, /<title>ElectroMart Conditions of Use<\/title>/, 'terms.html must use the ElectroMart title');
assert.ok(termsHtml.includes('data-i18n="p70_terms_title"'), 'terms.html must render the translated Conditions of Use title');
assert.ok(termsHtml.includes('data-i18n="p70_terms_accept_body"'), 'terms.html must render the acceptance clause');
assert.ok(termsHtml.includes('data-i18n="p70_terms_contact_body"'), 'terms.html must render the contact clause');
assert.ok(termsHtml.includes('href="privacy.html"'), 'terms.html must link the Privacy Notice');
assert.ok(termsHtml.includes('href="login.html"'), 'terms.html must link the sign-in page');

// Mandatory script order on the new page.
const termsScripts = ['translations.js', 'products-data.js', 'universal-i18n-bus.js', 'header.js', 'footer.js'];
let lastIndex = -1;
for (const script of termsScripts) {
  const index = termsHtml.indexOf(`src="${script}"`);
  assert.ok(index > lastIndex, `terms.html must load ${script} in the mandatory order`);
  lastIndex = index;
}
assert.ok(termsHtml.indexOf('src="translations.js"') < termsHtml.lastIndexOf('</body>'), 'terms.html scripts must sit inside </body>');

// Every Conditions of Use link resolves to terms.html.
const htmlFiles = fs.readdirSync(root).filter((file) => file.endsWith('.html'));
const staleTermsLinks = [];
for (const file of htmlFiles) {
  if (file === 'terms-and-conditions.html') continue;
  const html = read(file);
  if (/href="terms-and-conditions\.html"[^>]*data-i18n="auth_conditions_of_use"/.test(html)) {
    staleTermsLinks.push(file);
  }
}
assert.deepEqual(staleTermsLinks, [], `Conditions of Use links must point at terms.html: ${staleTermsLinks.join(', ')}`);
assert.ok(read('checkout.html').includes('href="terms.html" data-i18n="auth_conditions_of_use"'), 'checkout.html must link terms.html');

// Sitemap coverage.
assert.ok(read('sitemap.xml').includes('https://electromart.in/terms.html'), 'sitemap.xml must list terms.html');

// ===========================================================================
// 2. Distraction-free auth chrome
// ===========================================================================
assert.ok(headerJs.includes('isDistractionFreePage'), 'header.js must detect distraction-free auth pages');
assert.ok(/auth\\\.html/.test(headerJs), 'header.js must guard auth.html');
assert.ok(footerJs.includes('data-em-distraction-free'), 'footer.js must honour data-em-distraction-free');
assert.ok(/auth\\\.html/.test(footerJs), 'footer.js must exclude the auth pages');
assert.ok(footerJs.includes('href="terms.html"'), 'footer.js must link the Conditions of Use page');
assert.ok(footerJs.includes('p70_footer_conditions'), 'footer.js must translate the Conditions of Use link');

for (const page of AUTH_PAGES) {
  const html = read(page);
  assert.ok(html.includes('data-em-distraction-free="auth"'), `${page} must opt into distraction-free chrome`);
  assert.ok(!html.includes('id="headerContainer"'), `${page} must not mount the storefront header`);
  assert.ok(!html.includes('src="header.js"'), `${page} must not load header.js`);
  assert.ok(!html.includes('src="footer.js"'), `${page} must not load footer.js`);
  assert.ok(!html.includes('src="shared-search.js'), `${page} must not load shared-search.js`);
  assert.match(html, /<footer[^>]*class="amz-auth-footer"/, `${page} must keep the slim auth footer`);
  assert.ok(html.includes('href="terms.html"'), `${page} must link terms.html`);
  assert.ok(html.includes('href="privacy.html"'), `${page} must link privacy.html`);
  assert.ok(html.includes('© 2026 ElectroMart Retail Pvt. Ltd. All rights reserved.'), `${page} must show the 2026 ElectroMart Retail copyright`);
  assert.ok(html.includes('class="amz-auth-brand-logo"') && html.includes('amz-logo-text'), `${page} must show the centred electromart.in logo`);
  assert.ok(!html.includes('amz-country-prefix'), `${page} must not hardcode the IN +91 prefix`);
}

// White inputs + #e77600 focus ring override the shared storefront rule.
assert.match(
  authCss,
  /\.amz-auth-card input\[type="text"\][\s\S]{0,2000}background-color:\s*#ffffff/s,
  'auth.css must paint auth inputs white over the storefront background'
);
assert.match(
  authCss,
  /border:\s*1px solid #888c8c/,
  'auth.css must use the #888c8c auth input border'
);
assert.match(
  authCss,
  /#loginForm input:focus[\s\S]{0,200}border-color:\s*#e77600/s,
  'auth.css must apply the #e77600 focus ring'
);
assert.ok(authCss.includes('.amz-country-code-select'), 'auth.css must style the international country selector');
assert.ok(authCss.includes('.amz-social-btn'), 'auth.css must style the social sign-in buttons');

// ===========================================================================
// 3. Shared country / social module
// ===========================================================================
assert.ok(exists('auth-social.js'), 'auth-social.js must exist');
const requiredCountries = [
  ['IN', '+91'], ['US', '+1'], ['GB', '+44'], ['AE', '+971'], ['SA', '+966'],
  ['CA', '+1'], ['AU', '+61'], ['DE', '+49'], ['FR', '+33'], ['SG', '+65'],
  ['JP', '+81'], ['BD', '+880'], ['NP', '+977'], ['LK', '+94'], ['MY', '+60'], ['ZA', '+27']
];
for (const [iso, dial] of requiredCountries) {
  assert.ok(
    authSocial.includes(`iso: "${iso}", dial: "${dial}"`),
    `auth-social.js must offer ${iso} ${dial}`
  );
}
assert.ok(authSocial.includes('window.EMAuthSocial'), 'auth-social.js must expose window.EMAuthSocial');
assert.ok(authSocial.includes('isValidPhone'), 'auth-social.js must expose phone validation');
assert.match(authSocial, /digits\.length >= 7 && digits\.length <= 15/, 'phone numbers must accept 7 to 15 digits');
assert.ok(authSocial.includes('isValidEmail'), 'auth-social.js must expose universal email validation');
assert.ok(!/gmail/i.test(authSocial), 'email validation must not be limited to one provider');
assert.ok(authSocial.includes('/api/auth/social'), 'social buttons must call the backend social endpoint');
assert.ok(authSocial.includes('google') && authSocial.includes('facebook') && authSocial.includes('apple'), 'auth-social.js must support Google, Facebook and Apple');
assert.ok(authSocial.includes('persistSession'), 'social sign-in must persist a real local session fallback');

for (const page of AUTH_PAGES) {
  const html = read(page);
  assert.ok(html.includes('src="auth-social.js"'), `${page} must load auth-social.js`);
  for (const provider of ['google', 'facebook', 'apple']) {
    assert.ok(html.includes(`data-social-provider="${provider}"`), `${page} must render the ${provider} button`);
  }
  assert.ok(html.includes('data-em-social-status'), `${page} must render a social status live region`);
  assert.ok(html.includes('data-em-country-select'), `${page} must render the international country selector`);
}

assert.ok(read('auth.js').includes('window.EMAuthSocial.init()'), 'auth.js must initialise the shared social module');
assert.ok(read('auth.js').includes('selectedCountry(countrySelect)'), 'auth.js must compose dial codes for sign-in and reset');
assert.ok(read('login.js').includes('resolvedLoginIdentifier'), 'login.js must compose the selected dial code');
assert.ok(read('register.js').includes('selectedCountry(registerCountryCode)'), 'register.js must compose the selected dial code');

// ===========================================================================
// 4. Backend support
// ===========================================================================
assert.ok(authRoutes.includes('router.post("/social"'), 'the backend must expose POST /api/auth/social');
assert.ok(authRoutes.includes('SOCIAL_PROVIDER_LABELS'), 'the backend must validate the social provider');
for (const provider of ['google', 'facebook', 'apple']) {
  assert.ok(authRoutes.includes(`${provider}:`), `the backend must accept the ${provider} provider`);
}
assert.match(
  authRoutes,
  /if \(!name \|\| !email \|\| !mobile \|\| !password\) \{\s*return res\.status\(400\)\.json\(\{ message: "Missing required fields" \}\);/,
  'registration must not require an address anymore'
);
assert.ok(
  !/!address\)\s*\{\s*return res\.status\(400\)\.json\(\{ message: "Missing required fields" \}\)/.test(authRoutes),
  'registration must accept requests without a shipping address'
);

// ===========================================================================
// 5. Registration collects only name, mobile, email and password
// ===========================================================================
const registerHtml = read('register.html');
assert.ok(!/id="registerAddress"/.test(registerHtml), 'register.html must not collect a shipping address');
assert.ok(!/shipping_address_label/.test(registerHtml), 'register.html must not show the shipping address label');
assert.match(registerHtml, /id="registerPassword"[^>]*minlength="6"/, 'registration passwords must be at least 6 characters');
assert.match(registerHtml, /id="registerCountryCode"[^>]*data-em-country-select/, 'register.html must offer the country selector');
assert.match(read('register.js'), /localMobile\.length < 7 \|\| localMobile\.length > 15/, 'register.js must validate 7 to 15 digits');

const authHtml = read('auth.html');
assert.ok(!/id="signupAddress"/.test(authHtml), 'auth.html must not collect an address in the Create Account step');
assert.ok(!/name="signupAddress"/.test(authHtml), 'auth.html must not keep the legacy address field');

// ===========================================================================
// 6. 11-language copy contract
// ===========================================================================
const P70_KEYS = [
  'p70_auth_continue_google',
  'p70_auth_continue_facebook',
  'p70_auth_continue_apple',
  'p70_auth_social_or',
  'p70_auth_social_note',
  'p70_auth_social_connecting',
  'p70_auth_social_success',
  'p70_auth_social_failed',
  'p70_country_code_label',
  'p70_phone_invalid',
  'p70_footer_conditions',
  'p70_terms_title',
  'p70_terms_updated',
  'p70_terms_intro',
  'p70_terms_accept_title',
  'p70_terms_accept_body',
  'p70_terms_account_title',
  'p70_terms_account_body',
  'p70_terms_orders_title',
  'p70_terms_orders_body',
  'p70_terms_shipping_title',
  'p70_terms_shipping_body',
  'p70_terms_use_title',
  'p70_terms_use_body',
  'p70_terms_contact_title',
  'p70_terms_contact_body',
  'p70_terms_note',
  'p70_terms_eyebrow'
];

const block = translations.slice(translations.indexOf('PHASE70_GLOBAL_AUTH_I18N'));
assert.ok(block.length > 0, 'translations.js must define PHASE70_GLOBAL_AUTH_I18N');
assert.ok(translations.includes('PHASE70_TERMS_EYEBROW_I18N'), 'translations.js must define the terms eyebrow copy');

// Load the dictionary to assert real per-language coverage.
const sandbox = { window: {} };
// eslint-disable-next-line no-new-func
new Function('window', 'localStorage', translations)(
  sandbox.window,
  { getItem: () => null, setItem: () => {} }
);
const dict = sandbox.window.EM_TRANSLATIONS;
assert.ok(dict, 'translations.js must populate window.EM_TRANSLATIONS');
for (const lang of LANGS) {
  assert.ok(dict[lang], `translations.js must define the ${lang} dictionary`);
  for (const key of P70_KEYS) {
    assert.ok(
      typeof dict[lang][key] === 'string' && dict[lang][key].trim().length > 0,
      `Phase 70 key ${key} is missing for "${lang}"`
    );
  }
}

// ===========================================================================
// 7. Pure ElectroMart brand safety on the new surfaces
// ===========================================================================
const FORBIDDEN = /\b(amazon|amazons|flipkart|snapdeal|meesho)\b/i;
for (const file of ['auth-social.js']) {
  assert.ok(!FORBIDDEN.test(read(file)), `${file} must stay 100% pure ElectroMart`);
}
const termsVisible = termsHtml
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ');
assert.ok(!FORBIDDEN.test(termsVisible), 'terms.html visible text must stay 100% pure ElectroMart');

console.log('Phase 70 global auth, social sign-in and Conditions of Use: all checks passed.');
