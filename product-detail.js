const CART_STORAGE_KEY = "electromart_cart_v1";
const CATALOG_STORAGE_KEY = "electromart_catalog_v1";
const AUTH_STORAGE_KEY = "electromart_auth_v1";
const BACK_IN_STOCK_REQUESTS_STORAGE_KEY = "electromart_back_in_stock_requests_v1";
const WISHLIST_STORAGE_KEY = "electromart_wishlist_v1";
const COMPARE_STORAGE_KEY = "electromart_compare_v1";
const RECENTLY_VIEWED_STORAGE_KEY = "electromart_recently_viewed_v1";
const PDP_EXCHANGE_IMEI_SESSION_PREFIX = "electromart_exchange_imei_v1:";
const API_BASE_URL = (() => {
  const { protocol, hostname, port } = window.location;
  if (protocol === "file:" || hostname === "localhost" || hostname === "127.0.0.1") {
    return "http://localhost:4000/api";
  }
  const origin = `${protocol}//${hostname}${port ? `:${port}` : ""}`;
  return `${origin}/api`;
})();

const products = [
  { id: 1, name: "AstraBook Pro 14", brand: "AstraTech", segment: "b2c", category: "laptop", price: 999, rating: 4.6, image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80" },
  { id: 2, name: "Nimbus Phone X", brand: "Nimbus", segment: "b2c", category: "mobile", price: 749, rating: 4.5, image: "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=80" },
  { id: 3, name: "Pulse ANC Headphones", brand: "PulseWave", segment: "b2c", category: "audio", price: 179, rating: 4.4, image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80" },
  { id: 4, name: "4K Smart Television", brand: "Nimbus", segment: "b2c", category: "accessory", price: 699, rating: 4.7, image: "https://images.unsplash.com/photo-1593784991095-a205069470b6?auto=format&fit=crop&w=900&q=80" },
  { id: 5, name: "Orbit Mechanical Keyboard", brand: "OrbitX", segment: "b2c", category: "accessory", price: 109, rating: 4.3, image: "https://images.unsplash.com/photo-1618384887929-16ec33fab9ef?auto=format&fit=crop&w=900&q=80" },
  { id: 6, name: "ZenPad Tablet 11", brand: "ZenPad", segment: "b2c", category: "mobile", price: 529, rating: 4.2, image: "https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?auto=format&fit=crop&w=900&q=80" },
  { id: 7, name: "Vector Gaming Laptop", brand: "Vector", segment: "b2c", category: "laptop", price: 1299, rating: 4.8, image: "https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=900&q=80" },
  { id: 8, name: "Echo Smart Speaker", brand: "EchoSphere", segment: "b2c", category: "audio", price: 89, rating: 4.1, image: "https://images.unsplash.com/photo-1589003077984-894e133dabab?auto=format&fit=crop&w=900&q=80" },
  { id: 9, name: "Office Laptop Bundle (10 Units)", brand: "AstraTech", segment: "b2b", category: "laptop", price: 8690, rating: 4.7, moq: 10, image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80" },
  { id: 10, name: "Retail Smartphone Pack (25 Units)", brand: "Nimbus", segment: "b2b", category: "mobile", price: 15499, rating: 4.5, moq: 25, image: "https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=900&q=80" },
  { id: 11, name: "Corporate Headset Case (50 Units)", brand: "PulseWave", segment: "b2b", category: "audio", price: 5399, rating: 4.4, moq: 50, image: "https://images.unsplash.com/photo-1583394838336-acd977736f90?auto=format&fit=crop&w=900&q=80" },
  { id: 12, name: "Accessory Mix Carton (100 Units)", brand: "OrbitX", segment: "b2b", category: "accessory", price: 4299, rating: 4.3, moq: 100, image: "https://images.unsplash.com/photo-1585386959984-a4155224a1ad?auto=format&fit=crop&w=900&q=80" },
  {
    id: "product_1772722039220",
    name: "Lenovo V15 G4 (2024)",
    brand: "Lenovo",
    segment: "b2c",
    category: "laptop",
    price: 36000,
    listPrice: 36000,
    rating: 0,
    moq: 0,
    image: "",
    description: "AMD Ryzen 5 7520U, 8GB RAM, 512GB SSD, AMD Radeon Graphics, DOS, 15.6-inch FHD, Arctic Grey, 1.57 kg",
    keywords: ["lenovo", "laptop", "business laptop", "ryzen 5"],
    sku: "LENOVO-V15-G4-2024",
    status: "active",
    fulfillment: "fbm",
    featured: false,
    stock: 1,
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

const desktopProducts = [
  { id: 101, name: "Titan Office Tower i5", brand: "Titan", segment: "b2c", category: "computer", price: 899, rating: 4.4, image: "https://images.unsplash.com/photo-1591488320449-011701bb6704?auto=format&fit=crop&w=900&q=80" },
  { id: 102, name: "Vortex Gaming Rig Ryzen 7", brand: "Vortex", segment: "b2c", category: "computer", price: 1699, rating: 4.8, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: 103, name: "Creator Studio Workstation", brand: "Creator", segment: "b2c", category: "computer", price: 1999, rating: 4.7, image: "https://images.unsplash.com/photo-1593640495253-23196b27a87f?auto=format&fit=crop&w=900&q=80" },
  { id: 104, name: "Business Desktop Bundle (5 Units)", brand: "Titan", segment: "b2b", category: "computer", price: 4299, rating: 4.5, moq: 5, image: "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=900&q=80" },
  { id: 105, name: "Retail Gaming Pack (3 Units)", brand: "Vortex", segment: "b2b", category: "computer", price: 4799, rating: 4.6, moq: 3, image: "https://images.unsplash.com/photo-1547082299-de196ea013d6?auto=format&fit=crop&w=900&q=80" }
];

const printerProducts = [
  { id: 201, name: "Epson EcoTank L3250", brand: "Epson", segment: "b2c", category: "printer", price: 15999, rating: 4.5, image: "https://images.unsplash.com/photo-1612817159949-195b6eb9e31a?auto=format&fit=crop&w=900&q=80" },
  { id: 202, name: "HP LaserJet Pro MFP 4104", brand: "HP", segment: "b2c", category: "printer", price: 28999, rating: 4.7, image: "https://images.unsplash.com/photo-1622434641406-a158123450f9?auto=format&fit=crop&w=900&q=80" },
  { id: 203, name: "Canon PIXMA G3770 All-in-One", brand: "Canon", segment: "b2c", category: "printer", price: 18499, rating: 4.4, image: "https://images.unsplash.com/photo-1612815154858-60aa4c59eaa6?auto=format&fit=crop&w=900&q=80" },
  { id: 204, name: "Brother HL-L5100DN Office Pack (5 Units)", brand: "Brother", segment: "b2b", category: "printer", price: 124999, rating: 4.6, moq: 5, image: "https://images.unsplash.com/photo-1612810806695-30f7a8258391?auto=format&fit=crop&w=900&q=80" },
  { id: 205, name: "Zebra ZD230 Thermal Label Printer", brand: "Zebra", segment: "b2b", category: "printer", price: 47999, rating: 4.5, moq: 3, image: "https://images.unsplash.com/photo-1622434641406-a158123450f9?auto=format&fit=crop&w=900&q=80" }
];

const allProducts = [...products, ...desktopProducts, ...printerProducts];

const specMap = {
  laptop: ["High performance processor", "SSD storage", "Long battery life"],
  mobile: ["AMOLED display", "Fast charging", "Multi-camera setup"],
  audio: ["Bluetooth 5.2", "Deep bass", "Low-latency mode"],
  accessory: ["Durable build", "Warranty included", "Universal compatibility"],
  computer: ["Tower form factor", "Upgradeable components", "Business and gaming ready"],
  printer: ["High-yield print output", "USB and wireless connectivity", "Suitable for home and office"]
};

const productDetail = document.getElementById("productDetail");
const missingState = document.getElementById("missingState");
const recentlyViewedDetailSection = document.getElementById("recentlyViewedDetailSection");
const recentlyViewedDetailGrid = document.getElementById("recentlyViewedDetailGrid");
const productImage = document.getElementById("productImage");
const productImageStage = document.getElementById("productImageStage");
const imageZoomLens = document.getElementById("imageZoomLens");
const productVideo = document.getElementById("productVideo");
const mediaThumbRail = document.getElementById("mediaThumbRail");
const imageZoomPane = document.getElementById("imageZoomPane");
const fullscreenViewer = document.getElementById("fullscreenViewer");
const fullscreenCloseBtn = document.getElementById("fullscreenCloseBtn");
const fullscreenImage = document.getElementById("fullscreenImage");
const fullscreenVideo = document.getElementById("fullscreenVideo");
const fullscreenThumbs = document.getElementById("fullscreenThumbs");
const fullscreenTitle = document.getElementById("fullscreenTitle");
const fsTabVideos = document.getElementById("fsTabVideos");
const fsTabImages = document.getElementById("fsTabImages");
const fsZoomInBtn = document.getElementById("fsZoomInBtn");
const fsZoomOutBtn = document.getElementById("fsZoomOutBtn");
const fsThumbUpBtn = document.getElementById("fsThumbUpBtn");
const fsThumbDownBtn = document.getElementById("fsThumbDownBtn");

// Phase 102: i18n helper for PDP image/zoom/fullscreen labels.
function pdpT(key, fallback) {
  const t = getPdpTranslations ? getPdpTranslations() : {};
  return t[key] || fallback;
}

// Wire accessible labels for image zoom and fullscreen controls.
function wirePdpImageA11y() {
  if (productImageStage) {
    productImageStage.setAttribute("aria-label", pdpT("p102_click_to_zoom", "Click to zoom"));
    productImageStage.setAttribute("aria-roledescription", "image stage");
  }
  if (imageZoomLens) {
    imageZoomLens.setAttribute("aria-label", pdpT("p102_click_to_zoom", "Click to zoom"));
    imageZoomLens.setAttribute("aria-hidden", "false");
  }
  if (imageZoomPane) {
    imageZoomPane.setAttribute("aria-label", pdpT("p102_full_screen", "Full screen zoom"));
    imageZoomPane.setAttribute("aria-roledescription", "zoom pane");
  }
  if (fullscreenCloseBtn) {
    fullscreenCloseBtn.setAttribute("aria-label", pdpT("p102_full_screen", "Close viewer"));
  }
  if (fsZoomInBtn) {
    fsZoomInBtn.setAttribute("aria-label", pdpT("p102_zoom_in", "Zoom in"));
  }
  if (fsZoomOutBtn) {
    fsZoomOutBtn.setAttribute("aria-label", pdpT("p102_zoom_out", "Zoom out"));
  }
  if (fsThumbUpBtn) {
    fsThumbUpBtn.setAttribute("aria-label", pdpT("p102_zoom_in", "Scroll thumbnails up"));
  }
  if (fsThumbDownBtn) {
    fsThumbDownBtn.setAttribute("aria-label", pdpT("p102_zoom_out", "Scroll thumbnails down"));
  }
}
const productName = document.getElementById("productName");
const productBrand = document.getElementById("productBrand");
const productRating = document.getElementById("productRating");
const productPrice = document.getElementById("productPrice");
const productListPrice = document.getElementById("productListPrice");
const productDealMeta = document.getElementById("productDealMeta");
const productSegment = document.getElementById("productSegment");
const productStockMeta = document.getElementById("productStockMeta");
const productKeywordLine = document.getElementById("productKeywordLine");
const productDescription = document.getElementById("productDescription");
const productSpecs = document.getElementById("productSpecs");
const addToCartBtn = document.getElementById("addToCartBtn");
const wishlistBtn = document.getElementById("saveWishlistBtn") || document.getElementById("wishlistBtn");
const saveWishlistBtn = wishlistBtn;
const compareBtn = document.getElementById("compareBtn");
const cartCount = document.getElementById("cartCount");
const crumbName = document.getElementById("crumbName");
const brandStoreLink = document.getElementById("brandStoreLink");
const buyBoxPrice = document.getElementById("buyBoxPrice");
const buyBoxMrp = document.getElementById("buyBoxMrp");
const buyBoxSavings = document.getElementById("buyBoxSavings");
const deliveryText = document.getElementById("deliveryText");
const availabilityText = document.getElementById("availabilityText");
const qtySelect = document.getElementById("qtySelect");
const pdpLiveStreamCallout = document.getElementById("pdpLiveStreamCallout");
const pdpLiveStreamStatus = document.getElementById("pdpLiveStreamStatus");
const pdpWatchLiveBtn = document.getElementById("pdpWatchLiveBtn");
const backInStockPanel = document.getElementById("backInStockPanel");
const backInStockForm = document.getElementById("backInStockForm");
const backInStockEmailInput = document.getElementById("backInStockEmailInput");
const backInStockNameInput = document.getElementById("backInStockNameInput");
const backInStockQtyInput = document.getElementById("backInStockQtyInput");
const backInStockSubmitBtn = document.getElementById("backInStockSubmitBtn");
const backInStockMessage = document.getElementById("backInStockMessage");
const priceDropAlertForm = document.getElementById("priceDropAlertForm");
const priceDropTargetInput = document.getElementById("priceDropTargetInput");
const priceDropSubscribeBtn = document.getElementById("priceDropSubscribeBtn");
const priceDropMessage = document.getElementById("priceDropMessage");
const relatedBlock = document.getElementById("relatedBlock");
const relatedGrid = document.getElementById("relatedGrid");
const offersBlock = document.getElementById("offersBlock");
const offersGrid = document.getElementById("offersGrid");
const servicesBlock = document.getElementById("servicesBlock");
const serviceDeliveryText = document.getElementById("serviceDeliveryText");
const serviceReturnText = document.getElementById("serviceReturnText");
const serviceWarrantyText = document.getElementById("serviceWarrantyText");
const serviceSellerText = document.getElementById("serviceSellerText");
const reviewsBlock = document.getElementById("reviewsBlock");
const reviewHeadline = document.getElementById("reviewHeadline");
const reviewBars = document.getElementById("reviewBars");
const qaBlock = document.getElementById("qaBlock");
const qaList = document.getElementById("qaList");
const detailInfoTable = document.getElementById("detailInfoTable");
const infoSku = document.getElementById("infoSku");
const infoBrand = document.getElementById("infoBrand");
const infoCategory = document.getElementById("infoCategory");
const infoSegment = document.getElementById("infoSegment");
const infoPrice = document.getElementById("infoPrice");
const infoListPrice = document.getElementById("infoListPrice");
const infoStock = document.getElementById("infoStock");
const infoStatus = document.getElementById("infoStatus");
const infoFulfillment = document.getElementById("infoFulfillment");
const infoMoq = document.getElementById("infoMoq");
const infoFeatured = document.getElementById("infoFeatured");
const infoKeywords = document.getElementById("infoKeywords");
const infoRating = document.getElementById("infoRating");
const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2
});
let zoomSourceImage = "";
let zoomBound = false;
let zoomPaneScale = 220;
let currentMediaItems = [];
let currentMediaIndex = 0;
let pinchScale = 1;
let pinchStartDistance = 0;
let pinchStartScale = 1;
let fsMediaFilter = "images";
let fsZoomScale = 1;
let failedMediaIndexes = new Set();
let currentProductRecord = null;
let apiCatalogProducts = [];
let catalogProductsFetchPromise = null;
const FALLBACK_IMAGE_URL = "./product-placeholder.svg";
const PDP_FINANCE_TENURES = [3, 6, 9, 12];
const PDP_FAST_DELIVERY_PREFIXES = new Set(["11", "30", "38", "40", "41", "50", "56", "60", "80"]);
const PDP_CONVERSION_UTILS = Object.freeze({
  isValidPincode(value) {
    return /^[1-9]\d{5}$/.test(String(value == null ? "" : value).trim());
  },
  estimateDelivery(pincode, today = new Date()) {
    const normalized = String(pincode == null ? "" : pincode).trim();
    if (!this.isValidPincode(normalized)) return null;
    const days = PDP_FAST_DELIVERY_PREFIXES.has(normalized.slice(0, 2))
      ? 1
      : 2 + (Number(normalized[5]) % 3);
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    date.setDate(date.getDate() + days);
    return { days, date };
  },
  getDeliveryServiceability(pincode, today = new Date()) {
    const normalized = String(pincode == null ? "" : pincode).trim();
    if (!this.isValidPincode(normalized)) {
      return { valid: false, serviceable: false, days: 0, date: null, expressEligible: false, codEligible: false };
    }
    const expressEligible = PDP_FAST_DELIVERY_PREFIXES.has(normalized.slice(0, 2));
    const days = expressEligible ? 1 : 2 + (Number(normalized[5]) % 3);
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    date.setDate(date.getDate() + days);
    return { valid: true, serviceable: true, days, date, expressEligible, codEligible: true };
  },
  calculateBundleTotals(items) {
    return (Array.isArray(items) ? items : []).reduce((totals, item) => {
      const price = Math.max(0, Number(item && item.price) || 0);
      const listPrice = Math.max(price, Number(item && (item.listPrice || item.mrp)) || price);
      totals.totalPrice += price;
      totals.totalSavings += listPrice - price;
      return totals;
    }, { totalPrice: 0, totalSavings: 0 });
  }
});
window.ElectroMart = window.ElectroMart || {};
window.ElectroMart.PdpConversion = PDP_CONVERSION_UTILS;

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
function escapeAttribute(value) {
  return escapeHtml(value).replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function renderStarCharacters(rating) {
  const r = Math.max(0, Math.min(5, Number(rating || 0)));
  const full = Math.floor(r);
  const half = r - full >= 0.25 && r - full < 0.75 ? 1 : 0;
  const roundedFull = r - full >= 0.75 ? full + 1 : full;
  const empty = 5 - roundedFull - half;
  return "\u2605".repeat(roundedFull) + (half ? "\u25D0" : "") + "\u2606".repeat(Math.max(0, empty));
}

const EM_LIGHTNING_DEALS_MAP = {
  "1": { id: 1, name: "AstraBook Pro 14", status: "live", stockClaimed: 45, stockTotal: 100 },
  "2": { id: 2, name: "Nimbus Phone X", status: "live", stockClaimed: 88, stockTotal: 100 },
  "3": { id: 3, name: "Pulse ANC Headphones", status: "live", stockClaimed: 62, stockTotal: 100 },
  "5": { id: 5, name: "Orbit Mechanical Keyboard", status: "live", stockClaimed: 78, stockTotal: 100 },
  "7": { id: 7, name: "Vector Gaming Laptop", status: "live", stockClaimed: 35, stockTotal: 100 },
  "8": { id: 8, name: "Echo Smart Speaker", status: "waitlist", stockClaimed: 50, stockTotal: 50 },
  "4": { id: 4, name: "Apex 4K Ultra Monitor", status: "upcoming", dropSlot: "1h" },
  "6": { id: 6, name: "Nova Wireless Pro Gaming Mouse", status: "upcoming", dropSlot: "3h" },
  "9": { id: 9, name: "HyperDrive 1TB NVMe Gen4 SSD", status: "upcoming", dropSlot: "tomorrow" }
};

function getPdpLightningDeal(product) {
  if (!product) return null;
  if (typeof window !== "undefined" && typeof window.getLightningDealForProduct === "function") {
    const deal = window.getLightningDealForProduct(product.id);
    if (deal) return deal;
  }
  const key = String(product.id || "").trim();
  if (EM_LIGHTNING_DEALS_MAP[key]) {
    return EM_LIGHTNING_DEALS_MAP[key];
  }
  return null;
}

function formatPdpCountdown(ms) {
  if (ms <= 0) return "Expired";
  const totalSeconds = Math.floor(ms / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${hours}h ${minutes}m ${seconds}s`;
}

function startPdpLightningTimer(deal, t) {
  if (typeof window === "undefined") return;
  if (window._emPdpTimerInterval) {
    clearInterval(window._emPdpTimerInterval);
    window._emPdpTimerInterval = null;
  }
  const timerEl = document.getElementById("pdpLightningTimer");
  if (!timerEl) return;

  const isUpcoming = deal.status === "upcoming";
  const targetTime = isUpcoming
    ? (deal.startTime || (Date.now() + 2 * 60 * 60 * 1000))
    : (deal._expiry || (Date.now() + 6 * 60 * 60 * 1000));

  const update = () => {
    const remaining = targetTime - Date.now();
    if (remaining <= 0) {
      timerEl.textContent = (t && t.deal_expired) ? t.deal_expired : "Expired";
      if (window._emPdpTimerInterval) {
        clearInterval(window._emPdpTimerInterval);
        window._emPdpTimerInterval = null;
      }
    } else {
      timerEl.textContent = formatPdpCountdown(remaining);
    }
  };

  update();
  window._emPdpTimerInterval = setInterval(update, 1000);
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("pagehide", () => {
    if (window._emPdpTimerInterval) {
      clearInterval(window._emPdpTimerInterval);
      window._emPdpTimerInterval = null;
    }
  });
}

function renderAmazonPrice(product, priceVal, listPriceVal, discountVal, trans) {
  if (!product) return;
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = trans || ((window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : {});
  
  const price = priceVal != null ? Number(priceVal) : Number(product.price || 0);
  const listPrice = listPriceVal != null ? Number(listPriceVal) : Number(product.listPrice || product.mrp || product.price || 0);
  const discount = discountVal != null ? Number(discountVal) : (listPrice > price ? Math.round(((listPrice - price) / listPrice) * 100) : 0);

  // 1. Deal Badge (Lightning Deal)
  const dealBadge = document.getElementById("dealBadgePill") || document.querySelector(".deal-badge-pill");
  if (dealBadge) {
    if (discount > 0 || product.featured) {
      dealBadge.textContent = t.lightning_deal || "लाइटनिंग डील";
      dealBadge.style.display = "inline-block";
    } else {
      dealBadge.style.display = "none";
    }
  }

  // 2. Discount percentage (-33% / -20% in bold red)
  const discountEl = document.getElementById("productDiscountPercent");
  if (discountEl) {
    if (discount > 0) {
      discountEl.textContent = `-${discount}%`;
      discountEl.style.display = "inline";
    } else {
      discountEl.style.display = "none";
    }
  }

  // 3. Main price and optional fraction
  const mainPriceEl = document.getElementById("productMainPrice");
  if (mainPriceEl) {
    mainPriceEl.textContent = Math.floor(price).toLocaleString("en-IN");
  }

  const fractionEl = document.getElementById("productPriceFraction") || document.querySelector(".price-fraction");
  if (fractionEl) {
    const fraction = price % 1 !== 0 ? (price % 1).toFixed(2).slice(2) : "";
    fractionEl.textContent = fraction;
  }

  // 4. MRP strikethrough & Tax inclusive
  const mrpEl = document.getElementById("productMrpPrice");
  const mrpTaxRow = document.getElementById("mrpTaxRow") || document.querySelector(".mrp-tax-row");
  if (mrpEl) {
    if (listPrice > price) {
      mrpEl.textContent = `₹${Math.floor(listPrice).toLocaleString("en-IN")}`;
      mrpEl.style.display = "inline";
      if (mrpTaxRow) {
        const mrpLabel = mrpTaxRow.querySelector(".mrp-label");
        if (mrpLabel) mrpLabel.style.display = "inline";
      }
    } else {
      mrpEl.style.display = "none";
      if (mrpTaxRow) {
        const mrpLabel = mrpTaxRow.querySelector(".mrp-label");
        if (mrpLabel) mrpLabel.style.display = "none";
      }
    }
  }

  const taxInclusive = document.querySelector(".tax-inclusive");
  if (taxInclusive) {
    taxInclusive.textContent = t.inclusive_all_taxes || "सभी टैक्स सहित";
  }

  // 5. Phase 22: PDP Lightning Deal Box Sync
  const pdpBox = document.getElementById("pdpLightningDealBox");
  if (pdpBox) {
    const deal = getPdpLightningDeal(product);
    if (deal) {
      pdpBox.style.display = "block";
      const timerLabel = document.getElementById("pdpLightningTimerLabel");
      if (timerLabel) {
        timerLabel.textContent = deal.status === "upcoming" ? (t.drop_starts_in || "Drop starts in:") : (t.ends_in || "Ends in:");
      }

      let progress = 0;
      if (deal.stockTotal && deal.stockClaimed != null) {
        progress = Math.min(100, Math.round((Number(deal.stockClaimed) / Number(deal.stockTotal)) * 100));
      } else {
        progress = 45;
      }

      const progressFill = document.getElementById("pdpLightningProgressFill");
      const progressText = document.getElementById("pdpLightningProgressText");
      const urgencyEl = document.getElementById("pdpLightningUrgency");

      if (progressFill) {
        progressFill.style.width = `${progress}%`;
        if (progressFill.classList) {
          progressFill.classList.remove("urgent", "full");
          if (progress >= 100) {
            progressFill.classList.add("full");
          } else if (progress >= 75) {
            progressFill.classList.add("urgent");
          }
        }
      }

      if (progressText) {
        if (progress >= 100) {
          progressText.textContent = t.waitlist_available || "100% Claimed - Waitlist Available";
        } else {
          progressText.textContent = `${progress}% ${t.claimed || "claimed"}`;
        }
      }

      if (urgencyEl) {
        if (progress >= 75 && progress < 100) {
          urgencyEl.innerHTML = `🔥 <strong>${t.claimed_hurry || "Hurry, deal ends soon!"}</strong>`;
          urgencyEl.style.display = "block";
        } else {
          urgencyEl.innerHTML = "";
          urgencyEl.style.display = "none";
        }
      }

      startPdpLightningTimer(deal, t);
    } else {
      pdpBox.style.display = "none";
      if (window._emPdpTimerInterval) {
        clearInterval(window._emPdpTimerInterval);
        window._emPdpTimerInterval = null;
      }
    }
  }
}
window.renderAmazonPrice = renderAmazonPrice;

function renderOffers(price, listPrice, category) {
  if (!offersBlock || !offersGrid) {
    return;
  }
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : {};
  const savings = Math.max(0, Number(listPrice) - Number(price));
  const offers = [
    {
      key: "sub_bank_offer",
      title: t.sub_bank_offer || "Bank Offer",
      badge: "14 offers >",
      descKey: "partner_card_cashback",
      text: t.bank_offer_detail || (savings > 0
        ? `Upto ₹1,500.00 discount on select Credit Cards on orders above ${money(Math.max(1999, price))}.`
        : "Flat 5% cashback with selected credit cards.")
    },
    {
      key: "sub_no_cost_emi",
      title: t.sub_no_cost_emi || "No Cost EMI",
      badge: "1 offer >",
      descKey: "no_cost_emi_subtext",
      text: t.no_cost_emi_detail || (t.no_cost_emi_subtext || `Avail No Cost EMI on select cards for orders above ₹3,000.`)
    },
    {
      key: "sub_partner_offer",
      title: t.sub_partner_offer || "Partner Offer",
      badge: "1 offer >",
      descKey: "partner_offer_subtext",
      text: t.partner_offer_detail || (t.partner_offer_subtext || "GST invoice available and save up to 28% on business purchases.")
    },
    {
      key: "sub_exchange_offer",
      title: t.sub_exchange_offer || "Exchange Offer",
      badge: "Save more >",
      descKey: "exchange_offer_subtext",
      text: t.exchange_offer_subtext || `Exchange your old ${category} and get up to ${money(Math.round(price * 0.18))} off.`
    }
  ];
  offersGrid.innerHTML = offers.map((item) => `
    <article class="offer-item amazon-offer-card">
      <div class="offer-card-top">
        <h3 data-i18n="${item.key}" class="offer-card-title">${escapeHtml(item.title)}</h3>
      </div>
      <p data-i18n="${item.descKey}" class="offer-card-desc">${escapeHtml(item.text)}</p>
      <span class="offer-card-link">${item.badge}</span>
    </article>
  `).join("");
  offersBlock.hidden = false;
}

function renderServices(product, isInStock) {
  if (!servicesBlock || !serviceDeliveryText || !serviceReturnText || !serviceWarrantyText || !serviceSellerText) {
    return;
  }
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : {};
  const categoryFamily = getProductCategoryFamily(product);

  const deliveryH3 = servicesBlock.querySelector('[data-i18n="sub_delivery"]') || servicesBlock.querySelectorAll(".service-item h3")[0];
  const returnsH3 = servicesBlock.querySelector('[data-i18n="sub_returns"]') || servicesBlock.querySelectorAll(".service-item h3")[1];
  const warrantyH3 = servicesBlock.querySelector('[data-i18n="sub_warranty"]') || servicesBlock.querySelectorAll(".service-item h3")[2];
  const sellerH3 = servicesBlock.querySelector('[data-i18n="sub_seller"]') || servicesBlock.querySelectorAll(".service-item h3")[3];

  if (deliveryH3) deliveryH3.textContent = t.sub_delivery || "Delivery";
  if (returnsH3) returnsH3.textContent = t.sub_returns || "Returns";
  if (warrantyH3) warrantyH3.textContent = t.sub_warranty || "Warranty";
  if (sellerH3) sellerH3.textContent = t.sub_seller || "Seller";

  serviceDeliveryText.textContent = isInStock
    ? (t.free_delivery_subtext || "FREE delivery by tomorrow in select cities.")
    : (t.delivery_date_after_stock || "Delivery date will be shown after stock update.");
  serviceDeliveryText.setAttribute("data-i18n", "free_delivery_subtext");

  serviceReturnText.textContent = t.return_subtext || "7 दिनों में आसान रिप्लेसमेंट";
  serviceReturnText.setAttribute("data-i18n", "return_subtext");

  serviceWarrantyText.textContent = (categoryFamily === "laptop" || categoryFamily === "computer")
    ? (t.warranty_1yr_subtext || t.warranty_subtext || "1 Year manufacturer warranty + service center support.")
    : (t.warranty_std_subtext || "6 Months to 1 Year standard brand warranty.");
  serviceWarrantyText.setAttribute("data-i18n", "warranty_subtext");

  serviceSellerText.textContent = `${product.brand ? product.brand + " " : ""}${t.seller_subtext || "अधिकृत विक्रेता एवं जीएसटी चालान उपलब्ध"}`;
  serviceSellerText.setAttribute("data-i18n", "seller_subtext");
  servicesBlock.hidden = false;
}

let activeReviewStarFilter = null;
let activeReviewSort = "top";
let activeReviewVerifiedOnly = false;
const REVIEW_HELPFUL_STORAGE_KEY = "electromart_review_helpful_v1";
const REVIEW_LOCAL_STORAGE_KEY = "electromart_reviews_v1";

function sanitizeReviewInput(value, max) {
  return String(value || "")
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/javascript\s*:/gi, "")
    .replace(/\bon[a-z]+\s*=/gi, "")
    .replace(/[<>]/g, "")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, max);
}

function loadReviewHelpfulState() {
  try {
    const raw = localStorage.getItem(REVIEW_HELPFUL_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (_) {
    return {};
  }
}

function saveReviewHelpfulState(state) {
  try {
    localStorage.setItem(REVIEW_HELPFUL_STORAGE_KEY, JSON.stringify(state || {}));
  } catch (_) {}
}

function readLocalReviews() {
  try {
    const raw = localStorage.getItem(REVIEW_LOCAL_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveLocalReview(product, payload) {
  const currentUser = (() => {
    try {
      const auth = JSON.parse(localStorage.getItem("electromart_auth_v1") || "{}");
      return sanitizeReviewInput(auth.name || auth.fullName || auth.user?.name || "", 80) || "ElectroMart Customer";
    } catch (_) {
      return "ElectroMart Customer";
    }
  })();
  const entry = {
    id: "local_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8),
    productId: String(product && product.id || ""),
    reviewerName: currentUser,
    rating: Number(payload.rating),
    headline: sanitizeReviewInput(payload.headline, 120),
    title: sanitizeReviewInput(payload.headline, 120),
    text: sanitizeReviewInput(payload.text, 5000),
    comment: sanitizeReviewInput(payload.text, 5000),
    verifiedPurchase: false,
    helpfulCount: 0,
    createdAt: new Date().toISOString()
  };
  const list = readLocalReviews();
  list.push(entry);
  try {
    localStorage.setItem(REVIEW_LOCAL_STORAGE_KEY, JSON.stringify(list));
  } catch (_) {}
  return entry;
}

function setReviewFilterChipStates() {
  const chipList = typeof document.querySelectorAll === "function"
    ? document.querySelectorAll("#reviewFilterChips .review-filter-chip")
    : [];
  if (!chipList || typeof chipList.forEach !== "function") return;
  chipList.forEach((chip) => {
    if (!chip || typeof chip.getAttribute !== "function") return;
    if (!chip.classList || typeof chip.classList.toggle !== "function") return;
    if (typeof chip.setAttribute !== "function") return;
    const value = chip.getAttribute("data-review-filter");
    const isAll = value === "all" && activeReviewStarFilter === null && !activeReviewVerifiedOnly;
    const isVerified = value === "verified" && activeReviewVerifiedOnly;
    const isStar = value !== "all" && value !== "verified" && activeReviewStarFilter === Number(value);
    const active = isAll || isVerified || isStar;
    chip.classList.toggle("review-filter-chip-active", active);
    chip.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function renderReviewSummary(product, serverPayload = null, skipHydrate = false) {
  if (!reviewsBlock || !reviewHeadline || !reviewBars) {
    return;
  }
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : (window.EM_TRANSLATIONS ? window.EM_TRANSLATIONS.en : {});

  const writeReviewBtn = document.querySelector(".amazon-btn-write-review");
  const writeReviewForm = document.getElementById("pdpWriteReviewForm");
  const writeReviewStatus = document.getElementById("pdpReviewFormStatus");
  const cancelReviewBtn = document.getElementById("pdpCancelReviewBtn");
  const closeWriteReviewForm = () => {
    if (writeReviewForm) writeReviewForm.hidden = true;
    if (writeReviewBtn) writeReviewBtn.setAttribute("aria-expanded", "false");
  };
  if (writeReviewBtn) {
    writeReviewBtn.onclick = () => {
      if (writeReviewForm) {
        writeReviewForm.hidden = !writeReviewForm.hidden;
        writeReviewBtn.setAttribute("aria-expanded", writeReviewForm.hidden ? "false" : "true");
        if (!writeReviewForm.hidden) {
          const headlineField = document.getElementById("pdpReviewHeadline");
          if (headlineField && typeof headlineField.focus === "function") headlineField.focus();
        }
      } else {
        window.location.href = `review.html?productId=${encodeURIComponent(product.id)}`;
      }
    };
  }
  if (cancelReviewBtn && writeReviewForm) {
    cancelReviewBtn.onclick = () => {
      closeWriteReviewForm();
      if (writeReviewStatus) writeReviewStatus.textContent = "";
    };
  }
  if (writeReviewForm) {
    writeReviewForm.onsubmit = async (event) => {
      if (event && typeof event.preventDefault === "function") event.preventDefault();
      const ratingField = document.getElementById("pdpReviewRating");
      const headlineField = document.getElementById("pdpReviewHeadline");
      const textField = document.getElementById("pdpReviewText");
      const rating = Number(ratingField && ratingField.value);
      const headline = sanitizeReviewInput(headlineField && headlineField.value, 120);
      const text = sanitizeReviewInput(textField && textField.value, 5000);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !headline || !text) {
        if (writeReviewStatus) {
          writeReviewStatus.textContent = t.p99_review_validation || "Select a rating and enter a headline and review.";
        }
        return;
      }
      const sanitized = { rating, headline, text };
      let posted = false;
      const token = window.ElectroMartAuth && typeof window.ElectroMartAuth.getToken === "function"
        ? window.ElectroMartAuth.getToken()
        : "";
      if (token && window.ElectroMart?.Reviews) {
        try {
          await window.ElectroMart.Reviews.submit(product.id, sanitized);
          posted = true;
        } catch (_) {
          posted = false;
        }
      }
      if (ratingField) ratingField.value = "5";
      if (headlineField) headlineField.value = "";
      if (textField) textField.value = "";
      closeWriteReviewForm();
      if (posted) {
        if (writeReviewStatus) writeReviewStatus.textContent = t.p99_review_submitted || "Thanks! Your review has been posted.";
        await refreshServerReviews(product);
      } else {
        saveLocalReview(product, sanitized);
        activeReviewStarFilter = null;
        activeReviewVerifiedOnly = false;
        renderReviewSummary(product, null, true);
        if (writeReviewStatus) writeReviewStatus.textContent = t.p99_review_saved_local || "Review saved on this device.";
      }
    };
  }

  const summary = serverPayload && serverPayload.summary ? serverPayload.summary : null;
  const rating = Math.max(0, Math.min(5, Number(summary ? summary.average : product.rating || 0)));
  const totalReviews = Math.max(0, Number(summary ? summary.count : product.reviewCount || 0));
  reviewHeadline.textContent = `${rating.toFixed(1)} ★ (${totalReviews.toLocaleString("en-IN")} ${t.global_ratings || t.ratings_label || "ratings"})`;

  const distribution = summary && Array.isArray(summary.histogram)
    ? summary.histogram
    : [5, 4, 3, 2, 1].map(stars => ({ stars, percentage: 0 }));
  const starWord = t.tbl_rating || "स्टार";
  reviewBars.innerHTML = distribution.map((item) => `
    <div class="review-bar" data-star-filter="${item.stars}" title="Filter by ${item.stars} star reviews">
      <span>${item.stars} ${starWord}</span>
      <div class="review-track"><div class="review-fill" style="width:${Math.max(0, Math.min(100, Number(item.percentage || 0)))}%"></div></div>
      <span>${Math.max(0, Math.min(100, Number(item.percentage || 0)))}%</span>
    </div>
  `).join("");

  const translateBtn = document.getElementById("translateReviewsBtn");
  if (translateBtn) {
    translateBtn.textContent = t.translate_reviews_btn || "Translate all reviews";
  }

  // Use the server response as the source of truth. Local data is a display fallback only.
  let customReviews = Array.isArray(serverPayload && serverPayload.reviews) ? serverPayload.reviews : [];
  try {
    const raw = !Array.isArray(serverPayload && serverPayload.reviews) && localStorage.getItem("electromart_reviews_v1");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        customReviews = parsed.filter(r => String(r.productId) === String(product.id));
      }
    }
  } catch (e) {}

  const defaultReviews = [
    {
      id: "sample_review_1",
      author: "Rahul S.",
      verified: true,
      stars: "★★★★★",
      ratingNum: 5,
      title: t.val_top_review_title || "Excellent quality and fast delivery",
      date: "Reviewed in India on 15 August 2026",
      body: t.val_sample_review || "Authentic product with genuine warranty. Fully satisfied with ElectroMart service.",
      helpfulCount: 34,
      images: []
    },
    {
      id: "sample_review_2",
      author: "Priya Sharma",
      verified: true,
      stars: "★★★★★",
      ratingNum: 5,
      title: currentLang === "hi" ? "बेहतरीन प्रदर्शन और असली वारंटी" : "Top notch performance and genuine warranty",
      date: "Reviewed in India on 28 July 2026",
      body: currentLang === "hi" ? "पैकिंग बहुत अच्छी थी और डिलीवरी तय समय से पहले मिल गई। उत्पाद 100% ओरिजिनल है।" : "Packaging was secure and delivery was faster than expected. 100% original product.",
      helpfulCount: 19,
      images: []
    },
    {
      id: "sample_review_3",
      author: "Vikram Malhotra",
      verified: false,
      stars: "★★★★☆",
      ratingNum: 4,
      title: currentLang === "hi" ? "पैसा वसूल सौदा" : "Value for money purchase",
      date: "Reviewed in India on 10 July 2026",
      body: currentLang === "hi" ? "दिए गए मूल्य पर यह सबसे अच्छा विकल्प है। कोई शिकायत नहीं।" : "Best choice at this price segment. Build quality and reliability are outstanding.",
      helpfulCount: 8,
      images: []
    }
  ];

  // Convert custom reviews to display format
  const mappedCustom = customReviews.map(r => {
    const rNum = Number(r.rating) || 5;
    return {
      id: r.id || "",
      createdAt: r.createdAt || "",
      author: r.reviewerName || "ElectroMart Customer",
      verified: r.verifiedPurchase === true,
      stars: "★".repeat(rNum) + "☆".repeat(5 - rNum),
      ratingNum: rNum,
      title: r.title || r.headline || "Customer Review",
      date: r.createdAt ? new Date(r.createdAt).toLocaleDateString(currentLang) : (r.date ? `Reviewed on ${r.date}` : ""),
      body: r.comment || r.text || "",
      helpfulCount: Number(r.helpfulCount || 0),
      images: Array.isArray(r.images) ? r.images : []
    };
  });

  const allReviews = Array.isArray(serverPayload && serverPayload.reviews) ? mappedCustom : [...mappedCustom, ...defaultReviews];

  // Render Customer Media Gallery
  const customerGallery = document.getElementById("customerMediaGallery");
  const customerGalleryTrack = document.getElementById("customerGalleryTrack");
  const seeAllMediaLink = document.getElementById("seeAllCustomerMediaLink");

  // Fetch verified customer photos and videos for this product
  let productMedia = [];
  if (typeof window.loadCustomerMedia === "function") {
    const allStored = window.loadCustomerMedia();
    if (Array.isArray(allStored) && product) {
      productMedia = allStored.filter(m => String(m.productId) === String(product.id));
    }
  }

  const allImages = allReviews.flatMap(r => r.images || []);

  if (customerGallery && customerGalleryTrack) {
    if (productMedia.length > 0) {
      customerGallery.hidden = false;
      if (seeAllMediaLink && product) {
        seeAllMediaLink.href = `customer-media.html?productId=${encodeURIComponent(product.id)}`;
        const seeAllText = (t && t.media_pdp_see_all) || "See all customer photos & videos ›";
        seeAllMediaLink.textContent = `${seeAllText} (${productMedia.length})`;
      }

      customerGalleryTrack.innerHTML = productMedia.map((m, idx) => `
        <div class="customer-gallery-thumb-wrapper" data-media-id="${m.id}" data-media-index="${idx}" role="button" tabindex="0" aria-label="${m.type === 'video' ? 'Customer video' : 'Customer photo'}">
          <img class="customer-gallery-thumb" src="${m.thumbnailUrl || m.mediaUrl}" alt="${m.headline || 'Customer review media'}" onerror="this.src='product-placeholder.svg'" loading="lazy" decoding="async" width="300" height="300">
          ${m.type === 'video' ? `<span class="customer-gallery-video-tag">▶ ${m.duration || 'Video'}</span>` : ''}
        </div>
      `).join("");

      customerGalleryTrack.querySelectorAll(".customer-gallery-thumb-wrapper").forEach((wrap, idx) => {
        wrap.addEventListener("click", () => {
          if (typeof window.setActiveCustomerMedia === "function") {
            window.setActiveCustomerMedia(productMedia);
          }
          if (typeof window.openLightbox === "function") {
            window.openLightbox(idx);
          } else {
            window.location.href = `customer-media.html?productId=${encodeURIComponent(product.id)}&mediaId=${encodeURIComponent(wrap.dataset.mediaId)}`;
          }
        });
        wrap.addEventListener("keydown", (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            wrap.click();
          }
        });
      });
    } else if (allImages.length > 0) {
      customerGallery.hidden = false;
      if (seeAllMediaLink && product) {
        seeAllMediaLink.href = `customer-media.html?productId=${encodeURIComponent(product.id)}`;
      }
      customerGalleryTrack.innerHTML = allImages.map(img => `
        <img class="customer-gallery-thumb" src="${img}" alt="Customer review photo" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">
      `).join("");
    } else {
      customerGallery.hidden = true;
    }
  }

  // Filter Bar logic
  const filterActiveBar = document.getElementById("reviewFilterActiveBar");
  const filterStatusText = document.getElementById("reviewFilterStatusText");
  const clearFilterBtn = document.getElementById("clearReviewFilterBtn");

  function renderFilteredReviews() {
    const reviewsList = document.getElementById("customerReviewsList");
    if (!reviewsList) return;

    let displayReviews = allReviews;
    if (activeReviewStarFilter !== null) {
      displayReviews = displayReviews.filter(r => r.ratingNum === activeReviewStarFilter);
    }
    if (activeReviewVerifiedOnly) {
      displayReviews = displayReviews.filter(r => r.verified === true);
    }
    if (activeReviewStarFilter !== null || activeReviewVerifiedOnly) {
      if (filterActiveBar && filterStatusText) {
        filterActiveBar.hidden = false;
        filterStatusText.textContent = activeReviewVerifiedOnly
          ? (t.p99_review_filter_verified_status || "Showing verified buyer reviews ({count})").replace("{count}", String(displayReviews.length))
          : `${t.filter_by_star_prefix || "Showing"} ${activeReviewStarFilter} ${starWord} (${displayReviews.length})`;
      }
    } else {
      if (filterActiveBar) filterActiveBar.hidden = true;
    }

    const sortedReviews = displayReviews.slice();
    if (activeReviewSort === "recent") {
      sortedReviews.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    } else if (activeReviewSort === "highest") {
      sortedReviews.sort((a, b) => b.ratingNum - a.ratingNum || b.helpfulCount - a.helpfulCount);
    } else if (activeReviewSort === "lowest") {
      sortedReviews.sort((a, b) => a.ratingNum - b.ratingNum || b.helpfulCount - a.helpfulCount);
    } else {
      sortedReviews.sort((a, b) => b.helpfulCount - a.helpfulCount);
    }

    if (sortedReviews.length === 0) {
      reviewsList.innerHTML = `<p style="padding: 20px 0; color: #565959;">${escapeHtml(t.p99_review_no_match || "No reviews found for this filter.")}</p>`;
      return;
    }

    const helpfulState = loadReviewHelpfulState();
    reviewsList.innerHTML = sortedReviews.map((rev, idx) => {
      const voteKey = `${product && product.id ? product.id : ""}:${rev.id || ("sample-" + idx)}`;
      const voteEntry = helpfulState[voteKey] || null;
      const voted = Boolean(voteEntry && voteEntry.voted);
      const shownHelpful = Number(rev.helpfulCount || 0) + (voteEntry && voteEntry.localIncrement ? 1 : 0);
      return `
      <article class="amazon-review-item sample-review-item" data-review-key="${escapeAttribute(voteKey)}">
        <div class="review-author-row">
          <div class="review-avatar">${escapeHtml(rev.author.charAt(0))}</div>
          <span class="review-author-name">${escapeHtml(rev.author)}</span>
        </div>
        <div class="review-rating-row">
          <span class="review-stars-amber">${rev.stars}</span>
          <strong class="review-title-bold">${escapeHtml(rev.title)}</strong>
        </div>
        <div class="review-date-muted">${escapeHtml(rev.date)}</div>
        <div class="review-verified-badge verified-purchase-badge" ${rev.verified ? "" : "hidden"}>
          <span>${escapeHtml(t.verified_purchase || "Verified Purchase")}</span>
        </div>
        <p class="review-body-text">${escapeHtml(rev.body)}</p>
        ${Array.isArray(rev.images) && rev.images.length > 0 ? `
          <div class="customer-review-images" style="display:flex;gap:8px;margin-bottom:10px;">
            ${rev.images.map(img => `<img src="${img}" style="width:60px;height:60px;object-fit:cover;border-radius:4px;border:1px solid #d5d9d9;" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" alt="" width="300" height="300">`).join("")}
          </div>
        ` : ""}
        <div class="review-helpful-action">
        <button type="button" class="helpful-pill-btn${voted ? " voted" : ""}" id="helpfulBtn_${idx}" data-review-id="${escapeAttribute(rev.id || "")}" data-vote-key="${escapeAttribute(voteKey)}" aria-pressed="${voted ? "true" : "false"}">
            ${escapeHtml(t.helpful_button || "Helpful")} (<span class="helpful-count">${shownHelpful}</span>)
          </button>
          <span class="report-abuse-link">Report</span>
        </div>
      </article>
    `;
    }).join("");

    reviewsList.querySelectorAll(".helpful-pill-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (btn.dataset.voted === "true") return;
        const voteKey = btn.dataset.voteKey || "";
        const reviewId = btn.dataset.reviewId || "";
        const countSpan = btn.querySelector(".helpful-count");
        if (!voteKey) return;
        const state = loadReviewHelpfulState();
        if (state[voteKey] && state[voteKey].voted) {
          btn.dataset.voted = "true";
          return;
        }
        btn.dataset.voted = "true";
        let serverUpdated = false;
        if (reviewId && window.ElectroMart?.Reviews) {
          try {
            const result = await window.ElectroMart.Reviews.helpful(product.id, reviewId);
            if (result && Number.isFinite(Number(result.helpfulCount))) {
              if (countSpan) countSpan.textContent = String(Number(result.helpfulCount));
              serverUpdated = true;
            }
          } catch (_) {
            serverUpdated = false;
          }
        }
        if (!serverUpdated) {
          const current = countSpan ? Number(countSpan.textContent) || 0 : 0;
          if (countSpan) countSpan.textContent = String(current + 1);
          state[voteKey] = { voted: true, localIncrement: true };
        } else {
          state[voteKey] = { voted: true, localIncrement: false };
        }
        saveReviewHelpfulState(state);
        btn.classList.add("voted");
        btn.setAttribute("aria-pressed", "true");
      });
    });
  }

  // Hook star filter clicks on #reviewBars
  reviewBars.querySelectorAll(".review-bar").forEach(bar => {
    bar.addEventListener("click", () => {
      const star = Number(bar.getAttribute("data-star-filter"));
      if (activeReviewStarFilter === star) {
        activeReviewStarFilter = null;
      } else {
        activeReviewStarFilter = star;
        activeReviewVerifiedOnly = false;
      }
      refreshServerReviews(product);
    });
  });

  // Phase 99: rating breakdown filter chips (All, 5★, 4★, 3★, Verified Buyers)
  const rawFilterChips = typeof document.querySelectorAll === "function"
    ? document.querySelectorAll("#reviewFilterChips .review-filter-chip")
    : [];
  const filterChips = rawFilterChips && typeof rawFilterChips.filter === "function"
    ? rawFilterChips.filter((chip) => chip && typeof chip.addEventListener === "function" && typeof chip.getAttribute === "function")
    : [];
  filterChips.forEach((chip) => {
    chip.addEventListener("click", () => {
      const filter = chip.getAttribute("data-review-filter");
      if (filter === "all") {
        activeReviewStarFilter = null;
        activeReviewVerifiedOnly = false;
      } else if (filter === "verified") {
        activeReviewStarFilter = null;
        activeReviewVerifiedOnly = !activeReviewVerifiedOnly;
      } else {
        const star = Number(filter);
        activeReviewVerifiedOnly = false;
        activeReviewStarFilter = activeReviewStarFilter === star ? null : star;
      }
      refreshServerReviews(product);
    });
  });

  if (clearFilterBtn) {
    clearFilterBtn.onclick = () => {
      activeReviewStarFilter = null;
      activeReviewVerifiedOnly = false;
      refreshServerReviews(product);
    };
  }

  const sortSelect = document.getElementById("reviewSort");
  if (sortSelect) {
    if (sortSelect.value !== activeReviewSort) sortSelect.value = activeReviewSort;
    sortSelect.onchange = () => {
      activeReviewSort = sortSelect.value;
      refreshServerReviews(product);
    };
  }

  setReviewFilterChipStates();
  renderFilteredReviews();
  reviewsBlock.hidden = false;
  if (!skipHydrate) refreshServerReviews(product);
}

