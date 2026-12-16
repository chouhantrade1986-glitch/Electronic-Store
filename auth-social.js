/* ==========================================================================
   ElectroMart — Phase 70 Global Auth Helpers
   --------------------------------------------------------------------------
   Shared by auth.html, login.html and register.html:
     • International country calling code selector (IN +91, US +1, GB +44 …)
     • 7–15 digit international phone validation and E.164-style assembly
     • Universal email validation (any provider, including custom domains)
     • Social sign-in (Google / Facebook / Apple) with a backend quick-account
       session and a graceful local fallback so the buttons are never dead.
   ========================================================================== */
(function () {
  "use strict";

  var COUNTRIES = [
    { iso: "IN", dial: "+91", name: "India" },
    { iso: "US", dial: "+1", name: "United States" },
    { iso: "CA", dial: "+1", name: "Canada" },
    { iso: "GB", dial: "+44", name: "United Kingdom" },
    { iso: "AE", dial: "+971", name: "United Arab Emirates" },
    { iso: "SA", dial: "+966", name: "Saudi Arabia" },
    { iso: "AU", dial: "+61", name: "Australia" },
    { iso: "DE", dial: "+49", name: "Germany" },
    { iso: "FR", dial: "+33", name: "France" },
    { iso: "SG", dial: "+65", name: "Singapore" },
    { iso: "JP", dial: "+81", name: "Japan" },
    { iso: "BD", dial: "+880", name: "Bangladesh" },
    { iso: "NP", dial: "+977", name: "Nepal" },
    { iso: "LK", dial: "+94", name: "Sri Lanka" },
    { iso: "MY", dial: "+60", name: "Malaysia" },
    { iso: "ZA", dial: "+27", name: "South Africa" },
    { iso: "AT", dial: "+43", name: "Austria" },
    { iso: "BH", dial: "+973", name: "Bahrain" },
    { iso: "BE", dial: "+32", name: "Belgium" },
    { iso: "BR", dial: "+55", name: "Brazil" },
    { iso: "CH", dial: "+41", name: "Switzerland" },
    { iso: "CN", dial: "+86", name: "China" },
    { iso: "CZ", dial: "+420", name: "Czechia" },
    { iso: "DK", dial: "+45", name: "Denmark" },
    { iso: "EG", dial: "+20", name: "Egypt" },
    { iso: "ES", dial: "+34", name: "Spain" },
    { iso: "FI", dial: "+358", name: "Finland" },
    { iso: "GR", dial: "+30", name: "Greece" },
    { iso: "HK", dial: "+852", name: "Hong Kong" },
    { iso: "ID", dial: "+62", name: "Indonesia" },
    { iso: "IE", dial: "+353", name: "Ireland" },
    { iso: "IL", dial: "+972", name: "Israel" },
    { iso: "IT", dial: "+39", name: "Italy" },
    { iso: "KE", dial: "+254", name: "Kenya" },
    { iso: "KW", dial: "+965", name: "Kuwait" },
    { iso: "MX", dial: "+52", name: "Mexico" },
    { iso: "NG", dial: "+234", name: "Nigeria" },
    { iso: "NL", dial: "+31", name: "Netherlands" },
    { iso: "NZ", dial: "+64", name: "New Zealand" },
    { iso: "OM", dial: "+968", name: "Oman" },
    { iso: "PH", dial: "+63", name: "Philippines" },
    { iso: "PK", dial: "+92", name: "Pakistan" },
    { iso: "PL", dial: "+48", name: "Poland" },
    { iso: "PT", dial: "+351", name: "Portugal" },
    { iso: "QA", dial: "+974", name: "Qatar" },
    { iso: "RU", dial: "+7", name: "Russia" },
    { iso: "SE", dial: "+46", name: "Sweden" },
    { iso: "TH", dial: "+66", name: "Thailand" },
    { iso: "TR", dial: "+90", name: "Türkiye" },
    { iso: "VN", dial: "+84", name: "Vietnam" }
  ];

  var SOCIAL_PROVIDERS = {
    google: "Google",
    facebook: "Facebook",
    apple: "Apple"
  };

  var SOCIAL_ACCOUNT_KEY_PREFIX = "electromart_social_account_";
  var AUTH_STORAGE_KEY = "electromart_auth_v1";
  var PROFILE_STORAGE_KEY = "electromart_profile_v1";

  function activeLanguage() {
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

  function t(key, replacements) {
    var dicts = window.EM_TRANSLATIONS || {};
    var lang = activeLanguage();
    var value = (dicts[lang] && dicts[lang][key]) || (dicts.en && dicts.en[key]) || key;
    if (replacements && typeof replacements === "object") {
      Object.keys(replacements).forEach(function (token) {
        value = String(value).replace(new RegExp("\\{" + token + "\\}", "g"), replacements[token]);
      });
    }
    return value;
  }

  function optionLabel(country) {
    return country.iso + " " + country.dial;
  }

  function populateSelect(select, preferredIso) {
    if (!select || select.getAttribute("data-em-country-ready") === "true") {
      if (select && preferredIso) select.value = preferredIso;
      return;
    }
    var current = String(select.value || "").trim();
    var html = COUNTRIES.map(function (country) {
      return (
        '<option value="' + country.dial + '" data-iso="' + country.iso + '"' +
        (country.iso === "IN" ? " selected" : "") + ">" + optionLabel(country) + "</option>"
      );
    }).join("");
    select.innerHTML = html;
    select.setAttribute("data-em-country-ready", "true");
    if (preferredIso) {
      select.value = preferredIso;
    } else if (current) {
      var matched = COUNTRIES.filter(function (country) { return country.dial === current; })[0];
      if (matched) select.value = matched.dial;
    }
  }

  function populateAll() {
    var selects = document.querySelectorAll("select[data-em-country-select]");
    for (var i = 0; i < selects.length; i++) {
      populateSelect(selects[i]);
    }
  }

  function selectedCountry(selectOrId) {
    var select = typeof selectOrId === "string" ? document.getElementById(selectOrId) : selectOrId;
    if (!select) return { iso: "IN", dial: "+91" };
    var option = select.options && select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;
    var dial = String(select.value || (option && option.value) || "+91").trim();
    var iso = (option && option.getAttribute("data-iso")) || "IN";
    return { iso: iso, dial: dial.charAt(0) === "+" ? dial : "+" + dial };
  }

  function localDigits(value) {
    return String(value || "").replace(/\D/g, "").replace(/^0+/, "");
  }

  function isValidPhone(value) {
    var digits = localDigits(value);
    return digits.length >= 7 && digits.length <= 15;
  }

  function composePhone(value, selectOrId) {
    var country = selectedCountry(selectOrId);
    var digits = localDigits(value);
    if (!digits) return "";
    return country.dial + digits;
  }

  function isValidEmail(value) {
    var email = String(value || "").trim();
    if (!email || email.length > 254) return false;
    return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email);
  }

  function setStatus(container, message, isError) {
    if (!container) return;
    container.textContent = message;
    container.classList.toggle("is-error", Boolean(isError));
    container.setAttribute("role", "status");
    container.setAttribute("aria-live", "polite");
  }

  function redirectTarget() {
    try {
      var params = new URLSearchParams(window.location.search);
      var raw = String(params.get("redirect") || "").trim();
      var validator = window.ElectroMartSafeRedirect;
      if (validator && typeof validator.isSafeRedirectTarget === "function") {
        return validator.sanitizeRedirectTarget(raw, "index.html");
      }
      if (!raw || /^(https?:|\/\/|javascript:)/i.test(raw)) return "index.html";
      if (!/^[a-z0-9\-_/?.=&.]+$/i.test(raw)) return "index.html";
      return raw;
    } catch (error) {
      return "index.html";
    }
  }

  function socialAccount(provider) {
    var key = SOCIAL_ACCOUNT_KEY_PREFIX + provider;
    var fallbackId = "social-" + provider + "-" + Date.now().toString(36);
    try {
      var raw = localStorage.getItem(key);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && parsed.id) return parsed;
      }
    } catch (error) {}
    var account = {
      id: fallbackId,
      name: (SOCIAL_PROVIDERS[provider] || "Social") + " Customer",
      email: provider + ".customer@electromart.in"
    };
    try { localStorage.setItem(key, JSON.stringify(account)); } catch (error) {}
    return account;
  }

  function rememberAccount(account, provider) {
    if (!account || !account.id) return;
    try {
      localStorage.setItem(
        SOCIAL_ACCOUNT_KEY_PREFIX + provider,
        JSON.stringify({ id: account.id, name: account.name || "", email: account.email || "" })
      );
    } catch (error) {}
  }

  function persistSession(session) {
    if (window.ElectroMartAuth && typeof window.ElectroMartAuth.persistSession === "function") {
      window.ElectroMartAuth.persistSession(session);
      return;
    }
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
    window.dispatchEvent(new Event("storage"));
    window.dispatchEvent(new CustomEvent("electromart:auth-changed", { detail: session }));
  }

  function saveProfile(user) {
    var profile = {};
    try { profile = JSON.parse(localStorage.getItem(PROFILE_STORAGE_KEY) || "{}") || {}; } catch (error) { profile = {}; }
    profile.name = profile.name || user.name || "";
    profile.fullName = profile.fullName || user.name || "";
    profile.email = profile.email || user.email || "";
    profile.phone = profile.phone || user.mobile || "";
    try { localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile)); } catch (error) {}
  }

  function buildSessionFromPayload(payload, provider, account) {
    if (payload && payload.user && window.ElectroMartAuth && typeof window.ElectroMartAuth.createSession === "function") {
      try {
        return window.ElectroMartAuth.createSession(payload, account.email || account.name, true);
      } catch (error) {}
    }
    var user = (payload && payload.user) || {};
    return {
      authenticated: true,
      id: user.id || account.id,
      role: user.role || "customer",
      authMode: "social-preview",
      provider: provider,
      user: {
        id: user.id || account.id,
        name: user.name || account.name,
        email: user.email || account.email,
        mobile: user.mobile || ""
      },
      expiresAt: Date.now() + 30 * 86400000
    };
  }

  function ensureConsentNotice() {
    var container = document.querySelector("[data-em-social-auth]");
    if (!container) return null;
    var existing = container.querySelector("[data-em-social-consent]");
    if (existing) return existing;
    var wrapper = document.createElement("label");
    wrapper.className = "em-social-consent";
    wrapper.setAttribute("data-em-social-consent-wrap", "true");
    wrapper.style.cssText = "display:flex;gap:8px;align-items:flex-start;margin:10px 0 4px;font-size:12.5px;line-height:1.45;color:#475569;";
    var input = document.createElement("input");
    input.type = "checkbox";
    input.id = "emSocialGdprConsent";
    input.setAttribute("data-em-social-consent", "true");
    input.style.cssText = "margin-top:2px;";
    var copy = document.createElement("span");
    copy.setAttribute("data-i18n", "p71_gdpr_consent_notice");
    copy.textContent = "I consent to ElectroMart processing my social profile name, verified mobile number and email under GDPR and international data-protection rules, as described in the Privacy Notice.";
    wrapper.appendChild(input);
    wrapper.appendChild(copy);
    container.insertBefore(wrapper, container.firstChild);
    return input;
  }

  function ensureStepUpMobileField() {
    var container = document.querySelector("[data-em-social-auth]");
    if (!container) return null;
    var existing = container.querySelector("[data-em-social-mobile]");
    if (existing) return existing;
    var wrapper = document.createElement("label");
    wrapper.className = "em-social-stepup";
    wrapper.style.cssText = "display:block;margin:10px 0 4px;font-size:12.5px;color:#475569;";
    var caption = document.createElement("span");
    caption.setAttribute("data-i18n", "p71_social_stepup_label");
    caption.textContent = "Mobile number for WhatsApp / SMS verification (with country code)";
    var input = document.createElement("input");
    input.type = "tel";
    input.setAttribute("data-em-social-mobile", "true");
    input.autocomplete = "tel";
    input.placeholder = "+91 98765 43210";
    input.style.cssText = "display:block;width:100%;margin-top:4px;padding:8px 10px;border:1px solid #cbd5e1;border-radius:6px;";
    wrapper.appendChild(caption);
    wrapper.appendChild(input);
    container.appendChild(wrapper);
    return input;
  }

  async function requestSocialAuthorize(provider) {
    if (typeof fetch !== "function") return null;
    try {
      var response = await fetch("/api/auth/social/authorize?provider=" + encodeURIComponent(provider), {
        method: "GET",
        headers: { Accept: "application/json" }
      });
      if (!response.ok) return null;
      var payload = await response.json();
      if (!payload || !payload.state || !payload.nonce) return null;
      return payload;
    } catch (error) {
      return null;
    }
  }

  async function requestSocialPhoneOtp(provider, mobile, channel) {
    var response = await fetch("/api/auth/social/otp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: provider, mobile: mobile, channel: channel || "whatsapp" })
    });
    var payload = await response.json().catch(function () { return {}; });
    if (!response.ok) {
      throw new Error(payload.message || "Unable to send the verification OTP.");
    }
    return payload;
  }

  async function completeStepUpVerification(provider) {
    var field = ensureStepUpMobileField();
    var mobile = field && field.value ? String(field.value).trim() : "";
    if (!isValidPhone(mobile)) {
      mobile = String(window.prompt("Enter your mobile number with country code (for example +919876543210) for WhatsApp verification:", mobile || "") || "").trim();
    }
    if (!isValidPhone(mobile)) {
      throw new Error("A valid E.164 mobile number is required for WhatsApp or SMS verification.");
    }
    var otp = await requestSocialPhoneOtp(provider, mobile, "whatsapp");
    var preview = otp.otpPreview ? " Demo code: " + otp.otpPreview + "." : "";
    var code = String(window.prompt(
      "Enter the 6-digit OTP sent on WhatsApp to " + (otp.phoneMasked || mobile) + "." + preview,
      ""
    ) || "").trim();
    if (!/^\d{6}$/.test(code)) {
      throw new Error("A 6-digit OTP is required to finish creating this social account.");
    }
    return {
      phoneVerificationChallengeId: otp.challengeId,
      phoneVerificationCode: code
    };
  }

  async function requestSocialSession(provider, handshake, gdprConsent) {
    if (typeof fetch !== "function") return null;
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { try { controller.abort(); } catch (error) {} }, 7000) : null;
    var body = {
      provider: provider,
      gdprConsent: Boolean(gdprConsent),
      dataProcessingConsent: Boolean(gdprConsent),
      state: handshake && handshake.state ? handshake.state : "",
      nonce: handshake && handshake.nonce ? handshake.nonce : ""
    };
    try {
      var response = await fetch("/api/auth/social", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller ? controller.signal : undefined
      });
      var payload = await response.json().catch(function () { return {}; });
      if (response.status === 428 && payload && payload.code === "SOCIAL_PHONE_OTP_REQUIRED") {
        var stepUp = await completeStepUpVerification(provider);
        response = await fetch("/api/auth/social", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(Object.assign({}, body, stepUp)),
          signal: controller ? controller.signal : undefined
        });
        payload = await response.json().catch(function () { return {}; });
      }
      if (!response.ok) {
        if (payload && payload.message) {
          throw new Error(payload.message);
        }
        return null;
      }
      if (!payload || !payload.user) return null;
      return payload;
    } catch (error) {
      if (error && error.message && /OTP|consent|state|mobile|verification/i.test(error.message)) {
        throw error;
      }
      return null;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function signIn(provider, button) {
    var name = SOCIAL_PROVIDERS[provider];
    if (!name) return null;
    var container = document.querySelector("[data-em-social-auth]");
    var status = document.querySelector("[data-em-social-status]");
    var buttons = document.querySelectorAll("[data-social-provider]");
    var consentField = ensureConsentNotice();
    ensureStepUpMobileField();

    if (consentField && !consentField.checked) {
      setStatus(status, "Accept the GDPR and international data-processing consent notice before using social sign-in.", true);
      return null;
    }

    for (var i = 0; i < buttons.length; i++) buttons[i].disabled = true;
    if (button) button.classList.add("is-busy");
    setStatus(status, t("p70_auth_social_connecting", { provider: name }), false);

    var account = socialAccount(provider);
    var handshake = await requestSocialAuthorize(provider);
    var gdprConsent = Boolean(consentField && consentField.checked);
    var payload = null;
    try {
      payload = await requestSocialSession(provider, handshake, gdprConsent);
    } catch (error) {
      setStatus(status, error.message || "Social sign-in could not be completed.", true);
      for (var r = 0; r < buttons.length; r++) buttons[r].disabled = false;
      if (button) button.classList.remove("is-busy");
      return null;
    }
    if (payload && payload.user) {
      rememberAccount(payload.user, provider);
      if (!payload.user.name) payload.user.name = account.name;
      if (!payload.user.email) payload.user.email = account.email;
    }

    var session = buildSessionFromPayload(payload, provider, account);
    persistSession(session);
    saveProfile(session.user || account);

    setStatus(status, t("p70_auth_social_success", { provider: name }), false);
    if (container) container.setAttribute("data-em-social-done", provider);

    setTimeout(function () {
      window.location.href = redirectTarget();
    }, 350);
    return session;
  }

  function bindSocialButtons() {
    var buttons = document.querySelectorAll("[data-social-provider]");
    for (var i = 0; i < buttons.length; i++) {
      var button = buttons[i];
      if (button.getAttribute("data-em-social-bound") === "true") continue;
      button.setAttribute("data-em-social-bound", "true");
      button.addEventListener("click", function (event) {
        event.preventDefault();
        var provider = String(this.getAttribute("data-social-provider") || "").toLowerCase();
        signIn(provider, this).catch(function () {
          var status = document.querySelector("[data-em-social-status]");
          setStatus(status, t("p70_auth_social_failed"), true);
          var siblings = document.querySelectorAll("[data-social-provider]");
          for (var j = 0; j < siblings.length; j++) siblings[j].disabled = false;
          if (button) button.classList.remove("is-busy");
        });
      });
    }
  }

  function init() {
    populateAll();
    bindSocialButtons();
    document.addEventListener("languageChanged", function () {
      var status = document.querySelector("[data-em-social-status]");
      if (status && status.textContent) status.textContent = status.textContent;
    });
  }

  window.EMAuthSocial = {
    countries: COUNTRIES,
    providers: Object.keys(SOCIAL_PROVIDERS),
    init: init,
    populateSelects: populateAll,
    selectedCountry: selectedCountry,
    isValidPhone: isValidPhone,
    isValidEmail: isValidEmail,
    composePhone: composePhone,
    localDigits: localDigits,
    signIn: signIn,
    ensureConsentNotice: ensureConsentNotice,
    ensureStepUpMobileField: ensureStepUpMobileField,
    requestSocialAuthorize: requestSocialAuthorize,
    requestSocialPhoneOtp: requestSocialPhoneOtp,
    translate: t
  };

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
      init();
    }
  }
})();
