# ElectroMart — Production Cloud Deployment Guide
# इलेक्ट्रोमार्ट — प्रोडक्शन क्लाउड डिप्लॉयमेंट गाइड

## Overview / अवलोकन

This guide covers deploying ElectroMart to production on Render, Railway, DigitalOcean App Platform, or any VPS using Docker.

> **Current verified baseline (Phase 133B):** 143 frontend suites, 82 backend test files (555 backend unit tests), `npm --prefix backend ci`, `npm --prefix backend start`, and `/api/health/ready` (the Render readiness probe). The previous Phase 133A baseline of 80 backend test files (547 backend unit tests), Phase 132 baseline of 79 backend test files (539 backend unit tests), Phase 131 baseline of 78 backend test files (528 backend unit tests) and the historical Phase 62 baseline of 101 frontend suites and 175 backend unit tests are kept below only as release history. Protected `backend/src/data/db.json` and `db.json.bak` are currently tracked in git history; follow `docs/PHASE-127-SECURITY-REMEDIATION-RUNBOOK.md` for controlled remediation.

## Phase 133B: Checkout/B2B UX & Accessibility Polish

- **Unified INR breakdown:** `cart.js`, `checkout.js` and `invoice.js` expose the frozen pricing snapshot rows (product value, protection plan, coupon/loyalty/ElectroMart Coins/exchange discounts, shipping, CGST/SGST/IGST and grand total) with 11-language `p133b_*` labels in `translations.js`.
- **B2B checkout:** `checkout.html`/`checkout.js` validate GSTIN (`^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$`), capture company name, PO number, billing address, bulk-invoice request and corporate credit terms (15/30/45/60 days, pending approval), and persist `corporateDetails` on the order and corporate invoice.
- **Payment retry/resume:** failed or closed online payments keep the pending order context in `electromart_pending_gateway_order_v1`, expose `paymentRetryPanel` (`role="status" aria-live="assertive"`) and retry with the same order id and idempotency key; successful placement clears the pending context. Backend `paymentResume` state is derived in `backend/src/lib/checkoutResume.js`.
- **Accessibility & mobile:** checkout, cart and invoice CSS include mobile breakpoints, `[dir="rtl"]` rules, `:focus-visible` outlines, 44px touch targets and `prefers-reduced-motion` handling; invoice message is a polite live region.
- **Verification:** `node --test backend/tests/phase133b-checkout-b2b-ux.test.js`, `node scratch/test-phase133b-checkout-b2b-ux.js`, full frontend/backend regression, security audit, brand-safety scan and read-only Render checks pass.

## Phase 133A: Ops Alerting & DPDP Privacy Hardening