function refreshServerReviews(product) {
  if (!product || !window.ElectroMart?.Reviews) return Promise.resolve();
  return window.ElectroMart.Reviews.list(product.id, { stars: activeReviewStarFilter, sort: activeReviewSort, verified: activeReviewVerifiedOnly })
    .then(payload => {
      renderReviewSummary(product, payload, true);
      const rating = Math.max(0, Math.min(5, Number(payload.summary && payload.summary.average || 0)));
      const count = Math.max(0, Number(payload.summary && payload.summary.count || 0));
      const ratingRoot = document.getElementById("productRating");
      if (ratingRoot) {
        const stars = ratingRoot.querySelector(".rating-stars-display");
        const value = ratingRoot.querySelector(".rating-value-text");
        const countLink = ratingRoot.querySelector(".rating-count-link");
        if (stars) stars.textContent = renderStarCharacters(rating);
        if (value) value.textContent = rating.toFixed(1);
        if (countLink) countLink.textContent = `${count.toLocaleString("en-IN")} ${window.EM_TRANSLATIONS?.[(localStorage.getItem("electromart_lang_v1") || "en")]?.ratings_label || "ratings"}`;
      }
    })
    .catch(() => renderReviewSummary(product, null, true));
}

const QA_STORAGE_KEY = "electromart_qa_v1";

