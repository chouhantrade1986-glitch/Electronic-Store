#!/usr/bin/env node
/* ==========================================================================
   ElectroMart - Phase 116 combined active regression runner
   --------------------------------------------------------------------------
   Runs every active gate declared in `active-regression-suite.json`:
     - frontend regression suites (through the centralized wrapper)
     - backend unit tests
     - defensive security audit
     - brand safety and legal compliance
   No legacy-archive script is ever executed by this runner.
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const REPO_ROOT = path.join(__dirname, "..", "..");
const MANIFEST_PATH = path.join(__dirname, "active-regression-suite.json");

function loadManifest() {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  if (!manifest || !Array.isArray(manifest.gates) || manifest.gates.length === 0) {
    throw new Error("Active regression manifest has no gates");
  }
  return manifest;
}

function resolveGateExecutable(gate, rootDir = REPO_ROOT) {
  if (gate.executable === "node") {
    return process.execPath;
  }
  const local = path.resolve(rootDir, gate.executable);
  if (local.startsWith(`${path.resolve(rootDir)}${path.sep}`)) {
    if (!fs.existsSync(local)) {
      throw new Error(`Gate executable not found: ${gate.executable}`);
    }
    return local;
  }
  return gate.executable;
}

function runGate(gate, options = {}) {
  const rootDir = options.rootDir || REPO_ROOT;
  const cwd = path.resolve(rootDir, gate.cwd || ".");
  const result = spawnSync(resolveGateExecutable(gate, rootDir), Array.isArray(gate.args) ? gate.args : [], {
    cwd,
    stdio: options.stdio || "inherit",
    env: process.env
  });
  if (result.error) {
    throw result.error;
  }
  return {
    id: gate.id,
    label: gate.label,
    status: typeof result.status === "number" ? result.status : 1
  };
}

function runAllGates(options = {}) {
  const manifest = loadManifest();
  const results = [];
  for (const gate of manifest.gates) {
    const outcome = runGate(gate, options);
    results.push(outcome);
    if (outcome.status !== 0) {
      return { passed: false, results };
    }
  }
  return { passed: results.every((item) => item.status === 0), results };
}

function main() {
  const outcome = runAllGates();
  for (const result of outcome.results) {
    process.stdout.write(`${result.id}: ${result.status === 0 ? "PASS" : "FAIL"} (${result.label})\n`);
  }
  process.exitCode = outcome.passed ? 0 : 1;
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
  REPO_ROOT,
  loadManifest,
  runAllGates,
  runGate
};
