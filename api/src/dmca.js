/**
 * DMCA copyright takedowns (17 U.S.C. 512): notices from rights holders (members or the public), an admin queue,
 * in-app notice to the seller, counter-notices (restore in 10-14 business days unless the claimant sues), and a repeat-infringer
 * policy (3 strikes in 2 years ends the account). Rules live in shared/dmca.js. Nothing here sends email.
 */
import {
  DMCA_AGENT, dmcaAgentRegistered, STRIKE_LIMIT, STRIKE_WINDOW_DAYS, strikeDecision, validateTakedown, validateCounter, counterWindow, extractLotRefs,
} from "../../shared/dmca.js";
import { verifyTurnstile, isQaRequest, isAppOriginRequest, TURNSTILE_ERROR } from "./abuse.js";

const DAY = 86400;
const newId = () => crypto.randomUUID();
const text = (s, max = 300) => String(s || "").replace(/\s+/g, " ").trim().slice(0, max);
const REPEAT_REASON = "Repeat copyright infringement";

const note = async (env, now, userId, { title, body, key }) => {
  if (!userId) return;
  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, type, title, body, link, entity_type, entity_id, event_key, created_at)
       VALUES (?, ?, 'safety_warning', ?, ?, '/copyright', 'user', ?, ?, ?)`
    ).bind(newId(), userId, text(title, 160), text(body, 500), userId, key, now).run();
  } catch (_e) { /* best-effort */ }
};

const hashIp = async (ip) => {
  try {
    const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("dmca:" + String(ip || "")));
    return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
  } catch (_e) { return null; }
};

// ------------------------------------------------------------------ filing

/** Store a notice and one row per named listing that exists. Returns { id, items }. */
export const fileNotice = async (env, now, { value, refs, userId, ip }) => {
  const id = newId();
  await env.DB.prepare(
    `INSERT INTO dmca_notices (id, source, submitter_user_id, claimant_name, claimant_company, claimant_address, claimant_phone, claimant_email, work, material, signature, status, ip_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
  ).bind(id, userId ? "member" : "public", userId || null, value.claimant_name, value.claimant_company || null, value.claimant_address, value.claimant_phone || null,
    value.claimant_email, value.work, value.material, value.signature, await hashIp(ip), now).run();
  let items = 0;
  for (const ref of refs) {
    const lot = await env.DB.prepare("SELECT id, seller_id, title FROM lots WHERE id = ? OR ? LIKE (id || '-%') ORDER BY length(id) DESC LIMIT 1").bind(ref, ref).first();
    if (!lot) continue;
    await env.DB.prepare("INSERT INTO dmca_items (id, notice_id, lot_id, seller_id, title, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)").bind(newId(), id, lot.id, lot.seller_id, text(lot.title, 160), now).run();
    items += 1;
  }
  return { id, items };
};

// ------------------------------------------------------------------ actions

const strikesOf = async (env, userId) => {
  const { results } = await env.DB.prepare("SELECT created_at AS at, reversed_at AS reversedAt FROM dmca_strikes WHERE user_id = ?").bind(userId).all();
  return results || [];
};

