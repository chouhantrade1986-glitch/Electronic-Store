/* ==========================================================================
   ElectroMart - Phase 110 GST Input Tax Credit (ITC) corporate portal engine
   --------------------------------------------------------------------------
   Corporate buyers register a verified GSTIN profile, view the input tax
   credit available on their settled B2B invoices and file period-wise ITC
   claims. Every figure is recomputed from the persisted order's GST invoice
   split (CGST + SGST for intra-state, IGST for inter-state) so client-supplied
   totals are never trusted. Cancelled, refunded and unpaid orders are excluded
   from eligibility.
   ========================================================================== */
"use strict";

const { randomBytes } = require("crypto");
const { getStateFromGstin, isValidGstinFormat } = require("./gstinVerification");
const { buildGstInvoice, normalizeStateName } = require("./gstInvoice");

const CURRENCY = "INR";
const ITC_CLAIM_STATUSES = Object.freeze(["filed", "reversed"]);
const ELIGIBLE_PAYMENT_STATUSES = new Set(["paid", "authorized"]);

function roundCurrency(value) {
  return Number((Number(value || 0) + Number.EPSILON).toFixed(2));
}

function formatINR(value) {
  const numeric = roundCurrency(Math.max(0, Number(value) || 0));
  const wholeAmount = Math.abs(numeric - Math.round(numeric)) < 1e-9;
  const fixed = wholeAmount ? numeric.toFixed(0) : numeric.toFixed(2);
  const parts = fixed.split(".");
  const whole = parts[0];
  const lastThree = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest
    ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${lastThree}`
    : lastThree;
  return `₹${grouped}${parts[1] ? `.${parts[1]}` : ""}`;
}

function normalizeText(value, maxLength = 500) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, maxLength);
}

function normalizeGstin(value) {
  return normalizeText(value, 15).toUpperCase().replace(/\s+/g, "");
}

function isCancelled(order) {
  return String(order && order.status || "").trim().toLowerCase() === "cancelled";
}

function isRefunded(order) {
  const paymentStatus = String(order && order.paymentStatus || "").trim().toLowerCase();
  const refundStatus = String(order && order.refundStatus || "").trim().toLowerCase();
  return Boolean(order && order.refunded === true)
    || paymentStatus === "refunded"
    || refundStatus === "refunded"
    || refundStatus === "partial_refund";
}

function ensureItcCollections(db) {
  if (!db || typeof db !== "object") {
    return { profiles: [], claims: [] };
  }
  if (!Array.isArray(db.itcProfiles)) db.itcProfiles = [];
  if (!Array.isArray(db.itcClaims)) db.itcClaims = [];
  return { profiles: db.itcProfiles, claims: db.itcClaims };
}

function normalizePeriod(value) {
  const raw = normalizeText(value, 7);
  if (!raw) return "";
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(raw)) return null;
  return raw;
}

function periodForDate(value) {
  const date = new Date(value || Date.now());
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function profilePublicView(profile) {
  if (!profile || typeof profile !== "object") return null;
  return {
    id: profile.id,
    userId: profile.userId,
    gstin: profile.gstin,
    companyName: profile.companyName,
    legalName: profile.legalName || "",
    state: profile.state || getStateFromGstin(profile.gstin),
    registrationStatus: profile.registrationStatus || "verified",
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt
  };
}

function createOrUpdateItcProfile(db, user, payload = {}, options = {}) {
  if (!user || !user.id) {
    return { ok: false, status: 401, code: "AUTH_REQUIRED", message: "Sign in to manage ITC profiles." };
  }
  const source = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const gstin = normalizeGstin(source.gstin);
  const companyName = normalizeText(source.companyName || source.businessName || source.tradeName, 160);
  const legalName = normalizeText(source.legalName, 160);
  const errors = [];
  if (!isValidGstinFormat(gstin)) errors.push("A valid 15-character GSTIN is required.");
  if (companyName.length < 2) errors.push("companyName is required.");
  if (errors.length) {
    return { ok: false, status: 400, code: "INVALID_ITC_PROFILE", errors, message: errors[0] };
  }

  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const { profiles } = ensureItcCollections(db);
  const existing = profiles.find((profile) => profile
    && String(profile.userId) === String(user.id)
    && normalizeGstin(profile.gstin) === gstin);
  const iso = new Date(now).toISOString();
  if (existing) {
    existing.companyName = companyName;
    existing.legalName = legalName || existing.legalName || companyName;
    existing.state = getStateFromGstin(gstin);
    existing.updatedAt = iso;
    return { ok: true, status: 200, profile: profilePublicView(existing), created: false };
  }
  const profile = {
    id: `EM-ITC-PROFILE-${randomBytes(5).toString("hex").toUpperCase()}`,
    userId: String(user.id),
    gstin,
    companyName,
    legalName: legalName || companyName,
    state: getStateFromGstin(gstin),
    registrationStatus: "verified",
    createdAt: iso,
    updatedAt: iso
  };
  profiles.push(profile);
  return { ok: true, status: 201, profile: profilePublicView(profile), created: true };
}

function listItcProfiles(db, user) {
  if (!user || !user.id) return [];
  const { profiles } = ensureItcCollections(db);
  return profiles
    .filter((profile) => profile && String(profile.userId) === String(user.id))
    .map(profilePublicView);
}

function findItcProfile(db, user, gstin) {
  if (!user || !user.id) return null;
  const key = normalizeGstin(gstin);
  if (!key) return null;
  const { profiles } = ensureItcCollections(db);
  return profiles.find((profile) => profile
    && String(profile.userId) === String(user.id)
    && normalizeGstin(profile.gstin) === key) || null;
}

function orderMatchesGstin(order, gstin) {
  if (!order || typeof order !== "object") return false;
  const corporate = order.corporateDetails && typeof order.corporateDetails === "object"
    ? order.corporateDetails
    : {};
  const candidates = [
    corporate.gstin,
    order.gstin,
    order.buyerGstin,
    order.customerGstin
  ].map(normalizeGstin).filter(Boolean);
  return candidates.includes(gstin);
}

function evaluateOrderItcEligibility(order, profile) {
  if (!order || typeof order !== "object") {
    return { eligible: false, reason: "invalid_order" };
  }
  const gstin = normalizeGstin(profile && profile.gstin);
  if (!isValidGstinFormat(gstin)) return { eligible: false, reason: "invalid_gstin" };
  if (isCancelled(order)) return { eligible: false, reason: "order_cancelled" };
  if (isRefunded(order)) return { eligible: false, reason: "order_refunded" };
  if (!orderMatchesGstin(order, gstin)) return { eligible: false, reason: "gstin_mismatch" };
  const paymentStatus = String(order.paymentStatus || "").trim().toLowerCase();
  if (!ELIGIBLE_PAYMENT_STATUSES.has(paymentStatus)) {
    return { eligible: false, reason: "payment_not_settled" };
  }
  return { eligible: true, reason: "eligible" };
}

function computeOrderItcEntry(order, db, profile) {
  const gstin = normalizeGstin(profile && profile.gstin);
  const corporate = order && order.corporateDetails && typeof order.corporateDetails === "object"
    ? order.corporateDetails
    : {};
  const invoice = buildGstInvoice(
    {
      ...order,
      buyerGstin: gstin,
      customerName: corporate.companyName || order.customerName || (profile && profile.companyName) || "Corporate Buyer"
    },
    {
      products: Array.isArray(db && db.products) ? db.products : [],
      placeOfSupply: normalizeStateName(corporate.placeOfSupply)
    }
  );
  return {
    id: `ITC-${String(order.id || "")}`,
    orderId: String(order.id || ""),
    invoiceNumber: invoice.invoiceNumber,
    orderDate: order.createdAt || invoice.issuedAt,
    period: periodForDate(order.createdAt || invoice.issuedAt),
    gstin,
    companyName: corporate.companyName || (profile && profile.companyName) || "",
    placeOfSupply: invoice.placeOfSupply,
    supplyType: invoice.taxType === "CGST_SGST" ? "intra_state" : "inter_state",
    taxableValue: roundCurrency(invoice.taxableValue),
    cgst: roundCurrency(invoice.cgstTotal),
    sgst: roundCurrency(invoice.sgstTotal),
    igst: roundCurrency(invoice.igstTotal),
    totalItc: roundCurrency(invoice.taxTotal),
    currency: CURRENCY
  };
}

function buildItcLedger(db, profile, ordersOverride) {
  const { claims } = ensureItcCollections(db);
  const orders = Array.isArray(ordersOverride)
    ? ordersOverride
    : (Array.isArray(db && db.orders) ? db.orders : []);
  const profileUserId = String(profile && profile.userId || "");
  const profileGstin = normalizeGstin(profile && profile.gstin);
  const scopedClaims = claims
    .filter((claim) => claim
      && Array.isArray(claim.orderIds)
      && (!profileUserId || String(claim.userId || "") === profileUserId)
      && (!profileGstin || normalizeGstin(claim.gstin) === profileGstin))
    .slice()
    .sort((left, right) => new Date(left.filedAt || 0).getTime() - new Date(right.filedAt || 0).getTime());

  const claimByOrder = new Map();
  scopedClaims.forEach((claim) => {
    claim.orderIds.forEach((orderId) => {
      const key = String(orderId);
      const existing = claimByOrder.get(key);
      if (existing && existing.status !== "reversed" && claim.status === "reversed") {
        return;
      }
      claimByOrder.set(key, claim);
    });
  });
  const entries = [];
  orders.forEach((order) => {
    const eligibility = evaluateOrderItcEligibility(order, profile);
    if (!eligibility.eligible) return;
    const entry = computeOrderItcEntry(order, db, profile);
    const claim = claimByOrder.get(entry.orderId);
    const reversedClaim = Boolean(claim && claim.status === "reversed");
    entry.claimStatus = claim && !reversedClaim ? "claimed" : "available";
    entry.claimId = claim && !reversedClaim ? claim.id : "";
    entry.lastClaimId = claim ? claim.id : "";
    entry.claimPeriod = claim && !reversedClaim ? claim.period : "";
    entry.claimReversed = reversedClaim;
    entries.push(entry);
  });
  entries.sort((left, right) => new Date(right.orderDate || 0).getTime() - new Date(left.orderDate || 0).getTime());
  return entries;
}

function buildItcSummary(db, profile, options = {}) {
  if (!profile) {
    return {
      ok: false,
      code: "ITC_PROFILE_NOT_FOUND",
      message: "Add a GSTIN profile to view input tax credit."
    };
  }
  const ledger = buildItcLedger(db, profile, options.orders);
  const period = normalizePeriod(options.period);
  if (period === null) {
    return { ok: false, status: 400, code: "INVALID_ITC_PERIOD", message: "Period must use YYYY-MM format." };
  }
  const filtered = period ? ledger.filter((entry) => entry.period === period) : ledger;
  const totals = filtered.reduce((acc, entry) => {
    acc.taxableValue = roundCurrency(acc.taxableValue + entry.taxableValue);
    acc.cgst = roundCurrency(acc.cgst + entry.cgst);
    acc.sgst = roundCurrency(acc.sgst + entry.sgst);
    acc.igst = roundCurrency(acc.igst + entry.igst);
    acc.totalItc = roundCurrency(acc.totalItc + entry.totalItc);
    if (entry.claimStatus === "available") {
      acc.availableItc = roundCurrency(acc.availableItc + entry.totalItc);
      acc.availableCgst = roundCurrency(acc.availableCgst + entry.cgst);
      acc.availableSgst = roundCurrency(acc.availableSgst + entry.sgst);
      acc.availableIgst = roundCurrency(acc.availableIgst + entry.igst);
      acc.availableCount += 1;
    } else if (entry.claimStatus === "claimed") {
      acc.claimedItc = roundCurrency(acc.claimedItc + entry.totalItc);
      acc.claimedCgst = roundCurrency(acc.claimedCgst + entry.cgst);
      acc.claimedSgst = roundCurrency(acc.claimedSgst + entry.sgst);
      acc.claimedIgst = roundCurrency(acc.claimedIgst + entry.igst);
      acc.claimedCount += 1;
    }
    return acc;
  }, {
    taxableValue: 0,
    cgst: 0,
    sgst: 0,
    igst: 0,
    totalItc: 0,
    availableItc: 0,
    availableCgst: 0,
    availableSgst: 0,
    availableIgst: 0,
    claimedItc: 0,
    claimedCgst: 0,
    claimedSgst: 0,
    claimedIgst: 0,
    availableCount: 0,
    claimedCount: 0
  });

  const { claims } = ensureItcCollections(db);
  const profileClaims = claims
    .filter((claim) => claim && String(claim.userId) === String(profile.userId)
      && normalizeGstin(claim.gstin) === normalizeGstin(profile.gstin))
    .sort((left, right) => new Date(right.filedAt || 0).getTime() - new Date(left.filedAt || 0).getTime());
  const scopedClaims = period
    ? profileClaims.filter((claim) => String(claim.period || "") === period)
    : profileClaims;
  const activeScopedClaims = scopedClaims.filter((claim) => claim.status !== "reversed");
  const reversedScopedClaims = scopedClaims.filter((claim) => claim.status === "reversed");
  const totalClaimedItc = roundCurrency(activeScopedClaims.reduce((sum, claim) => sum + Number(claim.totalItc || 0), 0));
  const reversedItc = roundCurrency(reversedScopedClaims.reduce((sum, claim) => sum + Number(claim.totalItc || 0), 0));
  const summaryConsistent = Math.abs(roundCurrency(totals.availableItc + totals.claimedItc) - totals.totalItc) <= 0.01
    && Math.abs(roundCurrency(totals.cgst + totals.sgst + totals.igst) - totals.totalItc) <= 0.02;

  const periods = Array.from(new Set(ledger.map((entry) => entry.period).filter(Boolean)))
    .sort()
    .reverse();

  return {
    ok: true,
    currency: CURRENCY,
    gstin: normalizeGstin(profile.gstin),
    profile: profilePublicView(profile),
    period: period || null,
    periods,
    summary: {
      ...totals,
      entryCount: filtered.length,
      claimCount: scopedClaims.length,
      activeClaimCount: activeScopedClaims.length,
      reversedClaimCount: reversedScopedClaims.length,
      totalClaimedItc,
      reversedItc,
      summaryConsistent,
      taxableValueFormatted: formatINR(totals.taxableValue),
      totalItcFormatted: formatINR(totals.totalItc),
      availableItcFormatted: formatINR(totals.availableItc),
      claimedItcFormatted: formatINR(totals.claimedItc)
    },
    ledger: filtered,
    claims: scopedClaims.map((claim) => ({ ...claim })),
    generatedAt: new Date().toISOString()
  };
}

function createItcClaim(db, profile, user, payload = {}, options = {}) {
  if (!profile) {
    return { ok: false, status: 404, code: "ITC_PROFILE_NOT_FOUND", message: "Add a GSTIN profile before filing an ITC claim." };
  }
  const source = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const rawOrderIds = Array.isArray(source.orderIds) ? source.orderIds : [];
  const orderIds = Array.from(new Set(rawOrderIds.map((id) => normalizeText(id, 120)).filter(Boolean)));
  if (!orderIds.length) {
    return { ok: false, status: 400, code: "INVALID_ITC_CLAIM", message: "Select at least one eligible invoice for the ITC claim." };
  }
  const periodInput = normalizePeriod(source.period);
  if (periodInput === null) {
    return { ok: false, status: 400, code: "INVALID_ITC_PERIOD", message: "Period must use YYYY-MM format." };
  }
  const ledger = buildItcLedger(db, profile);
  const byOrder = new Map(ledger.map((entry) => [entry.orderId, entry]));
  const selected = [];
  for (const orderId of orderIds) {
    const entry = byOrder.get(orderId);
    if (!entry) {
      return { ok: false, status: 400, code: "ITC_INVOICE_INELIGIBLE", message: `Invoice ${orderId} is not eligible for input tax credit.` };
    }
    if (entry.claimStatus !== "available") {
      return { ok: false, status: 409, code: "ITC_ALREADY_CLAIMED", message: `Invoice ${orderId} has already been included in an ITC claim.` };
    }
    selected.push(entry);
  }
  const periods = new Set(selected.map((entry) => entry.period).filter(Boolean));
  const period = periodInput || (periods.size === 1 ? Array.from(periods)[0] : periodForDate());
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const totals = selected.reduce((acc, entry) => {
    acc.taxableValue = roundCurrency(acc.taxableValue + entry.taxableValue);
    acc.cgst = roundCurrency(acc.cgst + entry.cgst);
    acc.sgst = roundCurrency(acc.sgst + entry.sgst);
    acc.igst = roundCurrency(acc.igst + entry.igst);
    acc.totalItc = roundCurrency(acc.totalItc + entry.totalItc);
    return acc;
  }, { taxableValue: 0, cgst: 0, sgst: 0, igst: 0, totalItc: 0 });

  const { claims } = ensureItcCollections(db);
  const claim = {
    id: `EM-ITC-CLM-${randomBytes(6).toString("hex").toUpperCase()}`,
    userId: String(user && user.id || profile.userId),
    profileId: profile.id,
    gstin: normalizeGstin(profile.gstin),
    companyName: profile.companyName,
    period,
    orderIds: selected.map((entry) => entry.orderId),
    invoiceNumbers: selected.map((entry) => entry.invoiceNumber),
    ...totals,
    currency: CURRENCY,
    status: "filed",
    filedBy: String(user && user.id || ""),
    filedAt: new Date(now).toISOString()
  };
  claims.push(claim);
  return { ok: true, status: 201, claim, summary: buildItcSummary(db, profile) };
}

function reverseItcClaim(db, profile, claimId, actor, options = {}) {
  const { claims } = ensureItcCollections(db);
  const claim = claims.find((entry) => entry
    && entry.id === normalizeText(claimId, 120)
    && String(entry.userId) === String(profile && profile.userId || "")
    && normalizeGstin(entry.gstin) === normalizeGstin(profile && profile.gstin));
  if (!claim) {
    return { ok: false, status: 404, code: "ITC_CLAIM_NOT_FOUND", message: "ITC claim not found." };
  }
  if (claim.status === "reversed") {
    return { ok: false, status: 409, code: "ITC_CLAIM_ALREADY_REVERSED", message: "This ITC claim is already reversed." };
  }
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  claim.status = "reversed";
  claim.reversedAt = new Date(now).toISOString();
  claim.reversedBy = String(actor && actor.id || "");
  if (options.reason) {
    claim.reverseReason = normalizeText(options.reason, 400);
  }
  return { ok: true, status: 200, claim, summary: buildItcSummary(db, profile) };
}

module.exports = {
  CURRENCY,
  ELIGIBLE_PAYMENT_STATUSES,
  ITC_CLAIM_STATUSES,
  buildItcLedger,
  buildItcSummary,
  computeOrderItcEntry,
  createItcClaim,
  createOrUpdateItcProfile,
  ensureItcCollections,
  evaluateOrderItcEligibility,
  findItcProfile,
  formatINR,
  listItcProfiles,
  normalizeGstin,
  normalizePeriod,
  profilePublicView,
  reverseItcClaim
};
