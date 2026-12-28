const AUTH_STORAGE_KEY = "electromart_auth_v1";
const PROFILE_STORAGE_KEY = "electromart_profile_v1";
const OFFLINE_ORDERS_KEY = "electromart_offline_orders_v1";
const INVOICE_LOG_KEY = "electromart_invoice_log_v1";
const DEFAULT_PAYMENT_DUE_DAYS = 7;
const UPI_CONFIG = {
  upiId: "electromart.pay@okicici",
  payeeName: "ElectroMart Retail Pvt. Ltd."
};
const SELLER_INFO = {
  legalName: "ElectroMart Retail Pvt. Ltd.",
  address: "Okhla Industrial Area Phase II, New Delhi, Delhi - 110020",
  gstin: "07ABCDE1234F1Z5",
  pan: "ABCDE1234F",
  state: "Delhi"
};
const API_BASE_URL = (() => {
  const { protocol, hostname, port } = window.location;
  if (protocol === "file:" || hostname === "localhost" || hostname === "127.0.0.1") {
    return "http://localhost:4000/api";
  }
  const origin = `${protocol}//${hostname}${port ? `:${port}` : ""}`;
  return `${origin}/api`;
})();

const invoiceCard = document.getElementById("invoiceCard");
const invoiceMessage = document.getElementById("invoiceMessage");
const printBtn = document.getElementById("printBtn");
const duplicateBtn = document.getElementById("duplicateBtn");
const copyLabel = document.getElementById("copyLabel");
const invoiceNo = document.getElementById("invoiceNo");
const orderIdValue = document.getElementById("orderIdValue");
const invoiceDate = document.getElementById("invoiceDate");
const supplyDate = document.getElementById("supplyDate");
const dueDate = document.getElementById("dueDate");
const paymentMethod = document.getElementById("paymentMethod");
const sellerName = document.getElementById("sellerName");
const sellerAddress = document.getElementById("sellerAddress");
const sellerGstin = document.getElementById("sellerGstin");
const sellerPan = document.getElementById("sellerPan");
const sellerState = document.getElementById("sellerState");
const billName = document.getElementById("billName");
const billAddress = document.getElementById("billAddress");
const billEmail = document.getElementById("billEmail");
const billMobile = document.getElementById("billMobile");
const buyerGstin = document.getElementById("buyerGstin");
const buyerCompanyName = document.getElementById("buyerCompanyName");
const purchaseOrderRow = document.getElementById("purchaseOrderRow");
const purchaseOrderValue = document.getElementById("purchaseOrderValue");
const creditTermsRow = document.getElementById("creditTermsRow");
const creditTermsValue = document.getElementById("creditTermsValue");
const shipAddress = document.getElementById("shipAddress");
const placeOfSupply = document.getElementById("placeOfSupply");
const deliverySlotValue = document.getElementById("deliverySlotValue");
const deliveryEtaValue = document.getElementById("deliveryEtaValue");
const reservationLine = document.getElementById("reservationLine");
const reservationValue = document.getElementById("reservationValue");
const trackingRefValue = document.getElementById("trackingRefValue");
const invoiceDeliveryTimeline = document.getElementById("invoiceDeliveryTimeline");
const invoiceItems = document.getElementById("invoiceItems");
const subtotalValue = document.getElementById("subtotalValue");
const discountRow = document.getElementById("discountRow");
const discountValue = document.getElementById("discountValue");
const couponDiscountRow = document.getElementById("couponDiscountRow");
const couponDiscountValue = document.getElementById("couponDiscountValue");
const shippingCouponRow = document.getElementById("shippingCouponRow");
const shippingCouponValue = document.getElementById("shippingCouponValue");
const couponRow = document.getElementById("couponRow");
const couponCodeValue = document.getElementById("couponCodeValue");
const loyaltyRow = document.getElementById("loyaltyRow");
const loyaltyValue = document.getElementById("loyaltyValue");
const coinsRow = document.getElementById("coinsRow");
const coinsValue = document.getElementById("coinsValue");
const exchangeRow = document.getElementById("exchangeRow");
const exchangeValue = document.getElementById("exchangeValue");
const protectionPlanRow = document.getElementById("protectionPlanRow");
const protectionPlanValue = document.getElementById("protectionPlanValue");
const gstRateValue = document.getElementById("gstRateValue");
const cgstValue = document.getElementById("cgstValue");
const sgstValue = document.getElementById("sgstValue");
const igstValue = document.getElementById("igstValue");
const shippingValue = document.getElementById("shippingValue");
const taxValue = document.getElementById("taxValue");
const totalValue = document.getElementById("totalValue");
const amountWords = document.getElementById("amountWords");
const paymentTermsLine = document.getElementById("paymentTermsLine");
const upiBlock = document.querySelector(".upi-block");
const upiQrImage = document.getElementById("upiQrImage");
const upiIdValue = document.getElementById("upiIdValue");
const upiPayeeName = document.getElementById("upiPayeeName");
const upiAmountValue = document.getElementById("upiAmountValue");
const upiPayLink = document.getElementById("upiPayLink");
const signSellerName = document.getElementById("signSellerName");
const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2
});
const SHIPPING_ONLY_COUPONS = new Set(["FREESHIP"]);
const CANONICAL_INVOICE_I18N_KEYS = [
  "p132_taxable_value",
  "p132_coupon_discount",
  "p132_shipping_coupon",
  "p132_loyalty_discount",
  "p132_exchange_discount",
  "p132_protection_plan",
  "p132_shipping",
  "p132_cgst",
  "p132_sgst",
  "p132_igst",
  "p132_grand_total"
];
const STATUS_HISTORY_LABELS = {
  ordered: "Order placed",
  processing: "Preparing for dispatch",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled"
};

