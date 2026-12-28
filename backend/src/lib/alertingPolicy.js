"use strict";

const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");

const SENSITIVE_KEY_PATTERN = /(password|passwd|secret|token|authorization|api[-_]?key|private[-_]?key|otp|codehash|passwordhash|salt|cvv|cardnumber|signature|cookie|sessionid)/i;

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
    paymentFailureThreshold: toPositiveNumber(env.ALERT_PAYMENT_FAILURE_THRESHOLD, 0, 0),
    webhookFailureThreshold: toPositiveNumber(env.ALERT_WEBHOOK_FAILURE_THRESHOLD, 0, 0),
    reconciliationMismatchThreshold: toPositiveNumber(env.ALERT_RECONCILIATION_MISMATCH_THRESHOLD, 0, 0),
    disputesOpenThreshold: toPositiveNumber(env.ALERT_DISPUTES_OPEN_THRESHOLD, 0, 0),
    diskUsagePercentThreshold: toPositiveNumber(env.ALERT_DISK_USAGE_PERCENT_THRESHOLD, 85, 1),
    restoreDrillMaxAgeHours: toPositiveNumber(env.ALERT_RESTORE_DRILL_MAX_AGE_HOURS, 168, 1),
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
    env && env.ALERT_SLACK_WEBHOOK_URL,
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

function classifyWebhookChannel(url) {
  try {
    const parsed = new URL(String(url || ""));
    const host = parsed.hostname.toLowerCase();
    if (host === "hooks.slack.com" || host.endsWith(".slack.com")) {
      return "slack";
    }
    if (host === "discord.com" || host.endsWith(".discord.com") || host === "discordapp.com" || host.endsWith(".discordapp.com")) {
      return "discord";
    }
  } catch (_error) {
    // fall through to generic webhook classification
  }
  return "webhook";
}

function redactUrlForDisplay(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ""));
    return `${parsed.origin}/[REDACTED]`;
  } catch (_error) {
    return "[REDACTED_WEBHOOK_URL]";
  }
}

