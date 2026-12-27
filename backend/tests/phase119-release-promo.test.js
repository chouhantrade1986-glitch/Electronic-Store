/* ==========================================================================
   ElectroMart - Phase 119 final release verification & promo guardrails
   --------------------------------------------------------------------------
   Locks the Phase 119 deliverables:

     1. INR promo math caps percentage discounts, clamps every code to the
        payable amount and keeps min-order/expiry feedback explicit.
     2. Stacked promos classify shipping vs product discounts independently of
        code order so GST is reduced only by product discounts.
     3. Admin coupon edits cannot turn a flat code into a >100% percentage.
     4. cart.js mirrors checkout.js by excluding shipping vouchers from GST
        discount allocation.
     5. The read-only post-deploy summary can probe SEO metadata and discovery
        files, and a fresh release-evidence summary for Render is committed.
   ========================================================================== */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const {
  computeCouponAmount,
  evaluateCouponRecord,
  normalizeCouponRecord,
  resolveCouponList,
  updateCouponRecord,
  validateCouponForCart,
  validateCouponPayload
} = require("../src/lib/couponEngine");
const { buildOrderPricing } = require("../src/lib/orderCommerce");
const {
  buildChecks,
  verifyPostDeployTarget
} = require("../../scripts/ci/postdeploy-verify-summary");

const ROOT = path.resolve(__dirname, "..", "..");
const FORBIDDEN_BRAND = /\b(amazon|amazons|flipkart|walmart)\b/i;

function fixtureCoupon(overrides = {}) {
  return normalizeCouponRecord({
    code: "TEST10",
    discountType: "percent",
    discountValue: 10,
    maxDiscountCap: 500,
    minOrderAmount: 500,
    ...overrides
  });
}

/* --------------------------------------------------------------------------
   1. INR promo math & validation feedback
   -------------------------------------------------------------------------- */
test("Phase 119 coupon math caps percent discounts and clamps INR totals", () => {
  assert.equal(computeCouponAmount(fixtureCoupon(), 6000, 19), 500);
  assert.equal(computeCouponAmount(fixtureCoupon({ discountValue: 12.5, maxDiscountCap: null }), 1200, 19), 150);
  assert.equal(computeCouponAmount(fixtureCoupon({ discountType: "flat", discountValue: 9999 }), 500, 19), 519);
  assert.equal(computeCouponAmount(fixtureCoupon({ discountType: "shipping", discountValue: 19 }), 6000, 19), 19);
  assert.equal(computeCouponAmount(fixtureCoupon({ discountType: "shipping", discountValue: 19 }), 6000, 0), 0);

  const db = { coupons: [], products: [] };
  const minOrder = validateCouponForCart(db, { code: "save10", subtotal: 400, shipping: 19 });
  assert.equal(minOrder.status, 400);
  assert.equal(minOrder.errorCode, "COUPON_MIN_ORDER");
  assert.equal(minOrder.remainingAmount, 100);
  assert.equal(minOrder.discount, 0);
  assert.equal(minOrder.total, 419);

  const applied = validateCouponForCart(db, { code: "save10", subtotal: 6000, shipping: 19 });
  assert.equal(applied.status, 200);
  assert.equal(applied.errorCode, "");
  assert.equal(applied.discount, 500);
  assert.equal(applied.total, 5519);

  const invalid = validateCouponForCart(db, { code: "not-a-code", subtotal: 6000, shipping: 19 });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.errorCode, "INVALID_COUPON");
  assert.equal(invalid.discount, 0);

  const expiredCoupon = fixtureCoupon({ code: "OLD10", expiresAt: "2025-01-01T00:00:00.000Z" });
  const expired = evaluateCouponRecord(expiredCoupon, 6000, 19, { now: Date.parse("2026-12-27T00:00:00.000Z") });
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, "expired");
  assert.equal(expired.amount, 0);

  const inactiveCoupon = fixtureCoupon({ code: "OFF10", active: false });
  assert.equal(evaluateCouponRecord(inactiveCoupon, 6000, 19).reason, "inactive");

  const exhaustedCoupon = fixtureCoupon({ code: "LIMIT10", usageLimit: 2, usedCount: 2 });
  assert.equal(evaluateCouponRecord(exhaustedCoupon, 6000, 19).reason, "exhausted");
});

