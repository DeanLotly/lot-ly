// INFORM Consumers Act pieces: the seller's prompt and "Seller information" page, the buyer-facing seller details and
// "Report this seller" on listing and profile pages, and the admin list of high-volume sellers.
// Everything stays quiet unless the API says it applies (high-volume sellers only). Tax IDs and bank accounts are entered
// at Stripe, never here.
import { useEffect, useState } from 'react'
import { apiFetch, authHeaders } from './lib.jsx'

const ink = '#3F2A1D'
const muted = '#8A7460'
const line = '#E6D4BE'
const cream = '#F6EFE3'
const pine = '#3F6B4A'
const rust = '#A33B24'

const box = { background: '#fff', border: `1px solid ${line}`, borderRadius: 14, padding: 16, boxSizing: 'border-box' }
const input = { width: '100%', boxSizing: 'border-box', padding: '12px 14px', borderRadius: 10, border: `1px solid ${line}`, fontSize: 16, color: ink, background: '#fff', marginTop: 4 }
const label = { display: 'block', fontSize: 14, color: ink, fontWeight: 600, marginTop: 12 }
const btnDark = { padding: '12px 18px', minHeight: 44, borderRadius: 10, border: `1px solid ${ink}`, background: ink, color: '#fff', fontSize: 15, fontWeight: 600, cursor: 'pointer' }
const btnLight = { padding: '12px 18px', minHeight: 44, borderRadius: 10, border: `1px solid ${line}`, background: '#fff', color: ink, fontSize: 15, fontWeight: 600, cursor: 'pointer' }

const day = (ts) => ts ? new Date(ts * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''

export function useInformMe(user) {
  const [me, setMe] = useState(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (!user) { setMe(null); return undefined }
    let on = true
    apiFetch('/api/inform/me', { headers: authHeaders() }).then(r => r.json()).then(d => { if (on) setMe(d && !d.error ? d : { high_volume: false }) }).catch(() => { if (on) setMe({ high_volume: false }) })
    return () => { on = false }
  }, [user && user.id, tick])
  return [me, () => setTick(t => t + 1), setMe]
}

/** Banner on My listings for a high-volume seller with something left to do. Renders nothing for everyone else. */
export function InformPrompt({ user, onGo }) {
  const [me] = useInformMe(user)
  if (!me || !me.high_volume || me.status === 'ok') return null
  const need = me.status === 'suspended'
    ? 'Selling is paused. Finish your seller information and it comes right back.'
    : me.status === 'pending'
      ? 'You sell a lot on Lot-ly. When card payments open, we’ll ask for a few details (federal law requires it). You can add your contact details now.'
      : `Please finish your seller information${me.due_at ? ' by ' + day(me.due_at) : ''} so selling isn’t paused.`
  return (
    <div className="inform-prompt" role="status" style={{ ...box, marginBottom: 14, borderColor: me.status === 'suspended' ? '#E3B8AD' : line, background: me.status === 'suspended' ? '#FBF0EC' : cream }}>
      <div style={{ fontSize: 15, fontWeight: 700, color: ink }}>{me.status === 'suspended' ? 'Selling is paused' : 'Seller information'}</div>
      <div style={{ fontSize: 14, color: '#5C4A3A', marginTop: 4, lineHeight: 1.45 }}>{need}</div>
      <button type="button" onClick={() => onGo('/seller-info')} style={{ ...btnDark, marginTop: 10 }}>Open seller information</button>
    </div>
  )
}

const Row = ({ ok, children }) => (
  <li style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 0', borderTop: `1px solid ${cream}`, fontSize: 14, color: ink }}>
    <span aria-hidden="true" style={{ width: 20, height: 20, borderRadius: 10, flex: '0 0 20px', marginTop: 1, background: ok ? pine : '#fff', border: `2px solid ${ok ? pine : line}`, color: '#fff', fontSize: 12, textAlign: 'center', lineHeight: '16px' }}>{ok ? '✓' : ''}</span>
    <span style={{ minWidth: 0 }}>{children}</span>
  </li>
)

