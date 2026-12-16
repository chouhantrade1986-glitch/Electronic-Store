# ElectroMart — AI Agent Guidelines & Architecture Manual (AI एजेंट दिशा-निर्देश)

---

## 0. AUTONOMOUS AMAZON-CLONE ROADMAP (Phase 57+) — START HERE / स्वायत्त रोडमैप

> **Operating mode:** Har naya session **autonomously** kaam shuru kare. User se "kya banana hai?" poochhna zaroori nahi — neeche diye standards aur queue ko padhkar agla adhoora item uthao, TDD se poora karo, sabhi gates pass karo, commit + push karo, aur Hindi report do. Koi bhi kaam tab tak "done" nahi jab tak Definition of Done (Section 0.4) poora na ho.

### 0.1 Mission
ElectroMart ko har page par **100% authentic Amazon-clone style theme & UX** dena — layout, spacing, typography, colour tokens, interaction patterns — jabki **100% pure ElectroMart customer-facing branding** (zero third-party marketplace naam) bani rahe.

### 0.2 Non-negotiable clone standards (har page par lagu)
| # | Standard | Exact requirement |
|---|---|---|
| 1 | **PDP layout** | `product-detail.html` par **3-column** structure: (a) left image gallery/thumbnails, (b) centre details (title, rating, price block, bullets, offers), (c) right **Buy Box** (`#buyBox`) sticky. |
| 2 | **Homepage category grids** | `index.html` par har category shelf **4 cards per row** desktop par (`repeat(4, minmax(0, 1fr))`), 2 per row tablet, 1–2 mobile. |
| 3 | **Department sidebars** | `computers.html` / `laptops.html` / `printers.html` par **2-column** layout: 240px sticky `aside.dept-sidebar-rail` + `1fr` deal-card grid (`department-hub.css`). |
| 4 | **CTA colour tokens** | Add to Cart = **`#ffd814`** (hover `#f7ca00`), Buy Now = **`#ffa41c`** (hover `#fa8900`). Kisi bhi page par inhe badalna mana hai. |
| 5 | **Header sub-nav** | Shared header me theek **7 links** (`class="category-quick-link"`) — Today's Deals, Best Sellers, Buy Again, Coupons, Gift Cards, ElectroMart Plus, Customer Service. |
| 6 | **"All" drawer** | `#deptSidebar` me theek **4 sections** (`class="dept-section"`): Trending, Shop by Department, Programs, Help & Settings. |
| 7 | **11-language i18n** | Har naya customer-facing string `translations.js` ki **saari 11 dictionaries** (`en, hi, ta, te, kn, ml, bn, mr, ur, pa, gu`) me ho; language hamesha dono keys me likho (`electromart_lang_v1` + `electromart_lang`). |
| 8 | **Mobile header** | ≤600px par compact header (wrap + icon-only location pin + full-width search). Document scrollWidth viewport se kabhi bada na ho (390px baseline). |
| 9 | **Brand safety** | Badge = **"ElectroMart's Choice"**, filters = **"ElectroMart Filters"**, currency ₹ INR. Koi third-party marketplace naam customer-visible text/alt/title/aria/placeholder/tooltip me nahi. |
| 10 | **Data protection (permanent)** | `backend/src/data/db.json`, `db.json.bak`, `backend/.env`, `opencode.json`, `openconfig.json` ko **kabhi modify/stage/commit/push mat karo**; `stash@{0}` kabhi drop mat karo. Baseline/smoke run se pehle inki SHA256 lo, temp me backup lo, aur run ke baad **byte-for-byte** verify karo. |

### 0.3 Self-driving phase queue (agla item upar se uthao)
1. **Phase 57 (completed 13 Dec 2026):** Roadmap embed, safe visual-baseline refresh (13/13, `db.json` untouched), `.gitignore` hygiene, verification + push.
2. **Phase 58 (completed 13 Dec 2026):** PDP 3-column Buy Box parity **verified & locked** (`scratch/test-amazon-phase58.js`), department-hub laptop-family classifier fixed (Acer Aspire / ASUS TUF now reach `laptops.html`, never leak into `computers.html`), `index.html` broken favicon PNGs replaced with the shipped `favicon.ico`, and the `cart.html` 30s navigation flake **root-caused & fixed** — an infinite `applyFullPageTranslation → renderCart → applyFullPageTranslation` loop plus synchronous post-render translation made the first paint a ~17s blocking task; cart now loads in ~1.3–2.1s with correct 11-language row labels and 0 console errors. Frontend 92/92, backend 175/175, baselines 13/13.
3. **Phase 59 (completed 13 Dec 2026):** Homepage now ships four responsive category shelves (Laptops & Computers, Desktops & Monitors, Printers & Ink, Accessories & Storage) with 2x2 sub-category tiles linking to `laptops.html`, `computers.html`, `printers.html`, and `products.html`, plus the **Today's Top Deals** rail and a new **Bestselling Laptops & Components** horizontal rail (8 curated laptop/component cards, Limited time deal badges, ₹ pricing, left/right paddles). 19 new i18n keys landed across all 11 languages, and `scratch/test-amazon-phase59.js` locks the contract. Frontend 93/93, backend 175/175, baselines 13/13, brand safety PASS.
4. **Phase 60 (completed 13 Dec 2026):** All three department hubs now share a full parity engine — left-rail **brand checkboxes with live counts**, part/category facets, price ranges and 4★/3★ & Up rating filters; an active-chip bar with **Clear all**; a results bar showing **1–24 of 606 results for <Department>** plus a working **Sort by** (Featured, Price: Low to High, Price: High to Low, Avg. Customer Review); and **24-cards-per-page pagination** with Previous, numbered pages and Next, so 600+ item catalogs paint instantly. Cards are strict equal height (`grid-auto-rows: 1fr` + `height: 100%`) with deal badge, ₹ price, struck-through M.R.P., % off, FREE Delivery by ElectroMart and a bottom-aligned `#ffd814` Add to Cart. 37 new `dept_*` keys landed across all 11 languages, and `scratch/test-amazon-phase60.js` locks the contract (pure `filterItems`/`sortItems`/`paginate`/`brandFacetCounts` helpers are exported for testing). Frontend 94/94, backend 175/175, baselines 13/13, brand safety PASS, plus a real-browser 606-item smoke on all three hubs. **Followed by Phase 61.**
5. **Phase 61 (completed 14 Dec 2026):** Cart → Checkout → Orders now share one Amazon-style journey. The cart adds a **−/+ quantity stepper** (clamped 1–10) around the quantity select while keeping the gift checkbox, FREE Delivery qualifier and the `#ffd814` **Proceed to Buy** rail. Checkout adds **Standard vs Express delivery speed cards** (Express adds ₹99 and re-prices the summary live), **coupon / gift-card / wallet instrument chips**, and the sticky INR summary rail (Items, Subtotal, Shipping, Discount, Order total) with the `#ffd814` **Place your order** CTA. Orders keep the **ORDER PLACED / TOTAL / SHIP TO / ORDER #** header bars, the four-node **Track Package** progress stepper, the `#ffd814` **Buy it again** pill and a translated **View Invoice** link on desktop and mobile. 17 new `p61_*` keys landed across all 11 languages, and `scratch/test-amazon-phase61.js` locks the contract. Frontend 95/95, backend 175/175, baselines 13/13, brand safety PASS, plus a real-browser cart → checkout → orders smoke.
6. **Phase 62 (completed 14 Dec 2026):** Accessibility, keyboard navigation and Urdu RTL sweep landed across `index.html`, `products.html`, `product-detail.html`, `computers.html`, `laptops.html`, `printers.html`, `cart.html`, `checkout.html`, `orders.html` and `account.html`. Dedicated `html[dir="rtl"]` blocks in `amazon-theme.css`, `department-hub.css`, `cart.css`, `checkout.css` and `orders.css` mirror the department drawer (slides from the **right**, close button at `right: 380px`), the cart flyout (now left-anchored), facet rails, cart rows, delivery/instrument cards, sticky summaries, order cards and the tracking stepper. Focus visibility is standardised on **`#007185`** with **`#e77600`** on primary CTAs/cards, `header.js` injects a translated **skip-to-content** link (`amz-skip-link` → `<main>`), exposes `role="dialog"` + `aria-modal="true"` on the drawer/flyout, ships `getFocusable()` / `trapFocus()` and focus return, keeps `aria-expanded` / `aria-label` / `aria-current` current, and Escape closes the drawer, flyout, location modal and language menu. `universal-i18n-bus.js` now sets `documentElement.dir` (`rtl` for Urdu, `ltr` otherwise) on every language switch. One `p62_skip_to_content` key landed across all 11 languages and `scratch/test-amazon-phase62.js` locks the contract. Frontend 96/96, baselines 13/13, brand safety PASS; backend 174/175 with a single pre-existing `sqlite-normalization-coverage` blocker caused by protected `db.json` drift (HEAD snapshot passes 175/175; restore prohibited by guardrail). **Phase 63 resolved this blocker.**
7. **Phase 63 (completed 14 Dec 2026):** Final production go-live & release readiness. The `sqlite-normalization-coverage` failure is fixed **without touching `db.json`** by registering the legitimate `giftCards`, `giftCardRedemptions` and `paymentSourceReservations` collections in `backend/src/lib/sqliteStore.js` (`gift_cards`, `gift_card_redemptions`, `payment_source_reservations` tables + indexes), so both fixtures and the live snapshot report `fullyNormalized: true` and the backend returns to **175/175**. Production pre-flight is aligned: `Dockerfile` now uses **`node:24-alpine`** (Node 20 cannot load `node:sqlite`), `render.yaml` pins `NODE_VERSION=24`, both `package.json` files declare `engines.node >= 22.13.0`, `.dockerignore` also excludes root `.env*`/`opencode.json`/`openconfig.json`, `/api/health` returns `200`/`503`, and `DEPLOYMENT_GUIDE.md` now requires Node 22.13+, references 97 frontend suites and documents the Phase 62 accessibility/RTL assets. A bilingual **`GO_LIVE_CHECKLIST.md`** covers secret generation, Render/Railway/Docker-VPS deployment, `NODE_ENV=production`, `PII_ENCRYPTION_KEY`/`JWT_SECRET`, `electromart.in` DNS, post-deploy verification, rollback and sign-off. `scratch/test-amazon-phase63.js` locks everything; frontend **97/97**, backend **175/175**, baselines **13/13**, brand safety PASS. **Next up: Phase 64.**
8. **Phase 64 (completed 14 Dec 2026):** Performance & visual-baseline hardening across all nine core storefront pages and all seven JS renderers. Every below-the-fold image ships `loading="lazy"` + `decoding="async"` with an `onerror` fallback to `product-placeholder.svg`; the three `index.html` hero banners stay `loading="eager"` and the first keeps `fetchpriority="high"` for LCP. Empty `src=""` slots (`#quickViewImage`, `#modalImage`, `#qvImage`) are seeded with the placeholder so no broken image can flash. Layout is reserved before paint — `.hero-slide img { aspect-ratio: 4 / 3 }`, `.amz-cat-thumb { aspect-ratio: 1 / 1 }`, `.product-card .thumb-link { aspect-ratio: 1 / 1 }`, and fixed-height department/cart/checkout/order/PDP thumbnails — which produced **image-load CLS 0.0000** in a real-browser audit. Department hubs share a 30-minute `sessionStorage` snapshot (`electromart_hub_catalog_v1` + `readCatalogCache`/`writeCatalogCache` with TTL invalidation) so computers → laptops → printers paint instantly and skip the redundant `/products` call; `homepage-products.js` keeps an in-memory catalog mirror (`window.EMHomepageCatalogCache`) instead of re-parsing localStorage on every Add-to-Cart. The browser audit (`scratch/phase64-browser-audit.js`, 30 loads / 804 images, desktop + 390px mobile, `en`/`hi`/`ur`) reported **0 console errors, 0 page errors, 0 failed responses, 0 broken images**, and Urdu `dir="rtl"`. It also exposed and fixed three latent crashes (`renderProducts(lang)` received a language string and called `visibleItems.map`; `syncQuickViewDrawerTargets` was referenced but undefined; `renderStores()` threw when `#storeGrid` was absent) plus two dead assets (a retired 404 Unsplash photo in `header.js`, `images/placeholder-product.png` in `recommendations.js`). `scratch/test-amazon-phase64.js` locks lazy/async/eager attributes, reserved aspect boxes, the catalog cache round-trip + TTL expiry, baseline manifest hashes, console-hygiene guards, canonical script order, 11-language keys and brand safety. Frontend **98/98**, backend **175/175**, baselines **13/13**, brand safety PASS. **Next up: Phase 65.**
9. **Phase 65 (completed 14 Dec 2026):** End-to-end commerce audit, non-image CLS stability and **`v1.0.0-rc1` (GO)** sign-off. The last measurable non-image layout shift came from language direction: an Urdu session painted LTR and then mirrored the whole page. `i18n-direction-bootstrap.js` now runs synchronously in the `<head>` of all nine core pages and restores the persisted language (`lang` + `dir="rtl"` for `ur`) before first paint, `script.js` accepts all 11 language codes in `loadLanguagePreference` and initialises `currentLang` from storage, `translations.js` falls back to the persisted language instead of English, and a real LTR↔RTL change now **restarts the document** behind a `electromart_direction_reload_v1` guard (a live mirror measured 0.76 CLS; the restart measures 0.0007). Reserved boxes (`#headerContainer` 117/92px, `.hero-carousel`/`.hero-slide` 520/900px, `.hero-content` 325px, `.hero-content h1/p` line boxes, `.category-quick-links` 36px, fixed 210px ElectroMart Plus promo image) keep injected header markup, translated copy and slide changes from moving the page: language switching `en → hi → ur` and hero rotation measure **≤0.0073** against a 0.02 budget at 1440×900 and 390×844. `scratch/phase65-e2e-audit.js` drives Homepage → `laptops.html` → `product-detail.html` → Add to Cart → `cart.html` (SAVE10) → `checkout.html` (gift-card claim field + Express Delivery ₹99 + COD, backend deliberately blocked so `db.json` is never written) → `orders.html` → `invoice.html` and passes **29/29** checks with **0 console errors, 0 page errors, 0 failed requests**, Urdu `dir="rtl"` on desktop and mobile. It also retired the last dead Unsplash photo (`photo-1517336714739-489689fd1ca8`, HTTP 404) across `products.js`, `product-detail.js`, `department-hub.js`, `script.js`, `checkout.js`, `cart.js`, `brands.js`, `business.js`, `creator-studio.js`, `laptop.js`, `header.js` and fixed the thank-you recommendation `src="undefined"` 404. `scratch/test-amazon-phase65.js` locks the bootstrap, reservations, restart guard, E2E coverage, rc1 docs and brand safety. Frontend **99/99**, backend **175/175**, baselines **13/13**, brand safety PASS. **Release candidate: v1.0.0-rc1 (GO).**
10. **Phase 66 (completed 14 Dec 2026):** Video-audit visual polish. Four recording-verified storefront defects are fixed: (1) the floating `#deptClose` button for the 'All' drawer is pinned at `left: 376px; top: 14px` in LTR and mirrored to `right: 376px; left: auto; top: 14px` under `html[dir="rtl"]`, so the × is fully on-screen and clickable (verified with `elementFromPoint`); (2) `cart.html` keeps the Amazon-style **2-column** summary rail at every width **≥ 960px** (`grid-template-columns: minmax(0, 1fr) 320px`) with Subtotal, Delivery Estimate, Coupon and Order Summary all inside `.cart-summary`, stacking only below 960px; (3) the Printers & Ink quad-box uses four distinct, bright verified catalog product thumbnails (Canon ink tank, HP LaserJet, HP LaserJet Tank MFP, 12A toner) with `loading="lazy"`, `decoding="async"` and `product-placeholder.svg` fallback; (4) `#keepShoppingGrid` is a full-width responsive `repeat(auto-fit, minmax(210px, 1fr))` grid that fills the shelf edge-to-edge instead of leaving ~60% empty space. `scratch/test-amazon-phase66.js` locks all four fixes and brand safety. Frontend **100/100**, backend **175/175**, baselines **13/13**, brand safety PASS. **Release candidate: v1.0.0-rc1 (GO).**
11. **Phase 67 (completed 15 Dec 2026):** Video-audit UI polish regression lock. `scratch/test-amazon-phase67.js` re-audits the four recording-verified fixes and keeps them permanently green: (1) the floating `#deptClose` (×) is fixed at `left: 376px; top: 14px` in LTR — an 11px gap after the 365px `.dept-sidebar` — and mirrored to `right: 376px; left: auto` under `html[dir="rtl"]`, with `z-index: 1300` above the drawer's `1210`, `width/height: 36px`, a body-level render plus `#deptCloseInside` mobile fallback, so the × is never clipped; (2) `cart.html` renders exactly **one** `<aside class="cart-summary">` and the desktop grid stays `minmax(0, 1fr) 320px` at every width **≥ 960px**, with Subtotal, Delivery Estimate, Coupon and Order Summary all inside the rail (the listing's `#cartBottomSubtotal` row stays a plain subtotal and never duplicates the summary blocks), stacking only below 960px; (3) the Printers & Ink quad-box keeps four **distinct** verified `static.wixstatic.com` product images (Canon ink tank, HP LaserJet, HP LaserJet Tank MFP, 12A toner) with `loading="lazy"`, `decoding="async"` and `product-placeholder.svg` fallback and no dark/duplicated photos; (4) `#keepShoppingGrid` uses `display: grid !important; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)) !important` with four full-width tiles and no horizontal scroll or 160px pinned cards. The test also verifies all polished labels exist in all 11 languages and that `index.html`/`cart.html` stay 100% pure ElectroMart. Frontend **101/101**, backend **175/175**, baselines **13/13**, brand safety PASS. **Release candidate: v1.0.0-rc1 (GO).**

