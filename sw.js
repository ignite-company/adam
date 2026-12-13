const CACHE = 'adam-shell-executive-1'
const SHELL = [
  '/',
  '/index.html',
  '/style.css',
  '/app.js',
  '/core.js',
  '/paint.js',
  '/assistant.js',
  '/executive/client.js',
  '/executive/brief.js',
  '/executive/model.js',
  '/executive/reasoner.js',
  '/manifest.webmanifest',
  '/icon.svg',
  ...['output', 'models', 'inference', 'gate', 'capture', 'session', 'browser'].map(
    (name) => '/voice/' + name + '.js',
  ),
]
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL))
      .then(() => self.skipWaiting()),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('adam-shell-') && k !== CACHE).map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return
  const clip = /^\/clips\/[a-z]+\.mp3$/.test(url.pathname)
  if (!clip && !SHELL.includes(url.pathname)) return
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      const hit = await cache.match(url.pathname)
      if (clip && hit) return hit
      try {
        const response = await fetch(event.request, { cache: 'no-cache' })
        if (response.status === 200 && !response.redirected)
          await cache.put(url.pathname, response.clone()).catch(() => {})
        return response
      } catch (e) {
        if (hit) return hit
        throw e
      }
    })(),
  )
})
