/**
 * INFORM Consumers Act (15 U.S.C. 45f) rules and pure maths. No database, no network.
 * Source: https://www.law.cornell.edu/uscode/text/15/45f (also uscode.house.gov). Enforced by the FTC and state attorneys general.
 *
 *  - High-volume third party seller (45f(f)(3)): in any continuous 12-month period during the previous 24 months,
 *    200 or more discrete sales AND $5,000 or more gross revenue. Only sales paid through the marketplace count (45f(f)(3)(B)).
 *  - 45f(a)(1): within 10 days of qualifying the seller gives bank account (or payee name), contact info (an individual's name),
 *    a tax ID, and a working email and phone. Re-certified at least yearly, within 10 days of the notice.
 *  - 45f(a)(1)(C): after written/electronic notice and 10 days to comply, suspend future sales until they do.
 *  - 45f(a)(2): verify within 10 days of collecting.
 *  - 45f(b): sellers with $20,000+ annual gross revenue are disclosed to buyers (name, physical address, contact), with the
 *    partial-disclosure exceptions in 45f(b)(2). 45f(b)(3): every high-volume seller's listing carries a way to report
 *    suspicious activity by electronic AND telephone means.
 */

export const INFORM_MIN_SALES = 200;
export const INFORM_MIN_REVENUE_CENTS = 500000;       // $5,000
export const INFORM_DISCLOSE_MIN_CENTS = 2000000;     // $20,000
export const INFORM_DEADLINE_DAYS = 10;
export const INFORM_REMIND_DAYS = 5;                  // a reminder this many days before a deadline
export const INFORM_CERTIFY_EVERY_DAYS = 365;         // annual re-certification notice
export const INFORM_LOOKBACK_MONTHS = 24;
export const INFORM_WINDOW_MONTHS = 12;

/** Telephone line for reporting suspicious activity (45f(b)(3)). Levi has not set one up yet: fill in `number` when it exists. */
export const INFORM_REPORT_PHONE = { status: "pending setup", number: null };

const DAY = 86400;

/** Unix seconds `n` calendar months before `ts` (UTC). */
export const monthsBefore = (ts, n) => {
  const d = new Date(ts * 1000);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return Math.floor(d.getTime() / 1000);
};

/**
 * orders: [{ t: unix seconds, cents }] (paid, not refunded or cancelled). Returns
 *  { qualifies, qualifiedAt, best: { sales, cents, from, to }, trailing: { sales, cents } }.
 * A window is 12 calendar months long and must sit inside the previous 24 months, so it starts between 24 and 12 months ago
 * (a later start would run past today and only holds a subset of the newest window). Sliding a window's start forward to the
 * first order inside it never lowers either total, so starts are tried at each order time plus the newest legal start.
 * `qualifiedAt` is the time of the order that first completed both thresholds in the earliest qualifying window.
 */
export const evaluateHighVolume = (orders, now, opts = {}) => {
  const minSales = opts.minSales || INFORM_MIN_SALES;
  const minCents = opts.minCents || INFORM_MIN_REVENUE_CENTS;
  const list = (orders || []).filter((o) => o && Number.isFinite(Number(o.t)) && Number(o.t) <= now).map((o) => ({ t: Number(o.t), cents: Math.max(0, Number(o.cents) || 0) })).sort((a, b) => a.t - b.t);
  const oldest = monthsBefore(now, INFORM_LOOKBACK_MONTHS);
  const newestStart = monthsBefore(now, INFORM_WINDOW_MONTHS);
  const out = { qualifies: false, qualifiedAt: null, best: { sales: 0, cents: 0, from: null, to: null }, trailing: { sales: 0, cents: 0 } };
  for (const o of list) if (o.t >= newestStart) { out.trailing.sales += 1; out.trailing.cents += o.cents; }
  const n = list.length;
  if (!n) return out;
  const prefix = [0];
  for (const o of list) prefix.push(prefix[prefix.length - 1] + o.cents);
  const starts = [];
  for (let i = 0; i < n; i++) if (list[i].t >= oldest && list[i].t <= newestStart && (i === 0 || list[i].t !== list[i - 1].t)) starts.push(list[i].t);
  starts.push(newestStart);
  let bestHit = false;
  let lo = 0, hi = 0; // [lo, hi) holds orders inside the window
  for (const s of starts) {
    let end = monthsBefore(s, -INFORM_WINDOW_MONTHS);
    if (end >= now) end = now + 1; // the newest window includes orders placed right now
    while (lo < n && list[lo].t < s) lo++;
    if (hi < lo) hi = lo;
    while (hi < n && list[hi].t < end) hi++;
    const sales = hi - lo, cents = prefix[hi] - prefix[lo];
    const hit = sales >= minSales && cents >= minCents;
    if (hit && !out.qualifies) {
      // Earliest order in this window at which both totals are met.
      let a = lo + minSales - 1, b = hi - 1;
      let j = b;
      let l2 = a, r2 = b;
      while (l2 <= r2) { const mid = (l2 + r2) >> 1; if (prefix[mid + 1] - prefix[lo] >= minCents) { j = mid; r2 = mid - 1; } else l2 = mid + 1; }
      out.qualifies = true; out.qualifiedAt = list[Math.max(a, j)].t;
    }
    const better = (hit && !bestHit) || (hit === bestHit && (sales > out.best.sales || (sales === out.best.sales && cents > out.best.cents)));
    if (better) { out.best = { sales, cents, from: sales ? list[lo].t : null, to: sales ? list[hi - 1].t : null }; bestHit = hit; }
  }
  return out;
};

