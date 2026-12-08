// "Have USPS pick it up" on the seller's label card. Only shown when labels are on (the same switch as labels) and the order has a USPS label.
import { useEffect, useState } from 'react'
import { apiJson } from './lib.jsx'
import { pickupDayLabel, canOfferPickup, phoneLooksValid } from './pickup74.js'

const brown = '#5C4A3A'
const btn = { padding: '10px 16px', minHeight: 44, background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 16, fontWeight: 600, cursor: 'pointer' }
const ghost = { ...btn, background: '#fff', color: '#111', border: '1px solid #111' }
const field = { width: '100%', boxSizing: 'border-box', minHeight: 44, padding: '10px 12px', fontSize: 16, border: '1px solid #D9C6AE', borderRadius: 10, background: '#fff', color: '#111' }
const labelStyle = { display: 'block', fontSize: 13, fontWeight: 600, color: brown, margin: '10px 0 4px' }

export function PickupBox({ order, onReload }) {
  const p = order.usps_pickup || null
  const live = p && p.status === 'scheduled'
  const [open, setOpen] = useState(false)
  const [dates, setDates] = useState(null)
  const [day, setDay] = useState('')
  const [phone, setPhone] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open || dates) return
    let off = false
    apiJson('/api/shipping/pickup-dates').then((d) => { if (!off) { const list = (d && d.dates) || []; setDates(list); if (list[0]) setDay(list[0]) } })
    return () => { off = true }
  }, [open, dates])

  if (!canOfferPickup(order)) return null

  const book = async (e) => {
    e.preventDefault()
    if (!phoneLooksValid(phone)) { setError('Enter a 10-digit phone number the driver can call.'); return }
    setBusy(true); setError('')
    const d = await apiJson('/api/orders/' + encodeURIComponent(order.id) + '/usps-pickup', { method: 'POST', json: true, body: JSON.stringify({ date: day, phone, instructions: note }) })
    setBusy(false)
    if (d && d.error) { setError(d.error); return }
    setOpen(false)
    if (onReload) onReload()
  }
  const cancel = async () => {
    setBusy(true); setError('')
    const d = await apiJson('/api/orders/' + encodeURIComponent(order.id) + '/usps-pickup/cancel', { method: 'POST', json: true, body: '{}' })
    setBusy(false)
    if (d && d.error) { setError(d.error); return }
    if (onReload) onReload()
  }

  if (live) {
    return (
      <div className="usps-pickup" style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #E6D4BE' }} role="status">
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>USPS is picking this up on {pickupDayLabel(p.date)}</div>
        <div style={{ fontSize: 13, color: brown, lineHeight: 1.5, marginBottom: 10 }}>
          Have the sealed package with the label on it where you told them, any time that day.
          {p.confirmation ? <> Confirmation: <strong>{p.confirmation}</strong>.</> : null}
        </div>
        <button type="button" disabled={busy} onClick={cancel} style={ghost}>{busy ? 'Cancelling…' : 'Cancel the pickup'}</button>
        {error ? <div role="alert" style={{ fontSize: 13, color: '#A33B24', marginTop: 8 }}>{error}</div> : null}
      </div>
    )
  }

  return (
    <div className="usps-pickup" style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid #E6D4BE' }}>
      {!open ? (
        <>
          <div style={{ fontSize: 13, color: brown, lineHeight: 1.5, marginBottom: 8 }}>Don't want to go to the Post Office? USPS can pick the package up at your door. It's free.</div>
          <button type="button" onClick={() => setOpen(true)} style={ghost}>Have USPS pick it up</button>
        </>
      ) : (
        <form onSubmit={book} aria-label="Book a USPS pickup">
          <div style={{ fontSize: 14, fontWeight: 700 }}>Have USPS pick it up</div>
          <label style={labelStyle} htmlFor={'pu-day-' + order.id}>Day</label>
          {dates === null ? <div style={{ fontSize: 13, color: brown }}>Loading days…</div> : dates.length === 0 ? <div style={{ fontSize: 13, color: brown }}>Pickups aren't available right now.</div> : (
            <select id={'pu-day-' + order.id} value={day} onChange={(e) => setDay(e.target.value)} style={field}>
              {dates.map((d) => <option key={d} value={d}>{pickupDayLabel(d)}</option>)}
            </select>
          )}
          <label style={labelStyle} htmlFor={'pu-tel-' + order.id}>Phone number (for the driver)</label>
          <input id={'pu-tel-' + order.id} type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} style={field} placeholder="918-555-0142" />
          <label style={labelStyle} htmlFor={'pu-note-' + order.id}>Where should they look? (optional)</label>
          <input id={'pu-note-' + order.id} type="text" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} style={field} placeholder="Front porch, by the door" />
          <div style={{ fontSize: 12, color: brown, margin: '8px 0 10px', lineHeight: 1.5 }}>USPS comes to your ship-from address. We pass your phone number to USPS for the pickup and don't keep it.</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="submit" disabled={busy || !day} style={btn}>{busy ? 'Booking…' : 'Book the pickup'}</button>
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setError('') }} style={ghost}>Not now</button>
          </div>
          {error ? <div role="alert" style={{ fontSize: 13, color: '#A33B24', marginTop: 8 }}>{error}</div> : null}
        </form>
      )}
    </div>
  )
}
