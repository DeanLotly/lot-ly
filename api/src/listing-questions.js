// Feature 59: public Q&A on a listing (eBay-style).
// Answered questions are public. Unanswered ones are visible only to the asker and the seller.
// Sold listings stay readable but closed to new questions. Links are rejected.

export const QUESTION_MAX = 280;
export const PER_LISTING_CAP = 80;
export const PER_LISTING_UNANSWERED_CAP = 30;
export const PER_USER_PER_LISTING = 3;
export const PER_USER_HOUR = 8;
export const PER_USER_DAY = 20;

// URLs and common domains — blocked in questions and answers (spam).
const LINK_RE = /https?:\/\/\S+|www\.\S+|\b[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.(?:com|net|org|io|co|shop|xyz|info|biz|me|us|uk|app|dev|store|site|online|club)(?:\b|\/)/i;

export const hasLink = (text) => LINK_RE.test(String(text || ""));

export const stripLinks = (text) => String(text || "")
  .replace(LINK_RE, " ")
  .replace(/\s+/g, " ")
  .trim();

export const cleanQaText = (raw, { field = "question" } = {}) => {
  const text = String(raw == null ? "" : raw).trim().replace(/\s+/g, " ");
  if (!text) return { error: field === "answer" ? "Write an answer" : "Write a question", status: 400 };
  if (hasLink(text)) {
    return { error: "Please don't include links. Questions and answers have to stay on Lot-ly.", status: 400 };
  }
  if (text.length > QUESTION_MAX) {
    return { error: `Keep it to ${QUESTION_MAX} characters or fewer`, status: 400 };
  }
  return { text };
};

const firstName = (name) => {
  const n = String(name || "").trim();
  if (!n) return "A shopper";
  return n.split(/\s+/)[0].slice(0, 40);
};

const lotClosed = (lot) => !lot || lot.status !== "active";

export const publicQuestion = (row, { viewerId = null, isAdmin = false, isSeller = false } = {}) => {
  if (!row) return null;
  const mine = !!(viewerId && row.asker_id === viewerId);
  const seller = isSeller || !!(viewerId && row.seller_id === viewerId);
  const hidden = row.hidden_at != null;
  return {
    id: row.id,
    lot_id: row.lot_id,
    question: row.question,
    answer: row.answer || null,
    answered_at: row.answered_at || null,
    created_at: row.created_at,
    asker_label: seller || isAdmin || mine ? (row.asker_name || "A shopper") : firstName(row.asker_name),
    mine,
    hidden: isAdmin || seller ? hidden : undefined,
    can_answer: !!(seller && !row.answer && !hidden),
    can_delete: !!(seller && !hidden),
    can_report: !!(viewerId && !mine && !hidden),
    can_hide: !!isAdmin,
  };
};

const visibleSql = (viewerId, isAdmin) => {
  // Not deleted. Hidden only for admins. Unanswered only for asker, seller, or admin.
  const hidden = isAdmin ? "1=1" : "q.hidden_at IS NULL";
  if (isAdmin) return `${hidden}`;
  if (viewerId) {
    return `${hidden} AND (q.answer IS NOT NULL OR q.asker_id = ? OR q.seller_id = ?)`;
  }
  return `${hidden} AND q.answer IS NOT NULL`;
};

export const listQuestions = async (env, { lotId, viewerId = null, isAdmin = false }) => {
  const lot = await env.DB.prepare("SELECT id, seller_id, status, title FROM lots WHERE id = ?").bind(lotId).first();
  if (!lot) return { error: "Listing not found", status: 404 };
  const binds = [lotId];
  let vis = visibleSql(viewerId, isAdmin);
  if (!isAdmin && viewerId) binds.push(viewerId, viewerId);
  // Questions from members the viewer has blocked stay hidden from them (App Store: blocking must hide that person's content).
  const blockSql = viewerId ? " AND q.asker_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ?)" : "";
  if (viewerId) binds.push(viewerId);
  const { results } = await env.DB.prepare(
    `SELECT q.id, q.lot_id, q.asker_id, q.seller_id, q.question, q.answer, q.answered_at, q.hidden_at, q.created_at,
            u.name AS asker_name
     FROM listing_questions q
     LEFT JOIN users u ON u.id = q.asker_id
     WHERE q.lot_id = ? AND q.deleted_at IS NULL AND ${vis}${blockSql}
     ORDER BY q.created_at ASC, q.id ASC
     LIMIT 100`
  ).bind(...binds).all();
  const isSeller = !!(viewerId && viewerId === lot.seller_id);
  const questions = (results || []).map((r) => publicQuestion(r, { viewerId, isAdmin, isSeller }));
  const unanswered = isSeller
    ? questions.filter((q) => !q.answer && !q.hidden).length
    : 0;
  return {
    questions,
    closed: lotClosed(lot),
    can_ask: !!(!lotClosed(lot) && viewerId && viewerId !== lot.seller_id),
    unanswered_count: unanswered,
    lot_id: lot.id,
    seller_id: lot.seller_id,
  };
};

export const countUnanswered = async (env, sellerId) => {
  if (!sellerId) return 0;
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM listing_questions
     WHERE seller_id = ? AND deleted_at IS NULL AND hidden_at IS NULL AND answer IS NULL`
  ).bind(sellerId).first();
  return Number(row && row.n) || 0;
};

const caps = async (env, { userId, lotId, now }) => {
  const hour = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM listing_questions WHERE asker_id = ? AND created_at >= ? AND deleted_at IS NULL"
  ).bind(userId, now - 3600).first();
  if ((Number(hour && hour.n) || 0) >= PER_USER_HOUR) {
    return { error: "You've asked a few questions already. Please try again in an hour.", status: 429 };
  }
  const day = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM listing_questions WHERE asker_id = ? AND created_at >= ? AND deleted_at IS NULL"
  ).bind(userId, now - 86400).first();
  if ((Number(day && day.n) || 0) >= PER_USER_DAY) {
    return { error: "You've reached today's question limit. Please try again tomorrow.", status: 429 };
  }
  const mine = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM listing_questions WHERE lot_id = ? AND asker_id = ? AND deleted_at IS NULL"
  ).bind(lotId, userId).first();
  if ((Number(mine && mine.n) || 0) >= PER_USER_PER_LISTING) {
    return { error: "You already asked a few questions on this listing. Wait for the seller to answer, or message them.", status: 429 };
  }
  const open = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM listing_questions WHERE lot_id = ? AND deleted_at IS NULL AND answer IS NULL AND hidden_at IS NULL"
  ).bind(lotId).first();
  if ((Number(open && open.n) || 0) >= PER_LISTING_UNANSWERED_CAP) {
    return { error: "This listing already has a lot of unanswered questions. Please check back later.", status: 429 };
  }
  const total = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM listing_questions WHERE lot_id = ? AND deleted_at IS NULL"
  ).bind(lotId).first();
  if ((Number(total && total.n) || 0) >= PER_LISTING_CAP) {
    return { error: "This listing has reached the question limit.", status: 429 };
  }
  return { ok: true };
};

export const askQuestion = async (env, { userId, lotId, body = {}, now, verified = false }) => {
  if (!userId) return { error: "Sign in to ask a question", status: 401 };
  if (!verified) return { error: "Verify your email to ask a question", status: 403, code: "unverified" };
  const cleaned = cleanQaText(body.question != null ? body.question : body.text, { field: "question" });
  if (cleaned.error) return cleaned;
  const lot = await env.DB.prepare("SELECT id, seller_id, status, title FROM lots WHERE id = ?").bind(lotId).first();
  if (!lot) return { error: "Listing not found", status: 404 };
  if (lot.seller_id === userId) return { error: "You can't ask a question on your own listing", status: 400 };
  if (lotClosed(lot)) return { error: "Questions are closed on sold listings", status: 409, code: "closed" };
  // A member who is blocked (or who blocked the seller) can't ask. The wording doesn't say who blocked whom.
  const blk = await env.DB.prepare("SELECT 1 AS ok FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1) LIMIT 1").bind(userId, lot.seller_id).first();
  if (blk) return { error: "You can't ask a question on this listing.", status: 403, code: "unavailable" };
  const limited = await caps(env, { userId, lotId, now });
  if (limited.error) return limited;
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO listing_questions (id, lot_id, asker_id, seller_id, question, answer, answered_at, hidden_at, hidden_by, deleted_at, deleted_by, created_at)
     VALUES (?, ?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, ?)`
  ).bind(id, lot.id, userId, lot.seller_id, cleaned.text, now).run();
  const row = { id, lot_id: lot.id, asker_id: userId, seller_id: lot.seller_id, question: cleaned.text, answer: null, answered_at: null, hidden_at: null, created_at: now, asker_name: null };
  return {
    ok: true,
    question: publicQuestion(row, { viewerId: userId, isSeller: false }),
    notify: {
      userId: lot.seller_id,
      actorId: userId,
      type: "question_asked",
      title: "New question about your listing",
      body: lot.title ? `${lot.title}: ${cleaned.text}` : cleaned.text,
      link: "/item/" + encodeURIComponent(lot.id) + "#questions",
      entityType: "listing_question",
      entityId: id,
      eventKey: `question_asked:${id}`,
    },
  };
};

