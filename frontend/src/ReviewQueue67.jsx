// Admin "Review" queue: listings the checks flagged (counterfeit risk, possible banned items) and listings people reported.
// Keep, Remove (the seller reads the reason in the app) or Ban seller. Quiet cards, one decision at a time.
import { useEffect, useState } from 'react'
import { apiFetch, authHeaders, lotImageSrc, money } from './lib.jsx'

const ink = '#3F2A1D'
const muted = '#8A7460'
const line = '#E6D4BE'
const cream = '#F6EFE3'
const pine = '#3F6B4A'
const rust = '#A33B24'

const REMOVE_REASONS = [
  'This looks like a replica or counterfeit item. Lot-ly only allows authentic items.',
  'This item isn\u2019t allowed on Lot-ly. See Prohibited items in Help.',
  'The listing doesn\u2019t describe the item honestly. Please fix it and list it again.',
]

const btn = { padding: '8px 14px', borderRadius: 10, border: `1px solid ${line}`, background: '#fff', color: ink, fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 40 }
const btnDark = { ...btn, background: ink, color: '#fff', borderColor: ink }
const btnWarn = { ...btn, color: rust, borderColor: '#E3B8AD' }

const ago = (t) => {
  const s = Math.max(0, Math.floor(Date.now() / 1000 - t))
  if (s < 3600) return Math.max(1, Math.floor(s / 60)) + ' min ago'
  if (s < 86400) return Math.floor(s / 3600) + ' h ago'
  return Math.floor(s / 86400) + ' d ago'
}

function Card({ it, onDone, setMsg }) {
  const [mode, setMode] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const l = it.listing
  const s = it.seller
  const run = async (action) => {
    setBusy(true)
    try {
      const d = await (await apiFetch('/api/admin/review/' + encodeURIComponent(it.flag_id) + '/' + action, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ reason }) })).json()
      if (d.error) { setMsg(d.error); setBusy(false); return }
      setMsg(action === 'approve' ? 'Kept' : action === 'remove' ? 'Removed. The seller can see why.' : 'Seller banned')
      onDone()
    } catch (_e) { setMsg('Could not save. Try again.') }
    setBusy(false)
  }
  const img = l.image_keys ? lotImageSrc(l.image_keys, 0) : ''
  return (
    <div className="review-card" style={{ background: '#fff', border: `1px solid ${line}`, borderRadius: 14, padding: 14, marginBottom: 12, display: 'grid', gridTemplateColumns: img ? '84px minmax(0,1fr)' : 'minmax(0,1fr)', gap: 14 }}>
      {img && <img src={img} alt="" width="84" height="84" loading="lazy" style={{ width: 84, height: 84, objectFit: 'cover', borderRadius: 10, background: cream }} />}
      <div style={{ minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <a href={'/item/' + encodeURIComponent(l.id)} target="_blank" rel="noreferrer" style={{ fontWeight: 700, color: ink, fontSize: 15, textDecoration: 'none', overflowWrap: 'anywhere' }}>{l.title}</a>
          <span style={{ fontSize: 12, color: muted }}>{it.source === 'report' ? 'Reported' : 'Checked automatically'} · {ago(it.flagged_at)}</span>
        </div>
        <div style={{ fontSize: 13, color: muted, margin: '2px 0 8px' }}>
          {l.price_cents ? money(l.price_cents) + ' · ' : ''}{l.brand ? l.brand + ' · ' : ''}{l.status === 'hidden' ? (l.review_state === 'held' ? 'Paused, waiting for you' : 'Removed') : l.status}
        </div>
        <ul style={{ margin: '0 0 8px', padding: 0, listStyle: 'none', display: 'grid', gap: 4 }}>
          {it.reasons.map((r, i) => <li key={i} style={{ fontSize: 13, color: ink, background: cream, borderRadius: 8, padding: '6px 10px' }}>{r}</li>)}
          {it.open_reporters > 1 && <li style={{ fontSize: 13, color: ink, background: cream, borderRadius: 8, padding: '6px 10px' }}>{it.open_reporters} different members reported this listing</li>}
        </ul>
        <div style={{ fontSize: 12, color: muted, marginBottom: 10 }}>
          Seller: {s.name}{s.age_days != null ? ` · joined ${s.age_days} day${s.age_days === 1 ? '' : 's'} ago` : ''} · {s.completed_sales} sale{s.completed_sales === 1 ? '' : 's'}
          {s.removed_listings ? <span style={{ color: rust }}> · {s.removed_listings} listing{s.removed_listings === 1 ? '' : 's'} removed before</span> : null}
          {s.suspended ? <span style={{ color: rust }}> · suspended</span> : null}
        </div>
        {it.status === 'open' && mode === '' && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" disabled={busy} onClick={() => run('approve')} style={btnDark}>Keep listing</button>
            <button type="button" disabled={busy} onClick={() => { setMode('remove'); setReason('') }} style={btn}>Remove</button>
            <button type="button" disabled={busy} onClick={() => { setMode('ban'); setReason('') }} style={btnWarn}>Ban seller</button>
          </div>
        )}
        {it.status === 'open' && mode !== '' && (
          <div style={{ display: 'grid', gap: 8, maxWidth: 560 }}>
            <label style={{ fontSize: 13, fontWeight: 600, color: ink }} htmlFor={'why-' + it.flag_id}>{mode === 'remove' ? 'Reason the seller will see' : 'Reason for the ban'}</label>
            {mode === 'remove' && (
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {REMOVE_REASONS.map((r, i) => <button key={i} type="button" onClick={() => setReason(r)} style={{ ...btn, fontSize: 12, minHeight: 34, padding: '5px 10px' }}>{['Replica', 'Not allowed', 'Not accurate'][i]}</button>)}
              </div>
            )}
            <textarea id={'why-' + it.flag_id} value={reason} onChange={e => setReason(e.target.value)} rows={3} maxLength={300} style={{ width: '100%', boxSizing: 'border-box', padding: '10px 12px', border: `1px solid ${line}`, borderRadius: 10, fontSize: 16, fontFamily: 'inherit' }} />
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => run(mode)} style={mode === 'ban' ? { ...btnDark, background: rust, borderColor: rust } : btnDark}>{mode === 'remove' ? 'Remove listing' : 'Ban seller and remove their listings'}</button>
              <button type="button" disabled={busy} onClick={() => setMode('')} style={btn}>Cancel</button>
            </div>
          </div>
        )}
        {it.status !== 'open' && <div style={{ fontSize: 12, color: muted }}>Closed: {it.status}{it.review_note ? ' · ' + it.review_note : ''}</div>}
      </div>
    </div>
  )
}

