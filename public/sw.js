const CACHE_NAME = 'zhi-xing-shell-v3'
const BASE_URL = new URL('./', self.location.href)
const BASE_PATH = BASE_URL.pathname
const APP_SHELL = BASE_URL.href

async function cacheUrl(cache, url) {
  try {
    const response = await fetch(url, { cache: 'reload' })
    if (response.ok) await cache.put(url, response)
  } catch {
    // An optional resource must not block installation of the application shell.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    const response = await fetch(APP_SHELL, { cache: 'reload' })
    if (response.ok) {
      await cache.put(APP_SHELL, response.clone())
      const html = await response.text()
      const htmlAssets = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
        .map((match) => match[1])
        .filter((path) => path.startsWith(BASE_PATH) && !path.endsWith('/'))
      await Promise.all(htmlAssets.map((path) => cacheUrl(cache, new URL(path, BASE_URL).href)))
    }

    // Vite's manifest includes dynamically imported chunks as well as the
    // entry bundle. Precache every emitted file so local backup import and
    // other lazy features remain available after the first online install.
    const manifestUrl = new URL('.vite/manifest.json', BASE_URL).href
    try {
      const manifestResponse = await fetch(manifestUrl, { cache: 'reload' })
      if (manifestResponse.ok) {
        await cache.put(manifestUrl, manifestResponse.clone())
        const manifest = await manifestResponse.json()
        const assetUrls = new Set()
        for (const entry of Object.values(manifest)) {
          if (entry && typeof entry.file === 'string') assetUrls.add(new URL(entry.file, BASE_URL).href)
          for (const file of [...(entry?.css ?? []), ...(entry?.assets ?? [])]) {
            if (typeof file === 'string') assetUrls.add(new URL(file, BASE_URL).href)
          }
        }
        await Promise.all([...assetUrls].map((url) => cacheUrl(cache, url)))
      }
    } catch {
      // Keep the shell usable even if the optional Vite manifest is unavailable.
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

  if (url.pathname.includes('/assets/') || /\.(?:svg|webmanifest|ico|json)$/.test(url.pathname)) {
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
