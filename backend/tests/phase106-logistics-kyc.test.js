/* ==========================================================================
   ElectroMart - Phase 106 Pan-India Logistics Zone Matrix & Seller KYC suite
   --------------------------------------------------------------------------
   Locks the pure Phase 106 contract without reading or writing db.json:

     1. Four-zone matrix (Local, Metro, Rest of India, North-East & J&K/Ladakh)
        with configurable SLA days, base rate, free-shipping threshold, COD.
     2. 6-digit PIN code -> zone inference and rate + SLA simulator.
     3. Seller KYC validation: GSTIN (15), PAN (10), IFSC (11), PIN (6),
        Indian State / UT, bank account and contact details.
     4. Seller lifecycle Pending KYC -> Verified -> Active Partner with
        forward-only transitions and commission tier assignment.
     5. Route mounting, admin auth + 2FA gating, write-lock bypass rules and
        audit trail recording.
   ========================================================================== */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const logistics = require("../src/lib/logisticsMatrix");

const ROOT = path.join(__dirname, "..", "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

const VALID_APPLICATION = {
  legalName: "Sahyadri Electronics Private Limited",
  brandName: "Sahyadri Tech",
  email: "seller@sahyadritech.in",
  phone: "9876543210",
  category: "electronics",
  gstin: "27AAPFU0939F1ZV",
  pan: "AAPFU0939F",
  ifsc: "HDFC0001234",
  bankAccountName: "Sahyadri Electronics Private Limited",
  bankAccountNumber: "50100123456789",
  pincode: "411001",
  state: "Maharashtra",
  city: "Pune",
  termsAccepted: true
};

test("Phase 106 defines the four Pan-India logistics zones with editable SLA and rates", () => {
  assert.deepEqual(logistics.ZONE_IDS, ["local", "metro", "rest", "special"]);
  assert.equal(logistics.LOGISTICS_ZONES.length, 4);
  const labels = logistics.LOGISTICS_ZONES.map((zone) => zone.label).join(" | ");
  assert.match(labels, /Local \/ Intra-City/);
  assert.match(labels, /Metro-to-Metro/);
  assert.match(labels, /Rest of India/);
  assert.match(labels, /North-East & J&K \/ Ladakh Special Zone/);

  const config = logistics.normalizeLogisticsConfig({}, logistics.DEFAULT_LOGISTICS_CONFIG);
  assert.equal(config.zones.length, 4);
  for (const zone of config.zones) {
    assert.ok(Number.isInteger(zone.slaDays) && zone.slaDays >= 1);
    assert.ok(Number.isFinite(zone.baseRate) && zone.baseRate >= 0);
  }
  assert.equal(typeof config.freeShippingThreshold, "number");
  assert.equal(typeof config.codEnabled, "boolean");
  assert.equal(typeof config.codFee, "number");
});

test("Phase 106 validates logistics config boundaries", () => {
  const good = logistics.normalizeLogisticsConfig({
    zones: [
      { id: "local", slaDays: 1, baseRate: 39 },
      { id: "metro", slaDays: 2, baseRate: 79 },
      { id: "rest", slaDays: 5, baseRate: 139 },
      { id: "special", slaDays: 8, baseRate: 219 }
    ],
    freeShippingThreshold: 1499,
    codEnabled: false,
    codFee: 49,
    originPincode: "400001"
  }, logistics.DEFAULT_LOGISTICS_CONFIG);
  assert.equal(logistics.validateLogisticsConfig(good).ok, true);

  const badSla = { ...good, zones: good.zones.map((zone) => (zone.id === "local" ? { ...zone, slaDays: 0 } : zone)) };
  assert.equal(logistics.validateLogisticsConfig(badSla).ok, false);

  const badRate = { ...good, zones: good.zones.map((zone) => (zone.id === "metro" ? { ...zone, baseRate: -1 } : zone)) };
  assert.equal(logistics.validateLogisticsConfig(badRate).ok, false);

  const badCod = { ...good, codEnabled: "yes" };
  assert.equal(logistics.validateLogisticsConfig(badCod).ok, false);

  const badOrigin = { ...good, originPincode: "012345" };
  assert.equal(logistics.validateLogisticsConfig(badOrigin).ok, false);
});

test("Phase 106 infers zones from 6-digit PIN codes", () => {
  assert.equal(logistics.isValidPincode("110001"), true);
  assert.equal(logistics.isValidPincode("012345"), false);
  assert.equal(logistics.isValidPincode("12345"), false);
  assert.equal(logistics.inferZoneFromPincode("110001", "110001"), "local");
  assert.equal(logistics.inferZoneFromPincode("110001", "560001"), "metro");
  assert.equal(logistics.inferZoneFromPincode("400051", "560001"), "metro");
  assert.equal(logistics.inferZoneFromPincode("411001", "110001"), "metro");
  assert.equal(logistics.inferZoneFromPincode("781001", "110001"), "special"); // Guwahati, Assam
  assert.equal(logistics.inferZoneFromPincode("190001", "110001"), "special"); // Srinagar, J&K
  assert.equal(logistics.inferZoneFromPincode("194101", "110001"), "special"); // Leh, Ladakh
  assert.equal(logistics.inferZoneFromPincode("737101", "110001"), "special"); // Gangtok, Sikkim
  assert.equal(logistics.inferZoneFromPincode("226001", "110001"), "rest"); // Lucknow
  assert.equal(logistics.inferZoneFromPincode("abc", "110001"), null);
});

test("Phase 106 rate + SLA simulator computes shipping, free threshold and COD", () => {
  const config = logistics.normalizeLogisticsConfig({
    zones: [
      { id: "local", slaDays: 1, baseRate: 50 },
      { id: "metro", slaDays: 2, baseRate: 100 },
      { id: "rest", slaDays: 4, baseRate: 150 },
      { id: "special", slaDays: 7, baseRate: 250 }
    ],
    freeShippingThreshold: 1000,
    codEnabled: true,
    codFee: 40,
    originPincode: "110001"
  }, logistics.DEFAULT_LOGISTICS_CONFIG);

  const prepaid = logistics.calculateShippingQuote(config, {
    pincode: "560001",
    weightKg: 1,
    orderValue: 500,
    paymentMethod: "prepaid"
  });
  assert.equal(prepaid.ok, true);
  assert.equal(prepaid.zone, "metro");
  assert.equal(prepaid.slaDays, 2);
  assert.equal(prepaid.baseRate, 100);
  assert.equal(prepaid.shippingCharge, 100);
  assert.equal(prepaid.freeShippingApplied, false);
  assert.equal(prepaid.codFee, 0);
  assert.equal(prepaid.totalCharge, 100);
  assert.equal(prepaid.currency, "INR");

  const free = logistics.calculateShippingQuote(config, {
    pincode: "560001",
    weightKg: 2,
    orderValue: 1500,
    paymentMethod: "prepaid"
  });
  assert.equal(free.freeShippingApplied, true);
  assert.equal(free.shippingCharge, 125);
  assert.equal(free.totalCharge, 0);

  const cod = logistics.calculateShippingQuote(config, {
    pincode: "781001",
    weightKg: 1,
    orderValue: 500,
    paymentMethod: "cod"
  });
  assert.equal(cod.zone, "special");
  assert.equal(cod.slaDays, 7);
  assert.equal(cod.codFee, 40);
  assert.equal(cod.totalCharge, 290);

  const invalid = logistics.calculateShippingQuote(config, { pincode: "12" });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.error, "invalid_pincode");

  const noCod = logistics.calculateShippingQuote({ ...config, codEnabled: false }, {
    pincode: "560001",
    orderValue: 500,
    paymentMethod: "cod"
  });
  assert.equal(noCod.ok, false);
  assert.equal(noCod.error, "cod_unavailable");
});

