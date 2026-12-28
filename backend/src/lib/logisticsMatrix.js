/* ==========================================================================
   ElectroMart - Phase 106 Pan-India Logistics Zone Matrix & Seller KYC
   --------------------------------------------------------------------------
   Pure, side-effect-free domain logic shared by the logistics routes, the
   backend unit suite and the browser-side admin/seller pages:

     1. Four-zone Pan-India logistics matrix
          local   - Local / Intra-City
          metro   - Metro-to-Metro
          rest    - Rest of India (Tier-1/2/3)
          special - North-East & J&K / Ladakh Special Zone
     2. Configurable SLA days, base shipping rate, free-shipping threshold,
        COD toggle + COD handling fee, validated before persisting.
     3. 6-digit PIN-code rate + SLA simulator.
     4. Seller KYC validation: GSTIN (15 char), PAN (10 char), IFSC (11 char),
        PIN (6 digit), Indian State / UT, bank account, contact details.
     5. Seller lifecycle: Pending KYC -> Verified -> Active Partner with
        forward-only transitions and commission tier assignment.
   ========================================================================== */
"use strict";

const crypto = require("crypto");

const ZONE_IDS = ["local", "metro", "rest", "special"];

const LOGISTICS_ZONES = [
  {
    id: "local",
    label: "Local / Intra-City",
    description: "Same-city deliveries within the origin service area.",
    slaDays: 1,
    baseRate: 49
  },
  {
    id: "metro",
    label: "Metro-to-Metro",
    description: "Delhi NCR, Mumbai, Bengaluru, Chennai, Hyderabad, Kolkata, Pune and Ahmedabad.",
    slaDays: 2,
    baseRate: 89
  },
  {
    id: "rest",
    label: "Rest of India (Tier-1/2/3)",
    description: "All remaining serviceable PIN codes across Indian states and union territories.",
    slaDays: 4,
    baseRate: 129
  },
  {
    id: "special",
    label: "North-East & J&K / Ladakh Special Zone",
    description: "North-Eastern states, Sikkim, Jammu & Kashmir and Ladakh special handling.",
    slaDays: 7,
    baseRate: 199
  }
];

const DEFAULT_LOGISTICS_CONFIG = {
  zones: LOGISTICS_ZONES.map((zone) => ({ ...zone })),
  freeShippingThreshold: 999,
  codEnabled: true,
  codFee: 39,
  originPincode: "110001",
  updatedAt: null
};

/* --------------------------------------------------------------------------
   PIN code + zone inference
   -------------------------------------------------------------------------- */

const SPECIAL_ZONE_PREFIXES = [
  "18", // Jammu & Kashmir
  "19", // Jammu & Kashmir / Ladakh
  "78", // Assam
  "79", // North-East (Arunachal, Manipur, Meghalaya, Mizoram, Nagaland, Tripura)
  "737" // Sikkim
];

const METRO_PREFIXES = [
  "110", // Delhi
  "122", // Gurugram
  "201", // Noida / Ghaziabad
  "302", // Jaipur
  "380", // Ahmedabad
  "400", // Mumbai
  "411", // Pune
  "500", // Hyderabad
  "560", // Bengaluru
  "600", // Chennai
  "700" // Kolkata
];

function normalizePincode(value) {
  return String(value == null ? "" : value).replace(/\s+/g, "").trim();
}

function isValidPincode(value) {
  return /^[1-9][0-9]{5}$/.test(normalizePincode(value));
}

function pincodePrefix(pincode) {
  return normalizePincode(pincode).slice(0, 3);
}

function inferZoneFromPincode(pincode, originPincode) {
  const pin = normalizePincode(pincode);
  if (!isValidPincode(pin)) {
    return null;
  }
  const origin = normalizePincode(originPincode);
  const pinPrefix3 = pin.slice(0, 3);
  const pinPrefix2 = pin.slice(0, 2);

  if (isValidPincode(origin) && origin.slice(0, 3) === pinPrefix3) {
    return "local";
  }
  if (SPECIAL_ZONE_PREFIXES.some((prefix) => pin.startsWith(prefix))) {
    return "special";
  }
  if (METRO_PREFIXES.includes(pinPrefix3) || pinPrefix2 === "11") {
    return "metro";
  }
  return "rest";
}

/* --------------------------------------------------------------------------
   Config validation + normalisation
   -------------------------------------------------------------------------- */

