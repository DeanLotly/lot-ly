// Admin-only helpers for the end-to-end regression suite (e2e/).
//
// Everything here is limited to throwaway accounts whose address matches
// qa-e2e-<label>-<run>@lot-ly.test (a reserved .test domain that can never receive mail).
// Real members are never touched, and nothing here sends an email.

const EMAIL_RE = /^qa-e2e-[a-z0-9]+(?:-[a-z0-9]+)*@lot-ly\.test$/;
const RUN_RE = /^[a-z0-9]{1,24}$/;
const KEY_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpe?g|webp|gif)/gi;
const DAY = 86400;

export const isE2eEmail = (email) => EMAIL_RE.test(String(email || ""));
export const e2ePattern = (run) => (run && RUN_RE.test(run) ? `qa-e2e-%-${run}@lot-ly.test` : "qa-e2e-%@lot-ly.test");

const keysIn = (values) => {
  const out = new Set();
  for (const v of values) {
    if (!v) continue;
    const m = String(v).match(KEY_RE);
    if (m) for (const k of m) out.add(k);
  }
  return out;
};

/** Delete every qa-e2e account (optionally one run) with everything they own, including R2 images. */
export async function purgeE2eData(env, { run = "", keepUserId = "", staleBefore = 0 } = {}) {
  const like = e2ePattern(run);
  const staleSql = staleBefore ? " AND is_qa > 0 AND is_qa < ?" : "";
  const { results: found } = await env.DB.prepare(`SELECT id, email FROM users WHERE email LIKE ? ESCAPE '\\'${staleSql}`).bind(...(staleBefore ? [like, staleBefore] : [like])).all();
  const users = (found || []).filter((u) => isE2eEmail(u.email) && u.id !== keepUserId);
  const counts = { users: users.length };
  if (!users.length) return { ...counts, lots: 0, images: 0 };
  const U = `SELECT id FROM users WHERE email LIKE ? ESCAPE '\\'${keepUserId ? " AND id <> ?" : ""}${staleSql}`;
  const ub = [like, ...(keepUserId ? [keepUserId] : []), ...(staleBefore ? [staleBefore] : [])];
  const L = `SELECT id FROM lots WHERE seller_id IN (${U})`;
  const O = `SELECT id FROM orders WHERE buyer_id IN (${U}) OR seller_id IN (${U}) OR lot_id IN (${L})`;
  const ob = [...ub, ...ub, ...ub];
  const C = `SELECT id FROM claims WHERE buyer_id IN (${U}) OR seller_id IN (${U}) OR order_id IN (${O})`;
  const cb = [...ub, ...ub, ...ob];
  const T = `SELECT id FROM support_tickets WHERE user_id IN (${U})`;
  const lotCount = await env.DB.prepare(`SELECT COUNT(*) AS n FROM lots WHERE seller_id IN (${U})`).bind(...ub).first();

  // Collect R2 keys before the rows disappear.
  const keyRows = [];
  const grab = async (sql, binds) => {
    try { const { results } = await env.DB.prepare(sql).bind(...binds).all(); for (const r of results || []) keyRows.push(...Object.values(r)); } catch (_e) { /* optional */ }
  };
  await grab(`SELECT image_keys FROM lots WHERE seller_id IN (${U})`, ub);
  await grab(`SELECT image_key FROM messages WHERE from_user IN (${U}) OR to_user IN (${U})`, [...ub, ...ub]);
  await grab(`SELECT photo_urls FROM claims WHERE id IN (${C})`, cb);
  await grab(`SELECT photo_key FROM reviews WHERE reviewer_id IN (${U}) OR reviewee_id IN (${U})`, [...ub, ...ub]);
  await grab(`SELECT photo_key FROM support_tickets WHERE user_id IN (${U})`, ub);
  await grab(`SELECT photo_key FROM support_replies WHERE ticket_id IN (${T}) OR author_id IN (${U})`, [...ub, ...ub]);
  await grab(`SELECT avatar_key FROM users WHERE id IN (${U})`, ub);
  await grab(`SELECT image_keys FROM order_items WHERE order_id IN (${O})`, ob);
  await grab(`SELECT image_keys FROM offer_items WHERE offer_id IN (SELECT id FROM offers WHERE buyer_id IN (${U}) OR lot_id IN (${L}))`, [...ub, ...ub]);
  const keys = [...keysIn(keyRows)];

  const run1 = (sql, binds) => env.DB.prepare(sql).bind(...binds).run();
  const steps = [
    [`DELETE FROM moderation_audit WHERE admin_id IN (${U}) OR flag_id IN (SELECT id FROM moderation_flags WHERE user_id IN (${U}) OR subject_id IN (${U}) OR subject_id IN (${L}))`, [...ub, ...ub, ...ub, ...ub]],
    // Feature 47: reply removals and restores are audited against the review; clear those for test reviews.
    [`DELETE FROM moderation_audit WHERE target_type = 'review' AND target_id IN (SELECT id FROM reviews WHERE reviewer_id IN (${U}) OR reviewee_id IN (${U}))`, [...ub, ...ub]],
    [`DELETE FROM moderation_flags WHERE user_id IN (${U}) OR subject_id IN (${U}) OR subject_id IN (${L}) OR subject_id IN (SELECT id FROM messages WHERE from_user IN (${U}) OR to_user IN (${U}))`, [...ub, ...ub, ...ub, ...ub, ...ub]],
    [`DELETE FROM support_replies WHERE ticket_id IN (${T}) OR author_id IN (${U})`, [...ub, ...ub]],
    [`DELETE FROM support_tickets WHERE user_id IN (${U})`, ub],
    [`DELETE FROM help_feedback WHERE user_id IN (${U})`, ub],
    [`DELETE FROM claim_messages WHERE claim_id IN (${C}) OR user_id IN (${U})`, [...cb, ...ub]],
    [`DELETE FROM returns WHERE buyer_id IN (${U}) OR seller_id IN (${U}) OR order_id IN (${O})`, [...ub, ...ub, ...ob]],
    [`DELETE FROM claims WHERE id IN (${C})`, cb],
    [`DELETE FROM second_chance_offers WHERE seller_id IN (${U}) OR buyer_id IN (${U}) OR lot_id IN (${L})`, [...ub, ...ub, ...ub]],
    [`DELETE FROM buyer_strikes WHERE buyer_id IN (${U}) OR seller_id IN (${U}) OR order_id IN (${O}) OR lot_id IN (${L})`, [...ub, ...ub, ...ob, ...ub]],
    [`DELETE FROM shipment_events WHERE order_id IN (${O})`, ob],
    [`DELETE FROM reviews WHERE reviewer_id IN (${U}) OR reviewee_id IN (${U}) OR order_id IN (${O})`, [...ub, ...ub, ...ob]],
    [`DELETE FROM wallet_transactions WHERE user_id IN (${U}) OR order_id IN (${O})`, [...ub, ...ob]],
    [`DELETE FROM order_items WHERE order_id IN (${O})`, ob],
    [`DELETE FROM orders WHERE id IN (${O})`, ob],
    [`DELETE FROM offer_items WHERE offer_id IN (SELECT id FROM offers WHERE buyer_id IN (${U}) OR lot_id IN (${L}))`, [...ub, ...ub]],
    [`DELETE FROM offers WHERE buyer_id IN (${U}) OR lot_id IN (${L})`, [...ub, ...ub]],
    [`DELETE FROM notifications WHERE user_id IN (${U})`, ub],
    [`DELETE FROM spotlight_ledger WHERE user_id IN (${U})`, ub],
    [`DELETE FROM conversation_state WHERE user_id IN (${U}) OR other_id IN (${U})`, [...ub, ...ub]],
    [`DELETE FROM messages WHERE from_user IN (${U}) OR to_user IN (${U}) OR lot_id IN (${L})`, [...ub, ...ub, ...ub]],
    [`DELETE FROM reports WHERE reporter_id IN (${U}) OR subject_id IN (${U}) OR subject_id IN (${L})`, [...ub, ...ub, ...ub]],
    [`DELETE FROM follower_listing_notices WHERE follower_id IN (${U}) OR seller_id IN (${U})`, [...ub, ...ub]],
    [`DELETE FROM favorites WHERE user_id IN (${U}) OR lot_id IN (${L})`, [...ub, ...ub]],
    [`DELETE FROM follows WHERE follower_id IN (${U}) OR seller_id IN (${U})`, [...ub, ...ub]],
    [`DELETE FROM recent_views WHERE user_id IN (${U}) OR lot_id IN (${L})`, [...ub, ...ub]],
    [`DELETE FROM analytics_events WHERE lot_id IN (${L})`, ub],
    [`DELETE FROM recent_searches WHERE user_id IN (${U})`, ub],
    [`DELETE FROM saved_searches WHERE user_id IN (${U})`, ub],
    [`DELETE FROM saved_search_hits WHERE user_id IN (${U})`, ub],
    [`DELETE FROM blocks WHERE blocker_id IN (${U}) OR blocked_id IN (${U})`, [...ub, ...ub]],
    [`DELETE FROM auction_maxes WHERE bidder_id IN (${U}) OR lot_id IN (${L})`, [...ub, ...ub]],
    [`DELETE FROM bids WHERE bidder_id IN (${U}) OR lot_id IN (${L})`, [...ub, ...ub]],
    [`DELETE FROM feed_prefs WHERE user_id IN (${U})`, ub],
    [`DELETE FROM email_prefs WHERE user_id IN (${U})`, ub],
    [`DELETE FROM notification_prefs WHERE user_id IN (${U})`, ub],
    [`DELETE FROM email_log WHERE user_id IN (${U})`, ub],
    [`DELETE FROM addresses WHERE user_id IN (${U})`, ub],
    [`DELETE FROM shipping_presets WHERE user_id IN (${U})`, ub],
    [`DELETE FROM auth_tokens WHERE user_id IN (${U})`, ub],
    [`DELETE FROM sessions WHERE user_id IN (${U})`, ub],
    [`DELETE FROM reservations WHERE lot_id IN (${L}) OR buyer_id IN (${U})`, [...ub, ...ub]],
    [`DELETE FROM lot_variants WHERE lot_id IN (${L})`, ub],
    [`DELETE FROM listing_guard_blocks WHERE user_id IN (${U})`, ub],
    [`DELETE FROM lots WHERE seller_id IN (${U})`, ub],
  ];
  for (const [sql, binds] of steps) await run1(sql, binds);

  // Rate-limit buckets are keyed by user id; drop the ones for these accounts.
  for (const u of users) {
    try { await env.DB.prepare("DELETE FROM rate_limits WHERE key LIKE ?").bind("%" + u.id + "%").run(); } catch (_e) { /* optional */ }
  }
  let images = 0;
  for (let i = 0; i < keys.length; i += 40) {
    const chunk = keys.slice(i, i + 40);
    try { await env.DB.prepare(`DELETE FROM image_meta WHERE key IN (${chunk.map(() => "?").join(",")})`).bind(...chunk).run(); } catch (_e) { /* optional */ }
    try { await env.IMAGES.delete(chunk); images += chunk.length; } catch (_e) { /* best effort */ }
  }
  await run1(`DELETE FROM users WHERE id IN (${U})`, ub);
  return { users: users.length, lots: (lotCount && lotCount.n) || 0, images };
}

