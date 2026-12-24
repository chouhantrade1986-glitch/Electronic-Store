/* ==========================================================================
   ElectroMart - Phase 110 Storefront CMS / Visual Editor engine
   --------------------------------------------------------------------------
   Versioned, server-authoritative storefront content with 11-language
   overrides. Admins edit a draft, preview it, publish atomically and can
   roll back to any previously published version. Every mutation is audited
   and the public storefront only ever reads the published snapshot.
   ========================================================================== */
"use strict";

const { randomBytes } = require("crypto");

const SUPPORTED_LANGUAGES = Object.freeze([
  "en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"
]);
const MAX_HERO_BANNERS = 8;
const MAX_ANNOUNCEMENTS = 10;
const MAX_DEPARTMENTS = 18;
const MAX_FEATURED_BLOCKS = 12;
const MAX_FOOTER_COLUMNS = 6;
const MAX_FOOTER_LINKS = 12;
const MAX_HISTORY_ENTRIES = 100;
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,59}$/;
const FORBIDDEN_HREF_PATTERN = /^(?:javascript|data|vbscript):/i;

function normalizeText(value, maxLength = 500) {
  return String(value === null || value === undefined ? "" : value).trim().slice(0, maxLength);
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function sanitizeHref(value, fallback = "#") {
  const raw = normalizeText(value, 500);
  if (!raw) return fallback;
  if (FORBIDDEN_HREF_PATTERN.test(raw)) return fallback;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (/^(?:\/|#|\.\/|\.\.\/)/.test(raw)) return raw;
  if (/^[a-zA-Z0-9._-]+\.html(?:[?#][^<>\s]*)?$/.test(raw)) return raw;
  if (/^mailto:[^\s<>]+$/i.test(raw)) return raw;
  return fallback;
}

function sanitizeImageUrl(value) {
  const raw = normalizeText(value, 1000);
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw) || /^\/[^\s<>]*$/.test(raw) || /^\.\/[^\s<>]*$/.test(raw)) {
    return raw;
  }
  return "";
}

function sanitizeId(value, fallback) {
  const raw = normalizeText(value, 60).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "");
  if (raw && ID_PATTERN.test(raw)) return raw;
  return fallback;
}

function sameTranslations(fields) {
  const base = {};
  Object.keys(fields).forEach((field) => {
    base[field] = normalizeText(fields[field], 600);
  });
  const translations = {};
  SUPPORTED_LANGUAGES.forEach((lang) => {
    translations[lang] = { ...base };
  });
  return translations;
}

function defaultCmsContent() {
  return {
    heroBanners: [
      {
        id: "hero-electromart-savings",
        enabled: true,
        image: "",
        href: "deals.html",
        translations: sameTranslations({
          title: "ElectroMart Mega Electronics Savings",
          subtitle: "Verified Pan-India electronics with GST invoices and fast delivery.",
          cta: "Shop Deals"
        })
      },
      {
        id: "hero-electromart-business",
        enabled: true,
        image: "",
        href: "business.html",
        translations: sameTranslations({
          title: "ElectroMart for Business",
          subtitle: "Bulk procurement, GST input tax credit and formal quotes in 4 hours.",
          cta: "Explore Business"
        })
      }
    ],
    announcements: [
      {
        id: "announcement-free-delivery",
        enabled: true,
        href: "shipping-policy.html",
        translations: sameTranslations({
          text: "Free Pan-India delivery on eligible ElectroMart orders with GST invoice."
        })
      }
    ],
    departments: [
      { id: "dept-mobiles", icon: "📱", href: "products.html?category=mobile", translations: sameTranslations({ label: "Mobiles" }) },
      { id: "dept-laptops", icon: "💻", href: "laptops.html", translations: sameTranslations({ label: "Laptops" }) },
      { id: "dept-audio", icon: "🎧", href: "products.html?category=audio", translations: sameTranslations({ label: "Audio" }) },
      { id: "dept-computers", icon: "🖥️", href: "computers.html", translations: sameTranslations({ label: "Computers" }) },
      { id: "dept-deals", icon: "🏷️", href: "deals.html", translations: sameTranslations({ label: "Deals" }) }
    ],
    featuredBlocks: [
      {
        id: "featured-trending",
        position: 1,
        href: "deals.html",
        productIds: [],
        translations: sameTranslations({
          title: "Trending ElectroMart Picks",
          subtitle: "Curated flagships with transparent INR pricing."
        })
      }
    ],
    footer: {
      notice: {
        id: "footer-notice",
        translations: sameTranslations({
          text: "ElectroMart - genuine electronics, GST invoices and Pan-India support."
        })
      },
      columns: [
        {
          id: "footer-shop",
          translations: sameTranslations({ title: "Shop" }),
          links: [
            { id: "footer-link-deals", href: "deals.html", translations: sameTranslations({ label: "Deals" }) },
            { id: "footer-link-business", href: "business.html", translations: sameTranslations({ label: "ElectroMart for Business" }) }
          ]
        },
        {
          id: "footer-support",
          translations: sameTranslations({ title: "Support" }),
          links: [
            { id: "footer-link-faq", href: "faq.html", translations: sameTranslations({ label: "Help" }) },
            { id: "footer-link-shipping", href: "shipping-policy.html", translations: sameTranslations({ label: "Shipping Policy" }) }
          ]
        }
      ]
    }
  };
}

function normalizeTranslationFields(rawFields, fieldNames, fallbackFields = {}) {
  const result = {};
  const source = rawFields && typeof rawFields === "object" && !Array.isArray(rawFields) ? rawFields : {};
  fieldNames.forEach((field) => {
    const rawValue = source[field];
    const value = normalizeText(rawValue, field === "subtitle" || field === "text" ? 600 : 180);
    result[field] = value || normalizeText(fallbackFields[field], 600);
  });
  return result;
}

function normalizeTranslations(raw, fields, fallbackTranslations, fallbackShadow) {
  const primaryField = fields[0];
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  let stringInput = "";
  if (typeof raw === "string") stringInput = raw;
  const result = {};
  SUPPORTED_LANGUAGES.forEach((lang) => {
    const fallback = (fallbackTranslations && fallbackTranslations[lang])
      || (fallbackShadow && fallbackShadow[lang])
      || {};
    let rawLang = source[lang] !== undefined ? source[lang] : undefined;
    if (rawLang === undefined && source.translations && typeof source.translations === "object") {
      rawLang = source.translations[lang];
    }
    let fieldsSource = {};
    if (typeof rawLang === "string") {
      fieldsSource = { [primaryField]: rawLang };
    } else if (rawLang && typeof rawLang === "object" && !Array.isArray(rawLang)) {
      fieldsSource = rawLang;
    } else if (stringInput && lang === "en") {
      fieldsSource = { [primaryField]: stringInput };
    }
    const normalized = normalizeTranslationFields(fieldsSource, fields, fallback);
    const hasAnyValue = fields.some((field) => normalized[field]);
    result[lang] = hasAnyValue ? normalized : normalizeTranslationFields({}, fields, fallback);
  });
  return result;
}

function normalizeProductIds(value) {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(
    value.map((item) => normalizeText(item, 120)).filter(Boolean)
  )).slice(0, 60);
}

function normalizeNode(rawNode, baseNode, kind, index) {
  const source = rawNode && typeof rawNode === "object" && !Array.isArray(rawNode) ? rawNode : {};
  const base = baseNode && typeof baseNode === "object" ? baseNode : {};
  const fallbackId = base.id || `${kind}-${index + 1}`;
  const node = {
    id: sanitizeId(source.id !== undefined ? source.id : base.id, fallbackId),
    enabled: source.enabled !== undefined ? Boolean(source.enabled) : (base.enabled !== undefined ? Boolean(base.enabled) : true),
    href: sanitizeHref(source.href !== undefined ? source.href : base.href, "#")
  };
  if (kind === "hero") {
    node.image = sanitizeImageUrl(source.image !== undefined ? source.image : base.image);
    node.translations = normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["title", "subtitle", "cta"],
      base.translations
    );
  } else if (kind === "announcement") {
    node.translations = normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["text"],
      base.translations
    );
  } else if (kind === "department") {
    node.icon = normalizeText(source.icon !== undefined ? source.icon : base.icon, 12) || "🛍️";
    node.translations = normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["label"],
      base.translations
    );
  } else if (kind === "featured") {
    const position = Number(source.position !== undefined ? source.position : base.position);
    node.position = Number.isFinite(position) && position > 0 ? Math.floor(position) : index + 1;
    node.productIds = normalizeProductIds(source.productIds !== undefined ? source.productIds : base.productIds);
    node.translations = normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["title", "subtitle"],
      base.translations
    );
  }
  return node;
}

