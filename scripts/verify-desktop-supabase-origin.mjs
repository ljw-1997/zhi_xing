import { randomBytes } from 'node:crypto'
import https from 'node:https'

const DESKTOP_ORIGIN = 'http://tauri.localhost'
const REQUEST_TIMEOUT_MS = 12_000

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

function parseAllowedList(value) {
  return (value ?? '')
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean)
}

function getDirectStorageOrigin(projectUrl) {
  const url = new URL(projectUrl)
  const suffix = '.supabase.co'
  if (
    url.protocol !== 'https:' ||
    !url.hostname.endsWith(suffix) ||
    url.hostname === 'supabase.co' ||
    url.hostname.endsWith('.storage.supabase.co')
  ) {
    throw new Error('VITE_SUPABASE_URL must be a hosted Supabase project HTTPS URL.')
  }

  url.hostname = url.hostname.slice(0, -suffix.length) + '.storage.supabase.co'
  url.pathname = ''
  url.search = ''
  url.hash = ''
  return url.origin
}

async function checkCorsPreflight({ label, url, method, headers }) {
  const response = await fetch(url, {
    method: 'OPTIONS',
    headers: {
      Origin: DESKTOP_ORIGIN,
      'Access-Control-Request-Method': method,
      'Access-Control-Request-Headers': headers.join(', '),
    },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })

  const allowOrigin = response.headers.get('access-control-allow-origin')
  assert(
    allowOrigin === '*' || allowOrigin === DESKTOP_ORIGIN,
    label + ': Access-Control-Allow-Origin does not allow ' + DESKTOP_ORIGIN,
  )

  const allowMethods = parseAllowedList(response.headers.get('access-control-allow-methods'))
  assert(
    allowMethods.includes('*') || allowMethods.includes(method.toLowerCase()) || ['get', 'head', 'post'].includes(method.toLowerCase()),
    label + ': Access-Control-Allow-Methods does not allow ' + method,
  )

  const allowHeaders = parseAllowedList(response.headers.get('access-control-allow-headers'))
  const missingHeaders = headers.filter((header) => {
    const lower = header.toLowerCase()
    // The CORS wildcard does not cover Authorization; it must be listed explicitly.
    return !allowHeaders.includes(lower) && !(allowHeaders.includes('*') && lower !== 'authorization')
  })
  assert(
    missingHeaders.length === 0,
    label + ': Access-Control-Allow-Headers is missing ' + missingHeaders.join(', '),
  )
  assert(response.status >= 200 && response.status < 300, label + ': preflight returned HTTP ' + response.status)

  console.log('PASS CORS ' + label + ' (' + method + ', HTTP ' + response.status + ')')
}

function checkRealtimeWebSocket(projectUrl, publishableKey) {
  const url = new URL('/realtime/v1/websocket', projectUrl)
  url.searchParams.set('apikey', publishableKey)
  url.searchParams.set('vsn', '1.0.0')

  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (error) => {
      if (settled) return
      settled = true
      if (error) reject(error)
      else resolve()
    }

    const request = https.request(url, {
      method: 'GET',
      headers: {
        Origin: DESKTOP_ORIGIN,
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
      },
    })

    request.setTimeout(REQUEST_TIMEOUT_MS, () => {
      request.destroy(new Error('Realtime WebSocket handshake timed out.'))
    })
    request.on('upgrade', (response, socket) => {
      if (response.statusCode !== 101) {
        socket.destroy()
        finish(new Error('Realtime did not accept the desktop WebSocket origin (HTTP ' + response.statusCode + ').'))
        return
      }
      socket.destroy()
      console.log('PASS Realtime WebSocket origin (' + DESKTOP_ORIGIN + ', HTTP 101)')
      finish()
    })
    request.on('response', (response) => {
      response.resume()
      finish(new Error('Realtime WebSocket handshake was rejected (HTTP ' + response.statusCode + ').'))
    })
    request.on('error', finish)
    request.end()
  })
}

async function main() {
  const projectUrl = process.env.VITE_SUPABASE_URL?.trim()
  const publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

  assert(projectUrl, 'Missing VITE_SUPABASE_URL.')
  assert(publishableKey?.startsWith('sb_publishable_'), 'A Supabase Publishable Key (sb_publishable_...) is required.')

  const storageOrigin = getDirectStorageOrigin(projectUrl)
  const projectOrigin = new URL(projectUrl).origin
  const commonHeaders = ['apikey', 'authorization', 'x-client-info']

  // OPTIONS checks exercise CORS only: no user session, database row or Storage object is read or changed.
  await checkCorsPreflight({
    label: 'Auth password sign-in',
    url: new URL('/auth/v1/token?grant_type=password', projectOrigin),
    method: 'POST',
    headers: [...commonHeaders, 'content-type'],
  })
  await checkCorsPreflight({
    label: 'PostgREST',
    url: new URL('/rest/v1/', projectOrigin),
    method: 'GET',
    headers: commonHeaders,
  })
  await checkCorsPreflight({
    label: 'Storage object upload',
    url: new URL('/storage/v1/object', projectOrigin),
    method: 'POST',
    headers: [...commonHeaders, 'cache-control', 'content-type', 'x-upsert'],
  })
  const tusEndpoint = new URL('/storage/v1/upload/resumable', storageOrigin)
  await checkCorsPreflight({
    label: 'TUS upload creation',
    url: tusEndpoint,
    method: 'POST',
    headers: [
      ...commonHeaders,
      'content-type',
      'tus-resumable',
      'upload-length',
      'upload-metadata',
      'x-upsert',
    ],
  })
  await checkCorsPreflight({
    label: 'TUS chunk transfer',
    url: tusEndpoint,
    method: 'PATCH',
    headers: [...commonHeaders, 'content-type', 'tus-resumable', 'upload-offset'],
  })
  await checkCorsPreflight({
    label: 'TUS resume probe',
    url: tusEndpoint,
    method: 'HEAD',
    headers: [...commonHeaders, 'tus-resumable'],
  })

  // This performs only the HTTP WebSocket upgrade handshake using the public key.
  // It does not join a channel or subscribe to user data.
  await checkRealtimeWebSocket(projectOrigin, publishableKey)
  console.log('Desktop origin Supabase connectivity checks passed.')
}

main().catch((error) => {
  console.error('Desktop origin Supabase connectivity check failed: ' + (error instanceof Error ? error.message : String(error)))
  process.exitCode = 1
})
