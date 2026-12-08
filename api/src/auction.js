// Feature 24: eBay-style proxy bidding, increments, anti-snipe, and public auction views.
// Amounts are integer cents. Max bids stay in auction_maxes and are never written to public bid history.

import { buyNowAvailable } from "../../shared/negotiate.js";

export const SNIPE_WINDOW_SECS = 120;
export const SNIPE_EXTEND_SECS = 120;
export const SNIPE_CAP_SECS = 30 * 60;
export const ENDING_SOON_SECS = 3600;
export const ENDING_SOON_LOOKAHEAD_SECS = 4200; // 70 min so a 10-min cron does not miss the hour

// eBay-like increment table: increment applies when the current (or comparison) price is under `under`.
export const BID_INCREMENTS = [
  { under: 100, inc: 5 },
  { under: 500, inc: 25 },
  { under: 2500, inc: 50 },
  { under: 10000, inc: 100 },
  { under: 25000, inc: 250 },
  { under: 50000, inc: 500 },
  { under: 100000, inc: 1000 },
  { under: 250000, inc: 2500 },
  { under: 500000, inc: 5000 },
  { under: Infinity, inc: 10000 },
];

export const bidIncrement = (cents) => {
  const c = Math.max(0, Math.round(Number(cents) || 0));
  for (const row of BID_INCREMENTS) {
    if (c < row.under) return row.inc;
  }
  return 10000;
};

export const minNextBid = (lot) => {
  const start = Math.max(0, Math.round(Number(lot && lot.starting_bid) || 0));
  const current = Math.max(0, Math.round(Number(lot && lot.current_bid) || 0));
  const hasBids = !!(lot && (lot.has_bids || Number(lot.bid_count) > 0 || lot.leading_bidder_id));
  if (!hasBids) return start || current || 0;
  const price = current || start;
  return price + bidIncrement(price);
};

export const maskBidderName = (name, feedbackCount) => {
  const raw = String(name || "User").trim() || "User";
  const letters = raw.replace(/\s+/g, " ");
  let masked;
  if (letters.length <= 1) masked = `${letters}***`;
  else if (letters.length === 2) masked = `${letters[0]}***${letters[1]}`;
  else masked = `${letters[0]}***${letters[letters.length - 1]}`;
  const n = Number(feedbackCount);
  const score = Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  return `${masked} (${score})`;
};

/** Settle the public price and leader from a set of proxy maxes. Ties go to the earliest max. */
export const settleAuction = ({ startingBid, reservePrice, maxes }) => {
  const start = Math.max(0, Math.round(Number(startingBid) || 0));
  const reserve = Math.max(0, Math.round(Number(reservePrice) || 0));
  const list = (maxes || []).filter((m) => m && m.bidderId && Number(m.max) > 0)
    .map((m) => ({
      bidderId: m.bidderId,
      max: Math.round(Number(m.max)),
      placedAt: Number(m.placedAt) || 0,
    }))
    .sort((a, b) => b.max - a.max || a.placedAt - b.placedAt);
  if (!list.length) {
    return {
      currentBid: start,
      leaderId: null,
      reserveMet: reserve > 0 ? false : null,
      minNextBid: start,
    };
  }
  const leader = list[0];
  const second = list[1];
  let current;
  if (!second) {
    current = start;
  } else {
    current = Math.min(leader.max, second.max + bidIncrement(second.max));
    if (current < start) current = start;
  }
  if (reserve > 0 && leader.max >= reserve) {
    current = Math.max(current, Math.min(reserve, leader.max));
  }
  if (current > leader.max) current = leader.max;
  const reserveMet = reserve > 0 ? leader.max >= reserve : null;
  return {
    currentBid: current,
    leaderId: leader.bidderId,
    reserveMet,
    minNextBid: current + (list.length ? bidIncrement(current) : 0) || start,
  };
};

