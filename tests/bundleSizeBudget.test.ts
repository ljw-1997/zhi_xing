import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  checkJavaScriptBundleSize,
  evaluateJavaScriptChunks,
  MAX_JAVASCRIPT_CHUNK_BYTES,
} from '../scripts/check-bundle-size.mjs'

test('bundle budget accepts chunks at or below the configured limit', () => {
  const report = evaluateJavaScriptChunks([
    { name: 'app.js', bytes: 449_970 },
    { name: 'editor.js', bytes: MAX_JAVASCRIPT_CHUNK_BYTES },
  ])
  assert.equal(report.passed, true)
  assert.deepEqual(report.oversized, [])
  assert.equal(report.chunks[0].name, 'editor.js')
})

test('bundle budget rejects any JavaScript chunk above 500 kB', () => {
  const report = evaluateJavaScriptChunks([
    { name: 'app.js', bytes: 449_970 },
    { name: 'editor.js', bytes: MAX_JAVASCRIPT_CHUNK_BYTES + 1 },
  ])
  assert.equal(report.passed, false)
  assert.deepEqual(report.oversized.map((chunk) => chunk.name), ['editor.js'])
})

test('bundle budget validates configuration and sorts largest chunks first', () => {
  assert.throws(() => evaluateJavaScriptChunks([], 0), /positive safe integer/)
  const report = evaluateJavaScriptChunks([
    { name: 'small.js', bytes: 100 },
    { name: 'large.js', bytes: 300 },
    { name: 'medium.js', bytes: 200 },
  ])
  assert.deepEqual(report.chunks.map((chunk) => chunk.name), ['large.js', 'medium.js', 'small.js'])
})

test('bundle scanner counts JavaScript assets only and rejects a build without JS chunks', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'zhi-xing-bundle-'))
  try {
    await writeFile(join(directory, 'app.js'), 'export {}')
    await writeFile(join(directory, 'styles.css'), 'x'.repeat(MAX_JAVASCRIPT_CHUNK_BYTES + 1))
    const report = await checkJavaScriptBundleSize(directory)
    assert.deepEqual(report.chunks.map((chunk) => chunk.name), ['app.js'])

    const emptyDirectory = join(directory, 'empty')
    await mkdir(emptyDirectory)
    await writeFile(join(emptyDirectory, 'styles.css'), 'body {}')
    await assert.rejects(
      () => checkJavaScriptBundleSize(emptyDirectory),
      /No JavaScript build chunks found/,
    )
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})
