/* ElectroMart unified department hub engine (Computers & Parts, Laptops & Accessories, Printers & Parts). */
(function () {
  "use strict";

  var CART_STORAGE_KEY = "electromart_cart_v1";

  var DEPT_META = {
    computers: {
      title: "Computers & Parts",
      subtitle: "Shop desktops, processors, motherboards, RAM, SSDs, power supplies & PC components.",
      parts: [
        "All Computers & Parts",
        "Desktops & Workstations",
        "Processors & Motherboards",
        "RAM Memory",
        "Internal SSDs & Storage",
        "PSUs, UPS & Cabinets",
        "Peripherals & Monitors"
      ]
    },
    laptops: {
      title: "Laptops & Accessories",
      subtitle: "Explore creator, gaming & business laptops along with batteries, keyboards & adapters.",
      parts: [
        "All Laptops & Gear",
        "Laptops & Notebooks",
        "Laptop Batteries",
        "Laptop Keyboards",
        "Adapters & Chargers"
      ]
    },
    printers: {
      title: "Printers & Parts",
      subtitle: "Find laser, ink tank & multifunction printers plus genuine toner & ink cartridges.",
      parts: [
        "All Printers & Supplies",
        "Laser Printers",
        "Ink Tank & Inkjet Printers",
        "Toner & Cartridges"
      ]
    }
  };

  var PRICE_RANGES = {
    all: [0, Infinity],
    u1000: [0, 1000],
    "1k10k": [1000, 10000],
    "10k40k": [10000, 40000],
    over40k: [40000, Infinity]
  };

  var PRICE_LABELS = {
    all: "All Prices",
    u1000: "Under ₹1,000",
    "1k10k": "₹1,000 – ₹10,000",
    "10k40k": "₹10,000 – ₹40,000",
    over40k: "Above ₹40,000"
  };

  // Phase 60: i18n keys for the generated price facet labels (all 11 languages).
  var PRICE_LABEL_KEYS = {
    all: "dept_price_all",
    u1000: "dept_price_under_1k",
    "1k10k": "dept_price_1k_10k",
    "10k40k": "dept_price_10k_40k",
    over40k: "dept_price_over_40k"
  };

  // Phase 60: 24 cards per page keeps 600+ item catalogs fast to paint.
  var PAGE_SIZE = 24;

  function apiBase() {
    var cfg = window.__ELECTROMART_CONFIG__ || {};
    if (cfg.apiBaseUrl || cfg.PUBLIC_API_BASE_URL) {
      return String(cfg.apiBaseUrl || cfg.PUBLIC_API_BASE_URL).replace(/\/+$/, "");
    }
    var loc = window.location || {};
    if (loc.hostname === "127.0.0.1" || loc.hostname === "localhost" || loc.protocol === "file:") {
      return "http://localhost:4000/api";
    }
    return "/api";
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function currentLang() {
    try {
      return (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
    } catch (e) {
      return "en";
    }
  }

  // Translate a generated hub label, falling back to the English dictionary and
  // finally to the supplied inline default so the hub never renders a raw key.
  function t(key, fallback) {
    var lang = currentLang();
    var dict = window.EM_TRANSLATIONS || {};
    var value = (dict[lang] && dict[lang][key]) || (dict.en && dict.en[key]);
    return typeof value === "string" && value ? value : (fallback != null ? fallback : key);
  }

  function tpl(template, vars) {
    return String(template == null ? "" : template).replace(/\{(\w+)\}/g, function (match, name) {
      return vars && vars[name] != null ? String(vars[name]) : match;
    });
  }

  function deptTitle(dept) {
    return t("dept_title_" + dept, (DEPT_META[dept] || DEPT_META.computers).title);
  }

  function priceLabel(key) {
    return t(PRICE_LABEL_KEYS[key] || PRICE_LABEL_KEYS.all, PRICE_LABELS[key] || PRICE_LABELS.all);
  }

  function getTitle(p) {
    if (typeof window.getLocalizedTitle === "function") {
      try {
        var lang = currentLang();
        var localized = window.getLocalizedTitle(p, lang);
        if (localized) return localized;
      } catch (e) {}
    }
    if (p && typeof p.title === "string") return p.title;
    if (p && p.title && typeof p.title === "object") return p.title.en || Object.values(p.title)[0] || "";
    return (p && p.name) || "ElectroMart Product";
  }

  function priceVal(p) {
    return Number((p && (p.price || p.mrp || p.listPrice)) || 0);
  }

  function mrpVal(p) {
    var pr = priceVal(p);
    var raw = Number((p && (p.listPrice || p.mrp)) || 0);
    return raw > pr ? raw : Math.round(pr * 1.18);
  }

  function rupee(n) {
    return "₹" + Number(n || 0).toLocaleString("en-IN");
  }

  function imgSrc(p) {
    var src = (p && (p.image || p.img || p.imageUrl || p.thumbnail)) || "product-placeholder.svg";
    // Phase 65: legacy seed rows still point at this retired Unsplash photo (HTTP 404).
    return String(src).replace("photo-1517336714739-489689fd1ca8", "photo-1496181133206-80ce9b88a853");
  }

  function ratingVal(p) {
    var r = Number((p && (p.rating || p.stars || p.avgRating)) || 0);
    return r > 0 ? Math.min(5, r) : 4.2;
  }

  function renderStarsText(val) {
    var filled = Math.max(1, Math.min(5, Math.round(val)));
    return "★".repeat(filled) + "☆".repeat(5 - filled);
  }

  function inStock(p) {
    return p && p.inStock !== false && Number(p.stock) !== 0;
  }

  function normBrand(p) {
    var t = getTitle(p);
    if (window.EMCatalogBrands && typeof window.EMCatalogBrands.normalizeBrand === "function") {
      return window.EMCatalogBrands.normalizeBrand(p && p.brand, t);
    }
    return (p && p.brand) || "ElectroMart";
  }

  function searchableText(p) {
    var kw = Array.isArray(p && p.keywords) ? p.keywords.join(" ") : "";
    return (getTitle(p) + " " + (p && p.category || "") + " " + normBrand(p) + " " + kw).toLowerCase();
  }

  function isActiveItem(p) {
    return !p || !p.status || String(p.status).toLowerCase() === "active";
  }

  function deptMatch(p, dept) {
    if (!p || !isActiveItem(p)) return false;
    var s = searchableText(p);
    var cat = String(p.category || "").toLowerCase();
    var isProcessor = /\b(core\s+i[3579]|ryzen\s+[3579]|processor)\b/.test(s);
    var isPrinter = !isProcessor && (/\b(printer|printers|toner|cartridge|cartridges|printhead|ink|inkjet|laserjet|ecotank|pixma|neverstop)\b/.test(s)
      || cat.indexOf("printer") !== -1
      || cat.indexOf("cartridge") !== -1);

    // Shared laptop classifier: model families also count even when the upstream
    // category is a generic store/accessory bucket (e.g. "accessory" for Acer Aspire,
    // "asus-store" for TUF), while obvious accessories stay out.
    var laptopFamily = /\baspire\b|\bpredator\b|\bnitro\b|\bswift\b|\blegion\b|\bthinkbook\b|\btuf\b|\bstrix\b|\brog\b|\bprobook\b|\belitebook\b|\bvictus\b|\benvy\b|\bomen\b|\bsatellite\b/.test(s);
    var accessoryNoun = /mouse|keyboard|sleeve|backpack|\bbag\b|\bcover\b|\bcase\b|\bstand\b|cooling pad|\bdock\b|\bhub\b|charger|adapter/.test(s);
    var isLaptop = /laptop|notebook|thinkpad|ideapad|vivobook|zenbook|pavilion|inspiron|macbook|chromebook|latitude|vostro/.test(s)
      || cat.indexOf("laptop") !== -1
      || cat === "apple"
      || (laptopFamily && !accessoryNoun);

    if (dept === "printers") {
      return isPrinter;
    }
    if (dept === "laptops") {
      return isLaptop;
    }
    // computers
    if (isPrinter) return false;
    if (isLaptop) return false;
    if (/phone|smartphone|smartwatch|activity tracker|vr headset|virtual reality|smart tv|television|\bled\b.*\btv\b|soundbar|projector|earbud|headphone|bluetooth speaker/.test(s)) {
      return false;
    }
    return /desktop|assembled desktop|tower|workstation|barebone|motherboard|processor|\bcpu\b|\bgpu\b|graphics card|\bram\b|ddr[345]|\bssd\b|\bhdd\b|solid state|hard disk|nvme|smps|psu|power supply|80 plus|atx|cabinet|\bups\b|keyboard|mouse|monitor|barcode|scanner|cooler|fan|computer|seagate|western digital|corsair/.test(s)
      || /computer|desktop|adata|ant-esports|lapcare|assemble-desktop|external-hard-disks|barcode-scanner|computer-accessories/.test(cat);
  }

  function partMatch(p, part, dept) {
    if (!part || part.indexOf("All ") === 0) return true;
    var s = searchableText(p);
    var cat = String(p.category || "").toLowerCase();
    if (dept === "computers") {
      if (part === "Desktops & Workstations") return /desktop|tower|workstation|barebone|assemble-desktop/.test(s);
      if (part === "Processors & Motherboards") return /processor|core i|ryzen|motherboard|\bcpu\b/.test(s);
      if (part === "RAM Memory") return /\bram\b|ddr[345]|u-dimm|dimm|memory/.test(s);
      if (part === "Internal SSDs & Storage") return /\bssd\b|\bhdd\b|solid state|hard disk|nvme|storage/.test(s);
      if (part === "PSUs, UPS & Cabinets") return /\bpsu\b|smps|power supply|\bups\b|cabinet|cooler|fan/.test(s);
      if (part === "Peripherals & Monitors") return /keyboard|mouse|monitor|speaker|scanner|webcam|hub|cable/.test(s);
    }
    if (dept === "laptops") {
      if (part === "Laptops & Notebooks") return !/battery|keyboard|adaptor|adapter|charger/.test(cat + " " + getTitle(p).toLowerCase()) && /laptop|notebook|macbook|vivobook|zenbook|pavilion|thinkpad/.test(s);
      if (part === "Laptop Batteries") return /battery/.test(s);
      if (part === "Laptop Keyboards") return /keyboard/.test(s);
      if (part === "Adapters & Chargers") return /adaptor|adapter|charger/.test(s);
    }
    if (dept === "printers") {
      if (part === "Laser Printers") return /laserjet|laser|neverstop/.test(s);
      if (part === "Ink Tank & Inkjet Printers") return /ecotank|pixma|ink\s*tank|inkjet/.test(s);
      if (part === "Toner & Cartridges") return /toner|cartridge/.test(s);
    }
    return true;
  }

  // Phase 60 pure facet helpers — shared by the live hub and the regression
  // contract test so filtering, sorting and paging can never drift apart.

  function filterItems(items, state, dept) {
    var out = Array.isArray(items) ? items.slice() : [];
    var st = state || {};
    if (st.part) {
      out = out.filter(function (p) { return partMatch(p, st.part, dept); });
    }
    if (st.brand) {
      out = out.filter(function (p) { return normBrand(p) === st.brand; });
    }
    if (st.q) {
      var q = String(st.q).toLowerCase().trim();
      if (q) {
        out = out.filter(function (p) {
          return (searchableText(p) + " " + (p.sku || p.id || "")).toLowerCase().indexOf(q) !== -1;
        });
      }
    }
    var range = PRICE_RANGES[st.price] || PRICE_RANGES.all;
    out = out.filter(function (p) {
      var v = priceVal(p);
      return v >= range[0] && v < range[1];
    });
    if (Number(st.minRating) > 0) {
      out = out.filter(function (p) { return ratingVal(p) >= Number(st.minRating); });
    }
    return out;
  }

  function sortItems(items, sort) {
    var out = Array.isArray(items) ? items.slice() : [];
    if (sort === "price_asc") {
      out.sort(function (a, b) { return priceVal(a) - priceVal(b); });
    } else if (sort === "price_desc") {
      out.sort(function (a, b) { return priceVal(b) - priceVal(a); });
    } else if (sort === "rating") {
      out.sort(function (a, b) { return ratingVal(b) - ratingVal(a); });
    }
    return out;
  }

  function paginate(items, page, pageSize) {
    var list = Array.isArray(items) ? items : [];
    var size = Math.max(1, Number(pageSize) || PAGE_SIZE);
    var total = list.length;
    var totalPages = Math.max(1, Math.ceil(total / size));
    var current = Math.min(Math.max(1, Number(page) || 1), totalPages);
    var startIndex = (current - 1) * size;
    var pageItems = list.slice(startIndex, startIndex + size);
    return {
      items: pageItems,
      total: total,
      totalPages: totalPages,
      page: current,
      start: total ? startIndex + 1 : 0,
      end: startIndex + pageItems.length
    };
  }

  // Live brand counts stay visible while another brand is selected so users can
  // switch facets without losing the rest of the department.
  function brandFacetCounts(items, state, dept) {
    var st = state || {};
    var base = filterItems(items, {
      part: st.part,
      q: st.q,
      price: st.price,
      minRating: st.minRating
    }, dept);
    var counts = {};
    base.forEach(function (p) {
      var b = normBrand(p);
      counts[b] = (counts[b] || 0) + 1;
    });
    return counts;
  }

  function pageWindow(current, totalPages) {
    var pages = [];
    if (totalPages <= 7) {
      for (var i = 1; i <= totalPages; i += 1) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (current > 4) pages.push("…");
    var from = Math.max(2, current - 1);
    var to = Math.min(totalPages - 1, current + 1);
    for (var n = from; n <= to; n += 1) pages.push(n);
    if (current < totalPages - 3) pages.push("…");
    pages.push(totalPages);
    return pages;
  }

  function loadCartMap() {
    try {
      var raw = localStorage.getItem(CART_STORAGE_KEY);
      if (!raw) return {};
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        var normalized = {};
        parsed.forEach(function (entry) {
          if (entry && entry.id != null) {
            var k = String(entry.id);
            normalized[k] = (normalized[k] || 0) + Math.max(1, Number(entry.qty || entry.quantity || 1));
          }
        });
        return normalized;
      }
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (e) {
      return {};
    }
  }

  function addCart(p, btn) {
    var id = String((p && (p.id || p.sku)) || "").trim();
    if (!id) return;
    try {
      var cart = loadCartMap();
      cart[id] = (Number(cart[id]) || 0) + 1;
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      var total = Object.values(cart).reduce(function (sum, qty) { return sum + Number(qty || 0); }, 0);
      var cartCountEl = document.getElementById("cartCount");
      if (cartCountEl) cartCountEl.textContent = String(total);
      try {
        window.dispatchEvent(new CustomEvent("electromart:cartUpdated", { detail: { productId: id, total: total } }));
      } catch (evtErr) {}
    } catch (e) {}

    if (btn) {
      var orig = btn.dataset.origLabel || btn.textContent;
      btn.dataset.origLabel = orig;
      btn.classList.add("added");
      btn.textContent = t("dept_added_to_cart", "✓ Added to Cart");
      setTimeout(function () {
        btn.classList.remove("added");
        btn.textContent = orig;
      }, 1400);
    }
  }

  function readInitialQueryState(dept) {
    var params = new URLSearchParams((window.location && window.location.search) || "");
    var meta = DEPT_META[dept] || DEPT_META.computers;
    var reqPart = params.get("part") || "";
    var matchedPart = "";
    if (reqPart) {
      meta.parts.forEach(function (part) {
        if (part.toLowerCase() === reqPart.toLowerCase()) matchedPart = part;
      });
    }
    return {
      brand: params.get("brand") || "",
      part: matchedPart,
      q: params.get("q") || params.get("search") || params.get("filter") || "",
      price: PRICE_RANGES[params.get("price")] ? params.get("price") : "all",
      minRating: Number(params.get("rating") || 0) || 0,
      sort: params.get("sort") || "featured",
      page: Math.max(1, Number(params.get("page") || 1) || 1)
    };
  }

  function render(root, dept, items, stateOverride) {
    var meta = DEPT_META[dept] || DEPT_META.computers;
    var list = (Array.isArray(items) ? items : []).filter(function (p) { return deptMatch(p, dept); });

    var initState = stateOverride || readInitialQueryState(dept);
    var state = {
      dept: dept,
      brand: initState.brand || "",
      part: initState.part || "",
      price: initState.price || "all",
      minRating: initState.minRating || 0,
      q: initState.q || "",
      sort: initState.sort || "featured",
      page: Math.max(1, Number(initState.page) || 1),
      list: list
    };

    root.innerHTML =
      '<div class="dept-hero">' +
        '<div class="dept-hero-copy">' +
          '<div class="dept-breadcrumb"><a href="index.html">Home</a> &rsaquo; ' + escapeHtml(deptTitle(dept)) + "</div>" +
          "<h1>" + escapeHtml(deptTitle(dept)) + "</h1>" +
          '<p class="dept-hero-sub">' + escapeHtml(meta.subtitle) + "</p>" +
        "</div>" +
        '<div class="dept-count" id="emTotal">' + escapeHtml(tpl(t("dept_items_count", "{count} items"), { count: list.length })) + "</div>" +
      "</div>" +
      '<aside class="dept-sidebar-rail" aria-label="' + escapeHtml(t("dept_filter_category", "Category")) + '">' +
        '<section class="dept-brand-strip dept-rail-section" id="emBrandStrip" aria-label="' + escapeHtml(t("dept_filter_shop_by_brand", "Shop by Brand")) + '">' +
          '<span class="dept-brand-strip-label">' + escapeHtml(t("dept_filter_shop_by_brand", "Shop by Brand")) + "</span>" +
          '<div class="dept-brand-list" id="emBrandGrid"></div>' +
        "</section>" +
        '<div class="dept-rail-section">' +
          "<h2>" + escapeHtml(t("dept_filter_category", "Category")) + "</h2>" +
          '<div class="dept-parts-grid" id="emPartsGrid"></div>' +
        "</div>" +
        '<div class="dept-rail-section">' +
          "<h4>" + escapeHtml(t("dept_filter_price", "Price")) + "</h4>" +
          '<div class="dept-price-list" id="emPrice"></div>' +
        "</div>" +
        '<div class="dept-rail-section">' +
          "<h4>" + escapeHtml(t("dept_filter_rating", "Avg. Customer Review")) + "</h4>" +
          '<div class="dept-rating-list" id="emRatingGrid"></div>' +
        "</div>" +
        '<div class="dept-rail-section">' +
          "<h4>" + escapeHtml(t("dept_filter_shop_other", "Shop Other Departments")) + "</h4>" +
          '<div class="dept-rail-links">' +
            '<a href="computers.html">' + escapeHtml(t("dept_title_computers", "Computers & Parts")) + "</a>" +
            '<a href="laptops.html">' + escapeHtml(t("dept_title_laptops", "Laptops & Accessories")) + "</a>" +
            '<a href="printers.html">' + escapeHtml(t("dept_title_printers", "Printers & Parts")) + "</a>" +
            '<a href="pc-builder.html">PC Builder &amp; Custom PC</a>' +
          "</div>" +
        "</div>" +
      "</aside>" +
      '<div class="dept-main-col">' +
        '<section class="dept-toolbar" id="emToolbar">' +
          '<input id="emSearch" class="dept-search" type="search" value="' + escapeHtml(state.q) + '" placeholder="' + escapeHtml(tpl(t("dept_filter_search_placeholder", "Search in {dept}…"), { dept: deptTitle(dept) })) + '" aria-label="' + escapeHtml(tpl(t("dept_filter_search_placeholder", "Search in {dept}…"), { dept: deptTitle(dept) })) + '">' +
          '<div class="dept-active-chips" id="emChips"></div>' +
        "</section>" +
        '<section class="dept-results-bar" id="emResultsBar">' +
          '<div class="dept-result-count" id="emCount" aria-live="polite"></div>' +
          '<label class="dept-sort">' + escapeHtml(t("dept_sort_label", "Sort by")) + ' <select id="emSort">' +
            '<option value="featured">' + escapeHtml(t("dept_sort_featured", "Featured")) + "</option>" +
            '<option value="price_asc">' + escapeHtml(t("dept_sort_price_asc", "Price: Low to High")) + "</option>" +
            '<option value="price_desc">' + escapeHtml(t("dept_sort_price_desc", "Price: High to Low")) + "</option>" +
            '<option value="rating">' + escapeHtml(t("dept_sort_rating", "Avg. Customer Review")) + "</option>" +
          "</select></label>" +
        "</section>" +
        '<section class="dept-products-grid" id="emProductsGrid" aria-live="polite"></section>' +
        '<nav class="dept-pagination" id="emPagination" aria-label="' + escapeHtml(t("dept_pagination_label", "Pagination")) + '"></nav>' +
      "</div>";

    var bg = root.querySelector("#emBrandGrid");
    var pg = root.querySelector("#emPartsGrid");
    var rg = root.querySelector("#emRatingGrid");
    var prWrap = root.querySelector("#emPrice");
    var g = root.querySelector("#emProductsGrid");
    var pageNav = root.querySelector("#emPagination");
    var countEl = root.querySelector("#emCount");
    var searchEl = root.querySelector("#emSearch");
    var sortEl = root.querySelector("#emSort");
    if (sortEl) sortEl.value = state.sort;

    function renderBrands() {
      if (!bg) return;
      var counts = brandFacetCounts(state.list, state, dept);
      bg.innerHTML = "";
      Object.keys(counts).sort(function (a, b) { return a.localeCompare(b); }).forEach(function (b) {
        var label = document.createElement("label");
        label.className = "dept-brand-checkbox" + (state.brand === b ? " active" : "");
        label.innerHTML =
          '<input type="checkbox" value="' + escapeHtml(b) + '"' + (state.brand === b ? " checked" : "") + ">" +
          '<span class="dept-brand-name">' + escapeHtml(b) + "</span>" +
          '<span class="dept-count-pill">' + counts[b] + "</span>";
        var box = label.querySelector("input");
        if (box) {
          box.onchange = function () {
            state.brand = state.brand === b ? "" : b;
            state.page = 1;
            syncControls();
            apply();
          };
        }
        bg.appendChild(label);
      });
    }

    meta.parts.forEach(function (part) {
      var isAll = part.indexOf("All ") === 0;
      var count = isAll ? list.length : list.filter(function (p) { return partMatch(p, part, dept); }).length;
      if (!isAll && count === 0) return;
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dept-part-card" + ((isAll && !state.part) || state.part === part ? " active" : "");
      btn.dataset.part = isAll ? "" : part;
      btn.innerHTML = "<span>" + escapeHtml(part) + '</span><span class="dept-count-pill">' + count + "</span>";
      btn.onclick = function () {
        state.part = isAll ? "" : (state.part === part ? "" : part);
        state.page = 1;
        syncControls();
        apply();
      };
      pg.appendChild(btn);
    });

    [4, 3].forEach(function (minR) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "dept-filter-stars" + (state.minRating === minR ? " active" : "");
      btn.dataset.rating = String(minR);
      btn.innerHTML = '<span class="stars-gold">' + renderStarsText(minR) + "</span> <span>" + escapeHtml(t("dept_filter_rating_up", "& Up")) + "</span>";
      btn.onclick = function () {
        state.minRating = state.minRating === minR ? 0 : minR;
        state.page = 1;
        syncControls();
        apply();
      };
      rg.appendChild(btn);
    });

    Object.keys(PRICE_RANGES).forEach(function (k) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "dept-price-pill" + (state.price === k ? " active" : "");
      b.dataset.price = k;
      b.textContent = priceLabel(k);
      b.onclick = function () {
        state.price = k;
        state.page = 1;
        syncControls();
        apply();
      };
      prWrap.appendChild(b);
    });

    if (searchEl) {
      searchEl.oninput = function (e) {
        state.q = e.target.value;
        state.page = 1;
        apply();
      };
    }
    if (sortEl) {
      sortEl.onchange = function (e) {
        state.sort = e.target.value;
        state.page = 1;
        apply();
      };
    }

    function syncControls() {
      renderBrands();
      [].forEach.call(pg.querySelectorAll(".dept-part-card"), function (el) {
        el.classList.toggle("active", el.dataset.part === state.part);
      });
      [].forEach.call(rg.querySelectorAll(".dept-filter-stars"), function (el) {
        el.classList.toggle("active", Number(el.dataset.rating) === state.minRating);
      });
      [].forEach.call(prWrap.querySelectorAll(".dept-price-pill"), function (el) {
        el.classList.toggle("active", el.dataset.price === state.price);
      });
    }

    function resetAll() {
      state.brand = "";
      state.part = "";
      state.q = "";
      state.price = "all";
      state.minRating = 0;
      state.sort = "featured";
      state.page = 1;
      if (searchEl) searchEl.value = "";
      if (sortEl) sortEl.value = "featured";
      syncControls();
      apply();
    }

    function goToPage(page) {
      state.page = page;
      apply();
    }

    function renderPagination(pageData) {
      if (!pageNav) return;
      pageNav.innerHTML = "";
      if (pageData.totalPages <= 1) {
        pageNav.hidden = true;
        return;
      }
      pageNav.hidden = false;

      var prev = document.createElement("button");
      prev.type = "button";
      prev.className = "dept-page-btn dept-page-prev";
      prev.textContent = "‹ " + t("dept_pagination_prev", "Previous");
      prev.disabled = pageData.page <= 1;
      prev.onclick = function () { goToPage(pageData.page - 1); };
      pageNav.appendChild(prev);

      pageWindow(pageData.page, pageData.totalPages).forEach(function (entry) {
        if (entry === "…") {
          var gap = document.createElement("span");
          gap.className = "dept-page-gap";
          gap.textContent = "…";
          pageNav.appendChild(gap);
          return;
        }
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "dept-page-btn dept-page-num" + (entry === pageData.page ? " active" : "");
        btn.textContent = String(entry);
        btn.setAttribute("aria-current", entry === pageData.page ? "page" : "false");
        btn.onclick = function () { goToPage(entry); };
        pageNav.appendChild(btn);
      });

      var next = document.createElement("button");
      next.type = "button";
      next.className = "dept-page-btn dept-page-next";
      next.textContent = t("dept_pagination_next", "Next") + " ›";
      next.disabled = pageData.page >= pageData.totalPages;
      next.onclick = function () { goToPage(pageData.page + 1); };
      pageNav.appendChild(next);

      var label = document.createElement("span");
      label.className = "dept-page-label";
      label.textContent = tpl(t("dept_pagination_page", "Page {page} of {pages}"), {
        page: pageData.page,
        pages: pageData.totalPages
      });
      pageNav.appendChild(label);
    }

    function apply() {
      var out = filterItems(state.list, state, dept);
      out = sortItems(out, state.sort);
      var pageData = paginate(out, state.page, PAGE_SIZE);
      state.page = pageData.page;

      var title = deptTitle(dept);
      if (countEl) {
        countEl.textContent = pageData.total
          ? tpl(t("dept_results_range", "{start}–{end} of {total} results for {dept}"), {
            start: pageData.start,
            end: pageData.end,
            total: pageData.total,
            dept: title
          })
          : tpl(t("dept_results_zero", "No results for {dept}"), { dept: title });
      }

      var chips = root.querySelector("#emChips");
      if (chips) {
        chips.innerHTML = "";
        function addChip(chipLabel, clearFn) {
          var c = document.createElement("button");
          c.type = "button";
          c.className = "dept-chip";
          c.textContent = chipLabel + " ×";
          c.onclick = function () {
            clearFn();
            state.page = 1;
            syncControls();
            apply();
          };
          chips.appendChild(c);
        }
        if (state.brand) addChip(state.brand, function () { state.brand = ""; });
        if (state.part) addChip(state.part, function () { state.part = ""; });
        if (state.minRating > 0) {
          addChip(state.minRating + "★ " + t("dept_filter_rating_up", "& Up"), function () { state.minRating = 0; });
        }
        if (state.q) addChip('"' + state.q + '"', function () { state.q = ""; if (searchEl) searchEl.value = ""; });
        if (state.price !== "all") addChip(priceLabel(state.price), function () { state.price = "all"; });
        if (chips.children.length) {
          var cl = document.createElement("button");
          cl.type = "button";
          cl.className = "dept-clear-all";
          cl.textContent = t("dept_filter_clear_all", "Clear all");
          cl.onclick = resetAll;
          chips.appendChild(cl);
        }
      }

      renderBrands();
      renderPagination(pageData);
      draw(g, pageData.items);
      root._emState = {
        brand: state.brand,
        part: state.part,
        price: state.price,
        minRating: state.minRating,
        q: state.q,
        sort: state.sort,
        page: state.page
      };
    }

    apply();
  }

  function draw(g, items) {
    g.innerHTML = "";
    if (!items.length) {
      g.innerHTML =
        '<div class="dept-empty-state"><strong>' + escapeHtml(t("dept_no_results_title", "No matching products found")) + "</strong>" +
        "<p>" + escapeHtml(t("dept_no_results_hint", "Try clearing a filter or searching for another item.")) + "</p></div>";
      return;
    }

    items.forEach(function (p) {
      var pr = priceVal(p);
      var mrp = mrpVal(p);
      var pct = mrp > pr ? Math.max(5, Math.round(((mrp - pr) / mrp) * 100)) : 15;
      var title = getTitle(p);
      var r = ratingVal(p);
      var pid = encodeURIComponent(p.id || p.sku || "");
      var href = "product-detail.html?id=" + pid;
      var available = inStock(p);

      var card = document.createElement("article");
      card.className = "dept-product-card";
      card.innerHTML =
        '<a class="dept-img-box" href="' + href + '">' +
          '<img alt="' + escapeHtml(title) + '" src="' + escapeHtml(imgSrc(p)) + '" loading="lazy" onerror="this.onerror=null;this.src=\'product-placeholder.svg\';" decoding="async" width="300" height="300">' +
        "</a>" +
        '<span class="dept-brand-badge">' + escapeHtml(normBrand(p)) + "</span>" +
        '<a class="dept-title-link" href="' + href + '" title="' + escapeHtml(title) + '">' + escapeHtml(title) + "</a>" +
        '<div class="dept-stars" aria-label="Rated ' + r.toFixed(1) + ' out of 5">' +
          "<span>" + renderStarsText(r) + "</span>" +
          '<span class="dept-rating">' + r.toFixed(1) + "</span>" +
        "</div>" +
        '<span class="dept-deal-badge">' + escapeHtml(t("dept_deal_badge", "Limited time deal")) + "</span>" +
        '<div class="dept-price-row">' +
          '<span class="dept-price">' + rupee(pr) + "</span>" +
          '<span class="dept-mrp">' + rupee(mrp) + "</span>" +
          '<span class="dept-off">(' + pct + "% off)</span>" +
        "</div>" +
        '<span class="dept-stock">' + escapeHtml(available ? t("dept_in_stock", "In Stock") : t("dept_out_of_stock", "Temporarily out of stock")) + "</span>" +
        '<div class="dept-free">' + escapeHtml(t("dept_free_delivery", "FREE Delivery by ElectroMart")) + "</div>" +
        '<button type="button" class="btn-dept-cart">' + escapeHtml(t("dept_add_to_cart", "Add to Cart")) + "</button>";

      var addBtn = card.querySelector(".btn-dept-cart");
      addBtn.onclick = function () {
        addCart(p, addBtn);
      };
      g.appendChild(card);
    });
  }

  var FALLBACK_PRINTERS = [
    { id: "201", name: "Epson EcoTank L3250 All-in-One Ink Tank Wi-Fi Printer", brand: "Epson", category: "epson-printer", price: 15999, listPrice: 18999, rating: 4.5, stock: 12, image: "https://images.unsplash.com/photo-1612817159949-195b6eb9e31a?auto=format&fit=crop&w=900&q=80" },
    { id: "202", name: "HP LaserJet Pro MFP 4104 Monochrome Laser Printer", brand: "HP", category: "all-printer", price: 28999, listPrice: 33999, rating: 4.7, stock: 8, image: "https://images.unsplash.com/photo-1622434641406-a158123450f9?auto=format&fit=crop&w=900&q=80" },
    { id: "203", name: "Canon PIXMA G3770 All-in-One Ink Tank Printer", brand: "Canon", category: "all-printer", price: 18499, listPrice: 21499, rating: 4.4, stock: 10, image: "https://images.unsplash.com/photo-1612815154858-60aa4c59eaa6?auto=format&fit=crop&w=900&q=80" },
    { id: "204", name: "HP 12A Compatible Black Laser Toner Cartridge", brand: "HP", category: "all-cartridge", price: 1049, listPrice: 1399, rating: 4.3, stock: 25, image: "https://images.unsplash.com/photo-1612810806695-30f7a8258391?auto=format&fit=crop&w=900&q=80" }
  ];

  // Phase 64: department hubs share one short-lived catalog snapshot through
  // sessionStorage, so hopping computers -> laptops -> printers paints the whole
  // 751-product catalog instantly without a second network round-trip.
  var CATALOG_CACHE_KEY = "electromart_hub_catalog_v1";
  var CATALOG_CACHE_TTL_MS = 30 * 60 * 1000;
  var memoryCatalogCache = null;

  function readCatalogCache() {
    if (Array.isArray(memoryCatalogCache) && memoryCatalogCache.length) {
      return memoryCatalogCache;
    }
    if (typeof sessionStorage === "undefined") return null;
    try {
      var raw = sessionStorage.getItem(CATALOG_CACHE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      var items = parsed && Array.isArray(parsed.items) ? parsed.items : null;
      if (!items || !items.length) return null;
      if (parsed.savedAt && (Date.now() - Number(parsed.savedAt)) > CATALOG_CACHE_TTL_MS) {
        sessionStorage.removeItem(CATALOG_CACHE_KEY);
        return null;
      }
      memoryCatalogCache = items;
      return items;
    } catch (e) {
      return null;
    }
  }

  function writeCatalogCache(items) {
    if (!Array.isArray(items) || !items.length) return;
    memoryCatalogCache = items;
    if (typeof sessionStorage === "undefined") return;
    try {
      sessionStorage.setItem(CATALOG_CACHE_KEY, JSON.stringify({
        savedAt: Date.now(),
        items: items
      }));
    } catch (e) {
      // Quota or private-mode failures must never break the hub.
    }
  }

  function init(dept) {
    dept = String(dept || "computers").toLowerCase();
    // Phase 66: remember the active department so a live language switch can
    // re-render every generated hub label/card without a page reload.
    window.EM_DEPARTMENT_SLUG = dept;
    var root = document.querySelector(".dept-hub") || document.querySelector("main") || document.body;
    var localCatalog = Array.isArray(window.EM_CATALOG) ? window.EM_CATALOG.slice() : [];
    if (dept === "printers" && !localCatalog.some(function (p) { return deptMatch(p, "printers"); })) {
      localCatalog = localCatalog.concat(FALLBACK_PRINTERS);
    }

    // Synchronous initial paint from catalog so the page never stalls on a loading screen
    if (localCatalog.length) {
      render(root, dept, localCatalog);
    }

    // A warm session cache is authoritative for the next 30 minutes: paint and stop.
    var cachedCatalog = readCatalogCache();
    if (cachedCatalog && cachedCatalog.length) {
      render(root, dept, cachedCatalog, root._emState);
      return;
    }

    if (typeof fetch !== "function") return;
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 6000) : null;

    fetch(apiBase() + "/products", controller ? { signal: controller.signal } : undefined)
      .then(function (r) { return r.json(); })
      .then(function (d) {
        if (timer) clearTimeout(timer);
        var items = Array.isArray(d) ? d : (d && (d.products || d.items)) || [];
        if (items.length) {
          writeCatalogCache(items);
          render(root, dept, items, root._emState);
        } else if (!root.querySelector("#emProductsGrid")) {
          render(root, dept, localCatalog);
        }
      })
      .catch(function () {
        if (timer) clearTimeout(timer);
        if (!root.querySelector("#emProductsGrid")) {
          render(root, dept, localCatalog);
        }
      });
  }

  window.EMInitDepartmentHub = init;
  window.EMRefreshDepartmentHub = function () {
    var slug = window.EM_DEPARTMENT_SLUG;
    if (slug) init(slug);
  };
  window.ElectroMartDepartmentHub = {
    init: init,
    deptMatch: deptMatch,
    partMatch: partMatch,
    addCart: addCart,
    PAGE_SIZE: PAGE_SIZE,
    readCatalogCache: readCatalogCache,
    writeCatalogCache: writeCatalogCache,
    CATALOG_CACHE_KEY: CATALOG_CACHE_KEY,
    filterItems: filterItems,
    sortItems: sortItems,
    paginate: paginate,
    brandFacetCounts: brandFacetCounts,
    render: render
  };
})();
