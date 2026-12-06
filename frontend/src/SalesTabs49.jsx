// Feature 49: the Sales page in three tabs (To ship, Shipped, Done) with counts, a bulk "Mark shipped" panel and
// "Print all label previews". Shipping uses the same endpoint as the single-order button, one order at a time, so every
// server check (address, status, pickup) still applies and a failure on one order never blocks the others.
import { useState } from 'react'
import { apiFetch, authHeaders, detectCarrier } from './lib.jsx'
import { BulkLabelPreviewModal } from './LabelPreview47.jsx'
import { canBulkShip, groupSales, BULK_MAX } from '../../shared/sales-tabs.js'

const ink = '#2A1C12'
const muted = '#5C4A3A'

const TABS = [['toship', 'To ship'], ['shipped', 'Shipped'], ['done', 'Done']]
const btn = { minHeight: 44, padding: '0 16px', borderRadius: 10, border: '1px solid #D7C0A6', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', color: ink, fontFamily: 'inherit' }
const btnDark = { ...btn, background: ink, color: '#fff', borderColor: ink }
const field = { minHeight: 40, padding: '0 10px', border: '1px solid #e0d2bf', borderRadius: 10, fontSize: 14, background: '#fff', minWidth: 0, fontFamily: 'inherit' }

function BulkShipPanel({ orders: live, onClose, onDone }) {
  // Keep the rows that were on screen when it opened, so each shows its own result even after the page reloads underneath.
  const [orders] = useState(live)
  const [sel, setSel] = useState(() => new Set(orders.map(o => o.id)))
  const [carrier, setCarrier] = useState({})
  const [tracking, setTracking] = useState({})
  const [result, setResult] = useState({})
  const [busy, setBusy] = useState(false)
  const chosen = orders.filter(o => sel.has(o.id) && result[o.id] !== 'ok')
  const toggle = (id) => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const run = async () => {
    if (!chosen.length || busy) return
    setBusy(true)
    for (const o of chosen) {
      const t = (tracking[o.id] || '').trim()
      const c = carrier[o.id] === undefined ? 'USPS' : carrier[o.id]
      setResult(r => ({ ...r, [o.id]: 'busy' }))
      try {
        const res = await apiFetch('/api/orders/' + encodeURIComponent(o.id) + '/ship', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ carrier: c || detectCarrier(t) || undefined, tracking_number: t }) })
        const d = await res.json().catch(() => ({}))
        setResult(r => ({ ...r, [o.id]: res.ok && !d.error ? 'ok' : (d.error || 'Could not mark this one shipped') }))
      } catch { setResult(r => ({ ...r, [o.id]: 'Could not reach Lot-ly. Try again.' })) }
    }
    setBusy(false)
    onDone()
  }
  const okCount = Object.values(result).filter(v => v === 'ok').length
  return (
    <section className="bulk-ship" aria-label="Mark several orders as shipped" style={{ background: '#FBF6EE', border: '1px solid #E6D4BE', borderRadius: 12, padding: 14, marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
        <h3 style={{ margin: 0, fontSize: 16 }}>Mark several as shipped</h3>
        <button type="button" onClick={onClose} aria-label="Close bulk shipping" style={{ ...btn, minWidth: 44, padding: 0 }}>×</button>
      </div>
      <div style={{ fontSize: 13, color: muted, marginBottom: 10, lineHeight: 1.5 }}>Add a tracking number for each package, or leave it blank to skip it. Buyers can only follow a package that has a tracking number, so add it when you can.</div>
      {orders.map(o => {
        const r = result[o.id]
        const t = tracking[o.id] || ''
        const c = carrier[o.id] === undefined ? 'USPS' : carrier[o.id]
        return (
          <div key={o.id} className="bulk-row" style={{ borderTop: '1px solid #EBDDC9', padding: '10px 0', opacity: r === 'ok' ? 0.6 : 1 }}>
            <label style={{ display: 'flex', gap: 10, alignItems: 'center', fontSize: 14, fontWeight: 600, minHeight: 32 }}>
              <input type="checkbox" checked={sel.has(o.id) && r !== 'ok'} disabled={busy || r === 'ok'} onChange={() => toggle(o.id)} aria-label={'Include ' + o.title} style={{ width: 20, height: 20 }} />
              <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{o.title}</span>
            </label>
            <div style={{ fontSize: 12, color: muted, margin: '0 0 6px 30px' }}>To {o.ship_name || o.buyer_name || 'the buyer'}{o.ship_city ? ', ' + o.ship_city + (o.ship_state ? ' ' + o.ship_state : '') : ''} · Order #{o.id.slice(0, 8)}</div>
            <div style={{ display: 'flex', gap: 8, margin: '0 0 0 30px', flexWrap: 'wrap' }}>
              <select aria-label={'Carrier for ' + o.title} value={c} disabled={busy || r === 'ok'} onChange={e => setCarrier(x => ({ ...x, [o.id]: e.target.value }))} style={{ ...field, flex: '0 0 auto' }}>
                <option value="USPS">USPS</option><option value="UPS">UPS</option><option value="FedEx">FedEx</option><option value="DHL">DHL</option><option value="">Other</option>
              </select>
              <input aria-label={'Tracking number for ' + o.title} placeholder="Tracking number (optional)" value={t} disabled={busy || r === 'ok'} onChange={e => setTracking(x => ({ ...x, [o.id]: e.target.value }))} style={{ ...field, flex: '1 1 160px' }} />
            </div>
            {r === 'ok' ? <div role="status" style={{ margin: '6px 0 0 30px', fontSize: 13, color: '#1b6b45', fontWeight: 600 }}>✓ Marked as shipped</div> : null}
            {r === 'busy' ? <div role="status" style={{ margin: '6px 0 0 30px', fontSize: 13, color: muted }}>Marking as shipped…</div> : null}
            {r && r !== 'ok' && r !== 'busy' ? <div role="alert" style={{ margin: '6px 0 0 30px', fontSize: 13, color: '#A33B24' }}>{r}</div> : null}
          </div>
        )
      })}
      <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="bulk-ship-go" disabled={busy || !chosen.length} onClick={run} style={btnDark}>{busy ? 'Marking…' : chosen.length ? 'Mark ' + chosen.length + (chosen.length === 1 ? ' order' : ' orders') + ' as shipped' : (okCount ? 'All done' : 'Pick at least one order')}</button>
        <button type="button" disabled={busy} onClick={onClose} style={btn}>{okCount ? 'Close' : 'Cancel'}</button>
      </div>
    </section>
  )
}

export function SalesTabs({ orders, renderCard, onChanged }) {
  const groups = groupSales(orders)
  const first = TABS.map(t => t[0]).find(k => groups[k].length) || 'toship'
  const fromUrl = (() => { try { const q = new URLSearchParams(window.location.search).get('tab'); return TABS.some(t => t[0] === q) ? q : null } catch { return null } })()
  const [picked, setPicked] = useState(fromUrl)
  const [bulk, setBulk] = useState(false)
  const [printing, setPrinting] = useState(false)
  const tab = picked || first
  const choose = (k) => {
    setPicked(k); setBulk(false)
    try { const u = new URL(window.location.href); k === 'toship' ? u.searchParams.delete('tab') : u.searchParams.set('tab', k); window.history.replaceState(window.history.state, '', u.pathname + u.search + u.hash) } catch { /* the URL is a nicety */ }
  }
  const shippable = groups.toship.filter(canBulkShip).slice(0, BULK_MAX)
  const list = groups[tab]
  const empty = { toship: 'Nothing to ship right now. New sales show up here.', shipped: 'Nothing is on its way right now.', done: 'Finished sales show up here.' }[tab]
  return (
    <div className="sales-tabs">
      <div role="tablist" aria-label="Sales" className="sales-tablist" style={{ display: 'flex', gap: 6, marginBottom: 12, overflowX: 'auto' }}>
        {TABS.map(([k, label]) => (
          <button key={k} type="button" role="tab" id={'sales-tab-' + k} aria-selected={tab === k} aria-controls="sales-tabpanel" onClick={() => choose(k)}
            style={{ flex: '1 1 0', minHeight: 44, padding: '0 12px', borderRadius: 999, border: '1px solid ' + (tab === k ? ink : '#D7C0A6'), background: tab === k ? ink : '#fff', color: tab === k ? '#fff' : ink, fontSize: 14, fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: 'inherit' }}>
            {label} <span className="sales-tab-count" style={{ opacity: tab === k ? 0.9 : 0.75 }}>({groups[k].length})</span>
          </button>
        ))}
      </div>
      <div id="sales-tabpanel" role="tabpanel" aria-labelledby={'sales-tab-' + tab}>
        {tab === 'toship' && shippable.length >= 2 && !bulk && (
          <div className="sales-bulk-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
            <button type="button" className="bulk-ship-open" onClick={() => { setPicked('toship'); setBulk(true) }} style={btnDark}>Mark several as shipped</button>
            <button type="button" className="bulk-labels-open" onClick={() => setPrinting(true)} style={btn}>Print all label previews ({shippable.length})</button>
          </div>
        )}
        {tab === 'toship' && bulk && <BulkShipPanel orders={shippable} onClose={() => setBulk(false)} onDone={onChanged} />}
        {list.length === 0 && (tab !== 'toship' || groups.waiting.length === 0) && <div style={{ color: '#6b6b6b', fontSize: 14, margin: '4px 0 12px' }}>{empty}</div>}
        {list.map(o => renderCard(o))}
        {tab === 'toship' && groups.waiting.length > 0 && (
          <div className="sales-waiting" style={{ marginTop: list.length ? 8 : 0 }}>
            <h3 style={{ margin: '4px 0 8px', fontSize: 14, color: muted }}>Waiting for the buyer ({groups.waiting.length})</h3>
            {groups.waiting.map(o => renderCard(o))}
          </div>
        )}
      </div>
      {printing && <BulkLabelPreviewModal orders={shippable} onClose={() => setPrinting(false)} />}
    </div>
  )
}
