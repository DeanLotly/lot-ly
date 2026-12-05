// Trust and safety helpers for Feature 32.
// Detection rules live only in this module and must never be sent to ordinary clients.

export const NEW_ACCOUNT_DAYS = 7;
export const NEW_ACCOUNT_LISTING_CAP = 10;
export const NEW_ACCOUNT_CHATS_PER_DAY = 8;
export const NEW_ACCOUNT_OFFERS_PER_DAY = 10;
// Daily volume caps for accounts under NEW_ACCOUNT_DAYS old: stop a fresh account from flooding the platform even when
// each action stays under the hourly rate limits.
export const NEW_ACCOUNT_MESSAGES_PER_DAY = 60;
export const NEW_ACCOUNT_LISTINGS_PER_DAY = 15;
export const REPEAT_WINDOW_SEC = 7 * 86400;
export const REPEAT_THRESHOLD = 3;
export const PROHIBITED_HELP = "/help/account-safety/prohibited-items";
export const SAFETY_BANNER = "Stay protected: pay only through Lot-ly";
export const SAFETY_SENDER_WARNING = "Please keep payment and contact on Lot-ly. The other person will see a reminder to stay protected and pay only through Lot-ly.";

const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s", "!": "i" };
const WORD_DIGIT = {
  zero: "0", oh: "0", o: "0",
  one: "1", two: "2", three: "3", four: "4", five: "5",
  six: "6", seven: "7", eight: "8", nine: "9",
};

const foldLeet = (s) => String(s || "").toLowerCase().replace(/[013457@$ !]/g, (ch) => LEET[ch] || ch);

const compact = (s) => foldLeet(s).replace(/[^a-z0-9]+/g, "");

const spaced = (s) => foldLeet(s).replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();

/** Turn spoken digits ("seven-one-four") into numerals, leaving other words alone. */
export const spokenDigits = (text) => String(text || "")
  .toLowerCase()
  .replace(/[.\-_/(),]+/g, " ")
  .replace(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => WORD_DIGIT[w] || w)
  .replace(/\s+/g, " ")
  .trim();

const hasWord = (hay, word) => {
  const h = " " + spaced(hay) + " ";
  const w = " " + spaced(word) + " ";
  return h.includes(w) || compact(hay).includes(compact(word));
};

const PAYMENT_PHRASES = [
  "venmo", "zelle", "cashapp", "cash app", "cash app", "cash.me", "cashdotme",
  "paypal", "pay pal", "friends and family", "friends & family", "f and f",
  "western union", "wire me", "wire transfer", "moneygram", "money gram",
  "bitcoin", "ethereum", "dogecoin", "litecoin", "usdt", "usdc", "solana",
  "crypto wallet", "wallet address", "send btc", "send eth", "gift card",
];

const CHAT_PHRASES = [
  "whatsapp", "whats app", "watsapp", "wats app",
  "telegram", "tele gram",
  "on signal", "signal app",
];

const PLATFORM_HOST = /(^|\.)lot-ly\.com$/i;
const PLATFORM_API = /lot-ly-api\.|workers\.dev$/i;

export const scanPaymentApp = (text) => {
  const c = compact(text);
  const s = " " + spaced(text) + " ";
  if (/venmo|zelle|cashapp|cashme|paypal|westernunion|moneygram|bitcoin|ethereum|dogecoin|litecoin/.test(c)) return true;
  if (/\b(btc|eth|usdt|usdc|sol)\b/.test(s)) return true;
  if (/friend(?:s)?andfamily|\bfandf\b|paypalff|\bffpaypal\b/.test(c)) return true;
  if (/friends\s*(?:and|&)\s*family|\bf\s*(?:and|&)\s*f\b/.test(s)) return true;
  if (/cash\s*app|pay\s*pal|wire\s*me|gift\s*cards?/.test(s)) return true;
  if (/0x[a-f0-9]{40}\b/.test(String(text).toLowerCase())) return true;
  if (/\b(?:bc1|[13])[a-z0-9]{25,}\b/i.test(text)) return true;
  for (const p of PAYMENT_PHRASES) if (hasWord(text, p)) return true;
  return false;
};

