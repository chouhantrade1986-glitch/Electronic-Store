# ElectroMart DPDP Act 2023 & GDPR Compliance Runbook (Phase 133A)

Last updated: 2026-12-29
Owner: Engineering, Security and Legal
Status: Phase 133A controls implemented; legal review remains required before production publication

## Purpose and Scope

This runbook documents ElectroMart's baseline controls for the **Digital Personal Data Protection Act, 2023 (DPDP Act 2023)** and the **EU General Data Protection Regulation (GDPR)**. It covers the authenticated privacy APIs, consent ledger, grievance SLA workflow, statutory retention rules, retention purge job, processor DPA checklist and breach notification workflow. It is an engineering control document, not legal advice.

## Consent Version and Audit Ledger

- Current consent version: **`dpdp-gdpr-2026.1`**.
- `GET /api/privacy/consent` returns the current consent, `consentVersion` and the authenticated customer's append-only consent history.
- `POST /api/privacy/consent` records `{ essential: true, analytics, marketing }` with `source` and computes `granted`, `withdrawn` or `updated` actions. Every write appends to `privacyAuditLog` (`privacy_audit_log`).
- The browser consent key `electromart_privacy_consent_v1` remains compatible with the local-only privacy page fallback; the server ledger is authoritative for account data.
- Essential processing (authentication, order fulfilment, payment, GST invoicing, fraud prevention and security) does not depend on optional analytics or marketing consent. Optional analytics/marketing flags default to false.

## Data Subject Rights

### Right of access / portability

- `GET /api/privacy/export` requires a valid Bearer session token (`401` when unauthenticated).
- It is strictly self-service: any foreign `userId` / `user_id` query claim is rejected with `403 FORBIDDEN_RESOURCE_ACCESS`.
- Response is `Cache-Control: no-store` and contains `profile`, `orders`, `consents`, `grievances` and `retention` metadata (`statutoryRetentionYears: 8`).
- Secrets, password hashes/salts, TOTP secrets, backup codes, session fields and other users' records are removed by recursive redaction before export.
- Every export appends `privacy_export` to `privacyAuditLog`.

### Right to erasure

- `POST /api/privacy/delete/otp` sends a single-use 6-digit OTP (`purpose: "privacy-delete"`) to the authenticated account's verified email/SMS/WhatsApp destination. Cooldown, TTL, attempt limits and lockout follow the shared `otpSecurity` service; the plaintext OTP is only returned in `simulated` provider mode.
- `POST /api/privacy/delete` requires `{ challengeId, otp, confirm: true }`. A wrong OTP returns `400`, increments attempts and does not alter the account. Foreign challenge ownership returns `403 FORBIDDEN_RESOURCE_ACCESS`.
- On success the account is anonymized (`name: "Deleted Customer"`, masked deleted email alias, cleared mobile/address/password/social/security fields), consent is withdrawn and `sessionVersion` is incremented so all prior tokens are immediately revoked.
- Statutory financial and GST records are preserved in anonymized form for **8-year** retention (`statutoryRetentionYears: 8`, `retentionClass: "statutory-financial"`, `retentionUntil` set from order creation). Order totals, tax, invoice number, payment id and line items remain intact; customer name, email, mobile and addresses are redacted. No user-owned order belonging to another customer is touched.
- Every completed deletion appends `privacy_delete_completed` to `privacyAuditLog` with retained order counts and statutory basis.

### Grievance and SLA workflow

- `POST /api/privacy/grievance` creates a `GRV-...` ticket with `open` status, category, subject, description and SLA timestamps. Customers are acknowledged within **48 hours** and ElectroMart targets resolution within **15 days**.
- `GET /api/privacy/grievance` lists only the authenticated customer's tickets with computed SLA `acknowledgmentBreached` / `resolutionBreached` flags.
- `GET /api/privacy/grievance/:id` enforces ownership and returns `403 FORBIDDEN_RESOURCE_ACCESS` for another customer's ticket.
- `GET /api/privacy/admin/grievances` and `PATCH /api/privacy/admin/grievances/:id` are admin-only (customer `403`), expose SLA breach summaries and append timeline/audit entries on status updates (`acknowledged`, `in_progress`, `escalated`, `resolved`, `closed`, `rejected`).

### Retention Purge

