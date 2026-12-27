/* ==========================================================================
   ElectroMart - Phase 122 seller ops & RTO status label templates
   --------------------------------------------------------------------------
   Server-side admin status labels for courier performance and COD/prepaid
   RTO risk across all 11 supported Indian languages. All copy is branded
   exclusively as ElectroMart and amounts remain Pan-India INR.
   ========================================================================== */
"use strict";

const SUPPORTED_SELLER_OPS_LANGUAGES = Object.freeze([
  "en",
  "hi",
  "ta",
  "te",
  "kn",
  "ml",
  "bn",
  "mr",
  "ur",
  "pa",
  "gu"
]);

const RTO_RISK_LABELS = Object.freeze({
  en: {
    low: "Low RTO risk",
    medium: "Medium RTO risk",
    high: "High RTO risk",
    cod: "Cash on Delivery",
    prepaid: "Prepaid",
    cod_verify: "COD verification required",
    prepaid_safe: "Prepaid - standard dispatch",
    standard_dispatch: "Standard dispatch approved",
    manual_review: "Manual review required",
    blocked_cod: "COD blocked - prepaid only",
    courier_reliable: "Courier performing well",
    courier_watch: "Courier needs monitoring",
    courier_poor: "Courier underperforming"
  },
  hi: {
    low: "कम RTO जोखिम",
    medium: "मध्यम RTO जोखिम",
    high: "उच्च RTO जोखिम",
    cod: "कैश ऑन डिलीवरी",
    prepaid: "प्रीपेड",
    cod_verify: "COD सत्यापन आवश्यक",
    prepaid_safe: "प्रीपेड - मानक डिस्पैच",
    standard_dispatch: "मानक डिस्पैच स्वीकृत",
    manual_review: "मैन्युअल समीक्षा आवश्यक",
    blocked_cod: "COD ब्लॉक - केवल प्रीपेड",
    courier_reliable: "कूरियर अच्छा प्रदर्शन कर रहा है",
    courier_watch: "कूरियर की निगरानी आवश्यक",
    courier_poor: "कूरियर खराब प्रदर्शन कर रहा है"
  },
  ta: {
    low: "குறைந்த RTO ஆபத்து",
    medium: "நடுத்தர RTO ஆபத்து",
    high: "அதிக RTO ஆபத்து",
    cod: "டெலிவரியில் பணம்",
    prepaid: "முன்பணம்",
    cod_verify: "COD சரிபார்ப்பு தேவை",
    prepaid_safe: "முன்பணம் - நிலையான அனுப்புதல்",
    standard_dispatch: "நிலையான அனுப்புதல் அனுமதிக்கப்பட்டது",
    manual_review: "கைமுறை மதிப்பாய்வு தேவை",
    blocked_cod: "COD தடுக்கப்பட்டது - முன்பணம் மட்டும்",
    courier_reliable: "கூரியர் நல்ல செயல்திறன்",
    courier_watch: "கூரியர் கண்காணிப்பு தேவை",
    courier_poor: "கூரியர் குறைந்த செயல்திறன்"
  },
  te: {
    low: "తక్కువ RTO ప్రమాదం",
    medium: "మధ్యస్థ RTO ప్రమాదం",
    high: "అధిక RTO ప్రమాదం",
    cod: "క్యాష్ ఆన్ డెలివరీ",
    prepaid: "ప్రీపెయిడ్",
    cod_verify: "COD ధృవీకరణ అవసరం",
    prepaid_safe: "ప్రీపెయిడ్ - ప్రామాణిక పంపిణీ",
    standard_dispatch: "ప్రామాణిక పంపిణీ ఆమోదించబడింది",
    manual_review: "మాన్యువల్ సమీక్ష అవసరం",
    blocked_cod: "COD నిషేధించబడింది - ప్రీపెయిడ్ మాత్రమే",
    courier_reliable: "కూరియర్ బాగా పనిచేస్తోంది",
    courier_watch: "కూరియర్ పర్యవేక్షణ అవసరం",
    courier_poor: "కూరియర్ బలహీనంగా పనిచేస్తోంది"
  },
  kn: {
    low: "ಕಡಿಮೆ RTO ಅಪಾಯ",
    medium: "ಮಧ್ಯಮ RTO ಅಪಾಯ",
    high: "ಹೆಚ್ಚಿನ RTO ಅಪಾಯ",
    cod: "ಕ್ಯಾಶ್ ಆನ್ ಡೆಲಿವರಿ",
    prepaid: "ಪ್ರಿಪೇಯ್ಡ್",
    cod_verify: "COD ಪರಿಶೀಲನೆ ಅಗತ್ಯವಿದೆ",
    prepaid_safe: "ಪ್ರಿಪೇಯ್ಡ್ - ಪ್ರಮಾಣಿತ ರವಾನೆ",
    standard_dispatch: "ಪ್ರಮಾಣಿತ ರವಾನೆ ಅನುಮೋದಿಸಲಾಗಿದೆ",
    manual_review: "ಕೈಪಿಡಿ ಪರಿಶೀಲನೆ ಅಗತ್ಯವಿದೆ",
    blocked_cod: "COD ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ - ಪ್ರಿಪೇಯ್ಡ್ ಮಾತ್ರ",
    courier_reliable: "ಕೂರಿಯರ್ ಉತ್ತಮವಾಗಿ ಕಾರ್ಯನಿರ್ವಹಿಸುತ್ತಿದೆ",
    courier_watch: "ಕೂರಿಯರ್ ಮೇಲ್ವಿಚಾರಣೆ ಅಗತ್ಯವಿದೆ",
    courier_poor: "ಕೂರಿಯರ್ ಕಳಪೆಯಾಗಿ ಕಾರ್ಯನಿರ್ವಹಿಸುತ್ತಿದೆ"
  },
  ml: {
    low: "കുറഞ്ഞ RTO അപകടം",
    medium: "ഇടത്തരം RTO അപകടം",
    high: "ഉയർന്ന RTO അപകടം",
    cod: "ഡെലിവറിയിൽ പണം",
    prepaid: "പ്രീപെയ്ഡ്",
    cod_verify: "COD പരിശോധന ആവശ്യമാണ്",
    prepaid_safe: "പ്രീപെയ്ഡ് - സാധാരണ അയയ്ക്കൽ",
    standard_dispatch: "സാധാരണ അയയ്ക്കൽ അംഗീകരിച്ചു",
    manual_review: "കൈകൊണ്ടുള്ള പരിശോധന ആവശ്യമാണ്",
    blocked_cod: "COD തടഞ്ഞു - പ്രീപെയ്ഡ് മാത്രം",
    courier_reliable: "കൊറിയർ നന്നായി പ്രവർത്തിക്കുന്നു",
    courier_watch: "കൊറിയർ നിരീക്ഷണം ആവശ്യമാണ്",
    courier_poor: "കൊറിയർ മോശമായി പ്രവർത്തിക്കുന്നു"
  },
  bn: {
    low: "কম RTO ঝুঁকি",
    medium: "মাঝারি RTO ঝুঁকি",
    high: "উচ্চ RTO ঝুঁকি",
    cod: "ক্যাশ অন ডেলিভারি",
    prepaid: "প্রিপেইড",
    cod_verify: "COD যাচাই প্রয়োজন",
    prepaid_safe: "প্রিপেইড - সাধারণ ডিসপ্যাচ",
    standard_dispatch: "সাধারণ ডিসপ্যাচ অনুমোদিত",
    manual_review: "ম্যানুয়াল পর্যালোচনা প্রয়োজন",
    blocked_cod: "COD ব্লক - শুধুমাত্র প্রিপেইড",
    courier_reliable: "কুরিয়ার ভালো পারফর্ম করছে",
    courier_watch: "কুরিয়ার মনিটরিং প্রয়োজন",
    courier_poor: "কুরিয়ার দুর্বল পারফর্ম করছে"
  },
  mr: {
    low: "कमी RTO धोका",
    medium: "मध्यम RTO धोका",
    high: "उच्च RTO धोका",
    cod: "कॅश ऑन डिलिव्हरी",
    prepaid: "प्रीपेड",
    cod_verify: "COD पडताळणी आवश्यक",
    prepaid_safe: "प्रीपेड - मानक डिस्पॅच",
    standard_dispatch: "मानक डिस्पॅच मंजूर",
    manual_review: "मॅन्युअल पुनरावलोकन आवश्यक",
    blocked_cod: "COD अवरोधित - फक्त प्रीपेड",
    courier_reliable: "कूरियर चांगली कामगिरी करत आहे",
    courier_watch: "कूरियरवर देखरेख आवश्यक",
    courier_poor: "कूरियर खराब कामगिरी करत आहे"
  },
  ur: {
    low: "کم RTO خطرہ",
    medium: "درمیانہ RTO خطرہ",
    high: "زیادہ RTO خطرہ",
    cod: "کیش آن ڈیلیوری",
    prepaid: "پری پیڈ",
    cod_verify: "COD تصدیق درکار",
    prepaid_safe: "پری پیڈ - معیاری ترسیل",
    standard_dispatch: "معیاری ترسیل منظور",
    manual_review: "دستی جائزہ درکار",
    blocked_cod: "COD مسدود - صرف پری پیڈ",
    courier_reliable: "کورئیر اچھی کارکردگی دکھا رہا ہے",
    courier_watch: "کورئیر کی نگرانی درکار",
    courier_poor: "کورئیر کمزور کارکردگی دکھا رہا ہے"
  },
  pa: {
    low: "ਘੱਟ RTO ਜੋਖਮ",
    medium: "ਦਰਮਿਆਨਾ RTO ਜੋਖਮ",
    high: "ਵੱਧ RTO ਜੋਖਮ",
    cod: "ਕੈਸ਼ ਆਨ ਡਿਲੀਵਰੀ",
    prepaid: "ਪ੍ਰੀਪੇਡ",
    cod_verify: "COD ਪੁਸ਼ਟੀ ਲੋੜੀਂਦੀ",
    prepaid_safe: "ਪ੍ਰੀਪੇਡ - ਮਿਆਰੀ ਡਿਸਪੈਚ",
    standard_dispatch: "ਮਿਆਰੀ ਡਿਸਪੈਚ ਮਨਜ਼ੂਰ",
    manual_review: "ਦਸਤੀ ਸਮੀਖਿਆ ਲੋੜੀਂਦੀ",
    blocked_cod: "COD ਬਲੌਕ - ਸਿਰਫ਼ ਪ੍ਰੀਪੇਡ",
    courier_reliable: "ਕੂਰੀਅਰ ਵਧੀਆ ਪ੍ਰਦਰਸ਼ਨ ਕਰ ਰਿਹਾ ਹੈ",
    courier_watch: "ਕੂਰੀਅਰ ਦੀ ਨਿਗਰਾਨੀ ਲੋੜੀਂਦੀ",
    courier_poor: "ਕੂਰੀਅਰ ਕਮਜ਼ੋਰ ਪ੍ਰਦਰਸ਼ਨ ਕਰ ਰਿਹਾ ਹੈ"
  },
  gu: {
    low: "ઓછું RTO જોખમ",
    medium: "મધ્યમ RTO જોખમ",
    high: "ઊંચું RTO જોખમ",
    cod: "કેશ ઓન ડિલિવરી",
    prepaid: "પ્રીપેઇડ",
    cod_verify: "COD ચકાસણી જરૂરી",
    prepaid_safe: "પ્રીપેઇડ - પ્રમાણભૂત ડિસ્પેચ",
    standard_dispatch: "પ્રમાણભૂત ડિસ્પેચ મંજૂર",
    manual_review: "મેન્યુઅલ સમીક્ષા જરૂરી",
    blocked_cod: "COD બ્લોક - ફક્ત પ્રીપેઇડ",
    courier_reliable: "કુરિયર સારું પ્રદર્શન કરી રહ્યું છે",
    courier_watch: "કુરિયરની દેખરેખ જરૂરી",
    courier_poor: "કુરિયર નબળું પ્રદર્શન કરી રહ્યું છે"
  }
});