12. **Phase 81 (completed 16 Dec 2026):** GST tax invoice + live shipment tracking (Phases 68–80 are recorded in `PROJECT_STATUS.md` and `GO_LIVE_CHECKLIST.md`). `backend/src/lib/gstInvoice.js` builds an Indian GST invoice for **ElectroMart Retail Pvt. Ltd.** (GSTIN `07ABCDE1234F1Z5`, PAN `ABCDE1234F`, Delhi state code 07): place-of-supply aware tax split (intra-state CGST 9% + SGST 9%, inter-state IGST 18%), category-aware HSN (`8517` mobiles / `8471` laptops & computers), itemized taxable value, shipping, INR grand total and amount-in-words. `GET /api/invoices/:id` keeps the Phase 80 `403 FORBIDDEN_RESOURCE_ACCESS` IDOR guard and now returns this GST payload. `invoice.html` / `invoice.js` / `invoice.css` add the **Download / Print GST Invoice** button, the `?orderId=…&print=1` deep link, `window.print()` and an A4 `@media print` sheet that hides nav/header/footer/action bars. `backend/src/lib/shipmentTracking.js` owns the customer-visible chain **Confirmed → Packed → Shipped → Out for Delivery → Delivered** (+ `cancelled`), progress percentages, event de-duplication and legacy `statusHistory` derivation; the new `PATCH /api/admin/orders/:id/shipment` lets Seller Central save courier name, AWB, expected delivery date and a note (with the write-lock bypass rule in `writeLockMiddleware.js`). `orders.js` / `orders.css` render the five-step progress bar, courier block, scan timeline and print-ready invoice button; `admin-orders.html` / `admin-orders.js` expose Packed + Out for Delivery, ETA and note fields with backend sync and a localStorage fallback; `tracking.js` prefers real courier/event data. Labels ship in all 11 languages via `PHASE81_INVOICE_TRACKING_I18N`. Contract: `backend/tests/phase81-invoice-tracking.test.js` (9 tests) + `scratch/test-amazon-phase81.js`.

13. **Phase 82 (completed 16 Dec 2026):** Server-validated promo coupons + abandoned-cart recovery. `backend/src/lib/couponEngine.js` owns the coupon schema (`code`, `discountType` `percent|flat`, `discountValue`, `minOrderAmount`, `maxDiscountCap`, `expiresAt`, `usageLimit`, `usedCount`, `active`), keeps the eight launch offers as seeded defaults, and exposes `evaluateCouponRecord`, `validateCouponForCart`, `createCouponRecord`, `updateCouponRecord`, `consumeCouponUsage` and `listCouponRecords`; `db.coupons` may be absent without touching `backend/src/data/db.json`. `POST /api/coupons/validate` (mounted in `backend/src/routes/couponRoutes.js`) recomputes the discount/total from the catalogue and is rate limited to 5 attempts/minute/IP (`429 RATE_LIMIT_EXCEEDED`). `buildOrderPricing` now receives the coupon collection and returns `400 INVALID_COUPON` / `400 COUPON_MIN_ORDER`; `orderRoutes.js` revalidates every code, applies `assertCouponIntegrity` (`400 INVALID_COUPON` for a swapped or withdrawn code), keeps `assertServerPricedOrder` (`400 PRICE_TAMPER_DETECTED` for a client-edited discount) and records usage only after the order is persisted. Seller Central gets admin-only `GET/POST/PATCH /api/admin/coupons` behind `requireAdminTwoFactorSession` (`adminMfa` JWT claim minted by `/api/auth/admin/login`, otherwise `403 ADMIN_2FA_SESSION_REQUIRED`) with `adminAuditTrail` entries. On the storefront, `cart.html` / `checkout.html` expose an **Apply Promo Code** box wired to the validate endpoint with an offline mirror fallback, and the new `app.js` tracks a non-empty cart in `electromart_abandoned_cart_v1` (count, subtotal, timestamps) to paint the dismissible **Items waiting in your ElectroMart cart** bar on the homepage with one-click Proceed to Checkout; `cart.js` / `checkout.js` clear the record when the cart empties or an order completes. Labels ship in all 11 languages via `PHASE82_COUPON_RETENTION_I18N`. Contract: `backend/tests/phase82-coupons-retention.test.js` (10 tests) + `scratch/test-amazon-phase82.js`.