function normalizeSection(patchItems, baseItems, kind, maxItems) {
  const targetList = Array.isArray(patchItems) ? patchItems : (Array.isArray(baseItems) ? baseItems : []);
  const baseMap = new Map((Array.isArray(baseItems) ? baseItems : []).map((item) => [item && item.id, item]));
  const seen = new Set();
  const result = [];
  targetList.slice(0, maxItems).forEach((rawNode, index) => {
    const candidateId = rawNode && typeof rawNode === "object" ? rawNode.id : undefined;
    const baseNode = candidateId !== undefined ? baseMap.get(candidateId) : null;
    const normalized = normalizeNode(rawNode, baseNode, kind, index);
    if (seen.has(normalized.id)) {
      normalized.id = `${normalized.id}-${index + 1}`.slice(0, 60);
    }
    seen.add(normalized.id);
    result.push(normalized);
  });
  return result;
}

function normalizeFooterLink(rawLink, baseLink, index) {
  const source = rawLink && typeof rawLink === "object" ? rawLink : {};
  const base = baseLink && typeof baseLink === "object" ? baseLink : {};
  return {
    id: sanitizeId(source.id !== undefined ? source.id : base.id, `footer-link-${index + 1}`),
    href: sanitizeHref(source.href !== undefined ? source.href : base.href, "#"),
    translations: normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["label"],
      base.translations
    )
  };
}

