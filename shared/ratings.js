// Feature 42(a): optional sub-ratings on a review. Pure helpers shared by the API, tests and UI.

export const SUB_RATING_MIN_COUNT = 3

export const SUB_RATINGS = [
  { key: "item", field: "rating_item", label: "Item as described" },
  { key: "shipping", field: "rating_shipping", label: "Shipping speed" },
  { key: "comms", field: "rating_comms", label: "Communication" },
]

/** Read the optional sub-ratings from a review body. Blank or missing means "not rated". */
export const parseSubRatings = (body) => {
  const out = {}
  const src = (body && typeof body.sub_ratings === "object" && body.sub_ratings) || body || {}
  for (const s of SUB_RATINGS) {
    const raw = src[s.key] != null ? src[s.key] : (src[s.field] != null ? src[s.field] : null)
    if (raw == null || raw === "" || raw === 0 || raw === "0") { out[s.field] = null; continue }
    const n = Number(raw)
    if (!Number.isInteger(n) || n < 1 || n > 5) return { error: `${s.label} must be a rating from 1 to 5` }
    out[s.field] = n
  }
  return out
}

const round1 = (v) => (v == null ? null : Math.round(Number(v) * 10) / 10)

/** Averages that are safe to show: only dimensions with at least SUB_RATING_MIN_COUNT ratings. `row` carries sub_item_avg / sub_item_n etc. */
export const subRatingSummary = (row) => {
  const cols = { item: ["sub_item_avg", "sub_item_n"], shipping: ["sub_ship_avg", "sub_ship_n"], comms: ["sub_comm_avg", "sub_comm_n"] }
  const out = []
  for (const s of SUB_RATINGS) {
    const [a, n] = cols[s.key]
    const count = Number(row && row[n]) || 0
    if (count >= SUB_RATING_MIN_COUNT && row[a] != null) out.push({ key: s.key, label: s.label, avg: round1(row[a]), count })
  }
  return out
}
