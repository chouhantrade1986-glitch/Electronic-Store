#!/usr/bin/env node
/* ==========================================================================
   ElectroMart — automated datastore backup CLI (Phase 76)
   --------------------------------------------------------------------------
   Usage:
     node scripts/backup-db.js                # backup + verify + retain 14
     node scripts/backup-db.js --dry-run      # plan only, write nothing
     node scripts/backup-db.js --max-backups=30 --max-age-days=30

   Exit codes:
     0  backup created (or dry-run planned) and every artefact verified
     1  backup failed, or an artefact failed integrity verification
   ========================================================================== */
"use strict";

const path = require("path");
require("dotenv").config({ path: path.join(__dirname, "..", ".env") });

const { createVerifiedBackup } = require("../src/lib/backupManager");

function parseBackupArgs(argv = []) {
  const options = {
    dryRun: false,
    provider: "",
    configOverrides: {}
  };

  argv.forEach((arg) => {
    const raw = String(arg || "").trim();
    const value = raw.toLowerCase();
    if (!raw) {
      return;
    }
    if (value === "--dry-run") {
      options.dryRun = true;
      return;
    }
    if (value.startsWith("--provider=")) {
      options.provider = raw.split("=").slice(1).join("=").trim();
      return;
    }
    if (value.startsWith("--root-dir=")) {
      options.configOverrides.rootDir = raw.split("=").slice(1).join("=").trim();
      return;
    }
    if (value.startsWith("--max-backups=")) {
      options.configOverrides.maxBackups = Number(raw.split("=").slice(1).join("=").trim());
      return;
    }
    if (value.startsWith("--max-age-days=")) {
      options.configOverrides.maxAgeDays = Number(raw.split("=").slice(1).join("=").trim());
      return;
    }
    if (value.startsWith("--include-json-bak=")) {
      options.configOverrides.includeJsonBackup = raw.split("=").slice(1).join("=").trim();
      return;
    }
    if (value.startsWith("--include-compat-snapshot=")) {
      options.configOverrides.includeCompatibilitySnapshot = raw.split("=").slice(1).join("=").trim();
    }
  });

  return options;
}

function main(argv = process.argv.slice(2), logger = console) {
  const args = parseBackupArgs(argv);
  const summaryOrPromise = createVerifiedBackup({
    dryRun: args.dryRun,
    provider: args.provider || undefined,
    configOverrides: args.configOverrides
  });
  if (summaryOrPromise && typeof summaryOrPromise.then === "function") {
    return summaryOrPromise.then((summary) => {
      logger.log(JSON.stringify(summary, null, 2));
      return summary;
    });
  }
  logger.log(JSON.stringify(summaryOrPromise, null, 2));
  return summaryOrPromise;
}

if (require.main === module) {
  Promise.resolve()
    .then(() => main())
    .catch((error) => {
      const payload = {
        ok: false,
        code: String(error && error.code ? error.code : "BACKUP_FAILED"),
        error: String(error && error.message ? error.message : "Datastore backup failed."),
        verification: error && error.verification ? error.verification : undefined
      };
      // eslint-disable-next-line no-console
      console.error(JSON.stringify(payload, null, 2));
      process.exit(1);
    });
}

module.exports = {
  main,
  parseBackupArgs
};
