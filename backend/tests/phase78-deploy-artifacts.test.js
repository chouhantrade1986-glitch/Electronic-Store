/* ==========================================================================
   ElectroMart — Phase 78 zero-cost Render Free Tier deployment artefacts
   --------------------------------------------------------------------------
   Locks the single-service deployment contract:

     1. render.yaml is a real free-plan blueprint: no paid disk, no paid
        instance, Render-injected PORT, `npm ci` build and `/api/health/ready`.
     2. backend/.env.production.example matches every variable the production
        preflight validates, using the free `*.onrender.com` URL.
     3. security headers / origin allowlist accept the Render subdomain while
        keeping electromart.in as the canonical fallback and rejecting others.
     4. sitemap + robots are generated against the Render base URL.
     5. production preflight passes the Render environment (and rejects a
        localhost URL).
     6. server.js binds PORT/0.0.0.0 and the allowlisted static handler serves
        the storefront without exposing backend secrets or config files.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const express = require("express");
const { once } = require("node:events");

const {
  buildStrictOriginAllowlist,
  enforceOriginAllowlist
} = require("../src/middleware/securityHeaders");
const {
  buildRobotsTxt,
  buildSitemapXml,
  normalizeSiteBaseUrl
} = require("../src/lib/seoCatalog");
const { runPreflight } = require("../scripts/preflight-check");
const {
  createPublicStaticMiddleware,
  isPublicStaticRequestPath
} = require("../src/lib/publicStatic");

const REPO_ROOT = path.join(__dirname, "..", "..");
const RENDER_ORIGIN = "https://electromart-k4oy.onrender.com";
const RENDER_API_URL = `${RENDER_ORIGIN}/api`;

function readRepoFile(relativePath) {
  return fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");
}

function parseEnvExample(text) {
  const env = {};
  for (const rawLine of String(text || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator === -1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function createTempDb(payload) {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "electromart-phase78-"));
  const dbPath = path.join(tempDir, "db.json");
  fs.writeFileSync(dbPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return { tempDir, dbPath };
}

/* --------------------------------------------------------------------------
   1. render.yaml is a zero-cost, single-service blueprint
   -------------------------------------------------------------------------- */
test("Phase 78 render.yaml is a free-plan blueprint with no paid resources", () => {
  const renderYaml = readRepoFile("render.yaml");

  assert.match(renderYaml, /type:\s*web/);
  assert.match(renderYaml, /runtime:\s*node/);
  assert.match(renderYaml, /plan:\s*free/);
  assert.doesNotMatch(renderYaml, /plan:\s*(starter|standard|pro|professional)/i);
  assert.doesNotMatch(renderYaml, /^\s*disk:/m, "a free blueprint must not attach a paid disk");
  assert.doesNotMatch(renderYaml, /^\s*key:\s*PORT\s*$/m, "Render injects PORT; it must not be hard-coded");

  assert.match(renderYaml, /buildCommand:\s*npm --prefix backend ci/);
  assert.match(renderYaml, /startCommand:\s*npm --prefix backend start/);
  assert.match(renderYaml, /healthCheckPath:\s*\/api\/health\/ready/);
  assert.match(renderYaml, /autoDeploy:\s*true/);

  assert.match(renderYaml, /PUBLIC_STORE_BASE_URL[\s\S]{0,80}https:\/\/electromart-k4oy\.onrender\.com/);
  assert.match(renderYaml, /PUBLIC_API_BASE_URL[\s\S]{0,80}https:\/\/electromart-k4oy\.onrender\.com\/api/);
  assert.match(renderYaml, /CORS_ALLOWED_ORIGINS[\s\S]{0,80}https:\/\/electromart-k4oy\.onrender\.com/);
  assert.match(renderYaml, /NODE_VERSION[\s\S]{0,40}value:\s*"24"/);
  assert.match(renderYaml, /NODE_ENV[\s\S]{0,40}value:\s*production/);

  for (const key of ["JWT_SECRET", "PII_ENCRYPTION_KEY", "OTP_HASH_PEPPER"]) {
    assert.match(renderYaml, new RegExp(`${key}[\\s\\S]{0,40}sync:\\s*false`), `${key} must be dashboard-managed`);
  }
  for (const key of ["RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET"]) {
    assert.ok(renderYaml.includes(key), `render.yaml must declare ${key}`);
  }
});

/* --------------------------------------------------------------------------
   2. .env.production.example matches the production preflight contract
   -------------------------------------------------------------------------- */
