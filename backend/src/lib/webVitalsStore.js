/* ==========================================================================
   ElectroMart — Phase 112 Core Web Vitals telemetry store
   --------------------------------------------------------------------------
   Bounded in-memory ring buffer for anonymous field metrics (LCP, CLS, INP,
   TTFB, FCP). No database writes, no cookies, no IP/user identifiers: the
   response cache policy keeps `/api/perf/*` no-store and the admin summary is
   gated behind admin + step-up 2FA.
   ========================================================================== */
"use strict";

const MAX_SAMPLES = 500;
const MAX_BATCH = 20;

const METRIC_THRESHOLDS = Object.freeze({
  lcp: Object.freeze({ good: 2500, poor: 4000, max: 600000 }),
  cls: Object.freeze({ good: 0.1, poor: 0.25, max: 10 }),
  inp: Object.freeze({ good: 200, poor: 500, max: 60000 }),
  ttfb: Object.freeze({ good: 800, poor: 1800, max: 60000 }),
  fcp: Object.freeze({ good: 1800, poor: 3000, max: 60000 })
});

const METRIC_NAMES = Object.keys(METRIC_THRESHOLDS);
const SAMPLES = [];

function normalizeMetricName(value) {
  const name = String(value || "").trim().toLowerCase();
  return METRIC_NAMES.includes(name) ? name : "";
}

function normalizeMetricValue(name, value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return null;
  const config = METRIC_THRESHOLDS[name];
  return Math.min(numeric, config.max);
}

function normalizeRoute(value) {
  let route = String(value || "/").split("?")[0].split("#")[0].trim();
  if (!route.startsWith("/")) route = `/${route}`;
  route = route.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, "");
  if (!route || route.length > 120) route = route.slice(0, 120) || "/";
  return route;
}

function normalizeLanguage(value) {
  const lang = String(value || "en").trim().toLowerCase();
  return ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"].includes(lang) ? lang : "en";
}

function classifyMetric(name, value) {
  const config = METRIC_THRESHOLDS[name];
  if (!config) return "unknown";
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return "unknown";
  if (numeric <= config.good) return "good";
  if (numeric <= config.poor) return "needs-improvement";
  return "poor";
}

function normalizeVitalSample(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const name = normalizeMetricName(input.name);
  if (!name) return null;
  const value = normalizeMetricValue(name, input.value);
  if (value === null) return null;
  return {
    name,
    value: Math.round(value * 1000) / 1000,
    rating: classifyMetric(name, value),
    route: normalizeRoute(input.route),
    lang: normalizeLanguage(input.lang),
    version: String(input.version || "phase112-v1").slice(0, 40),
    receivedAt: new Date().toISOString()
  };
}

function normalizeBatch(payload) {
  const list = Array.isArray(payload && payload.metrics) ? payload.metrics : [];
  const route = payload && payload.route;
  const lang = payload && payload.lang;
  const version = payload && payload.version;
  const samples = [];
  for (const metric of list.slice(0, MAX_BATCH)) {
    const normalized = normalizeVitalSample({
      name: metric && metric.name,
      value: metric && metric.value,
      route,
      lang,
      version
    });
    if (normalized) samples.push(normalized);
  }
  return samples;
}

function recordVitalSamples(samples) {
  const accepted = [];
  for (const sample of Array.isArray(samples) ? samples : [samples]) {
    const normalized = normalizeVitalSample(sample);
    if (!normalized) continue;
    SAMPLES.push(normalized);
    accepted.push(normalized);
  }
  while (SAMPLES.length > MAX_SAMPLES) SAMPLES.shift();
  return accepted;
}

function percentile(values, p) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Math.round(sorted[index] * 1000) / 1000;
}

function buildVitalsSummary() {
  const metrics = {};
  for (const name of METRIC_NAMES) {
    const values = SAMPLES.filter((sample) => sample.name === name).map((sample) => sample.value);
    const p75 = percentile(values, 75);
    metrics[name] = {
      count: values.length,
      p75,
      rating: p75 === null ? "no-data" : classifyMetric(name, p75),
      goodThreshold: METRIC_THRESHOLDS[name].good,
      poorThreshold: METRIC_THRESHOLDS[name].poor
    };
  }
  return {
    ok: true,
    sampleCount: SAMPLES.length,
    maxSamples: MAX_SAMPLES,
    metrics,
    recent: SAMPLES.slice(-20).reverse()
  };
}

function getRecentVitals(limit = 50) {
  const max = Math.max(1, Math.min(MAX_SAMPLES, Number(limit) || 50));
  return SAMPLES.slice(-max).reverse();
}

function resetVitals() {
  SAMPLES.length = 0;
}

module.exports = {
  MAX_SAMPLES,
  MAX_BATCH,
  METRIC_NAMES,
  METRIC_THRESHOLDS,
  buildVitalsSummary,
  classifyMetric,
  getRecentVitals,
  normalizeBatch,
  normalizeRoute,
  normalizeVitalSample,
  recordVitalSamples,
  resetVitals
};
