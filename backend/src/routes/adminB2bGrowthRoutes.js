/* ==========================================================================
   ElectroMart - Phase 124 admin B2B growth routes (2FA-gated)
   --------------------------------------------------------------------------
   Mounted at /api/admin/b2b/growth BEFORE the generic `/api/admin/b2b`
   router. Every endpoint requires auth + admin role + step-up 2FA, responds
   with `Cache-Control: no-store`, and records an admin audit entry.

     GET  /accounts
     POST /accounts/:id/status
     GET  /credit-terms
     POST /credit-terms/:id/approve
     POST /credit-terms/:id/reject
     GET  /price-list(.csv)
     GET  /attribution(.json)
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const {
  requireAdmin,
  requireAdminTwoFactorSession,
  requireAuth
} = require("../middleware/authMiddleware");
const {
  appendAdminAuditEntry,
  ensureAdminAuditTrailCollection
} = require("../lib/adminAuditTrail");
const {
  CREDIT_TERMS_STATUSES,
  buildCorporatePriceListCsv,
  buildCouponAttributionSummary,
  ensureCorporateGrowthCollections,
  findCorporateAccount,
  findCreditTermsRequest,
  listAllCreditTerms,
  listCorporateAccounts,
  reviewCreditTermsRequest,
  updateCorporateAccountStatus
} = require("../lib/b2bGrowthEngine");

const router = express.Router();

router.use(requireAuth, requireAdmin, requireAdminTwoFactorSession);
router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

function recordGrowthAudit(db, req, entry = {}) {
  ensureAdminAuditTrailCollection(db);
  return appendAdminAuditEntry(db, {
    category: "b2b_growth",
    actorId: req && req.user && req.user.id ? req.user.id : "",
    actorEmail: req && req.user && req.user.email ? req.user.email : "",
    actorName: req && req.user && req.user.name ? req.user.name : "",
    requestId: req && req.requestId ? req.requestId : "",
    ip: String(req && req.ip ? req.ip : "").split(",")[0].trim(),
    ...entry
  });
}

function errorResponse(res, result) {
  return res.status(result.status || 400).json({
    ok: false,
    code: result.code || "B2B_GROWTH_ERROR",
    message: result.message || "B2B growth operation failed.",
    ...(Array.isArray(result.errors) && result.errors.length ? { errors: result.errors } : {})
  });
}

router.get("/accounts", async (req, res, next) => {
  try {
    return await withWriteLock(async () => {
      const db = readDb();
      const accounts = listCorporateAccounts(db, {
        status: req.query && req.query.status,
        search: req.query && (req.query.search || req.query.q)
      });
      recordGrowthAudit(db, req, {
        actionKey: "b2b_corporate_accounts_viewed",
        actionLabel: "Corporate accounts viewed",
        entityType: "corporate_account",
        entityId: "list",
        summary: `Viewed ${accounts.length} corporate B2B account(s).`,
        details: {
          count: accounts.length,
          status: req.query && req.query.status ? String(req.query.status).slice(0, 20) : "",
          currency: "INR"
        }
      });
      writeDb(db);
      return res.json({ ok: true, currency: "INR", count: accounts.length, accounts, auditLogged: true });
    });
  } catch (error) {
    return next(error);
  }
});

router.post("/accounts/:id/status", async (req, res, next) => {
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
      const previousStatus = account.status;
      const result = updateCorporateAccountStatus(db, account, req.body, req.user);
      if (!result.ok) {
        outcome = result;
        return;
      }
      recordGrowthAudit(db, req, {
        actionKey: "b2b_corporate_account_status_updated",
        actionLabel: "Corporate account status updated",
        entityType: "corporate_account",
        entityId: account.id,
        summary: `Corporate account ${account.id} (${account.companyName || "B2B buyer"}) status changed from ${previousStatus} to ${account.status}.`,
        targetIds: [account.id],
        details: {
          previousStatus,
          status: account.status,
          note: String(account.statusNote || "").slice(0, 200)
        }
      });
      writeDb(db);
      outcome = result;
    });
    if (!outcome) return res.status(500).json({ ok: false, code: "B2B_GROWTH_FAILED", message: "Corporate account status could not be updated." });
    if (!outcome.ok) return errorResponse(res, outcome);
    return res.status(outcome.status || 200).json({ ok: true, account: outcome.account, auditLogged: true });
  } catch (error) {
    return next(error);
  }
});

router.get("/credit-terms", async (req, res, next) => {
  try {
    const rawStatus = req.query && req.query.status ? String(req.query.status).trim().toLowerCase() : "";
    if (rawStatus && !CREDIT_TERMS_STATUSES.includes(rawStatus)) {
      return res.status(400).json({
        ok: false,
        code: "INVALID_CREDIT_TERMS_FILTER",
        message: `Unsupported credit terms status filter "${rawStatus}".`
      });
    }
    return await withWriteLock(async () => {
      const db = readDb();
      const requests = listAllCreditTerms(db, { status: rawStatus });
      recordGrowthAudit(db, req, {
        actionKey: "b2b_credit_terms_viewed",
        actionLabel: "Corporate credit terms requests viewed",
        entityType: "corporate_credit_terms",
        entityId: "list",
        summary: `Viewed ${requests.length} corporate credit terms request(s).`,
        details: {
          count: requests.length,
          status: rawStatus,
          currency: "INR"
        }
      });
      writeDb(db);
      return res.json({ ok: true, currency: "INR", count: requests.length, requests, auditLogged: true });
    });
  } catch (error) {
    return next(error);
  }
});

function reviewDecision(decision, actionKey, actionLabel) {
  return async (req, res, next) => {
    try {
      let outcome = null;
      await withWriteLock(async () => {
        const db = readDb();
        ensureCorporateGrowthCollections(db);
        const request = findCreditTermsRequest(db, req.params.id);
        if (!request) {
          outcome = { ok: false, status: 404, code: "CREDIT_TERMS_NOT_FOUND", message: "Credit terms request not found." };
          return;
        }
        const result = reviewCreditTermsRequest(db, request, decision, req.body, req.user);
        if (!result.ok) {
          outcome = result;
          return;
        }
        recordGrowthAudit(db, req, {
          actionKey,
          actionLabel,
          entityType: "corporate_credit_terms",
          entityId: request.id,
          summary: `${actionLabel} for ${request.id} (${request.companyName || request.accountId}) with requested limit ${request.requestedLimitInr} INR.`,
          targetIds: [request.id, request.accountId],
          details: {
            accountId: request.accountId,
            decision,
            status: request.status,
            requestedLimitInr: request.requestedLimitInr,
            requestedTermDays: request.requestedTermDays,
            approvedLimitInr: request.approvedLimitInr === undefined ? null : request.approvedLimitInr,
            approvedTermDays: request.approvedTermDays === undefined ? null : request.approvedTermDays,
            currency: "INR"
          }
        });
        writeDb(db);
        outcome = result;
      });
      if (!outcome) return res.status(500).json({ ok: false, code: "B2B_GROWTH_FAILED", message: "Credit terms request could not be reviewed." });
      if (!outcome.ok) return errorResponse(res, outcome);
      return res.status(outcome.status || 200).json({
        ok: true,
        request: outcome.request,
        ...(outcome.account ? { account: outcome.account } : {}),
        auditLogged: true
      });
    } catch (error) {
      return next(error);
    }
  };
}

router.post("/credit-terms/:id/approve", reviewDecision(
  "approve",
  "b2b_credit_terms_approved",
  "Corporate credit terms approved"
));

router.post("/credit-terms/:id/reject", reviewDecision(
  "reject",
  "b2b_credit_terms_rejected",
  "Corporate credit terms rejected"
));

router.get(["/price-list", "/price-list.csv"], async (req, res, next) => {
  try {
    return await withWriteLock(async () => {
      const db = readDb();
      const result = buildCorporatePriceListCsv(db, { segment: req.query && req.query.segment });
      if (!result.ok) return errorResponse(res, result);
      recordGrowthAudit(db, req, {
        actionKey: "b2b_price_list_csv_exported",
        actionLabel: "B2B tiered price-list CSV exported",
        entityType: "b2b_price_list_export",
        entityId: result.totals.segment,
        summary: `Exported ${result.rowCount} B2B tier price row(s) in ${result.totals.currency} (${result.totals.segment}).`,
        details: {
          rowCount: result.rowCount,
          filename: result.filename,
          segment: result.totals.segment,
          currency: result.totals.currency,
          tierCount: result.totals.tierCount
        }
      });
      writeDb(db);
      res.setHeader("Content-Type", result.contentType);
      res.setHeader("Content-Disposition", `attachment; filename="${result.filename}"`);
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.status(200).send(result.csv);
    });
  } catch (error) {
    return next(error);
  }
});

router.get(["/attribution", "/attribution.json", "/attribution/summary"], async (req, res, next) => {
  try {
    return await withWriteLock(async () => {
      const db = readDb();
      const summary = buildCouponAttributionSummary(db, { now: req.query && req.query.now });
      recordGrowthAudit(db, req, {
        actionKey: "b2b_campaign_attribution_viewed",
        actionLabel: "Campaign and coupon ROI attribution viewed",
        entityType: "campaign_attribution",
        entityId: "summary",
        summary: `Viewed coupon attribution: ${summary.attributedOrders} attributed order(s), net revenue ${summary.totals.netRevenueInr} INR across ${summary.count} code(s).`,
        details: {
          ordersAnalyzed: summary.ordersAnalyzed,
          eligibleOrders: summary.eligibleOrders,
          attributedOrders: summary.attributedOrders,
          excludedOrders: summary.excludedOrders,
          grossRevenueInr: summary.totals.grossRevenueInr,
          discountInr: summary.totals.discountInr,
          netRevenueInr: summary.totals.netRevenueInr,
          currency: summary.currency,
          topCampaign: summary.topCampaign ? summary.topCampaign.code : ""
        }
      });
      writeDb(db);
      return res.json({ ...summary, auditLogged: true });
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
