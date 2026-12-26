/* ==========================================================================
   ElectroMart - Phase 110 Storefront CMS / Visual Editor engine
   --------------------------------------------------------------------------
   Versioned, server-authoritative storefront content with 11-language
   overrides. Admins edit a draft, preview it, publish atomically and can
   roll back to any previously published version. Every mutation is audited
   and the public storefront only ever reads the published snapshot.
   ========================================================================== */
"use strict";

const { randomBytes } = require("crypto");

const SUPPORTED_LANGUAGES = Object.freeze([
  "en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"
]);
const MAX_HERO_BANNERS = 8;
const MAX_ANNOUNCEMENTS = 10;
const MAX_DEPARTMENTS = 18;
const MAX_FEATURED_BLOCKS = 12;
const MAX_FOOTER_COLUMNS = 6;
const MAX_FOOTER_LINKS = 12;
const MAX_HISTORY_ENTRIES = 100;
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,59}$/;
const FORBIDDEN_HREF_PATTERN = /^(?:javascript|data|vbscript):/i;

function normalizeText(value, maxLength = 500) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, maxLength);
}

function normalizeLanguage(value) {
  const raw = normalizeText(value, 24).toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_LANGUAGES.includes(raw) ? raw : "en";
}

function localizedTranslations(mapByLang, fallbackObj) {
  const translations = {};
  const enFallback = fallbackObj && typeof fallbackObj === "object" ? fallbackObj : (mapByLang && mapByLang.en) || {};
  SUPPORTED_LANGUAGES.forEach((lang) => {
    const source = (mapByLang && mapByLang[lang]) || enFallback;
    const resolved = {};
    Object.keys(enFallback).forEach((key) => {
      resolved[key] = normalizeText(source[key] !== undefined ? source[key] : enFallback[key], 600);
    });
    translations[lang] = resolved;
  });
  return translations;
}