function normalizeFooterColumn(rawColumn, baseColumn, index) {
  const source = rawColumn && typeof rawColumn === "object" ? rawColumn : {};
  const base = baseColumn && typeof baseColumn === "object" ? baseColumn : {};
  const baseLinks = Array.isArray(base.links) ? base.links : [];
  const baseLinkMap = new Map(baseLinks.map((link) => [link && link.id, link]));
  const rawLinks = Array.isArray(source.links) ? source.links : baseLinks;
  const seen = new Set();
  const links = rawLinks.slice(0, MAX_FOOTER_LINKS).map((rawLink, linkIndex) => {
    const id = rawLink && typeof rawLink === "object" ? rawLink.id : undefined;
    const normalized = normalizeFooterLink(rawLink, id ? baseLinkMap.get(id) : null, linkIndex);
    if (seen.has(normalized.id)) normalized.id = `${normalized.id}-${linkIndex + 1}`.slice(0, 60);
    seen.add(normalized.id);
    return normalized;
  });
  return {
    id: sanitizeId(source.id !== undefined ? source.id : base.id, `footer-column-${index + 1}`),
    translations: normalizeTranslations(
      source.translations !== undefined ? source.translations : source,
      ["title"],
      base.translations
    ),
    links
  };
}

function normalizeFooter(patchFooter, baseFooter) {
  const source = patchFooter && typeof patchFooter === "object" && !Array.isArray(patchFooter) ? patchFooter : null;
  const base = baseFooter && typeof baseFooter === "object" ? baseFooter : {};
  const baseColumns = Array.isArray(base.columns) ? base.columns : [];
  const baseColumnMap = new Map(baseColumns.map((column) => [column && column.id, column]));
  const rawColumns = source && Array.isArray(source.columns) ? source.columns : (
    source && source.columns === undefined ? baseColumns : baseColumns
  );
  const seen = new Set();
  const columns = rawColumns.slice(0, MAX_FOOTER_COLUMNS).map((rawColumn, index) => {
    const id = rawColumn && typeof rawColumn === "object" ? rawColumn.id : undefined;
    const normalized = normalizeFooterColumn(rawColumn, id ? baseColumnMap.get(id) : null, index);
    if (seen.has(normalized.id)) normalized.id = `${normalized.id}-${index + 1}`.slice(0, 60);
    seen.add(normalized.id);
    return normalized;
  });
  const baseNotice = base.notice && typeof base.notice === "object" ? base.notice : {};
  const rawNotice = source && source.notice !== undefined
    ? source.notice
    : (baseNotice.id ? baseNotice : {});
  const noticeSource = rawNotice && typeof rawNotice === "object" ? rawNotice : {};
  const notice = {
    id: sanitizeId(noticeSource.id !== undefined ? noticeSource.id : baseNotice.id, "footer-notice"),
    translations: normalizeTranslations(
      noticeSource.translations !== undefined ? noticeSource.translations : noticeSource,
      ["text"],
      baseNotice.translations
    )
  };
  return { notice, columns };
}

