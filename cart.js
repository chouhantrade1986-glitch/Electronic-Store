const CART_STORAGE_KEY = "electromart_cart_v1";
const CATALOG_STORAGE_KEY = "electromart_catalog_v1";
const COUPON_STORAGE_KEY = "electromart_coupon_v1";
const DELIVERY_SLOT_STORAGE_KEY = "electromart_delivery_slot_v1";
const EXCHANGE_IMEI_SESSION_PREFIX = "electromart_exchange_imei_v1:";
const FREE_DELIVERY_THRESHOLD = 999;
const CART_FAST_DELIVERY_PREFIXES = new Set(["11", "30", "38", "40", "41", "50", "56", "60", "70", "80"]);

function calculateFreeDeliveryProgress(subtotal) {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  return {
    threshold: FREE_DELIVERY_THRESHOLD,
    remaining: Math.max(0, FREE_DELIVERY_THRESHOLD - safeSubtotal),
    percent: Math.min(100, Math.round((safeSubtotal / FREE_DELIVERY_THRESHOLD) * 100)),
    qualifies: safeSubtotal >= FREE_DELIVERY_THRESHOLD
  };
}

function estimateCartDeliveryDate(pincode, today = new Date()) {
  const normalized = String(pincode == null ? "" : pincode).trim();
  if (!/^[1-9]\d{5}$/.test(normalized)) return null;
  const days = CART_FAST_DELIVERY_PREFIXES.has(normalized.slice(0, 2))
    ? 1
    : 2 + (Number(normalized[5]) % 3);
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  date.setDate(date.getDate() + days);
  return { days, date };
}

function resolveRenewedTaxProfile(product) {
  const searchable = `${product.category || ""} ${product.name || ""}`.toLowerCase();
  const isDisplay = /(^|\s)(tv|television|monitor|display)(\s|$)/.test(searchable);
  return isDisplay ? { hsnCode: "85287200", gstRate: 0.28 } : { hsnCode: "84713010", gstRate: 0.18 };
}