const SEASONAL_CMS_PRESETS = Object.freeze([
  Object.freeze({
    id: "default_evergreen",
    season: "evergreen",
    bannerTheme: "classic-electromart",
    accentHex: "#ff9900",
    meta: localizedTranslations({
      en: { name: "Evergreen Flagship", badge: "Pan-India INR", tagline: "Classic ElectroMart storefront with verified GST invoicing." },
      hi: { name: "एवरग्रीन फ्लैगशिप", badge: "पैन-इंडिया ₹ INR", tagline: "सत्यापित GST इनवॉइस के साथ क्लासिक ElectroMart स्टोरफ्रंट।" },
      ta: { name: "எவர்கிரீன் முதன்மை", badge: "பான்-இந்தியா ₹ INR", tagline: "சரிபார்க்கப்பட்ட GST பில்லிங்குடன் ElectroMart முகப்பு." },
      te: { name: "ఎవర్‌గ్రీన్ ఫ్లాగ్‌షిప్", badge: "పాన్-ఇండియా ₹ INR", tagline: "ధృవీకరించబడిన GST ఇన్‌వాయిస్‌తో ElectroMart స్టోర్‌ఫ్రంట్." },
      kn: { name: "ಎವರ್‌ಗ್ರೀನ್ ಫ್ಲ್ಯಾಗ್‌ಶಿಪ್", badge: "ಪ್ಯಾನ್-ಇಂಡಿಯಾ ₹ INR", tagline: "ಪರಿಶೀಲಿಸಿದ GST ಇನ್‌ವಾಯ್ಸ್‌ನೊಂದಿಗೆ ElectroMart ಮಳಿಗೆ." },
      ml: { name: "എവർഗ്രീൻ ഫ്ലാഗ്ഷിപ്പ്", badge: "പാൻ-ഇന്ത്യ ₹ INR", tagline: "പരിശോധിച്ച GST ഇൻവോയ്‌സുള്ള ElectroMart സ്റ്റോർ." },
      bn: { name: "এভারগ্রিন ফ্ল্যাগশিপ", badge: "প্যান-ইন্ডিয়া ₹ INR", tagline: "যাচাইকৃত GST ইনভয়েসসহ ক্লাসিক ElectroMart স্টোর।" },
      mr: { name: "एव्हरग्रीन फ्लॅगशिप", badge: "पॅन-इंडिया ₹ INR", tagline: "पडताळलेल्या GST बीजकासह ElectroMart स्टोअरफ्रंट." },
      ur: { name: "ایورگرین فلیگ شپ", badge: "پین انڈیا ₹ INR", tagline: "تصدیق شدہ GST انوائس کے ساتھ ElectroMart اسٹور فرنٹ۔" },
      pa: { name: "ਐਵਰਗ੍ਰੀਨ ਫਲੈਗਸ਼ਿਪ", badge: "ਪੈਨ-ਇੰਡੀਆ ₹ INR", tagline: "ਤਸਦੀਕਸ਼ੁਦਾ GST ਇਨਵੌਇਸ ਨਾਲ ElectroMart ਸਟੋਰਫਰੰਟ।" },
      gu: { name: "એવરગ્રીન ફ્લેગશિપ", badge: "પેન-ઇન્ડિયા ₹ INR", tagline: "ચકાસાયેલ GST ઇનવોઇસ સાથે ElectroMart સ્ટોરફ્રન્ટ." }
    }),
    content: null
  }),
  Object.freeze({
    id: "diwali_festival",
    season: "diwali",
    bannerTheme: "festive-gold",
    accentHex: "#d97706",
    meta: localizedTranslations({
      en: { name: "Diwali Electronics Utsav", badge: "Festive Deals ₹999+", tagline: "Festive lighting gold theme with ₹5,000+ bank offers and GST bills." },
      hi: { name: "दिवाली इलेक्ट्रॉनिक्स उत्सव", badge: "उत्सव डील ₹999+", tagline: "₹5,000+ बैंक ऑफर और GST बिल के साथ दिवाली उत्सव थीम।" },
      ta: { name: "தீபாவளி எலக்ட்ரானிக்ஸ் திருவிழா", badge: "திருவிழா ₹999+", tagline: "₹5,000+ வங்கிச் சலுகைகள் மற்றும் GST பில்களுடன் தீபாவளி தீம்." },
      te: { name: "దీపావళి ఎలక్ట్రానిక్స్ ఉత్సవం", badge: "పండుగ డీల్స్ ₹999+", tagline: "₹5,000+ బ్యాంక్ ఆఫర్లు మరియు GST బిల్లులతో దీపావళి థీమ్." },
      kn: { name: "ದೀಪಾವಳಿ ಎಲೆಕ್ಟ್ರಾನಿಕ್ಸ್ ಉತ್ಸವ", badge: "ಹಬ್ಬದ ಡೀಲ್ ₹999+", tagline: "₹5,000+ ಬ್ಯಾಂಕ್ ಆಫರ್ ಮತ್ತು GST ಬಿಲ್‌ಗಳೊಂದಿಗೆ ಹಬ್ಬದ ಥೀಮ್." },
      ml: { name: "ദീപാവലി ഇലക്ട്രോണിക്സ് ഉത്സവം", badge: "ഉത്സവ ഓഫർ ₹999+", tagline: "₹5,000+ ബാങ്ക് ഓഫറുകളും GST ബില്ലുകളുമുള്ള ദീപാവലി തീം." },
      bn: { name: "দীপাবলি ইলেকট্রনিক্স উৎসব", badge: "উৎসব ডিল ₹999+", tagline: "₹5,000+ ব্যাংক অফার ও GST বিলের সাথে দীপাবলি থিম।" },
      mr: { name: "दिवाळी इलेक्ट्रॉनिक्स उत्सव", badge: "सण ऑफर्स ₹999+", tagline: "₹5,000+ बँक सवलत आणि GST बिलांसह दिवाळी थीम." },
      ur: { name: "دیوالی الیکٹرانکس اتسو", badge: "تہوار ڈیلز ₹999+", tagline: "₹5,000+ بینک آفرز اور GST بلوں کے ساتھ دیوالی تھیم۔" },
      pa: { name: "ਦੀਵਾਲੀ ਇਲੈਕਟ੍ਰਾਨਿਕਸ ਉਤਸਵ", badge: "ਤਿਉਹਾਰ ₹999+", tagline: "₹5,000+ ਬੈਂਕ ਆਫਰਾਂ ਅਤੇ GST ਬਿੱਲਾਂ ਸਮੇਤ ਦੀਵਾਲੀ ਥੀਮ।" },
      gu: { name: "દિવાળી ઇલેક્ટ્રોનિક્સ ઉત્સવ", badge: "તહેવાર ડીલ ₹999+", tagline: "₹5,000+ બેંક ઓફર્સ અને GST બિલ સાથે દિવાળી થીમ." }
    }),
    heroBanners: [
      {
        id: "hero-diwali-festive",
        enabled: true,
        image: "",
        href: "deals.html",
        translations: localizedTranslations({
          en: { title: "ElectroMart Diwali Electronics Utsav", subtitle: "Save up to ₹15,000 on laptops, phones and smart TVs with GST invoice.", cta: "Shop Diwali Deals" },
          hi: { title: "ElectroMart दिवाली इलेक्ट्रॉनिक्स उत्सव", subtitle: "GST इनवॉइस के साथ लैपटॉप, फोन और स्मार्ट टीवी पर ₹15,000 तक बचत।", cta: "दिवाली डील्स देखें" },
          ta: { title: "ElectroMart தீபாவளி எலக்ட்ரானிக்ஸ் விழா", subtitle: "GST பில்லுடன் லேப்டாப் மற்றும் போன்களில் ₹15,000 வரை சேமிப்பு.", cta: "தீபாவளி சலுகைகள்" },
          te: { title: "ElectroMart దీపావళి ఎలక్ట్రానిక్స్ ఉత్సవం", subtitle: "GST బిల్లుతో ల్యాప్‌టాప్‌లు, ఫోన్లపై ₹15,000 వరకు ఆదా.", cta: "దీపావళి డీల్స్ చూడండి" },
          kn: { title: "ElectroMart ದೀಪಾವಳಿ ಎಲೆಕ್ಟ್ರಾನಿಕ್ಸ್ ಉತ್ಸವ", subtitle: "GST ಬಿಲ್‌ನೊಂದಿಗೆ ಲ್ಯಾಪ್‌ಟಾಪ್ ಮತ್ತು ಫೋನ್‌ಗಳಲ್ಲಿ ₹15,000 ವರೆಗೆ ಉಳಿತಾಯ.", cta: "ಹಬ್ಬದ ಡೀಲ್ ನೋಡಿ" },
          ml: { title: "ElectroMart ദീപാവലി ഇലക്ട്രോണിക്സ് ഉത്സവം", subtitle: "GST ബില്ലോടെ ലാപ്ടോപ്പിലും ഫോണിലും ₹15,000 വരെ ലാഭിക്കൂ.", cta: "ഓഫറുകൾ കാണുക" },
          bn: { title: "ElectroMart দীপাবলি ইলেকট্রনিক্স উৎসব", subtitle: "GST বিলসহ ল্যাপটপ ও ফোনে ₹15,000 পর্যন্ত সাশ্রয় করুন।", cta: "দীপাবলি ডিল দেখুন" },
          mr: { title: "ElectroMart दिवाळी इलेक्ट्रॉनिक्स उत्सव", subtitle: "GST बिलासह लॅपटॉप आणि फोनवर ₹15,000 पर्यंत बचत करा.", cta: "दिवाळी ऑफर्स पहा" },
          ur: { title: "ElectroMart دیوالی الیکٹرانکس اتسو", subtitle: "GST بل کے ساتھ لیپ ٹاپ اور فون پر ₹15,000 تک کی بچت کریں۔", cta: "دیوالی آفرز دیکھیں" },
          pa: { title: "ElectroMart ਦੀਵਾਲੀ ਇਲੈਕਟ੍ਰਾਨਿਕਸ ਉਤਸਵ", subtitle: "GST ਬਿੱਲ ਸਮੇਤ ਲੈਪਟਾਪ ਅਤੇ ਫ਼ੋਨਾਂ 'ਤੇ ₹15,000 ਤੱਕ ਬਚਾਓ।", cta: "ਦੀਵਾਲੀ ਡੀਲਾਂ ਦੇਖੋ" },
          gu: { title: "ElectroMart દિવાળી ઇલેક્ટ્રોનિક્સ ઉત્સવ", subtitle: "GST બિલ સાથે લેપટોપ અને ફોન પર ₹15,000 સુધી બચત કરો.", cta: "દિવાળી ડીલ્સ જુઓ" }
        })
      }
    ],
    announcements: [
      {
        id: "announcement-diwali-festival",
        enabled: true,
        href: "coupons.html",
        translations: localizedTranslations({
          en: { text: "Diwali Special: Festive electronics starting at ₹999 with instant ₹2,500 bank savings." },
          hi: { text: "दिवाली स्पेशल: ₹999 से शुरू इलेक्ट्रॉनिक्स और ₹2,500 तक तुरंत बैंक बचत।" },
          ur: { text: "دیوالی اسپیشل: ₹999 سے الیکٹرانکس اور ₹2,500 تک فوری بینک بچت۔" }
        })
      }
    ]
  }),
  Object.freeze({
    id: "republic_day_tech",
    season: "republic_day",
    bannerTheme: "republic-tricolor",
    accentHex: "#0f766e",
    meta: localizedTranslations({
      en: { name: "Republic Day Tech Showcase", badge: "Made for India ₹1,999+", tagline: "Patriotic showcase highlighting laptops, workstations and GST ITC deals." },
      hi: { name: "गणतंत्र दिवस टेक शोकेस", badge: "इंडिया स्पेशल ₹1,999+", tagline: "लैपटॉप, वर्कस्टेशन और GST ITC डील्स के साथ गणतंत्र दिवस थीम।" },
      ta: { name: "குடியரசு தின டெக் விழா", badge: "இந்தியா சிறப்பு ₹1,999+", tagline: "லேப்டாப் மற்றும் GST ITC சலுகைகளுடன் குடியரசு தின தீம்." },
      te: { name: "గణతంత్ర దినోత్సవ టెక్ సేల్", badge: "ఇండియా స్పెషల్ ₹1,999+", tagline: "ల్యాప్‌టాప్‌లు మరియు GST ITC డీల్స్‌తో రిపబ్లిక్ డే థీమ్." },
      kn: { name: "ಗಣರಾಜ್ಯೋತ್ಸವ ಟೆಕ್ ಶೋಕೇಸ್", badge: "ಭಾರತ ವಿಶೇಷ ₹1,999+", tagline: "ಲ್ಯಾಪ್‌ಟಾಪ್ ಮತ್ತು GST ITC ಡೀಲ್‌ಗಳ ಗಣರಾಜ್ಯೋತ್ಸವ ಥೀಮ್." },
      ml: { name: "റിപ്പബ്ലിക് ഡേ ടെക് ഷോക്കേസ്", badge: "ഇന്ത്യ സ്പെഷ്യൽ ₹1,999+", tagline: "ലാപ്ടോപ്പുകളും GST ITC ഡീലുകളുമായി റിപ്പബ്ലിക് ഡേ തീം." },
      bn: { name: "প্রজাতন্ত্র দিবস টেক শোকেস", badge: "ইন্ডিয়া স্পেশাল ₹1,999+", tagline: "ল্যাপটপ ও GST ITC ডিলসহ প্রজাতন্ত্র দিবস থিম।" },
      mr: { name: "प्रजासत्ताक दिन टेक शोकेस", badge: "भारत स्पेशल ₹1,999+", tagline: "लॅपटॉप आणि GST ITC ऑफर्ससह प्रजासत्ताक दिन थीम." },
      ur: { name: "یوم جمہوریہ ٹیک شوکیس", badge: "انڈیا اسپیشل ₹1,999+", tagline: "لیپ ٹاپ اور GST ITC ڈیلز کے ساتھ یوم جمہوریہ تھیم۔" },
      pa: { name: "ਗਣਤੰਤਰ ਦਿਵਸ ਟੈਕ ਸ਼ੋਕੇਸ", badge: "ਭਾਰਤ ਸਪੈਸ਼ਲ ₹1,999+", tagline: "ਲੈਪਟਾਪ ਅਤੇ GST ITC ਡੀਲਾਂ ਸਮੇਤ ਗਣਤੰਤਰ ਦਿਵਸ ਥੀਮ।" },
      gu: { name: "પ્રજાસત્તાક દિન ટેક શોકેસ", badge: "ઇન્ડિયા સ્પેશિયલ ₹1,999+", tagline: "લેપટોપ અને GST ITC ડીલ્સ સાથે પ્રજાસત્તાક દિન થીમ." }
    }),
    heroBanners: [
      {
        id: "hero-republic-day",
        enabled: true,
        image: "",
        href: "laptops.html",
        translations: localizedTranslations({
          en: { title: "ElectroMart Republic Day Tech Sale", subtitle: "Upgrade workstations & laptops from ₹29,990 with Pan-India express delivery.", cta: "Explore Republic Deals" },
          hi: { title: "ElectroMart गणतंत्र दिवस टेक सेल", subtitle: "₹29,990 से लैपटॉप और वर्कस्टेशन अपग्रेड करें — पैन-इंडिया एक्सप्रेस डिलीवरी।", cta: "गणतंत्र डील्स देखें" },
          ur: { title: "ElectroMart یوم جمہوریہ ٹیک سیل", subtitle: "₹29,990 سے لیپ ٹاپ اور ورک اسٹیشن اپ گریڈ کریں۔", cta: "آفرز دیکھیں" }
        })
      }
    ],
    announcements: [
      {
        id: "announcement-republic-day",
        enabled: true,
        href: "business.html",
        translations: localizedTranslations({
          en: { text: "Republic Day Enterprise Offer: Save up to ₹15,000 + claim full GST ITC on bulk orders." },
          hi: { text: "गणतंत्र दिवस एंटरप्राइज ऑफर: बल्क ऑर्डर पर ₹15,000 तक बचत और पूरा GST ITC पाएं।" }
        })
      }
    ]
  }),
  Object.freeze({
    id: "monsoon_mega_sale",
    season: "monsoon",
    bannerTheme: "monsoon-teal",
    accentHex: "#0284c7",
    meta: localizedTranslations({
      en: { name: "Monsoon Mega Upgrade Sale", badge: "Monsoon Picks ₹1,499+", tagline: "Surge protection, UPS systems & creator tech starting at ₹1,499." },
      hi: { name: "मानसून मेगा अपग्रेड सेल", badge: "मानसून डील्स ₹1,499+", tagline: "सर्ज प्रोटेक्शन, UPS और क्रिएटर टेक ₹1,499 से शुरू।" },
      ta: { name: "பருவமழை மெகா விற்பனை", badge: "மழைக்கால சலுகை ₹1,499+", tagline: "UPS மற்றும் பாதுகாப்பு சாதனங்கள் ₹1,499 முதல்." },
      te: { name: "మాన్సూన్ మెగా అప్‌గ్రేడ్ సేల్", badge: "మాన్సూన్ డీల్స్ ₹1,499+", tagline: "UPS మరియు సర్జ్ ప్రొటెక్షన్ ₹1,499 నుండి ప్రారంభం." },
      kn: { name: "ಮಾನ್ಸೂನ್ ಮೆಗಾ ಅಪ್‌ಗ್ರೇಡ್ ಸೇಲ್", badge: "ಮಾನ್ಸೂನ್ ಡೀಲ್ ₹1,499+", tagline: "UPS ಮತ್ತು ಸರ್ಜ್ ಪ್ರೊಟೆಕ್ಷನ್ ₹1,499 ರಿಂದ ಪ್ರಾರಂಭ." },
      ml: { name: "മൺസൂൺ മെഗാ അപ്‌ഗ്രേഡ് സെയിൽ", badge: "മൺസൂൺ ഓഫർ ₹1,499+", tagline: "UPS ഉം സർജ് പ്രൊട്ടക്ഷനും ₹1,499 മുതൽ." },
      bn: { name: "মনসুন মেগা আপগ্রেড সেল", badge: "মনসুন ডিল ₹1,499+", tagline: "UPS ও সার্জ প্রোটেকশন শুরু ₹1,499 থেকে।" },
      mr: { name: "मान्सून मेगा अपग्रेड सेल", badge: "मान्सून ऑफर्स ₹1,499+", tagline: "UPS आणि सर्ज प्रोटेक्शन ₹1,499 पासून सुरू." },
      ur: { name: "مانسون میگا اپ گریڈ سیل", badge: "مانسون ڈیلز ₹1,499+", tagline: "UPS اور سرج پروٹیکشن ₹1,499 سے شروع۔" },
      pa: { name: "ਮਾਨਸੂਨ ਮੈਗਾ ਅੱਪਗ੍ਰੇਡ ਸੇਲ", badge: "ਮਾਨਸੂਨ ਡੀਲਾਂ ₹1,499+", tagline: "UPS ਅਤੇ ਸਰਜ ਪ੍ਰੋਟੈਕਸ਼ਨ ₹1,499 ਤੋਂ ਸ਼ੁਰੂ।" },
      gu: { name: "મોનસૂન મેગા અપગ્રેડ સેલ", badge: "મોનસૂન ડીલ ₹1,499+", tagline: "UPS અને સર્જ પ્રોટેક્શન ₹1,499 થી શરૂ." }
    }),
    heroBanners: [
      {
        id: "hero-monsoon-sale",
        enabled: true,
        image: "",
        href: "deals.html",
        translations: localizedTranslations({
          en: { title: "Monsoon Power & Tech Protection Sale", subtitle: "Online UPS, surge guards and laptops from ₹1,499 with nationwide shipping.", cta: "Shop Monsoon Picks" },
          hi: { title: "मानसून पावर और टेक सुरक्षा सेल", subtitle: "ऑनलाइन UPS, सर्ज गार्ड और लैपटॉप ₹1,499 से शुरू।", cta: "मानसून डील्स देखें" }
        })
      }
    ],
    announcements: [
      {
        id: "announcement-monsoon",
        enabled: true,
        href: "ups-ups-batteries.html",
        translations: localizedTranslations({
          en: { text: "Monsoon Ready: Keep workspaces safe with UPS backup starting at ₹1,499." },
          hi: { text: "मानसून स्पेशल: ₹1,499 से शुरू UPS बैकअप से अपना कार्यक्षेत्र सुरक्षित रखें।" }
        })
      }
    ]
  }),
  Object.freeze({
    id: "winter_clearance_india",
    season: "winter",
    bannerTheme: "winter-navy",
    accentHex: "#1d4ed8",
    meta: localizedTranslations({
      en: { name: "Year-End Winter Clearance", badge: "Clearance ₹2,499+", tagline: "Year-end IT clearance with savings up to ₹20,000 across flagship tech." },
      hi: { name: "साल के अंत की विंटर क्लीयरेंस", badge: "क्लीयरेंस ₹2,499+", tagline: "फ्लैगशिप टेक पर ₹20,000 तक की छूट के साथ साल के अंत की सेल।" },
      ta: { name: "ஆண்டு இறுதி குளிர்கால விற்பனை", badge: "கிளியரன்ஸ் ₹2,499+", tagline: "முதன்மை சாதனங்களில் ₹20,000 வரை சேமிப்பு." },
      te: { name: "వింటర్ క్లియరెన్స్ సేల్", badge: "క్లియరెన్స్ ₹2,499+", tagline: "ఫ్లాగ్‌షిప్ టెక్‌పై ₹20,000 వరకు ఆదా." },
      kn: { name: "ವರ್ಷಾಂತ್ಯದ ವಿಂಟರ್ ಕ್ಲಿಯರೆನ್ಸ್", badge: "ಕ್ಲಿಯರೆನ್ಸ್ ₹2,499+", tagline: "ಫ್ಲ್ಯಾಗ್‌ಶಿಪ್ ಟೆಕ್‌ನಲ್ಲಿ ₹20,000 ವರೆಗೆ ಉಳಿತಾಯ." },
      ml: { name: "വിന്റർ ക്ലിയറൻസ് സെയിൽ", badge: "ക്ലിയറൻസ് ₹2,499+", tagline: "ഫ്ലാഗ്ഷിപ്പ് ടെക്കിൽ ₹20,000 വരെ ലാഭം." },
      bn: { name: "ইয়ার-এন্ড উইন্টার ক্লিয়ারেন্স", badge: "ক্লিয়ারেন্স ₹2,499+", tagline: "ফ্ল্যাগশিপ টেকে ₹20,000 পর্যন্ত ছাড়।" },
      mr: { name: "इयर-एंड विंटर क्लिअरन्स", badge: "क्लिअरन्स ₹2,499+", tagline: "फ्लॅगशिप टेकवर ₹20,000 पर्यंत बचत." },
      ur: { name: "سال کے آخر کی ونٹر کلیئرنس", badge: "کلیئرنس ₹2,499+", tagline: "فلیگ شپ ٹیک پر ₹20,000 تک کی بچت۔" },
      pa: { name: "ਸਾਲ-ਅੰਤ ਵਿੰਟਰ ਕਲੀਅਰੈਂਸ", badge: "ਕਲੀਅਰੈਂਸ ₹2,499+", tagline: "ਫਲੈਗਸ਼ਿਪ ਟੈਕ 'ਤੇ ₹20,000 ਤੱਕ ਦੀ ਬਚਤ।" },
      gu: { name: "યર-એન્ડ વિન્ટર ક્લિયરન્સ", badge: "ક્લિયરન્સ ₹2,499+", tagline: "ફ્લેગશિપ ટેક પર ₹20,000 સુધી બચત." }
    }),
    heroBanners: [
      {
        id: "hero-winter-clearance",
        enabled: true,
        image: "",
        href: "products.html",
        translations: localizedTranslations({
          en: { title: "ElectroMart Year-End Winter Clearance", subtitle: "Save up to ₹20,000 on creator workstations, monitors and printers.", cta: "Shop Clearance" },
          hi: { title: "ElectroMart विंटर क्लीयरेंस सेल", subtitle: "क्रिएटर वर्कस्टेशन, मॉनिटर और प्रिंटर पर ₹20,000 तक बचाएं।", cta: "सेल देखें" }
        })
      }
    ],
    announcements: [
      {
        id: "announcement-winter-clearance",
        enabled: true,
        href: "deals.html",
        translations: localizedTranslations({
          en: { text: "Winter Clearance: Limited-stock electronics starting at ₹2,499 with GST input credit." },
          hi: { text: "विंटर क्लीयरेंस: ₹2,499 से शुरू लिमिटेड स्टॉक इलेक्ट्रॉनिक्स — GST क्रेडिट के साथ।" }
        })
      }
    ]
  })
]);

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function sanitizeHref(value, fallback = "#") {
  const raw = normalizeText(value, 500);
  if (!raw) return fallback;
  if (FORBIDDEN_HREF_PATTERN.test(raw)) return fallback;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^(?:\/|#|\.\/|\.\.\/)/.test(raw)) return raw;
  if (/^[a-zA-Z0-9._-]+\.html(?:[?#][^<>\s]*)?$/.test(raw)) return raw;
  if (/^mailto:[^\s<>]+$/i.test(raw)) return raw;
  return fallback;
}

function sanitizeImageUrl(value) {
  const raw = normalizeText(value, 1000);
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw) || /^\/[^\s<>]*$/.test(raw) || /^\.\/[^\s<>]*$/.test(raw)) {
    return raw;
  }
  return "";
}

function sanitizeId(value, fallback) {
  const raw = normalizeText(value, 60).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  if (raw && ID_PATTERN.test(raw)) return raw;
  return fallback;
}

function sameTranslations(fields) {
  const base = {};
  Object.keys(fields).forEach((field) => {
    base[field] = normalizeText(fields[field], 600);
  });
  const translations = {};
  SUPPORTED_LANGUAGES.forEach((lang) => {
    translations[lang] = { ...base };
  });
  return translations;
}

function defaultCmsContent() {
  return {
    preset: "default_evergreen",
    heroBanners: [
      {
        id: "hero-electromart-savings",
        enabled: true,
        image: "",
        href: "deals.html",
        translations: sameTranslations({
          title: "ElectroMart Mega Electronics Savings",
          subtitle: "Verified Pan-India electronics with GST invoices and fast delivery.",
          cta: "Shop Deals"
        })
      },
      {
        id: "hero-electromart-business",
        enabled: true,
        image: "",
        href: "business.html",
        translations: sameTranslations({
          title: "ElectroMart for Business",
          subtitle: "Bulk procurement, GST input tax credit and formal quotes in 4 hours.",
          cta: "Explore Business"
        })
      }
    ],
    announcements: [
      {
        id: "announcement-free-delivery",
        enabled: true,
        href: "shipping-policy.html",
        translations: sameTranslations({
          text: "Free Pan-India delivery on eligible ElectroMart orders with GST invoice."
        })
      }
    ],
    departments: [
      { id: "dept-mobiles", icon: "📱", href: "products.html?category=mobile", translations: sameTranslations({ label: "Mobiles" }) },
      { id: "dept-laptops", icon: "💻", href: "laptops.html", translations: sameTranslations({ label: "Laptops" }) },
      { id: "dept-audio", icon: "🎧", href: "products.html?category=audio", translations: sameTranslations({ label: "Audio" }) },
      { id: "dept-computers", icon: "🖥️", href: "computers.html", translations: sameTranslations({ label: "Computers" }) },
      { id: "dept-deals", icon: "🏷️", href: "deals.html", translations: sameTranslations({ label: "Deals" }) }
    ],
    featuredBlocks: [
      {
        id: "featured-trending",
        position: 1,
        href: "deals.html",
        productIds: [],
        translations: sameTranslations({
          title: "Trending ElectroMart Picks",
          subtitle: "Curated flagships with transparent INR pricing."
        })
      }
    ],
    footer: {
      notice: {
        id: "footer-notice",
        translations: sameTranslations({
          text: "ElectroMart - genuine electronics, GST invoices and Pan-India support."
        })
      },
      columns: [
        {
          id: "footer-shop",
          translations: sameTranslations({ title: "Shop" }),
          links: [
            { id: "footer-link-deals", href: "deals.html", translations: sameTranslations({ label: "Deals" }) },
            { id: "footer-link-business", href: "business.html", translations: sameTranslations({ label: "ElectroMart for Business" }) }
          ]
        },
        {
          id: "footer-support",
          translations: sameTranslations({ title: "Support" }),
          links: [
            { id: "footer-link-faq", href: "faq.html", translations: sameTranslations({ label: "Help" }) },
            { id: "footer-link-shipping", href: "shipping-policy.html", translations: sameTranslations({ label: "Shipping Policy" }) }
          ]
        }
      ]
    }
  };
}

function normalizeTranslationFields(rawFields, fieldNames, fallbackFields = {}) {
  const result = {};
  const source = rawFields && typeof rawFields === "object" && !Array.isArray(rawFields) ? rawFields : {};
  fieldNames.forEach((field) => {
    const rawValue = source[field];
    const value = normalizeText(rawValue, field === "subtitle" || field === "text" ? 600 : 180);
    result[field] = value || normalizeText(fallbackFields[field], 600);
  });
  return result;
}

function normalizeTranslations(raw, fields, fallbackTranslations, fallbackShadow) {
  const primaryField = fields[0];
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  let stringInput = "";
  if (typeof raw === "string") stringInput = raw;
  const result = {};
  SUPPORTED_LANGUAGES.forEach((lang) => {
    const fallback = (fallbackTranslations && fallbackTranslations[lang])
      || (fallbackShadow && fallbackShadow[lang])
      || {};
    let rawLang = source[lang] !== undefined ? source[lang] : undefined;
    if (rawLang === undefined && source.translations && typeof source.translations === "object") {
      rawLang = source.translations[lang];
    }
    let fieldsSource = {};
    if (typeof rawLang === "string") {
      fieldsSource = { [primaryField]: rawLang };
    } else if (rawLang && typeof rawLang === "object" && !Array.isArray(rawLang)) {
      fieldsSource = rawLang;
    } else if (stringInput && lang === "en") {
      fieldsSource = { [primaryField]: stringInput };
    }
    const normalized = normalizeTranslationFields(fieldsSource, fields, fallback);
    const hasAnyValue = fields.some((field) => normalized[field]);
    result[lang] = hasAnyValue ? normalized : normalizeTranslationFields({}, fields, fallback);
  });
  return result;
}

function normalizeProductIds(value) {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(
    value.map((item) => normalizeText(item, 120)).filter(Boolean)
  )).slice(0, 60);
}

function normalizeNode(rawNode, baseNode, kind, index) {
  const source = rawNode && typeof rawNode === "object" && !Array.isArray(rawNode) ? rawNode : {};
  const base = baseNode && typeof baseNode === "object" ? baseNode : {};
  const fallbackId = base.id || `${kind}-${index + 1}`;
  const node = {
    id: sanitizeId(source.id !== undefined ? source.id : base.id, fallbackId),
    enabled: source.enabled !== undefined ? Boolean(source.enabled) : (base.enabled !== undefined ? Boolean(base.enabled) : true),
    href: sanitizeHref(source.href !== undefined ? source.href : base.href, "#")
  };
  if (kind === "hero") {
    node.image = sanitizeImageUrl(source.image !== undefined ? source.image : base.image);
    node.translations = normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["title", "subtitle", "cta"],
      base.translations
    );
  } else if (kind === "announcement") {
    node.translations = normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["text"],
      base.translations
    );
  } else if (kind === "department") {
    node.icon = normalizeText(source.icon !== undefined ? source.icon : base.icon, 12) || "🛍️";
    node.translations = normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["label"],
      base.translations
    );
  } else if (kind === "featured") {
    const position = Number(source.position !== undefined ? source.position : base.position);
    node.position = Number.isFinite(position) && position > 0 ? Math.floor(position) : index + 1;
    node.productIds = normalizeProductIds(source.productIds !== undefined ? source.productIds : base.productIds);
    node.translations = normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["title", "subtitle"],
      base.translations
    );
  }
  return node;
}

