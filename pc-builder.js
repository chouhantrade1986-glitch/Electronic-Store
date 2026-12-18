/**
 * ElectroMart Custom PC Builder (Phase 98)
 * Dynamic /api/products component loading, socket/RAM/PSU compatibility,
 * live INR bundle totals, localStorage persistence, share links and cart sync.
 * Pure ElectroMart branding.
 */
(function () {
  "use strict";

  const SUPPORTED_LANGS = ["en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"];
  const BUILDER_STORAGE_KEY = "electromart_pc_builder_v1";
  const CART_STORAGE_KEY = "electromart_cart_v1";
  const CATALOG_STORAGE_KEY = "electromart_catalog_v1";
  const BUNDLE_DISCOUNT_PERCENT = 5;

  const SLOT_DEFS = [
    { key: "cpu", labelKey: "p98_slot_cpu", selectId: "cpuSelect", required: true },
    { key: "motherboard", labelKey: "p98_slot_motherboard", selectId: "motherboardSelect", required: true },
    { key: "ram", labelKey: "p98_slot_ram", selectId: "ramSelect", required: true },
    { key: "storage", labelKey: "p98_slot_storage", selectId: "storageSelect", required: true },
    { key: "gpu", labelKey: "p98_slot_gpu", selectId: "gpuSelect", required: false },
    { key: "cabinet", labelKey: "p98_slot_cabinet", selectId: "caseSelect", required: true },
    { key: "psu", labelKey: "p98_slot_psu", selectId: "psuSelect", required: true }
  ];
  const REQUIRED_SLOTS = SLOT_DEFS.filter((slot) => slot.required).map((slot) => slot.key);

  const FALLBACK_COMPONENTS = {
    cpu: [
      { id: "em-pc-cpu-i3-12100", name: "Intel Core i3-12100 12th Gen Processor", brand: "Intel", socket: "LGA1700", tdp: 60, ddr: "DDR4", price: 9299, mrp: 12499, stock: 24, rating: 4.5 },
      { id: "em-pc-cpu-i5-12400f", name: "Intel Core i5-12400F 12th Gen Processor", brand: "Intel", socket: "LGA1700", tdp: 65, ddr: "DDR5", price: 12999, mrp: 16999, stock: 20, rating: 4.7 },
      { id: "em-pc-cpu-r5-5600", name: "AMD Ryzen 5 5600 Desktop Processor", brand: "AMD", socket: "AM4", tdp: 65, ddr: "DDR4", price: 11999, mrp: 15999, stock: 18, rating: 4.6 },
      { id: "em-pc-cpu-r5-7600", name: "AMD Ryzen 5 7600 Desktop Processor", brand: "AMD", socket: "AM5", tdp: 65, ddr: "DDR5", price: 18999, mrp: 23999, stock: 15, rating: 4.8 }
    ],
    motherboard: [
      { id: "em-pc-mb-h610m", name: "Gigabyte H610M H DDR4 Motherboard", brand: "Gigabyte", socket: "LGA1700", ramType: "DDR4", formFactor: "mATX", price: 7599, mrp: 9900, stock: 16, rating: 4.4 },
      { id: "em-pc-mb-b760", name: "MSI PRO B760M-A DDR5 Motherboard", brand: "MSI", socket: "LGA1700", ramType: "DDR5", formFactor: "mATX", price: 12999, mrp: 16999, stock: 12, rating: 4.6 },
      { id: "em-pc-mb-b550", name: "ASUS Prime B550M-A DDR4 Motherboard", brand: "ASUS", socket: "AM4", ramType: "DDR4", formFactor: "mATX", price: 8999, mrp: 11999, stock: 14, rating: 4.5 },
      { id: "em-pc-mb-b650", name: "Gigabyte B650M DS3H DDR5 Motherboard", brand: "Gigabyte", socket: "AM5", ramType: "DDR5", formFactor: "mATX", price: 14999, mrp: 18999, stock: 10, rating: 4.7 }
    ],
    ram: [
      { id: "em-pc-ram-8-ddr4", name: "Corsair Vengeance LPX 8GB DDR4 3200MHz Desktop RAM", brand: "Corsair", ddr: "DDR4", capacity: 8, price: 1899, mrp: 2599, stock: 30, rating: 4.5 },
      { id: "em-pc-ram-16-ddr4", name: "Corsair Vengeance LPX 16GB DDR4 3200MHz Desktop RAM", brand: "Corsair", ddr: "DDR4", capacity: 16, price: 3299, mrp: 4399, stock: 26, rating: 4.6 },
      { id: "em-pc-ram-16-ddr5", name: "Crucial 16GB DDR5 5600MHz Desktop Memory", brand: "Crucial", ddr: "DDR5", capacity: 16, price: 4599, mrp: 5999, stock: 22, rating: 4.6 },
      { id: "em-pc-ram-32-ddr5", name: "G.Skill Ripjaws S5 32GB DDR5 6000MHz Desktop Kit", brand: "G.Skill", ddr: "DDR5", capacity: 32, price: 8999, mrp: 11499, stock: 14, rating: 4.7 },
      { id: "em-pc-ram-8-ddr3", name: "Kingston 8GB DDR3 1600MHz Desktop Memory", brand: "Kingston", ddr: "DDR3", capacity: 8, price: 1799, mrp: 2399, stock: 8, rating: 4.2 }
    ],
    storage: [
      { id: "em-pc-ssd-500", name: "WD Blue SN580 500GB NVMe SSD", brand: "WD", capacity: "500GB", price: 2899, mrp: 3999, stock: 28, rating: 4.6 },
      { id: "em-pc-ssd-1tb", name: "Crucial P3 Plus 1TB NVMe SSD", brand: "Crucial", capacity: "1TB", price: 4599, mrp: 6499, stock: 24, rating: 4.7 },
      { id: "em-pc-ssd-2tb", name: "Samsung 990 EVO 2TB NVMe SSD", brand: "Samsung", capacity: "2TB", price: 11999, mrp: 15999, stock: 12, rating: 4.8 }
    ],
    gpu: [
      { id: "em-pc-gpu-gtx1650", name: "NVIDIA GeForce GTX 1650 4GB Graphics Card", brand: "NVIDIA", power: 75, price: 12499, mrp: 15999, stock: 15, rating: 4.3 },
      { id: "em-pc-gpu-rtx3060", name: "NVIDIA GeForce RTX 3060 12GB Graphics Card", brand: "NVIDIA", power: 170, price: 26999, mrp: 32999, stock: 10, rating: 4.7 },
      { id: "em-pc-gpu-rtx4060", name: "NVIDIA GeForce RTX 4060 8GB Graphics Card", brand: "NVIDIA", power: 115, price: 31500, mrp: 37999, stock: 11, rating: 4.7 },
      { id: "em-pc-gpu-rx7600", name: "AMD Radeon RX 7600 8GB Graphics Card", brand: "AMD", power: 165, price: 24999, mrp: 29999, stock: 9, rating: 4.6 }
    ],
    cabinet: [
      { id: "em-pc-case-211", name: "Ant Esports 211 Air Mid Tower Cabinet", brand: "Ant Esports", supportedFormFactors: ["ATX", "mATX", "ITX"], price: 2999, mrp: 3999, stock: 20, rating: 4.4 },
      { id: "em-pc-case-ch510", name: "Deepcool CH510 Mesh Mid Tower Cabinet", brand: "Deepcool", supportedFormFactors: ["ATX", "mATX", "ITX"], price: 5499, mrp: 6999, stock: 13, rating: 4.6 },
      { id: "em-pc-case-q300l", name: "Cooler Master Q300L mATX Mini Tower Cabinet", brand: "Cooler Master", supportedFormFactors: ["mATX", "ITX"], price: 3999, mrp: 5299, stock: 16, rating: 4.4 }
    ],
    psu: [
      { id: "em-pc-psu-450", name: "Cooler Master MWE 450 Bronze 80 Plus Power Supply", brand: "Cooler Master", watt: 450, price: 3299, mrp: 4299, stock: 20, rating: 4.5 },
      { id: "em-pc-psu-550", name: "Cooler Master MWE 550 Bronze 80 Plus Power Supply", brand: "Cooler Master", watt: 550, price: 4299, mrp: 5499, stock: 18, rating: 4.6 },
      { id: "em-pc-psu-650", name: "Corsair CX650 80 Plus Bronze Power Supply", brand: "Corsair", watt: 650, price: 5499, mrp: 6999, stock: 16, rating: 4.6 },
      { id: "em-pc-psu-750", name: "Deepcool PM750D 80 Plus Gold Power Supply", brand: "Deepcool", watt: 750, price: 6999, mrp: 8999, stock: 12, rating: 4.7 },
      { id: "em-pc-psu-850", name: "Corsair RM850e 80 Plus Gold Power Supply", brand: "Corsair", watt: 850, price: 11999, mrp: 14999, stock: 10, rating: 4.8 }
    ]
  };
  Object.keys(FALLBACK_COMPONENTS).forEach((slotKey) => {
    FALLBACK_COMPONENTS[slotKey].forEach((item) => {
      item.slot = slotKey;
      item.category = slotKey;
      item.source = "fallback";
      item.image = item.image || "";
      item.stock = Number(item.stock || 10);
      item.rating = Number(item.rating || 0);
    });
  });

  const GENERIC_EXCLUDE = /\b(laptop|notebook|netbook|refurbished|assembled\s+desktop|keyboard|battery|charger|adapter|adaptor|printer|cartridge|toner|mouse)\b/i;
  const SLOT_MATCHERS = {
    cpu: {
      include: /\b(processor|cpu|ryzen|core\s*i[3579]|core\s*ultra|athlon)\b/i,
      exclude: /\b(laptop|notebook|refurbished)\b/i,
      maxPrice: 200000
    },
    motherboard: {
      include: /\b(motherboard|m\/b|b660|b760|h610|h410|b450|b550|x570|a620|b650|x670)\b/i,
      exclude: GENERIC_EXCLUDE,
      maxPrice: 100000
    },
    ram: {
      include: /\b(ddr[345]|ram|memory|dimm|udimm)\b/i,
      exclude: /\b(laptop|notebook|refurbished|sdram)\b/i,
      maxPrice: 50000
    },
    storage: {
      include: /\b(ssd|nvme|solid\s+state|hard\s+drive|hdd)\b/i,
      exclude: /\b(laptop|notebook|refurbished|external|portable)\b/i,
      maxPrice: 100000
    },
    gpu: {
      include: /\b(graphics\s+card|gpu|geforce|gtx|rtx|radeon\s+rx)\b/i,
      exclude: GENERIC_EXCLUDE,
      maxPrice: 500000
    },
    cabinet: {
      include: /\b(cabinet|computer\s+case|pc\s+case|tower)\b/i,
      exclude: GENERIC_EXCLUDE,
      maxPrice: 100000
    },
    psu: {
      include: /\b(power\s+supply|smps|psu|80\s*plus)\b/i,
      exclude: GENERIC_EXCLUDE,
      maxPrice: 50000
    }
  };

  const ENGLISH_FALLBACK = {
    p98_builder_title: "Custom PC Builder",
    p98_builder_subtitle: "Pick compatible components and watch your build price update live.",
    p98_select_components: "Select Components",
    p98_build_summary: "Build Summary",
    p98_slot_cpu: "Processor (CPU)",
    p98_slot_motherboard: "Motherboard",
    p98_slot_ram: "Memory (RAM)",
    p98_slot_storage: "Storage (SSD/NVMe)",
    p98_slot_gpu: "Graphics Card (Optional)",
    p98_slot_cabinet: "Cabinet / Case",
    p98_slot_psu: "Power Supply (SMPS)",
    p98_select_placeholder: "Select a component",
    p98_no_gpu_option: "No dedicated graphics card (optional)",
    p98_not_selected: "Not selected",
    p98_total_mrp: "Total MRP",
    p98_bundle_price: "ElectroMart bundle price",
    p98_total_savings: "Total savings",
    p98_estimated_load: "Estimated power load",
    p98_add_build_cart: "Add Complete Build to Cart",
    p98_build_added: "Build added to cart",
    p98_save_build: "Save Build",
    p98_copy_share: "Copy Share Link",
    p98_share_copied: "Share link copied",
    p98_reset: "Reset Build",
    p98_build_saved: "Build saved on this device",
    p98_compat_title: "Compatibility & Power",
    p98_status_ok: "Compatible build",
    p98_status_warn: "Compatibility warning",
    p98_status_error: "Incompatible parts",
    p98_missing_parts: "Missing essential parts: {parts}",
    p98_essentials_complete: "All essential parts selected",
    p98_socket_mismatch: "CPU socket {cpuSocket} does not match motherboard socket {boardSocket}.",
    p98_socket_match: "CPU socket and motherboard match ({socket}).",
    p98_ram_mismatch: "Memory is {ramType} but the motherboard supports {boardType}.",
    p98_ram_warn_ddr3: "DDR3 memory is an older generation — confirm your motherboard supports DDR3.",
    p98_ram_match: "Memory type {ramType} matches the motherboard.",
    p98_psu_low: "Power supply {psu}W is below the estimated {load}W load.",
    p98_psu_headroom: "Power supply {psu}W is close to the estimated {load}W load — 100W+ headroom is recommended.",
    p98_psu_ok: "Power supply {psu}W safely covers the estimated {load}W load.",
    p98_case_mismatch: "Cabinet may not fit a {formFactor} motherboard.",
    p98_gpu_none: "No graphics card selected (optional).",
    p98_bundle_note: "Includes a {percent}% ElectroMart build bundle discount. Taxes shown at checkout.",
    p98_catalog_note: "Options are loaded from the ElectroMart catalog with recommended fallbacks.",
    p98_build_incomplete: "Select all required parts and resolve compatibility issues before adding the build to cart.",
    p98_fbt_title: "Frequently Bought Together",
    p98_fbt_subtitle: "Recommended accessories that pair well with this product.",
    p98_fbt_add_selected: "Add Selected Bundle to Cart",
    p98_fbt_selected_total: "Combined total",
    p98_fbt_total_savings: "Total savings",
    p98_fbt_select_one: "Select at least one item.",
    p98_fbt_added: "Added to Cart",
    p98_fbt_this_item: "This item",
    p98_fbt_accessory: "Accessory",
    p98_fbt_bundle_label: "Select bundle items",
    p98_share_ready: "Share link is ready in the address bar."
  };

  function toNumber(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : Number(fallback || 0);
  }

  function normalizePrice(value) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return Math.round(parsed);
  }

  function getCurrentLang() {
    try {
      const raw = localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en";
      const lang = String(raw || "en").toLowerCase();
      return SUPPORTED_LANGS.includes(lang) ? lang : "en";
    } catch (error) {
      return "en";
    }
  }

  function getDictionary(lang) {
    const selected = lang || getCurrentLang();
    const win = typeof window !== "undefined" ? window : {};
    const dictionaries = win.EM_TRANSLATIONS || win.TRANSLATIONS || {};
    return dictionaries[selected] || dictionaries.en || {};
  }

  function translate(key, params, lang) {
    const dictionary = getDictionary(lang);
    let template = dictionary[key];
    if (template === undefined || template === null || String(template).trim() === "") {
      template = ENGLISH_FALLBACK[key] || key;
    }
    return String(template).replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token) => (
      params && Object.prototype.hasOwnProperty.call(params, token) ? String(params[token]) : match
    ));
  }

  function formatMoney(value) {
    const amount = Math.max(0, Math.round(toNumber(value, 0)));
    try {
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 0
      }).format(amount);
    } catch (error) {
      return "\u20B9" + amount.toLocaleString("en-IN");
    }
  }

  function detectDdr(text) {
    const match = String(text || "").match(/\bDDR\s?([345])\b/i);
    return match ? "DDR" + match[1] : "";
  }

  function detectSocket(text, slotKey) {
    const raw = String(text || "");
    if (/\bLGA\s?1700\b/i.test(raw)) return "LGA1700";
    if (/\bLGA\s?1200\b/i.test(raw)) return "LGA1200";
    if (/\bLGA\s?115[01]\b/i.test(raw)) return "LGA1151";
    if (/\bAM5\b/i.test(raw)) return "AM5";
    if (/\bAM4\b/i.test(raw)) return "AM4";
    if (slotKey === "cpu" || slotKey === "motherboard") {
      if (/\b(?:b650|b850|x670|x870|a620|a820)[a-z0-9-]*\b/i.test(raw)) return "AM5";
      if (/\b(?:a320|a520|b350|b450|b550|x470|x570|a420)[a-z0-9-]*\b/i.test(raw)) return "AM4";
      if (/\b(?:h610|b660|h670|b760|h770|z690|z790)[a-z0-9-]*\b/i.test(raw)) return "LGA1700";
      if (/\b(?:h410|b460|h470|h510|b560|h570|z490|z590|w480)[a-z0-9-]*\b/i.test(raw)) return "LGA1200";
      if (/\bryzen\b/i.test(raw)) {
        if (/\b(?:[579]\d{3})x3d?\b/i.test(raw) || /\b(?:7|8|9)\d{3}\b/.test(raw)) return "AM5";
        return "AM4";
      }
      if (/\b(?:1[234]\d{2,3}|core\s*(?:i[3579]|ultra)?\s*-?\s*1[234])\b/i.test(raw)) return "LGA1700";
      if (/\b(?:10\d{2,3}|11\d{2,3})\b/.test(raw)) return "LGA1200";
    }
    return "";
  }

  function memoryForSocket(socket) {
    if (socket === "AM5") return "DDR5";
    if (socket === "AM4" || socket === "LGA1200" || socket === "LGA1151") return "DDR4";
    return "DDR4";
  }

  function detectFormFactor(text) {
    const raw = String(text || "");
    if (/\b(?:micro[\s-]?atx|matx|m-atx)\b/i.test(raw)) return "mATX";
    if (/\b(?:mini[\s-]?itx|itx)\b/i.test(raw)) return "ITX";
    if (/\b(?:[a-z]\d{3,4}[a-z-]*m)\b/i.test(raw)) return "mATX";
    if (/\b(?:atx|mid\s*tower|full\s*tower)\b/i.test(raw)) return "ATX";
    return "";
  }

  function detectWattage(text, fallback) {
    const raw = String(text || "");
    const direct = raw.match(/\b(\d{3,4})\s*W\b/i);
    if (direct) return Math.max(0, toNumber(direct[1], fallback));
    const mwe = raw.match(/\b(?:MWE|CX|CV|VS|RM|PM|GS|SP|SMPS)[\s-]?(\d{3,4})\b/i);
    if (mwe) return Math.max(0, toNumber(mwe[1], fallback));
    return fallback;
  }

  function detectGpuPower(text) {
    const raw = String(text || "");
    const explicit = raw.match(/\b(\d{2,3})\s*W\b/i);
    if (explicit) return Math.max(0, toNumber(explicit[1], 150));
    if (/\b(gtx\s*1050|gtx\s*1650)\b/i.test(raw)) return 75;
    if (/\b(rtx\s*4060|rtx\s*3060\s*8)\b/i.test(raw)) return 115;
    if (/\b(rtx\s*3060|rtx\s*2070|rx\s*6600)\b/i.test(raw)) return 170;
    if (/\b(rtx\s*4070|rx\s*7800|rx\s*7600)\b/i.test(raw)) return 165;
    if (/\b(rtx\s*4080|rtx\s*4090|rx\s*7900)\b/i.test(raw)) return 320;
    return 150;
  }

  function normalizeMemoryCapacity(text) {
    const match = String(text || "").match(/\b(\d+)\s*GB\b/i);
    return match ? toNumber(match[1], 0) : 0;
  }

  function matchesSlotProduct(rawProduct, slotKey) {
    const matcher = SLOT_MATCHERS[slotKey];
    if (!matcher || !rawProduct) return false;
    const name = String(rawProduct.name || rawProduct.title || "");
    if (!name) return false;
    const category = String(rawProduct.category || "");
    const keywords = Array.isArray(rawProduct.keywords) ? rawProduct.keywords.join(" ") : String(rawProduct.keywords || "");
    const haystack = [name, category, keywords].join(" ");
    if (matcher.exclude && matcher.exclude.test(haystack)) return false;
    return matcher.include.test(haystack);
  }

  function normalizeApiProduct(rawProduct, slotKey) {
    if (!rawProduct) return null;
    const name = String(rawProduct.name || rawProduct.title || "").trim();
    if (!name) return null;
    const price = normalizePrice(rawProduct.price);
    if (price <= 0) return null;
    const matcher = SLOT_MATCHERS[slotKey] || {};
    if (matcher.maxPrice && price > matcher.maxPrice) return null;
    const listRaw = normalizePrice(rawProduct.listPrice !== undefined ? rawProduct.listPrice : (rawProduct.mrp !== undefined ? rawProduct.mrp : price));
    const mrp = Math.max(listRaw, price);
    const image = typeof rawProduct.image === "string"
      ? rawProduct.image
      : (Array.isArray(rawProduct.images) && rawProduct.images.length ? String(rawProduct.images[0] || "") : "");
    const stockRaw = rawProduct.stock !== undefined ? rawProduct.stock : (rawProduct.inStock !== undefined ? rawProduct.inStock : 10);
    const item = {
      id: String(rawProduct.id !== undefined && rawProduct.id !== null ? rawProduct.id : `${slotKey}-${name}`),
      name,
      brand: String(rawProduct.brand || "ElectroMart"),
      category: slotKey,
      slot: slotKey,
      price,
      mrp,
      image,
      stock: Math.max(0, toNumber(stockRaw, 10)),
      rating: toNumber(rawProduct.rating, 0),
      source: "catalog"
    };

    if (slotKey === "cpu") {
      item.socket = detectSocket(name, "cpu") || "LGA1700";
      item.tdp = toNumber(rawProduct.tdp, detectWattage(name, 65)) || 65;
      item.ddr = detectDdr(name) || memoryForSocket(item.socket);
    } else if (slotKey === "motherboard") {
      item.socket = detectSocket(name, "motherboard") || "LGA1700";
      item.formFactor = detectFormFactor(name) || "ATX";
      item.ramType = detectDdr(name) || memoryForSocket(item.socket);
      item.supportedFormFactors = item.formFactor === "mATX" ? ["mATX", "ITX"] : (item.formFactor === "ITX" ? ["ITX"] : ["ATX", "mATX", "ITX"]);
    } else if (slotKey === "ram") {
      item.ddr = detectDdr(name) || "DDR4";
      item.capacity = normalizeMemoryCapacity(name);
    } else if (slotKey === "gpu") {
      item.power = toNumber(rawProduct.power, detectGpuPower(name)) || 150;
    } else if (slotKey === "cabinet") {
      const inferred = detectFormFactor(name);
      item.supportedFormFactors = inferred === "mATX" ? ["mATX", "ITX"] : (inferred === "ITX" ? ["ITX"] : ["ATX", "mATX", "ITX"]);
    } else if (slotKey === "psu") {
      item.watt = toNumber(rawProduct.watt, detectWattage(name, 550)) || 550;
    }
    return item;
  }

  function getProductsFromApiPayload(payload) {
    if (Array.isArray(payload)) return payload;
    if (payload && Array.isArray(payload.products)) return payload.products;
    if (payload && Array.isArray(payload.data)) return payload.data;
    if (payload && Array.isArray(payload.items)) return payload.items;
    return [];
  }

  function buildCatalog(apiProducts) {
    const list = Array.isArray(apiProducts) ? apiProducts : [];
    const catalog = {};
    SLOT_DEFS.forEach((slot) => {
      const apiItems = [];
      const seen = new Set();
      for (const raw of list) {
        if (!matchesSlotProduct(raw, slot.key)) continue;
        const normalized = normalizeApiProduct(raw, slot.key);
        if (!normalized || seen.has(normalized.id)) continue;
        seen.add(normalized.id);
        apiItems.push(normalized);
        if (apiItems.length >= 12) break;
      }
      apiItems.sort((a, b) => {
        if (Number(b.stock > 0) !== Number(a.stock > 0)) return Number(b.stock > 0) - Number(a.stock > 0);
        if (Number(b.rating || 0) !== Number(a.rating || 0)) return Number(b.rating || 0) - Number(a.rating || 0);
        return Number(a.price || 0) - Number(b.price || 0);
      });
      const merged = [];
      const mergedIds = new Set();
      [...apiItems, ...(FALLBACK_COMPONENTS[slot.key] || [])].forEach((item) => {
        const id = String(item.id);
        if (mergedIds.has(id)) return;
        mergedIds.add(id);
        merged.push(item);
      });
      catalog[slot.key] = merged;
    });
    return catalog;
  }

  function findItem(catalog, slotKey, itemId) {
    const items = (catalog && catalog[slotKey]) || [];
    return items.find((item) => String(item.id) === String(itemId)) || null;
  }

  function resolveSelections(catalog, selections) {
    const parts = {};
    SLOT_DEFS.forEach((slot) => {
      const id = selections && selections[slot.key] ? selections[slot.key] : "";
      parts[slot.key] = id ? findItem(catalog, slot.key, id) : null;
    });
    return parts;
  }

  function evaluateBuild(parts) {
    const safeParts = parts || {};
    const missing = REQUIRED_SLOTS.filter((key) => !safeParts[key]);
    const badges = [];
    let hasError = false;
    let hasWarning = false;

    if (missing.length) {
      hasError = true;
      badges.push({
        id: "missing",
        level: "error",
        code: "p98_missing_parts",
        params: { parts: missing.map((key) => translate((SLOT_DEFS.find((slot) => slot.key === key) || {}).labelKey || key)) }
      });
    } else {
      badges.push({ id: "missing", level: "ok", code: "p98_essentials_complete", params: {} });
    }

    if (safeParts.cpu && safeParts.motherboard) {
      if (safeParts.cpu.socket && safeParts.motherboard.socket && safeParts.cpu.socket !== safeParts.motherboard.socket) {
        hasError = true;
        badges.push({
          id: "socket",
          level: "error",
          code: "p98_socket_mismatch",
          params: { cpuSocket: safeParts.cpu.socket, boardSocket: safeParts.motherboard.socket }
        });
      } else {
        badges.push({
          id: "socket",
          level: "ok",
          code: "p98_socket_match",
          params: { socket: safeParts.cpu.socket || safeParts.motherboard.socket || "" }
        });
      }
    }

    if (safeParts.ram && safeParts.motherboard) {
      const ramType = safeParts.ram.ddr || "DDR4";
      const boardType = safeParts.motherboard.ramType || "DDR4";
      if (ramType !== boardType) {
        hasError = true;
        badges.push({
          id: "ram",
          level: "error",
          code: "p98_ram_mismatch",
          params: { ramType: ramType, boardType: boardType }
        });
      } else if (ramType === "DDR3") {
        hasWarning = true;
        badges.push({ id: "ram", level: "warn", code: "p98_ram_warn_ddr3", params: { ramType: ramType } });
      } else {
        badges.push({ id: "ram", level: "ok", code: "p98_ram_match", params: { ramType: ramType } });
      }
    }

    if (safeParts.motherboard && safeParts.cabinet) {
      const supported = Array.isArray(safeParts.cabinet.supportedFormFactors) ? safeParts.cabinet.supportedFormFactors : ["ATX", "mATX", "ITX"];
      const boardForm = safeParts.motherboard.formFactor || "ATX";
      if (!supported.includes(boardForm)) {
        hasWarning = true;
        badges.push({ id: "cabinet", level: "warn", code: "p98_case_mismatch", params: { formFactor: boardForm } });
      }
    }

    let estimatedWattage = 0;
    if (safeParts.cpu || safeParts.gpu) {
      const cpuPower = safeParts.cpu ? toNumber(safeParts.cpu.tdp, 65) : 0;
      const gpuPower = safeParts.gpu ? toNumber(safeParts.gpu.power, 0) : 0;
      estimatedWattage = 90 + cpuPower + gpuPower;
    }
    if (safeParts.psu && estimatedWattage > 0) {
      const psuWatt = toNumber(safeParts.psu.watt, 0);
      if (psuWatt < estimatedWattage) {
        hasError = true;
        badges.push({ id: "psu", level: "error", code: "p98_psu_low", params: { psu: psuWatt, load: estimatedWattage } });
      } else if (psuWatt < estimatedWattage + 100) {
        hasWarning = true;
        badges.push({ id: "psu", level: "warn", code: "p98_psu_headroom", params: { psu: psuWatt, load: estimatedWattage } });
      } else {
        badges.push({ id: "psu", level: "ok", code: "p98_psu_ok", params: { psu: psuWatt, load: estimatedWattage } });
      }
    }
    if (!safeParts.gpu) {
      badges.push({ id: "gpu", level: "ok", code: "p98_gpu_none", params: {} });
    }

    const status = hasError ? "error" : (hasWarning ? "warn" : "ok");
    return {
      badges: badges,
      missing: missing,
      estimatedWattage: estimatedWattage,
      status: status,
      ok: status !== "error" && missing.length === 0
    };
  }

  function calculateBundleTotals(parts) {
    const safeParts = parts || {};
    const selected = SLOT_DEFS.map((slot) => safeParts[slot.key]).filter(Boolean);
    const totalMrp = selected.reduce((sum, item) => {
      const price = Math.max(0, toNumber(item.price, 0));
      const mrp = Math.max(price, toNumber(item.mrp !== undefined ? item.mrp : item.listPrice, price));
      return sum + mrp;
    }, 0);
    const componentTotal = selected.reduce((sum, item) => sum + Math.max(0, toNumber(item.price, 0)), 0);
    const bundlePrice = Math.round(componentTotal * (100 - BUNDLE_DISCOUNT_PERCENT) / 100);
    const totalSavings = Math.max(0, totalMrp - bundlePrice);
    const savingsPercent = totalMrp > 0 ? Math.round((totalSavings / totalMrp) * 100) : 0;
    return {
      totalMrp: totalMrp,
      componentTotal: componentTotal,
      bundlePrice: bundlePrice,
      totalSavings: totalSavings,
      savingsPercent: savingsPercent,
      itemCount: selected.length
    };
  }

  function getEmptySelections() {
    const selections = {};
    SLOT_DEFS.forEach((slot) => { selections[slot.key] = ""; });
    return selections;
  }

  function sanitizeSelections(catalog, rawSelections) {
    const selections = getEmptySelections();
    if (!rawSelections || typeof rawSelections !== "object") return selections;
    SLOT_DEFS.forEach((slot) => {
      const rawId = rawSelections[slot.key];
      if (rawId === undefined || rawId === null || rawId === "") return;
      const item = findItem(catalog, slot.key, rawId);
      if (item) selections[slot.key] = String(item.id);
    });
    return selections;
  }

  function encodeSelections(selections) {
    const params = new URLSearchParams();
    SLOT_DEFS.forEach((slot) => {
      const value = selections && selections[slot.key] ? String(selections[slot.key]) : "";
      if (value) params.set(slot.key, value);
    });
    return params.toString();
  }

  function decodeSelections(search) {
    const result = getEmptySelections();
    let query = String(search || "");
    if (query.charAt(0) === "?") query = query.slice(1);
    if (!query) return result;
    try {
      const params = new URLSearchParams(query);
      SLOT_DEFS.forEach((slot) => {
        const value = params.get(slot.key);
        if (value) result[slot.key] = value;
      });
    } catch (error) {
      return result;
    }
    return result;
  }

  function buildShareUrl(selections, baseLocation) {
    const loc = baseLocation || (typeof window !== "undefined" ? window.location : null) || {};
    const origin = loc.origin || "https://electromart.in";
    const pathname = loc.pathname || "/pc-builder.html";
    const query = encodeSelections(selections);
    return origin + pathname + (query ? "?" + query : "");
  }

  function loadSavedState(storage) {
    const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);
    if (!store) return getEmptySelections();
    try {
      const raw = store.getItem(BUILDER_STORAGE_KEY);
      if (!raw) return getEmptySelections();
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        return Object.assign(getEmptySelections(), parsed.selections && typeof parsed.selections === "object" ? parsed.selections : parsed);
      }
    } catch (error) {
      return getEmptySelections();
    }
    return getEmptySelections();
  }

  function saveState(storage, selections) {
    const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);
    if (!store) return false;
    try {
      store.setItem(BUILDER_STORAGE_KEY, JSON.stringify({ selections: selections, updatedAt: new Date().toISOString() }));
      return true;
    } catch (error) {
      return false;
    }
  }

  function addBuildToCart(parts, storage) {
    const safeParts = parts || {};
    const selected = SLOT_DEFS.map((slot) => safeParts[slot.key]).filter(Boolean);
    if (!selected.length) return { ok: false, added: [] };
    const evaluation = evaluateBuild(safeParts);
    if (!evaluation.ok) return { ok: false, added: [], evaluation: evaluation };
    const store = storage || (typeof localStorage !== "undefined" ? localStorage : null);
    if (!store) return { ok: false, added: [] };
    let cart = {};
    let catalog = {};
    try {
      const cartRaw = store.getItem(CART_STORAGE_KEY);
      const parsedCart = cartRaw ? JSON.parse(cartRaw) : {};
      if (parsedCart && typeof parsedCart === "object" && !Array.isArray(parsedCart)) cart = parsedCart;
      const catRaw = store.getItem(CATALOG_STORAGE_KEY);
      const parsedCat = catRaw ? JSON.parse(catRaw) : {};
      if (parsedCat && typeof parsedCat === "object" && !Array.isArray(parsedCat)) catalog = parsedCat;
    } catch (error) {
      cart = {};
      catalog = {};
    }
    const added = [];
    selected.forEach((item) => {
      const id = String(item.id);
      const price = Math.max(0, toNumber(item.price, 0));
      const mrp = Math.max(price, toNumber(item.mrp !== undefined ? item.mrp : item.listPrice, price));
      cart[id] = (Number(cart[id]) || 0) + 1;
      catalog[id] = {
        id: id,
        name: item.name,
        brand: item.brand || "ElectroMart",
        category: item.category || item.slot || "pc-component",
        price: price,
        listPrice: mrp,
        image: item.image || "product-placeholder.svg",
        images: item.image ? [item.image] : [],
        stock: Number(item.stock || 10),
        rating: Number(item.rating || 0),
        description: item.name,
        keywords: ["custom pc builder", item.slot || "component"],
        videos: [],
        media: []
      };
      added.push(id);
    });
    try {
      store.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      store.setItem(CATALOG_STORAGE_KEY, JSON.stringify(catalog));
    } catch (error) {
      return { ok: false, added: [] };
    }
    const totalCount = Object.values(cart).reduce((sum, qty) => sum + (Number(qty) || 0), 0);
    if (typeof document !== "undefined") {
      const countEl = document.getElementById("cartCount");
      if (countEl) countEl.textContent = String(totalCount);
      const checkoutCountEl = document.getElementById("checkoutHeaderItemCount");
      if (checkoutCountEl) checkoutCountEl.textContent = String(totalCount);
    }
    if (typeof window !== "undefined" && typeof window.syncCartCount === "function") {
      try { window.syncCartCount(); } catch (error) { /* ignore */ }
    }
    return { ok: true, added: added, cart: cart };
  }

  function getApiBaseUrl() {
    try {
      const loc = window.location || {};
      if (loc.protocol === "file:" || loc.hostname === "localhost" || loc.hostname === "127.0.0.1") {
        return "http://localhost:4000/api";
      }
      return loc.origin + "/api";
    } catch (error) {
      return "/api";
    }
  }

  async function fetchCatalogProducts() {
    if (typeof fetch !== "function") return [];
    try {
      const response = await fetch(getApiBaseUrl() + "/products", { headers: { Accept: "application/json" } });
      if (!response || !response.ok) return [];
      const payload = await response.json();
      return getProductsFromApiPayload(payload);
    } catch (error) {
      return [];
    }
  }

  const state = {
    catalog: buildCatalog([]),
    selections: getEmptySelections(),
    pendingSelections: null,
    parts: {},
    initialized: false,
    statusMessage: ""
  };

  function getSelectElement(slotDef) {
    if (typeof document === "undefined" || typeof document.getElementById !== "function") return null;
    return document.getElementById(slotDef.selectId) || document.getElementById(slotDef.key + "Select");
  }

  function setText(id, value) {
    if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  }

  function renderStaticTranslations() {
    if (typeof document === "undefined") return;
    if (typeof document.querySelectorAll === "function") {
      const elements = document.querySelectorAll("[data-i18n]");
      const list = elements ? Array.from(elements) : [];
      list.forEach((element) => {
        const key = element.getAttribute("data-i18n");
        if (key) element.textContent = translate(key);
      });
    }
    setText("pcCatalogNote", translate("p98_catalog_note"));
  }

  function renderSelectOptions() {
    SLOT_DEFS.forEach((slot) => {
      const select = getSelectElement(slot);
      if (!select) return;
      const items = state.catalog[slot.key] || [];
      const placeholderLabel = slot.key === "gpu" ? translate("p98_no_gpu_option") : translate("p98_select_placeholder");
      const selectedId = state.selections[slot.key] || "";
      const options = [
        '<option value="">' + escapeHtml(placeholderLabel) + "</option>"
      ].concat(items.map((item) => {
        const selectedAttr = String(item.id) === String(selectedId) ? " selected" : "";
        const priceLabel = formatMoney(item.price);
        const mrpLabel = Number(item.mrp || 0) > Number(item.price || 0) ? " (MRP " + formatMoney(item.mrp) + ")" : "";
        const stockLabel = Number(item.stock || 0) <= 0 ? " - Out of stock" : "";
        return '<option value="' + escapeHtml(String(item.id)) + '"' + selectedAttr + ">" + escapeHtml(item.name + " - " + priceLabel + mrpLabel + stockLabel) + "</option>";
      }));
      select.innerHTML = options.join("");
      if (selectedId && items.some((item) => String(item.id) === String(selectedId))) {
        select.value = selectedId;
      } else {
        select.value = "";
      }
    });
  }

  function escapeHtml(value) {
    return String(value === undefined || value === null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function getSlotLabel(slotKey) {
    const def = SLOT_DEFS.find((slot) => slot.key === slotKey);
    return translate(def ? def.labelKey : slotKey);
  }

  function renderBadgeText(badge) {
    if (badge.code === "p98_missing_parts") {
      const params = Object.assign({}, badge.params || {});
      const parts = Array.isArray(params.parts) ? params.parts : [];
      params.parts = parts.map((part) => {
        const def = SLOT_DEFS.find((slot) => slot.key === part || slot.labelKey === part);
        if (def) return getSlotLabel(def.key);
        const translated = translate(part);
        return translated === part && Object.prototype.hasOwnProperty.call(ENGLISH_FALLBACK, part) ? translate(part) : part;
      }).join(", ");
      return translate(badge.code, params);
    }
    return translate(badge.code, badge.params || {});
  }

  function renderSummary() {
    const evaluation = evaluateBuild(state.parts);
    const totals = calculateBundleTotals(state.parts);
    const summaryList = typeof document !== "undefined" && typeof document.getElementById === "function"
      ? document.getElementById("summaryList")
      : null;
    if (summaryList) {
      summaryList.innerHTML = SLOT_DEFS.map((slot) => {
        const item = state.parts[slot.key];
        const label = getSlotLabel(slot.key);
        const value = item ? escapeHtml(item.name) + " <strong>" + escapeHtml(formatMoney(item.price)) + "</strong>" : escapeHtml(translate("p98_not_selected"));
        return '<li data-summary-slot="' + escapeHtml(slot.key) + '"><span>' + escapeHtml(label) + "</span> <em>" + value + "</em></li>";
      }).join("");
    }

    setText("totalPrice", formatMoney(totals.bundlePrice));
    setText("pcTotalMrp", formatMoney(totals.totalMrp));
    setText("pcBundlePrice", formatMoney(totals.bundlePrice));
    setText("pcTotalSavings", formatMoney(totals.totalSavings));
    setText("pcEstimatedLoad", evaluation.estimatedWattage > 0 ? evaluation.estimatedWattage + "W" : "0W");
    setText("pcBundleNote", translate("p98_bundle_note", { percent: BUNDLE_DISCOUNT_PERCENT }));
    setText("buildTier", totals.itemCount ? translate(evaluation.status === "error" ? "p98_status_error" : (evaluation.status === "warn" ? "p98_status_warn" : "p98_status_ok")) : translate("p98_build_summary"));

    const badgesEl = typeof document !== "undefined" && typeof document.getElementById === "function"
      ? (document.getElementById("compatibilityBox") || document.getElementById("pcCompatibilityBox"))
      : null;
    if (badgesEl) {
      badgesEl.className = "compatibility pc-badges pc-badges--" + evaluation.status;
      badgesEl.innerHTML = '<h3 class="pc-badges__title">' + escapeHtml(translate("p98_compat_title")) + "</h3>" +
        '<ul class="pc-badges__list">' + evaluation.badges.map((badge) => {
          const icon = badge.level === "ok" ? "\u2713" : (badge.level === "warn" ? "!" : "\u2715");
          return '<li class="pc-badge pc-badge--' + escapeHtml(badge.level) + '" data-badge="' + escapeHtml(badge.id) + '" data-level="' + escapeHtml(badge.level) + '"><span aria-hidden="true">' + icon + "</span> " + escapeHtml(renderBadgeText(badge)) + "</li>";
        }).join("") + "</ul>";
    }

    const statusPill = typeof document !== "undefined" && typeof document.getElementById === "function"
      ? document.getElementById("pcStatusPill")
      : null;
    if (statusPill) {
      statusPill.className = "pc-status-pill pc-status-pill--" + evaluation.status;
      statusPill.textContent = translate(evaluation.status === "error" ? "p98_status_error" : (evaluation.status === "warn" ? "p98_status_warn" : "p98_status_ok"));
    }

    const addBtn = typeof document !== "undefined" && typeof document.getElementById === "function"
      ? document.getElementById("addBuildBtn") || document.getElementById("pcAddBuildBtn")
      : null;
    if (addBtn) {
      addBtn.disabled = !evaluation.ok;
      addBtn.setAttribute("aria-disabled", evaluation.ok ? "false" : "true");
      addBtn.title = evaluation.ok ? "" : translate("p98_build_incomplete");
    }
    if (state.statusMessage) setText("pcBuildStatus", state.statusMessage);
    return { evaluation: evaluation, totals: totals };
  }

  function updatePartsFromSelections() {
    state.parts = resolveSelections(state.catalog, state.selections);
    return state.parts;
  }

  function persistState() {
    saveState(typeof localStorage !== "undefined" ? localStorage : null, state.selections);
  }

  function refresh(options) {
    renderSelectOptions();
    updatePartsFromSelections();
    if (!options || options.persist !== false) persistState();
    renderStaticTranslations();
    return renderSummary();
  }

  function handleSelectionChange(slotKey) {
    const def = SLOT_DEFS.find((slot) => slot.key === slotKey);
    if (!def) return;
    const select = getSelectElement(def);
    if (!select) return;
    state.selections[slotKey] = String(select.value || "");
    state.pendingSelections = Object.assign({}, state.selections);
    state.statusMessage = "";
    refresh();
  }

  function applyCatalog(apiProducts) {
    state.catalog = buildCatalog(apiProducts);
    const desired = state.pendingSelections || state.selections;
    state.selections = sanitizeSelections(state.catalog, desired);
    state.pendingSelections = null;
    return refresh();
  }

  function handleSaveClick() {
    const saved = saveState(typeof localStorage !== "undefined" ? localStorage : null, state.selections);
    state.statusMessage = translate(saved ? "p98_build_saved" : "p98_status_error");
    setText("pcBuildStatus", state.statusMessage);
  }

  async function handleShareClick() {
    const shareUrl = buildShareUrl(state.selections);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(shareUrl);
        state.statusMessage = translate("p98_share_copied");
      } else {
        state.statusMessage = translate("p98_share_ready");
      }
    } catch (error) {
      state.statusMessage = translate("p98_share_ready");
    }
    try {
      if (typeof window !== "undefined" && window.history && typeof window.history.replaceState === "function") {
        const query = encodeSelections(state.selections);
        window.history.replaceState({}, "", (window.location && window.location.pathname ? window.location.pathname : "pc-builder.html") + (query ? "?" + query : ""));
      }
    } catch (error) { /* ignore */ }
    setText("pcBuildStatus", state.statusMessage);
  }

  function handleAddBuildClick() {
    updatePartsFromSelections();
    const result = addBuildToCart(state.parts, typeof localStorage !== "undefined" ? localStorage : null);
    if (result.ok) {
      state.statusMessage = translate("p98_build_added");
    } else {
      state.statusMessage = translate("p98_build_incomplete");
    }
    setText("pcBuildStatus", state.statusMessage);
    const btn = typeof document !== "undefined" && typeof document.getElementById === "function"
      ? (document.getElementById("addBuildBtn") || document.getElementById("pcAddBuildBtn"))
      : null;
    if (btn && result.ok) {
      const original = translate("p98_add_build_cart");
      btn.textContent = translate("p98_build_added");
      if (typeof setTimeout === "function") {
        setTimeout(() => { btn.textContent = original; }, 2000);
      }
    }
  }

  function handleResetClick() {
    state.selections = getEmptySelections();
    state.pendingSelections = null;
    state.statusMessage = "";
    refresh();
    try {
      if (typeof window !== "undefined" && window.history && typeof window.history.replaceState === "function") {
        window.history.replaceState({}, "", window.location && window.location.pathname ? window.location.pathname : "pc-builder.html");
      }
    } catch (error) { /* ignore */ }
  }

  function bindEvents() {
    SLOT_DEFS.forEach((slot) => {
      const select = getSelectElement(slot);
      if (select && typeof select.addEventListener === "function") {
        select.addEventListener("change", () => handleSelectionChange(slot.key));
      }
    });
    const bindClick = (ids, handler) => {
      if (typeof document === "undefined" || typeof document.getElementById !== "function") return;
      ids.forEach((id) => {
        const element = document.getElementById(id);
        if (element && typeof element.addEventListener === "function") element.addEventListener("click", handler);
      });
    };
    bindClick(["addBuildBtn", "pcAddBuildBtn"], handleAddBuildClick);
    bindClick(["saveBuildBtn", "pcSaveBuildBtn"], handleSaveClick);
    bindClick(["copyBuildBtn", "pcShareBtn"], handleShareClick);
    bindClick(["resetBuildBtn", "pcResetBuildBtn"], handleResetClick);
  }

  function init() {
    if (state.initialized) return state;
    state.initialized = true;
    const storage = typeof localStorage !== "undefined" ? localStorage : null;
    const urlSelections = decodeSelections(typeof window !== "undefined" && window.location ? window.location.search : "");
    const hasUrlSelections = Object.keys(urlSelections).some((key) => Boolean(urlSelections[key]));
    const savedSelections = loadSavedState(storage);
    const savedOrUrlSelections = hasUrlSelections ? urlSelections : savedSelections;
    state.pendingSelections = Object.assign(getEmptySelections(), savedOrUrlSelections);
    state.selections = sanitizeSelections(state.catalog, savedOrUrlSelections);
    bindEvents();
    refresh({ persist: false });

    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      window.addEventListener("languageChanged", () => { refresh(); });
      window.addEventListener("storage", (event) => {
        if (!event || !event.key) return;
        if (event.key === "electromart_lang_v1" || event.key === "electromart_lang") {
          refresh();
        }
      });
    }

    fetchCatalogProducts().then((products) => {
      applyCatalog(products);
    });

    if (typeof document !== "undefined" && document.readyState === "loading" && typeof document.addEventListener === "function") {
      // DOM already parsed when this script runs at the end of <body>; nothing else needed.
    }
    return state;
  }

  const api = {
    version: "1.0.0",
    SUPPORTED_LANGS: SUPPORTED_LANGS,
    SLOT_DEFS: SLOT_DEFS,
    REQUIRED_SLOTS: REQUIRED_SLOTS,
    FALLBACK_COMPONENTS: FALLBACK_COMPONENTS,
    BUNDLE_DISCOUNT_PERCENT: BUNDLE_DISCOUNT_PERCENT,
    BUILDER_STORAGE_KEY: BUILDER_STORAGE_KEY,
    CART_STORAGE_KEY: CART_STORAGE_KEY,
    CATALOG_STORAGE_KEY: CATALOG_STORAGE_KEY,
    matchesSlotProduct: matchesSlotProduct,
    normalizeApiProduct: normalizeApiProduct,
    getProductsFromApiPayload: getProductsFromApiPayload,
    buildCatalog: buildCatalog,
    resolveSelections: resolveSelections,
    evaluateBuild: evaluateBuild,
    calculateBundleTotals: calculateBundleTotals,
    getEmptySelections: getEmptySelections,
    sanitizeSelections: sanitizeSelections,
    encodeSelections: encodeSelections,
    decodeSelections: decodeSelections,
    buildShareUrl: buildShareUrl,
    loadSavedState: loadSavedState,
    saveState: saveState,
    addBuildToCart: addBuildToCart,
    translate: translate,
    formatMoney: formatMoney,
    init: init,
    getState: () => state,
    _applyCatalog: applyCatalog,
    _handleSelectionChange: handleSelectionChange,
    _renderSummary: renderSummary
  };

  if (typeof window !== "undefined") {
    window.ElectroMartPcBuilder = api;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})();