/** Take the listing down, record a strike, tell the seller, and end the account on the third strike. */
export const removeItem = async (env, now, itemId, adminId, adminNote) => {
  const item = await env.DB.prepare("SELECT * FROM dmca_items WHERE id = ?").bind(itemId).first();
  if (!item) return { status: 404, error: "Item not found" };
  if (item.status === "removed") return { status: 409, error: "Already removed" };
  const lot = await env.DB.prepare("SELECT id, seller_id, title, status, ends_at FROM lots WHERE id = ?").bind(item.lot_id).first();
  const seller = lot && lot.seller_id;
  let prev = null;
  if (lot && lot.status !== "sold" && lot.status !== "deleted") {
    prev = lot.status === "hidden" ? null : lot.status;
    await env.DB.prepare("UPDATE lots SET status = 'hidden', review_state = 'dmca', review_reason = ?, review_at = ?, review_prev_status = COALESCE(?, review_prev_status) WHERE id = ?")
      .bind("Removed after a copyright notice. You can send a counter-notice.", now, prev, lot.id).run();
  }
  let strikeId = null;
  let decision = { active: 0, action: "none" };
  if (seller) {
    strikeId = newId();
    await env.DB.prepare("INSERT INTO dmca_strikes (id, user_id, notice_id, item_id, created_at) VALUES (?, ?, ?, ?, ?)").bind(strikeId, seller, item.notice_id, item.id, now).run();
    decision = strikeDecision(await strikesOf(env, seller), now);
  }
  await env.DB.prepare("UPDATE dmca_items SET status = 'removed', removed_at = ?, strike_id = ?, prev_status = ? WHERE id = ?").bind(now, strikeId, prev, item.id).run();
  await env.DB.prepare("UPDATE dmca_notices SET status = 'actioned', reviewed_by = ?, reviewed_at = ?, admin_note = COALESCE(?, admin_note) WHERE id = ?").bind(adminId || null, now, adminNote ? text(adminNote, 500) : null, item.notice_id).run();
  const warn = decision.action === "final_warning" ? ` This is strike ${decision.active} of ${STRIKE_LIMIT}. One more and your account will be closed.`
    : decision.action === "warn" ? ` This is strike ${decision.active} of ${STRIKE_LIMIT}.` : "";
  if (seller) {
    await note(env, now, seller, {
      title: "A listing was removed after a copyright notice",
      body: `"${text(item.title, 70)}" was removed because someone says it uses their copyrighted work.${warn} If you think this was a mistake, send a counter-notice.`,
      key: `dmca_removed:${item.id}`,
    });
  }
  let terminated = false;
  if (seller && decision.action === "terminate") {
    const u = await env.DB.prepare("SELECT id, is_admin FROM users WHERE id = ?").bind(seller).first();
    if (u && !u.is_admin) {
      await env.DB.prepare("UPDATE users SET suspended_at = ?, suspend_reason = ?, suspended_by = ? WHERE id = ?").bind(now, REPEAT_REASON, adminId || null, seller).run();
      await env.DB.prepare("UPDATE lots SET review_prev_status = CASE WHEN status IN ('active','scheduled') THEN status ELSE review_prev_status END, status = 'hidden', review_state = CASE WHEN review_state = 'dmca' THEN 'dmca' ELSE 'removed' END, review_reason = COALESCE(review_reason, ?), review_at = COALESCE(review_at, ?) WHERE seller_id = ? AND status IN ('active','scheduled','hidden')")
        .bind("Account closed under Lot-ly's repeat-infringer policy", now, seller).run();
      terminated = true;
      await note(env, now, seller, { title: "Your account was closed", body: `Your account was closed under our repeat-infringer policy (${STRIKE_LIMIT} copyright strikes).`, key: `dmca_terminated:${seller}` });
    }
  }
  return { ok: true, strikes: decision.active, action: decision.action, terminated };
};

/** Put a removed listing back (counter-notice window passed, notice withdrawn or found mistaken) and undo its strike. */
export const restoreItem = async (env, now, itemId, why) => {
  const item = await env.DB.prepare("SELECT * FROM dmca_items WHERE id = ?").bind(itemId).first();
  if (!item || item.status !== "removed") return { status: 409, error: "That listing isn't removed" };
  const lot = await env.DB.prepare("SELECT id, seller_id, status, review_state, review_prev_status, review_at, ends_at FROM lots WHERE id = ?").bind(item.lot_id).first();
  if (lot && lot.status === "hidden" && lot.review_state === "dmca") {
    const back = lot.review_prev_status === "scheduled" ? "scheduled" : "active";
    await env.DB.prepare(
      `UPDATE lots SET status = ?, review_state = NULL, review_reason = NULL, review_prev_status = NULL, review_at = NULL,
         ends_at = CASE WHEN ends_at IS NOT NULL AND ends_at > 0 THEN ends_at + MAX(0, ? - COALESCE(review_at, ?)) ELSE ends_at END WHERE id = ?`
    ).bind(back, now, now, lot.id).run();
  }
  await env.DB.prepare("UPDATE dmca_items SET status = 'restored', restored_at = ? WHERE id = ?").bind(now, item.id).run();
  if (item.strike_id) await env.DB.prepare("UPDATE dmca_strikes SET reversed_at = ?, reversed_reason = ? WHERE id = ? AND reversed_at IS NULL").bind(now, text(why, 200), item.strike_id).run();
  if (lot && lot.seller_id) {
    await note(env, now, lot.seller_id, { title: "Your listing is back", body: `"${text(item.title, 70)}" has been put back. The copyright strike for it was removed.`, key: `dmca_restored:${item.id}` });
    // Reopen an account that was closed only because of the strike count.
    const u = await env.DB.prepare("SELECT suspend_reason FROM users WHERE id = ? AND suspended_at IS NOT NULL").bind(lot.seller_id).first();
    if (u && u.suspend_reason === REPEAT_REASON && strikeDecision(await strikesOf(env, lot.seller_id), now).action !== "terminate") {
      await env.DB.prepare("UPDATE users SET suspended_at = NULL, suspend_reason = NULL, suspended_by = NULL WHERE id = ?").bind(lot.seller_id).run();
    }
  }
  return { ok: true };
};

