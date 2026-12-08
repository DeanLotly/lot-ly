import { useEffect, useMemo, useState } from 'react'
import { apiFetch, authHeaders, money } from './lib.jsx'

// Admin "Analytics" tab: visitors and page views (first-party, no cookies) next to sign-ups, listings, orders and revenue.

const ink = '#3F2A1D'
const muted = '#8A7460'
const line = '#E6D4BE'
const cream = '#F6EFE3'
const pine = '#3F6B4A'
const rust = '#A33B24'
const bar = '#C4A574'

const METRICS = [
  { key: 'visitors', label: 'Visitors' },
  { key: 'views', label: 'Page views' },
  { key: 'signups', label: 'Sign-ups' },
  { key: 'listings', label: 'New listings' },
  { key: 'orders', label: 'Orders' },
  { key: 'gmv', label: 'Sales', money: true, hint: 'Item prices on orders placed' },
  { key: 'fees', label: 'Buyer-fee revenue', money: true, hint: 'The 5% + $0.70 buyer fee on orders placed' },
]
const fmt = (n, m) => (m.money ? money(n, 0) : (n || 0).toLocaleString())
const card = { background: '#fff', border: '1px solid ' + line, borderRadius: 14, padding: 14 }
const chipStyle = (on) => ({ minHeight: 40, padding: '6px 14px', borderRadius: 999, fontSize: 13, fontWeight: 650, cursor: 'pointer', background: on ? ink : '#fff', color: on ? '#fff' : ink, border: '1px solid ' + (on ? ink : line) })
const h3 = { fontSize: 14, fontWeight: 700, color: ink, margin: '0 0 8px' }
const small = { fontSize: 12, color: muted, lineHeight: 1.5 }

const shortDay = (d) => { const [, m, day] = d.split('-'); return `${Number(m)}/${Number(day)}` }
const delta = (cur, prev) => {
  if (!prev && !cur) return { text: 'No change', color: muted }
  if (!prev) return { text: 'New', color: pine }
  const p = Math.round(((cur - prev) / prev) * 100)
  if (p === 0) return { text: 'No change', color: muted }
  return { text: (p > 0 ? '↑ ' : '↓ ') + Math.abs(p) + '%', color: p > 0 ? pine : rust }
}

function Tile({ m, value, prev }) {
  const d = delta(value, prev)
  return (
    <div style={{ ...card, padding: '12px 14px' }} title={m.hint || ''}>
      <div style={{ fontSize: 12, color: muted, fontWeight: 600 }}>{m.label}</div>
      <div style={{ fontSize: 22, fontWeight: 750, color: ink, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{fmt(value, m)}</div>
      <div style={{ fontSize: 12, color: d.color, marginTop: 2 }}>{d.text} <span style={{ color: muted }}>vs before</span></div>
    </div>
  )
}

function BarChart({ rows, labelKey, metric }) {
  const W = 640, H = 150, pad = 4
  const vals = rows.map(r => Number(r[metric.key]) || 0)
  const max = Math.max(1, ...vals)
  const bw = rows.length ? (W - pad * 2) / rows.length : W
  const total = vals.reduce((a, b) => a + b, 0)
  const step = rows.length > 16 ? 7 : 1
  return (
    <svg viewBox={`0 0 ${W} ${H + 22}`} style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label={`${metric.label}, ${rows.length} ${labelKey === 'week' ? 'weeks' : 'days'}, total ${fmt(total, metric)}`}>
      <line x1="0" y1={H} x2={W} y2={H} stroke={line} />
      {rows.map((r, i) => {
        const v = vals[i]
        const h = v ? Math.max(3, (v / max) * (H - 8)) : 0
        return (
          <g key={r[labelKey]}>
            {v ? <rect x={pad + i * bw + 1} y={H - h} width={Math.max(1, bw - 3)} height={h} rx="2" fill={bar}><title>{`${r[labelKey]}: ${fmt(v, metric)}`}</title></rect> : <rect x={pad + i * bw + 1} y={H - 1} width={Math.max(1, bw - 3)} height="1" fill={line} />}
            {i % step === 0 || i === rows.length - 1 ? <text x={pad + i * bw + bw / 2} y={H + 15} fontSize="10" fill={muted} textAnchor="middle">{shortDay(r[labelKey])}</text> : null}
          </g>
        )
      })}
    </svg>
  )
}

function Funnel({ steps }) {
  const max = Math.max(1, ...steps.map(s => s.value))
  return (
    <div style={card}>
      <h3 style={h3}>From visit to first sale</h3>
      {steps.map((s, i) => (
        <div key={s.key} style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, color: ink, marginBottom: 3 }}>
            <span>{s.label}</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}><b>{s.value.toLocaleString()}</b>{i > 0 ? <span style={{ color: muted }}> · {s.of_previous}% of the step before</span> : null}</span>
          </div>
          <div style={{ height: 10, background: cream, borderRadius: 999, overflow: 'hidden' }}><div style={{ width: Math.max(s.value ? 3 : 0, (s.value / max) * 100) + '%', height: '100%', background: bar }} /></div>
        </div>
      ))}
      <div style={small}>Sign-up, listing and sale steps count people who joined in this period and what they have done since.</div>
    </div>
  )
}

