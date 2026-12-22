import assert from 'node:assert/strict'
import test from 'node:test'
import { findGarbageStorageObjects } from '../src/modules/knowledge/services/attachmentCleanup.ts'

const userId = '10000000-0000-4000-8000-000000000001'
const documentId = '20000000-0000-4000-8000-000000000001'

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
    createdAt: null,
    ...overrides,
  }
}

test('keeps ordinary attachments under an existing note', () => {
  const path = userId + '/' + documentId + '/report.pdf'
  const result = findGarbageStorageObjects(userId, [document()], [object(path)])
  assert.deepEqual(result.candidates, [])
})

test('marks missing-note objects immediately regardless of their creation timestamp', () => {
  const recent = userId + '/30000000-0000-4000-8000-000000000001/recent-file.pdf'
  const undated = userId + '/30000000-0000-4000-8000-000000000002/undated-file.pdf'
  const paths = [recent, undated]
  const result = findGarbageStorageObjects(userId, [document()], [
    object(recent, { createdAt: '2026-12-21T11:59:00.000Z' }),
    object(undated, { createdAt: null }),
  ])
  assert.deepEqual(result.candidates.map((item) => item.path), paths)
  assert.ok(result.candidates.every((item) => item.reason === 'missing-document'))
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
  const result = findGarbageStorageObjects(userId, [document(documentId, content)], [object(path)])
  assert.deepEqual(result.candidates, [])
  assert.equal(result.deferredCount, 0)
})

test('marks unreferenced embedded media immediately regardless of creation timestamp', () => {
  const recent = userId + '/' + documentId + '/embedded-media/recent.png'
  const undated = userId + '/' + documentId + '/embedded-media/undated.png'
  const paths = [recent, undated]
  const result = findGarbageStorageObjects(userId, [document()], [
    object(recent, { createdAt: '2026-12-21T11:59:00.000Z' }),
    object(undated, { createdAt: null }),
  ])
  assert.deepEqual(result.candidates.map((item) => item.path), paths)
  assert.ok(result.candidates.every((item) => item.reason === 'unreferenced-embedded-media'))
})

test('keeps normal attachments when Storage reports zero or missing size metadata', () => {
  const zero = userId + '/' + documentId + '/zero.pdf'
  const unknown = userId + '/' + documentId + '/unknown.pdf'
  const result = findGarbageStorageObjects(userId, [document()], [
    object(zero, { size: 0 }),
    object(unknown, { size: 0, sizeKnown: false }),
  ])
  assert.deepEqual(result.candidates, [])
  assert.equal(result.deferredCount, 2)
})

test('unknown nested paths are never considered for deletion', () => {
  const paths = [
    userId + '/' + documentId + '/unexpected/deep/file.bin',
    userId + '/' + documentId + '/unexpected/old.bin',
  ]
  const result = findGarbageStorageObjects(userId, [document()], paths.map((path) => object(path)))
  assert.equal(result.deferredCount, 2)
  assert.deepEqual(result.candidates, [])
})

test('does not delete unknown nested paths when the parent note is missing', () => {
  const path = userId + '/30000000-0000-4000-8000-000000000001/unrecognized-subfolder/file.bin'
  const result = findGarbageStorageObjects(userId, [document()], [object(path)])
  assert.deepEqual(result.candidates, [])
  assert.equal(result.deferredCount, 1)
})

test('ignores objects outside the authenticated user prefix', () => {
  const otherUserPath = '40000000-0000-4000-8000-000000000001/' + documentId + '/foreign.pdf'
  const malformedPath = userId + '/../foreign.pdf'
  const result = findGarbageStorageObjects(userId, [document()], [
    object(otherUserPath),
    object(malformedPath),
  ])
  assert.deepEqual(result.candidates, [])
  assert.equal(result.scannedCount, 2)
})
