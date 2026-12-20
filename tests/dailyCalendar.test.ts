import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildCalendarDays,
  formatMonthTitle,
  getDateKey,
  getMonthKey,
  isValidDateKey,
  parseDateKey,
  shiftMonthDate,
} from '../src/modules/knowledge/services/dailyCalendar.ts'

test('date keys use local calendar fields and reject invalid dates', () => {
  assert.equal(getDateKey(new Date(2026, 11, 20)), '2026-12-20')
  assert.equal(isValidDateKey('2024-02-29'), true)
  assert.equal(isValidDateKey('2025-02-29'), false)
  assert.equal(isValidDateKey('2026-13-01'), false)
  assert.equal(parseDateKey('2026-12-20')?.getDate(), 20)
  assert.equal(parseDateKey('2026-12-20T00:00:00Z'), null)
})

test('month key and calendar grid cover six full Sunday-first weeks', () => {
  const month = new Date(2024, 1, 1)
  const days = buildCalendarDays(month)
  assert.equal(getMonthKey(month), '2024-02')
  assert.equal(days.length, 42)
  assert.equal(days[0].date, '2024-01-28')
  assert.equal(days[0].isCurrentMonth, false)
  assert.equal(days[4].date, '2024-02-01')
  assert.equal(days[4].isCurrentMonth, true)
  assert.equal(days[32].date, '2024-02-29')
  assert.equal(days[32].isCurrentMonth, true)
  assert.equal(days[41].date, '2024-03-09')
})

test('changing month keeps the day when possible and clamps month ends', () => {
  const januaryEnd = new Date(2024, 0, 31)
  const february = shiftMonthDate(januaryEnd, 1)
  assert.equal(getDateKey(february), '2024-02-29')
  assert.equal(getDateKey(shiftMonthDate(february, -1)), '2024-01-29')
  assert.equal(formatMonthTitle(new Date(2026, 11, 1)), '2026年12月')
})
