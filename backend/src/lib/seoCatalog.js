/* ==========================================================================
   ElectroMart - SEO catalogue (Phase 75, hardened in Phase 117)
   --------------------------------------------------------------------------
   Single source of truth for the public sitemap, robots.txt, llms.txt,
   product structured data (Product + BreadcrumbList JSON-LD) and social share
   payloads. Both the live backend endpoints (`GET /sitemap.xml`,
   `GET /robots.txt`, `GET /llms.txt`, `GET /seo/product/:id.json`) and the
   static fallback files committed at the repo root are generated from these
   builders, so search engines and social previews always see the same
   crawl/social contract.

   Nothing here touches persisted data: callers pass the already-loaded
   product catalogue in. All prices are Indian Rupees (INR / ₹).
   ========================================================================== */
"use strict";

const SITE_NAME = "ElectroMart";
const DEFAULT_SITE_BASE_URL = "https://electromart.in";
const DEFAULT_LASTMOD = "2026-12-21";
const PRODUCT_PATH = "product-detail.html";
const RUPEE_SYMBOL = "\u20B9";
const CURRENCY_CODE = "INR";
const DEFAULT_OG_IMAGE = "https://images.unsplash.com/photo-1607082348824-0a96f2a4b9da?auto=format&fit=crop&w=1200&h=630&q=80";

const SUPPORTED_LANGUAGES = Object.freeze([
  "en", "hi", "ta", "te", "kn", "ml", "bn", "mr", "ur", "pa", "gu"
]);

const SHARE_MESSAGE_TEMPLATES = Object.freeze({
  en: "Buy {title} at {price} on ElectroMart",
  hi: "ElectroMart पर {title} को {price} में खरीदें",
  ta: "ElectroMart இல் {title} ஐ {price} க்கு வாங்குங்கள்",
  te: "ElectroMart లో {title} ను {price} కి కొనండి",
  kn: "ElectroMart ನಲ್ಲಿ {title} ಅನ್ನು {price} ಗೆ ಖರೀದಿಸಿ",
  ml: "ElectroMart-ൽ {title} {price}-ന് വാങ്ങുക",
  bn: "ElectroMart-এ {title} {price} মূল্যে কিনুন",
  mr: "ElectroMart वर {title} {price} मध्ये खरेदी करा",
  ur: "ElectroMart پر {title} کو {price} میں خریدیں",
  pa: "ElectroMart 'ਤੇ {title} ਨੂੰ {price} ਵਿੱਚ ਖਰੀਦੋ",
  gu: "ElectroMart પર {title} ને {price} માં ખરીદો"
});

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

/* Pages that carry `<meta name="robots" content="noindex, nofollow">` (or are
   non-page fragments) and must never be treated as indexable storefront URLs.
   Public commerce/help pages stay indexable; dynamic non-indexable product
   rows are handled separately by `isIndexableProduct`. */
const NON_INDEXABLE_PAGE_PATHS = Object.freeze(new Set([
  "/header.html",
  "/header",
  "/seller",
  "/cart.html",
  "/checkout.html",
  "/account.html",
  "/orders.html",
  "/wishlist.html",
  "/registry.html",
  "/invoice.html",
  "/product.html",
  "/compare.html",
  "/review.html",
  "/thank-you.html",
  "/tracking.html",
  "/language-settings.html",
  "/auth.html",
  "/login.html",
  "/register.html",
  "/forgot-password.html"
]));

const NON_INDEXABLE_PAGE_PREFIXES = Object.freeze([
  "/admin",
  "/qa-",
  "/seller/",
  "/api/",
  "/backend/",
  "/seo/",
  "/scripts/",
  "/scratch/",
  "/legacy-archive/",
  "/release-evidence/",
  "/tools/",
  "/imports/"
]);

/* Explicit Allow rules that must win over broader Disallow prefixes
   (robots.txt uses longest-match precedence). `/seller-onboarding.html` is the
   public seller KYC portal even though the legacy `/seller` app is private. */
