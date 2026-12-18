/* ==========================================================================
   ElectroMart — Phase 97 Smart Product Comparison Drawer
   --------------------------------------------------------------------------
   Adds a clean Compare toggle to product cards, persists up to 3 selected
   products and renders a dismissible floating Compare Bar plus an accessible
   Comparison Modal with best price / rating / discount highlighting.
   All customer-facing copy is ElectroMart-branded and translated through the
   11-language dictionary (p97_compare_* keys).
   ========================================================================== */
(function (global) {
  "use strict";

  var STORAGE_KEY = "electromart_compare_drawer_v1";
  var MAX_COMPARE_ITEMS = 3;
  var IMAGE_FALLBACK = "product-placeholder.svg";
  var TOGGLE_SELECTOR = "[data-em-compare-toggle]";
  var CARD_SELECTOR = [
    ".product-card",
    ".deal-card",
    ".dept-product-card",
    ".wishlist-card",
    ".amz-shelf-card",
    ".em-home-shelf-card",
    ".buy-again-card",
    ".renewed-card",
    ".renewed-product-card",
    ".smart-home-product-card",
    ".studio-card",
    ".live-product-card",
    ".item-card",
    ".brand-store-card",
    ".loyalty-earn-card",
    "[data-product-id]"
  ].join(",");

  var state = {
    barDismissed: false,
    modalOpen: false,
    lastFocused: null,
    toastTimer: null
  };
  var defaultController = null;
  var initialized = false;
  var scanScheduled = false;
  var suppressObserver = false;

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeAttribute(value) {
    return escapeHtml(value);
  }

  function readLanguage() {
    try {
      if (global.localStorage) {
        return String(
          global.localStorage.getItem("electromart_lang_v1") ||
          global.localStorage.getItem("electromart_lang") ||
          "en"
        ).toLowerCase();
      }
    } catch (error) {}
    return "en";
  }

  function dictionary() {
    var lang = readLanguage();
    var sets = global.EM_TRANSLATIONS || global.TRANSLATIONS || {};
    return sets[lang] || sets.en || {};
  }

  function t(key, fallback) {
    var value = dictionary()[key];
    return typeof value === "string" && value.trim() ? value : fallback;
  }

  function formatTemplate(template, values) {
    var output = String(template == null ? "" : template);
    Object.keys(values || {}).forEach(function (key) {
      output = output.split("{" + key + "}").join(String(values[key]));
    });
    return output;
  }

  function formatMoney(value) {
    var amount = Math.max(0, Math.round(Number(value) || 0));
    try {
      return "₹" + amount.toLocaleString("en-IN");
    } catch (error) {
      return "₹" + String(amount);
    }
  }

  function asNumber(value, fallback) {
    var parsed = Number(value);
    return isFinite(parsed) ? parsed : (fallback || 0);
  }

  function normalizeSpecs(raw) {
    if (!raw) return "";
    if (typeof raw === "string") return raw.trim();
    if (Array.isArray(raw)) {
      return raw.map(function (item) { return String(item || "").trim(); }).filter(Boolean).slice(0, 5).join(" · ");
    }
    if (typeof raw === "object") {
      var lang = readLanguage();
      var localized = raw[lang] || raw.en;
      if (localized) return normalizeSpecs(localized);
      var values = Object.keys(raw).map(function (key) { return raw[key]; }).filter(function (value) {
        return typeof value === "string" && value.trim();
      });
      if (values.length) return values.slice(0, 5).join(" · ");
    }
    return String(raw).trim();
  }

  function discountPercent(item) {
    if (!item) return 0;
    var price = Math.max(0, asNumber(item.price, 0));
    var mrp = Math.max(0, asNumber(item.mrp, 0));
    if (mrp > price && price >= 0) {
      return Math.max(0, Math.round(((mrp - price) / mrp) * 100));
    }
    return Math.max(0, Math.round(asNumber(item.discountPercent, 0)));
  }

  function validateProduct(raw) {
    if (!raw) return null;
    var id = String(raw.id || raw.productId || "").trim();
    if (!id) return null;
    var price = Math.max(0, asNumber(raw.price, 0));
    var mrp = Math.max(0, asNumber(raw.mrp != null ? raw.mrp : raw.listPrice, 0));
    if (mrp < price) mrp = price;
    var stockRaw = raw.stock;
    var stockKnown = stockRaw !== undefined && stockRaw !== null && stockRaw !== "";
    var inStock = raw.inStock !== undefined
      ? Boolean(raw.inStock)
      : (stockKnown ? Number(stockRaw) > 0 : true);
    var rating = Math.max(0, Math.min(5, asNumber(raw.rating, 0)));
    return {
      id: id,
      name: String(raw.name || raw.title || ("Product " + id)).trim(),
      brand: String(raw.brand || "ElectroMart").trim(),
      category: String(raw.category || "Electronics").trim(),
      price: price,
      mrp: mrp,
      discountPercent: discountPercent({ price: price, mrp: mrp, discountPercent: raw.discountPercent }),
      rating: rating,
      stock: stockKnown ? Number(stockRaw) : (inStock ? 1 : 0),
      inStock: inStock,
      image: String(raw.image || IMAGE_FALLBACK).trim() || IMAGE_FALLBACK,
      url: String(raw.url || ("product-detail.html?id=" + encodeURIComponent(id))).trim(),
      specs: normalizeSpecs(raw.specs || raw.aboutSpecs || raw.keySpecs || "")
    };
  }

  function memoryStorage() {
    var store = {};
    return {
      getItem: function (key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
      setItem: function (key, value) { store[key] = String(value); },
      removeItem: function (key) { delete store[key]; }
    };
  }

  function resolveStorage() {
    try {
      if (global.localStorage) {
        var probe = "__em_compare_probe__";
        global.localStorage.setItem(probe, "1");
        global.localStorage.removeItem(probe);
        return global.localStorage;
      }
    } catch (error) {}
    try {
      if (global.sessionStorage) return global.sessionStorage;
    } catch (error) {}
    return memoryStorage();
  }

  function createController(options) {
    options = options || {};
    var storage = options.storage || resolveStorage();
    var storageKey = options.storageKey || STORAGE_KEY;
    var maxItems = Math.max(1, Number(options.maxItems || MAX_COMPARE_ITEMS));
    var items = [];

    function normalizeList(list) {
      var seen = {};
      var next = [];
      (Array.isArray(list) ? list : []).forEach(function (entry) {
        var item = validateProduct(entry);
        if (!item || seen[item.id]) return;
        seen[item.id] = true;
        next.push(item);
      });
      return next.slice(0, maxItems);
    }

    function load() {
      try {
        var raw = storage.getItem(storageKey);
        var parsed = raw ? JSON.parse(raw) : [];
        items = normalizeList(parsed);
      } catch (error) {
        items = [];
      }
      return items.slice();
    }

    function persist() {
      try {
        storage.setItem(storageKey, JSON.stringify(items.slice(0, maxItems)));
      } catch (error) {}
    }

    function getAll() {
      return items.map(function (item) {
        return Object.assign({}, item);
      });
    }

    function findIndex(id) {
      var key = String(id || "").trim();
      for (var index = 0; index < items.length; index += 1) {
        if (items[index].id === key) return index;
      }
      return -1;
    }

    function isSelected(id) {
      return findIndex(id) > -1;
    }

    function toggle(product) {
      var item = validateProduct(product);
      if (!item) {
        return { ok: false, reason: "invalid", added: false, removed: false, items: getAll() };
      }
      var index = findIndex(item.id);
      if (index > -1) {
        items.splice(index, 1);
        persist();
        return { ok: true, added: false, removed: true, item: item, items: getAll() };
      }
      if (items.length >= maxItems) {
        return { ok: false, reason: "limit", added: false, removed: false, maxItems: maxItems, item: item, items: getAll() };
      }
      items.push(item);
      persist();
      return { ok: true, added: true, removed: false, item: item, items: getAll() };
    }

    function remove(id) {
      var index = findIndex(id);
      if (index < 0) {
        return { ok: false, removed: false, items: getAll() };
      }
      var removed = items.splice(index, 1)[0];
      persist();
      return { ok: true, removed: true, item: removed, items: getAll() };
    }

    function clear() {
      items = [];
      persist();
      return getAll();
    }

    load();
    return {
      storageKey: storageKey,
      maxItems: maxItems,
      load: load,
      persist: persist,
      getAll: getAll,
      isSelected: isSelected,
      toggle: toggle,
      remove: remove,
      clear: clear
    };
  }

  function getDefaultController() {
    if (!defaultController) {
      defaultController = createController();
    }
    return defaultController;
  }

  function computeHighlights(items) {
    var list = Array.isArray(items) ? items : [];
    var bestPriceId = null;
    var lowestPrice = Infinity;
    var bestRatingId = null;
    var highestRating = 0;
    var bestDiscountId = null;
    var highestDiscount = 0;

    list.forEach(function (item) {
      var price = asNumber(item && item.price, 0);
      if (price > 0 && price < lowestPrice) {
        lowestPrice = price;
        bestPriceId = String(item.id);
      }
      var rating = asNumber(item && item.rating, 0);
      if (rating > highestRating) {
        highestRating = rating;
        bestRatingId = String(item.id);
      }
      var discount = discountPercent(item);
      if (discount > highestDiscount) {
        highestDiscount = discount;
        bestDiscountId = String(item.id);
      }
    });

    return {
      bestPriceId: bestPriceId,
      bestRatingId: bestRatingId,
      bestDiscountId: bestDiscountId
    };
  }

  function buildComparisonRows(items, labels) {
    labels = labels || {};
    var list = Array.isArray(items) ? items : [];
    var highlights = computeHighlights(list);
    var priceLabel = labels.bestPrice || t("p97_compare_best_price", "Best Price");
    var ratingLabel = labels.bestRating || t("p97_compare_best_rating", "Top Rated");
    var discountLabel = labels.bestDiscount || t("p97_compare_best_discount", "Best Discount");

    function valueFor(item, key) {
      if (key === "price") {
        return formatMoney(item.price);
      }
      if (key === "discount") {
        var pct = discountPercent(item);
        return pct > 0 ? "-" + pct + "%" : "—";
      }
      if (key === "rating") {
        return asNumber(item.rating, 0) > 0 ? asNumber(item.rating, 0).toFixed(1) + " ★" : "—";
      }
      if (key === "stock") {
        return item.inStock
          ? labels.inStock || t("p97_compare_in_stock", "In Stock")
          : labels.outOfStock || t("p97_compare_out_of_stock", "Out of Stock");
      }
      if (key === "categoryBrand") {
        var parts = [item.category, item.brand].filter(function (part) { return part && String(part).trim(); });
        return parts.length ? parts.join(" · ") : "ElectroMart";
      }
      if (key === "specs") {
        return item.specs || "—";
      }
      return "—";
    }

    var definitions = [
      { key: "price", label: labels.price || t("p97_compare_price", "Price"), bestId: highlights.bestPriceId, badge: priceLabel },
      { key: "discount", label: labels.discount || t("p97_compare_discount", "Discount"), bestId: highlights.bestDiscountId, badge: discountLabel },
      { key: "rating", label: labels.rating || t("p97_compare_rating", "Rating"), bestId: highlights.bestRatingId, badge: ratingLabel },
      { key: "stock", label: labels.stock || t("p97_compare_stock", "Stock Availability"), bestId: null, badge: "" },
      { key: "categoryBrand", label: labels.categoryBrand || t("p97_compare_category_brand", "Category / Brand"), bestId: null, badge: "" },
      { key: "specs", label: labels.specs || t("p97_compare_key_specs", "Key Specs"), bestId: null, badge: "" }
    ];

    return definitions.map(function (definition) {
      return {
        key: definition.key,
        label: definition.label,
        values: list.map(function (item) {
          return {
            productId: item.id,
            display: valueFor(item, definition.key),
            isBest: Boolean(definition.bestId && String(item.id) === String(definition.bestId)),
            badge: definition.bestId && String(item.id) === String(definition.bestId) ? definition.badge : ""
          };
        })
      };
    });
  }

  function getCatalogMap() {
    var map = global.EM_CATALOG_MAP && typeof global.EM_CATALOG_MAP === "object" ? global.EM_CATALOG_MAP : {};
    return map;
  }

  function resolveCatalogProduct(id) {
    var key = String(id || "").trim();
    if (!key) return null;
    var map = getCatalogMap();
    if (map[key]) return map[key];
    if (Array.isArray(global.EM_CATALOG)) {
      for (var i = 0; i < global.EM_CATALOG.length; i += 1) {
        if (String(global.EM_CATALOG[i] && global.EM_CATALOG[i].id) === key) return global.EM_CATALOG[i];
      }
    }
    try {
      var raw = global.localStorage && global.localStorage.getItem("electromart_catalog_v1");
      var stored = raw ? JSON.parse(raw) : null;
      if (stored && stored[key]) return stored[key];
    } catch (error) {}
    return null;
  }

  function localizedValue(value) {
    if (value && typeof value === "object") {
      var lang = readLanguage();
      return value[lang] || value.en || "";
    }
    return value || "";
  }

  function parseMoneyText(text) {
    var raw = String(text || "").replace(/,/g, "");
    var match = /(?:₹|rs\.?|inr)?\s*([0-9]+(?:\.[0-9]+)?)/i.exec(raw);
    return match ? Number(match[1]) : 0;
  }

  function cardText(card, selector) {
    if (!card || typeof card.querySelector !== "function") return "";
    var node = card.querySelector(selector);
    return node ? String(node.textContent || "").trim() : "";
  }

  function extractProductId(card) {
    if (!card) return "";
    if (typeof card.getAttribute === "function") {
      var own = card.getAttribute("data-product-id") || card.getAttribute("data-id");
      if (own) return String(own).trim();
    }
    if (typeof card.querySelector === "function") {
      var source = card.querySelector("[data-product-id], [data-id], [data-wishlist-id], [data-add-to-cart]");
      if (source) {
        var attr = source.getAttribute("data-product-id") ||
          source.getAttribute("data-id") ||
          source.getAttribute("data-wishlist-id") ||
          source.getAttribute("data-add-to-cart");
        if (attr) return String(attr).trim();
      }
      var link = card.querySelector('a[href*="product-detail.html?id="]');
      if (link) {
        var href = String(link.getAttribute("href") || "");
        var match = /[?&]id=([^&#]+)/i.exec(href);
        if (match) {
          try {
            return decodeURIComponent(match[1]).trim();
          } catch (error) {
            return match[1].trim();
          }
        }
      }
    }
    return "";
  }

  function extractProductFromCard(card, forcedId) {
    var id = String(forcedId || extractProductId(card) || "").trim();
    if (!id) return null;
    var catalog = resolveCatalogProduct(id);
    var catalogTitle = catalog && typeof global.getLocalizedTitle === "function"
      ? (function () {
          try { return global.getLocalizedTitle(catalog, readLanguage()); } catch (error) { return ""; }
        })()
      : "";
    var cardTitle = cardText(card, ".amz-shelf-product-title, .dept-title-link, .renewed-product-title, .live-product-title, .studio-card-title-row h3 a, .item-content h3 a, .wishlist-content h2 a, .content h3 a, h3 a, h3, h2 a, h2, .product-title") ||
      cardText(card, "a.title-link");
    var name = cardTitle || catalogTitle || localizedValue(catalog && catalog.title) || (catalog && catalog.name) || ("Product " + id);

    var priceEl = card && card.querySelector
      ? card.querySelector(".price-now, .current-price, .price-current-amazon, .amz-shelf-price, .dept-price, .wishlist-price, .renewed-price-val, .smart-card-price, .studio-card-price, .live-product-price, .buy-again-price, .product-price, .main-price-val, .brand-store-card-price, .loyalty-earn-card__price strong, .price, [data-price]")
      : null;
    var price = priceEl ? parseMoneyText(priceEl.getAttribute && priceEl.getAttribute("data-price") ? priceEl.getAttribute("data-price") : priceEl.textContent) : 0;
    if (!price && card) {
      var textMatch = /₹\s*([0-9][0-9,]*(?:\.[0-9]+)?)/.exec(String(card.textContent || ""));
      if (textMatch) price = Number(textMatch[1].replace(/,/g, ""));
    }
    if (!price && catalog) price = asNumber(catalog.price, 0);

    var mrpEl = card && card.querySelector
      ? card.querySelector(".list-price-inline, .mrp-value, .renewed-mrp-val, .dept-mrp, .amz-shelf-mrp, .amz-mrp-strikethrough, .price-meta s, .brand-store-card-list-price, .mrp, del, s")
      : null;
    var mrp = mrpEl ? parseMoneyText(mrpEl.textContent) : 0;
    if ((!mrp || mrp < price) && catalog) {
      mrp = asNumber(catalog.mrp != null ? catalog.mrp : catalog.listPrice, 0);
    }
    if (!mrp || mrp < price) mrp = price;

    var rating = 0;
    var ratingText = cardText(card, ".dept-rating, .rating-value-text, .deal-rating-label, .studio-card-rating, .amz-shelf-stars, .brand-store-card-rating, .rating");
    var ratingMatch = /([0-5](?:\.\d)?)/.exec(ratingText);
    if (ratingMatch) rating = Number(ratingMatch[1]);
    if (!rating && catalog) rating = asNumber(catalog.rating, 0);

    var brand = cardText(card, ".product-brand, .brand-line, .dept-brand-badge, .studio-card-brand-link, .brand");
    brand = brand.replace(/^by\s+/i, "").trim();
    if (!brand) brand = catalog && catalog.brand ? String(catalog.brand) : "";
    if (!brand) brand = "ElectroMart";

    var category = "";
    if (card && card.getAttribute) {
      category = card.getAttribute("data-category") || "";
    }
    if (!category) {
      category = catalog && catalog.category ? String(catalog.category) : "";
    }
    if (!category) category = cardText(card, ".dept-category, .category");
    if (!category) category = inferCategoryFromPage();
    if (!category) category = "Electronics";

    var stockKnown = catalog && catalog.stock !== undefined && catalog.stock !== null;
    var inStock = stockKnown ? Number(catalog.stock) > 0 : true;
    if (card) {
      var cardTextAll = String(card.textContent || "");
      if (/\b(out of stock|out-of-stock|temporarily out of stock|unavailable|sold out)\b/i.test(cardTextAll) || /\bout-of-stock\b/i.test(String(card.className || ""))) {
        inStock = false;
      }
    }

    var image = "";
    if (card && card.querySelector) {
      var img = card.querySelector("img");
      if (img) image = img.getAttribute("src") || img.currentSrc || "";
    }
    if (!image && catalog) image = catalog.image ? String(catalog.image) : "";
    image = image || IMAGE_FALLBACK;

    var specs = "";
    if (catalog) {
      specs = normalizeSpecs(catalog.aboutSpecs || catalog.specs || catalog.keySpecs || "");
    }
    if (!specs && card && card.querySelector) {
      var specNodes = card.querySelectorAll(".dept-spec, .spec, .product-specs li");
      if (specNodes && specNodes.length) {
        specs = Array.prototype.slice.call(specNodes, 0, 5).map(function (node) {
          return String(node.textContent || "").trim();
        }).filter(Boolean).join(" · ");
      }
    }
    if (!specs) {
      specs = [brand, category].filter(Boolean).join(" · ");
    }

    return validateProduct({
      id: id,
      name: name,
      brand: brand,
      category: category,
      price: price,
      mrp: mrp,
      rating: rating,
      stock: stockKnown ? Number(catalog.stock) : (inStock ? 1 : 0),
      inStock: inStock,
      image: image,
      url: "product-detail.html?id=" + encodeURIComponent(id),
      specs: specs
    });
  }

  function inferCategoryFromPage() {
    try {
      var path = String((global.location && global.location.pathname) || "").toLowerCase();
      var page = path.replace(/^.*\//, "").replace(/\.html?$/, "");
      var map = {
        computers: "Computers",
        laptops: "Laptops",
        laptop: "Laptops",
        desktops: "Desktops",
        printer: "Printers",
        printers: "Printers",
        gaming: "Gaming",
        smarthome: "Smart Home",
        renewed: "Renewed",
        "best-sellers": "Best Sellers",
        "todays-deals": "Deals",
        wishlist: "Wishlist",
        index: "Storefront"
      };
      return map[page] || "";
    } catch (error) {
      return "";
    }
  }

  function ensureBar() {
    if (typeof document === "undefined" || !document.body) return null;
    var bar = document.getElementById("emCompareBar");
    if (bar) return bar;
    bar = document.createElement("div");
    bar.id = "emCompareBar";
    bar.className = "em-compare-bar";
    bar.setAttribute("role", "region");
    bar.setAttribute("aria-label", t("p97_compare_bar_label", "Product comparison bar"));
    bar.hidden = true;
    document.body.appendChild(bar);
    return bar;
  }

  function ensureModal() {
    if (typeof document === "undefined" || !document.body) return null;
    var modal = document.getElementById("emCompareModal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "emCompareModal";
    modal.className = "em-compare-modal";
    modal.hidden = true;
    modal.innerHTML =
      '<div class="em-compare-modal__backdrop" data-em-compare-close="true"></div>' +
      '<section class="em-compare-dialog" role="dialog" aria-modal="true" aria-labelledby="emCompareModalTitle" aria-describedby="emCompareModalDesc" tabindex="-1">' +
        '<header class="em-compare-dialog__head">' +
          '<div>' +
            '<span class="em-compare-dialog__eyebrow">ElectroMart</span>' +
            '<h2 id="emCompareModalTitle"></h2>' +
            '<p id="emCompareModalDesc" class="em-compare-dialog__sub"></p>' +
          '</div>' +
          '<button type="button" class="em-compare-dialog__close" id="emCompareModalClose" aria-label="Close comparison">&times;</button>' +
        '</header>' +
        '<div class="em-compare-dialog__body" id="emCompareModalBody"></div>' +
      '</section>';
    document.body.appendChild(modal);
    return modal;
  }

  function ensureToast() {
    if (typeof document === "undefined" || !document.body) return null;
    var toast = document.getElementById("emCompareToast");
    if (toast) return toast;
    toast = document.createElement("div");
    toast.id = "emCompareToast";
    toast.className = "em-compare-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    toast.hidden = true;
    document.body.appendChild(toast);
    return toast;
  }

  function showToast(message) {
    var toast = ensureToast();
    if (!toast || !message) return;
    toast.textContent = message;
    toast.hidden = false;
    toast.classList.add("is-visible");
    if (state.toastTimer) clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      toast.classList.remove("is-visible");
      toast.hidden = true;
    }, 2600);
  }

  function renderBar() {
    var bar = ensureBar();
    if (!bar) return;
    var items = getDefaultController().getAll();
    var visible = items.length > 0 && !state.barDismissed;
    bar.hidden = !visible;
    if (!visible) {
      bar.innerHTML = "";
      return;
    }
    var lang = readLanguage();
    var title = t("p97_compare_bar_title", "Compare products");
    var selected = formatTemplate(t("p97_compare_selected", "{count} of 3 selected"), { count: items.length });
    var clearLabel = t("p97_compare_clear_all", "Clear All");
    var compareNow = t("p97_compare_now", "Compare Now");
    var dismissLabel = t("p97_compare_dismiss", "Dismiss comparison bar");
    var removeLabel = t("p97_compare_remove", "Remove");

    suppressObserver = true;
    bar.setAttribute("aria-label", t("p97_compare_bar_label", "Product comparison bar"));
    bar.innerHTML =
      '<div class="em-compare-bar__inner">' +
        '<div class="em-compare-bar__head">' +
          '<div class="em-compare-bar__heading">' +
            '<strong id="emCompareBarTitle">' + escapeHtml(title) + '</strong>' +
            '<span class="em-compare-bar__count">' + escapeHtml(selected) + '</span>' +
          '</div>' +
          '<button type="button" class="em-compare-bar__dismiss" id="emCompareBarDismiss" aria-label="' + escapeAttribute(dismissLabel) + '">&times;</button>' +
        '</div>' +
        '<ul class="em-compare-bar__items" id="emCompareBarItems">' +
          items.map(function (item) {
            return '<li class="em-compare-bar__item" data-product-id="' + escapeAttribute(item.id) + '">' +
              '<img src="' + escapeAttribute(item.image) + '" alt="' + escapeAttribute(item.name) + '" width="40" height="40" loading="lazy" decoding="async" onerror="this.onerror=null;this.src=\'' + IMAGE_FALLBACK + '\';">' +
              '<span class="em-compare-bar__name" title="' + escapeAttribute(item.name) + '">' + escapeHtml(item.name) + '</span>' +
              '<button type="button" class="em-compare-bar__remove" data-em-compare-remove="' + escapeAttribute(item.id) + '" aria-label="' + escapeAttribute(formatTemplate(t("p97_compare_remove_named", "Remove {name} from comparison"), { name: item.name })) + '">&times;</button>' +
            '</li>';
          }).join("") +
        '</ul>' +
        '<div class="em-compare-bar__actions">' +
          '<button type="button" class="em-compare-btn em-compare-btn--link" id="emCompareClearAll">' + escapeHtml(clearLabel) + '</button>' +
          '<button type="button" class="em-compare-btn em-compare-btn--primary" id="emCompareNowBtn" data-em-compare-open="true">' + escapeHtml(compareNow) + '</button>' +
        '</div>' +
      '</div>';
    suppressObserver = false;
  }

  function syncToggleButtons() {
    if (typeof document === "undefined" || !document.querySelectorAll) return;
    var controller = getDefaultController();
    var buttons = document.querySelectorAll(TOGGLE_SELECTOR);
    Array.prototype.forEach.call(buttons, function (button) {
      var id = button.getAttribute("data-product-id") || button.getAttribute("data-em-compare-toggle");
      var active = controller.isSelected(id);
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
      var label = button.querySelector(".em-compare-toggle__label");
      if (label) {
        label.textContent = active
          ? t("p97_compare_added", "Added")
          : t("p97_compare", "Compare");
      }
    });
  }

  function renderModal() {
    var modal = ensureModal();
    if (!modal) return;
    var items = getDefaultController().getAll();
    var titleEl = document.getElementById("emCompareModalTitle");
    var descEl = document.getElementById("emCompareModalDesc");
    var closeEl = document.getElementById("emCompareModalClose");
    var bodyEl = document.getElementById("emCompareModalBody");
    if (titleEl) titleEl.textContent = t("p97_compare_modal_title", "Product Comparison");
    if (descEl) descEl.textContent = t("p97_compare_modal_label", "Side-by-side product comparison");
    if (closeEl) closeEl.setAttribute("aria-label", t("p97_compare_close", "Close comparison"));
    if (!bodyEl) return;

    if (!items.length) {
      bodyEl.innerHTML = '<div class="em-compare-empty">' +
        '<p>' + escapeHtml(t("p97_compare_empty", "No products selected for comparison yet.")) + '</p>' +
        '<a class="em-compare-btn em-compare-btn--primary" href="products.html">' + escapeHtml(t("p97_compare_browse", "Browse products")) + '</a>' +
      '</div>';
      return;
    }

    var highlights = computeHighlights(items);
    var rows = buildComparisonRows(items);
    var featureLabel = t("p97_compare_feature", "Feature");
    var removeAria = t("p97_compare_remove", "Remove");

    suppressObserver = true;
    var headerCells = '<th scope="col" class="em-compare-table__feature">' + escapeHtml(featureLabel) + '</th>' +
      items.map(function (item) {
        var bestBadge = String(item.id) === String(highlights.bestPriceId)
          ? '<span class="em-compare-best-badge">' + escapeHtml(t("p97_compare_best_price", "Best Price")) + '</span>'
          : "";
        return '<th scope="col" class="em-compare-product-head' + (String(item.id) === String(highlights.bestPriceId) ? ' is-best-price' : '') + '" data-product-id="' + escapeAttribute(item.id) + '">' +
          '<div class="em-compare-product-head__inner">' +
            '<img class="em-compare-product-thumb" src="' + escapeAttribute(item.image) + '" alt="' + escapeAttribute(item.name) + '" width="72" height="72" loading="lazy" decoding="async" onerror="this.onerror=null;this.src=\'' + IMAGE_FALLBACK + '\';">' +
            '<a class="em-compare-product-name" href="' + escapeAttribute(item.url) + '">' + escapeHtml(item.name) + '</a>' +
            bestBadge +
            '<button type="button" class="em-compare-product-remove" data-em-compare-remove="' + escapeAttribute(item.id) + '" aria-label="' + escapeAttribute(formatTemplate(t("p97_compare_remove_named", "Remove {name} from comparison"), { name: item.name })) + '">' + escapeHtml(removeAria) + '</button>' +
          '</div>' +
        '</th>';
      }).join("");

    var bodyRows = rows.map(function (row) {
      return '<tr data-compare-row="' + escapeAttribute(row.key) + '">' +
        '<th scope="row">' + escapeHtml(row.label) + '</th>' +
        row.values.map(function (cell) {
          var classes = "em-compare-cell";
          if (cell.isBest) classes += " em-compare-best-cell";
          if (row.key === "stock") classes += cell.display === t("p97_compare_in_stock", "In Stock") ? " is-in-stock" : " is-out-of-stock";
          return '<td class="' + classes + '" data-product-id="' + escapeAttribute(cell.productId) + '"' +
            (cell.isBest ? ' data-best="' + escapeAttribute(row.key) + '"' : '') + '>' +
            '<span class="em-compare-cell__value">' + escapeHtml(cell.display) + '</span>' +
            (cell.isBest && cell.badge ? '<span class="em-compare-best-badge em-compare-best-badge--inline">' + escapeHtml(cell.badge) + '</span>' : '') +
          '</td>';
        }).join("") +
      '</tr>';
    }).join("");

    bodyEl.innerHTML =
      '<div class="em-compare-table-wrap">' +
        '<table class="em-compare-table">' +
          '<caption class="em-compare-sr-only">' + escapeHtml(t("p97_compare_modal_title", "Product Comparison")) + '</caption>' +
          '<thead><tr>' + headerCells + '</tr></thead>' +
          '<tbody>' + bodyRows + '</tbody>' +
        '</table>' +
      '</div>';
    suppressObserver = false;
  }

  function openModal() {
    var items = getDefaultController().getAll();
    if (!items.length) return;
    var modal = ensureModal();
    if (!modal) return;
    state.lastFocused = typeof document !== "undefined" ? document.activeElement : null;
    renderModal();
    modal.hidden = false;
    state.modalOpen = true;
    if (document.body && document.body.classList) document.body.classList.add("em-compare-modal-open");
    var dialog = modal.querySelector(".em-compare-dialog");
    if (dialog && typeof dialog.focus === "function") {
      try { dialog.focus(); } catch (error) {}
    }
  }

  function closeModal() {
    var modal = typeof document !== "undefined" ? document.getElementById("emCompareModal") : null;
    if (modal) modal.hidden = true;
    state.modalOpen = false;
    if (typeof document !== "undefined" && document.body && document.body.classList) {
      document.body.classList.remove("em-compare-modal-open");
    }
    if (state.lastFocused && typeof state.lastFocused.focus === "function") {
      try { state.lastFocused.focus(); } catch (error) {}
    }
    state.lastFocused = null;
  }

  function renderAll() {
    renderBar();
    syncToggleButtons();
    if (state.modalOpen) renderModal();
  }

  function handleToggle(button) {
    if (!button) return;
    var id = button.getAttribute("data-product-id") || button.getAttribute("data-em-compare-toggle");
    var card = closestMatch(button, "[data-em-compare-enhanced]") || closestMatch(button, CARD_SELECTOR);
    var product = extractProductFromCard(card, id);
    if (!product) {
      // Fall back to catalog so a toggle on a lightweight card still works.
      var catalog = resolveCatalogProduct(id);
      if (catalog) product = extractProductFromCard(null, id);
    }
    if (!product) return;
    var result = getDefaultController().toggle(product);
    if (!result.ok) {
      if (result.reason === "limit") {
        showToast(t("p97_compare_limit", "You can compare up to 3 products at a time. Remove one to add another."));
      }
      renderAll();
      return;
    }
    state.barDismissed = false;
    if (result.added) {
      showToast(formatTemplate(t("p97_compare_added_toast", "{name} added to comparison."), { name: product.name }));
    } else if (result.removed) {
      showToast(t("p97_compare_removed_toast", "Product removed from comparison."));
    }
    renderAll();
  }

  function closestMatch(target, selector) {
    if (!target) return null;
    if (target.closest) {
      try { return target.closest(selector); } catch (error) {}
    }
    var node = target;
    while (node && node.nodeType === 1) {
      if (node.matches) {
        try { if (node.matches(selector)) return node; } catch (error) {}
      }
      node = node.parentNode;
    }
    return null;
  }

  function enhanceCard(card, productId) {
    if (!card || card.getAttribute("data-em-compare-enhanced") === "true") return;
    card.setAttribute("data-em-compare-enhanced", "true");
    card.setAttribute("data-product-id", productId);
    var controller = getDefaultController();
    var active = controller.isSelected(productId);
    var wrap = document.createElement("div");
    wrap.className = "em-compare-toggle-wrap";
    var button = document.createElement("button");
    button.type = "button";
    button.className = "em-compare-toggle" + (active ? " is-active" : "");
    button.setAttribute("data-em-compare-toggle", productId);
    button.setAttribute("data-product-id", productId);
    button.setAttribute("aria-pressed", active ? "true" : "false");
    button.innerHTML =
      '<span class="em-compare-toggle__icon" aria-hidden="true">⇄</span>' +
      '<span class="em-compare-toggle__label">' + escapeHtml(active ? t("p97_compare_added", "Added") : t("p97_compare", "Compare")) + '</span>';
    wrap.appendChild(button);

    var host = null;
    if (card.querySelector) {
      host = card.querySelector(".wishlist-content, .card-links-row, .card-actions, .card-actions-inline, .content, .item-content, .buy-again-content, .renewed-actions-row, .smart-home-card-actions, .studio-card-actions, .brand-store-card-actions");
    }
    if (!host) host = card;
    if (host) host.appendChild(wrap);
  }

  function scanCards() {
    if (typeof document === "undefined" || !document.querySelectorAll) return;
    var cards = document.querySelectorAll(CARD_SELECTOR);
    Array.prototype.forEach.call(cards, function (card) {
      if (!card || card.nodeType !== 1) return;
      if (card.closest && card.closest(".em-compare-bar, .em-compare-modal")) return;
      if (card.closest && card.closest("[data-em-compare-enhanced]") && card.closest("[data-em-compare-enhanced]") !== card) return;
      if (card.getAttribute("data-em-compare-enhanced") === "true") return;
      if (/^(BUTTON|A|INPUT|IMG|OPTION|SELECT)$/.test(String(card.tagName || ""))) return;
      var id = extractProductId(card);
      if (!id) return;
      enhanceCard(card, id);
    });
  }

  function scheduleScan() {
    if (scanScheduled || suppressObserver) return;
    scanScheduled = true;
    var run = function () {
      scanScheduled = false;
      scanCards();
    };
    if (typeof global.requestAnimationFrame === "function") {
      global.requestAnimationFrame(run);
    } else {
      setTimeout(run, 0);
    }
  }

  function shouldSkipAutoEnhance() {
    try {
      var path = String((global.location && global.location.pathname) || "").toLowerCase();
      return /\/compare\.html$/.test(path);
    } catch (error) {
      return false;
    }
  }

  function handleDocumentClick(event) {
    var target = event && event.target;
    if (!target) return;

    var closeTrigger = closestMatch(target, "[data-em-compare-close]");
    if (closeTrigger) {
      closeModal();
      return;
    }
    var openTrigger = closestMatch(target, "[data-em-compare-open]");
    if (openTrigger) {
      openModal();
      return;
    }
    var toggle = closestMatch(target, TOGGLE_SELECTOR);
    if (toggle) {
      if (event.preventDefault) event.preventDefault();
      if (event.stopPropagation) event.stopPropagation();
      handleToggle(toggle);
      return;
    }
    var remove = closestMatch(target, "[data-em-compare-remove]");
    if (remove) {
      if (event.preventDefault) event.preventDefault();
      var removeId = remove.getAttribute("data-em-compare-remove");
      var result = getDefaultController().remove(removeId);
      if (result.removed) showToast(t("p97_compare_removed_toast", "Product removed from comparison."));
      if (!getDefaultController().getAll().length) closeModal();
      renderAll();
      return;
    }
    var clearBtn = closestMatch(target, "#emCompareClearAll");
    if (clearBtn) {
      getDefaultController().clear();
      state.barDismissed = true;
      closeModal();
      renderAll();
      return;
    }
    var dismissBtn = closestMatch(target, "#emCompareBarDismiss");
    if (dismissBtn) {
      state.barDismissed = true;
      renderBar();
      return;
    }
    var modalClose = closestMatch(target, "#emCompareModalClose");
    if (modalClose) {
      closeModal();
      return;
    }
    if (closestMatch(target, ".em-compare-modal__backdrop")) {
      closeModal();
      return;
    }
  }

  function handleDocumentKeydown(event) {
    if (!event) return;
    if (event.key === "Escape" && state.modalOpen) {
      event.preventDefault();
      closeModal();
    }
  }

  function init() {
    if (initialized || typeof document === "undefined") return;
    initialized = true;
    state.barDismissed = false;
    getDefaultController();
    renderBar();
    syncToggleButtons();
    if (!shouldSkipAutoEnhance()) scanCards();

    document.addEventListener("click", handleDocumentClick);
    document.addEventListener("keydown", handleDocumentKeydown);
    document.addEventListener("languageChanged", function () {
      renderAll();
      scanCards();
    });
    global.addEventListener && global.addEventListener("storage", function (event) {
      if (!event || event.key === STORAGE_KEY || event.key === null) {
        getDefaultController().load();
        renderAll();
      }
    });

    if (!shouldSkipAutoEnhance() && typeof MutationObserver !== "undefined" && document.body) {
      var observer = new MutationObserver(function () {
        if (!suppressObserver) scheduleScan();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  var api = {
    STORAGE_KEY: STORAGE_KEY,
    MAX_COMPARE_ITEMS: MAX_COMPARE_ITEMS,
    createController: createController,
    validateProduct: validateProduct,
    computeHighlights: computeHighlights,
    buildComparisonRows: buildComparisonRows,
    discountPercent: discountPercent,
    extractProductFromCard: extractProductFromCard,
    getItems: function () { return getDefaultController().getAll(); },
    isSelected: function (id) { return getDefaultController().isSelected(id); },
    toggleProduct: function (product) {
      var result = getDefaultController().toggle(product);
      if (result.ok) {
        state.barDismissed = false;
        renderAll();
      }
      return result;
    },
    removeProduct: function (id) {
      var result = getDefaultController().remove(id);
      if (!getDefaultController().getAll().length) closeModal();
      renderAll();
      return result;
    },
    clearAll: function () {
      var result = getDefaultController().clear();
      state.barDismissed = true;
      closeModal();
      renderAll();
      return result;
    },
    openModal: openModal,
    closeModal: closeModal,
    renderModal: renderModal,
    renderBar: renderBar,
    scanCards: scanCards,
    refresh: renderAll,
    init: init
  };

  global.ElectroMartCompareDrawer = api;
  global.ElectroMart = global.ElectroMart || {};
  global.ElectroMart.CompareDrawer = api;

  if (typeof document !== "undefined" && document && typeof document.addEventListener === "function") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else if (document.body) {
      init();
    }
  }
})(typeof window !== "undefined" ? window : globalThis);
