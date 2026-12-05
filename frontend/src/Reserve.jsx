// Feature 42(b): the seller's "Reserve for this buyer" control, used in a message thread and on a pending offer.
// Fixed-price listings only. A single-item listing is held whole; a listing with stock holds a number of units, or one
// variation (size / colour) of it. The hold lasts 24 or 48 hours, or until the seller releases it.
import { useEffect, useState } from 'react'
import { apiJson, authHeaders } from './lib.jsx'
import { variantLabel } from '../../shared/variants.js'
import { fmtWhen } from './Listing42.jsx'

const sel = { padding: '8px 10px', border: '1px solid #D7C0A6', borderRadius: 8, fontSize: 13, background: '#fff', color: '#2A1C12', minHeight: 36 }
const btn = { minHeight: 36, padding: '0 12px', borderRadius: 8, border: '1px solid #D7C0A6', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#2A1C12' }

export function ReservePanel({ lotId, buyerId, buyerName, offerId, onChanged, onClose }) {
  const [lot, setLot] = useState(null)
  const [mine, setMine] = useState(null)
  const [hours, setHours] = useState('24')
  const [variantId, setVariantId] = useState('')
  const [qty, setQty] = useState(1)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')

  const load = async () => {
    const [l, r] = await Promise.all([
      apiJson('/api/lots/' + encodeURIComponent(lotId) + '?fresh=1', { headers: authHeaders() }),
      apiJson('/api/lots/' + encodeURIComponent(lotId) + '/reservations', { headers: authHeaders() }),
    ])
    if (l && l.lot) setLot(l.lot)
    const list = (r && r.reservations) || []
    setMine(list.find((x) => x.buyer_id === buyerId) || null)
  }
  useEffect(() => { load().catch(() => setErr('Could not load this listing')) }, [lotId, buyerId])

  const dims = lot && Array.isArray(lot.variant_dims) && lot.variant_dims.length ? lot.variant_dims : null
  const variants = lot && Array.isArray(lot.variants) ? lot.variants : []
  const stocked = !!(lot && lot.quantity != null)
  const pickedVariant = dims ? variants.find((v) => v.id === variantId) : null
  const maxQty = dims ? (pickedVariant ? Number(pickedVariant.quantity) || 0 : 0) : (stocked ? Number(lot.quantity) || 0 : 1)

  const reserve = async () => {
    setBusy(true); setErr('')
    const body = { hours: Number(hours) }
    if (offerId) body.offer_id = offerId; else body.buyer_id = buyerId
    if (dims) body.variant_id = variantId || undefined
    if (stocked) body.quantity = qty
    const d = await apiJson('/api/lots/' + encodeURIComponent(lotId) + '/reserve', { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body) })
    setBusy(false)
    if (d && d.error) { setErr(d.error); return }
    setDone('Reserved for ' + (buyerName || 'the buyer') + ' until ' + fmtWhen(d.reservation && d.reservation.expires_at))
    await load().catch(() => {})
    onChanged && onChanged()
  }
  const release = async () => {
    if (!mine) return
    setBusy(true); setErr('')
    const d = await apiJson('/api/lots/' + encodeURIComponent(lotId) + '/release', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ reservation_id: mine.id }) })
    setBusy(false)
    if (d && d.error) { setErr(d.error); return }
    setDone('Released. Anyone can buy it now.')
    await load().catch(() => {})
    onChanged && onChanged()
  }

  return (
    <div className="reserve-panel" role="group" aria-label={'Reserve for ' + (buyerName || 'this buyer')} style={{ width: '100%', marginTop: 8, padding: 10, border: '1px solid #D7C0A6', borderRadius: 10, background: '#FBF6EC', display: 'grid', gap: 8 }}>
      {!lot ? <div style={{ fontSize: 13, color: '#5C4A3A' }}>{err || 'Loading…'}</div> : mine ? (
        <>
          <div style={{ fontSize: 13, color: '#2A1C12' }}><b>Reserved for {mine.buyer_name || buyerName || 'this buyer'}</b> until {fmtWhen(mine.expires_at)}{mine.variant_label ? ' · ' + mine.variant_label : ''}{mine.quantity > 1 ? ' · ' + mine.quantity + ' units' : ''}.</div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" disabled={busy} onClick={release} style={btn}>{busy ? 'Releasing…' : 'Release reservation'}</button>
            {onClose ? <button type="button" onClick={onClose} style={btn}>Close</button> : null}
          </div>
        </>
      ) : (
        <>
          <div style={{ fontSize: 13, color: '#2A1C12' }}>Hold {dims ? 'one option' : stocked ? 'some units' : 'this item'} for {buyerName || 'this buyer'}. Only they can buy it, and everyone else sees "Reserved".</div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={{ fontSize: 13, display: 'inline-flex', gap: 6, alignItems: 'center' }}>For
              <select name="reserve_hours" value={hours} onChange={(e) => setHours(e.target.value)} style={sel}>
                <option value="24">24 hours</option>
                <option value="48">48 hours</option>
              </select>
            </label>
            {dims ? (
              <label style={{ fontSize: 13, display: 'inline-flex', gap: 6, alignItems: 'center' }}>Option
                <select name="reserve_variant" value={variantId} onChange={(e) => { setVariantId(e.target.value); setQty(1) }} style={sel}>
                  <option value="">Choose…</option>
                  {variants.filter((v) => Number(v.quantity) > 0).map((v) => <option key={v.id} value={v.id}>{variantLabel(dims, v)} ({v.quantity} left)</option>)}
                </select>
              </label>
            ) : null}
            {stocked && maxQty > 1 ? (
              <label style={{ fontSize: 13, display: 'inline-flex', gap: 6, alignItems: 'center' }}>Units
                <select name="reserve_qty" value={qty} onChange={(e) => setQty(parseInt(e.target.value, 10) || 1)} style={sel}>
                  {Array.from({ length: Math.min(maxQty, 10) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            ) : null}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" disabled={busy || (!!dims && !variantId)} onClick={reserve} style={{ ...btn, background: '#2A1C12', color: '#fff', borderColor: '#2A1C12' }}>{busy ? 'Reserving…' : 'Reserve'}</button>
            {onClose ? <button type="button" onClick={onClose} style={btn}>Cancel</button> : null}
          </div>
        </>
      )}
      {err && lot ? <div role="alert" style={{ fontSize: 12, color: '#A33B24' }}>{err}</div> : null}
      {done ? <div role="status" style={{ fontSize: 12, color: '#1C4A32' }}>{done}</div> : null}
    </div>
  )
}