test("Phase 78 .env.production.example carries the Render URL and every preflight key", () => {
  const examplePath = path.join(REPO_ROOT, "backend", ".env.production.example");
  assert.equal(fs.existsSync(examplePath), true, "backend/.env.production.example must exist");

  const env = parseEnvExample(fs.readFileSync(examplePath, "utf8"));
  assert.equal(env.NODE_ENV, "production");
  assert.equal(env.APP_RUNTIME_ENV, "production");
  assert.equal(env.PUBLIC_STORE_BASE_URL, RENDER_ORIGIN);
  assert.equal(env.PUBLIC_API_BASE_URL, RENDER_API_URL);
  assert.equal(env.CORS_ALLOWED_ORIGINS, RENDER_ORIGIN);
  assert.equal(env.ALLOW_PASSWORD_AUTH_FALLBACK, "false");
  assert.equal(env.ALLOW_SEEDED_DEMO_USERS, "false");
  assert.equal(env.PAYMENT_PROVIDER, "razorpay");

  for (const key of [
    "JWT_SECRET",
    "PII_ENCRYPTION_KEY",
    "OTP_HASH_PEPPER",
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "RAZORPAY_WEBHOOK_SECRET",
    "PHONE_VERIFICATION_MODE",
    "DB_PROVIDER"
  ]) {
    assert.ok(Object.prototype.hasOwnProperty.call(env, key), `example env must document ${key}`);
  }

  const exampleText = fs.readFileSync(examplePath, "utf8");
  assert.match(exampleText, /randomBytes\(48\)/, "JWT generation instruction must be documented");
  assert.match(exampleText, /randomBytes\(32\)/, "PII/OTP generation instruction must be documented");
  assert.doesNotMatch(exampleText, /https:\/\/electromart\.in/, "free-tier example must not require the paid custom domain");
});

/* --------------------------------------------------------------------------
   3. Security headers / origin allowlist accept the Render subdomain
   -------------------------------------------------------------------------- */
test("Phase 78 origin allowlist accepts the Render subdomain and keeps electromart.in fallback", () => {
  const allowlist = buildStrictOriginAllowlist({
    APP_RUNTIME_ENV: "production",
    PUBLIC_STORE_BASE_URL: RENDER_ORIGIN,
    PUBLIC_API_BASE_URL: RENDER_API_URL,
    CORS_ALLOWED_ORIGINS: RENDER_ORIGIN
  });

  assert.ok(allowlist.includes(RENDER_ORIGIN));
  assert.ok(allowlist.includes("https://electromart.in"), "canonical domain must remain the default");
  assert.ok(allowlist.includes("https://www.electromart.in"));

  const fallback = buildStrictOriginAllowlist({ APP_RUNTIME_ENV: "production" });
  assert.ok(fallback.includes("https://electromart.in"));
  assert.ok(fallback.includes("https://www.electromart.in"));
});

test("Phase 78 origin guard allows Render and returns 403 for unknown origins", async () => {
  const app = express();
  app.use(enforceOriginAllowlist({
    APP_RUNTIME_ENV: "production",
    PUBLIC_STORE_BASE_URL: RENDER_ORIGIN,
    PUBLIC_API_BASE_URL: RENDER_API_URL,
    CORS_ALLOWED_ORIGINS: RENDER_ORIGIN
  }));
  app.get("/probe", (req, res) => res.json({ ok: true }));

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const allowed = await fetch(`${baseUrl}/probe`, { headers: { Origin: RENDER_ORIGIN } });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get("access-control-allow-origin"), RENDER_ORIGIN);
    await allowed.json();

    const blocked = await fetch(`${baseUrl}/probe`, { headers: { Origin: "https://evil.example" } });
    assert.equal(blocked.status, 403);
    assert.equal((await blocked.json()).code, "CORS_ORIGIN_DENIED");

    const noOrigin = await fetch(`${baseUrl}/probe`);
    assert.equal(noOrigin.status, 200);
    await noOrigin.json();
  } finally {
    server.close();
    await once(server, "close");
  }
});

/* --------------------------------------------------------------------------
   4. Sitemap / robots use the Render base URL
   -------------------------------------------------------------------------- */
test("Phase 78 sitemap and robots are generated against the Render subdomain", () => {
  assert.equal(normalizeSiteBaseUrl(`${RENDER_ORIGIN}/`), RENDER_ORIGIN);

  const xml = buildSitemapXml(
    [{ id: "render-p1", status: "active", updatedAt: "2026-12-16T00:00:00.000Z" }],
    { baseUrl: RENDER_ORIGIN }
  );
  assert.match(xml, /<loc>https:\/\/electromart-k4oy\.onrender\.com\/<\/loc>/);
  assert.ok(xml.includes(`${RENDER_ORIGIN}/product-detail.html?id=render-p1`));
  assert.doesNotMatch(xml, /localhost|127\.0\.0\.1/);

  const robots = buildRobotsTxt({ baseUrl: RENDER_ORIGIN });
  assert.ok(robots.includes(`Sitemap: ${RENDER_ORIGIN}/sitemap.xml`));
  assert.doesNotMatch(robots, /localhost|127\.0\.0\.1/);
});

/* --------------------------------------------------------------------------
   5. Production preflight accepts the Render environment
   -------------------------------------------------------------------------- */
