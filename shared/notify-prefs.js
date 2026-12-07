// Notification preference matrix: category × channel.
// Pure helpers shared by the API and the Account UI. No I/O.

export const NOTIFY_CATEGORIES = [
  { id: "offers", label: "Offers", types: ["offer_received", "offer_accepted", "offer_declined", "offer_countered", "offer_expired", "offer_withdrawn"] },
  { id: "messages", label: "Messages", types: ["new_message"] },
  { id: "orders", label: "Orders", types: ["item_sold", "order_shipped", "order_delivered", "order_confirmed", "order_picked_up", "late_shipment", "shipping_exception", "checkout_needed", "return_requested", "return_accepted", "return_declined", "return_shipped", "return_received", "return_refunded", "return_escalated", "order_cancelled", "order_cancel_requested", "order_cancel_declined", "unpaid_order_cancelled", "unpaid_order_seller"] },
  { id: "auctions", label: "Auctions", types: ["auction_won", "auction_outbid", "auction_ended", "auction_winning", "auction_ending_soon", "auction_lost", "watched_auction_ended", "second_chance_offer", "second_chance_response"] },
  { id: "price_drops", label: "Price drops", types: ["price_drop"] },
  { id: "saved_searches", label: "Saved searches", types: ["saved_search_match"] },
  { id: "follows", label: "Follows", types: ["new_follower", "followed_seller_listing", "seller_back"] },
  { id: "reviews", label: "Reviews", types: ["review_received", "review_reply"] },
  { id: "questions", label: "Listing questions", types: ["question_asked", "question_answered"] },
  { id: "reservations", label: "Reservations and scheduled listings", types: ["item_reserved", "reservation_ended", "reservation_released", "listing_live"] },
  { id: "support", label: "Support", types: ["support_reply", "claim_opened", "claim_updated", "claim_resolved"] },
  { id: "safety", label: "Safety and security", types: ["safety_warning"], locked: true },
]

export const CHANNELS = [
  { id: "in_app", label: "In-app" },
  { id: "email_digest", label: "Email digest" },
  { id: "email_instant", label: "Instant email" },
]

export const DIGEST_TYPES = new Set(["saved_search_match", "followed_seller_listing"])

// Types that already have an instant-email template (email.js EMAIL_TYPE_LABELS, minus digest-only).
export const INSTANT_EMAIL_TYPES = new Set([
  "item_sold", "offer_received", "offer_countered", "offer_accepted",
  "order_shipped", "checkout_needed", "claim_opened", "claim_updated", "claim_resolved",
  "auction_won", "auction_outbid", "auction_winning", "auction_ending_soon", "auction_lost",
  "new_message", "late_shipment",
  "return_requested", "return_accepted", "return_declined", "return_shipped", "return_received", "return_refunded", "return_escalated",
  "order_picked_up", "order_confirmed", "price_drop",
  "order_cancelled", "order_cancel_requested", "order_cancel_declined",
])

// Feature 51: price-drop alerts are in-app by default. The instant email stays available as an opt-in.
export const EMAIL_OFF_BY_DEFAULT = new Set(["price_drops"])

export const DEFAULT_TZ = "America/Chicago"
export const DEFAULT_QUIET = { enabled: false, start: "22:00", end: "08:00", tz: DEFAULT_TZ }

const TYPE_TO_CATEGORY = (() => {
  const m = new Map()
  for (const cat of NOTIFY_CATEGORIES) for (const t of cat.types) m.set(t, cat)
  return m
})()

export const categoryOf = (type) => (TYPE_TO_CATEGORY.get(type) || null)
export const isLockedType = (type) => !!(categoryOf(type) && categoryOf(type).locked)
export const isLockedCategory = (id) => NOTIFY_CATEGORIES.some((c) => c.id === id && c.locked)

export const defaultMatrix = () => {
  const matrix = {}
  for (const cat of NOTIFY_CATEGORIES) {
    const hasInstant = cat.types.some((t) => INSTANT_EMAIL_TYPES.has(t))
    const hasDigest = cat.types.some((t) => DIGEST_TYPES.has(t))
    matrix[cat.id] = cat.locked
      ? { in_app: true, email_digest: true, email_instant: true }
      : {
        in_app: true,
        email_digest: hasDigest,
        email_instant: hasInstant && !EMAIL_OFF_BY_DEFAULT.has(cat.id),
      }
  }
  return matrix
}

