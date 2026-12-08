// Sales-tax groundwork (marketplace facilitator). Pure data and pure functions: no I/O, so the API, the tests and the
// admin screen all read the same numbers. Change thresholds HERE; nothing else hard-codes them.
//
// Sources (checked Dec 8, 2026):
//  STI  = Sales Tax Institute, "Economic Nexus State by State Chart", as of 8/1/2026 (thresholds, measurement periods, removed 200-transaction tests)
//  FYX  = fynex.ai, "Marketplace facilitator laws by state", rules as of Oct 29, 2026
//  NXR  = nexusrules.com, "Marketplace Facilitator Laws by State: 2026 Guide" (older on several states; used only as a tie-breaker)
//  Statutes read directly: Oklahoma 68 O.S. 1392-1396 and Connecticut Gen. Stat. 12-408e (Justia / cga.ct.gov).
// These are the marketplace thresholds as published by those charts. They are NOT legal advice; Levi decided no accountant.

/** Order statuses that count as a completed sale toward a threshold (paid or placed; never unpaid, cancelled or refunded). */
export const COUNTED_STATUSES = ["pending", "shipped", "delivered", "picked_up", "confirmed"];

export const ALERT_APPROACHING_PCT = 80;
export const ALERT_CROSSED_PCT = 100;

// code, name, dollars, transactions, logic ("or" | "and" | null), period ("calendar" | "r12"), confidence ("high" | "medium" | "low"), note
//  calendar = the current or the previous calendar year, whichever is higher (what most states say).
//  r12      = the last 12 months, rolling. Used where the state says "preceding 12 months" or "four quarters"; quarter-based
//             states (CT ends Sep 30, MN/VT/NY use whole quarters) are approximated by the rolling 12 months.
const ROWS = [
  ["AL", "Alabama", 250000, null, null, "calendar", "high", "Measured on the previous calendar year; duty starts the Jan 1 after crossing."],
  ["AZ", "Arizona", 100000, null, null, "calendar", "high", ""],
  ["AR", "Arkansas", 100000, 200, "or", "calendar", "high", ""],
  ["CA", "California", 500000, null, null, "calendar", "high", ""],
  ["CO", "Colorado", 100000, null, null, "calendar", "high", ""],
  ["CT", "Connecticut", 250000, null, null, "r12", "medium", "Marketplace facilitator test in Conn. Gen. Stat. 12-408e: $250,000 of facilitated sales in the prior 12 months. The charts show the remote-seller test ($100,000 AND 200 sales, 12 months ending Sep 30) instead; the statute was used. Verify."],
  ["DC", "District of Columbia", 100000, 200, "or", "calendar", "high", "Seen in STI and NXR."],
  ["FL", "Florida", 100000, null, null, "calendar", "high", "Measured on the previous calendar year."],
  ["GA", "Georgia", 100000, 200, "or", "calendar", "high", ""],
  ["HI", "Hawaii", 100000, 200, "or", "calendar", "medium", "Hawaii taxes the seller's gross receipts (General Excise Tax), not a retail sales tax; collection by a marketplace works differently. Confirm before turning on."],
  ["ID", "Idaho", 100000, null, null, "calendar", "high", ""],
  ["IL", "Illinois", 100000, null, null, "r12", "high", "STI: the 200-transaction test was removed Jan 1, 2026 (NXR still shows the old test)."],
  ["IN", "Indiana", 100000, null, null, "calendar", "high", "200-transaction test removed Jan 1, 2024."],
  ["IA", "Iowa", 100000, null, null, "calendar", "high", ""],
  ["KS", "Kansas", 100000, null, null, "calendar", "high", ""],
  ["KY", "Kentucky", 100000, null, null, "calendar", "medium", "STI: the 200-transaction test was removed Aug 1, 2026, very recent. NXR still shows it."],
  ["LA", "Louisiana", 100000, null, null, "calendar", "high", "200-transaction test removed Aug 1, 2023."],
  ["ME", "Maine", 100000, null, null, "calendar", "high", "200-transaction test removed Jan 1, 2022."],
  ["MD", "Maryland", 100000, 200, "or", "calendar", "high", ""],
  ["MA", "Massachusetts", 100000, null, null, "calendar", "high", ""],
  ["MI", "Michigan", 100000, 200, "or", "calendar", "high", "Measured on the previous calendar year."],
  ["MN", "Minnesota", 100000, 200, "or", "r12", "high", "Measured on 12 months ending the last completed quarter."],
  ["MS", "Mississippi", 250000, null, null, "r12", "high", ""],
  ["MO", "Missouri", 100000, null, null, "r12", "high", "Law effective Jan 1, 2023."],
  ["NE", "Nebraska", 100000, 200, "or", "calendar", "high", ""],
  ["NV", "Nevada", 100000, 200, "or", "calendar", "high", ""],
  ["NJ", "New Jersey", 100000, 200, "or", "calendar", "high", ""],
  ["NM", "New Mexico", 100000, null, null, "calendar", "medium", "New Mexico taxes the seller's gross receipts, not a retail sales tax. Confirm before turning on."],
  ["NY", "New York", 500000, 100, "and", "r12", "medium", "$500,000 AND more than 100 sales in the preceding four quarters (the count is 'more than 100', treated here as 100 or more)."],
  ["NC", "North Carolina", 100000, null, null, "calendar", "high", "200-transaction test removed Jul 1, 2024."],
  ["ND", "North Dakota", 100000, null, null, "calendar", "high", ""],
  ["OH", "Ohio", 100000, 200, "or", "calendar", "high", ""],
  ["OK", "Oklahoma", 10000, null, null, "r12", "high", "Oklahoma is different. 68 O.S. 1392(A): a marketplace facilitator with $10,000 or more of Oklahoma sales in the preceding 12 calendar months must file an election (collect, or notice and reporting). No election means notice and reporting (1392(F)). Lot-ly defaults to notice and reporting. The $100,000 test in the charts is for remote sellers."],
  ["PA", "Pennsylvania", 100000, null, null, "r12", "medium", "Charts say previous 12 months / prior calendar year; rolling 12 months used."],
  ["RI", "Rhode Island", 100000, 200, "or", "calendar", "high", "Measured on the immediately preceding calendar year."],
  ["SC", "South Carolina", 100000, null, null, "calendar", "high", ""],
  ["SD", "South Dakota", 100000, null, null, "calendar", "high", "Transaction test removed Jul 1, 2023."],
  ["TN", "Tennessee", 100000, null, null, "r12", "high", "Lowered from $500,000 to $100,000 Oct 1, 2020."],
  ["TX", "Texas", 500000, null, null, "r12", "high", "Preceding 12 calendar months."],
  ["UT", "Utah", 100000, null, null, "calendar", "medium", "STI: 200-transaction test removed Jul 1, 2025. FYX had not researched Utah. Verify."],
  ["VT", "Vermont", 100000, 200, "or", "r12", "high", "Prior four calendar quarters."],
  ["VA", "Virginia", 100000, 200, "or", "calendar", "high", ""],
  ["WA", "Washington", 100000, null, null, "calendar", "high", "Gross income test; the 200-transaction test was removed in 2019-2020."],
  ["WV", "West Virginia", 100000, 200, "or", "calendar", "medium", "STI and NXR say $100,000 or 200; FYX had not researched West Virginia. Verify."],
  ["WI", "Wisconsin", 100000, null, null, "calendar", "high", "200-transaction test removed Feb 20, 2021."],
  ["WY", "Wyoming", 100000, null, null, "calendar", "high", "200-transaction test removed Jul 1, 2024."],
];

