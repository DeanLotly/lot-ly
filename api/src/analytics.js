// Feature 35: owner analytics for the Admin Overview tab.
// First-party only: no cookies, no third-party pixels, no PII in events
// (no user id, email, or IP — only event name, optional lot id, optional search query, timestamp).

export const EVENT_VIEW = "listing_view";
export const EVENT_CHECKOUT = "checkout_started";
export const EVENT_SEARCH_ZERO = "search_zero";
export const EVENT_NAMES = new Set([EVENT_VIEW, EVENT_CHECKOUT, EVENT_SEARCH_ZERO]);
export const CACHE_TTL_SEC = 45;
export const MAX_CUSTOM_DAYS = 366;
export const QUERY_MAX = 80;

const PLACED = "o.status NOT IN ('awaiting_checkout', 'awaiting_payment')";
const OPEN_TICKETS = "t.status IN ('open', 'awaiting_user', 'awaiting_staff')";

export const startOfUtcDay = (sec) => {
  const d = new Date(Math.floor(Number(sec) || 0) * 1000);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000;
};

export const dayKey = (sec) => {
  const d = new Date(Math.floor(Number(sec) || 0) * 1000);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
};

export const parseDay = (s) => {
  const m = String(s || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 1000;
  return Number.isFinite(t) ? t : null;
};

/** Inclusive from-day, exclusive end, plus the previous period of the same length. */
export const parseRange = (params, nowSec) => {
  const now = Number(nowSec) || Math.floor(Date.now() / 1000);
  const endToday = startOfUtcDay(now) + 86400;
  const raw = String((params && params.range) || "30").toLowerCase();
  let from;
  let to;
  if (raw === "custom") {
    from = parseDay(params && params.from);
    const toDay = parseDay(params && params.to);
    if (from == null || toDay == null) return { error: "Custom range needs from and to as YYYY-MM-DD" };
    to = toDay + 86400;
    if (to <= from) return { error: "The end date must be on or after the start date" };
    if (to - from > MAX_CUSTOM_DAYS * 86400) return { error: "Custom range cannot be longer than 366 days" };
  } else {
    const days = raw === "7" ? 7 : raw === "90" ? 90 : 30;
    to = endToday;
    from = to - days * 86400;
  }
  const days = Math.round((to - from) / 86400);
  return { from, to, days, prev_from: from - days * 86400, prev_to: from, range: raw === "custom" ? "custom" : String(days) };
};

/** Feature 46: searches typed by the QA and e2e robots ("qa-…", "frshxauu46d0", "zqe…") are not demand signals. Anonymous searches carry no
 *  user, so this recognises them by shape: a qa/e2e prefix, a known test prefix + random tail, or one long token that ends like an e2e attempt tag (d0, m1), or flips between letters
 *  and digits at least three times (real model numbers such as "rtx4090" or "iphone15" flip once). */
export const isTestQuery = (q) => {
  const s = String(q || "").trim().toLowerCase();
  if (!s) return false;
  if (/^(qa|e2e)([-_ ]|$)/.test(s)) return true;
  if (/^(zq[a-z]|zpr|zaxe|frsh)[a-z0-9]{4,}$/.test(s)) return true;
  if (!/^[a-z0-9]{8,32}$/.test(s) || !/[a-z]/.test(s) || !/[0-9]/.test(s)) return false;
  // The e2e words end in the project initial and the attempt number ("...ukmd0", "...aid0live").
  if (s.length >= 10 && /[dm][0-9]([a-z]{0,4})$/.test(s)) return true;
  let flips = 0;
  for (let i = 1; i < s.length; i++) if (/[0-9]/.test(s[i]) !== /[0-9]/.test(s[i - 1])) flips++;
  return flips >= 3;
};

export const normalizeQuery = (q) => String(q || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, QUERY_MAX);

/** SQL snippet: true when this user should be dropped from metrics. */
export const excludedUserSql = (alias, includeDemo) => {
  const qa = `LOWER(${alias}.email) LIKE 'qa-%'`;
  return includeDemo ? qa : `(COALESCE(${alias}.is_demo, 0) = 1 OR ${qa})`;
};

/** SQL snippet: true when this listing should be dropped (demo/qa seller or seed id). */
export const excludedLotSql = (lotAlias, sellerAlias, includeDemo) => {
  const user = excludedUserSql(sellerAlias, includeDemo);
  return includeDemo ? user : `(${user} OR ${lotAlias}.id LIKE 'seed-%')`;
};

const excludedOrderSql = (buyer, seller, lot, includeDemo) =>
  `(${excludedUserSql(buyer, includeDemo)} OR ${excludedLotSql(lot, seller, includeDemo)})`;

export const logEvent = async (env, { name, lotId, query, at }) => {
  if (!EVENT_NAMES.has(name)) return false;
  const created = Math.floor(Number(at) || Date.now() / 1000);
  const q = name === EVENT_SEARCH_ZERO ? normalizeQuery(query) : null;
  if (name === EVENT_SEARCH_ZERO && !q) return false;
  const lot = lotId ? String(lotId).slice(0, 80) : null;
  try {
    await env.DB.prepare(
      "INSERT INTO analytics_events (id, name, lot_id, query, created_at) VALUES (?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), name, lot, q, created).run();
    return true;
  } catch (_e) {
    return false;
  }
};

const num = (v) => Number(v) || 0;

const kpi = (value, prev, { rate = false } = {}) => {
  const v = num(value);
  const p = num(prev);
  const delta = v - p;
  let delta_pct = null;
  if (!rate) {
    if (p !== 0) delta_pct = delta / p;
    else if (v !== 0) delta_pct = null;
    else delta_pct = 0;
  }
  const row = { value: v, prev: p, delta };
  if (!rate) row.delta_pct = delta_pct;
  else row.delta_pp = delta; // percentage-point change for rates
  return row;
};

const first = async (env, sql, binds = []) => env.DB.prepare(sql).bind(...binds).first();
const all = async (env, sql, binds = []) => ((await env.DB.prepare(sql).bind(...binds).all()).results || []);


export const computeOverview = async (env, { from, to, prev_from, prev_to, includeDemo = false }) => {
  const demo = !!includeDemo;
  const xu = (a) => excludedUserSql(a, demo);
  const xl = (l, s) => excludedLotSql(l, s, demo);
  const xo = excludedOrderSql("bu", "su", "l", demo);

  const orderJoin = `FROM orders o
     JOIN users bu ON bu.id = o.buyer_id
     JOIN users su ON su.id = o.seller_id
     JOIN lots l ON l.id = o.lot_id
     WHERE ${PLACED} AND NOT ${xo}`;

  const gmvSql = `SELECT COALESCE(SUM(o.amount), 0) AS gmv, COALESCE(SUM(o.fee), 0) AS fee, COUNT(*) AS n
     ${orderJoin} AND o.status = 'confirmed' AND o.confirmed_at >= ? AND o.confirmed_at < ?`;
  const bookedSql = `SELECT COALESCE(SUM(o.amount), 0) AS gmv, COUNT(*) AS n
     ${orderJoin} AND o.created_at >= ? AND o.created_at < ?`;
  const bundleSql = `SELECT COALESCE(SUM(CASE WHEN o.item_count > 1 THEN o.amount ELSE 0 END), 0) AS bundle_gmv,
            COALESCE(SUM(o.amount), 0) AS gmv
     ${orderJoin} AND o.created_at >= ? AND o.created_at < ?`;

  const usersSql = `SELECT COUNT(*) AS n FROM users u WHERE u.created_at >= ? AND u.created_at < ? AND NOT ${xu("u")}`;
  const newLotsSql = `SELECT COUNT(*) AS n FROM lots l JOIN users su ON su.id = l.seller_id
     WHERE l.created_at >= ? AND l.created_at < ? AND l.status NOT IN ('deleted', 'draft', 'scheduled') AND NOT ${xl("l", "su")}`;
  const activeSql = `SELECT COUNT(*) AS n FROM lots l JOIN users su ON su.id = l.seller_id
     WHERE l.status = 'active' AND NOT ${xl("l", "su")}`;
  const offersSql = `SELECT COUNT(*) AS made,
            SUM(CASE WHEN EXISTS (
              SELECT 1 FROM offers a WHERE a.chain_id = o.chain_id AND a.status = 'accepted'
            ) THEN 1 ELSE 0 END) AS accepted
     FROM offers o
     JOIN lots l ON l.id = o.lot_id
     JOIN users su ON su.id = l.seller_id
     JOIN users bu ON bu.id = o.buyer_id
     WHERE o.round = 1 AND o.from_role = 'buyer'
       AND o.created_at >= ? AND o.created_at < ?
       AND NOT ${excludedOrderSql("bu", "su", "l", demo)}`;
  const auctionSql = `SELECT
       SUM(CASE WHEN l.status = 'sold' THEN 1 ELSE 0 END) AS sold,
       COUNT(*) AS ended
     FROM lots l JOIN users su ON su.id = l.seller_id
     WHERE l.listing_type = 'auction'
       AND l.status IN ('sold', 'ended')
       AND l.ends_at >= ? AND l.ends_at < ?
       AND NOT ${xl("l", "su")}`;
  const claimsSql = `SELECT COUNT(*) AS n FROM claims c
     JOIN orders o ON o.id = c.order_id
     JOIN users bu ON bu.id = o.buyer_id
     JOIN users su ON su.id = o.seller_id
     JOIN lots l ON l.id = o.lot_id
     WHERE c.created_at >= ? AND c.created_at < ? AND NOT ${xo}`;
  const returnsSql = `SELECT COUNT(*) AS n FROM returns r
     JOIN orders o ON o.id = r.order_id
     JOIN users bu ON bu.id = o.buyer_id
     JOIN users su ON su.id = o.seller_id
     JOIN lots l ON l.id = o.lot_id
     WHERE r.requested_at >= ? AND r.requested_at < ? AND NOT ${xo}`;
  const ticketsSql = `SELECT COUNT(*) AS n FROM support_tickets t
     JOIN users u ON u.id = t.user_id
     WHERE ${OPEN_TICKETS} AND NOT ${xu("u")}`;
  const flagsSql = `SELECT COUNT(*) AS n FROM moderation_flags f WHERE f.status = 'open'`;
  const viewsSql = `SELECT COUNT(*) AS n FROM analytics_events e
     LEFT JOIN lots l ON l.id = e.lot_id
     LEFT JOIN users su ON su.id = l.seller_id
     WHERE e.name = '${EVENT_VIEW}' AND e.created_at >= ? AND e.created_at < ?
       AND (e.lot_id IS NULL OR NOT ${xl("l", "su")})`;
  const favSql = `SELECT COUNT(*) AS n FROM favorites f
     JOIN lots l ON l.id = f.lot_id
     JOIN users su ON su.id = l.seller_id
     JOIN users bu ON bu.id = f.user_id
     WHERE f.created_at >= ? AND f.created_at < ?
       AND NOT ${excludedOrderSql("bu", "su", "l", demo)}`;
  const checkoutSql = `SELECT COUNT(*) AS n FROM analytics_events e
     LEFT JOIN lots l ON l.id = e.lot_id
     LEFT JOIN users su ON su.id = l.seller_id
     WHERE e.name = '${EVENT_CHECKOUT}' AND e.created_at >= ? AND e.created_at < ?
       AND (e.lot_id IS NULL OR NOT ${xl("l", "su")})`;
  const confirmedCountSql = `SELECT COUNT(*) AS n ${orderJoin} AND o.status = 'confirmed' AND o.confirmed_at >= ? AND o.confirmed_at < ?`;

  const dailyGmvSql = `SELECT ${dayExpr("o.confirmed_at")} AS day, COALESCE(SUM(o.amount), 0) AS gmv, COUNT(*) AS confirmed
     ${orderJoin} AND o.status = 'confirmed' AND o.confirmed_at >= ? AND o.confirmed_at < ?
     GROUP BY day`;
  const dailyOrdersSql = `SELECT ${dayExpr("o.created_at")} AS day, COUNT(*) AS orders, COALESCE(SUM(o.amount), 0) AS booked
     ${orderJoin} AND o.created_at >= ? AND o.created_at < ?
     GROUP BY day`;
  const dailySignupsSql = `SELECT ${dayExpr("u.created_at")} AS day, COUNT(*) AS signups
     FROM users u WHERE u.created_at >= ? AND u.created_at < ? AND NOT ${xu("u")}
     GROUP BY day`;
  const dailyListingsSql = `SELECT ${dayExpr("l.created_at")} AS day, COUNT(*) AS listings
     FROM lots l JOIN users su ON su.id = l.seller_id
     WHERE l.created_at >= ? AND l.created_at < ? AND l.status NOT IN ('deleted', 'draft', 'scheduled') AND NOT ${xl("l", "su")}
     GROUP BY day`;

  const catSql = `SELECT COALESCE(NULLIF(l.category, ''), 'Uncategorized') AS category,
            COALESCE(SUM(o.amount), 0) AS gmv, COUNT(*) AS orders
     ${orderJoin} AND o.status = 'confirmed' AND o.confirmed_at >= ? AND o.confirmed_at < ?
     GROUP BY category ORDER BY gmv DESC, orders DESC LIMIT 10`;
  const sellerSql = `SELECT su.id AS seller_id, su.name AS name, su.username AS username,
            COALESCE(SUM(o.amount), 0) AS gmv, COUNT(*) AS orders
     ${orderJoin} AND o.status = 'confirmed' AND o.confirmed_at >= ? AND o.confirmed_at < ?
     GROUP BY su.id ORDER BY gmv DESC, orders DESC LIMIT 10`;
  const viewedSql = `SELECT l.id, l.title, l.category, COALESCE(l.views, 0) AS all_time_views, COUNT(*) AS views
     FROM analytics_events e
     JOIN lots l ON l.id = e.lot_id
     JOIN users su ON su.id = l.seller_id
     WHERE e.name = '${EVENT_VIEW}' AND e.created_at >= ? AND e.created_at < ? AND NOT ${xl("l", "su")}
     GROUP BY l.id ORDER BY views DESC, l.title LIMIT 10`;
  const zeroSql = `SELECT e.query AS query, COUNT(*) AS n
     FROM analytics_events e
     WHERE e.name = '${EVENT_SEARCH_ZERO}' AND e.created_at >= ? AND e.created_at < ? AND e.query IS NOT NULL AND e.query != ''
     GROUP BY e.query ORDER BY n DESC, e.query LIMIT 60`;

  const rangeB = [from, to];
  const prevB = [prev_from, prev_to];

  const [
    gmv, gmvPrev, booked, bookedPrev, bundle, bundlePrev,
    users, usersPrev, newLots, newLotsPrev, active,
    offers, offersPrev, auctions, auctionsPrev,
    claims, claimsPrev, rets, retsPrev,
    tickets, flags,
    views, viewsPrev, favs, favsPrev, checkouts, checkoutsPrev, confirmed, confirmedPrev,
    dailyGmv, dailyOrders, dailySignups, dailyListings,
    categories, sellers, listings, zero_searches,
    snapPrev,
  ] = await Promise.all([
    first(env, gmvSql, rangeB), first(env, gmvSql, prevB),
    first(env, bookedSql, rangeB), first(env, bookedSql, prevB),
    first(env, bundleSql, rangeB), first(env, bundleSql, prevB),
    first(env, usersSql, rangeB), first(env, usersSql, prevB),
    first(env, newLotsSql, rangeB), first(env, newLotsSql, prevB),
    first(env, activeSql),
    first(env, offersSql, rangeB), first(env, offersSql, prevB),
    first(env, auctionSql, rangeB), first(env, auctionSql, prevB),
    first(env, claimsSql, rangeB), first(env, claimsSql, prevB),
    first(env, returnsSql, rangeB), first(env, returnsSql, prevB),
    first(env, ticketsSql), first(env, flagsSql),
    first(env, viewsSql, rangeB), first(env, viewsSql, prevB),
    first(env, favSql, rangeB), first(env, favSql, prevB),
    first(env, checkoutSql, rangeB), first(env, checkoutSql, prevB),
    first(env, confirmedCountSql, rangeB), first(env, confirmedCountSql, prevB),
    all(env, dailyGmvSql, rangeB), all(env, dailyOrdersSql, rangeB),
    all(env, dailySignupsSql, rangeB), all(env, dailyListingsSql, rangeB),
    all(env, catSql, rangeB), all(env, sellerSql, rangeB),
    all(env, viewedSql, rangeB), all(env, zeroSql, rangeB),
    snapshotOn(env, prev_to, demo),
  ]);

  const rate = (n, d) => (num(d) > 0 ? num(n) / num(d) : 0);
  const aov = (row) => (num(row && row.n) > 0 ? Math.round(num(row.gmv) / num(row.n)) : 0);

  const kpis = {
    gmv_confirmed: kpi(gmv && gmv.gmv, gmvPrev && gmvPrev.gmv),
    fee_revenue: kpi(gmv && gmv.fee, gmvPrev && gmvPrev.fee),
    orders: kpi(booked && booked.n, bookedPrev && bookedPrev.n),
    aov: kpi(aov(booked), aov(bookedPrev)),
    new_users: kpi(users && users.n, usersPrev && usersPrev.n),
    active_listings: kpi(active && active.n, snapPrev && snapPrev.active_listings),
    new_listings: kpi(newLots && newLots.n, newLotsPrev && newLotsPrev.n),
    offers_made: kpi(offers && offers.made, offersPrev && offersPrev.made),
    offers_accepted_pct: kpi(rate(offers && offers.accepted, offers && offers.made), rate(offersPrev && offersPrev.accepted, offersPrev && offersPrev.made), { rate: true }),
    auction_sell_through: kpi(rate(auctions && auctions.sold, auctions && auctions.ended), rate(auctionsPrev && auctionsPrev.sold, auctionsPrev && auctionsPrev.ended), { rate: true }),
    bundle_share: kpi(rate(bundle && bundle.bundle_gmv, bundle && bundle.gmv), rate(bundlePrev && bundlePrev.bundle_gmv, bundlePrev && bundlePrev.gmv), { rate: true }),
    claim_rate: kpi(rate(claims && claims.n, booked && booked.n), rate(claimsPrev && claimsPrev.n, bookedPrev && bookedPrev.n), { rate: true }),
    return_rate: kpi(rate(rets && rets.n, booked && booked.n), rate(retsPrev && retsPrev.n, bookedPrev && bookedPrev.n), { rate: true }),
    open_tickets: kpi(tickets && tickets.n, snapPrev && snapPrev.open_tickets),
    moderation_queue: kpi(flags && flags.n, snapPrev && snapPrev.moderation_queue),
  };
  // Extra counts used by the UI subtitles and tests (not shown as primary tiles).
  kpis._counts = {
    confirmed_orders: num(gmv && gmv.n),
    confirmed_orders_prev: num(gmvPrev && gmvPrev.n),
    offers_accepted: num(offers && offers.accepted),
    auctions_sold: num(auctions && auctions.sold),
    auctions_ended: num(auctions && auctions.ended),
    bundle_gmv: num(bundle && bundle.bundle_gmv),
    booked_gmv: num(booked && booked.gmv),
    claims: num(claims && claims.n),
    returns: num(rets && rets.n),
  };

  const funnel = [
    { key: "views", label: "Listing views", value: num(views && views.n), prev: num(viewsPrev && viewsPrev.n) },
    { key: "favorites", label: "Favorites", value: num(favs && favs.n), prev: num(favsPrev && favsPrev.n) },
    { key: "offers", label: "Offers made", value: num(offers && offers.made), prev: num(offersPrev && offersPrev.made) },
    { key: "checkout", label: "Checkout started", value: num(checkouts && checkouts.n), prev: num(checkoutsPrev && checkoutsPrev.n) },
    { key: "orders", label: "Orders", value: num(booked && booked.n), prev: num(bookedPrev && bookedPrev.n) },
    { key: "confirmed", label: "Confirmed", value: num(confirmed && confirmed.n), prev: num(confirmedPrev && confirmedPrev.n) },
  ];

  const daily = fillDays(from, to, dailyGmv, dailyOrders, dailySignups, dailyListings);

  return {
    include_demo: demo,
    kpis,
    funnel,
    daily,
    tables: {
      categories: (categories || []).map((r) => ({ category: r.category, gmv: num(r.gmv), orders: num(r.orders) })),
      sellers: (sellers || []).map((r) => ({ seller_id: r.seller_id, name: r.name || r.username || "Seller", username: r.username || "", gmv: num(r.gmv), orders: num(r.orders) })),
      listings: (listings || []).map((r) => ({ id: r.id, title: r.title, category: r.category || "", views: num(r.views), all_time_views: num(r.all_time_views) })),
      zero_searches: (zero_searches || []).filter((r) => !isTestQuery(r.query)).slice(0, 10).map((r) => ({ query: r.query, count: num(r.n) })),
    },
  };
};

const dayExpr = (col) => `strftime('%Y-%m-%d', ${col}, 'unixepoch')`;

const fillDays = (from, to, gmv, orders, signups, listings) => {
  const by = (rows, key) => {
    const m = new Map();
    for (const r of rows || []) if (r.day) m.set(r.day, r);
    return m;
  };
  const g = by(gmv), o = by(orders), s = by(signups), l = by(listings);
  const out = [];
  for (let t = from; t < to; t += 86400) {
    const day = dayKey(t);
    const gr = g.get(day) || {};
    const or = o.get(day) || {};
    const sr = s.get(day) || {};
    const lr = l.get(day) || {};
    out.push({
      day,
      gmv: num(gr.gmv),
      confirmed: num(gr.confirmed),
      orders: num(or.orders),
      booked: num(or.booked),
      signups: num(sr.signups),
      listings: num(lr.listings),
    });
  }
  return out;
};

const snapshotOn = async (env, at, includeDemo) => {
  const day = dayKey(at - 1); // last day of the previous period
  const demo = includeDemo ? 1 : 0;
  try {
    const { results } = await env.DB.prepare(
      "SELECT metric, value FROM analytics_daily WHERE day = ? AND include_demo = ? AND metric IN ('active_listings', 'open_tickets', 'moderation_queue')"
    ).bind(day, demo).all();
    const out = {};
    for (const r of results || []) out[r.metric] = num(r.value);
    return Object.keys(out).length ? out : null;
  } catch (_e) {
    return null;
  }
};

/** Rewrite rollup rows for a UTC day (and optionally backfill missing recent days). */
export const rollupDay = async (env, dayStart, includeDemo) => {
  const demo = !!includeDemo;
  const from = startOfUtcDay(dayStart);
  const to = from + 86400;
  const day = dayKey(from);
  const xu = excludedUserSql("u", demo);
  const xl = excludedLotSql("l", "su", demo);
  const xo = excludedOrderSql("bu", "su", "l", demo);
  const orderJoin = `FROM orders o JOIN users bu ON bu.id = o.buyer_id JOIN users su ON su.id = o.seller_id JOIN lots l ON l.id = o.lot_id
     WHERE ${PLACED} AND NOT ${xo}`;
  const gmv = await first(env, `SELECT COALESCE(SUM(o.amount), 0) AS v ${orderJoin} AND o.status = 'confirmed' AND o.confirmed_at >= ? AND o.confirmed_at < ?`, [from, to]);
  const orders = await first(env, `SELECT COUNT(*) AS v ${orderJoin} AND o.created_at >= ? AND o.created_at < ?`, [from, to]);
  const signups = await first(env, `SELECT COUNT(*) AS v FROM users u WHERE u.created_at >= ? AND u.created_at < ? AND NOT ${xu}`, [from, to]);
  const listings = await first(env, `SELECT COUNT(*) AS v FROM lots l JOIN users su ON su.id = l.seller_id WHERE l.created_at >= ? AND l.created_at < ? AND l.status NOT IN ('deleted', 'draft', 'scheduled') AND NOT ${xl}`, [from, to]);
  const views = await first(env, `SELECT COUNT(*) AS v FROM analytics_events e LEFT JOIN lots l ON l.id = e.lot_id LEFT JOIN users su ON su.id = l.seller_id WHERE e.name = '${EVENT_VIEW}' AND e.created_at >= ? AND e.created_at < ? AND (e.lot_id IS NULL OR NOT ${xl})`, [from, to]);
  const active = await first(env, `SELECT COUNT(*) AS v FROM lots l JOIN users su ON su.id = l.seller_id WHERE l.status = 'active' AND NOT ${xl}`);
  const tickets = await first(env, `SELECT COUNT(*) AS v FROM support_tickets t JOIN users u ON u.id = t.user_id WHERE ${OPEN_TICKETS} AND NOT ${xu}`);
  const flags = await first(env, `SELECT COUNT(*) AS v FROM moderation_flags f WHERE f.status = 'open'`);
  const rows = {
    gmv_confirmed: num(gmv && gmv.v),
    orders: num(orders && orders.v),
    signups: num(signups && signups.v),
    listings: num(listings && listings.v),
    views: num(views && views.v),
    active_listings: num(active && active.v),
    open_tickets: num(tickets && tickets.v),
    moderation_queue: num(flags && flags.v),
  };
  const flag = demo ? 1 : 0;
  for (const [metric, value] of Object.entries(rows)) {
    await env.DB.prepare(
      `INSERT INTO analytics_daily (day, include_demo, metric, value) VALUES (?, ?, ?, ?)
       ON CONFLICT(day, include_demo, metric) DO UPDATE SET value = excluded.value`
    ).bind(day, flag, metric, value).run();
  }
  return { day, include_demo: demo, ...rows };
};

export const rollupAnalytics = async (env, nowSec) => {
  const now = Number(nowSec) || Math.floor(Date.now() / 1000);
  const today = startOfUtcDay(now);
  // Always refresh today and yesterday (late confirms) for both demo modes.
  for (const t of [today - 86400, today]) {
    await rollupDay(env, t, false);
    await rollupDay(env, t, true);
  }
  // Backfill at most 10 older days per cron tick so a single run stays short.
  const oldest = today - 90 * 86400;
  let existing = [];
  try {
    existing = (await env.DB.prepare("SELECT DISTINCT day FROM analytics_daily WHERE include_demo = 0 AND day >= ?").bind(dayKey(oldest)).all()).results || [];
  } catch (_e) { existing = []; }
  const have = new Set(existing.map((r) => r.day));
  let filled = 0;
  for (let t = oldest; t < today - 86400 && filled < 10; t += 86400) {
    if (have.has(dayKey(t))) continue;
    await rollupDay(env, t, false);
    await rollupDay(env, t, true);
    filled++;
  }
};

export const toCsv = (rows, columns) => {
  const esc = (v) => {
    const s = v == null ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const header = columns.map((c) => esc(c.label)).join(",");
  const lines = (rows || []).map((r) => columns.map((c) => esc(r[c.key])).join(","));
  return [header, ...lines].join("\n") + "\n";
};

export const TABLE_COLUMNS = {
  categories: [
    { key: "category", label: "Category" },
    { key: "gmv", label: "GMV (cents)" },
    { key: "orders", label: "Orders" },
  ],
  sellers: [
    { key: "name", label: "Seller" },
    { key: "username", label: "Username" },
    { key: "seller_id", label: "Seller id" },
    { key: "gmv", label: "GMV (cents)" },
    { key: "orders", label: "Orders" },
  ],
  listings: [
    { key: "title", label: "Listing" },
    { key: "id", label: "Listing id" },
    { key: "category", label: "Category" },
    { key: "views", label: "Views in period" },
    { key: "all_time_views", label: "All-time views" },
  ],
  zero_searches: [
    { key: "query", label: "Query" },
    { key: "count", label: "Zero-result searches" },
  ],
};

const cacheKey = (from, to, includeDemo) => `analytics:overview:${from}:${to}:${includeDemo ? 1 : 0}`;

export const cachedOverview = async (env, bounds, includeDemo, nowSec) => {
  const now = Number(nowSec) || Math.floor(Date.now() / 1000);
  const key = cacheKey(bounds.from, bounds.to, includeDemo);
  try {
    const row = await env.DB.prepare("SELECT value, expires_at FROM app_cache WHERE key = ?").bind(key).first();
    if (row && row.expires_at > now) return { ...JSON.parse(row.value), cached: true };
  } catch (_e) { /* app_cache may be missing in tests */ }
  const data = await computeOverview(env, { ...bounds, includeDemo });
  const payload = { range: { from: bounds.from, to: bounds.to, days: bounds.days, prev_from: bounds.prev_from, prev_to: bounds.prev_to, label: bounds.range }, ...data, cached: false };
  try {
    await env.DB.prepare(
      "INSERT INTO app_cache (key, value, expires_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, expires_at = excluded.expires_at"
    ).bind(key, JSON.stringify({ ...payload, cached: undefined }), now + CACHE_TTL_SEC).run();
  } catch (_e) { /* best-effort cache */ }
  return payload;
};

export const bustOverviewCache = async (env) => {
  try { await env.DB.prepare("DELETE FROM app_cache WHERE key LIKE 'analytics:overview:%'").run(); } catch (_e) { /* ignore */ }
};

export async function handleAnalyticsRoutes({ path, request, url, env, now, userIdFromRequest, isAdmin, rateAllow, json, ctx, clientIp, cors = {} }) {
  if (path === "/api/analytics/events" && request.method === "POST") {
    if (!(await rateAllow(env, `analytics:event:ip:${clientIp || "unknown"}`, 120, 3600, now))) {
      return json({ error: "Too many attempts. Try again later." }, 429);
    }
    const body = await request.json().catch(() => ({}));
    const name = String(body.name || "");
    if (!EVENT_NAMES.has(name)) return json({ error: "Unknown event" }, 400);
    const ok = await logEvent(env, { name, lotId: body.lot_id, query: body.query, at: now });
    return json({ ok: !!ok }, ok ? 201 : 400);
  }

  if (!path.startsWith("/api/admin/analytics")) return null;
  const userId = await userIdFromRequest();
  if (!userId) return json({ error: "Sign in" }, 401);
  if (!(await isAdmin(userId))) return json({ error: "Admin only" }, 403);

  const includeDemo = url.searchParams.get("include_demo") === "1" || url.searchParams.get("include_demo") === "true";
  const bounds = parseRange({
    range: url.searchParams.get("range") || "30",
    from: url.searchParams.get("from"),
    to: url.searchParams.get("to"),
  }, now);
  if (bounds.error) return json({ error: bounds.error }, 400);

  if (path === "/api/admin/analytics" && request.method === "GET") {
    const data = await cachedOverview(env, bounds, includeDemo, now);
    return json(data, 200, { "Cache-Control": "private, max-age=30" });
  }

  if (path === "/api/admin/analytics/export" && request.method === "GET") {
    const table = String(url.searchParams.get("table") || "");
    const cols = TABLE_COLUMNS[table];
    if (!cols) return json({ error: "Unknown table" }, 400);
    const data = await cachedOverview(env, bounds, includeDemo, now);
    const rows = (data.tables && data.tables[table]) || [];
    const csv = toCsv(rows, cols);
    const name = `lot-ly-${table}-${dayKey(bounds.from)}-to-${dayKey(bounds.to - 1)}.csv`;
    return new Response(csv, {
      status: 200,
      headers: {
        ...cors,
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${name}"`,
        "Cache-Control": "private, no-store",
      },
    });
  }
  return json({ error: "Not found" }, 404);
}
