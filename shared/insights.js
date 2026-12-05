// Feature 40: seller insights. Pure helpers shared by the API, the SPA and the tests. No I/O.
//   - priceNudge:  is an active fixed-price listing priced well above the typical range for similar items?
//   - trend/chart: a small scatter of similar sold prices over time, plus the text for screen readers
//   - sales sources: how an order came about (Buy now, Buy It Now, auction win, offer, auto-accepted offer, bundle)

export const NUDGE_MIN_COMPS = 3 // evidence needed before we say anything
export const NUDGE_OVER_HIGH = 1.1 // more than 10% above the top of the typical range...
export const NUDGE_OVER_TYPICAL = 1.25 // ...and more than 25% above the typical (median) price

/**
 * `suggestion` is the result of suggestPrice() ({ source, n, low, mid, high }), all cents. Returns null when the listing is
 * fine (or there is not enough evidence), otherwise the numbers the UI needs, including the price to lower to (the top of the
 * typical range, so the drop is the smallest one that gets back in range).
 */
export const priceNudge = (price, suggestion) => {
  const p = Number(price);
  if (!suggestion || !suggestion.source || !(suggestion.n >= NUDGE_MIN_COMPS)) return null;
  if (!Number.isFinite(p) || p <= 0) return null;
  const { low, mid, high } = suggestion;
  if (!(high > 0) || !(mid > 0)) return null;
  if (p <= Math.max(high * NUDGE_OVER_HIGH, mid * NUDGE_OVER_TYPICAL)) return null;
  const suggested = high;
  if (suggested >= p || p - suggested < 100) return null;
  return {
    price: p, low, mid, high, suggested, saves: p - suggested,
    over_pct: Math.round((p / mid - 1) * 100), source: suggestion.source, n: suggestion.n,
  };
};

/** Ascending-by-date { t, p } points (seconds, cents) from sold comparables. */
export const trendPoints = (comps) => (comps || [])
  .map((c) => ({ t: Number(c.sold_at), p: Number(c.price) }))
  .filter((x) => Number.isFinite(x.t) && x.t > 0 && Number.isFinite(x.p) && x.p > 0)
  .sort((a, b) => a.t - b.t || a.p - b.p);

const median = (nums) => {
  const s = [...nums].sort((a, b) => a - b);
  if (!s.length) return null;
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
};

export const shortDate = (t) => new Date(Number(t) * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dollars = (c) => "$" + (Math.round(Number(c)) / 100).toFixed(Number(c) % 100 === 0 ? 0 : 2);

/**
 * Geometry for the scatter chart. Everything is computed here so tests can pin it down and the SVG stays dumb.
 * `marker` (optional, cents) draws a reference line for the owner's own price.
 */
export const buildChart = (points, { width = 320, height = 168, marker = null } = {}) => {
  const pts = (points || []).filter((x) => x && x.t > 0 && x.p > 0);
  if (pts.length < 2) return null;
  const m = { l: 46, r: 12, t: 12, b: 28 };
  const iw = width - m.l - m.r, ih = height - m.t - m.b;
  const prices = pts.map((x) => x.p);
  const mk = Number(marker) > 0 ? Number(marker) : null;
  const lo = Math.min(...prices, ...(mk ? [mk] : []));
  const hi = Math.max(...prices, ...(mk ? [mk] : []));
  const pad = (hi - lo) * 0.15 || hi * 0.2;
  const y0 = Math.max(0, lo - pad), y1 = hi + pad;
  const tMin = Math.min(...pts.map((x) => x.t)), tMax = Math.max(...pts.map((x) => x.t));
  const X = (t) => Math.round((m.l + (tMax === tMin ? iw / 2 : ((t - tMin) / (tMax - tMin)) * iw)) * 10) / 10;
  const Y = (p) => Math.round((m.t + ih - ((p - y0) / (y1 - y0)) * ih) * 10) / 10;
  const med = median(prices);
  // Axis labels sit on whole dollars so they read cleanly ($20, $55, $90 rather than $18.60).
  const ticks = [y0 + (y1 - y0) * 0.1, (y0 + y1) / 2, y1 - (y1 - y0) * 0.1].map((v) => { const r = Math.max(0, Math.round(v / 100) * 100); return { y: Y(r), label: dollars(r) }; });
  return {
    width, height, plot: { x: m.l, y: m.t, w: iw, h: ih },
    dots: pts.map((x) => ({ x: X(x.t), y: Y(x.p), t: x.t, p: x.p })),
    median: med, medianY: Y(med), markerY: mk ? Y(mk) : null, marker: mk,
    yTicks: ticks,
    xTicks: [{ x: X(tMin), label: shortDate(tMin), anchor: "start" }, { x: X(tMax), label: shortDate(tMax), anchor: "end" }],
    summary: `${pts.length} similar items sold between ${shortDate(tMin)} and ${shortDate(tMax)}, from ${dollars(Math.min(...prices))} to ${dollars(Math.max(...prices))}, typically ${dollars(med)}.`,
  };
};

// ---- Sales breakdown ----
export const SALE_SOURCES = [
  { key: "buy_now", label: "Buy now" },
  { key: "buy_it_now", label: "Buy It Now (auction)" },
  { key: "auction", label: "Auction win" },
  { key: "offer", label: "Accepted offer" },
  { key: "auto_offer", label: "Auto-accepted offer" },
  { key: "bundle", label: "Bundle" },
];
export const SALES_RANGES = [
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
  { days: 365, label: "1 year" },
];
export const DEFAULT_RANGE_DAYS = 30;
export const parseRangeDays = (raw) => {
  const n = parseInt(raw, 10);
  return SALES_RANGES.some((r) => r.days === n) ? n : DEFAULT_RANGE_DAYS;
};

/** Which source bucket an order belongs to. Bundles win over how the bundle was agreed. */
export const saleSourceOf = (o) => {
  if (Number(o && o.item_count) > 1) return "bundle";
  const s = String((o && o.source) || "");
  if (s === "auction_bin") return "buy_it_now";
  if (s === "auction" || s === "second_chance") return "auction";
  if (s === "offer") return o.auto_offer ? "auto_offer" : "offer";
  if (s === "bundle") return "bundle";
  return "buy_now";
};

/** Zero-filled rows in display order from grouped { k, n, total } rows, plus the overall totals and each row's share. */
export const shapeBreakdown = (groups) => {
  const by = new Map((groups || []).map((g) => [g.k, g]));
  const rows = SALE_SOURCES.map((s) => ({ key: s.key, label: s.label, count: Number(by.get(s.key)?.n) || 0, total: Number(by.get(s.key)?.total) || 0 }));
  const count = rows.reduce((a, r) => a + r.count, 0);
  const total = rows.reduce((a, r) => a + r.total, 0);
  for (const r of rows) r.share = total ? Math.round((r.total / total) * 100) : 0;
  return { rows, count, total };
};
