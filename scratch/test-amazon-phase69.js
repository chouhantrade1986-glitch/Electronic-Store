// Phase 69 — Universal Amazon-style storefront footer contract.
// Locks:
//   1. footer.js exposes EMRenderUniversalFooter() with the Back to top bar,
//      four link columns, brand mark, 11-language selector, INR / IN pills and
//      copyright strip, and replaces legacy footers instead of duplicating them.
//   2. Every customer-facing page loads footer.js; admin consoles and QA
//      fixtures stay untouched.
//   3. All footer copy is translated in 11 Indian languages and stays 100%
//      pure ElectroMart.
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

const footerJs = read('footer.js');
const themeCss = read('amazon-theme.css');
const translations = read('translations.js');

// ===========================================================================
// 1. Universal footer renderer contract
// ===========================================================================
assert.ok(footerJs.includes('window.EMRenderUniversalFooter = renderUniversalFooter'), 'footer.js must expose EMRenderUniversalFooter()');
assert.ok(footerJs.includes('DOMContentLoaded'), 'the footer must auto-render on DOMContentLoaded');
assert.ok(footerJs.includes('"emUniversalFooter"'), 'the footer must use a single #emUniversalFooter mount');
assert.ok(footerJs.includes('data-em-universal-footer'), 'the footer must be marked as the universal footer');
assert.ok(footerJs.includes('id="footerLanguageSelect"'), 'the footer must keep the live #footerLanguageSelect hook');
for (const lang of ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu']) {
  assert.ok(
    footerJs.includes(`["${lang}",`),
    `the footer selector must offer the ${lang} language option`
  );
}
assert.ok(footerJs.includes('EMSetLanguage'), 'the footer selector must sync with EMSetLanguage()');
assert.ok(footerJs.includes('applyFullPageTranslation'), 'the footer selector must fall back to applyFullPageTranslation()');
assert.ok(footerJs.includes('languageChanged'), 'the footer must broadcast languageChanged');
assert.ok(footerJs.includes('behavior: "smooth"'), 'Back to top must smooth-scroll');
assert.ok(footerJs.includes('back_to_top'), 'the footer must include the translated Back to top label');
for (const key of ['footer_know_us', 'footer_connect', 'footer_earn', 'footer_help_you']) {
  assert.ok(footerJs.includes(`"${key}"`), `the footer must render the ${key} column`);
}
assert.ok(footerJs.includes('INR - Indian Rupee'), 'the footer must show INR - Indian Rupee');
assert.ok(footerJs.includes('IN India'), 'the footer must show IN India');
assert.ok(
  footerJs.includes('© 2026 ElectroMart Retail Pvt. Ltd. All rights reserved.'),
  'the footer must render the ElectroMart Retail copyright'
);
assert.ok(
  /electro<span class=\\?"em-footer-logo-accent\\?">mart<\/span>/.test(footerJs),
  'the footer must render the electromart brand mark'
);

// Legacy footers are replaced, never duplicated.
assert.match(
  footerJs,
  /footer\.site-footer,\s*footer\.amazon-footer,\s*footer\.amz-auth-footer,\s*footer\.amz-checkout-footer/s,
  'the renderer must detect every legacy footer variant'
);
assert.ok(
  footerJs.includes('legacy.parentNode.removeChild(legacy)'),
  'the renderer must remove every legacy footer before mounting the universal one'
);
assert.ok(
  /removeChild\(legacy\)[\s\S]{0,400}document\.body\.appendChild\(mount\)/.test(footerJs),
  'the universal footer must mount as a direct body child for full-width layout'
);
assert.ok(
  footerJs.includes('legacyBackToTop') && footerJs.includes('a.back-to-top, #backToTop, .back-to-top'),
  'the renderer must remove duplicated standalone Back to top anchors'
);
assert.ok(
  /getElementById\("emUniversalFooter"\)[\s\S]{0,200}refreshFooterCopy/.test(footerJs),
  'the renderer must refresh an existing universal footer instead of injecting a second one'
);
assert.ok(
  footerJs.includes('isExcludedPage') && footerJs.includes('admin-') && footerJs.includes('qa-'),
  'admin consoles, QA fixtures and the header partial must be skipped'
);