/** States with no statewide sales tax. Orders are still counted for the records, but collection can never be turned on. */
const NO_TAX = [
  ["OR", "Oregon"], ["MT", "Montana"], ["NH", "New Hampshire"], ["DE", "Delaware"],
];

/** Alaska has no state sales tax; some cities and boroughs (Alaska Remote Seller Sales Tax Commission code) do. */
const ALASKA = { code: "AK", name: "Alaska", kind: "local_only", dollars: 100000, txns: null, logic: null, period: "calendar", confidence: "medium",
  source: "STI chart: $100,000, current or previous calendar year, 200-transaction test removed Jan 1, 2025. Local only.",
  note: "No state sales tax. Only cities and boroughs that joined the Alaska Remote Seller Sales Tax Commission code collect, and they are registered through that commission, not the state. Alerts here are a heads-up only." };

const SRC_MAIN = "STI economic nexus chart (8/1/2026); cross-checked with FYX and NXR";

export const STATE_THRESHOLDS = Object.freeze(
  [
    ...ROWS.map(([code, name, dollars, txns, logic, period, confidence, note]) => ({
      code, name, kind: "sales_tax", dollars, txns, logic, period, confidence, note,
      source: code === "OK" ? "68 O.S. 1392(A), 1392(F), 1393-1396 (Justia)" : code === "CT" ? "Conn. Gen. Stat. 12-408e (marketplace facilitator definition)" : SRC_MAIN,
    })),
    ALASKA,
    ...NO_TAX.map(([code, name]) => ({ code, name, kind: "no_tax", dollars: null, txns: null, logic: null, period: null, confidence: "high", source: "No statewide sales tax", note: "No statewide sales tax." })),
  ].sort((a, b) => a.name.localeCompare(b.name))
);

const BY_CODE = new Map(STATE_THRESHOLDS.map((s) => [s.code, s]));
export const thresholdFor = (code) => BY_CODE.get(String(code || "").toUpperCase()) || null;
export const trackedStates = () => STATE_THRESHOLDS.filter((s) => s.kind !== "no_tax");
/** States an admin can switch: every state that has sales tax, plus Alaska (local taxes only). */
export const canCollectIn = (code) => { const t = thresholdFor(code); return !!t && t.kind !== "no_tax"; };
export const hasSalesTax = canCollectIn;

