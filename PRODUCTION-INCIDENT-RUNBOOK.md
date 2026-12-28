# Production Incident Runbook

Last updated: December 29, 2026 (Phase 133A: ops alerting, delivery drill & dead-letter)

## Escalation Path

1. `primary`: `email:ops-oncall@electromart.in`
2. `secondary`: `slack:#incident-ops`
3. If unresolved within 15 minutes, escalate to engineering owner and business stakeholder.

## Health Degraded

Alert id: `backend-health-degraded`
Related alert id: `backend-monitoring-endpoint-unreachable`

Immediate checks:

1. Call `GET /api/health` and confirm which dependency is degraded.
2. Check datastore status (provider availability and read/write ability).
3. Validate auth dependency (`JWT_SECRET` and startup env validity).
4. Verify scheduler states (reservation expiry and phone-verification automation).

Mitigation:

1. If datastore unavailable, switch traffic to healthy instance and restore datastore service.
2. If auth config invalid, redeploy with corrected secret configuration.
3. If scheduler unhealthy, restart backend after fixing env/config root cause.

## Error Rate High

Alert id: `backend-http-error-rate-high`

Immediate checks:

1. Pull recent structured logs by `event=http_error` and group by `path`.
2. Confirm whether failures are concentrated on one API (`auth`, `orders`, `payments`).
3. Compare `GET /api/metrics` request volume and error rate with deployment timeline.

Mitigation:

1. Roll back latest release if regression is clear.
2. Apply targeted rate limiting if abuse traffic is causing spikes.
3. Disable risky integration toggles (gateway, email/SMS provider) if needed.

## Latency High

Alert ids:

- `backend-http-latency-avg-high`
- `backend-http-latency-max-high`

Immediate checks:

1. Inspect `GET /api/metrics` duration fields and top routes.
2. Check backend process memory growth and GC pressure.
3. Review datastore I/O latency and upstream provider timeout rates.

Mitigation:

1. Temporarily reduce expensive background job load.
2. Increase backend replicas and confirm load balancing.
3. Roll back recent performance-impacting changes if latency persists.

## False-Positive Baseline Notes

Current policy avoids low-traffic noise by requiring minimum request volume in last 5 minutes before rate/latency alerts fire.

- `ALERT_MIN_REQUEST_VOLUME_5M=20`
- `ALERT_ERROR_RATE_PERCENT_5M=5`
- `ALERT_AVG_LATENCY_MS_5M=1200`
- `ALERT_MAX_LATENCY_MS_5M=5000`

Review this baseline weekly after collecting real production metrics.

Latest review evidence:

- Reviewed on April 6, 2026: [docs/ALERT-THRESHOLD-BASELINE-REVIEW-2026-04-06.md](./docs/ALERT-THRESHOLD-BASELINE-REVIEW-2026-04-06.md)
- Review outcome: thresholds unchanged for this cycle

## Weekly Review Ownership

