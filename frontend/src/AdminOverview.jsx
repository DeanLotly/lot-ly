import { useEffect, useMemo, useState } from 'react'
import { apiFetch, authHeaders, money } from './lib.jsx'

const ink = '#3F2A1D'
const muted = '#8A7460'
const line = '#E6D4BE'
const paper = '#fff'
const cream = '#F6EFE3'
const pine = '#3F6B4A'
const rust = '#A33B24'

const kpiMeta = [
  { key: 'gmv_confirmed', label: 'GMV confirmed', money: true, hint: 'Item price on confirmed orders' },
  { key: 'fee_revenue', label: 'Lot-ly fee revenue', money: true, hint: '5% + $0.70 on confirmed orders' },
  { key: 'orders', label: 'Orders', hint: 'Placed orders, not awaiting checkout or payment' },
  { key: 'aov', label: 'Average order value', money: true, hint: 'Booked GMV ÷ orders' },
  { key: 'new_users', label: 'New members' },
  { key: 'active_listings', label: 'Active listings', hint: 'Live right now' },
  { key: 'new_listings', label: 'New listings' },
  { key: 'offers_made', label: 'Offers made', hint: 'First offers from buyers' },
  { key: 'offers_accepted_pct', label: 'Offers accepted', rate: true },
  { key: 'auction_sell_through', label: 'Auction sell-through', rate: true, hint: 'Sold ÷ auctions that ended' },
  { key: 'bundle_share', label: 'Bundle share of GMV', rate: true },
  { key: 'claim_rate', label: 'Claim rate', rate: true, hint: 'Claims opened ÷ orders' },
  { key: 'return_rate', label: 'Return rate', rate: true, hint: 'Returns requested ÷ orders' },
  { key: 'open_tickets', label: 'Open support tickets', hint: 'Open right now' },
  { key: 'moderation_queue', label: 'Moderation queue', hint: 'Open flags right now' },
]

const fmtPct = (n) => (n * 100).toLocaleString(undefined, { maximumFractionDigits: 1 }) + '%'
const fmtInt = (n) => (n || 0).toLocaleString()
const fmtDelta = (kpi, isRate, isMoney) => {
  if (!kpi) return ''
  const d = isRate ? kpi.delta_pp : kpi.delta
  if (d == null || (d === 0 && !isRate && kpi.delta_pct === 0)) return 'No change vs previous period'
  const sign = d > 0 ? '↑' : '↓'
  const abs = Math.abs(d)
  const body = isRate ? fmtPct(abs) : isMoney ? money(abs) : fmtInt(abs)
  const pct = !isRate && kpi.delta_pct != null ? ` (${fmtPct(Math.abs(kpi.delta_pct))})` : ''
  return `${sign} ${body}${pct} vs previous period`
}