/** Cron: counter-notices that reached 14 business days without the claimant telling us they sued put the listing back. */
export const sweepDmca = async (env, now) => {
  const { results } = await env.DB.prepare("SELECT id, item_id FROM dmca_counters WHERE status IN ('received', 'forwarded') AND restore_by <= ? LIMIT 20").bind(now).all();
  let n = 0;
  for (const c of results || []) {
    const r = await restoreItem(env, now, c.item_id, "Counter-notice period ended");
    await env.DB.prepare("UPDATE dmca_counters SET status = 'restored', resolved_at = ?, admin_note = COALESCE(admin_note, 'Restored automatically after 14 business days') WHERE id = ?").bind(now, c.id).run();
    if (r.ok) n += 1;
  }
  return n;
};

// ------------------------------------------------------------------ reads

export const mineView = async (env, now, userId) => {
  const { results } = await env.DB.prepare(
    `SELECT i.id AS item_id, i.title, i.status, i.removed_at, i.restored_at, i.lot_id, n.claimant_name, n.claimant_company, n.created_at AS notice_at,
            c.id AS counter_id, c.status AS counter_status, c.restore_after, c.restore_by
       FROM dmca_items i JOIN dmca_notices n ON n.id = i.notice_id LEFT JOIN dmca_counters c ON c.item_id = i.id
      WHERE i.seller_id = ? AND i.status IN ('removed', 'restored') ORDER BY i.removed_at DESC LIMIT 50`
  ).bind(userId).all();
  const d = strikeDecision(await strikesOf(env, userId), now);
  return {
    strikes: d.active, strike_limit: STRIKE_LIMIT, strike_window_days: STRIKE_WINDOW_DAYS,
    items: (results || []).map((r) => ({
      item_id: r.item_id, lot_id: r.lot_id, title: r.title, status: r.status, removed_at: r.removed_at, restored_at: r.restored_at,
      claimant: r.claimant_company || r.claimant_name, counter: r.counter_id ? { status: r.counter_status, restore_after: r.restore_after, restore_by: r.restore_by } : null,
    })),
  };
};

export const adminQueue = async (env, now, status = "open") => {
  const where = status === "all" ? "" : status === "counter" ? "WHERE n.id IN (SELECT notice_id FROM dmca_counters WHERE status IN ('received','forwarded','court_action'))" : "WHERE n.status = 'open'";
  const { results: notices } = await env.DB.prepare(
    `SELECT n.* FROM dmca_notices n ${where} ORDER BY n.created_at DESC LIMIT 100`
  ).all();
  const out = [];
  for (const n of notices || []) {
    const { results: items } = await env.DB.prepare(
      `SELECT i.*, u.name AS seller_name, u.username AS seller_username FROM dmca_items i LEFT JOIN users u ON u.id = i.seller_id WHERE i.notice_id = ? ORDER BY i.created_at ASC`
    ).bind(n.id).all();
    const rows = [];
    for (const i of items || []) {
      const c = await env.DB.prepare("SELECT * FROM dmca_counters WHERE item_id = ?").bind(i.id).first();
      const d = i.seller_id ? strikeDecision(await strikesOf(env, i.seller_id), now) : { active: 0 };
      rows.push({
        id: i.id, lot_id: i.lot_id, title: i.title, status: i.status, removed_at: i.removed_at, seller_id: i.seller_id, seller_name: i.seller_name || i.seller_username || "Seller", seller_strikes: d.active,
        counter: c ? { id: c.id, status: c.status, name: c.name, address: c.address, phone: c.phone, email: c.email, statement: c.statement, signature: c.signature, restore_after: c.restore_after, restore_by: c.restore_by, forwarded_at: c.forwarded_at, created_at: c.created_at } : null,
      });
    }
    out.push({
      id: n.id, source: n.source, status: n.status, created_at: n.created_at,
      claimant: { name: n.claimant_name, company: n.claimant_company, address: n.claimant_address, phone: n.claimant_phone, email: n.claimant_email },
      work: n.work, material: n.material, signature: n.signature, admin_note: n.admin_note, items: rows,
    });
  }
  const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM dmca_counters WHERE status IN ('received','forwarded')").first();
  const o = await env.DB.prepare("SELECT COUNT(*) AS n FROM dmca_notices WHERE status = 'open'").first();
  return { notices: out, open: Number(o && o.n) || 0, counters_waiting: Number(c && c.n) || 0, agent: { status: dmcaAgentRegistered() ? "registered" : DMCA_AGENT.status, registration_number: DMCA_AGENT.registrationNumber } };
};