14. **Phase 83 (completed 16 Dec 2026):** 2FA-protected seller analytics, anomaly detection and the lean-launch low-stock guard. `backend/src/lib/sellerAnalytics.js` is pure computation: `classifyStockState` treats `stock === 0` as `out`, `0 < stock <= (product.lowStockThreshold ?? 1)` as `last_unit` and everything else (including **2 units**) as `healthy`, so a store that launches with two units per SKU never sees a false alarm; `buildInventoryAlerts` returns `counts` plus `lastUnit` / `outOfStock` rows. `buildAnalyticsSummary` produces gross + net revenue (cancelled and refunded orders excluded), order counts by status, active orders, average order value, top products by revenue, and 7-day / 30-day daily revenue series. `detectAnomalies` flags `cancellation_spike`, `refund_spike`, `high_value_order_burst` (three ₹50,000+ orders inside ten minutes) and `security_attempt_spike` (five failed/blocked/tamper events from `securityAuditLog` inside 24 hours) and rolls them into a `riskLevel`. `GET /api/admin/analytics/summary` (`backend/src/routes/adminAnalyticsRoutes.js`, mounted **before** `/api/admin`) is triple-gated by `requireAuth` + `requireAdmin` + `requireAdminTwoFactorSession` (`403 ADMIN_2FA_SESSION_REQUIRED` without the `adminMfa` claim) and always answers `Cache-Control: no-store`. `PATCH /api/admin/products/:id/stock` in `adminRoutes.js` validates non-negative integers (optional `lowStockThreshold`), records `product_stock_updated` in `adminAuditTrail` and calls `catalogCache.invalidate(...)`. `buildOrderPricing`, `reserveInventoryForOrder` and `reReserveInventoryForOrder` now aggregate quantities **per SKU** and fail with `409 OUT_OF_STOCK`, so two simultaneous buyers can never take the same last unit. Seller Central renders a **Sales & Security Insights** panel (`admin-insights.js` / `admin-insights.css`, wired into `admin-dashboard.html` and `admin.html`) with gross/net revenue, active orders, average order value, last-unit / out-of-stock alerts with a quick restock input, and the anomaly list; without a 2FA session it shows a locked notice instead of data. Labels ship in all 11 languages via `PHASE83_ANALYTICS_SECURITY_I18N`. Contract: `backend/tests/phase83-analytics-security.test.js` (9 tests) + `scratch/test-amazon-phase83.js`.

### 0.4 Definition of Done (kisi bhi phase ke liye)
- Focused failing test pehle likha (TDD), phir implementation.
- `node scratch/run_all_tests.js` → **saare suites PASS** (currently 111/111; Phase 65 release snapshot was 101/101).
- `npm --prefix backend run test:unit` → **288/288 PASS** (Phase 65 snapshot was 175/175; protected `db.json` is never restored; new legitimate collections must be added to the SQLite managed schema instead).
- `node scratch/test-brand-safety-and-legal-compliance.js` → **PASS**.
- `npm run smoke:baseline:verify` → **13/13** (agar layout badla ho to baseline CI me re-lock, `db.json` ko chhue bina).
- 390px mobile: `pageWidth == viewportWidth`, 0 console errors.
- Sirf safe files commit; `db.json`/`.bak`/`.env`/`opencode.json`/`openconfig.json` untouched; `stash@{0}` intact.
- Commit local identity: `Arif Mohmmad <chouhantrade1986@gmail.com>` (`--local`), push `origin/main`, phir Hindi कार्य प्रगति रिपोर्ट.

---

> [!IMPORTANT]
> **सभी AI एजेंट्स (VS Code, Claude, Copilot, Antigravity) के लिए अनिवार्य नियम:**
> 1. ElectroMart एक पूर्ण ई-कॉमर्स प्लेटफ़ॉर्म है जो परिचित भारतीय marketplace UX patterns और **11 भारतीय भाषाओं (i18n)** पर आधारित है।
> 2. **सख्त ब्रांड व कानूनी सुरक्षा नियम (Strict Legal & Brand Safety Rule):** वेबसाइट (`electromart.in`) के किसी भी customer-facing text, badge, dictionary value, alt/title/placeholder/aria label, tooltip, generated label या नए documentation content में किसी third-party marketplace का नाम नहीं आना चाहिए। वेबसाइट का नाम केवल **ElectroMart (`electromart.in` / इलेक्ट्रोमार्ट)** है।
> 3. किसी भी नए फीचर को जोड़ने या बग फिक्स करने से पहले इस दस्तावेज़ को पूरा पढ़ें ताकि पिछला कोई भी काम प्रभावित न हो।

> **Current handover:** Before continuing project work, read [`PROJECT_HANDOVER_ROADMAP.md`](./PROJECT_HANDOVER_ROADMAP.md) for verified commits, local encrypted-data protections, CI state, and the ordered next steps. Its data-preservation rules are mandatory.

---

## 1. प्रोजेक्ट आर्किटेक्चर (Core Architecture Overview)

### A. डेटा इंजन (Data Engine & Products Catalog)
- **751 इलेक्ट्रॉनिक्स उत्पाद:** पूरा कैटलॉग दो जगह सिंक्रोनाइज़ रहता है:
  1. `products-data.js` (`window.EM_CATALOG` और `window.EM_CATALOG_MAP`) — फ्रंटएंड के लिए हाई-स्पीड इन-मेमोरी कैटलॉग।
  2. `backend/src/data/db.json` — बैकएंड REST API डेटाबेस।
- **मूल्य निर्धारण (Pricing Convention):**
  - सभी कीमतें **भारतीय रुपयों (₹ INR)** में हैं (जैसे ₹1,399, ₹1,713)।
  - किसी भी एक्सेसरी या प्रोडक्ट की कीमत को मनमाने ढंग से पैसे (paise) या 100 से गुणा/भाग न करें।

### B. अनुवाद इंजन (Multilingual 11-Language i18n Engine)
- **डिक्शनरी:** `translations.js` (हिंदी `hi`, तमिल `ta`, तेलुगु `te`, मराठी `mr`, बंगाली `bn`, गुजराती `gu`, कन्नड़ `kn`, मलयालम `ml`, पंजाबी `pa`, उर्दू `ur`, अंग्रेजी `en`)।
- **ट्रांसलेशन बस:** `universal-i18n-bus.js` (DOM म्यूटेशन ऑब्जर्वर जो डायनामिक एलिमेंट्स का भी रियल-टाइम अनुवाद करता है)।
- **लोकल स्टोरेज कीज (Storage Keys):** भाषा को हमेशा दोनों कीज में एक साथ अपडेट करें:
  ```javascript
  localStorage.setItem("electromart_lang_v1", lang);
  localStorage.setItem("electromart_lang", lang);
  ```

### C. बैकएंड और पोर्ट्स (Backend & Ports)
- **बैकएंड API:** Node.js Express (Port `4000`)
- **लाइव फ्रंटएंड:** Live Server / Static (Port `5500`)

---

## 2. स्क्रिप्ट लोडिंग का अनिवार्य क्रम (Script Loading Rule)

प्रत्येक HTML पेज में स्क्रिप्ट्स का क्रम हमेशा इसी क्रम में होना चाहिए:
```html
  <!-- 1. बहुभाषी डिक्शनरी -->
  <script src="translations.js"></script>
  <!-- 2. 751 उत्पादों का कैटलॉग -->
  <script src="products-data.js"></script>
  <!-- 3. रियल-टाइम अनुवाद बस -->
  <script src="universal-i18n-bus.js"></script>
  <!-- 4. अमेज़न ग्लोबल हेडर -->
  <script src="header.js"></script>
  <script src="menu-manager.js"></script>
  <script src="auth-state.js"></script>
  <script src="shared-search.js"></script>
  <!-- 5. इसके बाद ही पेज की मुख्य स्क्रिप्ट लगाएं (उदा. cart.js, orders.js आदि) -->
  <script src="page-specific.js"></script>
</body>
</html>
```
*(ध्यान दें: कोई भी `<script>` टैग `</body>` के बाहर न लगाएं।)*

---

## 3. अनिवार्य प्री-फ्लाइट और पोस्ट-एडिट टेस्ट (Pre-flight & Post-edit Checklist)

किसी भी फाइल में बदलाव करने से पहले और बाद में निम्नलिखित दोनों कमांड चलाएं:

### 1. फ्रंटएंड व i18n टेस्ट (91 Test Suites):
```bash
node scratch/run_all_tests.js
```
*(सभी 91 टेस्ट सूट्स PASS होने चाहिए, जिसमें Phase 55 Department Hubs (`computers.html`, `laptops.html`, `printers.html`) एवं Storefront Theme Audit; Phase 52 theme, CSS/script, locale visual contract; Phase 51 secure auth, server ratings & Q&A; Phase 50 Reviews; Phase 49 Recommendations; Phase 48 Buy Again; और सभी regression/guardrail suites शामिल हैं।)*

### 2. बैकएंड यूनिट टेस्ट्स (175 Unit Tests):
```bash
npm --prefix backend run test:unit
```
*(सभी 175 टेस्ट PASS होने चाहिए। वर्तमान लक्ष्य 91 frontend suites + 175 backend unit tests = 266 total passing checks है।)*

---

## 4. ElectroMart marketplace UX design rules
> [!CAUTION]
> **ब्रांडिंग एवं ट्रेडमार्क सुरक्षा का सख्त नियम (Strict Brand Compliance Rule):**
> - Layout, UX, pricing hierarchy और interaction patterns existing ElectroMart conventions के अनुरूप रहें।
> - Website, translations और नए documentation में केवल **ElectroMart / electromart.in / इलेक्ट्रोमार्ट** branding रखें।
> - किसी third-party marketplace का नाम नए code, component, translation, customer copy या legal-facing content में न जोड़ें।
> - Existing legacy test filenames, compatibility keys और historical internal records को केवल backward compatibility के लिए रखें; वे customer-facing output में कभी render नहीं होने चाहिए।

1. **कीमत ब्लॉक (Price Block):**
   - बड़ा लाल डिस्काउंट प्रतिशत (उदा. `-18%`, रंग: `#cc0c39`, फ़ॉन्ट: 28px)।
   - मुख्य कीमत के ऊपर या साथ में `M.R.P.: ₹...` और `सभी टैक्स सहित (Inclusive of all taxes)`.
   - लाइटनिंग डील पिल: लाल बैकग्राउंड `#cc0c39` के साथ सफेद टेक्स्ट।
