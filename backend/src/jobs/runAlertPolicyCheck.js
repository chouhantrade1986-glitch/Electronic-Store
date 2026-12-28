require("dotenv").config();
const fs = require("fs");
const path = require("path");
const {
  deliverAlertPayload,
  evaluateAlertRules,
  resolveAlertPolicyConfig,
  runAlertDeliveryDrill
} = require("../lib/alertingPolicy");

function parseArgs(argv = []) {
  const options = {
    failOnAlert: false,
    deliver: false,
    drill: false,
    metricsMode: String(process.env.ALERT_METRICS_PROBE_MODE || "direct").trim().toLowerCase(),
    apiBaseUrl: String(process.env.ALERT_TARGET_API_BASE_URL || "").trim(),
    backupManifestPath: String(process.env.ALERT_BACKUP_MANIFEST_PATH || "").trim()
  };
  argv.forEach((arg) => {
    const rawValue = String(arg || "").trim();
    const value = rawValue.toLowerCase();
    if (value === "--fail-on-alert") {
      options.failOnAlert = true;
      return;
    }
    if (value === "--deliver") {
      options.deliver = true;
      return;
    }
    if (value === "--drill") {
      options.drill = true;
      return;
    }
    if (value.startsWith("--api-base-url=")) {
      const next = rawValue.split("=").slice(1).join("=").trim();
      if (next) {
        options.apiBaseUrl = next;
      }
      return;
    }
    if (value.startsWith("--backup-manifest=")) {
      const next = rawValue.split("=").slice(1).join("=").trim();
      if (next) {
        options.backupManifestPath = next;
      }
      return;
    }
    if (value.startsWith("--metrics-mode=")) {
      const next = rawValue.split("=").slice(1).join("=").trim().toLowerCase();
      if (next) {
        options.metricsMode = next;
      }
    }
  });
  return options;
}

function resolveApiBaseUrl(options = {}) {
  const configured = String(options.apiBaseUrl || "").trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  const port = Number(process.env.PORT || 4000);
  return `http://127.0.0.1:${port}/api`;
}

function resolveBackupManifestPath(options = {}) {
  const configured = String(options.backupManifestPath || "").trim();
  if (configured) {
    return configured;
  }
  const backupRoot = String(process.env.BACKUP_ROOT_DIR || "").trim();
  if (backupRoot) {
    return path.join(backupRoot, "backup-manifest.json");
  }
  return "";
}

function loadBackupManifest(options = {}) {
  const manifestPath = resolveBackupManifestPath(options);
  if (!manifestPath) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    return { version: 1, entries: [] };
  }
}

