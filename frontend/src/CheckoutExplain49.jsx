// Feature 49: plain-language helpers for checkout. One short line per fee, and a "How this works" panel that opens on
// demand. Wording matches the item page so a buyer never reads two different explanations of the same thing.
import { useState } from 'react'
import { BUYER_PROTECTION_HELP, FEE_HELP } from '../../shared/help.js'

export const FEE_LINE = "Covers a full refund if it doesn't arrive or isn't as described."
export const pickupText = (city) => city ? 'Pick up in ' + city + '. No shipping address needed.' : 'Arrange pickup with the seller. No shipping address needed.'

// "How you'll get it", shown before the prices so the buyer knows what happens before they read the total.
export function DeliveryChoice({ pickup, city, shippingLabel, shippingCents, bundle }) {
  return (
    <div className="delivery-choice" role="group" aria-label="How you'll get it" style={{ marginBottom: 12, padding: '10px 12px', background: '#FBF6EE', border: '1px solid #E6D4BE', borderRadius: 10, fontSize: 13 }}>
      <div style={{ fontSize: 12, fontWeight: 700, color: '#5C4A3A', marginBottom: 4 }}>How you'll get it</div>
      {pickup ? (
        <>
          <div style={{ fontWeight: 600 }}>🏠 Local pickup</div>
          <div style={{ color: '#5C4A3A', marginTop: 2 }}>{pickupText(city)}</div>
        </>
      ) : (
        <>
          <div style={{ fontWeight: 600 }}>📦 Shipped to you · {shippingCents ? '$' + (shippingCents / 100).toFixed(2) + ' shipping' : 'Free shipping'}</div>
          <div style={{ color: '#5C4A3A', marginTop: 2 }}>{bundle ? 'One package or more from the same seller, with one shipping charge.' : (shippingLabel && !/^free shipping$/i.test(shippingLabel) ? shippingLabel + '. ' : '')}Add your address below.</div>
        </>
      )}
    </div>
  )
}

export function HowThisWorks({ pickup }) {
  const [open, setOpen] = useState(false)
  const row = { margin: '0 0 8px', lineHeight: 1.5 }
  return (
    <div className="how-this-works" style={{ marginTop: 8 }}>
      <button type="button" aria-expanded={open} aria-controls="how-this-works-panel" onClick={() => setOpen(o => !o)}
        style={{ background: 'none', border: 'none', padding: '8px 0', minHeight: 44, color: '#1b6b45', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <span aria-hidden="true" style={{ display: 'inline-block', transform: open ? 'rotate(90deg)' : 'none', transition: 'transform .15s' }}>›</span> How this works
      </button>
      {open && (
        <div id="how-this-works-panel" style={{ fontSize: 13, color: '#333', paddingTop: 2 }}>
          <p style={row}><b>What you pay.</b> The item, the Buyer Protection fee{pickup ? '' : ' and shipping'}. That's all. The fee is 5% of the item price plus $0.70.</p>
          <p style={row}><b>When the seller is paid.</b> Only after you confirm your item arrived{pickup ? ' (or you collected it)' : ''}. If you don't confirm, it happens by itself 2 days after delivery (5 days for a seller's first sales).</p>
          <p style={row}><b>If something is wrong.</b> If it doesn't arrive or isn't as described, open a claim before then (2 days after delivery, or 5 for a seller's first sales) for a full refund.</p>
          <p style={{ ...row, marginBottom: 0 }}><a href={BUYER_PROTECTION_HELP} style={{ color: '#1b6b45' }}>How Buyer Protection works</a> · <a href={FEE_HELP} style={{ color: '#1b6b45' }}>Fees</a></p>
        </div>
      )}
    </div>
  )
}
