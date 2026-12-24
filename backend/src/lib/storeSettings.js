/* ==========================================================================
   ElectroMart - Phase 109 server-authoritative store settings
   --------------------------------------------------------------------------
   Seller Central shipping, COD and promo-engine controls live in
   `db.storeSettings`. Reads always return a normalized, safe view; writes are
   2FA-gated in adminRoutes and validated here before persistence.
   ========================================================================== */
"use strict";

const COUPON_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{2,23}$/;

const DEFAULT_STORE_SETTINGS = Object.freeze({
  freeShippingThreshold: 499,
  standardShippingFee: 40,
  expressShippingFee: 99,
  returnWindowDays: 7,
  codEnabled: true,
  codMaxAmount: 50000,
  autoApplyEnabled: false,
  autoApplyCoupon: "",
  stackingEnabled: true,
  campaigns: Object.freeze({
    ELECTRO10: Object.freeze({ enabled: true }),
    FESTIVE500: Object.freeze({ enabled: true }),
    FREESHIP: Object.freeze({ enabled: true })
  })
});

function toNumber(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeBoolean(value, fallback) {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return fallback;
}

function normalizeCampaigns(value) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const result = {};
  Object.keys(DEFAULT_STORE_SETTINGS.campaigns).forEach((code) => {
    const entry = source[code];
    const enabled = typeof entry === "boolean"
      ? entry
      : entry && typeof entry === "object"
        ? normalizeBoolean(entry.enabled, true)
        : true;
    result[code] = { enabled };
  });
  return result;
}

function normalizeStoreSettings(input = {}) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const settings = {
    freeShippingThreshold: Math.max(0, toNumber(source.freeShippingThreshold, DEFAULT_STORE_SETTINGS.freeShippingThreshold)),
    standardShippingFee: Math.max(0, toNumber(source.standardShippingFee, DEFAULT_STORE_SETTINGS.standardShippingFee)),
    expressShippingFee: Math.max(0, toNumber(source.expressShippingFee, DEFAULT_STORE_SETTINGS.expressShippingFee)),
    returnWindowDays: Math.max(1, Math.floor(toNumber(source.returnWindowDays, DEFAULT_STORE_SETTINGS.returnWindowDays))),
    codEnabled: normalizeBoolean(source.codEnabled, DEFAULT_STORE_SETTINGS.codEnabled),
    codMaxAmount: Math.max(0, toNumber(source.codMaxAmount, DEFAULT_STORE_SETTINGS.codMaxAmount)),
    autoApplyEnabled: normalizeBoolean(source.autoApplyEnabled, DEFAULT_STORE_SETTINGS.autoApplyEnabled),
    autoApplyCoupon: String(source.autoApplyCoupon || "").trim().toUpperCase(),
    stackingEnabled: normalizeBoolean(source.stackingEnabled, DEFAULT_STORE_SETTINGS.stackingEnabled),
    campaigns: normalizeCampaigns(source.campaigns)
  };
  if (!settings.autoApplyCoupon || !COUPON_CODE_PATTERN.test(settings.autoApplyCoupon)) {
    settings.autoApplyCoupon = "";
  }
  return settings;
}

function getStoreSettings(db) {
  return normalizeStoreSettings(db && db.storeSettings ? db.storeSettings : {});
}

function publicStoreSettings(settings) {
  const normalized = normalizeStoreSettings(settings);
  return {
    ...normalized,
    campaigns: Object.keys(normalized.campaigns).map((code) => ({
      code,
      enabled: normalized.campaigns[code].enabled !== false
    }))
  };
}

function validateStoreSettingsPatch(payload = {}) {
  const body = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : {};
  const errors = [];
  const patch = {};

  const numericRules = [
    ["freeShippingThreshold", 0, 1000000, false],
    ["standardShippingFee", 0, 100000, false],
    ["expressShippingFee", 0, 100000, false],
    ["returnWindowDays", 1, 90, true],
    ["codMaxAmount", 0, 1000000, false]
  ];
  numericRules.forEach(([field, min, max, integer]) => {
    if (!Object.prototype.hasOwnProperty.call(body, field)) return;
    const value = Number(body[field]);
    if (!Number.isFinite(value) || value < min || value > max || (integer && Math.floor(value) !== value)) {
      errors.push(`${field} must be a valid number between ${min} and ${max}.`);
    } else {
      patch[field] = integer ? Math.floor(value) : Number(value.toFixed(2));
    }
  });

  ["codEnabled", "autoApplyEnabled", "stackingEnabled"].forEach((field) => {
    if (!Object.prototype.hasOwnProperty.call(body, field)) return;
    if (typeof body[field] !== "boolean") {
      errors.push(`${field} must be true or false.`);
    } else {
      patch[field] = body[field];
    }
  });

  if (Object.prototype.hasOwnProperty.call(body, "autoApplyCoupon")) {
    const code = String(body.autoApplyCoupon || "").trim().toUpperCase();
    if (code && !COUPON_CODE_PATTERN.test(code)) {
      errors.push("autoApplyCoupon must be a valid promo code or empty.");
    } else {
      patch.autoApplyCoupon = code;
    }
  }

  if (Object.prototype.hasOwnProperty.call(body, "campaigns")) {
    if (!body.campaigns || typeof body.campaigns !== "object" || Array.isArray(body.campaigns)) {
      errors.push("campaigns must be an object keyed by campaign code.");
    } else {
      const campaigns = {};
      const knownCampaigns = Object.keys(DEFAULT_STORE_SETTINGS.campaigns);
      Object.keys(body.campaigns).forEach((rawCode) => {
        const code = String(rawCode || "").trim().toUpperCase();
        if (!COUPON_CODE_PATTERN.test(code) || !knownCampaigns.includes(code)) {
          errors.push(`Unknown campaign code ${rawCode}.`);
          return;
        }
        const entry = body.campaigns[rawCode];
        const enabled = typeof entry === "boolean"
          ? entry
          : entry && typeof entry === "object"
            ? entry.enabled
            : undefined;
        if (typeof enabled !== "boolean") {
          errors.push(`Campaign ${code} enabled must be true or false.`);
          return;
        }
        campaigns[code] = { enabled };
      });
      patch.campaigns = campaigns;
    }
  }

  return { ok: errors.length === 0, errors, patch };
}

function updateStoreSettings(db, payload = {}) {
  const validation = validateStoreSettingsPatch(payload);
  if (!validation.ok) {
    return { ok: false, status: 400, errors: validation.errors, message: validation.errors[0] };
  }
  const current = getStoreSettings(db);
  const next = normalizeStoreSettings({
    ...current,
    ...validation.patch,
    campaigns: validation.patch.campaigns
      ? { ...current.campaigns, ...validation.patch.campaigns }
      : current.campaigns
  });
  return { ok: true, status: 200, settings: next, publicSettings: publicStoreSettings(next) };
}

module.exports = {
  COUPON_CODE_PATTERN,
  DEFAULT_STORE_SETTINGS,
  getStoreSettings,
  normalizeStoreSettings,
  publicStoreSettings,
  updateStoreSettings,
  validateStoreSettingsPatch
};
