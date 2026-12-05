import { useEffect, useState } from 'react'
import { apiFetch, authHeaders, getToken } from './lib.jsx'

const box = { maxWidth: 520, margin: '24px auto', background: '#fff', border: '1px solid #eee', borderRadius: 16, padding: '24px 22px', lineHeight: 1.5, color: '#222' }
const btn = { padding: '12px 18px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 14, fontWeight: 600, cursor: 'pointer' }

// Where Stripe sends sellers after Connect Express onboarding: /payouts/return (finished or paused) and
// /payouts/refresh (the one-time link expired or was opened twice, so we mint a new one).
export function PayoutsPage({ kind, onGo }) {
  const [state, setState] = useState({ loading: true })
  useEffect(() => {
    let on = true
    if (!getToken()) { setState({ signedOut: true }); return undefined }
    ;(async () => {
      try {
        if (kind === 'refresh') {
          const d = await (await apiFetch('/api/stripe/connect/onboard', { method: 'POST', headers: authHeaders(true), body: '{}' })).json()
          if (d.url) { window.location.assign(d.url); return }
          if (on) setState({ error: d.error || 'We could not reopen payout setup.' })
        } else {
          const d = await (await apiFetch('/api/stripe/connect/status?refresh=1', { headers: authHeaders() })).json()
          if (on) setState(d.error ? { error: d.error } : { payouts: d.payouts })
        }
      } catch { if (on) setState({ error: 'Something went wrong. Please try again.' }) }
    })()
    return () => { on = false }
  }, [kind])

  const retry = async () => {
    setState({ loading: true })
    const d = await (await apiFetch('/api/stripe/connect/onboard', { method: 'POST', headers: authHeaders(true), body: '{}' })).json().catch(() => ({}))
    if (d.url) { window.location.assign(d.url); return }
    setState({ error: d.error || 'We could not reopen payout setup.' })
  }
  const wallet = (e) => { if (e) e.preventDefault(); onGo('/account/wallet') }
  const p = state.payouts
  return (
    <div style={box}>
      <h1 style={{ fontSize: 22, fontWeight: 800, margin: '0 0 10px' }}>Payout setup</h1>
      {state.loading && <div style={{ color: '#666' }}>{kind === 'refresh' ? 'Reopening payout setup…' : 'Checking your payout account…'}</div>}
      {state.signedOut && <div>Sign in to finish setting up payouts.</div>}
      {state.error && (
        <>
          <div style={{ color: '#b42318', marginBottom: 12 }}>{state.error}</div>
          <button type="button" style={btn} onClick={retry}>Try again</button>
        </>
      )}
      {p && p.status === 'ready' && <div style={{ marginBottom: 14 }}><strong style={{ color: '#1b6b45' }}>You're all set.</strong> Confirmed sales will be sent to your bank through Stripe.</div>}
      {p && p.status !== 'ready' && (
        <>
          <div style={{ marginBottom: 14 }}>{p.status === 'restricted' ? 'Stripe paused payouts on your account until some information is fixed.' : 'Your payout setup isn\'t finished yet. Your earnings are held safely until it is.'}</div>
          <button type="button" style={btn} onClick={retry}>Continue setup</button>
        </>
      )}
      {(p || state.error || state.signedOut) && <div style={{ marginTop: 16 }}><a href="/account/wallet" onClick={wallet} style={{ color: '#111', fontWeight: 600 }}>Back to Wallet</a></div>}
    </div>
  )
}