/**
 * Is the admin's choice for a state "collect"? override: NULL/undefined = default. Default is collect everywhere there is sales tax
 * (Levi, Dec 8: "sales tax needs added at checkout always"). 0 = don't collect; for Oklahoma 0 = notice and reporting.
 */
export const collectByChoice = (code, override) => {
  if (!canCollectIn(code)) return false;
  if (override === null || override === undefined || override === "") return true;
  return Number(override) === 1;
};

/** Normalise a ship-to state to its 2-letter code ("ok", "Oklahoma" -> "OK"), or null when it isn't a state we know. */
export const stateCodeOf = (raw) => {
  const s = String(raw == null ? "" : raw).trim();
  if (!s) return null;
  const up = s.toUpperCase();
  if (BY_CODE.has(up)) return up;
  const hit = STATE_THRESHOLDS.find((t) => t.name.toUpperCase() === up);
  return hit ? hit.code : null;
};

/**
 * Progress toward a state's threshold as a whole percent (can exceed 100).
 * "or": the higher of the dollar and the count percentages. "and": the lower (both must be met). Dollars and cents are cents.
 */
export const progressPct = (rule, { cents = 0, orders = 0 } = {}) => {
  if (!rule || rule.kind === "no_tax" || !rule.dollars) return 0;
  const dollarPct = (Number(cents) / 100 / rule.dollars) * 100;
  if (!rule.txns || !rule.logic) return dollarPct;
  const countPct = (Number(orders) / rule.txns) * 100;
  return rule.logic === "and" ? Math.min(dollarPct, countPct) : Math.max(dollarPct, countPct);
};

export const STATUS_RANK = { ok: 0, approaching: 1, crossed: 2 };
export const statusForPct = (pct) => (pct >= ALERT_CROSSED_PCT ? "crossed" : pct >= ALERT_APPROACHING_PCT ? "approaching" : "ok");

/**
 * Evaluate one state. `buckets` = { r12: {cents, orders}, cy: {...}, py: {...} } (current calendar year, previous calendar year).
 * Calendar states use whichever of this year and last year is further along; rolling states use the last 12 months.
 * Returns { status, pct, basis, cents, orders }.
 */
export const evaluateState = (rule, buckets) => {
  if (!rule || rule.kind === "no_tax") return { status: "ok", pct: 0, basis: null, cents: 0, orders: 0 };
  const b = buckets || {};
  const cands = rule.period === "r12" ? [["r12", b.r12]] : [["cy", b.cy], ["py", b.py]];
  let best = { status: "ok", pct: 0, basis: cands[0][0], cents: 0, orders: 0 };
  for (const [basis, v] of cands) {
    const cents = Number(v && v.cents) || 0;
    const orders = Number(v && v.orders) || 0;
    const pct = progressPct(rule, { cents, orders });
    if (pct >= best.pct) best = { status: statusForPct(pct), pct, basis, cents, orders };
  }
  best.pct = Math.round(best.pct * 10) / 10;
  return best;
};

/** Calendar-year window starts (unix seconds, UTC) for `now`: this year, last year. */
export const yearStarts = (now) => {
  const y = new Date(Number(now) * 1000).getUTCFullYear();
  return { cy: Date.UTC(y, 0, 1) / 1000, py: Date.UTC(y - 1, 0, 1) / 1000, year: y };
};
export const ROLLING_SECONDS = 365 * 86400;

// ---- Oklahoma notice and reporting -------------------------------------------------------------------------------

export const OK_CODE = "OK";
/** The buyer-facing notice, 68 O.S. 1393(B)(2): says tax isn't collected, that use tax may be owed, and where to ask. */
export const OK_NOTICE_TEXT = "Lot-ly does not collect Oklahoma sales or use tax on this order. You may owe use tax to the Oklahoma Tax Commission.";
export const OK_NOTICE_MORE_URL = "https://oklahoma.gov/tax.html";
export const OK_NOTICE_MORE = "Ask the Oklahoma Tax Commission whether and how to pay use tax: oklahoma.gov/tax";

/** Who sees the Oklahoma notice: ship-to Oklahoma, the threshold crossed, and Lot-ly not actually collecting Oklahoma tax (collectingNow). */
/**
 * Who sees the Oklahoma notice: ship-to Oklahoma, an admin switched Oklahoma to notice and reporting (okRow.notice_mode), the threshold
 * crossed, and Lot-ly not actually collecting Oklahoma tax. Oklahoma now collects by default, so this is normally off.
 */
export const okNoticeApplies = (okRow, shipState, collectingNow = false) => !!okRow && !!okRow.notice_mode && stateCodeOf(shipState) === OK_CODE && okRow.status === "crossed" && !collectingNow;

// ---- CSV ---------------------------------------------------------------------------------------------------------

const csvCell = (v) => {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // keep spreadsheets from running a name as a formula
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export const toCsv = (header, rows) => [header.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))].join("\r\n") + "\r\n";
