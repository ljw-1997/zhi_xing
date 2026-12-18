import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEFAULT_STATUSBAR_GROUP_SHARES,
  getStatusbarTagDisplay,
  normalizeStatusbarGroupShares,
  resizeStatusbarGroupPair,
} from '../src/modules/knowledge/services/statusbarLayout.ts'

test('status bar layout falls back to defaults for invalid saved values', () => {
  assert.deepEqual(normalizeStatusbarGroupShares(null), DEFAULT_STATUSBAR_GROUP_SHARES)
  assert.deepEqual(normalizeStatusbarGroupShares([1, 2, 3]), DEFAULT_STATUSBAR_GROUP_SHARES)
  assert.deepEqual(normalizeStatusbarGroupShares([1, '2', 3, 4]), DEFAULT_STATUSBAR_GROUP_SHARES)
})

test('status bar layout normalizes valid saved weights to 100 percent', () => {
  const shares = normalizeStatusbarGroupShares([2, 2, 4, 2])
  assert.equal(shares.reduce((sum, value) => sum + value, 0), 100)
  assert.deepEqual(shares, [20, 20, 40, 20])
})

test('dragging a divider reallocates only its adjacent groups', () => {
  const before = [...DEFAULT_STATUSBAR_GROUP_SHARES] as typeof DEFAULT_STATUSBAR_GROUP_SHARES
  const after = resizeStatusbarGroupPair(before, 0, 240, 160, 40, 150, 100)
  assert.ok(after[0] > before[0])
  assert.ok(after[1] < before[1])
  assert.equal(after[2], before[2])
  assert.equal(after[3], before[3])
  assert.ok(Math.abs(after.reduce((sum, value) => sum + value, 0) - 100) < 1e-9)
})

test('dragging respects the minimum width of the adjacent groups', () => {
  const after = resizeStatusbarGroupPair(DEFAULT_STATUSBAR_GROUP_SHARES, 1, 120, 180, 300, 110, 150)
  const pairTotal = DEFAULT_STATUSBAR_GROUP_SHARES[1] + DEFAULT_STATUSBAR_GROUP_SHARES[2]
  assert.ok(Math.abs(after[1] - pairTotal * 150 / 300) < 1e-9)

  const reverse = resizeStatusbarGroupPair(DEFAULT_STATUSBAR_GROUP_SHARES, 1, 120, 180, -300, 110, 150)
  assert.ok(Math.abs(reverse[1] - pairTotal * 110 / 300) < 1e-9)
})

test('new status bar defaults reserve a compact folder group and balanced remaining groups', () => {
  assert.deepEqual(DEFAULT_STATUSBAR_GROUP_SHARES, [15, 29, 27, 29])
})


test('collapsed status bar displays up to two complete tags and counts only the remainder', () => {
  assert.deepEqual(getStatusbarTagDisplay(0, false), {
    visibleCount: 0,
    remainingCount: 0,
    canExpand: false,
  })
  assert.deepEqual(getStatusbarTagDisplay(1, false), {
    visibleCount: 1,
    remainingCount: 0,
    canExpand: false,
  })
  assert.deepEqual(getStatusbarTagDisplay(2, false), {
    visibleCount: 2,
    remainingCount: 0,
    canExpand: false,
  })
  assert.deepEqual(getStatusbarTagDisplay(5, false), {
    visibleCount: 2,
    remainingCount: 3,
    canExpand: true,
  })
})

test('expanded status bar displays all tags while retaining the collapsed remainder count', () => {
  assert.deepEqual(getStatusbarTagDisplay(5, true), {
    visibleCount: 5,
    remainingCount: 3,
    canExpand: true,
  })
})

test('status bar tag display safely normalizes invalid counts', () => {
  assert.equal(getStatusbarTagDisplay(-4, false).visibleCount, 0)
  assert.equal(getStatusbarTagDisplay(Number.NaN, false).remainingCount, 0)
})