/** Compute a new ends_at when a bid lands in the snipe window. Returns null if no extension. */
export const snipeExtension = ({ now, endsAt, originalEndsAt, extensionSeconds }) => {
  const t = Number(now) || 0;
  const end = Number(endsAt) || 0;
  if (!end || end <= t) return null;
  if (end - t > SNIPE_WINDOW_SECS) return null;
  const original = Number(originalEndsAt) || (end - (Number(extensionSeconds) || 0));
  const capAt = original + SNIPE_CAP_SECS;
  if (end >= capAt) return null;
  const next = Math.min(t + SNIPE_EXTEND_SECS, capAt);
  if (next <= end) return null;
  return { endsAt: next, extensionSeconds: next - original };
};

export const publicizeLot = (lot, viewerId, nowSecs) => {
  if (!lot) return lot;
  const out = { ...lot };
  const isAuction = out.listing_type !== "fixed";
  const reserve = Math.max(0, Number(out.reserve_price) || 0);
  const isSeller = !!(viewerId && viewerId === out.seller_id);
  out.has_reserve = isAuction && reserve > 0;
  if (out.has_reserve) {
    if (out.closed_reason === "reserve_not_met") out.reserve_met = false;
    else if (out.closed_reason === "sold" || out.status === "sold") out.reserve_met = true;
    else {
      const hasBids = (Number(out.bid_count) || 0) > 0 || !!out.leading_bidder_id;
      out.reserve_met = !!(hasBids && Number(out.current_bid) >= reserve);
    }
  } else {
    out.reserve_met = null;
  }
  if (isAuction) {
    // Feature 39: Buy It Now is public while it is on offer; the seller always sees what they set.
    const nowT = nowSecs != null ? nowSecs : Math.floor(Date.now() / 1000);
    out.buy_now_available = buyNowAvailable({ ...lot, listing_type: lot.listing_type || "auction" }, nowT);
    if (!out.buy_now_available && !isSeller) out.buy_now_cents = null;
  } else {
    out.buy_now_cents = null;
    out.buy_now_available = false;
  }
  if (!isSeller) {
    delete out.reserve_price;
    delete out.auto_relist_max;
    delete out.auto_relist_count;
    delete out.bumped_at;
    delete out.can_refresh;
    delete out.refresh_next_at;
    delete out.refresh_remaining;
    delete out.refresh_label;
    // Offer thresholds are private to the seller.
    delete out.auto_accept_cents;
    delete out.auto_decline_cents;
    // Feature 44: where the seller ships from is private to them.
    delete out.ship_from_zip;
    delete out.import_source;
    delete out.shipping_preset_id;
  }
  // Feature 42: "Reserved" when someone holds the item (or every remaining unit). Only the seller sees how many are held.
  {
    const held = Number(out.held_units) || 0;
    const qty = out.quantity == null ? null : Number(out.quantity) || 0;
    out.reserved = !isSeller && !isAuction && out.status === "active" && held > 0 && (qty == null || (qty > 0 && held >= qty));
    if (!isSeller) delete out.held_units;
  }
  const leader = out.leading_bidder_id || null;
  delete out.leading_bidder_id;
  if (isAuction && viewerId && viewerId !== out.seller_id && (out.my_max || out.my_bid || leader === viewerId)) {
    out.my_bid_state = leader === viewerId ? "winning" : "outbid";
  } else {
    out.my_bid_state = null;
  }
  if (out.my_max == null || !viewerId) delete out.my_max;
  // Feature 41: stocked listings (quantity / variations).
  if (typeof out.variant_dims === "string") {
    try { const d = JSON.parse(out.variant_dims); out.variant_dims = Array.isArray(d) && d.length ? d : null; } catch (_e) { out.variant_dims = null; }
  }
  if (out.quantity !== undefined) {
    out.stocked = out.quantity != null;
    out.sold_out = out.quantity != null && out.status === "sold";
  }
  if (isAuction) {
    out.min_bid = minNextBid({ ...lot, has_bids: (Number(lot.bid_count) || 0) > 0 || !!lot.leading_bidder_id });
    out.bid_increment = bidIncrement(Number(out.current_bid) || Number(out.starting_bid) || 0);
  }
  return out;
};

