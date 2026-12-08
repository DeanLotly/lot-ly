// Sales-tax pieces: the Oklahoma "not collected" notice, the "Sales tax is added next" line, the receipt rows, and the admin screen.
// Everything stays quiet unless the API says it applies (notice only after Oklahoma crosses its threshold; tax only when collection is on).
import { useEffect, useState } from 'react'
import { apiFetch, authHeaders, money } from './lib.jsx'
import { OK_NOTICE_TEXT, OK_NOTICE_MORE_URL, stateCodeOf } from '../../shared/sales-tax.js'

const ink = '#3F2A1D'
const muted = '#8A7460'
const line = '#E6D4BE'
const cream = '#F6EFE3'
const pine = '#3F6B4A'
const rust = '#A33B24'

let publicInfo = null
let publicPromise = null
const loadPublic = () => {
  if (!publicPromise) publicPromise = apiFetch('/api/sales-tax/public', { auth: false }).then(r => r.json()).then(d => { publicInfo = d || {}; return publicInfo }).catch(() => { publicPromise = null; return {} })
  return publicPromise
}
export function useSalesTaxPublic() {
  const [info, setInfo] = useState(publicInfo)
  useEffect(() => { if (!publicInfo) loadPublic().then(setInfo) }, [])
  return info || {}
}

/** At checkout, under the price summary. Shows nothing for most buyers. */
export function SalesTaxCheckoutNote({ state }) {
  const info = useSalesTaxPublic()
  const code = stateCodeOf(state)
  if (!code) return null
  const box = { marginTop: -6, marginBottom: 14, padding: '10px 12px', background: cream, border: '1px solid ' + line, borderRadius: 10, fontSize: 13, color: ink, lineHeight: 1.5 }
  if ((info.notice_states || []).includes(code)) {
    return (
      <div className="sales-tax-note" role="note" style={box}>
        <div>{info.notice_text || OK_NOTICE_TEXT}</div>
        <div style={{ fontSize: 12, color: muted, marginTop: 4 }}>Ask the Oklahoma Tax Commission whether and how to pay use tax: <a href={OK_NOTICE_MORE_URL} target="_blank" rel="noopener noreferrer" style={{ color: pine }}>oklahoma.gov/tax</a></div>
      </div>
    )
  }
  if ((info.collecting_states || []).includes(code)) {
    return <div className="sales-tax-note" role="note" style={box}>Sales tax is worked out for your address and shown on the payment page before you pay.</div>
  }
  return null
}

/** Rows for the receipt card (Order details). */
export function SalesTaxReceiptRows({ order }) {
  const tax = Number(order && order.tax) || 0
  return (
    <>
      {tax > 0 ? <div className="od-line"><span>Sales tax</span><span>{money(tax)}</span></div> : null}
    </>
  )
}
export function SalesTaxReceiptNote({ order }) {
  if (!order || !Number(order.tax_notice)) return null
  return (
    <p className="od-help" role="note" style={{ margin: '0 0 10px' }}>
      {OK_NOTICE_TEXT} <a href={OK_NOTICE_MORE_URL} target="_blank" rel="noopener noreferrer" style={{ color: pine }}>Ask the Oklahoma Tax Commission</a>
    </p>
  )
}

// ---------------------------------------------------------------- admin