export const emptyStoredPrefs = () => ({ matrix: defaultMatrix(), quiet_hours: { ...DEFAULT_QUIET } })

const asBool = (v, fallback) => (v === false ? false : v === true ? true : fallback)

/** Parse notification_prefs.prefs JSON (legacy per-type booleans and/or a matrix). */
export const parseStoredPrefs = (raw) => {
  let stored = raw
  if (typeof raw === "string") {
    try { stored = JSON.parse(raw) } catch { stored = {} }
  }
  if (!stored || typeof stored !== "object") stored = {}
  const base = defaultMatrix()
  if (stored.matrix && typeof stored.matrix === "object") {
    for (const cat of NOTIFY_CATEGORIES) {
      const cell = stored.matrix[cat.id] || {}
      base[cat.id] = {
        in_app: asBool(cell.in_app, base[cat.id].in_app),
        email_digest: asBool(cell.email_digest, base[cat.id].email_digest),
        email_instant: asBool(cell.email_instant, base[cat.id].email_instant),
      }
    }
  } else {
    // Legacy: prefs[type] === false turns the whole type off (in-app and email).
    for (const cat of NOTIFY_CATEGORIES) {
      const flags = cat.types.map((t) => stored[t])
      if (flags.some((v) => v === false) && flags.every((v) => v === false || v == null)) {
        base[cat.id].in_app = false
        base[cat.id].email_digest = false
        base[cat.id].email_instant = false
      }
    }
  }
  // Locked categories cannot be switched off on any channel.
  for (const cat of NOTIFY_CATEGORIES) {
    if (!cat.locked) continue
    base[cat.id] = { in_app: true, email_digest: true, email_instant: true }
  }
  const q = stored.quiet_hours && typeof stored.quiet_hours === "object" ? stored.quiet_hours : {}
  const quiet_hours = {
    enabled: !!q.enabled,
    start: validHHMM(q.start) || DEFAULT_QUIET.start,
    end: validHHMM(q.end) || DEFAULT_QUIET.end,
    tz: typeof q.tz === "string" && q.tz.length < 80 ? q.tz : DEFAULT_TZ,
  }
  return { matrix: base, quiet_hours }
}

/** Merge a matrix/quiet_hours patch, forcing locked categories on. */
export const applyPrefPatch = (current, patch) => {
  const cur = parseStoredPrefs(current)
  const next = { matrix: { ...cur.matrix }, quiet_hours: { ...cur.quiet_hours } }
  if (patch && patch.matrix && typeof patch.matrix === "object") {
    for (const cat of NOTIFY_CATEGORIES) {
      if (!patch.matrix[cat.id]) continue
      const cell = { ...next.matrix[cat.id], ...pickChannels(patch.matrix[cat.id]) }
      if (cat.locked) next.matrix[cat.id] = { in_app: true, email_digest: true, email_instant: true }
      else next.matrix[cat.id] = cell
    }
  }
  if (patch && patch.quiet_hours && typeof patch.quiet_hours === "object") {
    const q = patch.quiet_hours
    if (typeof q.enabled === "boolean") next.quiet_hours.enabled = q.enabled
    if (validHHMM(q.start)) next.quiet_hours.start = q.start
    if (validHHMM(q.end)) next.quiet_hours.end = q.end
    if (typeof q.tz === "string" && q.tz.trim()) next.quiet_hours.tz = q.tz.trim().slice(0, 80)
  }
  return next
}

const pickChannels = (cell) => {
  const out = {}
  for (const ch of CHANNELS) if (Object.prototype.hasOwnProperty.call(cell, ch.id)) out[ch.id] = !!cell[ch.id]
  return out
}

export const channelEnabled = (prefs, type, channel) => {
  if (isLockedType(type)) return true
  const cat = categoryOf(type)
  if (!cat) return true
  const parsed = prefs && prefs.matrix ? prefs : parseStoredPrefs(prefs)
  const cell = parsed.matrix[cat.id]
  if (!cell) return true
  return cell[channel] !== false
}

export const validHHMM = (s) => {
  const m = String(s || "").trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/)
  if (!m) return null
  return `${m[1].padStart(2, "0")}:${m[2]}`
}

const parseMinutes = (hhmm) => {
  const v = validHHMM(hhmm)
  if (!v) return 0
  const [h, m] = v.split(":").map(Number)
  return h * 60 + m
}

