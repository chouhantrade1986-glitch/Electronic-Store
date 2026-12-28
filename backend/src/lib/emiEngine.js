/* ==========================================================================
   ElectroMart - Phase 109 server-backed Bank EMI Calculator engine
   --------------------------------------------------------------------------
   Deterministic reducing-balance arithmetic shared by /api/emi endpoints.
   The formulas, partner banks, rate adjustments, hash-derived eligibility
   bands and mandate identifiers mirror the storefront EMI engine so the same
   request resolves to the same numbers in the browser and on the server.
   ========================================================================== */
"use strict";

const MIN_PRINCIPAL = 10000;
const MAX_PRINCIPAL = 10000000;
const MAX_RATE_PERCENT = 48;
const DEFAULT_TENURE = 9;
const SUPPORTED_TENURES = Object.freeze([3, 6, 9, 12, 18, 24]);
const RATE_SCALE = 100;
const TENURE_DISCOUNT = Object.freeze({ 3: 150, 6: 75, 9: 25, 12: 0, 18: -25, 24: -50 });

const BANKS = Object.freeze([
  { code: "HDFC", name: "HDFC Bank", baseRateHundredths: 1350, processingFee: 350, maxTenure: 24, minPrincipal: 10000, maxPrincipal: 2000000, zeroCostTenures: [6, 9], note: "Familiar for salaried accounts" },
  { code: "ICICI", name: "ICICI Bank", baseRateHundredths: 1275, processingFee: 300, maxTenure: 24, minPrincipal: 15000, maxPrincipal: 2000000, zeroCostTenures: [9], note: "Popular with salaried customers" },
  { code: "SBI", name: "State Bank of India", baseRateHundredths: 1325, processingFee: 250, maxTenure: 24, minPrincipal: 10000, maxPrincipal: 2500000, zeroCostTenures: [6, 9, 12], note: "Lowest processing fee of the group" },
  { code: "AXIS", name: "Axis Bank", baseRateHundredths: 1400, processingFee: 400, maxTenure: 24, minPrincipal: 15000, maxPrincipal: 1500000, zeroCostTenures: [9], note: "Longest tenure on high tickets" },
  { code: "KOTAK", name: "Kotak Mahindra Bank", baseRateHundredths: 1375, processingFee: 350, maxTenure: 18, minPrincipal: 20000, maxPrincipal: 1000000, zeroCostTenures: [6], note: "Six-month zero-cost window" },
  { code: "PNB", name: "Punjab National Bank", baseRateHundredths: 1250, processingFee: 200, maxTenure: 18, minPrincipal: 10000, maxPrincipal: 750000, zeroCostTenures: [12], note: "Lowest base rate of the group" }
]);

const CREDIT_BANDS = Object.freeze([
  { min: 1000000, limit: 600000 },
  { min: 750000, limit: 500000 },
  { min: 500000, limit: 400000 },
  { min: 300000, limit: 300000 },
  { min: 180000, limit: 200000 },
  { min: 100000, limit: 150000 },
  { min: 60000, limit: 120000 },
  { min: 30000, limit: 80000 },
  { min: 10000, limit: 60000 },
  { min: 0, limit: 50000 }
]);
const TENURE_LADDER = Object.freeze([24, 18, 12, 9, 6, 3]);
const FREQUENCIES = Object.freeze({ monthly: true, quarterly: true });
const CODE_ALPHABET = "0123456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const CODE_LENGTH = 6;

function roundCurrency(value) {
  return Number((Number(value || 0) + Number.EPSILON).toFixed(2));
}

function formatInrAmount(value) {
  const amount = Math.round(Number(value) || 0);
  const sign = amount < 0 ? "-" : "";
  const digits = String(Math.abs(amount));
  const lastThree = digits.slice(-3);
  const rest = digits.slice(0, -3);
  const grouped = rest
    ? `${rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",")},${lastThree}`
    : lastThree;
  return `${sign}\u20B9${grouped}`;
}

function purchaseAmountRangeMessage() {
  return `Purchase amount must be between ${formatInrAmount(MIN_PRINCIPAL)} and ${formatInrAmount(MAX_PRINCIPAL)}.`;
}