- **Alert probe fix:** `runAlertPolicyCheck` uses the direct in-process `getMetricsSnapshot()` by default; remote mode (`ALERT_METRICS_PROBE_MODE=remote`) sends the scoped `ALERT_INTERNAL_SERVICE_TOKEN` in the `x-em-internal-token` header. `/api/metrics` remains private (`401` anonymous, `403` customer, `200` admin or valid private token).
- **Alert delivery:** `backend/src/lib/alertingPolicy.js` delivers redacted payloads to Slack (`ALERT_SLACK_WEBHOOK_URL`), Discord (`ALERT_DISCORD_WEBHOOK_URL`), generic webhooks (`ALERT_WEBHOOK_URL` / `ALERT_WEBHOOK_URLS`) and SMTP email (`ALERT_EMAIL_RECIPIENTS`), retries with exponential backoff and writes exhausted payloads to `ALERT_DEAD_LETTER_FILE`. Run `npm --prefix backend run job:alerts:drill` (or `node backend/src/jobs/runAlertPolicyCheck.js --drill`) to verify routing without production data.
- **Operations rules:** alerts cover `payment-failure-detected`, `payment-webhook-failure-detected`, `payment-reconciliation-mismatch`, `payment-dispute-open`, `backup-stale` (>26h), `restore-drill-failed`, `sqlite-integrity-failed`, `sqlite-wal-failed`, `disk-usage-high`, `backend-readiness-failed` and `backend-http-error-rate-high`; each maps to an anchor in `PRODUCTION-INCIDENT-RUNBOOK.md`.
- **DPDP Act 2023 / GDPR privacy APIs:** `GET /api/privacy/export` (authenticated, IDOR-safe, redacted), OTP-step-up `POST /api/privacy/delete/otp` + `POST /api/privacy/delete` (anonymize profile/order PII, preserve 8-year statutory GST/order records, bump `sessionVersion`), `GET/POST /api/privacy/consent` (`dpdp-gdpr-2026.1` audit ledger), `GET/POST /api/privacy/grievance` and admin `GET/PATCH /api/privacy/admin/grievances/:id` (48 hours acknowledgement, 15 days resolution SLA).
- **Retention purge:** `npm --prefix backend run job:privacy-retention` defaults to dry-run; pass `-- --apply` to purge expired OTP challenges, terminal payment webhook events, stale back-in-stock records and stale telemetry. Scheduler env: `PRIVACY_RETENTION_SCHEDULER_ENABLED`, `PRIVACY_RETENTION_INTERVAL_MINUTES`, `PRIVACY_RETENTION_RUN_ON_START`, `PRIVACY_RETENTION_APPLY`.
- **Documentation & verification:** `docs/DPDP-GDPR-COMPLIANCE.md` documents rights, retention, grievance SLA, Processor DPA Checklist and Breach Notification workflow; `privacy.html` adds server-backed consent, export, deletion OTP and grievance controls in all 11 languages. Verify with `node --test backend/tests/phase133-observability-privacy.test.js` plus full regression, security audit, brand-safety scan and read-only Render checks.

## Phase 132: Canonical GST Pricing Snapshot & Invoice Reconciliation

- **Frozen snapshot:** new orders persist `pricingSnapshot` (`schemaVersion: 132.1`, `taxPolicyVersion: GST-IN-2026.1`, integer paise, SHA-256 `snapshotHash`) generated by `backend/src/lib/orderPricingSnapshot.js`; invoice rendering and refund credit notes reference this snapshot without mutating it.
- **Reconciliation:** `GET /api/invoices/:id` returns `invoice`, `reconciliation` and `pricingSnapshot`; declared tax/total drift is flagged and `?rejectDrift=true` (or `rejectDrift: true`) fails closed with `409 INVOICE_DRIFT_DETECTED`. Tampered snapshot hashes fail with `409 INVOICE_SNAPSHOT_HASH_MISMATCH`.
- **Legacy fallback and backfill:** historical orders without a snapshot keep pinned Phase 81/104/114/119/125 figures via the deterministic legacy fallback; `planPricingSnapshotBackfill` / `backfillPricingSnapshots` are dry-run by default.
- **GST compliance:** see `docs/GST-COMPLIANCE.md` for invoice numbering, HSN summary, place of supply, GSTIN validation, GSTR-1/GSTR-3B, credit notes and 8-year retention.
- **Verification:** `node --test backend/tests/phase132-gst-invoice-reconciliation.test.js` plus full frontend/backend regression, security audit, brand-safety scan and read-only Render checks.

## Phase 130: Render Blueprint Split, Persistent SQLite & Offsite Backup/Restore

### Blueprint split

- **Free/demo (`render.yaml`)**: `plan: free`, no persistent disk, `APP_RUNTIME_ENV=staging`, `NODE_ENV=production`, `PAYMENT_PROVIDER=simulated`, `DB_PROVIDER=json`, `SQLITE_NORMALIZATION_MODE=compat`, `autoDeploy: true`. Safe only for demo/staging traffic; the ephemeral filesystem loses runtime writes on restart.
- **Paid production (`render.production.yaml`)**: `plan: starter`, `autoDeploy: false`, persistent disk mounted at `/var/data`, `APP_RUNTIME_ENV=production`, `DB_PROVIDER=sqlite`, `SQLITE_NORMALIZATION_MODE=strict`, `SQLITE_DB_PATH=/var/data/electromart.sqlite`, `BACKUP_ROOT_DIR=/var/data/backups`, `STRICT_LIVE_DELIVERY=true`, `PAYMENT_PROVIDER=razorpay` with live keys entered in the Render dashboard (`sync: false`). Never place test keys in the production blueprint; preflight hard-fails `rzp_test_` keys in production and requires live OTP/notification providers when `STRICT_LIVE_DELIVERY=true`.
- **Build / Start / readiness** stay on `npm --prefix backend ci`, `npm --prefix backend start` and `/api/health/ready`.

