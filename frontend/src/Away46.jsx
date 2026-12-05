// Feature 46: the vacation auto-reply editor, the seller's combined-shipping card, and the short combined-shipping note buyers
// see on a listing and a shop. Colours follow the Hearth Market pages around them.
import { useEffect, useState } from 'react'
import { renderAutoReply, DEFAULT_AUTO_REPLY, REPLY_TEMPLATE_MAX } from '../../shared/auto-reply.js'
import { combineShipping, describeCombinedShip, rulesOf } from '../../shared/combined-shipping.js'

const card = { background: '#fff', borderRadius: 12, padding: 16, border: '1px solid #eee', marginBottom: 12 }
const field = { padding: '9px 10px', border: '1px solid #D7C0A6', borderRadius: 8, fontSize: 14, background: '#fff', color: '#2A1C12', minHeight: 40, fontFamily: 'inherit', boxSizing: 'border-box' }
const btnDark = { minHeight: 40, padding: '0 14px', borderRadius: 10, border: '1px solid #2A1C12', background: '#2A1C12', color: '#fff', fontSize: 13, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }
const btn = { ...btnDark, background: '#fff', color: '#2A1C12', borderColor: '#D7C0A6' }
const money = (c) => '$' + (Number(c) / 100).toFixed(2)

/** The seller's own auto-reply text, a switch, and exactly what a buyer would receive. */
export function AutoReplyEditor({ template, on, onTemplate, onOn, shopName, until, note }) {
  const preview = renderAutoReply(template || note, { buyer: 'Sam Lee', shop: shopName, until })
  return (
    <div className="auto-reply-editor" style={{ borderTop: '1px solid #F0E6D8', paddingTop: 10, marginBottom: 10 }}>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, fontWeight: 600, marginBottom: 6 }}>
        <input type="checkbox" name="vacation_reply_on" checked={on} onChange={e => onOn(e.target.checked)} /> Send an automatic reply to new messages
      </label>
      <div style={{ fontSize: 11, color: '#6b6b6b', marginBottom: 8 }}>Each buyer gets it once per conversation while you're away. They can still write to you.</div>
      {on && (
        <>
          <textarea name="vacation_reply" aria-label="Auto-reply text" value={template} onChange={e => onTemplate(e.target.value)} maxLength={REPLY_TEMPLATE_MAX} rows={3}
            placeholder={DEFAULT_AUTO_REPLY} style={{ ...field, width: '100%', resize: 'vertical', marginBottom: 4 }} />
          <div style={{ fontSize: 11, color: '#6b6b6b', marginBottom: 8 }}>
            You can use <code>{'{buyer}'}</code> (their first name), <code>{'{shop}'}</code> and <code>{'{back}'}</code> (your return date). Leave it empty to use the default.
            {template ? <button type="button" onClick={() => onTemplate('')} style={{ marginLeft: 8, background: 'none', border: 'none', color: '#5C4A3A', textDecoration: 'underline', cursor: 'pointer', fontSize: 11 }}>Use the default</button> : null}
          </div>
          <div className="auto-reply-preview" style={{ background: '#F6EFE4', border: '1px solid #EAD9BF', borderRadius: 10, padding: '8px 10px', fontSize: 13, color: '#2A1C12', lineHeight: 1.45 }}>
            <div style={{ fontSize: 11, color: '#6b6b6b', marginBottom: 2 }}>What a buyer sees</div>
            {preview}
          </div>
        </>
      )}
    </div>
  )
}

const SAMPLE = [{ type: 'flat', cents: 500 }, { type: 'flat', cents: 400 }, { type: 'flat', cents: 300 }]

