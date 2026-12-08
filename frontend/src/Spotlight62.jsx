// Spotlight: a listing shows in the home page Spotlight row and near the top of matching results for 3 days.
// Sellers use free Spotlights (earned by listing 5 items and making 1 sale, or through invites).
// Buying Spotlights waits on card payments, so that path shows "Coming soon" and never charges.
import { useEffect, useState } from 'react'
import { apiFetch, authHeaders, getToken } from './lib.jsx'

export const SPOTLIGHT_PRICE_LABEL = '$1.99'
export const SPOTLIGHT_GRID_SLOTS = 4
const REF_KEY = 'lotly-ref'
const REF_DAYS = 30

const nowSecs = () => Math.floor(Date.now() / 1000)
export const isSpotlit = (lot, now = nowSecs()) => !!(lot && lot.status === 'active' && Number(lot.spotlight_until) > now)
export const spotlightLeft = (lot, now = nowSecs()) => {
  const sec = Math.max(0, Number(lot && lot.spotlight_until) - now)
  if (sec >= 86400) { const d = Math.ceil(sec / 86400); return `${d} day${d === 1 ? '' : 's'} left` }
  const h = Math.max(1, Math.ceil(sec / 3600))
  return `${h}h left`
}

/** Small tag for listing cards. Sits in the card's fixed-height flag line, so it never changes the card's height. */
export function SpotlightTag({ lot }) {
  if (!isSpotlit(lot)) return null
  return <span className="lot-spotlight-tag" style={{ color: '#7A3B16', fontWeight: 700, fontFamily: 'var(--font-body, inherit)' }}>Spotlight</span>
}

/** Put the Spotlight listings first on page 1 of results, without repeating them further down. */
export function withSpotlightFirst(spot, lots) {
  const top = (spot || []).filter((l) => isSpotlit(l)).slice(0, SPOTLIGHT_GRID_SLOTS)
  if (!top.length) return lots || []
  const ids = new Set(top.map((l) => l.id))
  return [...top, ...(lots || []).filter((l) => !ids.has(l.id))]
}

/** Remember ?ref=CODE from an invite link for 30 days, then send it with sign-up. */
export function captureInviteRef() {
  try {
    const code = new URLSearchParams(window.location.search).get('ref')
    if (code && /^[a-zA-Z0-9]{4,16}$/.test(code)) localStorage.setItem(REF_KEY, JSON.stringify({ code: code.toLowerCase(), at: Date.now() }))
  } catch { /* storage may be off */ }
}
export function inviteRef() {
  try {
    const v = JSON.parse(localStorage.getItem(REF_KEY) || 'null')
    if (v && v.code && Date.now() - Number(v.at || 0) < REF_DAYS * 86400000) return v.code
  } catch { /* ignore */ }
  return ''
}
export function clearInviteRef() { try { localStorage.removeItem(REF_KEY) } catch { /* ignore */ } }

let cache = null
const listeners = new Set()
const publish = (v) => { cache = v; listeners.forEach((fn) => fn(v)) }
export async function loadSpotlightStatus() {
  if (!getToken()) return null
  try {
    const r = await apiFetch('/api/spotlight', { headers: authHeaders() })
    if (!r.ok) return cache
    const d = await r.json()
    publish(d)
    return d
  } catch { return cache }
}
export function useSpotlightStatus(enabled = true) {
  const [st, setSt] = useState(cache)
  useEffect(() => {
    if (!enabled) return undefined
    listeners.add(setSt)
    loadSpotlightStatus()
    return () => { listeners.delete(setSt) }
  }, [enabled])
  return st
}

const btnBase = { padding: '6px 10px', borderRadius: 8, fontSize: 12, fontWeight: 600, border: '1px solid #e0d6cc', background: '#fff', color: '#111', cursor: 'pointer' }

/**
 * The seller's Spotlight control for one listing (item page: full width; listing manager: a small button).
 * onChange(lotPatch) is called after a Spotlight starts so the caller can update its copy of the listing.
 */
