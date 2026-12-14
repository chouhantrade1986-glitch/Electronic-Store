/**
 * ElectroMart - pre-paint language direction bootstrap (Phase 65)
 *
 * Loaded synchronously in <head> on every core storefront page, before any
 * stylesheet-dependent layout is committed. It restores the persisted language
 * on <html> so the document already renders in the correct direction
 * (`dir="rtl"` for Urdu, `dir="ltr"` for the other ten languages).
 *
 * Why it exists: translations.js is the first canonical script but still runs
 * at the end of <body>, so an Urdu session used to paint LTR and then mirror
 * the hero, category grid and navigation. That late mirror was the last
 * measurable non-image layout shift on the storefront.
 *
 * It is intentionally tiny, dependency-free and idempotent; translations.js
 * keeps its own guard for any page that does not load this file.
 */
(function () {
  "use strict";

  var SUPPORTED = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];

  try {
    var storage = window.localStorage;
    var raw =
      (storage && (storage.getItem("electromart_lang_v1") || storage.getItem("electromart_lang"))) || "en";
    var lang = String(raw || "en").trim().toLowerCase();
    if (SUPPORTED.indexOf(lang) === -1) lang = "en";

    var root = document.documentElement;
    if (!root) return;
    root.setAttribute("lang", lang);
    root.setAttribute("dir", lang === "ur" ? "rtl" : "ltr");
  } catch (error) {
    /* Blocked storage (private mode) - the runtime toggle still applies later. */
  }
})();