test("Phase 106 validates Indian seller KYC documents and states", () => {
  assert.equal(logistics.validateGstin("27AAPFU0939F1ZV").ok, true);
  assert.equal(logistics.validateGstin("27AAPFU0939F1Z").ok, false);
  assert.equal(logistics.validateGstin("99AAPFU0939F1ZV").ok, false);
  assert.equal(logistics.validatePan("AAPFU0939F").ok, true);
  assert.equal(logistics.validatePan("AAPFU09391").ok, false);
  assert.equal(logistics.validatePan("AAPZU0939F").ok, false);
  assert.equal(logistics.validateIfsc("HDFC0001234").ok, true);
  assert.equal(logistics.validateIfsc("HDFC1001234").ok, false);
  assert.equal(logistics.validateIfsc("HDFC000123").ok, false);
  assert.equal(logistics.validatePincode("411001").ok, true);
  assert.equal(logistics.validatePincode("41100").ok, false);

  assert.equal(logistics.INDIAN_STATES_AND_UTS.length, 36);
  assert.ok(logistics.INDIAN_STATES_AND_UTS.includes("Maharashtra"));
  assert.ok(logistics.INDIAN_STATES_AND_UTS.includes("Ladakh"));
  assert.ok(logistics.INDIAN_STATES_AND_UTS.includes("Jammu and Kashmir"));
  assert.equal(logistics.isValidIndianState("Maharashtra"), true);
  assert.equal(logistics.isValidIndianState("Atlantis"), false);

  const valid = logistics.validateSellerApplication(VALID_APPLICATION);
  assert.equal(valid.ok, true, JSON.stringify(valid.errors));
  assert.equal(valid.value.gstin, "27AAPFU0939F1ZV");
  assert.equal(valid.value.pan, "AAPFU0939F");
  assert.equal(valid.value.ifsc, "HDFC0001234");
  assert.equal(valid.value.pincode, "411001");

  const broken = logistics.validateSellerApplication({
    ...VALID_APPLICATION,
    gstin: "BAD",
    pan: "BAD",
    ifsc: "BAD",
    pincode: "000",
    state: "Nowhere",
    phone: "12345",
    termsAccepted: false
  });
  assert.equal(broken.ok, false);
  const fields = broken.errors.map((item) => item.field);
  for (const field of ["gstin", "pan", "ifsc", "pincode", "state", "phone", "termsAccepted"]) {
    assert.ok(fields.includes(field), `expected validation error for ${field}`);
  }
});

