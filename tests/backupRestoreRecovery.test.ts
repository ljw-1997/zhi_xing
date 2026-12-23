import assert from 'node:assert/strict'
import test from 'node:test'
import {
  isBackupStorageRecovery,
  parseBackupStorageRecovery,
} from '../src/modules/knowledge/services/backupRestoreRecovery.ts'

const userId = '123e4567-e89b-42d3-a456-426614174000'
const stagePrefix = userId + '/.zhi-xing-stage-123e4567-e89b-42d3-a456-426614174001'

function validRecovery() {
  return {
    version: 1 as const,
    userId,
    stagePrefix,
    files: [{ relativePath: 'document/embedded-media/photo.png', sizeBytes: 1024 }],
    originalPaths: [userId + '/document/embedded-media/old-photo.png'],
    status: 'committed' as const,
    createdAt: 1797760000000,
  }
}

test('accepts a user-scoped recovery journal with safe attachment paths', () => {
  assert.equal(isBackupStorageRecovery(validRecovery(), userId), true)
  assert.equal(parseBackupStorageRecovery(JSON.stringify(validRecovery()), userId)?.status, 'committed')
})

test('rejects recovery journals from another user or with path traversal', () => {
  const wrongUser = validRecovery()
  wrongUser.userId = '223e4567-e89b-42d3-a456-426614174000'
  assert.equal(isBackupStorageRecovery(wrongUser, userId), false)

  const traversal = validRecovery()
  traversal.files[0].relativePath = '../private.txt'
  assert.equal(isBackupStorageRecovery(traversal, userId), false)
})

test('rejects duplicate paths, unsafe prior paths and unknown states', () => {
  const duplicate = validRecovery()
  duplicate.files.push({ ...duplicate.files[0] })
  assert.equal(isBackupStorageRecovery(duplicate, userId), false)

  const unsafeOriginal = validRecovery()
  unsafeOriginal.originalPaths = [userId + '/.zhi-xing-stage-old/file.png']
  assert.equal(isBackupStorageRecovery(unsafeOriginal, userId), false)

  const unknownState = validRecovery()
  unknownState.status = 'unknown' as never
  assert.equal(isBackupStorageRecovery(unknownState, userId), false)
})

test('refuses malformed persisted recovery data rather than discarding it', () => {
  assert.throws(() => parseBackupStorageRecovery('{broken', userId), /记录已损坏/)
  assert.throws(() => parseBackupStorageRecovery(JSON.stringify({ ...validRecovery(), userId: 'wrong' }), userId), /记录无效/)
  assert.equal(parseBackupStorageRecovery(null, userId), null)
})


test('accepts interrupted upload recovery and validates optional SHA-256 descriptors', () => {
  const base = validRecovery()
  const uploading = {
    ...base,
    status: 'uploading' as const,
    files: [{ ...base.files[0], sha256: 'a'.repeat(64) }],
  }
  assert.equal(isBackupStorageRecovery(uploading, userId), true)
  assert.equal(parseBackupStorageRecovery(JSON.stringify(uploading), userId)?.status, 'uploading')

  const invalidHash = {
    ...uploading,
    files: [{ ...uploading.files[0], sha256: 'not-a-hash' }],
  }
  assert.equal(isBackupStorageRecovery(invalidHash, userId), false)
})
