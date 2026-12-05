// Feature 38: price research. Pure helpers shared by the API and the tests. No I/O.
//
// Comparable matching: the API loads a small, indexed pool of recent sold (or active) listings from the same category;
// these helpers score each one on brand, condition and title terms, keep the close matches, and summarise their prices.

const STOP = new Set([
  "the", "and", "for", "with", "from", "this", "that", "new", "used", "size", "very", "good", "great", "like", "item", "lot",
  "set", "pair", "pack", "mens", "men", "womens", "women", "kids", "one", "two", "all", "any", "has", "have", "are", "was",
  "not", "but", "you", "your", "our", "out", "off", "per", "inch", "vintage", "style", "color", "condition",
]);

/** Distinct lower-case words (3+ letters or digits) worth matching on. */
export const titleTerms = (title) => {
  const seen = new Set();
  for (const raw of String(title || "").toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw.length < 3 || STOP.has(raw) || seen.has(raw)) continue;
    seen.add(raw);
  }
  return [...seen];
};

const CONDITION_RANK = { new_with_tags: 5, new_without_tags: 4, very_good: 3, good: 2, satisfactory: 1 };
const CONDITION_ALIAS = { new: "new_with_tags", "like new": "very_good", like_new: "very_good", "like-new": "very_good", fair: "satisfactory" };
export const conditionRank = (c) => {
  const k = String(c || "").trim().toLowerCase().replace(/\s+/g, "_");
  const id = CONDITION_ALIAS[String(c || "").trim().toLowerCase()] || CONDITION_ALIAS[k] || k;
  return CONDITION_RANK[id] || 0;
};

const norm = (s) => String(s || "").trim().toLowerCase();

/**
 * How closely `cand` matches `target`: brand +4, title terms up to +6 (share of the target's terms), condition +2 (same) or +1
 * (one step apart). `matched` says whether it clears the bar (a brand match, or at least two shared title terms, or half of
 * a short title).
 */
export const scoreComparable = (target, cand) => {
  const tTerms = target.terms || titleTerms(target.title);
  const cTerms = new Set(cand.terms || titleTerms(cand.title));
  const shared = tTerms.filter((t) => cTerms.has(t)).length;
  const termScore = tTerms.length ? (6 * shared) / tTerms.length : 0;
  const brandMatch = !!norm(target.brand) && norm(target.brand) === norm(cand.brand);
  const tr = conditionRank(target.condition), cr = conditionRank(cand.condition);
  const condScore = tr && cr ? (tr === cr ? 2 : Math.abs(tr - cr) === 1 ? 1 : 0) : 0;
  const matched = brandMatch ? shared >= 1 || tTerms.length === 0 : (shared >= 2 || (tTerms.length > 0 && tTerms.length <= 2 && shared >= 1));
  return { score: (brandMatch ? 4 : 0) + termScore + condScore, matched, shared, brandMatch };
};

/** The best `limit` close matches from `pool`, best score first, newer first on ties. `when` is the sort-date field. */
export const pickComparables = (target, pool, { limit = 8, when = "sold_at", excludeId = null } = {}) => {
  const t = { ...target, terms: target.terms || titleTerms(target.title) };
  const out = [];
  for (const cand of pool || []) {
    if (!cand || cand.id === excludeId) continue;
    const s = scoreComparable(t, cand);
    if (!s.matched) continue;
    out.push({ cand, score: s.score });
  }
  out.sort((a, b) => b.score - a.score || (Number(b.cand[when]) || 0) - (Number(a.cand[when]) || 0) || String(a.cand.id).localeCompare(String(b.cand.id)));
  return out.slice(0, limit).map((x) => x.cand);
};

const quantile = (sorted, p) => {
  if (!sorted.length) return null;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * p;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};

/**
 * Median and interquartile range of a list of prices in cents. With five or more prices, values outside 1.5 x IQR of the
 * quartiles are ignored as outliers (a $1 typo, a $900 mispriced listing).
 */
export const priceStats = (prices) => {
  const all = (prices || []).map(Number).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => a - b);
  if (!all.length) return null;
  let use = all;
  if (all.length >= 5) {
    const q1 = quantile(all, 0.25), q3 = quantile(all, 0.75), iqr = q3 - q1;
    const kept = all.filter((n) => n >= q1 - 1.5 * iqr && n <= q3 + 1.5 * iqr);
    if (kept.length >= 3) use = kept;
  }
  const round = (n) => Math.round(n);
  return {
    n: use.length, dropped: all.length - use.length,
    min: use[0], max: use[use.length - 1],
    q1: round(quantile(use, 0.25)), median: round(quantile(use, 0.5)), q3: round(quantile(use, 0.75)),
  };
};

/** Round to a friendly retail price: whole dollars under $100, nearest $5 above (never below $1). */
export const friendlyCents = (cents) => {
  const dollars = Math.max(1, Number(cents) / 100);
  const r = dollars < 100 ? Math.round(dollars) : Math.round(dollars / 5) * 5;
  return Math.max(100, r * 100);
};

export const MIN_SOLID_COMPS = 3;

/**
 * Chooses and summarises the evidence for a suggested price.
 * `sold` and `active` are already-matched comparables ({ price, ... } in cents). Sold sales win once there are at least
 * three; otherwise three or more similar active listings; otherwise whatever sold comps exist, then active ones.
 */
export const suggestPrice = ({ sold = [], active = [] }) => {
  const soldPrices = sold.map((c) => c.price), activePrices = active.map((c) => c.price);
  let source = null;
  if (soldPrices.length >= MIN_SOLID_COMPS) source = "sold";
  else if (activePrices.length >= MIN_SOLID_COMPS) source = "active";
  else if (soldPrices.length) source = "sold";
  else if (activePrices.length) source = "active";
  if (!source) return { source: null, n: 0, note: "Not enough similar items to suggest a price yet." };
  const stats = priceStats(source === "sold" ? soldPrices : activePrices);
  const low = friendlyCents(stats.n >= 3 ? stats.q1 : stats.min);
  const high = Math.max(low, friendlyCents(stats.n >= 3 ? stats.q3 : stats.max));
  const mid = Math.min(high, Math.max(low, friendlyCents(stats.median)));
  const noun = source === "sold" ? (stats.n === 1 ? "sale" : "sales") : (stats.n === 1 ? "active listing" : "active listings");
  return {
    source, n: stats.n, low, mid, high, min: stats.min, max: stats.max,
    confidence: stats.n >= 8 ? "high" : stats.n >= 3 ? "medium" : "low",
    note: `Based on ${stats.n} similar ${source === "sold" ? "recent " : ""}${noun}${source === "active" ? " (no recent sales to go on)" : ""}.`,
  };
};
