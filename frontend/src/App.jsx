import { useEffect, useRef, useState, lazy, Suspense } from 'react'
import { ResetPasswordPage, VerifyEmailPage, UnsubscribePage, VerifyBanner, EmailSettings, SecuritySettings } from './AuthPages.jsx'
import { SiteFooter } from './SiteFooter.jsx'
import { PAGE_META, isInfoRoute } from './page-meta.js'

const HelpPages = lazy(() => import('./HelpPages.jsx').then((m) => ({ default: m.HelpPages })))
const Fallback = () => <div style={{ padding: 24, color: '#888', fontSize: 14 }}>Loading…</div>

const API = 'https://lot-ly-api.dean-holdings-fcc.workers.dev'
function authHeaders(json) {
  const h = { Authorization: 'Bearer ' + (localStorage.getItem('lotly-token') || '') }
  if (json) h['Content-Type'] = 'application/json'
  return h
}

const sessionListeners = new Set()
function getToken() {
  return localStorage.getItem('lotly-token') || ''
}
function clearStoredSession() {
  const had = !!localStorage.getItem('lotly-token')
  localStorage.removeItem('lotly-token')
  if (had) sessionListeners.forEach((fn) => { try { fn() } catch {} })
  return had
}
async function apiFetch(path, opts = {}) {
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
  if (res.status === 401 && token) {
    let err = ''
    try { const d = await res.clone().json(); err = d.error || d.message || '' } catch {}
    const pathOnly = (url.startsWith(API) ? url.slice(API.length) : path).split('?')[0]
    if (pathOnly === '/api/me' || /invalid session/i.test(String(err))) clearStoredSession()
  }
  return res
}
async function apiJson(path, opts) {
  const res = await apiFetch(path, opts)
  try { return await res.json() } catch { return { error: 'Bad response' } }
}
function navItemActive(item, routeName) {
  if (item === 'Home') return routeName === 'home' || routeName === 'search'
  if (item === 'Following') return routeName === 'following'
  if (item === 'Watchlist') return routeName === 'watchlist'
  if (item === 'Account') return routeName === 'account'
  return false
}
function StarRating({ value, onChange, size = 18 }) {
  const current = Number(value) || 0
  return (
    <span style={{ display: 'inline-flex', gap: 1, verticalAlign: 'middle' }}>
      {[1, 2, 3, 4, 5].map(n => (
        <span key={n} onClick={onChange ? (e) => { e.stopPropagation(); onChange(n) } : undefined} style={{ cursor: onChange ? 'pointer' : 'default', fontSize: size, color: n <= current ? '#c4a012' : '#ddd', lineHeight: 1 }}>{n <= current ? '★' : '☆'}</span>
      ))}
    </span>
  )
}
function RatingLabel({ avg, count, style }) {
  if (!count) return null
  return <span style={{ color: '#8a6d12', fontWeight: 600, ...style }}>★{Number(avg).toFixed(1)} ({count})</span>
}
const CATS = [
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
const PLACEHOLDERS = [
  'https://images.unsplash.com/photo-1618220179428-22790b461013?auto=format&fit=crop&w=800&q=80',
  'https://images.unsplash.com/photo-1616486338812-3dadae4b4ace?auto=format&fit=crop&w=800&q=80',
]
function lotImageSrc(keys, i = 0, opts) {
  const k = (keys || '').split(',').map(s => s.trim()).filter(Boolean)[i]
  if (!k) {
    const ph = PLACEHOLDERS[0]
    const w = opts && opts.w
    return w ? ph.replace(/w=\d+/, 'w=' + w) : ph
  }
  if (/^https?:\/\//i.test(k)) {
    const w = opts && opts.w
    if (w && /images\.unsplash\.com/.test(k)) return k.replace(/w=\d+/, 'w=' + w)
    return k
  }
  const w = opts && opts.w
  return `${API}/api/image/${encodeURIComponent(k)}` + (w ? ('?w=' + w) : '')
}
function lotImageList(keys) {
  return (keys || '').split(',').map(s => s.trim()).filter(Boolean)
}
// One 1s timer for every visible Countdown, instead of an interval per card.
const tickListeners = new Set()
let tickTimer = 0
function subscribeTick(fn) {
  tickListeners.add(fn)
  if (tickListeners.size === 1) tickTimer = window.setInterval(() => tickListeners.forEach(f => f()), 1000)
  return () => {
    tickListeners.delete(fn)
    if (tickListeners.size === 0 && tickTimer) { clearInterval(tickTimer); tickTimer = 0 }
  }
}
const MAX_PHOTOS = 10
function parseTiers(v) {
  let t = v
  if (typeof t === 'string') { try { t = JSON.parse(t) } catch { t = [] } }
  return Array.isArray(t) ? t.filter(x => x && x.min >= 2 && x.pct > 0).map(x => ({ min: Number(x.min), pct: Number(x.pct) })).sort((a, b) => a.min - b.min) : []
}
function tierPct(tiers, n) {
  let pct = 0
  for (const t of tiers || []) if (n >= t.min) pct = t.pct
  return pct
}
function tierText(tiers) {
  return (tiers || []).map(t => `${t.min}+ items ${t.pct}% off`).join(' · ')
}
function fmtAway(until) {
  return until ? new Date(until * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''
}
function AwayNotice({ until, own }) {
  return (
    <div style={{ fontSize: 13, color: '#5b4a8a', marginBottom: 10, padding: '10px 12px', background: '#f3effb', border: '1px solid #d9cff0', borderRadius: 10, lineHeight: 1.45 }}>
      <b>{own ? 'Vacation mode is on.' : 'Seller is away.'}</b> {own ? 'Your listings are hidden from browse and search, and buyers can\u2019t buy, bid, or offer.' : `Buying, bidding, and offers are paused${until ? ` until ${fmtAway(until)}` : ''}. You can still message them and they\u2019ll reply when back.`}
    </div>
  )
}


const LIMIT = 24
const DEFAULT_FILTERS = { q: '', category: '', min_price: '', max_price: '', condition: '', size: '', brand: '', type: '', sort: 'newest' }
const ACCOUNT_SECTIONS = ['overview', 'dashboard', 'listings', 'orders', 'returns', 'claims', 'bids', 'offers', 'messages', 'favorites', 'addresses', 'searches', 'settings', 'notifications', 'email', 'security', 'admin']
const ACCOUNT_LABELS = {
  overview: 'Overview', dashboard: 'Dashboard', listings: 'My listings', orders: 'Orders', returns: 'Returns', claims: 'Claims',
  bids: 'Bids', offers: 'Offers', messages: 'Messages', favorites: 'Favorites',
  addresses: 'Addresses', searches: 'Saved searches', settings: 'Seller settings', notifications: 'Notifications', email: 'Email', security: 'Security', admin: 'Admin',
}
function useMedia() {
  const read = () => {
    const w = typeof window === 'undefined' ? 400 : window.innerWidth
    return { width: w, cols: w < 560 ? 2 : w < 900 ? 3 : 4, narrow: w < 560, phone: w < 768 }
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

function useLockBody(lock = true) {
  useEffect(() => {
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

function LotGrid({ cols, children }) {
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box' }}>
      {cols.map((col, ci) => (
        <div key={ci} style={{ flex: '1 1 0', minWidth: 0, maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: 10 }}>
          {col.map(children)}
        </div>
      ))}
    </div>
  )
}

const RECENT_LOTS_KEY = 'lotly-recent-lots'
const RECENT_SEARCH_KEY = 'lotly-recent-searches'
function readJsonKey(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null')
    return v == null ? fallback : v
  } catch { return fallback }
}
function writeJsonKey(key, v) { try { localStorage.setItem(key, JSON.stringify(v)) } catch {} }
function loadLocalRecentLots() {
  const a = readJsonKey(RECENT_LOTS_KEY, [])
  return Array.isArray(a) ? a.filter(x => x && x.id).slice(0, 40) : []
}
function pushLocalRecentLot(lot) {
  if (!lot || !lot.id) return
  const slim = { id: lot.id, title: lot.title, image_keys: lot.image_keys, current_bid: lot.current_bid, listing_type: lot.listing_type, brand: lot.brand, viewed_at: Date.now() }
  writeJsonKey(RECENT_LOTS_KEY, [slim, ...loadLocalRecentLots().filter(x => x.id !== lot.id)].slice(0, 40))
}
function loadLocalSearches() {
  const a = readJsonKey(RECENT_SEARCH_KEY, [])
  return Array.isArray(a) ? a.map(x => typeof x === 'string' ? x : (x && (x.q || x.query))).filter(Boolean).slice(0, 12) : []
}
function pushLocalSearch(q) {
  const t = String(q || '').trim().slice(0, 80)
  if (t.length < 2) return
  writeJsonKey(RECENT_SEARCH_KEY, [t, ...loadLocalSearches().filter(x => x.toLowerCase() !== t.toLowerCase())].slice(0, 12))
}

function LotRail({ title, lots, onOpen }) {
  if (!lots || !lots.length) return null
  return (
    <div style={{ margin: '4px 0 18px', minWidth: 0, maxWidth: '100%' }}>
      <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>{title}</div>
      <div style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 6, WebkitOverflowScrolling: 'touch', maxWidth: '100%' }}>
        {lots.map(lot => (
          <div key={lot.id} onClick={() => onOpen(lot)} style={{ width: 140, flex: '0 0 140px', cursor: 'pointer' }}>
            <div style={{ height: 140, borderRadius: 10, overflow: 'hidden', background: '#f0ebe6' }}>
              <img src={lotThumb(lot.image_keys)} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
            </div>
            <div style={{ fontSize: 12, fontWeight: 600, marginTop: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lot.title}</div>
            <div style={{ fontSize: 12, color: '#555' }}>{money(lot.current_bid)}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function SearchBox({ value, onChange, onSubmit, onPickLot, onPickFilters, recent, onClearRecent }) {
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
  const show = open && (suggestions.length || (recent && recent.length && !typed))
  return (
    <div ref={wrap} style={{ marginTop: 16, background: '#1c1c1c', borderRadius: 12, padding: '12px 16px', position: 'relative' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{ color: '#666' }}>🔍</span>
        <input placeholder="Search listings..." value={value} onChange={e => onChange(e.target.value)} onFocus={() => setOpen(true)}
          onKeyDown={e => { if (e.key === 'Enter') { setOpen(false); onSubmit(value) } if (e.key === 'Escape') setOpen(false) }}
          style={{ flex: 1, background: 'transparent', border: 'none', color: '#fff', fontSize: 16, outline: 'none', minWidth: 0 }}
          autoComplete="off" />
      </div>
      {show && (
        <div style={{ position: 'absolute', left: 0, right: 0, top: '100%', marginTop: 6, background: '#fff', color: '#111', borderRadius: 12, boxShadow: '0 8px 24px rgba(0,0,0,0.18)', zIndex: 80, overflow: 'hidden' }}>
          {!typed && recent && recent.length > 0 && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 14px 4px', fontSize: 11, color: '#888', fontWeight: 600, letterSpacing: 0.3 }}>RECENT SEARCHES
                {onClearRecent && <button type="button" onClick={onClearRecent} style={{ background: 'none', border: 'none', color: '#888', fontSize: 11, cursor: 'pointer' }}>Clear</button>}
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
              <span style={{ color: '#888', fontSize: 11, marginRight: 8, textTransform: 'uppercase' }}>{sug.type}</span>{sug.text}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const miniBtn = { padding: '6px 10px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }
const miniBtnDark = { ...miniBtn, background: '#111', color: '#fff', borderColor: '#111' }

function MyListings({ lots, onEdit, onOpen, onDuplicate, onDelete, onSoldElsewhere, onPublish, onCreate }) {
  const [tab, setTab] = useState('active')
  const groups = {
    active: (lots || []).filter(l => l.status === 'active'),
    drafts: (lots || []).filter(l => l.status === 'draft'),
    sold: (lots || []).filter(l => l.status === 'sold'),
    ended: (lots || []).filter(l => l.status === 'ended'),
  }
  const tabs = [
    ['active', 'Active', groups.active.length],
    ['drafts', 'Drafts', groups.drafts.length],
    ['sold', 'Sold', groups.sold.length],
    ['ended', 'Ended', groups.ended.length],
  ]
  const list = groups[tab] || []
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 10 }}>
        <div style={{ fontSize: 18, fontWeight: 700 }}>My listings</div>
        {onCreate && <button type="button" onClick={onCreate} style={{ padding: '8px 14px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>List an item</button>}
      </div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 14, overflowX: 'auto' }}>
        {tabs.map(([id, label, n]) => (
          <button key={id} type="button" onClick={() => setTab(id)} style={{ padding: '8px 12px', borderRadius: 16, border: '1px solid #eee', background: tab === id ? '#111' : '#fff', color: tab === id ? '#fff' : '#333', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>{label} {n}</button>
        ))}
      </div>
      {!list.length && <div style={{ padding: 28, textAlign: 'center', color: '#888', fontSize: 14, background: '#fff', borderRadius: 12 }}>No {tab} listings.</div>}
      {list.map(lot => (
        <div key={lot.id} style={{ display: 'flex', gap: 12, background: '#fff', borderRadius: 12, padding: 12, marginBottom: 10, border: '1px solid #eee', minWidth: 0 }}>
          <img src={lotThumb(lot.image_keys)} alt="" onClick={() => onOpen(lot)} style={{ width: 72, height: 72, objectFit: 'cover', borderRadius: 8, background: '#f0ebe6', cursor: 'pointer', flexShrink: 0 }} loading="lazy" decoding="async" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div onClick={() => onOpen(lot)} style={{ fontSize: 14, fontWeight: 600, cursor: 'pointer', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{lot.title}</div>
            <div style={{ fontSize: 13, color: '#555', margin: '2px 0 6px' }}>{money(lot.current_bid)} · {lot.listing_type === 'fixed' ? 'Fixed' : 'Auction'}{lot.closed_reason === 'sold_elsewhere' ? ' · sold elsewhere' : ''}</div>
            <div style={{ fontSize: 12, color: '#888' }}>{lot.views || 0} views · {lot.favorite_count || 0} watching{lot.bid_count ? ` · ${lot.bid_count} bid${Number(lot.bid_count) === 1 ? '' : 's'}` : ''}</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
              {lot.can_edit && onEdit && <button type="button" onClick={() => onEdit(lot)} style={miniBtn}>Edit</button>}
              {lot.can_publish && onPublish && <button type="button" onClick={() => onPublish(lot)} style={miniBtnDark}>Publish</button>}
              {onDuplicate && <button type="button" onClick={() => onDuplicate(lot)} style={miniBtn}>Sell similar</button>}
              {lot.can_sold_elsewhere && onSoldElsewhere && <button type="button" onClick={() => onSoldElsewhere(lot)} style={miniBtn}>Sold elsewhere</button>}
              {lot.can_delete && onDelete && <button type="button" onClick={() => onDelete(lot)} style={{ ...miniBtn, color: '#a11' }}>Delete</button>}
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}

const REPORT_REASONS = [
  ['spam', 'Spam'],
  ['prohibited', 'Prohibited item'],
  ['counterfeit', 'Counterfeit or replica'],
  ['harassment', 'Harassment'],
  ['inappropriate', 'Inappropriate content'],
  ['scam', 'Scam or fraud'],
  ['other', 'Other'],
]
function DemoBadge({ children }) {
  return <span style={{ display: 'inline-block', background: '#efe6d0', color: '#6a5416', fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 8, letterSpacing: '0.02em', verticalAlign: 'middle' }}>{children || 'Demo seller'}</span>
}
function shippingInfo(lot) {
  const typed = String((lot && lot.shipping_type) || '').toLowerCase()
  const cents = Math.max(0, parseInt(lot && lot.shipping_cents, 10) || 0)
  const text = String((lot && lot.shipping) || '').trim()
  const lower = text.toLowerCase()
  const city = String((lot && lot.pickup_city) || '').trim()
  if (typed === 'pickup' || (!typed && /pick\s*up|collect in person/.test(lower))) return { type: 'pickup', cents: 0, label: text || (city ? 'Local pickup in ' + city : 'Local pickup'), city }
  if (typed === 'free' || (!typed && /free|included|prepaid/.test(lower))) return { type: 'free', cents: 0, label: text || 'Free shipping' }
  return { type: 'flat', cents, label: text || (cents ? ('Flat-rate shipping ' + money(cents)) : 'Shipping') }
}
function detectCarrier(raw) {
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
function trackingUrl(carrier, number) {
  const t = encodeURIComponent(String(number || '').replace(/[\s-]/g, ''))
  if (!t) return null
  const c = String(carrier || '').toLowerCase()
  if (c === 'usps') return 'https://tools.usps.com/go/TrackConfirmAction?tLabels=' + t
  if (c === 'ups') return 'https://www.ups.com/track?tracknum=' + t
  if (c === 'fedex') return 'https://www.fedex.com/fedextrack/?trknbr=' + t
  if (c === 'dhl') return 'https://www.dhl.com/us-en/home/tracking.html?tracking-id=' + t
  return null
}
function returnPolicyLabel(p) {
  const v = String(p || 'none')
  if (v === '14') return '14-day returns'
  if (v === '30') return '30-day returns'
  return 'No returns'
}
function formatShipAddr(o) {
  if (!o || !(o.ship_line1 || o.line1)) return ''
  const name = o.ship_name || o.name
  const line1 = o.ship_line1 || o.line1
  const line2 = o.ship_line2 || o.line2
  const city = [o.ship_city || o.city, o.ship_state || o.state, o.ship_zip || o.zip].filter(Boolean).join(', ')
  const country = o.ship_country || o.country
  return [name, line1, line2, city, country].filter(Boolean).join('\n')
}
const SORT_OPTIONS = [
  ['newest', 'Newest'],
  ['price_asc', 'Price: low to high'],
  ['price_desc', 'Price: high to low'],
  ['ending', 'Ending soon'],
  ['views', 'Most viewed'],
]
const CONDITION_OPTIONS = [
  ['', 'Any condition'],
  ['new', 'New'],
  ['like-new', 'Like new'],
  ['good', 'Good'],
  ['fair', 'Fair'],
]

function parsePath(pathname, search) {
  const path = (pathname || '/').replace(/\/+$/, '') || '/'
  let m
  if ((m = path.match(/^\/item\/([^/]+)$/))) return { name: 'item', id: decodeURIComponent(m[1]) }
  if ((m = path.match(/^\/seller\/([^/]+)$/))) return { name: 'seller', id: decodeURIComponent(m[1]) }
  if (path === '/watchlist') return { name: 'watchlist' }
  if (path === '/following') return { name: 'following' }
  if (path === '/account' || path.startsWith('/account/')) {
    const parts = path === '/account' ? ['overview'] : path.slice('/account/'.length).split('/').filter(Boolean)
    const section = ACCOUNT_SECTIONS.includes(parts[0]) ? parts[0] : 'overview'
    const convId = section === 'messages' && parts[1] ? decodeURIComponent(parts.slice(1).join('/')) : null
    return { name: 'account', section, convId }
  }
  if (path === '/search') return { name: 'search' }
  if (path === '/reset-password') return { name: 'reset-password', token: new URLSearchParams(search || '').get('token') || '' }
  if (path === '/verify-email') return { name: 'verify-email', token: new URLSearchParams(search || '').get('token') || '' }
  if (path === '/unsubscribe') { const q = new URLSearchParams(search || ''); return { name: 'unsubscribe', u: q.get('u') || '', t: q.get('t') || 'all', s: q.get('s') || '' } }
  if (path === '/help' || path === '/buyer-protection' || path === '/terms' || path === '/privacy') return { name: path.slice(1) }
  return { name: 'home' }
}

function filtersFromSearch(search) {
  const qs = new URLSearchParams(search || '')
  const f = { ...DEFAULT_FILTERS }
  for (const k of Object.keys(DEFAULT_FILTERS)) {
    const v = qs.get(k)
    if (v != null && v !== '') f[k] = v
  }
  if (f.category === 'All') f.category = ''
  return f
}

function searchFromFilters(f) {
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

function filtersActive(f) {
  return !!(f && (f.q || f.category || f.min_price || f.max_price || f.condition || f.size || f.brand || f.type || (f.sort && f.sort !== 'newest')))
}

function browsePath(f) {
  const q = searchFromFilters(f)
  return q ? '/search' + q : '/'
}

function FilterBar({ filters, total, onChange, onClear, onSaveSearch }) {
  const { phone } = useMedia()
  const [saveOpen, setSaveOpen] = useState(false)
  const [saveName, setSaveName] = useState('')
  const [saveBusy, setSaveBusy] = useState(false)
  const [saveMsg, setSaveMsg] = useState('')
  const [open, setOpen] = useState(false)
  useLockBody(open)
  const [draft, setDraft] = useState(filters)
  useEffect(() => { if (open) setDraft({ ...filters, min: filters.min_price ? String(Number(filters.min_price) / 100) : '', max: filters.max_price ? String(Number(filters.max_price) / 100) : '' }) }, [open, filters])
  useEffect(() => {
    if (!open) return
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  const chips = []
  if (filters.type === 'fixed') chips.push({ key: 'type', label: 'Buy now' })
  if (filters.type === 'auction') chips.push({ key: 'type', label: 'Auction' })
  if (filters.condition) chips.push({ key: 'condition', label: String(filters.condition).replace(/-/g, ' ') })
  if (filters.min_price || filters.max_price) {
    const a = filters.min_price ? '$' + Math.round(Number(filters.min_price) / 100) : ''
    const b = filters.max_price ? '$' + Math.round(Number(filters.max_price) / 100) : ''
    chips.push({ key: 'price', label: a && b ? a + '–' + b : a ? 'From ' + a : 'Up to ' + b })
  }
  if (filters.size) chips.push({ key: 'size', label: 'Size ' + filters.size })
  if (filters.brand) chips.push({ key: 'brand', label: filters.brand })
  if (filters.sort && filters.sort !== 'newest') chips.push({ key: 'sort', label: (SORT_OPTIONS.find(s => s[0] === filters.sort) || [0, filters.sort])[1] })
  const set = (k, v) => onChange({ ...filters, [k]: v })
  const clearKey = (k) => {
    if (k === 'price') onChange({ ...filters, min_price: '', max_price: '' })
    else if (k === 'sort') onChange({ ...filters, sort: 'newest' })
    else onChange({ ...filters, [k]: '' })
  }
  const pill = (active, onClick, children) => (
    <button type="button" onClick={onClick} style={{ padding: '8px 12px', borderRadius: 20, border: '1px solid ' + (active ? '#111' : '#ddd'), background: active ? '#111' : '#fff', color: active ? '#fff' : '#111', fontSize: 13, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap' }}>{children}</button>
  )
  const applyDraft = () => {
    const min = draft.min && parseFloat(draft.min) >= 0 ? String(Math.round(parseFloat(draft.min) * 100)) : ''
    const max = draft.max && parseFloat(draft.max) >= 0 ? String(Math.round(parseFloat(draft.max) * 100)) : ''
    onChange({ ...filters, condition: draft.condition || '', size: (draft.size || '').trim(), brand: (draft.brand || '').trim(), type: draft.type || '', min_price: min, max_price: max })
    setOpen(false)
  }
  const field = { width: '100%', padding: '12px 14px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16, boxSizing: 'border-box' }
  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', overflowX: 'auto', paddingBottom: 4, paddingRight: 4, maxWidth: '100%', WebkitOverflowScrolling: 'touch' }}>
        {pill(open || chips.some(c => c.key !== 'sort' && c.key !== 'type'), () => setOpen(true), 'Filters')}
        {pill(filters.type === 'fixed', () => set('type', filters.type === 'fixed' ? '' : 'fixed'), 'Buy now')}
        {pill(filters.type === 'auction', () => set('type', filters.type === 'auction' ? '' : 'auction'), 'Auction')}
        <div style={{ marginLeft: 'auto', flexShrink: 0 }}>
          <select aria-label="Sort" value={filters.sort || 'newest'} onChange={e => set('sort', e.target.value)} style={{ padding: '8px 10px', borderRadius: 20, border: '1px solid #ddd', background: '#fff', fontSize: 13, fontWeight: 600 }}>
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
        {typeof total === 'number' && <div style={{ fontSize: 12, color: '#888' }}>{total.toLocaleString()} {total === 1 ? 'item' : 'items'}</div>}
        {onSaveSearch && !saveOpen && <button type="button" onClick={() => { setSaveName(defaultSearchName(filters)); setSaveOpen(true); setSaveMsg('') }} style={{ marginLeft: 'auto', padding: '6px 12px', borderRadius: 16, border: '1px solid #ddd', background: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Save search</button>}
        {onSaveSearch && saveOpen && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginLeft: 'auto', flexWrap: 'wrap' }}>
            <input value={saveName} onChange={e => setSaveName(e.target.value)} placeholder="Name this search" style={{ padding: '6px 10px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 13, minWidth: 140 }} />
            <button type="button" disabled={saveBusy} onClick={async () => { setSaveBusy(true); const ok = await onSaveSearch(saveName || defaultSearchName(filters), filters); setSaveBusy(false); if (ok !== false) { setSaveOpen(false); setSaveMsg('Saved'); setTimeout(() => setSaveMsg(''), 1500) } }} style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: '#111', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>{saveBusy ? 'Saving…' : 'Save'}</button>
            <button type="button" onClick={() => setSaveOpen(false)} style={{ background: 'none', border: 'none', fontSize: 12, color: '#666', cursor: 'pointer' }}>Cancel</button>
          </div>
        )}
        {saveMsg && <span style={{ fontSize: 12, color: '#1b6b45', fontWeight: 600 }}>{saveMsg}</span>}
      </div>
      {open && (
        <div role="presentation" style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: phone ? 'calc(56px + env(safe-area-inset-bottom, 0px))' : 0, background: 'rgba(0,0,0,0.6)', zIndex: 260, display: 'flex', alignItems: phone ? 'flex-end' : 'center', justifyContent: 'center', padding: phone ? 0 : 24 }} onClick={() => setOpen(false)}>
          <div role="dialog" aria-label="Filters" onClick={e => e.stopPropagation()} style={{ background: '#fff', width: '100%', maxWidth: phone ? 560 : 480, borderRadius: phone ? '20px 20px 0 0' : 16, padding: phone ? '8px 20px calc(16px + env(safe-area-inset-bottom, 0px))' : 20, maxHeight: phone ? 'min(80vh, calc(100dvh - 56px - env(safe-area-inset-bottom, 0px)))' : 'min(80vh, 720px)', overflow: 'auto', boxShadow: '0 16px 48px rgba(0,0,0,0.2)' }}>
            {phone && <div aria-hidden="true" style={{ width: 40, height: 4, borderRadius: 2, background: '#ccc', margin: '4px auto 12px' }} />}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <div style={{ fontSize: 18, fontWeight: 700 }}>Filters</div>
              <button type="button" aria-label="Close filters" onClick={() => setOpen(false)} style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', minWidth: 36, minHeight: 36 }}>×</button>
            </div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Price</div>
            <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
              <input type="number" min="0" step="1" placeholder="Min $" value={draft.min || ''} onChange={e => setDraft({ ...draft, min: e.target.value })} style={field} />
              <input type="number" min="0" step="1" placeholder="Max $" value={draft.max || ''} onChange={e => setDraft({ ...draft, max: e.target.value })} style={field} />
            </div>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Condition</div>
            <select value={draft.condition || ''} onChange={e => setDraft({ ...draft, condition: e.target.value })} style={{ ...field, marginBottom: 14 }}>{CONDITION_OPTIONS.map(([v, l]) => <option key={v || 'any'} value={v}>{l}</option>)}</select>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Size</div>
            <input placeholder="e.g. M, 10, 40R" value={draft.size || ''} onChange={e => setDraft({ ...draft, size: e.target.value })} style={{ ...field, marginBottom: 14 }} />
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Brand</div>
            <input placeholder="Brand name" value={draft.brand || ''} onChange={e => setDraft({ ...draft, brand: e.target.value })} style={{ ...field, marginBottom: 14 }} />
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Type</div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 18 }}>
              {[['','Any'],['fixed','Buy now'],['auction','Auction']].map(([v, l]) => (
                <button key={v || 'any'} type="button" onClick={() => setDraft({ ...draft, type: v })} style={{ flex: 1, padding: '10px 8px', borderRadius: 10, border: '1px solid ' + ((draft.type || '') === v ? '#111' : '#ddd'), background: (draft.type || '') === v ? '#111' : '#fff', color: (draft.type || '') === v ? '#fff' : '#111', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{l}</button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" onClick={() => { setDraft({ ...filters, min: '', max: '', condition: '', size: '', brand: '', type: '' }); onClear(); setOpen(false) }} style={{ flex: 1, padding: 14, minHeight: 44, borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Reset</button>
              <button type="button" onClick={applyDraft} style={{ flex: 2, padding: 14, minHeight: 44, borderRadius: 12, border: 'none', background: '#111', color: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Show results</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function SellerPage({ sellerId, onOpenLot, watched, onWatch, user, myLots, onRelist, onNeedAuth, onReport, onBlock, bundleSeed, onBundleSeedUsed, onBundleCheckout }) {
  const [seller, setSeller] = useState(null)
  const [lots, setLots] = useState([])
  const [reviews, setReviews] = useState([])
  const [total, setTotal] = useState(0)
  const [cursor, setCursor] = useState(null)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [sold, setSold] = useState(0)
  const [followBusy, setFollowBusy] = useState(false)
  const [bundleMode, setBundleMode] = useState(false)
  const [picked, setPicked] = useState([])
  const { cols: colCount, narrow, phone } = useMedia()
  useEffect(() => { setBundleMode(false); setPicked([]) }, [sellerId])
  useEffect(() => {
    if (bundleSeed && bundleSeed.sellerId === sellerId) {
      setBundleMode(true)
      setPicked(bundleSeed.lotId ? [bundleSeed.lotId] : [])
      onBundleSeedUsed && onBundleSeedUsed()
    }
  }, [bundleSeed, sellerId])
  const load = async (append) => {
    const qs = new URLSearchParams({ limit: String(LIMIT) })
    if (append && cursor) qs.set('cursor', cursor)
    try {
      const r = await apiFetch('/api/sellers/' + encodeURIComponent(sellerId) + '?' + qs.toString(), { headers: authHeaders() })
      const d = await r.json()
      if (d.error) { setError(d.error); setLoading(false); return }
      setSeller(d.seller)
      setSold(d.sold_count || 0)
      setReviews(d.reviews || [])
      setLots(prev => append ? [...prev, ...(d.lots || [])] : (d.lots || []))
      setTotal(d.total || 0)
      setCursor(d.next_cursor || null)
      setHasMore(!!d.has_more)
    } catch { setError('Could not load this seller') }
    setLoading(false)
  }
  useEffect(() => { setLoading(true); setLots([]); setError(''); load(false) }, [sellerId])
  const toggleFollow = async () => {
    if (!user) { onNeedAuth && onNeedAuth(); return }
    if (user.id === sellerId) return
    setFollowBusy(true)
    try {
      const res = seller.following
        ? await apiFetch('/api/follows/' + encodeURIComponent(sellerId), { method: 'DELETE', headers: authHeaders() })
        : await apiFetch('/api/follows', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ seller_id: sellerId }) })
      const d = await res.json()
      if (!d.error) setSeller(prev => prev ? { ...prev, following: !!d.following, follower_count: d.follower_count } : prev)
    } finally { setFollowBusy(false) }
  }
  const cols = Array.from({ length: colCount }, () => [])
  lots.forEach((lot, i) => cols[i % colCount].push(lot))
  const isFixedActive = (l) => l.listing_type === 'fixed' && (l.status === 'active' || !l.status)
  const bundleEligible = lots.filter(isFixedActive)
  const canBundle = !!seller && !seller.is_demo && !seller.away && !(user && user.id === sellerId) && bundleEligible.length >= 2
  const bTiers = seller ? parseTiers(seller.bundle_tiers) : []
  const pickedLots = lots.filter(l => picked.includes(l.id))
  const pSubtotal = pickedLots.reduce((n, l) => n + (l.current_bid || 0), 0)
  const pPct = tierPct(bTiers, pickedLots.length)
  const pDiscount = Math.round(pSubtotal * pPct / 100)
  const nextTier = bTiers.find(t => t.min > pickedLots.length)
  const togglePick = (lot) => setPicked(prev => prev.includes(lot.id) ? prev.filter(x => x !== lot.id) : (prev.length >= 20 ? prev : [...prev, lot.id]))
  return (
    <div style={{ marginBottom: bundleMode ? 90 : 16 }}>
      {error && <div style={{ color: '#c00', fontSize: 14 }}>{error}</div>}
      {seller && (
        <div style={{ background: '#fff', borderRadius: 16, padding: 20, border: '1px solid #eee', marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
            <div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{seller.name || 'Seller'}{seller.is_demo ? <span style={{ marginLeft: 8 }}><DemoBadge /></span> : null}</div>
              <div style={{ marginTop: 6 }}>
                {seller.rating_count > 0
                  ? <span><StarRating value={Math.round(seller.rating_avg)} size={16} /> <RatingLabel avg={seller.rating_avg} count={seller.rating_count} /></span>
                  : <span style={{ fontSize: 13, color: '#888' }}>No reviews yet</span>}
              </div>
              <div style={{ fontSize: 13, color: '#666', marginTop: 8 }}>{total} active {total === 1 ? 'listing' : 'listings'}{sold ? ` · ${sold} sold` : ''} · {seller.follower_count || 0} {(seller.follower_count || 0) === 1 ? 'follower' : 'followers'}</div>
              {!!seller.away && <div style={{ marginTop: 10 }}><AwayNotice until={seller.away_until} own={!!(user && user.id === sellerId)} /></div>}
              {parseTiers(seller.bundle_tiers).length > 0 && !seller.is_demo && <div style={{ marginTop: 8, fontSize: 12, color: '#7a6a3a', background: '#faf6ea', border: '1px solid #ead9a8', borderRadius: 8, padding: '6px 10px', display: 'inline-block' }}>🧺 Bundle & save: {tierText(parseTiers(seller.bundle_tiers))}</div>}
              {canBundle && !bundleMode && <div style={{ marginTop: 10 }}><button type="button" onClick={() => { setBundleMode(true); setPicked([]) }} style={{ padding: '10px 16px', borderRadius: 10, border: 'none', background: '#111', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>🧺 Shop bundle</button></div>}
            </div>
            {user && user.id === sellerId ? null : (
              <div style={{ display: 'flex', flexDirection: narrow ? 'row' : 'column', flexWrap: 'wrap', gap: 8, alignItems: 'stretch', flexShrink: 0 }}>
                <button type="button" disabled={followBusy} onClick={toggleFollow} style={{ padding: '10px 16px', borderRadius: 10, border: seller.following ? '1px solid #ddd' : 'none', background: seller.following ? '#fff' : '#111', color: seller.following ? '#111' : '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>{seller.following ? 'Following' : 'Follow'}</button>
                {onBlock && <button type="button" onClick={async () => { await onBlock(seller); setSeller(prev => prev ? { ...prev, blocked: !prev.blocked } : prev) }} style={{ padding: '8px 16px', borderRadius: 10, border: '1px solid #ddd', background: '#fff', color: '#333', fontSize: 12, cursor: 'pointer' }}>{seller.blocked ? 'Unblock' : 'Block'}</button>}
                {onReport && <button type="button" onClick={() => onReport({ type: 'user', user: seller })} style={{ padding: '8px 16px', borderRadius: 10, border: '1px solid #ddd', background: '#fff', color: '#666', fontSize: 12, cursor: 'pointer' }}>Report</button>}
              </div>
            )}
          </div>
        </div>
      )}
      {loading && !lots.length && <div style={{ color: '#888', fontSize: 14 }}>Loading listings…</div>}
      {!loading && !error && lots.length === 0 && <div style={{ color: '#888', fontSize: 14 }}>This seller has no active listings.</div>}
      <LotGrid cols={cols}>
            {(lot) => (
              <LotCard key={lot.id} lot={lot} pick={bundleMode ? { selectable: isFixedActive(lot), selected: picked.includes(lot.id) } : undefined} onClick={() => bundleMode ? (isFixedActive(lot) && togglePick(lot)) : onOpenLot(lot)} watched={watched.includes(lot.id)} onWatch={onWatch} canRelist={!!(user && lot.seller_id === user.id && myLots.some(l => l.id === lot.id && l.can_relist))} onRelist={onRelist} />
            )}
      </LotGrid>
      {hasMore && <button type="button" onClick={() => load(true)} style={{ display: 'block', margin: '16px auto 0', padding: '12px 20px', borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Load more</button>}
      {reviews.length > 0 && (
        <div style={{ marginTop: 24, background: '#fff', borderRadius: 16, padding: 16, border: '1px solid #eee' }}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 10 }}>Reviews</div>
          {reviews.map(r => (
            <div key={r.id} style={{ padding: '10px 0', borderTop: '1px solid #f3f3f3' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 600 }}>{r.reviewer_name || 'User'} <span style={{ fontWeight: 400, color: '#888' }}>· {r.role === 'buyer' ? 'as a buyer' : 'as a seller'}</span>{r.is_demo ? <span style={{ marginLeft: 6 }}><DemoBadge>Sample review</DemoBadge></span> : null}</div>
                <StarRating value={r.rating} size={14} />
              </div>
              {r.body ? <div style={{ fontSize: 13, color: '#444', marginTop: 4, lineHeight: 1.45 }}>{r.body}</div> : null}
            </div>
          ))}
        </div>
      )}
      {bundleMode && (
        <div style={{ position: 'fixed', left: 12, right: 12, bottom: 'calc(64px + env(safe-area-inset-bottom, 0px))', zIndex: 160, maxWidth: 520, margin: '0 auto', background: '#fff', border: '1px solid #ddd', borderRadius: 16, boxShadow: '0 6px 24px rgba(0,0,0,0.18)', padding: '12px 14px' }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>
            {pickedLots.length === 0 ? 'Tap items to add them to your bundle' : `${pickedLots.length} item${pickedLots.length === 1 ? '' : 's'} · ${money(pSubtotal - pDiscount)}`}
            {pDiscount > 0 && <span style={{ color: '#1b6b45', marginLeft: 6 }}>{pPct}% off (−{money(pDiscount)})</span>}
          </div>
          <div style={{ fontSize: 11, color: '#888', marginTop: 2 }}>
            {pickedLots.length < 2 ? 'Pick at least 2 items. ' : ''}{nextTier ? `Add ${nextTier.min - pickedLots.length} more for ${nextTier.pct}% off. ` : ''}One shipping charge and one Buyer Protection fee for the bundle.
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button type="button" onClick={() => { setBundleMode(false); setPicked([]) }} style={{ padding: '10px 14px', minHeight: 44, borderRadius: 10, border: '1px solid #ddd', background: '#fff', fontSize: 14, cursor: 'pointer' }}>Cancel</button>
            <button type="button" disabled={pickedLots.length < 2} onClick={() => onBundleCheckout && onBundleCheckout(sellerId, pickedLots.map(l => l.id))} style={{ flex: 1, padding: '10px 14px', minHeight: 44, borderRadius: 10, border: 'none', background: '#111', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', opacity: pickedLots.length < 2 ? 0.45 : 1 }}>Checkout bundle</button>
          </div>
        </div>
      )}
    </div>
  )
}

function Countdown({ endsAt }) {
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

function LotDetail({ lot, onClose, onBid, onOffer, onPurchase, onMessage, onRelist, onSeller, canRelist, watched, onWatch, onReport, user, onEdit, onShopBundle, similar, moreFromSeller, onOpen }) {
  const [amount, setAmount] = useState('')
  const [idx, setIdx] = useState(0)
  const [relisting, setRelisting] = useState(false)
  const touchX = useRef(null)
  const { narrow, width } = useMedia()
  const desktop = width >= 900
  const photoCount = lot ? lotImageList(lot.image_keys).length : 0
  useLockBody(!!lot)
  useEffect(() => { setIdx(0) }, [lot && lot.id])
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
  if (!lot) return null
  const active = lot.status === 'active' || !lot.status
  const list = lotImageList(lot.image_keys)
  const prev = () => setIdx(i => (i - 1 + Math.max(list.length, 1)) % Math.max(list.length, 1))
  const next = () => setIdx(i => (i + 1) % Math.max(list.length, 1))
  const imgSrc = list.length > 0 ? lotImageSrc(lot.image_keys, idx) : PLACEHOLDERS[0]
  const ship = shippingInfo(lot)
  const pretty = (v) => String(v || '').replace(/-/g, ' ')
  const detailRows = [
    lot.condition ? ['Condition', pretty(lot.condition)] : null,
    lot.size ? ['Size', lot.size] : null,
    lot.brand ? ['Brand', lot.brand] : null,
    lot.category ? ['Category', pretty(lot.category)] : null,
    ['Shipping', ship.label],
    (lot.handling_days && ship.type !== 'pickup') ? ['Handling', 'Ships within ' + lot.handling_days + ' day' + (Number(lot.handling_days) === 1 ? '' : 's')] : null,
    ['Returns', returnPolicyLabel(lot.return_policy)],
  ].filter(Boolean)

  const photoStage = (
    <div style={{ position: 'relative', background: '#f5f5f5', width: '100%', height: desktop ? 'min(64vh, 640px)' : (narrow ? 320 : 280), minHeight: desktop ? 360 : undefined, borderRadius: desktop ? 16 : 0, overflow: 'hidden', touchAction: 'pan-y' }}
      onTouchStart={e => { touchX.current = e.touches[0].clientX }}
      onTouchEnd={e => {
        if (touchX.current == null || list.length < 2) return
        const dx = e.changedTouches[0].clientX - touchX.current
        touchX.current = null
        if (Math.abs(dx) > 40) { if (dx < 0) next(); else prev() }
      }}>
      <img src={imgSrc} alt={lot.title || ''} draggable={false} style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
      {list.length > 1 && <div style={{ position: 'absolute', bottom: 10, right: 12, background: 'rgba(0,0,0,0.55)', color: '#fff', fontSize: 11, fontWeight: 600, padding: '3px 9px', borderRadius: 10 }}>{idx + 1} / {list.length}</div>}
      <button onClick={onClose} aria-label="Close" style={{ position: 'absolute', top: 12, right: 12, background: 'rgba(0,0,0,0.5)', color: '#fff', border: 'none', borderRadius: '50%', width: 36, height: 36, fontSize: 20, cursor: 'pointer' }}>×</button>
      <button onClick={() => onWatch && onWatch(lot.id)} aria-label={watched ? 'Unfavorite' : 'Favorite'} style={{ position: 'absolute', top: 12, left: 12, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 36, height: 36, fontSize: 16, cursor: 'pointer' }}>{watched ? '♥' : '♡'}</button>
      {list.length > 1 && (
        <>
          <button onClick={prev} aria-label="Previous photo" style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 36, height: 36, fontSize: 20, cursor: 'pointer' }}>‹</button>
          <button onClick={next} aria-label="Next photo" style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: '50%', width: 36, height: 36, fontSize: 20, cursor: 'pointer' }}>›</button>
        </>
      )}
    </div>
  )

  const thumbs = list.length > 1 ? (
    <div style={{ display: 'flex', gap: 8, padding: desktop ? '10px 0 0' : '8px 12px', overflowX: 'auto' }}>
      {list.map((k, i) => (
        <img key={k + i} src={lotImageSrc(lot.image_keys, i, { w: 200 })} alt={`Photo ${i + 1}`} loading="lazy" decoding="async" onClick={() => setIdx(i)} style={{ width: desktop ? 64 : 48, height: desktop ? 64 : 48, flexShrink: 0, objectFit: 'cover', borderRadius: 8, cursor: 'pointer', border: i === idx ? '2px solid #111' : '2px solid transparent', opacity: i === idx ? 1 : 0.7 }} />
      ))}
    </div>
  ) : null

  const titleBlock = (
    <div>
      <div style={{ fontSize: desktop ? 26 : 22, fontWeight: 700, lineHeight: 1.25, marginBottom: 6 }}>{lot.title}{lot.seller_is_demo ? <span style={{ marginLeft: 8 }}><DemoBadge /></span> : null}</div>
      {lot.status && lot.status !== 'active' && (
        <div style={{ fontSize: 13, color: '#888', marginBottom: 8, textTransform: 'capitalize' }}>
          {lot.closed_reason === 'no_bids' ? 'Ended — no bids' : lot.closed_reason === 'reserve_not_met' ? 'Ended — reserve not met' : lot.status === 'sold' && lot.order_status === 'refunded' ? 'Sold, then refunded' : lot.status === 'sold' ? 'Sold' : 'Ended'}
          {lot.relisted_to ? ' · Relisted' : ''}
        </div>
      )}
    </div>
  )

  const priceBlock = (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', margin: '8px 0 12px' }}>
      <div>
        <div style={{ fontSize: 12, color: '#999' }}>{lot.listing_type === 'fixed' ? 'Price' : 'Current bid'}</div>
        <PriceView lot={lot} />
      </div>
      {lot.listing_type !== 'fixed' && active && <div style={{ fontSize: 14, color: '#a67c52', fontWeight: 600 }}><Countdown endsAt={lot.ends_at} /></div>}
    </div>
  )

  const descriptionBlock = (
    <section style={{ margin: '8px 0 16px' }} aria-labelledby="lot-description-heading">
      <div id="lot-description-heading" style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>Description</div>
      {lot.description && String(lot.description).trim()
        ? <div style={{ fontSize: 15, color: '#333', lineHeight: 1.6, whiteSpace: 'pre-wrap' }}>{lot.description}</div>
        : <div style={{ fontSize: 14, color: '#888' }}>The seller didn’t add a description.</div>}
    </section>
  )

  const detailsBlock = (
    <section style={{ margin: '0 0 16px' }} aria-labelledby="lot-details-heading">
      <div id="lot-details-heading" style={{ fontSize: 15, fontWeight: 700, marginBottom: 8 }}>Item details</div>
      <div style={{ border: '1px solid #eee', borderRadius: 12, overflow: 'hidden' }}>
        {detailRows.map(([k, v], i) => (
          <div key={k} style={{ display: 'flex', justifyContent: 'space-between', gap: 16, padding: '10px 12px', fontSize: 14, borderTop: i ? '1px solid #f0f0f0' : 'none', background: i % 2 ? '#fafafa' : '#fff' }}>
            <span style={{ color: '#888', flexShrink: 0 }}>{k}</span>
            <span style={{ color: '#111', textAlign: 'right', textTransform: (k === 'Condition' || k === 'Category') ? 'capitalize' : 'none' }}>{v}</span>
          </div>
        ))}
      </div>
    </section>
  )

  const sellerCard = (
    <section style={{ margin: '0 0 16px', padding: '12px 14px', border: '1px solid #eee', borderRadius: 12, background: '#fff' }}>
      <div style={{ fontSize: 12, color: '#888', marginBottom: 4 }}>Seller</div>
      <div onClick={() => onSeller && lot.seller_id && onSeller(lot)} style={{ fontWeight: 700, fontSize: 15, cursor: onSeller && lot.seller_id ? 'pointer' : 'default', textDecoration: onSeller && lot.seller_id ? 'underline' : 'none' }}>
        {lot.seller_name || (lot.seller_id === 'demo' ? 'Lot-ly' : 'Seller')}
        {lot.seller_is_demo ? <span> <DemoBadge /></span> : null}
      </div>
      {lot.seller_rating_count > 0 ? <div style={{ marginTop: 4 }}><RatingLabel avg={lot.seller_rating_avg} count={lot.seller_rating_count} /></div> : null}
    </section>
  )

  const protectionBox = lot.listing_type === 'fixed' && !lot.seller_is_demo ? (
    <div style={{ fontSize: 13, color: '#666', marginBottom: 12, padding: '10px 12px', background: '#f3faf6', border: '1px solid #cfe9db', borderRadius: 10 }}>
      <div style={{ fontWeight: 700, color: '#1b6b45', marginBottom: 4 }}>🛡 Buyer Protection</div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Item</span><span>{money(lot.current_bid)}</span></div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Buyer Protection fee (5% + $0.70)</span><span>{money(Math.round(lot.current_bid * 0.05) + 70)}</span></div>
      <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Shipping</span><span>{ship.type === 'pickup' ? 'Pickup' : ship.cents ? money(ship.cents) : 'Free'}</span></div>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, color: '#111', borderTop: '1px solid #cfe9db', marginTop: 4, paddingTop: 4 }}><span>You pay</span><span>{money(lot.current_bid + Math.round(lot.current_bid * 0.05) + 70 + ship.cents)}</span></div>
      <div style={{ fontSize: 12, color: '#888', marginTop: 6 }}>{ship.type === 'pickup' ? 'No shipping address is needed for local pickup. ' : "You'll confirm a shipping address at checkout. "}The seller is only paid once you confirm your item arrived. If it doesn't arrive, or isn't as described, open a claim within 2 days of delivery for a full refund. <a href="/buyer-protection" style={{ color: '#1b6b45' }}>How Buyer Protection works</a></div>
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
      {lot.reserve_price > 0 && lot.listing_type !== 'fixed' && (
        <div style={{ fontSize: 13, color: '#666', marginBottom: 8 }}>
          {lot.closed_reason === 'reserve_not_met' ? 'Ended: reserve not met' : (lot.current_bid >= lot.reserve_price && (lot.bid_count > 0 || lot.status === 'sold') ? 'Reserve met' : 'Reserve not yet met')}
        </div>
      )}
      {protectionBox}
      {canRelist && (
        <button disabled={relisting} onClick={async () => { setRelisting(true); await onRelist(lot); setRelisting(false) }} style={{ width: '100%', padding: '14px 16px', marginBottom: 12, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>{relisting ? 'Relisting…' : 'Relist this item'}</button>
      )}
      {user && lot.seller_id === user.id && (
        <div style={{ fontSize: 13, color: '#555', background: '#f6f4f1', borderRadius: 10, padding: '10px 12px', marginBottom: 12 }}>
          {lot.views || 0} views · {lot.favorite_count || 0} watching
          {lot.status === 'draft' ? ' · Draft' : ''}
        </div>
      )}
      {user && lot.seller_id === user.id && (lot.status === 'active' || lot.status === 'draft') && !(Number(lot.bid_count) > 0) && onEdit && (
        <button type="button" onClick={() => onEdit(lot)} style={{ width: '100%', padding: '12px 16px', marginBottom: 12, background: '#fff', color: '#111', border: '1px solid #ddd', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>{lot.status === 'draft' ? 'Edit draft' : 'Edit listing'}</button>
      )}
      {lot.listing_type === 'fixed' && lot.min_offer_cents > 0 && lot.status === 'active' && !lot.seller_is_demo && (
        <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>Minimum offer {money(lot.min_offer_cents)}</div>
      )}
      {active && lot.listing_type === 'fixed' && !lot.seller_is_demo && !lot.seller_away && !(user && user.id === lot.seller_id) && onShopBundle && (
        <button type="button" onClick={() => onShopBundle(lot)} style={{ width: '100%', padding: '11px 14px', marginBottom: 10, background: '#f8f4ec', color: '#111', border: '1px solid #e6dcc6', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer', textAlign: 'left' }}>
          🧺 Shop bundle from {lot.seller_name || 'this seller'}
          {parseTiers(lot.seller_bundle_tiers).length > 0 && <div style={{ fontSize: 12, fontWeight: 400, color: '#7a6a3a', marginTop: 2 }}>{tierText(parseTiers(lot.seller_bundle_tiers))} · one shipping charge</div>}
        </button>
      )}
      {active && !lot.seller_is_demo && !lot.seller_away && (lot.listing_type === 'fixed' ? (
        <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <button onClick={() => onPurchase && onPurchase(lot)} style={{ flex: 1, padding: '14px 16px', minHeight: 44, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600 }}>Buy</button>
          <button onClick={() => { onOffer && onOffer(lot.id, amount); setAmount('') }} style={{ flex: 1, padding: '14px 16px', minHeight: 44, background: '#fff', color: '#111', border: '1px solid #ddd', borderRadius: 12, fontSize: 16, fontWeight: 600 }}>Offer</button>
        </div>
      ) : active && !lot.seller_is_demo && !lot.seller_away ? (
        <button onClick={() => { onBid(lot.id, amount); setAmount('') }} style={{ width: '100%', marginBottom: 8, padding: '14px 16px', minHeight: 44, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600 }}>Bid</button>
      ) : null)}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {active && !lot.seller_is_demo && !lot.seller_away && <input type="number" step="0.01" placeholder={lot.listing_type === 'fixed' ? 'Your offer' : 'Your bid'} value={amount} onChange={e => setAmount(e.target.value)} style={{ flex: 1, minWidth: 80, minHeight: 44, padding: '12px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16 }} />}
        <button onClick={() => onMessage && onMessage(lot)} style={{ padding: '12px 16px', minHeight: 44, background: '#fff', color: '#111', border: '1px solid #ddd', borderRadius: 10, fontSize: 14 }}>Message seller</button>
        {onReport && <button onClick={() => onReport({ type: 'listing', lot })} style={{ padding: '12px 16px', minHeight: 44, background: '#fff', color: '#666', border: '1px solid #ddd', borderRadius: 10, fontSize: 14 }}>Report</button>}
      </div>
    </div>
  )

  const rails = (
    <div style={{ marginTop: desktop ? 28 : 20, paddingTop: 8, borderTop: '1px solid #eee' }}>
      <LotRail title="Similar items" lots={(similar || []).filter(l => l.id !== lot.id)} onOpen={(l) => onOpen && onOpen(l)} />
      <LotRail title="More from this seller" lots={(moreFromSeller || []).filter(l => l.id !== lot.id)} onOpen={(l) => onOpen && onOpen(l)} />
    </div>
  )

  const infoColumn = desktop ? (
    <div style={{ flex: '1 1 46%', minWidth: 0, padding: '4px 4px 24px 8px' }}>
      {titleBlock}
      {priceBlock}
      {descriptionBlock}
      {detailsBlock}
      {sellerCard}
      {actions}
    </div>
  ) : (
    <div style={{ padding: '16px 16px calc(24px + env(safe-area-inset-bottom, 0px))' }}>
      {titleBlock}
      {priceBlock}
      {actions}
      {descriptionBlock}
      {detailsBlock}
      {sellerCard}
    </div>
  )

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 300, display: 'flex', alignItems: narrow ? 'stretch' : 'center', justifyContent: 'center', padding: narrow ? 0 : 16, overflow: 'hidden' }} onClick={onClose} onWheel={e => { if (e.target === e.currentTarget) e.preventDefault() }}>
      <div style={{ background: '#fff', borderRadius: narrow ? 0 : 20, maxWidth: desktop ? 1120 : 560, width: '100%', maxHeight: narrow ? '100dvh' : 'min(94vh, calc(100dvh - 24px))', height: narrow ? '100dvh' : undefined, display: 'flex', flexDirection: 'column', overflow: 'hidden', overscrollBehavior: 'contain' }} onClick={e => e.stopPropagation()}>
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
  )
}


function LotCard({ lot, onClick, watched, onWatch, canRelist, onRelist, pick }) {
  const h = 110 + (lot.id.charCodeAt(lot.id.length - 1) % 100)
  const imgSrc = lotImageSrc(lot.image_keys, 0, { w: 400 })
  return (
    <div onClick={onClick} style={{ background: '#fff', border: pick && pick.selected ? '2px solid #111' : '1px solid #eee', borderRadius: 12, overflow: 'hidden', cursor: 'pointer', opacity: pick && !pick.selectable ? 0.45 : 1, minWidth: 0, maxWidth: '100%', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ height: h, background: '#f0ebe6', position: 'relative', overflow: 'hidden' }}>
        <img src={imgSrc} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', maxWidth: '100%', display: 'block' }} />
        {lot.listing_type === 'fixed' && <div style={{ position: 'absolute', top: 8, left: 8, background: '#111', color: '#fff', fontSize: 10, fontWeight: 600, padding: '3px 8px', borderRadius: 10 }}>Fixed</div>}
        {lotImageList(lot.image_keys).length > 1 && <div style={{ position: 'absolute', bottom: 8, right: 8, background: 'rgba(0,0,0,0.55)', color: '#fff', fontSize: 10, fontWeight: 600, padding: '3px 8px', borderRadius: 10 }}>📷 {lotImageList(lot.image_keys).length}</div>}
        {!!lot.seller_away && <div style={{ position: 'absolute', bottom: 8, left: 8, background: '#f3effb', color: '#5b4a8a', fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 10 }}>Seller away</div>}
        {pick && pick.selectable && <div style={{ position: 'absolute', top: 36, left: 8, width: 22, height: 22, borderRadius: 6, background: pick.selected ? '#111' : 'rgba(255,255,255,0.92)', color: '#fff', border: '2px solid #111', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700 }}>{pick.selected ? '✓' : ''}</div>}
        {!!lot.seller_is_demo && <div style={{ position: 'absolute', top: 8, left: lot.listing_type === 'fixed' ? 58 : 8, background: '#efe6d0', color: '#6a5416', fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 10 }}>Demo</div>}
        <button onClick={e => { e.stopPropagation(); onWatch(lot.id) }} aria-label={watched ? 'Remove from watchlist' : 'Add to watchlist'} style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(255,255,255,0.9)', border: 'none', borderRadius: 18, minWidth: 36, minHeight: 36, padding: '0 8px', fontSize: 15, cursor: 'pointer' }}>
          {watched ? '♥' : '♡'}{Number(lot.favorite_count) > 0 ? <span style={{ fontSize: 10, marginLeft: 3, color: '#666' }}>{lot.favorite_count}</span> : null}
        </button>
      </div>
      <div style={{ padding: '10px 10px 12px' }}>
        <div style={{ fontSize: 13, fontWeight: 600, lineHeight: 1.3, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{lot.title}</div>
        <div style={{ fontSize: 11, color: '#888', marginTop: 3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {[lot.brand, lot.size, lot.condition && lot.condition.replace(/-/g, ' ')].filter(Boolean).join(' · ')}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6, alignItems: 'flex-end', gap: 6, flexWrap: 'wrap' }}>
          <PriceView lot={lot} compact />
          {lot.listing_type === 'fixed' ? <div style={{ fontSize: 11, color: '#888', whiteSpace: 'nowrap', flexShrink: 0 }}>Buy now</div> : <div style={{ fontSize: 11, color: '#a67c52', whiteSpace: 'nowrap' }}><Countdown endsAt={lot.ends_at} /></div>}
        </div>
        <div style={{ fontSize: 11, color: '#999', marginTop: 4 }}>{lot.seller_name || 'Seller'}{lot.seller_is_demo ? ' · Demo seller' : ''}{lot.seller_rating_count > 0 ? ` · ★${Number(lot.seller_rating_avg).toFixed(1)}` : ''}{lot.bid_count > 0 ? ` · ${lot.bid_count} bid${lot.bid_count > 1 ? 's' : ''}` : ''}{lot.status && lot.status !== 'active' ? ' · ' + lot.status : ''}</div>
        {canRelist && (
          <button onClick={e => { e.stopPropagation(); onRelist && onRelist(lot) }} style={{ marginTop: 8, width: '100%', padding: '8px 10px', background: '#111', color: '#fff', border: 'none', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Relist</button>
        )}
      </div>
    </div>
  )
}


function PhotoManager({ photos, setPhotos }) {
  const [msg, setMsg] = useState('')
  const add = (e) => {
    const files = [...e.target.files]
    e.target.value = ''
    const room = MAX_PHOTOS - photos.length
    if (files.length > room) setMsg(`Up to ${MAX_PHOTOS} photos. ${room > 0 ? `Added the first ${room}.` : 'Remove one to add another.'}`)
    else setMsg('')
    const add = files.slice(0, Math.max(room, 0)).map(f => ({ id: 'n' + Math.random().toString(36).slice(2), file: f, url: URL.createObjectURL(f) }))
    if (add.length) setPhotos([...photos, ...add])
  }
  const move = (i, d) => {
    const j = i + d
    if (j < 0 || j >= photos.length) return
    const a = [...photos]
    ;[a[i], a[j]] = [a[j], a[i]]
    setPhotos(a)
  }
  const cover = (i) => { if (i === 0) return; const a = [...photos]; const [x] = a.splice(i, 1); a.unshift(x); setPhotos(a) }
  const remove = (i) => setPhotos(photos.filter((_, k) => k !== i))
  const mini = { flex: 1, border: '1px solid #ddd', background: '#fff', borderRadius: 6, fontSize: 12, padding: '3px 0', cursor: 'pointer' }
  return (
    <div>
      <label style={{ display: 'block', padding: '14px 16px', border: '1px dashed #ccc', borderRadius: 12, textAlign: 'center', cursor: photos.length >= MAX_PHOTOS ? 'default' : 'pointer', fontSize: 14, color: '#666', opacity: photos.length >= MAX_PHOTOS ? 0.5 : 1 }}>
        {photos.length ? `${photos.length}/${MAX_PHOTOS} photos · add more` : `Add photos (up to ${MAX_PHOTOS})`}
        <input type="file" accept="image/*" multiple disabled={photos.length >= MAX_PHOTOS} onChange={add} style={{ display: 'none' }} />
      </label>
      {msg && <div style={{ fontSize: 12, color: '#c00', marginTop: 6 }}>{msg}</div>}
      {photos.length > 0 && (
        <>
          <div style={{ fontSize: 11, color: '#888', marginTop: 8 }}>First photo is the cover. Use the arrows to reorder.</div>
          <div style={{ display: 'flex', gap: 8, marginTop: 8, overflowX: 'auto', paddingBottom: 4 }}>
            {photos.map((p, i) => (
              <div key={p.id} style={{ width: 76, flexShrink: 0 }}>
                <div style={{ position: 'relative' }}>
                  <img src={p.url} alt={`Photo ${i + 1}`} style={{ width: 76, height: 76, objectFit: 'cover', borderRadius: 8, border: i === 0 ? '2px solid #111' : '2px solid transparent', boxSizing: 'border-box' }} />
                  {i === 0 && <div style={{ position: 'absolute', left: 4, bottom: 4, background: '#111', color: '#fff', fontSize: 9, fontWeight: 700, padding: '1px 6px', borderRadius: 8 }}>Cover</div>}
                  <button type="button" onClick={() => remove(i)} aria-label="Remove photo" style={{ position: 'absolute', top: 3, right: 3, width: 20, height: 20, borderRadius: '50%', border: 'none', background: 'rgba(0,0,0,0.6)', color: '#fff', fontSize: 13, lineHeight: 1, cursor: 'pointer' }}>×</button>
                </div>
                <div style={{ display: 'flex', gap: 3, marginTop: 4 }}>
                  <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move left" style={{ ...mini, opacity: i === 0 ? 0.35 : 1 }}>‹</button>
                  <button type="button" disabled={i === 0} onClick={() => cover(i)} aria-label="Set as cover" style={{ ...mini, opacity: i === 0 ? 0.35 : 1 }}>★</button>
                  <button type="button" disabled={i === photos.length - 1} onClick={() => move(i, 1)} aria-label="Move right" style={{ ...mini, opacity: i === photos.length - 1 ? 0.35 : 1 }}>›</button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function CreateModal({ onClose, onCreate, lot }) {
  useLockBody()
  const editing = !!lot
  const [title, setTitle] = useState(lot ? (lot.title || '') : '')
  const [brand, setBrand] = useState(lot ? (lot.brand || '') : '')
  const [bid, setBid] = useState(lot ? String(((lot.current_bid || 0) / 100)) : '10')
  const [hours, setHours] = useState('24')
  const [listingType, setListingType] = useState(lot ? (lot.listing_type || 'auction') : 'auction')
  const [reserve, setReserve] = useState('')
  const [description, setDescription] = useState(lot ? (lot.description || '') : '')
  const [category, setCategory] = useState(lot ? (lot.category || 'home') : 'home')
  const [condition, setCondition] = useState(lot ? (lot.condition || 'good') : 'good')
  const [size, setSize] = useState(lot ? (lot.size || '') : '')
  const [shipping, setShipping] = useState(lot ? (lot.shipping || '') : '')
  const [shippingType, setShippingType] = useState(lot ? (lot.shipping_type || 'free') : 'free')
  const [shippingCost, setShippingCost] = useState(lot && lot.shipping_cents ? String(lot.shipping_cents / 100) : '')
  const [pickupCity, setPickupCity] = useState(lot ? (lot.pickup_city || '') : '')
  const [handlingDays, setHandlingDays] = useState(lot && lot.handling_days ? String(lot.handling_days) : '')
  const [returnPolicy, setReturnPolicy] = useState(lot ? (lot.return_policy || 'none') : 'none')
  const [minOffer, setMinOffer] = useState(lot && lot.min_offer_cents ? String(lot.min_offer_cents / 100) : '')
  const [photos, setPhotos] = useState(() => lot ? lotImageList(lot.image_keys).map((k, i) => ({ id: 'k' + i + k, key: k, url: lotImageSrc(k) })) : [])
  const [uploading, setUploading] = useState(false)
  const submit = async (e, opts = {}) => {
    if (e && e.preventDefault) e.preventDefault()
    setUploading(true)
    await onCreate({ title, brand, bid, hours, photos, listingType, description, category, condition, size, shipping, shippingType, shippingCost, pickupCity, handlingDays, returnPolicy, reserve, minOffer, edit: editing, lotId: lot && lot.id, draft: !!opts.draft, publish: !!(editing && lot && lot.status === 'draft' && !opts.draft) })
    setUploading(false)
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 300, display: 'flex', alignItems: 'stretch', justifyContent: 'center', padding: 0, overflow: 'hidden' }} onClick={onClose}>
      <form onSubmit={submit} onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 0, maxWidth: 440, width: '100%', maxHeight: '100dvh', height: '100dvh', overflow: 'auto', padding: '20px 20px calc(20px + env(safe-area-inset-bottom, 0px))' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>{editing ? (lot.status === 'draft' ? 'Edit draft' : 'Edit listing') : 'List a lot'}</div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: '#999' }}>×</button>
        </div>
        <div style={{ display: 'grid', gap: 12 }}>
          <input placeholder="Title" value={title} onChange={e => setTitle(e.target.value)} required style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          <input placeholder="Brand" value={brand} onChange={e => setBrand(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          <textarea placeholder="Description (measurements, flaws, what's included)" value={description} onChange={e => setDescription(e.target.value)} rows={3} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none', resize: 'vertical' }} />
          <input placeholder="Size / measurements (optional)" value={size} onChange={e => setSize(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          <div style={{ display: 'flex', gap: 10 }}>
            <select value={shippingType} onChange={e => setShippingType(e.target.value)} style={{ flex: 1, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              <option value="free">Free shipping</option>
              <option value="flat">Flat-rate shipping</option>
              <option value="pickup">Local pickup</option>
            </select>
            {shippingType === 'flat' && <input placeholder="Shipping $" value={shippingCost} onChange={e => setShippingCost(e.target.value)} type="number" step="0.01" min="0" style={{ width: 120, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />}
            {shippingType === 'pickup' && <input placeholder="Pickup city" value={pickupCity} onChange={e => setPickupCity(e.target.value)} required style={{ width: 160, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />}
          </div>
          <input placeholder="Shipping notes (optional)" value={shipping} onChange={e => setShipping(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          {shippingType !== 'pickup' && (
            <select value={handlingDays} onChange={e => setHandlingDays(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              <option value="">Handling time (optional)</option>
              <option value="1">Ships in 1 business day</option>
              <option value="2">Ships in 2 business days</option>
              <option value="3">Ships in 3 business days</option>
              <option value="4">Ships in 4 business days</option>
              <option value="5">Ships in 5 business days</option>
            </select>
          )}
          <select value={returnPolicy} onChange={e => setReturnPolicy(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
            <option value="none">No returns</option>
            <option value="14">14-day returns</option>
            <option value="30">30-day returns</option>
          </select>
          <div style={{ display: 'flex', gap: 10 }}>
            <select value={category} onChange={e => setCategory(e.target.value)} style={{ flex: 1, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              {[['fashion','Fashion'],['shoes','Shoes'],['electronics','Electronics'],['home','Home'],['toys','Toys & Kids'],['collectibles','Collectibles'],['books','Books'],['sports','Sports'],['vintage','Vintage'],['art','Art'],['watches','Watches']].map(([v,l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <select value={condition} onChange={e => setCondition(e.target.value)} style={{ flex: 1, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
              <option value="new">New</option>
              <option value="like-new">Like new</option>
              <option value="good">Good</option>
              <option value="fair">Fair</option>
            </select>
          </div>
          <PhotoManager photos={photos} setPhotos={setPhotos} />
          {(!editing || (lot && lot.status === 'draft')) && (
          <div style={{ display: 'flex', gap: 8, marginBottom: 4 }}>
            <button type="button" onClick={() => setListingType('auction')} style={{ flex: 1, padding: '12px', border: listingType === 'auction' ? '2px solid #111' : '1px solid #e5e5e5', borderRadius: 10, background: listingType === 'auction' ? '#111' : '#fff', color: listingType === 'auction' ? '#fff' : '#111', fontSize: 13, fontWeight: 600 }}>Auction</button>
            <button type="button" onClick={() => setListingType('fixed')} style={{ flex: 1, padding: '12px', border: listingType === 'fixed' ? '2px solid #111' : '1px solid #e5e5e5', borderRadius: 10, background: listingType === 'fixed' ? '#111' : '#fff', color: listingType === 'fixed' ? '#fff' : '#111', fontSize: 13, fontWeight: 600 }}>Fixed price</button>
          </div>
          )}
          <div style={{ display: 'flex', gap: 10 }}>
            <input type="number" step="0.01" placeholder={listingType === 'fixed' ? 'Price' : 'Starting bid'} value={bid} onChange={e => setBid(e.target.value)} style={{ flex: 1, padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
            {listingType === 'auction' && (
              <select value={hours} onChange={e => setHours(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }}>
                <option value="1">1h</option>
                <option value="24">24h</option>
                <option value="72">3d</option>
                <option value="168">7d</option>
              </select>
            )}
          </div>
          {listingType === 'auction' && !editing && (
            <input type="number" step="0.01" placeholder="Reserve (optional)" value={reserve} onChange={e => setReserve(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          )}
          {listingType === 'fixed' && (
            <input type="number" step="0.01" min="0" placeholder="Minimum offer (optional)" value={minOffer} onChange={e => setMinOffer(e.target.value)} style={{ padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 15, outline: 'none' }} />
          )}
          {(!editing || (lot && lot.status === 'draft')) && (
            <button type="button" disabled={uploading} onClick={() => submit(null, { draft: true })} style={{ padding: '16px', background: '#fff', color: '#111', border: '1px solid #ddd', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
              {uploading ? 'Saving...' : 'Save draft'}
            </button>
          )}
          <button type="submit" disabled={uploading} style={{ padding: '16px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
            {uploading ? 'Uploading...' : (editing ? ((lot && lot.status === 'draft') ? 'Publish' : 'Save changes') : 'List lot')}
          </button>
        </div>
      </form>
    </div>
  )
}

const ORDER_STEPS = [
  { key: 'pending', label: 'Order placed', at: 'created_at' },
  { key: 'shipped', label: 'Shipped', at: 'shipped_at' },
  { key: 'delivered', label: 'Delivered', at: 'delivered_at' },
  { key: 'confirmed', label: 'Receipt confirmed', at: 'confirmed_at' },
]

function fmtDate(ts) {
  if (!ts) return ''
  return new Date(ts * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}


function ReturnsPage() {
  const [items, setItems] = useState(null)
  const [err, setErr] = useState('')
  const load = () => apiFetch('/api/returns', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.error) setErr(d.error); else setItems(d.returns || []) }).catch(() => setErr('Could not load returns'))
  useEffect(() => { load() }, [])
  if (err) return <div style={{ color: '#c00', fontSize: 14 }}>{err}</div>
  if (!items) return <div style={{ color: '#888', fontSize: 14 }}>Loading returns…</div>
  if (!items.length) return <div style={{ color: '#888', fontSize: 14 }}>No return requests yet.</div>
  return (
    <div>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Returns</div>
      {items.map(r => (
        <div key={r.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{r.title || 'Item'}</div>
            <div style={{ fontSize: 12, color: '#666' }}>{r.role} · {r.status}</div>
          </div>
          <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>{r.reason ? r.reason.replace(/_/g, ' ') : ''}{r.tracking_number ? ' · tracking ' + r.tracking_number : ''}</div>
          {r.tracking_url ? <div style={{ marginTop: 4 }}><a href={r.tracking_url} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, color: '#1557c0' }}>Track return</a></div> : null}
        </div>
      ))}
    </div>
  )
}

function AdminConsole({ claims, reports, onOpenClaim, onReloadReports }) {
  const [view, setView] = useState('stats')
  const [stats, setStats] = useState(null)
  const [qUser, setQUser] = useState('')
  const [qLot, setQLot] = useState('')
  const [users, setUsers] = useState([])
  const [listings, setListings] = useState([])
  const [rets, setRets] = useState([])
  const [msg, setMsg] = useState('')
  const loadStats = () => apiFetch('/api/admin/stats', { headers: authHeaders() }).then(r => r.json()).then(d => { if (!d.error) setStats(d) })
  const loadReturns = () => apiFetch('/api/admin/returns?status=escalated', { headers: authHeaders() }).then(r => r.json()).then(d => setRets(d.returns || []))
  useEffect(() => { loadStats(); loadReturns() }, [])
  const searchUsers = async (e) => { e && e.preventDefault(); const d = await (await apiFetch('/api/admin/users?q=' + encodeURIComponent(qUser), { headers: authHeaders() })).json(); setUsers(d.users || []) }
  const searchLots = async (e) => { e && e.preventDefault(); const d = await (await apiFetch('/api/admin/listings?q=' + encodeURIComponent(qLot), { headers: authHeaders() })).json(); setListings(d.listings || []) }
  const act = async (path, body) => {
    const d = await (await apiFetch(path, { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body || {}) })).json()
    if (d.error) { setMsg(d.error); return }
    setMsg('Saved')
    loadStats(); loadReturns(); onReloadReports && onReloadReports()
    if (users.length) searchUsers()
    if (listings.length) searchLots()
  }
  const tab = (id, label, n) => (
    <div key={id} onClick={() => setView(id)} style={{ padding: '8px 14px', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', background: view === id ? '#111' : '#fff', color: view === id ? '#fff' : '#333', border: '1px solid #eee' }}>{label}{n ? ` (${n})` : ''}</div>
  )
  const moneyish = (c) => '$' + ((c || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return (
    <div>
      <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 12 }}>Admin</div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        {tab('stats', 'Stats')}
        {tab('claims', 'Claims', claims && claims.length)}
        {tab('reports', 'Reports', reports && reports.length)}
        {tab('returns', 'Returns', rets.length)}
        {tab('users', 'Users')}
        {tab('listings', 'Listings')}
      </div>
      {msg && <div style={{ fontSize: 13, color: '#1b6b45', marginBottom: 8 }}>{msg}</div>}
      {view === 'stats' && stats && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10 }}>
          {[['Users', stats.users], ['Suspended', stats.users_suspended], ['Active listings', stats.listings_active], ['Orders', stats.orders], ['GMV', moneyish(stats.gmv)], ['Completed GMV', moneyish(stats.gmv_completed)], ['Open claims', stats.claims_open], ['Escalated claims', stats.claims_escalated], ['Escalated returns', stats.returns_escalated], ['Open reports', stats.reports_open]].map(([k, v]) => (
            <div key={k} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12 }}>
              <div style={{ fontSize: 11, color: '#888' }}>{k}</div>
              <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{v}</div>
            </div>
          ))}
          <div style={{ gridColumn: '1 / -1', background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Orders by status</div>
            {Object.entries(stats.orders_by_status || {}).map(([st, row]) => (
              <div key={st} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '3px 0' }}><span>{st}</span><span>{row.count} · {moneyish(row.amount)}</span></div>
            ))}
          </div>
        </div>
      )}
      {view === 'claims' && (claims && claims.length ? <ClaimList claims={claims} loaded onOpen={onOpenClaim} /> : <div style={{ color: '#888', fontSize: 14 }}>No escalated claims</div>)}
      {view === 'reports' && (
        <div>
          {(!reports || !reports.length) && <div style={{ color: '#888', fontSize: 14 }}>No open reports</div>}
          {(reports || []).map(r => (
            <div key={r.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{r.subject_label || r.subject_type} · {r.reason || r.status}</div>
              <div style={{ fontSize: 12, color: '#666', margin: '4px 0 8px' }}>{r.details || r.body || ''}{r.reporter_name ? ' — ' + r.reporter_name : ''}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => act('/api/admin/reports/' + r.id, { status: 'reviewed' })} style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: '#111', color: '#fff', fontSize: 12 }}>Mark reviewed</button>
                <button type="button" onClick={() => act('/api/admin/reports/' + r.id, { status: 'dismissed' })} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Dismiss</button>
                {r.subject_type === 'listing' && r.subject_id ? <button type="button" onClick={() => act('/api/admin/listings/' + r.subject_id + '/hide', {})} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Hide listing</button> : null}
              </div>
            </div>
          ))}
        </div>
      )}
      {view === 'returns' && (
        <div>
          {!rets.length && <div style={{ color: '#888', fontSize: 14 }}>No escalated returns</div>}
          {rets.map(r => (
            <div key={r.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ fontWeight: 600, fontSize: 14 }}>{r.title || 'Return'} · {r.status}</div>
              <div style={{ fontSize: 12, color: '#666', margin: '4px 0 8px' }}>{r.buyer_name} → {r.seller_name} · {r.reason && r.reason.replace(/_/g, ' ')}{r.decline_reason ? ' · declined: ' + r.decline_reason : ''}</div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" onClick={() => { if (window.confirm('Refund this order to the buyer?')) act('/api/admin/returns/' + r.id + '/refund', { action: 'refund' }) }} style={{ padding: '6px 12px', borderRadius: 8, border: 'none', background: '#111', color: '#fff', fontSize: 12 }}>Resolve: refund</button>
                <button type="button" onClick={() => act('/api/admin/returns/' + r.id + '/dismiss', { action: 'dismiss' })} style={{ padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Dismiss</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {view === 'users' && (
        <div>
          <form onSubmit={searchUsers} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input value={qUser} onChange={e => setQUser(e.target.value)} placeholder="Search name, email or username" style={{ flex: 1, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10 }} />
            <button type="submit" style={{ padding: '10px 14px', borderRadius: 10, border: 'none', background: '#111', color: '#fff', fontWeight: 600 }}>Search</button>
          </form>
          {users.map(u => (
            <div key={u.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ fontWeight: 600 }}>{u.name || u.username || u.email} {u.is_demo ? '· demo' : ''}{u.is_admin ? ' · admin' : ''}</div>
              <div style={{ fontSize: 12, color: '#666' }}>{u.email} · id {u.id.slice(0, 8)}{u.suspended_at ? ' · SUSPENDED: ' + (u.suspend_reason || '') : ''}</div>
              {!u.is_admin && !u.suspended_at && <button type="button" onClick={() => { const reason = window.prompt('Reason for suspension?'); if (!reason) return; act('/api/admin/users/' + u.id + '/suspend', { reason }) }} style={{ marginTop: 8, padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Suspend</button>}
              {u.suspended_at && !u.is_admin && <button type="button" onClick={() => act('/api/admin/users/' + u.id + '/unsuspend', { action: 'unsuspend' })} style={{ marginTop: 8, padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Unsuspend</button>}
            </div>
          ))}
        </div>
      )}
      {view === 'listings' && (
        <div>
          <form onSubmit={searchLots} style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
            <input value={qLot} onChange={e => setQLot(e.target.value)} placeholder="Search title, brand or id" style={{ flex: 1, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10 }} />
            <button type="submit" style={{ padding: '10px 14px', borderRadius: 10, border: 'none', background: '#111', color: '#fff', fontWeight: 600 }}>Search</button>
          </form>
          {listings.map(l => (
            <div key={l.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
              <div style={{ fontWeight: 600 }}>{l.title} · {l.status}</div>
              <div style={{ fontSize: 12, color: '#666' }}>{l.brand || '—'} · {l.seller_name || l.seller_email} · {l.id.slice(0, 8)}</div>
              {l.status !== 'hidden' && l.status !== 'deleted' && <button type="button" onClick={() => { if (window.confirm('Hide this listing from the shop?')) act('/api/admin/listings/' + l.id + '/hide', {}) }} style={{ marginTop: 8, padding: '6px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12 }}>Hide listing</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

const RETURN_REASON_OPTS = [
  ['changed_mind', 'Changed my mind'],
  ['doesnt_fit', "Doesn't fit"],
  ['not_as_described', 'Not as described'],
  ['damaged', 'Damaged'],
  ['other', 'Other'],
]

function ReturnPanel({ order, isSeller, onReload }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('changed_mind')
  const [note, setNote] = useState('')
  const [tracking, setTracking] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  if (!order) return null
  const retId = order.return_id
  const st = order.return_status
  const call = async (path, body) => {
    setBusy(true); setMsg('')
    const res = await apiFetch(path, { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body || {}) })
    const d = await res.json()
    setBusy(false)
    if (d.error) { setMsg(d.error); return }
    setOpen(false)
    onReload && onReload()
  }
  const box = { marginTop: 10, padding: 10, background: '#f7f5f1', borderRadius: 10, fontSize: 12, color: '#333' }
  const btn = { padding: '8px 12px', borderRadius: 8, border: '1px solid #ddd', background: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }
  if (!retId && !order.can_return) {
    if (!isSeller && order.return_policy && order.return_policy !== 'none' && (order.status === 'delivered' || order.status === 'picked_up' || order.status === 'confirmed') && order.return_deadline && order.return_deadline < Date.now()/1000)
      return <div style={{ ...box, color: '#888' }}>The {order.return_window_days}-day return window has closed.</div>
    return null
  }
  if (!retId && order.can_return && !isSeller) {
    return (
      <div style={box}>
        {!open ? <button type="button" onClick={() => setOpen(true)} style={btn}>Request a return</button> : (
          <div>
            <div style={{ fontWeight: 600, marginBottom: 6 }}>Request a return ({returnPolicyLabel(order.return_policy)})</div>
            <select value={reason} onChange={e => setReason(e.target.value)} style={{ width: '100%', padding: 8, borderRadius: 8, border: '1px solid #ddd', marginBottom: 6 }}>
              {RETURN_REASON_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
            {msg && <div style={{ color: '#c00', marginBottom: 6 }}>{msg}</div>}
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" disabled={busy} onClick={() => call('/api/returns', { order_id: order.id, reason })} style={{ ...btn, background: '#111', color: '#fff', borderColor: '#111' }}>{busy ? 'Sending…' : 'Submit request'}</button>
              <button type="button" onClick={() => setOpen(false)} style={btn}>Cancel</button>
            </div>
          </div>
        )}
      </div>
    )
  }
  if (!retId) return null
  const label = { requested: 'Return requested', accepted: 'Return accepted — ship it back', declined: 'Return declined', shipped: 'Return in transit', received: 'Return received', refunded: 'Refunded', escalated: 'Escalated to a claim' }[st] || st
  return (
    <div style={box}>
      <div style={{ fontWeight: 600, marginBottom: 4 }}>{label}</div>
      {order.return_reason ? <div style={{ color: '#666', marginBottom: 6 }}>Reason: {(RETURN_REASON_OPTS.find(x => x[0] === order.return_reason) || [0, order.return_reason])[1]}</div> : null}
      {order.return_decline_reason ? <div style={{ color: '#666', marginBottom: 6 }}>Seller: {order.return_decline_reason}</div> : null}
      {order.return_tracking_number ? <div style={{ marginBottom: 6 }}>Return tracking: {order.return_carrier || ''} {order.return_tracking_number}{order.return_tracking_url ? <> · <a href={order.return_tracking_url} target="_blank" rel="noopener noreferrer" style={{ color: '#1557c0' }}>Track</a></> : null}</div> : null}
      {msg && <div style={{ color: '#c00', marginBottom: 6 }}>{msg}</div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
        {isSeller && st === 'requested' && (
          <>
            <button type="button" disabled={busy} onClick={() => call('/api/returns/' + order.return_id + '/action', { action: 'accept' })} style={{ ...btn, background: '#111', color: '#fff', borderColor: '#111' }}>Accept return</button>
            <button type="button" disabled={busy} onClick={() => { const why = window.prompt('Optional note for the buyer:'); if (why === null) return; call('/api/returns/' + order.return_id + '/action', { action: 'decline', reason: why }) }} style={btn}>Decline</button>
          </>
        )}
        {!isSeller && st === 'accepted' && (
          <>
            <input placeholder="Return tracking number" value={tracking} onChange={e => setTracking(e.target.value)} style={{ flex: 1, minWidth: 140, padding: 8, borderRadius: 8, border: '1px solid #ddd' }} />
            <button type="button" disabled={busy} onClick={() => call('/api/returns/' + order.return_id + '/action', { action: 'ship', tracking_number: tracking, carrier: detectCarrier(tracking) })} style={{ ...btn, background: '#111', color: '#fff', borderColor: '#111' }}>Add tracking</button>
          </>
        )}
        {isSeller && (st === 'shipped' || st === 'accepted') && (
          <button type="button" disabled={busy} onClick={() => { if (!window.confirm('Confirm you received the returned item? This refunds the buyer.')) return; call('/api/returns/' + order.return_id + '/action', { action: 'receive' }) }} style={{ ...btn, background: '#111', color: '#fff', borderColor: '#111' }}>Confirm return received</button>
        )}
        {!isSeller && st === 'declined' && (
          <button type="button" disabled={busy} onClick={() => call('/api/returns/' + order.return_id + '/action', { action: 'escalate' })} style={btn}>Escalate to a claim</button>
        )}
      </div>
    </div>
  )
}

function OrderCard({ order, onAction, onClaim, onViewClaim, onReview, onCheckout, onReload }) {
  const [carrier, setCarrier] = useState('')
  const [tracking, setTracking] = useState('')
  const [busy, setBusy] = useState(false)
  const [stars, setStars] = useState(0)
  const [reviewText, setReviewText] = useState('')
  const [reviewBusy, setReviewBusy] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const [localReview, setLocalReview] = useState(null)
  const isSeller = order.role === 'seller'
  const refunded = order.status === 'refunded'
  const pickup = order.shipping_type === 'pickup'
  const baseSteps = pickup
    ? [{ key: 'pending', label: 'Order placed', at: 'created_at' }, { key: 'picked_up', label: 'Picked up', at: 'picked_up_at' }, { key: 'confirmed', label: 'Pickup confirmed', at: 'confirmed_at' }]
    : ORDER_STEPS
  const current = refunded ? (pickup ? 1 : 2) : baseSteps.findIndex(s => s.key === order.status)
  const steps = refunded ? [...baseSteps.slice(0, pickup ? 2 : 3), { key: 'refunded', label: 'Refunded', at: 'refunded_at' }] : baseSteps
  const guessedCarrier = detectCarrier(tracking) || carrier
  const trackHref = order.tracking_url || trackingUrl(order.carrier, order.tracking_number)
  const other = isSeller ? order.buyer_name || 'Buyer' : order.seller_name || 'Seller'
  const act = async (action, body) => {
    setBusy(true)
    await onAction(order.id, action, body)
    setBusy(false)
  }
  const btn = { padding: '10px 16px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' }
  const input = { flex: 1, minWidth: 0, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 13 }
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 14, marginBottom: 10, border: '1px solid #eee' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 4 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{order.title}</div>
        <div style={{ fontSize: 14, fontWeight: 600, color: isSeller ? '#2a7' : '#111' }}>${((isSeller ? order.amount : order.total) / 100).toFixed(2)}</div>
      </div>
      <div style={{ fontSize: 12, color: '#888', marginBottom: 12 }}>
        {isSeller ? 'Sold to' : 'Bought from'} {other} · Order #{order.id.slice(0, 8)}{order.source === 'offer' ? ' · accepted offer' : order.source === 'auction' ? ' · auction won' : (order.item_count > 1 ? ` · bundle of ${order.item_count}` : '')}
      </div>
      {(order.items || []).length > 1 && (
        <div style={{ marginBottom: 12, padding: '8px 10px', background: '#f8f8f8', borderRadius: 8, fontSize: 12, color: '#333' }}>
          {order.items.map(it => (
            <div key={it.lot_id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '3px 0' }}>
              <img src={lotThumb(it.image_keys)} alt="" style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover', background: '#f0ebe6' }} loading="lazy" decoding="async" />
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</span>
              <span>{money(it.price)}</span>
            </div>
          ))}
          {order.discount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#1b6b45', borderTop: '1px solid #eee', marginTop: 4, paddingTop: 4 }}><span>Bundle discount ({order.discount_percent}%)</span><span>−{money(order.discount)}</span></div>
          )}
          {!isSeller && (
            <div style={{ borderTop: '1px solid #eee', marginTop: 4, paddingTop: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Items after discount</span><span>{money(order.amount)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Buyer Protection fee</span><span>{money(order.fee)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Combined shipping</span><span>{order.shipping ? money(order.shipping) : 'Free'}</span></div>
            </div>
          )}
        </div>
      )}
      <div style={{ marginBottom: 12 }}>
        {steps.map((step, i) => {
          const done = i <= current || (refunded && i === 3) || (step.key === 'delivered' && !!order.delivered_at)
          return (
            <div key={step.key} style={{ display: 'flex', gap: 10, alignItems: 'stretch' }}>
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 16 }}>
                <div style={{ width: 12, height: 12, borderRadius: '50%', marginTop: 3, background: done ? '#2a7' : '#fff', border: '2px solid ' + (done ? '#2a7' : '#ccc'), boxSizing: 'border-box' }} />
                {i < steps.length - 1 && <div style={{ flex: 1, width: 2, background: i < current ? '#2a7' : '#e5e5e5', minHeight: 14 }} />}
              </div>
              <div style={{ paddingBottom: 8, fontSize: 13, color: done ? '#111' : '#aaa', fontWeight: i === current || (refunded && i === 3) ? 600 : 400 }}>
                {step.label}
                {done && order[step.at] ? <span style={{ color: '#888', fontWeight: 400 }}> · {fmtDate(order[step.at])}</span> : null}
                {step.key === 'shipped' && done && (order.carrier || order.tracking_number) && (
                  <div style={{ fontSize: 12, color: '#666', fontWeight: 400 }}>
                    {[order.carrier, order.tracking_number && ('Tracking ' + order.tracking_number)].filter(Boolean).join(' · ')}
                    {trackHref && order.tracking_number ? <div><a href={trackHref} target="_blank" rel="noopener noreferrer" style={{ color: '#1557c0' }}>Track package</a></div> : null}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {order.status === 'awaiting_checkout' && !isSeller && (
        <div style={{ marginBottom: 10, padding: 12, background: '#faf8f3', border: '1px solid #efe6d0', borderRadius: 10 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 4 }}>Complete checkout</div>
          <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>Add a shipping address so the seller can ship. You'll see the item, Buyer Protection fee, and shipping total first.</div>
          <button type="button" onClick={() => onCheckout && onCheckout({ orderId: order.id })} style={btn}>Check out</button>
        </div>
      )}
      {order.status === 'awaiting_checkout' && isSeller && (
        <div style={{ fontSize: 12, color: '#888', marginBottom: 8 }}>Waiting for the buyer to complete checkout and add a shipping address.</div>
      )}
      {isSeller && order.ship_line1 && (
        <div style={{ marginBottom: 10, padding: 10, background: '#f8f8f8', borderRadius: 8, fontSize: 12, color: '#333', whiteSpace: 'pre-line' }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Ship to</div>
          {formatShipAddr(order)}
        </div>
      )}
      {isSeller && order.status === 'pending' && !pickup && (
        <div>
          {order.ship_by ? <div style={{ fontSize: 12, color: (order.ship_by < Date.now()/1000 && !order.shipped_at) ? '#a11' : '#666', marginBottom: 6 }}>Ship by {fmtDate(order.ship_by)}{order.handling_days ? ` · ${order.handling_days}-day handling` : ''}</div> : null}
          <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
            <input placeholder="Carrier (auto-detected)" value={carrier} onChange={e => setCarrier(e.target.value)} style={input} />
            <input placeholder="Tracking number" value={tracking} onChange={e => setTracking(e.target.value)} style={input} />
          </div>
          {detectCarrier(tracking) && !carrier ? <div style={{ fontSize: 12, color: '#1b6b45', marginBottom: 8 }}>Detected {detectCarrier(tracking)}</div> : null}
          <button disabled={busy} onClick={() => act('ship', { carrier: carrier || detectCarrier(tracking) || undefined, tracking_number: tracking })} style={btn}>Mark as shipped</button>
        </div>
      )}
      {isSeller && order.status === 'pending' && pickup && (
        <button disabled={busy} onClick={() => act('pickup')} style={btn}>Mark as picked up</button>
      )}
      {order.status === 'shipped' && (
        <button disabled={busy} onClick={() => act('deliver')} style={btn}>Mark as delivered</button>
      )}
      {!isSeller && order.status === 'delivered' && !order.claim_active && (
        <button disabled={busy} onClick={() => act('confirm')} style={{ ...btn, background: '#2a7' }}>Confirm I received it</button>
      )}
      {!isSeller && order.status === 'picked_up' && !order.claim_active && (
        <button disabled={busy} onClick={() => act('confirm')} style={{ ...btn, background: '#2a7' }}>Confirm I picked it up</button>
      )}
      {!isSeller && order.status === 'pending' && <div style={{ fontSize: 12, color: '#888' }}>{pickup ? 'Waiting for pickup. The seller will mark it when you collect the item.' : 'Waiting for the seller to ship.'}</div>}
      {isSeller && (order.status === 'delivered' || order.status === 'picked_up') && <div style={{ fontSize: 12, color: '#888' }}>Waiting for the buyer to confirm {pickup ? 'pickup' : 'receipt'}.</div>}
      {order.status === 'confirmed' && <div style={{ fontSize: 12, color: '#2a7', fontWeight: 600 }}>Order complete</div>}
      {order.status === 'confirmed' && (() => {
        const mine = localReview || order.my_review
        const who = isSeller ? (order.buyer_name || 'the buyer') : (order.seller_name || 'the seller')
        if (mine) return <div style={{ marginTop: 10, fontSize: 13, color: '#444' }}>You rated {who} <StarRating value={mine.rating} size={14} />{mine.body ? <div style={{ color: '#666', marginTop: 4 }}>“{mine.body}”</div> : null}</div>
        if (order.can_review) return (
          <div style={{ marginTop: 12, padding: 12, background: '#faf8f3', border: '1px solid #efe6d0', borderRadius: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Leave a review of {who}</div>
            <div style={{ fontSize: 12, color: '#888', marginBottom: 8 }}>You have until {fmtDate(order.review_deadline)}. Reviews can't be edited later.</div>
            <StarRating value={stars} onChange={setStars} size={22} />
            <textarea value={reviewText} onChange={e => setReviewText(e.target.value)} maxLength={2000} rows={2} placeholder="How did it go? (optional)" style={{ width: '100%', marginTop: 8, padding: 10, border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 13, fontFamily: 'inherit', boxSizing: 'border-box', resize: 'vertical' }} />
            {reviewError && <div style={{ color: '#c00', fontSize: 12, marginTop: 4 }}>{reviewError}</div>}
            <button disabled={reviewBusy} onClick={async () => {
              if (!stars) { setReviewError('Choose a star rating'); return }
              setReviewBusy(true); setReviewError('')
              const d = await onReview(order.id, stars, reviewText)
              setReviewBusy(false)
              if (d && d.error) setReviewError(d.error)
              else if (d && d.review) setLocalReview(d.review)
            }} style={{ ...btn, marginTop: 8 }}>Submit review</button>
          </div>
        )
        return null
      })()}
      {order.their_review && <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>{isSeller ? (order.buyer_name || 'Buyer') : (order.seller_name || 'Seller')} rated you <StarRating value={order.their_review.rating} size={13} />{order.their_review.body ? ` — “${order.their_review.body}”` : ''}</div>}
      {order.claim_id && (
        <div onClick={() => onViewClaim && onViewClaim(order.claim_id)} style={{ marginTop: 8, padding: '8px 10px', borderRadius: 8, fontSize: 12, cursor: 'pointer', background: order.claim_active ? '#fff8e6' : '#f5f5f5', border: '1px solid ' + (order.claim_active ? '#f0d58a' : '#e5e5e5') }}>
          🛡 Claim: <b>{CLAIM_STATUS_LABEL[order.claim_status] || order.claim_status}</b>{order.claim_active ? ' · payout on hold' : ''} · View →
        </div>
      )}
      {refunded && <div style={{ fontSize: 12, color: '#c00', fontWeight: 600, marginTop: 6 }}>{isSeller ? 'Order refunded to the buyer' : `Refunded ${money(order.total)} to your balance`}</div>}
      <ReturnPanel order={order} isSeller={isSeller} onReload={onReload} />
      {!isSeller && order.can_claim && onClaim && (
        <button onClick={() => onClaim(order)} style={{ marginTop: 8, padding: '6px 12px', background: '#fff', border: '1px solid #ddd', borderRadius: 8, fontSize: 12, cursor: 'pointer' }}>🛡 Open a claim{order.claim_deadline ? ` (until ${fmtDate(order.claim_deadline)})` : ''}</button>
      )}
    </div>
  )
}


function emptyAddr() {
  return { name: '', line1: '', line2: '', city: '', state: '', zip: '', country: 'US' }
}

function AddressFields({ value, onChange }) {
  const set = (k, v) => onChange({ ...value, [k]: v })
  const input = { padding: '12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 16, outline: 'none', width: '100%', boxSizing: 'border-box', minHeight: 44 }
  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <input placeholder="Full name" value={value.name} onChange={e => set('name', e.target.value)} style={input} />
      <input placeholder="Address line 1" value={value.line1} onChange={e => set('line1', e.target.value)} style={input} />
      <input placeholder="Address line 2 (optional)" value={value.line2} onChange={e => set('line2', e.target.value)} style={input} />
      <input placeholder="City" value={value.city} onChange={e => set('city', e.target.value)} style={input} />
      <div style={{ display: 'flex', gap: 8 }}>
        <input placeholder="State" value={value.state} onChange={e => set('state', e.target.value)} style={{ ...input, flex: 1, minWidth: 0 }} />
        <input placeholder="ZIP" value={value.zip} onChange={e => set('zip', e.target.value)} style={{ ...input, flex: 1, minWidth: 0 }} />
      </div>
      <input placeholder="Country" value={value.country} onChange={e => set('country', e.target.value)} style={input} />
    </div>
  )
}

function CheckoutModal({ lotId, orderId, bundle, onClose, onDone }) {
  useLockBody()
  const [quote, setQuote] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [addr, setAddr] = useState(emptyAddr())
  const [addressId, setAddressId] = useState('')
  const [saveAddress, setSaveAddress] = useState(true)
  const load = async () => {
    let res
    if (bundle) {
      res = await apiFetch('/api/bundles/quote', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ lot_ids: bundle.lotIds, seller_id: bundle.sellerId }) })
    } else {
      const qs = orderId ? ('order_id=' + encodeURIComponent(orderId)) : ('lot_id=' + encodeURIComponent(lotId))
      res = await apiFetch('/api/checkout?' + qs, { headers: authHeaders() })
    }
    const d = await res.json()
    if (d.error) { setError(d.error); return }
    setQuote(d)
    const def = (d.addresses || []).find(a => a.is_default) || (d.addresses || [])[0]
    if (def) {
      setAddressId(def.id)
      setAddr({ name: def.name, line1: def.line1, line2: def.line2 || '', city: def.city, state: def.state, zip: def.zip, country: def.country || 'US' })
    }
  }
  useEffect(() => { load().catch(() => setError('Could not load checkout')) }, [lotId, orderId, bundle && bundle.lotIds.join(',')])
  const submit = async () => {
    setBusy(true); setError('')
    const pickup = quote && quote.shipping_type === 'pickup'
    const body = { save_address: pickup ? false : saveAddress }
    if (orderId) body.order_id = orderId
    else if (bundle) { body.lot_ids = bundle.lotIds; body.seller_id = bundle.sellerId }
    else body.lot_id = lotId
    if (!pickup) {
      if (addressId) body.address_id = addressId
      else body.address = addr
    } else body.pickup = true
    const res = await apiFetch(bundle ? '/api/bundles/checkout' : '/api/checkout', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body) })
    const d = await res.json()
    setBusy(false)
    if (d.error) { setError(d.error); return }
    onDone(d)
  }
  const pick = (id) => {
    if (!id) { setAddressId(''); return }
    const a = (quote.addresses || []).find(x => x.id === id)
    setAddressId(id)
    if (a) setAddr({ name: a.name, line1: a.line1, line2: a.line2 || '', city: a.city, state: a.state, zip: a.zip, country: a.country || 'US' })
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 400, display: 'flex', alignItems: 'stretch', justifyContent: 'center', padding: 0, overflow: 'hidden' }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 0, maxWidth: 440, width: '100%', maxHeight: '100dvh', height: '100dvh', overflow: 'auto', padding: '20px 20px calc(20px + env(safe-area-inset-bottom, 0px))' }} onClick={e => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div style={{ fontSize: 20, fontWeight: 700 }}>Checkout</div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: '#999' }}>×</button>
        </div>
        {error && <div style={{ color: '#c00', fontSize: 13, marginBottom: 10 }}>{error}</div>}
        {quote && (
          <>
            {quote.items ? (
              <>
                <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 2 }}>Bundle of {quote.item_count} items</div>
                <div style={{ fontSize: 12, color: '#888', marginBottom: 8 }}>{quote.seller_name ? ('Sold by ' + quote.seller_name) : ''}</div>
                <div style={{ marginBottom: 10 }}>
                  {quote.items.map(it => (
                    <div key={it.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '5px 0', borderTop: '1px solid #f3f3f3' }}>
                      <img src={lotThumb(it.image_keys)} alt="" style={{ width: 36, height: 36, borderRadius: 6, objectFit: 'cover', background: '#f0ebe6' }} loading="lazy" decoding="async" />
                      <div style={{ flex: 1, minWidth: 0, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</div>
                      <div style={{ fontSize: 13 }}>{money(it.price)}</div>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 4 }}>{quote.lot && quote.lot.title}</div>
                <div style={{ fontSize: 12, color: '#888', marginBottom: 12 }}>{quote.lot && quote.lot.seller_name ? ('Sold by ' + quote.lot.seller_name) : ''}</div>
              </>
            )}
            <div style={{ padding: '10px 12px', background: '#f3faf6', border: '1px solid #cfe9db', borderRadius: 10, fontSize: 13, marginBottom: 14 }}>
              {quote.items ? (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Items ({quote.item_count})</span><span>{money(quote.subtotal)}</span></div>
                  {quote.discount > 0 && <div style={{ display: 'flex', justifyContent: 'space-between', color: '#1b6b45' }}><span>Bundle discount ({quote.discount_percent}%)</span><span>−{money(quote.discount)}</span></div>}
                </>
              ) : (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Item</span><span>{money(quote.item_price)}</span></div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>Buyer Protection fee</span><span>{money(quote.fee)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{quote.items ? 'Combined shipping' : 'Shipping'}{quote.shipping_type === 'pickup' ? ' (pickup)' : ''}</span><span>{quote.shipping ? money(quote.shipping) : 'Free'}</span></div>
              {quote.shipping_label ? <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>{quote.shipping_label}</div> : null}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px solid #cfe9db', marginTop: 6, paddingTop: 6 }}><span>Total</span><span>{money(quote.total)}</span></div>
              <div style={{ fontSize: 11, color: '#888', marginTop: 8 }}>This checkout records the order on your Lot-ly ledger. Card payments (Stripe) can be added later; you are not charged for real money here.</div>
            </div>
            {quote.shipping_type === 'pickup' ? (
              <div style={{ marginBottom: 8, padding: 12, background: '#f6f4f1', borderRadius: 10, fontSize: 13 }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>Local pickup</div>
                <div>{(quote.lot && quote.lot.pickup_city) ? ('Pick up in ' + quote.lot.pickup_city) : (quote.shipping_label || 'Arrange pickup with the seller.')}</div>
                <div style={{ fontSize: 12, color: '#666', marginTop: 4 }}>No shipping address is needed.</div>
              </div>
            ) : (
              <>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Shipping address</div>
            {(quote.addresses || []).length > 0 && (
              <select value={addressId} onChange={e => pick(e.target.value)} style={{ width: '100%', marginBottom: 8, padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14 }}>
                <option value="">New address</option>
                {quote.addresses.map(a => <option key={a.id} value={a.id}>{a.name} — {a.line1}, {a.city}{a.is_default ? ' (default)' : ''}</option>)}
              </select>
            )}
            <AddressFields value={addr} onChange={(v) => { setAddr(v); setAddressId('') }} />
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, fontSize: 13, color: '#444' }}>
              <input type="checkbox" checked={saveAddress} onChange={e => setSaveAddress(e.target.checked)} />
              Save this address to my account
            </label>
              </>
            )}
            <button type="button" disabled={busy} onClick={submit} style={{ width: '100%', marginTop: 16, padding: '14px 16px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>{busy ? 'Working…' : ('Confirm · ' + money(quote.total))}</button>
          </>
        )}
      </div>
    </div>
  )
}

function ReportModal({ target, onClose, onDone }) {
  useLockBody()
  const [reason, setReason] = useState('spam')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    setBusy(true); setError('')
    const body = { reason, note, subject_type: target.type }
    if (target.type === 'listing') body.lot_id = target.lot.id
    else body.user_id = (target.user && target.user.id) || target.user_id
    const res = await apiFetch('/api/reports', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body) })
    const d = await res.json()
    setBusy(false)
    if (d.error) { setError(d.error); return }
    onDone(d)
  }
  const label = target.type === 'listing' ? (target.lot && target.lot.title) : (target.user && (target.user.name || 'this user'))
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 220, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 20, maxWidth: 400, width: '100%', padding: 24 }} onClick={e => e.stopPropagation()}>
        <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Report {target.type === 'listing' ? 'listing' : 'user'}</div>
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

function AddressBook() {
  const [addresses, setAddresses] = useState([])
  const [form, setForm] = useState(emptyAddr())
  const [error, setError] = useState('')
  const load = () => apiFetch('/api/addresses', { headers: authHeaders() }).then(r => r.json()).then(d => setAddresses(d.addresses || [])).catch(() => {})
  useEffect(() => { load() }, [])
  const save = async () => {
    setError('')
    const res = await apiFetch('/api/addresses', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ ...form, is_default: addresses.length === 0 }) })
    const d = await res.json()
    if (d.error) { setError(d.error); return }
    setForm(emptyAddr()); load()
  }
  const remove = async (id) => { await apiFetch('/api/addresses/' + id, { method: 'DELETE', headers: authHeaders() }); load() }
  const makeDefault = async (id) => { await apiFetch('/api/addresses/' + id + '/default', { method: 'POST', headers: authHeaders(true), body: '{}' }); load() }
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Saved addresses</div>
      {addresses.length === 0 && <div style={{ color: '#888', fontSize: 14, marginBottom: 12 }}>No saved addresses yet. Add one for faster checkout.</div>}
      {addresses.map(a => (
        <div key={a.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 10, padding: 12, marginBottom: 8, fontSize: 13, whiteSpace: 'pre-line' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <div>{formatShipAddr(a)}{a.is_default ? <span style={{ color: '#2a7', fontWeight: 600 }}> · Default</span> : null}</div>
            <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
              {!a.is_default && <button type="button" onClick={() => makeDefault(a.id)} style={{ background: 'none', border: 'none', color: '#555', cursor: 'pointer', fontSize: 12 }}>Default</button>}
              <button type="button" onClick={() => remove(a.id)} style={{ background: 'none', border: 'none', color: '#c00', cursor: 'pointer', fontSize: 12 }}>Delete</button>
            </div>
          </div>
        </div>
      ))}
      <div style={{ marginTop: 12, background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Add an address</div>
        <AddressFields value={form} onChange={setForm} />
        {error && <div style={{ color: '#c00', fontSize: 13, marginTop: 6 }}>{error}</div>}
        <button type="button" onClick={save} style={{ marginTop: 10, padding: '10px 16px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Save address</button>
      </div>
    </div>
  )
}

function lotThumb(keys) {
  return lotImageSrc(keys, 0, { w: 200 })
}

function timeAgo(ts) {
  if (!ts) return ''
  const diff = Math.floor(Date.now() / 1000) - ts
  if (diff < 60) return 'now'
  if (diff < 3600) return Math.floor(diff / 60) + 'm'
  if (diff < 86400) return Math.floor(diff / 3600) + 'h'
  if (diff < 7 * 86400) return Math.floor(diff / 86400) + 'd'
  return new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const NOTIF_PREF_LABELS = {
  offer_received: 'New offers',
  offer_accepted: 'Offers accepted',
  offer_declined: 'Offers declined',
  offer_countered: 'Offers countered',
  item_sold: 'Item sold',
  order_shipped: 'Order shipped',
  order_delivered: 'Order delivered',
  order_confirmed: 'Order confirmed',
  auction_won: 'Auction won',
  auction_outbid: 'Outbid',
  auction_ended: 'Auction ended',
  new_message: 'New messages',
  claim_opened: 'Claims opened',
  claim_updated: 'Claim updates',
  claim_resolved: 'Claims resolved',
  review_received: 'Reviews received',
  new_follower: 'New followers',
  checkout_needed: 'Checkout needed',
  offer_expired: 'Expired offers',
  saved_search_match: 'Saved search matches',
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
}

function NotificationList({ items, loaded, onOpen, empty = 'No notifications yet' }) {
  if (loaded && (!items || items.length === 0)) return <div style={{ color: '#888', fontSize: 14, padding: '8px 2px' }}>{empty}</div>
  return (
    <div>
      {(items || []).map(n => (
        <div key={n.id} onClick={() => onOpen && onOpen(n)} style={{ background: n.read_at ? '#fff' : '#f6f3ee', borderRadius: 12, padding: 12, marginBottom: 8, border: '1px solid #eee', cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ fontSize: 14, fontWeight: n.read_at ? 500 : 700 }}>{n.title}</div>
            <div style={{ fontSize: 11, color: '#999', flexShrink: 0 }}>{timeAgo(n.created_at)}</div>
          </div>
          {n.body ? <div style={{ fontSize: 13, color: '#555', marginTop: 4, lineHeight: 1.4 }}>{n.body}</div> : null}
        </div>
      ))}
    </div>
  )
}

function NotificationBell({ unread, items, loaded, onToggle, open, onOpen, onSeeAll, onMarkAll }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) onToggle(false) }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open, onToggle])
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button type="button" aria-label="Notifications" onClick={() => onToggle(!open)} style={{ background: 'transparent', border: 'none', color: '#fff', fontSize: 20, cursor: 'pointer', padding: '10px 10px', position: 'relative', lineHeight: 1, minWidth: 44, minHeight: 44 }}>
        🔔
        {unread > 0 && <span style={{ position: 'absolute', top: -4, right: -4, background: '#c00', color: '#fff', borderRadius: 8, padding: '0 5px', fontSize: 10, fontWeight: 700, minWidth: 16, textAlign: 'center' }}>{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div style={{ position: 'absolute', right: 0, top: '100%', marginTop: 8, width: 340, maxWidth: 'calc(100vw - 24px)', background: '#fff', color: '#111', borderRadius: 14, border: '1px solid #e5e5e5', boxShadow: '0 12px 40px rgba(0,0,0,0.25)', zIndex: 80, overflow: 'hidden' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 14px', borderBottom: '1px solid #eee' }}>
            <div style={{ fontSize: 14, fontWeight: 700 }}>Notifications</div>
            {unread > 0 && <button type="button" onClick={onMarkAll} style={{ background: 'none', border: 'none', color: '#555', fontSize: 12, cursor: 'pointer', fontWeight: 600 }}>Mark all read</button>}
          </div>
          <div style={{ maxHeight: 360, overflowY: 'auto', padding: 10 }}>
            <NotificationList items={items} loaded={loaded} onOpen={onOpen} empty="You're all caught up." />
          </div>
          <div onClick={onSeeAll} style={{ padding: '10px 14px', borderTop: '1px solid #eee', fontSize: 13, fontWeight: 600, textAlign: 'center', cursor: 'pointer' }}>See all</div>
        </div>
      )}
    </div>
  )
}

function NotificationsPage({ items, loaded, hasMore, loadingMore, onOpen, onLoadMore, onMarkAll, unread }) {
  const [prefs, setPrefs] = useState(null)
  const [prefSaved, setPrefSaved] = useState('')
  useEffect(() => {
    if (!getToken()) return
    apiJson('/api/notifications/prefs').then(d => { if (d.prefs) setPrefs(d.prefs) }).catch(() => {})
  }, [])
  const togglePref = async (type, on) => {
    const next = { ...(prefs || {}), [type]: on }
    setPrefs(next)
    const d = await apiJson('/api/notifications/prefs', { method: 'PUT', json: true, body: JSON.stringify({ prefs: next }) })
    if (d.prefs) setPrefs(d.prefs)
    setPrefSaved('Saved')
    setTimeout(() => setPrefSaved(''), 1200)
  }
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <div style={{ fontSize: 16, fontWeight: 700 }}>Notifications</div>
        {unread > 0 && <button type="button" onClick={onMarkAll} style={{ background: '#fff', border: '1px solid #ddd', borderRadius: 10, padding: '8px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer' }}>Mark all read</button>}
      </div>
      <NotificationList items={items} loaded={loaded} onOpen={onOpen} />
      {hasMore && <button type="button" onClick={onLoadMore} disabled={loadingMore} style={{ display: 'block', margin: '8px auto 16px', padding: '10px 18px', borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>{loadingMore ? 'Loading…' : 'Load more'}</button>}
      <div style={{ marginTop: 20, background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 14 }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 4 }}>Notification types {prefSaved ? <span style={{ color: '#1b6b45', fontWeight: 500, fontSize: 12 }}>{prefSaved}</span> : null}</div>
        <div style={{ fontSize: 12, color: '#888', marginBottom: 10 }}>Turn off types you don't want in the bell. On by default.</div>
        {prefs && Object.keys(NOTIF_PREF_LABELS).map(t => (
          <label key={t} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderTop: '1px solid #f2f2f2', fontSize: 13, cursor: 'pointer' }}>
            <span>{NOTIF_PREF_LABELS[t]}</span>
            <input type="checkbox" checked={prefs[t] !== false} onChange={e => togglePref(t, e.target.checked)} />
          </label>
        ))}
      </div>
    </div>
  )
}

function ConversationList({ convs, loaded, onOpen }) {
  if (loaded && convs.length === 0) return <div style={{ color: '#888', fontSize: 14, padding: '8px 2px' }}>No messages yet. Open a listing and tap "Message seller" to start a conversation.</div>
  return (
    <div>
      {convs.map(c => (
        <div key={c.id} onClick={() => onOpen(c.id)} style={{ display: 'flex', gap: 12, alignItems: 'center', background: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, border: '1px solid #eee', cursor: 'pointer' }}>
          <img src={lotThumb(c.lot_image_keys)} alt="" style={{ width: 52, height: 52, borderRadius: 8, objectFit: 'cover', flexShrink: 0, background: '#f0ebe6' }} loading="lazy" decoding="async" />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ fontSize: 14, fontWeight: c.unread ? 700 : 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.other_name}</div>
              <div style={{ fontSize: 11, color: '#999', flexShrink: 0 }}>{timeAgo(c.last_at)}</div>
            </div>
            <div style={{ fontSize: 12, color: '#888', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.lot_title || 'General'}</div>
            <div style={{ fontSize: 13, color: c.unread ? '#111' : '#777', fontWeight: c.unread ? 600 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.last_kind === 'system' ? '' : (c.last_from_me ? 'You: ' : '')}{c.last_body}</div>
          </div>
          {c.unread > 0 && <div style={{ background: '#c00', color: '#fff', borderRadius: 10, minWidth: 20, height: 20, padding: '0 6px', fontSize: 11, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box' }}>{c.unread}</div>}
        </div>
      ))}
    </div>
  )
}

function MessageThread({ convId, onBack, onChanged, user, onRespondOffer }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const [threadOffers, setThreadOffers] = useState([])
  const endRef = useRef(null)
  const lastCount = useRef(0)
  const base = '/api/conversations/' + encodeURIComponent(convId)
  const convDot = String(convId || '').indexOf('.')
  const threadLotId = convDot > 0 && convId.slice(0, convDot) !== 'none' ? convId.slice(0, convDot) : null
  const threadOtherId = convDot > 0 ? convId.slice(convDot + 1) : ''

  const loadThreadOffers = async () => {
    if (!threadLotId) { setThreadOffers([]); return }
    try {
      const res = await apiFetch('/api/offers?lot_id=' + encodeURIComponent(threadLotId), { headers: authHeaders() })
      const d = await res.json()
      setThreadOffers(d.offers || [])
    } catch { /* keep previous */ }
  }

  const load = async () => {
    try {
      const res = await apiFetch(base + '/messages', { headers: authHeaders() })
      const d = await res.json()
      if (d.error) { setError(d.error); return }
      setError('')
      setData(d)
      if (d.messages.some(m => !m.mine && !m.read_at)) {
        apiFetch(base + '/read', { method: 'POST', headers: authHeaders() }).then(() => onChanged && onChanged()).catch(() => {})
      }
    } catch { setError('Could not load messages') }
  }

  useEffect(() => {
    setData(null)
    setThreadOffers([])
    lastCount.current = 0
    load()
    loadThreadOffers()
    const id = setInterval(() => { load(); loadThreadOffers() }, 8000)
    return () => clearInterval(id)
  }, [convId])

  useEffect(() => {
    if (data && data.messages.length !== lastCount.current) {
      lastCount.current = data.messages.length
      endRef.current && endRef.current.scrollIntoView({ block: 'end' })
    }
  }, [data])

  const send = async () => {
    const body = text.trim()
    if (!body || sending) return
    setSending(true)
    try {
      const res = await apiFetch(base + '/messages', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ body }) })
      const d = await res.json()
      if (d.error) setError(d.error)
      else {
        setText('')
        setData(prev => prev ? { ...prev, messages: [...prev.messages, d.message] } : prev)
        onChanged && onChanged()
      }
    } catch { setError('Could not send message') }
    setSending(false)
  }

  const conv = data && data.conversation
  const msgs = data ? data.messages : []
  const lastMineIdx = msgs.map(m => m.mine).lastIndexOf(true)
  let lastDay = ''
  const wrapRef = useRef(null)
  const [paneH, setPaneH] = useState(320)
  useEffect(() => {
    const upd = () => {
      const vv = window.visualViewport
      const vh = vv ? vv.height : window.innerHeight
      const top = wrapRef.current ? wrapRef.current.getBoundingClientRect().top : 180
      const nav = 64
      setPaneH(Math.max(220, Math.floor(vh - top - nav)))
    }
    upd()
    window.addEventListener('resize', upd)
    window.visualViewport && window.visualViewport.addEventListener('resize', upd)
    window.visualViewport && window.visualViewport.addEventListener('scroll', upd)
    return () => {
      window.removeEventListener('resize', upd)
      window.visualViewport && window.visualViewport.removeEventListener('resize', upd)
      window.visualViewport && window.visualViewport.removeEventListener('scroll', upd)
    }
  }, [convId, msgs.length])
  return (
    <div ref={wrapRef} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 14, overflow: 'hidden', display: 'flex', flexDirection: 'column', height: paneH }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 12, borderBottom: '1px solid #eee', flexShrink: 0 }}>
        <button onClick={onBack} aria-label="Back to messages" style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', padding: 0, minWidth: 44, minHeight: 44 }}>‹</button>
        {conv && conv.lot && <img src={lotThumb(conv.lot.image_keys)} alt="" style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover' }} loading="lazy" decoding="async" />}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600 }}>{conv ? conv.other_name : 'Loading...'}</div>
          {conv && conv.lot && <div style={{ fontSize: 12, color: '#888', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{conv.lot.title} · ${(conv.lot.current_bid / 100).toFixed(2)}</div>}
        </div>
      </div>
      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: 12, background: '#faf9f7', WebkitOverflowScrolling: 'touch' }}>
        {data && msgs.length === 0 && <div style={{ textAlign: 'center', color: '#999', fontSize: 13, marginTop: 40 }}>No messages yet. Say hello!</div>}
        {msgs.map((m, i) => {
          const day = new Date(m.created_at * 1000).toDateString()
          const showDay = day !== lastDay
          lastDay = day
          return (
            <div key={m.id}>
              {showDay && <div style={{ textAlign: 'center', fontSize: 11, color: '#aaa', margin: '8px 0' }}>{new Date(m.created_at * 1000).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</div>}
              {m.kind === 'system' ? (
                <div style={{ textAlign: 'center', margin: '10px 16px', fontSize: 12, color: '#666', background: '#eef3ee', borderRadius: 10, padding: '8px 10px', lineHeight: 1.45 }}>{m.body}</div>
              ) : (
              <div style={{ display: 'flex', justifyContent: m.mine ? 'flex-end' : 'flex-start', marginBottom: 6 }}>
                <div style={{ maxWidth: '78%' }}>
                  <div style={{ background: m.mine ? '#111' : '#fff', color: m.mine ? '#fff' : '#111', border: m.mine ? 'none' : '1px solid #eee', borderRadius: 16, padding: '8px 12px', fontSize: 14, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.body}</div>
                  <div style={{ fontSize: 10, color: '#aaa', marginTop: 2, textAlign: m.mine ? 'right' : 'left' }}>
                    {new Date(m.created_at * 1000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
                    {m.kind === 'auto' ? ' · Automatic reply' : ''}{m.mine && i === lastMineIdx && m.read_at ? ' · Seen' : ''}
                  </div>
                </div>
              </div>
              )}
            </div>
          )
        })}
        <div ref={endRef} />
      </div>
      {error && <div style={{ color: '#c00', fontSize: 12, padding: '6px 12px' }}>{error}</div>}
      {threadLotId && user && onRespondOffer ? groupOfferChains(threadOffers.filter(o => o.buyer_id === threadOtherId || (o.buyer_id === user.id && o.seller_id === threadOtherId))).map(chain => (
        <div key={(chain[0] && (chain[0].chain_id || chain[0].id))} style={{ padding: '8px 10px 0' }}>
          <OfferChainCard chain={chain} user={user} onRespond={async (id, action, amount) => { await onRespondOffer(id, action, amount); loadThreadOffers() }} />
        </div>
      )) : null}
      <div style={{ display: 'flex', gap: 8, padding: 10, borderTop: '1px solid #eee', flexShrink: 0 }}>
        <textarea value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} rows={1} maxLength={2000} placeholder="Write a message..." style={{ flex: 1, resize: 'none', padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16, fontFamily: 'inherit', minHeight: 44 }} />
        <button onClick={send} disabled={sending || !text.trim()} style={{ padding: '0 18px', minHeight: 44, minWidth: 64, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer', opacity: sending || !text.trim() ? 0.5 : 1 }}>Send</button>
      </div>
    </div>
  )
}

const money = (c, d = 2) => '$' + ((c || 0) / 100).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })

function priceDropActive(lot) {
  if (!lot) return false
  const t = Number(lot.price_dropped_at) || 0
  const prev = Number(lot.previous_price) || 0
  const cur = Number(lot.current_bid) || 0
  return t > 0 && prev > cur && (Math.floor(Date.now() / 1000) - t) < 7 * 86400
}
function PriceView({ lot, compact }) {
  if (!lot) return null
  const dropped = priceDropActive(lot)
  const cur = compact ? '$' + Math.round((lot.current_bid || 0) / 100) : money(lot.current_bid)
  const old = compact ? '$' + Math.round((lot.previous_price || 0) / 100) : money(lot.previous_price)
  return (
    <div>
      {dropped && <div style={{ fontSize: 10, fontWeight: 700, color: '#9a3412', background: '#ffedd5', display: 'inline-block', padding: '1px 6px', borderRadius: 8, marginBottom: 3 }}>Price dropped</div>}
      <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', flexWrap: 'wrap' }}>
        {dropped && <span style={{ fontSize: compact ? 12 : 16, color: '#999', textDecoration: 'line-through', fontWeight: 500 }}>{old}</span>}
        <span style={{ fontSize: compact ? 15 : 26, fontWeight: 700 }}>{cur}</span>
      </div>
    </div>
  )
}
function defaultSearchName(f) {
  const bits = []
  if (f && f.q) bits.push(f.q)
  if (f && f.category && f.category !== 'All') bits.push(f.category)
  if (f && f.brand) bits.push(f.brand)
  if (f && f.type === 'fixed') bits.push('Buy now')
  if (f && f.type === 'auction') bits.push('Auction')
  if (f && f.condition) bits.push(String(f.condition).replace(/-/g, ' '))
  if (f && (f.min_price || f.max_price)) {
    const a = f.min_price ? '$' + Math.round(Number(f.min_price) / 100) : ''
    const b = f.max_price ? '$' + Math.round(Number(f.max_price) / 100) : ''
    bits.push(a && b ? a + '–' + b : a ? 'From ' + a : 'Up to ' + b)
  }
  return bits.join(' · ') || 'Saved search'
}
function offerTimeLeft(expiresAt) {
  if (!expiresAt) return ''
  const sec = expiresAt - Math.floor(Date.now() / 1000)
  if (sec <= 0) return 'Expired'
  if (sec < 3600) return Math.max(1, Math.floor(sec / 60)) + 'm left'
  if (sec < 86400) return Math.floor(sec / 3600) + 'h left'
  return Math.floor(sec / 86400) + 'd left'
}
function groupOfferChains(offers) {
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
function OfferChainCard({ chain, user, onRespond }) {
  const [counter, setCounter] = useState('')
  const [busy, setBusy] = useState(false)
  const latest = chain[chain.length - 1]
  const act = async (action, amount) => {
    if (busy) return
    setBusy(true)
    try { await onRespond(latest.id, action, amount) } finally { setBusy(false); setCounter('') }
  }
  const statusColor = { pending: '#a67c52', accepted: '#2a7', declined: '#c00', expired: '#888', countered: '#888' }
  return (
    <div style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, border: '1px solid #eee' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{latest.title}</div>
        <div style={{ fontSize: 12, color: statusColor[latest.status] || '#888', fontWeight: 600, textTransform: 'capitalize', flexShrink: 0 }}>{latest.status}{latest.status === 'pending' && latest.expires_at ? ' · ' + offerTimeLeft(latest.expires_at) : ''}</div>
      </div>
      {latest.list_price ? <div style={{ fontSize: 12, color: '#888', marginBottom: 8 }}>List price {money(latest.list_price)}{latest.min_offer_cents ? ' · Min offer ' + money(latest.min_offer_cents) : ''}</div> : null}
      {chain.map((o, i) => (
        <div key={o.id} style={{ fontSize: 13, color: '#333', marginBottom: 4, paddingLeft: i ? 8 : 0, borderLeft: i ? '2px solid #eee' : 'none' }}>
          <span style={{ fontWeight: 600 }}>{(o.from_role || 'buyer') === 'seller' ? 'Seller' : (o.buyer_id === (user && user.id) ? 'You' : (o.buyer_name || 'Buyer'))}</span>
          {' offered '}
          <span style={{ fontWeight: 700 }}>{money(o.amount)}</span>
          {o.status !== 'pending' && o.id !== latest.id ? <span style={{ color: '#888' }}> · {o.status}</span> : null}
        </div>
      ))}
      {latest.can_accept || latest.can_decline || latest.can_counter ? (
        <div style={{ marginTop: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {latest.can_accept && <button disabled={busy} onClick={() => act('accepted')} style={{ padding: '6px 12px', background: '#2a7', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12, cursor: 'pointer' }}>Accept</button>}
            {latest.can_decline && <button disabled={busy} onClick={() => act('declined')} style={{ padding: '6px 12px', background: '#c00', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12, cursor: 'pointer' }}>Decline</button>}
          </div>
          {latest.can_counter && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
              <input type="number" step="0.01" min="0" placeholder="Counter amount" value={counter} onChange={e => setCounter(e.target.value)} style={{ flex: 1, padding: '8px 10px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 13 }} />
              <button disabled={busy || !counter} onClick={() => act('countered', counter)} style={{ padding: '6px 12px', background: '#111', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12, cursor: 'pointer' }}>Counter</button>
            </div>
          )}
          <div style={{ fontSize: 11, color: '#999', marginTop: 6 }}>Round {latest.round || 1} of 3</div>
        </div>
      ) : null}
    </div>
  )
}
function SavedSearchesPage({ searches, onOpen, onDelete, onRename }) {
  const [renaming, setRenaming] = useState(null)
  const [name, setName] = useState('')
  if (!searches) return <div style={{ color: '#888', fontSize: 14 }}>Loading…</div>
  if (searches.length === 0) return <div style={{ color: '#888', fontSize: 14 }}>No saved searches yet. Run a search and tap “Save search”.</div>
  return (
    <div>
      <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Saved searches</div>
      {searches.map(s => (
        <div key={s.id} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 8 }}>
          {renaming === s.id ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={name} onChange={e => setName(e.target.value)} style={{ flex: 1, padding: '8px 10px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 14 }} />
              <button onClick={() => { onRename(s.id, name); setRenaming(null) }} style={{ padding: '6px 12px', background: '#111', color: '#fff', border: 'none', borderRadius: 6, fontSize: 12 }}>Save</button>
            </div>
          ) : (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
              <div onClick={() => onOpen(s)} style={{ cursor: 'pointer', flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>{s.name}</div>
                <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{defaultSearchName(s.filters)}{s.filters && s.filters.q && s.name !== s.filters.q ? '' : ''}</div>
              </div>
              <button onClick={() => { setRenaming(s.id); setName(s.name) }} style={{ background: 'none', border: '1px solid #ddd', borderRadius: 6, padding: '4px 8px', fontSize: 12, cursor: 'pointer' }}>Rename</button>
              <button onClick={() => onDelete(s.id)} style={{ background: 'none', border: '1px solid #ddd', borderRadius: 6, padding: '4px 8px', fontSize: 12, cursor: 'pointer', color: '#c00' }}>Delete</button>
            </div>
          )}
        </div>
      ))}
    </div>
  )
}


function StatTile({ label, value, sub, onClick, accent }) {
  return (
    <div onClick={onClick} style={{ background: '#fff', borderRadius: 10, padding: 12, border: '1px solid ' + (accent || '#eee'), cursor: onClick ? 'pointer' : 'default' }}>
      <div style={{ fontSize: 11, color: '#888' }}>{label}</div>
      <div style={{ fontSize: 20, fontWeight: 700 }}>{value}</div>
      {sub ? <div style={{ fontSize: 11, color: '#999', marginTop: 2 }}>{sub}</div> : null}
    </div>
  )
}

function SalesChart({ daily }) {
  const max = Math.max(1, ...daily.map(d => d.revenue))
  const total = daily.reduce((n, d) => n + d.revenue, 0)
  const count = daily.reduce((n, d) => n + d.sales, 0)
  const W = 300, H = 90, bw = W / daily.length
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #eee', marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>Sales, last 30 days</div>
        <div style={{ fontSize: 12, color: '#666' }}>{count} {count === 1 ? 'sale' : 'sales'} · {money(total)}</div>
      </div>
      <svg viewBox={`0 0 ${W} ${H + 14}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
        <line x1="0" y1={H} x2={W} y2={H} stroke="#e5e5e5" />
        {daily.map((d, i) => {
          const h = d.revenue ? Math.max(3, (d.revenue / max) * (H - 6)) : 0
          return (
            <g key={d.date}>
              <rect x={i * bw + 1} y={H - h} width={bw - 2} height={h} rx="1.5" fill="#2a7"><title>{`${d.date}: ${d.sales} sales, ${money(d.revenue)}`}</title></rect>
              {d.revenue === 0 && <rect x={i * bw + 1} y={H - 1.5} width={bw - 2} height="1.5" fill="#ddd" />}
            </g>
          )
        })}
        <text x="0" y={H + 11} fontSize="8" fill="#aaa">{daily[0].date.slice(5)}</text>
        <text x={W} y={H + 11} fontSize="8" fill="#aaa" textAnchor="end">{daily[daily.length - 1].date.slice(5)} (UTC)</text>
      </svg>
      {total === 0 && <div style={{ fontSize: 12, color: '#999', textAlign: 'center', marginTop: 4 }}>No sales in the last 30 days yet</div>}
    </div>
  )
}

function SellerSettings({ onToast }) {
  const [loaded, setLoaded] = useState(false)
  const [err, setErr] = useState('')
  const [tiers, setTiers] = useState([])
  const [customShip, setCustomShip] = useState(false)
  const [shipVal, setShipVal] = useState('')
  const [vac, setVac] = useState(false)
  const [until, setUntil] = useState('')
  const [reply, setReply] = useState('')
  const [maxItems, setMaxItems] = useState(20)
  const [busy, setBusy] = useState('')
  const apply = (st) => {
    setTiers((st.bundle_tiers || []).map(t => ({ min: String(t.min), pct: String(t.pct) })))
    setCustomShip(st.bundle_shipping_cents != null)
    setShipVal(st.bundle_shipping_cents != null ? String(st.bundle_shipping_cents / 100) : '')
    setVac(!!st.vacation_mode)
    setUntil(st.vacation_until && st.vacation_until * 1000 > Date.now() ? new Date(st.vacation_until * 1000).toLocaleDateString('en-CA') : '')
    setReply(st.vacation_message || '')
    if (st.max_bundle_items) setMaxItems(st.max_bundle_items)
  }
  useEffect(() => {
    apiFetch('/api/seller-settings', { headers: authHeaders() }).then(r => r.json()).then(d => {
      if (d.error) setErr(d.error); else { apply(d.settings); setLoaded(true) }
    }).catch(() => setErr('Could not load settings'))
  }, [])
  const save = async (which, body) => {
    setBusy(which); setErr('')
    try {
      const res = await apiFetch('/api/seller-settings', { method: 'PUT', headers: authHeaders(true), body: JSON.stringify(body) })
      const d = await res.json()
      if (d.error) setErr(d.error)
      else { apply(d.settings); onToast && onToast(which === 'bundles' ? 'Bundle discounts saved' : (d.settings.vacation_mode ? 'Vacation mode is on' : 'Vacation mode is off')) }
    } catch { setErr('Could not save') }
    setBusy('')
  }
  const saveBundles = () => {
    const out = tiers.filter(t => t.min !== '' || t.pct !== '').map(t => ({ min: parseInt(t.min, 10), pct: parseInt(t.pct, 10) }))
    save('bundles', { bundle_tiers: out, bundle_shipping_cents: customShip && shipVal !== '' ? Math.round(parseFloat(shipVal) * 100) : null })
  }
  const saveVacation = () => {
    let untilSecs = null
    if (vac && until) {
      const t = new Date(until + 'T23:59:59').getTime()
      if (!Number.isFinite(t)) { setErr('Enter a valid return date'); return }
      untilSecs = Math.floor(t / 1000)
    }
    save('vacation', { vacation_mode: vac, vacation_until: untilSecs, vacation_message: reply })
  }
  const card = { background: '#fff', borderRadius: 12, padding: 16, border: '1px solid #eee', marginBottom: 12 }
  const field = { padding: '9px 10px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 14, fontFamily: 'inherit', boxSizing: 'border-box' }
  const small = { padding: '9px 14px', background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' }
  if (!loaded && !err) return <div style={{ color: '#888', fontSize: 14 }}>Loading settings…</div>
  return (
    <div style={{ marginBottom: 16 }}>
      {err && <div style={{ color: '#c00', fontSize: 13, marginBottom: 10 }}>{err}</div>}
      <div style={card}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>🧺 Bundle discounts</div>
        <div style={{ fontSize: 12, color: '#777', marginBottom: 12, lineHeight: 1.5 }}>Buyers can pick several of your fixed-price listings and get a discount. They pay one shipping charge and one Buyer Protection fee. Leave empty to turn bundle discounts off (buyers can still bundle at no discount).</div>
        {tiers.map((t, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
            <input type="number" min="2" max={maxItems} value={t.min} onChange={e => setTiers(tiers.map((x, k) => k === i ? { ...x, min: e.target.value } : x))} style={{ ...field, width: 64 }} aria-label="Minimum items" />
            <span style={{ fontSize: 13, color: '#555' }}>or more items →</span>
            <input type="number" min="1" max="50" value={t.pct} onChange={e => setTiers(tiers.map((x, k) => k === i ? { ...x, pct: e.target.value } : x))} style={{ ...field, width: 64 }} aria-label="Discount percent" />
            <span style={{ fontSize: 13, color: '#555' }}>% off</span>
            <button type="button" onClick={() => setTiers(tiers.filter((_, k) => k !== i))} aria-label="Remove tier" style={{ marginLeft: 'auto', background: 'none', border: 'none', fontSize: 20, color: '#999', cursor: 'pointer' }}>×</button>
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          {tiers.length < 6 && <button type="button" onClick={() => setTiers([...tiers, { min: String((tiers.length ? parseInt(tiers[tiers.length - 1].min, 10) || 1 : 1) + 1), pct: '' }])} style={{ padding: '7px 12px', background: '#fff', border: '1px solid #ddd', borderRadius: 8, fontSize: 12, cursor: 'pointer' }}>+ Add tier</button>}
          <button type="button" onClick={() => setTiers([{ min: '2', pct: '10' }, { min: '3', pct: '15' }, { min: '5', pct: '20' }])} style={{ padding: '7px 12px', background: '#fff', border: '1px solid #ddd', borderRadius: 8, fontSize: 12, cursor: 'pointer' }}>Use suggested (2+ 10%, 3+ 15%, 5+ 20%)</button>
        </div>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Bundle shipping</div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, marginBottom: 6 }}><input type="radio" checked={!customShip} onChange={() => setCustomShip(false)} /> Highest shipping cost among the items</label>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, marginBottom: 12 }}><input type="radio" checked={customShip} onChange={() => setCustomShip(true)} /> Flat bundle shipping $<input type="number" min="0" step="0.01" value={shipVal} onChange={e => { setShipVal(e.target.value); setCustomShip(true) }} style={{ ...field, width: 80 }} aria-label="Flat bundle shipping" /></label>
        <button type="button" disabled={busy === 'bundles'} onClick={saveBundles} style={{ ...small, opacity: busy === 'bundles' ? 0.6 : 1 }}>Save bundle settings</button>
      </div>
      <div style={card}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>🏝 Vacation mode</div>
        <div style={{ fontSize: 12, color: '#777', marginBottom: 12, lineHeight: 1.5 }}>While you're away your listings are hidden from browse and search. People with a direct link see a "Seller is away" notice and can't buy, bid, or make offers. Messages still arrive and get your automatic reply.</div>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, fontWeight: 600, marginBottom: 10 }}><input type="checkbox" checked={vac} onChange={e => setVac(e.target.checked)} /> I'm on vacation</label>
        {vac && (
          <>
            <div style={{ fontSize: 13, marginBottom: 6 }}>Back on (optional)</div>
            <input type="date" value={until} min={new Date().toLocaleDateString('en-CA')} onChange={e => setUntil(e.target.value)} style={{ ...field, marginBottom: 4 }} />
            <div style={{ fontSize: 11, color: '#888', marginBottom: 10 }}>Vacation mode ends automatically after this day. Leave blank to stay away until you turn it off.</div>
            <div style={{ fontSize: 13, marginBottom: 6 }}>Automatic reply to messages (optional)</div>
            <textarea value={reply} onChange={e => setReply(e.target.value)} maxLength={500} rows={3} placeholder="Hi! I'm away right now and will reply when I'm back." style={{ ...field, width: '100%', resize: 'vertical', marginBottom: 10 }} />
          </>
        )}
        <button type="button" disabled={busy === 'vacation'} onClick={saveVacation} style={{ ...small, opacity: busy === 'vacation' ? 0.6 : 1 }}>Save vacation settings</button>
      </div>
    </div>
  )
}

function SellerDashboard({ stats, myLots, onNav, onSell, onOpenLot, onRelist }) {
  const { narrow } = useMedia()
  if (!stats || stats.error) return <div style={{ color: '#888', fontSize: 14 }}>{stats && stats.error ? stats.error : 'Loading dashboard...'}</div>
  const link = { padding: '10px 14px', background: '#fff', border: '1px solid #ddd', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' }
  return (
    <div style={{ marginBottom: 16 }}>
      {(stats.to_ship > 0 || stats.pendingOffers > 0 || stats.claims_to_respond > 0) && (
        <div style={{ background: '#fff8e6', border: '1px solid #f0d58a', borderRadius: 12, padding: 12, marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Needs your attention</div>
          {stats.to_ship > 0 && <div onClick={() => onNav('orders', 'selling')} style={{ fontSize: 13, cursor: 'pointer', marginBottom: 4 }}>📦 {stats.to_ship} {stats.to_ship === 1 ? 'order' : 'orders'} to ship →</div>}
          {stats.claims_to_respond > 0 && <div onClick={() => onNav('claims')} style={{ fontSize: 13, cursor: 'pointer', marginBottom: 4 }}>🛡 {stats.claims_to_respond} buyer {stats.claims_to_respond === 1 ? 'claim needs' : 'claims need'} your response →</div>}
          {stats.pendingOffers > 0 && <div onClick={() => onNav('offers')} style={{ fontSize: 13, cursor: 'pointer' }}>💬 {stats.pendingOffers} pending {stats.pendingOffers === 1 ? 'offer' : 'offers'} →</div>}
        </div>
      )}
      <div style={{ display: 'grid', gridTemplateColumns: narrow ? '1fr 1fr' : '1fr 1fr 1fr', gap: 8, marginBottom: 8 }}>
        <StatTile label="Available" value={money(stats.balance)} sub="in your balance" accent="#2a7" />
        <StatTile label="Pending payout" value={money(stats.payout_pending)} sub="held until buyer confirms" />
        <StatTile label="Paid out" value={money(stats.payout_completed)} sub="confirmed orders" />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
        <StatTile label="Total sales" value={stats.sales || 0} sub={`${stats.completed || 0} completed`} onClick={() => onNav('orders', 'selling')} />
        <StatTile label="Revenue (net of fees)" value={money(stats.revenue)} sub="item price; buyer pays the fee" />
        <StatTile label="To ship" value={stats.to_ship || 0} sub={`${stats.in_transit || 0} in transit · ${stats.awaiting_confirmation || 0} awaiting confirmation`} onClick={() => onNav('orders', 'selling')} />
        <StatTile label="Pending offers" value={stats.pendingOffers || 0} onClick={() => onNav('offers')} />
        <StatTile label="Active listings" value={stats.active || 0} />
        <StatTile label="Sold listings" value={stats.sold_listings || 0} sub={stats.ended ? `${stats.ended} ended unsold` : undefined} />
        <StatTile label="Listing views" value={(stats.views_total || 0).toLocaleString()} />
        {stats.bundle_orders > 0 && <StatTile label="Bundle orders" value={stats.bundle_orders} sub={`${stats.items_sold || 0} items sold · ${money(stats.bundle_discounts)} in discounts`} />}
      </div>
      <SalesChart daily={stats.daily || []} />
      <div style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #eee', marginBottom: 12 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Top listings</div>
        {(stats.top_listings || []).length === 0 && <div style={{ fontSize: 13, color: '#999' }}>List something to see how it performs.</div>}
        {(stats.top_listings || []).map(t => (
          <div key={t.id} onClick={() => onOpenLot(t.id)} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderTop: '1px solid #f3f3f3', cursor: 'pointer' }}>
            <img src={lotThumb(t.image_keys)} alt="" style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover', background: '#f0ebe6' }} loading="lazy" decoding="async" />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.title}</div>
              <div style={{ fontSize: 11, color: '#888' }}>{t.views} views · {t.offers} offers · {t.bids} bids</div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: 13, fontWeight: 600 }}>{money(t.sold_amount != null ? t.sold_amount : t.price)}</div>
              <div style={{ fontSize: 11, color: t.status === 'sold' ? '#2a7' : '#888', textTransform: 'capitalize' }}>{t.status}</div>
            </div>
          </div>
        ))}
      </div>
      {myLots && myLots.some(l => l.can_relist) && (
        <div style={{ background: '#fff', borderRadius: 12, padding: 14, border: '1px solid #eee', marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Relist ended or refunded items</div>
          {myLots.filter(l => l.can_relist).map(l => (
            <div key={l.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '8px 0', borderTop: '1px solid #f3f3f3' }}>
              <img src={lotThumb(l.image_keys)} alt="" onClick={() => onOpenLot(l.id)} loading="lazy" decoding="async" style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover', background: '#f0ebe6', cursor: 'pointer' }} />
              <div onClick={() => onOpenLot(l.id)} style={{ flex: 1, minWidth: 0, cursor: 'pointer' }}>
                <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.title}</div>
                <div style={{ fontSize: 11, color: '#888' }}>{l.status === 'sold' ? 'Refunded — ready to relist' : l.closed_reason === 'reserve_not_met' ? 'Reserve not met' : 'Ended unsold'}</div>
              </div>
              <button onClick={() => onRelist(l)} style={{ padding: '8px 12px', background: '#111', color: '#fff', border: 'none', borderRadius: 8, fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>Relist</button>
            </div>
          ))}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button onClick={() => onNav('orders', 'selling')} style={link}>Orders</button>
        <button onClick={() => onNav('offers')} style={link}>Offers</button>
        <button onClick={() => onNav('messages')} style={link}>Messages</button>
        <button onClick={onSell} style={{ ...link, background: '#111', color: '#fff', border: 'none' }}>+ New listing</button>
      </div>
    </div>
  )
}

const CLAIM_REASONS = [
  ['not_received', "Item didn't arrive"],
  ['not_as_described', 'Not as described'],
  ['damaged', 'Arrived damaged'],
  ['counterfeit', 'Counterfeit / not authentic'],
  ['other', 'Something else'],
]
const CLAIM_STATUS_LABEL = {
  open: 'Awaiting seller', return_offered: 'Return offered', return_accepted: 'Return accepted', disputed: 'Disputed by seller',
  escalated: 'In Lot-ly review', resolved_refund: 'Refunded', resolved_release: 'Closed, seller paid', withdrawn: 'Withdrawn',
}
const CLAIM_ACTION_LABEL = {
  refund: 'Accept & refund buyer', offer_return: 'Offer a return', dispute: 'Dispute claim', withdraw: 'Withdraw claim',
  accept_return: 'Accept return offer', escalate: 'Escalate to Lot-ly review',
}

function ClaimModal({ order, onClose, onDone }) {
  useLockBody()
  const [reason, setReason] = useState('not_received')
  const [description, setDescription] = useState('')
  const [files, setFiles] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async () => {
    setError('')
    if (description.trim().length < 5) { setError('Please describe the problem'); return }
    setBusy(true)
    try {
      const urls = []
      for (const file of files.slice(0, 5)) {
        const form = new FormData()
        form.append('file', file)
        const up = await (await apiFetch('/api/upload', { method: 'POST', headers: authHeaders(), body: form })).json()
        if (up.key) urls.push(`${API}/api/image/${up.key}`)
      }
      const res = await apiFetch('/api/claims', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ order_id: order.id, reason, description, photo_urls: urls }) })
      const d = await res.json()
      if (d.error) setError(d.error)
      else onDone(d.claim)
    } catch { setError('Could not open the claim') }
    setBusy(false)
  }
  const field = { width: '100%', padding: '12px 14px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 14, boxSizing: 'border-box', fontFamily: 'inherit' }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 250, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 20, maxWidth: 440, width: '100%', maxHeight: '90vh', overflow: 'auto', padding: 22 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
          <div style={{ fontSize: 18, fontWeight: 700 }}>🛡 Open a Buyer Protection claim</div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: '#999' }}>×</button>
        </div>
        <div style={{ fontSize: 13, color: '#666', marginBottom: 14 }}>{order.title} · {money(order.total)}. The seller's payout is held while the claim is open. If it's resolved in your favor you get a full refund ({money(order.total)}) to your balance.</div>
        <div style={{ display: 'grid', gap: 10 }}>
          <select value={reason} onChange={e => setReason(e.target.value)} style={field}>
            {CLAIM_REASONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
          <textarea value={description} onChange={e => setDescription(e.target.value)} rows={4} maxLength={2000} placeholder="What went wrong?" style={{ ...field, resize: 'vertical' }} />
          <label style={{ display: 'block', padding: '12px 14px', border: '1px dashed #ccc', borderRadius: 10, textAlign: 'center', cursor: 'pointer', fontSize: 13, color: '#666' }}>
            {files.length ? `${files.length} photo${files.length > 1 ? 's' : ''} selected` : 'Add photos (optional, up to 5)'}
            <input type="file" accept="image/*" multiple onChange={e => setFiles([...e.target.files].slice(0, 5))} style={{ display: 'none' }} />
          </label>
          {error && <div style={{ color: '#c00', fontSize: 13 }}>{error}</div>}
          <button onClick={submit} disabled={busy} style={{ padding: 14, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer', opacity: busy ? 0.6 : 1 }}>{busy ? 'Submitting...' : 'Submit claim'}</button>
        </div>
      </div>
    </div>
  )
}

function ClaimBadge({ status }) {
  const active = ['open', 'return_offered', 'return_accepted', 'disputed', 'escalated'].includes(status)
  const bad = status === 'resolved_refund'
  return <span style={{ fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 10, background: active ? '#fff3cd' : bad ? '#fde8e8' : '#eee', color: active ? '#8a6100' : bad ? '#a00' : '#555' }}>{CLAIM_STATUS_LABEL[status] || status}</span>
}

function ClaimList({ claims, loaded, onOpen }) {
  if (loaded && claims.length === 0) return <div style={{ color: '#888', fontSize: 14 }}>No claims. If an order goes wrong, open a claim from its order card within 2 days of delivery.</div>
  return (
    <div>
      {claims.map(c => (
        <div key={c.id} onClick={() => onOpen(c.id)} style={{ background: '#fff', borderRadius: 12, padding: 12, marginBottom: 8, border: '1px solid ' + (c.needs_action ? '#f0d58a' : '#eee'), cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
            <div style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.lot_title}</div>
            <ClaimBadge status={c.status} />
          </div>
          <div style={{ fontSize: 12, color: '#888', marginTop: 2 }}>{c.role === 'seller' ? `Claim by ${c.buyer_name || 'buyer'}` : `Your claim vs ${c.seller_name || 'seller'}`} · {String(c.reason).replace(/_/g, ' ')} · {timeAgo(c.updated_at)}</div>
          {c.needs_action && <div style={{ fontSize: 12, color: '#8a6100', fontWeight: 600, marginTop: 4 }}>Needs your response →</div>}
        </div>
      ))}
    </div>
  )
}

function ClaimDetail({ claimId, onBack, onChanged, admin }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [text, setText] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const base = '/api/claims/' + claimId
  const load = async () => {
    try {
      const d = await (await apiFetch(base, { headers: authHeaders() })).json()
      if (d.error) setError(d.error); else { setError(''); setData(d) }
    } catch { setError('Could not load claim') }
  }
  useEffect(() => { setData(null); load(); const id = setInterval(load, 10000); return () => clearInterval(id) }, [claimId])
  const post = async (path, body) => {
    setBusy(true); setError('')
    try {
      const d = await (await apiFetch(base + path, { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body) })).json()
      if (d.error) setError(d.error)
    } catch { setError('Request failed') }
    setBusy(false)
    await load()
    onChanged && onChanged()
  }
  const c = data && data.claim
  const msgs = data ? data.messages : []
  const btn = (bg, fg) => ({ padding: '10px 14px', background: bg, color: fg, border: bg === '#fff' ? '1px solid #ddd' : 'none', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer' })
  const closed = c && !['open', 'return_offered', 'return_accepted', 'disputed', 'escalated'].includes(c.status)
  return (
    <div style={{ background: '#fff', border: '1px solid #eee', borderRadius: 14, overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 12, borderBottom: '1px solid #eee' }}>
        <button onClick={onBack} style={{ background: 'none', border: 'none', fontSize: 22, cursor: 'pointer', padding: '0 6px' }}>‹</button>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c ? c.lot_title : 'Loading...'}</div>
          {c && <div style={{ fontSize: 12, color: '#888' }}>{String(c.reason).replace(/_/g, ' ')} · {money(c.order_total)} · {c.buyer_name || 'Buyer'} vs {c.seller_name || 'Seller'}</div>}
        </div>
        {c && <ClaimBadge status={c.status} />}
      </div>
      {c && (
        <div style={{ padding: 12, fontSize: 13, background: '#faf9f7', borderBottom: '1px solid #eee' }}>
          {(c.status === 'resolved_refund' || c.status === 'resolved_release' || c.status === 'withdrawn') ? (
            <div>{c.status === 'resolved_refund' ? `Resolved: buyer refunded ${money(c.order_total)}.` : c.status === 'resolved_release' ? 'Resolved: funds released to the seller.' : 'The buyer withdrew this claim.'}</div>
          ) : <div>Payout is on hold until this claim is resolved. {c.status === 'escalated' ? 'Lot-ly will review and make a final decision.' : ''}</div>}
          {c.photo_urls.length > 0 && (
            <div style={{ display: 'flex', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
              {c.photo_urls.map(u => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 8 }} /></a>)}
            </div>
          )}
        </div>
      )}
      <div style={{ maxHeight: 320, overflowY: 'auto', padding: 12 }}>
        {msgs.map(m => m.kind === 'event' ? (
          <div key={m.id} style={{ textAlign: 'center', fontSize: 11, color: '#999', margin: '8px 0' }}>{m.body} · {fmtDate(m.created_at)}</div>
        ) : (
          <div key={m.id} style={{ display: 'flex', justifyContent: m.mine ? 'flex-end' : 'flex-start', marginBottom: 6 }}>
            <div style={{ maxWidth: '80%' }}>
              <div style={{ fontSize: 10, color: '#aaa', textAlign: m.mine ? 'right' : 'left', textTransform: 'capitalize' }}>{m.role}</div>
              <div style={{ background: m.mine ? '#111' : '#f3f3f3', color: m.mine ? '#fff' : '#111', borderRadius: 14, padding: '8px 12px', fontSize: 14, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{m.body}</div>
              <div style={{ fontSize: 10, color: '#aaa', textAlign: m.mine ? 'right' : 'left' }}>{fmtDate(m.created_at)}</div>
            </div>
          </div>
        ))}
      </div>
      {error && <div style={{ color: '#c00', fontSize: 12, padding: '0 12px 8px' }}>{error}</div>}
      {c && c.actions.length > 0 && (
        <div style={{ padding: 12, borderTop: '1px solid #eee' }}>
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="Optional note with your action" style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 13, marginBottom: 8 }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {c.actions.filter(a => a !== 'resolve').map(a => (
              <button key={a} disabled={busy} onClick={() => { if (a === 'refund' && !confirm(`Refund the buyer ${money(c.order_total)}? This can't be undone.`)) return; post('/action', { action: a, note }); setNote('') }} style={a === 'refund' ? btn('#c00', '#fff') : a === 'withdraw' || a === 'escalate' || a === 'dispute' ? btn('#fff', '#111') : btn('#111', '#fff')}>{CLAIM_ACTION_LABEL[a]}</button>
            ))}
            {c.actions.includes('resolve') && (
              <>
                <button disabled={busy} onClick={() => { if (confirm(`Refund buyer ${money(c.order_total)}? Seller gets nothing.`)) { post('/resolve', { outcome: 'refund', note }); setNote('') } }} style={btn('#c00', '#fff')}>Refund buyer</button>
                <button disabled={busy} onClick={() => { if (confirm(`Release ${money(c.order_amount)} to the seller?`)) { post('/resolve', { outcome: 'release', note }); setNote('') } }} style={btn('#2a7', '#fff')}>Release to seller</button>
              </>
            )}
          </div>
        </div>
      )}
      {c && !closed && (
        <div style={{ display: 'flex', gap: 8, padding: 10, borderTop: '1px solid #eee' }}>
          <textarea value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (text.trim()) { post('/messages', { body: text }); setText('') } } }} rows={1} maxLength={2000} placeholder="Write a message..." style={{ flex: 1, resize: 'none', padding: '10px 12px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 14, fontFamily: 'inherit' }} />
          <button onClick={() => { if (text.trim()) { post('/messages', { body: text }); setText('') } }} disabled={busy || !text.trim()} style={{ padding: '0 18px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 14, fontWeight: 600, opacity: busy || !text.trim() ? 0.5 : 1 }}>Send</button>
        </div>
      )}
    </div>
  )
}

export default function App() {
  const [lots, setLots] = useState([])
  const [ended, setEnded] = useState([])
  const [myLots, setMyLots] = useState([])
  const [myBids, setMyBids] = useState([])
  const [offers, setOffers] = useState([])
  const [orders, setOrders] = useState([])
  const [orderView, setOrderView] = useState('buying')
  const [convs, setConvs] = useState([])
  const [convsLoaded, setConvsLoaded] = useState(false)
  const [unreadTotal, setUnreadTotal] = useState(0)
  const [claims, setClaims] = useState([])
  const [claimsLoaded, setClaimsLoaded] = useState(false)
  const [openClaimId, setOpenClaimId] = useState(null)
  const [claimOrder, setClaimOrder] = useState(null)
  const [adminClaims, setAdminClaims] = useState([])
  const [stats, setStats] = useState(null)
  const [selected, setSelected] = useState(null)
  const [similarLots, setSimilarLots] = useState([])
  const [moreFromSeller, setMoreFromSeller] = useState([])
  const [recentLots, setRecentLots] = useState(() => loadLocalRecentLots())
  const [recentSearches, setRecentSearches] = useState(() => loadLocalSearches())
  const [watch, setWatch] = useState(() => {
    try { return JSON.parse(localStorage.getItem('lotly-watch') || '[]') } catch { return [] }
  })
  const [watchLots, setWatchLots] = useState([])
  const [toast, setToast] = useState('')
  const [checkout, setCheckout] = useState(null)
  const [bundleSeed, setBundleSeed] = useState(null)
  const [reportTarget, setReportTarget] = useState(null)
  const [adminReports, setAdminReports] = useState([])
  const [adminView, setAdminView] = useState('claims')
  const [loc, setLoc] = useState(() => window.location.pathname + window.location.search)
  const [filters, setFilters] = useState(() => filtersFromSearch(window.location.search))
  const [searchInput, setSearchInput] = useState(() => filtersFromSearch(window.location.search).q || '')
  const [lotTotal, setLotTotal] = useState(0)
  const [lotHasMore, setLotHasMore] = useState(false)
  const [lotCursor, setLotCursor] = useState(null)
  const lotCursorRef = useRef(null)
  const [lotsLoading, setLotsLoading] = useState(false)
  const [lotsLoadingMore, setLotsLoadingMore] = useState(false)
  const [itemError, setItemError] = useState('')
  const sentinelRef = useRef(null)
  const lotSeq = useRef(0)
  const route = parsePath(loc.split('?')[0] || '/', loc.includes('?') ? loc.slice(loc.indexOf('?')) : '')
  const tab = route.name === 'search' ? 'home' : route.name
  const accountSection = route.name === 'account' ? route.section : 'overview'
  const cat = (CATS.find(c => (c.slugs || [])[0] === filters.category) || {}).id || (filters.category ? filters.category : 'All')
  const [showCreate, setShowCreate] = useState(false)
  const [editLot, setEditLot] = useState(null)
  const [savedSearches, setSavedSearches] = useState([])
  const [user, setUser] = useState(null)
  const [showAuth, setShowAuth] = useState(false)
  const [notifOpen, setNotifOpen] = useState(false)
  const [notifItems, setNotifItems] = useState([])
  const [notifLoaded, setNotifLoaded] = useState(false)
  const [notifHasMore, setNotifHasMore] = useState(false)
  const [notifPage, setNotifPage] = useState(1)
  const [notifLoadingMore, setNotifLoadingMore] = useState(false)
  const [unreadNotifs, setUnreadNotifs] = useState(0)
  useLockBody(!!showAuth)
  useEffect(() => {
    const onClear = () => {
      setUser(null)
      setWatch([])
      setWatchLots([])
      setOrders([])
      setOffers([])
      setMyLots([])
      setMyBids([])
      setConvs([])
      setStats(null)
      setClaims([])
      setUnreadTotal(0)
      setUnreadNotifs(0)
      setNotifItems([])
      setNotifOpen(false)
      setSavedSearches([])
      setEditLot(null)
    }
    sessionListeners.add(onClear)
    return () => sessionListeners.delete(onClear)
  }, [])
  const [authMode, setAuthMode] = useState('login')
  const [authEmail, setAuthEmail] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authName, setAuthName] = useState('')
  const [authError, setAuthError] = useState('')

  const itemBgRef = useRef(null)

  const go = (path, replace = false) => {
    const next = path || '/'
    if ((window.location.pathname + window.location.search) === next) {
      setLoc(next)
      return
    }
    const fromItem = /^\/item\//.test(window.location.pathname)
    const toItem = /^\/item\//.test((next.split('?')[0] || '/'))
    if (fromItem && toItem) replace = true
    let state = { fromApp: true }
    if (toItem) {
      const prev = window.history.state || {}
      const bg = fromItem
        ? (prev.itemBg || itemBgRef.current)
        : { path: window.location.pathname + window.location.search || '/', scroll: window.scrollY || window.pageYOffset || 0 }
      if (!fromItem) itemBgRef.current = bg
      state = { fromApp: true, lotOverlay: true, itemBg: bg }
    }
    window.history[replace ? 'replaceState' : 'pushState'](state, '', next)
    setLoc(next)
  }

  const applyFilters = (next, replace = false) => {
    const f = { ...DEFAULT_FILTERS, ...next }
    setFilters(f)
    setSearchInput(f.q || '')
    go(browsePath(f), replace)
  }

  useEffect(() => {
    const onPop = () => setLoc(window.location.pathname + window.location.search)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    if (route.name === 'home' || route.name === 'search') {
      const f = filtersFromSearch(loc.includes('?') ? loc.slice(loc.indexOf('?')) : '')
      setFilters(f)
      setSearchInput(f.q || '')
    }
  }, [loc, route.name])

  useEffect(() => {
    if (route.name === 'account' && !getToken()) setShowAuth(true)
  }, [route.name])

  useEffect(() => {
    if (route.name === 'home' && loc.includes('forgot=1')) { setAuthMode('forgot'); setShowAuth(true); go('/', true) }
  }, [loc])

  useEffect(() => {
    const t = setTimeout(() => {
      if ((searchInput || '') === (filters.q || '')) return
      if (route.name === 'account' || route.name === 'watchlist' || route.name === 'seller') {
        applyFilters({ ...DEFAULT_FILTERS, q: searchInput }, true)
        return
      }
      applyFilters({ ...filters, q: searchInput }, true)
    }, 350)
    return () => clearTimeout(t)
  }, [searchInput])

  const openLot = (lotOrId) => {
    const id = typeof lotOrId === 'string' ? lotOrId : lotOrId && lotOrId.id
    if (!id) return
    if (typeof lotOrId === 'object') setSelected(lotOrId)
    go('/item/' + encodeURIComponent(id))
  }

  const closeLot = () => {
    setSelected(null)
    setItemError('')
    const st = window.history.state || {}
    const bg = st.itemBg || itemBgRef.current
    if (bg && bg.path) itemBgRef.current = bg
    const dest = (bg && bg.path) || '/'
    if (st.lotOverlay && st.fromApp && window.history.length > 1) window.history.back()
    else go(dest, true)
  }

  const shopBundle = (lot) => {
    if (!lot || !lot.seller_id) return
    setBundleSeed({ sellerId: lot.seller_id, lotId: lot.id })
    setSelected(null)
    setItemError('')
    go('/seller/' + encodeURIComponent(lot.seller_id))
  }

  const openSeller = (lotOrId) => {
    const id = typeof lotOrId === 'string' ? lotOrId : lotOrId && lotOrId.seller_id
    if (!id) return
    go('/seller/' + encodeURIComponent(id))
  }

  useEffect(() => {
    if (!selected) return
    pushLocalRecentLot(selected)
    if (!getToken()) setRecentLots(loadLocalRecentLots())
    let seen = []
    try { seen = JSON.parse(sessionStorage.getItem('lotly-viewed') || '[]') } catch {}
    if (seen.includes(selected.id)) return
    sessionStorage.setItem('lotly-viewed', JSON.stringify([...seen, selected.id]))
    apiFetch('/api/lots/' + selected.id + '/view', { method: 'POST', headers: authHeaders() }).catch(() => {})
  }, [selected && selected.id])

  useEffect(() => {
    if (!user) return
    if (accountSection === 'dashboard') loadOrders()
    if (accountSection === 'listings') loadMyLots()
    if (accountSection === 'offers') loadOffers()
    if (accountSection === 'searches') loadSavedSearches()
  }, [accountSection, user && user.id])

  const loadConvs = () => {
    if (!getToken()) return
    apiFetch('/api/conversations')
      .then(r => r.json()).then(d => { if (d.conversations) { setConvs(d.conversations); setUnreadTotal(d.unread_total || 0); setConvsLoaded(true) } }).catch(() => {})
  }

  const loadNotifs = (append = false) => {
    if (!getToken()) return
    const page = append ? notifPage + 1 : 1
    if (append) setNotifLoadingMore(true)
    apiJson('/api/notifications?limit=20&page=' + page).then(d => {
      if (!d.notifications) return
      setUnreadNotifs(d.unread_count || 0)
      setNotifItems(prev => append ? [...prev, ...d.notifications] : d.notifications)
      setNotifPage(page)
      setNotifHasMore(!!d.has_more)
      setNotifLoaded(true)
    }).catch(() => {}).finally(() => setNotifLoadingMore(false))
  }

  const openNotification = async (n) => {
    if (n && n.id && !n.read_at && getToken()) {
      await apiFetch('/api/notifications/' + encodeURIComponent(n.id) + '/read', { method: 'POST', json: true, body: '{}' })
      setNotifItems(prev => prev.map(x => x.id === n.id ? { ...x, read_at: x.read_at || Math.floor(Date.now() / 1000) } : x))
      setUnreadNotifs(c => Math.max(0, c - 1))
    }
    setNotifOpen(false)
    if (n && n.link) go(n.link)
    else go('/account/notifications')
  }

  const markAllNotifs = async () => {
    if (!getToken()) return
    await apiFetch('/api/notifications/read-all', { method: 'POST', json: true, body: '{}' })
    setNotifItems(prev => prev.map(x => ({ ...x, read_at: x.read_at || Math.floor(Date.now() / 1000) })))
    setUnreadNotifs(0)
  }

  useEffect(() => {
    if (!user) return
    loadConvs()
    loadClaims()
    loadNotifs()
    if (user.is_admin) loadAdminClaims()
    const id = setInterval(() => { loadConvs(); loadClaims(); loadNotifs() }, 30000)
    return () => clearInterval(id)
  }, [user && user.id])

  const loadOrders = () => {
    const token = localStorage.getItem('lotly-token')
    if (!token) return
    apiFetch('/api/orders', { headers: { Authorization: 'Bearer ' + token } })
      .then(r => r.json()).then(d => setOrders(d.orders || [])).catch(() => {})
    loadStats()
  }

  const loadStats = () => {
    const token = localStorage.getItem('lotly-token')
    if (!token) return
    apiFetch('/api/stats', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.json()).then(d => setStats(d)).catch(() => {})
    // balance changes when a buyer confirms receipt, so refresh the user too
    apiFetch('/api/me', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.json()).then(d => { if (d.user) setUser(d.user) }).catch(() => {})
    loadMyLots()
  }

  const loadOffers = () => {
    if (!getToken()) return
    apiJson('/api/offers').then(o => { if (o.offers) setOffers(o.offers) }).catch(() => {})
  }

  const loadSavedSearches = () => {
    if (!getToken()) return
    apiFetch('/api/saved-searches', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.searches) setSavedSearches(d.searches) }).catch(() => {})
  }

  const saveSearch = async (name, f) => {
    if (!getToken()) { setShowAuth(true); return false }
    const d = await (await apiFetch('/api/saved-searches', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ name, filters: f || filters }) })).json()
    if (d.error) { setToast(d.error); setTimeout(() => setToast(''), 2500); return false }
    loadSavedSearches()
    return true
  }

  const loadMyLots = () => {
    const token = localStorage.getItem('lotly-token')
    if (!token) return
    apiFetch('/api/my-lots', { headers: { Authorization: 'Bearer ' + token } }).then(r => r.json()).then(d => setMyLots(d.lots || [])).catch(() => {})
  }

  const loadLots = async ({ append } = {}) => {
    if (append && (lotsLoadingMore || !lotHasMore)) return
    const seq = append ? lotSeq.current : ++lotSeq.current
    if (append) setLotsLoadingMore(true)
    else {
      setLotsLoading(true)
      lotCursorRef.current = null
    }
    const qs = new URLSearchParams()
    qs.set('limit', String(LIMIT))
    if (filters.q) qs.set('q', filters.q)
    if (filters.category) qs.set('category', filters.category)
    if (filters.min_price) qs.set('min_price', filters.min_price)
    if (filters.max_price) qs.set('max_price', filters.max_price)
    if (filters.condition) qs.set('condition', filters.condition)
    if (filters.size) qs.set('size', filters.size)
    if (filters.brand) qs.set('brand', filters.brand)
    if (filters.type) qs.set('type', filters.type)
    if (filters.sort && filters.sort !== 'newest') qs.set('sort', filters.sort)
    if (tab === 'following') qs.set('following', '1')
    const cursor = lotCursorRef.current
    if (append && cursor) qs.set('cursor', cursor)
    else if (append) qs.set('page', String(Math.floor(lots.length / LIMIT) + 1 || 2))
    else qs.set('page', '1')
    try {
      const r = await apiFetch('/api/lots?' + qs.toString(), { headers: authHeaders() })
      const d = await r.json()
      if (seq !== lotSeq.current) return
      const next = d.lots || []
      setLots(prev => append ? [...prev, ...next] : next)
      setLotTotal(d.total || 0)
      setLotHasMore(!!d.has_more)
      const nextCursor = d.next_cursor || null
      lotCursorRef.current = nextCursor
      setLotCursor(nextCursor)
    } catch {
      if (seq === lotSeq.current && !append) setLots([])
    }
    if (seq === lotSeq.current) {
      setLotsLoading(false)
      setLotsLoadingMore(false)
    }
  }

  const relistLot = async (lot) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) return
    try {
      const res = await apiFetch('/api/lots/' + lot.id + '/relist', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({}) })
      const data = await res.json()
      if (data.error) { setToast(data.error); setTimeout(() => setToast(''), 2500); return }
      setToast('Relisted')
      setTimeout(() => setToast(''), 2500)
      loadMyLots()
      loadStats()
      loadLots({ append: false })
      if (data.id) openLot(data.id)
    } catch {
      setToast('Could not relist')
      setTimeout(() => setToast(''), 2500)
    }
  }

  const toastMsg = (m) => { setToast(m); setTimeout(() => setToast(''), 2500) }

  const duplicateLot = async (lot) => {
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '/duplicate', { method: 'POST', headers: authHeaders(true) }).then(r => r.json()).catch(() => ({ error: 'Could not duplicate' }))
    if (res.error) return toastMsg(res.error)
    toastMsg('Draft created — sell similar')
    loadMyLots()
    if (res.lot) setEditLot(res.lot)
    go('/account/listings')
  }

  const deleteLot = async (lot) => {
    if (!window.confirm('Delete "' + (lot.title || 'this listing') + '"? This cannot be undone.')) return
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lot.id), { method: 'DELETE', headers: authHeaders() }).then(r => r.json()).catch(() => ({ error: 'Could not delete' }))
    if (res.error) return toastMsg(res.error)
    toastMsg('Listing deleted')
    loadMyLots()
    loadLots({ append: false })
    if (selected && selected.id === lot.id) closeLot()
  }

  const markSoldElsewhere = async (lot) => {
    if (!window.confirm('Mark "' + (lot.title || 'this listing') + '" as sold elsewhere? It will leave the shop.')) return
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '/sold-elsewhere', { method: 'POST', headers: authHeaders(true) }).then(r => r.json()).catch(() => ({ error: 'Could not update' }))
    if (res.error) return toastMsg(res.error)
    toastMsg('Marked sold elsewhere')
    loadMyLots()
    loadLots({ append: false })
    if (res.lot && selected && selected.id === lot.id) setSelected(res.lot)
  }

  const publishLot = async (lot) => {
    const res = await apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '/publish', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({}) }).then(r => r.json()).catch(() => ({ error: 'Could not publish' }))
    if (res.error) {
      toastMsg(res.error)
      if (lot.can_edit) setEditLot(lot)
      return
    }
    toastMsg('Listing published')
    loadMyLots()
    loadLots({ append: false })
    if (res.lot) openLot(res.lot)
  }

  const orderAction = async (orderId, action, body) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) return
    try {
      const res = await apiFetch('/api/orders/' + orderId + '/' + action, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(body || {}) })
      const data = await res.json()
      setToast(data.error || ({ ship: 'Marked as shipped', deliver: 'Marked as delivered', confirm: 'Receipt confirmed' })[action])
    } catch {
      setToast('Could not update order')
    }
    setTimeout(() => setToast(''), 2500)
    loadOrders()
  }

  useEffect(() => {
    let cancelled = false
    const boot = async () => {
      if (!getToken()) return
      const res = await apiFetch('/api/me')
      const d = await res.json().catch(() => ({}))
      if (cancelled) return
      if (!res.ok || !d.user) return
      setUser(d.user)
      migrateAndLoadFavorites()
      loadConvs()
      loadOrders()
      loadNotifs()
      apiJson('/api/my-bids').then(b => { if (b.lots) setMyBids(b.lots) }).catch(() => {})
      loadOffers()
      loadSavedSearches()
    }
    boot()
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (tab === 'account' || tab === 'watchlist' || tab === 'seller') return
    loadLots({ append: false })
  }, [filters.q, filters.category, filters.min_price, filters.max_price, filters.condition, filters.size, filters.brand, filters.type, filters.sort, tab])

  useEffect(() => {
    if (!user) return
    if (tab === 'account' || tab === 'watchlist' || tab === 'seller') return
    loadLots({ append: false })
  }, [user && user.id])

  useEffect(() => {
    if (route.name !== 'item') {
      if (selected) setSelected(null)
      setItemError('')
      const bg = itemBgRef.current
      const here = window.location.pathname + window.location.search
      if (bg && typeof bg.scroll === 'number' && here === bg.path) {
        const y = bg.scroll
        requestAnimationFrame(() => {
          window.scrollTo(0, y)
          requestAnimationFrame(() => window.scrollTo(0, y))
        })
      }
      itemBgRef.current = null
      return
    }
    setItemError('')
    const cached = lots.find(l => l.id === route.id) || myLots.find(l => l.id === route.id) || watchLots.find(l => l.id === route.id)
    if (cached) setSelected(cached)
    apiFetch('/api/lots/' + encodeURIComponent(route.id), { headers: authHeaders() })
      .then(r => r.json())
      .then(d => {
        if (d.lot) {
          setSelected(d.lot)
          setSimilarLots(d.similar || [])
          setMoreFromSeller(d.more_from_seller || [])
        } else { setSelected(null); setSimilarLots([]); setMoreFromSeller([]); setItemError(d.error || 'Listing not found') }
      })
      .catch(() => { setItemError('Could not load listing') })
  }, [route.name, route.id])

  useEffect(() => {
    if (!user) { setRecentLots(loadLocalRecentLots()); setRecentSearches(loadLocalSearches()); return }
    apiFetch('/api/recent-views', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.lots) setRecentLots(d.lots) }).catch(() => {})
    const local = loadLocalRecentLots()
    if (local.length) apiFetch('/api/recent-views', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ lot_ids: local.map(l => l.id) }) }).catch(() => {})
    apiFetch('/api/recent-searches', { headers: authHeaders() }).then(r => r.json()).then(d => {
      if (!d.searches) return
      const merged = [...d.searches.map(x => x.query), ...loadLocalSearches()]
      const seen = new Set()
      const out = []
      for (const q of merged) { const k = String(q).toLowerCase(); if (seen.has(k)) continue; seen.add(k); out.push(q) }
      setRecentSearches(out.slice(0, 12))
    }).catch(() => {})
  }, [user && user.id])

  useEffect(() => {
    const q = (filters.q || '').trim()
    if (q.length < 2) return
    const t = setTimeout(() => {
      pushLocalSearch(q)
      setRecentSearches(loadLocalSearches())
      if (getToken()) apiFetch('/api/recent-searches', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ query: q }) }).catch(() => {})
    }, 800)
    return () => clearTimeout(t)
  }, [filters.q])

  useEffect(() => {
    let title = 'Lot-ly — Buy and sell secondhand'
    let desc = PAGE_META.home.description
    let path = '/'
    if (route.name === 'item' && selected && selected.id === route.id) {
      title = selected.title + ' — $' + (selected.current_bid / 100).toFixed(2) + ' | Lot-ly'
      desc = String(selected.description || title).slice(0, 240)
      path = '/item/' + encodeURIComponent(selected.id)
    } else if (route.name === 'seller') {
      title = 'Seller | Lot-ly'
      desc = 'Shop this seller’s listings on Lot-ly.'
      path = '/seller/' + encodeURIComponent(route.id)
    } else if (route.name === 'search') {
      title = (filters.q ? ('“' + filters.q + '” · ') : '') + 'Search | Lot-ly'
      desc = filters.q ? ('Search results for “' + filters.q + '” on Lot-ly, a secondhand marketplace.') : PAGE_META.search.description
      path = '/search' + (loc.includes('?') ? loc.slice(loc.indexOf('?')) : '')
    } else if (PAGE_META[route.name]) {
      title = PAGE_META[route.name].title
      desc = PAGE_META[route.name].description
      path = route.name === 'home' ? '/' : '/' + route.name
    } else if (route.name === 'account') {
      title = (ACCOUNT_LABELS[route.section] || 'Account') + ' — Account | Lot-ly'
      path = '/account' + (route.section && route.section !== 'overview' ? '/' + route.section : '')
    } else if (route.name === 'watchlist') { title = 'Watchlist | Lot-ly'; path = '/watchlist' }
    else if (route.name === 'following') { title = 'Following | Lot-ly'; path = '/following' }
    document.title = title
    const origin = /lot-ly\.com$/.test(location.hostname) ? location.origin : 'https://lot-ly.com'
    const url = origin + path
    let link = document.querySelector('link[rel="canonical"]')
    if (!link) { link = document.createElement('link'); link.rel = 'canonical'; document.head.appendChild(link) }
    link.href = url
    let md = document.querySelector('meta[name="description"]')
    if (!md) { md = document.createElement('meta'); md.setAttribute('name', 'description'); document.head.appendChild(md) }
    md.setAttribute('content', desc)
  }, [route.name, route.id, route.section, selected, filters.q, loc])

  useEffect(() => {
    if (route.name !== 'watchlist' && route.name !== 'account') return
    if (!getToken()) { if (route.name === 'watchlist') setWatchLots([]); return }
    apiFetch('/api/favorites', { headers: authHeaders() }).then(r => r.json()).then(d => {
      const rows = d.lots || []
      setWatchLots(rows)
      setWatch(rows.map(l => l.id))
    }).catch(() => {})
  }, [route.name, user && user.id])

  useEffect(() => {
    if (!lotHasMore || lotsLoading || lotsLoadingMore || (tab !== 'home' && tab !== 'following')) return
    const el = sentinelRef.current
    if (!el) return
    const io = new IntersectionObserver((entries) => { if (entries[0].isIntersecting) loadLots({ append: true }) }, { rootMargin: '500px' })
    io.observe(el)
    return () => io.disconnect()
  }, [lotHasMore, lotsLoading, lotsLoadingMore, lots.length, tab])

  const [forgotSent, setForgotSent] = useState(false)
  const [forgotBusy, setForgotBusy] = useState(false)
  const doForgot = async () => {
    setAuthError('')
    if (!authEmail.trim()) { setAuthError('Enter your email'); return }
    setForgotBusy(true)
    try {
      await apiFetch('/api/auth/forgot', { method: 'POST', auth: false, json: true, body: JSON.stringify({ email: authEmail.trim() }) })
      setForgotSent(true)
    } catch { setAuthError('Network error. Try again.') }
    setForgotBusy(false)
  }

  const doAuth = async () => {
    setAuthError('')
    const endpoint = authMode === 'login' ? '/api/login' : '/api/register'
    const body = authMode === 'login' 
      ? { email: authEmail, password: authPassword }
      : { email: authEmail, password: authPassword, name: authName }
    if (authMode === 'register' && authPassword.length < 8) { setAuthError('Password must be at least 8 characters.'); return }
    const res = await apiFetch(endpoint, { method: 'POST', auth: false, json: true, body: JSON.stringify(body) })
    const data = await res.json()
    if (data.error) { setAuthError(data.error); return }
    localStorage.setItem('lotly-token', data.token)
    setUser(data.user)
    setShowAuth(false)
    setAuthEmail(''); setAuthPassword(''); setAuthName('')
    migrateAndLoadFavorites(data.token)
  }

  const logout = () => {
    const token = (typeof localStorage !== 'undefined' && localStorage.getItem('lotly-token')) || ''
    if (token) apiFetch('/api/logout', { method: 'POST' }).catch(() => {})
    clearStoredSession()
    setUser(null)
    setWatch([])
    setWatchLots([])
    setNotifOpen(false)
    setUnreadNotifs(0)
    setNotifItems([])
  }

  const migrateAndLoadFavorites = async (token) => {
    const t = token || localStorage.getItem('lotly-token')
    if (!t) return
    let local = []
    try { local = JSON.parse(localStorage.getItem('lotly-watch') || '[]') } catch { local = [] }
    try {
      if (local.length) {
        const d = await (await apiFetch('/api/favorites/migrate', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ lot_ids: local }) })).json()
        const rows = d.lots || []
        setWatchLots(rows)
        setWatch(rows.map(l => l.id))
        localStorage.removeItem('lotly-watch')
        return
      }
      const d = await (await apiFetch('/api/favorites', { headers: { Authorization: 'Bearer ' + t } })).json()
      const rows = d.lots || []
      setWatchLots(rows)
      setWatch(rows.map(l => l.id))
    } catch {}
  }

  const toggleWatch = async (id) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    const on = watch.includes(id)
    setWatch(w => on ? w.filter(x => x !== id) : [...w, id])
    try {
      const res = on
        ? await apiFetch('/api/favorites/' + encodeURIComponent(id), { method: 'DELETE', headers: authHeaders() })
        : await apiFetch('/api/favorites', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ lot_id: id }) })
      const d = await res.json()
      if (d.error) {
        setWatch(w => on ? [...w, id] : w.filter(x => x !== id))
        setToast(d.error)
        setTimeout(() => setToast(''), 2000)
        return
      }
      setLots(prev => prev.map(l => l.id === id ? { ...l, favorited: d.favorited, favorite_count: d.favorite_count } : l))
      setSelected(prev => prev && prev.id === id ? { ...prev, favorited: d.favorited, favorite_count: d.favorite_count } : prev)
      if (on) setWatchLots(prev => prev.filter(l => l.id !== id))
    } catch {
      setWatch(w => on ? [...w, id] : w.filter(x => x !== id))
    }
  }

  const submitReview = async (orderId, rating, body) => {
    try {
      const res = await apiFetch('/api/reviews', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ order_id: orderId, rating, body }) })
      const d = await res.json()
      if (!d.error) loadOrders()
      return d
    } catch {
      return { error: 'Could not submit the review' }
    }
  }

  const openClaim = (order) => {
    if (!getToken()) { setShowAuth(true); return }
    setClaimOrder(order)
  }

  const loadClaims = () => {
    if (!getToken()) return
    apiFetch('/api/claims', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.claims) { setClaims(d.claims); setClaimsLoaded(true) } }).catch(() => {})
  }

  const loadAdminClaims = () => {
    apiFetch('/api/admin/claims', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.claims) setAdminClaims(d.claims) }).catch(() => {})
    apiFetch('/api/admin/reports?status=open', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.reports) setAdminReports(d.reports) }).catch(() => {})
  }

  const claimsChanged = () => { loadClaims(); loadOrders(); if (user && user.is_admin) loadAdminClaims() }

  const respondOffer = async (offerId, action, amount) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) return
    const body = { offer_id: offerId, action }
    if (amount != null && amount !== '') body.amount = amount
    const res = await apiFetch('/api/offers/respond', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body) })
    const d = await res.json()
    if (d.error) { setToast(d.error); setTimeout(() => setToast(''), 2500); loadOffers(); return d }
    const msg = action === 'accepted' ? 'Offer accepted' : action === 'declined' ? 'Offer declined' : action === 'countered' || action === 'counter' ? 'Counter-offer sent' : 'Offer updated'
    setToast(msg)
    setTimeout(() => setToast(''), 2000)
    loadOffers()
    if (action === 'accepted') loadOrders()
    return d
  }

  const sendMessage = (lot) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    if (user && lot.seller_id === user.id) { setToast("That's your own listing"); setTimeout(() => setToast(''), 2000); return }
    const convId = lot.id + '.' + lot.seller_id
    go('/account/messages/' + encodeURIComponent(convId))
  }

  const placePurchase = (lot) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    const id = typeof lot === 'string' ? lot : lot.id
    setCheckout({ lotId: id })
  }

  const openCheckout = (opts) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    setCheckout(opts)
  }

  const openReport = (target) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    setReportTarget(target)
  }

  const toggleBlock = async (seller) => {
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    const id = seller.id || seller
    if (seller.blocked) {
      await apiFetch('/api/blocks/' + encodeURIComponent(id), { method: 'DELETE', headers: authHeaders() })
      setToast('Unblocked')
    } else {
      const d = await (await apiFetch('/api/blocks', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ user_id: id }) })).json()
      setToast(d.error || 'Blocked. You won\u2019t see their listings, and you can\u2019t message, offer, or buy from each other.')
    }
    setTimeout(() => setToast(''), 2500)
    loadLots({ append: false })
  }

  const placeOffer = async (lotId, amount) => {
    if (!amount) return
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    const res = await apiFetch('/api/offers', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify({ lot_id: lotId, amount }) })
    const data = await res.json()
    setToast(data.error || 'Offer sent')
    setTimeout(() => setToast(''), 2000)
    if (!data.error) { closeLot(); loadOffers() }
  }

  const placeBid = async (lotId, amount) => {
    if (!amount) return
    const token = localStorage.getItem('lotly-token')
    if (!token) { setShowAuth(true); return }
    const res = await apiFetch('/api/bids', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ lot_id: lotId, amount }) })
    const data = await res.json()
    setToast(data.error || 'Bid placed')
    setTimeout(() => setToast(''), 2000)
    if (!data.error) {
      apiFetch('/api/lots/' + encodeURIComponent(lotId), { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.lot) setSelected(d.lot) }).catch(() => {})
      loadLots({ append: false })
    }
  }

  const browseLots = tab === 'watchlist' ? watchLots : lots
  const { cols: colCount, narrow, phone } = useMedia()
  const cols = Array.from({ length: colCount }, () => [])
  if (tab === 'home' || tab === 'watchlist' || tab === 'following') browseLots.forEach((lot, i) => cols[i % colCount].push(lot))

  return (
    <div style={{ fontFamily: 'system-ui', background: '#faf9f7', minHeight: '100vh', color: '#1a1a1a', overflowX: 'clip', maxWidth: '100%' }}>
      <header style={{ background: '#0f0f0f', color: '#fff', padding: '16px 16px 14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
          <div style={{ minWidth: 0 }}>
            <div onClick={() => go('/')} style={{ fontSize: narrow ? 26 : 32, fontWeight: 700, letterSpacing: '-0.8px', cursor: 'pointer' }}>Lot-ly</div>
            <div style={{ fontSize: 13, color: '#bbb', marginTop: 4, letterSpacing: '1px' }}>BID. WIN. OWN.</div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: phone ? 0 : 18, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            {!phone && (
              <nav aria-label="Primary" style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                {[['Home', '/'], ['Following', '/following'], ['Watchlist', '/watchlist'], ['Account', user ? '/account' : null]].map(([label, path]) => (
                  <button key={label} type="button" onClick={() => path ? go(path) : (setShowAuth(true), go('/account'))} style={{ background: 'none', border: 'none', color: navItemActive(label, route.name) ? '#fff' : '#bbb', fontWeight: navItemActive(label, route.name) ? 700 : 500, fontSize: 14, cursor: 'pointer', padding: '8px 10px', minHeight: 36 }}>{label}</button>
                ))}
                <button type="button" onClick={() => user ? setShowCreate(true) : setShowAuth(true)} style={{ background: '#fff', color: '#111', border: 'none', borderRadius: 8, fontWeight: 700, fontSize: 13, cursor: 'pointer', padding: '8px 12px', minHeight: 36 }}>Sell</button>
              </nav>
            )}
            {user ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <NotificationBell unread={unreadNotifs} items={notifItems} loaded={notifLoaded} open={notifOpen} onToggle={setNotifOpen} onOpen={openNotification} onSeeAll={() => { setNotifOpen(false); go('/account/notifications') }} onMarkAll={markAllNotifs} />
                {!narrow && <span style={{ fontSize: 14, color: '#ccc', maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.name || user.email}</span>}
                <button onClick={logout} style={{ background: 'transparent', border: '1px solid #444', color: '#aaa', padding: '8px 12px', borderRadius: 8, fontSize: 12, cursor: 'pointer', minHeight: 36 }}>Log out</button>
              </div>
            ) : (
              <button onClick={() => { setShowAuth(true); setAuthMode('login') }} style={{ background: '#fff', color: '#111', border: 'none', padding: '10px 18px', borderRadius: 10, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>Sign in</button>
            )}
          </div>
        </div>
        <SearchBox
          value={searchInput}
          onChange={setSearchInput}
          onSubmit={(q) => applyFilters({ ...(tab === 'home' ? filters : DEFAULT_FILTERS), q }, true)}
          onPickLot={(id) => openLot(id)}
          onPickFilters={(f) => applyFilters({ ...(tab === 'home' ? filters : DEFAULT_FILTERS), ...f }, true)}
          recent={recentSearches}
          onClearRecent={() => { writeJsonKey(RECENT_SEARCH_KEY, []); setRecentSearches([]); if (getToken()) apiFetch('/api/recent-searches', { method: 'DELETE', headers: authHeaders() }).catch(() => {}) }}
        />
      </header>

      {tab === 'home' && <div style={{ background: '#0f0f0f', padding: '0 16px 16px', display: 'flex', gap: 20, overflowX: 'auto', maxWidth: '100%', WebkitOverflowScrolling: 'touch' }}>
        {CATS.map(c => (
          <div key={c.id} onClick={() => applyFilters({ ...filters, category: c.id === 'All' ? '' : (c.slugs[0] || '') })} style={{ color: c.id === cat ? '#fff' : '#777', fontSize: 14, fontWeight: c.id === cat ? 600 : 400, whiteSpace: 'nowrap', cursor: 'pointer', paddingBottom: 4, borderBottom: c.id === cat ? '2px solid #fff' : 'none' }}>
            {c.id}
          </div>
        ))}
      </div>}

      <div style={{ background: '#faf9f7', borderRadius: '24px 24px 0 0', marginTop: -4, padding: phone ? '16px 12px calc(88px + env(safe-area-inset-bottom, 0px))' : '16px 12px 40px' }}>
        {isInfoRoute(route.name) && <Suspense fallback={<Fallback />}><HelpPages page={route.name} onGo={go} /></Suspense>}
        {user && user.suspended && (
          <div style={{ margin: '0 0 12px', padding: '12px 14px', background: '#fdecea', border: '1px solid #f3c0b8', borderRadius: 10, fontSize: 13, color: '#7a1f16' }}>
            This account is suspended{user.suspend_reason ? ': ' + user.suspend_reason : '.'}
          </div>
        )}
        {user && !user.email_verified && route.name !== 'verify-email' && route.name !== 'reset-password' && <VerifyBanner user={user} api={apiFetch} onToast={(m) => { setToast(m); setTimeout(() => setToast(''), 2500) }} />}
        {route.name === 'reset-password' && <ResetPasswordPage token={route.token} api={apiFetch} onGo={go} onDone={(d) => { localStorage.setItem('lotly-token', d.token); setUser(d.user); migrateAndLoadFavorites(d.token); setToast('Password updated — you are signed in'); setTimeout(() => setToast(''), 3000); go('/account') }} />}
        {route.name === 'verify-email' && <VerifyEmailPage token={route.token} api={apiFetch} onGo={go} onVerified={() => setUser(u => u ? { ...u, email_verified: true } : u)} />}
        {route.name === 'unsubscribe' && <UnsubscribePage params={route} api={apiFetch} onGo={go} />}
        {tab === 'account' && user && (
          <div>
            <div style={{ display: 'flex', gap: 8, marginBottom: 16, overflowX: 'auto', maxWidth: '100%', WebkitOverflowScrolling: 'touch', paddingBottom: 4 }}>
              {['overview', 'dashboard', 'listings', 'orders', 'returns', 'claims', 'bids', 'offers', 'messages', 'favorites', 'addresses', 'searches', 'settings', 'notifications', 'email', 'security', ...(user.is_admin ? ['admin'] : [])].map(s => (
                <div key={s} onClick={() => go(s === 'messages' ? '/account/messages' : '/account/' + s)} style={{ padding: '10px 14px', minHeight: 40, borderRadius: 20, background: accountSection === s ? '#111' : '#fff', color: accountSection === s ? '#fff' : '#333', fontSize: 13, fontWeight: 500, cursor: 'pointer', border: '1px solid #eee', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center' }}>{ACCOUNT_LABELS[s] || s}{s === 'claims' && claims.filter(c => c.needs_action).length > 0 ? <span style={{ marginLeft: 6, background: '#c00', color: '#fff', borderRadius: 8, padding: '1px 6px', fontSize: 11 }}>{claims.filter(c => c.needs_action).length}</span> : null}{s === 'admin' && (adminClaims.length + adminReports.length) > 0 ? <span style={{ marginLeft: 6, background: '#c00', color: '#fff', borderRadius: 8, padding: '1px 6px', fontSize: 11 }}>{adminClaims.length + adminReports.length}</span> : null}{s === 'messages' && unreadTotal > 0 ? <span style={{ marginLeft: 6, background: '#c00', color: '#fff', borderRadius: 8, padding: '1px 6px', fontSize: 11 }}>{unreadTotal}</span> : null}{s === 'notifications' && unreadNotifs > 0 ? <span style={{ marginLeft: 6, background: '#c00', color: '#fff', borderRadius: 8, padding: '1px 6px', fontSize: 11 }}>{unreadNotifs}</span> : null}</div>
              ))}
            </div>
          </div>
        )}
        {tab === 'account' && user && accountSection === 'overview' && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ background: '#fff', borderRadius: 12, padding: 16, marginBottom: 12, border: '1px solid #eee' }}>
              <div style={{ fontSize: 13, color: '#888' }}>Balance</div>
              <div style={{ fontSize: 28, fontWeight: 700 }}>${((user.balance || 0) / 100).toFixed(2)}</div>
            </div>
            {stats && !stats.error ? (
              <div style={{ marginBottom: 16 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 6 }}>
                  <StatTile label="Sales" value={stats.sales || 0} onClick={() => go('/account/dashboard')} />
                  <StatTile label="Active listings" value={stats.active || 0} onClick={() => go('/account/listings')} />
                  <StatTile label="Revenue" value={money(stats.revenue, 0)} onClick={() => go('/account/dashboard')} />
                  <StatTile label="Pending offers" value={stats.pendingOffers || 0} onClick={() => go('/account/offers')} />
                </div>
                <div onClick={() => go('/account/dashboard')} style={{ fontSize: 12, color: '#666', cursor: 'pointer', textAlign: 'right' }}>Seller dashboard →</div>
              </div>
            ) : null}
            {(() => {
              const needs = []
              const checkoutDue = orders.filter(o => o.needs_checkout)
              const toShip = orders.filter(o => o.role === 'seller' && o.status === 'pending')
              const reviewDue = orders.filter(o => o.can_review)
              const claimDue = claims.filter(c => c.needs_action)
              checkoutDue.forEach(o => needs.push({ key: 'co-' + o.id, text: 'Complete checkout for “' + o.title + '”', go: () => { setOrderView('buying'); go('/account/orders') } }))
              toShip.forEach(o => needs.push({ key: 'ship-' + o.id, text: 'Ship “' + o.title + '”', go: () => { setOrderView('selling'); go('/account/orders') } }))
              claimDue.forEach(c => needs.push({ key: 'cl-' + c.id, text: 'Respond to a claim on “' + (c.lot_title || 'an order') + '”', go: () => { setOpenClaimId(c.id); go('/account/claims') } }))
              if (stats && stats.pendingOffers > 0) needs.push({ key: 'offers', text: stats.pendingOffers + (stats.pendingOffers === 1 ? ' pending offer' : ' pending offers') + ' to review', go: () => go('/account/offers') })
              reviewDue.forEach(o => needs.push({ key: 'rev-' + o.id, text: 'Leave a review for “' + o.title + '”', go: () => { setOrderView(o.role === 'seller' ? 'selling' : 'buying'); go('/account/orders') } }))
              if (needs.length === 0) return null
              return (
                <div style={{ marginBottom: 16 }}>
                  <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Needs attention</div>
                  {needs.map(n => (
                    <div key={n.key} onClick={n.go} style={{ background: '#fff8e6', border: '1px solid #f0d58a', borderRadius: 10, padding: 12, marginBottom: 8, fontSize: 13, cursor: 'pointer' }}>{n.text} →</div>
                  ))}
                </div>
              )
            })()}
            <div style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>Recent orders</div>
                <div onClick={() => go('/account/orders')} style={{ fontSize: 12, color: '#666', cursor: 'pointer' }}>View all</div>
              </div>
              {orders.length === 0 ? (
                <div style={{ color: '#888', fontSize: 14 }}>No orders yet.</div>
              ) : orders.slice(0, 3).map(o => (
                <div key={o.id} onClick={() => { setOrderView(o.role === 'seller' ? 'selling' : 'buying'); go('/account/orders') }} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, border: '1px solid #eee', display: 'flex', justifyContent: 'space-between', cursor: 'pointer' }}>
                  <div>
                    <div style={{ fontSize: 14 }}>{o.title}</div>
                    <div style={{ fontSize: 12, color: '#888' }}>{o.role === 'seller' ? 'Sold' : 'Bought'} · {o.status === 'awaiting_checkout' ? 'Awaiting checkout' : o.status}</div>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: o.role === 'seller' ? '#2a7' : '#111' }}>${((o.role === 'seller' ? o.amount : o.total) / 100).toFixed(2)}</div>
                </div>
              ))}
            </div>
            <div style={{ marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 600 }}>Recent messages</div>
                <div onClick={() => go('/account/messages')} style={{ fontSize: 12, color: '#666', cursor: 'pointer' }}>View all</div>
              </div>
              {convs.length === 0 ? (
                <div style={{ color: '#888', fontSize: 14 }}>No messages yet.</div>
              ) : convs.slice(0, 3).map(c => (
                <div key={c.id} onClick={() => go('/account/messages/' + encodeURIComponent(c.id))} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, border: '1px solid #eee', cursor: 'pointer' }}>
                  <div style={{ fontSize: 14, fontWeight: c.unread > 0 ? 700 : 500 }}>{c.other_name}</div>
                  <div style={{ fontSize: 12, color: '#888', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.last_body}</div>
                </div>
              ))}
            </div>
          </div>
        )}
        {tab === 'account' && user && accountSection === 'messages' && (
          <div style={{ marginBottom: 16 }}>
            {route.convId
              ? <MessageThread convId={route.convId} onBack={() => { go('/account/messages'); loadConvs() }} onChanged={loadConvs} user={user} onRespondOffer={respondOffer} />
              : <ConversationList convs={convs} loaded={convsLoaded} onOpen={(id) => go('/account/messages/' + encodeURIComponent(id))} />}
          </div>
        )}
        {tab === 'account' && user && accountSection === 'listings' && (
          <MyListings
            lots={myLots}
            onOpen={openLot}
            onEdit={(lot) => setEditLot(lot)}
            onCreate={() => setShowCreate(true)}
            onDuplicate={duplicateLot}
            onDelete={deleteLot}
            onSoldElsewhere={markSoldElsewhere}
            onPublish={publishLot}
          />
        )}
        {tab === 'account' && user && accountSection === 'dashboard' && (
          <SellerDashboard stats={stats} myLots={myLots} onNav={(sec, view) => { if (view) setOrderView(view); go('/account/' + sec) }} onSell={() => setShowCreate(true)} onRelist={relistLot} onOpenLot={(id) => openLot(id)} />
        )}
        {tab === 'account' && user && accountSection === 'returns' && (
          <ReturnsPage />
        )}
        {tab === 'account' && user && accountSection === 'claims' && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 12, color: '#1b6b45', marginBottom: 8 }}>🛡 Buyer Protection: claims hold the seller's payout until resolved.</div>
            {openClaimId
              ? <ClaimDetail claimId={openClaimId} onBack={() => { setOpenClaimId(null); claimsChanged() }} onChanged={claimsChanged} />
              : <ClaimList claims={claims} loaded={claimsLoaded} onOpen={setOpenClaimId} />}
          </div>
        )}
        {tab === 'account' && user && user.is_admin && accountSection === 'admin' && (
          openClaimId
            ? <ClaimDetail claimId={openClaimId} admin onBack={() => { setOpenClaimId(null); claimsChanged() }} onChanged={claimsChanged} />
            : <AdminConsole claims={adminClaims} reports={adminReports} onOpenClaim={setOpenClaimId} onReloadReports={loadAdminClaims} />
        )}
        {tab === 'account' && user && accountSection === 'addresses' && <AddressBook />}
        {tab === 'account' && user && accountSection === 'orders' && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              {[['buying', 'Purchases', 'buyer'], ['selling', 'Sales', 'seller']].map(([key, label, role]) => (
                <div key={key} onClick={() => setOrderView(key)} style={{ flex: 1, textAlign: 'center', padding: '10px 0', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', background: orderView === key ? '#111' : '#fff', color: orderView === key ? '#fff' : '#333', border: '1px solid #eee' }}>
                  {label} ({orders.filter(o => o.role === role).length})
                </div>
              ))}
            </div>
            {orders.filter(o => o.role === (orderView === 'selling' ? 'seller' : 'buyer')).length === 0 && (
              <div style={{ color: '#888', fontSize: 14 }}>{orderView === 'selling' ? 'No sales yet' : 'No purchases yet'}</div>
            )}
            {orders.filter(o => o.role === (orderView === 'selling' ? 'seller' : 'buyer')).map(o => (
              <OrderCard key={o.id} order={o} onAction={orderAction} onClaim={openClaim} onViewClaim={(id) => { setOpenClaimId(id); go('/account/claims') }} onReview={submitReview} onCheckout={openCheckout} onReload={loadOrders} />
            ))}
          </div>
        )}
        {tab === 'account' && user && accountSection === 'favorites' && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Favorites</div>
            {watchLots.length === 0 && <div style={{ color: '#888', fontSize: 14 }}>No favorites yet</div>}
            {watchLots.map(l => (
              <div key={l.id} onClick={() => openLot(l)} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, border: '1px solid #eee', cursor: 'pointer' }}>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{l.title}</div>
                <div style={{ fontSize: 13, color: '#888' }}>${(l.current_bid / 100).toFixed(2)}</div>
              </div>
            ))}
          </div>
        )}
        {tab === 'account' && user && accountSection === 'bids' && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Your bids</div>
            {myBids.length === 0 && <div style={{ color: '#888', fontSize: 14 }}>No bids yet</div>}
            {myBids.map(l => (
              <div key={l.id} onClick={() => openLot(l)} style={{ background: '#fff', borderRadius: 10, padding: 12, marginBottom: 8, border: '1px solid #eee', cursor: 'pointer' }}>
                <div style={{ fontSize: 14, fontWeight: 500 }}>{l.title}</div>
                <div style={{ fontSize: 13, color: '#888' }}>Your bid: ${(l.my_bid / 100).toFixed(2)} · Current: ${(l.current_bid / 100).toFixed(2)}</div>
              </div>
            ))}
          </div>
        )}
        {tab === 'account' && user && accountSection === 'offers' && (
          <div style={{ marginBottom: 16 }}>
            {(() => {
              const received = groupOfferChains(offers.filter(o => o.buyer_id !== user.id))
              const sent = groupOfferChains(offers.filter(o => o.buyer_id === user.id))
              if (offers.length === 0) return <div style={{ color: '#888', fontSize: 14 }}>No offers yet</div>
              return (
                <>
                  <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Received ({received.length})</div>
                  {received.length === 0 ? <div style={{ color: '#888', fontSize: 14, marginBottom: 16 }}>No offers received yet</div> : received.map(chain => <OfferChainCard key={chain[0].chain_id || chain[0].id} chain={chain} user={user} onRespond={respondOffer} />)}
                  <div style={{ fontSize: 14, fontWeight: 600, margin: '16px 0 8px' }}>Sent ({sent.length})</div>
                  {sent.length === 0 ? <div style={{ color: '#888', fontSize: 14 }}>No offers sent yet</div> : sent.map(chain => <OfferChainCard key={chain[0].chain_id || chain[0].id} chain={chain} user={user} onRespond={respondOffer} />)}
                </>
              )
            })()}
          </div>
        )}
        {tab === 'account' && user && accountSection === 'searches' && (
          <SavedSearchesPage
            searches={savedSearches}
            onOpen={(s) => applyFilters({ ...DEFAULT_FILTERS, ...(s.filters || {}) })}
            onDelete={async (id) => {
              const d = await (await apiFetch('/api/saved-searches/' + encodeURIComponent(id), { method: 'DELETE', headers: authHeaders() })).json()
              if (d.error) { setToast(d.error); setTimeout(() => setToast(''), 2500); return }
              setSavedSearches(prev => prev.filter(x => x.id !== id))
            }}
            onRename={async (id, name) => {
              const d = await (await apiFetch('/api/saved-searches/' + encodeURIComponent(id), { method: 'PUT', headers: authHeaders(true), body: JSON.stringify({ name }) })).json()
              if (d.error) { setToast(d.error); setTimeout(() => setToast(''), 2500); return }
              loadSavedSearches()
            }}
          />
        )}
        {tab === 'account' && user && accountSection === 'settings' && <SellerSettings onToast={(m) => { setToast(m); setTimeout(() => setToast(''), 2500) }} />}
        {tab === 'account' && user && accountSection === 'notifications' && (
          <NotificationsPage items={notifItems} loaded={notifLoaded} hasMore={notifHasMore} loadingMore={notifLoadingMore} onOpen={openNotification} onLoadMore={() => loadNotifs(true)} onMarkAll={markAllNotifs} unread={unreadNotifs} />
        )}
        {tab === 'account' && user && accountSection === 'email' && <EmailSettings user={user} api={apiFetch} onToast={(m) => { setToast(m); setTimeout(() => setToast(''), 2500) }} />}
        {tab === 'account' && user && accountSection === 'security' && <SecuritySettings api={apiFetch} onToast={(m) => { setToast(m); setTimeout(() => setToast(''), 2500) }} onLoggedOut={logout} />}
        {tab === 'account' && !user && (
          <div style={{ textAlign: 'center', padding: 40, color: '#888' }}>
            <div style={{ marginBottom: 12 }}>Sign in to see your account</div>
            <button onClick={() => setShowAuth(true)} style={{ background: '#111', color: '#fff', border: 'none', padding: '12px 24px', borderRadius: 10, fontSize: 14, fontWeight: 600 }}>Sign in</button>
          </div>
        )}
        {tab === 'seller' && route.id && (
          <SellerPage sellerId={route.id} onOpenLot={openLot} watched={watch} onWatch={toggleWatch} user={user} myLots={myLots} onRelist={relistLot} onNeedAuth={() => setShowAuth(true)} onReport={openReport} onBlock={toggleBlock} bundleSeed={bundleSeed} onBundleSeedUsed={() => setBundleSeed(null)} onBundleCheckout={(sellerId, lotIds) => openCheckout({ bundle: { sellerId, lotIds } })} />
        )}
        {(tab === 'home') && (
          <FilterBar filters={filters} total={lotsLoading && !lots.length ? undefined : lotTotal} onChange={(f) => applyFilters(f)} onClear={() => applyFilters({ ...DEFAULT_FILTERS, q: filters.q })} onSaveSearch={saveSearch} />
        )}
        {tab === 'watchlist' && <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Watchlist</div>}
        {tab === 'following' && <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 12 }}>Following</div>}
        {tab === 'home' && !filtersActive(filters) && recentLots.length > 0 && (
          <LotRail title="Recently viewed" lots={recentLots} onOpen={openLot} />
        )}
        {tab === 'home' && !filtersActive(filters) && browseLots[0] && (
          <div onClick={() => openLot(browseLots[0])} style={{ display: 'flex', flexDirection: narrow ? 'column' : 'row', gap: narrow ? 0 : 16, background: '#fff', borderRadius: 16, overflow: 'hidden', marginBottom: 16, cursor: 'pointer', border: '1px solid #eee', maxWidth: '100%', minWidth: 0 }}>
            <div style={{ width: narrow ? '100%' : 280, height: narrow ? 200 : 180, background: '#f0ebe6', flexShrink: 0 }}>
              <img src={lotImageSrc(browseLots[0].image_keys, 0, { w: 800 })} alt="" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            </div>
            <div style={{ padding: narrow ? 16 : '20px 20px 20px 0', flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', minWidth: 0 }}>
              <div style={{ fontSize: 11, color: '#a67c52', fontWeight: 600, marginBottom: 4 }}>FEATURED</div>
              <div style={{ fontSize: 18, fontWeight: 700 }}>{browseLots[0].title}</div>
              <div style={{ marginTop: 8 }}><PriceView lot={browseLots[0]} /></div>
              {browseLots[0].bid_count > 0 && <div style={{ fontSize: 12, color: '#999', marginTop: 4 }}>{browseLots[0].bid_count} bids</div>}
            </div>
          </div>
        )}
        {(tab === 'home' || tab === 'following') && lotsLoading && !lots.length && <div style={{ textAlign: 'center', color: '#888', padding: 40, fontSize: 14 }}>Loading listings…</div>}
        {tab === 'following' && !user && !lotsLoading && (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#888' }}>
            <div style={{ fontSize: 16, fontWeight: 600, color: '#333', marginBottom: 8 }}>Follow sellers you like</div>
            <div style={{ marginBottom: 16 }}>Sign in to see new listings from people you follow.</div>
            <button onClick={() => setShowAuth(true)} style={{ background: '#111', color: '#fff', border: 'none', padding: '14px 28px', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Sign in</button>
          </div>
        )}
        {tab === 'following' && user && !lotsLoading && browseLots.length === 0 && (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#888' }}>
            <div style={{ fontSize: 16, fontWeight: 600, color: '#333', marginBottom: 8 }}>No listings from people you follow</div>
            <div>Open a seller’s page and tap Follow to see their new items here.</div>
          </div>
        )}
        {tab === 'home' && !lotsLoading && browseLots.length === 0 && (
          <div style={{ textAlign: 'center', padding: '60px 20px', color: '#888' }}>
            <div style={{ fontSize: 18, fontWeight: 600, color: '#333', marginBottom: 8 }}>{filtersActive(filters) ? 'No items match your filters' : 'No listings yet'}</div>
            <div style={{ marginBottom: 16 }}>{filtersActive(filters) ? 'Try clearing a filter or searching for something else.' : 'Be the first to list something'}</div>
            {filtersActive(filters)
              ? <button onClick={() => applyFilters(DEFAULT_FILTERS)} style={{ background: '#111', color: '#fff', border: 'none', padding: '14px 28px', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>Clear filters</button>
              : <button onClick={() => setShowCreate(true)} style={{ background: '#111', color: '#fff', border: 'none', padding: '14px 28px', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>List a lot</button>}
          </div>
        )}
        {tab === 'watchlist' && watchLots.length === 0 && (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#888', fontSize: 14 }}>{user ? 'Save items you like and they’ll show up here.' : 'Sign in to save favorites to your watchlist.'}</div>
        )}
        {(tab === 'home' || tab === 'watchlist' || (tab === 'following' && user && browseLots.length > 0)) && (
        <LotGrid cols={cols}>
              {(lot) => (
                <LotCard key={lot.id} lot={lot} onClick={() => openLot(lot)} watched={watch.includes(lot.id)} onWatch={toggleWatch} canRelist={!!(user && lot.seller_id === user.id && myLots.some(l => l.id === lot.id && l.can_relist))} onRelist={relistLot} />
              )}
        </LotGrid>
        )}
        <SiteFooter onGo={go} />
        {(tab === 'home' || tab === 'following') && lotHasMore && (
          <div ref={sentinelRef} style={{ textAlign: 'center', marginTop: 16 }}>
            <button type="button" onClick={() => loadLots({ append: true })} disabled={lotsLoadingMore} style={{ padding: '12px 20px', borderRadius: 12, border: '1px solid #ddd', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>{lotsLoadingMore ? 'Loading…' : 'Load more'}</button>
          </div>
        )}
      </div>

      {phone && <div style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: '#fff', borderTop: '1px solid #eee', display: 'flex', justifyContent: 'space-around', alignItems: 'center', padding: '6px 0 max(8px, env(safe-area-inset-bottom, 0px))', zIndex: 40 }}>
        {['Home', 'Following', 'Sell', 'Watchlist', 'Account'].map((item, i) => (
          <div key={item} onClick={() => item === 'Sell' ? setShowCreate(true) : go(item === 'Home' ? '/' : item === 'Following' ? '/following' : item === 'Watchlist' ? '/watchlist' : (user ? '/account' : (setShowAuth(true), '/account')))} style={{ textAlign: 'center', color: navItemActive(item, route.name) ? '#111' : '#aaa', fontWeight: navItemActive(item, route.name) ? 700 : 500, fontSize: 11, cursor: 'pointer', minWidth: 44, minHeight: 44, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', flex: 1, padding: '4px 0' }} aria-current={navItemActive(item, route.name) ? 'page' : undefined}>
            <div style={{ fontSize: 20, marginBottom: 2, position: 'relative', display: 'inline-block' }}>{['🏠', '👥', '+', '♡', '👤'][i]}{item === 'Account' && (unreadTotal + unreadNotifs) > 0 && <span style={{ position: 'absolute', top: -2, right: -10, background: '#c00', color: '#fff', borderRadius: 8, padding: '0 5px', fontSize: 10, fontWeight: 700 }}>{unreadTotal + unreadNotifs}</span>}</div>
            <span style={{ color: navItemActive(item, route.name) ? '#111' : '#aaa' }}>{item}</span>
          </div>
        ))}
      </div>}

      {claimOrder && <ClaimModal order={claimOrder} onClose={() => setClaimOrder(null)} onDone={(c) => { setClaimOrder(null); setToast('Claim opened. The seller has been notified.'); setTimeout(() => setToast(''), 2500); setOpenClaimId(c.id); go('/account/claims'); claimsChanged() }} />}
      {checkout && <CheckoutModal lotId={checkout.lotId} orderId={checkout.orderId} bundle={checkout.bundle} onClose={() => setCheckout(null)} onDone={(d) => { setCheckout(null); setToast(d.status === 'checked_out' ? 'Checkout complete. The seller can ship now.' : ('Purchased! Total ' + money(d.total))); setTimeout(() => setToast(''), 2500); loadOrders(); loadLots({ append: false }); if (!checkout.bundle) closeLot(); go('/account/orders') }} />}
      {reportTarget && <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} onDone={() => { setReportTarget(null); setToast('Report submitted. Thanks, our team will review it.'); setTimeout(() => setToast(''), 2500); if (user && user.is_admin) loadAdminClaims() }} />}
      {route.name === 'item' && itemError && !selected && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 200, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={closeLot}>
          <div style={{ background: '#fff', borderRadius: 20, padding: 28, maxWidth: 360, width: '100%', textAlign: 'center' }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>Listing not found</div>
            <div style={{ fontSize: 14, color: '#666', marginBottom: 16 }}>{itemError}</div>
            <button onClick={closeLot} style={{ padding: '12px 20px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontWeight: 600, cursor: 'pointer' }}>Back to Lot-ly</button>
          </div>
        </div>
      )}
      <LotDetail lot={selected} onShopBundle={shopBundle} onClose={closeLot} onBid={placeBid} onOffer={placeOffer} onPurchase={placePurchase} onMessage={sendMessage} onReport={openReport} user={user} onRelist={relistLot} onSeller={openSeller} canRelist={!!(selected && user && selected.seller_id === user.id && (selected.can_relist || myLots.some(l => l.id === selected.id && l.can_relist)))} watched={selected && watch.includes(selected.id)} onWatch={toggleWatch} onEdit={(lot) => setEditLot(lot)} similar={similarLots} moreFromSeller={moreFromSeller} onOpen={openLot} />
      {toast && <div style={{ position: 'fixed', bottom: phone ? 'calc(72px + env(safe-area-inset-bottom, 0px))' : 24, left: '50%', transform: 'translateX(-50%)', background: '#111', color: '#fff', padding: '12px 20px', borderRadius: 12, zIndex: 400, maxWidth: 'calc(100vw - 24px)', textAlign: 'center' }}>{toast}</div>}
      {showAuth && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 320, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={() => setShowAuth(false)}>
          <div style={{ background: '#fff', borderRadius: 20, maxWidth: 380, width: '100%', padding: 28 }} onClick={e => e.stopPropagation()}>
            <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>{authMode === 'forgot' ? 'Reset your password' : authMode === 'login' ? 'Welcome back' : 'Create account'}</div>
            <div style={{ fontSize: 14, color: '#888', marginBottom: 20 }}>{authMode === 'forgot' ? "Enter your email and we'll send a reset link." : authMode === 'login' ? 'Sign in to bid and list' : 'Join Lot-ly'}</div>
            {authMode === 'register' && (
              <input placeholder="Name" value={authName} onChange={e => setAuthName(e.target.value)} style={{ width: '100%', padding: '14px', border: '1px solid #e5e5e5', borderRadius: 12, marginBottom: 10, fontSize: 15 }} />
            )}
            <input type="email" placeholder="Email" value={authEmail} onChange={e => setAuthEmail(e.target.value)} style={{ width: '100%', padding: '14px', border: '1px solid #e5e5e5', borderRadius: 12, marginBottom: 10, fontSize: 15 }} />
            {authMode !== 'forgot' && <input type="password" placeholder="Password" value={authPassword} onChange={e => setAuthPassword(e.target.value)} style={{ width: '100%', padding: '14px', border: '1px solid #e5e5e5', borderRadius: 12, marginBottom: authMode === 'login' ? 6 : 16, fontSize: 15 }} />}
            {authMode === 'login' && <div style={{ textAlign: 'right', marginBottom: 14 }}><span onClick={() => { setAuthError(''); setForgotSent(false); setAuthMode('forgot') }} style={{ fontSize: 13, color: '#555', cursor: 'pointer', textDecoration: 'underline' }}>Forgot password?</span></div>}
            {authMode === 'forgot' && forgotSent && <div style={{ background: '#e6f6ea', color: '#1a7a36', borderRadius: 10, padding: '10px 12px', fontSize: 13, marginBottom: 12 }}>If that email has a Lot-ly account, a reset link is on its way. It expires in 1 hour.</div>}
            {authError && <div style={{ color: '#c00', fontSize: 13, marginBottom: 12 }}>{authError}</div>}
            <button onClick={authMode === 'forgot' ? doForgot : doAuth} disabled={authMode === 'forgot' && forgotBusy} style={{ width: '100%', padding: '16px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, marginBottom: 12, opacity: forgotBusy ? 0.6 : 1 }}>{authMode === 'forgot' ? (forgotBusy ? 'Sending…' : forgotSent ? 'Send again' : 'Send reset link') : authMode === 'login' ? 'Sign in' : 'Create account'}</button>
            {authMode === 'forgot' ? <div style={{ textAlign: 'center', fontSize: 13, color: '#888' }}><span onClick={() => setAuthMode('login')} style={{ color: '#111', fontWeight: 600, cursor: 'pointer' }}>Back to sign in</span></div> : <div style={{ textAlign: 'center', fontSize: 13, color: '#888' }}>
              {authMode === 'login' ? "Don't have an account? " : 'Already have an account? '}
              <span onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')} style={{ color: '#111', fontWeight: 600, cursor: 'pointer' }}>{authMode === 'login' ? 'Sign up' : 'Sign in'}</span>
            </div>}
          </div>
        </div>
      )}
      {(showCreate || editLot) && <CreateModal lot={editLot || undefined} onClose={() => { setShowCreate(false); setEditLot(null) }} onCreate={async ({ title, brand, bid, hours, photos, listingType, description, category, condition, size, shipping, shippingType, shippingCost, pickupCity, handlingDays, returnPolicy, reserve, minOffer, edit, lotId, draft, publish }) => {
        const keys = []
        for (const ph of photos || []) {
          if (ph.key) { keys.push(ph.key); continue }
          const form = new FormData()
          form.append('file', ph.file)
          const up = await apiFetch('/api/upload', { method: 'POST', headers: authHeaders(), body: form })
          const upData = await up.json()
          if (upData.error) { setToast(upData.error); setTimeout(() => setToast(''), 2500); return }
          if (upData.key) keys.push(upData.key)
        }
        const shippingCents = shippingType === 'flat' && shippingCost ? Math.round(parseFloat(shippingCost) * 100) : 0
        const minOfferVal = minOffer === '' || minOffer == null ? null : Math.round(parseFloat(minOffer) * 100)
        if (edit && lotId) {
          const body = { title, brand, description, category, condition, size, shipping, shipping_type: shippingType, shipping_cents: shippingCents, pickup_city: pickupCity, handling_days: handlingDays ? parseInt(handlingDays, 10) : null, return_policy: returnPolicy || 'none', starting_bid: Math.round(parseFloat(bid) * 100), hours: parseInt(hours, 10) || undefined }
          if (listingType === 'fixed') body.min_offer_cents = Number.isFinite(minOfferVal) ? minOfferVal : null
          if (keys.length) body.image_keys = keys.join(',')
          if (publish) body.publish = true
          const updated = await apiFetch('/api/lots/' + encodeURIComponent(lotId), { method: 'PUT', headers: authHeaders(true), body: JSON.stringify(body) }).then(r => r.json())
          setEditLot(null)
          setToast(updated.error || (publish ? 'Listing published' : 'Listing updated'))
          setTimeout(() => setToast(''), 2000)
          loadMyLots()
          loadLots({ append: false })
          if (updated.lot) setSelected(updated.lot)
          return
        }
        const ends_at = Math.floor(Date.now() / 1000) + (parseInt(hours) * 3600)
        const reserveCents = listingType === 'auction' && reserve && parseFloat(reserve) > 0 ? Math.round(parseFloat(reserve) * 100) : null
        const payload = { title, brand, description, category, condition, size, shipping, shipping_type: shippingType, shipping_cents: shippingCents, pickup_city: pickupCity, handling_days: handlingDays ? parseInt(handlingDays, 10) : null, return_policy: returnPolicy || 'none', starting_bid: Math.round(parseFloat(bid) * 100) || 100, ends_at: draft ? null : (listingType === 'fixed' ? null : ends_at), image_key: keys.join(','), listing_type: listingType, reserve_price: reserveCents, draft: !!draft }
        if (listingType === 'fixed' && Number.isFinite(minOfferVal) && minOfferVal > 0) payload.min_offer_cents = minOfferVal
        const created = await apiFetch('/api/lots', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(payload) }).then(r => r.json())
        setShowCreate(false)
        setToast(created.error || (draft ? 'Draft saved' : 'Lot listed'))
        setTimeout(() => setToast(''), 2000)
        loadMyLots()
        loadLots({ append: false })
        if (!created.error && created.id && !draft) openLot(created.id)
        else if (!created.error && draft) go('/account/listings')
      }} />}
    </div>
  )
}
