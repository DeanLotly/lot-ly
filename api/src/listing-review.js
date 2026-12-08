// Listing review: the queue behind the banned-item and counterfeit checks.
// Pure matchers live in listing-guard.js; this file does the database side (flags, holds, removals, bans).
import { scanListingText, hasLuxuryBrand } from "./listing-guard.js";
import { insertFlag, writeAudit, PROHIBITED_HELP } from "./trust.js";
import { sellerStatus } from "./new-seller.js";

export const REPEAT_REMOVED = 2;          // this many removals in 90 days = repeat offender
export const REPEAT_REMOVED_DAYS = 90;
export const REPEAT_BLOCKS = 3;           // this many blocked publishes in 7 days = repeat offender
export const REPEAT_BLOCK_DAYS = 7;
export const NEW_SELLER_LUXURY = 3;       // a new seller with this many designer listings is flagged
export const REPORTS_TO_HOLD = 3;         // distinct reporters on one listing = held

const reasonText = (s, max = 300) => String(s || "").replace(/\s+/g, " ").trim().slice(0, max);

/** Log a blocked publish. Category and rule only, never the text. Best-effort. */
export const logGuardBlock = async (env, now, userId, hit) => {
  if (!userId || !hit) return;
  try {
    await env.DB.prepare("INSERT INTO listing_guard_blocks (id, user_id, category, rule, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), userId, hit.category || null, hit.rule || null, now).run();
  } catch (_e) { /* table arrives with migration 0067 */ }
};

/** Repeat offender: removed twice in 90 days, or blocked three times in a week. */
export const isRepeatOffender = async (env, userId, now) => {
  if (!userId) return false;
  try {
    const removed = await env.DB.prepare("SELECT COUNT(*) AS n FROM lots WHERE seller_id = ? AND review_state = 'removed' AND review_at >= ?").bind(userId, now - REPEAT_REMOVED_DAYS * 86400).first();
    if ((Number(removed && removed.n) || 0) >= REPEAT_REMOVED) return true;
    const blocks = await env.DB.prepare("SELECT COUNT(*) AS n FROM listing_guard_blocks WHERE user_id = ? AND created_at >= ?").bind(userId, now - REPEAT_BLOCK_DAYS * 86400).first();
    return (Number(blocks && blocks.n) || 0) >= REPEAT_BLOCKS;
  } catch (_e) { return false; }
};

/** Take a live listing off the shop until a person looks at it. Returns true when it was held. */
export const holdListing = async (env, now, lot, reason) => {
  if (!lot || !lot.id) return false;
  if (lot.status !== "active" && lot.status !== "scheduled") return false;
  const r = await env.DB.prepare(
    "UPDATE lots SET status = 'hidden', review_state = 'held', review_reason = ?, review_at = ?, review_prev_status = ? WHERE id = ? AND status IN ('active', 'scheduled')"
  ).bind(reasonText(reason), now, lot.status, lot.id).run();
  return !!(r && r.meta && r.meta.changes);
};

/**
 * After a listing goes live (create, publish, relist): queue it for review when the checks find something.
 * Soft hits and counterfeit-risk flags publish normally and wait in the queue. A repeat offender's listing is held instead.
 * Mutates `lot` (status, review fields) so the response matches what is stored.
 */
export const reviewNewListing = async (env, now, lot, _scan, sellerId) => {
  if (!lot || !lot.id) return null;
  if (lot.status === "draft") return null;                 // drafts are checked again when they are published
  const seller = sellerId || lot.seller_id;
  const scan = scanListingText(lot);
  const reasons = [];
  if (scan.soft) reasons.push(`Possible ${scan.soft.label} (matched "${scan.soft.match}")`);
  if (scan.hard && scan.hard.level === "soft") reasons.push(`Possible ${scan.hard.label}`);
  for (const r of scan.risks) reasons.push(r.reason);
  let signal = scan.risks.length ? "counterfeit_risk" : (scan.soft ? "prohibited_soft" : null);

  // A new seller with several designer listings.
  try {
    if (seller && hasLuxuryBrand(lot)) {
      const st = await sellerStatus(env, seller);
      if (st.is_new) {
        const { results } = await env.DB.prepare("SELECT id, title, brand, description FROM lots WHERE seller_id = ? AND status IN ('active', 'scheduled', 'hidden') ORDER BY created_at DESC LIMIT 60").bind(seller).all();
        const n = (results || []).filter((l) => l.id === lot.id || hasLuxuryBrand(l)).length;
        if (n >= NEW_SELLER_LUXURY) {
          reasons.push(`New seller with ${n} designer-brand listings`);
          signal = signal || "counterfeit_risk";
        }
      }
    }
  } catch (_e) { /* best-effort */ }

  const repeat = await isRepeatOffender(env, seller, now);
  if (!reasons.length && !repeat) return null;
  if (repeat) { reasons.push("Seller has earlier removed or blocked listings"); signal = signal || "repeat_offender"; }

  const flagId = await insertFlag(env, now, {
    kind: "listing", subjectType: "lot", subjectId: lot.id, userId: seller,
    signal, note: reasons.join(" · "), score: scan.score + (repeat ? 3 : 0), source: "auto",
  });
  if (repeat) {
    const held = await holdListing(env, now, lot, "Waiting for a Lot-ly review");
    if (held) {
      lot.status = "hidden"; lot.review_state = "held"; lot.review_reason = "Waiting for a Lot-ly review"; lot.review_at = now;
      await notifyHeld(env, now, lot, seller);
    }
  }
  return flagId;
};

const notifyHeld = async (env, now, lot, sellerId) => {
  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, type, title, body, link, entity_type, entity_id, event_key, created_at)
       VALUES (?, ?, 'safety_warning', ?, ?, ?, 'lot', ?, ?, ?)`
    ).bind(crypto.randomUUID(), sellerId, "Your listing is being reviewed",
      `"${reasonText(lot.title, 80)}" is paused while we take a quick look. You don't need to do anything. We'll let you know here.`,
      "/account/listings", lot.id, `listing_held:${lot.id}`, now).run();
  } catch (_e) { /* best-effort */ }
};

/** A listing report just landed: hold it when several different people reported it, or the seller is a repeat offender. */
export const afterListingReport = async (env, now, lotId) => {
  try {
    const lot = await env.DB.prepare("SELECT id, title, status, seller_id FROM lots WHERE id = ?").bind(lotId).first();
    if (!lot || (lot.status !== "active" && lot.status !== "scheduled")) return false;
    const n = await env.DB.prepare("SELECT COUNT(DISTINCT reporter_id) AS n FROM reports WHERE subject_type = 'listing' AND subject_id = ? AND status = 'open'").bind(lotId).first();
    const many = (Number(n && n.n) || 0) >= REPORTS_TO_HOLD;
    const repeat = await isRepeatOffender(env, lot.seller_id, now);
    if (!many && !repeat) return false;
    const held = await holdListing(env, now, lot, "Waiting for a Lot-ly review");
    if (held) await notifyHeld(env, now, lot, lot.seller_id);
    return held;
  } catch (_e) { return false; }
};

// ---------- Admin queue ----------
export const listReviewQueue = async (env, { status = "open", now }) => {
  const st = status === "all" ? null : "open";
  const sql = `SELECT f.id AS flag_id, f.status AS flag_status, f.signal, f.note, f.source, f.score, f.created_at AS flagged_at, f.report_id, f.review_note,
      l.id AS lot_id, l.title, l.brand, l.category, l.status AS lot_status, l.review_state, l.review_reason, l.listing_type, l.starting_bid, l.buy_now_cents, l.image_keys, l.created_at AS lot_created,
      u.id AS seller_id, u.name AS seller_name, u.username AS seller_username, u.created_at AS seller_since, u.suspended_at,
      (SELECT COUNT(*) FROM orders o WHERE o.seller_id = u.id AND o.status = 'confirmed') AS seller_sales,
      (SELECT COUNT(*) FROM lots x WHERE x.seller_id = u.id AND x.review_state = 'removed') AS seller_removed,
      (SELECT COUNT(DISTINCT r.reporter_id) FROM reports r WHERE r.subject_type = 'listing' AND r.subject_id = l.id AND r.status = 'open') AS open_reporters
    FROM moderation_flags f
    JOIN lots l ON l.id = f.subject_id
    LEFT JOIN users u ON u.id = l.seller_id
    WHERE f.subject_type = 'lot' ${st ? "AND f.status = 'open'" : ""}
    ORDER BY (f.status = 'open') DESC, f.created_at DESC LIMIT 100`;
  const { results } = await env.DB.prepare(sql).all();
  return (results || []).map((r) => {
    const reasons = String(r.note || "").split(" · ").filter(Boolean);
    return {
      flag_id: r.flag_id, status: r.flag_status, source: r.source === "report" ? "report" : "auto", signal: r.signal,
      reasons, flagged_at: r.flagged_at, review_note: r.review_note || null, score: r.score || 0,
      listing: {
        id: r.lot_id, title: r.title, brand: r.brand || "", category: r.category, status: r.lot_status, review_state: r.review_state || null,
        review_reason: r.review_reason || null, price_cents: r.listing_type === "fixed" ? r.starting_bid : (r.buy_now_cents || r.starting_bid), listing_type: r.listing_type,
        image_keys: r.image_keys || null,
      },
      seller: {
        id: r.seller_id, name: r.seller_name || r.seller_username || "Seller", username: r.seller_username || null,
        age_days: r.seller_since ? Math.max(0, Math.floor((now - r.seller_since) / 86400)) : null,
        completed_sales: Number(r.seller_sales) || 0, removed_listings: Number(r.seller_removed) || 0, suspended: !!r.suspended_at,
      },
      open_reporters: Number(r.open_reporters) || 0,
    };
  });
};

export const REVIEW_ACTIONS = ["approve", "remove", "ban"];

const closeFlags = async (env, now, lotId, status, adminId, note) => {
  await env.DB.prepare("UPDATE moderation_flags SET status = ?, reviewed_at = ?, reviewed_by = ?, review_note = ? WHERE subject_type = 'lot' AND subject_id = ? AND status = 'open'")
    .bind(status, now, adminId, note || null, lotId).run();
};
const closeReports = async (env, now, lotId, status, adminId, note) => {
  await env.DB.prepare("UPDATE reports SET status = ?, reviewed_by = ?, reviewed_at = ?, admin_note = COALESCE(?, admin_note) WHERE subject_type = 'listing' AND subject_id = ? AND status = 'open'")
    .bind(status, adminId, now, note || null, lotId).run();
};

const sellerNote = async (env, now, sellerId, adminId, { title, body, eventKey }) => {
  try {
    await env.DB.prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, type, title, body, link, entity_type, entity_id, event_key, created_at)
       VALUES (?, ?, 'safety_warning', ?, ?, ?, 'user', ?, ?, ?)`
    ).bind(crypto.randomUUID(), sellerId, title.slice(0, 160), body.slice(0, 500), PROHIBITED_HELP, sellerId, eventKey, now).run();
  } catch (_e) { /* best-effort */ }
};

