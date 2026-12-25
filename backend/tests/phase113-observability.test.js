/* ==========================================================================
   ElectroMart — Phase 113 Production Truth & Observability backend contract
   --------------------------------------------------------------------------
   1. Bounded errorBoundaryStore sanitizes PII/secrets, normalizes kinds and
      routes, and stays capped at MAX_REPORTS.
   2. Public `/api/perf/errors` validates beacon batches; admin
      `/api/admin/perf/errors` is auth + admin + 2FA gated and read-only.
   3. `/api/admin/dashboard` and `/api/admin/sales` exclude cancelled, returned,
      refunded and failed orders from revenue while keeping additive fields.
   4. `/api/admin/audit-trail` and build metadata expose the release tag.
   5. Express errorHandler feeds sanitized server errors into the store.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { once } = require("node:events");

process.env.JWT_SECRET = process.env.JWT_SECRET || "phase113-observability-jwt-secret-2026-abcdefghij";

const store = require("../src/lib/errorBoundaryStore");
const dbModule = require("../src/lib/db");

const ADMIN = {
  id: "phase113-admin",
  name: "Phase 113 Admin",
  email: "admin.phase113@electromart.test",
  role: "admin",
  sessionVersion: 1,
  security: {},
  authActivity: [],
  createdAt: "2024-01-01T00:00:00.000Z"
};

const ORDER_FIXTURE = [
  { id: "o1", userId: "u1", status: "processing", paymentStatus: "paid", total: 1000, items: [{ quantity: 1 }], createdAt: "2026-01-01T10:00:00.000Z" },
  { id: "o2", userId: "u1", status: "shipped", paymentStatus: "authorized", total: 2000, items: [{ quantity: 2 }], createdAt: "2026-01-02T10:00:00.000Z" },
  { id: "o3", userId: "u1", status: "cancelled", paymentStatus: "paid", total: 5000, items: [{ quantity: 1 }], createdAt: "2026-01-03T10:00:00.000Z" },
  { id: "o4", userId: "u1", status: "returned", paymentStatus: "paid", total: 4000, items: [{ quantity: 1 }], createdAt: "2026-01-04T10:00:00.000Z" },
  { id: "o5", userId: "u1", status: "delivered", paymentStatus: "refunded", total: 3000, items: [{ quantity: 1 }], createdAt: "2026-01-05T10:00:00.000Z" },
  { id: "o6", userId: "u1", status: "failed", paymentStatus: "authorized", total: 6000, items: [{ quantity: 1 }], createdAt: "2026-01-06T10:00:00.000Z" },
  { id: "o7", userId: "u1", status: "processing", paymentStatus: "pending", total: 7000, items: [{ quantity: 1 }], createdAt: "2026-01-07T10:00:00.000Z" }
];

function buildFixtureDb() {
  return {
    users: [{ id: "u1", name: "Asha Rao", email: "asha@example.test", role: "customer" }, structuredClone(ADMIN)],
    products: [{ id: "p1", name: "Phone", stock: 4 }, { id: "p2", name: "Laptop", stock: 10 }],
    orders: structuredClone(ORDER_FIXTURE),
    payments: [{ id: "pay1" }],
    backInStockRequests: [{ id: "b1", status: "open" }, { id: "b2", status: "closed" }],
    adminAuditTrail: [
      {
        id: "aud-1",
        createdAt: "2026-01-02T10:00:00.000Z",
        actorName: "Ops Admin",
        actorEmail: "ops@example.test",
        category: "order",
        actionKey: "order_status_update",
        actionLabel: "Order status updated",
        entityId: "o1",
        orderId: "o1",
        summary: "Marked order packed"
      }
    ]
  };
}

const originalReadDb = dbModule.readDb;
dbModule.readDb = () => buildFixtureDb();

const express = require("express");
const perfRoutes = require("../src/routes/perfRoutes");
const adminPerfRoutes = require("../src/routes/adminPerfRoutes");
const adminRoutes = require("../src/routes/adminRoutes");
const { signToken } = require("../src/lib/auth");
const { isNoStorePath, resolveCacheControl } = require("../src/middleware/cacheHeaders");
const { buildBuildMetadata } = require("../src/lib/runtimeHealth");
const { errorHandler } = require("../src/middleware/requestContextMiddleware");

test("Phase 113 errorBoundaryStore sanitizes, normalizes and bounds telemetry", () => {
  store.resetErrorReports();
  assert.equal(store.normalizeRoute("/product-detail.html?id=secret#reviews"), "/product-detail.html");
  assert.equal(store.normalizeRoute("/orders/123456/items"), "/orders/:id/items");
  assert.equal(store.scrubSensitiveText("Bearer abc.def.ghi user a@b.com +919876543210"), "Bearer [redacted] user [email] [phone]");
  const scrubbed = store.scrubSensitiveText("failed token=supersecret&otp=123456 at https://electromart.in/x?token=abc");
  assert.equal(scrubbed.includes("supersecret"), false);
  assert.equal(scrubbed.includes("123456"), false);

  assert.equal(store.normalizeErrorReport(null), null);
  assert.equal(store.normalizeErrorReport(["bad"]), null);
  const report = store.normalizeErrorReport({
    kind: "promise",
    name: "TypeError",
    message: "Could not load for admin@electromart.in",
    route: "/admin-dashboard.html?token=secret",
    lang: "hi",
    component: "admin-dashboard",
    action: "loadAlerts",
    code: "ADMIN_TEST_CODE",
    version: "phase113-v1"
  });
  assert.equal(report.kind, "unhandledrejection");
  assert.equal(report.message, "Could not load for [email]");
  assert.equal(report.route, "/admin-dashboard.html");
  assert.equal(report.lang, "hi");
  assert.equal(report.code, "ADMIN_TEST_CODE");
  assert.match(report.fingerprint, /^[a-f0-9]{16}$/);

  const batch = store.normalizeErrorBatch({
    route: "/cart.html?secret=1",
    lang: "xx",
    errors: Array.from({ length: store.MAX_BATCH + 5 }, (_, index) => ({ message: `boom ${index}` }))
  });
  assert.equal(batch.length, store.MAX_BATCH);
  assert.equal(batch[0].lang, "en");
  assert.equal(batch[0].route, "/cart.html");

  const accepted = store.recordErrorReports(batch);
  assert.equal(accepted.length, store.MAX_BATCH);
  for (let index = 0; index < store.MAX_REPORTS + 20; index += 1) {
    store.recordErrorReports([{ kind: "error", message: `overflow ${index}`, route: "/index.html" }]);
  }
  const summary = store.buildErrorSummary({ limit: 3 });
  assert.equal(summary.totalReports, store.MAX_REPORTS, "store must remain bounded");
  assert.equal(summary.topIssues.length, 3);
  assert.equal(summary.recent.length, 3);
  assert.ok(summary.countsByKind.error > 0);

  const server = store.recordServerError(new Error("db timeout"), { route: "/api/admin/dashboard?x=1", code: "E_TIMEOUT", action: "GET" });
  assert.equal(server.kind, "server");
  assert.equal(server.route, "/api/admin/dashboard");
  assert.equal(server.component, "express-error-boundary");
  store.resetErrorReports();
  assert.equal(store.buildErrorSummary().totalReports, 0);
});

test("Phase 113 perf error beacon routes are bounded and admin route is triple-gated", async () => {
  store.resetErrorReports();
  const app = express();
  app.use(express.json());
  app.use("/api/perf", perfRoutes);
  app.use("/api/admin/perf", adminPerfRoutes);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const invalid = await fetch(`${base}/api/perf/errors`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ errors: [] })
    });
    assert.equal(invalid.status, 400);
    assert.equal((await invalid.json()).code, "INVALID_ERROR_REPORT");

    const accepted = await fetch(`${base}/api/perf/errors`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        route: "/admin-dashboard.html?token=abc",
        errors: [
          { kind: "boundary", name: "TypeError", message: "failed for user@example.test", component: "admin-dashboard", action: "loadAlerts", route: "/admin-dashboard.html?x=1" },
          { kind: "unhandledrejection", name: "Error", message: "Bearer abc.def.ghi expired", route: "/cart.html" }
        ]
      })
    });
    assert.equal(accepted.status, 202);
    const acceptedBody = await accepted.json();
    assert.equal(acceptedBody.ok, true);
    assert.equal(acceptedBody.accepted, 2);
    assert.equal(acceptedBody.stored, true);

    const unauth = await fetch(`${base}/api/admin/perf/errors`);
    assert.equal(unauth.status, 401);

    const customer = await fetch(`${base}/api/admin/perf/errors`, {
      headers: { Authorization: `Bearer ${signToken({ ...ADMIN, id: "u1", role: "customer", email: "asha@example.test" }, { adminTwoFactorVerified: true })}` }
    });
    assert.equal(customer.status, 403);

    const noMfa = await fetch(`${base}/api/admin/perf/errors`, {
      headers: { Authorization: `Bearer ${signToken(ADMIN)}` }
    });
    assert.equal(noMfa.status, 403);
    assert.equal((await noMfa.json()).code, "ADMIN_2FA_SESSION_REQUIRED");

    const mfa = await fetch(`${base}/api/admin/perf/errors?limit=5`, {
      headers: { Authorization: `Bearer ${signToken(ADMIN, { adminTwoFactorVerified: true })}` }
    });
    assert.equal(mfa.status, 200);
    const body = await mfa.json();
    assert.equal(body.ok, true);
    assert.equal(body.summary.totalReports, 2);
    assert.equal(body.summary.uniqueIssues, 2);
    assert.equal(body.summary.countsByKind.boundary, 1);
    assert.equal(body.summary.countsByKind.unhandledrejection, 1);
    assert.equal(body.recent.length, 2);
    assert.equal(JSON.stringify(body).includes("user@example.test"), false, "stored telemetry must stay sanitized");
    assert.equal(JSON.stringify(body).includes("Bearer abc.def.ghi"), false, "tokens must stay redacted");
  } finally {
    server.close();
    await once(server, "close");
    store.resetErrorReports();
  }
});

test("Phase 113 admin dashboard, sales and audit-trail expose production truth and release metadata", async () => {
  process.env.RELEASE_TAG = "phase113-test-tag";
  process.env.GIT_COMMIT_SHA = "abcdef1234567890";
  const app = express();
  app.use(express.json());
  app.use("/api/admin", adminRoutes);
  app.use((error, req, res, next) => errorHandler(error, req, res, next));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { Authorization: `Bearer ${signToken(ADMIN, { adminTwoFactorVerified: true })}` };
  try {
    const dashboardRes = await fetch(`${base}/api/admin/dashboard`, { headers });
    assert.equal(dashboardRes.status, 200);
    const dashboard = await dashboardRes.json();
    assert.equal(dashboard.ok, true);
    assert.equal(dashboard.products, 2);
    assert.equal(dashboard.users, 2);
    assert.equal(dashboard.orders, ORDER_FIXTURE.length);
    assert.equal(dashboard.payments, 1);
    assert.equal(dashboard.totalRevenue, 3000, "cancelled/returned/refunded/failed orders must not count as revenue");
    assert.equal(dashboard.revenueEligibleOrders, 2);
    assert.equal(dashboard.excludedRevenueOrders, 3);
    assert.equal(dashboard.averageOrderValue, 1500);
    assert.equal(dashboard.openBackInStockRequests, 1);
    assert.equal(dashboard.release.releaseTag, "phase113-test-tag");
    assert.equal(dashboard.release.commitSha, "abcdef1234567890");

    const salesRes = await fetch(`${base}/api/admin/sales`, { headers });
    assert.equal(salesRes.status, 200);
    const sales = await salesRes.json();
    assert.equal(sales.ok, true);
    assert.equal(sales.count, 2);
    assert.equal(sales.totalRevenue, 3000);
    assert.equal(sales.averageOrderValue, 1500);
    assert.equal(sales.excludedRevenueOrders, 3);
    assert.deepEqual(sales.sales.map((sale) => sale.orderId), ["o2", "o1"]);
    assert.deepEqual(sales.revenueExcludedStatuses, ["cancelled", "canceled", "returned", "refunded", "failed"]);

    const auditRes = await fetch(`${base}/api/admin/audit-trail?limit=10`, { headers });
    assert.equal(auditRes.status, 200);
    const audit = await auditRes.json();
    assert.equal(audit.ok, true);
    assert.equal(audit.source, "server");
    assert.equal(audit.totalCount, 1);
    assert.equal(audit.count, 1);
    assert.equal(audit.entries[0].id, "aud-1");
    assert.equal(audit.release.releaseTag, "phase113-test-tag");
    assert.ok(audit.generatedAt);

    const metadata = buildBuildMetadata({ RELEASE_TAG: "custom-tag" });
    assert.equal(metadata.releaseTag, "custom-tag");
    assert.ok(metadata.serviceVersion);
  } finally {
    server.close();
    await once(server, "close");
    delete process.env.RELEASE_TAG;
    delete process.env.GIT_COMMIT_SHA;
  }
});

test("Phase 113 error handler records sanitized server errors without leaking internals", async () => {
  store.resetErrorReports();
  const app = express();
  app.get("/api/phase113-boom", () => {
    const error = new Error("db password=supersecret for admin@electromart.in");
    error.code = "E_PHASE113_BOOM";
    throw error;
  });
  app.use((error, req, res, next) => errorHandler(error, req, res, next));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(`${base}/api/phase113-boom?token=leakme`);
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.message, "Internal server error");
    const recent = store.getRecentErrors(5);
    assert.equal(recent.length, 1);
    assert.equal(recent[0].kind, "server");
    assert.equal(recent[0].route, "/api/phase113-boom");
    assert.equal(recent[0].code, "E_PHASE113_BOOM");
    assert.equal(recent[0].message.includes("supersecret"), false);
    assert.equal(recent[0].message.includes("admin@electromart.in"), false);
  } finally {
    server.close();
    await once(server, "close");
    store.resetErrorReports();
  }
});

test("Phase 113 server wiring, client assets, i18n and no-store policy are present", () => {
  const root = require("node:path").join(__dirname, "..", "..");
  const read = (file) => fs.readFileSync(require("node:path").join(root, file), "utf8");
  const server = read("backend/src/server.js");
  assert.ok(server.includes('app.use("/api/perf", perfRoutes)'));
  assert.ok(server.includes('app.use("/api/admin/perf", adminPerfRoutes)'));
  assert.equal(isNoStorePath("/api/perf/errors"), true);
  assert.equal(isNoStorePath("/api/admin/perf/errors"), true);
  assert.match(resolveCacheControl("GET", "/api/perf/errors"), /no-store/);
  assert.match(resolveCacheControl("GET", "/api/admin/perf/errors"), /no-store/);

  for (const file of ["error-boundary.js", "admin-dashboard.html", "admin-dashboard.js", "admin-audit.html", "admin-audit.js", "translations.js"]) {
    assert.ok(fs.existsSync(require("node:path").join(root, file)), `${file} must exist`);
  }
  const dashboardHtml = read("admin-dashboard.html");
  const auditHtml = read("admin-audit.html");
  assert.ok(dashboardHtml.includes('error-boundary.js?v=20261227a'));
  assert.ok(auditHtml.includes('error-boundary.js?v=20261227a'));
  assert.ok(dashboardHtml.includes('web-vitals.js?v=20261226a" defer'));
  assert.ok(dashboardHtml.includes('bundle-split.js?v=20261226a" defer'));
  assert.ok(dashboardHtml.includes('pwa.js?v=20261218a" defer'));
  assert.ok(dashboardHtml.includes('inr-format.js?v=20261225a'));
  assert.ok(auditHtml.includes('inr-format.js?v=20261225a'));
  assert.ok(read("admin-audit.html").includes("emReleaseHealthPanel"));
  assert.ok(read("admin-dashboard.js").includes("X-Admin-2FA-Session"));
  assert.ok(read("admin-dashboard.js").includes("isRevenueEligibleOrder"));
  assert.ok(read("translations.js").includes("PHASE113_PRODUCTION_TRUTH_I18N"));
});

test.after(() => {
  dbModule.readDb = originalReadDb;
  store.resetErrorReports();
});
