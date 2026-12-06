import { useRef, useState } from 'react'
import { useFocusTrap, useLockBody, money } from './lib.jsx'
import { BUYER_PROTECTION_HELP, FEE_HELP } from '../../shared/help.js'
import { offerSuggestions, checkOffer, offerBuyerFee } from '../../shared/offers.js'
import { authHeaders, apiFetch } from './lib.jsx'

// Feature 50: the "Make an offer" window on the item page (Vinted style): the price, three suggested amounts, your own amount,
// an optional note for the seller, and one plain line about what happens next.
export function OfferModal({ lot, priceCents, variantLabel, onClose, onSend }) {
  useLockBody()
  const ref = useRef(null)
  useFocusTrap(true, ref, { onEscape: onClose })
  const min = Number(lot.min_offer_cents) || 0
  const picks = offerSuggestions(priceCents, min)
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const checked = amount ? checkOffer(amount, priceCents, min) : null
  const cents = checked && checked.cents ? checked.cents : 0
  const send = async () => {
    const c = checkOffer(amount, priceCents, min)
    if (c.error) { setError(c.error); return }
    setBusy(true); setError('')
    let failure = ''
    const ok = await onSend((c.cents / 100).toFixed(2), { onResult: (d) => { failure = (d && d.error) || '' } })
    if (ok) {
      const text = note.trim()
      if (text) apiFetch('/api/conversations/' + encodeURIComponent(lot.id + '.' + lot.seller_id) + '/messages', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ body: text }) }).catch(() => {})
      onClose()
      return
    }
    setBusy(false)
    setError(failure || 'Your offer did not go through. Please try again.')
  }
  return (
    <div className="offer-overlay" onClick={onClose}>
      <div ref={ref} className="offer-modal" role="dialog" aria-modal="true" aria-labelledby="offer-h" onClick={(e) => e.stopPropagation()}>
        <div className="offer-head">
          <h2 id="offer-h">Make an offer</h2>
          <button type="button" className="offer-close" aria-label="Close" title="Close" onClick={onClose}>×</button>
        </div>
        <div className="offer-lot">
          <div className="offer-lot-title">{lot.title}{variantLabel ? ' · ' + variantLabel : ''}</div>
          <div className="offer-lot-price">Listed at <b>{money(priceCents)}</b>{min > 0 ? <span> · lowest offer {money(min)}</span> : null}</div>
        </div>
        {picks.length > 0 && (
          <div className="offer-picks" role="group" aria-label="Suggested offers">
            {picks.map((p) => (
              <button type="button" key={p.cents} className={'offer-pick' + (cents === p.cents ? ' is-on' : '')} aria-pressed={cents === p.cents}
                onClick={() => { setAmount((p.cents / 100).toFixed(p.cents % 100 ? 2 : 0)); setError('') }}>
                <span className="offer-pick-amt">{money(p.cents, p.cents % 100 ? 2 : 0)}</span>
                <span className="offer-pick-off">{p.percent}% off</span>
              </button>
            ))}
          </div>
        )}
        <label className="offer-field" htmlFor="offer-amount">Your offer</label>
        <div className="offer-amount-row">
          <span aria-hidden="true">$</span>
          <input id="offer-amount" inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} onChange={(e) => { setAmount(e.target.value); setError('') }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); send() } }} aria-describedby="offer-fee" />
        </div>
        <label className="offer-field" htmlFor="offer-note">Note to the seller <span className="offer-opt">(optional)</span></label>
        <textarea id="offer-note" rows={2} maxLength={300} placeholder="Say hello, or why this price works for you" value={note} onChange={(e) => setNote(e.target.value)} />
        <p id="offer-fee" className="offer-fee">
          {cents > 0
            ? <>If the seller accepts, you pay {money(cents)} + shipping + a {money(offerBuyerFee(cents))} Buyer Protection fee. </>
            : <>If the seller accepts, you pay your offer + shipping + a Buyer Protection fee (5% + $0.70). </>}
          Nothing is charged until you check out, and the seller is only paid once you confirm it arrived. <a href={BUYER_PROTECTION_HELP}>How Buyer Protection works</a> · <a href={FEE_HELP}>Fees</a>
        </p>
        {error ? <div role="alert" className="offer-error">{error}</div> : null}
        <button type="button" className="offer-send" disabled={busy} onClick={send}>{busy ? 'Sending…' : (cents > 0 ? `Send offer for ${money(cents, cents % 100 ? 2 : 0)}` : 'Send offer')}</button>
      </div>
    </div>
  )
}
