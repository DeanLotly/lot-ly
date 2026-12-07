import { useState } from 'react'

// Feature 67: the buyer's "accept item" step, like Vinted's. Two plain choices after delivery:
// "Everything's OK" (pays the seller right away) or "I have a problem" (opens the Buyer Protection flow).

const dayText = (ts) => new Date(ts * 1000).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })

/** "If you don't respond, we'll confirm this order automatically on Friday, Dec 11." */
export function autoConfirmLine(order) {
  if (!order || !order.auto_confirm_at) return ''
  if (order.auto_confirm_at * 1000 <= Date.now()) return "If you don't respond, we'll confirm this order automatically very soon."
  return "If you don't respond, we'll confirm this order automatically on " + dayText(order.auto_confirm_at) + '.'
}

/** The same date for the seller: when they are paid if the buyer says nothing. */
export function sellerPayoutLine(order) {
  if (!order || !order.auto_confirm_at) return ''
  const when = order.auto_confirm_at * 1000 <= Date.now() ? 'very soon' : 'on ' + dayText(order.auto_confirm_at)
  return "Waiting for the buyer to confirm. If they don't respond, you're paid automatically " + when + (Number(order.hold_days) > 2 ? " (new sellers' first sales are held " + order.hold_days + ' days after delivery).' : '.')
}

export function AcceptItem({ order, busy, onAccept, onProblem, compact }) {
  const [asking, setAsking] = useState(false)
  const pick = order.status === 'picked_up'
  const title = pick ? 'Did you pick it up OK?' : 'Did your item arrive OK?'
  const line = autoConfirmLine(order)
  return (
    <section className={'accept-card' + (compact ? ' is-compact' : '')} aria-labelledby={'accept-t-' + order.id} data-testid="accept-card">
      {!compact && <div id={'accept-t-' + order.id} className="accept-title">{title}</div>}
      {compact && <div id={'accept-t-' + order.id} className="accept-title is-small">{title}</div>}
      {!asking ? (
        <>
          <div className="accept-body">If everything is as described, tap Everything's OK and the seller is paid. If something is wrong, tell us and we'll help.</div>
          <div className="accept-actions">
            <button type="button" className="accept-btn is-primary" disabled={busy} onClick={() => setAsking(true)}>Everything's OK</button>
            <button type="button" className="accept-btn" disabled={busy} onClick={onProblem}>I have a problem</button>
          </div>
        </>
      ) : (
        <div role="group" aria-label="Confirm that everything is OK">
          <div className="accept-body"><b>Is everything OK with your order?</b> Once you confirm, the seller is paid right away and you can't open a claim.</div>
          <div className="accept-actions">
            <button type="button" className="accept-btn is-primary" disabled={busy} autoFocus onClick={async () => { await onAccept(); setAsking(false) }}>{busy ? 'Confirming…' : "Yes, everything's OK"}</button>
            <button type="button" className="accept-btn" disabled={busy} onClick={() => setAsking(false)}>Go back</button>
          </div>
        </div>
      )}
      {line ? <div className="accept-timer">{line}</div> : null}
    </section>
  )
}
