/* ==========================================================================
   ElectroMart - Phase 116 repository hygiene and test centralization suite
   --------------------------------------------------------------------------
   Locks the Phase 116 contract:

     1. Active regression entrypoints are centralized in
        `scripts/ci/active-regression-suite.json` and exposed through root npm
        scripts (`test:frontend`, `verify:hygiene`, `test:regression`,
        `release:summary:postdeploy`).
     2. `scratch/` and `legacy-archive/` stay in git history but are isolated
        from runtime/static/Docker/CI entrypoints. The QA static server blocks
        both directories and private runtime paths over HTTP.
     3. CI workflows call the centralized commands instead of raw scratch paths.
     4. A fresh read-only post-deploy verification summary exists in
        `release-evidence/`, and the summary generator is deterministic with
        mocked fetch and only issues read-only GET requests.

   Protected files (`backend/src/data/db.json`, `db.json.bak`, `backend/.env`,
   `opencode.json`, `openconfig.json`) are never read or written here.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const os = require("os");

const REPO_ROOT = path.join(__dirname, "..", "..");
const readRepoFile = (relativePath) => fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");

const MANIFEST_PATH = path.join(REPO_ROOT, "scripts", "ci", "active-regression-suite.json");
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));

const {
  runHygieneChecks
} = require("../../scripts/ci/verify-repo-hygiene");
const {
  resolveFrontendRunner
} = require("../../scripts/ci/run-frontend-regression");
const {
  loadManifest
} = require("../../scripts/ci/run-active-regressions");
const {
  normalizeBaseUrl,
  verifyPostDeployTarget
} = require("../../scripts/ci/postdeploy-verify-summary");
const {
  isBlockedStaticRequestPath,
  createStaticServer
} = require("../../qa-static-server");
const {
  isPublicStaticRequestPath
} = require("../src/lib/publicStatic");

test("Phase 116 active regression manifest centralizes commands and gates", () => {
  assert.equal(manifest.schemaVersion, "phase116.active-regression.v1");
  assert.equal(manifest.directories.frontend.runner, "scratch/run_all_tests.js");
  assert.equal(manifest.directories.legacyArchive, "legacy-archive");
  assert.deepEqual(manifest.isolatedFromRuntime, ["scratch", "legacy-archive"]);
  assert.deepEqual(
    manifest.gates.map((gate) => gate.id),
    ["frontend", "backend-unit", "security-audit", "brand-safety"]
  );
  for (const gate of manifest.gates) {
    assert.ok(gate.executable && Array.isArray(gate.args) && gate.args.length > 0, `${gate.id} gate must declare executable/args`);
    assert.ok(fs.existsSync(path.join(REPO_ROOT, gate.cwd || ".")), `${gate.id} gate cwd must exist`);
  }
  assert.ok(manifest.ci.workflows.includes(".github/workflows/release-guardrails.yml"));
  assert.ok(manifest.ci.workflows.includes(".github/workflows/smoke-suite.yml"));
  assert.equal(manifest.ci.hygieneCommand, "npm run verify:hygiene");
  assert.equal(manifest.ci.frontendCommand, "npm run test:frontend");
  assert.ok(manifest.ci.frontendWorkflows.includes(".github/workflows/release-guardrails.yml"));

  const packageJson = JSON.parse(readRepoFile("package.json"));
  for (const scriptName of ["verify:hygiene", "test:frontend", "test:regression", "release:summary:postdeploy"]) {
    assert.ok(packageJson.scripts[scriptName], `package.json must expose ${scriptName}`);
  }
  const normalizedManifest = loadManifest();
  assert.equal(normalizedManifest.gates.length, 4);
  const frontendRunner = resolveFrontendRunner();
  assert.equal(frontendRunner.runner, "scratch/run_all_tests.js");
  assert.ok(fs.existsSync(frontendRunner.resolvedRunner));
});

test("Phase 116 repository hygiene checks pass and history is preserved", () => {
  const result = runHygieneChecks(REPO_ROOT);
  assert.deepEqual(result.findings, []);
  assert.equal(result.passed, true);
  assert.ok(result.counts.frontendSuites >= 141, "frontend suites must stay discoverable");
  assert.ok(result.counts.backendSuites >= 62, "backend suites must stay discoverable");

  // History-preserving isolation: directories and representative files remain.
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "scratch", "run_all_tests.js")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "scratch", "test-brand-safety-and-legal-compliance.js")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "legacy-archive", "products-clean.js")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "legacy-archive", "README.md")));
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "scratch", "README.md")));

  const dockerignore = readRepoFile(".dockerignore");
  for (const entry of ["scratch/", "legacy-archive/", "release-evidence/", "backend/.env", "db.json"]) {
    assert.ok(dockerignore.includes(entry), `.dockerignore must include ${entry}`);
  }
  const gitattributes = readRepoFile(".gitattributes");
  for (const entry of ["/scratch export-ignore", "/legacy-archive export-ignore"]) {
    assert.ok(gitattributes.includes(entry), `.gitattributes must include "${entry}"`);
  }

  // Runtime static guardrails and QA static server both deny isolated trees.
  for (const blocked of ["/scratch/run_all_tests.js", "/legacy-archive/products-clean.js"]) {
    assert.equal(isPublicStaticRequestPath(blocked), false, `${blocked} must be blocked by public static middleware`);
    assert.equal(isBlockedStaticRequestPath(blocked), true, `${blocked} must be blocked by qa-static-server`);
  }
});

test("Phase 116 CI workflows use centralized regression and hygiene commands", () => {
  const release = readRepoFile(".github/workflows/release-guardrails.yml");
  assert.ok(release.includes("npm run verify:hygiene"));
  assert.ok(release.includes("npm run test:frontend"));
  assert.ok(release.includes("npm run release:summary:postdeploy"));
  assert.doesNotMatch(release, /\bnode\s+scratch\//);
  assert.doesNotMatch(release, /legacy-archive/);

  const smoke = readRepoFile(".github/workflows/smoke-suite.yml");
  assert.ok(smoke.includes("npm run verify:hygiene"));
  assert.doesNotMatch(smoke, /\bnode\s+scratch\//);
  assert.doesNotMatch(smoke, /legacy-archive/);

  // Storefront HTML/scripts must not load scratch or legacy archive assets.
  const rootEntries = fs.readdirSync(REPO_ROOT).filter((name) => name.endsWith(".html"));
  for (const htmlFile of rootEntries) {
    const html = readRepoFile(htmlFile);
    assert.doesNotMatch(html, /(?:src|href)\s*=\s*["'][^"']*(?:scratch|legacy-archive)\//i, `${htmlFile} must not reference isolated folders`);
  }
});

test("Phase 116 qa-static-server blocks scratch, legacy archive and private runtime paths", async () => {
  for (const blocked of [
    "/scratch/run_all_tests.js",
    "/legacy-archive/products-clean.js",
    "/backend/.env",
    "/backend/src/server.js",
    "/.env",
    "/.git/config",
    "/opencode.json",
    "/openconfig.json",
    "/package.json",
    "/render.yaml",
    "/release-evidence/summary.json",
    "/%2e%2e/backend/.env"
  ]) {
    assert.equal(isBlockedStaticRequestPath(blocked), true, `${blocked} must be blocked`);
  }
  for (const allowed of ["/", "/index.html", "/translations.js", "/icons/icon-192.png", "/products-data.js"]) {
    assert.equal(isBlockedStaticRequestPath(allowed), false, `${allowed} must remain served`);
  }

  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "electromart-phase116-static-"));
  fs.writeFileSync(path.join(tempRoot, "index.html"), "<h1>ElectroMart Storefront</h1>", "utf8");
  fs.mkdirSync(path.join(tempRoot, "scratch"), { recursive: true });
  fs.writeFileSync(path.join(tempRoot, "scratch", "run_all_tests.js"), "console.log('SCRATCH_SECRET');", "utf8");
  fs.mkdirSync(path.join(tempRoot, "legacy-archive"), { recursive: true });
  fs.writeFileSync(path.join(tempRoot, "legacy-archive", "products-clean.js"), "console.log('LEGACY_SECRET');", "utf8");
  fs.mkdirSync(path.join(tempRoot, "backend"), { recursive: true });
  fs.writeFileSync(path.join(tempRoot, "backend", ".env"), "JWT_SECRET=do-not-leak", "utf8");

  const server = createStaticServer({ root: tempRoot });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const home = await fetch(`${baseUrl}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /ElectroMart Storefront/);

    for (const blocked of [
      "/scratch/run_all_tests.js",
      "/legacy-archive/products-clean.js",
      "/backend/.env"
    ]) {
      const response = await fetch(`${baseUrl}${blocked}`);
      assert.equal(response.status, 404, `${blocked} must return 404 from qa-static-server`);
      const body = await response.text();
      assert.doesNotMatch(body, /SCRATCH_SECRET|LEGACY_SECRET|do-not-leak/);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("Phase 116 post-deploy summary generator performs read-only GET probes and detects regressions", async () => {
  assert.equal(normalizeBaseUrl("https://electromart-k4oy.onrender.com/api/"), "https://electromart-k4oy.onrender.com");
  assert.equal(normalizeBaseUrl("https://electromart-k4oy.onrender.com/"), "https://electromart-k4oy.onrender.com");

  const calls = [];
  const mockFetch = async (url, init) => {
    calls.push({ url, method: init.method });
    const pathname = new URL(url).pathname;
    if (pathname === "/") {
      return new Response("<!doctype html><h1>ElectroMart</h1>", { status: 200, headers: { "Content-Type": "text/html" } });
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
    return new Response(JSON.stringify({ message: "Route not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json" }
    });
  };

  const summary = await verifyPostDeployTarget({
    baseUrl: "https://electromart-k4oy.onrender.com/api",
    commit: "phase116-test",
    fetchImpl: mockFetch,
    maxAttempts: 1,
    retryMs: 0,
    timeoutMs: 2000,
    now: new Date("2026-12-26T04:00:00.000Z")
  });
  assert.equal(summary.kind, "electromart-postdeploy-verification-summary");
  assert.equal(summary.schemaVersion, "phase116.postdeploy-summary.v1");
  assert.equal(summary.readOnly, true);
  assert.equal(summary.passed, true);
  assert.equal(summary.baseUrl, "https://electromart-k4oy.onrender.com");
  assert.equal(summary.commit, "phase116-test");
  assert.equal(summary.generatedAt, "2026-12-26T04:00:00.000Z");
  assert.equal(summary.summary.total, 10);
  assert.equal(summary.summary.passed, 10);
  assert.equal(summary.summary.failed, 0);
  for (const check of summary.checks) {
    assert.equal(check.method, "GET");
    assert.equal(check.passed, true, `${check.id} must pass`);
  }
  for (const id of ["scratch-isolation", "legacy-archive-isolation", "dotfile-env-blocked", "release-evidence-blocked"]) {
    assert.ok(summary.checks.some((check) => check.id === id), `${id} check must exist`);
  }
  assert.ok(calls.length >= 10);
  assert.ok(calls.every((call) => call.method === "GET"), "post-deploy verification must only issue read-only GET requests");

  const failingFetch = async (url) => {
    const pathname = new URL(url).pathname;
    if (pathname === "/") {
      return new Response("<html><title>Index of /</title></html>", { status: 200 });
    }
    return mockFetch(url, { method: "GET" });
  };
  const failed = await verifyPostDeployTarget({
    baseUrl: "https://electromart-k4oy.onrender.com",
    fetchImpl: failingFetch,
    maxAttempts: 1,
    retryMs: 0,
    timeoutMs: 2000,
    now: new Date("2026-12-26T04:05:00.000Z")
  });
  assert.equal(failed.passed, false);
  assert.equal(failed.summary.failed, 1);
  const rootCheck = failed.checks.find((check) => check.id === "storefront-root");
  assert.equal(rootCheck.passed, false, "directory listing must fail the root check");
});

test("Phase 116 fresh release-evidence post-deploy summary is committed and valid", () => {
  const evidenceDir = path.join(REPO_ROOT, "release-evidence");
  const files = fs.readdirSync(evidenceDir)
    .filter((name) => /^postdeploy-verification-summary-\d{8}T\d{6}Z\.json$/.test(name))
    .sort();
  assert.ok(files.length >= 1, "release-evidence must contain a fresh postdeploy-verification-summary JSON");

  const summary = JSON.parse(fs.readFileSync(path.join(evidenceDir, files[files.length - 1]), "utf8"));
  assert.equal(summary.kind, "electromart-postdeploy-verification-summary");
  assert.equal(summary.schemaVersion, "phase116.postdeploy-summary.v1");
  assert.equal(summary.readOnly, true);
  assert.equal(summary.baseUrl, "https://electromart-k4oy.onrender.com");
  assert.equal(summary.passed, true);
  assert.ok(summary.commit && summary.commit !== "unknown", "summary must record the verified git commit");
  assert.ok(!Number.isNaN(Date.parse(summary.generatedAt)), "generatedAt must be a valid timestamp");
  assert.ok(summary.summary.total >= 10);
  assert.equal(summary.summary.failed, 0);
  assert.equal(summary.summary.passed, summary.summary.total);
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
    "release-evidence-blocked"
  ]) {
    const check = byId.get(id);
    assert.ok(check, `summary must include ${id}`);
    assert.equal(check.method, "GET", `${id} must be read-only GET`);
    assert.equal(check.passed, true, `${id} must pass`);
  }
  assert.equal(byId.get("dotfile-env-blocked").status, 404);
  assert.equal(byId.get("scratch-isolation").status, 404);
  assert.equal(byId.get("legacy-archive-isolation").status, 404);
  assert.equal(byId.get("api-health-ready").status, 200);
});