2. **ब्रांड लिंक:** `HP स्टोर पर जाएं` (बिना किसी कोलन `:` के)।
3. **सर्च बार:**
   - बाईं ओर "All ▾" श्रेणी चयनकर्ता ड्रॉपडाउन (`.nav-search-facade-wrap`).
   - सर्च इनपुट बॉक्स (`#navSearchInput`) का अलग व स्वतंत्र क्लिक/होवर क्षेत्र।
   - दाईं ओर प्रामाणिक अमेज़न येलो/ऑरेंज सर्च लेंस बटन (`#navSearchBtn`).
   - ऑटो-सजेस्ट ड्रॉपडाउन में कीवर्ड हाइलाइटिंग और `See all results for "query"` लिंक।
4. **बाय बॉक्स (Buy Box):**
   - गतिशील फ्री डिलीवरी और टाइमर काउंटडाउन ("Order within X hrs Y mins")।
   - अमेज़न येलो `Add to Cart` (`#ffd814`) और अमेज़न ऑरेंज `Buy Now` (`#ffa41c`) 20px पिल बटन।
5. **हैमबर्गर मेन्यू:** उप-श्रेणी शुद्ध हिंदी में सक्रिय और बैक बटन के साथ।

---

## 5. कार्य समाप्ति चेकपॉइंट (Work Done Checkpoint)
जब आपका काम पूरा हो जाए और सभी टेस्ट पास हो जाएं, तो बदलावों को सुरक्षित रखने के लिए Git Commit अवश्य बनाएं:
```bash
git add .
git commit -m "feat(scope): your descriptive commit message"
```

---

## 6. पूर्ण हो चुके चरण और आगामी रोडमैप (Handover Roadmap)

