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
    pwa_install_close_aria: "Dismiss app install prompt",
    pwa_update_title: "ElectroMart update ready",
    pwa_update_desc: "A newer ElectroMart app version is available. Reload to use the latest storefront.",
    pwa_update_btn: "Reload",
    pwa_update_dismiss: "Later"
  };

  var deferredPrompt = null;
  var banner = null;
  var updateBanner = null;
  var hadServiceWorkerController = false;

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

  function refreshManifestLink() {
    try {
      if (typeof document === "undefined" || typeof document.querySelector !== "function") return;
      var link = document.querySelector('link[rel="manifest"]');
      if (!link || typeof link.setAttribute !== "function") return;
      var lang = currentLang();
      link.setAttribute("href", "manifest.webmanifest?lang=" + encodeURIComponent(lang));
    } catch (error) {
      /* Keep the static manifest fallback when DOM access is unavailable. */
    }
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

  function removeUpdateBanner() {
    if (updateBanner && updateBanner.parentNode) updateBanner.parentNode.removeChild(updateBanner);
    updateBanner = null;
  }

  function refreshUpdateBannerCopy() {
    if (!updateBanner) return;
    var lang = currentLang();
    if (document.documentElement && document.documentElement.setAttribute) {
      document.documentElement.setAttribute("dir", lang === "ur" ? "rtl" : "ltr");
    }
    var title = updateBanner.querySelector("[data-em-pwa-update-title]");
    var desc = updateBanner.querySelector("[data-em-pwa-update-desc]");
    var reloadBtn = updateBanner.querySelector("[data-em-pwa-update-reload]");
    var laterBtn = updateBanner.querySelector("[data-em-pwa-update-later]");
    if (title) title.textContent = copy("pwa_update_title");
    if (desc) desc.textContent = copy("pwa_update_desc");
    if (reloadBtn) reloadBtn.textContent = copy("pwa_update_btn");
    if (laterBtn) laterBtn.textContent = copy("pwa_update_dismiss");
    updateBanner.setAttribute("aria-label", copy("pwa_update_title"));
  }

  function showUpdateBanner() {
    if (updateBanner && document.body && document.body.contains(updateBanner)) {
      refreshUpdateBannerCopy();
      return updateBanner;
    }
    if (!document.body) return null;
    updateBanner = document.createElement("aside");
    updateBanner.className = "em-pwa-banner em-pwa-banner--update";
    updateBanner.setAttribute("role", "status");
    updateBanner.setAttribute("data-em-pwa-update", "true");

    var copyWrap = document.createElement("div");
    copyWrap.className = "em-pwa-banner__copy";
    var title = document.createElement("strong");
    title.className = "em-pwa-banner__title";
    title.setAttribute("data-em-pwa-update-title", "true");
    var desc = document.createElement("span");
    desc.className = "em-pwa-banner__desc";
    desc.setAttribute("data-em-pwa-update-desc", "true");
    copyWrap.appendChild(title);
    copyWrap.appendChild(desc);

    var actions = document.createElement("div");
    actions.className = "em-pwa-banner__actions";
    var reloadBtn = document.createElement("button");
    reloadBtn.type = "button";
    reloadBtn.className = "em-pwa-banner__install";
    reloadBtn.setAttribute("data-em-pwa-update-reload", "true");
    var laterBtn = document.createElement("button");
    laterBtn.type = "button";
    laterBtn.className = "em-pwa-banner__dismiss";
    laterBtn.setAttribute("data-em-pwa-update-later", "true");
    actions.appendChild(reloadBtn);
    actions.appendChild(laterBtn);

    updateBanner.appendChild(copyWrap);
    updateBanner.appendChild(actions);
    document.body.appendChild(updateBanner);
    refreshUpdateBannerCopy();

    reloadBtn.addEventListener("click", function () {
      try {
        if (window.location && typeof window.location.reload === "function") {
          window.location.reload();
        }
      } catch (error) {
        /* Ignore blocked reload. */
      }
    });
    laterBtn.addEventListener("click", function () {
      removeUpdateBanner();
    });
    return updateBanner;
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator)) return;
    try {
      var protocol = String((window.location && window.location.protocol) || "");
      if (protocol === "file:") return;
      if (window.isSecureContext === false) return;
      var container = navigator.serviceWorker;
      hadServiceWorkerController = Boolean(container.controller);
      if (typeof container.addEventListener === "function") {
        container.addEventListener("message", function (event) {
          if (event && event.data && event.data.type === "UPDATE_AVAILABLE") {
            showUpdateBanner();
          }
        });
        container.addEventListener("controllerchange", function () {
          if (hadServiceWorkerController) showUpdateBanner();
        });
      }
      container.register("sw.js", { scope: "./" })
        .then(function (registration) {
          if (!registration || typeof registration.addEventListener !== "function") return;
          registration.addEventListener("updatefound", function () {
            var installing = registration.installing;
            if (!installing || typeof installing.addEventListener !== "function") return;
            installing.addEventListener("statechange", function () {
              if (installing.state === "installed" && container.controller) {
                showUpdateBanner();
              }
            });
          });
        })
        .catch(function () {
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
    window.addEventListener("languageChanged", refreshUpdateBannerCopy);
    window.addEventListener("languageChanged", refreshManifestLink);
    window.addEventListener("storage", function (event) {
      if (event && (event.key === "electromart_lang_v1" || event.key === "electromart_lang")) {
        refreshBannerCopy();
        refreshUpdateBannerCopy();
        refreshManifestLink();
      }
    });
    refreshManifestLink();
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
    removeBanner: removeBanner,
    showUpdateBanner: showUpdateBanner,
    removeUpdateBanner: removeUpdateBanner
  };
})();