// Working internal links: every local .html target must exist.
const hrefs = [...footerJs.matchAll(/href=\\?"([^"\\]+)\\?"/g)].map((m) => m[1]);
const internalLinks = hrefs.filter(
  (href) => !/^(https?:|mailto:|tel:|#)/.test(href) && /\.html$/i.test(href)
);
assert.ok(internalLinks.length >= 8, `the footer must link at least 8 internal pages (found ${internalLinks.length})`);
for (const link of internalLinks) {
  assert.ok(fs.existsSync(path.join(root, link)), `footer link ${link} must point at a real page`);
}
for (const required of ['index.html', 'account.html', 'orders.html', 'shipping-policy.html', 'refund-policy.html', 'faq.html']) {
  assert.ok(internalLinks.includes(required), `the footer must link ${required}`);
}

// ===========================================================================
// 2. Universal CSS: 4 columns, pills, RTL and mobile stacking
// ===========================================================================
assert.match(themeCss, /\.em-universal-footer\s*\{[^}]*background:\s*#232f3e\s*!important/s, 'the universal footer must use the #232f3e storefront background');
assert.match(
  themeCss,
  /\.em-universal-footer \.em-footer-columns\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\)\s*!important/s,
  'the universal footer must render four link columns on desktop'
);
assert.match(themeCss, /\.em-universal-footer \.em-footer-pill\s*\{[^}]*border:\s*1px solid #848688/s, 'INR / IN pills must use the bordered storefront treatment');
assert.match(themeCss, /html\[dir="rtl"\] \.em-universal-footer[\s\S]{0,200}direction:\s*rtl/s, 'the footer must mirror for Urdu RTL');
assert.match(
  themeCss,
  /@media \(max-width: 768px\)[\s\S]{0,400}\.em-universal-footer \.em-footer-columns[\s\S]{0,160}grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s,
  'the footer must stack to two columns on mobile'
);

// ===========================================================================
// 3. Every storefront page loads the renderer exactly once
// ===========================================================================
const pages = fs.readdirSync(root).filter((file) => file.endsWith('.html'));
const excluded = /^(admin-|admin\.html$|qa-|header\.html$|auth\.html$|login\.html$|register\.html$|admin-login\.html$)/i;
const storefrontPages = pages.filter((file) => !excluded.test(file));
for (const page of storefrontPages) {
  const html = read(page);
  const tags = (html.match(/<script src="footer\.js"><\/script>/g) || []).length;
  assert.equal(tags, 1, `${page} must load footer.js exactly once`);
  assert.ok(html.indexOf('src="footer.js"') > html.lastIndexOf('src="translations.js"'), `${page} must load footer.js after translations.js`);
  assert.ok(/<\/body>/.test(html), `${page} must keep the footer script inside </body>`);
}
for (const page of pages.filter((file) => excluded.test(file) && file !== 'header.html')) {
  assert.ok(!read(page).includes('src="footer.js"'), `${page} must stay outside the storefront footer audit`);
}

// Legacy static footers that other contracts require remain in place; the
// renderer upgrades them at runtime instead of adding a second footer.
for (const page of ['index.html', 'computers.html', 'laptops.html', 'printers.html']) {
  assert.match(read(page), /<footer[^>]*class="[^"]*site-footer/, `${page} must keep its static site-footer mount`);
}
for (const page of ['auth.html', 'login.html', 'register.html', 'forgot-password.html']) {
  assert.match(read(page), /<footer[^>]*class="amz-auth-footer"/, `${page} must keep its auth footer mount`);
}
assert.match(read('checkout.html'), /<footer[^>]*class="amz-checkout-footer"/, 'checkout.html must keep its distraction-free footer mount');

// ===========================================================================
// 4. 11-language footer copy
// ===========================================================================
const FOOTER_KEYS = [
  'p69_footer_facebook',
  'p69_footer_twitter',
  'p69_footer_instagram',
  'p69_footer_youtube',
  'p69_footer_select_language',
  'p69_footer_currency_inr',
  'p69_footer_country_india',
  'p69_footer_copyright'
];
const block = translations.slice(translations.indexOf('PHASE69_UNIVERSAL_FOOTER_I18N'));
assert.ok(block.length > 0, 'translations.js must define PHASE69_UNIVERSAL_FOOTER_I18N');
for (const key of FOOTER_KEYS) {
  const count = block.split(`${key}:`).length - 1;
  assert.ok(count >= 11, `${key} must be translated in all 11 languages (found ${count})`);
}
for (const lang of ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu']) {
  assert.ok(new RegExp(`\\b${lang}:\\s*\\{`).test(block), `the Phase 69 block must include ${lang}`);
}
assert.ok(block.includes('INR - Indian Rupee'), 'the English footer copy must show INR - Indian Rupee');
assert.ok(block.includes('IN India'), 'the English footer copy must show IN India');

// ===========================================================================
// 5. 100% pure ElectroMart brand safety
// ===========================================================================
for (const file of storefrontPages) {
  assert.doesNotMatch(
    visibleText(read(file)),
    /\b(amazon|flipkart|walmart|snapdeal|meesho|ajio)\b/i,
    `${file} must stay 100% pure ElectroMart in customer-visible text`
  );
}
assert.doesNotMatch(
  footerJs.replace(/amazon-footer/g, ''),
  /\b(amazon|flipkart|walmart|snapdeal|meesho|ajio)\b/i,
  'footer.js must contain zero third-party marketplace names (legacy .amazon-footer selector excepted)'
);
assert.doesNotMatch(
  block,
  /\b(amazon|flipkart|walmart|snapdeal|meesho|ajio)\b/i,
  'the Phase 69 translations must contain zero third-party marketplace names'
);

// ===========================================================================
// 6. Release docs record Phase 69 and the 103/103 score
// ===========================================================================
const status = read('PROJECT_STATUS.md');
assert.ok(status.includes('Phase 69'), 'PROJECT_STATUS.md must record Phase 69');
assert.ok(
  status.includes('103 / 103') || status.includes('103/103'),
  'PROJECT_STATUS.md must record the 103/103 frontend suite score'
);
assert.ok(status.includes('278 / 278'), 'PROJECT_STATUS.md must record 278/278 combined checks');

console.log('Phase 69 universal storefront footer: all checks passed.');