function toFiniteNumber(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : NaN;
}

function validateLogisticsConfig(input) {
  const errors = [];
  const source = input && typeof input === "object" ? input : {};
  const zones = Array.isArray(source.zones) ? source.zones : [];

  for (const zoneId of ZONE_IDS) {
    const zone = zones.find((item) => item && String(item.id) === zoneId);
    if (!zone) {
      errors.push(`Missing logistics zone: ${zoneId}`);
      continue;
    }
    const sla = toFiniteNumber(zone.slaDays);
    if (!Number.isInteger(sla) || sla < 1 || sla > 14) {
      errors.push(`Zone ${zoneId} SLA days must be an integer between 1 and 14`);
    }
    const rate = toFiniteNumber(zone.baseRate);
    if (!Number.isFinite(rate) || rate < 0 || rate > 10000) {
      errors.push(`Zone ${zoneId} base rate must be between 0 and 10000 INR`);
    }
  }

  const threshold = toFiniteNumber(source.freeShippingThreshold);
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 100000) {
    errors.push("Free shipping threshold must be between 0 and 100000 INR");
  }
  if (typeof source.codEnabled !== "boolean") {
    errors.push("COD toggle must be a boolean");
  }
  const codFee = toFiniteNumber(source.codFee);
  if (!Number.isFinite(codFee) || codFee < 0 || codFee > 500) {
    errors.push("COD fee must be between 0 and 500 INR");
  }
  if (source.originPincode != null && source.originPincode !== "" && !isValidPincode(source.originPincode)) {
    errors.push("Origin PIN code must be a valid 6-digit Indian PIN code");
  }

  return { ok: errors.length === 0, errors };
}

function normalizeLogisticsConfig(input, previous) {
  const source = input && typeof input === "object" ? input : {};
  const base = previous && typeof previous === "object" ? previous : DEFAULT_LOGISTICS_CONFIG;
  const previousZones = Array.isArray(base.zones) ? base.zones : DEFAULT_LOGISTICS_CONFIG.zones;
  const sourceZones = Array.isArray(source.zones) ? source.zones : [];

  const zones = LOGISTICS_ZONES.map((definition) => {
    const prev = previousZones.find((item) => item && item.id === definition.id) || {};
    const incoming = sourceZones.find((item) => item && String(item.id) === definition.id) || {};
    const slaRaw = incoming.slaDays != null ? incoming.slaDays : (prev.slaDays != null ? prev.slaDays : definition.slaDays);
    const rateRaw = incoming.baseRate != null ? incoming.baseRate : (prev.baseRate != null ? prev.baseRate : definition.baseRate);
    const sla = Number(slaRaw);
    const rate = Number(rateRaw);
    return {
      id: definition.id,
      label: definition.label,
      description: definition.description,
      slaDays: Number.isFinite(sla) ? Math.round(sla) : definition.slaDays,
      baseRate: Number.isFinite(rate) ? Math.round(rate) : definition.baseRate
    };
  });

  const thresholdRaw = source.freeShippingThreshold != null
    ? source.freeShippingThreshold
    : (base.freeShippingThreshold != null ? base.freeShippingThreshold : DEFAULT_LOGISTICS_CONFIG.freeShippingThreshold);
  const threshold = Number(thresholdRaw);

  const codFeeRaw = source.codFee != null
    ? source.codFee
    : (base.codFee != null ? base.codFee : DEFAULT_LOGISTICS_CONFIG.codFee);
  const codFee = Number(codFeeRaw);

  const originRaw = source.originPincode != null
    ? source.originPincode
    : (base.originPincode != null ? base.originPincode : DEFAULT_LOGISTICS_CONFIG.originPincode);

  return {
    zones,
    freeShippingThreshold: Number.isFinite(threshold) ? Math.round(threshold) : DEFAULT_LOGISTICS_CONFIG.freeShippingThreshold,
    codEnabled: typeof source.codEnabled === "boolean"
      ? source.codEnabled
      : (typeof base.codEnabled === "boolean" ? base.codEnabled : DEFAULT_LOGISTICS_CONFIG.codEnabled),
    codFee: Number.isFinite(codFee) ? Math.round(codFee) : DEFAULT_LOGISTICS_CONFIG.codFee,
    originPincode: isValidPincode(originRaw) ? normalizePincode(originRaw) : DEFAULT_LOGISTICS_CONFIG.originPincode,
    updatedAt: source.updatedAt || base.updatedAt || null
  };
}