const catalog = [
  { id: 1, name: "AstraBook Pro 14", price: 999, image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80" },
  { id: 2, name: "Nimbus Phone X", price: 749, image: "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=80" },
  { id: 3, name: "Pulse ANC Headphones", price: 179, image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80" },
  { id: 4, name: "4K Smart Television", price: 699, image: "https://images.unsplash.com/photo-1593784991095-a205069470b6?auto=format&fit=crop&w=900&q=80" },
  { id: 5, name: "Orbit Mechanical Keyboard", price: 109, image: "https://images.unsplash.com/photo-1618384887929-16ec33fab9ef?auto=format&fit=crop&w=900&q=80" },
  { id: 6, name: "ZenPad Tablet 11", price: 529, image: "https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?auto=format&fit=crop&w=900&q=80" },
  { id: 7, name: "Vector Gaming Laptop", price: 1299, image: "https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=900&q=80" },
  { id: 8, name: "Echo Smart Speaker", price: 89, image: "https://images.unsplash.com/photo-1589003077984-894e133dabab?auto=format&fit=crop&w=900&q=80" },
  { id: 9, name: "Office Laptop Bundle (10 Units)", price: 8690, image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80" },
  { id: 10, name: "Retail Smartphone Pack (25 Units)", price: 15499, image: "https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=900&q=80" },
  { id: 11, name: "Corporate Headset Case (50 Units)", price: 5399, image: "https://images.unsplash.com/photo-1583394838336-acd977736f90?auto=format&fit=crop&w=900&q=80" },
  { id: 12, name: "Accessory Mix Carton (100 Units)", price: 4299, image: "https://images.unsplash.com/photo-1585386959984-a4155224a1ad?auto=format&fit=crop&w=900&q=80" },
  { id: 201, name: "Epson EcoTank L3250", price: 15999, image: "https://images.unsplash.com/photo-1612817159949-195b6eb9e31a?auto=format&fit=crop&w=900&q=80" },
  { id: 202, name: "HP LaserJet Pro MFP 4104", price: 28999, image: "https://images.unsplash.com/photo-1622434641406-a158123450f9?auto=format&fit=crop&w=900&q=80" },
  { id: 203, name: "Canon PIXMA G3770 All-in-One", price: 18499, image: "https://images.unsplash.com/photo-1612815154858-60aa4c59eaa6?auto=format&fit=crop&w=900&q=80" },
  { id: 204, name: "Brother HL-L5100DN Office Pack (5 Units)", price: 124999, image: "https://images.unsplash.com/photo-1612810806695-30f7a8258391?auto=format&fit=crop&w=900&q=80" },
  { id: 205, name: "Zebra ZD230 Thermal Label Printer", price: 47999, image: "https://images.unsplash.com/photo-1622434641406-a158123450f9?auto=format&fit=crop&w=900&q=80" },
  { id: 101, name: "Titan Office Tower i5", price: 899, image: "https://images.unsplash.com/photo-1591488320449-011701bb6704?auto=format&fit=crop&w=900&q=80" },
  { id: 102, name: "Vortex Gaming Rig Ryzen 7", price: 1699, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: 103, name: "Creator Studio Workstation", price: 1999, image: "https://images.unsplash.com/photo-1593640495253-23196b27a87f?auto=format&fit=crop&w=900&q=80" },
  { id: 104, name: "Business Desktop Bundle (5 Units)", price: 4299, image: "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=900&q=80" },
  { id: 105, name: "Retail Gaming Pack (3 Units)", price: 4799, image: "https://images.unsplash.com/photo-1547082299-de196ea013d6?auto=format&fit=crop&w=900&q=80" },
  { id: 4101, name: "CoreLite Barebone Kit", price: 299, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: 4102, name: "Business Mini Barebone", price: 999, image: "https://images.unsplash.com/photo-1593640495253-23196b27a87f?auto=format&fit=crop&w=900&q=80" },
  { id: 4103, name: "Gaming Barebone Tower", price: 459, image: "https://images.unsplash.com/photo-1547082299-de196ea013d6?auto=format&fit=crop&w=900&q=80" },
  { id: 4201, name: "Dell OptiFlex i5", price: 749, image: "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=900&q=80" },
  { id: 4202, name: "HP ProDesk Fleet", price: 3399, image: "https://images.unsplash.com/photo-1591488320449-011701bb6704?auto=format&fit=crop&w=900&q=80" },
  { id: 4203, name: "Lenovo ThinkCentre", price: 829, image: "https://images.unsplash.com/photo-1587831990711-23ca6441447b?auto=format&fit=crop&w=900&q=80" },
  { id: 4301, name: "Intel Core i5 14400F", price: 219, image: "https://images.unsplash.com/photo-1555617981-dac3880eac6e?auto=format&fit=crop&w=900&q=80" },
  { id: 4302, name: "AMD Ryzen 7 7800X3D", price: 399, image: "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80" },
  { id: 4303, name: "Intel Core i7 Business Pack", price: 1899, image: "https://images.unsplash.com/photo-1587202372583-49330a15584d?auto=format&fit=crop&w=900&q=80" },
  { id: 4401, name: "Tower Air Cooler 120mm", price: 49, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: 4402, name: "240mm AIO Liquid Cooler", price: 119, image: "https://images.unsplash.com/photo-1547082299-de196ea013d6?auto=format&fit=crop&w=900&q=80" },
  { id: 4403, name: "Workstation Cooling Pack", price: 499, image: "https://images.unsplash.com/photo-1593640495253-23196b27a87f?auto=format&fit=crop&w=900&q=80" },
  { id: 4501, name: "B760 DDR5 Motherboard", price: 179, image: "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80" },
  { id: 4502, name: "B650 AM5 Motherboard", price: 189, image: "https://images.unsplash.com/photo-1563770660941-10a6360765b5?auto=format&fit=crop&w=900&q=80" },
  { id: 4503, name: "Corporate Board Bundle", price: 1299, image: "https://images.unsplash.com/photo-1587202372716-70f0f6adf6ec?auto=format&fit=crop&w=900&q=80" },
  { id: 4601, name: "16GB DDR5 Kit", price: 69, image: "https://images.unsplash.com/photo-1562976540-1502c2145186?auto=format&fit=crop&w=900&q=80" },
  { id: 4602, name: "32GB DDR5 Kit", price: 129, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: 4603, name: "Enterprise RAM Pack", price: 999, image: "https://images.unsplash.com/photo-1587202372583-49330a15584d?auto=format&fit=crop&w=900&q=80" },
  { id: 4701, name: "NVIDIA RTX 4060", price: 329, image: "https://images.unsplash.com/photo-1591405351990-4726e331f141?auto=format&fit=crop&w=900&q=80" },
  { id: 4702, name: "AMD RX 7800 XT", price: 519, image: "https://images.unsplash.com/photo-1587202372716-70f0f6adf6ec?auto=format&fit=crop&w=900&q=80" },
  { id: 4703, name: "GPU Retail Bundle", price: 3999, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: 4801, name: "ATX Airflow Cabinet", price: 99, image: "https://images.unsplash.com/photo-1547082299-de196ea013d6?auto=format&fit=crop&w=900&q=80" },
  { id: 4802, name: "mATX Compact Cabinet", price: 79, image: "https://images.unsplash.com/photo-1593640495253-23196b27a87f?auto=format&fit=crop&w=900&q=80" },
  { id: 4803, name: "System Integrator Cabinet Pack", price: 699, image: "https://images.unsplash.com/photo-1587202372583-49330a15584d?auto=format&fit=crop&w=900&q=80" },
  { id: 4901, name: "120mm ARGB Fan", price: 19, image: "https://images.unsplash.com/photo-1587202372716-70f0f6adf6ec?auto=format&fit=crop&w=900&q=80" },
  { id: 4902, name: "140mm High Airflow Fan", price: 29, image: "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80" },
  { id: 4903, name: "Cooling Fan Bulk Kit", price: 249, image: "https://images.unsplash.com/photo-1591488320449-011701bb6704?auto=format&fit=crop&w=900&q=80" },
  { id: 5001, name: "650W 80+ Gold PSU", price: 99, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: 5002, name: "850W 80+ Platinum PSU", price: 179, image: "https://images.unsplash.com/photo-1547082299-de196ea013d6?auto=format&fit=crop&w=900&q=80" },
  { id: 5003, name: "SMPS Business Pack", price: 1299, image: "https://images.unsplash.com/photo-1593640495253-23196b27a87f?auto=format&fit=crop&w=900&q=80" },
  { id: 5101, name: "Line Interactive UPS 1kVA", price: 139, image: "https://images.unsplash.com/photo-1587202372716-70f0f6adf6ec?auto=format&fit=crop&w=900&q=80" },
  { id: 5102, name: "UPS Replacement Battery", price: 89, image: "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80" },
  { id: 5103, name: "Enterprise UPS Pack", price: 1599, image: "https://images.unsplash.com/photo-1587202372583-49330a15584d?auto=format&fit=crop&w=900&q=80" }
];

const fallbackCatalogImage = "https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=900&q=80";
const cartItemsEl = document.getElementById("cartItems");
const cartMetaEl = document.getElementById("cartMeta");
const subtotalEl = document.getElementById("subtotalValue");
const shippingEl = document.getElementById("shippingValue");
const taxEl = document.getElementById("taxValue");
const totalEl = document.getElementById("totalValue");
const orderTotalEl = document.getElementById("orderTotalValue");
const summaryItemsEl = document.getElementById("summaryItems");
const clearCartBtn = document.getElementById("clearCart");
const checkoutBtn = document.getElementById("checkoutBtn");
const couponInput = document.getElementById("couponInput");
const applyCouponBtn = document.getElementById("applyCouponBtn");
const couponMessage = document.getElementById("couponMessage");
const removeCouponBtn = document.getElementById("removeCouponBtn");
const viewAvailableCouponsBtn = document.getElementById("viewAvailableCouponsBtn");
const availableCouponsDialog = document.getElementById("availableCouponsDialog");
const availableCouponsList = document.getElementById("availableCouponsList");
const closeAvailableCouponsBtn = document.getElementById("closeAvailableCouponsBtn");
const discountRow = document.getElementById("discountRow");
const discountValue = document.getElementById("discountValue");
const cartDeliveryEstimate = document.getElementById("cartDeliveryEstimate");
const cartReservationMessage = document.getElementById("cartReservationMessage");
const cartSummaryFilledEl = document.getElementById("cartSummaryFilled");
const cartSummaryEmptyEl = document.getElementById("cartSummaryEmpty");
const cartRecentlyViewedListEl = document.getElementById("cartRecentlyViewedList");
const cartRecentBoughtRailEl = document.getElementById("cartRecentBoughtRail");
const cartRecommendedRailEl = document.getElementById("cartRecommendedRail");
const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2
});
/* Phase 82: the local mirror keeps the promo box responsive while the backend
   is unreachable. Values match couponEngine's launch offers; the server remains
   the authority and every apply attempt is re-validated. */
const COUPONS = {
  SAVE10: {
    type: "percent",
    value: 10,
    minSubtotal: 500,
    maxDiscount: 500,
    label: "10% off up to ₹500"
  },
  FREESHIP: {
    type: "shipping",
    value: 19,
    minSubtotal: 0,
    label: "Free standard shipping"
  },
  WELCOME250: {
    type: "flat",
    value: 250,
    minSubtotal: 2000,
    label: "₹250 off on orders above ₹2,000"
  },
  ELECTRO500: {
    type: "flat",
    value: 500,
    minSubtotal: 5000,
    label: "₹500 off on orders above ₹5,000"
  },
  AUDIO15: {
    type: "percent",
    value: 15,
    minSubtotal: 1500,
    maxDiscount: 750,
    label: "15% off audio gear up to ₹750"
  },
  LAPTOP1000: {
    type: "flat",
    value: 1000,
    minSubtotal: 25000,
    label: "₹1,000 off on orders above ₹25,000"
  },
  TECH100: {
    type: "flat",
    value: 100,
    minSubtotal: 999,
    label: "₹100 off on tech essentials above ₹999"
  },
  PRIMEEXTRA: {
    type: "flat",
    value: 300,
    minSubtotal: 3500,
    label: "Extra ₹300 off on orders above ₹3,500"
  }
};

function loadCartMap() {
  try {
    const raw = localStorage.getItem(CART_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return typeof parsed === "object" && parsed ? parsed : {};
  } catch (error) {
    return {};
  }
}

function getOfflineSavedCartCount() {
  const cartMap = loadCartMap();
  if (!cartMap || typeof cartMap !== "object" || Array.isArray(cartMap)) return 0;
  return Object.keys(cartMap).reduce((total, key) => {
    const qty = Number(cartMap[key]);
    if (!Number.isFinite(qty) || qty <= 0) return total;
    return total + Math.max(1, Math.floor(qty));
  }, 0);
}

function syncOfflineSavedCartNotice() {
  if (typeof document === "undefined" || !document.body || !cartItemsEl) return;
  const existing = document.getElementById("emOfflineSavedCartNotice");
  const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  if (!isOffline) {
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
    return;
  }
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = window.EM_TRANSLATIONS?.[currentLang] || window.EM_TRANSLATIONS?.en || {};
  const count = getOfflineSavedCartCount();
  const notice = existing || document.createElement("div");
  notice.id = "emOfflineSavedCartNotice";
  notice.className = "em-offline-saved-cart-notice";
  notice.setAttribute("role", "status");
  notice.setAttribute("aria-live", "polite");
  const title = t.pwa_offline_cart_saved_title || "Your saved ElectroMart cart";
  const detail = count > 0
    ? `${title}: ${count} ${t.pwa_offline_cart_saved_items || "items saved"}`
    : (t.pwa_offline_cart_saved_empty || "No saved items on this device yet.");
  notice.textContent = detail;
  if (!existing) {
    cartItemsEl.parentNode.insertBefore(notice, cartItemsEl);
  }
}

function saveCartMap(cartMap) {
  try {
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartMap));
    // Phase 82: an emptied cart has nothing to recover.
    if (!cartMap || Object.keys(cartMap).length === 0) {
      localStorage.removeItem("electromart_abandoned_cart_v1");
    }
  } catch (error) {
    return;
  }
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

function getCatalogProduct(productId) {
  const key = String(productId || "").trim();
  if (!key) {
    return null;
  }

  const cached = loadCatalogMap();
  if (cached[key]) {
    return cached[key];
  }

  // Check live 751-product catalog from products-data.js
  if (typeof window !== "undefined") {
    if (window.EM_CATALOG_MAP) {
      const p = typeof window.EM_CATALOG_MAP.get === "function" 
        ? window.EM_CATALOG_MAP.get(key) 
        : window.EM_CATALOG_MAP[key];
      if (p) {
        const mapped = {
          id: String(p.id),
          name: p.name || p.title || `Product #${p.id}`,
          price: Number(p.price || 0),
          image: (Array.isArray(p.images) && p.images[0]) || p.image || fallbackCatalogImage,
          stock: p.stock !== undefined ? Number(p.stock) : 10
        };
        cached[key] = mapped;
        saveCatalogMap(cached);
        return mapped;
      }
    }

    if (Array.isArray(window.EM_CATALOG)) {
      const p = window.EM_CATALOG.find((item) => String(item.id) === key);
      if (p) {
        const mapped = {
          id: String(p.id),
          name: p.name || p.title || `Product #${p.id}`,
          price: Number(p.price || 0),
          image: (Array.isArray(p.images) && p.images[0]) || p.image || fallbackCatalogImage,
          stock: p.stock !== undefined ? Number(p.stock) : 10
        };
        cached[key] = mapped;
        saveCatalogMap(cached);
        return mapped;
      }
    }

    if (Array.isArray(window.ELECTROMART_RENEWED_CATALOG)) {
      const rp = window.ELECTROMART_RENEWED_CATALOG.find((item) => String(item.id) === key);
      if (rp) {
        const renewedTaxProfile = resolveRenewedTaxProfile(rp);
        const mapped = {
          id: String(rp.id),
          name: rp.name.includes("Certified Renewed") ? rp.name : `[Certified Renewed - Grade ${rp.renewedGrade || 'A'}] ${rp.name}`,
          price: Number(rp.renewedPrice || 0),
          image: rp.image || fallbackCatalogImage,
          stock: 10,
          isRenewed: true,
          renewedGrade: rp.renewedGrade || "A",
          gradeLabel: rp.gradeLabel || `Grade ${rp.renewedGrade || 'A'} (Excellent)`,
          batteryHealth: rp.batteryHealth || 90,
          warrantyDuration: "6 Months",
          hsnCode: renewedTaxProfile.hsnCode,
          gstRate: renewedTaxProfile.gstRate
        };
        cached[key] = mapped;
        saveCatalogMap(cached);
        return mapped;
      }
    }
  }

  return catalog.find((item) => String(item.id) === key) || null;
}

const UNSELECTED_STORAGE_KEY = "electromart_unselected_cart_v1";
const SAVED_STORAGE_KEY = "electromart_saved_for_later_v1";
const SAVED_STORAGE_SCOPES_FIELD = "__scope";

function resolveSavedScopeId(user) {
  if (!user || typeof user !== "object") {
    return "guest";
  }
  const candidate = user.user && typeof user.user === "object" ? user.user : user;
  const id = candidate.id != null ? String(candidate.id).trim() : "";
  if (id) {
    return `user:${id.toLowerCase()}`;
  }
  const email = candidate.email != null ? String(candidate.email).trim() : "";
  if (email) {
    return `user:${email.toLowerCase()}`;
  }
  return "guest";
}

function getSavedForLaterScopeId() {
  try {
    const raw = localStorage.getItem("electromart_auth_v1");
    const parsed = raw ? JSON.parse(raw) : null;
    return resolveSavedScopeId(parsed);
  } catch (error) {
    return "guest";
  }
}

function p100CartT(key, fallback, vars) {
  let text = "";
  try {
    const lang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
    const dict = window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[lang];
    text = dict && dict[key] ? dict[key] : "";
    if (!text && window.EM_TRANSLATIONS && window.EM_TRANSLATIONS.en && window.EM_TRANSLATIONS.en[key]) {
      text = window.EM_TRANSLATIONS.en[key];
    }
  } catch (error) {}
  if (!text) text = fallback || key;
  if (vars) {
    Object.keys(vars).forEach((name) => {
      text = String(text).replace(new RegExp("\\{" + name + "\\}", "g"), String(vars[name]));
    });
  }
  return text;
}

function loadUnselectedMap() {
  try {
    const raw = localStorage.getItem(UNSELECTED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return typeof parsed === "object" && parsed ? parsed : {};
  } catch (error) {
    return {};
  }
}

function saveUnselectedMap(unselectedMap) {
  try {
    localStorage.setItem(UNSELECTED_STORAGE_KEY, JSON.stringify(unselectedMap));
  } catch (error) {
    return;
  }
}

function loadSavedMap() {
  try {
    const raw = localStorage.getItem(SAVED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== "object") {
      return {};
    }
    const scope = getSavedForLaterScopeId();
    if (Number(parsed.version) === 2) {
      const storedScope = String(parsed.scope || parsed[SAVED_STORAGE_SCOPES_FIELD] || "guest");
      const items = parsed.items && typeof parsed.items === "object" ? parsed.items : {};
      if (storedScope !== scope) {
        return {};
      }
      const scoped = {};
      Object.keys(items).forEach((key) => {
        const qty = Number(items[key]);
        if (qty > 0) scoped[key] = qty;
      });
      return scoped;
    }
    // Legacy v1 plain map: migrate once into the current user's envelope.
    const legacy = Number(parsed.version) === 1 && parsed.items && typeof parsed.items === "object"
      ? parsed.items
      : parsed;
    const migrated = {};
    Object.keys(legacy).forEach((key) => {
      if (key === "version" || key === SAVED_STORAGE_SCOPES_FIELD || key === "items" || key === "scope") {
        return;
      }
      const qty = Number(legacy[key]);
      if (qty > 0) migrated[key] = qty;
    });
    if (Object.keys(migrated).length) {
      saveSavedMap(migrated);
    }
    return migrated;
  } catch (error) {
    return {};
  }
}

function saveSavedMap(savedMap) {
  try {
    const scope = getSavedForLaterScopeId();
    const items = {};
    if (savedMap && typeof savedMap === "object") {
      Object.keys(savedMap).forEach((key) => {
        if (key === SAVED_STORAGE_SCOPES_FIELD || key === "version" || key === "items" || key === "scope") {
          return;
        }
        const qty = Number(savedMap[key]);
        if (qty > 0) items[key] = qty;
      });
    }
    const envelope = {
      version: 2,
      scope,
      [SAVED_STORAGE_SCOPES_FIELD]: scope,
      items
    };
    localStorage.setItem(SAVED_STORAGE_KEY, JSON.stringify(envelope));
  } catch (error) {
    return;
  }
}

function getCartRows() {
  const cartMap = loadCartMap();
  const unselectedMap = loadUnselectedMap();
  return Object.entries(cartMap)
    .map(([id, qty]) => {
      if (Number(qty) <= 0) {
        return null;
      }

      const product = getCatalogProduct(id);
      if (!product) {
        return {
          id: String(id),
          name: `Product #${id}`,
          price: 0,
          image: fallbackCatalogImage,
          quantity: Number(qty),
          selected: !unselectedMap[String(id)]
        };
      }

      let b2bMeta = {};
      try {
        const rawMeta = localStorage.getItem("electromart_b2b_cart_meta_v1");
        b2bMeta = rawMeta ? JSON.parse(rawMeta) : {};
      } catch (e) {
        b2bMeta = {};
      }
      const itemB2b = b2bMeta[String(id)] || (product.segment === "b2b" ? { tier: "Wholesale MOQ Ready", itcEligible: true } : null);

      return {
        id: String(product.id),
        name: product.name,
        price: Number(product.price || 0),
        image: product.image || fallbackCatalogImage,
        stock: Number(product.stock),
        quantity: Number(qty),
        category: product.category || "",
        hsnCode: product.hsnCode || (String(product.category || "").toLowerCase().includes("battery") ? "85076000" : "84713010"),
        gstRate: typeof product.gstRate === "number" ? product.gstRate : 0.18,
        segment: product.segment || (itemB2b ? "b2b" : "b2c"),
        b2bDiscountTier: product.b2bDiscountTier || (itemB2b ? itemB2b.tier : null),
        itcEligible: product.itcEligible || (itemB2b ? true : false),
        isRenewed: Boolean(product.isRenewed),
        renewedGrade: product.renewedGrade || null,
        warrantyDuration: product.warrantyDuration || (product.isRenewed ? "6 Months" : null),
        protectionPlan: typeof window !== "undefined" && typeof window.getSelectedProtection === "function" && typeof window.buildProtectionLine === "function"
          ? window.buildProtectionLine(product, window.getSelectedProtection(product.id))
          : null,
        selected: !unselectedMap[String(id)]
      };
    })
    .filter(Boolean);
}

function money(value) {
  if (typeof window !== "undefined" && window.EMCurrency && typeof window.EMCurrency.format === "function") {
    return window.EMCurrency.format(Number(value) || 0);
  }
  return inrFormatter.format(Number(value || 0));
}

/* ==========================================================================
   Phase 68 — recently viewed, empty-cart hero and bottom recommendation rails
   ========================================================================== */
function getRailCatalog() {
  const map = new Map();
  if (typeof window !== "undefined" && Array.isArray(window.EM_CATALOG)) {
    window.EM_CATALOG.forEach((product) => {
      if (!product) return;
      const id = String(product.id);
      map.set(id, {
        id,
        name: product.name || product.title || `Product #${id}`,
        price: Number(product.price || 0),
        listPrice: Number(product.listPrice || product.mrp || 0),
        image: (Array.isArray(product.images) && product.images[0]) || product.image || fallbackCatalogImage,
        rating: Number(product.rating || 4.3),
        reviews: Number(product.reviews || 0),
        stock: product.stock !== undefined ? Number(product.stock) : 10
      });
    });
  }
  if (!map.size) {
    catalog.forEach((product) => {
      const id = String(product.id);
      map.set(id, {
        id,
        name: product.name,
        price: Number(product.price || 0),
        image: product.image || fallbackCatalogImage,
        rating: 4.3,
        reviews: 0,
        stock: 10
      });
    });
  }
  return Array.from(map.values());
}

function rotateProducts(list, offset) {
  if (!Array.isArray(list) || !list.length) return [];
  const start = ((Number(offset) || 0) % list.length + list.length) % list.length;
  return list.slice(start).concat(list.slice(0, start));
}

function getRecentlyViewedForCart(limit = 4) {
  const all = getRailCatalog();
  const byId = new Map(all.map((product) => [product.id, product]));
  let ids = [];
  try {
    const parsed = JSON.parse(localStorage.getItem("electromart_recently_viewed_v1") || "[]");
    ids = Array.isArray(parsed) ? parsed.map(String) : [];
  } catch (error) {
    ids = [];
  }
  const picked = [];
  ids.forEach((id) => {
    const match = byId.get(String(id));
    if (match && !picked.includes(match)) picked.push(match);
  });
  all.forEach((product) => {
    if (picked.length < limit && !picked.includes(product)) picked.push(product);
  });
  return picked.slice(0, limit);
}

function getRailAddLabel(currentLang) {
  const dict = window.EM_TRANSLATIONS?.[currentLang] || window.EM_TRANSLATIONS?.en || {};
  return dict.add_to_cart || "Add to Cart";
}

function recentlyViewedCard(product, currentLang) {
  const localized = typeof window.getLocalizedTitle === "function"
    ? window.getLocalizedTitle(product, currentLang)
    : product.name;
  const safeTitle = escapeAttributeText(localized || product.name || "Product");
  const image = escapeAttributeText(product.image || fallbackCatalogImage);
  const safeId = escapeAttributeText(product.id);
  const link = `product-detail.html?id=${encodeURIComponent(product.id)}`;
  return `
    <div class="amz-recent-card" data-product-id="${safeId}">
      <a class="amz-recent-thumb" href="${link}">
        <img src="${image}" alt="${safeTitle}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">
      </a>
      <div class="amz-recent-info">
        <a class="amz-recent-title" href="${link}" title="${safeTitle}">${safeTitle}</a>
        <span class="amz-recent-price">${money(product.price)}</span>
        <button type="button" class="amz-recent-add-btn" data-action="rail-add" data-id="${safeId}" data-i18n="add_to_cart">${escapeAttributeText(getRailAddLabel(currentLang))}</button>
      </div>
    </div>
  `;
}

function cartRailCard(product, currentLang) {
  const localized = typeof window.getLocalizedTitle === "function"
    ? window.getLocalizedTitle(product, currentLang)
    : product.name;
  const safeTitle = escapeAttributeText(localized || product.name || "Product");
  const image = escapeAttributeText(product.image || fallbackCatalogImage);
  const safeId = escapeAttributeText(product.id);
  const link = `product-detail.html?id=${encodeURIComponent(product.id)}`;
  const rating = Number(product.rating || 4.3).toFixed(1);
  const reviews = Number(product.reviews || 0);
  const reviewsLabel = reviews > 0 ? `(${reviews.toLocaleString("en-IN")})` : "";
  return `
    <div class="amz-shelf-card" data-product-id="${safeId}">
      <a href="${link}" class="amz-shelf-img-wrap">
        <img src="${image}" alt="${safeTitle}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">
      </a>
      <a href="${link}" class="amz-shelf-product-title" title="${safeTitle}">${safeTitle}</a>
      <div class="amz-shelf-rating">
        <span class="amz-shelf-stars">${rating} ★</span>
        <span>${reviewsLabel}</span>
      </div>
      <div class="amz-shelf-price-row">
        <div class="amz-shelf-price"><sup>₹</sup>${Number(product.price || 0).toLocaleString("en-IN")}</div>
      </div>
      <button class="amz-hp-atc-btn amz-shelf-add-btn" type="button" data-action="rail-add" data-id="${safeId}" data-i18n="add_to_cart">${escapeAttributeText(getRailAddLabel(currentLang))}</button>
    </div>
  `;
}

function wireCartRailPaddles() {
  if (!document.documentElement || typeof document.documentElement.getAttribute !== "function") return;
  if (typeof document.querySelectorAll !== "function") return;
  const rtl = (document.documentElement.getAttribute("dir") || "").toLowerCase() === "rtl";
  document.querySelectorAll(".amz-cart-rails .amz-carousel-wrapper").forEach((wrapper) => {
    if (wrapper.dataset && wrapper.dataset.paddleWired === "true") return;
    if (wrapper.dataset) wrapper.dataset.paddleWired = "true";
    const row = wrapper.querySelector(".amz-shelf-row");
    const prevBtn = wrapper.querySelector(".amz-carousel-paddle.prev");
    const nextBtn = wrapper.querySelector(".amz-carousel-paddle.next");
    if (!row) return;
    if (prevBtn) {
      prevBtn.addEventListener("click", () => row.scrollBy({ left: rtl ? 420 : -420, behavior: "smooth" }));
    }
    if (nextBtn) {
      nextBtn.addEventListener("click", () => row.scrollBy({ left: rtl ? -420 : 420, behavior: "smooth" }));
    }
  });
}

function renderCartSupportRails(currentLang, isEmpty) {
  if (isEmpty && cartRecentlyViewedListEl) {
    cartRecentlyViewedListEl.innerHTML = getRecentlyViewedForCart(4)
      .map((product) => recentlyViewedCard(product, currentLang))
      .join("");
  }
  if (!isEmpty && cartRecentlyViewedListEl) {
    cartRecentlyViewedListEl.innerHTML = "";
  }
  const all = getRailCatalog();
  if (cartRecentBoughtRailEl) {
    cartRecentBoughtRailEl.innerHTML = rotateProducts(all, 2).slice(0, 10)
      .map((product) => cartRailCard(product, currentLang))
      .join("");
  }
  if (cartRecommendedRailEl) {
    cartRecommendedRailEl.innerHTML = rotateProducts(all, 5).slice(0, 10)
      .map((product) => cartRailCard(product, currentLang))
      .join("");
  }
  wireCartRailPaddles();
}

function addRailProductToCart(productId) {
  const key = String(productId || "").trim();
  if (!key) return;
  const product = getRailCatalog().find((item) => item.id === key);
  if (!product) return;
  const cartMap = loadCartMap();
  cartMap[key] = (Number(cartMap[key]) || 0) + 1;
  saveCartMap(cartMap);
  const catMap = loadCatalogMap();
  if (!catMap[key]) {
    catMap[key] = {
      id: key,
      name: product.name,
      price: Number(product.price || 0),
      image: product.image || fallbackCatalogImage,
      stock: product.stock !== undefined ? Number(product.stock) : 10
    };
    saveCatalogMap(catMap);
  }
  renderCart();
  if (typeof window.syncCartCount === "function") {
    window.syncCartCount();
  }
}

function normalizeCouponCode(value) {
  return String(value || "").trim().toUpperCase();
}

function loadCouponState() {
  try {
    const raw = localStorage.getItem(COUPON_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (error) {
    return null;
  }
}

function saveCouponState(state) {
  try {
    localStorage.setItem(COUPON_STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    return;
  }
}

function clearCouponState() {
  try {
    localStorage.removeItem(COUPON_STORAGE_KEY);
  } catch (error) {
    return;
  }
}

function evaluateCoupon(code, subtotal, shipping) {
  const normalized = normalizeCouponCode(code);
  const coupon = COUPONS[normalized];
  if (!normalized) {
    return { code: "", valid: false, amount: 0, message: "" };
  }
  if (!coupon) {
    return { code: normalized, valid: false, amount: 0, message: "Invalid coupon code." };
  }
  if (subtotal < Number(coupon.minSubtotal || 0)) {
    return {
      code: normalized,
      valid: false,
      amount: 0,
      message: `Add ${money(Number(coupon.minSubtotal || 0) - subtotal)} more to use ${normalized}.`
    };
  }

  let amount = 0;
  if (coupon.type === "percent") {
    amount = subtotal * (Number(coupon.value || 0) / 100);
    if (coupon.maxDiscount) {
      amount = Math.min(amount, Number(coupon.maxDiscount));
    }
  } else if (coupon.type === "flat") {
    amount = Number(coupon.value || 0);
  } else if (coupon.type === "shipping") {
    amount = Math.min(shipping, Number(coupon.value || 0));
  }

  return {
    code: normalized,
    valid: true,
    amount: Math.min(subtotal + shipping, Math.max(0, amount)),
    message: `${normalized} applied: ${coupon.label}`
  };
}

/* ==========================================================================
   Phase 82 — server-validated promo codes
   The browser asks `POST /api/coupons/validate` for the authoritative value.
   The returned figures are cached in the coupon state so the summary keeps
   matching the backend while the shopper stays on this page; a cart change
   invalidates the cached amount and asks them to re-apply.
   ========================================================================== */
function resolveCartApiBaseUrl() {
  const configured = String(
    window.__ELECTROMART_CONFIG__ && window.__ELECTROMART_CONFIG__.apiBaseUrl || ""
  ).trim();
  return (configured || "/api").replace(/\/+$/, "");
}

async function requestServerCouponValidation(code, rows, shipping) {
  try {
    const response = await fetch(`${resolveCartApiBaseUrl()}/coupons/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        code,
        shipping,
        items: rows.map((row) => ({
          productId: String(row.id),
          quantity: Math.max(1, Math.floor(Number(row.quantity) || 1))
        }))
      })
    });
    const data = await response.json().catch(() => null);
    return data && typeof data === "object" ? data : null;
  } catch (error) {
    return null;
  }
}

async function requestAvailableCoupons() {
    const response = await fetch(`${resolveCartApiBaseUrl()}/coupons`, {
      headers: { Accept: "application/json" }
    });
    if (!response.ok) {
      throw new Error(`Available coupons request failed with status ${response.status}.`);
    }
    const data = await response.json();
    if (!data || !Array.isArray(data.coupons)) {
      throw new Error("Available coupons response was invalid.");
    }
    const now = Date.now();
    return data.coupons.filter((coupon) => {
      if (!coupon || coupon.active === false || !String(coupon.code || "").trim()) return false;
      const expiresAt = coupon.expiresAt ? Date.parse(coupon.expiresAt) : NaN;
      const usageLimit = Number(coupon.usageLimit);
      return (!Number.isFinite(expiresAt) || expiresAt > now)
        && (!Number.isFinite(usageLimit) || usageLimit <= 0 || Number(coupon.usedCount || 0) < usageLimit);
    });
  }

function renderAvailableCoupons(coupons) {
    if (!availableCouponsList) return;
    availableCouponsList.replaceChildren();
    const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
    const t = window.EM_TRANSLATIONS?.[currentLang] || window.EM_TRANSLATIONS?.en || {};
    const subtotal = getPricingBreakdown(getCartRows()).subtotal;

    if (!coupons.length) {
      const emptyMessage = document.createElement("p");
      emptyMessage.className = "amz-coupon-list-message";
      emptyMessage.textContent = t.p92_coupon_empty || "No active coupons are available right now.";
      availableCouponsList.appendChild(emptyMessage);
      return;
    }

    coupons.forEach((coupon) => {
      const minAmount = Math.max(0, Number(coupon.minOrderAmount ?? coupon.minSubtotal) || 0);
      const eligible = subtotal >= minAmount;
      const option = document.createElement("article");
      option.className = "amz-coupon-option";
      const code = document.createElement("strong");
      code.className = "amz-coupon-option-code";
      code.textContent = String(coupon.code || "").trim().toUpperCase();
      const description = document.createElement("p");
      description.className = "amz-coupon-option-description";
      description.textContent = String(coupon.description || coupon.label || "");
      option.append(code, description);

      if (!eligible) {
        const note = document.createElement("p");
        note.className = "amz-coupon-option-note";
        note.textContent = (t.p92_coupon_minimum || "Add {amount} more to use this offer.")
          .replace("{amount}", money(minAmount - subtotal));
        option.appendChild(note);
      }

      const applyButton = document.createElement("button");
      applyButton.className = "amz-coupon-option-apply";
      applyButton.type = "button";
      applyButton.textContent = t.p92_coupon_apply || "Apply";
      applyButton.disabled = !eligible;
      applyButton.setAttribute("aria-label", `${t.p92_coupon_apply || "Apply"} ${code.textContent}`);
      applyButton.addEventListener("click", () => {
        if (couponInput) couponInput.value = code.textContent;
        if (availableCouponsDialog && typeof availableCouponsDialog.close === "function") {
          availableCouponsDialog.close();
        }
        if (applyCouponBtn) applyCouponBtn.click();
      });
      option.appendChild(applyButton);
      availableCouponsList.appendChild(option);
    });
  }

async function openAvailableCoupons() {
    if (!availableCouponsDialog || !availableCouponsList) return;
    if (typeof availableCouponsDialog.showModal === "function") {
      if (!availableCouponsDialog.open) availableCouponsDialog.showModal();
    } else {
      availableCouponsDialog.setAttribute("open", "");
    }
    const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
    const t = window.EM_TRANSLATIONS?.[currentLang] || window.EM_TRANSLATIONS?.en || {};
    availableCouponsList.setAttribute("aria-busy", "true");
    availableCouponsList.innerHTML = "";
    const loadingMessage = document.createElement("p");
    loadingMessage.className = "amz-coupon-list-message";
    loadingMessage.textContent = t.p92_coupon_loading || "Loading active coupons…";
    availableCouponsList.appendChild(loadingMessage);
    try {
      renderAvailableCoupons(await requestAvailableCoupons());
    } catch (error) {
      const errorMessage = document.createElement("p");
      errorMessage.className = "amz-coupon-list-message error";
      errorMessage.setAttribute("role", "alert");
      errorMessage.textContent = t.p92_coupon_load_error || "Available coupons could not be loaded. Please try again.";
      availableCouponsList.replaceChildren(errorMessage);
    } finally {
      availableCouponsList.setAttribute("aria-busy", "false");
    }
}

function resolveCouponWithServerState(couponState, baseCoupon, subtotal, shipping) {
  if (!couponState || !couponState.code) return baseCoupon;
  const normalized = normalizeCouponCode(couponState.code);
  const hasServerAmount = couponState.serverDiscount !== undefined
    && couponState.serverDiscount !== null
    && Number.isFinite(Number(couponState.serverDiscount));
  if (!hasServerAmount) return baseCoupon;

  const totalsMatch = Math.abs(Number(couponState.serverSubtotal) - subtotal) <= 0.01
    && Math.abs(Number(couponState.serverShipping) - shipping) <= 0.01;

  if (!totalsMatch) {
    if (COUPONS[normalized]) return baseCoupon;
    return {
      code: normalized,
      valid: false,
      amount: 0,
      message: `Re-apply ${normalized} after changing your cart.`
    };
  }

  return {
    code: normalized,
    valid: true,
    amount: Math.max(0, Math.min(subtotal + shipping, Number(couponState.serverDiscount) || 0)),
    message: couponState.serverMessage || `${normalized} applied`
  };
}

function isPrimeActive() {
  try {
    if (typeof localStorage === "undefined") return false;
    const raw = localStorage.getItem("electromart_prime_status_v1");
    const parsed = raw ? JSON.parse(raw) : null;
    return Boolean(parsed && parsed.active);
  } catch {
    return false;
  }
}

function getPricingBreakdown(rows) {
  const selectedRows = rows.filter((row) => row.selected !== false);
  const itemCount = selectedRows.reduce((sum, row) => sum + row.quantity, 0);
  const productSubtotal = selectedRows.reduce((sum, row) => sum + row.price * row.quantity, 0);
  const protectionPlanTotal = selectedRows.reduce((sum, row) => sum + (row.protectionPlan ? row.protectionPlan.price * row.quantity : 0), 0);
  const subtotal = productSubtotal + protectionPlanTotal;
  const primeActive = isPrimeActive();
  const shipping = itemCount > 0 ? (primeActive || subtotal >= 499 ? 0 : 19) : 0;
  const couponState = loadCouponState();
  const coupon = resolveCouponWithServerState(
    couponState,
    evaluateCoupon(couponState?.code || "", subtotal, shipping),
    subtotal,
    shipping
  );
  const couponParts = coupon.valid
    ? String(coupon.code || "").split(/[+,]/).map((part) => normalizeCouponCode(part)).filter(Boolean)
    : [];
  const shippingComponentDiscount = couponParts
    .filter((part) => COUPONS[part] && COUPONS[part].type === "shipping")
    .reduce((sum, part) => sum + Math.min(shipping, Number(COUPONS[part].value || 0)), 0);
  const nonShippingDiscount = coupon.valid
    ? Math.max(0, Number(coupon.amount || 0) - shippingComponentDiscount)
    : 0;
  const discountRatio = subtotal > 0 ? Math.max(0, 1 - (nonShippingDiscount / subtotal)) : 1;

  let totalGst = 0;
  const gstBreakdownByRate = {};

  selectedRows.forEach((item) => {
    [item, item.protectionPlan].filter(Boolean).forEach((line) => {
      const itemSubtotal = line.price * item.quantity;
      const discountedItemSubtotal = itemSubtotal * discountRatio;
      const rate = typeof line.gstRate === "number" ? line.gstRate : 0.18;
      const itemGst = discountedItemSubtotal * rate;
      totalGst += itemGst;
      const rateKey = String(Math.round(rate * 100));
      gstBreakdownByRate[rateKey] = (gstBreakdownByRate[rateKey] || 0) + itemGst;
    });
  });

  let totalExchangeDiscount = 0;
  let exCart = {};
  try {
    exCart = JSON.parse(localStorage.getItem("electromart_exchange_cart_v1") || "{}");
  } catch (e) {}
  selectedRows.forEach((row) => {
    const ex = exCart[String(row.id)];
    if (ex && ex.quoteId) {
      totalExchangeDiscount += Number(ex.discountAmount || 0);
    }
  });

  const roundedTax = Math.round(totalGst * 100) / 100;
  const roundedSubtotal = Math.round(subtotal * 100) / 100;
  const roundedProductValue = Math.round(productSubtotal * 100) / 100;
  const roundedProtectionPlan = Math.round(protectionPlanTotal * 100) / 100;
  const roundedDiscount = Math.round(coupon.amount * 100) / 100;
  const cgst = Math.round((roundedTax / 2) * 100) / 100;
  const sgst = Math.round((roundedTax - cgst) * 100) / 100;
  const igst = 0;
  const total = Math.max(0, Math.round((roundedSubtotal + shipping + roundedTax - roundedDiscount - totalExchangeDiscount) * 100) / 100);

  const rates = Object.keys(gstBreakdownByRate);
  let gstLabelSuffix = "18%";
  if (rates.length === 1) {
    gstLabelSuffix = `${rates[0]}%`;
  } else if (rates.length > 1) {
    const blended = subtotal > 0 ? Math.round((roundedTax / Math.max(1, subtotal - nonShippingDiscount)) * 100) : 18;
    gstLabelSuffix = `${blended}%`;
  }

  return {
    itemCount,
    subtotal: roundedSubtotal,
    productValue: roundedProductValue,
    protectionPlanTotal: roundedProtectionPlan,
    shipping,
    tax: roundedTax,
    cgst: cgst,
    sgst: sgst,
    igst: igst,
    total,
    coupon,
    exchangeDiscount: totalExchangeDiscount,
    gstBreakdownByRate,
    gstLabelSuffix
  };
}

function getReservationState(rows) {
  const lowStockRows = rows.filter((row) => Number.isFinite(Number(row.stock)) && Number(row.stock) > 0 && Number(row.stock) <= 3);
  const outOfStockRows = rows.filter((row) => Number.isFinite(Number(row.stock)) && Number(row.stock) <= 0);
  const reservationUntil = new Date(Date.now() + 15 * 60 * 1000);
  return {
    hasLowStock: lowStockRows.length > 0,
    hasOutOfStock: outOfStockRows.length > 0,
    lowStockRows,
    outOfStockRows,
    reservationUntil
  };
}

function loadDeliverySlotState() {
  try {
    const raw = localStorage.getItem(DELIVERY_SLOT_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (error) {
    return null;
  }
}

function escapeAttributeText(value) {
  return String(value || "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[character]));
}

function cartItemCard(row, currentLang) {
  const isSelected = row.selected !== false;
  const title = window.getLocalizedTitle ? window.getLocalizedTitle(row, currentLang) : row.name;
  const safeTitle = escapeAttributeText(title);
  const translations = window.EM_TRANSLATIONS?.[currentLang] || window.EM_TRANSLATIONS?.en || {};
  const quantityLabel = String(translations.qty_label || "Quantity").replace(/[:：]\s*$/, "");
  const removeLabel = translations.delete || "Remove";
  const decreaseLabel = translations.p61_qty_decrease || "Decrease quantity";
  const increaseLabel = translations.p61_qty_increase || "Increase quantity";
  const stockValue = Number(row.stock);
  const outOfStock = Number.isFinite(stockValue) && stockValue <= 0;
  const stockLabel = outOfStock
    ? (translations.p92_out_of_stock || "Out of stock")
    : (translations.p92_in_stock || translations.in_stock || "In Stock");
  const savedPincode = String(localStorage.getItem("electromart_delivery_pincode") || "").trim();
  const deliveryEstimate = estimateCartDeliveryDate(savedPincode);
  const deliveryDate = deliveryEstimate
    ? new Intl.DateTimeFormat(`${currentLang}-IN`, { day: "numeric", month: "short" }).format(deliveryEstimate.date)
    : "";
  const deliveryLabel = deliveryEstimate
    ? (translations.p92_delivery_estimate || "Estimated delivery by {date}").replace("{date}", deliveryDate)
    : (translations.p92_delivery_estimate_at_checkout || "Delivery estimate available at checkout");

  // Qty options up to max(10, row.quantity)
  const maxOptions = Math.max(10, row.quantity);
  const qtyOptions = [];
  for (let i = 1; i <= maxOptions; i++) {
    qtyOptions.push(`<option value="${i}" ${i === row.quantity ? 'selected' : ''}>${i}${i === 10 && maxOptions === 10 ? '+' : ''}</option>`);
  }

  return `
    <article class="cart-item" data-id="${row.id}">
      <div class="cart-item-check-wrap">
        <input type="checkbox" class="cart-item-checkbox" data-action="toggle-select" data-id="${row.id}" ${isSelected ? 'checked' : ''} aria-label="${safeTitle ? `${translations.select_cart_item || "Select item"}: ${safeTitle}` : translations.select_cart_item || "Select item"}" />
      </div>
      <a class="item-thumb" href="product-detail.html?id=${encodeURIComponent(row.id)}">
        <img src="${row.image}" alt="${row.name}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">
      </a>
      <div class="cart-item-details">
        <h3 class="item-title">
          <a href="product-detail.html?id=${encodeURIComponent(row.id)}">${title}</a>
        </h3>
        <p class="item-stock" data-i18n="${outOfStock ? "p92_out_of_stock" : "p92_in_stock"}">${stockLabel}</p>
        <p class="cart-item-delivery">${deliveryLabel}</p>
        <div class="amz-prime-delivery-tag">
          <strong>Prime</strong> <span>Eligible for FREE Shipping</span>
        </div>
        ${row.b2bDiscountTier ? `
        <div class="b2b-cart-badges" style="display:flex;align-items:center;gap:6px;margin:4px 0;flex-wrap:wrap;">
          <span class="b2b-tier-badge" style="background:#007600;color:#fff;font-size:11px;font-weight:700;padding:2px 8px;border-radius:4px;">✓ ${row.b2bDiscountTier}</span>
          <span class="b2b-itc-badge" style="color:#007600;font-size:12px;font-weight:600;">✓ GST ITC Eligible</span>
        </div>` : ''}
        ${(() => {
          let c = {};
          try { c = JSON.parse(localStorage.getItem("electromart_exchange_cart_v1") || "{}"); } catch (e) {}
          const ex = c[String(row.id)];
          return (ex && ex.quoteId) ? `
          <div class="cart-exchange-badge" style="display:inline-flex;align-items:center;gap:6px;background:#e7f4f5;border:1px solid #007185;padding:4px 8px;border-radius:4px;font-size:12px;color:#007185;margin:4px 0;">
            <span>🔄 <strong>Exchange Applied:</strong> ${ex.modelName || "Device"} (-${money(ex.discountAmount)})</span>
            <button type="button" class="btn-remove-cart-exchange" data-action="remove-exchange" data-id="${row.id}" aria-label="${removeLabel}: exchange for ${safeTitle}" style="background:none;border:none;color:#c40000;cursor:pointer;font-weight:600;font-size:11px;margin-left:4px;">✕ Remove</button>
          </div>` : '';
        })()}
        ${row.isRenewed ? `
        <div class="cart-renewed-badge" style="display:inline-flex;align-items:center;gap:6px;background:#e8f7ee;border:1px solid #067d62;padding:4px 8px;border-radius:4px;font-size:12px;color:#067d62;margin:4px 0;font-weight:600;">
          <span>♻️ <strong>Certified Renewed:</strong> Grade ${row.renewedGrade || 'A'} • 6 Months Warranty</span>
        </div>` : ''}
        ${row.protectionPlan ? `
        <div class="cart-protection-badge" style="display:flex;align-items:center;gap:6px;background:#eef8f7;border:1px solid #8bc9c5;padding:5px 8px;border-radius:4px;font-size:12px;color:#00635f;margin:4px 0;font-weight:600;">
          <span>🛡️ <strong>${row.protectionPlan.name}</strong> · ${money(row.protectionPlan.price)} + 18% GST</span>
          <button type="button" data-action="remove-protection" data-id="${row.id}" aria-label="${removeLabel}: ${escapeAttributeText(row.protectionPlan.name)} for ${safeTitle}" style="margin-left:auto;border:0;background:none;color:#b42318;cursor:pointer;">Remove</button>
        </div>` : ''}
        <label class="cart-item-gift">
          <input type="checkbox" /> <span data-i18n="this_is_a_gift">This order contains a gift</span>
        </label>
        
        <div class="amz-item-actions-row">
          <div class="amz-qty-stepper" role="group" aria-label="${escapeAttributeText(`${quantityLabel}: ${title}`)}">
            <span class="amz-qty-stepper-label" data-i18n="qty_label">Qty:</span>
            <button type="button" class="amz-qty-step-btn" data-action="qty-step" data-step="-1" data-id="${row.id}" aria-label="${escapeAttributeText(`${decreaseLabel}: ${title}`)}" ${row.quantity <= 1 ? "disabled" : ""}>−</button>
            <select class="amz-qty-select" data-action="change-qty" data-id="${row.id}" aria-label="${escapeAttributeText(`${quantityLabel}: ${title}`)}">
              ${qtyOptions.join("")}
            </select>
            <button type="button" class="amz-qty-step-btn" data-action="qty-step" data-step="1" data-id="${row.id}" aria-label="${escapeAttributeText(`${increaseLabel}: ${title}`)}">+</button>
          </div>
          <span class="amz-action-divider" aria-hidden="true">|</span>
          <button class="amz-action-link" data-action="remove" data-id="${row.id}" type="button" data-i18n="delete" aria-label="${escapeAttributeText(`${translations.delete || "Delete"}: ${title}`)}">Delete</button>
          <span class="amz-action-divider" aria-hidden="true">|</span>
          <button class="amz-action-link" data-action="save-for-later" data-id="${row.id}" type="button" data-i18n="save_for_later" aria-label="${escapeAttributeText(`${translations.save_for_later || "Save for later"}: ${title}`)}">Save for later</button>
          <span class="amz-action-divider" aria-hidden="true">|</span>
          <button class="amz-action-link" data-action="see-more" data-id="${row.id}" type="button" data-i18n="see_more_like_this" aria-label="${escapeAttributeText(`${translations.see_more_like_this || "See more like this"}: ${title}`)}">See more like this</button>
          <span class="amz-action-divider" aria-hidden="true">|</span>
          <button class="amz-action-link" data-action="share" data-id="${row.id}" type="button" aria-label="${escapeAttributeText(`Share: ${title}`)}">Share</button>
        </div>
      </div>
      <strong class="item-total">${money(row.quantity * row.price)}</strong>
    </article>
  `;
}

function renderSavedForLater() {
  const section = document.getElementById("savedForLaterSection");
  const list = document.getElementById("savedItemsList");
  if (!section || !list) return;

  const savedMap = loadSavedMap();
  const entries = Object.entries(savedMap).filter(([_, qty]) => Number(qty) > 0);

  if (entries.length === 0) {
    section.hidden = true;
    list.innerHTML = "";
    return;
  }

  section.hidden = false;
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();

  list.innerHTML = entries.map(([id, qty]) => {
    const product = getCatalogProduct(id);
    const name = product ? product.name : `Product #${id}`;
    const price = product ? product.price : 0;
    const image = product ? product.image : fallbackCatalogImage;
    const title = window.getLocalizedTitle ? window.getLocalizedTitle({ id, name }, currentLang) : name;
    const safeId = escapeAttributeText(id);
    const safeTitle = escapeAttributeText(title);
    const safeName = escapeAttributeText(name);
    const savedAria = escapeAttributeText(p100CartT("p100_saved_item_aria", "Saved item: {title}", { title }));
    const moveAria = escapeAttributeText(p100CartT("p100_move_to_cart_aria", "Move {title} to cart", { title }));

    return `
      <div class="amz-saved-card" data-id="${safeId}">
        <div class="amz-saved-thumb">
          <a href="product-detail.html?id=${encodeURIComponent(id)}" aria-label="${savedAria}">
            <img src="${escapeAttributeText(image || fallbackCatalogImage)}" alt="${safeName}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">
          </a>
        </div>
        <a class="amz-saved-title" href="product-detail.html?id=${encodeURIComponent(id)}" aria-label="${savedAria}">${safeTitle}</a>
        <div class="amz-saved-price">${money(price)}</div>
        <button class="amz-move-to-cart-btn" data-action="move-to-cart" data-id="${safeId}" type="button" data-i18n="move_to_cart" aria-label="${moveAria}">Move to cart</button>
        <button class="amz-saved-delete-btn" data-action="remove-saved" data-id="${safeId}" type="button" data-i18n="delete">Delete</button>
      </div>
    `;
  }).join("");
}

function syncHeaderCartCount() {
  const countEl = document.getElementById("cartCount") || document.querySelector(".nav-cart-count");
  const cartMap = loadCartMap();
  const total = Object.values(cartMap).reduce((sum, q) => sum + (Number(q) || 0), 0);
  if (countEl) {
    countEl.textContent = String(total);
  }
  if (typeof window.syncCartCount === "function") {
    window.syncCartCount();
  }
}

// Phase 58: full-page translation after a cart re-render is layout-heavy (it walks every
// [data-i18n] node against the theme CSS). Running it inline turned the initial paint into
// a ~17s blocking task on low-end hardware and tripped the 30s navigation budget. Coalesce
// all requests and run the pass in its own macrotask so the page can yield between frames.
let pendingTranslationFrame = 0;
let lastCheckoutButtonText = "";
function scheduleTranslationRefresh() {
  if (typeof window.applyFullPageTranslation !== "function") return;
  if (pendingTranslationFrame) return;
  const lang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  pendingTranslationFrame = setTimeout(() => {
    pendingTranslationFrame = 0;
    if (typeof window.applyFullPageTranslation === "function") {
      window.applyFullPageTranslation(lang);
    }
    // applyFullPageTranslation rewrites the static #checkoutBtn label from data-i18n and drops
    // the live "(n items)" suffix, so restore the count-aware label we rendered.
    if (checkoutBtn && lastCheckoutButtonText) {
      checkoutBtn.textContent = lastCheckoutButtonText;
    }
  }, 0);
}

function renderCart() {
  syncHeaderCartCount();
  syncOfflineSavedCartNotice();
  const rows = getCartRows();
  const breakdown = getPricingBreakdown(rows);
  const { itemCount, subtotal, shipping, tax, total, coupon } = breakdown;
  const reservation = getReservationState(rows);
  const deliverySlot = loadDeliverySlotState();

  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = window.EM_TRANSLATIONS?.[currentLang] || window.EM_TRANSLATIONS?.en || {};
  const subtotalLabel = t.cart_subtotal || "Subtotal";
  const itemsLabel = t.items || "items";
  const proceedLabel = t.proceed_to_buy || "Proceed to Buy";
  const isEmpty = rows.length === 0;

  // Phase 68: empty carts hide the unused buy box, delivery estimate, coupon and
  // order summary, and show recently viewed items in the 320px rail instead.
  if (document.body && document.body.classList) {
    document.body.classList.toggle("cart-is-empty", isEmpty);
    document.body.classList.toggle("cart-has-items", !isEmpty);
  }
  if (cartSummaryFilledEl) cartSummaryFilledEl.hidden = isEmpty;
  if (cartSummaryEmptyEl) cartSummaryEmptyEl.hidden = !isEmpty;
  const deliveryBox = document.getElementById("cartDeliveryBox");
  if (deliveryBox) deliveryBox.hidden = isEmpty;
  const couponBox = document.getElementById("cartCouponBox");
  if (couponBox) couponBox.hidden = isEmpty;
  const orderSummaryBlock = document.getElementById("orderSummaryBlock");
  if (orderSummaryBlock) orderSummaryBlock.hidden = isEmpty;
  const listingHead = document.getElementById("cartListingHead");
  if (listingHead) listingHead.hidden = isEmpty;
  const bottomSubtotal = document.getElementById("cartBottomSubtotal");
  if (bottomSubtotal) bottomSubtotal.hidden = isEmpty;
  const clearActions = document.getElementById("cartClearActions");
  if (clearActions) clearActions.hidden = isEmpty;

  cartMetaEl.textContent = `${itemCount} ${itemsLabel}`;
  summaryItemsEl.textContent = `${subtotalLabel} (${itemCount} ${itemsLabel}):`;
  subtotalEl.textContent = money(subtotal);
  shippingEl.textContent = money(shipping);
  taxEl.textContent = money(tax);
  totalEl.textContent = money(subtotal);
  orderTotalEl.textContent = money(total);

  const cartProductValueEl = document.getElementById("cartProductValue");
  if (cartProductValueEl) cartProductValueEl.textContent = money(breakdown.productValue || 0);
  const cartProtectionPlanRow = document.getElementById("cartProtectionPlanRow");
  const cartProtectionPlanValue = document.getElementById("cartProtectionPlanValue");
  if (cartProtectionPlanRow && cartProtectionPlanValue) {
    const showProtection = Number(breakdown.protectionPlanTotal || 0) > 0;
    cartProtectionPlanRow.hidden = !showProtection;
    cartProtectionPlanValue.textContent = money(breakdown.protectionPlanTotal || 0);
  }
  const cartCgstRow = document.getElementById("cartCgstRow");
  const cartSgstRow = document.getElementById("cartSgstRow");
  const cartIgstRow = document.getElementById("cartIgstRow");
  const cartCgstValue = document.getElementById("cartCgstValue");
  const cartSgstValue = document.getElementById("cartSgstValue");
  const cartIgstValue = document.getElementById("cartIgstValue");
  if (cartCgstValue) cartCgstValue.textContent = money(breakdown.cgst || 0);
  if (cartSgstValue) cartSgstValue.textContent = money(breakdown.sgst || 0);
  if (cartIgstValue) cartIgstValue.textContent = money(breakdown.igst || 0);
  if (cartCgstRow) cartCgstRow.hidden = false;
  if (cartSgstRow) cartSgstRow.hidden = false;
  if (cartIgstRow) cartIgstRow.hidden = !(Number(breakdown.igst || 0) > 0);
  checkoutBtn.textContent = `${proceedLabel} (${itemCount} ${itemsLabel})`;
  lastCheckoutButtonText = checkoutBtn.textContent;
  checkoutBtn.disabled = itemCount === 0;

  const cartTaxLabel = document.getElementById("cartTaxLabel");
  if (cartTaxLabel) {
    const gstPrefix = t.estimated_gst || "Estimated GST";
    cartTaxLabel.textContent = `${gstPrefix} (${breakdown.gstLabelSuffix || "18%"}):`;
  }
  const subtotalLabelEl = document.getElementById("subtotalLabel");
  if (subtotalLabelEl) {
    subtotalLabelEl.textContent = t.subtotal_excl_tax || "Subtotal (Excl. Tax)";
  }

  // Update listing bottom subtotal
  const cartBottomSubtotalLabel = document.getElementById("cartBottomSubtotalLabel");
  const cartBottomSubtotalValue = document.getElementById("cartBottomSubtotalValue");
  if (cartBottomSubtotalLabel) {
    cartBottomSubtotalLabel.textContent = `${subtotalLabel} (${itemCount} ${itemsLabel}):`;
  }
  if (cartBottomSubtotalValue) {
    cartBottomSubtotalValue.textContent = money(subtotal);
  }

  // Update Deselect All / Select All Button
  const toggleSelectAllBtn = document.getElementById("toggleSelectAllBtn");
  if (toggleSelectAllBtn) {
    const unselectedMap = loadUnselectedMap();
    const hasUnselected = rows.some((r) => unselectedMap[r.id]);
    if (hasUnselected) {
      toggleSelectAllBtn.textContent = t.select_all || "Select all items";
    } else {
      toggleSelectAllBtn.textContent = t.deselect_all_items || "Deselect all items";
    }
  }

  // Update Free Delivery Qualifier Bar
  const freeDeliveryBar = document.getElementById("freeDeliveryBar");
  const fdQualifiedMsg = document.getElementById("fdQualifiedMsg");
  const fdUnqualifiedMsg = document.getElementById("fdUnqualifiedMsg");
  const fdProgressBar = document.getElementById("fdProgressBar");
  const fdProgressText = document.getElementById("fdProgressText");
  const summaryFdQualifier = document.getElementById("summaryFdQualifier");

  const deliveryProgress = calculateFreeDeliveryProgress(subtotal);
  if (freeDeliveryBar) {
    if (rows.length === 0) {
      freeDeliveryBar.hidden = true;
      if (summaryFdQualifier) summaryFdQualifier.hidden = true;
    } else if (isPrimeActive() || deliveryProgress.qualifies) {
      freeDeliveryBar.hidden = false;
      if (fdQualifiedMsg) {
        fdQualifiedMsg.hidden = false;
        if (isPrimeActive()) {
          fdQualifiedMsg.innerHTML = '<span class="fd-tick" aria-hidden="true">✓</span> <span><strong>Prime Delivery:</strong> Your order qualifies for <strong>FREE Fast Delivery</strong></span>';
        }
      }
      if (fdUnqualifiedMsg) fdUnqualifiedMsg.hidden = true;
      if (summaryFdQualifier) summaryFdQualifier.hidden = false;
    } else {
      freeDeliveryBar.hidden = false;
      if (fdQualifiedMsg) fdQualifiedMsg.hidden = true;
      if (fdUnqualifiedMsg) fdUnqualifiedMsg.hidden = false;
      if (summaryFdQualifier) summaryFdQualifier.hidden = true;

      if (fdProgressBar) {
        fdProgressBar.style.width = `${deliveryProgress.percent}%`;
      }
      if (fdProgressText) {
        const template = t.add_more_for_free_delivery || "Add items worth ₹{amount} more for FREE Delivery.";
        fdProgressText.innerHTML = template.replace("{amount}", deliveryProgress.remaining.toLocaleString("en-IN"));
      }
    }
  }

  if (couponInput) {
    couponInput.value = coupon.code || "";
  }
  if (couponMessage) {
    couponMessage.textContent = coupon.message || "";
    couponMessage.classList.toggle("error", Boolean(coupon.code) && !coupon.valid);
  }
  if (discountRow && discountValue) {
    const showDiscount = Number(coupon.amount || 0) > 0;
    discountRow.hidden = !showDiscount;
    discountValue.textContent = `-${money(coupon.amount || 0)}`;
  }
  const exRow = document.getElementById("exchangeDiscountRow");
  const exVal = document.getElementById("exchangeDiscountValue");
  if (exRow && exVal) {
    const showEx = Number(breakdown.exchangeDiscount || 0) > 0;
    exRow.hidden = !showEx;
    exVal.textContent = `-${money(breakdown.exchangeDiscount || 0)}`;
  }
  if (removeCouponBtn) {
    removeCouponBtn.hidden = !coupon.code;
  }
  if (cartDeliveryEstimate) {
    cartDeliveryEstimate.textContent = deliverySlot?.label
      ? `Selected slot: ${deliverySlot.label}`
      : "Choose a slot at checkout for the earliest available delivery window.";
  }
  if (cartReservationMessage) {
    if (reservation.hasOutOfStock) {
      cartReservationMessage.textContent = "One or more items in your cart are currently out of stock. Update quantities before checkout.";
    } else if (reservation.hasLowStock) {
      cartReservationMessage.textContent = `Low stock items are only reserved until ${reservation.reservationUntil.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}.`;
    } else {
      cartReservationMessage.textContent = "Stock is available for the items currently in your cart.";
    }
  }

  if (isEmpty) {
    const emptyMsg = t.cart_empty || "Your ElectroMart Cart is empty.";
    const emptyDesc = t.p68_empty_cart_desc || "Check your Saved for later items below or discover great deals across all categories.";
    const shopDealsLabel = t.p68_shop_todays_deals || "Shop today's deals";
    const signInLabel = t.p68_sign_in_account || "Sign in to your account";
    const signUpLabel = t.p68_sign_up_now || "Sign up now";
    cartItemsEl.innerHTML = `
      <div class="amz-empty-cart-wrap amz-empty-cart-hero">
        <svg class="amz-empty-cart-img" viewBox="0 0 120 100" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
          <path d="M8 12h12l10 51a8 8 0 0 0 8 6h48a8 8 0 0 0 8-6l8-35H26" fill="none" stroke="#687078" stroke-linecap="round" stroke-linejoin="round" stroke-width="6" />
          <path d="M42 81a6 6 0 1 0 0 12 6 6 0 0 0 0-12Zm38 0a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z" fill="#687078" />
          <path d="M52 20h22m-11-11v22" stroke="#ffa41c" stroke-linecap="round" stroke-width="5" />
        </svg>
        <div class="amz-empty-cart-content">
          <h2 data-i18n="cart_empty">${escapeAttributeText(emptyMsg)}</h2>
          <p class="amz-empty-cart-desc" data-i18n="p68_empty_cart_desc">${escapeAttributeText(emptyDesc)}</p>
          <div class="amz-empty-cart-cta-row">
            <a href="todays-deals.html" class="amz-empty-deals-btn" id="emptyCartDealsBtn" data-i18n="p68_shop_todays_deals">${escapeAttributeText(shopDealsLabel)}</a>
            <a href="auth.html" class="amz-empty-signin-btn" id="emptyCartSignInBtn" data-i18n="p68_sign_in_account">${escapeAttributeText(signInLabel)}</a>
            <a href="auth.html?mode=signup" class="amz-empty-signup-btn" id="emptyCartSignUpBtn" data-i18n="p68_sign_up_now">${escapeAttributeText(signUpLabel)}</a>
          </div>
        </div>
      </div>
    `;
    renderSavedForLater();
    renderCartSupportRails(currentLang, true);
    scheduleTranslationRefresh();
    return;
  }

  cartItemsEl.innerHTML = rows.map((row) => cartItemCard(row, currentLang)).join("");
  renderSavedForLater();
  renderCartSupportRails(currentLang, false);

  scheduleTranslationRefresh();
}

window.renderCart = renderCart;
window.renderSavedForLater = renderSavedForLater;

function updateQuantity(productId, change) {
  const key = String(productId || "").trim();
  if (!key) {
    return;
  }

  const cartMap = loadCartMap();
  const current = Number(cartMap[key] || 0);
  const next = current + change;

  if (next <= 0) {
    delete cartMap[key];
    const unselectedMap = loadUnselectedMap();
    delete unselectedMap[key];
    saveUnselectedMap(unselectedMap);
  } else {
    cartMap[key] = next;
  }

  saveCartMap(cartMap);
  renderCart();
}

function setQuantity(productId, newQty) {
  const key = String(productId || "").trim();
  if (!key) return;

  const qty = parseInt(newQty, 10);
  const cartMap = loadCartMap();

  if (isNaN(qty) || qty <= 0) {
    delete cartMap[key];
    const unselectedMap = loadUnselectedMap();
    delete unselectedMap[key];
    saveUnselectedMap(unselectedMap);
  } else {
    cartMap[key] = qty;
  }

  saveCartMap(cartMap);
  renderCart();
}

function removeItem(productId) {
  const key = String(productId || "").trim();
  if (!key) {
    return;
  }

  const cartMap = loadCartMap();
  delete cartMap[key];
  saveCartMap(cartMap);

  const unselectedMap = loadUnselectedMap();
  delete unselectedMap[key];
  saveUnselectedMap(unselectedMap);

  try {
    const exCart = JSON.parse(localStorage.getItem("electromart_exchange_cart_v1") || "{}");
    if (exCart[key]) {
      if (exCart[key].quoteId) {
        sessionStorage.removeItem(`${EXCHANGE_IMEI_SESSION_PREFIX}${exCart[key].quoteId}`);
      }
      delete exCart[key];
      localStorage.setItem("electromart_exchange_cart_v1", JSON.stringify(exCart));
    }
  } catch (e) {}

  renderCart();
}

function saveForLater(productId) {
  const key = String(productId || "").trim();
  if (!key) return;

  const cartMap = loadCartMap();
  const qty = Number(cartMap[key] || 1);
  delete cartMap[key];
  saveCartMap(cartMap);

  const unselectedMap = loadUnselectedMap();
  delete unselectedMap[key];
  saveUnselectedMap(unselectedMap);

  const savedMap = loadSavedMap();
  savedMap[key] = (savedMap[key] || 0) + qty;
  saveSavedMap(savedMap);

  renderCart();
}

function moveToCart(productId) {
  const key = String(productId || "").trim();
  if (!key) return;

  const savedMap = loadSavedMap();
  const qty = Number(savedMap[key] || 1);
  delete savedMap[key];
  saveSavedMap(savedMap);

  const cartMap = loadCartMap();
  cartMap[key] = (cartMap[key] || 0) + qty;
  saveCartMap(cartMap);

  renderCart();
}

function removeSavedItem(productId) {
  const key = String(productId || "").trim();
  if (!key) return;

  const savedMap = loadSavedMap();
  delete savedMap[key];
  saveSavedMap(savedMap);

  renderSavedForLater();
}

// Global click delegation
document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) {
    return;
  }

  const action = button.getAttribute("data-action");
  const productId = String(button.getAttribute("data-id") || "").trim();
  if (!productId) {
    return;
  }

  if (action === "increase") {
    updateQuantity(productId, 1);
  } else if (action === "decrease") {
    updateQuantity(productId, -1);
  } else if (action === "qty-step") {
    const step = Number(button.getAttribute("data-step")) || 0;
    const row = getCartRows().find((item) => String(item.id) === productId);
    if (row && step) {
      const nextQty = Math.max(1, Math.min(10, Number(row.quantity || 1) + step));
      if (nextQty !== Number(row.quantity)) {
        setQuantity(productId, nextQty);
      }
    }
  } else if (action === "remove") {
    removeItem(productId);
  } else if (action === "remove-exchange") {
    try {
      const exCart = JSON.parse(localStorage.getItem("electromart_exchange_cart_v1") || "{}");
      delete exCart[productId];
      localStorage.setItem("electromart_exchange_cart_v1", JSON.stringify(exCart));
    } catch (e) {}
    renderCart();
  } else if (action === "remove-protection") {
    if (typeof window.setSelectedProtection === "function") window.setSelectedProtection(productId, null);
    renderCart();
  } else if (action === "save-for-later") {
    saveForLater(productId);
  } else if (action === "move-to-cart") {
    moveToCart(productId);
  } else if (action === "rail-add") {
    addRailProductToCart(productId);
  } else if (action === "remove-saved") {
    removeSavedItem(productId);
  } else if (action === "see-more") {
    const row = getCatalogProduct(productId);
    const cat = row?.category || "all";
    window.location.href = `products.html?category=${encodeURIComponent(cat)}`;
  } else if (action === "share") {
    const shareUrl = `${window.location.origin}${window.location.pathname.replace('cart.html', '')}product-detail.html?id=${encodeURIComponent(productId)}`;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        alert("Product link copied to clipboard!");
      }).catch(() => {});
    } else {
      prompt("Copy product link:", shareUrl);
    }
  }
});

