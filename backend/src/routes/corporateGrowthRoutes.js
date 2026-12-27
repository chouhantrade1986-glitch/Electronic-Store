/* ==========================================================================
   ElectroMart - Phase 124 corporate buyer growth routes
   --------------------------------------------------------------------------
   Mounted at /api/corporate/growth. Public festive bundle metadata is served
   no-store before authentication; everything else requires a signed-in user.

     GET  /festive-bundles(.json)
     GET  /festive-bundles/:id
     GET  /price-list(.csv)
     POST /accounts
     GET  /accounts
     GET  /accounts/:id
     POST /accounts/:id/seats
     PATCH /accounts/:id/seats/:seatId
     DELETE /accounts/:id/seats/:seatId
     POST /accounts/:id/credit-terms
     GET  /accounts/:id/credit-terms
     POST /accounts/:id/credit-terms/:requestId/cancel
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const {
  addCorporateSeat,
  buildCorporatePriceListCsv,
  cancelCreditTermsRequest,
  createCorporateAccount,
  ensureCorporateGrowthCollections,
  findCorporateAccount,
  findCreditTermsRequest,
  getCorporateAccountAccess,
  getFestiveBundleMeta,
  listCorporateAccounts,
  listCreditTermsForAccount,
  listFestiveBundles,
  publicCorporateAccountView,
  revokeCorporateSeat,
  submitCreditTermsRequest,
  updateCorporateSeat
} = require("../lib/b2bGrowthEngine");

const router = express.Router();

function setNoStore(res) {
  res.setHeader("Cache-Control", "no-store");
}

function errorResponse(res, result) {
  return res.status(result.status || 400).json({
    ok: false,
    code: result.code || "CORPORATE_GROWTH_ERROR",
    message: result.message || "Corporate growth operation failed.",
    ...(Array.isArray(result.errors) && result.errors.length ? { errors: result.errors } : {})
  });
}

router.get(["/festive-bundles", "/festive-bundles.json"], (req, res) => {
  const payload = listFestiveBundles(req.query && (req.query.lang || req.query.language));
  setNoStore(res);
  return res.json(payload);
});

router.get("/festive-bundles/:id", (req, res) => {
  const bundle = getFestiveBundleMeta(req.params.id, req.query && (req.query.lang || req.query.language));
  setNoStore(res);
  if (!bundle) {
    return res.status(404).json({
      ok: false,
      code: "FESTIVE_BUNDLE_NOT_FOUND",
      message: "Festive bundle not found."
    });
  }
  return res.json({ ok: true, bundle });
});

router.use(requireAuth);
router.use((req, res, next) => {
  setNoStore(res);
  next();
});

function findOwnedAccountOrFail(req, res) {
  const db = readDb();
  const account = findCorporateAccount(db, req.params.id);
  if (!account) {
    res.status(404).json({ ok: false, code: "CORPORATE_ACCOUNT_NOT_FOUND", message: "Corporate account not found." });
    return null;
  }
  const access = getCorporateAccountAccess(account, req.user && req.user.id);
  if (!access.canView) {
    res.status(403).json({ ok: false, code: "CORPORATE_ACCOUNT_FORBIDDEN", message: "You do not have access to this corporate account." });
    return null;
  }
  return { db, account, access };
}

router.get(["/price-list", "/price-list.csv"], (req, res) => {
  const db = readDb();
  const result = buildCorporatePriceListCsv(db, { segment: req.query && req.query.segment });
  if (!result.ok) return errorResponse(res, result);
  setNoStore(res);
  res.setHeader("Content-Type", result.contentType);
  res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
  res.setHeader("X-Content-Type-Options", "nosniff");
  return res.status(200).send(result.csv);
});

router.post("/accounts", async (req, res, next) => {
  try {
    let outcome = null;
    await withWriteLock(async () => {
      const db = readDb();
      ensureCorporateGrowthCollections(db);
      const result = createCorporateAccount(db, req.body, req.user);
      if (!result.ok) {
        outcome = result;
        return;
      }
      writeDb(db);
      outcome = result;
    });
    if (!outcome) return res.status(500).json({ ok: false, code: "CORPORATE_ONBOARDING_FAILED", message: "Corporate account could not be created." });
    if (!outcome.ok) return errorResponse(res, outcome);
    return res.status(outcome.status || 201).json({ ok: true, account: outcome.account });
  } catch (error) {
    return next(error);
  }
});

router.get("/accounts", (req, res) => {
  const db = readDb();
  const all = listCorporateAccounts(db, {
    status: req.query && req.query.status,
    search: req.query && (req.query.search || req.query.q)
  });
  const accounts = all.filter((account) => {
    const record = findCorporateAccount(db, account.id);
    return record && getCorporateAccountAccess(record, req.user && req.user.id).canView;
  });
  setNoStore(res);
  return res.json({ ok: true, currency: "INR", count: accounts.length, accounts });
});

router.get("/accounts/:id", (req, res) => {
  const owned = findOwnedAccountOrFail(req, res);
  if (!owned) return undefined;
  setNoStore(res);
  return res.json({ ok: true, account: publicCorporateAccountView(owned.account) });
});

router.post("/accounts/:id/seats", async (req, res, next) => {
  try {
    let outcome = null;
    await withWriteLock(async () => {
      const db = readDb();
      ensureCorporateGrowthCollections(db);
      const account = findCorporateAccount(db, req.params.id);
      if (!account) {
        outcome = { ok: false, status: 404, code: "CORPORATE_ACCOUNT_NOT_FOUND", message: "Corporate account not found." };
        return;
      }
      const access = getCorporateAccountAccess(account, req.user && req.user.id);
      if (!access.canView) {
        outcome = { ok: false, status: 403, code: "CORPORATE_ACCOUNT_FORBIDDEN", message: "You do not have access to this corporate account." };
        return;
      }
      if (!access.canManageSeats) {
        outcome = { ok: false, status: 403, code: "CORPORATE_SEAT_FORBIDDEN", message: "Only the account owner or an admin seat can manage buyer seats." };
        return;
      }
      const result = addCorporateSeat(db, account, req.body, req.user);
      if (!result.ok) {
        outcome = result;
        return;
      }
      writeDb(db);
      outcome = result;
    });
    if (!outcome) return res.status(500).json({ ok: false, code: "CORPORATE_SEAT_FAILED", message: "Buyer seat could not be created." });
    if (!outcome.ok) return errorResponse(res, outcome);
    return res.status(outcome.status || 201).json({ ok: true, seat: outcome.seat });
  } catch (error) {
    return next(error);
  }
});

router.patch("/accounts/:id/seats/:seatId", async (req, res, next) => {
  try {
    let outcome = null;
    await withWriteLock(async () => {
      const db = readDb();
      ensureCorporateGrowthCollections(db);
      const account = findCorporateAccount(db, req.params.id);
      if (!account) {
        outcome = { ok: false, status: 404, code: "CORPORATE_ACCOUNT_NOT_FOUND", message: "Corporate account not found." };
        return;
      }
      const access = getCorporateAccountAccess(account, req.user && req.user.id);
      if (!access.canView) {
        outcome = { ok: false, status: 403, code: "CORPORATE_ACCOUNT_FORBIDDEN", message: "You do not have access to this corporate account." };
        return;
      }
      if (!access.canManageSeats) {
        outcome = { ok: false, status: 403, code: "CORPORATE_SEAT_FORBIDDEN", message: "Only the account owner or an admin seat can manage buyer seats." };
        return;
      }
      const result = updateCorporateSeat(db, account, req.params.seatId, req.body, req.user);
      if (!result.ok) {
        outcome = result;
        return;
      }
      writeDb(db);
      outcome = result;
    });
    if (!outcome) return res.status(500).json({ ok: false, code: "CORPORATE_SEAT_FAILED", message: "Buyer seat could not be updated." });
    if (!outcome.ok) return errorResponse(res, outcome);
    return res.status(outcome.status || 200).json({ ok: true, seat: outcome.seat });
  } catch (error) {
    return next(error);
  }
});

router.delete("/accounts/:id/seats/:seatId", async (req, res, next) => {
  try {
    let outcome = null;
    await withWriteLock(async () => {
      const db = readDb();
      ensureCorporateGrowthCollections(db);
      const account = findCorporateAccount(db, req.params.id);
      if (!account) {
        outcome = { ok: false, status: 404, code: "CORPORATE_ACCOUNT_NOT_FOUND", message: "Corporate account not found." };
        return;
      }
      const access = getCorporateAccountAccess(account, req.user && req.user.id);
      if (!access.canView) {
        outcome = { ok: false, status: 403, code: "CORPORATE_ACCOUNT_FORBIDDEN", message: "You do not have access to this corporate account." };
        return;
      }
      if (!access.canManageSeats) {
        outcome = { ok: false, status: 403, code: "CORPORATE_SEAT_FORBIDDEN", message: "Only the account owner or an admin seat can manage buyer seats." };
        return;
      }
      const result = revokeCorporateSeat(db, account, req.params.seatId, req.user);
      if (!result.ok) {
        outcome = result;
        return;
      }
      writeDb(db);
      outcome = result;
    });
    if (!outcome) return res.status(500).json({ ok: false, code: "CORPORATE_SEAT_FAILED", message: "Buyer seat could not be revoked." });
    if (!outcome.ok) return errorResponse(res, outcome);
    return res.status(outcome.status || 200).json({ ok: true, seat: outcome.seat });
  } catch (error) {
    return next(error);
  }
});

router.post("/accounts/:id/credit-terms", async (req, res, next) => {
  try {
    let outcome = null;
    await withWriteLock(async () => {
      const db = readDb();
      ensureCorporateGrowthCollections(db);
      const account = findCorporateAccount(db, req.params.id);
      if (!account) {
        outcome = { ok: false, status: 404, code: "CORPORATE_ACCOUNT_NOT_FOUND", message: "Corporate account not found." };
        return;
      }
      const access = getCorporateAccountAccess(account, req.user && req.user.id);
      if (!access.canView) {
        outcome = { ok: false, status: 403, code: "CORPORATE_ACCOUNT_FORBIDDEN", message: "You do not have access to this corporate account." };
        return;
      }
      if (!access.canSubmitCreditTerms) {
        outcome = { ok: false, status: 403, code: "CREDIT_TERMS_FORBIDDEN", message: "Only the account owner, an admin seat or a finance seat can request credit terms." };
        return;
      }
      const result = submitCreditTermsRequest(db, account, req.body, req.user);
      if (!result.ok) {
        outcome = result;
        return;
      }
      writeDb(db);
      outcome = result;
    });
    if (!outcome) return res.status(500).json({ ok: false, code: "CREDIT_TERMS_FAILED", message: "Credit terms request could not be created." });
    if (!outcome.ok) return errorResponse(res, outcome);
    return res.status(outcome.status || 201).json({ ok: true, request: outcome.request });
  } catch (error) {
    return next(error);
  }
});

router.get("/accounts/:id/credit-terms", (req, res) => {
  const db = readDb();
  const account = findCorporateAccount(db, req.params.id);
  if (!account) {
    return res.status(404).json({ ok: false, code: "CORPORATE_ACCOUNT_NOT_FOUND", message: "Corporate account not found." });
  }
  const access = getCorporateAccountAccess(account, req.user && req.user.id);
  if (!access.canView) {
    return res.status(403).json({ ok: false, code: "CORPORATE_ACCOUNT_FORBIDDEN", message: "You do not have access to this corporate account." });
  }
  const requests = listCreditTermsForAccount(db, account.id);
  setNoStore(res);
  return res.json({ ok: true, currency: "INR", count: requests.length, requests });
});

router.post("/accounts/:id/credit-terms/:requestId/cancel", async (req, res, next) => {
  try {
    let outcome = null;
    await withWriteLock(async () => {
      const db = readDb();
      ensureCorporateGrowthCollections(db);
      const account = findCorporateAccount(db, req.params.id);
      if (!account) {
        outcome = { ok: false, status: 404, code: "CORPORATE_ACCOUNT_NOT_FOUND", message: "Corporate account not found." };
        return;
      }
      const access = getCorporateAccountAccess(account, req.user && req.user.id);
      if (!access.canView) {
        outcome = { ok: false, status: 403, code: "CORPORATE_ACCOUNT_FORBIDDEN", message: "You do not have access to this corporate account." };
        return;
      }
      if (!access.canSubmitCreditTerms) {
        outcome = { ok: false, status: 403, code: "CREDIT_TERMS_FORBIDDEN", message: "You cannot cancel credit terms requests for this account." };
        return;
      }
      const request = findCreditTermsRequest(db, req.params.requestId);
      if (!request || request.accountId !== account.id) {
        outcome = { ok: false, status: 404, code: "CREDIT_TERMS_NOT_FOUND", message: "Credit terms request not found." };
        return;
      }
      const result = cancelCreditTermsRequest(db, request, req.user);
      if (!result.ok) {
        outcome = result;
        return;
      }
      writeDb(db);
      outcome = result;
    });
    if (!outcome) return res.status(500).json({ ok: false, code: "CREDIT_TERMS_FAILED", message: "Credit terms request could not be cancelled." });
    if (!outcome.ok) return errorResponse(res, outcome);
    return res.status(outcome.status || 200).json({ ok: true, request: outcome.request });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
