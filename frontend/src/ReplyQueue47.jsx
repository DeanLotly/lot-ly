// Feature 47: the admin's queue for seller replies to reviews, and the small "Report reply" form members use.
// Reported replies come first (most reports on top), then every recent reply, then removed ones (which can be restored).
import { useEffect, useState } from 'react'
import { apiFetch, apiJson, authHeaders, StarRating } from './lib.jsx'

const ink = '#2A1C12'
const muted = '#5C4A3A'
const line = '#E6D4BE'
const btn = { minHeight: 40, padding: '0 14px', borderRadius: 10, border: '1px solid #D7C0A6', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: ink, fontFamily: 'inherit' }
const btnDark = { ...btn, background: ink, color: '#fff', borderColor: ink }
const field = { padding: '9px 10px', border: '1px solid #D7C0A6', borderRadius: 8, fontSize: 14, background: '#fff', color: ink, minHeight: 40, fontFamily: 'inherit', boxSizing: 'border-box', width: '100%' }

export const REPLY_REPORT_REASONS = [
  ['harassment', 'Rude or harassing'],
  ['inappropriate', 'Inappropriate'],
  ['scam', 'Scam or off-site payment'],
  ['spam', 'Spam or advertising'],
  ['other', 'Something else'],
]
const reasonLabel = (v) => (REPLY_REPORT_REASONS.find(([k]) => k === v) || [v, String(v || '').replace(/_/g, ' ')])[1]
const when = (secs) => (secs ? new Date(secs * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '')

/** A short "Report reply" form under a public reply. Members only; the seller never sees it on their own reply. */
export function ReportReply({ review }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('harassment')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(false)
  const send = async () => {
    setBusy(true); setErr('')
    const d = await apiJson('/api/reports', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ subject_type: 'review_reply', subject_id: review.id, reason, note }) })
    setBusy(false)
    if (d.error && d.code !== 'duplicate') { setErr(d.error); return }
    setDone(true); setOpen(false)
  }
  if (done) return <span className="reply-reported" role="status" style={{ fontSize: 12, color: muted }}>Thanks. A moderator will take a look.</span>
  if (!open) return <button type="button" className="reply-report" onClick={() => setOpen(true)} style={{ background: 'none', border: 'none', color: muted, fontSize: 12, cursor: 'pointer', padding: '8px 0', minHeight: 36, textDecoration: 'underline' }}>Report reply</button>
  return (
    <div className="reply-report-form" style={{ flex: '1 1 100%', marginTop: 6, padding: 10, background: '#fff', border: `1px solid ${line}`, borderRadius: 10 }}>
      <label style={{ fontSize: 12, color: muted, display: 'block', marginBottom: 4 }}>What is wrong with this reply?
        <select aria-label="Reason" value={reason} onChange={e => setReason(e.target.value)} style={{ ...field, marginTop: 4 }}>
          {REPLY_REPORT_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      <textarea aria-label="Add a note (optional)" value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Add a note (optional)" style={{ ...field, resize: 'vertical', marginTop: 6 }} />
      {err ? <div role="alert" style={{ color: '#A33B24', fontSize: 13, marginTop: 6 }}>{err}</div> : null}
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <button type="button" className="reply-report-send" disabled={busy} onClick={send} style={{ ...btnDark, opacity: busy ? 0.6 : 1 }}>{busy ? 'Sending…' : 'Send report'}</button>
        <button type="button" disabled={busy} onClick={() => { setOpen(false); setErr('') }} style={btn}>Cancel</button>
      </div>
    </div>
  )
}

const FILTERS = [['reported', 'Reported'], ['recent', 'Recent'], ['removed', 'Removed']]
const EMPTY = {
  reported: 'No reported replies. Nothing needs a decision right now.',
  recent: 'No seller replies in the last 30 days.',
  removed: 'No removed replies.',
}