function findZone(config, zoneId) {
  const source = config && typeof config === "object" ? config : DEFAULT_LOGISTICS_CONFIG;
  const zones = Array.isArray(source.zones) ? source.zones : DEFAULT_LOGISTICS_CONFIG.zones;
  return zones.find((zone) => zone && zone.id === zoneId) || LOGISTICS_ZONES.find((zone) => zone.id === zoneId) || null;
}

/* --------------------------------------------------------------------------
   Rate + SLA simulator
   -------------------------------------------------------------------------- */

function calculateShippingQuote(configInput, payload = {}) {
  const config = normalizeLogisticsConfig(configInput || {}, configInput || {});
  const pincode = normalizePincode(payload.pincode);
  if (!isValidPincode(pincode)) {
    return { ok: false, error: "invalid_pincode", message: "Enter a valid 6-digit Indian PIN code." };
  }

  const originPincode = isValidPincode(payload.originPincode)
    ? normalizePincode(payload.originPincode)
    : config.originPincode;
  const zoneId = inferZoneFromPincode(pincode, originPincode);
  const zone = findZone(config, zoneId);
  if (!zone) {
    return { ok: false, error: "invalid_zone", message: "Logistics zone could not be resolved." };
  }

  const weightKg = Math.max(0.1, Number.isFinite(Number(payload.weightKg)) ? Number(payload.weightKg) : 0.5);
  const billableKg = Math.ceil(weightKg);
  const orderValue = Math.max(0, Number.isFinite(Number(payload.orderValue)) ? Number(payload.orderValue) : 0);
  const paymentMethod = String(payload.paymentMethod || "prepaid").toLowerCase() === "cod" ? "cod" : "prepaid";

  const baseRate = Number(zone.baseRate) || 0;
  const weightSurcharge = Math.max(0, billableKg - 1) * Math.round(baseRate * 0.25);
  const shippingCharge = baseRate + weightSurcharge;
  const freeShippingApplied = config.freeShippingThreshold > 0 && orderValue >= config.freeShippingThreshold;
  const payableShipping = freeShippingApplied ? 0 : shippingCharge;

  const codAvailable = config.codEnabled === true;
  if (paymentMethod === "cod" && !codAvailable) {
    return {
      ok: false,
      error: "cod_unavailable",
      message: "Cash on Delivery is currently unavailable for this service.",
      zone: zone.id,
      zoneLabel: zone.label
    };
  }
  const codFee = paymentMethod === "cod" ? Number(config.codFee) || 0 : 0;
  const totalCharge = payableShipping + codFee;

  const now = new Date();
  const estimatedDeliveryDate = new Date(now.getTime() + Math.max(1, Number(zone.slaDays) || 1) * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  return {
    ok: true,
    pincode,
    originPincode,
    zone: zone.id,
    zoneLabel: zone.label,
    slaDays: Number(zone.slaDays),
    estimatedDeliveryDate,
    baseRate,
    billableWeightKg: billableKg,
    weightSurcharge,
    shippingCharge,
    freeShippingApplied,
    freeShippingThreshold: config.freeShippingThreshold,
    codAvailable,
    paymentMethod,
    codFee,
    totalCharge,
    currency: "INR"
  };
}

/* --------------------------------------------------------------------------
   Indian States & Union Territories
   -------------------------------------------------------------------------- */

const INDIAN_STATES_AND_UTS = [
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chhattisgarh",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
  "Andaman and Nicobar Islands",
  "Chandigarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Jammu and Kashmir",
  "Ladakh",
  "Lakshadweep",
  "Puducherry"
];

const GST_STATE_CODES = {
  "01": "Jammu and Kashmir",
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
  "25": "Daman and Diu",
  "26": "Dadra and Nagar Haveli and Daman and Diu",
  "27": "Maharashtra",
  "28": "Andhra Pradesh",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman and Nicobar Islands",
  "36": "Telangana",
  "37": "Andhra Pradesh",
  "38": "Ladakh"
};

const COMMISSION_TIERS = [
  { id: "standard", label: "Standard Partner", commissionPercent: 8, description: "Pay-as-you-sell access with standard settlement." },
  { id: "growth", label: "Growth Partner", commissionPercent: 6, description: "Lower commission for consistent monthly volume." },
  { id: "enterprise", label: "Enterprise Partner", commissionPercent: 4, description: "Best rates for high-volume national brands." }
];

const SELLER_LIFECYCLE_STAGES = ["pending_kyc", "verified", "active_partner"];
const SELLER_STATUSES = ["pending_kyc", "verified", "active_partner", "rejected"];

const SELLER_CATEGORIES = ["electronics", "accessories", "appliances", "printers"];

/* --------------------------------------------------------------------------
   KYC validators
   -------------------------------------------------------------------------- */

function normalizeUpper(value) {
  return String(value == null ? "" : value).replace(/\s+/g, "").trim().toUpperCase();
}

function validateGstin(value) {
  const gstin = normalizeUpper(value);
  if (gstin.length !== 15) {
    return { ok: false, error: "GSTIN must be exactly 15 characters." };
  }
  if (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
    return { ok: false, error: "GSTIN format is invalid." };
  }
  const stateCode = gstin.slice(0, 2);
  if (!GST_STATE_CODES[stateCode]) {
    return { ok: false, error: "GSTIN state code is not a valid Indian state code." };
  }
  return { ok: true, value: gstin, stateCode };
}

function validatePan(value) {
  const pan = normalizeUpper(value);
  if (pan.length !== 10) {
    return { ok: false, error: "PAN must be exactly 10 characters." };
  }
  if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
    return { ok: false, error: "PAN format is invalid." };
  }
  if (!/^[PCHFATBLJG]$/.test(pan[3])) {
    return { ok: false, error: "PAN entity type character is invalid." };
  }
  return { ok: true, value: pan };
}

