import { useEffect, useRef, useState } from 'react'
import { IS_NATIVE, apiFetch, getToken } from './lib.jsx'
import { appPathFromUrl, safePushLink } from './native-links.js'

// Everything the store apps need on top of the website: opening lot-ly.com links inside the app, and phone push
// notifications. The Capacitor plugins (@capacitor/app, @capacitor/push-notifications) are installed in mobile/ and reached
// through the bridge (window.Capacitor.Plugins), so the website bundle carries no native code and none of this runs on the web.

const plugin = (name) => {
  try { return (typeof window !== 'undefined' && window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins[name]) || null } catch { return null }
}
export const nativePlatform = () => { try { return window.Capacitor.getPlatform() } catch { return '' } }
const platform = () => { try { return window.Capacitor.getPlatform() } catch { return '' } }

const ASKED_KEY = 'lotly-push-asked'
const TOKEN_KEY = 'lotly-push-token'

/** Called after something the member would want to hear back about (first message sent, first listing published). */
let engagedBefore = false // true once they have done it, even if the server's config had not arrived yet
export function markEngaged() {
  if (!IS_NATIVE) return
  engagedBefore = true
  try { window.dispatchEvent(new Event('lotly:engaged')) } catch { /* ignore */ }
}

/** Sign-out: tell the server this phone no longer belongs to the member (before the session is cleared). */
export function unregisterNativePush() {
  if (!IS_NATIVE) return
  try {
    const token = localStorage.getItem(TOKEN_KEY)
    if (!token) return
    localStorage.removeItem(TOKEN_KEY)
    apiFetch('/api/me/push-token/remove', { method: 'POST', headers: { Authorization: 'Bearer ' + getToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) }).catch(() => {})
  } catch { /* ignore */ }
}

async function sendTokenToServer(token) {
  try {
    localStorage.setItem(TOKEN_KEY, token)
    await apiFetch('/api/me/push-token', { method: 'POST', headers: { Authorization: 'Bearer ' + getToken(), 'Content-Type': 'application/json' }, body: JSON.stringify({ platform: platform(), token }) })
  } catch { /* retried on the next launch */ }
}

async function registerForPush() {
  const Push = plugin('PushNotifications')
  if (!Push) return
  try { await Push.register() } catch { /* the OS or the build refused; nothing to do */ }
}

/**
 * Mount once inside the app. Props: user (signed-in member or null), go (router), pushOn (server says push is configured
 * for this platform). Renders the "turn on notifications?" sheet when it is a good moment, and nothing otherwise.
 */
export default function NativeBridge({ user, go, pushOn }) {
  const [ask, setAsk] = useState(false)
  const goRef = useRef(go)
  goRef.current = go

  // Links to lot-ly.com open the app (Universal Links / App Links), and a tapped notification opens its page.
  useEffect(() => {
    if (!IS_NATIVE) return undefined
    const handles = []
    const App = plugin('App')
    if (App && App.addListener) {
      Promise.resolve(App.addListener('appUrlOpen', (e) => {
        const p = appPathFromUrl(e && e.url)
        if (p) goRef.current(p)
      })).then((h) => handles.push(h)).catch(() => {})
    }
    const Push = plugin('PushNotifications')
    if (Push && Push.addListener) {
      Promise.resolve(Push.addListener('registration', (t) => { if (t && t.value && getToken()) sendTokenToServer(t.value) })).then((h) => handles.push(h)).catch(() => {})
      Promise.resolve(Push.addListener('pushNotificationActionPerformed', (a) => {
        const link = safePushLink(a && a.notification && a.notification.data && a.notification.data.link)
        if (link) goRef.current(link)
      })).then((h) => handles.push(h)).catch(() => {})
    }
    return () => { handles.forEach((h) => { try { h && h.remove && h.remove() } catch { /* ignore */ } }) }
  }, [])

  // Already said yes on an earlier launch: quietly refresh the token each time they are signed in.
  useEffect(() => {
    if (!IS_NATIVE || !user || !pushOn) return
    const Push = plugin('PushNotifications')
    if (!Push || !Push.checkPermissions) return
    Promise.resolve(Push.checkPermissions()).then((p) => { if (p && p.receive === 'granted') registerForPush() }).catch(() => {})
  }, [user && user.id, pushOn])

  // The first time they send a message or publish a listing: that is when notifications are worth something to them.
  useEffect(() => {
    if (!IS_NATIVE || !user || !pushOn) return undefined
    const onEngaged = async () => {
      try {
        if (localStorage.getItem(ASKED_KEY)) return
        const Push = plugin('PushNotifications')
        if (!Push || !Push.checkPermissions) return
        const p = await Push.checkPermissions()
        if (p && p.receive === 'prompt') setAsk(true)
      } catch { /* ignore */ }
    }
    window.addEventListener('lotly:engaged', onEngaged)
    if (engagedBefore) onEngaged()
    return () => window.removeEventListener('lotly:engaged', onEngaged)
  }, [user && user.id, pushOn])

  const answer = async (yes) => {
    setAsk(false)
    try { localStorage.setItem(ASKED_KEY, String(Date.now())) } catch { /* ignore */ }
    if (!yes) return
    const Push = plugin('PushNotifications')
    try {
      const r = await Push.requestPermissions()
      if (r && r.receive === 'granted') await registerForPush()
    } catch { /* ignore */ }
  }

  if (!ask) return null
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="push-ask-title" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.45)', zIndex: 3000, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
      <div style={{ background: '#fffaf3', width: '100%', maxWidth: 480, borderRadius: '18px 18px 0 0', padding: '22px 20px calc(22px + env(safe-area-inset-bottom, 0px))', boxShadow: '0 -8px 30px rgba(0,0,0,.2)' }}>
        <h2 id="push-ask-title" style={{ margin: '0 0 8px', fontSize: 20 }}>Get a heads-up on your phone?</h2>
        <p style={{ margin: '0 0 16px', color: '#4b3a2b', lineHeight: 1.45, fontSize: 15 }}>We'll let you know when someone messages you, makes an offer, buys something, or when an order ships or arrives. Nothing else, and you can turn it off anytime in your phone's settings.</p>
        <button onClick={() => answer(true)} style={{ width: '100%', padding: '13px 16px', background: '#2A1C12', color: '#fff', border: 'none', borderRadius: 12, fontSize: 16, fontWeight: 600, marginBottom: 8 }}>Turn on notifications</button>
        <button onClick={() => answer(false)} style={{ width: '100%', padding: '12px 16px', background: 'transparent', color: '#4b3a2b', border: 'none', fontSize: 15 }}>Not now</button>
      </div>
    </div>
  )
}
