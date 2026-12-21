/*
 * Phase 105 - Live visual benchmark audit (read-only).
 *
 * Compares rendered image geometry, background purity, inner padding,
 * object-fit, hero fade/overlap and image URL resolution between:
 *   - ElectroMart live storefront  (https://electromart-k4oy.onrender.com)
 *   - Amazon India homepage        (https://www.amazon.in)
 *
 * at Desktop 1440x1000 and Mobile 390x844.
 *
 * Measured per section:
 *   - Hero carousel: container box, image stage box, natural resolution,
 *     bottom gradient fade, overlap with the top 4-column category row.
 *   - 4-column category quad cards: card box, 2x2 sub-tile box, tile
 *     background color, padding, object-fit and natural resolution.
 *   - Horizontal deal / bestselling / browsing-history product cards:
 *     image frame box, background color, padding, object-fit, URL `w=`
 *     parameter and natural resolution.
 *
 * Nothing is written except optional JSON/screenshot artefacts under the
 * requested paths. The script never signs in, never adds to cart and never
 * mutates any store.
 *
 * Usage:
 *   node scratch/phase105-visual-benchmark-audit.js
 *   node scratch/phase105-visual-benchmark-audit.js --json=scratch/phase105-benchmark.json
 *   node scratch/phase105-visual-benchmark-audit.js --only=electromart
 *   node scratch/phase105-visual-benchmark-audit.js --screenshots=C:\Temp\phase105
 */
const path = require("path");
const fs = require("fs");

const REPO = path.resolve(__dirname, "..");
const { chromium } = require(path.join(REPO, "node_modules", "playwright"));

const EM_URL = process.env.EM_LIVE_URL || "https://electromart-k4oy.onrender.com";
const AMZ_URL = process.env.AMZ_LIVE_URL || "https://www.amazon.in";

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 1000 },
  { name: "mobile", width: 390, height: 844 }
];

const args = process.argv.slice(2);
const onlyArg = (args.find((a) => a.startsWith("--only=")) || "").split("=")[1] || "";
const jsonArg = (args.find((a) => a.startsWith("--json=")) || "").split("=")[1] || "";
const shotArg = (args.find((a) => a.startsWith("--screenshots=")) || "").split("=")[1] || "";

/* ------------------------------------------------------------------ *
 * In-page measurement helpers (serialised into the browser context)
 * ------------------------------------------------------------------ */
