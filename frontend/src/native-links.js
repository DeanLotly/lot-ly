// Pure helpers for opening links inside the store apps (kept free of React so they can be unit-tested).
const SITE_HOSTS = ['lot-ly.com', 'www.lot-ly.com']

/** "https://lot-ly.com/item/abc?x=1#top" -> "/item/abc?x=1#top"; anything that isn't one of our pages -> null. */
export function appPathFromUrl(raw) {
  try {
    const u = new URL(String(raw))
    if (u.protocol !== 'https:' || !SITE_HOSTS.includes(u.hostname)) return null
    const path = (u.pathname || '/') + (u.search || '') + (u.hash || '')
    return path.startsWith('/') && !path.startsWith('//') ? path : '/'
  } catch { return null }
}
/** Links inside a push payload are our own paths like "/account/orders". Never follow anything else. */
export function safePushLink(link) {
  return typeof link === 'string' && /^\/(?!\/)/.test(link) && link.length < 300 ? link : null
}

