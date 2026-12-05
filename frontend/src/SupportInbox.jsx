import { useEffect, useState } from 'react'
import { IMG_ORIGIN, apiFetch, authHeaders } from './lib.jsx'
import { SUPPORT_STATUSES, SUPPORT_TOPICS } from '../../shared/help.js'

const statusLabel = (s) => ({
  open: 'Open',
  awaiting_user: 'Waiting on you',
  awaiting_staff: 'Waiting on Lot-ly',
  resolved: 'Resolved',
}[s] || s)

const box = { background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 14, marginBottom: 10 }
const btn = { padding: '10px 14px', minHeight: 44, borderRadius: 10, border: 'none', background: '#111', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' }
const btnGhost = { ...btn, background: '#fff', color: '#111', border: '1px solid #ddd' }
const area = { width: '100%', minHeight: 120, padding: 12, border: '1px solid #e5e5e5', borderRadius: 10, fontSize: 15, fontFamily: 'inherit', boxSizing: 'border-box' }

async function uploadPhoto(file) {
  const fd = new FormData()
  fd.append('file', file)
  const r = await apiFetch('/api/upload', { method: 'POST', headers: authHeaders(), body: fd })
  const d = await r.json()
  if (d.error) throw new Error(d.error)
  return d.key || d.photo_key || d.image_key
}

export function ContactSupportForm({ user, onGo, compact, presetTopic, presetOrderId }) {
  const [topic, setTopic] = useState(presetTopic || SUPPORT_TOPICS[0])
  const [orderId, setOrderId] = useState(presetOrderId || '')
  const [message, setMessage] = useState('')
  const [orders, setOrders] = useState([])
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ok, setOk] = useState(null)

  useEffect(() => {
    if (!user) return
    apiFetch('/api/orders', { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => setOrders(d.orders || []))
      .catch(() => {})
  }, [user && user.id])

  if (!user) {
    return (
      <div style={box}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Contact support</div>
        <p style={{ margin: 0, fontSize: 14, color: '#555' }}>Sign in to send a message to Lot-ly. Replies appear under Account → Support.</p>
        <button type="button" onClick={() => onGo && onGo('/account')} style={{ ...btn, marginTop: 12 }}>Sign in</button>
      </div>
    )
  }

  const submit = async (e) => {
    e.preventDefault()
    setErr(''); setOk(null); setBusy(true)
    try {
      let photo_key = null
      if (file) photo_key = await uploadPhoto(file)
      const r = await apiFetch('/api/support/tickets', {
        method: 'POST',
        headers: authHeaders(true),
        body: JSON.stringify({ topic, order_id: orderId || null, body: message, photo_key }),
      })
      const d = await r.json()
      if (d.error) { setErr(d.error); return }
      setOk(d.ticket)
      setMessage('')
      setFile(null)
    } catch (ex) {
      setErr(ex.message || 'Could not send')
    } finally { setBusy(false) }
  }

  if (ok) {
    return (
      <div style={box}>
        <div style={{ fontWeight: 700, marginBottom: 8 }}>Message sent</div>
        <p style={{ margin: '0 0 10px', fontSize: 14, color: '#555' }}>We'll reply under Account → Support. You'll also get an in-app notification when there's a reply. We don't email support replies.</p>
        <button type="button" onClick={() => onGo && onGo('/account/support/' + ok.id)} style={btn}>View ticket</button>
      </div>
    )
  }

  return (
    <form onSubmit={submit} style={compact ? undefined : box}>
      {!compact && <div style={{ fontWeight: 700, fontSize: 18, marginBottom: 10 }}>Contact support</div>}
      <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Topic
        <select value={topic} onChange={(e) => setTopic(e.target.value)} style={{ display: 'block', width: '100%', marginTop: 6, padding: 10, borderRadius: 10, border: '1px solid #e5e5e5', fontSize: 15 }}>
          {SUPPORT_TOPICS.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      <label style={{ display: 'block', fontSize: 13, fontWeight: 600, margin: '10px 0 6px' }}>Related order (optional)
        <select value={orderId} onChange={(e) => setOrderId(e.target.value)} style={{ display: 'block', width: '100%', marginTop: 6, padding: 10, borderRadius: 10, border: '1px solid #e5e5e5', fontSize: 15 }}>
          <option value="">No related order</option>
          {orders.map((o) => <option key={o.id} value={o.id}>{(o.title || 'Order')} · {o.status} · {o.id.slice(0, 8)}</option>)}
        </select>
      </label>
      <label style={{ display: 'block', fontSize: 13, fontWeight: 600, margin: '10px 0 6px' }}>Message
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} required minLength={10} maxLength={5000} placeholder="Tell us what happened" style={{ ...area, marginTop: 6 }} />
      </label>
      <label style={{ display: 'block', fontSize: 13, margin: '10px 0' }}>Photo (optional)
        <input type="file" accept="image/*" onChange={(e) => setFile(e.target.files && e.target.files[0] ? e.target.files[0] : null)} style={{ display: 'block', marginTop: 6 }} />
      </label>
      {err && <div style={{ color: '#a33', fontSize: 13, marginBottom: 8 }}>{err}</div>}
      <button type="submit" disabled={busy} style={btn}>{busy ? 'Sending…' : 'Send message'}</button>
    </form>
  )
}

function TicketThread({ ticket, onReload, isStaff, onGo }) {
  const [message, setMessage] = useState('')
  const [status, setStatus] = useState(ticket.status)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const photo = (key) => key ? (String(key).startsWith('http') ? key : `${IMG_ORIGIN}/${encodeURIComponent(key)}`) : null

  const send = async (e) => {
    e.preventDefault()
    setBusy(true); setErr('')
    const path = isStaff ? '/api/admin/tickets/' + ticket.id + '/replies' : '/api/support/tickets/' + ticket.id + '/replies'
    const body = isStaff ? { body: message, status } : { body: message }
    const d = await (await apiFetch(path, { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body) })).json()
    setBusy(false)
    if (d.error) { setErr(d.error); return }
    setMessage('')
    onReload && onReload(d.ticket)
  }

  const setOnlyStatus = async () => {
    setBusy(true); setErr('')
    const d = await (await apiFetch('/api/admin/tickets/' + ticket.id, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ status }) })).json()
    setBusy(false)
    if (d.error) { setErr(d.error); return }
    onReload && onReload(d.ticket)
  }

  return (
    <div>
      <button type="button" onClick={() => onGo(isStaff ? '/account/admin' : '/account/support')} style={{ ...btnGhost, minHeight: 36, padding: '6px 10px', marginBottom: 12 }}>← All tickets</button>
      <div style={box}>
        <div style={{ fontWeight: 700, fontSize: 18 }}>{ticket.topic}</div>
        <div style={{ fontSize: 13, color: '#666', marginTop: 4 }}>{statusLabel(ticket.status)}{ticket.user_name ? ' · ' + ticket.user_name : ''}{ticket.order_title ? ' · ' + ticket.order_title : ''}</div>
        <p style={{ fontSize: 15, whiteSpace: 'pre-wrap', margin: '12px 0 0' }}>{ticket.body}</p>
        {ticket.photo_key ? <div style={{ marginTop: 10 }}><img src={photo(ticket.photo_key)} alt="Attachment" style={{ maxWidth: '100%', borderRadius: 8 }} /></div> : null}
      </div>
      {(ticket.replies || []).map((r) => (
        <div key={r.id} style={{ ...box, background: r.is_staff ? '#f6f3ee' : '#fff' }}>
          <div style={{ fontSize: 12, color: '#666', marginBottom: 6 }}>{r.is_staff ? 'Lot-ly support' : (r.author_name || 'You')} · {new Date((r.created_at || 0) * 1000).toLocaleString()}</div>
          <div style={{ fontSize: 15, whiteSpace: 'pre-wrap' }}>{r.body}</div>
          {r.photo_key ? <div style={{ marginTop: 8 }}><img src={photo(r.photo_key)} alt="Attachment" style={{ maxWidth: '100%', borderRadius: 8 }} /></div> : null}
        </div>
      ))}
      {ticket.status !== 'resolved' || isStaff ? (
        <form onSubmit={send} style={box}>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} required={ !isStaff } placeholder="Write a reply" style={area} />
          {isStaff && (
            <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <select value={status} onChange={(e) => setStatus(e.target.value)} style={{ padding: 10, borderRadius: 10, border: '1px solid #e5e5e5' }}>
                {SUPPORT_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
              </select>
              <button type="button" disabled={busy} onClick={setOnlyStatus} style={btnGhost}>Update status</button>
            </div>
          )}
          {err && <div style={{ color: '#a33', fontSize: 13, marginTop: 8 }}>{err}</div>}
          <button type="submit" disabled={busy || !message.trim()} style={{ ...btn, marginTop: 10 }}>{busy ? 'Sending…' : (isStaff ? 'Reply' : 'Send reply')}</button>
        </form>
      ) : <div style={{ fontSize: 14, color: '#666' }}>This ticket is resolved. Open a new one if you still need help.</div>}
    </div>
  )
}

