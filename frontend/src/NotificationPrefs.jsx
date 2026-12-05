import { useEffect, useState } from 'react'
import { apiJson, getToken } from './lib.jsx'
import { NOTIFY_CATEGORIES, CHANNELS, DEFAULT_TZ, defaultMatrix, DEFAULT_QUIET } from '../../shared/notify-prefs.js'

const ink = '#22180F'
const muted = '#5C4A3A'
const line = '#E0CDB6'
const paper = '#FBF6EE'

export default function NotificationPrefs() {
  const [data, setData] = useState(null)
  const [saved, setSaved] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!getToken()) return
    apiJson('/api/notifications/prefs').then((d) => {
      if (d.error) setErr(d.error)
      else setData({
        matrix: d.matrix || defaultMatrix(),
        quiet_hours: d.quiet_hours || { ...DEFAULT_QUIET },
        categories: (d.categories && d.categories.length) ? d.categories : NOTIFY_CATEGORIES,
        channels: (d.channels && d.channels.length) ? d.channels : CHANNELS,
      })
    }).catch(() => setErr('Could not load notification preferences'))
  }, [])

  const save = async (patch) => {
    const prev = data
    const next = {
      ...data,
      matrix: patch.matrix ? { ...data.matrix, ...patch.matrix } : data.matrix,
      quiet_hours: patch.quiet_hours ? { ...data.quiet_hours, ...patch.quiet_hours } : data.quiet_hours,
    }
    setData(next)
    try {
      const d = await apiJson('/api/notifications/prefs', { method: 'PUT', json: true, body: JSON.stringify(patch) })
      if (d.error) { setData(prev); setErr(d.error); return }
      setData((cur) => ({ ...cur, matrix: d.matrix || cur.matrix, quiet_hours: d.quiet_hours || cur.quiet_hours }))
      setSaved('Saved')
      setTimeout(() => setSaved(''), 1500)
    } catch {
      setData(prev)
      setErr('Network error')
    }
  }

  const toggle = (cat, channel, on, locked) => {
    if (locked) return
    const cell = { ...(data.matrix[cat.id] || {}), [channel]: on }
    save({ matrix: { [cat.id]: cell } })
  }

  if (err && !data) return <div role="alert" style={{ color: '#A33B24', padding: 8 }}>{err}</div>
  if (!data) return <div style={{ color: muted, padding: 8 }}>Loading preferences…</div>

  const q = data.quiet_hours || { ...DEFAULT_QUIET }
  const cats = data.categories || NOTIFY_CATEGORIES
  const chans = data.channels || CHANNELS

  return (
    <div style={{ background: paper, border: `1px solid ${line}`, borderRadius: 14, padding: 16, marginTop: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: ink }}>Notification preferences</h2>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: muted }}>Choose how you hear about each type. Safety and security notices stay on.</p>
        </div>
        {saved ? <div role="status" style={{ color: '#1C4A32', fontSize: 13, fontWeight: 600 }}>{saved}</div> : null}
      </div>
      {err ? <div role="alert" style={{ color: '#A33B24', fontSize: 13, marginTop: 8 }}>{err}</div> : null}

      <div style={{ overflowX: 'auto', marginTop: 14 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 420 }}>
          <caption style={{ textAlign: 'left', fontWeight: 700, padding: '0 0 8px', color: ink }}>Channels by type</caption>
          <thead>
            <tr>
              <th scope="col" style={{ textAlign: 'left', padding: '8px 6px', borderBottom: `1px solid ${line}`, color: muted, fontWeight: 600 }}>Type</th>
              {chans.map((ch) => (
                <th key={ch.id} scope="col" style={{ textAlign: 'center', padding: '8px 6px', borderBottom: `1px solid ${line}`, color: muted, fontWeight: 600 }}>{ch.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cats.map((cat) => (
              <tr key={cat.id}>
                <th scope="row" style={{ textAlign: 'left', padding: '10px 6px', borderTop: `1px solid ${line}`, fontWeight: 600, color: ink, verticalAlign: 'middle' }}>
                  {cat.label}
                  {cat.locked ? <div style={{ fontWeight: 500, color: muted, fontSize: 12 }}>Always on</div> : null}
                </th>
                {chans.map((ch) => {
                  const on = data.matrix[cat.id] ? data.matrix[cat.id][ch.id] !== false : true
                  const id = `pref-${cat.id}-${ch.id}`
                  return (
                    <td key={ch.id} style={{ textAlign: 'center', padding: '10px 6px', borderTop: `1px solid ${line}` }}>
                      <label htmlFor={id} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', minWidth: 44, minHeight: 44, margin: 0, cursor: cat.locked ? 'default' : 'pointer' }}>
                        <span className="sr-only">{cat.label}, {ch.label}</span>
                        <input
                          id={id}
                          type="checkbox"
                          checked={on}
                          disabled={!!cat.locked}
                          onChange={(e) => toggle(cat, ch.id, e.target.checked, cat.locked)}
                          style={{ width: 18, height: 18 }}
                        />
                      </label>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ marginTop: 18, paddingTop: 14, borderTop: `1px solid ${line}` }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontWeight: 700, color: ink, cursor: 'pointer' }}>
          <input type="checkbox" checked={!!q.enabled} onChange={(e) => save({ quiet_hours: { ...q, enabled: e.target.checked } })} style={{ width: 18, height: 18 }} />
          Quiet hours for email
        </label>
        <p style={{ margin: '0 0 10px 28px', fontSize: 13, color: muted }}>Instant emails wait until quiet hours end. Digests also skip this window. In-app notices still arrive.</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginLeft: 28, opacity: q.enabled ? 1 : 0.55 }}>
          <label style={{ fontSize: 13, color: ink }}>
            Start
            <input type="time" disabled={!q.enabled} value={q.start || '22:00'} onChange={(e) => save({ quiet_hours: { ...q, start: e.target.value } })} style={{ display: 'block', marginTop: 4, padding: '8px 10px', borderRadius: 8, border: `1px solid ${line}`, font: 'inherit' }} />
          </label>
          <label style={{ fontSize: 13, color: ink }}>
            End
            <input type="time" disabled={!q.enabled} value={q.end || '08:00'} onChange={(e) => save({ quiet_hours: { ...q, end: e.target.value } })} style={{ display: 'block', marginTop: 4, padding: '8px 10px', borderRadius: 8, border: `1px solid ${line}`, font: 'inherit' }} />
          </label>
          <label style={{ fontSize: 13, color: ink }}>
            Time zone
            <input type="text" disabled={!q.enabled} value={q.tz || DEFAULT_TZ} onChange={(e) => save({ quiet_hours: { ...q, tz: e.target.value } })} aria-describedby="quiet-tz-hint" style={{ display: 'block', marginTop: 4, padding: '8px 10px', borderRadius: 8, border: `1px solid ${line}`, font: 'inherit', minWidth: 200 }} />
            <span id="quiet-tz-hint" style={{ display: 'block', fontSize: 12, color: muted, marginTop: 4 }}>Uses IANA names, for example {DEFAULT_TZ}.</span>
          </label>
        </div>
      </div>
    </div>
  )
}
