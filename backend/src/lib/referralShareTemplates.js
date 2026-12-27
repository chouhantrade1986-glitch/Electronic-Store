/* ==========================================================================
   ElectroMart - Phase 121 localized referral & affiliate share payloads
   --------------------------------------------------------------------------
   Share texts for all 11 supported Indian languages. Every payload uses pure
   ElectroMart branding and Pan-India INR (₹) reward formatting.
   ========================================================================== */
"use strict";

const { formatInr, roundInr } = require("./cartRecoveryTemplates");

const SUPPORTED_REFERRAL_LANGUAGES = Object.freeze([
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

const REFERRAL_SHARE_TEMPLATES = Object.freeze({
  en: {
    title: "Share your ElectroMart referral code",
    subject: "{name}, you can earn with my ElectroMart referral code",
    shareMessage: "Hi {name}, join ElectroMart with my referral code {code}. You get {refereeReward} in ElectroMart Coins and I receive {referrerReward} in my ElectroMart Pay Wallet after your first qualifying order. Start shopping: {link}",
    shortMessage: "Shop ElectroMart with code {code} and get {refereeReward} in Coins: {link}",
    rewardSummary: "Referral rewards: up to {referrerCap} in ElectroMart Pay Wallet for the referrer and up to {refereeCap} in ElectroMart Coins for the new shopper.",
    cta: "Shop on ElectroMart",
    terms: "Rewards are capped and credited after a qualifying order within {windowDays} days. Self-referrals, duplicate accounts and duplicate devices are not eligible."
  },
  hi: {
    title: "अपना ElectroMart रेफ़रल कोड साझा करें",
    subject: "{name}, मेरे ElectroMart रेफ़रल कोड से कमाई करें",
    shareMessage: "नमस्ते {name}, मेरे रेफ़रल कोड {code} के साथ ElectroMart पर जुड़ें। पहले योग्य ऑर्डर पर आपको ElectroMart Coins में {refereeReward} मिलेंगे और मुझे अपने ElectroMart Pay Wallet में {referrerReward} मिलेंगे। खरीदारी शुरू करें: {link}",
    shortMessage: "ElectroMart पर कोड {code} से खरीदारी करें और ElectroMart Coins में {refereeReward} पाएं: {link}",
    rewardSummary: "रेफ़रल इनाम: रेफ़र करने वाले को ElectroMart Pay Wallet में {referrerCap} तक और नए ग्राहक को ElectroMart Coins में {refereeCap} तक।",
    cta: "ElectroMart पर खरीदें",
    terms: "इनाम सीमित हैं और {windowDays} दिनों के भीतर योग्य ऑर्डर के बाद जमा होते हैं। स्वयं को रेफ़र करना, डुप्लिकेट खाते और डुप्लिकेट डिवाइस पात्र नहीं हैं।"
  },
  ta: {
    title: "உங்கள் ElectroMart ரெஃபரல் குறியீட்டைப் பகிருங்கள்",
    subject: "{name}, என் ElectroMart ரெஃபரல் குறியீட்டுடன் சம்பாதிக்கலாம்",
    shareMessage: "வணக்கம் {name}, என் ரெஃபரல் குறியீடு {code} உடன் ElectroMart இல் இணையுங்கள். முதல் தகுதியான ஆர்டருக்குப் பிறகு உங்களுக்கு ElectroMart Coins இல் {refereeReward} கிடைக்கும், எனக்கு என் ElectroMart Pay Wallet இல் {referrerReward} கிடைக்கும். வாங்கத் தொடங்குங்கள்: {link}",
    shortMessage: "ElectroMart இல் குறியீடு {code} உடன் வாங்கி ElectroMart Coins இல் {refereeReward} பெறுங்கள்: {link}",
    rewardSummary: "ரெஃபரல் பரிசுகள்: பரிந்துரைப்பவருக்கு ElectroMart Pay Wallet இல் {referrerCap} வரை, புதிய வாடிக்கையாளருக்கு ElectroMart Coins இல் {refereeCap} வரை.",
    cta: "ElectroMart இல் வாங்குங்கள்",
    terms: "{windowDays} நாட்களுக்குள் தகுதியான ஆர்டருக்குப் பிறகு பரிசுகள் வரம்புடன் வழங்கப்படும். சுய பரிந்துரை, நகல் கணக்குகள் மற்றும் நகல் சாதனங்கள் தகுதியில்லை."
  },
  te: {
    title: "మీ ElectroMart రెఫరల్ కోడ్‌ను పంచుకోండి",
    subject: "{name}, నా ElectroMart రెఫరల్ కోడ్‌తో సంపాదించండి",
    shareMessage: "నమస్కారం {name}, నా రెఫరల్ కోడ్ {code} తో ElectroMart లో చేరండి. మొదటి అర్హత ఆర్డర్ తర్వాత మీకు ElectroMart Coins లో {refereeReward} మరియు నాకు నా ElectroMart Pay Wallet లో {referrerReward} లభిస్తాయి. షాపింగ్ ప్రారంభించండి: {link}",
    shortMessage: "ElectroMart లో కోడ్ {code} తో షాపింగ్ చేసి ElectroMart Coins లో {refereeReward} పొందండి: {link}",
    rewardSummary: "రెఫరల్ రివార్డులు: రెఫర్ చేసిన వారికి ElectroMart Pay Wallet లో {referrerCap} వరకు, కొత్త కస్టమర్‌కు ElectroMart Coins లో {refereeCap} వరకు.",
    cta: "ElectroMart లో షాపింగ్ చేయండి",
    terms: "{windowDays} రోజుల్లో అర్హత ఆర్డర్ తర్వాత రివార్డులు పరిమితితో జమ అవుతాయి. స్వీయ రెఫరల్, నకిలీ ఖాతాలు మరియు నకిలీ పరికరాలు అర్హత కలిగినవి కావు."
  },
  kn: {
    title: "ನಿಮ್ಮ ElectroMart ರೆಫರಲ್ ಕೋಡ್ ಹಂಚಿಕೊಳ್ಳಿ",
    subject: "{name}, ನನ್ನ ElectroMart ರೆಫರಲ್ ಕೋಡ್‌ನೊಂದಿಗೆ ಗಳಿಸಿ",
    shareMessage: "ನಮಸ್ಕಾರ {name}, ನನ್ನ ರೆಫರಲ್ ಕೋಡ್ {code} ಜೊತೆ ElectroMart ಗೆ ಸೇರಿ. ಮೊದಲ ಅರ್ಹ ಆರ್ಡರ್ ನಂತರ ನಿಮಗೆ ElectroMart Coins ನಲ್ಲಿ {refereeReward} ಮತ್ತು ನನಗೆ ನನ್ನ ElectroMart Pay Wallet ನಲ್ಲಿ {referrerReward} ಸಿಗುತ್ತದೆ. ಖರೀದಿ ಪ್ರಾರಂಭಿಸಿ: {link}",
    shortMessage: "ElectroMart ನಲ್ಲಿ ಕೋಡ್ {code} ಬಳಸಿ ಖರೀದಿಸಿ ಮತ್ತು ElectroMart Coins ನಲ್ಲಿ {refereeReward} ಪಡೆಯಿರಿ: {link}",
    rewardSummary: "ರೆಫರಲ್ ಬಹುಮಾನಗಳು: ರೆಫರ್ ಮಾಡಿದವರಿಗೆ ElectroMart Pay Wallet ನಲ್ಲಿ {referrerCap} ವರೆಗೆ ಮತ್ತು ಹೊಸ ಗ್ರಾಹಕರಿಗೆ ElectroMart Coins ನಲ್ಲಿ {refereeCap} ವರೆಗೆ.",
    cta: "ElectroMart ನಲ್ಲಿ ಖರೀದಿಸಿ",
    terms: "{windowDays} ದಿನಗಳ ಒಳಗೆ ಅರ್ಹ ಆರ್ಡರ್ ನಂತರ ಬಹುಮಾನಗಳು ಮಿತಿಯೊಂದಿಗೆ ಜಮೆಯಾಗುತ್ತವೆ. ಸ್ವಯಂ ರೆಫರಲ್, ನಕಲಿ ಖಾತೆಗಳು ಮತ್ತು ನಕಲಿ ಸಾಧನಗಳು ಅರ್ಹವಲ್ಲ."
  },
  ml: {
    title: "നിങ്ങളുടെ ElectroMart റെഫറൽ കോഡ് പങ്കിടുക",
    subject: "{name}, എന്റെ ElectroMart റെഫറൽ കോഡ് ഉപയോഗിച്ച് സമ്പാദിക്കൂ",
    shareMessage: "നമസ്കാരം {name}, എന്റെ റെഫറൽ കോഡ് {code} ഉപയോഗിച്ച് ElectroMart ൽ ചേരുക. ആദ്യ യോഗ്യമായ ഓർഡറിന് ശേഷം നിങ്ങൾക്ക് ElectroMart Coins ൽ {refereeReward} ഉം എനിക്ക് എന്റെ ElectroMart Pay Wallet ൽ {referrerReward} ഉം ലഭിക്കും. ഷോപ്പിംഗ് ആരംഭിക്കുക: {link}",
    shortMessage: "ElectroMart ൽ കോഡ് {code} ഉപയോഗിച്ച് ഷോപ്പ് ചെയ്ത് ElectroMart Coins ൽ {refereeReward} നേടുക: {link}",
    rewardSummary: "റെഫറൽ സമ്മാനങ്ങൾ: റെഫർ ചെയ്തയാൾക്ക് ElectroMart Pay Wallet ൽ {referrerCap} വരെയും പുതിയ ഉപഭോക്താവിന് ElectroMart Coins ൽ {refereeCap} വരെയും.",
    cta: "ElectroMart ൽ ഷോപ്പ് ചെയ്യുക",
    terms: "{windowDays} ദിവസത്തിനുള്ളിൽ യോഗ്യമായ ഓർഡറിന് ശേഷം സമ്മാനങ്ങൾ പരിധിയോടെ ക്രെഡിറ്റ് ചെയ്യും. സ്വയം റെഫറൽ, തനിപ്പകർപ്പ് അക്കൗണ്ടുകൾ, തനിപ്പകർപ്പ് ഉപകരണങ്ങൾ യോഗ്യമല്ല."
  },
  bn: {
    title: "আপনার ElectroMart রেফারেল কোড শেয়ার করুন",
    subject: "{name}, আমার ElectroMart রেফারেল কোড দিয়ে আয় করুন",
    shareMessage: "নমস্কার {name}, আমার রেফারেল কোড {code} দিয়ে ElectroMart-এ যোগ দিন। প্রথম যোগ্য অর্ডারের পর আপনি ElectroMart Coins-এ {refereeReward} এবং আমি আমার ElectroMart Pay Wallet-এ {referrerReward} পাব। কেনাকাটা শুরু করুন: {link}",
    shortMessage: "ElectroMart-এ কোড {code} দিয়ে কিনুন এবং ElectroMart Coins-এ {refereeReward} পান: {link}",
    rewardSummary: "রেফারেল পুরস্কার: রেফারকারী ElectroMart Pay Wallet-এ {referrerCap} পর্যন্ত এবং নতুন ক্রেতা ElectroMart Coins-এ {refereeCap} পর্যন্ত পাবেন।",
    cta: "ElectroMart-এ কিনুন",
    terms: "{windowDays} দিনের মধ্যে যোগ্য অর্ডারের পর সীমিত পুরস্কার যোগ হবে। নিজেকে রেফার, ডুপ্লিকেট অ্যাকাউন্ট ও ডুপ্লিকেট ডিভাইস যোগ্য নয়।"
  },
  mr: {
    title: "तुमचा ElectroMart रेफरल कोड शेअर करा",
    subject: "{name}, माझ्या ElectroMart रेफरल कोडने कमाई करा",
    shareMessage: "नमस्कार {name}, माझ्या रेफरल कोड {code} सह ElectroMart वर सामील व्हा. पहिल्या पात्र ऑर्डरनंतर तुम्हाला ElectroMart Coins मध्ये {refereeReward} आणि मला माझ्या ElectroMart Pay Wallet मध्ये {referrerReward} मिळतील. खरेदी सुरू करा: {link}",
    shortMessage: "ElectroMart वर कोड {code} वापरून खरेदी करा आणि ElectroMart Coins मध्ये {refereeReward} मिळवा: {link}",
    rewardSummary: "रेफरल बक्षिसे: रेफर करणाऱ्याला ElectroMart Pay Wallet मध्ये {referrerCap} पर्यंत आणि नव्या ग्राहकाला ElectroMart Coins मध्ये {refereeCap} पर्यंत.",
    cta: "ElectroMart वर खरेदी करा",
    terms: "बक्षिसे मर्यादित आहेत आणि {windowDays} दिवसांत पात्र ऑर्डरनंतर जमा होतात. स्वतःला रेफर करणे, डुप्लिकेट खाती आणि डुप्लिकेट डिव्हाइस पात्र नाहीत."
  },
  ur: {
    title: "اپنا ElectroMart ریفرل کوڈ شیئر کریں",
    subject: "{name}, میرے ElectroMart ریفرل کوڈ سے کمائیں",
    shareMessage: "السلام علیکم {name}, میرے ریفرل کوڈ {code} کے ساتھ ElectroMart میں شامل ہوں۔ پہلے اہل آرڈر کے بعد آپ کو ElectroMart Coins میں {refereeReward} اور مجھے اپنے ElectroMart Pay Wallet میں {referrerReward} ملیں گے۔ خریداری شروع کریں: {link}",
    shortMessage: "ElectroMart پر کوڈ {code} کے ساتھ خریدیں اور ElectroMart Coins میں {refereeReward} حاصل کریں: {link}",
    rewardSummary: "ریفرل انعامات: ریفر کرنے والے کو ElectroMart Pay Wallet میں {referrerCap} تک اور نئے گاہک کو ElectroMart Coins میں {refereeCap} تک۔",
    cta: "ElectroMart پر خریدیں",
    terms: "انعامات محدود ہیں اور {windowDays} دنوں میں اہل آرڈر کے بعد جمع ہوتے ہیں۔ خود کو ریفر کرنا، ڈپلیکیٹ اکاؤنٹس اور ڈپلیکیٹ ڈیوائسز اہل نہیں ہیں۔"
  },
  pa: {
    title: "ਆਪਣਾ ElectroMart ਰੈਫਰਲ ਕੋਡ ਸਾਂਝਾ ਕਰੋ",
    subject: "{name}, ਮੇਰੇ ElectroMart ਰੈਫਰਲ ਕੋਡ ਨਾਲ ਕਮਾਓ",
    shareMessage: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ {name}, ਮੇਰੇ ਰੈਫਰਲ ਕੋਡ {code} ਨਾਲ ElectroMart ਵਿੱਚ ਜੁੜੋ। ਪਹਿਲੀ ਯੋਗ ਆਰਡਰ ਤੋਂ ਬਾਅਦ ਤੁਹਾਨੂੰ ElectroMart Coins ਵਿੱਚ {refereeReward} ਅਤੇ ਮੈਨੂੰ ਮੇਰੇ ElectroMart Pay Wallet ਵਿੱਚ {referrerReward} ਮਿਲਣਗੇ। ਖਰੀਦਦਾਰੀ ਸ਼ੁਰੂ ਕਰੋ: {link}",
    shortMessage: "ElectroMart 'ਤੇ ਕੋਡ {code} ਨਾਲ ਖਰੀਦੋ ਅਤੇ ElectroMart Coins ਵਿੱਚ {refereeReward} ਪਾਓ: {link}",
    rewardSummary: "ਰੈਫਰਲ ਇਨਾਮ: ਰੈਫਰ ਕਰਨ ਵਾਲੇ ਨੂੰ ElectroMart Pay Wallet ਵਿੱਚ {referrerCap} ਤੱਕ ਅਤੇ ਨਵੇਂ ਗਾਹਕ ਨੂੰ ElectroMart Coins ਵਿੱਚ {refereeCap} ਤੱਕ।",
    cta: "ElectroMart 'ਤੇ ਖਰੀਦੋ",
    terms: "ਇਨਾਮ ਸੀਮਿਤ ਹਨ ਅਤੇ {windowDays} ਦਿਨਾਂ ਅੰਦਰ ਯੋਗ ਆਰਡਰ ਤੋਂ ਬਾਅਦ ਜਮ੍ਹਾ ਹੁੰਦੇ ਹਨ। ਆਪਣੇ ਆਪ ਨੂੰ ਰੈਫਰ ਕਰਨਾ, ਡੁਪਲੀਕੇਟ ਖਾਤੇ ਅਤੇ ਡੁਪਲੀਕੇਟ ਡਿਵਾਈਸ ਯੋਗ ਨਹੀਂ ਹਨ।"
  },
  gu: {
    title: "તમારો ElectroMart રેફરલ કોડ શેર કરો",
    subject: "{name}, મારા ElectroMart રેફરલ કોડથી કમાઓ",
    shareMessage: "નમસ્તે {name}, મારા રેફરલ કોડ {code} સાથે ElectroMart માં જોડાઓ. પહેલા પાત્ર ઓર્ડર પછી તમને ElectroMart Coins માં {refereeReward} અને મને મારા ElectroMart Pay Wallet માં {referrerReward} મળશે. ખરીદી શરૂ કરો: {link}",
    shortMessage: "ElectroMart પર કોડ {code} વાપરીને ખરીદો અને ElectroMart Coins માં {refereeReward} મેળવો: {link}",
    rewardSummary: "રેફરલ ઇનામ: રેફર કરનારને ElectroMart Pay Wallet માં {referrerCap} સુધી અને નવા ગ્રાહકને ElectroMart Coins માં {refereeCap} સુધી.",
    cta: "ElectroMart પર ખરીદો",
    terms: "{windowDays} દિવસમાં પાત્ર ઓર્ડર પછી ઇનામ મર્યાદા સાથે જમા થાય છે. જાતે રેફર કરવું, ડુપ્લિકેટ ખાતાં અને ડુપ્લિકેટ ડિવાઇસ પાત્ર નથી."
  }
});

function normalizeReferralLanguage(value) {
  const key = String(value || "").trim().toLowerCase();
  return SUPPORTED_REFERRAL_LANGUAGES.includes(key) ? key : "en";
}

function interpolateReferralTemplate(template, values) {
  return String(template || "").replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
    const value = values[key];
    return value === undefined || value === null ? match : String(value);
  });
}

