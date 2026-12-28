function toNumber(value, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return parsed;
}

function toPositiveNumber(value, fallback, min = 0) {
  const parsed = toNumber(value, fallback);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(min, parsed);
}

function toCsvList(value) {
  return String(value || "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function trimTrailingSlash(value) {
  return String(value || "").trim().replace(/\/+$/, "");
}

function resolveAlertPolicyConfig(env = process.env) {
  const defaultRunbookBaseUrl = [
    "https://github.com/chouhantrade1986-glitch/Electronic-Store",
    "blob/main/PRODUCTION-INCIDENT-RUNBOOK.md"
  ].join("/");

  return {
    minRequestVolume5m: Math.max(1, Math.floor(toPositiveNumber(env.ALERT_MIN_REQUEST_VOLUME_5M, 20, 1))),
    errorRatePercent5m: toPositiveNumber(env.ALERT_ERROR_RATE_PERCENT_5M, 5, 0),
    avgLatencyMs5m: toPositiveNumber(env.ALERT_AVG_LATENCY_MS_5M, 1200, 1),
    maxLatencyMs5m: toPositiveNumber(env.ALERT_MAX_LATENCY_MS_5M, 5000, 1),
    backupMaxAgeHours: toPositiveNumber(env.ALERT_BACKUP_MAX_AGE_HOURS, 26, 1),
    runbookBaseUrl: trimTrailingSlash(env.ALERT_RUNBOOK_BASE_URL || defaultRunbookBaseUrl) || defaultRunbookBaseUrl,
    escalationTargets: toCsvList(env.ALERT_ESCALATION_TARGETS || "email:ops-oncall@electromart.in,slack:#incident-ops")
  };
}

function resolveRunbookUrl(config, anchor) {
  const base = trimTrailingSlash(config && config.runbookBaseUrl ? config.runbookBaseUrl : "");
  if (!base) {
    return "";
  }
  const normalizedAnchor = String(anchor || "").trim().replace(/^#/, "");
  return normalizedAnchor ? `${base}#${normalizedAnchor}` : base;
}

function parseWebhookTargets(rawValue) {
  const candidates = String(rawValue || "")
    .split(/[\r\n,;\s]+/)
    .map((item) => item.trim())
    .filter(Boolean);

  return candidates.filter((item) => item.startsWith("http://") || item.startsWith("https://"));
}

function resolveAlertWebhookTargets(env = process.env) {
  const values = [
    env && env.ALERT_WEBHOOK_URL,
    env && env.ALERT_DISCORD_WEBHOOK_URL,
    env && env.ALERT_WEBHOOK_URLS,
    env && env.ALERT_NOTIFICATION_WEBHOOK_URL
  ];

  const collected = values.flatMap((value) => parseWebhookTargets(value));
  return [...new Set(collected)];
}

function buildIncidentAlertPayload({
  error,
  service = "electromart-backend",
  runbookBaseUrl,
  context = {},
  env = process.env,
  now = new Date().toISOString()
} = {}) {
  const message = error && error.message ? error.message : String(error || "Unhandled process error");
  const config = { runbookBaseUrl: runbookBaseUrl || resolveAlertPolicyConfig().runbookBaseUrl };
  const payload = {
    id: "backend-process-incident",
    severity: "critical",
    service: String(service || "electromart-backend").trim() || "electromart-backend",
    message,
    detectedAt: String(now || new Date().toISOString()),
    runbookUrl: resolveRunbookUrl(config, "incident-triggered"),
    context: context && typeof context === "object" ? { ...context } : {},
    escalationTargets: resolveAlertWebhookTargets(env)
  };

  if (error && error.stack) {
    payload.stack = String(error.stack);
  }

  return payload;
}

function registerIncidentHooks(options = {}) {
  const proc = options.processObject || process;
  const env = options.env || process.env;
  const service = String(options.service || "electromart-backend").trim() || "electromart-backend";
  const runbookBaseUrl = options.runbookBaseUrl || resolveAlertPolicyConfig(env).runbookBaseUrl;

  const handleProcessError = (label, error, extraContext = {}) => {
    const payload = buildIncidentAlertPayload({
      error,
      service,
      runbookBaseUrl,
      env,
      context: {
        trigger: label,
        ...extraContext
      }
    });

    if (typeof options.onIncident === "function") {
      options.onIncident(payload, { label, env });
    }

    const output = {
      label,
      payload,
      escalationTargets: resolveAlertWebhookTargets(env)
    };

    try {
      process.stderr.write(`${JSON.stringify(output)}\n`);
    } catch (_error) {
      // noop: best effort logging only
    }

    return payload;
  };

  if (typeof proc.on !== "function") {
    return { registered: false, events: [] };
  }

  proc.on("uncaughtException", (error) => handleProcessError("uncaughtException", error));
  proc.on("unhandledRejection", (reason) => handleProcessError("unhandledRejection", reason));

  return {
    registered: true,
    events: ["uncaughtException", "unhandledRejection"]
  };
}

function buildAlert({
  id,
  severity = "high",
  summary = "",
  service = "electromart-backend",
  threshold = {},
  runbookUrl = "",
  escalationTargets = [],
  metadata = {},
  detectedAt = new Date().toISOString()
}) {
  return {
    id: String(id || "").trim() || "alert-unknown",
    severity: String(severity || "high").trim().toLowerCase() || "high",
    service: String(service || "electromart-backend").trim() || "electromart-backend",
    summary: String(summary || "").trim(),
    detectedAt: String(detectedAt || new Date().toISOString()),
    threshold: {
      metric: String(threshold.metric || "").trim(),
      operator: String(threshold.operator || "").trim(),
      value: threshold.value,
      actual: threshold.actual
    },
    runbookUrl: String(runbookUrl || "").trim(),
    escalationTargets: Array.isArray(escalationTargets) ? [...escalationTargets] : [],
    metadata: metadata && typeof metadata === "object" ? { ...metadata } : {}
  };
}

function evaluateAlertRules({
  healthSnapshot = {},
  metricsSnapshot = {},
  backupManifest = null,
  config = resolveAlertPolicyConfig(),
  now = new Date().toISOString()
} = {}) {
  const service = String(healthSnapshot && healthSnapshot.service ? healthSnapshot.service : "electromart-backend");
  const alerts = [];

  const requests = metricsSnapshot && metricsSnapshot.requests && typeof metricsSnapshot.requests === "object"
    ? metricsSnapshot.requests
    : {};
  const requestVolume5m = Number(requests.lastFiveMinutes || 0);
  const errorRate5m = Number(requests.errorRateLastFiveMinutes || 0);
  const avgLatencyMs = Number(requests && requests.duration ? requests.duration.averageMs || 0 : 0);
  const maxLatencyMs = Number(requests && requests.duration ? requests.duration.maxMs || 0 : 0);
  const hasMeaningfulTraffic = requestVolume5m >= Number(config.minRequestVolume5m || 0);

  if (healthSnapshot && healthSnapshot.ok === false) {
    alerts.push(buildAlert({
      id: "backend-health-degraded",
      severity: "critical",
      service,
      summary: "Backend health endpoint reported degraded dependencies.",
      threshold: {
        metric: "health.ok",
        operator: "equals",
        value: true,
        actual: Boolean(healthSnapshot.ok)
      },
      runbookUrl: resolveRunbookUrl(config, "health-degraded"),
      escalationTargets: config.escalationTargets,
      metadata: {
        status: healthSnapshot.status || "degraded"
      },
      detectedAt: now
    }));
  }

  if (hasMeaningfulTraffic && errorRate5m >= Number(config.errorRatePercent5m || 0)) {
    alerts.push(buildAlert({
      id: "backend-http-error-rate-high",
      severity: "high",
      service,
      summary: "HTTP 5xx error rate crossed configured threshold in the last 5 minutes.",
      threshold: {
        metric: "requests.errorRateLastFiveMinutes",
        operator: ">=",
        value: Number(config.errorRatePercent5m),
        actual: Number(errorRate5m.toFixed(2))
      },
      runbookUrl: resolveRunbookUrl(config, "error-rate-high"),
      escalationTargets: config.escalationTargets,
      metadata: {
        requestVolume5m
      },
      detectedAt: now
    }));
  }

  if (hasMeaningfulTraffic && avgLatencyMs >= Number(config.avgLatencyMs5m || 0)) {
    alerts.push(buildAlert({
      id: "backend-http-latency-avg-high",
      severity: "medium",
      service,
      summary: "Average HTTP latency crossed configured threshold in the last 5 minutes.",
      threshold: {
        metric: "requests.duration.averageMs",
        operator: ">=",
        value: Number(config.avgLatencyMs5m),
        actual: Number(avgLatencyMs.toFixed(2))
      },
      runbookUrl: resolveRunbookUrl(config, "latency-high"),
      escalationTargets: config.escalationTargets,
      metadata: {
        requestVolume5m
      },
      detectedAt: now
    }));
  }

  if (hasMeaningfulTraffic && maxLatencyMs >= Number(config.maxLatencyMs5m || 0)) {
    alerts.push(buildAlert({
      id: "backend-http-latency-max-high",
      severity: "medium",
      service,
      summary: "Peak HTTP latency crossed configured threshold in the last 5 minutes.",
      threshold: {
        metric: "requests.duration.maxMs",
        operator: ">=",
        value: Number(config.maxLatencyMs5m),
        actual: Number(maxLatencyMs.toFixed(2))
      },
      runbookUrl: resolveRunbookUrl(config, "latency-high"),
      escalationTargets: config.escalationTargets,
      metadata: {
        requestVolume5m
      },
      detectedAt: now
    }));
  }

  if (backupManifest && typeof backupManifest === "object") {
    const entries = Array.isArray(backupManifest.entries) ? backupManifest.entries : [];
    const timestamps = entries
      .map((entry) => new Date(entry && entry.createdAt ? entry.createdAt : 0).getTime())
      .filter((value) => Number.isFinite(value) && value > 0);
    const evaluatedMs = new Date(now).getTime();
    const nowMs = Number.isFinite(evaluatedMs) ? evaluatedMs : Date.now();
    const maxAgeHours = Number(config.backupMaxAgeHours);
    if (timestamps.length > 0) {
      const newestMs = Math.max(...timestamps);
      const ageHours = (nowMs - newestMs) / (60 * 60 * 1000);
      if (Number.isFinite(maxAgeHours) && ageHours > maxAgeHours) {
        alerts.push(buildAlert({
          id: "backup-stale",
          severity: "high",
          service,
          summary: `Latest datastore backup is older than ${maxAgeHours} hours.`,
          threshold: {
            metric: "backup.latestAgeHours",
            operator: ">",
            value: maxAgeHours,
            actual: Number(ageHours.toFixed(2))
          },
          runbookUrl: resolveRunbookUrl(config, "backup-stale"),
          escalationTargets: config.escalationTargets,
          metadata: {
            latestBackupId: String(entries.find((entry) => new Date(entry && entry.createdAt ? entry.createdAt : 0).getTime() === newestMs)?.id || ""),
            latestBackupCreatedAt: new Date(newestMs).toISOString(),
            backupMaxAgeHours: maxAgeHours
          },
          detectedAt: now
        }));
      }
    } else if (Number.isFinite(maxAgeHours)) {
      alerts.push(buildAlert({
        id: "backup-stale",
        severity: "high",
        service,
        summary: `No datastore backup was found within the last ${maxAgeHours} hours.`,
        threshold: {
          metric: "backup.latestAgeHours",
          operator: ">",
          value: maxAgeHours,
          actual: null
        },
        runbookUrl: resolveRunbookUrl(config, "backup-stale"),
        escalationTargets: config.escalationTargets,
        metadata: {
          backupMaxAgeHours: maxAgeHours,
          entries: 0
        },
        detectedAt: now
      }));
    }
  }

  return {
    evaluatedAt: String(now || new Date().toISOString()),
    service,
    hasAlerts: alerts.length > 0,
    alertCount: alerts.length,
    thresholds: {
      minRequestVolume5m: config.minRequestVolume5m,
      errorRatePercent5m: config.errorRatePercent5m,
      avgLatencyMs5m: config.avgLatencyMs5m,
      maxLatencyMs5m: config.maxLatencyMs5m,
      backupMaxAgeHours: config.backupMaxAgeHours
    },
    alerts
  };
}

module.exports = {
  buildIncidentAlertPayload,
  evaluateAlertRules,
  registerIncidentHooks,
  resolveAlertWebhookTargets,
  resolveAlertPolicyConfig,
  resolveRunbookUrl
};
