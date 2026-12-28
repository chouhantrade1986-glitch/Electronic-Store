/* ==========================================================================
   ElectroMart - Phase 128 Localization, INR & Storefront SEO completion
   --------------------------------------------------------------------------
   Locks the Phase 128 deliverables:
     1. All 11 language dictionaries keep key parity and every human-readable
        placeholder is translated (including gift-card claim-code context).
     2. EMI route/engine messages use Indian Rupee (₹) formatting, never "Rs".
     3. Remaining customer-facing pages load translations.js + i18n bus, and
        every customer-facing page keeps footer coverage after translations.
     4. Cart / checkout / account / orders are explicitly non-indexable and
        carry valid WebPage JSON-LD tied to the canonical URL/WebSite.
     5. The header.html fragment is never publicly served or indexable.
     6. The web manifest exposes RTL-aware lang/dir for Urdu (ur).
   Protected data files are never read or written by this suite.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const vm = require("node:vm");
const { once } = require("node:events");

const ROOT = path.join(__dirname, "..", "..");
const LANGUAGES = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
const RTL_LANGUAGE = "ur";
const GIFT_CARD_CODE_FORMAT = "EM-GC-XXXXXX-XXXXXX-XXXXXX-XXXXXX";
const HUMAN_PLACEHOLDERS = [
  "smarthome_search_placeholder",
  "launchpad_startup_name_placeholder",
  "launchpad_founder_email_placeholder",
  "launchpad_category_select_placeholder",
  "launchpad_dpiit_placeholder",
  "launchpad_description_placeholder",
  "launchpad_funding_goal_placeholder",
  "launchpad_current_funding_placeholder"
];
const FORMAT_ONLY_PLACEHOLDERS = new Set([
  "edu_college_email_placeholder",
  "p106_track_placeholder"
]);

const readRoot = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

let cachedDictionary = null;

function loadTranslationsDictionary() {
  if (cachedDictionary) return cachedDictionary;
  const code = readRoot("translations.js");
  const noop = () => {};
  const storage = {
    getItem() { return null; },
    setItem: noop,
    removeItem: noop
  };
  const documentStub = {
    documentElement: {
      setAttribute: noop,
      getAttribute() { return null; }
    },
    addEventListener: noop,
    removeEventListener: noop,
    querySelectorAll() { return []; },
    querySelector() { return null; },
    getElementById() { return null; },
    createElement() {
      return { style: {}, setAttribute: noop, appendChild: noop };
    },
    body: {
      appendChild: noop,
      classList: { add: noop, remove: noop, toggle: noop }
    }
  };
  const windowStub = {
    localStorage: storage,
    location: { href: "https://electromart.in/", pathname: "/", search: "", hash: "" },
    addEventListener: noop,
    removeEventListener: noop,
    dispatchEvent: noop,
    requestAnimationFrame: noop,
    setTimeout,
    clearTimeout,
    console
  };
  windowStub.window = windowStub;
  windowStub.document = documentStub;
  const sandbox = {
    window: windowStub,
    document: documentStub,
    localStorage: storage,
    console,
    navigator: { language: "en" },
    CustomEvent: function CustomEvent() {},
    requestAnimationFrame: noop,
    setTimeout,
    clearTimeout,
    location: windowStub.location,
    addEventListener: noop
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: "translations.js", timeout: 30000 });
  cachedDictionary = windowStub.EM_TRANSLATIONS;
  assert.ok(cachedDictionary, "translations.js must expose EM_TRANSLATIONS");
  return cachedDictionary;
}

function extractJsonLd(html) {
  const blocks = [];
  const pattern = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    blocks.push(JSON.parse(match[1]));
  }
  return blocks;
}

function countScriptTags(html, srcPattern) {
  const pattern = new RegExp(`<script\\b[^>]*src=["']${srcPattern}(?:\\?[^"']*)?["'][^>]*>`, "gi");
  return (html.match(pattern) || []).length;
}

function scriptTagIndex(html, srcPattern) {
  return html.search(new RegExp(`<script\\b[^>]*src=["']${srcPattern}(?:\\?[^"']*)?["']`, "i"));
}

test("Phase 128 translations keep 11-language key parity and localize placeholders", () => {
  const dictionary = loadTranslationsDictionary();
  assert.deepEqual(
    Object.keys(dictionary).sort(),
    [...LANGUAGES].sort(),
    "all 11 customer languages must be present"
  );

  const englishKeys = Object.keys(dictionary.en).sort();
  for (const language of LANGUAGES) {
    assert.ok(dictionary[language] && typeof dictionary[language] === "object", `${language} dictionary missing`);
    const keys = Object.keys(dictionary[language]).sort();
    assert.equal(keys.length, englishKeys.length, `${language} must match English key count`);
    for (const key of englishKeys) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(dictionary[language], key),
        `${language} is missing key ${key}`
      );
      const value = dictionary[language][key];
      assert.equal(typeof value, "string", `${language}.${key} must be a string`);
      assert.ok(value.trim().length > 0, `${language}.${key} must not be empty`);
    }
  }

  for (const key of HUMAN_PLACEHOLDERS) {
    const english = dictionary.en[key];
    assert.ok(english && english.trim().length > 0, `English placeholder ${key} missing`);
    for (const language of LANGUAGES) {
      if (language === "en") continue;
      const localized = dictionary[language][key];
      assert.notEqual(
        localized,
        english,
        `${language}.${key} must not stay in English`
      );
      assert.match(
        localized,
        /[^\u0000-\u007F]/,
        `${language}.${key} must use the native script`
      );
    }
  }

  const giftEnglish = dictionary.en.gc_claim_code_placeholder;
  assert.ok(giftEnglish.includes(GIFT_CARD_CODE_FORMAT), "English gift-code placeholder must keep the claim-code format");
  assert.match(giftEnglish, /gift card/i, "English gift-code placeholder must explain the context");
  for (const language of LANGUAGES) {
    const localized = dictionary[language].gc_claim_code_placeholder;
    assert.ok(localized.includes(GIFT_CARD_CODE_FORMAT), `${language} gift-code placeholder must preserve the EM-GC code format`);
    if (language === "en") continue;
    assert.notEqual(localized, giftEnglish, `${language} gift-code placeholder must be localized`);
    assert.match(localized, /[^\u0000-\u007F]/, `${language} gift-code placeholder must include localized context`);
    assert.ok(
      localized.replace(GIFT_CARD_CODE_FORMAT, "").trim().length > 0,
      `${language} gift-code placeholder must explain what to enter`
    );
  }

  // No human-readable placeholder may silently fall back to English.
  for (const key of englishKeys.filter((name) => name.endsWith("_placeholder"))) {
    if (FORMAT_ONLY_PLACEHOLDERS.has(key) || key === "gc_claim_code_placeholder") continue;
    const english = dictionary.en[key];
    for (const language of LANGUAGES) {
      if (language === "en") continue;
      assert.notEqual(
        dictionary[language][key],
        english,
        `${language}.${key} is still untranslated English`
      );
    }
  }

  const giftCardsHtml = readRoot("gift-cards.html");
  assert.ok(
    giftCardsHtml.includes('id="gcClaimCodeInput"') &&
      /id="gcClaimCodeInput"[^>]*data-i18n-placeholder="gc_claim_code_placeholder"/.test(giftCardsHtml),
    "gift-cards.html claim-code input must be wired to gc_claim_code_placeholder"
  );
  assert.ok(
    /data-i18n-placeholder="launchpad_funding_goal_placeholder"/.test(readRoot("launchpad.html")),
    "launchpad.html funding-goal input must stay wired to its placeholder"
  );
});

test("Phase 128 EMI routes and engine format INR with ₹ and never Rs", async () => {
  const emiRoutesSource = readRoot("backend/src/routes/emiRoutes.js");
  const emiEngineSource = readRoot("backend/src/lib/emiEngine.js");
  assert.doesNotMatch(emiRoutesSource, /\bRs\b/, "emiRoutes.js must not contain Rs currency text");
  assert.doesNotMatch(emiEngineSource, /\bRs\b/, "emiEngine.js must not contain Rs currency text");
  assert.ok(emiRoutesSource.includes("₹") || emiRoutesSource.includes("\u20B9"), "emiRoutes.js must use the rupee symbol");

  const express = require("express");
  const emiRoutes = require("../src/routes/emiRoutes");
  const app = express();
  app.use(express.json());
  app.use("/api/emi", emiRoutes);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const offers = await fetch(`${baseUrl}/api/emi/offers?principal=1&tenureMonths=9`);
    assert.equal(offers.status, 400);
    const offersBody = await offers.json();
    assert.equal(offersBody.code, "INVALID_EMI_INPUT");
    assert.match(offersBody.message, /₹10,000/, "minimum amount must be Indian-grouped INR");
    assert.match(offersBody.message, /₹1,00,00,000/, "maximum amount must be Indian-grouped INR");
    assert.doesNotMatch(offersBody.message, /\bRs\b/, "EMI validation must never show Rs");

    const calculation = await fetch(`${baseUrl}/api/emi/calculate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ principal: 5000, annualRate: 13.5, tenureMonths: 9 })
    });
    assert.equal(calculation.status, 400);
    const calculationBody = await calculation.json();
    assert.match(String(calculationBody.message || ""), /₹10,000/);
    assert.doesNotMatch(String(calculationBody.message || ""), /\bRs\b/);
  } finally {
    server.close();
    await once(server, "close");
  }
});

test("Phase 128 customer pages load translations/i18n bus and footer coverage is complete", () => {
  const requiredPages = ["product.html", "catalogs.html", "contact-us.html", "invoice.html"];
  for (const page of requiredPages) {
    const html = readRoot(page);
    assert.equal(countScriptTags(html, "translations\\.js"), 1, `${page} must load translations.js exactly once`);
    assert.equal(countScriptTags(html, "universal-i18n-bus\\.js"), 1, `${page} must load universal-i18n-bus.js exactly once`);
    assert.equal(countScriptTags(html, "footer\\.js"), 1, `${page} must load footer.js exactly once`);
    const translationsIndex = scriptTagIndex(html, "translations\\.js");
    const busIndex = scriptTagIndex(html, "universal-i18n-bus\\.js");
    const footerIndex = scriptTagIndex(html, "footer\\.js");
    assert.ok(translationsIndex > -1 && busIndex > translationsIndex, `${page} must load the i18n bus after translations.js`);
    assert.ok(footerIndex > busIndex, `${page} must load footer.js after the i18n bus`);
    assert.match(html, /i18n-direction-bootstrap\.js/, `${page} must keep the pre-paint direction bootstrap`);
  }

  const excluded = /^(admin-|admin\.html$|qa-|header\.html$|auth\.html$|login\.html$|register\.html$|admin-login\.html$)/i;
  const storefrontPages = fs.readdirSync(ROOT)
    .filter((file) => file.endsWith(".html") && !excluded.test(file))
    .sort();
  assert.ok(storefrontPages.length >= 60, "storefront page set must remain complete");
  for (const page of storefrontPages) {
    const html = readRoot(page);
    assert.equal(countScriptTags(html, "footer\\.js"), 1, `${page} must load footer.js exactly once`);
    assert.equal(countScriptTags(html, "translations\\.js"), 1, `${page} must load translations.js exactly once`);
    assert.equal(countScriptTags(html, "universal-i18n-bus\\.js"), 1, `${page} must load universal-i18n-bus.js exactly once`);
    assert.ok(
      scriptTagIndex(html, "translations\\.js") > -1 &&
        scriptTagIndex(html, "translations\\.js") < scriptTagIndex(html, "footer\\.js"),
      `${page} must load footer.js after translations.js`
    );
    assert.ok(
      scriptTagIndex(html, "universal-i18n-bus\\.js") > -1 &&
        scriptTagIndex(html, "universal-i18n-bus\\.js") < scriptTagIndex(html, "footer\\.js"),
      `${page} must load footer.js after universal-i18n-bus.js`
    );
  }
});

test("Phase 128 private commerce pages stay noindex and ship WebPage JSON-LD policy", () => {
  const seoCatalog = require("../src/lib/seoCatalog");
  assert.equal(typeof seoCatalog.isIndexablePage, "function", "seoCatalog must expose a page indexability policy helper");

  for (const page of ["cart.html", "checkout.html", "account.html", "orders.html"]) {
    const canonical = `https://electromart.in/${page}`;
    assert.equal(seoCatalog.isIndexablePage(`/${page}`), false, `${page} must be non-indexable in the policy`);
    const html = readRoot(page);
    const robots = (html.match(/<meta\s+name=["']robots["']\s+content=["']([^"']+)["']/i) || [])[1] || "";
    assert.match(robots, /noindex/i, `${page} must declare noindex`);
    assert.match(robots, /nofollow/i, `${page} must declare nofollow`);
    assert.match(
      html,
      new RegExp(`<link[^>]+rel=["']canonical["'][^>]+href=["']${canonical.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "i"),
      `${page} must keep its canonical URL`
    );

    const blocks = extractJsonLd(html);
    assert.ok(blocks.length >= 1, `${page} must ship JSON-LD metadata`);
    for (const block of blocks) {
      assert.equal(block["@context"], "https://schema.org", `${page} JSON-LD must use the schema.org context`);
      assert.ok(block["@type"], `${page} JSON-LD must declare @type`);
    }
    const webPage = blocks.find((block) => block["@type"] === "WebPage");
    assert.ok(webPage, `${page} must carry WebPage JSON-LD`);
    assert.equal(webPage.url, canonical, `${page} WebPage JSON-LD must use the canonical URL`);
    assert.equal(webPage["@id"], `${canonical}#webpage`, `${page} WebPage JSON-LD must expose a stable @id`);
    assert.ok(String(webPage.name || "").trim().length > 0, `${page} WebPage JSON-LD needs a name`);
    assert.ok(String(webPage.description || "").trim().length > 0, `${page} WebPage JSON-LD needs a description`);
    assert.equal(webPage.inLanguage, "en-IN", `${page} WebPage JSON-LD must declare inLanguage`);
    assert.equal(
      webPage.isPartOf && webPage.isPartOf["@id"],
      "https://electromart.in/#website",
      `${page} WebPage JSON-LD must link to the ElectroMart WebSite`
    );
  }

  assert.equal(seoCatalog.isIndexablePage("/products.html"), true, "public storefront pages stay indexable");
  assert.equal(seoCatalog.isIndexablePage("/contact-us.html"), true, "contact page stays indexable");
});

test("Phase 128 header.html fragment is blocked from static hosting and robots", async () => {
  const seoCatalog = require("../src/lib/seoCatalog");
  const publicStatic = require("../src/lib/publicStatic");
  const qaStatic = require("../../qa-static-server");

  assert.equal(seoCatalog.isIndexablePage("/header.html"), false, "header.html is a fragment, never an indexable page");
  assert.ok(
    seoCatalog.ROBOTS_DISALLOW.includes("/header.html"),
    "robots.txt policy must disallow /header.html"
  );
  const robots = readRoot("robots.txt").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  assert.equal(
    robots,
    seoCatalog.buildRobotsTxt({ baseUrl: "https://electromart.in" }),
    "static robots.txt must match the live builder"
  );
  assert.ok(robots.split("\n").includes("Disallow: /header.html"), "static robots.txt must block /header.html");

  assert.ok(publicStatic.PUBLIC_STATIC_DENY_FILES.includes("/header.html"), "public static deny list must include /header.html");
  assert.equal(publicStatic.isPublicStaticRequestPath("/header.html"), false, "public static middleware must never serve /header.html");
  assert.equal(qaStatic.isBlockedStaticRequestPath("/header.html"), true, "QA static server must block /header.html");
  assert.ok(qaStatic.PRIVATE_STATIC_FILES.includes("/header.html"), "QA static private file list must include /header.html");

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "electromart-phase128-static-"));
  fs.writeFileSync(path.join(tempRoot, "index.html"), "<h1>ElectroMart Storefront</h1>", "utf8");
  fs.writeFileSync(path.join(tempRoot, "header.html"), "<header id=\"secretHeaderFragment\">FRAGMENT_SECRET</header>", "utf8");

  const qaServer = qaStatic.createStaticServer({ root: tempRoot });
  await new Promise((resolve) => qaServer.listen(0, "127.0.0.1", resolve));
  const qaBase = `http://127.0.0.1:${qaServer.address().port}`;

  const express = require("express");
  const app = express();
  app.use(publicStatic.createPublicStaticMiddleware({ rootDir: tempRoot }));
  app.use((req, res) => res.status(404).json({ message: "Route not found" }));
  const apiServer = app.listen(0, "127.0.0.1");
  await once(apiServer, "listening");
  const apiBase = `http://127.0.0.1:${apiServer.address().port}`;

  try {
    const qaIndex = await fetch(`${qaBase}/index.html`);
    assert.equal(qaIndex.status, 200, "QA static server must still serve normal storefront pages");
    const qaHeader = await fetch(`${qaBase}/header.html`);
    assert.equal(qaHeader.status, 404, "QA static server must return 404 for /header.html");
    const qaBody = await qaHeader.text();
    assert.doesNotMatch(qaBody, /FRAGMENT_SECRET|secretHeaderFragment/, "QA header fragment must not leak");

    const apiIndex = await fetch(`${apiBase}/index.html`);
    assert.equal(apiIndex.status, 200, "public static middleware must still serve normal storefront pages");
    const apiHeader = await fetch(`${apiBase}/header.html`);
    assert.equal(apiHeader.status, 404, "public static middleware must return 404 for /header.html");
    const apiBody = await apiHeader.text();
    assert.doesNotMatch(apiBody, /FRAGMENT_SECRET|secretHeaderFragment/, "header fragment must not leak");
  } finally {
    await new Promise((resolve) => qaServer.close(resolve));
    await new Promise((resolve) => apiServer.close(resolve));
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("Phase 128 manifest exposes RTL-aware lang/dir for Urdu", async () => {
  const seoCatalog = require("../src/lib/seoCatalog");
  const manifest = JSON.parse(readRoot("manifest.webmanifest"));
  assert.equal(manifest.lang, "en-IN", "static manifest fallback must declare en-IN");
  assert.equal(manifest.dir, "ltr", "static manifest fallback must declare ltr");
  assert.equal(typeof seoCatalog.buildLocalizedManifest, "function", "seoCatalog must expose buildLocalizedManifest");

  const originalSnapshot = JSON.stringify(manifest);
  for (const language of LANGUAGES) {
    const localized = seoCatalog.buildLocalizedManifest(manifest, { language });
    assert.equal(localized.lang, `${language}-IN`, `${language} manifest lang must be ${language}-IN`);
    assert.equal(
      localized.dir,
      language === RTL_LANGUAGE ? "rtl" : "ltr",
      `${language} manifest dir must be ${language === RTL_LANGUAGE ? "rtl" : "ltr"}`
    );
    assert.equal(localized.name, manifest.name, `${language} manifest must keep the ElectroMart app name`);
    assert.deepEqual(localized.icons, manifest.icons, `${language} manifest must keep icons`);
    assert.equal(localized.start_url, manifest.start_url, `${language} manifest must keep start_url`);
  }
  const fallback = seoCatalog.buildLocalizedManifest(manifest, { language: "unsupported" });
  assert.equal(fallback.lang, "en-IN");
  assert.equal(fallback.dir, "ltr");
  assert.equal(JSON.stringify(manifest), originalSnapshot, "buildLocalizedManifest must not mutate the base manifest");

  const pwaSource = readRoot("pwa.js");
  assert.ok(pwaSource.includes("manifest.webmanifest"), "pwa.js must manage the manifest link");
  assert.ok(pwaSource.includes("?lang="), "pwa.js must request the manifest for the active language");

  const express = require("express");
  const seoRoutes = require("../src/routes/seoRoutes");
  const app = express();
  app.use(seoRoutes);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const urdu = await fetch(`${baseUrl}/manifest.webmanifest?lang=ur`);
    assert.equal(urdu.status, 200);
    assert.match(String(urdu.headers.get("content-type")), /application\/manifest\+json/);
    const urduManifest = await urdu.json();
    assert.equal(urduManifest.lang, "ur-IN");
    assert.equal(urduManifest.dir, "rtl");
    assert.equal(urduManifest.name, manifest.name);

    const hindi = await fetch(`${baseUrl}/manifest.webmanifest?lang=hi`);
    assert.equal(hindi.status, 200);
    const hindiManifest = await hindi.json();
    assert.equal(hindiManifest.lang, "hi-IN");
    assert.equal(hindiManifest.dir, "ltr");

    const defaultManifest = await fetch(`${baseUrl}/manifest.webmanifest`);
    assert.equal(defaultManifest.status, 200);
    const defaultPayload = await defaultManifest.json();
    assert.equal(defaultPayload.lang, "en-IN");
    assert.equal(defaultPayload.dir, "ltr");
  } finally {
    server.close();
    await once(server, "close");
  }
});