### A. पूर्ण हो चुके चरण (Phases 1-40 Completed):
- **चरण 1:** Shopping Cart Upgrade (`cart.html`, `cart.js`)
- **चरण 2:** Products Listing & Faceting (`products.html`, `products.js`)
- **चरण 3:** Homepage & Quad Overlap Cards (`index.html`, `homepage-products.js`)
- **चरण 4:** Accordion Checkout 3-Step Flow (`checkout.html`, `checkout.js`)
- **चरण 5:** Your Orders & Tracking Hub (`orders.html`, `orders.js`)
- **चरण 6:** Product Detail Page (PDP) Suite (`product-detail.html`, `product-detail.js`)
- **चरण 7:** Your Account 8-Tile Navigation Hub (`account.html`, `account.js`)
- **चरण 8:** Wishlist Hub (`wishlist.html`, `wishlist.js`, `wishlist.css`)
- **चरण 9:** Authentication Flow (`auth.html`, `auth.js`, `auth.css`)
- **चरण 10:** Delivery Location / Pincode Modal (`header.js`, `header.html`, `amazon-theme.css`, `index.html`, `product-detail.js`)
- **चरण 11:** Deals & Best Sellers Dedicated Hubs (`todays-deals.html`, `todays-deals.js`, `best-sellers.html`, `best-sellers.js`)
- **चरण 12:** Seller Central & Store Admin Department Hubs (`admin-dashboard.html`, `admin-orders.html`, `admin-listing.html`, `admin-analytics.html`, `admin-after-sales.html`, `admin-users.html`, `admin-audit.html`, `admin-settings.html`, `admin-shared.js`)
- **चरण 13:** Order Confirmation & Printable GST Tax Invoice (`thank-you.html`, `invoice.html`, `invoice.css`)
- **चरण 14:** Orders Management Hub & Account Addresses Sync (`orders.html`, `account.html`)
- **चरण 15:** Search & Category Filtering Engine (`products.html`, `products.js`)
- **चरण 16:** Cart Flyout & Quick View Occlusion Fix (`amazon-theme.css`, `header.js`, `products.js`)
- **चरण 17:** Amazon India-Style Dedicated Auth & Security Suite (`login.html`, `register.html`, `forgot-password.html`)
- **चरण 18:** ElectroMart Business B2B Bulk Purchase Portal (`business.html`, `business.js`, `business.css`)
- **चरण 19:** Amazon India-Style Product Comparison Hub (`compare.html`, `compare.css`, `compare.js`)
- **चरण 20:** Customer Reviews, Ratings & Community Q&A Suite (`review.html`, `product-detail.html`, `product-detail.js`, `review.js`, `review.css`)
- **चरण 21:** ElectroMart Pay & UPI Hub (`electromart-pay.html`, `electromart-pay.css`, `electromart-pay.js`, `checkout.html`, `checkout.js`)
- **चरण 22:** Lightning Deals Live Drops & Deal Countdown Hub (`todays-deals.html`, `todays-deals.js`, `product-detail.html`, `product-detail.js`, `amazon-theme.css`)
- **चरण 23:** Delivery Tracking Visualizer (`tracking.html`, `tracking.js`, `tracking.css`, `orders.js`, `thank-you.html`, `thank-you.js`)
- **चरण 24:** ElectroMart Prime Membership Hub & Rewards Ecosystem (`prime.html`, `prime.js`, `prime.css`, `header.js`, `account.html`, `cart.js`, `checkout.js`)
- **चरण 25:** Returns & Replacements Center (`returns.html`, `returns.js`, `returns.css`, `orders.js`, `tracking.html`, `tracking.js`): 4-चरणीय रिटर्न विज़ार्ड (आइटम व कारण चयन, रिप्लेसमेंट बनाम रिफंड, डोरस्टेप पिकअप शेड्यूलिंग, पुष्टि व डिजिटल रिटर्न स्लिप), विज़ार्ड स्टेट वैलिडेशन, रिप्लेसमेंट पर ₹0 अतिरिक्त ऑर्डर सृजन, इलेक्ट्रोमार्ट पे वॉलेट तत्काल रिफंड क्रेडिट, डायनामिक SVG बारकोड व प्रिंटेबल स्लिप, `orders.html` व `tracking.html` क्रॉस-पेज सिंक, 11 भाषाएं और 100% ब्रांड सुरक्षा।
- **चरण 26:** 24x7 Customer Service & Help Center Hub (`help.html`, `help.js`, `help.css`, `contact-us.html`): अमेज़न इंडिया स्तर का स्व-सेवा सहायता केंद्र, एक्टिव ऑर्डर क्विक हेल्प विजेट (ट्रैक पैकेज, रिटर्न/रिप्लेस, इनवॉइस, रिपोर्ट इशू), नो-ऑर्डर पर स्वच्छ फॉलबैक, 6-कोर हेल्प कैटेगरीज ग्रिड (Your Orders, Returns & Refunds, Payment & Wallet, Prime Membership, Account Settings, Safe Shopping), 18+ एफएक्यू प्रश्नों के साथ स्मार्ट सर्च लाइब्रेरी व कीवर्ड हाइलाइटिंग, 24x7 सपोर्ट चैनल्स (ElectroMart Assistant इंटरेक्टिव लाइव चैट विथ एजेंट ट्रांसफर, 2-मिनट इंस्टेंट कॉलबैक टाइमर विथ मेमोरी लीक प्रिवेंशन, अद्वितीय टिकट जनरेटर `EM-TKT-XXXXX`), `Escape` की व बैकड्रॉप डिस्मिसल, 11 भारतीय भाषाओं में पूर्ण डिक्शनरी और 58/58 टेस्ट सूट्स 100% उत्तीर्ण।
- **चरण 27:** ElectroMart Wishlist & Multi-List Registry Suite (`registry.html`, `registry.js`, `registry.css`, `wishlist.html`, `wishlist.js`, `wishlist.css`): अमेज़न इंडिया स्तर का मल्टी-लिस्ट विशलिस्ट व गिफ्ट रजिस्ट्री हब। 3 सेलिब्रेशन कैटेगरीज (Birthday & Milestone, Wedding & Housewarming, Tech Workspace & Student Setup), एक्टिव रजिस्ट्री डैशबोर्ड, लाइव इवेंट काउंटडाउन टाइमर विथ मेमोरी लीक प्रिवेंशन (`clearInterval` on unload), प्रोग्रेस व गोल ट्रैकर (% fulfilled bar, stats strip), 1-क्लिक शेयर लिंक व व्हाट्सएप शेयरिंग, इन-पेज गिफ्टिंग इंजन (कार्ट सिंक विथ गिफ्ट टैग व रजिस्ट्री प्रोग्रेस रीकैलकुलेशन), 751-आइटम कैटलॉग पिकर मोडल विथ सर्च व कैटेगरी पिल्स, क्रिएट रजिस्ट्री मोडल (शीर्षक, श्रेणी, तारीख, होस्ट, पता, प्राइवेसी), विशलिस्ट आइटम प्रायोरिटी बैजेस (High, Medium, Low), पर्सनल नोट्स बॉक्स, मूव-टू-अदर-लिस्ट ड्रॉपडाउन, `electromart_wishlist_v1` स्ट्रिंग ऐरे के साथ 100% बैकवर्ड कम्पैटिबिलिटी व स्टेट सिंक, 11 भारतीय भाषाओं में पूर्ण डिक्शनरी और 59/59 टेस्ट सूट्स 100% उत्तीर्ण।
- **चरण 28:** ElectroMart Verified Customer Reviews Video & Photo Gallery Hub (`customer-media.html`, `customer-media.js`, `customer-media.css`, `product-detail.html`, `product-detail.js`, `product-detail.css`): अमेज़न इंडिया स्तर का सत्यापित ग्राहक वीडियो व फोटो गैलरी हब। हीरो बैनर विथ लाइव स्टैट्स (कुल अपलोड्स, हाई-रेज़ तस्वीरें, अनबॉक्सिंग वीडियोज़, सत्यापित खरीदार प्रतिशत), मीडिया टाइप पिकर (All, Photos Only, Videos Only), लाइव सर्च व 6 कैटेगरी पिल्स, 3-वे सॉर्ट (Most Recent, Most Helpful, Highest Rated), रेस्पॉन्सिव मेसनरी कार्ड्स विथ वीडियो प्ले ओवरले व सटीक ड्यूरेशन बैजेस (`▶ 0:48`), 2-कॉलम फुल-स्क्रीन लाइटबॉक्स मोडल विथ कीबोर्ड नेविगेशन (`ArrowLeft`, `ArrowRight`, `Escape`) व थंबनेल स्क्रबर स्ट्रिप, ऑडियो/वीडियो मेमोरी हाइजीन (`stopActiveVideoPlayback` विथ पॉज़, `removeAttribute('src')`, और `load()`), 1-क्लिक हेल्पफुल वोटिंग (`electromart_helpful_votes_v1`), इन-मोडल 1-क्लिक कार्ट एड (`electromart_cart_v1`) विथ लाइव हेडर बैज सिंक, कस्टमर अपलोड मोडल विथ ड्रैग-एंड-ड्रॉप ज़ोन व लाइव प्रीव्यूज़, PDP डीप-लिंकिंग (`#customerMediaGallery` स्ट्रिप, वीडियो ड्यूरेशन बैज, क्लिक-टू-लाइटबॉक्स, और `customer-media.html?productId=...` फ़िल्टर लिंक), हेडर, अकाउंट व साइटमैप इंटीग्रेशन, 11 भारतीय भाषाओं में 48+ कीज़, और 60/60 टेस्ट सूट्स 100% उत्तीर्ण।
- **चरण 29:** ElectroMart 3D Showroom & Virtual Workspace Studio (`showroom.html`, `showroom.js`, `showroom.css`, `workspace-builder.html`, `workspace-builder.js`, `workspace-builder.css`, `product-detail.html`, `product-detail.js`, `product-detail.css`): अमेज़न इंडिया स्तर का 360° इंटरैक्टिव टर्नटेबल व्यूअर विथ इनर्शियल ड्रैग/टच रोटेशन (`requestAnimationFrame`), लाइव एंगल डिस्प्ले (`0°..359°`), 4 इंटरेक्टिव हार्डवेयर हॉटस्पॉट एनोटेशन्स विथ ऑर्बिट कोऑर्डिनेट्स व पॉपओवर, 4 फिनिश कलर्स स्विचर, एआर/रूम स्केल सिम्युलेटर मोडल (4 बैकड्रॉप्स, 4 लाइटिंग मोड्स, डायमेंशन मेजरमेंट टेप, स्केल स्लाइडर), 6-स्लॉट मॉड्यूलर वर्चुअल वर्कस्पेस स्टूडियो विथ 2.5D डेस्क कैनवास, 4 क्विक प्रीसेट्स, पोर्ट्स व पावर वॉटेज हेडरुम कम्पैटिबिलिटी इंजन, 10% बंडल डिस्काउंट व 18% जीएसटी ब्रेकडाउन, 1-क्लिक कम्प्लीट सेटअप कार्ट सिंक, शेयरेबल URL स्टेट, PDP डीप-लिंक फ्लो, 11 भाषाएं और 61/61 टेस्ट सूट्स 100% उत्तीर्ण।
- **चरण 30:** ElectroMart Device Trade-In & Exchange Hub (`exchange.html`, `exchange.js`, `exchange.css`, `product-detail.html`, `product-detail.js`, `product-detail.css`, `cart.html`, `cart.js`, `checkout.html`, `checkout.js`, `orders.js`, `tracking.html`, `tracking.js`): अमेज़न इंडिया स्तर का डिवाइस ट्रेड-इन व एक्सचेंज हब। 4-चरणीय डायनामिक वैल्यूएशन कैलकुलेटर (5 कैटेगरीज़: स्मार्टफ़ोन, लैपटॉप, टैबलेट, स्मार्टवॉच, ऑडियो), 30+ प्रीमियम मॉडल्स कैटलॉग, 3-पॉइंट कंडीशन असेसमेंट, अप-टू ₹25,000 डिस्काउंट + ₹1,000 इलेक्ट्रोमार्ट ट्रेड-इन बोनस, ट्रेड-इन वाउचर कोड (`EM-EX-XXXXXX`), डोरस्टेप हैंडओवर चेकलिस्ट व FAQ, PDP बायबॉक्स रेडियो टॉगल ("Without Exchange" vs "With Exchange"), 6-डिजिट पिनकोड वैलिडेटर, इन-पेज वैल्यूएशन मोडल विथ 15-डिजिट IMEI / 6-18 कैरेक्टर सीरियल नंबर वैलिडेशन, रियल-टाइम इफेक्टिव प्राइस रिफ्लेक्शन, कार्ट व चेकआउट ऑर्डर समरी में एक्सचेंज डिस्काउंट डिडक्शन, डिलीवरी बॉय हैंडओवर नोटिस, ऑर्डर ऑब्जेक्ट में `exchangeDetails` रिकॉर्डिंग, ऑर्डर्स हिस्ट्री बैज, लाइव डिलीवरी ट्रैकिंग हैंडओवर चेकलिस्ट बैनर, 11 भाषाएं और 62/62 टेस्ट सूट्स 100% उत्तीर्ण।
- **चरण 31:** ElectroMart Certified Renewed Electronics Hub (`renewed.html`, `renewed.js`, `renewed.css`, `product-detail.html`, `product-detail.js`, `product-detail.css`, `cart.js`, `checkout.js`, `invoice.js`): अमेज़न रिन्यूड स्तर का सर्टिफाइड रीफर्बिश्ड स्टोर। 24 प्रीमियम एसकेयू (ग्रेड ए 90%+, ग्रेड बी 85%+, ग्रेड सी 80%+ बैटरी हेल्थ), 47-पॉइंट डायग्नोस्टिक क्वालिटी चेक, पर्सनल इको-इम्पैक्ट कैलकुलेटर (ई-वेस्ट, कार्बन, ट्रीज़), पीडीपी अल्टरनेटिव बॉक्स, इनवॉइस व कार्ट 6-महीने वारंटी इंटीग्रेशन, 11 भाषाएं और 63/63 टेस्ट सूट्स 100% उत्तीर्ण।
- **चरण 32:** ElectroMart Protect & Care Warranty Hub (`warranty.html`, `warranty.css`, `warranty.js`, `product-detail.html`, `product-detail.js`, `cart.js`, `checkout.js`, `invoice.js`, `orders.js`): डिवाइस प्रोटेक्शन प्लान (ElectroMart Protect व ElectroMart Care), कैशलेस रिपेयर, 3-चरणीय क्लेम विज़ार्ड (`EM-CLM-XXXXX`), पीडीपी ऐड-ऑन, सैक 998714 व 18% जीएसटी इनवॉइस, 11 भाषाएं और 64/64 टेस्ट सूट्स 100% उत्तीर्ण।
- **चरण 33:** ElectroMart Electronics Recycling & E-Waste Pickup Hub (`ewaste.html`, `ewaste.js`, `ewaste.css`): ई-कचरा प्रबंधन, फ्री डोरस्टेप पिकअप शेड्यूलिंग, ग्रीन रिवॉर्ड पॉइंट्स व कूपन क्रेडिट, और रीसाइक्लिंग सर्टिफिकेट जनरेटर।
- **चरण 34:** Frequently Bought Together (FBT) & Smart Bundle Engine (`bundle-engine.js`, `product-detail.html`, `product-detail.js`): ऑटो-पेयरिंग स्मार्ट बंडल इंजन, स्टॉक-अवेयर फॉलबैक्स, बंडल डिस्काउंट डिडक्शन।
- **चरण 35:** ElectroMart Live Shopping & Stream Hub (`live-shopping.html`, `live-shopping.js`, `live-shopping.css`): इंटरएक्टिव वीडियो प्लेयर, होस्ट व वेरिफाइड बायर चैट, फ्लैश डील्स और पीडीपी कॉलआउट।
- **चरण 36:** Smart Home & IoT Appliance Ecosystem Hub (`smarthome.html`, `smarthome.js`, `smarthome.css`): रूम व इकोसिस्टम विज़ुअलाइज़र, कम्पैटिबिलिटी चेकर, रूटीन प्रीव्यूज़, और 1-क्लिक कार्ट एडिशन।
- **चरण 37:** ElectroMart Global Store & Cross-Border Delivery Hub (`global.html`, `global.css`, `global.js`, `product-detail.html`, `product-detail.js`): 5% सीमा शुल्क व 18% IGST कैलकुलेटर, स्टैंडर्ड (₹499) व एक्सप्रेस (₹1,299) फ्रेट, पासपोर्ट/आधार/DL KYC सत्यापन पोर्टल विथ मास्किंग, 100% DDP गारंटी, पीडीपी बायबॉक्स एकीकरण, 11 भाषाएं और 71/71 टेस्ट सूट्स 100% उत्तीर्ण।
- **चरण 38:** ElectroMart Launchpad & Innovative Tech Hub (`launchpad.html`, `launchpad.css`, `launchpad.js`, `product-detail.html`, `product-detail.js`, `product-detail.css`, `header.html`, `header.js`, `sitemap.xml`): उभरते भारतीय हार्डवेयर स्टार्टअप्स के लिए शोकेस, नामांकित ऑफर IDs, INR pricing/MRP/early-bird reservation flow, funding progress, category filters, product details modal, सुरक्षित application persistence, 11 भाषाएं और deterministic PDP callout; 71/71 frontend suites तथा 74/74 backend unit tests PASS।
- **चरण 39:** ElectroMart Gaming & eSports Arena (`gaming.html`, `gaming.css`, `gaming.js`, `product-detail.html`, `product-detail.js`, `product-detail.css`): dark cyber/neon arena थीम, कस्टम रिग कॉन्फ़िग्युरेटर (CPU/GPU/RAM/storage/resolution), deterministic FPS अनुमानक (`window.ElectroMart.Gaming.calculateFpsEstimate`), ई-स्पोर्ट्स व क्रिएटर स्पॉन्सरशिप पोर्टल (bounded local persistence), namespaced `gaming-rig-*`/`gaming-gear-*` कार्ट इंटीग्रेशन, deterministic PDP callout, 11 भाषाएं; `scratch/test-amazon-gaming-arena.js` PASS (8/8), 73/73 frontend suites तथा 74/74 backend unit tests PASS (147/147 total)।
- **चरण 40:** ElectroMart Student & Educator Campus Store (`edu-store.html`, `edu-store.css`, `edu-store.js`)
- **चरण 41:** ElectroMart B2B Corporate Bulk Trade-In Hub (`trade-in.html`, `trade-in.css`, `trade-in.js`)
- **चरण 42:** ElectroMart Loyalty & Rewards Marketplace (`loyalty.html`, `loyalty.css`, `loyalty.js`)
- **चरण 43:** ElectroMart Subscription & Recurring Orders Hub (`subscriptions.html`, `subscriptions.css`, `subscriptions.js`)
- **चरण 44:** ElectroMart BNPL & EMI Hub (`emi.html`, `emi.css`, `emi.js`)
- **चरण 45:** ElectroMart Corporate Gifting & Bulk Orders Hub (`corporate-gifting.html`, `corporate-gifting.css`, `corporate-gifting.js`)
- Corporate registries backend `/api/corporate/registry` पर authenticated बनें; owner/organization authorization या scoped share token के बिना read/update न हों। Registry data localStorage में authoritative रूप से न रखें; GSTIN format validation को external GST registration verification न मानें।
- **चरण 46–47:** ElectroMart Digital Gift Cards Hub (`gift-cards.html`, `gift-cards.css`, `gift-cards.js`): इंटरएक्टिव कार्ड प्रिव्यू और कस्टमाइजेशन; claim code केवल captured online payment के बाद backend `crypto.randomBytes(12).toString('hex')` से जारी करे। Redemption, balance और user identity server-authoritative हों; checkout में Gift Card तथा वैकल्पिक wallet रकम server पर reserve हों और केवल शेष `amountDue` payment gateway को भेजें। Client-supplied amount/user ID को भरोसेमंद न मानें।
- **desktops.html UI पॉलिश (Quick Fix):** Amazon-स्टाइल पॉलिश (`desktops.css`, `scratch/test-desktops-ui.js`)
- **ब्रांड सुरक्षा:** 100% शुद्ध ElectroMart ब्रांडिंग, 0 दृश्य third-party marketplace टेक्स्ट, स्थायी गार्डरेल टेस्ट (`scratch/test-brand-safety-and-legal-compliance.js`)।

