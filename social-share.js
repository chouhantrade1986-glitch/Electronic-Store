/* ==========================================================================
   ElectroMart - Phase 117 social share payload helpers
   --------------------------------------------------------------------------
   Clean, dependency-free WhatsApp / X / Facebook / Telegram / LinkedIn /
   email share payload builders for storefront and product pages.

   - All prices render with Indian Rupees (INR / ₹) and Indian digit grouping.
   - Share copy supports all 11 customer languages and always falls back to
     English for missing/unsupported language values.
   - URLs are canonicalized and strictly limited to http(s); unsafe values
     fall back to https://electromart.in/.
   ========================================================================== */
(function (root, factory) {
  "use strict";
  var api = factory(root);
  if (typeof module === "object" && module && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.ElectroMartShare = api;
    root.EMShare = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function (global) {
  "use strict";

  var SITE_NAME = "ElectroMart";
  var DEFAULT_SITE_ORIGIN = "https://electromart.in";
  var PRODUCT_PATH = "product-detail.html";
  var RUPEE_SYMBOL = "\u20B9";
  var CURRENCY_CODE = "INR";
  var SUPPORTED_LANGUAGES = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];

  var SHARE_MESSAGE_TEMPLATES = {
    en: "Buy {title} at {price} on ElectroMart",
    hi: "ElectroMart पर {title} को {price} में खरीदें",
    ta: "ElectroMart இல் {title} ஐ {price} க்கு வாங்குங்கள்",
    te: "ElectroMart లో {title} ను {price} కి కొనండి",
    kn: "ElectroMart ನಲ್ಲಿ {title} ಅನ್ನು {price} ಗೆ ಖರೀದಿಸಿ",
    ml: "ElectroMart-ൽ {title} {price}-ന് വാങ്ങുക",
    bn: "ElectroMart-এ {title} {price} মূল্যে কিনুন",
    mr: "ElectroMart वर {title} {price} मध्ये खरेदी करा",
    ur: "ElectroMart پر {title} کو {price} میں خریدیں",
    pa: "ElectroMart 'ਤੇ {title} ਨੂੰ {price} ਵਿੱਚ ਖਰੀਦੋ",
    gu: "ElectroMart પર {title} ને {price} માં ખરીદો"
  };

  function normalizeLanguage(value) {
    var raw = String(value == null ? "" : value).trim().toLowerCase().split(/[-_]/)[0];
    return SUPPORTED_LANGUAGES.indexOf(raw) !== -1 ? raw : "en";
  }

  function safeStoredLanguage(storage) {
    var store = storage;
    if (!store && global) {
      try {
        store = global.localStorage;
      } catch (error) {
        store = null;
      }
    }
    if (!store || typeof store.getItem !== "function") return "";
    try {
      return store.getItem("electromart_lang_v1") || store.getItem("electromart_lang") || "";
    } catch (error) {
      return "";
    }
  }

  function resolveLanguage(explicitLanguage, storage) {
    if (explicitLanguage != null && String(explicitLanguage).trim() !== "") {
      return normalizeLanguage(explicitLanguage);
    }
    return normalizeLanguage(safeStoredLanguage(storage));
  }

  function normalizeText(value, fallback, maxLength) {
    var raw = value == null ? "" : String(value);
    var cleaned = raw
      .replace(/[\u0000-\u001F\u007F]+/g, " ")
      .replace(/[<>]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    var chosen = cleaned || String(fallback == null ? "" : fallback).replace(/\s+/g, " ").trim();
    var limit = maxLength || 500;
    if (chosen.length > limit) {
      chosen = chosen.slice(0, limit - 1).trim() + "…";
    }
    return chosen;
  }

  function normalizePrice(value) {
    var numeric = Number(value);
    if (!isFinite(numeric) || numeric < 0) return 0;
    return Math.round(numeric * 100) / 100;
  }

  function fallbackFormatINR(amount) {
    var value = normalizePrice(amount);
    var wholeAmount = Math.abs(value - Math.round(value)) < 1e-9;
    var fixed = wholeAmount ? value.toFixed(0) : value.toFixed(2);
    var parts = fixed.split(".");
    var whole = parts[0];
    var lastThree = whole.slice(-3);
    var rest = whole.slice(0, -3);
    var grouped = rest
      ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + lastThree
      : lastThree;
    return RUPEE_SYMBOL + grouped + (parts[1] ? "." + parts[1] : "");
  }

  function formatINR(value) {
    if (global && global.EMCurrency && typeof global.EMCurrency.formatINR === "function") {
      try {
        return global.EMCurrency.formatINR(normalizePrice(value));
      } catch (error) {
        // Fall through to deterministic Indian grouping.
      }
    }
    return fallbackFormatINR(value);
  }

  function normalizeShareUrl(value) {
    var raw = String(value == null ? "" : value).replace(/[\u0000-\u001F\u007F]/g, "").trim();
    if (!raw) return DEFAULT_SITE_ORIGIN + "/";
    if (raw.indexOf("/") === 0) {
      return raw.indexOf("//") === 0 ? DEFAULT_SITE_ORIGIN + "/" : DEFAULT_SITE_ORIGIN + raw;
    }
    try {
      var parsed = new URL(raw);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return DEFAULT_SITE_ORIGIN + "/";
      }
      return parsed.toString().replace(/#.*$/, "");
    } catch (error) {
      return DEFAULT_SITE_ORIGIN + "/";
    }
  }

  function buildProductCanonical(product) {
    if (!product || product.id == null || String(product.id).trim() === "") {
      return DEFAULT_SITE_ORIGIN + "/" + PRODUCT_PATH;
    }
    var id = encodeURIComponent(String(product.id));
    return DEFAULT_SITE_ORIGIN + "/" + PRODUCT_PATH + "?id=" + id + (product.isRenewed ? "&renewed=true" : "");
  }

  function buildSharePayload(input) {
    var data = input && typeof input === "object" ? input : {};
    var product = data.product && typeof data.product === "object" ? data.product : null;
    var language = resolveLanguage(data.language, data.storage);
    var title = normalizeText(
      data.title || (product && (product.name || product.title)),
      SITE_NAME,
      140
    );
    var price = normalizePrice(
      data.price !== undefined && data.price !== null ? data.price : (product && product.price)
    );
    var priceFormatted = formatINR(price);
    var url = normalizeShareUrl(
      data.url || (product ? buildProductCanonical(product) : DEFAULT_SITE_ORIGIN + "/")
    );
    var template = SHARE_MESSAGE_TEMPLATES[language] || SHARE_MESSAGE_TEMPLATES.en;
    var text = template
      .replace(/\{title\}/g, function () { return title; })
      .replace(/\{price\}/g, function () { return priceFormatted; });
    var encodedText = encodeURIComponent(text);
    var encodedUrl = encodeURIComponent(url);
    var encodedTitle = encodeURIComponent(title);
    var whatsappUrl = "https://wa.me/?text=" + encodeURIComponent(text + " " + url);
    var social = {
      whatsapp: whatsappUrl,
      twitter: "https://twitter.com/intent/tweet?text=" + encodedText + "&url=" + encodedUrl,
      facebook: "https://www.facebook.com/sharer/sharer.php?u=" + encodedUrl,
      telegram: "https://t.me/share/url?url=" + encodedUrl + "&text=" + encodedText,
      linkedin: "https://www.linkedin.com/sharing/share-offsite/?url=" + encodedUrl,
      email: "mailto:?subject=" + encodedTitle + "&body=" + encodeURIComponent(text + "\n" + url)
    };
    return {
      language: language,
      title: title,
      text: text,
      url: url,
      price: price,
      priceFormatted: priceFormatted,
      currency: CURRENCY_CODE,
      whatsappUrl: whatsappUrl,
      social: social,
      copyText: text + " " + url
    };
  }

  function buildProductSharePayload(product, options) {
    var opts = options && typeof options === "object" ? options : {};
    var title = opts.title || (product && (product.name || product.title)) || SITE_NAME;
    return buildSharePayload({
      product: product,
      title: title,
      price: product && product.price !== undefined ? product.price : opts.price,
      url: opts.url || buildProductCanonical(product),
      language: opts.language,
      storage: opts.storage
    });
  }

  function buildWhatsAppUrl(payloadOrInput) {
    var payload = payloadOrInput && typeof payloadOrInput === "object" && payloadOrInput.whatsappUrl
      ? payloadOrInput
      : buildSharePayload(payloadOrInput);
    return payload.whatsappUrl;
  }

  function buildSocialLinks(payloadOrInput) {
    var payload = payloadOrInput && typeof payloadOrInput === "object" && payloadOrInput.social
      ? payloadOrInput
      : buildSharePayload(payloadOrInput);
    return payload.social;
  }

  return {
    SITE_NAME: SITE_NAME,
    DEFAULT_SITE_ORIGIN: DEFAULT_SITE_ORIGIN,
    RUPEE_SYMBOL: RUPEE_SYMBOL,
    CURRENCY: CURRENCY_CODE,
    SUPPORTED_LANGUAGES: SUPPORTED_LANGUAGES.slice(),
    SHARE_MESSAGE_TEMPLATES: SHARE_MESSAGE_TEMPLATES,
    normalizeLanguage: normalizeLanguage,
    resolveLanguage: resolveLanguage,
    normalizePrice: normalizePrice,
    normalizeShareUrl: normalizeShareUrl,
    formatINR: formatINR,
    buildProductCanonical: buildProductCanonical,
    buildSharePayload: buildSharePayload,
    buildProductSharePayload: buildProductSharePayload,
    buildWhatsAppUrl: buildWhatsAppUrl,
    buildWhatsAppShareUrl: buildWhatsAppUrl,
    buildSocialLinks: buildSocialLinks
  };
});