function normalizeSection(patchItems, baseItems, kind, maxItems) {
  const targetList = Array.isArray(patchItems) ? patchItems : (Array.isArray(baseItems) ? baseItems : []);
  const baseMap = new Map((Array.isArray(baseItems) ? baseItems : []).map((item) => [item && item.id, item]));
  const seen = new Set();
  const result = [];
  targetList.slice(0, maxItems).forEach((rawNode, index) => {
    const candidateId = rawNode && typeof rawNode === "object" ? rawNode.id : undefined;
    const baseNode = candidateId !== undefined ? baseMap.get(candidateId) : null;
    const normalized = normalizeNode(rawNode, baseNode, kind, index);
    if (seen.has(normalized.id)) {
      normalized.id = `${normalized.id}-${index + 1}`.slice(0, 60);
    }
    seen.add(normalized.id);
    result.push(normalized);
  });
  return result;
}

function normalizeFooterLink(rawLink, baseLink, index) {
  const source = rawLink && typeof rawLink === "object" ? rawLink : {};
  const base = baseLink && typeof baseLink === "object" ? baseLink : {};
  return {
    id: sanitizeId(source.id !== undefined ? source.id : base.id, `footer-link-${index + 1}`),
    href: sanitizeHref(source.href !== undefined ? source.href : base.href, "#"),
    translations: normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["label"],
      base.translations
    )
  };
}

