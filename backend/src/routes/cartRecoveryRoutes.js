/* ==========================================================================
   ElectroMart - Phase 120 customer cart recovery routes
   --------------------------------------------------------------------------
   Mounted at /api/cart-recovery. Signed-in shoppers sync their cart activity
   (server re-priced) and inspect their recovery reminders and opt-in state.
   ========================================================================== */
"use strict";

const express = require("express");
const { readDb, writeDb } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");
const piiEncryption = require("../middleware/piiEncryption");
const {
  ensureCartRecoveryCollections,
  listUserCartRecovery,
  recordCartEvent
} = require("../lib/cartRecoveryEngine");

const router = express.Router();
router.use(requireAuth);

router.get("/", (req, res) => {
  const db = readDb();
  ensureCartRecoveryCollections(db);
  const payload = listUserCartRecovery(db, req.user);
  res.setHeader("Cache-Control", "no-store");
  return res.json(payload);
});

router.get("/reminders", (req, res) => {
  const db = readDb();
  ensureCartRecoveryCollections(db);
  const payload = listUserCartRecovery(db, req.user);
  res.setHeader("Cache-Control", "no-store");
  return res.json({
    ok: true,
    count: payload.reminders.length,
    reminders: payload.reminders,
    preferences: payload.preferences
  });
});

router.post("/events", piiEncryption, (req, res) => {
  const db = readDb();
  ensureCartRecoveryCollections(db);
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const result = recordCartEvent(db, req.user, body, { now: new Date().toISOString() });
  if (!result.ok) {
    return res.status(result.status || 400).json({
      ok: false,
      code: result.code || "CART_RECOVERY_EVENT_INVALID",
      message: result.message || "Unable to record cart event."
    });
  }
  writeDb(db);
  return res.status(result.status || 200).json({
    ok: true,
    duplicate: Boolean(result.duplicate),
    eventType: result.eventType,
    message: result.message,
    cart: result.cart
  });
});

module.exports = router;
