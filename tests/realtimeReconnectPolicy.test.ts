import assert from 'node:assert/strict'
import test from 'node:test'
import {
  hasReconnectVersionConflict,
  shouldReconcileAfterRealtimeSubscription,
} from '../src/modules/knowledge/services/realtimeReconnectPolicy.ts'

test('the initial realtime subscription does not trigger redundant refresh', () => {
  assert.equal(shouldReconcileAfterRealtimeSubscription('SUBSCRIBED', false), false)
})

test('a later successful subscription triggers a reconciliation pass', () => {
  assert.equal(shouldReconcileAfterRealtimeSubscription('SUBSCRIBED', true), true)
  assert.equal(shouldReconcileAfterRealtimeSubscription('CHANNEL_ERROR', true), false)
  assert.equal(shouldReconcileAfterRealtimeSubscription('TIMED_OUT', true), false)
})

test('reconnect conflicts are surfaced only when a local draft exists and the cloud base moved', () => {
  assert.equal(hasReconnectVersionConflict(true, 4, 5), true)
  assert.equal(hasReconnectVersionConflict(true, 4, null), true)
  assert.equal(hasReconnectVersionConflict(true, 4, 4), false)
  assert.equal(hasReconnectVersionConflict(false, 4, 5), false)
})
