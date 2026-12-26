/* ==========================================================================
   ElectroMart - Phase 110 admin B2B RFQ desk (2FA-gated)
   --------------------------------------------------------------------------
   ElectroMart Enterprise Desk issues GST-aware quotes, counters buyer
   proposals and closes RFQs. Every action requires an admin session that has
   passed step-up OTP and writes an entry to the admin audit trail.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAdmin, requireAdminTwoFactorSession, requireAuth } = require("../middleware/authMiddleware");
const { appendAdminAuditEntry, ensureAdminAuditTrailCollection } = require("../lib/adminAuditTrail");
const {
  ACTIVE_RFQ_STATUSES,
  FINAL_RFQ_STATUSES,
  RFQ_FOLLOW_UP_STATUSES,
  buildQuoteForRfq,
  ensureB2bCollections,
  findRfqRecord,
  listRfqRecords,
  negotiateRfqByAdmin,
  publicRfqView,
  rejectRfqByAdmin,
  updateRfqFollowUp
} = require("../lib/b2bQuoteEngine");

const router = express.Router();
router.use(requireAuth, requireAdmin, requireAdminTwoFactorSession);
router.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

function recordAudit(db, req, entry = {}) {
  ensureAdminAuditTrailCollection(db);
  return appendAdminAuditEntry(db, {
    category: "order",
    actorId: req.user && req.user.id ? req.user.id : "",
    actorEmail: req.user && req.user.email ? req.user.email : "",
    actorName: req.user && req.user.name ? req.user.name : "",
    requestId: req.requestId || "",
    ip: String(req.ip || "").split(",")[0].trim(),
    ...entry
  });
}

function errorResponse(res, result) {
  return res.status(result.status || 400).json({
    ok: false,
    code: result.code || "B2B_RFQ_ERROR",
    message: result.message || "B2B quote operation failed.",
    ...(Array.isArray(result.errors) && result.errors.length ? { errors: result.errors } : {})
  });
}

router.get("/rfqs", (req, res) => {
  const rawStatus = req.query && req.query.status ? String(req.query.status).trim().toLowerCase() : "";
  const rawFollowUp = req.query && req.query.followUpStatus ? String(req.query.followUpStatus).trim().toLowerCase() : "";
  if (rawStatus && !ACTIVE_RFQ_STATUSES.has(rawStatus) && !FINAL_RFQ_STATUSES.has(rawStatus)) {
    return res.status(400).json({ ok: false, code: "INVALID_RFQ_FILTER", message: `Unsupported RFQ status filter "${rawStatus}".` });
  }
  if (rawFollowUp && !RFQ_FOLLOW_UP_STATUSES.includes(rawFollowUp)) {
    return res.status(400).json({ ok: false, code: "INVALID_RFQ_FILTER", message: `Unsupported follow-up status filter "${rawFollowUp}".` });
  }
  const db = readDb();
  const rfqs = listRfqRecords(db, { id: req.user.id, role: "admin" }, { status: rawStatus, followUpStatus: rawFollowUp });
  return res.json({ ok: true, count: rfqs.length, rfqs });
});

router.get("/rfqs/:id", (req, res) => {
  const db = readDb();
  const rfq = findRfqRecord(db, req.params.id);
  if (!rfq) return res.status(404).json({ ok: false, code: "RFQ_NOT_FOUND", message: "RFQ not found." });
  return res.json({ ok: true, rfq: publicRfqView(rfq) });
});

function runAdminMutation(actionKey, actionLabel, mutator) {
  return async (req, res, next) => {
    try {
      let outcome = null;
      await withWriteLock(async () => {
        const db = readDb();
        ensureB2bCollections(db);
        const rfq = findRfqRecord(db, req.params.id);
        if (!rfq) {
          outcome = { ok: false, status: 404, code: "RFQ_NOT_FOUND", message: "RFQ not found." };
          return;
        }
        const result = mutator(db, rfq, req);
        if (!result.ok) {
          outcome = result;
          return;
        }
        recordAudit(db, req, {
          actionKey,
          actionLabel,
          entityType: "b2b_rfq",
          entityId: rfq.id,
          summary: `${actionLabel} for ${rfq.id} (${rfq.companyName || "B2B buyer"}).`,
          targetIds: [rfq.id],
          details: {
            status: rfq.status,
            quoteVersion: rfq.currentQuote ? rfq.currentQuote.version : 0,
            total: rfq.currentQuote ? rfq.currentQuote.total : null
          }
        });
        writeDb(db);
        outcome = result;
      });
      if (!outcome) return res.status(500).json({ ok: false, message: "RFQ operation failed." });
      if (!outcome.ok) return errorResponse(res, outcome);
      return res.status(outcome.status || 200).json({
        ok: true,
        rfq: outcome.rfq,
        ...(outcome.quote ? { quote: outcome.quote } : {})
      });
    } catch (error) {
      return next(error);
    }
  };
}

router.post("/rfqs/:id/quote", runAdminMutation(
  "b2b_rfq_quote_issued",
  "B2B RFQ quote issued",
  (db, rfq, req) => buildQuoteForRfq(db, rfq, req.body, req.user)
));

router.post("/rfqs/:id/negotiate", runAdminMutation(
  "b2b_rfq_negotiated",
  "B2B RFQ negotiation updated",
  (db, rfq, req) => negotiateRfqByAdmin(db, rfq, req.body, req.user)
));

router.post("/rfqs/:id/reject", runAdminMutation(
  "b2b_rfq_rejected",
  "B2B RFQ rejected",
  (db, rfq, req) => rejectRfqByAdmin(rfq, req.body, req.user)
));

router.post("/rfqs/:id/follow-up", runAdminMutation(
  "b2b_rfq_follow_up_updated",
  "B2B RFQ follow-up updated",
  (db, rfq, req) => updateRfqFollowUp(rfq, req.body, { id: req.user.id, name: req.user.name, role: "admin" })
));

module.exports = router;
