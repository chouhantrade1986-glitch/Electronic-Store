// Pages can opt into the shared search pattern with shared-search.css/shared-search.js.
// This script upgrades existing header search forms and injects one when a page has no header search.
(function initElectroMartSharedSearch() {
  const SEARCH_HISTORY_STORAGE_KEY = "electromart_search_history_v1";
  const CATALOG_STORAGE_KEY = "electromart_catalog_v1";
  const API_BASE_URL = (() => {
    const { protocol, hostname, port } = window.location;
    if (protocol === "file:" || hostname === "localhost" || hostname === "127.0.0.1") {
      return "http://localhost:4000/api";
    }
    const origin = `${protocol}//${hostname}${port ? `:${port}` : ""}`;
    return `${origin}/api`;
  })();
  const inrFormatter = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
  });
  const DEFAULT_CATALOG_ORDER = ["computer", "laptop", "components", "printer", "audio", "mobile"];
  const P100_TRENDING_QUERIES = [
    "gaming laptop",
    "wireless headphones",
    "smartphones under 20000",
    "mechanical keyboard",
    "4k smart tv",
    "smartwatch"
  ];

  let fetchedCatalog = false;
  let fetchPromise = null;

  function loadSearchHistory() {
    try {
      const raw = localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.map((item) => String(item).trim()).filter(Boolean)
        : [];
    } catch (error) {
      return [];
    }
  }

  function saveSearchHistory(entries) {
    try {
      const unique = Array.from(
        new Set(entries.map((item) => String(item).trim()).filter(Boolean))
      );
      localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, JSON.stringify(unique.slice(0, 6)));
    } catch (error) {
      return;
    }
  }

  function rememberSearchQuery(query) {
    const value = String(query || "").trim();
    if (!value) {
      return;
    }
    saveSearchHistory([value, ...loadSearchHistory()]);
  }

  function removeSearchHistoryItem(query) {
    const value = String(query || "").trim();
    if (!value) {
      return;
    }
    const history = loadSearchHistory();
    const updated = history.filter((item) => item.toLowerCase() !== value.toLowerCase());
    saveSearchHistory(updated);
  }

  function normalizeImageUrl(value) {
    const raw = String(value || "").trim();
    if (!raw) {
      return "";
    }
    if (raw.startsWith("/") || raw.startsWith("blob:") || raw.startsWith("data:")) {
      return raw;
    }
    if (/^https?:\/\//i.test(raw)) {
      return raw;
    }
    if (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(raw)) {
      return `https://${raw}`;
    }
    return raw;
  }

  function loadCatalogMap() {
    try {
      const raw = localStorage.getItem(CATALOG_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return typeof parsed === "object" && parsed ? parsed : {};
    } catch (error) {
      return {};
    }
  }

  function saveCatalogMap(catalogMap) {
    try {
      localStorage.setItem(CATALOG_STORAGE_KEY, JSON.stringify(catalogMap));
    } catch (error) {
      return;
    }
  }

  function cacheCatalogProducts(products) {
    if (!Array.isArray(products) || !products.length) {
      return;
    }
    const next = loadCatalogMap();
    let changed = false;
    products.forEach((product) => {
      if (!product || !product.id) {
        return;
      }
      const key = String(product.id).trim();
      if (!key) {
        return;
      }
      const existing = next[key] || {};
      next[key] = {
        ...existing,
        ...product,
        id: key,
        name: product.name || existing.name || `Product #${key}`,
        brand: product.brand || existing.brand || "Generic",
        category: product.category || existing.category || "accessory",
        price: Number(product.price ?? existing.price ?? 0),
        listPrice: Number(product.listPrice ?? existing.listPrice ?? product.price ?? 0),
        rating: Number(product.rating ?? existing.rating ?? 0),
        image: normalizeImageUrl(product.image || existing.image || "")
      };
      changed = true;
    });
    if (changed) {
      saveCatalogMap(next);
    }
  }

  const SEARCH_LANGUAGES = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
  const CATEGORY_ALIASES = {
    accessories: "accessory",
    computers: "computer",
    mobiles: "mobile",
    laptops: "laptop",
    printers: "printer"
  };

  function normalizeCategorySlug(value) {
    const raw = String(value || "")
      .toLowerCase()
      .trim()
      .replace(/&/g, " and ")
      .replace(/[|]+/g, "-")
      .replace(/[\s_]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
    return CATEGORY_ALIASES[raw] || raw;
  }

  function collectProductSearchText(item) {
    const product = item && typeof item === "object" ? item : {};
    const values = [];
    const push = (value) => {
      if (typeof value === "string" && value.trim()) values.push(value);
    };
    SEARCH_LANGUAGES.forEach((lang) => {
      if (product.title && typeof product.title === "object") push(product.title[lang]);
      if (product.nameI18n && typeof product.nameI18n === "object") push(product.nameI18n[lang]);
    });
    if (product.title && typeof product.title === "object") {
      Object.values(product.title).forEach(push);
    }
    if (product.nameI18n && typeof product.nameI18n === "object") {
      Object.values(product.nameI18n).forEach(push);
    }
    push(product.name);
    push(product.brand);
    push(product.category);
    push(normalizeCategorySlug(product.category));
    push(categoryLabel(product.category || ""));
    push(product.sku);
    push(product.id);
    return values.join(" ").toLowerCase();
  }

  function productMatchesSearch(item, query) {
    const needle = String(query || "").trim().toLowerCase();
    if (!needle) return true;
    return collectProductSearchText(item).includes(needle);
  }

  function categoryLabel(value) {
    const normalized = normalizeCategorySlug(value);
    const knownLabels = {
      all: "All Categories",
      computer: "Computers & Desktops",
      laptop: "Laptops & Accessories",
      components: "Components & Parts (RAM, SSD, GPU)",
      printer: "Printers & Cartridges",
      audio: "Audio & Headphones",
      mobile: "Mobile Accessories"
    };
    if (knownLabels[normalized]) {
      return knownLabels[normalized];
    }
    return (
      normalized
        .replace(/[-_]+/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .replace(/\b\w/g, (ch) => ch.toUpperCase()) || "Products"
    );
  }

  function getSearchCatalogOptions() {
    return ["all", ...DEFAULT_CATALOG_ORDER];
  }

  function buildCatalogOptionsMarkup(selectedValue = "all") {
    const normalizedSelected = normalizeCategorySlug(selectedValue) || "all";
    return getSearchCatalogOptions()
      .map((value) => {
        const selected = value === normalizedSelected ? ' selected="selected"' : "";
        return `<option value="${escapeHtml(value)}"${selected}>${escapeHtml(categoryLabel(value))}</option>`;
      })
      .join("");
  }

  function money(value) {
    return inrFormatter.format(Number(value || 0));
  }

  function getSearchTranslation(key, fallback, values = {}) {
    const currentLang = String(
      localStorage.getItem("electromart_lang_v1") ||
      localStorage.getItem("electromart_lang") ||
      "en"
    ).toLowerCase();
    const dictionaries = window.EM_TRANSLATIONS || window.TRANSLATIONS || {};
    let translated = dictionaries[currentLang]?.[key] || fallback;
    Object.entries(values).forEach(([name, value]) => {
      translated = translated.replaceAll(`{${name}}`, String(value));
    });
    return translated;
  }

  function getLocalizedCategoryLabel(value) {
    const keyByCategory = {
      computer: "computers",
      laptop: "laptops",
      printer: "printers",
      audio: "audio_headphones",
      mobile: "mobiles",
      accessory: "accessories"
    };
    const normalized = normalizeCategorySlug(value);
    const key = keyByCategory[normalized];
    return key ? getSearchTranslation(key, categoryLabel(value)) : categoryLabel(value);
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeRegExp(value) {
    return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function highlightQuery(text, query) {
    const raw = String(text || "");
    const cleanQuery = String(query || "").trim();
    if (!cleanQuery) {
      return escapeHtml(raw);
    }

    const matcher = new RegExp(`(${escapeRegExp(cleanQuery)})`, "ig");
    const parts = raw.split(matcher);
    if (parts.length === 1) {
      return escapeHtml(raw);
    }

    return parts
      .map((part, index) => (index % 2 === 1 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part)))
      .join("");
  }

  function renderSuggestionItem(item, query) {
    let media = "";
    if (item.type === "product" && item.image) {
      media = `
        <span class="suggestion-media suggestion-thumb" aria-hidden="true">
          <img src="${escapeHtml(item.image)}" alt="" loading="lazy" decoding="async" width="40" height="40">
        </span>
      `;
    } else if (item.type === "history") {
      media = `<span class="suggestion-media suggestion-clock" aria-hidden="true">🕒</span>`;
    } else if (item.type === "trending") {
      media = `<span class="suggestion-media suggestion-icon suggestion-trending" aria-hidden="true">🔥</span>`;
    } else {
      media = `<span class="suggestion-media suggestion-icon suggestion-icon--${escapeHtml(item.type)}" aria-hidden="true">🔍</span>`;
    }

    const kicker = item.kicker
      ? `<span class="suggestion-kicker">${escapeHtml(item.kicker)}</span>`
      : "";
    const meta = item.meta
      ? `<span class="suggestion-meta">${highlightQuery(item.meta, query)}</span>`
      : "";
    const productDetails = item.type === "product"
      ? `<span class="suggestion-product-details">
          ${item.ratingText ? `<span class="suggestion-rating" aria-label="${escapeHtml(item.ratingLabel || item.ratingText)}">★ ${escapeHtml(item.ratingText)}</span>` : ""}
          ${item.categoryText ? `<span class="suggestion-category" aria-label="${escapeHtml(item.categoryLabel || item.categoryText)}">${escapeHtml(item.categoryText)}</span>` : ""}
        </span>`
      : "";
    const trailingBits = [];
    if (item.priceText) {
      trailingBits.push(`<span class="suggestion-price">${escapeHtml(item.priceText)}</span>`);
    }
    if (item.action) {
      trailingBits.push(`<span class="suggestion-action">${escapeHtml(item.action)}</span>`);
    }
    if (item.type === "history") {
      const removeTitle = escapeHtml(item.removeTitle || "Delete from search history");
      const removeAria = escapeHtml(item.removeAria || `Delete ${item.value} from search history`);
      trailingBits.push(`<span class="suggestion-remove-btn" role="button" tabindex="0" title="${removeTitle}" aria-label="${removeAria}" data-remove-history="${escapeHtml(item.value)}">&times;</span>`);
    }
    const trailing = trailingBits.length
      ? `<span class="suggestion-trailing">${trailingBits.join("")}</span>`
      : "";

    const categoryAttr = item.category ? ` data-suggestion-category="${escapeHtml(item.category)}"` : "";

    return `
      <button class="suggestion-item suggestion-item--${escapeHtml(item.type)}" type="button" data-suggestion-type="${escapeHtml(item.type)}" data-suggestion-value="${escapeHtml(item.value)}"${categoryAttr}>
        ${media}
        <span class="suggestion-copy">
          ${kicker}
          <span class="suggestion-label${item.type === "history" ? " suggestion-label--history" : ""}">${item.type === "scoped" ? item.label : highlightQuery(item.label, query)}</span>
          ${meta}
          ${productDetails}
        </span>
        ${trailing}
      </button>
    `;
  }

  function renderSuggestionGroup(title, items, query) {
    if (!items.length) {
      return "";
    }
    const hasHistory = items.some((item) => item && item.type === "history");
    return `
      <section class="suggestion-group">
        <div class="suggestion-group-head">
          <p class="suggestion-group-label">${escapeHtml(title)}</p>
          ${hasHistory ? `<button class="suggestion-clear" type="button" data-clear-search-history="1" aria-label="${escapeHtml(getSearchTranslation("p100_clear_search", "Clear search"))}">${escapeHtml(getSearchTranslation("p100_clear", "Clear"))}</button>` : ""}
        </div>
        ${items.map((item) => renderSuggestionItem(item, query)).join("")}
      </section>
    `;
  }

  function renderSuggestionEmptyState(query) {
    const title = getSearchTranslation("p100_search_empty_title", "No direct matches yet");
    const description = getSearchTranslation(
      "p100_search_empty_desc",
      'Press Search to see all results for "{query}".',
      { query }
    );
    return `
      <div class="suggestion-empty">
        <strong>${escapeHtml(title)}</strong>
        <span>${escapeHtml(description)}</span>
      </div>
    `;
  }

  function bindSuggestionImageFallbacks(host) {
    host.querySelectorAll(".suggestion-thumb img").forEach((image) => {
      image.addEventListener("error", () => {
        image.hidden = true;
        image.closest(".suggestion-thumb")?.classList.add("is-fallback");
      }, { once: true });
    });
  }

  function getCatalogProducts() {
    let memoryProducts = [];
    if (typeof window !== "undefined") {
      if (Array.isArray(window.EM_CATALOG) && window.EM_CATALOG.length) {
        memoryProducts = window.EM_CATALOG;
      } else if (window.EM_CATALOG_MAP && typeof window.EM_CATALOG_MAP === "object") {
        memoryProducts = typeof window.EM_CATALOG_MAP.values === "function"
          ? Array.from(window.EM_CATALOG_MAP.values())
          : Object.values(window.EM_CATALOG_MAP);
      } else if (Array.isArray(window.EM_PRODUCTS) && window.EM_PRODUCTS.length) {
        memoryProducts = window.EM_PRODUCTS;
      }
    }
    const cachedMap = loadCatalogMap();
    const cachedList = Object.values(cachedMap);

    const merged = new Map();
    memoryProducts.forEach((item) => {
      if (item && item.id) {
        merged.set(String(item.id), item);
      }
    });
    cachedList.forEach((item) => {
      if (item && item.id) {
        const idStr = String(item.id);
        const existing = merged.get(idStr);
        merged.set(idStr, { ...(existing || {}), ...item });
      }
    });

    return Array.from(merged.values()).filter(
      (item) => item && item.id && Number(item.price || 0) > 0
    );
  }

  async function warmCatalogCache() {
    if (fetchedCatalog) {
      return;
    }
    if (Object.keys(loadCatalogMap()).length >= 48) {
      fetchedCatalog = true;
      return;
    }
    if (fetchPromise) {
      return fetchPromise;
    }
    fetchPromise = (async () => {
      let response;
      try {
        response = await fetch(`${API_BASE_URL}/products?status=active`);
      } catch (error) {
        return;
      }
      const data = await response.json().catch(() => null);
      if (!response.ok || !data || !Array.isArray(data.products)) {
        return;
      }
      cacheCatalogProducts(data.products);
      fetchedCatalog = true;
    })();
    try {
      await fetchPromise;
    } finally {
      fetchPromise = null;
    }
  }

  function buildProductsSearchUrl(query, category = "") {
    const params = new URLSearchParams();
    const cleanQuery = String(query || "").trim();
    const cleanCategory = normalizeCategorySlug(category);
    if (cleanQuery) {
      params.set("search", cleanQuery);
    }
    if (cleanCategory && cleanCategory !== "all") {
      params.set("category", cleanCategory);
    }
    const suffix = params.toString();
    return suffix ? `products.html?${suffix}` : "products.html";
  }

  function createSearchButton() {
    const button = document.createElement("button");
    button.type = "submit";
    button.className = "search-submit-btn";
    button.setAttribute("aria-label", "Submit search");
    button.innerHTML = `
      <svg class="search-lens-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#111111" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="6.5"></circle>
        <line x1="15.5" y1="15.5" x2="21" y2="21"></line>
      </svg>
    `;
    return button;
  }

  function ensureInputWrap(form, input) {
    let wrap = input.closest(".search-input-wrap");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.className = "search-input-wrap";
      input.parentNode.insertBefore(wrap, input);
      wrap.appendChild(input);
    }
    let clearBtn = wrap.querySelector(".search-clear-btn");
    if (!clearBtn) {
      clearBtn = document.createElement("button");
      clearBtn.className = "search-clear-btn";
      clearBtn.type = "button";
      clearBtn.setAttribute("aria-label", getSearchTranslation("p100_clear_search", "Clear search"));
      clearBtn.innerHTML = "&times;";
      if (!input.value.trim()) {
        clearBtn.setAttribute("hidden", "");
      }
      wrap.appendChild(clearBtn);
    }
    return wrap;
  }

  function ensureSuggestionsHost(form, input) {
    const wrap = ensureInputWrap(form, input);
    let suggestions = wrap.querySelector(".search-suggestions");
    if (!suggestions) {
      suggestions = document.createElement("div");
      suggestions.className = "search-suggestions";
      suggestions.hidden = true;
      wrap.appendChild(suggestions);
    }
    return suggestions;
  }

  function syncNavCategoryLabel(form) {
    if (!form) return;
    const select = form.querySelector('select[data-search-catalog="1"], select.search-context-select');
    const label = form.querySelector('.nav-search-facade-text, #navCategoryLabel');
    if (!select || !label) return;
    const shortLabels = {
      all: "All",
      computer: "Computers",
      laptop: "Laptops",
      components: "Components",
      printer: "Printers",
      audio: "Audio",
      mobile: "Mobiles"
    };
    const val = select.value || "all";
    const display = shortLabels[val] || (select.options[select.selectedIndex]?.text?.split('&')[0]?.trim() || "All");
    label.innerHTML = `${display} <span class="nav-arrow">▾</span>`;
  }

  function ensureSearchContext(form, input) {
    const queryCategory = normalizeCategorySlug(
      new URLSearchParams(window.location.search).get("category") || ""
    );
    let context = form.querySelector('select[data-search-catalog="1"], select.search-context-select');
    let facadeWrap = form.querySelector(".nav-search-facade-wrap");

    if (!context) {
      const legacyContext = form.querySelector(".search-context");
      context = document.createElement("select");
      if (legacyContext) {
        legacyContext.replaceWith(context);
      } else {
        const wrap = input.closest(".search-input-wrap");
        if (wrap && wrap.parentNode) {
          wrap.parentNode.insertBefore(context, wrap);
        } else {
          form.insertBefore(context, input);
        }
      }
    }

    if (!facadeWrap && context && context.parentNode) {
      facadeWrap = document.createElement("div");
      facadeWrap.className = "nav-search-facade-wrap";
      facadeWrap.innerHTML = `<span class="nav-search-facade-text">All <span class="nav-arrow">▾</span></span>`;
      context.parentNode.insertBefore(facadeWrap, context);
      facadeWrap.appendChild(context);
    }

    const nextValue =
      normalizeCategorySlug(form.dataset.sharedSearchCategory || "") ||
      queryCategory ||
      normalizeCategorySlug(context.value || "") ||
      "all";
    context.className = "search-context-select";
    context.setAttribute("data-search-catalog", "1");
    context.setAttribute("aria-label", "Browse catalogue");
    context.innerHTML = buildCatalogOptionsMarkup(nextValue);
    context.value = getSearchCatalogOptions().includes(nextValue) ? nextValue : "all";
    syncNavCategoryLabel(form);
    return context;
  }

  function normalizeSharedSearchForm(form) {
    if (!form) {
      return null;
    }
    const input = form.querySelector('input[type="search"]');
    if (!input) {
      return null;
    }

    form.setAttribute("data-shared-search", "1");
    if (!form.classList.contains("search-form")) {
      form.classList.add("search-form");
    }
    form.classList.add("shared-search-form");
    if (!form.getAttribute("action")) {
      form.setAttribute("action", "products.html");
    }
    if (!form.getAttribute("method")) {
      form.setAttribute("method", "get");
    }
    if (!form.getAttribute("role")) {
      form.setAttribute("role", "search");
    }

    input.setAttribute("autocomplete", "off");
    if (!input.getAttribute("name")) {
      input.setAttribute("name", "q");
    }
    if (!input.getAttribute("placeholder")) {
      input.setAttribute("placeholder", getSearchTranslation("p100_search_placeholder", "Search products"));
    }
    if (!input.getAttribute("aria-label")) {
      input.setAttribute("aria-label", getSearchTranslation("p100_search_aria", "Search products"));
    }

    ensureInputWrap(form, input);
    const catalogSelect = ensureSearchContext(form, input);

    let submitButton = form.querySelector('button[type="submit"]');
    if (!submitButton) {
      submitButton = createSearchButton();
      form.appendChild(submitButton);
    } else if (!submitButton.querySelector("svg") && !String(submitButton.textContent || "").trim()) {
      const createdBtn = createSearchButton();
      const svg = createdBtn.querySelector("svg");
      if (svg) {
        submitButton.appendChild(svg);
      } else {
        submitButton.textContent = "Search";
      }
    }

    return { form, input, catalogSelect };
  }

  function buildInjectedSearchForm() {
    const form = document.createElement("form");
    form.innerHTML = `
      <input type="search" name="q" placeholder="Search products" aria-label="Search products" />
      <button type="submit">Search</button>
    `;
    return normalizeSharedSearchForm(form)?.form || null;
  }

  function injectSearchIntoContainer(container) {
    if (!container || container.querySelector('form[data-shared-search="1"], form.search-shell, form.search-form')) {
      return null;
    }

    const form = buildInjectedSearchForm();
    if (!form) {
      return null;
    }

    container.classList.add("shared-search-ready");

    const beforeNode =
      container.querySelector(".header-links, .top-links, .invoice-actions") || null;

    if (beforeNode) {
      container.insertBefore(form, beforeNode);
    } else {
      container.appendChild(form);
    }
    return form;
  }

  function injectInvoiceSearchRail() {
    const header = document.querySelector(".invoice-header.no-print");
    if (!header) {
      return null;
    }
    if (document.querySelector(".shared-search-rail")) {
      return null;
    }
    const form = buildInjectedSearchForm();
    if (!form) {
      return null;
    }
    const rail = document.createElement("div");
    rail.className = "shared-search-rail no-print";
    rail.appendChild(form);
    header.insertAdjacentElement("afterend", rail);
    return form;
  }

  function collectSearchForms() {
    const forms = new Set();

    document
      .querySelectorAll('form[data-shared-search="1"], .top-nav form.search-shell, .top-nav form.search-form')
      .forEach((form) => forms.add(form));

    document.querySelectorAll(".page-header").forEach((header) => {
      const nestedForm = header.querySelector("form.search-shell, form.search-form");
      if (nestedForm) {
        forms.add(nestedForm);
        header.classList.add("shared-search-ready");
      } else {
        const injected = injectSearchIntoContainer(header);
        if (injected) {
          forms.add(injected);
        }
      }
    });

    document.querySelectorAll(".site-header .top-nav").forEach((nav) => {
      const nestedForm = nav.querySelector("form.search-shell, form.search-form");
      if (nestedForm) {
        forms.add(nestedForm);
        nav.classList.add("shared-search-ready");
      } else {
        const injected = injectSearchIntoContainer(nav);
        if (injected) {
          forms.add(injected);
        }
      }
    });

    const invoiceForm = injectInvoiceSearchRail();
    if (invoiceForm) {
      forms.add(invoiceForm);
    }

    return Array.from(forms)
      .map((form) => normalizeSharedSearchForm(form)?.form || null)
      .filter(Boolean);
  }

  function closeSuggestions(host) {
    if (!host) {
      return;
    }
    host.hidden = true;
    host.innerHTML = "";
    host.setAttribute("aria-hidden", "true");
    const owningInputId = host.getAttribute("data-search-input-id");
    if (owningInputId) {
      const owningInput = document.getElementById(owningInputId);
      owningInput?.setAttribute("aria-expanded", "false");
      owningInput?.removeAttribute("aria-activedescendant");
    }
  }

  function prepareSuggestionAccessibility(input, host) {
    if (!input || !host) {
      return;
    }
    host.setAttribute("role", "listbox");
    host.setAttribute("aria-hidden", host.hidden ? "true" : "false");
    if (!input.id) {
      input.id = `shared-search-input-${Math.random().toString(36).slice(2, 8)}`;
    }
    host.setAttribute("data-search-input-id", input.id);
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-haspopup", "listbox");
    input.setAttribute("aria-controls", host.id || "sharedSearchSuggestions");
    input.setAttribute("aria-expanded", host.hidden ? "false" : "true");
    Array.from(host.querySelectorAll("[data-suggestion-type]")).forEach((item, index) => {
      if (!item.id) {
        item.id = `${host.id || "shared-search-suggestion"}-${index}`;
      }
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", item.classList.contains("is-active") ? "true" : "false");
    });
  }

  function clearSearchHistory() {
    saveSearchHistory([]);
  }

  function buildTrendingSuggestions() {
    return P100_TRENDING_QUERIES.slice(0, 6).map((term) => ({
      type: "trending",
      value: term,
      label: term,
      meta: "",
      kicker: "",
      action: getSearchTranslation("p100_view", "View")
    }));
  }

  function buildCategorySuggestions(query) {
    const cleanQuery = String(query || "").trim().toLowerCase();
    return ["all", ...DEFAULT_CATALOG_ORDER]
      .map((category) => ({
        category,
        label: category === "all"
          ? getSearchTranslation("all", "All Categories")
          : getLocalizedCategoryLabel(category)
      }))
      .filter(({ category, label }) => {
        if (!cleanQuery) {
          return category !== "all";
        }
        return category !== "all" && (
          category.includes(cleanQuery)
          || String(label).toLowerCase().includes(cleanQuery)
          || categoryLabel(category).toLowerCase().includes(cleanQuery)
        );
      })
      .slice(0, 4)
      .map(({ category, label }) => ({
        type: "category",
        value: category,
        label,
        meta: getSearchTranslation(
          "p100_search_in_category",
          "Search in {category}",
          { category: label }
        ),
        kicker: "",
        action: getSearchTranslation("p100_view", "View")
      }));
  }

  function renderSuggestions(input, host) {
    if (!host) {
      return;
    }
    const rawQuery = String(input.value || "").trim();
    const query = rawQuery.toLowerCase();
    if (!query) {
      const historyItems = loadSearchHistory().slice(0, 4).map((item) => ({
        type: "history",
        value: item,
        label: item,
        meta: "",
        kicker: "",
        action: "",
        removeTitle: getSearchTranslation("p100_clear_search", "Clear search"),
        removeAria: getSearchTranslation(
          "p100_remove_history_aria",
          "Delete {value} from search history",
          { value: item }
        )
      }));
      const emptyQueryMarkup = [
        renderSuggestionGroup(
          getSearchTranslation("p100_search_suggestions", "Recent Searches"),
          historyItems,
          ""
        ),
        renderSuggestionGroup(
          getSearchTranslation("p100_trending_searches", "Trending searches"),
          buildTrendingSuggestions(),
          ""
        ),
        renderSuggestionGroup(
          getSearchTranslation("p100_search_categories", "Browse categories"),
          buildCategorySuggestions(""),
          ""
        )
      ].filter(Boolean).join("");
      if (!emptyQueryMarkup) {
        closeSuggestions(host);
        return;
      }
      host.innerHTML = emptyQueryMarkup;
      host.hidden = false;
      prepareSuggestionAccessibility(input, host);
      return;
    }
    if (query.length < 2) {
      closeSuggestions(host);
      return;
    }

    const products = getCatalogProducts();
    const selectedCategory = normalizeCategorySlug(
      input.form?.querySelector('select[data-search-catalog="1"]')?.value || "all"
    );
    const categoryFilteredProducts = selectedCategory && selectedCategory !== "all"
      ? products.filter((item) => {
          const cat = normalizeCategorySlug(item.category || "");
          return cat === selectedCategory || cat.includes(selectedCategory);
        })
      : products;
    const pool = categoryFilteredProducts.length ? categoryFilteredProducts : products;

    // 1. Scoped Category Match (e.g. "laptop in Laptops & Accessories")
    const scopedCatKey = (selectedCategory && selectedCategory !== "all")
      ? selectedCategory
      : DEFAULT_CATALOG_ORDER.find((cat) => {
          const lbl = categoryLabel(cat).toLowerCase();
          return lbl.includes(query) || query.includes(cat);
        });
    const scopedSuggestions = scopedCatKey ? [{
      type: "scoped",
      value: rawQuery,
      category: scopedCatKey,
      label: `${escapeHtml(rawQuery)} <strong class="suggestion-scope-tag">in ${escapeHtml(categoryLabel(scopedCatKey))}</strong>`,
      meta: "",
      kicker: "",
      action: ""
    }] : [];

    // 2. Popular Tech Keyword Predictions
    const TECH_KEYWORDS = [
      "laptop", "gaming laptop", "laptop ram", "laptop ssd", "wireless headphones", 
      "bluetooth earphones", "smartphones", "mechanical keyboard", "gaming mouse", 
      "pc cabinet", "cpu processor", "graphics card gpu", "all in one printer", 
      "color printer", "desktop computer", "power supply smps", "ram ddr4", "nvme ssd"
    ];
    const keywordMatches = TECH_KEYWORDS
      .filter((kw) => kw.includes(query) && kw !== query)
      .slice(0, 4)
      .map((kw) => ({
        type: "keyword",
        value: kw,
        label: kw,
        meta: "",
        kicker: "",
        action: ""
      }));

    // 3. Category predictions
    const categoryMatches = buildCategorySuggestions(query);

    // 4. Product matches (top 4)
    const productMatches = pool
      .filter((item) => productMatchesSearch(item, query))
      .slice(0, 4)
      .map((item) => {
        const title = (typeof window !== "undefined" && typeof window.getLocalizedTitle === "function")
          ? window.getLocalizedTitle(item)
          : (item.name || `Product #${item.id}`);
        const thumb = item.image || (Array.isArray(item.images) && item.images[0]) || "";
        const ratingNum = Number(item.rating || 0);
        const ratingText = ratingNum > 0 ? ratingNum.toFixed(1) : "";
        const categoryText = getLocalizedCategoryLabel(item.category || "");
        return {
          type: "product",
          value: String(item.id),
          label: String(title),
          meta: item.brand || "ElectroMart",
          kicker: "",
          action: getSearchTranslation("p100_view", "View"),
          image: normalizeImageUrl(thumb),
          priceText: money(item.price),
          ratingText,
          ratingLabel: getSearchTranslation(
            "p93_search_rating_aria",
            "Rated {rating} out of 5",
            { rating: ratingText }
          ),
          categoryText,
          categoryLabel: getSearchTranslation(
            "p93_search_category_aria",
            "Category: {category}",
            { category: categoryText }
          )
        };
      });

    const allMatchesCount = pool.filter((item) => productMatchesSearch(item, query)).length;

    const seeAllLabel = getSearchTranslation(
      "p100_see_all_results",
      'See all results for "{query}"',
      { query: rawQuery }
    );
    const countBadge = getSearchTranslation(
      "p100_results_count",
      "({count} results) ›",
      { count: allMatchesCount }
    );

    const seeAllMarkup = allMatchesCount > 0 ? `
      <div class="suggestion-footer">
        <button class="suggestion-item suggestion-item--see-all" type="button" data-suggestion-type="see-all" data-suggestion-value="${escapeHtml(rawQuery)}"${selectedCategory !== "all" ? ` data-suggestion-category="${escapeHtml(selectedCategory)}"` : ""}>
          <span class="suggestion-media suggestion-icon" aria-hidden="true">🔍</span>
          <span class="suggestion-copy">
            <span class="suggestion-label">${escapeHtml(seeAllLabel)}</span>
          </span>
          <span class="suggestion-trailing">
            <span class="suggestion-action suggestion-see-all-count">${escapeHtml(countBadge)}</span>
          </span>
        </button>
      </div>
    ` : "";

    const markup = [
      renderSuggestionGroup("", scopedSuggestions, rawQuery),
      renderSuggestionGroup(
        getSearchTranslation("p100_search_suggestions", "Suggestions"),
        keywordMatches,
        rawQuery
      ),
      renderSuggestionGroup(
        getSearchTranslation("p100_search_categories", "Categories"),
        categoryMatches,
        rawQuery
      ),
      renderSuggestionGroup(
        getSearchTranslation("p100_search_products", "Products"),
        productMatches,
        rawQuery
      ),
      seeAllMarkup
    ]
      .filter(Boolean)
      .join("");

    if (!markup) {
      host.innerHTML = renderSuggestionEmptyState(rawQuery);
      host.hidden = false;
      prepareSuggestionAccessibility(input, host);
      return;
    }

    host.innerHTML = markup;
    bindSuggestionImageFallbacks(host);
    host.hidden = false;
    prepareSuggestionAccessibility(input, host);
  }

  function enhanceForm(form) {
    if (form.dataset.sharedSearchBound === "1") {
      return;
    }

    const normalized = normalizeSharedSearchForm(form);
    if (!normalized) {
      return;
    }

    const { input, catalogSelect } = normalized;
    const suggestions = ensureSuggestionsHost(form, input);
    if (!suggestions.id) {
      suggestions.id = `shared-search-suggestions-${Math.random().toString(36).slice(2, 8)}`;
    }
    let activeSuggestionIndex = -1;
    form.dataset.sharedSearchBound = "1";

    const params = new URLSearchParams(window.location.search);
    const preset = String(params.get("search") || params.get("q") || "").trim();
    const presetCategory = normalizeCategorySlug(params.get("category") || "");
    if (preset && !String(input.value || "").trim()) {
      input.value = preset;
    }
    if (catalogSelect && presetCategory) {
      catalogSelect.value = getSearchCatalogOptions().includes(presetCategory)
        ? presetCategory
        : "all";
      form.dataset.sharedSearchCategory = catalogSelect.value;
    }

    const debouncedRender = (() => {
      let timer = 0;
      return () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          renderSuggestions(input, suggestions);
          resetSuggestionNavigation();
        }, 180);
      };
    })();

    function getSuggestionButtons() {
      return Array.from(suggestions.querySelectorAll("[data-suggestion-type]"));
    }

    function resetSuggestionNavigation() {
      activeSuggestionIndex = -1;
      getSuggestionButtons().forEach((item) => {
        item.classList.remove("is-active");
        item.setAttribute("aria-selected", "false");
      });
      input.removeAttribute("aria-activedescendant");
      prepareSuggestionAccessibility(input, suggestions);
    }

    function syncSuggestionNavigation() {
      const items = getSuggestionButtons();
      if (!items.length) {
        activeSuggestionIndex = -1;
        return;
      }
      const safeIndex = Math.max(0, Math.min(activeSuggestionIndex, items.length - 1));
      activeSuggestionIndex = safeIndex;
      items.forEach((item, index) => {
        const active = index === safeIndex;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-selected", active ? "true" : "false");
      });
      input.setAttribute("aria-activedescendant", items[safeIndex].id);
      items[safeIndex].scrollIntoView({ block: "nearest" });
    }

    function moveSuggestionNavigation(direction) {
      const items = getSuggestionButtons();
      if (!items.length) {
        return false;
      }
      if (activeSuggestionIndex < 0) {
        activeSuggestionIndex = direction > 0 ? 0 : items.length - 1;
      } else {
        activeSuggestionIndex = (activeSuggestionIndex + direction + items.length) % items.length;
      }
      syncSuggestionNavigation();
      return true;
    }

    function activateSuggestionSelection() {
      const items = getSuggestionButtons();
      if (activeSuggestionIndex < 0 || !items[activeSuggestionIndex]) {
        return false;
      }
      const item = items[activeSuggestionIndex];
      const type = item.getAttribute("data-suggestion-type");
      const value = String(item.getAttribute("data-suggestion-value") || "").trim();
      const category = String(item.getAttribute("data-suggestion-category") || "").trim();
      closeSuggestions(suggestions);
      resetSuggestionNavigation();
      if (type === "product" && value) {
        window.location.href = `product-detail.html?id=${encodeURIComponent(value)}`;
        return true;
      }
      if (type === "scoped" && value) {
        rememberSearchQuery(value);
        window.location.href = buildProductsSearchUrl(value, category || "all");
        return true;
      }
      if (type === "category" && value) {
        rememberSearchQuery(categoryLabel(value));
        window.location.href = buildProductsSearchUrl("", value);
        return true;
      }
      if ((type === "history" || type === "keyword" || type === "trending" || type === "see-all") && value) {
        input.value = value;
        rememberSearchQuery(value);
        window.location.href = buildProductsSearchUrl(value, category || catalogSelect?.value || "all");
        return true;
      }
      return true;
    }

    function handleSuggestionKeydown(event) {
      if (event.key === "Escape") {
        if (!suggestions.hidden) {
          event.preventDefault();
          closeSuggestions(suggestions);
          resetSuggestionNavigation();
          input.focus();
        }
        return;
      }
      if (event.key === "Tab") {
        if (suggestions.hidden) {
          return;
        }
        const items = getSuggestionButtons();
        if (!items.length) {
          if (event.shiftKey) {
            closeSuggestions(suggestions);
          }
          return;
        }
        if (event.shiftKey) {
          closeSuggestions(suggestions);
          return;
        }
        event.preventDefault();
        const nextIndex = activeSuggestionIndex >= 0 ? activeSuggestionIndex : 0;
        activeSuggestionIndex = nextIndex;
        syncSuggestionNavigation();
        items[nextIndex].focus();
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) {
        return;
      }
      if (suggestions.hidden) {
        renderSuggestions(input, suggestions);
        resetSuggestionNavigation();
      }
      const items = getSuggestionButtons();
      if (!items.length) {
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        moveSuggestionNavigation(1);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        moveSuggestionNavigation(-1);
        return;
      }
      if (event.key === "Enter" && activeSuggestionIndex >= 0) {
        event.preventDefault();
        activateSuggestionSelection();
      }
    }

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const query = String(input.value || "").trim();
      const category = normalizeCategorySlug(catalogSelect?.value || "all");
      rememberSearchQuery(query);
      closeSuggestions(suggestions);
      resetSuggestionNavigation();
      window.location.href = buildProductsSearchUrl(query, category);
    });

    input.addEventListener("input", () => {
      debouncedRender();
    });
    input.addEventListener("paste", () => {
      window.setTimeout(() => {
        renderSuggestions(input, suggestions);
        resetSuggestionNavigation();
      }, 0);
    });
    input.addEventListener("focus", () => {
      renderSuggestions(input, suggestions);
      resetSuggestionNavigation();
      prepareSuggestionAccessibility(input, suggestions);
      void warmCatalogCache();
    });
    input.addEventListener("keydown", handleSuggestionKeydown);
    if (catalogSelect) {
      syncNavCategoryLabel(form);
      catalogSelect.addEventListener("change", () => {
        const value = normalizeCategorySlug(catalogSelect.value || "all") || "all";
        catalogSelect.value = getSearchCatalogOptions().includes(value) ? value : "all";
        form.dataset.sharedSearchCategory = catalogSelect.value;
        syncNavCategoryLabel(form);
        closeSuggestions(suggestions);
        resetSuggestionNavigation();
      });
    }

    suggestions.addEventListener("mousedown", (event) => {
      if (event.target.closest("[data-suggestion-type], [data-clear-search-history], [data-remove-history]")) {
        event.preventDefault();
      }
    });

    suggestions.addEventListener("mouseover", (event) => {
      const item = event.target.closest("[data-suggestion-type]");
      if (!item) {
        return;
      }
      const items = getSuggestionButtons();
      const nextIndex = items.indexOf(item);
      if (nextIndex >= 0) {
        activeSuggestionIndex = nextIndex;
        syncSuggestionNavigation();
      }
    });

    suggestions.addEventListener("click", (event) => {
      const removeButton = event.target.closest("[data-remove-history]");
      if (removeButton) {
        event.preventDefault();
        event.stopPropagation();
        const queryToRemove = removeButton.getAttribute("data-remove-history");
        removeSearchHistoryItem(queryToRemove);
        renderSuggestions(input, suggestions);
        return;
      }
      const clearButton = event.target.closest("[data-clear-search-history]");
      if (clearButton) {
        event.preventDefault();
        clearSearchHistory();
        if (String(input.value || "").trim()) {
          renderSuggestions(input, suggestions);
          resetSuggestionNavigation();
        } else {
          closeSuggestions(suggestions);
          resetSuggestionNavigation();
        }
        return;
      }
      const item = event.target.closest("[data-suggestion-type]");
      if (!item) {
        return;
      }
      const type = item.getAttribute("data-suggestion-type");
      const value = String(item.getAttribute("data-suggestion-value") || "").trim();
      const category = String(item.getAttribute("data-suggestion-category") || "").trim();
      closeSuggestions(suggestions);
      resetSuggestionNavigation();
      if (type === "product" && value) {
        window.location.href = `product-detail.html?id=${encodeURIComponent(value)}`;
        return;
      }
      if (type === "scoped" && value) {
        rememberSearchQuery(value);
        window.location.href = buildProductsSearchUrl(value, category || "all");
        return;
      }
      if (type === "category" && value) {
        rememberSearchQuery(categoryLabel(value));
        window.location.href = buildProductsSearchUrl("", value);
        return;
      }
      if ((type === "history" || type === "keyword" || type === "trending" || type === "see-all") && value) {
        input.value = value;
        rememberSearchQuery(value);
        window.location.href = buildProductsSearchUrl(value, category || catalogSelect?.value || "all");
      }
    });

    const clearBtn = form.querySelector(".search-clear-btn");
    if (clearBtn) {
      const syncClearBtn = () => {
        if (input.value.trim().length > 0) {
          clearBtn.removeAttribute("hidden");
        } else {
          clearBtn.setAttribute("hidden", "");
        }
      };
      input.addEventListener("input", syncClearBtn);
      input.addEventListener("keyup", syncClearBtn);
      clearBtn.addEventListener("click", (e) => {
        e.preventDefault();
        input.value = "";
        clearBtn.setAttribute("hidden", "");
        input.focus();
        renderSuggestions(input, suggestions);
      });
    }

    document.addEventListener("click", (event) => {
      if (!form.contains(event.target)) {
        closeSuggestions(suggestions);
        resetSuggestionNavigation();
      }
    });

    suggestions.addEventListener("focusin", (event) => {
      const item = event.target.closest("[data-suggestion-type]");
      if (!item) {
        return;
      }
      const items = getSuggestionButtons();
      const nextIndex = items.indexOf(item);
      if (nextIndex >= 0) {
        activeSuggestionIndex = nextIndex;
        syncSuggestionNavigation();
      }
    });

    suggestions.addEventListener("keydown", (event) => {
      const item = event.target.closest("[data-suggestion-type]");
      if (!item) {
        return;
      }
      const items = getSuggestionButtons();
      const currentIndex = items.indexOf(item);
      if (currentIndex < 0) {
        return;
      }
      if (event.key === "ArrowDown") {
        event.preventDefault();
        const nextIndex = (currentIndex + 1) % items.length;
        activeSuggestionIndex = nextIndex;
        syncSuggestionNavigation();
        items[nextIndex].focus();
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        const nextIndex = (currentIndex - 1 + items.length) % items.length;
        activeSuggestionIndex = nextIndex;
        syncSuggestionNavigation();
        items[nextIndex].focus();
        return;
      }
      if (event.key === "Tab") {
        if (event.shiftKey) {
          event.preventDefault();
          if (currentIndex === 0) {
            input.focus();
            activeSuggestionIndex = 0;
            syncSuggestionNavigation();
            return;
          }
          const prevIndex = currentIndex - 1;
          activeSuggestionIndex = prevIndex;
          syncSuggestionNavigation();
          items[prevIndex].focus();
          return;
        }
        if (currentIndex === items.length - 1) {
          window.setTimeout(() => {
            closeSuggestions(suggestions);
            resetSuggestionNavigation();
          }, 0);
          return;
        }
        event.preventDefault();
        const nextIndex = currentIndex + 1;
        activeSuggestionIndex = nextIndex;
        syncSuggestionNavigation();
        items[nextIndex].focus();
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        closeSuggestions(suggestions);
        resetSuggestionNavigation();
        input.focus();
        return;
      }
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activateSuggestionSelection();
      }
    });
  }

  if (typeof window !== "undefined") {
    window.EMSharedSearch = {
      SEARCH_LANGUAGES,
      categoryLabel,
      collectProductSearchText,
      money,
      normalizeCategorySlug,
      productMatchesSearch
    };
  }

  const forms = collectSearchForms();
  if (!forms.length) {
    return;
  }

  forms.forEach(enhanceForm);
  void warmCatalogCache();
})();