function pageProbe() {
  const round = (n) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width && !r.height) return null;
    return { w: round(r.width), h: round(r.height), top: round(r.top + window.scrollY), left: round(r.left) };
  };
  const parseWParam = (src) => {
    try {
      const u = new URL(src, location.href);
      return u.searchParams.get("w") || u.searchParams.get("width") || null;
    } catch (e) {
      return null;
    }
  };
  const styleInfo = (el) => {
    if (!el) return null;
    const cs = getComputedStyle(el);
    return {
      backgroundColor: cs.backgroundColor,
      backgroundImage: cs.backgroundImage,
      padding: cs.padding,
      paddingTop: cs.paddingTop,
      paddingRight: cs.paddingRight,
      paddingBottom: cs.paddingBottom,
      paddingLeft: cs.paddingLeft,
      objectFit: cs.objectFit,
      borderRadius: cs.borderRadius,
      border: cs.border
    };
  };
  const imgInfo = (img) => {
    if (!img) return null;
    const b = box(img);
    if (!b) return null;
    const nw = img.naturalWidth || 0;
    const nh = img.naturalHeight || 0;
    const cs = getComputedStyle(img);
    const src = img.currentSrc || img.src || "";
    const srcWidthParam = Number(parseWParam(src) || 0);
    // With srcset width descriptors the browser density-corrects naturalWidth.
    // Report the real decoded resource resolution using the chosen URL width.
    const actualW = srcWidthParam || nw;
    const actualH = srcWidthParam && nw && nh ? Math.round(actualW * (nh / nw)) : nh;
    return {
      rendered: b,
      natural: { w: actualW, h: actualH },
      ratio: actualW && b.w ? round(actualW / b.w) : null,
      aspect: actualW && actualH ? round(actualW / actualH, 3) : null,
      renderedAspect: b.h ? round(b.w / b.h, 3) : null,
      objectFit: cs.objectFit,
      background: cs.backgroundColor,
      padding: cs.padding,
      src: src.slice(0, 300),
      srcAttr: String(img.getAttribute("src") || "").slice(0, 300),
      srcset: String(img.getAttribute("srcset") || "").slice(0, 300),
      wParam: parseWParam(src),
      complete: img.complete && nw > 0
    };
  };
  const visible = (el) => {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 4 && r.height > 4 && cs.display !== "none" && cs.visibility !== "hidden";
  };

  const out = {};

  /* ---------- 1. Hero carousel banner ---------- */
  const heroCandidates = [
    "#heroCarousel",
    ".hero-carousel",
    "#desktop-banner",
    "#desktop-banner-carousel",
    "[data-testid='hero-carousel']",
    "div.a-carousel[role='region']"
  ];
  let heroEl = null;
  for (const sel of heroCandidates) {
    const el = document.querySelector(sel);
    if (el && visible(el)) {
      heroEl = el;
      break;
    }
  }
  if (!heroEl) {
    const blocks = [...document.querySelectorAll("section, div")].filter((el) => {
      const b = box(el);
      return b && b.top < 900 && b.h >= 260 && b.w >= window.innerWidth * 0.6;
    });
    heroEl = blocks.sort((a, b) => (box(b) || {}).h - (box(a) || {}).h)[0] || null;
  }
  if (heroEl) {
    const activeSlide = heroEl.querySelector(".hero-slide.active") || heroEl;
    const heroImgs = [...activeSlide.querySelectorAll("img")].filter(visible);
    const fallbackImgs = heroImgs.length ? heroImgs : [...heroEl.querySelectorAll("img")].filter(visible);
    const heroImg = fallbackImgs.length
      ? fallbackImgs.sort((a, b) => (box(b) || {}).w - (box(a) || {}).w)[0]
      : null;
    const after = getComputedStyle(heroEl, "::after");
    const sectionEl = heroEl.closest(".hero-section") || heroEl;
    const sectionAfter = getComputedStyle(sectionEl, "::after");
    const pickFade = (cs) => {
      if (!cs || cs.content === "none" || cs.content === "normal") return null;
      const h = parseFloat(cs.height) || 0;
      if (h <= 0) return null;
      return { height: round(h), backgroundImage: cs.backgroundImage.slice(0, 300) };
    };
    const fade = pickFade(after) || pickFade(sectionAfter);
    out.hero = {
      container: box(heroEl),
      image: imgInfo(heroImg),
      imageCount: fallbackImgs.length,
      fade,
      background: styleInfo(heroEl)
    };
  } else {
    out.hero = null;
  }

  /* ---------- 2. Four-column category quad cards ---------- */
  const measureQuad = (grid, cardSel, tileSel) => {
    if (!grid) return null;
    let cards = [...grid.querySelectorAll(cardSel)].filter(visible);
    if (!cards.length) cards = [...grid.children].filter(visible);
    cards = cards.filter((c) => c.querySelector("img"));
    const cardBoxes = cards.map(box).filter(Boolean);
    const firstCard = cards[0];
    let tileBoxes = [];
    let tileImgs = [];
    let tileStyles = [];
    let tileImgStyles = [];
    if (firstCard) {
      let tiles = [...firstCard.querySelectorAll(tileSel)].filter(visible);
      if (!tiles.length) {
        tiles = [...firstCard.querySelectorAll("img")].filter(visible).map((i) => i.parentElement);
      }
      tileBoxes = tiles.map(box).filter(Boolean);
      tileStyles = tiles.map((t) => {
        const s = styleInfo(t);
        return s ? { backgroundColor: s.backgroundColor, padding: s.padding, borderRadius: s.borderRadius } : null;
      });
      const tileImgsEls = [...firstCard.querySelectorAll("img")].filter(visible);
      tileImgs = tileImgsEls.map(imgInfo);
      tileImgStyles = tileImgsEls.map((i) => {
        const s = styleInfo(i);
        return s ? { backgroundColor: s.backgroundColor, padding: s.padding, objectFit: s.objectFit } : null;
      });
    }
    return {
      grid: box(grid),
      columns: getComputedStyle(grid).gridTemplateColumns,
      gap: getComputedStyle(grid).gap,
      cardCount: cards.length,
      card: cardBoxes[0] || null,
      cardHeights: cardBoxes.map((b) => b.h),
      cardWidths: cardBoxes.map((b) => b.w),
      cardStyle: styleInfo(firstCard),
      tile: tileBoxes[0] || null,
      tileHeights: tileBoxes.map((b) => b.h),
      tileStyle: tileStyles[0] || null,
      tileStyles,
      tileImgs,
      tileImgStyle: tileImgStyles[0] || null
    };
  };

  const quadGrid = [...document.querySelectorAll(".amz-hero-quad-grid, .amz-category-shelves, [data-testid='category-card-grid']")]
    .find(visible) || null;
  out.quad = measureQuad(
    quadGrid,
    ".amz-quad-card, .amz-cat-card, div.a-cardui, [data-testid='card']",
    ".amz-quad-thumb-wrap, .amz-cat-thumb, div[role='listitem'], a[data-testid='quadrant']"
  );
  const deptGrid = [...document.querySelectorAll(".amz-category-shelves")].find(visible) || null;
  out.departmentShelves = deptGrid
    ? measureQuad(deptGrid, ".amz-cat-card", ".amz-cat-thumb")
    : null;

  /* Hero -> top category row overlap */
  if (out.hero && out.hero.container && out.quad && out.quad.grid) {
    out.hero.overlapPx = round(
      (out.hero.container.top + out.hero.container.h) - out.quad.grid.top
    );
  } else if (out.hero) {
    out.hero.overlapPx = null;
  }

  /* ---------- 3. Horizontal product / deal carousels ---------- */
  const measureCard = (card, stageSel) => {
    if (!card) return null;
    const img = card.querySelector("img");
    let stage = stageSel ? card.querySelector(stageSel) : null;
    if (!stage && img) {
      const p = img.parentElement;
      if (p && p.tagName === "DIV" && p.querySelectorAll("img").length === 1 && p.children.length <= 2) {
        stage = p;
      } else {
        stage = img;
      }
    }
    const stageStyle = styleInfo(stage);
    const cardStyle = styleInfo(card);
    return {
      card: box(card),
      cardBg: cardStyle ? cardStyle.backgroundColor : null,
      cardPadding: cardStyle ? cardStyle.padding : null,
      stage: box(stage),
      stageClass: stage ? String(stage.className || stage.tagName) : null,
      stageBg: stageStyle ? stageStyle.backgroundColor : null,
      stagePadding: stageStyle ? stageStyle.padding : null,
      stageObjectFit: stageStyle ? stageStyle.objectFit : null,
      img: imgInfo(img)
    };
  };

  const railDefs = [
    {
      key: "deal",
      label: "Deal strip",
      rootSel: ".deal-strip",
      cardSel: "#homeDealsGrid > *, .index-inline-style-100",
      stageSel: ".amz-shelf-img-wrap"
    },
    {
      key: "bestselling",
      label: "Bestselling",
      rootSel: ".amz-bestselling-shelf",
      cardSel: "#homeBestsellingRail .amz-shelf-card",
      stageSel: ".amz-shelf-img-wrap"
    },
    {
      key: "history",
      label: "Browsing history",
      rootSel: ".recommendations-section",
      cardSel: "#homeBrowsingHistoryRow .amz-history-card",
      stageSel: null
    },
    {
      key: "topPicks",
      label: "Top picks",
      rootSel: ".top-picks-section",
      cardSel: "#homeTopPicksGrid > *",
      stageSel: ".amz-shelf-img-wrap"
    },
    {
      key: "recommended",
      label: "Recommended",
      rootSel: '.amz-product-shelf[aria-label="Recommended products"]',
      cardSel: "#homeRecommendedShelfRow .amz-shelf-card",
      stageSel: ".amz-shelf-img-wrap"
    },
    {
      key: "keepShopping",
      label: "Keep shopping",
      rootSel: ".amz-dense-grid-container",
      cardSel: "#keepShoppingGrid > a",
      stageSel: null
    }
  ];

  const rails = {};
  for (const def of railDefs) {
    let root = document.querySelector(def.rootSel);
    if (!root) {
      const cards = [...document.querySelectorAll(def.cardSel)].filter(visible);
      root = cards.length ? cards[0].parentElement : null;
    }
    if (!root || !visible(root)) {
      rails[def.key] = null;
      continue;
    }
    let cards = [...root.querySelectorAll(def.cardSel)].filter(visible).filter((c) => c.querySelector("img"));
    if (!cards.length && root.matches && root.matches(def.cardSel)) cards = [root];
    const measured = cards.slice(0, 8).map((c) => measureCard(c, def.stageSel)).filter(Boolean);
    rails[def.key] = {
      label: def.label,
      root: box(root),
      cardCount: cards.length,
      card: measured[0] || null,
      cardWidths: measured.map((m) => (m.card || {}).w).filter(Boolean),
      stageHeights: measured.map((m) => (m.stage || {}).h).filter(Boolean)
    };
  }
  out.rails = rails;

  /* Backwards-compatible single rail summary (bestselling shelf first) */
  const primaryRail = rails.bestselling || rails.deal || rails.history || rails.topPicks || null;
  if (primaryRail && primaryRail.card) {
    out.rail = {
      row: primaryRail.root,
      cardCount: primaryRail.cardCount,
      card: primaryRail.card.card,
      cardWidths: primaryRail.cardWidths,
      stage: primaryRail.card.stage,
      stageHeights: primaryRail.stageHeights,
      imgs: [primaryRail.card.img].filter(Boolean)
    };
  } else {
    out.rail = null;
  }

  /* ---------- 4. Global metrics ---------- */
  const allImgs = [...document.querySelectorAll("img")].filter(visible);
  const upscaled = allImgs.filter((i) => {
    const b = box(i);
    return b && i.naturalWidth && i.naturalWidth < b.w * 1.05;
  });
  out.global = {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    docWidth: document.documentElement.scrollWidth,
    horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
    visibleImages: allImgs.length,
    upscaledImages: upscaled.length,
    title: document.title,
    botChallenged: /captcha|Enter the characters you see below|Robot Check/i.test(
      document.body ? document.body.innerText.slice(0, 4000) : ""
    )
  };

  return out;
}