function normalizeFooterColumn(rawColumn, baseColumn, index) {
  const source = rawColumn && typeof rawColumn === "object" ? rawColumn : {};
  const base = baseColumn && typeof baseColumn === "object" ? baseColumn : {};
  const baseLinks = Array.isArray(base.links) ? base.links : [];
  const baseLinkMap = new Map(baseLinks.map((link) => [link && link.id, link]));
  const rawLinks = Array.isArray(source.links) ? source.links : baseLinks;
  const seen = new Set();
  const links = rawLinks.slice(0, MAX_FOOTER_LINKS).map((rawLink, linkIndex) => {
    const id = rawLink && typeof rawLink === "object" ? rawLink.id : undefined;
    const normalized = normalizeFooterLink(rawLink, id ? baseLinkMap.get(id) : null, linkIndex);
    if (seen.has(normalized.id)) normalized.id = `${normalized.id}-${linkIndex + 1}`.slice(0, 60);
    seen.add(normalized.id);
    return normalized;
  });
  return {
    id: sanitizeId(source.id !== undefined ? source.id : base.id, `footer-column-${index + 1}`),
    translations: normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["title"],
      base.translations
    ),
    links
  };
}

function normalizeFooter(patchFooter, baseFooter) {
  const source = patchFooter && typeof patchFooter === "object" && !Array.isArray(patchFooter) ? patchFooter : null;
  const base = baseFooter && typeof baseFooter === "object" ? baseFooter : {};
  const baseColumns = Array.isArray(base.columns) ? base.columns : [];
  const baseColumnMap = new Map(baseColumns.map((column) => [column && column.id, column]));
  const rawColumns = source && Array.isArray(source.columns) ? source.columns : (
    source && source.columns === undefined ? baseColumns : baseColumns
  );
  const seen = new Set();
  const columns = rawColumns.slice(0, MAX_FOOTER_COLUMNS).map((rawColumn, index) => {
    const id = rawColumn && typeof rawColumn === "object" ? rawColumn.id : undefined;
    const normalized = normalizeFooterColumn(rawColumn, id ? baseColumnMap.get(id) : null, index);
    if (seen.has(normalized.id)) normalized.id = `${normalized.id}-${index + 1}`.slice(0, 60);
    seen.add(normalized.id);
    return normalized;
  });
  const baseNotice = base.notice && typeof base.notice === "object" ? base.notice : {};
  const rawNotice = source && source.notice !== undefined
    ? source.notice
    : (baseNotice.id ? baseNotice : {});
  const noticeSource = rawNotice && typeof rawNotice === "object" ? rawNotice : {};
  const notice = {
    id: sanitizeId(noticeSource.id !== undefined ? noticeSource.id : baseNotice.id, "footer-notice"),
    translations: normalizeTranslations(
      noticeSource.translations !== undefined ? noticeSource.translations : noticeSource,
      ["text"],
      baseNotice.translations
    )
  };
  return { notice, columns };
}

