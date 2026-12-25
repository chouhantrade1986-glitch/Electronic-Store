/**
 * ElectroMart Business (B2B Bulk Purchase & GSTIN Portal) - Core Controller
 * Handles 15-digit GSTIN Validation, Bulk Quantity Discount Tiers, RFQ Submissions & Cart Sync
 * Strictly ElectroMart Business Branding (100% Brand Safe)
 */

(function () {
  "use strict";

  // Statutory Indian GST State Code Mapping (01 to 38)
  const GST_STATE_MAP = {
    "01": "Jammu & Kashmir",
    "02": "Himachal Pradesh",
    "03": "Punjab",
    "04": "Chandigarh",
    "05": "Uttarakhand",
    "06": "Haryana",
    "07": "Delhi",
    "08": "Rajasthan",
    "09": "Uttar Pradesh",
    "10": "Bihar",
    "11": "Sikkim",
    "12": "Arunachal Pradesh",
    "13": "Nagaland",
    "14": "Manipur",
    "15": "Mizoram",
    "16": "Tripura",
    "17": "Meghalaya",
    "18": "Assam",
    "19": "West Bengal",
    "20": "Jharkhand",
    "21": "Odisha",
    "22": "Chhattisgarh",
    "23": "Madhya Pradesh",
    "24": "Gujarat",
    "26": "Dadra & Nagar Haveli and Daman & Diu",
    "27": "Maharashtra",
    "29": "Karnataka",
    "30": "Goa",
    "31": "Lakshadweep",
    "32": "Kerala",
    "33": "Tamil Nadu",
    "34": "Puducherry",
    "35": "Andaman & Nicobar Islands",
    "36": "Telangana",
    "37": "Andhra Pradesh",
    "38": "Ladakh"
  };

  // Statutory 15-character Indian GSTIN Regex
  const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

  const LOCAL_RFQ_KEY = "electromart_rfq_requests_v1";
  const LOCAL_ITC_KEY = "electromart_itc_portal_v1";
  const BUSINESS_PROFILE_KEY = "electromart_business_profile_v1";
  const RFQ_FINAL_STATUSES = new Set(["accepted", "rejected", "cancelled", "expired"]);
  const RFQ_ACTIONABLE_STATUSES = new Set(["quoted", "negotiating"]);

  const rfqState = { items: [], loaded: false, offline: false };
  const itcState = {
    profiles: [],
    activeGstin: "",
    summary: null,
    ledger: [],
    claims: [],
    offline: false,
    selectedOrderIds: new Set()
  };

  function translate(key, fallback) {
    try {
      const lang = String(
        localStorage.getItem("electromart_lang_v1") ||
        localStorage.getItem("electromart_lang") ||
        "en"
      ).toLowerCase();
      const dictionaries = [window.EM_TRANSLATIONS, window.TRANSLATIONS];
      for (const set of dictionaries) {
        if (set && set[lang] && typeof set[lang][key] === "string" && set[lang][key]) {
          return set[lang][key];
        }
        if (set && set.en && typeof set.en[key] === "string" && set.en[key]) {
          return set.en[key];
        }
      }
    } catch (error) {
      // Ignore translation lookup failures and use the fallback.
    }
    return fallback || key;
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatCurrency(value) {
    const amount = Number(value) || 0;
    if (typeof window !== "undefined" && window.EMCurrency && typeof window.EMCurrency.format === "function") {
      return window.EMCurrency.format(amount, { maximumFractionDigits: 0 });
    }
    try {
      return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        maximumFractionDigits: 0
      }).format(amount);
    } catch (error) {
      return "₹" + Math.round(amount).toLocaleString("en-IN");
    }
  }

  function formatDate(value) {
    if (!value) return "";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return String(value);
    try {
      return parsed.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
    } catch (error) {
      return parsed.toISOString().slice(0, 10);
    }
  }

  function getB2bApiBaseUrl() {
    const configured = String(
      (window.__ELECTROMART_CONFIG__ && window.__ELECTROMART_CONFIG__.apiBaseUrl) || "/api"
    ).trim().replace(/\/+$/, "");
    return configured || "/api";
  }

  function readAuthToken() {
    try {
      if (window.ElectroMartAuth && typeof window.ElectroMartAuth.getToken === "function") {
        const token = String(window.ElectroMartAuth.getToken() || "").trim();
        if (token && token !== "demo_admin_jwt_token") return token;
      }
    } catch (error) {
      // Fall through to the raw session payload.
    }
    try {
      const raw = localStorage.getItem("electromart_auth_v1");
      if (raw) {
        const session = JSON.parse(raw);
        const token = String(
          (session && (session.token || session.accessToken || (session.credentials && session.credentials.token))) || ""
        ).trim();
        if (token && token !== "demo_admin_jwt_token" && !token.startsWith("em_token_")) {
          return token;
        }
      }
    } catch (error) {
      // Ignore malformed local session storage.
    }
    return "";
  }

  async function apiRequest(path, options) {
    const token = readAuthToken();
    const opts = options || {};
    const headers = {
      Accept: "application/json",
      ...(opts.body !== undefined ? { "Content-Type": "application/json" } : {})
    };
    if (token) headers.Authorization = "Bearer " + token;
    const response = await window.fetch(getB2bApiBaseUrl() + path, {
      method: opts.method || "GET",
      headers,
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {})
    });
    let payload = null;
    try {
      payload = await response.json();
    } catch (error) {
      payload = null;
    }
    return { response, payload: payload && typeof payload === "object" ? payload : {} };
  }

  function readLocalRfqs() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LOCAL_RFQ_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (error) {
      return [];
    }
  }

  function writeLocalRfqs(list) {
    try {
      localStorage.setItem(LOCAL_RFQ_KEY, JSON.stringify(Array.isArray(list) ? list : []));
    } catch (error) {
      console.warn("Could not persist RFQ records", error);
    }
  }

  function readLocalItc() {
    try {
      const parsed = JSON.parse(localStorage.getItem(LOCAL_ITC_KEY) || "null");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return {
          profiles: Array.isArray(parsed.profiles) ? parsed.profiles : [],
          claims: Array.isArray(parsed.claims) ? parsed.claims : []
        };
      }
    } catch (error) {
      // Ignore malformed local portal data.
    }
    return { profiles: [], claims: [] };
  }

  function writeLocalItc(data) {
    try {
      localStorage.setItem(LOCAL_ITC_KEY, JSON.stringify({
        profiles: Array.isArray(data && data.profiles) ? data.profiles : [],
        claims: Array.isArray(data && data.claims) ? data.claims : []
      }));
    } catch (error) {
      console.warn("Could not persist local ITC data", error);
    }
  }

  // Fallback B2B Products if catalog is loading
  const FALLBACK_B2B_PRODUCTS = [
    {
      id: "b2b-101",
      name: "Commercial Office Laptop 15.6 (Core i5 / 16GB RAM / 512GB SSD)",
      brand: "AstraTech",
      category: "laptop",
      price: 44990,
      listPrice: 58990,
      moq: 5,
      segment: "b2b",
      gstRate: 0.18,
      image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=600&q=80"
    },
    {
      id: "b2b-102",
      name: "Enterprise Tower Desktop PC (Core i7 / 32GB RAM / 1TB NVMe)",
      brand: "Titan",
      category: "computer",
      price: 52990,
      listPrice: 68990,
      moq: 5,
      segment: "b2b",
      gstRate: 0.18,
      image: "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=600&q=80"
    },
    {
      id: "b2b-103",
      name: "Commercial Multi-Function Laser Network Printer",
      brand: "Brother",
      category: "printer",
      price: 26490,
      listPrice: 34990,
      moq: 5,
      segment: "b2b",
      gstRate: 0.18,
      image: "https://images.unsplash.com/photo-1612810806695-30f7a8258391?auto=format&fit=crop&w=600&q=80"
    },
    {
      id: "b2b-104",
      name: "Corporate Online Line-Interactive UPS 1500VA",
      brand: "APC",
      category: "accessory",
      price: 13990,
      listPrice: 18990,
      moq: 5,
      segment: "b2b",
      gstRate: 0.18,
      image: "https://images.unsplash.com/photo-1544716278-ca5e3f4abd8c?auto=format&fit=crop&w=600&q=80"
    },
    {
      id: "b2b-105",
      name: "Enterprise Wireless Ergonomic Keyboard & Mouse Pack (10 Sets)",
      brand: "Logitech",
      category: "accessory",
      price: 18990,
      listPrice: 24990,
      moq: 5,
      segment: "b2b",
      gstRate: 0.18,
      image: "https://images.unsplash.com/photo-1585386959984-a4155224a1ad?auto=format&fit=crop&w=600&q=80"
    },
    {
      id: "b2b-106",
      name: "27-Inch QHD IPS Commercial Display with USB-C Hub",
      brand: "Dell",
      category: "computer",
      price: 24990,
      listPrice: 32990,
      moq: 5,
      segment: "b2b",
      gstRate: 0.18,
      image: "https://images.unsplash.com/photo-1527443224154-c4a3942d3acf?auto=format&fit=crop&w=600&q=80"
    }
  ];

  // ==========================================
  // 1. TIER DISCOUNT LOGIC
  // ==========================================
  function getTierDiscountRate(qty) {
    const q = Number(qty || 0);
    if (q >= 25) return 0.15; // 15% discount for 25+
    if (q >= 10) return 0.10; // 10% discount for 10-24
    if (q >= 5) return 0.05;  // 5% discount for 5-9
    return 0.00;
  }

  function getTierLabel(qty) {
    const q = Number(qty || 0);
    if (q >= 25) return "15% Tier Discount";
    if (q >= 10) return "10% Tier Discount";
    if (q >= 5) return "5% Tier Discount";
    return "Standard Wholesale";
  }

  // ==========================================
  // 2. GSTIN VERIFICATION CONTROLLER
  // ==========================================
  function initGstinVerification() {
    const gstinInput = document.getElementById("b2bGstinInput");
    const verifyBtn = document.getElementById("b2bVerifyGstinBtn");
    const statusBox = document.getElementById("b2bGstinStatus");
    const companyInput = document.getElementById("b2bCompanyName");
    const typePills = document.querySelectorAll(".b2b-type-pill");

    let selectedType = "Private Ltd / Corporate";

    // Restore saved profile
    try {
      const saved = JSON.parse(localStorage.getItem("electromart_business_profile_v1") || "null");
      if (saved && saved.gstin) {
        if (gstinInput) gstinInput.value = saved.gstin;
        if (companyInput && saved.companyName) companyInput.value = saved.companyName;
        if (statusBox) {
          statusBox.className = "b2b-gstin-status-box active success";
          statusBox.innerHTML = `
            <div><strong>✓ Verified Business:</strong> ${saved.companyName || "Registered Enterprise"} (PAN: ${saved.pan || "Verified"})</div>
            <span class="b2b-state-chip">${saved.state || "India"}</span>
          `;
        }
      }
    } catch (e) {
      console.warn("Could not load business profile", e);
    }

    // Type pills selection
    typePills.forEach((pill) => {
      pill.addEventListener("click", () => {
        typePills.forEach((p) => p.classList.remove("active"));
        pill.classList.add("active");
        selectedType = pill.getAttribute("data-type") || pill.textContent.trim();
      });
    });

    // Real-time client-side GSTIN input validation
    if (gstinInput) {
      gstinInput.addEventListener("input", () => {
        const val = (gstinInput.value || "").trim().toUpperCase();
        gstinInput.value = val;

        if (val.length === 15) {
          if (GSTIN_REGEX.test(val)) {
            const stateCode = val.substring(0, 2);
            const stateName = GST_STATE_MAP[stateCode];
            if (stateName) {
              gstinInput.classList.add("valid");
              gstinInput.classList.remove("invalid");
              showStatus(`<div><strong>✓ Valid Format:</strong> Registered in ${stateName} (State Code: ${stateCode})</div><span class="b2b-state-chip">Ready to Verify</span>`, true);
            } else {
              gstinInput.classList.add("invalid");
              gstinInput.classList.remove("valid");
              showStatus(`Invalid State Code (${stateCode}). Indian state code must be between 01 and 38.`, false);
            }
          } else {
            gstinInput.classList.add("invalid");
            gstinInput.classList.remove("valid");
            showStatus("Invalid GSTIN structure. Ensure standard 15-character GSTIN pattern (e.g., 07AAAAA0000A1Z5).", false);
          }
        } else if (val.length > 0) {
          gstinInput.classList.remove("valid");
          gstinInput.classList.remove("invalid");
        }
      });
    }

    if (verifyBtn && gstinInput) {
      verifyBtn.addEventListener("click", () => {
        const rawGstin = (gstinInput.value || "").trim().toUpperCase();
        const companyName = companyInput ? (companyInput.value || "").trim() : "";

        if (!rawGstin) {
          showStatus("Please enter your 15-digit GSTIN.", false);
          gstinInput.focus();
          return;
        }

        if (!GSTIN_REGEX.test(rawGstin)) {
          showStatus("Invalid GSTIN format. Example format: 07AAAAA0000A1Z5 (15 characters).", false);
          gstinInput.classList.add("invalid");
          gstinInput.classList.remove("valid");
          return;
        }

        const stateCode = rawGstin.substring(0, 2);
        const stateName = GST_STATE_MAP[stateCode];
        if (!stateName) {
          showStatus(`Invalid State Code (${stateCode}). State code must be between 01 and 38.`, false);
          gstinInput.classList.add("invalid");
          gstinInput.classList.remove("valid");
          return;
        }

        const pan = rawGstin.substring(2, 12);

        gstinInput.classList.remove("invalid");
        gstinInput.classList.add("valid");

        const profile = {
          gstin: rawGstin,
          companyName: companyName || "Enterprise Client",
          businessType: selectedType,
          state: stateName,
          stateCode: stateCode,
          pan: pan,
          verified: true,
          verifiedAt: new Date().toISOString()
        };

        localStorage.setItem("electromart_business_profile_v1", JSON.stringify(profile));

        showStatus(
          `<div><strong>✓ GSTIN Verified:</strong> ${profile.companyName} (PAN: ${pan})</div><span class="b2b-state-chip">${stateName}</span>`,
          true
        );

        showToast("Business Profile & GSTIN Verified Successfully!");
      });
    }

    function showStatus(html, isSuccess) {
      if (!statusBox) return;
      statusBox.className = `b2b-gstin-status-box active ${isSuccess ? "success" : "error"}`;
      statusBox.innerHTML = html;
    }
  }

  // ==========================================
  // 3. BULK SAVINGS CALCULATOR
  // ==========================================
  function initBulkCalculator() {
    const productSelect = document.getElementById("calcProductSelect");
    const qtyInput = document.getElementById("calcQtyInput");
    const minusBtn = document.getElementById("calcMinusBtn");
    const plusBtn = document.getElementById("calcPlusBtn");

    const basePriceEl = document.getElementById("calcBasePrice");
    const retailTotalEl = document.getElementById("calcRetailTotal");
    const discountAmountEl = document.getElementById("calcDiscountAmount");
    const discountedTotalEl = document.getElementById("calcDiscountedTotal");
    const itcSavingsEl = document.getElementById("calcItcSavings");
    const netCostEl = document.getElementById("calcNetCost");
    const totalSavingsEl = document.getElementById("calcTotalSavings");
    const tierBadgeEl = document.getElementById("calcTierBadge");

    if (!productSelect || !qtyInput) return;

    // Populate products
    const b2bList = getB2bCatalog();
    productSelect.innerHTML = "";
    b2bList.forEach((prod) => {
      const opt = document.createElement("option");
      opt.value = prod.id;
      opt.textContent = `${prod.name} (₹${prod.price.toLocaleString("en-IN")})`;
      opt.setAttribute("data-price", prod.price);
      opt.setAttribute("data-gstrate", prod.gstRate || 0.18);
      opt.setAttribute("data-moq", prod.moq || 5);
      productSelect.appendChild(opt);
    });

    function recalculate() {
      const selectedOpt = productSelect.options[productSelect.selectedIndex];
      if (!selectedOpt) return;

      const unitPrice = Number(selectedOpt.getAttribute("data-price") || 1000);
      const gstRate = Number(selectedOpt.getAttribute("data-gstrate") || 0.18);
      const minMoq = Number(selectedOpt.getAttribute("data-moq") || 5);

      let qty = parseInt(qtyInput.value, 10);
      if (isNaN(qty) || qty < minMoq) {
        qty = minMoq;
        qtyInput.value = qty;
      }

      const tierDiscountRate = getTierDiscountRate(qty);
      const retailTotal = unitPrice * qty;
      const discountAmount = Math.round(retailTotal * tierDiscountRate);
      const discountedSubtotal = retailTotal - discountAmount;
      const itcSavings = Math.round(discountedSubtotal * gstRate);
      const netEffectiveCost = discountedSubtotal; // Total paid is subtotal, but ITC of 18%/28% is reclaimable in GST returns
      const totalBusinessBenefit = discountAmount + itcSavings;

      if (basePriceEl) basePriceEl.textContent = `₹${unitPrice.toLocaleString("en-IN")}`;
      if (retailTotalEl) retailTotalEl.textContent = `₹${retailTotal.toLocaleString("en-IN")}`;
      if (discountAmountEl) discountAmountEl.textContent = `- ₹${discountAmount.toLocaleString("en-IN")} (${tierDiscountRate * 100}%)`;
      if (discountedTotalEl) discountedTotalEl.textContent = `₹${discountedSubtotal.toLocaleString("en-IN")}`;
      if (itcSavingsEl) itcSavingsEl.textContent = `₹${itcSavings.toLocaleString("en-IN")} (${gstRate * 100}% ITC)`;
      if (netCostEl) netCostEl.textContent = `₹${discountedSubtotal.toLocaleString("en-IN")}`;
      if (totalSavingsEl) totalSavingsEl.textContent = `₹${totalBusinessBenefit.toLocaleString("en-IN")}`;
      if (tierBadgeEl) tierBadgeEl.textContent = getTierLabel(qty);
    }

    productSelect.addEventListener("change", recalculate);
    qtyInput.addEventListener("input", recalculate);
    qtyInput.addEventListener("change", recalculate);

    if (minusBtn) {
      minusBtn.addEventListener("click", () => {
        const selectedOpt = productSelect.options[productSelect.selectedIndex];
        const minMoq = selectedOpt ? Number(selectedOpt.getAttribute("data-moq") || 5) : 5;
        let val = parseInt(qtyInput.value, 10) || minMoq;
        if (val > minMoq) {
          qtyInput.value = val - 1;
          recalculate();
        }
      });
    }

    if (plusBtn) {
      plusBtn.addEventListener("click", () => {
        let val = parseInt(qtyInput.value, 10) || 5;
        qtyInput.value = val + 1;
        recalculate();
      });
    }

    const calcAddToCartBtn = document.getElementById("calcAddToCartBtn");
    if (calcAddToCartBtn) {
      calcAddToCartBtn.addEventListener("click", () => {
        const prodId = productSelect.value;
        const qty = parseInt(qtyInput.value, 10) || 5;
        addBulkItemToCart(prodId, qty);
      });
    }

    recalculate();
  }

  // ==========================================
  // 4. B2B PRODUCTS CATALOG & ADD TO CART
  // ==========================================
  function getB2bCatalog() {
    if (window.EM_CATALOG && Array.isArray(window.EM_CATALOG) && window.EM_CATALOG.length > 0) {
      const b2bItems = window.EM_CATALOG.filter(
        (p) => String(p.segment || "").toLowerCase() === "b2b" || (p.moq && p.moq >= 2)
      );
      if (b2bItems.length >= 4) {
        return b2bItems;
      }
    }
    return FALLBACK_B2B_PRODUCTS;
  }

  function renderB2bProducts() {
    const grid = document.getElementById("b2bProductsGrid");
    if (!grid) return;

    const catalog = getB2bCatalog();
    grid.innerHTML = "";

    catalog.forEach((prod) => {
      const card = document.createElement("article");
      card.className = "b2b-product-card";
      const moq = prod.moq || 5;
      const listPrice = prod.listPrice || Math.round(prod.price * 1.25);
      const tier5Price = Math.round(prod.price * 0.95);

      card.innerHTML = `
        <span class="b2b-product-moq-badge">MOQ: ${moq} Units</span>
        <div class="b2b-product-img-wrap">
          <img src="${prod.image}" alt="${prod.name}" class="b2b-product-img" loading="lazy" onerror="this.src='product-placeholder.svg'" decoding="async" width="300" height="300">
        </div>
        <h3 class="b2b-product-title">${prod.name}</h3>
        <div class="b2b-product-pricing">
          <span class="b2b-retail-price">M.R.P.: ₹${listPrice.toLocaleString("en-IN")}</span>
          <span class="b2b-wholesale-price">₹${prod.price.toLocaleString("en-IN")} <small style="font-size:12px;color:#565959;font-weight:400;">/ unit</small></span>
          <span style="font-size:12px;color:#cc0c39;font-weight:700;">From ₹${tier5Price.toLocaleString("en-IN")} at 5+ units</span>
          <span class="b2b-itc-tag">✓ GST Input Tax Credit Eligible</span>
        </div>
        <button type="button" class="b2b-btn-primary add-bulk-cart-btn" data-product-id="${prod.id}" data-moq="${moq}">
          Add MOQ (${moq} Units) to Cart
        </button>
      `;

      grid.appendChild(card);
    });

    // Bind Add to Cart buttons
    grid.querySelectorAll(".add-bulk-cart-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const prodId = btn.getAttribute("data-product-id");
        const moq = parseInt(btn.getAttribute("data-moq"), 10) || 5;
        addBulkItemToCart(prodId, moq);
      });
    });
  }

  function addBulkItemToCart(productId, quantity) {
    const catalog = getB2bCatalog();
    const product = catalog.find((p) => String(p.id) === String(productId)) || FALLBACK_B2B_PRODUCTS[0];
    const qty = Math.max(product.moq || 5, Number(quantity || 5));
    const tierRate = getTierDiscountRate(qty);
    const unitPrice = Math.round(product.price * (1 - tierRate));

    // 1. Sync with electromart_cart_v1 map { [productId]: qty }
    let cartMap = {};
    try {
      const raw = localStorage.getItem("electromart_cart_v1");
      const parsed = raw ? JSON.parse(raw) : {};
      cartMap = typeof parsed === "object" && !Array.isArray(parsed) && parsed ? parsed : {};
    } catch (e) {
      cartMap = {};
    }

    const currentQty = Number(cartMap[String(product.id)] || 0);
    const updatedQty = currentQty + qty;
    cartMap[String(product.id)] = updatedQty;
    localStorage.setItem("electromart_cart_v1", JSON.stringify(cartMap));

    // 2. Sync with electromart_catalog_v1 map so cart.js getCatalogProduct works seamlessly
    let catalogMap = {};
    try {
      const rawCat = localStorage.getItem("electromart_catalog_v1");
      const parsedCat = rawCat ? JSON.parse(rawCat) : {};
      catalogMap = typeof parsedCat === "object" && !Array.isArray(parsedCat) && parsedCat ? parsedCat : {};
    } catch (e) {
      catalogMap = {};
    }

    catalogMap[String(product.id)] = {
      id: String(product.id),
      name: product.name,
      price: unitPrice,
      originalPrice: product.price,
      image: product.image,
      stock: 100,
      segment: "b2b",
      moq: product.moq || 5,
      gstRate: product.gstRate || 0.18,
      category: product.category || "Commercial"
    };
    localStorage.setItem("electromart_catalog_v1", JSON.stringify(catalogMap));

    // 3. Sync with electromart_b2b_cart_meta_v1 map
    let b2bMeta = {};
    try {
      const rawMeta = localStorage.getItem("electromart_b2b_cart_meta_v1");
      const parsedMeta = rawMeta ? JSON.parse(rawMeta) : {};
      b2bMeta = typeof parsedMeta === "object" && !Array.isArray(parsedMeta) && parsedMeta ? parsedMeta : {};
    } catch (e) {
      b2bMeta = {};
    }

    b2bMeta[String(product.id)] = {
      tier: getTierLabel(updatedQty),
      unitPrice: unitPrice,
      originalPrice: product.price,
      itcEligible: true,
      moq: product.moq || 5
    };
    localStorage.setItem("electromart_b2b_cart_meta_v1", JSON.stringify(b2bMeta));

    // 4. Sync header cart badge
    if (typeof window.syncHeaderCartCount === "function") {
      window.syncHeaderCartCount();
    } else {
      const badge = document.getElementById("cartCount");
      if (badge) {
        const totalItems = Object.values(cartMap).reduce((sum, q) => sum + (Number(q) || 0), 0);
        badge.textContent = totalItems;
      }
    }

    // 5. Dispatch cart updated event
    try {
      window.dispatchEvent(new Event("storage"));
      document.dispatchEvent(new CustomEvent("cart:updated", { detail: { productId, qty: updatedQty } }));
    } catch (e) {
      // Ignored
    }

    showToast(`Added ${qty} units of ${product.name} to Cart with ${getTierLabel(updatedQty)}!`);
  }

  // ==========================================
  // 5. RFQ (REQUEST FOR QUOTE) CONTROLLER
  // ==========================================
  function normalizeRfqStatus(value) {
    const raw = String(value || "submitted").trim().toLowerCase();
    if (raw === "under review") return "submitted";
    return ["submitted", "quoted", "negotiating", "accepted", "rejected", "cancelled", "expired"].includes(raw)
      ? raw
      : "submitted";
  }

  function normalizeRfqRecord(raw) {
    const source = raw && typeof raw === "object" ? raw : {};
    const id = String(source.id || source.rfqId || "");
    const record = Object.assign({}, source, {
      id: id || `EM-RFQ-${Math.floor(100000 + Math.random() * 900000)}`,
      status: normalizeRfqStatus(source.status),
      items: Array.isArray(source.items) && source.items.length
        ? source.items
        : [{
            name: source.hardware || "Custom Enterprise Hardware",
            quantity: Number(source.quantity) || 5
          }]
    });
    record.companyName = source.companyName || source.company || "B2B Buyer";
    record.contactName = source.contactName || source.name || "";
    record.contactEmail = source.contactEmail || source.email || "";
    record.contactPhone = source.contactPhone || source.phone || "";
    record.deliveryCity = source.deliveryCity || source.city || "";
    record.deliveryState = source.deliveryState || source.state || "";
    record.negotiation = Array.isArray(source.negotiation) && source.negotiation.length
      ? source.negotiation
      : [{
          id: "NEG-LOCAL",
          actorRole: "buyer",
          actorName: record.contactName || "Buyer",
          action: "submitted",
          message: "",
          createdAt: source.createdAt || source.submittedAt || new Date().toISOString()
        }];
    record.localOnly = source.localOnly !== undefined ? Boolean(source.localOnly) : true;
    record.createdAt = source.createdAt || source.submittedAt || new Date().toISOString();
    record.updatedAt = source.updatedAt || record.createdAt;
    return record;
  }

  function saveLocalRfq(record, localOnly) {
    const list = readLocalRfqs();
    const entry = normalizeRfqRecord(Object.assign({}, record, { localOnly: Boolean(localOnly) }));
    const index = list.findIndex((item) => String(item && (item.id || item.rfqId)) === String(entry.id));
    const stored = Object.assign({}, entry);
    delete stored.localOnly;
    if (localOnly) stored.localOnly = true;
    if (index >= 0) list[index] = stored;
    else list.unshift(stored);
    writeLocalRfqs(list);
  }

  function rfqStatusLabel(status) {
    const normalized = normalizeRfqStatus(status);
    const labels = {
      submitted: ["p110_rfq_status_submitted", "Submitted"],
      quoted: ["p110_rfq_status_quoted", "Quoted"],
      negotiating: ["p110_rfq_status_negotiating", "Negotiating"],
      accepted: ["p110_rfq_status_accepted", "Accepted"],
      rejected: ["p110_rfq_status_rejected", "Rejected"],
      cancelled: ["p110_rfq_status_cancelled", "Cancelled"],
      expired: ["p110_rfq_status_expired", "Expired"]
    };
    const pair = labels[normalized] || labels.submitted;
    return translate(pair[0], pair[1]);
  }

  function negotiationActionLabel(action) {
    const keyMap = {
      submitted: "p110_rfq_status_submitted",
      quote: "p110_rfq_status_quoted",
      counter: "p110_rfq_status_negotiating",
      accept: "p110_rfq_status_accepted",
      cancel: "p110_rfq_status_cancelled",
      reject: "p110_rfq_status_rejected"
    };
    const key = keyMap[String(action || "").toLowerCase()];
    return key ? translate(key, action) : String(action || "");
  }

  function buildRfqProductOptions() {
    const select = document.getElementById("rfqProductSelect");
    if (!select) return;
    const previous = select.value;
    const catalog = getB2bCatalog();
    const options = catalog.map((product) => (
      `<option value="${escapeHtml(product.id)}">${escapeHtml(product.name)} (MOQ ${Number(product.moq) || 5})</option>`
    ));
    options.push('<option value="custom-hardware">Custom Enterprise Hardware / Custom Infrastructure</option>');
    select.innerHTML = options.join("");
    if (previous && Array.from(select.options).some((option) => option.value === previous)) {
      select.value = previous;
    }
  }

  function renderRfqList() {
    const container = document.getElementById("b2bRfqList");
    const emptyBadge = document.getElementById("b2bRfqEmpty");
    if (!container) return;
    const items = Array.isArray(rfqState.items) ? rfqState.items : [];
    if (emptyBadge) emptyBadge.hidden = items.length > 0;
    if (!items.length) {
      container.innerHTML = "";
      return;
    }

    container.innerHTML = items.map((rfq) => {
      const status = normalizeRfqStatus(rfq.status);
      const quote = rfq.currentQuote && typeof rfq.currentQuote === "object" ? rfq.currentQuote : null;
      const itemsText = (Array.isArray(rfq.items) ? rfq.items : []).map((item) => (
        `${escapeHtml(item && (item.name || "Hardware"))} x${Number(item && item.quantity) || 0}`
      )).join(", ");
      const locationText = [rfq.deliveryCity, rfq.deliveryState].filter(Boolean).map(escapeHtml).join(", ");
      const quoteHtml = quote ? `
        <div class="b2b-rfq-quote-box">
          <div>
            <span>${escapeHtml(translate("p110_rfq_quote_label", "ElectroMart Quote"))} ${escapeHtml(quote.quoteId || "")}</span>
            <strong class="b2b-rfq-quote-total">${escapeHtml(formatCurrency(quote.total))}</strong>
          </div>
          <div>
            <span>${escapeHtml(translate("p110_rfq_valid_until", "Valid until"))}</span>
            <strong>${escapeHtml(formatDate(quote.validUntil))}</strong>
          </div>
          <div>
            <span>${escapeHtml(quote.paymentTerms || "")}</span>
            <strong>${escapeHtml(quote.deliveryTerms || "")}</strong>
          </div>
        </div>
      ` : "";
      const timeline = (Array.isArray(rfq.negotiation) ? rfq.negotiation.slice(-6) : []).map((entry) => `
        <li>
          <strong>${escapeHtml(negotiationActionLabel(entry.action))}</strong>
          <span>${escapeHtml(entry.actorName || entry.actorRole || "")} ${escapeHtml(formatDate(entry.createdAt))}</span>
          ${entry.message ? `<div>${escapeHtml(entry.message)}</div>` : ""}
          ${entry.proposedTotal !== null && entry.proposedTotal !== undefined ? `<div>${escapeHtml(formatCurrency(entry.proposedTotal))}</div>` : ""}
        </li>
      `).join("");

      let actionsHtml = "";
      if (!RFQ_FINAL_STATUSES.has(status)) {
        if (RFQ_ACTIONABLE_STATUSES.has(status)) {
          actionsHtml += `
            <div class="b2b-rfq-action-field">
              <label class="b2b-input-label" for="rfqCounterTotal_${escapeHtml(rfq.id)}">${escapeHtml(translate("p110_rfq_counter_placeholder", "Counter offer total (INR)"))}</label>
              <input type="number" id="rfqCounterTotal_${escapeHtml(rfq.id)}" class="b2b-text-input" data-rfq-counter-total min="1" step="1" placeholder="INR" />
            </div>
            <div class="b2b-rfq-action-field">
              <label class="b2b-input-label" for="rfqCounterMessage_${escapeHtml(rfq.id)}">${escapeHtml(translate("p110_rfq_message_placeholder", "Message to ElectroMart"))}</label>
              <input type="text" id="rfqCounterMessage_${escapeHtml(rfq.id)}" class="b2b-text-input" data-rfq-counter-message maxlength="1000" placeholder="${escapeHtml(translate("p110_rfq_message_placeholder", "Message to ElectroMart"))}" />
            </div>
          `;
        }
        const buttons = [];
        if (RFQ_ACTIONABLE_STATUSES.has(status)) {
          buttons.push(`<button type="button" class="b2b-btn-secondary" data-rfq-action="counter" data-rfq-id="${escapeHtml(rfq.id)}">${escapeHtml(translate("p110_rfq_counter_btn", "Send Counter Offer"))}</button>`);
          buttons.push(`<button type="button" class="b2b-btn-primary" data-rfq-action="accept" data-rfq-id="${escapeHtml(rfq.id)}">${escapeHtml(translate("p110_rfq_accept_btn", "Accept Quote"))}</button>`);
        }
        buttons.push(`<button type="button" class="b2b-btn-secondary" data-rfq-action="cancel" data-rfq-id="${escapeHtml(rfq.id)}">${escapeHtml(translate("p110_rfq_cancel_btn", "Cancel RFQ"))}</button>`);
        actionsHtml += `<div class="b2b-rfq-action-buttons">${buttons.join("")}</div>`;
      }

      return `
        <article class="b2b-rfq-card" data-rfq-id="${escapeHtml(rfq.id)}">
          <div class="b2b-rfq-card-head">
            <div>
              <h3 class="b2b-rfq-card-title">${escapeHtml(rfq.id)} - ${escapeHtml(rfq.companyName || "B2B Buyer")}</h3>
              <p class="b2b-rfq-meta">${escapeHtml(itemsText)}${locationText ? ` | ${locationText}` : ""} | ${escapeHtml(rfq.gstin || "")}</p>
            </div>
            <span class="b2b-status-badge status-${escapeHtml(status)}">${escapeHtml(rfqStatusLabel(status))}</span>
          </div>
          ${quoteHtml}
          <div>
            <strong class="b2b-rfq-card-title">${escapeHtml(translate("p110_rfq_negotiation_title", "Negotiation Timeline"))}</strong>
            <ul class="b2b-rfq-timeline">${timeline}</ul>
          </div>
          ${actionsHtml ? `<div class="b2b-rfq-actions">${actionsHtml}</div>` : ""}
        </article>
      `;
    }).join("");

    container.querySelectorAll("[data-rfq-action]").forEach((button) => {
      button.addEventListener("click", () => {
        const action = button.getAttribute("data-rfq-action");
        const rfqId = button.getAttribute("data-rfq-id");
        const card = button.closest(".b2b-rfq-card");
        void performRfqAction(action, rfqId, card);
      });
    });
  }

  async function loadRfqs() {
    const authNote = document.getElementById("b2bRfqAuthNote");
    const token = readAuthToken();
    const locals = readLocalRfqs().map((raw) => normalizeRfqRecord(raw));
    if (!token) {
      rfqState.items = locals;
      rfqState.offline = true;
      if (authNote) {
        authNote.hidden = false;
        authNote.textContent = translate("p110_rfq_auth_note", "Sign in to sync your RFQs with the ElectroMart Enterprise Desk.");
      }
      renderRfqList();
      return rfqState.items;
    }

    try {
      const { response, payload } = await apiRequest("/b2b/rfqs", { method: "GET" });
      if (!response.ok || !payload.ok || !Array.isArray(payload.rfqs)) {
        throw new Error((payload && payload.message) || "RFQ sync unavailable");
      }
      const serverItems = payload.rfqs.map((raw) => normalizeRfqRecord(Object.assign({}, raw, { localOnly: false })));
      const serverIds = new Set(serverItems.map((item) => item.id));
      const unsyncedLocal = locals.filter((item) => item.localOnly && !serverIds.has(item.id));
      rfqState.items = unsyncedLocal.concat(serverItems);
      rfqState.offline = false;
      if (authNote) {
        authNote.hidden = true;
        authNote.classList.remove("is-offline");
      }
      renderRfqList();
      return rfqState.items;
    } catch (error) {
      rfqState.items = locals;
      rfqState.offline = true;
      if (authNote) {
        authNote.hidden = false;
        authNote.classList.add("is-offline");
        authNote.textContent = translate("p110_rfq_offline_note", "Server sync is unavailable. Showing locally saved RFQ requests.");
      }
      renderRfqList();
      return rfqState.items;
    }
  }

  async function performRfqAction(action, rfqId, card) {
    if (!rfqId || !["counter", "accept", "cancel"].includes(action)) return false;
    const token = readAuthToken();
    const localList = readLocalRfqs();
    const localRecord = localList.find((item) => String(item && (item.id || item.rfqId)) === String(rfqId));
    const isLocalOnly = Boolean(localRecord && (localRecord.localOnly === true || localRecord.rfqId));

    if (action === "counter") {
      const totalInput = card ? card.querySelector("[data-rfq-counter-total]") : null;
      const messageInput = card ? card.querySelector("[data-rfq-counter-message]") : null;
      const proposedTotal = totalInput && totalInput.value !== "" ? Number(totalInput.value) : null;
      const message = messageInput ? String(messageInput.value || "").trim() : "";
      if ((proposedTotal === null || !Number.isFinite(proposedTotal) || proposedTotal <= 0) && !message) {
        showToast(translate("p110_rfq_action_failed", "Could not update the RFQ."), true);
        return false;
      }
      if (token && !isLocalOnly) {
        try {
          const { response, payload } = await apiRequest(`/b2b/rfqs/${encodeURIComponent(rfqId)}/counter`, {
            method: "POST",
            body: {
              ...(proposedTotal !== null && Number.isFinite(proposedTotal) ? { proposedTotal } : {}),
              ...(message ? { message } : {})
            }
          });
          if (!response.ok || !payload.ok) {
            showToast((payload && payload.message) || translate("p110_rfq_action_failed", "Could not update the RFQ."), true);
            return false;
          }
          showToast(translate("p110_rfq_action_done", "RFQ updated successfully."));
          await loadRfqs();
          return true;
        } catch (error) {
          showToast(translate("p110_rfq_action_failed", "Could not update the RFQ."), true);
          return false;
        }
      }
      if (!localRecord) {
        showToast(translate("p110_rfq_action_failed", "Could not update the RFQ."), true);
        return false;
      }
      const normalized = normalizeRfqRecord(localRecord);
      if (!RFQ_ACTIONABLE_STATUSES.has(normalized.status)) {
        showToast(translate("p110_rfq_action_failed", "Could not update the RFQ."), true);
        return false;
      }
      normalized.status = "negotiating";
      normalized.negotiation.push({
        id: "NEG-" + Math.random().toString(16).slice(2, 10).toUpperCase(),
        actorRole: "buyer",
        actorName: normalized.contactName || "Buyer",
        action: "counter",
        message: message.slice(0, 1000),
        proposedTotal,
        createdAt: new Date().toISOString()
      });
      normalized.updatedAt = new Date().toISOString();
      saveLocalRfq(normalized, true);
      showToast(translate("p110_rfq_action_done", "RFQ updated successfully."));
      await loadRfqs();
      return true;
    }

    if (token && !isLocalOnly) {
      try {
        const { response, payload } = await apiRequest(`/b2b/rfqs/${encodeURIComponent(rfqId)}/${action}`, {
          method: "POST",
          body: action === "cancel" ? { message: "Buyer cancelled the RFQ." } : {}
        });
        if (!response.ok || !payload.ok) {
          showToast((payload && payload.message) || translate("p110_rfq_action_failed", "Could not update the RFQ."), true);
          return false;
        }
        showToast(translate("p110_rfq_action_done", "RFQ updated successfully."));
        await loadRfqs();
        return true;
      } catch (error) {
        showToast(translate("p110_rfq_action_failed", "Could not update the RFQ."), true);
        return false;
      }
    }

    if (!localRecord) {
      showToast(translate("p110_rfq_action_failed", "Could not update the RFQ."), true);
      return false;
    }
    const normalized = normalizeRfqRecord(localRecord);
    if (action === "accept") {
      if (!RFQ_ACTIONABLE_STATUSES.has(normalized.status) || !normalized.currentQuote) {
        showToast(translate("p110_rfq_action_failed", "Could not update the RFQ."), true);
        return false;
      }
      normalized.status = "accepted";
      normalized.acceptedAt = new Date().toISOString();
    } else {
      if (RFQ_FINAL_STATUSES.has(normalized.status)) {
        showToast(translate("p110_rfq_action_failed", "Could not update the RFQ."), true);
        return false;
      }
      normalized.status = "cancelled";
      normalized.cancelledAt = new Date().toISOString();
    }
    normalized.updatedAt = new Date().toISOString();
    normalized.negotiation.push({
      id: "NEG-" + Math.random().toString(16).slice(2, 10).toUpperCase(),
      actorRole: "buyer",
      actorName: normalized.contactName || "Buyer",
      action: action === "accept" ? "accept" : "cancel",
      message: action === "accept" ? "Buyer accepted the ElectroMart quote." : "Buyer cancelled the RFQ.",
      proposedTotal: action === "accept" && normalized.currentQuote ? normalized.currentQuote.total : null,
      createdAt: new Date().toISOString()
    });
    saveLocalRfq(normalized, true);
    showToast(translate("p110_rfq_action_done", "RFQ updated successfully."));
    await loadRfqs();
    return true;
  }

  async function submitRfqRequest(payload) {
    const token = readAuthToken();
    if (token) {
      try {
        const { response, payload: result } = await apiRequest("/b2b/rfqs", { method: "POST", body: payload });
        if (response.ok && result.ok && result.rfq) {
          const saved = normalizeRfqRecord(Object.assign({}, result.rfq, { localOnly: false }));
          saveLocalRfq(saved, false);
          return { ok: true, rfq: saved, offline: false };
        }
        return {
          ok: false,
          message: (result && result.message) || translate("p110_rfq_action_failed", "Could not update the RFQ.")
        };
      } catch (error) {
        // Fall through to local offline storage when the network is unreachable.
      }
    }
    const now = new Date().toISOString();
    const firstItem = payload.items && payload.items[0] ? payload.items[0] : {};
    const localRfq = normalizeRfqRecord({
      id: `EM-RFQ-${Math.floor(100000 + Math.random() * 900000)}`,
      companyName: payload.companyName,
      contactName: payload.contactName,
      contactEmail: payload.contactEmail,
      contactPhone: payload.contactPhone,
      gstin: payload.gstin,
      deliveryCity: payload.deliveryCity,
      deliveryState: payload.deliveryState,
      items: payload.items,
      status: "submitted",
      currentQuote: null,
      negotiation: [{
        id: "NEG-LOCAL-" + Math.floor(1000 + Math.random() * 9000),
        actorRole: "buyer",
        actorName: payload.contactName,
        action: "submitted",
        message: `RFQ submitted for ${firstItem.name || "ElectroMart Enterprise quotation"}.`,
        proposedTotal: null,
        createdAt: now
      }],
      createdAt: now,
      updatedAt: now,
      localOnly: true
    });
    saveLocalRfq(localRfq, true);
    return { ok: true, rfq: localRfq, offline: true };
  }

  function initRfqModal() {
    const openBtn = document.getElementById("openRfqModalBtn");
    const overlay = document.getElementById("rfqModalOverlay");
    const closeBtn = document.getElementById("closeRfqModalBtn");
    const rfqForm = document.getElementById("rfqForm");

    if (!overlay) return;

    buildRfqProductOptions();

    function openModal() {
      buildRfqProductOptions();
      overlay.classList.add("open");
      const firstInput = document.getElementById("rfqProductSelect");
      if (firstInput) firstInput.focus();
    }

    function closeModal() {
      overlay.classList.remove("open");
    }

    if (openBtn) openBtn.addEventListener("click", openModal);
    if (closeBtn) closeBtn.addEventListener("click", closeModal);

    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeModal();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && overlay.classList.contains("open")) {
        closeModal();
      }
    });

    if (rfqForm) {
      rfqForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const productSelect = document.getElementById("rfqProductSelect");
        const qtyInput = document.getElementById("rfqQtyInput");
        const companyInput = document.getElementById("rfqCompanyName");
        const contactInput = document.getElementById("rfqContactName");
        const gstinInput = document.getElementById("rfqGstinInput");
        const emailInput = document.getElementById("rfqEmailInput");
        const phoneInput = document.getElementById("rfqPhoneInput");
        const cityInput = document.getElementById("rfqCityInput");
        const stateInput = document.getElementById("rfqStateSelect");
        const submitBtn = document.getElementById("rfqSubmitBtn");

        const selectedValue = productSelect ? productSelect.value : "";
        const selectedOption = productSelect ? productSelect.options[productSelect.selectedIndex] : null;
        const qty = parseInt(qtyInput ? qtyInput.value : "0", 10);
        const company = (companyInput ? companyInput.value : "").trim();
        const contactName = (contactInput ? contactInput.value : "").trim();
        const gstin = (gstinInput ? gstinInput.value : "").trim().toUpperCase();
        const email = (emailInput ? emailInput.value : "").trim();
        const phone = (phoneInput ? phoneInput.value : "").trim();
        const city = (cityInput ? cityInput.value : "").trim();
        const state = (stateInput ? stateInput.value : "").trim();

        if (!company || !contactName || !email || !phone || !city || !state || !Number.isInteger(qty) || qty < 5) {
          showToast(translate("p110_rfq_invalid_fields", "Please complete all required RFQ fields."), true);
          return;
        }
        if (!GSTIN_REGEX.test(gstin)) {
          showToast(translate("p110_rfq_invalid_fields", "Please complete all required RFQ fields."), true);
          if (gstinInput) gstinInput.focus();
          return;
        }

        const catalog = getB2bCatalog();
        const matchedProduct = catalog.find((product) => String(product.id) === String(selectedValue));
        let item;
        if (matchedProduct) {
          item = { productId: matchedProduct.id, quantity: qty };
        } else if (selectedValue === "custom-hardware" || !selectedValue) {
          item = { name: "Custom Enterprise Hardware", category: "Custom B2B Hardware", quantity: qty, gstRate: 0.18 };
        } else {
          item = {
            name: selectedOption ? selectedOption.textContent : selectedValue,
            category: "Custom B2B Hardware",
            quantity: qty,
            gstRate: 0.18
          };
        }

        const payload = {
          companyName: company,
          contactName,
          contactEmail: email,
          contactPhone: phone,
          gstin,
          deliveryCity: city,
          deliveryState: state,
          items: [item]
        };

        if (submitBtn) submitBtn.disabled = true;
        try {
          const result = await submitRfqRequest(payload);
          if (!result.ok) {
            showToast(result.message || translate("p110_rfq_action_failed", "Could not update the RFQ."), true);
            return;
          }
          closeModal();
          rfqForm.reset();
          buildRfqProductOptions();
          showToast(
            result.offline
              ? `${translate("p110_rfq_offline_saved", "RFQ saved locally.")} ${result.rfq.id}`
              : `${translate("p110_rfq_submitted", "RFQ submitted successfully.")} ${result.rfq.id}`
          );
          await loadRfqs();
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }
  }

  function initRfqTracker() {
    const refreshBtn = document.getElementById("refreshRfqListBtn");
    if (refreshBtn) {
      refreshBtn.addEventListener("click", () => {
        void loadRfqs();
      });
    }
    void loadRfqs();
  }

  // ==========================================
  // 6. GST INPUT TAX CREDIT (ITC) PORTAL
  // ==========================================
  function setItcAuthNote(text, offline) {
    const note = document.getElementById("b2bItcAuthNote");
    if (!note) return;
    note.hidden = false;
    note.classList.toggle("is-offline", Boolean(offline));
    note.textContent = text;
  }

  function hideItcAuthNote() {
    const note = document.getElementById("b2bItcAuthNote");
    if (note) note.hidden = true;
  }

  function applyItcSummary(payload) {
    const data = payload && typeof payload === "object" ? payload : {};
    itcState.activeGstin = String(data.gstin || itcState.activeGstin || "").toUpperCase();
    itcState.summary = data.summary && typeof data.summary === "object" ? data.summary : {};
    itcState.ledger = Array.isArray(data.ledger) ? data.ledger : [];
    itcState.claims = Array.isArray(data.claims) ? data.claims : [];
    itcState.selectedOrderIds = new Set();
    if (data.profile && typeof data.profile === "object") {
      const exists = itcState.profiles.some((profile) => String(profile && profile.gstin).toUpperCase() === String(data.profile.gstin).toUpperCase());
      if (!exists) itcState.profiles.unshift(data.profile);
    }
    const activeProfile = itcState.profiles.find((profile) => String(profile && profile.gstin).toUpperCase() === itcState.activeGstin);
    if (activeProfile) {
      const gstinInput = document.getElementById("itcGstinInput");
      const companyInput = document.getElementById("itcCompanyNameInput");
      const legalInput = document.getElementById("itcLegalNameInput");
      if (gstinInput && !gstinInput.value) gstinInput.value = activeProfile.gstin || "";
      if (companyInput && !companyInput.value) companyInput.value = activeProfile.companyName || "";
      if (legalInput && !legalInput.value) legalInput.value = activeProfile.legalName || activeProfile.companyName || "";
    }
  }

  function renderItcPortal() {
    const summary = itcState.summary && typeof itcState.summary === "object" ? itcState.summary : {};
    const availableEl = document.getElementById("itcSummaryAvailable");
    const claimedEl = document.getElementById("itcSummaryClaimed");
    const totalEl = document.getElementById("itcSummaryTotal");
    if (availableEl) availableEl.textContent = formatCurrency(summary.availableItc || 0);
    if (claimedEl) claimedEl.textContent = formatCurrency(summary.claimedItc || 0);
    if (totalEl) totalEl.textContent = formatCurrency(summary.totalItc || 0);

    const profileSummary = document.getElementById("itcProfileSummary");
    const activeProfile = itcState.profiles.find((profile) => String(profile && profile.gstin).toUpperCase() === String(itcState.activeGstin || "").toUpperCase());
    if (profileSummary) {
      if (activeProfile) {
        profileSummary.innerHTML = `<strong>${escapeHtml(activeProfile.companyName || "Corporate Buyer")}</strong> - ${escapeHtml(activeProfile.gstin || "")}${activeProfile.state ? ` (${escapeHtml(activeProfile.state)})` : ""}`;
      } else if (itcState.offline) {
        profileSummary.textContent = translate("p110_itc_offline_note", "Sign in to sync your GSTIN ledger and file ITC claims with ElectroMart.");
      } else {
        profileSummary.textContent = "";
      }
    }

    const ledgerBody = document.getElementById("itcLedgerBody");
    const ledgerEmpty = document.getElementById("itcLedgerEmpty");
    const ledger = Array.isArray(itcState.ledger) ? itcState.ledger : [];
    if (ledgerBody) {
      if (!ledger.length) {
        ledgerBody.innerHTML = "";
      } else {
        ledgerBody.innerHTML = ledger.map((entry) => {
          const orderId = String(entry.orderId || "");
          const available = entry.claimStatus === "available";
          const checked = itcState.selectedOrderIds.has(orderId) ? " checked" : "";
          const statusText = available
            ? translate("p110_itc_available", "Available ITC")
            : translate("p110_itc_claimed", "Claimed ITC");
          return `
            <tr>
              <td><input type="checkbox" data-itc-order="${escapeHtml(orderId)}" ${available ? "" : "disabled"}${checked} aria-label="${escapeHtml(orderId)}" /></td>
              <td><strong>${escapeHtml(orderId)}</strong></td>
              <td>${escapeHtml(entry.invoiceNumber || "")}</td>
              <td>${escapeHtml(entry.period || "")}</td>
              <td>${escapeHtml(formatCurrency(entry.taxableValue))}</td>
              <td>${escapeHtml(formatCurrency(entry.cgst))}</td>
              <td>${escapeHtml(formatCurrency(entry.sgst))}</td>
              <td>${escapeHtml(formatCurrency(entry.igst))}</td>
              <td><strong>${escapeHtml(formatCurrency(entry.totalItc))}</strong></td>
              <td><span class="b2b-status-badge ${available ? "status-accepted" : "status-quoted"}">${escapeHtml(statusText)}</span></td>
            </tr>
          `;
        }).join("");
        ledgerBody.querySelectorAll("[data-itc-order]").forEach((checkbox) => {
          checkbox.addEventListener("change", () => {
            const orderId = checkbox.getAttribute("data-itc-order");
            if (!orderId) return;
            if (checkbox.checked) itcState.selectedOrderIds.add(orderId);
            else itcState.selectedOrderIds.delete(orderId);
            updateItcFileButton();
          });
        });
      }
    }
    if (ledgerEmpty) ledgerEmpty.hidden = ledger.length > 0;
    updateItcFileButton();

    const claimsContainer = document.getElementById("itcClaimsList");
    const claimsEmpty = document.getElementById("itcClaimsEmpty");
    const claims = Array.isArray(itcState.claims) ? itcState.claims : [];
    if (claimsEmpty) claimsEmpty.hidden = claims.length > 0;
    if (claimsContainer) {
      if (!claims.length) {
        claimsContainer.innerHTML = "";
      } else {
        claimsContainer.innerHTML = claims.map((claim) => {
          const reversed = claim.status === "reversed";
          const claimId = String(claim.id || "");
          return `
            <div class="b2b-claim-card ${reversed ? "status-reversed" : ""}">
              <div>
                <strong>${escapeHtml(claimId)} - ${escapeHtml(formatCurrency(claim.totalItc))}</strong>
                <div class="b2b-claim-meta">${escapeHtml(claim.period || "")} | ${escapeHtml((claim.orderIds || []).join(", "))} | ${escapeHtml(reversed ? translate("p110_itc_reversed", "Reversed") : translate("p110_itc_claimed", "Claimed ITC"))}</div>
              </div>
              ${reversed ? "" : `<button type="button" class="b2b-btn-secondary" data-itc-reverse="${escapeHtml(claimId)}">${escapeHtml(translate("p110_itc_reverse_btn", "Reverse Claim"))}</button>`}
            </div>
          `;
        }).join("");
        claimsContainer.querySelectorAll("[data-itc-reverse]").forEach((button) => {
          button.addEventListener("click", () => {
            void reverseItcClaim(button.getAttribute("data-itc-reverse"));
          });
        });
      }
    }
  }

  function updateItcFileButton() {
    const button = document.getElementById("itcFileClaimBtn");
    if (button) button.disabled = itcState.selectedOrderIds.size === 0;
  }

  function applyLocalItcPortal() {
    const local = readLocalItc();
    itcState.profiles = local.profiles;
    let gstin = String(itcState.activeGstin || "").toUpperCase();
    if (!gstin) {
      const input = document.getElementById("itcGstinInput");
      gstin = String(input ? input.value : "").trim().toUpperCase();
    }
    if (!gstin && local.profiles[0]) gstin = String(local.profiles[0].gstin || "").toUpperCase();
    itcState.activeGstin = gstin;
    const profile = local.profiles.find((item) => String(item && item.gstin).toUpperCase() === gstin)
      || local.profiles[0]
      || null;
    if (profile) {
      itcState.activeGstin = String(profile.gstin || "").toUpperCase();
      const gstinInput = document.getElementById("itcGstinInput");
      const companyInput = document.getElementById("itcCompanyNameInput");
      const legalInput = document.getElementById("itcLegalNameInput");
      if (gstinInput && !gstinInput.value) gstinInput.value = profile.gstin || "";
      if (companyInput && !companyInput.value) companyInput.value = profile.companyName || "";
      if (legalInput && !legalInput.value) legalInput.value = profile.legalName || profile.companyName || "";
    }
    itcState.summary = { availableItc: 0, claimedItc: 0, totalItc: 0 };
    itcState.ledger = [];
    itcState.claims = local.claims.filter((claim) => !itcState.activeGstin || String(claim && claim.gstin).toUpperCase() === itcState.activeGstin);
    itcState.offline = true;
    itcState.selectedOrderIds = new Set();
    setItcAuthNote(translate("p110_itc_offline_note", "Sign in to sync your GSTIN ledger and file ITC claims with ElectroMart."), true);
    renderItcPortal();
  }

  async function loadItcPortal() {
    const token = readAuthToken();
    if (!token) {
      applyLocalItcPortal();
      return;
    }
    const periodInput = document.getElementById("itcPeriodInput");
    const period = periodInput ? String(periodInput.value || "").trim() : "";
    try {
      const profilesRes = await apiRequest("/corporate/itc/profiles", { method: "GET" });
      if (!profilesRes.response.ok || !profilesRes.payload.ok) throw new Error("ITC profiles unavailable");
      itcState.profiles = Array.isArray(profilesRes.payload.profiles) ? profilesRes.payload.profiles : [];
      let gstin = String(itcState.activeGstin || "").toUpperCase();
      if (!gstin) {
        const input = document.getElementById("itcGstinInput");
        gstin = String(input ? input.value : "").trim().toUpperCase();
      }
      if (gstin && !itcState.profiles.some((profile) => String(profile && profile.gstin).toUpperCase() === gstin)) {
        gstin = itcState.profiles[0] ? String(itcState.profiles[0].gstin || "").toUpperCase() : "";
      }
      if (!gstin && itcState.profiles[0]) gstin = String(itcState.profiles[0].gstin || "").toUpperCase();
      if (!gstin) {
        itcState.activeGstin = "";
        itcState.summary = { availableItc: 0, claimedItc: 0, totalItc: 0 };
        itcState.ledger = [];
        itcState.claims = [];
        itcState.offline = false;
        itcState.selectedOrderIds = new Set();
        hideItcAuthNote();
        renderItcPortal();
        return;
      }
      itcState.activeGstin = gstin;
      const query = `?gstin=${encodeURIComponent(gstin)}${period ? `&period=${encodeURIComponent(period)}` : ""}`;
      const summaryRes = await apiRequest("/corporate/itc/summary" + query, { method: "GET" });
      if (!summaryRes.response.ok || !summaryRes.payload.ok) throw new Error("ITC summary unavailable");
      applyItcSummary(summaryRes.payload);
      itcState.offline = false;
      hideItcAuthNote();
      renderItcPortal();
    } catch (error) {
      applyLocalItcPortal();
    }
  }

  async function saveItcProfile() {
    const gstinInput = document.getElementById("itcGstinInput");
    const companyInput = document.getElementById("itcCompanyNameInput");
    const legalInput = document.getElementById("itcLegalNameInput");
    const gstin = String(gstinInput ? gstinInput.value : "").trim().toUpperCase();
    const companyName = String(companyInput ? companyInput.value : "").trim();
    const legalName = String(legalInput ? legalInput.value : "").trim();
    if (!GSTIN_REGEX.test(gstin) || companyName.length < 2) {
      showToast(translate("p110_itc_action_failed", "Could not update the ITC portal."), true);
      return false;
    }
    const token = readAuthToken();
    if (token) {
      try {
        const { response, payload } = await apiRequest("/corporate/itc/profile", {
          method: "POST",
          body: { gstin, companyName, legalName }
        });
        if (!response.ok || !payload.ok) {
          showToast((payload && payload.message) || translate("p110_itc_action_failed", "Could not update the ITC portal."), true);
          return false;
        }
        itcState.activeGstin = String((payload.profile && payload.profile.gstin) || gstin).toUpperCase();
        showToast(translate("p110_itc_profile_saved", "GSTIN profile saved successfully."));
        await loadItcPortal();
        return true;
      } catch (error) {
        // Offline fallback below.
      }
    }
    const local = readLocalItc();
    const existing = local.profiles.find((profile) => String(profile && profile.gstin).toUpperCase() === gstin);
    const profile = {
      id: (existing && existing.id) || `EM-ITC-PROFILE-LOCAL-${Math.floor(1000 + Math.random() * 9000)}`,
      gstin,
      companyName,
      legalName: legalName || companyName,
      state: GST_STATE_MAP[gstin.substring(0, 2)] || "",
      registrationStatus: "local",
      updatedAt: new Date().toISOString()
    };
    if (existing) Object.assign(existing, profile);
    else local.profiles.push(profile);
    writeLocalItc(local);
    itcState.activeGstin = gstin;
    showToast(translate("p110_itc_offline_saved", "GSTIN profile saved locally."));
    applyLocalItcPortal();
    return true;
  }

  async function fileItcClaim() {
    const gstinInput = document.getElementById("itcGstinInput");
    const periodInput = document.getElementById("itcPeriodInput");
    const gstin = String(itcState.activeGstin || (gstinInput ? gstinInput.value : "")).trim().toUpperCase();
    const orderIds = Array.from(itcState.selectedOrderIds);
    if (!orderIds.length) {
      showToast(translate("p110_itc_select_invoice", "Select at least one eligible invoice."), true);
      return false;
    }
    const period = periodInput ? String(periodInput.value || "").trim() : "";
    const token = readAuthToken();
    if (!token) {
      showToast(translate("p110_itc_offline_note", "Sign in to sync your GSTIN ledger and file ITC claims with ElectroMart."), true);
      return false;
    }
    try {
      const { response, payload } = await apiRequest("/corporate/itc/claims", {
        method: "POST",
        body: { gstin, orderIds, ...(period ? { period } : {}) }
      });
      if (!response.ok || !payload.ok) {
        showToast((payload && payload.message) || translate("p110_itc_action_failed", "Could not update the ITC portal."), true);
        return false;
      }
      showToast(translate("p110_itc_claim_success", "ITC claim filed successfully."));
      itcState.selectedOrderIds = new Set();
      await loadItcPortal();
      return true;
    } catch (error) {
      showToast(translate("p110_itc_action_failed", "Could not update the ITC portal."), true);
      return false;
    }
  }

  async function reverseItcClaim(claimId) {
    if (!claimId) return false;
    const gstin = String(itcState.activeGstin || "").toUpperCase();
    const token = readAuthToken();
    if (token) {
      try {
        const { response, payload } = await apiRequest(`/corporate/itc/claims/${encodeURIComponent(claimId)}/reverse`, {
          method: "POST",
          body: { gstin }
        });
        if (!response.ok || !payload.ok) {
          showToast((payload && payload.message) || translate("p110_itc_action_failed", "Could not update the ITC portal."), true);
          return false;
        }
        showToast(translate("p110_itc_claim_reversed", "ITC claim reversed successfully."));
        await loadItcPortal();
        return true;
      } catch (error) {
        showToast(translate("p110_itc_action_failed", "Could not update the ITC portal."), true);
        return false;
      }
    }
    const local = readLocalItc();
    const claim = local.claims.find((item) => String(item && item.id) === String(claimId));
    if (!claim || claim.status === "reversed") {
      showToast(translate("p110_itc_action_failed", "Could not update the ITC portal."), true);
      return false;
    }
    claim.status = "reversed";
    claim.reversedAt = new Date().toISOString();
    writeLocalItc(local);
    showToast(translate("p110_itc_claim_reversed", "ITC claim reversed successfully."));
    applyLocalItcPortal();
    return true;
  }

  function initItcPortal() {
    const profileForm = document.getElementById("itcProfileForm");
    const refreshBtn = document.getElementById("itcRefreshBtn");
    const periodInput = document.getElementById("itcPeriodInput");
    const fileClaimBtn = document.getElementById("itcFileClaimBtn");

    if (profileForm) {
      profileForm.addEventListener("submit", (event) => {
        event.preventDefault();
        void saveItcProfile();
      });
    }
    if (refreshBtn) {
      refreshBtn.addEventListener("click", () => {
        void loadItcPortal();
      });
    }
    if (periodInput) {
      periodInput.addEventListener("change", () => {
        void loadItcPortal();
      });
    }
    if (fileClaimBtn) {
      fileClaimBtn.addEventListener("click", () => {
        void fileItcClaim();
      });
    }

    try {
      const saved = JSON.parse(localStorage.getItem(BUSINESS_PROFILE_KEY) || "null");
      if (saved && typeof saved === "object") {
        const gstinInput = document.getElementById("itcGstinInput");
        const companyInput = document.getElementById("itcCompanyNameInput");
        const legalInput = document.getElementById("itcLegalNameInput");
        if (gstinInput && !gstinInput.value && saved.gstin) gstinInput.value = String(saved.gstin).toUpperCase();
        if (companyInput && !companyInput.value && saved.companyName) companyInput.value = saved.companyName;
        if (legalInput && !legalInput.value && saved.companyName) legalInput.value = saved.companyName;
      }
    } catch (error) {
      // Ignore business profile parse failures.
    }

    void loadItcPortal();
  }

  // ==========================================
  // 6. TOAST FEEDBACK NOTIFIER
  // ==========================================
  function showToast(message) {
    let toast = document.getElementById("b2bToast");
    if (!toast) {
      toast = document.createElement("div");
      toast.id = "b2bToast";
      toast.className = "b2b-toast";
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add("active");
    setTimeout(() => {
      toast.classList.remove("active");
    }, 4500);
  }

  // ==========================================
  // INITIALIZATION ON DOM READY
  // ==========================================
  function initB2bPortal() {
    initGstinVerification();
    initBulkCalculator();
    renderB2bProducts();
    initRfqModal();
    initRfqTracker();
    initItcPortal();

    // Re-render when language bus triggers
    document.addEventListener("electromart-lang-changed", () => {
      buildRfqProductOptions();
      renderRfqList();
      renderItcPortal();
    });
  }

  // Expose API on window for testing and external integrations
  if (typeof window !== "undefined") {
    window.ElectroMartBusiness = {
      GST_STATE_MAP,
      GSTIN_REGEX,
      getTierDiscountRate,
      getTierLabel,
      getB2bCatalog,
      addBulkItemToCart,
      initB2bPortal,
      loadRfqs,
      loadItcPortal
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initB2bPortal);
  } else {
    initB2bPortal();
  }
})();
