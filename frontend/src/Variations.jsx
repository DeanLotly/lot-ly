// Feature 41: multi-quantity listings and variations (buy now only).
// - StockEditor: hidden quantity by default, with "I have more than one of these" to show it and the optional variations editor.
// - VariantPicker: accessible radio groups on the item page; sold-out combinations are disabled.
// - QuantitySelect: how many to buy (capped by stock and the per-order limit).
import { useId } from 'react'
import { MAX_DIMS, MAX_VALUES_PER_DIM, MAX_VARIANTS, MAX_QUANTITY, optionState, findVariant, maxBuyQty, unitPriceOf, variantLabel } from '../../shared/variants.js'

const money = (c) => '$' + (Number(c || 0) / 100).toFixed(2)
const input = { padding: '10px 12px', border: '1px solid #E0CDB6', borderRadius: 10, fontSize: 14, outline: 'none', background: '#fff', color: '#2A1C12', minWidth: 0 }
const splitValues = (s) => {
  const out = []
  for (const part of String(s || '').split(',')) {
    const v = part.replace(/\s+/g, ' ').trim().slice(0, 30)
    if (v && !out.some((o) => o.toLowerCase() === v.toLowerCase())) out.push(v)
  }
  return out.slice(0, MAX_VALUES_PER_DIM)
}
const comboKey = (a, b) => String(a || '').toLowerCase() + '\u0001' + String(b || '').toLowerCase()

/** Form state from a listing (edit) or blank (new). One item by default; multi is on when the listing already has stock or options. */
export function initialStock(lot, photos) {
  const dims = lot && Array.isArray(lot.variant_dims) ? lot.variant_dims : null
  const vs = (lot && Array.isArray(lot.variants)) ? lot.variants : []
  const photoIdFor = (key) => { const p = (photos || []).find((ph) => ph.key && ph.key === key); return p ? p.id : '' }
  const heldUnits = Number(lot && lot.held_units) || 0
  if (dims && dims.length) {
    const values = dims.map((_, i) => {
      const seen = []
      for (const v of vs) { const x = i === 0 ? v.opt1 : v.opt2; if (x && !seen.includes(x)) seen.push(x) }
      return seen.join(', ')
    })
    const rows = {}
    for (const v of vs) rows[comboKey(v.opt1, v.opt2)] = { quantity: String(v.quantity), price: v.price_cents != null ? (v.price_cents / 100).toFixed(2) : '', photoId: v.image_key ? photoIdFor(v.image_key) : '' }
    return { quantity: '', multi: true, on: true, dims: dims.map((name, i) => ({ name, values: values[i] })), rows, heldUnits }
  }
  const q = lot && lot.quantity != null ? Number(lot.quantity) : 0
  return { quantity: q > 1 ? String(q) : '', multi: q > 1, on: false, dims: [{ name: 'Size', values: '' }], rows: {}, heldUnits }
}

/** Every combination of the entered values, in order. */
export function stockCombos(stock) {
  const dims = (stock.dims || []).filter((d) => d.name.trim()).slice(0, MAX_DIMS)
  if (!dims.length) return []
  const a = splitValues(dims[0].values)
  const b = dims[1] ? splitValues(dims[1].values) : ['']
  const out = []
  for (const x of a) for (const y of b) out.push({ key: comboKey(x, y), opt1: x, opt2: y })
  return out.slice(0, MAX_VARIANTS)
}

/** What the API gets: { quantity } or { variants: { dims, variants } }. photoKeys maps a form photo id to its uploaded key. Switch off always sends quantity 1 (the API stores that as a single item). */
export function stockPayload(stock, photoKeys) {
  if (!stock) return {}
  if (stock.on && stock.multi !== false) {
    const dims = (stock.dims || []).filter((d) => d.name.trim()).slice(0, MAX_DIMS)
    const variants = stockCombos(stock).map((c) => {
      const r = stock.rows[c.key] || { quantity: '1' }
      const price = r.price === '' || r.price == null ? null : Math.round(parseFloat(r.price) * 100)
      return { opt1: c.opt1, opt2: c.opt2, quantity: r.quantity === '' || r.quantity == null ? 0 : parseInt(r.quantity, 10), price_cents: Number.isFinite(price) ? price : null, image_key: r.photoId ? (photoKeys[r.photoId] || null) : null }
    })
    return { quantity: null, variants: { dims: dims.map((d) => d.name.trim()), variants } }
  }
  if (!stock.multi) return { quantity: 1, variants: { dims: [] } }
  const q = String(stock.quantity || '').trim()
  const n = q === '' ? 1 : parseInt(q, 10)
  return { quantity: Number.isFinite(n) ? n : 1, variants: { dims: [] } }
}

