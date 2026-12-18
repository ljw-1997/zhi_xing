import assert from 'node:assert/strict'
import test from 'node:test'
import { BACKUP_ALLOWED_MIME_TYPES, MAX_BACKUP_MANIFEST_BYTES, isSafeRelativePath, isValidUncompressedSize } from '../src/modules/knowledge/services/backupValidation.ts'
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_SIZE_LABEL } from '../src/modules/knowledge/services/attachmentLimits.ts'
import { ALLOWED_ATTACHMENT_MIME_TYPES, encodeStorageFileName, getStoredAttachmentDisplayName, resolveAttachmentContentType } from '../src/modules/knowledge/services/attachmentValidation.ts'

test('relative paths reject traversal, absolute paths, separators and controls', () => {
  assert.equal(isSafeRelativePath('user/doc/file.png'), true)
  assert.equal(isSafeRelativePath('../secrets.txt'), false)
  assert.equal(isSafeRelativePath('user/../secrets.txt'), false)
  assert.equal(isSafeRelativePath('/absolute/path'), false)
  assert.equal(isSafeRelativePath('user\\file.txt'), false)
  assert.equal(isSafeRelativePath('user/\u0000file.txt'), false)
  assert.equal(isSafeRelativePath('a'.repeat(513)), false)
})

test('uncompressed size must be a safe integer within limit', () => {
  assert.equal(isValidUncompressedSize(0, MAX_BACKUP_MANIFEST_BYTES), true)
  assert.equal(isValidUncompressedSize(MAX_BACKUP_MANIFEST_BYTES, MAX_BACKUP_MANIFEST_BYTES), true)
  assert.equal(isValidUncompressedSize(MAX_BACKUP_MANIFEST_BYTES + 1, MAX_BACKUP_MANIFEST_BYTES), false)
  assert.equal(isValidUncompressedSize(-1, MAX_BACKUP_MANIFEST_BYTES), false)
  assert.equal(isValidUncompressedSize(1.5, MAX_BACKUP_MANIFEST_BYTES), false)
  assert.equal(isValidUncompressedSize(Infinity, MAX_BACKUP_MANIFEST_BYTES), false)
  assert.equal(isValidUncompressedSize('10', MAX_BACKUP_MANIFEST_BYTES), false)
})

test('attachment MIME allow-list accepts supported types and rejects active content', () => {
  assert.equal(BACKUP_ALLOWED_MIME_TYPES.has('image/png'), true)
  assert.equal(BACKUP_ALLOWED_MIME_TYPES.has('application/pdf'), true)
  assert.equal(BACKUP_ALLOWED_MIME_TYPES.has('application/zip'), true)
  assert.equal(ALLOWED_ATTACHMENT_MIME_TYPES.has('application/zip'), true)
  assert.equal(BACKUP_ALLOWED_MIME_TYPES.has('image/svg+xml'), false)
  assert.equal(BACKUP_ALLOWED_MIME_TYPES.has('text/html'), false)
  assert.equal(BACKUP_ALLOWED_MIME_TYPES.has('application/octet-stream'), false)
})

test('filename MIME resolution canonicalizes PDF, PNG and ZIP browser MIME variants', () => {
  assert.equal(resolveAttachmentContentType('证明.PNG', 'application/octet-stream'), 'image/png')
  assert.equal(resolveAttachmentContentType('report.PDF', 'application/x-pdf'), 'application/pdf')
  assert.equal(resolveAttachmentContentType('archive.zip', 'application/x-zip-compressed'), 'application/zip')
  assert.throws(() => resolveAttachmentContentType('image.png', 'application/pdf'), /不一致/)
})

test('Storage object names are ASCII-safe and preserve Unicode display names', () => {
  const original = '证书 #1 [最终版].png'
  const keySuffix = encodeStorageFileName(original)
  assert.match(keySuffix, /^[A-Za-z0-9_-]+$/)
  assert.equal(getStoredAttachmentDisplayName('1797478974318-123e4567-e89b-42d3-a456-426614174000-' + keySuffix), original)
  assert.equal(getStoredAttachmentDisplayName('1797478974318-123e4567-e89b-42d3-a456-426614174000-old-file.pdf'), 'old-file.pdf')
})

test('legacy Storage MIME metadata falls back to the encoded original filename', () => {
  const encodedPdf = '1797478974318-123e4567-e89b-42d3-a456-426614174000-' + encodeStorageFileName('旧扫描件.pdf')
  const encodedSheet = '1797478974318-123e4567-e89b-42d3-a456-426614174000-' + encodeStorageFileName('年度计划.xlsx')
  const legacyPdf = getStoredAttachmentDisplayName(encodedPdf)
  const legacySheet = getStoredAttachmentDisplayName(encodedSheet)
  assert.equal(resolveAttachmentContentType(legacyPdf, 'application/octet-stream'), 'application/pdf')
  assert.equal(resolveAttachmentContentType(legacySheet, 'application/octet-stream'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  assert.throws(() => resolveAttachmentContentType('未知格式.bin', 'application/octet-stream'), /不支持/)
})

test('attachment upload and restore limit matches Supabase Free maximum (50 MiB)', () => {
  assert.equal(MAX_ATTACHMENT_BYTES, 50 * 1024 * 1024)
  assert.equal(MAX_ATTACHMENT_SIZE_LABEL, '50 MB')
})
