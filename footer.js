/* ==========================================================================
   ElectroMart — Phase 69 Universal Storefront Footer
   --------------------------------------------------------------------------
   EMRenderUniversalFooter() injects one identical, fully localized footer on
   every customer-facing page:
     • Back to top bar with smooth scroll
     • Four link columns (Get to Know Us / Connect with Us / Make Money with Us
       / Let Us Help You) with working internal links
     • Bottom bar with the electromart brand mark, an 11-language selector
       synced with EMSetLanguage(), and INR - Indian Rupee & IN India pills
     • Copyright strip
   Existing legacy footers (site-footer / amazon-footer / amz-auth-footer /
   amz-checkout-footer) are replaced in place so a page never shows two
   footers. Admin consoles, QA fixtures and the header partial are skipped.
   ========================================================================== */
(function () {
  "use strict";

  var SUPPORTED_LANGUAGES = [
    ["en", "English - EN"],
    ["hi", "हिन्दी - HI"],
    ["ta", "தமிழ் - TA"],
    ["te", "తెలుగు - TE"],
    ["kn", "ಕನ್ನಡ - KN"],
    ["ml", "മലയാളം - ML"],
    ["bn", "বাংলা - BN"],
    ["mr", "मराठी - MR"],
    ["ur", "اردو - UR"],
    ["pa", "ਪੰਜਾਬੀ - PA"],
    ["gu", "ગુજરાતી - GU"]
  ];

  var FALLBACK_COPY = {
    back_to_top: "Back to top",
    footer_know_us: "Get to Know Us",
    footer_about: "About ElectroMart",
    footer_careers: "Careers",
    footer_press: "Press Releases",
    footer_cares: "ElectroMart Cares",
    footer_connect: "Connect with Us",
    p69_footer_facebook: "Facebook",
    p69_footer_twitter: "Twitter",
    p69_footer_instagram: "Instagram",
    p69_footer_youtube: "YouTube",
    footer_earn: "Make Money with Us",
    footer_sell: "Sell on ElectroMart",
    footer_affiliate: "Become an Affiliate",
    footer_fulfilment: "Fulfilment by ElectroMart",
    footer_advertise: "Advertise Your Products",
    footer_help_you: "Let Us Help You",
    footer_your_account: "Your Account",
    footer_your_orders: "Your Orders",
    footer_shipping: "Shipping Rates & Policies",
    footer_returns: "Returns & Replacements",
    footer_help: "Help",
    p70_footer_conditions: "Conditions of Use",
    p69_footer_select_language: "Select preferred language",
    p69_footer_currency_inr: "INR - Indian Rupee",
    p69_footer_country_india: "IN India",
    p69_footer_copyright: "© 2026 ElectroMart Retail Pvt. Ltd. All rights reserved."
  };

  function currentLanguage() {
    try {
      return (
        localStorage.getItem("electromart_lang_v1") ||
        localStorage.getItem("electromart_lang") ||
        document.documentElement.getAttribute("lang") ||
        "en"
      ).toLowerCase();
    } catch (error) {
      return "en";
    }
  }

  function footerCopy(key) {
    var lang = currentLanguage();
    var dicts = window.EM_TRANSLATIONS || {};
    var localized = dicts[lang] && dicts[lang][key];
    if (typeof localized === "string" && localized.length) return localized;
    var english = dicts.en && dicts.en[key];
    if (typeof english === "string" && english.length) return english;
    return FALLBACK_COPY[key] || key;
  }

  function i18n(key) {
    return 'data-i18n="' + key + '"';
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function label(key) {
    return escapeHtml(footerCopy(key));
  }

  function buildLanguageOptions() {
    var active = currentLanguage();
    return SUPPORTED_LANGUAGES.map(function (pair) {
      var code = pair[0];
      var text = pair[1];
      return '<option value="' + code + '"' + (code === active ? " selected" : "") + ">" + text + "</option>";
    }).join("");
  }

  function buildFooterInnerHtml() {
    return (
      '<div class="footer-top em-footer-top" role="button" tabindex="0" aria-label="' + label("back_to_top") + '">' +
        '<a href="#top" class="back-to-top-link em-footer-back-to-top" ' + i18n("back_to_top") + '>' + label("back_to_top") + "</a>" +
      "</div>" +
      '<div class="footer-columns em-footer-columns">' +
        '<div class="footer-col">' +
          '<h4 ' + i18n("footer_know_us") + '>' + label("footer_know_us") + "</h4>" +
          "<ul>" +
            '<li><a href="index.html" ' + i18n("footer_about") + '>' + label("footer_about") + "</a></li>" +
            '<li><a href="contact-us.html" ' + i18n("footer_careers") + '>' + label("footer_careers") + "</a></li>" +
            '<li><a href="contact-us.html" ' + i18n("footer_press") + '>' + label("footer_press") + "</a></li>" +
            '<li><a href="ewaste.html" ' + i18n("footer_cares") + '>' + label("footer_cares") + "</a></li>" +
          "</ul>" +
        "</div>" +
        '<div class="footer-col">' +
          '<h4 ' + i18n("footer_connect") + '>' + label("footer_connect") + "</h4>" +
          "<ul>" +
            '<li><a href="https://www.facebook.com/" target="_blank" rel="noopener noreferrer" ' + i18n("p69_footer_facebook") + '>' + label("p69_footer_facebook") + "</a></li>" +
            '<li><a href="https://twitter.com/" target="_blank" rel="noopener noreferrer" ' + i18n("p69_footer_twitter") + '>' + label("p69_footer_twitter") + "</a></li>" +
            '<li><a href="https://www.instagram.com/" target="_blank" rel="noopener noreferrer" ' + i18n("p69_footer_instagram") + '>' + label("p69_footer_instagram") + "</a></li>" +
            '<li><a href="https://www.youtube.com/" target="_blank" rel="noopener noreferrer" ' + i18n("p69_footer_youtube") + '>' + label("p69_footer_youtube") + "</a></li>" +
          "</ul>" +
        "</div>" +
        '<div class="footer-col">' +
          '<h4 ' + i18n("footer_earn") + '>' + label("footer_earn") + "</h4>" +
          "<ul>" +
            '<li><a href="seller-onboarding.html" ' + i18n("footer_sell") + '>' + label("footer_sell") + "</a></li>" +
            '<li><a href="business.html" ' + i18n("footer_affiliate") + '>' + label("footer_affiliate") + "</a></li>" +
            '<li><a href="business.html" ' + i18n("footer_fulfilment") + '>' + label("footer_fulfilment") + "</a></li>" +
            '<li><a href="business.html" ' + i18n("footer_advertise") + '>' + label("footer_advertise") + "</a></li>" +
          "</ul>" +
        "</div>" +
        '<div class="footer-col">' +
          '<h4 ' + i18n("footer_help_you") + '>' + label("footer_help_you") + "</h4>" +
          "<ul>" +
            '<li><a href="account.html" ' + i18n("footer_your_account") + '>' + label("footer_your_account") + "</a></li>" +
            '<li><a href="orders.html" ' + i18n("footer_your_orders") + '>' + label("footer_your_orders") + "</a></li>" +
            '<li><a href="shipping-policy.html" ' + i18n("footer_shipping") + '>' + label("footer_shipping") + "</a></li>" +
            '<li><a href="refund-policy.html" ' + i18n("footer_returns") + '>' + label("footer_returns") + "</a></li>" +
            '<li><a href="faq.html" ' + i18n("footer_help") + '>' + label("footer_help") + "</a></li>" +
            '<li><a href="terms.html" ' + i18n("p70_footer_conditions") + '>' + label("p70_footer_conditions") + "</a></li>" +
          "</ul>" +
        "</div>" +
      "</div>" +
      '<div class="footer-bottom em-footer-bottom">' +
        '<div class="footer-bottom-content">' +
          '<div class="footer-logo em-footer-logo" aria-label="ElectroMart">' +
            "<span>electro<span class=\"em-footer-logo-accent\">mart</span></span>" +
          "</div>" +
          '<div class="footer-selectors em-footer-selectors">' +
            '<select id="footerLanguageSelect" class="footer-language-select em-footer-language-select" aria-label="' + label("p69_footer_select_language") + '">' +
              buildLanguageOptions() +
            "</select>" +
            '<span class="em-footer-pill em-footer-currency" id="footerCurrencyPill" ' + i18n("p69_footer_currency_inr") + '>' + label("p69_footer_currency_inr") + "</span>" +
            '<span class="em-footer-pill em-footer-country" id="footerCountryPill" ' + i18n("p69_footer_country_india") + '>' + label("p69_footer_country_india") + "</span>" +
          "</div>" +
        "</div>" +
      "</div>" +
      '<p class="copyright em-footer-copyright" ' + i18n("p69_footer_copyright") + '>' + label("p69_footer_copyright") + "</p>"
    );
  }

  function isExcludedPage() {
    if (document.body && document.body.hasAttribute("data-em-no-footer")) return true;
    if (document.body && document.body.hasAttribute("data-em-distraction-free")) return true;
    var meta = document.querySelector('meta[name="em-footer"][content="off"]');
    if (meta) return true;
    var path = (window.location && window.location.pathname) || "";
    var file = path.split("/").pop() || "";
    return /^(admin-|admin\.html$|qa-|header\.html$|auth\.html$|login\.html$|register\.html$|admin-login\.html$)/i.test(file);
  }

  function scrollToTop(event) {
    if (event) {
      try { event.preventDefault(); } catch (err) {}
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function bindBackToTop(footer) {
    var top = footer.querySelector(".em-footer-top");
    var link = footer.querySelector(".em-footer-back-to-top");
    if (link && !link._emFooterBound) {
      link._emFooterBound = true;
      link.addEventListener("click", scrollToTop);
    }
    if (top && !top._emFooterBound) {
      top._emFooterBound = true;
      top.addEventListener("click", scrollToTop);
      top.addEventListener("keydown", function (event) {
        if (event.key === "Enter" || event.key === " " || event.key === "Spacebar") {
          scrollToTop(event);
        }
      });
    }
  }

  function syncFooterLanguage(lang) {
    var active = String(lang || currentLanguage()).toLowerCase();
    var select = document.getElementById("footerLanguageSelect");
    if (select && select.value !== active) select.value = active;
    var root = document.documentElement;
    if (root) {
      root.setAttribute("lang", active);
      root.setAttribute("dir", active === "ur" ? "rtl" : "ltr");
    }
  }

  function bindLanguageSelect(footer) {
    var select = footer.querySelector("#footerLanguageSelect");
    if (!select || select._emFooterLangBound) return;
    select._emFooterLangBound = true;
    select.addEventListener("change", function (event) {
      var nextLang = String((event.target && event.target.value) || "en").toLowerCase();
      try {
        localStorage.setItem("electromart_lang_v1", nextLang);
        localStorage.setItem("electromart_lang", nextLang);
      } catch (err) {}

      syncFooterLanguage(nextLang);

      // Preferred path: the shared language setter keeps header, content and
      // footer in sync. Fall back to the per-page translators when absent.
      if (typeof window.EMSetLanguage === "function") {
        window.EMSetLanguage(nextLang);
      } else if (typeof window.applyTranslations === "function") {
        window.applyTranslations(nextLang);
      }
      if (typeof window.applyFullPageTranslation === "function") {
        try { window.applyFullPageTranslation(nextLang); } catch (err) {}
      }
      try {
        window.dispatchEvent(new CustomEvent("languageChanged", { detail: { lang: nextLang } }));
      } catch (err) {}
    });
  }

  function refreshFooterCopy(footer) {
    if (!footer) return;
    footer.innerHTML = buildFooterInnerHtml();
    bindBackToTop(footer);
    bindLanguageSelect(footer);
    syncFooterLanguage(currentLanguage());
  }

  function renderUniversalFooter() {
    if (typeof document === "undefined" || !document.body) return null;
    if (isExcludedPage()) return null;

    var existing = document.getElementById("emUniversalFooter");
    if (existing) {
      refreshFooterCopy(existing);
      return existing;
    }

    var legacyList = document.querySelectorAll(
      "footer.site-footer, footer.amazon-footer, footer.amz-auth-footer, footer.amz-checkout-footer"
    );
    var mount = document.createElement("footer");
    mount.className = "site-footer em-universal-footer";
    mount.id = "emUniversalFooter";
    mount.setAttribute("data-em-universal-footer", "true");
    mount.setAttribute("role", "contentinfo");
    mount.innerHTML = buildFooterInnerHtml();

    if (legacyList.length) {
      // Remove every legacy footer (page authoring may nest one inside <main>
      // or show an auth/checkout variant) and mount the universal footer as a
      // direct body child so it always spans the full viewport width.
      for (var i = 0; i < legacyList.length; i++) {
        var legacy = legacyList[i];
        if (legacy.parentNode) legacy.parentNode.removeChild(legacy);
      }
    }
    document.body.appendChild(mount);

    // The old standalone Back to top anchors duplicated the universal bar.
    var legacyBackToTop = document.querySelectorAll("a.back-to-top, #backToTop, .back-to-top");
    for (var j = 0; j < legacyBackToTop.length; j++) {
      var legacyTop = legacyBackToTop[j];
      if (mount.contains(legacyTop)) continue;
      if (legacyTop.parentNode) legacyTop.parentNode.removeChild(legacyTop);
    }

    bindBackToTop(mount);
    bindLanguageSelect(mount);
    syncFooterLanguage(currentLanguage());
    return mount;
  }

  // Re-sync the selector and RTL direction whenever another control (header
  // flyout, language-settings page) changes the active language.
  try {
    window.addEventListener("languageChanged", function (event) {
      var lang = event && event.detail && event.detail.lang;
      syncFooterLanguage(lang);
    });
    window.addEventListener("storage", function () {
      syncFooterLanguage(currentLanguage());
    });
  } catch (err) {}

  window.EMRenderUniversalFooter = renderUniversalFooter;
  window.EMGetUniversalFooterLanguages = function () {
    return SUPPORTED_LANGUAGES.map(function (pair) { return pair[0]; });
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", renderUniversalFooter, { once: true });
    } else {
      renderUniversalFooter();
    }
  }
})();