function normalizeCmsContent(input = {}, base = defaultCmsContent()) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const fallback = base && typeof base === "object" ? base : defaultCmsContent();
  const defaults = defaultCmsContent();
  return {
    heroBanners: normalizeSection(
      source.heroBanners !== undefined ? source.heroBanners : fallback.heroBanners,
      fallback.heroBanners || defaults.heroBanners,
      "hero",
      MAX_HERO_BANNERS
    ),
    announcements: normalizeSection(
      source.announcements !== undefined ? source.announcements : fallback.announcements,
      fallback.announcements || defaults.announcements,
      "announcement",
      MAX_ANNOUNCEMENTS
    ),
    departments: normalizeSection(
      source.departments !== undefined ? source.departments : fallback.departments,
      fallback.departments || defaults.departments,
      "department",
      MAX_DEPARTMENTS
    ),
    featuredBlocks: normalizeSection(
      source.featuredBlocks !== undefined ? source.featuredBlocks : fallback.featuredBlocks,
      fallback.featuredBlocks || defaults.featuredBlocks,
      "featured",
      MAX_FEATURED_BLOCKS
    ),
    footer: normalizeFooter(
      source.footer !== undefined ? source.footer : fallback.footer,
      fallback.footer || defaults.footer
    )
  };
}

function ensureCmsState(db) {
  if (!db || typeof db !== "object") {
    return { draft: null, published: null, history: [] };
  }
  if (!db.storefrontCms || typeof db.storefrontCms !== "object" || Array.isArray(db.storefrontCms)) {
    db.storefrontCms = { draft: null, published: null, history: [] };
  }
  if (!Array.isArray(db.storefrontCms.history)) db.storefrontCms.history = [];
  if (db.storefrontCms.draft && typeof db.storefrontCms.draft !== "object") db.storefrontCms.draft = null;
  if (db.storefrontCms.published && typeof db.storefrontCms.published !== "object") db.storefrontCms.published = null;
  return db.storefrontCms;
}

function actorSnapshot(actor) {
  const source = actor && typeof actor === "object" ? actor : {};
  return {
    actorId: normalizeText(source.id, 120),
    actorName: normalizeText(source.name, 120),
    actorEmail: normalizeText(source.email, 160)
  };
}

function pushHistory(state, entry) {
  state.history.unshift(entry);
  if (state.history.length > MAX_HISTORY_ENTRIES) {
    state.history = state.history.slice(0, MAX_HISTORY_ENTRIES);
  }
}

