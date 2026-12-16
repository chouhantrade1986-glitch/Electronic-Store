/* ==========================================================================
   ElectroMart — Phase 84 defensive security self-audit suite
   --------------------------------------------------------------------------
   Locks the non-destructive audit tool:

     1. `npm --prefix backend run security:audit` boots the real app against an
        in-memory datastore and passes all 12 isolated controls in a fresh
        process, exiting 0 with a 100% score.
     2. The isolated audit detects a genuine regression (dropping the production
        profile removes HSTS) and exits non-zero.
     3. The scorecard maths, formatting and CLI argument parsing are stable.
     4. The remote probe passes against a healthy mocked target, flags missing
        CSP, exposed sensitive files and a failing readiness endpoint.
     5. The remote probe is strictly read-only: GET/HEAD only, no request body,
        a small bounded number of requests.

   `backend/src/data/db.json` is never read or written: the isolated audit
   replaces readDb / writeDb before the Express app is loaded, and the spawned
   CLI does the same in its own process.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("node:child_process");

const backendDir = path.join(__dirname, "..");
const projectDir = path.join(backendDir, "..");
const audit = require("../scripts/security-audit");

const GOOD_HEADERS = {
  "content-security-policy": "default-src 'self'; frame-ancestors 'none'; object-src 'none'",
  "x-frame-options": "DENY",
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "strict-transport-security": "max-age=31536000; includeSubDomains; preload"
};

function fakeResponse({ status = 200, headers = {}, body = null } = {}) {
  return {
    status,
    headers,
    async json() {
      return body;
    },
    async text() {
      return body === null ? "" : JSON.stringify(body);
    }
  };
}

/**
 * A mocked target that behaves like the hardened production deployment.
 * `overrides(parsed, init)` can replace any response.
 */
function createProbeFetch(overrides) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const parsed = new URL(String(url));
    calls.push({
      url: String(url),
      method: String(init.method || "GET").toUpperCase(),
      hasBody: init.body !== undefined && init.body !== null,
      redirect: String(init.redirect || "")
    });
    if (typeof overrides === "function") {
      const replacement = overrides(parsed, init);
      if (replacement) return replacement;
    }
    if (parsed.protocol === "http:") {
      return fakeResponse({ status: 301, headers: { location: `https://${parsed.host}/` } });
    }
    if (parsed.pathname === "/api/health/ready") {
      return fakeResponse({ status: 200, body: { ok: true, status: "ready" } });
    }
    if (audit.SENSITIVE_REMOTE_PATHS.includes(parsed.pathname)) {
      return fakeResponse({ status: 404, body: { message: "Route not found" } });
    }
    if (parsed.pathname === "/") {
      return fakeResponse({ status: 200, headers: { ...GOOD_HEADERS }, body: "<html></html>" });
    }
    return fakeResponse({ status: 404, body: { message: "Route not found" } });
  };
  return { fetchImpl, calls };
}

/* --------------------------------------------------------------------------
   1. Isolated audit — end-to-end in a fresh process
   -------------------------------------------------------------------------- */
test("phase84: isolated security audit passes all controls in a fresh process", () => {
  const scriptPath = path.join(backendDir, "scripts", "security-audit.js");
  const run = spawnSync(process.execPath, [scriptPath, "--json"], {
    cwd: backendDir,
    encoding: "utf8",
    timeout: 180000
  });

  assert.equal(run.status, 0, run.stderr || run.stdout);
  const report = JSON.parse(run.stdout);
  assert.equal(report.mode, "isolated");
  assert.equal(report.ok, true);
  assert.equal(report.score, 100);
  assert.ok(report.total >= 10, "the isolated audit must verify at least 10 controls");
  assert.equal(report.passed, report.total);
  assert.ok(report.checks.every((check) => check.ok));

  const ids = report.checks.map((check) => check.id);
  [
    "security_headers",
    "hsts",
    "health_readiness",
    "cors_origin_denied",
    "open_redirect",
    "admin_analytics_2fa",
    "admin_coupons_2fa",
    "idor_orders",
    "idor_invoices",
    "price_tamper",
    "rate_limit",
    "sensitive_static_files"
  ].forEach((id) => assert.ok(ids.includes(id), `isolated audit must include ${id}`));
});

