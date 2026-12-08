// Two-step sign-in (authenticator app + backup codes): sign-in code step, Account > Security section, admin setup notice.
import { useEffect, useState } from 'react'
import { apiFetch, authHeaders } from './lib.jsx'
import QrCode from './QrCode74.jsx'

const card = { background: '#fff', border: '1px solid #eee', borderRadius: 14, padding: 16, marginBottom: 16 }
const input = { width: '100%', padding: '14px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16, boxSizing: 'border-box' }
const btn = { width: '100%', padding: '14px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 15, fontWeight: 600, cursor: 'pointer', minHeight: 44 }
const ghost = { background: 'none', border: '1px solid #ddd', borderRadius: 10, padding: '10px 14px', fontSize: 14, cursor: 'pointer', minHeight: 44 }

/** Second step of sign-in. onDone receives the same payload as /api/login (token + user). */
export function TwoStepLoginModal({ challenge, onDone, onCancel }) {
  const [code, setCode] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [useBackup, setUseBackup] = useState(false)
  const submit = async (e) => {
    e && e.preventDefault()
    setErr(''); setBusy(true)
    try {
      const res = await apiFetch('/api/login/two-step', { method: 'POST', auth: false, json: true, body: JSON.stringify({ challenge, code }) })
      const d = await res.json()
      if (d.error) { setErr(d.error); if (d.expired) setTimeout(onCancel, 1800) }
      else onDone(d)
    } catch { setErr('Network error. Try again.') }
    setBusy(false)
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 320, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onClick={onCancel}>
      <form role="dialog" aria-modal="true" aria-labelledby="ts-title" onSubmit={submit} onClick={e => e.stopPropagation()} style={{ background: '#fff', borderRadius: 20, maxWidth: 380, width: '100%', padding: 28 }}>
        <div id="ts-title" style={{ fontSize: 22, fontWeight: 700, marginBottom: 6 }}>Enter your code</div>
        <div style={{ fontSize: 14, color: '#6b6b6b', marginBottom: 16 }}>{useBackup ? 'Type one of your backup codes. Each one works once.' : 'Open your authenticator app and type the 6-digit code for Lot-ly.'}</div>
        <input autoFocus value={code} onChange={e => setCode(e.target.value)} aria-label={useBackup ? 'Backup code' : '6-digit code'} placeholder={useBackup ? 'xxxxx-xxxxx' : '123456'}
          inputMode={useBackup ? 'text' : 'numeric'} autoComplete="one-time-code" maxLength={useBackup ? 11 : 7} style={{ ...input, marginBottom: 12, letterSpacing: useBackup ? 1 : 4 }} />
        {err && <div role="alert" style={{ color: '#A33B24', fontSize: 13, marginBottom: 12 }}>{err}</div>}
        <button type="submit" disabled={busy || !code.trim()} style={{ ...btn, opacity: busy ? 0.6 : 1, marginBottom: 10 }}>{busy ? 'Checking…' : 'Sign in'}</button>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
          <button type="button" onClick={() => { setUseBackup(!useBackup); setCode(''); setErr('') }} style={{ background: 'none', border: 'none', fontSize: 13, color: '#5C4A3A', textDecoration: 'underline', cursor: 'pointer', padding: '12px 0' }}>{useBackup ? 'Use the app code' : 'Use a backup code'}</button>
          <button type="button" onClick={onCancel} style={{ background: 'none', border: 'none', fontSize: 13, color: '#5C4A3A', cursor: 'pointer', padding: '12px 0' }}>Cancel</button>
        </div>
      </form>
    </div>
  )
}

function BackupCodes({ codes }) {
  const text = codes.join('\n')
  return (
    <div style={{ background: '#FBF6EE', border: '1px solid #E0CDB6', borderRadius: 12, padding: 14, marginTop: 12 }}>
      <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6 }}>Save your backup codes</div>
      <div style={{ fontSize: 13, color: '#5C4A3A', marginBottom: 10 }}>If you lose your phone, each code signs you in once. Keep them somewhere safe. You won't see them again.</div>
      <pre data-testid="backup-codes" style={{ fontFamily: 'ui-monospace, monospace', fontSize: 15, lineHeight: 1.7, margin: '0 0 10px', columns: 2 }}>{text}</pre>
      <button type="button" style={ghost} onClick={() => { try { navigator.clipboard.writeText(text) } catch { /* ignore */ } }}>Copy codes</button>
    </div>
  )
}

