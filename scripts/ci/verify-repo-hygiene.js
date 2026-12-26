#!/usr/bin/env node
/* ==========================================================================
   ElectroMart - Phase 116 repository hygiene guardrails
   --------------------------------------------------------------------------
   Verifies that:
     - scratch/ and legacy-archive/ remain in git history but are isolated
       from runtime entrypoints, public static serving, Docker builds and
       release source archives.
     - CI workflows call the centralized active regression commands from
       `active-regression-suite.json` instead of duplicating raw paths.
     - Active regression runners exist and discovery patterns resolve to real
       suites.
   This script is read-only and never inspects protected data files.
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");

const REPO_ROOT = path.join(__dirname, "..", "..");
const MANIFEST_PATH = path.join(__dirname, "active-regression-suite.json");
const PROTECTED_PATTERN = /(^|[\\/])(?:db\.json(?:\.bak)?|\.env|opencode\.json|openconfig\.json)$/i;

function readText(rootDir, relativePath) {
  return fs.readFileSync(path.join(rootDir, relativePath), "utf8");
}

function existingFile(rootDir, relativePath) {
  const resolved = path.resolve(rootDir, relativePath);
  const root = path.resolve(rootDir);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    return false;
  }
  return fs.existsSync(resolved) && fs.statSync(resolved).isFile();
}

function listDiscoveredSuites(rootDir, directoryConfig) {
  const dirPath = path.join(rootDir, directoryConfig.path);
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  const prefix = directoryConfig.discovery && directoryConfig.discovery.prefix ? directoryConfig.discovery.prefix : "";
  const suffix = directoryConfig.discovery && directoryConfig.discovery.suffix ? directoryConfig.discovery.suffix : ".js";
  return fs.readdirSync(dirPath)
    .filter((entry) => entry.startsWith(prefix) && entry.endsWith(suffix))
    .sort();
}

function checkRuntimeIsolation(rootDir, manifest) {
  const findings = [];
  const isolated = Array.isArray(manifest.isolatedFromRuntime) ? manifest.isolatedFromRuntime : [];
  const isolatedPattern = isolated.map((dir) => dir.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const dynamicLoadPattern = new RegExp(
    `(?:require\\s*\\(\\s*["'\`][^"'\`]*(?:${isolatedPattern})|from\\s+["'][^"']*(?:${isolatedPattern})|(?:spawn|spawnSync|exec|execSync|execFile|execFileSync)\\s*\\([^)]*(?:${isolatedPattern})|(?:src|href)\\s*=\\s*["'][^"']*(?:${isolatedPattern})/)`,
    "i"
  );

  for (const relativePath of manifest.runtimeEntrypoints || []) {
    if (!existingFile(rootDir, relativePath)) {
      findings.push(`Runtime entrypoint missing: ${relativePath}`);
      continue;
    }
    const content = readText(rootDir, relativePath);
    matchLoop: for (const line of content.split(/\r?\n/)) {
      if (!isolated.some((dir) => line.includes(dir))) {
        continue;
      }
      // Runtime static/static-server modules may mention the isolated folders
      // only inside explicit deny lists or documentation comments.
      const trimmed = line.trim();
      if (
        trimmed.startsWith("//") ||
        trimmed.startsWith("*") ||
        trimmed.startsWith("/*") ||
        trimmed.startsWith("#") ||
        /["']\/(?:scratch|legacy-archive)["']/.test(trimmed)
      ) {
        continue matchLoop;
      }
      if (dynamicLoadPattern.test(line)) {
        findings.push(`${relativePath} dynamically loads an isolated directory: ${trimmed.slice(0, 120)}`);
      }
    }
  }

  // Storefront HTML must never reference scratch/ or legacy-archive/ assets.
  for (const entry of fs.readdirSync(rootDir).filter((name) => name.endsWith(".html"))) {
    const content = readText(rootDir, entry);
    if (dynamicLoadPattern.test(content)) {
      findings.push(`${entry} references an isolated directory as a runtime asset`);
    }
  }

  // backend source must not require/import scratch or legacy-archive.
  const backendSrc = path.join(rootDir, "backend", "src");
  const stack = [backendSrc];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!fs.existsSync(current)) continue;
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (/\.(?:js|mjs|cjs)$/i.test(entry.name)) {
        const relative = path.relative(rootDir, full).replace(/\\/g, "/");
        if (PROTECTED_PATTERN.test(relative)) continue;
        const content = fs.readFileSync(full, "utf8");
        if (dynamicLoadPattern.test(content)) {
          findings.push(`${relative} dynamically loads an isolated directory`);
        }
      }
    }
  }

  return findings;
}

function checkCiCentralization(rootDir, manifest, findings) {
  const workflows = manifest.ci && Array.isArray(manifest.ci.workflows) ? manifest.ci.workflows : [];
  const frontendCommand = manifest.ci && manifest.ci.frontendCommand ? manifest.ci.frontendCommand : "";
  const frontendWorkflows = manifest.ci && Array.isArray(manifest.ci.frontendWorkflows) ? manifest.ci.frontendWorkflows : [];
  const hygieneCommand = manifest.ci && manifest.ci.hygieneCommand ? manifest.ci.hygieneCommand : "";
  for (const workflow of workflows) {
    if (!existingFile(rootDir, workflow)) {
      findings.push(`CI workflow missing: ${workflow}`);
      continue;
    }
    const content = readText(rootDir, workflow);
    if (/\bnode\s+scratch\//.test(content)) {
      findings.push(`${workflow} still invokes a raw scratch/ path`);
    }
    if (/legacy-archive/.test(content)) {
      findings.push(`${workflow} references legacy-archive/`);
    }
    if (hygieneCommand && !content.includes(hygieneCommand)) {
      findings.push(`${workflow} must run centralized hygiene command "${hygieneCommand}"`);
    }
    if (frontendWorkflows.includes(workflow) && frontendCommand && !content.includes(frontendCommand)) {
      findings.push(`${workflow} must run centralized frontend command "${frontendCommand}"`);
    }
  }
}

function checkPackAndArchiveIsolation(rootDir, manifest, findings) {
  const dockerConfig = manifest.dockerIgnore || {};
  const dockerignorePath = dockerConfig.file || ".dockerignore";
  if (!existingFile(rootDir, dockerignorePath)) {
    findings.push(`${dockerignorePath} is missing`);
  } else {
    const content = readText(rootDir, dockerignorePath);
    for (const entry of dockerConfig.requiredEntries || []) {
      if (!content.includes(entry)) {
        findings.push(`${dockerignorePath} must exclude ${entry}`);
      }
    }
  }

  const archiveConfig = manifest.sourceArchive || {};
  const gitattributesPath = archiveConfig.file || ".gitattributes";
  if (!existingFile(rootDir, gitattributesPath)) {
    findings.push(`${gitattributesPath} is missing`);
  } else {
    const content = readText(rootDir, gitattributesPath);
    for (const entry of archiveConfig.exportIgnoreEntries || []) {
      const escaped = entry.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (!new RegExp(`^${escaped}\\s+export-ignore\\s*$`, "m").test(content)) {
        findings.push(`${gitattributesPath} must mark ${entry} as export-ignore`);
      }
    }
  }

  for (const relativeDir of manifest.isolatedFromRuntime || []) {
    if (!fs.existsSync(path.join(rootDir, relativeDir))) {
      findings.push(`Isolated directory missing from working tree (history preservation expected): ${relativeDir}`);
    }
  }
}

function checkActiveRegressions(rootDir, manifest, findings) {
  const frontend = manifest.directories && manifest.directories.frontend;
  const backend = manifest.directories && manifest.directories.backend;
  if (!frontend || !frontend.runner) {
    findings.push("Manifest missing frontend runner reference");
  } else if (!existingFile(rootDir, frontend.runner)) {
    findings.push(`Frontend runner missing: ${frontend.runner}`);
  }
  if (!backend || !backend.path) {
    findings.push("Manifest missing backend test directory");
  } else if (!fs.existsSync(path.join(rootDir, backend.path))) {
    findings.push(`Backend test directory missing: ${backend.path}`);
  }

  const frontendSuites = listDiscoveredSuites(rootDir, frontend || {});
  const backendSuites = listDiscoveredSuites(rootDir, backend || {});
  if (frontendSuites.length === 0) {
    findings.push("No active frontend suites discovered");
  }
  if (backendSuites.length === 0) {
    findings.push("No active backend suites discovered");
  }
  if (frontend && frontend.runner && existingFile(rootDir, frontend.runner)) {
    const runnerSource = readText(rootDir, frontend.runner);
    if (!runnerSource.includes("startsWith('test-')") || !runnerSource.includes("endsWith('.js')")) {
      findings.push("Frontend runner must keep test-*.js auto-discovery");
    }
    if (!runnerSource.includes("test-deployment-readiness.js")) {
      findings.push("Frontend runner must keep Phase 53 deployment-readiness alignment");
    }
  }
  const gates = Array.isArray(manifest.gates) ? manifest.gates : [];
  if (gates.length < 4) {
    findings.push("Manifest must declare frontend, backend, security and brand-safety gates");
  }
  for (const gate of gates) {
    if (!gate || !gate.id || !Array.isArray(gate.args)) {
      findings.push("Malformed manifest gate");
    }
  }

  const scripts = readText(rootDir, "package.json");
  for (const scriptName of ["test:frontend", "verify:hygiene", "test:regression", "release:summary:postdeploy"]) {
    if (!scripts.includes(`"${scriptName}"`)) {
      findings.push(`package.json is missing centralized script "${scriptName}"`);
    }
  }
  const postDeploy = manifest.postDeploy || {};
  if (!postDeploy.script || !existingFile(rootDir, postDeploy.script)) {
    findings.push(`Post-deploy summary script missing: ${postDeploy.script || "undefined"}`);
  }
  if (!postDeploy.evidenceDirectory || !fs.existsSync(path.join(rootDir, postDeploy.evidenceDirectory))) {
    findings.push("release-evidence directory is missing");
  }
  return {
    frontendSuites: frontendSuites.length,
    backendSuites: backendSuites.length
  };
}

function runHygieneChecks(rootDir = REPO_ROOT) {
  const findings = [];
  if (!fs.existsSync(MANIFEST_PATH)) {
    return {
      passed: false,
      findings: [`Active regression manifest missing: ${MANIFEST_PATH}`],
      counts: { frontendSuites: 0, backendSuites: 0 }
    };
  }
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  if (!manifest || manifest.schemaVersion !== "phase116.active-regression.v1") {
    findings.push("Unexpected active regression manifest schemaVersion");
  }
  findings.push(...checkRuntimeIsolation(rootDir, manifest));
  checkCiCentralization(rootDir, manifest, findings);
  checkPackAndArchiveIsolation(rootDir, manifest, findings);
  const counts = checkActiveRegressions(rootDir, manifest, findings);
  return {
    passed: findings.length === 0,
    findings,
    counts
  };
}

function main() {
  const result = runHygieneChecks();
  if (result.passed) {
    process.stdout.write(
      `Phase 116 repo hygiene PASS: ${result.counts.frontendSuites} frontend suites, ` +
      `${result.counts.backendSuites} backend suites, active manifest centralized, ` +
      "scratch/ and legacy-archive/ isolated from runtime/CI entrypoints.\n"
    );
    return;
  }
  process.stderr.write("Phase 116 repo hygiene FAIL:\n");
  for (const finding of result.findings) {
    process.stderr.write(` - ${finding}\n`);
  }
  process.exitCode = 1;
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error && error.stack ? error.stack : error}\n`);
    process.exitCode = 1;
  }
}

module.exports = {
  MANIFEST_PATH,
  listDiscoveredSuites,
  runHygieneChecks
};
