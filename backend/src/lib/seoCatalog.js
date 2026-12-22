/* ==========================================================================
   ElectroMart — SEO catalogue (Phase 75)
   --------------------------------------------------------------------------
   Single source of truth for the public sitemap and robots.txt. Both the live
   backend endpoints (`GET /sitemap.xml`, `GET /robots.txt`) and the static
   fallback files committed at the repo root are generated from these builders,
   so search engines always see the same crawl contract.

   Nothing here touches persisted data: callers pass the already-loaded
   product catalogue in.
   ========================================================================== */
"use strict";

const SITE_NAME = "ElectroMart";
const DEFAULT_SITE_BASE_URL = "https://electromart.in";
const DEFAULT_LASTMOD = "2026-12-21";
const PRODUCT_PATH = "product-detail.html";

const NON_INDEXABLE_STATUSES = new Set([
  "draft",
  "inactive",
  "deleted",
  "archived",
  "trash"
]);

/* The core storefront, category/department and legal surfaces. `path` is
   relative to the site root (an empty path means the home page). */
const CORE_PAGES = [
  { path: "/", changefreq: "daily", priority: "1.0" },
  { path: "/index.html", changefreq: "daily", priority: "1.0" },
  { path: "/products.html", changefreq: "daily", priority: "0.9" },
  { path: "/todays-deals.html", changefreq: "daily", priority: "0.9" },
  { path: "/deals.html", changefreq: "daily", priority: "0.9" },
  { path: "/best-sellers.html", changefreq: "daily", priority: "0.8" },
  { path: "/seller-onboarding.html", changefreq: "weekly", priority: "0.8" },
  { path: "/product-detail.html", changefreq: "weekly", priority: "0.6" },

  // Category + department hubs
  { path: "/laptop.html", changefreq: "weekly", priority: "0.8" },
  { path: "/laptops.html", changefreq: "weekly", priority: "0.8" },
  { path: "/desktops.html", changefreq: "weekly", priority: "0.8" },
  { path: "/computers.html", changefreq: "weekly", priority: "0.8" },
  { path: "/printer.html", changefreq: "weekly", priority: "0.8" },
  { path: "/printers.html", changefreq: "weekly", priority: "0.8" },
  { path: "/pc-builder.html", changefreq: "weekly", priority: "0.8" },
  { path: "/gaming.html", changefreq: "weekly", priority: "0.8" },
  { path: "/smarthome.html", changefreq: "weekly", priority: "0.7" },
  { path: "/cabinet.html", changefreq: "weekly", priority: "0.7" },
  { path: "/cabinet-fan.html", changefreq: "weekly", priority: "0.7" },
  { path: "/cpu-processor.html", changefreq: "weekly", priority: "0.7" },
  { path: "/cpu-fan.html", changefreq: "weekly", priority: "0.7" },
  { path: "/desktop-ram-memory.html", changefreq: "weekly", priority: "0.7" },
  { path: "/graphics-card-gpu.html", changefreq: "weekly", priority: "0.7" },
  { path: "/motherboard.html", changefreq: "weekly", priority: "0.7" },
  { path: "/power-supply-smps.html", changefreq: "weekly", priority: "0.7" },
  { path: "/ups-ups-batteries.html", changefreq: "weekly", priority: "0.7" },
  { path: "/barebone-desktop.html", changefreq: "weekly", priority: "0.7" },
  { path: "/branded-desktop.html", changefreq: "weekly", priority: "0.7" },
  { path: "/brands.html", changefreq: "weekly", priority: "0.7" },
  { path: "/catalogs.html", changefreq: "weekly", priority: "0.7" },
  { path: "/mega-store.html", changefreq: "weekly", priority: "0.7" },
  { path: "/renewed.html", changefreq: "weekly", priority: "0.8" },
  { path: "/exchange.html", changefreq: "weekly", priority: "0.8" },
  { path: "/buy-again.html", changefreq: "weekly", priority: "0.7" },
  { path: "/launchpad.html", changefreq: "weekly", priority: "0.8" },
  { path: "/showroom.html", changefreq: "weekly", priority: "0.8" },
  { path: "/workspace-builder.html", changefreq: "weekly", priority: "0.8" },
  { path: "/customer-media.html", changefreq: "weekly", priority: "0.7" },
  { path: "/live-shopping.html", changefreq: "weekly", priority: "0.7" },
  { path: "/creator-studio.html", changefreq: "weekly", priority: "0.6" },
  { path: "/global.html", changefreq: "weekly", priority: "0.7" },
  { path: "/edu-store.html", changefreq: "weekly", priority: "0.7" },
  { path: "/prime.html", changefreq: "weekly", priority: "0.7" },
  { path: "/electromart-pay.html", changefreq: "weekly", priority: "0.7" },
  { path: "/gift-cards.html", changefreq: "weekly", priority: "0.7" },
  { path: "/coupons.html", changefreq: "weekly", priority: "0.7" },
  { path: "/emi.html", changefreq: "weekly", priority: "0.7" },
  { path: "/loyalty.html", changefreq: "weekly", priority: "0.7" },
  { path: "/subscriptions.html", changefreq: "weekly", priority: "0.7" },
  { path: "/trade-in.html", changefreq: "weekly", priority: "0.7" },
  { path: "/business.html", changefreq: "weekly", priority: "0.7" },
  { path: "/corporate-gifting.html", changefreq: "weekly", priority: "0.7" },

  // Help, policies and trust pages
  { path: "/help.html", changefreq: "monthly", priority: "0.6" },
  { path: "/contact-us.html", changefreq: "monthly", priority: "0.6" },
  { path: "/faq.html", changefreq: "monthly", priority: "0.6" },
  { path: "/returns.html", changefreq: "monthly", priority: "0.5" },
  { path: "/warranty.html", changefreq: "monthly", priority: "0.6" },
  { path: "/privacy.html", changefreq: "monthly", priority: "0.5" },
  { path: "/terms.html", changefreq: "monthly", priority: "0.5" },
  { path: "/terms-and-conditions.html", changefreq: "monthly", priority: "0.5" },
  { path: "/refund-policy.html", changefreq: "monthly", priority: "0.5" },
  { path: "/shipping-policy.html", changefreq: "monthly", priority: "0.5" },
  { path: "/accessibility-statement.html", changefreq: "monthly", priority: "0.4" },
  { path: "/ewaste.html", changefreq: "monthly", priority: "0.4" }
];

