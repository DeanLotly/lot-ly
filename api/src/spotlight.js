// Spotlight: a listing appears in the home page Spotlight row and near the top of matching
// results (default "Newest" order) for 3 days, with a small "Spotlight" tag.
// Spotlights are a paid add-on for sellers. Paid checkout waits on Stripe, so buying is
// switched off (SPOTLIGHT_PURCHASE_ENABLED) and the app shows "Coming soon".
// Free Spotlight credits: list 5 items and make 1 sale -> 3 credits, once per account,
// for the first SPOTLIGHT_PROGRAM_CAP members to qualify. Inviting someone who reaches the
// same milestone gives the inviter +1. Credits have no cash value.
// No seller fees: this file never touches order amounts or fees.

export const SPOTLIGHT_DAYS = 3;
export const SPOTLIGHT_SECS = SPOTLIGHT_DAYS * 86400;
export const SPOTLIGHT_PRICE_CENTS = 199;
export const SPOTLIGHT_PURCHASE_ENABLED = false; // turn on once Stripe keys are set and checkout is built
export const SPOTLIGHT_MILESTONE_LISTED = 5;
export const SPOTLIGHT_MILESTONE_SALES = 1;
export const SPOTLIGHT_MILESTONE_CREDITS = 3;
export const SPOTLIGHT_INVITE_BONUS = 1;
export const SPOTLIGHT_PROGRAM_CAP = 500;
export const SPOTLIGHT_SEARCH_SLOTS = 4; // Spotlight listings shown at the top of page 1 of matching results
export const SPOTLIGHT_HOME_SLOTS = 12;

// A listing counts as "listed" unless it is a draft, scheduled, or deleted.
export const LISTED_SQL = "status NOT IN ('draft', 'scheduled', 'deleted')";
// A sale counts once the item reached the buyer (delivered or picked up) or the buyer confirmed it.
export const SALE_STATUSES = ["delivered", "picked_up", "confirmed"];
const SALE_IN = "('" + SALE_STATUSES.join("','") + "')";

export const isSpotlit = (lot, now) => !!(lot && lot.spotlight_until != null && Number(lot.spotlight_until) > now);

const INVITE_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export const makeInviteCode = (len = 8) => {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  let s = "";
  for (const b of bytes) s += INVITE_ALPHABET[b % INVITE_ALPHABET.length];
  return s;
};
export const cleanInviteCode = (raw) => {
  const s = String(raw || "").trim().toLowerCase();
  return /^[a-z0-9]{4,16}$/.test(s) ? s : "";
};

/** Same mailbox: lower case, drop +tags, and for Gmail drop dots. */
export const canonicalEmail = (email) => {
  const e = String(email || "").trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at < 1) return e;
  let local = e.slice(0, at);
  let domain = e.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  local = local.split("+")[0];
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return local + "@" + domain;
};

export const ensureInviteCode = async (env, userId) => {
  const row = await env.DB.prepare("SELECT invite_code FROM users WHERE id = ?").bind(userId).first();
  if (row && row.invite_code) return row.invite_code;
  for (let i = 0; i < 5; i++) {
    const code = makeInviteCode();
    try {
      const r = await env.DB.prepare("UPDATE users SET invite_code = ? WHERE id = ? AND invite_code IS NULL").bind(code, userId).run();
      if (r.meta && r.meta.changes) return code;
      const again = await env.DB.prepare("SELECT invite_code FROM users WHERE id = ?").bind(userId).first();
      if (again && again.invite_code) return again.invite_code;
    } catch (_e) { /* code collision, try another */ }
  }
  return null;
};

/**
 * Link a new account to the member who invited it. Silently ignores bad codes and self-invites
 * (same account, same mailbox, or the inviter recently signed in from the same device: same IP and browser).
 */
export const attachInviter = async (env, { userId, email, code, ip, ua, now }) => {
  const c = cleanInviteCode(code);
  if (!c || !userId) return { ok: false, reason: "no_code" };
  const inviter = await env.DB.prepare("SELECT id, email, deleted_at, suspended_at FROM users WHERE invite_code = ?").bind(c).first();
  if (!inviter || inviter.deleted_at || inviter.suspended_at) return { ok: false, reason: "unknown" };
  if (inviter.id === userId) return { ok: false, reason: "self" };
  if (canonicalEmail(inviter.email) === canonicalEmail(email)) return { ok: false, reason: "self" };
  if (ip && ua) {
    const same = await env.DB.prepare(
      "SELECT 1 AS ok FROM sessions WHERE user_id = ? AND ip = ? AND user_agent = ? AND created_at >= ? LIMIT 1"
    ).bind(inviter.id, String(ip).slice(0, 64), String(ua).slice(0, 180), (now || 0) - 30 * 86400).first();
    if (same) return { ok: false, reason: "same_device" };
  }
  await env.DB.prepare("UPDATE users SET invited_by = ? WHERE id = ? AND invited_by IS NULL").bind(inviter.id, userId).run();
  return { ok: true, inviter_id: inviter.id };
};