### Production deployment steps (paid persistent SQLite)

1. In Render, create a **New -> Blueprint** from the repository root and select `render.production.yaml`.
2. Confirm the web service is paid, `autoDeploy: false`, and the `/var/data` disk is attached.
3. Enter all `sync: false` secrets: live Razorpay keys/webhook secret, `JWT_SECRET`, `PII_ENCRYPTION_KEY`, `OTP_HASH_PEPPER`, Twilio and SendGrid credentials, `ADMIN_BOOTSTRAP_SECRET`, and the S3/R2/GCS-compatible offsite backup credentials.
4. Convert the JSON datastore to strict SQLite with a safe dry-run and cutover:

   ```bash
   npm --prefix backend run job:migrate:sqlite -- --strict-normalization
   npm --prefix backend run job:migrate:sqlite -- --apply --strict-normalization
   ```

   The dry-run validates a real-shape snapshot in an isolated temporary SQLite database (integrity + parity; target file is not created). Apply writes a pre-cutover JSON backup and verifies parity, integrity and durability. Strict mode registers money-critical `paymentIdempotencyIntents` and `paymentOutbox` as managed tables; only the explicit non-financial `app_state` allowlist (`phoneVerification`) may fall back, and unknown keys fail closed with `SQLITE_NORMALIZATION_INCOMPLETE`.
5. Enable encrypted offsite backups to an S3/R2/GCS-compatible bucket (`BACKUP_OFFSITE_PROVIDER`, `BACKUP_OFFSITE_BUCKET`, `BACKUP_OFFSITE_ENDPOINT`, `BACKUP_OFFSITE_ACCESS_KEY_ID`, `BACKUP_OFFSITE_SECRET_ACCESS_KEY`, `BACKUP_OFFSITE_RETENTION_DAYS=30`). Each run uploads encrypted artifacts with `x-amz-server-side-encryption: AES256`, verifies remote `HEAD` size/checksum metadata, writes a remote manifest, and prunes objects outside retention. Schedule `backup:db`, remote restore drill (`job:restore:drill -- --from-offsite`) and alert policy checks (`job:alerts:check -- --backup-manifest=...`) as recurring jobs.
6. Backup freshness is guarded by `ALERT_BACKUP_MAX_AGE_HOURS=26`; a latest backup older than 26 hours raises the `backup-stale` alert with a backup runbook link.
7. Run `npm --prefix backend run preflight:prod`, `npm run test:regression` and the read-only live security audit before and after deployment.

## Phase 131: Razorpay Sandbox E2E, Disputes & Lean Daily Reconciliation

- **Sandbox vs production keys:** staging accepts `rzp_test_` keys for the sandbox E2E harness (`npm --prefix backend run smoke:razorpay`); production runtime validation and `npm --prefix backend run preflight:prod` hard-fail any `rzp_test_` key and require `rzp_live_` keys.
- **Canary rollout & rollback:** start with `PAYMENT_CANARY_ALLOWLIST` and `PAYMENT_CANARY_PERCENT`, cap exposure with `PAYMENT_CANARY_MAX_ORDER_INR` and `PAYMENT_CANARY_DAILY_CAP_INR`, then promote to 100%. Emergency rollback: enable the kill switch with `PAYMENT_CANARY_KILL_SWITCH=true` (or set `PAYMENT_CANARY_ENABLED=false`) to block new payment intents with `503 PAYMENT_KILL_SWITCH_ACTIVE`/`PAYMENT_CANARY_DISABLED`, or roll back to the previous stable release.
- **Webhook operations:** `payment.dispute.created/updated/closed` and `refund.failed` place the payment and order on dispute/refund review with audit entries; admin-2FA APIs `PATCH /api/admin/payments/disputes/:paymentId/resolve` and `POST /api/admin/payments/refund-failures/:paymentId/acknowledge` resolve or acknowledge them. `settlement.processed` is record-only (no Settlement API automation); reconcile settlements manually.
- **Daily reconciliation:** admin-2FA `GET /api/admin/payments/reconciliation?date=YYYY-MM-DD&format=json` or `format=csv` exports the order-vs-captured-vs-refunded report and writes mismatch alerts to `adminAuditTrail`.
- **Verification:** `node --test backend/tests/phase131-razorpay-reconciliation.test.js` plus the full release gates and read-only Render checks.