test("Phase 78 preflight passes the Render environment and rejects localhost", () => {
  const { tempDir, dbPath } = createTempDb({ users: [], products: [{ id: "render-p1" }] });
  const example = parseEnvExample(readRepoFile(path.join("backend", ".env.production.example")));
  const strongEnv = {
    ...example,
    JWT_SECRET: "phase78-render-jwt-secret-2026-strong-value-abcdef",
    PII_ENCRYPTION_KEY: "phase78-render-pii-key-2026-strong-value-abcdefgh",
    OTP_HASH_PEPPER: "phase78-render-otp-pepper-2026-strong-value",
    RAZORPAY_KEY_ID: "rzp_live_Phase78Render",
    RAZORPAY_KEY_SECRET: "phase78-render-razorpay-secret-2026",
    RAZORPAY_WEBHOOK_SECRET: "phase78-render-webhook-secret-2026"
  };

  try {
    const report = runPreflight({ env: strongEnv, dbPath, profile: "production" });
    assert.equal(report.ok, true, JSON.stringify(report.checks.filter((check) => check.status === "fail")));
    assert.equal(report.summary.fail, 0);
    assert.ok(report.checks.some((check) => check.id === "PUBLIC_STORE_BASE_URL" && check.status === "pass"));
    assert.ok(report.checks.some((check) => check.id === "PUBLIC_API_BASE_URL" && check.status === "pass"));
    assert.ok(report.checks.some((check) => check.id === "CORS_ALLOWED_ORIGINS" && check.status === "pass"));

    const local = runPreflight({
      env: { ...strongEnv, PUBLIC_STORE_BASE_URL: "http://localhost:5500" },
      dbPath,
      profile: "production"
    });
    assert.equal(local.ok, false);
    assert.ok(local.checks.some((check) => check.id === "PUBLIC_STORE_BASE_URL" && check.status === "fail"));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

/* --------------------------------------------------------------------------
   6. server.js binds Render's PORT/0.0.0.0 and serves only public assets
   -------------------------------------------------------------------------- */
test("Phase 78 server.js binds PORT/0.0.0.0 and mounts the static storefront", () => {
  const serverSource = readRepoFile(path.join("backend", "src", "server.js"));
  assert.match(serverSource, /const PORT = process\.env\.PORT \|\| 3000;/);
  assert.match(serverSource, /const HOST = process\.env\.HOST \|\| "0\.0\.0\.0";/);
  assert.match(serverSource, /app\.listen\(PORT, HOST,/);
  assert.match(serverSource, /app\.use\(createPublicStaticMiddleware\(\)\);/);

  const launcherSource = readRepoFile("launch-electromart.js");
  assert.match(launcherSource, /backendEnv\.PORT = "4000"/, "local launcher must keep polling port 4000");
});

test("Phase 78 static path guard blocks secrets, configs and traversal", () => {
  for (const allowed of [
    "/",
    "/index.html",
    "/products.html",
    "/products-data.js",
    "/styles.css",
    "/logo.svg",
    "/favicon.ico",
    "/sitemap.xml",
    "/robots.txt",
    "/products"
  ]) {
    assert.equal(isPublicStaticRequestPath(allowed), true, `${allowed} must be public`);
  }

  for (const blocked of [
    "/backend/src/data/db.json",
    "/backend/.env",
    "/backend/.env.production.example",
    "/opencode.json",
    "/openconfig.json",
    "/package.json",
    "/package-lock.json",
    "/render.yaml",
    "/Dockerfile",
    "/.git/config",
    "/scratch/run_all_tests.js",
    "/qa-reports/ui/index.png",
    "/../backend/src/data/db.json",
    "/%2e%2e/backend/.env",
    "/api/products"
  ]) {
    assert.equal(isPublicStaticRequestPath(blocked), false, `${blocked} must never be served statically`);
  }
});

test("Phase 78 static middleware serves storefront files but never backend secrets", async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "electromart-static-"));
  fs.writeFileSync(path.join(tempRoot, "index.html"), "<h1>ElectroMart</h1>", "utf8");
  fs.writeFileSync(path.join(tempRoot, "products-data.js"), "window.EM_CATALOG = [];", "utf8");
  fs.mkdirSync(path.join(tempRoot, "backend"), { recursive: true });
  fs.writeFileSync(path.join(tempRoot, "backend", "secret.txt"), "do-not-serve", "utf8");
  fs.writeFileSync(path.join(tempRoot, "opencode.json"), "{\"secret\":true}", "utf8");

  const app = express();
  app.use(createPublicStaticMiddleware({ rootDir: tempRoot }));
  app.use((req, res) => res.status(404).json({ message: "Route not found" }));

  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const home = await fetch(`${baseUrl}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /ElectroMart/);

    const asset = await fetch(`${baseUrl}/products-data.js`);
    assert.equal(asset.status, 200);
    assert.match(String(asset.headers.get("cache-control")), /max-age=3600/);
    await asset.text();

    for (const blocked of ["/backend/secret.txt", "/opencode.json", "/package.json", "/render.yaml"]) {
      const response = await fetch(`${baseUrl}${blocked}`);
      assert.equal(response.status, 404, `${blocked} must not be served`);
      await response.json();
    }
  } finally {
    server.close();
    await once(server, "close");
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
