// Feature 43(c): the seller's sales export. One row per order line (a bundle has one row per item), streamed in pages
// so a big range never sits in memory, and capped so one download can never run away with D1 reads.

export const CSV_MAX_ROWS = 10000;
export const CSV_MAX_DAYS = 366;
const PAGE = 500;
const DAY = 86400;

export const CSV_HEADER = ["date", "order_id", "item", "variant", "quantity", "source", "price", "discount", "shipping", "fees", "net", "status", "buyer"];

export const csvCell = (v, text = false) => {
  let s = v == null ? "" : String(v);
  // spreadsheet formula injection: seller/buyer-typed text starting with = + - @ is shown as text
  if (text && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const dollars = (cents) => (Number(cents || 0) / 100).toFixed(2);
const dateOf = (ts, offsetMin) => new Date((Number(ts) - (Number(offsetMin) || 0) * 60) * 1000).toISOString().slice(0, 10);

/** from / to are inclusive YYYY-MM-DD dates in the viewer's time zone (tz = the browser's getTimezoneOffset, minutes). */
export const parseSalesRange = (q, now) => {
  const tz = Math.max(-840, Math.min(840, parseInt(q.tz, 10) || 0));
  const dayStart = (iso) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return null;
    const t = Date.parse(iso + "T00:00:00Z");
    return Number.isFinite(t) ? Math.floor(t / 1000) + tz * 60 : null;
  };
  let from = dayStart(q.from), toStart = dayStart(q.to);
  if (from == null && toStart == null && q.days) {
    const d = Math.max(1, Math.min(CSV_MAX_DAYS, parseInt(q.days, 10) || 30));
    return { from: now - d * DAY, to: now + 1, tz, label: `last-${d}-days` };
  }
  if (from == null) return { error: "Choose a start date for the export" };
  const to = toStart == null ? now + 1 : toStart + DAY; // exclusive end = the day after the "to" date
  if (to <= from) return { error: "The end date can't be before the start date" };
  if (to - from > CSV_MAX_DAYS * DAY + 1) return { error: `Choose a range of at most ${CSV_MAX_DAYS} days` };
  return { from, to, tz, label: `${q.from}_to_${q.to || dateOf(now, tz)}` };
};

const statusOf = (o) => {
  if (o.status === "refunded") return o.cancel_reason === "nonpayment" ? "cancelled_unpaid" : (o.cancelled_at ? "cancelled" : "refunded");
  return o.status;
};

/** Turn one joined row into CSV text. The order's shipping and discount sit on its first line so the lines add up to the payout. */
export const salesCsvLine = (r, tz = 0) => {
  const first = Number(r.position) === Number(r.first_position);
  const dead = r.status === "refunded";
  const price = Number(r.line_price) || 0;
  const discount = first ? Number(r.discount) || 0 : 0;
  const shipping = first ? Number(r.shipping) || 0 : 0;
  const net = dead ? 0 : price - discount + shipping; // sellers pay no fees: the buyer pays the Buyer Protection fee
  return [
    dateOf(r.created_at, tz), r.order_id, csvCell(r.item_title || "", true), csvCell(r.variant_label || "", true), Number(r.quantity) || 1, r.src,
    dollars(price), dollars(discount), dollars(shipping), "0.00", dollars(net), statusOf(r),
    csvCell(r.buyer_handle ? "@" + String(r.buyer_handle).replace(/^@/, "") : ""),
  ].map((c) => (typeof c === "string" || typeof c === "number" ? String(c) : "")).join(",");
};

export const SALES_SQL = `
  SELECT o.id AS order_id, o.created_at, o.status, o.cancel_reason, o.cancelled_at, o.shipping, o.discount,
    oi.id AS item_id, oi.position, oi.price AS line_price, COALESCE(oi.quantity, 1) AS quantity, oi.variant_label,
    COALESCE(oi.title, l.title) AS item_title,
    (SELECT MIN(p.position) FROM order_items p WHERE p.order_id = o.id) AS first_position,
    COALESCE(u.username, u.name) AS buyer_handle,
    CASE
      WHEN o.item_count > 1 THEN 'bundle'
      WHEN o.source = 'auction_bin' THEN 'buy_it_now'
      WHEN o.source IN ('auction', 'second_chance') THEN 'auction'
      WHEN o.source = 'offer' THEN CASE WHEN EXISTS (
          SELECT 1 FROM offers f WHERE f.lot_id = o.lot_id AND f.buyer_id = o.buyer_id AND f.status = 'accepted' AND f.auto_action = 'accepted'
        ) THEN 'auto_offer' ELSE 'offer' END
      WHEN o.source = 'bundle' THEN 'bundle'
      ELSE 'buy_now' END AS src
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.id
  LEFT JOIN lots l ON l.id = oi.lot_id
  LEFT JOIN users u ON u.id = o.buyer_id
  WHERE o.seller_id = ?1 AND o.created_at >= ?2 AND o.created_at < ?3
    AND (o.created_at > ?4 OR (o.created_at = ?4 AND oi.id > ?5))
  ORDER BY o.created_at ASC, oi.id ASC
  LIMIT ${PAGE}`;

/** A Response body that pulls one page of D1 at a time. Stops at CSV_MAX_ROWS and says so on the last line. */
export const salesCsvStream = (env, sellerId, { from, to, tz = 0 }) => {
  const enc = new TextEncoder();
  let cursorAt = from - 1, cursorId = "", sent = 0, started = false, done = false;
  return new ReadableStream({
    async pull(controller) {
      if (!started) { started = true; controller.enqueue(enc.encode(CSV_HEADER.join(",") + "\n")); return; }
      if (done) { controller.close(); return; }
      const { results } = await env.DB.prepare(SALES_SQL).bind(sellerId, from, to, cursorAt, cursorId).all();
      const rows = results || [];
      let out = "";
      for (const r of rows) {
        if (sent >= CSV_MAX_ROWS) break;
        out += salesCsvLine(r, tz) + "\n";
        sent += 1;
      }
      if (rows.length) { const last = rows[rows.length - 1]; cursorAt = last.created_at; cursorId = last.item_id; }
      if (rows.length < PAGE || sent >= CSV_MAX_ROWS) {
        done = true;
        if (sent >= CSV_MAX_ROWS && rows.length >= PAGE) out += csvCell(`# Export stopped at ${CSV_MAX_ROWS} rows. Choose a shorter date range for the rest.`) + "\n";
      }
      if (out) controller.enqueue(enc.encode(out));
      else if (done) controller.close();
    },
  });
};