function draftSummary(state) {
  if (!state.draft) {
    return {
      version: 0,
      content: defaultCmsContent(),
      updatedAt: null,
      updatedBy: "",
      updatedByName: ""
    };
  }
  return {
    version: Number(state.draft.version) || 0,
    content: clone(state.draft.content),
    updatedAt: state.draft.updatedAt || null,
    updatedBy: state.draft.updatedBy || "",
    updatedByName: state.draft.updatedByName || ""
  };
}

function publishedSummary(state) {
  if (!state.published) {
    return {
      version: 0,
      publishedAt: null,
      publishedBy: "",
      publishedByName: "",
      content: defaultCmsContent()
    };
  }
  return {
    version: Number(state.published.version) || 0,
    publishedAt: state.published.publishedAt || null,
    publishedBy: state.published.publishedBy || "",
    publishedByName: state.published.publishedByName || "",
    content: clone(state.published.content)
  };
}

function getCmsDraftView(db) {
  const state = ensureCmsState(db);
  const draft = draftSummary(state);
  const published = publishedSummary(state);
  return {
    ok: true,
    draft,
    published: {
      version: published.version,
      publishedAt: published.publishedAt,
      publishedBy: published.publishedBy,
      publishedByName: published.publishedByName
    },
    hasUnpublishedChanges: published.version === 0
      ? state.draft !== null
      : Boolean(state.draft && JSON.stringify(state.draft.content) !== JSON.stringify(state.published.content)),
    content: draft.content
  };
}

function saveCmsDraft(db, patch = {}, actor, options = {}) {
  const source = patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {};
  const state = ensureCmsState(db);
  const baseContent = state.draft && state.draft.content
    ? state.draft.content
    : (state.published && state.published.content ? state.published.content : defaultCmsContent());
  const patchContent = source.content && typeof source.content === "object" && !Array.isArray(source.content)
    ? source.content
    : source;
  const normalized = normalizeCmsContent(patchContent, baseContent);
  const now = Number.isFinite(Number(options.now)) ? Number(options.now) : Date.now();
  const iso = new Date(now).toISOString();
  const actorInfo = actorSnapshot(actor);
  const nextVersion = (state.draft && Number(state.draft.version) || 0) + 1;
  state.draft = {
    version: nextVersion,
    content: normalized,
    updatedAt: iso,
    ...actorInfo
  };
  pushHistory(state, {
    id: `CMS-H-${randomBytes(5).toString("hex").toUpperCase()}`,
    action: "draft_saved",
    actionLabel: "CMS draft saved",
    version: nextVersion,
    publishedVersion: state.published ? Number(state.published.version) || 0 : 0,
    at: iso,
    note: normalizeText(source.changeNote || source.note, 300),
    ...actorInfo
  });
  return { ok: true, status: 200, ...getCmsDraftView(db) };
}

function publishCmsDraft(db, actor, options = {}) {
  const state = ensureCmsState(db);
  const source = options && typeof options === "object" ? options : {};
  const content = state.draft && state.draft.content
    ? clone(state.draft.content)
    : (state.published && state.published.content ? clone(state.published.content) : defaultCmsContent());
  const now = Number.isFinite(Number(source.now)) ? Number(source.now) : Date.now();
  const iso = new Date(now).toISOString();
  const actorInfo = actorSnapshot(actor);
  const nextVersion = (state.published && Number(state.published.version) || 0) + 1;
  state.published = {
    version: nextVersion,
    content: clone(content),
    publishedAt: iso,
    publishedBy: actorInfo.actorId,
    publishedByName: actorInfo.actorName,
    publishedByEmail: actorInfo.actorEmail
  };
  state.draft = {
    version: state.draft && Number(state.draft.version) ? Number(state.draft.version) : nextVersion,
    content: clone(content),
    updatedAt: iso,
    actorId: actorInfo.actorId,
    actorName: actorInfo.actorName,
    actorEmail: actorInfo.actorEmail
  };
  pushHistory(state, {
    id: `CMS-H-${randomBytes(5).toString("hex").toUpperCase()}`,
    action: "published",
    actionLabel: "CMS content published",
    version: nextVersion,
    publishedVersion: nextVersion,
    targetVersion: nextVersion,
    at: iso,
    note: normalizeText(source.note, 300),
    snapshot: clone(content),
    ...actorInfo
  });
  return { ok: true, status: 200, ...getCmsDraftView(db) };
}