function normalizeCmsContent(input = {}, base = defaultCmsContent()) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const fallback = base && typeof base === "object" ? base : defaultCmsContent();
  const defaults = defaultCmsContent();
  const rawPreset = sanitizeId(source.preset !== undefined ? source.preset : (fallback.preset || "default_evergreen"), "default_evergreen");
  const knownPreset = SEASONAL_CMS_PRESETS.some((item) => item.id === rawPreset) ? rawPreset : "default_evergreen";
  return {
    preset: knownPreset,
    heroBanners: normalizeSection(
      source.heroBanners !== undefined ? source.heroBanners : fallback.heroBanners,
      fallback.heroBanners || defaults.heroBanners,
      "hero",
      MAX_HERO_BANNERS
    ),
    announcements: normalizeSection(
      source.announcements !== undefined ? source.announcements : fallback.announcements,
      fallback.announcements || defaults.announcements,
      "announcement",
      MAX_ANNOUNCEMENTS
    ),
    departments: normalizeSection(
      source.departments !== undefined ? source.departments : fallback.departments,
      fallback.departments || defaults.departments,
      "department",
      MAX_DEPARTMENTS
    ),
    featuredBlocks: normalizeSection(
      source.featuredBlocks !== undefined ? source.featuredBlocks : fallback.featuredBlocks,
      fallback.featuredBlocks || defaults.featuredBlocks,
      "featured",
      MAX_FEATURED_BLOCKS
    ),
    footer: normalizeFooter(
      source.footer !== undefined ? source.footer : fallback.footer,
      fallback.footer || defaults.footer
    )
  };
}

