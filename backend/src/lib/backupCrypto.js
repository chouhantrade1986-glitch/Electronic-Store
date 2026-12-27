/* ==========================================================================
   ElectroMart - Phase 126 key-compatible backup encryption helpers
   --------------------------------------------------------------------------
   Encrypts standalone backup artifacts with the configured PII key while
   keeping JSON compatibility snapshots field-encrypted via piiEncryption.
   ========================================================================== */
"use strict";

const crypto = require("crypto");

const FILE_ENVELOPE_MAGIC = Buffer.from("EMBACKUP1\n", "ascii");
const FILE_ENVELOPE_VERSION = 1;

function getConfiguredPiiKey(env = process.env) {
  return String(env && env.PII_ENCRYPTION_KEY || "").trim();
}

function isBackupEncryptionConfigured(env = process.env) {
  return Boolean(getConfiguredPiiKey(env));
}

function deriveBackupKey(env = process.env) {
  const raw = getConfiguredPiiKey(env);
  if (Buffer.byteLength(raw, "utf8") < 32) {
    throw new Error("PII_ENCRYPTION_KEY must be configured with at least 32 bytes.");
  }
  return crypto.createHash("sha256").update(raw, "utf8").digest();
}

function buildFileEncryptionMetadata() {
  return {
    mode: "file",
    envelope: "electromart-backup-file-v1",
    envelopeVersion: FILE_ENVELOPE_VERSION,
    algorithm: "aes-256-gcm",
    keySource: "PII_ENCRYPTION_KEY",
    keyCompatible: true
  };
}

function buildFieldEncryptionMetadata() {
  return {
    mode: "pii-fields",
    algorithm: "aes-256-gcm",
    keySource: "PII_ENCRYPTION_KEY",
    keyCompatible: true
  };
}

function buildNoEncryptionMetadata() {
  return {
    mode: "none",
    keyCompatible: false
  };
}

function encryptBackupBuffer(buffer, env = process.env) {
  const source = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || "");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveBackupKey(env), iv);
  const ciphertext = Buffer.concat([cipher.update(source), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([FILE_ENVELOPE_MAGIC, iv, tag, ciphertext]);
}

function isEncryptedBackupBuffer(buffer) {
  return Buffer.isBuffer(buffer)
    && buffer.length >= FILE_ENVELOPE_MAGIC.length
    && buffer.subarray(0, FILE_ENVELOPE_MAGIC.length).equals(FILE_ENVELOPE_MAGIC);
}

function decryptBackupBuffer(buffer, env = process.env) {
  const source = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || "");
  if (!isEncryptedBackupBuffer(source)) {
    throw new Error("Backup artifact is not a supported encrypted envelope.");
  }
  const offset = FILE_ENVELOPE_MAGIC.length;
  if (source.length < offset + 12 + 16) {
    throw new Error("Encrypted backup artifact is truncated.");
  }
  const iv = source.subarray(offset, offset + 12);
  const tag = source.subarray(offset + 12, offset + 28);
  const ciphertext = source.subarray(offset + 28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", deriveBackupKey(env), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

module.exports = {
  FILE_ENVELOPE_MAGIC,
  buildFieldEncryptionMetadata,
  buildFileEncryptionMetadata,
  buildNoEncryptionMetadata,
  decryptBackupBuffer,
  deriveBackupKey,
  encryptBackupBuffer,
  getConfiguredPiiKey,
  isBackupEncryptionConfigured,
  isEncryptedBackupBuffer
};