- **चरण 47:** ElectroMart Dedicated Coupons & Promo Deals Hub (`coupons.html`, `coupons.js`, `coupons.css`, `checkout.js`, `orderCommerce.js`): Amazon Coupons Hub स्तर का टीयर-टिकट कूपन कार्ड्स इंटरफ़ेस, 1-क्लिक 'Clip Coupon' / 'Clipped ✓' इंटरेक्टिव बैज, `electromart_clipped_coupons_v1` लोकल सिंक, चेकआउट ऑटो-अप्लाई चिप्स बार, सर्वर-ऑथॉरिटेटिव डिस्काउंट वैलिडेशन (`GET /api/orders/coupons`, `POST /api/orders/coupons/validate`), 11 भाषाएं और 82/82 टेस्ट सूट्स 100% उत्तीर्ण।
- **चरण 48:** ElectroMart Buy Again & Fast Reorder Hub (`buy-again.html`, `buy-again.js`, `buy-again.css`): authenticated `/api/orders/my` history aggregation, स्पष्ट sample catalog fallback, purchase frequency and last-order badges, catalog price-drop comparison, quantity-aware cart/checkout actions, date/category filters, shared navigation, sitemap entry, 11-language dictionary, and `scratch/test-amazon-phase48.js` regression coverage.
- **चरण 49:** ElectroMart Personalized Recommendations & Frequently Viewed Together Engine (`recommendations.js`, `recommendations.css`, `index.html`, `product-detail.html`, `product-detail.js`): deterministic, local browsing-affinity ranking with an in-stock catalog fallback, bounded on-device co-view signals, homepage and product-detail carousels, 11-language customer copy, and `scratch/test-amazon-phase49.js` contract coverage.
- **चरण 50–53:** Customer Reviews/Q&A API (`productReviewRoutes.js`, `reviews.js`), Secure Auth & PII Encryption Normalization, Storefront Design Tokens (`amazon-theme.css`), CI Visual Baselines (`qa-ui-smoke.js`), और Deployment Readiness.
- **चरण 54–55:** Unified Department Hubs (`computers.html`, `laptops.html`, `printers.html`, `department-hub.css`, `department-hub.js`, `catalog-brands.js`) और Storefront Theme Audit: 240px बायाँ फ़िल्टर साइडबार + 1fr डील कार्ड ग्रिड (`Limited time deal`, strikethrough `M.R.P.`, `FREE Delivery by ElectroMart`, `#ffd814` Add to Cart), `electromart_cart_v1` ऑब्जेक्ट मैप सिंक, सटीक `deptMatch` (ThinkPad-in-printers एवं phone/TV-in-computers फिक्स) व सक्रिय पार्ट फ़िल्टरिंग, सभी नेविगेशन/होमपेज लिंक्स का `computers.html`/`laptops.html`/`printers.html` से एकीकरण, `products.css` हेडर/कार्ट-बैज सुधार, और सभी कोर पेजों पर एकीकृत `Barlow` टाइपोग्राफी; `scratch/test-amazon-theme-audit.js` सहित 91/91 फ्रंटएंड व 175/175 बैकएंड टेस्ट (266/266) PASS।

### B. आगामी चरण (Next Recommended Phases for Future Agents):
- **Phase 50 Customer Reviews, Verified Ratings & Community Q&A:** `productReviewRoutes.js` provides public review listing plus authenticated submission and idempotent helpful votes. Verified purchase status comes from the signed-in user's paid/delivered order; reviewer names use contextual PII encryption. `reviews.js` is the shared API client, while the existing product detail review and Q&A experience remains the canonical UI. `scratch/test-amazon-phase50.js` verifies page wiring, filters, API contract, PII rule, i18n, and branding; backend integration coverage lives in `backend/tests/product-reviews.test.js`.
- **Phase 51 Secure Auth, Server Ratings & Community Q&A:** Backend-issued JWTs are retained in the existing session shape; local preview sessions do not contain pretend credentials. Public review and question responses use display DTOs, rating summaries and filters come from the review API, and Q&A writes use authenticated endpoints. Review text, question/answer content, and display names are contextually encrypted at rest; SQLite collections are normalized. Focused contracts: `scratch/test-amazon-phase51.js`, `backend/tests/product-reviews.test.js`, and `backend/tests/sqlite-store.test.js`.
- **Phase 52 Storefront Theme, CSS/Script Discipline & Visual Baselines:** Shared storefront typography, card shadows, spacing, and CTA tokens are defined in `amazon-theme.css` and consumed by coupons, Buy Again, gift card, and corporate gifting hubs. Homepage inline presentation declarations live in `index-inline.css`; `products.html` loads the shared search module in canonical order, while PDP review styles load from `<head>`. `qa-ui-smoke.js --visual-only` refreshes only the seven Phase 52 screenshots using local fixtures; it preserves the six real core smoke screenshots generated by the standard UI suite. CI runs both capture paths before verifying the 13-image manifest. The complete baseline covers PDP reviews/Q&A, both hubs, Hindi desktop/mobile, and Urdu RTL desktop/mobile. - **Phase 52+ Mobile Header Responsive Polish (Completed 13 Dec 2026):** The pre-existing mobile `.top-nav` horizontal overflow at 390px (`pageWidth` 764/736 observed in `qa-ui-smoke.js --visual-only` on `buy-again-hi-mobile` & `coupons-ur-mobile` after `e659e4b`) is fixed by the `@media (max-width: 600px)` compact header block in `amazon-theme.css`: the header row wraps, the location button collapses to its pin with an `aria-label` in both `header.html` and `header.js`, action-card labels are dropped, `Returns & Orders` moves to the drawer/account flyout, and search owns a full-width second row. Verification: `pageWidth` 390/390, 0 console errors, 7/7 visual cases; current verification target is 91 frontend suites + 175 backend unit tests = 266 passing checks, plus brand-safety verification. Windows CI visual baselines for the two mobile captures should be re-locked in CI (`npm run smoke:ui` then `npm run smoke:baseline:lock`) because their PNG hashes are layout-dependent.

---

## Universal Agent Rules & Execution Guidelines Framework

### 1. Workspace and directory integrity
- The single source of truth is the repository root opened in the active workspace.
- All agents and tools must work inside that project directory only; use workspace-relative paths instead of machine-specific absolute paths.
- Do not create parallel project folders, copied worktrees, or duplicate project directories.
- Do not create duplicate source files such as `product-detail-v2.html`, `copy_cart.js`, or `test_new.js`; edit the owning project files directly.

### 2. Code stability and overwrite protection
- Read the relevant local code path and its nearby tests before deleting, replacing, or substantially rewriting working logic.
- Preserve existing behavior, public DOM contracts, storage schemas, and backward compatibility unless the approved feature explicitly requires a change.
- Preserve the required script order: `translations.js` -> `products-data.js` -> `universal-i18n-bus.js` -> `header.js` -> `menu-manager.js` -> `auth-state.js` -> `shared-search.js` -> page-specific JavaScript.
- Keep all script tags inside the document body and load page-specific scripts only after shared dependencies.
- Put new globals under the approved `window.ElectroMart` namespace or keep them inside a local scope; avoid unrelated global variables and function collisions.

### 2A. Single website and canonical launch policy
- The only canonical application root is the repository root opened in the active workspace.
- The only canonical launch command is `npm start`, which runs `launch-electromart.js`.
- `launch-electromart.js` is the single owner of local service startup: frontend `http://127.0.0.1:5500/index.html` and backend API `http://127.0.0.1:4000/api`.
- Existing `.bat`, `.ps1`, QA, smoke, and release scripts are wrappers or verification tools; they must not be treated as separate website entry points.
- Do not create any new launcher, server, `index` copy, alternate frontend root, duplicate project folder, or parallel static-server configuration without explicit approval.
- Before starting services, check whether ports `5500` or `4000` are already occupied; reuse the canonical service or stop only the process created by the current task.
- A Git worktree is not a second deployable website. Agents must not edit `Electronic-Store.worktrees` for the main project task and must not register another worktree or branch as a substitute for the canonical root.

### 3. Data, tax, and brand safety
- Use existing approved localStorage keys and schemas. New keys require a clear feature-specific need and the `electromart_*_v1` convention.
- Do not alter GST/HSN product calculations or warranty/service tax rules without explicit scope and focused tests.
- Customer-visible UI, translations, badges, tooltips, generated labels, legal-facing content, and new documentation must use ElectroMart branding only and must not expose third-party marketplace names.
- Before completing work, run `scratch/test-brand-safety-and-legal-compliance.js`; any customer-visible third-party marketplace reference is a release blocker.

### 4. Multilingual i18n
- Keep all 11 supported language dictionaries centralized in `translations.js`: `en`, `hi`, `ta`, `te`, `kn`, `ml`, `bn`, `mr`, `ur`, `pa`, and `gu`.
- Do not create separate translation files for feature labels.
- Preserve the dual-write language storage convention for `electromart_lang_v1` and `electromart_lang`.

### 5. TDD and quality gates
- Before changing code, run the existing frontend and backend pre-flight suites when the environment permits. For verified baseline, current expected counts are 81 frontend suites and 151 backend tests; check `PROJECT_HANDOVER_ROADMAP.md` for the latest recorded results.
- For every new feature, create and run a focused failing test before implementation.
- After implementation, run the focused test first, then `node scratch/run_all_tests.js`, then `npm --prefix backend run test:unit`.
- Work is not complete until the focused suite and both regression suites pass, or a blocker is explicitly documented.

### 5A. Sensitive snapshot preservation — mandatory
- Never restore `backend/src/data/db.json` or `backend/src/data/db.json.bak` from `HEAD` or a remote; committed historical snapshots contain plaintext PII/OTP data.
- Never commit or push `backend/.env` or the local encrypted JSON snapshots. The local snapshots use a local-only `PII_ENCRYPTION_KEY`; check the handover for their last verified state.
- Do not expose PII or secrets while checking snapshots. Preserve `stash@{0}` unless the user explicitly authorizes changing it.

### Mandatory agent directive

> सभी AI एजेंट ध्यान दें: प्रत्येक कार्रवाई active workspace में खुले मुख्य project repository के अंदर ही करें। नई duplicate files या project copies न बनाएं, पुराने working code और script order को सुरक्षित रखें, और काम समाप्त करने से पहले focused तथा full regression tests चलाकर परिणाम दर्ज करें।
>
> वेबसाइट launch करने के लिए केवल `npm start` और `launch-electromart.js` का उपयोग करें। नया launcher, alternate frontend root, duplicate `index.html`, parallel server या दूसरा project folder बनाना निषिद्ध है।
---
## 6. Code Review & Quality Gates (Mandatory)