export function SupportInbox({ user, ticketId, onGo }) {
  const [tickets, setTickets] = useState([])
  const [ticket, setTicket] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [showForm, setShowForm] = useState(false)

  const loadList = () => apiFetch('/api/support/tickets', { headers: authHeaders() }).then((r) => r.json()).then((d) => { setTickets(d.tickets || []); setLoaded(true) }).catch(() => setLoaded(true))
  const loadOne = (id) => apiFetch('/api/support/tickets/' + id, { headers: authHeaders() }).then((r) => r.json()).then((d) => { if (d.ticket) setTicket(d.ticket); setLoaded(true) }).catch(() => setLoaded(true))

  useEffect(() => {
    setLoaded(false)
    if (ticketId) loadOne(ticketId)
    else { setTicket(null); loadList() }
  }, [ticketId, user && user.id])

  if (!user) return <div style={{ color: '#6b6b6b', fontSize: 14 }}>Sign in to see your support messages.</div>
  if (ticketId && ticket) return <TicketThread ticket={ticket} onReload={(t) => setTicket(t)} onGo={onGo} />
  if (ticketId && loaded && !ticket) return <div style={{ color: '#6b6b6b', fontSize: 14 }}>Ticket not found.</div>

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, gap: 8 }}>
        <div style={{ fontSize: 18, fontWeight: 700 }}>Support</div>
        <button type="button" onClick={() => setShowForm((v) => !v)} style={btn}>{showForm ? 'Close form' : 'Contact support'}</button>
      </div>
      {showForm && <ContactSupportForm user={user} onGo={onGo} />}
      {!loaded && <div style={{ color: '#6b6b6b', fontSize: 14 }}>Loading…</div>}
      {loaded && tickets.length === 0 && !showForm && <div style={{ color: '#6b6b6b', fontSize: 14 }}>No support messages yet. Use Contact support if you need help from Lot-ly.</div>}
      {tickets.map((t) => (
        <button type="button" key={t.id} onClick={() => onGo('/account/support/' + t.id)} style={{ ...box, display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontWeight: 600 }}>{t.topic}</span>
            <span style={{ fontSize: 12, color: '#666' }}>{statusLabel(t.status)}</span>
          </div>
          <div style={{ fontSize: 13, color: '#666', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.body}</div>
        </button>
      ))}
    </div>
  )
}

