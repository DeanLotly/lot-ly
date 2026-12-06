// Feature 45: the seller's default ship-from card, the public reply box under a review, and the small hook the listing and
// preset forms use to pre-fill the ship-from ZIP. Colours follow the Hearth Market pages around them.
import { useEffect, useState } from 'react'
import { apiFetch, apiJson, authHeaders } from './lib.jsx'
import { ReportReply } from './ReplyQueue47.jsx'
import { checkZipState } from '../../shared/zip-state.js'
import { normalizeUsState } from '../../shared/address.js'

const card = { background: '#fff', borderRadius: 12, padding: 16, border: '1px solid #eee', marginBottom: 12 }
const field = { padding: '9px 10px', border: '1px solid #D7C0A6', borderRadius: 8, fontSize: 14, background: '#fff', color: '#2A1C12', minHeight: 40, fontFamily: 'inherit', boxSizing: 'border-box', width: '100%' }
const btn = { minHeight: 40, padding: '0 14px', borderRadius: 10, border: '1px solid #D7C0A6', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#2A1C12', fontFamily: 'inherit' }
const btnDark = { ...btn, background: '#2A1C12', color: '#fff', borderColor: '#2A1C12' }
const lbl = { fontSize: 12, color: '#5C4A3A', display: 'block', marginBottom: 4 }

/** The signed-in seller's saved ship-from (or null). `enabled` false skips the request. */
export function useShipFrom(enabled = true) {
  const [state, setState] = useState({ shipFrom: null, loaded: false })
  const reload = () => apiJson('/api/seller-settings').then(d => setState({ shipFrom: (d.settings && d.settings.ship_from) || null, loaded: true })).catch(() => setState(s => ({ ...s, loaded: true })))
  useEffect(() => { if (enabled) reload() }, [enabled])
  return { ...state, reload, set: (shipFrom) => setState({ shipFrom, loaded: true }) }
}

const blank = { name: '', line1: '', line2: '', city: '', state: '', zip: '' }

export function ShipFromCard({ sf, onToast }) {
  const [form, setForm] = useState(blank)
  const [err, setErr] = useState({ message: '', field: '' })
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (sf.loaded) setForm({ ...blank, ...(sf.shipFrom || {}) }) }, [sf.loaded, sf.shipFrom])
  const set = (k, v) => setForm(f => ({ ...f, [k]: v, ...((k === 'state' || k === 'zip') ? { confirm_zip_state: false } : {}) }))
  // Feature 46: a ZIP from another state is probably a typo; the seller can confirm it's right.
  const fit = form.state && form.zip ? checkZipState(form.zip, normalizeUsState(form.state)) : { ok: true }
  const save = async (clear) => {
    if (!clear && !fit.ok && !form.confirm_zip_state) { setErr({ message: fit.message, field: 'zip' }); return }
    setBusy(true); setErr({ message: '', field: '' })
    try {
      const res = await apiFetch('/api/seller-settings', { method: 'PUT', headers: authHeaders(true), body: JSON.stringify({ ship_from: clear ? null : form }) })
      const d = await res.json()
      if (d.error) setErr({ message: d.error, field: d.field || '' })
      else { sf.set((d.settings && d.settings.ship_from) || null); if (clear) setForm(blank); onToast && onToast(clear ? 'Ship-from cleared' : 'Ship-from saved') }
    } catch { setErr({ message: 'Could not save. Try again.', field: '' }) }
    setBusy(false)
  }
  // Wait for the saved values before showing the form, so a late load can't overwrite what the seller already typed.
  if (!sf.loaded) return null
  const bad = (k) => err.field === k
  const inp = (k) => ({ ...field, borderColor: bad(k) ? '#A33B24' : '#D7C0A6' })
  const aria = (k) => bad(k) ? { 'aria-invalid': true, 'aria-describedby': 'ship-from-err' } : {}
  return (
    <section className="ship-from-card" aria-labelledby="ship-from-h" style={card}>
      <div id="ship-from-h" style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>📦 Ship-from</div>
      <div style={{ fontSize: 12, color: '#5C4A3A', marginBottom: 12, lineHeight: 1.5 }}>
        Where your parcels leave from. The ZIP fills in new shipping presets and your listings. The street address is optional and is only for the return address on labels later. Buyers never see it.
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, marginBottom: 8 }}>
        <label><span style={lbl}>ZIP code</span><input name="ship_from_zip" aria-label="Ship-from ZIP" value={form.zip} onChange={e => set('zip', e.target.value)} inputMode="numeric" autoComplete="postal-code" maxLength={10} placeholder="97201" style={inp('zip')} {...aria('zip')} /></label>
        <label><span style={lbl}>Name on return address (optional)</span><input name="ship_from_name" aria-label="Return address name" value={form.name} onChange={e => set('name', e.target.value)} maxLength={80} autoComplete="name" style={inp('name')} {...aria('name')} /></label>
      </div>
      <div style={{ display: 'grid', gap: 8, marginBottom: 8 }}>
        <input name="ship_from_line1" aria-label="Ship-from street address" placeholder="Street address (optional)" value={form.line1} onChange={e => set('line1', e.target.value)} maxLength={120} autoComplete="address-line1" style={inp('line1')} {...aria('line1')} />
        <input name="ship_from_line2" aria-label="Ship-from address line 2" placeholder="Apt, suite (optional)" value={form.line2} onChange={e => set('line2', e.target.value)} maxLength={120} autoComplete="address-line2" style={inp('line2')} {...aria('line2')} />
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)', gap: 8 }}>
          <input name="ship_from_city" aria-label="Ship-from city" placeholder="City" value={form.city} onChange={e => set('city', e.target.value)} maxLength={80} autoComplete="address-level2" style={inp('city')} {...aria('city')} />
          <input name="ship_from_state" aria-label="Ship-from state" placeholder="State" value={form.state} onChange={e => set('state', e.target.value)} maxLength={40} autoComplete="address-level1" style={inp('state')} {...aria('state')} />
        </div>
      </div>
      {!fit.ok && (
        <label className="ship-from-zip-state" style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, color: '#5C3A0A', background: '#FFF4E5', border: '1px solid #E8C48F', borderRadius: 10, padding: '8px 10px', marginBottom: 8 }}>
          <input type="checkbox" name="confirm_zip_state" checked={!!form.confirm_zip_state} onChange={e => setForm(f => ({ ...f, confirm_zip_state: e.target.checked }))} />
          <span>{fit.message} This address is correct, use it anyway.</span>
        </label>
      )}
      {err.message ? <div id="ship-from-err" role="alert" className="ship-from-error" style={{ color: '#A33B24', fontSize: 13, marginBottom: 8 }}>{err.message}</div> : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="ship-from-save" disabled={busy} onClick={() => save(false)} style={{ ...btnDark, opacity: busy ? 0.6 : 1 }}>{busy ? 'Saving…' : 'Save ship-from'}</button>
        {sf.shipFrom ? <button type="button" className="ship-from-clear" disabled={busy} onClick={() => save(true)} style={btn}>Clear</button> : null}
      </div>
    </section>
  )
}

