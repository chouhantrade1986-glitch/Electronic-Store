/* ==========================================================================
   ElectroMart - Phase 130 encrypted offsite backup storage adapter
   --------------------------------------------------------------------------
   S3/R2/GCS-compatible object storage with AWS Signature Version 4, encrypted
   backup artifacts, checksum/manifest verification and retention pruning.
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { isBackupEncryptionConfigured } = require("./backupCrypto");

const DAY_MS = 24 * 60 * 60 * 1000;
const VALID_OFFSITE_PROVIDERS = new Set(["s3", "r2", "gcs", "gcs-s3", "s3-compatible"]);

function trimTrailingSlash(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

function trimSlashes(value) {
  return String(value || "").trim().replace(/^\/+|\/+$/g, "");
}

function toPositiveInteger(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.max(1, Math.floor(parsed));
}

function createOffsiteError(code, message, details) {
  const error = new Error(message);
  error.code = code;
  if (details !== undefined) {
    error.details = details;
  }
  return error;
}

function resolveOffsiteBackupConfig(env = process.env, overrides = {}) {
  const provider = String(
    overrides.provider !== undefined ? overrides.provider : (env && env.BACKUP_OFFSITE_PROVIDER) || ""
  ).trim().toLowerCase();
  const bucket = String(
    overrides.bucket !== undefined ? overrides.bucket : (env && env.BACKUP_OFFSITE_BUCKET) || ""
  ).trim();
  const endpointRaw = String(
    overrides.endpoint !== undefined ? overrides.endpoint : (env && env.BACKUP_OFFSITE_ENDPOINT) || ""
  ).trim();
  const accessKeyId = String(
    overrides.accessKeyId !== undefined ? overrides.accessKeyId : (env && env.BACKUP_OFFSITE_ACCESS_KEY_ID) || ""
  ).trim();
  const secretAccessKey = String(
    overrides.secretAccessKey !== undefined ? overrides.secretAccessKey : (env && env.BACKUP_OFFSITE_SECRET_ACCESS_KEY) || ""
  ).trim();
  const prefix = trimSlashes(
    overrides.prefix !== undefined ? overrides.prefix : (env && env.BACKUP_OFFSITE_PREFIX) || "electromart"
  ) || "electromart";
  const region = String(
    overrides.region !== undefined ? overrides.region : (env && env.BACKUP_OFFSITE_REGION) || (provider === "r2" ? "auto" : "us-east-1")
  ).trim() || (provider === "r2" ? "auto" : "us-east-1");
  const retentionDays = toPositiveInteger(
    overrides.retentionDays !== undefined ? overrides.retentionDays : (env && env.BACKUP_OFFSITE_RETENTION_DAYS),
    30
  );

  const configured = Boolean(provider || bucket || endpointRaw || accessKeyId || secretAccessKey);
  if (!configured) {
    return {
      enabled: false,
      provider: "",
      bucket: "",
      region: "",
      endpoint: "",
      prefix,
      retentionDays,
      accessKeyId: "",
      secretAccessKey: ""
    };
  }

  if (!VALID_OFFSITE_PROVIDERS.has(provider)) {
    throw createOffsiteError(
      "BACKUP_OFFSITE_CONFIG_INVALID",
      "BACKUP_OFFSITE_PROVIDER must be one of: s3, r2, gcs, gcs-s3, s3-compatible."
    );
  }
  if (!bucket) {
    throw createOffsiteError("BACKUP_OFFSITE_CONFIG_INVALID", "BACKUP_OFFSITE_BUCKET is required when offsite backup is configured.");
  }
  if (!accessKeyId || !secretAccessKey) {
    throw createOffsiteError(
      "BACKUP_OFFSITE_CONFIG_INVALID",
      "BACKUP_OFFSITE_ACCESS_KEY_ID and BACKUP_OFFSITE_SECRET_ACCESS_KEY are required when offsite backup is configured."
    );
  }

  let endpoint = endpointRaw;
  if (!endpoint) {
    if (provider === "r2") {
      endpoint = "https://r2.cloudflarestorage.com";
    } else if (provider === "gcs" || provider === "gcs-s3") {
      endpoint = "https://storage.googleapis.com";
    } else if (provider === "s3") {
      endpoint = `https://s3.${region}.amazonaws.com`;
    } else {
      throw createOffsiteError("BACKUP_OFFSITE_CONFIG_INVALID", "BACKUP_OFFSITE_ENDPOINT is required for s3-compatible storage.");
    }
  }

  let parsedEndpoint;
  try {
    parsedEndpoint = new URL(endpoint);
  } catch (error) {
    throw createOffsiteError("BACKUP_OFFSITE_CONFIG_INVALID", "BACKUP_OFFSITE_ENDPOINT must be a valid absolute URL.");
  }
  if (parsedEndpoint.protocol !== "https:" && parsedEndpoint.protocol !== "http:") {
    throw createOffsiteError("BACKUP_OFFSITE_CONFIG_INVALID", "BACKUP_OFFSITE_ENDPOINT must use http or https.");
  }

  return {
    enabled: true,
    provider,
    bucket,
    region,
    endpoint: trimTrailingSlash(endpoint),
    prefix,
    retentionDays,
    accessKeyId,
    secretAccessKey
  };
}

function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer || Buffer.alloc(0)).digest("hex");
}

function hmac(key, value) {
  return crypto.createHmac("sha256", key).update(value).digest();
}

function buildObjectUrl(config, key, query = null) {
  const endpoint = new URL(config.endpoint);
  const bucketPrefix = `${config.bucket}.`;
  const hostname = endpoint.hostname.startsWith(bucketPrefix)
    ? endpoint.hostname
    : `${bucketPrefix}${endpoint.hostname}`;
  const basePath = trimTrailingSlash(endpoint.pathname);
  const objectPath = key ? `/${String(key).split("/").map(encodeURIComponent).join("/")}` : "/";
  const url = new URL(config.endpoint);
  url.hostname = hostname;
  url.pathname = `${basePath}${objectPath}`;
  url.search = "";
  if (query && typeof query === "object") {
    Object.keys(query).sort().forEach((name) => {
      if (query[name] !== undefined && query[name] !== null) {
        url.searchParams.set(name, String(query[name]));
      }
    });
  }
  return url;
}

function encodeQueryForSignature(url) {
  const entries = [];
  url.searchParams.forEach((value, key) => {
    entries.push([encodeURIComponent(key), encodeURIComponent(value)]);
  });
  return entries
    .sort(([leftKey, leftValue], [rightKey, rightValue]) => {
      if (leftKey === rightKey) {
        return leftValue.localeCompare(rightValue);
      }
      return leftKey.localeCompare(rightKey);
    })
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
}

function signS3Request({ config, method, url, payload, extraHeaders = {} }) {
  const body = payload === undefined || payload === null ? Buffer.alloc(0) : (Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), "utf8"));
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(body);
  const headers = {};
  headers.host = url.host;
  headers["x-amz-content-sha256"] = payloadHash;
  headers["x-amz-date"] = amzDate;
  Object.entries(extraHeaders || {}).forEach(([name, value]) => {
    if (value !== undefined && value !== null && String(value).length > 0) {
      headers[String(name).trim().toLowerCase()] = String(value).trim();
    }
  });

  const sortedHeaderNames = Object.keys(headers).sort();
  const canonicalHeaders = sortedHeaderNames
    .map((name) => `${name}:${headers[name].replace(/\s+/g, " ")}\n`)
    .join("");
  const signedHeaders = sortedHeaderNames.join(";");
  const canonicalUri = url.pathname || "/";
  const canonicalQuery = encodeQueryForSignature(url);
  const canonicalRequest = [
    String(method || "GET").toUpperCase(),
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join("\n");

  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    scope,
    sha256Hex(Buffer.from(canonicalRequest, "utf8"))
  ].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${config.secretAccessKey}`, dateStamp), config.region), "s3"),
    "aws4_request"
  );
  const signature = crypto.createHmac("sha256", signingKey).update(stringToSign).digest("hex");
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return { headers, body, payloadHash };
}

async function s3Request(options = {}) {
  const config = options.config;
  const method = String(options.method || "GET").toUpperCase();
  const key = String(options.key || "");
  const url = buildObjectUrl(config, key, options.query || null);
  const fetchImpl = options.fetchImpl || global.fetch;
  const signed = signS3Request({
    config,
    method,
    url,
    payload: options.body,
    extraHeaders: options.extraHeaders || {}
  });
  let response;
  try {
    response = await fetchImpl(url.toString(), {
      method,
      headers: signed.headers,
      ...(method === "GET" || method === "HEAD" ? {} : { body: signed.body })
    });
  } catch (error) {
    throw createOffsiteError(
      "BACKUP_OFFSITE_REQUEST_FAILED",
      `Offsite backup request failed (${method} ${key || "/"}): ${error && error.message ? error.message : String(error)}`
    );
  }
  if (!response || !response.ok) {
    const status = response ? response.status : 0;
    throw createOffsiteError(
      "BACKUP_OFFSITE_REQUEST_FAILED",
      `Offsite backup request failed (${method} ${key || "/"}) with status ${status}.`,
      { method, key, status }
    );
  }
  return response;
}

function verifyRemoteHead(headResponse, expected = {}) {
  const headers = headResponse && headResponse.headers ? headResponse.headers : new Headers();
  const remoteSize = Number(headers.get("content-length"));
  const remoteChecksum = String(headers.get("x-amz-meta-sha256") || "").trim().toLowerCase();
  const failures = [];
  if (Number.isFinite(Number(expected.sizeBytes)) && remoteSize !== Number(expected.sizeBytes)) {
    failures.push(`size mismatch (expected ${expected.sizeBytes}, got ${Number.isFinite(remoteSize) ? remoteSize : "missing"})`);
  }
  if (expected.checksum && remoteChecksum !== String(expected.checksum).trim().toLowerCase()) {
    failures.push("checksum metadata mismatch");
  }
  if (failures.length > 0) {
    throw createOffsiteError(
      "BACKUP_VERIFICATION_FAILED",
      `Offsite backup verification failed for ${expected.key || "object"}: ${failures.join("; ")}.`,
      { key: expected.key || "", failures }
    );
  }
  return { ok: true };
}

function parseListObjectsXml(xmlText) {
  const contents = [];
  const blocks = String(xmlText || "").match(/<Contents>[\s\S]*?<\/Contents>/g) || [];
  blocks.forEach((block) => {
    const keyMatch = block.match(/<Key>([\s\S]*?)<\/Key>/);
    const lastModifiedMatch = block.match(/<LastModified>([\s\S]*?)<\/LastModified>/);
    const sizeMatch = block.match(/<Size>([\s\S]*?)<\/Size>/);
    if (!keyMatch) {
      return;
    }
    const decode = (value) => String(value || "")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, "\"")
      .replace(/&#39;/g, "'");
    contents.push({
      key: decode(keyMatch[1]),
      lastModified: lastModifiedMatch ? decode(lastModifiedMatch[1]) : "",
      sizeBytes: sizeMatch ? Number(sizeMatch[1]) || 0 : 0
    });
  });
  return contents;
}

async function listRemoteObjects(options = {}) {
  const config = options.config;
  const prefix = options.prefix !== undefined ? String(options.prefix) : `${config.prefix}/`;
  const response = await s3Request({
    config,
    method: "GET",
    key: "",
    query: { "list-type": "2", prefix },
    fetchImpl: options.fetchImpl
  });
  const text = await response.text();
  return parseListObjectsXml(text);
}

async function uploadRemoteObject(options = {}) {
  const config = options.config;
  const key = String(options.key || "");
  const body = Buffer.isBuffer(options.body) ? options.body : Buffer.from(String(options.body || ""), "utf8");
  const checksum = options.checksum || sha256Hex(body);
  const extraHeaders = {
    "content-type": options.contentType || "application/octet-stream",
    "content-length": String(body.length),
    "x-amz-meta-sha256": checksum,
    "x-amz-server-side-encryption": "AES256"
  };
  await s3Request({
    config,
    method: "PUT",
    key,
    body,
    extraHeaders,
    fetchImpl: options.fetchImpl
  });
  const head = await s3Request({
    config,
    method: "HEAD",
    key,
    fetchImpl: options.fetchImpl
  });
  verifyRemoteHead(head, { key, sizeBytes: body.length, checksum });
  return {
    key,
    sizeBytes: body.length,
    checksum,
    etag: String(head.headers.get("etag") || "")
  };
}

function writeLocalManifestAtomic(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${Math.floor(Math.random() * 1e6)}.tmp`;
  try {
    const fd = fs.openSync(tempPath, "w");
    try {
      fs.writeFileSync(fd, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tempPath, filePath);
  } finally {
    if (fs.existsSync(tempPath)) {
      fs.rmSync(tempPath, { force: true });
    }
  }
}

function annotateLocalManifestWithOffsite(params = {}) {
  const manifestPath = params.manifestPath;
  const backupId = params.backupId;
  if (!manifestPath || !fs.existsSync(manifestPath)) {
    return false;
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    return false;
  }
  if (!manifest || !Array.isArray(manifest.entries)) {
    return false;
  }
  const entry = manifest.entries.find((item) => String(item && item.id ? item.id : "") === String(backupId || ""));
  if (!entry) {
    return false;
  }
  const files = Array.isArray(entry.files) ? entry.files : [];
  const byKindIndex = new Map((params.uploadedFiles || []).map((item) => [item.index, item]));
  entry.files = files.map((file, index) => {
    const uploaded = byKindIndex.get(index);
    if (!uploaded) {
      return file;
    }
    return {
      ...file,
      offsiteKey: uploaded.offsiteKey,
      offsiteBucket: params.offsite.bucket,
      offsiteProvider: params.offsite.provider
    };
  });
  entry.offsite = {
    enabled: true,
    provider: params.offsite.provider,
    bucket: params.offsite.bucket,
    prefix: params.offsite.prefix,
    region: params.offsite.region,
    endpoint: params.offsite.endpoint,
    manifestKey: params.offsite.manifestKey,
    manifestChecksum: params.offsite.manifestChecksum,
    uploadedAt: params.offsite.uploadedAt,
    retentionDays: params.offsite.retentionDays
  };
  manifest.updatedAt = params.offsite.uploadedAt;
  writeLocalManifestAtomic(manifestPath, manifest);
  return true;
}

async function uploadBackupToOffsite(options = {}) {
  const config = options.config || resolveOffsiteBackupConfig(options.env || process.env);
  if (!config || !config.enabled) {
    return null;
  }
  const env = options.env || process.env;
  if (!isBackupEncryptionConfigured(env)) {
    throw createOffsiteError(
      "BACKUP_OFFSITE_ENCRYPTION_REQUIRED",
      "PII_ENCRYPTION_KEY must be configured so offsite backup artifacts are encrypted."
    );
  }

  const summary = options.summary || {};
  const backupId = String(summary.backupId || "").trim();
  const manifestPath = String(summary.manifestPath || "").trim();
  const files = Array.isArray(summary.files) ? summary.files : [];
  if (!backupId || files.length === 0) {
    throw createOffsiteError("BACKUP_OFFSITE_INPUT_INVALID", "A verified backup summary with files is required for offsite upload.");
  }

  const nowDate = options.now
    ? (options.now instanceof Date ? options.now : new Date(options.now))
    : (summary.createdAt ? new Date(summary.createdAt) : new Date());
  const nowIso = Number.isFinite(nowDate.getTime()) ? nowDate.toISOString() : new Date().toISOString();
  const fetchImpl = options.fetchImpl || global.fetch;
  const uploadedFiles = [];
  const annotatedArtifacts = [];

  for (let index = 0; index < files.length; index += 1) {
    const artifact = files[index] || {};
    const localPath = String(artifact.backupPath || "").trim();
    if (!localPath || !fs.existsSync(localPath)) {
      throw createOffsiteError(
        "BACKUP_VERIFICATION_FAILED",
        `Offsite upload failed: local artifact missing for ${artifact.kind || "artifact"}.`
      );
    }
    const body = fs.readFileSync(localPath);
    const localChecksum = sha256Hex(body);
    const expectedChecksum = String(artifact.checksum || "").trim().toLowerCase();
    if (expectedChecksum && localChecksum !== expectedChecksum) {
      throw createOffsiteError(
        "BACKUP_VERIFICATION_FAILED",
        `Offsite upload failed: local checksum mismatch for ${path.basename(localPath)}.`
      );
    }
    const fileName = path.basename(localPath);
    const objectKey = `${config.prefix}/${backupId}/${fileName}`;
    await uploadRemoteObject({
      config,
      key: objectKey,
      body,
      checksum: localChecksum,
      contentType: fileName.endsWith(".json") ? "application/json" : "application/octet-stream",
      fetchImpl
    });
    const uploadedRecord = {
      index,
      kind: String(artifact.kind || "artifact"),
      localPath: path.resolve(localPath),
      offsiteKey: objectKey,
      offsiteBucket: config.bucket,
      offsiteProvider: config.provider,
      sizeBytes: body.length,
      checksum: localChecksum,
      checksumAlgorithm: String(artifact.checksumAlgorithm || "sha256").toLowerCase(),
      remoteVerified: true
    };
    uploadedFiles.push(uploadedRecord);
    annotatedArtifacts.push({
      ...artifact,
      checksum: localChecksum,
      offsiteKey: objectKey,
      offsiteBucket: config.bucket,
      offsiteProvider: config.provider
    });
  }

  const manifestKey = `${config.prefix}/${backupId}/backup-manifest.json`;
  const remoteEntry = {
    id: backupId,
    createdAt: String(summary.createdAt || nowIso),
    provider: String(summary.provider || ""),
    backupRoot: String(summary.backupRoot || ""),
    totalSizeBytes: Number(summary.totalSizeBytes || 0),
    fileCount: files.length,
    files: annotatedArtifacts,
    parity: summary.parity || null,
    ...(summary.sqlite ? { sqlite: summary.sqlite } : {}),
    sourceVersion: summary.sourceVersion || null,
    offsite: {
      enabled: true,
      provider: config.provider,
      bucket: config.bucket,
      prefix: config.prefix,
      region: config.region,
      endpoint: config.endpoint,
      manifestKey
    }
  };
  const remoteManifest = {
    version: 1,
    updatedAt: nowIso,
    backupId,
    offsiteRetention: {
      provider: config.provider,
      bucket: config.bucket,
      prefix: config.prefix,
      retentionDays: config.retentionDays
    },
    entries: [remoteEntry]
  };
  const manifestBody = Buffer.from(`${JSON.stringify(remoteManifest, null, 2)}\n`, "utf8");
  const manifestChecksum = sha256Hex(manifestBody);
  await uploadRemoteObject({
    config,
    key: manifestKey,
    body: manifestBody,
    checksum: manifestChecksum,
    contentType: "application/json",
    fetchImpl
  });

  const uploadedKeys = new Set([manifestKey, ...uploadedFiles.map((item) => item.offsiteKey)]);
  const cutoffMs = nowDate.getTime() - config.retentionDays * DAY_MS;
  const deletedKeys = [];
  let listedObjects = [];
  try {
    listedObjects = await listRemoteObjects({
      config,
      prefix: `${config.prefix}/`,
      fetchImpl
    });
  } catch (error) {
    listedObjects = [];
  }
  for (const object of listedObjects) {
    if (!object || !object.key || uploadedKeys.has(object.key)) {
      continue;
    }
    const lastModifiedMs = new Date(object.lastModified).getTime();
    if (Number.isFinite(lastModifiedMs) && lastModifiedMs < cutoffMs) {
      await s3Request({
        config,
        method: "DELETE",
        key: object.key,
        fetchImpl
      });
      deletedKeys.push(object.key);
    }
  }

  const offsite = {
    enabled: true,
    provider: config.provider,
    bucket: config.bucket,
    prefix: config.prefix,
    region: config.region,
    endpoint: config.endpoint,
    manifestKey,
    manifestChecksum,
    uploadedAt: nowIso,
    retentionDays: config.retentionDays,
    files: uploadedFiles,
    retention: {
      retentionDays: config.retentionDays,
      cutoffAt: new Date(cutoffMs).toISOString(),
      evaluatedAt: nowIso,
      deletedKeys,
      deletedCount: deletedKeys.length
    }
  };

  annotateLocalManifestWithOffsite({
    manifestPath,
    backupId,
    uploadedFiles,
    offsite
  });

  return {
    offsite,
    files: annotatedArtifacts
  };
}

function resolveRemoteManifestKey(config, backupId = "") {
  const requested = trimSlashes(backupId);
  if (requested) {
    return `${config.prefix}/${requested}/backup-manifest.json`;
  }
  return `${config.prefix}/latest/backup-manifest.json`;
}

async function downloadRemoteManifest(options = {}) {
  const config = options.config;
  if (!config || !config.enabled) {
    throw createOffsiteError("BACKUP_OFFSITE_CONFIG_INVALID", "Offsite backup storage is not configured.");
  }
  const fetchImpl = options.fetchImpl || global.fetch;
  let manifestKey = options.manifestKey ? String(options.manifestKey) : "";
  if (!manifestKey) {
    const backupId = String(options.backupId || "").trim();
    if (backupId) {
      manifestKey = resolveRemoteManifestKey(config, backupId);
    } else {
      const objects = await listRemoteObjects({ config, prefix: `${config.prefix}/`, fetchImpl });
      const manifests = objects
        .filter((item) => item && /manifest\.json$/i.test(item.key))
        .sort((left, right) => {
          const leftTime = new Date(left.lastModified).getTime() || 0;
          const rightTime = new Date(right.lastModified).getTime() || 0;
          return rightTime - leftTime || String(right.key).localeCompare(String(left.key));
        });
      if (manifests.length === 0) {
        throw createOffsiteError("BACKUP_OFFSITE_MANIFEST_MISSING", "No remote backup manifest found in offsite storage.");
      }
      manifestKey = manifests[0].key;
    }
  }
  const response = await s3Request({
    config,
    method: "GET",
    key: manifestKey,
    fetchImpl
  });
  const raw = await response.text();
  let parsed;
  try {
    parsed = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw createOffsiteError("BACKUP_OFFSITE_MANIFEST_INVALID", "Remote backup manifest is not valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.entries)) {
    throw createOffsiteError("BACKUP_OFFSITE_MANIFEST_INVALID", "Remote backup manifest is missing entries.");
  }
  return {
    manifestKey,
    manifest: parsed,
    raw
  };
}

async function downloadRemoteObject(options = {}) {
  const config = options.config;
  const fetchImpl = options.fetchImpl || global.fetch;
  const response = await s3Request({
    config,
    method: "GET",
    key: String(options.key || ""),
    fetchImpl
  });
  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

module.exports = {
  VALID_OFFSITE_PROVIDERS,
  annotateLocalManifestWithOffsite,
  buildObjectUrl,
  downloadRemoteManifest,
  downloadRemoteObject,
  listRemoteObjects,
  parseListObjectsXml,
  resolveOffsiteBackupConfig,
  resolveRemoteManifestKey,
  sha256Hex,
  uploadBackupToOffsite,
  uploadRemoteObject,
  verifyRemoteHead
};
