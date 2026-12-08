// /copyright: how to send a takedown notice or a counter-notice, the form (members and the public), and the repeat-infringer policy.
// Plus the admin queue for copyright notices.
import { useEffect, useState } from 'react'
import { apiFetch, authHeaders, usePublicConfig } from './lib.jsx'
import TurnstileBox from './Turnstile.jsx'
import {
  DMCA_AGENT, dmcaAgentRegistered, STRIKE_LIMIT, STRIKE_WINDOW_DAYS,
  COUNTER_CONSENT_TEXT, COUNTER_MISTAKE_TEXT, TAKEDOWN_GOOD_FAITH_TEXT, TAKEDOWN_ACCURATE_TEXT,
} from '../../shared/dmca.js'

const ink = '#3F2A1D'
const muted = '#8A7460'
const line = '#E6D4BE'
const cream = '#F6EFE3'
const pine = '#3F6B4A'
const rust = '#A33B24'

const wrap = { maxWidth: 720, margin: '0 auto 24px', background: '#fff', border: '1px solid #eee', borderRadius: 16, padding: '22px 20px 28px', lineHeight: 1.55, color: '#222', fontSize: 15 }
const h1 = { fontSize: 26, fontWeight: 800, letterSpacing: '-0.4px', margin: '0 0 8px', textAlign: 'center' }
const h2 = { fontSize: 18, fontWeight: 700, margin: '24px 0 8px' }
const p = { margin: '0 0 12px' }
const input = { width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 10, border: `1px solid ${line}`, fontSize: 16, color: ink, background: '#fff', marginTop: 4 }
const label = { display: 'block', fontSize: 14, color: ink, fontWeight: 600, marginTop: 12 }
const btnDark = { padding: '12px 18px', minHeight: 44, borderRadius: 10, border: `1px solid ${ink}`, background: ink, color: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer' }
const btnLight = { padding: '10px 14px', minHeight: 40, borderRadius: 10, border: `1px solid ${line}`, background: '#fff', color: ink, fontSize: 14, fontWeight: 600, cursor: 'pointer' }
const day = (ts) => ts ? new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''

function AgentBlock() {
  const ok = dmcaAgentRegistered()
  return (
    <div style={{ background: cream, border: `1px solid ${line}`, borderRadius: 12, padding: '12px 14px', fontSize: 14 }}>
      <strong>Designated copyright agent:</strong>{' '}
      {ok ? <>{DMCA_AGENT.name} · Copyright Office registration {DMCA_AGENT.registrationNumber}{DMCA_AGENT.address ? ' · ' + DMCA_AGENT.address : ''}{DMCA_AGENT.email ? ' · ' + DMCA_AGENT.email : ''}</>
        : <>pending registration. Until it is filed, use the form below. We store every notice and review it.</>}
    </div>
  )
}

function TakedownForm({ user }) {
  const cfg = usePublicConfig()
  const tsKey = (cfg && cfg.turnstile_site_key) || ''
  const [f, setF] = useState({ claimant_name: user ? (user.name || '') : '', claimant_company: '', claimant_address: '', claimant_phone: '', claimant_email: user ? (user.email || '') : '', work: '', material: '', good_faith: false, accurate_authorized: false, signature: '' })
  const [tok, setTok] = useState('')
  const [nonce, setNonce] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const send = async () => {
    setBusy(true); setErr('')
    try {
      const res = await apiFetch('/api/dmca/notice', { method: 'POST', json: true, auth: !!user, headers: user ? authHeaders(true) : undefined, body: JSON.stringify({ ...f, ...(tsKey && !user ? { turnstile_token: tok } : {}) }) })
      const d = await res.json()
      if (d.error) { setErr(d.error); setNonce(n => n + 1); setBusy(false); return }
      setDone(d.message || 'We received your notice.')
    } catch (_e) { setErr('Could not send. Try again.') }
    setBusy(false)
  }
  if (done) return <div role="status" style={{ background: '#EEF5EF', border: `1px solid #BCD6C0`, borderRadius: 12, padding: 14, color: pine, fontWeight: 600 }}>{done} Keep your name and contact details handy. We may need to follow up.</div>
  const F = (k, lab, extra = {}) => (<><label style={label} htmlFor={'dm-' + k}>{lab}</label>
    {extra.area ? <textarea id={'dm-' + k} style={{ ...input, resize: 'vertical' }} rows={extra.rows || 3} value={f[k]} onChange={set(k)} maxLength={extra.max || 2500} /> : <input id={'dm-' + k} style={input} value={f[k]} onChange={set(k)} autoComplete={extra.auto} inputMode={extra.mode} />}</>)
  return (
    <div id="notice-form">
      {F('claimant_name', 'Your full name', { auto: 'name' })}
      {F('claimant_company', 'Company or rights holder you act for (if any)')}
      {F('claimant_address', 'Mailing address', { auto: 'street-address' })}
      {F('claimant_phone', 'Phone (optional)', { auto: 'tel', mode: 'tel' })}
      {F('claimant_email', 'Email address', { auto: 'email', mode: 'email' })}
      {F('work', 'The copyrighted work you say was copied', { area: true, rows: 3, max: 1500 })}
      {F('material', 'Where it is on Lot-ly. Paste the link to each listing (they look like lot-ly.com/item/…), one per line', { area: true, rows: 4 })}
      <label style={{ ...label, display: 'flex', gap: 10, alignItems: 'flex-start', fontWeight: 400 }}><input type="checkbox" checked={f.good_faith} onChange={set('good_faith')} style={{ width: 20, height: 20, flex: '0 0 20px' }} />{TAKEDOWN_GOOD_FAITH_TEXT}</label>
      <label style={{ ...label, display: 'flex', gap: 10, alignItems: 'flex-start', fontWeight: 400 }}><input type="checkbox" checked={f.accurate_authorized} onChange={set('accurate_authorized')} style={{ width: 20, height: 20, flex: '0 0 20px' }} />{TAKEDOWN_ACCURATE_TEXT}</label>
      {F('signature', 'Type your full name as your electronic signature')}
      {!user && tsKey && <div style={{ marginTop: 12 }}><TurnstileBox siteKey={tsKey} onToken={setTok} resetKey={nonce} /></div>}
      {err && <div role="alert" style={{ color: rust, fontSize: 14, marginTop: 10 }}>{err}</div>}
      <div style={{ textAlign: 'center', marginTop: 16 }}><button type="button" disabled={busy} style={btnDark} onClick={send}>{busy ? 'Sending…' : 'Send copyright notice'}</button></div>
    </div>
  )
}

function CounterForm({ item, user, onDone }) {
  const [f, setF] = useState({ name: user.name || '', address: '', phone: '', email: user.email || '', statement: '', mistake: false, consent: false, signature: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k) => (e) => setF(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const send = async () => {
    setBusy(true); setErr('')
    try {
      const d = await (await apiFetch('/api/dmca/counter', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ ...f, item_id: item.item_id }) })).json()
      if (d.error) { setErr(d.error); setBusy(false); return }
      onDone()
    } catch (_e) { setErr('Could not send. Try again.') }
    setBusy(false)
  }
  return (
    <div style={{ background: cream, borderRadius: 12, padding: 14, marginTop: 10 }}>
      <label style={label} htmlFor={'cn-name-' + item.item_id}>Your full name</label>
      <input id={'cn-name-' + item.item_id} style={input} value={f.name} onChange={set('name')} autoComplete="name" />
      <label style={label} htmlFor={'cn-addr-' + item.item_id}>Mailing address</label>
      <input id={'cn-addr-' + item.item_id} style={input} value={f.address} onChange={set('address')} autoComplete="street-address" />
      <label style={label} htmlFor={'cn-phone-' + item.item_id}>Phone</label>
      <input id={'cn-phone-' + item.item_id} style={input} value={f.phone} onChange={set('phone')} inputMode="tel" autoComplete="tel" />
      <label style={label} htmlFor={'cn-st-' + item.item_id}>Why do you think it was removed by mistake? (optional)</label>
      <textarea id={'cn-st-' + item.item_id} style={{ ...input, resize: 'vertical' }} rows={3} maxLength={1500} value={f.statement} onChange={set('statement')} />
      <label style={{ ...label, display: 'flex', gap: 10, alignItems: 'flex-start', fontWeight: 400 }}><input type="checkbox" checked={f.mistake} onChange={set('mistake')} style={{ width: 20, height: 20, flex: '0 0 20px' }} />{COUNTER_MISTAKE_TEXT}</label>
      <label style={{ ...label, display: 'flex', gap: 10, alignItems: 'flex-start', fontWeight: 400 }}><input type="checkbox" checked={f.consent} onChange={set('consent')} style={{ width: 20, height: 20, flex: '0 0 20px' }} />{COUNTER_CONSENT_TEXT}</label>
      <label style={label} htmlFor={'cn-sig-' + item.item_id}>Type your full name as your electronic signature</label>
      <input id={'cn-sig-' + item.item_id} style={input} value={f.signature} onChange={set('signature')} />
      {err && <div role="alert" style={{ color: rust, fontSize: 14, marginTop: 8 }}>{err}</div>}
      <button type="button" disabled={busy} style={{ ...btnDark, marginTop: 12 }} onClick={send}>{busy ? 'Sending…' : 'Send counter-notice'}</button>
    </div>
  )
}