function renderQa(product, apiPayload = null, skipApi = false) {
  if (!qaBlock || !qaList) {
    return;
  }
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : (window.EM_TRANSLATIONS ? window.EM_TRANSLATIONS.en : {});

  // Server questions are authoritative. Cached local questions are a clean offline fallback.
  let communityQuestions = Array.isArray(apiPayload && apiPayload.questions)
    ? apiPayload.questions.map(item => ({ ...item, q: item.question, a: "", helpful: Number(item.helpfulCount || 0), unhelpful: Number(item.unhelpfulCount || 0) }))
    : [];
  try {
    const raw = !Array.isArray(apiPayload && apiPayload.questions) && localStorage.getItem(QA_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        communityQuestions = parsed.filter(item => String(item.productId) === String(product.id));
      }
    }
  } catch (e) {}

  const defaultQa = [
    {
      id: "qa_1_" + product.id,
      q: t.qa_q1 || "Does this product include GST invoice?",
      a: t.qa_a1 || "Yes, GST invoice is available for all eligible orders.",
      helpful: 18,
      unhelpful: 1
    },
    {
      id: "qa_2_" + product.id,
      q: t.qa_q2 || "Is this suitable for office and home use?",
      a: t.qa_a2 || `Yes, ${product.name} is suitable for both regular office and home usage.`,
      helpful: 12,
      unhelpful: 0
    },
    {
      id: "qa_3_" + product.id,
      q: t.qa_q3 || "What is the return policy?",
      a: t.qa_a3 || "Replacement is available within 7 days if the item is damaged or not working.",
      helpful: 25,
      unhelpful: 2
    }
  ];

  const allQa = Array.isArray(apiPayload && apiPayload.questions) ? communityQuestions : [...communityQuestions, ...defaultQa];

  function renderQaItems(items) {
    if (items.length === 0) {
      qaList.innerHTML = `<p style="padding: 16px 0; color: #565959;">${t.qa_no_results || "No matching questions found. Be the first to ask!"}</p>`;
      return;
    }

    qaList.innerHTML = items.map((item, idx) => `
      <article class="qa-item" id="qaItem_${item.id || idx}">
        <div class="qa-q-row">
          <span class="qa-q-badge">${t.qa_q_prefix || "Q:"}</span>
          <span>${escapeHtml(item.q)}</span>
        </div>
        ${Array.isArray(item.answers) && item.answers.length
          ? item.answers.map(answer => {
              const answerBadge = answer.verifiedSeller === true
                ? `<span class="qa-answer-badge qa-verified-seller-badge">${escapeHtml(t.p99_qa_verified_seller || "Verified Seller")}</span>`
                : `<span class="qa-answer-badge qa-community-badge">${escapeHtml(t.p99_qa_community_answer || "Community Answer")}</span>`;
              return `<div class="qa-a-row"><span class="qa-a-badge">${t.qa_a_prefix || "A:"}</span><span>${escapeHtml(answer.answer)}</span>${answerBadge}<small>${escapeHtml(answer.answererName || "ElectroMart Customer")}</small></div>`;
            }).join("")
          : item.a ? `<div class="qa-a-row"><span class="qa-a-badge">${t.qa_a_prefix || "A:"}</span><span>${escapeHtml(item.a)}</span><span class="qa-answer-badge qa-verified-seller-badge">${escapeHtml(t.p99_qa_verified_seller || "Verified Seller")}</span></div>` : `<div class="qa-a-row qa-unanswered"><span>${escapeHtml(t.qa_no_answer_yet || "No answer yet. Share what you know.")}</span></div>`}
        <div class="qa-vote-row">
          <span>${t.qa_helpful_prompt || "Was this question helpful?"}</span>
          <button type="button" class="qa-vote-btn qa-vote-up" data-qa-id="${item.id || idx}" data-api-backed="${Array.isArray(apiPayload && apiPayload.questions) ? "true" : "false"}">
            ▲ ${t.qa_helpful_vote || "Helpful"} (<span class="vote-up-count">${item.helpful || 0}</span>)
          </button>
          <button type="button" class="qa-vote-btn qa-vote-down" data-qa-id="${item.id || idx}" data-api-backed="${Array.isArray(apiPayload && apiPayload.questions) ? "true" : "false"}">
            ▼ ${t.qa_unhelpful_vote || "Unhelpful"} (<span class="vote-down-count">${item.unhelpful || 0}</span>)
          </button>
          ${item.id && Array.isArray(apiPayload && apiPayload.questions) ? `<details class="qa-answer-details"><summary>${escapeHtml(t.qa_answer_action || "Add an answer")}</summary><form class="qa-answer-form" data-qa-id="${escapeHtml(item.id)}"><label><span>${escapeHtml(t.qa_answer_label || "Your answer")}</span><textarea name="answer" maxlength="2000" required></textarea></label><button type="submit" class="amazon-secondary-btn">${escapeHtml(t.qa_answer_submit || "Post answer")}</button></form></details>` : ""}
        </div>
      </article>
    `).join("");

    // Wire voting listeners
    qaList.querySelectorAll(".qa-vote-up").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (btn._voted) return;
        btn._voted = true;
        btn.classList.add("voted");
        const countSpan = btn.querySelector(".vote-up-count");
        if (countSpan) {
          let count = Number(countSpan.textContent) + 1;
          if (btn.dataset.apiBacked === "true" && window.ElectroMart?.Reviews && btn.dataset.qaId) {
            try { count = (await window.ElectroMart.Reviews.questionHelpful(product.id, btn.dataset.qaId, true)).helpfulCount; } catch (error) { btn._voted = false; btn.classList.remove("voted"); return; }
          }
          countSpan.textContent = String(count);
        }
      });
    });

    qaList.querySelectorAll(".qa-vote-down").forEach(btn => {
      btn.addEventListener("click", async () => {
        if (btn._voted) return;
        btn._voted = true;
        btn.classList.add("voted");
        const countSpan = btn.querySelector(".vote-down-count");
        if (countSpan) {
          let count = Number(countSpan.textContent) + 1;
          if (btn.dataset.apiBacked === "true" && window.ElectroMart?.Reviews && btn.dataset.qaId) {
            try { count = (await window.ElectroMart.Reviews.questionHelpful(product.id, btn.dataset.qaId, false)).unhelpfulCount; } catch (error) { btn._voted = false; btn.classList.remove("voted"); return; }
          }
          countSpan.textContent = String(count);
        }
      });
    });
  }

  // Live search handler
  const qaSearchInput = document.getElementById("qaSearchInput");
  const qaSearchClearBtn = document.getElementById("qaSearchClearBtn");
  if (qaSearchInput) {
    qaSearchInput.oninput = () => {
      const query = qaSearchInput.value.trim().toLowerCase();
      if (qaSearchClearBtn) qaSearchClearBtn.hidden = !query;
      if (window.ElectroMart?.Reviews && Array.isArray(apiPayload && apiPayload.questions)) {
        window.ElectroMart.Reviews.questions(product.id, { q: query }).then(payload => renderQa(product, payload, true)).catch(() => {});
        return;
      }
      if (!query) {
        renderQaItems(allQa);
        return;
      }
      const filtered = allQa.filter(item => {
        const answersText = Array.isArray(item.answers)
          ? item.answers.map(answer => `${answer.answer || ""} ${answer.answererName || ""}`).join(" ")
          : "";
        return (item.q && item.q.toLowerCase().includes(query))
          || (item.a && item.a.toLowerCase().includes(query))
          || answersText.toLowerCase().includes(query);
      });
      renderQaItems(filtered);
    };
  }

  if (qaSearchClearBtn) {
    qaSearchClearBtn.onclick = () => {
      if (qaSearchInput) qaSearchInput.value = "";
      qaSearchClearBtn.hidden = true;
      if (window.ElectroMart?.Reviews) {
        window.ElectroMart.Reviews.questions(product.id).then(payload => renderQa(product, payload, true)).catch(() => renderQa(product, null, true));
        return;
      }
      renderQaItems(allQa);
    };
  }

  // Ask Community Toggle & Submit
  const askCommunityBtn = document.getElementById("askCommunityBtn");
  const askFormWrap = document.getElementById("askCommunityFormWrap");
  const askForm = document.getElementById("askCommunityForm");
  const askInput = document.getElementById("askQuestionInput");
  const cancelBtn = document.getElementById("cancelQuestionBtn");

  if (askCommunityBtn && askFormWrap) {
    askCommunityBtn.onclick = () => {
      askFormWrap.hidden = !askFormWrap.hidden;
      if (!askFormWrap.hidden && askInput) askInput.focus();
    };
  }

  if (cancelBtn && askFormWrap) {
    cancelBtn.onclick = () => {
      askFormWrap.hidden = true;
    };
  }

  if (askForm) {
    askForm.onsubmit = async (e) => {
      e.preventDefault();
      const questionText = sanitizeReviewInput(askInput ? askInput.value : "", 1200);
      if (questionText.length < 8) {
        alert(t.p99_qa_question_too_short || "Enter a question with at least 8 characters.");
        return;
      }

      if (!window.ElectroMart?.Reviews || !window.ElectroMartAuth?.getToken()) {
        alert(t.qa_signin_required || "Sign in to post a question.");
        return;
      }
      try {
        await window.ElectroMart.Reviews.submitQuestion(product.id, questionText);
        const payload = await window.ElectroMart.Reviews.questions(product.id);
        if (askInput) askInput.value = "";
        if (askFormWrap) askFormWrap.hidden = true;
        renderQa(product, payload, true);
        alert(t.qa_submitted_toast || "Your question has been posted to the ElectroMart community!");
      } catch (error) {
        alert(error.message || t.qa_submit_error || "Your question could not be posted. Please try again.");
      }
    };
  }

  qaList.querySelectorAll(".qa-answer-form").forEach(form => form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!window.ElectroMart?.Reviews || !window.ElectroMartAuth?.getToken()) { alert(t.qa_signin_required || "Sign in to post an answer."); return; }
    const answer = sanitizeReviewInput(String(new FormData(form).get("answer") || ""), 2000);
    if (answer.length < 2) { alert(t.p99_qa_answer_too_short || "Enter an answer."); return; }
    try {
      await window.ElectroMart.Reviews.submitAnswer(product.id, form.dataset.qaId, answer);
      renderQa(product, await window.ElectroMart.Reviews.questions(product.id), true);
    } catch (error) { alert(error.message || t.qa_submit_error || "Your answer could not be posted. Please try again."); }
  }));

  renderQaItems(allQa);
  qaBlock.hidden = false;
  if (!skipApi && window.ElectroMart?.Reviews) {
    window.ElectroMart.Reviews.questions(product.id).then(payload => renderQa(product, payload, true)).catch(() => renderQa(product, null, true));
  }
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
  if (currentProductRecord && String(currentProductRecord.id || "") === id) {
    const currentPrice = Number(currentProductRecord.price);
    if (Number.isFinite(currentPrice) && currentPrice >= 0) return currentPrice;
  }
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
  if (!product && Array.isArray(allProducts)) {
    product = allProducts.find((item) => item && String(item.id) === id);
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

function loadCompareIds() {
  try {
    const raw = localStorage.getItem(COMPARE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map((item) => String(item).trim()).filter(Boolean) : [];
  } catch (error) {
    return [];
  }
}

function saveCompareIds(ids) {
  try {
    localStorage.setItem(COMPARE_STORAGE_KEY, JSON.stringify(Array.from(new Set(ids.map((item) => String(item).trim()).filter(Boolean)))));
  } catch (error) {
    return;
  }
}

function loadRecentlyViewedIds() {
  try {
    const raw = localStorage.getItem(RECENTLY_VIEWED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.map((item) => String(item).trim()).filter(Boolean) : [];
  } catch (error) {
    return [];
  }
}

function isCompared(productId) {
  return loadCompareIds().includes(String(productId));
}

function toggleCompare(productId) {
  const key = String(productId).trim();
  if (!key) {
    return false;
  }
  const ids = loadCompareIds();
  if (ids.includes(key)) {
    saveCompareIds(ids.filter((item) => item !== key));
    return false;
  }
  saveCompareIds([key, ...ids]);
  return true;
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

function saveRecentlyViewed(productId) {
  const key = String(productId).trim();
  if (!key) {
    return;
  }
  try {
    const raw = localStorage.getItem(RECENTLY_VIEWED_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const ids = Array.isArray(parsed) ? parsed.map((item) => String(item).trim()).filter(Boolean) : [];
    const next = [key, ...ids.filter((item) => item !== key)].slice(0, 12);
    localStorage.setItem(RECENTLY_VIEWED_STORAGE_KEY, JSON.stringify(next));
  } catch (error) {
    return;
  }
}

function getRecentlyViewedProducts() {
  const ids = loadRecentlyViewedIds();
  if (!ids.length) {
    return [];
  }

  const sourceMap = new Map(allProducts.map((item) => [String(item.id), item]));
  return ids
    .map((id) => sourceMap.get(String(id)))
    .filter((item) => item && String(item.id) !== String(currentProductRecord?.id) )
    .slice(0, 6);
}

function renderRecentlyViewedDetailSection() {
  if (!recentlyViewedDetailSection || !recentlyViewedDetailGrid) {
    return;
  }

  const items = getRecentlyViewedProducts();
  if (!items.length) {
    recentlyViewedDetailSection.hidden = true;
    recentlyViewedDetailGrid.innerHTML = "";
    return;
  }

  recentlyViewedDetailSection.hidden = false;
  recentlyViewedDetailGrid.innerHTML = items
    .map((item) => `
      <article class="related-card">
        <a href="product-detail.html?id=${encodeURIComponent(item.id)}" class="related-media">
          <img src="${item.image || ''}" alt="${item.name}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">
        </a>
        <div class="related-copy">
          <a href="product-detail.html?id=${encodeURIComponent(item.id)}" class="related-title">${item.name}</a>
          <p class="related-price">${money(item.price)}</p>
        </div>
      </article>
    `)
    .join("");
}

function readAuthSession() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch (error) {
    return null;
  }
}

function loadBackInStockRequestsLocal() {
  try {
    const raw = localStorage.getItem(BACK_IN_STOCK_REQUESTS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function saveBackInStockRequestsLocal(list) {
  try {
    localStorage.setItem(BACK_IN_STOCK_REQUESTS_STORAGE_KEY, JSON.stringify(Array.isArray(list) ? list : []));
  } catch (error) {
    return;
  }
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim().toLowerCase());
}

function setBackInStockMessage(text, isError = false) {
  if (!backInStockMessage) {
    return;
  }
  backInStockMessage.textContent = String(text || "");
  backInStockMessage.classList.toggle("error", Boolean(isError));
}

function cacheBackInStockRequestOffline(product, payload, source = "product-page-offline") {
  const email = String(payload.email || "").trim().toLowerCase();
  if (!email) {
    return;
  }
  const list = loadBackInStockRequestsLocal();
  const duplicate = list.find((item) => {
    return String(item.productId || "") === String(product.id || "")
      && String(item.email || "").trim().toLowerCase() === email
      && String(item.status || "open") === "open";
  });
  if (duplicate) {
    duplicate.quantityDesired = Math.max(Number(duplicate.quantityDesired || 1), Number(payload.quantityDesired || 1));
    duplicate.name = duplicate.name || String(payload.name || "").trim();
    duplicate.updatedAt = new Date().toISOString();
    saveBackInStockRequestsLocal(list);
    return;
  }

  list.push({
    id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    productId: String(product.id || ""),
    email,
    name: String(payload.name || "").trim(),
    quantityDesired: Math.max(1, Number(payload.quantityDesired || 1)),
    status: "open",
    source,
    offline: true,
    product: {
      id: String(product.id || ""),
      name: String(product.name || "Unknown Product"),
      brand: String(product.brand || "Generic"),
      sku: String(product.sku || ""),
      stock: Number(product.stock || 0)
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    notifiedAt: null
  });
  saveBackInStockRequestsLocal(list);
}

function setBackInStockPanelState(product, isInStock) {
  if (!backInStockPanel) {
    return;
  }

  if (isInStock) {
    backInStockPanel.hidden = true;
    setBackInStockMessage("");
    return;
  }

  const auth = readAuthSession();
  if (backInStockEmailInput && !String(backInStockEmailInput.value || "").trim()) {
    backInStockEmailInput.value = String((auth && auth.user && auth.user.email) || "").trim();
  }
  if (backInStockNameInput && !String(backInStockNameInput.value || "").trim()) {
    backInStockNameInput.value = String((auth && auth.user && auth.user.name) || "").trim();
  }
  if (backInStockQtyInput) {
    backInStockQtyInput.value = String(Math.max(1, Number(backInStockQtyInput.value || 1)));
  }
  backInStockPanel.hidden = false;
}

async function submitBackInStockRequest(product) {
  if (!product || !product.id) {
    setBackInStockMessage("Product not found for request.", true);
    return;
  }
  const email = String(backInStockEmailInput ? backInStockEmailInput.value : "").trim().toLowerCase();
  const name = String(backInStockNameInput ? backInStockNameInput.value : "").trim();
  const quantityDesired = Math.max(1, Math.min(999, Math.floor(Number(backInStockQtyInput ? backInStockQtyInput.value : 1) || 1)));
  if (!isValidEmail(email)) {
    setBackInStockMessage("Please enter a valid email address.", true);
    return;
  }

  const payload = {
    email,
    name,
    quantityDesired,
    source: "product-page"
  };

  if (backInStockSubmitBtn) {
    backInStockSubmitBtn.disabled = true;
  }
  setBackInStockMessage("Saving your request...");

  try {
    const response = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(String(product.id))}/back-in-stock-request`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || "Unable to save request.");
    }
    cacheBackInStockRequestOffline(product, payload, "product-page");
    setBackInStockMessage(String(data.message || "Request saved. We will notify you."));
  } catch (error) {
    const message = String(error && error.message ? error.message : "");
    const isOffline = /failed to fetch|network|backend|unable to connect/i.test(message.toLowerCase());
    if (isOffline) {
      cacheBackInStockRequestOffline(product, payload, "product-page-offline");
      setBackInStockMessage("Backend offline. Request saved locally; admin can sync and notify later.");
      return;
    }
    setBackInStockMessage(message || "Unable to save request.", true);
  } finally {
    if (backInStockSubmitBtn) {
      backInStockSubmitBtn.disabled = false;
    }
  }
}

async function submitPriceDropAlert(product) {
  if (!product || !product.id) {
    if (priceDropMessage) priceDropMessage.textContent = "Product not found for price alert.";
    return;
  }
  const session = readAuthSession();
  const token = session && session.token ? String(session.token).trim() : "";
  if (!token) {
    if (priceDropMessage) {
      priceDropMessage.textContent = "Please sign in to save a price-drop alert.";
      priceDropMessage.classList.add("error");
    }
    return;
  }
  const currentPrice = Number(product.price) || 0;
  const rawTarget = String(priceDropTargetInput ? priceDropTargetInput.value : "").trim();
  let targetPrice = null;
  if (rawTarget) {
    targetPrice = Number(rawTarget);
    if (!Number.isFinite(targetPrice) || targetPrice <= 0 || (currentPrice > 0 && targetPrice > currentPrice)) {
      if (priceDropMessage) {
        priceDropMessage.textContent = "Enter a target price between ₹1 and the current price.";
        priceDropMessage.classList.add("error");
      }
      return;
    }
  }
  if (priceDropSubscribeBtn) priceDropSubscribeBtn.disabled = true;
  if (priceDropMessage) {
    priceDropMessage.classList.remove("error");
    priceDropMessage.textContent = "Saving your price-drop alert...";
  }
  try {
    const body = { productId: String(product.id), email: String((session.user && session.user.email) || "") };
    if (targetPrice !== null) body.targetPrice = targetPrice;
    const response = await fetch(`${API_BASE_URL}/alerts/price-drop`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(body)
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || "Unable to save price-drop alert.");
    if (priceDropMessage) {
      priceDropMessage.textContent = String(data.message || "Price-drop alert saved. Track it in your wishlist.");
      priceDropMessage.classList.remove("error");
    }
    if (priceDropTargetInput) priceDropTargetInput.value = "";
  } catch (error) {
    if (priceDropMessage) {
      priceDropMessage.textContent = String((error && error.message) || "Unable to save price-drop alert.");
      priceDropMessage.classList.add("error");
    }
  } finally {
    if (priceDropSubscribeBtn) priceDropSubscribeBtn.disabled = false;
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
    image: product.image || existing.image || FALLBACK_IMAGE_URL,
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
      image: product.image || existing.image || FALLBACK_IMAGE_URL,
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
  const cartCountEl = document.getElementById("cartCount");
  if (cartCountEl) {
    cartCountEl.textContent = String(total);
  }
}

function syncWishlistButton(productId) {
  const targetWishlistBtn = document.getElementById("saveWishlistBtn") || wishlistBtn;
  if (!targetWishlistBtn) {
    return;
  }
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : {};
  const active = isWishlisted(productId);
  targetWishlistBtn.classList.toggle("active", active);
  targetWishlistBtn.textContent = active ? (t.wishlisted || "Wishlisted") : (t.save_to_wishlist || "Save to Wishlist");
  targetWishlistBtn.setAttribute("data-id", String(productId || ""));
}

function syncCompareButton(productId) {
  if (!compareBtn) {
    return;
  }
  const active = isCompared(productId);
  compareBtn.classList.toggle("active", active);
  compareBtn.textContent = active ? "Compared" : "Add to Compare";
  compareBtn.setAttribute("data-id", String(productId || ""));
}

function addProductToCart(productId, quantity = 1) {
  const cartMap = loadCartMap();
  const key = String(productId);
  cartMap[key] = (Number(cartMap[key]) || 0) + Number(quantity || 1);
  saveCartMap(cartMap);
  syncCartCount();
}

function money(value) {
  if (typeof window !== "undefined" && window.EMCurrency && typeof window.EMCurrency.format === "function") {
    return window.EMCurrency.format(Number(value) || 0);
  }
  return inrFormatter.format(Number(value || 0));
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
  if (raw.startsWith("data:image/") || raw.startsWith("data:video/")) {
    return raw;
  }
  if (raw.startsWith("blob:")) {
    return raw;
  }

  // Keep site-root relative URLs as-is and let browser resolve against current origin.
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
    // Filename-only media without configured base should remain relative.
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

function inferMediaType(src) {
  const value = String(src || "").trim().toLowerCase();
  if (!value) {
    return "";
  }
  if (value.startsWith("data:image/")) {
    return "image";
  }
  if (value.startsWith("data:video/")) {
    return "video";
  }
  if (/\.(mp4|webm|ogg|mov|m4v|avi|mkv)(?:[?#]|$)/i.test(value)) {
    return "video";
  }
  return "image";
}

function parseMediaEntries(value) {
  if (Array.isArray(value)) {
    return value
      .flatMap((item) => {
        const raw = String(item || "").trim();
        if (!raw) {
          return [];
        }
        if (raw.startsWith("data:image/") || raw.startsWith("data:video/")) {
          return [raw];
        }
        return raw.split(/[;|]/);
      })
      .map((item) => item.trim())
      .filter(Boolean);
  }
  const raw = String(value || "").trim();
  if (!raw) {
    return [];
  }
  if (raw.startsWith("data:image/") || raw.startsWith("data:video/")) {
    return [raw];
  }
  return raw.split(/[;|]/).map((item) => item.trim()).filter(Boolean);
}

function asCleanText(value, fallback = "") {
  const cleaned = String(value == null ? "" : value).trim();
  return cleaned || fallback;
}

function parseKeywordList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => asCleanText(item)).filter(Boolean);
  }
  return asCleanText(value)
    .split(/[;,|]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function formatCategoryLabel(value) {
  return asCleanText(value, "Accessory")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function buildProductCategorySignal(product) {
  const parts = [];
  const append = (value) => {
    if (Array.isArray(value)) {
      value.forEach(append);
      return;
    }
    const text = String(value || "").trim().toLowerCase();
    if (text) {
      parts.push(text);
    }
  };
  append(product?.category);
  append(product?.collections);
  append(product?.keywords);
  append(product?.name);
  append(product?.brand);
  return parts.join(" ").replace(/[^a-z0-9]+/g, " ");
}

function getProductCategoryFamily(product) {
  const fallbackCategory = asCleanText(product?.category, "accessory").toLowerCase();
  if (fallbackCategory.includes("laptop")) {
    return "laptop";
  }
  const signal = buildProductCategorySignal(product);

  if (/\b(laptop|notebook|macbook|chromebook|thinkpad|ideapad|zenbook|vivobook)\b/i.test(signal)) {
    return "laptop";
  }
  if (/\b(headphone|headset|earbud|earphone|speaker|soundbar|microphone|audio|home theater)\b/i.test(signal)) {
    return "audio";
  }
  if (/\b(printers?|plotters?|scanners?|inkjet|laserjet|toners?|cartridges?|label printer|all printer)\b/i.test(signal)) {
    return "printer";
  }
  if (/\b(battery|keyboard|adapter|charger|cable|case|cover|power bank|mouse|pendrive|ssd enclosure|cooler|fan|dock|hub|bag|accessory)\b/i.test(signal)) {
    return "accessory";
  }
  if (/\b(desktop|workstation|cabinet|all in one|aio|monitor|computer|gaming pc|office tower|assembled pc|mini pc)\b/i.test(signal)) {
    return "computer";
  }
  if (/\b(mobile|smartphone|phone|tablet|wearable|smartwatch|watch)\b/i.test(signal)) {
    return "mobile";
  }

  if (["laptop", "mobile", "audio", "accessory", "computer", "printer"].includes(fallbackCategory)) {
    return fallbackCategory;
  }
  return fallbackCategory || "accessory";
}
window.getProductCategoryFamily = getProductCategoryFamily;

function getProductIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return String(params.get("id") || "").trim();
}

function getLocalProductById(productId) {
  if (!productId) {
    return null;
  }
  const emMap = window.EM_CATALOG_MAP || {};
  const emList = window.EM_CATALOG || [];
  const catalogProduct = emMap[productId] || emList.find((p) => String(p.id) === String(productId)) || loadCatalogMap()[productId];
  const staticProduct = allProducts.find((product) => String(product.id) === String(productId));
  const mappedCatalog = catalogProduct ? mapApiProduct(catalogProduct) : null;
  const mappedStatic = staticProduct ? mapApiProduct(staticProduct) : null;
  return mergeProductSources(mappedCatalog, mappedStatic);
}

function mapApiProduct(product) {
  if (!product) return null;
  const id = asCleanText(product.id);
  const name = asCleanText(product.name, id ? `Product #${id}` : "Unknown Product");
  const brand = asCleanText(product.brand, "Generic");
  const category = asCleanText(product.category, "accessory").toLowerCase();
  const segment = asCleanText(product.segment, "b2c").toLowerCase();
  const mapped = {
    id,
    name,
    brand,
    segment,
    category,
    title: product.title || null,
    aboutSpecs: product.aboutSpecs || null,
    price: (function() {
      let p = Number(product.price || 0);
      if (p >= 50000 && (category.includes("battery") || category.includes("keyboard") || category.includes("adaptor") || category.includes("adapter") || category.includes("cooling") || category.includes("accessories") || category.includes("accessory") || name.toLowerCase().includes("battery") || name.toLowerCase().includes("keyboard"))) {
        p = Math.round(p / 100);
      }
      return p;
    })(),
    listPrice: (function() {
      let lp = Number(product.listPrice || product.price || 0);
      let p = Number(product.price || 0);
      if (lp >= 50000 && (category.includes("battery") || category.includes("keyboard") || category.includes("adaptor") || category.includes("adapter") || category.includes("cooling") || category.includes("accessories") || category.includes("accessory") || name.toLowerCase().includes("battery") || name.toLowerCase().includes("keyboard"))) {
        lp = Math.round(lp / 100);
      }
      return lp;
    })(),
    rating: Number(product.rating || 0),
    image: normalizeImageUrl(product.image || ""),
    images: parseMediaEntries(product.images),
    videos: parseMediaEntries(product.videos),
    media: parseMediaEntries(product.media),
    moq: Number(product.moq || 0),
    stock: Number(product.stock || 0),
    description: typeof product.description === "object" ? product.description : asCleanText(product.description || ""),
    keywords: parseKeywordList(product.keywords),
    sku: asCleanText(product.sku || ""),
    status: asCleanText(product.status || "active", "active").toLowerCase(),
    fulfillment: asCleanText(product.fulfillment || "fbm", "fbm").toLowerCase(),
    featured: Boolean(product.featured)
  };
  return normalizeProductView(mapped);
}
window.mapApiProduct = mapApiProduct;

function mergeProductListsById(...lists) {
  const merged = new Map();
  lists.flat().forEach((item) => {
    if (!item || !item.id) {
      return;
    }
    const normalized = mapApiProduct(item);
    const key = String(normalized.id);
    const existing = merged.get(key);
    merged.set(key, existing ? mergeProductSources(normalized, existing) : normalized);
  });
  return Array.from(merged.values());
}

async function fetchProductFromApi(productId) {
  if (!productId) {
    return null;
  }
  let response;
  try {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 8000);
    try {
      response = await fetch(`${API_BASE_URL}/products/${encodeURIComponent(productId)}`, {
        signal: controller.signal
      });
    } finally {
      window.clearTimeout(timeoutId);
    }
  } catch (error) {
    return null;
  }
  if (!response.ok) {
    return null;
  }
  const data = await response.json().catch(() => null);
  if (!data || typeof data !== "object") {
    return null;
  }
  return mapApiProduct(data);
}

async function fetchCatalogProductsFromApi() {
  if (apiCatalogProducts.length) {
    return apiCatalogProducts;
  }
  if (catalogProductsFetchPromise) {
    return catalogProductsFetchPromise;
  }

  catalogProductsFetchPromise = (async () => {
    let response;
    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 8000);
      try {
        response = await fetch(`${API_BASE_URL}/products?status=active`, {
          signal: controller.signal
        });
      } finally {
        window.clearTimeout(timeoutId);
      }
    } catch (error) {
      return apiCatalogProducts;
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || !Array.isArray(data.products)) {
      return apiCatalogProducts;
    }
    apiCatalogProducts = data.products
      .map(mapApiProduct)
      .filter((item) => item && item.id);
    cacheCatalogProducts(apiCatalogProducts);
    return apiCatalogProducts;
  })();

  try {
    return await catalogProductsFetchPromise;
  } finally {
    catalogProductsFetchPromise = null;
  }
}

function extractRawMedia(product) {
  const list = [
    ...parseMediaEntries(product && product.media),
    ...parseMediaEntries(product && product.images),
    ...parseMediaEntries(product && product.videos),
    ...parseMediaEntries(product && product.image)
  ]
    .map((item) => normalizeImageUrl(item))
    .filter(Boolean);
  return [...new Set(list)];
}

function mergeProductSources(primary, secondary) {
  if (!primary && !secondary) {
    return null;
  }
  const a = primary || {};
  const b = secondary || {};
  const pickNumber = (first, second, fallback = 0) => {
    const one = Number(first);
    if (Number.isFinite(one)) {
      return one;
    }
    const two = Number(second);
    if (Number.isFinite(two)) {
      return two;
    }
    return fallback;
  };
  const mediaA = extractRawMedia(a);
  const mediaB = extractRawMedia(b);
  const mergedMedia = mediaA.length ? mediaA : mediaB;
  const imageA = normalizeImageUrl(a.image || "");
  const imageB = normalizeImageUrl(b.image || "");
  const mergedImage = imageA || imageB || "";

  return normalizeProductView({
    id: asCleanText(a.id || b.id),
    name: asCleanText(a.name || b.name, "Unknown Product"),
    title: a.title || b.title || null,
    aboutSpecs: a.aboutSpecs || b.aboutSpecs || null,
    brand: asCleanText(a.brand || b.brand, "Generic"),
    segment: asCleanText(a.segment || b.segment, "b2c").toLowerCase(),
    category: asCleanText(a.category || b.category, "accessory").toLowerCase(),
    price: pickNumber(a.price, b.price, 0),
    listPrice: pickNumber(a.listPrice, b.listPrice, pickNumber(a.price, b.price, 0)),
    rating: pickNumber(a.rating, b.rating, 0),
    image: mergedImage,
    images: mergedMedia.filter((item) => inferMediaType(item) === "image"),
    videos: mergedMedia.filter((item) => inferMediaType(item) === "video"),
    media: mergedMedia,
    moq: pickNumber(a.moq, b.moq, 0),
    stock: pickNumber(a.stock, b.stock, 0),
    description: (typeof a.description === "object" ? a.description : (typeof b.description === "object" ? b.description : asCleanText(a.description || b.description || ""))),
    keywords: Array.isArray(a.keywords) && a.keywords.length ? a.keywords : (Array.isArray(b.keywords) ? b.keywords : []),
    sku: asCleanText(a.sku || b.sku || ""),
    status: asCleanText(a.status || b.status || "active", "active").toLowerCase(),
    fulfillment: asCleanText(a.fulfillment || b.fulfillment || "fbm", "fbm").toLowerCase(),
    featured: Boolean((a.featured ?? b.featured) || false)
  });
}

/* ==========================================================================
   Phase 98.5 — Universal Product Data Adapter
   Normalizes sparse, rich, legacy and API-shaped catalog rows into one
   deterministic view model so every product renders the same flagship PDP.
   ========================================================================== */
function toFinitePdpNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function normalizeVariantOptions(product) {
  const source = product && typeof product === "object" ? product : {};
  const raw = Array.isArray(source.variants) ? source.variants : [];
  const options = raw.map((item, index) => {
    if (item && typeof item === "object") {
      const label = asCleanText(item.label || item.name || item.value || item.title || "");
      if (!label) return null;
      return {
        id: asCleanText(item.id || item.value || label, `variant-${index + 1}`),
        label,
        value: asCleanText(item.value || item.id || label),
        selected: Boolean(item.selected || item.isSelected || item.default || index === 0),
        available: item.available !== false && item.inStock !== false && item.disabled !== true
      };
    }
    const label = asCleanText(item);
    if (!label) return null;
    return {
      id: `variant-${index + 1}`,
      label,
      value: label,
      selected: index === 0,
      available: true
    };
  }).filter(Boolean);

  if (options.length && !options.some((option) => option.selected && option.available)) {
    const firstAvailable = options.find((option) => option.available) || options[0];
    if (firstAvailable) firstAvailable.selected = true;
  }
  return options;
}

function normalizeSpecArray(value) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (item && typeof item === "object") {
        return asCleanText(item.label || item.name || item.value || item.text || item.title || "");
      }
      return asCleanText(item);
    })
    .map((item) => item.replace(/^[-•\s]+/, "").trim())
    .filter(Boolean)
    .slice(0, 24);
}

function normalizePdpSpecs(product) {
  const source = product && typeof product === "object" ? product : {};
  const raw = source.aboutSpecs || source.specs;
  if (Array.isArray(raw)) {
    return normalizeSpecArray(raw);
  }
  if (raw && typeof raw === "object") {
    if (Array.isArray(raw.en)) return normalizeSpecArray(raw.en);
    const firstArray = Object.values(raw).find((value) => Array.isArray(value));
    if (firstArray) return normalizeSpecArray(firstArray);
  }
  return [];
}

function normalizeProductView(product) {
  const source = product && typeof product === "object" ? product : {};
  const id = asCleanText(source.id);
  const name = asCleanText(source.name || source.title, id ? `Product #${id}` : "Unknown Product");
  const category = asCleanText(source.category, "accessory").toLowerCase();
  const segment = asCleanText(source.segment, "b2c").toLowerCase();
  const brand = asCleanText(source.brand, "Generic");

  const rawPrice = toFinitePdpNumber(source.price, 0);
  const price = rawPrice > 0 ? Math.round(rawPrice * 100) / 100 : 0;
  const rawListPrice = toFinitePdpNumber(
    source.listPrice != null ? source.listPrice : (source.mrp != null ? source.mrp : price),
    price
  );
  const listPrice = Math.max(price, Math.round(rawListPrice * 100) / 100);
  const discountPercent = listPrice > price && listPrice > 0
    ? Math.round(((listPrice - price) / listPrice) * 100)
    : 0;

  const rating = Math.min(5, Math.max(0, Math.round(toFinitePdpNumber(source.rating, 0) * 100) / 100));
  const reviewCount = Math.max(0, Math.floor(toFinitePdpNumber(source.reviewCount, 0)));
  const stockValue = Number(source.stock);
  const stock = Number.isFinite(stockValue) ? Math.max(0, Math.floor(stockValue)) : 0;
  const moq = Math.max(0, Math.floor(toFinitePdpNumber(source.moq, 0)));

  const media = buildProductMedia({
    ...source,
    image: source.image,
    images: source.images,
    media: source.media,
    videos: source.videos
  });
  const imageList = media.filter((item) => inferMediaType(item) === "image");
  const image = normalizeImageUrl(source.image || "") || imageList[0] || FALLBACK_IMAGE_URL;
  const description = source.description && typeof source.description === "object" && !Array.isArray(source.description)
    ? source.description
    : asCleanText(source.description || "");
  const specs = normalizePdpSpecs(source);
  const keywords = Array.isArray(source.keywords)
    ? source.keywords.map((item) => asCleanText(item)).filter(Boolean)
    : parseKeywordList(source.keywords);
  const variants = normalizeVariantOptions(source);

  return {
    ...source,
    id,
    name,
    title: source.title || name,
    brand,
    category,
    segment,
    price,
    listPrice,
    discountPercent,
    rating,
    reviewCount,
    stock,
    moq,
    sku: asCleanText(source.sku, id ? `EM-${id}` : "EM-0000"),
    status: asCleanText(source.status, "active").toLowerCase(),
    fulfillment: asCleanText(source.fulfillment, "fbm").toLowerCase(),
    featured: Boolean(source.featured),
    image,
    images: imageList.length ? imageList : [FALLBACK_IMAGE_URL],
    media: media.length ? media : [FALLBACK_IMAGE_URL],
    description,
    keywords,
    aboutSpecs: source.aboutSpecs || null,
    specs,
    variants
  };
}
window.normalizeProductView = normalizeProductView;

function buildProductMedia(product) {
  const flattened = [
    ...parseMediaEntries(product.media),
    ...parseMediaEntries(product.images),
    ...parseMediaEntries(product.videos),
    ...parseMediaEntries(product.image || "")
  ];

  const merged = flattened
    .map((item) => normalizeImageUrl(item))
    .filter(Boolean);
  const unique = [...new Set(merged)];
  return unique.length ? unique : [FALLBACK_IMAGE_URL];
}

function findMediaIndexBySource(src, indexHint = null) {
  if (Number.isInteger(indexHint) && indexHint >= 0 && indexHint < currentMediaItems.length) {
    return indexHint;
  }
  const normalized = normalizeImageUrl(src);
  return Math.max(0, currentMediaItems.findIndex((item) => normalizeImageUrl(item) === normalized));
}

function nextRenderableMediaIndex(fromIndex) {
  if (!currentMediaItems.length) {
    return -1;
  }
  for (let offset = 1; offset <= currentMediaItems.length; offset += 1) {
    const idx = (fromIndex + offset) % currentMediaItems.length;
    if (!failedMediaIndexes.has(idx)) {
      return idx;
    }
  }
  return -1;
}

function setMainMedia(src, indexHint = null) {
  const mediaUrl = normalizeImageUrl(src);
  if (!mediaUrl) {
    return;
  }
  const mediaIndex = findMediaIndexBySource(src, indexHint);
  currentMediaIndex = mediaIndex;
  if (inferMediaType(mediaUrl) === "video") {
    productImage.hidden = true;
    productVideo.hidden = false;
    productVideo.onerror = () => {
      failedMediaIndexes.add(mediaIndex);
      productVideo.hidden = true;
      productVideo.removeAttribute("src");
      const nextIndex = nextRenderableMediaIndex(mediaIndex);
      if (nextIndex >= 0) {
        setMainMedia(currentMediaItems[nextIndex], nextIndex);
        return;
      }
      productImage.hidden = false;
      productImage.src = FALLBACK_IMAGE_URL;
      setZoomSource(FALLBACK_IMAGE_URL);
    };
    productVideo.src = mediaUrl;
    productVideo.muted = true;
    productVideo.preload = "metadata";
    productVideo.onloadeddata = () => {
      productVideo.play().catch(() => {});
    };
    setZoomSource("");
    hideZoomPane();
    return;
  }
  productVideo.hidden = true;
  productVideo.removeAttribute("src");
  productImage.hidden = false;
  productImage.onerror = () => {
    failedMediaIndexes.add(mediaIndex);
    const nextIndex = nextRenderableMediaIndex(mediaIndex);
    if (nextIndex >= 0) {
      setMainMedia(currentMediaItems[nextIndex], nextIndex);
      return;
    }
    productImage.src = FALLBACK_IMAGE_URL;
    setZoomSource(FALLBACK_IMAGE_URL);
  };
  productImage.src = mediaUrl;
  setZoomSource(mediaUrl);
}

function renderMediaThumbs(mediaItems) {
  if (!mediaThumbRail) {
    return;
  }
  mediaThumbRail.innerHTML = mediaItems.map((item, index) => {
    const type = inferMediaType(item);
    const preview = type === "video"
      ? `<video src="${item}" muted playsinline preload="metadata"></video>`
      : `<img class="thumb-media" src="${item}" alt="Media ${index + 1}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">`;
    return `<button type="button" class="thumb${index === 0 ? " active" : ""}" data-media-index="${index}" aria-label="Media ${index + 1}">${preview}</button>`;
  }).join("");

  const buttons = Array.from(mediaThumbRail.querySelectorAll("button.thumb"));
  const thumbImages = Array.from(mediaThumbRail.querySelectorAll("img.thumb-media"));
  thumbImages.forEach((img) => {
    img.addEventListener("error", () => {
      if (img.src !== FALLBACK_IMAGE_URL) {
        img.src = FALLBACK_IMAGE_URL;
      } else {
        const hasAnotherFallback = thumbImages.some((other) => other !== img && other.src === FALLBACK_IMAGE_URL && other.closest("button.thumb")?.style.display !== "none");
        if (hasAnotherFallback) {
          const btn = img.closest("button.thumb");
          if (btn) {
            btn.style.display = "none";
          }
          return;
        }
        const btn = img.closest("button.thumb");
        if (btn) {
          btn.style.display = "none";
        }
      }
    });
  });
  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      const idx = Number(button.getAttribute("data-media-index") || 0);
      buttons.forEach((node) => node.classList.remove("active"));
      button.classList.add("active");
      currentMediaIndex = idx;
      setMainMedia(mediaItems[idx] || mediaItems[0], idx);
    });
  });
}