export function SellerInfoPage({ user, onGo, onNeedAuth }) {
  const [me, reload, setMe] = useInformMe(user)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [disc, setDisc] = useState({ name: '', line1: '', city: '', state: '', zip: '', no_business_address: false, returns_address: false, phone: '', no_business_phone: false })
  useEffect(() => { if (me && me.contact) { setName(me.contact.name || ''); setPhone(me.contact.phone || '') } if (me && me.disclosure) setDisc(d => ({ ...d, ...me.disclosure })) }, [me && me.high_volume])
  const wrap = { maxWidth: 640, margin: '0 auto 24px', padding: '22px 18px 28px', color: ink, lineHeight: 1.5, textAlign: 'center' }
  const left = { textAlign: 'left' }
  if (!user) return (
    <div style={wrap}><h1 style={{ fontSize: 26, margin: '0 0 8px' }}>Seller information</h1>
      <p>Sign in to see your seller information.</p><button type="button" style={btnDark} onClick={() => onNeedAuth && onNeedAuth()}>Sign in</button></div>
  )
  if (!me) return <div style={{ ...wrap, minHeight: 320 }}><h1 style={{ fontSize: 26, margin: '0 0 8px' }}>Seller information</h1></div>
  if (!me.high_volume) return (
    <div style={wrap}><h1 style={{ fontSize: 26, margin: '0 0 8px' }}>Seller information</h1>
      <p style={{ color: '#5C4A3A' }}>Nothing is needed from you right now.</p>
      <p style={{ color: muted, fontSize: 14 }}>If you ever sell 200 or more items and make $5,000 or more in a year, a federal law (the INFORM Consumers Act) asks marketplaces to collect and check a few details about the seller. We’ll let you know here.</p>
      <button type="button" style={btnLight} onClick={() => onGo('/account/listings')}>Back to my listings</button></div>
  )
  const call = async (path, body) => {
    setBusy(true); setMsg('')
    try {
      const d = await (await apiFetch(path, { method: 'POST', headers: authHeaders(true), body: JSON.stringify(body || {}) })).json()
      if (d.error) { setMsg(d.error); setBusy(false); return false }
      setMe(d); setMsg('Saved.'); setBusy(false); return true
    } catch (_e) { setMsg('Could not save. Try again.'); setBusy(false); return false }
  }
  const has = (k) => !(me.outstanding || []).includes(k)
  const stripeNote = me.stripe_ready ? 'Provided through Stripe' : 'Added when you set up payouts with Stripe. Card payments aren’t on yet, so there’s nothing to do for this today.'
  const set = (k) => (e) => setDisc(d => ({ ...d, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  return (
    <div style={wrap}>
      <h1 style={{ fontSize: 26, margin: '0 0 8px' }}>Seller information</h1>
      <p style={{ color: '#5C4A3A', margin: '0 0 14px' }}>You’ve sold a lot on Lot-ly. A federal law, the INFORM Consumers Act, asks us to collect and check a few details about high-volume sellers. Your tax ID and bank account go straight to Stripe. We never see or keep them.</p>
      {me.status === 'suspended' && <div style={{ ...box, borderColor: '#E3B8AD', background: '#FBF0EC', marginBottom: 14, color: rust, fontWeight: 600 }}>Selling is paused until the items below are done. Orders you already have continue as normal.</div>}
      {me.status === 'action_needed' && me.due_at && <div style={{ ...box, background: cream, marginBottom: 14 }}>Please finish by <strong>{day(me.due_at)}</strong>{me.suspend_after_at ? `. After a final notice, new sales pause on ${day(me.suspend_after_at)}.` : '.'}</div>}
      {me.status === 'pending' && <div style={{ ...box, background: cream, marginBottom: 14 }}>Card payments aren’t on yet, so there’s no deadline. You can add your details now.</div>}
      <div style={{ ...box, ...left }}>
        <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          <Row ok={has('contact')}>Your name and phone number</Row>
          <Row ok={!!(me.contact && me.contact.email_verified)}>Email address ({me.contact && me.contact.email}) {me.contact && me.contact.email_verified ? 'is confirmed' : 'needs to be confirmed. Check your inbox for our link.'}</Row>
          <Row ok={me.bank === 'provided'}>Bank account: {stripeNote}</Row>
          <Row ok={me.tax_id === 'provided'}>Tax ID: {stripeNote}</Row>
          <Row ok={me.verification && me.verification.status === 'verified'}>We check it: {me.verification && me.verification.status === 'verified' ? 'verified' + (me.verification.verified_at ? ' on ' + day(me.verification.verified_at) : '') : 'happens after the items above'}</Row>
        </ul>
      </div>
      <div style={{ ...box, ...left, marginTop: 14 }}>
        <div style={{ fontWeight: 700 }}>Your contact details</div>
        <label style={label} htmlFor="si-name">Full legal name</label>
        <input id="si-name" style={input} value={name} onChange={e => setName(e.target.value)} autoComplete="name" />
        <label style={label} htmlFor="si-phone">Phone number</label>
        <input id="si-phone" style={input} value={phone} onChange={e => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="(918) 555-0123" />
        <button type="button" disabled={busy} style={{ ...btnDark, marginTop: 14 }} onClick={() => call('/api/inform/info', { name, phone })}>Save my details</button>
      </div>
      {(me.outstanding || []).includes('certify') && (
        <div style={{ ...box, ...left, marginTop: 14 }}>
          <div style={{ fontWeight: 700 }}>Yearly check</div>
          <p style={{ margin: '6px 0 10px', fontSize: 14, color: '#5C4A3A' }}>Is everything above still right? If it changed, update it first, then confirm.</p>
          <button type="button" disabled={busy} style={btnDark} onClick={() => call('/api/inform/certify')}>Nothing has changed</button>
        </div>
      )}
      {me.disclosure_required && (
        <div style={{ ...box, ...left, marginTop: 14 }}>
          <div style={{ fontWeight: 700 }}>What buyers see</div>
          <p style={{ margin: '6px 0 0', fontSize: 14, color: '#5C4A3A' }}>With $20,000 or more in sales in a year, the law asks us to show buyers who you are on your listings. Choose what applies, and we show only what the law requires.</p>
          <label style={label} htmlFor="d-name">Name buyers see</label>
          <input id="d-name" style={input} value={disc.name || ''} onChange={set('name')} />
          <label style={{ ...label, display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}><input type="checkbox" checked={!!disc.no_business_address} onChange={set('no_business_address')} style={{ width: 20, height: 20 }} /> I only have a home address (or my home is my business address)</label>
          {!disc.no_business_address && <>
            <label style={label} htmlFor="d-line1">Street address</label>
            <input id="d-line1" style={input} value={disc.line1 || ''} onChange={set('line1')} autoComplete="address-line1" />
            <label style={label} htmlFor="d-zip">ZIP</label>
            <input id="d-zip" style={input} value={disc.zip || ''} onChange={set('zip')} autoComplete="postal-code" inputMode="numeric" />
            <label style={{ ...label, display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}><input type="checkbox" checked={!!disc.returns_address} onChange={set('returns_address')} style={{ width: 20, height: 20 }} /> This is the address where I take returns</label>
          </>}
          <label style={label} htmlFor="d-city">City</label>
          <input id="d-city" style={input} value={disc.city || ''} onChange={set('city')} autoComplete="address-level2" />
          <label style={label} htmlFor="d-state">State (2 letters)</label>
          <input id="d-state" style={input} value={disc.state || ''} onChange={set('state')} maxLength={2} autoComplete="address-level1" />
          <label style={{ ...label, display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}><input type="checkbox" checked={!!disc.no_business_phone} onChange={set('no_business_phone')} style={{ width: 20, height: 20 }} /> I only have a personal phone number</label>
          {!disc.no_business_phone && <>
            <label style={label} htmlFor="d-phone">Phone buyers can call</label>
            <input id="d-phone" style={input} value={disc.phone || ''} onChange={set('phone')} inputMode="tel" />
          </>}
          <p style={{ fontSize: 13, color: muted, margin: '10px 0 0' }}>Buyers can always write to you through Lot-ly messages.</p>
          <button type="button" disabled={busy} style={{ ...btnDark, marginTop: 12 }} onClick={() => call('/api/inform/disclosure', { ...disc, country: 'US' })}>Save what buyers see</button>
        </div>
      )}
      {msg && <div role="status" style={{ marginTop: 12, fontSize: 14, color: msg === 'Saved.' ? pine : rust }}>{msg}</div>}
    </div>
  )
}

// ---------------------------------------------------------------- report this seller
export function ReportSellerModal({ sellerId, lotId, onClose }) {
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState(false)
  const send = async () => {
    setBusy(true); setErr('')
    try {
      const d = await (await apiFetch('/api/inform/report-seller', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ seller_id: sellerId, lot_id: lotId, note }) })).json()
      if (d.error) { setErr(d.error); setBusy(false); return }
      setDone(true)
    } catch (_e) { setErr('Could not send. Try again.') }
    setBusy(false)
  }
  return (
    <div role="dialog" aria-modal="true" aria-label="Report this seller" style={{ position: 'fixed', inset: 0, background: 'rgba(63,42,29,0.6)', zIndex: 230, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }} onClick={onClose}>
      <div style={{ background: '#fff', borderRadius: 18, maxWidth: 420, width: '100%', padding: 22, textAlign: 'center', color: ink }} onClick={e => e.stopPropagation()}>
        <div style={{ fontSize: 19, fontWeight: 700, marginBottom: 6 }}>Report this seller</div>
        {done ? <>
          <p style={{ fontSize: 14, color: '#5C4A3A' }}>Thank you. We read every report and will look into it.</p>
          <button type="button" style={btnDark} onClick={onClose}>Done</button>
        </> : <>
          <p style={{ fontSize: 14, color: '#5C4A3A', margin: '0 0 10px' }}>Tell us what looks suspicious, such as a possible scam, fake items, or something that doesn’t add up.</p>
          <textarea value={note} onChange={e => setNote(e.target.value)} rows={4} maxLength={2000} aria-label="What looks suspicious" placeholder="What did you notice?" style={{ ...input, marginTop: 0, resize: 'vertical' }} />
          {err && <div role="alert" style={{ color: rust, fontSize: 13, marginTop: 6 }}>{err}</div>}
          <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
            <button type="button" style={{ ...btnLight, flex: 1 }} onClick={onClose}>Cancel</button>
            <button type="button" disabled={busy || note.trim().length < 3} style={{ ...btnDark, flex: 1, opacity: note.trim().length < 3 ? 0.5 : 1 }} onClick={send}>{busy ? 'Sending…' : 'Send report'}</button>
          </div>
        </>}
      </div>
    </div>
  )
}

export function ReportSellerLink({ sellerId, lotId, user, onNeedAuth, style }) {
  const [open, setOpen] = useState(false)
  if (!sellerId || (user && user.id === sellerId)) return null
  return (
    <>
      <button type="button" className="report-seller-link" onClick={() => (user ? setOpen(true) : onNeedAuth && onNeedAuth())} style={{ background: 'none', border: 'none', padding: '10px 4px', minHeight: 44, color: '#7A3B16', fontSize: 14, fontWeight: 600, textDecoration: 'underline', cursor: 'pointer', ...style }}>Report this seller</button>
      {open && <ReportSellerModal sellerId={sellerId} lotId={lotId} onClose={() => setOpen(false)} />}
    </>
  )
}

/** Under the buttons on a listing page. Always offers "Report this seller". For a high-volume seller it also shows who they are ($20,000+ sellers) and the reporting options. */
export function ListingInformBlock({ lot, user, onNeedAuth }) {
  if (!lot || !lot.seller_id) return null
  const inf = lot.inform
  const d = inf && inf.disclosure
  return (
    <div className="inform-listing" style={{ marginTop: 10, textAlign: 'center' }}>
      {d && (
        <div style={{ ...box, background: cream, textAlign: 'left', marginBottom: 8, fontSize: 14, color: ink }} aria-label="About this seller">
          <div style={{ fontWeight: 700, marginBottom: 4 }}>About this seller</div>
          <div>{d.name}</div>
          {d.address && d.address.line1 ? <div>{d.address.line1}, {d.address.city}, {d.address.state} {d.address.zip}{d.address.returns ? ' (returns address)' : ''}</div> : <div>{[d.address && d.address.state, d.address && d.address.country].filter(Boolean).join(', ')}</div>}
          {d.contact && d.contact.phone && <div>Phone: {d.contact.phone}</div>}
          <div>Message this seller on Lot-ly any time with the Message seller button.</div>
          {(d.notes || []).map((n, i) => <div key={i} style={{ color: muted, marginTop: 4 }}>{n}</div>)}
        </div>
      )}
      <ReportSellerLink sellerId={lot.seller_id} lotId={lot.id} user={user} onNeedAuth={onNeedAuth} />
      {inf && inf.report && inf.report.phone && <div style={{ fontSize: 13, color: muted }}>Or call {inf.report.phone} to report suspicious activity.</div>}
    </div>
  )
}

// ---------------------------------------------------------------- admin
const STATUS = { verified: ['Verified', pine], pending: ['Waiting on seller', muted], notice_sent: ['Notice sent', '#7A3B16'], final_notice: ['Final notice', rust], suspended: ['Selling paused', rust] }

export function InformAdmin() {
  const [d, setD] = useState(null)
  const [msg, setMsg] = useState('')
  const load = () => apiFetch('/api/admin/inform', { headers: authHeaders() }).then(r => r.json()).then(x => setD(x.error ? { error: x.error } : x)).catch(() => setD({ error: 'Could not load.' }))
  useEffect(() => { load() }, [])
  const post = async (path) => { setMsg(''); const x = await (await apiFetch(path, { method: 'POST', headers: authHeaders(true), body: '{}' })).json(); setMsg(x.error || 'Done'); load() }
  if (!d) return <div style={{ color: muted, fontSize: 14, minHeight: 200 }}>Loading…</div>
  if (d.error) return <div style={{ color: rust, fontSize: 14 }}>{d.error}</div>
  const t = d.totals || {}
  const money = (c) => '$' + (Number(c || 0) / 100).toLocaleString('en-US', { maximumFractionDigits: 0 })
  return (
    <div style={{ color: ink }}>
      <div style={{ fontSize: 17, fontWeight: 700, marginBottom: 4 }}>High-volume sellers</div>
      <div style={{ fontSize: 13, color: muted, marginBottom: 10 }}>200 or more sales and $5,000 or more in any 12 months of the last 24 (INFORM Consumers Act). Paid orders only, refunded and cancelled left out.</div>
      <div style={{ ...box, background: cream, marginBottom: 10, fontSize: 14 }}>
        {d.enforced ? 'Notices and suspensions are on.' : 'Tracking only. Notices and suspensions start by themselves once card payments are live.'}
        {d.telephone_line === 'missing' && <div style={{ color: rust, marginTop: 4 }}>No phone line is set up yet for reporting suspicious activity. The law requires one on every high-volume seller’s listings. Add it in shared/inform.js (INFORM_REPORT_PHONE).</div>}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12, fontSize: 13 }}>
        {[['Tracked', t.active], ['Verified', t.verified], ['In notice', t.notice], ['Paused', t.suspended], ['Show buyers their details', t.disclose]].map(([k, v]) => <span key={k} style={{ background: '#fff', border: `1px solid ${line}`, borderRadius: 10, padding: '6px 10px' }}>{k}: <strong>{v || 0}</strong></span>)}
        <button type="button" style={{ ...btnLight, minHeight: 36, padding: '6px 12px', fontSize: 13 }} onClick={() => post('/api/admin/inform/refresh')}>Recount now</button>
      </div>
      {msg && <div style={{ fontSize: 13, color: muted, marginBottom: 8 }}>{msg}</div>}
      {(d.items || []).length === 0 && <div style={{ ...box, textAlign: 'center', color: muted, fontSize: 14 }}>No seller has reached 200 sales and $5,000 yet.</div>}
      {(d.items || []).map(i => {
        const [lab, col] = i.active ? (STATUS[i.status] || STATUS.pending) : ['No longer high-volume', muted]
        return (
          <div key={i.user_id} style={{ ...box, marginBottom: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <strong>{i.name}</strong><span style={{ color: col, fontWeight: 700, fontSize: 13 }}>{lab}</span>
            </div>
            <div style={{ fontSize: 13, color: muted, margin: '4px 0' }}>Since {day(i.qualified_at)} · best 12 months: {i.sales_12m} sales, {money(i.revenue_12m_cents)} · last 12 months: {i.trailing_sales} sales, {money(i.trailing_cents)}</div>
            <div style={{ fontSize: 13, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <span>Contact: {i.contact ? 'given' : 'waiting'}</span><span>Bank: {i.bank === 'stripe' ? 'at Stripe' : 'waiting for Stripe'}</span><span>Tax ID: {i.tax_id === 'stripe' ? 'at Stripe' : 'waiting for Stripe'}</span>
              <span>Checked: {i.verified_at ? day(i.verified_at) : 'not yet'}</span>
              {i.disclosure_required && <span>Buyer details: {i.disclosure_given ? 'given' : 'waiting'}</span>}
            </div>
            {(i.due_at || i.suspend_after_at) && <div style={{ fontSize: 13, color: '#7A3B16', marginTop: 4 }}>{i.due_at ? 'Due ' + day(i.due_at) : ''}{i.suspend_after_at ? ' · pauses ' + day(i.suspend_after_at) : ''}</div>}
            {i.suspended_at && <button type="button" style={{ ...btnLight, marginTop: 8, minHeight: 36, fontSize: 13 }} onClick={() => post('/api/admin/inform/' + encodeURIComponent(i.user_id) + '/restore')}>Restore selling</button>}
          </div>
        )
      })}
      {(d.nearing || []).length > 0 && <>
        <div style={{ fontWeight: 700, margin: '14px 0 6px' }}>Getting close</div>
        {d.nearing.map(n => <div key={n.user_id} style={{ fontSize: 13, color: muted }}>{n.name}: {n.sales_12m} sales, {money(n.revenue_12m_cents)} in the last 12 months</div>)}
      </>}
    </div>
  )
}