function MyNotices({ user }) {
  const [d, setD] = useState(null)
  const [open, setOpen] = useState('')
  const load = () => apiFetch('/api/dmca/mine', { headers: authHeaders() }).then(r => r.json()).then(x => setD(x.error ? null : x)).catch(() => setD(null))
  useEffect(() => { load() }, [user && user.id])
  if (!d || !d.items || !d.items.length) return null
  return (
    <>
      <h2 style={h2}>Notices about your listings</h2>
      <p style={p}>You have {d.strikes} of {d.strike_limit} copyright strikes. They expire after two years, and a strike is removed if the listing is put back.</p>
      {d.items.map(i => (
        <div key={i.item_id} style={{ border: `1px solid ${line}`, borderRadius: 12, padding: 12, marginBottom: 10 }}>
          <div style={{ fontWeight: 700 }}>{i.title}</div>
          <div style={{ fontSize: 14, color: '#5C4A3A' }}>
            {i.status === 'restored' ? `Put back on ${day(i.restored_at)}.` : `Removed on ${day(i.removed_at)} after a notice from ${i.claimant}.`}
            {i.counter && i.status === 'removed' ? ` Your counter-notice is in. It can be put back between ${day(i.counter.restore_after)} and ${day(i.counter.restore_by)} unless the sender goes to court.` : ''}
          </div>
          {i.status === 'removed' && !i.counter && (open === i.item_id
            ? <CounterForm item={i} user={user} onDone={() => { setOpen(''); load() }} />
            : <button type="button" style={{ ...btnLight, marginTop: 8 }} onClick={() => setOpen(i.item_id)}>Send a counter-notice</button>)}
        </div>
      ))}
    </>
  )
}

