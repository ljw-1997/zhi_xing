import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getTusUploadEndpoint, isRetryableTusStatus, shouldUseTusUpload,
  STANDARD_UPLOAD_MAX_BYTES, TUS_CHUNK_SIZE_BYTES, TUS_RETRY_DELAYS_MS,
} from '../src/modules/knowledge/services/storageUploadPolicy.ts'

test('files above 6 MiB use TUS while files at or below the threshold use standard upload', () => {
  assert.equal(shouldUseTusUpload(STANDARD_UPLOAD_MAX_BYTES - 1), false)
  assert.equal(shouldUseTusUpload(STANDARD_UPLOAD_MAX_BYTES), false)
  assert.equal(shouldUseTusUpload(STANDARD_UPLOAD_MAX_BYTES + 1), true)
  assert.equal(TUS_CHUNK_SIZE_BYTES, 6 * 1024 * 1024)
})

test('TUS endpoint uses the direct Supabase Storage hostname for hosted projects', () => {
  assert.equal(
    getTusUploadEndpoint('https://nmaljzkxfaqnmwkdhscg.supabase.co'),
    'https://nmaljzkxfaqnmwkdhscg.storage.supabase.co/storage/v1/upload/resumable',
  )
  assert.equal(
    getTusUploadEndpoint('http://localhost:54321'),
    'http://localhost:54321/storage/v1/upload/resumable',
  )
  assert.equal(
    getTusUploadEndpoint('https://storage.example.com'),
    'https://storage.example.com/storage/v1/upload/resumable',
  )
})

test('TUS retries transient network and server responses but not permanent client errors', () => {
  for (const status of [undefined, 0, 408, 409, 423, 429, 500, 502, 503]) {
    assert.equal(isRetryableTusStatus(status), true, 'status ' + status)
  }
  for (const status of [400, 401, 403, 404, 410, 413, 415]) {
    assert.equal(isRetryableTusStatus(status), false, 'status ' + status)
  }
  assert.deepEqual(TUS_RETRY_DELAYS_MS, [0, 3000, 5000, 10000, 20000])
})
