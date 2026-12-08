import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CONDITIONS, conditionLabel, sizeSetForCategory, SIZE_SETS, COLORS, MATERIALS, CATALOG_BRANDS, splitFilter, joinFilter } from './catalog.js'
import { parseSeoPath, itemPath, shopPath, categoryPath, categoryFromSlug, unavailableCopy, isUnavailableLot, matchesItemParam } from '../../shared/seo.js'
import { memberSinceLabel } from '../../shared/shop.js'
import { BIDDING_HELP, BUYER_PROTECTION_HELP, FEE_HELP, parseHelpPath } from '../../shared/help.js'
import { lotPhotoAlt, groupNotifications } from '../../shared/notify-prefs.js'
import { buildChart, shortDate } from '../../shared/insights.js'
import { findVariant, unitPriceOf, variantLabel } from '../../shared/variants.js'
import { VariantPicker, QuantitySelect } from './Variations.jsx'
import { SpotlightTag, SpotlightAction, isSpotlit } from './Spotlight62.jsx'
import { ListingInformBlock, ReportSellerLink } from './Inform69.jsx'
import { SubRatingBars, SubRatingLine, fmtWhen } from './Listing42.jsx'
import { BidNotice, BuyerChip } from './Trust44.jsx'
import { ReplyBox } from './Away45.jsx'
import { CombinedShipNote } from './Away46.jsx'
import { combineShipping, rulesOf as combinedRulesOf } from '../../shared/combined-shipping.js'
import { Icons } from './HeaderNav50.jsx'
import { HeartIcon } from './Heart50.jsx'
import { OfferModal } from './OfferModal50.jsx'
import { acceptsOffers } from '../../shared/offers.js'
import { salePriceCents, saleTagLabel } from '../../shared/shop-sale.js'
import ListingQuestions from './ListingQuestions.jsx'
import { matchingSavedSearch } from '../../shared/saved-search.js'
import { IMG_ORIGIN as VARIANT_ORIGIN, CARD_SIZES, RAIL_SIZES, HERO_SIZES, THUMB_SIZES, firstImageKey, isStoredKey, srcSetFor, widthsFor } from '../../shared/image-src.js'

// In the iPhone and Android apps (Capacitor, see docs/MOBILE.md) the pages are bundled inside the app and load from
// capacitor://localhost (iOS) or https://localhost (Android), so the API and share links must use the real site.
// Sign-in is a Bearer token kept in localStorage (no cookies), so it works from either origin.
export const IS_NATIVE = typeof window !== 'undefined' && !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform())
export const SITE_ORIGIN = IS_NATIVE || typeof location === 'undefined' ? 'https://lot-ly.com' : location.origin
// On the web the API is served from this site's own origin (/api/*), which is where the zone's WAF and rate limits apply.
export const API = IS_NATIVE ? 'https://lot-ly.com' : ''
// Uploaded photos are served straight from R2 on this domain: a static, cached host that never runs a Worker.
export const IMG_ORIGIN = 'https://img.lot-ly.com'
const LEGACY_IMG = /^https?:\/\/[^/]*(?:workers\.dev|lot-ly\.com)\/api\/image\/([^?#]+)/i
export function authHeaders(json) {
  const h = { Authorization: 'Bearer ' + (localStorage.getItem('lotly-token') || '') }
  if (json) h['Content-Type'] = 'application/json'
  return h
}

export const sessionListeners = new Set()
export function getToken() {
  return localStorage.getItem('lotly-token') || ''
}
export function clearStoredSession() {
  const had = !!localStorage.getItem('lotly-token')
  localStorage.removeItem('lotly-token')
  if (had) sessionListeners.forEach((fn) => { try { fn() } catch {} })
  return had
}
// "Some info may be out of date": the API serves a saved snapshot (X-Lotly-Stale: 1) if its database is unavailable.
let catalogNotice = ''
const noticeListeners = new Set()
export const getCatalogNotice = () => catalogNotice
export function subscribeCatalogNotice(fn) {
  noticeListeners.add(fn)
  return () => noticeListeners.delete(fn)
}
function setCatalogNotice(next) {
  if (next === catalogNotice) return
  catalogNotice = next
  noticeListeners.forEach((fn) => fn(next))
}
const CATALOG_PATH = /^\/api\/(lots|sellers)(\/|\?|$)/
function trackCatalogNotice(res, pathOnly) {
  if (!CATALOG_PATH.test(pathOnly)) return
  if (res.headers.get('X-Lotly-Stale') === '1') setCatalogNotice('stale')
  else if (res.status === 503) setCatalogNotice('down')
  else if (res.ok) setCatalogNotice('')
}
export async function apiFetch(path, opts = {}) {
  const { json: asJson, auth = true, ...rest } = opts
  const headers = { ...(rest.headers || {}) }
  const token = auth ? getToken() : ''
  if (auth) {
    if (!headers.Authorization) headers.Authorization = 'Bearer ' + token
    if (asJson && !headers['Content-Type']) headers['Content-Type'] = 'application/json'
  } else if (asJson && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json'
  }
  const url = /^https?:\/\//i.test(path) ? path : API + path
  const res = await fetch(url, { ...rest, headers })
  if ((rest.method || 'GET') === 'GET') trackCatalogNotice(res, url.startsWith(API) ? url.slice(API.length) : path)
  if (res.status === 401 && token) {
    let err = ''
    try { const d = await res.clone().json(); err = d.error || d.message || '' } catch {}
    const pathOnly = (url.startsWith(API) ? url.slice(API.length) : path).split('?')[0]
    if (pathOnly === '/api/me' || /invalid session/i.test(String(err))) clearStoredSession()
  }
  return res
}
export async function apiJson(path, opts) {
  const res = await apiFetch(path, opts)
  try { return await res.json() } catch { return { error: 'Bad response' } }
}
// Public flags from /api/config (stripe_enabled, usps_enabled, ...). Cached for the page and for the tab (sessionStorage)
// so copy that depends on a flag does not flip after first paint for returning visitors.
let publicConfigPromise = null
/** "Women · Adult" from a listing's optional who-it's-for fields, or '' when the seller left both blank. */
export const whoForText = (lot) => [({ women: 'Women', men: 'Men', unisex: 'Unisex' })[lot && lot.gender], ({ adult: 'Adult', kids: 'Kids', baby: 'Baby' })[lot && lot.age_group]].filter(Boolean).join(' · ')
export function fetchPublicConfig() {
  if (!publicConfigPromise) {
    publicConfigPromise = apiFetch('/api/config').then(r => r.json()).then(c => {
      try { sessionStorage.setItem('lotly_cfg', JSON.stringify(c)) } catch { /* private mode */ }
      return c
    }).catch(() => { publicConfigPromise = null; return {} })
  }
  return publicConfigPromise
}
let deferredGate = null
function deferredConfigGate() {
  if (!deferredGate) deferredGate = new Promise(res => setTimeout(res, 4000))
  return deferredGate
}
export function usePublicConfig(opts) {
  const defer = !!(opts && opts.defer)
  const [cfg, setCfg] = useState(() => { try { return JSON.parse(sessionStorage.getItem('lotly_cfg') || 'null') } catch { return null } })
  useEffect(() => {
    let on = true
    const run = () => fetchPublicConfig().then(c => { if (on) setCfg(prev => (prev && JSON.stringify(prev) === JSON.stringify(c)) ? prev : c) })
    // Chrome pieces such as the footer wait until the page has settled so the extra request never competes with
    // the lot / listing data that paints the page.
    if (!defer || publicConfigPromise) run()
    else deferredConfigGate().then(run)
    return () => { on = false }
  }, [])
  return cfg
}
export function navItemActive(item, routeName) {
  if (item === 'Home') return routeName === 'home' || routeName === 'search' || routeName === 'category'
  if (item === 'Following') return routeName === 'following'
  if (item === 'Watchlist') return routeName === 'watchlist'
  if (item === 'Account') return routeName === 'account'
  return false
}
export function StarRating({ value, onChange, size = 18 }) {
  const current = Number(value) || 0
  return (
    <span style={{ display: 'inline-flex', gap: 1, verticalAlign: 'middle' }}>
      {[1, 2, 3, 4, 5].map(n => (
        <span key={n} onClick={onChange ? (e) => { e.stopPropagation(); onChange(n) } : undefined} style={{ cursor: onChange ? 'pointer' : 'default', fontSize: size, color: n <= current ? '#c4a012' : '#ddd', lineHeight: 1 }}>{n <= current ? '★' : '☆'}</span>
      ))}
    </span>
  )
}
export function RatingLabel({ avg, count, style }) {
  if (!count) return null
  return <span style={{ color: '#8a6d12', fontWeight: 600, ...style }}>★{Number(avg).toFixed(1)} ({count})</span>
}
export const CATS = [
  { id: 'All', slugs: [] },
  { id: 'Fashion', slugs: ['fashion'] },
  { id: 'Shoes', slugs: ['shoes'] },
  { id: 'Electronics', slugs: ['electronics'] },
  { id: 'Home & Design', slugs: ['home'] },
  { id: 'Toys & Kids', slugs: ['toys'] },
  { id: 'Collectibles', slugs: ['collectibles'] },
  { id: 'Books', slugs: ['books'] },
  { id: 'Sports', slugs: ['sports'] },
  { id: 'Vintage', slugs: ['vintage'] },
  { id: 'Art', slugs: ['art'] },
  { id: 'Watches', slugs: ['watches'] },
]
// Shown when a listing has no photo. Hosted on R2 like every other listing image.
export const PLACEHOLDERS = [
  `${IMG_ORIGIN}/b176bb2f-ad69-424f-a532-d1ea04abea8c.jpg`,
]
export function lotImageSrc(keys, i = 0, opts) {
  const k = (keys || '').split(',').map(s => s.trim()).filter(Boolean)[i]
  if (!k) {
    return PLACEHOLDERS[0]
  }
  if (/^https?:\/\//i.test(k)) {
    const legacy = LEGACY_IMG.exec(k)
    if (legacy) return `${IMG_ORIGIN}/${legacy[1]}`
    return k
  }
  return `${IMG_ORIGIN}/${encodeURIComponent(k)}`
}

// Smaller copies of a photo (WebP, plus AVIF where the browser can encode it), uploaded one file per request so no single
// request is large. The server checks each file's real format, width and size (600 KB max).
const VARIANT_MAX_BYTES = 600 * 1024
const variantSourceCache = new Map()

async function encodeVariant(bitmap, w, type, q) {
  const scale = Math.min(1, w / bitmap.width)
  const cw = Math.max(1, Math.round(bitmap.width * scale))
  const ch = Math.max(1, Math.round(bitmap.height * scale))
  const canvas = document.createElement('canvas')
  canvas.width = cw; canvas.height = ch
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, cw, ch)
  // Browsers that cannot encode AVIF quietly return a PNG. Only keep a blob that really is the format we asked for.
  for (const quality of [q, q - 0.14, q - 0.28]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, Math.max(0.3, quality)))
    if (!blob || blob.type !== type || blob.size <= 32) return null
    if (blob.size <= VARIANT_MAX_BYTES) return blob
  }
  return null
}

/**
 * Send the smaller copies of one photo together in one request (a few at a time only if they add up to more than 4 MB).
 * One request per photo keeps a 10-photo listing well inside the per-IP upload limit.
 */
async function postVariants(key, parts, headers) {
  const batches = []
  let cur = []
  let size = 0
  for (const part of parts) {
    if (cur.length && size + part.blob.size > 4 * 1024 * 1024) { batches.push(cur); cur = []; size = 0 }
    cur.push(part); size += part.blob.size
  }
  if (cur.length) batches.push(cur)
  let stored = 0
  for (const batch of batches) {
    const form = new FormData()
    form.append('key', key)
    for (const part of batch) form.append('v_' + part.w + '_' + part.format, part.blob, key + '__w' + part.w + '.' + part.format)
    try {
      const res = await apiFetch('/api/image-variants', { method: 'POST', headers, body: form })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data) stored += Number(data.stored) || 0
    } catch { /* the original photo still works */ }
  }
  return stored
}

/** Make and store the smaller copies of one stored photo. `source` is the original image (File/Blob). Returns how many were stored. */
export async function uploadPhotoVariants(key, source, naturalWidth, headers) {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined' || !key || !source) return 0
  let bitmap
  try { bitmap = await createImageBitmap(source) } catch { return 0 }
  const widths = widthsFor(bitmap.width || naturalWidth)
  const parts = []
  for (const w of widths) {
    for (const [type, format, q] of [['image/webp', 'webp', 0.76], ['image/avif', 'avif', 0.5]]) {
      try {
        const blob = await encodeVariant(bitmap, w, type, q)
        if (blob) parts.push({ w, format, blob })
      } catch { /* one size failing must not stop the others */ }
    }
  }
  const stored = parts.length ? await postVariants(key, parts, headers) : 0
  try { bitmap.close && bitmap.close() } catch {}
  return stored
}

/** True when the smallest WebP copy of this photo is already stored. */
async function hasSmallVariant(key) {
  try {
    const res = await apiFetch('/api/image/' + encodeURIComponent(key + '__w320.webp'))
    const type = String(res.headers.get('content-type') || '')
    try { await res.body?.cancel() } catch {}
    return res.ok && type.startsWith('image/')
  } catch { return false }
}

/**
 * Photos that were not uploaded from this browser (imported listings) have no smaller copies. Make them from the stored
 * originals, one photo at a time, skipping any that already have them. Best effort.
 */
