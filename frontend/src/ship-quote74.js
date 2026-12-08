export const SHIP_QUOTE_IDLE = { state: 'idle' }
// Pure helpers for the live shipping rate at checkout (no React, so they can be unit tested).

/** Which checkout screens get a live rate: one listing (not a bundle, cart or an order already made) with calculated shipping. */
export const wantsLiveShipRate = ({ cfg, cart, bundle, orderId, quote }) =>
  !!(cfg && cfg.ship_labels_enabled && !cart && !bundle && !orderId && quote && quote.lot
    && quote.lot.shipping_calc === 'placeholder' && quote.shipping_type !== 'pickup' && !(quote.items && quote.items.length))

/** The address body for POST /api/shipping/quote, or null while the address is not complete enough to price. */
export const shipQuoteAddress = (addressId, addr, issues) => {
  if (addressId) return { address_id: addressId }
  const a = addr || {}
  const blocking = Object.keys(issues || {}).filter(k => k !== 'name' && k !== 'zip_state')
  if (blocking.length) return null
  return { address: { ...a, name: String(a.name || '').trim() || 'Buyer' } }
}