export function AdminTickets() {
  const [tickets, setTickets] = useState([])
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)
  const load = (st = status, query = q) => {
    const qs = new URLSearchParams()
    if (st) qs.set('status', st)
    if (query) qs.set('q', query)
    apiFetch('/api/admin/tickets?' + qs.toString(), { headers: authHeaders() }).then((r) => r.json()).then((d) => setTickets(d.tickets || []))
  }
  useEffect(() => { load('', '') }, [])
  if (open) return <TicketThread ticket={open} isStaff onReload={(t) => { setOpen(t); load() }} onGo={() => { setOpen(null); load() }} />
  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); load() }} style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        <select value={status} onChange={(e) => { setStatus(e.target.value); load(e.target.value, q) }} style={{ padding: 8, borderRadius: 8, border: '1px solid #ddd' }}>
          <option value="">All statuses</option>
          {SUPPORT_STATUSES.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
        </select>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tickets" style={{ flex: 1, minWidth: 160, padding: 8, borderRadius: 8, border: '1px solid #ddd' }} />
        <button type="submit" style={btnGhost}>Search</button>
      </form>
      {!tickets.length && <div style={{ color: '#6b6b6b', fontSize: 14 }}>No support tickets</div>}
      {tickets.map((t) => (
        <button type="button" key={t.id} onClick={async () => {
          const d = await (await apiFetch('/api/admin/tickets/' + t.id, { headers: authHeaders() })).json()
          if (d.ticket) setOpen(d.ticket)
        }} style={{ ...box, display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontWeight: 600 }}>{t.topic} · {t.user_name}</span>
            <span style={{ fontSize: 12, color: '#666' }}>{statusLabel(t.status)}</span>
          </div>
          <div style={{ fontSize: 13, color: '#666', marginTop: 4 }}>{t.body}</div>
        </button>
      ))}
    </div>
  )
}

