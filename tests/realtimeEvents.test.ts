import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getPrivateRealtimeTopic,
  parseRealtimeTableChangeEvent,
} from '../src/modules/knowledge/services/realtimeEvents.ts'

test('private realtime topics are scoped to the authenticated user id', () => {
  assert.equal(getPrivateRealtimeTopic('user-a'), 'user:user-a')
  assert.equal(getPrivateRealtimeTopic('user-b'), 'user:user-b')
  assert.notEqual(getPrivateRealtimeTopic('user-a'), getPrivateRealtimeTopic('user-b'))
})

test('realtime parser unwraps Supabase Broadcast payload envelopes', () => {
  const event = {
    table: 'knowledge_documents',
    operation: 'UPDATE',
    id: 'note-1',
    version: 7,
    record_date: null,
  }
  assert.deepEqual(parseRealtimeTableChangeEvent({ payload: event }), event)
})

test('realtime parser accepts the direct event shape and null payload fallback', () => {
  const direct = { table: 'daily_records', operation: 'INSERT', record_date: '2026-12-21' }
  assert.deepEqual(parseRealtimeTableChangeEvent(direct), direct)
  assert.deepEqual(parseRealtimeTableChangeEvent({ payload: null, table: 'knowledge_folders', operation: 'DELETE' }), {
    payload: null,
    table: 'knowledge_folders',
    operation: 'DELETE',
  })
})

test('realtime parser ignores null, primitive, and incomplete events', () => {
  for (const value of [
    null,
    undefined,
    'invalid',
    42,
    {},
    { table: 'knowledge_documents' },
    { operation: 'UPDATE' },
    { payload: null },
    { payload: 'not-an-object' },
    { payload: { table: '', operation: 'UPDATE' } },
  ]) {
    assert.equal(parseRealtimeTableChangeEvent(value), null)
  }
})
