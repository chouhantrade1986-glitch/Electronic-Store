const CART_STORAGE_KEY = "electromart_cart_v1";
const CATALOG_STORAGE_KEY = "electromart_catalog_v1";
const AUTH_STORAGE_KEY = "electromart_auth_v1";
const OFFLINE_ORDERS_KEY = "electromart_offline_orders_v1";
const ORDER_NOTIFICATIONS_STORAGE_KEY = "electromart_order_notifications_v1";
const OFFLINE_DEMO_STORAGE_KEY = "electromart_allow_offline_demo";
const COUPON_STORAGE_KEY = "electromart_coupon_v1";
const DELIVERY_SLOT_STORAGE_KEY = "electromart_delivery_slot_v1";
const DELIVERY_SPEED_STORAGE_KEY = "electromart_delivery_speed_v1";
const CHECKOUT_IDEMPOTENCY_STORAGE_KEY = "electromart_checkout_idempotency_v1";
const CHECKOUT_CART_FINGERPRINT_STORAGE_KEY = "electromart_checkout_cart_fingerprint_v1";
const PENDING_GATEWAY_ORDER_STORAGE_KEY = "electromart_pending_gateway_order_v1";
const EXCHANGE_IMEI_SESSION_PREFIX = "electromart_exchange_imei_v1:";
const PAYMENT_GATEWAY_METHODS = Object.freeze(["upi", "card", "netbanking", "emi", "cod", "wallet"]);

function evaluateCheckoutPincode(pin, today = new Date()) {
  const clean = String(pin == null ? "" : pin).trim();
  if (!/^[1-9][0-9]{5}$/.test(clean)) {
    return { valid: false, serviceable: false, expressEligible: false, codEligible: false, days: 0, date: null };
  }
  const fastPrefixes = new Set(["11", "30", "38", "40", "41", "50", "56", "60", "80"]);
  const expressEligible = fastPrefixes.has(clean.slice(0, 2));
  const days = expressEligible ? 1 : 2 + (Number(clean[5]) % 3);
  const date = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  date.setDate(date.getDate() + days);
  return { valid: true, serviceable: true, expressEligible, codEligible: true, days, date };
}

function evaluatePaymentSplitReadiness({ subtotal = 0, total = 0, coins = 0, method = "", methodValid = true } = {}) {
  const supported = ["upi", "card", "netbanking", "emi", "cod", "wallet"];
  const methodKey = String(method || "").trim().toLowerCase();
  const methodSupported = supported.includes(methodKey);
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const safeTotal = Math.max(0, Number(total) || 0);
  const requestedCoins = Math.max(0, Math.floor(Number(coins) || 0));
  const maxCoins = Math.floor(safeSubtotal * 0.10);
  const coinsWithinCap = requestedCoins <= maxCoins;
  const payable = Math.max(0, safeTotal - requestedCoins);
  const valid = methodSupported && methodValid !== false && coinsWithinCap && payable >= 0;
  return {
    method: methodKey,
    methodSupported,
    methodValid: methodValid !== false,
    coinsWithinCap,
    maxCoins,
    payable,
    valid
  };
}

function evaluatePaymentGatewayReadiness(config = {}) {
  const provider = String(config && config.provider ? config.provider : "simulated").trim().toLowerCase() || "simulated";
  const keyId = String(config && config.keyId ? config.keyId : "").trim();
  const razorpayReady = provider === "razorpay" && /^rzp_(live|test)_[A-Za-z0-9]+$/.test(keyId);
  return {
    provider,
    keyIdConfigured: Boolean(keyId),
    razorpayReady,
    fallback: !razorpayReady,
    onlineReady: true,
    idempotencyReady: true
  };
}

function p100CheckoutEscape(value) {
  return String(value == null ? "" : value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[character]));
}

function p100CheckoutT(key, fallback, vars) {
  let text = "";
  try {
    text = checkoutT(key, fallback);
  } catch (error) {
    text = fallback || key;
  }
  if (!text) text = fallback || key;
  if (vars) {
    Object.keys(vars).forEach((name) => {
      text = String(text).replace(new RegExp("\\{" + name + "\\}", "g"), String(vars[name]));
    });
  }
  return text;
}

function stableStringify(value) {
  if (value === null || value === undefined) {
    return "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(",")}]`;
  }
  if (typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

function buildCartFingerprint(cartState = {}) {
  const normalizedRows = (Array.isArray(cartState.rows) ? cartState.rows : []).map((row) => ({
    id: String(row && row.id ? row.id : ""),
    productId: String(row && row.productId ? row.productId : ""),
    giftCard: row && row.giftCard ? {
      recipientName: String(row.giftCard.recipientName || ""),
      recipientEmail: String(row.giftCard.recipientEmail || ""),
      senderName: String(row.giftCard.senderName || ""),
      giftMessage: String(row.giftCard.giftMessage || ""),
      deliveryDate: String(row.giftCard.deliveryDate || "")
    } : null,
    quantity: Number(row && Number.isFinite(Number(row.quantity)) ? Number(row.quantity) : 0),
    price: Number(row && Number.isFinite(Number(row.price)) ? Number(row.price) : 0),
    name: String(row && row.name ? row.name : ""),
    protectionPlan: row && row.protectionPlan ? {
      name: String(row.protectionPlan.name || ""),
      price: Number(Number.isFinite(Number(row.protectionPlan.price)) ? Number(row.protectionPlan.price) : 0)
    } : null
  })).sort((a, b) => a.id.localeCompare(b.id));

  const normalizedExchangeQuotes = (Array.isArray(cartState.exchangeQuotes) ? cartState.exchangeQuotes : []).map((entry) => ({
    targetProductId: String(entry && entry.targetProductId ? entry.targetProductId : ""),
    quoteId: String(entry && entry.quoteId ? entry.quoteId : "")
  })).sort((a, b) => a.targetProductId.localeCompare(b.targetProductId));

  const payload = {
    rows: normalizedRows,
    paymentMethod: String(cartState.paymentMethod || ""),
    couponCode: String(cartState.couponCode || ""),
    exchangeQuotes: normalizedExchangeQuotes,
    deliverySlot: cartState.deliverySlot && typeof cartState.deliverySlot === "object" ? {
      id: String(cartState.deliverySlot.id || ""),
      eta: String(cartState.deliverySlot.eta || "")
    } : null,
    deliverySpeed: String(cartState.deliverySpeed || "standard"),
    orderSource: String(cartState.orderSource || "")
  };

  return stableStringify(payload);
}

function readCheckoutCartFingerprint() {
  try {
    const raw = localStorage.getItem(CHECKOUT_CART_FINGERPRINT_STORAGE_KEY);
    return raw ? String(raw) : "";
  } catch (error) {
    return "";
  }
}

function writeCheckoutCartFingerprint(value) {
  try {
    localStorage.setItem(CHECKOUT_CART_FINGERPRINT_STORAGE_KEY, String(value || ""));
  } catch (error) {}
}

function clearCheckoutCartFingerprint() {
  try {
    localStorage.removeItem(CHECKOUT_CART_FINGERPRINT_STORAGE_KEY);
  } catch (error) {}
}

function getCurrentCartFingerprint() {
  const rows = getCartRows();
  const exchangeSummary = getExchangeBreakdown(rows);
  const deliverySlot = getSelectedDeliverySlot();
  const pricing = getPricingBreakdown(rows);
  return buildCartFingerprint({
    rows: rows.map((row) => ({
      id: row.id,
      productId: row.productId || row.id,
      quantity: row.quantity,
      price: row.price,
      name: row.name,
      giftCard: row.giftCard || null,
      protectionPlan: row.protectionPlan || null
    })),
    paymentMethod: getSelectedPaymentMethod(),
    couponCode: pricing.coupon.code || "",
    exchangeQuotes: exchangeSummary.quotes || [],
    deliverySlot: deliverySlot || null,
    deliverySpeed: getDeliverySpeed(),
    orderSource: "checkout"
  });
}

function createCheckoutIdempotencyKey() {
  if (window.crypto && typeof window.crypto.randomUUID === "function") {
    return window.crypto.randomUUID();
  }
  return `checkout-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function rotateCheckoutIdempotencyKey() {
  const next = createCheckoutIdempotencyKey();
  checkoutIdempotencyKey = next;
  try {
    localStorage.setItem(CHECKOUT_IDEMPOTENCY_STORAGE_KEY, next);
  } catch (error) {}
  return next;
}

function resolveCheckoutIdempotencyKey() {
  try {
    const stored = localStorage.getItem(CHECKOUT_IDEMPOTENCY_STORAGE_KEY);
    if (stored) {
      return stored;
    }
    const generated = createCheckoutIdempotencyKey();
    localStorage.setItem(CHECKOUT_IDEMPOTENCY_STORAGE_KEY, generated);
    return generated;
  } catch (error) {
    return createCheckoutIdempotencyKey();
  }
}

let checkoutIdempotencyKey = resolveCheckoutIdempotencyKey();

function clearCheckoutIdempotencyKey() {
  try {
    localStorage.removeItem(CHECKOUT_IDEMPOTENCY_STORAGE_KEY);
  } catch (error) {}
}

function getActiveCheckoutIdempotencyKey() {
  const fingerprint = getCurrentCartFingerprint();
  const previousFingerprint = readCheckoutCartFingerprint();
  if (previousFingerprint && previousFingerprint !== fingerprint) {
    checkoutIdempotencyKey = rotateCheckoutIdempotencyKey();
    writeCheckoutCartFingerprint(fingerprint);
  }
  return checkoutIdempotencyKey;
}

function ensureCheckoutIdempotencyGuard() {
  const key = getActiveCheckoutIdempotencyKey() || resolveCheckoutIdempotencyKey();
  try {
    localStorage.setItem(CHECKOUT_IDEMPOTENCY_STORAGE_KEY, key);
  } catch (error) {}
  return key;
}

function resolveRenewedTaxProfile(product) {
  const searchable = `${product.category || ""} ${product.name || ""}`.toLowerCase();
  const isDisplay = /(^|\s)(tv|television|monitor|display)(\s|$)/.test(searchable);
  return isDisplay ? { hsnCode: "85287200", gstRate: 0.28 } : { hsnCode: "84713010", gstRate: 0.18 };
}

const checkoutItemsEl = document.getElementById("checkoutItems");
const summaryItemsEl = document.getElementById("summaryItems");
const subtotalEl = document.getElementById("subtotalValue");
const shippingEl = document.getElementById("shippingValue");
const taxEl = document.getElementById("taxValue");
const totalEl = document.getElementById("totalValue");
const apiStatusEl = document.getElementById("apiStatus");
const placeOrderBtn = document.getElementById("placeOrderBtn");
const fullNameEl = document.getElementById("fullName");
const mobileNoEl = document.getElementById("mobileNo");
const emailIdEl = document.getElementById("emailId");
const pinCodeEl = document.getElementById("pinCode");
const addressLineEl = document.getElementById("addressLine");
const cityNameEl = document.getElementById("cityName");
const stateNameEl = document.getElementById("stateName");
const paymentOptions = Array.from(document.querySelectorAll(".payment-option"));
const paymentMethodEls = Array.from(document.querySelectorAll("input[name='paymentMethod']"));
const walletDetails = document.getElementById("walletDetails");
const checkoutWalletBalanceBadge = document.getElementById("checkoutWalletBalanceBadge");
const checkoutWalletDetailBalance = document.getElementById("checkoutWalletDetailBalance");
const payInsufficientWarning = document.getElementById("payInsufficientWarning");
const payInsufficientMsg = document.getElementById("payInsufficientMsg");
const paymentMethodWallet = document.getElementById("paymentMethodWallet");
const checkoutGiftCardCode = document.getElementById("checkoutGiftCardCode");
const checkoutUseWalletBalance = document.getElementById("checkoutUseWalletBalance");

// Phase 71: showroom / warehouse pickup, Smart Trust Score and step-up OTP UI
const fulfillmentEls = Array.from(document.querySelectorAll("input[name='fulfillment']"));
const pickupDetailsEl = document.getElementById("pickupDetails");
const pickupStoreSelect = document.getElementById("pickupStoreSelect");
const pickupIdTypeSelect = document.getElementById("pickupIdTypeSelect");
const pickupRulesNote = document.getElementById("pickupRulesNote");
const orderOtpPanel = document.getElementById("orderOtpPanel");
const orderOtpChannel = document.getElementById("orderOtpChannel");
const orderOtpCodeInput = document.getElementById("orderOtpCode");
const orderOtpSendBtn = document.getElementById("orderOtpSendBtn");
const orderOtpStatus = document.getElementById("orderOtpStatus");
const P71_PICKUP_ID_LABELS = {
  aadhaar: "Aadhaar",
  passport: "Passport",
  driving_licence: "Driving licence",
  voter_id: "Voter ID",
  pan: "PAN card"
};
let orderOtpChallengeId = "";

function getSelectedFulfillment() {
  const selected = fulfillmentEls.find((element) => element.checked);
  return selected ? selected.value : "delivery";
}

function getCheckoutOrderTotal() {
  const rows = getCartRows();
  return Number(getPricingBreakdown(rows).total || 0);
}

function updateOrderOtpVisibility() {
  if (!orderOtpPanel) {
    return;
  }
  const method = getSelectedPaymentMethod();
  const total = getCheckoutOrderTotal();
  const needsOtp = method === "cod" || total >= 10000;
  orderOtpPanel.hidden = !needsOtp;
  if (needsOtp && orderOtpStatus && !orderOtpStatus.textContent) {
    orderOtpStatus.textContent = method === "cod"
      ? "Cash on Delivery is accepted only after a 6-digit OTP is verified."
      : "This order is ₹10,000 or more, so a 6-digit OTP is verified before it is accepted.";
  }
}

function updateFulfillmentUi() {
  const mode = getSelectedFulfillment();
  if (pickupDetailsEl) {
    pickupDetailsEl.hidden = mode !== "pickup";
  }
  fulfillmentEls.forEach((element) => {
    const label = element.closest(".payment-option");
    if (label) {
      label.classList.toggle("active", element.checked);
    }
  });
  const slotContainer = deliverySlotSelect ? deliverySlotSelect.closest(".amz-delivery-slot-container") : null;
  if (slotContainer) {
    slotContainer.style.display = mode === "pickup" ? "none" : "";
  }
  if (pickupRulesNote && mode === "pickup") {
    const total = getCheckoutOrderTotal();
    pickupRulesNote.textContent = total >= 10000
      ? "Original government photo ID is compulsory for this order. Photo or digital copies are not accepted at the counter."
      : "Bring the Store Pickup OTP and the registered mobile number. A government photo ID may be requested.";
  }
  updateOrderOtpVisibility();
}

async function requestOrderOtp() {
  const session = readSession();
  if (!session || !session.token) {
    showCheckoutToast({
      title: "Sign in required",
      message: "Sign in again to request an order verification OTP.",
      tone: "warning"
    });
    return;
  }
  const channel = String(orderOtpChannel && orderOtpChannel.value || "whatsapp");
  if (orderOtpSendBtn) {
    orderOtpSendBtn.disabled = true;
  }
  if (orderOtpStatus) {
    orderOtpStatus.textContent = `Sending the OTP on ${channel === "whatsapp" ? "WhatsApp" : channel === "sms" ? "SMS" : "email"}…`;
  }
  try {
    const payload = {
      purpose: "order",
      channel,
      orderTotal: getCheckoutOrderTotal(),
      paymentMethod: getSelectedPaymentMethod()
    };
    const result = await postAuthed("/orders/otp/request", payload, session.token);
    orderOtpChallengeId = String(result.challengeId || "");
    if (orderOtpStatus) {
      const preview = result.otpPreview ? ` Demo code: ${result.otpPreview}.` : "";
      orderOtpStatus.textContent = `${result.message || "OTP sent."} Sent to ${result.destinationMasked || "your registered contact"}.${preview}`;
    }
  } catch (error) {
    if (orderOtpStatus) {
      orderOtpStatus.textContent = error.message || "Unable to send the OTP. Try another channel.";
    }
    showCheckoutToast({
      title: "OTP not sent",
      message: error.message || "Unable to send the order verification OTP.",
      tone: "error"
    });
  } finally {
    if (orderOtpSendBtn) {
      orderOtpSendBtn.disabled = false;
    }
  }
}

function collectCorporateDetails() {
  const readValue = (id, fallback = "") => {
    const element = document.getElementById(id);
    return element && typeof element.value === "string" ? element.value.trim() || fallback : fallback;
  };
  const readChecked = (id) => {
    const element = document.getElementById(id);
    return Boolean(element && element.checked);
  };
  const companyName = readValue("b2bCompanyName");
  const gstin = readValue("b2bGstin").toUpperCase();
  const poNumber = readValue("b2bPoNumber");
  const billingAddress = readValue("b2bBillingAddress");
  const requestBulkInvoice = readChecked("b2bRequestBulkInvoice");
  const creditTermsRequested = readChecked("b2bCreditTermsRequest");
  const termDays = Number(readValue("b2bCreditTermDays", "30")) || 30;
  if (!companyName && !gstin && !poNumber && !billingAddress && !requestBulkInvoice && !creditTermsRequested) {
    return null;
  }
  return {
    companyName,
    gstin,
    poNumber,
    billingAddress,
    requestBulkInvoice,
    creditTermsRequested,
    creditTermsDays: termDays,
    ...(creditTermsRequested ? {
      creditTerms: {
        requested: true,
        termDays,
        status: "pending_approval"
      }
    } : {})
  };
}

function validateCorporateDetails(details) {
  const errorElement = document.getElementById("b2bGstinError");
  const setError = (message) => {
    if (errorElement) {
      errorElement.textContent = message || "";
    }
  };
  if (!details) {
    setError("");
    return true;
  }
  const gstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
  if (details.gstin && !gstinPattern.test(details.gstin)) {
    setError(checkoutT("p133b_gstin_invalid", "Enter a valid 15-character GSTIN, for example 27AAACA1234A1Z5."));
    return false;
  }
  if (details.requestBulkInvoice && (!details.companyName || !details.poNumber || !details.gstin || !details.billingAddress)) {
    setError("Company name, PO number, GSTIN, and billing address are required for a bulk invoice request.");
    return false;
  }
  if (details.creditTermsRequested) {
    if (!details.companyName || !details.gstin || !details.billingAddress) {
      setError("Company name, GSTIN, and billing address are required for corporate credit terms.");
      return false;
    }
    if (![15, 30, 45, 60].includes(Number(details.creditTermsDays))) {
      setError("Corporate credit terms must be 15, 30, 45 or 60 days.");
      return false;
    }
  }
  setError("");
  return true;
}

function updateCorporateCreditIndicator() {
  const requestToggle = document.getElementById("b2bCreditTermsRequest");
  const daysSelect = document.getElementById("b2bCreditTermDays");
  const indicator = document.getElementById("b2bCreditIndicator");
  const requested = Boolean(requestToggle && requestToggle.checked);
  if (daysSelect) {
    daysSelect.disabled = !requested;
  }
  if (indicator) {
    indicator.textContent = requested
      ? `${checkoutT("p133b_credit_terms_pending", "Pending approval")} (${daysSelect ? daysSelect.value : "30"} days)`
      : checkoutT("p133b_credit_terms_not_requested", "Not requested");
  }
}

function showOrderOtpPanel(message) {
  if (orderOtpPanel) {
    orderOtpPanel.hidden = false;
    orderOtpPanel.scrollIntoView({ behavior: "smooth", block: "center" });
  }
  if (orderOtpStatus && message) {
    orderOtpStatus.textContent = message;
  }
}


const PAY_BALANCE_KEY = "electromart_pay_balance_v1";
const PAY_TXNS_KEY = "electromart_pay_txns_v1";
let authoritativeWalletBalance = null;

function getWalletBalance() {
  if (Number.isFinite(authoritativeWalletBalance)) {
    return authoritativeWalletBalance;
  }
  if (apiAvailable) {
    return 0;
  }
  const stored = localStorage.getItem(PAY_BALANCE_KEY);
  if (stored !== null && !isNaN(parseFloat(stored))) {
    return parseFloat(stored);
  }
  return 2450.00;
}

function saveWalletBalance(amount) {
  localStorage.setItem(PAY_BALANCE_KEY, String(amount));
  window.dispatchEvent(new Event("electromart_pay_balance_updated"));
}

function appendWalletTransaction(txn) {
  try {
    const raw = localStorage.getItem(PAY_TXNS_KEY);
    const txns = raw ? JSON.parse(raw) : [];
    txns.unshift(txn);
    localStorage.setItem(PAY_TXNS_KEY, JSON.stringify(txns));
  } catch (e) {}
}

function syncWalletBalanceState() {
  const bal = getWalletBalance();
  const formattedBal = `₹${bal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  if (checkoutWalletBalanceBadge) {
    checkoutWalletBalanceBadge.textContent = formattedBal;
  }
  if (checkoutWalletDetailBalance) {
    checkoutWalletDetailBalance.textContent = formattedBal;
  }

  if (payInsufficientWarning) {
    payInsufficientWarning.hidden = true;
  }
}

function updateWalletBalanceFromOrder(order) {
  const balance = Number(order && order.paymentBreakdown && order.paymentBreakdown.walletBalanceRemaining);
  if (!Number.isFinite(balance) || balance < 0) {
    return;
  }
  authoritativeWalletBalance = balance;
  saveWalletBalance(balance);
  syncWalletBalanceState();
}

async function fetchAuthoritativeWalletBalance(token) {
  if (!apiAvailable) {
    return;
  }
  const apiBaseUrl = await resolveApiBaseUrl();
  const response = await fetch(`${apiBaseUrl}/gift-cards/balance`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  const data = await response.json().catch(() => ({}));
  const balance = Number(data.balance);
  if (!response.ok || !Number.isFinite(balance) || balance < 0) {
    throw new Error(data.message || "Unable to load your server-verified ElectroMart Pay balance.");
  }
  authoritativeWalletBalance = balance;
  saveWalletBalance(balance);
  syncWalletBalanceState();
}

function getMaxRedeemableLoyaltyPoints(subtotal) {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const capBySubtotal = Math.floor((safeSubtotal * LOYALTY_MAX_REDEMPTION_SUBTOTAL_SHARE) / LOYALTY_INR_PER_POINT);
  return Math.max(0, Math.min(Math.floor(Math.max(0, loyaltyBalance)), capBySubtotal));
}

function getEffectiveLoyaltyPoints(subtotal) {
  const maxPoints = getMaxRedeemableLoyaltyPoints(subtotal);
  const requested = Math.max(0, Math.floor(Number(loyaltyPointsApplied) || 0));
  const effective = Math.max(0, Math.min(requested, maxPoints));
  if (effective !== loyaltyPointsApplied) {
    loyaltyPointsApplied = effective;
  }
  return effective;
}

async function fetchAuthoritativeLoyaltyBalance(token) {
  if (!apiAvailable || !token) {
    return;
  }
  const apiBaseUrl = await resolveApiBaseUrl();
  const response = await fetch(`${apiBaseUrl}/loyalty/balance`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  const balance = Number(data.balance);
  if (!response.ok || !Number.isFinite(balance) || balance < 0) {
    throw new Error(data.message || "Unable to load your ElectroMart loyalty points balance.");
  }
  loyaltyBalance = Math.floor(balance);
  loyaltyBalanceLoaded = true;
  renderLoyaltyUi();
}

function renderLoyaltyUi(breakdownOverride) {
  const breakdown = breakdownOverride || getPricingBreakdown(currentCheckoutRows);
  const maxPoints = getMaxRedeemableLoyaltyPoints(breakdown.subtotal);
  const applied = Number(breakdown.loyaltyPoints || 0);
  if (loyaltyBalanceValue) {
    loyaltyBalanceValue.textContent = String(Math.max(0, Math.floor(loyaltyBalance)));
  }
  if (applyLoyaltyBtn) {
    applyLoyaltyBtn.disabled = !loyaltyBalanceLoaded || (maxPoints <= 0 && applied <= 0);
    applyLoyaltyBtn.textContent = applied > 0
      ? checkoutT("p85_remove_points", "Remove Points")
      : checkoutT("p85_redeem_points", "Redeem Points");
    applyLoyaltyBtn.setAttribute("aria-pressed", applied > 0 ? "true" : "false");
  }
  if (loyaltyRedeemMessage) {
    if (applied > 0) {
      loyaltyRedeemMessage.textContent = checkoutT("p85_loyalty_applied_msg", "{x} loyalty points applied. You save {y}.")
        .replace("{x}", String(applied))
        .replace("{y}", money(applied * LOYALTY_INR_PER_POINT));
    } else if (!loyaltyBalanceLoaded) {
      loyaltyRedeemMessage.textContent = checkoutT("p85_loyalty_unavailable_msg", "Loyalty points are temporarily unavailable.");
    } else if (loyaltyBalance <= 0) {
      loyaltyRedeemMessage.textContent = checkoutT("p85_loyalty_no_balance_msg", "Earn loyalty points on delivered orders to redeem them here.");
    } else if (maxPoints <= 0) {
      loyaltyRedeemMessage.textContent = checkoutT("p85_loyalty_earn_note", "Earn 1 point for every \u20B9100 of delivered order value.");
    } else {
      loyaltyRedeemMessage.textContent = checkoutT("p85_loyalty_max_msg", "You can redeem up to {x} points (20% of the order subtotal).")
        .replace("{x}", String(maxPoints));
    }
  }
}

// Phase 99: ElectroMart Coins redemption (1 Coin = Rs 1, capped at 10% of subtotal)
function getMaxRedeemableCoins(subtotal) {
  const safeSubtotal = Math.max(0, Number(subtotal) || 0);
  const capBySubtotal = Math.floor((safeSubtotal * COINS_MAX_REDEMPTION_SUBTOTAL_SHARE) / COINS_INR_PER_COIN);
  return Math.max(0, Math.min(Math.floor(Math.max(0, coinsBalance)), capBySubtotal));
}

function getEffectiveCoins(subtotal) {
  if (!redeemCoinsEnabled) {
    coinsApplied = 0;
    return 0;
  }
  const maxCoins = getMaxRedeemableCoins(subtotal);
  const requested = Math.max(0, Math.floor(Number(coinsApplied) || 0));
  const effective = Math.max(0, Math.min(requested, maxCoins));
  if (effective !== coinsApplied) {
    coinsApplied = effective;
  }
  return effective;
}

async function fetchAuthoritativeCoinsBalance(token) {
  if (!apiAvailable || !token) {
    return;
  }
  const apiBaseUrl = await resolveApiBaseUrl();
  const response = await fetch(`${apiBaseUrl}/coins/balance`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store"
  });
  const data = await response.json().catch(() => ({}));
  const balance = Number(data.balance);
  if (!response.ok || !Number.isFinite(balance) || balance < 0) {
    throw new Error(data.message || "Unable to load your ElectroMart Coins balance.");
  }
  coinsBalance = Math.floor(balance);
  coinsBalanceLoaded = true;
  renderCoinsUi();
}

function renderCoinsUi(breakdownOverride) {
  const breakdown = breakdownOverride || getPricingBreakdown(currentCheckoutRows);
  const maxCoins = getMaxRedeemableCoins(breakdown.subtotal);
  const applied = Number(breakdown.coins || 0);
  if (coinsBalanceValue) {
    coinsBalanceValue.textContent = String(Math.max(0, Math.floor(coinsBalance)));
  }
  if (redeemCoinsToggle) {
    redeemCoinsToggle.checked = Boolean(redeemCoinsEnabled);
    redeemCoinsToggle.disabled = !coinsBalanceLoaded || (maxCoins <= 0 && applied <= 0);
    redeemCoinsToggle.setAttribute("aria-checked", redeemCoinsToggle.checked ? "true" : "false");
  }
  if (coinsInputRow) {
    coinsInputRow.hidden = !redeemCoinsEnabled;
  }
  if (coinsRedeemInput) {
    coinsRedeemInput.max = String(maxCoins);
    coinsRedeemInput.disabled = !coinsBalanceLoaded || maxCoins <= 0;
    if (document.activeElement !== coinsRedeemInput || String(coinsRedeemInput.value) !== String(applied)) {
      coinsRedeemInput.value = String(applied);
    }
  }
  if (coinsMaxHint) {
    coinsMaxHint.textContent = checkoutT("p99_coins_max_hint", "Up to {x} Coins (10% of subtotal)")
      .replace("{x}", String(maxCoins));
  }
  if (coinsRedeemMessage) {
    if (applied > 0) {
      coinsRedeemMessage.textContent = checkoutT("p99_coins_applied_msg", "{x} ElectroMart Coins applied. You save {y}.")
        .replace("{x}", String(applied))
        .replace("{y}", money(applied * COINS_INR_PER_COIN));
    } else if (!coinsBalanceLoaded) {
      coinsRedeemMessage.textContent = checkoutT("p99_coins_unavailable_msg", "ElectroMart Coins are temporarily unavailable.");
    } else if (coinsBalance <= 0) {
      coinsRedeemMessage.textContent = checkoutT("p99_coins_no_balance_msg", "Earn 2% back in ElectroMart Coins on delivered orders.");
    } else if (maxCoins <= 0) {
      coinsRedeemMessage.textContent = checkoutT("p99_coins_earn_note", "Earn 2% back in ElectroMart Coins on delivered orders. 1 Coin = \u20B91.");
    } else {
      coinsRedeemMessage.textContent = checkoutT("p99_coins_max_msg", "You can redeem up to {x} Coins (10% of the order subtotal).")
        .replace("{x}", String(maxCoins));
    }
  }
}

const upiDetails = document.getElementById("upiDetails");
const cardDetails = document.getElementById("cardDetails");
const netbankingDetails = document.getElementById("netbankingDetails");
const codDetails = document.getElementById("codDetails");
  // Phase 44: EMI plan details
  const emiDetails = document.getElementById("emiPaymentSection");
  const emiBankEl = document.getElementById("emiBankSelect");
  const emiTenureEl = document.getElementById("emiTenureSelect");
  const emiSummaryEl = document.getElementById("emiCheckoutSummary");
const upiIdEl = document.getElementById("upiId");
const cardNameEl = document.getElementById("cardName");
const cardNumberEl = document.getElementById("cardNumber");
const cardExpiryEl = document.getElementById("cardExpiry");
const cardCvvEl = document.getElementById("cardCvv");
const bankNameEl = document.getElementById("bankName");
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
// Phase 85: loyalty points widget + summary row
const checkoutLoyaltyBox = document.getElementById("checkoutLoyaltyBox");
const loyaltyBalancePill = document.getElementById("loyaltyBalancePill");
const loyaltyBalanceValue = document.getElementById("loyaltyBalanceValue");
const applyLoyaltyBtn = document.getElementById("applyLoyaltyBtn");
const loyaltyRedeemMessage = document.getElementById("loyaltyRedeemMessage");
const loyaltyDiscountRow = document.getElementById("loyaltyDiscountRow");
const loyaltyDiscountValue = document.getElementById("loyaltyDiscountValue");
// Phase 99: ElectroMart Coins widget + summary row
const checkoutCoinsBox = document.getElementById("checkoutCoinsBox");
const coinsBalancePill = document.getElementById("coinsBalancePill");
const coinsBalanceValue = document.getElementById("coinsBalanceValue");
const redeemCoinsToggle = document.getElementById("redeemCoinsToggle");
const coinsInputRow = document.getElementById("coinsInputRow");
const coinsRedeemInput = document.getElementById("coinsRedeemInput");
const coinsMaxHint = document.getElementById("coinsMaxHint");
const coinsRedeemMessage = document.getElementById("coinsRedeemMessage");
const coinsDiscountRow = document.getElementById("coinsDiscountRow");
const coinsDiscountValue = document.getElementById("coinsDiscountValue");
const deliverySlotSelect = document.getElementById("deliverySlotSelect");
const deliverySlotHelp = document.getElementById("deliverySlotHelp");
const reservationMessage = document.getElementById("reservationMessage");
const gatewayBanner = document.getElementById("gatewayBanner");
const gatewayTitle = document.getElementById("gatewayTitle");
const gatewayDescription = document.getElementById("gatewayDescription");
const gatewaySummaryNote = document.getElementById("gatewaySummaryNote");
const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 2
});
const CHECKOUT_TOAST_STACK_ID = "checkoutToastStack";

let productMap = new Map();
let resolvedApiBaseUrl = "";
let apiResolvePromise = null;
let apiAvailable = false;
let currentCheckoutRows = [];
let razorpayScriptPromise = null;
let pendingGatewayOrderContext = null;
let paymentGatewayProvider = "simulated";
let paymentGatewayLabel = "Built-in payment flow";
let paymentGatewayKeyId = "";
// Phase 85: server-authoritative loyalty balance and current redemption
const LOYALTY_MAX_REDEMPTION_SUBTOTAL_SHARE = 0.20;
const LOYALTY_INR_PER_POINT = 1;
let loyaltyBalance = 0;
let loyaltyPointsApplied = 0;
let loyaltyBalanceLoaded = false;
// Phase 99: server-authoritative ElectroMart Coins balance and redemption
const COINS_MAX_REDEMPTION_SUBTOTAL_SHARE = 0.10;
const COINS_INR_PER_COIN = 1;
let coinsBalance = 0;
let coinsApplied = 0;
let coinsBalanceLoaded = false;
let redeemCoinsEnabled = false;
const fallbackCatalogImage = "https://images.unsplash.com/photo-1498049794561-7780e7231661?auto=format&fit=crop&w=900&q=80";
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
  },
  /* Phase 109 store campaign fallbacks (server remains authoritative). */
  ELECTRO10: {
    type: "percent",
    value: 10,
    minSubtotal: 999,
    maxDiscount: 500,
    label: "10% off up to ₹500"
  },
  FESTIVE500: {
    type: "flat",
    value: 500,
    minSubtotal: 4999,
    label: "₹500 off on orders above ₹4,999"
  }
};

