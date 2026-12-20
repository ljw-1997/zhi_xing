const CACHE_NAME = 'zhi-xing-shell-v2'
const BASE_URL = new URL('./', self.location.href)
const BASE_PATH = BASE_URL.pathname
const APP_SHELL = BASE_URL.href

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    const response = await fetch(APP_SHELL, { cache: 'reload' })
    if (response.ok) {
      await cache.put(APP_SHELL, response.clone())
      const html = await response.text()
      const assetPaths = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
        .map((match) => match[1])
        .filter((path) => path.startsWith(BASE_PATH) && !path.endsWith('/'))
      await Promise.all(assetPaths.map(async (path) => {
        try {
          const asset = await fetch(path, { cache: 'reload' })
          if (asset.ok) await cache.put(path, asset)
        } catch {
          // One optional asset must not block offline shell installation.
        }
      }))
    }
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((key) => key.startsWith('zhi-xing-shell-') && key !== CACHE_NAME).map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE_PATH)) return

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME)
      try {
        const response = await fetch(request)
        if (response.ok) await cache.put(APP_SHELL, response.clone())
        return response
      } catch {
        return (await cache.match(APP_SHELL)) || Response.error()
      }
    })())
    return
  }

  if (url.pathname.includes('/assets/') || /\.(?:svg|webmanifest|ico)$/.test(url.pathname)) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME)
      const cached = await cache.match(request)
      if (cached) return cached
      try {
        const response = await fetch(request)
        if (response.ok) await cache.put(request, response.clone())
        return response
      } catch {
        return cached || Response.error()
      }
    })())
  }
})