// Change event delegation for Qty dropdown and Checkboxes
document.addEventListener("change", (event) => {
  const select = event.target.closest("select[data-action='change-qty']");
  if (select) {
    const productId = select.getAttribute("data-id");
    setQuantity(productId, select.value);
    return;
  }

  const checkbox = event.target.closest("input[data-action='toggle-select']");
  if (checkbox) {
    const productId = checkbox.getAttribute("data-id");
    const unselectedMap = loadUnselectedMap();
    if (checkbox.checked) {
      delete unselectedMap[String(productId)];
    } else {
      unselectedMap[String(productId)] = true;
    }
    saveUnselectedMap(unselectedMap);
    renderCart();
    return;
  }
});

// Deselect / Select all button
const toggleSelectAllBtn = document.getElementById("toggleSelectAllBtn");
if (toggleSelectAllBtn) {
  toggleSelectAllBtn.addEventListener("click", () => {
    const rows = getCartRows();
    const unselectedMap = loadUnselectedMap();
    const hasUnselected = rows.some((r) => unselectedMap[r.id]);

    if (hasUnselected) {
      // Select all
      rows.forEach((r) => {
        delete unselectedMap[r.id];
      });
    } else {
      // Deselect all
      rows.forEach((r) => {
        unselectedMap[r.id] = true;
      });
    }

    saveUnselectedMap(unselectedMap);
    renderCart();
  });
}

