// Feature 60: the multi-seller cart.
// Feature 62: Save for later, and a quantity stepper for listings with stock above 1.
//  - useCart(): the shopper's cart. Signed in, it lives on the server (up to 50 items). Signed out, it lives in this browser
//    (localStorage) and is merged into the saved cart when they sign in.
//  - CartIcon: the bag in the header with a count.
//  - CartPage: items grouped by seller, each with its own subtotal and shipping, then one grand total. Saved for later sits below.
//  - CartCheckoutSummary: what the checkout panel shows for a cart (one order per seller).
import { useCallback, useEffect, useRef, useState } from 'react'
import { HeaderIcon } from './HeaderNav50.jsx'
import { apiFetch, authHeaders, getToken, lotThumb, money } from './lib.jsx'
import { AccountEmpty } from './Empty50.jsx'
import { cartBundleNudge } from '../../shared/bundle-prompt.js'
import { isLatestQuote } from '../../shared/cart-quote.js'

export const CART_MAX = 50
const LOCAL_KEY = 'lotly-cart'


const readLocal = () => {
  try {
    const v = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]')
    return Array.isArray(v) ? v.filter((i) => i && typeof i.lot_id === 'string').slice(0, CART_MAX) : []
  } catch { return [] }
}
const writeLocal = (items) => {
  try { if (items.length) localStorage.setItem(LOCAL_KEY, JSON.stringify(items)); else localStorage.removeItem(LOCAL_KEY) } catch {}
}
// Only what the signed-out cart page needs to draw a row.
const slim = (lot, variantId) => ({
  lot_id: lot.id, variant_id: variantId || null, title: lot.title, image_keys: lot.image_keys,
  price: lot.on_sale && lot.sale_price != null ? lot.sale_price : lot.current_bid,
  seller_id: lot.seller_id, seller_name: lot.seller_name || 'Seller', qty: 1,
})

export const bagIcon = (
  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M5.5 8h13l-1 11.2a1 1 0 0 1-1 .8H7.5a1 1 0 0 1-1-.8L5.5 8Z" /><path d="M9 10.5V7a3 3 0 0 1 6 0v3.5" />
  </svg>
)

export function CartIcon({ count, active, onGo }) {
  return <HeaderIcon label="Cart" countWord={count === 1 ? 'item' : 'items'} className="hdr-cart" count={count} active={active} onClick={onGo}>{bagIcon}</HeaderIcon>
}

const unitCount = (items) => (items || []).reduce((n, i) => n + Math.max(1, Number(i.qty) || 1), 0)