/* Explicit Allow rules that must win over broader Disallow prefixes
   (robots.txt uses longest-match precedence). `/seller-onboarding.html` is the
   public seller KYC portal even though the legacy `/seller` app is private. */
const ROBOTS_ALLOW = [
  "/",
  "/seller-onboarding.html"
];

const ROBOTS_DISALLOW = [
  "/admin",
  "/admin.html",
  "/seller",
  "/checkout",
  "/account",
  "/cart",
  "/auth.html",
  "/login.html",
  "/register.html",
  "/forgot-password.html",
  "/orders.html",
  "/tracking.html",
  "/thank-you.html",
  "/invoice.html",
  "/wishlist.html",
  "/registry.html",
  "/language-settings.html",
  "/api/",
  "/backend/",
  "/qa-",
  "/qa-reports/",
  "/qa-baselines/",
  "/release-evidence/",
  "/tools/",
  "/scripts/",
  "/imports/"
];

function normalizeSiteBaseUrl(value) {
  const raw = String(value || "").trim() || DEFAULT_SITE_BASE_URL;
  return raw.replace(/\/+$/, "");
}

function toIsoDate(value, fallback = DEFAULT_LASTMOD) {
  if (value) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  return fallback;
}

function escapeXml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function productStatus(product) {
  return String((product && product.status) || "active").trim().toLowerCase();
}

/**
 * A product belongs in the sitemap only when it is public. Products without an
 * explicit status default to `active` (that is how the storefront treats the
 * legacy rows), while draft / inactive / deleted / archived rows are excluded.
 */
function isIndexableProduct(product) {
  if (!product || typeof product !== "object") return false;
  const id = product.id;
  if (id == null || String(id).trim() === "") return false;
  return !NON_INDEXABLE_STATUSES.has(productStatus(product));
}

function buildProductUrl(product, baseUrl) {
  const base = normalizeSiteBaseUrl(baseUrl);
  return `${base}/${PRODUCT_PATH}?id=${encodeURIComponent(String(product.id))}`;
}

function buildSitemapEntries(products, options = {}) {
  const base = normalizeSiteBaseUrl(options.baseUrl);
  const defaultLastmod = toIsoDate(options.lastmod, DEFAULT_LASTMOD);
  const entries = CORE_PAGES.map((page) => ({
    loc: `${base}${page.path}`,
    lastmod: page.lastmod ? toIsoDate(page.lastmod, defaultLastmod) : defaultLastmod,
    changefreq: page.changefreq,
    priority: page.priority
  }));

  const catalogue = Array.isArray(products) ? products : [];
  for (const product of catalogue) {
    if (!isIndexableProduct(product)) continue;
    entries.push({
      loc: buildProductUrl(product, base),
      lastmod: toIsoDate(product.updatedAt || product.createdAt, defaultLastmod),
      changefreq: "weekly",
      priority: "0.7"
    });
  }

  return entries;
}

function buildSitemapXml(products, options = {}) {
  const entries = options.entries || buildSitemapEntries(products, options);
  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
  ];
  for (const entry of entries) {
    lines.push("  <url>");
    lines.push(`    <loc>${escapeXml(entry.loc)}</loc>`);
    lines.push(`    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`);
    lines.push(`    <changefreq>${escapeXml(entry.changefreq)}</changefreq>`);
    lines.push(`    <priority>${escapeXml(entry.priority)}</priority>`);
    lines.push("  </url>");
  }
  lines.push("</urlset>");
  lines.push("");
  return lines.join("\n");
}

function buildRobotsTxt(options = {}) {
  const base = normalizeSiteBaseUrl(options.baseUrl);
  const lines = [
    "# ElectroMart robots.txt",
    "# Public storefront and product pages are crawlable; account and admin surfaces are not.",
    "",
    "User-agent: *",
    ...ROBOTS_ALLOW.map((path) => `Allow: ${path}`),
    ...ROBOTS_DISALLOW.map((path) => `Disallow: ${path}`),
    "",
    `Sitemap: ${base}/sitemap.xml`,
    ""
  ];
  return lines.join("\n");
}

module.exports = {
  CORE_PAGES,
  DEFAULT_LASTMOD,
  DEFAULT_SITE_BASE_URL,
  PRODUCT_PATH,
  ROBOTS_ALLOW,
  ROBOTS_DISALLOW,
  SITE_NAME,
  buildProductUrl,
  buildRobotsTxt,
  buildSitemapEntries,
  buildSitemapXml,
  escapeXml,
  isIndexableProduct,
  normalizeSiteBaseUrl,
  toIsoDate
};
