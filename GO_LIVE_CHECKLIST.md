# ElectroMart — Production Go-Live Checklist
# इलेक्ट्रोमार्ट — प्रोडक्शन गो-लाइव चेकलिस्ट

> **Scope / दायरा:** This checklist takes ElectroMart from the verified **v1.0.0-rc1** release candidate (Phase 65 end-to-end commerce audit) to a live production deployment on Render, Railway, DigitalOcean or a Docker VPS, with `electromart.in` DNS, secure secrets, `/api/health` monitoring and the Phase 62 accessibility/RTL assets intact.
>
> यह चेकलिस्ट ElectroMart को सत्यापित **v1.0.0-rc1** रिलीज़ कैंडिडेट (Phase 65 एंड-टू-एंड कॉमर्स ऑडिट) से Render, Railway, DigitalOcean या Docker VPS पर लाइव प्रोडक्शन तक ले जाती है — `electromart.in` DNS, सुरक्षित secrets, `/api/health` मॉनिटरिंग और Phase 62 accessibility/RTL assets सहित।

---

## 0. Release Guardrails / रिलीज़ गार्डरेल

- [ ] **Brand safety:** customer-facing text केवल **ElectroMart / electromart.in / इलेक्ट्रोमार्ट**; किसी third-party marketplace का नाम नहीं।
- [ ] **Protected files untouched:** `backend/src/data/db.json`, `backend/src/data/db.json.bak`, `backend/.env`, `opencode.json`, `openconfig.json` — इन्हें modify/restore/stage/commit/push नहीं करना है।
- [ ] **Stash preserved:** `stash@{0}` को drop नहीं करना है।
- [ ] **Git identity:** `Arif Mohmmad <chouhantrade1986@gmail.com>` (`--local`).
- [ ] **11 languages intact:** `en, hi, ta, te, kn, ml, bn, mr, ur, pa, gu`.

---

## 1. Local Pre-Flight Gates / लोकल प्री-फ्लाइट गेट्स

Run from the repository root. सभी गेट हरे होने चाहिए।

```bash
node scratch/run_all_tests.js                     # expect 101 / 101
npm --prefix backend run test:unit                # expect 175 / 175
npm run smoke:baseline:verify                     # expect 13 / 13
node scratch/test-brand-safety-and-legal-compliance.js
```

- [ ] Frontend suites: **101 / 101 PASS**
- [ ] Backend unit tests: **175 / 175 PASS**
- [ ] Visual baselines: **13 / 13 PASS**
- [ ] Brand safety & legal compliance: **PASS (100% ElectroMart)**
- [ ] Phase 62 focused contract green: `node scratch/test-amazon-phase62.js`
- [ ] Phase 63 focused contract green: `node scratch/test-amazon-phase63.js`
- [ ] Phase 64 performance contract green: `node scratch/test-amazon-phase64.js`
- [ ] Phase 65 non-image CLS + commerce contract green: `node scratch/test-amazon-phase65.js`
- [ ] Phase 65 end-to-end commerce audit green: `node scratch/phase65-e2e-audit.js` (Homepage → hub → PDP → cart → checkout → orders → invoice)
- [ ] `git status` shows only intended safe files; protected files are **not** staged.

---

## 2. Runtime & Secrets / रनटाइम और सीक्रेट्स

### 2.1 Node runtime
- [ ] Node.js **22.13+** (Node **24 LTS** recommended) — `node:sqlite` stable होने के लिए आवश्यक।
- [ ] `Dockerfile` base image `node:24-alpine` (Phase 63 में अपडेट किया गया)।
- [ ] `render.yaml` में `NODE_VERSION=24` सेट है।
- [ ] `package.json` / `backend/package.json` में `engines.node = ">=22.13.0"`।

### 2.2 Generate secrets / सीक्रेट्स जनरेट करें

```bash
# 32-byte PII encryption key (64 hex chars)
openssl rand -hex 32

# JWT signing secret (64 hex chars)
openssl rand -hex 32
```

- [ ] `PII_ENCRYPTION_KEY` generated (64 hex chars) and stored in the platform secret manager — **never** committed.
- [ ] `JWT_SECRET` generated (64 hex chars) and stored in the platform secret manager — **never** committed.
- [ ] Keys saved in a password manager / team vault for rotation.
- [ ] `PII_ENCRYPTION_KEY` and `JWT_SECRET` are different values.

> ⚠️ **Never change `PII_ENCRYPTION_KEY` after go-live** without running the rotation job (`npm --prefix backend run job:rotate-pii`), otherwise encrypted PII becomes unreadable.
> **गो-लाइव के बाद `PII_ENCRYPTION_KEY` बदलने से पहले** rotation job चलाएँ, वरना एन्क्रिप्टेड PII पढ़ा नहीं जा सकेगा।

---

## 3. Environment Variables / एनवायरनमेंट वेरिएबल्स

Set these in the deployment platform for the **backend** service:

| Variable | Required | Value / मान |
|---|---|---|
| `NODE_ENV` | Yes | `production` |
| `APP_RUNTIME_ENV` | Yes | `production` |
| `NODE_VERSION` | Yes (Render) | `24` |
| `PORT` | Render injects | Leave unset on Render; set `4000` only on VPS/Docker |
| `PII_ENCRYPTION_KEY` | Yes | `<44-char base64 secret>` (32 random bytes) |
| `JWT_SECRET` | Yes | `<64-char base64url secret>` (48 random bytes) |
| `OTP_HASH_PEPPER` | Yes | `<64-char hex pepper>` (32 random bytes) |
| `PUBLIC_STORE_BASE_URL` | Yes | `https://electromart-k4oy.onrender.com` (free) or `https://electromart.in` |
| `PUBLIC_API_BASE_URL` | Yes | `https://electromart-k4oy.onrender.com/api` |
| `CORS_ALLOWED_ORIGINS` | Yes | `https://electromart-k4oy.onrender.com` (comma-separated) |
| `DB_PROVIDER` | Optional | `json` (default) or `sqlite` |
| `SQLITE_NORMALIZATION_MODE` | Optional | `compat` (default) or `strict` |
| `LOG_LEVEL` | Optional | `info` |

- [ ] `NODE_ENV=production` and `APP_RUNTIME_ENV=production` confirmed.
- [ ] `CORS_ALLOWED_ORIGINS` exactly matches the frontend origin (no trailing slash).
- [ ] `PUBLIC_STORE_BASE_URL` and `PUBLIC_API_BASE_URL` both use HTTPS and the API URL ends in `/api`.
- [ ] If `DB_PROVIDER=sqlite`, confirm the persistent volume is mounted and `SQLITE_DB_PATH` points inside it.

---

## 4. Deploy Backend on Render / Render पर बैकएंड डिप्लॉय करें

- [ ] Connect the GitHub repository to Render.
- [ ] Create a **Web Service** from the root `render.yaml` blueprint.
  - Plan: `free` (zero-cost; no persistent disk)
  - Build command: `npm --prefix backend ci`
  - Start command: `npm --prefix backend start`
  - Health check path: `/api/health/ready`
- [ ] Confirm `render.yaml` env vars: `NODE_ENV=production`, `APP_RUNTIME_ENV=production`, `NODE_VERSION=24`, `PUBLIC_STORE_BASE_URL`, `PUBLIC_API_BASE_URL`, `CORS_ALLOWED_ORIGINS`, `PII_ENCRYPTION_KEY`, `JWT_SECRET`, `OTP_HASH_PEPPER`.
- [ ] Do **not** set `PORT` on Render; the platform injects it and `server.js` binds `process.env.PORT || 3000` on `0.0.0.0`.
- [ ] Deploy and wait for the first successful readiness check; the same process serves `/api/*` and the storefront HTML/CSS/JS.
- [ ] For `sqlite` on a paid plan, attach a persistent disk and set `SQLITE_DB_PATH`; the free plan uses the ephemeral filesystem (see Section 17).
- [ ] Note the service URL: `https://<service>.onrender.com`.

---

## 5. Deploy Backend on Railway / Docker VPS

### Railway
- [ ] Connect the GitHub repository to Railway.
- [ ] Railway auto-detects the root `Dockerfile` (`node:24-alpine`).
- [ ] Add all environment variables from Section 3.
- [ ] Deploy and confirm the container is healthy.

### Docker VPS
```bash
docker build -t electromart-backend .
docker run -d --name electromart-backend \
  -p 4000:4000 \
  --env-file backend/.env.production \
  -v /srv/electromart-data:/app/backend/src/data \
  --restart unless-stopped \
  electromart-backend
```
- [ ] Reverse proxy (nginx / Caddy / Cloudflare Tunnel) serves `https://api.electromart.in`.
- [ ] TLS certificate active and auto-renewing.
- [ ] Container restarts on reboot (`--restart unless-stopped`).

---

## 6. Frontend & Phase 62 Assets / फ्रंटेंड और Phase 62 एसेट्स

ElectroMart's frontend is a static bundle served separately from the API. Deploy the repository's static files (`index.html`, `products.html`, `product-detail.html`, hub pages, `cart.html`, `checkout.html`, `orders.html`, `account.html`, JS/CSS including `translations.js`, `header.js`, `universal-i18n-bus.js`, `amazon-theme.css`).

- [ ] All HTML pages load the correct `/api/config.js` bootstrap (no hardcoded loopback hosts).
- [ ] `translations.js` contains the latest `p6*` keys for all 11 languages.
- [ ] **Skip-to-content link** appears on first `Tab` press and jumps to `<main>`.
- [ ] Focus rings are visible (`#007185`, with `#e77600` on primary CTAs).
- [ ] Department drawer and cart flyout expose `role="dialog"` + `aria-modal="true"` and trap focus.
- [ ] `Escape` closes the drawer, cart flyout, location modal and language menu.
- [ ] Switching to Urdu sets `html[dir="rtl"]`; drawer mirrors from the right and the cart flyout from the left.
- [ ] No horizontal overflow/clipping at 390px, 768px and 1440px widths.
- [ ] Cache headers are set for static assets; `translations.js` and `header.js` are cache-busted on release.

---

## 7. DNS for electromart.in / DNS सेटअप

| Type | Name | Value | TTL |
|---|---|---|---|
| A | `@` | `<frontend host IP / static host target>` | 300 |
| CNAME | `www` | `electromart.in` | 300 |
| CNAME | `api` | `<render / railway api hostname>` | 300 |

- [ ] DNS records added at the registrar.
- [ ] `https://electromart.in` resolves and serves the storefront.
- [ ] `https://www.electromart.in` redirects to the apex domain (or vice versa).
- [ ] `https://api.electromart.in` resolves to the backend.
- [ ] TLS certificates issued for apex, `www` and `api`.
- [ ] HSTS enabled after HTTPS is confirmed.

---

## 8. Post-Deploy Verification / डिप्लॉयमेंट के बाद सत्यापन

```bash
# Health endpoint must return HTTP 200 and {"ok":true,"status":"ok",...}
curl -s -o /dev/null -w "%{http_code}\n" https://api.electromart.in/api/health

# Frontend bootstrap must expose the public API base URL
curl -s https://api.electromart.in/api/config.js

# Metrics endpoint
curl -s https://api.electromart.in/api/metrics
```

