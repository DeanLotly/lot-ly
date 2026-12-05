import { readdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

const dist = join(process.cwd(), 'dist')
const walk = (dir, prefix = '') => {
  const out = []
  for (const name of readdirSync(dir)) {
    const rel = prefix ? `${prefix}/${name}` : name
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...walk(full, rel))
    else out.push('/' + rel.replace(/\\/g, '/'))
  }
  return out
}

const files = walk(dist).filter((p) => {
  if (p === '/sw.js' || p === '/_headers' || p === '/_redirects') return false
  // Don't precache the huge OG image; icons + shell are enough.
  if (p === '/og-hearth.jpg' || p === '/og-hearth.png') return false
  return true
})

// Bump this when the generated fetch/install logic changes, since sw.js is
// written after the hash and would otherwise keep the same cache name.
const SW_LOGIC = '3'
const hash = createHash('sha256')
hash.update(SW_LOGIC)
for (const p of files.sort()) {
  try { hash.update(p); hash.update(readFileSync(join(dist, p.slice(1)))) } catch { hash.update(p) }
}
const version = 'hearth-' + hash.digest('hex').slice(0, 12)
const precache = JSON.stringify(files, null, 2)

const sw = `/* Lot-ly service worker ${version} — generated at build. */
const VERSION = ${JSON.stringify(version)};
const SHELL = 'lotly-shell-' + VERSION;
const PRECACHE = ${precache};

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await cache.addAll(PRECACHE);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== SHELL && k.startsWith('lotly-')).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isApi = (url) => url.pathname.startsWith('/api/') || url.hostname.includes('lot-ly-api');

const isAuthed = (request) => request.headers.has('Authorization') || request.headers.has('authorization');

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // Cross-origin photos (Unsplash, Pexels, etc.) must not be intercepted.
  // The worker is served with the page CSP, and connect-src does not include
  // those hosts, so fetch() from the worker fails with net::ERR_FAILED once
  // the worker controls the page. Let the browser load them under img-src.
  if (url.origin !== self.location.origin && !isApi(url)) return;

  if (isApi(url)) {
    if (isAuthed(request)) {
      event.respondWith(fetch(request).catch(() => new Response(JSON.stringify({ error: 'You are offline' }), {
        status: 503, headers: { 'Content-Type': 'application/json' },
      })));
      return;
    }
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        return fresh;
      } catch (err) {
        const cached = await caches.match(request);
        if (cached) return cached;
        throw err;
      }
    })());
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        const copy = fresh.clone();
        caches.open(SHELL).then((c) => c.put(request, copy)).catch(() => {});
        return fresh;
      } catch {
        return (await caches.match('/offline.html')) || (await caches.match('/index.html')) || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;
    try {
      const fresh = await fetch(request);
      if (fresh && fresh.ok && url.origin === self.location.origin) {
        const copy = fresh.clone();
        caches.open(SHELL).then((c) => c.put(request, copy)).catch(() => {});
      }
      return fresh;
    } catch {
      if (url.pathname.endsWith('.html')) return (await caches.match('/offline.html')) || Response.error();
      throw new Error('offline');
    }
  })());
});
`

writeFileSync(join(dist, 'sw.js'), sw)
console.log('service worker', version, 'precache', files.length)