export const publicizeLots = (lots, viewerId) => (lots || []).map((l) => publicizeLot(l, viewerId));

export const shapeBidHistory = (rows, { viewerId, sellerId }) => (rows || []).map((b) => {
  const isSeller = !!(viewerId && sellerId && viewerId === sellerId);
  const isYou = !!(viewerId && b.bidder_id === viewerId);
  const display = isSeller || isYou
    ? (b.bidder_name || "User")
    : maskBidderName(b.bidder_name, b.feedback_count);
  const out = {
    id: b.id,
    amount: b.amount,
    created_at: b.created_at,
    kind: b.kind || "user",
    display_name: isYou ? `${display} (you)` : display,
    is_you: isYou,
  };
  if (isSeller) out.bidder_id = b.bidder_id;
  if (isYou && b.max_amount != null) out.max_amount = b.max_amount;
  return out;
});

/**
 * Place or raise a proxy max and settle the lot in a D1 batch transaction.
 * Conditional lot update prevents two concurrent bids from both "winning".
 */
export const placeProxyBid = async (env, { lot, bidderId, maxAmount, now, notify }) => {
  const lotId = lot.id;
  if (!Number.isFinite(maxAmount) || maxAmount <= 0) return { error: "Enter a valid max bid", status: 400 };
  let lastError = "Could not place bid";
  for (let attempt = 0; attempt < 8; attempt++) {
    const fresh = attempt === 0 ? lot : await env.DB.prepare("SELECT * FROM lots WHERE id = ?").bind(lotId).first();
    if (!fresh) return { error: "Lot not found", status: 404 };
    if (fresh.listing_type === "fixed") return { error: "This listing is not an auction", status: 400 };
    if (fresh.status !== "active") return { error: "Auction has ended", status: 400 };
    if (fresh.ends_at && Number(fresh.ends_at) <= now) return { error: "Auction has ended", status: 400 };
    if (fresh.seller_id === bidderId) return { error: "You can't bid on your own listing", status: 400 };

    const { results: maxRows } = await env.DB.prepare(
      "SELECT bidder_id, max_amount, created_at FROM auction_maxes WHERE lot_id = ?"
    ).bind(lotId).all();
    const existing = (maxRows || []).map((r) => ({
      bidderId: r.bidder_id, max: r.max_amount, placedAt: r.created_at,
    }));
    const mine = existing.find((m) => m.bidderId === bidderId);
    const minReq = minNextBid({
      ...fresh,
      has_bids: existing.length > 0 || !!fresh.leading_bidder_id || (Number(fresh.current_bid) || 0) !== (Number(fresh.starting_bid) || 0),
      bid_count: existing.length,
      leading_bidder_id: fresh.leading_bidder_id,
    });
    if (mine) {
      if (maxAmount < mine.max) return { error: "You can't lower your maximum bid", status: 400 };
      if (maxAmount === mine.max) return { error: "Your maximum bid is already that amount", status: 409 };
      // Already leading: any higher max is allowed. Otherwise must meet the current minimum.
      const leading = fresh.leading_bidder_id === bidderId;
      if (!leading && maxAmount < minReq) {
        return { error: `Bid must be at least ${(minReq / 100).toFixed(2)}`, status: 400, min_bid: minReq };
      }
    } else if (maxAmount < minReq) {
      return { error: `Bid must be at least ${(minReq / 100).toFixed(2)}`, status: 400, min_bid: minReq };
    }

    const previousLeader = fresh.leading_bidder_id || null;
    const previousPrice = Number(fresh.current_bid) || 0;
    const nextMaxes = existing.filter((m) => m.bidderId !== bidderId).concat([{
      bidderId, max: maxAmount, placedAt: mine ? mine.placedAt : now,
    }]);
    const settled = settleAuction({
      startingBid: fresh.starting_bid,
      reservePrice: fresh.reserve_price,
      maxes: nextMaxes,
    });
    const ext = snipeExtension({
      now,
      endsAt: fresh.ends_at,
      originalEndsAt: fresh.original_ends_at,
      extensionSeconds: fresh.extension_seconds,
    });
    const newEnds = ext ? ext.endsAt : fresh.ends_at;
    const newExt = ext ? ext.extensionSeconds : (fresh.extension_seconds || 0);
    const bidId = crypto.randomUUID();
    const kind = settled.leaderId === bidderId ? "user" : "proxy";
    const priceChanged = settled.currentBid !== previousPrice || settled.leaderId !== previousLeader;
    const originalEnds = fresh.original_ends_at || fresh.ends_at;

    const stmts = [];
    if (mine) {
      stmts.push(env.DB.prepare(
        "UPDATE auction_maxes SET max_amount = ?, updated_at = ? WHERE lot_id = ? AND bidder_id = ? AND max_amount = ?"
      ).bind(maxAmount, now, lotId, bidderId, mine.max));
    } else {
      stmts.push(env.DB.prepare(
        "INSERT INTO auction_maxes (lot_id, bidder_id, max_amount, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
      ).bind(lotId, bidderId, maxAmount, now, now));
    }
    if (priceChanged) {
      stmts.push(env.DB.prepare(
        "INSERT INTO bids (id, lot_id, bidder_id, amount, created_at, kind) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(bidId, lotId, settled.leaderId, settled.currentBid, now, kind));
    }
    const rev = Number(fresh.auction_rev) || 0;
    const updateIndex = stmts.length;
    stmts.push(env.DB.prepare(
      `UPDATE lots SET current_bid = ?, leading_bidder_id = ?, ends_at = ?, extension_seconds = ?,
        original_ends_at = COALESCE(original_ends_at, ?), auction_rev = auction_rev + 1
       WHERE id = ? AND status = 'active' AND ends_at > ? AND COALESCE(auction_rev, 0) = ?
         AND current_bid = ? AND ends_at = ?`
    ).bind(
      settled.currentBid, settled.leaderId, newEnds, newExt,
      originalEnds,
      lotId, now, rev, previousPrice, fresh.ends_at
    ));
    // D1 batch commits a 0-change UPDATE. Duplicate-PK INSERT aborts the tx so max/bid writes roll back.
    // (RAISE() is trigger-only in SQLite/D1.)
    stmts.push(env.DB.prepare(
      `INSERT INTO lots
       SELECT * FROM lots
       WHERE id = ?
         AND NOT (
           COALESCE(auction_rev, 0) = ?
           AND current_bid = ?
           AND leading_bidder_id = ?
           AND ends_at = ?
         )`
    ).bind(lotId, rev + 1, settled.currentBid, settled.leaderId, newEnds));

    let results;
    try {
      results = await env.DB.batch(stmts);
    } catch (e) {
      lastError = e && e.message ? e.message : "Could not place bid";
      continue;
    }
    const lotUpdate = results && results[updateIndex];
    const changed = lotUpdate && lotUpdate.meta && lotUpdate.meta.changes;
    if (!changed) {
      lastError = "Bid conflict";
      continue;
    }
    try { await env.DB.prepare("UPDATE lots SET effective_price_cents = ? WHERE id = ?").bind(settled.currentBid, lotId).run(); } catch (_e) { /* column arrives with migration 0056 */ }

    const becameLeader = settled.leaderId === bidderId && previousLeader !== bidderId;
    const stillLeader = settled.leaderId === bidderId;
    const outbidId = previousLeader && previousLeader !== settled.leaderId ? previousLeader : null;
    if (typeof notify === "function") {
      await notify({
        lot: fresh,
        now,
        becameLeader,
        stillLeader,
        outbidId,
        bidderId,
        currentBid: settled.currentBid,
        extended: !!ext,
      });
    }
    return {
      status: "bid placed",
      current_bid: settled.currentBid,
      your_max: maxAmount,
      leading: stillLeader,
      ends_at: newEnds,
      extended: !!ext,
      min_bid: settled.currentBid + bidIncrement(settled.currentBid),
      reserve_met: settled.reserveMet,
      my_bid_state: stillLeader ? "winning" : "outbid",
    };
  }
  return { error: lastError === "Bid conflict" ? "Someone else bid at the same time. Try again." : lastError, status: 409 };
};

export const notifyAuctionBidEffects = async (env, now, rec, notifyFn) => {
  const lot = rec.lot;
  const title = lot.title || "a listing";
  const price = `$${(Number(rec.currentBid) / 100).toFixed(2)}`;
  const link = "/item/" + encodeURIComponent(lot.id);
  if (rec.outbidId) {
    await notifyFn(env, now, {
      userId: rec.outbidId, actorId: rec.bidderId, type: "auction_outbid",
      title: "You've been outbid",
      body: `You're no longer the high bidder on ${title}. The current bid is ${price}.`,
      link, entityType: "lot", entityId: lot.id,
      eventKey: `auction_outbid:${lot.id}:${rec.outbidId}:${now}`,
    });
  }
  if (rec.becameLeader) {
    await notifyFn(env, now, {
      userId: rec.bidderId, type: "auction_winning",
      title: "You're winning",
      body: `You're the high bidder on ${title} at ${price}.`,
      link, entityType: "lot", entityId: lot.id,
      eventKey: `auction_winning:${lot.id}:${rec.bidderId}:${now}`,
    });
  } else if (rec.bidderId) {
    await notifyFn(env, now, {
      userId: rec.bidderId, actorId: rec.outbidId || null, type: "auction_outbid",
      title: "You've been outbid",
      body: `You're not the high bidder on ${title}. The current bid is ${price}.`,
      link, entityType: "lot", entityId: lot.id,
      eventKey: `auction_outbid:${lot.id}:${rec.bidderId}:${now}`,
    });
  }
};

export const notifyEndingSoon = async (env, now, notifyFn) => {
  const { results } = await env.DB.prepare(
    `SELECT l.id, l.title, l.ends_at, l.seller_id
     FROM lots l
     WHERE (l.listing_type IS NULL OR l.listing_type != 'fixed') AND l.status = 'active'
       AND l.ends_at > ? AND l.ends_at <= ?
     LIMIT 50`
  ).bind(now, now + ENDING_SOON_LOOKAHEAD_SECS).all();
  for (const lot of results || []) {
    const { results: bidders } = await env.DB.prepare(
      "SELECT DISTINCT bidder_id AS id FROM auction_maxes WHERE lot_id = ?"
    ).bind(lot.id).all();
    const { results: watchers } = await env.DB.prepare(
      "SELECT user_id AS id FROM favorites WHERE lot_id = ?"
    ).bind(lot.id).all();
    const seen = new Set();
    for (const row of [...(bidders || []), ...(watchers || [])]) {
      const uid = row && row.id;
      if (!uid || uid === lot.seller_id || seen.has(uid)) continue;
      seen.add(uid);
      await notifyFn(env, now, {
        userId: uid, type: "auction_ending_soon",
        title: "Auction ending in about an hour",
        body: `${lot.title || "A listing"} you're watching or bidding on ends soon.`,
        link: "/item/" + encodeURIComponent(lot.id),
        entityType: "lot", entityId: lot.id,
        eventKey: `auction_ending:${lot.id}`,
      });
    }
  }
};

export const leadingBidderForClose = async (env, lot) => {
  if (lot.leading_bidder_id) {
    return { bidder_id: lot.leading_bidder_id, amount: Number(lot.current_bid) || 0 };
  }
  const max = await env.DB.prepare(
    "SELECT bidder_id, max_amount FROM auction_maxes WHERE lot_id = ? ORDER BY max_amount DESC, created_at ASC LIMIT 1"
  ).bind(lot.id).first();
  if (max) return { bidder_id: max.bidder_id, amount: Number(lot.current_bid) || 0 };
  return env.DB.prepare(
    "SELECT bidder_id, amount FROM bids WHERE lot_id = ? AND bidder_id != (SELECT seller_id FROM lots WHERE id = ?) ORDER BY amount DESC, created_at ASC LIMIT 1"
  ).bind(lot.id, lot.id).first();
};