/** Approve: keep the listing (and put a held one back). Remove: take it down with a reason the seller reads. Ban: suspend the seller and take their listings down. */
export const applyReviewAction = async (env, now, { flagId, action, adminId, reason }) => {
  const flag = await env.DB.prepare("SELECT * FROM moderation_flags WHERE id = ? AND subject_type = 'lot'").bind(flagId).first();
  if (!flag) return { status: 404, error: "Review item not found" };
  const lot = await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(flag.subject_id).first();
  if (!lot) return { status: 404, error: "Listing not found" };
  const why = reasonText(reason);
  if (action === "approve") {
    if (lot.review_state === "held" && lot.status === "hidden") {
      const back = lot.review_prev_status === "scheduled" ? "scheduled" : "active";
      // The pause doesn't eat into the listing's time.
      const paused = Math.max(0, now - (Number(lot.review_at) || now));
      await env.DB.prepare("UPDATE lots SET status = ?, review_state = NULL, review_reason = NULL, review_at = NULL, review_prev_status = NULL, ends_at = CASE WHEN ends_at IS NOT NULL AND ends_at > 0 THEN ends_at + ? ELSE ends_at END WHERE id = ? AND status = 'hidden' AND review_state = 'held'")
        .bind(back, paused, lot.id).run();
      await sellerNote(env, now, lot.seller_id, adminId, { title: "Your listing is live again", body: `"${reasonText(lot.title, 80)}" passed our review and is back in the shop.`, eventKey: `listing_approved:${lot.id}:${now}` });
    }
    await closeFlags(env, now, lot.id, "approved", adminId, why);
    await closeReports(env, now, lot.id, "dismissed", adminId, why || "Kept after review");
    await writeAudit(env, now, { flagId, adminId, action: "listing_approve", targetType: "lot", targetId: lot.id, note: why });
    return { ok: true, action };
  }
  if (action === "remove") {
    if (why.length < 3) return { status: 400, error: "Add a reason. The seller will see it." };
    await env.DB.prepare("UPDATE lots SET status = CASE WHEN status IN ('sold', 'deleted') THEN status ELSE 'hidden' END, review_state = 'removed', review_reason = ?, review_at = ?, review_prev_status = NULL WHERE id = ?")
      .bind(why, now, lot.id).run();
    await closeFlags(env, now, lot.id, "hidden", adminId, why);
    await closeReports(env, now, lot.id, "reviewed", adminId, why);
    await sellerNote(env, now, lot.seller_id, adminId, { title: "We removed a listing", body: `"${reasonText(lot.title, 80)}" was removed. Reason: ${why}`, eventKey: `listing_removed:${lot.id}:${now}` });
    await writeAudit(env, now, { flagId, adminId, action: "listing_remove", targetType: "lot", targetId: lot.id, note: why });
    return { ok: true, action };
  }
  if (action === "ban") {
    if (why.length < 3) return { status: 400, error: "Add a reason for the ban." };
    const u = await env.DB.prepare("SELECT id, is_admin FROM users WHERE id = ?").bind(lot.seller_id).first();
    if (!u) return { status: 404, error: "Seller not found" };
    if (u.is_admin) return { status: 403, error: "Admins can't be banned from the queue" };
    await env.DB.prepare("UPDATE users SET suspended_at = ?, suspend_reason = ?, suspended_by = ? WHERE id = ?").bind(now, why, adminId, u.id).run();
    const { results } = await env.DB.prepare("SELECT id FROM lots WHERE seller_id = ? AND status IN ('active', 'scheduled', 'hidden')").bind(u.id).all();
    for (const l of results || []) {
      await env.DB.prepare("UPDATE lots SET status = 'hidden', review_state = 'removed', review_reason = ?, review_at = ?, review_prev_status = NULL WHERE id = ?").bind("Seller account suspended: " + why, now, l.id).run();
      await closeFlags(env, now, l.id, "hidden", adminId, why);
      await closeReports(env, now, l.id, "reviewed", adminId, why);
    }
    await writeAudit(env, now, { flagId, adminId, action: "listing_ban_seller", targetType: "user", targetId: u.id, note: why });
    return { ok: true, action, listings_removed: (results || []).length };
  }
  return { status: 400, error: "Unknown action" };
};

