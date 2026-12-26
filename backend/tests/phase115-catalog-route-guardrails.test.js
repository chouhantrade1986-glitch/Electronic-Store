/* ==========================================================================
   ElectroMart - Phase 115 route guardrails, Render root safety and catalogue
   health contract suite
   --------------------------------------------------------------------------
   Locks the Phase 115 contract:

     1. Static storefront hosting serves `/` as `index.html` (never an
        "Index of /" listing) and returns 404 for dotfiles and private paths.
     2. `render.yaml`, `server.js`, public banner/CMS routes and the admin
        catalogue router keep clear source-of-truth boundaries.
     3. `admin.html` (sign-in gateway) and `admin-dashboard.html` (canonical
        Seller Central dashboard) keep their ownership markers and insights
        contracts.
     4. Catalogue category normalization resolves simple aliases and legacy
        ASUS laptop SKUs non-destructively, while health/export/import routes
        flag missing and malformed category slugs.
     5. Shared predictive search matches product titles across all 11 Indian
        languages and keeps INR (`en-IN`) formatting parity.

   `backend/src/data/db.json` and its backup are never read or written:
   readDb / writeDb are replaced with an in-memory fixture before routes load.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { once } = require("node:events");
const vm = require("node:vm");
const express = require("express");

const ENV_OVERRIDES = {
  NODE_ENV: "test",
  DB_PROVIDER: "json",
  JWT_SECRET: "phase115-catalog-guardrails-jwt-secret-2026-abcdefghijkl",
  PII_ENCRYPTION_KEY: "phase115-catalog-guardrails-pii-key-2026-abcdefghijkl"
};
const previousEnv = {};
Object.keys(ENV_OVERRIDES).forEach((key) => {
  previousEnv[key] = process.env[key];
  process.env[key] = ENV_OVERRIDES[key];
});

const REPO_ROOT = path.join(__dirname, "..", "..");
const readRepoFile = (relativePath) => fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");

const {
  ASUS_LAPTOP_CATEGORY,
  ASUS_LAPTOP_SKUS,
  isMalformedCategorySlug,
  normalizeCatalogProductCategories,
  normalizeCategorySlug
} = require("../src/lib/catalogCategoryNormalization");
const {
  createPublicStaticMiddleware,
  isPublicStaticRequestPath
} = require("../src/lib/publicStatic");

const ADMIN_ID = "phase115-admin";
const ADMIN_EMAIL = "admin.phase115@electromart.test";
const CUSTOMER_ID = "phase115-customer";
const CUSTOMER_EMAIL = "customer.phase115@electromart.test";
const LANGUAGES = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];

function buildFixtureDb() {
  const baseProduct = {
    brand: "ElectroMart",
    listPrice: 169990,
    stock: 10,
    hsnCode: "84713010",
    gstRate: 0.18,
    image: "https://electromart.in/assets/phase115-product.jpg",
    description: "ElectroMart Phase 115 catalogue fixture product.",
    status: "active",
    fulfillment: "fbm"
  };
  return {
    users: [
      {
        id: ADMIN_ID,
        name: "Phase 115 Admin",
        email: ADMIN_EMAIL,
        mobile: "+919800001150",
        role: "admin",
        sessionVersion: 1,
        security: {},
        authActivity: [],
        createdAt: "2024-01-01T00:00:00.000Z"
      },
      {
        id: CUSTOMER_ID,
        name: "Phase 115 Customer",
        email: CUSTOMER_EMAIL,
        mobile: "+919800001151",
        role: "customer",
        sessionVersion: 1,
        security: {},
        authActivity: [],
        createdAt: "2024-01-01T00:00:00.000Z"
      }
    ],
    products: [
      {
        ...baseProduct,
        id: "asus-rog",
        sku: "ASUS-ROG-ZEPHYRUS-G14-GA401II-BM131TS",
        name: "ASUS ROG Zephyrus G14",
        price: 149990,
        category: "accessory"
      },
      {
        ...baseProduct,
        id: "alias-laptop",
        sku: "EM-P115-ALIAS-LAPTOP",
        name: "Alias Category Laptop",
        price: 50990,
        category: "Laptops"
      },
      {
        ...baseProduct,
        id: "bad-cat",
        sku: "EM-P115-BAD-CATEGORY",
        name: "Malformed Category Headphones",
        price: 4990,
        category: "headphones-|-speakers"
      },
      {
        ...baseProduct,
        id: "missing-cat",
        sku: "EM-P115-MISSING-CATEGORY",
        name: "Missing Category Product",
        price: 1990,
        category: ""
      },
      {
        ...baseProduct,
        id: "clean-phone",
        sku: "EM-P115-CLEAN-PHONE",
        name: "ElectroMart Clean Phone",
        price: 15990,
        hsnCode: "85171300",
        category: "mobile"
      }
    ],
    promoBanners: [
      {
        id: "banner-live",
        title: "ElectroMart Festive Sale",
        subtitle: "Live storefront banner",
        badge: "LIVE",
        ctaLabel: "Shop Deals",
        ctaLink: "deals.html",
        active: true,
        createdAt: "2026-12-20T10:00:00.000Z",
        updatedAt: "2026-12-20T10:00:00.000Z"
      },
      {
        id: "banner-hidden",
        title: "Hidden Draft Banner",
        subtitle: "Must never leak publicly",
        badge: "DRAFT",
        ctaLabel: "Preview",
        ctaLink: "deals.html",
        active: false,
        createdAt: "2026-12-21T10:00:00.000Z",
        updatedAt: "2026-12-21T10:00:00.000Z"
      }
    ],
    storefrontCms: {
      draft: {
        content: {
          heroBanners: [{ id: "DRAFT_SECRET_HERO", enabled: true, href: "deals.html", translations: {} }],
          announcements: []
        }
      },
      published: {
        version: 4,
        publishedAt: "2026-12-22T09:00:00.000Z",
        publishedBy: ADMIN_ID,
        content: {
          heroBanners: [{ id: "published-hero", enabled: true, href: "deals.html", translations: {} }],
          announcements: []
        }
      },
      history: []
    },
    coupons: [],
    flashDeals: [],
    flashDealClaims: [],
    inventoryReservations: [],
    orderNotifications: [],
    afterSalesCases: [],
    giftCards: [],
    giftCardRedemptions: [],
    corporateInvoices: [],
    authOtpChallenges: [],
    orderOtpChallenges: [],
    securityAuditLog: [],
    trustScoreEvents: [],
    trustScoreProfiles: {},
    paymentSourceReservations: [],
    exchangeQuotes: [],
    payments: [],
    paymentWebhookEvents: [],
    adminAuditTrail: [],
    b2bRfqs: [],
    itcProfiles: [],
    itcClaims: []
  };
}

let fixtureDb = buildFixtureDb();
const dbModule = require("../src/lib/db");
dbModule.readDb = () => {
  const snapshot = structuredClone(fixtureDb);
  snapshot.products = normalizeCatalogProductCategories(snapshot.products);
  return snapshot;
};
dbModule.writeDb = (nextDb) => {
  fixtureDb = structuredClone(nextDb);
};
dbModule.withWriteLock = async (task) => task();
dbModule.ensureSeedData = () => {};

const bannerRoutes = require("../src/routes/bannerRoutes");
const storefrontCmsRoutes = require("../src/routes/storefrontCmsRoutes");
const catalogStudioRoutes = require("../src/routes/catalogStudioRoutes");
const { signToken } = require("../src/lib/auth");

function tokenFor(userId, options) {
  const user = fixtureDb.users.find((item) => item.id === userId);
  return signToken(user, options);
}

function authHeaders(userId, mfa = false) {
  const tokenOptions = mfa
    ? { adminTwoFactorVerified: true, adminTwoFactorVerifiedAt: "2026-12-26T10:00:00.000Z" }
    : undefined;
  return { Authorization: `Bearer ${tokenFor(userId, tokenOptions)}` };
}

function createBoundaryApp() {
  const app = express();
  app.use(express.json({ limit: "1mb" }));
  app.use("/api/banners", bannerRoutes);
  app.use("/api/cms", storefrontCmsRoutes);
  app.use("/api/admin", catalogStudioRoutes);
  app.use((req, res) => res.status(404).json({ message: "Route not found" }));
  return app;
}

async function startServer(app) {
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    server,
    baseUrl: `http://127.0.0.1:${server.address().port}`
  };
}

async function stopServer(server) {
  await new Promise((resolve) => server.close(resolve));
}

test.after(() => {
  Object.entries(previousEnv).forEach(([key, value]) => {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  });
});

test("Phase 115 static storefront root never lists directories and blocks dotfiles", async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "electromart-phase115-static-"));
  fs.writeFileSync(path.join(tempRoot, "index.html"), "<!doctype html><h1>ElectroMart Storefront</h1>", "utf8");
  fs.writeFileSync(path.join(tempRoot, ".env"), "SECRET=do-not-serve", "utf8");
  fs.mkdirSync(path.join(tempRoot, ".git"), { recursive: true });
  fs.writeFileSync(path.join(tempRoot, ".git", "config"), "[core]\nrepositoryformatversion = 0\n", "utf8");
  fs.mkdirSync(path.join(tempRoot, "backend"), { recursive: true });
  fs.writeFileSync(path.join(tempRoot, "backend", "secret.txt"), "do-not-serve", "utf8");
  fs.writeFileSync(path.join(tempRoot, "opencode.json"), "{\"secret\":true}", "utf8");

  const app = express();
  app.use(createPublicStaticMiddleware({ rootDir: tempRoot }));
  app.use((req, res) => res.status(404).json({ message: "Route not found" }));

  assert.equal(isPublicStaticRequestPath("/"), true);
  for (const blocked of ["/.env", "/.git/config", "/backend/secret.txt", "/opencode.json", "/render.yaml"]) {
    assert.equal(isPublicStaticRequestPath(blocked), false, `${blocked} must be blocked statically`);
  }

  const { server, baseUrl } = await startServer(app);
  try {
    const home = await fetch(`${baseUrl}/`);
    const homeHtml = await home.text();
    assert.equal(home.status, 200);
    assert.match(homeHtml, /ElectroMart Storefront/);
    assert.doesNotMatch(homeHtml, /Index of \//i, "root must never render a directory listing");

    for (const blocked of ["/.env", "/.git/config", "/backend/secret.txt", "/opencode.json"]) {
      const response = await fetch(`${baseUrl}${blocked}`);
      assert.equal(response.status, 404, `${blocked} must return 404`);
      const body = await response.text();
      assert.doesNotMatch(body, /do-not-serve|repositoryformatversion|Index of \//i);
    }
  } finally {
    await stopServer(server);
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("Phase 115 route, Render and admin ownership guardrails are documented and preserved", () => {
  const renderYaml = readRepoFile("render.yaml");
  assert.match(renderYaml, /startCommand:\s*npm --prefix backend start/);
  assert.match(renderYaml, /healthCheckPath:\s*\/api\/health\/ready/);
  assert.ok(renderYaml.includes("Phase 115 root safety"), "render.yaml must document root safety");

  const serverSource = readRepoFile(path.join("backend", "src", "server.js"));
  const bannerMount = serverSource.indexOf('app.use("/api/banners", bannerRoutes);');
  const publicCmsMount = serverSource.indexOf('app.use("/api/cms", storefrontCmsRoutes);');
  const adminCmsMount = serverSource.indexOf('app.use("/api/admin/cms", adminCmsRoutes);');
  const staticMount = serverSource.indexOf("app.use(createPublicStaticMiddleware());");
  const notFoundFallback = serverSource.indexOf('res.status(404).json({ message: "Route not found" });');
  assert.ok(bannerMount > 0 && publicCmsMount > bannerMount, "public banners and CMS mount before static");
  assert.ok(adminCmsMount > 0 && staticMount > adminCmsMount, "admin CMS stays isolated before static");
  assert.ok(notFoundFallback > staticMount, "JSON 404 fallback must run after static middleware");
  assert.match(serverSource, /never a directory/);

  const bannerSource = readRepoFile(path.join("backend", "src", "routes", "bannerRoutes.js"));
  assert.ok(bannerSource.includes("Phase 115 source-of-truth boundary"));
  assert.match(bannerSource, /router\.get\("\/",/);
  assert.match(bannerSource, /listPublicBanners/);
  assert.match(bannerSource, /Cache-Control", "no-store"/);
  assert.doesNotMatch(bannerSource, /router\.(post|put|patch|delete)\(/);

  const cmsSource = readRepoFile(path.join("backend", "src", "routes", "storefrontCmsRoutes.js"));
  assert.ok(cmsSource.includes("Phase 115 source-of-truth boundary"));
  assert.match(cmsSource, /router\.get\("\/storefront",/);
  assert.match(cmsSource, /publicCmsView/);
  assert.match(cmsSource, /Cache-Control", "no-store"/);
  assert.doesNotMatch(cmsSource, /router\.(post|put|patch|delete)\(/);

  const adminHtml = readRepoFile("admin.html");
  const dashboardHtml = readRepoFile("admin-dashboard.html");
  assert.ok(adminHtml.includes("admin.html is the Admin Portal sign-in gateway"));
  assert.ok(adminHtml.includes('id="emInsightsPanel"'));
  assert.ok(adminHtml.includes("auth.html?mode=admin&redirect=admin-dashboard.html"));
  assert.ok(dashboardHtml.includes("admin-dashboard.html is the canonical Seller Central"));
  assert.ok(dashboardHtml.includes('id="emInsightsPanel"'));
  assert.ok(dashboardHtml.includes("admin-dashboard.js"));

  const catalogHtml = readRepoFile("admin-catalog.html");
  const catalogJs = readRepoFile("admin-catalog.js");
  assert.ok(catalogHtml.includes('id="p102ProductCategory"'));
  assert.ok(catalogHtml.includes('list="p102CategorySuggestions"'));
  assert.ok(catalogHtml.includes('data-category-normalization="phase115"'));
  assert.ok(catalogHtml.includes("admin-catalog.js?v=20261226a"));
  for (const marker of [
    "collectLocalizedProductText",
    "normalizeCategorySlug",
    "MISSING_CATEGORY",
    "MALFORMED_CATEGORY",
    "window.EMCurrency.format",
    "p102_category_hint"
  ]) {
    assert.ok(catalogJs.includes(marker), `admin-catalog.js must include ${marker}`);
  }
  for (const lang of LANGUAGES) {
    assert.ok(catalogJs.includes(`'${lang}'`), `admin catalogue search must include language ${lang}`);
  }
});

test("Phase 115 category normalization is non-destructive and resolves aliases canonically", () => {
  assert.equal(normalizeCategorySlug(" Accessories "), "accessory");
  assert.equal(normalizeCategorySlug("Computers"), "computer");
  assert.equal(normalizeCategorySlug("Mobiles"), "mobile");
  assert.equal(normalizeCategorySlug("Laptops"), "laptop");
  assert.equal(normalizeCategorySlug("Printers"), "printer");
  assert.equal(normalizeCategorySlug("headphones-|-speakers"), "headphones-speakers");
  assert.equal(normalizeCategorySlug("tv-&-home-cinema"), "tv-and-home-cinema");
  assert.equal(normalizeCategorySlug("  "), "");
  assert.equal(normalizeCategorySlug(null), "");

  assert.equal(isMalformedCategorySlug("headphones-|-speakers"), true);
  assert.equal(isMalformedCategorySlug("tv-&-home-cinema"), true);
  assert.equal(isMalformedCategorySlug("laptop_accessories"), true);
  assert.equal(isMalformedCategorySlug("Laptop"), true);
  assert.equal(isMalformedCategorySlug("  "), true);
  assert.equal(isMalformedCategorySlug("asus-laptop"), false);
  assert.equal(isMalformedCategorySlug("mobile"), false);

  const source = [
    ...ASUS_LAPTOP_SKUS.map((sku, index) => ({
      id: `asus-${index}`,
      sku,
      category: "accessory"
    })),
    { id: "alias", sku: "EM-ALIAS", category: "Mobiles" },
    { id: "complex", sku: "EM-COMPLEX", category: "headphones-|-speakers" }
  ];
  const snapshot = JSON.stringify(source);
  const normalized = normalizeCatalogProductCategories(source);
  assert.notEqual(normalized, source, "normalization returns a new array");
  assert.equal(JSON.stringify(source), snapshot, "source products and array must not be mutated");

  ASUS_LAPTOP_SKUS.forEach((sku, index) => {
    assert.equal(normalized[index].category, ASUS_LAPTOP_CATEGORY, `${sku} must map to asus-laptop`);
  });
  assert.equal(normalized[ASUS_LAPTOP_SKUS.length].category, "mobile");
  assert.equal(normalized[ASUS_LAPTOP_SKUS.length + 1].category, "headphones-|-speakers");
  const nonArray = { products: [] };
  assert.equal(normalizeCatalogProductCategories(nonArray), nonArray);
});

test("Phase 115 public banners and CMS routes expose only published public data", async () => {
  const { server, baseUrl } = await startServer(createBoundaryApp());
  try {
    const banners = await fetch(`${baseUrl}/api/banners`);
    const bannerBody = await banners.json();
    assert.equal(banners.status, 200);
    assert.match(String(banners.headers.get("cache-control")), /no-store/);
    assert.equal(bannerBody.ok, true);
    assert.equal(bannerBody.count, 1);
    assert.equal(bannerBody.banners.length, 1);
    assert.equal(bannerBody.banners[0].id, "banner-live");
    assert.ok(!JSON.stringify(bannerBody).includes("Hidden Draft Banner"), "inactive banners must not leak");

    const bannerWrite = await fetch(`${baseUrl}/api/banners`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Should not be accepted" })
    });
    assert.equal(bannerWrite.status, 404, "public banner endpoint must stay read-only");
    await bannerWrite.json();

    const cms = await fetch(`${baseUrl}/api/cms/storefront`);
    const cmsBody = await cms.json();
    assert.equal(cms.status, 200);
    assert.match(String(cms.headers.get("cache-control")), /no-store/);
    assert.equal(cmsBody.ok, true);
    assert.equal(cmsBody.published, true);
    assert.equal(cmsBody.version, 4);
    assert.equal(cmsBody.currency, "INR");
    assert.ok(JSON.stringify(cmsBody).includes("published-hero"));
    assert.ok(!JSON.stringify(cmsBody).includes("DRAFT_SECRET_HERO"), "draft CMS content must not leak");

    const hiddenDraft = await fetch(`${baseUrl}/api/cms/draft`);
    assert.equal(hiddenDraft.status, 404, "public CMS router must not expose draft endpoints");
    await hiddenDraft.json();
    const adminDraft = await fetch(`${baseUrl}/api/admin/cms/draft`);
    assert.ok([401, 404].includes(adminDraft.status), "admin CMS draft must stay behind admin auth isolation");
    assert.notEqual(adminDraft.status, 200);
    await adminDraft.text();
    const cmsWrite = await fetch(`${baseUrl}/api/cms/storefront`, { method: "POST" });
    assert.equal(cmsWrite.status, 404, "public CMS endpoint must stay read-only");
    await cmsWrite.json();
  } finally {
    await stopServer(server);
  }
});

test("Phase 115 catalogue health, completeness, export and import normalize categories", async () => {
  const { server, baseUrl } = await startServer(createBoundaryApp());
  const adminMfaHeaders = authHeaders(ADMIN_ID, true);
  try {
    const anonymousHealth = await fetch(`${baseUrl}/api/admin/catalog/health`);
    assert.equal(anonymousHealth.status, 401);
    await anonymousHealth.json();

    const customerHealth = await fetch(`${baseUrl}/api/admin/catalog/health`, {
      headers: authHeaders(CUSTOMER_ID)
    });
    assert.equal(customerHealth.status, 403);
    await customerHealth.json();

    const healthResponse = await fetch(`${baseUrl}/api/admin/catalog/health`, {
      headers: adminMfaHeaders
    });
    const health = await healthResponse.json();
    assert.equal(healthResponse.status, 200);
    assert.equal(health.ok, false, "missing category must make catalogue health fail");
    assert.equal(health.total, 5);

    const missingIssue = health.issues.find((issue) => issue.productId === "missing-cat" && issue.code === "MISSING_CATEGORY");
    assert.ok(missingIssue, "missing category must raise MISSING_CATEGORY");
    assert.equal(missingIssue.severity, "error");

    const malformedIssue = health.issues.find((issue) => issue.productId === "bad-cat" && issue.code === "MALFORMED_CATEGORY");
    assert.ok(malformedIssue, "pipe-separated category must raise MALFORMED_CATEGORY");
    assert.equal(malformedIssue.severity, "warn");
    assert.match(malformedIssue.message, /headphones-speakers/);

    assert.ok(!health.issues.some((issue) => issue.productId === "asus-rog" && /CATEGORY/.test(issue.code)));
    assert.ok(!health.issues.some((issue) => issue.productId === "alias-laptop" && /CATEGORY/.test(issue.code)));

    const completenessResponse = await fetch(`${baseUrl}/api/admin/catalog/completeness`, {
      headers: adminMfaHeaders
    });
    const completeness = await completenessResponse.json();
    assert.equal(completenessResponse.status, 200);
    assert.equal(completeness.total, 5);
    const asusRow = completeness.products.find((item) => item.id === "asus-rog");
    const aliasRow = completeness.products.find((item) => item.id === "alias-laptop");
    assert.equal(asusRow.category, "asus-laptop");
    assert.equal(aliasRow.category, "laptop");
    assert.ok(Number.isFinite(asusRow.percent));

    const exportResponse = await fetch(`${baseUrl}/api/admin/catalog/export`, {
      headers: adminMfaHeaders
    });
    const csv = await exportResponse.text();
    assert.equal(exportResponse.status, 200);
    assert.match(String(exportResponse.headers.get("content-type")), /text\/csv/);
    assert.match(String(exportResponse.headers.get("content-disposition")), /electromart_catalog_export\.csv/);
    const lines = csv.split(/\r?\n/);
    assert.ok(lines[0].startsWith("id,name,brand,category,"));
    assert.match(lines.find((line) => line.startsWith("asus-rog,")) || "", /,asus-laptop,/);
    assert.match(lines.find((line) => line.startsWith("alias-laptop,")) || "", /,laptop,/);
    assert.match(lines.find((line) => line.startsWith("bad-cat,")) || "", /,headphones-speakers,/);

    const importCsv = [
      "id,name,brand,category,price,listPrice,gstRate,hsnCode,sku,stock,image,description",
      ",Wireless Mouse,ElectroMart,Accessories,999,1199,18,84716060,EM-P115-MOUSE,10,https://electromart.in/assets/mouse.jpg,Phase 115 import",
      ",Missing Category Item,ElectroMart,,499,599,18,84716060,EM-P115-NOCAT,5,https://electromart.in/assets/item.jpg,Phase 115 invalid import"
    ].join("\n");

    const importWithoutMfa = await fetch(`${baseUrl}/api/admin/catalog/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeaders(ADMIN_ID) },
      body: JSON.stringify({ csv: importCsv })
    });
    const noMfaBody = await importWithoutMfa.json();
    assert.equal(importWithoutMfa.status, 403);
    assert.equal(noMfaBody.code, "ADMIN_2FA_SESSION_REQUIRED");

    const importResponse = await fetch(`${baseUrl}/api/admin/catalog/import`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...adminMfaHeaders },
      body: JSON.stringify({ csv: importCsv })
    });
    const imported = await importResponse.json();
    assert.equal(importResponse.status, 201);
    assert.equal(imported.ok, true);
    assert.equal(imported.importedCount, 1);
    assert.equal(imported.skippedCount, 1);
    assert.equal(imported.products[0].category, "accessory");
    const stored = fixtureDb.products.find((item) => item.sku === "EM-P115-MOUSE");
    assert.ok(stored, "import must persist the valid normalized product");
    assert.equal(stored.category, "accessory");
    assert.ok(!fixtureDb.products.some((item) => item.sku === "EM-P115-NOCAT"), "invalid category row must be rejected");
    assert.ok(fixtureDb.adminAuditTrail.some((entry) => entry.actionKey === "products_imported"));
  } finally {
    await stopServer(server);
  }
});

test("Phase 115 shared search matches all 11 language title fields and keeps INR parity", () => {
  const source = readRepoFile("shared-search.js");
  const sandbox = {
    window: {
      location: { protocol: "https:", hostname: "electromart.in", port: "" }
    },
    document: {
      querySelectorAll() { return []; },
      querySelector() { return null; }
    },
    localStorage: {
      getItem() { return null; },
      setItem() {}
    },
    navigator: { language: "en" },
    console
  };
  vm.runInNewContext(source, sandbox, { filename: "shared-search.js" });
  const api = sandbox.window.EMSharedSearch;
  assert.ok(api, "shared search must expose its tested helpers");
  assert.deepEqual(Array.from(api.SEARCH_LANGUAGES), LANGUAGES);
  assert.equal(api.categoryLabel("components"), "Components & Parts (RAM, SSD, GPU)");
  assert.equal(api.normalizeCategorySlug("Accessories"), "accessory");
  assert.equal(api.normalizeCategorySlug("Laptops"), "laptop");

  const baseTitle = {};
  LANGUAGES.forEach((lang) => {
    baseTitle[lang] = `ElectroMart Product ${lang}`;
  });
  const product = {
    id: "phase115-localized",
    name: "ElectroMart Product",
    brand: "ElectroMart",
    category: "Laptops",
    price: 123456,
    sku: "EM-P115-LOCALIZED",
    title: baseTitle
  };
  LANGUAGES.forEach((lang) => {
    const token = `ZPHASE115${lang.toUpperCase()}`;
    const localized = {
      ...product,
      title: { ...baseTitle, [lang]: `ElectroMart ${token} localized title` }
    };
    assert.equal(
      api.productMatchesSearch(localized, token.toLowerCase()),
      true,
      `${lang} title field must be searchable`
    );
  });
  assert.equal(api.productMatchesSearch(product, "zphase115notthere"), false);
  assert.equal(api.productMatchesSearch(product, "laptop"), true, "category aliases must match normalized tokens");
  assert.equal(api.productMatchesSearch(product, "electromart"), true);
  assert.equal(api.productMatchesSearch(product, ""), true);

  const expectedMoney = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
  }).format(123456);
  assert.equal(api.money(123456), expectedMoney, "shared search must stay in pan-India INR parity");
  assert.match(api.money(123456), /1,23,456/);
  assert.match(source, /Intl\.NumberFormat\("en-IN",\s*\{[\s\S]*?currency:\s*"INR"/);
  assert.match(source, /const SEARCH_LANGUAGES = \["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"\];/);
});
