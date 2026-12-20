import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isDailyRecordEditorSnapshotCurrent,
  isDailyRecordSelectedDate,
  persistDailyDraftBeforeAwaitingSave,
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

test('persists the latest daily snapshot locally before waiting for an in-flight cloud save', async () => {
  const events: string[] = []
  let finishCloudSave!: () => void
  const cloudSave = new Promise<void>((resolve) => {
    finishCloudSave = resolve
  }).then(() => {
    events.push('cloud-save-finished')
  })

  const operation = persistDailyDraftBeforeAwaitingSave(async () => {
    events.push('local-draft-started')
    await Promise.resolve()
    events.push('local-draft-persisted')
  }, cloudSave)

  await Promise.resolve()
  assert.deepEqual(events, ['local-draft-started', 'local-draft-persisted'])

  finishCloudSave()
  await operation
  assert.deepEqual(events, [
    'local-draft-started',
    'local-draft-persisted',
    'cloud-save-finished',
  ])
})

test('does not silently continue when persisting the latest snapshot fails', async () => {
  let cloudSaveFinished = false
  const cloudSave = Promise.resolve().then(() => {
    cloudSaveFinished = true
  })

  await assert.rejects(
    persistDailyDraftBeforeAwaitingSave(
      async () => { throw new Error('local draft write failed') },
      cloudSave,
    ),
    /local draft write failed/,
  )
  assert.equal(cloudSaveFinished, false)
})