export const scanPhone = (text) => {
  const spoken = spokenDigits(text);
  const digitsOnly = spoken.replace(/[^\d]+/g, " ");
  // A run of 10 or 11 digits, optional leading 1, not a long dump of digits with no structure
  // also accept formatted numbers in the original text.
  const raw = String(text || "");
  const formatted = raw.match(/(?:\+?1[\s.\-]?)?(?:\(?\d{3}\)?[\s.\-]?)?\d{3}[\s.\-]\d{4}\b/g);
  if (formatted && formatted.some((m) => m.replace(/\D/g, "").length >= 10)) return true;
  const runs = (spoken.replace(/[^\d ]+/g, " ").match(/\d(?:[\s]?\d){9,14}/g) || [])
    .map((r) => r.replace(/\s/g, ""));
  for (const r of runs) {
    let d = r;
    if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
    if (d.length === 10) return true;
  }
  // "seven one four five five five one two one two" already converted; also collapsed words with no spaces after compact
  const compactDigits = spokenDigits(compact(text).replace(/[a-z]/g, " ")).replace(/\D/g, "");
  // only use compact-letters path when the original had spoken numbers
  if (/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/i.test(text)) {
    const d = spoken.replace(/\D/g, "");
    if (d.length >= 10 && d.length <= 11) return true;
    // maybe mixed: sevenonefour5551212
    const mixed = spokenDigits(foldLeet(text).replace(/[^a-z0-9]+/g, " ")).replace(/\D/g, "");
    if (mixed.length === 10 || (mixed.length === 11 && mixed.startsWith("1"))) return true;
  }
  return false;
};