function hideZoomPane() {
  if (imageZoomPane) {
    imageZoomPane.classList.remove("show");
  }
  if (imageZoomLens) {
    imageZoomLens.classList.remove("show");
    imageZoomLens.style.display = "none";
  }
}

function setZoomSource(src) {
  if (!imageZoomPane) {
    return;
  }
  const normalized = normalizeImageUrl(src);
  zoomSourceImage = normalized;
  imageZoomPane.style.backgroundImage = normalized ? `url("${normalized}")` : "";
}

function updateZoomPanePosition(event) {
  if (!imageZoomPane || !productImage || productImage.hidden || !zoomSourceImage) {
    hideZoomPane();
    return;
  }
  if (window.matchMedia("(max-width: 1180px)").matches) {
    hideZoomPane();
    return;
  }

  const stage = productImageStage || (productImage ? productImage.parentElement : null);
  const imgBounds = productImage.getBoundingClientRect();
  const stageBounds = stage ? stage.getBoundingClientRect() : imgBounds;

  if (!imgBounds.width || !imgBounds.height) {
    hideZoomPane();
    return;
  }

  const cursorX = event.clientX;
  const cursorY = event.clientY;

  // Verify cursor is within image bounds
  if (
    cursorX < imgBounds.left ||
    cursorX > imgBounds.right ||
    cursorY < imgBounds.top ||
    cursorY > imgBounds.bottom
  ) {
    hideZoomPane();
    return;
  }

  const lensW = 140;
  const lensH = 140;

  const mouseImgX = cursorX - imgBounds.left;
  const mouseImgY = cursorY - imgBounds.top;

  const maxLensX = Math.max(0, imgBounds.width - lensW);
  const maxLensY = Math.max(0, imgBounds.height - lensH);

  const clampedLensX = Math.max(0, Math.min(maxLensX, mouseImgX - lensW / 2));
  const clampedLensY = Math.max(0, Math.min(maxLensY, mouseImgY - lensH / 2));

  const offsetInStageX = imgBounds.left - stageBounds.left;
  const offsetInStageY = imgBounds.top - stageBounds.top;

  if (imageZoomLens) {
    imageZoomLens.style.width = `${lensW}px`;
    imageZoomLens.style.height = `${lensH}px`;
    imageZoomLens.style.left = `${offsetInStageX + clampedLensX}px`;
    imageZoomLens.style.top = `${offsetInStageY + clampedLensY}px`;
    imageZoomLens.style.display = "block";
    imageZoomLens.classList.add("show");
  }

  const xRatio = maxLensX > 0 ? clampedLensX / maxLensX : 0.5;
  const yRatio = maxLensY > 0 ? clampedLensY / maxLensY : 0.5;

  imageZoomPane.style.backgroundPosition = `${xRatio * 100}% ${yRatio * 100}%`;
  imageZoomPane.classList.add("show");
}

function bindZoomEvents() {
  if (zoomBound || !productImage) {
    return;
  }
  zoomBound = true;

  const targetEl = productImageStage || productImage;

  targetEl.addEventListener("mousemove", updateZoomPanePosition);
  targetEl.addEventListener("mouseenter", updateZoomPanePosition);
  targetEl.addEventListener("mouseleave", hideZoomPane);

  productImage.addEventListener("mousemove", updateZoomPanePosition);
  productImage.addEventListener("mouseenter", updateZoomPanePosition);
  productImage.addEventListener("mouseleave", hideZoomPane);

  targetEl.addEventListener("wheel", (event) => {
    if (window.matchMedia("(max-width: 1180px)").matches) {
      return;
    }
    event.preventDefault();
    const delta = event.deltaY > 0 ? -20 : 20;
    zoomPaneScale = Math.max(160, Math.min(450, zoomPaneScale + delta));
    if (imageZoomPane) {
      imageZoomPane.style.backgroundSize = `${zoomPaneScale}%`;
    }
    updateZoomPanePosition(event);
  }, { passive: false });

  productImage.addEventListener("touchstart", (event) => {
    if (event.touches.length === 2) {
      pinchStartDistance = Math.hypot(
        event.touches[0].clientX - event.touches[1].clientX,
        event.touches[0].clientY - event.touches[1].clientY
      );
      pinchStartScale = pinchScale;
    }
  }, { passive: true });
  productImage.addEventListener("touchmove", (event) => {
    if (event.touches.length !== 2) {
      return;
    }
    event.preventDefault();
    const distance = Math.hypot(
      event.touches[0].clientX - event.touches[1].clientX,
      event.touches[0].clientY - event.touches[1].clientY
    );
    if (!pinchStartDistance) {
      pinchStartDistance = distance;
      pinchStartScale = pinchScale;
      return;
    }
    pinchScale = Math.max(1, Math.min(4, pinchStartScale * (distance / pinchStartDistance)));
    productImage.style.transform = `scale(${pinchScale})`;
  }, { passive: false });
  productImage.addEventListener("touchend", () => {
    if (pinchScale < 1.01) {
      pinchScale = 1;
      productImage.style.transform = "scale(1)";
    }
    pinchStartDistance = 0;
  }, { passive: true });

  window.addEventListener("scroll", hideZoomPane, { passive: true });
  window.addEventListener("resize", hideZoomPane, { passive: true });
}

function renderFullscreenThumbs() {
  if (!fullscreenThumbs) {
    return;
  }
  const filtered = currentMediaItems
    .map((item, index) => ({ item, index, type: inferMediaType(item) }))
    .filter((entry) => fsMediaFilter === "videos" ? entry.type === "video" : entry.type === "image");
  const fallback = filtered.length ? filtered : currentMediaItems.map((item, index) => ({ item, index, type: inferMediaType(item) }));

  fullscreenThumbs.innerHTML = fallback.map((entry) => {
    const { item, index, type } = entry;
    const preview = type === "video"
      ? `<video src="${item}" muted playsinline preload="metadata"></video>`
      : `<img class="fullscreen-thumb-media" src="${item}" alt="Fullscreen media ${index + 1}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">`;
    return `<button type="button" class="fullscreen-thumb${index === currentMediaIndex ? " active" : ""}" data-fs-index="${index}">${preview}</button>`;
  }).join("");

  Array.from(fullscreenThumbs.querySelectorAll("img.fullscreen-thumb-media")).forEach((img) => {
    img.addEventListener("error", () => {
      if (img.src !== FALLBACK_IMAGE_URL) {
        img.src = FALLBACK_IMAGE_URL;
      } else {
        const siblings = Array.from(fullscreenThumbs.querySelectorAll("img.fullscreen-thumb-media"));
        const hasAnotherFallback = siblings.some((other) => other !== img && other.src === FALLBACK_IMAGE_URL && other.closest("button.fullscreen-thumb")?.style.display !== "none");
        if (hasAnotherFallback) {
          const btn = img.closest("button.fullscreen-thumb");
          if (btn) {
            btn.style.display = "none";
          }
          return;
        }
        const btn = img.closest("button.fullscreen-thumb");
        if (btn) {
          btn.style.display = "none";
        }
      }
    });
  });

  Array.from(fullscreenThumbs.querySelectorAll("button.fullscreen-thumb")).forEach((button) => {
    button.addEventListener("click", () => {
      const index = Number(button.getAttribute("data-fs-index") || 0);
      showFullscreenMedia(index);
    });
  });

  const activeThumb = fullscreenThumbs.querySelector("button.fullscreen-thumb.active");
  if (activeThumb) {
    activeThumb.scrollIntoView({ block: "nearest" });
  }
  updateThumbNavButtons();
}

function scrollFullscreenThumbs(direction) {
  if (!fullscreenThumbs) {
    return;
  }
  const delta = direction === "up"
    ? -Math.max(100, Math.floor(fullscreenThumbs.clientHeight * 0.55))
    : Math.max(100, Math.floor(fullscreenThumbs.clientHeight * 0.55));
  fullscreenThumbs.scrollBy({ top: delta, behavior: "smooth" });
  window.setTimeout(updateThumbNavButtons, 160);
}

function updateThumbNavButtons() {
  if (!fullscreenThumbs) {
    return;
  }
  const maxScroll = Math.max(0, fullscreenThumbs.scrollHeight - fullscreenThumbs.clientHeight);
  const top = Math.max(0, Math.floor(fullscreenThumbs.scrollTop));
  if (fsThumbUpBtn) {
    fsThumbUpBtn.disabled = top <= 0;
  }
  if (fsThumbDownBtn) {
    fsThumbDownBtn.disabled = top >= maxScroll - 1;
  }
}

function updateFullscreenTabState() {
  if (fsTabImages) {
    fsTabImages.classList.toggle("active", fsMediaFilter === "images");
  }
  if (fsTabVideos) {
    fsTabVideos.classList.toggle("active", fsMediaFilter === "videos");
  }
}

function applyFullscreenZoom() {
  const scale = Math.max(1, Math.min(4, fsZoomScale));
  fsZoomScale = scale;
  if (!fullscreenImage.hidden) {
    fullscreenImage.style.transform = `scale(${scale})`;
  }
  if (!fullscreenVideo.hidden) {
    fullscreenVideo.style.transform = `scale(${scale})`;
  }
  if (fsZoomOutBtn) {
    fsZoomOutBtn.disabled = scale <= 1.001;
  }
}

function showFullscreenMedia(index) {
  if (!currentMediaItems.length) {
    return;
  }
  currentMediaIndex = Math.max(0, Math.min(currentMediaItems.length - 1, index));
  const mediaUrl = normalizeImageUrl(currentMediaItems[currentMediaIndex]);
  if (inferMediaType(mediaUrl) === "video") {
    fullscreenImage.hidden = true;
    fullscreenVideo.hidden = false;
    fullscreenVideo.src = mediaUrl;
    fullscreenVideo.muted = true;
    fullscreenVideo.preload = "metadata";
    fullscreenVideo.style.width = "auto";
    fullscreenVideo.style.height = "auto";
    fullscreenVideo.style.maxWidth = "100%";
    fullscreenVideo.style.maxHeight = "100%";
    fullscreenVideo.style.objectFit = "contain";
    fullscreenVideo.onloadeddata = () => {
      fullscreenVideo.play().catch(() => {});
    };
    fullscreenVideo.onerror = () => {
      const firstImage = currentMediaItems.findIndex((item) => inferMediaType(item) === "image");
      if (firstImage >= 0) {
        fsMediaFilter = "images";
        updateFullscreenTabState();
        showFullscreenMedia(firstImage);
      } else {
        fullscreenVideo.hidden = true;
        fullscreenVideo.removeAttribute("src");
        fullscreenImage.hidden = false;
        fullscreenImage.src = FALLBACK_IMAGE_URL;
      }
    };
    fsZoomScale = 1;
    if (fsZoomInBtn) {
      fsZoomInBtn.disabled = true;
    }
  } else {
    fullscreenVideo.hidden = true;
    fullscreenVideo.removeAttribute("src");
    fullscreenImage.hidden = false;
    fullscreenImage.src = mediaUrl;
    fullscreenImage.style.width = "auto";
    fullscreenImage.style.height = "auto";
    fullscreenImage.style.maxWidth = "100%";
    fullscreenImage.style.maxHeight = "100%";
    fullscreenImage.style.objectFit = "contain";
    if (fsZoomInBtn) {
      fsZoomInBtn.disabled = false;
    }
    fullscreenImage.onerror = () => {
      fullscreenImage.src = FALLBACK_IMAGE_URL;
    };
  }
  applyFullscreenZoom();
  renderFullscreenThumbs();
}

function openFullscreenViewer(startIndex = 0) {
  if (!fullscreenViewer || !currentMediaItems.length) {
    return;
  }
  pinchScale = 1;
  if (productImage) {
    productImage.style.transform = "scale(1)";
  }
  fullscreenViewer.hidden = false;
  document.body.style.overflow = "hidden";
  if (fullscreenTitle) {
    fullscreenTitle.textContent = productName ? String(productName.textContent || "").trim() : "";
  }
  const startType = inferMediaType(currentMediaItems[Math.max(0, Math.min(currentMediaItems.length - 1, startIndex))] || "");
  fsMediaFilter = startType === "video" ? "videos" : "images";
  updateFullscreenTabState();
  fsZoomScale = 1;
  showFullscreenMedia(startIndex);
}

function closeFullscreenViewer() {
  if (!fullscreenViewer) {
    return;
  }
  fullscreenViewer.hidden = true;
  fullscreenVideo.pause();
  fullscreenVideo.removeAttribute("src");
  fsZoomScale = 1;
  if (fullscreenImage) {
    fullscreenImage.style.transform = "scale(1)";
  }
  if (fullscreenVideo) {
    fullscreenVideo.style.transform = "scale(1)";
  }
  document.body.style.overflow = "";
}

function renderRelatedProducts(items) {
  if (!relatedBlock || !relatedGrid) {
    return;
  }
  if (!Array.isArray(items) || !items.length) {
    relatedGrid.innerHTML = "";
    relatedBlock.hidden = true;
    return;
  }
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  relatedGrid.innerHTML = items.map((item) => {
    const locTitle = (window.getLocalizedTitle ? window.getLocalizedTitle(item, currentLang) : (item.title || item.name || "")).trim();
    return `
      <a href="product-detail.html?id=${encodeURIComponent(item.id)}" class="related-item">
        <img src="${normalizeImageUrl(item.image) || FALLBACK_IMAGE_URL}" alt="${escapeHtml(locTitle)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">
        <p>${escapeHtml(locTitle)}</p>
      </a>
    `;
  }).join("");
  relatedBlock.hidden = false;
}

function buildRelatedProducts(product, candidates) {
  const selectedFamily = getProductCategoryFamily(product);
  const selectedPrice = Number(product.price || 0);
  return mergeProductListsById(candidates)
    .filter((item) => item.id !== product.id && String(item.status || "active").toLowerCase() === "active")
    .map((item) => {
      let score = Number(item.rating || 0);
      if (item.brand === product.brand) {
        score += 8;
      }
      if (getProductCategoryFamily(item) === selectedFamily) {
        score += 6;
      }
      if (item.segment === product.segment) {
        score += 2;
      }
      if (item.featured) {
        score += 1.5;
      }
      if (Number(item.stock || 0) > 0) {
        score += 1;
      }
      if (selectedPrice > 0) {
        const priceDeltaRatio = Math.abs(Number(item.price || 0) - selectedPrice) / selectedPrice;
        score += Math.max(0, 2 - priceDeltaRatio);
      }
      return { item, score };
    })
    .sort((a, b) => b.score - a.score || Number(a.item.price || 0) - Number(b.item.price || 0))
    .map((entry) => entry.item)
    .slice(0, 4);
}

async function hydrateRelatedProducts(product) {
  const localCandidates = mergeProductListsById(Object.values(loadCatalogMap()), allProducts);
  renderRelatedProducts(buildRelatedProducts(product, localCandidates));

  const remoteCandidates = await fetchCatalogProductsFromApi();
  if (!remoteCandidates.length) {
    return;
  }
  const mergedRemote = mergeProductListsById(remoteCandidates, localCandidates);
  renderRelatedProducts(buildRelatedProducts(product, mergedRemote));
  renderCompareSimilarItems(product, mergedRemote);
}

/* ==========================================================================
   Phase 99 extended — From the Manufacturer A+ Content & Compare Similar
   ========================================================================== */
function getPdpExchangeConditionTier(condition) {
  const source = condition && typeof condition === "object"
    ? condition
    : (typeof condition === "string" ? { label: condition } : {});
  if (source.label) return asCleanText(source.label.value || source.label, "Good");
  const power = String(source.power || "yes").toLowerCase();
  const screen = String(source.screen || "flawless").toLowerCase();
  const body = String(source.body || "flawless").toLowerCase();
  if (power !== "yes") return "Fair - Needs Repair";
  if (screen === "flawless" && body === "flawless") return "Excellent";
  if (screen === "minor" && body === "flawless") return "Very Good";
  if (screen === "heavy" || screen === "cracked" || body === "heavy") return "Fair";
  return "Good";
}

function getPdpWarrantySummary(product, t) {
  const explicit = asCleanText(product && (product.warrantyDuration || product.warrantySummary || product.warranty));
  if (explicit) return explicit;
  const specs = Array.isArray(product && product.specs)
    ? product.specs
    : (Array.isArray(product && product.aboutSpecs) ? product.aboutSpecs : []);
  const warrantySpec = specs.find((item) => /warranty/i.test(String(item || "")));
  if (warrantySpec) return String(warrantySpec).replace(/^[-•\s]+/, "").trim();
  if (product && product.isRenewed) return (t && t.p99x_warranty_renewed) || "6 Months ElectroMart Warranty";
  return (t && t.p99x_warranty_default) || "1-Year Manufacturer Warranty";
}

function renderAplusBrandContent(product) {
  const block = document.getElementById("aplusBrandBlock");
  if (!block || !product) return;
  const normalized = normalizeProductView(product);
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = getPdpTranslations();
  const brand = asCleanText(normalized.brand, "ElectroMart");
  const displayName = (window.getLocalizedTitle ? window.getLocalizedTitle(normalized, currentLang) : (normalized.title || normalized.name)) || normalized.name || "ElectroMart Product";
  const family = getProductCategoryFamily(normalized);
  const specSource = Array.isArray(normalized.specs) && normalized.specs.length
    ? normalized.specs
    : (Array.isArray(specMap[family]) ? specMap[family] : []);
  const highlights = specSource.map((item) => asCleanText(item)).filter(Boolean).slice(0, 3);
  const specCards = highlights.length ? highlights : ["ElectroMart Quality Assured", "Fast Delivery", "GST Invoice Available"];
  const warranty = getPdpWarrantySummary(normalized, t);
  const storyTemplate = t.p99x_aplus_story || "{brand} {name} is engineered for reliable everyday performance and backed by ElectroMart quality checks.";
  const story = String(storyTemplate).replace("{brand}", brand).replace("{name}", displayName);
  const fromLabel = t.p99x_aplus_from_manufacturer || "From the Manufacturer";
  const titleLabel = t.p99x_aplus_title || "A+ Brand Highlights";
  const specTitle = t.p99x_aplus_specs_title || "Engineered highlights";
  const warrantyTitle = t.p99x_aplus_warranty_title || "Warranty & Support";
  const assuranceTitle = t.p99x_aplus_assurance_title || "ElectroMart Assurance";
  const assuranceText = t.p99x_aplus_assurance_text || "Genuine product with GST invoice and easy returns.";
  const categoryLabel = (window.getLocalizedCategory ? window.getLocalizedCategory(family, currentLang) : "") || formatCategoryLabel(family);

  block.innerHTML = `
    <div class="pdp-aplus-brand__banner">
      <span class="pdp-aplus-brand__kicker" data-i18n="p99x_aplus_from_manufacturer">${escapeHtml(fromLabel)}</span>
      <h2 id="aplusBrandTitle" data-i18n="p99x_aplus_title">${escapeHtml(titleLabel)}</h2>
      <p class="pdp-aplus-brand__story" data-i18n="p99x_aplus_story" data-i18n-brand="${escapeAttribute(brand)}" data-i18n-name="${escapeAttribute(displayName)}">${escapeHtml(story)}</p>
      <div class="pdp-aplus-brand__badges">
        <span class="pdp-aplus-brand__badge">${escapeHtml(brand)}</span>
        <span class="pdp-aplus-brand__badge">${escapeHtml(categoryLabel)}</span>
        <span class="pdp-aplus-brand__badge">${escapeHtml(warranty)}</span>
      </div>
    </div>
    <div class="pdp-aplus-brand__grid">
      <h3 class="pdp-aplus-brand__section-title">${escapeHtml(specTitle)}</h3>
      <div class="pdp-aplus-brand__cards">
        ${specCards.map((highlight, index) => `
          <article class="pdp-aplus-spec-card">
            <span class="pdp-aplus-spec-card__num">${String(index + 1).padStart(2, "0")}</span>
            <strong>${escapeHtml(highlight)}</strong>
            <p>${escapeHtml(displayName)} · ${escapeHtml(brand)}</p>
          </article>
        `).join("")}
        <article class="pdp-aplus-spec-card pdp-aplus-spec-card--warranty">
          <span class="pdp-aplus-spec-card__num">✓</span>
          <strong>${escapeHtml(warrantyTitle)}</strong>
          <p>${escapeHtml(warranty)}</p>
        </article>
        <article class="pdp-aplus-spec-card pdp-aplus-spec-card--assurance">
          <span class="pdp-aplus-spec-card__num">★</span>
          <strong>${escapeHtml(assuranceTitle)}</strong>
          <p>${escapeHtml(assuranceText)}</p>
        </article>
      </div>
    </div>
  `;
  block.hidden = false;
}
window.renderAplusBrandContent = renderAplusBrandContent;

function getSimilarCandidatePool(extraCandidates) {
  const lists = [Array.isArray(extraCandidates) ? extraCandidates : [], Object.values(loadCatalogMap()), allProducts];
  if (Array.isArray(window.EM_CATALOG) && window.EM_CATALOG.length) {
    lists.push(window.EM_CATALOG);
  }
  return mergeProductListsById(...lists);
}

function selectSimilarProducts(product, candidates) {
  const current = normalizeProductView(product);
  const pool = mergeProductListsById(Array.isArray(candidates) ? candidates : [])
    .filter((item) => String(item.id) !== String(current.id) && String(item.status || "active").toLowerCase() === "active");
  const currentCategory = String(current.category || "").toLowerCase();
  const currentFamily = getProductCategoryFamily(current);
  const sameCategory = pool.filter((item) => currentCategory && String(item.category || "").toLowerCase() === currentCategory);
  const sameFamily = pool.filter((item) => getProductCategoryFamily(item) === currentFamily);
  const primaryPool = sameCategory.length >= 3
    ? sameCategory
    : (sameFamily.length >= 3
      ? sameFamily
      : (sameCategory.length ? sameCategory : (sameFamily.length ? sameFamily : pool)));
  const primaryIds = new Set(primaryPool.map((item) => String(item.id)));
  const remaining = pool.filter((item) => !primaryIds.has(String(item.id)));
  const currentPrice = Number(current.price || 0);
  const scoreProduct = (item) => {
    let score = 0;
    if (currentCategory && String(item.category || "").toLowerCase() === currentCategory) score += 100;
    if (getProductCategoryFamily(item) === currentFamily) score += 50;
    if (item.brand && item.brand === current.brand) score += 10;
    if (Number(item.stock || 0) > 0) score += 3;
    score += Math.max(0, Number(item.rating || 0));
    if (currentPrice > 0) {
      const delta = Math.abs(Number(item.price || 0) - currentPrice) / currentPrice;
      score += Math.max(0, 4 - delta * 2);
    }
    return score;
  };
  return [...primaryPool, ...remaining]
    .map((item) => ({ item, score: scoreProduct(item) }))
    .sort((left, right) => right.score - left.score
      || Number(right.item.rating || 0) - Number(left.item.rating || 0)
      || String(left.item.id).localeCompare(String(right.item.id)))
    .slice(0, 3)
    .map((entry) => entry.item);
}

function renderCompareSimilarItems(product, candidates) {
  const block = document.getElementById("compareSimilarBlock");
  const table = document.getElementById("compareSimilarTable");
  if (!block || !table || !product) return;
  const normalized = normalizeProductView(product);
  const t = getPdpTranslations();
  const candidatePool = Array.isArray(candidates) && candidates.length
    ? mergeProductListsById(candidates)
    : getSimilarCandidatePool();
  const similarItems = selectSimilarProducts(normalized, candidatePool);
  if (!similarItems.length) {
    table.innerHTML = "";
    block.hidden = true;
    return;
  }
  const columns = [normalized, ...similarItems];
  const featureHeader = t.p99x_compare_feature_col || "Feature";
  const ratingLabel = t.p99x_compare_rating || "Rating";
  const priceLabel = t.p99x_compare_price || "Price";
  const specsLabel = t.p99x_compare_key_specs || "Key specs";
  const warrantyLabel = t.p99x_compare_warranty || "Warranty";
  const cartLabel = t.p99x_compare_add_to_cart || t.add_to_cart || "Add to Cart";
  const addedLabel = t.p99x_compare_added || "✓ Added";
  const outOfStockLabel = t.p99x_compare_out_of_stock || t.out_of_stock || "Out of Stock";
  const thisItemLabel = t.p99x_compare_this_item || "This item";

  const specsFor = (item) => {
    const family = getProductCategoryFamily(item);
    const source = Array.isArray(item.specs) && item.specs.length
      ? item.specs
      : (Array.isArray(specMap[family]) ? specMap[family] : []);
    return source.map((entry) => asCleanText(entry)).filter(Boolean).slice(0, 3);
  };

  const headerCells = columns.map((item, index) => {
    const title = (window.getLocalizedTitle ? window.getLocalizedTitle(item, "en") : "") || item.title || item.name || "Product";
    const currentClass = index === 0 ? " is-current" : "";
    const badge = index === 0 ? `<span class="pdp-compare-current-tag">${escapeHtml(thisItemLabel)}</span>` : "";
    return `
      <th scope="col" class="pdp-compare-product-col${currentClass}">
        <div class="pdp-compare-product-head">
          ${badge}
          <img src="${escapeAttribute(normalizeImageUrl(item.image) || FALLBACK_IMAGE_URL)}" alt="${escapeAttribute(title)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="88" height="88">
          <a href="product-detail.html?id=${encodeURIComponent(item.id)}" class="pdp-compare-product-link">${escapeHtml(title)}</a>
          <small class="pdp-compare-product-brand">${escapeHtml(asCleanText(item.brand, "ElectroMart"))}</small>
        </div>
      </th>
    `;
  }).join("");

  const ratingRow = columns.map((item, index) => {
    const rating = Number(item.rating || 0);
    const reviewCount = Math.max(0, Math.floor(Number(item.reviewCount || 0)));
    return `<td class="${index === 0 ? "is-current" : ""}"><span class="pdp-compare-rating">★ ${rating.toFixed(1)}</span>${reviewCount ? ` <small>(${reviewCount.toLocaleString("en-IN")})</small>` : ""}</td>`;
  }).join("");

  const priceRow = columns.map((item, index) => {
    const price = Number(item.price || 0);
    const listPrice = Math.max(price, Number(item.listPrice || price));
    const discount = listPrice > price && listPrice > 0 ? Math.round(((listPrice - price) / listPrice) * 100) : 0;
    return `
      <td class="${index === 0 ? "is-current" : ""}">
        <strong class="pdp-compare-price">${money(price)}</strong>
        ${listPrice > price ? `<small class="pdp-compare-mrp">${money(listPrice)}</small>${discount > 0 ? `<span class="pdp-compare-discount">${discount}% off</span>` : ""}` : ""}
      </td>
    `;
  }).join("");

  const specsRow = columns.map((item, index) => {
    const specs = specsFor(item);
    return `<td class="${index === 0 ? "is-current" : ""}"><ul class="pdp-compare-spec-list">${specs.map((spec) => `<li>${escapeHtml(spec)}</li>`).join("")}</ul></td>`;
  }).join("");

  const warrantyRow = columns.map((item, index) => {
    return `<td class="${index === 0 ? "is-current" : ""}"><span class="pdp-compare-warranty">${escapeHtml(getPdpWarrantySummary(item, t))}</span></td>`;
  }).join("");

  const cartRow = columns.map((item, index) => {
    const inStock = Number(item.stock) > 0;
    const label = inStock ? cartLabel : outOfStockLabel;
    return `
      <td class="${index === 0 ? "is-current" : ""}">
        <button type="button" class="pdp-compare-add-btn" data-compare-add-id="${escapeAttribute(item.id)}" ${inStock ? "" : "disabled"} aria-label="${escapeAttribute(`${label}: ${item.name || "Product"}`)}">${escapeHtml(label)}</button>
      </td>
    `;
  }).join("");

  table.innerHTML = `
    <thead>
      <tr>
        <th scope="col" class="pdp-compare-feature-col">${escapeHtml(featureHeader)}</th>
        ${headerCells}
      </tr>
    </thead>
    <tbody>
      <tr><th scope="row">${escapeHtml(ratingLabel)}</th>${ratingRow}</tr>
      <tr><th scope="row">${escapeHtml(priceLabel)}</th>${priceRow}</tr>
      <tr><th scope="row">${escapeHtml(specsLabel)}</th>${specsRow}</tr>
      <tr><th scope="row">${escapeHtml(warrantyLabel)}</th>${warrantyRow}</tr>
      <tr><th scope="row">${escapeHtml(cartLabel)}</th>${cartRow}</tr>
    </tbody>
  `;
  table.querySelectorAll("[data-compare-add-id]").forEach((button) => {
    button.addEventListener("click", () => {
      if (button.disabled) return;
      const targetId = String(button.getAttribute("data-compare-add-id") || "").trim();
      if (!targetId) return;
      addProductToCart(targetId, 1);
      button.textContent = addedLabel;
      button.classList.add("is-added");
      if (typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
        window.dispatchEvent(new CustomEvent("cart:updated"));
      }
    });
  });
  block.hidden = false;
}
window.selectSimilarProducts = selectSimilarProducts;
window.renderCompareSimilarItems = renderCompareSimilarItems;

function renderProductInfoTable(product, stockCount, categoryFamily, price, listPrice) {
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : (window.EM_TRANSLATIONS ? window.EM_TRANSLATIONS.en : {});

  const statusUpper = String(product.status || "active").toUpperCase();
  const statusMap = {
    ACTIVE: t.val_active || "सक्रिय",
    INACTIVE: t.val_inactive || "निष्क्रिय"
  };
  const featuredMap = {
    Yes: t.val_yes || "हाँ",
    No: t.val_no || "नहीं",
    true: t.val_yes || "हाँ",
    false: t.val_no || "नहीं"
  };

  if (infoSku) infoSku.textContent = product.sku || "--";
  if (infoBrand) infoBrand.textContent = product.brand || "--";
    const catFamily = categoryFamily || getProductCategoryFamily(product);
  const localizedCat = (window.getLocalizedCategory ? window.getLocalizedCategory(catFamily, currentLang) : "") || t["cat_" + catFamily] || formatCategoryLabel(catFamily);
  if (infoCategory) infoCategory.textContent = localizedCat;
  if (infoSegment) infoSegment.textContent = String(product.segment || "--").toUpperCase();
  if (infoPrice) infoPrice.textContent = money(price != null ? price : product.price);
  if (infoListPrice) infoListPrice.textContent = money(listPrice != null ? listPrice : (product.listPrice || product.price));
  if (infoStock) infoStock.textContent = (stockCount == null || stockCount === "") ? (t.val_available || "उपलब्ध") : String(stockCount);
  if (infoStatus) infoStatus.textContent = statusMap[statusUpper] || statusUpper;
  if (infoFulfillment) infoFulfillment.textContent = String(product.fulfillment || "fbm").toUpperCase();
  if (infoMoq) infoMoq.textContent = Number(product.moq || 0) > 0 ? String(product.moq) : "--";
  if (infoFeatured) infoFeatured.textContent = featuredMap[product.featured] || (product.featured ? (t.val_yes || "हाँ") : (t.val_no || "नहीं"));
    const kwMap = {
    "Mobile and Wearable Tech": t.kw_mobile_wearable || "मोबाइल और वियरेबल तकनीक",
    "lenovo": "Lenovo",
    "laptop": t.cat_laptop || "लैपटॉप",
    "business laptop": t.kw_business_laptop || "बिज़नेस लैपटॉप",
    "ryzen 5": "Ryzen 5"
  };
  if (infoKeywords) {
    if (Array.isArray(product.keywords) && product.keywords.length) {
      infoKeywords.textContent = product.keywords.map(k => kwMap[k] || k).join(", ");
    } else {
      infoKeywords.textContent = "--";
    }
  }
  if (infoRating) infoRating.innerHTML = `${product.rating} &#9733;`;

  const tableContainer = document.getElementById("productInfoTable") || detailInfoTable;
  if (tableContainer) {
    tableContainer.querySelectorAll("[data-i18n]").forEach((el) => {
      const k = el.getAttribute("data-i18n");
      if (t[k]) el.textContent = t[k];
    });
  }

  if (detailInfoTable) detailInfoTable.hidden = false;
}
window.renderProductInfoTable = renderProductInfoTable;


