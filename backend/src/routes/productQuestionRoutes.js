const express = require("express");
const { randomUUID } = require("crypto");
const { readDb, writeDb } = require("../lib/db");
const { requireAuth } = require("../middleware/authMiddleware");

const router = express.Router({ mergeParams: true });
// Phase 99: strict plain-text sanitation for community questions and answers.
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
  if (!Array.isArray(db.productQuestions)) db.productQuestions = [];
  if (!Array.isArray(db.productAnswers)) db.productAnswers = [];
  if (!Array.isArray(db.productQuestionVotes)) db.productQuestionVotes = [];
}
// Phase 99: safe in-memory fallback when the persisted store is unavailable.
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
      memoryDb = { products: [], productQuestions: [], productAnswers: [], productQuestionVotes: [] };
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
function isVerifiedSellerAnswer(answer) {
  return Boolean(
    answer && (
      answer.verifiedSeller === true
      || answer.isSellerVerified === true
      || ["seller", "admin"].includes(String(answer.authorRole || "").toLowerCase())
    )
  );
}
function questionDto(db, item) {
  const votes = db.productQuestionVotes.filter(v => String(v.questionId) === String(item.id));
  return {
    id: String(item.id), question: String(item.question || ""), askerName: String(item.askerName || "ElectroMart Customer"),
    createdAt: String(item.createdAt || ""), helpfulCount: votes.filter(v => v.helpful !== false).length,
    unhelpfulCount: votes.filter(v => v.helpful === false).length,
    answers: db.productAnswers.filter(a => String(a.questionId) === String(item.id) && a.status !== "hidden")
      .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
      .map(a => ({
        id: String(a.id),
        answer: String(a.answer || ""),
        answererName: String(a.answererName || "ElectroMart Customer"),
        verifiedSeller: isVerifiedSellerAnswer(a),
        createdAt: String(a.createdAt || "")
      }))
  };
}
function validProduct(db, id) { return Array.isArray(db.products) && db.products.some(p => String(p.id) === String(id)); }

router.get("/:id/questions", (req, res) => {
  const db = loadDb(); ensure(db);
  if (!validProduct(db, req.params.id)) return res.status(404).json({ message: "Product not found." });
  const query = clean(req.query.q, 120).toLocaleLowerCase();
  const questions = db.productQuestions.filter(q => String(q.productId) === String(req.params.id) && q.status !== "hidden")
    .filter((q) => {
      if (!query) return true;
      if (String(q.question || "").toLocaleLowerCase().includes(query)) return true;
      if (String(q.askerName || "").toLocaleLowerCase().includes(query)) return true;
      return db.productAnswers.some(a => String(a.questionId) === String(q.id)
        && a.status !== "hidden"
        && (String(a.answer || "").toLocaleLowerCase().includes(query)
          || String(a.answererName || "").toLocaleLowerCase().includes(query)));
    })
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .map(item => questionDto(db, item));
  return res.json({ questions });
});

router.post("/:id/questions", requireAuth, (req, res) => {
  const question = clean(req.body && req.body.question, 1200);
  if (question.length < 8) return res.status(400).json({ message: "Enter a question with at least 8 characters." });
  const db = loadDb(); ensure(db);
  if (!validProduct(db, req.params.id)) return res.status(404).json({ message: "Product not found." });
  const record = { id: randomUUID(), productId: String(req.params.id), userId: req.user.id,
    askerName: clean(req.user.name, 80) || "ElectroMart Customer", question, status: "published", createdAt: new Date().toISOString() };
  db.productQuestions.push(record); saveDb(db);
  return res.status(201).json({ question: questionDto(db, record) });
});

router.post("/:id/questions/:qid/answers", requireAuth, (req, res) => {
  const answer = clean(req.body && req.body.answer, 2000);
  if (answer.length < 2) return res.status(400).json({ message: "Enter an answer." });
  const db = loadDb(); ensure(db);
  const question = db.productQuestions.find(q => String(q.id) === String(req.params.qid) && String(q.productId) === String(req.params.id) && q.status !== "hidden");
  if (!question) return res.status(404).json({ message: "Question not found." });
  const role = String((req.user && (req.user.role || req.user.accountType)) || "").toLowerCase();
  const record = { id: randomUUID(), productId: String(req.params.id), questionId: question.id, userId: req.user.id,
    answererName: clean(req.user.name, 80) || "ElectroMart Customer", answer, status: "published",
    verifiedSeller: role === "admin" || role === "seller" || role === "merchant", createdAt: new Date().toISOString() };
  db.productAnswers.push(record); saveDb(db);
  return res.status(201).json({ answer: {
    id: record.id,
    answer: record.answer,
    answererName: record.answererName,
    verifiedSeller: Boolean(record.verifiedSeller),
    createdAt: record.createdAt
  } });
});

router.post("/:id/questions/:qid/helpful", requireAuth, (req, res) => {
  const db = loadDb(); ensure(db);
  const question = db.productQuestions.find(q => String(q.id) === String(req.params.qid) && String(q.productId) === String(req.params.id) && q.status !== "hidden");
  if (!question) return res.status(404).json({ message: "Question not found." });
  const helpful = !(req.body && req.body.helpful === false);
  let vote = db.productQuestionVotes.find(v => String(v.questionId) === String(question.id) && String(v.userId) === String(req.user.id));
  if (!vote) { vote = { id: randomUUID(), questionId: question.id, userId: req.user.id, helpful }; db.productQuestionVotes.push(vote); }
  else if (vote.helpful !== helpful) vote.helpful = helpful;
  saveDb(db);
  const result = questionDto(db, question);
  return res.json({ helpfulCount: result.helpfulCount, unhelpfulCount: result.unhelpfulCount, helpful: vote.helpful });
});

module.exports = router;