/** Safety net for an interrupted run: QA accounts older than `maxAgeSeconds` are deleted (they are already hidden from the public). */
export async function purgeStaleQa(env, now, maxAgeSeconds = 4 * 3600) {
  const due = await env.DB.prepare("SELECT 1 AS x FROM users WHERE is_qa > 0 AND is_qa < ? LIMIT 1").bind(now - maxAgeSeconds).first();
  if (!due) return null;
  return purgeE2eData(env, { staleBefore: now - maxAgeSeconds });
}

/** Counts used to prove a clean run left nothing behind. */
export async function e2eStatus(env, excludeId = "") {
  const like = e2ePattern("");
  const q = async (sql, binds = [like, excludeId]) => ((await env.DB.prepare(sql).bind(...binds).first()) || {}).n || 0;
  const U = "SELECT id FROM users WHERE email LIKE ? ESCAPE '\\' AND id <> ?";
  return {
    users: await q("SELECT COUNT(*) AS n FROM users WHERE email LIKE ? ESCAPE '\\' AND id <> ?"),
    lots: await q(`SELECT COUNT(*) AS n FROM lots WHERE seller_id IN (${U})`),
    orders: await q(`SELECT COUNT(*) AS n FROM orders WHERE buyer_id IN (${U}) OR seller_id IN (${U})`, [like, excludeId, like, excludeId]),
    email_log: await q(`SELECT COUNT(*) AS n FROM email_log WHERE user_id IN (${U})`),
  };
}

