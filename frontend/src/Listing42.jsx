// Feature 42 (pure UI pieces, no imports from lib.jsx so any screen can use them):
// - SubRatingInputs: three optional 1-5 ratings in the review form (accessible radio groups).
// - SubRatingBars / SubRatingLine: averages on shop profile + seller card, and a one-line summary on a review.
// - ScheduleFields: "go live later" date and time in the seller's own time zone.
import { useId } from 'react'
import { SUB_RATINGS } from '../../shared/ratings.js'
import { utcToLocalInput } from '../../shared/schedule.js'

export const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC' } catch { return 'UTC' } }
export const fmtWhen = (secs) => secs ? new Date(Number(secs) * 1000).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''

export function SubRatingInputs({ value, onChange, disabled }) {
  const uid = useId()
  const v = value || {}
  return (
    <fieldset className="sub-rating-inputs" style={{ border: 'none', margin: '10px 0 0', padding: 0 }}>
      <legend style={{ fontSize: 12, color: '#5C4A3A', padding: 0, marginBottom: 4 }}>Rate the details (optional)</legend>
      {SUB_RATINGS.map((s) => (
        <div key={s.key} role="radiogroup" aria-label={s.label} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: '3px 0' }}>
          <span id={`${uid}-${s.key}`} style={{ fontSize: 13, color: '#2A1C12' }}>{s.label}</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" role="radio" aria-checked={v[s.key] === n} aria-label={`${s.label}: ${n} of 5`} data-sub={s.key} data-n={n} disabled={disabled}
                onClick={() => onChange({ ...v, [s.key]: v[s.key] === n ? 0 : n })}
                style={{ background: 'none', border: 'none', padding: '0 2px', minWidth: 28, minHeight: 32, fontSize: 20, lineHeight: 1, cursor: 'pointer', color: n <= (v[s.key] || 0) ? '#c4a012' : '#cdbfae' }}>{n <= (v[s.key] || 0) ? '★' : '☆'}</button>
            ))}
          </span>
        </div>
      ))}
      <div style={{ fontSize: 11, color: '#5C4A3A', marginTop: 2 }}>Tap a selected star again to clear it. Skipping these is fine.</div>
    </fieldset>
  )
}

/** items: [{ key, label, avg, count }] from the API (only dimensions with 3+ ratings are sent). */
export function SubRatingBars({ items, style }) {
  if (!Array.isArray(items) || !items.length) return null
  return (
    <dl className="sub-rating-bars" aria-label="Detailed seller ratings" style={{ margin: '8px 0 0', display: 'grid', gap: 5, ...style }}>
      {items.map((s) => (
        <div key={s.key} data-sub-rating={s.key} style={{ display: 'grid', gridTemplateColumns: 'minmax(110px, 38%) 1fr auto', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <dt style={{ color: '#2A1C12' }}>{s.label}</dt>
          <dd aria-hidden="true" style={{ margin: 0, height: 6, borderRadius: 3, background: '#EADFCF', overflow: 'hidden' }}><div style={{ width: Math.max(4, Math.min(100, (Number(s.avg) / 5) * 100)) + '%', height: '100%', background: '#c4a012' }} /></dd>
          <dd style={{ margin: 0, color: '#8a6d12', fontWeight: 700, whiteSpace: 'nowrap' }}>{Number(s.avg).toFixed(1)} <span style={{ fontWeight: 400, color: '#5C4A3A' }}>({s.count})</span></dd>
        </div>
      ))}
    </dl>
  )
}

export function SubRatingLine({ review, style }) {
  if (!review) return null
  const parts = SUB_RATINGS.filter((s) => Number(review[s.field]) > 0).map((s) => `${s.label} ${review[s.field]}★`)
  if (!parts.length) return null
  return <div className="sub-rating-line" style={{ fontSize: 12, color: '#5C4A3A', marginTop: 4, ...style }}>{parts.join(' · ')}</div>
}

/** value: { on, local } where local is "YYYY-MM-DDTHH:mm" in the seller's zone. */
export function ScheduleFields({ value, onChange, disabled }) {
  const uid = useId()
  const v = value || { on: false, local: '' }
  const tz = browserZone()
  const minLocal = utcToLocalInput(Math.floor(Date.now() / 1000) + 300, tz)
  const maxLocal = utcToLocalInput(Math.floor(Date.now() / 1000) + 59 * 86400, tz)
  return (
    <div className="schedule-fields" style={{ padding: '10px 12px', border: '1px solid #E0CDB6', borderRadius: 12, background: '#FBF6EC' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600, color: '#2A1C12', minHeight: 32 }}>
        <input type="checkbox" name="schedule_on" checked={!!v.on} disabled={disabled} onChange={(e) => onChange({ on: e.target.checked, local: e.target.checked ? (v.local || utcToLocalInput(Math.floor(Date.now() / 1000) + 3600, tz)) : v.local })} />
        Schedule for later
      </label>
      {v.on ? (
        <div style={{ marginTop: 8 }}>
          <label htmlFor={`${uid}-at`} style={{ display: 'block', fontSize: 13, color: '#2A1C12', marginBottom: 4 }}>Go live at</label>
          <input id={`${uid}-at`} name="go_live_local" type="datetime-local" value={v.local || ''} min={minLocal} max={maxLocal} disabled={disabled} onChange={(e) => onChange({ ...v, local: e.target.value })}
            style={{ padding: '10px 12px', border: '1px solid #E0CDB6', borderRadius: 10, fontSize: 14, background: '#fff', color: '#2A1C12', maxWidth: '100%', boxSizing: 'border-box' }} />
          <div style={{ fontSize: 12, color: '#5C4A3A', marginTop: 4 }}>Your time zone: {tz}. Hidden from buyers until then; followers are alerted when it goes live.</div>
        </div>
      ) : <div style={{ fontSize: 12, color: '#5C4A3A', marginTop: 2 }}>Pick a go-live time up to 60 days ahead. It stays hidden from buyers until then.</div>}
    </div>
  )
}

/** Body fields for the API, or null when scheduling is off. */
export const scheduleBody = (v) => (v && v.on && v.local ? { go_live_local: v.local, timezone: browserZone() } : null)
/** Form state from a lot (editing a scheduled listing). */
export const initialSchedule = (lot) => {
  if (lot && lot.status === 'scheduled' && lot.scheduled_at) return { on: true, local: utcToLocalInput(Number(lot.scheduled_at), browserZone()) }
  return { on: false, local: '' }
}
