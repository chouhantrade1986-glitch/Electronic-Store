/* ==========================================================================
   ElectroMart - Phase 109 server-backed Bank EMI Calculator routes
   Read-only POSTs: nothing is persisted and no client-supplied money value is
   trusted without validation in emiEngine.
   Phase 128: all amount validation messages use Indian Rupees (₹ / INR) with
   Indian digit grouping instead of the legacy currency prefix.
   ========================================================================== */
"use strict";

const express = require("express");
const {
  BANKS,
  MAX_PRINCIPAL,
  MIN_PRINCIPAL,
  SUPPORTED_TENURES,
  checkEmiEligibility,
  formatInrAmount,
  getBankByCode,
  getBankOffers,
  normalizeEmiRequest,
  setupEmiMandate
} = require("../lib/emiEngine");

const router = express.Router();

router.get("/banks", (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    count: BANKS.length,
    banks: BANKS,
    supportedTenures: SUPPORTED_TENURES,
    limits: { minPrincipal: MIN_PRINCIPAL, maxPrincipal: MAX_PRINCIPAL }
  });
});

router.get("/offers", (req, res) => {
  const principal = Number(req.query.principal);
  const tenureMonths = Math.floor(Number(req.query.tenureMonths || req.query.tenure));
  if (!Number.isFinite(principal) || principal < MIN_PRINCIPAL || principal > MAX_PRINCIPAL) {
    return res.status(400).json({ ok: false, code: "INVALID_EMI_INPUT", message: `Purchase amount must be between ${formatInrAmount(MIN_PRINCIPAL)} and ${formatInrAmount(MAX_PRINCIPAL)}.` });
  }
  if (!SUPPORTED_TENURES.includes(tenureMonths)) {
    return res.status(400).json({ ok: false, code: "INVALID_EMI_INPUT", message: `Tenure must be one of ${SUPPORTED_TENURES.join(", ")} months.` });
  }
  const bankCode = String(req.query.bankCode || "").trim().toUpperCase();
  if (bankCode && bankCode !== "ALL" && !getBankByCode(bankCode)) {
    return res.status(400).json({ ok: false, code: "INVALID_EMI_INPUT", message: "Unknown partner bank code." });
  }
  let offers = getBankOffers({ principal, tenureMonths });
  if (bankCode && bankCode !== "ALL") {
    offers = offers.filter((offer) => offer.bankCode === bankCode);
  }
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    principal,
    tenureMonths,
    count: offers.length,
    offers,
    currency: "INR"
  });
});

router.post("/calculate", (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const result = normalizeEmiRequest({
    principal: body.principal !== undefined ? body.principal : body.amount,
    annualRate: body.annualRate,
    tenureMonths: body.tenureMonths !== undefined ? body.tenureMonths : body.tenure,
    bankCode: body.bankCode
  });
  res.setHeader("Cache-Control", "no-store");
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ok: false,
      ...(result.code ? { code: result.code } : { code: "INVALID_EMI_INPUT" }),
      errors: result.errors,
      message: result.message
    });
  }
  return res.json({
    ok: true,
    plan: result.plan,
    schedule: result.schedule,
    offers: result.offers,
    bank: result.bank,
    zeroCostEligible: result.zeroCostEligible,
    input: result.input,
    calculatedAt: result.calculatedAt,
    currency: "INR"
  });
});

router.post("/eligibility", (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const result = checkEmiEligibility({
    pan: body.pan,
    phone: body.phone,
    email: body.email,
    amount: body.amount !== undefined ? body.amount : body.principal
  });
  res.setHeader("Cache-Control", "no-store");
  return res.status(result.ok ? 200 : 400).json(result);
});

router.post("/mandate", (req, res) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const result = setupEmiMandate({
    bankCode: body.bankCode,
    accountNumber: body.accountNumber,
    ifsc: body.ifsc,
    maxAmount: body.maxAmount,
    frequency: body.frequency
  });
  res.setHeader("Cache-Control", "no-store");
  return res.status(result.ok ? 200 : 400).json(result);
});

module.exports = router;