function safeAmount(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function money(value) {
  return inrFormatter.format(safeAmount(value, 0));
}

function readSession() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function readProfile() {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function getOrderIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return String(params.get("orderId") || "").trim();
}

function loadOfflineOrders() {
  try {
    const raw = localStorage.getItem(OFFLINE_ORDERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function loadInvoiceLog() {
  try {
    const raw = localStorage.getItem(INVOICE_LOG_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return typeof parsed === "object" && parsed ? parsed : {};
  } catch (error) {
    return {};
  }
}

function saveInvoiceLog(log) {
  try {
    localStorage.setItem(INVOICE_LOG_KEY, JSON.stringify(log));
  } catch (error) {
    return;
  }
}

function upsertInvoiceLog(order, paymentOnDate) {
  if (!order || !order.id) {
    return;
  }
  const key = String(order.id);
  const log = loadInvoiceLog();
  const existing = log[key] || {};
  log[key] = {
    orderId: key,
    invoiceNo: `INV-${key.slice(0, 8).toUpperCase()}`,
    issuedAt: existing.issuedAt || order.createdAt || new Date().toISOString(),
    paymentReceivedAt: paymentOnDate || existing.paymentReceivedAt || "",
    updatedAt: new Date().toISOString()
  };
  saveInvoiceLog(log);
}

function addDays(isoString, days) {
  const base = new Date(isoString);
  if (Number.isNaN(base.getTime())) {
    return new Date();
  }
  base.setDate(base.getDate() + Number(days || 0));
  return base;
}

function extractState(addressText) {
  const text = String(addressText || "").toLowerCase();
  if (!text) {
    return "N/A";
  }
  const states = [
    "andhra pradesh", "arunachal pradesh", "assam", "bihar", "chhattisgarh", "goa",
    "gujarat", "haryana", "himachal pradesh", "jharkhand", "karnataka", "kerala",
    "madhya pradesh", "maharashtra", "manipur", "meghalaya", "mizoram", "nagaland",
    "odisha", "punjab", "rajasthan", "sikkim", "tamil nadu", "telangana", "tripura",
    "uttar pradesh", "uttarakhand", "west bengal", "delhi"
  ];
  const found = states.find((state) => text.includes(state));
  if (!found) {
    return "N/A";
  }
  return found
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function normalizeHistoryKey(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) {
    return "";
  }
  if (raw === "placed" || raw === "order_placed") {
    return "ordered";
  }
  if (raw === "packed") {
    return "processing";
  }
  return ["ordered", "processing", "shipped", "delivered", "cancelled"].includes(raw) ? raw : "";
}

function buildStatusHistoryEntry(key, createdAt, overrides = {}) {
  const normalizedKey = normalizeHistoryKey(key);
  if (!normalizedKey) {
    return null;
  }
  return {
    key: normalizedKey,
    status: normalizedKey === "ordered" ? "processing" : normalizedKey,
    label: String(overrides.label || STATUS_HISTORY_LABELS[normalizedKey] || normalizedKey),
    createdAt: String(createdAt || "").trim() || new Date().toISOString(),
    inferred: Boolean(overrides.inferred)
  };
}

function normalizeStatusHistory(list, createdAt, currentStatus) {
  const status = normalizeHistoryKey(currentStatus) || "processing";
  const orderedAt = String(createdAt || "").trim() || new Date().toISOString();
  const history = (Array.isArray(list) ? list : [])
    .map((entry) => buildStatusHistoryEntry(entry && (entry.key || entry.status), entry && entry.createdAt ? entry.createdAt : orderedAt, {
      label: entry && entry.label ? entry.label : "",
      inferred: entry && entry.inferred
    }))
    .filter(Boolean)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const byKey = new Map();
  history.forEach((entry) => {
    const previous = byKey.get(entry.key);
    if (!previous || (previous.inferred && !entry.inferred)) {
      byKey.set(entry.key, entry);
    }
  });

  if (!byKey.has("ordered")) {
    byKey.set("ordered", buildStatusHistoryEntry("ordered", orderedAt));
  }
  if (!byKey.has("processing")) {
    byKey.set("processing", buildStatusHistoryEntry("processing", orderedAt, {
      inferred: history.length === 0 || status !== "processing"
    }));
  }
  if (["shipped", "delivered", "cancelled"].includes(status) && !byKey.has(status)) {
    byKey.set(status, buildStatusHistoryEntry(status, orderedAt, { inferred: true }));
  }

  return Array.from(byKey.values())
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
}

function getStatusEvent(order, key) {
  const normalizedKey = normalizeHistoryKey(key);
  if (!normalizedKey || !Array.isArray(order && order.statusHistory)) {
    return null;
  }
  const matches = order.statusHistory.filter((entry) => entry.key === normalizedKey);
  return matches.length ? matches[matches.length - 1] : null;
}

function normalizeOrder(order) {
  const source = order && typeof order === "object" ? order : {};
  const toFiniteNumber = (value, fallback = 0) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const items = Array.isArray(source.items)
    ? source.items.filter((item) => item && typeof item === "object")
    : [];
  const computedSubtotal = items.reduce((sum, item) => {
    return sum + toFiniteNumber(item.quantity || 1, 1) * toFiniteNumber(item.price, 0);
  }, 0);
  const subtotal = toFiniteNumber(source.subtotal || computedSubtotal, computedSubtotal);
  const defaultShipping = items.length ? 19 : 0;
  const shipping = toFiniteNumber(source.shipping || defaultShipping, defaultShipping);
  const computedTax = Math.round((subtotal * 0.18 + Number.EPSILON) * 100) / 100;
  const tax = toFiniteNumber(typeof source.tax === "number" ? source.tax : (source.tax || computedTax), computedTax);
  const couponCode = String(source.couponCode || "").trim().toUpperCase();
  const requestedTotal = toFiniteNumber(source.total, NaN);
  const requestedDiscount = toFiniteNumber(source.discount, NaN);
  const subtotalPlusCharges = subtotal + shipping + tax;
  const discount = Number.isFinite(requestedDiscount) && requestedDiscount > 0
    ? requestedDiscount
    : Math.max(0, subtotalPlusCharges - (Number.isFinite(requestedTotal) && requestedTotal > 0 ? requestedTotal : subtotalPlusCharges));
  const total = Number.isFinite(requestedTotal) && requestedTotal > 0 ? requestedTotal : subtotalPlusCharges - discount;

  return {
    id: String(source.id || ""),
    createdAt: source.createdAt || new Date().toISOString(),
    paymentMethod: String(source.paymentMethod || "N/A"),
    paymentStatus: String(source.paymentStatus || "pending"),
    status: String(source.status || "processing"),
    shippingAddress: String(source.shippingAddress || "N/A"),
    courierName: String(source.courierName || source.courier || "").trim(),
    trackingNumber: String(source.trackingNumber || source.awb || "").trim(),
    estimatedDelivery: String(source.estimatedDelivery || "").trim(),
    deliverySlot: source.deliverySlot && typeof source.deliverySlot === "object"
      ? {
          slotId: String(source.deliverySlot.slotId || "std-morning"),
          label: String(source.deliverySlot.label || "Morning"),
          eta: String(source.deliverySlot.eta || "Tomorrow 7 AM - 11 AM")
        }
      : null,
    reservationUntil: String(source.reservationUntil || "").trim(),
    statusHistory: normalizeStatusHistory(source.statusHistory, source.createdAt, source.status),
    items: items.flatMap((item) => {
      const catalog = window.EM_CATALOG && Array.isArray(window.EM_CATALOG) ? window.EM_CATALOG : [];
      const prod = catalog.find((p) => String(p.id) === String(item.productId || item.id));
      let hsn = String(item.hsnSac || item.hsnCode || (prod ? prod.hsnCode : "")).trim();
      const categoryLower = String((prod && prod.category) || item.category || "").toLowerCase();
      if (!hsn || hsn === "8471") {
        const titleLower = String(item.name || (prod ? prod.title : "")).toLowerCase();
        if (categoryLower.includes("mobile") || categoryLower.includes("smartphone")) {
          hsn = "8517";
        } else if (categoryLower.includes("laptop") || categoryLower.includes("computer") || categoryLower.includes("tablet")) {
          hsn = "8471";
        } else if (titleLower.includes("battery") || titleLower.includes("power bank")) {
          hsn = "85076000";
        } else if (titleLower.includes("tv") || titleLower.includes("monitor") || titleLower.includes("display")) {
          hsn = "85287200";
        } else if (titleLower.includes("headphone") || titleLower.includes("earphone") || titleLower.includes("audio")) {
          hsn = "85183000";
        } else if (titleLower.includes("phone") || titleLower.includes("mobile")) {
          hsn = "8517";
        } else {
          hsn = "84713010";
        }
      }
      const isRenewedItem = Boolean(item.isRenewed || (prod && prod.isRenewed));
      const grade = item.renewedGrade || (prod && prod.renewedGrade) || "A";
      let displayName = String(item.name || (prod ? prod.title : "Item"));
      if (isRenewedItem && !displayName.includes("Certified Renewed")) {
        displayName = `[Certified Renewed - Grade ${grade}] ${displayName} (6M Warranty)`;
      }
      const quantity = toFiniteNumber(item.quantity || 1, 1);
      const unitPrice = toFiniteNumber(item.price || (prod ? prod.price : 0), 0);
      const fallbackLineTotal = quantity * unitPrice;
      const normalizedItem = {
        id: item.productId || item.id || (prod ? prod.id : ""),
        name: displayName,
        quantity,
        price: unitPrice,
        lineTotal: toFiniteNumber(item.lineTotal || fallbackLineTotal, fallbackLineTotal),
        hsnSac: hsn,
        gstRate: typeof item.gstRate === "number" && Number.isFinite(item.gstRate)
          ? item.gstRate
          : (prod && typeof prod.gstRate === "number" && Number.isFinite(prod.gstRate) ? prod.gstRate : null),
        isRenewed: isRenewedItem,
        renewedGrade: grade
      };
      if (!item.protectionPlan || typeof item.protectionPlan !== "object") {
        return [normalizedItem];
      }
      const protection = item.protectionPlan;
      const protectionPrice = toFiniteNumber(protection.price || 0, 0);
      return [normalizedItem, {
        id: `protection:${protection.id || "plan"}:${normalizedItem.id}`,
        name: `ElectroMart Protect - ${protection.shortName || protection.name || "Device Protection Plan"}`,
        quantity: normalizedItem.quantity,
        price: protectionPrice,
        lineTotal: protectionPrice * normalizedItem.quantity,
        hsnSac: String(protection.sacCode || "998714"),
        gstRate: 0.18,
        isProtectionPlan: true,
        protectionPlan: protection
      }];
    }),
    subtotal,
    shipping,
    tax,
    discount,
    couponCode,
    coinsRedeemed: toFiniteNumber(source.coinsRedeemed || 0, 0),
    coinsDiscount: toFiniteNumber(source.coinsDiscount || 0, 0),
    corporateDetails: source.corporateDetails && typeof source.corporateDetails === "object" ? source.corporateDetails : null,
    purchaseOrderNumber: String(source.purchaseOrderNumber || "").trim(),
    creditTerms: source.creditTerms && typeof source.creditTerms === "object" ? source.creditTerms : null,
    paymentTerms: String(source.paymentTerms || "").trim(),
    total
  };
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "Pending";
  }
  return date.toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short"
  });
}

function buildDeliveryTimeline(order) {
  const reservationDate = order.reservationUntil ? new Date(order.reservationUntil) : null;
  const hasReservation = reservationDate && !Number.isNaN(reservationDate.getTime());
  const orderedEvent = getStatusEvent(order, "ordered");
  const processingEvent = getStatusEvent(order, "processing");
  const shippedEvent = getStatusEvent(order, "shipped");
  const deliveredEvent = getStatusEvent(order, "delivered");
  const cancelledEvent = getStatusEvent(order, "cancelled");
  const isDelivered = Boolean(deliveredEvent);
  const isShipped = Boolean(shippedEvent) || isDelivered;
  const isProcessing = Boolean(processingEvent) || isShipped;
  const slotLabel = order.deliverySlot?.label || "Standard delivery";
  const etaLabel = order.deliverySlot?.eta || (isDelivered ? "Delivered" : "Expected in 2-4 business days");

  const milestones = [
    {
      title: "Slot confirmed",
      detail: slotLabel,
      meta: orderedEvent ? formatDateTime(orderedEvent.createdAt) : formatDateTime(order.createdAt),
      state: "done"
    }
  ];

  if (hasReservation) {
    milestones.push({
      title: "Stock reserved",
      detail: `Reserved until ${formatDateTime(reservationDate)}`,
      meta: "Reservation lock active",
      state: isDelivered || isShipped || isProcessing ? "done" : "current"
    });
  }

  milestones.push({
    title: "Warehouse prep",
    detail: isShipped ? "Packed and handed to courier" : "Inventory verification and packing in progress",
    meta: isShipped
      ? formatDateTime(shippedEvent ? shippedEvent.createdAt : order.createdAt)
      : isProcessing
        ? formatDateTime(processingEvent ? processingEvent.createdAt : order.createdAt)
        : cancelledEvent
          ? `Cancelled ${formatDateTime(cancelledEvent.createdAt)}`
          : "Current stage",
    state: isShipped ? "done" : isProcessing ? "current" : "upcoming"
  });

  milestones.push({
    title: "Delivery window",
    detail: `${slotLabel}${order.deliverySlot?.eta ? ` | ${order.deliverySlot.eta}` : ""}`,
    meta: isDelivered
      ? formatDateTime(deliveredEvent.createdAt)
      : cancelledEvent
        ? `Cancelled ${formatDateTime(cancelledEvent.createdAt)}`
        : etaLabel,
    state: isDelivered ? "done" : "upcoming"
  });

  return milestones;
}

async function fetchOrderFromApi(orderId) {
  const session = readSession();
  if (!session || !session.token || !orderId) {
    return null;
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/orders/${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${session.token}` }
    });
  } catch (error) {
    return null;
  }

  if (!response.ok) {
    return null;
  }
  try {
    const data = await response.json();
    return data && typeof data === "object" ? normalizeOrder(data) : null;
  } catch (error) {
    return null;
  }
}

async function fetchInvoiceFromApi(orderId) {
  const session = readSession();
  if (!session || !session.token || !orderId) {
    return null;
  }
  let response;
  try {
    response = await fetch(`${API_BASE_URL}/invoices/${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${session.token}` }
    });
  } catch (error) {
    return null;
  }
  if (!response.ok) {
    return null;
  }
  try {
    const data = await response.json();
    const invoice = data && data.invoice && typeof data.invoice === "object" ? data.invoice : null;
    if (!invoice) {
      return null;
    }
    return {
      invoice,
      reconciliation: data.reconciliation || invoice.reconciliation || null
    };
  } catch (error) {
    return null;
  }
}

function findOfflineOrder(orderId) {
  const order = loadOfflineOrders().find((item) => String(item.id) === orderId);
  return order ? normalizeOrder(order) : null;
}

function buildUpiUri(amount, invoiceNumber) {
  const params = new URLSearchParams({
    pa: UPI_CONFIG.upiId,
    pn: UPI_CONFIG.payeeName,
    am: safeAmount(amount, 0).toFixed(2),
    cu: "INR",
    tn: `Invoice ${invoiceNumber}`
  });
  return `upi://pay?${params.toString()}`;
}

function numberToWordsUnder1000(num) {
  const ones = [
    "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
    "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"
  ];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const n = Number(num || 0);
  if (n < 20) {
    return ones[n];
  }
  if (n < 100) {
    return `${tens[Math.floor(n / 10)]}${n % 10 ? ` ${ones[n % 10]}` : ""}`.trim();
  }
  return `${ones[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${numberToWordsUnder1000(n % 100)}` : ""}`.trim();
}

function numberToWordsIndian(value) {
  const n = Math.floor(Number(value || 0));
  if (!n) {
    return "Zero";
  }
  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const hundred = n % 1000;
  const parts = [];
  if (crore) {
    parts.push(`${numberToWordsUnder1000(crore)} Crore`);
  }
  if (lakh) {
    parts.push(`${numberToWordsUnder1000(lakh)} Lakh`);
  }
  if (thousand) {
    parts.push(`${numberToWordsUnder1000(thousand)} Thousand`);
  }
  if (hundred) {
    parts.push(numberToWordsUnder1000(hundred));
  }
  return parts.join(" ").trim();
}

function formatAmountInWords(amount) {
  const value = Math.max(0, safeAmount(amount, 0));
  const rupees = Math.floor(value);
  const paise = Math.round((value - rupees) * 100);
  const rupeeWords = numberToWordsIndian(rupees);
  if (!paise) {
    return `Rupees ${rupeeWords} Only`;
  }
  return `Rupees ${rupeeWords} and ${numberToWordsUnder1000(paise)} Paise Only`;
}

function calculateInvoiceTaxSplit(taxAmount, sameState) {
  const numericTax = Number(taxAmount);
  if (!Number.isFinite(numericTax) || numericTax <= 0) {
    return { cgstAmount: 0, sgstAmount: 0, igstAmount: 0 };
  }
  const roundedTax = Math.round((numericTax + Number.EPSILON) * 100) / 100;
  if (!sameState) {
    return { cgstAmount: 0, sgstAmount: 0, igstAmount: roundedTax };
  }
  const totalPaise = Math.round(roundedTax * 100);
  const cgstPaise = Math.ceil(totalPaise / 2);
  const sgstPaise = totalPaise - cgstPaise;
  return {
    cgstAmount: cgstPaise / 100,
    sgstAmount: sgstPaise / 100,
    igstAmount: 0
  };
}

function canonicalInvoiceLabel(key, fallback) {
  try {
    const lang = localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en";
    const dictionary = window.EM_TRANSLATIONS && window.EM_TRANSLATIONS[lang];
    if (dictionary && typeof dictionary[key] === "string" && dictionary[key].trim()) {
      return dictionary[key];
    }
  } catch (error) {
    // Fall back to the English label below.
  }
  return fallback;
}

function renderCanonicalInvoice(invoice, order) {
  if (!invoice || typeof invoice !== "object") {
    return;
  }
  const breakdown = invoice.breakdown && typeof invoice.breakdown === "object" ? invoice.breakdown : {};
  const paiseToAmount = (value, fallback) => {
    return value !== undefined && value !== null && Number.isFinite(Number(value))
      ? Number(value) / 100
      : safeAmount(fallback, 0);
  };
  const canonicalItems = Array.isArray(invoice.items) ? invoice.items : [];
  if (invoiceNo && invoice.invoiceNumber) {
    invoiceNo.textContent = String(invoice.invoiceNumber);
  }
  if (invoiceItems && canonicalItems.length) {
    invoiceItems.innerHTML = canonicalItems.map((item, index) => {
      const line = item && typeof item === "object" ? item : {};
      const taxable = safeAmount(line.taxableValue, 0);
      const cgstAmount = safeAmount(line.cgstAmount, 0);
      const sgstAmount = safeAmount(line.sgstAmount, 0);
      const igstAmount = safeAmount(line.igstAmount, 0);
      const unitPrice = safeAmount(line.unitPrice !== undefined ? line.unitPrice : line.price, 0);
      const serialEntry = (Array.isArray(order && order.serialNumbers) ? order.serialNumbers : [])
        .find((entry) => String(entry && entry.productId || "") === String(line.productId || ""));
      const serialMarkup = serialEntry && serialEntry.serialNumber
        ? `<div class="invoice-serial" style="font-size:11px;color:#475569;margin-top:2px;">Serial / IMEI: <strong>${String(serialEntry.serialNumber).replace(/[<>&"]/g, "")}</strong></div>`
        : "";
      const safeName = String(line.name || "Item").replace(/[<>&"]/g, "");
      const safeHsn = String(line.hsnCode || "").replace(/[<>&"]/g, "");
      return `
      <tr>
        <td>${index + 1}</td>
        <td>${safeName}${serialMarkup}</td>
        <td>${safeHsn}</td>
        <td>${safeAmount(line.quantity, 1)}</td>
        <td>${money(unitPrice)}</td>
        <td>${money(taxable)}</td>
        <td>${safeAmount(line.cgstRate, 0).toFixed(2)}%</td>
        <td>${money(cgstAmount)}</td>
        <td>${safeAmount(line.sgstRate, 0).toFixed(2)}%</td>
        <td>${money(sgstAmount)}</td>
        <td>${safeAmount(line.igstRate, 0).toFixed(2)}%</td>
        <td>${money(igstAmount)}</td>
        <td>${money(safeAmount(line.total, taxable + cgstAmount + sgstAmount + igstAmount))}</td>
      </tr>
    `;
    }).join("");
  }

  const taxableValue = paiseToAmount(breakdown.taxableValuePaise, invoice.taxableValue);
  const couponDiscount = paiseToAmount(breakdown.couponDiscountPaise, invoice.couponDiscount);
  const shippingCoupon = paiseToAmount(breakdown.shippingCouponPaise, invoice.shippingCouponDiscount);
  const loyaltyDiscount = paiseToAmount(breakdown.loyaltyDiscountPaise, invoice.loyaltyDiscount);
  const coinsDiscount = paiseToAmount(breakdown.coinsDiscountPaise, invoice.coinsDiscount);
  const exchangeDiscount = paiseToAmount(breakdown.exchangeDiscountPaise, invoice.exchangeDiscount);
  const protectionTotal = paiseToAmount(breakdown.protectionPlanPaise, invoice.protectionPlanTotal);
  const shippingAmount = paiseToAmount(breakdown.shippingPaise, invoice.shipping);
  const cgstAmount = paiseToAmount(breakdown.cgstPaise, invoice.cgstTotal);
  const sgstAmount = paiseToAmount(breakdown.sgstPaise, invoice.sgstTotal);
  const igstAmount = paiseToAmount(breakdown.igstPaise, invoice.igstTotal);
  const gstAmount = paiseToAmount(breakdown.gstPaise, invoice.taxTotal !== undefined ? invoice.taxTotal : invoice.tax);
  const grandTotal = paiseToAmount(breakdown.grandTotalPaise, invoice.grandTotal !== undefined ? invoice.grandTotal : invoice.total);
  const effectiveRate = taxableValue > 0 ? (gstAmount / taxableValue) * 100 : safeAmount(invoice.gstRate, 0);
  const totalDiscount = safeAmount(invoice.discount, couponDiscount + loyaltyDiscount + coinsDiscount + exchangeDiscount);

  if (subtotalValue) subtotalValue.textContent = money(taxableValue);
  if (discountRow && discountValue) {
    discountRow.hidden = totalDiscount <= 0;
    discountValue.textContent = `-${money(totalDiscount)}`;
  }
  if (couponDiscountRow && couponDiscountValue) {
    couponDiscountRow.hidden = couponDiscount <= 0;
    couponDiscountValue.textContent = `-${money(couponDiscount)}`;
    couponDiscountRow.title = canonicalInvoiceLabel("p132_coupon_discount", "Product Coupon Discount");
  }
  if (shippingCouponRow && shippingCouponValue) {
    shippingCouponRow.hidden = shippingCoupon <= 0;
    shippingCouponValue.textContent = `-${money(shippingCoupon)}`;
    shippingCouponRow.title = canonicalInvoiceLabel("p132_shipping_coupon", "Shipping Coupon Discount");
  }
  if (couponRow && couponCodeValue) {
    const couponCode = String(invoice.couponCode || "").trim();
    couponRow.hidden = !couponCode;
    couponCodeValue.textContent = couponCode || "-";
  }
  if (loyaltyRow && loyaltyValue) {
    loyaltyRow.hidden = loyaltyDiscount <= 0;
    loyaltyValue.textContent = `-${money(loyaltyDiscount)}`;
    loyaltyRow.title = canonicalInvoiceLabel("p132_loyalty_discount", "Loyalty Points Discount");
  }
  if (coinsRow && coinsValue) {
    const coinsRedeemed = Math.max(0, safeAmount(order && order.coinsRedeemed, 0));
    coinsRow.hidden = coinsDiscount <= 0 && coinsRedeemed <= 0;
    const coinSuffix = coinsRedeemed > 0 ? ` (${coinsRedeemed.toLocaleString("en-IN")} Coins)` : "";
    coinsValue.textContent = coinsDiscount > 0 ? `-${money(coinsDiscount)}${coinSuffix}` : coinSuffix.trim();
  }
  if (exchangeRow && exchangeValue) {
    exchangeRow.hidden = exchangeDiscount <= 0;
    exchangeValue.textContent = `-${money(exchangeDiscount)}`;
    exchangeRow.title = canonicalInvoiceLabel("p132_exchange_discount", "Exchange Bonus Discount");
  }
  if (protectionPlanRow && protectionPlanValue) {
    protectionPlanRow.hidden = protectionTotal <= 0;
    protectionPlanValue.textContent = money(protectionTotal);
  }
  if (cgstValue) cgstValue.textContent = money(cgstAmount);
  if (sgstValue) sgstValue.textContent = money(sgstAmount);
  if (igstValue) igstValue.textContent = money(igstAmount);
  if (shippingValue) shippingValue.textContent = money(shippingAmount);
  if (taxValue) taxValue.textContent = money(gstAmount);
  if (totalValue) totalValue.textContent = money(grandTotal);
  if (gstRateValue) gstRateValue.textContent = `${effectiveRate.toFixed(2)}%`;
  if (amountWords) amountWords.textContent = invoice.amountInWords || formatAmountInWords(grandTotal);
  if (subtotalValue) subtotalValue.title = canonicalInvoiceLabel("p132_taxable_value", "Taxable Value");
  if (shippingValue) shippingValue.title = canonicalInvoiceLabel("p132_shipping", "Shipping");
  if (cgstValue) cgstValue.title = canonicalInvoiceLabel("p132_cgst", "CGST");
  if (sgstValue) sgstValue.title = canonicalInvoiceLabel("p132_sgst", "SGST");
  if (igstValue) igstValue.title = canonicalInvoiceLabel("p132_igst", "IGST");
  if (totalValue) totalValue.title = canonicalInvoiceLabel("p132_grand_total", "Grand Total");
  if (protectionPlanValue) protectionPlanValue.title = canonicalInvoiceLabel("p132_protection_plan", "Protection Plan");
}

function resolveInvoiceCorporateDetails(order, canonicalInvoice) {
  const canonical = canonicalInvoice && typeof canonicalInvoice === "object" ? canonicalInvoice : {};
  const buyer = canonical.buyer && typeof canonical.buyer === "object" ? canonical.buyer : {};
  const orderSource = order && typeof order === "object" ? order : {};
  const orderDetails = orderSource.corporateDetails && typeof orderSource.corporateDetails === "object"
    ? orderSource.corporateDetails
    : {};
  const creditTerms = (canonical.creditTerms && typeof canonical.creditTerms === "object" ? canonical.creditTerms : null)
    || (orderSource.creditTerms && typeof orderSource.creditTerms === "object" ? orderSource.creditTerms : null)
    || (orderDetails.creditTerms && typeof orderDetails.creditTerms === "object" ? orderDetails.creditTerms : null);
  return {
    companyName: String(buyer.companyName || orderDetails.companyName || "").trim(),
    gstin: String((buyer.gstin && buyer.gstin !== "URP" ? buyer.gstin : "") || orderDetails.gstin || "").trim(),
    billingAddress: String(buyer.billingAddress || orderDetails.billingAddress || "").trim(),
    purchaseOrderNumber: String(canonical.purchaseOrderNumber || orderSource.purchaseOrderNumber || orderDetails.poNumber || "").trim(),
    creditTerms,
    paymentTerms: String(canonical.paymentTerms || orderSource.paymentTerms || "").trim()
  };
}

function render(order, canonicalInvoice = null) {
  if (!order || typeof order !== "object") {
    return;
  }
  const profile = readProfile() || {};
  const session = readSession() || {};
  const corporateDetails = resolveInvoiceCorporateDetails(order, canonicalInvoice);
  const buyerAddress = String(profile.address || order.shippingAddress || "N/A");
  const buyerState = extractState(order.shippingAddress || profile.address || "");
  const sameState = String(buyerState).toLowerCase() === String(SELLER_INFO.state).toLowerCase();
  const shippingCoupon = SHIPPING_ONLY_COUPONS.has(String(order.couponCode || "").toUpperCase());
  const taxableValue = Math.max(0, safeAmount(order.subtotal, 0) - (shippingCoupon ? 0 : safeAmount(order.discount, 0)));
  const gstAmount = Math.max(0, safeAmount(order.tax, 0));
  const effectiveRate = taxableValue > 0 ? (gstAmount / taxableValue) * 100 : 0;
  const invoiceDateValue = new Date(order.createdAt);
  const due = addDays(order.createdAt, DEFAULT_PAYMENT_DUE_DAYS);
  const buyerGstinValue = String(corporateDetails.gstin || profile.gstin || session.gstin || "URP").trim() || "URP";
  const paymentStatus = String(order.paymentStatus || "").toLowerCase();
  const settled = ["paid", "authorized", "captured", "refund_pending", "refunded"].includes(paymentStatus);
  const paymentOpen = paymentStatus === "pending" || paymentStatus === "failed";

  invoiceNo.textContent = `INV-${String(order.id || "").slice(0, 8).toUpperCase()}`;
  orderIdValue.textContent = String(order.id || "");
  invoiceDate.textContent = invoiceDateValue.toLocaleDateString("en-IN");
  supplyDate.textContent = invoiceDateValue.toLocaleDateString("en-IN");
  dueDate.textContent = due.toLocaleDateString("en-IN");
  paymentMethod.textContent = String(order.paymentMethod || "N/A").toUpperCase();

  sellerName.textContent = SELLER_INFO.legalName;
  sellerAddress.textContent = SELLER_INFO.address;
  sellerGstin.textContent = SELLER_INFO.gstin;
  sellerPan.textContent = SELLER_INFO.pan;
  sellerState.textContent = SELLER_INFO.state;
  signSellerName.textContent = SELLER_INFO.legalName;

  if (buyerCompanyName) {
    buyerCompanyName.textContent = corporateDetails.companyName || "-";
  }
  billName.textContent = corporateDetails.companyName || profile.fullName || session.name || "Customer";
  billAddress.textContent = corporateDetails.billingAddress || buyerAddress;
  billEmail.textContent = profile.email || session.email || "N/A";
  billMobile.textContent = profile.phone || session.mobile || "N/A";
  buyerGstin.textContent = buyerGstinValue;
  if (purchaseOrderRow && purchaseOrderValue) {
    const hasPurchaseOrder = Boolean(corporateDetails.purchaseOrderNumber);
    purchaseOrderRow.hidden = !hasPurchaseOrder;
    purchaseOrderValue.textContent = hasPurchaseOrder ? corporateDetails.purchaseOrderNumber : "-";
    purchaseOrderRow.title = canonicalInvoiceLabel("p133b_purchase_order", "Purchase Order (PO)");
  }
  if (creditTermsRow && creditTermsValue) {
    const terms = corporateDetails.creditTerms;
    const hasCreditTerms = Boolean(terms && typeof terms === "object");
    creditTermsRow.hidden = !hasCreditTerms;
    if (hasCreditTerms) {
      const termDays = Number(terms.termDays || 30);
      const statusLabel = terms.requested
        ? canonicalInvoiceLabel("p133b_credit_terms_pending", "Pending approval")
        : canonicalInvoiceLabel("p133b_credit_terms_not_requested", "Not requested");
      creditTermsValue.textContent = `${termDays} days · ${statusLabel}`;
    } else {
      creditTermsValue.textContent = "-";
    }
    creditTermsRow.title = canonicalInvoiceLabel("p133b_credit_terms_label", "Credit terms");
  }
  shipAddress.textContent = order.shippingAddress || buyerAddress;
  placeOfSupply.textContent = buyerState;
  if (deliverySlotValue) {
    deliverySlotValue.textContent = order.deliverySlot?.label || "Standard delivery";
  }
  if (deliveryEtaValue) {
    const etaValue = order.estimatedDelivery
      ? formatDateTime(order.estimatedDelivery)
      : (order.deliverySlot?.eta || "Expected in 2-4 business days");
    deliveryEtaValue.textContent = etaValue;
  }
  if (trackingRefValue) {
    const courier = String(order.courierName || order.courier || "").trim();
    const awb = String(order.trackingNumber || order.awb || "").trim()
      || `TRK-${String(order.id).slice(0, 8).toUpperCase()}`;
    trackingRefValue.textContent = courier ? `${courier} - ${awb}` : awb;
  }
  if (reservationLine && reservationValue) {
    const reservationDate = order.reservationUntil ? new Date(order.reservationUntil) : null;
    const hasReservation = reservationDate && !Number.isNaN(reservationDate.getTime());
    reservationLine.hidden = !hasReservation;
    reservationValue.textContent = hasReservation ? formatDateTime(reservationDate) : "-";
  }
  if (invoiceDeliveryTimeline) {
    invoiceDeliveryTimeline.innerHTML = buildDeliveryTimeline(order).map((item) => `
      <div class="delivery-timeline-item ${item.state}">
        <span class="dot"></span>
        <div class="delivery-timeline-copy">
          <strong>${item.title}</strong>
          <small>${item.detail}</small>
          <small>${item.meta}</small>
        </div>
      </div>
    `).join("");
  }

  const invoicePickupBox = document.getElementById("invoicePickupBox");
  if (invoicePickupBox) {
    const isPickup = String(order.fulfillment || "").toLowerCase() === "pickup" || Boolean(order.pickupStoreName || order.pickup);
    invoicePickupBox.hidden = !isPickup;
    if (isPickup) {
      const pickup = order.pickup && typeof order.pickup === "object" ? order.pickup : {};
      const storeName = order.pickupStoreName || pickup.pickupStoreName || pickup.storeName || "-";
      const holdUntil = order.pickupHoldUntil || pickup.holdUntil || "";
      const holdDate = holdUntil ? new Date(holdUntil) : null;
      const pickupStoreValue = document.getElementById("pickupStoreValue");
      const pickupHoldValue = document.getElementById("pickupHoldValue");
      const pickupIdValue = document.getElementById("pickupIdValue");
      const pickupOtpValue = document.getElementById("pickupOtpValue");
      if (pickupStoreValue) pickupStoreValue.textContent = storeName;
      if (pickupHoldValue) {
        pickupHoldValue.textContent = holdDate && !Number.isNaN(holdDate.getTime())
          ? `${formatDateTime(holdDate)} (48-hour hold)`
          : "48 hours from the ready-for-pickup update";
      }
      if (pickupIdValue) {
        pickupIdValue.textContent = order.pickupGovtIdRequired || pickup.govtIdRequired
          ? "Original government photo ID is compulsory at the counter. Photo or digital copies are not accepted."
          : "Store Pickup OTP and registered mobile number. A government photo ID may be requested.";
      }
      if (pickupOtpValue) {
        pickupOtpValue.textContent = order.pickupOtpChannel
          ? `A 6-digit code was sent on ${order.pickupOtpChannel === "whatsapp" ? "WhatsApp" : order.pickupOtpChannel === "sms" ? "SMS" : "email"} to the registered contact. Never share it before collection.`
          : "A 6-digit code is sent to the registered contact before collection. Never share it before collection.";
      }
    }
  }

  const renderItems = Array.isArray(order.items)
    ? order.items.filter((item) => item && typeof item === "object")
    : [];
  const renderSubtotal = safeAmount(order.subtotal, 0);
  const renderShipping = safeAmount(order.shipping, 0);
  const renderDiscount = Math.max(0, safeAmount(order.discount, 0));
  const renderTotal = safeAmount(order.total, 0);
  const renderTaxableValue = Math.max(0, renderSubtotal - (shippingCoupon ? 0 : renderDiscount));
  const renderGstAmount = Math.max(0, safeAmount(order.tax, 0));
  const renderEffectiveRate = renderTaxableValue > 0 ? (renderGstAmount / renderTaxableValue) * 100 : 0;

  let totalCgst = 0;
  let totalSgst = 0;
  let totalIgst = 0;
  const gstRateLabel = `${renderEffectiveRate.toFixed(2)}%`;

  invoiceItems.innerHTML = renderItems.map((item, index) => {
    const itemTaxable = Math.max(0, safeAmount(item.lineTotal, 0));
    const itemRate = typeof item.gstRate === "number" && Number.isFinite(item.gstRate) ? (item.gstRate * 100) : renderEffectiveRate;
    const itemTax = renderTaxableValue > 0 ? (itemTaxable / renderTaxableValue) * renderGstAmount : (itemTaxable * itemRate / 100);
    const cgstRate = sameState ? (itemRate / 2) : 0;
    const sgstRate = sameState ? (itemRate / 2) : 0;
    const igstRate = sameState ? 0 : itemRate;
    const {
      cgstAmount: cgstAmt,
      sgstAmount: sgstAmt,
      igstAmount: igstAmt
    } = calculateInvoiceTaxSplit(itemTax, sameState);
    totalCgst += cgstAmt;
    totalSgst += sgstAmt;
    totalIgst += igstAmt;
    const serialEntry = (Array.isArray(order.serialNumbers) ? order.serialNumbers : [])
      .find((entry) => String(entry && entry.productId || "") === String(item.productId || ""));
    const serialMarkup = serialEntry && serialEntry.serialNumber
      ? `<div class="invoice-serial" style="font-size:11px;color:#475569;margin-top:2px;">Serial / IMEI: <strong>${String(serialEntry.serialNumber).replace(/[<>&"]/g, "")}</strong></div>`
      : "";
    return `
      <tr>
        <td>${index + 1}</td>
        <td>${item.name}${serialMarkup}</td>
        <td>${item.hsnSac}</td>
        <td>${item.quantity}</td>
        <td>${money(item.price)}</td>
        <td>${money(itemTaxable)}</td>
        <td>${cgstRate.toFixed(2)}%</td>
        <td>${money(cgstAmt)}</td>
        <td>${sgstRate.toFixed(2)}%</td>
        <td>${money(sgstAmt)}</td>
        <td>${igstRate.toFixed(2)}%</td>
        <td>${money(igstAmt)}</td>
        <td>${money(itemTaxable + itemTax)}</td>
      </tr>
    `;
  }).join("");

  subtotalValue.textContent = money(renderTaxableValue);
  if (discountRow && discountValue) {
    discountRow.hidden = renderDiscount <= 0;
    discountValue.textContent = `-${money(renderDiscount)}`;
  }
  if (couponRow && couponCodeValue) {
    couponRow.hidden = !order.couponCode;
    couponCodeValue.textContent = order.couponCode || "-";
  }
  if (coinsRow && coinsValue) {
    const coinsRedeemed = Math.max(0, safeAmount(order.coinsRedeemed, 0));
    const coinsDiscount = Math.max(0, safeAmount(order.coinsDiscount, 0));
    coinsRow.hidden = coinsDiscount <= 0 && coinsRedeemed <= 0;
    const coinSuffix = coinsRedeemed > 0 ? ` (${coinsRedeemed.toLocaleString("en-IN")} Coins)` : "";
    coinsValue.textContent = coinsDiscount > 0 ? `-${money(coinsDiscount)}${coinSuffix}` : coinSuffix.trim();
  }
  gstRateValue.textContent = gstRateLabel;
  cgstValue.textContent = money(totalCgst);
  sgstValue.textContent = money(totalSgst);
  igstValue.textContent = money(totalIgst);
  shippingValue.textContent = money(renderShipping);
  taxValue.textContent = money(renderGstAmount);
  totalValue.textContent = money(renderTotal);
  amountWords.textContent = formatAmountInWords(renderTotal);
  if (paymentStatus === "refunded") {
    paymentTermsLine.textContent = "Payment was refunded to the original payment method after cancellation.";
  } else if (paymentStatus === "refund_pending") {
    paymentTermsLine.textContent = "Refund initiated. Settlement will follow your payment provider timeline.";
  } else if (paymentStatus === "failed") {
    paymentTermsLine.textContent = "Payment failed. No amount was captured for this order.";
  } else if (paymentStatus === "cancelled") {
    paymentTermsLine.textContent = "Payment request closed because the order was cancelled before collection.";
  } else if (settled) {
    paymentTermsLine.textContent = corporateDetails.paymentTerms || "Payment settled successfully for this order.";
  } else if (corporateDetails.paymentTerms) {
    paymentTermsLine.textContent = corporateDetails.paymentTerms;
  } else {
    paymentTermsLine.textContent = `Payment due by ${due.toLocaleDateString("en-IN")} (Net ${DEFAULT_PAYMENT_DUE_DAYS} days).`;
  }
  if (paymentTermsLine) {
    paymentTermsLine.title = canonicalInvoiceLabel("p133b_payment_terms", "Payment terms");
  }

  if (canonicalInvoice && typeof canonicalInvoice === "object") {
    renderCanonicalInvoice(canonicalInvoice, order);
  }

  upsertInvoiceLog(order, settled ? order.createdAt : "");

  if (upiBlock) {
    upiBlock.hidden = !paymentOpen || String(order.status || "").toLowerCase() === "cancelled";
  }
  if (paymentOpen && upiQrImage && upiPayLink) {
    const upiUri = buildUpiUri(order.total, invoiceNo.textContent);
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=360x360&data=${encodeURIComponent(upiUri)}`;
    upiQrImage.src = qrUrl;
    upiIdValue.textContent = UPI_CONFIG.upiId;
    upiPayeeName.textContent = UPI_CONFIG.payeeName;
    upiAmountValue.textContent = money(order.total);
    upiPayLink.href = upiUri;
  }

  invoiceCard.hidden = false;
  if (copyLabel) {
    copyLabel.textContent = "Original for Recipient";
  }
  invoiceCard.classList.remove("duplicate-copy");
  invoiceCard.classList.toggle("same-state-tax", sameState);
  invoiceCard.classList.toggle("inter-state-tax", !sameState);
  invoiceCard.classList.toggle("payment-open", paymentOpen);
  invoiceCard.classList.toggle("payment-settled", settled);
  if (duplicateBtn) {
    duplicateBtn.textContent = "Switch to Duplicate Copy";
  }
  invoiceMessage.textContent = "";
}

function wantsPrintMode() {
  // invoice.html?orderId=<id>&print=1 opens the browser print / save-as-PDF dialog.
  const params = new URLSearchParams(window.location.search);
  const flag = String(params.get("print") || "").toLowerCase();
  return flag === "1" || flag === "true" || flag === "yes";
}

async function initInvoice() {
  const orderId = getOrderIdFromUrl();
  if (!orderId) {
    invoiceMessage.textContent = "Missing order ID.";
    return;
  }

  const order = await fetchOrderFromApi(orderId) || findOfflineOrder(orderId);
  const canonicalResponse = await fetchInvoiceFromApi(orderId);
  const canonicalInvoice = canonicalResponse && canonicalResponse.invoice ? canonicalResponse.invoice : null;
  if (!order && !canonicalInvoice) {
    invoiceMessage.textContent = "Invoice not found for this order.";
    return;
  }

  const renderableOrder = order || normalizeOrder({
    id: orderId,
    createdAt: canonicalInvoice.issuedAt,
    paymentStatus: canonicalInvoice.paymentStatus,
    status: canonicalInvoice.status,
    paymentMethod: canonicalInvoice.paymentMethod,
    shippingAddress: canonicalInvoice.shippingAddress,
    subtotal: canonicalInvoice.subtotal,
    shipping: canonicalInvoice.shipping,
    tax: canonicalInvoice.taxTotal,
    total: canonicalInvoice.total,
    discount: canonicalInvoice.discount,
    couponCode: canonicalInvoice.couponCode,
    items: Array.isArray(canonicalInvoice.items) ? canonicalInvoice.items.map((item) => ({
      productId: item.productId,
      name: item.name,
      price: item.unitPrice,
      quantity: item.quantity,
      lineTotal: item.lineTotal,
      hsnCode: item.hsnCode,
      gstRate: Number(item.gstRate) > 1 ? Number(item.gstRate) / 100 : item.gstRate
    })) : []
  });
  render(renderableOrder, canonicalInvoice);
  if (wantsPrintMode()) {
    // Give the browser one frame to paint the printable layout, then open the
    // native print / save-as-PDF dialog (Phase 81 download button contract).
    setTimeout(() => window.print(), 350);
  }
}

printBtn.addEventListener("click", () => window.print());
if (duplicateBtn) {
  duplicateBtn.addEventListener("click", () => {
    const isDuplicate = invoiceCard.classList.toggle("duplicate-copy");
    if (copyLabel) {
      copyLabel.textContent = isDuplicate ? "Duplicate for Supplier" : "Original for Recipient";
    }
    duplicateBtn.textContent = isDuplicate ? "Switch to Original Copy" : "Switch to Duplicate Copy";
  });
}
initInvoice();