function redactStringValue(value) {
  let text = String(value === undefined || value === null ? "" : value);
  text = text.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]");
  text = text.replace(/((?:token|password|passwd|secret|api[_-]?key|signature|key)\s*[=:]\s*)([^\s&,;"']+)/gi, "$1[REDACTED]");
  text = text.replace(/([?&](?:token|key|secret|signature|password|api_key|apikey)=)([^&\s#]+)/gi, "$1[REDACTED]");
  text = text.replace(/\b(?:sk|pk|rzp|whsec)_(?:live|test)_[A-Za-z0-9]+\b/gi, "[REDACTED]");
  return text;
}

function redactValue(value, key = "") {
  if (key && SENSITIVE_KEY_PATTERN.test(String(key))) {
    return "[REDACTED]";
  }
  if (typeof value === "string") {
    return redactStringValue(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, ""));
  }
  if (value && typeof value === "object") {
    if (value instanceof Date) {
      return value.toISOString();
    }
    const output = {};
    Object.entries(value).forEach(([entryKey, entryValue]) => {
      output[entryKey] = redactValue(entryValue, entryKey);
    });
    return output;
  }
  return value;
}

function redactAlertPayload(payload) {
  return redactValue(payload && typeof payload === "object" ? payload : { message: String(payload || "") }, "");
}

function isValidRecipientEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

function resolveAlertDeliveryConfig(env = process.env) {
  const sourceEnv = env && typeof env === "object" ? env : {};
  const webhookTargets = resolveAlertWebhookTargets(sourceEnv).map((url) => ({
    url,
    channel: classifyWebhookChannel(url)
  }));
  const recipients = [
    ...toCsvList(sourceEnv.ALERT_EMAIL_RECIPIENTS || sourceEnv.ALERT_EMAIL_TO || ""),
    ...toCsvList(sourceEnv.ALERT_ESCALATION_TARGETS || "")
      .filter((target) => target.toLowerCase().startsWith("email:"))
      .map((target) => target.slice("email:".length).trim())
  ].filter((address) => isValidRecipientEmail(address));
  const emailRecipients = [...new Set(recipients)];
  const smtpHost = String(sourceEnv.SMTP_HOST || "").trim();
  const smtpFrom = String(sourceEnv.SMTP_FROM_EMAIL || sourceEnv.SMTP_FROM || sourceEnv.ALERT_EMAIL_FROM || "").trim();
  const smtpPort = toNumber(sourceEnv.SMTP_PORT, 587);
  const smtpSecureRaw = String(sourceEnv.SMTP_SECURE || "").trim().toLowerCase();
  return {
    webhookTargets,
    emailRecipients,
    smtp: {
      configured: Boolean(smtpHost && smtpFrom),
      host: smtpHost,
      port: smtpPort,
      secure: ["1", "true", "yes", "on"].includes(smtpSecureRaw),
      user: String(sourceEnv.SMTP_USER || "").trim(),
      pass: String(sourceEnv.SMTP_PASS || ""),
      from: smtpFrom
    },
    deadLetterFile: String(sourceEnv.ALERT_DEAD_LETTER_FILE || "").trim(),
    maxAttempts: Math.max(1, Math.min(10, Math.floor(toPositiveNumber(sourceEnv.ALERT_DELIVERY_MAX_ATTEMPTS, 3, 1)))),
    retryBaseMs: toPositiveNumber(sourceEnv.ALERT_DELIVERY_RETRY_BASE_MS, 250, 0),
    timeoutMs: toPositiveNumber(sourceEnv.ALERT_DELIVERY_TIMEOUT_MS, 8000, 500)
  };
}

function formatAlertText(payload) {
  const safe = redactAlertPayload(payload);
  const lines = [
    `[ElectroMart Alert] ${safe.id || "alert-unknown"} (${safe.severity || "high"})`,
    String(safe.summary || safe.message || "Alert triggered"),
    safe.detectedAt ? `Detected: ${safe.detectedAt}` : "",
    safe.runbookUrl ? `Runbook: ${safe.runbookUrl}` : ""
  ].filter(Boolean);
  return lines.join("\n");
}

function buildWebhookBody(channel, payload) {
  const safe = redactAlertPayload(payload);
  const summary = String(safe.summary || safe.message || "ElectroMart alert").slice(0, 1800);
  if (channel === "slack") {
    return {
      text: `[ElectroMart Alert] ${safe.id || "alert-unknown"} (${safe.severity || "high"}): ${summary}`,
      attachments: [
        {
          color: safe.severity === "critical" ? "#b91c1c" : "#d97706",
          fields: [
            { title: "Alert", value: String(safe.id || "") },
            { title: "Service", value: String(safe.service || "electromart-backend") },
            { title: "Runbook", value: String(safe.runbookUrl || "") }
          ]
        }
      ]
    };
  }
  if (channel === "discord") {
    return {
      content: `[ElectroMart Alert] ${safe.id || "alert-unknown"} (${safe.severity || "high"}): ${summary}`.slice(0, 1900),
      embeds: [
        {
          title: String(safe.id || "alert"),
          description: summary,
          url: safe.runbookUrl ? String(safe.runbookUrl) : undefined
        }
      ]
    };
  }
  return safe;
}

function escapeHtmlText(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendAlertWebhook(target, payload, options = {}) {
  const fetchImpl = options.fetchImpl || global.fetch;
  if (typeof fetchImpl !== "function") {
    throw new Error("Fetch implementation unavailable for alert webhook delivery.");
  }
  const body = buildWebhookBody(target.channel, payload);
  const requestInit = {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "ElectroMart-Alerting/1.0"
    },
    body: JSON.stringify(body)
  };
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" && options.timeoutMs > 0) {
    requestInit.signal = AbortSignal.timeout(options.timeoutMs);
  }
  const response = await fetchImpl(target.url, requestInit);
  if (!response || response.ok !== true) {
    const status = response && Number(response.status) ? Number(response.status) : 0;
    throw new Error(`Alert webhook responded with status ${status || "unknown"}.`);
  }
  return { status: Number(response.status || 200) };
}

function createSmtpTransport(smtpConfig) {
  if (!smtpConfig || !smtpConfig.configured) {
    return null;
  }
  // Lazy require so simulated/local modes never initialize SMTP.
  const nodemailer = require("nodemailer");
  const transportOptions = {
    host: smtpConfig.host,
    port: smtpConfig.port,
    secure: Boolean(smtpConfig.secure)
  };
  if (smtpConfig.user && smtpConfig.pass) {
    transportOptions.auth = { user: smtpConfig.user, pass: smtpConfig.pass };
  }
  return nodemailer.createTransport(transportOptions);
}

async function sendAlertEmail(address, payload, options = {}) {
  const safe = redactAlertPayload(payload);
  const transport = options.smtpTransport || createSmtpTransport(options.smtp);
  if (!transport || typeof transport.sendMail !== "function") {
    throw new Error("SMTP alert delivery is not configured.");
  }
  const subject = `[ElectroMart Alert][${safe.severity || "high"}] ${safe.id || "alert-unknown"}`;
  const text = `${formatAlertText(safe)}\n\n${JSON.stringify(safe, null, 2)}`;
  const html = `<div style="font-family:Arial,sans-serif;line-height:1.5">`
    + `<h2 style="margin:0 0 8px">ElectroMart Alert: ${escapeHtmlText(safe.id || "alert")}</h2>`
    + `<p style="margin:0 0 8px">${escapeHtmlText(safe.summary || safe.message || "")}</p>`
    + `<p style="margin:0 0 8px">Severity: ${escapeHtmlText(safe.severity || "high")}</p>`
    + `<p style="margin:0"><a href="${escapeHtmlText(safe.runbookUrl || "")}">Open incident runbook</a></p>`
    + `</div>`;
  const result = await transport.sendMail({
    from: (options.smtp && options.smtp.from) || "ElectroMart Alerts <alerts@electromart.in>",
    to: address,
    subject,
    text,
    html
  });
  return { messageId: result && result.messageId ? String(result.messageId) : "" };
}

function readAlertDeadLetters(options = {}) {
  const targetPath = typeof options === "string"
    ? options
    : String((options && options.deadLetterFile) || process.env.ALERT_DEAD_LETTER_FILE || "").trim();
  if (!targetPath) {
    return [];
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(targetPath, "utf8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch (_error) {
    return [];
  }
}

function appendAlertDeadLetter(options, record) {
  const targetPath = String(options && options.deadLetterFile ? options.deadLetterFile : "").trim();
  if (!targetPath) {
    return;
  }
  try {
    const existing = readAlertDeadLetters({ deadLetterFile: targetPath });
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.writeFileSync(targetPath, `${JSON.stringify([...existing, record], null, 2)}\n`, "utf8");
  } catch (_error) {
    // Best effort: dead-letter write failures must never throw from alerting.
  }
}

async function deliverAlertPayload(payload, options = {}) {
  const env = options.env && typeof options.env === "object" ? options.env : process.env;
  const config = resolveAlertDeliveryConfig(env);
  const suppliedTargets = Array.isArray(options.webhookTargets) ? options.webhookTargets : null;
  const webhookTargets = suppliedTargets
    ? suppliedTargets
      .map((target) => {
        if (typeof target === "string") {
          return { url: target, channel: classifyWebhookChannel(target) };
        }
        if (target && typeof target === "object" && target.url) {
          return {
            url: String(target.url),
            channel: String(target.channel || classifyWebhookChannel(target.url)).toLowerCase()
          };
        }
        return null;
      })
      .filter(Boolean)
    : config.webhookTargets;
  const emailRecipients = Array.isArray(options.emailRecipients)
    ? options.emailRecipients.map((item) => String(item || "").trim()).filter(Boolean)
    : config.emailRecipients;
  const smtp = options.smtp && typeof options.smtp === "object" ? options.smtp : config.smtp;
  const smtpTransport = options.smtpTransport || null;
  const maxAttempts = Math.max(1, Math.min(10, Math.floor(toPositiveNumber(options.maxAttempts, config.maxAttempts, 1))));
  const retryBaseMs = toPositiveNumber(options.retryBaseMs, config.retryBaseMs, 0);
  const timeoutMs = toPositiveNumber(options.timeoutMs, config.timeoutMs, 500);
  const deadLetterFile = String(options.deadLetterFile || config.deadLetterFile || "").trim();
  const sleep = typeof options.sleep === "function"
    ? options.sleep
    : (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const nowIso = String(options.now || new Date().toISOString());
  const safePayload = redactAlertPayload(payload);

  const targets = [
    ...webhookTargets.map((target) => ({ kind: "webhook", channel: target.channel, url: target.url })),
    ...emailRecipients.map((address) => ({ kind: "email", channel: "email", address }))
  ];

  if (targets.length === 0) {
    return {
      ok: false,
      deliveredCount: 0,
      failedCount: 0,
      totalTargets: 0,
      results: [],
      deadLetters: [],
      message: "No alert delivery targets are configured."
    };
  }

  const results = [];
  const deadLetters = [];
  for (const target of targets) {
    let delivered = false;
    let lastError = "";
    let attempts = 0;
    let responseStatus = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      attempts = attempt;
      try {
        if (target.kind === "webhook") {
          const response = await sendAlertWebhook(target, safePayload, {
            fetchImpl: options.fetchImpl,
            timeoutMs
          });
          responseStatus = response.status;
        } else {
          await sendAlertEmail(target.address, safePayload, {
            smtp,
            smtpTransport
          });
        }
        delivered = true;
        lastError = "";
        break;
      } catch (error) {
        lastError = error && error.message ? error.message : String(error);
        if (attempt < maxAttempts) {
          await sleep(retryBaseMs * Math.pow(2, attempt - 1));
        }
      }
    }
    if (delivered) {
      results.push({
        channel: target.channel,
        target: target.kind === "webhook" ? redactUrlForDisplay(target.url) : target.address,
        ok: true,
        attempts,
        status: responseStatus
      });
    } else {
      const deadLetter = {
        id: randomUUID(),
        alertId: safePayload.id || "alert-unknown",
        channel: target.channel,
        target: target.kind === "webhook" ? redactUrlForDisplay(target.url) : target.address,
        attempts,
        error: lastError || "Delivery failed",
        failedAt: nowIso,
        payload: safePayload
      };
      deadLetters.push(deadLetter);
      appendAlertDeadLetter({ deadLetterFile }, deadLetter);
      results.push({
        channel: target.channel,
        target: deadLetter.target,
        ok: false,
        attempts,
        error: deadLetter.error
      });
    }
  }

  const deliveredCount = results.filter((item) => item.ok).length;
  const failedCount = results.length - deliveredCount;
  return {
    ok: failedCount === 0 && deliveredCount > 0,
    deliveredCount,
    failedCount,
    totalTargets: targets.length,
    results,
    deadLetters
  };
}

async function runAlertDeliveryDrill(options = {}) {
  const env = options.env && typeof options.env === "object" ? options.env : process.env;
  const config = resolveAlertPolicyConfig(env);
  const nowIso = String(options.now || new Date().toISOString());
  const payload = {
    id: "alert-delivery-drill",
    severity: "info",
    service: "electromart-backend",
    summary: "Phase 133A alert delivery drill: verify routing, retries, redaction and escalation.",
    detectedAt: nowIso,
    runbookUrl: resolveRunbookUrl(config, "alert-delivery-drill"),
    threshold: {
      metric: "alerting.deliveryDrill",
      operator: "equals",
      value: true,
      actual: true
    },
    escalationTargets: config.escalationTargets,
    metadata: {
      drill: true
    }
  };
  const result = await deliverAlertPayload(payload, options);
  return {
    ...result,
    drill: true,
    drillAt: nowIso,
    payload: redactAlertPayload(payload)
  };
}

function evaluateAlertRules({
  healthSnapshot = {},
  metricsSnapshot = {},
  backupManifest = null,
  operationsSnapshot = null,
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

  if (operationsSnapshot && typeof operationsSnapshot === "object") {
    const ops = operationsSnapshot;
    const pushOperationsAlert = (definition) => {
      alerts.push(buildAlert({
        severity: definition.severity || "high",
        service,
        summary: definition.summary,
        threshold: definition.threshold,
        runbookUrl: resolveRunbookUrl(config, definition.anchor || definition.id),
        escalationTargets: config.escalationTargets,
        metadata: definition.metadata || {},
        detectedAt: now,
        id: definition.id
      }));
    };

    const paymentFailures = Number(ops.paymentFailures !== undefined ? ops.paymentFailures : (ops.paymentFailureCount || 0));
    const paymentFailureThreshold = Number(config.paymentFailureThreshold || 0);
    if (Number.isFinite(paymentFailures) && paymentFailures > paymentFailureThreshold) {
      pushOperationsAlert({
        id: "payment-failure-detected",
        severity: "critical",
        summary: "Payment failures were detected in the latest operations snapshot.",
        threshold: {
          metric: "operations.paymentFailures",
          operator: ">",
          value: paymentFailureThreshold,
          actual: paymentFailures
        },
        metadata: { paymentFailures }
      });
    }

    const webhookFailures = Number(ops.webhookFailures !== undefined ? ops.webhookFailures : (ops.webhookFailureCount || 0));
    const webhookFailureThreshold = Number(config.webhookFailureThreshold || 0);
    if (Number.isFinite(webhookFailures) && webhookFailures > webhookFailureThreshold) {
      pushOperationsAlert({
        id: "payment-webhook-failure-detected",
        severity: "high",
        summary: "Payment webhook processing failures exceeded the configured threshold.",
        threshold: {
          metric: "operations.webhookFailures",
          operator: ">",
          value: webhookFailureThreshold,
          actual: webhookFailures
        },
        metadata: { webhookFailures }
      });
    }

    const reconciliationMismatches = Number(
      ops.reconciliationMismatches !== undefined ? ops.reconciliationMismatches : (ops.reconciliationMismatchCount || 0)
    );
    const reconciliationThreshold = Number(config.reconciliationMismatchThreshold || 0);
    if (Number.isFinite(reconciliationMismatches) && reconciliationMismatches > reconciliationThreshold) {
      pushOperationsAlert({
        id: "payment-reconciliation-mismatch",
        severity: "critical",
        summary: "Order versus captured-payment reconciliation reported mismatches.",
        threshold: {
          metric: "operations.reconciliationMismatches",
          operator: ">",
          value: reconciliationThreshold,
          actual: reconciliationMismatches
        },
        metadata: { reconciliationMismatches }
      });
    }

    const disputesOpen = Number(ops.disputesOpen !== undefined ? ops.disputesOpen : (ops.openDisputes || 0));
    const disputesThreshold = Number(config.disputesOpenThreshold || 0);
    if (Number.isFinite(disputesOpen) && disputesOpen > disputesThreshold) {
      pushOperationsAlert({
        id: "payment-dispute-open",
        severity: "high",
        summary: "One or more payment disputes are open and require Seller Central review.",
        threshold: {
          metric: "operations.disputesOpen",
          operator: ">",
          value: disputesThreshold,
          actual: disputesOpen
        },
        metadata: { disputesOpen }
      });
    }

    const restoreDrill = ops.restoreDrill;
    const restoreStatus = restoreDrill && typeof restoreDrill === "object"
      ? String(restoreDrill.status || (restoreDrill.ok === true ? "passed" : "failed")).toLowerCase()
      : String(restoreDrill || "").toLowerCase();
    const restoreFailed = restoreDrill === false
      || ["failed", "failure", "error"].includes(restoreStatus)
      || (restoreDrill && typeof restoreDrill === "object" && restoreDrill.ok === false);
    if (restoreFailed) {
      pushOperationsAlert({
        id: "restore-drill-failed",
        severity: "critical",
        summary: "The scheduled datastore restore drill did not complete successfully.",
        threshold: {
          metric: "operations.restoreDrill.ok",
          operator: "equals",
          value: true,
          actual: false
        },
        metadata: {
          status: restoreStatus || "failed",
          lastRunAt: restoreDrill && restoreDrill.lastRunAt ? String(restoreDrill.lastRunAt) : null
        }
      });
    }

    const sqlite = ops.sqlite && typeof ops.sqlite === "object" ? ops.sqlite : null;
    if (sqlite) {
      const integrityStatus = String(sqlite.integrity || sqlite.integrityCheck || "").toLowerCase();
      const integrityFailed = sqlite.integrityOk === false
        || sqlite.integrityCheckOk === false
        || sqlite.healthy === false
        || sqlite.ok === false
        || ["failed", "corrupt", "error"].includes(integrityStatus);
      if (integrityFailed) {
        pushOperationsAlert({
          id: "sqlite-integrity-failed",
          severity: "critical",
          summary: "SQLite integrity check reported a problem with the persistent datastore.",
          threshold: {
            metric: "operations.sqlite.integrityOk",
            operator: "equals",
            value: true,
            actual: false
          },
          metadata: {
            integrity: integrityStatus || "failed"
          }
        });
      }
      const walStatus = String(sqlite.wal || sqlite.walCheckpoint || sqlite.journalMode || "").toLowerCase();
      const walFailed = sqlite.walOk === false
        || sqlite.walCheckpointOk === false
        || sqlite.walHealthy === false
        || ["failed", "error"].includes(walStatus);
      if (walFailed) {
        pushOperationsAlert({
          id: "sqlite-wal-failed",
          severity: "high",
          summary: "SQLite WAL checkpoint or WAL health reported a failure.",
          threshold: {
            metric: "operations.sqlite.walOk",
            operator: "equals",
            value: true,
            actual: false
          },
          metadata: {
            wal: walStatus || "failed"
          }
        });
      }
    }

    const disk = ops.disk && typeof ops.disk === "object" ? ops.disk : {};
    const diskUsageRaw = disk.usagePercent !== undefined
      ? disk.usagePercent
      : (ops.diskUsagePercent !== undefined ? ops.diskUsagePercent : NaN);
    const diskUsagePercent = Number(diskUsageRaw);
    const diskThreshold = Number(config.diskUsagePercentThreshold || 85);
    if (Number.isFinite(diskUsagePercent) && diskUsagePercent >= diskThreshold) {
      pushOperationsAlert({
        id: "disk-usage-high",
        severity: "high",
        summary: `Disk usage crossed the ${diskThreshold}% threshold.`,
        threshold: {
          metric: "operations.disk.usagePercent",
          operator: ">=",
          value: diskThreshold,
          actual: Number(diskUsagePercent.toFixed(2))
        },
        metadata: {
          usagePercent: Number(diskUsagePercent.toFixed(2)),
          path: disk.path ? String(disk.path) : undefined
        }
      });
    }

    const readiness = ops.readiness;
    const readinessStatus = readiness && typeof readiness === "object"
      ? String(readiness.status || (readiness.ok === true ? "ready" : "not_ready")).toLowerCase()
      : String(readiness || "").toLowerCase();
    const readinessFailed = readiness === false
      || ["not_ready", "failed", "unhealthy", "degraded"].includes(readinessStatus)
      || (readiness && typeof readiness === "object" && (readiness.ok === false || readiness.ready === false));
    if (readinessFailed) {
      pushOperationsAlert({
        id: "backend-readiness-failed",
        severity: "critical",
        summary: "/api/health/ready reported that the backend is not ready to serve traffic.",
        threshold: {
          metric: "operations.readiness.ok",
          operator: "equals",
          value: true,
          actual: false
        },
        metadata: {
          status: readinessStatus || "not_ready"
        }
      });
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
      backupMaxAgeHours: config.backupMaxAgeHours,
      paymentFailureThreshold: config.paymentFailureThreshold,
      webhookFailureThreshold: config.webhookFailureThreshold,
      reconciliationMismatchThreshold: config.reconciliationMismatchThreshold,
      disputesOpenThreshold: config.disputesOpenThreshold,
      diskUsagePercentThreshold: config.diskUsagePercentThreshold,
      restoreDrillMaxAgeHours: config.restoreDrillMaxAgeHours
    },
    alerts
  };
}

module.exports = {
  buildIncidentAlertPayload,
  deliverAlertPayload,
  evaluateAlertRules,
  readAlertDeadLetters,
  redactAlertPayload,
  registerIncidentHooks,
  resolveAlertDeliveryConfig,
  resolveAlertWebhookTargets,
  resolveAlertPolicyConfig,
  resolveRunbookUrl,
  runAlertDeliveryDrill
};