/* ==========================================================================
   Phase 109 — server store policy + COD guardrail
   ========================================================================== */
const STORE_POLICY_STORAGE_KEY = "electromart_checkout_store_policy_v1";
const DEFAULT_STORE_POLICY = Object.freeze({
  freeShippingThreshold: 499,
  standardShippingFee: 40,
  expressShippingFee: 99,
  returnWindowDays: 7,
  codEnabled: true,
  codMaxAmount: 50000,
  autoApplyEnabled: false,
  autoApplyCoupon: "",
  stackingEnabled: true,
  campaigns: []
});
let storePolicyCache = null;

function normalizeStorePolicy(input) {
  const src = input && typeof input === "object" ? input : {};
  const boolOr = (value, fallback) => {
    if (value === true || value === "true") return true;
    if (value === false || value === "false") return false;
    return fallback;
  };
  const numOr = (value, fallback) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
  };
  return {
    freeShippingThreshold: numOr(src.freeShippingThreshold, DEFAULT_STORE_POLICY.freeShippingThreshold),
    standardShippingFee: numOr(src.standardShippingFee, DEFAULT_STORE_POLICY.standardShippingFee),
    expressShippingFee: numOr(src.expressShippingFee, DEFAULT_STORE_POLICY.expressShippingFee),
    returnWindowDays: Math.max(1, Math.floor(numOr(src.returnWindowDays, DEFAULT_STORE_POLICY.returnWindowDays))),
    codEnabled: boolOr(src.codEnabled, DEFAULT_STORE_POLICY.codEnabled),
    codMaxAmount: numOr(src.codMaxAmount, DEFAULT_STORE_POLICY.codMaxAmount),
    autoApplyEnabled: boolOr(src.autoApplyEnabled, DEFAULT_STORE_POLICY.autoApplyEnabled),
    autoApplyCoupon: String(src.autoApplyCoupon || "").trim().toUpperCase(),
    stackingEnabled: boolOr(src.stackingEnabled, DEFAULT_STORE_POLICY.stackingEnabled),
    campaigns: Array.isArray(src.campaigns)
      ? src.campaigns.map((entry) => ({
          code: String(entry && entry.code || "").toUpperCase(),
          enabled: !(entry && entry.enabled === false)
        })).filter((entry) => entry.code)
      : []
  };
}

function getStorePolicy() {
  if (storePolicyCache) return storePolicyCache;
  try {
    const raw = localStorage.getItem(STORE_POLICY_STORAGE_KEY);
    if (raw) {
      storePolicyCache = normalizeStorePolicy(JSON.parse(raw));
      return storePolicyCache;
    }
  } catch (error) {}
  storePolicyCache = normalizeStorePolicy(DEFAULT_STORE_POLICY);
  return storePolicyCache;
}

function saveStorePolicyCache(policy) {
  storePolicyCache = normalizeStorePolicy(policy);
  try {
    localStorage.setItem(STORE_POLICY_STORAGE_KEY, JSON.stringify(storePolicyCache));
  } catch (error) {}
  return storePolicyCache;
}

function evaluateCodAvailability(total, policy) {
  const safePolicy = normalizeStorePolicy(policy || getStorePolicy());
  const safeTotal = Math.max(0, Number(total) || 0);
  const codEnabled = safePolicy.codEnabled !== false;
  const hasLimit = Number(safePolicy.codMaxAmount) > 0;
  const overLimit = hasLimit && safeTotal > Number(safePolicy.codMaxAmount);
  return {
    available: codEnabled && !overLimit,
    codEnabled,
    overLimit,
    codMaxAmount: hasLimit ? Number(safePolicy.codMaxAmount) : 0,
    reason: !codEnabled ? "cod_disabled" : overLimit ? "cod_limit" : ""
  };
}

async function fetchStoreSettings() {
  let apiBase = "";
  try {
    apiBase = await resolveApiBaseUrl();
  } catch (error) {
    return getStorePolicy();
  }
  try {
    const response = await fetch(`${apiBase}/settings`, {
      headers: { Accept: "application/json" }
    });
    if (!response || !response.ok) return getStorePolicy();
    const data = await response.json().catch(() => null);
    if (data && data.ok && data.storeSettings) {
      return saveStorePolicyCache(data.storeSettings);
    }
  } catch (error) {
    // Keep the cached/default policy offline.
  }
  return getStorePolicy();
}

function isOfflineDemoEnabled() {
  if (window.ELECTROMART_ALLOW_OFFLINE_DEMO === true) {
    return true;
  }
  try {
    const raw = String(localStorage.getItem(OFFLINE_DEMO_STORAGE_KEY) || "").trim().toLowerCase();
    return ["1", "true", "yes", "on", "enabled"].includes(raw);
  } catch (error) {
    return false;
  }
}

function getOfflineDemoHelpText() {
  return `Start backend on port 4000, or explicitly enable local demo mode with localStorage key "${OFFLINE_DEMO_STORAGE_KEY}".`;
}

