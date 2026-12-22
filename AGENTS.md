# ElectroMart — AI Agent Guidelines & Architecture Manual (AI एजेंट दिशा-निर्देश)

> [!NOTE]
> **Canonical source:** यह फ़ाइल एक संक्षिप्त प्रवेश-बिंदु (concise entry-point) है। पूर्ण और अद्यतन मैनुअल (विस्तृत आर्किटेक्चर, Phase 1–40 रोडमैप, और Universal Agent Rules) के लिए **`AGENT_INSTRUCTIONS.md`** पढ़ें। वर्तमान स्थिति और टेस्ट-मेट्रिक्स के लिए **`PROJECT_STATUS.md`** देखें।

> [!IMPORTANT]
> **सभी AI एजेंट्स (VS Code, Claude, Copilot, Antigravity) के लिए अनिवार्य नियम:**
> 1. ElectroMart एक पूर्ण ई-कॉमर्स प्लेटफ़ॉर्म है जो परिचित भारतीय marketplace UX patterns और **11 भारतीय भाषाओं (i18n)** पर आधारित है।
> 2. **सख्त ब्रांड व कानूनी सुरक्षा नियम (Strict Legal & Brand Safety Rule):** वेबसाइट (`electromart.in`) के किसी भी customer-facing text, badge, dictionary value, alt/title/placeholder/aria label, tooltip या generated label में किसी third-party marketplace का नाम **पूर्णतः वर्जित (Strictly Prohibited)** है। वेबसाइट का नाम केवल और केवल **ElectroMart (`electromart.in` / इलेक्ट्रोमार्ट)** है।
> 3. **आंतरिक पहचानकर्ता सुरक्षित रखें:** legacy CSS क्लासें (उदा. `.amazon-layout`, `.amazon-price-block`, `.ac-badge-pill`) और आंतरिक DOM IDs (उदा. `#amazonsChoiceBadge`, `#amazonAccountGrid`) को **न बदलें** — स्टाइलशीट्स और regression टेस्ट उन पर निर्भर हैं। केवल दिखने वाला टेक्स्ट ElectroMart होना चाहिए।
> 4. किसी भी नए फीचर या बग-फिक्स से पहले `AGENT_INSTRUCTIONS.md` पूरा पढ़ें, ताकि पिछला कोई भी काम प्रभावित न हो।

---

## 0. LOCKED MASTER ROADMAP & EXECUTION PROTOCOL (Phases 108–112)

> [!CAUTION]
> **यह सेक्शन Lead Architect + OpenCode की संयुक्त (joint) स्वीकृत roadmap lock है और सभी AI agents के लिए अनिवार्य है।**

1. **Strict Protected Files Rule:** `backend/src/data/db.json`, `backend/src/data/db.json.bak`, `backend/.env`, `opencode.json`, और `openconfig.json` को **कभी भी touch, modify, stage, या commit न करें**। इनकी SHA-256 baseline को किसी भी काम से पहले और बाद में verify करें।
2. **Stash & Server Rule:** `stash@{0}` को **पूरी तरह intact** रखें — कभी drop/apply/pop न करें। **कभी भी local server शुरू न करें** (`npm start` या `node backend/src/server.js` न चलाएँ)।
3. **Hybrid 1-Phase-at-a-Time Protocol:** एक cycle में केवल **एक phase** पूरा करें। हर phase के बाद अनिवार्य रूप से:
   - full frontend regression (`node scratch/run_all_tests.js`),
   - backend unit regression (`npm --prefix backend run test:unit`),
   - security audit (`npm --prefix backend run security:audit`),
   - brand safety test (`node scratch/test-brand-safety-and-legal-compliance.js`),
   - live Render verification (deployed URL पर read-only checks),
   - सभी gates PASS होने पर ही `ROADMAP.md` में उस phase को `[x]` mark करें।