/** A line under a listing form's shipping fields: where this listing will ship from by default. */
export function ShipFromNote({ sf, presetZip }) {
  if (!sf || !sf.loaded) return null
  const zip = presetZip || (sf.shipFrom && sf.shipFrom.zip)
  if (zip) return <div className="ship-from-note" style={{ fontSize: 12, color: '#5C4A3A', marginTop: -2 }}>Ships from ZIP <b>{zip}</b>{presetZip ? ' (from the preset)' : ' (your default ship-from; change it in Account settings)'}</div>
  return <div className="ship-from-note" style={{ fontSize: 12, color: '#5C4A3A', marginTop: -2 }}>Tip: set a default ship-from ZIP in Account settings and new listings and presets will fill it in.</div>
}

const fmtDay = (secs) => new Date(secs * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/**
 * The seller's public reply under a review. Everyone sees the reply; the seller of the review (`mine`) can post one and
 * edit it for 7 days; an admin can remove it. `onChanged` reloads the list.
 */
export function ReplyBox({ review, mine, isAdmin, canReport, onChanged }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const nowSec = Math.floor(Date.now() / 1000)
  const canEdit = !!(mine && review.reply && review.reply_edit_until && nowSec < review.reply_edit_until)
  const submit = async (method) => {
    const body = String(text).trim()
    if (!body) { setErr('Write a short reply'); return }
    setBusy(true); setErr('')
    try {
      const res = await apiFetch('/api/reviews/' + encodeURIComponent(review.id) + '/reply', { method, headers: authHeaders(true), body: JSON.stringify({ reply: body }) })
      const d = await res.json()
      if (d.error) setErr(d.error)
      else { setEditing(false); setText(''); onChanged && (await onChanged()) }
    } catch { setErr('Could not send the reply. Try again.') }
    setBusy(false)
  }
  const removeReply = async () => {
    if (!window.confirm('Remove this reply from the public shop? The seller will not be able to post another.')) return
    setBusy(true)
    try { await apiFetch('/api/reviews/' + encodeURIComponent(review.id) + '/remove-reply', { method: 'POST', headers: authHeaders(true), body: '{}' }); onChanged && (await onChanged()) } catch { setErr('Could not remove the reply') }
    setBusy(false)
  }
  const editor = (method, label) => (
    <div className="reply-editor" style={{ marginTop: 8 }}>
      <textarea aria-label="Reply to this review" name="review_reply" value={text} onChange={e => setText(e.target.value)} maxLength={1000} rows={3} placeholder="Say thanks or add helpful detail. Replies are public." style={{ ...field, resize: 'vertical' }} />
      <div style={{ fontSize: 11, color: '#5C4A3A', margin: '4px 0 6px' }}>Public. Please leave out phone numbers, emails, links and payment apps. {text.length}/1000</div>
      {err ? <div role="alert" className="reply-error" style={{ color: '#A33B24', fontSize: 13, marginBottom: 6 }}>{err}</div> : null}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="reply-submit" disabled={busy} onClick={() => submit(method)} style={{ ...btnDark, opacity: busy ? 0.6 : 1 }}>{busy ? 'Sending…' : label}</button>
        {editing ? <button type="button" disabled={busy} onClick={() => { setEditing(false); setErr('') }} style={btn}>Cancel</button> : null}
      </div>
    </div>
  )
  if (review.reply) {
    return (
      <div className="review-reply" style={{ marginTop: 10, padding: '8px 10px', background: '#faf8f3', borderRadius: 10, fontSize: 13, borderLeft: '3px solid #D7C0A6' }}>
        <div style={{ fontWeight: 600, marginBottom: 2 }}>Seller reply{review.reply_at ? <span style={{ fontWeight: 400, color: '#5C4A3A' }}> · {fmtDay(review.reply_at)}</span> : null}{review.reply_edited_at ? <span className="reply-edited" style={{ fontWeight: 400, color: '#5C4A3A' }}> · edited</span> : null}</div>
        <div className="reply-text" style={{ whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>{review.reply}</div>
        {editing ? editor('PUT', 'Save changes') : (
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
            {canEdit ? <button type="button" className="reply-edit" onClick={() => { setText(review.reply); setEditing(true); setErr('') }} style={{ ...btn, minHeight: 36 }}>Edit reply</button> : null}
            {canEdit ? <span style={{ fontSize: 11, color: '#5C4A3A' }}>You can edit until {fmtDay(review.reply_edit_until)}</span> : null}
            {canReport && !mine ? <ReportReply review={review} /> : null}
            {isAdmin ? <button type="button" className="reply-remove" disabled={busy} onClick={removeReply} style={{ background: 'none', border: 'none', color: '#6b6b6b', fontSize: 12, cursor: 'pointer', padding: 0 }}>Remove reply</button> : null}
          </div>
        )}
      </div>
    )
  }
  if (mine && !review.reply_removed && review.role !== 'seller') {
    return <div style={{ marginTop: 10 }}>{editor('POST', 'Post reply')}</div>
  }
  return null
}

/** A reply shown inside an order card, under the review it answers. */
export function ReplyLine({ review }) {
  if (!review || !review.reply) return null
  return <div className="review-reply" style={{ marginTop: 6, padding: '6px 10px', background: '#faf8f3', borderRadius: 8, fontSize: 12, color: '#2A1C12' }}><b>Seller reply:</b> {review.reply}{review.reply_edited_at ? <span style={{ color: '#5C4A3A' }}> (edited)</span> : null}</div>
}