function ensureCmsState(db) {
  if (!db || typeof db !== "object") {
    return { draft: null, published: null, history: [] };
  }
  if (!db.storefrontCms || typeof db.storefrontCms !== "object" || Array.isArray(db.storefrontCms)) {
    db.storefrontCms = { draft: null, published: null, history: [] };
  }
  if (!Array.isArray(db.storefrontCms.history)) db.storefrontCms.history = [];
  if (db.storefrontCms.draft && typeof db.storefrontCms.draft !== "object") db.storefrontCms.draft = null;
  if (db.storefrontCms.published && typeof db.storefrontCms.published !== "object") db.storefrontCms.published = null;
  return db.storefrontCms;
}

function actorSnapshot(actor) {
  const source = actor && typeof actor === "object" ? actor : {};
  return {
    actorId: normalizeText(source.id, 120),
    actorName: normalizeText(source.name, 120),
    actorEmail: normalizeText(source.email, 160)
  };
}

function pushHistory(state, entry) {
  state.history.unshift(entry);
  if (state.history.length > MAX_HISTORY_ENTRIES) {
    state.history = state.history.slice(0, MAX_HISTORY_ENTRIES);
  }
}

function draftSummary(state) {
  if (!state.draft) {
    return {
      version: 0,
      content: defaultCmsContent(),
      updatedAt: null,
      updatedBy: "",
      updatedByName: ""
    };
  }
  return {
    version: Number(state.draft.version) || 0,
    content: clone(state.draft.content),
    updatedAt: state.draft.updatedAt || null,
    updatedBy: state.draft.updatedBy || "",
    updatedByName: state.draft.updatedByName || ""
  };
}

