/* ==========================================================================
   ElectroMart - Phase 111 shared INR (₹) currency formatting helper
   --------------------------------------------------------------------------
   Single source of truth for every storefront, B2B/CMS and Seller Central
   view. Always renders Indian digit grouping (en-IN) with the Indian Rupee
   symbol (INR / ₹) across all 11 supported Indian languages so prices never
   drift into foreign currency symbols or locale-specific separators.
   ========================================================================== */
(function (global) {
  'use strict';

  var SUPPORTED_LANGUAGES = ['en', 'hi', 'ta', 'te', 'kn', 'ml', 'bn', 'mr', 'ur', 'pa', 'gu'];
  var LOCALE = 'en-IN';
  var CURRENCY = 'INR';
  var SYMBOL = '₹';
  var formatterCache = {};

  function clampDigits(value, fallback) {
    var digits = Number(value);
    if (!Number.isFinite(digits)) return fallback;
    return Math.max(0, Math.min(4, Math.floor(digits)));
  }

  function getFormatter(maximumFractionDigits, minimumFractionDigits) {
    var key = maximumFractionDigits + ':' + minimumFractionDigits;
    if (!formatterCache[key]) {
      formatterCache[key] = new Intl.NumberFormat(LOCALE, {
        style: 'currency',
        currency: CURRENCY,
        minimumFractionDigits: minimumFractionDigits,
        maximumFractionDigits: maximumFractionDigits
      });
    }
    return formatterCache[key];
  }

  function fallbackFormat(amount, maximumFractionDigits) {
    var fixed = Number(amount).toFixed(maximumFractionDigits);
    var parts = fixed.split('.');
    var whole = parts[0];
    var negative = whole.charAt(0) === '-';
    if (negative) whole = whole.slice(1);
    var lastThree = whole.slice(-3);
    var rest = whole.slice(0, -3);
    if (rest) lastThree = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + lastThree;
    return (negative ? '-' : '') + SYMBOL + lastThree + (parts[1] ? '.' + parts[1] : '');
  }

  /**
   * Format a rupee amount using Indian grouping and the ₹ symbol.
   * Whole amounts drop the ".00" tail unless the caller asks otherwise.
   */
  function formatINR(value, options) {
    var opts = options && typeof options === 'object' ? options : {};
    var parsed = Number(value);
    var amount = Number.isFinite(parsed) ? parsed : 0;
    var wholeAmount = Math.abs(amount - Math.round(amount)) < 1e-9;
    var defaultMax = wholeAmount ? 0 : 2;
    var maximumFractionDigits = opts.maximumFractionDigits !== undefined
      ? clampDigits(opts.maximumFractionDigits, defaultMax)
      : defaultMax;
    var minimumFractionDigits = opts.minimumFractionDigits !== undefined
      ? clampDigits(opts.minimumFractionDigits, 0)
      : Math.min(maximumFractionDigits, 0);
    if (minimumFractionDigits > maximumFractionDigits) {
      minimumFractionDigits = maximumFractionDigits;
    }
    try {
      if (typeof Intl !== 'undefined' && typeof Intl.NumberFormat === 'function') {
        return getFormatter(maximumFractionDigits, minimumFractionDigits).format(amount);
      }
    } catch (error) {
      // Fall through to deterministic Indian grouping fallback.
    }
    return fallbackFormat(amount, maximumFractionDigits);
  }

  function resolveLanguage() {
    try {
      var raw = global.localStorage && (global.localStorage.getItem('electromart_lang_v1') || global.localStorage.getItem('electromart_lang'));
      var lang = String(raw || 'en').trim().toLowerCase();
      return SUPPORTED_LANGUAGES.indexOf(lang) !== -1 ? lang : 'en';
    } catch (error) {
      return 'en';
    }
  }

  var api = {
    locale: LOCALE,
    currency: CURRENCY,
    symbol: SYMBOL,
    supportedLanguages: SUPPORTED_LANGUAGES.slice(),
    format: formatINR,
    formatINR: formatINR,
    formatCurrency: formatINR,
    resolveLanguage: resolveLanguage
  };

  global.EMCurrency = api;
  global.formatINR = global.formatINR || formatINR;
})(typeof window !== 'undefined' ? window : globalThis);
