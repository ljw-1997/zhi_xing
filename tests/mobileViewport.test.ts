import assert from 'node:assert/strict'
import test from 'node:test'
import { getMobileKeyboardInset, MOBILE_KEYBOARD_INSET_THRESHOLD_PX } from '../src/modules/knowledge/services/mobileViewport.ts'

test('keyboard inset is zero when the visual viewport matches the layout viewport', () => {
  assert.equal(getMobileKeyboardInset(844, 844), 0)
})

test('keyboard inset returns the obscured height when the soft keyboard opens', () => {
  assert.equal(getMobileKeyboardInset(844, 544), 300)
  assert.equal(getMobileKeyboardInset(844, 544.4), 300)
})

test('small browser chrome changes below the threshold are ignored', () => {
  assert.equal(MOBILE_KEYBOARD_INSET_THRESHOLD_PX, 120)
  assert.equal(getMobileKeyboardInset(844, 725), 0)
  assert.equal(getMobileKeyboardInset(844, 723), 121)
})

test('visual viewport offset is subtracted from the obscured height', () => {
  assert.equal(getMobileKeyboardInset(844, 500, 44), 300)
})

test('negative viewport differences are clamped to zero', () => {
  assert.equal(getMobileKeyboardInset(700, 760), 0)
})

test('non-finite viewport measurements are rejected safely', () => {
  assert.equal(getMobileKeyboardInset(Number.NaN, 500), 0)
  assert.equal(getMobileKeyboardInset(844, Number.POSITIVE_INFINITY), 0)
  assert.equal(getMobileKeyboardInset(844, 500, Number.NaN), 0)
})
