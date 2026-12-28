require("dotenv").config();
const { acquireWriteLock, readDb, writeDb } = require("../lib/db");
const { runPrivacyRetentionPurge } = require("../lib/privacyRetention");

function parseArgs(argv = []) {
  const options = {
    apply: false,
    now: new Date().toISOString()
  };
  argv.forEach((arg) => {
    const value = String(arg || "").trim().toLowerCase();
    if (value === "--apply") {
      options.apply = true;
      return;
    }
    if (value.startsWith("--now=")) {
      const next = String(arg).split("=").slice(1).join("=").trim();
      if (next) options.now = next;
    }
  });
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  let releaseLock = null;
  try {
    releaseLock = await acquireWriteLock();
    const db = readDb();
    const report = runPrivacyRetentionPurge(db, {
      apply: options.apply,
      now: options.now,
      env: process.env
    });
    if (options.apply && report.totals.removed > 0) {
      writeDb(db);
    }
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    process.stderr.write(`${JSON.stringify({
      ok: false,
      error: error && error.message ? error.message : String(error)
    }, null, 2)}\n`);
    process.exitCode = 1;
  } finally {
    if (releaseLock) releaseLock();
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  main,
  parseArgs
};
