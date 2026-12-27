#!/usr/bin/env node
/* ==========================================================================
   ElectroMart - Phase 116 post-deploy verification summary
   --------------------------------------------------------------------------
   Performs read-only HTTP GET probes against the deployed storefront and
   writes a compact JSON evidence summary to `release-evidence/`.
   It never calls mutating endpoints, never uses credentials and never
   touches local datastore files.
   ========================================================================== */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const REPO_ROOT = path.join(__dirname, "..", "..");
const DEFAULT_BASE_URL = "https://electromart-k4oy.onrender.com";
const DEFAULT_EVIDENCE_DIR = "release-evidence";
const DEFAULT_PREFIX = "postdeploy-verification-summary-";

function normalizeBaseUrl(value) {
  let base = String(value || DEFAULT_BASE_URL).trim();
  if (!base) {
    base = DEFAULT_BASE_URL;
  }
  if (!/^https?:\/\//i.test(base)) {
    base = `https://${base}`;
  }
  base = base.replace(/\/+$/, "");
  // Existing release:verify accepts an API base URL ending in /api.
  base = base.replace(/\/api$/i, "");
  return base;
}

function parseArgs(argv = []) {
  const options = {};
  for (const arg of argv) {
    const raw = String(arg || "").trim();
    if (raw.startsWith("--base-url=")) options.baseUrl = raw.slice("--base-url=".length);
    else if (raw.startsWith("--output=")) options.output = raw.slice("--output=".length);
    else if (raw.startsWith("--commit=")) options.commit = raw.slice("--commit=".length);
    else if (raw.startsWith("--max-attempts=")) options.maxAttempts = raw.slice("--max-attempts=".length);
    else if (raw.startsWith("--retry-ms=")) options.retryMs = raw.slice("--retry-ms=".length);
    else if (raw.startsWith("--timeout-ms=")) options.timeoutMs = raw.slice("--timeout-ms=".length);
    else if (raw === "--include-seo" || raw === "--seo") options.includeSeo = true;
  }
  return options;
}

