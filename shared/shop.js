// Pure helpers for shop profile labels (last active, response time, member since).

export function memberSinceLabel(ts, now = Date.now()) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return "";
  const ms = n > 1e12 ? n : n * 1000;
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  const month = d.toLocaleString("en-US", { month: "long" });
  return `Member since ${month} ${d.getFullYear()}`;
}

export function lastActiveLabel(ts, nowSec) {
  const now = Number(nowSec) || Math.floor(Date.now() / 1000);
  const t = Number(ts);
  if (!Number.isFinite(t) || t <= 0) return "";
  const delta = now - t;
  if (delta < 0) return "Active today";
  if (delta < 18 * 3600) return "Active today";
  if (delta < 42 * 3600) return "Active yesterday";
  if (delta < 7 * 86400) return "Active this week";
  if (delta < 30 * 86400) return "Active this month";
  return "";
}

export function responseTimeLabel(medianSeconds) {
  const s = Number(medianSeconds);
  if (!Number.isFinite(s) || s < 0) return "";
  if (s < 3600) return "Usually replies in under an hour";
  if (s < 8 * 3600) return "Usually replies in a few hours";
  if (s < 36 * 3600) return "Usually replies within a day";
  if (s < 5 * 86400) return "Usually replies in a few days";
  return "Usually replies in about a week";
}

export function median(values) {
  const arr = (values || []).map(Number).filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b);
  if (!arr.length) return null;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : Math.round((arr[mid - 1] + arr[mid]) / 2);
}

export function cityOnly(raw) {
  const s = String(raw || "").trim().replace(/\s+/g, " ").slice(0, 80);
  if (!s) return "";
  // City name only: letters, spaces, hyphen, apostrophe, period. No street numbers.
  if (!/^[A-Za-z][A-Za-z .'-]*$/.test(s)) return "";
  return s;
}