function KpiCard({ meta, kpi }) {
  if (!kpi) return null
  const value = meta.rate ? fmtPct(kpi.value) : meta.money ? money(kpi.value) : fmtInt(kpi.value)
  const d = meta.rate ? kpi.delta_pp : kpi.delta
  const color = d > 0 ? pine : d < 0 ? rust : muted
  return (
    <div style={{ background: paper, border: `1px solid ${line}`, borderRadius: 14, padding: '12px 14px', minHeight: 92 }}>
      <div style={{ fontSize: 11, color: muted, fontWeight: 600, letterSpacing: 0.2 }}>{meta.label}</div>
      <div style={{ fontSize: 22, fontWeight: 750, color: ink, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      <div style={{ fontSize: 11, color, marginTop: 4 }}>{fmtDelta(kpi, meta.rate, meta.money)}</div>
    </div>
  )
}

function Bars({ series, valueKey, color, empty }) {
  const values = series.map((d) => Number(d[valueKey]) || 0)
  const max = Math.max(1, ...values)
  const W = 320, H = 88, bw = series.length ? W / series.length : W
  return (
    <svg viewBox={`0 0 ${W} ${H + 16}`} style={{ width: '100%', height: 'auto', display: 'block' }} aria-hidden="true">
      <line x1="0" y1={H} x2={W} y2={H} stroke={line} />
      {series.map((d, i) => {
        const v = values[i]
        const h = v ? Math.max(3, (v / max) * (H - 6)) : 0
        return (
          <g key={d.day}>
            <rect x={i * bw + 1} y={H - h} width={Math.max(1, bw - 2)} height={h} rx="1.5" fill={v ? color : '#ddd'}>
              <title>{`${d.day}: ${v.toLocaleString()}`}</title>
            </rect>
          </g>
        )
      })}
      {series[0] && <text x="0" y={H + 12} fontSize="8" fill={muted}>{series[0].day.slice(5)}</text>}
      {series[series.length - 1] && <text x={W} y={H + 12} fontSize="8" fill={muted} textAnchor="end">{series[series.length - 1].day.slice(5)} (UTC)</text>}
    </svg>
  )
}

function ChartCard({ title, sub, series, valueKey, color, empty }) {
  return (
    <div style={{ background: paper, border: `1px solid ${line}`, borderRadius: 14, padding: 14, minHeight: 160 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 8, gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: ink }}>{title}</div>
        <div style={{ fontSize: 12, color: muted }}>{sub}</div>
      </div>
      {series && series.length ? <Bars series={series} valueKey={valueKey} color={color} /> : <div style={{ color: muted, fontSize: 13 }}>{empty}</div>}
    </div>
  )
}

function Funnel({ steps }) {
  const max = Math.max(1, ...((steps || []).map((s) => s.value)))
  return (
    <div style={{ background: paper, border: `1px solid ${line}`, borderRadius: 14, padding: 14 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: ink, marginBottom: 10 }}>Funnel</div>
      {(steps || []).map((s) => (
        <div key={s.key} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <div style={{ width: 130, flexShrink: 0, fontSize: 12, color: muted }}>{s.label}</div>
          <div style={{ flex: 1, height: 14, background: cream, borderRadius: 8, overflow: 'hidden' }}>
            <div style={{ width: `${Math.max(s.value ? 4 : 0, (s.value / max) * 100)}%`, height: '100%', background: '#C4A574', borderRadius: 8 }} />
          </div>
          <div style={{ width: 64, textAlign: 'right', fontSize: 13, fontWeight: 650, color: ink, fontVariantNumeric: 'tabular-nums' }}>{fmtInt(s.value)}</div>
        </div>
      ))}
    </div>
  )
}

function DataTable({ title, columns, rows, onExport, empty }) {
  return (
    <div style={{ background: paper, border: `1px solid ${line}`, borderRadius: 14, padding: 14, minHeight: 180 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, gap: 8 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: ink }}>{title}</div>
        <button type="button" onClick={onExport} disabled={!rows || !rows.length} style={{ padding: '6px 10px', borderRadius: 8, border: `1px solid ${line}`, background: cream, color: ink, fontSize: 12, fontWeight: 650, cursor: rows && rows.length ? 'pointer' : 'default' }}>Export CSV</button>
      </div>
      {(!rows || !rows.length) ? <div style={{ fontSize: 13, color: muted }}>{empty}</div> : (
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr>{columns.map((c) => <th key={c.key} style={{ textAlign: c.align || 'left', color: muted, fontWeight: 650, padding: '6px 4px', borderBottom: `1px solid ${line}` }}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.id || r.query || r.seller_id || r.category || i}>
                  {columns.map((c) => <td key={c.key} style={{ padding: '7px 4px', borderBottom: `1px solid ${cream}`, textAlign: c.align || 'left', color: ink }}>{c.render ? c.render(r) : r[c.key]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

const chip = (active) => ({
  padding: '7px 12px', borderRadius: 999, fontSize: 13, fontWeight: 650, cursor: 'pointer',
  background: active ? ink : paper, color: active ? '#fff' : ink, border: `1px solid ${active ? ink : line}`,
})

// Feature 46: the Overview opens on what needs an admin, then four headline numbers; everything else sits behind "More stats".
const ATTENTION = [
  { key: 'claims', label: 'Escalated claims', view: 'claims', one: 'claim' },
  { key: 'returns', label: 'Escalated returns', view: 'claims', one: 'return' },
  { key: 'reports', label: 'Open reports', view: 'reports', one: 'report' },
  { key: 'reply_reports', label: 'Reported seller replies', view: 'replies', one: 'reply' },
  { key: 'moderation', label: 'Moderation queue', view: 'reports', one: 'flag' },
  { key: 'tickets', label: 'Open support tickets', view: 'tickets', one: 'ticket' },
  { key: 'flagged_users', label: 'Flagged users', view: 'users', one: 'user' },
  { key: 'stuck_orders', label: 'Stuck orders', view: 'stuck', one: 'order' },
  { key: 'payments_flagged', label: 'Payment flags', view: 'payments', one: 'order' },
]

export function NeedsAttention({ attention, onGo }) {
  const items = attention ? ATTENTION.filter((a) => (attention[a.key] || 0) > 0) : []
  return (
    <section className="admin-attention" aria-labelledby="admin-attention-h" style={{ background: paper, border: `1px solid ${line}`, borderRadius: 14, padding: 14, marginBottom: 14, minHeight: 92 }}>
      <h3 id="admin-attention-h" style={{ margin: '0 0 8px', fontSize: 15, fontWeight: 700, color: ink }}>Needs attention</h3>
      {!attention ? <div style={{ fontSize: 13, color: muted }}>Checking the queues…</div>
        : items.length === 0 ? (
          <div className="admin-all-clear" role="status" style={{ display: 'flex', alignItems: 'center', gap: 10, background: cream, borderRadius: 10, padding: '12px 14px' }}>
            <span aria-hidden="true" style={{ width: 26, height: 26, borderRadius: 13, background: pine, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700 }}>✓</span>
            <div><div style={{ fontSize: 14, fontWeight: 700, color: ink }}>All clear</div><div style={{ fontSize: 12, color: muted }}>No claims, reports, flags, tickets or stuck orders are waiting on you.</div></div>
          </div>
        ) : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
            {items.map((a) => (
              <li key={a.key}>
                <button type="button" className="admin-attention-item" data-queue={a.key} onClick={() => onGo && onGo(a.view)} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left', cursor: 'pointer', background: cream, border: `1px solid ${line}`, borderRadius: 10, padding: '10px 12px', color: ink, minHeight: 44 }}>
                  <span style={{ minWidth: 30, textAlign: 'center', background: rust, color: '#fff', borderRadius: 999, padding: '2px 8px', fontSize: 13, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmtInt(attention[a.key])}</span>
                  <span style={{ flex: 1, fontSize: 14, fontWeight: 650 }}>{a.label}</span>
                  <span aria-hidden="true" style={{ color: muted, fontSize: 16 }}>›</span>
                </button>
              </li>
            ))}
          </ul>
        )}
    </section>
  )
}

const HEADLINE = [
  { key: 'gmv_confirmed', label: 'GMV', money: true },
  { key: 'orders', label: 'Orders' },
  { key: 'new_users', label: 'New members' },
  { key: 'active_listings', label: 'Active listings', hint: 'Live right now' },
]

export default function AdminOverview({ attention, onGo, extra }) {
  const [more, setMore] = useState(false)
  const [range, setRange] = useState('30')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [includeDemo, setIncludeDemo] = useState(false)
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [loading, setLoading] = useState(true)

  const qs = useMemo(() => {
    const p = new URLSearchParams()
    p.set('range', range)
    if (range === 'custom') {
      if (from) p.set('from', from)
      if (to) p.set('to', to)
    }
    if (includeDemo) p.set('include_demo', '1')
    return p.toString()
  }, [range, from, to, includeDemo])

  useEffect(() => {
    if (range === 'custom' && (!from || !to)) return
    let cancelled = false
    setLoading(true)
    setErr('')
    apiFetch('/api/admin/analytics?' + qs, { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return
        if (d.error) { setErr(d.error); setData(null) }
        else setData(d)
      })
      .catch(() => { if (!cancelled) { setErr('Could not load overview'); setData(null) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [qs, range, from, to])

  const exportTable = async (table) => {
    try {
      const res = await apiFetch('/api/admin/analytics/export?' + qs + '&table=' + encodeURIComponent(table), { headers: authHeaders() })
      if (!res.ok) return
      const blob = await res.blob()
      const disp = res.headers.get('Content-Disposition') || ''
      const match = disp.match(/filename="([^"]+)"/)
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = (match && match[1]) || `lot-ly-${table}.csv`
      a.click()
      URL.revokeObjectURL(a.href)
    } catch { /* ignore */ }
  }

  const days = (data && data.range && data.range.days) || (range === 'custom' ? '' : range)
  const daily = (data && data.daily) || []
  const gmvTotal = daily.reduce((n, d) => n + (d.gmv || 0), 0)
  const orderTotal = daily.reduce((n, d) => n + (d.orders || 0), 0)
  const signupTotal = daily.reduce((n, d) => n + (d.signups || 0), 0)
  const listingTotal = daily.reduce((n, d) => n + (d.listings || 0), 0)
  const tables = (data && data.tables) || {}

  const headDays = days ? `Last ${days} days` : 'Custom range'
  return (
    <div>
      <NeedsAttention attention={attention} onGo={onGo} />
      {err && <div style={{ color: rust, fontSize: 14, marginBottom: 12 }}>{err}</div>}
      <div className="admin-headline" role="group" aria-label="Headline numbers" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10, marginBottom: 6, minHeight: 92 }}>
        {HEADLINE.map((h) => {
          const meta = kpiMeta.find((m) => m.key === h.key)
          const kpi = data && data.kpis && data.kpis[h.key]
          if (!kpi) return <div key={h.key} style={{ background: cream, borderRadius: 14, minHeight: 92, border: `1px solid ${line}` }} aria-hidden="true" />
          return <KpiCard key={h.key} meta={{ ...meta, label: h.label }} kpi={kpi} />
        })}
      </div>
      <div style={{ fontSize: 12, color: muted, margin: '0 0 14px' }}>{headDays}, compared with the period before. Demo sellers, seed listings and qa-* accounts are left out.</div>
      <button type="button" className="admin-more-toggle" aria-expanded={more} aria-controls="admin-more-stats" onClick={() => setMore((v) => !v)} style={{ ...chip(false), display: 'inline-flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
        <span aria-hidden="true" style={{ display: 'inline-block', transform: more ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>›</span>{more ? 'Hide more stats' : 'More stats'}
      </button>
      <div id="admin-more-stats" hidden={!more}>
        {more && (
          <div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 14 }}>
            {['7', '30', '90'].map((d) => (
              <button key={d} type="button" onClick={() => setRange(d)} style={chip(range === d)}>{d} days</button>
            ))}
            <button type="button" onClick={() => setRange('custom')} style={chip(range === 'custom')}>Custom</button>
            {range === 'custom' && (
              <>
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} style={{ padding: '6px 8px', borderRadius: 8, border: `1px solid ${line}`, fontSize: 13 }} />
                <span style={{ color: muted, fontSize: 13 }}>to</span>
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} style={{ padding: '6px 8px', borderRadius: 8, border: `1px solid ${line}`, fontSize: 13 }} />
              </>
            )}
            <label style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: ink, cursor: 'pointer' }}>
              <input type="checkbox" checked={includeDemo} onChange={(e) => setIncludeDemo(e.target.checked)} />
              Include demo and seed listings
            </label>
          </div>
          <div style={{ fontSize: 12, color: muted, margin: '-6px 0 14px' }}>
            {days ? `Compared with the previous ${days} days. Days run midnight to midnight UTC. Demo sellers, seed listings and qa-* accounts are excluded unless you turn the toggle on (qa-* stay excluded).` : 'Pick a start and end date.'}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))', gap: 10, marginBottom: 16 }}>
            {loading && !data ? Array.from({ length: 11 }).map((_, i) => (
              <div key={i} style={{ background: cream, borderRadius: 14, minHeight: 92, border: `1px solid ${line}` }} aria-hidden="true" />
            ) ) : kpiMeta.filter((m) => !HEADLINE.some((h) => h.key === m.key)).map((m) => <KpiCard key={m.key} meta={m} kpi={data && data.kpis && data.kpis[m.key]} />)}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 12, marginBottom: 16 }}>
            <ChartCard title="Daily confirmed GMV" sub={money(gmvTotal)} series={daily} valueKey="gmv" color={pine} empty="No confirmed sales in this period" />
            <ChartCard title="Daily orders" sub={fmtInt(orderTotal) + ' placed'} series={daily} valueKey="orders" color="#6B4F2A" empty="No orders in this period" />
            <ChartCard title="New members" sub={fmtInt(signupTotal)} series={daily} valueKey="signups" color="#C4A574" empty="No new members in this period" />
            <ChartCard title="New listings" sub={fmtInt(listingTotal)} series={daily} valueKey="listings" color="#8A7460" empty="No new listings in this period" />
          </div>
          <div style={{ marginBottom: 16 }}><Funnel steps={data && data.funnel} /></div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12 }}>
            <DataTable title="Categories by GMV" empty="No confirmed sales in this period" onExport={() => exportTable('categories')} rows={tables.categories} columns={[
              { key: 'category', label: 'Category' },
              { key: 'gmv', label: 'GMV', align: 'right', render: (r) => money(r.gmv) },
              { key: 'orders', label: 'Orders', align: 'right' },
            ]} />
            <DataTable title="Sellers by GMV" empty="No confirmed sales in this period" onExport={() => exportTable('sellers')} rows={tables.sellers} columns={[
              { key: 'name', label: 'Seller', render: (r) => r.username ? `${r.name} (@${r.username})` : r.name },
              { key: 'gmv', label: 'GMV', align: 'right', render: (r) => money(r.gmv) },
              { key: 'orders', label: 'Orders', align: 'right' },
            ]} />
            <DataTable title="Most viewed listings" empty="No listing views recorded in this period yet" onExport={() => exportTable('listings')} rows={tables.listings} columns={[
              { key: 'title', label: 'Listing' },
              { key: 'views', label: 'Views', align: 'right', render: (r) => fmtInt(r.views) },
            ]} />
            <DataTable title="Searches with no results" empty="No zero-result searches in this period" onExport={() => exportTable('zero_searches')} rows={tables.zero_searches} columns={[
              { key: 'query', label: 'Query' },
              { key: 'count', label: 'Times', align: 'right' },
            ]} />
          </div>
            {extra}
          </div>
        )}
      </div>
    </div>
  )
}
