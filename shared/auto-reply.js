// Feature 46: the vacation auto-reply a seller can edit. Pure functions, shared by the API (what is sent) and the
// settings page (the live preview), so what the seller sees is exactly what a buyer receives.
//
// Placeholders: {buyer} the buyer's first name (or "there"), {shop} the seller's shop name, {back} "I'm back on Dec 20."
// or "I'll be back soon." A template without {back} still gets the return date added when there is one.

export const REPLY_TEMPLATE_MAX = 600
export const AUTO_REPLY_BODY_MAX = 2000
export const DEFAULT_AUTO_REPLY = "Hi {buyer}, thanks for your message! I'm away right now, so buying, offers and bids are paused. {back} I'll reply as soon as I can."

export const fmtAwayDate = (ts) => new Date(Number(ts) * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

export const backSentence = (until) => (until ? `I'm back on ${fmtAwayDate(until)}.` : "I'll be back soon.")

const firstName = (name) => {
  const w = String(name || '').trim().split(/\s+/)[0] || ''
  return /^[\p{L}][\p{L}'’-]{0,30}$/u.test(w) ? w : ''
}

/**
 * The text a buyer gets. `template` is the seller's own text, else their vacation note, else the default.
 * vars: { buyer (name), shop (name), until (unix seconds or null) }.
 */
export const renderAutoReply = (template, vars = {}) => {
  const base = String(template || '').trim() || DEFAULT_AUTO_REPLY
  const hasBack = /\{back\}/i.test(base)
  let out = base
    .replace(/\{buyer\}/gi, firstName(vars.buyer) || 'there')
    .replace(/\{shop\}/gi, String(vars.shop || '').trim() || 'my shop')
    .replace(/\{back\}/gi, backSentence(vars.until))
  if (!hasBack && vars.until) out = `${out} ${backSentence(vars.until)}`
  return out.replace(/[ \t]{2,}/g, ' ').replace(/ +([.,!?])/g, '$1').trim().slice(0, AUTO_REPLY_BODY_MAX)
}

/** The template that applies: the dedicated one, else the older vacation note. */
export const templateOf = (u) => String((u && (u.vacation_reply || u.vacation_message)) || '').trim()