function roundWholeRupees(value) {
  return Math.floor(Number(value || 0) + 0.5);
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function numberOr(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function hashString(input) {
  let hash = 2166136261;
  const text = String(input);
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function buildReference(prefix, seed) {
  let token = "";
  let state = hashString(seed);
  for (let index = 0; index < CODE_LENGTH; index += 1) {
    state = hashString(`EM|EMI|${prefix}|${state}|${index}|${seed}`);
    token += CODE_ALPHABET.charAt(state % CODE_ALPHABET.length);
  }
  return `${prefix}${token}`;
}

function principalAdjustment(principal) {
  if (principal >= 200000) return -50;
  if (principal >= 100000) return -25;
  if (principal >= 50000) return 0;
  return 75;
}

function getBankByCode(code) {
  const normalized = String(code || "").trim().toUpperCase();
  return BANKS.find((bank) => bank.code === normalized) || null;
}

function calculateEmi(input = {}) {
  const safeInput = input && typeof input === "object" ? input : {};
  let principal = numberOr(safeInput.principal, 0);
  if (!Number.isFinite(principal)) principal = 0;
  principal = Math.max(0, principal);

  let annualRate = numberOr(safeInput.annualRate, 0);
  if (!Number.isFinite(annualRate)) annualRate = 0;
  annualRate = clamp(annualRate, 0, MAX_RATE_PERCENT);

  let tenureMonths = roundWholeRupees(numberOr(safeInput.tenureMonths, DEFAULT_TENURE));
  if (!Number.isFinite(tenureMonths)) tenureMonths = DEFAULT_TENURE;
  tenureMonths = clamp(tenureMonths, 1, 60);

  const monthlyRate = annualRate / 12 / 100;
  let monthlyInstallment;
  if (monthlyRate === 0) {
    monthlyInstallment = principal / tenureMonths;
  } else {
    const growth = Math.pow(1 + monthlyRate, tenureMonths);
    monthlyInstallment = (principal * monthlyRate * growth) / (growth - 1);
  }
  if (!Number.isFinite(monthlyInstallment) || monthlyInstallment < 0) monthlyInstallment = 0;

  // Product identity keeps totalAmount and monthlyInstallment exact so
  // totalAmount === monthlyInstallment * tenureMonths never drifts.
  const totalAmount = monthlyInstallment * tenureMonths;
  const totalInterest = Math.max(0, totalAmount - principal);
  const installmentRounded = roundWholeRupees(monthlyInstallment);
  const lastInstallment = totalAmount - installmentRounded * (tenureMonths - 1);
  return {
    principal,
    annualRate,
    monthlyRate,
    tenureMonths,
    monthlyInstallment,
    totalInterest,
    totalAmount,
    installmentRounded,
    lastInstallment,
    currency: "INR"
  };
}

function effectiveRateHundredths(bank, principal, tenureMonths) {
  const discount = Object.prototype.hasOwnProperty.call(TENURE_DISCOUNT, tenureMonths)
    ? TENURE_DISCOUNT[tenureMonths]
    : 0;
  return Math.max(0, bank.baseRateHundredths - discount + principalAdjustment(principal));
}

function bankAccepts(bank, principal, tenureMonths) {
  return principal >= bank.minPrincipal && principal <= bank.maxPrincipal && tenureMonths <= bank.maxTenure;
}

function getBankOffers(input = {}) {
  const safeInput = input && typeof input === "object" ? input : {};
  let principal = numberOr(safeInput.principal, 0);
  if (!Number.isFinite(principal)) principal = 0;
  principal = Math.max(0, principal);

  let tenureMonths = roundWholeRupees(numberOr(safeInput.tenureMonths, DEFAULT_TENURE));
  if (!Number.isFinite(tenureMonths)) tenureMonths = DEFAULT_TENURE;
  tenureMonths = SUPPORTED_TENURES.includes(tenureMonths) ? tenureMonths : DEFAULT_TENURE;

  const offers = [];
  BANKS.forEach((bank) => {
    if (!bankAccepts(bank, principal, tenureMonths)) return;
    const rateHundredths = effectiveRateHundredths(bank, principal, tenureMonths);
    const emi = calculateEmi({ principal, annualRate: rateHundredths / RATE_SCALE, tenureMonths });
    const zeroCostEligible = bank.zeroCostTenures.includes(tenureMonths) && principal >= 30000;
    offers.push({
      bankCode: bank.code,
      bankName: bank.name,
      effectiveRate: rateHundredths / RATE_SCALE,
      processingFee: bank.processingFee,
      processingFeeWithTax: roundWholeRupees(bank.processingFee * 1.18),
      zeroCostEligible,
      monthlyInstallment: emi.monthlyInstallment,
      installmentRounded: emi.installmentRounded,
      lastInstallment: emi.lastInstallment,
      totalInterest: emi.totalInterest,
      totalAmount: emi.totalAmount,
      costOnZeroCost: roundWholeRupees(bank.processingFee * 1.18),
      tenureMonths,
      maxTenure: bank.maxTenure,
      minPrincipal: bank.minPrincipal,
      maxPrincipal: bank.maxPrincipal,
      note: bank.note,
      currency: "INR"
    });
  });
  offers.sort((left, right) => {
    if (left.effectiveRate !== right.effectiveRate) return left.effectiveRate - right.effectiveRate;
    if (left.processingFee !== right.processingFee) return left.processingFee - right.processingFee;
    return left.bankCode < right.bankCode ? -1 : (left.bankCode > right.bankCode ? 1 : 0);
  });
  return offers;
}

function parseIsoDateParts(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function formatDateParts(year, month, day) {
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addMonthsIso(startDate, count) {
  const normalized = startDate instanceof Date && Number.isFinite(startDate.getTime())
    ? startDate.toISOString()
    : String(startDate || new Date().toISOString());
  const civil = parseIsoDateParts(normalized);
  if (!civil) return "";
  const total = civil.year * 12 + (civil.month - 1) + count;
  const year = Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12 + 1;
  const day = Math.min(civil.day, daysInMonth(year, month));
  return formatDateParts(year, month, day);
}

function buildRepaymentSchedule(emi, startDate = new Date()) {
  const plan = emi && emi.tenureMonths && emi.totalAmount !== undefined ? emi : calculateEmi(emi || {});
  const slips = [];
  for (let index = 1; index <= plan.tenureMonths; index += 1) {
    const isLast = index === plan.tenureMonths;
    slips.push({
      sequence: index,
      dueDate: addMonthsIso(startDate, index),
      amount: isLast ? plan.lastInstallment : plan.installmentRounded,
      isLast
    });
  }
  return slips;
}

function normalizePan(value) {
  return String(value === null || value === undefined ? "" : value)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 10);
}

function normalizePhone(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/[^0-9]/g, "")
    .slice(0, 10);
}

function normalizeAccount(value) {
  return String(value === null || value === undefined ? "" : value)
    .replace(/\s/g, "")
    .slice(0, 18);
}

function normalizeIfsc(value) {
  return String(value === null || value === undefined ? "" : value)
    .toUpperCase()
    .replace(/\s/g, "")
    .slice(0, 11);
}

const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const PHONE_PATTERN = /^[6-9][0-9]{9}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;
const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
const ACCOUNT_PATTERN = /^[0-9]{9,18}$/;

function isValidPan(value) {
  return PAN_PATTERN.test(normalizePan(value));
}
function isValidPhone(value) {
  return PHONE_PATTERN.test(normalizePhone(value));
}
function isValidEmail(value) {
  return EMAIL_PATTERN.test(String(value || "").trim());
}
function isValidIfsc(value) {
  return IFSC_PATTERN.test(normalizeIfsc(value));
}
function isValidAccount(value) {
  return ACCOUNT_PATTERN.test(normalizeAccount(value));
}

function creditLimitForPan(pan) {
  const normalized = normalizePan(pan);
  if (!PAN_PATTERN.test(normalized)) return 0;
  const seed = hashString(`EM|EMI|LIMIT|${normalized}`);
  const band = CREDIT_BANDS[seed % CREDIT_BANDS.length];
  return band.limit;
}

function maxTenureFor(principal, creditLimit) {
  for (const months of TENURE_LADDER) {
    const plan = calculateEmi({ principal, annualRate: 13.5, tenureMonths: months });
    if (plan.monthlyInstallment <= creditLimit / 2) return months;
  }
  return TENURE_LADDER[TENURE_LADDER.length - 1];
}

function checkEmiEligibility(input = {}) {
  const safeInput = input && typeof input === "object" ? input : {};
  const pan = normalizePan(safeInput.pan);
  const phone = normalizePhone(safeInput.phone);
  const email = String(safeInput.email || "").trim().slice(0, 120);
  let amount = numberOr(safeInput.amount !== undefined ? safeInput.amount : safeInput.principal, 0);
  if (!Number.isFinite(amount)) amount = 0;
  amount = Math.max(0, amount);

  const panOk = PAN_PATTERN.test(pan);
  const phoneOk = PHONE_PATTERN.test(phone);
  const emailOk = EMAIL_PATTERN.test(email);
  const amountOk = amount >= MIN_PRINCIPAL && amount <= MAX_PRINCIPAL;
  const creditLimit = creditLimitForPan(pan);
  const withinLimit = amountOk && amount <= creditLimit;
  const eligible = panOk && phoneOk && emailOk && withinLimit;
  let maxTenure = eligible ? maxTenureFor(amount, creditLimit) : Math.min(DEFAULT_TENURE, TENURE_LADDER[TENURE_LADDER.length - 1]);
  if (!Number.isFinite(maxTenure) || maxTenure <= 0) maxTenure = DEFAULT_TENURE;

  const checks = [
    { key: "emi_check_pan", ok: panOk },
    { key: "emi_check_phone", ok: phoneOk },
    { key: "emi_check_email", ok: emailOk },
    { key: "emi_check_amount", ok: amountOk },
    { key: "emi_check_limit", ok: withinLimit }
  ];
  const reasonKey = eligible
    ? "emi_eligibility_yes"
    : (!panOk ? "emi_eligibility_bad_pan"
      : !phoneOk ? "emi_eligibility_bad_phone"
        : !emailOk ? "emi_eligibility_bad_email"
          : !amountOk ? "emi_eligibility_bad_amount"
            : "emi_eligibility_over_limit");
  const reason = eligible
    ? "Your details pass the format and plausibility checks."
    : (!panOk ? "Enter a valid PAN in the format ABCDE1234F."
      : !phoneOk ? "Enter a valid 10-digit Indian mobile number."
        : !emailOk ? "Enter a valid email address."
          : !amountOk ? purchaseAmountRangeMessage()
            : "This amount exceeds the indicative limit for the PAN provided.");
  return {
    ok: true,
    eligible,
    reasons: eligible ? [] : [reason],
    creditLimit: Math.max(0, creditLimit),
    maxTenure,
    amount,
    panLastFour: pan ? pan.slice(-4) : "",
    checks,
    reasonKey,
    reason,
    currency: "INR"
  };
}

function setupEmiMandate(input = {}) {
  const safeInput = input && typeof input === "object" ? input : {};
  const bankCode = String(safeInput.bankCode || "").trim().toUpperCase().slice(0, 12);
  const accountNumber = normalizeAccount(safeInput.accountNumber);
  const ifsc = normalizeIfsc(safeInput.ifsc);
  const frequency = String(safeInput.frequency || "").trim().toLowerCase().slice(0, 12);
  const maxAmount = numberOr(safeInput.maxAmount, 0);
  const refuse = (reasonKey, reason) => ({
    ok: false,
    success: false,
    reasons: [reason],
    reasonKey,
    reason,
    mandateId: "",
    status: "",
    bankCode
  });

  const bank = getBankByCode(bankCode);
  if (!bank) return refuse("emi_mandate_bad_bank", "Choose one of the partner banks listed above.");
  if (!ACCOUNT_PATTERN.test(accountNumber)) return refuse("emi_mandate_bad_account", "An account number is nine to eighteen digits.");
  if (!IFSC_PATTERN.test(ifsc)) return refuse("emi_mandate_bad_ifsc", "An IFSC code is four letters, a zero, then six letters or digits.");
  if (!(maxAmount > 0) || maxAmount > MAX_PRINCIPAL) return refuse("emi_mandate_bad_amount", "Set a collection ceiling above zero.");
  if (!Object.prototype.hasOwnProperty.call(FREQUENCIES, frequency)) return refuse("emi_mandate_bad_frequency", "Choose monthly or quarterly collection.");
  if (ifsc.slice(0, 4) !== bank.code) return refuse("emi_mandate_bank_mismatch", "Those account details do not belong to the bank you chose.");

  const mandateId = buildReference("EM-MND-", [
    bank.code, ifsc, accountNumber, maxAmount, frequency
  ].join("|"));
  return {
    ok: true,
    success: true,
    mandateId,
    status: "active",
    bankCode: bank.code,
    bankName: bank.name,
    accountLastFour: accountNumber.slice(-4),
    accountMasked: `XXXXXXXX${accountNumber.slice(-4)}`,
    ifsc,
    maxAmount,
    frequency,
    reasonKey: "",
    reason: "",
    currency: "INR"
  };
}

function normalizeEmiRequest(input = {}, options = {}) {
  const body = input && typeof input === "object" ? input : {};
  const errors = [];
  const principal = Number(body.principal !== undefined ? body.principal : body.amount);
  const annualRate = body.annualRate !== undefined ? Number(body.annualRate) : 13.5;
  const tenureMonths = Math.floor(Number(body.tenureMonths !== undefined ? body.tenureMonths : body.tenure));
  const bankCode = String(body.bankCode || "").trim().toUpperCase();
  if (!Number.isFinite(principal) || principal < MIN_PRINCIPAL || principal > MAX_PRINCIPAL) {
    errors.push(purchaseAmountRangeMessage());
  }
  if (!Number.isFinite(annualRate) || annualRate < 0 || annualRate > MAX_RATE_PERCENT) {
    errors.push(`Annual interest rate must be between 0 and ${MAX_RATE_PERCENT}%.`);
  }
  if (!SUPPORTED_TENURES.includes(tenureMonths)) {
    errors.push(`Tenure must be one of ${SUPPORTED_TENURES.join(", ")} months.`);
  }
  let bank = null;
  if (bankCode && bankCode !== "ALL") {
    bank = getBankByCode(bankCode);
    if (!bank) errors.push("Unknown partner bank code.");
  }
  if (errors.length) return { ok: false, status: 400, code: "INVALID_EMI_INPUT", errors, message: errors[0] };
  let effectiveRate = annualRate;
  if (bank) {
    if (principal < bank.minPrincipal || principal > bank.maxPrincipal || tenureMonths > bank.maxTenure) {
      return {
        ok: false,
        status: 400,
        code: "EMI_BANK_NOT_ELIGIBLE",
        message: `${bank.name} does not offer this amount and tenure combination.`,
        errors: [`${bank.name} does not offer this amount and tenure combination.`]
      };
    }
    effectiveRate = effectiveRateHundredths(bank, principal, tenureMonths) / RATE_SCALE;
  }
  const plan = calculateEmi({ principal, annualRate: effectiveRate, tenureMonths });
  const startDate = options.startDate || new Date();
  return {
    ok: true,
    status: 200,
    bank,
    plan,
    schedule: buildRepaymentSchedule(plan, startDate),
    offers: getBankOffers({ principal, tenureMonths }),
    zeroCostEligible: Boolean(bank && bank.zeroCostTenures.includes(tenureMonths) && principal >= 30000),
    input: { principal, annualRate: effectiveRate, tenureMonths, bankCode: bank ? bank.code : "" },
    calculatedAt: new Date().toISOString(),
    currency: "INR"
  };
}

module.exports = {
  BANKS,
  DEFAULT_TENURE,
  MAX_PRINCIPAL,
  MAX_RATE_PERCENT,
  MIN_PRINCIPAL,
  SUPPORTED_TENURES,
  buildReference,
  buildRepaymentSchedule,
  calculateEmi,
  checkEmiEligibility,
  creditLimitForPan,
  formatInrAmount,
  getBankByCode,
  getBankOffers,
  hashString,
  isValidAccount,
  isValidEmail,
  isValidIfsc,
  isValidPan,
  isValidPhone,
  maxTenureFor,
  normalizeEmiRequest,
  roundCurrency,
  setupEmiMandate
};
