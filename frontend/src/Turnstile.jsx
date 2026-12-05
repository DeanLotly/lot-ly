import { useEffect, useRef } from 'react'

// Cloudflare Turnstile (free, low friction: usually invisible or one click). Rendered only when the API's /api/config
// advertises a site key, so signup works unchanged until the key is configured. The token is single use: bump `resetKey`
// after every attempt to get a fresh one.
const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
let loading = null
function loadTurnstile() {
  if (typeof window === 'undefined') return Promise.reject(new Error('no window'))
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = SRC
      s.async = true
      s.defer = true
      s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile missing')))
      s.onerror = () => { loading = null; reject(new Error('turnstile blocked')) }
      document.head.appendChild(s)
    })
  }
  return loading
}

export default function TurnstileBox({ siteKey, onToken, resetKey = 0 }) {
  const ref = useRef(null)
  const widget = useRef(null)
  useEffect(() => {
    if (!siteKey) return undefined
    let dead = false
    onToken('')
    loadTurnstile().then((ts) => {
      if (dead || !ref.current) return
      if (widget.current != null) { try { ts.remove(widget.current) } catch { /* ignore */ } widget.current = null }
      widget.current = ts.render(ref.current, {
        sitekey: siteKey,
        theme: 'light',
        size: 'flexible',
        appearance: 'interaction-only',
        callback: (t) => onToken(t),
        'expired-callback': () => onToken(''),
        'error-callback': () => onToken(''),
      })
    }).catch(() => { /* blocked by an extension: the API decides whether a token is required */ })
    return () => {
      dead = true
      if (widget.current != null && window.turnstile) { try { window.turnstile.remove(widget.current) } catch { /* ignore */ } widget.current = null }
    }
  }, [siteKey, resetKey])
  if (!siteKey) return null
  return <div ref={ref} role="group" aria-label="Security check" style={{ marginBottom: 10, minHeight: 0 }} />
}
