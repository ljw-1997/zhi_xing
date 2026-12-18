import assert from 'node:assert/strict'
import test from 'node:test'
import { getNoteTagDisplay } from '../src/modules/knowledge/services/noteTagDisplay.ts'

test('collapsed note metadata shows two complete tags and counts only the remainder', () => {
  assert.deepEqual(getNoteTagDisplay(0, false), { visibleCount: 0, remainingCount: 0, canExpand: false })
  assert.deepEqual(getNoteTagDisplay(1, false), { visibleCount: 1, remainingCount: 0, canExpand: false })
  assert.deepEqual(getNoteTagDisplay(2, false), { visibleCount: 2, remainingCount: 0, canExpand: false })
  assert.deepEqual(getNoteTagDisplay(5, false), { visibleCount: 2, remainingCount: 3, canExpand: true })
})

test('expanded note metadata displays every tag', () => {
  assert.deepEqual(getNoteTagDisplay(5, true), { visibleCount: 5, remainingCount: 3, canExpand: true })
})

test('note tag display handles invalid counts safely', () => {
  assert.deepEqual(getNoteTagDisplay(-1, false), { visibleCount: 0, remainingCount: 0, canExpand: false })
  assert.deepEqual(getNoteTagDisplay(Number.NaN, false), { visibleCount: 0, remainingCount: 0, canExpand: false })
})
