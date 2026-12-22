import assert from 'node:assert/strict'
import test from 'node:test'
import { getWorkspaceRealtimeDocumentAction } from '../src/modules/knowledge/services/workspaceRealtimePolicy.ts'

const base = {
  isActiveDocument: true,
  isSavingDocument: false,
  isDelete: false,
  eventVersion: 4,
  activeVersion: 3,
  hasActiveChanges: false,
}

test('ignores a realtime echo while the active document is being saved', () => {
  assert.equal(
    getWorkspaceRealtimeDocumentAction({ ...base, isSavingDocument: true }),
    'ignore',
  )
})

test('ignores an active-document event that is not newer than its local version', () => {
  assert.equal(
    getWorkspaceRealtimeDocumentAction({ ...base, eventVersion: 3 }),
    'ignore',
  )
  assert.equal(
    getWorkspaceRealtimeDocumentAction({ ...base, eventVersion: 2 }),
    'ignore',
  )
})

test('preserves a dirty active draft and reports a conflict for a newer event', () => {
  assert.equal(
    getWorkspaceRealtimeDocumentAction({ ...base, hasActiveChanges: true }),
    'conflict',
  )
})

test('uses a full list refresh for deletion events', () => {
  assert.equal(
    getWorkspaceRealtimeDocumentAction({ ...base, isDelete: true }),
    'refresh-list',
  )
  assert.equal(
    getWorkspaceRealtimeDocumentAction({ ...base, isDelete: true, hasActiveChanges: true }),
    'conflict',
  )
})

test('fetches a remote row for inserts and updates to inactive clean documents', () => {
  assert.equal(
    getWorkspaceRealtimeDocumentAction({ ...base, isActiveDocument: false }),
    'refresh-document',
  )
  assert.equal(
    getWorkspaceRealtimeDocumentAction({ ...base, isActiveDocument: true }),
    'refresh-document',
  )
})

test('unknown event versions do not suppress reconciliation', () => {
  assert.equal(
    getWorkspaceRealtimeDocumentAction({ ...base, eventVersion: Number.NaN }),
    'refresh-document',
  )
})