/** The cart state for the whole app. `user` is the signed-in user (or null). */
export function useCart({ user, onToast }) {
  const [items, setItems] = useState(() => (getToken() ? [] : readLocal()))
  const [rev, setRev] = useState(0)
  const userId = user && user.id
  const toast = useRef(onToast)
  toast.current = onToast
  const bump = () => setRev((r) => r + 1)
  const apply = (d) => { if (d && d.items) setItems(d.items); bump() }

  // Signed in: merge a browser cart (once), then read the saved one. Signed out: show the browser cart.
  useEffect(() => {
    if (!userId) { setItems(readLocal()); return }
    let off = false
    ;(async () => {
      try {
        const local = readLocal()
        let d
        if (local.length) {
          const r = await apiFetch('/api/cart/merge', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ items: local.map((i) => ({ lot_id: i.lot_id, variant_id: i.variant_id })) }) })
          d = await r.json()
          if (r.ok) {
            writeLocal([])
            if (!off && d.added > 0 && toast.current) toast.current(d.added === 1 ? 'Added the item from your cart to your account' : `Added ${d.added} items from your cart to your account`)
          }
        }
        if (!d || d.error) d = await (await apiFetch('/api/cart', { headers: authHeaders() })).json()
        if (!off && d && d.items) { setItems(d.items); bump() }
      } catch { /* the cart just stays empty until the next try */ }
    })()
    return () => { off = true }
  }, [userId])

  const has = useCallback((lotId) => items.some((i) => i.lot_id === lotId), [items])

  /** Returns { ok } or { error }. Signed out, it saves in this browser. */
  const add = async (lot, opts = {}) => {
    if (!lot || !lot.id) return { error: 'Pick an item first' }
    if (!getToken()) {
      const cur = readLocal()
      if (cur.some((i) => i.lot_id === lot.id)) return { ok: true, already: true }
      if (cur.length >= CART_MAX) return { error: `Your cart is full (${CART_MAX} items). Check out or remove something first.` }
      const next = [...cur, slim(lot, opts.variantId)]
      writeLocal(next); setItems(next); bump()
      return { ok: true }
    }
    try {
      const r = await apiFetch('/api/cart/items', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ lot_id: lot.id, variant_id: opts.variantId || undefined }) })
      const d = await r.json()
      if (!r.ok || d.error) return { error: d.error || 'Could not add to your cart' }
      apply(d)
      return { ok: true }
    } catch { return { error: 'Could not add to your cart. Check your connection and try again.' } }
  }

  const remove = async (lotId) => {
    if (!getToken()) {
      const next = readLocal().filter((i) => i.lot_id !== lotId)
      writeLocal(next); setItems(next); bump()
      return { ok: true }
    }
    setItems((cur) => cur.filter((i) => i.lot_id !== lotId))
    try {
      const r = await apiFetch('/api/cart/items/' + encodeURIComponent(lotId), { method: 'DELETE', headers: authHeaders() })
      const d = await r.json()
      apply(d)
      return { ok: true }
    } catch { bump(); return { error: 'Could not remove that item' } }
  }

  const save = async (lotId) => {
    if (!getToken()) return { needAuth: true }
    try {
      const r = await apiFetch('/api/cart/items/' + encodeURIComponent(lotId) + '/save', { method: 'POST', headers: authHeaders() })
      const d = await r.json()
      if (!r.ok || d.error) return { error: d.error || 'Could not save that item for later' }
      apply(d)
      return { ok: true }
    } catch { return { error: 'Could not save that item for later' } }
  }

  const unsave = async (lotId) => {
    if (!getToken()) return { needAuth: true }
    try {
      const r = await apiFetch('/api/cart/items/' + encodeURIComponent(lotId) + '/unsave', { method: 'POST', headers: authHeaders() })
      const d = await r.json()
      if (!r.ok || d.error) return { error: d.error || 'Could not move that item to your cart' }
      apply(d)
      return { ok: true }
    } catch { return { error: 'Could not move that item to your cart' } }
  }

  const setQty = async (lotId, qty) => {
    if (!getToken()) return { error: 'Sign in to change the quantity' }
    try {
      const r = await apiFetch('/api/cart/items/' + encodeURIComponent(lotId) + '/qty', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ qty }) })
      const d = await r.json()
      if (!r.ok || d.error) return { error: d.error || 'Could not update the quantity' }
      apply(d)
      return { ok: true }
    } catch { return { error: 'Could not update the quantity' } }
  }

  /** Re-read the saved cart (after checkout, or when the cart page dropped sold items). */
  const reload = async () => {
    if (!getToken()) { setItems(readLocal()); bump(); return }
    try {
      const d = await (await apiFetch('/api/cart', { headers: authHeaders() })).json()
      if (d.items) setItems(d.items)
    } catch {}
    bump()
  }

  return { items, count: unitCount(items), rev, has, add, remove, save, unsave, setQty, reload }
}

const row = { display: 'flex', justifyContent: 'space-between', gap: 12 }

function QtyStepper({ qty, max, disabled, onChange, title }) {
  if (!max || max <= 1) return null
  const n = Math.max(1, Number(qty) || 1)
  return (
    <div className="cart-qty" role="group" aria-label={'Quantity for ' + (title || 'item')}>
      <button type="button" disabled={disabled || n <= 1} onClick={() => onChange(n - 1)} aria-label={'Lower quantity of ' + (title || 'item')}>−</button>
      <span className="cart-qty-n" aria-live="polite">{n}</span>
      <button type="button" disabled={disabled || n >= max} onClick={() => onChange(n + 1)} aria-label={'Raise quantity of ' + (title || 'item')}>+</button>
    </div>
  )
}

