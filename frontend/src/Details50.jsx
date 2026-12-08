import { useState } from 'react'
import { OrderCard, fmtDate } from './AccountKit.jsx'
import { AcceptItem } from './Accept67.jsx'
import { apiJson, lotThumb, money, trackingUrl, formatShipAddr } from './lib.jsx'
import { buildTimeline, nextStep } from '../../shared/order-timeline.js'
import { SalesTaxReceiptRows, SalesTaxReceiptNote } from './SalesTax71.jsx'

// Feature 50: first-run empty states and the buyer's Order details page.

const tone = { info: ['#F3E6D4', '#5C4A3A'], action: ['#FBEBDD', '#7A3B16'], good: ['#E8F4EC', '#1C4A32'], warn: ['#FDECEA', '#7A1F16'] }

/** The buyer's page for one order: what is happening, what to do next, a timeline, what it cost, where it goes. */
export function OrderDetails({ order, loading, error, onBack, onAction, onClaim, onViewClaim, onReview, onCheckout, onReload, onMessageSeller, onOpenLot, onViewReturns }) {
  const [busy, setBusy] = useState(false)
  const [payError, setPayError] = useState('')
  if (!order) {
    return (
      <div className="order-details" style={{ minHeight: 360 }}>
        <button type="button" className="order-back" onClick={onBack}>‹ Purchases</button>
        <div style={{ padding: '24px 0', color: '#5C4A3A' }}>{loading ? 'Loading your order…' : (error || 'We could not find that order.')}</div>
      </div>
    )
  }
  const pickup = order.shipping_type === 'pickup'
  const steps = buildTimeline(order)
  const step = nextStep(order)
  const [bg, fg] = tone[step.tone] || tone.info
  const trackHref = order.tracking_url || trackingUrl(order.carrier, order.tracking_number)
  const act = async (action) => { setBusy(true); try { await onAction(order.id, action) } finally { setBusy(false) } }
  const pay = async () => {
    setBusy(true); setPayError('')
    try {
      const d = await apiJson('/api/orders/' + order.id + '/pay', { method: 'POST', json: true, body: '{}' })
      if (d.url) { window.location.assign(d.url); return }
      setPayError(d.error || 'Could not start the payment.')
    } catch { setPayError('Could not start the payment.') }
    setBusy(false)
  }
  const run = (k) => {
    if (k === 'checkout') return onCheckout && onCheckout({ orderId: order.id })
    if (k === 'pay') return pay()
    if (k === 'confirm') return act('confirm')
    if (k === 'track') return trackHref && window.open(trackHref, '_blank', 'noopener')
    if (k === 'claim') return onClaim && onClaim(order)
    if (k === 'viewclaim') return onViewClaim && onViewClaim(order.claim_id)
    if (k === 'message') return onMessageSeller && onMessageSeller(order)
    if (k === 'returns') return onViewReturns && onViewReturns()
    if (k === 'review') { const el = document.getElementById('order-review'); if (el) { el.scrollIntoView({ block: 'center' }); const f = el.querySelector('button, textarea'); if (f) f.focus() } }
    return null
  }
  const items = order.items || []
  return (
    <div className="order-details">
      <button type="button" className="order-back" onClick={onBack}>‹ Purchases</button>
      <section className="od-card od-top" aria-labelledby="od-title">
        <img src={lotThumb(order.image_keys)} alt="" width={88} height={88} className="od-thumb" />
        <div style={{ minWidth: 0, flex: 1 }}>
          <h2 id="od-title" className="od-title"><a href={'/item/' + order.lot_id} onClick={(e) => { if (onOpenLot) { e.preventDefault(); onOpenLot(order) } }}>{order.title}</a></h2>
          {order.line_label ? <div className="od-sub">{order.line_label}</div> : null}
          <div className="od-sub">Order #{order.id.slice(0, 8)} · placed {fmtDate(order.created_at)}{order.source === 'offer' ? ' · accepted offer' : order.source === 'auction' ? ' · auction won' : order.source === 'auction_bin' ? ' · Buy It Now' : ''}</div>
          <div className="od-sub">From <b>{order.seller_name || 'the seller'}</b></div>
        </div>
        <div className="od-total">{money(order.total)}</div>
      </section>

      {step.key === 'confirm' && (
        <AcceptItem order={order} busy={busy} onAccept={() => act('confirm')}
          onProblem={() => (order.can_claim ? run('claim') : run('message'))} />
      )}
      {step.key !== 'confirm' && <section className="od-next" role="status" aria-live="polite" style={{ background: bg, color: fg }}>
        <div className="od-next-title">{step.title}</div>
        <div className="od-next-body">{step.body}{step.key === 'checkout' && order.pay_by ? ' Please check out soon: unpaid orders are cancelled after a few days.' : ''}</div>
        {payError ? <div role="alert" style={{ color: '#A33B24', fontSize: 13, marginTop: 6 }}>{payError}</div> : null}
        {step.buttons.length > 0 && (
          <div className="od-next-actions">
            {step.buttons.map((b) => (
              <button type="button" key={b.key} disabled={busy} className={'od-btn' + (b.primary ? ' is-primary' : '')} onClick={() => run(b.key)}>{b.label}</button>
            ))}
          </div>
        )}
      </section>}

      <section className="od-card" aria-labelledby="od-tl">
        <h3 id="od-tl" className="od-h">Where it is</h3>
        <ol className="od-timeline">
          {steps.map((s) => (
            <li key={s.key} className={'od-step' + (s.done ? ' is-done' : '') + (s.current ? ' is-current' : '')} aria-current={s.current ? 'step' : undefined}>
              <span className="od-dot" aria-hidden="true">{s.done ? '✓' : ''}</span>
              <span className="od-step-text">
                <span className="od-step-label">{s.label}<span className="od-visually-hidden">{s.done ? ' (done)' : s.current ? ' (now)' : ' (not yet)'}</span></span>
                <span className="od-step-when">{s.at ? fmtDate(s.at) : (s.current ? 'In progress' : '')}</span>
                {s.key === 'shipped' && s.done && (order.carrier || order.tracking_number) ? (
                  <span className="od-step-when">{[order.carrier, order.tracking_number && ('Tracking ' + order.tracking_number)].filter(Boolean).join(' · ')}{trackHref && order.tracking_number ? <> · <a href={trackHref} target="_blank" rel="noopener noreferrer">Track package</a></> : null}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <div className="od-two">
        <section className="od-card" aria-labelledby="od-pay">
          <h3 id="od-pay" className="od-h">What you paid</h3>
          {items.length > 1 ? items.map((it) => (
            <div key={it.lot_id} className="od-line"><span>{it.title}{it.variant_label ? ' · ' + it.variant_label : ''}{it.quantity > 1 ? ' × ' + it.quantity : ''}</span><span>{money(it.price)}</span></div>
          )) : <div className="od-line"><span>Item</span><span>{money(order.amount + (order.discount || 0))}</span></div>}
          {order.discount > 0 ? <div className="od-line is-good"><span>Bundle discount ({order.discount_percent}%)</span><span>−{money(order.discount)}</span></div> : null}
          <div className="od-line"><span>Buyer Protection fee</span><span>{money(order.fee)}</span></div>
          <div className="od-line"><span>{pickup ? 'Local pickup' : 'Shipping'}</span><span>{order.shipping ? money(order.shipping) : 'Free'}</span></div>
          <SalesTaxReceiptRows order={order} />
          <div className="od-line is-total"><span>Total</span><span>{money(order.total)}</span></div>
        </section>
        <section className="od-card" aria-labelledby="od-ship">
          <h3 id="od-ship" className="od-h">{pickup ? 'Pickup' : 'Shipping to'}</h3>
          {pickup
            ? <div className="od-addr">Local pickup{order.pickup_city ? ' in ' + order.pickup_city : ''}. Message the seller to set a time.</div>
            : order.ship_line1 ? <div className="od-addr" style={{ whiteSpace: 'pre-line' }}>{formatShipAddr(order)}</div> : <div className="od-addr">Add an address when you check out.</div>}
          <button type="button" className="od-link" onClick={() => onMessageSeller && onMessageSeller(order)}>Message {order.seller_name || 'the seller'}</button>
        </section>
      </div>

      <SalesTaxReceiptNote order={order} />
      <section className="od-more" id="order-review" aria-label="Reviews, claims and returns">
        <OrderCard detail order={order} onAction={onAction} onClaim={onClaim} onViewClaim={onViewClaim} onReview={onReview} onCheckout={onCheckout} onReload={onReload} />
      </section>
      <p className="od-help">Buyer Protection: the seller is paid once you confirm your item is OK, or automatically 2 days after delivery if you don't respond (5 days for a seller's first sales). If it doesn't arrive, or isn't as described, open a claim before then.</p>
    </div>
  )
}