test("Phase 106 seller lifecycle advances Pending KYC -> Verified -> Active Partner", () => {
  const created = logistics.createSellerApplication(VALID_APPLICATION, { commissionTier: "growth" });
  assert.equal(created.ok, true);
  assert.equal(created.application.status, "pending_kyc");
  assert.equal(created.application.commissionTier, "growth");

  const invalidSkip = logistics.advanceSellerLifecycle(created.application, { status: "active_partner" });
  assert.equal(invalidSkip.ok, false, "cannot skip the Verified stage");

  const verified = logistics.advanceSellerLifecycle(created.application, {
    status: "verified",
    commissionTier: "growth"
  });
  assert.equal(verified.ok, true);
  assert.equal(verified.application.status, "verified");
  assert.deepEqual(verified.application.lifecycle, ["pending_kyc", "verified"]);
  assert.equal(verified.application.commissionTier, "growth");
  assert.ok(verified.application.verifiedAt);

  const active = logistics.advanceSellerLifecycle(verified.application, {
    status: "active_partner",
    commissionTier: "enterprise"
  });
  assert.equal(active.ok, true);
  assert.equal(active.application.status, "active_partner");
  assert.equal(active.application.commissionTier, "enterprise");
  assert.deepEqual(active.application.lifecycle, ["pending_kyc", "verified", "active_partner"]);

  const backward = logistics.advanceSellerLifecycle(active.application, { status: "verified" });
  assert.equal(backward.ok, false, "lifecycle must be forward-only");

  const rejected = logistics.advanceSellerLifecycle(created.application, {
    status: "rejected",
    reviewNotes: "GSTIN name mismatch"
  });
  assert.equal(rejected.ok, true);
  assert.equal(rejected.application.status, "rejected");
  assert.equal(rejected.application.rejectionReason, "GSTIN name mismatch");

  const view = logistics.buildSellerView(active.application);
  assert.equal(view.bankAccountMasked.endsWith("6789"), true);
  assert.equal(view.bankAccountMasked.includes("5010012345"), false);
  assert.equal(view.commissionPercent, 4);
  assert.equal(view.commissionLabel, "Enterprise Partner");
});

test("Phase 106 routes mount public + admin endpoints behind 2FA and write-lock rules", () => {
  const server = read("backend/src/server.js");
  const routes = read("backend/src/routes/logisticsRoutes.js");
  const writeLock = read("backend/src/middleware/writeLockMiddleware.js");

  assert.match(server, /require\("\.\/routes\/logisticsRoutes"\)/);
  assert.match(server, /app\.use\("\/api", logisticsRoutes\)/);

  assert.match(routes, /router\.get\("\/logistics\/zones"/);
  assert.match(routes, /router\.post\("\/logistics\/quote"/);
  assert.match(routes, /router\.post\("\/seller\/onboarding"/);
  assert.match(routes, /router\.get\("\/seller\/onboarding\/:id"/);
  assert.match(routes, /router\.get\("\/admin\/logistics\/config", requireAuth, requireAdmin/);
  assert.match(routes, /router\.get\("\/admin\/logistics\/sellers", requireAuth, requireAdmin/);

  for (const marker of [
    'router.put("/admin/logistics/config", requireAuth, requireAdmin, requireAdminTwoFactorSession',
    '"/admin/logistics/sellers/:id/lifecycle",'
  ]) {
    const idx = routes.indexOf(marker);
    assert.ok(idx >= 0, `logisticsRoutes.js must define ${marker}`);
    const rest = routes.slice(idx);
    const nextRoute = rest.slice(marker.length).search(/\nrouter\.(get|post|put)\(/);
    const snippet = nextRoute === -1 ? rest : rest.slice(0, marker.length + nextRoute);
    assert.match(snippet, /withWriteLock/, `${marker} must take the write lock inside the handler`);
    assert.match(snippet, /recordAdminAudit\(/, `${marker} must record an admin audit entry`);
    assert.match(snippet, /writeDb\(db\)/, `${marker} must persist through writeDb`);
  }
  assert.match(routes, /readDb\(\)/);

  assert.match(writeLock, /logistics\\\/config/);
  assert.match(writeLock, /logistics\\\/sellers\\\/\[\^\/\]\+\\\/lifecycle/);
  assert.match(writeLock, /seller\\\/onboarding/);
  assert.match(writeLock, /logistics\\\/quote/);
});
