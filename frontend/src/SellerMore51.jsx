import { lotThumb, money, parseTiers } from './lib.jsx'
import { CombinedShipNote } from './Away46.jsx'
import { bundlePrompt } from '../../shared/bundle-prompt.js'

// Feature 51: "More from this seller" with a bundle prompt on the item page, and the Favorites list with price-drop cues.

const hasVariants = (v) => (Array.isArray(v) ? v.length > 0 : (typeof v === 'string' && v.length > 2))
const canBundle = (it) => it && it.listing_type === 'fixed' && (!it.status || it.status === 'active') && !it.seller_is_demo && !it.seller_away && !hasVariants(it.variant_dims)

export function MoreFromSeller({ lot, items, cart, onOpen, onSeeAll }) {
  const list = (items || []).filter((l) => l.id !== lot.id)
  if (!list.length) return null
  const seller = lot.seller_name || 'this seller'
  const tiers = parseTiers(lot.seller_bundle_tiers)
  const inCartOf = (id) => !!(cart && cart.has && cart.has(id))
  // Count this seller's items already in the cart (this listing plus the others on this rail).
  const sellerIds = [lot.id, ...list.map((l) => l.id)]
  const inCart = sellerIds.filter((id) => inCartOf(id)).length
  const bundleable = list.some(canBundle) && lot.listing_type === 'fixed' && !lot.seller_is_demo && !lot.seller_away
  const prompt = bundleable ? bundlePrompt(tiers, inCart) : null
  const inTray = (id) => inCartOf(id)
  return (
    <section className="more-seller" aria-labelledby="more-seller-h" style={{ margin: '4px 0 18px', minWidth: 0, maxWidth: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
        <h3 id="more-seller-h" style={{ fontSize: 16, fontWeight: 700, margin: 0, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>More from {seller}</h3>
        {onSeeAll ? <button type="button" onClick={onSeeAll} style={{ background: 'none', border: 'none', color: '#9E3B12', fontSize: 14, fontWeight: 600, cursor: 'pointer', padding: '10px 0', minHeight: 44, flex: '0 0 auto' }}>See all</button> : null}
      </div>
      {prompt ? (
        <div className="bundle-prompt" data-kind={prompt.kind} role="status" style={{ fontSize: 13, color: '#5a4a1f', background: prompt.kind === 'earned' ? '#E8F4EC' : '#faf6ea', border: '1px solid ' + (prompt.kind === 'earned' ? '#bcdcc6' : '#ead9a8'), borderRadius: 10, padding: '8px 12px', marginBottom: 10, lineHeight: 1.45 }}>
          <span aria-hidden="true">🧺 </span>{prompt.text}
        </div>
      ) : null}
      {bundleable && inBundle === 0 ? <CombinedShipNote stored={lot.seller_combined_ship} flatCents={lot.seller_bundle_ship_cents} style={{ marginBottom: 10 }} /> : null}
      <div role="list" aria-label={'More from ' + seller} style={{ display: 'flex', gap: 10, overflowX: 'auto', paddingBottom: 6, WebkitOverflowScrolling: 'touch', maxWidth: '100%' }}>
        {list.map((it) => {
          const bundled = inTray(it.id)
          const addable = bundleable && canBundle(it)
          return (
            <div role="listitem" key={it.id} style={{ width: 140, flex: '0 0 140px' }}>
              <button type="button" onClick={() => onOpen && onOpen(it)} aria-label={`${it.title}, ${money(it.current_bid)}`} style={{ display: 'block', width: '100%', padding: 0, border: 'none', background: 'none', textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }}>
                <span style={{ display: 'block', height: 140, borderRadius: 10, overflow: 'hidden', background: '#f0ebe6' }}>
                  <img src={lotThumb(it.image_keys)} alt="" width="140" height="140" loading="lazy" decoding="async" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                </span>
                <span style={{ display: 'block', fontSize: 12, fontWeight: 600, marginTop: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}</span>
                <span style={{ display: 'block', fontSize: 12, color: '#4a3d30' }}>{money(it.current_bid)}</span>
              </button>
              {addable && cart ? (
                <button type="button" className="more-seller-cart" aria-pressed={bundled} onClick={async () => {
                  if (bundled) { if (cart.remove) await cart.remove(it.id); return }
                  const r = await cart.add(it)
                  if (r && r.error && typeof cart.onError === 'function') cart.onError(r.error)
                }} style={{ marginTop: 6, width: '100%', minHeight: 44, borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', border: '1px solid ' + (bundled ? '#22180F' : '#e6dcc6'), background: bundled ? '#22180F' : '#f8f4ec', color: bundled ? '#fff' : '#22180F' }}>
                  {bundled ? 'In cart ✓' : 'Add to cart'}
                </button>
              ) : null}
            </div>
          )
        })}
      </div>
    </section>
  )
}

/** Favorites page rows: a photo, the price, and a clear "price dropped" cue; dropped items first. */
export function FavoriteRows({ lots, onOpen, nowSec }) {
  const now = nowSec || Math.floor(Date.now() / 1000)
  const dropped = (l) => {
    if (l.status && l.status !== 'active') return false
    if (l.on_sale && Number(l.sale_price) > 0 && Number(l.sale_price) < Number(l.original_price || l.current_bid) && Number(l.sale_ends_at) > now) return true
    return Number(l.price_dropped_at) > 0 && Number(l.previous_price) > Number(l.current_bid) && now - Number(l.price_dropped_at) < 7 * 86400
  }
  const sorted = [...(lots || [])].sort((a, b) => Number(dropped(b)) - Number(dropped(a)))
  const nDrops = sorted.filter(dropped).length
  return (
    <div>
      {nDrops > 0 ? <div role="status" style={{ fontSize: 13, color: '#7A3B16', background: '#FBEBDD', borderRadius: 10, padding: '8px 12px', marginBottom: 10 }}>{nDrops === 1 ? '1 favorite dropped in price' : `${nDrops} favorites dropped in price`}</div> : null}
      <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 8 }}>
        {sorted.map((l) => {
          const d = dropped(l)
          const saleOn = !!(l.on_sale && Number(l.sale_price) > 0 && Number(l.sale_price) < Number(l.original_price || l.current_bid))
          const was = saleOn ? (l.original_price || l.current_bid) : l.previous_price
          const nowP = saleOn ? l.sale_price : l.current_bid
          const off = d ? Math.round(((was - nowP) / was) * 100) : 0
          const gone = l.status && l.status !== 'active'
          return (
            <li key={l.id}>
              <button type="button" onClick={() => onOpen(l)} style={{ display: 'flex', gap: 12, alignItems: 'center', width: '100%', textAlign: 'left', background: '#fff', border: '1px solid ' + (d ? '#f0c9a8' : '#eee'), borderRadius: 12, padding: 10, cursor: 'pointer', font: 'inherit', color: 'inherit', minHeight: 64 }}>
                <img src={lotThumb(l.image_keys)} alt="" width="56" height="56" loading="lazy" decoding="async" style={{ width: 56, height: 56, borderRadius: 8, objectFit: 'cover', background: '#f0ebe6', flex: '0 0 56px' }} />
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: 'block', fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{l.title}</span>
                  <span style={{ display: 'block', fontSize: 13, color: '#4a3d30' }}>
                    {gone ? (l.status === 'sold' ? 'Sold' : 'No longer available') : (
                      <>{d ? <s style={{ color: '#6b6b6b', marginRight: 6 }}>{money(was)}</s> : null}<b>{money(nowP)}</b></>
                    )}
                  </span>
                </span>
                {d && !gone ? <span style={{ fontSize: 12, fontWeight: 700, color: '#7A3B16', background: '#FFE9D6', borderRadius: 999, padding: '4px 10px', flex: '0 0 auto' }}>{off > 0 ? `${off}% off` : 'Price dropped'}</span> : null}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
