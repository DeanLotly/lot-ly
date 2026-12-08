/**
 * Copyright takedowns (DMCA, 17 U.S.C. 512). Pure rules and constants, shared by the API, the page and the tests.
 * Sources: 17 U.S.C. 512(c)(3) (what a notice must contain), 512(g)(2)-(3) (counter-notice and restoring), 512(i) (repeat infringers),
 * Copyright Office designated-agent directory: https://www.copyright.gov/dmca-directory/
 */

/**
 * The designated agent Lot-ly files with the Copyright Office (512(c)(2)). NOT FILED YET. Levi registers (online, $6) and then fills these in.
 * Until `registrationNumber` and `name` are set, every page says "pending registration". Never invent values here.
 */
export const DMCA_AGENT = {
  status: "pending registration",
  name: null,                 // the designated agent's name (a person or a role or department)
  registrationNumber: null,   // the number the Copyright Office returns, e.g. "DMCA-1xxxxx"
  address: null,              // physical address the Copyright Office lists
  email: null,
  phone: null,
};
export const dmcaAgentRegistered = () => !!(DMCA_AGENT.name && DMCA_AGENT.registrationNumber);

export const STRIKE_LIMIT = 3;           // third strike ends the account
export const STRIKE_WINDOW_DAYS = 730;   // a strike counts for two years
const DAY = 86400;

/**
 * Repeat-infringer policy (512(i)). A strike is one takedown that Lot-ly acted on and that was not undone (counter-notice honored,
 * notice withdrawn or found mistaken). `strikes`: [{ at, reversedAt }]. Returns { active, action } where action is
 * 'none' | 'warn' (1st) | 'final_warning' (2nd) | 'terminate' (3rd).
 */
export const strikeDecision = (strikes, now) => {
  const since = now - STRIKE_WINDOW_DAYS * DAY;
  const active = (strikes || []).filter((s) => s && !s.reversedAt && Number(s.at) >= since).length;
  const action = active >= STRIKE_LIMIT ? "terminate" : active === STRIKE_LIMIT - 1 ? "final_warning" : active >= 1 ? "warn" : "none";
  return { active, action };
};

const pad2 = (n) => String(n).padStart(2, "0");
const ymd = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;
/** The `n`th (1-based) given weekday (0=Sun) of a month; n = -1 means the last one. Month is 1-12. */
const nthWeekday = (year, month, weekday, n) => {
  if (n > 0) {
    const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
    return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  }
  const lastDate = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastDow = new Date(Date.UTC(year, month - 1, lastDate)).getUTCDay();
  return lastDate - ((lastDow - weekday + 7) % 7);
};

/**
 * U.S. federal holidays (5 U.S.C. 6103) that fall on a given calendar year, as "YYYY-MM-DD" strings. A holiday on a Saturday is
 * kept on the Friday before and one on a Sunday on the Monday after, as the federal calendar does. A Saturday January 1 is
 * observed on December 31 of the year before, so that date appears under the earlier year.
 */
export const federalHolidays = (year) => {
  const out = new Set();
  const fixed = (m, d) => {
    const dow = new Date(Date.UTC(year, m - 1, d)).getUTCDay();
    const shift = dow === 6 ? -1 : dow === 0 ? 1 : 0;
    const dt = new Date(Date.UTC(year, m - 1, d + shift));
    out.add(ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()));
  };
  fixed(1, 1);   // New Year's Day
  fixed(6, 19);  // Juneteenth
  fixed(7, 4);   // Independence Day
  fixed(11, 11); // Veterans Day
  fixed(12, 25); // Christmas Day
  out.add(ymd(year, 1, nthWeekday(year, 1, 1, 3)));   // Birthday of Martin Luther King, Jr.
  out.add(ymd(year, 2, nthWeekday(year, 2, 1, 3)));   // Washington's Birthday
  out.add(ymd(year, 5, nthWeekday(year, 5, 1, -1)));  // Memorial Day
  out.add(ymd(year, 9, nthWeekday(year, 9, 1, 1)));   // Labor Day
  out.add(ymd(year, 10, nthWeekday(year, 10, 1, 2))); // Columbus / Indigenous Peoples' Day
  out.add(ymd(year, 11, nthWeekday(year, 11, 4, 4))); // Thanksgiving
  return out;
};

/** True when the UTC calendar day of `d` (a Date) is a federal holiday, observed days included. */
export const isFederalHoliday = (d) => {
  const key = ymd(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  // Next year's January 1 can be observed on December 31 of this year, so look one year ahead as well.
  return federalHolidays(d.getUTCFullYear()).has(key) || federalHolidays(d.getUTCFullYear() + 1).has(key);
};

/** Add `n` business days (Mon-Fri, UTC, skipping U.S. federal holidays) to a unix time. */
export const addBusinessDays = (ts, n) => {
  const d = new Date(ts * 1000);
  let left = n;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6 && !isFederalHoliday(d)) left -= 1;
  }
  return Math.floor(d.getTime() / 1000);
};