- **Pre-commit hooks**: ESLint + Prettier + type-check (`npm run lint`, `npm run typecheck`) हर commit से पहले चलने चाहिए — `husky` से enforce करें।
- **PR template**: हर PR में `## Summary`, `## Breaking Changes`, `## Test Plan`, `## Screenshots / Video`, `## Checklist` सेक्शन अनिवार्य।
- **Approval rule**: कम से कम 1 senior agent/human review बिना merge न हो; self-merge निषिद्ध।
- **Coverage floor**: नए code पर ≥80% unit coverage; critical paths (cart, checkout, payments, auth) पर ≥95% — `npm run test:coverage` से enforce।
- **Bundle size budget**: नया JS/CSS जोड़ने पर `npm run build -- --analyze` से size delta ≤5KB gzipped; breach = block।
- **Dependency freshness**: `npm audit --audit-level=high` हर PR पर; high/critical = block, `npm outdated` monthly review।

## 7. Accessibility Standards (WCAG 2.1 AA — Non-Negotiable)

- **Semantic HTML**: `<button>`, `<nav>`, `<main>`, `<section>`, `<article>`, `<header>`, `<footer>` — कभी `<div onclick>` न लिखें।
- **Focus management**: हर modal/drawer खुलने पर focus trap, `Escape` से बंद, वापस trigger element पर focus return।
- **ARIA**: `aria-label`, `aria-live="polite"`, `role="status"`, `aria-expanded`, `aria-controls`, `aria-describedby` सभी interactive elements पर सही लगे हों।
- **Color contrast**: टेक्स्ट ≥4.5:1, large text (≥18px/14px bold) ≥3:1, UI components (borders, icons) ≥3:1 — automated `axe-core` check CI में।
- **Keyboard**: हर action `Tab`/`Shift+Tab`/`Enter`/`Space`/`Arrow keys` से पहुंच योग्य; focus indicator visible (`outline` कभी `none` न हो बिना replacement के)।
- **Screen reader**: `alt` text meaningful हो (content images के लिए कभी खाली नहीं); decorative = `alt=""`; `role="img"` + `aria-label` जहां ज़रूरी।
- **Reduced motion**: `@media (prefers-reduced-motion: reduce)` पर सभी animations/transitions/auto-play disable।
- **Language declaration**: `<html lang>` हर page पर सही हो; RTL languages (`ur`) के लिए `dir="rtl"` + CSS logical properties (`margin-inline-start`)।

## 8. Security Rules

- **No secrets in code**: API keys, tokens, DB passwords, JWT secrets केवल `backend/.env` में (`.gitignore` में हों) — कभी repo में commit न हों।
- **PII at rest**: `PII_ENCRYPTION_KEY` को `backend/.env` या deployment secret store में रखें; strict runtimes में यह आवश्यक है। JSON/SQLite snapshot writes पर name, email, address, phone/mobile, GSTIN और order-notification destinations AES-256-GCM से encrypt होते हैं; API responses में middleware इन्हें decrypt करता है। SQLite corporate invoice/registry tables index केवल non-PII identifiers, status और dates; संवेदनशील fields encrypted JSON में रहें। Key कभी hardcode या log न करें। Structured logs में email/phone/name mask, address/GSTIN/IMEI redact, request query हटाएं और client/error details को raw न लिखें।
- **Dev tunnel/API configuration**: `DEV_TUNNEL_HOST` केवल development में optional bare DNS hostname है; scheme, port, path, query, local/IP hosts अस्वीकार हों। Tunnel configured हो तो `PUBLIC_API_BASE_URL` का hostname उसी से match हो और HTTPS हो। Staging/production में `DEV_TUNNEL_HOST` निषिद्ध है; कोई static tunnel hostname fallback न जोड़ें। `open-electromart-online.ps1` चलाने के लिए यह variable अनिवार्य है; script केवल configured host उपयोग करती है और temporary quick tunnels स्वतः नहीं बनाती। Frontend API base URL `/api/config.js` से `window.__ELECTROMART_CONFIG__` में आता है; unset `PUBLIC_API_BASE_URL` पर same-origin `/api` proxy fallback रहता है।
- Corporate registry recipient name/email, GSTIN और billing address भी persistence से पहले PII field encryption से गुजरें। Registry share token केवल एक बार client को दिया जाए; storage में केवल उसका SHA-256 hash रखें।
- **Input validation**: Client + Server दोनों तरफ — shared Zod/JSON Schema schemas (`shared/schemas/`) से validate करें।
- **XSS prevention**: `innerHTML` केवल trusted/sanitized data के लिए (DOMPurify), बाकी `textContent` या framework auto-escaping।
- **CSP headers**: `Content-Security-Policy` header सख्त — `script-src 'self' 'nonce-...'`; inline scripts केवल `nonce` के साथ।
- **CSRF protection**: State-changing endpoints (POST/PUT/DELETE/PATCH) पर `SameSite=Strict` cookies + CSRF token header।
- **Rate limiting**: Auth (`/api/auth/*`), search, API endpoints पर per-IP/per-user limits (token bucket)।
- **PII masking**: Logs/analytics/telemetry में email/phone/name mask करें (`a***@b.com`, `98****1234`, `R***h`)।
- **Dependency scanning**: `npm audit --audit-level=high` हर PR पर; `package-lock.json` commit होता है।

### 8A. OTP, Smart Trust Score और पिकअप/रिटर्न सुरक्षा नियम (Phase 71/72 — अनिवार्य)

- **एक ही OTP इंजन:** कोई भी नया OTP कोड केवल `backend/src/lib/otpSecurity.js` से बने — `sha256(code:pepper)` hash, 6-अंकीय single-use कोड, 5 मिनट TTL, 30 सेकंड resend cooldown, 10 मिनट में अधिकतम 3 अनुरोध, 3 गलत प्रयासों पर 15 मिनट lockout। चैनल केवल `email`, `sms`, `whatsapp`। **plaintext OTP कभी persist/log न करें** (`code` field लिखना वर्जित; केवल `codeHash`)। `authOtp.js` और `orderOtp.js` इसी इंजन के façade हैं — इन्हें दोबारा न लिखें।
- **सोशल साइन-इन:** `GET /api/auth/social/authorize` से `state` + `nonce` लें, single-use सत्यापित करें (`409 OAUTH_STATE_INVALID`); स्पष्ट GDPR/अंतर्राष्ट्रीय डेटा सहमति के बिना `428 GDPR_CONSENT_REQUIRED`; नए सोशल खाते पर WhatsApp/SMS स्टेप-अप OTP के बिना `428 SOCIAL_PHONE_OTP_REQUIRED`; `socialConsent` संस्करण और timestamp संग्रह करें।
- **ट्रस्ट स्कोर:** `backend/src/lib/trustScore.js` ही एकमात्र स्रोत है (0–100, baseline 70, स्वच्छ प्रीपेड डिलीवरी +5 capped +30, दुरुपयोगी COD रद्द/अत्यधिक रिटर्न −15, धोखाधड़ी −20, भुगतान विफलता −5)। COD तब बंद जब स्कोर 40 से कम या 30 दिनों में 3 से अधिक तेज़ COD रद्द; विश्वसनीय प्रीपेड के लिए 1-Click चेकआउट बना रहे। स्कोर client से कभी न भेजें/न पढ़ें।
- **ऑर्डर/रद्द/रिटर्न गेट:** COD, ₹10,000+ और नए/कम-ट्रस्ट ऑर्डर `POST /api/orders/otp/request` से गुजरें (`428 ORDER_OTP_REQUIRED`); रद्दीकरण में कारण अनिवार्य (`400 CANCELLATION_REASON_REQUIRED`) और post-dispatch/restricted खातों पर `POST /api/orders/:id/cancel/otp`; रिटर्न पर `POST /api/orders/:id/return/otp` + Open-Box सीरियल/IMEI + टैंपर-एविडेंट सील घोषणा। प्रत्येक प्रयास `orderCancellationLog`/`orderOtpChallenges` में लॉग हो।
- **पिकअप/रिटर्न नियम:** `backend/src/lib/pickupRules.js` ही एकमात्र स्रोत है — 48 घंटे होल्ड, ₹10,000+ पर मूल सरकारी फोटो ID, `EM-…`/15-अंकीय IMEI का idempotent लॉक और इनवॉइस पर मुद्रण, डुप्लिकेट/पुराने सीरियल दावे अस्वीकार, वेयरहाउस QC सीरियल मिलान, 5%/10% रीस्टॉकिंग फी, रिफंड केवल स्रोत-खाते में (काउंटर नकद पूर्णतः वर्जित)।
- **चेकआउट/ऑर्डर UI:** fulfillment/pickup/OTP पैनल की keys `checkout.js` में ही रखें; `orders.js` में कारण+OTP और सीरियल+सील फॉर्म; `invoice.js` में पिकअप हैंडओवर + सीरियल पंक्ति। कोई भी नया customer-facing वाक्य 11 भाषाओं (`PHASE71_TRUST_PICKUP_I18N`) में जोड़ें और `scratch/test-amazon-phase71.js` + `backend/tests/phase71-order-security.test.js` हरे रखें।

## 9. Performance Budgets (Enforced in CI)

| Metric | Budget | Tool |
|--------|--------|------|
| LCP (Largest Contentful Paint) | ≤2.5s | Lighthouse CI |
| CLS (Cumulative Layout Shift) | ≤0.1 | Lighthouse CI |
| TBT (Total Blocking Time) | ≤200ms | Lighthouse CI |
| JS bundle (gzipped, initial) | ≤120KB | webpack-bundle-analyzer / `npm run build -- --analyze` |
| CSS (gzipped) | ≤30KB | — |
| Image weight/page | ≤500KB | — |
| Third-party requests | ≤10 | — |
| TTI (Time to Interactive) | ≤3.5s | Lighthouse CI |

- **Regression gate**: नया feature merge से पहले सभी budgets pass होने चाहिए — Lighthouse CI job fail = merge block।

## 10. Testing Strategy

- **Unit (Jest/Vitest)**: Pure functions, utils, engines (discount, GST, FPS, verification) — fast, isolated, deterministic।
- **Integration (Playwright)**: Critical user flows — add-to-cart → checkout → order confirmation → tracking; cross-browser (Chromium, Firefox, WebKit)।
- **Visual regression (Chromatic/Percy)**: Key pages (PDP, cart, checkout, account, hub pages) — baseline से pixel diff ≤0.5%।
- **Contract tests**: API schemas (OpenAPI 3.0) — frontend/backend sync; breaking change = CI fail।
- **i18n smoke**: हर language (`en, hi, ta, te, kn, ml, bn, mr, ur, pa, gu`) में 1 बार full page render + no missing keys।
- **A11y audit**: `axe-core` हर PR पर — violations = fail।
- **Flaky test quarantine**: >2 बार flaky → quarantine label + fix within 48h; quarantine tests CI gate block नहीं करते लेकिन visibility रहती है।

## 11. Internationalization Workflow (11 Languages)

