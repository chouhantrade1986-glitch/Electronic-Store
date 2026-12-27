/* ==========================================================================
   ElectroMart - Phase 120 localized cart recovery reminder templates
   --------------------------------------------------------------------------
   Server-side templates for abandoned-cart reminders across all 11 supported
   Indian languages. Every amount is rendered in Pan-India INR (₹) and every
   message is branded exclusively as ElectroMart.
   ========================================================================== */
"use strict";

const SUPPORTED_CART_RECOVERY_LANGUAGES = Object.freeze([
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

const CART_RECOVERY_TEMPLATES = Object.freeze({
  en: {
    subject: "{name}, your ElectroMart cart is waiting",
    heading: "Complete your order",
    body: "Hi {name}, you left {count} item(s) worth {subtotal} in your ElectroMart cart. Complete your order before they sell out.",
    coupon: "Use promo code {couponCode} at checkout for extra savings.",
    cta: "Return to Cart",
    optOut: "You are receiving this because cart recovery reminders are enabled on your ElectroMart account. Update your notification preferences to opt out.",
    sms: "ElectroMart: {name}, {count} item(s) worth {subtotal} are waiting in your cart. Complete your order: {checkoutUrl}"
  },
  hi: {
    subject: "{name}, आपका ElectroMart कार्ट प्रतीक्षा कर रहा है",
    heading: "अपना ऑर्डर पूरा करें",
    body: "नमस्ते {name}, आपने {subtotal} मूल्य के {count} आइटम अपने ElectroMart कार्ट में छोड़े हैं। स्टॉक खत्म होने से पहले अपना ऑर्डर पूरा करें।",
    coupon: "अतिरिक्त बचत के लिए चेकआउट पर प्रोमो कोड {couponCode} का उपयोग करें।",
    cta: "कार्ट पर वापस जाएँ",
    optOut: "आपको यह संदेश इसलिए मिला है क्योंकि आपके ElectroMart खाते पर कार्ट रिकवरी रिमाइंडर सक्षम हैं। ऑप्ट आउट करने के लिए अपनी नोटिफिकेशन प्राथमिकताएँ अपडेट करें।",
    sms: "ElectroMart: {name}, {subtotal} मूल्य के {count} आइटम आपके कार्ट में प्रतीक्षा कर रहे हैं। ऑर्डर पूरा करें: {checkoutUrl}"
  },
  ta: {
    subject: "{name}, உங்கள் ElectroMart கார்ட் காத்திருக்கிறது",
    heading: "உங்கள் ஆர்டரை முடிக்கவும்",
    body: "வணக்கம் {name}, {subtotal} மதிப்புள்ள {count} பொருட்களை உங்கள் ElectroMart கார்டில் விட்டுவிட்டீர்கள். இருப்பு தீரும் முன் ஆர்டரை முடிக்கவும்.",
    coupon: "கூடுதல் சேமிப்புக்கு செக் அவுட்டில் {couponCode} என்ற ப்ரோமோ குறியீட்டைப் பயன்படுத்தவும்.",
    cta: "கார்டுக்குத் திரும்பு",
    optOut: "உங்கள் ElectroMart கணக்கில் கார்ட் மீட்பு நினைவூட்டல்கள் இயக்கப்பட்டுள்ளதால் இந்தச் செய்தி வந்தது. விலக்க விருப்பங்களைப் புதுப்பிக்கவும்.",
    sms: "ElectroMart: {name}, {subtotal} மதிப்புள்ள {count} பொருட்கள் உங்கள் கார்டில் உள்ளன. ஆர்டரை முடிக்கவும்: {checkoutUrl}"
  },
  te: {
    subject: "{name}, మీ ElectroMart కార్ట్ వేచి ఉంది",
    heading: "మీ ఆర్డర్ పూర్తి చేయండి",
    body: "నమస్కారం {name}, మీరు {subtotal} విలువైన {count} వస్తువులను మీ ElectroMart కార్ట్‌లో వదిలారు. స్టాక్ అయిపోకముందే మీ ఆర్డర్ పూర్తి చేయండి.",
    coupon: "అదనపు పొదుపు కోసం చెక్అవుట్‌లో ప్రోమో కోడ్ {couponCode} ఉపయోగించండి.",
    cta: "కార్ట్‌కు తిరిగి వెళ్లండి",
    optOut: "మీ ElectroMart ఖాతాలో కార్ట్ రికవరీ రిమైండర్లు ప్రారంభంగా ఉన్నందున ఈ సందేశం వచ్చింది. ఆప్ట్ అవుట్ చేయడానికి మీ నోటిఫికేషన్ ప్రాధాన్యతలను నవీకరించండి.",
    sms: "ElectroMart: {name}, {subtotal} విలువైన {count} వస్తువులు మీ కార్ట్‌లో ఉన్నాయి. ఆర్డర్ పూర్తి చేయండి: {checkoutUrl}"
  },
  kn: {
    subject: "{name}, ನಿಮ್ಮ ElectroMart ಕಾರ್ಟ್ ಕಾಯುತ್ತಿದೆ",
    heading: "ನಿಮ್ಮ ಆರ್ಡರ್ ಪೂರ್ಣಗೊಳಿಸಿ",
    body: "ನಮಸ್ಕಾರ {name}, ನೀವು {subtotal} ಮೌಲ್ಯದ {count} ವಸ್ತುಗಳನ್ನು ನಿಮ್ಮ ElectroMart ಕಾರ್ಟ್‌ನಲ್ಲಿ ಬಿಟ್ಟಿದ್ದೀರಿ. ಸ್ಟಾಕ್ ಖಾಲಿಯಾಗುವ ಮೊದಲು ಆರ್ಡರ್ ಪೂರ್ಣಗೊಳಿಸಿ.",
    coupon: "ಹೆಚ್ಚುವರಿ ಉಳಿತಾಯಕ್ಕಾಗಿ ಚೆಕ್ಔಟ್‌ನಲ್ಲಿ ಪ್ರೋಮೋ ಕೋಡ್ {couponCode} ಬಳಸಿ.",
    cta: "ಕಾರ್ಟ್‌ಗೆ ಹಿಂತಿರುಗಿ",
    optOut: "ನಿಮ್ಮ ElectroMart ಖಾತೆಯಲ್ಲಿ ಕಾರ್ಟ್ ರಿಕವರಿ ಜ್ಞಾಪನೆಗಳು ಸಕ್ರಿಯವಾಗಿರುವುದರಿಂದ ಈ ಸಂದೇಶ ಬಂದಿದೆ. ಆಪ್ಟ್ ಔಟ್ ಮಾಡಲು ನಿಮ್ಮ ಅಧಿಸೂಚನೆ ಆದ್ಯತೆಗಳನ್ನು ನವೀಕರಿಸಿ.",
    sms: "ElectroMart: {name}, {subtotal} ಮೌಲ್ಯದ {count} ವಸ್ತುಗಳು ನಿಮ್ಮ ಕಾರ್ಟ್‌ನಲ್ಲಿವೆ. ಆರ್ಡರ್ ಪೂರ್ಣಗೊಳಿಸಿ: {checkoutUrl}"
  },
  ml: {
    subject: "{name}, നിങ്ങളുടെ ElectroMart കാർട്ട് കാത്തിരിക്കുന്നു",
    heading: "നിങ്ങളുടെ ഓർഡർ പൂർത്തിയാക്കുക",
    body: "നമസ്കാരം {name}, {subtotal} വിലയുള്ള {count} ഇനങ്ങൾ നിങ്ങൾ ElectroMart കാർട്ടിൽ വിട്ടു. സ്റ്റോക്ക് തീരുന്നതിന് മുമ്പ് ഓർഡർ പൂർത്തിയാക്കുക.",
    coupon: "അധിക സമ്പാദ്യത്തിനായി ചെക്ക്ഔട്ടിൽ പ്രോമോ കോഡ് {couponCode} ഉപയോഗിക്കുക.",
    cta: "കാർട്ടിലേക്ക് മടങ്ങുക",
    optOut: "നിങ്ങളുടെ ElectroMart അക്കൗണ്ടിൽ കാർട്ട് റിക്കവറി ഓർമ്മപ്പെടുത്തലുകൾ പ്രവർത്തനക്ഷമമായതിനാൽ ഈ സന്ദേശം ലഭിച്ചു. ഒഴിവാക്കാൻ നോട്ടിഫിക്കേഷൻ മുൻഗണനകൾ പുതുക്കുക.",
    sms: "ElectroMart: {name}, {subtotal} വിലയുള്ള {count} ഇനങ്ങൾ നിങ്ങളുടെ കാർട്ടിലുണ്ട്. ഓർഡർ പൂർത്തിയാക്കുക: {checkoutUrl}"
  },
  bn: {
    subject: "{name}, আপনার ElectroMart কার্ট অপেক্ষা করছে",
    heading: "আপনার অর্ডার সম্পূর্ণ করুন",
    body: "নমস্কার {name}, আপনি {subtotal} মূল্যের {count}টি পণ্য আপনার ElectroMart কার্টে রেখে গেছেন। স্টক শেষ হওয়ার আগে আপনার অর্ডার সম্পূর্ণ করুন।",
    coupon: "অতিরিক্ত সঞ্চয়ের জন্য চেকআউটে প্রোমো কোড {couponCode} ব্যবহার করুন।",
    cta: "কার্টে ফিরে যান",
    optOut: "আপনার ElectroMart অ্যাকাউন্টে কার্ট রিকভারি রিমাইন্ডার চালু থাকায় এই বার্তা পেয়েছেন। অপ্ট আউট করতে আপনার নোটিফিকেশন পছন্দ আপডেট করুন।",
    sms: "ElectroMart: {name}, {subtotal} মূল্যের {count}টি পণ্য আপনার কার্টে আছে। অর্ডার সম্পূর্ণ করুন: {checkoutUrl}"
  },
  mr: {
    subject: "{name}, तुमचे ElectroMart कार्ट प्रतीक्षेत आहे",
    heading: "तुमची ऑर्डर पूर्ण करा",
    body: "नमस्कार {name}, तुम्ही {subtotal} किमतीच्या {count} वस्तू तुमच्या ElectroMart कार्टमध्ये सोडल्या आहेत. स्टॉक संपण्यापूर्वी तुमची ऑर्डर पूर्ण करा.",
    coupon: "अतिरिक्त बचतीसाठी चेकआउटवर प्रोमो कोड {couponCode} वापरा.",
    cta: "कार्टवर परत जा",
    optOut: "तुमच्या ElectroMart खात्यावर कार्ट रिकव्हरी स्मरणपत्रे सुरू असल्यामुळे हा संदेश मिळाला. ऑप्ट आउट करण्यासाठी तुमची नोटिफिकेशन प्राधान्ये अपडेट करा.",
    sms: "ElectroMart: {name}, {subtotal} किमतीच्या {count} वस्तू तुमच्या कार्टमध्ये आहेत. ऑर्डर पूर्ण करा: {checkoutUrl}"
  },
  ur: {
    subject: "{name}, آپ کا ElectroMart کارٹ منتظر ہے",
    heading: "اپنا آرڈر مکمل کریں",
    body: "السلام علیکم {name}, آپ نے {subtotal} مالیت کی {count} اشیاء اپنے ElectroMart کارٹ میں چھوڑ دی ہیں۔ اسٹاک ختم ہونے سے پہلے اپنا آرڈر مکمل کریں۔",
    coupon: "اضافی بچت کے لیے چیک آؤٹ پر پرومو کوڈ {couponCode} استعمال کریں۔",
    cta: "کارٹ پر واپس جائیں",
    optOut: "آپ کو یہ پیغام اس لیے ملا ہے کیونکہ آپ کے ElectroMart اکاؤنٹ پر کارٹ ریکوری یاددہانیاں فعال ہیں۔ آپٹ آؤٹ کرنے کے لیے اپنی نوٹیفکیشن ترجیحات اپ ڈیٹ کریں۔",
    sms: "ElectroMart: {name}, {subtotal} مالیت کی {count} اشیاء آپ کے کارٹ میں ہیں۔ آرڈر مکمل کریں: {checkoutUrl}"
  },
  pa: {
    subject: "{name}, ਤੁਹਾਡਾ ElectroMart ਕਾਰਟ ਉਡੀਕ ਰਿਹਾ ਹੈ",
    heading: "ਆਪਣਾ ਆਰਡਰ ਪੂਰਾ ਕਰੋ",
    body: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ {name}, ਤੁਸੀਂ {subtotal} ਮੁੱਲ ਦੀਆਂ {count} ਵਸਤੂਆਂ ਆਪਣੇ ElectroMart ਕਾਰਟ ਵਿੱਚ ਛੱਡ ਦਿੱਤੀਆਂ ਹਨ। ਸਟਾਕ ਖ਼ਤਮ ਹੋਣ ਤੋਂ ਪਹਿਲਾਂ ਆਪਣਾ ਆਰਡਰ ਪੂਰਾ ਕਰੋ।",
    coupon: "ਵਾਧੂ ਬਚਤ ਲਈ ਚੈੱਕਆਊਟ 'ਤੇ ਪ੍ਰੋਮੋ ਕੋਡ {couponCode} ਵਰਤੋ।",
    cta: "ਕਾਰਟ 'ਤੇ ਵਾਪਸ ਜਾਓ",
    optOut: "ਤੁਹਾਨੂੰ ਇਹ ਸੁਨੇਹਾ ਇਸ ਲਈ ਮਿਲਿਆ ਹੈ ਕਿਉਂਕਿ ਤੁਹਾਡੇ ElectroMart ਖਾਤੇ 'ਤੇ ਕਾਰਟ ਰਿਕਵਰੀ ਰਿਮਾਈਂਡਰ ਸਮਰੱਥ ਹਨ। ਆਪਟ ਆਊਟ ਕਰਨ ਲਈ ਆਪਣੀਆਂ ਨੋਟੀਫਿਕੇਸ਼ਨ ਤਰਜੀਹਾਂ ਅੱਪਡੇਟ ਕਰੋ।",
    sms: "ElectroMart: {name}, {subtotal} ਮੁੱਲ ਦੀਆਂ {count} ਵਸਤੂਆਂ ਤੁਹਾਡੇ ਕਾਰਟ ਵਿੱਚ ਹਨ। ਆਰਡਰ ਪੂਰਾ ਕਰੋ: {checkoutUrl}"
  },
  gu: {
    subject: "{name}, તમારું ElectroMart કાર્ટ રાહ જોઈ રહ્યું છે",
    heading: "તમારો ઓર્ડર પૂર્ણ કરો",
    body: "નમસ્તે {name}, તમે {subtotal} કિંમતની {count} વસ્તુઓ તમારા ElectroMart કાર્ટમાં છોડી છે. સ્ટોક ખતમ થાય તે પહેલાં તમારો ઓર્ડર પૂર્ણ કરો.",
    coupon: "વધારાની બચત માટે ચેકઆઉટ પર પ્રોમો કોડ {couponCode} વાપરો.",
    cta: "કાર્ટ પર પાછા જાઓ",
    optOut: "તમારા ElectroMart ખાતામાં કાર્ટ રિકવરી રિમાઇન્ડર સક્ષમ હોવાથી આ સંદેશ મળ્યો છે. ઑપ્ટ આઉટ કરવા માટે તમારી નોટિફિકેશન પ્રાધાન્યતાઓ અપડેટ કરો.",
    sms: "ElectroMart: {name}, {subtotal} કિંમતની {count} વસ્તુઓ તમારા કાર્ટમાં છે. ઓર્ડર પૂર્ણ કરો: {checkoutUrl}"
  }
});

function normalizeCartRecoveryLanguage(value) {
  const key = String(value || "").trim().toLowerCase();
  return SUPPORTED_CART_RECOVERY_LANGUAGES.includes(key) ? key : "en";
}

function roundInr(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.round(Math.max(0, parsed) * 100) / 100 : fallback;
}

function formatInr(value) {
  const amount = roundInr(value, 0);
  return `₹${amount.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function escapeHtml(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function interpolate(template, values) {
  return String(template || "").replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
    const value = values[key];
    return value === undefined || value === null ? match : String(value);
  });
}

function buildCartRecoveryMessage(options = {}) {
  const language = normalizeCartRecoveryLanguage(options.language);
  const template = CART_RECOVERY_TEMPLATES[language] || CART_RECOVERY_TEMPLATES.en;
  const name = String(options.name || "there").trim() || "there";
  const storeName = String(options.storeName || "ElectroMart").trim() || "ElectroMart";
  const itemCount = Math.max(1, Math.floor(Number(options.itemCount) || 1));
  const subtotal = roundInr(options.subtotal, 0);
  const subtotalText = formatInr(subtotal);
  const couponCode = String(options.couponCode || "").trim().toUpperCase();
  const checkoutUrl = String(options.checkoutUrl || "/checkout.html").trim();
  const optOutUrl = String(options.optOutUrl || "/account.html").trim();
  const values = {
    name,
    storeName,
    count: itemCount,
    subtotal: subtotalText,
    couponCode: couponCode || "ElectroMart",
    checkoutUrl
  };
  const subject = interpolate(template.subject, values);
  const heading = interpolate(template.heading, values);
  const body = interpolate(template.body, values);
  const couponLine = couponCode ? interpolate(template.coupon, values) : "";
  const cta = interpolate(template.cta, values);
  const optOut = interpolate(template.optOut, values);
  const sms = interpolate(template.sms, values);

  const textLines = [
    heading,
    "",
    body,
    couponLine,
    "",
    `${cta}: ${checkoutUrl}`,
    "",
    optOut,
    `${storeName}: ${optOutUrl}`
  ].filter((line, index, list) => line !== "" || (index > 0 && list[index - 1] !== ""));

  const html = `
    <div style="font-family:Arial,Helvetica,sans-serif;line-height:1.5;color:#0f172a">
      <h2 style="margin:0 0 12px;color:#0f766e">${escapeHtml(storeName)}</h2>
      <h3 style="margin:0 0 10px">${escapeHtml(heading)}</h3>
      <p style="margin:0 0 10px">${escapeHtml(body)}</p>
      ${couponLine ? `<p style="margin:0 0 10px;font-weight:700">${escapeHtml(couponLine)}</p>` : ""}
      <p style="margin:0 0 16px">
        <a href="${escapeHtml(checkoutUrl)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;padding:10px 16px;border-radius:999px;font-weight:700">${escapeHtml(cta)}</a>
      </p>
      <p style="margin:0 0 8px;font-size:13px;color:#475569">${escapeHtml(optOut)}</p>
      <p style="margin:0;font-size:13px;color:#475569">${escapeHtml(storeName)}: ${escapeHtml(optOutUrl)}</p>
    </div>
  `;

  return {
    language,
    subject,
    heading,
    body,
    couponLine,
    cta,
    optOut,
    sms,
    text: textLines.join("\n"),
    html,
    itemCount,
    subtotal,
    currency: "INR",
    subtotalFormatted: subtotalText,
    couponCode: couponCode || "",
    checkoutUrl,
    optOutUrl
  };
}

module.exports = {
  CART_RECOVERY_TEMPLATES,
  SUPPORTED_CART_RECOVERY_LANGUAGES,
  buildCartRecoveryMessage,
  formatInr,
  interpolate,
  normalizeCartRecoveryLanguage,
  roundInr
};
