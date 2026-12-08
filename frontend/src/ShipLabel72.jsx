// Seller's shipping label for an order (labels bought through Lot-ly). Shown only when the API says labels are on
// (order.ship_labels_enabled). Plain wording, Hearth colors, big tap targets.
import { useState } from 'react'
import { apiJson } from './lib.jsx'
import { PickupBox } from './ShipPickup74.jsx'

const brown = '#5C4A3A'
const card = { background: '#FBF6EE', border: '1px solid #E6D4BE', borderRadius: 12, padding: 12, marginBottom: 10 }
const btn = { padding: '10px 16px', minHeight: 44, background: '#111', color: '#fff', border: 'none', borderRadius: 10, fontSize: 16, fontWeight: 600, cursor: 'pointer' }
const ghost = { ...btn, background: '#fff', color: '#111', border: '1px solid #111' }

export function ShipLabelPanel({ order, onReload }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const l = order.ship_label || null
  const status = l && l.status
  const get = async (force) => {
    setBusy(true); setError('')
    const d = await apiJson('/api/orders/' + encodeURIComponent(order.id) + '/label', { method: 'POST', json: true, body: JSON.stringify(force ? { force: true } : {}) })
    setBusy(false)
    if (d && d.error) { setError(d.error); if (onReload) onReload(); return }
    if (onReload) onReload()
  }
  if (order.status !== 'pending' && !(l && status === 'purchased')) return null

  if (status === 'purchased') {
    return (
      <div className="ship-label" style={card} aria-label="Shipping label">
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>Your shipping label is ready</div>
        <div style={{ fontSize: 13, color: brown, lineHeight: 1.5, marginBottom: 10 }}>
          Print it, tape it to the package and drop it off. Lot-ly marks the order shipped when the carrier scans it.
          {l.tracking_number ? <> Tracking: <strong>{l.tracking_number}</strong>.</> : null}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {l.pdf_url ? <a className="ship-label-pdf" href={l.pdf_url} target="_blank" rel="noopener noreferrer" style={{ ...btn, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Open label (PDF)</a> : null}
          {l.qr_url ? <a className="ship-label-qr" href={l.qr_url} target="_blank" rel="noopener noreferrer" style={{ ...ghost, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>No printer? Show QR code</a> : null}
        </div>
        <PickupBox order={order} onReload={onReload} />
        {l.qr_url ? (
          <details style={{ marginTop: 10, fontSize: 13, color: brown }}>
            <summary style={{ cursor: 'pointer', minHeight: 32 }}>How the QR code works</summary>
            <div style={{ padding: '6px 0', lineHeight: 1.5 }}>Pack and seal the package, then show the QR code at a Post Office that prints labels at the counter or a self-service kiosk. They print the label for you.</div>
            <img src={l.qr_url} alt="QR code for printing the label at a Post Office" style={{ width: 160, height: 160, background: '#fff', borderRadius: 8 }} />
          </details>
        ) : null}
      </div>
    )
  }
  if (status === 'needs_address' || status === 'address_problem' || status === 'failed') {
    return (
      <div className="ship-label" style={{ ...card, background: '#FDF3E7' }} role="status">
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>We couldn't make your label yet</div>
        <div style={{ fontSize: 13, color: brown, lineHeight: 1.5, marginBottom: 10 }}>{(l && l.error) || 'Something went wrong. You can try again.'}</div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" disabled={busy} onClick={() => get(false)} style={btn}>{busy ? 'Trying…' : 'Try again'}</button>
          {status === 'address_problem' ? <button type="button" disabled={busy} onClick={() => get(true)} style={ghost}>Make the label anyway</button> : null}
        </div>
        {error ? <div role="alert" style={{ fontSize: 13, color: '#A33B24', marginTop: 8 }}>{error}</div> : null}
      </div>
    )
  }
  if (status === 'void_requested' || status === 'voided') {
    return <div className="ship-label" style={card} role="status"><div style={{ fontSize: 13, color: brown }}>The label for this order was cancelled and the postage is being refunded. Don't use it.</div></div>
  }
  if (order.status !== 'pending') return null
  return (
    <div className="ship-label" style={card}>
      <div style={{ fontSize: 13, color: brown, lineHeight: 1.5, marginBottom: 10 }}>{status === 'buying' ? 'Making your label…' : 'Your prepaid label is made once the order is paid. Shipping is covered by what the buyer paid.'}</div>
      <button type="button" disabled={busy || status === 'buying'} onClick={() => get(false)} style={btn}>{busy ? 'Making label…' : 'Get shipping label'}</button>
      {error ? <div role="alert" style={{ fontSize: 13, color: '#A33B24', marginTop: 8 }}>{error}</div> : null}
    </div>
  )
}
