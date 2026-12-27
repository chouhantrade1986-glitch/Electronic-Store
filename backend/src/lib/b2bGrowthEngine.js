/* ==========================================================================
   ElectroMart - Phase 124 B2B corporate growth, festive bundles & attribution
   --------------------------------------------------------------------------
   Server-authoritative corporate onboarding (GSTIN-validated buyer accounts
   with seat permissions), credit-terms request / 2FA admin review flow, a
   formula-injection-safe B2B tiered price-list CSV in INR (₹), campaign /
   coupon ROI attribution computed from revenue-eligible orders, and
   localized festive bundle metadata across all 11 Indian languages.

   Persistence lives in `db.corporateAccounts` and `db.corporateCreditTerms`.
   Every helper tolerates malformed or missing collections without touching
   protected datastore files.
   ========================================================================== */
"use strict";

const { randomBytes } = require("crypto");
const { isValidGstinFormat } = require("./gstinVerification");
const {
  VOLUME_DISCOUNT_TIERS,
  formatINR,
  normalizeGstin
} = require("./b2bQuoteEngine");
const {
  SELLER_FINANCE_CSV_CONTENT_TYPE,
  buildCsvDocument,
  isCancelledOrRefundedOrder
} = require("./sellerFinanceEngine");
const {
  DEFAULT_COUPONS,
  STORE_CAMPAIGN_COUPONS,
  normalizeCouponCode
} = require("./couponEngine");
const { getStoreSettings } = require("./storeSettings");

const B2B_GROWTH_CURRENCY = "INR";
const PRICE_LIST_CONTENT_TYPE = SELLER_FINANCE_CSV_CONTENT_TYPE;
const MAX_CORPORATE_SEATS = 10;
const MAX_CORPORATE_ACCOUNTS = 5000;
const MAX_CREDIT_TERMS_REQUESTS = 5000;
const CORPORATE_ACCOUNT_STATUSES = Object.freeze(["active", "suspended"]);
const CORPORATE_SEAT_ROLES = Object.freeze(["admin", "buyer", "finance"]);
const CORPORATE_SEAT_STATUSES = Object.freeze(["active", "invited", "revoked"]);
const CREDIT_TERMS_STATUSES = Object.freeze(["requested", "approved", "rejected", "cancelled"]);
const CREDIT_TERM_DAYS = Object.freeze([15, 30, 45, 60]);
const CREDIT_LIMIT_MIN_INR = 10000;
const CREDIT_LIMIT_MAX_INR = 5000000;
const PRICE_LIST_SEGMENTS = Object.freeze(["all", "b2b", "b2c"]);
const SUPPORTED_GROWTH_LANGUAGES = Object.freeze([
  "en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"
]);
const EXCLUDED_ATTRIBUTION_STATUSES = new Set([
  "cancelled",
  "canceled",
  "returned",
  "refunded",
  "failed",
  "failed_delivery",
  "rto",
  "return_to_origin",
  "refused",
  "undelivered"
]);

const FESTIVE_COMMON_I18N = Object.freeze({
  en: { sectionTitle: "Festive B2B bundles", badgeTemplate: "{percent}% bulk saving on {units}+ units", cta: "Request B2B quote", gstNote: "GST invoice with Input Tax Credit eligible" },
  hi: { sectionTitle: "त्योहारी B2B बंडल", badgeTemplate: "{units}+ यूनिट पर {percent}% बल्क बचत", cta: "B2B कोटेशन मांगें", gstNote: "GST इनवॉइस के साथ इनपुट टैक्स क्रेडिट योग्य" },
  ta: { sectionTitle: "பண்டிகை B2B தொகுப்புகள்", badgeTemplate: "{units}+ யூனிட்டுகளுக்கு {percent}% மொத்த சேமிப்பு", cta: "B2B விலைப்படி கோருக", gstNote: "GST விலைப்பட்டியலுடன் உள்ளீட்டு வரி வரவு தகுதி" },
  te: { sectionTitle: "పండుగ B2B బండిల్స్", badgeTemplate: "{units}+ యూనిట్లపై {percent}% బల్క్ ఆదా", cta: "B2B కోట్ అడగండి", gstNote: "GST ఇన్వాయిస్‌తో ఇన్‌పుట్ ట్యాక్స్ క్రెడిట్ అర్హత" },
  kn: { sectionTitle: "ಹಬ್ಬದ B2B ಬಂಡಲ್‌ಗಳು", badgeTemplate: "{units}+ ಘಟಕಗಳಿಗೆ {percent}% ಬೃಹತ್ ಉಳಿತಾಯ", cta: "B2B ಕೋಟ್ ವಿನಂತಿಸಿ", gstNote: "GST ಇನ್‌ವಾಯ್ಸ್‌ನೊಂದಿಗೆ ಇನ್‌ಪುಟ್ ಟ್ಯಾಕ್ಸ್ ಕ್ರೆಡಿಟ್ ಅರ್ಹತೆ" },
  ml: { sectionTitle: "ഉത്സവ B2B പാക്കേജുകൾ", badgeTemplate: "{units}+ യൂണിറ്റുകൾക്ക് {percent}% ബൾക്ക് ലാഭം", cta: "B2B ക്വോട്ട് അഭ്യർത്ഥിക്കുക", gstNote: "GST ഇൻവോയ്സോടെ ഇൻപുട്ട് ടാക്സ് ക്രെഡിറ്റ് യോഗ്യം" },
  bn: { sectionTitle: "উৎসব B2B বান্ডেল", badgeTemplate: "{units}+ ইউনিটে {percent}% বাল্ক সঞ্চয়", cta: "B2B কোটেশন চান", gstNote: "GST ইনভয়েসের সঙ্গে ইনপুট ট্যাক্স ক্রেডিট যোগ্য" },
  mr: { sectionTitle: "सणांचे B2B बंडल", badgeTemplate: "{units}+ युनिटवर {percent}% घाऊक बचत", cta: "B2B कोटेशन मागवा", gstNote: "GST इनव्हॉइससह इनपुट टॅक्स क्रेडिट पात्र" },
  ur: { sectionTitle: "تہوار B2B بنڈل", badgeTemplate: "{units}+ یونٹس پر {percent}% بلک بچت", cta: "B2B کوٹیشن طلب کریں", gstNote: "GST انوائس کے ساتھ ان پٹ ٹیکس کریڈٹ کے اہل" },
  pa: { sectionTitle: "ਤਿਉਹਾਰੀ B2B ਬੰਡਲ", badgeTemplate: "{units}+ ਯੂਨਿਟਾਂ 'ਤੇ {percent}% ਥੋਕ ਬਚਤ", cta: "B2B ਕੋਟੇਸ਼ਨ ਮੰਗੋ", gstNote: "GST ਇਨਵੌਇਸ ਨਾਲ ਇਨਪੁਟ ਟੈਕਸ ਕ੍ਰੈਡਿਟ ਯੋਗ" },
  gu: { sectionTitle: "તહેવાર B2B બંડલ", badgeTemplate: "{units}+ યુનિટ પર {percent}% જથ્થાબંધ બચત", cta: "B2B ક્વોટ મંગાવો", gstNote: "GST ઇન્વોઇસ સાથે ઇનપુટ ટેક્સ ક્રેડિટ પાત્ર" }
});

