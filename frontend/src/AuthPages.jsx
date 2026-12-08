import { useEffect, useState } from 'react'
import { DeleteAccount } from './DeleteAccount.jsx'
import { TwoStepSettings } from './TwoStep73.jsx'

const card = { background: '#fff', borderRadius: 16, border: '1px solid #eee', padding: 24, maxWidth: 440, margin: '24px auto' }
const input = { width: '100%', padding: 14, border: '1px solid #e5e5e5', borderRadius: 12, marginBottom: 10, fontSize: 15, boxSizing: 'border-box' }
const btn = { width: '100%', padding: 16, background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer' }
const linkBtn = { background: 'none', border: 'none', color: '#111', fontWeight: 600, cursor: 'pointer', textDecoration: 'underline', padding: 0, fontSize: 'inherit' }

export function ResetPasswordPage({ token, api, onDone, onGo }) {
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    setErr('')
    if (pw.length < 8) return setErr('Password must be at least 8 characters.')
    if (pw !== pw2) return setErr('Passwords do not match.')
    setBusy(true)
    try {
      const res = await api('/api/auth/reset', { method: 'POST', auth: false, json: true, body: JSON.stringify({ token, password: pw }) })
      const d = await res.json()
      if (d.error) setErr(d.error)
      else onDone(d)
    } catch { setErr('Network error. Try again.') }
    setBusy(false)
  }
  if (!token) return (
    <div style={card}>
      <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Reset link missing</div>
      <div style={{ fontSize: 14, color: '#666', marginBottom: 16 }}>Open the link from your reset email, or request a new one from the sign-in screen.</div>
      <button style={btn} onClick={() => onGo('/')}>Back to Lot-ly</button>
    </div>
  )
  return (
    <div style={card}>
      <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>Choose a new password</div>
      <div style={{ fontSize: 14, color: '#6b6b6b', marginBottom: 18 }}>You'll be signed out everywhere else once this is saved.</div>
      <input type="password" autoComplete="new-password" placeholder="New password (8+ characters)" aria-label="New password" aria-invalid={!!err} aria-describedby={err ? 'reset-error' : undefined} value={pw} onChange={e => setPw(e.target.value)} style={input} />
      <input type="password" autoComplete="new-password" placeholder="Confirm new password" value={pw2} onChange={e => setPw2(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') submit() }} style={{ ...input, marginBottom: 16 }} />
      {err && <div id="reset-error" role="alert" style={{ color: '#A33B24', fontSize: 13, marginBottom: 12 }}>{err} {/expired|invalid/.test(err) && <button style={linkBtn} onClick={() => onGo('/?forgot=1')}>Request a new link</button>}</div>}
      <button style={{ ...btn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Save new password'}</button>
    </div>
  )
}

export function VerifyEmailPage({ token, api, onVerified, onGo }) {
  const [state, setState] = useState(token ? 'working' : 'missing')
  const [msg, setMsg] = useState('')
  useEffect(() => {
    if (!token) return
    let dead = false
    api('/api/auth/verify', { method: 'POST', auth: false, json: true, body: JSON.stringify({ token }) })
      .then(r => r.json())
      .then(d => { if (dead) return; if (d.error) { setState('error'); setMsg(d.error) } else { setState('ok'); onVerified && onVerified() } })
      .catch(() => { if (!dead) { setState('error'); setMsg('Network error. Try the link again.') } })
    return () => { dead = true }
  }, [token])
  return (
    <div style={card}>
      {state === 'working' && <div style={{ fontSize: 16, color: '#666' }}>Verifying your email…</div>}
      {state === 'ok' && (<>
        <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>Email verified ✓</div>
        <div style={{ fontSize: 14, color: '#666', marginBottom: 16 }}>Thanks. You'll now get email updates for offers, orders and messages. You can fine-tune them in Account → Email.</div>
        <button style={btn} onClick={() => onGo('/account/email')}>Email settings</button>
      </>)}
      {(state === 'error' || state === 'missing') && (<>
        <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 6 }}>Couldn't verify</div>
        <div style={{ fontSize: 14, color: '#666', marginBottom: 16 }}>{msg || 'This verification link is incomplete. Open it from your email.'}</div>
        <button style={btn} onClick={() => onGo('/account/email')}>Go to account to resend</button>
      </>)}
    </div>
  )
}

export function UnsubscribePage({ params, api, onGo }) {
  const [state, setState] = useState('ready')
  const [err, setErr] = useState('')
  const q = `u=${encodeURIComponent(params.u || '')}&t=${encodeURIComponent(params.t || 'all')}&s=${encodeURIComponent(params.s || '')}`
  const go = async () => {
    setState('working')
    try {
      const res = await api('/api/email/unsubscribe?' + q, { method: 'POST', auth: false, body: 'List-Unsubscribe=One-Click', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
      const d = await res.json()
      if (d.error) { setErr(d.error); setState('error') } else setState('done')
    } catch { setErr('Network error. Try again.'); setState('error') }
  }
  const all = (params.t || 'all') === 'all'
  return (
    <div style={card}>
      {state !== 'done' && (<>
        <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>Unsubscribe from Lot-ly emails</div>
        <div style={{ fontSize: 14, color: '#666', marginBottom: 16 }}>{all ? 'Stop all offer, order and message notification emails.' : 'Stop this type of email.'} Password reset and account emails still arrive when you request them. You can turn emails back on any time in Account → Email.</div>
        {err && <div style={{ color: '#c00', fontSize: 13, marginBottom: 12 }}>{err}</div>}
        <button style={{ ...btn, opacity: state === 'working' ? 0.6 : 1 }} disabled={state === 'working'} onClick={go}>{state === 'working' ? 'Working…' : 'Unsubscribe'}</button>
      </>)}
      {state === 'done' && (<>
        <div style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>You're unsubscribed</div>
        <div style={{ fontSize: 14, color: '#666', marginBottom: 16 }}>You won't get those emails anymore. Notifications still show up inside Lot-ly.</div>
        <button style={btn} onClick={() => onGo('/')}>Back to Lot-ly</button>
      </>)}
    </div>
  )
}

export function VerifyBanner({ user, api, onToast }) {
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  const [hidden, setHidden] = useState(() => { try { return sessionStorage.getItem('lotly-verify-dismissed') === '1' } catch { return false } })
  if (!user || user.email_verified || hidden) return null
  const resend = async () => {
    setBusy(true)
    try {
      const res = await api('/api/auth/resend-verification', { method: 'POST' })
      const d = await res.json()
      if (d.error) onToast && onToast(d.error)
      else { setSent(true); onToast && onToast('Verification email sent') }
    } catch { onToast && onToast('Network error') }
    setBusy(false)
  }
  return (
    <div style={{ background: '#fff8e1', border: '1px solid #f3e1a3', borderRadius: 12, padding: '10px 14px', margin: '0 0 12px', fontSize: 13, color: '#6b5300', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      <span style={{ flex: 1, minWidth: 180 }}>Verify your email to get offer, order and message updates by email.</span>
      <button disabled={busy || sent} onClick={resend} style={{ background: '#111', color: '#fff', border: 'none', borderRadius: 8, padding: '8px 12px', fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 44, opacity: busy || sent ? 0.6 : 1 }}>{sent ? 'Sent ✓' : busy ? 'Sending…' : 'Resend email'}</button>
      <button aria-label="Dismiss" onClick={() => { try { sessionStorage.setItem('lotly-verify-dismissed', '1') } catch {} setHidden(true) }} style={{ background: 'none', border: 'none', fontSize: 18, color: '#6b5300', cursor: 'pointer', minWidth: 44, minHeight: 44 }}>×</button>
    </div>
  )
}

export function EmailSettings({ user, api, onToast }) {
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [sent, setSent] = useState(false)
  useEffect(() => {
    api('/api/email-settings').then(r => r.json()).then(d => { if (d.error) setErr(d.error); else setData(d) }).catch(() => setErr('Could not load email settings'))
  }, [])
  const save = async (patch) => {
    const prev = data
    // Optimistic: flip the checkbox immediately, roll back if the save fails.
    setData(cur => cur ? { ...cur, ...(typeof patch.unsub_all === 'boolean' ? { unsub_all: patch.unsub_all } : {}), types: { ...cur.types, ...(patch.types || {}) } } : cur)
    try {
      const res = await api('/api/email-settings', { method: 'PUT', json: true, body: JSON.stringify(patch) })
      const d = await res.json()
      if (d.error) { setData(prev); onToast && onToast(d.error); return }
      setData(d)
      onToast && onToast('Saved')
    } catch { setData(prev); onToast && onToast('Network error') }
  }
  const resend = async () => {
    setBusy(true)
    try {
      const res = await api('/api/auth/resend-verification', { method: 'POST' })
      const d = await res.json()
      if (d.error) onToast && onToast(d.error); else { setSent(true); onToast && onToast('Verification email sent') }
    } catch { onToast && onToast('Network error') }
    setBusy(false)
  }
  if (err) return <div style={{ color: '#c00', padding: 16 }}>{err}</div>
  if (!data) return <div style={{ color: '#6b6b6b', padding: 16 }}>Loading…</div>
  const types = Object.keys(data.labels || {})
  return (
    <div style={{ maxWidth: 560 }}>
      <div style={{ background: '#fff', border: '1px solid #eee', borderRadius: 14, padding: 16, marginBottom: 14 }}>
        <div style={{ fontSize: 13, color: '#6b6b6b', marginBottom: 4 }}>Email address</div>
        <div style={{ fontSize: 15, fontWeight: 600, wordBreak: 'break-all' }}>{data.email}</div>
        <div style={{ marginTop: 8, fontSize: 13 }}>
          {data.verified
            ? <span style={{ background: '#e6f6ea', color: '#1a7a36', borderRadius: 20, padding: '3px 10px', fontWeight: 600 }}>✓ Verified</span>
            : (<span><span style={{ background: '#fff3d6', color: '#8a5a00', borderRadius: 20, padding: '3px 10px', fontWeight: 600 }}>Not verified</span>
              <span style={{ color: '#666', marginLeft: 8 }}>We only send notification emails to verified addresses.</span>
              <div style={{ marginTop: 10 }}><button disabled={busy || sent} onClick={resend} style={{ background: '#111', color: '#fff', border: 'none', borderRadius: 10, padding: '10px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 40, opacity: busy || sent ? 0.6 : 1 }}>{sent ? 'Verification email sent ✓' : busy ? 'Sending…' : 'Send verification email'}</button></div></span>)}
        </div>
      </div>
      <div style={{ background: '#fff', border: '1px solid #eee', borderRadius: 14, padding: 16 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 15, fontWeight: 600, cursor: 'pointer' }}>
          <input type="checkbox" checked={!data.unsub_all} onChange={e => save({ unsub_all: !e.target.checked })} style={{ width: 20, height: 20 }} />
          Send me notification emails
        </label>
        <div style={{ fontSize: 12, color: '#6b6b6b', margin: '0 0 8px 30px' }}>Turning this off stops every email below. Password reset and account emails always work.</div>
        <div style={{ borderTop: '1px solid #f0f0f0', paddingTop: 6, opacity: data.unsub_all ? 0.45 : 1 }}>
          {types.map(t => (
            <label key={t} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 14, cursor: 'pointer' }}>
              <input type="checkbox" disabled={data.unsub_all} checked={data.types[t] !== false} onChange={e => save({ types: { [t]: e.target.checked } })} style={{ width: 20, height: 20 }} />
              {data.labels[t]}
            </label>
          ))}
        </div>
        <div style={{ fontSize: 12, color: '#5C4A3A', marginTop: 10 }}>For the full in-app, digest and instant-email matrix, plus quiet hours, open <a href="/account/notifications" style={{ color: '#8B3410', fontWeight: 700 }}>Account → Notifications</a>. Safety and security notices stay on. Password reset and account emails always send.</div>
      </div>
    </div>
  )
}


function ago(ts) {
  if (!ts) return 'unknown'
  const s = Math.max(0, Math.floor(Date.now() / 1000) - Number(ts))
  if (s < 60) return 'just now'
  if (s < 3600) return Math.floor(s / 60) + ' min ago'
  if (s < 86400) return Math.floor(s / 3600) + ' hours ago'
  return Math.floor(s / 86400) + ' days ago'
}

export function SecuritySettings({ api, onToast, onLoggedOut, go }) {
  const [sessions, setSessions] = useState([])
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState('')
  const [cur, setCur] = useState('')
  const [next, setNext] = useState('')
  const [next2, setNext2] = useState('')
  const load = () => api('/api/sessions').then(r => r.json()).then(d => { if (d.error) setErr(d.error); else setSessions(d.sessions || []) }).catch(() => setErr('Could not load sessions'))
  useEffect(() => { load() }, [])
  const changePw = async () => {
    if (next !== next2) { onToast && onToast('New passwords do not match'); return }
    setBusy('pw')
    try {
      const res = await api('/api/auth/change-password', { method: 'POST', json: true, body: JSON.stringify({ current_password: cur, new_password: next }) })
      const d = await res.json()
      if (d.error) onToast && onToast(d.error)
      else { setCur(''); setNext(''); setNext2(''); onToast && onToast('Password updated. Other devices have been signed out.') }
    } catch { onToast && onToast('Network error') }
    setBusy('')
  }
  const revoke = async (id, current) => {
    if (current && !confirm('This will sign you out on this device.')) return
    setBusy(id)
    try {
      const res = await api('/api/sessions/' + encodeURIComponent(id), { method: 'DELETE' })
      const d = await res.json()
      if (d.error) onToast && onToast(d.error)
      else if (d.current) onLoggedOut && onLoggedOut()
      else { onToast && onToast('Session revoked'); load() }
    } catch { onToast && onToast('Network error') }
    setBusy('')
  }
  const logoutAll = async () => {
    if (!confirm('Sign out on every device, including this one?')) return
    setBusy('all')
    try {
      await api('/api/logout-all', { method: 'POST' })
      onLoggedOut && onLoggedOut()
    } catch { onToast && onToast('Network error'); setBusy('') }
  }
  if (err) return <div style={{ color: '#c00', padding: 16 }}>{err}</div>
  return (
    <div style={{ maxWidth: 560 }}>
      <div style={{ background: '#fff', border: '1px solid #eee', borderRadius: 14, padding: 16, marginBottom: 14 }}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>Change password</div>
        <input type="password" autoComplete="current-password" placeholder="Current password" value={cur} onChange={e => setCur(e.target.value)} style={{ width: '100%', padding: 12, border: '1px solid #e5e5e5', borderRadius: 10, marginBottom: 8, fontSize: 15, boxSizing: 'border-box' }} />
        <input type="password" autoComplete="new-password" placeholder="New password (8+ characters)" value={next} onChange={e => setNext(e.target.value)} style={{ width: '100%', padding: 12, border: '1px solid #e5e5e5', borderRadius: 10, marginBottom: 8, fontSize: 15, boxSizing: 'border-box' }} />
        <input type="password" autoComplete="new-password" placeholder="Confirm new password" value={next2} onChange={e => setNext2(e.target.value)} style={{ width: '100%', padding: 12, border: '1px solid #e5e5e5', borderRadius: 10, marginBottom: 12, fontSize: 15, boxSizing: 'border-box' }} />
        <button disabled={busy === 'pw'} onClick={changePw} style={{ background: '#111', color: '#fff', border: 'none', borderRadius: 10, padding: '10px 14px', fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 40, opacity: busy === 'pw' ? 0.6 : 1 }}>Update password</button>
      </div>
      <TwoStepSettings onToast={onToast} />
      <div style={{ background: '#fff', border: '1px solid #eee', borderRadius: 14, padding: 16 }}>
        <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Signed-in devices</div>
        <div style={{ fontSize: 13, color: '#666', marginBottom: 12 }}>Sessions expire after 30 days of inactivity.</div>
        {sessions.length === 0 && <div style={{ color: '#6b6b6b', fontSize: 14 }}>No active sessions.</div>}
        {sessions.map(s => (
          <div key={s.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '10px 0', borderTop: '1px solid #f0f0f0', flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 180 }}>
              <div style={{ fontSize: 14, fontWeight: 600 }}>{s.current ? 'This device' : (s.user_agent || 'Unknown device').slice(0, 80)}</div>
              <div style={{ fontSize: 12, color: '#6b6b6b' }}>Last active {ago(s.last_seen_at)}{s.ip ? ' · ' + s.ip : ''}</div>
            </div>
            <button disabled={!!busy} onClick={() => revoke(s.id, s.current)} style={{ background: 'none', border: '1px solid #ddd', borderRadius: 8, padding: '8px 12px', fontSize: 13, cursor: 'pointer', minHeight: 36 }}>{s.current ? 'Sign out' : 'Revoke'}</button>
          </div>
        ))}
        <button disabled={!!busy} onClick={logoutAll} style={{ marginTop: 14, width: '100%', background: '#fff', color: '#a11', border: '1px solid #f0c0c0', borderRadius: 10, padding: '12px 14px', fontSize: 14, fontWeight: 600, cursor: 'pointer', minHeight: 44 }}>Sign out everywhere</button>
      </div>
      <DeleteAccount api={api} onToast={onToast} onLoggedOut={onLoggedOut} go={go} />
    </div>
  )
}