const ROBOTS_ALLOW = [
  "/",
  "/seller-onboarding.html",
  "/llms.txt"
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
  "/header.html",
  "/wishlist.html",
  "/registry.html",
  "/language-settings.html",
  "/api/",
  "/seo/",
  "/backend/",
  "/qa-",
  "/qa-reports/",
  "/qa-baselines/",
  "/release-evidence/",
  "/scratch/",
  "/legacy-archive/",
  "/tools/",
  "/scripts/",
  "/imports/"
];

function normalizeSiteBaseUrl(value) {
  const raw = String(value || "").trim() || DEFAULT_SITE_BASE_URL;
  return raw.replace(/\/+$/, "");
}

function normalizeLanguage(value) {
  const raw = String(value || "").trim().toLowerCase().split(/[-_]/)[0];
  return SUPPORTED_LANGUAGES.includes(raw) ? raw : "en";
}

function normalizePagePath(value) {
  let raw = String(value == null ? "/" : value).trim();
  if (!raw) raw = "/";
  raw = raw.split("#")[0].split("?")[0];
  try {
    raw = decodeURIComponent(raw);
  } catch (error) {
    return "";
  }
  const unified = raw.replace(/\\/g, "/");
  const lower = unified.toLowerCase();
  return lower.startsWith("/") ? lower : `/${lower}`;
}

/**
 * Indexability policy for storefront HTML documents. Cart, checkout, account,
 * orders and other private/transactional surfaces are intentionally noindex;
 * public catalogue, category and help pages remain indexable.
 */
function isIndexablePage(pathname) {
  const normalized = normalizePagePath(pathname);
  if (!normalized) return false;
  if (normalized === "/" || normalized === "/index.html") return true;
  if (NON_INDEXABLE_PAGE_PATHS.has(normalized)) return false;
  if (NON_INDEXABLE_PAGE_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return false;
  }
  return true;
}

/**
 * Produce a language-aware web app manifest without mutating the committed
 * static manifest. Urdu (`ur`) switches the manifest direction to RTL.
 */
function buildLocalizedManifest(manifest, options = {}) {
  const base = manifest && typeof manifest === "object" ? manifest : {};
  const rawLanguage = options && typeof options === "object" ? options.language : options;
  const language = normalizeLanguage(rawLanguage);
  return {
    ...base,
    lang: `${language}-IN`,
    dir: language === "ur" ? "rtl" : "ltr"
  };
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

function normalizeText(value, fallback = "", maxLength = 500) {
  const raw = value == null ? "" : String(value);
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const chosen = cleaned || String(fallback || "").replace(/\s+/g, " ").trim();
  return chosen.length > maxLength ? chosen.slice(0, maxLength - 1).trimEnd() + "…" : chosen;
}

function normalizePrice(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  return Math.round(numeric * 100) / 100;
}

function formatINR(value) {
  const amount = normalizePrice(value);
  const wholeAmount = Math.abs(amount - Math.round(amount)) < 1e-9;
  const fixed = wholeAmount ? amount.toFixed(0) : amount.toFixed(2);
  const parts = fixed.split(".");
  const whole = parts[0];
  const lastThree = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const grouped = rest
    ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",") + "," + lastThree
    : lastThree;
  return `${RUPEE_SYMBOL}${grouped}${parts[1] ? `.${parts[1]}` : ""}`;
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

function buildCanonicalUrl(pathname, options = {}) {
  const base = normalizeSiteBaseUrl(options.baseUrl);
  const raw = String(pathname == null ? "/" : pathname).trim() || "/";
  if (/^https?:\/\//i.test(raw)) {
    return raw.replace(/#.*$/, "");
  }
  const normalized = raw.startsWith("/") ? raw : `/${raw}`;
  if (normalized === "/") return `${base}/`;
  return `${base}${normalized}`;
}

function normalizeShareUrl(value, baseUrl) {
  const base = normalizeSiteBaseUrl(baseUrl);
  const raw = String(value == null ? "" : value).replace(/[\u0000-\u001F\u007F]/g, "").trim();
  if (!raw) return `${base}/`;
  if (raw.startsWith("/")) {
    return raw.startsWith("//") ? `${base}/` : `${base}${raw}`;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return `${base}/`;
    }
    return parsed.toString().replace(/#.*$/, "");
  } catch (error) {
    return `${base}/`;
  }
}

function seoAbsoluteUrl(value, baseUrl) {
  const base = normalizeSiteBaseUrl(baseUrl);
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("//")) return `https:${raw}`;
  return `${base}/${raw.replace(/^\.?\//, "")}`;
}

function buildBreadcrumbJsonLd(items, options = {}) {
  const base = normalizeSiteBaseUrl(options.baseUrl);
  const list = Array.isArray(items) && items.length
    ? items
    : [
        { name: "Home", item: `${base}/` }
      ];
  const itemListElement = list.map((entry, index) => ({
    "@type": "ListItem",
    position: index + 1,
    name: normalizeText(entry && entry.name, `Page ${index + 1}`, 120),
    item: normalizeShareUrl(entry && entry.item, base)
  }));
  const payload = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement
  };
  if (options.id) payload["@id"] = normalizeShareUrl(options.id, base);
  return payload;
}