const FESTIVE_BUNDLES = Object.freeze([
  Object.freeze({
    id: "diwali-workstation-pack",
    season: "diwali",
    bannerTheme: "festive-gold",
    accentHex: "#d97706",
    categories: Object.freeze(["laptop", "monitor", "accessories"]),
    minUnits: 10,
    discountTier: "tier-10",
    discountPercent: 5,
    startingAtInr: 49999,
    i18n: Object.freeze({
      en: { name: "Diwali Enterprise Workstation Pack", tagline: "Laptops, monitors and accessories for office upgrades with GST invoice." },
      hi: { name: "दिवाली एंटरप्राइज़ वर्कस्टेशन पैक", tagline: "GST इनवॉइस के साथ ऑफिस अपग्रेड के लिए लैपटॉप, मॉनिटर और एक्सेसरीज़।" },
      ta: { name: "திவாலி நிறுவன பணிநிலையத் தொகுப்பு", tagline: "GST விலைப்பட்டியலுடன் அலுவலக மேம்பாட்டுக்கான லேப்டாப், மானிட்டர் மற்றும் பாகங்கள்." },
      te: { name: "దీవాలి ఎంటర్‌ప్రైజ్ వర్క్‌స్టేషన్ ప్యాక్", tagline: "GST ఇన్వాయిస్‌తో ఆఫీస్ అప్‌గ్రేడ్ కోసం ల్యాప్‌టాప్‌లు, మానిటర్లు మరియు యాక్సెసరీలు." },
      kn: { name: "ದೀಪಾವಳಿ ಎಂಟರ್‌ಪ್ರೈಸ್ ವರ್ಕ್‌ಸ್ಟೇಷನ್ ಪ್ಯಾಕ್", tagline: "GST ಇನ್‌ವಾಯ್ಸ್‌ನೊಂದಿಗೆ ಕಚೇರಿ ಅಪ್‌ಗ್ರೇಡ್‌ಗಾಗಿ ಲ್ಯಾಪ್‌ಟಾಪ್, ಮಾನಿಟರ್ ಮತ್ತು ಪರಿಕರಗಳು." },
      ml: { name: "ദീപാവലി എന്റർപ്രൈസ് വർക്ക്സ്റ്റേഷൻ പായ്ക്ക്", tagline: "GST ഇൻവോയ്സോടെ ഓഫീസ് നവീകരണത്തിനുള്ള ലാപ്ടോപ്പുകൾ, മോണിറ്ററുകൾ, ആക്സസറികൾ." },
      bn: { name: "দীপাবলি এন্টারপ্রাইজ ওয়ার্কস্টেশন প্যাক", tagline: "GST ইনভয়েসসহ অফিস আপগ্রেডের জন্য ল্যাপটপ, মনিটর ও আনুষাঙ্গিক।" },
      mr: { name: "दिवाळी एंटरप्राइझ वर्कस्टेशन पॅक", tagline: "GST इनव्हॉइससह ऑफिस अपग्रेडसाठी लॅपटॉप, मॉनिटर आणि अॅक्सेसरीज." },
      ur: { name: "دیوالی انٹرپرائز ورک اسٹیشن پیک", tagline: "GST انوائس کے ساتھ آفس اپ گریڈ کے لیے لیپ ٹاپ، مانیٹر اور لوازمات۔" },
      pa: { name: "ਦੀਵਾਲੀ ਐਂਟਰਪ੍ਰਾਈਜ਼ ਵਰਕਸਟੇਸ਼ਨ ਪੈਕ", tagline: "GST ਇਨਵੌਇਸ ਨਾਲ ਦਫ਼ਤਰ ਅੱਪਗ੍ਰੇਡ ਲਈ ਲੈਪਟੌਪ, ਮਾਨੀਟਰ ਅਤੇ ਸਹਾਇਕ ਉਪਕਰਣ।" },
      gu: { name: "દિવાળી એન્ટરપ્રાઇઝ વર્કસ્ટેશન પેક", tagline: "GST ઇન્વોઇસ સાથે ઓફિસ અપગ્રેડ માટે લેપટોપ, મોનિટર અને એક્સેસરીઝ." }
    })
  }),
  Object.freeze({
    id: "diwali-retail-mobile-pack",
    season: "diwali",
    bannerTheme: "festive-gold",
    accentHex: "#ea580c",
    categories: Object.freeze(["mobile"]),
    minUnits: 25,
    discountTier: "tier-25",
    discountPercent: 8,
    startingAtInr: 15499,
    i18n: Object.freeze({
      en: { name: "Diwali Retail Smartphone Pack", tagline: "5G smartphones in bulk cartons for festive retail demand." },
      hi: { name: "दिवाली रिटेल स्मार्टफोन पैक", tagline: "त्योहारी रिटेल मांग के लिए बल्क कार्टन में 5G स्मार्टफोन।" },
      ta: { name: "திவாலி சில்லறை ஸ்மார்ட்போன் தொகுப்பு", tagline: "பண்டிகை சில்லறை தேவைக்கு மொத்த கார்ட்டன்களில் 5G ஸ்மார்ட்போன்கள்." },
      te: { name: "దీవాలి రిటైల్ స్మార్ట్‌ఫోన్ ప్యాక్", tagline: "పండుగ రిటైల్ డిమాండ్ కోసం బల్క్ కార్టన్లలో 5G స్మార్ట్‌ఫోన్‌లు." },
      kn: { name: "ದೀಪಾವಳಿ ಚಿಲ್ಲರೆ ಸ್ಮಾರ್ಟ್‌ಫೋನ್ ಪ್ಯಾಕ್", tagline: "ಹಬ್ಬದ ಚಿಲ್ಲರೆ ಬೇಡಿಕೆಗಾಗಿ ಬೃಹತ್ ಕಾರ್ಟನ್‌ಗಳಲ್ಲಿ 5G ಸ್ಮಾರ್ಟ್‌ಫೋನ್‌ಗಳು." },
      ml: { name: "ദീപാവലി റീട്ടെയിൽ സ്മാർട്ട്ഫോൺ പായ്ക്ക്", tagline: "ഉത്സവ റീട്ടെയിൽ ആവശ്യത്തിനായി ബൾക്ക് കാർട്ടണുകളിൽ 5G സ്മാർട്ട്ഫോണുകൾ." },
      bn: { name: "দীপাবলি রিটেইল স্মার্টফোন প্যাক", tagline: "উৎসবের খুচরা চাহিদার জন্য বাল্ক কার্টনে 5G স্মার্টফোন।" },
      mr: { name: "दिवाळी रिटेल स्मार्टफोन पॅक", tagline: "सणाच्या किरकोळ मागणीसाठी घाऊक कार्टनमध्ये 5G स्मार्टफोन." },
      ur: { name: "دیوالی ریٹیل اسمارٹ فون پیک", tagline: "تہوار کی ریٹیل مانگ کے لیے بلک کارٹن میں 5G اسمارٹ فونز۔" },
      pa: { name: "ਦੀਵਾਲੀ ਰਿਟੇਲ ਸਮਾਰਟਫੋਨ ਪੈਕ", tagline: "ਤਿਉਹਾਰੀ ਰਿਟੇਲ ਮੰਗ ਲਈ ਥੋਕ ਕਾਰਟਨਾਂ ਵਿੱਚ 5G ਸਮਾਰਟਫੋਨ।" },
      gu: { name: "દિવાળી રિટેલ સ્માર્ટફોન પેક", tagline: "તહેવારની રિટેલ માંગ માટે જથ્થાબંધ કાર્ટનમાં 5G સ્માર્ટફોન." }
    })
  }),
  Object.freeze({
    id: "diwali-corporate-gifting-pack",
    season: "diwali",
    bannerTheme: "festive-gold",
    accentHex: "#b45309",
    categories: Object.freeze(["audio", "accessories"]),
    minUnits: 50,
    discountTier: "tier-50",
    discountPercent: 12,
    startingAtInr: 2499,
    i18n: Object.freeze({
      en: { name: "Diwali Corporate Gifting Pack", tagline: "Audio and accessory gift kits for employees and enterprise clients." },
      hi: { name: "दिवाली कॉर्पोरेट गिफ्टिंग पैक", tagline: "कर्मचारियों और एंटरप्राइज़ क्लाइंट्स के लिए ऑडियो और एक्सेसरी गिफ्ट किट।" },
      ta: { name: "திவாலி கார்ப்பரேட் பரிசுத் தொகுப்பு", tagline: "பணியாளர்கள் மற்றும் நிறுவன வாடிக்கையாளர்களுக்கான ஆடியோ மற்றும் பாகம் பரிசுப் பெட்டிகள்." },
      te: { name: "దీవాలి కార్పొరేట్ గిఫ్టింగ్ ప్యాక్", tagline: "ఉద్యోగులు మరియు ఎంటర్‌ప్రైజ్ క్లయింట్ల కోసం ఆడియో మరియు యాక్సెసరీ గిఫ్ట్ కిట్‌లు." },
      kn: { name: "ದೀಪಾವಳಿ ಕಾರ್ಪೊರೇಟ್ ಗಿಫ್ಟಿಂಗ್ ಪ್ಯಾಕ್", tagline: "ಉದ್ಯೋಗಿಗಳು ಮತ್ತು ಎಂಟರ್‌ಪ್ರೈಸ್ ಗ್ರಾಹಕರಿಗಾಗಿ ಆಡಿಯೊ ಮತ್ತು ಪರಿಕರ ಉಡುಗೊರೆ ಕಿಟ್‌ಗಳು." },
      ml: { name: "ദീപാവലി കോർപ്പറേറ്റ് ഗിഫ്റ്റിംഗ് പായ്ക്ക്", tagline: "ജീവനക്കാർക്കും എന്റർപ്രൈസ് ക്ലയന്റുകൾക്കുമുള്ള ഓഡിയോ, ആക്സസറി ഗിഫ്റ്റ് കിറ്റുകൾ." },
      bn: { name: "দীপাবলি কর্পোরেট গিফটিং প্যাক", tagline: "কর্মচারী ও এন্টারপ্রাইজ ক্লায়েন্টদের জন্য অডিও ও আনুষাঙ্গিক উপহার কিট।" },
      mr: { name: "दिवाळी कॉर्पोरेट गिफ्टिंग पॅक", tagline: "कर्मचारी आणि एंटरप्राइझ ग्राहकांसाठी ऑडिओ व अॅक्सेसरी भेट किट." },
      ur: { name: "دیوالی کارپوریٹ گفٹنگ پیک", tagline: "ملازمین اور انٹرپرائز کلائنٹس کے لیے آڈیو اور لوازمات کے تحفہ کٹ۔" },
      pa: { name: "ਦੀਵਾਲੀ ਕਾਰਪੋਰੇਟ ਗਿਫਟਿੰਗ ਪੈਕ", tagline: "ਕਰਮਚਾਰੀਆਂ ਅਤੇ ਐਂਟਰਪ੍ਰਾਈਜ਼ ਕਲਾਇੰਟਸ ਲਈ ਆਡੀਓ ਅਤੇ ਸਹਾਇਕ ਗਿਫਟ ਕਿੱਟਾਂ।" },
      gu: { name: "દિવાળી કોર્પોરેટ ગિફ્ટિંગ પેક", tagline: "કર્મચારીઓ અને એન્ટરપ્રાઇઝ ક્લાયન્ટ્સ માટે ઓડિયો અને એક્સેસરીઝ ભેટ કિટ." }
    })
  })
]);

