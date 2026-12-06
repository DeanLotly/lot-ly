// Feature 47: label preview and packing slip for the seller. Shows what a shipping label will carry before any postage is
// bought. It is clearly marked "preview only" and prints on its own sheet (print styles hide the rest of the page).
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { apiJson, authHeaders, useFocusTrap, useLockBody } from './lib.jsx'

const fmtShipBy = (secs) => new Date(secs * 1000).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })

const ink = '#2A1C12'
const muted = '#5C4A3A'
const btn = { minHeight: 44, padding: '0 16px', borderRadius: 10, border: '1px solid #D7C0A6', background: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer', color: ink, fontFamily: 'inherit' }
const btnDark = { ...btn, background: ink, color: '#fff', borderColor: ink }

const PRINT_CSS = `
@media print {
  body > *:not(.lp-root) { display: none !important; }
  .lp-root { position: static !important; background: #fff !important; padding: 0 !important; display: block !important; }
  .lp-panel { box-shadow: none !important; max-height: none !important; border-radius: 0 !important; width: auto !important; max-width: none !important; overflow: visible !important; }
  .lp-noprint { display: none !important; }
  .lp-sheet { break-inside: avoid; }
}
`

function Address({ label, a, empty }) {
  return (
    <div>
      <div style={{ fontSize: 11, letterSpacing: 0.6, textTransform: 'uppercase', color: muted, fontWeight: 700, marginBottom: 2 }}>{label}</div>
      {a ? a.lines.map((l, i) => <div key={i} style={{ fontSize: label === 'Ship to' ? 17 : 13, fontWeight: label === 'Ship to' && i === 0 ? 700 : 500, lineHeight: 1.35 }}>{l}</div>)
        : <div style={{ fontSize: 13, color: '#7a2c1a' }}>{empty}</div>}
    </div>
  )
}

export function LabelPreviewButton({ order }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="label-preview-open" onClick={() => setOpen(true)} style={{ ...btn, minHeight: 40, fontSize: 13, marginBottom: 8, width: '100%' }}>Preview label and packing slip</button>
      {open ? <LabelPreviewModal orderId={order.id} onClose={() => setOpen(false)} /> : null}
    </>
  )
}