export const creditBalance = async (env, userId) => {
  const row = await env.DB.prepare("SELECT COALESCE(SUM(delta), 0) AS n FROM spotlight_ledger WHERE user_id = ?").bind(userId).first();
  return Math.max(0, Number(row && row.n) || 0);
};

export const milestoneProgress = async (env, userId) => {
  const [listed, sales] = await Promise.all([
    env.DB.prepare(`SELECT COUNT(*) AS n FROM lots WHERE seller_id = ? AND ${LISTED_SQL}`).bind(userId).first(),
    env.DB.prepare(`SELECT COUNT(*) AS n FROM orders WHERE seller_id = ? AND buyer_id != seller_id AND status IN ${SALE_IN}`).bind(userId).first(),
  ]);
  const l = Number(listed && listed.n) || 0;
  const s = Number(sales && sales.n) || 0;
  return { listed: l, sales: s, need_listed: SPOTLIGHT_MILESTONE_LISTED, need_sales: SPOTLIGHT_MILESTONE_SALES, reached: l >= SPOTLIGHT_MILESTONE_LISTED && s >= SPOTLIGHT_MILESTONE_SALES };
};

/**
 * Award milestone credits (and the inviter's bonus) if this member qualifies. Safe to call any number of times.
 * Returns { earned: bool (newly awarded now), bonus: bool, program_open }.
 */
export const checkMilestone = async (env, userId, now, { cap = SPOTLIGHT_PROGRAM_CAP } = {}) => {
  const out = { earned: false, bonus: false, inviter_id: null };
  const prog = await milestoneProgress(env, userId);
  if (!prog.reached) return out;
  const me = await env.DB.prepare("SELECT id, invited_by, is_demo, deleted_at FROM users WHERE id = ?").bind(userId).first();
  if (!me || me.deleted_at || me.is_demo) return out;
  const stmts = [
    env.DB.prepare(
      `INSERT OR IGNORE INTO spotlight_ledger (user_id, kind, ref, delta, created_at)
       SELECT ?, 'earned', 'milestone', ?, ? WHERE (SELECT COUNT(*) FROM spotlight_ledger s JOIN users u ON u.id = s.user_id WHERE s.kind = 'earned') < ?`
    ).bind(userId, SPOTLIGHT_MILESTONE_CREDITS, now, cap),
  ];
  let inviterOk = false;
  if (me.invited_by && me.invited_by !== userId) {
    // The invite bonus needs a qualifying sale to someone other than the inviter, so two friends can't trade one item.
    const otherBuyer = await env.DB.prepare(
      `SELECT 1 AS ok FROM orders WHERE seller_id = ? AND buyer_id != seller_id AND buyer_id != ? AND status IN ${SALE_IN} LIMIT 1`
    ).bind(userId, me.invited_by).first();
    const inviter = await env.DB.prepare("SELECT id, deleted_at FROM users WHERE id = ?").bind(me.invited_by).first();
    inviterOk = !!(otherBuyer && inviter && !inviter.deleted_at);
    if (inviterOk) {
      stmts.push(env.DB.prepare(
        `INSERT OR IGNORE INTO spotlight_ledger (user_id, kind, ref, delta, created_at)
         SELECT ?, 'invite_bonus', ?, ?, ? WHERE EXISTS (SELECT 1 FROM spotlight_ledger WHERE user_id = ? AND kind = 'earned')`
      ).bind(me.invited_by, userId, SPOTLIGHT_INVITE_BONUS, now, userId));
    }
  }
  const res = await env.DB.batch(stmts);
  out.earned = !!(res[0] && res[0].meta && res[0].meta.changes);
  out.bonus = !!(res[1] && res[1].meta && res[1].meta.changes);
  if (inviterOk) out.inviter_id = me.invited_by;
  return out;
};

export const programSpotsLeft = async (env, cap = SPOTLIGHT_PROGRAM_CAP) => {
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM spotlight_ledger s JOIN users u ON u.id = s.user_id WHERE s.kind = 'earned'").first();
  return Math.max(0, cap - (Number(row && row.n) || 0));
};

