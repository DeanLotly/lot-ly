import { useEffect, useState } from 'react'

const HINT_KEY = 'lotly-pwa-hint-dismissed'
const FORCE_HINT = typeof window !== 'undefined' && /(?:^|[?&])pwa-hint=1(?:&|$)/.test(window.location.search)

export function isIosDevice() {
  if (typeof navigator === 'undefined') return false
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function isStandaloneDisplay() {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(display-mode: standalone)').matches || !!window.navigator.standalone
}

export function registerServiceWorker({ onUpdate } = {}) {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => {}
  // The store apps ship their pages inside the app, so there is nothing for a service worker to cache or update.
  if (typeof window !== 'undefined' && window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function' && window.Capacitor.isNativePlatform()) return () => {}
  let unsubscribed = false
  // If a worker already controls this page, reload once when a new one takes over
  // so listing photos that failed under the old worker (its CSP blocked Unsplash)
  // are requested again under the new fetch handler.
  if (navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (unsubscribed) return
      window.location.reload()
    }, { once: true })
  }
  const setup = async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
      const announce = (registration) => {
        if (unsubscribed) return
        if (onUpdate) onUpdate(registration)
      }
      if (reg.waiting && navigator.serviceWorker.controller) announce(reg)
      reg.addEventListener('updatefound', () => {
        const sw = reg.installing
        if (!sw) return
        sw.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) announce(reg)
        })
      })
    } catch (_e) { /* registration is best-effort */ }
  }
  setup()
  return () => { unsubscribed = true }
}

export function reloadWithWaitingWorker(registration) {
  const waiting = registration && registration.waiting
  if (!waiting) { window.location.reload(); return }
  const onController = () => window.location.reload()
  navigator.serviceWorker.addEventListener('controllerchange', onController, { once: true })
  waiting.postMessage({ type: 'SKIP_WAITING' })
  // skipWaiting is also called in install; still reload after claim
  waiting.postMessage({ type: 'SKIP_WAITING' })
  // If the worker already skipped waiting, just reload shortly.
  setTimeout(() => { if (!document.hidden) window.location.reload() }, 400)
}

export function InstallHint() {
  const [mode, setMode] = useState(null) // 'android' | 'ios'
  const [deferred, setDeferred] = useState(null)

  useEffect(() => {
    if (isStandaloneDisplay()) return
    const dismissed = !FORCE_HINT && localStorage.getItem(HINT_KEY) === '1'
    const onPrompt = (e) => {
      e.preventDefault()
      setDeferred(e)
      if (!dismissed) setMode('android')
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    if (!dismissed && isIosDevice() && !window.matchMedia('(display-mode: standalone)').matches) {
      setMode('ios')
    }
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  const dismiss = () => {
    try { localStorage.setItem(HINT_KEY, '1') } catch (_e) { /* ignore */ }
    setMode(null)
    setDeferred(null)
  }

  const install = async () => {
    if (!deferred) return dismiss()
    deferred.prompt()
    try { await deferred.userChoice } catch (_e) { /* ignore */ }
    dismiss()
  }

  if (!mode) return null
  return (
    <div className="pwa-hint" role="dialog" aria-label="Install Lot-ly">
      <div className="pwa-hint-copy">
        <strong>Add Lot-ly to your home screen</strong>
        {mode === 'ios'
          ? <p>In Safari, tap the Share button, then <em>Add to Home Screen</em>.</p>
          : <p>Install the app for a faster, full-screen market on this device.</p>}
      </div>
      <div className="pwa-hint-actions">
        {mode === 'android' && deferred ? <button type="button" className="pwa-hint-install" onClick={install}>Install</button> : null}
        <button type="button" className="pwa-hint-dismiss" onClick={dismiss}>Not now</button>
      </div>
    </div>
  )
}
