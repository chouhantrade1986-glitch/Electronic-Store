/* ==========================================================================
   ElectroMart - Phase 110 Pan-India B2B bulk quote (RFQ) routes
   --------------------------------------------------------------------------
   Authenticated buyers submit RFQs, inspect timelines, counter quotes, accept
   or cancel them. Every mutation runs inside the global write lock so quotes
   and negotiation timelines stay consistent under concurrency.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const {
  acceptRfqQuote,
  canAccessRfq,
  cancelRfqByBuyer,
  counterRfqByBuyer,
  createRfqRecord,
  ensureB2bCollections,
  findRfqRecord,
  listRfqRecords,
  publicRfqView
} = require("../lib/b2bQuoteEngine");

const router = express.Router();

router.use(requireAuth);

function errorResponse(res, result) {
  return res.status(result.status || 400).json({
    ok: false,
    code: result.code || "B2B_RFQ_ERROR",
    message: result.message || "B2B quote request failed.",
    ...(Array.isArray(result.errors) && result.errors.length ? { errors: result.errors } : {})
  });
}

router.post("/rfqs", async (req, res, next) => {
  try {
    let response = null;
    await withWriteLock(async () => {
      const db = readDb();
      ensureB2bCollections(db);
      const result = createRfqRecord(db, req.body, req.user);
      if (!result.ok) {
        response = { ok: false, result };
        return;
      }
      writeDb(db);
      response = { ok: true, status: result.status || 201, rfq: result.rfq };
    });
    if (!response) return res.status(500).json({ ok: false, message: "RFQ could not be processed." });
    if (!response.ok) return errorResponse(res, response.result);
    return res.status(response.status).json({ ok: true, rfq: response.rfq });
  } catch (error) {
    return next(error);
  }
});

router.get("/rfqs", (req, res) => {
  const db = readDb();
  const rfqs = listRfqRecords(db, req.user);
  res.setHeader("Cache-Control", "no-store");
  return res.json({ ok: true, count: rfqs.length, rfqs });
});

router.get("/rfqs/:id", (req, res) => {
  const db = readDb();
  const rfq = findRfqRecord(db, req.params.id);
  if (!rfq) return res.status(404).json({ ok: false, code: "RFQ_NOT_FOUND", message: "RFQ not found." });
  if (!canAccessRfq(req.user, rfq)) {
    return res.status(403).json({ ok: false, code: "FORBIDDEN_RFQ_ACCESS", message: "You cannot access this RFQ." });
  }
  res.setHeader("Cache-Control", "no-store");
  return res.json({ ok: true, rfq: publicRfqView(rfq) });
});

function mutateOwnRfq(mutator) {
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
        if (!canAccessRfq(req.user, rfq)) {
          outcome = { ok: false, status: 403, code: "FORBIDDEN_RFQ_ACCESS", message: "You cannot modify this RFQ." };
          return;
        }
        const result = mutator(rfq, req);
        if (!result.ok) {
          outcome = result;
          return;
        }
        writeDb(db);
        outcome = result;
      });
      if (!outcome) return res.status(500).json({ ok: false, message: "RFQ could not be processed." });
      if (!outcome.ok) return errorResponse(res, outcome);
      return res.status(outcome.status || 200).json({ ok: true, rfq: outcome.rfq });
    } catch (error) {
      return next(error);
    }
  };
}

router.post("/rfqs/:id/counter", mutateOwnRfq((rfq, req) => counterRfqByBuyer(rfq, req.body, req.user)));
router.post("/rfqs/:id/accept", mutateOwnRfq((rfq, req) => acceptRfqQuote(rfq, req.user)));
router.post("/rfqs/:id/cancel", mutateOwnRfq((rfq, req) => cancelRfqByBuyer(rfq, req.user, req.body)));

module.exports = router;