function Line({ it, onOpen, onRemove, onSave, onUnsave, onQty, onNeedAuth, busy, saved }) {
  const id = it.id || it.lot_id
  const qty = Math.max(1, Number(it.qty) || 1)
  const unit = it.unit_price != null ? it.unit_price : (qty > 1 && it.price != null ? Math.round(it.price / qty) : it.price)
  return (
    <div className="cart-line">
      <button type="button" className="cart-thumb" onClick={() => onOpen && onOpen(id)} aria-label={'Open ' + (it.title || 'item')}>
        <img src={lotThumb(it.image_keys)} alt="" width="64" height="64" loading="lazy" decoding="async" />
      </button>
      <div className="cart-line-main">
        <button type="button" className="cart-line-title" onClick={() => onOpen && onOpen(id)}>{it.title}</button>
        {it.variant_label ? <div className="cart-line-sub">{it.variant_label}</div> : null}
        {qty > 1 && unit != null ? <div className="cart-line-sub">{money(unit)} each</div> : null}
        <div className="cart-line-actions">
          {onQty ? <QtyStepper qty={qty} max={it.max_qty} disabled={busy} onChange={(n) => onQty(id, n)} title={it.title} /> : null}
          {saved && onUnsave ? <button type="button" className="cart-remove" disabled={busy} onClick={() => onUnsave(id)}>Move to cart</button> : null}
          {!saved && onSave ? <button type="button" className="cart-remove" disabled={busy} onClick={() => onSave(id)}>Save for later</button> : null}
          {!saved && !onSave && onNeedAuth ? <button type="button" className="cart-remove" disabled={busy} onClick={onNeedAuth}>Save for later</button> : null}
          {onRemove ? <button type="button" className="cart-remove" disabled={busy} onClick={() => onRemove(id)} aria-label={'Remove ' + (it.title || 'item') + (saved ? ' from Saved for later' : ' from your cart')}>Remove</button> : null}
        </div>
      </div>
      <div className="cart-line-price">{it.price != null ? money(it.price) : ''}</div>
    </div>
  )
}

