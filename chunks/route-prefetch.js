/* ==========================================================================
   ElectroMart — Phase 112 split chunk: safe route prefetch
   --------------------------------------------------------------------------
   Loaded on idle via `bundle-split.js`. Warms the cache for same-origin
   storefront HTML links only on hover / focus / touch intent, and never
   prefetches admin, auth, checkout, account, orders or API routes so
   sensitive surfaces always stay fresh from the network.
   ========================================================================== */
(function (global) {
  "use strict";

  var SENSITIVE = /^\/(admin[\w-]*\.html|auth\.html|login\.html|register\.html|forgot-password\.html|checkout\.html|account\.html|orders\.html|tracking\.html|returns\.html|seller-onboarding\.html|api\/)/i;
  var MAX_PREFETCH = 8;
  var prefetched = {};
  var count = 0;
  var bound = false;
  var timer = null;

  function connectionAllowsPrefetch() {
    var conn = global.navigator && (global.navigator.connection || global.navigator.mozConnection || global.navigator.webkitConnection);
    if (!conn) return true;
    if (conn.saveData) return false;
    if (/^(slow-2g|2g)$/i.test(String(conn.effectiveType || ""))) return false;
    return true;
  }

  function isEligibleUrl(href) {
    if (!href || count >= MAX_PREFETCH) return false;
    try {
      var url = new URL(href, global.location && global.location.href ? global.location.href : "https://electromart.in/");
      if (url.origin !== (global.location && global.location.origin)) return false;
      if (!/\.html?$/i.test(url.pathname) && url.pathname !== "/") return false;
      if (SENSITIVE.test(url.pathname)) return false;
      if ((global.location && global.location.pathname) === url.pathname) return false;
      return true;
    } catch (error) {
      return false;
    }
  }

  function prefetch(href) {
    if (!connectionAllowsPrefetch() || !isEligibleUrl(href) || !global.document) return false;
    var absolute;
    try {
      absolute = new URL(href, global.location.href).href;
    } catch (error) {
      return false;
    }
    if (prefetched[absolute]) return false;
    prefetched[absolute] = true;
    count += 1;
    var link = global.document.createElement("link");
    link.rel = "prefetch";
    link.as = "document";
    link.href = absolute;
    link.setAttribute("data-em-prefetch", "route");
    (global.document.head || global.document.documentElement).appendChild(link);
    return true;
  }

  function schedule(href) {
    if (timer && typeof global.clearTimeout === "function") global.clearTimeout(timer);
    if (typeof global.setTimeout !== "function") {
      prefetch(href);
      return;
    }
    timer = global.setTimeout(function () {
      timer = null;
      prefetch(href);
    }, 65);
  }

  function handleIntent(event) {
    var target = event && event.target;
    if (!target || typeof target.closest !== "function") return;
    var anchor = target.closest("a[href]");
    if (!anchor) return;
    if (anchor.hasAttribute && anchor.hasAttribute("download")) return;
    if (anchor.target && anchor.target !== "_self") return;
    schedule(anchor.getAttribute("href"));
  }

  function bind(root) {
    if (bound || !root || typeof root.addEventListener !== "function") return;
    bound = true;
    ["pointerenter", "focusin", "touchstart"].forEach(function (type) {
      root.addEventListener(type, handleIntent, { passive: true, capture: true });
    });
  }

  if (global.document) {
    if (global.document.readyState === "loading") {
      global.document.addEventListener("DOMContentLoaded", function () { bind(global.document); }, { once: true });
    } else {
      bind(global.document);
    }
  }

  global.EMRoutePrefetch = {
    SENSITIVE: SENSITIVE,
    MAX_PREFETCH: MAX_PREFETCH,
    connectionAllowsPrefetch: connectionAllowsPrefetch,
    isEligibleUrl: isEligibleUrl,
    prefetch: prefetch,
    bind: bind,
    isPrefetched: function (href) {
      try {
        return prefetched[new URL(href, global.location.href).href] === true;
      } catch (error) {
        return false;
      }
    }
  };
})(typeof window !== "undefined" ? window : this);
