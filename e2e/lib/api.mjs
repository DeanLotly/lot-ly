// API helpers used for seeding, assertions and teardown. Browser flows drive the UI; these only set the stage.
import { API, ADMIN_TOKEN, RUN, QA_HEADERS } from './config.mjs'
import { makePng } from './png.mjs'

export const PASSWORD = 'QaE2e-pass-' + RUN + '!'

export async function call(path, { method = 'GET', token, json, form, headers = {} } = {}) {
  const h = { ...QA_HEADERS, ...headers }
  if (token) h.Authorization = 'Bearer ' + token
  let body
  if (json !== undefined) { h['Content-Type'] = 'application/json'; body = JSON.stringify(json) } else if (form) body = form
  const res = await fetch(API + path, { method, headers: h, body })
  const text = await res.text()
  let data
  try { data = JSON.parse(text) } catch { data = { raw: text.slice(0, 300) } }
  return { status: res.status, ok: res.ok, data, text, headers: res.headers }
}

export const admin = (path, opts = {}) => call(path, { ...opts, token: ADMIN_TOKEN })

let seq = 0
/** Seed one throwaway member through the admin-only endpoint. `fresh` skips the 40-day backdate so new-account limits apply. */
export async function seedUser(label, opts = {}) {
  const tag = String(label).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'user'
  const email = `qa-e2e-${tag}-${++seq}-${RUN}@lot-ly.test`
  const r = await admin('/api/admin/e2e/seed-user', { method: 'POST', json: { email, password: PASSWORD, name: opts.name || `E2E ${label}`, fresh: !!opts.fresh, balance_cents: opts.balanceCents || 0, limits_lifted: !!opts.limitsLifted } })
  if (!r.ok) throw new Error(`seed ${email} failed: ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`)
  // Skip the first-login onboarding sheet unless the test is about it.
  if (!opts.fresh) await call('/api/me/feed-prefs', { method: 'PUT', token: r.data.token, json: { skipped: true } })
  return { id: r.data.id, email, token: r.data.token, name: opts.name || `E2E ${label}`, username: r.data.username, password: PASSWORD }
}

export async function uploadPhoto(token, color) {
  const form = new FormData()
  form.append('file', new Blob([makePng(240, 180, color || [210, 130, 70])], { type: 'image/png' }), 'qa.png')
  const r = await call('/api/upload', { method: 'POST', token, form })
  if (!r.data.key) throw new Error('upload failed ' + JSON.stringify(r.data).slice(0, 160))
  return r.data
}

export async function upload(token, color) {
  const data = await uploadPhoto(token, color)
  return data.key
}

/** Create a fixed-price (or auction) listing as `seller`. Returns the lot id. */
export async function createLot(seller, fields = {}) {
  let key = fields.image_keys
  let width = fields.image_width
  let height = fields.image_height
  if (!key) {
    const up = await uploadPhoto(seller.token)
    key = up.key
    if (width == null) width = up.width
    if (height == null) height = up.height
  }
  const r = await call('/api/lots', { method: 'POST', token: seller.token, json: {
    title: 'E2E lamp ' + Math.random().toString(36).slice(2, 7),
    description: 'Seeded by the e2e suite. Honest description of a used item in good condition.',
    category: 'home', condition: 'good', listing_type: 'fixed', starting_bid: 2500,
    shipping_type: 'free', ...fields, image_keys: key,
    ...(width && height ? { image_width: width, image_height: height } : {}),
  } })
  const id = r.data.id || (r.data.lot && r.data.lot.id)
  if (!id) throw new Error('createLot failed: ' + r.status + ' ' + JSON.stringify(r.data).slice(0, 200))
  return id
}

export const me = (u) => call('/api/me', { token: u.token }).then((r) => r.data.user)
export const getLot = (id, token) => call('/api/lots/' + encodeURIComponent(id), { token }).then((r) => r.data.lot || r.data)
export const orders = (u) => call('/api/orders', { token: u.token }).then((r) => r.data.orders || r.data)

export async function cleanup(run = RUN) {
  if (!ADMIN_TOKEN) return null
  const r = await admin('/api/admin/e2e/cleanup', { method: 'POST', json: { run } })
  return r.data
}
export async function status() {
  if (!ADMIN_TOKEN) return null
  const r = await admin('/api/admin/e2e/status')
  return r.data && r.data.status
}

export const ADDRESS = { name: 'E2E Buyer', line1: '12 Market St', city: 'Portland', state: 'OR', zip: '97201', country: 'US' }

/** Buy a fixed-price lot through the API (UI flows buy through the dialog). Returns the order id. */
export async function buyNow(buyer, lotId) {
  const r = await call('/api/purchase', { method: 'POST', token: buyer.token, json: { lot_id: lotId, address: ADDRESS } })
  const id = (r.data.order && r.data.order.id) || r.data.order_id || r.data.id
  if (!r.ok || !id) throw new Error('buyNow failed: ' + r.status + ' ' + JSON.stringify(r.data).slice(0, 200))
  return id
}
export const orderOf = (u, id) => call('/api/orders/' + id, { token: u.token }).then((r) => r.data.order)
/** Move a delivered order's delivery time back (Feature 67) and run the sweeps, which include the auto-confirm. */
export const ageDelivery = (orderId, seconds) => admin('/api/admin/e2e/age', { method: 'POST', json: { order_id: orderId, delivered_seconds: seconds } })
export const orderAction = (u, id, action, json) => call(`/api/orders/${id}/${action}`, { method: 'POST', token: u.token, json })
/** Two-step offers: move an accepted offer's 24-hour deadline into the past; the next read expires it. */
export const ageOfferHold = (offerId) => admin('/api/admin/e2e/age', { method: 'POST', json: { hold_offer_id: offerId, sweep: false } })