function validateIfsc(value) {
  const ifsc = normalizeUpper(value);
  if (ifsc.length !== 11) {
    return { ok: false, error: "IFSC must be exactly 11 characters." };
  }
  if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) {
    return { ok: false, error: "IFSC format is invalid." };
  }
  return { ok: true, value: ifsc };
}

function validatePincode(value) {
  const pin = normalizePincode(value);
  if (!isValidPincode(pin)) {
    return { ok: false, error: "PIN code must be a valid 6-digit Indian PIN code." };
  }
  return { ok: true, value: pin };
}

function isValidIndianState(value) {
  const state = String(value || "").trim();
  return INDIAN_STATES_AND_UTS.includes(state);
}

function validateEmail(value) {
  const email = String(value || "").trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

function validateIndianPhone(value) {
  const digits = String(value || "").replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

function validateSellerApplication(payload = {}) {
  const errors = [];
  const source = payload && typeof payload === "object" ? payload : {};

  const legalName = String(source.legalName || "").trim();
  if (legalName.length < 3 || legalName.length > 120) {
    errors.push({ field: "legalName", message: "Legal business name is required (3-120 characters)." });
  }
  const brandName = String(source.brandName || "").trim();
  if (brandName.length < 2 || brandName.length > 80) {
    errors.push({ field: "brandName", message: "Brand name is required (2-80 characters)." });
  }
  const email = String(source.email || "").trim().toLowerCase();
  if (!validateEmail(email)) {
    errors.push({ field: "email", message: "Enter a valid email address." });
  }
  const phone = validateIndianPhone(source.phone);
  if (!phone) {
    errors.push({ field: "phone", message: "Enter a valid 10-digit Indian mobile number." });
  }

  const gstinResult = validateGstin(source.gstin);
  if (!gstinResult.ok) errors.push({ field: "gstin", message: gstinResult.error });
  const panResult = validatePan(source.pan);
  if (!panResult.ok) errors.push({ field: "pan", message: panResult.error });
  const ifscResult = validateIfsc(source.ifsc);
  if (!ifscResult.ok) errors.push({ field: "ifsc", message: ifscResult.error });

  const bankAccountName = String(source.bankAccountName || "").trim();
  if (bankAccountName.length < 3) {
    errors.push({ field: "bankAccountName", message: "Bank account holder name is required." });
  }
  const bankAccountNumber = String(source.bankAccountNumber || "").replace(/\s+/g, "");
  if (!/^[0-9]{9,18}$/.test(bankAccountNumber)) {
    errors.push({ field: "bankAccountNumber", message: "Bank account number must be 9 to 18 digits." });
  }

  const pincodeResult = validatePincode(source.pincode);
  if (!pincodeResult.ok) errors.push({ field: "pincode", message: pincodeResult.error });
  const state = String(source.state || "").trim();
  if (!isValidIndianState(state)) {
    errors.push({ field: "state", message: "Select a valid Indian State or Union Territory." });
  }
  const city = String(source.city || "").trim();
  if (city.length < 2 || city.length > 80) {
    errors.push({ field: "city", message: "City is required." });
  }
  const category = String(source.category || "").trim().toLowerCase();
  if (!SELLER_CATEGORIES.includes(category)) {
    errors.push({ field: "category", message: "Select a valid seller category." });
  }
  if (source.termsAccepted !== true) {
    errors.push({ field: "termsAccepted", message: "Accept the ElectroMart seller terms to continue." });
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: [],
    value: {
      legalName,
      brandName,
      email,
      phone,
      category,
      gstin: gstinResult.value,
      pan: panResult.value,
      ifsc: ifscResult.value,
      bankAccountName,
      bankAccountNumber,
      pincode: pincodeResult.value,
      state,
      city,
      termsAccepted: true
    }
  };
}

/* --------------------------------------------------------------------------
   Seller application lifecycle
   -------------------------------------------------------------------------- */

function normalizeCommissionTier(value, fallback = "standard") {
  const tierId = String(value || "").trim().toLowerCase();
  const match = COMMISSION_TIERS.find((tier) => tier.id === tierId);
  return match ? match.id : fallback;
}

function findCommissionTier(value) {
  const tierId = normalizeCommissionTier(value, "standard");
  return COMMISSION_TIERS.find((tier) => tier.id === tierId) || COMMISSION_TIERS[0];
}

function hashCapabilityToken(token) {
  return crypto.createHash("sha256").update(String(token || ""), "utf8").digest("hex");
}

function verifySellerCapabilityToken(application, token) {
  if (!application || typeof application !== "object") return false;
  const expectedHash = String(application.capabilityTokenHash || "").trim().toLowerCase();
  const provided = String(token || "").trim();
  if (!/^[0-9a-f]{64}$/.test(expectedHash) || !/^[0-9a-f]{64}$/i.test(provided)) {
    return false;
  }
  const expected = Buffer.from(expectedHash, "hex");
  const actual = Buffer.from(hashCapabilityToken(provided), "hex");
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function createSellerApplication(payload, options = {}) {
  const validation = validateSellerApplication(payload);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors };
  }
  const now = new Date().toISOString();
  const id = options.id || `EM-SELLER-${crypto.randomUUID()}`;
  const capabilityToken = options.capabilityToken || crypto.randomBytes(32).toString("hex");
  const application = {
    id,
    ...validation.value,
    capabilityTokenHash: hashCapabilityToken(capabilityToken),
    status: "pending_kyc",
    lifecycle: ["pending_kyc"],
    commissionTier: normalizeCommissionTier(options.commissionTier, "standard"),
    reviewNotes: "",
    createdAt: now,
    updatedAt: now
  };
  return { ok: true, application, capabilityToken };
}

function validateLifecycleTransition(fromStatus, toStatus) {
  const from = String(fromStatus || "").trim().toLowerCase();
  const to = String(toStatus || "").trim().toLowerCase();
  if (to === "rejected") {
    return { ok: from !== "active_partner", error: from === "active_partner" ? "Active partners cannot be rejected." : null };
  }
  const fromIndex = SELLER_LIFECYCLE_STAGES.indexOf(from);
  const toIndex = SELLER_LIFECYCLE_STAGES.indexOf(to);
  if (toIndex === -1) {
    return { ok: false, error: `Unknown lifecycle stage: ${to}` };
  }
  if (fromIndex === -1) {
    return { ok: false, error: `Application status ${from} cannot advance.` };
  }
  if (toIndex <= fromIndex) {
    return { ok: false, error: `Lifecycle must move forward from ${from} to ${to}.` };
  }
  if (toIndex !== fromIndex + 1) {
    return { ok: false, error: "Lifecycle stages must advance one step at a time." };
  }
  return { ok: true, error: null };
}

function advanceSellerLifecycle(application, options = {}) {
  if (!application || typeof application !== "object") {
    return { ok: false, error: "Seller application not found." };
  }
  const target = String(options.status || options.to || "").trim().toLowerCase();
  const transition = validateLifecycleTransition(application.status || "pending_kyc", target);
  if (!transition.ok) {
    return { ok: false, error: transition.error };
  }
  const now = options.now || new Date().toISOString();
  const next = {
    ...application,
    status: target,
    updatedAt: now
  };
  const history = Array.isArray(application.lifecycle) ? application.lifecycle.slice() : [application.status || "pending_kyc"];
  history.push(target);
  next.lifecycle = history;

  if (target === "verified" || target === "active_partner") {
    next.commissionTier = normalizeCommissionTier(options.commissionTier, application.commissionTier || "standard");
  }
  if (options.reviewNotes != null) {
    next.reviewNotes = String(options.reviewNotes).trim().slice(0, 300);
  }
  if (target === "rejected") {
    next.rejectionReason = String(options.reviewNotes || "KYC verification failed.").trim().slice(0, 300);
  }
  if (target === "verified") {
    next.verifiedAt = now;
  }
  if (target === "active_partner") {
    next.activatedAt = now;
  }
  return { ok: true, application: next };
}

function maskEmail(value) {
  const email = String(value || "").trim();
  if (!email) return "";
  const atIndex = email.indexOf("@");
  if (atIndex <= 0) return "*".repeat(Math.min(6, Math.max(1, email.length)));
  const local = email.slice(0, atIndex);
  const domain = email.slice(atIndex + 1);
  const visible = local.slice(0, Math.min(2, Math.max(1, local.length)));
  return `${visible}${"*".repeat(Math.max(3, local.length - visible.length))}@${domain}`;
}

function maskPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length <= 4) return "*".repeat(digits.length);
  return `${"*".repeat(digits.length - 4)}${digits.slice(-4)}`;
}

