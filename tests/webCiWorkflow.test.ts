import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('web workflow remains a CI gate and does not publish to GitHub Pages', async () => {
  const workflow = await readFile(new URL('../.github/workflows/web-ci.yml', import.meta.url), 'utf8')

  assert.match(workflow, /^name: Web CI/m)
  assert.match(workflow, /pull_request:/)
  assert.match(workflow, /npm audit --audit-level=high/)
  assert.match(workflow, /npm test/)
  assert.match(workflow, /npm run test:e2e/)
  assert.match(workflow, /npm run build/)
  assert.match(workflow, /VITE_SUPABASE_PUBLISHABLE_KEY/)
  assert.doesNotMatch(workflow, /VITE_BASE_PATH|configure-pages|upload-pages-artifact|deploy-pages|pages: write|id-token: write/)
})

test('Windows portable builds remain an independent workflow', async () => {
  const workflow = await readFile(new URL('../.github/workflows/windows-portable.yml', import.meta.url), 'utf8')

  assert.match(workflow, /Build Windows portable application/)
  assert.match(workflow, /desktop:build:portable|tauri\.portable\.conf\.json/)
})