- Baseline threshold review owner: `@chouhantrade1986-glitch`
- Latest completed calibration task: [Issue #34](https://github.com/chouhantrade1986-glitch/Electronic-Store/issues/34)
- Next scheduled review window: Week of April 13, 2026

## Private Metrics Probe Token (Phase 133A)

The alert checker must never call `/api/metrics` anonymously (it stays admin-only and returns `401`). Use either:

1. **Direct internal snapshot (default):** `runAlertPolicyCheck` imports the in-process `getMetricsSnapshot()` helper and reports `source.metricsProbe: "internal"` — no HTTP call and no token needed.
2. **Scoped remote probe:** set `ALERT_METRICS_PROBE_MODE=remote` and configure `ALERT_INTERNAL_SERVICE_TOKEN` on the backend. The checker sends the token in the `x-em-internal-token` header; the token is compared in constant time and must stay a **private-token** secret (never embed it in client bundles, logs or URLs). Anonymous requests remain `401`, customer sessions `403`, admin JWTs `200`.

## Alert Delivery Drill & Dead-Letter Queue

- **Alert Delivery Drill:** run `node backend/src/jobs/runAlertPolicyCheck.js --drill` (or import `runAlertDeliveryDrill`). The drill sends a redacted synthetic `alert-delivery-drill` payload through every configured Slack/Discord/generic webhook and SMTP email recipient, exercising retry/backoff and redaction without touching production data. Confirm `ok: true` and `failedCount: 0`.
- **Outbound adapters:** Slack (`ALERT_SLACK_WEBHOOK_URL`), Discord (`ALERT_DISCORD_WEBHOOK_URL`), generic webhook (`ALERT_WEBHOOK_URL`/`ALERT_WEBHOOK_URLS`) and SMTP email (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_EMAIL`, `ALERT_EMAIL_RECIPIENTS`). All outbound payloads are recursively redacted (tokens, passwords, API keys, Bearer headers, query secrets).
- **Dead-Letter:** after `ALERT_DELIVERY_MAX_ATTEMPTS` failures (exponential backoff from `ALERT_DELIVERY_RETRY_BASE_MS`), the redacted alert record is appended to `ALERT_DEAD_LETTER_FILE` (JSON array). Inspect with `readAlertDeadLetters`, replay manually after the target recovers, and prune only after confirmed delivery.
- Run the scheduled checker with `--fail-on-alert` and `--deliver` so alert conditions page the on-call targets and exit non-zero for monitoring.

## Payment Failure (`payment-failure-detected`)

Alert id: `payment-failure-detected`

Immediate checks:

1. Inspect recent `payments` records with `status: "failed"` and correlate `orderId` / `paymentId` with `paymentWebhookEvents`.
2. Confirm Razorpay credentials (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`) are live/valid and the canary kill switch is not blocking traffic unexpectedly.
3. Verify order cancellation and inventory release completed for failed captures.

Mitigation: pause online payments via `PAYMENT_CANARY_KILL_SWITCH=true` if capture is failing broadly, restore provider credentials or roll back the release, then reconcile affected orders.

## Payment Webhook Failure (`payment-webhook-failure-detected`)

Alert id: `payment-webhook-failure-detected`

Immediate checks:

1. Inspect `paymentWebhookEvents` for `failed`/`pending`/`processing` entries and recent webhook HTTP statuses.
2. Verify `RAZORPAY_WEBHOOK_SECRET` matches the gateway dashboard and raw-body capture is intact.
3. Check retry backlog and replay protection; do not delete failed events blindly.

Mitigation: fix signature/secret or route regression, replay the provider webhooks, verify orders reach `paid`, and keep failed events until delivered.

## Payment Reconciliation Mismatch (`payment-reconciliation-mismatch`)

Alert id: `payment-reconciliation-mismatch`

Immediate checks:

1. Run the Phase 131 admin-2FA reconciliation endpoint `GET /api/admin/payments/reconciliation?date=YYYY-MM-DD&format=json` and review mismatches (order paid without capture, capture without order, refund drift).
2. Compare webhook events, payment records and order totals for the affected date.
3. Check `payment_reconciliation_mismatch_alert` entries in `adminAuditTrail`.

Mitigation: correct record drift through the documented payment/refund workflows, not direct datastore edits; escalate suspected fraud or gateway settlement gaps.

## Payment Dispute Open (`payment-dispute-open`)

Alert id: `payment-dispute-open`

Immediate checks:

1. Review open disputes in `GET /api/admin/payments/disputes` (admin 2FA required) and `payment.dispute.*` webhook events.
2. Gather order, delivery, refund and customer-communication evidence before the gateway deadline.
3. Confirm failed refunds are acknowledged and resolved through `POST /api/admin/payments/refund-failures/:paymentId/acknowledge`.

Mitigation: submit evidence in the gateway dashboard, resolve via `PATCH /api/admin/payments/disputes/:paymentId/resolve`, and record audit outcome.

## Backup Stale (`backup-stale`)

Alert id: `backup-stale`

Immediate checks:

1. Verify the backup scheduler/cron and `BACKUP_ROOT_DIR` manifest freshness (`backup-manifest.json`).
2. Confirm offsite upload credentials (`BACKUP_OFFSITE_*`) and disk space.
3. Confirm the latest backup is encrypted, checksum-verified and within `ALERT_BACKUP_MAX_AGE_HOURS=26`.

Mitigation: run `npm --prefix backend run job:backup`, confirm offsite copy, and investigate why the scheduled job did not run.

## Restore Drill Failed (`restore-drill-failed`)

Alert id: `restore-drill-failed`

Immediate checks:

1. Review the latest restore drill output (checksum, decrypt, integrity, smoke parity) from `npm --prefix backend run job:restore:drill -- --from-offsite`.
2. Validate backup artifact availability, access keys, encryption key (`PII_ENCRYPTION_KEY`) and target scratch storage.

Mitigation: re-run the restore drill against a fresh artifact; if tampering/corruption is detected, quarantine the artifact, fix backup encryption/upload, and re-test before relying on backups.

## SQLite Integrity Failed (`sqlite-integrity-failed`)

Alert id: `sqlite-integrity-failed`

Immediate checks:

1. Run `PRAGMA integrity_check` / `checkSqliteIntegrity` on the persistent SQLite database (`SQLITE_DB_PATH`).
2. Check disk health, free space and recent abrupt restarts.
3. Confirm no manual file copy or restore overlapped active WAL files.

Mitigation: put the app in maintenance, preserve a copy of the corrupted database/WAL, restore from the latest verified backup and run strict normalization/readiness checks before reopening traffic.

## SQLite WAL Failed (`sqlite-wal-failed`)

Alert id: `sqlite-wal-failed`

Immediate checks:

1. Inspect `PRAGMA journal_mode`, WAL file growth, `PRAGMA wal_checkpoint(PASSIVE)`, busy errors and process permissions on `/var/data`.
2. Check for long-running readers or a full disk preventing checkpoints.

Mitigation: restore disk headroom, stop/restart the backend cleanly (graceful shutdown checkpoints WAL), or restore from backup if WAL corruption is confirmed.

## Disk Usage High (`disk-usage-high`)

Alert id: `disk-usage-high`

Immediate checks:

1. Identify growth in datastore, logs, backups, telemetry exports or temp files on the host/volume.
2. Confirm backup retention/pruning is running and alert dead-letter files are bounded.

Mitigation: prune expired backups via the retention tooling, rotate logs, expand the persistent volume if needed, and re-run readiness checks.

## Backend Readiness Failed (`backend-readiness-failed`)

Alert id: `backend-readiness-failed`

Immediate checks:

1. Call `GET /api/health/ready` and inspect `checks.datastore` / `datastore_unreadable` status.
2. Verify `DB_PROVIDER`, SQLite path/permissions, strict normalization status and env policy validity.
3. Check recent deploys and process restarts.

Mitigation: roll back the latest release or fix datastore/env configuration, confirm readiness returns `200` with `status: "ready"`, then re-enable traffic.

## Backend HTTP 5xx / Error Rate High (`backend-http-error-rate-high`)

Alert id: `backend-http-error-rate-high`

Immediate checks:

1. Query structured logs (`event=http_error`) grouped by route and request id.
2. Confirm whether `/api/metrics` is reachable through the internal probe (never expose it publicly; use the private internal token or direct call).
3. Correlate with recent deploy, dependency outage or datastore failure.

Mitigation: roll back the regressing release, apply targeted rate limits for abuse, or restore upstream dependency availability; confirm 5xx rate drops below threshold.

## Alert Delivery Runbook Anchors

All alert payloads link to the matching anchor in this runbook:

- `#health-degraded` — `backend-health-degraded` / `backend-monitoring-endpoint-unreachable`
- `#error-rate-high` — `backend-http-error-rate-high`
- `#latency-high` — `backend-http-latency-avg-high` / `backend-http-latency-max-high`
- `#backup-stale` — `backup-stale`
- `#payment-failure-detected` — `payment-failure-detected`
- `#payment-webhook-failure-detected` — `payment-webhook-failure-detected`
- `#payment-reconciliation-mismatch` — `payment-reconciliation-mismatch`
- `#payment-dispute-open` — `payment-dispute-open`
- `#restore-drill-failed` — `restore-drill-failed`
- `#sqlite-integrity-failed` — `sqlite-integrity-failed`
- `#sqlite-wal-failed` — `sqlite-wal-failed`
- `#disk-usage-high` — `disk-usage-high`
- `#backend-readiness-failed` — `backend-readiness-failed`
- `#alert-delivery-drill` — `alert-delivery-drill` (verify routing with a drill; inspect dead-letter queue on failure)
