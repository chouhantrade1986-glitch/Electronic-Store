/* ==========================================================================
   ElectroMart - Phase 129 CI, deployment and documentation truth suite
   --------------------------------------------------------------------------
   Locks the Phase 129 contract:
     1. Dockerfile copies the lockfile + manifest, installs with `npm ci`,
        and only then copies the backend source tree.
     2. Write-lock draining waits for in-flight mutations and fails closed on
        timeout; graceful shutdown stops schedulers, closes HTTP, drains locks
        and checkpoints/closes SQLite exactly once for SIGTERM/SIGINT.
     3. render.yaml free-tier blueprint defaults payments to simulated and
        documents the persistent-datastore/live-payment gate.
     4. CI runs full regression, security, brand-safety, SQLite and mocked
        Razorpay contract suites on pull_request and push.
     5. PROJECT_STATUS, DEPLOYMENT_GUIDE and GO_LIVE_CHECKLIST agree with the
        active regression manifest, real repository state and commands.
   Protected data files are never read or written by this suite.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const REPO_ROOT = path.join(__dirname, "..", "..");
const readRoot = (relativePath) => fs.readFileSync(path.join(REPO_ROOT, relativePath), "utf8");

const db = require("../src/lib/db");
const { createGracefulShutdown } = require("../src/server");

test("phase129: Dockerfile copies lockfile and manifest, runs npm ci, then copies backend source", () => {
  const dockerfile = readRoot("Dockerfile");
  const copyManifestAndLock = dockerfile.indexOf("COPY backend/package*.json");
  const npmCi = dockerfile.search(/RUN\s+npm\s+--prefix\s+backend\s+ci\s+--omit=dev/);
  const copyBackend = dockerfile.indexOf("COPY backend/ ./backend/");

  assert.ok(copyManifestAndLock >= 0, "Dockerfile must copy backend/package*.json");
  assert.ok(npmCi >= 0, "Dockerfile must install backend dependencies with npm ci");
  assert.ok(copyBackend >= 0, "Dockerfile must copy the backend source tree");
  assert.ok(copyManifestAndLock < npmCi, "manifest + lockfile must be copied before npm ci");
  assert.ok(npmCi < copyBackend, "npm ci must run before copying the backend source tree");
  assert.match(copyBackend === -1 ? "" : dockerfile.slice(copyManifestAndLock, copyBackend), /COPY\s+backend\/package\*\.json\s+\.\/backend\//);
  assert.doesNotMatch(dockerfile, /npm --prefix backend install/);
  assert.ok(fs.existsSync(path.join(REPO_ROOT, "backend", "package-lock.json")), "backend lockfile must exist");
  assert.match(dockerfile, /USER electromart/);
  assert.doesNotMatch(dockerfile, /USER root/);
});

test("phase129: db write-lock drain waits for active locks and rejects when a lock stays stuck", async () => {
  assert.equal(typeof db.drainWriteLocks, "function", "db.js must export drainWriteLocks");

  let resolved = false;
  const release = await db.acquireWriteLock();
  const pendingDrain = db.drainWriteLocks({ timeoutMs: 2000 }).then(() => {
    resolved = true;
  });

  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(resolved, false, "drain must wait while a write lock is held");
  release();
  await pendingDrain;
  assert.equal(resolved, true, "drain must resolve once the write lock is released");

  const stuck = await db.acquireWriteLock();
  try {
    await assert.rejects(
      () => db.drainWriteLocks({ timeoutMs: 25 }),
      /timed out/i,
      "drain must fail closed when an active lock never releases"
    );
  } finally {
    stuck();
  }
});

test("phase129: graceful shutdown stops schedulers, drains locks and closes storage once", async () => {
  const calls = [];
  const fakeServer = {
    listening: true,
    close(callback) {
      calls.push("close");
      callback();
    },
    closeIdleConnections() {
      calls.push("closeIdle");
    }
  };

  const shutdown = createGracefulShutdown({
    server: fakeServer,
    stopSchedulers: () => calls.push("stoppers"),
    drainLocks: async () => {
      calls.push("drain");
      return { pending: 0 };
    },
    closeStorage: () => calls.push("storage"),
    logger: () => {},
    shutdownTimeoutMs: 100
  });

  const first = shutdown("SIGTERM");
  const second = shutdown("SIGINT");
  assert.equal(first, second, "repeated signals must reuse the in-flight shutdown promise");
  const result = await first;

  assert.equal(result.signal, "SIGTERM");
  assert.equal(result.lockDrained, true);
  assert.equal(result.storageClosed, true);
  assert.deepEqual(calls, ["stoppers", "close", "closeIdle", "drain", "storage"]);

  const serverSource = readRoot("backend/src/server.js");
  assert.match(serverSource, /process\.once\(\s*["']SIGTERM["']/);
  assert.match(serverSource, /process\.once\(\s*["']SIGINT["']/);
  for (const stopName of [
    "stopOrderReservationExpiryScheduler",
    "stopPhoneVerificationAutomationScheduler",
    "stopCartRecoveryScheduler",
    "stopSellerDigestScheduler"
  ]) {
    assert.ok(serverSource.includes(stopName), `server.js must stop ${stopName} during shutdown`);
  }
  assert.ok(serverSource.includes("drainWriteLocks"));
  assert.ok(serverSource.includes("closeSqliteDb"));
});

test("phase129: graceful shutdown reports lock/storage failures without throwing", async () => {
  const logs = [];
  const shutdown = createGracefulShutdown({
    server: { listening: false },
    stopSchedulers: () => {},
    drainLocks: async () => {
      throw new Error("lock drain timed out");
    },
    closeStorage: () => {
      throw new Error("checkpoint failed");
    },
    logger: (event) => logs.push(event),
    shutdownTimeoutMs: 50
  });

  const result = await shutdown("SIGINT");
  assert.equal(result.signal, "SIGINT");
  assert.equal(result.lockDrained, false);
  assert.equal(result.storageClosed, false);
  assert.ok(logs.includes("backend_shutdown_complete"));
});

test("phase129: render.yaml free-tier blueprint defaults to simulated payments with live-payment gate", () => {
  const renderYaml = readRoot("render.yaml");

  assert.match(renderYaml, /plan:\s*free/);
  assert.match(renderYaml, /autoDeploy:\s*(?:true|false)/);
  const paymentBlock = renderYaml.match(/key:\s*PAYMENT_PROVIDER[\s\S]{0,120}?value:\s*([^\s#]+)/);
  assert.ok(paymentBlock, "render.yaml must declare PAYMENT_PROVIDER");
  assert.equal(paymentBlock[1], "simulated", "free-tier blueprint must not enable live payments by default");
  assert.doesNotMatch(renderYaml, /key:\s*PAYMENT_PROVIDER[\s\S]{0,120}?value:\s*razorpay/);

  for (const secretKey of [
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "RAZORPAY_WEBHOOK_SECRET",
    "JWT_SECRET",
    "PII_ENCRYPTION_KEY",
    "OTP_HASH_PEPPER"
  ]) {
    assert.match(renderYaml, new RegExp(`${secretKey}[\\s\\S]{0,60}?sync:\\s*false`), `${secretKey} must stay dashboard-managed`);
  }

  assert.ok(renderYaml.includes("Phase 129"), "render.yaml must document the Phase 129 safety gate");
  assert.match(renderYaml, /persistent datastore/i);
  assert.match(renderYaml, /live[- ]payment/i);
  assert.match(renderYaml, /ephemeral/i);
  assert.ok(renderYaml.includes("Phase 115 root safety"));
  assert.ok(renderYaml.includes("Phase 123 scale & cold-start resilience"));
});

test("phase129: CI runs full gates on PR/push with SQLite and mocked Razorpay contracts", () => {
  const releaseWorkflow = readRoot(".github/workflows/release-guardrails.yml");
  const smokeWorkflow = readRoot(".github/workflows/smoke-suite.yml");

  assert.match(releaseWorkflow, /^\s*pull_request:/m, "release guardrails must run on pull_request");
  assert.match(releaseWorkflow, /^\s*push:/m, "release guardrails must run on push");

  for (const requiredCommand of [
    "npm run verify:hygiene",
    "npm run test:frontend",
    "npm run test:unit",
    "npm --prefix backend run security:audit",
    "npm run test:brand-safety",
    "npm --prefix backend run test:contracts:sqlite",
    "npm --prefix backend run test:contracts:razorpay"
  ]) {
    assert.ok(releaseWorkflow.includes(requiredCommand), `release guardrails must run ${requiredCommand}`);
  }
  assert.doesNotMatch(releaseWorkflow, /\bnode\s+scratch\//);
  assert.doesNotMatch(releaseWorkflow, /legacy-archive/);
  assert.ok(smokeWorkflow.includes("npm run verify:hygiene"));
  assert.doesNotMatch(smokeWorkflow, /\bnode\s+scratch\//);

  const rootPackage = JSON.parse(readRoot("package.json"));
  assert.equal(rootPackage.scripts["test:brand-safety"], "node scratch/test-brand-safety-and-legal-compliance.js");

  const backendPackage = JSON.parse(readRoot("backend/package.json"));
  for (const scriptName of ["test:contracts:sqlite", "test:contracts:razorpay"]) {
    const command = backendPackage.scripts[scriptName];
    assert.ok(command, `backend/package.json must expose ${scriptName}`);
    const referencedTests = command.match(/tests\/[^\s"]+\.test\.js/g) || [];
    assert.ok(referencedTests.length > 0, `${scriptName} must reference explicit contract tests`);
    for (const relativeTest of referencedTests) {
      assert.ok(fs.existsSync(path.join(REPO_ROOT, "backend", relativeTest)), `${relativeTest} must exist`);
    }
  }
  assert.ok(backendPackage.scripts["test:contracts:sqlite"].includes("phase126-datastore-durability.test.js"));
  assert.ok(backendPackage.scripts["test:contracts:sqlite"].includes("sqlite-store.test.js"));
  assert.ok(backendPackage.scripts["test:contracts:razorpay"].includes("phase125-payment-integrity.test.js"));
  assert.ok(backendPackage.scripts["test:contracts:razorpay"].includes("razorpay-config.test.js"));
});

test("phase129: status, deployment guide and go-live checklist match manifest and repo truth", () => {
  const manifest = JSON.parse(readRoot("scripts/ci/active-regression-suite.json"));
  assert.equal(manifest.phaseContracts.phase129, "backend/tests/phase129-ci-deploy-truth.test.js");
  assert.ok(fs.existsSync(path.join(REPO_ROOT, manifest.phaseContracts.phase129)));

  const frontendSuites = fs.readdirSync(path.join(REPO_ROOT, manifest.directories.frontend.path))
    .filter((name) => name.startsWith("test-") && name.endsWith(".js")).length;
  const backendSuites = fs.readdirSync(path.join(REPO_ROOT, manifest.directories.backend.path))
    .filter((name) => name.endsWith(".test.js")).length;
  assert.ok(frontendSuites >= 141);
  assert.ok(backendSuites >= 75);

  const status = readRoot("PROJECT_STATUS.md");
  assert.ok(status.includes(`${frontendSuites} frontend suites`), `PROJECT_STATUS.md must state ${frontendSuites} frontend suites`);
  assert.ok(status.includes(`${backendSuites} backend test files`), `PROJECT_STATUS.md must state ${backendSuites} backend test files`);
  assert.ok(status.includes("Phase 129"), "PROJECT_STATUS.md must record Phase 129");
  assert.ok(status.includes(manifest.ci.combinedCommand), "PROJECT_STATUS.md must document the combined manifest command");
  assert.match(status, /docs\/PHASE-127-SECURITY-REMEDIATION-RUNBOOK\.md/);

  const guide = readRoot("DEPLOYMENT_GUIDE.md");
  assert.ok(guide.includes("npm --prefix backend ci"), "DEPLOYMENT_GUIDE.md must use npm ci");
  assert.ok(guide.includes("npm --prefix backend start"), "DEPLOYMENT_GUIDE.md must use npm start");
  assert.ok(guide.includes("/api/health/ready"), "DEPLOYMENT_GUIDE.md must target readiness probe");
  assert.ok(guide.includes(`${frontendSuites} frontend suites`), `DEPLOYMENT_GUIDE.md must state ${frontendSuites} frontend suites`);
  assert.ok(guide.includes(`${backendSuites} backend test files`), `DEPLOYMENT_GUIDE.md must state ${backendSuites} backend test files`);
  assert.ok(guide.includes("101 frontend suites") && guide.includes("175 backend unit tests"), "historical Phase 62 baseline must stay labeled");
  assert.doesNotMatch(guide, /`backend\/src\/data\/db\.json` and `\.bak` are not committed/i, "guide must not falsely claim tracked protected files are not committed");
  assert.match(guide, /tracked in git history/i);
  assert.match(guide, /PHASE-127-SECURITY-REMEDIATION-RUNBOOK\.md/);

  const goLive = readRoot("GO_LIVE_CHECKLIST.md");
  const sectionStart = goLive.indexOf("### 17.9 CI, deployment truth & safe shutdown (Phase 129)");
  assert.ok(sectionStart >= 0, "GO_LIVE_CHECKLIST.md must document Phase 129 operations");
  const section = goLive.slice(sectionStart, sectionStart + 3200);
  for (const needle of [
    "Phase 129",
    "persistent datastore",
    "live-payment",
    "autoDeploy",
    "graceful shutdown",
    "SIGTERM",
    "SIGINT",
    "npm --prefix backend ci",
    "test:contracts:sqlite",
    "test:contracts:razorpay",
    "test:brand-safety",
    `${frontendSuites} frontend suites`,
    `${backendSuites} backend test files`,
    "PHASE-127-SECURITY-REMEDIATION-RUNBOOK.md"
  ]) {
    assert.ok(section.includes(needle), `GO_LIVE_CHECKLIST Phase 129 section must include ${needle}`);
  }
});
