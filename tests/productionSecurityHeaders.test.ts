import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('Cloudflare Pages applies a strict CSP scoped to the configured Supabase project', async () => {
  const headers = await readFile(new URL('../public/_headers', import.meta.url), 'utf8')
  const csp = headers.split('\n').find((line) => line.trimStart().startsWith('Content-Security-Policy:'))
  assert.ok(csp, 'production Pages headers must set an enforced Content-Security-Policy')
  assert.match(csp, /default-src 'self'/)
  assert.match(csp, /script-src 'self'/)
  assert.match(csp, /object-src 'none'/)
  assert.match(csp, /frame-ancestors 'none'/)
  assert.match(csp, /media-src 'self' blob: https:\/\/nmaljzkxfaqnmwkdhscg\.supabase\.co/)
  assert.match(csp, /nmaljzkxfaqnmwkdhscg\.supabase\.co/)
  assert.match(csp, /nmaljzkxfaqnmwkdhscg\.storage\.supabase\.co/)
  assert.match(csp, /wss:\/\/nmaljzkxfaqnmwkdhscg\.supabase\.co/)
  assert.doesNotMatch(csp, /https:\/\/\*\./)
})

test('Dependabot tracks the Windows Rust dependency graph weekly', async () => {
  const dependabot = await readFile(new URL('../.github/dependabot.yml', import.meta.url), 'utf8')
  assert.match(dependabot, /package-ecosystem: cargo\s+directory: \/src-tauri\s+schedule:\s+interval: weekly/)
})
