import { useEffect, useState } from 'react'
import { apiFetch, authHeaders, money, miniBtn, miniBtnDark } from './lib.jsx'
import { SALE_MAX_DAYS, saleEndsLabel, saleTagLabel } from '../../shared/shop-sale.js'

const PERCENTS = [5, 10, 15, 20, 25, 30, 40, 50]

/** Selling → My listings: start a shop-wide sale, or end one early. List prices stay as they are. */
export function ShopSalePanel({ lots, onChanged }) {
  const [sale, setSale] = useState(null)
  const [loaded, setLoaded] = useState(false)
  const [percent, setPercent] = useState(20)
  const [days, setDays] = useState(7)
  const [floor, setFloor] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState(false)

  const load = () => apiFetch('/api/shop/sale', { headers: authHeaders() })
    .then((r) => r.json())
    .then((d) => { setSale(d.sale || null); setLoaded(true); if (d.sale && d.sale.percent) setPercent(d.sale.percent) })
    .catch(() => setLoaded(true))

  useEffect(() => { load() }, [])

  const activeLots = (lots || []).filter((l) => l.status === 'active' && (!l.listing_type || l.listing_type === 'fixed'))
  const previewN = activeLots.length
  const sample = activeLots[0]
  const sampleOld = sample ? Number(sample.current_bid) || 0 : 0
  const sampleNew = sample ? Math.max(1, Math.round(sampleOld * (100 - Number(percent)) / 100)) : 0
  const floorCents = floor !== '' ? Math.round(parseFloat(floor) * 100) : null
  const sampleShown = sampleNew && floorCents && sampleNew < floorCents ? Math.min(sampleOld, floorCents) : sampleNew

  const start = async () => {
    setBusy(true); setErr('')
    const d = await apiFetch('/api/shop/sale', {
      method: 'POST', headers: authHeaders(true),
      body: JSON.stringify({ percent: Number(percent), days: Number(days), min_price: floor === '' ? null : floor }),
    }).then((r) => r.json()).catch(() => ({ error: 'Could not start the sale' }))
    setBusy(false)
    if (d.error) { setErr(d.error); return }
    setSale(d.sale || null)
    if (onChanged) onChanged()
  }

  const end = async () => {
    if (!window.confirm('End the sale now? Your listings go back to their regular prices.')) return
    setBusy(true); setErr('')
    const d = await apiFetch('/api/shop/sale/end', { method: 'POST', headers: authHeaders(true), body: '{}' })
      .then((r) => r.json()).catch(() => ({ error: 'Could not end the sale' }))
    setBusy(false)
    if (d.error) { setErr(d.error); return }
    setSale(null)
    if (onChanged) onChanged()
  }

  // Reserve the collapsed height while the sale status loads, so the listings below do not jump.
  if (!loaded) return <div aria-hidden="true" style={{ minHeight: 70, marginBottom: 14 }} />

  if (sale) {
    return (
      <section className="shop-sale-panel is-live" aria-label="Shop sale" style={{ background: '#FBF6EE', border: '1px solid #E6D4BE', borderRadius: 12, padding: 14, marginBottom: 14 }}>
        <div style={{ fontSize: 15, fontWeight: 700, color: '#22180F' }}>Sale is on · {saleTagLabel(sale)}</div>
        <div style={{ fontSize: 13, color: '#5C4A3A', marginTop: 4 }}>
          Buyers see the sale price on your active listings. Your listed prices are unchanged.
          {sale.min_price_cents ? ` Listings will not go below ${money(sale.min_price_cents)}.` : ''}
        </div>
        {err ? <div role="alert" style={{ color: '#a11', fontSize: 13, marginTop: 8 }}>{err}</div> : null}
        <div style={{ marginTop: 10 }}>
          <button type="button" className="end-sale-btn" disabled={busy} onClick={end} style={miniBtn}>{busy ? 'Ending…' : 'End sale'}</button>
        </div>
      </section>
    )
  }

  if (!open) {
    return (
      <section className="shop-sale-panel is-collapsed" aria-label="Start a shop sale" style={{ background: '#fff', border: '1px solid #E6D4BE', borderRadius: 12, padding: '10px 14px', marginBottom: 14, minHeight: 70, boxSizing: 'border-box', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 15, fontWeight: 700, color: '#22180F' }}>Start a shop sale</div>
          <div style={{ fontSize: 13, color: '#5C4A3A', marginTop: 2 }}>Take a percent off everything for a few days.</div>
        </div>
        <button type="button" className="open-sale-btn" onClick={() => setOpen(true)} style={{ ...miniBtn, flex: '0 0 auto', minHeight: 44 }}>Set up</button>
      </section>
    )
  }

  return (
    <section className="shop-sale-panel" aria-label="Start a shop sale" style={{ background: '#fff', border: '1px solid #E6D4BE', borderRadius: 12, padding: 14, marginBottom: 14 }}>
      <div style={{ fontSize: 15, fontWeight: 700, color: '#22180F' }}>Start a shop sale</div>
      <div style={{ fontSize: 13, color: '#5C4A3A', marginTop: 4 }}>Take a percent off all your active listings. Listed prices stay the same, and you can end the sale early.</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 12, alignItems: 'flex-end' }}>
        <label style={{ fontSize: 13, fontWeight: 600 }}>
          Percent off
          <select className="sale-percent" value={percent} onChange={(e) => setPercent(Number(e.target.value))} style={{ display: 'block', marginTop: 4, padding: '8px 10px', borderRadius: 10, border: '1px solid #ddd', font: 'inherit', minHeight: 44 }}>
            {PERCENTS.map((p) => <option key={p} value={p}>{p}% off</option>)}
          </select>
        </label>
        <label style={{ fontSize: 13, fontWeight: 600 }}>
          Length
          <select className="sale-days" value={days} onChange={(e) => setDays(Number(e.target.value))} style={{ display: 'block', marginTop: 4, padding: '8px 10px', borderRadius: 10, border: '1px solid #ddd', font: 'inherit', minHeight: 44 }}>
            {Array.from({ length: SALE_MAX_DAYS }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d} day{d === 1 ? '' : 's'}</option>)}
          </select>
        </label>
        <label style={{ fontSize: 13, fontWeight: 600 }}>
          Minimum price <span style={{ fontWeight: 400, color: '#5C4A3A' }}>(optional)</span>
          <span style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
            <span aria-hidden="true">$</span>
            <input className="sale-floor" inputMode="decimal" placeholder="None" value={floor} onChange={(e) => setFloor(e.target.value)} style={{ padding: '8px 10px', borderRadius: 10, border: '1px solid #ddd', font: 'inherit', width: 90, minHeight: 44 }} />
          </span>
        </label>
      </div>
      {previewN > 0 && sampleOld > 0 ? (
        <div style={{ fontSize: 13, color: '#5C4A3A', marginTop: 10 }}>
          {previewN === 1 ? 'Your listing' : `Your ${previewN} active listings`} would be {percent}% off
          {sample ? <> — for example {money(sampleOld)} would be {money(sampleShown)}</> : null}.
        </div>
      ) : null}
      {err ? <div role="alert" style={{ color: '#a11', fontSize: 13, marginTop: 8 }}>{err}</div> : null}
      <div style={{ marginTop: 12 }}>
        <button type="button" className="start-sale-btn" disabled={busy || !previewN} onClick={start} style={miniBtnDark}>{busy ? 'Starting…' : 'Start sale'}</button>
      </div>
    </section>
  )
}

export function ShopSaleBanner({ sale }) {
  if (!sale || !sale.percent || !sale.ends_at) return null
  return (
    <div className="shop-sale-banner" role="status" style={{ marginTop: 10, background: '#FBF6EE', border: '1px solid #E6D4BE', borderRadius: 12, padding: '10px 14px', fontSize: 14, fontWeight: 700, color: '#7A3B16' }}>
      Shop-wide sale · {saleTagLabel(sale)}
    </div>
  )
}

export { saleEndsLabel, saleTagLabel }