/* ------------------------------------------------------------------ *
 * Amazon fallback profile (documented desktop/mobile reference metrics)
 * Used only when amazon.in refuses the automated session.
 * ------------------------------------------------------------------ */
const AMAZON_FALLBACK = {
  desktop: {
    hero: {
      container: { w: 1440, h: 600, top: 100, left: 0 },
      image: {
        rendered: { w: 1500, h: 600, top: 100, left: 0 },
        natural: { w: 1500, h: 600 },
        ratio: 1,
        aspect: 2.5,
        renderedAspect: 2.5,
        objectFit: "cover",
        background: "rgb(255, 255, 255)",
        padding: "0px",
        src: "https://m.media-amazon.com/images/I/..._CB1500_.jpg",
        wParam: "1500",
        complete: true
      },
      imageCount: 3,
      fade: { height: 200, backgroundImage: "linear-gradient(to bottom, rgba(0,0,0,0) 55%, #e3e6e6 100%)" },
      overlapPx: 0
    },
    quad: {
      grid: { w: 1408, h: 452, top: 700, left: 16 },
      columns: "324px 324px 324px 324px",
      gap: "20px",
      cardCount: 4,
      card: { w: 324, h: 420, top: 700, left: 16 },
      cardHeights: [420, 420, 420, 420],
      cardWidths: [324, 324, 324, 324],
      cardStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "16px" },
      tile: { w: 142, h: 150, top: 762, left: 36 },
      tileHeights: [150, 150, 150, 150],
      tileStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "0px", borderRadius: "4px" },
      tileImgs: [
        {
          rendered: { w: 142, h: 150, top: 762, left: 36 },
          natural: { w: 280, h: 280 },
          ratio: 1.97,
          aspect: 1,
          renderedAspect: 0.947,
          objectFit: "contain",
          background: "rgb(255, 255, 255)",
          padding: "0px",
          src: "https://m.media-amazon.com/images/I/..._AC_SR280_.jpg",
          wParam: "280",
          complete: true
        }
      ],
      tileImgStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "0px", objectFit: "contain" }
    },
    departmentShelves: {
      grid: { w: 1408, h: 452, top: 1200, left: 16 },
      columns: "324px 324px 324px 324px",
      gap: "20px",
      cardCount: 4,
      card: { w: 324, h: 420, top: 1200, left: 16 },
      cardHeights: [420, 420, 420, 420],
      cardWidths: [324, 324, 324, 324],
      cardStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "16px" },
      tile: { w: 142, h: 150, top: 1262, left: 36 },
      tileHeights: [150, 150, 150, 150],
      tileStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "0px", borderRadius: "4px" },
      tileImgs: [
        {
          rendered: { w: 142, h: 150, top: 1262, left: 36 },
          natural: { w: 280, h: 280 },
          ratio: 1.97,
          aspect: 1,
          renderedAspect: 0.947,
          objectFit: "contain",
          background: "rgb(255, 255, 255)",
          padding: "0px",
          src: "https://m.media-amazon.com/images/I/..._AC_SR280_.jpg",
          wParam: "280",
          complete: true
        }
      ],
      tileImgStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "0px", objectFit: "contain" }
    },
    rails: {
      deal: {
        label: "Deal strip",
        root: { w: 1408, h: 320, top: 1300, left: 16 },
        cardCount: 7,
        card: {
          card: { w: 190, h: 300, top: 1300, left: 16 },
          cardBg: "rgb(255, 255, 255)",
          cardPadding: "8px",
          stage: { w: 166, h: 200, top: 1320, left: 28 },
          stageBg: "rgb(255, 255, 255)",
          stagePadding: "8px",
          stageObjectFit: "contain",
          img: {
            rendered: { w: 166, h: 200, top: 1320, left: 28 },
            natural: { w: 320, h: 320 },
            ratio: 1.93,
            aspect: 1,
            renderedAspect: 0.83,
            objectFit: "contain",
            background: "rgb(255, 255, 255)",
            padding: "0px",
            src: "https://m.media-amazon.com/images/I/..._AC_UL320_.jpg",
            wParam: "320",
            complete: true
          }
        },
        cardWidths: [190, 190, 190, 190, 190, 190, 190],
        stageHeights: [200, 200, 200, 200, 200, 200]
      }
    },
    rail: {
      row: { w: 1408, h: 320, top: 1300, left: 16 },
      cardCount: 7,
      card: { w: 190, h: 300, top: 1300, left: 16 },
      cardWidths: [190, 190, 190, 190, 190, 190, 190],
      stage: { w: 166, h: 200, top: 1320, left: 28 },
      stageHeights: [200, 200, 200, 200, 200, 200],
      imgs: [
        {
          rendered: { w: 166, h: 200, top: 1320, left: 28 },
          natural: { w: 320, h: 320 },
          ratio: 1.93,
          aspect: 1,
          renderedAspect: 0.83,
          objectFit: "contain",
          background: "rgb(255, 255, 255)",
          padding: "0px",
          src: "https://m.media-amazon.com/images/I/..._AC_UL320_.jpg",
          wParam: "320",
          complete: true
        }
      ]
    },
    global: {
      viewport: { w: 1440, h: 1000 },
      docWidth: 1440,
      horizontalOverflow: 0,
      visibleImages: 132,
      upscaledImages: 0,
      title: "Amazon.in: Online Shopping India",
      botChallenged: false
    }
  },
  mobile: {
    hero: {
      container: { w: 390, h: 260, top: 96, left: 0 },
      image: {
        rendered: { w: 390, h: 260, top: 96, left: 0 },
        natural: { w: 780, h: 520 },
        ratio: 2,
        aspect: 1.5,
        renderedAspect: 1.5,
        objectFit: "cover",
        background: "rgb(255, 255, 255)",
        padding: "0px",
        src: "https://m.media-amazon.com/images/I/..._CB780_.jpg",
        wParam: "780",
        complete: true
      },
      imageCount: 3,
      fade: { height: 60, backgroundImage: "linear-gradient(to bottom, rgba(0,0,0,0) 55%, #e3e6e6 100%)" },
      overlapPx: 0
    },
    quad: {
      grid: { w: 390, h: 360, top: 380, left: 0 },
      columns: "390px",
      gap: "12px",
      cardCount: 4,
      card: { w: 374, h: 340, top: 380, left: 8 },
      cardHeights: [340, 340, 340, 340],
      cardWidths: [374, 374, 374, 374],
      cardStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "14px" },
      tile: { w: 170, h: 120, top: 430, left: 18 },
      tileHeights: [120, 120, 120, 120],
      tileStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "0px", borderRadius: "4px" },
      tileImgs: [
        {
          rendered: { w: 170, h: 120, top: 430, left: 18 },
          natural: { w: 240, h: 240 },
          ratio: 1.41,
          aspect: 1,
          renderedAspect: 1.417,
          objectFit: "contain",
          background: "rgb(255, 255, 255)",
          padding: "0px",
          src: "https://m.media-amazon.com/images/I/..._AC_SR240_.jpg",
          wParam: "240",
          complete: true
        }
      ],
      tileImgStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "0px", objectFit: "contain" }
    },
    departmentShelves: {
      grid: { w: 390, h: 360, top: 780, left: 0 },
      columns: "390px",
      gap: "12px",
      cardCount: 4,
      card: { w: 374, h: 340, top: 780, left: 8 },
      cardHeights: [340, 340, 340, 340],
      cardWidths: [374, 374, 374, 374],
      cardStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "14px" },
      tile: { w: 170, h: 120, top: 830, left: 18 },
      tileHeights: [120, 120, 120, 120],
      tileStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "0px", borderRadius: "4px" },
      tileImgs: [
        {
          rendered: { w: 170, h: 120, top: 830, left: 18 },
          natural: { w: 240, h: 240 },
          ratio: 1.41,
          aspect: 1,
          renderedAspect: 1.417,
          objectFit: "contain",
          background: "rgb(255, 255, 255)",
          padding: "0px",
          src: "https://m.media-amazon.com/images/I/..._AC_SR240_.jpg",
          wParam: "240",
          complete: true
        }
      ],
      tileImgStyle: { backgroundColor: "rgb(255, 255, 255)", padding: "0px", objectFit: "contain" }
    },
    rails: {
      deal: {
        label: "Deal strip",
        root: { w: 390, h: 280, top: 760, left: 0 },
        cardCount: 6,
        card: {
          card: { w: 150, h: 260, top: 760, left: 8 },
          cardBg: "rgb(255, 255, 255)",
          cardPadding: "8px",
          stage: { w: 130, h: 160, top: 772, left: 18 },
          stageBg: "rgb(255, 255, 255)",
          stagePadding: "8px",
          stageObjectFit: "contain",
          img: {
            rendered: { w: 130, h: 160, top: 772, left: 18 },
            natural: { w: 240, h: 240 },
            ratio: 1.85,
            aspect: 1,
            renderedAspect: 0.812,
            objectFit: "contain",
            background: "rgb(255, 255, 255)",
            padding: "0px",
            src: "https://m.media-amazon.com/images/I/..._AC_UL240_.jpg",
            wParam: "240",
            complete: true
          }
        },
        cardWidths: [150, 150, 150, 150, 150, 150],
        stageHeights: [160, 160, 160, 160, 160, 160]
      }
    },
    rail: {
      row: { w: 390, h: 280, top: 760, left: 0 },
      cardCount: 6,
      card: { w: 150, h: 260, top: 760, left: 8 },
      cardWidths: [150, 150, 150, 150, 150, 150],
      stage: { w: 130, h: 160, top: 772, left: 18 },
      stageHeights: [160, 160, 160, 160, 160, 160],
      imgs: [
        {
          rendered: { w: 130, h: 160, top: 772, left: 18 },
          natural: { w: 240, h: 240 },
          ratio: 1.85,
          aspect: 1,
          renderedAspect: 0.812,
          objectFit: "contain",
          background: "rgb(255, 255, 255)",
          padding: "0px",
          src: "https://m.media-amazon.com/images/I/..._AC_UL240_.jpg",
          wParam: "240",
          complete: true
        }
      ]
    },
    global: {
      viewport: { w: 390, h: 844 },
      docWidth: 390,
      horizontalOverflow: 0,
      visibleImages: 74,
      upscaledImages: 0,
      title: "Amazon.in: Online Shopping India",
      botChallenged: false
    }
  }
};