export function StockEditor({ value, onChange, photos, basePrice }) {
  const uid = useId()
  const set = (patch) => onChange({ ...value, ...patch })
  const setDim = (i, patch) => set({ dims: value.dims.map((d, j) => (j === i ? { ...d, ...patch } : d)) })
  const setRow = (key, patch) => set({ rows: { ...value.rows, [key]: { quantity: '1', price: '', photoId: '', ...(value.rows[key] || {}), ...patch } } })
  const combos = value.on ? stockCombos(value) : []
  const total = combos.reduce((n, c) => n + (parseInt((value.rows[c.key] || { quantity: '1' }).quantity, 10) || 0), 0)
  const photoOptions = (photos || []).map((p, i) => ({ id: p.id, label: 'Photo ' + (i + 1) }))
  const heldUnits = Math.max(0, Number(value.heldUnits) || 0)
  const minQty = Math.max(1, heldUnits)
  const multi = !!value.multi
  const setMulti = (on) => {
    if (!on) {
      if (heldUnits > 1) { set({ multi: true, floorErr: true }); return }
      set({ multi: false, on: false, quantity: '1', floorErr: false })
      return
    }
    const q = parseInt(value.quantity, 10)
    set({ multi: true, quantity: !q || q < 2 ? '2' : value.quantity, floorErr: false })
  }
  const switchRow = (
    <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 14, color: '#2A1C12', cursor: 'pointer', lineHeight: 1.4 }}>
      <input type="checkbox" role="switch" name="has_more_than_one" checked={multi} onChange={(e) => setMulti(e.target.checked)} aria-describedby={value.floorErr && heldUnits > 1 ? uid + '-floor' : undefined} style={{ marginTop: 3 }} />
      <span>I have more than one of these</span>
    </label>
  )
  const floorNote = (multi && heldUnits > 1) ? (
    <div id={uid + '-floor'} role={value.floorErr ? 'alert' : undefined} style={{ fontSize: 12, color: value.floorErr ? '#A33B24' : '#5C4A3A' }}>
      {heldUnits} {heldUnits === 1 ? 'item is' : 'items are'} reserved for buyers, so you need to keep at least {heldUnits}.
    </div>
  ) : null
  if (!multi) {
    return (
      <section className="stock-editor" style={{ display: 'grid', gap: 4 }}>
        {switchRow}
      </section>
    )
  }
  return (
    <section className="stock-editor" aria-labelledby={uid + '-h'} style={{ display: 'grid', gap: 8, padding: 12, border: '1px solid #E0CDB6', borderRadius: 12, background: '#FBF6EE' }}>
      <div id={uid + '-h'} style={{ fontSize: 14, fontWeight: 700, color: '#2A1C12' }}>More than one of these</div>
      {switchRow}
      {floorNote}
      {!value.on && (
        <div style={{ display: 'grid', gap: 4 }}>
          <label htmlFor={uid + '-qty'} style={{ fontSize: 13, color: '#5C4A3A' }}>How many are you selling?</label>
          <input id={uid + '-qty'} name="quantity" type="number" min={minQty} max={MAX_QUANTITY} step="1" inputMode="numeric" placeholder="2" value={value.quantity} onChange={(e) => set({ quantity: e.target.value })} aria-describedby={uid + '-qty-help'} style={input} />
          <div id={uid + '-qty-help'} style={{ fontSize: 12, color: '#5C4A3A' }}>Buyers can take more than one in the same order. Turn the switch off if you only have one.</div>
        </div>
      )}
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, color: '#2A1C12', cursor: 'pointer' }}>
        <input type="checkbox" name="has_variations" checked={!!value.on} onChange={(e) => set({ on: e.target.checked })} />
        This item comes in different options, such as sizes or colours
      </label>
      {value.on && (
        <div style={{ display: 'grid', gap: 10 }}>
          {value.dims.map((d, i) => (
            <div key={i} style={{ display: 'grid', gridTemplateColumns: 'minmax(90px, 1fr) 2fr auto', gap: 6, alignItems: 'end' }}>
              <div style={{ display: 'grid', gap: 4 }}>
                <label htmlFor={`${uid}-dn${i}`} style={{ fontSize: 12, color: '#5C4A3A' }}>Option {i + 1} name</label>
                <input id={`${uid}-dn${i}`} name={'dim_name_' + i} value={d.name} maxLength={24} placeholder={i === 0 ? 'Size' : 'Colour'} onChange={(e) => setDim(i, { name: e.target.value })} style={input} />
              </div>
              <div style={{ display: 'grid', gap: 4 }}>
                <label htmlFor={`${uid}-dv${i}`} style={{ fontSize: 12, color: '#5C4A3A' }}>Values, separated by commas</label>
                <input id={`${uid}-dv${i}`} name={'dim_values_' + i} value={d.values} placeholder={i === 0 ? 'S, M, L' : 'Blue, Red'} onChange={(e) => setDim(i, { values: e.target.value })} style={input} />
              </div>
              {i > 0 ? <button type="button" onClick={() => set({ dims: value.dims.filter((_, j) => j !== i) })} aria-label={'Remove ' + (d.name || 'option ' + (i + 1))} style={{ minHeight: 40, padding: '0 10px', background: '#fff', border: '1px solid #E0CDB6', borderRadius: 10, cursor: 'pointer', color: '#2A1C12' }}>Remove</button> : <span />}
            </div>
          ))}
          {value.dims.length < MAX_DIMS && (
            <button type="button" onClick={() => set({ dims: [...value.dims, { name: '', values: '' }] })} style={{ justifySelf: 'start', padding: '8px 12px', background: '#fff', border: '1px solid #E0CDB6', borderRadius: 10, fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#2A1C12' }}>+ Add another option (e.g. Colour)</button>
          )}
          {combos.length > 0 ? (
            <div style={{ overflowX: 'auto' }}>
              <table className="variant-grid" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <caption className="sr-only">Stock, price and photo for each option</caption>
                <thead>
                  <tr style={{ textAlign: 'left', color: '#5C4A3A' }}>
                    <th scope="col" style={{ padding: '6px 4px' }}>Option</th>
                    <th scope="col" style={{ padding: '6px 4px' }}>Quantity</th>
                    <th scope="col" style={{ padding: '6px 4px' }}>Price (optional)</th>
                    <th scope="col" style={{ padding: '6px 4px' }}>Photo</th>
                  </tr>
                </thead>
                <tbody>
                  {combos.map((c) => {
                    const r = value.rows[c.key] || { quantity: '1', price: '', photoId: '' }
                    const name = c.opt2 ? `${c.opt1} / ${c.opt2}` : c.opt1
                    return (
                      <tr key={c.key} data-combo={name} style={{ borderTop: '1px solid #E0CDB6' }}>
                        <th scope="row" style={{ padding: '6px 4px', fontWeight: 600, color: '#2A1C12', whiteSpace: 'nowrap' }}>{name}</th>
                        <td style={{ padding: '4px' }}><input aria-label={'Quantity for ' + name} name="variant_qty" type="number" min="0" max={MAX_QUANTITY} step="1" inputMode="numeric" value={r.quantity} onChange={(e) => setRow(c.key, { quantity: e.target.value })} style={{ ...input, width: 72 }} /></td>
                        <td style={{ padding: '4px' }}><input aria-label={'Price for ' + name} name="variant_price" type="number" min="1" step="0.01" inputMode="decimal" placeholder={basePrice ? money(basePrice).slice(1) : 'Listing price'} value={r.price} onChange={(e) => setRow(c.key, { price: e.target.value })} style={{ ...input, width: 96 }} /></td>
                        <td style={{ padding: '4px' }}>
                          <select aria-label={'Photo for ' + name} name="variant_photo" value={r.photoId} onChange={(e) => setRow(c.key, { photoId: e.target.value })} style={{ ...input, width: 120 }}>
                            <option value="">Main photo</option>
                            {photoOptions.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                          </select>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <div style={{ fontSize: 12, color: '#5C4A3A', marginTop: 6 }} aria-live="polite">{combos.length} {combos.length === 1 ? 'option' : 'options'} · {total} in stock. Leave a price blank to use the listing price. Set 0 for an option you've run out of.</div>
            </div>
          ) : <div style={{ fontSize: 12, color: '#5C4A3A' }}>Enter a name and values to list each option's stock.</div>}
        </div>
      )}
    </section>
  )
}

/** Radio groups, one per option type. Values that can't be bought with the other choice are disabled. */
export function VariantPicker({ lot, picked, onPick }) {
  const uid = useId()
  const dims = Array.isArray(lot.variant_dims) ? lot.variant_dims : []
  const variants = Array.isArray(lot.variants) ? lot.variants : []
  if (!dims.length) return null
  const state = optionState(dims, variants, picked)
  const chosen = findVariant(dims, variants, picked)
  // Feature 42: an option whose stock is all held for another buyer reads "reserved", not "sold out".
  const heldOpt = (i, value) => {
    const vs = variants.filter((v) => (i === 0 ? v.opt1 : v.opt2) === value)
    return vs.length > 0 && vs.every((v) => (Number(v.quantity) || 0) <= 0) && vs.some((v) => Number(v._held) > 0)
  }
  return (
    <div className="variant-picker" style={{ display: 'grid', gap: 10, margin: '4px 0 12px' }}>
      {dims.map((name, i) => (
        <fieldset key={name} role="radiogroup" aria-labelledby={`${uid}-l${i}`} style={{ border: 'none', margin: 0, padding: 0 }}>
          <legend id={`${uid}-l${i}`} style={{ fontSize: 13, fontWeight: 700, color: '#2A1C12', marginBottom: 6, padding: 0 }}>
            {name}{picked[i] ? <span style={{ fontWeight: 400, color: '#5C4A3A' }}>: {picked[i]}</span> : null}
          </legend>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {state[i].map((o) => {
              const on = picked[i] === o.value
              const id = `${uid}-${i}-${o.value}`
              return (
                <label key={o.value} htmlFor={id} className={'variant-chip' + (on ? ' is-on' : '') + (o.available ? '' : ' is-out')}
                  style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', minHeight: 40, padding: '0 14px', borderRadius: 20, fontSize: 14, fontWeight: 600, cursor: o.available ? 'pointer' : 'not-allowed', border: '1px solid ' + (on ? '#2A1C12' : '#E0CDB6'), background: on ? '#2A1C12' : '#fff', color: on ? '#fff' : (o.available ? '#2A1C12' : '#6b5d50'), textDecoration: o.available ? 'none' : 'line-through' }}>
                  <input id={id} type="radio" name={`${uid}-dim${i}`} value={o.value} checked={on} disabled={!o.available}
                    onChange={() => { const next = [...picked]; next[i] = o.value; onPick(next) }}
                    style={{ position: 'absolute', opacity: 0, width: 1, height: 1, margin: 0 }} />
                  {o.value}{o.available ? null : <span className="sr-only"> ({heldOpt(i, o.value) ? 'reserved' : 'sold out'})</span>}
                </label>
              )
            })}
          </div>
        </fieldset>
      ))}
      <div className="variant-status" aria-live="polite" aria-atomic="true" style={{ fontSize: 13, color: '#5C4A3A' }}>
        {chosen
          ? (Number(chosen.quantity) > 0
            ? <span><b style={{ color: '#1C4A32' }}>{money(unitPriceOf(lot, chosen))}</b> · {variantLabel(dims, chosen)} · {chosen.quantity} available</span>
            : <span>{variantLabel(dims, chosen)} is {Number(chosen._held) > 0 ? 'reserved for another buyer' : 'sold out'}</span>)
          : <span>Choose {dims.map((d) => d.toLowerCase()).join(' and ')} to see price and stock</span>}
      </div>
    </div>
  )
}

export function QuantitySelect({ stock, value, onChange }) {
  const uid = useId()
  const max = maxBuyQty(stock)
  if (max <= 1) return null
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
      <label htmlFor={uid} style={{ fontSize: 13, fontWeight: 700, color: '#2A1C12' }}>Quantity</label>
      <select id={uid} name="buy_quantity" value={value} onChange={(e) => onChange(parseInt(e.target.value, 10) || 1)} style={{ ...input, minHeight: 40 }}>
        {Array.from({ length: max }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
      <span style={{ fontSize: 12, color: '#5C4A3A' }}>{stock} available</span>
    </div>
  )
}
