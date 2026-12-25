/* ==========================================================================
   ElectroMart — Phase 112 Core Web Vitals RUM & bundle-split backend contract
   --------------------------------------------------------------------------
   1. Bounded webVitalsStore validates metric names/values, keeps a bounded
      ring buffer and computes p75 ratings per Core Web Vital.
   2. Public `/api/perf/vitals` validates beacon batches and returns 202.
   3. Admin `/api/admin/perf/vitals` is auth + 2FA gated and read-only.
   4. Server mounts and no-store cache policy cover the new telemetry routes.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { once } = require("node:events");

process.env.JWT_SECRET = process.env.JWT_SECRET || "phase112-web-vitals-jwt-secret-2026-abcdefghijkl";

const store = require("../src/lib/webVitalsStore");
const dbModule = require("../src/lib/db");

const ADMIN = {
  id: "phase112-admin",
  name: "Phase 112 Admin",
  email: "admin.phase112@electromart.test",
  role: "admin",
  sessionVersion: 1,
  security: {},
  authActivity: [],
  createdAt: "2024-01-01T00:00:00.000Z"
};

const originalReadDb = dbModule.readDb;
dbModule.readDb = () => ({ users: [structuredClone(ADMIN)] });

const express = require("express");
const perfRoutes = require("../src/routes/perfRoutes");
const adminPerfRoutes = require("../src/routes/adminPerfRoutes");
const { signToken } = require("../src/lib/auth");
const { resolveCacheControl } = require("../src/middleware/cacheHeaders");

test("Phase 112 webVitalsStore validates, bounds and summarises field metrics", () => {
  store.resetVitals();
  assert.equal(store.classifyMetric("lcp", 2500), "good");
  assert.equal(store.classifyMetric("lcp", 2501), "needs-improvement");
  assert.equal(store.classifyMetric("lcp", 4001), "poor");
  assert.equal(store.classifyMetric("cls", 0.09), "good");
  assert.equal(store.classifyMetric("inp", 350), "needs-improvement");
  assert.equal(store.classifyMetric("ttfb", 2000), "poor");
  assert.equal(store.classifyMetric("unknown", 1), "unknown");

  assert.equal(store.normalizeVitalSample({ name: "nope", value: 1 }), null);
  assert.equal(store.normalizeVitalSample({ name: "lcp", value: -1 }), null);
  assert.equal(store.normalizeVitalSample({ name: "cls", value: Number.NaN }), null);
  assert.equal(store.normalizeRoute("/products.html?token=secret#frag"), "/products.html");
  assert.equal(store.normalizeVitalSample({ name: "lcp", value: 1800, route: "/?x=1", lang: "xx" }).lang, "en");

  const batch = store.normalizeBatch({
    route: "/index.html?utm=1",
    lang: "hi",
    version: "phase112-v1",
    metrics: [
      { name: "lcp", value: 2000 },
      { name: "cls", value: 0.05 },
      { name: "bad", value: 10 }
    ]
  });
  assert.equal(batch.length, 2);
  assert.equal(batch[0].rating, "good");
  assert.equal(batch[0].route, "/index.html");

  const accepted = store.recordVitalSamples([
    { name: "lcp", value: 2000 },
    { name: "lcp", value: 3000 },
    { name: "lcp", value: 4500 },
    { name: "cls", value: 0.12 },
    { name: "inp", value: 120 }
  ]);
  assert.equal(accepted.length, 5);
  let summary = store.buildVitalsSummary();
  assert.equal(summary.sampleCount, 5);
  assert.equal(summary.metrics.lcp.count, 3);
  assert.equal(summary.metrics.lcp.p75, 4500);
  assert.equal(summary.metrics.lcp.rating, "poor");
  assert.equal(summary.metrics.inp.rating, "good");
  assert.equal(summary.metrics.ttfb.rating, "no-data");

  for (let index = 0; index < store.MAX_SAMPLES + 25; index += 1) {
    store.recordVitalSamples([{ name: "ttfb", value: 200 + index }]);
  }
  summary = store.buildVitalsSummary();
  assert.equal(summary.sampleCount, store.MAX_SAMPLES, "ring buffer must stay bounded");
  assert.equal(store.getRecentVitals(3).length, 3);
  store.resetVitals();
  assert.equal(store.buildVitalsSummary().sampleCount, 0);
});

test("Phase 112 perf route accepts beacon batches and rejects invalid payloads with no-store", async () => {
  store.resetVitals();
  const app = express();
  app.use(express.json());
  app.use("/api/perf", perfRoutes);
  app.use("/api/admin/perf", adminPerfRoutes);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const invalid = await fetch(`${base}/api/perf/vitals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ metrics: [{ name: "bogus", value: 1 }] })
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).code, "INVALID_VITALS_PAYLOAD");

    const accepted = await fetch(`${base}/api/perf/vitals`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        route: "/product-detail.html?id=secret",
        lang: "ta",
        metrics: [
          { name: "lcp", value: 1900 },
          { name: "cls", value: 0.04 },
          { name: "inp", value: 90 },
          { name: "ttfb", value: 400 },
          { name: "fcp", value: 900 }
        ]
      })
    });
    assert.equal(accepted.status, 202);
    const acceptedBody = await accepted.json();
    assert.equal(acceptedBody.ok, true);
    assert.equal(acceptedBody.accepted, 5);
    assert.equal(store.buildVitalsSummary().sampleCount, 5);

    const unauth = await fetch(`${base}/api/admin/perf/vitals`);
    assert.equal(unauth.status, 401);

    const customerToken = signToken({ ...ADMIN, role: "customer" });
    const customer = await fetch(`${base}/api/admin/perf/vitals`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.equal(customer.status, 403);

    const adminNoMfa = await fetch(`${base}/api/admin/perf/vitals`, {
      headers: { Authorization: `Bearer ${signToken(ADMIN)}` }
    });
    assert.equal(adminNoMfa.status, 403);
    assert.equal((await adminNoMfa.json()).code, "ADMIN_2FA_SESSION_REQUIRED");

    const adminMfa = await fetch(`${base}/api/admin/perf/vitals`, {
      headers: { Authorization: `Bearer ${signToken(ADMIN, { adminTwoFactorVerified: true })}` }
    });
    assert.equal(adminMfa.status, 200);
    const adminBody = await adminMfa.json();
    assert.equal(adminBody.ok, true);
    assert.equal(adminBody.summary.sampleCount, 5);
    assert.equal(adminBody.summary.metrics.lcp.rating, "good");
    assert.ok(Array.isArray(adminBody.recent) && adminBody.recent.length === 5);
    assert.equal(adminBody.thresholds.lcp.good, 2500);
  } finally {
    server.close();
    await once(server, "close");
    store.resetVitals();
  }
});

test("Phase 112 server mounts, browser assets and cache policy are wired", () => {
  const root = path.join(__dirname, "..", "..");
  const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
  const server = read("backend/src/server.js");
  assert.ok(server.includes('require("./routes/perfRoutes")'));
  assert.ok(server.includes('require("./routes/adminPerfRoutes")'));
  assert.ok(server.includes('app.use("/api/perf", perfRoutes)'));
  assert.ok(server.includes('app.use("/api/admin/perf", adminPerfRoutes)'));
  assert.match(resolveCacheControl("GET", "/api/perf/vitals"), /no-store/);
  assert.match(resolveCacheControl("GET", "/api/admin/perf/vitals"), /no-store/);

  for (const file of ["web-vitals.js", "bundle-split.js", "chunks/vitals-report.js", "chunks/route-prefetch.js", "backend/scripts/enterprise-grand-audit.js"]) {
    assert.ok(fs.existsSync(path.join(root, file)), `${file} must exist`);
  }
  const sw = read("sw.js");
  assert.ok(sw.includes('PWA_VERSION = "phase112-v2"'));
  assert.ok(sw.includes("SENSITIVE_NAVIGATION_PATTERN"));
  assert.ok(sw.includes("mustStayNetworkOnly"));
  assert.ok(sw.includes("/api/admin"));
  assert.ok(sw.includes("/api/auth"));
  assert.ok(sw.includes("isResponseCacheable"));
});

test.after(() => {
  dbModule.readDb = originalReadDb;
  store.resetVitals();
});
