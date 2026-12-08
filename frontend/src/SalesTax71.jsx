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

/**
 * The "Sales tax" line inside the price summary at checkout. Shows nothing while sales tax isn't live (no Stripe keys / card payments off),
 * so today's checkout is unchanged. Once live: "Calculated at checkout" until the address is known, then the Stripe Tax amount.
 */
export function SalesTaxLine({ addr, amount, fee, shipping, pickup, sellerId, onTax }) {
  const info = useSalesTaxPublic()
  const active = !!info.active
  const [q, setQ] = useState(null)
  const key = JSON.stringify([addr && addr.line1, addr && addr.city, addr && addr.state, addr && addr.zip, amount, fee, shipping, !!pickup, sellerId || ''])
  useEffect(() => {
    if (!active) return
    let stop = false
    const t = setTimeout(() => {
      apiFetch('/api/sales-tax/quote', { method: 'POST', json: true, headers: authHeaders(true), body: JSON.stringify({ amount, fee, shipping, pickup: !!pickup, seller_id: sellerId || undefined, line1: addr && addr.line1, line2: addr && addr.line2, city: addr && addr.city, state: addr && addr.state, zip: addr && addr.zip }) })
        .then(r => r.json()).then(d => { if (stop) return; setQ(d); if (onTax) onTax(d && d.status === 'calculated' ? Number(d.tax) || 0 : null) }).catch(() => { if (!stop) setQ({ status: 'unavailable' }) })
    }, 350)
    return () => { stop = true; clearTimeout(t) }
  }, [active, key]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!active) return null
  const st = q && q.status
  let value = 'Calculated at checkout'
  if (st === 'calculated') value = money(q.tax)
  else if (st === 'none') value = money(0)
  else if (st === 'unavailable') value = "We'll show it on the payment page"
  return (
    <div className="sales-tax-line" style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
      <span>Sales tax</span><span style={st === 'calculated' || st === 'none' ? undefined : { color: '#5C4A3A' }}>{value}</span>
    </div>
  )
}

/** At checkout, under the price summary. The Oklahoma "not collected" note (only if an admin switched Oklahoma to notice and reporting and it crossed its limit). */
export function SalesTaxCheckoutNote({ state }) {
  const info = useSalesTaxPublic()
  const code = stateCodeOf(state)
  if (!info.active || !code) return null
  const box = { marginTop: -6, marginBottom: 14, padding: '10px 12px', background: cream, border: '1px solid ' + line, borderRadius: 10, fontSize: 13, color: ink, lineHeight: 1.5 }
  if ((info.notice_states || []).includes(code)) {
    return (
      <div className="sales-tax-note" role="note" style={box}>
        <div>{info.notice_text || OK_NOTICE_TEXT}</div>
        <div style={{ fontSize: 12, color: muted, marginTop: 4 }}>Ask the Oklahoma Tax Commission whether and how to pay use tax: <a href={OK_NOTICE_MORE_URL} target="_blank" rel="noopener noreferrer" style={{ color: pine }}>oklahoma.gov/tax</a></div>
      </div>
    )
  }
  return null
}