async function requestJson(url, options = {}) {
  const headers = {
    Accept: "application/json",
    ...(options.headers && typeof options.headers === "object" ? options.headers : {})
  };
  const response = await fetch(url, {
    method: options.method || "GET",
    headers,
    ...(options.body !== undefined ? { body: options.body } : {})
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(`Request failed with status ${response.status}`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}

function normalizeMetricsMode(value) {
  const normalized = String(value || "").trim().toLowerCase();
  if (["remote", "token", "remote-token", "scoped-token"].includes(normalized)) {
    return "remote";
  }
  return "direct";
}

async function collectMonitoringSnapshots(options = {}) {
  const env = options.env && typeof options.env === "object" ? options.env : process.env;
  const apiBaseUrl = resolveApiBaseUrl(options);
  const metricsMode = normalizeMetricsMode(options.metricsMode || env.ALERT_METRICS_PROBE_MODE || "direct");

  let healthSnapshot;
  if (options.healthSnapshot && typeof options.healthSnapshot === "object") {
    healthSnapshot = options.healthSnapshot;
  } else if (typeof options.getHealthSnapshot === "function") {
    healthSnapshot = await options.getHealthSnapshot();
  } else {
    healthSnapshot = await requestJson(`${apiBaseUrl}/health`);
  }

  let metricsSnapshot;
  let metricsProbe;
  if (options.metricsSnapshot && typeof options.metricsSnapshot === "object") {
    metricsSnapshot = options.metricsSnapshot;
    metricsProbe = "provided";
  } else if (typeof options.getMetricsSnapshot === "function") {
    metricsSnapshot = await options.getMetricsSnapshot();
    metricsProbe = "internal";
  } else if (metricsMode === "remote") {
    const token = String(options.internalServiceToken || env.ALERT_INTERNAL_SERVICE_TOKEN || "").trim();
    if (token) {
      metricsSnapshot = await requestJson(`${apiBaseUrl}/metrics`, {
        headers: { "x-em-internal-token": token }
      });
      metricsProbe = "remote-token";
    } else {
      // Never fall back to an anonymous `/api/metrics` call (it is admin-only
      // and would 401). Use the in-process metrics snapshot instead.
      const monitoring = require("../lib/monitoring");
      metricsSnapshot = monitoring.getMetricsSnapshot();
      metricsProbe = "internal-fallback";
    }
  } else {
    const monitoring = require("../lib/monitoring");
    metricsSnapshot = monitoring.getMetricsSnapshot();
    metricsProbe = "internal";
  }

  return {
    healthSnapshot,
    metricsSnapshot,
    source: {
      apiBaseUrl,
      metricsProbe,
      hasHealthSnapshot: Boolean(healthSnapshot && typeof healthSnapshot === "object"),
      hasMetricsSnapshot: Boolean(metricsSnapshot && typeof metricsSnapshot === "object")
    }
  };
}

async function deliverReportAlerts(report, options = {}) {
  if (!report || !Array.isArray(report.alerts) || report.alerts.length === 0) {
    return [];
  }
  const deliveries = [];
  for (const alert of report.alerts) {
    const result = await deliverAlertPayload(alert, options);
    deliveries.push({
      alertId: alert.id,
      ok: result.ok,
      deliveredCount: result.deliveredCount,
      failedCount: result.failedCount
    });
  }
  return deliveries;
}

async function runAlertPolicyCheck(options = {}) {
  const env = options.env && typeof options.env === "object" ? options.env : process.env;
  const snapshots = await collectMonitoringSnapshots(options);
  const config = resolveAlertPolicyConfig(env);
  const backupManifest = options.backupManifest !== undefined
    ? options.backupManifest
    : loadBackupManifest(options);
  const operationsSnapshot = options.operationsSnapshot && typeof options.operationsSnapshot === "object"
    ? options.operationsSnapshot
    : null;
  const report = evaluateAlertRules({
    healthSnapshot: snapshots.healthSnapshot,
    metricsSnapshot: snapshots.metricsSnapshot,
    backupManifest,
    operationsSnapshot,
    config,
    now: options.now || new Date().toISOString()
  });
  report.source = {
    ...snapshots.source,
    backupManifestPath: resolveBackupManifestPath(options) || null
  };
  if (options.deliver || options.deliverAlerts) {
    report.deliveries = await deliverReportAlerts(report, options);
  }
  return report;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const env = process.env;
  if (options.drill) {
    const drill = await runAlertDeliveryDrill({ env });
    process.stdout.write(`${JSON.stringify(drill, null, 2)}\n`);
    if (drill.ok !== true) {
      process.exitCode = 2;
    }
    return;
  }
  const report = await runAlertPolicyCheck({
    ...options,
    env
  });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (options.failOnAlert && report.hasAlerts) {
    process.exitCode = 2;
  }
}

if (require.main === module) {
  main().catch((error) => {
    const payload = {
      evaluatedAt: new Date().toISOString(),
      service: "electromart-backend",
      hasAlerts: true,
      alertCount: 1,
      source: {
        apiBaseUrl: resolveApiBaseUrl(parseArgs(process.argv.slice(2)))
      },
      alerts: [
        {
          id: "backend-monitoring-endpoint-unreachable",
          severity: "critical",
          summary: "Unable to fetch monitoring snapshots from backend API.",
          threshold: {
            metric: "monitoring.endpoint",
            operator: "reachable",
            value: true,
            actual: false
          },
          runbookUrl: "https://github.com/chouhantrade1986-glitch/Electronic-Store/blob/main/PRODUCTION-INCIDENT-RUNBOOK.md#health-degraded",
          escalationTargets: resolveAlertPolicyConfig(process.env).escalationTargets,
          metadata: {
            message: error && error.message ? error.message : String(error)
          }
        }
      ]
    };
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    process.exitCode = 2;
  });
}

module.exports = {
  collectMonitoringSnapshots,
  deliverReportAlerts,
  loadBackupManifest,
  main,
  normalizeMetricsMode,
  parseArgs,
  requestJson,
  resolveApiBaseUrl,
  resolveBackupManifestPath,
  runAlertPolicyCheck
};