export const scanEmail = (text) => {
  const raw = String(text || "");
  if (/\b[a-z0-9._%+\-]+@[a-z0-9.\-]+\.[a-z]{2,}\b/i.test(raw)) return true;
  const s = spaced(raw);
  if (/\b[a-z0-9._%+\-]+\s*(?:@|at)\s*[a-z0-9.\-]+\s*(?:dot|\.)\s*[a-z]{2,}\b/i.test(s)) return true;
  if (/[a-z0-9._%+\-]+\s*\[\s*at\s*\]\s*[a-z0-9.\-]+\s*\[\s*dot\s*\]\s*[a-z]{2,}/i.test(s)) return true;
  if (/[a-z0-9._%+\-]+\s*\(\s*at\s*\)\s*[a-z0-9.\-]+\s*(?:\(|dot)/i.test(s)) return true;
  const c = compact(raw);
  if (/[a-z0-9]+at[a-z0-9]+(?:dot|d0t)[a-z]{2,}/.test(c)) return true;
  return false;
};

const hostOf = (value) => {
  try {
    const u = new URL(value.includes("://") ? value : "https://" + value);
    return u.hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

export const isPlatformHost = (host) => {
  const h = String(host || "").replace(/^www\./, "").toLowerCase();
  return PLATFORM_HOST.test(h) || PLATFORM_API.test(h);
};

export const scanExternalLink = (text) => {
  const raw = String(text || "");
  const urlLike = raw.match(/\b(?:https?:\/\/|www\.)[^\s<>]+|\b[a-z0-9][a-z0-9\-.]{1,60}\.(?:com|net|org|io|co|me|gg|ly|app|shop|info|us)\b(?:\/[^\s]*)?/gi) || [];
  for (const u of urlLike) {
    const host = hostOf(u.replace(/[),.;]+$/, ""));
    if (!host) continue;
    if (isPlatformHost(host)) continue;
    return true;
  }
  return false;
};

export const scanChatApp = (text) => {
  const c = compact(text);
  const s = " " + spaced(text) + " ";
  if (/whatsapp|watsapp|telegram/.test(c)) return true;
  if (/\b(?:wa\.me|t\.me|bit\.ly)\b/i.test(text)) return true;
  if (/\bon\s+signal\b|\bsignal\s+app\b/.test(s)) return true;
  for (const p of CHAT_PHRASES) if (hasWord(text, p)) return true;
  return false;
};

export const scanMessage = (text) => {
  const t = String(text || "");
  if (!t.trim()) return { flagged: false, signals: [], score: 0 };
  const signals = [];
  if (scanPaymentApp(t)) signals.push("payment_app");
  if (scanPhone(t)) signals.push("phone");
  if (scanEmail(t)) signals.push("email");
  if (scanChatApp(t)) signals.push("chat_app");
  if (scanExternalLink(t)) signals.push("link");
  const score = signals.reduce((n, s) => n + ({ payment_app: 3, phone: 2, email: 2, chat_app: 3, link: 2 }[s] || 1), 0);
  return { flagged: signals.length > 0, signals, score };
};

export const publicMessageSafety = (scan) => ({
  safety_notice: !!(scan && scan.flagged),
});

// --- Prohibited listings: short, human-readable list kept in the repo. ---
// `level`: "hard" blocks publish; "soft" publishes and queues for review.
// Patterns are applied to a leet-folded, punctuation-stripped haystack.
export const PROHIBITED_RULES = [
  { category: "weapons", level: "hard", label: "weapons", any: ["firearm", "handgun", "pistol", "rifle", "shotgun", "ammunition", "ammo", "explosive", "grenade", "switchblade", "brassknuckle", "brassknuckles"] },
  { category: "weapons", level: "hard", label: "weapons", any: ["gun"], near: ["sale", "sell", "ammo", "pistol", "rifle", "shotgun", "loaded", "9mm", "firearm"] },
  { category: "drugs", level: "hard", label: "illegal drugs", any: ["cocaine", "heroin", "fentanyl", "methamphetamine", "meth ", " mdma", "ecstasy", "ketamine", "crackcocaine"] },
  { category: "drugs", level: "soft", label: "controlled substances", any: ["cannabis", "marijuana", "weed", "thc", "cbd oil", "cbdoil", "prescription pills", "oxycodone", "adderall"] },
  { category: "counterfeit", level: "hard", label: "counterfeit or replica items", any: ["counterfeit", "counterfit", "replica", "replika", "knockoff", "knock off", "not authentic", "fake authentic", "1:1", "1 1 replica"] },
  { category: "counterfeit", level: "soft", label: "possible replicas", any: ["inspired by", "lookalike", "look alike", "dupe of", "super fake", "aaa quality"] },
  { category: "animals", level: "hard", label: "live animals", any: ["live animal", "live puppy", "live dog", "live cat", "live kitten", "live bird", "for adoption puppy", "selling puppies", "selling kittens"] },
  { category: "recalled", level: "hard", label: "recalled items", any: ["recalled item", "product recall", "fda recall", "cpsc recall", "subject to recall"] },
  { category: "documents", level: "hard", label: "government IDs or personal documents", any: ["fake passport", "stolen passport", "fake id", "fake drivers license", "social security card", "ssn card"] },
  { category: "stolen", level: "hard", label: "stolen property", any: ["stolen goods", "stolen property", "hot merch", "fell off a truck"] },
  { category: "tobacco", level: "soft", label: "tobacco or vape products", any: ["cigarettes", "vape juice", "vape kit", "disposable vape", "chewing tobacco"] },
  { category: "weapons", level: "soft", label: "weapon-like items", any: ["machete", "sword", "airsoft gun", "paintball gun", "crossbow", "taser", "stun gun"] },
];

const listingHaystack = (lot) => {
  const parts = [lot && lot.title, lot && lot.description, lot && lot.brand, lot && lot.category, lot && lot.material];
  return foldLeet(parts.filter(Boolean).join(" \n ")).toLowerCase();
};

const includesPhrase = (hay, phrase) => {
  const p = foldLeet(phrase).toLowerCase();
  if (!p) return false;
  if (hay.includes(p)) return true;
  // Catch spaced-out evasions like "re plica", but only for phrases with letters and enough length:
  // squashing "1:1" down to "11" matched any listing containing 11 (iPhone 11, size 11, 2011...).
  const squashed = p.replace(/[^a-z0-9]+/g, "");
  if (squashed.length >= 5 && /[a-z]/.test(squashed) && hay.replace(/[^a-z0-9]+/g, "").includes(squashed)) return true;
  return false;
};

export const scanListing = (lot) => {
  const hay = listingHaystack(lot || {});
  if (!hay.trim()) return { hard: null, soft: null, score: 0, signals: [] };
  let hard = null, soft = null;
  const signals = [];
  for (const rule of PROHIBITED_RULES) {
    const hit = (rule.any || []).some((p) => includesPhrase(hay, p));
    if (!hit) continue;
    if (rule.near && rule.near.length) {
      const ok = rule.near.some((n) => includesPhrase(hay, n));
      if (!ok) continue;
    }
    const rec = { category: rule.category, label: rule.label, level: rule.level };
    signals.push(rule.category + ":" + rule.level);
    if (rule.level === "hard" && !hard) hard = rec;
    if (rule.level === "soft" && !soft) soft = rec;
  }
  const score = (hard ? 5 : 0) + (soft ? 2 : 0);
  return { hard, soft, score, signals };
};

export const prohibitedBlockMessage = (hit) => {
  const label = (hit && hit.label) || "a prohibited item";
  return `This listing can't be published because it appears to include ${label}. See our Prohibited items help article for what you can and can't sell.`;
};

export const isNewAccountLimited = (user, completedSales, now) => {
  const created = Number(user && user.created_at) || 0;
  const sales = Number(completedSales) || 0;
  const age = created ? (now - created) : 0;
  return age < NEW_ACCOUNT_DAYS * 86400 || sales < 1;
};

export const limitsPublic = (row) => {
  if (!row || !row.limited) return { new_account: false };
  return {
    new_account: true,
    listings: { used: row.listings_used, cap: NEW_ACCOUNT_LISTING_CAP },
    chats: { used: row.chats_used, cap: NEW_ACCOUNT_CHATS_PER_DAY },
    offers: { used: row.offers_used, cap: NEW_ACCOUNT_OFFERS_PER_DAY },
    lifts_when: "Caps lift when your account is 7 days old and you have a completed sale.",
  };
};

export const limitError = (kind, used, cap) => {
  if (kind === "message") return `New accounts can send up to ${cap} messages a day. Try again tomorrow.`;
  if (kind === "listing_day") return `New accounts can post up to ${cap} listings a day. Try again tomorrow.`;
  const what = kind === "listing" ? `list more than ${cap} active items`
    : kind === "chat" ? `start more than ${cap} new conversations a day`
    : `send more than ${cap} offers a day`;
  return `New accounts can ${what} until your account is 7 days old and you have a completed sale.`;
};

const startOfUtcDay = (now) => {
  const d = new Date(now * 1000);
  return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000);
};

export const loadAccountLimits = async (env, userId, now) => {
  const user = await env.DB.prepare("SELECT id, created_at, email_verified_at FROM users WHERE id = ?").bind(userId).first();
  if (!user) return { limited: false };
  const sales = await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE seller_id = ? AND status = 'confirmed'").bind(userId).first();
  const completed = Number(sales && sales.n) || 0;
  const limited = isNewAccountLimited(user, completed, now);
  const listings = await env.DB.prepare("SELECT COUNT(*) AS n FROM lots WHERE seller_id = ? AND status IN ('active', 'scheduled')").bind(userId).first();
  const day = startOfUtcDay(now);
  const chats = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM messages m
     WHERE m.from_user = ? AND COALESCE(m.kind, 'user') = 'user'
       AND m.created_at >= ? AND m.created_at < ?
       AND NOT EXISTS (
         SELECT 1 FROM messages x
         WHERE ((x.from_user = m.from_user AND x.to_user = m.to_user) OR (x.from_user = m.to_user AND x.to_user = m.from_user))
           AND COALESCE(x.lot_id, '') = COALESCE(m.lot_id, '')
           AND (x.created_at < m.created_at OR (x.created_at = m.created_at AND x.rowid < m.rowid))
       )`
  ).bind(userId, day, day + 86400).first();
  const offers = await env.DB.prepare("SELECT COUNT(*) AS n FROM offers WHERE buyer_id = ? AND created_at >= ? AND created_at < ?").bind(userId, day, day + 86400).first();
  return {
    limited,
    completed_sales: completed,
    created_at: user.created_at,
    email_verified: !!user.email_verified_at,
    listings_used: Number(listings && listings.n) || 0,
    chats_used: Number(chats && chats.n) || 0,
    offers_used: Number(offers && offers.n) || 0,
  };
};

/** Returns an error string if the action is blocked by new-account caps. `extraActive` is 1 when creating a new active listing. */
/** Under NEW_ACCOUNT_DAYS old: the daily volume caps apply to the account age only, not the completed-sale test. */
const isYoungAccount = (row, now) => !!row.created_at && (now - Number(row.created_at)) < NEW_ACCOUNT_DAYS * 86400;

export const assertAccountCap = async (env, userId, now, kind, { extraActive = 0, startingNewChat = false } = {}) => {
  const row = await loadAccountLimits(env, userId, now);
  if (!row.limited) return { limits: row };
  if (kind === "listing") {
    if (row.listings_used + extraActive > NEW_ACCOUNT_LISTING_CAP) {
      return { error: limitError("listing", row.listings_used, NEW_ACCOUNT_LISTING_CAP), status: 429, limits: row };
    }
    if (extraActive > 0 && isYoungAccount(row, now)) {
      const made = await env.DB.prepare("SELECT COUNT(*) AS n FROM lots WHERE seller_id = ? AND created_at >= ?").bind(userId, startOfUtcDay(now)).first();
      if ((Number(made && made.n) || 0) >= NEW_ACCOUNT_LISTINGS_PER_DAY) {
        return { error: limitError("listing_day", 0, NEW_ACCOUNT_LISTINGS_PER_DAY), status: 429, limits: row };
      }
    }
  } else if (kind === "chat") {
    if (isYoungAccount(row, now)) {
      const sent = await env.DB.prepare("SELECT COUNT(*) AS n FROM messages WHERE from_user = ? AND created_at >= ?").bind(userId, startOfUtcDay(now)).first();
      if ((Number(sent && sent.n) || 0) >= NEW_ACCOUNT_MESSAGES_PER_DAY) {
        return { error: limitError("message", 0, NEW_ACCOUNT_MESSAGES_PER_DAY), status: 429, limits: row };
      }
    }
    if (startingNewChat && row.chats_used >= NEW_ACCOUNT_CHATS_PER_DAY) {
      return { error: limitError("chat", row.chats_used, NEW_ACCOUNT_CHATS_PER_DAY), status: 429, limits: row };
    }
  } else if (kind === "offer") {
    if (row.offers_used >= NEW_ACCOUNT_OFFERS_PER_DAY) {
      return { error: limitError("offer", row.offers_used, NEW_ACCOUNT_OFFERS_PER_DAY), status: 429, limits: row };
    }
  }
  return { limits: row };
};

export const isNewConversation = async (env, fromUser, toUser, lotId) => {
  const row = await env.DB.prepare(
    `SELECT 1 AS ok FROM messages
     WHERE ((from_user = ? AND to_user = ?) OR (from_user = ? AND to_user = ?))
       AND COALESCE(lot_id, '') = ? LIMIT 1`
  ).bind(fromUser, toUser, toUser, fromUser, lotId || "").first();
  return !row;
};

export const openFlagExists = async (env, subjectType, subjectId, signal) => {
  const q = signal
    ? env.DB.prepare("SELECT id FROM moderation_flags WHERE subject_type = ? AND subject_id = ? AND status = 'open' AND signal = ? LIMIT 1").bind(subjectType, subjectId, signal)
    : env.DB.prepare("SELECT id FROM moderation_flags WHERE subject_type = ? AND subject_id = ? AND status = 'open' LIMIT 1").bind(subjectType, subjectId);
  const row = await q.first();
  return row && row.id;
};

export const insertFlag = async (env, now, rec) => {
  if (rec.subjectType && rec.subjectId) {
    const existing = await openFlagExists(env, rec.subjectType, rec.subjectId, rec.signal);
    if (existing) return existing;
  }
  const id = rec.id || crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO moderation_flags (id, kind, status, subject_type, subject_id, user_id, signal, note, score, source, report_id, created_at)
     VALUES (?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    id,
    rec.kind,
    rec.subjectType,
    rec.subjectId,
    rec.userId || null,
    rec.signal || null,
    rec.note ? String(rec.note).slice(0, 500) : null,
    rec.score != null ? rec.score : null,
    rec.source || "auto",
    rec.reportId || null,
    now
  ).run();
  return id;
};

export const writeAudit = async (env, now, rec) => {
  await env.DB.prepare(
    `INSERT INTO moderation_audit (id, flag_id, admin_id, action, target_type, target_id, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    crypto.randomUUID(),
    rec.flagId || null,
    rec.adminId,
    rec.action,
    rec.targetType || null,
    rec.targetId || null,
    rec.note ? String(rec.note).slice(0, 500) : null,
    now
  ).run();
};

export const maybeQueueRepeatOffender = async (env, now, userId) => {
  if (!userId) return null;
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM moderation_flags
     WHERE user_id = ? AND kind = 'message' AND created_at >= ?`
  ).bind(userId, now - REPEAT_WINDOW_SEC).first();
  const n = Number(row && row.n) || 0;
  if (n < REPEAT_THRESHOLD) return null;
  return insertFlag(env, now, {
    kind: "account",
    subjectType: "user",
    subjectId: userId,
    userId,
    signal: "repeat_offender",
    note: "Repeated off-platform contact in messages",
    score: n,
    source: "auto",
  });
};

export const maybeQueueNewAccountAnomaly = async (env, now, userId, limits) => {
  if (!userId || !limits || !limits.limited) return null;
  if (limits.listings_used < 5 && limits.chats_used < NEW_ACCOUNT_CHATS_PER_DAY) return null;
  return insertFlag(env, now, {
    kind: "account",
    subjectType: "user",
    subjectId: userId,
    userId,
    signal: "new_account",
    note: "New account activity is unusually high",
    score: limits.listings_used + limits.chats_used,
    source: "auto",
  });
};

export const loadTrustSignals = async (env, userId, now) => {
  const u = await env.DB.prepare(
    `SELECT id, email, name, username, created_at, email_verified_at, suspended_at, suspend_reason, is_admin, is_demo,
            seller_rating_avg, seller_rating_count
     FROM users WHERE id = ?`
  ).bind(userId).first();
  if (!u) return null;
  const sales = await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE seller_id = ? AND status = 'confirmed'").bind(userId).first();
  const against = await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE subject_type = 'user' AND subject_id = ?").bind(userId).first();
  const listingReports = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM reports r JOIN lots l ON l.id = r.subject_id
     WHERE r.subject_type = 'listing' AND l.seller_id = ?`
  ).bind(userId).first();
  const filed = await env.DB.prepare("SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ?").bind(userId).first();
  const flags = await env.DB.prepare(
    `SELECT
       SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_n,
       COUNT(*) AS total,
       SUM(CASE WHEN kind = 'message' THEN 1 ELSE 0 END) AS messages,
       SUM(CASE WHEN kind = 'listing' THEN 1 ELSE 0 END) AS listings
     FROM moderation_flags WHERE user_id = ?`
  ).bind(userId).first();
  const active = await env.DB.prepare("SELECT COUNT(*) AS n FROM lots WHERE seller_id = ? AND status = 'active'").bind(userId).first();
  const ageDays = u.created_at ? Math.max(0, Math.floor((now - u.created_at) / 86400)) : 0;
  return {
    user: {
      id: u.id, name: u.name, username: u.username, email: u.email,
      is_admin: !!u.is_admin, is_demo: !!u.is_demo,
      created_at: u.created_at, age_days: ageDays,
      email_verified: !!u.email_verified_at,
      suspended_at: u.suspended_at || null,
      suspend_reason: u.suspend_reason || null,
    },
    completed_sales: Number(sales && sales.n) || 0,
    reviews: { average: u.seller_rating_avg != null ? Number(u.seller_rating_avg) : null, count: Number(u.seller_rating_count) || 0 },
    reports: {
      against_user: Number(against && against.n) || 0,
      against_listings: Number(listingReports && listingReports.n) || 0,
      filed: Number(filed && filed.n) || 0,
    },
    flags: {
      open: Number(flags && flags.open_n) || 0,
      total: Number(flags && flags.total) || 0,
      messages: Number(flags && flags.messages) || 0,
      listings: Number(flags && flags.listings) || 0,
    },
    active_listings: Number(active && active.n) || 0,
    limited: isNewAccountLimited(u, Number(sales && sales.n) || 0, now),
  };
};