/** Routes: GET /api/admin/review, POST /api/admin/review/:flagId/(approve|remove|ban). Returns a Response or null. */
export const reviewRoutes = async ({ env, request, url, path, now, userId, isAdmin, json }) => {
  if (path === "/api/admin/review" && request.method === "GET") {
    const uid = await userId();
    if (!uid) return json({ error: "Sign in" }, 401);
    if (!(await isAdmin(uid))) return json({ error: "Admin only" }, 403);
    const status = (url.searchParams.get("status") || "open") === "all" ? "all" : "open";
    const items = await listReviewQueue(env, { status, now });
    return json({ items, open: items.filter((i) => i.status === "open").length });
  }
  const m = path.match(/^\/api\/admin\/review\/([^/]+)\/(approve|remove|ban)$/);
  if (m && request.method === "POST") {
    const uid = await userId();
    if (!uid) return json({ error: "Sign in" }, 401);
    if (!(await isAdmin(uid))) return json({ error: "Admin only" }, 403);
    const body = await request.json().catch(() => ({}));
    const res = await applyReviewAction(env, now, { flagId: decodeURIComponent(m[1]), action: m[2], adminId: uid, reason: body.reason || body.note });
    if (res.error) return json({ error: res.error }, res.status || 400);
    return json(res);
  }
  return null;
};
