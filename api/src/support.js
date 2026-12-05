import { SUPPORT_STATUSES, SUPPORT_TOPICS, helpArticleBySlug } from "../../shared/help.js";

const TICKET_BODY_MAX = 5000;
const REPLY_BODY_MAX = 5000;

const shapeTicket = (row, replies) => {
  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    user_name: row.user_name || null,
    topic: row.topic,
    order_id: row.order_id || null,
    order_title: row.order_title || null,
    body: row.body,
    photo_key: row.photo_key || null,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
    reply_count: Number(row.reply_count || (replies ? replies.length : 0)),
    replies: replies || undefined,
  };
};

const cleanBody = (raw, max) => String(raw || "").trim().slice(0, max);

export async function handleSupportRoutes({ path, request, env, now, userIdFromRequest, isAdmin, rateAllow, json, clientIp, notify }) {
  if (!path.startsWith("/api/help") && !path.startsWith("/api/support") && !path.startsWith("/api/admin/tickets")) return null;

  if (path === "/api/help/feedback" && request.method === "POST") {
    if (!(await rateAllow(env, `helpfeedback:ip:${clientIp}`, 40, 3600, now))) return json({ error: "Too many attempts. Try again later." }, 429);
    const userId = await userIdFromRequest();
    const body = await request.json().catch(() => ({}));
    const slug = String(body.article || body.slug || "").trim();
    const article = helpArticleBySlug(slug);
    if (!article) return json({ error: "Article not found" }, 404);
    const helpful = body.helpful === true || body.helpful === 1 || body.helpful === "1" || body.helpful === "yes";
    const flag = helpful ? 1 : 0;
    if (userId) {
      const existing = await env.DB.prepare("SELECT id FROM help_feedback WHERE user_id = ? AND article = ?").bind(userId, slug).first();
      if (existing) {
        await env.DB.prepare("UPDATE help_feedback SET helpful = ?, created_at = ? WHERE id = ?").bind(flag, now, existing.id).run();
        return json({ ok: true, helpful, updated: true });
      }
    }
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO help_feedback (id, article, helpful, user_id, ip, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(id, slug, flag, userId || null, clientIp || null, now).run();
    return json({ ok: true, helpful }, 201);
  }

  if (path === "/api/support/tickets" && request.method === "GET") {
    const userId = await userIdFromRequest();
    if (!userId) return json({ error: "Sign in" }, 401);
    const { results } = await env.DB.prepare(
      `SELECT t.*, o.id AS order_join_id,
        CASE WHEN o.id IS NOT NULL THEN COALESCE(l.title, 'Order') ELSE NULL END AS order_title,
        (SELECT COUNT(*) FROM support_replies r WHERE r.ticket_id = t.id) AS reply_count
       FROM support_tickets t
       LEFT JOIN orders o ON o.id = t.order_id
       LEFT JOIN lots l ON l.id = o.lot_id
       WHERE t.user_id = ?
       ORDER BY t.updated_at DESC
       LIMIT 100`
    ).bind(userId).all();
    return json({ tickets: (results || []).map((row) => shapeTicket(row)) });
  }

  if (path === "/api/support/tickets" && request.method === "POST") {
    const userId = await userIdFromRequest();
    if (!userId) return json({ error: "Sign in to contact support" }, 401);
    if (!(await rateAllow(env, `supportticket:user:${userId}`, 5, 3600, now))) return json({ error: "Too many support requests. Try again in an hour." }, 429);
    const body = await request.json().catch(() => ({}));
    const topic = SUPPORT_TOPICS.includes(body.topic) ? body.topic : null;
    if (!topic) return json({ error: "Choose a topic" }, 400);
    const text = cleanBody(body.body || body.message, TICKET_BODY_MAX);
    if (text.length < 10) return json({ error: "Please describe what you need help with (at least 10 characters)." }, 400);
    let orderId = body.order_id ? String(body.order_id).trim() : null;
    if (orderId) {
      const order = await env.DB.prepare("SELECT id FROM orders WHERE id = ? AND (buyer_id = ? OR seller_id = ?)").bind(orderId, userId, userId).first();
      if (!order) return json({ error: "Order not found" }, 404);
    } else orderId = null;
    const photoKey = body.photo_key ? String(body.photo_key).trim().slice(0, 200) : null;
    const id = crypto.randomUUID();
    await env.DB.prepare(
      `INSERT INTO support_tickets (id, user_id, topic, order_id, body, photo_key, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)`
    ).bind(id, userId, topic, orderId, text, photoKey, now, now).run();
    const row = await env.DB.prepare("SELECT * FROM support_tickets WHERE id = ?").bind(id).first();
    return json({ ticket: shapeTicket(row, []) }, 201);
  }

  const ticketMatch = path.match(/^\/api\/support\/tickets\/([0-9a-f-]{36})$/i);
  const ticketReplyMatch = path.match(/^\/api\/support\/tickets\/([0-9a-f-]{36})\/replies$/i);
  const adminTicketMatch = path.match(/^\/api\/admin\/tickets\/([0-9a-f-]{36})$/i);
  const adminReplyMatch = path.match(/^\/api\/admin\/tickets\/([0-9a-f-]{36})\/replies$/i);

  const loadTicket = async (id) => env.DB.prepare(
    `SELECT t.*, u.name AS user_name,
      CASE WHEN o.id IS NOT NULL THEN COALESCE(l.title, 'Order') ELSE NULL END AS order_title,
      (SELECT COUNT(*) FROM support_replies r WHERE r.ticket_id = t.id) AS reply_count
     FROM support_tickets t
     JOIN users u ON u.id = t.user_id
     LEFT JOIN orders o ON o.id = t.order_id
     LEFT JOIN lots l ON l.id = o.lot_id
     WHERE t.id = ?`
  ).bind(id).first();

  const loadReplies = async (id) => {
    const { results } = await env.DB.prepare(
      `SELECT r.*, u.name AS author_name
       FROM support_replies r
       JOIN users u ON u.id = r.author_id
       WHERE r.ticket_id = ?
       ORDER BY r.created_at ASC`
    ).bind(id).all();
    return (results || []).map((r) => ({
      id: r.id,
      ticket_id: r.ticket_id,
      author_id: r.author_id,
      author_name: r.author_name,
      is_staff: !!r.is_staff,
      body: r.body,
      photo_key: r.photo_key || null,
      created_at: r.created_at,
    }));
  };

  if (ticketMatch && request.method === "GET") {
    const userId = await userIdFromRequest();
    if (!userId) return json({ error: "Sign in" }, 401);
    const row = await loadTicket(ticketMatch[1]);
    if (!row) return json({ error: "Ticket not found" }, 404);
    const staff = await isAdmin(userId);
    if (row.user_id !== userId && !staff) return json({ error: "Ticket not found" }, 404);
    return json({ ticket: shapeTicket(row, await loadReplies(row.id)) });
  }

  if (ticketReplyMatch && request.method === "POST") {
    const userId = await userIdFromRequest();
    if (!userId) return json({ error: "Sign in" }, 401);
    if (!(await rateAllow(env, `supportreply:user:${userId}`, 20, 3600, now))) return json({ error: "Too many replies. Try again later." }, 429);
    const row = await loadTicket(ticketReplyMatch[1]);
    if (!row) return json({ error: "Ticket not found" }, 404);
    if (row.user_id !== userId) return json({ error: "Ticket not found" }, 404);
    if (row.status === "resolved") return json({ error: "This ticket is resolved. Open a new one if you still need help." }, 409);
    const body = await request.json().catch(() => ({}));
    const text = cleanBody(body.body || body.message, REPLY_BODY_MAX);
    if (text.length < 1) return json({ error: "Write a reply" }, 400);
    const photoKey = body.photo_key ? String(body.photo_key).trim().slice(0, 200) : null;
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO support_replies (id, ticket_id, author_id, is_staff, body, photo_key, created_at) VALUES (?, ?, ?, 0, ?, ?, ?)"
    ).bind(id, row.id, userId, text, photoKey, now).run();
    await env.DB.prepare("UPDATE support_tickets SET status = 'awaiting_staff', updated_at = ? WHERE id = ?").bind(now, row.id).run();
    const fresh = await loadTicket(row.id);
    return json({ ticket: shapeTicket(fresh, await loadReplies(row.id)) }, 201);
  }

  if (path === "/api/admin/tickets" && request.method === "GET") {
    const userId = await userIdFromRequest();
    if (!userId || !(await isAdmin(userId))) return json({ error: "Forbidden" }, 403);
    const url = new URL(request.url);
    const status = url.searchParams.get("status") || "";
    const q = String(url.searchParams.get("q") || "").trim();
    const clauses = [];
    const binds = [];
    if (status && SUPPORT_STATUSES.includes(status)) { clauses.push("t.status = ?"); binds.push(status); }
    if (q) { clauses.push("(t.topic LIKE ? OR t.body LIKE ? OR u.name LIKE ? OR u.email LIKE ?)"); binds.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
    const where = clauses.length ? "WHERE " + clauses.join(" AND ") : "";
    const { results } = await env.DB.prepare(
      `SELECT t.*, u.name AS user_name,
        CASE WHEN o.id IS NOT NULL THEN COALESCE(l.title, 'Order') ELSE NULL END AS order_title,
        (SELECT COUNT(*) FROM support_replies r WHERE r.ticket_id = t.id) AS reply_count
       FROM support_tickets t
       JOIN users u ON u.id = t.user_id
       LEFT JOIN orders o ON o.id = t.order_id
       LEFT JOIN lots l ON l.id = o.lot_id
       ${where}
       ORDER BY t.updated_at DESC
       LIMIT 200`
    ).bind(...binds).all();
    return json({ tickets: (results || []).map((row) => shapeTicket(row)) });
  }

  if (adminTicketMatch && request.method === "POST") {
    const userId = await userIdFromRequest();
    if (!userId || !(await isAdmin(userId))) return json({ error: "Forbidden" }, 403);
    const row = await loadTicket(adminTicketMatch[1]);
    if (!row) return json({ error: "Ticket not found" }, 404);
    const body = await request.json().catch(() => ({}));
    if (body.status && !SUPPORT_STATUSES.includes(body.status)) return json({ error: "Invalid status" }, 400);
    if (body.status) {
      await env.DB.prepare("UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?").bind(body.status, now, row.id).run();
    }
    const fresh = await loadTicket(row.id);
    return json({ ticket: shapeTicket(fresh, await loadReplies(row.id)) });
  }

  if (adminReplyMatch && request.method === "POST") {
    const userId = await userIdFromRequest();
    if (!userId || !(await isAdmin(userId))) return json({ error: "Forbidden" }, 403);
    const row = await loadTicket(adminReplyMatch[1]);
    if (!row) return json({ error: "Ticket not found" }, 404);
    const body = await request.json().catch(() => ({}));
    const text = cleanBody(body.body || body.message, REPLY_BODY_MAX);
    if (text.length < 1) return json({ error: "Write a reply" }, 400);
    const photoKey = body.photo_key ? String(body.photo_key).trim().slice(0, 200) : null;
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO support_replies (id, ticket_id, author_id, is_staff, body, photo_key, created_at) VALUES (?, ?, ?, 1, ?, ?, ?)"
    ).bind(id, row.id, userId, text, photoKey, now).run();
    const nextStatus = body.status && SUPPORT_STATUSES.includes(body.status) ? body.status : "awaiting_user";
    await env.DB.prepare("UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?").bind(nextStatus, now, row.id).run();
    await notify(env, now, {
      userId: row.user_id,
      actorId: userId,
      type: "support_reply",
      title: "A reply on your support ticket",
      body: `Lot-ly replied to your ${row.topic} ticket.`,
      link: `/account/support/${row.id}`,
      entityType: "support_ticket",
      entityId: row.id,
      eventKey: `support_reply:${id}`,
    });
    const fresh = await loadTicket(row.id);
    return json({ ticket: shapeTicket(fresh, await loadReplies(row.id)) }, 201);
  }

  if (adminTicketMatch && request.method === "GET") {
    const userId = await userIdFromRequest();
    if (!userId || !(await isAdmin(userId))) return json({ error: "Forbidden" }, 403);
    const row = await loadTicket(adminTicketMatch[1]);
    if (!row) return json({ error: "Ticket not found" }, 404);
    return json({ ticket: shapeTicket(row, await loadReplies(row.id)) });
  }

  return json({ error: "Not found" }, 404);
}