export const minutesInTimeZone = (unixSeconds, tz) => {
  const d = new Date(unixSeconds * 1000)
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz || DEFAULT_TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d)
    const hour = Number((parts.find((p) => p.type === "hour") || {}).value)
    const minute = Number((parts.find((p) => p.type === "minute") || {}).value)
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return 0
    return hour * 60 + minute
  } catch {
    // Unknown tz: fall back to UTC clock.
    return d.getUTCHours() * 60 + d.getUTCMinutes()
  }
}

export const inQuietHours = (unixSeconds, quiet) => {
  if (!quiet || !quiet.enabled) return false
  const start = parseMinutes(quiet.start)
  const end = parseMinutes(quiet.end)
  if (start === end) return false
  const cur = minutesInTimeZone(unixSeconds, quiet.tz || DEFAULT_TZ)
  if (start < end) return cur >= start && cur < end
  return cur >= start || cur < end
}

/** Unix seconds at the next quiet-hours end (exclusive end clock). */
export const nextQuietEnd = (unixSeconds, quiet) => {
  if (!inQuietHours(unixSeconds, quiet)) return unixSeconds
  const tz = quiet.tz || DEFAULT_TZ
  const endMin = parseMinutes(quiet.end)
  // Walk forward in 15-minute steps at most 24h — cheap and timezone-safe.
  let t = unixSeconds
  const limit = unixSeconds + 26 * 3600
  // Jump close to the boundary first: if we know current local minutes, add the delta.
  const cur = minutesInTimeZone(unixSeconds, tz)
  let deltaMin
  if (cur < endMin) deltaMin = endMin - cur
  else deltaMin = 24 * 60 - cur + endMin
  t = unixSeconds + deltaMin * 60
  // Land on or just after the end minute; nudge until we are out of quiet hours.
  for (let i = 0; i < 8 && t <= limit; i++) {
    if (!inQuietHours(t, quiet)) return t
    t += 60
  }
  return t
}

export const groupNotifications = (items, nowSec = Math.floor(Date.now() / 1000), tz = DEFAULT_TZ) => {
  const groups = []
  const byKey = new Map()
  for (const n of items || []) {
    const key = dayGroupLabel(n.created_at, nowSec, tz)
    if (!byKey.has(key)) {
      const g = { key, label: key, items: [] }
      byKey.set(key, g)
      groups.push(g)
    }
    const cat = categoryOf(n.type)
    byKey.get(key).items.push({ ...n, category: cat ? cat.id : "other", category_label: cat ? cat.label : "Other" })
  }
  return groups
}

const startOfDayInTz = (unixSeconds, tz) => {
  const cur = minutesInTimeZone(unixSeconds, tz)
  return unixSeconds - cur * 60
}

const dayGroupLabel = (created, nowSec, tz) => {
  const startToday = startOfDayInTz(nowSec, tz)
  const startThat = startOfDayInTz(created, tz)
  const days = Math.round((startToday - startThat) / 86400)
  if (days <= 0) return "Today"
  if (days === 1) return "Yesterday"
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric", year: "numeric" }).format(new Date(created * 1000))
  } catch {
    return new Date(created * 1000).toISOString().slice(0, 10)
  }
}

/** Alt text for a listing photo: seller-provided alt, otherwise the title. */
export const lotPhotoAlt = (lot, index = 0) => {
  if (!lot) return "Listing photo"
  const alts = parseImageAlts(lot.image_alts)
  const custom = (alts[index] || "").trim()
  const title = String(lot.title || "").trim()
  if (custom && title && custom.toLowerCase() !== title.toLowerCase()) return `${custom} (${title})`
  return custom || title || "Listing photo"
}

export const parseImageAlts = (raw) => {
  if (Array.isArray(raw)) return raw.map((s) => String(s || "").slice(0, 200))
  if (typeof raw === "string" && raw.trim()) {
    try {
      const v = JSON.parse(raw)
      if (Array.isArray(v)) return v.map((s) => String(s || "").slice(0, 200))
    } catch { /* plain string is a single alt */ }
    return [raw.slice(0, 200)]
  }
  return []
}

export const normalizeImageAlts = (keysJoined, rawAlts) => {
  const keys = String(keysJoined || "").split(",").map((s) => s.trim()).filter(Boolean)
  const alts = parseImageAlts(rawAlts)
  const out = keys.map((_, i) => String(alts[i] || "").trim().slice(0, 200))
  return JSON.stringify(out)
}