/** Settings card: additional-item shipping and free shipping over an amount. `rules` is the saved object (or null). */
export function CombinedShippingCard({ rules, flatCents, busy, onSave }) {
  const [type, setType] = useState('none')
  const [flat, setFlat] = useState('')
  const [pct, setPct] = useState('')
  const [freeOn, setFreeOn] = useState(false)
  const [freeOver, setFreeOver] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    const r = rules || {}
    setType(r.addl_type || 'none')
    setFlat(r.addl_cents != null ? String(r.addl_cents / 100) : '')
    setPct(r.addl_percent != null ? String(r.addl_percent) : '')
    setFreeOn(r.free_over_cents != null)
    setFreeOver(r.free_over_cents != null ? String(r.free_over_cents / 100) : '')
  }, [rules])
  const build = () => {
    const out = {}
    if (type === 'flat') {
      const c = Math.round(parseFloat(flat) * 100)
      if (!Number.isFinite(c) || c < 0) return { error: 'Enter what each additional item should cost to ship' }
      out.addl_type = 'flat'; out.addl_cents = c
    } else if (type === 'percent') {
      const p = parseInt(pct, 10)
      if (!Number.isFinite(p) || p < 1 || p > 100) return { error: 'Enter a discount between 1 and 100 percent' }
      out.addl_type = 'percent'; out.addl_percent = p
    }
    if (freeOn) {
      const c = Math.round(parseFloat(freeOver) * 100)
      if (!Number.isFinite(c) || c < 100) return { error: 'Enter the order amount where shipping becomes free (at least $1)' }
      out.free_over_cents = c
    }
    return { rules: Object.keys(out).length ? out : null }
  }
  const draft = build()
  const example = draft.rules !== undefined
    ? combineShipping(SAMPLE, draft.rules, { flatCents, itemPrice: 6000 }) : null
  const save = async () => {
    if (draft.error) { setErr(draft.error); return }
    setErr('')
    await onSave({ combined_ship: draft.rules })
  }
  const row = { display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, marginBottom: 8, flexWrap: 'wrap' }
  return (
    <section className="combined-ship-card" aria-labelledby="combined-ship-h" style={card}>
      <div id="combined-ship-h" style={{ fontSize: 16, fontWeight: 700, marginBottom: 4 }}>📦 Combined shipping</div>
      <div style={{ fontSize: 12, color: '#5C4A3A', marginBottom: 12, lineHeight: 1.5 }}>
        Your default for bundles: buyers see it on your listings and it's applied at bundle checkout. Without a rule, a bundle ships for the highest shipping cost among its items.
        {flatCents != null ? ` You also set one flat bundle rate of ${money(flatCents)} under Bundle discounts; that rate replaces the additional-item rule below, but free shipping still applies.` : ''}
      </div>
      <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Additional items</div>
      <label style={row}><input type="radio" name="addl_type" value="none" checked={type === 'none'} onChange={() => setType('none')} /> No extra charge (the highest item's shipping covers the bundle)</label>
      <label style={row}><input type="radio" name="addl_type" value="flat" checked={type === 'flat'} onChange={() => setType('flat')} /> Each additional item adds $
        <input name="addl_flat" type="number" min="0" step="0.01" inputMode="decimal" aria-label="Shipping per additional item" value={flat} onChange={e => { setFlat(e.target.value); setType('flat') }} style={{ ...field, width: 84 }} /> (never more than that item's own shipping)</label>
      <label style={row}><input type="radio" name="addl_type" value="percent" checked={type === 'percent'} onChange={() => setType('percent')} /> Each additional item's shipping is
        <input name="addl_percent" type="number" min="1" max="100" aria-label="Percent off additional items" value={pct} onChange={e => { setPct(e.target.value); setType('percent') }} style={{ ...field, width: 72 }} /> % cheaper</label>
      <div style={{ fontSize: 13, fontWeight: 600, margin: '10px 0 6px' }}>Free shipping</div>
      <label style={row}><input type="checkbox" name="free_over_on" checked={freeOn} onChange={e => setFreeOn(e.target.checked)} /> Free shipping when a bundle comes to $
        <input name="free_over" type="number" min="1" step="0.01" inputMode="decimal" aria-label="Free shipping over" value={freeOver} onChange={e => { setFreeOver(e.target.value); setFreeOn(true) }} style={{ ...field, width: 96 }} /> or more</label>
      {example && (
        <div className="combined-ship-preview" style={{ background: '#F6EFE4', border: '1px solid #EAD9BF', borderRadius: 10, padding: '8px 10px', fontSize: 13, color: '#2A1C12', marginBottom: 10, lineHeight: 1.45 }}>
          Example: three $20 items that ship for $5.00, $4.00 and $3.00 → <strong>{example.cents > 0 ? money(example.cents) : 'free shipping'}</strong>{example.saved > 0 ? ` (buyer saves ${money(example.saved)} against paying each item's shipping)` : ''}
        </div>
      )}
      {err ? <div role="alert" className="combined-ship-error" style={{ color: '#A33B24', fontSize: 13, marginBottom: 8 }}>{err}</div> : null}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" className="combined-ship-save" disabled={busy} onClick={save} style={{ ...btnDark, opacity: busy ? 0.6 : 1 }}>{busy ? 'Saving…' : 'Save combined shipping'}</button>
        {rules ? <button type="button" disabled={busy} onClick={() => onSave({ combined_ship: null })} style={btn}>Clear rules</button> : null}
      </div>
    </section>
  )
}

/** What buyers are promised, in one short line. `stored` is the seller's rules object or its JSON text. */
export function CombinedShipNote({ stored, flatCents, style }) {
  const lines = describeCombinedShip(rulesOf(stored), flatCents != null && flatCents !== '' ? Number(flatCents) : null)
  if (!lines.length) return null
  return (
    <div className="combined-ship-note" style={{ fontSize: 12, color: '#7a6a3a', background: '#faf6ea', border: '1px solid #ead9a8', borderRadius: 8, padding: '6px 10px', marginBottom: 8, ...style }}>
      Bundle shipping · {lines.join(' · ')}
    </div>
  )
}

export { rulesOf }