/** Account > Security: turn two-step sign-in on or off, and make new backup codes. */
export function TwoStepSettings({ onToast, onChanged }) {
  const [st, setSt] = useState(null)
  const [stage, setStage] = useState('idle') // idle | password | scan | disable | regen
  const [pw, setPw] = useState('')
  const [code, setCode] = useState('')
  const [setup, setSetup] = useState(null)
  const [codes, setCodes] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => apiFetch('/api/auth/two-step', { headers: authHeaders() }).then(r => r.json()).then(d => { if (!d.error) setSt(d) }).catch(() => {})
  useEffect(() => { load() }, [])
  const post = async (path, body) => {
    setErr(''); setBusy(true)
    try {
      const d = await (await apiFetch(path, { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body || {}) })).json()
      setBusy(false)
      if (d.error) { setErr(d.error); return null }
      return d
    } catch { setBusy(false); setErr('Network error. Try again.'); return null }
  }
  const reset = () => { setStage('idle'); setPw(''); setCode(''); setSetup(null); setErr('') }
  if (!st) return <div style={card}><div style={{ fontSize: 16, fontWeight: 700 }}>Two-step sign-in</div><div style={{ color: '#6b6b6b', fontSize: 14, marginTop: 6 }}>Loading…</div></div>
  return (
    <div style={card} id="two-step">
      <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Two-step sign-in {st.enabled ? <span style={{ fontSize: 12, fontWeight: 600, color: '#1a7a36', background: '#e6f6ea', borderRadius: 999, padding: '2px 8px', marginLeft: 6 }}>On</span> : null}</div>
      <div style={{ fontSize: 13, color: '#666', marginBottom: 12 }}>
        {st.enabled
          ? `When you sign in, we ask for a code from your authenticator app. ${st.backup_codes_left} backup code${st.backup_codes_left === 1 ? '' : 's'} left.`
          : 'Add a code from an authenticator app (like Google Authenticator, 1Password or Authy) when you sign in, so a stolen password isn\u2019t enough.'}
      </div>
      {st.admin_required && !st.enabled && <div role="status" style={{ background: '#FFF4E5', color: '#7A4B00', borderRadius: 10, padding: '10px 12px', fontSize: 13, marginBottom: 12 }}>Admin tools need two-step sign-in. Turn it on here to use them.</div>}
      {codes && <BackupCodes codes={codes} />}
      {!st.available && <div style={{ fontSize: 13, color: '#6b6b6b' }}>Two-step sign-in isn't available right now.</div>}
      {st.available && !st.enabled && stage === 'idle' && <button style={btn} onClick={() => { setCodes(null); setStage('password') }}>Turn on two-step sign-in</button>}
      {stage === 'password' && (
        <form onSubmit={async (e) => { e.preventDefault(); const d = await post('/api/auth/two-step/setup', { password: pw }); if (d) { setSetup(d); setPw(''); setStage('scan') } }}>
          <label style={{ fontSize: 13, fontWeight: 600 }}>Confirm your password
            <input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="current-password" style={{ ...input, marginTop: 6, marginBottom: 10 }} />
          </label>
          {err && <div role="alert" style={{ color: '#A33B24', fontSize: 13, marginBottom: 10 }}>{err}</div>}
          <div style={{ display: 'flex', gap: 8 }}><button type="submit" disabled={busy || !pw} style={{ ...btn, width: 'auto', padding: '12px 18px' }}>Continue</button><button type="button" style={ghost} onClick={reset}>Cancel</button></div>
        </form>
      )}
      {stage === 'scan' && setup && (
        <form onSubmit={async (e) => { e.preventDefault(); const d = await post('/api/auth/two-step/enable', { code }); if (d) { setCodes(d.backup_codes); reset(); load(); onToast && onToast('Two-step sign-in is on'); onChanged && onChanged() } }}>
          <ol style={{ fontSize: 14, lineHeight: 1.6, paddingLeft: 18, margin: '0 0 10px' }}>
            <li>In your authenticator app, add an account and scan this code.<QrCode value={setup.otpauth_url} label="Two-step setup code. Scan it with your authenticator app." /></li>
            <li>On this phone, you can <a href={setup.otpauth_url} style={{ color: '#8B3410' }}>open it in your app</a>. Or type this key: <code data-testid="totp-secret" style={{ fontSize: 15, background: '#F3E6D4', padding: '2px 6px', borderRadius: 6, wordBreak: 'break-all' }}>{setup.secret.replace(/(.{4})/g, '$1 ').trim()}</code></li>
            <li>Enter the 6-digit code the app shows.</li>
          </ol>
          <input value={code} onChange={e => setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={7} aria-label="6-digit code" placeholder="123456" style={{ ...input, marginBottom: 10, letterSpacing: 4 }} />
          {err && <div role="alert" style={{ color: '#A33B24', fontSize: 13, marginBottom: 10 }}>{err}</div>}
          <div style={{ display: 'flex', gap: 8 }}><button type="submit" disabled={busy || !code.trim()} style={{ ...btn, width: 'auto', padding: '12px 18px' }}>Turn on</button><button type="button" style={ghost} onClick={reset}>Cancel</button></div>
        </form>
      )}
      {st.enabled && stage === 'idle' && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button style={ghost} onClick={() => { setCodes(null); setStage('regen') }}>New backup codes</button>
          {!st.admin_required && <button style={{ ...ghost, color: '#a11', borderColor: '#f0c0c0' }} onClick={() => { setCodes(null); setStage('disable') }}>Turn off</button>}
        </div>
      )}
      {(stage === 'regen' || stage === 'disable') && (
        <form onSubmit={async (e) => {
          e.preventDefault()
          if (stage === 'regen') { const d = await post('/api/auth/two-step/backup-codes', { code }); if (d) { setCodes(d.backup_codes); reset(); load() } }
          else { const d = await post('/api/auth/two-step/disable', { password: pw, code }); if (d) { reset(); load(); onToast && onToast('Two-step sign-in is off'); onChanged && onChanged() } }
        }}>
          {stage === 'disable' && <label style={{ fontSize: 13, fontWeight: 600 }}>Password<input type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="current-password" style={{ ...input, marginTop: 6, marginBottom: 10 }} /></label>}
          <label style={{ fontSize: 13, fontWeight: 600 }}>Code from your app (or a backup code)<input value={code} onChange={e => setCode(e.target.value)} autoComplete="one-time-code" style={{ ...input, marginTop: 6, marginBottom: 10 }} /></label>
          {err && <div role="alert" style={{ color: '#A33B24', fontSize: 13, marginBottom: 10 }}>{err}</div>}
          <div style={{ display: 'flex', gap: 8 }}><button type="submit" disabled={busy || !code.trim()} style={{ ...btn, width: 'auto', padding: '12px 18px' }}>{stage === 'regen' ? 'Make new codes' : 'Turn off'}</button><button type="button" style={ghost} onClick={reset}>Cancel</button></div>
        </form>
      )}
    </div>
  )
}

