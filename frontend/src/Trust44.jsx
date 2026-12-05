// Feature 44: two small trust pieces.
//  - BidNotice: a gentle heads-up on an auction when the seller's verified-email / purchase rule would stop this bidder.
//  - BuyerChip: what a seller sees beside an offer or a bid (completed purchases, member since, "no unpaid orders" only when true).
import { useEffect, useState } from 'react'
import { apiFetch, apiJson, authHeaders } from './lib.jsx'
import { memberSinceLabel } from '../../shared/shop.js'

export function BidNotice({ lot, user }) {
  const [notice, setNotice] = useState(null)
  const [sent, setSent] = useState(false)
  const id = lot && lot.id
  const eligible = !!(user && lot && lot.listing_type !== 'fixed' && lot.status === 'active' && user.id !== lot.seller_id)
  useEffect(() => {
    setNotice(null); setSent(false)
    if (!eligible) return
    let live = true
    apiJson('/api/lots/' + encodeURIComponent(id) + '/bid-notice').then(d => { if (live) setNotice(d.notice || null) }).catch(() => {})
    return () => { live = false }
  }, [id, eligible, user && user.id, user && user.email_verified])
  if (!eligible || !notice) return null
  const needsEmail = (notice.unmet || []).includes('verify_email')
  const resend = async () => {
    const res = await apiFetch('/api/auth/resend-verification', { method: 'POST', headers: authHeaders(true), body: '{}' }).then(r => r.json()).catch(() => ({}))
    if (res && !res.error) setSent(true)
  }
  return (
    <div className="bid-notice" role="note" style={{ background: '#FBF6EE', border: '1px solid #EAD9BF', borderRadius: 12, padding: '10px 12px', marginBottom: 10, fontSize: 13, lineHeight: 1.5, color: '#2A1C12' }}>
      <div style={{ fontWeight: 700, marginBottom: 2 }}>Before you bid</div>
      <div>{notice.message}</div>
      {notice.steps && notice.steps.length ? <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{notice.steps.map((s, i) => <li key={i}>{s}</li>)}</ul> : null}
      {needsEmail ? (
        <div style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="bid-notice-resend" disabled={sent} onClick={resend} style={{ minHeight: 36, padding: '0 12px', borderRadius: 8, border: '1px solid #D7C0A6', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#2A1C12' }}>{sent ? 'Verification email sent' : 'Send me a new link'}</button>
        </div>
      ) : null}
    </div>
  )
}

/** `record` is { completed_purchases, member_since, no_unpaid? } from the API; only ever sent to the seller. */
export function BuyerChip({ record, style }) {
  if (!record) return null
  const n = Number(record.completed_purchases) || 0
  const since = memberSinceLabel(record.member_since)
  const parts = [n + (n === 1 ? ' purchase' : ' purchases')]
  if (since) parts.push(since)
  return (
    <span className="buyer-chip" style={{ display: 'inline-flex', flexWrap: 'wrap', gap: '2px 6px', alignItems: 'center', fontSize: 11, color: '#5C4A3A', background: '#F6EFE4', border: '1px solid #EAD9BF', borderRadius: 999, padding: '2px 8px', lineHeight: 1.4, ...style }}>
      <span>{parts.join(' · ')}</span>
      {record.no_unpaid === true ? <span className="buyer-chip-clean" style={{ color: '#1b6b45', fontWeight: 600 }}>· No unpaid orders</span> : null}
      {record.email_unverified === true ? <span className="buyer-chip-unverified" title="Offers from buyers who haven't verified their email are never accepted automatically" style={{ color: '#8a5a10', fontWeight: 600 }}>· Email not verified</span> : null}
    </span>
  )
}