- **Single source**: `translations.js` में `window.EM_TRANSLATIONS` — कोई separate JSON/PO/YAML files नहीं।
- **Key naming**: `feature_subfeature_element` (snake_case, hierarchical) — e.g., `gaming_rig_configurator_cpu_label`।
- **Fallback chain**: `lang → en → key` — never blank; missing key = console warn + fallback।
- **Pluralization**: ICU MessageFormat syntax — `{count, plural, one {...} other {...}}`।
- **RTL support**: `ur` के लिए `dir="rtl"` + CSS logical properties (`margin-inline-start`, `padding-inline-end`, `border-inline-start`)।
- **Font fallbacks**: हर language के लिए `font-family` stack में Noto Sans <script> शामिल (e.g., `Noto Sans Devanagari`, `Noto Sans Tamil`, `Noto Nastaliq Urdu`)।
- **New key checklist**:
  1. English value add करें `ELECTROMART_<FEATURE>_I18N` block में।
  2. 10 अन्य भाषाओं में translate करें (ML-assisted + human review)।
  3. `scratch/test-brand-safety-and-legal-compliance.js` pass करे।
  4. Visual spot-check 320px/1440px दोनों में, RTL में `ur`।
- **Date/Number formatting**: `Intl.DateTimeFormat` / `Intl.NumberFormat` with `en-IN` locale for ₹, भारतीय calendar।

## 12. CSS Architecture (Amazon-style + ElectroMart Brand)

- **Methodology**: BEM (`block__element--modifier`) + CSS Custom Properties (design tokens)।
- **Design tokens**: `amazon-theme.css` में — colors (`--color-primary`, `--color-accent`), spacing (`--space-*`), typography (`--font-*`), shadows (`--shadow-*`), radii (`--radius-*`), z-index scale (`--z-*`)।
- **Utility classes**: केवल layout/spacing के लिए (`.d-flex`, `.gap-3`, `.p-2`, `.text-center`) — component styles BEM में।
- **No `!important`**: except focus-visible overrides vs global theme (`amazon-theme.css:2274` amber outline) — उस स्थिति में `outline: 3px solid var(--color-focus) !important;`।
- **Responsive**: Mobile-first, breakpoints: `320, 640, 1024, 1280, 1440` — container queries जहां appropriate।
- **Print styles**: `@media print` — हर transactional page (invoice, return slip, order detail, GST certificate) पर clean A4 rendering।
- **Dark mode ready**: `prefers-color-scheme: dark` support future के लिए — tokens के via switchable (`@media (prefers-color-scheme: dark) { :root { --color-bg: #0a0a0f; } }`)।
- **Animation**: `prefers-reduced-motion` respect — transitions केवल `transform`/`opacity` पर (GPU accelerated), layout-triggering properties avoid करें।

## 13. State Management Patterns

- **Server state**: React Query / SWR style — cache + stale-while-revalidate (backend API `/api/*`)।
- **Client state**: `localStorage` (`electromart_*_v1` keys) — synchronous, versioned (`_v1`), migratable (`migrateStorage()` utility)।
- **URL state**: Search params (`?category=laptops&page=2&sort=price_asc`) — shareable, bookmarkable, SSR-friendly।
- **Event bus**: `window.dispatchEvent(new CustomEvent('electromart:cartUpdated', { detail: {...} }))` — cross-tab sync via `storage` event।
- **No circular deps**: Page scripts only import shared utils (`shared/*.js`), never other page scripts।
- **Namespace**: सभी globals `window.ElectroMart.<Feature>` under — e.g., `ElectroMart.Gaming`, `ElectroMart.EduStore`, `ElectroMart.Business`।
- **Immutability**: State updates हमेशा new object/array — `Object.freeze` production में read-only views के लिए।

## 14. Dependencies & Build

- **Lockfile**: `package-lock.json` commit होता है — CI में `npm ci` (faster, reproducible)।
- **Audit**: `npm audit --audit-level=high` हर PR पर — high/critical = block।
- **Outdated check**: महीने में एक बार `npm outdated` review; major updates के लिए PR बनाएं।
- **No duplicate deps**: `npm ls` — single version per package; `dedupe` यदि ज़रूरी।
- **Build reproducibility**: `npm run build` deterministic (same input → same output hash) — `SOURCES_DATE_EPOCH` set करें।
- **Source maps**: Production में `hidden-source-map` (error tracking के लिए Sentry/Datadog, public नहीं)।
- **Tree shaking**: ES modules only — side-effect-free packages `package.json` में `"sideEffects": false`।
- **Bundle analysis**: `webpack-bundle-analyzer` output CI artifact के रूप में store करें।

## 15. Release Process

- **Versioning**: SemVer — `MAJOR.MINOR.PATCH` (breaking / feature / fix)।
- **Changelog**: `CHANGELOG.md` — [Keep a Changelog](https://keepachangelog.com/) format, हर release पर update।
- **Tagging**: `git tag v1.2.3` + `git push --tags`; annotated tag with release notes।
- **Rollback**: `git revert <commit>` + hotfix branch (`hotfix/v1.2.4`) — कभी force-push `main` पर नहीं।
- **Feature flags**: नए risky features `localStorage` flag के पीछे launch करें (`electromart_ff_<name>`) — instant rollback possible।
- **Canary**: Production पर 5% traffic → 24h monitor (error rate, latency, business metrics) → full rollout।
- **Release notes**: Auto-generated from merged PR titles + manual curation; stakeholders को notify।

## 16. Multi-Agent Collaboration Protocol

- **Work allocation**: एक समय पर एक agent एक feature — `git branch feat/<phase>-<slug>` (e.g., `feat/41-trade-in`)।
- **Handoff doc**: हर phase पूरा होने पर `HANDOVER.md` update — context, decisions, known issues, follow-up tasks।
- **Conflict resolution**: Same file पर simultaneous edits → human/lead agent resolve; `git merge --no-ff` for feature branches।
- **Knowledge sharing**: नया pattern/utility create करने पर `docs/patterns/<name>.md` में document करें (e.g., `docs/patterns/discount-engine.md`)।
- **Regression ownership**: अगर आपका change किसी existing test को break करता है → आप ही fix करें (blameless, लेकिन accountable)।
- **Communication**: Breaking changes से पहले `#dev-sync` channel / issue comment में announce करें।
- **Documentation sync**: Code change के साथ `AGENT_INSTRUCTIONS.md`, `PROJECT_STATUS.md`, `README.md` update atomic commit में।
---
## 17. Legal Protection & Trademark Risk Mitigation (CRITICAL — ZERO TOLERANCE)

> ⚠️ **LEGAL WARNING**: Amazon holds registered trademarks worldwide for "Amazon", "अमेज़न", and related marks. Unauthorized use in customer-facing content on `electromart.in` constitutes **trademark infringement** and **passing off** under Indian Trade Marks Act, 1999 and international IP law. Amazon's legal team actively monitors and enforces — **cease-and-desist, injunctions, and damages are real risks**.

### 17.1 Absolute Prohibitions (Customer-Facing — ZERO Occurrences Allowed)

| Context | Forbidden | Required ElectroMart Equivalent |
|---------|-----------|--------------------------------|
| **Visible text** | "Amazon", "अमेज़न", "अमेजन", "अमेजॉन" | "ElectroMart", "इलेक्ट्रोमार्ट" |
| **Translations** (all 11 langs) | Any transliteration of Amazon | "ElectroMart" / native script इलेक्ट्रोमार्ट |
| **Badges** | "Amazon's Choice", "Amazon Prime" | "ElectroMart's Choice", "ElectroMart Prime" |
| **Filters/UI** | "Amazon Filters", "Amazon Deals" | "ElectroMart Filters", "ElectroMart Deals" |
| **Alt/Title/Placeholder/Aria** | Any Amazon reference | ElectroMart equivalent |
| **Tooltips/Toasts/Notifications** | Amazon mentions | ElectroMart equivalent |
| **Error messages** | "Amazon server error" | "ElectroMart server error" |
| **Legal pages** (Terms, Privacy) | "Amazon.com", "Amazon India" | "electromart.in", "ElectroMart India" |

### 17.2 Internal Code — Safe but Documented

| Item | Status | Rule |
|------|--------|------|
| Legacy CSS classes (`.amazon-layout`, `.amazon-price-block`, `.ac-badge-pill`) | **Allowed internally** | **Never rename** — regression tests depend on them |
| Legacy DOM IDs (`#amazonsChoiceBadge`, `#amazonAccountGrid`) | **Allowed internally** | **Never rename** — tests/selectors depend on them |
| Test filenames (`test-amazon-*.js`) | **Allowed** | Internal only — never rendered to customer |
| Comments referencing Amazon | **Allowed** | Internal documentation only |
| Variable names (`amazonTheme`, `amazonConfig`) | **Allowed** | Internal scope only |

### 17.3 Automated Enforcement (Mandatory Gates)

| Gate | Tool | Frequency | Failure = |
|------|------|-----------|-----------|
| **Brand Safety Test** | `node scratch/test-brand-safety-and-legal-compliance.js` | Every commit (pre-commit hook) + CI | **Release blocker** |
| **Translation Audit** | Same test scans `translations.js` all 11 langs | Every commit | **Release blocker** |
| **HTML Content Scan** | Strips scripts/styles/comments, checks text nodes + attributes | Every commit | **Release blocker** |
| **PR Checklist** | Manual verification: "No Amazon text in customer-facing output" | Every PR | Merge block |

### 17.4 Pre-Release Legal Checklist (Must Complete Before Any Deploy)

```
☐ Run `node scratch/test-brand-safety-and-legal-compliance.js` — PASS
☐ Grep all 11 language dictionaries for "amazon|अमेज़न" — ZERO results
☐ Grep all HTML files for visible Amazon text — ZERO results  
☐ Check alt/title/placeholder/aria-label attributes — ZERO Amazon
☐ Verify all badges say "ElectroMart's Choice" / "ElectroMart Prime"
☐ Verify all filters say "ElectroMart Filters" / "ElectroMart Deals"
☐ Confirm `scratch/run_all_tests.js` = 81/81 PASS
☐ Confirm `cd backend && npm run test:unit` = 150/150 PASS
☐ Legal sign-off documented (if available)
```

### 17.5 Incident Response (If Amazon Reference Found in Production)

1. **Immediate**: Hotfix branch → remove reference → deploy within 1 hour
2. **Root cause**: How did it bypass gates? (test gap? manual edit? third-party lib?)
3. **Fix gate**: Add specific regex to brand safety test for the missed pattern
4. **Document**: `INCIDENT_LOG.md` with timeline, fix, prevention
5. **Notify**: Stakeholders + legal counsel (if available)

### 17.6 Third-Party Library Audit

- Any npm package that injects UI text (toast libraries, UI kits, analytics) **must be audited** for hardcoded "Amazon" strings
- Use `grep -r "amazon" node_modules/<pkg>/dist` before adding dependency
- If found: patch, fork, or reject the package

---

**THIS SECTION IS NON-NEGOTIABLE. ANY AGENT VIOLATING THIS WILL HAVE THEIR WORK REVERTED IMMEDIATELY.**
