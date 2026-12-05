// Feature 43: seller protections. Buyer requirements and the blocked list (settings), the second-chance offer panel
// and thread card, and the sales CSV export. Colours and controls follow the Hearth Market pages around them.
import { useEffect, useState } from 'react'
import { apiFetch, apiJson, authHeaders, money, lotThumb } from './lib.jsx'
import { fmtWhen } from './Listing42.jsx'

const card = { background: '#fff', borderRadius: 12, padding: 16, border: '1px solid #eee', marginBottom: 16 }
const field = { padding: '8px 10px', border: '1px solid #D7C0A6', borderRadius: 8, fontSize: 13, background: '#fff', color: '#2A1C12', minHeight: 36, fontFamily: 'inherit' }
const btn = { minHeight: 36, padding: '0 12px', borderRadius: 8, border: '1px solid #D7C0A6', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#2A1C12', fontFamily: 'inherit' }
const btnDark = { ...btn, background: '#2A1C12', color: '#fff', borderColor: '#2A1C12' }

const hoursLeft = (expires) => {
  const s = Number(expires) - Math.floor(Date.now() / 1000)
  if (s <= 0) return 'expired'
  const h = Math.floor(s / 3600)
  return h >= 1 ? h + 'h left' : Math.max(1, Math.ceil(s / 60)) + ' min left'
}

// ---------------------------------------------------------------- settings: requirements + blocked members

export function BuyerProtections({ onToast }) {
  const [loaded, setLoaded] = useState(false)
  const [req, setReq] = useState({ unpaid_block: false, verified_email: false, prior_purchase: false })
  const [threshold, setThreshold] = useState('')
  const [blocked, setBlocked] = useState([])
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const apply = (r) => {
    setReq({ unpaid_block: !!r.unpaid_block, verified_email: !!r.verified_email, prior_purchase: !!r.prior_purchase })
    setThreshold(r.bid_threshold_cents ? String(r.bid_threshold_cents / 100) : '')
  }
  const loadBlocked = () => apiJson('/api/blocks', { headers: authHeaders() }).then((d) => setBlocked((d && d.users) || [])).catch(() => {})
  useEffect(() => {
    let cancelled = false
    apiJson('/api/seller-settings', { headers: authHeaders() }).then((d) => {
      if (cancelled) return
      if (d && d.settings && d.settings.requirements) apply(d.settings.requirements)
      else if (d && d.error) setErr(d.error)
      setLoaded(true)
    }).catch(() => { if (!cancelled) { setErr('Could not load these settings'); setLoaded(true) } })
    loadBlocked()
    return () => { cancelled = true }
  }, [])
  const save = async () => {
    setBusy('save'); setErr('')
    const d = await apiJson('/api/seller-settings', { method: 'PUT', headers: authHeaders(true), body: JSON.stringify({
      req_unpaid_block: req.unpaid_block, req_verified_email: req.verified_email, req_prior_purchase: req.prior_purchase,
      req_bid_threshold: threshold === '' ? 0 : threshold,
    }) })
    setBusy('')
    if (d && d.error) { setErr(d.error); return }
    if (d && d.settings && d.settings.requirements) apply(d.settings.requirements)
    onToast && onToast('Buyer requirements saved')
  }
  const unblock = async (u) => {
    setBusy('u:' + u.id)
    await apiFetch('/api/blocks/' + encodeURIComponent(u.id), { method: 'DELETE', headers: authHeaders() }).catch(() => {})
    setBusy('')
    setBlocked((list) => list.filter((x) => x.id !== u.id))
    onToast && onToast('Unblocked')
  }
  const gated = req.verified_email || req.prior_purchase
  const row = { display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14, marginBottom: 10, lineHeight: 1.4 }
  return (
    <section className="buyer-protections" aria-labelledby="buyer-protections-h" style={card}>
      <h2 id="buyer-protections-h" style={{ fontSize: 16, fontWeight: 700, margin: '0 0 4px' }}>🛡 Buyer requirements</h2>
      <div style={{ fontSize: 12, color: '#777', marginBottom: 12, lineHeight: 1.5 }}>Choose who can buy from you. Buyers who don't qualify see a polite message and nothing about your settings. These apply to buying, bidding and offers. Messages stay open, so a buyer can still talk things through with you.</div>
      {!loaded ? <div style={{ fontSize: 12, color: '#6b6b6b' }}>Loading…</div> : (
        <>
          <label style={row}><input type="checkbox" name="req_unpaid_block" checked={req.unpaid_block} onChange={(e) => setReq({ ...req, unpaid_block: e.target.checked })} style={{ marginTop: 3 }} />
            <span>Don't accept buyers with 2 or more unpaid orders in the last 90 days<span style={{ display: 'block', fontSize: 12, color: '#6b5d50' }}>An order counts when checkout isn't finished within 3 days or you cancel it as unpaid.</span></span></label>
          <label style={row}><input type="checkbox" name="req_verified_email" checked={req.verified_email} onChange={(e) => setReq({ ...req, verified_email: e.target.checked })} style={{ marginTop: 3 }} />
            <span>Bidders need a verified email address</span></label>
          <label style={row}><input type="checkbox" name="req_prior_purchase" checked={req.prior_purchase} onChange={(e) => setReq({ ...req, prior_purchase: e.target.checked })} style={{ marginTop: 3 }} />
            <span>Bidders need at least 1 completed purchase on Lot-ly</span></label>
          {gated ? (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontSize: 13, marginBottom: 10 }}>
              Only for auctions over $
              <input type="number" name="req_bid_threshold" min="0" step="0.01" value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder="any" style={{ ...field, width: 100 }} />
              <span style={{ fontSize: 12, color: '#6b5d50' }}>Leave blank to apply it to every auction.</span>
            </label>
          ) : null}
          {err ? <div role="alert" style={{ fontSize: 12, color: '#A33B24', marginBottom: 8 }}>{err}</div> : null}
          <button type="button" disabled={busy === 'save'} onClick={save} style={{ ...btnDark, opacity: busy === 'save' ? 0.6 : 1 }}>{busy === 'save' ? 'Saving…' : 'Save requirements'}</button>
        </>
      )}
      <div style={{ borderTop: '1px solid #f0e8dc', marginTop: 16, paddingTop: 12 }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>Blocked members</div>
        <div style={{ fontSize: 12, color: '#777', marginBottom: 8, lineHeight: 1.5 }}>Blocked members can't buy, bid, make offers, or message you, and you won't see each other's listings. To block someone, use Block on their profile or in your message thread with them.</div>
        {blocked.length === 0 ? <div className="blocked-empty" style={{ fontSize: 13, color: '#6b5d50' }}>You haven't blocked anyone.</div> : (
          <ul className="blocked-list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {blocked.map((u) => (
              <li key={u.id} data-blocked-id={u.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: '8px 0', borderTop: '1px solid #f3f3f3' }}>
                <span style={{ fontSize: 13, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{u.name || u.username || 'Member'}{u.username ? <span style={{ color: '#6b5d50' }}> @{u.username}</span> : null}</span>
                <button type="button" disabled={busy === 'u:' + u.id} onClick={() => unblock(u)} style={btn} aria-label={'Unblock ' + (u.name || u.username || 'member')}>Unblock</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- second chance: seller side

/** Opens under a listing in the seller dashboard: pick a bidder, send the offer. */
export function SecondChancePanel({ lot, onDone, onClose }) {
  const [data, setData] = useState(null)
  const [pick, setPick] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  useEffect(() => {
    apiJson('/api/lots/' + encodeURIComponent(lot.id) + '/second-chance', { headers: authHeaders() }).then((d) => {
      setData(d || {})
      if (d && d.candidates && d.candidates[0]) setPick(d.candidates[0].buyer_id)
    }).catch(() => setErr('Could not load bidders'))
  }, [lot.id])
  const send = async () => {
    setBusy(true); setErr('')
    const d = await apiJson('/api/lots/' + encodeURIComponent(lot.id) + '/second-chance', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ buyer_id: pick }) })
    setBusy(false)
    if (d && d.error) { setErr(d.error); return }
    onDone && onDone(d.offer)
  }
  const candidates = (data && data.candidates) || []
  return (
    <div className="second-chance-panel" role="group" aria-label={'Second-chance offer for ' + lot.title} style={{ marginTop: 8, padding: 10, border: '1px solid #D7C0A6', borderRadius: 10, background: '#FBF6EC', display: 'grid', gap: 8 }}>
      {!data ? <div style={{ fontSize: 13, color: '#5C4A3A' }}>{err || 'Loading…'}</div> : !candidates.length ? (
        <div style={{ fontSize: 13, color: '#2A1C12' }}>{data.reason || 'No other bidder can be offered this item.'}</div>
      ) : (
        <>
          <div style={{ fontSize: 13, color: '#2A1C12' }}>
            {data.kind === 'reserve_not_met' ? 'The reserve wasn\u2019t met.' : 'The winner didn\u2019t pay.'} Offer {lot.title} to another bidder at their highest bid. The offer stays open for {data.hours || 48} hours and the bidder can accept it to go to checkout. Sending it waives your reserve.
          </div>
          <fieldset style={{ border: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
            <legend className="sr-only">Choose a bidder</legend>
            {candidates.map((c) => (
              <label key={c.buyer_id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                <input type="radio" name={'sc-' + lot.id} value={c.buyer_id} checked={pick === c.buyer_id} onChange={() => setPick(c.buyer_id)} />
                <span>{c.name}{c.username ? <span style={{ color: '#6b5d50' }}> @{c.username}</span> : null}</span>
                <b style={{ marginLeft: 'auto' }}>{money(c.amount)}</b>
              </label>
            ))}
          </fieldset>
        </>
      )}
      {err && data ? <div role="alert" style={{ fontSize: 12, color: '#A33B24' }}>{err}</div> : null}
      <div style={{ display: 'flex', gap: 8 }}>
        {candidates.length ? <button type="button" disabled={busy || !pick} onClick={send} style={btnDark}>{busy ? 'Sending…' : 'Send offer'}</button> : null}
        <button type="button" onClick={onClose} style={btn}>{candidates.length ? 'Cancel' : 'Close'}</button>
      </div>
    </div>
  )
}

/** Dashboard section: auctions that can get a second chance, and offers that are out. */
export function SecondChanceSection({ lots, onChanged, onOpenLot, onToast }) {
  const [open, setOpen] = useState('')
  const rows = (lots || []).filter((l) => l.can_second_chance || l.sc_offer_id)
  if (!rows.length) return null
  const withdraw = async (l) => {
    const d = await apiJson('/api/second-chance/' + encodeURIComponent(l.sc_offer_id) + '/withdraw', { method: 'POST', headers: authHeaders(true), body: '{}' })
    if (d && d.error) { onToast && onToast(d.error); return }
    onToast && onToast('Offer withdrawn')
    onChanged && onChanged()
  }
  return (
    <section className="second-chance-section" aria-labelledby="second-chance-h" style={{ ...card, padding: 14, marginBottom: 12 }}>
      <h2 id="second-chance-h" style={{ fontSize: 13, fontWeight: 600, margin: '0 0 8px' }}>Second chance</h2>
      {rows.map((l) => (
        <div key={l.id} data-lot-id={l.id} style={{ padding: '8px 0', borderTop: '1px solid #f3f3f3' }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <img src={lotThumb(l.image_keys)} alt="" onClick={() => onOpenLot && onOpenLot(l.id)} loading="lazy" decoding="async" style={{ width: 40, height: 40, borderRadius: 8, objectFit: 'cover', background: '#f0ebe6', cursor: 'pointer' }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.title}</div>
              <div style={{ fontSize: 11, color: '#6b6b6b' }}>
                {l.sc_offer_id ? 'Offer sent · ' + hoursLeft(l.sc_offer_expires) : l.sc_kind === 'reserve_not_met' ? 'Reserve not met' : 'Winner didn\u2019t pay'}
              </div>
            </div>
            {l.sc_offer_id
              ? <button type="button" onClick={() => withdraw(l)} style={btn}>Withdraw</button>
              : <button type="button" onClick={() => setOpen(open === l.id ? '' : l.id)} aria-expanded={open === l.id} style={btnDark}>Offer to next bidder</button>}
          </div>
          {open === l.id ? <SecondChancePanel lot={l} onClose={() => setOpen('')} onDone={() => { setOpen(''); onToast && onToast('Second-chance offer sent'); onChanged && onChanged() }} /> : null}
        </div>
      ))}
    </section>
  )
}

// ---------------------------------------------------------------- second chance: in the message thread

/** Shows this listing's second-chance offers to whoever is in the conversation. The bidder can accept or decline. */
export function SecondChanceThread({ lotId, userId, onCheckout, onChanged }) {
  const [offers, setOffers] = useState([])
  const [busy, setBusy] = useState('')
  const [err, setErr] = useState('')
  const load = () => apiJson('/api/lots/' + encodeURIComponent(lotId) + '/second-chance', { headers: authHeaders() }).then((d) => setOffers((d && d.offers) || [])).catch(() => {})
  useEffect(() => { if (lotId) load() }, [lotId])
  const act = async (o, action) => {
    setBusy(o.id + action); setErr('')
    const d = await apiJson('/api/second-chance/' + encodeURIComponent(o.id) + '/' + action, { method: 'POST', headers: authHeaders(true), body: '{}' })
    setBusy('')
    if (d && d.error) { setErr(d.error); load(); return }
    await load()
    onChanged && onChanged()
    if (action === 'accept' && d.order_id && onCheckout) onCheckout({ orderId: d.order_id })
  }
  const live = offers.filter((o) => o.status === 'pending' && Number(o.expires_at) > Math.floor(Date.now() / 1000))
  if (!live.length) return err ? <div role="alert" style={{ fontSize: 12, color: '#A33B24', padding: '0 12px' }}>{err}</div> : null
  return (
    <div className="second-chance-thread" style={{ display: 'grid', gap: 8, margin: '8px 0' }}>
      {live.map((o) => {
        const mine = o.buyer_id === userId
        return (
          <div key={o.id} data-offer-id={o.id} role="group" aria-label="Second-chance offer" style={{ padding: 12, border: '1px solid #D7C0A6', borderRadius: 10, background: '#FBF6EC' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#2A1C12', marginBottom: 2 }}>Second-chance offer · {money(o.amount)}</div>
            <div style={{ fontSize: 12, color: '#5C4A3A', marginBottom: 8 }}>
              {mine ? 'The seller is offering you ' + (o.lot_title || 'this item') + ' at your highest bid.' : 'Offered to ' + (o.buyer_name || 'the bidder') + ' at their highest bid.'} Open until {fmtWhen(o.expires_at)} ({hoursLeft(o.expires_at)}).
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {o.can_accept ? <button type="button" disabled={!!busy} onClick={() => act(o, 'accept')} style={btnDark}>{busy === o.id + 'accept' ? 'Accepting…' : 'Accept and check out'}</button> : null}
              {o.can_decline ? <button type="button" disabled={!!busy} onClick={() => act(o, 'decline')} style={btn}>No thanks</button> : null}
              {o.can_withdraw ? <button type="button" disabled={!!busy} onClick={() => act(o, 'withdraw')} style={btn}>Withdraw offer</button> : null}
            </div>
          </div>
        )
      })}
      {err ? <div role="alert" style={{ fontSize: 12, color: '#A33B24' }}>{err}</div> : null}
    </div>
  )
}

// ---------------------------------------------------------------- sales CSV

const isoDay = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)

export function SalesExport({ onToast }) {
  const today = new Date()
  const [from, setFrom] = useState(isoDay(new Date(today.getTime() - 29 * 86400000)))
  const [to, setTo] = useState(isoDay(today))
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const download = async () => {
    setBusy(true); setErr('')
    try {
      const q = new URLSearchParams({ from, to, tz: String(new Date().getTimezoneOffset()) })
      const res = await apiFetch('/api/sales.csv?' + q.toString(), { headers: authHeaders() })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        setErr(d.error || 'Could not export your sales')
        setBusy(false)
        return
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'lot-ly-sales-' + from + '_to_' + to + '.csv'
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      onToast && onToast('Sales export downloaded')
    } catch { setErr('Could not export your sales') }
    setBusy(false)
  }
  return (
    <section className="sales-export" aria-labelledby="sales-export-h" style={{ ...card, padding: 14, marginBottom: 12 }}>
      <h2 id="sales-export-h" style={{ fontSize: 13, fontWeight: 600, margin: '0 0 4px' }}>Export sales (CSV)</h2>
      <div style={{ fontSize: 12, color: '#6b5d50', marginBottom: 10, lineHeight: 1.45 }}>One row per item: date, item, variant, quantity, source, price, shipping, fees, net, status and buyer. Up to a year and 10,000 rows at a time.</div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <label style={{ fontSize: 12, display: 'grid', gap: 4 }}>From
          <input type="date" name="sales_from" value={from} max={to} onChange={(e) => setFrom(e.target.value)} style={field} />
        </label>
        <label style={{ fontSize: 12, display: 'grid', gap: 4 }}>To
          <input type="date" name="sales_to" value={to} min={from} max={isoDay(today)} onChange={(e) => setTo(e.target.value)} style={field} />
        </label>
        <button type="button" disabled={busy || !from || !to} onClick={download} style={{ ...btnDark, opacity: busy ? 0.6 : 1 }}>{busy ? 'Preparing…' : 'Download CSV'}</button>
      </div>
      {err ? <div role="alert" style={{ fontSize: 12, color: '#A33B24', marginTop: 8 }}>{err}</div> : null}
    </section>
  )
}