export const answerQuestion = async (env, { userId, questionId, body = {}, now }) => {
  if (!userId) return { error: "Sign in", status: 401 };
  const cleaned = cleanQaText(body.answer != null ? body.answer : body.text, { field: "answer" });
  if (cleaned.error) return cleaned;
  const row = await env.DB.prepare(
    `SELECT q.*, l.status AS lot_status, l.title AS lot_title
     FROM listing_questions q JOIN lots l ON l.id = q.lot_id
     WHERE q.id = ?`
  ).bind(questionId).first();
  if (!row || row.deleted_at) return { error: "Question not found", status: 404 };
  if (row.seller_id !== userId) return { error: "Only the seller can answer", status: 403 };
  if (row.hidden_at) return { error: "This question was hidden", status: 409 };
  if (row.answer) return { error: "This question already has an answer", status: 409 };
  await env.DB.prepare(
    "UPDATE listing_questions SET answer = ?, answered_at = ? WHERE id = ? AND seller_id = ? AND answer IS NULL AND deleted_at IS NULL AND hidden_at IS NULL"
  ).bind(cleaned.text, now, questionId, userId).run();
  const updated = { ...row, answer: cleaned.text, answered_at: now };
  return {
    ok: true,
    question: publicQuestion(updated, { viewerId: userId, isSeller: true }),
    public_write: true,
    notify: {
      userId: row.asker_id,
      actorId: userId,
      type: "question_answered",
      title: "Your question was answered",
      body: row.lot_title ? `${row.lot_title}: ${cleaned.text}` : cleaned.text,
      link: "/item/" + encodeURIComponent(row.lot_id) + "#questions",
      entityType: "listing_question",
      entityId: questionId,
      eventKey: `question_answered:${questionId}`,
    },
  };
};