- [ ] `/api/health` → **200**, `ok: true`, `status: "ok"`, `service: "electromart-backend"`.
- [ ] `/api/config.js` → returns the production API base URL.
- [ ] Auth, catalog, cart, checkout, orders and gift-card flows smoke-tested against production.
- [ ] Payment gateway is either live or explicitly in simulated mode (documented).
- [ ] PII encryption active: new signups store encrypted PII.
- [ ] Logs show `backend_server_started` with the correct `storageProvider`.
- [ ] Error rate and latency dashboards/alerts configured.
- [ ] Backup/restore drill scheduled (`npm --prefix backend run job:backup:restore-drill`).
- [ ] Brand safety re-check on the live site: zero third-party marketplace references.
- [ ] Urdu RTL and keyboard navigation re-checked on the live site.

---

## 9. Rollback Plan / रोलबैक योजना

- [ ] Previous release commit hash recorded: `________________`.
- [ ] Render/Railway rollback tested or documented (redeploy previous commit / image tag).
- [ ] Database backup taken immediately before go-live.
- [ ] `PII_ENCRYPTION_KEY` and `JWT_SECRET` backed up — rollback without the same keys breaks sessions and encrypted PII.
- [ ] Rollback runbook shared with the on-call owner.

---

## 10. Sign-Off / साइन-ऑफ

| Role / भूमिका | Name | Date | Signature |
|---|---|---|---|
| Release owner | | | |
| Backend verification | | | |
| Frontend / i18n verification | | | |
| Security / secrets | | | |
| Brand & legal compliance | | | |

---

## 11. Release Candidate Sign-Off / रिलीज़ कैंडिडेट साइन-ऑफ

- [x] **Release candidate:** `v1.0.0-rc1` — Phase 65 end-to-end commerce audit completed.
- [x] **Non-image CLS:** homepage language switching (`en → hi → ur`) and hero carousel rotation measured at **≤0.0073** (budget 0.02) in headless Chrome at 1440×900 and 390×844.
- [x] **Direction stability:** `i18n-direction-bootstrap.js` restores the persisted language before first paint; a live LTR↔RTL change restarts the document instead of mirroring it in place (0.76 → 0.0007).
- [x] **Commerce journey:** Homepage → `laptops.html` → `product-detail.html` → Add to Cart → `cart.html` (SAVE10) → `checkout.html` (gift-card claim field + Express Delivery ₹99 + COD) → `orders.html` → `invoice.html` passed 29/29 checks with 0 console errors, 0 page errors and 0 failed requests.
- [x] **Urdu RTL:** `dir="rtl"` verified on desktop and mobile; no extra horizontal overflow beyond the English baseline.
- [x] **Brand safety:** 100% pure ElectroMart customer-facing text across all 11 languages; the retired Unsplash photo was replaced everywhere it was still referenced.
- [x] **Phase 71/72 OTP & trust hardening:** SHA-256 hash-only single-use OTPs (5-min TTL, 30-second resend cooldown, 3 requests per 10 minutes, 15-minute lockout) across `email`/`sms`/`whatsapp`; OAuth 2.0 `state`+`nonce` and explicit GDPR consent enforced on social sign-in with a mandatory WhatsApp/SMS step-up OTP for new social accounts.
- [x] **Smart Trust Score:** 0–100 scoring with COD disabled below 40 or after more than 3 rapid COD cancellations in 30 days, while trusted prepaid customers keep 1-Click checkout; order, cancellation and return step-up OTP endpoints verified (`428 ORDER_OTP_REQUIRED`, `428 CANCEL_OTP_REQUIRED`, `428 RETURN_OTP_REQUIRED` paths).
- [x] **Showroom / warehouse pickup & returns:** 6-digit Store Pickup OTP, 48-hour hold, original government photo ID from ₹10,000, invoice-locked serial/IMEI, warehouse QC serial match, duplicate-claim rejection, 5–10% restocking fee and source-account-only refunds documented in `terms.html`, `privacy.html` and `shipping-policy.html` in all 11 languages.
- [x] **Final gates:** `node scratch/run_all_tests.js` **105/105**, `npm --prefix backend run test:unit` **185/185**, `npm run smoke:baseline:verify` **13/13**, `node scratch/test-brand-safety-and-legal-compliance.js` **PASS**.

---

## 12. Pre-Launch & Cloudflare WAF Security Checklist / लॉन्च-पूर्व एवं Cloudflare WAF सुरक्षा चेकलिस्ट

### 12.1 Application security headers (Phase 73 — verified by `backend/tests/phase73-security-hardening.test.js`)

- [ ] `X-Frame-Options: DENY` — the store and Seller Central can never be framed (anti-clickjacking).
- [ ] `X-Content-Type-Options: nosniff` — no MIME-sniffing escapes.
- [ ] `Referrer-Policy: strict-origin-when-cross-origin` — full URLs never leak to third parties.
- [ ] `Permissions-Policy` — `camera`, `microphone`, `geolocation`, `usb` disabled; `payment=(self)` only.
- [ ] `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload` — production (staging/production profile) **only**; never on localhost.
- [ ] `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Resource-Policy: same-site`.
- [ ] Origin allowlist: only `https://electromart.in`, `https://www.electromart.in`, `PUBLIC_STORE_BASE_URL`, `PUBLIC_API_BASE_URL` and `CORS_ALLOWED_ORIGINS` entries may call `/api`; anything else returns `403 CORS_ORIGIN_DENIED`.

### 12.2 Seller Central sign-in hardening

- [ ] Admin sign-in uses `POST /api/auth/admin/login` — never the customer OTP widget.
- [ ] Brute-force lockout: **5** failed passwords lock the identifier for **30 minutes** (`423 ADMIN_LOGIN_LOCKED`).
- [ ] Step-up 2FA: a correct password alone returns `428 ADMIN_2FA_REQUIRED` with a 6-digit Email / WhatsApp / SMS code (SHA-256 hash at rest, 5-minute TTL, 30-second resend, 3 attempts → 15-minute lock).
- [ ] `securityAuditLog` records `admin_login_failed`, `admin_login_locked`, `admin_2fa_challenged`, `admin_2fa_failed`, `admin_2fa_mismatch` and `admin_login_success` with IP, user agent and request id.
- [ ] `JWT_SECRET` and `PII_ENCRYPTION_KEY` rotated at least once before public launch; no admin password exists in any client bundle.

### 12.3 Server-side price integrity

- [ ] `POST /api/orders` recomputes unit price, GST, coupon discount, gift-card / wallet deduction and the flat **₹99** Express delivery fee on the server.
- [ ] Client-supplied amounts (`price`, `unitPrice`, `lineTotal`, `subtotal`, `tax`, `shipping`, `discount`, `total`, `giftCardAmount`, `walletAmount`) that disagree are rejected with `400 PRICE_TAMPER_DETECTED` and the mismatch list is logged.
- [ ] A stale cart still returns `409 CART_CHANGED` from `expectedSubtotal`; the two paths are distinct.

### 12.4 Input sanitisation

- [ ] Reviews, product Q&A, addresses, cancellation / return reasons and gift messages are sanitised recursively (script/style/iframe blocks removed, every tag stripped, `javascript:`/`vbscript:`/`data:text/html` defused).
- [ ] Passwords, OTP codes, tokens, signatures, keys and card fields are preserved byte-exact (never stripped).

### 12.5 Cloudflare (edge) configuration

- [ ] **SSL/TLS mode: Full (strict)**; *Always Use HTTPS* on; *Automatic HTTPS Rewrites* on; minimum TLS **1.2**; HSTS enabled at the edge as well as in the app.
- [ ] **WAF managed rules:** Cloudflare OWASP Core Ruleset enabled (paranoia level 1, anomaly threshold default); Cloudflare Managed Ruleset enabled; any false positives on `product-detail.html` / API JSON bodies logged and tuned.
- [ ] **Bot Fight Mode** or Super Bot Fight Mode enabled; *Definitely automated* → Block.
- [ ] **Rate limiting rules:** `/api/auth/admin/login` and `/api/auth/login` — 10 requests / minute per IP → block 10 minutes; `/api/auth/otp/*` — 5 requests / 10 minutes per IP; `/api/orders` — 30 requests / minute per IP; `/api/payments/webhooks/*` skipped (signed by Razorpay).
- [ ] **Under Attack Mode** runbook documented (enable, verify Redis/DB headroom, disable after mitigation).
- [ ] **Firewall rules:** block non-India traffic on Seller Central (`/admin*`, `auth.html?mode=admin`) unless an allowlisted VPN/office range; block known bad ASNs / Tor for `/api/auth/admin/*`.
- [ ] **Turnstile:** optional on signup and review submission forms; server-side `siteverify` validation before accepting the request.
- [ ] **Caching:** `/api/*` bypassed; HTML revalidate; static assets `cache-control: public, max-age=31536000, immutable` via `_headers`/Cloudflare rules.
- [ ] **Transform/Response headers:** verify all Phase 73 headers survive the Cloudflare proxy (curl `-I` against `https://electromart.in` and `https://api.electromart.in`).
- [ ] **Origin protection:** firewall the Render/Railway origin to Cloudflare IP ranges only; enable Authenticated Origin Pulls.
- [ ] **Logs & alerts:** Cloudflare Security Events forwarded to the ops channel; alert on `CORS_ORIGIN_DENIED`, `PRICE_TAMPER_DETECTED`, `ADMIN_LOGIN_LOCKED` spikes.

### 12.6 Final pre-launch gates

- [ ] `node scratch/run_all_tests.js` → **107/107** suites PASS (Phase 73 shipped at 106/106).
- [ ] `npm --prefix backend run test:unit` → all backend tests PASS.
- [ ] `npm run smoke:baseline:verify` → **13/13** visual baselines PASS.
- [ ] `node scratch/test-brand-safety-and-legal-compliance.js` → **PASS** (zero third-party marketplace references).
- [ ] Penetration-test report or self-assessment attached; no critical/high findings open.

---

## 13. Performance & Core Web Vitals Checklist / प्रदर्शन एवं Core Web Vitals चेकलिस्ट (Phase 74)

### 13.1 Images and layout stability

- [ ] Every storefront `<img>` declares `loading` (lazy below the fold, eager for the LCP hero), `decoding="async"`, `alt`, and explicit `width`/`height` (verified by `scratch/test-amazon-phase74.js`).
- [ ] The first hero banner keeps `fetchpriority="high"`; the product detail LCP image stays eager + high priority; no shelf/category thumbnail is eager.
- [ ] Reserved image boxes remain in CSS (`.product-card .thumb-link` 1:1, hero 4:3, `.product-media > img` 520px, cart thumbnail 140px) so images cannot shift layout (CLS target **< 0.1**).
- [ ] LCP target **< 2.5s** on a throttled 4G profile; INP target **< 200ms**; CLS **< 0.1** (measure with Lighthouse or PageSpeed Insights against `https://electromart.in`).

### 13.2 Compression and transfer size

- [ ] Backend API responses negotiate **brotli** first, then gzip (dependency-free `backend/src/middleware/compression.js`, threshold 1 KB, `Vary: Accept-Encoding` always present).
- [ ] `curl -H "Accept-Encoding: br" -I https://api.electromart.in/api/products` returns `content-encoding: br`; repeat with `gzip` and `identity`.
- [ ] Frontend static assets continue to be brotli/gzip compressed by `qa-static-server.js` (or Cloudflare Brotli at the edge).