export function ReviewQueue({ onChanged }) {
  const [items, setItems] = useState(null)
  const [show, setShow] = useState('open')
  const [msg, setMsg] = useState('')
  const load = (st) => apiFetch('/api/admin/review?status=' + (st || show), { headers: authHeaders() }).then(r => r.json()).then(d => setItems(d.items || [])).catch(() => setItems([]))
  useEffect(() => { load(show) }, [show])
  const done = () => { load(show); onChanged && onChanged() }
  return (
    <div style={{ marginTop: 16 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
        <div style={{ fontSize: 16, fontWeight: 700, color: ink }}>Listing review</div>
        <div style={{ display: 'flex', gap: 6 }}>
          {[['open', 'To review'], ['all', 'Everything']].map(([id, label]) => (
            <button key={id} type="button" onClick={() => setShow(id)} aria-pressed={show === id} style={{ ...btn, minHeight: 36, background: show === id ? ink : '#fff', color: show === id ? '#fff' : ink }}>{label}</button>
          ))}
        </div>
      </div>
      <div style={{ fontSize: 13, color: muted, marginBottom: 12 }}>Listings the checks flagged and listings members reported. Flagged listings stay up while they wait, unless the seller has been removed or blocked before. Those are paused.</div>
      {msg && <div role="status" style={{ fontSize: 13, color: pine, marginBottom: 10 }}>{msg}</div>}
      {items === null && <div style={{ color: muted, fontSize: 14 }}>Loading…</div>}
      {items && items.length === 0 && <div style={{ color: muted, fontSize: 14 }}>Nothing to review. All clear.</div>}
      {(items || []).map(it => <Card key={it.flag_id} it={it} onDone={done} setMsg={setMsg} />)}
    </div>
  )
}