यह गाइड ElectroMart को प्रोडक्शन में Render, Railway, DigitalOcean App Platform, या किसी भी VPS पर डिप्लॉय करने के लिए है।

---

## 1. Prerequisites / पूर्वापेक्षाएँ

### English
- A GitHub account with the ElectroMart repository pushed
- A Render, Railway, or DigitalOcean account
- A custom domain: `electromart.in`
- OpenSSL (to generate the 32-byte PII_ENCRYPTION_KEY)
- Node.js 22.13+ (Node 24 LTS recommended) installed locally (for verification and `node:sqlite`)

### हिंदी
- ElectroMart रिपॉजिटरी पुश के साथ एक GitHub खाता
- Render, Railway, या DigitalOcean खाता
- एक कस्टम डोमेन: `electromart.in`
- 32-बाइट PII_ENCRYPTION_KEY जनरेट करने के लिए OpenSSL
- सत्यापन और `node:sqlite` के लिए Node.js 22.13+ (Node 24 LTS अनुशंसित) स्थानीय रूप से स्थापित

---

## 2. Generate PII_ENCRYPTION_KEY / PII_ENCRYPTION_KEY जनरेट करें

### English
Run the following command to generate a cryptographically secure 32-byte key:

```bash
openssl rand -hex 32
```

Copy the output (64 hex characters). Set this as `PII_ENCRYPTION_KEY` in your deployment platform's environment variables.

### हिंदी
क्रिप्टोग्राफिकली सुरक्षित 32-बाइट की जनरेट करने के लिए निम्नलिखित कमांड चलाएं:

```bash
openssl rand -hex 32
```

आउटपुट (64 हेक्सैक्टर कैरेक्टर) को कॉपी करें। इसे अपने डिप्लॉयमेंट प्लेटफ़ॉर्म के एनवायरनमेंट वेरिएबल्स में `PII_ENCRYPTION_KEY` के रूप में सेट करें।

---

## 3. Generate JWT_SECRET / JWT_SECRET जनरेट करें

### English
```bash
openssl rand -hex 32
```

Set this as `JWT_SECRET` in your deployment platform's environment variables.

### हिंदी
```bash
openssl rand -hex 32
```

इसे अपने डिप्लॉयमेंट प्लेटफ़ॉर्म के एनवायरनमेंट वेरिएबल्स में `JWT_SECRET` के रूप में सेट करें।

---

## 4. Deploy on Render / Render पर डिप्लॉय करें

### English

1. Connect your GitHub repository to Render.
2. Create a new **Web Service**.
3. Use the `render.yaml` blueprint at the repository root (or manually configure):
   - **Build Command**: `npm --prefix backend ci`
   - **Start Command**: `npm --prefix backend start`
   - **Health Check Path**: `/api/health/ready`
   - **Runtime**: Node.js
4. Add the following environment variables (do not commit them to Git):
   - `NODE_ENV=production`
   - `PORT=4000`
   - `PII_ENCRYPTION_KEY=<your-32-byte-hex-key>`
   - `JWT_SECRET=<your-32-byte-hex-key>`
   - `PUBLIC_API_BASE_URL=https://api.electromart.in`
   - `CORS_ORIGIN=https://electromart.in`
5. Deploy. Render will run the build command, then start the backend.
6. Verify `https://api.electromart.in/api/health` returns `200 OK`.

### हिंदी

1. अपना GitHub रिपॉजिटरी Render से कनेक्ट करें।
2. एक नया **Web Service** बनाएं।
3. रिपॉजिटरी रूट में `render.yaml` ब्लूप्रिंट का उपयोग करें (या मैन्युअली कॉन्फ़िगर करें):
   - **बिल्ड कमांड**: `npm --prefix backend ci`
   - **स्टार्ट कमांड**: `npm --prefix backend start`
   - **हेल्थ चेक पाथ**: `/api/health/ready`
   - **रनटाइम**: Node.js