export const listModerationFlags = async (env, { status = "open", limit = 80 } = {}) => {
  const cap = Math.min(100, Math.max(1, parseInt(limit, 10) || 80));
  const st = status === "all" ? null : (status || "open");
  const q = st
    ? env.DB.prepare(
      `SELECT f.*, u.name AS user_name, u.email AS user_email, u.username AS user_username
       FROM moderation_flags f LEFT JOIN users u ON u.id = f.user_id
       WHERE f.status = ? ORDER BY f.created_at DESC LIMIT ?`
    ).bind(st, cap)
    : env.DB.prepare(
      `SELECT f.*, u.name AS user_name, u.email AS user_email, u.username AS user_username
       FROM moderation_flags f LEFT JOIN users u ON u.id = f.user_id
       ORDER BY f.created_at DESC LIMIT ?`
    ).bind(cap);
  const { results } = await q.all();
  return results || [];
};

export const enrichFlag = async (env, flag) => {
  if (!flag) return flag;
  const out = { ...flag };
  if (flag.subject_type === "message") {
    const m = await env.DB.prepare("SELECT id, body, from_user, to_user, lot_id, created_at, safety_flag FROM messages WHERE id = ?").bind(flag.subject_id).first();
    if (m) out.message = { id: m.id, body: m.body, from_user: m.from_user, to_user: m.to_user, lot_id: m.lot_id, created_at: m.created_at, safety_notice: !!m.safety_flag };
  }
  if (flag.subject_type === "lot") {
    const l = await env.DB.prepare("SELECT id, title, status, seller_id, category, image_keys, created_at FROM lots WHERE id = ?").bind(flag.subject_id).first();
    if (l) out.listing = l;
  }
  if (flag.subject_type === "user" || flag.kind === "account") {
    out.trust = await loadTrustSignals(env, flag.user_id || flag.subject_id, Math.floor(Date.now() / 1000));
  }
  if (flag.report_id) {
    const r = await env.DB.prepare("SELECT id, reason, note, status, subject_type, subject_id, reporter_id, created_at FROM reports WHERE id = ?").bind(flag.report_id).first();
    if (r) out.report = r;
  }
  return out;
};

