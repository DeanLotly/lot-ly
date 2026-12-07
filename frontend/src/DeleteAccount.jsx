import { useState } from 'react'

// "Delete my account" (Account → Security). Apple requires deleting an account from inside the app.
// Plain steps: say what happens, say what to finish first if something is open, then ask for the password and the word DELETE.
// The API (POST /api/me/delete, api/src/delete-account.js) repeats every check, so this screen is only the front door.
const card = { background: '#fff', border: '1px solid #eee', borderRadius: 14, padding: 16, marginTop: 14 }
const field = { width: '100%', padding: 12, border: '1px solid #e5e5e5', borderRadius: 10, marginBottom: 8, fontSize: 16, boxSizing: 'border-box' }
const danger = { background: '#a11', color: '#fff', border: 'none', borderRadius: 10, padding: '12px 14px', fontSize: 15, fontWeight: 700, cursor: 'pointer', minHeight: 44, width: '100%' }

export function DeleteAccount({ api, onToast, onLoggedOut, go }) {
  const [step, setStep] = useState('closed') // closed | checking | blocked | confirm | working
  const [blockers, setBlockers] = useState([])
  const [password, setPassword] = useState('')
  const [word, setWord] = useState('')
  const [err, setErr] = useState('')

  const open = async () => {
    setErr(''); setStep('checking')
    try {
      const d = await (await api('/api/me/delete-check')).json()
      if (d.error) { setErr(d.error); setStep('closed'); return }
      setBlockers(d.blockers || [])
      setStep(d.can_delete ? 'confirm' : 'blocked')
    } catch { setErr('Network error. Please try again.'); setStep('closed') }
  }
  const close = () => { setStep('closed'); setPassword(''); setWord(''); setErr('') }
  const ready = word.trim() === 'DELETE' && password.length > 0
  const submit = async (e) => {
    e.preventDefault()
    if (!ready) return
    setErr(''); setStep('working')
    try {
      const res = await api('/api/me/delete', { method: 'POST', json: true, body: JSON.stringify({ confirm: word.trim(), password }) })
      const d = await res.json().catch(() => ({}))
      if (d.ok) { onToast && onToast('Your account has been deleted.'); onLoggedOut && onLoggedOut(); return }
      if (d.blockers && d.blockers.length) { setBlockers(d.blockers); setStep('blocked'); return }
      setErr(d.error || 'Something went wrong. Please try again.'); setStep('confirm')
    } catch { setErr('Network error. Please try again.'); setStep('confirm') }
  }
  const link = (b) => (b.link ? <a href={b.link} onClick={(e) => { if (go) { e.preventDefault(); go(b.link) } }} style={{ color: '#8B3410', fontWeight: 700, marginLeft: 6 }}>Open</a> : null)

  return (
    <div style={card} id="delete-account">
      <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>Delete my account</div>
      {step === 'closed' || step === 'checking' ? (
        <>
          <div style={{ fontSize: 13, color: '#666', marginBottom: 12, lineHeight: 1.5 }}>This removes your profile and ends your listings. It can't be undone.</div>
          {err ? <div role="alert" style={{ color: '#c00', fontSize: 13, marginBottom: 8 }}>{err}</div> : null}
          <button type="button" disabled={step === 'checking'} onClick={open} style={{ ...danger, background: '#fff', color: '#a11', border: '1px solid #f0c0c0' }}>{step === 'checking' ? 'Checking…' : 'Delete my account'}</button>
        </>
      ) : null}
      {step === 'blocked' ? (
        <>
          <div style={{ fontSize: 14, lineHeight: 1.5, marginBottom: 8 }}>You can't delete your account yet. Please finish these first:</div>
          <ul style={{ margin: '0 0 12px', paddingLeft: 20, fontSize: 14, lineHeight: 1.5 }}>
            {blockers.map((b) => <li key={b.code} style={{ marginBottom: 6 }}>{b.text}{link(b)}</li>)}
          </ul>
          <button type="button" onClick={close} style={{ background: 'none', border: '1px solid #ddd', borderRadius: 10, padding: '10px 14px', fontSize: 14, cursor: 'pointer', minHeight: 44 }}>Okay</button>
        </>
      ) : null}
      {(step === 'confirm' || step === 'working') ? (
        <form onSubmit={submit}>
          <div style={{ fontSize: 14, lineHeight: 1.5, marginBottom: 6 }}>Here's what happens when you delete your account:</div>
          <ul style={{ margin: '0 0 12px', paddingLeft: 20, fontSize: 14, lineHeight: 1.55, color: '#333' }}>
            <li>Your name, email, photo, bio and saved addresses are removed.</li>
            <li>Your active listings end, and your drafts are deleted.</li>
            <li>Your favorites, follows and saved searches are deleted, and you're signed out everywhere.</li>
            <li>Past orders, claims and payments stay on record for the other person. They'll show you as "Deleted member".</li>
            <li>You can't undo this or get your account back.</li>
          </ul>
          <label style={{ display: 'block', fontSize: 13, color: '#555', marginBottom: 4 }} htmlFor="del-pw">Your password</label>
          <input id="del-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={field} />
          <label style={{ display: 'block', fontSize: 13, color: '#555', marginBottom: 4 }} htmlFor="del-word">Type DELETE to confirm</label>
          <input id="del-word" type="text" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} value={word} onChange={(e) => setWord(e.target.value)} style={{ ...field, marginBottom: 12 }} />
          {err ? <div role="alert" style={{ color: '#c00', fontSize: 13, marginBottom: 8 }}>{err}</div> : null}
          <button type="submit" disabled={!ready || step === 'working'} style={{ ...danger, opacity: ready && step !== 'working' ? 1 : 0.5 }}>{step === 'working' ? 'Deleting…' : 'Permanently delete my account'}</button>
          <button type="button" onClick={close} disabled={step === 'working'} style={{ marginTop: 8, width: '100%', background: 'none', border: '1px solid #ddd', borderRadius: 10, padding: '10px 14px', fontSize: 14, cursor: 'pointer', minHeight: 44 }}>Keep my account</button>
        </form>
      ) : null}
    </div>
  )
}