const dollars = (n) => '$' + Number(n).toLocaleString()
const thresholdText = (t) => {
  if (!t) return 'No state sales tax'
  const d = dollars(t.dollars)
  if (!t.transactions) return d
  return t.logic === 'and' ? `${d} and ${t.transactions} sales` : `${d} or ${t.transactions} sales`
}
const periodText = (t) => (t && t.period === 'r12' ? 'last 12 months' : 'this or last calendar year')
const when = (ts) => (ts ? new Date(ts * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '')
const chip = (status) => {
  const m = { crossed: ['Crossed', rust, '#FBE9E4'], approaching: ['Close', '#8A5A00', '#FFF3D6'], ok: ['OK', pine, '#E6F0E8'] }[status] || ['OK', pine, '#E6F0E8']
  return <span style={{ fontSize: 11, fontWeight: 700, color: m[1], background: m[2], borderRadius: 999, padding: '2px 8px', whiteSpace: 'nowrap' }}>{m[0]}</span>
}

export function SalesTaxAdmin() {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [all, setAll] = useState(false)
  const [open, setOpen] = useState('')
  const [year, setYear] = useState(String(new Date().getFullYear() - 1))
  const load = () => apiFetch('/api/admin/sales-tax', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.error) setErr(d.error); else { setData(d); setErr('') } }).catch(() => setErr('Could not load sales tax.'))
  useEffect(() => { load() }, [])
  const post = async (path, body) => {
    setMsg('')
    const r = await apiFetch(path, { method: 'POST', json: true, headers: authHeaders(true), body: JSON.stringify(body || {}) })
    const d = await r.json().catch(() => ({}))
    if (!r.ok) setMsg(d.error || 'That did not work.'); else if (d.note) setMsg(d.note)
    load()
  }
  const download = async (kind) => {
    setMsg('')
    const r = await apiFetch('/api/admin/sales-tax/ok-report?kind=' + kind + '&year=' + encodeURIComponent(year), { headers: authHeaders() })
    if (!r.ok) { setMsg('Could not make the report.'); return }
    const blob = await r.blob()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'oklahoma-' + kind + '-' + year + '.csv'
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  }
  if (err) return <div style={{ color: rust, fontSize: 14 }}>{err}</div>
  if (!data) return <div style={{ color: muted, fontSize: 14 }}>Loading…</div>
  const card = { background: '#fff', border: '1px solid ' + line, borderRadius: 14, padding: 14, marginBottom: 12 }
  const rows = data.states.filter(s => s.kind !== 'no_tax' && (all || s.status !== 'ok' || s.gross_r12 > 0 || s.gross_cy > 0 || s.state === 'OK'))
  const okRow = data.states.find(s => s.state === 'OK')
  const openAlerts = data.alerts.filter(a => !a.acked_at)
  const nm = (code) => (data.states.find(s => s.state === code) || {}).name || code
  return (
    <div className="sales-tax-admin">
      <div style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Sales tax by state</div>
      <p style={{ fontSize: 13, color: muted, margin: '0 0 12px', lineHeight: 1.5 }}>
        Counts what buyers paid for orders shipped to each state. A state turns "Close" at 80% of its limit and "Crossed" at 100%, then needs registering and collecting. {data.note || ''}
      </p>
      {msg ? <div style={{ fontSize: 13, color: pine, marginBottom: 8 }}>{msg}</div> : null}
      {openAlerts.length > 0 && (
        <div style={{ ...card, borderColor: '#E7B8AB', background: '#FFF8F5' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: ink }}>New alerts</div>
            <button type="button" onClick={() => post('/api/admin/sales-tax/alerts/ack')} style={{ minHeight: 36, padding: '4px 12px', borderRadius: 8, border: '1px solid ' + line, background: '#fff', color: ink, fontSize: 13, cursor: 'pointer' }}>Mark all seen</button>
          </div>
          {openAlerts.map(a => (
            <div key={a.id} style={{ fontSize: 13, color: ink, padding: '3px 0' }}>
              {a.kind === 'crossed' ? <b style={{ color: rust }}>{nm(a.state)} crossed its limit</b> : <b>{nm(a.state)} is close to its limit</b>} · {dollars(Math.round(a.gross_cents / 100))}, {a.orders} order{a.orders === 1 ? '' : 's'} · {when(a.created_at)}
            </div>
          ))}
        </div>
      )}
      {rows.length === 0 ? <div style={{ ...card, color: muted, fontSize: 14 }}>No sales to a taxed state yet. Nothing to do.</div> : rows.map(s => (
        <div key={s.state} style={card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: ink }}>{s.name} {chip(s.status)}</div>
            <div style={{ fontSize: 12, color: muted }}>Limit {thresholdText(s.threshold)}{s.kind === 'local_only' ? ' (cities only)' : ''}</div>
          </div>
          <div role="progressbar" aria-label={s.name + ' progress toward limit'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(s.pct))} style={{ height: 8, background: cream, borderRadius: 999, margin: '8px 0', overflow: 'hidden' }}>
            <div style={{ width: Math.min(100, s.pct) + '%', height: '100%', background: s.status === 'crossed' ? rust : s.status === 'approaching' ? '#C58B1B' : pine }} />
          </div>
          <div style={{ fontSize: 13, color: ink }}>
            {dollars(Math.round(s.gross_r12 / 100))} over {s.orders_r12} order{s.orders_r12 === 1 ? '' : 's'} in the last 12 months · {dollars(Math.round(s.gross_cy / 100))} this year · {Math.round(s.pct)}% of the limit ({periodText(s.threshold)})
          </div>
          {s.crossed_at ? <div style={{ fontSize: 12, color: rust, marginTop: 4 }}>Crossed {when(s.crossed_at)}</div> : null}
          {s.confidence !== 'high' ? <div style={{ fontSize: 12, color: '#8A5A00', marginTop: 4 }}>Check this one: {s.note}</div> : null}
          {s.can_collect ? (
            <div style={{ marginTop: 10, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontSize: 13, color: ink, minHeight: 36, cursor: 'pointer' }}>
                <input type="checkbox" checked={s.collecting} onChange={e => post('/api/admin/sales-tax/state', { state: s.state, collecting: e.target.checked })} />
                {s.state === 'OK' ? 'Collect Oklahoma tax (instead of notice and reporting)' : 'Add sales tax at checkout'}
              </label>
              {s.collecting && !data.sales_tax_enabled ? <span style={{ fontSize: 12, color: muted }}>Saved, but nothing is collected until payments and sales tax are switched on.</span> : null}
            </div>
          ) : <div style={{ fontSize: 12, color: muted, marginTop: 8 }}>{s.note}</div>}
        </div>
      ))}
      <button type="button" onClick={() => setAll(v => !v)} style={{ minHeight: 40, padding: '6px 12px', borderRadius: 8, border: '1px solid ' + line, background: '#fff', color: ink, fontSize: 13, cursor: 'pointer', marginBottom: 14 }}>{all ? 'Show only states with sales' : 'Show all states'}</button>

      {okRow ? (
        <div style={card}>
          <div style={{ fontSize: 15, fontWeight: 700, color: ink, marginBottom: 4 }}>Oklahoma notice and reporting</div>
          <p style={{ fontSize: 13, color: muted, margin: '0 0 8px', lineHeight: 1.5 }}>
            Now: {okRow.collecting && data.sales_tax_enabled ? 'collecting Oklahoma tax.' : 'notice and reporting.'} {data.ok_notice_active ? 'Oklahoma buyers see the "not collected" note at checkout and on receipts.' : 'The note only appears once Oklahoma sales reach $10,000 in 12 months.'} Oklahoma needs a yearly report to each buyer and to the Tax Commission by January 31.
          </p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ fontSize: 13, color: ink }}>Year <input value={year} onChange={e => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" style={{ width: 70, fontSize: 16, padding: '6px 8px', border: '1px solid ' + line, borderRadius: 8, marginLeft: 4 }} /></label>
            <button type="button" onClick={() => download('buyers')} style={{ minHeight: 40, padding: '6px 12px', borderRadius: 8, border: '1px solid ' + line, background: '#fff', color: ink, fontSize: 13, cursor: 'pointer' }}>State report (CSV)</button>
            <button type="button" onClick={() => download('lines')} style={{ minHeight: 40, padding: '6px 12px', borderRadius: 8, border: '1px solid ' + line, background: '#fff', color: ink, fontSize: 13, cursor: 'pointer' }}>Buyer letters (CSV)</button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