const RTO_LABEL_KEYS = Object.freeze(Object.keys(RTO_RISK_LABELS.en));

function normalizeSellerOpsLanguage(value) {
  const lang = String(value || "en").trim().toLowerCase();
  return SUPPORTED_SELLER_OPS_LANGUAGES.includes(lang) ? lang : "en";
}

function getRtoRiskLabels(language) {
  const lang = normalizeSellerOpsLanguage(language);
  return {
    language: lang,
    supportedLanguages: [...SUPPORTED_SELLER_OPS_LANGUAGES],
    labels: { ...RTO_RISK_LABELS[lang] }
  };
}

function getRtoRiskLabel(language, key, fallbackKey = "low") {
  const lang = normalizeSellerOpsLanguage(language);
  const pack = RTO_RISK_LABELS[lang] || RTO_RISK_LABELS.en;
  const value = pack[key];
  if (value) return value;
  if (pack && pack[fallbackKey]) return pack[fallbackKey];
  return RTO_RISK_LABELS.en[key] || RTO_RISK_LABELS.en[fallbackKey] || String(key || "");
}

function buildLocalizedRtoStatusLabels() {
  return SUPPORTED_SELLER_OPS_LANGUAGES.reduce((accumulator, language) => {
    accumulator[language] = {
      language,
      ...RTO_RISK_LABELS[language]
    };
    return accumulator;
  }, {});
}

module.exports = {
  SUPPORTED_SELLER_OPS_LANGUAGES,
  RTO_RISK_LABELS,
  RTO_LABEL_KEYS,
  normalizeSellerOpsLanguage,
  getRtoRiskLabels,
  getRtoRiskLabel,
  buildLocalizedRtoStatusLabels
};