function roundCurrency(value) {
  return Number((Number(value || 0) + Number.EPSILON).toFixed(2));
}

function normalizeText(value, maxLength = 500) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, maxLength);
}

function normalizeEmail(value) {
  return normalizeText(value, 254).toLowerCase();
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isIndianPhone(value) {
  const compact = normalizeText(value, 24).replace(/[\s()-]/g, "");
  return /^(\+?91)?[6-9]\d{9}$/.test(compact);
}

function nowIso(value) {
  const parsed = new Date(value || Date.now());
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function fail(status, code, message, errors) {
  return {
    ok: false,
    status,
    code,
    message,
    ...(Array.isArray(errors) && errors.length ? { errors } : {})
  };
}

function normalizeGrowthLanguage(value) {
  const raw = normalizeText(value, 16).toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_GROWTH_LANGUAGES.includes(raw) ? raw : "en";
}

function ensureCorporateGrowthCollections(db) {
  if (!db || typeof db !== "object") {
    return { accounts: [], creditTerms: [] };
  }
  if (!Array.isArray(db.corporateAccounts)) db.corporateAccounts = [];
  if (!Array.isArray(db.corporateCreditTerms)) db.corporateCreditTerms = [];
  if (db.corporateAccounts.length > MAX_CORPORATE_ACCOUNTS) {
    db.corporateAccounts = db.corporateAccounts.slice(-MAX_CORPORATE_ACCOUNTS);
  }
  if (db.corporateCreditTerms.length > MAX_CREDIT_TERMS_REQUESTS) {
    db.corporateCreditTerms = db.corporateCreditTerms.slice(-MAX_CREDIT_TERMS_REQUESTS);
  }
  return { accounts: db.corporateAccounts, creditTerms: db.corporateCreditTerms };
}

function listGrowthAccounts(db) {
  return Array.isArray(db && db.corporateAccounts) ? db.corporateAccounts.filter((entry) => entry && typeof entry === "object") : [];
}

function listGrowthCreditTerms(db) {
  return Array.isArray(db && db.corporateCreditTerms) ? db.corporateCreditTerms.filter((entry) => entry && typeof entry === "object") : [];
}

function findCorporateAccount(db, accountId) {
  const id = normalizeText(accountId, 120);
  if (!id) return null;
  return listGrowthAccounts(db).find((entry) => entry.id === id) || null;
}

function findCorporateAccountByGstin(db, gstin) {
  const normalized = normalizeGstin(gstin);
  if (!normalized) return null;
  return listGrowthAccounts(db).find((entry) => normalizeGstin(entry.gstin) === normalized) || null;
}

function publicCorporateSeatView(seat) {
  if (!seat || typeof seat !== "object") return null;
  return {
    id: normalizeText(seat.id, 80),
    userId: normalizeText(seat.userId, 120),
    name: normalizeText(seat.name, 120),
    email: normalizeEmail(seat.email),
    role: normalizeText(seat.role, 20) || "buyer",
    status: normalizeText(seat.status, 20) || "invited",
    createdAt: normalizeText(seat.createdAt, 40),
    updatedAt: normalizeText(seat.updatedAt, 40),
    ...(seat.revokedAt ? { revokedAt: normalizeText(seat.revokedAt, 40) } : {})
  };
}

function publicCorporateAccountView(account) {
  if (!account || typeof account !== "object") return null;
  const seats = (Array.isArray(account.seats) ? account.seats : [])
    .map(publicCorporateSeatView)
    .filter(Boolean);
  const creditTerms = account.creditTerms && typeof account.creditTerms === "object"
    ? {
      requestId: normalizeText(account.creditTerms.requestId, 80),
      approvedLimitInr: Number(account.creditTerms.approvedLimitInr) || 0,
      approvedLimitFormatted: formatINR(Number(account.creditTerms.approvedLimitInr) || 0),
      approvedTermDays: Number(account.creditTerms.approvedTermDays) || 0,
      approvedAt: normalizeText(account.creditTerms.approvedAt, 40),
      approvedBy: normalizeText(account.creditTerms.approvedBy, 120)
    }
    : null;
  return {
    id: normalizeText(account.id, 80),
    companyName: normalizeText(account.companyName, 120),
    gstin: normalizeGstin(account.gstin),
    industry: normalizeText(account.industry, 80),
    contactName: normalizeText(account.contactName, 120),
    contactEmail: normalizeEmail(account.contactEmail),
    contactPhone: normalizeText(account.contactPhone, 24),
    status: normalizeText(account.status, 20) || "active",
    ownerUserId: normalizeText(account.ownerUserId, 120),
    currency: B2B_GROWTH_CURRENCY,
    seats,
    seatCount: seats.filter((seat) => seat.status !== "revoked").length,
    creditTerms,
    createdAt: normalizeText(account.createdAt, 40),
    updatedAt: normalizeText(account.updatedAt, 40)
  };
}

function getCorporateAccountAccess(account, userId) {
  if (!account || typeof account !== "object" || !userId) {
    return { canView: false, canManageSeats: false, canSubmitCreditTerms: false, isOwner: false, role: "", seat: null };
  }
  const seats = Array.isArray(account.seats) ? account.seats : [];
  const seat = seats.find((entry) => entry && entry.userId === userId && entry.status === "active") || null;
  const isOwner = account.ownerUserId === userId || Boolean(seat && seat.role === "owner");
  const role = isOwner ? "owner" : (seat ? normalizeText(seat.role, 20) : "");
  return {
    canView: Boolean(isOwner || seat),
    canManageSeats: Boolean(isOwner || role === "admin"),
    canSubmitCreditTerms: Boolean(isOwner || role === "admin" || role === "finance"),
    isOwner,
    role,
    seat: seat ? publicCorporateSeatView(seat) : null
  };
}

function publicCreditTermsView(request, account) {
  if (!request || typeof request !== "object") return null;
  return {
    id: normalizeText(request.id, 80),
    accountId: normalizeText(request.accountId, 80),
    companyName: normalizeText(account && account.companyName ? account.companyName : request.companyName, 120),
    status: normalizeText(request.status, 20) || "requested",
    currency: B2B_GROWTH_CURRENCY,
    requestedLimitInr: Number(request.requestedLimitInr) || 0,
    requestedLimitFormatted: formatINR(Number(request.requestedLimitInr) || 0),
    requestedTermDays: Number(request.requestedTermDays) || 0,
    approvedLimitInr: request.approvedLimitInr === undefined || request.approvedLimitInr === null
      ? null
      : (Number(request.approvedLimitInr) || 0),
    approvedLimitFormatted: request.approvedLimitInr === undefined || request.approvedLimitInr === null
      ? ""
      : formatINR(Number(request.approvedLimitInr) || 0),
    approvedTermDays: request.approvedTermDays === undefined || request.approvedTermDays === null
      ? null
      : (Number(request.approvedTermDays) || 0),
    purchaseOrderRef: normalizeText(request.purchaseOrderRef, 80),
    businessNote: normalizeText(request.businessNote, 500),
    requestedBy: normalizeText(request.requestedBy, 120),
    requestedByEmail: normalizeEmail(request.requestedByEmail),
    requestedByName: normalizeText(request.requestedByName, 120),
    reviewedBy: normalizeText(request.reviewedBy, 120),
    reviewedByEmail: normalizeEmail(request.reviewedByEmail),
    reviewedByName: normalizeText(request.reviewedByName, 120),
    reviewedAt: normalizeText(request.reviewedAt, 40),
    reviewNote: normalizeText(request.reviewNote, 500),
    cancelledBy: normalizeText(request.cancelledBy, 120),
    cancelledAt: normalizeText(request.cancelledAt, 40),
    createdAt: normalizeText(request.createdAt, 40),
    updatedAt: normalizeText(request.updatedAt, 40)
  };
}

function createCorporateAccount(db, payload = {}, actor = {}, options = {}) {
  const body = payload && typeof payload === "object" ? payload : {};
  const actorId = normalizeText(actor && actor.id, 120);
  const actorEmail = normalizeEmail(actor && actor.email);
  if (!actorId) {
    return fail(401, "AUTH_REQUIRED", "Sign in to onboard a corporate account.");
  }
  const companyName = normalizeText(body.companyName || body.company, 120);
  const gstin = normalizeGstin(body.gstin);
  const contactEmail = normalizeEmail(body.contactEmail || actorEmail);
  const contactPhone = normalizeText(body.contactPhone || body.phone, 24);
  const contactName = normalizeText(body.contactName, 120);
  const industry = normalizeText(body.industry, 80) || "Electronics & IT";
  const errors = [];
  if (companyName.length < 2) errors.push("Company name must be at least 2 characters.");
  if (!gstin || !isValidGstinFormat(gstin)) errors.push("A valid 15-character GSTIN is required.");
  if (!isEmail(contactEmail)) errors.push("A valid business contact email is required.");
  if (!isIndianPhone(contactPhone)) errors.push("A valid Indian phone number is required.");
  if (errors.length) {
    return fail(400, "INVALID_CORPORATE_ACCOUNT", errors[0], errors);
  }

  ensureCorporateGrowthCollections(db);
  const accounts = db.corporateAccounts;
  if (accounts.some((entry) => entry && normalizeGstin(entry.gstin) === gstin)) {
    return fail(409, "GSTIN_ALREADY_REGISTERED", "A corporate account is already registered for this GSTIN.");
  }
  if (accounts.some((entry) => entry && entry.ownerUserId === actorId && entry.status !== "closed")) {
    return fail(409, "CORPORATE_ACCOUNT_EXISTS", "This user already owns a corporate account.");
  }

  const now = nowIso(options.now);
  const ownerSeatEmail = actorEmail || contactEmail;
  const account = {
    id: `EM-CORP-${randomBytes(6).toString("hex").toUpperCase()}`,
    companyName,
    gstin,
    industry,
    contactName,
    contactEmail,
    contactPhone,
    status: "active",
    ownerUserId: actorId,
    seats: [
      {
        id: `SEAT-${randomBytes(5).toString("hex").toUpperCase()}`,
        userId: actorId,
        name: normalizeText(actor && actor.name, 120) || contactName || "Primary Owner",
        email: ownerSeatEmail,
        role: "owner",
        status: "active",
        createdAt: now,
        updatedAt: now
      }
    ],
    creditTerms: null,
    createdAt: now,
    updatedAt: now
  };
  accounts.push(account);
  return { ok: true, status: 201, account: publicCorporateAccountView(account), record: account };
}

function buildCorporateSeat(db, payload, now) {
  const body = payload && typeof payload === "object" ? payload : {};
  const email = normalizeEmail(body.email);
  const name = normalizeText(body.name, 120);
  const role = normalizeText(body.role || "buyer", 20).toLowerCase();
  const errors = [];
  if (!isEmail(email)) errors.push("A valid seat email is required.");
  if (!CORPORATE_SEAT_ROLES.includes(role)) {
    errors.push(`Seat role must be one of: ${CORPORATE_SEAT_ROLES.join(", ")}.`);
  }
  if (errors.length) return { ok: false, errors };
  const users = Array.isArray(db && db.users) ? db.users : [];
  const matchedUser = users.find((user) => user && normalizeEmail(user.email) === email) || null;
  return {
    ok: true,
    seat: {
      id: `SEAT-${randomBytes(5).toString("hex").toUpperCase()}`,
      userId: matchedUser ? normalizeText(matchedUser.id, 120) : "",
      name: name || (matchedUser && matchedUser.name ? normalizeText(matchedUser.name, 120) : email.split("@")[0]),
      email,
      role,
      status: matchedUser ? "active" : "invited",
      createdAt: now,
      updatedAt: now
    }
  };
}

function addCorporateSeat(db, account, payload = {}, actor = {}, options = {}) {
  if (!account || typeof account !== "object") {
    return fail(404, "CORPORATE_ACCOUNT_NOT_FOUND", "Corporate account not found.");
  }
  if (!Array.isArray(account.seats)) account.seats = [];
  const now = nowIso(options.now);
  const built = buildCorporateSeat(db, payload, now);
  if (!built.ok) {
    return fail(400, "INVALID_CORPORATE_SEAT", built.errors[0], built.errors);
  }
  const email = built.seat.email;
  const nonRevoked = account.seats.filter((seat) => seat && seat.status !== "revoked");
  if (nonRevoked.some((seat) => normalizeEmail(seat.email) === email)) {
    return fail(409, "SEAT_ALREADY_EXISTS", "A seat already exists for this email address.");
  }
  if (nonRevoked.length >= MAX_CORPORATE_SEATS) {
    return fail(409, "SEAT_LIMIT_REACHED", `Corporate accounts can have at most ${MAX_CORPORATE_SEATS} active seats.`);
  }
  account.seats.push(built.seat);
  account.updatedAt = now;
  return { ok: true, status: 201, seat: publicCorporateSeatView(built.seat), record: built.seat };
}

function updateCorporateSeat(db, account, seatId, payload = {}, actor = {}, options = {}) {
  if (!account || typeof account !== "object") {
    return fail(404, "CORPORATE_ACCOUNT_NOT_FOUND", "Corporate account not found.");
  }
  const seats = Array.isArray(account.seats) ? account.seats : [];
  const seat = seats.find((entry) => entry && entry.id === normalizeText(seatId, 80));
  if (!seat) return fail(404, "CORPORATE_SEAT_NOT_FOUND", "Corporate seat not found.");
  if (seat.role === "owner") {
    return fail(409, "OWNER_SEAT_PROTECTED", "The primary owner seat cannot be changed or revoked.");
  }
  const body = payload && typeof payload === "object" ? payload : {};
  const patch = {};
  const errors = [];
  if (body.role !== undefined) {
    const role = normalizeText(body.role, 20).toLowerCase();
    if (!CORPORATE_SEAT_ROLES.includes(role)) {
      errors.push(`Seat role must be one of: ${CORPORATE_SEAT_ROLES.join(", ")}.`);
    } else {
      patch.role = role;
    }
  }
  if (body.status !== undefined) {
    const status = normalizeText(body.status, 20).toLowerCase();
    if (!CORPORATE_SEAT_STATUSES.includes(status)) {
      errors.push(`Seat status must be one of: ${CORPORATE_SEAT_STATUSES.join(", ")}.`);
    } else {
      patch.status = status;
    }
  }
  if (body.name !== undefined) {
    const name = normalizeText(body.name, 120);
    if (name.length < 2) errors.push("Seat name must be at least 2 characters.");
    else patch.name = name;
  }
  if (errors.length) {
    return fail(400, "INVALID_CORPORATE_SEAT", errors[0], errors);
  }
  if (!Object.keys(patch).length) {
    return fail(400, "EMPTY_CORPORATE_SEAT_PATCH", "Provide at least one seat field to update.");
  }
  if (patch.status === "active" && !seat.userId && seat.status !== "active") {
    // An email invite can only become active once bound to a registered user.
    const users = Array.isArray(db && db.users) ? db.users : [];
    const matchedUser = users.find((user) => user && normalizeEmail(user.email) === normalizeEmail(seat.email)) || null;
    if (matchedUser) seat.userId = normalizeText(matchedUser.id, 120);
  }
  const now = nowIso(options.now);
  Object.assign(seat, patch, { updatedAt: now });
  if (patch.status === "revoked") {
    seat.revokedAt = now;
  } else if (seat.revokedAt) {
    delete seat.revokedAt;
  }
  account.updatedAt = now;
  return { ok: true, status: 200, seat: publicCorporateSeatView(seat), record: seat };
}

function revokeCorporateSeat(db, account, seatId, actor = {}, options = {}) {
  return updateCorporateSeat(db, account, seatId, { status: "revoked" }, actor, options);
}

function updateCorporateAccountStatus(db, account, payload = {}, actor = {}, options = {}) {
  if (!account || typeof account !== "object") {
    return fail(404, "CORPORATE_ACCOUNT_NOT_FOUND", "Corporate account not found.");
  }
  const body = payload && typeof payload === "object" ? payload : {};
  const status = normalizeText(body.status, 20).toLowerCase();
  if (!CORPORATE_ACCOUNT_STATUSES.includes(status)) {
    return fail(400, "INVALID_CORPORATE_STATUS", `Status must be one of: ${CORPORATE_ACCOUNT_STATUSES.join(", ")}.`);
  }
  const now = nowIso(options.now);
  account.status = status;
  account.statusUpdatedAt = now;
  account.statusUpdatedBy = normalizeText(actor && actor.id, 120);
  account.statusNote = normalizeText(body.note, 300);
  account.updatedAt = now;
  return { ok: true, status: 200, account: publicCorporateAccountView(account), record: account };
}

function submitCreditTermsRequest(db, account, payload = {}, actor = {}, options = {}) {
  if (!account || typeof account !== "object") {
    return fail(404, "CORPORATE_ACCOUNT_NOT_FOUND", "Corporate account not found.");
  }
  if (normalizeText(account.status, 20) !== "active") {
    return fail(409, "CORPORATE_ACCOUNT_SUSPENDED", "Credit terms can only be requested on an active corporate account.");
  }
  ensureCorporateGrowthCollections(db);
  const pending = db.corporateCreditTerms.find((entry) => entry
    && entry.accountId === account.id
    && entry.status === "requested");
  if (pending) {
    return fail(409, "CREDIT_TERMS_REQUEST_PENDING", "A credit terms request is already awaiting review for this account.");
  }
  const body = payload && typeof payload === "object" ? payload : {};
  const requestedLimitInr = Number(body.requestedLimitInr !== undefined ? body.requestedLimitInr : body.limitInr);
  const requestedTermDays = Number(body.requestedTermDays !== undefined ? body.requestedTermDays : body.termDays);
  const purchaseOrderRef = normalizeText(body.purchaseOrderRef, 80);
  const businessNote = normalizeText(body.businessNote, 500);
  const errors = [];
  if (!Number.isFinite(requestedLimitInr) || requestedLimitInr < CREDIT_LIMIT_MIN_INR || requestedLimitInr > CREDIT_LIMIT_MAX_INR) {
    errors.push(`Requested credit limit must be between ₹${CREDIT_LIMIT_MIN_INR.toLocaleString("en-IN")} and ₹${CREDIT_LIMIT_MAX_INR.toLocaleString("en-IN")}.`);
  }
  if (!Number.isInteger(requestedTermDays) || !CREDIT_TERM_DAYS.includes(requestedTermDays)) {
    errors.push(`Credit term days must be one of: ${CREDIT_TERM_DAYS.join(", ")}.`);
  }
  if (errors.length) {
    return fail(400, "INVALID_CREDIT_TERMS_REQUEST", errors[0], errors);
  }
  const now = nowIso(options.now);
  const request = {
    id: `EM-CREDIT-${randomBytes(6).toString("hex").toUpperCase()}`,
    accountId: account.id,
    companyName: account.companyName || "",
    requestedLimitInr: roundCurrency(requestedLimitInr),
    requestedTermDays,
    purchaseOrderRef,
    businessNote,
    status: "requested",
    requestedBy: normalizeText(actor && actor.id, 120),
    requestedByEmail: normalizeEmail(actor && actor.email),
    requestedByName: normalizeText(actor && actor.name, 120),
    createdAt: now,
    updatedAt: now
  };
  db.corporateCreditTerms.push(request);
  account.updatedAt = now;
  return {
    ok: true,
    status: 201,
    request: publicCreditTermsView(request, account),
    record: request
  };
}

function findCreditTermsRequest(db, requestId) {
  const id = normalizeText(requestId, 80);
  if (!id) return null;
  return listGrowthCreditTerms(db).find((entry) => entry.id === id) || null;
}

function listCreditTermsForAccount(db, accountId) {
  const id = normalizeText(accountId, 80);
  return listGrowthCreditTerms(db)
    .filter((entry) => entry.accountId === id)
    .slice()
    .sort((left, right) => String(right.createdAt || "").localeCompare(String(left.createdAt || "")))
    .map((entry) => publicCreditTermsView(entry, findCorporateAccount(db, entry.accountId)));
}

function listAllCreditTerms(db, options = {}) {
  const status = normalizeText(options.status, 20).toLowerCase();
  return listGrowthCreditTerms(db)
    .filter((entry) => !status || entry.status === status)
    .slice()
    .sort((left, right) => String(right.createdAt || "").localeCompare(String(left.createdAt || "")))
    .map((entry) => publicCreditTermsView(entry, findCorporateAccount(db, entry.accountId)));
}

function cancelCreditTermsRequest(db, request, actor = {}, options = {}) {
  if (!request || typeof request !== "object") {
    return fail(404, "CREDIT_TERMS_NOT_FOUND", "Credit terms request not found.");
  }
  if (request.status !== "requested") {
    return fail(409, "CREDIT_TERMS_NOT_PENDING", "Only a pending credit terms request can be cancelled.");
  }
  const now = nowIso(options.now);
  request.status = "cancelled";
  request.cancelledBy = normalizeText(actor && actor.id, 120);
  request.cancelledAt = now;
  request.updatedAt = now;
  const account = findCorporateAccount(db, request.accountId);
  if (account) account.updatedAt = now;
  return {
    ok: true,
    status: 200,
    request: publicCreditTermsView(request, account),
    record: request
  };
}

function reviewCreditTermsRequest(db, request, decision, payload = {}, actor = {}, options = {}) {
  if (!request || typeof request !== "object") {
    return fail(404, "CREDIT_TERMS_NOT_FOUND", "Credit terms request not found.");
  }
  if (request.status !== "requested") {
    return fail(409, "CREDIT_TERMS_ALREADY_REVIEWED", "This credit terms request has already been reviewed or cancelled.");
  }
  const action = normalizeText(decision, 20).toLowerCase();
  if (action !== "approve" && action !== "reject") {
    return fail(400, "INVALID_CREDIT_TERMS_DECISION", "Decision must be approve or reject.");
  }
  const body = payload && typeof payload === "object" ? payload : {};
  const account = findCorporateAccount(db, request.accountId);
  if (!account) {
    return fail(404, "CORPORATE_ACCOUNT_NOT_FOUND", "Corporate account not found.");
  }
  const now = nowIso(options.now);
  const note = normalizeText(body.note || body.reviewNote || body.reason, 500);
  if (action === "reject") {
    request.status = "rejected";
    request.reviewedBy = normalizeText(actor && actor.id, 120);
    request.reviewedByEmail = normalizeEmail(actor && actor.email);
    request.reviewedByName = normalizeText(actor && actor.name, 120);
    request.reviewedAt = now;
    request.reviewNote = note || "Credit terms request rejected after internal review.";
    request.updatedAt = now;
    account.updatedAt = now;
    return {
      ok: true,
      status: 200,
      request: publicCreditTermsView(request, account),
      account: publicCorporateAccountView(account),
      record: request
    };
  }
  const approvedLimitInr = Number(body.approvedLimitInr !== undefined ? body.approvedLimitInr : request.requestedLimitInr);
  const approvedTermDays = Number(body.approvedTermDays !== undefined ? body.approvedTermDays : request.requestedTermDays);
  const errors = [];
  if (!Number.isFinite(approvedLimitInr) || approvedLimitInr < CREDIT_LIMIT_MIN_INR || approvedLimitInr > CREDIT_LIMIT_MAX_INR) {
    errors.push(`Approved credit limit must be between ₹${CREDIT_LIMIT_MIN_INR.toLocaleString("en-IN")} and ₹${CREDIT_LIMIT_MAX_INR.toLocaleString("en-IN")}.`);
  }
  if (!Number.isInteger(approvedTermDays) || !CREDIT_TERM_DAYS.includes(approvedTermDays)) {
    errors.push(`Approved term days must be one of: ${CREDIT_TERM_DAYS.join(", ")}.`);
  }
  if (errors.length) {
    return fail(400, "INVALID_CREDIT_TERMS_APPROVAL", errors[0], errors);
  }
  request.status = "approved";
  request.approvedLimitInr = roundCurrency(approvedLimitInr);
  request.approvedTermDays = approvedTermDays;
  request.reviewedBy = normalizeText(actor && actor.id, 120);
  request.reviewedByEmail = normalizeEmail(actor && actor.email);
  request.reviewedByName = normalizeText(actor && actor.name, 120);
  request.reviewedAt = now;
  request.reviewNote = note;
  request.updatedAt = now;
  account.creditTerms = {
    requestId: request.id,
    approvedLimitInr: request.approvedLimitInr,
    approvedTermDays: request.approvedTermDays,
    approvedAt: now,
    approvedBy: normalizeText(actor && actor.email, 254) || normalizeText(actor && actor.id, 120)
  };
  account.updatedAt = now;
  return {
    ok: true,
    status: 200,
    request: publicCreditTermsView(request, account),
    account: publicCorporateAccountView(account),
    record: request
  };
}

function listCorporateAccounts(db, options = {}) {
  const status = normalizeText(options.status, 20).toLowerCase();
  const search = normalizeText(options.search || options.q, 120).toLowerCase();
  return listGrowthAccounts(db)
    .filter((account) => !status || normalizeText(account.status, 20) === status)
    .filter((account) => {
      if (!search) return true;
      return [
        account.id,
        account.companyName,
        account.gstin,
        account.contactEmail,
        account.contactPhone,
        account.industry
      ].map((value) => normalizeText(value, 254).toLowerCase()).some((value) => value.includes(search));
    })
    .map(publicCorporateAccountView)
    .filter(Boolean)
    .sort((left, right) => String(right.createdAt || "").localeCompare(String(left.createdAt || "")));
}

function normalizeProductGstPercent(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) return 18;
  return roundCurrency(parsed > 1 ? parsed : parsed * 100);
}

function resolveProductSegment(product) {
  return normalizeText(product && product.segment, 20).toLowerCase() || "b2c";
}

function buildCorporatePriceListCsv(db, options = {}) {
  const segment = normalizeText(options.segment || "all", 20).toLowerCase() || "all";
  if (!PRICE_LIST_SEGMENTS.includes(segment)) {
    return fail(400, "INVALID_PRICE_LIST_SEGMENT", `Segment must be one of: ${PRICE_LIST_SEGMENTS.join(", ")}.`);
  }
  const products = (Array.isArray(db && db.products) ? db.products : [])
    .filter((product) => product && typeof product === "object")
    .filter((product) => !["deleted", "archived", "inactive", "draft"].includes(normalizeText(product.status, 20).toLowerCase()))
    .filter((product) => product.active !== false)
    .filter((product) => segment === "all" || resolveProductSegment(product) === segment)
    .filter((product) => normalizeText(product.name || product.title, 180).length > 0)
    .slice()
    .sort((left, right) => {
      const byName = normalizeText(left.name || left.title, 180).localeCompare(normalizeText(right.name || right.title, 180));
      return byName || String(left.id || "").localeCompare(String(right.id || ""));
    });

  const tierColumns = VOLUME_DISCOUNT_TIERS.map((tier) => ({
    key: tier.id,
    label: tier.id === "tier-1"
      ? `Tier 1 (${tier.minQuantity}+ Units) Unit Price (INR)`
      : `Tier ${tier.minQuantity}+ Units (${tier.discountPercent}% Off) Unit Price (INR)`,
    value: (row) => row.tierPrices[tier.id] || formatINR(row.basePrice)
  }));

  const columns = [
    { key: "id", label: "Product ID" },
    { key: "sku", label: "SKU" },
    { key: "name", label: "Product Name" },
    { key: "brand", label: "Brand" },
    { key: "category", label: "Category" },
    { key: "segment", label: "Segment" },
    { key: "moq", label: "MOQ" },
    { key: "basePriceFormatted", label: "Base Price (INR)" },
    { key: "gstPercent", label: "GST Rate (%)" },
    ...tierColumns
  ];

  const rows = products.map((product) => {
    const basePrice = roundCurrency(Math.max(0, Number(product.price) || 0));
    const tierPrices = {};
    VOLUME_DISCOUNT_TIERS.forEach((tier) => {
      const tierPrice = roundCurrency(basePrice * (1 - Number(tier.discountRate || 0)));
      tierPrices[tier.id] = formatINR(tierPrice);
    });
    const moqRaw = Number(product.moq);
    return {
      id: normalizeText(product.id, 120),
      sku: normalizeText(product.sku, 120),
      name: normalizeText(product.name || product.title, 180),
      brand: normalizeText(product.brand, 80) || "ElectroMart",
      category: normalizeText(product.category, 80),
      segment: resolveProductSegment(product),
      moq: Number.isFinite(moqRaw) && moqRaw >= 1 ? Math.floor(moqRaw) : 1,
      basePrice,
      basePriceFormatted: formatINR(basePrice),
      gstPercent: normalizeProductGstPercent(product.gstRate),
      tierPrices
    };
  });

  const generatedAt = nowIso(options.now);
  const dateKey = generatedAt.slice(0, 10);
  const filename = `electromart-b2b-price-list-${dateKey}-${segment}.csv`;
  const csv = buildCsvDocument(columns, rows);
  return {
    ok: true,
    status: 200,
    filename,
    contentType: PRICE_LIST_CONTENT_TYPE,
    columns: columns.map((column) => column.key),
    rowCount: rows.length,
    csv,
    totals: {
      currency: B2B_GROWTH_CURRENCY,
      segment,
      productCount: rows.length,
      tierCount: VOLUME_DISCOUNT_TIERS.length,
      generatedAt
    }
  };
}

function isAttributionEligibleOrder(order) {
  if (!order || typeof order !== "object") return false;
  if (isCancelledOrRefundedOrder(order)) return false;
  const status = normalizeText(order.status, 40).toLowerCase();
  if (EXCLUDED_ATTRIBUTION_STATUSES.has(status)) return false;
  return true;
}

function extractOrderCouponCodes(order) {
  const codes = new Set();
  const absorb = (value) => {
    if (value === null || value === undefined) return;
    String(value).split(",").forEach((part) => {
      const code = normalizeCouponCode(part);
      if (code) codes.add(code);
    });
  };
  if (Array.isArray(order && order.couponCodes)) {
    order.couponCodes.forEach(absorb);
  }
  absorb(order && order.couponCode);
  return Array.from(codes);
}

function orderGrossAmount(order) {
  const direct = Number(order && order.subtotal !== undefined ? order.subtotal : order && order.subTotal);
  if (Number.isFinite(direct) && direct >= 0) return roundCurrency(direct);
  const items = Array.isArray(order && order.items) ? order.items : [];
  return roundCurrency(items.reduce((sum, item) => {
    if (!item || typeof item !== "object") return sum;
    const line = Number(item.lineTotal);
    if (Number.isFinite(line) && line >= 0) return sum + line;
    return sum + (Number(item.price) || 0) * (Number(item.quantity) || 0);
  }, 0));
}

function orderUnits(order) {
  const items = Array.isArray(order && order.items) ? order.items : [];
  const total = items.reduce((sum, item) => {
    if (!item || typeof item !== "object") return sum;
    const quantity = Math.floor(Number(item.quantity));
    return sum + (Number.isFinite(quantity) && quantity > 0 ? quantity : 0);
  }, 0);
  if (total > 0) return total;
  const fallback = Math.floor(Number(order && order.totalQuantity));
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
}

function resolveAttributionCouponMetadata(db) {
  const metadata = new Map();
  const storeSettings = getStoreSettings(db);
  STORE_CAMPAIGN_COUPONS.forEach((coupon) => {
    const code = normalizeCouponCode(coupon.code);
    if (!code) return;
    const campaignSetting = storeSettings.campaigns && storeSettings.campaigns[code];
    metadata.set(code, {
      code,
      name: normalizeText(coupon.label || coupon.description, 180) || code,
      description: normalizeText(coupon.description, 400),
      discountType: normalizeText(coupon.discountType, 20) || "flat",
      discountValue: Number(coupon.discountValue) || 0,
      source: "campaign",
      enabled: !campaignSetting || campaignSetting.enabled !== false
    });
  });
  DEFAULT_COUPONS.forEach((coupon) => {
    const code = normalizeCouponCode(coupon.code);
    if (!code || metadata.has(code)) return;
    metadata.set(code, {
      code,
      name: normalizeText(coupon.label || coupon.description, 180) || code,
      description: normalizeText(coupon.description, 400),
      discountType: normalizeText(coupon.discountType, 20) || "flat",
      discountValue: Number(coupon.discountValue) || 0,
      source: "catalog",
      enabled: true
    });
  });
  const storedCoupons = Array.isArray(db && db.coupons) ? db.coupons : [];
  storedCoupons.forEach((coupon) => {
    if (!coupon || typeof coupon !== "object") return;
    const code = normalizeCouponCode(coupon.code);
    if (!code) return;
    const existing = metadata.get(code);
    metadata.set(code, {
      code,
      name: normalizeText(coupon.label || coupon.description, 180) || (existing && existing.name) || code,
      description: normalizeText(coupon.description, 400) || (existing && existing.description) || "",
      discountType: normalizeText(coupon.discountType || coupon.type, 20) || (existing && existing.discountType) || "flat",
      discountValue: Number(coupon.discountValue !== undefined ? coupon.discountValue : coupon.value) || (existing && existing.discountValue) || 0,
      source: "seller_central",
      enabled: coupon.active !== false
    });
  });
  return metadata;
}

function buildCouponAttributionSummary(db, options = {}) {
  const now = nowIso(options.now);
  const orders = (Array.isArray(db && db.orders) ? db.orders : []).filter((order) => order && typeof order === "object");
  const metadata = resolveAttributionCouponMetadata(db);
  const stats = new Map();
  const ensureStats = (code) => {
    if (!stats.has(code)) {
      stats.set(code, {
        ordersCount: 0,
        unitsSold: 0,
        grossRevenueInr: 0,
        discountInr: 0
      });
    }
    return stats.get(code);
  };
  metadata.forEach((_value, code) => ensureStats(code));

  let eligibleOrders = 0;
  let excludedOrders = 0;
  let attributedOrders = 0;
  let attributedGross = 0;
  let attributedDiscount = 0;
  let attributedUnits = 0;

  orders.forEach((order) => {
    if (!isAttributionEligibleOrder(order)) {
      excludedOrders += 1;
      return;
    }
    eligibleOrders += 1;
    const codes = extractOrderCouponCodes(order);
    if (!codes.length) return;
    attributedOrders += 1;
    const gross = orderGrossAmount(order);
    const discount = roundCurrency(Math.max(0, Number(order.discount) || 0));
    const units = orderUnits(order);
    attributedGross = roundCurrency(attributedGross + gross);
    attributedDiscount = roundCurrency(attributedDiscount + discount);
    attributedUnits += units;

    let remainingGross = gross;
    let remainingDiscount = discount;
    let remainingUnits = units;
    codes.forEach((code, index) => {
      if (!metadata.has(code)) {
        metadata.set(code, {
          code,
          name: code,
          description: "Order-attributed promo code",
          discountType: "flat",
          discountValue: 0,
          source: "order_attributed",
          enabled: true
        });
      }
      const entry = ensureStats(code);
      const isLast = index === codes.length - 1;
      const shareGross = isLast ? remainingGross : roundCurrency(gross / codes.length);
      const shareDiscount = isLast ? remainingDiscount : roundCurrency(discount / codes.length);
      const shareUnits = isLast ? remainingUnits : Math.floor(units / codes.length);
      remainingGross = roundCurrency(remainingGross - shareGross);
      remainingDiscount = roundCurrency(remainingDiscount - shareDiscount);
      remainingUnits -= shareUnits;
      entry.ordersCount += 1;
      entry.unitsSold += shareUnits;
      entry.grossRevenueInr = roundCurrency(entry.grossRevenueInr + shareGross);
      entry.discountInr = roundCurrency(entry.discountInr + shareDiscount);
    });
  });

  const byCode = Array.from(stats.entries()).map(([code, entry]) => {
    const meta = metadata.get(code) || { code, name: code, description: "", discountType: "flat", discountValue: 0, source: "order_attributed", enabled: true };
    const grossRevenueInr = roundCurrency(entry.grossRevenueInr);
    const discountInr = roundCurrency(entry.discountInr);
    const netRevenueInr = roundCurrency(grossRevenueInr - discountInr);
    const ordersCount = entry.ordersCount;
    const averageOrderValueInr = ordersCount > 0 ? roundCurrency(grossRevenueInr / ordersCount) : 0;
    return {
      code,
      name: meta.name,
      description: meta.description,
      source: meta.source,
      enabled: meta.enabled !== false,
      discountType: meta.discountType,
      discountValue: meta.discountValue,
      currency: B2B_GROWTH_CURRENCY,
      ordersCount,
      unitsSold: entry.unitsSold,
      grossRevenueInr,
      grossRevenueFormatted: formatINR(grossRevenueInr),
      discountInr,
      discountFormatted: formatINR(discountInr),
      netRevenueInr,
      netRevenueFormatted: formatINR(netRevenueInr),
      averageOrderValueInr,
      averageOrderValueFormatted: formatINR(averageOrderValueInr),
      revenuePerDiscountRupee: discountInr > 0 ? roundCurrency(netRevenueInr / discountInr) : null,
      discountRatePercent: grossRevenueInr > 0 ? roundCurrency((discountInr / grossRevenueInr) * 100) : 0
    };
  }).sort((left, right) => {
    if (right.grossRevenueInr !== left.grossRevenueInr) return right.grossRevenueInr - left.grossRevenueInr;
    if (right.discountInr !== left.discountInr) return right.discountInr - left.discountInr;
    return left.code.localeCompare(right.code);
  });

  attributedGross = roundCurrency(attributedGross);
  attributedDiscount = roundCurrency(attributedDiscount);
  const attributedNet = roundCurrency(attributedGross - attributedDiscount);
  return {
    ok: true,
    currency: B2B_GROWTH_CURRENCY,
    generatedAt: now,
    ordersAnalyzed: orders.length,
    eligibleOrders,
    excludedOrders,
    attributedOrders,
    unattributedEligibleOrders: Math.max(0, eligibleOrders - attributedOrders),
    totals: {
      grossRevenueInr: attributedGross,
      grossRevenueFormatted: formatINR(attributedGross),
      discountInr: attributedDiscount,
      discountFormatted: formatINR(attributedDiscount),
      netRevenueInr: attributedNet,
      netRevenueFormatted: formatINR(attributedNet),
      unitsAttributed: attributedUnits,
      revenuePerDiscountRupee: attributedDiscount > 0 ? roundCurrency(attributedNet / attributedDiscount) : null
    },
    count: byCode.length,
    byCode,
    topCampaign: byCode.find((entry) => entry.ordersCount > 0) || null
  };
}

function listFestiveBundles(language) {
  const lang = normalizeGrowthLanguage(language);
  const common = FESTIVE_COMMON_I18N[lang] || FESTIVE_COMMON_I18N.en;
  const bundles = FESTIVE_BUNDLES.map((bundle) => {
    const localized = bundle.i18n[lang] || bundle.i18n.en;
    return {
      id: bundle.id,
      season: bundle.season,
      bannerTheme: bundle.bannerTheme,
      accentHex: bundle.accentHex,
      currency: B2B_GROWTH_CURRENCY,
      language: lang,
      name: localized.name,
      tagline: localized.tagline,
      badge: common.badgeTemplate
        .replace("{percent}", String(bundle.discountPercent))
        .replace("{units}", String(bundle.minUnits)),
      cta: common.cta,
      gstNote: common.gstNote,
      categories: Array.from(bundle.categories),
      minUnits: bundle.minUnits,
      discountTier: bundle.discountTier,
      discountPercent: bundle.discountPercent,
      startingAtInr: bundle.startingAtInr,
      startingAtFormatted: formatINR(bundle.startingAtInr)
    };
  });
  return {
    ok: true,
    currency: B2B_GROWTH_CURRENCY,
    language: lang,
    sectionTitle: common.sectionTitle,
    count: bundles.length,
    bundles
  };
}

function getFestiveBundleMeta(bundleId, language) {
  const id = normalizeText(bundleId, 80);
  const found = FESTIVE_BUNDLES.find((bundle) => bundle.id === id);
  if (!found) return null;
  const catalog = listFestiveBundles(language);
  return catalog.bundles.find((bundle) => bundle.id === found.id) || null;
}

module.exports = {
  B2B_GROWTH_CURRENCY,
  CORPORATE_ACCOUNT_STATUSES,
  CORPORATE_SEAT_ROLES,
  CORPORATE_SEAT_STATUSES,
  CREDIT_LIMIT_MAX_INR,
  CREDIT_LIMIT_MIN_INR,
  CREDIT_TERMS_STATUSES,
  CREDIT_TERM_DAYS,
  EXCLUDED_ATTRIBUTION_STATUSES,
  FESTIVE_BUNDLES,
  MAX_CORPORATE_SEATS,
  PRICE_LIST_CONTENT_TYPE,
  PRICE_LIST_SEGMENTS,
  SUPPORTED_GROWTH_LANGUAGES,
  addCorporateSeat,
  buildCorporatePriceListCsv,
  buildCouponAttributionSummary,
  cancelCreditTermsRequest,
  createCorporateAccount,
  ensureCorporateGrowthCollections,
  findCorporateAccount,
  findCorporateAccountByGstin,
  findCreditTermsRequest,
  getCorporateAccountAccess,
  getFestiveBundleMeta,
  listAllCreditTerms,
  listCorporateAccounts,
  listCreditTermsForAccount,
  listFestiveBundles,
  normalizeGrowthLanguage,
  publicCorporateAccountView,
  publicCorporateSeatView,
  publicCreditTermsView,
  resolveAttributionCouponMetadata,
  reviewCreditTermsRequest,
  revokeCorporateSeat,
  submitCreditTermsRequest,
  updateCorporateAccountStatus,
  updateCorporateSeat
};