4. निम्नलिखित एनवायरनमेंट वेरिएबल्स जोड़ें (इन्हें Git में कमिट न करें):
   - `NODE_ENV=production`
   - `PORT=4000`
   - `PII_ENCRYPTION_KEY=<आपका-32-बाइट-हेक्स-की>`
   - `JWT_SECRET=<आपका-32-बाइट-हेक्स-की>`
   - `PUBLIC_API_BASE_URL=https://api.electromart.in`
   - `CORS_ORIGIN=https://electromart.in`
5. डिप्लॉय करें। Render बिल्ड कमांड चलाएगा, फिर बैकएंड शुरू करेगा।
6. सत्यापित करें कि `https://api.electromart.in/api/health` `200 OK` लौटाता है.

---

## 5. Deploy on Railway / Railway पर डिप्लॉय करें

### English

1. Connect your GitHub repository to Railway.
2. Add the `Dockerfile` at the repository root (Railway auto-detects it).
3. Set environment variables in the Railway dashboard:
   - `NODE_ENV=production`
   - `PORT=4000`
   - `PII_ENCRYPTION_KEY=<your-key>`
   - `JWT_SECRET=<your-key>`
   - `PUBLIC_API_BASE_URL=https://api.electromart.in`
   - `CORS_ORIGIN=https://electromart.in`
4. Deploy. Railway builds the Docker image and starts the container.
5. Verify `https://<your-railway-domain>/api/health` returns `200 OK`.

### हिंदी

1. अपना GitHub रिपॉजिटरी Railway से कनेक्ट करें।
2. रिपॉजिटरी रूट में `Dockerfile` जोड़ें (Railway इसे ऑटो-डिटेक्ट करता है)।
3. Railway डैशबोर्ड में एनवायरनमेंट वेरिएबल्स सेट करें:
   - `NODE_ENV=production`
   - `PORT=4000`
   - `PII_ENCRYPTION_KEY=<आपकी-की>`
   - `JWT_SECRET=<आपकी-की>`
   - `PUBLIC_API_BASE_URL=https://api.electromart.in`
   - `CORS_ORIGIN=https://electromart.in`
4. डिप्लॉय करें। Railway डॉकर इमेज बनाता है और कंटेनर शुरू करता है।
5. सत्यापित करें कि `https://<आपका-रेलवे-डोमेन>/api/health` `200 OK` लौटाता है.

---

## 6. Deploy with Docker on VPS / VPS पर डॉकर से डिप्लॉय करें

### English

1. Clone the repository on your VPS.
2. Build the image:

```bash
docker build -t electromart-backend .
```

3. Run with environment variables:

```bash
docker run -d \
  --name electromart-backend \
  -p 4000:4000 \
  --env-file backend/.env.production \
  electromart-backend
```

4. Set up a reverse proxy (nginx, Caddy, or Cloudflare Tunnel) to expose `https://api.electromart.in`.
5. Verify `https://api.electromart.in/api/health` returns `200 OK`.

### हिंदी

1. अपने VPS पर रिपॉजिटरी क्लोन करें।
2. इमेज बनाएं:

```bash
docker build -t electromart-backend .
```

3. एनवायरनमेंट वेरिएबल्स के साथ चलाएं:

```bash
docker run -d \
  --name electromart-backend \
  -p 4000:4000 \
  --env-file backend/.env.production \
  electromart-backend
```

4. एक रिवर्स प्रॉक्सी (nginx, Caddy, या Cloudflare Tunnel) सेट अप करें ताकि `https://api.electromart.in` एक्सपोज़ हो सके।
5. सत्यापित करें कि `https://api.electromart.in/api/health` `200 OK` लौटाता है.

---

## 7. DNS Setup for electromart.in / electromart.in के लिए DNS सेटअप

### English

Add the following DNS records at your domain registrar:

| Type | Name | Value | TTL |
|------|------|-------|-----|
| A | @ | `<your-server-ip>` | 300 |
| CNAME | www | `electromart.in` | 300 |
| CNAME | api | `<your-render-or-railway-domain>` | 300 |

