// Feature 57: a seller can refresh an active listing back to the top of Newest.
// This sets bumped_at. created_at is left alone, so "listed on" dates stay honest.
// Once per listing every 24 hours, and 20 refreshes per seller in a rolling 24 hours.

export const REFRESH_COOLDOWN_SECS = 24 * 3600;
export const REFRESH_DAILY_CAP = 20;

/** Newest browse and search. Un-refreshed listings keep their created_at order. */
export const NEWEST_SORT_SQL = "COALESCE(l.bumped_at, l.created_at) DESC, l.id DESC";
export const NEWEST_SORT_EXPR = "COALESCE(l.bumped_at, l.created_at)";

export const hoursUntil = (nextAt, now) => {
  const sec = Math.max(0, Number(nextAt) - Number(now));
  return Math.max(1, Math.ceil(sec / 3600));
};

export const refreshButtonLabel = (state, now = state && state.now) => {
  if (!state || state.can_refresh) return "Refresh to top";
  if (state.next_at != null) return `You can refresh again in ${hoursUntil(state.next_at, now)}h`;
  return "You can refresh again later";
};

/**
 * usage: { used, oldest } from countRecentRefreshes.
 * next_at is when the seller can try this listing again (listing cooldown and/or daily cap).
 */
export const refreshState = (lot, usage, now, { cap = REFRESH_DAILY_CAP, cooldown = REFRESH_COOLDOWN_SECS } = {}) => {
  const used = Number(usage && usage.used) || 0;
  const remaining = Math.max(0, cap - used);
  const capNext = remaining <= 0 && usage && usage.oldest != null ? Number(usage.oldest) + cooldown : null;
  const bumped = lot && lot.bumped_at != null ? Number(lot.bumped_at) : null;
  const listingNext = bumped != null ? bumped + cooldown : null;
  const active = !!(lot && lot.status === "active");
  if (!active) return { can_refresh: false, next_at: null, remaining, now, reason: "inactive" };
  const listingBlocked = listingNext != null && listingNext > now;
  const capBlocked = remaining <= 0;
  const can = !listingBlocked && !capBlocked;
  let nextAt = null;
  if (!can) {
    const waits = [];
    if (listingBlocked) waits.push(listingNext);
    if (capBlocked && capNext != null) waits.push(capNext);
    nextAt = waits.length ? Math.max(...waits) : null;
  }
  return {
    can_refresh: can,
    next_at: nextAt,
    remaining,
    now,
    reason: can ? null : (listingBlocked ? "cooldown" : "cap"),
  };
};

export const attachRefresh = (lot, usage, now) => {
  if (!lot) return lot;
  const state = refreshState(lot, usage, now);
  lot.can_refresh = state.can_refresh;
  lot.refresh_next_at = state.next_at;
  lot.refresh_remaining = state.remaining;
  lot.refresh_label = refreshButtonLabel(state, now);
  return lot;
};

export const countRecentRefreshes = async (env, sellerId, now, cooldown = REFRESH_COOLDOWN_SECS) => {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n, MIN(bumped_at) AS oldest FROM lots WHERE seller_id = ? AND bumped_at >= ?"
  ).bind(sellerId, now - cooldown).first();
  return { used: Number(row && row.n) || 0, oldest: row && row.oldest != null ? Number(row.oldest) : null };
};

export const refreshListing = async (env, { userId, lotId, now }) => {
  const lot = await env.DB.prepare(
    "SELECT id, seller_id, status, bumped_at, created_at FROM lots WHERE id = ?"
  ).bind(lotId).first();
  if (!lot) return { error: "Listing not found", status: 404 };
  if (lot.seller_id !== userId) return { error: "Only the seller can refresh this listing", status: 403 };
  if (lot.status !== "active") return { error: "Only an active listing can be refreshed", status: 409 };
  const usage = await countRecentRefreshes(env, userId, now);
  const state = refreshState(lot, usage, now);
  if (!state.can_refresh) {
    const retryAfter = state.next_at != null ? Math.max(1, state.next_at - now) : REFRESH_COOLDOWN_SECS;
    return {
      error: refreshButtonLabel(state, now),
      status: 429,
      retry_after: retryAfter,
      can_refresh: false,
      refresh_next_at: state.next_at,
      refresh_remaining: state.remaining,
      refresh_label: refreshButtonLabel(state, now),
    };
  }
  const cutoff = now - REFRESH_COOLDOWN_SECS;
  const r = await env.DB.prepare(
    "UPDATE lots SET bumped_at = ? WHERE id = ? AND seller_id = ? AND status = 'active' AND (bumped_at IS NULL OR bumped_at <= ?)"
  ).bind(now, lotId, userId, cutoff).run();
  if (!r.meta.changes) {
    const again = await env.DB.prepare("SELECT status, bumped_at FROM lots WHERE id = ?").bind(lotId).first();
    if (!again || again.status !== "active") return { error: "Only an active listing can be refreshed", status: 409 };
    const raced = refreshState({ ...lot, ...again }, usage, now);
    return {
      error: refreshButtonLabel(raced, now),
      status: 429,
      retry_after: raced.next_at != null ? Math.max(1, raced.next_at - now) : REFRESH_COOLDOWN_SECS,
      can_refresh: false,
      refresh_next_at: raced.next_at,
      refresh_remaining: raced.remaining,
      refresh_label: refreshButtonLabel(raced, now),
    };
  }
  const afterUsage = { used: usage.used + 1, oldest: usage.oldest == null ? now : usage.oldest };
  const after = refreshState({ ...lot, status: "active", bumped_at: now }, afterUsage, now);
  return {
    ok: true,
    id: lotId,
    bumped_at: now,
    created_at: lot.created_at,
    can_refresh: false,
    refresh_next_at: after.next_at,
    refresh_remaining: after.remaining,
    refresh_label: refreshButtonLabel(after, now),
  };
};