/** Rows for the receipt card (Order details). A collected $0 (for example Alaska with no local tax) still shows the line. */
export function SalesTaxReceiptRows({ order }) {
  const tax = Number(order && order.tax) || 0
  const collected = !!order && (tax > 0 || order.tax_mode === 'collected')
  return <>{collected ? <div className="od-line"><span>Sales tax</span><span>{money(tax)}</span></div> : null}</>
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
const pill = (text, color, bg) => <span style={{ fontSize: 11, fontWeight: 700, color, background: bg, borderRadius: 999, padding: '2px 8px', whiteSpace: 'nowrap' }}>{text}</span>
const chip = (status) => {
  const m = { crossed: ['Limit crossed', rust, '#FBE9E4'], approaching: ['Close to limit', '#8A5A00', '#FFF3D6'], ok: ['Under limit', pine, '#E6F0E8'] }[status] || ['Under limit', pine, '#E6F0E8']
  return pill(m[0], m[1], m[2])
}
const collectChip = (s) => {
  if (s.kind === 'no_tax') return pill('No sales tax', muted, cream)
  if (s.state === 'OK' && !s.collects) return pill('Notice and reporting', '#8A5A00', '#FFF3D6')
  if (!s.collects) return pill('Not collecting', muted, cream)
  if (s.kind === 'local_only') return pill('Collects local tax only', pine, '#E6F0E8')
  return pill('Collecting', pine, '#E6F0E8')
}

export function SalesTaxAdmin() {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [showAll, setShowAll] = useState(false)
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
  const btn = { minHeight: 36, padding: '4px 12px', borderRadius: 8, border: '1px solid ' + line, background: '#fff', color: ink, fontSize: 13, cursor: 'pointer' }
  const taxable = data.states.filter(s => s.kind !== 'no_tax')
  const noTax = data.states.filter(s => s.kind === 'no_tax')
  const collecting = taxable.filter(s => s.collects)
  const collectOff = taxable.filter(s => !s.collects)
  const warnNames = (data.unregistered_states || []).map(c => (data.states.find(s => s.state === c) || {}).name || c)
  const okRow = data.states.find(s => s.state === 'OK')
  const openAlerts = data.alerts.filter(a => !a.acked_at)
  const nm = (code) => (data.states.find(s => s.state === code) || {}).name || code
  const list = showAll ? data.states : taxable
  return (
    <div className="sales-tax-admin">
      <div style={{ fontSize: 13, fontWeight: 700, margin: '0 0 8px' }}>Sales tax</div>
      <p style={{ fontSize: 13, color: muted, margin: '0 0 12px', lineHeight: 1.5 }}>
        Sales tax is added at checkout on every order shipped to a state that has sales tax, whatever the state's limit. Alaska's is local only, so it is added only where a local tax applies. {data.note || ''}
      </p>
      {msg ? <div style={{ fontSize: 13, color: pine, marginBottom: 8 }}>{msg}</div> : null}

      <div style={card}>
        <div style={{ fontSize: 14, fontWeight: 700, color: ink, marginBottom: 6 }}>Status</div>
        <div style={{ fontSize: 13, color: ink, lineHeight: 1.6 }}>
          Collecting in <b>{collecting.length}</b> of {taxable.length} states with sales tax{collectOff.length ? <> · switched off: {collectOff.map(s => s.name).join(', ')}</> : null}.<br />
          {data.sales_tax_enabled ? 'Sales tax is live: it is added to card payments.' : 'Not live yet: it starts when Stripe keys are set and card payments are on. Checkout works as it does today.'}
          {noTax.length ? <><br />No sales tax: {noTax.map(s => s.name).join(', ')}.</> : null}
        </div>
      </div>

      {warnNames.length > 0 && (
        <div role="alert" style={{ ...card, borderColor: '#E7B8AB', background: '#FFF8F5' }}>
          <div style={{ fontSize: 14, fontWeight: 700, color: rust, marginBottom: 4 }}>Not registered in Stripe yet</div>
          <div style={{ fontSize: 13, color: ink, lineHeight: 1.5 }}>{warnNames.join(', ')} {warnNames.length === 1 ? 'is' : 'are'} set to collect, but Stripe has no active sales tax registration for {warnNames.length === 1 ? 'it' : 'them'}. Stripe Tax returns $0 there until the registration is added.</div>
        </div>
      )}

      <div style={card}>
        <div style={{ fontSize: 14, fontWeight: 700, color: ink, marginBottom: 6 }}>Before real orders: register in each state</div>
        <ol style={{ margin: 0, paddingLeft: 20, fontSize: 13, color: ink, lineHeight: 1.6 }}>
          {(data.registration_steps || []).map((t, i) => <li key={i}>{t}</li>)}
        </ol>
        {!data.registrations_checked ? <div style={{ fontSize: 12, color: muted, marginTop: 6 }}>The Stripe registration check runs once Stripe keys are set.</div> : null}
      </div>

      {openAlerts.length > 0 && (
        <div style={{ ...card, borderColor: '#E7B8AB', background: '#FFF8F5' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: ink }}>Limit alerts (for information)</div>
            <button type="button" onClick={() => post('/api/admin/sales-tax/alerts/ack')} style={btn}>Mark all seen</button>
          </div>
          {openAlerts.map(a => (
            <div key={a.id} style={{ fontSize: 13, color: ink, padding: '3px 0' }}>
              {a.kind === 'crossed' ? <b>{nm(a.state)} passed its limit</b> : <b>{nm(a.state)} is close to its limit</b>} · {dollars(Math.round(a.gross_cents / 100))}, {a.orders} order{a.orders === 1 ? '' : 's'} · {when(a.created_at)}
            </div>
          ))}
        </div>
      )}

      <div style={{ fontSize: 13, fontWeight: 700, margin: '4px 0 8px' }}>By state</div>
      {list.map(s => (
        <div key={s.state} style={card}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: ink, display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>{s.name} {collectChip(s)}</div>
            {s.kind !== 'no_tax' ? <div style={{ fontSize: 12, color: muted }}>Limit {thresholdText(s.threshold)}{s.kind === 'local_only' ? ' (cities only)' : ''} · {chip(s.status)}</div> : null}
          </div>
          {s.kind !== 'no_tax' ? (
            <>
              <div role="progressbar" aria-label={s.name + ' progress toward limit'} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(s.pct))} style={{ height: 6, background: cream, borderRadius: 999, margin: '8px 0', overflow: 'hidden' }}>
                <div style={{ width: Math.min(100, s.pct) + '%', height: '100%', background: s.status === 'crossed' ? rust : s.status === 'approaching' ? '#C58B1B' : pine }} />
              </div>
              <div style={{ fontSize: 12, color: muted }}>
                {dollars(Math.round(s.gross_r12 / 100))} over {s.orders_r12} order{s.orders_r12 === 1 ? '' : 's'} in the last 12 months · {dollars(Math.round(s.gross_cy / 100))} this year · {Math.round(s.pct)}% of the limit ({periodText(s.threshold)}). Informational only.
              </div>
              {s.stripe_registered === false && s.collects ? <div style={{ fontSize: 12, color: rust, marginTop: 4 }}>Not registered in Stripe Tax yet.</div> : null}
              {s.stripe_registered === true ? <div style={{ fontSize: 12, color: pine, marginTop: 4 }}>Registered in Stripe Tax.</div> : null}
              {s.confidence !== 'high' ? <div style={{ fontSize: 12, color: '#8A5A00', marginTop: 4 }}>Check this one: {s.note}</div> : null}
              <div style={{ marginTop: 10, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <label style={{ display: 'inline-flex', gap: 8, alignItems: 'center', fontSize: 13, color: ink, minHeight: 36, cursor: 'pointer' }}>
                  <input type="checkbox" checked={!!s.collects} onChange={e => post('/api/admin/sales-tax/state', { state: s.state, collecting: e.target.checked })} />
                  {s.state === 'OK' ? 'Collect Oklahoma tax (off = notice and reporting)' : 'Add sales tax at checkout'}
                </label>
              </div>
            </>
          ) : <div style={{ fontSize: 12, color: muted, marginTop: 6 }}>{s.note}</div>}
        </div>
      ))}
      <button type="button" onClick={() => setShowAll(v => !v)} style={{ ...btn, minHeight: 40, marginBottom: 14 }}>{showAll ? 'Hide states with no sales tax' : 'Show states with no sales tax'}</button>

      {okRow && !okRow.collects ? (
        <div style={card}>
          <div style={{ fontSize: 15, fontWeight: 700, color: ink, marginBottom: 4 }}>Oklahoma notice and reporting</div>
          <p style={{ fontSize: 13, color: muted, margin: '0 0 8px', lineHeight: 1.5 }}>
            Oklahoma is set to notice and reporting. {data.ok_notice_active ? 'Oklahoma buyers see the "not collected" note at checkout and on receipts.' : 'The note only appears once Oklahoma sales reach $10,000 in 12 months.'} Oklahoma needs a yearly report to each buyer and to the Tax Commission by January 31.
          </p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label style={{ fontSize: 13, color: ink }}>Year <input value={year} onChange={e => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" style={{ width: 70, fontSize: 16, padding: '6px 8px', border: '1px solid ' + line, borderRadius: 8, marginLeft: 4 }} /></label>
            <button type="button" onClick={() => download('buyers')} style={btn}>State report (CSV)</button>
            <button type="button" onClick={() => download('lines')} style={btn}>Buyer letters (CSV)</button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