clearCartBtn.addEventListener("click", () => {
  saveCartMap({});
  saveUnselectedMap({});
  clearCouponState();
  try {
    localStorage.removeItem("electromart_exchange_cart_v1");
  } catch (e) {}
  renderCart();
});

checkoutBtn.addEventListener("click", () => {
  const rows = getCartRows().filter((r) => r.selected !== false);
  if (rows.length === 0) {
    return;
  }
  window.location.href = "checkout.html";
});

if (applyCouponBtn) {
  applyCouponBtn.addEventListener("click", async () => {
    const code = normalizeCouponCode(couponInput?.value || "");
    if (!code) {
      clearCouponState();
      renderCart();
      return;
    }
    const rows = getCartRows().filter((r) => r.selected !== false);
    const subtotal = rows.reduce((sum, row) => sum + row.price * row.quantity, 0);
    const shipping = rows.length > 0 ? (isPrimeActive() || subtotal >= 499 ? 0 : 19) : 0;
    const localCoupon = evaluateCoupon(code, subtotal, shipping);

    if (couponMessage) {
      couponMessage.textContent = "Checking promo code…";
      couponMessage.classList.remove("error");
    }
    applyCouponBtn.disabled = true;
    try {
      const server = await requestServerCouponValidation(code, rows, shipping);
      if (!server) {
        // Backend unreachable: keep the promo box usable with the local mirror.
        if (!localCoupon.valid) {
          if (couponMessage) {
            couponMessage.textContent = localCoupon.message;
            couponMessage.classList.add("error");
          }
          return;
        }
        saveCouponState({ code: localCoupon.code });
        renderCart();
        return;
      }

      if (server.valid !== true) {
        clearCouponState();
        renderCart();
        if (couponMessage) {
          couponMessage.textContent = server.message || "This promo code is not valid on ElectroMart.";
          couponMessage.classList.add("error");
        }
        return;
      }

      const appliedCode = normalizeCouponCode(
        server.couponCode || (server.coupon && server.coupon.code) || code
      );
      saveCouponState({
        code: appliedCode,
        serverDiscount: Number(server.discount || 0),
        serverSubtotal: Number(server.subtotal !== undefined ? server.subtotal : subtotal),
        serverShipping: Number(server.shipping !== undefined ? server.shipping : shipping),
        serverMessage: server.message || `${appliedCode} applied`
      });
      renderCart();
      if (couponMessage) {
        couponMessage.textContent = server.message || `${appliedCode} applied`;
        couponMessage.classList.remove("error");
      }
    } finally {
      applyCouponBtn.disabled = false;
    }
  });
}

