/* EM Part B-1 */ function emRenderShopByBrand(){try{var f=window.EMDepartmentFilter||{};if(!f.dept&&!f.brand)return;var el=document.querySelector(".shop-by-brand,#shopByBrand,.em-shop-by-brand");if(!el){el=document.createElement("div");el.id="emShopByBrand";el.className="em-shop-by-brand shop-by-brand";var grid=document.querySelector("#productsGrid,.products-grid,#productGrid,.product-grid");if(grid&&grid.parentNode)grid.parentNode.insertBefore(el,grid);else document.body.insertBefore(el,document.body.firstChild);}var shop=window.EMShopByBrand||[];var h="<h3>Shop by Brand</h3>";shop.forEach(function(b){h+="<a class=\"brand-pill\" href=\"products.html?dept="+encodeURIComponent(f.dept||"")+"&brand="+encodeURIComponent(b.brand)+"\">"+b.brand+" ("+b.count+")</a>";});el.innerHTML=h;}catch(e){}} window.EMRenderShopByBrand=emRenderShopByBrand;document.addEventListener("DOMContentLoaded",emRenderShopByBrand);
/* ElectroMart Phase 54 Part A: ?dept=&brand=&part= filters + brand-first grouping (catalog-brands.js). */
(function(){try{var q=new URLSearchParams(window.location.search||'');var dept=q.get('dept')||'';var brand=q.get('brand')||'';var part=q.get('part')||'';window.EMDepartmentFilter={dept:dept,brand:brand,part:part};function apply(){if(!window.EMCatalogBrands)return;var items=(window.EM_CATALOG||[]);var shop=window.EMCatalogBrands.shopByBrand(items,{dept:dept,brand:brand,part:part});window.EMShopByBrand=shop;}apply();document.addEventListener('DOMContentLoaded',apply);}catch(e){}})();
const CART_STORAGE_KEY = "electromart_cart_v1";
const CATALOG_STORAGE_KEY = "electromart_catalog_v1";
const CATEGORY_STORAGE_KEY = "electromart_categories_v1";
const WISHLIST_STORAGE_KEY = "electromart_wishlist_v1";
const SEARCH_HISTORY_STORAGE_KEY = "electromart_search_history_v1";
const API_BASE_URL = String(
  window.__ELECTROMART_CONFIG__ && window.__ELECTROMART_CONFIG__.apiBaseUrl || "/api"
).replace(/\/+$/, "");

const productsGrid = document.getElementById("productsGrid");
const resultMeta = document.getElementById("resultMeta");
const segmentFilter = document.getElementById("segmentFilter");
const categoryFilter = document.getElementById("sidebarCategoryFilter") || document.querySelector(".filters-panel select.filter-select, aside select.filter-select, #categoryFilter");
const headerCategoryFilter = document.querySelector(".nav-search-facade-wrap select, .site-header select.search-context-select");
const searchCatalogSelect = document.getElementById("searchCatalogSelect");
const searchInput = document.getElementById("searchInput");
const searchForm = document.getElementById("searchForm");
const cartCount = document.getElementById("cartCount");
const minPriceRange = document.getElementById("minPriceRange");
const maxPriceRange = document.getElementById("maxPriceRange");
const minPriceValue = document.getElementById("minPriceValue");
const maxPriceValue = document.getElementById("maxPriceValue");
const brandFilterList = document.getElementById("brandFilterList") || document.querySelector(".brand-filter-list");
const sortFilter = document.getElementById("sortFilter") || document.getElementById("sortSelect");
const ratingChips = Array.from(document.querySelectorAll(".rating-chip, .rating-filter"));
const deptTrigger = document.getElementById("deptTrigger");
const deptMenu = document.getElementById("deptMenu");
const resetFiltersBtn = document.getElementById("resetFiltersBtn") || document.getElementById("clearAllFilters") || document.getElementById("clearFiltersBtn");
const activeFilterMeta = document.getElementById("activeFilterMeta");
const activeFilterChips = document.getElementById("activeFilterChips") || document.getElementById("activeFiltersList");
const filterChipFeedback = document.getElementById("filterChipFeedback");
const filterLiveStatus = document.getElementById("filterLiveStatus");
const resultsFooter = document.getElementById("resultsFooter");
const resultsWindowMeta = document.getElementById("resultsWindowMeta");
const loadMoreBtn = document.getElementById("loadMoreBtn");
const quickFiltersBar = document.getElementById("quickFiltersBar");
const quickFilterButtons = Array.from(document.querySelectorAll("[data-quick-filter]"));
const quickFiltersClear = document.getElementById("quickFiltersClear");
const productsFilterPanel = document.getElementById("productsFilterPanel");
const openMobileFiltersButton = document.getElementById("openMobileFilters");
const applyMobileFiltersButton = document.getElementById("applyMobileFilters");
const closeMobileFiltersButton = document.getElementById("closeMobileFilters");
const mobileFiltersBackdrop = document.getElementById("mobileFiltersBackdrop");
/* --- Quick View Drawer DOM refs --- */
const qvDrawerOverlay = document.getElementById("qvDrawerOverlay");
const qvDrawer = document.getElementById("qvDrawer");
const qvDrawerClose = document.getElementById("qvDrawerClose");
const qvImage = document.getElementById("qvImage");
const qvBadge = document.getElementById("qvBadge");
const qvCategory = document.getElementById("qvCategory");
const qvProductName = document.getElementById("qvProductName");
const qvStars = document.getElementById("qvStars");
const qvRatingValue = document.getElementById("qvRatingValue");
const qvRatingCount = document.getElementById("qvRatingCount");
const qvPriceAmount = document.getElementById("qvPriceAmount");
const qvDiscountPercent = document.getElementById("qvDiscountPercent");
const qvMrp = document.getElementById("qvMrp");
const qvSavings = document.getElementById("qvSavings");
const qvDeliveryBadges = document.getElementById("qvDeliveryBadges");
const qvFeaturesSection = document.getElementById("qvFeaturesSection");
const qvFeaturesList = document.getElementById("qvFeaturesList");
const qvStockStatus = document.getElementById("qvStockStatus");
const qvQuantity = document.getElementById("qvQuantity");
const qvAddToCart = document.getElementById("qvAddToCart");
const qvBuyNow = document.getElementById("qvBuyNow");
const qvWishlist = document.getElementById("qvWishlist");
const qvFbtSection = document.getElementById("qvFbtSection");
const qvFbtImages = document.getElementById("qvFbtImages");
const qvFbtList = document.getElementById("qvFbtList");
const qvFbtItemCount = document.getElementById("qvFbtItemCount");
const qvFbtTotalAmount = document.getElementById("qvFbtTotalAmount");
const qvFbtAddAll = document.getElementById("qvFbtAddAll");
const searchSuggestions = document.getElementById("searchSuggestions");
const usesSharedSearchAutocomplete = Boolean(
  searchInput?.closest('form[data-shared-search="1"]')
);

let selectedMinRating = 0;
let selectedMinDiscount = 0;
let currentQuickViewProductId = "";
let lastRenderedProducts = [];
let fullResultSet = [];
let visibleResultCount = 0;
let isProductsLoading = false;
let hasCompletedInitialLoad = false;
let activeProductsFetchId = 0;
const PRODUCTS_INITIAL_RENDER_LIMIT = 48;
const PRODUCTS_LOAD_MORE_STEP = 24;
const CORE_CATEGORY_SLUGS = ["computer", "laptop", "printer", "mobile", "audio", "accessory"];
const CATEGORY_PRIORITY_SLUGS = [...CORE_CATEGORY_SLUGS, "creator-studio"];
const fallbackProducts = [
  { id: "1", name: "AstraBook Pro 14", brand: "AstraTech", category: "laptop", segment: "b2c", price: 999, rating: 4.6, image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80" },
  { id: "2", name: "Nimbus Phone X", brand: "Nimbus", category: "mobile", segment: "b2c", price: 749, rating: 4.5, image: "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=80" },
  { id: "3", name: "Pulse ANC Headphones", brand: "PulseWave", category: "audio", segment: "b2c", price: 179, rating: 4.4, image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80" },
  { id: "7", name: "Vector Gaming Laptop", brand: "Vector", category: "laptop", segment: "b2c", price: 1299, rating: 4.8, image: "https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=900&q=80" },
  { id: "9", name: "Office Laptop Bundle (10 Units)", brand: "AstraTech", category: "laptop", segment: "b2b", price: 8690, rating: 4.7, moq: 10, image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80" },
  { id: "10", name: "Retail Smartphone Pack (25 Units)", brand: "Nimbus", category: "mobile", segment: "b2b", price: 15499, rating: 4.5, moq: 25, image: "https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=900&q=80" },
  {
    id: "product_1772722039220",
    name: "Lenovo V15 G4 (2024)",
    brand: "Lenovo",
    category: "laptop",
    segment: "b2c",
    price: 36000,
    listPrice: 36000,
    rating: 0,
    moq: 0,
    image: "",
    status: "active",
    createdAt: "2026-03-05T14:47:19.204Z",
    updatedAt: "2026-03-05T14:47:19.204Z"
  },
  {
    id: "product_1773480601001",
    name: "AstraStudio Creator 16",
    brand: "AstraTech",
    segment: "b2c",
    category: "laptop",
    collections: ["laptop", "creator-studio", "computer"],
    price: 129999,
    listPrice: 139999,
    rating: 4.8,
    stock: 12,
    moq: 0,
    image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80",
    description: "16-inch creator laptop with a color-accurate display, fast SSD storage, and export-ready performance for video, design, and streaming workflows.",
    keywords: ["creator studio", "laptop", "video editing", "design"],
    sku: "ASTRA-CREATOR-16",
    status: "active",
    fulfillment: "fbm",
    featured: true,
    createdAt: "2026-03-14T09:10:01.000Z",
    updatedAt: "2026-03-14T09:10:01.000Z"
  },
  {
    id: "product_1773480601002",
    name: "OrbitX ViewPro 32 4K",
    brand: "OrbitX",
    segment: "b2c",
    category: "computer",
    collections: ["computer", "creator-studio"],
    price: 32999,
    listPrice: 37999,
    rating: 4.7,
    stock: 18,
    moq: 0,
    image: "https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?auto=format&fit=crop&w=900&q=80",
    description: "32-inch 4K monitor tuned for editing timelines, grading work, and long studio sessions.",
    keywords: ["creator studio", "4k monitor", "color monitor", "editing"],
    sku: "ORBITX-VIEWPRO-32",
    status: "active",
    fulfillment: "fbm",
    featured: true,
    createdAt: "2026-03-14T09:12:00.000Z",
    updatedAt: "2026-03-14T09:12:00.000Z"
  },
  {
    id: "product_1773480601003",
    name: "PulseCast Pro USB Microphone",
    brand: "PulseWave",
    segment: "b2c",
    category: "audio",
    collections: ["audio", "creator-studio"],
    price: 8999,
    listPrice: 10999,
    rating: 4.6,
    stock: 26,
    moq: 0,
    image: "https://images.unsplash.com/photo-1516280440614-37939bbacd81?auto=format&fit=crop&w=900&q=80",
    description: "USB creator microphone with a clean vocal profile for streaming, podcasts, and client calls.",
    keywords: ["creator studio", "microphone", "podcast", "streaming"],
    sku: "PULSECAST-PRO-USB",
    status: "active",
    fulfillment: "fbm",
    featured: false,
    createdAt: "2026-03-14T09:14:00.000Z",
    updatedAt: "2026-03-14T09:14:00.000Z"
  },
  {
    id: "product_1773480601004",
    name: "Nimbus StreamCam 4K",
    brand: "Nimbus",
    segment: "b2c",
    category: "accessory",
    collections: ["accessory", "creator-studio"],
    price: 6999,
    listPrice: 8499,
    rating: 4.5,
    stock: 31,
    moq: 0,
    image: "https://images.unsplash.com/photo-1516321318423-f06f85e504b3?auto=format&fit=crop&w=900&q=80",
    description: "Compact 4K webcam with autofocus and sharp framing for live sessions and remote shoots.",
    keywords: ["creator studio", "webcam", "4k camera", "streaming"],
    sku: "NIMBUS-STREAMCAM-4K",
    status: "active",
    fulfillment: "fbm",
    featured: false,
    createdAt: "2026-03-14T09:16:00.000Z",
    updatedAt: "2026-03-14T09:16:00.000Z"
  },
  {
    id: "product_1773480601005",
    name: "VectorDock 12-in-1 Thunderbolt Hub",
    brand: "Vector",
    segment: "b2c",
    category: "accessory",
    collections: ["accessory", "creator-studio", "computer"],
    price: 11999,
    listPrice: 13999,
    rating: 4.4,
    stock: 22,
    moq: 0,
    image: "https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?auto=format&fit=crop&w=900&q=80",
    description: "Single-cable dock with creator-friendly ports for drives, monitors, cameras, and fast charging.",
    keywords: ["creator studio", "dock", "thunderbolt", "hub"],
    sku: "VECTORDOCK-12IN1",
    status: "active",
    fulfillment: "fbm",
    featured: false,
    createdAt: "2026-03-14T09:18:00.000Z",
    updatedAt: "2026-03-14T09:18:00.000Z"
  },
  {
    id: "product_1773480601006",
    name: "AstraPad Pen Display 13",
    brand: "AstraTech",
    segment: "b2c",
    category: "computer",
    collections: ["computer", "creator-studio"],
    price: 45999,
    listPrice: 49999,
    rating: 4.7,
    stock: 9,
    moq: 0,
    image: "https://images.unsplash.com/photo-1587614382346-4ec70e388b28?auto=format&fit=crop&w=900&q=80",
    description: "13-inch pen display for sketching, retouching, and precise creative control across design workflows.",
    keywords: ["creator studio", "pen display", "illustration", "design"],
    sku: "ASTRAPAD-13",
    status: "active",
    fulfillment: "fbm",
    featured: false,
    createdAt: "2026-03-14T09:20:00.000Z",
    updatedAt: "2026-03-14T09:20:00.000Z"
  }
];
const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2
});
let searchDebounceTimer = null;
let hasRenderedFilterSummary = false;
let lastFilterAnnouncement = "";
let pendingFilterAnnouncement = "";
let filterChipFeedbackTimer = 0;

function setProductsGridBusy(isBusy) {
  if (!productsGrid) {
    return;
  }
  productsGrid.setAttribute("aria-busy", isBusy ? "true" : "false");
}

function categoryLabel(value) {
  const normalized = normalizeCategory(value);
  const knownLabels = {
    accessory: "Accessories",
    audio: "Audio",
    computer: "Computers",
    laptop: "Laptops",
    mobile: "Mobiles",
    printer: "Printers"
  };
  if (knownLabels[normalized]) {
    return knownLabels[normalized];
  }
  return String(normalized || "")
    .replace(/-/g, " ")
    .split(" ")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function brandStoreUrl(value) {
  return `brands.html?brand=${encodeURIComponent(String(value || "").trim())}`;
}

function loadCategoryRecords() {
  try {
    const raw = localStorage.getItem(CATEGORY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) {
      return parsed.map((slug) => ({ slug: String(slug).toLowerCase(), name: categoryLabel(slug), active: true }));
    }
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function getActiveCategorySlugs() {
  const records = loadCategoryRecords();
  const fromRecords = records
    .filter((item) => item && item.active !== false)
    .map((item) => normalizeCategory(item.slug || item.name || ""))
    .filter((slug) => slug && slug !== "all-products");

  const fromCatalog = loadCatalogProductsList()
    .flatMap((item) => normalizeCollectionValues(item.collections, item.category))
    .filter((slug) => slug && slug !== "all-products");

  const fromFallback = fallbackProducts
    .flatMap((item) => normalizeCollectionValues(item.collections, item.category))
    .filter((slug) => slug && slug !== "all-products");

  const merged = Array.from(new Set([...fromRecords, ...fromCatalog, ...fromFallback]));
  if (merged.length) {
    return merged;
  }
  return CORE_CATEGORY_SLUGS.slice();
}

function sortCategorySlugs(slugs) {
  const unique = Array.from(new Set((Array.isArray(slugs) ? slugs : []).filter(Boolean)));
  return unique.sort((left, right) => {
    const leftPriority = CATEGORY_PRIORITY_SLUGS.indexOf(left);
    const rightPriority = CATEGORY_PRIORITY_SLUGS.indexOf(right);
    if (leftPriority !== -1 || rightPriority !== -1) {
      if (leftPriority === -1) {
        return 1;
      }
      if (rightPriority === -1) {
        return -1;
      }
      return leftPriority - rightPriority;
    }
    return categoryLabel(left).localeCompare(categoryLabel(right));
  });
}

function getSearchCategorySlugs() {
  return sortCategorySlugs(getActiveCategorySlugs());
}

function syncDynamicCategoryUI() {
  const slugs = getSearchCategorySlugs();
  const topSelected = normalizeCategory(searchCatalogSelect?.value || categoryFilter?.value || "all");
  if (categoryFilter) {
    const selected = normalizeCategory(categoryFilter.value || "all");
    categoryFilter.innerHTML = [
      "<option value='all'>All Categories</option>",
      ...slugs.map((slug) => `<option value="${slug}">${categoryLabel(slug)}</option>`)
    ].join("");
    categoryFilter.value = slugs.includes(selected) ? selected : "all";
  }
  if (searchCatalogSelect) {
    searchCatalogSelect.innerHTML = [
      "<option value='all'>All Catalogue</option>",
      ...slugs.map((slug) => `<option value="${slug}">${categoryLabel(slug)}</option>`)
    ].join("");
    searchCatalogSelect.value = slugs.includes(topSelected) ? topSelected : "all";
  }
}

function syncSearchCategoryControls(nextValue) {
  const allowed = new Set(["all", ...getSearchCategorySlugs()]);
  const normalized = normalizeCategory(nextValue || "all");
  const safeValue = allowed.has(normalized) ? normalized : "all";
  if (categoryFilter) {
    categoryFilter.value = safeValue;
  }
  const deptLinks = document.querySelectorAll("#amzDeptTree .amz-dept-link");
  if (deptLinks.length) {
    deptLinks.forEach((link) => {
      link.classList.toggle("active", (link.getAttribute("data-category") || "all") === safeValue);
    });
  }
  const headerCat = headerCategoryFilter || document.querySelector(".nav-search-facade-wrap select, .search-context-select");
  if (headerCat && headerCat !== categoryFilter) {
    if (headerCat.querySelector(`option[value="${safeValue}"]`)) {
      headerCat.value = safeValue;
    } else {
      headerCat.value = "all";
    }
    const labelEl = document.getElementById("navCategoryLabel");
    if (labelEl) {
      const shortLabels = {
        all: "All",
        computer: "Computers",
        laptop: "Laptops",
        components: "Parts",
        printer: "Printers",
        audio: "Audio",
        mobile: "Mobiles"
      };
      const display = shortLabels[headerCat.value] || headerCat.options[headerCat.selectedIndex]?.text || "All";
      labelEl.innerHTML = `${display} <span class="nav-arrow">▾</span>`;
    }
  }
  if (searchCatalogSelect) {
    searchCatalogSelect.value = safeValue;
  }
  return safeValue;
}

function getBrandFilters() {
  return brandFilterList ? Array.from(brandFilterList.querySelectorAll(".brand-filter")) : [];
}

function updateDeptTreeCounts(productsList = mergeProductsById(fallbackProducts, loadCatalogProductsList())) {
  const list = Array.isArray(productsList) ? productsList : [];
  const counts = { all: list.length };
  list.forEach((item) => {
    const collections = normalizeCollectionValues(item.collections, item.category);
    collections.forEach((cat) => {
      const c = String(cat).toLowerCase().trim();
      counts[c] = (counts[c] || 0) + 1;
    });
  });
  document.querySelectorAll("[data-category-count]").forEach((span) => {
    const cat = span.getAttribute("data-category-count");
    if (cat === "all") {
      span.textContent = `(${list.length})`;
    } else {
      const cnt = counts[cat] || 0;
      span.textContent = cnt ? `(${cnt})` : "";
    }
  });
}

const BRAND_ALIAS_MAP = {
  "adata": "ADATA", "adeta": "ADATA", "adataa": "ADATA",
  "dell": "Dell", "deel": "Dell", "dells": "Dell", "dellt": "Dell",
  "lenovo": "Lenovo", "lenovol": "Lenovo", "lenov": "Lenovo", "lenovo ": "Lenovo",
  "hp": "HP", "hpp": "HP", " h.p.": "HP",
  "asus": "ASUS", "asuss": "ASUS", "assus": "ASUS",
  "acer": "Acer", "acerr": "Acer", "acers": "Acer",
  "samsung": "Samsung", "samsun": "Samsung", "samsumg": "Samsung",
  "apple": "Apple", "appl": "Apple", "aple": "Apple",
  "intel": "Intel", "intell": "Intel", "intel ": "Intel",
  "amd": "AMD", "a.m.d.": "AMD",
  "logitech": "Logitech", "logitec": "Logitech", "logitechh": "Logitech",
  "boAt": "boAt", "boat": "boAt", "boatt": "boAt",
  "jbl": "JBL", "j.b.l.": "JBL",
  "sony": "Sony", "sonyy": "Sony",
  "canon": "Canon", "cannon": "Canon",
  "epson": "Epson", "epsom": "Epson",
  "brother": "Brother", "brohter": "Brother"
};

function normalizeBrandKey(value) {
  const raw = String(value || "").trim();
  const lower = raw.toLowerCase();
  if (BRAND_ALIAS_MAP[lower]) {
    return BRAND_ALIAS_MAP[lower].toLowerCase();
  }
  return lower;
}

function getCanonicalBrandLabel(rawBrand) {
  const lower = String(rawBrand || "").trim().toLowerCase();
  return BRAND_ALIAS_MAP[lower] || String(rawBrand || "").trim();
}

function choosePreferredBrandLabel(currentValue, nextValue) {
  const current = String(currentValue || "").trim();
  const next = String(nextValue || "").trim();
  if (!current) {
    return next;
  }
  if (!next) {
    return current;
  }
  const currentHasUpper = /[A-Z]/.test(current);
  const nextHasUpper = /[A-Z]/.test(next);
  if (!currentHasUpper && nextHasUpper) {
    return next;
  }
  return current;
}

function getProductsForBrandOptions(sourceProducts) {
  const selectedCategory = categoryFilter.value;
  const selectedSegment = segmentFilter?.value || "all";
  const query = searchInput.value.trim().toLowerCase();
  const minPrice = Number(minPriceRange.value);
  const maxPrice = Number(maxPriceRange.value);
  const priceFloor = Math.min(minPrice, maxPrice);
  const priceCeil = Math.max(minPrice, maxPrice);

  return sourceProducts.filter((item) => {
    const collections = normalizeCollectionValues(item.collections, item.category);
    const queryMatch = !query || `${item.name} ${item.brand} ${item.category} ${collections.join(" ")}`.toLowerCase().includes(query);
    const categoryMatch = categoryMatchesSelection(selectedCategory, collections);
    const segmentMatch = selectedSegment === "all" || item.segment === selectedSegment;
    const priceMatch = Number(item.price || 0) >= priceFloor && Number(item.price || 0) <= priceCeil;
    const ratingMatch = Number(item.rating || 0) >= selectedMinRating;
    return queryMatch && categoryMatch && segmentMatch && priceMatch && ratingMatch;
  });
}

let _brandSeeMoreExpanded = false;
const BRAND_FILTER_VISIBLE_COUNT = 10;
let _brandSeeMoreDelegationAttached = false;

function syncDynamicBrandUI(sourceProducts = mergeProductsById(fallbackProducts, loadCatalogProductsList())) {
  if (!brandFilterList) {
    return;
  }

  /* One-time delegation handler for "See More" toggle */
  if (!_brandSeeMoreDelegationAttached) {
    _brandSeeMoreDelegationAttached = true;
    brandFilterList.addEventListener("click", (evt) => {
      const btn = evt.target.closest(".brand-see-more-btn");
      if (btn) {
        evt.preventDefault();
        _brandSeeMoreExpanded = !_brandSeeMoreExpanded;
        syncDynamicBrandUI();
      }
    });
  }

  const selectedBrands = getSelectedBrands();
  const selectedBrandKeys = new Set(selectedBrands.map((brand) => normalizeBrandKey(brand)));
  const optionMap = new Map();
  const relevantProducts = getProductsForBrandOptions(sourceProducts);
  const productsForOptions = [...relevantProducts, ...sourceProducts.filter((item) => selectedBrandKeys.has(normalizeBrandKey(item.brand)))];

  productsForOptions.forEach((item) => {
    const brand = String(item?.brand || "").trim();
    if (!brand) {
      return;
    }
    const key = normalizeBrandKey(brand);
    const canonicalLabel = getCanonicalBrandLabel(brand);
    const existing = optionMap.get(key);
    optionMap.set(key, {
      key,
      label: choosePreferredBrandLabel(existing?.label, canonicalLabel)
    });
  });

  const options = Array.from(optionMap.values()).sort((left, right) => left.label.localeCompare(right.label));
  if (!options.length) {
    brandFilterList.innerHTML = "<p class='brand-filter-empty'>No brands match the current filters.</p>";
    return;
  }

  const needsToggle = options.length > BRAND_FILTER_VISIBLE_COUNT;
  const isCollapsed = needsToggle && !_brandSeeMoreExpanded;

  /* Major brands requested by standard Amazon India electronics catalogue */
  const majorBrandsOrder = ["Apple", "Samsung", "ASUS", "Sony", "Lenovo", "HP", "Dell", "OnePlus", "boAt", "Logitech"];

  /* Prioritise selected brands first, followed by major catalog brands, then alphabetical */
  const prioritised = [...options].sort((a, b) => {
    const aSelected = selectedBrandKeys.has(a.key) ? 0 : 1;
    const bSelected = selectedBrandKeys.has(b.key) ? 0 : 1;
    if (aSelected !== bSelected) return aSelected - bSelected;

    const aMajorIdx = majorBrandsOrder.findIndex((m) => m.toLowerCase() === a.key.toLowerCase());
    const bMajorIdx = majorBrandsOrder.findIndex((m) => m.toLowerCase() === b.key.toLowerCase());
    if (aMajorIdx !== -1 && bMajorIdx !== -1) return aMajorIdx - bMajorIdx;
    if (aMajorIdx !== -1) return -1;
    if (bMajorIdx !== -1) return 1;

    return a.label.localeCompare(b.label);
  });

  brandFilterList.className = "brand-filter-list" + (isCollapsed ? " collapsed" : "");

  brandFilterList.innerHTML = prioritised
    .map((option, idx) => {
      const checked = selectedBrandKeys.has(option.key) ? " checked" : "";
      const extraClass = idx >= BRAND_FILTER_VISIBLE_COUNT ? " brand-filter-item-extra" : "";
      return `<label class="brand-checkbox check-item${extraClass}"><input type="checkbox" class="brand-filter" value="${escapeSuggestionHtml(option.label)}"${checked} /> <span>${escapeSuggestionHtml(option.label)}</span></label>`;
    })
    .join("") + (needsToggle
    ? `<button type="button" class="brand-see-more-btn${_brandSeeMoreExpanded ? " expanded" : ""}" id="brandSeeMoreBtn">
        <span>${_brandSeeMoreExpanded ? "See less" : `See more (${options.length - BRAND_FILTER_VISIBLE_COUNT} more)`}</span>
        <span class="see-more-arrow">\u25BC</span>
      </button>`
    : "");
}

function loadCartMap() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return typeof parsed === "object" && parsed ? parsed : {};
  } catch (error) {
    return {};
  }
}

function saveCartMap(cartMap) {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartMap));
  } catch (error) {
    return;
  }
}