/* --------------------------------------------------------------------------
   2. Isolated audit — regression detection
   -------------------------------------------------------------------------- */
test("phase84: isolated audit fails when the production profile (HSTS) is dropped", async () => {
  const report = await audit.runIsolatedAudit({ profile: "development" });

  assert.equal(report.ok, false, "a weakened runtime profile must fail the audit");
  assert.ok(report.score < 100);
  const hsts = report.checks.find((check) => check.id === "hsts");
  assert.ok(hsts, "the audit must report the HSTS control");
  assert.equal(hsts.ok, false, "HSTS must be detected as missing outside production");
  assert.match(audit.formatScorecard(report), /FAIL/);
});

/* --------------------------------------------------------------------------
   3. Scorecard maths & formatting
   -------------------------------------------------------------------------- */
test("phase84: report scoring counts passes, percentage and overall status", () => {
  const partial = audit.summarizeReport({
    mode: "isolated",
    modeLabel: "unit test",
    checks: [
      { id: "a", category: "Headers", name: "Control A", ok: true, detail: "ok" },
      { id: "b", category: "Access", name: "Control B", ok: false, detail: "regressed" }
    ]
  });
  assert.equal(partial.total, 2);
  assert.equal(partial.passed, 1);
  assert.equal(partial.score, 50);
  assert.equal(partial.ok, false);

  const empty = audit.summarizeReport({ checks: [] });
  assert.equal(empty.total, 0);
  assert.equal(empty.score, 0);
  assert.equal(empty.ok, false, "an audit with no checks must never pass");

  const text = audit.formatScorecard(partial);
  assert.match(text, /ElectroMart Defensive Security Audit/);
  assert.match(text, /PASS/);
  assert.match(text, /FAIL/);
  assert.match(text, /Security score: 50% \(1\/2 controls\)/);
});

test("phase84: CLI argument parsing supports isolated, remote and JSON modes", () => {
  const defaults = audit.parseArgs([]);
  assert.equal(defaults.url, "");
  assert.equal(defaults.json, false);
  assert.equal(defaults.help, false);
  assert.equal(defaults.timeout, audit.DEFAULT_REMOTE_TIMEOUT_MS);

  assert.equal(audit.parseArgs(["--url", "https://electromart.in"]).url, "https://electromart.in");
  assert.equal(audit.parseArgs(["--url=https://electromart.in"]).url, "https://electromart.in");
  assert.equal(audit.parseArgs(["--json"]).json, true);
  assert.equal(audit.parseArgs(["--timeout", "5000"]).timeout, 5000);
  assert.equal(audit.parseArgs(["--help"]).help, true);
  assert.throws(() => audit.parseArgs(["--bogus"]), /Unknown option/);

  assert.throws(() => audit.normalizeBaseUrl(""), /--url/);
  assert.throws(() => audit.normalizeBaseUrl("ftp://electromart.in"), /http\(s\)/);
});

/* --------------------------------------------------------------------------
   4. Remote probe — healthy mocked target
   -------------------------------------------------------------------------- */
test("phase84: remote probe passes every check against a hardened target", async () => {
  const { fetchImpl, calls } = createProbeFetch();
  const report = await audit.runRemoteProbe({ url: "https://electromart.in", fetchImpl });

  assert.equal(report.mode, "remote");
  assert.equal(report.ok, true, JSON.stringify(report.checks, null, 2));
  assert.equal(report.score, 100);
  assert.equal(report.passed, report.total);
  const ids = report.checks.map((check) => check.id);
  assert.deepEqual(ids, [
    "remote_https",
    "remote_https_redirect",
    "remote_security_headers",
    "remote_sensitive_paths",
    "remote_readiness"
  ]);
  assert.ok(calls.length <= 10, "the remote probe must stay well inside rate limits");
});