function publishedSummary(state) {
  if (!state.published) {
    return {
      version: 0,
      publishedAt: null,
      publishedBy: "",
      publishedByName: "",
      content: defaultCmsContent()
    };
  }
  return {
    version: Number(state.published.version) || 0,
    publishedAt: state.published.publishedAt || null,
    publishedBy: state.published.publishedBy || "",
    publishedByName: state.published.publishedByName || "",
    content: clone(state.published.content)
  };
}

function getCmsDraftView(db) {
  const state = ensureCmsState(db);
  const draft = draftSummary(state);
  const published = publishedSummary(state);
  return {
    ok: true,
    draft,
    published: {
      version: published.version,
      publishedAt: published.publishedAt,
      publishedBy: published.publishedBy,
      publishedByName: published.publishedByName
    },
    hasUnpublishedChanges: published.version === 0
      ? state.draft !== null
      : Boolean(state.draft && JSON.stringify(state.draft.content) !== JSON.stringify(state.published.content)),
    content: draft.content
  };
}

function saveCmsDraft(db, patch = {}, actor, options = {}) {
  const source = patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {};
  const state = ensureCmsState(db);
  const baseContent = state.draft && state.draft.content
    ? state.draft.content
    : (state.published && state.published.content ? state.published.content : defaultCmsContent());
  const patchContent = source.content && typeof source.content === "object" && !Array.isArray(source.content)
    ? source.content
    : source;
  const normalized = normalizeCmsContent(patchContent, baseContent);
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const iso = new Date(now).toISOString();
  const actorInfo = actorSnapshot(actor);
  const nextVersion = (state.draft && Number(state.draft.version) || 0) + 1;
  state.draft = {
    version: nextVersion,
    content: normalized,
    updatedAt: iso,
    ...actorInfo
  };
  pushHistory(state, {
    id: `CMS-H-${randomBytes(5).toString("hex").toUpperCase()}`,
    action: "draft_saved",
    actionLabel: "CMS draft saved",
    version: nextVersion,
    publishedVersion: state.published ? Number(state.published.version) || 0 : 0,
    at: iso,
    note: normalizeText(source.changeNote || source.note, 300),
    ...actorInfo
  });
  return { ok: true, status: 200, ...getCmsDraftView(db) };
}

function publishCmsDraft(db, actor, options = {}) {
  const state = ensureCmsState(db);
  const source = options && typeof options === "object" ? options : {};
  const content = state.draft && state.draft.content
    ? clone(state.draft.content)
    : (state.published && state.published.content ? clone(state.published.content) : defaultCmsContent());
  const now = Number.isFinite(Number(source.now)) ? Number(source.now) : Date.now();
  const iso = new Date(now).toISOString();
  const actorInfo = actorSnapshot(actor);
  const nextVersion = (state.published && Number(state.published.version) || 0) + 1;
  state.published = {
    version: nextVersion,
    content: clone(content),
    publishedAt: iso,
    publishedBy: actorInfo.actorId,
    publishedByName: actorInfo.actorName,
    publishedByEmail: actorInfo.actorEmail
  };
  state.draft = {
    version: state.draft && Number(state.draft.version) ? Number(state.draft.version) : nextVersion,
    content: clone(content),
    updatedAt: iso,
    actorId: actorInfo.actorId,
    actorName: actorInfo.actorName,
    actorEmail: actorInfo.actorEmail
  };
  pushHistory(state, {
    id: `CMS-H-${randomBytes(5).toString("hex").toUpperCase()}`,
    action: "published",
    actionLabel: "CMS content published",
    version: nextVersion,
    publishedVersion: nextVersion,
    targetVersion: nextVersion,
    at: iso,
    note: normalizeText(source.note, 300),
    snapshot: clone(content),
    ...actorInfo
  });
  return { ok: true, status: 200, ...getCmsDraftView(db) };
}

function rollbackCms(db, targetVersion, actor, options = {}) {
  const state = ensureCmsState(db);
  const requested = Number(targetVersion);
  if (!Number.isInteger(requested) || requested < 1) {
    return { ok: false, status: 400, code: "INVALID_CMS_VERSION", message: "A valid published version is required for rollback." };
  }
  const entry = state.history.find((item) => item
    && item.action === "published"
    && Number(item.version) === requested
    && item.snapshot);
  if (!entry) {
    return { ok: false, status: 404, code: "CMS_VERSION_NOT_FOUND", message: `Published version ${requested} was not found in history.` };
  }
  const source = options && typeof options === "object" ? options : {};
  const now = Number.isFinite(Number(source.now)) ? Number(source.now) : Date.now();
  const iso = new Date(now).toISOString();
  const actorInfo = actorSnapshot(actor);
  const content = normalizeCmsContent(entry.snapshot, defaultCmsContent());
  const nextVersion = (state.published && Number(state.published.version) || 0) + 1;
  state.published = {
    version: nextVersion,
    content: clone(content),
    publishedAt: iso,
    publishedBy: actorInfo.actorId,
    publishedByName: actorInfo.actorName,
    publishedByEmail: actorInfo.actorEmail,
    rolledBackFrom: requested
  };
  state.draft = {
    version: (state.draft && Number(state.draft.version) || 0) + 1,
    content: clone(content),
    updatedAt: iso,
    ...actorInfo
  };
  pushHistory(state, {
    id: `CMS-H-${randomBytes(5).toString("hex").toUpperCase()}`,
    action: "rolled_back",
    actionLabel: "CMS content rolled back",
    version: nextVersion,
    publishedVersion: nextVersion,
    targetVersion: requested,
    at: iso,
    note: normalizeText(source.note, 300),
    snapshot: clone(content),
    ...actorInfo
  });
  return { ok: true, status: 200, rolledBackTo: requested, ...getCmsDraftView(db) };
}