function loadWishlistIds() {
  try {
    const raw = localStorage.getItem(WISHLIST_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map((item) => String(item).trim()).filter(Boolean) : [];
  } catch (error) {
    return [];
  }
}

function saveWishlistIds(ids) {
  try {
    localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(Array.from(new Set(ids.map((item) => String(item).trim()).filter(Boolean)))));
  } catch (error) {
    return;
  }
}

// Phase 85: snapshot the catalog price when an item is saved so wishlist.html
// can prove a real price drop (current price < savedPrice).
const WISHLIST_PRICE_SNAPSHOT_KEY = "electromart_wishlist_price_snapshots_v1";

function loadWishlistPriceSnapshots() {
  try {
    const raw = localStorage.getItem(WISHLIST_PRICE_SNAPSHOT_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch (error) {
    return {};
  }
}

function resolveWishlistSnapshotPrice(productId) {
  const id = String(productId || "").trim();
  if (!id) return null;
  let product = window.EM_CATALOG_MAP && window.EM_CATALOG_MAP[id];
  if (!product && Array.isArray(window.EM_CATALOG)) {
    product = window.EM_CATALOG.find((item) => item && String(item.id) === id);
  }
  if (!product) {
    try {
      const raw = localStorage.getItem(CATALOG_STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      if (parsed && typeof parsed === "object") product = parsed[id];
    } catch (error) {}
  }
  const price = Number(product && (product.price !== undefined ? product.price : product.currentPrice));
  return Number.isFinite(price) && price >= 0 ? price : null;
}

function recordWishlistPriceSnapshot(productId, explicitPrice) {
  const id = String(productId || "").trim();
  if (!id) return;
  const price = explicitPrice !== undefined && Number.isFinite(Number(explicitPrice))
    ? Number(explicitPrice)
    : resolveWishlistSnapshotPrice(id);
  if (!Number.isFinite(price) || price < 0) return;
  try {
    const snapshots = loadWishlistPriceSnapshots();
    snapshots[id] = { savedPrice: price, savedAt: new Date().toISOString() };
    localStorage.setItem(WISHLIST_PRICE_SNAPSHOT_KEY, JSON.stringify(snapshots));
  } catch (error) {}
}

function removeWishlistPriceSnapshot(productId) {
  const id = String(productId || "").trim();
  if (!id) return;
  try {
    const snapshots = loadWishlistPriceSnapshots();
    if (Object.prototype.hasOwnProperty.call(snapshots, id)) {
      delete snapshots[id];
      localStorage.setItem(WISHLIST_PRICE_SNAPSHOT_KEY, JSON.stringify(snapshots));
    }
  } catch (error) {}
}

function isWishlisted(productId) {
  return loadWishlistIds().includes(String(productId));
}

function toggleWishlist(productId) {
  const key = String(productId).trim();
  if (!key) {
    return false;
  }
  const ids = loadWishlistIds();
  if (ids.includes(key)) {
    saveWishlistIds(ids.filter((item) => item !== key));
    removeWishlistPriceSnapshot(key);
    return false;
  }
  saveWishlistIds([key, ...ids]);
  recordWishlistPriceSnapshot(key);
  return true;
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

function cacheCatalogProduct(product) {
  if (!product || !product.id) {
    return;
  }
  const key = String(product.id).trim();
  if (!key) {
    return;
  }
  const next = loadCatalogMap();
  const existing = next[key] || {};
  next[key] = {
    ...existing,
    ...product,
    id: key,
    name: product.name || existing.name || `Product #${key}`,
    price: Number(product.price ?? existing.price ?? 0),
    listPrice: Number(product.listPrice ?? existing.listPrice ?? product.price ?? 0),
    rating: Number(product.rating ?? existing.rating ?? 0),
    stock: Number(product.stock ?? existing.stock ?? 0),
    moq: Number(product.moq ?? existing.moq ?? 0),
    image: product.image || existing.image || fallbackImage(),
    images: Array.isArray(product.images) ? product.images : (Array.isArray(existing.images) ? existing.images : []),
    videos: Array.isArray(product.videos) ? product.videos : (Array.isArray(existing.videos) ? existing.videos : []),
    media: Array.isArray(product.media) ? product.media : (Array.isArray(existing.media) ? existing.media : []),
    keywords: Array.isArray(product.keywords) ? product.keywords : (Array.isArray(existing.keywords) ? existing.keywords : []),
    description: String(product.description ?? existing.description ?? "").trim(),
    sku: String(product.sku ?? existing.sku ?? "").trim(),
    status: String(product.status ?? existing.status ?? "active"),
    fulfillment: String(product.fulfillment ?? existing.fulfillment ?? "fbm"),
    featured: Boolean(product.featured ?? existing.featured ?? false)
  };
  saveCatalogMap(next);
}

function cacheCatalogProducts(productsList) {
  if (!Array.isArray(productsList) || !productsList.length) {
    return;
  }
  const next = loadCatalogMap();
  let changed = false;
  productsList.forEach((product) => {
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
      price: Number(product.price ?? existing.price ?? 0),
      listPrice: Number(product.listPrice ?? existing.listPrice ?? product.price ?? 0),
      rating: Number(product.rating ?? existing.rating ?? 0),
      stock: Number(product.stock ?? existing.stock ?? 0),
      moq: Number(product.moq ?? existing.moq ?? 0),
      image: product.image || existing.image || fallbackImage(),
      images: Array.isArray(product.images) ? product.images : (Array.isArray(existing.images) ? existing.images : []),
      videos: Array.isArray(product.videos) ? product.videos : (Array.isArray(existing.videos) ? existing.videos : []),
      media: Array.isArray(product.media) ? product.media : (Array.isArray(existing.media) ? existing.media : []),
      keywords: Array.isArray(product.keywords) ? product.keywords : (Array.isArray(existing.keywords) ? existing.keywords : []),
      description: String(product.description ?? existing.description ?? "").trim(),
      sku: String(product.sku ?? existing.sku ?? "").trim(),
      status: String(product.status ?? existing.status ?? "active"),
      fulfillment: String(product.fulfillment ?? existing.fulfillment ?? "fbm"),
      featured: Boolean(product.featured ?? existing.featured ?? false)
    };
    changed = true;
  });
  if (changed) {
    saveCatalogMap(next);
  }
}

function syncCartCount() {
  const cartMap = loadCartMap();
  const total = Object.values(cartMap).reduce((sum, qty) => sum + Number(qty || 0), 0);
  if (cartCount) {
    cartCount.textContent = String(total);
  }
}

function addProductToCart(productId) {
  const cartMap = loadCartMap();
  const key = String(productId);
  cartMap[key] = (Number(cartMap[key]) || 0) + 1;
  saveCartMap(cartMap);
  syncCartCount();
}

function getSelectedBrands() {
  return getBrandFilters().filter((checkbox) => checkbox.checked).map((checkbox) => checkbox.value);
}

function money(value) {
  return inrFormatter.format(Number(value || 0));
}

function getProductShortDescription(product) {
  const raw = String(product?.description || "").trim();
  if (raw) {
    return raw.replace(/\s+/g, " ").slice(0, 160);
  }
  return `${product?.brand || "ElectroMart"} ${categoryLabel(product?.category)} range with trusted ratings, strong delivery support, and buyer-friendly pricing.`;
}

function loadSearchHistory() {
  try {
    const raw = localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map((item) => String(item).trim()).filter(Boolean) : [];
  } catch (error) {
    return [];
  }
}

function saveSearchHistory(entries) {
  try {
    const unique = Array.from(new Set(entries.map((item) => String(item).trim()).filter(Boolean)));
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

function syncRatingChipUI() {
  ratingChips.forEach((chip) => {
    chip.classList.toggle("active", chip.getAttribute("data-rating") === String(selectedMinRating));
  });
}

function getActiveQuickFilterIds() {
  return quickFilterButtons
    .filter((button) => button.getAttribute("aria-pressed") === "true")
    .map((button) => String(button.getAttribute("data-quick-filter") || ""));
}

function getQuickFilterLabel(filterId) {
  const keys = {
    deals: ["p93_filter_today_deals", "Today's Deals"],
    "rating-4": ["p93_filter_rating_4", "4★ & Above"],
    "price-under-5000": ["p93_filter_under_5000", "Under ₹5,000"],
    "price-under-25000": ["p93_filter_under_25000", "Under ₹25,000"],
    "in-stock": ["p93_filter_in_stock", "In Stock Only"]
  };
  const [key, fallback] = keys[filterId] || [];
  if (!key) return "";
  const lang = String(
    localStorage.getItem("electromart_lang_v1") ||
    localStorage.getItem("electromart_lang") ||
    "en"
  ).toLowerCase();
  const dictionary = window.EM_TRANSLATIONS?.[lang] || window.TRANSLATIONS?.[lang] || {};
  return dictionary[key] || fallback;
}

function hasActiveFilterCriteria() {
  const state = getCurrentFilterState();
  return state.hasAnyConstraints ||
    selectedMinDiscount > 0 ||
    getActiveQuickFilterIds().length > 0 ||
    ["payOnDelivery", "freeDelivery", "nextDayDelivery", "inStockOnly"]
      .some((id) => document.getElementById(id)?.checked) ||
    Boolean(document.querySelector(".price-preset-btn.active"));
}

function syncQuickFilterChips() {
  const activeFilters = new Set(getActiveQuickFilterIds());
  quickFilterButtons.forEach((button) => {
    const active = activeFilters.has(String(button.getAttribute("data-quick-filter") || ""));
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });
  if (quickFiltersClear) {
    quickFiltersClear.hidden = !hasActiveFilterCriteria();
  }
}

function showFilterChipFeedback(message) {
  if (!filterChipFeedback) {
    return;
  }
  window.clearTimeout(filterChipFeedbackTimer);
  if (!message) {
    filterChipFeedback.hidden = true;
    filterChipFeedback.textContent = "";
    return;
  }
  filterChipFeedback.hidden = false;
  filterChipFeedback.textContent = message;
  filterChipFeedbackTimer = window.setTimeout(() => {
    filterChipFeedback.hidden = true;
    filterChipFeedback.textContent = "";
  }, 2600);
}

function getProductStockState(product) {
  const stock = Number(product?.stock);
  if (Number.isFinite(stock)) {
    if (stock <= 0) {
      return { rank: 2, label: "Out of stock" };
    }
    if (stock <= 3) {
      return { rank: 1, label: `Low stock: ${stock} left` };
    }
    return { rank: 0, label: "In stock" };
  }
  return { rank: 0, label: "In stock" };
}

function updatePriceLabels() {
  minPriceValue.textContent = money(minPriceRange.value);
  maxPriceValue.textContent = money(maxPriceRange.value);
}

function escapeSuggestionHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeSuggestionRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function highlightSuggestionQuery(text, query) {
  const raw = String(text || "");
  const cleanQuery = String(query || "").trim();
  if (!cleanQuery) {
    return escapeSuggestionHtml(raw);
  }

  const matcher = new RegExp(`(${escapeSuggestionRegExp(cleanQuery)})`, "ig");
  const parts = raw.split(matcher);
  if (parts.length === 1) {
    return escapeSuggestionHtml(raw);
  }

  return parts
    .map((part, index) => (index % 2 === 1 ? `<mark>${escapeSuggestionHtml(part)}</mark>` : escapeSuggestionHtml(part)))
    .join("");
}

function renderSuggestionCard(item, query) {
  const media =
    item.type === "product" && item.image
      ? `
        <span class="suggestion-media suggestion-thumb" aria-hidden="true">
          <img src="${escapeSuggestionHtml(item.image)}" alt="" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">
        </span>
      `
      : `<span class="suggestion-media suggestion-icon suggestion-icon--${escapeSuggestionHtml(item.type)}" aria-hidden="true"></span>`;

  const kicker = item.kicker
    ? `<span class="suggestion-kicker">${escapeSuggestionHtml(item.kicker)}</span>`
    : "";
  const meta = item.meta
    ? `<span class="suggestion-meta">${highlightSuggestionQuery(item.meta, query)}</span>`
    : "";
  const trailingParts = [];
  if (item.priceText) {
    trailingParts.push(`<span class="suggestion-price">${escapeSuggestionHtml(item.priceText)}</span>`);
  }
  if (item.action) {
    trailingParts.push(`<span class="suggestion-action">${escapeSuggestionHtml(item.action)}</span>`);
  }
  const trailing = trailingParts.length
    ? `<span class="suggestion-trailing">${trailingParts.join("")}</span>`
    : "";

  return `
    <button class="suggestion-item suggestion-item--${escapeSuggestionHtml(item.type)}" type="button" data-suggestion-type="${escapeSuggestionHtml(item.type)}" data-suggestion-value="${escapeSuggestionHtml(item.value)}">
      ${media}
      <span class="suggestion-copy">
        ${kicker}
        <span class="suggestion-label">${highlightSuggestionQuery(item.label, query)}</span>
        ${meta}
      </span>
      ${trailing}
    </button>
  `;
}

function renderSuggestionSection(title, items, query) {
  if (!items.length) {
    return "";
  }
  return `
    <section class="suggestion-group">
      <div class="suggestion-group-head">
        <p class="suggestion-group-label">${escapeSuggestionHtml(title)}</p>
        ${title === "Recent Searches" ? '<button class="suggestion-clear" type="button" data-clear-search-history="1">Clear</button>' : ""}
      </div>
      ${items.map((item) => renderSuggestionCard(item, query)).join("")}
    </section>
  `;
}

function renderSuggestionEmptyState(query) {
  return `
    <div class="suggestion-empty">
      <strong>No direct matches yet</strong>
      <span>Press Search to explore all results for "${escapeSuggestionHtml(query)}".</span>
    </div>
  `;
}

function closeSearchSuggestions() {
  if (!searchSuggestions) {
    return;
  }
  searchSuggestions.hidden = true;
  searchSuggestions.innerHTML = "";
  searchSuggestions.setAttribute("aria-hidden", "true");
  searchInput?.setAttribute("aria-expanded", "false");
  searchInput?.removeAttribute("aria-activedescendant");
  resetSearchSuggestionNavigation();
}

function clearSearchHistory() {
  saveSearchHistory([]);
}

let activeSearchSuggestionIndex = -1;

function getSearchSuggestionButtons() {
  return searchSuggestions
    ? Array.from(searchSuggestions.querySelectorAll("[data-suggestion-type]"))
    : [];
}

function prepareSearchSuggestionAccessibility() {
  if (!searchSuggestions || !searchInput) {
    return;
  }
  searchSuggestions.setAttribute("role", "listbox");
  searchSuggestions.setAttribute("aria-hidden", searchSuggestions.hidden ? "true" : "false");
  searchInput.setAttribute("aria-controls", "searchSuggestions");
  searchInput.setAttribute("aria-expanded", searchSuggestions.hidden ? "false" : "true");
  getSearchSuggestionButtons().forEach((item, index) => {
    if (!item.id) {
      item.id = `products-search-suggestion-${index}`;
    }
    item.setAttribute("role", "option");
    item.setAttribute("aria-selected", item.classList.contains("is-active") ? "true" : "false");
  });
}

function resetSearchSuggestionNavigation() {
  activeSearchSuggestionIndex = -1;
  getSearchSuggestionButtons().forEach((item) => {
    item.classList.remove("is-active");
    item.setAttribute("aria-selected", "false");
  });
  searchInput?.removeAttribute("aria-activedescendant");
}

function setActiveSearchSuggestionIndex(nextIndex) {
  const items = getSearchSuggestionButtons();
  if (!items.length) {
    activeSearchSuggestionIndex = -1;
    return -1;
  }
  const safeIndex = Math.max(0, Math.min(nextIndex, items.length - 1));
  activeSearchSuggestionIndex = safeIndex;
  items.forEach((item, index) => {
    const active = index === safeIndex;
    item.classList.toggle("is-active", active);
    item.setAttribute("aria-selected", active ? "true" : "false");
  });
  searchInput?.setAttribute("aria-activedescendant", items[safeIndex].id);
  items[safeIndex].scrollIntoView({ block: "nearest" });
  return safeIndex;
}

function moveActiveSearchSuggestion(direction) {
  const items = getSearchSuggestionButtons();
  if (!items.length) {
    return false;
  }
  if (activeSearchSuggestionIndex < 0) {
    setActiveSearchSuggestionIndex(direction > 0 ? 0 : items.length - 1);
    return true;
  }
  const nextIndex = (activeSearchSuggestionIndex + direction + items.length) % items.length;
  setActiveSearchSuggestionIndex(nextIndex);
  return true;
}

function activateActiveSearchSuggestion() {
  const items = getSearchSuggestionButtons();
  if (activeSearchSuggestionIndex < 0 || !items[activeSearchSuggestionIndex]) {
    return false;
  }
  const activeItem = items[activeSearchSuggestionIndex];
  const type = activeItem.getAttribute("data-suggestion-type");
  const value = String(activeItem.getAttribute("data-suggestion-value") || "").trim();
  handleSuggestionSelection(type, value);
  return true;
}

function handleSearchSuggestionKeydown(event) {
  if (!searchSuggestions || !searchInput) {
    return;
  }
  if (event.key === "Escape") {
    if (!searchSuggestions.hidden) {
      event.preventDefault();
      closeSearchSuggestions();
    }
    return;
  }
  if (event.key === "Tab") {
    if (searchSuggestions.hidden) {
      return;
    }
    const items = getSearchSuggestionButtons();
    if (!items.length) {
      if (event.shiftKey) {
        closeSearchSuggestions();
      }
      return;
    }
    if (event.shiftKey) {
      closeSearchSuggestions();
      return;
    }
    event.preventDefault();
    const nextIndex = activeSearchSuggestionIndex >= 0 ? activeSearchSuggestionIndex : 0;
    setActiveSearchSuggestionIndex(nextIndex);
    items[nextIndex].focus();
    return;
  }
  if (!["ArrowDown", "ArrowUp", "Enter"].includes(event.key)) {
    return;
  }
  if (searchSuggestions.hidden) {
    renderSearchSuggestions();
  }
  const items = getSearchSuggestionButtons();
  if (!items.length) {
    return;
  }
  if (event.key === "ArrowDown") {
    event.preventDefault();
    moveActiveSearchSuggestion(1);
    return;
  }
  if (event.key === "ArrowUp") {
    event.preventDefault();
    moveActiveSearchSuggestion(-1);
    return;
  }
  if (event.key === "Enter" && activeSearchSuggestionIndex >= 0) {
    event.preventDefault();
    activateActiveSearchSuggestion();
  }
}

function handleSuggestionSelection(type, value) {
  closeSearchSuggestions();
  if (type === "product" && value) {
    window.location.href = `product-detail.html?id=${encodeURIComponent(value)}`;
    return;
  }
  if (type === "category" && value) {
    rememberSearchQuery(categoryLabel(value));
    syncSearchCategoryControls(value);
    searchInput.value = "";
    fetchProductsFromApi();
    return;
  }
  if (type === "history" && value) {
    searchInput.value = value;
    rememberSearchQuery(value);
    fetchProductsFromApi();
  }
}

function renderSearchSuggestions() {
  if (!searchSuggestions || !searchInput) {
    return;
  }
  const query = String(searchInput.value || "").trim().toLowerCase();
  if (!query) {
    const recent = loadSearchHistory();
    if (!recent.length) {
      closeSearchSuggestions();
      return;
    }
    searchSuggestions.innerHTML = renderSuggestionSection(
      "Recent Searches",
      recent.map((item) => ({
        type: "history",
        value: item,
        label: item,
        meta: "Recent search",
        kicker: "Recent",
        action: "Use"
      })),
      ""
    );
    searchSuggestions.hidden = false;
    prepareSearchSuggestionAccessibility();
    resetSearchSuggestionNavigation();
    return;
  }
  if (query.length < 2) {
    closeSearchSuggestions();
    return;
  }

  const sourceProducts = mergeProductsById(fallbackProducts, loadCatalogProductsList());
  const categoryMatches = Array.from(new Set(sourceProducts
    .map((item) => normalizeCategory(item.category))
    .filter((category) => category && categoryLabel(category).toLowerCase().includes(query))))
    .slice(0, 2)
    .map((category) => ({
      type: "category",
      value: category,
      label: categoryLabel(category),
      meta: "Browse category",
      kicker: "Category",
      action: "Browse"
    }));

  const productMatches = sourceProducts
    .filter((item) => `${item.name} ${item.brand} ${item.category}`.toLowerCase().includes(query))
    .map((item) => {
      const stockState = getProductStockState(item);
      return {
        type: "product",
        value: String(item.id),
        label: item.name,
        meta: `${item.brand || "ElectroMart"} | ${categoryLabel(normalizeCategory(item.category))} | ${stockState.label}`,
        kicker: Number(item.rating || 0) > 0 ? `${Number(item.rating).toFixed(1)} star rated` : "Top match",
        stockRank: stockState.rank,
        priceText: money(item.price),
        action: "View",
        image: normalizeImageUrl(item.image) || fallbackImage()
      };
    })
    .sort((a, b) => a.stockRank - b.stockRank || a.label.localeCompare(b.label))
    .slice(0, 4);

  const markup = [
    renderSuggestionSection("Categories", categoryMatches, query),
    renderSuggestionSection("Top Matches", productMatches, query)
  ]
    .filter(Boolean)
    .join("");

  if (!markup) {
    searchSuggestions.innerHTML = renderSuggestionEmptyState(String(searchInput.value || "").trim());
    searchSuggestions.hidden = false;
    prepareSearchSuggestionAccessibility();
    resetSearchSuggestionNavigation();
    return;
  }

  searchSuggestions.innerHTML = markup;
  searchSuggestions.hidden = false;
  prepareSearchSuggestionAccessibility();
  resetSearchSuggestionNavigation();
}

function handleSuggestionListKeydown(event) {
  const suggestion = event.target.closest("[data-suggestion-type]");
  if (!suggestion) {
    return;
  }
  const items = getSearchSuggestionButtons();
  const currentIndex = items.indexOf(suggestion);
  if (currentIndex < 0) {
    return;
  }
  if (event.key === "ArrowDown") {
    event.preventDefault();
    const nextIndex = (currentIndex + 1) % items.length;
    setActiveSearchSuggestionIndex(nextIndex);
    items[nextIndex].focus();
    return;
  }
  if (event.key === "ArrowUp") {
    event.preventDefault();
    const nextIndex = (currentIndex - 1 + items.length) % items.length;
    setActiveSearchSuggestionIndex(nextIndex);
    items[nextIndex].focus();
    return;
  }
  if (event.key === "Tab") {
    if (event.shiftKey) {
      event.preventDefault();
      if (currentIndex === 0) {
        searchInput.focus();
        setActiveSearchSuggestionIndex(0);
        return;
      }
      const prevIndex = currentIndex - 1;
      setActiveSearchSuggestionIndex(prevIndex);
      items[prevIndex].focus();
      return;
    }
    if (currentIndex === items.length - 1) {
      window.setTimeout(() => closeSearchSuggestions(), 0);
      return;
    }
    event.preventDefault();
    const nextIndex = currentIndex + 1;
    setActiveSearchSuggestionIndex(nextIndex);
    items[nextIndex].focus();
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    closeSearchSuggestions();
    searchInput.focus();
    return;
  }
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    const type = suggestion.getAttribute("data-suggestion-type");
    const value = String(suggestion.getAttribute("data-suggestion-value") || "").trim();
    handleSuggestionSelection(type, value);
  }
}

function mapSort(value) {
  if (value === "price-asc" || value === "price-low") {
    return "price_asc";
  }
  if (value === "price-desc" || value === "price-high") {
    return "price_desc";
  }
  if (value === "rating-desc" || value === "rating") {
    return "rating_desc";
  }
  if (value === "newest") {
    return "newest";
  }
  if (value === "bestseller") {
    return "bestseller";
  }
  return "relevance";
}

function fallbackImage() {
  return "./product-placeholder.svg";
}

function normalizeImageUrl(value) {
  const rawValue = String(value || "").trim();
  if (rawValue.startsWith("data:image/") || rawValue.startsWith("data:video/")) {
    return rawValue;
  }
  let raw = rawValue.includes(";") || rawValue.includes("|")
    ? (rawValue.split(/[;|]/).map((item) => item.trim()).find(Boolean) || "")
    : rawValue;
  // Phase 65: legacy seed rows still point at this retired Unsplash photo, which
  // now returns HTTP 404. Rewrite it before it ever reaches the image element.
  raw = raw.replace("photo-1517336714739-489689fd1ca8", "photo-1496181133206-80ce9b88a853");
  if (!raw) {
    return "";
  }
  if (raw.startsWith("data:image/")) {
    return raw;
  }
  if (raw.startsWith("blob:")) {
    return raw;
  }
  if (raw.startsWith("/")) {
    return raw;
  }

  const isLikelyDomainWithoutProtocol = /^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(raw);
  let normalized = raw;
  if (normalized.startsWith("//")) {
    normalized = `https:${normalized}`;
  } else if (!/^https?:\/\//i.test(normalized) && isLikelyDomainWithoutProtocol) {
    normalized = `https://${normalized}`;
  } else if (!/^https?:\/\//i.test(normalized)) {
    return normalized;
  }
  try {
    const url = new URL(normalized);
    const host = url.hostname.toLowerCase();
    if (host.includes("drive.google.com")) {
      const fileId = url.searchParams.get("id") || url.pathname.split("/d/")[1]?.split("/")[0];
      if (fileId) {
        return `https://drive.google.com/uc?export=view&id=${fileId}`;
      }
    }
    if (host.includes("dropbox.com")) {
      url.searchParams.delete("dl");
      url.searchParams.set("raw", "1");
      return url.toString();
    }
    if (host.includes("m.media-amazon.com") || host.includes("images-amazon.com")) {
      url.pathname = url.pathname.replace(/\._[^/.]+_\./, ".");
      return url.toString();
    }
    return url.toString();
  } catch (error) {
    return "";
  }
}

function normalizeCategory(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "accessories") {
    return "accessory";
  }
  if (raw === "computers") {
    return "computer";
  }
  return raw || "accessory";
}

function normalizeCollectionValues(value, fallbackCategory = "") {
  const list = Array.isArray(value)
    ? value
    : String(value || "").split(/[;|,]+/);
  const normalized = list
    .map((item) => normalizeCategory(item))
    .filter(Boolean)
    .filter((item) => item !== "all" && item !== "all-products");
  const fallback = normalizeCategory(fallbackCategory);
  if (fallback && !normalized.includes(fallback)) {
    normalized.unshift(fallback);
  }
  return [...new Set(normalized)].slice(0, 8);
}

function isLaptopFamilyToken(token) {
  const value = normalizeCategory(token);
  if (!value) {
    return false;
  }
  if (["laptop", "all-laptop", "touch-laptop", "ryzen-laptops", "renewed-laptops", "business-laptop"].includes(value)) {
    return true;
  }
  return /^(acer|asus|dell|hp|lenovo)-laptop$/.test(value);
}

function categoryMatchesSelection(selectedCategory, productCollections) {
  if (selectedCategory === "all") {
    return true;
  }
  const tokens = Array.isArray(productCollections)
    ? productCollections.map((item) => normalizeCategory(item))
    : [];
  if (tokens.includes(selectedCategory)) {
    return true;
  }

  if (selectedCategory === "all-laptop") {
    return tokens.some(isLaptopFamilyToken);
  }

  if (selectedCategory === "laptop") {
    return tokens.includes("laptop") || tokens.some(isLaptopFamilyToken);
  }

  const brandLaptopMatch = selectedCategory.match(/^([a-z0-9]+)-laptop$/);
  if (brandLaptopMatch) {
    const brandToken = brandLaptopMatch[1];
    return (tokens.includes("laptop") && tokens.includes(brandToken)) || tokens.includes(selectedCategory);
  }

  return false;
}

const LISTING_SEARCH_SYNONYM_GROUPS = [
  ["mobile", "mobiles", "phone", "phones", "smartphone", "smartphones", "cellphone", "cellphones", "tablet", "tablets"],
  ["laptop", "laptops", "notebook", "notebooks"],
  ["computer", "computers", "desktop", "desktops", "pc", "pcs"],
  ["audio", "headphone", "headphones", "earphone", "earphones", "earbud", "earbuds", "speaker", "speakers"],
  ["printer", "printers"],
  ["accessory", "accessories"],
  ["tv", "television", "televisions"]
];

const LISTING_MOBILE_INTENT_TOKENS = ["mobile", "mobiles", "phone", "phones", "smartphone", "smartphones", "cellphone", "cellphones", "tablet", "tablets"];

const LISTING_ACCESSORY_PATTERN = /(battery|batteries|charger|charging|cable|cord|adapter|adaptor|case|cases|cover|covers|guard|tempered|skin|stylus|holder|stand|mount|powerbank|hub|dock|sleeve|bag|mouse|keyboard|accessor(?:y|ies))/i;

function tokenizeListingSearchText(value) {
  return String(value || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function expandListingSearchTokens(query) {
  const baseTokens = tokenizeListingSearchText(query);
  const expanded = new Set(baseTokens);
  baseTokens.forEach((token) => {
    const group = LISTING_SEARCH_SYNONYM_GROUPS.find((items) => items.includes(token));
    if (group) {
      group.forEach((item) => expanded.add(item));
    }
  });
  return expanded;
}

function hasMobileListingIntent(expandedTokens) {
  return LISTING_MOBILE_INTENT_TOKENS.some((token) => expandedTokens.has(token));
}

function getListingSearchFields(item) {
  const keywords = Array.isArray(item.keywords) ? item.keywords.join(" ") : String(item.keywords || "");
  const collections = normalizeCollectionValues(item.collections, item.category);
  return {
    name: String(item.name || "").toLowerCase(),
    brand: String(item.brand || "").toLowerCase(),
    sku: String(item.sku || "").toLowerCase(),
    keywords: keywords.toLowerCase(),
    category: String(item.category || "").toLowerCase(),
    collections: collections.join(" ").toLowerCase(),
    collectionTokens: collections.map((entry) => String(entry || "").toLowerCase())
  };
}

function productMatchesSearchQuery(item, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) {
    return true;
  }
  const fields = getListingSearchFields(item);
  const fullText = `${fields.name} ${fields.brand} ${fields.sku} ${fields.keywords} ${fields.category} ${fields.collections}`;
  if (fullText.includes(q)) {
    return true;
  }
  const expanded = expandListingSearchTokens(q);
  if (expanded.size > 1) {
    const textTokens = new Set(tokenizeListingSearchText(fullText));
    for (const token of expanded) {
      if (textTokens.has(token)) {
        return true;
      }
    }
  }
  return false;
}

function scoreProductRelevance(item, query, expandedTokens, mobileIntent) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) {
    return 0;
  }
  const fields = getListingSearchFields(item);
  const nameTokens = tokenizeListingSearchText(fields.name);
  const allTokens = new Set([
    ...nameTokens,
    ...tokenizeListingSearchText(fields.keywords),
    ...tokenizeListingSearchText(fields.category),
    ...tokenizeListingSearchText(fields.collections)
  ]);
  let score = 0;

  if (fields.name === q) score += 220;
  else if (fields.name.startsWith(q)) score += 140;
  else if (fields.name.includes(q)) score += 90;
  if (fields.brand === q) score += 80;
  else if (fields.brand.includes(q)) score += 45;
  if (fields.sku.includes(q)) score += 35;
  if (fields.keywords.includes(q)) score += 55;
  if (fields.category.includes(q)) score += 60;
  if (fields.collections.includes(q)) score += 60;

  tokenizeListingSearchText(q).forEach((token) => {
    if (
      fields.name.includes(token) ||
      fields.brand.includes(token) ||
      fields.sku.includes(token) ||
      fields.keywords.includes(token) ||
      fields.category.includes(token) ||
      fields.collections.includes(token)
    ) {
      score += 20;
    }
  });

  expandedTokens.forEach((token) => {
    if (token === q) {
      return;
    }
    if (nameTokens.includes(token)) {
      score += 70;
    } else if (allTokens.has(token)) {
      score += 45;
    } else if (
      fields.name.includes(token) ||
      fields.keywords.includes(token) ||
      fields.category.includes(token) ||
      fields.collections.includes(token)
    ) {
      score += 20;
    }
  });

  if (mobileIntent) {
    const mobileCategory = ["mobile", "mobiles", "tablet", "tablets", "smartphone", "smartphones", "phones"]
      .some((token) => fields.collectionTokens.includes(token) || fields.category === token);
    const mobileName = /\b(phone|phones|smartphone|smartphones|tablet|tablets)\b/i.test(fields.name);
    if (mobileCategory || mobileName) {
      score += 90;
    }
    const accessoryText = `${fields.name} ${fields.category} ${fields.collections} ${fields.keywords}`;
    if (LISTING_ACCESSORY_PATTERN.test(accessoryText)) {
      score -= 120;
    }
  }

  return score;
}

function mapCatalogProduct(item) {
  if (!item || !item.id) {
    return null;
  }
  const category = normalizeCategory(item.category);
  const collections = normalizeCollectionValues(item.collections, category);
  return {
    id: String(item.id),
    name: item.name || `Product #${item.id}`,
    brand: item.brand || "Generic",
    category,
    collections,
    segment: String(item.segment || "b2c").toLowerCase(),
    featured: Boolean(item.featured),
    listPrice: Number(item.listPrice || item.price || 0),
    price: Number(item.price || 0),
    rating: Number(item.rating || 0),
    stock: Number(item.stock),
    moq: Number(item.moq || 0),
    image: normalizeImageUrl(item.image) || fallbackImage()
  };
}

function loadCatalogProductsList() {
  const map = loadCatalogMap();
  return Object.values(map)
    .map(mapCatalogProduct)
    .filter((item) => item && item.name && Number(item.price || 0) > 0);
}

function mergeProductsById(...lists) {
  const merged = new Map();
  lists.flat().forEach((item) => {
    if (!item || !item.id) {
      return;
    }
    const normalized = mapCatalogProduct(item);
    if (!normalized) {
      return;
    }
    merged.set(String(normalized.id), normalized);
  });
  return Array.from(merged.values());
}

function getProductHighlights(product) {
  const category = String(product.category || "").toLowerCase();
  const rating = Number(product.rating || 0).toFixed(1);
  const highlights = [`${rating} star customer rating`];

  if (category === "laptop") {
    highlights.push("Performance laptop configuration");
    highlights.push("Fast SSD storage and all-day productivity");
  } else if (category === "mobile") {
    highlights.push("Advanced camera and display setup");
    highlights.push("Long battery backup for daily use");
  } else if (category === "audio") {
    highlights.push("Clear sound with immersive audio profile");
    highlights.push("Comfort fit for long listening sessions");
  } else {
    highlights.push("Durable electronics accessory build");
    highlights.push("Reliable performance for home and office");
  }

  if (product.segment === "b2b" && product.moq) {
    highlights.push(`Bulk ready with MOQ ${product.moq}`);
  } else {
    highlights.push("Eligible for fast dispatch");
  }

  return highlights.slice(0, 3);
}

function hashFromString(str) {
  let hash = 0;
  const s = String(str || "");
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function getReviewCount(product) {
  const hash = hashFromString(product.id);
  const rating = Number(product.rating || 0);
  const base = (hash % 600) + 8;
  const multiplier = rating >= 4.5 ? 1.8 : rating >= 3.5 ? 1.2 : 0.6;
  return Math.max(3, Math.floor(base * multiplier));
}

function renderStarCharacters(rating) {
  const r = Math.max(0, Math.min(5, Number(rating || 0)));
  const full = Math.floor(r);
  const half = r - full >= 0.25 && r - full < 0.75 ? 1 : 0;
  const roundedFull = r - full >= 0.75 ? full + 1 : full;
  const empty = 5 - roundedFull - half;
  return "\u2605".repeat(roundedFull) + (half ? "\u25D0" : "") + "\u2606".repeat(Math.max(0, empty));
}

function handleProductImageError(imgEl) {
  var parent = imgEl.parentElement;
  if (!parent || parent.getAttribute("data-img-failed")) return;
  parent.setAttribute("data-img-failed", "true");
  imgEl.remove();
  var placeholder = document.createElement("div");
  placeholder.className = "product-img-placeholder";
  placeholder.innerHTML = '<div class="placeholder-icon">\uD83D\uDDBC\uFE0F</div><div class="placeholder-text">No Image<br/>Available</div>';
  parent.appendChild(placeholder);
}

function getRibbonLabel(product) {
  const segment = String(product.segment || "b2c").toLowerCase();
  const listPrice = Number(product.listPrice || product.price || 0);
  const price = Number(product.price || 0);
  const discountPercent = listPrice > price ? Math.round(((listPrice - price) / listPrice) * 100) : 0;
  const rating = Number(product.rating || 0);

  /* B2B / Bulk products get their own badge — never consumer badges */
  if (segment === "b2b" && Number(product.moq || 0) > 0) {
    return { label: "Bulk Value", cssClass: "ribbon-bulk" };
  }

  /* Hierarchy: Best Seller > ElectroMart's Choice > Deal > Top Rated */
  /* Only ONE badge per product — first match wins */
  if (rating >= 4.5 && discountPercent > 0) {
    return { label: "Best Seller", cssClass: "ribbon-bestseller" };
  }
  if (product.featured && rating >= 4.5) {
    return { label: "ElectroMart\u2019s Choice", cssClass: "ribbon-featured" };
  }
  if (discountPercent >= 15) {
    return { label: "Deal", cssClass: "ribbon-deal" };
  }
  if (rating >= 4.7) {
    return { label: "Top Rated", cssClass: "ribbon-toprated" };
  }
  if (product.featured) {
    return { label: "Featured", cssClass: "ribbon-featured" };
  }
  return null;
}

/* Coupon eligibility — deterministic per product */
function isCouponEligible(product) {
  const hash = hashFromString(product.id);
  const rating = Number(product.rating || 0);
  const segment = String(product.segment || "b2c").toLowerCase();
  /* ~20% of B2C products with rating > 0 get a coupon */
  if (segment !== "b2c" || rating <= 0) return null;
  if (hash % 5 !== 0) return null;
  const price = Number(product.price || 0);
  let couponAmount;
  if (price >= 50000) couponAmount = 500;
  else if (price >= 10000) couponAmount = 200;
  else if (price >= 1000) couponAmount = 100;
  else couponAmount = 50;
  return couponAmount;
}

function renderActiveFilterMeta() {
  if (!activeFilterMeta) {
    return;
  }
  const state = getCurrentFilterState();
  const minCap = Number(minPriceRange?.min || 0);
  const maxCap = Number(maxPriceRange?.max || 0);
  const summaryBits = [];
  const chips = [];

  if (state.query) {
    const label = `Search: "${state.query}"`;
    summaryBits.push(label);
    chips.push({
      action: "search",
      value: "",
      label,
      ariaLabel: `Remove search ${state.query}`
    });
  }
  if (state.category !== "all") {
    const readableCategory = categoryLabel(state.category);
    const label = `Category: ${readableCategory}`;
    summaryBits.push(label);
    chips.push({
      action: "category",
      value: "all",
      label,
      ariaLabel: `Remove category filter ${readableCategory}`
    });
  }
  if (state.segment !== "all") {
    const label = `Segment: ${state.segment.toUpperCase()}`;
    summaryBits.push(label);
    chips.push({
      action: "segment",
      value: "all",
      label,
      ariaLabel: `Remove segment filter ${state.segment.toUpperCase()}`
    });
  }
  if (state.selectedBrands.length) {
    summaryBits.push(`Brand: ${state.selectedBrands.join(", ")}`);
    state.selectedBrands.forEach((brand) => {
      chips.push({
        action: "brand",
        value: brand,
        label: `Brand: ${brand}`,
        ariaLabel: `Remove brand filter ${brand}`
      });
    });
  }
  if (state.selectedMinRating > 0) {
    const label = `Rating: ${state.selectedMinRating}★ & Up`;
    summaryBits.push(label);
    chips.push({
      action: "rating",
      value: "0",
      label,
      ariaLabel: `Remove rating filter ${state.selectedMinRating} and above`
    });
  }
  if (state.priceFloor > minCap || state.priceCeil < maxCap) {
    const label = `Price: ${money(state.priceFloor)} - ${money(state.priceCeil)}`;
    summaryBits.push(label);
    chips.push({
      action: "price",
      value: "",
      label,
      ariaLabel: `Reset price range filter`
    });
  }
  if (selectedMinDiscount > 0) {
    const label = `Discount: ${selectedMinDiscount}%+ Off`;
    summaryBits.push(label);
    chips.push({
      action: "discount",
      value: "0",
      label,
      ariaLabel: `Remove discount filter ${selectedMinDiscount}% and above`
    });
  }
  const codEl = document.getElementById("payOnDelivery");
  if (codEl && codEl.checked) {
    const label = "Pay on Delivery";
    summaryBits.push(label);
    chips.push({
      action: "pay-on-delivery",
      value: "",
      label,
      ariaLabel: "Remove Pay on Delivery filter"
    });
  }
  const freeDelEl = document.getElementById("freeDelivery");
  if (freeDelEl && freeDelEl.checked) {
    const label = "Free Delivery";
    summaryBits.push(label);
    chips.push({
      action: "free-delivery",
      value: "",
      label,
      ariaLabel: "Remove Free Delivery filter"
    });
  }
  const inStockEl = document.getElementById("inStockOnly");
  if (inStockEl && inStockEl.checked) {
    const label = "Include Out of Stock";
    summaryBits.push(label);
    chips.push({
      action: "in-stock",
      value: "",
      label,
      ariaLabel: "Remove Include Out of Stock filter"
    });
  }
  getActiveQuickFilterIds().forEach((filterId) => {
    const label = getQuickFilterLabel(filterId);
    if (!label) return;
    summaryBits.push(label);
    chips.push({
      action: "quick-filter",
      value: filterId,
      label,
      ariaLabel: `Remove ${label} filter`
    });
  });

  const nextSummary = summaryBits.length ? `Filters: ${summaryBits.join(" | ")}` : "Filters: None";
  activeFilterMeta.textContent = nextSummary;

  const activeContainer = document.getElementById("activeFiltersContainer");
  if (activeFilterChips) {
    if (!chips.length) {
      activeFilterChips.hidden = true;
      activeFilterChips.innerHTML = "";
      if (activeContainer) activeContainer.style.display = "none";
    } else {
      activeFilterChips.hidden = false;
      if (activeContainer) activeContainer.style.display = "block";
      const filterChipMarkup = chips
        .map((chip) => `
          <button
            type="button"
            class="active-filter-chip"
            data-remove-filter="${escapeSuggestionHtml(chip.action)}"
            data-remove-value="${escapeSuggestionHtml(chip.value)}"
            aria-label="${escapeSuggestionHtml(chip.ariaLabel)}"
          >
            <span class="active-filter-chip-label">${escapeSuggestionHtml(chip.label)}</span>
            <span class="active-filter-chip-close" aria-hidden="true">&times;</span>
          </button>
        `)
        .join("");
      const clearAllMarkup = `
        <button
          type="button"
          class="active-filter-chip active-filter-chip--clear-all"
          data-remove-filter="clear-all"
          data-remove-value=""
          aria-label="Clear all active filters"
        >
          <span class="active-filter-chip-label">Clear all filters</span>
        </button>
      `;
      activeFilterChips.innerHTML = `${filterChipMarkup}${clearAllMarkup}`;
    }
  }

  const announcement = chips.length
    ? `Filters updated: ${chips.map((chip) => chip.label).join(", ")}.`
    : "All filters cleared. Broadest product view restored.";
  if (!hasRenderedFilterSummary) {
    hasRenderedFilterSummary = true;
    lastFilterAnnouncement = announcement;
    pendingFilterAnnouncement = "";
    if (filterLiveStatus) {
      filterLiveStatus.textContent = "";
    }
    return;
  }
  pendingFilterAnnouncement = announcement !== lastFilterAnnouncement ? announcement : "";
  lastFilterAnnouncement = announcement;
}

function flushFilterAnnouncement(resultSummary) {
  if (!filterLiveStatus || !pendingFilterAnnouncement) {
    return;
  }
  const combinedMessage = `${pendingFilterAnnouncement} ${resultSummary}`.trim();
  filterLiveStatus.textContent = "";
  window.requestAnimationFrame(() => {
    filterLiveStatus.textContent = combinedMessage;
  });
  pendingFilterAnnouncement = "";
}

function getCurrentFilterState() {
  const query = String(searchInput?.value || "").trim();
  const category = String(categoryFilter?.value || "all").trim();
  const segment = String(segmentFilter?.value || "all").trim();
  const selectedBrands = getSelectedBrands();
  const minPrice = Number(minPriceRange?.value || 0);
  const maxPrice = Number(maxPriceRange?.value || 0);
  const minCap = Number(minPriceRange?.min || 0);
  const maxCap = Number(maxPriceRange?.max || 0);
  const priceFloor = Math.min(minPrice, maxPrice);
  const priceCeil = Math.max(minPrice, maxPrice);

  return {
    query,
    category,
    segment,
    selectedBrands,
    priceFloor,
    priceCeil,
    selectedMinRating,
    hasNonDefaultFilters:
      category !== "all" ||
      segment !== "all" ||
      selectedBrands.length > 0 ||
      selectedMinRating > 0 ||
      selectedMinDiscount > 0 ||
      getActiveQuickFilterIds().length > 0 ||
      priceFloor > minCap ||
      priceCeil < maxCap ||
      ["payOnDelivery", "freeDelivery", "nextDayDelivery", "inStockOnly"]
        .some((id) => document.getElementById(id)?.checked),
    hasAnyConstraints:
      Boolean(query) ||
      category !== "all" ||
      segment !== "all" ||
      selectedBrands.length > 0 ||
      selectedMinRating > 0 ||
      selectedMinDiscount > 0 ||
      getActiveQuickFilterIds().length > 0 ||
      priceFloor > minCap ||
      priceCeil < maxCap ||
      ["payOnDelivery", "freeDelivery", "nextDayDelivery", "inStockOnly"]
        .some((id) => document.getElementById(id)?.checked)
  };
}

function renderEmptyStateCard({ title, message, detail = "", actions = "", chips = "", variant = "default" }) {
  return `
    <section class="empty-state empty-state--${variant}">
      <div class="empty-state-copy">
        <span class="empty-state-badge">${variant === "loading" ? "Searching" : variant === "error" ? "Action needed" : "No matches"}</span>
        <h2 class="empty-state-title">${title}</h2>
        <p class="empty-state-message">${message}</p>
        ${detail ? `<p class="empty-state-detail">${detail}</p>` : ""}
      </div>
      ${actions ? `<div class="empty-state-actions">${actions}</div>` : ""}
      ${chips ? `<div class="empty-state-chips">${chips}</div>` : ""}
    </section>
  `;
}

function renderZeroResultsState() {
  const state = getCurrentFilterState();
  const appliedTags = [];
  if (state.query) {
    appliedTags.push(`Search: "${escapeSuggestionHtml(state.query)}"`);
  }
  if (state.category !== "all") {
    appliedTags.push(`Category: ${escapeSuggestionHtml(categoryLabel(state.category))}`);
  }
  if (state.segment !== "all") {
    appliedTags.push(`Segment: ${escapeSuggestionHtml(state.segment.toUpperCase())}`);
  }
  if (state.selectedBrands.length) {
    appliedTags.push(`Brand: ${escapeSuggestionHtml(state.selectedBrands.join(", "))}`);
  }
  if (state.selectedMinRating > 0) {
    appliedTags.push(`Rating: ${escapeSuggestionHtml(String(state.selectedMinRating))}+`);
  }
  if (state.hasNonDefaultFilters && (state.priceFloor > Number(minPriceRange.min || 0) || state.priceCeil < Number(maxPriceRange.max || 0))) {
    appliedTags.push(`Price: ${escapeSuggestionHtml(money(state.priceFloor))} - ${escapeSuggestionHtml(money(state.priceCeil))}`);
  }
  getActiveQuickFilterIds().forEach((filterId) => {
    const label = getQuickFilterLabel(filterId);
    if (label) appliedTags.push(escapeSuggestionHtml(label));
  });

  const actions = [
    state.query
      ? '<button type="button" class="empty-state-btn empty-state-btn--secondary" data-empty-action="clear-search">Clear search</button>'
      : "",
    state.hasNonDefaultFilters
      ? '<button type="button" class="empty-state-btn" data-empty-action="reset-filters">Reset filters</button>'
      : "",
    '<button type="button" class="empty-state-btn empty-state-btn--ghost" data-empty-action="browse-all">Browse all products</button>'
  ]
    .filter(Boolean)
    .join("");

  const categoryChips = getSearchCategorySlugs()
    .slice(0, 4)
    .map((slug) => `<a class="empty-state-chip" href="products.html?category=${encodeURIComponent(slug)}">${escapeSuggestionHtml(categoryLabel(slug))}</a>`)
    .join("");

  const detail = appliedTags.length
    ? `Try widening the search or removing a few constraints from this set.`
    : "Try a broader keyword or jump into one of the popular product families below.";

  return renderEmptyStateCard({
    title: "No products matched this search",
    message: "We could not find anything for the current search and filter combination.",
    detail,
    actions,
    chips: [
      appliedTags.length
        ? `<div class="empty-state-tags">${appliedTags.slice(0, 5).map((tag) => `<span class="empty-state-tag">${tag}</span>`).join("")}</div>`
        : "",
      categoryChips
        ? `<div class="empty-state-chip-row"><span class="empty-state-chip-label">Popular categories</span>${categoryChips}</div>`
        : ""
    ].filter(Boolean).join(""),
    variant: "zero"
  });
}

function renderErrorStateCard(message) {
  return renderEmptyStateCard({
    title: "We hit a loading issue",
    message,
    detail: "You can try again, or go back to the full catalog while the connection settles.",
    actions: [
      '<button type="button" class="empty-state-btn" data-empty-action="retry-search">Try again</button>',
      '<button type="button" class="empty-state-btn empty-state-btn--ghost" data-empty-action="browse-all">Browse all products</button>'
    ].join(""),
    variant: "error"
  });
}

function debounceFetch() {
  window.clearTimeout(searchDebounceTimer);
  searchDebounceTimer = window.setTimeout(() => {
    fetchProductsFromApi();
  }, 260);
}

function productCard(product) {
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : ((window.EM_TRANSLATIONS && window.EM_TRANSLATIONS.en) ? window.EM_TRANSLATIONS.en : {});

  const segment = product.segment || "b2c";
  const image = normalizeImageUrl(product.image) || fallbackImage();
  const ribbon = getRibbonLabel(product);
  const wishlisted = isWishlisted(product.id);
  const listPrice = Number(product.listPrice || product.price || 0);
  const price = Number(product.price || 0);
  const rating = Number(product.rating || 0);
  const stock = Number(product.stock);
  const reviewCount = getReviewCount(product);
  const discountPercent = listPrice > price ? Math.round(((listPrice - price) / listPrice) * 100) : 0;
  const savings = listPrice > price ? (listPrice - price) : 0;
  const onImageError = "handleProductImageError(this)";
  const couponAmount = isCouponEligible(product);

  /* --- Ribbon / Badge --- */
  let ribbonLabel = ribbon ? ribbon.label : "";
  if (ribbonLabel === "BEST SELLER") {
    ribbonLabel = t.badge_best_seller || "BEST SELLER";
  } else if (ribbonLabel === "DEAL") {
    ribbonLabel = t.deal_badge || "DEAL";
  } else if (ribbonLabel === "BULK VALUE") {
    ribbonLabel = t.bulk_value || "BULK VALUE";
  } else if (ribbonLabel && (ribbonLabel.includes("Choice") || ribbonLabel === "ElectroMart’s Choice")) {
    ribbonLabel = t.electromarts_choice || t.amazons_choice || "ElectroMart's Choice";
  }
  const ribbonHtml = ribbon
    ? `<span class="card-ribbon ${ribbon.cssClass}">${ribbonLabel}</span>`
    : "";

  /* --- Star characters --- */
  const starChars = rating > 0 ? renderStarCharacters(rating) : "";

  /* --- Rating row --- */
  let ratingHtml = "";
  if (rating > 0) {
    ratingHtml = `
      <div class="rating-row">
        <span class="rating-stars-display">${starChars}</span>
        <span class="rating-value-text">${rating.toFixed(1)}</span>
        <span class="rating-count-link">(${reviewCount.toLocaleString("en-IN")})</span>
      </div>`;
  } else {
    ratingHtml = `
      <div class="rating-row">
        <span class="rating-count-link" style="color: #007185; font-size: 12px;">${t.new_arrival || "New arrival"}</span>
      </div>`;
  }

  /* --- Social proof --- */
  let socialProofHtml = "";
  if (reviewCount >= 10) {
    let countStr = "100";
    if (reviewCount >= 500) countStr = "2K";
    else if (reviewCount >= 250) countStr = "1K";
    else if (reviewCount >= 100) countStr = "500";
    else if (reviewCount >= 50) countStr = "200";
    const proofTemplate = t.bought_in_past_month || "{count}+ bought in past month";
    socialProofHtml = `<p class="card-social-proof">${proofTemplate.replace("{count}", countStr)}</p>`;
  }

  /* --- Price section --- */
  let priceHtml = `
    <div class="price-section">
      ${discountPercent >= 10 ? `<span class="price-deal-tag">-${discountPercent}%</span>` : ""}
      <div class="price-current-amazon">
        <span class="price-symbol">₹</span>${price.toLocaleString("en-IN")}
      </div>`;
  if (discountPercent > 0) {
    priceHtml += `
      <div class="price-mrp-row">
        <span class="mrp-label">${t.mrp || "M.R.P.:"}</span>
        <span class="mrp-value">₹${listPrice.toLocaleString("en-IN")}</span>
        <span class="price-discount-tag">(${discountPercent}% ${t.percent_off || "off"})</span>
      </div>`;
    if (savings > 0) {
      priceHtml += `<div class="price-savings-row">${t.you_save || "You save:"} ₹${savings.toLocaleString("en-IN")}</div>`;
    }
  }
  priceHtml += `</div>`;

  /* --- Coupon checkbox --- */
  let couponHtml = "";
  if (couponAmount) {
    couponHtml = `
      <label class="card-coupon-box">
        <input type="checkbox" class="card-coupon-checkbox" data-product-id="${product.id}" data-coupon-amount="${couponAmount}" />
        <span class="card-coupon-text">${t.apply_coupon_prefix || "Apply"} <strong>₹${couponAmount}</strong> ${t.apply_coupon_suffix || "coupon"}</span>
      </label>`;
  }

  /* --- Stock urgency --- */
  let stockUrgencyHtml = "";
  if (Number.isFinite(stock) && stock > 0 && stock <= 5) {
    const urgencyText = t.only_left_stock
      ? t.only_left_stock.replace("{count}", stock)
      : `Only ${stock} left in stock — order soon`;
    stockUrgencyHtml = `<div class="card-stock-urgency">${urgencyText}</div>`;
  }

  /* --- Delivery promise --- */
  const deliveryHtml = segment === "b2c"
    ? `<div class="card-delivery-promise">
        <span class="delivery-truck-icon">🚚</span>
        <span class="delivery-text-fast">${t.free_delivery_tomorrow || "FREE delivery Tomorrow"}</span>
      </div>`
    : `<div class="card-delivery-promise">
        <span class="delivery-truck-icon">📦</span>
        <span class="delivery-text-free">Business delivery options available</span>
      </div>`;

  /* --- Bulk note --- */
  const bulkMeta = segment === "b2b" && product.moq
    ? `<p class="bulk-note">MOQ: ${product.moq} units • Bulk pricing available</p>`
    : "";

  /* --- Brand line --- */
  const brandHtml = `<p class="product-brand" style="margin:0;font-size:12px;color:#565959;">${t.by_brand || "by"} <a href="${brandStoreUrl(product.brand || "ElectroMart")}" style="color:#007185;text-decoration:none;">${product.brand || "ElectroMart"}</a></p>`;

  return `
    <article class="product-card">
      ${ribbonHtml}
      <a class="product-card-media" href="product-detail.html?id=${encodeURIComponent(product.id)}">
        <img src="${image}" alt="${product.name}" loading="lazy" onerror="${onImageError}" decoding="async" width="300" height="300">
      </a>
      <div class="content">
        ${brandHtml}
        <h3><a class="title-link" href="product-detail.html?id=${encodeURIComponent(product.id)}">${window.getLocalizedTitle ? window.getLocalizedTitle(product, currentLang) : product.name}</a></h3>
        ${ratingHtml}
        ${socialProofHtml}
        ${priceHtml}
        ${couponHtml}
        ${deliveryHtml}
        ${stockUrgencyHtml}
        ${bulkMeta}
        <div class="card-atc-row">
          <button class="card-atc-btn" data-id="${product.id}" data-name="${product.name}" data-price="${Number(product.price || 0)}" data-image="${image}" type="button">
            <span class="atc-icon">🛒</span> ${t.add_to_cart || "Add to Cart"}
          </button>
          <button class="card-quick-view-link" data-quick-view-id="${product.id}" type="button">${t.quick_view || "Quick view"}</button>
        </div>
        <div class="card-links-row">
          <a class="view-link" href="product-detail.html?id=${encodeURIComponent(product.id)}">${t.view_details || "View details"}</a>
          <button class="wishlist-btn ${wishlisted ? "active" : ""}" data-wishlist-id="${product.id}" type="button"><span class="heart-icon">${wishlisted ? "♥" : "♡"}</span> ${wishlisted ? (t.wishlisted || "Wishlisted") : (t.wishlist || "Wishlist")}</button>
        </div>
      </div>
    </article>
  `;
}

/* ============================
   QUICK VIEW SIDE DRAWER (Amazon-Style)
   ============================ */

let qvFbtProducts = [];
let qvFbtCheckedIds = new Set();

function renderStars(rating) {
  const full = Math.floor(rating);
  const half = rating - full >= 0.5 ? 1 : 0;
  const empty = 5 - full - half;
  return "\u2605".repeat(full) + (half ? "\u00BD" : "") + "\u2606".repeat(empty);
}

function getFrequentlyBoughtTogether(product) {
  const allProducts = mergeProductsById(fallbackProducts, loadCatalogProductsList());
  const candidates = allProducts.filter(
    (p) => String(p.id) !== String(product.id) &&
           p.category === product.category &&
           Number(p.stock || p.inStock || 1) > 0
  );
  const scored = candidates.map((p) => ({
    ...p,
    score: (p.brand === product.brand ? 2 : 0) +
           (p.segment === product.segment ? 1 : 0) +
           (Number(p.rating || 0) >= 4 ? 1 : 0) +
           Math.random() * 0.5
  }));
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 3);
}

function updateFBTTotal() {
  let total = 0;
  let checkedCount = 0;

  const allFbt = [
    mergeProductsById(fallbackProducts, loadCatalogProductsList())
      .find((p) => String(p.id) === currentQuickViewProductId),
    ...qvFbtProducts
  ].filter(Boolean);

  allFbt.forEach((p) => {
    if (qvFbtCheckedIds.has(String(p.id))) {
      total += Number(p.price || 0);
      checkedCount++;
    }
  });

  const qty = qvQuantity ? Number(qvQuantity.value) || 1 : 1;

  if (qvFbtItemCount) qvFbtItemCount.textContent = checkedCount;
  if (qvFbtTotalAmount) qvFbtTotalAmount.textContent = money(total * qty);
  if (qvFbtAddAll) {
    qvFbtAddAll.textContent = checkedCount > 0
      ? `Add all ${checkedCount} to Cart`
      : "Add to Cart";
  }
}

function renderFBTSection(product) {
  if (!qvFbtSection || !qvFbtImages || !qvFbtList) return;
  qvFbtProducts = getFrequentlyBoughtTogether(product);
  const mainId = String(product.id);

  /* Only main product is checked by default; related items start unchecked */
  qvFbtCheckedIds = new Set([mainId]);

  if (qvFbtProducts.length === 0) {
    qvFbtSection.style.display = "none";
    return;
  }

  /* --- Top: Images row (thumbnails + plus signs) --- */
  let imgHtml = `<div class="fbt-img-wrap is-main">
    <img src="${normalizeImageUrl(product.image) || fallbackImage()}" alt="${product.name}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">
    <span class="fbt-img-label">This item</span>
  </div>`;

  qvFbtProducts.forEach((p) => {
    imgHtml += `<span class="fbt-plus">+</span>`;
    imgHtml += `<div class="fbt-img-wrap">
      <img src="${normalizeImageUrl(p.image) || fallbackImage()}" alt="${p.name}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">
    </div>`;
  });

  qvFbtImages.innerHTML = imgHtml;

  /* --- Bottom: Vertical text list (checkbox + title + price) --- */
  let listHtml = `<div class="fbt-text-row">
    <input type="checkbox" checked disabled data-fbt-id="${mainId}" data-fbt-main="true" />
    <span class="fbt-item-label">
      <span class="fbt-this-tag">This item:</span>
      <a href="product-detail.html?id=${encodeURIComponent(mainId)}" target="_blank">${product.name}</a>
    </span>
    <span class="fbt-item-price">${money(product.price)}</span>
  </div>`;

  qvFbtProducts.forEach((p) => {
    listHtml += `<div class="fbt-text-row">
      <input type="checkbox" data-fbt-id="${p.id}" data-fbt-main="false" />
      <span class="fbt-item-label">
        <a href="product-detail.html?id=${encodeURIComponent(p.id)}" target="_blank">${p.name}</a>
      </span>
      <span class="fbt-item-price">${money(p.price)}</span>
    </div>`;
  });

  qvFbtList.innerHTML = listHtml;
  qvFbtSection.style.display = "";
  updateFBTTotal();

  /* Only attach handlers to RELATED product checkboxes (not main) */
  qvFbtList.querySelectorAll("input[data-fbt-main='false']").forEach((cb) => {
    cb.addEventListener("change", function onFbtChange() {
      const fbtId = String(cb.getAttribute("data-fbt-id"));
      if (cb.checked) {
        qvFbtCheckedIds.add(fbtId);
      } else {
        qvFbtCheckedIds.delete(fbtId);
      }
      updateFBTTotal();
    });
  });
}

function syncDrawerWishlistState(productId) {
  if (!qvWishlist) return;
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : {};
  const active = isWishlisted(productId);
  qvWishlist.classList.toggle("active", active);
  qvWishlist.innerHTML = active ? `♥ ${t.wishlisted || "Wishlisted"}` : `♡ ${t.add_to_wishlist || "Add to Wishlist"}`;
}

function closeQuickViewDrawer() {
  if (!qvDrawer) return;
  qvDrawer.classList.remove("open");
  qvDrawer.style.display = "none";
  qvDrawer.style.pointerEvents = "none";
  if (qvDrawerOverlay) {
    qvDrawerOverlay.classList.remove("open");
    qvDrawerOverlay.style.display = "none";
    qvDrawerOverlay.style.pointerEvents = "none";
  }
  document.body.classList.remove("quick-view-open");
  currentQuickViewProductId = "";
}

function openQuickViewDrawer(productId) {
  if (!qvDrawer) return;

  const product = lastRenderedProducts.find((item) => String(item.id) === String(productId))
    || mergeProductsById(fallbackProducts, loadCatalogProductsList()).find((item) => String(item.id) === String(productId));
  if (!product) return;

  currentQuickViewProductId = String(product.id);
  const price = Number(product.price || 0);
  const listPrice = Number(product.listPrice || product.mrp || 0);
  const rating = Number(product.rating || 0);
  const discount = listPrice > price ? Math.round(((listPrice - price) / listPrice) * 100) : 0;
  const stock = Number(product.stock || product.inStock || 10);

  /* Image */
  if (qvImage) {
    qvImage.src = normalizeImageUrl(product.image) || fallbackImage();
    qvImage.alt = product.name;
  }

  /* Badge */
  if (qvBadge) {
    if (discount > 20) {
      qvBadge.textContent = `\u26A1 ${discount}% OFF`;
      qvBadge.style.display = "";
    } else if (discount > 0) {
      qvBadge.textContent = `${discount}% OFF`;
      qvBadge.style.display = "";
    } else {
      qvBadge.style.display = "none";
    }
  }

  /* Category & Name */
  if (qvCategory) qvCategory.textContent = categoryLabel(product.category);
  if (qvProductName) qvProductName.textContent = product.name;

  /* Rating */
  if (qvStars) qvStars.textContent = renderStars(rating);
  if (qvRatingValue) qvRatingValue.textContent = rating.toFixed(1);
  if (qvRatingCount) qvRatingCount.textContent = `(${Math.floor(Math.random() * 500 + 50)} ratings)`;

  /* Price */
  if (qvPriceAmount) qvPriceAmount.textContent = price.toLocaleString("en-IN");
  if (qvDiscountPercent) {
    if (discount > 0) {
      qvDiscountPercent.textContent = `-${discount}%`;
      qvDiscountPercent.style.display = "";
    } else {
      qvDiscountPercent.style.display = "none";
    }
  }
  if (qvMrp) {
    qvMrp.innerHTML = listPrice > price ? `M.R.P.: <del>\u20B9${listPrice.toLocaleString("en-IN")}</del>` : "";
  }
  if (qvSavings) {
    if (discount > 0) {
      qvSavings.textContent = `You save: \u20B9${(listPrice - price).toLocaleString("en-IN")} (${discount}%)`;
      qvSavings.style.display = "";
    } else {
      qvSavings.style.display = "none";
    }
  }

  /* Delivery badges */
  if (qvDeliveryBadges) {
    qvDeliveryBadges.style.display = stock > 0 ? "" : "none";
  }

  /* Features / bullet points */
  if (qvFeaturesSection && qvFeaturesList) {
    const desc = getProductShortDescription(product);
    const brand = product.brand || "ElectroMart";
    const features = [
      `${brand} ${categoryLabel(product.category)} with trusted quality and reliable performance`,
      `Customer rating: ${rating.toFixed(1)} out of 5 stars`,
      product.segment === "b2b" ? `Bulk order ready (MOQ: ${product.moq || 1} units)` : "Fast retail delivery across India",
      desc || "Premium build quality with manufacturer warranty"
    ];
    qvFeaturesList.innerHTML = features.map((f) => `<li>${f}</li>`).join("");
    qvFeaturesSection.style.display = "";
  }

  /* Stock status */
  if (qvStockStatus) {
    if (stock > 0) {
      qvStockStatus.className = "qv-stock-status in-stock";
      qvStockStatus.textContent = stock > 5 ? "In Stock" : `Only ${stock} left in stock - order soon`;
    } else {
      qvStockStatus.className = "qv-stock-status out-of-stock";
      qvStockStatus.textContent = "Out of Stock";
    }
  }

  /* Quantity */
  if (qvQuantity) qvQuantity.value = "1";

  /* Apply i18n to Quick View Drawer */
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : {};
  if (qvAddToCart) qvAddToCart.textContent = t.add_to_cart || "Add to Cart";
  if (qvBuyNow) qvBuyNow.textContent = t.buy_now || "Buy Now";
  if (qvStockStatus) {
    if (stock > 0) {
      qvStockStatus.className = "qv-stock-status in-stock";
      qvStockStatus.textContent = stock > 5 ? (t.in_stock || "In Stock") : (t.only_left_stock ? t.only_left_stock.replace("{count}", stock) : `Only ${stock} left in stock - order soon`);
    } else {
      qvStockStatus.className = "qv-stock-status out-of-stock";
      qvStockStatus.textContent = t.out_of_stock || "Out of Stock";
    }
  }
  if (typeof window.applyFullPageTranslation === "function") {
    window.applyFullPageTranslation(currentLang);
  }

  /* Wishlist state */
  syncDrawerWishlistState(currentQuickViewProductId);

  /* FBT section */
  renderFBTSection(product);

  /* Open the drawer */
  if (qvDrawerOverlay) {
    qvDrawerOverlay.style.display = "block";
    qvDrawerOverlay.style.pointerEvents = "auto";
    qvDrawerOverlay.classList.add("open");
  }
  qvDrawer.style.display = "flex";
  qvDrawer.style.pointerEvents = "auto";
  void qvDrawer.offsetWidth;
  qvDrawer.classList.add("open");
  document.body.classList.add("quick-view-open");
}

/* Keep old name as alias for backward compat */
function openQuickViewModal(productId) { openQuickViewDrawer(productId); }
function closeQuickViewModal() { closeQuickViewDrawer(); }

/**
 * Phase 64: quick-view cards rely on delegated listeners, so a grid re-render
 * never needs to rebind targets. If the drawer is already open, refresh its
 * localized content so language switches do not leave stale English copy.
 */
function syncQuickViewDrawerTargets() {
  if (!currentQuickViewProductId) return;
  if (!qvDrawer || qvDrawer.style.display === "none" || qvDrawer.hidden) return;
  openQuickViewDrawer(currentQuickViewProductId);
}

let currentPage = 1;
let itemsPerPage = 20;

function renderPagination(totalItems, currentPg, perPage) {
  const paginationEl = document.getElementById("pagination");
  if (!paginationEl) return;
  const totalPages = Math.ceil(totalItems / perPage) || 1;
  if (totalPages <= 1) {
    paginationEl.innerHTML = "";
    paginationEl.style.display = "none";
    return;
  }
  paginationEl.style.display = "flex";
  let html = "";
  
  // Previous button
  const prevDisabled = currentPg <= 1 ? " disabled" : "";
  html += `<button type="button" class="pagination-btn pagination-prev"${prevDisabled} data-page="${currentPg - 1}">‹ Previous</button>`;

  // Page numbers
  const maxButtons = 5;
  let startPage = Math.max(1, currentPg - 2);
  let endPage = Math.min(totalPages, currentPg + 2);
  if (startPage <= 2) {
    startPage = 1;
    endPage = Math.min(totalPages, maxButtons);
  } else if (endPage >= totalPages - 1) {
    endPage = totalPages;
    startPage = Math.max(1, totalPages - maxButtons + 1);
  }

  if (startPage > 1) {
    html += `<button type="button" class="pagination-btn" data-page="1">1</button>`;
    if (startPage > 2) html += `<span class="pagination-ellipsis">...</span>`;
  }

  for (let p = startPage; p <= endPage; p++) {
    const active = p === currentPg ? " active" : "";
    html += `<button type="button" class="pagination-btn${active}" data-page="${p}">${p}</button>`;
  }

  if (endPage < totalPages) {
    if (endPage < totalPages - 1) html += `<span class="pagination-ellipsis">...</span>`;
    html += `<button type="button" class="pagination-btn" data-page="${totalPages}">${totalPages}</button>`;
  }

  // Next button
  const nextDisabled = currentPg >= totalPages ? " disabled" : "";
  html += `<button type="button" class="pagination-btn pagination-next"${nextDisabled} data-page="${currentPg + 1}">Next ›</button>`;

  paginationEl.innerHTML = html;
}

function renderProducts(list) {
  // Phase 64: translations.js / universal-i18n-bus.js call window.renderProducts(lang)
  // on language switches. Accept that legacy signature without breaking the grid.
  if (!Array.isArray(list)) {
    if (list && typeof list === "object" && Array.isArray(list.products)) {
      list = list.products;
    } else if (!hasCompletedInitialLoad && (isProductsLoading || !fullResultSet.length)) {
      setLoadingState();
      return;
    } else {
      list = Array.isArray(fullResultSet) ? fullResultSet : [];
    }
  }
  lastRenderedProducts = list.slice();
  fullResultSet = list.slice();
  window.allLoadedProducts = fullResultSet;
  window.renderProductsList = (items) => {
    if (Array.isArray(items) && items.length) {
      renderProducts(items);
    } else {
      renderProducts(fullResultSet);
    }
  };
  setProductsGridBusy(false);

  if (!list.length) {
    if (isProductsLoading || !hasCompletedInitialLoad) {
      if (!productsGrid.querySelector(".skeleton-card")) {
        setLoadingState();
      }
      return;
    }
    productsGrid.innerHTML = renderZeroResultsState();
    renderPagination(0, 1, itemsPerPage);
    if (resultsFooter) {
      resultsFooter.hidden = true;
    }
    syncQuickViewDrawerTargets();
    return;
  }
  hasCompletedInitialLoad = true;

  const itemsPerPageSelect = document.getElementById("itemsPerPage");
  if (itemsPerPageSelect) {
    itemsPerPage = Number(itemsPerPageSelect.value) || 20;
  }

  const totalPages = Math.ceil(list.length / itemsPerPage) || 1;
  currentPage = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = (currentPage - 1) * itemsPerPage;
  const endIndex = Math.min(startIndex + itemsPerPage, list.length);
  const visibleItems = list.slice(startIndex, endIndex);

  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : {};
  
  const startNum = startIndex + 1;
  const endNum = endIndex;
  const activeQuery = (searchInput?.value || "").trim();
  const activeCat = categoryFilter?.value || "all";
  const totalStr = list.length > 700 ? `over ${Math.floor(list.length / 100) * 100}` : String(list.length);

  if (currentLang === "en") {
    if (activeQuery) {
      resultMeta.textContent = `${startNum}-${endNum} of ${totalStr} results for "${activeQuery}"`;
    } else if (activeCat !== "all") {
      resultMeta.textContent = `${startNum}-${endNum} of ${list.length} results for "${categoryLabel(activeCat)}"`;
    } else {
      resultMeta.textContent = `${startNum}-${endNum} of ${totalStr} results`;
    }
  } else {
    if (activeQuery) {
      resultMeta.textContent = `${t.showing || "Showing"} ${startNum}-${endNum} ${t.of || "of"} ${list.length} ${t.products || "products"} ${t.results_for_prefix || "for"} "${activeQuery}"`;
    } else if (activeCat !== "all") {
      resultMeta.textContent = `${t.showing || "Showing"} ${startNum}-${endNum} ${t.of || "of"} ${list.length} ${t.products || "products"} (${categoryLabel(activeCat)})`;
    } else {
      resultMeta.textContent = `${t.showing || "Showing"} ${startNum}-${endNum} ${t.of || "of"} ${list.length} ${t.products || "products"}`;
    }
  }

  productsGrid.innerHTML = visibleItems.map(productCard).join("");
  renderPagination(list.length, currentPage, itemsPerPage);

  if (resultsFooter) {
    resultsFooter.hidden = true;
  }
  flushFilterAnnouncement(resultMeta.textContent);
}

function renderSkeletonCards(count = 6) {
  const skeletonHtml = `<div class="skeleton-block skeleton-img"></div>
    <div class="skeleton-block skeleton-brand"></div>
    <div class="skeleton-block skeleton-title"></div>
    <div class="skeleton-block skeleton-title-short"></div>
    <div class="skeleton-block skeleton-stars"></div>
    <div class="skeleton-block skeleton-price"></div>
    <div class="skeleton-block skeleton-mrp"></div>
    <div class="skeleton-block skeleton-delivery"></div>
    <div class="skeleton-block skeleton-btn"></div>`;

  return Array.from({ length: count }, () =>
    `<article class="product-card skeleton-card">${skeletonHtml}</article>`
  ).join("");
}

function setLoadingState() {
  isProductsLoading = true;
  setProductsGridBusy(true);
  resultMeta.textContent = "Loading products...";
  if (resultsFooter) {
    resultsFooter.hidden = true;
  }
  if (resultsWindowMeta) {
    resultsWindowMeta.textContent = "";
  }
  productsGrid.innerHTML = renderSkeletonCards(6);
}

function setErrorState(message) {
  isProductsLoading = false;
  hasCompletedInitialLoad = true;
  fullResultSet = [];
  visibleResultCount = 0;
  setProductsGridBusy(false);
  resultMeta.textContent = "Showing 0 products";
  productsGrid.innerHTML = renderErrorStateCard(message);
  if (resultsFooter) {
    resultsFooter.hidden = true;
  }
  if (resultsWindowMeta) {
    resultsWindowMeta.textContent = "";
  }
  flushFilterAnnouncement(`${resultMeta.textContent}. ${message}`);
}

function applyInitialQueryFilters() {
  const params = new URLSearchParams(window.location.search);
  const querySearch = String(params.get("search") || params.get("q") || "").trim();
  const queryCategory = String(params.get("category") || "").trim().toLowerCase();
  const allowedCategories = new Set(["all", ...getSearchCategorySlugs()]);
  if (querySearch) {
    searchInput.value = querySearch;
  }
  if (allowedCategories.has(queryCategory)) {
    syncSearchCategoryControls(queryCategory);
  }
}

function resetAllFilters() {
  if (segmentFilter) {
    segmentFilter.value = "all";
  }
  if (categoryFilter) {
    categoryFilter.value = "all";
  }
  const headerCat = headerCategoryFilter || document.querySelector(".nav-search-facade-wrap select, .search-context-select");
  if (headerCat && headerCat !== categoryFilter) {
    headerCat.value = "all";
    const labelEl = document.getElementById("navCategoryLabel");
    if (labelEl) labelEl.innerHTML = `All <span class="nav-arrow">▾</span>`;
  }
  if (searchCatalogSelect) {
    searchCatalogSelect.value = "all";
  }
  sortFilter.value = "relevance";
  searchInput.value = "";
  minPriceRange.value = String(minPriceRange.min || 0);
  maxPriceRange.value = String(maxPriceRange.max || 200000);
  selectedMinRating = 0;
  selectedMinDiscount = 0;
  currentPage = 1;
  const minInp = document.getElementById("minPriceInput");
  const maxInp = document.getElementById("maxPriceInput");
  if (minInp) minInp.value = "";
  if (maxInp) maxInp.value = "";
  document.querySelectorAll(".price-preset-btn").forEach((btn) => btn.classList.remove("active"));
  document.querySelectorAll(".amz-dept-link").forEach((el) => {
    el.classList.toggle("active", el.getAttribute("data-category") === "all");
  });
  document.querySelectorAll(".amz-rating-item").forEach((el) => el.classList.remove("active"));
  document.querySelectorAll(".amz-discount-link").forEach((el) => el.classList.remove("active"));
  const payCod = document.getElementById("payOnDelivery");
  if (payCod) payCod.checked = false;
  const freeDel = document.getElementById("freeDelivery");
  if (freeDel) freeDel.checked = false;
  const nextDay = document.getElementById("nextDayDelivery");
  if (nextDay) nextDay.checked = false;
  const inStockOnly = document.getElementById("inStockOnly");
  if (inStockOnly) inStockOnly.checked = false;
  quickFilterButtons.forEach((button) => {
    button.classList.remove("active");
    button.setAttribute("aria-pressed", "false");
  });
  syncRatingChipUI();
  getBrandFilters().forEach((checkbox) => {
    checkbox.checked = false;
  });
  syncQuickFilterChips();
  syncDynamicCategoryUI();
  updatePriceLabels();
  visibleResultCount = PRODUCTS_INITIAL_RENDER_LIMIT;
  fetchProductsFromApi();
}

function buildQueryParams() {
  const sidebarCategory = categoryFilter ? normalizeCategory(categoryFilter.value) : "all";
  const headerCat = headerCategoryFilter || document.querySelector(".nav-search-facade-wrap select, .search-context-select");
  const headerCategory = headerCat && headerCat !== categoryFilter ? normalizeCategory(headerCat.value) : "all";
  const selectedCategory = sidebarCategory !== "all" ? sidebarCategory : (headerCategory !== "all" ? headerCategory : normalizeCategory(searchCatalogSelect?.value || "all"));
  const selectedSegment = segmentFilter?.value || "all";
  const query = (searchInput?.value || "").trim();
  const minPrice = Number(minPriceRange.value);
  const maxPrice = Number(maxPriceRange.value);
  const priceFloor = Math.min(minPrice, maxPrice);
  const priceCeil = Math.max(minPrice, maxPrice);
  const checkedBrands = getSelectedBrands();

  const params = new URLSearchParams();
  if (query) {
    params.set("search", query);
    params.set("category", selectedCategory === "all" ? "all" : selectedCategory);
    params.set("segment", "all");
    params.set("minPrice", "0");
    params.set("maxPrice", String(maxPriceRange.max || 250000));
    params.set("rating", "0");
    params.set("sort", mapSort(sortFilter.value));
    return { params, checkedBrands };
  }
  params.set("category", selectedCategory);
  params.set("segment", selectedSegment);
  params.set("minPrice", String(priceFloor));
  params.set("maxPrice", String(priceCeil));
  params.set("rating", String(selectedMinRating));
  params.set("sort", mapSort(sortFilter.value));

  if (checkedBrands.length === 1) {
    params.set("brand", checkedBrands[0]);
  }

  return { params, checkedBrands };
}

function filterProductsByQuickFilters(products, activeFilters) {
  const filters = new Set(Array.isArray(activeFilters) ? activeFilters : []);
  return (Array.isArray(products) ? products : []).filter((product) => {
    const price = Number(product?.price);
    const listPrice = Number(product?.listPrice ?? product?.mrp ?? product?.price);
    const discounted = Number.isFinite(price) && Number.isFinite(listPrice) && listPrice > price;
    const rating = Number(product?.rating);
    const stock = Number(product?.stock);

    return (!filters.has("deals") || discounted) &&
      (!filters.has("rating-4") || (Number.isFinite(rating) && rating >= 4)) &&
      (!filters.has("price-under-5000") || (Number.isFinite(price) && price <= 5000)) &&
      (!filters.has("price-under-25000") || (Number.isFinite(price) && price <= 25000)) &&
      (!filters.has("in-stock") || (Number.isFinite(stock) && stock > 0));
  });
}

function applyQuickProductFilters(products) {
  return filterProductsByQuickFilters(products, getActiveQuickFilterIds());
}

function applyClientFilters(sourceProducts) {
  const selectedCategory = categoryFilter.value;
  const selectedSegment = segmentFilter?.value || "all";
  const query = (searchInput?.value || "").trim().toLowerCase();
  const minPrice = Number(minPriceRange.value);
  const maxPrice = Number(maxPriceRange.value);
  const priceFloor = Math.min(minPrice, maxPrice);
  const priceCeil = Math.max(minPrice, maxPrice);
  const selectedSort = mapSort(sortFilter?.value || "relevance");
  const checkedBrands = getSelectedBrands();

  const queryMatchOnly = (item) => productMatchesSearchQuery(item, query);

  let items = sourceProducts.filter((item) => {
    const collections = normalizeCollectionValues(item.collections, item.category);
    const queryMatch = queryMatchOnly(item);
    const categoryMatch = categoryMatchesSelection(selectedCategory, collections);
    const segmentMatch = selectedSegment === "all" || item.segment === selectedSegment;
    const priceMatch = Number(item.price || 0) >= priceFloor && Number(item.price || 0) <= priceCeil;
    const ratingMatch = Number(item.rating || 0) >= selectedMinRating;
    const brandMatch = !checkedBrands.length || checkedBrands.some((b) => b.trim().toLowerCase() === String(item.brand || "").trim().toLowerCase());

    // Discount filter
    const listPrice = Number(item.listPrice || item.price || 0);
    const price = Number(item.price || 0);
    const discountPercent = listPrice > price ? Math.round(((listPrice - price) / listPrice) * 100) : 0;
    const discountMatch = !selectedMinDiscount || discountPercent >= selectedMinDiscount;

    // Availability / Stock filter
    const inStockOnly = document.getElementById("inStockOnly");
    const stockMatch = inStockOnly && inStockOnly.checked ? true : (Number(item.stock) > 0 || isNaN(Number(item.stock)));

    // Pay on Delivery filter
    const payOnDelivery = document.getElementById("payOnDelivery");
    const codMatch = !payOnDelivery || !payOnDelivery.checked ? true : (item.segment !== "b2b");

    // Free Delivery filter
    const freeDelivery = document.getElementById("freeDelivery");
    const freeDeliveryMatch = !freeDelivery || !freeDelivery.checked ? true : (Number(item.price || 0) >= 499 || item.segment === "b2b");

    return queryMatch && categoryMatch && segmentMatch && priceMatch && ratingMatch && brandMatch && discountMatch && stockMatch && codMatch && freeDeliveryMatch;
  });
  items = applyQuickProductFilters(items);

  if (selectedSort === "price_asc") {
    items = items.sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
  } else if (selectedSort === "price_desc") {
    items = items.sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
  } else if (selectedSort === "rating_desc") {
    items = items.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
  } else if (selectedSort === "newest") {
    items = items.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
  } else if (selectedSort === "bestseller") {
    items = items.sort((a, b) => (Number(b.rating || 0) * (Number(b.reviewCount || 10))) - (Number(a.rating || 0) * (Number(a.reviewCount || 10))));
  } else if (selectedSort === "relevance" && query) {
    const expandedTokens = expandListingSearchTokens(query);
    const mobileIntent = hasMobileListingIntent(expandedTokens);
    items = items
      .map((item, index) => ({
        item,
        index,
        score: scoreProductRelevance(item, query, expandedTokens, mobileIntent)
      }))
      .sort((a, b) =>
        (b.score - a.score) ||
        (Number(b.item.rating || 0) - Number(a.item.rating || 0)) ||
        (a.index - b.index)
      )
      .map((entry) => entry.item);
  }

  return items;
}

function filterFallbackProducts() {
  return applyClientFilters(mergeProductsById(fallbackProducts, loadCatalogProductsList()));
}

function setupQuickFilters() {
  if (quickFiltersBar) {
    quickFiltersBar.addEventListener("click", (event) => {
      const button = event.target.closest("[data-quick-filter]");
      if (!button || !quickFiltersBar.contains(button)) {
        return;
      }
      const next = button.getAttribute("aria-pressed") !== "true";
      button.setAttribute("aria-pressed", String(next));
      currentPage = 1;
      syncQuickFilterChips();
      fetchProductsFromApi();
    });
  }
  quickFiltersClear?.addEventListener("click", resetAllFilters);
  syncQuickFilterChips();
}

function isMobileFilterViewport() {
  return typeof window.matchMedia === "function"
    ? window.matchMedia("(max-width: 768px)").matches
    : window.innerWidth <= 768;
}

function syncMobileFiltersMode() {
  if (!productsFilterPanel) return;
  document.body.classList.add("products-enhanced-ready");
  const isMobile = isMobileFilterViewport();
  const isOpen = productsFilterPanel.classList.contains("is-mobile-open");

  if (!isMobile) {
    productsFilterPanel.classList.remove("is-mobile-open");
    productsFilterPanel.removeAttribute("role");
    productsFilterPanel.removeAttribute("aria-modal");
    productsFilterPanel.removeAttribute("aria-hidden");
    productsFilterPanel.removeAttribute("inert");
    document.body.classList.remove("products-filters-open");
    if (mobileFiltersBackdrop) mobileFiltersBackdrop.hidden = true;
    openMobileFiltersButton?.setAttribute("aria-expanded", "false");
    return;
  }

  if (isOpen) {
    productsFilterPanel.setAttribute("role", "dialog");
    productsFilterPanel.setAttribute("aria-modal", "true");
    productsFilterPanel.setAttribute("aria-hidden", "false");
    productsFilterPanel.removeAttribute("inert");
    document.body.classList.add("products-filters-open");
    if (mobileFiltersBackdrop) mobileFiltersBackdrop.hidden = false;
    openMobileFiltersButton?.setAttribute("aria-expanded", "true");
    return;
  }

  productsFilterPanel.removeAttribute("role");
  productsFilterPanel.removeAttribute("aria-modal");
  productsFilterPanel.setAttribute("aria-hidden", "true");
  productsFilterPanel.setAttribute("inert", "");
  document.body.classList.remove("products-filters-open");
  if (mobileFiltersBackdrop) mobileFiltersBackdrop.hidden = true;
  openMobileFiltersButton?.setAttribute("aria-expanded", "false");
}

function setMobileFiltersOpen(open) {
  if (!productsFilterPanel || !isMobileFilterViewport()) return;
  const wasOpen = productsFilterPanel.classList.contains("is-mobile-open");
  productsFilterPanel.classList.toggle("is-mobile-open", Boolean(open));
  syncMobileFiltersMode();

  if (open) {
    window.requestAnimationFrame(() => {
      document.getElementById("productsFilterTitle")?.focus();
    });
  } else if (wasOpen) {
    openMobileFiltersButton?.focus();
  }
}

function setupMobileFiltersDrawer() {
  if (!productsFilterPanel || !openMobileFiltersButton) return;
  openMobileFiltersButton.addEventListener("click", () => setMobileFiltersOpen(true));
  applyMobileFiltersButton?.addEventListener("click", () => setMobileFiltersOpen(false));
  closeMobileFiltersButton?.addEventListener("click", () => setMobileFiltersOpen(false));
  mobileFiltersBackdrop?.addEventListener("click", () => setMobileFiltersOpen(false));
  productsFilterPanel.addEventListener("keydown", (event) => {
    if (!productsFilterPanel.classList.contains("is-mobile-open")) return;
    if (event.key === "Escape") {
      event.preventDefault();
      setMobileFiltersOpen(false);
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = Array.from(productsFilterPanel.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter((element) => !element.hidden && element.getClientRects().length > 0);
    if (!focusable.length) {
      event.preventDefault();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    const dialogTitle = productsFilterPanel.querySelector("#productsFilterTitle");
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogTitle)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  window.addEventListener("resize", syncMobileFiltersMode);
  syncMobileFiltersMode();
}

async function fetchProductsFromApi() {
  const fetchId = ++activeProductsFetchId;
  const { params, checkedBrands } = buildQueryParams();
  const activeQuery = searchInput.value.trim();
  const fallbackSource = mergeProductsById(fallbackProducts, loadCatalogProductsList());
  visibleResultCount = PRODUCTS_INITIAL_RENDER_LIMIT;
  syncQuickFilterChips();
  renderActiveFilterMeta();
  isProductsLoading = true;
  setLoadingState();
  syncDynamicCategoryUI();
  syncDynamicBrandUI(fallbackSource);

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/products?${params.toString()}`);
  } catch (error) {
    if (fetchId !== activeProductsFetchId) {
      return;
    }
    isProductsLoading = false;
    hasCompletedInitialLoad = true;
    const fallbackItems = applyClientFilters(fallbackSource);
    updateDeptTreeCounts(fallbackItems);
    renderProducts(fallbackItems);
    resultMeta.textContent = `${resultMeta.textContent} (Offline mode)`;
    return;
  }

  const data = await response.json().catch(() => null);
  if (fetchId !== activeProductsFetchId) {
    return;
  }
  if (!response.ok || !data || !Array.isArray(data.products)) {
    isProductsLoading = false;
    hasCompletedInitialLoad = true;
    const fallbackItems = applyClientFilters(fallbackSource);
    updateDeptTreeCounts(fallbackItems);
    renderProducts(fallbackItems);
    resultMeta.textContent = `${resultMeta.textContent} (Offline mode)`;
    return;
  }

  cacheCatalogProducts(data.products);
  const sourceItems = mergeProductsById(data.products, loadCatalogProductsList());
  syncDynamicCategoryUI();
  syncDynamicBrandUI(sourceItems);
  let items = sourceItems;
  if (!activeQuery && checkedBrands.length > 1) {
    items = items.filter((item) => checkedBrands.some((b) => b.trim().toLowerCase() === String(item.brand || "").trim().toLowerCase()));
  }
  items = applyClientFilters(items);
  if (fetchId !== activeProductsFetchId) {
    return;
  }
  isProductsLoading = false;
  hasCompletedInitialLoad = true;
  updateDeptTreeCounts(items);
  renderProducts(items);
  window.setTimeout(() => {
    cacheCatalogProducts(data.products);
  }, 0);
}

if (loadMoreBtn) {
  loadMoreBtn.addEventListener("click", () => {
    if (!fullResultSet.length) {
      return;
    }
    visibleResultCount = Math.min(fullResultSet.length, visibleResultCount + PRODUCTS_LOAD_MORE_STEP);
    renderProducts(fullResultSet);
  });
}

if (searchForm && !usesSharedSearchAutocomplete) {
  searchForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const activeCat = headerCategoryFilter?.value || searchCatalogSelect?.value || categoryFilter?.value || "all";
    syncSearchCategoryControls(activeCat);
    rememberSearchQuery(searchInput?.value || "");
    fetchProductsFromApi();
  });
}

if (segmentFilter) {
  segmentFilter.addEventListener("change", fetchProductsFromApi);
}
if (categoryFilter) {
  categoryFilter.addEventListener("change", () => {
    syncSearchCategoryControls(categoryFilter.value || "all");
    fetchProductsFromApi();
  });
}
const headerCatEl = headerCategoryFilter || document.querySelector(".nav-search-facade-wrap select, .search-context-select");
if (headerCatEl && headerCatEl !== categoryFilter) {
  headerCatEl.addEventListener("change", () => {
    syncSearchCategoryControls(headerCatEl.value || "all");
    fetchProductsFromApi();
  });
}
if (searchCatalogSelect) {
  searchCatalogSelect.addEventListener("change", () => {
    syncSearchCategoryControls(searchCatalogSelect.value || "all");
    fetchProductsFromApi();
  });
}
if (searchInput) {
  searchInput.addEventListener("input", () => {
    if (!usesSharedSearchAutocomplete) {
      renderSearchSuggestions();
    }
    debounceFetch();
  });
  if (!usesSharedSearchAutocomplete) {
    searchInput.addEventListener("focus", renderSearchSuggestions);
    searchInput.addEventListener("keydown", handleSearchSuggestionKeydown);
  }
}

// Also wire up the productSearch input from products.html
const productSearchInput = document.getElementById("productSearch");
const productSearchBtn = document.getElementById("searchBtn");
if (productSearchInput && productSearchBtn) {
  productSearchBtn.addEventListener("click", () => {
    if (searchInput) searchInput.value = productSearchInput.value;
    fetchProductsFromApi();
  });
  productSearchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (searchInput) searchInput.value = productSearchInput.value;
      fetchProductsFromApi();
    }
  });
}
if (searchSuggestions && !usesSharedSearchAutocomplete) {
  searchSuggestions.addEventListener("mousedown", (event) => {
    if (event.target.closest("[data-suggestion-type], [data-clear-search-history]")) {
      event.preventDefault();
    }
  });
  searchSuggestions.addEventListener("mouseover", (event) => {
    const suggestion = event.target.closest("[data-suggestion-type]");
    if (!suggestion) {
      return;
    }
    const items = getSearchSuggestionButtons();
    const nextIndex = items.indexOf(suggestion);
    if (nextIndex >= 0) {
      setActiveSearchSuggestionIndex(nextIndex);
    }
  });
  searchSuggestions.addEventListener("focusin", (event) => {
    const suggestion = event.target.closest("[data-suggestion-type]");
    if (!suggestion) {
      return;
    }
    const items = getSearchSuggestionButtons();
    const nextIndex = items.indexOf(suggestion);
    if (nextIndex >= 0) {
      setActiveSearchSuggestionIndex(nextIndex);
    }
  });
  searchSuggestions.addEventListener("keydown", handleSuggestionListKeydown);
  searchSuggestions.addEventListener("click", (event) => {
    const clearButton = event.target.closest("[data-clear-search-history]");
    if (clearButton) {
      event.preventDefault();
      clearSearchHistory();
      if (String(searchInput.value || "").trim()) {
        renderSearchSuggestions();
      } else {
        closeSearchSuggestions();
      }
      return;
    }
    const suggestion = event.target.closest("[data-suggestion-type]");
    if (!suggestion) {
      return;
    }
    const type = suggestion.getAttribute("data-suggestion-type");
    const value = String(suggestion.getAttribute("data-suggestion-value") || "").trim();
    handleSuggestionSelection(type, value);
  });
}
if (sortFilter) {
  sortFilter.addEventListener("change", () => {
    currentPage = 1;
    fetchProductsFromApi();
  });
}

minPriceRange.addEventListener("input", () => {
  currentPage = 1;
  updatePriceLabels();
  fetchProductsFromApi();
});

maxPriceRange.addEventListener("input", () => {
  currentPage = 1;
  updatePriceLabels();
  fetchProductsFromApi();
});

if (brandFilterList) {
  brandFilterList.addEventListener("change", (event) => {
    if (event.target.closest(".brand-filter")) {
      currentPage = 1;
      fetchProductsFromApi();
    }
  });
}
if (resetFiltersBtn) {
  resetFiltersBtn.addEventListener("click", resetAllFilters);
}
const clearAllTop = document.getElementById("clearAllFilters");
if (clearAllTop && clearAllTop !== resetFiltersBtn) {
  clearAllTop.addEventListener("click", resetAllFilters);
}
const clearAllEmpty = document.getElementById("clearFiltersBtn");
if (clearAllEmpty && clearAllEmpty !== resetFiltersBtn) {
  clearAllEmpty.addEventListener("click", resetAllFilters);
}

  function animateFilterChipRemoval(chip, callback) {
    if (!chip || typeof callback !== "function") {
      return;
    }
    chip.classList.add("is-removing");
    window.setTimeout(callback, 140);
  }

  if (activeFilterChips) {
    activeFilterChips.addEventListener("click", (event) => {
      const chip = event.target.closest("[data-remove-filter]");
      if (!chip) {
        return;
      }
      const action = String(chip.getAttribute("data-remove-filter") || "").trim();
      const value = String(chip.getAttribute("data-remove-value") || "").trim();
      let focusTarget = null;
      let feedbackMessage = "";
      if (action === "search") {
        searchInput.value = "";
        closeSearchSuggestions();
        focusTarget = searchInput;
        feedbackMessage = "Removed search filter. Focus moved to the search input.";
      } else if (action === "clear-all") {
        animateFilterChipRemoval(chip, () => {
          showFilterChipFeedback("Removed all filters. Focus moved to the search input.");
          resetAllFilters();
          window.requestAnimationFrame(() => searchInput?.focus());
        });
        return;
      } else if (action === "category") {
        syncSearchCategoryControls(value || "all");
        focusTarget = categoryFilter;
        feedbackMessage = "Removed category filter. Focus moved to the category filter.";
      } else if (action === "segment") {
        if (segmentFilter) {
          segmentFilter.value = value || "all";
          focusTarget = segmentFilter;
        }
        feedbackMessage = "Removed segment filter. Focus moved to the segment filter.";
      } else if (action === "brand") {
        const targetCheckbox = getBrandFilters().find((checkbox) => checkbox.value === value);
        if (targetCheckbox) {
          targetCheckbox.checked = false;
          focusTarget = targetCheckbox;
          feedbackMessage = `Removed brand filter ${value}. Focus moved to the brand option.`;
        }
      } else if (action === "rating") {
        selectedMinRating = 0;
        syncRatingChipUI();
        focusTarget = ratingChips.find((chipItem) => chipItem.getAttribute("data-rating") === "0") || null;
        feedbackMessage = "Removed rating filter. Focus moved to the rating options.";
      } else if (action === "price") {
        minPriceRange.value = String(minPriceRange.min || 0);
        maxPriceRange.value = String(maxPriceRange.max || 200000);
        const minInp = document.getElementById("minPriceInput");
        const maxInp = document.getElementById("maxPriceInput");
        if (minInp) minInp.value = "";
        if (maxInp) maxInp.value = "";
        document.querySelectorAll(".price-preset-btn").forEach((btn) => btn.classList.remove("active"));
        updatePriceLabels();
        focusTarget = minPriceRange;
        feedbackMessage = "Removed price filter. Focus moved to the minimum price slider.";
      } else if (action === "discount") {
        selectedMinDiscount = 0;
        document.querySelectorAll(".amz-discount-link").forEach((el) => el.classList.remove("active"));
        feedbackMessage = "Removed discount filter.";
      } else if (action === "pay-on-delivery") {
        const cod = document.getElementById("payOnDelivery");
        if (cod) cod.checked = false;
        focusTarget = cod;
        feedbackMessage = "Removed Pay on Delivery filter.";
      } else if (action === "free-delivery") {
        const fd = document.getElementById("freeDelivery");
        if (fd) fd.checked = false;
        focusTarget = fd;
        feedbackMessage = "Removed Free Delivery filter.";
      } else if (action === "in-stock") {
        const stk = document.getElementById("inStockOnly");
        if (stk) stk.checked = false;
        focusTarget = stk;
        feedbackMessage = "Removed Out of Stock filter.";
      } else if (action === "quick-filter") {
        const quickFilter = quickFilterButtons.find(
          (button) => button.getAttribute("data-quick-filter") === value
        );
        if (quickFilter) {
          quickFilter.setAttribute("aria-pressed", "false");
          focusTarget = quickFilter;
          feedbackMessage = `Removed ${getQuickFilterLabel(value)} filter.`;
        }
      } else {
        return;
      }
      animateFilterChipRemoval(chip, () => {
        showFilterChipFeedback(feedbackMessage);
        if (focusTarget && typeof focusTarget.focus === "function") {
          window.requestAnimationFrame(() => focusTarget.focus());
        }
        fetchProductsFromApi();
      });
    });
  }

if (productsGrid) {
  productsGrid.addEventListener("click", (event) => {
    const actionButton = event.target.closest("[data-empty-action]");
    if (!actionButton) {
      return;
    }
    const action = String(actionButton.getAttribute("data-empty-action") || "").trim();
    if (action === "clear-search") {
      searchInput.value = "";
      closeSearchSuggestions();
      fetchProductsFromApi();
      searchInput.focus();
      return;
    }
    if (action === "reset-filters") {
      resetAllFilters();
      return;
    }
    if (action === "browse-all") {
      window.location.href = "products.html";
      return;
    }
    if (action === "retry-search") {
      fetchProductsFromApi();
    }
  });
}

document.addEventListener("click", (event) => {
  if (searchSuggestions && !searchForm.contains(event.target)) {
    closeSearchSuggestions();
  }

  if (deptTrigger && event.target === deptTrigger) {
    const next = !deptMenu.classList.contains("open");
    deptMenu.classList.toggle("open", next);
    deptTrigger.setAttribute("aria-expanded", String(next));
    return;
  }

  if (deptMenu && !deptMenu.contains(event.target) && event.target !== deptTrigger) {
    deptMenu.classList.remove("open");
    if (deptTrigger) {
      deptTrigger.setAttribute("aria-expanded", "false");
    }
  }

  if (event.target.classList.contains("rating-chip")) {
    selectedMinRating = Number(event.target.getAttribute("data-rating") || 0);
    syncRatingChipUI();
    fetchProductsFromApi();
    return;
  }

  const quickViewBtn = event.target.closest("[data-quick-view-id]");
  if (quickViewBtn) {
    openQuickViewModal(String(quickViewBtn.getAttribute("data-quick-view-id") || ""));
    return;
  }

  const wishlistBtn = event.target.closest(".wishlist-btn");
  if (wishlistBtn) {
    const productId = wishlistBtn.getAttribute("data-wishlist-id");
    if (productId) {
      const active = toggleWishlist(productId);
      wishlistBtn.classList.toggle("active", active);
      const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
      const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : {};
      const label = active ? (t.wishlisted || "Wishlisted") : (t.wishlist || "Wishlist");
      wishlistBtn.innerHTML = `<span class="heart-icon">${active ? "♥" : "♡"}</span> ${label}`;
    }
    return;
  }

  const addBtn = event.target.closest(".add-btn, .card-atc-btn");
  if (!addBtn) {
    return;
  }

  const productId = addBtn.getAttribute("data-id");
  if (productId) {
    cacheCatalogProduct({
      id: productId,
      name: addBtn.getAttribute("data-name"),
      price: Number(addBtn.getAttribute("data-price") || 0),
      image: addBtn.getAttribute("data-image")
    });
    addProductToCart(productId);
    const oldText = addBtn.innerHTML;
    addBtn.innerHTML = "\u2714 Added";
    addBtn.classList.add("added");
    window.setTimeout(() => {
      addBtn.innerHTML = oldText || "\uD83D\uDED2 Add to Cart";
      addBtn.classList.remove("added");
    }, 1200);
  }
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeSearchSuggestions();
  }
  if (event.key === "Escape" && qvDrawer && qvDrawer.classList.contains("open")) {
    closeQuickViewDrawer();
  }
});

/* Drawer overlay click to close */
if (qvDrawerOverlay) {
  qvDrawerOverlay.addEventListener("click", closeQuickViewDrawer);
}

/* Drawer close button */
if (qvDrawerClose) {
  qvDrawerClose.addEventListener("click", closeQuickViewDrawer);
}

/* Drawer: Add to Cart */
if (qvAddToCart) {
  qvAddToCart.addEventListener("click", () => {
    if (!currentQuickViewProductId) return;
    const product = mergeProductsById(fallbackProducts, loadCatalogProductsList())
      .find((p) => String(p.id) === currentQuickViewProductId);
    if (product) cacheCatalogProduct(product);
    const qty = qvQuantity ? Number(qvQuantity.value) || 1 : 1;
    for (let i = 0; i < qty; i++) addProductToCart(currentQuickViewProductId);
    qvAddToCart.textContent = "\u2714 Added to Cart";
    window.setTimeout(() => { qvAddToCart.textContent = "Add to Cart"; }, 1500);
  });
}

/* Drawer: Buy Now */
if (qvBuyNow) {
  qvBuyNow.addEventListener("click", () => {
    if (!currentQuickViewProductId) return;
    const product = mergeProductsById(fallbackProducts, loadCatalogProductsList())
      .find((p) => String(p.id) === currentQuickViewProductId);
    if (product) cacheCatalogProduct(product);
    const qty = qvQuantity ? Number(qvQuantity.value) || 1 : 1;
    for (let i = 0; i < qty; i++) addProductToCart(currentQuickViewProductId);
    window.location.href = "checkout.html";
  });
}

/* Drawer: Wishlist toggle */
if (qvWishlist) {
  qvWishlist.addEventListener("click", () => {
    if (!currentQuickViewProductId) return;
    toggleWishlist(currentQuickViewProductId);
    syncDrawerWishlistState(currentQuickViewProductId);
  });
}

/* Drawer: Quantity change → update FBT total */
if (qvQuantity) {
  qvQuantity.addEventListener("change", updateFBTTotal);
}

/* Drawer: FBT Add All to Cart */
if (qvFbtAddAll) {
  qvFbtAddAll.addEventListener("click", () => {
    qvFbtCheckedIds.forEach((pid) => {
      const product = mergeProductsById(fallbackProducts, loadCatalogProductsList())
        .find((p) => String(p.id) === pid);
      if (product) {
        cacheCatalogProduct(product);
        addProductToCart(pid);
      }
    });
    qvFbtAddAll.textContent = "\u2714 All Added!";
    window.setTimeout(() => { qvFbtAddAll.textContent = "Add All to Cart"; }, 1500);
  });
}

function setupViewToggleAndPagination() {
  // 1. Grid / List View Toggle
  const viewBtns = document.querySelectorAll(".view-btn");
  const savedView = localStorage.getItem("electromart_view_mode") || "grid";
  if (productsGrid) {
    if (savedView === "list") {
      productsGrid.classList.add("list-view");
    } else {
      productsGrid.classList.remove("list-view");
    }
  }
  viewBtns.forEach((btn) => {
    btn.classList.toggle("active", btn.getAttribute("data-view") === savedView);
    btn.addEventListener("click", () => {
      const mode = btn.getAttribute("data-view") || "grid";
      viewBtns.forEach((b) => b.classList.toggle("active", b.getAttribute("data-view") === mode));
      if (productsGrid) {
        if (mode === "list") {
          productsGrid.classList.add("list-view");
        } else {
          productsGrid.classList.remove("list-view");
        }
      }
      localStorage.setItem("electromart_view_mode", mode);
    });
  });

  // 2. Items per page selector
  const itemsPerPageSelect = document.getElementById("itemsPerPage");
  if (itemsPerPageSelect) {
    itemsPerPageSelect.addEventListener("change", () => {
      itemsPerPage = Number(itemsPerPageSelect.value) || 20;
      currentPage = 1;
      if (fullResultSet && fullResultSet.length) {
        renderProducts(fullResultSet);
      }
    });
  }

  // 3. Pagination click delegation
  const paginationEl = document.getElementById("pagination");
  if (paginationEl) {
    paginationEl.addEventListener("click", (e) => {
      const btn = e.target.closest(".pagination-btn");
      if (!btn || btn.disabled || btn.classList.contains("disabled")) return;
      const targetPage = Number(btn.getAttribute("data-page"));
      if (targetPage && targetPage !== currentPage) {
        currentPage = targetPage;
        if (fullResultSet && fullResultSet.length) {
          renderProducts(fullResultSet);
        }
        if (productsGrid) {
          productsGrid.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
    });
  }
}

function setupAmazonListingFilters() {
  // 1. Department Tree
  const deptTree = document.getElementById("amzDeptTree");
  if (deptTree) {
    deptTree.addEventListener("click", (e) => {
      const link = e.target.closest(".amz-dept-link");
      if (!link) return;
      e.preventDefault();
      const cat = link.getAttribute("data-category") || "all";
      currentPage = 1;
      deptTree.querySelectorAll(".amz-dept-link").forEach((el) => el.classList.remove("active"));
      link.classList.add("active");
      if (categoryFilter) {
        categoryFilter.value = cat;
      }
      syncSearchCategoryControls(cat);
      fetchProductsFromApi();
    });
  }

  // 2. Customer Star Ratings
  const ratingList = document.getElementById("amzRatingList");
  if (ratingList) {
    ratingList.addEventListener("click", (e) => {
      const item = e.target.closest(".amz-rating-item");
      if (!item) return;
      e.preventDefault();
      const rating = Number(item.getAttribute("data-rating") || 0);
      currentPage = 1;
      if (selectedMinRating === rating) {
        selectedMinRating = 0;
        item.classList.remove("active");
      } else {
        selectedMinRating = rating;
        ratingList.querySelectorAll(".amz-rating-item").forEach((el) => el.classList.remove("active"));
        item.classList.add("active");
      }
      syncRatingChipUI();
      fetchProductsFromApi();
    });
  }

  // 3. Discount Links
  const discountList = document.getElementById("amzDiscountList");
  if (discountList) {
    discountList.addEventListener("click", (e) => {
      const link = e.target.closest(".amz-discount-link");
      if (!link) return;
      e.preventDefault();
      const discount = Number(link.getAttribute("data-discount") || 0);
      currentPage = 1;
      if (selectedMinDiscount === discount) {
        selectedMinDiscount = 0;
        link.classList.remove("active");
      } else {
        selectedMinDiscount = discount;
        discountList.querySelectorAll(".amz-discount-link").forEach((el) => el.classList.remove("active"));
        link.classList.add("active");
      }
      fetchProductsFromApi();
    });
  }

  // 4. Min/Max Go Button
  const priceGoBtn = document.getElementById("priceGoBtn");
  const minPriceInput = document.getElementById("minPriceInput");
  const maxPriceInput = document.getElementById("maxPriceInput");
  if (priceGoBtn) {
    const handlePriceGo = () => {
      let minVal = minPriceInput && minPriceInput.value !== "" ? Number(minPriceInput.value) : null;
      let maxVal = maxPriceInput && maxPriceInput.value !== "" ? Number(maxPriceInput.value) : null;
      if (minVal !== null && maxVal !== null && minVal > maxVal) {
        const tmp = minVal;
        minVal = maxVal;
        maxVal = tmp;
        minPriceInput.value = minVal;
        maxPriceInput.value = maxVal;
      }
      if (minVal !== null && !isNaN(minVal)) {
        minPriceRange.value = String(Math.max(0, minVal));
      }
      if (maxVal !== null && !isNaN(maxVal)) {
        maxPriceRange.value = String(Math.min(200000, maxVal));
      }
      currentPage = 1;
      document.querySelectorAll(".price-preset-btn").forEach((btn) => btn.classList.remove("active"));
      updatePriceLabels();
      fetchProductsFromApi();
    };
    priceGoBtn.addEventListener("click", handlePriceGo);
    if (minPriceInput) {
      minPriceInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handlePriceGo();
        }
      });
    }
    if (maxPriceInput) {
      maxPriceInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          handlePriceGo();
        }
      });
    }
  }

  // 5. Price Preset Buttons
  document.querySelectorAll(".price-preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const min = btn.getAttribute("data-min");
      const max = btn.getAttribute("data-max");
      const wasActive = btn.classList.contains("active");
      document.querySelectorAll(".price-preset-btn").forEach((b) => b.classList.remove("active"));
      currentPage = 1;
      if (wasActive) {
        minPriceRange.value = String(minPriceRange.min || 0);
        maxPriceRange.value = String(maxPriceRange.max || 200000);
        if (minPriceInput) minPriceInput.value = "";
        if (maxPriceInput) maxPriceInput.value = "";
      } else {
        btn.classList.add("active");
        if (min !== null) minPriceRange.value = String(min);
        if (max !== null) maxPriceRange.value = String(max);
        if (minPriceInput) minPriceInput.value = min || "";
        if (maxPriceInput) maxPriceInput.value = max || "";
      }
      updatePriceLabels();
      fetchProductsFromApi();
    });
  });

  // 6. Pay on Delivery, Free Delivery & Stock filters
  const payCod = document.getElementById("payOnDelivery");
  if (payCod) {
    payCod.addEventListener("change", () => {
      currentPage = 1;
      fetchProductsFromApi();
    });
  }
  const freeDelivery = document.getElementById("freeDelivery");
  if (freeDelivery) {
    freeDelivery.addEventListener("change", () => {
      currentPage = 1;
      fetchProductsFromApi();
    });
  }
  const nextDay = document.getElementById("nextDayDelivery");
  if (nextDay) {
    nextDay.addEventListener("change", () => {
      currentPage = 1;
      fetchProductsFromApi();
    });
  }
  const inStockOnly = document.getElementById("inStockOnly");
  if (inStockOnly) {
    inStockOnly.addEventListener("change", () => {
      currentPage = 1;
      fetchProductsFromApi();
    });
  }
}

closeQuickViewDrawer();
setupAmazonListingFilters();
setupQuickFilters();
setupMobileFiltersDrawer();
setupViewToggleAndPagination();
syncCartCount();
syncDynamicCategoryUI();
applyInitialQueryFilters();
syncDynamicBrandUI();
updatePriceLabels();
updateDeptTreeCounts();
fetchProductsFromApi();