function localizeSpec(spec, t) {
  if (!spec) return "";
  let s = String(spec);
  return s
    .replace(/\bCapacity\b/gi, t.spec_capacity || "Capacity")
    .replace(/\bVoltage\b/gi, t.spec_voltage || "Voltage")
    .replace(/\bWarranty Details?\b/gi, t.spec_warranty || "Warranty Details")
    .replace(/\bHigh performance processor\b/gi, t.spec_high_performance || "High performance processor")
    .replace(/\bSSD storage\b/gi, t.spec_ssd_storage || "SSD storage")
    .replace(/\bLong battery life\b/gi, t.spec_battery_life || "Long battery life")
    .replace(/\bAMOLED display\b/gi, t.spec_amoled_display || "AMOLED display")
    .replace(/\bFast charging\b/gi, t.spec_fast_charging || "Fast charging")
    .replace(/\bMulti-camera setup\b/gi, t.spec_multi_camera || "Multi-camera setup")
    .replace(/\bBluetooth 5\.2\b/gi, t.spec_bluetooth || "Bluetooth 5.2")
    .replace(/\bDeep bass\b/gi, t.spec_deep_bass || "Deep bass")
    .replace(/\bLow-latency mode\b/gi, t.spec_low_latency || "Low-latency mode")
    .replace(/\bDurable build\b/gi, t.spec_durable_build || "Durable build")
    .replace(/\bWarranty included\b/gi, t.spec_warranty_included || "Warranty included")
    .replace(/\bUniversal compatibility\b/gi, t.spec_universal_compat || "Universal compatibility")
    .replace(/\bQuality assured\b/gi, t.spec_quality_assured || "Quality assured")
    .replace(/\bTrusted by customers\b/gi, t.spec_trusted_customers || "Trusted by customers")
    .replace(/\bFast delivery options\b/gi, t.spec_fast_delivery || "Fast delivery options");
}

function getPdpTranslations() {
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  return (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) || (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS.en) || {};
}

function renderPdpDeliveryEstimate(pincode) {
  const input = document.getElementById("pdpDeliveryPincode");
  const message = document.getElementById("pdpDeliveryEstimate");
  const badges = document.getElementById("pdpDeliveryBadges");
  const dateHighlight = document.getElementById("deliveryDateHighlight");
  if (!message) return;

  const t = getPdpTranslations();
  const estimate = PDP_CONVERSION_UTILS.estimateDelivery(pincode);
  if (!estimate) {
    message.textContent = t.p91_enter_pincode || "Enter a valid Indian pincode to see an estimate.";
    message.classList.remove("is-error");
    if (badges) badges.innerHTML = "";
    if (input) input.setAttribute("aria-invalid", "false");
    return;
  }

  const localeByLanguage = {
    en: "en-IN", hi: "hi-IN", ta: "ta-IN", te: "te-IN", kn: "kn-IN",
    ml: "ml-IN", bn: "bn-IN", mr: "mr-IN", ur: "ur-PK", pa: "pa-IN", gu: "gu-IN"
  };
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const date = new Intl.DateTimeFormat(localeByLanguage[currentLang] || "en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long"
  }).format(estimate.date);
  const template = estimate.days === 1 ? t.p91_delivery_fast : t.p91_delivery_standard;
  message.textContent = String(template || "FREE Delivery by {date}").replace("{date}", date).replace("{days}", String(estimate.days));
  message.classList.remove("is-error");
  if (input) input.setAttribute("aria-invalid", "false");
  if (dateHighlight) dateHighlight.textContent = date;

  if (badges) {
    const serviceability = PDP_CONVERSION_UTILS.getDeliveryServiceability(pincode);
    if (!serviceability.serviceable) {
      badges.innerHTML = `<span class="p100-pin-badge">${escapeHtml(t.p100_pin_invalid || "Not serviceable at this PIN code")}</span>`;
    } else {
      const labels = [
        t.p100_pin_serviceable || "Serviceable to your PIN code",
        String(t.p100_pin_eta || "Estimated delivery by {date}").replace("{date}", date),
        serviceability.expressEligible
          ? (t.p100_pin_express_eligible || "Express delivery eligible")
          : (t.p100_pin_express_standard || "Standard delivery"),
        serviceability.codEligible
          ? (t.p100_pin_cod_eligible || "Cash on Delivery available")
          : (t.p100_pin_cod_unavailable || "Cash on Delivery unavailable")
      ];
      badges.innerHTML = labels
        .map((label) => `<span class="p100-pin-badge">${escapeHtml(label)}</span>`)
        .join("");
    }
  }
}

function bindPdpDeliveryChecker() {
  const form = document.getElementById("pdpDeliveryChecker");
  const input = document.getElementById("pdpDeliveryPincode");
  const message = document.getElementById("pdpDeliveryEstimate");
  if (!form || !input || !message || form._pdpBound) return;
  form._pdpBound = true;

  const savedPincode = String(localStorage.getItem("electromart_delivery_pincode") || "").trim();
  if (PDP_CONVERSION_UTILS.isValidPincode(savedPincode)) {
    input.value = savedPincode;
    renderPdpDeliveryEstimate(savedPincode);
  }

  input.addEventListener("input", () => {
    const digitsOnly = String(input.value || "").replace(/\D/g, "").slice(0, 6);
    if (input.value !== digitsOnly) input.value = digitsOnly;
    if (message.classList.contains("is-error")) {
      message.textContent = getPdpTranslations().p91_enter_pincode || "Enter a valid Indian pincode to see an estimate.";
      message.classList.remove("is-error");
      input.setAttribute("aria-invalid", "false");
    }
  });

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const pincode = String(input.value || "").trim();
    const t = getPdpTranslations();
    if (!PDP_CONVERSION_UTILS.isValidPincode(pincode)) {
      input.setAttribute("aria-invalid", "true");
      message.textContent = t.p91_invalid_pincode || "Enter a valid 6-digit Indian pincode.";
      message.classList.add("is-error");
      const badges = document.getElementById("pdpDeliveryBadges");
      if (badges) badges.innerHTML = "";
      return;
    }

    try {
      localStorage.setItem("electromart_delivery_pincode", pincode);
    } catch (error) {
      input.setAttribute("aria-invalid", "true");
      message.textContent = t.p91_save_pincode_error || "Your pincode could not be saved in this browser.";
      message.classList.add("is-error");
      return;
    }
    renderPdpDeliveryEstimate(pincode);
    window.dispatchEvent(new CustomEvent("electromart:locationChanged", { detail: { postal: pincode } }));
  });
}

function renderPdpFinanceModal(product) {
  const body = document.getElementById("pdpEmiPlansBody");
  const trigger = document.getElementById("pdpEmiTrigger");
  const closeButton = document.getElementById("pdpFinanceModalClose");
  if (!body || !trigger || !product) return;

  const t = getPdpTranslations();
  const triggerGroup = document.querySelector(".pdp-finance-triggers");
  if (triggerGroup) triggerGroup.setAttribute("aria-label", t.p91_payment_offers || "Payment offers");
  if (closeButton) closeButton.setAttribute("aria-label", t.p91_close || "Close dialog");
  const price = Math.max(0, Number(product.price) || 0);
  const lowestMonthly = Math.round(price / 12);
  trigger.textContent = `${String(t.p91_emi_starts_at || "EMI starts at {amount}").replace("{amount}", money(lowestMonthly))} ${t.p91_per_month || "/mo"} — ${t.p91_view_plans || "View Plans"}`;
  body.innerHTML = PDP_FINANCE_TENURES.map((months) => {
    const noCostMonthly = Math.round(price / months);
    const standardMonthly = calculatePdpEmi(price, PDP_EMI_ILLUSTRATIVE_RATE, months).installmentRounded;
    return `<tr>
      <th scope="row">${months} ${escapeHtml(t.p91_per_month || "months")}</th>
      <td><span aria-label="${escapeAttribute(`${t.p91_emi_monthly || "Monthly instalment"}: ${money(noCostMonthly)} ${t.p91_per_month || "/mo"}`)}">${money(noCostMonthly)} ${escapeHtml(t.p91_per_month || "/mo")}</span></td>
      <td><span aria-label="${escapeAttribute(`${t.p91_emi_monthly || "Monthly instalment"}: ${money(standardMonthly)} ${t.p91_per_month || "/mo"}`)}">${money(standardMonthly)} ${escapeHtml(t.p91_per_month || "/mo")}</span></td>
    </tr>`;
  }).join("");
}

function bindPdpFinanceDialog() {
  const dialog = document.getElementById("pdpFinanceModal");
  const emiTrigger = document.getElementById("pdpEmiTrigger");
  const bankTrigger = document.getElementById("pdpBankOffersTrigger");
  const closeButton = document.getElementById("pdpFinanceModalClose");
  if (!dialog || !emiTrigger || !bankTrigger || !closeButton || dialog._pdpBound) return;
  dialog._pdpBound = true;
  let lastTrigger = emiTrigger;

  const openDialog = (trigger) => {
    lastTrigger = trigger;
    renderPdpFinanceModal(window.currentLoadedProduct || currentProductRecord);
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    trigger.setAttribute("aria-expanded", "true");
  };
  emiTrigger.addEventListener("click", () => openDialog(emiTrigger));
  bankTrigger.addEventListener("click", () => openDialog(bankTrigger));
  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    emiTrigger.setAttribute("aria-expanded", "false");
    bankTrigger.setAttribute("aria-expanded", "false");
    lastTrigger.focus();
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog && typeof dialog.close === "function") dialog.close();
  });
}

function renderFrequentlyBoughtTogether(product, t) {
  const container = document.getElementById("frequentlyBoughtContainer");
  if (!container) return;

  const bundleRecommendations = typeof window.getBundleRecommendations === "function"
    ? window.getBundleRecommendations(product.id, { limit: 8, stockAware: true })
    : [];
  const catalog = Array.isArray(window.EM_CATALOG) ? window.EM_CATALOG : allProducts;
  const productLookup = new Map([...allProducts, ...catalog].map((item) => [String(item.id), item]));
  const accessorySignal = /\b(accessory|accessories|cable|charger|case|cover|mouse|keyboard|headphone|earphone|speaker|power\s*bank|adapter|hub|stand|bag|sleeve|guard|cleaner)\b/i;
  const targetCategory = String(product.category || "").toLowerCase();
  const rankCandidate = (item) => {
    if (!item) return -100;
    const category = String(item.category || "").toLowerCase();
    const name = String(item.name || item.title || "");
    let score = 0;
    if (/accessor|computer-accessories/i.test(category)) score += 8;
    if (accessorySignal.test(`${name} ${category}`)) score += 4;
    if (category && category !== targetCategory) score += 2;
    if (Number(item.stock ?? item.inStock ?? 1) > 0) score += 3;
    if (Number(item.moq || 0) <= 1) score += 1;
    if (Number(item.rating || 0) >= 4) score += 1;
    return score;
  };
  const candidatePool = [
    ...bundleRecommendations.map((item) => productLookup.get(String(item.id)) || item),
    ...catalog,
    ...allProducts
  ];
  const seenCandidateIds = new Set([String(product.id)]);
  const candidates = [];
  for (const item of candidatePool) {
    if (candidates.length >= 14) break;
    if (!item || seenCandidateIds.has(String(item.id))) continue;
    const stock = Number(item.stock ?? item.inStock ?? 1);
    if (stock <= 0 || Number(item.moq || 0) > 1 || Number(item.price || 0) <= 0) continue;
    seenCandidateIds.add(String(item.id));
    candidates.push(Object.assign({}, item, { _fbtScore: rankCandidate(item) }));
  }
  candidates.sort((a, b) => Number(b._fbtScore || 0) - Number(a._fbtScore || 0));
  const selectedCandidates = candidates.slice(0, 2);
  candidates.length = 0;
  candidates.push(...selectedCandidates);

  if (!candidates.length) {
    container.hidden = true;
    return;
  }

  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const mainTitle = (window.getLocalizedTitle ? window.getLocalizedTitle(product, currentLang) : product.name).trim();
  const bundleItems = [product, ...candidates];
  const inputId = (index) => index === 0 ? "bundleCurrentCheckbox" : index === 1 ? "bundleAccCheckbox" : "bundleAccCheckbox2";
  const currentItemLabel = t.p98_fbt_title || t.p91_bundle_title || t.frequently_bought_together || "Frequently Bought Together";
  const bundleSubtitle = t.p98_fbt_subtitle || "";
  const addSelectedLabel = t.p98_fbt_add_selected || t.p91_bundle_add_all || t.add_both_to_cart || "Add Selected Bundle to Cart";
  container.innerHTML = `
    <div class="pdp-fbt-heading">
      <h2 data-i18n="p98_fbt_title">${escapeHtml(currentItemLabel)}</h2>
      ${bundleSubtitle ? `<p class="pdp-bundle-subtitle" data-i18n="p98_fbt_subtitle">${escapeHtml(bundleSubtitle)}</p>` : ""}
    </div>
    <div class="pdp-bundle-layout" data-p98-fbt-bundle>
      <div class="pdp-bundle-items" role="group" aria-label="${escapeAttribute(t.p98_fbt_bundle_label || currentItemLabel)}">
        ${bundleItems.map((bundleItem, index) => {
          const bundleItemTitle = (window.getLocalizedTitle ? window.getLocalizedTitle(bundleItem, currentLang) : bundleItem.name).trim();
          const title = index === 0 ? mainTitle : bundleItemTitle;
          const titleMarkup = index === 0
            ? `<span class="this-item-title">${escapeHtml(mainTitle)}</span>`
            : `<span class="bundle-item-title">${escapeHtml(bundleItemTitle)}</span>`;
          const image = normalizeImageUrl(bundleItem.image || (Array.isArray(bundleItem.images) ? bundleItem.images[0] : "")) || FALLBACK_IMAGE_URL;
          const label = index === 0 ? (t.p98_fbt_this_item || t.val_this_item || "This item") : (t.p98_fbt_accessory || t.p91_bundle_accessory || "Accessory");
          return `<label class="pdp-bundle-item" for="${inputId(index)}">
            <input id="${inputId(index)}" type="checkbox" data-pdp-bundle value="${escapeAttribute(bundleItem.id)}" checked />
            <img src="${escapeAttribute(image)}" alt="${escapeAttribute(title)}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="88" height="88" />
            <span class="pdp-bundle-item__copy">
              <strong>${escapeHtml(label)}</strong>
              ${titleMarkup}
              <span class="pdp-bundle-item__price">${money(bundleItem.price)}</span>
            </span>
          </label>`;
        }).join("")}
      </div>
      <div class="pdp-bundle-summary">
        <p><strong>${escapeHtml(t.p98_fbt_selected_total || t.p91_bundle_total || "Combined total")}</strong> <span id="bundleTotalPrice">${money(PDP_CONVERSION_UTILS.calculateBundleTotals(bundleItems).totalPrice)}</span></p>
        <p><strong>${escapeHtml(t.p98_fbt_total_savings || t.p91_bundle_savings || "Total savings")}</strong> <span id="bundleSavings">${money(PDP_CONVERSION_UTILS.calculateBundleTotals(bundleItems).totalSavings)}</span></p>
        <button type="button" id="addBundleBtn" class="amazon-btn-cart pdp-bundle-add" data-i18n="p98_fbt_add_selected">${escapeHtml(addSelectedLabel)}</button>
        <p class="pdp-bundle-savings-note">${escapeHtml(t.p98_fbt_subtitle || "")}</p>
        <p id="bundleStatus" class="pdp-bundle-status" role="status" aria-live="polite"></p>
      </div>
    </div>
  `;
  container.hidden = false;

  const totalEl = container.querySelector("#bundleTotalPrice");
  const savingsEl = container.querySelector("#bundleSavings");
  const statusEl = container.querySelector("#bundleStatus");
  const btn = container.querySelector("#addBundleBtn");
  const getSelectedItems = () => {
    const selectedIds = new Set(Array.from(container.querySelectorAll("[data-pdp-bundle]:checked"), (input) => String(input.value)));
    return bundleItems.filter((item) => selectedIds.has(String(item.id)));
  };
  const updateBundleTotals = () => {
    const selectedItems = getSelectedItems();
    const totals = PDP_CONVERSION_UTILS.calculateBundleTotals(selectedItems);
    if (totalEl) totalEl.textContent = money(totals.totalPrice);
    if (savingsEl) savingsEl.textContent = money(totals.totalSavings);
    if (btn) btn.disabled = selectedItems.length === 0;
    if (statusEl && selectedItems.length) statusEl.textContent = "";
  };
  container.addEventListener("change", updateBundleTotals);
  if (btn) {
    btn.addEventListener("click", () => {
      const selectedItems = getSelectedItems();
      if (!selectedItems.length) {
        if (statusEl) statusEl.textContent = getPdpTranslations().p98_fbt_select_one || getPdpTranslations().p91_bundle_select_one || "Select at least one item.";
        return;
      }
      selectedItems.forEach((item) => {
        cacheCatalogProduct(item);
        addProductToCart(item.id, 1);
      });
      syncCartCount();
      btn.textContent = getPdpTranslations().p98_fbt_added || getPdpTranslations().p91_bundle_added || "Added to Cart";
      if (statusEl) statusEl.textContent = getPdpTranslations().p98_fbt_added || getPdpTranslations().p91_bundle_added || "Added to Cart";
      window.setTimeout(() => {
        const translations = getPdpTranslations();
        btn.textContent = translations.p98_fbt_add_selected || translations.p91_bundle_add_all || translations.add_both_to_cart || "Add Selected Bundle to Cart";
      }, 2000);
    });
  }
}

function renderPdpLiveStreamCallout(product) {
  if (!pdpLiveStreamCallout || !product) {
    return;
  }
  const streamCategories = ["laptop", "computer", "audio", "accessory", "mobile"];
  const category = String(product.category || "").toLowerCase();
  const isEligible = streamCategories.includes(category) || Boolean(product.featured);
  pdpLiveStreamCallout.hidden = !isEligible;
  if (!isEligible) {
    return;
  }
  const productId = encodeURIComponent(String(product.id || ""));
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const translations = window.EM_TRANSLATIONS || {};
  const liveText = translations[currentLang] || translations.en || {};
  if (pdpLiveStreamStatus) {
    pdpLiveStreamStatus.textContent = liveText.live_stream_now || "Live stream happening now";
  }
  if (pdpWatchLiveBtn) {
    pdpWatchLiveBtn.href = `live-shopping.html?productId=${productId}`;
    pdpWatchLiveBtn.textContent = liveText.live_view_hub || "Watch live";
  }
}

function isSmartHomeEligible(product) {
  const signal = [product?.name, product?.title, product?.category, product?.keywords, product?.description].flat(Infinity).join(" ").toLowerCase();
  return /\b(smart|iot|wi[- ]?fi|matter|homekit|alexa|google home|camera|bulb|plug|speaker|thermostat|security|doorbell|smart tv)\b/i.test(signal);
}

function renderPdpSmartHomeCompatibility(product) {
  const widget = document.getElementById("pdpSmartHomeCompatibility");
  const button = document.getElementById("pdpSmartHomeCompatibilityBtn");
  const modal = document.getElementById("smartHomeSetupModal") || document.getElementById("pdpSmartHomeCompatibilityModal");
  const select = document.getElementById("smartHomeEcosystemSelect") || document.getElementById("pdpSmartHomeEcosystemSelect");
  const result = document.getElementById("smartHomeCompatibilityResult") || document.getElementById("pdpSmartHomeCompatibilityResult");
  const hubLink = document.getElementById("pdpSmartHomeHubLink");
  if (!widget || !button || !product) return;
  const eligible = isSmartHomeEligible(product);
  widget.hidden = !eligible;
  if (!eligible) return;
  if (hubLink) hubLink.href = `smarthome.html?productId=${encodeURIComponent(String(product.id || ""))}`;
  const renderResult = () => {
    if (!select || !result) return;
    const ecosystem = String(select.value || "google").toLowerCase();
    const compatibility = typeof window.calculateSmartHomeCompatibility === "function"
      ? window.calculateSmartHomeCompatibility([product], ecosystem)
      : { compatibleAll: /smart|iot|wi[- ]?fi|matter/i.test(`${product.name} ${product.category}`) };
    const lang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
    const t = (window.EM_TRANSLATIONS && (window.EM_TRANSLATIONS[lang] || window.EM_TRANSLATIONS.en)) || {};
    const ecosystemLabel = t[`smarthome_ecosystem_${ecosystem}`] || ecosystem;
    result.textContent = compatibility.compatibleAll
      ? `${t.smarthome_compatibility_compatible || "Compatible with"} ${ecosystemLabel}.`
      : `${t.smarthome_compatibility_incompatible || "This device needs a different ecosystem"}: ${ecosystemLabel}.`;
  };
  if (!button._smartHomeBound) {
    button._smartHomeBound = true;
    button.addEventListener("click", () => {
      if (modal && typeof modal.showModal === "function") modal.showModal();
      else if (modal) modal.hidden = false;
      renderResult();
    });
  }
  if (select && !select._smartHomeBound) {
    select._smartHomeBound = true;
    select.addEventListener("change", renderResult);
  }
  renderResult();
}
window.isSmartHomeEligible = isSmartHomeEligible;
window.renderPdpSmartHomeCompatibility = renderPdpSmartHomeCompatibility;

function renderPdpGlobalStoreCallout(product) {
  const callout = document.getElementById("pdpGlobalStoreCallout");
  if (!callout || !product) return;
  const isImportEligible = Number(product.price || 0) >= 5000 || /import|global|apple|sony|asus|bavaria|tokyo/i.test(`${product.brand} ${product.name} ${product.description || ""}`);
  callout.hidden = !isImportEligible;
}
window.renderPdpGlobalStoreCallout = renderPdpGlobalStoreCallout;

// ==========================================
// Phase 38: ElectroMart Launchpad Hub Callout
// ==========================================
function isLaunchpadEligible(product) {
  if (!product || typeof product !== "object") return false;
  if (product.launchpadEligible === true) return true;
  const launchpadSignal = [product.category, product.tags, product.keywords, product.name, product.description]
    .flat(Infinity)
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return /launchpad|startup|innovation|early[- ]?bird|pre[- ]?order/.test(launchpadSignal);
}

function renderPdpLaunchpadCallout(product) {
  const callout = document.getElementById("pdpLaunchpadCallout");
  if (!callout || !product) return;

  // Keep the callout deterministic so a product never gains or loses the
  // Launchpad prompt on every render. Explicit launchpad metadata wins.
  const isEligible = isLaunchpadEligible(product);
  callout.hidden = !isEligible;

  if (isEligible) {
    const productId = encodeURIComponent(String(product.id || ""));
    const launchpadLink = document.getElementById("pdpLaunchpadHubLink");
    if (launchpadLink) {
      launchpadLink.href = `launchpad.html?productId=${productId}`;
    }
  }
}

window.isLaunchpadEligible = isLaunchpadEligible;
window.renderPdpLaunchpadCallout = renderPdpLaunchpadCallout;

// ==========================================
// Phase 39: ElectroMart Gaming Arena Callout
// ==========================================
function isGamingArenaEligible(product) {
  if (!product || typeof product !== "object") return false;
  if (product.gamingCertified === true) return true;

  // Deterministic eligibility: the same product always earns (or never earns)
  // the arena callout. Explicit certification metadata wins, then catalog
  // signals, then a category plus price threshold.
  const gamingSignal = [product.category, product.tags, product.keywords, product.name, product.description]
    .flat(Infinity)
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (/gaming|game|rgb|mechanical\s+keyboard|gaming\s+mouse|graphics\s+card|\bgpu\b|headset|controller|joystick|esports|e-sports|tournament|240\s?hz|165\s?hz|144\s?hz/.test(gamingSignal)) {
    return true;
  }

  const price = Number(product.price || 0);
  const category = String(product.category || "").toLowerCase();
  return /(computer|components|gaming|accessor)/.test(category) && price >= 3000;
}

function renderPdpGamingArenaCallout(product) {
  const callout = document.getElementById("pdpGamingArenaCallout");
  if (!callout || !product) return;

  const isEligible = isGamingArenaEligible(product);
  callout.hidden = !isEligible;

  if (isEligible) {
    const productId = encodeURIComponent(String(product.id || ""));
    const arenaLink = document.getElementById("pdpGamingArenaHubLink");
    if (arenaLink) {
      arenaLink.href = `gaming.html?productId=${productId}`;
    }
  }
}

window.isGamingArenaEligible = isGamingArenaEligible;
window.renderPdpGamingArenaCallout = renderPdpGamingArenaCallout;

// ==========================================
// Phase 40: ElectroMart Campus Store Callout
// ==========================================
// The campus store writes one small profile object under this key. The PDP
// only ever reads it, and it only applies a discount when the stored profile
// already says the local eligibility preview passed. No network, no randomness,
// and the same product plus the same profile always returns the same rupee price.
const PDP_EDU_PROFILE_KEY = "electromart_edu_student_profile_v1";

const PDP_EDU_CATEGORY_MAP = [
  { pattern: /text\s?book|course\s?book|stationery|notebook|copy|book/i, category: "textbook" },
  { pattern: /note|revision|guide|compendium|workbook/i, category: "notes" },
  { pattern: /lab|component|sensor|module|kit|meter|board/i, category: "lab-kit" },
  { pattern: /laptop|desktop|phone|tablet|monitor|camera|printer|audio|headphone|watch|router|storage|ssd|ram|gpu|cpu/i, category: "electronics" },
  { pattern: /bag|backpack|cable|adapter|stand|mouse|keyboard|holder|cover|strap|pen|light|organis/i, category: "accessories" }
];

function readEduStudentProfile() {
  try {
    const raw = localStorage.getItem(PDP_EDU_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || parsed.verified !== true) return null;
    const cgpa = Number(parsed.cgpa);
    return {
      verified: true,
      checkedLocally: true,
      cgpa: Number.isFinite(cgpa) ? Math.min(100, Math.max(0, Math.round(cgpa))) : 75
    };
  } catch (error) {
    // A blocked or corrupted store simply means "no local eligibility yet".
    return null;
  }
}

function resolveEduCategory(product) {
  const signal = [product.category, product.tags, product.keywords, product.name, product.title, product.description]
    .flat(Infinity)
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  for (const rule of PDP_EDU_CATEGORY_MAP) {
    if (rule.pattern.test(signal)) return rule.category;
  }
  return "electronics";
}

// Same ladder the campus store publishes: academic score only ever raises the
// percentage, and the category caps it. Kept in step by construction.
const PDP_EDU_DISCOUNT_LADDER = [
  { min: 90, percent: 20 },
  { min: 75, percent: 15 },
  { min: 60, percent: 10 },
  { min: 45, percent: 6 },
  { min: 0, percent: 0 }
];

const PDP_EDU_CATEGORY_RULES = {
  textbook: { scale: 1, cap: 20 },
  notes: { scale: 1, cap: 20 },
  "lab-kit": { scale: 0.8, cap: 16 },
  electronics: { scale: 1, cap: 5 },
  accessories: { scale: 0.6, cap: 4 }
};

function calculatePdpStudentDiscount(verified, cgpa, category) {
  if (verified !== true) return 0;
  const score = Number.isFinite(Number(cgpa)) ? Number(cgpa) : 75;
  const band = PDP_EDU_DISCOUNT_LADDER.find((step) => score >= step.min) || PDP_EDU_DISCOUNT_LADDER[PDP_EDU_DISCOUNT_LADDER.length - 1];
  if (band.percent <= 0) return 0;
  const rule = PDP_EDU_CATEGORY_RULES[category] || PDP_EDU_CATEGORY_RULES.electronics;
  return Math.max(0, Math.min(rule.cap, Math.round(band.percent * rule.scale)));
}

function renderPdpStudentDiscountCallout(product) {
  const callout = document.getElementById("pdpStudentDiscountCallout");
  if (!callout || !product) return;

  // The campus store is relevant to every product, so the callout always shows;
  // the deterministic price line only appears once local eligibility exists.
  callout.hidden = false;

  const productId = encodeURIComponent(String(product.id || ""));
  const storeLink = document.getElementById("pdpCampusStoreHubLink");
  if (storeLink) {
    storeLink.href = productId ? `edu-store.html?productId=${productId}` : "edu-store.html";
  }

  const priceRow = document.getElementById("pdpStudentPriceRow");
  if (!priceRow) return;

  const profile = readEduStudentProfile();
  if (!profile) {
    priceRow.hidden = true;
    return;
  }

  const basePrice = Math.max(0, Math.round(Number(product.price || 0)));
  const listPrice = Math.max(basePrice, Math.round(Number(product.listPrice || product.mrp || product.price || 0)));
  const category = resolveEduCategory(product);
  const discount = calculatePdpStudentDiscount(true, profile.cgpa, category);
  if (discount <= 0 || basePrice <= 0) {
    priceRow.hidden = true;
    return;
  }

  const studentPrice = Math.round((basePrice * (100 - discount)) / 100);
  const priceEl = document.getElementById("pdpStudentPrice");
  const mrpEl = document.getElementById("pdpStudentMrp");
  const percentEl = document.getElementById("pdpStudentDiscountPercent");
  if (priceEl) priceEl.textContent = `₹${studentPrice.toLocaleString("en-IN")}`;
  if (mrpEl) mrpEl.textContent = `M.R.P.: ₹${basePrice.toLocaleString("en-IN")}`;
  if (percentEl) percentEl.textContent = `-${discount}%`;
  priceRow.hidden = false;
}

window.readEduStudentProfile = readEduStudentProfile;
window.calculatePdpStudentDiscount = calculatePdpStudentDiscount;
window.renderPdpStudentDiscountCallout = renderPdpStudentDiscountCallout;

// ==========================================
// Phase 41: ElectroMart Corporate Bulk Trade-In Callout
// ==========================================
// The bulk trade-in hub reads the enterprise fleet ledger the user has already
// built. The PDP only mirrors that ledger: it never invents a value, never
// contacts a server, and the same product plus the same ledger always produces
// the same rupee estimate.
const PDP_TRADEIN_LEDGER_KEY = "electromart_tradein_bulk_valuation_v1";