function resolveCommit(explicitCommit) {
  if (explicitCommit) {
    return String(explicitCommit).trim();
  }
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch (error) {
    return "unknown";
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function timestampSlug(date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function buildSeoChecks() {
  return [
    {
      id: "seo-root-tags",
      path: "/",
      validate(response, body) {
        const requirements = [
          { label: "title", ok: /<title[^>]*>[\s\S]*ElectroMart[\s\S]*<\/title>/i.test(body) },
          { label: "canonical", ok: /<link\b(?=[^>]*\brel=["']canonical["'])(?=[^>]*\bhref=["']https?:\/\/)[^>]*>/i.test(body) },
          { label: "description", ok: /<meta\b(?=[^>]*\bname=["']description["'])(?=[^>]*\bcontent=["'][^"']{10,})[^>]*>/i.test(body) },
          { label: "og:title", ok: /<meta\b(?=[^>]*\bproperty=["']og:title["'])(?=[^>]*\bcontent=["'][^"']+)[^>]*>/i.test(body) },
          { label: "og:description", ok: /<meta\b(?=[^>]*\bproperty=["']og:description["'])(?=[^>]*\bcontent=["'][^"']+)[^>]*>/i.test(body) },
          { label: "og:url", ok: /<meta\b(?=[^>]*\bproperty=["']og:url["'])(?=[^>]*\bcontent=["'][^"']+)[^>]*>/i.test(body) },
          { label: "og:image", ok: /<meta\b(?=[^>]*\bproperty=["']og:image["'])(?=[^>]*\bcontent=["'][^"']+)[^>]*>/i.test(body) },
          { label: "twitter:card", ok: /<meta\b(?=[^>]*\b(?:name|property)=["']twitter:card["'])(?=[^>]*\bcontent=["'][^"']+)[^>]*>/i.test(body) },
          { label: "json-ld", ok: /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?"@context"\s*:\s*"https:\/\/schema\.org"[\s\S]*?"@type"\s*:[\s\S]*?<\/script>/i.test(body) }
        ];
        const missing = requirements.filter((entry) => !entry.ok).map((entry) => entry.label);
        const passed = response.status === 200 && missing.length === 0;
        return {
          passed,
          detail: passed
            ? "title, canonical, description, OpenGraph/Twitter and JSON-LD present"
            : `status ${response.status}, missing: ${missing.join(", ") || "seo tags"}`
        };
      }
    },
    {
      id: "seo-robots",
      path: "/robots.txt",
      validate(response, body) {
        const passed = response.status === 200
          && /User-agent:/i.test(body)
          && /Sitemap:\s*https?:\/\//i.test(body)
          && /Disallow:\s*\/admin/i.test(body)
          && !/localhost|127\.0\.0\.1/i.test(body);
        return {
          passed,
          detail: passed ? "robots.txt served with crawl policy and public sitemap" : `status ${response.status}, robots policy invalid`
        };
      }
    },
    {
      id: "seo-sitemap",
      path: "/sitemap.xml",
      validate(response, body) {
        const locations = (body.match(/<loc>/g) || []).length;
        const passed = response.status === 200
          && /<urlset\b/i.test(body)
          && /<\/urlset>/i.test(body)
          && locations > 0
          && !/localhost|127\.0\.0\.1/i.test(body);
        return {
          passed,
          detail: passed ? `sitemap.xml served with ${locations} URL entries` : `status ${response.status}, sitemap invalid`
        };
      }
    },
    {
      id: "seo-llms",
      path: "/llms.txt",
      validate(response, body) {
        const passed = response.status === 200
          && /^#\s+ElectroMart\b/m.test(body)
          && !/localhost|127\.0\.0\.1/i.test(body);
        return {
          passed,
          detail: passed ? "llms.txt served with ElectroMart guide" : `status ${response.status}, llms.txt invalid`
        };
      }
    }
  ];
}

function buildChecks(options = {}) {
  const checks = [
    {
      id: "storefront-root",
      path: "/",
      validate(response, body) {
        const passed = response.status === 200 && !/Index of \//i.test(body);
        return { passed, detail: passed ? "index.html served, no directory listing" : `status ${response.status} or directory listing detected` };
      }
    },
    {
      id: "api-health-ready",
      path: "/api/health/ready",
      validate(response, body) {
        let payload = null;
        try {
          payload = JSON.parse(body);
        } catch (error) {
          payload = null;
        }
        const passed = response.status === 200 && Boolean(payload && payload.ok === true && payload.status === "ready");
        return { passed, detail: passed ? `ready (${payload.service || "electromart-backend"})` : `status ${response.status}, ready payload invalid` };
      }
    },
    {
      id: "public-banners",
      path: "/api/banners",
      validate(response, body) {
        let payload = null;
        try {
          payload = JSON.parse(body);
        } catch (error) {
          payload = null;
        }
        const noStore = /no-store/i.test(response.headers.get("cache-control") || "");
        const passed = response.status === 200 && Boolean(payload && payload.ok === true && Array.isArray(payload.banners)) && noStore;
        return { passed, detail: passed ? "public banner feed ok and no-store" : `status ${response.status}, no-store=${noStore}` };
      }
    },
    {
      id: "public-cms",
      path: "/api/cms/storefront",
      validate(response, body) {
        let payload = null;
        try {
          payload = JSON.parse(body);
        } catch (error) {
          payload = null;
        }
        const passed = response.status === 200 && Boolean(payload && payload.ok === true && payload.currency === "INR");
        return { passed, detail: passed ? "published CMS view ok with INR currency" : `status ${response.status}, currency invalid` };
      }
    },
    {
      id: "dotfile-env-blocked",
      path: "/.env",
      expectedStatus: 404,
      validate(response) {
        const passed = response.status === 404;
        return { passed, detail: passed ? "dotfile blocked with 404" : `unexpected status ${response.status}` };
      }
    },
    {
      id: "dotgit-config-blocked",
      path: "/.git/config",
      expectedStatus: 404,
      validate(response) {
        const passed = response.status === 404;
        return { passed, detail: passed ? "git metadata blocked with 404" : `unexpected status ${response.status}` };
      }
    },
    {
      id: "opencode-config-blocked",
      path: "/opencode.json",
      expectedStatus: 404,
      validate(response) {
        const passed = response.status === 404;
        return { passed, detail: passed ? "local tooling config blocked with 404" : `unexpected status ${response.status}` };
      }
    },
    {
      id: "scratch-isolation",
      path: "/scratch/run_all_tests.js",
      expectedStatus: 404,
      validate(response) {
        const passed = response.status === 404;
        return { passed, detail: passed ? "scratch test runner not exposed publicly" : `unexpected status ${response.status}` };
      }
    },
    {
      id: "legacy-archive-isolation",
      path: "/legacy-archive/products-clean.js",
      expectedStatus: 404,
      validate(response) {
        const passed = response.status === 404;
        return { passed, detail: passed ? "legacy archive not exposed publicly" : `unexpected status ${response.status}` };
      }
    },
    {
      id: "release-evidence-blocked",
      path: "/release-evidence/",
      expectedStatus: 404,
      validate(response) {
        const passed = response.status === 404;
        return { passed, detail: passed ? "release evidence blocked with 404" : `unexpected status ${response.status}` };
      }
    }
  ];
  if (options && options.includeSeo === true) {
    checks.push(...buildSeoChecks());
  }
  return checks;
}

async function probeWithRetry(baseUrl, check, options) {
  const maxAttempts = Math.max(1, Number(options.maxAttempts) || 1);
  const retryMs = Math.max(0, Number(options.retryMs) || 0);
  const timeoutMs = Math.max(500, Number(options.timeoutMs) || 15000);
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response;
      let body = "";
      try {
        response = await options.fetchImpl(`${baseUrl}${check.path}`, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: { "User-Agent": "ElectroMart-Phase116-PostDeployVerify" }
        });
        body = await response.text();
      } finally {
        clearTimeout(timer);
      }
      if ([502, 503, 504].includes(response.status) && attempt < maxAttempts) {
        await sleep(retryMs);
        continue;
      }
      return { response, body, attempts: attempt };
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        await sleep(retryMs);
      }
    }
  }
  throw lastError || new Error("Probe failed without response");
}

async function verifyPostDeployTarget(options = {}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const generatedAt = options.now instanceof Date ? options.now : new Date();
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("Global fetch is required for post-deploy verification");
  }
  const checks = [];
  for (const check of buildChecks({ includeSeo: options.includeSeo === true })) {
    if (!options.fetchImpl && !/^https?:\/\//i.test(baseUrl)) {
      throw new Error(`Unsupported verification base URL: ${baseUrl}`);
    }
    try {
      const probe = await probeWithRetry(baseUrl, check, {
        fetchImpl,
        maxAttempts: options.maxAttempts,
        retryMs: options.retryMs,
        timeoutMs: options.timeoutMs
      });
      const verdict = check.validate(probe.response, probe.body);
      checks.push({
        id: check.id,
        method: "GET",
        path: check.path,
        status: probe.response.status,
        attempts: probe.attempts,
        passed: Boolean(verdict.passed),
        detail: verdict.detail
      });
    } catch (error) {
      checks.push({
        id: check.id,
        method: "GET",
        path: check.path,
        status: 0,
        attempts: Math.max(1, Number(options.maxAttempts) || 1),
        passed: false,
        detail: error && error.name === "AbortError" ? "request timed out" : `request failed: ${error && error.message ? error.message : String(error)}`
      });
    }
  }
  return summarizeVerification({ baseUrl, checks, generatedAt, commit: options.commit });
}

function summarizeVerification(input) {
  const checks = input.checks || [];
  const passedCount = checks.filter((item) => item.passed).length;
  const failedCount = checks.length - passedCount;
  const generatedAt = input.generatedAt instanceof Date ? input.generatedAt : new Date(input.generatedAt || Date.now());
  return {
    kind: "electromart-postdeploy-verification-summary",
    schemaVersion: "phase116.postdeploy-summary.v1",
    generatedAt: generatedAt.toISOString(),
    generatedBy: "scripts/ci/postdeploy-verify-summary.js",
    readOnly: true,
    readOnlyNote: "All checks are unauthenticated HTTP GET probes; no state was written.",
    baseUrl: normalizeBaseUrl(input.baseUrl),
    commit: input.commit || "unknown",
    passed: checks.length > 0 && failedCount === 0,
    summary: {
      total: checks.length,
      passed: passedCount,
      failed: failedCount
    },
    checks
  };
}

function resolveDefaultOutputPath(generatedAt) {
  const evidenceDir = path.join(REPO_ROOT, DEFAULT_EVIDENCE_DIR);
  fs.mkdirSync(evidenceDir, { recursive: true });
  return path.join(evidenceDir, `${DEFAULT_PREFIX}${timestampSlug(generatedAt)}.json`);
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const summary = await verifyPostDeployTarget({
    baseUrl: options.baseUrl || process.env.POSTDEPLOY_BASE_URL || DEFAULT_BASE_URL,
    commit: options.commit || resolveCommit(),
    maxAttempts: options.maxAttempts ? Number(options.maxAttempts) : 5,
    retryMs: options.retryMs ? Number(options.retryMs) : 3000,
    timeoutMs: options.timeoutMs ? Number(options.timeoutMs) : 15000,
    includeSeo: options.includeSeo === true
  });
  const outputPath = options.output
    ? path.resolve(process.cwd(), options.output)
    : resolveDefaultOutputPath(new Date(summary.generatedAt));
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  process.stdout.write(`\nPost-deploy verification summary written to: ${outputPath}\n`);
  if (!summary.passed) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write(`${error && error.stack ? error.stack : error}\n`);
    process.exitCode = 1;
  });
}

module.exports = {
  DEFAULT_BASE_URL,
  buildChecks,
  normalizeBaseUrl,
  parseArgs,
  summarizeVerification,
  verifyPostDeployTarget
};