/** 512(g)(2)(C): put the material back no sooner than 10 and no later than 14 business days after the counter-notice, unless the claimant has sued. */
export const counterWindow = (receivedAt) => ({ restoreAfter: addBusinessDays(receivedAt, 10), restoreBy: addBusinessDays(receivedAt, 14) });

const clean = (v, max) => String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max);
const longText = (v, max) => String(v == null ? "" : v).replace(/\r/g, "").trim().slice(0, max);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Pull listing ids out of lot-ly.com links (https://lot-ly.com/item/<id>) or bare ids. */
export const extractLotRefs = (text) => {
  const out = new Set();
  for (const m of String(text || "").matchAll(/(?:https?:\/\/)?(?:www\.)?lot-ly\.com\/item\/([A-Za-z0-9-]{8,64})/gi)) out.add(m[1]);
  return [...out].slice(0, 25);
};

/**
 * 512(c)(3)(A): a notice needs (i) a signature, (ii) the copyrighted work, (iii) the material and where it is,
 * (iv) contact info, (v) a good-faith statement, (vi) a statement of accuracy and, under penalty of perjury, authority to act.
 * Incomplete notices are kept but do not trigger a takedown by themselves.
 */
export const validateTakedown = (input) => {
  const i = input || {};
  const v = {
    claimant_name: clean(i.claimant_name, 120),
    claimant_company: clean(i.claimant_company, 120),
    claimant_address: clean(i.claimant_address, 300),
    claimant_phone: clean(i.claimant_phone, 40),
    claimant_email: clean(i.claimant_email, 160),
    work: longText(i.work, 1500),
    material: longText(i.material, 2500),
    good_faith: !!i.good_faith,
    accurate_authorized: !!i.accurate_authorized,
    signature: clean(i.signature, 120),
  };
  if (!v.claimant_name) return { error: "Enter your full name." };
  if (!v.claimant_address) return { error: "Enter your mailing address." };
  if (!EMAIL.test(v.claimant_email)) return { error: "Enter an email address we can reach you at." };
  if (v.work.length < 10) return { error: "Describe the copyrighted work you say was copied." };
  const refs = extractLotRefs(v.material);
  if (!refs.length) return { error: "Paste the Lot-ly link of each listing (it looks like lot-ly.com/item/...)." };
  if (!v.good_faith) return { error: "Please confirm you believe in good faith that the use is not authorized." };
  if (!v.accurate_authorized) return { error: "Please confirm the notice is accurate and that you are the owner or authorized to act for the owner." };
  if (v.signature.length < 3) return { error: "Type your full name as your electronic signature." };
  return { value: v, refs };
};

/** 512(g)(3): a counter-notice needs a signature, the removed material and where it was, a perjury statement of good-faith belief it was removed by mistake, name/address/phone, and consent to court jurisdiction. */
export const validateCounter = (input) => {
  const i = input || {};
  const v = {
    name: clean(i.name, 120), address: clean(i.address, 300), phone: clean(i.phone, 40), email: clean(i.email, 160),
    statement: longText(i.statement, 1500),
    mistake: !!i.mistake, consent: !!i.consent, signature: clean(i.signature, 120),
  };
  if (!v.name) return { error: "Enter your full name." };
  if (!v.address) return { error: "Enter your mailing address." };
  if (v.phone.replace(/\D/g, "").length < 7) return { error: "Enter a phone number." };
  if (v.email && !EMAIL.test(v.email)) return { error: "That email doesn't look right." };
  if (!v.mistake) return { error: "Please confirm that you believe, in good faith, the listing was removed by mistake or because it was misidentified." };
  if (!v.consent) return { error: "Please agree to the court-jurisdiction and service statement." };
  if (v.signature.length < 3) return { error: "Type your full name as your electronic signature." };
  return { value: v };
};

export const COUNTER_CONSENT_TEXT = "I consent to the jurisdiction of the federal district court for the district where my address is (or, if my address is outside the United States, any district where Lot-ly can be found), and I will accept service of process from the person who sent the notice or their agent.";
export const COUNTER_MISTAKE_TEXT = "Under penalty of perjury, I have a good-faith belief that this listing was removed or disabled as a result of mistake or misidentification.";
export const TAKEDOWN_GOOD_FAITH_TEXT = "I have a good-faith belief that the use of the material described above is not authorized by the copyright owner, its agent, or the law.";
export const TAKEDOWN_ACCURATE_TEXT = "The information in this notice is accurate, and under penalty of perjury, I am the owner of an exclusive right that is allegedly infringed, or I am authorized to act on the owner's behalf.";
