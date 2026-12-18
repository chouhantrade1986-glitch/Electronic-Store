/* ==========================================================================
   ElectroMart — Phase 96 PWA registration + install prompt
   --------------------------------------------------------------------------
   • Registers the ElectroMart service worker after page load (never blocks
     first paint or LCP).
   • Shows a subtle, dismissible "Install ElectroMart App" banner only when
     the browser fires `beforeinstallprompt`.
   • Persists a 7-day snooze in localStorage (safe in private mode).
   • Keeps the banner copy in sync with all 11 ElectroMart languages.
   ========================================================================== */
(function () {
  "use strict";

  var SNOOZE_KEY = "electromart_pwa_install_snooze_v1";
  var DISMISS_MS = 7 * 24 * 60 * 60 * 1000;
  var FALLBACK_COPY = {
    pwa_install_title: "Install ElectroMart App",
    pwa_install_desc: "Faster shopping, offline access and instant deal alerts.",
    pwa_install_btn: "Install",
    pwa_install_dismiss: "Not now",
    pwa_install_close_aria: "Dismiss app install prompt"
  };

  var deferredPrompt = null;
  var banner = null;

  function storageGet(key) {
    try {
      return window.localStorage ? window.localStorage.getItem(key) : null;
    } catch (error) {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      if (window.localStorage) window.localStorage.setItem(key, String(value));
      return true;
    } catch (error) {
      return false;
    }
  }

  function storageRemove(key) {
    try {
      if (window.localStorage) window.localStorage.removeItem(key);
    } catch (error) {
      /* Ignore blocked storage. */
    }
  }

  function currentLang() {
    var raw = storageGet("electromart_lang_v1") || storageGet("electromart_lang") || "en";
    var lang = String(raw || "en").trim().toLowerCase();
    var supported = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
    return supported.indexOf(lang) === -1 ? "en" : lang;
  }

  function copy(key, fallback) {
    var dicts = window.EM_TRANSLATIONS || {};
    var lang = currentLang();
    var value = (dicts[lang] && dicts[lang][key]) || (dicts.en && dicts.en[key]);
    return typeof value === "string" && value.trim() ? value.trim() : (fallback || FALLBACK_COPY[key] || key);
  }

  function isSnoozed(now) {
    var until = Number(storageGet(SNOOZE_KEY));
    if (!isFinite(until) || until <= 0) return false;
    return until > (typeof now === "number" ? now : Date.now());
  }

  function snooze() {
    storageSet(SNOOZE_KEY, Date.now() + DISMISS_MS);
  }

  function isSuppressedContext() {
    try {
      var pathname = String((window.location && window.location.pathname) || "").toLowerCase();
      return /^\/(admin[\w-]*\.html|qa-[^/]*\.html)$/.test(pathname);
    } catch (error) {
      return false;
    }
  }

  function removeBanner() {
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    banner = null;
  }

  function refreshBannerCopy() {
    if (!banner) return;
    var lang = currentLang();
    if (document.documentElement && document.documentElement.setAttribute) {
      document.documentElement.setAttribute("dir", lang === "ur" ? "rtl" : "ltr");
    }
    var title = banner.querySelector("[data-em-pwa-title]");
    var desc = banner.querySelector("[data-em-pwa-desc]");
    var installBtn = banner.querySelector("[data-em-pwa-install]");
    var dismissBtn = banner.querySelector("[data-em-pwa-dismiss]");
    if (title) title.textContent = copy("pwa_install_title");
    if (desc) desc.textContent = copy("pwa_install_desc");
    if (installBtn) installBtn.textContent = copy("pwa_install_btn");
    if (dismissBtn) {
      dismissBtn.textContent = copy("pwa_install_dismiss");
      dismissBtn.setAttribute("aria-label", copy("pwa_install_close_aria"));
    }
    banner.setAttribute("aria-label", copy("pwa_install_title"));
  }

  function showBanner() {
    if (banner && document.body && document.body.contains(banner)) {
      refreshBannerCopy();
      return banner;
    }
    if (!document.body) return null;
    banner = document.createElement("aside");
    banner.className = "em-pwa-banner";
    banner.setAttribute("role", "region");
    banner.setAttribute("data-em-pwa-banner", "true");

    var copyWrap = document.createElement("div");
    copyWrap.className = "em-pwa-banner__copy";
    var title = document.createElement("strong");
    title.className = "em-pwa-banner__title";
    title.setAttribute("data-em-pwa-title", "true");
    var desc = document.createElement("span");
    desc.className = "em-pwa-banner__desc";
    desc.setAttribute("data-em-pwa-desc", "true");
    copyWrap.appendChild(title);
    copyWrap.appendChild(desc);

    var actions = document.createElement("div");
    actions.className = "em-pwa-banner__actions";
    var installBtn = document.createElement("button");
    installBtn.type = "button";
    installBtn.className = "em-pwa-banner__install";
    installBtn.setAttribute("data-em-pwa-install", "true");
    var dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "em-pwa-banner__dismiss";
    dismissBtn.setAttribute("data-em-pwa-dismiss", "true");
    actions.appendChild(installBtn);
    actions.appendChild(dismissBtn);

    banner.appendChild(copyWrap);
    banner.appendChild(actions);
    document.body.appendChild(banner);
    refreshBannerCopy();

    installBtn.addEventListener("click", function () {
      var promptEvent = deferredPrompt;
      if (!promptEvent) {
        removeBanner();
        return;
      }
      deferredPrompt = null;
      try {
        promptEvent.prompt();
        if (promptEvent.userChoice && typeof promptEvent.userChoice.then === "function") {
          promptEvent.userChoice.then(function () {
            removeBanner();
          }).catch(function () {
            removeBanner();
          });
        } else {
          removeBanner();
        }
      } catch (error) {
        removeBanner();
      }
    });

    dismissBtn.addEventListener("click", function () {
      snooze();
      removeBanner();
    });

    return banner;
  }

  function handleBeforeInstallPrompt(event) {
    if (event && typeof event.preventDefault === "function") event.preventDefault();
    deferredPrompt = event;
    if (isSuppressedContext() || isSnoozed()) return;
    var reveal = function () {
      showBanner();
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", reveal, { once: true });
    } else {
      reveal();
    }
  }

  function handleAppInstalled() {
    deferredPrompt = null;
    removeBanner();
    storageRemove(SNOOZE_KEY);
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    try {
      var protocol = String((window.location && window.location.protocol) || "");
      if (protocol === "file:") return;
      if (window.isSecureContext === false) return;
      navigator.serviceWorker.register("sw.js", { scope: "./" }).catch(function () {
        /* Registration failure must never affect the storefront. */
      });
    } catch (error) {
      /* Ignore unsupported environments. */
    }
  }

  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);
    window.addEventListener("languageChanged", refreshBannerCopy);
    window.addEventListener("storage", function (event) {
      if (event && (event.key === "electromart_lang_v1" || event.key === "electromart_lang")) {
        refreshBannerCopy();
      }
    });
    if (document.readyState === "complete") {
      registerServiceWorker();
    } else {
      window.addEventListener("load", registerServiceWorker, { once: true });
    }
  }

  window.EM_PWA = {
    SNOOZE_KEY: SNOOZE_KEY,
    DISMISS_MS: DISMISS_MS,
    copy: copy,
    isSnoozed: isSnoozed,
    snooze: snooze,
    showBanner: showBanner,
    removeBanner: removeBanner
  };
})();