export function LabelPreviewModal({ orderId, onClose }) {
  const ref = useRef(null)
  const [state, setState] = useState({ loading: true })
  useLockBody()
  useFocusTrap(true, ref, { onEscape: onClose })
  useEffect(() => {
    let live = true
    apiJson('/api/orders/' + encodeURIComponent(orderId) + '/label-preview', { headers: authHeaders() })
      .then(d => { if (live) setState(d.error ? { error: d.error } : { p: d.preview }) })
      .catch(() => live && setState({ error: 'Could not load the preview. Try again.' }))
    return () => { live = false }
  }, [orderId])
  const p = state.p
  const node = (
    <div className="lp-root" role="dialog" aria-modal="true" aria-label="Label preview and packing slip" style={{ position: 'fixed', inset: 0, background: 'rgba(42,28,18,0.7)', zIndex: 320, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 12, overflowY: 'auto' }} onClick={onClose}>
      <style>{PRINT_CSS}</style>
      <div ref={ref} className="lp-panel" style={{ background: '#FBF6EE', borderRadius: 16, width: '100%', maxWidth: 560, padding: 16, margin: 'auto', boxSizing: 'border-box' }} onClick={e => e.stopPropagation()}>
        <div className="lp-noprint" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>Label preview</h2>
          <button type="button" onClick={onClose} aria-label="Close" style={{ ...btn, minWidth: 44, padding: 0 }}>×</button>
        </div>
        {state.loading ? <div style={{ minHeight: 160, color: muted }}>Loading…</div> : null}
        {state.error ? <div role="alert" style={{ color: '#A33B24', fontSize: 14, padding: '12px 0' }}>{state.error}</div> : null}
        {p ? (
          <>
            <LabelSheets p={p} />
            <div className="lp-noprint" style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
              <button type="button" className="label-preview-print" onClick={() => window.print()} style={btnDark}>Print</button>
              <button type="button" onClick={onClose} style={btn}>Close</button>
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
  return typeof document === 'undefined' ? null : createPortal(node, document.body)
}

// One order's label and packing slip. Used alone in the single preview and many times in "Print all label previews".
export function LabelSheets({ p, intro = true, notes = true }) {
  return (
    <>
      {intro ? <div className="lp-noprint" style={{ fontSize: 13, color: muted, marginBottom: 10, lineHeight: 1.5 }}>This is a preview of what the label will carry, not postage. Check the address and the package, then buy postage and add the tracking number when you mark the order shipped.</div> : null}
      {notes && p.notes.length ? (
        <ul className="lp-noprint lp-notes" style={{ margin: '0 0 10px', padding: '8px 12px 8px 28px', background: '#FFF4E5', border: '1px solid #E8C48F', borderRadius: 10, fontSize: 13, color: '#5C3A0A' }}>
          {p.notes.map((n, i) => <li key={i}>{n}{/return address/.test(n) ? <> <a href="/account/settings" style={{ color: ink, fontWeight: 600 }}>Open settings</a></> : null}</li>)}
        </ul>
      ) : null}
      <section className="lp-sheet lp-label" aria-label="Shipping label preview" style={{ position: 'relative', background: '#fff', border: '2px solid #2A1C12', borderRadius: 6, padding: 14, marginBottom: 12, overflow: 'hidden' }}>
        <div aria-hidden="true" style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', transform: 'rotate(-18deg)', fontSize: 'clamp(26px, 9vw, 44px)', fontWeight: 800, color: 'rgba(163,59,36,0.13)', letterSpacing: 4, pointerEvents: 'none', whiteSpace: 'nowrap' }}>PREVIEW ONLY</div>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, borderBottom: '1px solid #2A1C12', paddingBottom: 8, marginBottom: 10, fontSize: 12, fontWeight: 700 }}>
          <span>{p.service}</span><span>Order {p.order_ref}</span>
        </div>
        <Address label="From" a={p.from} empty="Return address not set" />
        <div style={{ margin: '14px 0 14px 8%' }}><Address label="Ship to" a={p.to} /></div>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', borderTop: '1px solid #2A1C12', paddingTop: 8, fontSize: 13 }}>
          <span><b>Weight</b> {p.package.weight_text || (p.package.partial_weight_oz ? 'unknown (at least ' + p.package.partial_weight_oz + ' oz)' : 'not set')}</span>
          <span><b>Size</b> {p.package.dims_text || 'not set'}</span>
        </div>
        <div aria-hidden="true" style={{ marginTop: 10, height: 34, border: '1px dashed #8A7460', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11, color: muted }}>Tracking barcode goes here once postage is bought</div>
      </section>
      <section className="lp-sheet lp-slip" aria-label="Packing slip" style={{ background: '#fff', border: '1px solid #E6D4BE', borderRadius: 10, padding: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline', marginBottom: 6 }}>
          <h3 style={{ margin: 0, fontSize: 15 }}>Packing slip</h3>
          <span style={{ fontSize: 12, color: muted }}>Order {p.order_ref}</span>
        </div>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          {p.items.map((it, i) => (
            <li key={i} style={{ display: 'flex', gap: 10, padding: '6px 0', borderTop: i ? '1px solid #F0E6D6' : 'none', fontSize: 14 }}>
              <span style={{ minWidth: 28, fontWeight: 700 }}>{it.quantity}×</span>
              <span>{it.title}{it.variant_label ? <span style={{ color: muted }}> · {it.variant_label}</span> : null}</span>
            </li>
          ))}
        </ul>
        <div style={{ fontSize: 13, color: muted, marginTop: 8 }}>Thanks for your order! Please open the package within a few days of delivery and message the seller if anything is not right.</div>
        {p.ship_by ? <div className="lp-noprint" style={{ fontSize: 12, color: muted, marginTop: 6 }}>Ship by {fmtShipBy(p.ship_by)}</div> : null}
      </section>
    </>
  )
}

// Feature 49: every label preview and packing slip for the chosen sales on one printable page, one order per sheet.
// Still preview-only: no postage is bought. Loads the previews three at a time so it stays light.
export function BulkLabelPreviewModal({ orders, onClose }) {
  const ref = useRef(null)
  const [rows, setRows] = useState(() => orders.map(o => ({ id: o.id, title: o.title, state: 'loading' })))
  useLockBody()
  useFocusTrap(true, ref, { onEscape: onClose })
  useEffect(() => {
    let live = true
    const queue = orders.map(o => o.id)
    const put = (id, patch) => live && setRows(rs => rs.map(r => r.id === id ? { ...r, ...patch } : r))
    const worker = async () => {
      while (live && queue.length) {
        const id = queue.shift()
        try {
          const d = await apiJson('/api/orders/' + encodeURIComponent(id) + '/label-preview', { headers: authHeaders() })
          put(id, d.error ? { state: 'error', error: d.error } : { state: 'ok', p: d.preview })
        } catch { put(id, { state: 'error', error: 'Could not load this preview.' }) }
      }
    }
    Promise.all([worker(), worker(), worker()])
    return () => { live = false }
  }, [])
  const ready = rows.filter(r => r.state === 'ok')
  const waiting = rows.filter(r => r.state === 'loading').length
  // The same notes would repeat on every order, so they are shown once at the top.
  const sharedNotes = [...new Set(ready.flatMap(r => r.p.notes || []))]
  const node = (
    <div className="lp-root lp-bulk" role="dialog" aria-modal="true" aria-label="All label previews" style={{ position: 'fixed', inset: 0, background: 'rgba(42,28,18,0.7)', zIndex: 320, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 12, overflowY: 'auto' }} onClick={onClose}>
      <style>{PRINT_CSS + '@media print { .lp-order { break-after: page; page-break-after: always; margin-bottom: 0 !important; } .lp-order:last-child { break-after: auto; page-break-after: auto; } }'}</style>
      <div ref={ref} className="lp-panel" style={{ background: '#FBF6EE', borderRadius: 16, width: '100%', maxWidth: 560, padding: 16, margin: 'auto', boxSizing: 'border-box' }} onClick={e => e.stopPropagation()}>
        <div className="lp-noprint" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>All label previews ({rows.length})</h2>
          <button type="button" onClick={onClose} aria-label="Close" style={{ ...btn, minWidth: 44, padding: 0 }}>×</button>
        </div>
        <div className="lp-noprint" style={{ fontSize: 13, color: muted, marginBottom: 10, lineHeight: 1.5 }}>These are previews of what each label will carry, not postage. Check every address, then print them together. Each order starts on its own page.</div>
        {waiting ? <div className="lp-noprint" role="status" style={{ fontSize: 13, color: muted, marginBottom: 10 }}>Loading {waiting} more…</div> : null}
        {rows.filter(r => r.state === 'error').map(r => (
          <div key={r.id} className="lp-noprint" role="alert" style={{ color: '#A33B24', fontSize: 13, padding: '6px 0' }}>{r.title}: {r.error}</div>
        ))}
        {sharedNotes.length ? (
          <ul className="lp-noprint lp-notes" style={{ margin: '0 0 12px', padding: '8px 12px 8px 28px', background: '#FFF4E5', border: '1px solid #E8C48F', borderRadius: 10, fontSize: 13, color: '#5C3A0A', lineHeight: 1.5 }}>
            {sharedNotes.map((n, i) => <li key={i}>{n}{/return address/.test(n) ? <> <a href="/account/settings" style={{ color: ink, fontWeight: 600 }}>Open settings</a></> : null}</li>)}
          </ul>
        ) : null}
        {ready.map(r => (
          <div key={r.id} className="lp-order" style={{ marginBottom: 18 }}>
            <LabelSheets p={r.p} intro={false} notes={false} />
          </div>
        ))}
        <div className="lp-noprint" style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          <button type="button" className="label-preview-print" disabled={!ready.length || waiting > 0} onClick={() => window.print()} style={btnDark}>{waiting ? 'Loading…' : 'Print ' + ready.length + (ready.length === 1 ? ' preview' : ' previews')}</button>
          <button type="button" onClick={onClose} style={btn}>Close</button>
        </div>
      </div>
    </div>
  )
  return typeof document === 'undefined' ? null : createPortal(node, document.body)
}