/* --------------------------------------------------------------------------
   2. Stacked promo GST allocation independent of code order
   -------------------------------------------------------------------------- */
test("Phase 119 stacked shipping + product promos allocate GST by component, not code order", () => {
  const db = { coupons: [], products: [] };
  const products = [
    {
      id: "p-119-phone",
      name: "ElectroMart Pulse 5G Phone",
      category: "mobile",
      brand: "ElectroMart",
      price: 6000,
      gstRate: 0.18,
      stock: 50,
      status: "active"
    }
  ];
  const items = [{ productId: "p-119-phone", quantity: 1 }];
  const coupons = resolveCouponList(db);

  const shippingFirst = buildOrderPricing(items, products, { couponCode: "FREESHIP,ELECTRO10", coupons });
  const productFirst = buildOrderPricing(items, products, { couponCode: "ELECTRO10,FREESHIP", coupons });

  assert.equal(shippingFirst.ok, true);
  assert.equal(productFirst.ok, true);
  // ELECTRO10: 10% of 6000 = 600 but capped at 500. FREESHIP removes the 19 shipping.
  assert.equal(shippingFirst.subtotal, 6000);
  assert.equal(shippingFirst.shipping, 19);
  assert.equal(shippingFirst.discount, 519);
  assert.equal(shippingFirst.tax, 990, "GST is reduced only by the 500 product discount");
  assert.equal(shippingFirst.total, 6490);
  assert.equal(productFirst.discount, 519);
  assert.equal(productFirst.tax, shippingFirst.tax);
  assert.equal(productFirst.total, shippingFirst.total);

  const shippingOnly = buildOrderPricing(items, products, { couponCode: "FREESHIP", coupons });
  assert.equal(shippingOnly.ok, true);
  assert.equal(shippingOnly.discount, 19);
  assert.equal(shippingOnly.tax, 1080, "A shipping voucher must not reduce GST");
  assert.equal(shippingOnly.total, 7080);
});

/* --------------------------------------------------------------------------
   3. Admin coupon validation guardrails
   -------------------------------------------------------------------------- */
test("Phase 119 admin coupon validation rejects percentages above 100 and over-limit edits", () => {
  const invalidPercent = validateCouponPayload({
    code: "BADPERCENT",
    discountType: "percent",
    discountValue: 101,
    minOrderAmount: 0
  });
  assert.equal(invalidPercent.ok, false);
  assert.match(invalidPercent.errors.join(" "), /100%/);

  const validFullPercent = validateCouponPayload({
    code: "HUNDRED",
    discountType: "percent",
    discountValue: 100,
    minOrderAmount: 0
  });
  assert.equal(validFullPercent.ok, true);
  assert.equal(validFullPercent.record.discountValue, 100);

  const seededTypeOnly = updateCouponRecord({ coupons: [] }, "ELECTRO500", { discountType: "percent" });
  assert.equal(seededTypeOnly.ok, false);
  assert.equal(seededTypeOnly.status, 400);
  assert.match(seededTypeOnly.message, /100%/);

  const seededValid = updateCouponRecord({ coupons: [] }, "ELECTRO500", {
    discountType: "percent",
    discountValue: 50
  });
  assert.equal(seededValid.ok, true);
  assert.equal(seededValid.record.discountType, "percent");
  assert.equal(seededValid.record.discountValue, 50);

  const overLimit = updateCouponRecord({ coupons: [] }, "ELECTRO500", {
    discountType: "percent",
    discountValue: 500
  });
  assert.equal(overLimit.ok, false);
  assert.equal(overLimit.status, 400);
});

/* --------------------------------------------------------------------------
   4. Storefront helper parity
   -------------------------------------------------------------------------- */