export async function ensurePhotoVariants(keys, headers) {
  const list = (keys || []).filter((k) => k && !/^https?:\/\//i.test(k)).slice(0, 10)
  for (const key of list) {
    if (variantSourceCache.has(key)) continue
    variantSourceCache.set(key, true)
    try {
      if (await hasSmallVariant(key)) continue
      const res = await apiFetch('/api/image/' + encodeURIComponent(key))
      if (!res.ok) continue
      const blob = await res.blob()
      await uploadPhotoVariants(key, blob, 0, headers)
    } catch { /* the original photo still works */ }
  }
}

export async function uploadListingPhoto(file, headers) {
  const form = new FormData()
  form.append('file', file)
  const up = await apiFetch('/api/upload', { method: 'POST', headers, body: form })
  const data = await up.json()
  if (data && data.key) {
    try { await uploadPhotoVariants(data.key, file, data.width, headers) } catch {}
  }
  return data
}

export function lotImageList(keys) {
  return (keys || '').split(',').map(s => s.trim()).filter(Boolean)
}

/** Responsive photo: pre-generated AVIF/WebP srcset, original as fallback. Width/height keep masonry and the item hero stable. */
export function LotPicture({ keys, index = 0, lot, alt, sizes, widths, priority, loading, onClick, className, imgStyle, draggable }) {
  const key = firstImageKey(keys, index)
  const src = lotImageSrc(keys, index)
  const natW = Number(lot && lot.image_width) || 0
  const natH = Number(lot && lot.image_height) || 0
  const w = natW > 0 ? natW : 800
  const h = natH > 0 ? natH : 800
  const webp = isStoredKey(key) ? srcSetFor(VARIANT_ORIGIN, key, 'webp', natW, widths) : ''
  const style = { width: '100%', height: '100%', objectFit: 'cover', display: 'block', maxWidth: '100%', ...(imgStyle || {}) }
  const img = (
    <img
      src={src}
      alt={alt || ''}
      width={w}
      height={h}
      sizes={sizes}
      loading={loading || (priority ? 'eager' : 'lazy')}
      fetchPriority={priority ? 'high' : 'low'}
      decoding="async"
      draggable={draggable}
      onClick={onClick}
      style={style}
    />
  )
  if (!webp) return img
  return (
    <picture className={className} style={{ display: 'block', width: '100%', height: '100%' }}>
      {webp ? <source type="image/webp" srcSet={webp} sizes={sizes} /> : null}
      {img}
    </picture>
  )
}
// One 1s timer for every visible Countdown, instead of an interval per card.
export const tickListeners = new Set()
export let tickTimer = 0
export function subscribeTick(fn) {
  tickListeners.add(fn)
  if (tickListeners.size === 1) tickTimer = window.setInterval(() => tickListeners.forEach(f => f()), 1000)
  return () => {
    tickListeners.delete(fn)
    if (tickListeners.size === 0 && tickTimer) { clearInterval(tickTimer); tickTimer = 0 }
  }
}
export const MAX_PHOTOS = 10
export function parseTiers(v) {
  let t = v
  if (typeof t === 'string') { try { t = JSON.parse(t) } catch { t = [] } }
  return Array.isArray(t) ? t.filter(x => x && x.min >= 2 && x.pct > 0).map(x => ({ min: Number(x.min), pct: Number(x.pct) })).sort((a, b) => a.min - b.min) : []
}
export function tierPct(tiers, n) {
  let pct = 0
  for (const t of tiers || []) if (n >= t.min) pct = t.pct
  return pct
}
export function tierText(tiers) {
  return (tiers || []).map(t => `${t.min}+ items ${t.pct}% off`).join(' · ')
}
export function fmtAway(until) {
  return until ? new Date(until * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''
}
export function AwayNotice({ until, own }) {
  const untilLabel = until ? fmtAway(until) : ''
  const headline = own
    ? (untilLabel ? `Away until ${untilLabel}.` : 'Vacation mode is on.')
    : (untilLabel ? `Away until ${untilLabel}.` : 'Seller is away.')
  return (
    <div style={{ fontSize: 13, color: '#5b4a8a', marginBottom: 10, padding: '10px 12px', background: '#f3effb', border: '1px solid #d9cff0', borderRadius: 10, lineHeight: 1.45 }}>
      <b>{headline}</b> {own ? 'Buyers can\u2019t buy, bid, or offer until you\u2019re back. Running auctions keep counting down.' : 'Buying, bidding, and offers are paused. You can still message them and they\u2019ll reply when back.'}
    </div>
  )
}


export const LIMIT = 24
export const DEFAULT_FILTERS = { q: '', category: '', min_price: '', max_price: '', condition: '', size: '', brand: '', color: '', material: '', type: '', sort: 'newest' }
export const ACCOUNT_SECTIONS = ['overview', 'wallet', 'sales', 'dashboard', 'listings', 'orders', 'returns', 'claims', 'bids', 'offers', 'messages', 'favorites', 'following', 'recent', 'addresses', 'searches', 'preferences', 'settings', 'notifications', 'email', 'security', 'support', 'admin', 'purchases', 'selling', 'saved', 'settings-menu']
export const ACCOUNT_LABELS = {
  overview: 'Overview', wallet: 'Wallet', dashboard: 'Dashboard', listings: 'My listings', orders: 'Orders', sales: 'Sales', returns: 'Returns', claims: 'Claims',
  bids: 'Bids', offers: 'Offers', messages: 'Messages', favorites: 'Favorites', following: 'Following', recent: 'Recently viewed',
  addresses: 'Addresses', searches: 'Saved searches', preferences: 'Preferences', settings: 'Seller settings', notifications: 'Notifications', email: 'Email', security: 'Security', support: 'Help & support', admin: 'Admin', purchases: 'Purchases', selling: 'Selling', saved: 'Favorites', 'settings-menu': 'Settings',
}
export const PAGE_MAX = 1240
export function pageGutter(width) {
  if (width >= 1024) return 24
  if (width >= 768) return 16
  return 12
}
export function pageShellStyle(gutter, extra) {
  return { width: '100%', maxWidth: PAGE_MAX, marginLeft: 'auto', marginRight: 'auto', paddingLeft: gutter, paddingRight: gutter, boxSizing: 'border-box', minWidth: 0, ...(extra || {}) }
}
export function useMedia() {
  const read = () => {
    const w = typeof window === 'undefined' ? 400 : window.innerWidth
    const cols = w >= 1240 ? 5 : w >= 1024 ? 4 : w >= 768 ? 3 : 2
    return { width: w, cols, gutter: pageGutter(w), narrow: w < 560, phone: w < 768 }
  }
  const [m, setM] = useState(read)
  useEffect(() => {
    const on = () => setM(read())
    on()
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return m
}

// Layout effect: lock the page scroll before the overlay's first paint so a scrollbar disappearing never nudges the panel.
export function useLockBody(lock = true) {
  useLayoutEffect(() => {
    if (!lock) return
    const prevBody = document.body.style.overflow
    const prevHtml = document.documentElement.style.overflow
    const prevPadding = document.body.style.paddingRight
    const sb = window.innerWidth - document.documentElement.clientWidth
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'
    if (sb > 0) document.body.style.paddingRight = sb + 'px'
    return () => {
      document.body.style.overflow = prevBody
      document.documentElement.style.overflow = prevHtml
      document.body.style.paddingRight = prevPadding
    }
  }, [lock])
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function useFocusTrap(active, ref, { onEscape, restore = true } = {}) {
  const prev = useRef(null)
  // Callers pass a fresh onEscape arrow on every render. Reading it through a ref keeps the effect below from re-running
  // on each keystroke, which used to yank focus back to the first field of the dialog (the signup Email-to-Name jump).
  const escRef = useRef(onEscape)
  escRef.current = onEscape
  useEffect(() => {
    if (!active) return
    prev.current = document.activeElement
    const root = ref && ref.current
    const list = () => {
      if (!root) return []
      return [...root.querySelectorAll(FOCUSABLE)].filter((el) => {
        const s = getComputedStyle(el)
        return s.display !== 'none' && s.visibility !== 'hidden' && !el.closest('[aria-hidden="true"]')
      })
    }
    const first = list()[0]
    if (first && first !== document.activeElement) {
      try { first.focus() } catch {}
    }
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        if (escRef.current) { e.preventDefault(); escRef.current() }
        return
      }
      if (e.key !== 'Tab') return
      const els = list()
      if (!els.length) { e.preventDefault(); return }
      const i = els.indexOf(document.activeElement)
      if (e.shiftKey && (i <= 0)) { e.preventDefault(); els[els.length - 1].focus() }
      else if (!e.shiftKey && (i === els.length - 1 || i < 0)) { e.preventDefault(); els[0].focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      if (restore && prev.current && typeof prev.current.focus === 'function') {
        try { prev.current.focus() } catch {}
      }
    }
  }, [active, restore])
}

export const CARD_ASPECT_MIN = 3 / 4
export const CARD_ASPECT_MAX = 4 / 3
export const CARD_ASPECT_FALLBACK = 4 / 5
export const MASONRY_GAP = 10
export const MASONRY_META = 133 // text block under the photo, including the always-present 19px flag row (Offers welcome / Bundle discount)

/** Width/height for a card photo box. Unknown ratios fall back to 4:5; extremes clamp to 3:4–4:3. */
export function lotCardAspect(lot) {
  const w = Number(lot && lot.image_width)
  const h = Number(lot && lot.image_height)
  if (!w || !h || w <= 0 || h <= 0) return CARD_ASPECT_FALLBACK
  let r = w / h
  if (r < CARD_ASPECT_MIN) r = CARD_ASPECT_MIN
  if (r > CARD_ASPECT_MAX) r = CARD_ASPECT_MAX
  return r
}

/** Shortest-column masonry. Ties go left so reading order stays left to right when heights match. */
export function packMasonry(lots, colCount, { width, gutter } = {}) {
  const n = Math.max(1, colCount || 2)
  const cols = Array.from({ length: n }, () => [])
  const heights = Array(n).fill(0)
  const avail = Math.max(120, (Math.min(Number(width) || PAGE_MAX, PAGE_MAX) - 2 * (gutter || 12) - (n - 1) * MASONRY_GAP))
  const colWidth = avail / n
  for (const lot of lots || []) {
    const photoH = colWidth / lotCardAspect(lot)
    const h = photoH + MASONRY_META + MASONRY_GAP
    let i = 0
    for (let c = 1; c < n; c++) if (heights[c] < heights[i] - 0.5) i = c
    cols[i].push(lot)
    heights[i] += h
  }
  return cols
}

export function useLayoutMedia() {
  const live = useMedia()
  const skip = useRef(true)
  const [layout, setLayout] = useState(live)
  useEffect(() => {
    if (skip.current) {
      skip.current = false
      setLayout(live)
      return
    }
    const t = setTimeout(() => setLayout(live), 160)
    return () => clearTimeout(t)
  }, [live.width, live.cols, live.gutter, live.narrow, live.phone])
  return layout
}

export function LotGrid({ cols, children }) {
  return (
    <div style={{ display: 'flex', gap: MASONRY_GAP, alignItems: 'flex-start', width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' }}>
      {(cols || []).map((col, ci) => (
        <div key={ci} style={{ flex: '1 1 0', minWidth: 0, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: MASONRY_GAP }}>
          {col.map(children)}
        </div>
      ))}
    </div>
  )
}

export const RECENT_LOTS_KEY = 'lotly-recent-lots'
export const RECENT_SEARCH_KEY = 'lotly-recent-searches'
export function readJsonKey(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null')
    return v == null ? fallback : v
  } catch { return fallback }
}
export function writeJsonKey(key, v) { try { localStorage.setItem(key, JSON.stringify(v)) } catch {} }
export function loadLocalRecentLots() {
  const a = readJsonKey(RECENT_LOTS_KEY, [])
  return Array.isArray(a) ? a.filter(x => x && x.id).slice(0, 40) : []
}
export function pushLocalRecentLot(lot) {
  if (!lot || !lot.id) return
  const slim = { id: lot.id, title: lot.title, image_keys: lot.image_keys, current_bid: lot.current_bid, listing_type: lot.listing_type, brand: lot.brand, viewed_at: Date.now() }
  writeJsonKey(RECENT_LOTS_KEY, [slim, ...loadLocalRecentLots().filter(x => x.id !== lot.id)].slice(0, 40))
}
export function loadLocalSearches() {
  const a = readJsonKey(RECENT_SEARCH_KEY, [])
  return Array.isArray(a) ? a.map(x => typeof x === 'string' ? x : (x && (x.q || x.query))).filter(Boolean).slice(0, 12) : []
}
export function pushLocalSearch(q) {
  const t = String(q || '').trim().slice(0, 80)
  if (t.length < 2) return
  writeJsonKey(RECENT_SEARCH_KEY, [t, ...loadLocalSearches().filter(x => x.toLowerCase() !== t.toLowerCase())].slice(0, 12))
}

export const soldDateLabel = (ts) => (ts ? new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '')

export function LotRail({ title, lots, onOpen, subtitle, sold }) {
  if (!lots || !lots.length) return null
  return (
    <div style={{ margin: '4px 0 18px', minWidth: 0, maxWidth: '100%' }}>
      <h3 style={{ fontSize: 16, fontWeight: 700, margin: sold || subtitle ? '0 0 2px' : '0 0 10px' }}>{title}</h3>
      {subtitle ? <div style={{ fontSize: 12, color: '#5C4A3A', marginBottom: 10 }}>{subtitle}</div> : null}
      <div role="region" aria-label={title} tabIndex={0} style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 6, WebkitOverflowScrolling: 'touch', maxWidth: '100%' }}>
        {lots.map(lot => (
          <div key={lot.id} role="link" tabIndex={0} aria-label={sold ? `${lot.title}, sold for ${money(lot.price != null ? lot.price : lot.current_bid)}${lot.sold_at ? ' on ' + soldDateLabel(lot.sold_at) : ''}` : lot.title} onClick={() => onOpen(lot)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(lot) } }} style={{ width: 140, flex: '0 0 140px', cursor: 'pointer' }}>
            <div style={{ height: 140, borderRadius: 10, overflow: 'hidden', background: '#f0ebe6' }}>
              <LotPicture keys={lot.image_keys} lot={lot} alt="" sizes={RAIL_SIZES} />
            </div>
            <div style={{ fontSize: 12, fontWeight: 600, marginTop: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lot.title}</div>
            {sold
              ? <div style={{ fontSize: 12, color: '#3f3f3f' }}><b>{money(lot.price != null ? lot.price : lot.current_bid)}</b> · sold {soldDateLabel(lot.sold_at)}{lot.condition ? <span style={{ display: 'block', color: '#5C4A3A' }}>{conditionLabel(lot.condition)}</span> : null}</div>
              : <div style={{ fontSize: 12, color: '#555' }}>{money(lot.current_bid)}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

export function SearchBox({ value, onChange, onSubmit, onPickLot, onPickFilters, recent, onClearRecent, inline }) {
  const [open, setOpen] = useState(false)
  const [suggestions, setSuggestions] = useState([])
  const wrap = useRef(null)
  useEffect(() => {
    const q = (value || '').trim()
    if (q.length < 2) { setSuggestions([]); return }
    const t = setTimeout(() => {
      apiFetch('/api/search/suggest?q=' + encodeURIComponent(q))
        .then(r => r.json())
        .then(d => setSuggestions(d.suggestions || []))
        .catch(() => setSuggestions([]))
    }, 200)
    return () => clearTimeout(t)
  }, [value])
  useEffect(() => {
    const onDoc = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [])
  const typed = (value || '').trim()
  const show = !!(open && (suggestions.length || (recent && recent.length && !typed)))
  return (
    <div ref={wrap} className={'site-search' + (inline ? ' is-inline' : '')} role="search" style={inline ? { background: '#1c1c1c', borderRadius: 12, padding: '0 16px', minHeight: 44, display: 'flex', alignItems: 'center', position: 'relative', flex: '1 1 auto', minWidth: 0, maxWidth: 640, margin: '0 auto' } : { marginTop: 12, background: '#1c1c1c', borderRadius: 12, padding: '0 16px', minHeight: 44, display: 'flex', alignItems: 'center', position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, width: '100%' }}>
        <span style={{ color: '#CDB8A2' }} aria-hidden="true">🔍</span>
        <input id="site-search" aria-label="Search listings" placeholder="Search listings..." value={value} onChange={e => onChange(e.target.value)} onFocus={() => setOpen(true)}
          onKeyDown={e => { if (e.key === 'Enter') { setOpen(false); onSubmit(value) } if (e.key === 'Escape') setOpen(false) }}
          style={{ flex: 1, background: 'transparent', border: 'none', color: '#fff', fontSize: 16, outline: 'none', minWidth: 0, minHeight: 44 }}
          autoComplete="off" />
      </div>
      {show && (
        <div style={{ position: 'absolute', left: 0, right: 0, top: '100%', marginTop: 6, background: '#fff', color: '#111', borderRadius: 12, boxShadow: '0 8px 24px rgba(0,0,0,0.18)', zIndex: 80, overflow: 'hidden' }}>
          {!typed && recent && recent.length > 0 && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px 4px', fontSize: 11, color: '#6b6b6b', fontWeight: 600, letterSpacing: 0.3 }}>RECENT SEARCHES
                {onClearRecent && <button type="button" onClick={onClearRecent} style={{ background: 'none', border: 'none', color: '#6b6b6b', fontSize: 11, cursor: 'pointer' }}>Clear</button>}
              </div>
              {recent.map((q) => (
                <button type="button" key={q} onClick={() => { onChange(q); setOpen(false); onSubmit(q) }} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '10px 14px', background: 'none', border: 'none', fontSize: 14, cursor: 'pointer' }}>🕒 {q}</button>
              ))}
            </div>
          )}
          {suggestions.map((sug, i) => (
            <button type="button" key={sug.type + sug.text + i} onClick={() => {
              setOpen(false)
              if (sug.type === 'title' && sug.lot_id && onPickLot) onPickLot(sug.lot_id)
              else if (sug.type === 'brand' && onPickFilters) onPickFilters({ brand: sug.text, q: '' })
              else if (sug.type === 'category' && onPickFilters) onPickFilters({ category: sug.text, q: '' })
              else { onChange(sug.text); onSubmit(sug.text) }
            }} style={{ display: 'block', width: '100%', textAlign: 'left', padding: '10px 14px', background: 'none', border: 'none', borderTop: '1px solid #f0f0f0', fontSize: 14, cursor: 'pointer' }}>
              <span style={{ color: '#6b6b6b', fontSize: 11, marginRight: 8, textTransform: 'uppercase' }}>{sug.type}</span>{sug.text}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export const miniBtn = { padding: '6px 10px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }
export const miniBtnDark = { ...miniBtn, background: '#111', color: '#fff', borderColor: '#111' }

export const REPORT_REASONS = [
  ['spam', 'Spam'],
  ['prohibited', 'Prohibited item'],
  ['counterfeit', 'Counterfeit or replica'],
  ['harassment', 'Harassment'],
  ['inappropriate', 'Inappropriate content'],
  ['scam', 'Scam or fraud'],
  ['other', 'Other'],
]
export function DemoBadge({ children }) {
  return <span style={{ display: 'inline-block', background: '#efe6d0', color: '#6a5416', fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 8, letterSpacing: '0.02em', verticalAlign: 'middle' }}>{children || 'Demo seller'}</span>
}
export function SellerBadges({ fast, top, style }) {
  if (!fast && !top) return null
  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', verticalAlign: 'middle', ...style }}>
      {!!fast && <span style={{ display: 'inline-block', background: '#e8f4ee', color: '#1b6b45', fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 8 }}>Fast shipper</span>}
      {!!top && <span style={{ display: 'inline-block', background: '#f3eefb', color: '#5b4a8a', fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 8 }}>Top rated</span>}
    </span>
  )
}
export function shippingInfo(lot) {
  const typed = String((lot && lot.shipping_type) || '').toLowerCase()
  const cents = Math.max(0, parseInt(lot && lot.shipping_cents, 10) || 0)
  const text = String((lot && lot.shipping) || '').trim()
  const lower = text.toLowerCase()
  const city = String((lot && lot.pickup_city) || '').trim()
  if (typed === 'pickup' || (!typed && /pick\s*up|collect in person/.test(lower))) return { type: 'pickup', cents: 0, label: text || (city ? 'Local pickup in ' + city : 'Local pickup'), city }
  if (typed === 'free' || (!typed && /free|included|prepaid/.test(lower))) return { type: 'free', cents: 0, label: text || 'Free shipping' }
  return { type: 'flat', cents, label: text || (cents ? ('Flat-rate shipping ' + money(cents)) : 'Shipping') }
}
export const PACKAGE_PRESETS = {
  small: { key: 'small', label: 'Small', length_in: 8, width_in: 6, height_in: 4, weight_oz: 16, hint: '8 × 6 × 4 in, 1 lb' },
  medium: { key: 'medium', label: 'Medium', length_in: 12, width_in: 10, height_in: 8, weight_oz: 48, hint: '12 × 10 × 8 in, 3 lb' },
  large: { key: 'large', label: 'Large', length_in: 18, width_in: 14, height_in: 12, weight_oz: 160, hint: '18 × 14 × 12 in, 10 lb' },
}

export function detectCarrier(raw) {
  const t = String(raw || '').replace(/[\s-]/g, '').toUpperCase()
  if (!t) return null
  if (/^1Z[0-9A-Z]{16}$/.test(t)) return 'UPS'
  if (/^[A-Z]{2}\d{9}US$/.test(t)) return 'USPS'
  if (/^(420\d{5})?(91|92|93|94|95)\d{16,20}$/.test(t)) return 'USPS'
  if (/^9[0-5]\d{18,20}$/.test(t)) return 'USPS'
  if (/^96\d{20}$/.test(t) || /^\d{15}$/.test(t) || /^\d{12}$/.test(t)) return 'FedEx'
  if (/^JD\d{16,18}$/.test(t) || /^\d{10}$/.test(t)) return 'DHL'
  if (/^\d{20,22}$/.test(t)) return 'USPS'
  return null
}
export function trackingUrl(carrier, number) {
  const t = encodeURIComponent(String(number || '').replace(/[\s-]/g, ''))
  if (!t) return null
  const c = String(carrier || '').toLowerCase()
  if (c === 'usps') return 'https://tools.usps.com/go/TrackConfirmAction?tLabels=' + t
  if (c === 'ups') return 'https://www.ups.com/track?tracknum=' + t
  if (c === 'fedex') return 'https://www.fedex.com/fedextrack/?trknbr=' + t
  if (c === 'dhl') return 'https://www.dhl.com/us-en/home/tracking.html?tracking-id=' + t
  return null
}
export function returnPolicyLabel(p) {
  const v = String(p || 'none')
  if (v === '14') return '14-day returns'
  if (v === '30') return '30-day returns'
  return 'No returns'
}
export function formatShipAddr(o) {
  if (!o || !(o.ship_line1 || o.line1)) return ''
  const name = o.ship_name || o.name
  const line1 = o.ship_line1 || o.line1
  const line2 = o.ship_line2 || o.line2
  const city = [o.ship_city || o.city, o.ship_state || o.state, o.ship_zip || o.zip].filter(Boolean).join(', ')
  const country = o.ship_country || o.country
  return [name, line1, line2, city, country].filter(Boolean).join('\n')
}
export const SORT_OPTIONS = [
  ['newest', 'Newest'],
  ['price_asc', 'Price: low to high'],
  ['price_desc', 'Price: high to low'],
  ['ending', 'Ending soonest'],
  ['views', 'Most viewed'],
]
export const CONDITION_OPTIONS = [
  ['', 'Any condition'],
  ...CONDITIONS.map((c) => [c.id, c.label]),
]

export { itemPath, shopPath, categoryPath, categoryFromSlug, matchesItemParam, isUnavailableLot, unavailableCopy, lotPhotoAlt, groupNotifications }

export function parsePath(pathname, search) {
  const path = (pathname || '/').replace(/\/+$/, '') || '/'
  const seo = parseSeoPath(path)
  if (seo && seo.name === 'item') return { name: 'item', id: seo.param, param: seo.param }
  if (seo && (seo.name === 'shop' || seo.name === 'seller')) {
    const tab = new URLSearchParams(search || '').get('tab')
    return { name: seo.name, id: seo.id, shopTab: (tab === 'reviews' || tab === 'about' || tab === 'sold') ? tab : 'listings' }
  }
  if (seo && seo.name === 'category') return { name: 'category', category: seo.category, id: seo.category }
  let m
  if (path === '/watchlist') return { name: 'watchlist' }
  if (path === '/cart' || path === '/bundle' || path === '/bundles') return { name: 'cart' }
  if (path === '/following') return { name: 'following' }
  if (path === '/account' || path.startsWith('/account/')) {
    const parts = path === '/account' ? ['overview'] : path.slice('/account/'.length).split('/').filter(Boolean)
    const section = ACCOUNT_SECTIONS.includes(parts[0]) ? parts[0] : 'overview'
    const convId = section === 'messages' && parts[1] ? decodeURIComponent(parts.slice(1).join('/')) : null
    const ticketId = section === 'support' && parts[1] ? parts[1] : null
    const orderId = section === 'orders' && parts[1] ? decodeURIComponent(parts[1]) : null
    return { name: 'account', section, convId, ticketId, orderId }
  }
  if (path === '/search') return { name: 'search' }
  if (path === '/reset-password') return { name: 'reset-password', token: new URLSearchParams(search || '').get('token') || '' }
  if (path === '/verify-email') return { name: 'verify-email', token: new URLSearchParams(search || '').get('token') || '' }
  if (path === '/unsubscribe') { const q = new URLSearchParams(search || ''); return { name: 'unsubscribe', u: q.get('u') || '', t: q.get('t') || 'all', s: q.get('s') || '' } }
  if (path === '/payouts/return' || path === '/payouts/refresh') return { name: 'payouts', kind: path.split('/')[2] }
  if (path === '/terms' || path === '/privacy' || path === '/copyright' || path === '/seller-info') return { name: path.slice(1) }
  const help = parseHelpPath(path)
  if (help) return help
  return path === '/' || path === '/index.html' ? { name: 'home' } : { name: 'notfound' }
}

export function filtersFromSearch(search) {
  const qs = new URLSearchParams(search || '')
  const f = { ...DEFAULT_FILTERS }
  const multi = new Set(['condition', 'size', 'brand', 'color', 'material'])
  for (const k of Object.keys(DEFAULT_FILTERS)) {
    if (multi.has(k)) {
      const bits = []
      for (const v of qs.getAll(k)) bits.push(...splitFilter(v))
      if (bits.length) f[k] = joinFilter(bits)
    } else {
      const v = qs.get(k)
      if (v != null && v !== '') f[k] = v
    }
  }
  if (f.category === 'All') f.category = ''
  return f
}

export function searchFromFilters(f) {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(f || {})) {
    if (v == null || String(v).trim() === '') continue
    if (k === 'sort' && v === 'newest') continue
    if (k === 'category' && (v === 'All' || v === '')) continue
    qs.set(k, String(v))
  }
  const s = qs.toString()
  return s ? '?' + s : ''
}

export function filtersActive(f) {
  return !!(f && (f.q || f.category || f.min_price || f.max_price || f.condition || f.size || f.brand || f.color || f.material || f.type || (f.sort && f.sort !== 'newest')))
}

export function browsePath(f) {
  const slug = (f && f.category) || ''
  const cat = categoryFromSlug(slug)
  if (cat) {
    const rest = searchFromFilters({ ...f, category: '' })
    return categoryPath(cat.slug) + rest
  }
  const q = searchFromFilters(f)
  return q ? '/search' + q : '/'
}

export function ShareButton({ title, text, url, label = 'Share', style }) {
  const [copied, setCopied] = useState(false)
  const onShare = async (e) => {
    if (e && e.stopPropagation) e.stopPropagation()
    const shareUrl = url || (typeof location !== 'undefined' ? location.href : '')
    const payload = { title: title || 'Lot-ly', text: text || title || '', url: shareUrl }
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share(payload)
        return
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(shareUrl)
      } else if (typeof document !== 'undefined') {
        const ta = document.createElement('textarea')
        ta.value = shareUrl
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.left = '-9999px'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        ta.remove()
      }
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {}
  }
  return (
    <button type="button" onClick={onShare} style={{ padding: '10px 16px', minHeight: 44, background: '#fff', color: '#111', border: '1px solid #ddd', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', ...style }}>{copied ? 'Link copied' : label}</button>
  )
}



export function toggleFilterValue(current, id) {
  const cur = splitFilter(current)
  const hit = cur.some((x) => x.toLowerCase() === String(id).toLowerCase())
  return joinFilter(hit ? cur.filter((x) => x.toLowerCase() !== String(id).toLowerCase()) : [...cur, id])
}

function FilterChipGroup({ label, options, value, onToggle, hideLabel }) {
  const selected = new Set(splitFilter(value).map((s) => s.toLowerCase()))
  return (
    <div style={{ marginBottom: hideLabel ? 4 : 14 }}>
      {hideLabel ? null : <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>{label}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {options.map(([id, lab]) => {
          const on = selected.has(String(id).toLowerCase())
          return (
            <button key={id} type="button" className={'filter-chip' + (on ? ' is-active' : '')} onClick={() => onToggle(id)} style={{ padding: '8px 12px', minHeight: 36, borderRadius: 16, border: '1px solid ' + (on ? '#111' : '#ddd'), background: on ? '#111' : '#fff', color: on ? '#fff' : '#111', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{lab}</button>
          )
        })}
      </div>
    </div>
  )
}

const COMMON_SIZES = {
  clothing: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'One size'],
  shoes: ['US 7', 'US 7.5', 'US 8', 'US 8.5', 'US 9', 'US 9.5', 'US 10', 'US 10.5', 'US 11'],
  kids: ['0-3m', '3-6m', '6-12m', '2Y', '4Y', '6Y', '8Y', '10Y'],
}

function FilterSizeGroup({ category, value, onToggle, hideLabel }) {
  const fromCat = sizeSetForCategory(category)
  const initial = fromCat || 'clothing'
  const [group, setGroup] = useState(initial)
  const [showAll, setShowAll] = useState(false)
  useEffect(() => {
    const next = sizeSetForCategory(category) || 'clothing'
    setGroup(next)
    const common = COMMON_SIZES[next] || COMMON_SIZES.clothing
    const selected = splitFilter(value)
    setShowAll(selected.some((v) => !common.some((c) => c.toLowerCase() === v.toLowerCase())))
  }, [category])
  const set = SIZE_SETS[group] || SIZE_SETS.clothing
  const common = COMMON_SIZES[group] || COMMON_SIZES.clothing
  // Clothing sizes are a poor default on a lamp or general search. Only show them when the category uses sizes, or a size is already applied.
  if (!fromCat && !splitFilter(value).length) return null
  const selected = splitFilter(value)
  const visible = showAll ? set.sizes : set.sizes.filter((id) => common.some((c) => c.toLowerCase() === id.toLowerCase()) || selected.some((v) => v.toLowerCase() === id.toLowerCase()))
  const hasMore = set.sizes.length > visible.length || (showAll && set.sizes.length > common.length)
  return (
    <div style={{ marginBottom: hideLabel ? 4 : 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8, flexWrap: 'wrap' }}>
        {hideLabel ? <div /> : <div style={{ fontSize: 13, fontWeight: 600 }}>Size</div>}
        <div style={{ display: 'flex', gap: 4, marginLeft: 'auto' }}>
          {Object.values(SIZE_SETS).map((s) => (
            <button key={s.id} type="button" onClick={() => { setGroup(s.id); setShowAll(false) }} style={{ padding: '8px 10px', minHeight: 36, borderRadius: 12, border: '1px solid ' + (group === s.id ? '#111' : '#ddd'), background: group === s.id ? '#111' : '#fff', color: group === s.id ? '#fff' : '#111', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{s.label}</button>
          ))}
        </div>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {visible.map((id) => {
          const on = selected.some((x) => x.toLowerCase() === id.toLowerCase())
          return (
            <button key={id} type="button" className={'filter-chip' + (on ? ' is-active' : '')} onClick={() => onToggle(id)} style={{ padding: '8px 12px', minHeight: 36, borderRadius: 16, border: '1px solid ' + (on ? '#111' : '#ddd'), background: on ? '#111' : '#fff', color: on ? '#fff' : '#111', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{id}</button>
          )
        })}
      </div>
      {hasMore ? (
        <button type="button" className="filter-show-all-sizes" onClick={() => setShowAll((v) => !v)} style={{ marginTop: 8, padding: '10px 4px', minHeight: 44, background: 'none', border: 'none', fontSize: 13, fontWeight: 600, color: '#5C4A3A', cursor: 'pointer', textDecoration: 'underline' }}>{showAll ? 'Show fewer sizes' : 'Show all sizes'}</button>
      ) : null}
    </div>
  )
}

function BrandFilterField({ value, onChange, field, hideLabel }) {
  const [q, setQ] = useState('')
  const selected = splitFilter(value)
  const lower = q.trim().toLowerCase()
  const suggestions = CATALOG_BRANDS.filter((b) => !selected.some((s) => s.toLowerCase() === b.toLowerCase()) && (!lower || b.toLowerCase().includes(lower))).slice(0, 8)
  const add = (name) => {
    const n = String(name || q).trim()
    if (!n) return
    onChange(joinFilter([...selected, n]))
    setQ('')
  }
  return (
    <div style={{ marginBottom: hideLabel ? 4 : 14 }}>
      {hideLabel ? null : <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Brand</div>}
      {selected.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {selected.map((b) => (
            <button key={b} type="button" onClick={() => onChange(joinFilter(selected.filter((x) => x !== b)))} style={{ padding: '4px 10px', borderRadius: 16, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer' }}>{b} ×</button>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 6 }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(q) } }} placeholder="Search or type a brand" list="lotly-brand-list" style={{ ...field, marginBottom: 0 }} />
        <button type="button" onClick={() => add(q)} style={{ padding: '0 12px', borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Add</button>
      </div>
      <datalist id="lotly-brand-list">{CATALOG_BRANDS.map((b) => <option key={b} value={b} />)}</datalist>
      {q && suggestions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {suggestions.map((b) => (
            <button key={b} type="button" onClick={() => add(b)} className="filter-chip" style={{ padding: '6px 10px', borderRadius: 16, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer' }}>{b}</button>
          ))}
        </div>
      )}
    </div>
  )
}

function FilterSection({ id, title, count, open, onToggle, children }) {
  return (
    <div className="filter-section">
      <button type="button" className="filter-section-head" aria-expanded={open} aria-controls={'filter-sec-' + id} onClick={onToggle}>
        <span className="filter-section-title">{title}{count ? <span className="filter-section-count">{count}</span> : null}</span>
        <span className="filter-section-chevron" aria-hidden="true">{open ? '−' : '+'}</span>
      </button>
      {open ? <div id={'filter-sec-' + id} className="filter-section-body">{children}</div> : null}
    </div>
  )
}

export function FilterBar({ filters, total, onChange, onClear, onSaveSearch, saveSlot }) {
  const { phone } = useMedia()
  const [saveOpen, setSaveOpen] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [saveBusy, setSaveBusy] = useState(false)
  const [saveMsg, setSaveMsg] = useState('')
  const [open, setOpen] = useState(false)
  useLockBody(open)
  const sheetRef = useRef(null)
  useFocusTrap(open, sheetRef, { onEscape: () => setOpen(false) })
  const [draft, setDraft] = useState(filters)
  const [openSections, setOpenSections] = useState({ size: true, brand: false, condition: false, price: false, color: false })
  useEffect(() => {
    if (!open) return
    const next = { ...filters, min: filters.min_price ? String(Number(filters.min_price) / 100) : '', max: filters.max_price ? String(Number(filters.max_price) / 100) : '' }
    setDraft(next)
    const sizeOn = !!(sizeSetForCategory(filters.category) || splitFilter(filters.size).length)
    setOpenSections({
      size: sizeOn,
      brand: !!splitFilter(filters.brand).length,
      condition: !!splitFilter(filters.condition).length,
      price: !!(filters.min_price || filters.max_price),
      color: !!splitFilter(filters.color).length,
    })
  }, [open, filters])
  const chips = []
  if (filters.type === 'fixed') chips.push({ key: 'type', label: 'Buy now' })
  if (filters.type === 'auction') chips.push({ key: 'type', label: 'Auction' })
  if (filters.type === 'sold') chips.push({ key: 'type', label: 'Sold' })
  for (const id of splitFilter(filters.condition)) chips.push({ key: 'condition:' + id, label: conditionLabel(id) || id.replace(/[_-]/g, ' ') })
  if (filters.min_price || filters.max_price) {
    const a = filters.min_price ? '$' + Math.round(Number(filters.min_price) / 100) : ''
    const b = filters.max_price ? '$' + Math.round(Number(filters.max_price) / 100) : ''
    chips.push({ key: 'price', label: a && b ? a + '–' + b : a ? 'From ' + a : 'Up to ' + b })
  }
  for (const id of splitFilter(filters.size)) chips.push({ key: 'size:' + id, label: 'Size ' + id })
  for (const id of splitFilter(filters.brand)) chips.push({ key: 'brand:' + id, label: id })
  for (const id of splitFilter(filters.color)) chips.push({ key: 'color:' + id, label: id })
  for (const id of splitFilter(filters.material)) chips.push({ key: 'material:' + id, label: id })
  if (filters.sort && filters.sort !== 'newest') chips.push({ key: 'sort', label: (SORT_OPTIONS.find(s => s[0] === filters.sort) || [0, filters.sort])[1] })
  const set = (k, v) => onChange({ ...filters, [k]: v })
  const clearKey = (k) => {
    if (k === 'price') onChange({ ...filters, min_price: '', max_price: '' })
    else if (k === 'sort') onChange({ ...filters, sort: 'newest' })
    else if (k.includes(':')) {
      const i = k.indexOf(':')
      const field = k.slice(0, i)
      const value = k.slice(i + 1)
      onChange({ ...filters, [field]: joinFilter(splitFilter(filters[field]).filter((x) => x !== value)) })
    } else onChange({ ...filters, [k]: '' })
  }
  const pill = (active, onClick, children) => (
    <button type="button" className={'filter-pill' + (active ? ' is-active' : '')} aria-pressed={!!active} onClick={onClick} style={{ padding: '8px 12px', borderRadius: 20, border: '1px solid ' + (active ? '#111' : '#ddd'), background: active ? '#111' : '#fff', color: active ? '#fff' : '#111', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>{children}</button>
  )
  const applyDraft = () => {
    const min = draft.min && parseFloat(draft.min) >= 0 ? String(Math.round(parseFloat(draft.min) * 100)) : ''
    const max = draft.max && parseFloat(draft.max) >= 0 ? String(Math.round(parseFloat(draft.max) * 100)) : ''
    onChange({ ...filters, condition: draft.condition || '', size: (draft.size || '').trim(), brand: (draft.brand || '').trim(), color: draft.color || '', material: draft.material || '', type: draft.type || '', min_price: min, max_price: max })
    setOpen(false)
  }
  const field = { width: '100%', padding: '12px 14px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16, boxSizing: 'border-box' }
  const showSize = !!(sizeSetForCategory(filters.category) || splitFilter(draft.size || filters.size).length)
  const counts = {
    size: splitFilter(draft.size).length,
    brand: splitFilter(draft.brand).length,
    condition: splitFilter(draft.condition).length,
    price: (draft.min || draft.max) ? 1 : 0,
    color: splitFilter(draft.color).length,
  }
  const toggleSec = (id) => setOpenSections((s) => ({ ...s, [id]: !s[id] }))
  const resultLabel = typeof total === 'number'
    ? ('Show ' + total.toLocaleString() + (total === 1 ? ' result' : ' results'))
    : 'Show results'
  return (
    <div className="filter-bar" style={{ marginBottom: saveSlot ? 0 : 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', overflowX: 'auto', paddingBottom: 4, paddingRight: 4, maxWidth: '100%', WebkitOverflowScrolling: 'touch' }}>
        {pill(open || chips.some(c => c.key !== 'sort' && c.key !== 'type'), () => setOpen(true), 'Filters')}
        {pill(filters.type === 'fixed', () => set('type', filters.type === 'fixed' ? '' : 'fixed'), 'Buy now')}
        {pill(filters.type === 'auction', () => set('type', filters.type === 'auction' ? '' : 'auction'), 'Auction')}
        {pill(filters.type === 'sold', () => set('type', filters.type === 'sold' ? '' : 'sold'), 'Sold')}
        <div style={{ marginLeft: 'auto', flexShrink: 0, display: 'flex', alignItems: 'center', gap: 8 }}>
          {saveSlot}
          <select className="filter-sort" aria-label="Sort" value={filters.sort || 'newest'} onChange={e => set('sort', e.target.value)} style={{ padding: '8px 10px', borderRadius: 20, border: '1px solid #ddd', background: '#fff', fontSize: 13, fontWeight: 600 }}>
            {SORT_OPTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </div>
      </div>
      {chips.length > 0 && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8, alignItems: 'center' }}>
          {chips.map(c => (
            <button key={c.key} type="button" onClick={() => clearKey(c.key)} style={{ padding: '4px 10px', borderRadius: 16, border: '1px solid #ddd', background: '#fff', fontSize: 12, cursor: 'pointer', textTransform: 'capitalize' }}>{c.label} ×</button>
          ))}
          <button type="button" onClick={onClear} style={{ padding: '4px 8px', border: 'none', background: 'none', fontSize: 12, color: '#666', cursor: 'pointer', fontWeight: 600 }}>Clear all</button>
        </div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
        {typeof total === 'number' && <div style={{ fontSize: 12, color: '#6b6b6b' }}>{total.toLocaleString()} {total === 1 ? 'item' : 'items'}</div>}
        {onSaveSearch && !saveSlot && !saveOpen && <button type="button" onClick={() => { setSaveName(defaultSearchName(filters)); setSaveOpen(true); setSaveMsg('') }} style={{ marginLeft: 'auto', padding: '6px 12px', borderRadius: 16, border: '1px solid #ddd', background: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Save search</button>}
        {onSaveSearch && !saveSlot && saveOpen && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginLeft: 'auto', flexWrap: 'wrap' }}>
            <input value={saveName} onChange={e => setSaveName(e.target.value)} placeholder="Name this search" style={{ padding: '6px 10px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 13, minWidth: 140 }} />
            <button type="button" disabled={saveBusy} onClick={async () => { setSaveBusy(true); const ok = await onSaveSearch(saveName || defaultSearchName(filters), filters); setSaveBusy(false); if (ok !== false) { setSaveOpen(false); setSaveMsg('Saved'); setTimeout(() => setSaveMsg(''), 1500) } }} style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: '#111', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{saveBusy ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={() => setSaveOpen(false)} style={{ background: 'none', border: 'none', fontSize: 12, color: '#666', cursor: 'pointer' }}>Cancel</button>
          </div>
        )}
        {saveMsg && <span style={{ fontSize: 12, color: '#1b6b45', fontWeight: 600 }}>{saveMsg}</span>}
      </div>
      {open && (
        <div role="presentation" className="filter-sheet-scrim" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: phone ? 'calc(56px + env(safe-area-inset-bottom, 0px))' : 0, background: 'rgba(0,0,0,0.6)', zIndex: 260, display: 'flex', alignItems: phone ? 'flex-end' : 'center', justifyContent: 'center', padding: phone ? 0 : 24 }} onClick={() => setOpen(false)}>
          <div ref={sheetRef} className="filter-sheet" role="dialog" aria-modal="true" aria-label="Filters" onClick={e => e.stopPropagation()} style={{ background: '#fff', width: '100%', maxWidth: phone ? 560 : 480, borderRadius: phone ? '20px 20px 0 0' : 16, padding: 0, maxHeight: phone ? 'min(80vh, calc(100dvh - 56px - env(safe-area-inset-bottom, 0px)))' : 'min(80vh, 720px)', display: 'flex', flexDirection: 'column', overflow: 'hidden', boxShadow: '0 16px 48px rgba(0,0,0,0.2)' }}>
            {phone && <div aria-hidden="true" style={{ width: 40, height: 4, borderRadius: 2, background: '#ccc', margin: '8px auto 0', flexShrink: 0 }} />}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: phone ? '8px 20px 12px' : '16px 20px 12px', flexShrink: 0 }}>
              <div style={{ fontSize: 18, fontWeight: 700 }}>Filters</div>
              <button type="button" aria-label="Close filters" onClick={() => setOpen(false)} style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', minWidth: 44, minHeight: 44 }}>×</button>
            </div>
            <div className="filter-sheet-body" style={{ overflow: 'auto', flex: '1 1 auto', padding: '0 20px 8px', minHeight: 0 }}>
              {showSize ? (
                <FilterSection id="size" title="Size" count={counts.size} open={!!openSections.size} onToggle={() => toggleSec('size')}>
                  <FilterSizeGroup category={filters.category} value={draft.size} hideLabel onToggle={(id) => setDraft((d) => ({ ...d, size: toggleFilterValue(d.size, id) }))} />
                </FilterSection>
              ) : null}
              <FilterSection id="brand" title="Brand" count={counts.brand} open={!!openSections.brand} onToggle={() => toggleSec('brand')}>
                <BrandFilterField value={draft.brand} hideLabel onChange={(v) => setDraft({ ...draft, brand: v })} field={field} />
              </FilterSection>
              <FilterSection id="condition" title="Condition" count={counts.condition} open={!!openSections.condition} onToggle={() => toggleSec('condition')}>
                <FilterChipGroup label="Condition" hideLabel options={CONDITIONS.map((c) => [c.id, c.label])} value={draft.condition} onToggle={(id) => setDraft((d) => ({ ...d, condition: toggleFilterValue(d.condition, id) }))} />
              </FilterSection>
              <FilterSection id="price" title="Price" count={counts.price} open={!!openSections.price} onToggle={() => toggleSec('price')}>
                <div style={{ display: 'flex', gap: 10, marginBottom: 8 }}>
                  <input type="number" min="0" step="1" placeholder="Min $" value={draft.min || ''} onChange={e => setDraft({ ...draft, min: e.target.value })} style={field} />
                  <input type="number" min="0" step="1" placeholder="Max $" value={draft.max || ''} onChange={e => setDraft({ ...draft, max: e.target.value })} style={field} />
                </div>
              </FilterSection>
              <FilterSection id="color" title="Color" count={counts.color} open={!!openSections.color} onToggle={() => toggleSec('color')}>
                <FilterChipGroup label="Color" hideLabel options={COLORS.map((c) => [c, c])} value={draft.color} onToggle={(id) => setDraft((d) => ({ ...d, color: toggleFilterValue(d.color, id) }))} />
              </FilterSection>
              <FilterChipGroup label="Material" options={MATERIALS.map((c) => [c, c])} value={draft.material} onToggle={(id) => setDraft((d) => ({ ...d, material: toggleFilterValue(d.material, id) }))} />
              <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Type</div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                {[['','Any'],['fixed','Buy now'],['auction','Auction'],['sold','Sold']].map(([v, l]) => (
                  <button key={v || 'any'} type="button" onClick={() => setDraft({ ...draft, type: v })} style={{ flex: 1, padding: '10px 8px', minHeight: 44, borderRadius: 10, border: '1px solid ' + ((draft.type || '') === v ? '#111' : '#ddd'), background: (draft.type || '') === v ? '#111' : '#fff', color: (draft.type || '') === v ? '#fff' : '#111', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{l}</button>
                ))}
              </div>
            </div>
            <div className="filter-sheet-foot" style={{ display: 'flex', gap: 8, padding: phone ? '12px 20px calc(12px + env(safe-area-inset-bottom, 0px))' : '12px 20px 16px', borderTop: '1px solid #eee', flexShrink: 0, background: '#fff' }}>
              <button type="button" onClick={() => { setDraft({ ...filters, min: '', max: '', condition: '', size: '', brand: '', color: '', material: '', type: '' }); onClear(); setOpen(false) }} style={{ flex: 1, padding: 14, minHeight: 44, borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Reset</button>
              <button type="button" onClick={applyDraft} style={{ flex: 2, padding: 14, minHeight: 44, borderRadius: 12, border: 'none', background: '#111', color: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>{resultLabel}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function ListingSuccess({ lot, onView, onListAnother, onMyListings }) {
  const boxRef = useRef(null)
  const [shareMsg, setShareMsg] = useState('')
  useLockBody(true)
  useFocusTrap(true, boxRef, { onEscape: onView })
  const share = async () => {
    const path = itemPath(lot)
    const url = SITE_ORIGIN + path
    const data = { title: lot.title || 'My listing on Lot-ly', text: (lot.title || 'My listing') + ' is for sale on Lot-ly.', url }
    if (typeof navigator.share === 'function') {
      try { await navigator.share(data); return } catch (e) { if (e && e.name === 'AbortError') return }
    }
    try {
      await navigator.clipboard.writeText(url)
      setShareMsg('Link copied')
      setTimeout(() => setShareMsg(''), 2500)
    } catch {
      setShareMsg(url)
    }
  }
  const priceCents = lot.current_bid != null ? lot.current_bid : lot.starting_bid
  const thumb = lotThumb(lot.image_keys || lot.image_key)
  return (
    <div className="listing-success-scrim">
      <div ref={boxRef} className="listing-success" role="dialog" aria-modal="true" aria-labelledby="listing-success-title">
        <h2 id="listing-success-title">Your item is live</h2>
        <p className="listing-success-lead">Shoppers can find it now.</p>
        <div className="listing-success-card">
          {thumb ? <img src={thumb} alt="" width="88" height="88" /> : <div className="listing-success-ph" aria-hidden="true" />}
          <div className="listing-success-meta">
            <div className="listing-success-name">{lot.title}</div>
            <div className="listing-success-price">{money(priceCents)}</div>
          </div>
        </div>
        {shareMsg ? <div className="listing-success-share-msg" role="status">{shareMsg}</div> : null}
        <div className="listing-success-actions">
          <button type="button" className="listing-success-primary" onClick={onView}>View listing</button>
          <button type="button" className="listing-success-secondary" onClick={share}>Share</button>
          <button type="button" className="listing-success-secondary" onClick={onListAnother}>List another item</button>
          <button type="button" className="listing-success-tertiary" onClick={onMyListings}>Go to my listings</button>
        </div>
      </div>
    </div>
  )
}


export function estimateBundleTotals(items, tiers, shippingCents, combined) {
  const list = items || []
  const subtotal = list.reduce((n, l) => n + (Number(l.current_bid != null ? l.current_bid : l.price) || 0), 0)
  const pct = tierPct(tiers, list.length)
  const discount = Math.round(subtotal * pct / 100)
  const amount = subtotal - discount
  const ships = list.map((l) => ({
    type: l.shipping_type || (l.shipping && l.shipping.type) || ((l.shipping_cents || (l.shipping && l.shipping.cents)) ? 'flat' : 'free'),
    cents: l.shipping_cents != null ? l.shipping_cents : ((l.shipping && l.shipping.cents) || 0),
  }))
  // Feature 46: the same rules the API applies (shared/combined-shipping.js), so the tray and the checkout agree.
  const cs = combineShipping(ships, combinedRulesOf(combined), { flatCents: shippingCents != null && shippingCents !== '' ? Number(shippingCents) : null, itemPrice: amount })
  const ship = cs.cents, shipType = cs.type, shipLabel = cs.label
  const fee = Math.round(amount * 0.05) + 70
  return { subtotal, discount, discount_percent: pct, item_price: amount, fee, shipping: ship, shipping_type: shipType, shipping_label: shipLabel, total: amount + fee + ship, item_count: list.length }
}

export function BundleTray({ bundle, quote, quoteError, onRemove, onClear, onCheckout, onRequest, onShopSeller }) {
  const [offerOpen, setOfferOpen] = useState(false)
  const [offerAmt, setOfferAmt] = useState('')
  const [busy, setBusy] = useState(false)
  if (!bundle) return null
  const items = bundle.items || []
  const live = quote && !quote.error ? quote : estimateBundleTotals(items, bundle.tiers, bundle.shippingCents, bundle.combined)
  const ready = items.length >= 2
  const nextTier = (bundle.tiers || []).find((t) => t.min > items.length)
  const request = async () => {
    if (!ready || !offerAmt || !onRequest || busy) return
    setBusy(true)
    try {
      const ok = await onRequest(offerAmt)
      if (ok) { setOfferOpen(false); setOfferAmt('') }
    } finally { setBusy(false) }
  }
  return (
    <div className="bundle-tray" role="dialog" aria-label="Bundle">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
        <div style={{ fontSize: 14, fontWeight: 700, minWidth: 0 }}>Bundle with {bundle.sellerName || 'this seller'}</div>
        <button type="button" onClick={onClear} aria-label="Close bundle" style={{ background: 'none', border: 'none', fontSize: 20, color: '#999', cursor: 'pointer', lineHeight: 1 }}>×</button>
      </div>
      {items.length === 0 ? (
        <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 4 }}>Tap buy-now items to add them. Auctions can't be bundled.</div>
      ) : (
        <div style={{ marginTop: 8, maxHeight: 132, overflow: 'auto' }}>
          {items.map((it) => (
            <div key={it.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 0' }}>
              <img src={lotThumb(it.image_keys)} alt={lotPhotoAlt(it, 0)} style={{ width: 36, height: 36, borderRadius: 6, objectFit: 'cover', background: '#f0ebe6', flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</div>
              <div style={{ fontSize: 13, flexShrink: 0 }}>{money(it.current_bid != null ? it.current_bid : it.price)}</div>
              <button type="button" onClick={() => onRemove && onRemove(it.id)} aria-label={'Remove ' + (it.title || 'item')} style={{ background: 'none', border: 'none', color: '#6b6b6b', cursor: 'pointer', fontSize: 16, padding: '0 4px' }}>×</button>
            </div>
          ))}
        </div>
      )}
      {ready ? (
        <div style={{ marginTop: 8, fontSize: 13, lineHeight: 1.5 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Subtotal ({items.length} items)</span><span>{money(live.subtotal)}</span></div>
          {live.discount > 0
            ? <div style={{ display: 'flex', justifyContent: 'space-between', color: '#1b6b45' }}><span>Bundle discount ({live.discount_percent}%)</span><span>−{money(live.discount)}</span></div>
            : <div style={{ color: '#6b6b6b', fontSize: 12 }}>{(bundle.tiers || []).length ? 'Add more items to unlock a discount.' : 'This seller has no bundle discount tiers.'}</div>}
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Buyer Protection fee</span><span>{money(live.fee)}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{live.shipping_type === 'pickup' ? 'Shipping (pickup)' : 'Combined shipping'}</span><span>{live.shipping ? money(live.shipping) : 'Free'}</span></div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid #ead9a8', marginTop: 4, paddingTop: 4 }}><span>Total</span><span>{money(live.total)}</span></div>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 6 }}>
          {items.length < 2 ? 'Pick at least 2 buy-now items. ' : ''}
          {nextTier ? `Add ${nextTier.min - items.length} more for ${nextTier.pct}% off. ` : ''}
          One shipping charge and one Buyer Protection fee for the bundle.
        </div>
      )}
      {quoteError ? <div style={{ fontSize: 12, color: '#c00', marginTop: 6 }}>{quoteError}</div> : null}
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
        {onShopSeller ? <button type="button" onClick={onShopSeller} style={{ padding: '10px 12px', minHeight: 44, borderRadius: 10, border: '1px solid #ddd', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Shop more</button> : null}
        <button type="button" disabled={!ready} onClick={() => onCheckout && onCheckout()} style={{ flex: 1, padding: '10px 12px', minHeight: 44, borderRadius: 10, border: 'none', background: '#111', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', opacity: ready ? 1 : 0.45 }}>Checkout bundle</button>
        <button type="button" disabled={!ready} onClick={() => setOfferOpen((v) => !v)} style={{ flex: 1, padding: '10px 12px', minHeight: 44, borderRadius: 10, border: '1px solid #111', background: '#fff', color: '#111', fontSize: 14, fontWeight: 600, cursor: 'pointer', opacity: ready ? 1 : 0.45 }}>Request bundle</button>
      </div>
      {offerOpen && ready ? (
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <input type="number" step="0.01" min="0" placeholder={'Offer below ' + money(live.item_price)} value={offerAmt} onChange={(e) => setOfferAmt(e.target.value)} style={{ flex: 1, minHeight: 44, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15 }} />
          <button type="button" disabled={busy || !offerAmt} onClick={request} style={{ padding: '10px 14px', minHeight: 44, borderRadius: 10, border: 'none', background: '#111', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>{busy ? 'Sending…' : 'Send offer'}</button>
        </div>
      ) : null}
    </div>
  )
}

export function SellerPage({ sellerId, onOpenLot, watched, onWatch, user, myLots, onRelist, onNeedAuth, onReport, onBlock, bundleSeed, onBundleSeedUsed, onBundleCheckout, bundle, onToggleBundleItem, onStartBundle, onRequestBundle, onResolved, onMessage, shopTab, onShopTab, cart, onViewCart }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [tab, setTab] = useState(() => (shopTab === 'reviews' || shopTab === 'about' || shopTab === 'sold' ? shopTab : 'listings'))
  const [shopFilters, setShopFilters] = useState({ ...DEFAULT_FILTERS })
  const [bundleMode, setBundleMode] = useState(false)
  const [picked, setPicked] = useState([])
  const [cursor, setCursor] = useState(null)
  const [hasMore, setHasMore] = useState(false)
  const [soldLots, setSoldLots] = useState([])
  const [soldCursor, setSoldCursor] = useState(null)
  const [soldHasMore, setSoldHasMore] = useState(false)
  const [soldLoading, setSoldLoading] = useState(false)
  const [soldTotal, setSoldTotal] = useState(null)
  const { cols: colCount, width, gutter, narrow } = useLayoutMedia()
  const usingAppBundle = typeof onToggleBundleItem === 'function'
  useEffect(() => { setBundleMode(false); setPicked([]) }, [sellerId])
  useEffect(() => { setSoldLots([]); setSoldCursor(null); setSoldHasMore(false); setSoldTotal(null) }, [sellerId])

  useEffect(() => {
    if (bundleSeed && (bundleSeed.sellerId === sellerId || (data && data.seller && bundleSeed.sellerId === data.seller.id))) {
      setBundleMode(true)
      setPicked(bundleSeed.lotId ? [bundleSeed.lotId] : [])
      onBundleSeedUsed && onBundleSeedUsed()
    }
  }, [bundleSeed, sellerId])
  useEffect(() => {
    if (shopTab === 'reviews' || shopTab === 'about' || shopTab === 'listings' || shopTab === 'sold') setTab(shopTab)
  }, [shopTab])
  const applyTab = (next) => {
    setTab(next)
    if (onShopTab) onShopTab(next)
  }
  const load = (filters, append) => {
    const f = filters || shopFilters
    const qs = new URLSearchParams({ limit: String(LIMIT) })
    Object.entries(f || {}).forEach(([k, v]) => {
      if (v == null || v === '') return
      qs.set(k, Array.isArray(v) ? v.join(',') : String(v))
    })
    if (append && cursor) qs.set('cursor', cursor)
    return apiFetch('/api/sellers/' + encodeURIComponent(sellerId) + '?' + qs.toString(), { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) setErr(d.error)
        else {
          setData((prev) => {
            if (!append || !prev) return d
            return { ...d, lots: [...(prev.lots || []), ...(d.lots || [])] }
          })
          setCursor(d.next_cursor || null)
          setHasMore(!!d.has_more)
          setErr('')
          if (onResolved && d.seller) onResolved(d.seller)
        }
      })
      .catch(() => setErr('Could not load this shop'))
  }
  useEffect(() => { setData(null); setErr(''); setCursor(null); setHasMore(false); load(shopFilters, false) }, [sellerId])
  const loadSold = (append) => {
    setSoldLoading(true)
    const qs = new URLSearchParams({ limit: '24' })
    if (append && soldCursor) qs.set('cursor', soldCursor)
    return apiFetch('/api/sellers/' + encodeURIComponent(sellerId) + '/sold?' + qs.toString(), { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => {
        if (d.error) { if (!append) setSoldTotal(0); return }
        setSoldLots((prev) => (append ? [...prev, ...(d.lots || [])] : (d.lots || [])))
        setSoldCursor(d.next_cursor || null)
        setSoldHasMore(!!d.has_more)
        setSoldTotal(d.total != null ? d.total : 0)
      })
      .catch(() => { if (!append) setSoldTotal((n) => (n == null ? 0 : n)) })
      .finally(() => setSoldLoading(false))
  }
  useEffect(() => {
    if (tab === 'sold' && sellerId && soldTotal == null && !soldLoading) loadSold(false)
  }, [tab, sellerId, soldTotal, soldLoading])
  const onFilters = (next) => { setShopFilters(next); setCursor(null); load(next, false) }
  const seller = data && data.seller
  const follow = async () => {
    if (!user) { onNeedAuth && onNeedAuth(); return }
    setBusy(true)
    try {
      if (seller.following) await apiFetch('/api/follows/' + encodeURIComponent(seller.id), { method: 'DELETE', headers: authHeaders() })
      else await apiFetch('/api/follows', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ seller_id: seller.id }) })
      await load()
    } catch { /* ignore */ }
    setBusy(false)
  }
  const block = async () => {
    if (!user) { onNeedAuth && onNeedAuth(); return }
    if (seller.blocked) {
      setBusy(true)
      try { await apiFetch('/api/blocks/' + encodeURIComponent(seller.id), { method: 'DELETE', headers: authHeaders() }); await load() } catch { /* ignore */ }
      setBusy(false)
      return
    }
    if (!window.confirm('Block this member? You will stop seeing each other\u2019s listings and messages, and they won\u2019t be able to buy, bid, make offers or message you.')) return
    setBusy(true)
    try {
      await apiFetch('/api/blocks', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ user_id: seller.id }) })
      await load()
      onBlock && onBlock(seller.id)
    } catch { /* ignore */ }
    setBusy(false)
  }
  const report = () => {
    if (!user) { onNeedAuth && onNeedAuth(); return }
    onReport && onReport({ type: 'user', user: seller })
  }
  const hideReview = async (review) => {
    if (!window.confirm('Hide this review from the public shop?')) return
    const d = await (await apiFetch('/api/reviews/' + encodeURIComponent(review.id) + '/hide', { method: 'POST', headers: authHeaders(true), body: '{}' })).json()
    if (d.error) window.alert(d.error)
    else await load()
  }
  const messageShop = () => {
    if (!user) { onNeedAuth && onNeedAuth(); return }
    const lots = (data && data.lots) || []
    const first = lots[0] || null
    if (onMessage) onMessage(seller, first)
  }
  if (err) return <div style={{ padding: 24, color: '#6b6b6b' }}>{err}</div>
  if (!data || !seller) return (
    <div key="shop-loading" style={{ maxWidth: 1100, margin: '0 auto', padding: '0 16px 40px' }} aria-busy="true" aria-label="Loading shop">
      <div className="shop-profile" style={{ display: 'flex', gap: 20, alignItems: 'flex-start', flexWrap: 'wrap', padding: 20, background: '#fff', borderRadius: 16, border: '1px solid #eee', minHeight: 200 }}>
        <div className="shop-header-main" style={{ display: 'flex', gap: 20, alignItems: 'flex-start', flex: '1 1 280px', minWidth: 0 }}>
          <div style={{ width: 88, height: 88, borderRadius: '50%', background: '#efe6d0', flexShrink: 0 }} />
          <div style={{ flex: '1 1 auto', minWidth: 0 }}>
            {/* Row heights mirror the loaded header (name 31px, handle 19px, meta 40px) so the text does not move when data arrives. */}
            <div style={{ height: 31.2 }}><div style={{ height: 24, width: '40%', background: '#f0ebe6', borderRadius: 8 }} /></div>
            <div style={{ height: 19, marginTop: 2 }}><div style={{ height: 14, width: '24%', background: '#f0ebe6', borderRadius: 7 }} /></div>
            <div style={{ height: 40, marginTop: 8 }}><div style={{ height: 14, width: '70%', background: '#f0ebe6', borderRadius: 7 }} /></div>
          </div>
        </div>
        <div className="shop-header-actions" style={{ flex: '1 1 100%', height: 44 }} />
      </div>
      <div style={{ height: 44, margin: '16px 0' }} />
      <div style={{ minHeight: 520 }} aria-hidden="true" />
    </div>
  )
  const mine = user && user.id === seller.id
  const name = seller.name || seller.username || 'Seller'
  const initial = String(name).trim().charAt(0).toUpperCase() || 'S'
  const avatarSrc = seller.avatar_key ? lotImageSrc(seller.avatar_key, 0, { w: 200 }) : null
  const since = seller.member_since_label || memberSinceLabel(seller.member_since)
  const reviews = data.reviews || []
  const lots = data.lots || []
  const sold = data.sold_count || 0
  const isFixedActive = (l) => l.listing_type === 'fixed' && (l.status === 'active' || !l.status) && !l.reserved
  const bundleEligible = lots.filter(isFixedActive)
  const canBundle = !!seller && !seller.is_demo && !seller.away && !(user && user.id === seller.id) && bundleEligible.length >= 2
  const bTiers = parseTiers(seller.bundle_tiers)
  const appPicked = cart ? lots.filter((l) => cart.has(l.id)).map((l) => l.id) : picked
  const inBundleMode = bundleMode
  const sellerCartCount = appPicked.length
  const startBundle = () => {
    if (!user) { onNeedAuth && onNeedAuth(); return }
    setBundleMode(true)
  }
  const togglePick = async (lot) => {
    if (!user) { onNeedAuth && onNeedAuth(); return }
    if (cart) {
      if (cart.has(lot.id)) { await cart.remove(lot.id); return }
      await cart.add(lot)
      return
    }
    setPicked((prev) => prev.includes(lot.id) ? prev.filter((x) => x !== lot.id) : (prev.length >= 20 ? prev : [...prev, lot.id]))
  }
  const cols = packMasonry(lots, colCount, { width, gutter })
  const tabBtn = (id, label, count) => (
    <button type="button" key={id} className={tab === id ? 'is-active' : ''} onClick={() => applyTab(id)} style={{ padding: '10px 16px', minHeight: 44, borderRadius: 999, border: '1px solid #ead9a8', background: tab === id ? '#111' : '#fff', color: tab === id ? '#fff' : '#333', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>
      {label}{count != null ? ` (${count})` : ''}
    </button>
  )
  const metaBits = [
    seller.city || null,
    since || null,
    seller.last_active || null,
    seller.response_time ? 'Replies ' + seller.response_time : null,
  ].filter(Boolean)
  return (
    <div key="shop-loaded" style={{ maxWidth: 1100, margin: '0 auto', padding: '0 16px 40px', marginBottom: inBundleMode ? 200 : undefined }}>
      <div className="shop-profile" style={{ minHeight: 200 }}>
        <div className="shop-top">
          <div className="shop-avatar">
            {avatarSrc ? <img src={avatarSrc} alt={name} width={96} height={96} style={{ width: 96, height: 96, objectFit: 'cover', display: 'block' }} /> : initial}
          </div>
          <div className="shop-id">
            <div className="shop-name-row">
              <h1>{name}</h1>
              {seller.is_demo ? <DemoBadge /> : null}
              {seller.away ? <span className="shop-pill is-away">Away</span> : null}
              {seller.badge_top_rated ? <span className="shop-pill is-top">Top rated</span> : null}
              {seller.badge_fast_shipper ? <span className="shop-pill is-fast">Fast shipper</span> : null}
            </div>
            {seller.username ? <div className="shop-handle">@{seller.username}</div> : null}
            <div className="shop-meta">
              {metaBits.map((bit) => <span key={bit}>{bit}</span>)}
            </div>
          </div>
          <div className="shop-header-actions">
            {!mine ? <button type="button" className="shop-btn is-primary" disabled={busy} onClick={follow} aria-pressed={!!seller.following}>{seller.following ? 'Following' : 'Follow'}</button> : null}
            {!mine ? <button type="button" className="shop-btn" onClick={messageShop}>Message</button> : null}
            <details className="shop-more">
              <summary className="shop-btn" aria-label="More actions for this shop">More</summary>
              <div className="shop-more-menu">
                <ShareButton title={name + ' on Lot-ly'} text={'Shop ' + name + ' on Lot-ly'} url={SITE_ORIGIN + shopPath(seller)} style={{ border: 'none', background: 'none', textAlign: 'left', padding: '0 12px', fontSize: 14, borderRadius: 8 }} />
                {!mine ? <button type="button" disabled={busy} onClick={block}>{seller.blocked ? 'Unblock' : 'Block'}</button> : null}
                {!mine ? <button type="button" onClick={report}>Report</button> : null}
              </div>
            </details>
          </div>
        </div>
        {!mine ? <div style={{ textAlign: 'center' }}><ReportSellerLink sellerId={seller.id} user={user} onNeedAuth={onNeedAuth} /></div> : null}
        <dl className="shop-stats">
          <div className="shop-stat">
            <dt>{seller.rating_count > 0 ? <button type="button" className="shop-stat-link" onClick={() => applyTab('reviews')}>{seller.rating_count} review{seller.rating_count === 1 ? '' : 's'}</button> : 'No reviews'}</dt>
            <dd>{seller.rating_count > 0 ? <><span className="shop-star" aria-hidden="true">★</span> {Number(seller.rating_avg).toFixed(1)}</> : '—'}</dd>
          </div>
          <div className="shop-stat"><dt>{sold > 0 ? <button type="button" className="shop-stat-link" onClick={() => applyTab('sold')}>sold</button> : 'sold'}</dt><dd>{sold}</dd></div>
          <div className="shop-stat"><dt>follower{(seller.follower_count || 0) === 1 ? '' : 's'}</dt><dd>{seller.follower_count || 0}</dd></div>
          <div className="shop-stat"><dt>listed</dt><dd>{data.active_count != null ? data.active_count : (data.lots || []).length}</dd></div>
        </dl>
        {seller.cancellation && seller.cancellation.show ? <div className="shop-cancel-rate shop-note">Cancellation rate {seller.cancellation.label}</div> : null}
        <SubRatingBars items={seller.sub_ratings} style={{ maxWidth: 420 }} />
        {!!seller.away ? <div style={{ marginTop: 10 }}><AwayNotice until={seller.away_until} own={!!mine} /></div> : null}
        {seller.sale && seller.sale.percent ? <div className="shop-sale-banner" role="status" style={{ marginTop: 10, background: '#FBF6EE', border: '1px solid #E6D4BE', borderRadius: 12, padding: '10px 14px', fontSize: 14, fontWeight: 700, color: '#7A3B16' }}>Shop-wide sale · {saleTagLabel(seller.sale)}</div> : null}
        {bTiers.length ? (
          <div className="shop-note shop-deal">
            Bundle discount: {tierText(bTiers)}
            {seller.bundle_shipping_cents != null ? ' · combined shipping ' + money(seller.bundle_shipping_cents) : ''}
          </div>
        ) : null}
        {!seller.is_demo ? <div style={{ marginTop: 8 }}><CombinedShipNote stored={seller.combined_ship} flatCents={seller.bundle_shipping_cents} style={{ display: 'inline-block', marginBottom: 0 }} /></div> : null}
        {canBundle && !inBundleMode && tab === 'listings' ? <div style={{ marginTop: 12 }}><button type="button" className="shop-btn is-primary" onClick={startBundle}>Add several to cart</button></div> : null}
      </div>
      <div className="shop-tabs" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '16px 0' }}>
        {tabBtn('listings', 'Listings', data.active_count)}
        {tabBtn('sold', 'Sold', soldTotal != null ? soldTotal : sold)}
        {tabBtn('reviews', 'Reviews', seller.rating_count || reviews.length)}
        {tabBtn('about', 'About')}
      </div>
      {tab === 'listings' ? (
        <>
          <FilterBar filters={shopFilters} total={data.total != null ? data.total : lots.length} onChange={onFilters} onClear={() => onFilters({ ...DEFAULT_FILTERS })} />
          {lots.length ? (
            <div style={{ marginTop: 8, marginBottom: inBundleMode ? 200 : 16 }}>
              <LotGrid cols={cols}>
                {(lot) => (
                  <LotCard key={lot.id} lot={lot} pick={inBundleMode ? { selectable: isFixedActive(lot), selected: appPicked.includes(lot.id) } : undefined} onClick={() => inBundleMode ? (isFixedActive(lot) && togglePick(lot)) : onOpenLot(lot)} watched={watched && watched.includes(lot.id)} onWatch={onWatch} canRelist={!!(mine && myLots && myLots.some((l) => l.id === lot.id && l.can_relist))} onRelist={onRelist} />
                )}
              </LotGrid>
              {hasMore ? <button type="button" onClick={() => load(shopFilters, true)} style={{ display: 'block', margin: '16px auto 0', padding: '12px 20px', borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Load more</button> : null}
            </div>
          ) : <div style={{ padding: '24px 0', color: '#6b6b6b' }}>No listings match those filters.</div>}
        </>
      ) : null}
      {tab === 'sold' ? (
        <div className="shop-sold">
          {soldLoading && !soldLots.length ? <div style={{ padding: '24px 0', color: '#6b6b6b' }}>Loading sold items…</div> : null}
          {!soldLoading && !soldLots.length ? <div className="shop-review-empty"><b>No sold items yet</b><span>{mine ? 'When something from your shop sells, it shows up here.' : "This shop hasn't sold anything yet."}</span></div> : null}
          {soldLots.length ? (
            <ul className="shop-sold-list">
              {soldLots.map((lot) => {
                const src = lotImageSrc(lot.image_keys, 0, { w: 200 })
                const when = lot.sold_at ? new Date(lot.sold_at * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''
                const price = lot.sold_price != null ? money(lot.sold_price) : null
                const meta = [price ? 'Sold for ' + price : 'Sold', when].filter(Boolean).join(' · ')
                return (
                  <li key={lot.id}>
                    <button type="button" className="shop-sold-item" onClick={() => onOpenLot && onOpenLot(lot)}>
                      {src ? <img src={src} alt="" width={72} height={72} /> : <span className="shop-sold-ph" aria-hidden="true" />}
                      <span className="shop-sold-copy">
                        <span className="shop-sold-title">{lot.title}</span>
                        <span className="shop-sold-meta">{meta}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : null}
          {soldHasMore ? <button type="button" onClick={() => loadSold(true)} disabled={soldLoading} style={{ display: 'block', margin: '16px auto 0', padding: '12px 20px', borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>{soldLoading ? 'Loading…' : 'Load more'}</button> : null}
        </div>
      ) : null}
      {tab === 'reviews' ? (
        <div>
          {seller.rating_count > 0 ? (
            <div className="shop-review-summary">
              <div className="shop-review-score">{Number(seller.rating_avg).toFixed(1)}</div>
              <div>
                <StarRating value={seller.rating_avg} size={18} />
                <div className="shop-review-count">{seller.rating_count} review{seller.rating_count === 1 ? '' : 's'} from buyers</div>
              </div>
            </div>
          ) : null}
          {!reviews.length ? <div className="shop-review-empty"><b>No reviews yet</b><span>{mine ? 'Reviews from your buyers show up here after each order.' : 'Reviews appear here after a buyer receives an order from this shop.'}</span></div> : reviews.map((r) => {
            const thumbs = lotImageList(r.lot_image_keys)
            const itemSrc = thumbs.length ? lotImageSrc(r.lot_image_keys, 0, { w: 200 }) : null
            const photoSrc = r.photo_key ? lotImageSrc(r.photo_key, 0, { w: 600 }) : null
            return (
              <div key={r.id} style={{ display: 'flex', gap: 12, background: '#fff', border: '1px solid #eee', borderRadius: 14, padding: 14, marginBottom: 10 }}>
                {itemSrc ? <img src={itemSrc} alt="" width={56} height={56} style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8, flexShrink: 0 }} /> : <div style={{ width: 56, height: 56, borderRadius: 8, background: '#f0ebe6', flexShrink: 0 }} />}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <div><StarRating value={r.rating} size={14} /> <span style={{ fontWeight: 600, fontSize: 13 }}>{r.reviewer_name || 'Buyer'}</span></div>
                    <div style={{ fontSize: 12, color: '#6b6b6b' }}>{r.created_at ? new Date(r.created_at * 1000).toLocaleDateString() : ''}</div>
                  </div>
                  {r.lot_title ? <div style={{ fontSize: 12, color: '#666', marginTop: 2 }}>{r.lot_title}</div> : null}
                  <SubRatingLine review={r} />
                  {r.body ? <div style={{ fontSize: 14, marginTop: 6, lineHeight: 1.45 }}>{r.body}</div> : null}
                  {photoSrc ? <img src={photoSrc} alt="" style={{ marginTop: 8, maxWidth: 280, width: '100%', borderRadius: 10, display: 'block' }} /> : null}
                  <ReplyBox review={r} mine={!!mine} isAdmin={!!(user && user.is_admin)} canReport={!!user} onChanged={load} />
                  {user && user.is_admin ? <button type="button" onClick={() => hideReview(r)} style={{ marginTop: 8, background: 'none', border: 'none', color: '#6b6b6b', fontSize: 12, cursor: 'pointer', padding: 0 }}>Hide review</button> : null}
                </div>
              </div>
            )
          })}
        </div>
      ) : null}
      {tab === 'about' ? (
        <div style={{ background: '#fff', border: '1px solid #eee', borderRadius: 16, padding: 20, display: 'grid', gap: 18 }}>
          {seller.bio ? <div><div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>About</div><div style={{ fontSize: 15, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{seller.bio}</div></div> : null}
          {seller.policies ? <div><div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Shop policies</div><div style={{ fontSize: 15, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{seller.policies}</div></div> : null}
          {seller.shipping_note ? <div><div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Shipping</div><div style={{ fontSize: 15, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{seller.shipping_note}</div></div> : null}
          {seller.returns_note ? <div><div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Returns</div><div style={{ fontSize: 15, lineHeight: 1.55, whiteSpace: 'pre-wrap' }}>{seller.returns_note}</div></div> : null}
          {!seller.bio && !seller.policies && !seller.shipping_note && !seller.returns_note ? <div style={{ color: '#6b6b6b' }}>This seller hasn’t added a shop bio or policies yet.</div> : null}
        </div>
      ) : null}
      {inBundleMode && tab === 'listings' ? (
        <div className="shop-cart-bar" role="status">
          <span>{sellerCartCount ? (sellerCartCount === 1 ? '1 item from this seller is in your cart.' : sellerCartCount + ' items from this seller are in your cart.') : 'Tap items to add them to your cart.'}</span>
          <button type="button" className="shop-cart-bar-done" onClick={() => setBundleMode(false)}>Done</button>
          {sellerCartCount && onViewCart ? <button type="button" className="shop-btn is-primary" onClick={onViewCart}>View cart</button> : null}
        </div>
      ) : null}
    </div>
  )
}

export function FollowingShops({ onOpenShop, empty }) {
  const [sellers, setSellers] = useState(null)
  const [busyId, setBusyId] = useState(null)
  const load = () => apiFetch('/api/follows', { headers: authHeaders() }).then((r) => r.json()).then((d) => setSellers(d.sellers || [])).catch(() => setSellers([]))
  useEffect(() => { load() }, [])
  const unfollow = async (id) => {
    setBusyId(id)
    try {
      await apiFetch('/api/follows/' + encodeURIComponent(id), { method: 'DELETE', headers: authHeaders() })
      setSellers((list) => (list || []).filter((s) => s.id !== id))
    } catch { /* ignore */ }
    setBusyId(null)
  }
  if (!sellers) return <div style={{ color: '#6b6b6b' }}>Loading…</div>
  if (!sellers.length) return empty || <div style={{ color: '#6b6b6b', fontSize: 14 }}>Shops you follow will show up here.</div>
  return (
    <div>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Following</div>
      {sellers.map((s) => {
        const src = s.avatar_key ? lotImageSrc(s.avatar_key, 0, { w: 120 }) : null
        const initial = String(s.name || s.username || 'S').trim().charAt(0).toUpperCase()
        return (
          <div key={s.id} style={{ display: 'flex', gap: 12, alignItems: 'center', background: '#fff', border: '1px solid #eee', borderRadius: 14, padding: 12, marginBottom: 8 }}>
            <button type="button" onClick={() => onOpenShop && onOpenShop(s)} style={{ display: 'flex', gap: 12, alignItems: 'center', flex: 1, minWidth: 0, background: 'none', border: 'none', textAlign: 'left', cursor: 'pointer', padding: 0 }}>
              <div style={{ width: 48, height: 48, borderRadius: '50%', overflow: 'hidden', background: '#efe6d0', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, color: '#6b4f2a' }}>
                {src ? <img src={src} alt="" width={48} height={48} style={{ width: 48, height: 48, objectFit: 'cover', display: 'block' }} /> : initial}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 15 }}>{s.name || s.username}</div>
                <div style={{ fontSize: 13, color: '#666' }}>{s.username ? '@' + s.username : ''}{s.city ? ' · ' + s.city : ''}</div>
              </div>
            </button>
            <button type="button" disabled={busyId === s.id} onClick={() => unfollow(s.id)} style={{ padding: '8px 12px', minHeight: 40, borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 13, cursor: 'pointer' }}>Unfollow</button>
          </div>
        )
      })}
    </div>
  )
}

export function Countdown({ endsAt }) {
  const [time, setTime] = useState('')
  useEffect(() => {
    const update = () => {
      const diff = endsAt * 1000 - Date.now()
      if (diff <= 0) return setTime('Ended')
      const h = Math.floor(diff / 3600000)
      const m = Math.floor((diff % 3600000) / 60000)
      const s = Math.floor((diff % 60000) / 1000)
      setTime(`${h}h ${m}m ${s}s`)
    }
    update()
    return subscribeTick(update)
  }, [endsAt])
  return <span>{time}</span>
}

// Feature 39: Buy It Now on an auction. Shown while the seller's BIN price is still on offer (see shared/negotiate.js).
function BuyItNow({ lot, onBuy }) {
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const confirmRef = useRef(null)
  useEffect(() => { setConfirming(false); setBusy(false) }, [lot.id, lot.buy_now_cents])
  useEffect(() => { if (confirming && confirmRef.current) confirmRef.current.focus() }, [confirming])
  const price = money(lot.buy_now_cents)
  const go = async () => {
    if (busy) return
    setBusy(true)
    try { await onBuy(lot) } finally { setBusy(false); setConfirming(false) }
  }
  return (
    <div className="bin-panel" role="group" aria-label="Buy It Now" style={{ marginBottom: 10, padding: '12px 14px', background: '#FBF1E3', border: '1px solid #E5C9A0', borderRadius: 12 }}>
      {!confirming ? (
        <>
          <button type="button" className="bin-btn" onClick={() => setConfirming(true)} style={{ width: '100%', padding: '14px 16px', minHeight: 44, background: '#A33C13', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>Buy It Now · {price}</button>
          <div style={{ fontSize: 12, color: '#5C4A3A', marginTop: 6 }}>Skip the bidding and end this auction now. {lot.has_reserve ? 'Available until the reserve is met.' : 'Available until the first bid is placed.'}</div>
        </>
      ) : (
        <div>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>Buy this for {price}?</div>
          <div style={{ fontSize: 13, color: '#5C4A3A', marginBottom: 10 }}>The auction ends right away, and you'll go straight to checkout. Bidders are told it ended early.</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button ref={confirmRef} type="button" disabled={busy} onClick={go} style={{ flex: 1, padding: '12px 14px', minHeight: 44, background: '#A33C13', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 700, cursor: 'pointer' }}>{busy ? 'Buying…' : 'Yes, buy it now'}</button>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)} style={{ padding: '12px 14px', minHeight: 44, background: '#fff', color: '#2A1C12', border: '1px solid #D7C0A6', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Not now</button>
          </div>
        </div>
      )}
    </div>
  )
}

// Feature 48: the full-screen photo viewer (zoom, pan, swipe, arrows) is loaded the first time someone opens a photo.
const PhotoZoom48 = lazy(() => import('./PhotoZoom48.jsx'))


export function refreshLabel(lot, now = Math.floor(Date.now() / 1000)) {
  if (lot && lot.refresh_label) return lot.refresh_label
  if (!lot || lot.can_refresh) return 'Refresh to top'
  if (lot.refresh_next_at) {
    const h = Math.max(1, Math.ceil((Number(lot.refresh_next_at) - now) / 3600))
    return `You can refresh again in ${h}h`
  }
  return 'You can refresh again later'
}

export function LotDetail({ acceptedOffer, onBuyOffer, lot, pending, onClose, onBid, onBuyItNow, onLowerPrice, onOffer, onPurchase, onMessage, onRelist, onSeller, canRelist, watched, onWatch, onReport, user, onEdit, onShopBundle, onAddToBundle, bundle, similar, moreFromSeller, moreFromSellerSlot, onOpen, likerOffer, onAcceptLikerOffer, onSendLikerOffer, onNeedAuth, onRefresh, onSpotlight, onToast, cart, onViewCart }) {
  const [amount, setAmount] = useState('')
  const [offerOpen, setOfferOpen] = useState(false)
  const [idx, setIdx] = useState(0)
  const [relisting, setRelisting] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [likerOpen, setLikerOpen] = useState(false)
  const [likerAmt, setLikerAmt] = useState('')
  const [likerHours, setLikerHours] = useState(48)
  const [likerBusy, setLikerBusy] = useState(false)
  // Feature 41: chosen variant and quantity.
  const [picked, setPicked] = useState([])
  const [buyQty, setBuyQty] = useState(1)
  const [pickErr, setPickErr] = useState('')
  const touchX = useRef(null)
  const [zoomOpen, setZoomOpen] = useState(false)
  const swiped = useRef(false)
  const [followOn, setFollowOn] = useState(() => !!(lot && lot.seller_following))
  const [followCount, setFollowCount] = useState(() => (lot && lot.seller_follower_count != null ? Number(lot.seller_follower_count) : 0))
  const [followBusy, setFollowBusy] = useState(false)
  const { narrow, width } = useMedia()
  const desktop = width >= 900
  const photoCount = lot ? lotImageList(lot.image_keys).length : 0
  useLockBody(!!lot || !!pending)
  const overlayRef = useRef(null)
  useFocusTrap(!!lot, overlayRef, { onEscape: onClose })
  const [liveLot, setLiveLot] = useState(null)
  const [bidHistory, setBidHistory] = useState([])
  useEffect(() => { setIdx(0); setZoomOpen(false); setLiveLot(null); setBidHistory([]); setAmount(''); setPicked([]); setBuyQty(1); setPickErr(''); setFollowBusy(false) }, [lot && lot.id])
  useEffect(() => {
    setFollowOn(!!(lot && lot.seller_following))
    if (lot && lot.seller_follower_count != null) setFollowCount(Number(lot.seller_follower_count))
  }, [lot && lot.id, lot && lot.seller_following, lot && lot.seller_follower_count])

  useEffect(() => {
    if (typeof document === 'undefined') return
    const photo = document.getElementById('item-boot-photo')
    const rest = document.getElementById('item-boot-rest')
    const show = !!(lot && idx === 0)
    if (photo) photo.style.display = show ? '' : 'none'
    if (rest) rest.style.display = show ? '' : 'none'
    return () => {
      if (photo) photo.style.display = 'none'
      if (rest) rest.style.display = 'none'
    }
  }, [lot && lot.id, idx])
  useEffect(() => {
    if (lot && Array.isArray(lot.bid_history) && lot.bid_history.length) setBidHistory(lot.bid_history)
  }, [lot && lot.id, lot && Array.isArray(lot.bid_history) && lot.bid_history.length])
  useEffect(() => {
    if (!lot || photoCount < 2) return
    const onKey = (e) => {
      const t = e.target && e.target.tagName
      if (t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT') return
      if (e.key === 'ArrowLeft') setIdx(i => (i - 1 + photoCount) % photoCount)
      else if (e.key === 'ArrowRight') setIdx(i => (i + 1) % photoCount)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lot && lot.id, photoCount])
  // A newer listing from the parent (after the viewer's own bid, say) beats an older background poll result.
  useEffect(() => { setLiveLot(null) }, [lot])
  const liveVersion = useRef('')
  useEffect(() => {
    if (!lot || lot.listing_type === 'fixed') return
    liveVersion.current = ''
    let cancelled = false
    let timer
    const tick = async () => {
      if (cancelled) return
      if (typeof document !== 'undefined' && document.hidden) {
        timer = setTimeout(tick, 5000)
        return
      }
      try {
        // Cheap version check first; fetch the full listing only when something changed.
        let changed = true
        try {
          const lv = await (await apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '/live', { headers: authHeaders() })).json()
          if (lv && lv.version) {
            changed = lv.version !== liveVersion.current
            liveVersion.current = lv.version
          }
        } catch { changed = true }
        if (changed) {
          const res = await apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '?fresh=1', { headers: authHeaders() })
          const d = await res.json()
          if (!cancelled && d.lot) {
            setLiveLot(d.lot)
            if (Array.isArray(d.bid_history)) setBidHistory(d.bid_history)
          }
        }
      } catch { /* keep last */ }
      if (!cancelled) {
        const ends = ((liveLot && liveLot.ends_at) || lot.ends_at || 0) * 1000
        // Each poll is a Worker request: fast only when it matters (the last minute), slow otherwise.
        const left = ends ? ends - Date.now() : Infinity
        const delay = left < 60 * 1000 ? 5000 : left < 5 * 60 * 1000 ? 10000 : 20000
        timer = setTimeout(tick, delay)
      }
    }
    tick()
    const onVis = () => { if (!document.hidden) { clearTimeout(timer); tick() } }
    document.addEventListener('visibilitychange', onVis)
    return () => { cancelled = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVis) }
  }, [lot && lot.id])
  if (!lot) {
    if (!pending) return null
    const desk = width >= 900
    return (
      <div className="lot-detail-overlay" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 300, display: 'flex', alignItems: narrow ? 'stretch' : 'flex-start', justifyContent: 'center', padding: narrow ? 0 : 16, overflow: 'hidden' }}>
        <div className="lot-detail-panel" style={{ background: '#fff', borderRadius: narrow ? 0 : 20, maxWidth: desk ? 1120 : 560, width: '100%', maxHeight: narrow ? '100dvh' : 'min(94vh, calc(100dvh - 24px))', height: narrow ? '100dvh' : 'min(94vh, calc(100dvh - 24px))', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div style={{ display: 'flex', flexDirection: desk ? 'row' : 'column', gap: desk ? 28 : 0, padding: desk ? 24 : 0, minHeight: desk ? 640 : undefined }}>
            <div style={{ flex: desk ? '1 1 48%' : 'none', width: desk ? '48%' : '100%' }}>
              <div style={{ width: '100%', height: desk ? 'min(64vh, 640px)' : (narrow ? 320 : 280), minHeight: desk ? 360 : undefined, background: '#f0ebe6', borderRadius: desk ? 16 : 0 }} />
            </div>
            <div className="item-price-block" style={{ flex: '1 1 46%', minWidth: 0, padding: desk ? '4px 4px 24px 8px' : '16px', minHeight: desk ? 360 : 280 }}>
              <div style={{ height: desk ? 26 : 22, width: '80%', background: '#f0ebe6', borderRadius: 8, marginBottom: 12 }} />
              <div style={{ height: 22, width: 96, background: '#f0ebe6', borderRadius: 8, marginBottom: 16 }} />
              <div style={{ height: 44, width: '100%', background: '#f0ebe6', borderRadius: 10 }} />
            </div>
          </div>
          <div className="item-rails" aria-hidden="true" style={{ minHeight: 220, margin: desk ? '0 24px 24px' : '0 16px 16px', borderTop: '1px solid #eee' }} />
        </div>
      </div>
    )
  }
  const item = (liveLot && liveLot.id === lot.id) ? { ...lot, ...liveLot } : lot
  const active = item.status === 'active' || !item.status
  const list = lotImageList(lot.image_keys)
  // Feature 41: stocked listings (quantity / variations).
  const vDims = item.listing_type === 'fixed' && Array.isArray(item.variant_dims) && item.variant_dims.length ? item.variant_dims : null
  // Feature 42: units held for someone else are not available to this viewer.
  const isOwnerView = !!(user && lot.seller_id === user.id)
  const resv = item.reservation || null
  const heldOthers = !isOwnerView && resv ? Number(resv.held_others) || 0 : 0
  const mineResv = resv && resv.mine ? resv.mine : null
  const reservedOut = active && item.listing_type === 'fixed' && !!item.reserved && !isOwnerView
  const vList = (Array.isArray(item.variants) ? item.variants : []).map((v) => (Number(v.held) > 0 ? { ...v, _held: Number(v.held), quantity: Math.max(0, (Number(v.quantity) || 0) - Number(v.held)) } : v))
  const chosen = vDims ? findVariant(vDims, vList, picked) : null
  const stocked = item.listing_type === 'fixed' && item.quantity != null
  const stockLeft = vDims ? (chosen ? Number(chosen.quantity) || 0 : 0) : (stocked ? Math.max(0, (Number(item.quantity) || 0) - heldOthers) : 1)
  const listUnit = unitPriceOf(item, chosen)
  const unitCents = saleActive(item) ? salePriceCents(listUnit, item.sale_percent, item.sale_min_price_cents) : listUnit
  const qtyNow = stocked ? Math.max(1, Math.min(buyQty, stockLeft || 1)) : 1
  const lineCents = unitCents * qtyNow
  const releaseHold = async (r) => {
    const d = await apiJson('/api/lots/' + encodeURIComponent(lot.id) + '/release', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ reservation_id: r.id }) })
    if (d && d.error) { setPickErr(d.error); return }
    try { const f = await apiJson('/api/lots/' + encodeURIComponent(lot.id) + '?fresh=1', { headers: authHeaders() }); if (f && f.lot) setLiveLot(f.lot) } catch { /* keep last */ }
  }
  const holdLabel = (r) => [r.variant_label, r.quantity > 1 ? r.quantity + ' units' : ''].filter(Boolean).join(' · ')
  const needPick = () => {
    if (vDims && !chosen) { setPickErr('Choose ' + vDims.map((d) => d.toLowerCase()).join(' and ') + ' first.'); return true }
    if (vDims && chosen && !(Number(chosen.quantity) > 0)) { setPickErr(chosen._held ? 'That option is reserved for another buyer.' : 'That option is sold out.'); return true }
    setPickErr('')
    return false
  }
  const onPickVariant = (next) => {
    setPicked(next); setPickErr(''); setBuyQty(1)
    const v = vDims ? findVariant(vDims, vList, next) : null
    if (v && v.image_key) { const at = list.indexOf(v.image_key); if (at >= 0) setIdx(at) }
  }
  const prev = () => setIdx(i => (i - 1 + Math.max(list.length, 1)) % Math.max(list.length, 1))
  const next = () => setIdx(i => (i + 1) % Math.max(list.length, 1))
  const heroW = 800
  const imgSrc = list.length > 0 ? lotImageSrc(lot.image_keys, idx, { w: idx === 0 ? heroW : 1200 }) : lotImageSrc('', 0, { w: heroW })
  const ship = shippingInfo(lot)
  const pretty = (v) => String(v || '').replace(/-/g, ' ')
  const detailRows = [
    lot.condition ? ['Condition', conditionLabel(lot.condition) || pretty(lot.condition)] : null,
    lot.size ? ['Size', lot.size] : null,
    lot.measurements ? ['Measurements', lot.measurements] : null,
    whoForText(lot) ? ["Who it's for", whoForText(lot)] : null,
    lot.color ? ['Color', lot.color] : null,
    lot.material ? ['Material', lot.material] : null,
    lot.brand ? ['Brand', lot.brand] : null,
    lot.category ? ['Category', pretty(lot.category)] : null,
    ['Shipping', ship.label],
    (lot.handling_days && ship.type !== 'pickup') ? ['Handling', 'Ships within ' + lot.handling_days + ' day' + (Number(lot.handling_days) === 1 ? '' : 's')] : null,
    ['Returns', returnPolicyLabel(lot.return_policy)],
  ].filter(Boolean)

  const photoStage = (
    <div style={{ position: 'relative', background: '#f5f5f5', width: '100%', height: desktop ? 'min(64vh, 640px)' : (narrow ? 320 : 280), minHeight: desktop ? 360 : undefined, borderRadius: desktop ? 16 : 0, overflow: 'hidden', touchAction: 'pan-y' }}
      onTouchStart={e => { touchX.current = e.touches[0].clientX; swiped.current = false }}
      onTouchEnd={e => {
        if (touchX.current == null || list.length < 2) return
        const dx = e.changedTouches[0].clientX - touchX.current
        touchX.current = null
        if (Math.abs(dx) > 40) { swiped.current = true; if (dx < 0) next(); else prev() }
      }}>
      <LotPicture keys={lot.image_keys} index={idx} lot={lot} alt={lotPhotoAlt(lot, idx)} sizes={HERO_SIZES} priority={idx === 0} loading={idx === 0 ? 'eager' : 'lazy'} draggable={false} onClick={() => { if (!swiped.current && list.length > 0) setZoomOpen(true) }} imgStyle={{ cursor: list.length > 0 ? 'zoom-in' : undefined }} />
      {list.length > 0 && <button type="button" className="photo-zoom-open" onClick={() => setZoomOpen(true)} aria-label="Zoom photo" style={{ position: 'absolute', bottom: 8, left: 10, background: 'rgba(0,0,0,0.55)', color: '#fff', border: 'none', borderRadius: 999, minWidth: 36, height: 36, padding: '0 11px', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>⤢ Zoom</button>}
      {list.length > 1 && <div style={{ position: 'absolute', bottom: 10, right: 12, background: 'rgba(0,0,0,0.55)', color: '#fff', fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 10 }}>{idx + 1} / {list.length}</div>}
      <button onClick={onClose} aria-label="Close" style={{ position: 'absolute', top: 12, right: 12, background: 'rgba(0,0,0,0.5)', color: '#fff', border: 'none', borderRadius: '50%', width: 44, height: 44, fontSize: 22, cursor: 'pointer' }}>×</button>
      <button onClick={() => onWatch && onWatch(lot.id)} aria-label={watched ? 'Unfavorite' : 'Favorite'} style={{ position: 'absolute', top: 12, left: 12, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 44, height: 44, fontSize: 18, cursor: 'pointer' }}>{watched ? '♥' : '♡'}</button>
      {item.my_bid_state ? <div className="lot-photo" style={{ position: 'absolute', top: 14, left: 56 }}><BidStateBadge lot={item} /></div> : null}
      {list.length > 1 && (
        <>
          <button onClick={prev} aria-label="Previous photo" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 44, height: 44, fontSize: 22, cursor: 'pointer' }}>‹</button>
          <button onClick={next} aria-label="Next photo" style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 44, height: 44, fontSize: 22, cursor: 'pointer' }}>›</button>
        </>
      )}
    </div>
  )

  const thumbs = list.length > 1 ? (
    <div role="group" aria-label="Photo thumbnails" style={{ position: 'relative', display: 'flex', gap: 8, padding: desktop ? '10px 0 0' : '8px 12px', overflowX: 'auto' }}>
      {list.map((k, i) => (
        <button key={k + i} type="button" ref={i === idx ? (el) => { const c = el && el.parentElement; if (c && c.scrollWidth > c.clientWidth) c.scrollLeft = el.offsetLeft - c.clientWidth / 2 + el.offsetWidth / 2 } : undefined} onClick={() => setIdx(i)} aria-label={`Show photo ${i + 1} of ${list.length}`} aria-pressed={i === idx} style={{ padding: 0, background: 'none', border: 'none', flexShrink: 0, cursor: 'pointer', borderRadius: 8 }}>
          <LotPicture keys={lot.image_keys} index={i} lot={lot} alt="" sizes={THUMB_SIZES} imgStyle={{ width: desktop ? 64 : 48, height: desktop ? 64 : 48, borderRadius: 8, border: i === idx ? '2px solid #111' : '2px solid transparent', opacity: i === idx ? 1 : 0.7 }} />
        </button>
      ))}
    </div>
  ) : null

  const titleBlock = (
    <div>
      <div style={{ fontSize: desktop ? 26 : 22, fontWeight: 700, lineHeight: 1.25, marginBottom: 6 }}>{lot.title}{lot.seller_is_demo ? <span style={{ marginLeft: 8 }}><DemoBadge /></span> : null}</div>
      {lot.status && lot.status !== 'active' && (
        <div role="status" style={{ fontSize: 15, fontWeight: 700, color: '#7A3B16', background: '#F8EFE4', border: '1px solid #E6D4BE', borderRadius: 10, padding: '10px 12px', marginBottom: 10 }}>
          {unavailableCopy(lot)}
          {lot.status === 'sold' && lot.order_status === 'refunded' ? ' · then refunded' : ''}
          {lot.closed_reason === 'no_bids' ? ' — no bids' : lot.closed_reason === 'reserve_not_met' ? ' — reserve not met' : ''}
          {lot.relisted_to ? ' · Relisted' : ''}
        </div>
      )}
    </div>
  )

  const priceBlock = (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', margin: '8px 0 12px' }}>
      <div>
        <div style={{ fontSize: 12, color: '#5C4A3A' }}>{item.listing_type === 'fixed' ? (vDims && !chosen && item.price_from ? 'From' : 'Price') : 'Current bid'}</div>
        <div aria-live="polite" aria-atomic="true">
          <PriceView lot={chosen ? { ...item, current_bid: listUnit, sale_price: unitCents, original_price: listUnit, on_sale: saleActive(item) && unitCents < listUnit, previous_price: chosen.price_cents != null ? null : item.previous_price } : (vDims && item.price_from && active ? { ...item, current_bid: item.price_from, sale_price: item.sale_price_from || item.sale_price, original_price: item.price_from, previous_price: null } : item)} />
          {stocked && active && !vDims && Number(item.quantity) > 1 ? <div className="stock-left" style={{ fontSize: 13, color: '#5C4A3A', marginTop: 4 }}>{item.quantity} available</div> : null}
          {item.listing_type !== 'fixed' && item.my_bid_state ? <div style={{ marginTop: 6 }}><BidStateBadge lot={item} /></div> : null}
        </div>
      </div>
      {item.listing_type !== 'fixed' && active && <div style={{ fontSize: 14, color: '#8B3410', fontWeight: 600 }}><Countdown endsAt={item.ends_at} /></div>}
    </div>
  )

  // Home/search cards omit description. Opening one would first show the short empty
  // copy, then the real text would grow and shove Item details (which had been on screen) down.
  const descText = lot.description != null ? String(lot.description).trim() : null
  const descriptionBlock = (
    <section style={{ margin: '8px 0 16px', minHeight: descText == null ? 248 : undefined }} aria-labelledby="lot-description-heading">
      <div id="lot-description-heading" style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>Description</div>
      {descText == null
        ? <div aria-hidden="true" style={{ height: 200, borderRadius: 8, background: '#f0ebe6' }} />
        : descText
          ? <div style={{ fontSize: 15, color: '#333', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{lot.description}</div>
          : <div style={{ fontSize: 14, color: '#6b6b6b' }}>The seller didn’t add a description.</div>}
    </section>
  )

  const detailsBlock = (
    <section style={{ margin: '0 0 16px' }} aria-labelledby="lot-details-heading">
      <div id="lot-details-heading" style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Item details</div>
      <div style={{ border: '1px solid #eee', borderRadius: 12, overflow: 'hidden' }}>
        {detailRows.map(([k, v], i) => (
          <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '10px 12px', fontSize: 14, borderTop: i ? '1px solid #f0f0f0' : 'none', background: i % 2 ? '#fafafa' : '#fff' }}>
            <span style={{ color: '#6b6b6b', flexShrink: 0 }}>{k}</span>
            <span style={{ color: '#111', textAlign: 'right', textTransform: (k === 'Condition' || k === 'Category') ? 'capitalize' : 'none' }}>{v}</span>
          </div>
        ))}
      </div>
    </section>
  )

  const toggleFollowSeller = async (e) => {
    if (e) { e.preventDefault(); e.stopPropagation() }
    if (!lot || !lot.seller_id) return
    if (!user) { onNeedAuth && onNeedAuth(); return }
    if (followBusy) return
    setFollowBusy(true)
    try {
      const res = followOn
        ? await apiFetch('/api/follows/' + encodeURIComponent(lot.seller_id), { method: 'DELETE', headers: authHeaders() })
        : await apiFetch('/api/follows', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ seller_id: lot.seller_id }) })
      const d = await res.json()
      if (d && typeof d.following === 'boolean') {
        setFollowOn(!!d.following)
        if (d.follower_count != null) setFollowCount(Number(d.follower_count))
      }
    } catch (_e) { /* keep the last known state */ }
    setFollowBusy(false)
  }
  const followCountLabel = followCount === 1 ? '1 follower' : (Number(followCount) || 0) + ' followers'
  const sellerCard = (
    <section style={{ margin: '0 0 16px', padding: '12px 14px', border: '1px solid #eee', borderRadius: 12, background: '#fff' }}>
      <div style={{ fontSize: 12, color: '#6b6b6b', marginBottom: 4 }}>Seller</div>
      <div onClick={() => onSeller && lot.seller_id && onSeller(lot)} style={{ fontWeight: 700, fontSize: 15, cursor: onSeller && lot.seller_id ? 'pointer' : 'default', textDecoration: onSeller && lot.seller_id ? 'underline' : 'none' }}>
        {lot.seller_name || (lot.seller_id === 'demo' ? 'Lot-ly' : 'Seller')}
        {lot.seller_is_demo ? <span> <DemoBadge /></span> : null}
      </div>
      <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        {lot.seller_rating_count > 0 ? <RatingLabel avg={lot.seller_rating_avg} count={lot.seller_rating_count} /> : null}
        <SellerBadges fast={lot.seller_fast_shipper} top={lot.seller_top_rated} />
      </div>
      <SubRatingBars items={lot.seller_sub_ratings} />
      {lot.seller_id && !(user && user.id === lot.seller_id) ? (
        <div className="item-follow">
          <button type="button" className={'shop-btn' + (followOn ? '' : ' is-primary')} disabled={followBusy} onClick={toggleFollowSeller} aria-pressed={!!followOn}>{followOn ? 'Following' : 'Follow'}</button>
          <span className="item-follow-count">{followCountLabel}</span>
        </div>
      ) : lot.seller_id ? (
        <div className="item-follow-count" style={{ marginTop: 10 }}>{followCountLabel}</div>
      ) : null}
    </section>
  )

  const protectionBox = lot.listing_type === 'fixed' && !lot.seller_is_demo ? (
    <div style={{ fontSize: 13, color: '#666', marginBottom: 12, padding: '10px 12px', background: '#f3faf6', border: '1px solid #cfe9db', borderRadius: 10 }}>
      <div style={{ fontWeight: 700, color: '#1b6b45', marginBottom: 4 }}>🛡 Buyer Protection</div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{qtyNow > 1 ? `Item × ${qtyNow}` : 'Item'}</span><span>{money(lineCents)}</span></div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Buyer Protection fee (5% + $0.70)</span><span>{money(Math.round(lineCents * 0.05) + 70)}</span></div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Shipping</span><span>{ship.type === 'pickup' ? 'Pickup' : ship.cents ? money(ship.cents) : 'Free'}</span></div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#111', borderTop: '1px solid #cfe9db', marginTop: 4, paddingTop: 4 }}><span>You pay</span><span>{money(lineCents + Math.round(lineCents * 0.05) + 70 + ship.cents)}</span></div>
      <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 6 }}>{ship.type === 'pickup' ? 'No shipping address is needed for local pickup. ' : "You'll confirm a shipping address at checkout. "}The seller is only paid once you confirm your item arrived. If it doesn't arrive, or isn't as described, open a claim within 2 days of delivery for a full refund. <a href={BUYER_PROTECTION_HELP} style={{ color: '#1b6b45' }}>How Buyer Protection works</a> · <a href={FEE_HELP} style={{ color: '#1b6b45' }}>Fees</a></div>
    </div>
  ) : (lot.listing_type !== 'fixed' && !lot.seller_is_demo ? <div style={{ fontSize: 12, color: '#1b6b45', marginBottom: 10 }}>🛡 Buyer Protection applies to every order</div> : null)

  const actions = (
    <div>
      {!!lot.seller_away && <AwayNotice until={lot.seller_away_until} own={!!(user && user.id === lot.seller_id)} />}
      {!!lot.seller_is_demo && (
        <div style={{ fontSize: 13, color: '#6a5416', marginBottom: 10, padding: '10px 12px', background: '#faf6ea', border: '1px solid #ead9a8', borderRadius: 10 }}>
          <b>Demo listing — not for sale.</b> This sample item is here so you can browse the catalog. You can message the demo seller, but you can't buy, bid, or make an offer.
        </div>
      )}
      {(item.has_reserve || item.closed_reason === 'reserve_not_met' || (item.listing_type !== 'fixed' && item.reserve_price > 0)) && (
        <div className={'reserve-flag' + (item.reserve_met ? ' is-met' : '')} style={{ fontSize: 13, color: '#666', marginBottom: 8 }}>
          {item.closed_reason === 'reserve_not_met' ? 'Reserve not met' : (item.reserve_met ? 'Reserve met' : 'Reserve not met')}
        </div>
      )}
      {!lot.seller_is_demo && (
        <div className="item-delivery" style={{ fontSize: 13, color: '#2A1C12', margin: '0 0 8px', display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
          {ship.type === 'pickup'
            ? <><b>🏠 Local pickup</b><span style={{ color: '#5C4A3A' }}>{ship.city ? 'in ' + ship.city : ''} · no shipping address needed</span></>
            : <><b>📦 Shipped to you</b><span style={{ color: '#5C4A3A' }}>· {ship.cents ? money(ship.cents) + ' shipping' : 'free shipping'}</span></>}
        </div>
      )}
      {protectionBox}
      {canRelist && (
        <button disabled={relisting} onClick={async () => { setRelisting(true); await onRelist(lot); setRelisting(false) }} style={{ width: '100%', padding: '14px 16px', marginBottom: 12, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>{relisting ? 'Relisting…' : 'Relist this item'}</button>
      )}
      {user && lot.seller_id === user.id && (
        <div style={{ fontSize: 13, color: '#555', background: '#f6f4f1', borderRadius: 10, padding: '10px 12px', marginBottom: 12 }}>
          {lot.views || 0} view{Number(lot.views || 0) === 1 ? '' : 's'} · {lot.favorite_count || 0} favorite{Number(lot.favorite_count || 0) === 1 ? '' : 's'}
          {lot.status === 'draft' ? ' · Draft' : ''}
          {item.sold_out && stocked ? ' · Sold out' : (stocked && Number(item.quantity) > 1 ? ' · ' + item.quantity + ' in stock' : '')}
          {lot.listing_type !== 'fixed' && Number(lot.buy_now_cents) > 0 ? ' · Buy It Now ' + money(lot.buy_now_cents) + (lot.buy_now_available ? '' : ' (ended)') : ''}
        </div>
      )}
      {user && lot.seller_id === user.id && lot.status === 'active' && !lot.seller_is_demo && onLowerPrice ? <OwnerMarket lot={lot} onLowerPrice={onLowerPrice} /> : null}
      {isOwnerView && lot.status === 'scheduled' ? (
        <div className="scheduled-note" role="status" style={{ margin: '0 0 12px', padding: '10px 12px', border: '1px solid #D7C0A6', borderRadius: 12, background: '#FBF6EC', fontSize: 13, color: '#2A1C12' }}>
          <b>Scheduled.</b> Hidden from buyers until {fmtWhen(item.scheduled_at)}{item.scheduled_tz ? ' (' + item.scheduled_tz + ')' : ''}. Edit it to change the time, or publish it now from My listings.
        </div>
      ) : null}
      {isOwnerView && resv && Array.isArray(resv.reservations) && resv.reservations.length > 0 ? (
        <section className="owner-reservations" aria-label="Reservations" style={{ margin: '0 0 12px', padding: '10px 12px', border: '1px solid #D7C0A6', borderRadius: 12, background: '#FBF6EC' }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#2A1C12', marginBottom: 4 }}>Reserved for buyers</div>
          {resv.reservations.map((r) => (
            <div key={r.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '4px 0', flexWrap: 'wrap' }}>
              <span>{r.buyer_name || 'A buyer'}{holdLabel(r) ? ' · ' + holdLabel(r) : ''} · until {fmtWhen(r.expires_at)}</span>
              <button type="button" onClick={() => releaseHold(r)} style={{ minHeight: 36, padding: '0 12px', border: '1px solid #D7C0A6', background: '#fff', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Release</button>
            </div>
          ))}
        </section>
      ) : null}
      {user && lot.seller_id === user.id && lot.status === 'active' && !lot.seller_is_demo && onRefresh && (
        <button type="button" className="refresh-listing-btn" disabled={refreshing || lot.can_refresh === false} onClick={async () => { if (lot.can_refresh === false) return; setRefreshing(true); await onRefresh(lot); setRefreshing(false) }} style={{ width: '100%', padding: '12px 16px', marginBottom: 12, background: lot.can_refresh === false ? '#f6f4f1' : '#111', color: lot.can_refresh === false ? '#5C4A3A' : '#fff', border: 'none', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: refreshing || lot.can_refresh === false ? 'default' : 'pointer' }}>{refreshing ? 'Refreshing…' : refreshLabel(lot)}</button>
      )}
      {user && lot.seller_id === user.id && lot.status === 'active' && !lot.seller_is_demo && onSpotlight && (
        <SpotlightAction lot={lot} size="full" onChange={onSpotlight} onToast={onToast} />
      )}
      {user && lot.seller_id === user.id && (lot.status === 'active' || lot.status === 'draft' || lot.status === 'scheduled' || item.sold_out) && !(Number(lot.bid_count) > 0) && onEdit && (
        <button type="button" onClick={() => onEdit(lot)} style={{ width: '100%', padding: '12px 16px', marginBottom: 12, background: '#fff', color: '#111', border: '1px solid #ddd', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>{lot.status === 'draft' ? 'Edit draft' : lot.status === 'scheduled' ? 'Edit schedule or listing' : (item.sold_out ? 'Restock or edit listing' : 'Edit listing')}</button>
      )}
      {lot.listing_type === 'fixed' && lot.min_offer_cents > 0 && lot.status === 'active' && !lot.seller_is_demo && (
        <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>Minimum offer {money(lot.min_offer_cents)}</div>
      )}
      {active && lot.listing_type === 'fixed' && parseTiers(lot.seller_bundle_tiers).length > 0 && !lot.seller_is_demo && (
        <div style={{ fontSize: 12, color: '#7a6a3a', background: '#faf6ea', border: '1px solid #ead9a8', borderRadius: 8, padding: '6px 10px', marginBottom: 8 }}>Bundle discount available · {tierText(parseTiers(lot.seller_bundle_tiers))}</div>
      )}
      {active && lot.listing_type === 'fixed' && !lot.seller_is_demo && <CombinedShipNote stored={lot.seller_combined_ship} flatCents={lot.seller_bundle_ship_cents} />}
      {active && lot.listing_type === 'fixed' && !lot.seller_is_demo && !lot.seller_away && !(user && user.id === lot.seller_id) && onShopBundle ? (
        <button type="button" onClick={() => onShopBundle(lot)} style={{ width: '100%', padding: '11px 14px', marginBottom: 10, background: '#fff', color: '#111', border: '1px solid #e6dcc6', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}>
          Shop more from {lot.seller_name || 'this seller'}
        </button>
      ) : null}
      {acceptedOffer && user && user.id !== lot.seller_id && (
        <div className="accepted-offer-box" style={{ marginBottom: 10, padding: '12px 14px', background: '#f4faf6', border: '1px solid #cfe6d8', borderRadius: 12 }}>
          <div style={{ fontSize: 14, marginBottom: 8 }}>The seller accepted your offer. It's reserved for you · {offerTimeLeft(acceptedOffer.buy_by)} to buy.</div>
          <button type="button" className="offer-buy" onClick={() => onBuyOffer && onBuyOffer(acceptedOffer.id)} style={{ width: '100%', padding: '14px 16px', minHeight: 44, background: '#2a7', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600 }}>Buy for {money(acceptedOffer.amount)}</button>
        </div>
      )}
      {likerOffer && user && user.id !== lot.seller_id && (
        <div style={{ marginBottom: 10, padding: '12px 14px', background: '#f3effb', border: '1px solid #d8c8f0', borderRadius: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#5b4a8a', marginBottom: 4 }}>Seller offer for you</div>
          <div style={{ fontSize: 14, marginBottom: 8 }}>Buy this item for {money(likerOffer.amount)}{likerOffer.expires_at ? ' · expires ' + new Date(Number(likerOffer.expires_at) * 1000).toLocaleString() : ''}</div>
          <button type="button" onClick={() => onAcceptLikerOffer && onAcceptLikerOffer(likerOffer)} style={{ width: '100%', padding: '14px 16px', minHeight: 44, background: '#5b4a8a', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600 }}>Buy for {money(likerOffer.amount)}</button>
        </div>
      )}
      {user && lot.seller_id === user.id && active && lot.listing_type === 'fixed' && (lot.favorite_count || 0) > 0 && (
        <div style={{ marginBottom: 10, padding: '12px 14px', background: '#faf9f7', border: '1px solid #eee', borderRadius: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 4 }}>Send offer to likers</div>
          <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>{lot.favorite_count} {lot.favorite_count === 1 ? 'person has' : 'people have'} favorited this listing. Offer at least 10% off. You can send this once every 24 hours.</div>
          {likerOpen ? (
            <div>
              <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                <input type="number" step="0.01" placeholder="Offer price" value={likerAmt} onChange={e => setLikerAmt(e.target.value)} style={{ flex: 1, minHeight: 44, padding: '12px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16 }} />
                <select value={likerHours} onChange={e => setLikerHours(Number(e.target.value))} style={{ minHeight: 44, padding: '8px 10px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 14 }}>
                  <option value={24}>24 hours</option>
                  <option value={48}>48 hours</option>
                  <option value={72}>72 hours</option>
                </select>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" disabled={likerBusy} onClick={async () => {
                  setLikerBusy(true)
                  const ok = await onSendLikerOffer(lot, likerAmt, likerHours)
                  setLikerBusy(false)
                  if (ok) { setLikerOpen(false); setLikerAmt('') }
                }} style={{ flex: 1, padding: '12px 14px', minHeight: 44, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 14, fontWeight: 600 }}>{likerBusy ? 'Sending…' : 'Send offer'}</button>
                <button type="button" onClick={() => setLikerOpen(false)} style={{ padding: '12px 14px', minHeight: 44, background: '#fff', border: '1px solid #ddd', borderRadius: 12, fontSize: 14 }}>Cancel</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => { setLikerOpen(true); if (!likerAmt && lot.current_bid) setLikerAmt(((lot.current_bid * 0.9) / 100).toFixed(2)) }} style={{ width: '100%', padding: '12px 14px', minHeight: 44, background: '#fff', border: '1px solid #111', borderRadius: 12, fontSize: 14, fontWeight: 600 }}>Send offer to likers</button>
          )}
        </div>
      )}
      {active && mineResv ? (
        <div className="reserved-mine" role="status" style={{ margin: '0 0 12px', padding: '10px 12px', border: '1px solid #1C4A32', borderRadius: 12, background: '#EAF4EE', fontSize: 13, color: '#1C4A32' }}>
          <b>Reserved for you</b> until {fmtWhen(mineResv.expires_at)}{holdLabel(mineResv) ? ' · ' + holdLabel(mineResv) : ''}. Only you can buy it until then.
          {' '}<button type="button" onClick={() => releaseHold(mineResv)} style={{ background: 'none', border: 'none', padding: 0, color: '#1C4A32', textDecoration: 'underline', cursor: 'pointer', fontSize: 13 }}>Let it go</button>
        </div>
      ) : null}
      {reservedOut ? (
        <div className="reserved-note" role="status" style={{ margin: '0 0 12px', padding: '12px 14px', border: '1px solid #D7C0A6', borderRadius: 12, background: '#FBF6EC', fontSize: 14, color: '#2A1C12' }}>
          <b>Reserved.</b> The seller is holding this for another buyer. It can't be bought or added to your cart right now. Check back soon: holds last 24 or 48 hours.
        </div>
      ) : null}
      {active && !lot.seller_is_demo && !lot.seller_away && (lot.listing_type === 'fixed' ? (
        <>
        {vDims ? <VariantPicker lot={{ ...item, variants: vList }} picked={picked} onPick={onPickVariant} /> : null}
        {stocked && !(user && user.id === lot.seller_id) && stockLeft > 1 ? <QuantitySelect stock={stockLeft} value={qtyNow} onChange={setBuyQty} /> : null}
        {pickErr ? <div role="alert" className="variant-error" style={{ fontSize: 13, color: '#A33B24', marginBottom: 8 }}>{pickErr}</div> : null}
        {reservedOut || isOwnerView ? null : <div className="buy-row" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          <button onClick={() => { if (needPick()) return; onPurchase && onPurchase(lot, { variantId: chosen ? chosen.id : undefined, quantity: qtyNow }) }} style={{ flex: '1 1 calc(50% - 4px)', padding: '14px 16px', minHeight: 44, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600 }}>{qtyNow > 1 ? `Buy ${qtyNow}` : 'Buy'}</button>
          {cart ? (
            <button type="button" className={'btn-add-cart' + (cart.has(lot.id) ? ' is-in-cart' : '')} onClick={async () => {
              if (cart.has(lot.id)) { onViewCart && onViewCart(); return }
              if (needPick()) return
              const r = await cart.add(lot, { variantId: chosen ? chosen.id : undefined })
              if (r && r.error) setPickErr(r.error)
            }} style={{ flex: '1 1 calc(50% - 4px)', padding: '14px 16px', minHeight: 44, background: cart.has(lot.id) ? '#EAF4EE' : '#fff', color: cart.has(lot.id) ? '#1C4A32' : '#22180F', border: '2px solid ' + (cart.has(lot.id) ? '#1C4A32' : '#22180F'), borderRadius: 12, fontSize: 16, fontWeight: 700 }}>{cart.has(lot.id) ? 'In your cart · View' : 'Add to cart'}</button>
          ) : null}
          <button type="button" className="btn-make-offer" onClick={() => { if (!user) { onNeedAuth && onNeedAuth(); return } if (needPick()) return; setOfferOpen(true) }} style={{ flex: cart ? '1 1 100%' : 1, padding: '14px 16px', minHeight: 44, background: '#fff', color: '#22180F', border: '2px solid #22180F', borderRadius: 12, fontSize: 16, fontWeight: 700 }}>Make an offer</button>
          <span role="status" aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{cart && cart.has(lot.id) ? 'Added to your cart' : ''}</span>
        </div>}
        {offerOpen && acceptsOffers(item) ? <OfferModal lot={item} priceCents={unitCents} variantLabel={chosen ? variantLabel(vDims, chosen) : ''} onClose={() => setOfferOpen(false)} onSend={(amt, extra) => onOffer ? onOffer(lot.id, amt, { ...(chosen ? { variantId: chosen.id } : {}), ...(extra || {}) }) : false} /> : null}
        </>
      ) : active && !lot.seller_is_demo && !lot.seller_away ? (
        <div className="bid-panel" style={{ marginBottom: 8 }}>
          <BidNotice lot={lot} user={user} />
          <div style={{ fontSize: 12, color: '#5C4A3A', marginBottom: 6 }}>
            Enter your maximum. We'll bid the minimum needed, up to that amount. Min bid {money(item.min_bid || item.current_bid)}.
            {item.my_max ? ' Your max: ' + money(item.my_max) + '.' : ''}
            {' '}<a href={BIDDING_HELP} style={{ color: '#5C4A3A' }}>How bidding works</a>
          </div>
          <div className="bid-quick" style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
            {[0, 1, 2].map((n) => {
              const inc = item.bid_increment || 100
              const minB = item.min_bid || ((item.current_bid || 0) + inc)
              const cents = minB + n * inc
              return (
                <button key={n} type="button" className="bid-quick-btn" onClick={() => onBid(lot.id, (cents / 100).toFixed(2))} style={{ flex: 1, minHeight: 40, padding: '8px 10px', background: '#fff', color: '#111', border: '1px solid #D7C0A6', borderRadius: 12, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                  +{n + 1} · {money(cents)}
                </button>
              )
            })}
          </div>
          <button type="button" onClick={() => { onBid(lot.id, amount); setAmount('') }} style={{ width: '100%', marginBottom: 8, padding: '14px 16px', minHeight: 44, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600 }}>Set max bid</button>
          {item.buy_now_available && Number(item.buy_now_cents) > 0 && !(user && user.id === lot.seller_id) && onBuyItNow ? <BuyItNow lot={item} onBuy={onBuyItNow} /> : null}
        </div>
      ) : null)}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {active && !reservedOut && !lot.seller_is_demo && !lot.seller_away && lot.listing_type !== 'fixed' && <input type="number" step="0.01" aria-label="Your max bid" placeholder="Your max bid" value={amount} onChange={e => setAmount(e.target.value)} style={{ flex: 1, minWidth: 80, minHeight: 44, padding: '12px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16 }} />}
        <ShareButton title={lot.title ? lot.title + ' on Lot-ly' : 'Lot-ly'} text={lot.title || ''} url={SITE_ORIGIN + itemPath(lot)} />
        <button onClick={() => onMessage && onMessage(lot)} style={{ padding: '12px 16px', minHeight: 44, background: '#fff', color: '#111', border: '1px solid #ddd', borderRadius: 10, fontSize: 14 }}>Message seller</button>
        {onReport && <button onClick={() => onReport({ type: 'listing', lot })} style={{ padding: '12px 16px', minHeight: 44, background: '#fff', color: '#666', border: '1px solid #ddd', borderRadius: 10, fontSize: 14 }}>Report</button>}
      </div>
      <ListingInformBlock lot={lot} user={user} onNeedAuth={onNeedAuth} />
    </div>
  )

  const historyBlock = item.listing_type !== 'fixed' && (bidHistory.length > 0 || Number(item.bid_count) > 0) ? (
    <section className="bid-history" style={{ margin: '0 0 16px' }} aria-labelledby="bid-history-heading">
      <div id="bid-history-heading" style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Bid history{item.bid_count ? ' · ' + item.bid_count : ''}</div>
      {bidHistory.length === 0 ? <div style={{ fontSize: 13, color: '#6b6b6b' }}>No bids yet.</div> : (
        <div style={{ border: '1px solid #eee', borderRadius: 12, overflow: 'hidden' }}>
          {bidHistory.map((b, i) => (
            <div key={b.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 12, padding: '10px 12px', fontSize: 13, borderTop: i ? '1px solid #f0f0f0' : 'none', background: b.is_you ? '#FBF6EE' : (i % 2 ? '#fafafa' : '#fff') }}>
              <span style={{ fontWeight: b.is_you ? 700 : 500, display: 'flex', flexWrap: 'wrap', gap: '4px 8px', alignItems: 'center', minWidth: 0 }}>{b.display_name}{b.buyer_record ? <BuyerChip record={b.buyer_record} /> : null}</span>
              <span style={{ color: '#5C4A3A', whiteSpace: 'nowrap' }}>{money(b.amount)} · {new Date(b.created_at * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  ) : null

  const rails = (
    <div className="item-rails" style={{ marginTop: desktop ? 28 : 20, paddingTop: 8, borderTop: '1px solid #eee', minHeight: 220 }}>
      <SoldSimilar lot={lot} onOpen={(l) => onOpen && onOpen(l)} />
      <LotRail title="Similar items" lots={(similar || []).filter(l => l.id !== lot.id && !(moreFromSellerSlot && (moreFromSeller || []).some(m => m.id === l.id)))} onOpen={(l) => onOpen && onOpen(l)} />
      {moreFromSellerSlot || <LotRail title="More from this seller" lots={(moreFromSeller || []).filter(l => l.id !== lot.id)} onOpen={(l) => onOpen && onOpen(l)} />}
    </div>
  )

  const buyBox = (
    <div className="item-price-block" style={{ minHeight: desktop ? 360 : 280 }}>
      {titleBlock}
      {priceBlock}
      {actions}
    </div>
  )
  const questionsBlock = lot && lot.id ? <ListingQuestions lot={lot} user={user} onNeedAuth={onNeedAuth} onReport={onReport} /> : null
  const infoColumn = desktop ? (
    <div style={{ flex: '1 1 46%', minWidth: 0, padding: '4px 4px 24px 8px' }}>
      {buyBox}
      {descriptionBlock}
      {detailsBlock}
      {questionsBlock}
      {historyBlock}
      {sellerCard}
    </div>
  ) : (
    <div style={{ padding: '16px 16px calc(24px + env(safe-area-inset-bottom, 0px))' }}>
      {buyBox}
      {descriptionBlock}
      {detailsBlock}
      {questionsBlock}
      {historyBlock}
      {sellerCard}
    </div>
  )

  return (
    <>
    {!desktop && typeof document !== 'undefined' && createPortal(
      <div data-item-boot-controls="1">
        <button type="button" onClick={onClose} aria-label="Close" style={{ position: 'fixed', top: 12, right: 12, zIndex: 302, background: 'rgba(0,0,0,0.5)', color: '#fff', border: 'none', borderRadius: '50%', width: 44, height: 44, fontSize: 22, cursor: 'pointer' }}>×</button>
        <button type="button" onClick={() => onWatch && onWatch(lot.id)} aria-label={watched ? 'Unfavorite' : 'Favorite'} style={{ position: 'fixed', top: 12, left: 12, zIndex: 302, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 44, height: 44, fontSize: 18, cursor: 'pointer' }}>{watched ? '♥' : '♡'}</button>
        {photoCount > 1 ? <>
          <button type="button" onClick={prev} aria-label="Previous photo" style={{ position: 'fixed', left: 10, top: 160, transform: 'translateY(-50%)', zIndex: 302, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 44, height: 44, fontSize: 22, cursor: 'pointer' }}>‹</button>
          <button type="button" onClick={next} aria-label="Next photo" style={{ position: 'fixed', right: 10, top: 160, transform: 'translateY(-50%)', zIndex: 302, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 44, height: 44, fontSize: 22, cursor: 'pointer' }}>›</button>
        </> : null}
      </div>,
      document.body
    )}
    {zoomOpen && list.length > 0 && <Suspense fallback={null}><PhotoZoom48 imageKeys={lot.image_keys} index={idx} onIndex={setIdx} onClose={() => setZoomOpen(false)} title={lot.title} wide={desktop} /></Suspense>}
    <div ref={overlayRef} className="lot-detail-overlay" role="dialog" aria-modal="true" aria-label={lot.title || 'Listing'} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 300, display: 'flex', alignItems: narrow ? 'stretch' : 'flex-start', justifyContent: 'center', padding: narrow ? 0 : 16, overflow: 'hidden' }} onClick={onClose} onWheel={e => { if (e.target === e.currentTarget) e.preventDefault() }}>
      <div className="lot-detail-panel" style={{ background: '#fff', borderRadius: narrow ? 0 : 20, maxWidth: desktop ? 1120 : 560, width: '100%', maxHeight: narrow ? '100dvh' : 'min(94vh, calc(100dvh - 24px))', height: narrow ? '100dvh' : 'min(94vh, calc(100dvh - 24px))', display: 'flex', flexDirection: 'column', overflow: 'hidden', overscrollBehavior: 'contain' }} onClick={e => e.stopPropagation()}>
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
          <div style={{ display: 'flex', flexDirection: desktop ? 'row' : 'column', alignItems: 'flex-start', gap: desktop ? 28 : 0, padding: desktop ? 24 : 0 }}>
            <div style={{ flex: desktop ? '1 1 48%' : 'none', width: desktop ? '48%' : '100%', position: desktop ? 'sticky' : 'static', top: 0 }}>
              {photoStage}
              {thumbs}
            </div>
            {infoColumn}
          </div>
          <div style={{ padding: desktop ? '0 24px 28px' : '0 16px 28px' }}>{rails}</div>
        </div>
      </div>
    </div>
    </>
  )
}


export function BidStateBadge({ lot }) {
  if (!lot || lot.listing_type === 'fixed' || !lot.my_bid_state) return null
  const winning = lot.my_bid_state === 'winning'
  return <span className={'lot-badge ' + (winning ? 'is-winning' : 'is-outbid')}>{winning ? "You're winning" : 'Outbid'}</span>
}

export function LotCard({ lot, onClick, watched, onWatch, canRelist, onRelist, pick, priority }) {
  const imgSrc = lotImageSrc(lot.image_keys, 0, { w: 400 })
  const isFixed = lot.listing_type === 'fixed'
  return (
    <div className="lot-card" style={{ background: '#fff', border: pick && pick.selected ? '2px solid #111' : '1px solid #eee', borderRadius: 12, overflow: 'hidden', cursor: 'pointer', opacity: pick && !pick.selectable ? 0.45 : 1, minWidth: 0, maxWidth: '100%', width: '100%', boxSizing: 'border-box', display: 'flex', flexDirection: 'column' }}>
      <div className="lot-photo" style={{ aspectRatio: String(lotCardAspect(lot)), background: '#f0ebe6', position: 'relative', overflow: 'hidden', flexShrink: 0 }}>
        <LotPicture keys={lot.image_keys} lot={lot} alt={lotPhotoAlt(lot, 0)} sizes={CARD_SIZES} priority={priority} />
        {lot.status === 'sold'
          ? <div className="lot-badge is-sold" style={{ position: 'absolute', top: 8, left: 8, background: '#5C4A3A', color: '#fff', fontSize: 10, fontWeight: 600, padding: '3px 8px', borderRadius: 10 }}>Sold</div>
          : isFixed
          ? <div className="lot-badge is-buynow" style={{ position: 'absolute', top: 8, left: 8, background: '#111', color: '#fff', fontSize: 10, fontWeight: 600, padding: '3px 8px', borderRadius: 10 }}>Buy now</div>
          : <div className="lot-badge is-auction" style={{ position: 'absolute', top: 8, left: 8, background: '#111', color: '#fff', fontSize: 10, fontWeight: 600, padding: '3px 8px', borderRadius: 10 }}>{lot.buy_now_available && Number(lot.buy_now_cents) > 0 ? 'Auction · Buy It Now' : 'Auction'}</div>}
        {lot.my_bid_state ? <div style={{ position: 'absolute', top: 36, left: 8 }}><BidStateBadge lot={lot} /></div> : null}
        {lotImageList(lot.image_keys).length > 1 && <div style={{ position: 'absolute', bottom: 8, right: 8, background: 'rgba(0,0,0,0.55)', color: '#fff', fontSize: 10, fontWeight: 600, padding: '3px 8px', borderRadius: 10 }}>📷 {lotImageList(lot.image_keys).length}</div>}
        {!!lot.seller_away && <div style={{ position: 'absolute', bottom: 8, left: 8, background: '#f3effb', color: '#5b4a8a', fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 10 }}>Seller away</div>}
        {pick && pick.selectable && <div style={{ position: 'absolute', top: 36, left: 8, width: 22, height: 22, borderRadius: 6, background: pick.selected ? '#111' : 'rgba(255,255,255,0.92)', color: '#fff', border: '2px solid #111', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700 }}>{pick.selected ? '✓' : ''}</div>}
        {!!lot.seller_is_demo && <div className="badge-demo" style={{ position: 'absolute', top: 8, left: 88, background: '#efe6d0', color: '#6a5416', fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 10 }}>Demo</div>}
        <button type="button" className={'watch-btn' + (watched ? ' is-on' : '') + (Number(lot.favorite_count) > 0 ? ' has-count' : '')} onClick={e => { e.preventDefault(); e.stopPropagation(); onWatch(lot.id) }} aria-label={watched ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={!!watched}>
          <HeartIcon on={watched} />{Number(lot.favorite_count) > 0 ? <span className="watch-count">{lot.favorite_count}</span> : null}
        </button>
      </div>
      <div style={{ padding: '10px 10px 12px', display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 }}>
        <div className="lot-title" style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3, minHeight: '2.6em', overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}><a href={itemPath(lot)} className="lot-card-open" onClick={(e) => { e.preventDefault(); onClick && onClick(e) }}>{lot.title}</a></div>
        <div className="lot-meta" style={{ fontSize: 11, color: '#5C4A3A', marginTop: 3, minHeight: '1.2em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {[lot.brand, lot.size, Array.isArray(lot.variant_dims) && lot.variant_dims.length ? 'More ' + lot.variant_dims.map((d) => d.toLowerCase()).join(' & ') + ' options' : '', lot.condition && conditionLabel(lot.condition)].filter(Boolean).join(' · ')}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, alignItems: 'flex-end', gap: 6, flexWrap: 'wrap' }}>
          {lot.price_from && lot.status === 'active'
            ? <div style={{ display: 'flex', alignItems: 'baseline', gap: 3 }}><span style={{ fontSize: 11, color: '#5C4A3A' }}>from</span><PriceView lot={lot.on_sale && lot.sale_price_from ? { ...lot, current_bid: lot.price_from, sale_price: lot.sale_price_from, original_price: lot.price_from } : { ...lot, current_bid: lot.price_from, previous_price: null, on_sale: false }} compact /></div>
            : <PriceView lot={lot} compact />}
          {lot.sold_out ? <div className="lot-sold-out" style={{ fontSize: 11, fontWeight: 700, color: '#7A3B16', whiteSpace: 'nowrap', flexShrink: 0 }}>Sold out</div> : lot.reserved && lot.status === 'active' ? <div className="lot-reserved" style={{ fontSize: 11, fontWeight: 700, color: '#7A3B16', whiteSpace: 'nowrap', flexShrink: 0 }}>Reserved</div> : lot.status === 'sold' ? <div style={{ fontSize: 11, color: '#6b6b6b', whiteSpace: 'nowrap', flexShrink: 0 }}>{isFixed ? 'Bought' : 'Won'}</div> : isFixed ? <div style={{ fontSize: 11, color: '#6b6b6b', whiteSpace: 'nowrap', flexShrink: 0 }}>Buy now</div> : <div style={{ fontSize: 11, color: '#a67c52', whiteSpace: 'nowrap' }}><Countdown endsAt={lot.ends_at} /></div>}
        </div>
        <div className="lot-seller" style={{ fontSize: 11, color: '#5C4A3A', marginTop: 4 }}>{lot.seller_name || 'Seller'}{lot.seller_is_demo ? ' · Demo seller' : ''}{lot.seller_rating_count > 0 ? ` · ★${Number(lot.seller_rating_avg).toFixed(1)}` : ''}{lot.bid_count > 0 ? ` · ${lot.bid_count} bid${lot.bid_count > 1 ? 's' : ''}` : ''}{lot.status && lot.status !== 'active' ? ' · ' + lot.status : ''}</div>
        <div className="lot-flag" style={{ fontSize: 11, marginTop: 3, height: 16, lineHeight: '16px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#5C4A3A' }}>
          {isSpotlit(lot) ? <><SpotlightTag lot={lot} />{acceptsOffers(lot) || (isFixed && parseTiers(lot.seller_bundle_tiers).length > 0 && !lot.seller_is_demo) ? ' · ' : ''}</> : null}
          {acceptsOffers(lot) ? <span className="lot-offers-tag" style={{ color: '#9E3B12', fontWeight: 600, fontFamily: 'var(--font-body, inherit)' }}>Offers welcome</span> : null}
          {isFixed && parseTiers(lot.seller_bundle_tiers).length > 0 && !lot.seller_is_demo ? <span className="lot-bundle-flag">{acceptsOffers(lot) ? ' · ' : ''}Bundle discount</span> : null}
        </div>
        {lot.feed_explain && lot.feed_explain.reasons && lot.feed_explain.reasons.length > 0 && (
          <div className="feed-explain">{lot.feed_explain.reasons.join(' · ')}</div>
        )}
        {canRelist && (
          <button type="button" className="relist-btn" onClick={e => { e.preventDefault(); e.stopPropagation(); onRelist && onRelist(lot) }} style={{ marginTop: 8, width: '100%', padding: '8px 10px', background: '#111', color: '#fff', border: 'none', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer', position: 'relative', zIndex: 2 }}>Relist</button>
        )}
      </div>
    </div>
  )
}


export function ReportModal({ target, onClose, onDone }) {
  useLockBody()
  const [reason, setReason] = useState('spam')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    setBusy(true); setError('')
    const body = { reason, note, subject_type: target.type }
    if (target.type === 'listing') body.lot_id = target.lot.id
    else if (target.type === 'listing_question') body.subject_id = target.subject_id || (target.question && target.question.id)
    else body.user_id = (target.user && target.user.id) || target.user_id
    const res = await apiFetch('/api/reports', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body) })
    const d = await res.json()
    setBusy(false)
    if (d.error) { setError(d.error); return }
    onDone(d)
  }
  const label = target.type === 'listing' ? (target.lot && target.lot.title)
    : target.type === 'listing_question' ? ((target.question && target.question.question) || 'this question')
    : (target.user && (target.user.name || 'this user'))
  const kind = target.type === 'listing' ? 'listing' : target.type === 'listing_question' ? 'question' : 'user'
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 20, maxWidth: 400, width: '100%', padding: 24 }} onClick={e => e.stopPropagation()}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Report {kind}</div>
        <div style={{ fontSize: 13, color: '#666', marginBottom: 12 }}>{label}</div>
        <select value={reason} onChange={e => setReason(e.target.value)} style={{ width: '100%', padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14, marginBottom: 8 }}>
          {REPORT_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="Add a note (optional)" style={{ width: '100%', padding: 10, border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box' }} />
        {error && <div style={{ color: '#c00', fontSize: 13, marginTop: 6 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button type="button" onClick={onClose} style={{ flex: 1, padding: 12, borderRadius: 10, border: '1px solid #ddd', background: '#fff' }}>Cancel</button>
          <button type="button" disabled={busy} onClick={submit} style={{ flex: 1, padding: 12, borderRadius: 10, border: 'none', background: '#111', color: '#fff', fontWeight: 600 }}>{busy ? 'Sending…' : 'Submit report'}</button>
        </div>
      </div>
    </div>
  )
}

export function lotThumb(keys) {
  return lotImageSrc(keys, 0, { w: 200 })
}

export function timeAgo(ts) {
  if (!ts) return ''
  const diff = Math.floor(Date.now() / 1000) - ts
  if (diff < 60) return 'now'
  if (diff < 3600) return Math.floor(diff / 60) + 'm'
  if (diff < 86400) return Math.floor(diff / 3600) + 'h'
  if (diff < 7 * 86400) return Math.floor(diff / 86400) + 'd'
  return new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export const NOTIF_PREF_LABELS = {
  offer_received: 'New offers',
  offer_accepted: 'Offers accepted',
  offer_declined: 'Offers declined',
  offer_countered: 'Offers countered',
  offer_withdrawn: 'Offers withdrawn',
  item_sold: 'Item sold',
  order_shipped: 'Order shipped',
  order_delivered: 'Order delivered',
  order_confirmed: 'Order confirmed',
  auction_won: 'Auction won',
  auction_outbid: 'Outbid',
  auction_ended: 'Auction ended',
  auction_winning: "You're winning",
  auction_ending_soon: 'Auction ending soon',
  auction_lost: 'Auction lost',
  watched_auction_ended: 'Watched auction ended early',
  new_message: 'New messages',
  claim_opened: 'Claims opened',
  claim_updated: 'Claim updates',
  claim_resolved: 'Claims resolved',
  review_received: 'Reviews received',
  item_reserved: 'Items reserved for you',
  reservation_ended: 'Reservations ended',
  reservation_released: 'Reservations released',
  listing_live: 'Scheduled listings live',
  new_follower: 'New followers',
  checkout_needed: 'Checkout needed',
  offer_expired: 'Expired offers',
  saved_search_match: 'Saved search matches',
  followed_seller_listing: 'New listings from shops you follow',
  seller_back: 'Shops you follow coming back from time away',
  review_reply: 'Seller replies to your reviews',
  question_asked: 'Questions on your listings',
  question_answered: 'Answers to your questions',
  price_drop: 'Price drops',
  late_shipment: 'Late shipment reminders',
  order_picked_up: 'Pickup updates',
  return_requested: 'Return requests',
  return_accepted: 'Returns accepted',
  return_declined: 'Returns declined',
  return_shipped: 'Return shipments',
  return_received: 'Returns received',
  return_refunded: 'Return refunds',
  return_escalated: 'Returns escalated',
  order_cancelled: 'Order cancellations',
  order_cancel_requested: 'Cancellation requests',
  order_cancel_declined: 'Cancellation requests declined',
  support_reply: 'Support replies',
  safety_warning: 'Safety notices',
}

export function NotificationList({ items, loaded, onOpen, empty = 'No notifications yet' }) {
  if (loaded && (!items || items.length === 0)) return <div style={{ color: '#5C4A3A', fontSize: 14, padding: '8px 2px' }}>{empty}</div>
  const groups = groupNotifications(items)
  return (
    <div>
      {groups.map((g) => (
        <section key={g.key} aria-label={g.label} style={{ marginBottom: 10 }}>
          <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.3, color: '#5C4A3A', textTransform: 'uppercase', padding: '4px 2px 6px' }}>{g.label}</div>
          {g.items.map((n) => (
            <button
              type="button"
              key={n.id}
              onClick={() => onOpen && onOpen(n)}
              style={{ display: 'block', width: '100%', textAlign: 'left', background: n.read_at ? '#fff' : '#f6f3ee', borderRadius: 12, padding: 12, marginBottom: 8, border: '1px solid #E0CDB6', cursor: 'pointer', font: 'inherit', color: 'inherit' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ fontSize: 14, fontWeight: n.read_at ? 500 : 700 }}>{n.title}</div>
                <div style={{ fontSize: 11, color: '#5C4A3A', flexShrink: 0 }}>{timeAgo(n.created_at)}</div>
              </div>
              {n.category_label ? <div style={{ fontSize: 11, color: '#5C4A3A', marginTop: 2 }}>{n.category_label}</div> : null}
              {n.body ? <div style={{ fontSize: 13, color: '#3F2A1D', marginTop: 4, lineHeight: 1.4 }}>{n.body}</div> : null}
            </button>
          ))}
        </section>
      ))}
    </div>
  )
}

export function NotificationBell({ unread, items, loaded, onToggle, open, onOpen, onSeeAll, onMarkAll }) {
  const ref = useRef(null)
  useFocusTrap(open, ref, { onEscape: () => onToggle(false) })
  useEffect(() => {
    if (!open) return
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) onToggle(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open, onToggle])
  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" className={'hdr-icon hdr-bell' + (open ? ' is-active' : '')} title="Notifications" aria-label={label} aria-expanded={open} aria-haspopup="dialog" onClick={() => onToggle(!open)}>
        {Icons.bell}
        {unread > 0 && <span className="hdr-badge" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div role="dialog" aria-modal="true" aria-label="Notifications" style={{ position: 'absolute', right: 0, top: '100%', marginTop: 8, width: 340, maxWidth: 'calc(100vw - 24px)', background: '#fff', color: '#22180F', borderRadius: 14, border: '1px solid #E0CDB6', boxShadow: '0 12px 40px rgba(34,24,15,0.25)', zIndex: 80, overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid #E0CDB6' }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Notifications</div>
            {unread > 0 && <button type="button" onClick={onMarkAll} style={{ background: 'none', border: 'none', color: '#5C4A3A', fontSize: 12, cursor: 'pointer', fontWeight: 600, minHeight: 36 }}>Mark all read</button>}
          </div>
          <div style={{ maxHeight: 360, overflowY: 'auto', padding: 10 }}>
            <NotificationList items={items} loaded={loaded} onOpen={onOpen} empty="You're all caught up." />
          </div>
          <button type="button" onClick={onSeeAll} style={{ display: 'block', width: '100%', padding: '10px 14px', border: 'none', borderTop: '1px solid #E0CDB6', background: '#fff', fontSize: 13, fontWeight: 600, textAlign: 'center', cursor: 'pointer', color: '#22180F' }}>See all</button>
        </div>
      )}
    </div>
  )
}

export const money = (c, d = 2) => '$' + ((c || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })

export function priceDropActive(lot) {
  if (!lot) return false
  const t = Number(lot.price_dropped_at) || 0
  const prev = Number(lot.previous_price) || 0
  const cur = Number(lot.current_bid) || 0
  return t > 0 && prev > cur && (Math.floor(Date.now() / 1000) - t) < 7 * 86400
}
export function saleActive(lot) {
  if (!lot || !lot.on_sale) return false
  const ends = Number(lot.sale_ends_at) || 0
  const price = Number(lot.sale_price) || 0
  const orig = Number(lot.original_price) || Number(lot.current_bid) || 0
  return ends > Math.floor(Date.now() / 1000) && price > 0 && price < orig
}
export function PriceView({ lot, compact }) {
  if (!lot) return null
  if (lot.status === 'sold' && lot.sold_at) {
    const sp = lot.sold_price || lot.current_bid || 0
    return (
      <div>
        <div style={{ fontSize: 10, fontWeight: 700, color: '#5C4A3A', background: '#efe6d0', display: 'inline-block', padding: '1px 6px', borderRadius: 8, marginBottom: 3 }}>Sold {soldDateLabel(lot.sold_at)}</div>
        <div><span className="price-view" style={{ fontSize: compact ? 15 : 26, fontWeight: 700 }}>{compact ? '$' + Math.round(sp / 100) : money(sp)}</span></div>
      </div>
    )
  }
  const onSale = saleActive(lot)
  const dropped = !onSale && priceDropActive(lot)
  const curCents = onSale ? lot.sale_price : lot.current_bid
  const oldCents = onSale ? (lot.original_price || lot.current_bid) : lot.previous_price
  const cur = compact ? '$' + Math.round((curCents || 0) / 100) : money(curCents)
  const old = compact ? '$' + Math.round((oldCents || 0) / 100) : money(oldCents)
  const tag = onSale ? saleTagLabel(lot) : (dropped ? 'Price dropped' : null)
  return (
    <div>
      {tag && <div className={onSale ? 'sale-tag' : ''} style={{ fontSize: 10, fontWeight: 700, color: '#9a3412', background: '#ffedd5', display: 'inline-block', padding: '1px 6px', borderRadius: 8, marginBottom: 3 }}>{tag}</div>}
      <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
        {(onSale || dropped) && <span className="sale-was" style={{ fontSize: compact ? 12 : 16, color: '#999', textDecoration: 'line-through', fontWeight: 500 }}>{old}</span>}
        <span className="price-view" style={{ fontSize: compact ? 15 : 26, fontWeight: 700 }}>{cur}</span>
      </div>
    </div>
  )
}

export function SaveSearchButton({ filters, searches, signedIn, onSave, onNeedAuth }) {
  const [busy, setBusy] = useState(false)
  const [justSaved, setJustSaved] = useState(false)
  useEffect(() => { setJustSaved(false) }, [filters && filters.q, filters && filters.category, filters && filters.type, filters && filters.brand, filters && filters.color, filters && filters.material, filters && filters.condition, filters && filters.size, filters && filters.min_price, filters && filters.max_price])
  const match = matchingSavedSearch(filters, searches) || (justSaved ? { id: 'local' } : null)
  if (match) {
    return <button type="button" className="save-search-btn is-saved" disabled>Saved</button>
  }
  return (
    <button
      type="button"
      className="save-search-btn"
      disabled={busy}
      onClick={async () => {
        if (!signedIn) { if (onNeedAuth) onNeedAuth(); return }
        setBusy(true)
        const ok = await onSave(defaultSearchName(filters), filters)
        setBusy(false)
        if (ok !== false) setJustSaved(true)
      }}
    >
      {busy ? 'Saving…' : 'Save search'}
    </button>
  )
}

export function defaultSearchName(f) {
  const bits = []
  if (f && f.q) bits.push(f.q)
  if (f && f.category && f.category !== 'All') bits.push(f.category)
  if (f && f.brand) bits.push(splitFilter(f.brand).join(', '))
  if (f && f.color) bits.push(splitFilter(f.color).join(', '))
  if (f && f.material) bits.push(splitFilter(f.material).join(', '))
  if (f && f.size) bits.push('Size ' + splitFilter(f.size).join(', '))
  if (f && f.type === 'fixed') bits.push('Buy now')
  if (f && f.type === 'sold') bits.push('Sold')
  if (f && f.type === 'auction') bits.push('Auction')
  if (f && f.condition) bits.push(splitFilter(f.condition).map((c) => conditionLabel(c) || String(c).replace(/[-_]/g, ' ')).join(', '))
  if (f && (f.min_price || f.max_price)) {
    const a = f.min_price ? '$' + Math.round(Number(f.min_price) / 100) : ''
    const b = f.max_price ? '$' + Math.round(Number(f.max_price) / 100) : ''
    bits.push(a && b ? a + '–' + b : a ? 'From ' + a : 'Up to ' + b)
  }
  return bits.join(' · ') || 'Saved search'
}
export function StatTile({ label, value, sub, onClick, accent }) {
  return (
    <div onClick={onClick} style={{ background: '#fff', borderRadius: 10, padding: 12, border: '1px solid ' + (accent || '#eee'), cursor: onClick ? 'pointer' : 'default' }}>
      <div style={{ fontSize: 11, color: '#6b6b6b' }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700 }}>{value}</div>
      {sub ? <div style={{ fontSize: 11, color: '#6b6b6b', marginTop: 2 }}>{sub}</div> : null}
    </div>
  )
}

export function offerTimeLeft(expiresAt) {
  if (!expiresAt) return ''
  const sec = expiresAt - Math.floor(Date.now() / 1000)
  if (sec <= 0) return 'Expired'
  if (sec < 3600) return Math.max(1, Math.floor(sec / 60)) + 'm left'
  if (sec < 86400) return Math.floor(sec / 3600) + 'h left'
  return Math.floor(sec / 86400) + 'd left'
}
export function groupOfferChains(offers) {
  const map = new Map()
  for (const o of offers || []) {
    const k = o.chain_id || o.id
    if (!map.has(k)) map.set(k, [])
    map.get(k).push(o)
  }
  const chains = [...map.values()].map(rows => rows.slice().sort((a, b) => (a.round || 1) - (b.round || 1) || (a.created_at || 0) - (b.created_at || 0)))
  chains.sort((a, b) => (b[b.length - 1].created_at || 0) - (a[a.length - 1].created_at || 0))
  return chains
}


// Feature 38: "Similar sold items" strip on the item page. Renders nothing when there is nothing comparable.
// Feature 40: the same response also carries the owner's chart data and price nudge, so the page makes one request.
const soldSimilarCache = new Map()
export const forgetSoldSimilar = (id) => { soldSimilarCache.delete(id) }
export function useSoldSimilar(id) {
  const [data, setData] = useState(() => (id ? soldSimilarCache.get(id) || null : null))
  const [tick, setTick] = useState(0)
  const fresh = useRef(false)
  useEffect(() => {
    if (!id) { setData(null); return }
    const hit = soldSimilarCache.get(id)
    if (hit) { setData(hit); return }
    setData(null)
    let cancelled = false
    const q = fresh.current ? '?fresh=1' : '' // only after the owner changed the price; everyone else shares the cached copy
    fresh.current = false
    apiFetch('/api/lots/' + encodeURIComponent(id) + '/sold-similar' + q).then(r => r.json()).then(d => {
      if (cancelled || !d || d.error) return
      soldSimilarCache.set(id, d)
      setData(d)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [id, tick])
  return [data, () => { forgetSoldSimilar(id); fresh.current = true; setTick(t => t + 1) }]
}

export function SoldSimilar({ lot, onOpen }) {
  const [data] = useSoldSimilar(lot && lot.id)
  if (!data || !data.items || !data.items.length) return null
  const sm = data.summary
  const subtitle = sm ? `Median ${money(sm.median)} across ${sm.n} recent ${sm.n === 1 ? 'sale' : 'sales'}${sm.n >= 3 ? ` (typically ${money(sm.low)}–${money(sm.high)})` : ''}` : undefined
  const lots = data.items.map(i => ({ ...i, status: 'sold' }))
  return <LotRail title="Similar sold items" subtitle={subtitle} sold lots={lots} onOpen={onOpen} />
}

// Feature 40: a small scatter of similar sold prices over time. The SVG is decoration for sighted readers; screen readers
// get the summary sentence and a real table (visually hidden until "Show as table" is pressed).
let chartSeq = 0
export function SoldPriceChart({ points, marker, markerLabel = 'Your price', compact, title = 'What similar items sold for' }) {
  const [uid] = useState(() => 'sc' + (++chartSeq))
  const [showTable, setShowTable] = useState(false)
  const chart = buildChart(points, { width: 320, height: compact ? 140 : 168, marker })
  if (!chart) return null
  const ink = '#2A1C12', muted = '#5C4A3A', accent = '#9E3B12', dot = '#1C4A32'
  const sorted = [...points].sort((a, b) => b.t - a.t)
  return (
    <figure className="sold-chart" style={{ margin: 0 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: ink, marginBottom: 4 }} id={uid + '-h'}>{title}</div>
      <p style={{ fontSize: 12, color: muted, margin: '0 0 6px' }} id={uid + '-s'}>{chart.summary}{chart.marker ? ` ${markerLabel}: ${money(chart.marker)}.` : ''}</p>
      <svg viewBox={`0 0 ${chart.width} ${chart.height}`} aria-hidden="true" focusable="false" style={{ width: '100%', height: 'auto', display: 'block', maxWidth: 440 }}>
        {chart.yTicks.map((t, i) => (
          <g key={i}>
            <line x1={chart.plot.x} x2={chart.plot.x + chart.plot.w} y1={t.y} y2={t.y} stroke="#E0CDB6" strokeWidth="1" />
            <text x={chart.plot.x - 6} y={t.y + 3} fontSize="9" fill={muted} textAnchor="end">{t.label}</text>
          </g>
        ))}
        <line x1={chart.plot.x} x2={chart.plot.x + chart.plot.w} y1={chart.medianY} y2={chart.medianY} stroke={dot} strokeWidth="1.5" strokeDasharray="4 3" />
        <text x={chart.plot.x + chart.plot.w} y={chart.medianY - 4} fontSize="9" fill={dot} textAnchor="end">typical {money(chart.median, 0)}</text>
        {chart.markerY != null ? (
          <g>
            <line x1={chart.plot.x} x2={chart.plot.x + chart.plot.w} y1={chart.markerY} y2={chart.markerY} stroke={accent} strokeWidth="1.5" />
            <text x={chart.plot.x + 2} y={chart.markerY - 4} fontSize="9" fontWeight="700" fill={accent}>{markerLabel} {money(chart.marker, 0)}</text>
          </g>
        ) : null}
        {chart.dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r="4" fill={dot} fillOpacity="0.8" stroke="#FBF6EE" strokeWidth="1" />)}
        {chart.xTicks.map((t, i) => <text key={i} x={t.x} y={chart.height - 8} fontSize="9" fill={muted} textAnchor={t.anchor}>{t.label}</text>)}
      </svg>
      <button type="button" aria-pressed={showTable} onClick={() => setShowTable(v => !v)} style={{ marginTop: 6, padding: '6px 10px', minHeight: 32, background: 'transparent', border: '1px solid #D7C0A6', borderRadius: 8, fontSize: 12, color: ink, cursor: 'pointer', fontFamily: 'inherit' }}>{showTable ? 'Hide table' : 'Show as table'}</button>
      <table className={showTable ? undefined : 'sr-only'} style={showTable ? { marginTop: 6, width: '100%', maxWidth: 440, fontSize: 12, borderCollapse: 'collapse', color: ink } : undefined} aria-describedby={uid + '-s'}>
        <caption style={showTable ? { textAlign: 'left', fontSize: 12, color: muted, paddingBottom: 4 } : undefined}>Sold prices of similar items, newest first</caption>
        <thead><tr><th scope="col" style={{ textAlign: 'left', padding: '3px 6px', borderBottom: '1px solid #E0CDB6' }}>Sold on</th><th scope="col" style={{ textAlign: 'right', padding: '3px 6px', borderBottom: '1px solid #E0CDB6' }}>Price</th></tr></thead>
        <tbody>{sorted.map((p, i) => <tr key={i}><td style={{ padding: '3px 6px' }}>{shortDate(p.t)}</td><td style={{ padding: '3px 6px', textAlign: 'right' }}>{money(p.p)}</td></tr>)}</tbody>
      </table>
    </figure>
  )
}

// Feature 40: "Price above market" nudge with a one-click "Lower to $X" (the normal price-drop flow, so watchers are told).
export function PriceNudgeCard({ nudge, title, onLower, onOpen, thumb }) {
  const [busy, setBusy] = useState(false)
  if (!nudge) return null
  const dollars = (c) => money(c, c % 100 === 0 ? 0 : 2)
  const basis = nudge.source === 'sold' ? `${nudge.n} recent ${nudge.n === 1 ? 'sale' : 'sales'}` : `${nudge.n} similar active ${nudge.n === 1 ? 'listing' : 'listings'}`
  return (
    <div className="price-nudge" role="region" aria-label={'Price above market' + (title ? ': ' + title : '')} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '10px 12px', background: '#FFF4E6', border: '1px solid #E8C79A', borderRadius: 12, color: '#2A1C12', fontSize: 13 }}>
      {thumb ? <img src={thumb} alt="" onClick={onOpen} style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover', background: '#f0ebe6', cursor: onOpen ? 'pointer' : 'default', flexShrink: 0 }} loading="lazy" decoding="async" /> : null}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontWeight: 700 }}>{title ? <span onClick={onOpen} style={{ cursor: onOpen ? 'pointer' : 'default' }}>{title}</span> : 'Price above market'}</div>
        <div style={{ fontSize: 12, color: '#5C4A3A', marginTop: 2, lineHeight: 1.45 }}>
          {title ? 'Priced above market. ' : ''}Yours is {dollars(nudge.price)}, {nudge.over_pct}% above the typical {dollars(nudge.mid)}. Similar items go for {dollars(nudge.low)}–{dollars(nudge.high)} (based on {basis}).
        </div>
        <button type="button" disabled={busy} onClick={async () => { setBusy(true); try { await onLower(nudge.suggested) } finally { setBusy(false) } }}
          style={{ marginTop: 8, padding: '8px 14px', minHeight: 40, background: '#9E3B12', color: '#FFF8F2', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1, fontFamily: 'inherit' }}>
          {busy ? 'Lowering…' : 'Lower to ' + dollars(nudge.suggested)}
        </button>
        <span style={{ fontSize: 11, color: '#5C4A3A', marginLeft: 8 }}>Watchers get a price-drop notice.</span>
      </div>
    </div>
  )
}

// Feature 40: the owner's view of the market on their own item page: the nudge (if any) and the sold-price chart.
export function OwnerMarket({ lot, onLowerPrice }) {
  const [data, refetch] = useSoldSimilar(lot && lot.id)
  if (!data) return null
  const nudge = data.nudge && lot.listing_type === 'fixed' && data.nudge.price === Number(lot.current_bid) ? data.nudge : null
  const hasChart = data.trend && data.trend.length >= 2
  if (!nudge && !hasChart) return null
  return (
    <div className="owner-market" style={{ display: 'grid', gap: 10, marginBottom: 12 }}>
      {nudge ? <PriceNudgeCard nudge={nudge} onLower={async (cents) => { const ok = await onLowerPrice(lot, cents); if (ok) refetch() }} /> : null}
      {hasChart ? (
        <div style={{ padding: '10px 12px', background: '#FBF6EE', border: '1px solid #E0CDB6', borderRadius: 12 }}>
          <SoldPriceChart points={data.trend} marker={lot.listing_type === 'fixed' ? Number(lot.current_bid) : null} markerLabel={lot.listing_type === 'fixed' ? 'Your price' : null} />
        </div>
      ) : null}
    </div>
  )
}

// Feature 38: suggested price range in the listing form, from similar sold items (or similar active ones).
export function PriceSuggest({ title, brand, category, condition, listingType, onUse }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    const t = (title || '').trim()
    if (t.length < 3) { setData(null); setLoading(false); return }
    let cancelled = false
    const h = setTimeout(async () => {
      setLoading(true)
      try {
        const qs = new URLSearchParams({ title: t, category: category || '', brand: brand || '', condition: condition || '' })
        const r = await apiFetch('/api/price-suggest?' + qs.toString())
        const d = await r.json()
        if (!cancelled) setData(d && !d.error ? d : null)
      } catch { if (!cancelled) setData(null) }
      if (!cancelled) setLoading(false)
    }, 700)
    return () => { cancelled = true; clearTimeout(h) }
  }, [title, brand, category, condition])
  if ((title || '').trim().length < 3) return null
  const noun = listingType === 'fixed' ? 'price' : 'starting bid'
  const btn = { padding: '8px 12px', minHeight: 40, borderRadius: 10, border: '1px solid #d9c9ac', background: '#fff', color: '#2A1C12', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }
  return (
    <div className="price-suggest" role="region" aria-label="Price suggestion" style={{ padding: '10px 12px', background: '#faf5e8', border: '1px solid #ecdcb8', borderRadius: 12, fontSize: 13, color: '#2A1C12' }}>
      <div aria-live="polite">
        {loading && !data ? <span style={{ color: '#5C4A3A' }}>Checking what similar items sell for…</span> : null}
        {data && data.source ? (
          <>
            <div><b>Similar items go for {money(data.low)}–{money(data.high)}</b>{data.mid ? <span> · typical {money(data.mid)}</span> : null}</div>
            <div style={{ fontSize: 12, color: '#5C4A3A', marginTop: 2 }}>{data.note}{listingType !== 'fixed' ? ' Starting near the low end tends to draw more bids.' : ''}</div>
          </>
        ) : null}
        {data && !data.source ? <span style={{ color: '#5C4A3A' }}>{data.note}</span> : null}
      </div>
      {data && data.source && data.points && data.points.length >= 2 ? <div style={{ marginTop: 10 }}><SoldPriceChart points={data.points} compact title="Recent sold prices" /></div> : null}
      {data && data.source ? (
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          <button type="button" style={btn} onClick={() => onUse(data.low)} aria-label={`Use ${money(data.low)} as the ${noun} (low end)`}>Use {money(data.low)}</button>
          {data.mid && data.mid !== data.low && data.mid !== data.high ? <button type="button" style={btn} onClick={() => onUse(data.mid)} aria-label={`Use ${money(data.mid)} as the ${noun} (typical)`}>Use {money(data.mid)}</button> : null}
          {data.high !== data.low ? <button type="button" style={btn} onClick={() => onUse(data.high)} aria-label={`Use ${money(data.high)} as the ${noun} (high end)`}>Use {money(data.high)}</button> : null}
        </div>
      ) : null}
    </div>
  )
}