function resolveProductImages(product, canonical, baseUrl) {
  const images = [];
  const pushImage = (value) => {
    if (!value) return;
    const resolved = seoAbsoluteUrl(value, baseUrl);
    if (resolved && !images.includes(resolved)) images.push(resolved);
  };
  if (product) {
    pushImage(product.image);
    if (Array.isArray(product.gallery)) product.gallery.forEach(pushImage);
    if (Array.isArray(product.images)) product.images.forEach(pushImage);
  }
  if (!images.length) images.push(DEFAULT_OG_IMAGE);
  if (!images.includes(canonical) && images.length > 8) images.length = 8;
  return images;
}

function buildProductJsonLd(product, options = {}) {
  const base = normalizeSiteBaseUrl(options.baseUrl);
  const id = product && product.id != null ? String(product.id).trim() : "";
  const canonical = id ? buildProductUrl(product, base) : `${base}/${PRODUCT_PATH}`;
  const name = normalizeText(options.title || (product && (product.name || product.title)), "ElectroMart Product", 140);
  const description = normalizeText(
    options.description || (product && product.description),
    `Buy ${name} online at ElectroMart with genuine warranty, transparent INR pricing and fast delivery across India.`,
    500
  );
  const price = normalizePrice(product && product.price);
  const stock = Number(product && product.stock);
  const inStock = !Number.isFinite(stock) || stock > 0;
  const images = resolveProductImages(product, canonical, base);
  const productLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${canonical}#product`,
    name,
    image: images,
    description,
    sku: normalizeText(product && (product.sku || product.id), id || name, 80),
    category: normalizeText(product && product.category, "Electronics", 80),
    brand: {
      "@type": "Brand",
      name: normalizeText(product && product.brand, "ElectroMart", 80)
    },
    offers: {
      "@type": "Offer",
      url: canonical,
      priceCurrency: CURRENCY_CODE,
      price,
      availability: inStock ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      itemCondition: product && product.isRenewed ? "https://schema.org/UsedCondition" : "https://schema.org/NewCondition",
      seller: { "@type": "Organization", name: SITE_NAME }
    }
  };
  const rating = Number(product && product.rating);
  const reviewCount = Number(product && product.reviewCount);
  if (Number.isFinite(rating) && rating > 0 && Number.isFinite(reviewCount) && reviewCount > 0) {
    productLd.aggregateRating = {
      "@type": "AggregateRating",
      ratingValue: Number(rating.toFixed(1)),
      reviewCount,
      bestRating: 5,
      worstRating: 1
    };
  }
  return productLd;
}