export function SpotlightAction({ lot, size = 'small', onChange, onToast }) {
  const st = useSpotlightStatus(!!lot && lot.status === 'active')
  const [busy, setBusy] = useState(false)
  if (!lot || lot.status !== 'active') return null
  const full = size === 'full'
  const style = full
    ? { width: '100%', padding: '12px 16px', marginBottom: 12, borderRadius: 12, fontSize: 14, fontWeight: 600, border: '1px solid #e0d6cc', background: '#fff', color: '#111', cursor: 'pointer' }
    : btnBase
  if (isSpotlit(lot)) {
    return <div className="spotlight-on" style={{ ...style, background: '#fbf3e6', color: '#7A3B16', cursor: 'default', textAlign: 'center', boxSizing: 'border-box' }}>In Spotlight · {spotlightLeft(lot)}</div>
  }
  const credits = st ? Number(st.credits) || 0 : 0
  if (credits > 0) {
    const use = async () => {
      if (busy) return
      setBusy(true)
      try {
        const r = await apiFetch('/api/lots/' + encodeURIComponent(lot.id) + '/spotlight', { method: 'POST', headers: authHeaders(true), body: '{}' })
        const d = await r.json().catch(() => ({ error: 'Could not start the Spotlight' }))
        if (d.error) { onToast && onToast(d.error); loadSpotlightStatus(); return }
        onToast && onToast('Your listing is in Spotlight for 3 days.')
        publish({ ...(cache || {}), credits: d.credits })
        onChange && onChange({ ...lot, spotlight_until: d.spotlight_until })
      } finally { setBusy(false) }
    }
    return (
      <button type="button" className="spotlight-use-btn" disabled={busy} onClick={use} style={style}>
        {busy ? 'Starting…' : `Spotlight for 3 days · ${credits} free left`}
      </button>
    )
  }
  return (
    <button type="button" className="spotlight-soon-btn" disabled aria-disabled="true" title="Buying Spotlights is coming soon" style={{ ...style, color: '#5C4A3A', background: '#f6f4f1', cursor: 'default' }}>
      Spotlight · {SPOTLIGHT_PRICE_LABEL} · Coming soon
    </button>
  )
}

/** Account > My listings: free Spotlights, progress toward earning them, and the invite link. */
export function SpotlightCard({ onToast }) {
  const st = useSpotlightStatus(true)
  const [copied, setCopied] = useState(false)
  if (!st || st.error) return <div className="spotlight-card" style={{ minHeight: 132 }} aria-hidden="true" />
  const p = st.progress || {}
  const rules = st.rules || {}
  const credits = Number(st.credits) || 0
  let line
  if (st.earned) line = credits > 0 ? 'Use one on any listing below. It shows in Spotlight for 3 days.' : 'You have used all your free Spotlights.'
  else if (!st.program_open) line = 'The free Spotlight offer for new sellers has ended.'
  else {
    const listed = Math.min(p.listed || 0, p.need_listed || 5)
    const sold = Math.min(p.sales || 0, p.need_sales || 1)
    line = `List ${p.need_listed || 5} items and make ${p.need_sales || 1} sale to earn ${rules.milestone_credits || 3} free Spotlights. ${listed} of ${p.need_listed || 5} listed, ${sold} of ${p.need_sales || 1} sold.`
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(st.invite_url); setCopied(true); setTimeout(() => setCopied(false), 2000) }
    catch { onToast && onToast('Copy the link: ' + st.invite_url) }
  }
  return (
    <div className="spotlight-card" style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 16, marginBottom: 14, minHeight: 132, boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <div style={{ fontSize: 15, fontWeight: 700 }}>Spotlight</div>
        <div className="spotlight-credits" style={{ fontSize: 13, color: '#5C4A3A' }}>{credits} free Spotlight{credits === 1 ? '' : 's'}</div>
      </div>
      <div className="spotlight-progress" style={{ fontSize: 13, color: '#555', marginTop: 6, lineHeight: 1.45 }}>{line}</div>
      {st.invite_url && (
        <div style={{ marginTop: 10, fontSize: 13, color: '#555', lineHeight: 1.45 }}>
          Invite a friend. When they list {rules.milestone_listed || 5} and make a sale, they get {rules.milestone_credits || 3} free Spotlights and you get {rules.invite_bonus || 1} more.
          <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'center' }}>
            <input readOnly value={st.invite_url} aria-label="Your invite link" onFocus={(e) => e.target.select()} style={{ flex: 1, minWidth: 0, padding: '8px 10px', border: '1px solid #e5e5e5', borderRadius: 8, fontSize: 16, color: '#333', background: '#faf8f5' }} />
            <button type="button" className="spotlight-copy-btn" onClick={copy} style={{ ...btnBase, padding: '9px 12px', background: '#111', color: '#fff', border: 'none' }}>{copied ? 'Copied' : 'Copy link'}</button>
          </div>
        </div>
      )}
      <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 10 }}>Free Spotlights have no cash value. Buying more ({SPOTLIGHT_PRICE_LABEL} each) is coming soon.</div>
    </div>
  )
}
