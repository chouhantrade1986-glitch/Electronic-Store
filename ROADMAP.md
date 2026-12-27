# ElectroMart Master Roadmap (Phases 1-124)

**Status:** Joint Architect–OpenCode Roadmap Lock  
**Current live baseline:** `d6dec80` (Phases 1–107 complete)  
**Execution protocol:** Hybrid 1-Phase-at-a-Time — one phase per cycle, followed by full frontend regression, backend unit regression, security audit, brand-safety test, and live Render verification before marking a phase `[x]`.

---

## Completed Baseline

- [x] **Phases 1–107 Complete** — current live baseline `d6dec80` (Render deployment verified).

---

## Locked Future Phases

- [x] **Phase 108:** Unified Self-Service Returns, RMA & Instant Refund to ElectroMart Wallet (`user.walletBalance`) / Explicit Coins Credit (eliminating local-only return/wallet fabrication, adding `requireAdminTwoFactorSession` on admin after-sales mutations, and idempotent settlement).
- [x] **Phase 109:** Smart Promo/Coupon Engine (targeting/stacking/auto-apply), Server-Backed Bank EMI Calculator & Flash Deal Scheduler.
- [x] **Phase 110:** Pan-India B2B Bulk Quote (Server-Backed RFQ/Negotiation) & GST Input Tax Credit (ITC) Corporate Portal + Full Admin Storefront CMS / Website Editor.
- [x] **Phase 111:** Customer Support Helpdesk (reusing Phase 108 case/timeline engine) & Server-Backed Price-Drop / Back-in-Stock Alerts.
- [x] **Phase 112:** Core Web Vitals, Bundle Splitting, Offline PWA Caching & Final Enterprise Grand Audit.
- [x] **Phase 113:** Production Truth & Observability - revenue-eligible KPI contract (cancelled/returned/refunded/failed orders excluded), honest admin empty/fallback states, consistent 2FA-session headers, bounded client/server error-boundary telemetry, release tag/health metadata and 11-language Phase 113 copy.
- [x] **Phase 114:** Checkout, Payment & Data-Store Consistency - payment intent lifecycle guards (cancelled/paid/refunded/COD method-switch/conflicting active attempts), confirm/refund ownership and amount clamps, gateway failed/refunded state handling, notification retry after failed/muted attempts, Razorpay entity hardening, safe SQLite/JSON read fallbacks, odd-paise GST split consistency, and the Phase 114 contract suite.
- [x] **Phase 115:** Route Guardrails, Render Root Safety & Catalog Health - public banner/CMS vs admin source-of-truth boundaries, Render root/dotfile 404 safety without directory listings, non-destructive catalogue category normalization with missing/malformed health checks across import/export/completeness, admin gateway ownership markers, 11-language shared search parity with INR formatting, and the Phase 115 contract suite.
- [x] **Phase 116:** Repo Hygiene & Test Centralization - centralized active regression manifest and npm gate entrypoints, history-preserving isolation of `scratch/` and `legacy-archive/` from runtime/static/Docker/CI/archive entrypoints, QA static server private-path blocking, read-only post-deploy verification generator with fresh `release-evidence/` summary, and the Phase 116 contract suite.
- [x] **Phase 117:** SEO, Schema.org & Social Conversion - hardened `seoCatalog` (`llms.txt`, `robots.txt`, canonical/OG/Twitter metadata, `Product` + `BreadcrumbList` JSON-LD with `INR`/`₹` offers and 11-language share payloads), `/llms.txt` and `/seo/product/:id(.json)` routes, `/seo/` static blocking, dependency-free `social-share.js`, storefront structured-data templates (`index.html`, `products.html`, `product-detail.html`), synced static `robots.txt`/`llms.txt`, and `backend/tests/phase117-seo-social.test.js`.
- [x] **Phase 118:** B2B RFQ Pipeline, Bulk Tier Pricing & Storefront CMS Presets - hardened RFQ follow-up statuses (`POST /api/b2b/rfqs/:id/follow-up`, `POST /api/admin/b2b/rfqs/:id/follow-up`, query filters, expiry persistence), bulk tier pricing (`resolveBulkTier`, `POST /api/b2b/rfqs/estimate`, `GET /api/b2b/tiers`, empty-cart guard, `₹` INR formatting), period-scoped GST ITC summary consistency (`GET /api/corporate/itc/claims`), seasonal/festive CMS presets (`GET /api/cms/presets`, 2FA-gated `POST /api/admin/cms/presets/apply`, `admin-cms.css` preset cards & hero themes, 11 languages + English fallback), `writeLockMiddleware` bypass alignment, and `backend/tests/phase118-b2b-cms.test.js`.
- [x] **Phase 119:** Final Release Verification & Promo/Coupon Guardrails - audited promo validation and INR (`₹`) discount math, fixed stacked shipping-vs-product discount GST allocation across backend pricing and `cart.js`, bounded admin percent edits to 100%, extended the read-only post-deploy summary with SEO/discovery probes, committed a fresh 14-check Render evidence summary, and added `backend/tests/phase119-release-promo.test.js`.
- [x] **Phase 120:** Server-Backed Cart Recovery & Retention - added authenticated cart event API (`POST /api/cart-recovery/events`), catalogue-priced INR cart snapshots, opt-in aware idempotent reminder scheduler wired to existing coupon and Email/SMS/WhatsApp notification engines, localized recovery templates in all 11 languages, order conversion attribution, 2FA-gated Seller Central summary/sweep endpoints, and `backend/tests/phase120-cart-recovery.test.js`.
- [x] **Phase 121:** Referral & Affiliate Growth Engine - added stable referral codes and 30-day attribution window tracking, strict self-referral/duplicate account-email-mobile-device guards, capped INR Pay Wallet and ElectroMart Coins rewards credited exactly once on qualifying orders, localized share-card payloads in all 11 Indian languages, authenticated customer routes (`/api/referrals`), and a 2FA-gated audited admin referral payout ledger (`/api/admin/referrals`) with `backend/tests/phase121-referral-growth.test.js`.
- [x] **Phase 122:** Seller Finance & Order Ops Automation - added 2FA-gated audited CSV exports for orders, refunds and GST tax splits (CGST/SGST vs IGST in INR `₹` with formula-injection defense), an idempotent daily sales + low-stock/restock digest keyed by Asia/Kolkata date with a bounded scheduler, deterministic courier/COD-prepaid RTO risk scoring with 11-language admin status labels, `/api/admin/seller-finance` routes wired before generic admin routes, and `backend/tests/phase122-seller-ops-finance.test.js`.
- [x] **Phase 123:** Scale, Cold-Start & Telemetry Resilience - hardened SQLite target validation, WAL/checkpoint/durability health and verified JSON→SQLite migration; added opt-in bounded atomic telemetry persistence with cold-start restore for metrics, Web Vitals, error reports and sanitized notification-queue snapshots; localized 11-language PWA update banner and offline saved-cart summary; and added `backend/tests/phase123-scale-resilience.test.js`.
- [x] **Phase 124:** B2B Corporate Growth & Festive Attribution - added corporate onboarding with GSTIN validation and buyer seat management, credit-terms request/approval flow with 2FA-gated admin review and audit, B2B tiered price-list CSV export in INR (₹) with formula-injection defense, campaign/coupon ROI attribution from revenue-eligible orders (stacked codes split with last-code remainder), localized festive bundle metadata in all 11 Indian languages, and `backend/tests/phase124-b2b-festive-growth.test.js`.

---

## Non-Negotiable Guardrails

1. **Strict Protected Files:** NEVER touch, modify, stage, or commit `backend/src/data/db.json`, `backend/src/data/db.json.bak`, `backend/.env`, `opencode.json`, or `openconfig.json`.
2. **Stash & Local Server:** Keep `stash@{0}` completely intact; NEVER start a local server (`npm start` or `node backend/src/server.js`).
3. **Phase Completion Gate:** One phase per cycle. Mark `[x]` in this file only after full regression, security audit, brand-safety test, and live Render verification all pass.
4. **Branding, Currency & i18n:** 100% pure ElectroMart branding and Pan-India INR (`₹`) formatting across all 11 Indian languages (`en, hi, ta, te, kn, ml, bn, mr, ur, pa, gu`).
