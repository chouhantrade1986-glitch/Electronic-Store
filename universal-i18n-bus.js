/**
 * ElectroMart Universal i18n Bus & DOM Observer
 * Central reactive synchronizer for full-theme Amazon India parity.
 */

(function () {
  function applyGlobalThemeTranslation() {
    const lang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
    const dict = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[lang]) ? window.EM_TRANSLATIONS[lang] : (window.EM_TRANSLATIONS ? window.EM_TRANSLATIONS.en : {});

    // 1. All elements with data-i18n
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (dict && dict[key] !== undefined) {
        el.textContent = dict[key];
      }
    });

    // 2. All placeholders with data-i18n-placeholder
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (dict && dict[key] !== undefined) {
        el.placeholder = dict[key];
      }
    });

    // 3. All titles with data-i18n-title
    document.querySelectorAll("[data-i18n-title]").forEach((el) => {
      const key = el.getAttribute("data-i18n-title");
      if (dict && dict[key] !== undefined) {
        el.title = dict[key];
      }
    });

    // 4. Trigger active page re-renderers (deferred: these are layout-heavy and
    // must not block DOMContentLoaded / first paint on low-end hardware).
    const rerender = () => {
      if (typeof window.renderProductDetailPage === "function" && (window.currentLoadedProduct || window.activeRenderedProduct)) {
        window.renderProductDetailPage(window.currentLoadedProduct || window.activeRenderedProduct);
      }
      if (typeof window.renderProductsList === "function" && window.allLoadedProducts) {
        window.renderProductsList(window.allLoadedProducts);
      }
      if (typeof window.renderHomepageProducts === "function") {
        window.renderHomepageProducts(lang);
      } else if (typeof window.renderProducts === "function") {
        window.renderProducts(lang);
      }
      if (typeof window.renderTodaysDeals === "function") {
        window.renderTodaysDeals(lang);
      }
      if (typeof window.renderBestSellers === "function") {
        window.renderBestSellers(lang);
      }
      if (typeof window.renderCart === "function") {
        window.renderCart();
      }
      if (typeof window.EMRenderShopByBrand === "function") {
        try { window.EMRenderShopByBrand(); } catch (err) {}
      }
      if (typeof window.EMRefreshDepartmentHub === "function") {
        try { window.EMRefreshDepartmentHub(); } catch (err) {}
      }
    };
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(rerender);
    } else {
      rerender();
    }
  }

  // Cross-tab and live dispatch synchronization
  window.applyGlobalThemeTranslation = applyGlobalThemeTranslation;

  if (document.readyState === "loading") {
    window.addEventListener("DOMContentLoaded", applyGlobalThemeTranslation);
  } else {
    applyGlobalThemeTranslation();
  }

  window.addEventListener("storage", (e) => {
    if (e.key === "electromart_lang_v1" || e.key === "electromart_lang") {
      applyGlobalThemeTranslation();
    }
  });

  window.addEventListener("languageChanged", () => {
    applyGlobalThemeTranslation();
  });

  // ---- ElectroMart: language switcher dropdown unclipped + click-to-open (all 11 languages) ----
  const ELECTROMART_LANGS = ["en","hi","ta","te","kn","ml","bn","mr","ur","pa","gu"];

  function setLangMenuOpen(wrap, open) {
    const trigger = wrap.querySelector(".nav-lang-picker, [aria-haspopup], a");
    const menu = wrap.querySelector(".lang-flyout-menu");
    wrap.classList.toggle("open", open);
    if (menu) menu.classList.toggle("open", open);
    if (trigger) trigger.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function closeAllLangMenus() {
    document.querySelectorAll(".nav-lang-dropdown-wrap.open").forEach((w) => setLangMenuOpen(w, false));
  }

  function initLanguageDropdown() {
    const wraps = Array.from(document.querySelectorAll(".nav-lang-dropdown-wrap"));
    wraps.forEach((wrap) => {
      if (wrap.__emLangWired) return;
      wrap.__emLangWired = true;
      const trigger = wrap.querySelector(".nav-lang-picker, [aria-haspopup], a");
      const menu = wrap.querySelector(".lang-flyout-menu");
      // Make sure all 11 languages remain present and selectable.
      if (trigger) {
        trigger.setAttribute("aria-haspopup", "true");
        trigger.setAttribute("aria-expanded", "false");
        trigger.addEventListener("click", (e) => {
          // Do not navigate away; toggle the dropdown. (Footer/settings link inside still works.)
          e.preventDefault();
          e.stopPropagation();
          const willOpen = !wrap.classList.contains("open");
          closeAllLangMenus();
          setLangMenuOpen(wrap, willOpen);
        });
      }
      // Choosing a language applies it across the whole site (header.js also listens for `change`).
      if (menu) {
        menu.addEventListener("change", (e) => {
          const target = e.target;
          if (target && target.name === "headerLangRadio") {
            const lang = String(target.value || "en").toLowerCase();
            if (ELECTROMART_LANGS.indexOf(lang) === -1) return;
            try {
              localStorage.setItem("electromart_lang_v1", lang);
              localStorage.setItem("electromart_lang", lang);
            } catch (err) {}
            document.documentElement.lang = lang;
            // Phase 66: prefer the page's applyTranslations(lang) so script.js's
            // currentLang stays in sync; it delegates to applyFullPageTranslation.
            // Pages without script.js go straight to the translation engine.
            if (typeof window.applyTranslations === "function") {
              window.applyTranslations(lang);
            } else if (typeof window.applyFullPageTranslation === "function") {
              window.applyFullPageTranslation(lang);
            } else {
              document.documentElement.dir = lang === "ur" ? "rtl" : "ltr";
            }
            window.dispatchEvent(new CustomEvent("languageChanged", { detail: { lang } }));
          }
        });
      }
    });
  }

  // Close language menu on outside click / Escape; keep it unclipped.
  document.addEventListener("click", (e) => {
    document.querySelectorAll(".nav-lang-dropdown-wrap.open").forEach((wrap) => {
      if (wrap.contains(e.target)) return;
      setLangMenuOpen(wrap, false);
    });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeAllLangMenus();
  });

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initLanguageDropdown);
  } else {
    initLanguageDropdown();
  }
  window.addEventListener("load", initLanguageDropdown);
})();