// Corporate IT asset classes the hub can value, mapped to the ledger ids it
// uses. Anything outside these classes is simply not a bulk trade-in candidate.
const PDP_TRADEIN_CLASS_MAP = [
  { pattern: /\blaptop|notebook|thinkpad|latitude|probook|ideapad|macbook|ultrabook/i, category: "laptop", brand: "dell", model: "latitude-5420" },
  { pattern: /\bmonitor|display|panel|\bscreen\b.*\b(19|22|24|27)\b/i, category: "monitor", brand: "dell", model: "p2422h" },
  { pattern: /\bdesktop|tower|workstation|all-?in-?one|mini-?pc/i, category: "desktop", brand: "hp", model: "pro-tower-280" },
  { pattern: /\bprinter|scanner|multifunction|mfp/i, category: "printer", brand: "hp", model: "laserjet-m428" },
  { pattern: /\bups|inverter|power\s?backup|rack\s?mount/i, category: "ups", brand: "apc", model: "smart-ups-1500" }
];

const PDP_TRADEIN_CONDITION_FACTORS = [
  { id: "excellent", factor: 0.72 },
  { id: "good", factor: 0.62 },
  { id: "fair", factor: 0.46 },
  { id: "for_parts", factor: 0.22 }
];

const PDP_TRADEIN_VOLUME_TIERS = [
  { min: 100, factor: 1.06 },
  { min: 50, factor: 1.04 },
  { min: 20, factor: 1.02 },
  { min: 1, factor: 1 }
];

// Mirrors the hub's reference resolution exactly: one base value and one
// condition factor produce one unit rate, so the PDP and the hub can never
// quote the same asset at two different numbers.
function getPdpTradeInAssetBase(category, brand, model) {
  const hub = window.ElectroMart && window.ElectroMart.TradeIn;
  if (hub && typeof hub.getAssetTable === "function") {
    for (const entry of hub.getAssetTable()) {
      if (entry.category !== category) continue;
      for (const brandEntry of entry.brands) {
        if (brandEntry.brand !== brand) continue;
        for (const modelEntry of brandEntry.models) {
          if (modelEntry.model === model) return Number(modelEntry.base) || 0;
        }
      }
    }
  }
  return 0;
}

function resolveTradeInClass(product) {
  const signal = [product.category, product.tags, product.keywords, product.name, product.title, product.description]
    .flat(Infinity)
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  for (const rule of PDP_TRADEIN_CLASS_MAP) {
    if (rule.pattern.test(signal)) return rule;
  }
  return null;
}