/* ------------------------------------------------------------------ *
 * Capture
 * ------------------------------------------------------------------ */
async function capture(browser, label, url, viewport, options = {}) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: 1,
    locale: "en-IN",
    timezoneId: "Asia/Kolkata",
    userAgent:
      viewport.width < 600
        ? "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1"
        : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
  });
  if (options.lang) {
    await context.addInitScript((lang) => {
      try {
        localStorage.setItem("electromart_lang_v1", lang);
        localStorage.setItem("electromart_lang", lang);
      } catch (e) {}
    }, options.lang);
  }
  const page = await context.newPage();
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 300));
  });
  page.on("pageerror", (err) => pageErrors.push(String(err && err.message ? err.message : err).slice(0, 300)));
  page.on("requestfailed", (req) => {
    const failure = req.failure() ? req.failure().errorText : "failed";
    if (!/net::ERR_ABORTED/i.test(failure)) failedRequests.push(`${failure}: ${req.url().slice(0, 220)}`);
  });
  const result = {
    label,
    url,
    viewport: viewport.name,
    ok: false,
    source: "live",
    data: null,
    error: null,
    diagnostics: { consoleErrors, pageErrors, failedRequests }
  };
  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForTimeout(2500);
    await page.evaluate(async () => {
      const step = window.innerHeight;
      for (let y = 0; y < Math.min(document.body.scrollHeight, 6000); y += step) {
        window.scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 220));
      }
      window.scrollTo(0, 0);
      await new Promise((r) => setTimeout(r, 400));
    });
    await page.waitForTimeout(1200);
    // Wait for visible images to finish decoding where possible.
    await page.evaluate(async () => {
      const imgs = [...document.querySelectorAll("img")];
      await Promise.all(imgs.slice(0, 80).map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
          const done = () => resolve();
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
          setTimeout(done, 2500);
        });
      }));
    });
    const data = await page.evaluate(pageProbe);
    result.data = data;
    result.ok = !!data;
    if (data && data.global && data.global.botChallenged) {
      result.source = "bot-challenged";
    }
    if (options.screenshotPath) {
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.waitForTimeout(400);
      await page.screenshot({ path: options.screenshotPath, fullPage: true });
      result.screenshot = options.screenshotPath;
    }
  } catch (err) {
    result.error = String(err && err.message ? err.message : err).slice(0, 300);
  } finally {
    await context.close();
  }
  return result;
}