export const SIGNAL_LABEL = {
  payment_app: "Off-platform payment",
  phone: "Phone number",
  email: "Email address",
  chat_app: "Off-platform chat app",
  link: "External link",
  prohibited_hard: "Prohibited item",
  prohibited_soft: "Possible prohibited item",
  repeat_offender: "Repeated message flags",
  new_account: "New-account anomaly",
  report: "Member report",
};


export const recordMessageSafety = async (env, now, { id, userId, text }) => {
  const scan = scanMessage(text);
  if (!scan.flagged) return { safety_notice: false };
  await env.DB.prepare("UPDATE messages SET safety_flag = 'off_platform' WHERE id = ?").bind(id).run();
  await insertFlag(env, now, {
    kind: "message",
    subjectType: "message",
    subjectId: id,
    userId,
    signal: (scan.signals && scan.signals[0]) || "payment_app",
    note: (scan.signals || []).join(","),
    score: scan.score,
    source: "auto",
  });
  await maybeQueueRepeatOffender(env, now, userId);
  return { safety_notice: true };
};

export const queueListingIfSoft = async (env, now, lot, scan, sellerId) => {
  if (!scan || !scan.soft || !lot || !lot.id) return null;
  return insertFlag(env, now, {
    kind: "listing",
    subjectType: "lot",
    subjectId: lot.id,
    userId: sellerId || lot.seller_id,
    signal: "prohibited_soft",
    note: scan.soft.label,
    score: scan.score,
    source: "auto",
  });
};

export const listingFieldsOf = (lot) => ({
  title: lot && lot.title,
  description: lot && lot.description,
  brand: lot && lot.brand,
  category: lot && lot.category,
  material: lot && lot.material,
});

export const publicizeMessageRow = (m, userId) => {
  if (!m) return m;
  const { safety_flag, ...rest } = m;
  const kind = rest.kind || "user";
  const out = { ...rest, kind, safety_notice: !!safety_flag };
  if (userId) out.mine = rest.from_user === userId && kind !== "system";
  return out;
};