/** Everything the account area and the listing buttons need. */
export const spotlightStatus = async (env, userId, now, { origin = "https://lot-ly.com", notify } = {}) => {
  const check = await checkMilestone(env, userId, now);
  if (notify && (check.earned || check.bonus)) { try { await notifyEarned(env, now, notify, userId, check); } catch (_e) { /* a note is optional */ } }
  const [credits, progress, code, earnedRow, invited, qualified, spotsLeft, active] = await Promise.all([
    creditBalance(env, userId),
    milestoneProgress(env, userId),
    ensureInviteCode(env, userId),
    env.DB.prepare("SELECT created_at FROM spotlight_ledger WHERE user_id = ? AND kind = 'earned'").bind(userId).first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE invited_by = ? AND deleted_at IS NULL").bind(userId).first(),
    env.DB.prepare("SELECT COUNT(*) AS n FROM spotlight_ledger WHERE user_id = ? AND kind = 'invite_bonus'").bind(userId).first(),
    programSpotsLeft(env),
    env.DB.prepare("SELECT COUNT(*) AS n FROM lots WHERE seller_id = ? AND status = 'active' AND spotlight_until > ?").bind(userId, now).first(),
  ]);
  return {
    credits,
    earned: !!earnedRow,
    just_earned: check.earned,
    progress,
    program_open: spotsLeft > 0,
    invite_code: code,
    invite_url: code ? `${origin}/?ref=${code}` : null,
    invited: Number(invited && invited.n) || 0,
    invites_qualified: Number(qualified && qualified.n) || 0,
    active_spotlights: Number(active && active.n) || 0,
    days: SPOTLIGHT_DAYS,
    price_cents: SPOTLIGHT_PRICE_CENTS,
    purchase_enabled: SPOTLIGHT_PURCHASE_ENABLED,
    rules: {
      milestone_listed: SPOTLIGHT_MILESTONE_LISTED,
      milestone_sales: SPOTLIGHT_MILESTONE_SALES,
      milestone_credits: SPOTLIGHT_MILESTONE_CREDITS,
      invite_bonus: SPOTLIGHT_INVITE_BONUS,
    },
  };
};

/** Use one free credit to put an active listing in Spotlight for 3 days. One D1 batch (a transaction). */
export const useCredit = async (env, { userId, lotId, now }) => {
  const lot = await env.DB.prepare("SELECT id, seller_id, status, spotlight_until FROM lots WHERE id = ?").bind(lotId).first();
  if (!lot || lot.status === "deleted") return { status: 404, error: "Listing not found" };
  if (lot.seller_id !== userId) return { status: 403, error: "Only the seller can Spotlight this listing" };
  if (lot.status !== "active") return { status: 409, error: "Only a listing that is for sale can be in Spotlight" };
  if (isSpotlit(lot, now)) return { status: 409, error: "This listing is already in Spotlight", spotlight_until: Number(lot.spotlight_until) };
  if ((await creditBalance(env, userId)) < 1) {
    return { status: 402, error: SPOTLIGHT_PURCHASE_ENABLED ? "You have no free Spotlights left" : "You have no free Spotlights left. Buying Spotlights is coming soon.", coming_soon: !SPOTLIGHT_PURCHASE_ENABLED };
  }
  const ref = crypto.randomUUID();
  const until = now + SPOTLIGHT_SECS;
  const res = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO spotlight_ledger (user_id, kind, ref, delta, lot_id, created_at)
       SELECT ?, 'used', ?, -1, ?, ?
       WHERE (SELECT COALESCE(SUM(delta), 0) FROM spotlight_ledger WHERE user_id = ?) >= 1
         AND EXISTS (SELECT 1 FROM lots WHERE id = ? AND seller_id = ? AND status = 'active' AND (spotlight_until IS NULL OR spotlight_until <= ?))`
    ).bind(userId, ref, lotId, now, userId, lotId, userId, now),
    env.DB.prepare(
      "UPDATE lots SET spotlight_until = ? WHERE id = ? AND EXISTS (SELECT 1 FROM spotlight_ledger WHERE user_id = ? AND kind = 'used' AND ref = ?)"
    ).bind(until, lotId, userId, ref),
  ]);
  if (!(res[0] && res[0].meta && res[0].meta.changes)) return { status: 409, error: "Something changed. Refresh and try again." };
  return { ok: true, id: lotId, spotlight_until: until, credits: await creditBalance(env, userId) };
};

/** Hourly: award anyone who reached the milestone but hasn't opened their account since. Small and bounded. */
export const sweepMilestones = async (env, now, { limit = 25, notify } = {}) => {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT o.seller_id AS id FROM orders o
     WHERE o.status IN ${SALE_IN} AND o.buyer_id != o.seller_id
       AND NOT EXISTS (SELECT 1 FROM spotlight_ledger s WHERE s.user_id = o.seller_id AND s.kind = 'earned')
     LIMIT ?`
  ).bind(limit).all();
  let awarded = 0;
  for (const r of results || []) {
    const out = await checkMilestone(env, r.id, now);
    if (out.earned) {
      awarded += 1;
      if (notify) await notifyEarned(env, now, notify, r.id, out);
    }
  }
  return { awarded };
};

export const notifyEarned = async (env, now, notify, userId, out) => {
  if (out.earned) {
    await notify(env, now, {
      userId, type: "spotlight_earned", noEmail: true, noPush: true,
      title: `You earned ${SPOTLIGHT_MILESTONE_CREDITS} free Spotlights`,
      body: `Use one on any listing to show it in Spotlight for ${SPOTLIGHT_DAYS} days.`,
      link: "/account/listings", eventKey: "spotlight_earned:milestone",
    });
  }
  if (out.bonus && out.inviter_id) {
    await notify(env, now, {
      userId: out.inviter_id, type: "spotlight_earned", noEmail: true, noPush: true,
      title: "A friend you invited made their first sale",
      body: "You earned 1 free Spotlight.",
      link: "/account/listings", eventKey: `spotlight_invite:${userId}`,
    });
  }
};