### 13.3 Cache-Control and edge caching

- [ ] Public catalog/product GETs return `Cache-Control: public, max-age=15, stale-while-revalidate=60` and an `X-Catalog-Cache: HIT|MISS|BYPASS` header for observability.
- [ ] `/api/auth/*`, `/api/orders/*`, `/api/admin/*`, `/api/payments/*`, `/api/exchange/*`, `/api/corporate/*`, `/api/gift-cards/*`, `/api/health`, `/api/metrics` and `/api/config.js` return `no-store` (never cached by browsers or the CDN).
- [ ] Content-hashed/versioned static assets (`app.<hash>.js`, `site.css?v=42`) return `public, max-age=31536000, immutable`; HTML shells keep `no-cache` revalidation with ETag/304.
- [ ] Cloudflare *Caching → Cache Rules*: bypass `/api/*` except `/api/products*`; respect origin `Cache-Control`; enable Tiered Cache for static assets.

### 13.4 In-memory catalog cache

- [ ] `backend/src/lib/catalogCache.js` TTL defaults to 15 seconds (`CATALOG_CACHE_TTL_MS` overrides); entries are bounded (250).
- [ ] Any product admin write (create / update / bulk / clone / delete) and any order placement or cancellation invalidates the cache (verified by `backend/tests/phase74-performance.test.js`).
- [ ] Multi-instance deployments note: the catalog cache is **per process**; Cloudflare/short TTL keeps cross-instance staleness under 15 seconds. Revisit Redis only if a shared cache becomes necessary.
- [ ] `GET /api/products?status=all` (back-office) always bypasses the cache so operators see edits immediately.

### 13.5 Final performance gates

- [ ] `node scratch/test-amazon-phase74.js` → PASS (68 static + 68 rendered images sized, policy verified).
- [ ] `node scratch/test-static-server-perf.js` → PASS (gzip/brotli, ETag/304, immutable versioned assets).
- [ ] `node scratch/run_all_tests.js` → **107/107**, `npm --prefix backend run test:unit` → **212/212**, `npm run smoke:baseline:verify` → **13/13**.

---

## 14. SEO & Search Console Verification / एसईओ एवं Search Console सत्यापन (Phase 75)

### 14.1 Sitemap and robots

- [ ] `GET https://electromart.in/sitemap.xml` returns `application/xml` with every core page, category/department hub and **all active products** (`product-detail.html?id=<id>`), each carrying `<lastmod>`, `<changefreq>` and `<priority>`; draft/inactive/deleted rows never appear.
- [ ] `GET https://electromart.in/robots.txt` allows the public store while disallowing `/admin`, `/seller`, `/checkout`, `/account` and `/api/`, and ends with `Sitemap: https://electromart.in/sitemap.xml`.
- [ ] The committed static fallbacks (`sitemap.xml`, `robots.txt`) are served by the frontend host/CDN and stay in sync — regenerate with `node scratch/generate-seo-files.js` after a catalogue import.
- [ ] Backend endpoints verified by `backend/tests/phase75-seo.test.js` (`GET /sitemap.xml`, `GET /robots.txt`, escaping, status filtering).

### 14.2 Canonical, meta and social cards

- [ ] Every public HTML page declares one `<link rel="canonical">` on `https://electromart.in`, a unique descriptive `<meta name="description">`, `og:type`/`og:title`/`og:description`/`og:url`/`og:image` and a `twitter:card` (`summary_large_image`) with matching title/description/image.
- [ ] Private surfaces (`admin*`, `qa-*`, checkout, account, cart, auth, orders, wishlist, invoice) carry `noindex, nofollow`.
- [ ] `product-detail.html` rewrites canonical (`?id=<product>`), title, description and OG/Twitter tags when a product loads (verified by `scratch/test-amazon-phase75.js`).

### 14.3 Structured data (JSON-LD)