function rollbackCms(db, targetVersion, actor, options = {}) {
  const state = ensureCmsState(db);
  const requested = Number(targetVersion);
  if (!Number.isInteger(requested) || requested < 1) {
    return { ok: false, status: 400, code: "INVALID_CMS_VERSION", message: "A valid published version is required for rollback." };
  }
  const entry = state.history.find((item) => item
    && item.action === "published"
    && Number(item.version) === requested
    && item.snapshot);
  if (!entry) {
    return { ok: false, status: 404, code: "CMS_VERSION_NOT_FOUND", message: `Published version ${requested} was not found in history.` };
  }
  const source = options && typeof options === "object" ? options : {};
  const now = Number.isFinite(Number(source.now)) ? Number(source.now) : Date.now();
  const iso = new Date(now).toISOString();
  const actorInfo = actorSnapshot(actor);
  const content = normalizeCmsContent(entry.snapshot, defaultCmsContent());
  const nextVersion = (state.published && Number(state.published.version) || 0) + 1;
  state.published = {
    version: nextVersion,
    content: clone(content),
    publishedAt: iso,
    publishedBy: actorInfo.actorId,
    publishedByName: actorInfo.actorName,
    publishedByEmail: actorInfo.actorEmail,
    rolledBackFrom: requested
  };
  state.draft = {
    version: (state.draft && Number(state.draft.version) || 0) + 1,
    content: clone(content),
    updatedAt: iso,
    ...actorInfo
  };
  pushHistory(state, {
    id: `CMS-H-${randomBytes(5).toString("hex").toUpperCase()}`,
    action: "rolled_back",
    actionLabel: "CMS content rolled back",
    version: nextVersion,
    publishedVersion: nextVersion,
    targetVersion: requested,
    at: iso,
    note: normalizeText(source.note, 300),
    snapshot: clone(content),
    ...actorInfo
  });
  return { ok: true, status: 200, rolledBackTo: requested, ...getCmsDraftView(db) };
}

function listCmsHistory(db, options = {}) {
  const state = ensureCmsState(db);
  const limit = Math.max(1, Math.min(MAX_HISTORY_ENTRIES, Number(options.limit) || 50));
  return {
    ok: true,
    count: Math.min(state.history.length, limit),
    totalCount: state.history.length,
    entries: state.history.slice(0, limit).map((entry) => clone(entry))
  };
}

function publicCmsView(db) {
  const state = ensureCmsState(db);
  const published = publishedSummary(state);
  return {
    ok: true,
    published: Boolean(state.published),
    version: published.version,
    publishedAt: published.publishedAt,
    currency: "INR",
    content: published.content
  };
}

module.exports = {
  MAX_ANNOUNCEMENTS,
  MAX_DEPARTMENTS,
  MAX_FEATURED_BLOCKS,
  MAX_FOOTER_COLUMNS,
  MAX_FOOTER_LINKS,
  MAX_HERO_BANNERS,
  MAX_HISTORY_ENTRIES,
  SUPPORTED_LANGUAGES,
  defaultCmsContent,
  ensureCmsState,
  getCmsDraftView,
  listCmsHistory,
  normalizeCmsContent,
  publicCmsView,
  publishCmsDraft,
  rollbackCms,
  saveCmsDraft,
  sanitizeHref
};