function TopList({ title, rows, empty, label }) {
  return (
    <div style={card}>
      <h3 style={h3}>{title}</h3>
      {!rows.length ? <div style={{ fontSize: 13, color: muted }}>{empty}</div> : (
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <tbody>
            {rows.map(r => (
              <tr key={r.key}>
                <td style={{ padding: '6px 0', borderBottom: '1px solid ' + cream, color: ink, wordBreak: 'break-word' }}>{label ? label(r.key) : r.key}</td>
                <td style={{ padding: '6px 0 6px 8px', borderBottom: '1px solid ' + cream, color: ink, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{r.views.toLocaleString()} <span style={{ color: muted }}>views</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}

export function AnalyticsAdmin() {
  const [range, setRange] = useState(30)
  const [grain, setGrain] = useState('daily')
  const [metric, setMetric] = useState('visitors')
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let live = true
    apiFetch('/api/admin/traffic?range=' + range, { headers: authHeaders() }).then(r => r.json()).then(d => {
      if (!live) return
      if (d.error) setErr(d.error); else { setData(d); setErr('') }
    }).catch(() => live && setErr('Could not load analytics.'))
    return () => { live = false }
  }, [range])
  const m = METRICS.find(x => x.key === metric) || METRICS[0]
  const rows = useMemo(() => (data ? (grain === 'daily' ? data.daily : data.weekly) : []), [data, grain])
  const labelKey = grain === 'daily' ? 'day' : 'week'
  if (err) return <div style={{ color: rust, fontSize: 14 }}>{err}</div>
  if (!data) return <div style={{ color: muted, fontSize: 14, minHeight: 400 }}>Loading…</div>
  const sp = data.spotlight
  const tableRows = [...rows].reverse().slice(0, grain === 'daily' ? 14 : 12)
  const cols = [METRICS[0], METRICS[1], METRICS[2], METRICS[3], METRICS[4], METRICS[5], METRICS[6]]
  return (
    <div className="analytics-admin" style={{ maxWidth: 760, margin: '0 auto' }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
        {[7, 30, 90].map(n => <button key={n} type="button" aria-pressed={range === n} onClick={() => setRange(n)} style={chipStyle(range === n)}>Last {n} days</button>)}
      </div>
      {!data.tracking_started ? <div style={{ ...card, background: cream, marginBottom: 12, fontSize: 13, color: ink, lineHeight: 1.5 }}>No visits recorded yet. Counting started with this update, so visitor numbers fill in from today. Sign-ups, listings and orders below are complete.</div> : null}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10, marginBottom: 14 }}>
        {METRICS.map(x => <Tile key={x.key} m={x} value={data.totals[x.key]} prev={data.prev_totals[x.key]} />)}
      </div>

      <div style={{ ...card, marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          {['daily', 'weekly'].map(g => <button key={g} type="button" aria-pressed={grain === g} onClick={() => setGrain(g)} style={chipStyle(grain === g)}>{g === 'daily' ? 'Daily' : 'Weekly'}</button>)}
        </div>
        <label style={{ display: 'block', fontSize: 13, color: muted, marginBottom: 10 }}>Show{' '}
          <select value={metric} onChange={e => setMetric(e.target.value)} style={{ fontSize: 16, padding: '6px 8px', border: '1px solid ' + line, borderRadius: 8, background: '#fff', color: ink }}>
            {METRICS.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}
          </select>
        </label>
        <div style={{ minHeight: 172 }}><BarChart rows={rows} labelKey={labelKey} metric={m} /></div>
        <div style={{ ...small, margin: '6px 0 10px' }}>{grain === 'daily' ? 'Last 30 days' : 'Last 12 weeks, weeks start on Monday'} (UTC). {grain === 'weekly' && metric === 'visitors' ? 'Visitors are counted per day and added up, because people can’t be matched across days.' : ''}</div>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, minWidth: 560 }}>
            <thead>
              <tr>
                <th style={{ textAlign: 'left', color: muted, fontWeight: 650, padding: '6px 4px', borderBottom: '1px solid ' + line }}>{grain === 'daily' ? 'Day' : 'Week of'}</th>
                {cols.map(c => <th key={c.key} style={{ textAlign: 'right', color: muted, fontWeight: 650, padding: '6px 4px', borderBottom: '1px solid ' + line }}>{c.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {tableRows.map(r => (
                <tr key={r[labelKey]}>
                  <td style={{ padding: '6px 4px', borderBottom: '1px solid ' + cream, color: ink }}>{r[labelKey]}</td>
                  {cols.map(c => <td key={c.key} style={{ padding: '6px 4px', borderBottom: '1px solid ' + cream, color: ink, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmt(r[c.key], c)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ ...small, marginTop: 8 }}>Sales and revenue are counted on the day an order was placed. Refunded and unpaid orders are left out, as are demo and test accounts.</div>
      </div>

      <div style={{ marginBottom: 14 }}><Funnel steps={data.funnel} /></div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12, marginBottom: 14 }}>
        <TopList title="Where visitors come from" rows={data.top.referrers} empty="No outside referrers yet. Most visits are direct." />
        <TopList title="Campaign tags (UTM)" rows={data.top.utm} empty="No tagged links yet. Add ?utm_source=tiktok&utm_medium=video to a link you share." label={k => k.replace(/ \/ \(none\)/g, '')} />
        <TopList title="Top pages" rows={data.top.pages} empty="No page views yet." label={k => (k === '/' ? 'Home' : k)} />
        <div style={card}>
          <h3 style={h3}>Devices and countries</h3>
          <div style={{ fontSize: 13, color: ink, marginBottom: 6 }}>{data.top.devices.length ? data.top.devices.map(d => `${d.key} ${d.views.toLocaleString()}`).join(' · ') : 'No data yet.'}</div>
          <div style={{ fontSize: 13, color: muted }}>{data.top.countries.length ? data.top.countries.map(c => `${c.key} ${c.views.toLocaleString()}`).join(' · ') : ''}</div>
        </div>
      </div>

      <div style={card}>
        <h3 style={h3}>Spotlight credits and invites</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 10, marginBottom: 8 }}>
          {[['Credits earned', sp.earned], ['Credits used', sp.used], ['Credits unspent', sp.balance], ['Members who earned', sp.milestones_all], ['Invited sign-ups', sp.invite_signups], ['Invites that converted', sp.invites_converted]].map(([label, v]) => (
            <div key={label}><div style={{ fontSize: 12, color: muted }}>{label}</div><div style={{ fontSize: 20, fontWeight: 750, color: ink, fontVariantNumeric: 'tabular-nums' }}>{(v || 0).toLocaleString()}</div></div>
          ))}
        </div>
        <div style={small}>Earned, used, sign-ups and conversions are for the last {data.range} days. Unspent credits and members who earned are all-time. An invite converts when the friend lists 5 and makes a sale.</div>
      </div>
    </div>
  )
}
