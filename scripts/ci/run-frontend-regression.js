#!/usr/bin/env node
/* ==========================================================================
   ElectroMart - Phase 116 centralized frontend regression entrypoint
   --------------------------------------------------------------------------
   CI and local callers invoke this wrapper instead of reaching into the
   isolated `scratch/` directory directly. The active frontend runner path is
   resolved from `scripts/ci/active-regression-suite.json`, so future moves
   only need a manifest update rather than workflow edits.
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const REPO_ROOT = path.join(__dirname, "..", "..");
const MANIFEST_PATH = path.join(__dirname, "active-regression-suite.json");

function resolveFrontendRunner(rootDir = REPO_ROOT) {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const runner = manifest && manifest.directories && manifest.directories.frontend
    ? manifest.directories.frontend.runner
    : "";
  if (!runner) {
    throw new Error("Active regression manifest is missing directories.frontend.runner");
  }
  const resolvedRoot = path.resolve(rootDir);
  const resolvedRunner = path.resolve(resolvedRoot, runner);
  if (resolvedRunner !== resolvedRoot && !resolvedRunner.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`Frontend runner escapes repository root: ${runner}`);
  }
  if (!fs.existsSync(resolvedRunner)) {
    throw new Error(`Frontend runner not found: ${runner}`);
  }
  return {
    runner,
    resolvedRunner,
    manifest
  };
}

function main() {
  const { resolvedRunner } = resolveFrontendRunner();
  const result = spawnSync(process.execPath, [resolvedRunner], {
    cwd: REPO_ROOT,
    stdio: "inherit",
    env: process.env
  });
  if (result.error) {
    throw result.error;
  }
  process.exitCode = typeof result.status === "number" ? result.status : 1;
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
  resolveFrontendRunner
};