export async function handleE2eRoutes({ path, request, env, now, userIdFromRequest, isAdmin, json, deps }) {
  if (!path.startsWith("/api/admin/e2e/")) return null;
  const userId = await userIdFromRequest();
  if (!userId) return json({ error: "Sign in" }, 401);
  if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);

  if (path === "/api/admin/e2e/status" && request.method === "GET") {
    return json({ status: await e2eStatus(env, userId) });
  }

  if (path === "/api/admin/e2e/seed-user" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const email = String(body.email || "").trim().toLowerCase();
    if (!isE2eEmail(email)) return json({ error: "Only qa-e2e-*@lot-ly.test addresses can be seeded" }, 400);
    const password = String(body.password || "");
    if (password.length < 10) return json({ error: "Password must be at least 10 characters" }, 400);
    const name = String(body.name || "QA E2E").trim().slice(0, 80);
    const existing = await env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    if (existing) return json({ error: "Already seeded" }, 409);
    const id = crypto.randomUUID();
    const username = await deps.allocateUsername(env, { name, email, id });
    const age = Math.max(0, Math.min(90, Number(body.age_days) || 40));
    const created = body.fresh ? now : now - age * DAY;
    await env.DB.prepare(
      "INSERT INTO users (id, email, password_hash, name, username, created_at, email_verified_at, is_qa) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, email, await deps.hashPassword(password), name, username, created, body.fresh ? null : now, now).run();
    // Feature 67: seeded sellers are new sellers (price cap, 5-day hold) unless the test asks for the limits to be lifted.
    if (body.limits_lifted) await env.DB.prepare("UPDATE users SET seller_limits_lifted = 1 WHERE id = ?").bind(id).run();
    if (body.balance_cents) {
      await env.DB.prepare("UPDATE users SET balance = ? WHERE id = ?").bind(Math.max(0, Math.min(500000, Math.round(Number(body.balance_cents)))), id).run();
    }
    const session = await deps.createSession(env, now, id, request);
    return json({ id, email, username, token: session.token }, 201);
  }

  // Feature 43: production can't wait three days for an unpaid checkout or an auction clock, so the suite ages its own rows.
  // Only rows that belong to qa-e2e accounts can be touched.
  if (path === "/api/admin/e2e/age" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const owned = async (...ids) => {
      for (const id of ids) {
        const u = id ? await env.DB.prepare("SELECT email FROM users WHERE id = ?").bind(id).first() : null;
        if (!u || !isE2eEmail(u.email)) return false;
      }
      return true;
    };
    if (body.lot_id) {
      const lot = await env.DB.prepare("SELECT id, seller_id, listing_type FROM lots WHERE id = ?").bind(String(body.lot_id)).first();
      if (!lot || !(await owned(lot.seller_id))) return json({ error: "Not an e2e listing" }, 404);
      if (lot.listing_type === "fixed") return json({ error: "Only auctions have a clock" }, 400);
      await env.DB.prepare("UPDATE lots SET ends_at = ?, original_ends_at = ? WHERE id = ? AND status = 'active'").bind(now - 60, now - 60, lot.id).run();
      await deps.closeAuctions(env, now);
    }
    if (body.order_id) {
      const o = await env.DB.prepare("SELECT id, buyer_id, seller_id, status FROM orders WHERE id = ?").bind(String(body.order_id)).first();
      if (!o || !(await owned(o.buyer_id, o.seller_id))) return json({ error: "Not an e2e order" }, 404);
      const shift = Math.max(0, Math.min(30 * DAY, Math.round(Number(body.seconds) || 0)));
      if (shift) await env.DB.prepare("UPDATE orders SET created_at = created_at - ?, checkout_due_at = CASE WHEN checkout_due_at IS NULL THEN NULL ELSE checkout_due_at - ? END WHERE id = ? AND status = 'awaiting_checkout'").bind(shift, shift, o.id).run();
    }
    // Feature 67: move a delivered order's delivery time back, so the 2-day and 5-day auto-confirm can be checked without waiting.
    if (body.order_id && body.delivered_seconds) {
      const back = Math.max(0, Math.min(30 * DAY, Math.round(Number(body.delivered_seconds) || 0)));
      if (back && (await owned(...(await env.DB.prepare("SELECT buyer_id, seller_id FROM orders WHERE id = ?").bind(String(body.order_id)).first().then((r) => (r ? [r.buyer_id, r.seller_id] : [null])))))) {
        await env.DB.prepare("UPDATE orders SET delivered_at = CASE WHEN delivered_at IS NULL THEN NULL ELSE delivered_at - ? END, picked_up_at = CASE WHEN picked_up_at IS NULL THEN NULL ELSE picked_up_at - ? END WHERE id = ? AND status IN ('delivered', 'picked_up')").bind(back, back, String(body.order_id)).run();
      }
    }
    // Feature 45: end a vacation on its return date without waiting for the cron (the sweep below runs the same code).
    if (body.vacation_user_id) {
      if (!(await owned(String(body.vacation_user_id)))) return json({ error: "Not an e2e user" }, 404);
      await env.DB.prepare("UPDATE users SET vacation_until = ? WHERE id = ? AND vacation_mode = 1 AND vacation_until IS NOT NULL").bind(now - 1, String(body.vacation_user_id)).run();
    }
    if (body.offer_id) {
      const so = await env.DB.prepare("SELECT id, seller_id, buyer_id FROM second_chance_offers WHERE id = ?").bind(String(body.offer_id)).first();
      if (!so || !(await owned(so.seller_id, so.buyer_id))) return json({ error: "Not an e2e offer" }, 404);
      await env.DB.prepare("UPDATE second_chance_offers SET expires_at = ? WHERE id = ? AND status = 'pending'").bind(now - 1, so.id).run();
    }
    // Two-step offers: the suite can't wait 24 hours, so it moves one accepted offer's deadline into the past.
    if (body.hold_offer_id) {
      const ho = await env.DB.prepare("SELECT o.id, o.buyer_id, l.seller_id FROM offers o JOIN lots l ON l.id = o.lot_id WHERE o.id = ?").bind(String(body.hold_offer_id)).first();
      if (!ho || !(await owned(ho.seller_id, ho.buyer_id))) return json({ error: "Not an e2e offer" }, 404);
      await env.DB.prepare("UPDATE offers SET expires_at = ? WHERE id = ? AND status = 'accepted' AND two_step = 1 AND bought_at IS NULL").bind(now - 1, ho.id).run();
    }
    const swept = body.sweep === false ? null : await deps.sweeps(env, now);
    return json({ ok: true, swept });
  }

  if (path === "/api/admin/e2e/cleanup" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const run = body.run ? String(body.run).toLowerCase() : "";
    if (body.run && !RUN_RE.test(run)) return json({ error: "Bad run id" }, 400);
    const result = await purgeE2eData(env, { run, keepUserId: body.include_self ? "" : userId });
    return json({ ok: true, ...result, status: await e2eStatus(env, body.include_self ? "" : userId) });
  }
  return json({ error: "Not found" }, 404);
}