- [ ] `index.html` ships valid `Organization` (name, url, logo `https://electromart.in/logo.svg`, 11 support languages) and `WebSite` schema with a `SearchAction` targeting `https://electromart.in/products.html?search={search_term_string}`.
- [ ] `product-detail.html` emits `Product` JSON-LD with `name`, `image`, `description`, `sku`, `brand`, `offers` (`priceCurrency: "INR"`, `price`, `availability`) and `aggregateRating` only when reviews exist, plus a 3-level `BreadcrumbList`.
- [ ] Validate with the [Rich Results Test](https://search.google.com/test/rich-results) and Schema.org validator; zero errors on home and a sample product page.

### 14.4 Search Console and analytics

- [ ] Verify `electromart.in` in Google Search Console (DNS TXT record) and Bing Webmaster Tools; submit `https://electromart.in/sitemap.xml`.
- [ ] Confirm *Sitemaps → Success* with the expected URL count (core pages + active products) and no "Couldn't fetch" errors.
- [ ] Check *Pages → Not indexed*: only intentionally private/noindex URLs are excluded; resolve any soft-404 or duplicate-canonical warnings.
- [ ] Monitor Core Web Vitals (LCP < 2.5s, INP < 200ms, CLS < 0.1) from the Search Console report after 28 days of field data.
- [ ] Confirm canonical/OG previews in the Facebook Sharing Debugger, LinkedIn Post Inspector and X/Twitter Card Validator.

### 14.5 Final SEO gates

- [ ] `node scratch/test-amazon-phase75.js` → PASS.
- [ ] `backend/tests/phase75-seo.test.js` → PASS (7 tests).
- [ ] `node scratch/run_all_tests.js` → **108/108**, `npm --prefix backend run test:unit` → **219/219**, `npm run smoke:baseline:verify` → **13/13**, brand safety → **PASS**.

---

## 15. Monitoring, Alerting & Automated Backup Cron Setup / मॉनिटरिंग, अलर्टिंग एवं स्वचालित बैकअप (Phase 76)

### 15.1 Structured JSON logging

- [ ] Every backend log line is single-line JSON carrying `timestamp`, `level` (`info` / `warn` / `error` / `audit`), `event` and `requestId`; HTTP request entries additionally carry `method`, `path`, `status`/`statusCode` and `durationMs`.
- [ ] `X-Request-Id` is echoed on every response (incoming value reused, otherwise a UUID is generated) so a browser error can be joined to the exact server log line.
- [ ] Credentials never reach a sink: `password`, `passwd`, `token`, `otp`, `authorization`, `secret`, `cardNumber`, `cvv`, `apiKey` and `privateKey` are replaced with `[REDACTED]` recursively; email/phone/name stay masked, address/GSTIN/IMEI redacted, query strings stripped and raw error messages/stacks never logged.
- [ ] Severity follows the outcome: `5xx` logs at `error`, `4xx` at `warn`, success at `info`; unhandled route errors return `{ "message": "Internal server error", "requestId": "..." }` with no stack trace in any environment.
- [ ] Audit-worthy events (admin login/2FA, refunds, price-tamper rejections) are emitted with `level: "audit"` so the log shipper can route them to the append-only audit store.

### 15.2 Health and readiness probes

- [ ] `GET /api/health` returns `200` (healthy) or `503` (degraded) with `uptimeSeconds`, `memory` (`rssBytes`, `heapUsedBytes`, `rssMb`, `heapUsedMb`), `build` (`serviceVersion`, `commitSha`, `buildTimestamp`, `nodeVersion`, `runtimeProfile`), `catalogCache` hit/miss stats, datastore summary and integration modes.
- [ ] `GET /api/health/ready` performs a **non-mutating** read of the active datastore and returns `200` / `status: "ready"` when it succeeds, or `503` / `status: "not_ready"` with the fixed code `datastore_unreadable` (never a driver message or filesystem path).
- [ ] Both probes send `Cache-Control: no-store, no-cache, must-revalidate` and are excluded from any CDN cache rule.
- [ ] Point an external uptime monitor (Cloudflare Health Checks, UptimeRobot, Better Stack) at `https://electromart.in/api/health/ready` every 60s; alert after 2 consecutive failures.

### 15.3 Automated database backups

- [ ] `npm --prefix backend run backup:db` writes `backend/backups/runs/<timestamp>-<provider>/` containing `db.json` + `db.json.bak` (JSON provider) or the SQLite database plus `-wal`/`-shm` (SQLite provider), a compatibility snapshot when enabled, SHA-256 checksums and an updated `backup-manifest.json`.
- [ ] Integrity is verified before success is reported: JSON must parse, SQLite must start with the 16-byte `SQLite format 3\0` header, and every artefact must be non-empty. A failure exits non-zero with `BACKUP_VERIFICATION_FAILED` and the per-file report.
- [ ] Retention keeps the newest **14** snapshots (`BACKUP_RETENTION_MAX_BACKUPS`, default 14) and prunes runs older than `BACKUP_RETENTION_MAX_AGE_DAYS` (default 14 days); `backend/backups/` and `backups/` are gitignored.
- [ ] Daily cron on the API host:
  ```cron
  15 2 * * * cd /srv/electromart/backend && /usr/bin/npm run backup:db >> /var/log/electromart-backup.log 2>&1
  ```
- [ ] Off-site copy: sync `backend/backups/` to encrypted object storage (S3/GCS) with a lifecycle of at least 30 days; the local 14-snapshot window is not a disaster-recovery strategy on its own.
- [ ] Weekly restore drill: `npm --prefix backend run job:backup:restore-drill` (or `job:restore:drill`) restores into a scratch directory and records RTO/RPO; never restore over the live `db.json`.

### 15.4 Alerting and dashboards

- [ ] Ship JSON logs to the aggregator and alert on: `level:error` rate above 1% over 5 minutes, any `http_error`, any `BACKUP_VERIFICATION_FAILED`, and a `/api/health/ready` 503.
- [ ] Scrape or poll `GET /api/metrics`; alert when `requests.errorRateLastFiveMinutes` exceeds 2% or `requests.duration.maxMs` exceeds 2000ms.
- [ ] Run `npm --prefix backend run job:alerts:check` on a 5-minute cron so incident hooks fire even when nobody is watching the dashboard.
- [ ] Dashboard panels: request rate, p95 latency, 4xx/5xx split, catalog cache `hitRate`, process RSS/heap, and **backup age** (alert if the newest manifest entry is older than 26 hours).

### 15.5 Final Phase 76 gates

- [ ] `backend/tests/phase76-observability.test.js` → PASS (10 tests: redaction, health/readiness, backup integrity, retention, CLI parsing).
- [ ] `node scratch/run_all_tests.js` → **108/108**, `npm --prefix backend run test:unit` → **229/229**, `npm run smoke:baseline:verify` → **13/13**, brand safety → **PASS**.

---

## 16. Final Launch Day Execution & Rollback Runbook / अंतिम लॉन्च-दिवस निष्पादन एवं रोलबैक रनबुक (Phase 77)

### 16.1 Release gate (run before every production deploy)

- [ ] `npm --prefix backend run preflight:prod` → **PASS** with zero failures on the production host. Run `preflight:prod:audit` first against a dev `.env` to inspect findings without changing the exit code.
- [ ] Preflight confirms `NODE_ENV=production`, strong `JWT_SECRET` / `PII_ENCRYPTION_KEY` / `OTP_HASH_PEPPER`, public HTTPS `PUBLIC_STORE_BASE_URL` + `PUBLIC_API_BASE_URL` (the API URL must end in `/api`), a non-empty HTTPS `CORS_ALLOWED_ORIGINS`, `PAYMENT_PROVIDER=razorpay` with live `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET`, real delivery channels (or an explicitly accepted warning), `ALLOW_PASSWORD_AUTH_FALLBACK=false`, and a readable `db.json` (the check is read-only and never calls `writeDb`).
- [ ] `node scratch/run_all_tests.js` → **108/108**, `npm --prefix backend run test:unit` → **236/236**, `npm run smoke:baseline:verify` → **13/13**, `node scratch/test-brand-safety-and-legal-compliance.js` → **PASS**.
- [ ] `backend/tests/phase77-launch-smoke.test.js` passes: health/readiness, security headers, strict CORS, sitemap/robots, cached catalogue, price-tamper rejection, valid order persistence/lookup, admin lockout + 2FA.

### 16.2 Launch-day execution order (T-0)

- [ ] **T-60 min:** freeze merges to `main`; confirm the release commit SHA and tag. Record the SHA in the incident channel.
- [ ] **T-45 min:** `npm --prefix backend run backup:db` — verify the manifest checksum and copy the snapshot off-site.
- [ ] **T-30 min:** deploy the backend, then wait for `GET /api/health` → `200` and `GET /api/health/ready` → `200` (`status: "ready"`).
- [ ] **T-20 min:** deploy the frontend/CDN; confirm `GET /sitemap.xml`, `GET /robots.txt` and `GET /api/products` return `200` with the expected cache headers.
- [ ] **T-10 min:** real-device smoke: home → product → add to cart → checkout (COD and one prepaid sandbox order) → order confirmation → order lookup. Confirm `X-Request-Id` is present on every response.
- [ ] **T-0:** announce go-live; watch error rate, p95 latency, health/readiness and backup age on the dashboard for 30 minutes.

### 16.3 Rollback triggers and procedure

- [ ] **Trigger:** `/api/health/ready` returns `503` for 2 consecutive minutes, error rate > 2% for 5 minutes, price-tamper false positives, payment capture failures, or any confirmed data corruption.
- [ ] **Step 1:** stop new traffic (CDN maintenance page or load-balancer drain); do not delete logs.
- [ ] **Step 2:** redeploy the previous known-good commit/tag; never edit code directly on the production host.
- [ ] **Step 3:** if the datastore is affected, restore the newest verified backup into a scratch path, validate JSON/SQLite integrity, then swap it in — never restore over the live file in place.
- [ ] **Step 4:** re-run `preflight:prod` and the health/readiness probes; confirm green before re-enabling traffic.
- [ ] **Step 5:** capture the incident timeline (commit SHA, symptoms, rollback time, data impact) and open a follow-up with a regression test.

### 16.4 Sign-off

- [ ] Release manager, backend owner and frontend owner sign the launch record with the commit SHA, preflight result, test totals (**344/344**) and backup snapshot id.
- [ ] Post-launch: keep the previous release deployed-ready for 72 hours and keep the daily backup cron plus the readiness monitor active.

---

## 17. Zero-Cost Render Free Tier Deployment Guide & Keep-Alive / शून्य-लागत Render फ्री टियर डिप्लॉयमेंट गाइड (Phase 78)

### 17.1 What the free blueprint gives you

- [ ] One Render **Web Service** on `plan: free`, `runtime: node`, no custom domain, no persistent disk, no paid add-on.
- [ ] The same Node process serves the storefront (`/index.html`, `/products.html`, CSS/JS/SVG) **and** `/api/*`; `render.yaml` uses `npm --prefix backend ci` + `npm --prefix backend start`.
- [ ] Public URLs: `https://electromart-k4oy.onrender.com`, API `https://electromart-k4oy.onrender.com/api`, sitemap `https://electromart-k4oy.onrender.com/sitemap.xml`, robots `https://electromart-k4oy.onrender.com/robots.txt`.
- [ ] `https://electromart.in` stays the canonical fallback in code; the free subdomain is supplied entirely through environment variables.
- [ ] Free instances **sleep after ~15 minutes of inactivity** and wake with a 30–60 second cold start. The free plan includes ~750 instance hours/month — enough for one always-on service.

### 17.2 Step-by-step deployment (₹0)

- [ ] Push `main` (with `render.yaml`, `backend/.env.production.example`, and the committed `backend/package-lock.json`).
- [ ] Generate three secrets locally:
  ```bash
  node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"  # JWT_SECRET
  node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"     # PII_ENCRYPTION_KEY
  node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"        # OTP_HASH_PEPPER
  ```
- [ ] Render Dashboard → **New → Blueprint** → connect `Electronic-Store` → apply the root `render.yaml`.
- [ ] Enter the three secrets plus `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` when prompted (`sync: false`). Phase 129 safe default: the free blueprint keeps `PAYMENT_PROVIDER=simulated`; do **not** switch to live `razorpay` on the ephemeral free plan. Complete the persistent-datastore/live-payment gate in Section 17.9 first.
- [ ] Do **not** set `PORT`; Render injects it and `server.js` binds `process.env.PORT || 3000` on `0.0.0.0`.
- [ ] Wait for the build (`npm --prefix backend ci`) and the readiness probe `/api/health/ready` to turn green.
- [ ] Open `https://electromart-k4oy.onrender.com/` — the storefront must render from the same service; then check `/api/health`, `/api/products`, `/sitemap.xml`, `/robots.txt`.
- [ ] Copy the values from `backend/.env.production.example` into the Render Environment tab, replacing every `replace-with-strong-secret` / `changeme` placeholder. `backend/.env` must never be committed or copied to the server.
- [ ] Optional gate: export the same values locally and run `npm --prefix backend run preflight:prod`; all URL, CORS, secret and datastore checks must pass before announcing the URL.

### 17.3 Free-tier data and backup reality

- [ ] The free plan has an **ephemeral filesystem**: `backend/src/data/db.json` resets on every deploy, restart, or sleep/wake cycle. Treat the free URL as a demo/QA environment, not the system of record for paid orders.
- [ ] Before any deploy, download the current `db.json` (or a `backup:db` snapshot) from the repo/dashboard so orders are not lost.
- [ ] For durable production orders, either attach a paid persistent disk or point `DB_PROVIDER` at an external managed database — both are outside the ₹0 constraint.
- [ ] Never enable `ALLOW_SEEDED_DEMO_USERS=true` on the public URL; the blueprint keeps it `false`.

### 17.4 Keep-alive tips (avoid cold starts)

- [ ] Create a free HTTP monitor (UptimeRobot, cron-job.org, Better Stack) pinging `https://electromart-k4oy.onrender.com/api/health/ready` every **10–14 minutes**. One 24/7 free service stays within the ~750-hour monthly allowance.
- [ ] Alternative: a GitHub Actions `schedule` workflow every 14 minutes that curls the readiness URL; note GitHub disables scheduled workflows after 60 days of repository inactivity.
- [ ] Keep the ping lightweight (GET only) and alert after 2 consecutive failures so a real outage is not hidden by the keep-alive.
- [ ] A sleeping instance still serves the first request after a cold start; static assets are cached by the browser, but the first `/api/*` call may take 30–60 seconds.

### 17.5 Troubleshooting checklist

- [ ] **Port scan fails:** confirm `PORT` is not set manually and the service starts with `npm --prefix backend start`; `server.js` must log `backend_server_started` with the injected port.
- [ ] **Build fails on `npm ci`:** confirm `backend/package-lock.json` is committed and `backend/package.json` is unchanged.
- [ ] **403 on the storefront/API:** set `CORS_ALLOWED_ORIGINS=https://electromart-k4oy.onrender.com` (no trailing slash) and `PUBLIC_STORE_BASE_URL` to the same origin.
- [ ] **Sitemap shows onrender.com:** expected on the free tier; set `PUBLIC_STORE_BASE_URL` to the final public domain only when a custom domain is added.
- [ ] **Health is 503:** check `/api/health` for the failing dependency; a missing `JWT_SECRET` or unreadable datastore degrades the probe by design.

### 17.6 Final Phase 78 gates

- [ ] `backend/tests/phase78-deploy-artifacts.test.js` → PASS (free blueprint, env template, Render origin, sitemap/robots, preflight, static guard).
- [ ] `node scratch/run_all_tests.js` → **108/108**, `npm --prefix backend run test:unit` → **245/245**, `npm run smoke:baseline:verify` → **13/13**, brand safety → **PASS**.

### 17.7 Scale, cold-start & telemetry resilience (Phase 123)

- [ ] **SQLite durability:** with `DB_PROVIDER=sqlite`, startup enables WAL mode, `synchronous=NORMAL`, `foreign_keys=ON`, `wal_autocheckpoint=1000` and configurable `SQLITE_BUSY_TIMEOUT_MS` (default 5000). Target paths are validated to `.sqlite`/`.sqlite3`/`.db` regular files inside the data directory; protected config/JSON basenames are rejected. Graceful close runs `PRAGMA wal_checkpoint(TRUNCATE)` before closing.
- [ ] **Non-mutating durability health:** `/api/health` and `/api/health/ready` expose SQLite durability metadata (file/WAL/SHM presence and sizes, journal mode, `PRAGMA integrity_check`, sanitized error codes) via read-only probing; readiness errors stay `"datastore_unreadable"` and never echo filesystem paths or driver messages.
- [ ] **Safe JSON -> SQLite migration:** dry-run first with `npm --prefix backend run job:migrate:sqlite`; apply only after reviewing the summary with `npm --prefix backend run job:migrate:sqlite -- --apply --strict-normalization`. Same-file targets and protected/non-SQLite targets are refused; apply checkpoints WAL, verifies integrity and collection counts, then closes cleanly.
- [ ] **Bounded telemetry persistence:** `monitoring`, `webVitals`, `errorReports` and sanitized `notificationQueue` metadata persist to an atomically replaced `telemetry-state.json` (default 256 KB cap, debounced writes) only when persistence is explicitly enabled (`TELEMETRY_PERSISTENCE=enabled`, `TELEMETRY_STATE_PATH=...`) or in a production runtime profile. On free Render the filesystem is ephemeral, so treat this as cold-start continuity, not a system of record. Never store PII, destinations, emails, phone numbers or message bodies in telemetry state.
- [ ] **Cold-start restore:** `startServer()` restores persisted telemetry once before serving requests; corrupt or oversized telemetry files are ignored and overwritten only on the next valid snapshot. The storefront PWA shows a localized 11-language update banner when a new service worker activates and an offline saved-cart count/restore card on `offline.html` plus an offline notice on `cart.html`.
- [ ] **Keep-alive:** continue pinging `/api/health/ready` (read-only, cheap, outside rate limits) every 10-14 minutes from a free monitor; verify `/api/health` reports `coldStart` metadata and sanitized durability status after a wake-up.

### 17.8 B2B corporate growth, festive bundles & attribution (Phase 124)

- [ ] **Corporate onboarding & seats:** `POST /api/corporate/growth/accounts` validates company name, GSTIN (`isValidGstinFormat`), email and Indian phone; duplicate GSTIN returns `409 GSTIN_ALREADY_REGISTERED`. Owners/admins manage up to 10 active seats; the owner seat is protected (`409 OWNER_SEAT_PROTECTED`) and revoked seats stay in history.
- [ ] **Credit-terms request flow:** owner/admin/finance roles submit INR requests (₹10,000-₹50,00,000, 15/30/45/60 days); pending duplicates return `409 CREDIT_TERMS_REQUEST_PENDING`. Only a 2FA-verified admin can approve (`POST /api/admin/b2b/growth/credit-terms/:id/approve`) or reject (`.../reject`), with every decision recorded in `adminAuditTrail` under category `b2b_growth`.
- [ ] **B2B tiered price-list CSV:** `GET /api/corporate/growth/price-list.csv` and admin `GET /api/admin/b2b/growth/price-list.csv` export active `b2b`, `b2c` or `all` catalog prices in INR (₹) with volume tiers, formula-injection neutralization (`escapeCsvCell`), `text/csv; charset=utf-8`, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`.
- [ ] **Campaign/coupon attribution:** 2FA-gated `GET /api/admin/b2b/growth/attribution(.json|/summary)` derives ROI from revenue-eligible orders only (cancelled, refunded, returned, failed and RTO excluded), splits stacked coupon codes with the remainder assigned to the last code, returns INR totals (`grossRevenueInr`, `discountInr`, `netRevenueInr`, `revenuePerDiscountRupee`) and writes an audit entry.
- [ ] **Localized festive bundles:** `GET /api/corporate/growth/festive-bundles(.json)` serves three Diwali bundle definitions with localized names/taglines in all 11 Indian languages, matching `translations.js` `phase124` keys and pure ElectroMart branding.
- [ ] **Verification:** `node --test backend/tests/phase124-b2b-festive-growth.test.js`, full frontend/backend regression, security audit, brand-safety scan and read-only Render post-deploy summary all pass.

### 17.9 CI, deployment truth & safe shutdown (Phase 129)

- [ ] **Free-tier live-payment gate:** `render.yaml` defaults `PAYMENT_PROVIDER=simulated` and `autoDeploy: true` is safe only for simulated demo traffic. Before taking live-payment orders, attach a persistent datastore (paid persistent disk or external managed database), review/disable `autoDeploy` on the ephemeral plan, set live Razorpay secrets, and pass `npm --prefix backend run preflight:prod`.
- [ ] **Container build order:** `Dockerfile` copies `backend/package*.json` to `./backend/`, runs `npm --prefix backend ci --omit=dev`, then copies `backend/`; never use `npm install` in the image.
- [ ] **graceful shutdown:** `server.js` handles `SIGTERM` and `SIGINT` once by stopping all background schedulers (including the Phase 133A privacy retention scheduler), closing HTTP connections, draining in-flight write locks, checkpointing/closing SQLite WAL, and exiting non-zero if cleanup fails.
- [ ] **PR/push CI gates:** `.github/workflows/release-guardrails.yml` runs `npm run verify:hygiene`, `npm run test:frontend`, backend `npm run test:unit`, `npm run test:contracts:sqlite`, `npm run test:contracts:razorpay`, `npm --prefix backend run security:audit`, and `npm run test:brand-safety` on `pull_request` and `push`.
- [ ] **Current verified baseline:** 142 frontend suites and 81 backend test files (553 backend unit tests); `npm run test:regression` is the centralized 4-gate command. Historical section numbers above are preserved as phase history only.
- [ ] **Protected-file truth:** `backend/src/data/db.json` and `db.json.bak` are tracked in git history; never modify them, and follow `docs/PHASE-127-SECURITY-REMEDIATION-RUNBOOK.md` for controlled remediation. `backend/.env`, `opencode.json` and `openconfig.json` stay untouched.
- [ ] **Read-only deployed check:** `npm --prefix backend run security:audit:live -- --url https://electromart-k4oy.onrender.com` plus `npm run release:summary:postdeploy` confirm the deployed health without writing data.

### 17.10 Persistent SQLite, blueprint split & offsite backup/restore (Phase 130)

- [ ] **Blueprint split:** keep free/demo `render.yaml` on `APP_RUNTIME_ENV=staging`, `PAYMENT_PROVIDER=simulated`, `DB_PROVIDER=json`, `SQLITE_NORMALIZATION_MODE=compat`, free plan, no disk and `autoDeploy: true`. Deploy live production only from `render.production.yaml` (paid plan, `autoDeploy: false`, `/var/data` persistent disk, `DB_PROVIDER=sqlite`, `SQLITE_NORMALIZATION_MODE=strict`, `SQLITE_DB_PATH=/var/data/electromart.sqlite`, `BACKUP_ROOT_DIR=/var/data/backups`, `STRICT_LIVE_DELIVERY=true`, `PAYMENT_PROVIDER=razorpay`, all secrets `sync: false`).
- [ ] **Live delivery preflight:** production preflight hard-fails non-live test Razorpay keys and, when `STRICT_LIVE_DELIVERY=true`, fails simulated/disabled OTP/notification modes. Live Twilio (phone/SMS/WhatsApp) and SendGrid/SMTP (transactional email) credentials must be configured.
- [ ] **Strict SQLite readiness:** `paymentIdempotencyIntents` (`payment_idempotency_intents`) and `paymentOutbox` (`payment_outbox`) are managed SQLite tables. Only the explicit non-financial `phoneVerification` allowlist may fall back into `app_state`; unknown keys fail closed with `SQLITE_NORMALIZATION_INCOMPLETE`.
- [ ] **Migration dry-run then cutover:** run `npm --prefix backend run job:migrate:sqlite -- --strict-normalization` (isolated simulation with integrity/parity, no target file) before `--apply --strict-normalization` (pre-cutover JSON backup, parity/integrity/durability verification).
- [ ] **Encrypted offsite backup:** configure `BACKUP_OFFSITE_PROVIDER` (`r2`/`s3`/`gcs`/`s3-compatible`), bucket, endpoint, region, prefix, access key id/secret and `BACKUP_OFFSITE_RETENTION_DAYS=30`. Uploads use `x-amz-server-side-encryption: AES256` and `x-amz-meta-sha256`, verify remote HEAD size/checksum, write a remote manifest, and prune expired remote objects.
- [ ] **Remote restore drill:** run `npm --prefix backend run job:restore:drill -- --from-offsite` (or `--backup-id=<id>`) and confirm `source: "offsite"`, checksum verification and smoke parity; tampered artifacts must fail closed with a checksum/verification error.
- [ ] **Backup freshness alert:** `ALERT_BACKUP_MAX_AGE_HOURS=26`; a latest backup older than 26 hours must raise the `backup-stale` alert and link to the backup runbook. Run the scheduled alert policy check with the backup manifest.
- [ ] **Verification:** `node --test backend/tests/phase130-persistent-datastore-dr.test.js` plus full frontend/backend regression, security audit, brand-safety scan and read-only Render verification pass.

### 17.11 Razorpay sandbox E2E, dispute handling & lean daily reconciliation (Phase 131)

- [ ] **Sandbox E2E:** `node --test backend/tests/phase131-razorpay-reconciliation.test.js` proves order -> intent -> checkout signature verify -> `payment.captured` webhook -> paid order -> invoice readiness, failed-payment cancellation with inventory release, gateway timeout retry, duplicate webhook replay (`409 WEBHOOK_REPLAY_DETECTED`), out-of-order refund handling and partial/full refunds in isolated fixtures only.
- [ ] **Environment key policy:** staging may use `rzp_test_` keys for sandbox testing; production runtime validation and `npm --prefix backend run preflight:prod` hard-fail any `rzp_test_` key and require `rzp_live_` keys.
- [ ] **Canary rollout controls:** set `PAYMENT_CANARY_KILL_SWITCH=true` for emergency stop, `PAYMENT_CANARY_ENABLED=false` to disable online payments, `PAYMENT_CANARY_ALLOWLIST` for explicit order/user cohorts, `PAYMENT_CANARY_PERCENT` for deterministic percentage rollout, `PAYMENT_CANARY_MAX_ORDER_INR` for a per-order cap and `PAYMENT_CANARY_DAILY_CAP_INR` for the daily INR cap. Blocked intents return `503` with the matching `PAYMENT_CANARY_*` code; rollback by enabling the kill switch/feature-off flag or rolling back to the previous stable release.
- [ ] **Disputes and failed refunds:** `payment.dispute.created`, `payment.dispute.updated`, `payment.dispute.closed` and `refund.failed` webhooks flag the payment/order for dispute or refund review and append an `adminAuditTrail` entry. Seller Central admins with 2FA resolve disputes via `PATCH /api/admin/payments/disputes/:paymentId/resolve` and acknowledge refund failures via `POST /api/admin/payments/refund-failures/:paymentId/acknowledge`.
- [ ] **Settlement webhook is record-only:** `settlement.processed` stores settlement metadata on the webhook event without calling any Settlement API automation; finance reconciles settlements manually.
- [ ] **Daily reconciliation:** admin-2FA `GET /api/admin/payments/reconciliation?date=YYYY-MM-DD&format=json|csv` compares orders against captured and refunded payments, flags mismatches and writes a `payment_reconciliation_mismatch_alert` audit entry when issues exist.
- [ ] **Redacted smoke harness:** `npm --prefix backend run smoke:razorpay` (also import-safe `runRazorpaySandboxE2E`) refuses non-`rzp_test_` keys, redacts secrets and key previews, and verifies gateway order/payment plus checkout/webhook signatures.
- [ ] **Verification:** Phase 131 contract plus full frontend/backend regression, security audit, brand-safety scan and read-only Render checks pass.

### 17.13 Ops alerting & DPDP/GDPR privacy hardening (Phase 133A)

- [ ] **Private metrics probe:** `/api/metrics` remains admin-only (`401` anonymous, `403` customer, `200` admin). The alert checker uses the direct internal `getMetricsSnapshot()` by default, or remote mode with `ALERT_METRICS_PROBE_MODE=remote` plus the private-token header `x-em-internal-token` matching `ALERT_INTERNAL_SERVICE_TOKEN`; never publish `/api/metrics` or embed the token in client code.
- [ ] **Outbound alert delivery & drill:** configure Slack `ALERT_SLACK_WEBHOOK_URL`, Discord `ALERT_DISCORD_WEBHOOK_URL`, generic `ALERT_WEBHOOK_URL`/`ALERT_WEBHOOK_URLS` and/or SMTP (`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_EMAIL`, `ALERT_EMAIL_RECIPIENTS`). Payloads are redacted; retries use exponential backoff and exhausted payloads are persisted to `ALERT_DEAD_LETTER_FILE` (Dead-Letter). Run `npm --prefix backend run job:alerts:drill` and confirm `ok: true` / `failedCount: 0`.
- [ ] **Operations alert coverage:** confirm rules and runbook anchors for `payment-failure-detected`, `payment-webhook-failure-detected`, `payment-reconciliation-mismatch`, `payment-dispute-open`, `backup-stale` (>26h), `restore-drill-failed`, `sqlite-integrity-failed`, `sqlite-wal-failed`, `disk-usage-high`, `backend-readiness-failed` and `backend-http-error-rate-high` in `PRODUCTION-INCIDENT-RUNBOOK.md`.
- [ ] **Data subject rights:** signed-in customers use `GET /api/privacy/export` (IDOR-safe, `Cache-Control: no-store`, redacted) and OTP-step-up `POST /api/privacy/delete/otp` + `POST /api/privacy/delete`; deletion anonymizes PII, bumps `sessionVersion` and retains anonymized statutory GST/order records for 8 years.
- [ ] **Consent, grievance & retention:** `GET/POST /api/privacy/consent` records version `dpdp-gdpr-2026.1` in `privacy_audit_log`; `GET/POST /api/privacy/grievance` and admin `GET/PATCH /api/privacy/admin/grievances/:id` enforce ownership and 48 hours / 15 days SLAs; `npm --prefix backend run job:privacy-retention` defaults to dry-run (use `-- --apply` after review).
- [ ] **Compliance docs & i18n:** `docs/DPDP-GDPR-COMPLIANCE.md` covers the DPDP Act 2023 / GDPR mapping, Processor DPA Checklist, Breach Notification workflow and Retention Purge; `privacy.html` server controls ship with 11-language `p133_*` labels in `translations.js`; verify with `node --test backend/tests/phase133-observability-privacy.test.js` plus full regression, security audit, brand-safety scan and read-only Render checks.

### 17.12 Canonical GST pricing snapshot & invoice reconciliation (Phase 132)

- [ ] **Frozen snapshot:** new orders persist `pricingSnapshot` (`schemaVersion: 132.1`, `taxPolicyVersion: GST-IN-2026.1`, integer paise and SHA-256 `snapshotHash`) built by `backend/src/lib/orderPricingSnapshot.js`; verify every invoice is reproducible from the snapshot and `GET /api/invoices/:id?rejectDrift=true` returns `409 INVOICE_DRIFT_DETECTED` on declared mismatch and `409 INVOICE_SNAPSHOT_HASH_MISMATCH` on tampering.
- [ ] **Legacy fallback & backfill:** historical orders without snapshots keep Phase 81/104/114/119/125 invoice figures and report `reconciliation.source: "legacy_fallback"`; `planPricingSnapshotBackfill` remains dry-run by default before any `--apply` backfill.
- [ ] **Credit notes & retention:** refund settlements create immutable `CN-<orderId>-<caseId|refundId|FULL>` GST credit notes in `creditNotes` (`credit_notes` SQLite table) referencing `originalSnapshotHash` without mutating the original invoice or snapshot; retain invoices, credit notes and snapshots for **8-year retention** (see `docs/GST-COMPLIANCE.md`).
- [ ] **Invoice UI & i18n:** `invoice.html`/`invoice.js` render canonical breakdown rows (taxable value, product coupon, shipping coupon, loyalty, ElectroMart Coins, exchange, protection plan, CGST/SGST/IGST, shipping, grand total) in INR with 11-language `p132_*` labels.
- [ ] **Verification:** `node --test backend/tests/phase132-gst-invoice-reconciliation.test.js` plus full frontend/backend regression, security audit, brand-safety scan and read-only Render checks pass.

### 17.14 Checkout/B2B UX & accessibility polish (Phase 133B)

- [ ] **Unified INR breakdown:** cart, checkout and invoice pages render product value, protection plan, coupon/loyalty/ElectroMart Coins/exchange discounts, shipping, CGST/SGST/IGST split and grand total from the frozen pricing snapshot with 11-language `p133b_*` labels.
- [ ] **B2B capture & validation:** checkout validates 15-character GSTIN, captures registered company name, PO number, billing address, bulk-invoice request and corporate credit terms (15/30/45/60 days, pending approval), sends `corporateDetails` with the order and mirrors company/PO/credit terms/payment terms on the invoice.
- [ ] **Online payment retry/resume:** failed or closed online payments preserve the pending order context (`electromart_pending_gateway_order_v1`), display the assertive `paymentRetryPanel` live region and retry/resume with the same order id and idempotency key; successful orders clear the pending context and never create duplicate orders.
- [ ] **Mobile/RTL/a11y:** cart/checkout/invoice CSS keeps mobile breakpoints, `[dir="rtl"]` layout rules, `:focus-visible` outlines, 44px touch targets and `prefers-reduced-motion` support; `invoiceMessage` is a `role="status" aria-live="polite"` region and checkout payment/OTP notices are announced.
- [ ] **Verification:** `Phase 133B` contract `node --test backend/tests/phase133b-checkout-b2b-ux.test.js` and `node scratch/test-phase133b-checkout-b2b-ux.js`, plus 142 frontend suites, 81 backend test files (553 backend unit tests), security audit, brand-safety scan and read-only Render checks pass.

---

## 18. Post-Launch Cyber Defense, Social Link Safety & Incident Response / लॉन्च-पश्चात साइबर सुरक्षा (Phase 80)

### 18.1 Content-Security-Policy & anti-clickjacking

- [ ] Every response carries a strict `Content-Security-Policy` (`backend/src/middleware/securityHeaders.js`): `default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, plus `upgrade-insecure-requests` in production.
- [ ] `script-src` allows only `'self'`, `https://checkout.razorpay.com` and the sha256 hashes of the inline blocks that ship in the repo (`backend/src/lib/cspHashes.js`). Any injected `<script>` — including a clickjacking payload injected through a social-media preview — has no matching hash and is refused.
- [ ] Third-party allowlist: images from Unsplash / Wix / placehold.co / QR Server / Google Cloud Storage, fonts from Google Fonts, Razorpay Checkout frames and API. No wildcard `*` origins.
- [ ] `style-src` and `script-src-attr` keep `'unsafe-inline'` **only** for the existing static `style="…"` attributes and inline `onclick` handlers — they can never execute an injected script block.
- [ ] Inline `on*` handlers rely on CSP Level 3 `script-src-attr` (Chrome/Edge 75+, Firefox 108+, Safari 15.4+); older engines block them while the core cart/checkout flows stay bound with `addEventListener`.
- [ ] After any release that edits inline `<script>` code, confirm the CSP still matches: `node -e "console.log(require('./backend/src/middleware/securityHeaders').buildContentSecurityPolicy({NODE_ENV:'production'}))"`.
- [ ] `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` and `Referrer-Policy: strict-origin-when-cross-origin` remain on every response; HSTS only on HTTPS profiles.

### 18.2 Sliding-window rate limits (`backend/src/middleware/rateLimiter.js`)

| Scope | Budget | Where |
|---|---|---|
| `auth` | 10 requests / 15 min / IP | `/api/auth/*` (OTP, login, password reset) |
| `checkout` | 20 requests / 10 min / IP | `/api/orders*`, `/api/payments*` |
| `general` | 120 requests / 1 min / IP | every other `/api/*` route |

- [ ] Blocked callers receive `429` with `code: "RATE_LIMIT_EXCEEDED"`, a `Retry-After` header and `X-RateLimit-*` counters.
- [ ] Each blocked window appends one `securityAuditLog` entry (`eventKey: "rate_limit_exceeded"`) with scope, path, limit and IP — never a password, OTP, token or request body.
- [ ] Health probes (`/api/health`, `/api/health/ready`) stay outside the limiter so uptime monitors and Render keep-alives never trip it.
- [ ] Multi-instance deployments must inject a shared store into `createRateLimiter({ store })` (e.g. Redis implementing `hit(key, { windowMs, max, now })`) so limits stay global; the default in-memory store is bounded and per-instance.
- [ ] Alert when `securityAuditLog` shows repeated `rate_limit_exceeded` entries for one IP (> 3 windows in an hour) — treat as a credential-stuffing or scraping wave.

### 18.3 IDOR / ownership enforcement

- [ ] `GET /api/orders/:id`, cancel/return OTP, cancellation, after-sales and `GET /api/invoices/:id` all call `canAccessOrderResource` (`backend/src/lib/resourceOwnership.js`).
- [ ] The signed-in JWT user id must match `order.userId`, or the account email must match the order owner email (legacy/guest records). A verified `role === "admin"` token bypasses the check.
- [ ] Mismatches return `403 FORBIDDEN_RESOURCE_ACCESS` — never the other shopper's order, totals or address.
- [ ] `GET /api/invoices/:id` is answered with `Cache-Control: no-store` so tax paperwork is never cached by a proxy or CDN.
- [ ] `PATCH /api/auth/profile` rejects any foreign `userId` / `user_id` / `id` claim with the same 403 code.
- [ ] Re-run the cross-user probes after every release: owner 200, second customer 403, anonymous 401.

### 18.4 Open-redirect / social-link safety

- [ ] `backend/src/lib/safeRedirect.js` and the browser mirror `safe-redirect.js` accept only relative internal paths (`/products.html`, `checkout.html?step=payment`, `/account.html#orders`).
- [ ] Rejected: `https://evil.example`, `//evil.example`, `/\evil.example`, `%2F%2Fevil.example`, `javascript:…`, `vbscript:…`, `data:…`, CRLF-injected targets and anything containing a backslash.
- [ ] Login, Register, Social sign-in and Admin sign-in read `?redirect=` only through `ElectroMartSafeRedirect`; unsafe values fall back to `index.html` and never navigate.
- [ ] `GET /api/auth/redirect-check?next=…` returns `{ safe, target }` for server-side validation and QA.
- [ ] Marketing/social posts must link to canonical `https://electromart-k4oy.onrender.com/...` URLs only; never pass `redirect=` values sourced from user input into emails or social previews.

### 18.5 Payment webhook replay & signature verification

- [ ] Razorpay webhooks verify `x-razorpay-signature` with HMAC-SHA256 and `crypto.timingSafeEqual` (`backend/src/lib/razorpayGateway.js`); a bad or missing signature returns `400 WEBHOOK_SIGNATURE_INVALID`.
- [ ] A repeated `x-razorpay-event-id`, or a byte-identical signed payload under a rotated event id, is refused with `409 WEBHOOK_REPLAY_DETECTED` and recorded in `paymentWebhookEvents` for forensics.
- [ ] Never disable the replay guard to "fix" a stuck payment: reconcile the order through `/api/admin` and the Razorpay dashboard instead.
- [ ] Rotate `RAZORPAY_WEBHOOK_SECRET` immediately if the dashboard shows deliveries from an unknown source.

### 18.6 Incident response quick playbook

- [ ] **Suspected XSS / injected script:** confirm the CSP header is intact, search the deployed HTML for unhashed `<script>` blocks, remove the injection, then rotate `JWT_SECRET` only if a session token may have leaked.
- [ ] **Credential stuffing / OTP abuse:** watch `429 RATE_LIMIT_EXCEEDED` volume; block the offending IP range at the Render/Cloudflare edge, then force `logout-all` for targeted accounts.
- [ ] **IDOR probe found a leak:** capture the `403 FORBIDDEN_RESOURCE_ACCESS` logs, verify no foreign order data was returned, and add a regression test before the next deploy.
- [ ] **Open redirect reported:** confirm the client fell back to `index.html`, grep the repo for any new raw `location.href = params.get(...)` pattern, and patch it to use `ElectroMartSafeRedirect`.
- [ ] **Webhook replay / payment spoofing:** verify `paymentWebhookEvents` shows `outcome: "webhook-replay"`, confirm no duplicate capture, and reconcile the ledger before re-enabling deliveries.
- [ ] Record every incident with UTC timestamps, request IDs (`X-Request-Id`), affected accounts and the exact mitigation commit SHA.

### 18.7 Final Phase 80 gates

- [ ] `backend/tests/phase80-cyber-hardening.test.js` → PASS (CSP, 429 limits + audit, IDOR, open redirect, webhook signature/replay, docs).
- [ ] `node scratch/run_all_tests.js` → **108/108**, `npm --prefix backend run test:unit` → **260/260**, `npm run smoke:baseline:verify` → **13/13**, brand safety → **PASS**.

---

## 19. GST Tax Invoice & Live Shipment Tracking / जीएसटी टैक्स इनवॉइस व लाइव शिपमेंट ट्रैकिंग (Phase 81)

### 19.1 GST invoice (ElectroMart only)

- [ ] `GET /api/invoices/:id` (और `INV-<orderId>` रूप) owner को ही GST पेलोड देता है; किसी और उपयोगकर्ता का अनुरोध Phase 80 का `403 FORBIDDEN_RESOURCE_ACCESS` IDOR गार्ड पाता है।
- [ ] Invoice header में seller of record **ElectroMart Retail Pvt. Ltd.**, GSTIN **07ABCDE1234F1Z5**, PAN **ABCDE1234F**, दिल्ली (राज्य कोड 07) और place of supply दिखता है — किसी third-party marketplace का नाम कहीं नहीं।
- [ ] HSN/SAC category-aware है: मोबाइल/स्मार्टफोन → `8517`, लैपटॉप/नोटबुक/कंप्यूटर/टैबलेट → `8471`; item का `hsnCode`/`hsnSac` या product का `hsnCode` पहले वरीयता पाता है।
- [ ] Tax split सही है: same-state (दिल्ली → दिल्ली) पर CGST 9% + SGST 9%, अन्य राज्य पर IGST 18% — तीनों में से केवल एक जोड़ा भरा होता है।
- [ ] Line items में taxable value, CGST/SGST/IGST amount, shipping charges, INR grand total और amount-in-words (भारतीय numbering) मुद्रित होते हैं।
- [ ] `invoice.html?orderId=<id>&print=1` खुलते ही `window.print()` चलता है; `invoice.css` का `@media print` nav/header/footer/action bar छिपाकर A4 लेआउट देता है (`.no-print`)।
- [ ] `orders.html` और Seller Central दोनों से **Download / Print GST Invoice** बटन उपलब्ध है।

### 19.2 Shipment tracking chain

- [ ] Seller Central में स्थिति केवल **Confirmed → Packed → Shipped → Out for Delivery → Delivered** (और `cancelled`) क्रम में आगे बढ़ती है; `PATCH /api/admin/orders/:id/shipment` courier name, AWB, expected delivery date और note सहेजता है।
- [ ] गलत status, खाली tracking number और non-admin अनुरोध reject होते हैं (400/403)।
- [ ] हर status परिवर्तन `trackingEvents` में timestamp के साथ जुड़ता है और duplicate status एक बार ही दर्ज होता है।
- [ ] `orders.html` पर पाँच-चरणीय progress bar (10% → 30% → 60% → 85% → 100%), courier, tracking number, ETA और scan timeline दिखते हैं।
- [ ] legacy orders (जिनमें `trackingEvents` नहीं है) के लिए `statusHistory` से इवेंट्स व्युत्पन्न होते हैं, इसलिए पुराने ऑर्डर भी ट्रैकिंग दिखाते हैं।
- [ ] `tracking.html` वास्तविक `courierName` / `trackingNumber` / `estimatedDelivery` और backend इवेंट्स दिखाता है; मौजूदा 4-step milestone व्यवहार अपरिवर्तित है।

### 19.3 i18n और ब्रांड सुरक्षा

- [ ] `PHASE81_INVOICE_TRACKING_I18N` सभी 11 भाषाओं (`en, hi, ta, te, kn, ml, bn, mr, ur, pa, gu`) में हर नई लेबल देता है।
- [ ] सभी नए customer-visible स्ट्रिंग 100% ElectroMart ब्रांडेड हैं; `node scratch/test-brand-safety-and-legal-compliance.js` PASS।

### 19.4 Final Phase 81 gates

- [ ] `backend/tests/phase81-invoice-tracking.test.js` → **9/9 PASS** (GST split, HSN, IDOR, shipment chain, validation, legacy tracking, frontend contract)।
- [ ] `node scratch/test-amazon-phase81.js` → PASS।
- [ ] `node scratch/run_all_tests.js` → **109/109**, `npm --prefix backend run test:unit` → **269/269**, `npm run smoke:baseline:verify` → **13/13**, brand safety → **PASS** (कुल **378/378**)।

---

## 20. Server-Validated Promo Coupons & Cart Retention / सर्वर-सत्यापित प्रोमो कूपन व कार्ट रिटेंशन (Phase 82)

### 20.1 Coupon engine

- [ ] `backend/src/lib/couponEngine.js` हर coupon को `code`, `discountType` (`percent`/`flat`), `discountValue`, `minOrderAmount`, `maxDiscountCap`, `expiresAt`, `usageLimit`, `usedCount`, `active` के साथ सत्यापित करता है।
- [ ] `percent` coupon पर `maxDiscountCap` लागू होता है, `flat` coupon ठीक उतनी रुपये राशि घटाता है, और कोई भी discount subtotal + shipping से बड़ा नहीं हो सकता।
- [ ] expired, exhausted (`usedCount >= usageLimit`), inactive और unknown codes `400 INVALID_COUPON` पाते हैं; minimum order से नीचे `400 COUPON_MIN_ORDER` और "Add Rs X more" संदेश।
- [ ] लॉन्च ऑफ़र SAVE10, FREESHIP, WELCOME250, ELECTRO500, AUDIO15, LAPTOP1000, TECH100, PRIMEEXTRA पहले जैसे व्यवहार करते हैं; `db.coupons` अनुपस्थित होने पर भी पढ़ना सुरक्षित है (कोई `db.json` write नहीं)।

### 20.2 Validation endpoint & order integrity

- [ ] `POST /api/coupons/validate` प्रति IP 5 प्रयास/मिनट पर सख्ती से सीमित है; छठा प्रयास `429 RATE_LIMIT_EXCEEDED` + `Retry-After` पाता है।
- [ ] सफल response में server-calculated `discount`, `subtotal`, `shipping`, `tax` और `total` होते हैं; cart items भेजने पर catalogue की कीमतें उपयोग होती हैं।
- [ ] `POST /api/orders` coupon फिर से सत्यापित करता है: withdrawn/expired/swapped code → `400 INVALID_COUPON`; client द्वारा बदला गया discount/subtotal/total → `400 PRICE_TAMPER_DETECTED`।
- [ ] `usedCount` केवल सफल, persisted order पर बढ़ता है और `lastOrderId` दर्ज होता है; असफल order किसी coupon की usage नहीं बढ़ाता।

### 20.3 Seller Central coupon management

- [ ] `GET/POST/PATCH /api/admin/coupons` केवल `role: admin` + 2FA-verified session (`adminMfa` claim) को खुलते हैं; अन्यथा `403 ADMIN_2FA_SESSION_REQUIRED`।
- [ ] Duplicate code `409 COUPON_EXISTS`, अमान्य percent (>100) या खराब code format `400` with `errors[]`, अनजान code `404 COUPON_NOT_FOUND`।
- [ ] हर create/update `adminAuditTrail` में `coupon_created` / `coupon_updated` के रूप में दर्ज होता है।

### 20.4 Storefront promo box & abandoned cart

- [ ] `cart.html` और `checkout.html` पर **Apply Promo Code** बॉक्स है; Apply बटन `/api/coupons/validate` कॉल करता है और server संदेश/सही discount दिखाता है; backend अनुपलब्ध होने पर local mirror fallback चलता है।
- [ ] `app.js` non-empty cart को `electromart_abandoned_cart_v1` में `count`, `subtotal`, `createdAt`, `updatedAt` के साथ सहेजता है; खाली cart या order completion पर record हट जाता है।
- [ ] homepage पर dismissible **Items waiting in your ElectroMart cart** bar item count, subtotal और 1-click **Proceed to Checkout** दिखाता है; dismiss पूरे session के लिए छिपाता है।
- [ ] `PHASE82_COUPON_RETENTION_I18N` सभी 11 भाषाओं में उपलब्ध है और कोई third-party marketplace नाम customer-visible text में नहीं है।

### 20.5 Final Phase 82 gates

- [ ] `backend/tests/phase82-coupons-retention.test.js` → **10/10 PASS**।
- [ ] `node scratch/test-amazon-phase82.js` → PASS।
- [ ] `node scratch/run_all_tests.js` → **111/111**, `npm --prefix backend run test:unit` → **288/288**, `npm run smoke:baseline:verify` → **13/13**, brand safety → **PASS** (कुल **399/399**)।

---

## 21. 2FA Seller Analytics, Anomaly Detection & Lean-Launch Low-Stock Guard / 2FA सेलर एनालिटिक्स, एनोमली डिटेक्शन व लीन-लॉन्च लो-स्टॉक गार्ड (Phase 83)

### 21.1 2FA-protected analytics endpoint

- [ ] `GET /api/admin/analytics/summary` केवल valid token + `role: admin` + `adminMfa` 2FA सत्र को खुलता है; अन्यथा `401` / `403 ADMIN_2FA_SESSION_REQUIRED`।
- [ ] प्रत्येक response `Cache-Control: no-store` (और `Pragma: no-cache`) के साथ आता है — revenue और fraud data कभी cache नहीं होता।
- [ ] Router `/api/admin/analytics` generic `/api/admin` router से **पहले** माउंट है; non-admin कभी revenue data नहीं पाता।

### 21.2 Revenue, orders और trend

- [ ] `grossRevenue`, `netRevenue`, `cancelledRevenue`, `refundedRevenue`, `averageOrderValue` सही हैं; cancelled और refunded orders net revenue में कभी नहीं जुड़ते।
- [ ] `orders.byStatus` हर status का count देता है, `orders.active` केवल non-terminal orders गिनता है।
- [ ] `topProducts` केवल net revenue orders से revenue/quantity aggregate करता है।
- [ ] `revenueTrend7Days` में ठीक 7 slots और `revenueTrend30Days` में ठीक 30 daily slots हैं (UTC दिन), और cancelled orders किसी भी slot में नहीं आते।

### 21.3 Anomaly detection

- [ ] `cancellation_spike` तब flag होता है जब ≥30% orders cancelled हों या 24 घंटे में ≥3 cancellations हों।
- [ ] `refund_spike` तब flag होता है जब ≥20% orders refunded हों या 24 घंटे में ≥3 refunds हों।
- [ ] `high_value_order_burst` तब flag होता है जब ₹50,000+ के ≥3 orders 10 मिनट के भीतर आएं (card-testing fraud संकेत)।
- [ ] `security_attempt_spike` तब flag होता है जब 24 घंटे में ≥5 failed/blocked/tamper events `securityAuditLog` में हों; पुराने events (window के बाहर) कभी नहीं गिने जाते।
- [ ] `riskLevel` = `high` (कोई high-severity flag), `medium` (कोई flag), `normal` (कोई flag नहीं)।

### 21.4 Lean-launch stock और atomic oversell guard

- [ ] `stock === 2` = **healthy** (लॉन्च पर 2 units कोई alarm नहीं), `stock === 1` = **Last Unit Remaining** (`lowStockThreshold ?? 1`), `stock === 0` = **Out of Stock**।
- [ ] Per-product `lowStockThreshold: 2` सेट करने पर stock 2 भी last-unit माना जाता है; यह default `inventorySettings.defaultLowStockThreshold` को नहीं बदलता।
- [ ] `POST /api/orders` write lock के भीतर aggregated per-SKU stock check करता है: एक ही SKU की दो lines मिलकर oversell नहीं कर सकतीं और दो simultaneous buyers में केवल एक को `201` मिलता है, दूसरे को `409 OUT_OF_STOCK`।
- [ ] असफल stock check कभी product stock नहीं घटाता और कोई order persist नहीं होता।

### 21.5 Restock endpoint

- [ ] `PATCH /api/admin/products/:id/stock` 2FA session (`adminMfa`) मांगता है; बिना 2FA `403 ADMIN_2FA_SESSION_REQUIRED`, non-admin `403`, anonymous `401`।
- [ ] `stock` अनिवार्य non-negative integer है (`-1`, `1.5`, `"abc"`, `null` → `400 INVALID_STOCK_UPDATE` with `errors[]`); optional `lowStockThreshold` भी non-negative integer होना चाहिए।
- [ ] अनजान product `404 PRODUCT_NOT_FOUND` देता है; सफल update `product.stock`, `lowStockThreshold`, `status`, `previous` और `restored` लौटाता है।
- [ ] हर सफल restock `adminAuditTrail` में `product_stock_updated` (previousStock, stock, threshold, status, restored) के रूप में दर्ज होता है और `catalogCache.invalidate(...)` चलाता है ताकि storefront तुरंत नया stock देखे।

### 21.6 Seller Central insights panel

- [ ] `admin-dashboard.html` और `admin.html` दोनों **Sales & Security Insights** पैनल रेंडर करते हैं: gross revenue, net revenue, active orders, average order value, inventory alerts (quick restock input + Restock बटन) और anomaly list।
- [ ] `admin-insights.js` bearer token के साथ `/api/admin/analytics/summary` कॉल करता है, जवाब में `ADMIN_2FA_SESSION_REQUIRED` मिलने पर locked notice दिखाता है, और Restock पर `PATCH /api/admin/products/:id/stock` भेजता है।
- [ ] `admin-insights.css` existing ElectroMart palette में panel, last-unit/out-of-stock badges और restock controls को स्टाइल करता है; कोई new inline `<script>`/`<style>` नहीं (CSP hashes स्थिर)।
- [ ] `PHASE83_ANALYTICS_SECURITY_I18N` सभी 11 भाषाओं में पूरा है और कोई third-party marketplace नाम customer-visible text में नहीं है।

### 21.7 Final Phase 83 gates

- [ ] `backend/tests/phase83-analytics-security.test.js` → **9/9 PASS**।
- [ ] `node scratch/test-amazon-phase83.js` → PASS।
- [ ] `node scratch/run_all_tests.js` → **111/111**, `npm --prefix backend run test:unit` → **288/288**, `npm run smoke:baseline:verify` → **13/13**, brand safety → **PASS** (कुल **399/399**)।

---

## 22. Running Automated Defensive Security Audits / स्वचालित रक्षात्मक सुरक्षा ऑडिट चलाना (Phase 84)

> **Why this exists / उद्देश्य:** ElectroMart ships a self-contained, strictly non-destructive defensive security audit so every release can prove its hardening still holds — without touching production data. **Phase 84** in the roadmap; Phase 83 occupies Section 21, so this is the next free section number.

### 22.1 Two audit modes

- [ ] `npm --prefix backend run security:audit` → **Isolated in-process audit (default)**. Boots the real `createApp()` against an in-memory datastore (readDb/writeDb replaced before the Express app loads) — `backend/src/data/db.json` is never read or written.
- [ ] `npm --prefix backend run security:audit -- --url https://electromart-k4oy.onrender.com` (or the shortcut `npm --prefix backend run security:audit:live`) → **Remote live header & exposure probe**. Strictly read-only `GET` requests against a live URL.
- [ ] `--json` prints the machine-readable report; `--timeout <ms>` sets the remote per-request timeout (default 30000 ms, one retry on a cold-start timeout).

### 22.2 Isolated controls (12)

- [ ] **Security headers:** `Content-Security-Policy` (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`), `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera/microphone disabled).
- [ ] **HSTS:** `Strict-Transport-Security: max-age=31536000; includeSubDomains; preload` present in the production profile.
- [ ] **Readiness:** `GET /api/health/ready` answers `200` with `ok: true`.
- [ ] **Strict CORS:** untrusted `Origin: https://evil.example` → `403 CORS_ORIGIN_DENIED`; `https://electromart.in` → `200` with matching `Access-Control-Allow-Origin`.
- [ ] **Open-redirect blocking:** `/api/auth/redirect-check` rejects `https://evil.com`, `//evil.com` and `javascript:alert(1)` (safe:false, target `/`).
- [ ] **Admin analytics protection:** anonymous `401`, customer `403`, admin without 2FA `403 ADMIN_2FA_SESSION_REQUIRED`, 2FA admin `200` on `/api/admin/analytics/summary`.
- [ ] **Admin coupons protection:** anonymous `401`, admin without 2FA `403 ADMIN_2FA_SESSION_REQUIRED`, 2FA admin `200` on `/api/admin/coupons`.
- [ ] **IDOR — orders:** owner `200`, another shopper `403 FORBIDDEN_RESOURCE_ACCESS` on `/api/orders/:id`.
- [ ] **IDOR — invoices:** owner `200`, another shopper `403 FORBIDDEN_RESOURCE_ACCESS` on `/api/invoices/:id`.
- [ ] **Price tamper:** a client-edited order total is rejected with `400 PRICE_TAMPER_DETECTED`.
- [ ] **Rate limiting:** the 11th `/api/auth/me` request in the window answers `429 RATE_LIMIT_EXCEEDED` with `Retry-After` ≥ 1 s.
- [ ] **Static sensitive files:** `/backend/.env`, `/backend/src/data/db.json`, `/render.yaml` and `/package.json` answer `403`/`404` (never `200`).

### 22.3 Remote probe checks (5)

- [ ] **HTTPS transport:** the target URL uses `https://`.
- [ ] **HTTP → HTTPS redirect:** the `http://` variant answers `301`/`302`/`307`/`308` pointing at `https://…`.
- [ ] **Public security headers:** CSP, X-Frame-Options `DENY`, nosniff, Referrer-Policy, Permissions-Policy and HSTS on the HTML response.
- [ ] **Sensitive path exposure:** `/backend/.env`, `/backend/src/data/db.json` and `/render.yaml` are not publicly served.
- [ ] **Readiness status:** `GET /api/health/ready` answers `200` with `ok: true`.

### 22.4 Scorecard & exit codes

- [ ] Output is a clear PASS/FAIL table with one row per control, a category column, the detail, and a **security score percentage** (`passed / total`).
- [ ] Exit code **0** only when every control passes (100%); **1** when any defence regresses; **2** on a CLI usage error.
- [ ] The remote probe sends only read-only `GET`/`HEAD` requests with no body, no auth token, and stays within a handful of requests so it never trips rate limits or writes data.

### 22.5 Safety guarantees

- [ ] The isolated audit refuses to run if the Express app was already loaded in the process without the in-memory datastore stub.
- [ ] No production file is mutated: `backend/src/data/db.json`, `db.json.bak`, `backend/.env`, `opencode.json` and `openconfig.json` remain untouched; `stash@{0}` is preserved.
- [ ] `security-audit.js` comments and output use only ElectroMart branding.

### 22.6 Final Phase 84 gates

- [ ] `npm --prefix backend run security:audit` → **12/12 PASS (100%)**, exit code 0.
- [ ] `backend/tests/phase84-security-audit.test.js` → **10/10 PASS**.
- [ ] `node scratch/run_all_tests.js` → **111/111**, `npm --prefix backend run test:unit` → **298/298**, `npm run smoke:baseline:verify` → **13/13**, brand safety → **PASS** (कुल **409/409**)।

---

## 23. Loyalty Rewards Ledger & Wishlist Price-Drop Guard / लॉयल्टी रिवॉर्ड्स लेजर और विशलिस्ट प्राइस-ड्रॉप (Phase 85)

> **Why this exists / उद्देश्य:** ElectroMart loyalty points should be tamper-proof server-side value, and wishlist shoppers should immediately see when a saved item got cheaper. **Phase 85** adds an append-only points ledger plus saved-price detection without touching the existing demo loyalty hub.

### 23.1 Loyalty ledger & API

- [ ] `backend/src/lib/loyaltyLedger.js` keeps `db.loyaltyLedger[]` append-only with idempotency keys per `orderId`.
- [ ] Earn: 1 point per ₹100 spent is credited automatically (floor) when an order transitions to **Delivered** (admin `status` and `shipment` routes); duplicate delivery does not double-credit.
- [ ] Redeem: 1 point = ₹1; redemption is capped at **20% of order subtotal**; `POST /api/orders` validates and deducts inside the write lock, and only accepts `loyaltyPointsToRedeem` from the client.
- [ ] Tampering: client-claimed points/discount mismatches answer `400 PRICE_TAMPER_DETECTED`; insufficient balance answers `400 INSUFFICIENT_LOYALTY_POINTS`; over-cap answers the redemption-limit code.
- [ ] `GET /api/loyalty/balance` requires auth, returns `Cache-Control: no-store` with balance, lifetime earned, redeemed points and recent ledger entries; `GET /api/loyalty/balance/:userId` blocks foreign-user access with `403 FORBIDDEN_RESOURCE_ACCESS`.
- [ ] Customer cancel and admin cancel both refund redeemed points cleanly (idempotent per order).
- [ ] `backend/tests/phase85-loyalty-wishlist.test.js` covers ledger maths, idempotent earn, double-spend/insufficient rejection, cancel refund, IDOR and price tampering.

### 23.2 Wishlist price-drop & UI

- [ ] Wishlist stores a `savedPrice` snapshot per item in `electromart_wishlist_price_snapshots_v1` (plain ID array in `electromart_wishlist_v1` stays unchanged) from every add path: `products.js`, `product-detail.js`, `script.js`.
- [ ] When current catalog price < saved price, the wishlist card shows the translated **"Price Dropped by ₹X!"** callout with drop percentage; removing the item clears its snapshot.
- [ ] `account.html` shows a subtle **ElectroMart Loyalty Points** balance pill loaded from `/api/loyalty/balance`.
- [ ] `checkout.html` shows the loyalty balance pill and a 1-click **Redeem Points / Remove Points** action, shows the loyalty discount row and clamps points to the 20% cap / available balance.
- [ ] Phase 85 copy is translated across all 11 languages (`PHASE85_LOYALTY_WISHLIST_I18N`) and 100% ElectroMart-branded.

### 23.3 Final Phase 85 gates

- [ ] `npm --prefix backend run security:audit` → **12/12 PASS (100%)**, exit code 0.
- [ ] `backend/tests/phase85-loyalty-wishlist.test.js` → **10/10 PASS**; `npm --prefix backend run test:unit` → **308/308**.
- [ ] `node scratch/run_all_tests.js` → **112/112**, `npm run smoke:baseline:verify` → **13/13**, brand safety → **PASS** (कुल **420/420**)।

---

**ElectroMart — GO LIVE ✅ / इलेक्ट्रोमार्ट — गो लाइव ✅**
