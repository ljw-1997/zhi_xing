import assert from 'node:assert/strict'
import test from 'node:test'
import {
  beginDocumentRefreshRequest,
  isCurrentDocumentRefreshRequest,
} from '../src/modules/knowledge/services/documentRefreshRequests.ts'

test('a later broadcast for the same note invalidates an older in-flight read', () => {
  const requests = new Map<string, number>()
  const older = beginDocumentRefreshRequest(requests, 'note-1')
  const newer = beginDocumentRefreshRequest(requests, 'note-1')

  assert.equal(isCurrentDocumentRefreshRequest(requests, older), false)
  assert.equal(isCurrentDocumentRefreshRequest(requests, newer), true)
})

test('refresh requests for separate notes do not invalidate each other', () => {
  const requests = new Map<string, number>()
  const first = beginDocumentRefreshRequest(requests, 'note-1')
  const second = beginDocumentRefreshRequest(requests, 'note-2')

  assert.equal(isCurrentDocumentRefreshRequest(requests, first), true)
  assert.equal(isCurrentDocumentRefreshRequest(requests, second), true)
})

test('a repeated update after a delete invalidates an earlier request token', () => {
  const requests = new Map<string, number>()
  const updateBeforeDelete = beginDocumentRefreshRequest(requests, 'note-1')
  beginDocumentRefreshRequest(requests, 'note-1') // DELETE notification
  const updateAfterDelete = beginDocumentRefreshRequest(requests, 'note-1')

  assert.equal(isCurrentDocumentRefreshRequest(requests, updateBeforeDelete), false)
  assert.equal(isCurrentDocumentRefreshRequest(requests, updateAfterDelete), true)
})