// ------------------------------------------------------------------ routes

export const handleDmcaRoutes = async ({ path, request, env, now, userIdFromRequest, isAdmin, json, rateAllow, clientIp }) => {
  if (!path.startsWith("/api/dmca/") && !path.startsWith("/api/admin/dmca")) return null;
  const method = request.method;

  if (path === "/api/dmca/notice" && method === "POST") {
    const uid = await userIdFromRequest();
    const ip = clientIp || "unknown";
    if (rateAllow && !(await rateAllow(env, uid ? `dmca:notice:u:${uid}` : `dmca:notice:ip:${ip}`, uid ? 10 : 5, 3600, now))) return json({ error: "Too many notices from here. Please wait a bit and try again." }, 429);
    const body = await request.json().catch(() => ({}));
    if (!uid && !isQaRequest(env, request)) {
      const t = await verifyTurnstile(env, body.turnstile_token, ip, fetch, { appOrigin: isAppOriginRequest(request) });
      if (!t.ok) return json({ error: TURNSTILE_ERROR, turnstile: true }, 400);
    }
    const v = validateTakedown(body);
    if (v.error) return json({ error: v.error }, 400);
    const r = await fileNotice(env, now, { value: v.value, refs: v.refs, userId: uid, ip });
    return json({ ok: true, id: r.id, listings_found: r.items, message: r.items ? "We received your notice and will review it." : "We received your notice. We couldn't match the links to listings on Lot-ly, so please check them. We'll still review it." }, 201);
  }
  if (path === "/api/dmca/mine" && method === "GET") {
    const uid = await userIdFromRequest();
    if (!uid) return json({ error: "Sign in" }, 401);
    return json(await mineView(env, now, uid));
  }
  if (path === "/api/dmca/counter" && method === "POST") {
    const uid = await userIdFromRequest();
    if (!uid) return json({ error: "Sign in" }, 401);
    if (rateAllow && !(await rateAllow(env, `dmca:counter:${uid}`, 10, 3600, now))) return json({ error: "Too many tries. Please wait a bit." }, 429);
    const body = await request.json().catch(() => ({}));
    const item = await env.DB.prepare("SELECT * FROM dmca_items WHERE id = ? AND seller_id = ?").bind(String(body.item_id || ""), uid).first();
    if (!item) return json({ error: "Listing not found" }, 404);
    if (item.status !== "removed") return json({ error: "That listing isn't removed." }, 409);
    const v = validateCounter(body);
    if (v.error) return json({ error: v.error }, 400);
    const w = counterWindow(now);
    try {
      await env.DB.prepare(
        `INSERT INTO dmca_counters (id, item_id, notice_id, seller_id, name, address, phone, email, statement, signature, status, restore_after, restore_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', ?, ?, ?)`
      ).bind(newId(), item.id, item.notice_id, uid, v.value.name, v.value.address, v.value.phone, v.value.email || null, v.value.statement || null, v.value.signature, w.restoreAfter, w.restoreBy, now).run();
    } catch (_e) { return json({ error: "You already sent a counter-notice for this listing." }, 409); }
    return json({ ok: true, restore_after: w.restoreAfter, restore_by: w.restoreBy }, 201);
  }

  if (path.startsWith("/api/admin/dmca")) {
    const uid = await userIdFromRequest();
    if (!uid) return json({ error: "Sign in" }, 401);
    if (!(await isAdmin(uid))) return json({ error: "Admin only" }, 403);
    if (path === "/api/admin/dmca" && method === "GET") {
      const url = new URL(request.url);
      const s = url.searchParams.get("status");
      return json(await adminQueue(env, now, s === "all" ? "all" : s === "counter" ? "counter" : "open"));
    }
    let m = path.match(/^\/api\/admin\/dmca\/items\/([^/]+)\/(remove|reject)$/);
    if (m && method === "POST") {
      const body = await request.json().catch(() => ({}));
      const id = decodeURIComponent(m[1]);
      if (m[2] === "remove") {
        const r = await removeItem(env, now, id, uid, body.note);
        if (r.error) return json({ error: r.error }, r.status || 400);
        return json(r);
      }
      const item = await env.DB.prepare("SELECT notice_id FROM dmca_items WHERE id = ? AND status = 'open'").bind(id).first();
      if (!item) return json({ error: "Item not found" }, 404);
      await env.DB.prepare("UPDATE dmca_items SET status = 'rejected' WHERE id = ?").bind(id).run();
      const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM dmca_items WHERE notice_id = ? AND status = 'open'").bind(item.notice_id).first();
      if (!Number(left && left.n)) await env.DB.prepare("UPDATE dmca_notices SET status = CASE WHEN status = 'open' THEN 'rejected' ELSE status END, reviewed_by = ?, reviewed_at = ?, admin_note = COALESCE(?, admin_note) WHERE id = ?").bind(uid, now, body.note ? text(body.note, 500) : null, item.notice_id).run();
      return json({ ok: true });
    }
    m = path.match(/^\/api\/admin\/dmca\/notices\/([^/]+)\/(reject|withdraw)$/);
    if (m && method === "POST") {
      const body = await request.json().catch(() => ({}));
      const id = decodeURIComponent(m[1]);
      const n = await env.DB.prepare("SELECT id FROM dmca_notices WHERE id = ?").bind(id).first();
      if (!n) return json({ error: "Notice not found" }, 404);
      const status = m[2] === "withdraw" ? "withdrawn" : "rejected";
      await env.DB.prepare("UPDATE dmca_items SET status = 'rejected' WHERE notice_id = ? AND status = 'open'").bind(id).run();
      if (status === "withdrawn") {
        const { results } = await env.DB.prepare("SELECT id FROM dmca_items WHERE notice_id = ? AND status = 'removed'").bind(id).all();
        for (const i of results || []) await restoreItem(env, now, i.id, "Notice withdrawn");
      }
      await env.DB.prepare("UPDATE dmca_notices SET status = ?, reviewed_by = ?, reviewed_at = ?, admin_note = COALESCE(?, admin_note) WHERE id = ?").bind(status, uid, now, body.note ? text(body.note, 500) : null, id).run();
      return json({ ok: true });
    }
    m = path.match(/^\/api\/admin\/dmca\/counters\/([^/]+)\/(forward|court|restore|reject)$/);
    if (m && method === "POST") {
      const body = await request.json().catch(() => ({}));
      const c = await env.DB.prepare("SELECT * FROM dmca_counters WHERE id = ?").bind(decodeURIComponent(m[1])).first();
      if (!c) return json({ error: "Counter-notice not found" }, 404);
      const adminNote = body.note ? text(body.note, 500) : null;
      if (m[2] === "forward") {
        await env.DB.prepare("UPDATE dmca_counters SET status = 'forwarded', forwarded_at = ?, admin_note = COALESCE(?, admin_note) WHERE id = ? AND status = 'received'").bind(now, adminNote, c.id).run();
        return json({ ok: true });
      }
      if (m[2] === "court") {
        await env.DB.prepare("UPDATE dmca_counters SET status = 'court_action', resolved_at = ?, admin_note = COALESCE(?, admin_note) WHERE id = ?").bind(now, adminNote, c.id).run();
        return json({ ok: true });
      }
      if (m[2] === "reject") {
        await env.DB.prepare("UPDATE dmca_counters SET status = 'rejected', resolved_at = ?, admin_note = COALESCE(?, admin_note) WHERE id = ?").bind(now, adminNote, c.id).run();
        return json({ ok: true });
      }
      if (now < c.restore_after) return json({ error: "The law asks us to wait at least 10 business days after the counter-notice before putting the listing back.", restore_after: c.restore_after }, 409);
      const r = await restoreItem(env, now, c.item_id, "Counter-notice");
      if (r.error) return json({ error: r.error }, r.status || 400);
      await env.DB.prepare("UPDATE dmca_counters SET status = 'restored', resolved_at = ?, admin_note = COALESCE(?, admin_note) WHERE id = ?").bind(now, adminNote, c.id).run();
      return json({ ok: true });
    }
    m = path.match(/^\/api\/admin\/dmca\/items\/([^/]+)\/restore$/);
    if (m && method === "POST") {
      const r = await restoreItem(env, now, decodeURIComponent(m[1]), "Restored by an admin");
      if (r.error) return json({ error: r.error }, r.status || 400);
      return json(r);
    }
  }
  return json({ error: "Not found" }, 404);
};
