import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isDailyRecordEditorSnapshotCurrent,
  isDailyRecordSelectedDate,
} from '../src/modules/knowledge/services/dailyRecordSaveState.ts'

test('a save completion for a previously selected date cannot update the active editor', () => {
  assert.equal(isDailyRecordSelectedDate('2026-12-20', '2026-12-19'), false)
  assert.equal(
    isDailyRecordEditorSnapshotCurrent('2026-12-20', 'today content', '2026-12-19', 'yesterday content'),
    false,
  )
})

test('a save completion cannot clear edits typed after that save started', () => {
  assert.equal(
    isDailyRecordEditorSnapshotCurrent('2026-12-20', 'newer content', '2026-12-20', 'older content'),
    false,
  )
})

test('only the unchanged selected-date snapshot may clear the editor dirty state', () => {
  assert.equal(
    isDailyRecordEditorSnapshotCurrent('2026-12-20', 'saved content', '2026-12-20', 'saved content'),
    true,
  )
})