function Card({ r, filter, busy, onRemove, onKeep, onRestore }) {
  const [asking, setAsking] = useState(false)
  const [note, setNote] = useState('')
  return (
    <article className="reply-queue-card" data-review={r.id} style={{ background: '#fff', border: `1px solid ${r.open_reports ? '#E7B8A8' : line}`, borderRadius: 12, padding: 14, marginBottom: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 13, color: muted }}>
        <span><b style={{ color: ink }}>{r.seller_name}</b> replied to {r.reviewer_name}</span>
        <span>{r.reply_removed_at ? 'Removed ' + when(r.reply_removed_at) : when(r.reply_at)}</span>
      </div>
      <div style={{ marginTop: 6, fontSize: 13, color: '#444' }}><StarRating value={r.rating} size={13} /> {r.review_body ? <span>“{r.review_body}”</span> : <span style={{ color: muted }}>No review text</span>}</div>
      <div className="reply-queue-text" style={{ marginTop: 8, padding: '8px 10px', background: '#faf8f3', borderLeft: '3px solid #D7C0A6', borderRadius: 8, fontSize: 14, whiteSpace: 'pre-wrap', lineHeight: 1.45 }}>{r.reply || r.removed_text}</div>
      {r.removed_note ? <div style={{ marginTop: 6, fontSize: 12, color: muted }}>Note to seller: {r.removed_note}</div> : null}
      {r.reports && r.reports.length ? (
        <ul style={{ margin: '8px 0 0', padding: 0, listStyle: 'none', fontSize: 12, color: '#7a2c1a' }}>
          {r.reports.map(x => <li key={x.id} style={{ padding: '2px 0' }}><b>{reasonLabel(x.reason)}</b> · {x.reporter_name} · {when(x.created_at)}{x.note ? <> — “{x.note}”</> : null}</li>)}
        </ul>
      ) : null}
      {asking ? (
        <div style={{ marginTop: 10 }}>
          <label style={{ fontSize: 12, color: muted }}>Note to the seller (optional, they will see it)
            <textarea aria-label="Note to the seller" value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={300} style={{ ...field, marginTop: 4, resize: 'vertical' }} />
          </label>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button type="button" className="reply-remove-confirm" disabled={busy} onClick={() => onRemove(r, note)} style={{ ...btnDark, background: '#A33B24', borderColor: '#A33B24' }}>Remove reply</button>
            <button type="button" disabled={busy} onClick={() => setAsking(false)} style={btn}>Cancel</button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
          {filter === 'removed'
            ? <button type="button" className="reply-restore" disabled={busy || !r.removed_text} onClick={() => onRestore(r)} style={btn}>Restore reply</button>
            : <button type="button" className="reply-remove" disabled={busy} onClick={() => setAsking(true)} style={btn}>Remove…</button>}
          {filter === 'reported' ? <button type="button" className="reply-keep" disabled={busy} onClick={() => onKeep(r)} style={btnDark}>Keep reply, dismiss reports</button> : null}
        </div>
      )}
    </article>
  )
}

export function ReplyQueue({ initial = 'reported', onChanged }) {
  const [filter, setFilter] = useState(initial)
  const [rows, setRows] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const load = (f) => apiJson('/api/admin/review-replies?filter=' + (f || filter), { headers: authHeaders() }).then(d => { setRows(d.error ? [] : d.replies || []); if (d.error) setMsg(d.error) })
  useEffect(() => { setRows(null); load(filter) }, [filter])
  const run = async (path, body, ok) => {
    setBusy(true); setMsg('')
    const d = await apiJson(path, { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body || {}) })
    setBusy(false)
    if (d.error) { setMsg(d.error); return }
    setMsg(ok)
    await load(filter)
    onChanged && onChanged()
  }
  return (
    <div className="reply-queue">
      <div role="group" aria-label="Show" style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} style={{ padding: '7px 14px', minHeight: 40, borderRadius: 999, fontSize: 13, fontWeight: 650, cursor: 'pointer', background: filter === id ? ink : '#fff', color: filter === id ? '#fff' : ink, border: `1px solid ${filter === id ? ink : line}` }}>{label}</button>
        ))}
      </div>
      <div style={{ fontSize: 12, color: muted, marginBottom: 10 }}>
        {filter === 'reported' ? 'Replies members reported, most reports first.' : filter === 'recent' ? 'Every reply posted in the last 30 days, newest first.' : 'Replies a moderator removed. Restoring puts the text back for the public to see.'}
      </div>
      {msg ? <div role="status" style={{ fontSize: 13, color: '#1b6b45', marginBottom: 8 }}>{msg}</div> : null}
      {rows === null ? <div style={{ color: muted, fontSize: 14, minHeight: 80 }}>Loading…</div>
        : !rows.length ? <div style={{ color: muted, fontSize: 14 }}>{EMPTY[filter]}</div>
          : rows.map(r => (
            <Card key={r.id} r={r} filter={filter} busy={busy}
              onRemove={(x, note) => run('/api/reviews/' + encodeURIComponent(x.id) + '/remove-reply', { note }, 'Reply removed. The seller has been told.')}
              onKeep={(x) => run('/api/admin/review-replies/' + encodeURIComponent(x.id) + '/keep', {}, 'Reports dismissed. The reply stays.')}
              onRestore={(x) => run('/api/reviews/' + encodeURIComponent(x.id) + '/restore-reply', {}, 'Reply restored.')} />
          ))}
    </div>
  )
}