export const deleteQuestion = async (env, { userId, questionId, now }) => {
  if (!userId) return { error: "Sign in", status: 401 };
  const row = await env.DB.prepare(
    "SELECT id, seller_id, deleted_at, hidden_at FROM listing_questions WHERE id = ?"
  ).bind(questionId).first();
  if (!row || row.deleted_at) return { error: "Question not found", status: 404 };
  if (row.seller_id !== userId) return { error: "Only the seller can delete a question", status: 403 };
  await env.DB.prepare(
    "UPDATE listing_questions SET deleted_at = ?, deleted_by = ? WHERE id = ? AND seller_id = ? AND deleted_at IS NULL"
  ).bind(now, userId, questionId, userId).run();
  return { ok: true, id: questionId, public_write: !!row.answer && !row.hidden_at };
};

export const hideQuestion = async (env, { adminId, questionId, now, hide = true }) => {
  if (!adminId) return { error: "Sign in", status: 401 };
  const row = await env.DB.prepare(
    "SELECT id, deleted_at, hidden_at, answer FROM listing_questions WHERE id = ?"
  ).bind(questionId).first();
  if (!row || row.deleted_at) return { error: "Question not found", status: 404 };
  if (hide) {
    if (row.hidden_at) return { ok: true, id: questionId, hidden: true };
    await env.DB.prepare(
      "UPDATE listing_questions SET hidden_at = ?, hidden_by = ? WHERE id = ? AND hidden_at IS NULL"
    ).bind(now, adminId, questionId).run();
    return { ok: true, id: questionId, hidden: true, public_write: !!row.answer };
  }
  if (!row.hidden_at) return { ok: true, id: questionId, hidden: false };
  await env.DB.prepare(
    "UPDATE listing_questions SET hidden_at = NULL, hidden_by = NULL WHERE id = ?"
  ).bind(questionId).run();
  return { ok: true, id: questionId, hidden: false, public_write: !!row.answer };
};

export const checkQuestionReport = (row, reporterId) => {
  if (!row || row.deleted_at) return { ok: false, error: "Question not found", status: 404 };
  if (row.hidden_at) return { ok: false, error: "This question was already hidden", status: 409 };
  if (reporterId && row.asker_id === reporterId) return { ok: false, error: "You can't report your own question", status: 400 };
  return { ok: true };
};