function readTradeInLedger() {
  try {
    const raw = localStorage.getItem(PDP_TRADEIN_LEDGER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((line) => line && typeof line === "object") : [];
  } catch (error) {
    // A blocked or corrupted store simply means "no fleet ledger yet".
    return [];
  }
}

// Deterministic unit value, shared with the hub's ladder.
function calculatePdpTradeInUnitRate(category, brand, model, condition, quantity) {
  const base = getPdpTradeInAssetBase(category, brand, model);
  if (base <= 0) return 0;
  const grade = PDP_TRADEIN_CONDITION_FACTORS.find((step) => step.id === condition) || PDP_TRADEIN_CONDITION_FACTORS[1];
  const units = Math.max(1, Math.round(Number(quantity) || 1));
  const tier = PDP_TRADEIN_VOLUME_TIERS.find((step) => units >= step.min) || PDP_TRADEIN_VOLUME_TIERS[PDP_TRADEIN_VOLUME_TIERS.length - 1];
  return Math.round(base * grade.factor * tier.factor);
}

function renderPdpBulkTradeInCallout(product) {
  const callout = document.getElementById("pdpBulkTradeInCallout");
  if (!callout || !product) return;

  // Only genuine corporate IT asset classes earn the callout.
  const assetClass = resolveTradeInClass(product);
  if (!assetClass) {
    callout.hidden = true;
    return;
  }
  callout.hidden = false;

  const productId = encodeURIComponent(String(product.id || ""));
  const hubLink = document.getElementById("pdpBulkTradeInHubLink");
  if (hubLink) {
    hubLink.href = productId ? `trade-in.html?productId=${productId}&class=${assetClass.category}` : "trade-in.html";
  }

  const estimateRow = document.getElementById("pdpBulkTradeInEstimate");
  if (!estimateRow) return;

  // The estimate is only shown when the user already has ledger lines on this
  // device for the same asset class, so the PDP mirrors real work rather than
  // advertising a number nobody entered.
  const ledger = readTradeInLedger();
  const relevant = ledger.filter((line) => line.category === assetClass.category);
  if (!relevant.length) {
    estimateRow.hidden = true;
    return;
  }

  let totalValue = 0;
  let totalUnits = 0;
  for (const line of relevant) {
    const units = Math.max(1, Math.round(Number(line.quantity) || 1));
    const unitRate = calculatePdpTradeInUnitRate(
      assetClass.category,
      line.brand || assetClass.brand,
      line.model || assetClass.model,
      line.condition,
      units
    );
    if (unitRate <= 0) continue;
    totalValue += unitRate * units;
    totalUnits += units;
  }

  if (totalValue <= 0) {
    estimateRow.hidden = true;
    return;
  }

  const valueEl = document.getElementById("pdpBulkTradeInValue");
  const unitsEl = document.getElementById("pdpBulkTradeInUnits");
  if (valueEl) valueEl.textContent = `₹${totalValue.toLocaleString("en-IN")}`;
  if (unitsEl) unitsEl.textContent = `${totalUnits.toLocaleString("en-IN")} units · GST credit ₹${Math.round(totalValue * 0.18).toLocaleString("en-IN")}`;
  estimateRow.hidden = false;
}

window.readTradeInLedger = readTradeInLedger;
window.resolveTradeInClass = resolveTradeInClass;
window.calculatePdpTradeInUnitRate = calculatePdpTradeInUnitRate;
window.renderPdpBulkTradeInCallout = renderPdpBulkTradeInCallout;

// ==========================================
// Phase 42: ElectroMart Loyalty & Rewards Callout
// ==========================================
// The PDP mirrors the loyalty hub exactly: same earn rate, same tier
// multipliers, same flat 100-points-to-₹1 redemption rate. It reads the tier
// the hub already stored rather than recomputing it from a different ladder,
// so a member can never be quoted one earning rate on the hub and another
// here. Nothing is sent anywhere and nothing is invented on the page.
const PDP_LOYALTY_PROFILE_KEY = "electromart_loyalty_profile_v1";

const PDP_LOYALTY_POINTS_PER_RUPEE = 100;
const PDP_LOYALTY_EARN_POINTS_PER_100 = 10;

// Held as integers over four so the earn figure never drifts through a float.
// These are the hub's own multipliers: bronze 1x, silver 1.25x, gold 1.5x,
// platinum 2x.
const PDP_LOYALTY_MULTIPLIER_X4 = {
  bronze: 4,
  silver: 5,
  gold: 6,
  platinum: 8,
};

const PDP_LOYALTY_TIER_LABEL_KEY = {
  bronze: "loyalty_tier_bronze",
  silver: "loyalty_tier_silver",
  gold: "loyalty_tier_gold",
  platinum: "loyalty_tier_platinum",
};

function readLoyaltyProfile() {
  try {
    const raw = localStorage.getItem(PDP_LOYALTY_PROFILE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch (error) {
    // A blocked or corrupted store simply means "no ledger on this device".
    return null;
  }
}

// Mirrors loyalty.js calculateTier exactly, so both surfaces agree even when
// the hub script has not been loaded on this page.
function resolveLoyaltyTier(points) {
  const held = Math.max(0, Math.floor(Number(points) || 0));
  if (held >= 50000) return "platinum";
  if (held >= 20000) return "gold";
  if (held >= 5000) return "silver";
  return "bronze";
}

function resolveLoyaltyMultiplier(tier) {
  const value = PDP_LOYALTY_MULTIPLIER_X4[tier];
  return typeof value === "number" ? value : PDP_LOYALTY_MULTIPLIER_X4.bronze;
}

// Same integer-only arithmetic as the hub: multiply by ten, by the tier over
// four, then divide by a hundred, and floor once at the end.
function calculatePdpLoyaltyEarn(price, tier) {
  const rupees = Math.max(0, Number(price) || 0);
  if (rupees <= 0) return 0;
  return Math.max(0, Math.floor((rupees * PDP_LOYALTY_EARN_POINTS_PER_100 * resolveLoyaltyMultiplier(tier)) / (PDP_LOYALTY_POINTS_PER_RUPEE * 4)));
}

function renderPdpLoyaltyCallout(product) {
  const callout = document.getElementById("pdpLoyaltyCallout");
  if (!callout || !product) return;

  // Only priced goods earn points; a service or an unpriced line does not.
  const price = Number(product.price) || 0;
  if (price <= 0) {
    callout.hidden = true;
    return;
  }
  callout.hidden = false;

  const profile = readLoyaltyProfile();
  const points = profile ? Math.max(0, Math.floor(Number(profile.points) || 0)) : 0;
  const tier = resolveLoyaltyTier(points);
  const earnPoints = calculatePdpLoyaltyEarn(price, tier);
  const redemptionValue = Math.round(earnPoints / PDP_LOYALTY_POINTS_PER_RUPEE);

  const tierLabelEl = document.getElementById("pdpLoyaltyTierLabel");
  if (tierLabelEl) {
    const translated = window.EM_TRANSLATIONS;
    const language = localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en";
    const dictionary = (translated && (translated[language] || translated.en)) || {};
    const key = PDP_LOYALTY_TIER_LABEL_KEY[tier] || PDP_LOYALTY_TIER_LABEL_KEY.bronze;
    const label = dictionary[key] || (tier.charAt(0).toUpperCase() + tier.slice(1));
    tierLabelEl.textContent = `${label} · ${(resolveLoyaltyMultiplier(tier) / 4).toFixed(2).replace(/\.?0+$/, "")}x`;
  }

  const earnPointsEl = document.getElementById("pdpLoyaltyEarnPoints");
  if (earnPointsEl) earnPointsEl.textContent = `${earnPoints.toLocaleString("en-IN")} points`;

  const noteEl = document.querySelector("#pdpLoyaltyEarnRow .pdp-loyalty-note");
  if (noteEl && translatedHasKey("loyalty_pdp_earn_note")) {
    const translated = window.EM_TRANSLATIONS;
    const language = localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en";
    const dictionary = (translated && (translated[language] || translated.en)) || {};
    const template = dictionary.loyalty_pdp_earn_note || "Worth ₹{value} as store credit once redeemed at the flat rate of 100 points to ₹1. Your tier multiplies the purchase rate.";
    noteEl.textContent = template
      .replace("{value}", `₹${redemptionValue.toLocaleString("en-IN")}`)
      .replace("{points}", earnPoints.toLocaleString("en-IN"));
  } else if (noteEl) {
    noteEl.textContent = `Worth ₹${redemptionValue.toLocaleString("en-IN")} as store credit once redeemed at the flat rate of 100 points to ₹1. Your tier multiplies the purchase rate.`;
  }
}

function translatedHasKey(key) {
  try {
    const translated = window.EM_TRANSLATIONS;
    const language = localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en";
    const dictionary = (translated && (translated[language] || translated.en)) || {};
    return Boolean(dictionary[key]);
  } catch (error) {
    return false;
  }
}

window.readLoyaltyProfile = readLoyaltyProfile;
window.resolveLoyaltyTier = resolveLoyaltyTier;
window.calculatePdpLoyaltyEarn = calculatePdpLoyaltyEarn;
window.renderPdpLoyaltyCallout = renderPdpLoyaltyCallout;

// ==========================================
// Phase 43: ElectroMart Subscribe & Save Callout
// ==========================================
// The product page mirrors the subscription hub exactly: the same 5 / 10 / 15%
// ladder, the same 1-2 / 3-4 / 5+ thresholds, and the same replenishable
// eligibility rule. It cannot read the hub's ledger, so it re-derives the
// line count from the device's own store. Where the hub is loaded on this
// page its engine is preferred, so a member can never be shown one tier here
// and a different one there.
const PDP_SUBSCRIPTIONS_KEY = "electromart_subscriptions_v1";

// Mirrors subscriptions.js DISCOUNT_TIERS exactly.
const PDP_SUBSCRIPTION_TIERS = [
  { tier: 1, minLines: 1, maxLines: 2, discountPercent: 5 },
  { tier: 2, minLines: 3, maxLines: 4, discountPercent: 10 },
  { tier: 3, minLines: 5, maxLines: 9999, discountPercent: 15 },
];

// Mirrors subscriptions.js REPLENISHABLE_PATTERNS. A schedule only makes
// sense for a unit that is genuinely bought again.
const PDP_SUBSCRIPTION_PATTERNS = [
  "battery",
  "batteries",
  "filter",
  "refill",
  "consumable",
  "ink",
  "toner",
  "cartridge",
  "bulb",
  "fuse",
  "cable",
  "adapter",
  "charger",
  "power bank",
  "powerbank",
  "stylus",
  "styler",
];

function readSubscriptionLines() {
  try {
    const raw = localStorage.getItem(PDP_SUBSCRIPTIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

// A paused line still holds its tier place; a cancelled line gives it back.
// This is the single rule behind every tier figure across both surfaces.
function countSubscriptionTierPlaces() {
  return readSubscriptionLines().filter(
    (entry) => entry && (entry.status === "active" || entry.status === "paused")
  ).length;
}

function resolveSubscriptionTier(lineCount) {
  const count = Math.max(0, Math.floor(Number(lineCount) || 0));
  for (const tier of PDP_SUBSCRIPTION_TIERS) {
    if (count >= tier.minLines && count <= tier.maxLines) return tier;
  }
  // No lines yet still sits at the entry tier, which is what the hub does.
  return PDP_SUBSCRIPTION_TIERS[0];
}

function isPdpProductReplenishable(product) {
  const price = Number(product && product.price);
  // A schedule needs a rupee price to bill against, so an unpriced line is
  // never offered one however consumable the item looks.
  if (!isFinite(price) || price <= 0) return false;
  const signal = [product.category, product.name, product.title]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return PDP_SUBSCRIPTION_PATTERNS.some((pattern) => signal.indexOf(pattern) !== -1);
}

function renderPdpSubscriptionCallout(product) {
  const callout = document.getElementById("pdpSubscriptionCallout");
  if (!callout || !product) return;

  // Show the certification on every priced product, but only offer a schedule
  // on the ones a member would genuinely reorder.
  const price = Number(product.price) || 0;
  const eligible = price > 0 && isPdpProductReplenishable(product);
  const tierRow = document.getElementById("pdpSubscriptionOfferRow");

  if (price <= 0) {
    callout.hidden = true;
    return;
  }
  callout.hidden = false;

  if (!eligible) {
    if (tierRow) tierRow.hidden = true;
    return;
  }
  if (tierRow) tierRow.hidden = false;

  // Prefer the hub's own engine when the script is present on this page.
  const hub = window.ElectroMart && window.ElectroMart.Subscriptions;
  const resolved = hub && typeof hub.calculateSubscriptionDiscount === "function"
    ? hub.calculateSubscriptionDiscount({
        basePrice: price,
        frequency: "monthly",
        subscriptionCount: countSubscriptionTierPlaces(),
      })
    : (() => {
        const tier = resolveSubscriptionTier(countSubscriptionTierPlaces());
        return {
          tier: tier.tier,
          discountPercent: tier.discountPercent,
          discountAmount: Math.floor(price * tier.discountPercent / 100 + 0.5),
          discountedPrice: price - Math.floor(price * tier.discountPercent / 100 + 0.5),
        };
      })();

  const discountEl = document.getElementById("pdpSubscriptionDiscount");
  if (discountEl) {
    discountEl.textContent = `−${resolved.discountPercent}% → ₹${resolved.discountedPrice.toLocaleString("en-IN")}`;
  }

  const tierEl = document.getElementById("pdpSubscriptionTierLabel");
  if (tierEl) {
    let label = `Tier ${resolved.tier}`;
    try {
      const translated = window.EM_TRANSLATIONS;
      const language = localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en";
      const dictionary = (translated && (translated[language] || translated.en)) || {};
      const template = dictionary.subscriptions_tier_display;
      if (template) label = template.replace("{tier}", String(resolved.tier));
    } catch (error) {
      // The tier label is a nicety; the figure above it is the real content.
    }
    tierEl.textContent = label;
  }
}

window.readSubscriptionLines = readSubscriptionLines;
window.countSubscriptionTierPlaces = countSubscriptionTierPlaces;
window.resolveSubscriptionTier = resolveSubscriptionTier;
window.isPdpProductReplenishable = isPdpProductReplenishable;
window.renderPdpSubscriptionCallout = renderPdpSubscriptionCallout;

// ==========================================
// Phase 44: ElectroMart EMI & BNPL Callout
// ==========================================
// The product page mirrors the EMI hub: the same six tenures, the same plan
// minimum, and the same reducing-balance formula. Where the hub script is
// loaded on this page its engine is preferred, so a product can never be shown
// one instalment here and a different one there.
const PDP_EMI_MIN_PRINCIPAL = 10000;
const PDP_EMI_MAX_PRINCIPAL = 10000000;
const PDP_EMI_DEFAULT_TENURE = 9;
// Mirrors emi.js SUPPORTED_TENURES exactly.
const PDP_EMI_TENURES = [3, 6, 9, 12, 18, 24];
// Mirrors emi.js. This is an illustrative example rate, shown so the instalment
// is not blank before a bank is chosen; the hub quotes each partner's own rate.
const PDP_EMI_ILLUSTRATIVE_RATE = 13.5;

function isPdpProductEmiEligible(product) {
  const price = Number(product && product.price);
  // A plan needs a rupee price at or above the plan minimum. Below that the
  // interest costs more than spreading the payment saves, so it is not offered.
  return isFinite(price) && price >= PDP_EMI_MIN_PRINCIPAL && price <= PDP_EMI_MAX_PRINCIPAL;
}

// Standard reducing balance, mirroring emi.js so both agree to the rupee.
function calculatePdpEmi(principal, annualRate, tenureMonths) {
  const n = Math.max(1, Math.round(Number(tenureMonths) || PDP_EMI_DEFAULT_TENURE));
  const monthlyRate = Math.max(0, Number(annualRate) || 0) / 12 / 100;
  let installment;
  if (monthlyRate === 0) {
    installment = principal / n;
  } else {
    const growth = Math.pow(1 + monthlyRate, n);
    installment = (principal * monthlyRate * growth) / (growth - 1);
  }
  const totalAmount = installment * n;
  return {
    monthlyInstallment: installment,
    installmentRounded: Math.floor(installment + 0.5),
    totalInterest: Math.max(0, totalAmount - principal),
    totalAmount: totalAmount,
    tenureMonths: n,
  };
}

function renderPdpEMICallout(product) {
  const callout = document.getElementById("pdpEMICallout");
  if (!callout || !product) return;

  const price = Number(product.price) || 0;
  if (typeof window.renderPdpEmiCalculator === "function") {
    try {
      window.renderPdpEmiCalculator(product);
    } catch (error) {
      // The interactive EMI calculator is progressive enhancement.
    }
  }
  const offerRow = document.getElementById("pdpEMIOfferRow");
  const eligible = price > 0 && isPdpProductEmiEligible(product);

  // Show the certification on every priced product, but only offer a plan on
  // the ones large enough to be worth spreading.
  if (price <= 0) {
    callout.hidden = true;
    return;
  }
  callout.hidden = false;
  if (!eligible) {
    if (offerRow) offerRow.hidden = true;
    return;
  }
  if (offerRow) offerRow.hidden = false;

  // Prefer the hub's own engine when the script is present on this page.
  const hub = window.ElectroMart && window.ElectroMart.EMI;
  const plan =
    hub && typeof hub.calculateEMI === "function"
      ? hub.calculateEMI({ principal: price, annualRate: PDP_EMI_ILLUSTRATIVE_RATE, tenureMonths: PDP_EMI_DEFAULT_TENURE })
      : calculatePdpEmi(price, PDP_EMI_ILLUSTRATIVE_RATE, PDP_EMI_DEFAULT_TENURE);

  const formatted = plan.installmentRounded !== undefined
    ? plan.installmentRounded
    : Math.floor(plan.monthlyInstallment + 0.5);

  const monthlyEl = document.getElementById("pdpEMIMonthly");
  if (monthlyEl) {
    monthlyEl.textContent = `₹${formatted.toLocaleString("en-IN")} / month`;
  }

  const tenureEl = document.getElementById("pdpEMITenureLabel");
  if (tenureEl) {
    let label = `over ${PDP_EMI_DEFAULT_TENURE} months`;
    try {
      const translated = window.EM_TRANSLATIONS;
      const language = localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en";
      const dictionary = (translated && (translated[language] || translated.en)) || {};
      const template = dictionary.emi_tenure_months;
      if (template) label = template.replace("{count}", String(PDP_EMI_DEFAULT_TENURE));
    } catch (error) {
      // The tenure label is a nicety; the instalment beside it is the content.
    }
    tenureEl.textContent = label;
  }

  const rateEl = document.getElementById("pdpEMIRateLabel");
  if (rateEl) {
    rateEl.textContent = `from ${PDP_EMI_ILLUSTRATIVE_RATE}% p.a. · ${PDP_EMI_TENURES.length} tenures available`;
  }
}

window.isPdpProductEmiEligible = isPdpProductEmiEligible;
window.calculatePdpEmi = calculatePdpEmi;
window.renderPdpEMICallout = renderPdpEMICallout;

// ==========================================
// Phase 30: ElectroMart PDP Instant Exchange Flow
// ==========================================
const PDP_EXCHANGE_STORAGE_KEY = "electromart_exchange_cart_v1";

const PDP_EXCHANGE_CATALOG = {
  smartphones: {
    brands: ["Apple", "Samsung", "OnePlus", "Xiaomi"],
    models: [
      { brand: "Apple", name: "Apple iPhone 14 Pro Max (128 GB)", baseValue: 24000 },
      { brand: "Apple", name: "Apple iPhone 14 Pro (128 GB)", baseValue: 21000 },
      { brand: "Apple", name: "Apple iPhone 13 (128 GB)", baseValue: 14000 },
      { brand: "Apple", name: "Apple iPhone 12 (64 GB)", baseValue: 10500 },
      { brand: "Apple", name: "Apple iPhone 11 (64 GB)", baseValue: 7500 },
      { brand: "Samsung", name: "Samsung Galaxy S23 Ultra 5G", baseValue: 22000 },
      { brand: "Samsung", name: "Samsung Galaxy S22 5G", baseValue: 13500 },
      { brand: "Samsung", name: "Samsung Galaxy Note 20", baseValue: 9000 },
      { brand: "Samsung", name: "Samsung Galaxy A54 5G", baseValue: 6500 },
      { brand: "OnePlus", name: "OnePlus 11 5G (16GB RAM)", baseValue: 15000 },
      { brand: "OnePlus", name: "OnePlus 10 Pro 5G", baseValue: 11000 },
      { brand: "OnePlus", name: "OnePlus Nord CE 3 5G", baseValue: 5500 },
      { brand: "Xiaomi", name: "Xiaomi 13 Pro 5G", baseValue: 14000 },
      { brand: "Xiaomi", name: "Redmi Note 12 Pro 5G", baseValue: 5000 }
    ]
  },
  laptops: {
    brands: ["Apple", "Dell", "HP", "Lenovo", "Asus"],
    models: [
      { brand: "Apple", name: "Apple MacBook Pro 14 M2 Pro", baseValue: 24500 },
      { brand: "Apple", name: "Apple MacBook Air 13 M1", baseValue: 18000 },
      { brand: "Dell", name: "Dell XPS 15 OLED Core i7", baseValue: 19000 },
      { brand: "Dell", name: "Dell Inspiron 15 Core i5", baseValue: 9500 },
      { brand: "HP", name: "HP Spectre x360 2-in-1 Touch", baseValue: 18500 },
      { brand: "HP", name: "HP Pavilion 15 Gaming Core i5", baseValue: 8500 },
      { brand: "Lenovo", name: "Lenovo ThinkPad X1 Carbon Gen 9", baseValue: 19500 },
      { brand: "Lenovo", name: "Lenovo IdeaPad Slim 3 Core i3", baseValue: 7500 },
      { brand: "Asus", name: "Asus ROG Zephyrus G14 Ryzen 7", baseValue: 17000 }
    ]
  },
  tablets: {
    brands: ["Apple", "Samsung"],
    models: [
      { brand: "Apple", name: "Apple iPad Pro 11-inch M1 (128 GB)", baseValue: 16000 },
      { brand: "Apple", name: "Apple iPad Air 5th Gen (64 GB)", baseValue: 12500 },
      { brand: "Apple", name: "Apple iPad 10th Gen (64 GB)", baseValue: 8000 },
      { brand: "Samsung", name: "Samsung Galaxy Tab S8 11-inch", baseValue: 13000 },
      { brand: "Samsung", name: "Samsung Galaxy Tab A8 10.5", baseValue: 4500 }
    ]
  },
  smartwatches: {
    brands: ["Apple", "Samsung"],
    models: [
      { brand: "Apple", name: "Apple Watch Series 8 GPS 45mm", baseValue: 9000 },
      { brand: "Apple", name: "Apple Watch SE GPS 44mm", baseValue: 5000 },
      { brand: "Samsung", name: "Samsung Galaxy Watch 5 Pro", baseValue: 7500 }
    ]
  },
  audio: {
    brands: ["Sony", "Bose", "Apple"],
    models: [
      { brand: "Sony", name: "Sony WH-1000XM5 Wireless ANC", baseValue: 11000 },
      { brand: "Bose", name: "Bose QuietComfort 45 Headphones", baseValue: 9500 },
      { brand: "Apple", name: "Apple AirPods Pro (2nd Gen)", baseValue: 7500 }
    ]
  }
};

function openExchangeModal(product, currentPrice) {
  const modal = document.getElementById("exchangeValuationModal");
  if (!modal) return;
  const catSelect = document.getElementById("modalCategorySelect");
  const brandSelect = document.getElementById("modalBrandSelect");
  const modelSelect = document.getElementById("modalModelSelect");
  const screenSelect = document.getElementById("modalDiagScreen");
  const bodySelect = document.getElementById("modalDiagBody");
  const quoteValEl = document.getElementById("modalQuoteVal");
  const imeiInput = document.getElementById("modalExchangeImei");
  const imeiError = document.getElementById("modalImeiError");
  const cancelBtn = document.getElementById("btnCancelExchangeModal");
  const applyBtn = document.getElementById("btnApplyExchangeModal");
  const closeBtn = document.getElementById("modalCloseBtn");

  const catalog = window.ELECTROMART_EXCHANGE_CATALOG || PDP_EXCHANGE_CATALOG;

  function populateBrands() {
    const cat = catSelect ? catSelect.value : "smartphones";
    const data = catalog[cat] || catalog.smartphones;
    if (brandSelect) {
      brandSelect.innerHTML = data.brands.map(b => `<option value="${b}">${b}</option>`).join("");
      populateModels();
    }
  }

  function populateModels() {
    const cat = catSelect ? catSelect.value : "smartphones";
    const brand = brandSelect ? brandSelect.value : "";
    const data = catalog[cat] || catalog.smartphones;
    const models = data.models.filter(m => !brand || m.brand === brand);
    if (modelSelect) {
      modelSelect.innerHTML = models.map(m => `<option value="${m.name}">${m.name}</option>`).join("");
      updateQuote();
    }
  }

  function updateQuote() {
    const cat = catSelect ? catSelect.value : "smartphones";
    const data = catalog[cat] || catalog.smartphones;
    const modelName = modelSelect ? modelSelect.value : "";
    const model = data.models.find(m => m.name === modelName) || data.models[0];
    const base = model ? model.baseValue : 10000;
    const powerRadio = document.querySelector('input[name="modalDiagPower"]:checked');
    const powerOn = powerRadio ? powerRadio.value === "yes" : true;
    let val = base;
    if (!powerOn) {
      val = Math.round(base * 0.2);
    } else {
      const s = screenSelect ? screenSelect.value : "flawless";
      const b = bodySelect ? bodySelect.value : "flawless";
      const sDed = s === "minor" ? 1000 : s === "heavy" ? 2500 : s === "cracked" ? 5000 : 0;
      const bDed = b === "minor" ? 500 : b === "heavy" ? 1500 : 0;
      val = Math.max(500, base - sDed - bDed);
    }
    const finalVal = Math.min(25000, val + 1000); // 1000 ElectroMart trade-in bonus
    if (quoteValEl) {
      quoteValEl.textContent = "₹" + finalVal.toLocaleString("en-IN");
    }
    return { model: model || { name: modelName || "Device" }, finalVal, category: cat, brand: brandSelect ? brandSelect.value : "" };
  }

  if (catSelect && !catSelect._bound) {
    catSelect._bound = true;
    catSelect.addEventListener("change", populateBrands);
  }
  if (brandSelect && !brandSelect._bound) {
    brandSelect._bound = true;
    brandSelect.addEventListener("change", populateModels);
  }
  if (modelSelect && !modelSelect._bound) {
    modelSelect._bound = true;
    modelSelect.addEventListener("change", updateQuote);
  }
  if (screenSelect && !screenSelect._bound) {
    screenSelect._bound = true;
    screenSelect.addEventListener("change", updateQuote);
  }
  if (bodySelect && !bodySelect._bound) {
    bodySelect._bound = true;
    bodySelect.addEventListener("change", updateQuote);
  }
  document.querySelectorAll('input[name="modalDiagPower"]').forEach(r => {
    if (!r._bound) {
      r._bound = true;
      r.addEventListener("change", updateQuote);
    }
  });

  populateBrands();
  if (imeiInput) imeiInput.value = "";
  if (imeiError) imeiError.style.display = "none";

  function closeModal() {
    if (typeof modal.close === "function") {
      modal.close();
    } else {
      modal.removeAttribute("open");
      modal.style.display = "none";
    }
  }

  if (cancelBtn) cancelBtn.onclick = closeModal;
  if (closeBtn) closeBtn.onclick = closeModal;

  if (applyBtn) {
    applyBtn.onclick = async () => {
      const q = updateQuote();
      const imei = String(imeiInput ? imeiInput.value : "").trim();
      const isPhone = q.category === "smartphones";
      const isValid = isPhone ? /^\d{15}$/.test(imei) : /^[A-Za-z0-9]{6,18}$/.test(imei);
      if (!isValid) {
        if (imeiError) imeiError.style.display = "block";
        return;
      }
      if (imeiError) imeiError.style.display = "none";

      const session = readAuthSession();
      if (!session || !session.token) {
        window.location.href = "login.html";
        return;
      }

      applyBtn.disabled = true;
      try {
        const condition = {
          power: document.querySelector('input[name="modalDiagPower"]:checked')?.value || "yes",
          screen: screenSelect ? screenSelect.value : "flawless",
          body: bodySelect ? bodySelect.value : "flawless"
        };
        const response = await fetch(`${API_BASE_URL}/exchange/quote`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.token}`
          },
          body: JSON.stringify({
            targetProductId: String(product.id),
            category: q.category,
            brand: q.brand,
            modelName: q.model.name,
            condition
          })
        });
        const quote = await response.json().catch(() => ({}));
        if (!response.ok || !quote.quoteId) {
          throw new Error(quote.message || "Unable to issue an exchange quote.");
        }

        const exCart = JSON.parse(localStorage.getItem(PDP_EXCHANGE_STORAGE_KEY) || "{}");
        exCart[String(product.id)] = {
          targetProductId: String(product.id),
          quoteId: quote.quoteId,
          discountAmount: Number(quote.discountAmount),
          expiresAt: quote.expiresAt,
          category: q.category,
          brand: q.brand,
          modelName: q.model.name,
          condition,
          conditionTier: getPdpExchangeConditionTier(condition),
          timestamp: new Date().toISOString()
        };
        localStorage.setItem(PDP_EXCHANGE_STORAGE_KEY, JSON.stringify(exCart));
        sessionStorage.setItem(`${PDP_EXCHANGE_IMEI_SESSION_PREFIX}${quote.quoteId}`, imei);
        if (quoteValEl) quoteValEl.textContent = `₹${Number(quote.discountAmount).toLocaleString("en-IN")}`;

        closeModal();
        renderPdpExchangeWidget(product, currentPrice);
      } catch (error) {
        if (imeiError) {
          imeiError.textContent = error.message || "Unable to issue an exchange quote.";
          imeiError.style.display = "block";
        }
      } finally {
        applyBtn.disabled = false;
      }
    };
  }

  if (typeof modal.showModal === "function") {
    modal.showModal();
  } else {
    modal.setAttribute("open", "");
    modal.style.display = "block";
  }
}

function renderPdpExchangeWidget(product, currentPrice) {
  if (!product) return;
  const card = document.getElementById("pdpExchangeSelectorCard");
  if (!card) return;

  const noExchangeRadio = document.getElementById("pdpOptNoExchange");
  const withExchangeRadio = document.getElementById("pdpOptWithExchange");
  const priceNoExchangeEl = document.getElementById("pdpPriceWithoutExchange");
  const upToBadge = document.getElementById("pdpExchangeUpToBadge");
  const detailsPanel = document.getElementById("pdpExchangeDetailsPanel");
  const unselectedState = document.getElementById("pdpExchangeUnselectedState");
  const selectedCard = document.getElementById("pdpExchangeSelectedCard");
  const appliedNameEl = document.getElementById("pdpAppliedDeviceName");
  const appliedSavingsEl = document.getElementById("pdpAppliedSavingsVal");
  const btnOpenModal = document.getElementById("btnOpenExchangeModal");
  const btnChange = document.getElementById("btnChangeExchangeDevice");
  const btnRemove = document.getElementById("btnRemoveExchangeDevice");
  const pincodeInput = document.getElementById("pdpExchangePincode");
  const btnCheckPincode = document.getElementById("btnCheckExchangePincode");
  const pincodeMsg = document.getElementById("pdpExchangePincodeMsg");
  const buyBoxPriceEl = document.getElementById("buyBoxPrice");
  const estimateBrandEl = document.getElementById("pdpExchangeEstimateBrand");
  const estimateConditionEl = document.getElementById("pdpExchangeEstimateCondition");
  const estimateValueEl = document.getElementById("pdpExchangeEstimateValue");
  const estimateEffectiveEl = document.getElementById("pdpExchangeEffectivePrice");

  if (priceNoExchangeEl) priceNoExchangeEl.textContent = money(currentPrice);
  const maxDiscount = Math.min(25000, Math.max(2000, Math.round(currentPrice * 0.45)));
  if (upToBadge) upToBadge.textContent = "Up to ₹" + maxDiscount.toLocaleString("en-IN") + " off";

  let exCart = {};
  try {
    exCart = JSON.parse(localStorage.getItem(PDP_EXCHANGE_STORAGE_KEY) || "{}");
  } catch (e) {}
  const currentEx = exCart[String(product.id)];

  function applyDiscountedPrice(exchangeVal) {
    if (!buyBoxPriceEl) return;
    const effectivePrice = Math.max(0, currentPrice - exchangeVal);
    buyBoxPriceEl.innerHTML = `<span style="text-decoration: line-through; color: #565959; font-size: 0.82em; margin-right: 6px;">${money(currentPrice)}</span><span style="color: #067d62; font-weight: 700;">${money(effectivePrice)}</span>`;
  }

  function renderExchangeEstimate(ex) {
    const discount = ex ? Math.max(0, Number(ex.discountAmount || 0)) : 0;
    if (estimateBrandEl) estimateBrandEl.textContent = ex ? (ex.brand || "ElectroMart") : "--";
    if (estimateConditionEl) {
      estimateConditionEl.textContent = ex
        ? (ex.conditionTier || getPdpExchangeConditionTier(ex.condition))
        : "--";
    }
    if (estimateValueEl) estimateValueEl.textContent = ex ? `-${money(discount)}` : "--";
    if (estimateEffectiveEl) {
      estimateEffectiveEl.textContent = ex ? money(Math.max(0, currentPrice - discount)) : "--";
    }
  }

  function restoreNormalPrice() {
    if (!buyBoxPriceEl) return;
    buyBoxPriceEl.textContent = money(currentPrice);
  }

  if (currentEx && currentEx.quoteId && currentEx.discountAmount) {
    if (withExchangeRadio) withExchangeRadio.checked = true;
    if (noExchangeRadio) noExchangeRadio.checked = false;
    if (detailsPanel) detailsPanel.style.display = "block";
    if (unselectedState) unselectedState.style.display = "none";
    if (selectedCard) selectedCard.style.display = "block";
    if (appliedNameEl) appliedNameEl.textContent = currentEx.modelName || "Exchange Device";
    if (appliedSavingsEl) appliedSavingsEl.textContent = "-₹" + Number(currentEx.discountAmount).toLocaleString("en-IN");
    applyDiscountedPrice(Number(currentEx.discountAmount));
    renderExchangeEstimate(currentEx);
  } else {
    if (noExchangeRadio) noExchangeRadio.checked = true;
    if (withExchangeRadio) withExchangeRadio.checked = false;
    if (detailsPanel) detailsPanel.style.display = "none";
    if (unselectedState) unselectedState.style.display = "block";
    if (selectedCard) selectedCard.style.display = "none";
    restoreNormalPrice();
    renderExchangeEstimate(null);
  }

  if (noExchangeRadio && !noExchangeRadio._bound) {
    noExchangeRadio._bound = true;
    noExchangeRadio.addEventListener("change", () => {
      if (noExchangeRadio.checked) {
        if (detailsPanel) detailsPanel.style.display = "none";
        try {
          const c = JSON.parse(localStorage.getItem(PDP_EXCHANGE_STORAGE_KEY) || "{}");
          delete c[String(product.id)];
          localStorage.setItem(PDP_EXCHANGE_STORAGE_KEY, JSON.stringify(c));
        } catch (e) {}
        if (unselectedState) unselectedState.style.display = "block";
        if (selectedCard) selectedCard.style.display = "none";
        restoreNormalPrice();
        renderExchangeEstimate(null);
      }
    });
  }

  if (withExchangeRadio && !withExchangeRadio._bound) {
    withExchangeRadio._bound = true;
    withExchangeRadio.addEventListener("change", () => {
      if (withExchangeRadio.checked) {
        if (detailsPanel) detailsPanel.style.display = "block";
        let c = {};
        try { c = JSON.parse(localStorage.getItem(PDP_EXCHANGE_STORAGE_KEY) || "{}"); } catch (e) {}
        if (c[String(product.id)]) {
          applyDiscountedPrice(Number(c[String(product.id)].discountAmount));
          renderExchangeEstimate(c[String(product.id)]);
        } else {
          renderExchangeEstimate(null);
          openExchangeModal(product, currentPrice);
        }
      }
    });
  }

  if (btnCheckPincode && !btnCheckPincode._bound) {
    btnCheckPincode._bound = true;
    btnCheckPincode.addEventListener("click", () => {
      const pin = String(pincodeInput ? pincodeInput.value : "").trim();
      if (/^\d{6}$/.test(pin)) {
        if (pincodeMsg) {
          pincodeMsg.innerHTML = `<span style="color: #067d62; font-size: 0.85rem; font-weight: 600;">✓ Exchange service available at ${pin}</span>`;
        }
      } else {
        if (pincodeMsg) {
          pincodeMsg.innerHTML = `<span style="color: #c40000; font-size: 0.85rem;">⚠️ Please enter a valid 6-digit pincode</span>`;
        }
      }
    });
  }

  if (btnOpenModal) {
    btnOpenModal.onclick = () => openExchangeModal(product, currentPrice);
  }
  if (btnChange) {
    btnChange.onclick = () => openExchangeModal(product, currentPrice);
  }
  if (btnRemove) {
    btnRemove.onclick = () => {
      try {
        const c = JSON.parse(localStorage.getItem(PDP_EXCHANGE_STORAGE_KEY) || "{}");
        delete c[String(product.id)];
        localStorage.setItem(PDP_EXCHANGE_STORAGE_KEY, JSON.stringify(c));
      } catch (e) {}
      if (noExchangeRadio) noExchangeRadio.checked = true;
      if (withExchangeRadio) withExchangeRadio.checked = false;
      if (detailsPanel) detailsPanel.style.display = "none";
      if (unselectedState) unselectedState.style.display = "block";
      if (selectedCard) selectedCard.style.display = "none";
      restoreNormalPrice();
      renderExchangeEstimate(null);
    };
  }
}

window.renderPdpExchangeWidget = renderPdpExchangeWidget;
window.openExchangeModal = openExchangeModal;

// ==========================================
// Phase 31: Certified Renewed Alternative & Hero State
// ==========================================
function renderPdpRenewedAlternative(product, currentPrice) {
  if (!product) return;
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : (window.EM_TRANSLATIONS ? window.EM_TRANSLATIONS.en : {});

  const params = new URLSearchParams(window.location.search);
  const isRenewedView = params.get("renewed") === "true" || Boolean(product.isRenewed) || String(product.id || "").startsWith("renewed_");

  const heroBadge = document.getElementById("pdpRenewedHeroBadge");
  const altBox = document.getElementById("pdpRenewedAlternativeBox");

  if (isRenewedView) {
    // 1. Certified Renewed Product View Mode
    if (heroBadge) {
      heroBadge.style.display = "flex";
      const heroGrade = document.getElementById("pdpRenewedHeroGrade");
      if (heroGrade) {
        const gradeLetter = product.renewedGrade || "A";
        const gradeDesc = gradeLetter === "A" ? "Grade A (Pristine)" : gradeLetter === "B" ? "Grade B (Very Good)" : "Grade C (Good)";
        heroGrade.textContent = product.gradeLabel || gradeDesc;
      }
    }

    // Ensure title prefix contains [Certified Renewed]
    const titleEl = document.getElementById("productName") || document.getElementById("productTitle");
    if (titleEl && !titleEl.textContent.includes("[Certified Renewed]")) {
      titleEl.textContent = `[Certified Renewed] ${titleEl.textContent.replace(/^\[Certified Renewed\]\s*/, "")}`;
      document.title = `${titleEl.textContent} - ElectroMart`;
    }

    // Update warranty text in services/trust block
    const serviceWarranty = document.getElementById("serviceWarrantyText");
    if (serviceWarranty) {
      serviceWarranty.textContent = t.renewed_warranty_badge || "6-Month ElectroMart Warranty Included";
    }

    // Hide alternative box since this IS the renewed item
    if (altBox) {
      altBox.style.display = "none";
    }
    return;
  }

  // 2. Normal Brand-New Product View Mode
  if (heroBadge) {
    heroBadge.style.display = "none";
  }

  if (!altBox) return;

  // Look for matching renewed item in catalog
  const catalog = window.ELECTROMART_RENEWED_CATALOG || [];
  let match = null;

  if (Array.isArray(catalog) && catalog.length > 0) {
    // Exact baseProductId match
    match = catalog.find((item) => String(item.baseProductId || "").trim() === String(product.id || "").trim());

  }

  if (match) {
    altBox.style.display = "block";
    const gradeEl = document.getElementById("pdpRenewedAltGrade");
    const priceEl = document.getElementById("pdpRenewedAltPrice");
    const savingsEl = document.getElementById("pdpRenewedAltSavings");
    const viewBtn = document.getElementById("btnViewRenewedAlternative");

    if (gradeEl) {
      gradeEl.textContent = match.gradeLabel || `Grade ${match.renewedGrade || 'A'} (${match.batteryHealth || 90}%+ Battery)`;
    }
    if (priceEl) {
      priceEl.textContent = `₹${Number(match.renewedPrice || 0).toLocaleString("en-IN")}`;
    }
    if (savingsEl) {
      const basePrice = Number(currentPrice || product.price || 0);
      const renPrice = Number(match.renewedPrice || 0);
      const savingsPct = match.savingsPercent || (basePrice > renPrice ? Math.round(((basePrice - renPrice) / basePrice) * 100) : 35);
      savingsEl.textContent = `${t.renewed_savings_callout || "Save"} ${savingsPct}%`;
    }
    if (viewBtn) {
      viewBtn.href = `product-detail.html?id=${encodeURIComponent(product.id)}&renewed=true`;
      viewBtn.onclick = (e) => {
        e.preventDefault();
        // Morph product record to renewed variant
        product.isRenewed = true;
        product.renewedGrade = match.renewedGrade || "A";
        product.gradeLabel = match.gradeLabel;
        product.batteryHealth = match.batteryHealth;
        product.price = match.renewedPrice;
        product.listPrice = match.originalMrp || product.listPrice;
        product.warrantyDuration = "6 Months";
        renderProduct(product);
        window.history.pushState({}, "", `product-detail.html?id=${encodeURIComponent(product.id)}&renewed=true`);
      };
    }
  } else {
    altBox.style.display = "none";
  }
}
window.renderPdpRenewedAlternative = renderPdpRenewedAlternative;

function renderProtectionAddon(product) {
  const widget = document.getElementById("protectionPlanWidget");
  if (!widget || typeof window.isProtectionEligible !== "function") return;
  if (!window.isProtectionEligible(product)) {
    widget.hidden = true;
    widget.innerHTML = "";
    return;
  }

  const plans = Array.isArray(window.ELECTROMART_PROTECTION_PLANS) ? window.ELECTROMART_PROTECTION_PLANS : [];
  if (!plans.length) {
    widget.hidden = true;
    widget.innerHTML = "";
    return;
  }
  const selected = typeof window.getSelectedProtection === "function" ? window.getSelectedProtection(product.id) : null;
  const activePlan = selected && plans.some((plan) => plan.id === selected.id) ? selected : null;
  widget.hidden = false;
  widget.dataset.productId = String(product.id);
  widget.innerHTML = `
    <h3 id="protectionPlanTitle" data-i18n="p99x_protection_title">ElectroMart Protect / ElectroMart Care</h3>
    <p class="protection-plan-help" data-i18n="p99x_protection_help">Add eligible one-year device protection. Plan charges are shown separately with 18% GST.</p>
    <label class="protection-option protection-toggle">
      <input type="checkbox" id="protectionPlanCheckbox" ${activePlan ? "checked" : ""} aria-controls="protectionPlanChoices" aria-expanded="${activePlan ? "true" : "false"}" />
      <span>
        <strong data-i18n="p99x_protection_add_label">Add a Protection Plan</strong>
        <small data-i18n="p99x_protection_add_hint">Extended warranty or accidental damage coverage, billed with 18% GST.</small>
      </span>
    </label>
    <div id="protectionPlanChoices" class="protection-plan-choices" ${activePlan ? "" : "hidden"}>
      ${plans.map((plan) => `
        <label class="protection-option">
          <input type="radio" name="protectionPlan" value="${escapeAttribute(plan.id)}" ${activePlan && activePlan.id === plan.id ? "checked" : ""} />
          <span><strong>${escapeHtml(plan.shortName)}</strong><small> +${money(plan.price)} + 18% GST</small></span>
        </label>
      `).join("")}
    </div>
  `;
  const checkbox = widget.querySelector("#protectionPlanCheckbox");
  const choices = widget.querySelector("#protectionPlanChoices");
  if (checkbox) {
    checkbox.addEventListener("change", () => {
      if (typeof window.setSelectedProtection !== "function") return;
      if (checkbox.checked) {
        const currentChoice = widget.querySelector("input[name='protectionPlan']:checked");
        const planId = currentChoice ? currentChoice.value : (plans[0] && plans[0].id);
        window.setSelectedProtection(product.id, planId);
      } else {
        window.setSelectedProtection(product.id, null);
      }
    });
  }
  widget.querySelectorAll("input[name='protectionPlan']").forEach((input) => {
    input.addEventListener("change", () => {
      if (typeof window.setSelectedProtection !== "function") return;
      if (input.checked) {
        window.setSelectedProtection(product.id, input.value);
      }
    });
  });
  if (choices) {
    choices.hidden = !activePlan;
  }
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function" && !window._pdpProtectionUpdatedBound) {
  window._pdpProtectionUpdatedBound = true;
  window.addEventListener("protection:updated", (event) => {
    const widget = document.getElementById("protectionPlanWidget");
    if (!widget || widget.hidden) return;
    const targetId = String(widget.dataset.productId || "");
    const detail = event && event.detail ? event.detail : {};
    if (detail.productId && targetId && String(detail.productId) !== targetId) return;
    const current = window.currentLoadedProduct;
    if (current && String(current.id) === targetId) {
      renderProtectionAddon(current);
    }
  });
}
window.renderProtectionAddon = renderProtectionAddon;

let activeRenderedProduct = null;
function renderProductHeader(product) {
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const localizedTitle = (window.getLocalizedTitle ? window.getLocalizedTitle(product, currentLang) : (product.title || product.name || "")).trim();
  const titleEl = document.getElementById("productName") || document.getElementById("productTitle") || document.querySelector("h2.product-title") || document.querySelector("h1.product-title");
  if (titleEl) titleEl.textContent = localizedTitle;
  const breadcrumbTitle = document.getElementById("crumbName") || document.getElementById("breadcrumbProductTitle");
  if (breadcrumbTitle) breadcrumbTitle.textContent = localizedTitle;
  const bundleTitle = document.querySelector(".this-item-title") || document.getElementById("bundleMainTitle");
  if (bundleTitle) bundleTitle.textContent = localizedTitle;
  document.title = localizedTitle + " - ElectroMart";
  if (productImage) productImage.alt = localizedTitle;
}
window.renderProductHeader = renderProductHeader;

/* ==========================================================================
   Phase 75 — dynamic SEO for the product detail page
   --------------------------------------------------------------------------
   Canonical URL, meta description, OpenGraph/Twitter cards and the
   Product + BreadcrumbList JSON-LD blocks are rewritten whenever a product is
   rendered, so crawlers and social shares always see the real product.
   ========================================================================== */
const SEO_SITE_ORIGIN = "https://electromart.in";
const SEO_DEFAULT_IMAGE = "https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?auto=format&fit=crop&w=1200&h=630&q=80";

function seoAbsoluteUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return SEO_DEFAULT_IMAGE;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("//")) return `https:${raw}`;
  return `${SEO_SITE_ORIGIN}/${raw.replace(/^\.?\//, "")}`;
}

function seoHead() {
  if (typeof document === "undefined") return null;
  if (document.head) return document.head;
  if (typeof document.getElementsByTagName === "function") {
    const heads = document.getElementsByTagName("head");
    if (heads && heads[0]) return heads[0];
  }
  return null;
}

function upsertSeoMeta(attribute, key, content) {
  const value = String(content == null ? "" : content).replace(/\s+/g, " ").trim();
  if (!value) return;
  const head = seoHead();
  if (!head || typeof head.querySelector !== "function") return;
  let tag = head.querySelector(`meta[${attribute}="${key}"]`);
  if (!tag) {
    if (typeof document.createElement !== "function") return;
    tag = document.createElement("meta");
    tag.setAttribute(attribute, key);
    head.appendChild(tag);
  }
  tag.setAttribute("content", value);
}

function upsertCanonicalLink(url) {
  const head = seoHead();
  if (!head || typeof head.querySelector !== "function") return;
  let link = head.querySelector('link[rel="canonical"]');
  if (!link) {
    if (typeof document.createElement !== "function") return;
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    head.appendChild(link);
  }
  link.setAttribute("href", url);
}

function upsertJsonLdScript(id, payload) {
  if (typeof document === "undefined" || typeof document.createElement !== "function") return;
  const head = seoHead();
  if (!head || typeof head.appendChild !== "function") return;
  let script = document.getElementById ? document.getElementById(id) : null;
  if (!script) {
    script = document.createElement("script");
    script.type = "application/ld+json";
    script.id = id;
    head.appendChild(script);
  }
  // Escape `<` so a product description can never close the script element.
  script.textContent = JSON.stringify(payload).replace(/</g, "\\u003c");
}

function buildProductSeoPayload(product, localizedTitle, localizedDesc) {
  const title = String(localizedTitle || product.name || product.title || "Product").replace(/\s+/g, " ").trim();
  const productId = String(product.id == null ? "" : product.id).trim();
  const canonical = `${SEO_SITE_ORIGIN}/product-detail.html?id=${encodeURIComponent(productId)}${product.isRenewed ? "&renewed=true" : ""}`;
  const price = Number(product.price);
  const stock = Number(product.stock);
  const inStock = !Number.isFinite(stock) || stock > 0;
  const description = String(
    localizedDesc
    || product.description
    || `Buy ${title} online at ElectroMart with genuine warranty, transparent INR pricing and fast delivery across India.`
  ).replace(/\s+/g, " ").trim();

  const images = [];
  const pushImage = (value) => {
    if (!value) return;
    const resolved = seoAbsoluteUrl(value);
    if (resolved && !images.includes(resolved)) images.push(resolved);
  };
  pushImage(product.image);
  if (Array.isArray(product.gallery)) product.gallery.forEach(pushImage);
  if (Array.isArray(product.images)) product.images.forEach(pushImage);
  if (!images.length) images.push(SEO_DEFAULT_IMAGE);

  const productLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: title,
    image: images,
    description,
    sku: String(product.sku || productId || title),
    category: String(product.category || "Electronics"),
    brand: { "@type": "Brand", name: String(product.brand || "ElectroMart") },
    offers: {
      "@type": "Offer",
      url: canonical,
      priceCurrency: "INR",
      price: Number.isFinite(price) ? price : 0,
      availability: inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: product.isRenewed ? "https://schema.org/UsedCondition" : "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: "ElectroMart" }
    }
  };

  const rating = Number(product.rating);
  const reviewCount = Number(product.reviewCount);
  if (Number.isFinite(rating) && rating > 0 && Number.isFinite(reviewCount) && reviewCount > 0) {
    productLd.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(rating.toFixed(1)),
      reviewCount,
      bestRating: 5,
      worstRating: 1
    };
  }

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SEO_SITE_ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "Products", item: `${SEO_SITE_ORIGIN}/products.html` },
      { "@type": "ListItem", position: 3, name: title, item: canonical }
    ]
  };

  return { title, canonical, description, images, productLd, breadcrumbLd };
}

function applyProductSeo(product, options = {}) {
  if (!product) return null;
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const localizedTitle = options.localizedTitle
    || (window.getLocalizedTitle ? window.getLocalizedTitle(product, currentLang) : (product.title || product.name || ""));
  const localizedDesc = options.localizedDesc
    || (window.getLocalizedDescription ? window.getLocalizedDescription(product, currentLang) : "");
  const seo = buildProductSeoPayload(product, localizedTitle, localizedDesc);

  document.title = `${seo.title} - ElectroMart`;
  upsertCanonicalLink(seo.canonical);
  upsertSeoMeta("name", "description", seo.description);
  upsertSeoMeta("property", "og:type", "product");
  upsertSeoMeta("property", "og:site_name", "ElectroMart");
  upsertSeoMeta("property", "og:title", seo.title);
  upsertSeoMeta("property", "og:description", seo.description);
  upsertSeoMeta("property", "og:url", seo.canonical);
  upsertSeoMeta("property", "og:image", seo.images[0]);
  upsertSeoMeta("name", "twitter:card", "summary_large_image");
  upsertSeoMeta("name", "twitter:title", seo.title);
  upsertSeoMeta("name", "twitter:description", seo.description);
  upsertSeoMeta("name", "twitter:url", seo.canonical);
  upsertSeoMeta("name", "twitter:image", seo.images[0]);
  upsertJsonLdScript("pdpProductJsonLd", seo.productLd);
  upsertJsonLdScript("pdpBreadcrumbJsonLd", seo.breadcrumbLd);
  try {
    if (window.ElectroMartShare && typeof window.ElectroMartShare.buildProductSharePayload === "function") {
      seo.share = window.ElectroMartShare.buildProductSharePayload(product, {
        title: seo.title,
        url: seo.canonical,
        language: currentLang
      });
      window.ELECTROMART_PDP_SHARE = seo.share;
    }
  } catch (error) {
    /* Social share payloads are progressive enhancement and must never block PDP rendering. */
  }
  window.ELECTROMART_PDP_SEO = seo;
  return seo;
}
window.applyProductSeo = applyProductSeo;
window.buildProductSeoPayload = buildProductSeoPayload;

/* ==========================================================================
   Phase 98.5 — Unified PDP Variant Selector
   ========================================================================== */
function renderPdpVariants(product, t) {
  const variantsBlock = document.getElementById("pdpVariants");
  const variantsList = document.getElementById("pdpVariantList");
  const variantsStatus = document.getElementById("pdpVariantStatus");
  if (!variantsBlock || !variantsList) return;
  const options = Array.isArray(product && product.variants) ? product.variants : [];
  if (!options.length) {
    variantsBlock.hidden = true;
    variantsList.innerHTML = "";
    if (variantsStatus) variantsStatus.textContent = "";
    return;
  }
  const trans = t || getPdpTranslations();
  const selectedLabel = trans.p985_variant_selected || "{label} selected";
  const writeStatus = (option) => {
    if (!variantsStatus) return;
    variantsStatus.textContent = String(selectedLabel).replace("{label}", option ? option.label : "");
  };
  variantsList.innerHTML = options.map((option) => {
    const isSelected = Boolean(option.selected) && option.available !== false;
    const disabledAttr = option.available === false ? " disabled" : "";
    return `<button type="button" class="pdp-variant-chip${isSelected ? " pdp-variant-chip--selected" : ""}" data-variant-id="${escapeAttribute(option.id)}" data-variant-value="${escapeAttribute(option.value)}" aria-pressed="${isSelected ? "true" : "false"}"${disabledAttr}>${escapeHtml(option.label)}</button>`;
  }).join("");
  variantsBlock.hidden = false;
  const activeOption = options.find((option) => option.selected && option.available !== false) || options.find((option) => option.available !== false) || options[0];
  writeStatus(activeOption);
  if (variantsList.querySelectorAll) {
    variantsList.querySelectorAll(".pdp-variant-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        if (chip.disabled) return;
        const chosenId = chip.getAttribute("data-variant-id");
        options.forEach((option) => {
          option.selected = String(option.id) === String(chosenId);
        });
        variantsList.querySelectorAll(".pdp-variant-chip").forEach((item) => {
          const chosen = String(item.getAttribute("data-variant-id")) === String(chosenId);
          item.classList.toggle("pdp-variant-chip--selected", chosen);
          item.setAttribute("aria-pressed", chosen ? "true" : "false");
        });
        const chosenOption = options.find((option) => String(option.id) === String(chosenId));
        writeStatus(chosenOption);
      });
    });
  }
}
window.renderPdpVariants = renderPdpVariants;

/* ==========================================================================
   Phase 98.5 — Unified PDP Entry Renderer
   ========================================================================== */
function renderProduct(product) {
  product = normalizeProductView(product);
  activeRenderedProduct = product;
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : (window.EM_TRANSLATIONS ? window.EM_TRANSLATIONS.en : {});
  currentProductRecord = product;
  cacheCatalogProduct(product);
  saveRecentlyViewed(product.id);
  const mediaItems = buildProductMedia(product);
  failedMediaIndexes = new Set();
  currentMediaItems = mediaItems.slice();
  currentMediaIndex = 0;
  zoomPaneScale = 220;
  if (imageZoomPane) {
    imageZoomPane.style.backgroundSize = `${zoomPaneScale}%`;
  }
  renderMediaThumbs(mediaItems);
  setMainMedia(mediaItems[0], 0);
  const localizedTitle = (window.getLocalizedTitle ? window.getLocalizedTitle(product, currentLang) : (product.title || product.name || "")).trim();
  const displayTitle = localizedTitle || product.name || "ElectroMart Product";
  const localizedDesc = (window.getLocalizedDescription ? window.getLocalizedDescription(product, currentLang) : "").trim();
  const localizedSpecs = window.getLocalizedSpecs ? window.getLocalizedSpecs(product, currentLang) : [];

  productImage.alt = displayTitle;
  productImage.onerror = function() {
    this.onerror = null;
    this.src = FALLBACK_IMAGE_URL;
  };
  productName.textContent = displayTitle;
  
  // 1. Localized Breadcrumb
  const breadcrumbEl = document.getElementById("productBreadcrumb");
  if (breadcrumbEl) {
    breadcrumbEl.innerHTML = `<a href="products.html" data-i18n="breadcrumb_products">${t.breadcrumb_products || "Products"}</a> &gt; <span id="crumbName">${escapeHtml(displayTitle)}</span>`;
  }
  renderProductHeader(product);
  applyProductSeo(product);

  // 2. Localized Brand & Store Link
  productBrand.textContent = `${t.brand_label || "Brand:"} ${product.brand}`;
  const cleanVisitStore = String(t.visit_store_prefix || "Store").replace(/:\s*$/, "").trim();
  const brandStoreText = (currentLang === "en")
    ? `Visit the ${product.brand} Store`
    : `${product.brand} ${cleanVisitStore}`.replace(/:\s*$/, "").trim();
  brandStoreLink.textContent = brandStoreText;
  brandStoreLink.href = `brands.html?brand=${encodeURIComponent(String(product.brand || "").trim())}`;
  const productBrandRow = document.getElementById("productBrandRow");
  if (productBrandRow) {
    productBrandRow.innerHTML = `<a id="brandStoreLink" href="brands.html?brand=${encodeURIComponent(String(product.brand || "").trim())}" class="brand-store-link">${brandStoreText}</a>`;
  }
  const starChars = renderStarCharacters(product.rating);
  const reviewCount = Number(product.reviewCount || 0);
  productRating.innerHTML = `
    <span class="rating-stars-display" style="color: #de7921; font-size: 1.1rem; letter-spacing: 1px;">${starChars}</span>
    <span class="rating-value-text" style="font-weight: 700; margin: 0 6px; color: #0f1111;">${Number(product.rating || 0).toFixed(1)}</span>
    <a href="#reviewsBlock" class="rating-count-link" style="color: #007185; text-decoration: none; font-size: 0.95rem;">${reviewCount.toLocaleString("en-IN")} ${t.ratings_label || "ratings"}</a>
  `;
  const choiceBadge = document.getElementById("amazonsChoiceBadge");
  if (choiceBadge) {
    const isChoice = Number(product.rating || 0) >= 4.3 || Boolean(product.featured);
    choiceBadge.style.display = isChoice ? "inline-flex" : "none";
  }
  const socialBought = document.getElementById("socialBoughtCount");
  if (socialBought) {
    socialBought.textContent = t.bought_in_past_month || "1K+ bought in past month";
  }
  const price = Number(product.price || 0);
  const listPrice = Number(product.listPrice || product.price || 0);
  const discountPercent = listPrice > price ? Math.round(((listPrice - price) / listPrice) * 100) : 0;
  const hasStockValue = Number.isFinite(Number(product.stock));
  const stockCount = hasStockValue ? Number(product.stock) : null;
  const isInStock = stockCount == null || stockCount > 0;
  productPrice.textContent = money(price);
  buyBoxPrice.textContent = money(price);
  productListPrice.textContent = listPrice > price ? `M.R.P.: ${money(listPrice)}` : "";
  if (productDealMeta) {
    productDealMeta.textContent = "";
    productDealMeta.style.display = "none";
  }
  renderAmazonPrice(product, price, listPrice, discountPercent, t);
  renderPdpFinanceModal(product);
  buyBoxMrp.textContent = listPrice > price ? `M.R.P.: ${money(listPrice)}` : "";
  buyBoxSavings.textContent = discountPercent > 0 ? `${t.you_save || "Save"} ${money(listPrice - price)} (${discountPercent}% off)` : "";
  productSegment.textContent = product.segment;
  const fallbackDescription = `Explore ${displayTitle} for ${product.category} needs with trusted performance and reliable support.`;
  const descriptionRaw = String(localizedDesc || product.description || "").trim();
  if (!descriptionRaw || descriptionRaw.includes("I'm a product description")) {
    productDescription.textContent = localizedDesc || fallbackDescription;
  } else if (/<[a-z][\s\S]*>/i.test(descriptionRaw) || /&[a-z]+;/i.test(descriptionRaw)) {
    const sanitized = descriptionRaw
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "")
      .replace(/\son\w+="[^"]*"/gi, "")
      .replace(/\son\w+='[^']*'/gi, "");
    productDescription.innerHTML = sanitized;
  } else {
    productDescription.textContent = localizedDesc || descriptionRaw;
  }
  const statusUpper = String(product.status || "active").toUpperCase();
  const statusMap = {
    ACTIVE: t.val_active || "सक्रिय",
    INACTIVE: t.val_inactive || "निष्क्रिय"
  };
  const metaRow = document.getElementById("productQuickMeta") || productStockMeta;
  if (metaRow) {
    metaRow.innerHTML = `${t.tbl_stock || "उपलब्ध स्टॉक"}: ${stockCount == null ? (t.val_available || "उपलब्ध") : stockCount} | ${t.tbl_status || "स्थिति"}: ${statusMap[statusUpper] || statusUpper} | ${t.tbl_fulfillment || "फुलफिलमेंट"}: ${String(product.fulfillment || "fbm").toUpperCase()}`;
  }
  if (productKeywordLine) {
    productKeywordLine.style.display = "none";
  }
  // Amazon Style Dynamic Delivery Date & Location
  const deliveryDateHighlight = document.getElementById("deliveryDateHighlight");
  if (deliveryDateHighlight) {
    const d = new Date();
    d.setDate(d.getDate() + (product.segment === "b2c" ? 1 : 2));
    try {
      const formattedDate = d.toLocaleDateString(currentLang === "hi" ? "hi-IN" : "en-IN", {
        weekday: "long",
        day: "numeric",
        month: "long"
      });
      deliveryDateHighlight.textContent = formattedDate;
    } catch (e) {
      deliveryDateHighlight.textContent = "Tomorrow";
    }
  }
  const deliveryPincodeInput = document.getElementById("pdpDeliveryPincode");
  if (deliveryPincodeInput && PDP_CONVERSION_UTILS.isValidPincode(deliveryPincodeInput.value)) {
    renderPdpDeliveryEstimate(deliveryPincodeInput.value);
  }

  const updateBuyboxLocation = (city, postal) => {
    if (!buyboxLocText) return;
    const locPrefix = currentLang === "hi" ? "डिलीवरी: " : "Deliver to ";
    if (city && postal) {
      buyboxLocText.textContent = `${locPrefix} ${city} ${postal}`;
    } else if (postal) {
      buyboxLocText.textContent = `${locPrefix} ${postal}`;
    } else {
      buyboxLocText.textContent = `${locPrefix} New Delhi 110001`;
    }
  };

  const buyboxLocText = document.getElementById("buyboxLocationText");
  if (buyboxLocText) {
    let savedLoc = null;
    try {
      const raw = localStorage.getItem("electromart_delivery_location");
      savedLoc = raw ? JSON.parse(raw) : null;
    } catch (e) {}
    const savedPin = savedLoc?.postal || (typeof localStorage !== "undefined" && localStorage.getItem("electromart_delivery_pincode")) || "";
    const savedCity = savedLoc?.city || "";
    updateBuyboxLocation(savedCity, savedPin);
  }

  const buyboxLocLink = document.getElementById("buyboxLocationLink");
  if (buyboxLocLink && !buyboxLocLink._bound) {
    buyboxLocLink._bound = true;
    buyboxLocLink.addEventListener("click", (e) => {
      if (e) e.preventDefault();
      if (typeof window.openLocationModal === "function") {
        window.openLocationModal();
      } else {
        const trigger = document.getElementById("locationTrigger");
        if (trigger) trigger.click();
      }
    });
  }

  if (!window._buyboxLocEventBound) {
    window._buyboxLocEventBound = true;
    window.addEventListener("electromart:locationChanged", (e) => {
      const detail = e && e.detail;
      if (detail) {
        updateBuyboxLocation(detail.city, detail.postal);
      }
    });
  }

  deliveryText.textContent = product.segment === "b2c" ? (t.free_delivery_tomorrow || "FREE delivery by tomorrow") : "Business delivery options available";
  const taxInfoEl = document.getElementById("taxInfo");
  if (taxInfoEl) {
    taxInfoEl.textContent = t.inclusive_all_taxes || "Inclusive of all taxes";
  }
  const buyBoxMeta = document.getElementById("buyBoxMetaDetails");
  if (buyBoxMeta) {
    buyBoxMeta.innerHTML = `
      <div class="meta-row" style="display: flex; justify-content: space-between; font-size: 0.85rem; margin-top: 4px; color: #565959;">
        <span>${t.ships_from || "Ships from:"}</span> <strong style="color: #0f1111;">ElectroMart</strong>
      </div>
      <div class="meta-row" style="display: flex; justify-content: space-between; font-size: 0.85rem; margin-top: 4px; color: #565959;">
        <span>${t.sold_by || "Sold by:"}</span> <strong style="color: #0f1111;">${product.brand || "ElectroMart"} Retail</strong>
      </div>
      <div class="meta-row" style="display: flex; justify-content: space-between; font-size: 0.85rem; margin-top: 4px; color: #565959;">
        <span>${t.returns_label || "Returns:"}</span> <strong style="color: #007185;">${t.returns_period || "7 days Replacement"}</strong>
      </div>
      <div class="meta-row" style="font-size: 0.85rem; margin-top: 4px; color: #007185;">
        <span>${t.payment_secure || "Payment: Secure transaction"}</span>
      </div>
    `;
  }
  availabilityText.textContent = isInStock
    ? (product.segment === "b2c" ? (t.in_stock || "In Stock") : `${t.in_stock || "In Stock"} (B2B)`)
    : (t.out_of_stock || "Currently unavailable");
  const stockEl = document.querySelector(".stock-status");
  if (stockEl && isInStock) {
    stockEl.textContent = t.in_stock || "In Stock";
  }
  availabilityText.classList.toggle("in-stock", isInStock);
  addToCartBtn.disabled = !isInStock;
  addToCartBtn.textContent = isInStock ? (t.add_to_cart || "Add to Cart") : (t.out_of_stock || "Out of Stock");
  setBackInStockPanelState(product, isInStock);
  if (crumbName) {
    crumbName.textContent = displayTitle;
  }
  const productCategoryFamily = getProductCategoryFamily(product);
  renderOffers(price, listPrice, productCategoryFamily);
  renderFrequentlyBoughtTogether(product, t);
  renderPdpLiveStreamCallout(product);
  renderPdpSmartHomeCompatibility(product);
  renderServices(product, isInStock);
  renderReviewSummary(product);
  renderQa(product);
  renderAplusBrandContent(product);
  renderCompareSimilarItems(product);
  renderPdpExchangeWidget(product, price);
  renderPdpRenewedAlternative(product, price);
  renderProtectionAddon(product);
  renderPdpGlobalStoreCallout(product);
  renderPdpLaunchpadCallout(product);
  renderPdpGamingArenaCallout(product);
  renderPdpStudentDiscountCallout(product);
  renderPdpBulkTradeInCallout(product);
  renderPdpLoyaltyCallout(product);
  renderPdpSubscriptionCallout(product);
  renderPdpEMICallout(product);

  renderRecentlyViewedDetailSection();
  if (window.ElectroMart && window.ElectroMart.Recommendations && typeof window.ElectroMart.Recommendations.renderProduct === "function") {
    window.ElectroMart.Recommendations.renderProduct(product);
  }

  const isBattery = /\b(battery|बैटरी)\b/i.test(String(product.name || "") + " " + String(product.title || "") + " " + String(product.category || "") + " " + String(product.sku || ""));
  
  const batteryFallbackSpecs = currentLang === "hi" ? [
    "प्रीमियम ग्रेड लिथियम-आयन लैपटॉप बैटरी",
    "सटीक फिटिंग और ओवर-चार्जिंग प्रोटेक्शन सर्किट",
    "लंबे समय तक चलने वाली बैटरी लाइफ और तेज़ चार्जिंग सपोर्ट",
    "1 वर्ष की निर्माता वारंटी और रिप्लेसमेंट सपोर्ट"
  ] : [
    "Premium grade Lithium-ion laptop battery",
    "Precision fit with over-charging protection circuit",
    "Long battery life and fast charging support",
    "1 Year manufacturer warranty and replacement support"
  ];

  const rawKeywords = Array.isArray(product.keywords) ? product.keywords.map(k => String(k || "").trim().toLowerCase()) : [];
  const candidateSpecs = (Array.isArray(localizedSpecs) && localizedSpecs.length)
    ? localizedSpecs
    : (Array.isArray(product.specs) && product.specs.length
      ? product.specs
      : (Array.isArray(product.aboutSpecs) ? product.aboutSpecs : []));
  
  const cleanSpecs = candidateSpecs.filter(spec => {
    const s = String(spec || "").replace(/^[-•\s]+/, "").trim().toLowerCase();
    if (!s) return false;
    if (rawKeywords.includes(s)) return false;
    if (["laptop battery", "lenovo laptop battery", "lenovo store"].includes(s)) return false;
    return true;
  });

  let finalSpecs = [];
  if (cleanSpecs.length > 0) {
    finalSpecs = cleanSpecs;
  } else if (isBattery) {
    finalSpecs = batteryFallbackSpecs;
  } else {
    finalSpecs = specMap[productCategoryFamily] || ["Quality assured", "Trusted by customers", "Fast delivery options"];
  }

  productSpecs.innerHTML = finalSpecs.map((spec) => `<li>${localizeSpec(spec, t)}</li>`).join("");
  
  const bulletMap = {
    "High performance processor": t.spec_high_performance || "उच्च प्रदर्शन प्रोसेसर",
    "SSD storage": t.spec_ssd_storage || "एसएसडी स्टोरेज",
    "Long battery life": t.spec_battery_life || "लंबी बैटरी लाइफ",
    "Mobile and Wearable Tech": t.spec_mobile_wearable || "मोबाइल और वियरेबल तकनीक",
    "Water resistant IP68": t.spec_water_resistant || "वॉटर रेसिस्टेंट IP68",
    "Up to 7 days battery life": t.spec_battery_7days || "7 दिनों तक की बैटरी लाइफ",
    "Premium grade Lithium-ion laptop battery": "प्रीमियम ग्रेड लिथियम-आयन लैपटॉप बैटरी",
    "Precision fit with over-charging protection circuit": "सटीक फिटिंग और ओवर-चार्जिंग प्रोटेक्शन सर्किट",
    "Extended battery life and fast-charging support": "लंबे समय तक चलने वाली बैटरी लाइफ और तेज़ चार्जिंग सपोर्ट",
    "Long battery life and fast charging support": "लंबे समय तक चलने वाली बैटरी लाइफ और तेज़ चार्जिंग सपोर्ट",
    "1 Year manufacturer warranty and replacement support": "1 वर्ष की निर्माता वारंटी और रिप्लेसमेंट सपोर्ट"
  };
  document.querySelectorAll("#productSpecs li, #aboutItemBulletList li").forEach((li) => {
    const text = String(li && li.textContent || "").trim();
    if (bulletMap[text]) li.textContent = bulletMap[text];
  });

  renderProductInfoTable(product, stockCount, productCategoryFamily, price, listPrice);
  renderPdpVariants(product, t);

  addToCartBtn.setAttribute("data-id", String(product.id));
  syncWishlistButton(product.id);
  syncCompareButton(product.id);
  void hydrateRelatedProducts(product);

  // Phase 29: 360 Showroom & Virtual Workspace Studio Link Sync
  const btn360 = document.getElementById("btnPdp360Showroom");
  if (btn360) {
    btn360.href = `showroom.html?productId=${encodeURIComponent(product.id)}`;
  }
  const linkWorkspace = document.getElementById("linkPdpWorkspaceBuilder");
  if (linkWorkspace) {
    linkWorkspace.href = `workspace-builder.html?computeId=${encodeURIComponent(product.id)}`;
  }

  localizeBatterySpecs();
}

function localizeBatterySpecs() {
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  if (currentLang !== "hi") return;
  const specTranslations = [
    { en: /Capacity:\s*/gi, hi: "क्षमता: " },
    { en: /Voltage:\s*/gi, hi: "वोल्टेज: " },
    { en: /Number of cells?:\s*/gi, hi: "सेल की संख्या: " },
    { en: /Warranty Details:\s*/gi, hi: "वारंटी विवरण: " },
    { en: /1\s*Year\s+warranty\.?/gi, hi: "1 वर्ष की वारंटी।" },
    { en: /12-months replacement warranty\.?/gi, hi: "12 महीने की रिप्लेसमेंट वारंटी।" },
    { en: /Quality Lenovo(?:\s|&nbsp;)+Yoga(?:\s|&nbsp;)+Battery/gi, hi: "उच्च गुणवत्ता वाली लेनोवो योगा बैटरी" },
    { en: /Quality\s+Lenovo(?:\s|&nbsp;)+[A-Z0-9\.\s]+(?:\s|&nbsp;)+Battery/gi, hi: "उच्च गुणवत्ता वाली लेनोवो बैटरी" },
    { en: /6 Months to 1 Year standard brand warranty\.?/gi, hi: "6 महीने से 1 वर्ष की मानक ब्रांड वारंटी।" },
    { en: /1 Year brand warranty with replacement support\.?/gi, hi: "1 वर्ष की ब्रांड वारंटी और रिप्लेसमेंट सपोर्ट।" },
    { en: /100%\s*compatible\s+with\s+your\s+(?:Lenovo\s+)?laptop/gi, hi: "आपके लैपटॉप के साथ 100% संगत" },
    { en: /identical size, including all electronic safety measures\.?/gi, hi: "सटीक आकार, सभी इलेक्ट्रॉनिक सुरक्षा मानकों सहित।" },
    { en: /identical size, including all safety measures\.?/gi, hi: "सटीक आकार, सभी सुरक्षा मानकों सहित।" },
    { en: /Highly Compatible(?:\s|&nbsp;)+[A-Za-z0-9\s]+?Battery for\s*/gi, hi: "अत्यधिक संगत बैटरी: " },
    { en: /Highly Compatible battery for\s*/gi, hi: "अत्यधिक संगत बैटरी: " },
    { en: /Highly Compatible for Lenovo 45N1704 battery for ThinkPad YOGA S1-S240 Laptops\.?/gi, hi: "ThinkPad YOGA S1-S240 लैपटॉप के लिए Lenovo 45N1704 बैटरी के साथ पूर्ण संगत।" },
    { en: /Compatible Part Numbers:\s*/gi, hi: "संगत पार्ट नंबर: " },
    { en: /Compatible with Laptop Models:\s*/gi, hi: "लैपटॉप मॉडल के साथ संगत: " },
    { en: /Package Content:\s*/gi, hi: "पैकेज सामग्री: " },
    { en: /Battery Use Tip:\s*/gi, hi: "बैटरी उपयोग टिप्स: " }
  ];

  const batteryPhrases = {
    "Number of cell:": "सेल की संख्या:",
    "Number of cells:": "सेल की संख्या:",
    "identical size, including all electronic safety measures.": "सटीक आकार, सभी इलेक्ट्रॉनिक सुरक्षा मानकों सहित।",
    "identical size, including all safety measures.": "सटीक आकार, सभी सुरक्षा मानकों सहित।",
    "Compatible with Laptop Models:": "लैपटॉप मॉडल के साथ संगत:",
    "Package Content:": "पैकेज सामग्री:",
    "Battery Use Tip:": "बैटरी उपयोग टिप्स:"
  };

  document.querySelectorAll(".product-key-features li, .product-description-block p, .product-description-block div, .service-item p, #productSpecs li, #aboutItemBulletList li, #productDescription li, #productDescription p, #productDescription, #productDescription div").forEach((el) => {
    let html = el.innerHTML;
    let modified = false;

    Object.keys(batteryPhrases).forEach(enKey => {
      if (html.includes(enKey)) {
        html = html.replaceAll(enKey, batteryPhrases[enKey]);
        modified = true;
      }
    });

    specTranslations.forEach((rule) => {
      if (rule.en.test(html)) {
        html = html.replace(rule.en, rule.hi);
        modified = true;
      }
    });
    if (modified) {
      el.innerHTML = html;
    }
  });

  // Remove any dummy keyword bullets from specs lists
  document.querySelectorAll("#productSpecs li, #aboutItemBulletList li").forEach((li) => {
    const txt = (li.textContent || "").replace(/^[-•\s]+/, "").trim().toLowerCase();
    if (["laptop battery", "lenovo laptop battery", "lenovo store"].includes(txt)) {
      li.remove();
    }
  });

  // Ensure authentic battery bullets if list became empty for battery products
  const specList = document.querySelector("#productSpecs") || document.querySelector("#aboutItemBulletList");
  if (specList && (!specList.children || specList.children.length === 0) && (!specList.innerHTML || !specList.innerHTML.trim())) {
    const isBatteryProduct = (document.title || "").includes("बैटरी") || (document.title || "").includes("Battery") || /battery/i.test(window.location?.search || "");
    if (isBatteryProduct) {
      specList.innerHTML = `
        <li>प्रीमियम ग्रेड लिथियम-आयन लैपटॉप बैटरी</li>
        <li>सटीक फिटिंग और ओवर-चार्जिंग प्रोटेक्शन सर्किट</li>
        <li>लंबे समय तक चलने वाली बैटरी लाइफ और तेज़ चार्जिंग सपोर्ट</li>
        <li>1 वर्ष की निर्माता वारंटी और रिप्लेसमेंट सपोर्ट</li>
      `;
    }
  }

  const kwRow = document.querySelector(".keywords-row") || document.getElementById("productKeywordLine");
  if (kwRow) {
    kwRow.style.display = "none";
  }
}
window.localizeBatterySpecs = localizeBatterySpecs;

async function loadProductSafely(productId) {
  let product = null;
  const rawId = String(productId || "").trim();
  const renewedParams = new URLSearchParams(window.location.search);
  const wantsRenewed = renewedParams.get("renewed") === "true";

  if (wantsRenewed && rawId && Array.isArray(window.ELECTROMART_RENEWED_CATALOG)) {
    const renewedItem = window.ELECTROMART_RENEWED_CATALOG.find((item) =>
      String(item.id) === rawId || String(item.baseProductId || "") === rawId
    );
    if (renewedItem) {
      const taxProfile = typeof window.resolveRenewedTaxProfile === "function"
        ? window.resolveRenewedTaxProfile(renewedItem)
        : { hsnCode: "84713010", gstRate: 0.18 };
      product = mapApiProduct({
        id: renewedItem.id,
        name: `[Certified Renewed - Grade ${renewedItem.renewedGrade || "A"}] ${renewedItem.name}`,
        brand: renewedItem.brand,
        category: renewedItem.category,
        price: renewedItem.renewedPrice,
        listPrice: renewedItem.originalMrp,
        image: renewedItem.image,
        rating: renewedItem.rating,
        stock: 10
      });
      product.isRenewed = true;
      product.renewedGrade = renewedItem.renewedGrade || "A";
      product.gradeLabel = renewedItem.gradeLabel || `Grade ${product.renewedGrade}`;
      product.batteryHealth = renewedItem.batteryHealth || 90;
      product.warrantyDuration = "6 Months";
      product.hsnCode = taxProfile.hsnCode;
      product.gstRate = taxProfile.gstRate;
    }
  }

  // 1. Direct match in local catalog map / list (EM_CATALOG)
  if (!product && rawId) {
    const emMap = window.EM_CATALOG_MAP || {};
    const emList = window.EM_CATALOG || [];
    const directMatch = emMap[rawId] || emList.find((p) => String(p.id) === rawId);
    if (directMatch) {
      product = mapApiProduct(directMatch);
    }
  }

  // 2. Local product resolver (localStorage cache or static products)
  if (!product && rawId) {
    product = getLocalProductById(rawId);
  }

  // 3. API product lookup
  if (rawId) {
    try {
      const apiProduct = await fetchProductFromApi(rawId);
      if (apiProduct) {
        product = product ? mergeProductSources(apiProduct, product) : apiProduct;
      }
    } catch (_) {}
  }

  // 4. Fallback if product is null or incomplete
  const isComplete = (p) => p && p.id && (p.name || p.title) && p.price != null;
  if (!isComplete(product)) {
    const catalog = window.EM_CATALOG || [];
    if (catalog.length > 0) {
      product = mapApiProduct(catalog[0]);
    } else if (allProducts && allProducts.length > 0) {
      product = mapApiProduct(allProducts[0]);
    }
  }

  return product;
}
window.loadProductSafely = loadProductSafely;

async function initProductPage() {
  const productId = getProductIdFromUrl();
  const selectedProduct = await loadProductSafely(productId);
  if (!selectedProduct) {
    if (missingState) missingState.hidden = false;
    if (productDetail) productDetail.hidden = true;
    return;
  }

  if (missingState) missingState.hidden = true;

  if (window.EM_CATALOG_MAP && selectedProduct.id && !window.EM_CATALOG_MAP[String(selectedProduct.id)]) {
    window.EM_CATALOG_MAP[String(selectedProduct.id)] = selectedProduct;
  }

  window.currentLoadedProduct = selectedProduct;
  renderProduct(selectedProduct);
  if (productDetail) productDetail.hidden = false;
}

addToCartBtn.addEventListener("click", () => {
  const productId = String(addToCartBtn.getAttribute("data-id") || "").trim();
  const qty = Number(qtySelect ? qtySelect.value : 1);
  const addQty = Number.isFinite(qty) && qty > 0 ? qty : 1;
  if (productId) {
    const radioWithout = document.getElementById("pdpOptNoExchange");
    if (radioWithout && radioWithout.checked) {
      try {
        const exCart = JSON.parse(localStorage.getItem(PDP_EXCHANGE_STORAGE_KEY) || "{}");
        if (exCart[productId]) {
          delete exCart[productId];
          localStorage.setItem(PDP_EXCHANGE_STORAGE_KEY, JSON.stringify(exCart));
        }
      } catch (e) {}
    }
    const currentProd = window.currentLoadedProduct || (typeof activeRenderedProduct !== "undefined" ? activeRenderedProduct : null);
    if (currentProd && currentProd.isRenewed) {
      try {
        const catMap = loadCatalogMap();
        catMap[productId] = {
          ...catMap[productId],
          id: productId,
          name: currentProd.name.includes("Certified Renewed") ? currentProd.name : `[Certified Renewed - Grade ${currentProd.renewedGrade || 'A'}] ${currentProd.name}`,
          price: Number(currentProd.price || 0),
          image: currentProd.image || (Array.isArray(currentProd.images) && currentProd.images[0]) || "",
          isRenewed: true,
          renewedGrade: currentProd.renewedGrade || "A",
          gradeLabel: currentProd.gradeLabel || `Grade ${currentProd.renewedGrade || 'A'} (Excellent)`,
          batteryHealth: currentProd.batteryHealth || 90,
          warrantyDuration: "6 Months",
          gstRate: 0.18
        };
        saveCatalogMap(catMap);
      } catch (e) {}
    }
    addProductToCart(productId, addQty);

    const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
    const t = (window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[currentLang]) ? window.EM_TRANSLATIONS[currentLang] : {};
    const origText = addToCartBtn.textContent;
    addToCartBtn.classList.add("btn-added");
    addToCartBtn.textContent = t.cart_added_feedback || (currentLang === "hi" ? "✓ कार्ट में जोड़ा गया" : "✓ Added to Cart");
    setTimeout(() => {
      addToCartBtn.classList.remove("btn-added");
      addToCartBtn.textContent = origText;
    }, 1500);

    const flyoutPayload = currentProd ? { ...currentProd, qty: addQty } : { id: productId, qty: addQty };
    if (typeof window.openCartFlyout === "function") {
      window.openCartFlyout(flyoutPayload);
    } else {
      window.dispatchEvent(new CustomEvent("electromart:itemAddedToCart", { detail: flyoutPayload }));
    }

    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("cart:updated"));
    }
  }
});