- `backend/src/lib/privacyRetention.js` implements `runPrivacyRetentionPurge(db, options)`. It defaults to **dry-run** (`apply: false`) and only mutates the snapshot when `apply: true`.
- Purged collections and windows:
  - expired/terminal OTP challenges (`authOtpChallenges`, `orderOtpChallenges`) after 30 days;
  - terminal `paymentWebhookEvents` after 90 days using the shared retry-safe `prunePaymentWebhookEvents` helper (retryable events preserved);
  - stale back-in-stock requests/notifications after 180 days (active/pending records preserved);
  - stale `telemetryEvents`, `perfVitals`, `webVitalsEvents`, `errorBoundaryReports`, `analyticsEvents` after 30 days.
- Scheduled execution uses `privacyRetentionScheduler.js` (`PRIVACY_RETENTION_SCHEDULER_ENABLED`, `PRIVACY_RETENTION_INTERVAL_MINUTES`, `PRIVACY_RETENTION_RUN_ON_START`, `PRIVACY_RETENTION_APPLY`), starts/stops with the server and uses the shared write lock.
- Manual CLI: `npm --prefix backend run job:privacy-retention` (dry-run) then `npm --prefix backend run job:privacy-retention -- --apply`.
- Statutory orders, GST invoices, credit notes, payment records, disputes and privacy audit/consent records are **never** purged by this job.

## DPDP Act 2023 and GDPR Mapping

| Requirement | DPDP Act 2023 | GDPR | ElectroMart Phase 133A Control |
| --- | --- | --- | --- |
| Lawful purpose and consent | Purpose limitation and consent notice | Art. 6/7 lawfulness and consent | Versioned `dpdp-gdpr-2026.1` consent ledger, optional analytics/marketing flags, withdrawal audit |
| Access and portability | Right to access information | Art. 15/20 access and portability | `GET /api/privacy/export` authenticated, IDOR-safe, redacted JSON |
| Erasure | Right to erasure | Art. 17 erasure | `POST /api/privacy/delete` with OTP step-up, anonymization and session revocation |
| Retention limitation | Data retention limits | Art. 5(1)(e) storage limitation | Scheduled retention purge plus documented 8-year statutory GST/order retention |
| Grievance redressal | Consent manager / grievance redressal | Art. 12/77 transparency and complaint | `POST /api/privacy/grievance`, 48 hours acknowledgement, 15 days resolution SLA, admin queue |
| Accountability | Security safeguards and audit | Art. 5(2), 32, 33/34 | `privacyAuditLog`, processor DPAs, breach notification runbook, alerting |
| Cross-border / processors | Processor contracts | Art. 28 processor agreements | Processor DPA checklist below; no third-party advertising tracker |

## Processor DPA Checklist

Before enabling any processor in production, confirm every item is signed and filed:

- [ ] Executed Data Processing Agreement (DPA) with the processor covering confidentiality, security, sub-processors, breach notification timelines, audit rights and deletion/return on termination.
- [ ] Documented purpose, data categories and lawful basis for each processor; no sale of personal data and no third-party advertising trackers.
- [ ] Encryption in transit (TLS) and at rest confirmed, with least-privilege credentials stored only in secret env vars.
- [ ] Sub-processor list reviewed and change-notification clause agreed.
- [ ] Data residency / cross-border transfer assessment completed and recorded.
- [ ] Breach notification obligation within contractual and statutory timelines (DPDP/GDPR) recorded in the incident runbook.
- [ ] Retention and deletion window aligned with ElectroMart's 8-year statutory GST/order retention and privacy retention purge.
- [ ] Annual review scheduled for Razorpay, Twilio, SendGrid/SMTP relay, Google Drive (admin media only) and any hosting/backup provider.

## Breach Notification Workflow

1. Detect and classify the incident using the alert runbook (`PRODUCTION-INCIDENT-RUNBOOK.md`); preserve logs and evidence without copying secrets into tickets.
2. Contain the incident (rotate credentials, revoke sessions, isolate affected processor keys) and record an entry in `privacyAuditLog` / incident log.
3. Notify the Data Protection Board / supervisory authority without undue delay where required (and within 72 hours for GDPR where applicable after becoming aware).
4. Notify affected data principals in plain language where there is a risk to their rights, including categories of data, likely consequences and remediation steps.
5. Remediate, review processor obligations under the DPA and update the incident runbook and regression tests.

## Related Documents

- `docs/GDPR-COMPLIANCE.md` — original GDPR baseline and data inventory.
- `docs/GST-COMPLIANCE.md` — GST invoice retention and credit notes.
- `PRODUCTION-INCIDENT-RUNBOOK.md` — alert response, delivery drill, dead-letter handling and private metrics probe token.
