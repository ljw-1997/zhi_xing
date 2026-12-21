import assert from 'node:assert/strict'
import test from 'node:test'
import { findGarbageStorageObjects } from '../src/modules/knowledge/services/attachmentCleanup.ts'

const userId = '10000000-0000-4000-8000-000000000001'
const documentId = '20000000-0000-4000-8000-000000000001'
const now = Date.parse('2026-12-21T12:00:00.000Z')
const oldDate = '2026-12-19T00:00:00.000Z'
const recentDate = '2026-12-21T08:00:00.000Z'

function document(id = documentId, content_json: unknown = { type: 'doc', content: [] }) {
  return { id, content_json }
}

function object(path: string, overrides: Partial<{
  name: string
  size: number
  sizeKnown: boolean
  createdAt: string | null
}> = {}) {
  return {
    path,
    name: path.split('/').at(-1) ?? '',
    size: 1234,
    sizeKnown: true,
    createdAt: oldDate,
    ...overrides,
  }
}

test('keeps ordinary attachments under an existing note', () => {
  const path = userId + '/' + documentId + '/report.pdf'
  const result = findGarbageStorageObjects(userId, [document()], [object(path)], now)
  assert.deepEqual(result.candidates, [])
})

test('marks objects whose parent note no longer exists', () => {
  const path = userId + '/30000000-0000-4000-8000-000000000001/old-file.pdf'
  const result = findGarbageStorageObjects(userId, [document()], [object(path)], now)
  assert.equal(result.candidates.length, 1)
  assert.equal(result.candidates[0].reason, 'missing-document')
})

test('keeps embedded media referenced by the saved document body', () => {
  const path = userId + '/' + documentId + '/embedded-media/image.png'
  const content = {
    type: 'doc',
    content: [{
      type: 'embeddedImage',
      attrs: { path },
    }],
  }
  const result = findGarbageStorageObjects(userId, [document(documentId, content)], [object(path)], now)
  assert.deepEqual(result.candidates, [])
  assert.equal(result.deferredCount, 0)
})

test('marks old embedded media that is no longer referenced', () => {
  const path = userId + '/' + documentId + '/embedded-media/unused.png'
  const result = findGarbageStorageObjects(userId, [document()], [object(path)], now)
  assert.equal(result.candidates.length, 1)
  assert.equal(result.candidates[0].reason, 'unreferenced-embedded-media')
})

test('keeps recent or undated embedded media in the grace period', () => {
  const recent = userId + '/' + documentId + '/embedded-media/recent.png'
  const undated = userId + '/' + documentId + '/embedded-media/undated.png'
  const result = findGarbageStorageObjects(userId, [document()], [
    object(recent, { createdAt: recentDate }),
    object(undated, { createdAt: null }),
  ], now)
  assert.deepEqual(result.candidates, [])
  assert.equal(result.deferredCount, 2)
})

test('marks zero-byte or missing-size root objects for explicit review', () => {
  const zero = userId + '/' + documentId + '/zero.pdf'
  const unknown = userId + '/' + documentId + '/unknown.pdf'
  const result = findGarbageStorageObjects(userId, [document()], [
    object(zero, { size: 0 }),
    object(unknown, { size: 0, sizeKnown: false }),
  ], now)
  assert.deepEqual(result.candidates.map((item) => item.reason), [
    'missing-size-metadata',
    'missing-size-metadata',
  ])
})

test('unknown nested paths are never considered for deletion', () => {
  const recent = userId + '/' + documentId + '/unexpected/deep/file.bin'
  const old = userId + '/' + documentId + '/unexpected/old.bin'
  const result = findGarbageStorageObjects(userId, [document()], [
    object(recent, { createdAt: recentDate }),
    object(old),
  ], now)
  assert.equal(result.deferredCount, 2)
  assert.deepEqual(result.candidates, [])
})

test('does not delete unknown nested paths when the parent note is missing', () => {
  const path = userId + '/30000000-0000-4000-8000-000000000001/unrecognized-subfolder/file.bin'
  const result = findGarbageStorageObjects(userId, [document()], [object(path)], now)
  assert.deepEqual(result.candidates, [])
  assert.equal(result.deferredCount, 1)
})

test('ignores objects outside the authenticated user prefix', () => {
  const otherUserPath = '40000000-0000-4000-8000-000000000001/' + documentId + '/foreign.pdf'
  const malformedPath = userId + '/../foreign.pdf'
  const result = findGarbageStorageObjects(userId, [document()], [
    object(otherUserPath),
    object(malformedPath),
  ], now)
  assert.deepEqual(result.candidates, [])
  assert.equal(result.scannedCount, 2)
})