test("Phase 119 cart helper classifies shipping discounts independently of stack order", () => {
  const cartSource = fs.readFileSync(path.join(ROOT, "cart.js"), "utf8");
  const checkoutSource = fs.readFileSync(path.join(ROOT, "checkout.js"), "utf8");
  assert.ok(cartSource.includes("shippingComponentDiscount"));
  assert.ok(cartSource.includes("nonShippingDiscount"));
  assert.ok(checkoutSource.includes("shippingComponentDiscount"));
  assert.ok(checkoutSource.includes("nonShippingDiscount"));
  assert.ok(!/appliedCoupon\?\.type\s*!==\s*["']shipping["']/.test(cartSource));
  assert.match(cartSource, /Math\.min\(shipping,\s*Number\(COUPONS\[part\]\.value/);
  assert.match(cartSource, /Math\.max\(0,\s*Number\(coupon\.amount \|\| 0\) - shippingComponentDiscount\)/);
});

/* --------------------------------------------------------------------------
   5. Read-only post-deploy SEO probes
   -------------------------------------------------------------------------- */
test("Phase 119 post-deploy summary performs read-only SEO probes when enabled", async () => {
  const rootHtml = `<!doctype html><html><head>
    <title>ElectroMart - India's Best Electronics Store</title>
    <link rel="canonical" href="https://electromart-k4oy.onrender.com/" />
    <meta name="description" content="Shop electronics at ElectroMart with fast India delivery and GST invoices." />
    <meta property="og:title" content="ElectroMart" />
    <meta property="og:description" content="Shop electronics at ElectroMart." />
    <meta property="og:url" content="https://electromart-k4oy.onrender.com/" />
    <meta property="og:image" content="https://electromart-k4oy.onrender.com/product-placeholder.svg" />
    <meta property="twitter:card" content="summary_large_image" />
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"ElectroMart"}</script>
  </head><body><h1>ElectroMart</h1></body></html>`;

  const mockFetch = async (url, init) => {
    assert.equal(init.method, "GET", "post-deploy probes must stay read-only");
    const pathname = new URL(url).pathname;
    if (pathname === "/") {
      return new Response(rootHtml, { status: 200, headers: { "Content-Type": "text/html" } });
    }
    if (pathname === "/api/health/ready") {
      return new Response(JSON.stringify({ ok: true, status: "ready", service: "electromart-backend" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (pathname === "/api/banners") {
      return new Response(JSON.stringify({ ok: true, count: 0, banners: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
      });
    }
    if (pathname === "/api/cms/storefront") {
      return new Response(JSON.stringify({ ok: true, published: true, version: 1, currency: "INR", content: {} }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }
    if (pathname === "/robots.txt") {
      return new Response("User-agent: *\nDisallow: /admin\nSitemap: https://electromart-k4oy.onrender.com/sitemap.xml\n", {
        status: 200,
        headers: { "Content-Type": "text/plain" }
      });
    }
    if (pathname === "/sitemap.xml") {
      return new Response("<?xml version=\"1.0\"?><urlset><url><loc>https://electromart-k4oy.onrender.com/</loc></url></urlset>", {
        status: 200,
        headers: { "Content-Type": "application/xml" }
      });
    }
    if (pathname === "/llms.txt") {
      return new Response("# ElectroMart\n\n> ElectroMart is an India-focused electronics store.\n", {
        status: 200,
        headers: { "Content-Type": "text/plain" }
      });
    }
    return new Response(JSON.stringify({ message: "Route not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json" }
    });
  };

  assert.equal(buildChecks().length, 10, "legacy Phase 116 checks remain unchanged by default");
  assert.equal(buildChecks({ includeSeo: true }).length, 14);

  const summary = await verifyPostDeployTarget({
    baseUrl: "https://electromart-k4oy.onrender.com",
    commit: "phase119-test",
    fetchImpl: mockFetch,
    maxAttempts: 1,
    retryMs: 0,
    timeoutMs: 2000,
    includeSeo: true,
    now: new Date("2026-12-27T02:30:00.000Z")
  });
  assert.equal(summary.passed, true);
  assert.equal(summary.summary.total, 14);
  assert.equal(summary.summary.passed, 14);
  assert.equal(summary.summary.failed, 0);
  for (const check of summary.checks) {
    assert.equal(check.method, "GET");
    assert.equal(check.passed, true, `${check.id} must pass`);
  }
  const byId = new Map(summary.checks.map((check) => [check.id, check]));
  assert.equal(byId.get("seo-root-tags").status, 200);
  assert.match(byId.get("seo-root-tags").detail, /canonical/i);
  assert.equal(byId.get("seo-robots").path, "/robots.txt");
  assert.equal(byId.get("seo-sitemap").status, 200);
  assert.equal(byId.get("seo-llms").status, 200);

  const missingCanonicalFetch = async (url, init) => {
    if (new URL(url).pathname === "/") {
      return new Response(rootHtml.replace(/<link rel="canonical"[^>]*>/, ""), {
        status: 200,
        headers: { "Content-Type": "text/html" }
      });
    }
    return mockFetch(url, init);
  };
  const failed = await verifyPostDeployTarget({
    baseUrl: "https://electromart-k4oy.onrender.com",
    fetchImpl: missingCanonicalFetch,
    maxAttempts: 1,
    retryMs: 0,
    timeoutMs: 2000,
    includeSeo: true,
    now: new Date("2026-12-27T02:31:00.000Z")
  });
  assert.equal(failed.passed, false);
  const seoCheck = failed.checks.find((check) => check.id === "seo-root-tags");
  assert.equal(seoCheck.passed, false);
  assert.match(seoCheck.detail, /canonical/);
});

/* --------------------------------------------------------------------------
   6. Committed release evidence & roadmap contract
   -------------------------------------------------------------------------- */
test("Phase 119 fresh release-evidence summary is read-only, branded and includes SEO checks", () => {
  const evidenceDir = path.join(ROOT, "release-evidence");
  const files = fs.readdirSync(evidenceDir)
    .filter((name) => /^postdeploy-verification-summary-\d{8}T\d{6}Z\.json$/.test(name))
    .sort();
  assert.ok(files.length >= 1, "release-evidence must contain a postdeploy verification summary");
  const latestPath = path.join(evidenceDir, files[files.length - 1]);
  const raw = fs.readFileSync(latestPath, "utf8");
  const summary = JSON.parse(raw);

  assert.equal(summary.kind, "electromart-postdeploy-verification-summary");
  assert.equal(summary.schemaVersion, "phase116.postdeploy-summary.v1");
  assert.equal(summary.readOnly, true);
  assert.equal(summary.baseUrl, "https://electromart-k4oy.onrender.com");
  assert.equal(summary.passed, true);
  assert.match(summary.commit, /^[0-9a-f]{7,}$/);
  assert.equal(summary.summary.failed, 0);
  assert.ok(summary.summary.total >= 14);
  assert.equal(summary.summary.passed, summary.summary.total);
  assert.ok(!Number.isNaN(Date.parse(summary.generatedAt)));

  const byId = new Map(summary.checks.map((check) => [check.id, check]));
  for (const id of [
    "storefront-root",
    "api-health-ready",
    "public-banners",
    "public-cms",
    "dotfile-env-blocked",
    "dotgit-config-blocked",
    "opencode-config-blocked",
    "scratch-isolation",
    "legacy-archive-isolation",
    "release-evidence-blocked",
    "seo-root-tags",
    "seo-robots",
    "seo-sitemap",
    "seo-llms"
  ]) {
    const check = byId.get(id);
    assert.ok(check, `summary must include ${id}`);
    assert.equal(check.method, "GET", `${id} must be read-only GET`);
    assert.equal(check.passed, true, `${id} must pass`);
  }
  assert.equal(byId.get("storefront-root").status, 200);
  assert.equal(byId.get("api-health-ready").status, 200);
  assert.equal(byId.get("dotfile-env-blocked").status, 404);
  assert.equal(byId.get("seo-root-tags").status, 200);
  assert.match(byId.get("seo-root-tags").detail, /canonical/i);
  assert.ok(!FORBIDDEN_BRAND.test(raw), "release summary must not contain third-party marketplace names");
  for (const check of summary.checks) {
    assert.ok(!/localhost|127\.0\.0\.1/i.test(check.path), "summary must target Render, not localhost");
  }

  const roadmap = fs.readFileSync(path.join(ROOT, "ROADMAP.md"), "utf8");
  assert.match(roadmap, /^# ElectroMart Master Roadmap \(Phases 1-\d+\)/m);
  assert.equal((roadmap.match(/^- \[x\] \*\*Phase 119:/gm) || []).length, 1);
  assert.match(roadmap, /^- \[x\] \*\*Phase 119:\*\* Final Release Verification & Promo\/Coupon Guardrails/m);
  assert.equal((roadmap.match(/^- \[x\] \*\*Phase 117:/gm) || []).length, 1);
});