function listCmsHistory(db, options = {}) {
  const state = ensureCmsState(db);
  const limit = Math.max(1, Math.min(MAX_HISTORY_ENTRIES, Number(options.limit) || 50));
  return {
    ok: true,
    count: Math.min(state.history.length, limit),
    totalCount: state.history.length,
    entries: state.history.slice(0, limit).map((entry) => clone(entry))
  };
}

function getSeasonalPresetMeta(presetId, language) {
  const lang = normalizeLanguage(language);
  const preset = SEASONAL_CMS_PRESETS.find((item) => item.id === presetId) || SEASONAL_CMS_PRESETS[0];
  const localizedMeta = (preset.meta && (preset.meta[lang] || preset.meta.en)) || {};
  return {
    id: preset.id,
    season: preset.season,
    bannerTheme: preset.bannerTheme,
    accentHex: preset.accentHex,
    currency: "INR",
    language: lang,
    name: localizedMeta.name || preset.id,
    badge: localizedMeta.badge || "Pan-India ₹ INR",
    tagline: localizedMeta.tagline || ""
  };
}

function getSeasonalPreset(presetId, options = {}) {
  const key = sanitizeId(presetId, "");
  const found = SEASONAL_CMS_PRESETS.find((item) => item.id === key);
  if (!found) return null;
  const lang = normalizeLanguage(options.language);
  const baseDefaults = defaultCmsContent();
  const sampleContent = found.id === "default_evergreen"
    ? baseDefaults
    : normalizeCmsContent({
        preset: found.id,
        heroBanners: found.heroBanners,
        announcements: found.announcements
      }, baseDefaults);
  return {
    ...getSeasonalPresetMeta(found.id, lang),
    meta: clone(found.meta),
    previewHero: sampleContent.heroBanners[0]
      ? (sampleContent.heroBanners[0].translations[lang] || sampleContent.heroBanners[0].translations.en)
      : null,
    previewAnnouncement: sampleContent.announcements[0]
      ? (sampleContent.announcements[0].translations[lang] || sampleContent.announcements[0].translations.en)
      : null,
    content: sampleContent
  };
}

function listSeasonalPresets(options = {}) {
  const lang = normalizeLanguage(options.language);
  return {
    ok: true,
    currency: "INR",
    language: lang,
    count: SEASONAL_CMS_PRESETS.length,
    presets: SEASONAL_CMS_PRESETS.map((preset) => {
      const detail = getSeasonalPreset(preset.id, { language: lang });
      return {
        id: detail.id,
        season: detail.season,
        bannerTheme: detail.bannerTheme,
        accentHex: detail.accentHex,
        currency: "INR",
        language: lang,
        name: detail.name,
        badge: detail.badge,
        tagline: detail.tagline,
        previewHero: detail.previewHero,
        previewAnnouncement: detail.previewAnnouncement
      };
    })
  };
}

function applySeasonalPresetToDraft(db, presetId, actor, options = {}) {
  const key = sanitizeId(presetId, "");
  const preset = SEASONAL_CMS_PRESETS.find((item) => item.id === key);
  if (!preset) {
    return {
      ok: false,
      status: 404,
      code: "CMS_PRESET_NOT_FOUND",
      message: `Unknown seasonal CMS preset "${normalizeText(presetId, 80)}".`
    };
  }
  const state = ensureCmsState(db);
  const currentBase = state.draft && state.draft.content
    ? state.draft.content
    : (state.published && state.published.content ? state.published.content : defaultCmsContent());
  const patch = preset.id === "default_evergreen"
    ? { ...defaultCmsContent(), preset: "default_evergreen" }
    : {
        preset: preset.id,
        heroBanners: preset.heroBanners,
        announcements: preset.announcements
      };
  const nextContent = normalizeCmsContent(patch, currentBase);
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const iso = new Date(now).toISOString();
  const actorInfo = actorSnapshot(actor);
  const nextVersion = (state.draft && Number(state.draft.version) || 0) + 1;
  state.draft = {
    version: nextVersion,
    content: nextContent,
    updatedAt: iso,
    ...actorInfo
  };
  pushHistory(state, {
    id: `CMS-H-${randomBytes(5).toString("hex").toUpperCase()}`,
    action: "preset_applied",
    actionLabel: "Seasonal CMS preset applied",
    presetId: preset.id,
    version: nextVersion,
    publishedVersion: state.published ? Number(state.published.version) || 0 : 0,
    at: iso,
    note: normalizeText(options.note || `Applied ${preset.id} seasonal preset to draft.`, 300),
    ...actorInfo
  });
  return {
    ok: true,
    status: 200,
    presetId: preset.id,
    activePreset: getSeasonalPresetMeta(preset.id, options.language),
    ...getCmsDraftView(db)
  };
}

function publicCmsView(db, options = {}) {
  const state = ensureCmsState(db);
  const published = publishedSummary(state);
  const lang = normalizeLanguage(options.language);
  const presetId = (published.content && published.content.preset) || "default_evergreen";
  return {
    ok: true,
    published: Boolean(state.published),
    version: published.version,
    publishedAt: published.publishedAt,
    currency: "INR",
    language: lang,
    preset: getSeasonalPresetMeta(presetId, lang),
    presetsCatalogUrl: "/api/cms/presets",
    content: published.content
  };
}

module.exports = {
  MAX_ANNOUNCEMENTS,
  MAX_DEPARTMENTS,
  MAX_FEATURED_BLOCKS,
  MAX_FOOTER_COLUMNS,
  MAX_FOOTER_LINKS,
  MAX_HERO_BANNERS,
  MAX_HISTORY_ENTRIES,
  SEASONAL_CMS_PRESETS,
  SUPPORTED_LANGUAGES,
  applySeasonalPresetToDraft,
  defaultCmsContent,
  ensureCmsState,
  getCmsDraftView,
  getSeasonalPreset,
  getSeasonalPresetMeta,
  listCmsHistory,
  listSeasonalPresets,
  normalizeCmsContent,
  normalizeLanguage,
  publicCmsView,
  publishCmsDraft,
  rollbackCms,
  saveCmsDraft,
  sanitizeHref
};