export function CopyrightPage({ user, go }) {
  const A = ({ href, children }) => <a href={href} onClick={(e) => { e.preventDefault(); go(href) }} style={{ color: '#111', fontWeight: 600 }}>{children}</a>
  return (
    <article style={wrap}>
      <h1 style={h1}>Copyright</h1>
      <p style={{ ...p, textAlign: 'center', color: '#555' }}>Lot-ly respects the rights of creators. Here is how to report a listing that uses your work, and what happens next.</p>
      <AgentBlock />
      <MyNotices user={user} />
      <h2 style={h2}>If a listing uses your copyrighted work</h2>
      <p style={p}>Send us a notice. Under the Digital Millennium Copyright Act (17 U.S.C. § 512), a notice needs:</p>
      <ol style={{ margin: '0 0 12px', paddingLeft: 22 }}>
        <li>Your name, mailing address and email, and a signature (typing your name is fine).</li>
        <li>What the copyrighted work is.</li>
        <li>Where the material is on Lot-ly: the link to each listing.</li>
        <li>A statement that you believe in good faith the use isn’t authorized by the owner, its agent, or the law.</li>
        <li>A statement that the notice is accurate and, under penalty of perjury, that you are the owner or authorized to act for the owner.</li>
      </ol>
      <p style={p}>Use the form below. You don’t need a Lot-ly account. We don’t email anyone from this form, and we keep what you send. If a notice is complete and the listing is on Lot-ly, we remove the listing and tell the seller. Sellers can read your name and what you sent. Please know it’s a legal statement: sending a false notice can make you liable for damages (17 U.S.C. § 512(f)).</p>
      <TakedownForm user={user} />
      <h2 style={h2}>If your listing was removed by mistake</h2>
      <p style={p}>Sign in and open this page. Your removed listings show up above with a “Send a counter-notice” button. A counter-notice needs your name, address and phone, a signature, a statement under penalty of perjury that you believe the listing was removed by mistake or misidentification, and your agreement to the jurisdiction of the federal court for your address and to accept service of process from the sender.</p>
      <p style={p}>We pass your counter-notice to the person who sent the notice. Unless they tell us within 10 business days that they have filed a court case, we put the listing back between 10 and 14 business days after we receive your counter-notice.</p>
      <h2 style={h2}>Repeat infringers</h2>
      <p style={p}>Each removal after a copyright notice is a strike on the seller’s account. A first strike is a warning. A second strike is a final warning. On the {STRIKE_LIMIT === 3 ? 'third' : STRIKE_LIMIT + 'th'} strike within {STRIKE_WINDOW_DAYS / 365} years we close the account and take its listings down. A strike is removed if the listing is put back after a counter-notice or the notice is withdrawn.</p>
      <h2 style={h2}>Other concerns</h2>
      <p style={p}>This page is only for copyright. To report a counterfeit, a scam or an unsafe item, use <strong>Report</strong> on the listing, or <strong>Report this seller</strong>. See <A href="/terms">Terms</A> and <A href="/privacy">Privacy</A>.</p>
    </article>
  )
}