4. **Brand, Currency & i18n Rule:** पूरे platform पर **100% pure ElectroMart branding** और **Pan-India INR (`₹`) formatting** रखें। सभी नए customer-facing strings **11 Indian languages** (`en, hi, ta, te, kn, ml, bn, mr, ur, pa, gu`) में `translations.js` में जोड़ें और भाषा हमेशा दोनों storage keys (`electromart_lang_v1`, `electromart_lang`) में लिखें।

**Master roadmap का single source of truth:** [`ROADMAP.md`](./ROADMAP.md)

---

## 1. प्रोजेक्ट आर्किटेक्चर (Core Architecture Overview)

- **डेटा इंजन (Data Engine):** 751 इलेक्ट्रॉनिक्स उत्पाद दो जगह सिंक्रोनाइज़ रहते हैं —
  1. `products-data.js` (`window.EM_CATALOG` और `window.EM_CATALOG_MAP`) — फ्रंटएंड के लिए हाई-स्पीड इन-मेमरी कैटलॉग।
  2. `backend/src/data/db.json` — बैकएंड REST API डेटाबेस।
  सभी कीमतें **भारतीय रुपयों (₹ INR)** में हैं; किसी कीमत को मनमाने ढंग से पैसे या 100 से गुणा/भाग न करें।
- **अनुवाद इंजन (i18n):** डिक्शनरी `translations.js` — 11 भाषाएँ `en, hi, ta, te, kn, ml, bn, mr, ur, pa, gu`। रियल-टाइम अनुवाद बस `universal-i18n-bus.js`। भाषा हमेशा दोनों storage keys में एक साथ लिखें:
  ```javascript
  localStorage.setItem("electromart_lang_v1", lang);
  localStorage.setItem("electromart_lang", lang);
  ```
- **बैकएंड और पोर्ट्स:** Backend API (Node.js/Express) पोर्ट `4000` (`http://127.0.0.1:4000/api`); Frontend static server `qa-static-server.js` पोर्ट `5500` (`http://127.0.0.1:5500/index.html`)।
- **एकमात्र लॉन्च (Single canonical launch):** `npm start` (= `node launch-electromart.js`), जो बैकएंड (4000) और फ्रंटएंड (5500) दोनों चलाता है। नया launcher, alternate server, duplicate `index.html`, git worktree या parallel project folder बनाना **निषिध** है। केवल इसी repo root में काम करें: `C:\Users\Admin\Documents\GitHub\Electronic-Store`।

---

## 2. स्क्रिप्ट लोडिंग का अनिवार्य क्रम (Script Loading Rule)

प्रत्येक HTML पेज में स्क्रिप्ट्स हमेशा इसी क्रम में हों, और सभी `<script>` टैग `</body>` के अंदर रहें:

```html
  <!-- 1. बहुभाषी डिक्शनरी -->
  <script src="translations.js"></script>
  <!-- 2. 751 उत्पादों का कैटलॉग -->
  <script src="products-data.js"></script>
  <!-- 3. रियल-टाइम अनुवाद बस -->
  <script src="universal-i18n-bus.js"></script>
  <!-- 4. ग्लोबल हेडर और साझा निर्भरताएँ -->
  <script src="header.js"></script>
  <script src="menu-manager.js"></script>
  <script src="auth-state.js"></script>
  <script src="shared-search.js"></script>
  <!-- 5. इसके बाद ही पेज की मुख्य स्क्रिप्ट (उदा. cart.js, orders.js) -->
  <script src="page-specific.js"></script>
</body>
</html>
```

---

## 3. अनिवार्य प्री-फ्लाइट और पोस्ट-एडिट टेस्ट (Pre-flight & Post-edit Checklist)

किसी भी फाइल में बदलाव करने से **पहले और बाद में** दोनों कमांड चलाएं:

```bash
node scratch/run_all_tests.js          # फ्रंटएंड व i18n: सभी 112 टेस्ट सूट्स PASS होने चाहिए
cd backend && npm run test:unit        # बैकएंड यूनिट: सभी 308 टेस्ट PASS होने चाहिए
npm --prefix backend run security:audit # रक्षात्मक सुरक्षा स्व-ऑडिट: 12/12 PASS, exit 0
```

