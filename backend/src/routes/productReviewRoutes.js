const express = require("express");
const { randomUUID } = require("crypto");
const { readDb, writeDb } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");

const router = express.Router({ mergeParams: true });
// Phase 99: strict plain-text sanitation. Strip script/style blocks, tags,
// inline event handlers, javascript: URLs and stray angle brackets before
// storing or returning user-authored review text.
const clean = (value, max) => String(value || "")
  .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
  .replace(/<[^>]*>/g, "")
  .replace(/javascript\s*:/gi, "")
  .replace(/\bon[a-z]+\s*=/gi, "")
  .replace(/[<>]/g, "")
  .replace(/\u0000/g, "")
  .trim()
  .slice(0, max);
function ensure(db) {
  if (!Array.isArray(db.productReviews)) db.productReviews = [];
  if (!Array.isArray(db.productReviewVotes)) db.productReviewVotes = [];
}
// Phase 99: safe in-memory fallback. If the persistent store cannot be read or
// written, the review API keeps operating on an in-memory snapshot instead of
// overwriting db.json / db.json.bak or failing the request.
let memoryDb = null;
let memoryOnly = false;
function loadDb() {
  if (memoryOnly && memoryDb) {
    ensure(memoryDb);
    return memoryDb;
  }
  try {
    const db = readDb();
    memoryDb = db;
    ensure(memoryDb);
    return memoryDb;
  } catch (_) {
    memoryOnly = true;
    if (!memoryDb || typeof memoryDb !== "object") {
      memoryDb = { products: [], orders: [], productReviews: [], productReviewVotes: [] };
    }
    ensure(memoryDb);
    return memoryDb;
  }
}
function saveDb(db) {
  memoryDb = db;
  try {
    writeDb(db);
  } catch (_) {
    memoryOnly = true;
  }
}
function summarize(reviews) {
  const counts = [5, 4, 3, 2, 1].map(stars => reviews.filter(r => Number(r.rating) === stars).length);
  const count = reviews.length;
  const verifiedCount = reviews.filter(r => r.verifiedPurchase === true).length;
  return { count, average: count ? reviews.reduce((sum, r) => sum + Number(r.rating), 0) / count : 0,
    verifiedCount,
    verifiedPercentage: count ? Math.round(verifiedCount * 100 / count) : 0,
    histogram: counts.map((value, i) => ({ stars: 5 - i, count: value, percentage: count ? Math.round(value * 100 / count) : 0 })) };
}
function reviewDto(review) {
  return {
    id: String(review.id || ""),
    reviewerName: String(review.reviewerName || "ElectroMart Customer"),
    rating: Number(review.rating || 0),
    title: String(review.title || review.headline || ""),
    comment: String(review.comment || review.text || ""),
    verifiedPurchase: review.verifiedPurchase === true,
    helpfulCount: Number(review.helpfulCount || 0),
    createdAt: String(review.createdAt || "")
  };
}
function isVerifiedOnlyQuery(query) {
  const raw = String((query && (query.verified || query.verifiedOnly || query.verifiedBuyers || query.filter)) || "").trim().toLowerCase();
  return raw === "true" || raw === "1" || raw === "yes" || raw === "verified" || raw === "verified-buyers" || raw === "verified_buyers";
}
router.get("/:id/reviews", (req, res) => {
  const db = loadDb(); ensure(db);
  const id = String(req.params.id);
  const allReviews = db.productReviews.filter(r => String(r.productId) === id && r.status !== "hidden");
  let reviews = allReviews;
  const star = Number(req.query.stars || req.query.star || req.query.rating);
  if (Number.isInteger(star) && star >= 1 && star <= 5) reviews = reviews.filter(r => Number(r.rating) === star);
  if (isVerifiedOnlyQuery(req.query)) reviews = reviews.filter(r => r.verifiedPurchase === true);
  const sort = String(req.query.sort || "top").trim().toLowerCase();
  reviews.sort(sort === "recent" || sort === "newest" || sort === "most-recent"
    ? (a, b) => String(b.createdAt).localeCompare(String(a.createdAt))
    : sort === "highest" || sort === "highest-rated"
      ? (a, b) => Number(b.rating) - Number(a.rating) || String(b.createdAt).localeCompare(String(a.createdAt))
      : sort === "lowest" || sort === "lowest-rated"
        ? (a, b) => Number(a.rating) - Number(b.rating) || String(b.createdAt).localeCompare(String(a.createdAt))
        : (a, b) => Number(b.helpfulCount || 0) - Number(a.helpfulCount || 0) || String(b.createdAt).localeCompare(String(a.createdAt)));
  return res.json({ reviews: reviews.map(reviewDto), summary: summarize(allReviews) });
});
router.post("/:id/reviews", requireAuth, (req, res) => {
  const rating = Number(req.body && req.body.rating);
  const headline = clean(req.body && (req.body.headline !== undefined ? req.body.headline : req.body.title), 120);
  const text = clean(req.body && (req.body.text !== undefined ? req.body.text : req.body.comment), 5000);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !headline || !text) {
    return res.status(400).json({ message: "A rating, headline, and review are required." });
  }
  const db = loadDb(); ensure(db);
  const productId = String(req.params.id);
  if (!db.products.some(p => String(p.id) === productId)) return res.status(404).json({ message: "Product not found." });
  const ownsPurchase = (db.orders || []).some(order => String(order.userId) === String(req.user.id)
    && ["paid", "completed", "delivered", "fulfilled"].includes(String(order.paymentStatus || order.status).toLowerCase())
    && (order.items || order.products || []).some(item => String(item.productId || item.id) === productId));
  const review = { id: randomUUID(), productId, userId: req.user.id, reviewerName: clean(req.user.name, 80) || "ElectroMart Customer",
    rating, headline, text, verifiedPurchase: ownsPurchase, helpfulCount: 0, status: "published", createdAt: new Date().toISOString() };
  db.productReviews.push(review); saveDb(db);
  const productReviews = db.productReviews.filter(r => String(r.productId) === productId && r.status !== "hidden");
  return res.status(201).json({ review: reviewDto(review), summary: summarize(productReviews) });
});
router.post("/:id/reviews/:reviewId/helpful", requireAuth, (req, res) => {
  const db = loadDb(); ensure(db);
  const review = db.productReviews.find(r => String(r.id) === String(req.params.reviewId) && String(r.productId) === String(req.params.id));
  if (!review) return res.status(404).json({ message: "Review not found." });
  const exists = db.productReviewVotes.some(v => v.reviewId === review.id && v.userId === req.user.id);
  if (!exists) { db.productReviewVotes.push({ reviewId: review.id, userId: req.user.id }); review.helpfulCount = Number(review.helpfulCount || 0) + 1; saveDb(db); }
  return res.json({ helpfulCount: Number(review.helpfulCount || 0), voted: true });
});
module.exports = router;