function buildReferralSharePayload(options = {}) {
  const language = normalizeReferralLanguage(options.language);
  const template = REFERRAL_SHARE_TEMPLATES[language] || REFERRAL_SHARE_TEMPLATES.en;
  const name = String(options.name || "there").trim() || "there";
  const code = String(options.code || options.referralCode || "").trim().toUpperCase();
  const link = String(options.link || "").trim()
    || `https://electromart.in/?ref=${encodeURIComponent(code)}`;
  const referrerRewardInr = roundInr(options.referrerRewardInr, 0);
  const refereeRewardCoins = Math.max(0, Math.floor(Number(options.refereeRewardCoins) || 0));
  const referrerCapInr = roundInr(options.referrerCapInr, 0);
  const refereeCapCoins = Math.max(0, Math.floor(Number(options.refereeCapCoins) || 0));
  const windowDays = Math.max(1, Math.floor(Number(options.windowDays) || 30));
  const storeName = String(options.storeName || "ElectroMart").trim() || "ElectroMart";
  const referrerReward = formatInr(referrerRewardInr);
  const refereeReward = `${refereeRewardCoins} ElectroMart Coins (${formatInr(refereeRewardCoins)})`;
  const referrerCap = formatInr(referrerCapInr);
  const refereeCap = `${refereeCapCoins} ElectroMart Coins (${formatInr(refereeCapCoins)})`;
  const values = {
    name,
    code,
    link,
    storeName,
    referrerReward,
    refereeReward,
    referrerCap,
    refereeCap,
    windowDays
  };
  const title = interpolateReferralTemplate(template.title, values);
  const subject = interpolateReferralTemplate(template.subject, values);
  const message = interpolateReferralTemplate(template.shareMessage, values);
  const shortMessage = interpolateReferralTemplate(template.shortMessage, values);
  const rewardSummary = interpolateReferralTemplate(template.rewardSummary, values);
  const cta = interpolateReferralTemplate(template.cta, values);
  const terms = interpolateReferralTemplate(template.terms, values);
  return {
    language,
    storeName,
    code,
    link,
    name,
    title,
    subject,
    message,
    shortMessage,
    rewardSummary,
    cta,
    terms,
    reward: {
      currency: "INR",
      referrerRewardInr,
      referrerRewardFormatted: referrerReward,
      refereeRewardCoins,
      refereeRewardCoinsFormatted: formatInr(refereeRewardCoins),
      referrerCapInr,
      referrerCapFormatted: referrerCap,
      refereeCapCoins,
      refereeCapFormatted: formatInr(refereeCapCoins),
      windowDays
    }
  };
}

function buildAllReferralSharePayloads(options = {}) {
  const payloads = {};
  SUPPORTED_REFERRAL_LANGUAGES.forEach((language) => {
    payloads[language] = buildReferralSharePayload({ ...options, language });
  });
  return payloads;
}

module.exports = {
  REFERRAL_SHARE_TEMPLATES,
  SUPPORTED_REFERRAL_LANGUAGES,
  buildAllReferralSharePayloads,
  buildReferralSharePayload,
  interpolateReferralTemplate,
  normalizeReferralLanguage
};
