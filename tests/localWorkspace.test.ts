import assert from 'node:assert/strict'
import test from 'node:test'
import { rewriteMediaPaths } from '../src/modules/knowledge/services/mediaPathMapping.ts'

test('maps cloud media paths to local attachment IDs', () => {
  const cloudUserId = 'cloud-user'
  const relativePath = 'document-id/embedded-media/image.webp'
  const attachmentId = 'local-attachment'
  const document = {
    type: 'doc',
    content: [{ type: 'embeddedImage', attrs: { path: cloudUserId + '/' + relativePath } }],
  }
  const mapped = rewriteMediaPaths(document, new Map([[relativePath, attachmentId]]), 'to-local', cloudUserId)
  assert.equal(mapped.content[0].attrs.path, 'local:' + attachmentId)
})

test('maps local attachment IDs back to ZIP paths', () => {
  const workspaceId = 'local-workspace'
  const attachmentId = 'local-attachment'
  const relativePath = 'document-id/embedded-media/image.webp'
  const document = {
    type: 'doc',
    content: [{ type: 'embeddedImage', attrs: { path: 'local:' + attachmentId } }],
  }
  const mapped = rewriteMediaPaths(
    document,
    new Map([[attachmentId, workspaceId + '/' + relativePath]]),
    'to-archive',
    workspaceId,
  )
  assert.equal(mapped.content[0].attrs.path, workspaceId + '/' + relativePath)
})

test('leaves unmapped local media references unchanged', () => {
  const document = {
    type: 'doc',
    content: [{ type: 'embeddedImage', attrs: { path: 'local:missing' } }],
  }
  const mapped = rewriteMediaPaths(document, new Map(), 'to-archive', 'workspace')
  assert.equal(mapped.content[0].attrs.path, 'local:missing')
})
