// Import from another site: a seller pastes links to their own listings and gets DRAFTS to check and publish.
// Nothing is ever published from here. One link per request so the seller sees progress and one slow page can't hold up the rest.
import { useRef, useState } from 'react'
import { apiFetch, authHeaders, useFocusTrap } from './lib.jsx'

const MAX_LINKS = 10
export const IMPORT_SITE_NAMES = 'Poshmark, Mercari, Depop, eBay, Etsy or Vinted'
const FALLBACK = "We couldn't read that page, you can still fill it in yourself."
const SITE_LABEL = { poshmark: 'Poshmark', mercari: 'Mercari', depop: 'Depop', ebay: 'eBay', etsy: 'Etsy', vinted: 'Vinted' }
const NEED_LABEL = { category: 'category', condition: 'condition', price: 'price' }

export const splitLinks = (text) => [...new Set(String(text || '').split(/[\s,]+/).map((s) => s.trim()).filter(Boolean))]

const field = { width: '100%', boxSizing: 'border-box', padding: '14px 16px', border: '1px solid #e5e5e5', borderRadius: 12, fontSize: 16, outline: 'none', fontFamily: 'inherit', background: '#fff', color: '#2A1C12' }
const primary = { fontFamily: 'inherit', padding: '16px', background: '#111', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600, cursor: 'pointer' }
const secondary = { fontFamily: 'inherit', padding: '16px', background: '#fff', color: '#111', border: '1px solid #ddd', borderRadius: 12, fontSize: 16, fontWeight: 600, cursor: 'pointer' }