function buildSharePayload(input = {}) {
  const product = input && typeof input === "object" && input.product ? input.product : null;
  const base = normalizeSiteBaseUrl(input.baseUrl);
  const language = normalizeLanguage(input.language);
  const title = normalizeText(
    input.title || (product && (product.name || product.title)),
    SITE_NAME,
    140
  );
  const price = normalizePrice(
    input.price !== undefined && input.price !== null ? input.price : (product && product.price)
  );
  const priceFormatted = formatINR(price);
  const rawUrl = input.url || (product && product.id != null ? buildProductUrl(product, base) : `${base}/`);
  const url = normalizeShareUrl(rawUrl, base);
  const template = SHARE_MESSAGE_TEMPLATES[language] || SHARE_MESSAGE_TEMPLATES.en;
  const text = template
    .replace(/\{title\}/g, () => title)
    .replace(/\{price\}/g, () => priceFormatted);
  const encodedText = encodeURIComponent(text);
  const encodedUrl = encodeURIComponent(url);
  const encodedTitle = encodeURIComponent(title);
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;
  const social = {
    whatsapp: whatsappUrl,
    twitter: `https://twitter.com/intent/tweet?text=${encodedText}&url=${encodedUrl}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`,
    telegram: `https://t.me/share/url?url=${encodedUrl}&text=${encodedText}`,
    linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`,
    email: `mailto:?subject=${encodedTitle}&body=${encodeURIComponent(`${text}\n${url}`)}`
  };
  return {
    language,
    title,
    text,
    url,
    price,
    priceFormatted,
    currency: CURRENCY_CODE,
    whatsappUrl,
    social,
    copyText: `${text} ${url}`
  };
}

function buildProductSeoPayload(product, options = {}) {
  const base = normalizeSiteBaseUrl(options.baseUrl);
  const id = product && product.id != null ? String(product.id).trim() : "";
  const canonical = id ? buildProductUrl(product, base) : `${base}/${PRODUCT_PATH}`;
  const name = normalizeText(options.title || (product && (product.name || product.title)), "ElectroMart Product", 140);
  const description = normalizeText(
    options.description || (product && product.description),
    `Buy ${name} online at ElectroMart with genuine warranty, transparent INR pricing and fast delivery across India.`,
    500
  );
  const images = resolveProductImages(product, canonical, base);
  const price = normalizePrice(product && product.price);
  const priceFormatted = formatINR(price);
  const productLd = buildProductJsonLd(product, { baseUrl: base, title: name, description });
  const breadcrumbLd = buildBreadcrumbJsonLd([
    { name: "Home", item: `${base}/` },
    { name: "Products", item: `${base}/products.html` },
    { name, item: canonical }
  ], { baseUrl: base, id: `${canonical}#breadcrumb` });
  const language = normalizeLanguage(options.language);
  const share = buildSharePayload({
    title: name,
    price,
    url: canonical,
    language,
    baseUrl: base
  });
  const indexable = isIndexableProduct(product);
  const title = `${name} - ${SITE_NAME}`;
  return {
    siteName: SITE_NAME,
    language,
    title,
    name,
    canonical,
    description,
    images,
    price,
    priceFormatted,
    currency: CURRENCY_CODE,
    productLd,
    breadcrumbLd,
    jsonLd: {
      product: productLd,
      breadcrumb: breadcrumbLd
    },
    meta: {
      description,
      robots: indexable ? "index, follow, max-image-preview:large" : "noindex, nofollow",
      canonical,
      openGraph: {
        "og:type": "product",
        "og:site_name": SITE_NAME,
        "og:locale": "en_IN",
        "og:title": title,
        "og:description": description,
        "og:url": canonical,
        "og:image": images[0],
        "og:image:width": "1200",
        "og:image:height": "630",
        "og:image:alt": name
      },
      twitter: {
        "twitter:card": "summary_large_image",
        "twitter:site": "@electromart",
        "twitter:title": title,
        "twitter:description": description,
        "twitter:url": canonical,
        "twitter:image": images[0]
      }
    },
    share
  };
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
    "# Product structured data and LLM guide: /llms.txt",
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

function buildLlmsTxt(options = {}) {
  const base = normalizeSiteBaseUrl(options.baseUrl);
  const keyPaths = [
    ["Home", "/"],
    ["All Products", "/products.html"],
    ["Laptops", "/laptops.html"],
    ["Computers / Desktops", "/computers.html"],
    ["Printers", "/printers.html"],
    ["PC Builder", "/pc-builder.html"],
    ["Today's Deals", "/todays-deals.html"],
    ["Best Sellers", "/best-sellers.html"],
    ["Brands", "/brands.html"],
    ["Seller Onboarding", "/seller-onboarding.html"]
  ];
  const supportPaths = [
    ["FAQ", "/faq.html"],
    ["Help", "/help.html"],
    ["Shipping Policy", "/shipping-policy.html"],
    ["Refund Policy", "/refund-policy.html"],
    ["Returns", "/returns.html"],
    ["Warranty", "/warranty.html"],
    ["Terms & Conditions", "/terms-and-conditions.html"],
    ["Privacy Policy", "/privacy.html"],
    ["Accessibility Statement", "/accessibility-statement.html"],
    ["E-Waste & Recycling", "/ewaste.html"]
  ];
  const lines = [
    "# ElectroMart",
    "",
    `> ElectroMart (${base}) is an India-focused electronics e-commerce store offering laptops, desktops, printers, PC components (CPU, GPU, RAM, motherboard, power supply, cabinet), peripherals, audio, smart home devices and more with fast delivery across India, GST invoicing and B2B bulk sourcing.`,
    "",
    "## Canonical & Discovery",
    `- Home: ${base}/`,
    `- Sitemap: ${base}/sitemap.xml`,
    `- Robots: ${base}/robots.txt`,
    `- LLM guide: ${base}/llms.txt`,
    `- Product detail pattern: ${base}/${PRODUCT_PATH}?id={productId}`,
    "- Canonical host: https://electromart.in (never local or deploy preview hosts).",
    "",
    "## Pricing & Structured Data",
    `- Currency: Indian Rupees (${CURRENCY_CODE} / ${RUPEE_SYMBOL}) with Indian digit grouping (example: ${formatINR(74990)}).`,
    "- Product pages expose schema.org Product + Offer JSON-LD with priceCurrency INR, availability, brand and verified aggregateRating when reviews exist.",
    "- Storefront pages expose BreadcrumbList, Organization and WebSite (SearchAction) JSON-LD with canonical URLs and OpenGraph/Twitter tags.",
    "- Public product metadata JSON: /seo/product/{productId}.json (canonical, meta tags, Product/Breadcrumb JSON-LD and INR share payload).",
    "",
    "## Languages",
    `- Supported customer languages: ${SUPPORTED_LANGUAGES.join(", ")}.`,
    "- Social share text falls back safely to English when a language value is missing or unsupported.",
    "",
    "## Key Storefront Pages",
    ...keyPaths.map(([name, path]) => `- [${name}](${base}${path})`),
    "",
    "## Support & Policies",
    ...supportPaths.map(([name, path]) => `- [${name}](${base}${path})`),
    "",
    "## Sharing",
    "- WhatsApp, X/Twitter, Facebook, Telegram, LinkedIn and email share payloads use the canonical URL and INR price, generated by the ElectroMart social share helper.",
    ""
  ];
  return lines.join("\n");
}

module.exports = {
  CORE_PAGES,
  CURRENCY_CODE,
  DEFAULT_LASTMOD,
  DEFAULT_OG_IMAGE,
  DEFAULT_SITE_BASE_URL,
  PRODUCT_PATH,
  ROBOTS_ALLOW,
  ROBOTS_DISALLOW,
  RUPEE_SYMBOL,
  SHARE_MESSAGE_TEMPLATES,
  SITE_NAME,
  SUPPORTED_LANGUAGES,
  buildBreadcrumbJsonLd,
  buildCanonicalUrl,
  buildLlmsTxt,
  buildLocalizedManifest,
  buildProductJsonLd,
  buildProductSeoPayload,
  buildProductUrl,
  buildRobotsTxt,
  buildSharePayload,
  buildSitemapEntries,
  buildSitemapXml,
  escapeXml,
  formatINR,
  isIndexablePage,
  isIndexableProduct,
  normalizeLanguage,
  normalizePrice,
  normalizeShareUrl,
  normalizeSiteBaseUrl,
  normalizeText,
  seoAbsoluteUrl,
  toIsoDate
};