// ---------------------------------------------------------------- admin
export function DmcaAdmin() {
  const [view, setView] = useState('open')
  const [d, setD] = useState(null)
  const [msg, setMsg] = useState('')
  const [note, setNote] = useState({})
  const load = (v = view) => apiFetch('/api/admin/dmca?status=' + v, { headers: authHeaders() }).then(r => r.json()).then(x => setD(x.error ? { error: x.error } : x)).catch(() => setD({ error: 'Could not load.' }))
  useEffect(() => { load(view) }, [view])
  const act = async (path, key) => {
    setMsg('')
    const x = await (await apiFetch(path, { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ note: note[key] || '' }) })).json()
    setMsg(x.error || (x.terminated ? 'Done. That was strike ' + x.strikes + ', so the account was closed.' : x.strikes ? 'Done. Strike ' + x.strikes + ' of 3.' : 'Done'))
    load(view)
  }
  if (!d) return <div style={{ color: muted, fontSize: 14, minHeight: 200 }}>Loading…</div>
  if (d.error) return <div style={{ color: rust, fontSize: 14 }}>{d.error}</div>
  const box = { background: '#fff', border: `1px solid ${line}`, borderRadius: 14, padding: 14, marginBottom: 12 }
  return (
    <div style={{ color: ink }}>
      <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 4 }}>Copyright notices</div>
      <div style={{ background: cream, border: `1px solid ${line}`, borderRadius: 12, padding: '10px 12px', fontSize: 13, marginBottom: 10 }}>
        Designated agent: {d.agent && d.agent.status === 'registered' ? 'registered, ' + d.agent.registration_number : 'pending registration. File it with the Copyright Office, then fill in DMCA_AGENT in shared/dmca.js.'}
      </div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
        {[['open', 'Open (' + d.open + ')'], ['counter', 'Counter-notices (' + d.counters_waiting + ')'], ['all', 'All']].map(([k, l]) => <button key={k} type="button" onClick={() => setView(k)} style={{ ...btnLight, background: view === k ? ink : '#fff', color: view === k ? '#fff' : ink }}>{l}</button>)}
      </div>
      {msg && <div style={{ fontSize: 13, color: muted, marginBottom: 8 }}>{msg}</div>}
      {d.notices.length === 0 && <div style={{ ...box, textAlign: 'center', color: muted, fontSize: 14 }}>Nothing here.</div>}
      {d.notices.map(n => (
        <div key={n.id} style={box}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <strong>{n.claimant.company || n.claimant.name}</strong>
            <span style={{ fontSize: 12, color: muted }}>{n.source === 'member' ? 'Member' : 'Public form'} · {day(n.created_at)} · {n.status}</span>
          </div>
          <div style={{ fontSize: 13, color: '#5C4A3A', margin: '4px 0' }}>{n.claimant.name} · {n.claimant.email}{n.claimant.phone ? ' · ' + n.claimant.phone : ''} · {n.claimant.address}</div>
          <div style={{ fontSize: 13, margin: '6px 0' }}><strong>Work:</strong> {n.work}</div>
          <div style={{ fontSize: 13, margin: '6px 0', overflowWrap: 'anywhere' }}><strong>Links:</strong> {n.material}</div>
          {n.items.length === 0 && <div style={{ fontSize: 13, color: rust }}>None of the links matched a listing.</div>}
          {n.items.map(i => (
            <div key={i.id} style={{ borderTop: `1px solid ${cream}`, paddingTop: 8, marginTop: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 14 }}>
                <a href={'/item/' + encodeURIComponent(i.lot_id)} target="_blank" rel="noreferrer" style={{ color: ink, fontWeight: 600 }}>{i.title || i.lot_id}</a>
                <span style={{ fontSize: 12, color: muted }}>{i.seller_name} · {i.seller_strikes} strike{i.seller_strikes === 1 ? '' : 's'} · {i.status}</span>
              </div>
              {i.status === 'open' && <div style={{ marginTop: 6 }}>
                <input aria-label="Note (optional)" placeholder="Note (optional)" style={{ ...input, marginTop: 0 }} value={note[i.id] || ''} onChange={e => setNote(x => ({ ...x, [i.id]: e.target.value }))} />
                <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  <button type="button" style={btnDark} onClick={() => act('/api/admin/dmca/items/' + i.id + '/remove', i.id)}>Remove listing and tell seller</button>
                  <button type="button" style={btnLight} onClick={() => act('/api/admin/dmca/items/' + i.id + '/reject', i.id)}>Not valid</button>
                </div></div>}
              {i.counter && <div style={{ background: cream, borderRadius: 10, padding: 10, marginTop: 8, fontSize: 13 }}>
                <strong>Counter-notice ({i.counter.status})</strong> from {i.counter.name} · {i.counter.phone}{i.counter.email ? ' · ' + i.counter.email : ''}<br />{i.counter.address}
                {i.counter.statement && <div style={{ marginTop: 4 }}>{i.counter.statement}</div>}
                <div style={{ marginTop: 4, color: '#7A3B16' }}>Put back no sooner than {day(i.counter.restore_after)}, and by {day(i.counter.restore_by)} unless the sender has gone to court. It happens by itself on that day.</div>
                {['received', 'forwarded'].includes(i.counter.status) && <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                  {i.counter.status === 'received' && <button type="button" style={btnLight} onClick={() => act('/api/admin/dmca/counters/' + i.counter.id + '/forward', i.counter.id)}>I sent it to the claimant</button>}
                  <button type="button" style={btnLight} onClick={() => act('/api/admin/dmca/counters/' + i.counter.id + '/court', i.counter.id)}>Claimant filed in court: keep it down</button>
                  <button type="button" style={btnLight} onClick={() => act('/api/admin/dmca/counters/' + i.counter.id + '/restore', i.counter.id)}>Put it back now</button>
                </div>}
              </div>}
              {i.status === 'removed' && !i.counter && <button type="button" style={{ ...btnLight, marginTop: 8 }} onClick={() => act('/api/admin/dmca/items/' + i.id + '/restore', i.id)}>Put it back (notice withdrawn or mistaken)</button>}
            </div>
          ))}
          {n.status === 'open' && <button type="button" style={{ ...btnLight, marginTop: 10 }} onClick={() => act('/api/admin/dmca/notices/' + n.id + '/reject', n.id)}>Close notice as not valid</button>}
        </div>
      ))}
    </div>
  )
}
