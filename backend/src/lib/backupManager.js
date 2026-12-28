/* ==========================================================================
   ElectroMart — verified datastore backup manager (Phase 76 / Phase 126)
   --------------------------------------------------------------------------
   `dataBackup.js` already owns the copy + manifest + retention pipeline. This
   module adds the piece an operator actually needs before trusting a snapshot:

     • createVerifiedBackup()  — run the backup, then prove every artefact is
       readable (JSON parses, SQLite carries its 16-byte header, encrypted
       envelopes decrypt cleanly with the configured key, size > 0)
     • verifyArtifact()        — reusable integrity check for one file
     • verifyBackupRun()       — re-verify a manifest entry after the fact

   Verification failures throw with `code = BACKUP_VERIFICATION_FAILED` so a
   cron wrapper exits non-zero instead of silently keeping a corrupt backup.
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");
const {
  formatBackupId,
  planRetention,
  resolveBackupConfig,
  runDatastoreBackup
} = require("./dataBackup");
const {
  decryptBackupBuffer,
  isEncryptedBackupBuffer
} = require("./backupCrypto");
const {
  resolveOffsiteBackupConfig,
  uploadBackupToOffsite
} = require("./offsiteBackup");

const SQLITE_HEADER = "SQLite format 3\u0000";

function artifactTargetPath(artifact = {}) {
  return String(artifact.backupPath || artifact.sourcePath || "").trim();
}

function classifyArtifact(artifact = {}) {
  const kind = String(artifact.kind || "").trim().toLowerCase();
  const name = path.basename(artifactTargetPath(artifact)).toLowerCase();
  if (kind === "sqlite-database" || (name.endsWith(".sqlite") && !kind.includes("wal") && !kind.includes("shm"))) {
    return "sqlite";
  }
  if (kind.includes("json") || name.endsWith(".json") || name.endsWith(".json.bak") || name.endsWith(".bak")) {
    return "json";
  }
  return "binary";
}

function hasSqliteHeader(buffer) {
  return Buffer.isBuffer(buffer)
    && buffer.length >= 16
    && buffer.subarray(0, 16).toString("utf8") === SQLITE_HEADER;
}

/**
 * Verify one backup artefact. Returns a structured result instead of throwing
 * so a caller can report every failure in a single pass.
 */
function verifyArtifact(artifact = {}) {
  const targetPath = artifactTargetPath(artifact);
  const result = {
    kind: String(artifact.kind || "artifact"),
    path: targetPath,
    type: classifyArtifact(artifact),
    ok: false,
    sizeBytes: 0,
    reason: ""
  };

  if (!targetPath || !fs.existsSync(targetPath)) {
    result.reason = "missing";
    return result;
  }

  let stat;
  try {
    stat = fs.statSync(targetPath);
  } catch (error) {
    result.reason = "unreadable";
    return result;
  }

  result.sizeBytes = Math.max(0, Number(stat.size) || 0);
  if (!stat.isFile()) {
    result.reason = "not_a_file";
    return result;
  }
  if (result.sizeBytes <= 0) {
    result.reason = "empty";
    return result;
  }

  if (result.type === "json") {
    try {
      const raw = fs.readFileSync(targetPath, "utf8");
      if (isEncryptedBackupBuffer(Buffer.from(raw, "utf8"))) {
        result.reason = "unexpected_encrypted_json_envelope";
        return result;
      }
      JSON.parse(raw.replace(/^\uFEFF/, ""));
      result.ok = true;
    } catch (error) {
      result.reason = "invalid_json";
    }
    return result;
  }

  if (result.type === "sqlite") {
    try {
      const raw = fs.readFileSync(targetPath);
      let candidate = raw;
      if (isEncryptedBackupBuffer(raw)) {
        result.encrypted = true;
        try {
          candidate = decryptBackupBuffer(raw);
        } catch (decryptError) {
          result.reason = "encrypted_artifact_unreadable";
          return result;
        }
      }
      if (hasSqliteHeader(candidate)) {
        result.ok = true;
      } else {
        result.reason = "invalid_sqlite_header";
      }
    } catch (error) {
      result.reason = "unreadable";
    }
    return result;
  }

  result.ok = true;
  return result;
}

function buildVerificationReport(artifacts = []) {
  const results = artifacts.map((artifact) => verifyArtifact(artifact));
  const failures = results.filter((item) => !item.ok);
  return {
    ok: failures.length === 0,
    checked: results.length,
    failures,
    artifacts: results
  };
}

function verifyBackupRun(entry = {}) {
  const artifacts = Array.isArray(entry.files) ? entry.files : [];
  return buildVerificationReport(artifacts);
}

/**
 * Run a datastore backup and refuse to report success unless every copied
 * artefact passes integrity verification. Retention (default: last 14) is
 * applied by `runDatastoreBackup` before this returns.
 */
function createVerifiedBackup(options = {}) {
  const env = options.env || process.env;
  const summary = runDatastoreBackup(options);
  if (summary.dryRun) {
    return {
      ...summary,
      verification: { ok: true, checked: 0, failures: [], artifacts: [] }
    };
  }

  const verification = buildVerificationReport(summary.files);
  if (!verification.ok) {
    const error = new Error(
      `Backup integrity verification failed for ${verification.failures.length} of ${verification.checked} artifact(s).`
    );
    error.code = "BACKUP_VERIFICATION_FAILED";
    error.verification = verification;
    throw error;
  }

  const offsiteConfig = resolveOffsiteBackupConfig(env, options.offsiteConfig || {});
  if (!offsiteConfig.enabled) {
    return {
      ...summary,
      verification
    };
  }

  return uploadBackupToOffsite({
    summary,
    config: offsiteConfig,
    env,
    now: options.now,
    fetchImpl: options.offsiteFetch
  }).then((uploaded) => ({
    ...summary,
    files: uploaded.files || summary.files,
    offsite: uploaded.offsite,
    verification: {
      ...verification,
      offsite: {
        ok: true,
        provider: uploaded.offsite.provider,
        bucket: uploaded.offsite.bucket,
        manifestKey: uploaded.offsite.manifestKey,
        uploadedFiles: uploaded.offsite.files.length
      }
    }
  })).catch((error) => {
    if (error && !error.code) {
      error.code = "BACKUP_VERIFICATION_FAILED";
    }
    throw error;
  });
}

module.exports = {
  SQLITE_HEADER,
  classifyArtifact,
  createVerifiedBackup,
  formatBackupId,
  planRetention,
  resolveBackupConfig,
  verifyArtifact,
  verifyBackupRun
};