function maskIdentifier(value, visibleStart = 2, visibleEnd = 2) {
  const normalized = String(value || "").trim();
  if (!normalized) return "";
  if (normalized.length <= visibleStart + visibleEnd) {
    return "*".repeat(normalized.length);
  }
  const suffix = visibleEnd > 0 ? normalized.slice(-visibleEnd) : "";
  return `${normalized.slice(0, visibleStart)}${"*".repeat(normalized.length - visibleStart - visibleEnd)}${suffix}`;
}

function buildSellerView(application) {
  if (!application || typeof application !== "object") {
    return null;
  }
  const tier = findCommissionTier(application.commissionTier);
  const account = String(application.bankAccountNumber || "");
  const maskedAccount = account.length >= 4 ? `${"*".repeat(Math.max(0, account.length - 4))}${account.slice(-4)}` : account;
  return {
    id: application.id,
    legalName: application.legalName,
    brandName: application.brandName,
    emailMasked: maskEmail(application.email),
    phoneMasked: maskPhone(application.phone),
    category: application.category,
    gstinMasked: maskIdentifier(application.gstin, 2, 3),
    panMasked: maskIdentifier(application.pan, 2, 1),
    ifscMasked: maskIdentifier(application.ifsc, 4, 0),
    bankAccountNameMasked: maskIdentifier(application.bankAccountName, 2, 2),
    bankAccountMasked: maskedAccount,
    pincode: application.pincode,
    state: application.state,
    city: application.city,
    status: application.status,
    lifecycle: Array.isArray(application.lifecycle) ? application.lifecycle.slice() : [application.status],
    commissionTier: tier.id,
    commissionPercent: tier.commissionPercent,
    commissionLabel: tier.label,
    reviewNotes: application.reviewNotes || "",
    createdAt: application.createdAt,
    updatedAt: application.updatedAt
  };
}

module.exports = {
  ZONE_IDS,
  LOGISTICS_ZONES,
  DEFAULT_LOGISTICS_CONFIG,
  INDIAN_STATES_AND_UTS,
  GST_STATE_CODES,
  COMMISSION_TIERS,
  SELLER_LIFECYCLE_STAGES,
  SELLER_STATUSES,
  SELLER_CATEGORIES,
  normalizePincode,
  isValidPincode,
  inferZoneFromPincode,
  validateLogisticsConfig,
  normalizeLogisticsConfig,
  findZone,
  calculateShippingQuote,
  validateGstin,
  validatePan,
  validateIfsc,
  validatePincode,
  isValidIndianState,
  validateSellerApplication,
  normalizeCommissionTier,
  findCommissionTier,
  createSellerApplication,
  hashCapabilityToken,
  verifySellerCapabilityToken,
  maskEmail,
  maskPhone,
  maskIdentifier,
  validateLifecycleTransition,
  advanceSellerLifecycle,
  buildSellerView
};