const buyNowBtn = document.querySelector(".buy-now-btn");
if (buyNowBtn) {
  buyNowBtn.addEventListener("click", () => {
    const productId = String(addToCartBtn.getAttribute("data-id") || "").trim();
    const qty = Number(qtySelect ? qtySelect.value : 1);
    const addQty = Number.isFinite(qty) && qty > 0 ? qty : 1;
    if (productId) {
      const radioWithout = document.getElementById("pdpOptNoExchange");
      if (radioWithout && radioWithout.checked) {
        try {
          const exCart = JSON.parse(localStorage.getItem(PDP_EXCHANGE_STORAGE_KEY) || "{}");
          if (exCart[productId]) {
            delete exCart[productId];
            localStorage.setItem(PDP_EXCHANGE_STORAGE_KEY, JSON.stringify(exCart));
          }
        } catch (e) {}
      }
      addProductToCart(productId, addQty);
    }
  });
}

if (wishlistBtn) {
  wishlistBtn.addEventListener("click", () => {
    const productId = String(wishlistBtn.getAttribute("data-id") || "").trim();
    if (!productId) {
      return;
    }
    toggleWishlist(productId);
    syncWishlistButton(productId);
  });
}

if (compareBtn) {
  compareBtn.addEventListener("click", () => {
    const productId = String(compareBtn.getAttribute("data-id") || "").trim();
    if (!productId) {
      return;
    }
    toggleCompare(productId);
    syncCompareButton(productId);
    const count = loadCompareIds().length;
    const message = count > 1
      ? `${count} products ready for comparison. View in compare cart for side-by-side details.`
      : `${count} product selected for comparison. Select at least 2 to compare.`;
    console.info(message);
  });
}

if (backInStockForm) {
  backInStockForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await submitBackInStockRequest(currentProductRecord);
  });
}

if (priceDropAlertForm) {
  priceDropAlertForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    await submitPriceDropAlert(currentProductRecord);
  });
}

if (fullscreenCloseBtn) {
  fullscreenCloseBtn.addEventListener("click", closeFullscreenViewer);
}
if (fsTabImages) {
  fsTabImages.addEventListener("click", () => {
    fsMediaFilter = "images";
    updateFullscreenTabState();
    renderFullscreenThumbs();
    const firstImage = currentMediaItems.findIndex((item) => inferMediaType(item) === "image");
    if (firstImage >= 0) {
      showFullscreenMedia(firstImage);
    }
  });
}
if (fsTabVideos) {
  fsTabVideos.addEventListener("click", () => {
    fsMediaFilter = "videos";
    updateFullscreenTabState();
    renderFullscreenThumbs();
    const firstVideo = currentMediaItems.findIndex((item) => inferMediaType(item) === "video");
    if (firstVideo >= 0) {
      showFullscreenMedia(firstVideo);
    }
  });
}
if (fsZoomInBtn) {
  fsZoomInBtn.addEventListener("click", () => {
    if (fullscreenImage.hidden) {
      return;
    }
    fsZoomScale = Math.min(4, fsZoomScale + 0.25);
    applyFullscreenZoom();
  });
}
if (fsZoomOutBtn) {
  fsZoomOutBtn.addEventListener("click", () => {
    if (fullscreenImage.hidden) {
      return;
    }
    fsZoomScale = Math.max(1, fsZoomScale - 0.25);
    applyFullscreenZoom();
  });
}
if (fsThumbUpBtn) {
  fsThumbUpBtn.addEventListener("click", () => {
    scrollFullscreenThumbs("up");
  });
}
if (fsThumbDownBtn) {
  fsThumbDownBtn.addEventListener("click", () => {
    scrollFullscreenThumbs("down");
  });
}
if (fullscreenThumbs) {
  fullscreenThumbs.addEventListener("scroll", updateThumbNavButtons, { passive: true });
}
if (productImage) {
  productImage.addEventListener("click", (event) => {
    if (event.button !== 0) {
      return;
    }
    openFullscreenViewer(currentMediaIndex);
  });
}
if (productVideo) {
  productVideo.addEventListener("click", (event) => {
    if (event.button !== 0) {
      return;
    }
    openFullscreenViewer(currentMediaIndex);
  });
}
if (fullscreenViewer) {
  fullscreenViewer.addEventListener("click", (event) => {
    if (event.target === fullscreenViewer) {
      closeFullscreenViewer();
    }
  });
}
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeFullscreenViewer();
  }
});

closeFullscreenViewer();
syncCartCount();
bindZoomEvents();
wirePdpImageA11y();
bindPdpDeliveryChecker();
bindPdpFinanceDialog();
initProductPage();


window.renderProductDetailPage = function(prod) {
  const target = (prod && typeof prod === "object") ? prod : (window.currentLoadedProduct || activeRenderedProduct);
  if (target) {
    renderProduct(target);
  }
};


// 1. Global Language State Auto-Read on Page Load
document.addEventListener("DOMContentLoaded", () => {
  const currentLang = localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en";
  if (typeof applyFullPageTranslation === "function") {
    applyFullPageTranslation(currentLang);
  }
  if (typeof renderProductDetailPage === "function" && (window.currentLoadedProduct || activeRenderedProduct)) {
    renderProductDetailPage(window.currentLoadedProduct || activeRenderedProduct);
  }
  if (typeof localizeBatterySpecs === "function") {
    localizeBatterySpecs();
  }
  if (typeof renderPdpCorporateGiftingCallout === "function") {
    renderPdpCorporateGiftingCallout(window.currentLoadedProduct || activeRenderedProduct);
  }
  if (typeof renderPdpGiftCardCallout === "function") {
    renderPdpGiftCardCallout(window.currentLoadedProduct || activeRenderedProduct);
  }
});

function renderPdpCorporateGiftingCallout(product) {
  const callout = document.getElementById("pdpCorporateGiftingCallout");
  if (!callout) return;
  callout.style.display = "block";
}
window.renderPdpCorporateGiftingCallout = renderPdpCorporateGiftingCallout;

function renderPdpGiftCardCallout(product) {
  const callout = document.getElementById("pdpGiftCardCallout");
  if (!callout) return;
  callout.style.display = "block";
  const link = document.getElementById("pdpGiftCardLink");
  if (link && product && product.id) {
    link.href = "gift-cards.html?ref=pdp&productId=" + encodeURIComponent(product.id);
  }
}
window.renderPdpGiftCardCallout = renderPdpGiftCardCallout;

window.addEventListener("languageChanged", () => {
  const currentProd = window.currentLoadedProduct || (typeof activeRenderedProduct !== "undefined" ? activeRenderedProduct : null);
  if (currentProd && typeof renderAmazonPrice === "function") {
    renderAmazonPrice(currentProd);
    renderPdpFinanceModal(currentProd);
    renderFrequentlyBoughtTogether(currentProd, getPdpTranslations());
  }
  const deliveryPincodeInput = document.getElementById("pdpDeliveryPincode");
  if (deliveryPincodeInput) renderPdpDeliveryEstimate(deliveryPincodeInput.value);
  if (typeof localizeBatterySpecs === "function") {
    localizeBatterySpecs();
  }
});