if (viewAvailableCouponsBtn) {
  viewAvailableCouponsBtn.addEventListener("click", openAvailableCoupons);
}

if (closeAvailableCouponsBtn && availableCouponsDialog) {
  closeAvailableCouponsBtn.addEventListener("click", () => availableCouponsDialog.close());
  availableCouponsDialog.addEventListener("click", (event) => {
    if (event.target === availableCouponsDialog) availableCouponsDialog.close();
  });
}

if (removeCouponBtn) {
  removeCouponBtn.addEventListener("click", () => {
    clearCouponState();
    renderCart();
  });
}

// Re-render cart when Prime status changes in any tab or custom event
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (e) => {
    if (e.key === SAVED_STORAGE_KEY) {
      renderSavedForLater();
      return;
    }
    if (e.key === "electromart_auth_v1") {
      renderSavedForLater();
      renderCart();
      return;
    }
    if (e.key === CART_STORAGE_KEY || e.key === null || e.key === "electromart_prime_status_v1" || e.key === "electromart_delivery_pincode" || e.key === "electromart_protection_selection_v1" || e.key === "electromart_lang_v1" || e.key === "electromart_lang") {
      renderCart();
    }
  });

  window.addEventListener("electromart:auth-changed", () => {
    renderSavedForLater();
    renderCart();
  });

  window.addEventListener("electromart_prime_updated", () => {
    renderCart();
  });

  window.addEventListener("protection:updated", () => {
    renderCart();
  });

  window.addEventListener("online", syncOfflineSavedCartNotice);
  window.addEventListener("offline", syncOfflineSavedCartNotice);
}

// Phase 58: defer the first paint of the cart so parsing/DOMContentLoaded are not
// blocked by cart layout work (measured ~3.4s of render on low-end hardware).
if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => window.requestAnimationFrame(renderCart), { once: true });
  } else {
    window.requestAnimationFrame(renderCart);
  }
} else {
  renderCart();
}