/** Shown in place of admin tools until this session has passed two-step sign-in. */
export function AdminTwoStepNotice({ go }) {
  return (
    <div role="status" style={{ ...card, background: '#FFF4E5', borderColor: '#F3D3A3' }}>
      <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>Set up two-step sign-in</div>
      <div style={{ fontSize: 14, color: '#5C4A3A', marginBottom: 12 }}>Admin tools need two-step sign-in. Turn it on in Account &gt; Security, then come back here. If it's already on, sign out and sign in again with your code.</div>
      <button style={{ ...btn, width: 'auto', padding: '12px 18px' }} onClick={() => { if (go) go('/account/security'); else window.location.href = '/account/security' }}>Go to Security</button>
    </div>
  )
}

const ago = (t, now) => { if (!t) return 'never'; const s = Math.max(0, now - t); return s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago` }
const when = (t) => t ? new Date(t * 1000).toLocaleString() : '—'

/** Admin > Health: error counts by route, last errors, cron last runs, self-check uptime and alert state. */
export function HealthAdmin() {
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const load = () => apiFetch('/api/admin/health', { headers: authHeaders() }).then(r => r.json()).then(x => { if (x.error) setErr(x.error); else { setErr(''); setD(x) } }).catch(() => setErr('Could not load health'))
  useEffect(() => { load() }, [])
  const checkNow = async () => { setBusy(true); try { await apiFetch('/api/admin/health/check', { method: 'POST', headers: authHeaders(true), body: '{}' }) } catch { /* ignore */ } setBusy(false); load() }
  if (err) return <div style={{ color: '#b42318', fontSize: 14 }}>{err}</div>
  if (!d) return <div style={{ color: '#6b6b6b', fontSize: 14 }}>Loading…</div>
  const row = { display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '6px 0', borderTop: '1px solid #f3f3f3' }
  const up = Object.fromEntries((d.checks.uptime_7d || []).map(r => [r.check_name, r.n ? (100 * r.ok / r.n) : null]))
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 10, marginBottom: 12 }}>
        {[['Errors, last hour', d.errors.last_hour], ['Errors, last 24 h', d.errors.last_24h], ['Open alerts', (d.alerts || []).filter(a => a.state !== 'ok').length]].map(([k, v]) => (
          <div key={k} style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12 }}><div style={{ fontSize: 11, color: '#6b6b6b' }}>{k}</div><div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>{v}</div></div>
        ))}
      </div>
      <div style={card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>Self-check (every 5 minutes)</div>
          <button style={ghost} disabled={busy} onClick={checkNow}>{busy ? 'Checking…' : 'Check now'}</button>
        </div>
        {(d.checks.latest || []).length === 0 && <div style={{ fontSize: 13, color: '#6b6b6b' }}>No checks yet.</div>}
        {(d.checks.latest || []).map(c => (
          <div key={c.check_name} style={row}>
            <span><b style={{ color: c.ok ? '#1a7a36' : '#b42318' }}>{c.ok ? 'OK' : 'Failing'}</b> · {c.check_name}{c.detail ? ' · ' + c.detail : ''}</span>
            <span style={{ color: '#6b6b6b' }}>{c.ms} ms · {ago(c.at, d.now)} · 7-day {up[c.check_name] == null ? '—' : up[c.check_name].toFixed(1) + '%'}</span>
          </div>
        ))}
        <div style={{ fontSize: 12, color: '#6b6b6b', marginTop: 8 }}>Alerts go to {d.alert_to} after 2 failed checks in a row, at most once every 6 hours per problem, plus a note when it recovers.</div>
      </div>
      <div style={card}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>Scheduled jobs</div>
        {(d.crons || []).length === 0 && <div style={{ fontSize: 13, color: '#6b6b6b' }}>No runs recorded yet.</div>}
        {(d.crons || []).map(c => (
          <div key={c.job} style={row}><span>{c.job}{c.last_error && c.last_error_at >= (c.last_ok_at || 0) ? <span style={{ color: '#b42318' }}> · last error: {c.last_error}</span> : null}</span><span style={{ color: '#6b6b6b' }}>{ago(c.last_run_at, d.now)} · {c.last_ms} ms</span></div>
        ))}
      </div>
      <div style={card}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>Errors by route (7 days)</div>
        {(d.errors.by_route || []).length === 0 && <div style={{ fontSize: 13, color: '#6b6b6b' }}>No errors.</div>}
        {(d.errors.by_route || []).map((r, i) => <div key={i} style={row}><span>{r.method} {r.route} · {r.status}</span><span style={{ color: '#6b6b6b' }}>{r.n} · last {ago(r.last_at, d.now)}</span></div>)}
      </div>
      <div style={card}>
        <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>Latest errors</div>
        {(d.errors.recent || []).length === 0 && <div style={{ fontSize: 13, color: '#6b6b6b' }}>No errors.</div>}
        {(d.errors.recent || []).map((r, i) => <div key={i} style={{ ...row, display: 'block' }}><div>{when(r.at)} · {r.method} {r.route} · {r.status}</div><div style={{ color: '#6b6b6b', wordBreak: 'break-word' }}>{(r.message || '').slice(0, 220)}</div></div>)}
      </div>
      {(d.alerts || []).length > 0 && (
        <div style={card}>
          <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>Alert history</div>
          {d.alerts.map(a => <div key={a.issue} style={row}><span>{a.issue} · {a.state}{a.detail ? ' · ' + a.detail : ''}</span><span style={{ color: '#6b6b6b' }}>{a.alert_count} alert{a.alert_count === 1 ? '' : 's'} · last {a.last_alert_at ? ago(a.last_alert_at, d.now) : 'never'}</span></div>)}
        </div>
      )}
    </div>
  )
}
