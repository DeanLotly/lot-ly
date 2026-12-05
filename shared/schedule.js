// Feature 42: scheduled listings. A seller picks a go-live time on their own clock; the API stores it in UTC seconds.
// Pure helpers (Intl only), shared by the API, the tests and the listing form.

export const MIN_LEAD_SECONDS = 120          // go-live must be at least two minutes ahead
export const MAX_LEAD_SECONDS = 60 * 86400   // and at most 60 days out
export const MAX_SCHEDULED_PER_SELLER = 100

export const isValidTimeZone = (tz) => {
  if (!tz || typeof tz !== "string" || tz.length > 64) return false
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true } catch { return false }
}

const partsIn = (epochMs, tz) => {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
  const o = {}
  for (const p of f.formatToParts(new Date(epochMs))) if (p.type !== "literal") o[p.type] = parseInt(p.value, 10)
  return o
}

/** Offset of `tz` from UTC at that instant, in ms (positive east of Greenwich). */
export const tzOffsetMs = (epochMs, tz) => {
  const p = partsIn(epochMs, tz)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour === 24 ? 0 : p.hour, p.minute, p.second)
  return asUtc - Math.floor(epochMs / 1000) * 1000
}

const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/

/** "2026-12-10T09:30" on the wall clock of `tz` -> UTC epoch seconds (null if it is not a real time in that zone). */
export const zonedToUtcSeconds = (local, tz) => {
  const m = LOCAL_RE.exec(String(local || "").trim())
  if (!m || !isValidTimeZone(tz)) return null
  const [y, mo, d, h, mi, s] = [m[1], m[2], m[3], m[4], m[5], m[6] || "0"].map((x) => parseInt(x, 10))
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null
  const guess = Date.UTC(y, mo - 1, d, h, mi, s)
  if (new Date(guess).getUTCMonth() !== mo - 1) return null // e.g. February 31st
  // Two passes settle the offset, including across a daylight-saving change.
  let t = guess - tzOffsetMs(guess, tz)
  t = guess - tzOffsetMs(t, tz)
  return Math.floor(t / 1000)
}

/** UTC seconds -> "YYYY-MM-DDTHH:mm" on the wall clock of `tz` (what a datetime-local input wants). */
export const utcToLocalInput = (secs, tz) => {
  const p = partsIn(Number(secs) * 1000, isValidTimeZone(tz) ? tz : "UTC")
  const z = (n, w = 2) => String(n).padStart(w, "0")
  return `${z(p.year, 4)}-${z(p.month)}-${z(p.day)}T${z(p.hour === 24 ? 0 : p.hour)}:${z(p.minute)}`
}

/** "Thu, Dec 10, 9:30 AM CST" for a UTC instant in `tz`. */
export const formatInZone = (secs, tz) => {
  const zone = isValidTimeZone(tz) ? tz : "UTC"
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(Number(secs) * 1000))
  } catch { return new Date(Number(secs) * 1000).toISOString() }
}

/**
 * Read a go-live time from a create / edit body. Returns null when the body does not ask for one, { error } when it is
 * unusable, or { at, tz } with `at` in UTC seconds. Accepts go_live_local + timezone (the seller's wall clock), or
 * go_live_at as an ISO string with an offset / Z, or UTC seconds.
 */
export const parseGoLive = (body, now) => {
  const has = (k) => body && body[k] != null && body[k] !== ""
  if (!has("go_live_local") && !has("go_live_at")) return null
  let at = null
  let tz = has("timezone") ? String(body.timezone).trim() : null
  if (has("go_live_local")) {
    if (!isValidTimeZone(tz)) return { error: "Choose your time zone so we can schedule that time correctly" }
    at = zonedToUtcSeconds(body.go_live_local, tz)
    if (at == null) return { error: "That go-live date and time isn't valid" }
  } else {
    const raw = body.go_live_at
    if (typeof raw === "number" || /^\d{9,11}$/.test(String(raw).trim())) at = Math.floor(Number(raw))
    else {
      if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(String(raw).trim())) return { error: "go_live_at needs a time zone offset (for example 2026-12-10T15:30:00Z), or send go_live_local with a timezone" }
      const ms = Date.parse(String(raw).trim())
      if (!Number.isFinite(ms)) return { error: "That go-live date and time isn't valid" }
      at = Math.floor(ms / 1000)
    }
    if (tz && !isValidTimeZone(tz)) return { error: "That time zone isn't recognised" }
    if (!tz) tz = "UTC"
  }
  if (!Number.isFinite(at)) return { error: "That go-live date and time isn't valid" }
  if (at < now + MIN_LEAD_SECONDS) return { error: "Choose a go-live time at least a couple of minutes from now" }
  if (at > now + MAX_LEAD_SECONDS) return { error: "Listings can be scheduled up to 60 days ahead" }
  return { at, tz }
}