/* --------------------------------------------------------------------------
   5. Remote probe — regression detection
   -------------------------------------------------------------------------- */
test("phase84: remote probe flags missing Content-Security-Policy", async () => {
  const { fetchImpl } = createProbeFetch((parsed) => {
    if (parsed.pathname === "/" && parsed.protocol === "https:") {
      const headers = { ...GOOD_HEADERS };
      delete headers["content-security-policy"];
      return fakeResponse({ status: 200, headers, body: "<html></html>" });
    }
    return null;
  });
  const report = await audit.runRemoteProbe({ url: "https://electromart.in", fetchImpl });
  assert.equal(report.ok, false);
  const headerCheck = report.checks.find((check) => check.id === "remote_security_headers");
  assert.equal(headerCheck.ok, false);
  assert.match(headerCheck.detail, /CSP/);
});

test("phase84: remote probe flags a publicly served sensitive file", async () => {
  const { fetchImpl } = createProbeFetch((parsed) => {
    if (parsed.pathname === "/backend/.env") {
      return fakeResponse({ status: 200, body: "JWT_SECRET=leaked" });
    }
    return null;
  });
  const report = await audit.runRemoteProbe({ url: "https://electromart.in", fetchImpl });
  assert.equal(report.ok, false);
  const exposure = report.checks.find((check) => check.id === "remote_sensitive_paths");
  assert.equal(exposure.ok, false);
  assert.match(exposure.detail, /\/backend\/\.env/);
});

test("phase84: remote probe flags a failing readiness endpoint", async () => {
  const { fetchImpl } = createProbeFetch((parsed) => {
    if (parsed.pathname === "/api/health/ready") {
      return fakeResponse({ status: 503, body: { ok: false } });
    }
    return null;
  });
  const report = await audit.runRemoteProbe({ url: "https://electromart.in", fetchImpl });
  assert.equal(report.ok, false);
  const readiness = report.checks.find((check) => check.id === "remote_readiness");
  assert.equal(readiness.ok, false);
  assert.match(readiness.detail, /503/);
});

/* --------------------------------------------------------------------------
   6. Remote probe — strictly read-only
   -------------------------------------------------------------------------- */
test("phase84: remote probe only issues read-only GET requests without a body", async () => {
  const { fetchImpl, calls } = createProbeFetch();
  await audit.runRemoteProbe({ url: "https://electromart.in", fetchImpl });

  assert.ok(calls.length > 0);
  calls.forEach((call) => {
    assert.ok(["GET", "HEAD"].includes(call.method), `${call.url} used ${call.method}`);
    assert.equal(call.hasBody, false, `${call.url} must not send a request body`);
    assert.match(call.url, /^https?:\/\//, `${call.url} must stay on http(s)`);
  });
  assert.ok(
    calls.every((call) => call.redirect === "manual" || call.redirect === "follow"),
    "probes must control redirect handling explicitly"
  );
  // Only the HTTP→HTTPS probe leaves HTTPS; every data path stays on HTTPS.
  const plainHttpCalls = calls.filter((call) => call.url.startsWith("http://"));
  assert.equal(plainHttpCalls.length, 1, "exactly one HTTP probe is allowed (redirect check)");
});

/* --------------------------------------------------------------------------
   7. Documentation gate
   -------------------------------------------------------------------------- */
test("phase84: go-live docs and agent rules document the security audit", () => {
  const checklist = fs.readFileSync(path.join(projectDir, "GO_LIVE_CHECKLIST.md"), "utf8");
  const agents = fs.readFileSync(path.join(projectDir, "AGENTS.md"), "utf8");
  const status = fs.readFileSync(path.join(projectDir, "PROJECT_STATUS.md"), "utf8");

  assert.match(checklist, /Automated Defensive Security Audit/i);
  assert.match(checklist, /security:audit/);
  assert.match(checklist, /--url/);
  assert.match(checklist, /ElectroMart/);
  assert.match(agents, /security:audit/);
  assert.match(status, /Phase 84/);
  assert.match(status, /security:audit/);
});