export default function ImportFromSite({ onClose, onImported }) {
  const ref = useRef(null)
  useFocusTrap(true, ref, { onEscape: onClose })
  const [text, setText] = useState('')
  const [own, setOwn] = useState(false)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [formErr, setFormErr] = useState('')
  const [results, setResults] = useState(null)
  const links = splitLinks(text)
  const tooMany = links.length > MAX_LINKS

  const run = async () => {
    if (!own) { setFormErr('Please confirm this is your own listing and you own these photos.'); return }
    if (!links.length) { setFormErr('Paste a link to your listing.'); return }
    if (tooMany) { setFormErr(`You can import up to ${MAX_LINKS} links at a time.`); return }
    setFormErr(''); setBusy(true)
    const out = []
    for (let i = 0; i < links.length; i++) {
      setProgress(links.length > 1 ? `Importing ${i + 1} of ${links.length}…` : 'Importing…')
      try {
        const res = await apiFetch('/api/listings/import', { method: 'POST', headers: authHeaders(true), body: JSON.stringify({ urls: [links[i]], own: true }) })
        const data = await res.json().catch(() => ({}))
        const r = (data.results && data.results[0]) || { url: links[i], ok: false, error: data.error || FALLBACK, fallback: true }
        out.push(res.status === 401 ? { ...r, ok: false, error: 'Please sign in again to import.' } : r)
        if (res.status === 429 || (r.code === 'rate_limited')) { out.push(...links.slice(i + 1).map((u) => ({ url: u, ok: false, error: r.error, fallback: true }))); break }
      } catch {
        out.push({ url: links[i], ok: false, error: FALLBACK, fallback: true })
      }
    }
    setBusy(false); setProgress('')
    const good = out.filter((r) => r.ok && r.lot)
    if (out.length === 1 && good.length === 1) { onImported([good[0].lot], { single: true }); return }
    setResults(out)
  }

  const goodLots = (results || []).filter((r) => r.ok && r.lot).map((r) => r.lot)
  return (
    <div ref={ref} role="dialog" aria-modal="true" aria-label="Import from another site" onClick={(e) => { e.stopPropagation(); onClose() }} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 320, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: '#fff', borderRadius: 16, width: '100%', maxWidth: 440, maxHeight: '92dvh', overflow: 'auto', padding: 20, display: 'grid', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ fontSize: 20, fontWeight: 700, color: '#2A1C12' }}>Import from another site</div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: '#999' }}>×</button>
        </div>
        {!results ? (
          <>
            <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, color: '#5C4A3A' }}>
              Paste the link to your own listing on {IMPORT_SITE_NAMES}. We bring over the photos and details as a draft. You check it, then publish. Nothing goes live until you do.
            </p>
            <div style={{ display: 'grid', gap: 6 }}>
              <label htmlFor="import-links" style={{ fontSize: 13, fontWeight: 600, color: '#2A1C12' }}>Link{links.length > 1 ? 's' : ''} (up to {MAX_LINKS}, one per line)</label>
              <textarea id="import-links" value={text} onChange={(e) => setText(e.target.value)} rows={4} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="https://poshmark.com/listing/…" style={{ ...field, resize: 'vertical' }} disabled={busy} />
              {tooMany && <div style={{ fontSize: 13, color: '#8B3410' }}>That's {links.length} links. Please keep it to {MAX_LINKS} at a time.</div>}
            </div>
            <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14, lineHeight: 1.45, color: '#2A1C12' }}>
              <input type="checkbox" checked={own} onChange={(e) => setOwn(e.target.checked)} disabled={busy} style={{ width: 20, height: 20, marginTop: 1, flex: '0 0 auto' }} />
              <span>This is my own listing and I own these photos</span>
            </label>
            {formErr && <div role="alert" style={{ background: '#fdf2f0', border: '1px solid #f0c4be', color: '#8B3410', borderRadius: 10, padding: '10px 12px', fontSize: 13, lineHeight: 1.45 }}>{formErr}</div>}
            <button type="button" onClick={run} disabled={busy || !own || !links.length || tooMany} style={{ ...primary, opacity: busy || !own || !links.length || tooMany ? 0.55 : 1 }}>{busy ? progress : (links.length > 1 ? `Import ${links.length} listings` : 'Import listing')}</button>
            <button type="button" onClick={onClose} disabled={busy} style={secondary}>I'll fill it in myself</button>
            <div style={{ fontSize: 12, lineHeight: 1.45, color: '#5C4A3A' }}>Some sites block this. If a link won't import, you can still add the item by hand.</div>
          </>
        ) : (
          <>
            <div aria-live="polite" style={{ display: 'grid', gap: 10 }}>
              {results.map((r, i) => (
                <div key={i} style={{ border: '1px solid #EADBC6', borderRadius: 12, padding: '12px 14px', display: 'grid', gap: 6 }}>
                  {r.ok && r.lot ? (
                    <>
                      <div style={{ fontSize: 15, fontWeight: 600, color: '#2A1C12', overflowWrap: 'anywhere' }}>{r.lot.title}</div>
                      <div style={{ fontSize: 13, color: '#5C4A3A' }}>
                        {r.duplicate ? 'You already imported this one. ' : `Draft saved from ${SITE_LABEL[r.site] || 'that site'}. `}
                        {r.needs && r.needs.length ? `Still to choose: ${r.needs.map((n) => NEED_LABEL[n] || n).join(', ')}.` : 'Check the details, then publish.'}
                      </div>
                      <button type="button" onClick={() => onImported([r.lot], { single: true })} style={{ ...secondary, padding: '12px' }}>Review draft</button>
                    </>
                  ) : (
                    <>
                      <div style={{ fontSize: 13, color: '#5C4A3A', overflowWrap: 'anywhere' }}>{r.url}</div>
                      <div style={{ fontSize: 14, color: '#8B3410', lineHeight: 1.45 }}>{r.error || FALLBACK}</div>
                    </>
                  )}
                </div>
              ))}
            </div>
            {goodLots.length > 1 && <button type="button" onClick={() => onImported(goodLots, { single: false })} style={primary}>See my drafts</button>}
            <button type="button" onClick={onClose} style={goodLots.length > 1 ? secondary : primary}>{goodLots.length ? 'Done' : "I'll fill it in myself"}</button>
          </>
        )}
      </div>
    </div>
  )
}
