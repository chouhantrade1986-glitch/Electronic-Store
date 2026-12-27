/* ==========================================================================
   ElectroMart — Phase 82 abandoned-cart recovery
   --------------------------------------------------------------------------
   A shopper who adds products and leaves the homepage keeps a recoverable
   cart. This script:

     • mirrors the non-empty cart into `electromart_abandoned_cart_v1` with the
       item count, INR subtotal and a timestamp (refreshed on every homepage
       visit, original timestamp preserved);
     • removes the record when the cart becomes empty or an order completes
       (checkout.js clears it through saveCartMap({}) );
     • paints a dismissible "Items waiting in your ElectroMart cart" bar with
       the item count, subtotal and a one-click Proceed to Checkout action.

   The bar uses the shared i18n dictionary (`PHASE82_COUPON_RETENTION_I18N`),
   so every one of the 11 Indian languages is covered. No inline styles or
   inline scripts are used, keeping the CSP hash list stable.
   ========================================================================== */
(function () {
  "use strict";

  var CART_STORAGE_KEY = "electromart_cart_v1";
  var CATALOG_STORAGE_KEY = "electromart_catalog_v1";
  var ABANDONED_STORAGE_KEY = "electromart_abandoned_cart_v1";
  var ABANDONED_DISMISS_KEY = "electromart_abandoned_cart_dismissed_v1";
  var BAR_ID = "emAbandonedCartBar";

  var moneyFormatter = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0
  });

  function readJson(key) {
    try {
      var raw = localStorage.getItem(key);
      var parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (error) {
      return null;
    }
  }

  function currentLanguage() {
    try {
      return String(
        localStorage.getItem("electromart_lang_v1")
        || localStorage.getItem("electromart_lang")
        || "en"
      ).toLowerCase();
    } catch (error) {
      return "en";
    }
  }

  function translate(key, fallback) {
    var dictionaries = (typeof window !== "undefined" && window.EM_TRANSLATIONS) || {};
    var language = currentLanguage();
    var dictionary = dictionaries[language] || dictionaries.en || {};
    var value = dictionary[key];
    return typeof value === "string" && value ? value : fallback;
  }

  function getCatalogEntry(productId) {
    var key = String(productId || "").trim();
    if (!key) return null;

    var cached = readJson(CATALOG_STORAGE_KEY);
    if (cached && cached[key] && typeof cached[key] === "object") {
      return cached[key];
    }

    if (typeof window !== "undefined" && window.EM_CATALOG_MAP) {
      var fromMap = typeof window.EM_CATALOG_MAP.get === "function"
        ? window.EM_CATALOG_MAP.get(key)
        : window.EM_CATALOG_MAP[key];
      if (fromMap) return fromMap;
    }

    if (typeof window !== "undefined" && Array.isArray(window.EM_CATALOG)) {
      return window.EM_CATALOG.find(function (product) {
        return product && String(product.id) === key;
      }) || null;
    }

    return null;
  }

  /**
   * Reads the cart map and returns aggregate figures. Cart values are
   * quantities, so the subtotal is only as accurate as the cached catalogue —
   * it is used for the recovery message, never for a real invoice.
   */
  function summarizeCart(cartMap) {
    var summary = { count: 0, subtotal: 0, hasKnownPrice: false };
    if (!cartMap || typeof cartMap !== "object") return summary;

    Object.keys(cartMap).forEach(function (productId) {
      var quantity = Math.max(0, Math.floor(Number(cartMap[productId]) || 0));
      if (!quantity) return;
      summary.count += quantity;
      var product = getCatalogEntry(productId);
      var price = Number(product && (product.price !== undefined ? product.price : product.salePrice));
      if (Number.isFinite(price) && price > 0) {
        summary.subtotal += price * quantity;
        summary.hasKnownPrice = true;
      }
    });

    summary.subtotal = Math.round(summary.subtotal * 100) / 100;
    return summary;
  }

  function removeBar() {
    var existing = document.getElementById(BAR_ID);
    if (existing && existing.parentNode) {
      existing.parentNode.removeChild(existing);
    }
  }

  function isDismissed() {
    try {
      return sessionStorage.getItem(ABANDONED_DISMISS_KEY) === "true";
    } catch (error) {
      return false;
    }
  }

  function syncAbandonedRecord() {
    var cartMap = readJson(CART_STORAGE_KEY) || {};
    var summary = summarizeCart(cartMap);
    var previous = readJson(ABANDONED_STORAGE_KEY);

    if (!summary.count) {
      try {
        localStorage.removeItem(ABANDONED_STORAGE_KEY);
      } catch (error) {}
      removeBar();
      return null;
    }

    var now = new Date().toISOString();
    var record = {
      count: summary.count,
      subtotal: summary.subtotal,
      currency: "INR",
      createdAt: previous && previous.createdAt ? previous.createdAt : now,
      updatedAt: now,
      items: Object.keys(cartMap).map(function (productId) {
        var quantity = Math.max(0, Math.floor(Number(cartMap[productId]) || 0));
        return { productId: String(productId), quantity: quantity };
      }).filter(function (item) { return item.quantity > 0; })
    };

    try {
      localStorage.setItem(ABANDONED_STORAGE_KEY, JSON.stringify(record));
    } catch (error) {}
    return record;
  }

  function paintBar(record) {
    removeBar();
    if (!record || !record.count || isDismissed()) return;
    if (!document.body) return;

    var bar = document.createElement("div");
    bar.id = BAR_ID;
    bar.className = "em-abandoned-cart-bar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", translate("p82_abandoned_title", "Items waiting in your ElectroMart cart"));

    var inner = document.createElement("div");
    inner.className = "em-abandoned-cart-inner";

    var copy = document.createElement("div");
    copy.className = "em-abandoned-cart-copy";

    var title = document.createElement("strong");
    title.className = "em-abandoned-cart-title";
    title.setAttribute("data-i18n", "p82_abandoned_title");
    title.textContent = translate("p82_abandoned_title", "Items waiting in your ElectroMart cart");

    var detail = document.createElement("span");
    detail.className = "em-abandoned-cart-detail";
    detail.textContent = translate(
      "p82_abandoned_body",
      "You left {count} item(s) worth {subtotal} in your cart. Complete your order before they sell out."
    )
      .replace("{count}", String(record.count))
      .replace("{subtotal}", moneyFormatter.format(Number(record.subtotal) || 0));

    copy.appendChild(title);
    copy.appendChild(detail);

    var actions = document.createElement("div");
    actions.className = "em-abandoned-cart-actions";

    var cta = document.createElement("a");
    cta.className = "em-abandoned-cart-cta";
    cta.href = "checkout.html";
    cta.setAttribute("data-i18n", "p82_abandoned_cta");
    cta.textContent = translate("p82_abandoned_cta", "Proceed to Checkout");

    var dismiss = document.createElement("button");
    dismiss.type = "button";
    dismiss.className = "em-abandoned-cart-dismiss";
    dismiss.setAttribute("data-i18n", "p82_abandoned_dismiss");
    dismiss.textContent = translate("p82_abandoned_dismiss", "Dismiss");
    dismiss.addEventListener("click", function () {
      try {
        sessionStorage.setItem(ABANDONED_DISMISS_KEY, "true");
      } catch (error) {}
      removeBar();
    });

    actions.appendChild(cta);
    actions.appendChild(dismiss);
    inner.appendChild(copy);
    inner.appendChild(actions);
    bar.appendChild(inner);
    document.body.insertBefore(bar, document.body.firstChild);
  }

  function pushServerCartEvent(record) {
    var auth = window.ElectroMartAuth;
    var token = auth && typeof auth.getToken === "function" ? String(auth.getToken() || "") : "";
    if (!token || typeof fetch !== "function") return;
    var configured = String(
      window.__ELECTROMART_CONFIG__ && window.__ELECTROMART_CONFIG__.apiBaseUrl || "/api"
    ).trim().replace(/\/+$/, "");
    var eventType = record && record.count ? "cart_updated" : "cart_cleared";
    var items = record && Array.isArray(record.items)
      ? record.items.map(function (item) {
        return { productId: String(item.productId), quantity: Math.max(1, Math.floor(Number(item.quantity) || 1)) };
      })
      : [];
    var syncKey = "electromart_cart_recovery_sync_v1";
    var fingerprint = eventType + ":" + JSON.stringify(items);
    try {
      if (sessionStorage.getItem(syncKey) === fingerprint) return;
      sessionStorage.setItem(syncKey, fingerprint);
    } catch (error) {}
    fetch(configured + "/cart-recovery/events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: "Bearer " + token
      },
      body: JSON.stringify({ eventType: eventType, items: items, source: "storefront-abandoned-bar" }),
      keepalive: true
    }).then(function (response) {
      if (!response.ok) throw new Error("Cart sync failed");
    }).catch(function () {
      try {
        if (sessionStorage.getItem(syncKey) === fingerprint) sessionStorage.removeItem(syncKey);
      } catch (error) {}
    });
  }

  function refresh() {
    var record = syncAbandonedRecord();
    pushServerCartEvent(record);
    paintBar(record);
    if (typeof window.applyGlobalThemeTranslation === "function") {
      try {
        window.applyGlobalThemeTranslation();
        // Re-apply interpolation after the shared bus rewrites textContent.
        var detail = document.querySelector("#" + BAR_ID + " .em-abandoned-cart-detail");
        if (detail && record) {
          detail.textContent = translate(
            "p82_abandoned_body",
            "You left {count} item(s) worth {subtotal} in your cart. Complete your order before they sell out."
          )
            .replace("{count}", String(record.count))
            .replace("{subtotal}", moneyFormatter.format(Number(record.subtotal) || 0));
        }
      } catch (error) {}
    }
  }

  function boot() {
    refresh();
    window.addEventListener("storage", function (event) {
      if (!event || event.key === null || event.key === CART_STORAGE_KEY || event.key === CATALOG_STORAGE_KEY) {
        refresh();
      }
    });
    window.addEventListener("languageChanged", refresh);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }

  // Exposed for the Phase 82 frontend contract test.
  window.EMAbandonedCart = {
    storageKey: ABANDONED_STORAGE_KEY,
    dismissKey: ABANDONED_DISMISS_KEY,
    summarize: summarizeCart,
    refresh: refresh
  };
})();