/** $20,000 annual disclosure test: a high-volume seller whose best 12-month window brought in $20,000 or more. */
export const needsDisclosure = (hv) => !!(hv && hv.qualifies && hv.best && hv.best.cents >= INFORM_DISCLOSE_MIN_CENTS);

/**
 * Where a seller is in the notice -> deadline -> suspension path. Pure.
 * s: { enforce, now, outstanding (count), dueAt, finalNoticeAt, suspendAfterAt, suspendedAt, remindedAt }
 * Returns one of: 'clear' (nothing outstanding: reset, lift any suspension), 'idle' (enforcement off), 'start' (give the first notice and set dueAt),
 * 'remind', 'final_notice' (written notice, then 10 more days), 'suspend', 'none'.
 */
export const nextInformStep = (s) => {
  if (!s.outstanding) return "clear";
  if (!s.enforce) return "idle";
  if (s.suspendedAt) return "none";
  if (!s.dueAt) return "start";
  if (s.finalNoticeAt) return s.now >= (s.suspendAfterAt || (s.finalNoticeAt + INFORM_DEADLINE_DAYS * DAY)) ? "suspend" : "none";
  if (s.now >= s.dueAt) return "final_notice";
  if (!s.remindedAt && s.now >= s.dueAt - INFORM_REMIND_DAYS * DAY) return "remind";
  return "none";
};

/** When the annual re-certification notice is due: a year after the last certification or verification. */
export const certificationDue = ({ now, lastCertifiedAt, verifiedAt, certNoticeAt }) => {
  const base = Math.max(Number(lastCertifiedAt) || 0, Number(verifiedAt) || 0, Number(certNoticeAt) || 0);
  if (!base) return false;
  return now >= base + INFORM_CERTIFY_EVERY_DAYS * DAY;
};

const clean = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
export const phoneDigits = (v) => { let d = String(v || "").replace(/\D/g, ""); if (d.length === 11 && d[0] === "1") d = d.slice(1); return d; };
export const validPhone = (v) => { const d = phoneDigits(v); return d.length === 10 && d[0] !== "0" && d[0] !== "1"; };
export const formatPhone = (v) => { const d = phoneDigits(v); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : clean(v, 30); };

/** Seller's contact form (a person, not a business). The tax ID and bank account are collected by Stripe Express, never here. */
export const validateContact = (input) => {
  const name = clean(input && input.name, 120);
  const phone = clean(input && input.phone, 30);
  if (name.split(" ").filter(Boolean).length < 2) return { error: "Enter your full legal name (first and last)." };
  if (!validPhone(phone)) return { error: "Enter a working 10-digit US phone number." };
  return { value: { name, phone: formatPhone(phone) } };
};

const US_STATE = /^[A-Za-z]{2}$/;
/**
 * Public-disclosure form for sellers with $20,000+ (45f(b)). Fields: name, address, how buyers reach you.
 * Exceptions (45f(b)(2)): no business address (home or combined address) -> only country and state are shown, buyers are told to
 * write through Lot-ly; business with a returns address -> that address may be shown; no phone other than a personal one -> buyers are told so.
 */
export const validateDisclosure = (input) => {
  const i = input || {};
  const name = clean(i.name, 120);
  if (!name) return { error: "Enter the name buyers should see." };
  const country = clean(i.country || "US", 2).toUpperCase() || "US";
  const state = clean(i.state, 2).toUpperCase();
  if (country === "US" && !US_STATE.test(state)) return { error: "Enter your two-letter state." };
  const noBusinessAddress = !!i.no_business_address;
  const returnsAddress = !!i.returns_address && !noBusinessAddress;
  const line1 = clean(i.line1, 120), city = clean(i.city, 80), zip = clean(i.zip, 12);
  if (!noBusinessAddress && (!line1 || !city || !zip)) return { error: "Enter a full street address, or choose that you only have a home address." };
  if (noBusinessAddress && !city) return { error: "Enter your city." };
  const noBusinessPhone = !!i.no_business_phone;
  const phone = clean(i.phone, 30);
  if (!noBusinessPhone && !validPhone(phone)) return { error: "Enter a working phone number, or choose that you only have a personal one." };
  return {
    value: {
      name, country, state, line1: noBusinessAddress ? "" : line1, city, zip: noBusinessAddress ? "" : zip,
      no_business_address: noBusinessAddress, returns_address: returnsAddress,
      phone: noBusinessPhone ? "" : formatPhone(phone), no_business_phone: noBusinessPhone,
    },
  };
};

/**
 * What buyers see on the listing page for a seller who has to be disclosed. `email` is the seller's account email only when they chose it;
 * by default contact runs through Lot-ly messages ("direct, unhindered" electronic messaging is allowed by 45f(b)(1)(B)(i)(III)(cc)).
 */
export const buyerDisclosure = (d) => {
  if (!d) return null;
  const hidden = !!d.no_business_address;
  const out = { name: d.name, contact: { via_messages: true }, notes: [] };
  if (hidden) {
    out.address = { country: d.country || "US", state: d.state || "" };
    out.notes.push("This seller has no business address. Questions can be sent to the seller by message on Lot-ly.");
  } else {
    out.address = { line1: d.line1, city: d.city, state: d.state, zip: d.zip, country: d.country || "US", returns: !!d.returns_address };
  }
  if (d.no_business_phone || !d.phone) out.notes.push("This seller has no phone number other than a personal one. Questions can be sent by message on Lot-ly.");
  else out.contact.phone = d.phone;
  return out;
};

export const INFORM_PLAIN = {
  report: "Report this seller",
  reportHelp: "Seen something that looks like fraud, a fake item, or a scam? Tell us. We read every report.",
};