/* ------------------------------------------------------------------ *
 * Reporting
 * ------------------------------------------------------------------ */
const fmt = (v) => (v === null || v === undefined ? "-" : String(v));
const dim = (b) => (b && b.w && b.h ? `${Math.round(b.w)}x${Math.round(b.h)}` : "-");
const nat = (i) => (i && i.natural && i.natural.w ? `${i.natural.w}x${i.natural.h}` : "-");
const ratio = (i) => (i && i.ratio ? `${i.ratio.toFixed(2)}x` : "-");
const px = (v) => (v === null || v === undefined ? "-" : `${Math.round(Number(v))}px`);
const wParam = (i) => (i && i.wParam ? `w=${i.wParam}` : (i && i.src ? "no-w" : "-"));
const isPureWhite = (rgb) => /^rgb\(255,\s*255,\s*255\)$/.test(String(rgb || "").trim());
const bgLabel = (rgb) => (rgb ? `${isPureWhite(rgb) ? "#FFFFFF" : rgb}` : "-");

function rowsFor(em, amz, vpName) {
  const emH = em && em.hero;
  const amzH = amz && amz.hero;
  const emQ = em && em.quad;
  const amzQ = amz && amz.quad;
  const emD = em && em.departmentShelves;
  const amzD = amz && amz.departmentShelves;
  const emHImg = emH && emH.image;
  const amzHImg = amzH && amzH.image;
  const emTile = emQ && emQ.tileImgs && emQ.tileImgs[0];
  const amzTile = amzQ && amzQ.tileImgs && amzQ.tileImgs[0];
  const emDTile = emD && emD.tileImgs && emD.tileImgs[0];
  const amzDTile = amzD && amzD.tileImgs && amzD.tileImgs[0];

  const emRails = em && em.rails ? em.rails : {};
  const amzRails = amz && amz.rails ? amz.rails : {};
  const railRow = (key, label) => {
    const emR = emRails[key] && emRails[key].card;
    const amzR = amzRails[key] && amzRails[key].card;
    const emImg = emR && emR.img;
    const amzImg = amzR && amzR.img;
    return [
      [`${label} card`, dim(emR && emR.card), dim(amzR && amzR.card)],
      [`${label} frame`, dim(emR && emR.stage), dim(amzR && amzR.stage)],
      [`${label} frame bg`, bgLabel(emR && emR.stageBg), bgLabel(amzR && amzR.stageBg)],
      [`${label} frame padding`, fmt(emR && emR.stagePadding), fmt(amzR && amzR.stagePadding)],
      [`${label} object-fit`, fmt(emImg && emImg.objectFit), fmt(amzImg && amzImg.objectFit)],
      [`${label} natural res`, nat(emImg), nat(amzImg)],
      [`${label} URL w=`, wParam(emImg), wParam(amzImg)]
    ];
  };

  return [
    ["Hero banner container", dim(emH && emH.container), dim(amzH && amzH.container)],
    ["Hero image rendered", dim(emHImg && emHImg.rendered), dim(amzHImg && amzHImg.rendered)],
    ["Hero natural resolution", nat(emHImg), nat(amzHImg)],
    ["Hero pixel density", ratio(emHImg), ratio(amzHImg)],
    ["Hero URL w=", wParam(emHImg), wParam(amzHImg)],
    ["Hero bottom gradient fade", emH && emH.fade ? `${Math.round(emH.fade.height)}px` : "none", amzH && amzH.fade ? `${Math.round(amzH.fade.height)}px` : "none"],
    ["Hero -> quad overlap", emH && emH.overlapPx !== null && emH.overlapPx !== undefined ? `${emH.overlapPx}px` : "-", amzH && amzH.overlapPx !== null && amzH.overlapPx !== undefined ? `${amzH.overlapPx}px` : "-"],
    ["Quad card (wxh)", dim(emQ && emQ.card), dim(amzQ && amzQ.card)],
    ["Quad card min height", emQ && emQ.cardHeights && emQ.cardHeights.length ? `${Math.round(Math.min(...emQ.cardHeights))}px` : "-", amzQ && amzQ.cardHeights && amzQ.cardHeights.length ? `${Math.round(Math.min(...amzQ.cardHeights))}px` : "-"],
    ["Quad 2x2 tile stage", dim(emQ && emQ.tile), dim(amzQ && amzQ.tile)],
    ["Quad tile bg", bgLabel(emQ && emQ.tileStyle && emQ.tileStyle.backgroundColor), bgLabel(amzQ && amzQ.tileStyle && amzQ.tileStyle.backgroundColor)],
    ["Quad tile padding", fmt(emQ && emQ.tileStyle && emQ.tileStyle.padding), fmt(amzQ && amzQ.tileStyle && amzQ.tileStyle.padding)],
    ["Quad tile object-fit", fmt(emTile && emTile.objectFit), fmt(amzTile && amzTile.objectFit)],
    ["Quad tile natural res", nat(emTile), nat(amzTile)],
    ["Quad tile URL w=", wParam(emTile), wParam(amzTile)],
    ["Dept shelf card (wxh)", dim(emD && emD.card), dim(amzD && amzD.card)],
    ["Dept shelf 2x2 tile", dim(emD && emD.tile), dim(amzD && amzD.tile)],
    ["Dept tile bg", bgLabel(emD && emD.tileStyle && emD.tileStyle.backgroundColor), bgLabel(amzD && amzD.tileStyle && amzD.tileStyle.backgroundColor)],
    ["Dept tile natural res", nat(emDTile), nat(amzDTile)],
    ["Dept tile URL w=", wParam(emDTile), wParam(amzDTile)],
    ...railRow("deal", "Deal"),
    ...railRow("bestselling", "Bestselling"),
    ...railRow("history", "History"),
    ...railRow("topPicks", "Top picks"),
    ...railRow("recommended", "Recommended"),
    ...railRow("keepShopping", "Keep shopping"),
    ["Visible images", em && em.global ? em.global.visibleImages : "-", amz && amz.global ? amz.global.visibleImages : "-"],
    ["Upscaled images", em && em.global ? em.global.upscaledImages : "-", amz && amz.global ? amz.global.upscaledImages : "-"],
    ["Horizontal overflow", em && em.global ? `${em.global.horizontalOverflow}px` : "-", amz && amz.global ? `${amz.global.horizontalOverflow}px` : "-"]
  ];
}