Wait for DNS propagation (up to 48 hours, usually minutes).

### हिंदी

अपने डोमेन रजिस्ट्रार पर निम्नलिखित DNS रिकॉर्ड जोड़ें:

| प्रकार | नाम | मान | TTL |
|------|------|------|-----|
| A | @ | `<आपका-सर्वर-आईपी>` | 300 |
| CNAME | www | `electromart.in` | 300 |
| CNAME | api | `<आपका-रेंडर-या-रेलवे-डोमेन>` | 300 |

DNS प्रोपेगेशन की प्रतीक्षा करें (अधिकतम 48 घंटे, आमतौर पर मिनटों में).

---

## 8. Environment Variables Summary / एनवायरनमेंट वेरिएबल सारांश

| Variable | Required | Description / विवरण |
|----------|----------|----------------------|
| `NODE_ENV` | Yes | Set to `production` |
| `PORT` | Yes | Backend port, default `4000` |
| `PII_ENCRYPTION_KEY` | Yes | 32-byte hex key for AES-256-GCM PII encryption |
| `JWT_SECRET` | Yes | Secret for signing JWT tokens |
| `PUBLIC_API_BASE_URL` | Yes | Public API base URL, e.g. `https://api.electromart.in` |
| `CORS_ORIGIN` | No | Allowed CORS origin, e.g. `https://electromart.in` |
| `LOG_LEVEL` | No | Logging level, default `info` |

---

## 9. Post-Deployment Verification / डिप्लॉयमेंट के बाद सत्यापन

### English

Run the following checks after deployment:

```bash
# Health check
curl https://api.electromart.in/api/health

# Frontend config
curl https://api.electromart.in/api/config.js

# Run local test suites
node scratch/run_all_tests.js
npm --prefix backend run test:unit
node scratch/test-brand-safety-and-legal-compliance.js
```

### हिंदी

डिप्लॉयमेंट के बाद निम्नलिखित जांच चलाएं:

```bash
# हेल्थ चेक
curl https://api.electromart.in/api/health

# फ्रंटेंड कॉन्फिग
curl https://api.electromart.in/api/config.js

# लोकल टेस्ट सूट चलाएं
node scratch/run_all_tests.js
npm --prefix backend run test:unit
node scratch/test-brand-safety-and-legal-compliance.js
```

---

## 10. Security Checklist / सुरक्षा चेकलिस्ट

- [ ] `backend/.env` is not committed to Git
- [ ] `backend/src/data/db.json` and `.bak` are tracked in git history (protected; never modify them directly) - follow `docs/PHASE-127-SECURITY-REMEDIATION-RUNBOOK.md` for controlled `git rm --cached`/history remediation
- [ ] `PII_ENCRYPTION_KEY` is set in platform environment variables, not in code
- [ ] `JWT_SECRET` is set in platform environment variables, not in code
- [ ] `stash@{0}` is preserved (not dropped)
- [ ] Brand safety test passes: 100% pure ElectroMart, zero third-party marketplace references
- [ ] Health check endpoint returns `200 OK`
- [ ] Node.js runtime is 22.13+ (or 24 LTS) so `node:sqlite` loads; Dockerfile uses `node:24-alpine`
- [ ] Current baseline (Phase 130): 141 frontend suites and 77 backend test files (516 backend unit tests) pass via `npm run test:regression`; historical Phase 62 baseline: All 101 frontend suites and 175 backend unit tests pass
- [ ] Phase 62 accessibility assets are live: skip-to-content link, `#007185` / `#e77600` focus rings, `aria-modal` drawers
- [ ] Urdu (`ur`) switches `html[dir="rtl"]`, and the department drawer/cart flyout mirror correctly
- [ ] Release candidate `v1.0.0-rc1`: the Phase 65 contract test and the Phase 65 end-to-end commerce audit are green
- [ ] `i18n-direction-bootstrap.js` ships in the `<head>` of all nine core pages (pre-paint language direction)

---

**ElectroMart — Production Ready / इलेक्ट्रोमार्ट — प्रोडक्शन के लिए तैयार**