function ensureCheckoutToastStack() {
  const existing = document.getElementById(CHECKOUT_TOAST_STACK_ID);
  if (existing) {
    return existing;
  }
  const stack = document.createElement("section");
  stack.id = CHECKOUT_TOAST_STACK_ID;
  stack.className = "em-toast-stack";
  stack.setAttribute("aria-live", "polite");
  stack.setAttribute("aria-atomic", "false");
  document.body.appendChild(stack);
  return stack;
}

function showCheckoutToast({ title = "", message = "", tone = "info", timeoutMs = 4200 } = {}) {
  const safeMessage = String(message || "").trim();
  if (!safeMessage) {
    return;
  }
  const stack = ensureCheckoutToastStack();
  const safeTone = ["success", "error", "warning", "info"].includes(String(tone || "").trim().toLowerCase())
    ? String(tone || "info").trim().toLowerCase()
    : "info";
  const toast = document.createElement("article");
  toast.className = `em-toast ${safeTone}`;

  if (title) {
    const heading = document.createElement("strong");
    heading.className = "em-toast-title";
    heading.textContent = String(title).trim();
    toast.appendChild(heading);
  }

  const body = document.createElement("p");
  body.className = "em-toast-message";
  body.textContent = safeMessage;
  toast.appendChild(body);

  const close = document.createElement("button");
  close.type = "button";
  close.className = "em-toast-close";
  close.textContent = "Dismiss";
  close.addEventListener("click", () => {
    toast.remove();
  });
  toast.appendChild(close);

  stack.appendChild(toast);
  window.setTimeout(() => {
    toast.remove();
  }, Math.max(1200, Number(timeoutMs || 0)));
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

function saveDeliverySlotState(state) {
  try {
    localStorage.setItem(DELIVERY_SLOT_STORAGE_KEY, JSON.stringify(state));
  } catch (error) {
    return;
  }
}

function getDeliverySpeed() {
  try {
    const raw = localStorage.getItem(DELIVERY_SPEED_STORAGE_KEY);
    return raw === "express" ? "express" : "standard";
  } catch (error) {
    return "standard";
  }
}

function saveDeliverySpeed(speed) {
  try {
    localStorage.setItem(DELIVERY_SPEED_STORAGE_KEY, speed === "express" ? "express" : "standard");
  } catch (error) {
    return;
  }
}

function syncDeliverySpeedUI(speed) {
  const chosen = speed === "express" ? "express" : "standard";
  document.querySelectorAll('input[name="deliverySpeed"]').forEach((input) => {
    input.checked = input.value === chosen;
    const card = input.closest(".amz-delivery-speed-card");
    if (card) card.classList.toggle("selected", input.checked);
  });
}

function checkoutT(key, fallback) {
  const lang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const dict = window.EM_TRANSLATIONS?.[lang] || window.EM_TRANSLATIONS?.en || {};
  return dict[key] || fallback;
}

function renderInstrumentChips() {
  const chipCoupon = document.getElementById("instrumentChipCoupon");
  const chipGift = document.getElementById("instrumentChipGiftCard");
  const chipWallet = document.getElementById("instrumentChipWallet");
  const chipEmpty = document.getElementById("instrumentChipEmpty");
  if (!chipCoupon || !chipGift || !chipWallet || !chipEmpty) return;

  let visible = 0;

  const coupon = typeof loadCouponState === "function" ? loadCouponState() : null;
  if (coupon && coupon.code) {
    chipCoupon.hidden = false;
    chipCoupon.textContent = `${checkoutT("p61_instrument_coupon", "Coupon")}: ${coupon.code}`;
    visible += 1;
  } else {
    chipCoupon.hidden = true;
  }

  const giftInput = document.getElementById("checkoutGiftCardCode");
  const giftCode = String(giftInput?.value || "").trim();
  if (giftCode) {
    chipGift.hidden = false;
    chipGift.textContent = `${checkoutT("p61_instrument_gift_card", "Gift Card")}: ••••${giftCode.slice(-4)}`;
    visible += 1;
  } else {
    chipGift.hidden = true;
  }

  const walletToggle = document.getElementById("checkoutUseWalletBalance");
  const walletRadio = document.getElementById("paymentMethodWallet");
  const walletActive = Boolean((walletToggle && walletToggle.checked) || (walletRadio && walletRadio.checked));
  if (walletActive) {
    const balanceText = document.getElementById("checkoutWalletBalanceBadge")?.textContent?.trim() || "";
    chipWallet.hidden = false;
    chipWallet.textContent = `${checkoutT("p61_instrument_wallet", "ElectroMart Pay")}${balanceText ? `: ${balanceText}` : ""}`;
    visible += 1;
  } else {
    chipWallet.hidden = true;
  }

  chipEmpty.hidden = visible > 0;
}
const staticCatalog = [
  { id: "1", name: "AstraBook Pro 14", price: 999, image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80" },
  { id: "2", name: "Nimbus Phone X", price: 749, image: "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=900&q=80" },
  { id: "3", name: "Pulse ANC Headphones", price: 179, image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=900&q=80" },
  { id: "4", name: "4K Smart Television", price: 699, image: "https://images.unsplash.com/photo-1593784991095-a205069470b6?auto=format&fit=crop&w=900&q=80" },
  { id: "5", name: "Orbit Mechanical Keyboard", price: 109, image: "https://images.unsplash.com/photo-1618384887929-16ec33fab9ef?auto=format&fit=crop&w=900&q=80" },
  { id: "6", name: "ZenPad Tablet 11", price: 529, image: "https://images.unsplash.com/photo-1544244015-0df4b3ffc6b0?auto=format&fit=crop&w=900&q=80" },
  { id: "7", name: "Vector Gaming Laptop", price: 1299, image: "https://images.unsplash.com/photo-1603302576837-37561b2e2302?auto=format&fit=crop&w=900&q=80" },
  { id: "8", name: "Echo Smart Speaker", price: 89, image: "https://images.unsplash.com/photo-1589003077984-894e133dabab?auto=format&fit=crop&w=900&q=80" },
  { id: "9", name: "Office Laptop Bundle (10 Units)", price: 8690, image: "https://images.unsplash.com/photo-1496181133206-80ce9b88a853?auto=format&fit=crop&w=900&q=80" },
  { id: "10", name: "Retail Smartphone Pack (25 Units)", price: 15499, image: "https://images.unsplash.com/photo-1598327105666-5b89351aff97?auto=format&fit=crop&w=900&q=80" },
  { id: "11", name: "Corporate Headset Case (50 Units)", price: 5399, image: "https://images.unsplash.com/photo-1583394838336-acd977736f90?auto=format&fit=crop&w=900&q=80" },
  { id: "12", name: "Accessory Mix Carton (100 Units)", price: 4299, image: "https://images.unsplash.com/photo-1585386959984-a4155224a1ad?auto=format&fit=crop&w=900&q=80" },
  { id: "101", name: "Titan Office Tower i5", price: 899, image: "https://images.unsplash.com/photo-1591488320449-011701bb6704?auto=format&fit=crop&w=900&q=80" },
  { id: "102", name: "Vortex Gaming Rig Ryzen 7", price: 1699, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: "103", name: "Creator Studio Workstation", price: 1999, image: "https://images.unsplash.com/photo-1593640495253-23196b27a87f?auto=format&fit=crop&w=900&q=80" },
  { id: "104", name: "Business Desktop Bundle (5 Units)", price: 4299, image: "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=900&q=80" },
  { id: "105", name: "Retail Gaming Pack (3 Units)", price: 4799, image: "https://images.unsplash.com/photo-1547082299-de196ea013d6?auto=format&fit=crop&w=900&q=80" },
  { id: "201", name: "Epson EcoTank L3250", price: 15999, image: "https://images.unsplash.com/photo-1612817159949-195b6eb9e31a?auto=format&fit=crop&w=900&q=80" },
  { id: "202", name: "HP LaserJet Pro MFP 4104", price: 28999, image: "https://images.unsplash.com/photo-1622434641406-a158123450f9?auto=format&fit=crop&w=900&q=80" },
  { id: "203", name: "Canon PIXMA G3770 All-in-One", price: 18499, image: "https://images.unsplash.com/photo-1612815154858-60aa4c59eaa6?auto=format&fit=crop&w=900&q=80" },
  { id: "204", name: "Brother HL-L5100DN Office Pack (5 Units)", price: 124999, image: "https://images.unsplash.com/photo-1612810806695-30f7a8258391?auto=format&fit=crop&w=900&q=80" },
  { id: "205", name: "Zebra ZD230 Thermal Label Printer", price: 47999, image: "https://images.unsplash.com/photo-1622434641406-a158123450f9?auto=format&fit=crop&w=900&q=80" },
  { id: "4101", name: "CoreLite Barebone Kit", price: 299, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: "4102", name: "Business Mini Barebone", price: 999, image: "https://images.unsplash.com/photo-1593640495253-23196b27a87f?auto=format&fit=crop&w=900&q=80" },
  { id: "4103", name: "Gaming Barebone Tower", price: 459, image: "https://images.unsplash.com/photo-1547082299-de196ea013d6?auto=format&fit=crop&w=900&q=80" },
  { id: "4201", name: "Dell OptiFlex i5", price: 749, image: "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=900&q=80" },
  { id: "4202", name: "HP ProDesk Fleet", price: 3399, image: "https://images.unsplash.com/photo-1591488320449-011701bb6704?auto=format&fit=crop&w=900&q=80" },
  { id: "4203", name: "Lenovo ThinkCentre", price: 829, image: "https://images.unsplash.com/photo-1587831990711-23ca6441447b?auto=format&fit=crop&w=900&q=80" },
  { id: "4301", name: "Intel Core i5 14400F", price: 219, image: "https://images.unsplash.com/photo-1555617981-dac3880eac6e?auto=format&fit=crop&w=900&q=80" },
  { id: "4302", name: "AMD Ryzen 7 7800X3D", price: 399, image: "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80" },
  { id: "4303", name: "Intel Core i7 Business Pack", price: 1899, image: "https://images.unsplash.com/photo-1587202372583-49330a15584d?auto=format&fit=crop&w=900&q=80" },
  { id: "4401", name: "Tower Air Cooler 120mm", price: 49, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: "4402", name: "240mm AIO Liquid Cooler", price: 119, image: "https://images.unsplash.com/photo-1547082299-de196ea013d6?auto=format&fit=crop&w=900&q=80" },
  { id: "4403", name: "Workstation Cooling Pack", price: 499, image: "https://images.unsplash.com/photo-1593640495253-23196b27a87f?auto=format&fit=crop&w=900&q=80" },
  { id: "4501", name: "B760 DDR5 Motherboard", price: 179, image: "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80" },
  { id: "4502", name: "B650 AM5 Motherboard", price: 189, image: "https://images.unsplash.com/photo-1563770660941-10a6360765b5?auto=format&fit=crop&w=900&q=80" },
  { id: "4503", name: "Corporate Board Bundle", price: 1299, image: "https://images.unsplash.com/photo-1587202372716-70f0f6adf6ec?auto=format&fit=crop&w=900&q=80" },
  { id: "4601", name: "16GB DDR5 Kit", price: 69, image: "https://images.unsplash.com/photo-1562976540-1502c2145186?auto=format&fit=crop&w=900&q=80" },
  { id: "4602", name: "32GB DDR5 Kit", price: 129, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: "4603", name: "Enterprise RAM Pack", price: 999, image: "https://images.unsplash.com/photo-1587202372583-49330a15584d?auto=format&fit=crop&w=900&q=80" },
  { id: "4701", name: "NVIDIA RTX 4060", price: 329, image: "https://images.unsplash.com/photo-1591405351990-4726e331f141?auto=format&fit=crop&w=900&q=80" },
  { id: "4702", name: "AMD RX 7800 XT", price: 519, image: "https://images.unsplash.com/photo-1587202372716-70f0f6adf6ec?auto=format&fit=crop&w=900&q=80" },
  { id: "4703", name: "GPU Retail Bundle", price: 3999, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: "4801", name: "ATX Airflow Cabinet", price: 99, image: "https://images.unsplash.com/photo-1547082299-de196ea013d6?auto=format&fit=crop&w=900&q=80" },
  { id: "4802", name: "mATX Compact Cabinet", price: 79, image: "https://images.unsplash.com/photo-1593640495253-23196b27a87f?auto=format&fit=crop&w=900&q=80" },
  { id: "4803", name: "System Integrator Cabinet Pack", price: 699, image: "https://images.unsplash.com/photo-1587202372583-49330a15584d?auto=format&fit=crop&w=900&q=80" },
  { id: "4901", name: "120mm ARGB Fan", price: 19, image: "https://images.unsplash.com/photo-1587202372716-70f0f6adf6ec?auto=format&fit=crop&w=900&q=80" },
  { id: "4902", name: "140mm High Airflow Fan", price: 29, image: "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80" },
  { id: "4903", name: "Cooling Fan Bulk Kit", price: 249, image: "https://images.unsplash.com/photo-1591488320449-011701bb6704?auto=format&fit=crop&w=900&q=80" },
  { id: "5001", name: "650W 80+ Gold PSU", price: 99, image: "https://images.unsplash.com/photo-1587202372775-e229f172b9d7?auto=format&fit=crop&w=900&q=80" },
  { id: "5002", name: "850W 80+ Platinum PSU", price: 179, image: "https://images.unsplash.com/photo-1547082299-de196ea013d6?auto=format&fit=crop&w=900&q=80" },
  { id: "5003", name: "SMPS Business Pack", price: 1299, image: "https://images.unsplash.com/photo-1593640495253-23196b27a87f?auto=format&fit=crop&w=900&q=80" },
  { id: "5101", name: "Line Interactive UPS 1kVA", price: 139, image: "https://images.unsplash.com/photo-1587202372716-70f0f6adf6ec?auto=format&fit=crop&w=900&q=80" },
  { id: "5102", name: "UPS Replacement Battery", price: 89, image: "https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=900&q=80" },
  { id: "5103", name: "Enterprise UPS Pack", price: 1599, image: "https://images.unsplash.com/photo-1587202372583-49330a15584d?auto=format&fit=crop&w=900&q=80" }
];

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
    // Phase 82: completing or emptying the cart clears the recovery banner.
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

function upsertCatalogEntries(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return;
  }
  const next = loadCatalogMap();
  entries.forEach((entry) => {
    const id = String(entry && entry.id ? entry.id : "").trim();
    if (!id) {
      return;
    }
    next[id] = {
      id,
      name: entry.name || `Product #${id}`,
      price: Number(entry.price || 0),
      image: entry.image || fallbackCatalogImage
    };
  });
  saveCatalogMap(next);
}

function removeCartEntries(productIds = []) {
  const cartMap = loadCartMap();
  let changed = false;
  (Array.isArray(productIds) ? productIds : []).forEach((productId) => {
    const key = String(productId || "").trim();
    if (!key || !(key in cartMap)) {
      return;
    }
    delete cartMap[key];
    changed = true;
  });
  if (changed) {
    saveCartMap(cartMap);
  }
}

function removeCatalogEntries(productIds = []) {
  const catalogMap = loadCatalogMap();
  let changed = false;
  (Array.isArray(productIds) ? productIds : []).forEach((productId) => {
    const key = String(productId || "").trim();
    if (!key || !(key in catalogMap)) {
      return;
    }
    delete catalogMap[key];
    changed = true;
  });
  if (changed) {
    saveCatalogMap(catalogMap);
  }
}

function getCatalogLabel(productId) {
  const key = String(productId || "").trim();
  if (!key) {
    return "This item";
  }
  const catalogMap = loadCatalogMap();
  if (catalogMap[key] && catalogMap[key].name) {
    return String(catalogMap[key].name);
  }
  return `Product ${key}`;
}

function formatRemovedItemsMessage(productIds = []) {
  const labels = (Array.isArray(productIds) ? productIds : [])
    .map((productId) => getCatalogLabel(productId))
    .filter(Boolean);
  if (labels.length === 0) {
    return "One or more unavailable items were removed from your cart. Review your order summary and try again.";
  }
  if (labels.length === 1) {
    return `${labels[0]} is no longer available and was removed from your cart. Review your order summary and try again.`;
  }
  return `${labels.length} unavailable items were removed from your cart. Review your order summary and try again.`;
}

function syncUnavailableCartItems(validIds) {
  const safeValidIds = validIds instanceof Set ? validIds : new Set();
  if (safeValidIds.size === 0) {
    return [];
  }
  const cachedCatalog = loadCatalogMap();
  const staleIds = Object.keys(loadCartMap()).filter((productId) => {
    const key = String(productId || "").trim();
    return !safeValidIds.has(key) && !(cachedCatalog[key] && cachedCatalog[key].isGiftCard);
  });
  if (!staleIds.length) {
    return [];
  }
  removeCartEntries(staleIds);
  removeCatalogEntries(staleIds);
  return staleIds;
}

function extractMissingProductIdsFromError(error) {
  const message = String(error && error.message ? error.message : "").trim();
  const match = message.match(/Product\s+([A-Za-z0-9-]+)\s+was not found\.?/i);
  if (!match || !match[1]) {
    return [];
  }
  return [String(match[1]).trim()];
}

function refreshCheckoutState() {
  const rows = getCartRows();
  renderCheckoutItems(rows);
  renderSummary(rows);
  syncWalletBalanceState();
  return rows;
}

function setApiStatus(status, message) {
  if (!apiStatusEl) {
    return;
  }
  apiStatusEl.classList.remove("connected", "disconnected");
  if (status === "connected") {
    apiStatusEl.classList.add("connected");
  } else if (status === "disconnected") {
    apiStatusEl.classList.add("disconnected");
  }
  apiStatusEl.textContent = message;
}

function isGatewayBackedCheckout(method = getSelectedPaymentMethod()) {
  return apiAvailable && paymentGatewayProvider === "razorpay" && method !== "cod" && method !== "wallet";
}

function updatePaymentCallToAction() {
  const method = getSelectedPaymentMethod();
  const offlineDemoEnabled = !apiAvailable && isOfflineDemoEnabled();
  const onlineCheckout = (apiAvailable && method !== "cod" && method !== "wallet") || method === "wallet";
  const gatewayActive = isGatewayBackedCheckout(method);
  if (gatewayBanner) {
    gatewayBanner.hidden = !onlineCheckout || method === "wallet";
  }
  if (gatewaySummaryNote) {
    gatewaySummaryNote.hidden = !onlineCheckout || method === "wallet";
    gatewaySummaryNote.textContent = gatewayActive
      ? "Razorpay secure checkout will open on the next step."
      : "A secure payment step will open after order review.";
  }
  const gatewayBadge = gatewayBanner ? gatewayBanner.querySelector(".gateway-badge") : null;
  if (gatewayBadge) {
    gatewayBadge.textContent = gatewayActive ? "Razorpay" : "Secure Pay";
  }
  if (gatewayTitle) {
    gatewayTitle.textContent = gatewayActive
      ? "Secure payment powered by Razorpay"
      : "Secure payment";
  }
  if (gatewayDescription) {
    gatewayDescription.textContent = gatewayActive
      ? `${paymentGatewayLabel} will open after you review your order details.`
      : "Choose an online payment method to continue with secure payment.";
  }
  if (placeOrderBtn) {
    placeOrderBtn.classList.toggle("gateway-active", onlineCheckout && method !== "wallet");
    placeOrderBtn.disabled = !apiAvailable && !offlineDemoEnabled && method !== "wallet";
    placeOrderBtn.textContent = method === "wallet"
      ? "1-Click Pay with ElectroMart Balance"
      : gatewayActive
        ? "Continue to Razorpay"
        : onlineCheckout
          ? "Continue to Secure Payment"
          : offlineDemoEnabled
            ? "Place local demo order"
            : "Backend required";
  }
  renderPaymentGatewayReadiness();
}

function renderPaymentGatewayReadiness() {
  const statusEl = document.getElementById("gatewayReadinessStatus");
  const gateway = evaluatePaymentGatewayReadiness({
    provider: paymentGatewayProvider,
    keyId: paymentGatewayKeyId,
    mode: /^rzp_live_/.test(paymentGatewayKeyId) ? "live" : "test"
  });
  let method = "upi";
  try {
    method = getSelectedPaymentMethod() || "upi";
  } catch (error) {}
  let subtotal = 0;
  let total = 0;
  try {
    const rows = typeof getCartRows === "function" ? getCartRows() : currentCheckoutRows;
    const pricing = getPricingBreakdown(Array.isArray(rows) ? rows : []);
    subtotal = Number(pricing.subtotal || 0);
    total = Number(pricing.total || 0);
  } catch (error) {}
  let coins = 0;
  try {
    if (typeof redeemCoinsEnabled !== "undefined" && redeemCoinsEnabled) {
      coins = Math.max(0, Math.floor(Number(coinsApplied) || 0));
    }
  } catch (error) {
    coins = 0;
  }
  let methodValid = true;
  try {
    methodValid = typeof isPaymentValid === "function" ? Boolean(isPaymentValid()) : true;
  } catch (error) {
    methodValid = true;
  }
  const split = evaluatePaymentSplitReadiness({ subtotal, total, coins, method, methodValid });
  const labels = [];
  if (gateway.razorpayReady) {
    labels.push(p100CheckoutT("p100_gateway_razorpay_ready", "Razorpay live checkout ready"));
  } else {
    labels.push(p100CheckoutT("p100_gateway_fallback", "Secure fallback checkout ready"));
  }
  if (gateway.onlineReady) {
    labels.push(p100CheckoutT("p100_gateway_ready", "Online checkout ready"));
  }
  if (gateway.idempotencyReady) {
    labels.push(p100CheckoutT("p100_gateway_idempotency_ready", "Double-charge protection active"));
  }
  labels.push(
    split.valid
      ? p100CheckoutT("p100_payment_split_ready", "Payment split verified")
      : p100CheckoutT("p100_payment_split_mismatch", "Payment split needs review")
  );
  if (statusEl) {
    statusEl.innerHTML = labels
      .map((label) => `<span class="p100-readiness-chip">${p100CheckoutEscape(label)}</span>`)
      .join("");
  }
  return { gateway, split };
}

function renderCheckoutPinEstimate() {
  const badges = document.getElementById("checkoutPinBadges");
  const errorEl = document.getElementById("pinCodeError");
  if (!pinCodeEl) {
    return;
  }
  const pin = String(pinCodeEl.value || "").trim();
  if (!pin) {
    if (errorEl) {
      errorEl.textContent = "";
      errorEl.hidden = true;
    }
    if (badges) badges.innerHTML = "";
    pinCodeEl.setAttribute("aria-invalid", "false");
    return;
  }
  const result = evaluateCheckoutPincode(pin);
  if (!result.valid) {
    if (errorEl) {
      errorEl.textContent = p100CheckoutT("p100_checkout_pin_invalid", "Enter a valid 6-digit Indian PIN code.");
      errorEl.hidden = false;
    }
    if (badges) badges.innerHTML = "";
    pinCodeEl.setAttribute("aria-invalid", "true");
    return;
  }
  if (errorEl) {
    errorEl.textContent = "";
    errorEl.hidden = true;
  }
  pinCodeEl.setAttribute("aria-invalid", "false");
  const localeByLanguage = {
    en: "en-IN", hi: "hi-IN", ta: "ta-IN", te: "te-IN", kn: "kn-IN",
    ml: "ml-IN", bn: "bn-IN", mr: "mr-IN", ur: "ur-PK", pa: "pa-IN", gu: "gu-IN"
  };
  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  let dateText = "";
  try {
    dateText = new Intl.DateTimeFormat(localeByLanguage[currentLang] || "en-IN", {
      weekday: "short",
      day: "numeric",
      month: "short"
    }).format(result.date);
  } catch (error) {
    dateText = String(result.date || "");
  }
  const labels = [
    p100CheckoutT("p100_pin_serviceable", "Serviceable to your PIN code"),
    p100CheckoutT("p100_pin_eta", "Estimated delivery by {date}", { date: dateText }),
    result.expressEligible
      ? p100CheckoutT("p100_pin_express_eligible", "Express delivery eligible")
      : p100CheckoutT("p100_pin_express_standard", "Standard delivery"),
    result.codEligible
      ? p100CheckoutT("p100_pin_cod_eligible", "Cash on Delivery available")
      : p100CheckoutT("p100_pin_cod_unavailable", "Cash on Delivery unavailable")
  ];
  if (badges) {
    badges.innerHTML = labels
      .map((label) => `<span class="p100-pin-badge">${p100CheckoutEscape(label)}</span>`)
      .join("");
  }
}

async function fetchPaymentGatewayConfig() {
  if (!apiAvailable) {
    paymentGatewayProvider = "simulated";
    paymentGatewayLabel = "Built-in payment flow";
    updatePaymentCallToAction();
    return;
  }

  try {
    const apiBaseUrl = await resolveApiBaseUrl();
    const response = await fetch(`${apiBaseUrl}/payments/config`);
    const data = await response.json().catch(() => null);
    if (response.ok && data && typeof data === "object") {
      paymentGatewayProvider = String(data.provider || "simulated").trim().toLowerCase() || "simulated";
      paymentGatewayLabel = String(data.onlineCheckoutLabel || (paymentGatewayProvider === "razorpay" ? "Razorpay" : "Built-in payment flow")).trim();
      paymentGatewayKeyId = String(data.keyId || data.razorpayKeyId || "").trim();
    } else {
      paymentGatewayProvider = "simulated";
      paymentGatewayLabel = "Built-in payment flow";
      paymentGatewayKeyId = "";
    }
  } catch (error) {
    paymentGatewayProvider = "simulated";
    paymentGatewayLabel = "Built-in payment flow";
    paymentGatewayKeyId = "";
  }
  updatePaymentCallToAction();
  renderPaymentGatewayReadiness();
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

function saveOfflineOrders(orders) {
  try {
    localStorage.setItem(OFFLINE_ORDERS_KEY, JSON.stringify(orders));
  } catch (error) {
    return;
  }
}

function loadOfflineOrderNotifications() {
  try {
    const raw = localStorage.getItem(ORDER_NOTIFICATIONS_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (error) {
    return [];
  }
}

function saveOfflineOrderNotifications(list) {
  try {
    localStorage.setItem(ORDER_NOTIFICATIONS_STORAGE_KEY, JSON.stringify(list));
  } catch (error) {
    return;
  }
}

function appendOfflineOrderNotification(orderId, createdAt, eventKey, eventLabel) {
  const session = readSession() || {};
  const notifications = loadOfflineOrderNotifications();
  notifications.unshift({
    id: `LOCAL-NOTIFY-${Date.now()}`,
    orderId: String(orderId || ""),
    userId: String(session.id || ""),
    email: String(session.email || "").trim().toLowerCase(),
    eventKey: String(eventKey || ""),
    eventLabel: String(eventLabel || ""),
    status: "sent",
    provider: "local",
    subject: `${String(eventLabel || "Order update")} for ${String(orderId || "")}`,
    text: "",
    messageId: `LOCAL-MSG-${Date.now()}`,
    error: "",
    triggeredBy: "offline-order-create",
    triggeredFrom: "checkout-local",
    createdAt,
    sentAt: createdAt,
    eventCreatedAt: createdAt
  });
  saveOfflineOrderNotifications(notifications.slice(0, 100));
}

function getApiCandidates() {
  const configuredBase = String(
    window.__ELECTROMART_CONFIG__ && window.__ELECTROMART_CONFIG__.apiBaseUrl || ""
  ).trim();
  return [(configuredBase || "/api").replace(/\/+$/, "")];
}

async function probeApi(baseUrl) {
  try {
    const response = await fetch(`${baseUrl}/health`, { method: "GET" });
    return response.ok;
  } catch (error) {
    return false;
  }
}

async function resolveApiBaseUrl() {
  if (resolvedApiBaseUrl) {
    return resolvedApiBaseUrl;
  }
  if (apiResolvePromise) {
    return apiResolvePromise;
  }

  apiResolvePromise = (async () => {
    const candidates = getApiCandidates();
    for (const candidate of candidates) {
      const ok = await probeApi(candidate);
      if (ok) {
        resolvedApiBaseUrl = candidate;
        apiAvailable = true;
        setApiStatus("connected", `Connected: ${candidate}`);
        return resolvedApiBaseUrl;
      }
    }
    apiAvailable = false;
    setApiStatus("disconnected", "Backend API unavailable. Start backend on port 4000.");
    throw new Error("Unable to connect to the backend API. Check the configured API service and try again.");
  })();

  try {
    return await apiResolvePromise;
  } finally {
    apiResolvePromise = null;
  }
}

function readSession() {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    return null;
  }
}

function getSessionOrRedirect() {
  const session = readSession();
  if (!session || !session.token) {
    window.location.href = "auth.html";
    return null;
  }
  return session;
}

function money(value) {
  if (typeof window !== "undefined" && window.EMCurrency && typeof window.EMCurrency.format === "function") {
    return window.EMCurrency.format(Number(value) || 0);
  }
  return inrFormatter.format(Number(value || 0));
}

function normalizeCouponCode(value) {
  return String(value || "").trim().toUpperCase();
}

const CLIPPED_COUPONS_STORAGE_KEY = "electromart_clipped_coupons_v1";

function loadCouponState() {
  try {
    const raw = localStorage.getItem(COUPON_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object" && parsed.code) {
      return parsed;
    }
  } catch (error) {
    // ignore
  }

  try {
    if (sessionStorage.getItem("electromart_coupon_dismissed_v1") !== "true") {
      const rawClipped = localStorage.getItem(CLIPPED_COUPONS_STORAGE_KEY);
      const clipped = rawClipped ? JSON.parse(rawClipped) : [];
      if (Array.isArray(clipped) && clipped.length > 0) {
        const firstValid = clipped.find((c) => Boolean(COUPONS[normalizeCouponCode(c)]));
        if (firstValid) {
          return { code: normalizeCouponCode(firstValid), isClippedAuto: true };
        }
      }
    }
  } catch (err) {
    // ignore
  }

  return null;
}

function saveCouponState(state) {
  try {
    localStorage.setItem(COUPON_STORAGE_KEY, JSON.stringify(state));
    sessionStorage.removeItem("electromart_coupon_dismissed_v1");
  } catch (error) {
    return;
  }
}

function clearCouponState() {
  try {
    localStorage.removeItem(COUPON_STORAGE_KEY);
    sessionStorage.setItem("electromart_coupon_dismissed_v1", "true");
  } catch (error) {
    return;
  }
}

function evaluateSingleCoupon(code, subtotal, shipping) {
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

function evaluateCoupon(code, subtotal, shipping) {
  const normalized = normalizeCouponCode(code);
  if (!normalized) {
    return { code: "", valid: false, amount: 0, message: "" };
  }
  const codes = normalized.split(/[+,]/).map((part) => normalizeCouponCode(part)).filter(Boolean);
  if (codes.length > 1 && getStorePolicy().stackingEnabled === false) {
    return {
      code: codes.join(","),
      valid: false,
      amount: 0,
      message: checkoutT("p109_checkout_stacking_blocked", "Coupon stacking is disabled for this store. Apply one coupon at a time.")
    };
  }
  if (codes.length <= 1) {
    return evaluateSingleCoupon(normalized, subtotal, shipping);
  }
  let totalAmount = 0;
  const labels = [];
  for (const part of codes) {
    const result = evaluateSingleCoupon(part, subtotal, shipping);
    if (!result.valid) {
      return { code: codes.join(","), valid: false, amount: 0, message: result.message };
    }
    totalAmount += result.amount;
    labels.push(part);
  }
  return {
    code: codes.join(","),
    valid: true,
    amount: Math.min(subtotal + shipping, Math.max(0, totalAmount)),
    message: `${labels.join(" + ")} applied`
  };
}

/* ==========================================================================
   Phase 82 — server-validated promo codes on checkout
   The apply button asks the backend for the authoritative discount before the
   code is stored. Cached server figures keep the summary exact; a cart change
   invalidates them so the shopper re-applies instead of seeing a stale total.
   ========================================================================== */
async function requestServerCouponValidation(code, rows, shipping) {
  let apiBase = "";
  try {
    apiBase = await resolveApiBaseUrl();
  } catch (error) {
    return null;
  }
  try {
    const response = await fetch(`${apiBase}/coupons/validate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        code,
        shipping,
        items: rows.map((row) => ({
          productId: String(row.productId || row.id),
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
    const apiBase = await resolveApiBaseUrl();
    const response = await fetch(`${apiBase}/coupons`, {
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

async function requestAutoApplyCoupon(rows, shipping, paymentMethod) {
  let apiBase = "";
  try {
    apiBase = await resolveApiBaseUrl();
  } catch (error) {
    return null;
  }
  try {
    const response = await fetch(`${apiBase}/coupons/auto-apply`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        shipping,
        paymentMethod: paymentMethod || getSelectedPaymentMethod(),
        items: rows.map((row) => ({
          productId: String(row.productId || row.id),
          quantity: Math.max(1, Math.floor(Number(row.quantity) || 1))
        }))
      })
    });
    if (!response || !response.ok) return null;
    const data = await response.json().catch(() => null);
    return data && typeof data === "object" ? data : null;
  } catch (error) {
    return null;
  }
}

async function applyServerAutoCouponIfEligible() {
  const policy = getStorePolicy();
  if (policy.autoApplyEnabled !== true) return null;
  const existing = loadCouponState();
  if (existing && existing.code) return null;
  const rows = getCartRows();
  if (!rows.length) return null;
  const breakdown = getPricingBreakdown(rows);
  const auto = await requestAutoApplyCoupon(rows, breakdown.shipping, getSelectedPaymentMethod());
  if (!auto || auto.autoApplied !== true || !auto.couponCode) return null;
  const appliedCode = normalizeCouponCode(auto.couponCode);
  saveCouponState({
    code: appliedCode,
    serverDiscount: Number(auto.discount || 0),
    serverSubtotal: Number(auto.subtotal !== undefined ? auto.subtotal : breakdown.subtotal),
    serverShipping: Number(auto.shipping !== undefined ? auto.shipping : breakdown.shipping),
    serverMessage: auto.message || `${appliedCode} auto-applied`
  });
  renderSummary(rows);
  if (couponMessage) {
    couponMessage.textContent = checkoutT("p109_checkout_auto_apply_success", "Best offer auto-applied: {code}").replace("{code}", appliedCode);
    couponMessage.classList.remove("error");
  }
  return auto;
}

function renderAvailableCoupons(coupons) {
    if (!availableCouponsList) return;
    availableCouponsList.replaceChildren();
    const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
    const t = window.EM_TRANSLATIONS?.[currentLang] || window.EM_TRANSLATIONS?.en || {};
    const subtotal = currentCheckoutRows.reduce((sum, row) => sum + Number(row.price || 0) * Number(row.quantity || 0), 0);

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

function fallbackImage() {
  return fallbackCatalogImage;
}

function getCartRows() {
  const cachedCatalog = loadCatalogMap();
  const cartMap = loadCartMap();
  return Object.entries(cartMap)
    .map(([id, qty]) => {
      if (Number(qty) <= 0) {
        return null;
      }
      let product = productMap.get(String(id)) || cachedCatalog[String(id)] || null;
      if (!product && typeof window !== "undefined" && Array.isArray(window.ELECTROMART_RENEWED_CATALOG)) {
        const rp = window.ELECTROMART_RENEWED_CATALOG.find((item) => String(item.id) === String(id));
        if (rp) {
          const renewedTaxProfile = resolveRenewedTaxProfile(rp);
          product = {
            id: String(rp.id),
            name: rp.name.includes("Certified Renewed") ? rp.name : `[Certified Renewed - Grade ${rp.renewedGrade || 'A'}] ${rp.name}`,
            price: Number(rp.renewedPrice || 0),
            image: rp.image || fallbackImage(),
            stock: 10,
            isRenewed: true,
            renewedGrade: rp.renewedGrade || "A",
            gradeLabel: rp.gradeLabel,
            batteryHealth: rp.batteryHealth,
            warrantyDuration: "6 Months",
            hsnCode: renewedTaxProfile.hsnCode,
            gstRate: renewedTaxProfile.gstRate
          };
        }
      }
      if (!product) {
        return {
          id: String(id),
          name: `Product #${id}`,
          price: 0,
          image: fallbackImage(),
          quantity: Number(qty)
        };
      }
      return {
        id: String(product.id),
        productId: String(product.productId || product.id || id),
        name: product.name,
        price: Number(product.price || 0),
        image: product.image || fallbackImage(),
        stock: Number(product.stock),
        quantity: Number(qty),
        isGiftCard: Boolean(product.isGiftCard),
        giftCard: product.giftCard && typeof product.giftCard === "object" ? product.giftCard : null,
        category: product.category || "",
        hsnCode: product.hsnCode || (String(product.category || "").toLowerCase().includes("battery") ? "85076000" : "84713010"),
        gstRate: typeof product.gstRate === "number" ? product.gstRate : 0.18,
        isRenewed: Boolean(product.isRenewed),
        renewedGrade: product.renewedGrade || null,
        warrantyDuration: product.warrantyDuration || (product.isRenewed ? "6 Months" : null),
        protectionPlan: typeof window !== "undefined" && typeof window.getSelectedProtection === "function" && typeof window.buildProtectionLine === "function"
          ? window.buildProtectionLine(product, window.getSelectedProtection(product.id))
          : null
      };
    })
    .filter(Boolean);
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

function buildDeliverySlots(rows) {
  const reservation = getReservationState(rows);
  const primeActive = isPrimeActive();
  const now = new Date();
  const slots = [];
  for (let dayOffset = 1; dayOffset <= 3; dayOffset += 1) {
    const date = new Date(now);
    date.setDate(date.getDate() + dayOffset);
    const dateLabel = date.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
    const primeTag = primeActive && dayOffset === 1 ? " (Prime Free Express)" : "";
    slots.push({
      id: `${dayOffset}-morning`,
      label: `${dateLabel} · 8 AM - 12 PM${primeTag}`,
      eta: dayOffset === 1 ? (primeActive ? "Prime Express Delivery · Free" : "Earliest available") : "Standard delivery"
    });
    slots.push({
      id: `${dayOffset}-afternoon`,
      label: `${dateLabel} · 12 PM - 4 PM`,
      eta: "Business hours delivery"
    });
    slots.push({
      id: `${dayOffset}-evening`,
      label: `${dateLabel} · 4 PM - 9 PM`,
      eta: reservation.hasLowStock ? "Recommended for reserved items" : "Popular evening slot"
    });
  }
  if (reservation.hasOutOfStock) {
    return slots.slice(2).map((slot) => ({ ...slot, eta: `${slot.eta} · subject to stock refresh` }));
  }
  return slots;
}

function syncDeliverySlot(rows) {
  if (!deliverySlotSelect) {
    return;
  }
  const slots = buildDeliverySlots(rows);
  const saved = loadDeliverySlotState();
  const reservation = getReservationState(rows);
  deliverySlotSelect.innerHTML = slots.map((slot) => `<option value="${slot.id}">${slot.label}</option>`).join("");
  const selected = slots.find((slot) => slot.id === saved?.id) || slots[0] || null;
  if (selected) {
    deliverySlotSelect.value = selected.id;
    saveDeliverySlotState(selected);
    if (deliverySlotHelp) {
      deliverySlotHelp.textContent = selected.eta;
    }
  }
  if (reservationMessage) {
    if (reservation.hasOutOfStock) {
      reservationMessage.textContent = "Some items are out of stock. Choose a later slot or update the cart before placing the order.";
      reservationMessage.classList.add("error");
    } else if (reservation.hasLowStock) {
      reservationMessage.textContent = `Low stock items are reserved until ${reservation.reservationUntil.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}. Complete checkout before then.`;
      reservationMessage.classList.remove("error");
    } else {
      reservationMessage.textContent = "Your items are available. Pick any slot that fits your schedule.";
      reservationMessage.classList.remove("error");
    }
  }
}

function renderCheckoutItems(rows) {
  if (rows.length === 0) {
    checkoutItemsEl.innerHTML = "<div class='empty-message'>Your cart is empty. Add products before checkout.</div>";
    placeOrderBtn.disabled = true;
    return;
  }

  let exCart = {};
  try {
    exCart = JSON.parse(localStorage.getItem("electromart_exchange_cart_v1") || "{}");
  } catch (e) {}

  const hasAnyExchange = rows.some((r) => exCart[String(r.id)] && exCart[String(r.id)].quoteId);

  const doorstepNoticeHtml = hasAnyExchange ? `
    <div class="checkout-exchange-doorstep-notice" style="background:#fff8e7;border:1px solid #e77600;border-radius:6px;padding:8px 12px;margin:0 0 12px 0;font-size:12px;color:#0f1111;">
      🚚 <strong>Doorstep Device Exchange:</strong> Keep your old device powered on (50%+ battery) with iCloud/Google accounts removed and data backed up for instant verification at the time of delivery.
    </div>
  ` : "";

  checkoutItemsEl.innerHTML = doorstepNoticeHtml + rows.map((row) => {
    const ex = exCart[String(row.id)];
    const exchangeHtml = (ex && ex.quoteId) ? `
      <div class="checkout-exchange-pill" style="display:inline-block;background:#e7f4f5;border:1px solid #007185;padding:2px 8px;border-radius:4px;font-size:12px;color:#007185;margin-top:4px;">
        🔄 <strong>Exchange:</strong> ${ex.modelName || "Device"} · <strong style="color:#007600;">-${money(ex.discountAmount)}</strong>
      </div>
    ` : "";
    const renewedHtml = row.isRenewed ? `
      <div class="checkout-renewed-pill" style="display:inline-block;background:#e8f7ee;border:1px solid #067d62;padding:2px 8px;border-radius:4px;font-size:12px;color:#067d62;margin-top:4px;font-weight:600;">
        ♻️ <strong>Certified Renewed:</strong> Grade ${row.renewedGrade || 'A'} · 6 Months Warranty
      </div>
    ` : "";
    const protectionHtml = row.protectionPlan ? `
      <div class="checkout-protection-pill" style="display:inline-block;background:#eef8f7;border:1px solid #8bc9c5;padding:2px 8px;border-radius:4px;font-size:12px;color:#00635f;margin-top:4px;font-weight:600;">
        🛡️ <strong>${row.protectionPlan.name}</strong> · ${money(row.protectionPlan.price)} + 18% GST
      </div>
    ` : "";

    return `
      <article class="checkout-item">
        <img src="${row.image}" alt="${row.name}" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='product-placeholder.svg';" width="300" height="300">
        <div>
          <h3>${row.name}</h3>
          <p>Qty: ${row.quantity}</p>
          ${exchangeHtml}
          ${renewedHtml}
          ${protectionHtml}
        </div>
        <strong class="item-line-total">${money(row.quantity * row.price)}</strong>
      </article>
    `;
  }).join("");
  placeOrderBtn.disabled = false;
}

function getExchangeBreakdown(rows) {
  let exCart = {};
  try {
    exCart = JSON.parse(localStorage.getItem("electromart_exchange_cart_v1") || "{}");
  } catch (e) {}

  let exchangeDiscount = 0;
  const quotes = [];
  let hasUnissuedQuote = false;

  rows.forEach((row) => {
    const ex = exCart[String(row.id)];
    if (!ex) {
      return;
    }
    if (!ex.quoteId || !Number.isFinite(Number(ex.discountAmount)) || Number(ex.discountAmount) <= 0) {
      hasUnissuedQuote = true;
      return;
    }
    const discountAmount = Number(ex.discountAmount);
    exchangeDiscount += discountAmount;
    quotes.push({
      targetProductId: String(row.id),
      quoteId: String(ex.quoteId),
      discountAmount,
      modelName: String(ex.modelName || "Device")
    });
  });

  return {
    exchangeDiscount,
    quotes,
    hasUnissuedQuote
  };
}

function getPricingBreakdown(rows) {
  const itemCount = rows.reduce((sum, row) => sum + row.quantity, 0);
  const productSubtotal = rows.reduce((sum, row) => sum + row.quantity * row.price, 0);
  const protectionPlanTotal = rows.reduce((sum, row) => sum + (row.protectionPlan ? row.quantity * row.protectionPlan.price : 0), 0);
  const subtotal = productSubtotal + protectionPlanTotal;
  const primeActive = isPrimeActive();
  const policy = getStorePolicy();
  const freeShippingThreshold = Number.isFinite(Number(policy.freeShippingThreshold))
    ? Math.max(0, Number(policy.freeShippingThreshold))
    : 499;
  const expressShippingFee = Number.isFinite(Number(policy.expressShippingFee))
    ? Math.max(0, Number(policy.expressShippingFee))
    : 99;
  const baseShipping = itemCount > 0 ? (primeActive || subtotal >= freeShippingThreshold ? 0 : 19) : 0;
  const expressFee = itemCount > 0 && getDeliverySpeed() === "express" ? expressShippingFee : 0;
  const shipping = baseShipping + expressFee;
  const couponState = loadCouponState();
  const coupon = resolveCouponWithServerState(
    couponState,
    evaluateCoupon(couponState?.code || "", subtotal, shipping),
    subtotal,
    shipping
  );
  const couponParts = coupon.valid ? String(coupon.code || "").split(/[+,]/).map((part) => normalizeCouponCode(part)).filter(Boolean) : [];
  const shippingComponentDiscount = couponParts
    .filter((part) => COUPONS[part] && COUPONS[part].type === "shipping")
    .reduce((sum, part) => sum + Math.min(shipping, Number(COUPONS[part].value || 0)), 0);
  const nonShippingDiscount = coupon.valid
    ? Math.max(0, Number(coupon.amount || 0) - shippingComponentDiscount)
    : 0;
  const discountRatio = subtotal > 0 ? Math.max(0, 1 - (nonShippingDiscount / subtotal)) : 1;

  let totalGst = 0;
  const gstBreakdownByRate = {};

  rows.forEach((item) => {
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

  const exchangeSummary = getExchangeBreakdown(rows);
  const totalExchangeDiscount = Number(exchangeSummary.exchangeDiscount || 0);

  const roundedTax = Math.round(totalGst * 100) / 100;
  const roundedSubtotal = Math.round(subtotal * 100) / 100;
  const roundedProductValue = Math.round(productSubtotal * 100) / 100;
  const roundedProtectionPlan = Math.round(protectionPlanTotal * 100) / 100;
  const cgst = Math.round((roundedTax / 2) * 100) / 100;
  const sgst = Math.round((roundedTax - cgst) * 100) / 100;
  const igst = 0;
  const roundedDiscount = Math.round(coupon.amount * 100) / 100;
  const loyaltyPoints = getEffectiveLoyaltyPoints(roundedSubtotal);
  const loyaltyDiscount = Math.round((loyaltyPoints * LOYALTY_INR_PER_POINT) * 100) / 100;
  const totalBeforeLoyalty = Math.max(0, Math.round((roundedSubtotal + shipping + roundedTax - roundedDiscount - totalExchangeDiscount) * 100) / 100);
  const coins = getEffectiveCoins(roundedSubtotal);
  const coinsDiscount = Math.round((coins * COINS_INR_PER_COIN) * 100) / 100;
  const totalBeforeCoins = Math.max(0, Math.round((totalBeforeLoyalty - loyaltyDiscount) * 100) / 100);
  const total = Math.max(0, Math.round((totalBeforeCoins - coinsDiscount) * 100) / 100);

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
    loyaltyPoints,
    loyaltyDiscount,
    maxLoyaltyPoints: getMaxRedeemableLoyaltyPoints(roundedSubtotal),
    coins,
    coinsDiscount,
    maxCoins: getMaxRedeemableCoins(roundedSubtotal),
    gstBreakdownByRate,
    gstLabelSuffix
  };
}

function renderClippedCouponsChips(rows) {
  const container = document.getElementById("clippedCouponsBox");
  const list = document.getElementById("clippedCouponsList");
  if (!container || !list) return;

  let clipped = [];
  try {
    const rawClipped = localStorage.getItem(CLIPPED_COUPONS_STORAGE_KEY);
    clipped = rawClipped ? JSON.parse(rawClipped) : [];
  } catch (e) {
    clipped = [];
  }

  if (!Array.isArray(clipped) || clipped.length === 0) {
    container.hidden = true;
    return;
  }

  const currentCoupon = normalizeCouponCode(loadCouponState()?.code || "");
  list.innerHTML = "";
  let visibleCount = 0;

  clipped.forEach((code) => {
    const normalized = normalizeCouponCode(code);
    const def = COUPONS[normalized];
    if (!def) return;
    visibleCount++;
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = `clipped-coupon-chip ${normalized === currentCoupon ? "active" : ""}`;
    chip.style.cssText = "display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px; font-size: 0.78rem; border-radius: 12px; border: 1px dashed #007600; background: #f0fdf4; color: #007600; cursor: pointer;";
    if (normalized === currentCoupon) {
      chip.style.background = "#007600";
      chip.style.color = "#ffffff";
      chip.style.borderStyle = "solid";
    }
    chip.innerHTML = `<strong>${normalized}</strong> <span>(${def.label})</span>`;
    chip.title = `Click to apply ${normalized}`;
    chip.addEventListener("click", () => {
      saveCouponState({ code: normalized });
      renderSummary(rows);
    });
    list.appendChild(chip);
  });

  container.hidden = visibleCount === 0;
}

function renderSummary(rows) {
  currentCheckoutRows = rows.slice();
  const breakdown = getPricingBreakdown(rows);
  const { itemCount, subtotal, shipping, tax, total, coupon } = breakdown;

  summaryItemsEl.textContent = String(itemCount);
  const checkoutHeaderCountEl = document.getElementById("checkoutHeaderItemCount");
  if (checkoutHeaderCountEl) {
    checkoutHeaderCountEl.textContent = String(itemCount);
  }
  subtotalEl.textContent = money(subtotal);
  shippingEl.textContent = money(shipping);
  taxEl.textContent = money(tax);
  totalEl.textContent = money(total);

  const currentLang = (localStorage.getItem("electromart_lang_v1") || localStorage.getItem("electromart_lang") || "en").toLowerCase();
  const t = window.EM_TRANSLATIONS?.[currentLang] || window.EM_TRANSLATIONS?.en || {};

  const checkoutTaxLabel = document.getElementById("checkoutTaxLabel");
  if (checkoutTaxLabel) {
    const gstPrefix = t.estimated_gst || "Estimated GST";
    checkoutTaxLabel.textContent = `${gstPrefix} (${breakdown.gstLabelSuffix || "18%"}):`;
  }
  const checkoutSubtotalLabel = document.getElementById("checkoutSubtotalLabel");
  if (checkoutSubtotalLabel) {
    checkoutSubtotalLabel.textContent = t.subtotal_excl_tax || "Subtotal (Excl. Tax)";
  }
  const checkoutProductValue = document.getElementById("checkoutProductValue");
  if (checkoutProductValue) {
    checkoutProductValue.textContent = money(breakdown.productValue || 0);
  }
  const checkoutProtectionPlanRow = document.getElementById("checkoutProtectionPlanRow");
  const checkoutProtectionPlanValue = document.getElementById("checkoutProtectionPlanValue");
  if (checkoutProtectionPlanRow && checkoutProtectionPlanValue) {
    const showProtection = Number(breakdown.protectionPlanTotal || 0) > 0;
    checkoutProtectionPlanRow.hidden = !showProtection;
    checkoutProtectionPlanValue.textContent = money(breakdown.protectionPlanTotal || 0);
  }
  const checkoutCgstRow = document.getElementById("checkoutCgstRow");
  const checkoutSgstRow = document.getElementById("checkoutSgstRow");
  const checkoutIgstRow = document.getElementById("checkoutIgstRow");
  const checkoutCgstValue = document.getElementById("checkoutCgstValue");
  const checkoutSgstValue = document.getElementById("checkoutSgstValue");
  const checkoutIgstValue = document.getElementById("checkoutIgstValue");
  if (checkoutCgstValue) checkoutCgstValue.textContent = money(breakdown.cgst || 0);
  if (checkoutSgstValue) checkoutSgstValue.textContent = money(breakdown.sgst || 0);
  if (checkoutIgstValue) checkoutIgstValue.textContent = money(breakdown.igst || 0);
  if (checkoutCgstRow) checkoutCgstRow.hidden = false;
  if (checkoutSgstRow) checkoutSgstRow.hidden = false;
  if (checkoutIgstRow) checkoutIgstRow.hidden = !(Number(breakdown.igst || 0) > 0);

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
  const checkoutExRow = document.getElementById("checkoutExchangeDiscountRow");
  const checkoutExVal = document.getElementById("checkoutExchangeDiscountValue");
  if (checkoutExRow && checkoutExVal) {
    const showEx = Number(breakdown.exchangeDiscount || 0) > 0;
    checkoutExRow.hidden = !showEx;
    checkoutExVal.textContent = `-${money(breakdown.exchangeDiscount || 0)}`;
  }
  if (loyaltyDiscountRow && loyaltyDiscountValue) {
    const showLoyalty = Number(breakdown.loyaltyDiscount || 0) > 0;
    loyaltyDiscountRow.hidden = !showLoyalty;
    loyaltyDiscountValue.textContent = `-${money(breakdown.loyaltyDiscount || 0)}`;
  }
  if (coinsDiscountRow && coinsDiscountValue) {
    const showCoins = Number(breakdown.coinsDiscount || 0) > 0;
    coinsDiscountRow.hidden = !showCoins;
    coinsDiscountValue.textContent = `-${money(breakdown.coinsDiscount || 0)}`;
  }
  renderLoyaltyUi(breakdown);
  renderCoinsUi(breakdown);
  if (removeCouponBtn) {
    removeCouponBtn.hidden = !coupon.code;
  }
  renderClippedCouponsChips(rows);
  const freeShippingTagRow = document.getElementById("freeShippingTagRow");
  if (freeShippingTagRow) {
    freeShippingTagRow.hidden = !(shipping === 0 && itemCount > 0);
  }
  const gstSplitBreakdown = document.getElementById("gstSplitBreakdown");
  if (gstSplitBreakdown) {
    const rateKeys = Object.keys(breakdown.gstBreakdownByRate || {});
    if (rateKeys.length > 1) {
      gstSplitBreakdown.hidden = false;
      gstSplitBreakdown.innerHTML = rateKeys.map((rate) => {
        const amt = breakdown.gstBreakdownByRate[rate];
        return `<div style="display: flex; justify-content: space-between; font-size: 0.8rem; color: #565959; padding-left: 8px; margin-top: 2px;">
          <span>&bull; GST (${rate}%):</span>
          <span>${money(Math.round(amt * 100) / 100)}</span>
        </div>`;
      }).join("");
    } else {
      gstSplitBreakdown.hidden = true;
    }
  }
  syncDeliverySpeedUI(getDeliverySpeed());
  renderInstrumentChips();
  syncDeliverySlot(rows);
}

function isAddressValid() {
  const allFilled = [
    fullNameEl.value,
    mobileNoEl.value,
    emailIdEl.value,
    pinCodeEl.value,
    addressLineEl.value,
    cityNameEl.value,
    stateNameEl.value
  ].every((value) => String(value).trim().length > 0);
  if (!allFilled) {
    return false;
  }
  const pinResult = evaluateCheckoutPincode(pinCodeEl.value);
  return pinResult.valid && pinResult.serviceable;
}

function buildShippingAddress() {
  return [
    `Name: ${fullNameEl.value.trim()}`,
    `Mobile: ${mobileNoEl.value.trim()}`,
    `Email: ${emailIdEl.value.trim()}`,
    `Address: ${addressLineEl.value.trim()}, ${cityNameEl.value.trim()}, ${stateNameEl.value.trim()} - ${pinCodeEl.value.trim()}`
  ].join(" | ");
}

function getSelectedDeliverySlot() {
  const value = String(deliverySlotSelect?.value || "").trim();
  const slots = buildDeliverySlots(currentCheckoutRows);
  return slots.find((slot) => slot.id === value) || loadDeliverySlotState() || null;
}

function handleDeliverySlotChange() {
  const selected = getSelectedDeliverySlot();
  if (!selected) {
    return;
  }
  saveDeliverySlotState(selected);
  if (deliverySlotHelp) {
    deliverySlotHelp.textContent = selected.eta;
  }
}

function getSelectedPaymentMethod() {
  const selected = paymentMethodEls.find((element) => element.checked);
  return selected ? selected.value : "upi";
}

function updatePaymentMethodNotices(method) {
  const methodNotice = document.getElementById("paymentMethodNotice");
  const otpNotice = document.getElementById("otpDeliveryNotice");
  if (methodNotice) {
    methodNotice.textContent = method === "cod"
      ? checkoutT("p133b_cod_notice", "Cash on Delivery: pay at your doorstep after delivery.")
      : checkoutT("p133b_online_notice", "Online payment: your order is confirmed only after payment succeeds.");
  }
  if (otpNotice) {
    otpNotice.textContent = checkoutT("p133b_otp_delivery_notice", "A 6-digit OTP may be sent on WhatsApp, SMS or email before delivery.");
  }
}

function showPaymentDetails(method) {
  updatePaymentMethodNotices(method);
  upiDetails.hidden = method !== "upi";
  cardDetails.hidden = method !== "card";
  netbankingDetails.hidden = method !== "netbanking";
  codDetails.hidden = method !== "cod";
  if (walletDetails) {
    walletDetails.hidden = method !== "wallet";
  }
  if (emiDetails) {
    emiDetails.hidden = method !== "emi";
    if (method === "emi") {
      updateEmiCheckoutSummary();
    }
  }

  paymentOptions.forEach((option) => {
    const input = option.querySelector("input[name='paymentMethod']");
    if (!input) {
      return;
    }
    option.classList.toggle("active", input.value === method);
  });
  syncWalletBalanceState();
  updatePaymentCallToAction();
}

function isPaymentValid() {
  const method = getSelectedPaymentMethod();

  if (method === "wallet") {
    return true;
  }

  if (method === "upi") {
    return /^[a-zA-Z0-9.\-_]{2,}@[a-zA-Z]{2,}$/.test(String(upiIdEl.value).trim());
  }

  if (method === "card") {
    const cardNameOk = String(cardNameEl.value).trim().length >= 3;
    const cardNumberOk = /^\d{16}$/.test(String(cardNumberEl.value).replace(/\s+/g, ""));
    const expiryOk = /^(0[1-9]|1[0-2])\/\d{2}$/.test(String(cardExpiryEl.value).trim());
    const cvvOk = /^\d{3,4}$/.test(String(cardCvvEl.value).trim());
    return cardNameOk && cardNumberOk && expiryOk && cvvOk;
  }

  if (method === "netbanking") {
    return String(bankNameEl.value).trim().length > 0;
  }

  // An instalment plan is only submittable once a bank and a tenure are chosen;
  // without them there is no schedule for the bank to collect against.
  if (method === "emi") {
    return String(emiBankEl.value).trim().length > 0 && Number(emiTenureEl.value) > 0;
  }

  return true;
}

// Phase 44: EMI plan summary.
// Quotes the order value on a reducing balance so the figure shown here matches
// the hub to the rupee. Prefers the hub's engine when that script is on the
// page, and falls back to the same formula otherwise.
function calculateCheckoutEmi(principal, annualRate, tenureMonths) {
  const hub = window.ElectroMart && window.ElectroMart.EMI;
  if (hub && typeof hub.calculateEMI === "function") {
    return hub.calculateEMI({ principal, annualRate, tenureMonths });
  }
  const n = Math.max(1, Math.round(Number(tenureMonths) || 9));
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
    totalAmount,
    tenureMonths: n,
  };
}

function updateEmiCheckoutSummary() {
  if (!emiSummaryEl) return;
  const orderValue = getPricingBreakdown(getCartRows()).total || 0;
  if (!(orderValue > 0)) {
    emiSummaryEl.textContent = "Add an item to this order before choosing an instalment plan.";
    return;
  }
  if (Number(orderValue) < 10000) {
    emiSummaryEl.textContent = "This order is below the ₹10,000 minimum for an instalment plan. Pay in full instead.";
    return;
  }
  const bankCode = String(emiBankEl && emiBankEl.value ? emiBankEl.value : "").trim();
  const tenure = Number(emiTenureEl && emiTenureEl.value) || 9;
  const hub = window.ElectroMart && window.ElectroMart.EMI;
  let rate = 13.5;
  let fee = null;
  if (hub && typeof hub.getBankOffers === "function") {
    const offers = hub.getBankOffers({ principal: orderValue, tenureMonths: tenure });
    const chosen = offers.filter((offer) => offer.bankCode === bankCode)[0];
    if (chosen) {
      rate = chosen.effectiveRate;
      fee = chosen.processingFeeWithTax;
    }
  }
  const plan = calculateCheckoutEmi(orderValue, rate, tenure);
  const parts = [
    `₹${plan.installmentRounded.toLocaleString("en-IN")} a month for ${plan.tenureMonths} months`,
    `${rate.toFixed(2)}% p.a.`,
    `total interest ₹${Math.round(plan.totalInterest).toLocaleString("en-IN")}`,
  ];
  if (fee !== null) parts.push(`processing fee with tax ₹${fee.toLocaleString("en-IN")}`);
  emiSummaryEl.textContent = parts.join(" · ") + ". Your bank sets the final rate.";
}

async function fetchProducts() {
  upsertCatalogEntries(staticCatalog);
  const cachedCatalog = loadCatalogMap();
  productMap = new Map(Object.values(cachedCatalog).map((product) => [String(product.id), product]));

  if (!apiAvailable) {
    return [];
  }

  const apiBaseUrl = await resolveApiBaseUrl();

  let response;
  try {
    response = await fetch(`${apiBaseUrl}/products`);
  } catch (error) {
    return [];
  }

  const data = await response.json().catch(() => null);
  if (response.ok && data && Array.isArray(data.products)) {
    const apiProducts = data.products.map((product) => ({
      id: String(product.id),
      name: product.name || "Unnamed Product",
      price: Number(product.price || 0),
      image: product.image || fallbackImage()
    }));
    upsertCatalogEntries(apiProducts);
    productMap = new Map(apiProducts.map((product) => [String(product.id), product]));
    return syncUnavailableCartItems(new Set(apiProducts.map((product) => String(product.id))));
  }
  return [];
}

async function postAuthed(path, body, token) {
  const apiBaseUrl = await resolveApiBaseUrl();
  let response;
  try {
    response = await fetch(`${apiBaseUrl}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify(body)
    });
  } catch (error) {
    setApiStatus("disconnected", "Order/Payment API connection failed.");
    throw new Error("Unable to connect to order/payment API.");
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) {
      setApiStatus("disconnected", "Session expired. Please sign in again.");
    }
    const error = new Error(data.message || "Request failed");
    error.status = response.status;
    error.payload = data;
    throw error;
  }
  return data;
}

function loadRazorpayCheckoutScript() {
  if (window.Razorpay) {
    return Promise.resolve(window.Razorpay);
  }
  if (razorpayScriptPromise) {
    return razorpayScriptPromise;
  }

  razorpayScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => {
      if (window.Razorpay) {
        resolve(window.Razorpay);
      } else {
        reject(new Error("Razorpay Checkout SDK loaded without exposing Razorpay."));
      }
    };
    script.onerror = () => reject(new Error("Unable to load Razorpay Checkout SDK."));
    document.head.appendChild(script);
  }).finally(() => {
    razorpayScriptPromise = null;
  });

  return razorpayScriptPromise;
}

function normalizeRazorpayFailurePayload(payload = {}) {
  const source = payload && typeof payload === "object" ? payload : {};
  const error = source.error && typeof source.error === "object" ? source.error : source;
  const metadata = error && typeof error.metadata === "object" ? error.metadata : {};
  return {
    provider: "razorpay",
    status: "failed",
    error: {
      code: String(error.code || "").trim(),
      description: String(error.description || error.reason || "Payment failed at Razorpay.").trim(),
      reason: String(error.reason || "").trim(),
      source: String(error.source || "").trim(),
      step: String(error.step || "").trim(),
      metadata: {
        payment_id: String(metadata.payment_id || source.razorpay_payment_id || "").trim(),
        order_id: String(metadata.order_id || source.razorpay_order_id || "").trim()
      }
    }
  };
}

async function openRazorpayCheckout(payment) {
  const Razorpay = await loadRazorpayCheckoutScript();
  const checkout = payment && payment.checkout && typeof payment.checkout === "object" ? payment.checkout : null;
  if (!checkout || !checkout.orderId || !checkout.key) {
    throw new Error("Razorpay checkout details are missing from the payment intent.");
  }

  return new Promise((resolve, reject) => {
    const instance = new Razorpay({
      key: checkout.key,
      amount: checkout.amount,
      currency: checkout.currency,
      name: checkout.name,
      description: checkout.description,
      order_id: checkout.orderId,
      callback_url: checkout.callbackUrl,
      prefill: checkout.prefill || {},
      notes: checkout.notes || {},
      theme: checkout.theme || {},
      modal: {
        ondismiss: () => resolve({ dismissed: true })
      },
      handler: (response) => resolve({
        success: true,
        response: {
          provider: "razorpay",
          ...response
        }
      })
    });

    instance.on("payment.failed", (response) => {
      resolve({
        failed: true,
        response: normalizeRazorpayFailurePayload(response)
      });
    });

    try {
      instance.open();
    } catch (error) {
      reject(error);
    }
  });
}

function hidePaymentRetryPanel() {
  const panel = document.getElementById("paymentRetryPanel");
  if (panel) {
    panel.hidden = true;
  }
}

function showPaymentRetryPanel(options = {}) {
  const panel = document.getElementById("paymentRetryPanel");
  if (!panel) {
    return;
  }
  const titleEl = document.getElementById("paymentRetryTitle");
  const messageEl = document.getElementById("paymentRetryMessage");
  const retryBtn = document.getElementById("paymentRetryBtn");
  const resumeBtn = document.getElementById("paymentResumeBtn");
  if (titleEl) {
    titleEl.textContent = options.title || checkoutT("p133b_payment_retry_title", "Online payment failed");
  }
  if (messageEl) {
    messageEl.textContent = options.message || checkoutT("p133b_payment_retry_message", "Your order is saved. Retry securely without creating a duplicate order.");
  }
  if (retryBtn) {
    retryBtn.textContent = checkoutT("p133b_payment_retry_button", "Retry online payment");
  }
  if (resumeBtn) {
    resumeBtn.textContent = checkoutT("p133b_payment_resume_button", "Resume pending payment");
  }
  panel.hidden = false;
}

function buildPaymentResumeState(context = pendingGatewayOrderContext) {
  const source = context && typeof context === "object" ? context : null;
  if (!source || !source.orderId) {
    return {
      orderId: "",
      state: "idle",
      canRetry: false,
      canResume: false,
      nextAction: "none",
      notices: { payment: "none", otp: "none" }
    };
  }
  return {
    orderId: String(source.orderId),
    state: String(source.state || "failed_retryable"),
    canRetry: true,
    canResume: true,
    nextAction: "retry_payment",
    notices: {
      payment: String(source.notice || "online_payment_failed"),
      otp: "otp_may_be_required"
    }
  };
}

function persistPendingGatewayOrderContext(context = pendingGatewayOrderContext) {
  const source = context && typeof context === "object" ? context : null;
  if (!source || !source.orderId) {
    return null;
  }
  const record = {
    orderId: String(source.orderId),
    fingerprint: String(source.fingerprint || ""),
    idempotencyKey: String(source.idempotencyKey || checkoutIdempotencyKey || ""),
    paymentMethod: String(source.paymentMethod || getSelectedPaymentMethod() || ""),
    updatedAt: new Date().toISOString()
  };
  try {
    localStorage.setItem(PENDING_GATEWAY_ORDER_STORAGE_KEY, JSON.stringify(record));
  } catch (error) {}
  return record;
}

function restorePendingGatewayOrderContext() {
  let stored = null;
  try {
    const raw = localStorage.getItem(PENDING_GATEWAY_ORDER_STORAGE_KEY);
    stored = raw ? JSON.parse(raw) : null;
  } catch (error) {
    stored = null;
  }
  if (!stored || typeof stored !== "object" || !stored.orderId) {
    return null;
  }
  const currentFingerprint = typeof getCurrentCartFingerprint === "function" ? getCurrentCartFingerprint() : "";
  if (stored.fingerprint && currentFingerprint && String(stored.fingerprint) !== String(currentFingerprint)) {
    clearPendingGatewayOrderContext();
    return null;
  }
  pendingGatewayOrderContext = {
    orderId: String(stored.orderId),
    fingerprint: String(stored.fingerprint || currentFingerprint || ""),
    idempotencyKey: String(stored.idempotencyKey || ""),
    paymentMethod: String(stored.paymentMethod || getSelectedPaymentMethod() || "")
  };
  if (stored.idempotencyKey) {
    checkoutIdempotencyKey = String(stored.idempotencyKey);
    try {
      localStorage.setItem(CHECKOUT_IDEMPOTENCY_STORAGE_KEY, checkoutIdempotencyKey);
    } catch (error) {}
  }
  return pendingGatewayOrderContext;
}

function clearPendingGatewayOrderContext() {
  pendingGatewayOrderContext = null;
  try {
    localStorage.removeItem(PENDING_GATEWAY_ORDER_STORAGE_KEY);
  } catch (error) {}
  hidePaymentRetryPanel();
}

async function retryPendingOnlinePayment() {
  if (!pendingGatewayOrderContext || !pendingGatewayOrderContext.orderId) {
    const restored = restorePendingGatewayOrderContext();
    if (!restored) {
      return;
    }
  }
  hidePaymentRetryPanel();
  await handlePlaceOrder();
}

async function createOrReuseOnlineOrder(session, orderPayload) {
  const currentFingerprint = getCurrentCartFingerprint();

  if (pendingGatewayOrderContext && pendingGatewayOrderContext.orderId) {
    if (pendingGatewayOrderContext.fingerprint && pendingGatewayOrderContext.fingerprint !== currentFingerprint) {
      pendingGatewayOrderContext = null;
      clearCheckoutCartFingerprint();
      writeCheckoutCartFingerprint(currentFingerprint);
      return createOrReuseOnlineOrder(session, orderPayload);
    }
    if (!pendingGatewayOrderContext.fingerprint) {
      pendingGatewayOrderContext.fingerprint = currentFingerprint;
      writeCheckoutCartFingerprint(currentFingerprint);
    }
    return {
      id: pendingGatewayOrderContext.orderId,
      reused: true
    };
  }

  const previousFingerprint = readCheckoutCartFingerprint();
  if (previousFingerprint && previousFingerprint !== currentFingerprint) {
    rotateCheckoutIdempotencyKey();
  }

  const nextFingerprint = currentFingerprint;
  const orderNonce = String(orderPayload.idempotencyKey || checkoutIdempotencyKey || "").trim();
  if (orderNonce) {
    writeCheckoutCartFingerprint(nextFingerprint);
  }

  const order = await postAuthed("/orders", orderPayload, session.token);
  pendingGatewayOrderContext = {
    orderId: order.id,
    fingerprint: nextFingerprint,
    idempotencyKey: orderPayload.idempotencyKey
  };
  writeCheckoutCartFingerprint(nextFingerprint);
  return order;
}

function setPlacingState(isPlacing) {
  placeOrderBtn.disabled = isPlacing;
  if (isPlacing) {
    placeOrderBtn.textContent = isGatewayBackedCheckout()
      ? `Opening ${paymentGatewayLabel}...`
      : "Placing order...";
    return;
  }
  updatePaymentCallToAction();
}

function createOfflineOrder(rows, paymentMethod, shippingAddress) {
  const { subtotal, shipping, tax, total, coupon } = getPricingBreakdown(rows);
  const deliverySlot = getSelectedDeliverySlot();
  const reservation = getReservationState(rows);
  const orderId = `OFFLINE-${Date.now()}`;
  const createdAt = new Date().toISOString();

  const orders = loadOfflineOrders();
  orders.unshift({
    id: orderId,
    createdAt,
    paymentMethod,
    paymentStatus: paymentMethod === "cod" ? "authorized" : "paid",
    status: "processing",
    statusHistory: [
      {
        key: "ordered",
        status: "processing",
        label: "Order placed",
        createdAt,
        inferred: false
      },
      {
        key: "processing",
        status: "processing",
        label: "Preparing for dispatch",
        createdAt,
        inferred: false
      }
    ],
    shippingAddress,
    deliverySlot,
    reservationUntil: reservation.hasLowStock ? reservation.reservationUntil.toISOString() : "",
    items: rows.map((row) => ({
      productId: String(row.id),
      name: row.name,
      price: Number(row.price || 0),
      quantity: Number(row.quantity || 1),
      lineTotal: Number(row.quantity || 1) * Number(row.price || 0),
      isRenewed: Boolean(row.isRenewed),
      renewedGrade: row.renewedGrade || null,
      warrantyDuration: row.warrantyDuration || (row.isRenewed ? "6 Months" : null)
      , protectionPlan: row.protectionPlan || null
    })),
    subtotal,
    shipping,
    tax,
    total,
    discount: Number(coupon.amount || 0),
    couponCode: coupon.code || "",
    exchangeDiscount: Number(getPricingBreakdown(rows).exchangeDiscount || 0),
    exchangeDetails: (() => {
      let exCart = {};
      try { exCart = JSON.parse(localStorage.getItem("electromart_exchange_cart_v1") || "{}"); } catch (e) {}
      const details = [];
      rows.forEach((r) => {
        const ex = exCart[String(r.id)];
        if (ex && ex.finalValue) {
          details.push({
            targetProductId: String(r.id),
            targetProductName: r.name,
            exchangeDeviceName: ex.modelName,
            category: ex.category,
            brand: ex.brand,
            imei: ex.imei,
            discountAmount: Number(ex.finalValue),
            status: "pending_pickup"
          });
        }
      });
      return details.length > 0 ? details : null;
    })()
  });
  try {
    localStorage.removeItem("electromart_exchange_cart_v1");
  } catch (e) {}
  saveOfflineOrders(orders);
  appendOfflineOrderNotification(orderId, createdAt, "ordered", "Order placed");

  if (paymentMethod === "wallet") {
    const curBal = getWalletBalance();
    const nextBal = Math.max(0, curBal - total);
    saveWalletBalance(nextBal);

    appendWalletTransaction({
      id: "txn_" + Date.now(),
      date: "Just now",
      description: `Paid for Order #${orderId}`,
      type: "orders",
      category: "debit",
      amount: total,
      status: "Successful"
    });

    const cashbackAmt = Math.round(total * 0.05 * 100) / 100;
    if (cashbackAmt > 0) {
      saveWalletBalance(nextBal + cashbackAmt);
      appendWalletTransaction({
        id: "txn_cb_" + Date.now(),
        date: "Just now",
        description: `5% Cashback on Order #${orderId}`,
        type: "cashback",
        category: "credit",
        amount: cashbackAmt,
        status: "Successful"
      });
    }
  }

  return orderId;
}

function getPaymentConfirmationDetails() {
  const method = getSelectedPaymentMethod();
  if (method === "wallet") {
    return {
      method: "wallet",
      walletId: "user@electromart",
      source: "ElectroMart Pay Balance"
    };
  }
  if (method === "upi") {
    return {
      method,
      upiId: String(upiIdEl.value || "").trim()
    };
  }
  if (method === "card") {
    return {
      method,
      cardName: String(cardNameEl.value || "").trim(),
      cardNumber: String(cardNumberEl.value || "").replace(/\s+/g, ""),
      expiry: String(cardExpiryEl.value || "").trim(),
      cvv: String(cardCvvEl.value || "").trim()
    };
  }
  if (method === "netbanking") {
    return {
      method,
      bankName: String(bankNameEl.value || "").trim()
    };
  }
  return {
    method
  };
}

async function handlePlaceOrder() {
  const session = getSessionOrRedirect();
  if (!session) {
    return;
  }

  const rows = getCartRows();
  if (rows.length === 0) {
    return;
  }

  if (!isAddressValid()) {
    if (typeof openAccordionStep === "function") {
      openAccordionStep(1);
    }
    showCheckoutToast({
      title: "Address incomplete",
      message: "Please fill all delivery address fields before placing your order.",
      tone: "warning"
    });
    return;
  }

  if (!isPaymentValid()) {
    if (typeof openAccordionStep === "function") {
      openAccordionStep(2);
    }
    showCheckoutToast({
      title: "Payment details required",
      message: "Please complete valid payment details for the selected payment method.",
      tone: "warning"
    });
    return;
  }

  const paymentMethod = getSelectedPaymentMethod();
  const shippingAddress = buildShippingAddress();
  const pricing = getPricingBreakdown(rows);
  const deliverySlot = getSelectedDeliverySlot();
  const reservation = getReservationState(rows);

  if (paymentMethod === "cod") {
    const codCheck = evaluateCodAvailability(pricing.total, getStorePolicy());
    if (!codCheck.available) {
      if (typeof openAccordionStep === "function") {
        openAccordionStep(2);
      }
      const codMessage = codCheck.reason === "cod_limit"
        ? checkoutT("p109_cod_blocked_limit", "Cash on Delivery is available only up to ₹{max}. Choose a prepaid payment method to continue.").replace("{max}", money(codCheck.codMaxAmount))
        : checkoutT("p109_cod_blocked_disabled", "Cash on Delivery is currently unavailable. Choose a prepaid payment method to continue.");
      showCheckoutToast({
        title: checkoutT("p109_cod_unavailable", "Cash on Delivery unavailable"),
        message: codMessage,
        tone: "warning",
        timeoutMs: 5600
      });
      return;
    }
  }

  if (getSelectedFulfillment() === "pickup" && !String(pickupStoreSelect && pickupStoreSelect.value || "").trim()) {
    openAccordionStep(3);
    showCheckoutToast({
      title: "Choose a pickup location",
      message: "Select the ElectroMart showroom or warehouse where you will collect this order.",
      tone: "warning"
    });
    return;
  }

  const orderNeedsOtp = paymentMethod === "cod" || Number(pricing.total || 0) >= 10000;
  if (orderNeedsOtp && (!orderOtpChallengeId || !String(orderOtpCodeInput && orderOtpCodeInput.value || "").trim())) {
    showOrderOtpPanel("Send and enter the 6-digit OTP before placing this order.");
    showCheckoutToast({
      title: "OTP required",
      message: "Cash on Delivery and orders of ₹10,000 or more need a 6-digit OTP before the order is accepted.",
      tone: "warning"
    });
    return;
  }

  const corporateDetails = collectCorporateDetails();
  if (!validateCorporateDetails(corporateDetails)) {
    showCheckoutToast({
      title: checkoutT("p133b_business_invoice_title", "Business invoice / GST details"),
      message: "Please correct the business GST details before placing the order.",
      tone: "warning"
    });
    if (typeof openAccordionStep === "function") {
      openAccordionStep(3);
    }
    return;
  }

  if (!apiAvailable) {
    if (!isOfflineDemoEnabled()) {
      showCheckoutToast({
        title: "Backend unavailable",
        message: `Backend is unavailable. ${getOfflineDemoHelpText()}`,
        tone: "error",
        timeoutMs: 5600
      });
      return;
    }
    if (rows.some((row) => row.isGiftCard)) {
      showCheckoutToast({
        title: "Gift card checkout unavailable",
        message: "Gift cards require confirmed online payment and cannot be purchased in offline demo mode.",
        tone: "error"
      });
      return;
    }
    const offlineOrderId = createOfflineOrder(rows, paymentMethod, shippingAddress);
    saveCartMap({});
    clearCouponState();
    clearCheckoutIdempotencyKey();
    clearCheckoutCartFingerprint();
    window.location.href = `thank-you.html?orderId=${encodeURIComponent(offlineOrderId)}`;
    return;
  }

  const exchangeSummary = getExchangeBreakdown(rows);
  if (exchangeSummary.hasUnissuedQuote) {
    showCheckoutToast({
      title: "Exchange quote needs renewal",
      message: "Remove the old exchange offer and request a new server quote before placing your order.",
      tone: "warning"
    });
    return;
  }
  const activeIdempotencyKey = ensureCheckoutIdempotencyGuard();
  const exchangeImeiByQuote = {};
  try {
    exchangeSummary.quotes.forEach((quote) => {
      exchangeImeiByQuote[quote.quoteId] = sessionStorage.getItem(`${EXCHANGE_IMEI_SESSION_PREFIX}${quote.quoteId}`) || "";
    });
  } catch (error) {}
  const orderPayload = {
    items: rows.map((row) => ({
      productId: String(row.productId || row.id),
      quantity: row.quantity,
      ...(row.isGiftCard && row.giftCard ? { giftCard: row.giftCard } : {})
    })),
    expectedSubtotal: Number((pricing.subtotal || rows.reduce((sum, row) => sum + Number(row.price || 0) * Number(row.quantity || 0), 0)).toFixed(2)),
    idempotencyKey: activeIdempotencyKey,
    shippingAddress,
    paymentMethod,
    giftCardClaimCode: String(checkoutGiftCardCode && checkoutGiftCardCode.value || "").trim().toUpperCase(),
    useWalletBalance: Boolean((checkoutUseWalletBalance && checkoutUseWalletBalance.checked) || paymentMethod === "wallet"),
    couponCode: pricing.coupon.code || undefined,
    loyaltyPointsToRedeem: Number(pricing.loyaltyPoints || 0),
    coinsToRedeem: Number(pricing.coins || 0),
    deliverySlot,
    deliverySpeed: getDeliverySpeed(),
    reservationUntil: reservation.hasLowStock ? reservation.reservationUntil.toISOString() : "",
    exchangeQuoteIds: exchangeSummary.quotes.map((quote) => quote.quoteId),
    exchangeImeiByQuote,
    fulfillment: getSelectedFulfillment(),
    ...(getSelectedFulfillment() === "pickup" ? {
      pickupStoreCode: String(pickupStoreSelect && pickupStoreSelect.value || ""),
      pickupIdType: String(pickupIdTypeSelect && pickupIdTypeSelect.value || "")
    } : {}),
    otpChannel: String(orderOtpChannel && orderOtpChannel.value || "whatsapp"),
    ...(orderOtpChallengeId ? {
      orderOtpChallengeId,
      orderOtpCode: String(orderOtpCodeInput && orderOtpCodeInput.value || "").trim()
    } : {}),
    ...(corporateDetails ? { corporateDetails } : {})
  };

  setPlacingState(true);
  try {
    let order;
    let payment;
    if (paymentMethod === "cod") {
      order = await postAuthed("/orders", orderPayload, session.token);
    } else {
      try {
        order = await createOrReuseOnlineOrder(session, orderPayload);
      } catch (error) {
        const lowerMessage = String(error.message || "").toLowerCase();
        if (pendingGatewayOrderContext?.orderId && error.status === 409 && lowerMessage.includes("already paid")) {
          const paidOrderId = order?.id || pendingGatewayOrderContext.orderId;
          saveCartMap({});
          clearCouponState();
          clearCheckoutIdempotencyKey();
          clearCheckoutCartFingerprint();
          pendingGatewayOrderContext = null;
          window.location.href = `thank-you.html?orderId=${encodeURIComponent(paidOrderId || "")}`;
          return;
        }
        if (error.status === 409 && lowerMessage.includes("refunded")) {
          pendingGatewayOrderContext = null;
          rotateCheckoutIdempotencyKey();
          clearCheckoutIdempotencyKey();
          clearCheckoutCartFingerprint();
          throw error;
        }
        if (pendingGatewayOrderContext?.orderId && (error.status === 404 || (error.status === 409 && lowerMessage.includes("cancelled")))) {
          pendingGatewayOrderContext = null;
          order = await createOrReuseOnlineOrder(session, orderPayload);
        } else {
          throw error;
        }
      }
    }

    updateWalletBalanceFromOrder(order);
    const amountDue = Number(order && order.paymentBreakdown && order.paymentBreakdown.amountDue);
    const fullyCoveredByServerValidatedSources = Number.isFinite(amountDue) && amountDue <= 0;
    if (!fullyCoveredByServerValidatedSources) {
      try {
        payment = await postAuthed("/payments/intent", { orderId: order.id, method: paymentMethod }, session.token);
      } catch (error) {
        const lowerMessage = String(error.message || "").toLowerCase();
        if (pendingGatewayOrderContext?.orderId && error.status === 409 && lowerMessage.includes("already paid")) {
          const paidOrderId = order?.id || pendingGatewayOrderContext.orderId;
          saveCartMap({});
          clearCouponState();
          clearCheckoutIdempotencyKey();
          clearCheckoutCartFingerprint();
          pendingGatewayOrderContext = null;
          window.location.href = `thank-you.html?orderId=${encodeURIComponent(paidOrderId || "")}`;
          return;
        }
        if (error.status === 409 && lowerMessage.includes("refunded")) {
          pendingGatewayOrderContext = null;
          rotateCheckoutIdempotencyKey();
          clearCheckoutIdempotencyKey();
          clearCheckoutCartFingerprint();
          throw error;
        }
        if (pendingGatewayOrderContext?.orderId && (error.status === 404 || (error.status === 409 && lowerMessage.includes("cancelled")))) {
          pendingGatewayOrderContext = null;
          order = await createOrReuseOnlineOrder(session, orderPayload);
          updateWalletBalanceFromOrder(order);
          const retryAmountDue = Number(order && order.paymentBreakdown && order.paymentBreakdown.amountDue);
          if (!Number.isFinite(retryAmountDue) || retryAmountDue > 0) {
            payment = await postAuthed("/payments/intent", { orderId: order.id, method: paymentMethod }, session.token);
          }
        } else {
          throw error;
        }
      }
    }

    if (paymentMethod !== "cod" && payment) {
      if (payment.checkoutProvider === "razorpay") {
        const checkoutOutcome = await openRazorpayCheckout(payment);
        if (checkoutOutcome.success) {
          await postAuthed(`/payments/${payment.id}/confirm`, {
            details: checkoutOutcome.response
          }, session.token);
        } else if (checkoutOutcome.failed) {
          try {
            await postAuthed(`/payments/${payment.id}/confirm`, {
              details: checkoutOutcome.response
            }, session.token);
          } catch (confirmError) {}
          persistPendingGatewayOrderContext(pendingGatewayOrderContext || {
            orderId: order && order.id,
            fingerprint: getCurrentCartFingerprint(),
            idempotencyKey: activeIdempotencyKey,
            paymentMethod
          });
          showPaymentRetryPanel({
            message: checkoutT("p133b_payment_retry_message", "Your order is saved. Retry securely without creating a duplicate order.")
          });
          return;
        } else {
          persistPendingGatewayOrderContext(pendingGatewayOrderContext || {
            orderId: order && order.id,
            fingerprint: getCurrentCartFingerprint(),
            idempotencyKey: activeIdempotencyKey,
            paymentMethod
          });
          showPaymentRetryPanel({
            message: checkoutT("p133b_payment_window_closed", "Payment window closed. Your order is pending payment and can be resumed.")
          });
          showCheckoutToast({
            title: "Payment window closed",
            message: "This order is still pending payment confirmation. If Razorpay confirms the payment later, your order will update automatically.",
            tone: "info",
            timeoutMs: 5600
          });
          return;
        }
      } else {
        await postAuthed(`/payments/${payment.id}/confirm`, {
          details: getPaymentConfirmationDetails()
        }, session.token);
      }
    }

    clearPendingGatewayOrderContext();
    if (Number(pricing.loyaltyPoints || 0) > 0) {
      loyaltyBalance = Math.max(0, loyaltyBalance - Number(pricing.loyaltyPoints));
    }
    loyaltyPointsApplied = 0;
    if (Number(pricing.coins || 0) > 0) {
      coinsBalance = Math.max(0, coinsBalance - Number(pricing.coins));
    }
    coinsApplied = 0;
    redeemCoinsEnabled = false;
    saveCartMap({});
    clearCouponState();
    clearCheckoutIdempotencyKey();
    clearCheckoutCartFingerprint();
    try {
      localStorage.removeItem("electromart_exchange_cart_v1");
    } catch (e) {}
    window.location.href = `thank-you.html?orderId=${encodeURIComponent(order.id)}`;
  } catch (error) {
    updateWalletBalanceFromOrder(error && error.payload && error.payload.order);
    const missingProductIds = extractMissingProductIdsFromError(error);
    if (missingProductIds.length > 0) {
      removeCartEntries(missingProductIds);
      removeCatalogEntries(missingProductIds);
      refreshCheckoutState();
      showCheckoutToast({
        title: "Cart updated",
        message: formatRemovedItemsMessage(missingProductIds),
        tone: "warning",
        timeoutMs: 5400
      });
      return;
    }
    const baseMessage = error.message || "Unable to place order right now.";
    if (error.payload && (error.payload.code === "ORDER_OTP_REQUIRED" || error.payload.code === "ORDER_OTP_INVALID")) {
      showOrderOtpPanel(baseMessage || "Send and enter the 6-digit OTP before placing this order.");
    }
    if (error.payload && error.payload.code === "COD_NOT_AVAILABLE") {
      orderOtpPanel && (orderOtpPanel.hidden = true);
      const codReasons = Array.isArray(error.payload.reasons) ? error.payload.reasons : [];
      const codServerMessage = codReasons.includes("store-settings-cod-limit")
        ? checkoutT("p109_cod_blocked_limit", "Cash on Delivery is available only up to ₹{max}. Choose a prepaid payment method to continue.")
          .replace("{max}", money(error.payload.codMaxAmount || getStorePolicy().codMaxAmount))
        : checkoutT("p109_cod_blocked_disabled", "Cash on Delivery is currently unavailable. Choose a prepaid payment method to continue.");
      showCheckoutToast({
        title: checkoutT("p109_cod_unavailable", "Cash on Delivery unavailable"),
        message: error.message || codServerMessage,
        tone: "error",
        timeoutMs: 5600
      });
      if (typeof openAccordionStep === "function") {
        openAccordionStep(2);
      }
      return;
    }
    const retryHint = error.status === 402 || (error.payload && error.payload.retryable)
      ? " Update your payment details and try again."
      : "";
    if (error.status === 402) {
      if (pendingGatewayOrderContext && pendingGatewayOrderContext.orderId) {
        persistPendingGatewayOrderContext(pendingGatewayOrderContext);
        showPaymentRetryPanel({
          message: `${baseMessage} ${checkoutT("p133b_payment_retry_message", "Your order is saved. Retry securely without creating a duplicate order.")}`
        });
      } else {
        clearCheckoutCartFingerprint();
      }
    }
    showCheckoutToast({
      title: "Order failed",
      message: `${baseMessage}${retryHint}`,
      tone: "error",
      timeoutMs: 5600
    });
  } finally {
    setPlacingState(false);
  }
}

function prefillAddressFromSession() {
  const session = readSession();
  let defaultSaved = null;
  try {
    const rawSaved = localStorage.getItem("electromart_saved_addresses_v1");
    if (rawSaved) {
      const list = JSON.parse(rawSaved);
      if (Array.isArray(list) && list.length > 0) {
        defaultSaved = list.find((a) => a.isDefault) || list[0];
      }
    }
  } catch (e) {}

  if (fullNameEl && !fullNameEl.value.trim()) {
    fullNameEl.value = defaultSaved?.name || session?.name || "John Doe";
  }
  if (emailIdEl && !emailIdEl.value.trim()) {
    emailIdEl.value = defaultSaved?.email || session?.email || "customer@example.com";
  }
  if (mobileNoEl && !mobileNoEl.value.trim()) {
    mobileNoEl.value = defaultSaved?.phone || session?.mobile || "9876543210";
  }
  if (pinCodeEl && !pinCodeEl.value.trim()) {
    pinCodeEl.value = defaultSaved?.pincode || "110001";
  }
  if (addressLineEl && !addressLineEl.value.trim()) {
    addressLineEl.value = defaultSaved?.address || "Flat 402, Royal Palms, Connaught Place";
  }
  if (cityNameEl && !cityNameEl.value.trim()) {
    cityNameEl.value = defaultSaved?.city || "New Delhi";
  }
  if (stateNameEl && !stateNameEl.value.trim()) {
    stateNameEl.value = defaultSaved?.state || "Delhi";
  }
}

function openAccordionStep(stepNum) {
  const step1Card = document.getElementById("step1Card");
  const step2Card = document.getElementById("step2Card");
  const step3Card = document.getElementById("step3Card");

  const step1Body = document.getElementById("step1Body");
  const step2Body = document.getElementById("step2Body");
  const step3Body = document.getElementById("step3Body");

  const step1ChangeBtn = document.getElementById("step1ChangeBtn");
  const step2ChangeBtn = document.getElementById("step2ChangeBtn");

  if (!step1Card || !step2Card || !step3Card) return;

  if (stepNum === 1) {
    step1Card.classList.add("active");
    if (step1Body) step1Body.hidden = false;
    if (step1ChangeBtn) step1ChangeBtn.hidden = true;

    step2Card.classList.remove("active");
    if (step2Body) step2Body.hidden = true;

    step3Card.classList.remove("active");
    if (step3Body) step3Body.hidden = true;

    step1Card.scrollIntoView({ behavior: "smooth", block: "start" });
  } else if (stepNum === 2) {
    step1Card.classList.remove("active");
    if (step1Body) step1Body.hidden = true;
    if (step1ChangeBtn) step1ChangeBtn.hidden = false;

    step2Card.classList.add("active");
    if (step2Body) step2Body.hidden = false;
    if (step2ChangeBtn) step2ChangeBtn.hidden = true;

    step3Card.classList.remove("active");
    if (step3Body) step3Body.hidden = true;

    step2Card.scrollIntoView({ behavior: "smooth", block: "start" });
  } else if (stepNum === 3) {
    step1Card.classList.remove("active");
    if (step1Body) step1Body.hidden = true;
    if (step1ChangeBtn) step1ChangeBtn.hidden = false;

    step2Card.classList.remove("active");
    if (step2Body) step2Body.hidden = true;
    if (step2ChangeBtn) step2ChangeBtn.hidden = false;

    step3Card.classList.add("active");
    if (step3Body) step3Body.hidden = false;

    step3Card.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function updateAddressSummary() {
  const addressSummaryText = document.getElementById("addressSummaryText");
  const addrPreviewName = document.getElementById("addrPreviewName");
  const addrPreviewDetails = document.getElementById("addrPreviewDetails");

  const name = fullNameEl ? fullNameEl.value.trim() : "";
  const address = addressLineEl ? addressLineEl.value.trim() : "";
  const city = cityNameEl ? cityNameEl.value.trim() : "";
  const state = stateNameEl ? stateNameEl.value.trim() : "";
  const pin = pinCodeEl ? pinCodeEl.value.trim() : "";

  if (addrPreviewName && name) {
    addrPreviewName.textContent = name;
  }
  if (addrPreviewDetails && address) {
    addrPreviewDetails.textContent = `${address}, ${city}, ${state} ${pin}`;
  }

  if (addressSummaryText) {
    if (name && address) {
      const selectedRadio = document.querySelector('input[name="selectedSavedAddr"]:checked');
      const tagLabel = selectedRadio && selectedRadio.value === "work" ? " (Work)" : " (Home)";
      addressSummaryText.textContent = `${name}${tagLabel}, ${address}, ${city} ${pin}`;
    } else {
      addressSummaryText.textContent = "";
    }
  }
}

function updatePaymentSummary() {
  const paymentSummaryText = document.getElementById("paymentSummaryText");
  const method = getSelectedPaymentMethod();
  updatePaymentMethodNotices(method);
  if (!paymentSummaryText) return;
  if (method === "wallet") {
    const bal = getWalletBalance();
    paymentSummaryText.textContent = `ElectroMart Pay Balance (Available: ₹${bal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`;
  } else if (method === "upi") {
    const upiVal = upiIdEl ? upiIdEl.value.trim() : "";
    paymentSummaryText.textContent = upiVal ? `ElectroMart Pay UPI: ${upiVal}` : "ElectroMart Pay UPI (Instant via UPI App)";
  } else if (method === "card") {
    const num = cardNumberEl ? cardNumberEl.value.replace(/\s+/g, "") : "";
    const last4 = num.length >= 4 ? num.slice(-4) : "XXXX";
    paymentSummaryText.textContent = `Credit/Debit Card ending in ${last4}`;
  } else if (method === "netbanking") {
    const bank = bankNameEl ? bankNameEl.value : "Net Banking";
    paymentSummaryText.textContent = `Net Banking (${bank || "Selected Bank"})`;
  } else if (method === "cod") {
    paymentSummaryText.textContent = "Cash on Delivery (Pay on Delivery)";
  }
  updateOrderOtpVisibility();
}

function setupAccordionFlow() {
  const step1Card = document.getElementById("step1Card");
  if (!step1Card) return;

  const useAddressBtn = document.getElementById("useAddressBtn");
  const usePaymentBtn = document.getElementById("usePaymentBtn");
  const step1ChangeBtn = document.getElementById("step1ChangeBtn");
  const step2ChangeBtn = document.getElementById("step2ChangeBtn");
  const stepPlaceOrderBtn = document.getElementById("stepPlaceOrderBtn");
  const toggleNewAddressLink = document.getElementById("toggleNewAddressLink");
  const newAddressForm = document.getElementById("newAddressForm");

  // Saved Address Cards handling (Home / Work)
  const addrCardDefault = document.getElementById("addrCardDefault");
  const addrCardWork = document.getElementById("addrCardWork");
  const savedAddrRadios = document.querySelectorAll('input[name="selectedSavedAddr"]');

  const SAVED_ADDRESSES_STORAGE_KEY = "electromart_saved_addresses_v1";

  function loadSavedAddressesForCheckout() {
    try {
      const raw = localStorage.getItem(SAVED_ADDRESSES_STORAGE_KEY);
      if (raw) {
        const list = JSON.parse(raw);
        if (Array.isArray(list) && list.length > 0) {
          const defaultItem = list.find((a) => a.isDefault) || list[0];
          const workItem = list.find((a) => a.type === "work" && a !== defaultItem) || list.find((a) => a !== defaultItem) || defaultItem;
          return {
            default: {
              name: defaultItem.name || "John Doe",
              phone: defaultItem.phone || "9876543210",
              email: defaultItem.email || "customer@example.com",
              address: defaultItem.address || "Flat 402, Royal Palms, Connaught Place",
              city: defaultItem.city || "New Delhi",
              state: defaultItem.state || "Delhi",
              pincode: defaultItem.pincode || "110001"
            },
            work: {
              name: workItem.name || "John Doe",
              phone: workItem.phone || "9876543210",
              email: workItem.email || "customer@example.com",
              address: workItem.address || "ElectroMart Tech Park, Building 4B, Cyber City, DLF Phase 2",
              city: workItem.city || "Gurugram",
              state: workItem.state || "Haryana",
              pincode: workItem.pincode || "122002"
            }
          };
        }
      }
    } catch (e) {}

    return {
      default: {
        name: "John Doe",
        phone: "9876543210",
        email: "customer@example.com",
        address: "Flat 402, Royal Palms, Connaught Place",
        city: "New Delhi",
        state: "Delhi",
        pincode: "110001"
      },
      work: {
        name: "John Doe",
        phone: "9876543210",
        email: "customer@example.com",
        address: "ElectroMart Tech Park, Building 4B, Cyber City, DLF Phase 2",
        city: "Gurugram",
        state: "Haryana",
        pincode: "122002"
      }
    };
  }

  const SAVED_ADDRESSES = loadSavedAddressesForCheckout();

  const addrPreviewName = document.getElementById("addrPreviewName");
  const addrPreviewDetails = document.getElementById("addrPreviewDetails");
  const addrPreviewPhone = document.getElementById("addrPreviewPhone");
  if (addrPreviewName) addrPreviewName.textContent = SAVED_ADDRESSES.default.name;
  if (addrPreviewDetails) addrPreviewDetails.textContent = `${SAVED_ADDRESSES.default.address}, ${SAVED_ADDRESSES.default.city} ${SAVED_ADDRESSES.default.pincode}`;
  if (addrPreviewPhone) addrPreviewPhone.textContent = SAVED_ADDRESSES.default.phone;

  if (addrCardWork) {
    const workDetailsEl = addrCardWork.querySelector(".amz-addr-details");
    const workPhoneEl = addrCardWork.querySelector(".amz-addr-phone span");
    const workNameEl = addrCardWork.querySelector("strong");
    if (workNameEl) workNameEl.textContent = SAVED_ADDRESSES.work.name;
    if (workDetailsEl) workDetailsEl.textContent = `${SAVED_ADDRESSES.work.address}, ${SAVED_ADDRESSES.work.city} ${SAVED_ADDRESSES.work.pincode}`;
    if (workPhoneEl) workPhoneEl.textContent = SAVED_ADDRESSES.work.phone;
  }

  function selectSavedAddress(type) {
    const addr = SAVED_ADDRESSES[type] || SAVED_ADDRESSES.default;
    if (fullNameEl) fullNameEl.value = addr.name;
    if (mobileNoEl) mobileNoEl.value = addr.phone;
    if (emailIdEl) emailIdEl.value = addr.email;
    if (addressLineEl) addressLineEl.value = addr.address;
    if (cityNameEl) cityNameEl.value = addr.city;
    if (stateNameEl) stateNameEl.value = addr.state;
    if (pinCodeEl) pinCodeEl.value = addr.pincode;

    if (addrCardDefault) addrCardDefault.classList.toggle("selected", type === "default");
    if (addrCardWork) addrCardWork.classList.toggle("selected", type === "work");

    updateAddressSummary();
  }

  savedAddrRadios.forEach((radio) => {
    radio.addEventListener("change", (e) => {
      selectSavedAddress(e.target.value);
    });
  });

  if (addrCardDefault) {
    addrCardDefault.addEventListener("click", () => {
      const radio = addrCardDefault.querySelector('input[type="radio"]');
      if (radio && !radio.checked) {
        radio.checked = true;
        selectSavedAddress("default");
      }
    });
  }

  if (addrCardWork) {
    addrCardWork.addEventListener("click", () => {
      const radio = addrCardWork.querySelector('input[type="radio"]');
      if (radio && !radio.checked) {
        radio.checked = true;
        selectSavedAddress("work");
      }
    });
  }

  if (toggleNewAddressLink) {
    toggleNewAddressLink.addEventListener("click", () => {
      if (newAddressForm) {
        newAddressForm.scrollIntoView({ behavior: "smooth", block: "center" });
        if (fullNameEl) fullNameEl.focus();
      }
    });
  }

  if (useAddressBtn) {
    useAddressBtn.addEventListener("click", () => {
      if (!isAddressValid()) {
        showCheckoutToast({
          title: "Address incomplete",
          message: "Please fill all delivery address fields before proceeding.",
          tone: "warning"
        });
        return;
      }
      updateAddressSummary();
      openAccordionStep(2);
    });
  }

  if (usePaymentBtn) {
    usePaymentBtn.addEventListener("click", () => {
      if (!isPaymentValid()) {
        showCheckoutToast({
          title: "Payment details required",
          message: "Please complete valid payment details for the selected method.",
          tone: "warning"
        });
        return;
      }
      updatePaymentSummary();
      openAccordionStep(3);
    });
  }

  if (step1ChangeBtn) {
    step1ChangeBtn.addEventListener("click", () => {
      openAccordionStep(1);
    });
  }

  if (step2ChangeBtn) {
    step2ChangeBtn.addEventListener("click", () => {
      openAccordionStep(2);
    });
  }

  if (stepPlaceOrderBtn) {
    stepPlaceOrderBtn.addEventListener("click", handlePlaceOrder);
  }

  [fullNameEl, mobileNoEl, pinCodeEl, addressLineEl, cityNameEl, stateNameEl].forEach((input) => {
    if (input) {
      input.addEventListener("input", updateAddressSummary);
    }
  });
  if (pinCodeEl) {
    pinCodeEl.addEventListener("input", renderCheckoutPinEstimate);
  }

  paymentMethodEls.forEach((radio) => {
    radio.addEventListener("change", () => {
      paymentMethodEls.forEach((el) => {
        const parentLabel = el.closest(".payment-option");
        if (parentLabel) parentLabel.classList.toggle("active", el.checked);
      });
      updatePaymentSummary();
    });
  });

  [upiIdEl, cardNumberEl, bankNameEl].forEach((input) => {
    if (input) {
      input.addEventListener("input", updatePaymentSummary);
    }
  });

  updateAddressSummary();
  updatePaymentSummary();
  renderCheckoutPinEstimate();
  renderPaymentGatewayReadiness();
}

async function initCheckout() {
  const session = getSessionOrRedirect();
  if (!session) {
    return;
  }

  // Empty Cart Protection: Redirect to cart.html if user navigates with zero items
  const isSmokeOrTest = Boolean(
    typeof window !== "undefined" && (
      window.__QA_SMOKE__ ||
      window.location.search.includes("smoke") ||
      window.location.search.includes("test") ||
      window.location.search.includes("qa") ||
      window.location.search.includes("no-redirect")
    )
  );
  const currentCartMap = loadCartMap();
  const totalCartItems = Object.values(currentCartMap).reduce((sum, q) => sum + Number(q || 0), 0);
  if (!isSmokeOrTest && totalCartItems <= 0) {
    window.location.replace("cart.html");
    return;
  }

  prefillAddressFromSession();
  showPaymentDetails(getSelectedPaymentMethod());
  setupAccordionFlow();

  try {
    await resolveApiBaseUrl();
  } catch (error) {
    setApiStatus(
      "disconnected",
      isOfflineDemoEnabled()
        ? "Backend offline: local demo checkout enabled."
        : `Backend offline: checkout disabled. ${getOfflineDemoHelpText()}`
    );
  }
  if (apiAvailable) {
    try {
      await fetchStoreSettings();
    } catch (error) {}
    try {
      await fetchAuthoritativeWalletBalance(session.token);
    } catch (error) {
      showCheckoutToast({
        title: "Wallet balance unavailable",
        message: error.message || "The server-verified wallet balance could not be loaded. You can continue without applying wallet funds.",
        tone: "warning"
      });
    }
    try {
      await fetchAuthoritativeLoyaltyBalance(session.token);
    } catch (error) {
      loyaltyBalance = 0;
      loyaltyBalanceLoaded = false;
      if (loyaltyRedeemMessage) {
        loyaltyRedeemMessage.textContent = checkoutT("p85_loyalty_unavailable_msg", "Loyalty points are temporarily unavailable.");
      }
    }
    try {
      await fetchAuthoritativeCoinsBalance(session.token);
    } catch (error) {
      coinsBalance = 0;
      coinsBalanceLoaded = false;
      if (coinsRedeemMessage) {
        coinsRedeemMessage.textContent = checkoutT("p99_coins_unavailable_msg", "ElectroMart Coins are temporarily unavailable.");
      }
    }
  }
  await fetchPaymentGatewayConfig();

  const removedUnavailableItems = await fetchProducts();
  refreshCheckoutState();
  if (restorePendingGatewayOrderContext()) {
    showPaymentRetryPanel();
  }
  if (apiAvailable) {
    try {
      await applyServerAutoCouponIfEligible();
    } catch (error) {}
  }
  if (removedUnavailableItems.length > 0) {
    showCheckoutToast({
      title: "Cart updated",
      message: formatRemovedItemsMessage(removedUnavailableItems),
      tone: "warning",
      timeoutMs: 5400
    });
  }
}

if (applyLoyaltyBtn) {
  applyLoyaltyBtn.addEventListener("click", () => {
    if (!loyaltyBalanceLoaded) {
      if (loyaltyRedeemMessage) {
        loyaltyRedeemMessage.textContent = checkoutT("p85_loyalty_unavailable_msg", "Loyalty points are temporarily unavailable.");
      }
      return;
    }
    const rows = typeof getCartRows === "function" ? getCartRows() : currentCheckoutRows;
    const breakdown = getPricingBreakdown(rows);
    const maxPoints = getMaxRedeemableLoyaltyPoints(breakdown.subtotal);
    loyaltyPointsApplied = Number(breakdown.loyaltyPoints || 0) > 0 ? 0 : maxPoints;
    renderSummary(rows);
  });
}

if (redeemCoinsToggle) {
  redeemCoinsToggle.addEventListener("change", () => {
    if (!coinsBalanceLoaded) {
      redeemCoinsEnabled = false;
      if (coinsRedeemMessage) {
        coinsRedeemMessage.textContent = checkoutT("p99_coins_unavailable_msg", "ElectroMart Coins are temporarily unavailable.");
      }
      renderSummary(typeof getCartRows === "function" ? getCartRows() : currentCheckoutRows);
      return;
    }
    const rows = typeof getCartRows === "function" ? getCartRows() : currentCheckoutRows;
    const breakdown = getPricingBreakdown(rows);
    const maxCoins = getMaxRedeemableCoins(breakdown.subtotal);
    redeemCoinsEnabled = Boolean(redeemCoinsToggle.checked);
    coinsApplied = redeemCoinsEnabled ? maxCoins : 0;
    renderSummary(rows);
  });
}

if (coinsRedeemInput) {
  const syncCoinInput = () => {
    const rows = typeof getCartRows === "function" ? getCartRows() : currentCheckoutRows;
    const breakdown = getPricingBreakdown(rows);
    const maxCoins = getMaxRedeemableCoins(breakdown.subtotal);
    const parsed = Math.floor(Number(coinsRedeemInput.value) || 0);
    if (parsed > 0) redeemCoinsEnabled = true;
    coinsApplied = Math.max(0, Math.min(parsed, maxCoins));
    renderSummary(rows);
  };
  coinsRedeemInput.addEventListener("input", syncCoinInput);
  coinsRedeemInput.addEventListener("change", syncCoinInput);
}

paymentMethodEls.forEach((element) => {
  element.addEventListener("change", () => {
    showPaymentDetails(getSelectedPaymentMethod());
    renderInstrumentChips();
  });
});

// Phase 61: delivery speed selection updates the INR summary immediately.
document.querySelectorAll('input[name="deliverySpeed"]').forEach((input) => {
  input.addEventListener("change", () => {
    saveDeliverySpeed(input.value);
    syncDeliverySpeedUI(input.value);
    renderSummary(currentCheckoutRows);
  });
});

// Phase 61: instrument chips follow gift card / wallet input changes.
["checkoutGiftCardCode", "checkoutUseWalletBalance", "paymentMethodWallet"].forEach((id) => {
  const element = document.getElementById(id);
  if (!element) return;
  const eventName = element.tagName === "INPUT" && element.type === "text" ? "input" : "change";
  element.addEventListener(eventName, renderInstrumentChips);
});

// Phase 44: re-quote the instalment whenever the bank or the tenure changes.
[emiBankEl, emiTenureEl].forEach((element) => {
  if (element && typeof element.addEventListener === "function") {
    element.addEventListener("change", () => {
      if (getSelectedPaymentMethod() === "emi") {
        updateEmiCheckoutSummary();
        updatePaymentCallToAction();
      }
    });
  }
});

if (applyCouponBtn) {
  applyCouponBtn.addEventListener("click", async () => {
    const code = normalizeCouponCode(couponInput?.value || "");
    if (!code) {
      clearCouponState();
      renderSummary(currentCheckoutRows);
      return;
    }
    const breakdown = getPricingBreakdown(currentCheckoutRows);
    const localCoupon = evaluateCoupon(code, breakdown.subtotal, breakdown.shipping);

    if (couponMessage) {
      couponMessage.textContent = "Checking promo code…";
      couponMessage.classList.remove("error");
    }
    applyCouponBtn.disabled = true;
    try {
      const server = await requestServerCouponValidation(
        code,
        currentCheckoutRows,
        breakdown.shipping
      );
      if (!server) {
        if (!localCoupon.valid) {
          if (couponMessage) {
            couponMessage.textContent = localCoupon.message;
            couponMessage.classList.add("error");
          }
          return;
        }
        saveCouponState({ code: localCoupon.code });
        renderSummary(currentCheckoutRows);
        return;
      }

      if (server.valid !== true) {
        clearCouponState();
        renderSummary(currentCheckoutRows);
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
        serverSubtotal: Number(server.subtotal !== undefined ? server.subtotal : breakdown.subtotal),
        serverShipping: Number(server.shipping !== undefined ? server.shipping : breakdown.shipping),
        serverMessage: server.message || `${appliedCode} applied`,
        ...(Array.isArray(server.coupons) ? { serverCoupons: server.coupons } : {}),
        ...(Array.isArray(server.couponBreakdown) ? { serverCouponBreakdown: server.couponBreakdown } : {})
      });
      renderSummary(currentCheckoutRows);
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
    renderSummary(currentCheckoutRows);
  });
}

if (deliverySlotSelect) {
  deliverySlotSelect.addEventListener("change", handleDeliverySlotChange);
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("storage", (e) => {
    if (e.key === CART_STORAGE_KEY || e.key === null || e.key === "electromart_protection_selection_v1") {
      refreshCheckoutState();
    }
    if (e.key === PAY_BALANCE_KEY) {
      syncWalletBalanceState();
      updatePaymentSummary();
    }
    if (e.key === "electromart_prime_status_v1") {
      renderSummary(currentCheckoutRows);
    }
  });

  window.addEventListener("electromart_pay_balance_updated", () => {
    syncWalletBalanceState();
    updatePaymentSummary();
  });

  const handleAfterSalesRefundRefresh = () => {
    const session = readSession();
    if (session && session.token && apiAvailable) {
      fetchAuthoritativeWalletBalance(session.token)
        .catch(() => {})
        .finally(() => {
          syncWalletBalanceState();
          updatePaymentSummary();
        });
      fetchAuthoritativeLoyaltyBalance(session.token).catch(() => {});
      fetchAuthoritativeCoinsBalance(session.token).catch(() => {});
      return;
    }
    syncWalletBalanceState();
    updatePaymentSummary();
  };
  window.addEventListener("electromart_return_updated", handleAfterSalesRefundRefresh);
  window.addEventListener("electromart_refund_settled", handleAfterSalesRefundRefresh);

  window.addEventListener("electromart_prime_updated", () => {
    renderSummary(currentCheckoutRows);
  });

  window.addEventListener("protection:updated", () => {
    const rows = refreshCheckoutState();
    currentCheckoutRows = rows;
  });
}

placeOrderBtn.addEventListener("click", handlePlaceOrder);

// Phase 133B: B2B credit indicator and online payment retry/resume wiring
const b2bCreditTermsRequestElement = document.getElementById("b2bCreditTermsRequest");
const b2bCreditTermDaysElement = document.getElementById("b2bCreditTermDays");
if (b2bCreditTermsRequestElement) {
  b2bCreditTermsRequestElement.addEventListener("change", updateCorporateCreditIndicator);
}
if (b2bCreditTermDaysElement) {
  b2bCreditTermDaysElement.addEventListener("change", updateCorporateCreditIndicator);
}
updateCorporateCreditIndicator();
const paymentRetryBtn = document.getElementById("paymentRetryBtn");
if (paymentRetryBtn) {
  paymentRetryBtn.addEventListener("click", retryPendingOnlinePayment);
}
const paymentResumeBtn = document.getElementById("paymentResumeBtn");
if (paymentResumeBtn) {
  paymentResumeBtn.addEventListener("click", retryPendingOnlinePayment);
}

// Phase 71: fulfillment, pickup and step-up OTP wiring
fulfillmentEls.forEach((element) => {
  element.addEventListener("change", updateFulfillmentUi);
});
if (pickupStoreSelect) {
  pickupStoreSelect.addEventListener("change", updateFulfillmentUi);
}
if (orderOtpSendBtn) {
  orderOtpSendBtn.addEventListener("click", requestOrderOtp);
}
updateFulfillmentUi();

window.ElectroMartCheckout = Object.freeze({
  PAYMENT_GATEWAY_METHODS,
  evaluateCheckoutPincode,
  evaluatePaymentSplitReadiness,
  evaluatePaymentGatewayReadiness,
  evaluateCodAvailability,
  ensureCheckoutIdempotencyGuard,
  renderCheckoutPinEstimate,
  renderPaymentGatewayReadiness
});

initCheckout();