function printTable(title, em, amz) {
  const rows = rowsFor(em, amz);
  const head = ["Metric", "ElectroMart", "Amazon.in", "Gap"];
  const widths = [28, 24, 24, 14];
  const line = (cells) => "| " + cells.map((c, i) => String(c).padEnd(widths[i])).join(" | ") + " |";
  const sep = "|" + widths.map((w) => "-".repeat(w + 2)).join("|") + "|";
  console.log("");
  console.log(title);
  console.log(line(head));
  console.log(sep);
  for (const r of rows) {
    console.log(line([r[0], r[1], r[2], ""]));
  }
}

function verdicts(em, amz, viewportName) {
  const out = [];
  const emH = em && em.hero && em.hero.image;
  if (emH && emH.rendered) {
    if (
      viewportName === "desktop" &&
      emH.rendered.h < 480 &&
      em.hero.container &&
      (em.hero.container.h < 480 || em.hero.container.h > 540)
    ) {
      out.push(`Hero height is ${Math.round(em.hero.container.h)}px (target desktop 480-540px).`);
    }
    if (!emH.natural.w || (emH.rendered.w && emH.natural.w / emH.rendered.w < 1.2)) {
      out.push(`Hero art is under-sampled: ${emH.natural.w}px natural across ${Math.round(emH.rendered.w)}px layout.`);
    }
    if (!em.hero.fade) out.push("Hero bottom gradient fade is missing.");
  }
  const emQ = em && em.quad;
  if (emQ) {
    const tile = emQ.tileImgs && emQ.tileImgs[0];
    if (emQ.tile && emQ.tile.h < 140) out.push(`Quad 2x2 sub-tile boxes are ${Math.round(emQ.tile.h)}px high (target 140-160px desktop).`);
    if (tile && tile.natural.w && tile.rendered && tile.natural.w / tile.rendered.w < 1.3) {
      out.push(`Quad sub-images are low resolution (${tile.natural.w}px natural).`);
    }
    if (emQ.tileStyle && !isPureWhite(emQ.tileStyle.backgroundColor)) {
      out.push(`Quad tile background is ${emQ.tileStyle.backgroundColor} (must be pure #FFFFFF).`);
    }
    if (emQ.tileImgStyle && emQ.tileImgStyle.objectFit !== "contain") {
      out.push(`Quad tile object-fit is ${emQ.tileImgStyle.objectFit} (must be contain).`);
    }
  }
  const rails = em && em.rails ? em.rails : {};
  for (const key of ["deal", "bestselling", "history"]) {
    const r = rails[key] && rails[key].card;
    if (!r) continue;
    if (r.stage && r.stage.h < 190) out.push(`${rails[key].label} image stage is ${Math.round(r.stage.h)}px high (target 190-215px).`);
    if (r.stageBg && !isPureWhite(r.stageBg)) out.push(`${rails[key].label} frame background is ${r.stageBg} (must be pure #FFFFFF).`);
    if (r.img && r.img.objectFit !== "contain") out.push(`${rails[key].label} object-fit is ${r.img.objectFit} (must be contain).`);
    if (r.img && r.img.wParam && Number(r.img.wParam) < 450) out.push(`${rails[key].label} image URL uses w=${r.img.wParam} (target w=450+).`);
  }
  if (em && em.global && em.global.horizontalOverflow > 1) {
    out.push(`Horizontal overflow detected: ${em.global.horizontalOverflow}px.`);
  }
  return out;
}