/** One seller's block on the cart page. */
function SellerGroup({ g, onOpen, onRemove, onSave, onQty, onSeller, busy }) {
  const nudge = !g.error ? cartBundleNudge(g.tiers, g.item_count, g.seller_name) : null
  return (
    <section className="cart-group" aria-label={'Items from ' + g.seller_name} data-seller={g.seller_id}>
      <div className="cart-group-head">
        <span className="cart-group-label">From</span>
        <button type="button" className="cart-seller" onClick={() => onSeller && onSeller(g.seller_id)}>{g.seller_name}</button>
        <span className="cart-group-count">{g.item_count} {g.item_count === 1 ? 'item' : 'items'}</span>
      </div>
      {g.error ? <div role="alert" className="cart-group-error">{g.error} You can remove these items, or come back to this order later.</div> : null}
      <div>{g.items.map((it) => <Line key={it.id} it={it} onOpen={onOpen} onRemove={onRemove} onSave={onSave} onQty={onQty} busy={busy} />)}</div>
      {!g.error ? (
        <div className="cart-group-sum">
          <div style={row}><span>Subtotal</span><span>{money(g.subtotal)}</span></div>
          {g.discount > 0 ? <div className="cart-save" style={row}><span>Bundle discount ({g.discount_percent}%)</span><span>−{money(g.discount)}</span></div> : null}
          <div style={row}><span>{g.shipping_type === 'pickup' ? 'Local pickup' : (g.item_count > 1 ? 'Combined shipping' : 'Shipping')}</span><span>{g.shipping ? money(g.shipping) : 'Free'}</span></div>
          {g.shipping_label && !/^free (combined )?shipping$/i.test(g.shipping_label) && g.shipping_type !== 'pickup' ? <div className="cart-sub-note">{g.shipping_label}</div> : null}
          {g.shipping_saved > 0 ? <div className="cart-save cart-sub-note">Combined shipping saves you {money(g.shipping_saved)}.</div> : null}
          {nudge && nudge.kind === 'next' ? (
            <button type="button" className="cart-bundle-nudge" onClick={() => onSeller && onSeller(g.seller_id)}>{nudge.text}</button>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}

/** The totals box shared by the cart page and the cart checkout. */
export function CartTotals({ totals }) {
  return (
    <div className="cart-totals">
      <div style={row}><span>Items ({totals.item_count})</span><span>{money(totals.subtotal)}</span></div>
      {totals.discount > 0 ? <div className="cart-save" style={row}><span>Bundle discounts</span><span>−{money(totals.discount)}</span></div> : null}
      <div style={row}><span>Shipping</span><span>{totals.shipping ? money(totals.shipping) : 'Free'}</span></div>
      <div style={row}><span>Buyer Protection fee</span><span>{money(totals.fee)}</span></div>
      <div className="cart-grand" style={row}><span>Total</span><span>{money(totals.total)}</span></div>
      <div className="cart-sub-note">{totals.order_count > 1 ? `${totals.order_count} orders, one for each seller.` : 'One order.'} You won't be charged yet.</div>
    </div>
  )
}

/** Plain notes for items that left the cart. */
export function RemovedNotes({ removed }) {
  if (!removed || !removed.length) return null
  return (
    <div className="cart-removed" role="status" aria-live="polite">
      {removed.map((r) => <div key={r.lot_id + (r.note || '')}>{r.note}</div>)}
    </div>
  )
}

function SavedSection({ items, onOpen, onRemove, onUnsave, busy }) {
  if (!items || !items.length) return null
  return (
    <section className="cart-saved" aria-label="Saved for later">
      <h2 className="cart-saved-title">Saved for later <span className="cart-title-count">{items.length} {items.length === 1 ? 'item' : 'items'}</span></h2>
      <div className="cart-group">
        {items.map((it) => <Line key={it.lot_id || it.id} it={it} onOpen={onOpen} onRemove={onRemove} onUnsave={onUnsave} busy={busy} saved />)}
      </div>
    </section>
  )
}

export function CartPage({ user, cart, onOpenLot, onSeller, onCheckout, onNeedAuth, onBrowse }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(!!user)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notes, setNotes] = useState([])
  const userId = user && user.id

  // A quote that started before the guest cart was merged can finish after the quote that includes the merged item.
  // Ignore any response that is not from the latest request, so the page does not stay on "Your cart is empty".
  const quoteSeq = useRef(0)
  const load = useCallback(async () => {
    const seq = ++quoteSeq.current
    try {
      const r = await apiFetch('/api/cart/quote', { headers: authHeaders() })
      const d = await r.json()
      if (!isLatestQuote(seq, quoteSeq.current)) return
      if (d.error) { setError(d.error); return }
      setError('')
      setData(d)
      if (d.removed && d.removed.length) { setNotes((n) => [...n, ...d.removed.filter((x) => !n.some((y) => y.lot_id === x.lot_id && y.note === x.note))]); cart.reload() }
    } catch { if (isLatestQuote(seq, quoteSeq.current)) setError('Could not load your cart. Please try again.') }
    if (isLatestQuote(seq, quoteSeq.current)) setLoading(false)
  }, [userId])

  // Quote on open and after every add or remove (cart.rev changes), never in a loop.
  const first = useRef(true)
  useEffect(() => {
    if (!userId) return
    if (first.current) { first.current = false; setLoading(true) }
    load()
  }, [userId, cart.rev])

  const remove = async (lotId) => {
    setBusy(true)
    await cart.remove(lotId)
    setBusy(false)
  }
  const save = async (lotId) => {
    setBusy(true)
    const r = await cart.save(lotId)
    if (r && r.error) setError(r.error)
    setBusy(false)
  }
  const unsave = async (lotId) => {
    setBusy(true)
    const r = await cart.unsave(lotId)
    if (r && r.error) setError(r.error)
    setBusy(false)
  }
  const setQty = async (lotId, qty) => {
    setBusy(true)
    const r = await cart.setQty(lotId, qty)
    if (r && r.error) setError(r.error)
    setBusy(false)
  }

  // ---- Signed out: show what is in this browser, grouped by seller. Sign in to see shipping, totals, and Save for later.
  if (!user) {
    const bySeller = []
    for (const it of cart.items) {
      let g = bySeller.find((x) => x.seller_id === it.seller_id)
      if (!g) { g = { seller_id: it.seller_id, seller_name: it.seller_name || 'Seller', items: [] }; bySeller.push(g) }
      g.items.push({ id: it.lot_id, title: it.title, image_keys: it.image_keys, price: it.price })
    }
    if (!bySeller.length) {
      return <div className="cart-page"><h1 className="cart-title">Your cart</h1><AccountEmpty title="Your cart is empty" body="Add things from any seller. You can check out with several sellers at once." primary={{ label: 'Browse listings', onClick: onBrowse }} /></div>
    }
    return (
      <div className="cart-page">
        <h1 className="cart-title">Your cart</h1>
        <div className="cart-layout">
          <div className="cart-groups">
            {bySeller.map((g) => (
              <section key={g.seller_id} className="cart-group" aria-label={'Items from ' + g.seller_name} data-seller={g.seller_id}>
                <div className="cart-group-head"><span className="cart-group-label">From</span><span className="cart-seller">{g.seller_name}</span><span className="cart-group-count">{g.items.length} {g.items.length === 1 ? 'item' : 'items'}</span></div>
                <div>{g.items.map((it) => <Line key={it.id} it={it} onOpen={onOpenLot} onRemove={remove} onNeedAuth={onNeedAuth} busy={busy} />)}</div>
                <div className="cart-group-sum">
                  <div style={row}><span>Subtotal</span><span>{money(g.items.reduce((n, i) => n + (i.price || 0), 0))}</span></div>
                  <div className="cart-sub-note">Shipping is worked out when you sign in.</div>
                </div>
              </section>
            ))}
          </div>
          <aside className="cart-side">
            <div className="cart-totals">
              <div className="cart-sub-note">Sign in to see shipping and your total. Your cart is saved and comes with you.</div>
            </div>
            <button type="button" className="cart-checkout" onClick={onNeedAuth}>Sign in or create an account</button>
          </aside>
        </div>
      </div>
    )
  }

  if (loading && !data) return <div className="cart-page"><h1 className="cart-title">Your cart</h1><div className="cart-loading" style={{ minHeight: 220 }} role="status">Loading your cart…</div></div>
  const groups = (data && data.groups) || []
  const saved = (data && data.saved) || []
  if (!groups.length && !saved.length) {
    return (
      <div className="cart-page">
        <h1 className="cart-title">Your cart</h1>
        <RemovedNotes removed={notes} />
        {error ? <div role="alert" className="cart-error">{error}</div> : null}
        <AccountEmpty title="Your cart is empty" body="Add things from any seller. You can check out with several sellers at once." primary={{ label: 'Browse listings', onClick: onBrowse }} />
      </div>
    )
  }
  const totals = data.totals || { order_count: 0, item_count: 0, total: 0 }
  const ready = totals.order_count > 0
  return (
    <div className="cart-page">
      <h1 className="cart-title">Your cart {groups.length ? <span className="cart-title-count">{data.count} {data.count === 1 ? 'item' : 'items'}</span> : null}</h1>
      <RemovedNotes removed={notes} />
      {error ? <div role="alert" className="cart-error">{error}</div> : null}
      <div className="cart-layout">
        <div className="cart-groups">
          {groups.length ? groups.map((g) => <SellerGroup key={g.seller_id} g={g} onOpen={onOpenLot} onRemove={remove} onSave={save} onQty={setQty} onSeller={onSeller} busy={busy} />) : <p className="cart-saved-empty-note">Your cart is empty. Items you saved for later are below.</p>}
          <SavedSection items={saved} onOpen={onOpenLot} onRemove={remove} onUnsave={unsave} busy={busy} />
        </div>
        <aside className="cart-side">
          {groups.length ? (
            <>
              {ready ? <CartTotals totals={totals} /> : <div className="cart-totals"><div className="cart-sub-note">None of these can be checked out right now.</div></div>}
              <button type="button" className="cart-checkout" disabled={!ready || busy} onClick={() => onCheckout(totals)}>{ready ? `Check out · ${money(totals.total)}` : 'Check out'}</button>
              {groups.some((g) => g.error) && ready ? <div className="cart-sub-note" style={{ marginTop: 8 }}>Orders with a problem are left out. They stay in your cart.</div> : null}
            </>
          ) : null}
        </aside>
      </div>
    </div>
  )
}

/** Inside the checkout panel: each seller's order, then the grand total. */
export function CartCheckoutSummary({ quote }) {
  const groups = (quote.groups || []).filter((g) => !g.error)
  return (
    <>
      <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 2 }}>{groups.length > 1 ? `${groups.length} orders, one for each seller` : 'Your order'}</div>
      <div style={{ fontSize: 12, color: '#6b6b6b', marginBottom: 8 }}>{quote.totals.item_count} {quote.totals.item_count === 1 ? 'item' : 'items'} in total</div>
      {groups.map((g) => (
        <div key={g.seller_id} className="cart-co-group" data-seller={g.seller_id}>
          <div className="cart-co-seller">From {g.seller_name}</div>
          {g.items.map((it) => (
            <div key={it.id} style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '4px 0' }}>
              <img src={lotThumb(it.image_keys)} alt="" width="36" height="36" style={{ width: 36, height: 36, borderRadius: 6, objectFit: 'cover', background: '#f0ebe6' }} loading="lazy" decoding="async" />
              <div style={{ flex: 1, minWidth: 0, fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.title}{it.variant_label ? <span style={{ color: '#5C4A3A' }}> · {it.variant_label}</span> : null}{it.qty > 1 ? <span style={{ color: '#5C4A3A' }}> · × {it.qty}</span> : null}</div>
              <div style={{ fontSize: 13 }}>{money(it.price)}</div>
            </div>
          ))}
          <div className="cart-co-sum">
            {g.discount > 0 ? <div className="cart-save" style={row}><span>Bundle discount ({g.discount_percent}%)</span><span>−{money(g.discount)}</span></div> : null}
            <div style={row}><span>{g.shipping_type === 'pickup' ? 'Local pickup' : 'Shipping'}</span><span>{g.shipping ? money(g.shipping) : 'Free'}</span></div>
            <div style={{ ...row, fontWeight: 600 }}><span>Order total</span><span>{money(g.total)}</span></div>
          </div>
        </div>
      ))}
    </>
  )
}
