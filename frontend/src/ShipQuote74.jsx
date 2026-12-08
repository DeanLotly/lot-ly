// Live shipping rate at checkout for listings whose shipping is "calculated". Needs ship_labels_enabled from /api/config
// (an EasyPost key on the API); with no key nothing here runs and checkout looks exactly as it did.
import { useEffect, useState } from 'react'
import { apiFetch, authHeaders } from './lib.jsx'
import { SHIP_QUOTE_IDLE, shipQuoteAddress } from './ship-quote74.js'

export function useLiveShipRate({ enabled, lotId, addressId, addr, issues }) {
  const [res, setRes] = useState(SHIP_QUOTE_IDLE)
  const target = enabled ? shipQuoteAddress(addressId, addr, issues) : null
  const key = target ? JSON.stringify([lotId, target]) : ''
  useEffect(() => {
    if (!key) { setRes(SHIP_QUOTE_IDLE); return }
    let stop = false
    setRes({ state: 'loading' })
    const t = setTimeout(() => {
      apiFetch('/api/shipping/quote', { method: 'POST', json: true, headers: authHeaders(true), body: JSON.stringify({ lot_id: lotId, ...JSON.parse(key)[1] }) })
        .then(r => r.json()).then(d => {
          if (stop) return
          if (d && d.enabled && d.ok && Number.isFinite(Number(d.cents))) setRes({ state: 'ok', cents: Number(d.cents), service: d.service || 'USPS', days: d.days || null })
          else setRes({ state: 'unavailable' })
        }).catch(() => { if (!stop) setRes({ state: 'unavailable' }) })
    }, 500)
    return () => { stop = true; clearTimeout(t) }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return res
}

/** One calm line under the Shipping row. The row keeps its height while the rate loads so nothing jumps. */
export function ShipRateNote({ live }) {
  let text = 'Add your address to see the exact shipping price.'
  if (live.state === 'loading') text = 'Checking the shipping price…'
  else if (live.state === 'ok') text = 'Exact price for your address · ' + live.service + (live.days ? ', about ' + live.days + (live.days === 1 ? ' day' : ' days') : '')
  else if (live.state === 'unavailable') text = "We couldn't check the exact price, so the estimate above applies."
  return <div className="ship-rate-note" data-testid="ship-rate-note" aria-live="polite" style={{ fontSize: 12, color: '#5C4A3A', marginTop: 2, minHeight: 18 }}>{text}</div>
}