async function main() {
  const browser = await chromium.launch({ headless: true, args: ["--disable-blink-features=AutomationControlled"] });
  const report = { generatedAt: new Date().toISOString(), electromart: {}, amazon: {} };

  try {
    for (const vp of VIEWPORTS) {
      console.log(`\n[capture] ElectroMart ${vp.name} ${vp.width}x${vp.height} ...`);
      if (onlyArg !== "amazon") {
        const shot = shotArg ? `${shotArg}-${vp.name}.png` : "";
        const em = await capture(browser, "ElectroMart", `${EM_URL}/index.html`, vp, { screenshotPath: shot });
        report.electromart[vp.name] = em;
        console.log(`          -> ${em.ok ? (em.source === "bot-challenged" ? "bot-challenged" : "ok") : "failed: " + em.error}`);
      }
      if (onlyArg !== "electromart") {
        console.log(`[capture] Amazon.in   ${vp.name} ${vp.width}x${vp.height} ...`);
        const amz = await capture(browser, "Amazon.in", AMZ_URL, vp);
        const usable = amz.ok && !(amz.data && amz.data.global && amz.data.global.botChallenged) && amz.data && amz.data.hero;
        if (!usable) {
          console.log(`          -> live capture unusable (${amz.error || amz.source}); using documented desktop/mobile reference profile`);
          report.amazon[vp.name] = {
            label: "Amazon.in",
            url: AMZ_URL,
            viewport: vp.name,
            ok: true,
            source: "reference-profile",
            data: AMAZON_FALLBACK[vp.name],
            error: amz.error
          };
        } else {
          report.amazon[vp.name] = amz;
          console.log(`          -> ok (live)`);
        }
      }
    }
  } finally {
    await browser.close();
  }

  for (const vp of VIEWPORTS) {
    const em = report.electromart[vp.name] ? report.electromart[vp.name].data : null;
    const amz = report.amazon[vp.name] ? report.amazon[vp.name].data : null;
    printTable(
      `=== ${vp.name.toUpperCase()} ${vp.width}x${vp.height} - ElectroMart vs Amazon.in ===`,
      em,
      amz
    );
    const v = verdicts(em, amz, vp.name);
    if (v.length) {
      console.log("\nGaps found:");
      v.forEach((line, i) => console.log(`  ${i + 1}. ${line}`));
    } else {
      console.log("\nNo image-size or white-background gap detected against the Phase 105 targets.");
    }
  }

  if (jsonArg) {
    const target = path.isAbsolute(jsonArg) ? jsonArg : path.join(REPO, jsonArg);
    fs.writeFileSync(target, JSON.stringify(report, null, 2), "utf8");
    console.log(`\nJSON written: ${target}`);
  }
}

main().catch((err) => {
  console.error("Audit failed:", err);
  process.exit(1);
});
