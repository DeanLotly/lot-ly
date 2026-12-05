// Feature 44: seller shipping presets. A manager in seller settings, a picker for the listing form, and a bulk-apply panel
// for My listings. Colours and controls follow the Hearth Market pages around them.
import { useEffect, useState } from 'react'
import { apiFetch, apiJson, authHeaders, money } from './lib.jsx'

const card = { background: '#fff', borderRadius: 12, padding: 16, border: '1px solid #eee', marginBottom: 16 }
const field = { padding: '8px 10px', border: '1px solid #D7C0A6', borderRadius: 8, fontSize: 13, background: '#fff', color: '#2A1C12', minHeight: 36, fontFamily: 'inherit', boxSizing: 'border-box' }
const btn = { minHeight: 36, padding: '0 12px', borderRadius: 8, border: '1px solid #D7C0A6', background: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', color: '#2A1C12', fontFamily: 'inherit' }
const btnDark = { ...btn, background: '#2A1C12', color: '#fff', borderColor: '#2A1C12' }
const lbl = { fontSize: 12, color: '#5C4A3A', display: 'block', marginBottom: 4 }

export const SIZE_LABEL = { small: 'Small', medium: 'Medium', large: 'Large' }
export const priceLabel = (p) => p.price_mode === 'free' ? 'Free shipping' : (p.price_mode === 'calculated' ? 'Calculated (estimate ' + money(p.price_cents) + ')' : 'Flat ' + money(p.price_cents))
export const ozLabel = (oz) => { const n = Number(oz) || 0; return n >= 16 ? (Math.round(n / 16 * 10) / 10) + ' lb' : n + ' oz' }
export const presetSummary = (p) => [
  SIZE_LABEL[p.size_class] + ' · ' + [p.length_in, p.width_in, p.height_in].join('×') + ' in · ' + ozLabel(p.weight_oz),
  p.handling_days ? 'Ships in ' + p.handling_days + (p.handling_days === 1 ? ' day' : ' days') : 'No handling time',
  p.ship_from_zip ? 'From ' + p.ship_from_zip : 'No ship-from ZIP',
].join(' · ')

export function useShippingPresets(enabled = true) {
  const [state, setState] = useState({ presets: [], sizes: [], loaded: false })
  const reload = () => apiJson('/api/shipping-presets').then(d => setState({ presets: d.presets || [], sizes: d.size_classes || [], loaded: true, max: d.max })).catch(() => setState(s => ({ ...s, loaded: true })))
  useEffect(() => { if (enabled) reload() }, [enabled])
  return { ...state, reload }
}

const emptyForm = (sizes, zip) => {
  const s = (sizes || []).find(x => x.key === 'small') || { length_in: 8, width_in: 6, height_in: 4, weight_oz: 16, placeholder_cents: 500 }
  return { id: '', name: '', size_class: 'small', length_in: String(s.length_in), width_in: String(s.width_in), height_in: String(s.height_in), weight_oz: String(s.weight_oz), handling_days: '', ship_from_zip: zip || '', price_mode: 'flat', price: '', apply_to_linked: false }
}
const fromPreset = (p) => ({ id: p.id, name: p.name, size_class: p.size_class, length_in: String(p.length_in), width_in: String(p.width_in), height_in: String(p.height_in), weight_oz: String(p.weight_oz), handling_days: p.handling_days ? String(p.handling_days) : '', ship_from_zip: p.ship_from_zip || '', price_mode: p.price_mode, price: p.price_mode === 'free' ? '' : String(p.price_cents / 100), apply_to_linked: false, listings: p.listings || 0 })

export function ShippingPresets({ onToast, shipFrom }) {
  const { presets, sizes, loaded, max, reload } = useShippingPresets()
  const [form, setForm] = useState(null)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }))
  const pickSize = (key) => {
    const s = sizes.find(x => x.key === key)
    setForm(f => ({ ...f, size_class: key, ...(s ? { length_in: String(s.length_in), width_in: String(s.width_in), height_in: String(s.height_in), weight_oz: String(s.weight_oz) } : {}) }))
  }
  const placeholder = (form && sizes.find(x => x.key === form.size_class)) ? sizes.find(x => x.key === form.size_class).placeholder_cents : 500
  const save = async (e) => {
    if (e && e.preventDefault) e.preventDefault()
    if (busy) return
    setBusy(true); setErr('')
    const body = { name: form.name, size_class: form.size_class, length_in: form.length_in, width_in: form.width_in, height_in: form.height_in, weight_oz: form.weight_oz, handling_days: form.handling_days, ship_from_zip: form.ship_from_zip, price_mode: form.price_mode }
    if (form.price_mode !== 'free' && form.price !== '') body.price = form.price
    if (form.id && form.apply_to_linked) body.apply_to_linked = true
    const res = await apiFetch('/api/shipping-presets' + (form.id ? '/' + encodeURIComponent(form.id) : ''), { method: form.id ? 'PUT' : 'POST', headers: authHeaders(true), body: JSON.stringify(body) }).then(r => r.json()).catch(() => ({ error: 'Could not save the preset' }))
    setBusy(false)
    if (res.error) { setErr(res.error); return }
    onToast && onToast(form.id ? (res.updated && res.updated.length ? 'Preset saved · ' + res.updated.length + ' listing' + (res.updated.length === 1 ? '' : 's') + ' updated' : 'Preset saved') : 'Preset added')
    setForm(null); reload()
  }
  const remove = async (p) => {
    if (!window.confirm('Delete “' + p.name + '”? Listings keep their current shipping settings.')) return
    const res = await apiFetch('/api/shipping-presets/' + encodeURIComponent(p.id), { method: 'DELETE', headers: authHeaders() }).then(r => r.json()).catch(() => ({ error: 'Could not delete' }))
    if (res.error) { onToast && onToast(res.error); return }
    onToast && onToast('Preset deleted'); reload()
  }
  return (
    <section className="shipping-presets" style={card} aria-labelledby="shipping-presets-h">
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start', marginBottom: 6 }}>
        <div>
          <div id="shipping-presets-h" style={{ fontSize: 16, fontWeight: 700 }}>Shipping presets</div>
          <div style={{ fontSize: 13, color: '#5C4A3A', marginTop: 2, lineHeight: 1.45 }}>Save your usual parcels once (size, weight, handling time, ship-from ZIP and shipping price), then pick one when you list or apply it to many listings at once.</div>
        </div>
        {!form && <button type="button" className="preset-add" style={btnDark} disabled={presets.length >= (max || 20)} onClick={() => { setErr(''); setForm(emptyForm(sizes, shipFrom && shipFrom.zip)) }}>Add preset</button>}
      </div>
      {loaded && !presets.length && !form && <div className="preset-empty" style={{ fontSize: 13, color: '#6b5d50', padding: '8px 0' }}>No presets yet. A “Small parcel” or “Books” preset saves a lot of typing.</div>}
      {presets.map(p => (
        <div key={p.id} className="preset-row" style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', padding: '10px 0', borderTop: '1px solid #f1ece6' }}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 14, fontWeight: 600 }}>{p.name} <span style={{ fontWeight: 500, color: '#5C4A3A' }}>· {priceLabel(p)}</span></div>
            <div style={{ fontSize: 12, color: '#6b5d50', marginTop: 2 }}>{presetSummary(p)}{p.listings ? ' · ' + p.listings + ' listing' + (p.listings === 1 ? '' : 's') : ''}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <button type="button" style={btn} onClick={() => { setErr(''); setForm(fromPreset(p)) }} aria-label={'Edit ' + p.name}>Edit</button>
            <button type="button" style={{ ...btn, color: '#A33B24' }} onClick={() => remove(p)} aria-label={'Delete ' + p.name}>Delete</button>
          </div>
        </div>
      ))}
      {form && (
        <form onSubmit={save} className="preset-form" style={{ borderTop: '1px solid #f1ece6', marginTop: 8, paddingTop: 12, display: 'grid', gap: 10 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>{form.id ? 'Edit preset' : 'New preset'}</div>
          <label><span style={lbl}>Name</span><input name="preset_name" value={form.name} onChange={e => set('name', e.target.value)} maxLength={40} placeholder="Small parcel" style={{ ...field, width: '100%' }} /></label>
          <div>
            <span style={lbl}>Package size</span>
            <div role="radiogroup" aria-label="Package size" style={{ display: 'flex', gap: 8 }}>
              {['small', 'medium', 'large'].map(k => (
                <button key={k} type="button" role="radio" aria-checked={form.size_class === k} onClick={() => pickSize(k)} style={{ ...btn, flex: 1, background: form.size_class === k ? '#2A1C12' : '#fff', color: form.size_class === k ? '#fff' : '#2A1C12', borderColor: form.size_class === k ? '#2A1C12' : '#D7C0A6' }}>{SIZE_LABEL[k]}</button>
              ))}
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8 }}>
            {[['length_in', 'L in'], ['width_in', 'W in'], ['height_in', 'H in'], ['weight_oz', 'Weight oz']].map(([k, label]) => (
              <label key={k}><span style={lbl}>{label}</span><input name={'preset_' + k} type="number" min="0" step="0.1" inputMode="decimal" value={form[k]} onChange={e => set(k, e.target.value)} style={{ ...field, width: '100%' }} /></label>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
            <label><span style={lbl}>Handling time</span>
              <select name="preset_handling" value={form.handling_days} onChange={e => set('handling_days', e.target.value)} style={{ ...field, width: '100%' }}>
                <option value="">Not stated</option>
                {[1, 2, 3, 4, 5].map(n => <option key={n} value={n}>Ships in {n} business day{n === 1 ? '' : 's'}</option>)}
              </select>
            </label>
            <label><span style={lbl}>Ship-from ZIP</span><input name="preset_zip" value={form.ship_from_zip} onChange={e => set('ship_from_zip', e.target.value)} inputMode="numeric" autoComplete="postal-code" maxLength={10} placeholder={shipFrom && shipFrom.zip ? shipFrom.zip : '97201'} style={{ ...field, width: '100%' }} />{shipFrom && shipFrom.zip ? <span style={{ fontSize: 11, color: '#5C4A3A' }}>Leave blank to use your default, {shipFrom.zip}.</span> : null}</label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
            <label><span style={lbl}>Shipping price</span>
              <select name="preset_mode" value={form.price_mode} onChange={e => set('price_mode', e.target.value)} style={{ ...field, width: '100%' }}>
                <option value="flat">Flat rate</option>
                <option value="free">Free shipping</option>
                <option value="calculated">Calculated (estimate for now)</option>
              </select>
            </label>
            {form.price_mode !== 'free' && <label><span style={lbl}>{form.price_mode === 'calculated' ? 'Estimate ($)' : 'Price ($)'}</span><input name="preset_price" type="number" min="0" step="0.01" inputMode="decimal" value={form.price} onChange={e => set('price', e.target.value)} placeholder={form.price_mode === 'calculated' ? (placeholder / 100).toFixed(2) : '4.50'} style={{ ...field, width: '100%' }} /></label>}
          </div>
          {form.price_mode === 'calculated' && <div style={{ fontSize: 12, color: '#6b5d50', lineHeight: 1.45 }}>USPS rates aren’t live yet, so buyers pay this estimate. When labels turn on, the real rate will be worked out from the size, weight and ZIP above.</div>}
          {form.id && form.listings > 0 && (
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
              <input type="checkbox" name="preset_apply_linked" checked={form.apply_to_linked} onChange={e => set('apply_to_linked', e.target.checked)} />
              Also update the {form.listings} listing{form.listings === 1 ? '' : 's'} using this preset
            </label>
          )}
          {err && <div role="alert" className="preset-error" style={{ color: '#A33B24', fontSize: 13 }}>{err}</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" disabled={busy} style={btnDark}>{busy ? 'Saving…' : 'Save preset'}</button>
            <button type="button" style={btn} onClick={() => { setForm(null); setErr('') }}>Cancel</button>
          </div>
        </form>
      )}
    </section>
  )
}

/** Listing-form picker. `value` is the selected preset id; picking fills the form through onPick(preset | null). */
export function PresetPicker({ presets, value, onPick }) {
  if (!presets || !presets.length) return null
  const current = presets.find(p => p.id === value)
  return (
    <div className="preset-picker" style={{ background: '#FBF6EE', border: '1px solid #EAD9BF', borderRadius: 12, padding: 10 }}>
      <label style={{ ...lbl, fontWeight: 600 }} htmlFor="shipping-preset-select">Shipping preset</label>
      <select id="shipping-preset-select" value={value || ''} onChange={e => onPick(presets.find(p => p.id === e.target.value) || null)} style={{ ...field, width: '100%', fontSize: 15, minHeight: 44 }}>
        <option value="">No preset (enter by hand)</option>
        {presets.map(p => <option key={p.id} value={p.id}>{p.name} · {priceLabel(p)}</option>)}
      </select>
      {current && <div className="preset-picked" style={{ fontSize: 12, color: '#5C4A3A', marginTop: 6, lineHeight: 1.45 }}>{presetSummary(current)}{current.price_mode === 'calculated' ? '. Buyers pay the estimate until USPS rates are live.' : ''}</div>}
    </div>
  )
}

/** My listings: apply one preset to the selected listings. */
export function BulkPresetPanel({ count, presets, loaded, busy, onApply, onClose }) {
  const [id, setId] = useState('')
  const picked = presets.find(p => p.id === id)
  return (
    <div className="bulk-preset" style={{ background: '#fff', border: '1px solid #eee', borderRadius: 12, padding: 12, marginBottom: 12 }}>
      <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>Apply a shipping preset to {count} listing{count === 1 ? '' : 's'}</div>
      {loaded && !presets.length ? (
        <div style={{ fontSize: 13, color: '#5C4A3A' }}>You don’t have any presets yet. Add one in <a href="/account/settings" style={{ color: '#2A1C12', fontWeight: 600 }}>Settings</a>, then come back.</div>
      ) : (
        <>
          <select aria-label="Shipping preset" value={id} onChange={e => setId(e.target.value)} style={{ ...field, width: '100%', marginBottom: 8 }}>
            <option value="">Choose a preset…</option>
            {presets.map(p => <option key={p.id} value={p.id}>{p.name} · {priceLabel(p)}</option>)}
          </select>
          {picked && <div style={{ fontSize: 12, color: '#5C4A3A', marginBottom: 8, lineHeight: 1.45 }}>{presetSummary(picked)}. Replaces each listing’s shipping price, handling time and package. Auctions with bids and local pickup listings are skipped.</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="bulk-preset-apply" disabled={!id || !!busy} onClick={() => onApply(id)} style={btnDark}>{busy ? 'Applying…' : 'Apply preset'}</button>
            <button type="button" style={btn} onClick={onClose}>Cancel</button>
          </div>
        </>
      )}
    </div>
  )
}