- वर्तमान लक्ष्य: **112 frontend suites + 308 backend unit tests = 420 / 420 (100%)** — **ElectroMart v1.0.0 Production-Ready (Render Free Tier + Phase 85 Loyalty Rewards Ledger & Wishlist Price-Drop + Phase 84 Defensive Security Self-Audit + Phase 83 2FA Seller Analytics, Anomaly Detection & Lean-Launch Low-Stock Guard + Phase 82 Promo Coupon Engine & Cart Retention + Phase 81 GST Invoice & Live Shipment Tracking + Phase 80 Cyber Hardening)**।
- रिलीज़ से पहले `npm --prefix backend run preflight:prod` चलाएँ (dev `.env` पर निरीक्षण के लिए `preflight:prod:audit`); Phase 77 का isolated launch smoke `backend/tests/phase77-launch-smoke.test.js`, Phase 78 का deployment contract `backend/tests/phase78-deploy-artifacts.test.js`, Phase 80 का cyber-hardening contract `backend/tests/phase80-cyber-hardening.test.js`, Phase 81 का GST-invoice/shipment-tracking contract `backend/tests/phase81-invoice-tracking.test.js`, Phase 82 का coupon/retention contract `backend/tests/phase82-coupons-retention.test.js`, Phase 83 का 2FA-analytics/anomaly/low-stock contract `backend/tests/phase83-analytics-security.test.js`, Phase 84 का defensive security self-audit contract `backend/tests/phase84-security-audit.test.js` और Phase 85 का loyalty-ledger/wishlist price-drop contract `backend/tests/phase85-loyalty-wishlist.test.js` है।
- **रक्षात्मक सुरक्षा ऑडिट (Phase 84):** `npm --prefix backend run security:audit` (isolated in-process, 12 नियंत्रण) और `npm --prefix backend run security:audit:live` `-- --url https://electromart-k4oy.onrender.com` (read-only remote probe) — non-destructive, `db.json` को कभी write नहीं करता। पूर्ण विवरण `GO_LIVE_CHECKLIST.md` खंड 22 में।
- **TDD अपनाएँ:** हर नए फीचर के लिए पहले एक focused failing टेस्ट लिखें, फिर implement करें, फिर focused टेस्ट और दोनों regression suites हरे करें।
- काम तब तक पूरा नहीं माना जाएगा जब तक focused suite और दोनों regression suites PASS न हों (या blocker स्पष्ट रूप से दर्ज न हो)।

---

## 4. ब्रांड एवं डिज़ाइन अनुपालन (Brand & Design Compliance)

> [!CAUTION]
> - Layout, UX, pricing hierarchy और interaction patterns मौजूदा ElectroMart conventions के अनुरूप रखें।
> - Website, translations और नए documentation में केवल **ElectroMart / electromart.in / इलेक्ट्रोमार्ट** branding रखें; किसी third-party marketplace का नाम customer-facing output में न जोड़ें।
> - Badge हमेशा **"ElectroMart's Choice"**, filters हमेशा **"ElectroMart Filters"**।
> - पूरा होने से पहले `scratch/test-brand-safety-and-legal-compliance.js` चलाएँ — कोई भी customer-visible third-party marketplace reference एक release blocker है।
> - विस्तृत डिज़ाइन-नियम (price block, buy box, search bar आदि) `AGENT_INSTRUCTIONS.md` सेक्शन 4 में हैं।

---

## 5. कार्य समाप्ति चेकपॉइंट (Work Done Checkpoint)

जब काम पूरा हो और सभी टेस्ट पास हो जाएं, तो बदलाव सुरक्षित रखने के लिए Git commit बनाएं:

```bash
git add <specific-files>
git commit -m "feat(scope): your descriptive commit message"
```

---

**पूर्ण मैनुअल व Universal Agent Rules:** `AGENT_INSTRUCTIONS.md` · **स्थिति व टेस्ट-मेट्रिक्स:** `PROJECT_STATUS.md` · **संचालन नियम (forbidden actions):** `CLAUDE.md`
