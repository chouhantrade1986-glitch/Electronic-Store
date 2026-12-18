/* ==========================================================================
   ElectroMart - Phase 95 storefront promo banner engine
   --------------------------------------------------------------------------
   Seller Central manages the rotating homepage hero banners through this
   library. Every mutation is validated server-side:

     - title is required (<= 120 chars), subtitle/badge/CTA label have safe
       length bounds
     - CTA links only allow http(s) URLs or relative storefront paths; any
       other scheme (javascript:, data:, blocked:, protocol-relative or
       whitespace/quote injection) is rejected with UNSAFE_BANNER_LINK
     - only `active` banners are exposed by the public endpoint, so an
       operator can stage a campaign before switching it live
   ========================================================================== */
"use strict";

const { randomUUID } = require("crypto");

const MAX_BANNER_TEXT = 120;
const MAX_BANNER_SUBTITLE = 240;
const MAX_BANNER_BADGE = 48;
const MAX_BANNER_CTA_LABEL = 60;
const MAX_BANNER_LINK = 500;

function toIsoDate(value, fallback) {
  if (!value) return fallback;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toISOString();
}

function normalizeSchemaForLinkCheck(value) {
  return String(value || "").replace(/[\u0000-\u001f\u007f]+/g, "").trim();
}

function isSafeBannerLink(value) {
  const raw = normalizeSchemaForLinkCheck(value);
  if (!raw) return true;
  if (raw.length > MAX_BANNER_LINK) return false;
  if (/[\s"'<>`\\]/.test(raw)) return false;
  if (raw.startsWith("//")) return false;

  const schemeMatch = raw.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    return scheme === "http" || scheme === "https";
  }
  // Relative storefront path such as products.html?category=laptop, /help or #deals.
  return /^(?:\.{0,2}\/|\?|#|[a-z0-9][a-z0-9._~!$&'()*+,;=:@%-]*\.html(?:[?#].*)?$)/i.test(raw);
}

function normalizeBannerRecord(input = {}, options = {}) {
  const source = input && typeof input === "object" ? input : {};
  const now = options.now || new Date().toISOString();
  return {
    id: String(source.id || options.id || `bnr_${randomUUID()}`),
    title: String(source.title || "").trim(),
    subtitle: String(source.subtitle || "").trim(),
    badge: String(source.badge || "").trim(),
    ctaLabel: String(source.ctaLabel || "").trim(),
    ctaLink: String(source.ctaLink || "products.html").trim(),
    active: source.active !== false,
    createdAt: toIsoDate(source.createdAt, now),
    updatedAt: toIsoDate(source.updatedAt, now)
  };
}

function publicBannerView(record) {
  if (!record) return null;
  return {
    id: record.id,
    title: record.title,
    subtitle: record.subtitle,
    badge: record.badge,
    ctaLabel: record.ctaLabel,
    ctaLink: record.ctaLink,
    active: record.active
  };
}

function validateBannerPayload(payload = {}, options = {}) {
  const partial = options.partial === true;
  const body = payload && typeof payload === "object" ? payload : {};
  const errors = [];
  const record = {};
  let unsafeLink = false;

  const hasTitle = Object.prototype.hasOwnProperty.call(body, "title");
  if (!partial || hasTitle) {
    const title = String(body.title || "").trim();
    if (!title) {
      errors.push("Banner title is required.");
    } else if (title.length > MAX_BANNER_TEXT) {
      errors.push(`Banner title must be ${MAX_BANNER_TEXT} characters or fewer.`);
    } else {
      record.title = title;
    }
  }

  if (body.subtitle !== undefined) {
    const subtitle = String(body.subtitle || "").trim();
    if (subtitle.length > MAX_BANNER_SUBTITLE) {
      errors.push(`Banner subtitle must be ${MAX_BANNER_SUBTITLE} characters or fewer.`);
    } else {
      record.subtitle = subtitle;
    }
  }

  if (body.badge !== undefined) {
    const badge = String(body.badge || "").trim();
    if (badge.length > MAX_BANNER_BADGE) {
      errors.push(`Banner badge must be ${MAX_BANNER_BADGE} characters or fewer.`);
    } else {
      record.badge = badge;
    }
  }

  if (body.ctaLabel !== undefined) {
    const ctaLabel = String(body.ctaLabel || "").trim();
    if (ctaLabel.length > MAX_BANNER_CTA_LABEL) {
      errors.push(`CTA label must be ${MAX_BANNER_CTA_LABEL} characters or fewer.`);
    } else {
      record.ctaLabel = ctaLabel;
    }
  }

  if (body.ctaLink !== undefined) {
    const ctaLink = String(body.ctaLink || "").trim();
    if (ctaLink.length > MAX_BANNER_LINK) {
      errors.push(`CTA link must be ${MAX_BANNER_LINK} characters or fewer.`);
    } else if (!isSafeBannerLink(ctaLink)) {
      unsafeLink = true;
      errors.push("CTA link must be an http(s) URL or a relative ElectroMart page.");
    } else {
      record.ctaLink = ctaLink || "products.html";
    }
  }

  if (body.active !== undefined) {
    if (typeof body.active !== "boolean") {
      errors.push("Active must be true or false.");
    } else {
      record.active = body.active;
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    unsafeLink,
    record
  };
}

function ensureBannerCollection(db) {
  if (!db || typeof db !== "object") return [];
  if (!Array.isArray(db.promoBanners)) {
    db.promoBanners = [];
  }
  return db.promoBanners;
}

function listBannerRecords(db) {
  const collection = db && Array.isArray(db.promoBanners) ? db.promoBanners : [];
  return collection
    .map((banner) => normalizeBannerRecord(banner))
    .sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime());
}

function listPublicBanners(db) {
  return listBannerRecords(db)
    .filter((banner) => banner.active === true && banner.title)
    .map(publicBannerView);
}

function createBannerRecord(db, payload = {}, options = {}) {
  const validation = validateBannerPayload(payload, { partial: false });
  if (!validation.ok) {
    return {
      ok: false,
      status: 400,
      code: validation.unsafeLink ? "UNSAFE_BANNER_LINK" : "INVALID_BANNER",
      errors: validation.errors,
      message: validation.errors[0]
    };
  }
  const now = String(options.now || new Date().toISOString());
  const collection = ensureBannerCollection(db);
  const record = normalizeBannerRecord({
    ...validation.record,
    active: validation.record.active !== false,
    createdAt: now,
    updatedAt: now
  }, { now });
  collection.push(record);
  return { ok: true, status: 201, banner: publicBannerView(record), record };
}

function updateBannerRecord(db, id, patch = {}, options = {}) {
  const targetId = String(id || "").trim();
  if (!targetId) {
    return { ok: false, status: 400, code: "INVALID_BANNER", message: "Banner id is required." };
  }
  const collection = ensureBannerCollection(db);
  const index = collection.findIndex((banner) => String(banner && banner.id || "") === targetId);
  if (index === -1) {
    return { ok: false, status: 404, code: "BANNER_NOT_FOUND", message: "This banner no longer exists." };
  }

  const validation = validateBannerPayload(patch, { partial: true });
  if (!validation.ok) {
    return {
      ok: false,
      status: 400,
      code: validation.unsafeLink ? "UNSAFE_BANNER_LINK" : "INVALID_BANNER",
      errors: validation.errors,
      message: validation.errors[0]
    };
  }

  const current = normalizeBannerRecord(collection[index]);
  const next = normalizeBannerRecord({
    ...current,
    ...validation.record,
    id: current.id,
    createdAt: current.createdAt,
    updatedAt: String(options.now || new Date().toISOString())
  });
  collection[index] = next;
  return { ok: true, status: 200, banner: publicBannerView(next), record: next };
}

function deleteBannerRecord(db, id) {
  const targetId = String(id || "").trim();
  const collection = ensureBannerCollection(db);
  const index = collection.findIndex((banner) => String(banner && banner.id || "") === targetId);
  if (index === -1) {
    return { ok: false, status: 404, code: "BANNER_NOT_FOUND", message: "This banner no longer exists." };
  }
  const [removed] = collection.splice(index, 1);
  return { ok: true, status: 200, deletedId: targetId, banner: publicBannerView(normalizeBannerRecord(removed)) };
}

module.exports = {
  MAX_BANNER_BADGE,
  MAX_BANNER_CTA_LABEL,
  MAX_BANNER_LINK,
  MAX_BANNER_SUBTITLE,
  MAX_BANNER_TEXT,
  createBannerRecord,
  deleteBannerRecord,
  ensureBannerCollection,
  isSafeBannerLink,
  listBannerRecords,
  listPublicBanners,
  normalizeBannerRecord,
  publicBannerView,
  updateBannerRecord,
  validateBannerPayload
};
