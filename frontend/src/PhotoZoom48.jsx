import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { lotImageList, lotImageSrc } from './lib.jsx'

// Feature 48: the full-screen photo viewer for the item page.
//  - Click (mouse) or double-tap (touch) zooms in and out. The mouse wheel and a two-finger pinch zoom too. A zoomed photo drags.
//  - At normal size a horizontal swipe, the arrow keys or the side buttons change photos; Escape closes; + / - / 0 zoom.
//  - Desktop shows a thumbnail strip. The viewer is fixed over the page, so nothing behind it moves, and the photo box has a fixed size
//    so changing photos never changes the layout.
const MAX_SCALE = 5
const DOUBLE_TAP_MS = 320
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

// Feature 49: on a phone the first viewer open explains the gestures once. It never moves anything (it floats over the
// photo), fades on its own, and goes at the first touch. After it has been shown the browser remembers, so it never returns.
const HINT_KEY = 'lotly-photo-hint-v1'
const hintSeen = () => { try { return !!window.localStorage.getItem(HINT_KEY) } catch { return false } }

export default function PhotoZoom48({ imageKeys, index, onIndex, onClose, title, wide }) {
  const list = lotImageList(imageKeys)
  const n = list.length
  const root = useRef(null)
  const stage = useRef(null)
  const [view, setView] = useState({ s: 1, x: 0, y: 0 })
  const viewRef = useRef(view)
  const [drag, setDrag] = useState(0)                  // horizontal follow while swiping at normal size
  const [loaded, setLoaded] = useState(false)
  const [hint, setHint] = useState(() => !wide && !hintSeen())
  useEffect(() => {
    if (!hint) return undefined
    try { window.localStorage.setItem(HINT_KEY, '1') } catch { /* private mode: it may show again, which is harmless */ }
    const t = setTimeout(() => setHint(false), 5000)
    return () => clearTimeout(t)
  }, [hint])
  const pts = useRef(new Map())
  const gesture = useRef(null)
  const lastTap = useRef({ t: 0, x: 0, y: 0 })
  const opener = useRef(typeof document !== 'undefined' ? document.activeElement : null)
  const idxRef = useRef(index); idxRef.current = index

  const apply = useCallback((next) => { viewRef.current = next; setView(next) }, [])
  const bounds = (s) => {
    const el = stage.current
    const w = el ? el.clientWidth : 0, h = el ? el.clientHeight : 0
    return { mx: (w * (s - 1)) / 2, my: (h * (s - 1)) / 2 }
  }
  const fit = (s, x, y) => {
    const b = bounds(s)
    return { s, x: clamp(x, -b.mx, b.mx), y: clamp(y, -b.my, b.my) }
  }
  // Zoom to `s`, keeping the point under (cx, cy) (stage coordinates from its centre) where it is.
  const zoomAt = useCallback((s, cx, cy) => {
    const cur = viewRef.current
    const ns = clamp(s, 1, MAX_SCALE)
    if (ns === 1) return apply({ s: 1, x: 0, y: 0 })
    const k = ns / cur.s
    apply(fit(ns, cx - (cx - cur.x) * k, cy - (cy - cur.y) * k))
  }, [apply])
  const reset = useCallback(() => apply({ s: 1, x: 0, y: 0 }), [apply])
  const go = useCallback((d) => {
    if (n < 2) return
    reset(); setDrag(0)
    onIndex((idxRef.current + d + n) % n)
  }, [n, onIndex, reset])

  useEffect(() => { reset(); setDrag(0); setLoaded(false) }, [index])
  // Neighbours load ahead of time so a swipe never shows an empty box.
  useEffect(() => {
    if (n < 2) return
    for (const d of [1, -1]) { const im = new Image(); im.src = lotImageSrc(imageKeys, (index + d + n) % n) }
  }, [index, n, imageKeys])

  // Keys. Registered on window in the capture phase so the item page behind never sees them (it closes on Escape and changes photos on arrows).
  useEffect(() => {
    const onKey = (e) => {
      const k = e.key
      const handled = ['Escape', 'ArrowLeft', 'ArrowRight', '+', '=', '-', '_', '0', 'Tab'].includes(k)
      if (!handled) return
      if (k === 'Tab') {
        const els = [...root.current.querySelectorAll('button:not([disabled])')]
        if (!els.length) return
        const i = els.indexOf(document.activeElement)
        if (e.shiftKey && i <= 0) { e.preventDefault(); els[els.length - 1].focus() }
        else if (!e.shiftKey && (i === els.length - 1 || i < 0)) { e.preventDefault(); els[0].focus() }
        e.stopPropagation()
        return
      }
      e.stopPropagation(); e.preventDefault()
      if (k === 'Escape') onClose()
      else if (k === 'ArrowLeft') go(-1)
      else if (k === 'ArrowRight') go(1)
      else if (k === '+' || k === '=') zoomAt(viewRef.current.s * 1.5, 0, 0)
      else if (k === '-' || k === '_') zoomAt(viewRef.current.s / 1.5, 0, 0)
      else if (k === '0') reset()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [go, onClose, zoomAt, reset])

  useLayoutEffect(() => {
    const first = root.current && root.current.querySelector('button')
    if (first) first.focus()
    const o = opener.current
    return () => { if (o && typeof o.focus === 'function') { try { o.focus() } catch {} } }
  }, [])

  // Wheel zoom needs a non-passive listener to stop the page behind from scrolling.
  useEffect(() => {
    const el = stage.current
    if (!el) return
    const onWheel = (e) => {
      e.preventDefault()
      const r = el.getBoundingClientRect()
      zoomAt(viewRef.current.s * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [zoomAt])

  const local = (e) => {
    const r = stage.current.getBoundingClientRect()
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 }
  }
  const onDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (hint) setHint(false)
    try { stage.current.setPointerCapture(e.pointerId) } catch { /* a synthetic pointer has nothing to capture */ }
    pts.current.set(e.pointerId, { ...local(e), cx: e.clientX, cy: e.clientY })
    const v = viewRef.current
    if (pts.current.size === 1) gesture.current = { kind: 'one', sx: e.clientX, sy: e.clientY, v0: v, t0: Date.now(), moved: false, type: e.pointerType }
    else if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()]
      gesture.current = { kind: 'pinch', d0: dist(a, b), v0: v, mid0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, moved: true }
      setDrag(0)
    }
  }
  const onMove = (e) => {
    const g = gesture.current
    if (!g || !pts.current.has(e.pointerId)) return
    pts.current.set(e.pointerId, { ...local(e), cx: e.clientX, cy: e.clientY })
    if (g.kind === 'pinch' && pts.current.size >= 2) {
      const [a, b] = [...pts.current.values()]
      const ns = clamp(g.v0.s * (dist(a, b) / (g.d0 || 1)), 1, MAX_SCALE)
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
      const k = ns / g.v0.s
      apply(ns === 1 ? { s: 1, x: 0, y: 0 } : fit(ns, mid.x - (g.mid0.x - g.v0.x) * k, mid.y - (g.mid0.y - g.v0.y) * k))
      return
    }
    if (g.kind !== 'one') return
    const dx = e.clientX - g.sx, dy = e.clientY - g.sy
    if (!g.moved && Math.hypot(dx, dy) > 6) g.moved = true
    if (!g.moved) return
    if (g.v0.s > 1) apply(fit(g.v0.s, g.v0.x + dx, g.v0.y + dy))
    else setDrag(dx)
  }
  const onUp = (e) => {
    const g = gesture.current
    pts.current.delete(e.pointerId)
    if (!g) return
    if (g.kind === 'pinch') { if (pts.current.size < 2) gesture.current = pts.current.size ? { kind: 'none' } : null; return }
    if (g.kind !== 'one') { gesture.current = null; return }
    gesture.current = null
    const dx = e.clientX - g.sx
    if (g.moved) {
      if (g.v0.s === 1 && viewRef.current.s === 1) {
        const fast = Math.abs(dx) > 30 && Date.now() - g.t0 < 260
        if (Math.abs(dx) > 70 || fast) go(dx < 0 ? 1 : -1); else setDrag(0)
      }
      return
    }
    // A tap or a click.
    const p = local(e)
    if (g.type === 'mouse') { viewRef.current.s > 1 ? reset() : zoomAt(2.5, p.x, p.y); return }
    const now = Date.now(), lt = lastTap.current
    if (now - lt.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - lt.x, e.clientY - lt.y) < 40) {
      lastTap.current = { t: 0, x: 0, y: 0 }
      viewRef.current.s > 1 ? reset() : zoomAt(2.5, p.x, p.y)
    } else lastTap.current = { t: now, x: e.clientX, y: e.clientY }
  }
  const onCancel = (e) => { pts.current.delete(e.pointerId); gesture.current = null; setDrag(0) }

  const zoomed = view.s > 1.01
  const btn = { background: 'rgba(255,255,255,0.14)', color: '#fff', border: '1px solid rgba(255,255,255,0.28)', borderRadius: 999, minWidth: 44, height: 44, fontSize: 20, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 12px', lineHeight: 1 }
  const src = lotImageSrc(imageKeys, index)
  return createPortal(
    <div ref={root} className="photo-zoom" role="dialog" aria-modal="true" aria-label={`Photo viewer${title ? ': ' + title : ''}`}
      style={{ position: 'fixed', inset: 0, zIndex: 500, background: 'rgba(14,9,5,0.97)', display: 'flex', flexDirection: 'column', color: '#fff', overscrollBehavior: 'contain' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', minHeight: 60 }}>
        <div className="photo-zoom-count" role="status" aria-live="polite" style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>Photo {index + 1} of {n}</div>
        <button type="button" onClick={() => zoomAt(viewRef.current.s / 1.5, 0, 0)} disabled={!zoomed} aria-label="Zoom out" style={{ ...btn, opacity: zoomed ? 1 : 0.45 }}>−</button>
        <button type="button" onClick={() => zoomAt(Math.max(viewRef.current.s, 1) * 1.5, 0, 0)} disabled={view.s >= MAX_SCALE - 0.01} aria-label="Zoom in" style={btn}>+</button>
        <button type="button" onClick={onClose} aria-label="Close photo viewer" style={btn}>×</button>
      </div>
      <div ref={stage} className="photo-zoom-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onCancel}
        style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden', touchAction: 'none', userSelect: 'none', cursor: zoomed ? 'grab' : 'zoom-in' }}>
        <img key={index} src={src} alt={`${title || 'Item'}, photo ${index + 1} of ${n}`} draggable={false} onLoad={() => setLoaded(true)}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', display: 'block', transformOrigin: 'center center', opacity: loaded ? 1 : 0.2, transition: gesture.current ? 'none' : 'transform 180ms ease-out, opacity 120ms',
            transform: `translate3d(${view.x + (view.s === 1 ? drag : 0)}px, ${view.y}px, 0) scale(${view.s})`, willChange: 'transform' }} />
        {hint && !zoomed && (
          <div className="photo-pinch-hint" role="status" aria-live="polite" style={{ position: 'absolute', left: '50%', bottom: 18, transform: 'translateX(-50%)', maxWidth: 'calc(100% - 32px)', pointerEvents: 'none', background: 'rgba(255,255,255,0.94)', color: '#2A1C12', borderRadius: 999, padding: '10px 16px', fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8, boxShadow: '0 4px 16px rgba(0,0,0,0.35)', textAlign: 'center' }}>
            <span aria-hidden="true" style={{ fontSize: 18 }}>🤏</span>
            <span>Pinch to zoom{n > 1 ? ', swipe for the next photo' : ''}</span>
          </div>
        )}
        {n > 1 && wide && !zoomed && (
          <>
            <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => go(-1)} aria-label="Previous photo" style={{ ...btn, position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', width: 48, height: 48 }}>‹</button>
            <button type="button" onPointerDown={(e) => e.stopPropagation()} onClick={() => go(1)} aria-label="Next photo" style={{ ...btn, position: 'absolute', right: 16, top: '50%', transform: 'translateY(-50%)', width: 48, height: 48 }}>›</button>
          </>
        )}
      </div>
      <div className="photo-zoom-foot" style={{ minHeight: wide && n > 1 ? 92 : 40, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, padding: '8px 12px 12px', overflowX: 'auto' }}>
        {wide && n > 1 ? list.map((k, i) => (
          <button key={k + i} type="button" onClick={() => onIndex(i)} aria-label={`Show photo ${i + 1} of ${n}`} aria-pressed={i === index} style={{ padding: 0, background: 'none', border: 'none', flexShrink: 0, cursor: 'pointer', borderRadius: 8 }}>
            <img src={lotImageSrc(imageKeys, i)} alt="" loading="lazy" decoding="async" style={{ display: 'block', width: 72, height: 72, objectFit: 'cover', borderRadius: 8, border: i === index ? '2px solid #fff' : '2px solid transparent', opacity: i === index ? 1 : 0.6 }} />
          </button>
        )) : <div className="photo-zoom-hint" style={{ fontSize: 12, opacity: 0.75 }}>{wide ? (zoomed ? 'Drag to look around. Click to zoom out.' : 'Click or scroll to zoom.' + (n > 1 ? ' Arrow keys change photos.' : '')) : (zoomed ? 'Drag to look around. Double-tap to zoom out.' : n > 1 ? 'Swipe for the next photo. Double-tap or pinch to zoom.' : 'Double-tap or pinch to zoom.')}</div>}
      </div>
    </div>,
    document.body
  )
}
