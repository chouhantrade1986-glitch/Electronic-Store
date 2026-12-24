/* ==========================================================================
   ElectroMart - Phase 109 public flash deal routes
   --------------------------------------------------------------------------
   GET  /api/flash-deals            lists scheduled/live deals with server time
   POST /api/flash-deals/:id/claim  requires auth and atomically reserves stock
   The claim handler takes the datastore write lock itself (the global lock is
   bypassed for this path) so claim counters, product stock and per-customer
   limits are validated and updated in one critical section.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb, withWriteLock } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const { claimFlashDeal, listPublicFlashDeals } = require("../lib/flashDealEngine");

const router = express.Router();

router.get("/", (req, res) => {
  const db = readDb();
  const deals = listPublicFlashDeals(db, { includeEnded: String(req.query.includeEnded || "") === "true" });
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    serverTime: new Date().toISOString(),
    count: deals.length,
    deals
  });
});

router.post("/:id/claim", requireAuth, async (req, res) => {
  const result = await withWriteLock(async () => {
    const db = readDb();
    const outcome = claimFlashDeal(db, req.params.id, {
      userId: req.user && req.user.id,
      quantity: req.body && req.body.quantity !== undefined ? req.body.quantity : 1
    });
    if (outcome.ok) {
      writeDb(db);
    }
    return outcome;
  });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ok: false,
      ...(result.code ? { code: result.code } : {}),
      message: result.message || "Unable to claim this flash deal.",
      ...(result.stockRemaining !== undefined ? { stockRemaining: result.stockRemaining } : {}),
      ...(result.perUserLimit !== undefined ? { perUserLimit: result.perUserLimit } : {}),
      ...(result.startsAt ? { startsAt: result.startsAt } : {}),
      ...(result.endsAt ? { endsAt: result.endsAt } : {})
    });
  }
  return res.status(201).json({
    ok: true,
    deal: result.deal,
    productStock: result.productStock,
    claim: result.claim,
    message: "Flash deal claimed successfully."
  });
});

module.exports = router;
