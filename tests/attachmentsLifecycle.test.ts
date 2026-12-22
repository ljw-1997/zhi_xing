import assert from 'node:assert/strict'
import test from 'node:test'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  MAX_ATTACHMENT_BYTES,
} from '../src/modules/knowledge/services/attachmentLimits.ts'
import {
  encodeStorageFileName,
} from '../src/modules/knowledge/services/attachmentValidation.ts'
import {
  createEmbeddedMediaSignedUrl,
  listKnowledgeAttachments,
  removeEmbeddedMediaObjects,
  removeKnowledgeAttachment,
  uploadEmbeddedMedia,
  uploadKnowledgeAttachment,
} from '../src/modules/knowledge/services/attachments.ts'
import { uploadStorageObject } from '../src/modules/knowledge/services/storageUpload.ts'

const userId = '00000000-0000-4000-8000-000000000001'
const documentId = '00000000-0000-4000-8000-000000000002'
const otherDocumentId = '00000000-0000-4000-8000-000000000003'
const documentPrefix = userId + '/' + documentId

type ListEntry = {
  name: string
  id: string | null
  created_at?: string | null
  metadata?: unknown
}

function namedBlob(name: string, type: string, contents = 'fixture'): File {
  return Object.assign(new Blob([contents], { type }), {
    name,
    lastModified: 1_700_000_000_000,
  }) as File
}

function createStorageClient(
  listEntries: ListEntry[] = [],
  embeddedMediaEntries: ListEntry[] = [],
  uploadError: { message: string } | null = null,
) {
  const calls = {
    buckets: [] as string[],
    uploads: [] as Array<{ path: string; options: Record<string, unknown> }>,
    signed: [] as Array<{ path: string; expiresIn: number; options?: Record<string, unknown> }>,
    signedBatches: [] as Array<{ paths: string[]; expiresIn: number }>,
    lists: [] as Array<{ prefix: string; options: Record<string, unknown> }>,
    removals: [] as string[][],
  }

  const client = {
    storage: {
      from(bucket: string) {
        calls.buckets.push(bucket)
        return {
          async upload(path: string, _file: Blob, options: Record<string, unknown>) {
            calls.uploads.push({ path, options })
            return uploadError
              ? { data: null, error: uploadError }
              : { data: { path }, error: null }
          },
          async createSignedUrl(path: string, expiresIn: number, options?: Record<string, unknown>) {
            calls.signed.push({ path, expiresIn, options })
            return { data: { signedUrl: 'https://signed.test/download/' + calls.signed.length }, error: null }
          },
          async createSignedUrls(paths: string[], expiresIn: number) {
            calls.signedBatches.push({ paths, expiresIn })
            return {
              data: paths.map((path, index) => ({
                path,
                signedUrl: 'https://signed.test/preview/' + index,
                error: null,
              })),
              error: null,
            }
          },
          async list(prefix: string, options: Record<string, unknown>) {
            calls.lists.push({ prefix, options })
            return {
              data: prefix === documentPrefix + '/embedded-media' ? embeddedMediaEntries : listEntries,
              error: null,
            }
          },
          async remove(paths: string[]) {
            calls.removals.push(paths)
            return { data: paths.map((name) => ({ name })), error: null }
          },
        }
      },
    },
  }

  return { client: client as unknown as SupabaseClient, calls }
}

test('embedded image upload uses the user and note scoped path and reports completion', async () => {
  const { client, calls } = createStorageClient()
  const progress: number[] = []
  const uploaded = await uploadEmbeddedMedia(
    client,
    userId,
    documentId,
    namedBlob('猫咪.png', 'image/png'),
    'image',
    (state) => progress.push(state.percent),
  )

  assert.equal(calls.uploads.length, 1)
  assert.equal(calls.buckets[0], 'knowledge-attachments')
  assert.ok(calls.uploads[0].path.startsWith(documentPrefix + '/embedded-media/'))
  assert.equal(calls.uploads[0].options.contentType, 'image/png')
  assert.equal(uploaded.path, calls.uploads[0].path)
  assert.equal(uploaded.name, '猫咪.png')
  assert.deepEqual(progress, [0, 100])
})

test('toolbar attachment upload stores the file directly in the note attachment folder', async () => {
  const { client, calls } = createStorageClient()
  const progress: number[] = []
  const uploaded = await uploadKnowledgeAttachment(
    client,
    userId,
    documentId,
    namedBlob('项目资料.pdf', 'application/pdf'),
    (state) => progress.push(state.percent),
  )

  assert.equal(calls.uploads.length, 1)
  assert.equal(calls.buckets[0], 'knowledge-attachments')
  assert.ok(uploaded.path.startsWith(documentPrefix + '/'))
  assert.equal(uploaded.path.slice(documentPrefix.length + 1).includes('/'), false)
  assert.equal(uploaded.path.includes('/embedded-media/'), false)
  assert.equal(calls.uploads[0].path, uploaded.path)
  assert.equal(calls.uploads[0].options.contentType, 'application/pdf')
  assert.equal(uploaded.name, '项目资料.pdf')
  assert.deepEqual(progress, [0, 100])
})

test('toolbar attachment upload rejects empty and oversized files before Storage writes', async () => {
  const { client, calls } = createStorageClient()
  const empty = { name: 'empty.pdf', type: 'application/pdf', size: 0 } as unknown as File
  const oversized = {
    name: 'large.pdf',
    type: 'application/pdf',
    size: MAX_ATTACHMENT_BYTES + 1,
  } as unknown as File

  await assert.rejects(
    () => uploadKnowledgeAttachment(client, userId, documentId, empty),
    /不能上传空文件/,
  )
  await assert.rejects(
    () => uploadKnowledgeAttachment(client, userId, documentId, oversized),
    /50 MB/,
  )
  assert.equal(calls.uploads.length, 0)
})

test('editor attachment upload validation rejects empty, oversized and invalid image content before Storage writes', async () => {
  const { client, calls } = createStorageClient()
  const empty = { name: 'empty.pdf', type: 'application/pdf', size: 0 } as unknown as File
  const oversized = {
    name: 'large.pdf',
    type: 'application/pdf',
    size: MAX_ATTACHMENT_BYTES + 1,
  } as unknown as File

  await assert.rejects(
    () => uploadEmbeddedMedia(client, userId, documentId, empty, 'attachment'),
    /不能插入空文件/,
  )
  await assert.rejects(
    () => uploadEmbeddedMedia(client, userId, documentId, oversized, 'attachment'),
    /50 MB/,
  )
  await assert.rejects(
    () => uploadEmbeddedMedia(client, userId, documentId, namedBlob('readme.txt', 'text/plain'), 'image'),
    /请选择 JPG、PNG、WebP、GIF 或 AVIF 图片/,
  )

  assert.equal(calls.uploads.length, 0)
})

test('failed editor attachment upload rolls back its newly-created Storage object', async () => {
  const { client, calls } = createStorageClient([], [], { message: 'simulated final upload failure' })

  await assert.rejects(
    () => uploadEmbeddedMedia(
      client,
      userId,
      documentId,
      namedBlob('report.pdf', 'application/pdf'),
      'attachment',
    ),
    /simulated final upload failure/,
  )

  assert.equal(calls.uploads.length, 1)
  assert.equal(calls.removals.length, 1)
  assert.equal(calls.removals[0].length, 1)
  assert.ok(calls.removals[0][0].startsWith(documentPrefix + '/embedded-media/'))
})

test('generic Storage uploads do not delete reusable paths unless rollback is explicitly enabled', async () => {
  const { client, calls } = createStorageClient([], [], { message: 'simulated upload conflict' })
  const path = documentPrefix + '/backup-staging/archive.zip'

  await assert.rejects(
    () => uploadStorageObject(client, 'knowledge-attachments', path, new Blob(['zip']), {
      contentType: 'application/zip',
      scopePrefix: documentPrefix + '/backup-staging',
      fileName: 'archive.zip',
    }),
    /simulated upload conflict/,
  )

  assert.equal(calls.removals.length, 0)
})

test('editor attachment upload rejects extension and browser MIME disagreement before Storage writes', async () => {
  const { client, calls } = createStorageClient()
  await assert.rejects(
    () => uploadEmbeddedMedia(client, userId, documentId, namedBlob('report.pdf', 'image/png'), 'attachment'),
    /文件扩展名与浏览器识别的文件类型不一致/,
  )
  assert.equal(calls.uploads.length, 0)
})

test('attachment list includes editor attachments but excludes images embedded in the note body', async () => {
  const attachmentName = '1700000000000-' + documentId + '-' + encodeStorageFileName('项目资料.pdf')
  const imageName = '1700000000001-' + documentId + '-' + encodeStorageFileName('演示图片.png')
  const { client, calls } = createStorageClient(
    [{ name: 'embedded-media', id: null, metadata: null }],
    [
      {
        name: attachmentName,
        id: 'embedded-attachment-object',
        created_at: '2026-12-20T10:00:00.000Z',
        metadata: { size: '0', mimetype: 'application/octet-stream' },
      },
      {
        name: imageName,
        id: 'embedded-image-object',
        created_at: '2026-12-20T10:00:00.000Z',
        metadata: { size: '0', mimetype: 'application/octet-stream' },
      },
    ],
  )
  const attachmentPath = documentPrefix + '/embedded-media/' + attachmentName
  const imagePath = documentPrefix + '/embedded-media/' + imageName
  const documentContent = {
    type: 'doc',
    content: [
      {
        type: 'embeddedAttachment',
        attrs: { path: attachmentPath, name: '项目资料.pdf', size: 2048, mimeType: 'application/pdf' },
      },
      {
        type: 'embeddedImage',
        attrs: { path: imagePath, name: '演示图片.png', size: 20 * 1024 * 1024, mimeType: 'image/png' },
      },
    ],
  }

  const attachments = await listKnowledgeAttachments(client, userId, documentId, documentContent)

  assert.equal(attachments.length, 1)
  assert.equal(attachments[0].name, '项目资料.pdf')
  assert.equal(attachments[0].size, 2048)
  assert.equal(attachments[0].contentType, 'application/pdf')
  assert.equal(attachments[0].isEmbeddedMedia, true)
  assert.equal(attachments[0].canDelete, false)
  assert.ok(attachments.every((item) => item.path !== imagePath), 'embedded images belong only to the editor body')
  assert.ok(calls.lists.some((entry) => entry.prefix === documentPrefix + '/embedded-media'))
})

test('embedded media signed URLs reject paths owned by another note before Storage access', async () => {
  const { client, calls } = createStorageClient()
  await assert.rejects(
    () => createEmbeddedMediaSignedUrl(
      client,
      userId,
      documentId,
      userId + '/' + otherDocumentId + '/embedded-media/image.png',
    ),
    /媒体路径与当前笔记不匹配/,
  )
  assert.equal(calls.signed.length, 0)

  const signedUrl = await createEmbeddedMediaSignedUrl(
    client,
    userId,
    documentId,
    documentPrefix + '/embedded-media/photo.png',
    'invoice:2026.pdf',
  )
  assert.equal(signedUrl, 'https://signed.test/download/1')
  assert.equal(calls.signed[0].options?.download, 'invoice_2026.pdf')
})

test('embedded media cleanup deduplicates paths and removes objects in bounded batches', async () => {
  const { client, calls } = createStorageClient()
  const paths = Array.from({ length: 205 }, (_, index) =>
    documentPrefix + '/embedded-media/file-' + String(index).padStart(3, '0'),
  )
  paths.push(paths[0], paths[1])

  await removeEmbeddedMediaObjects(client, userId, documentId, paths)

  assert.deepEqual(calls.removals.map((batch) => batch.length), [100, 100, 5])
  assert.equal(new Set(calls.removals.flat()).size, 205)
  assert.ok(calls.removals.flat().every((path) => path.startsWith(documentPrefix + '/embedded-media/')))
})

test('embedded media cleanup validates every path before making any Storage request', async () => {
  const { client, calls } = createStorageClient()
  await assert.rejects(
    () => removeEmbeddedMediaObjects(client, userId, documentId, [
      documentPrefix + '/embedded-media/safe.png',
      userId + '/' + otherDocumentId + '/embedded-media/foreign.png',
    ]),
    /媒体路径与当前笔记不匹配/,
  )
  assert.equal(calls.removals.length, 0)
})

test('single attachment deletion rejects nested or foreign paths before Storage access', async () => {
  const { client, calls } = createStorageClient()
  await assert.rejects(
    () => removeKnowledgeAttachment(client, userId, documentId, documentPrefix + '/nested/file.pdf'),
    /附件路径与当前笔记不匹配/,
  )
  await assert.rejects(
    () => removeKnowledgeAttachment(client, userId, documentId, userId + '/' + otherDocumentId + '/file.pdf'),
    /附件路径与当前笔记不匹配/,
  )
  assert.equal(calls.removals.length, 0)
})

test('attachment listing maps metadata and creates paired preview and download links', async () => {
  const storedName = '1700000000000-' + documentId + '-' + encodeStorageFileName('项目资料.pdf')
  const { client, calls } = createStorageClient([{
    name: storedName,
    id: 'storage-object-id',
    created_at: '2026-12-20T10:00:00.000Z',
    metadata: { size: '42', mimetype: 'application/pdf' },
  }])

  const attachments = await listKnowledgeAttachments(client, userId, documentId)

  assert.equal(attachments.length, 1)
  assert.equal(attachments[0].name, '项目资料.pdf')
  assert.equal(attachments[0].size, 42)
  assert.equal(attachments[0].contentType, 'application/pdf')
  assert.equal(attachments[0].createdAt, '2026-12-20T10:00:00.000Z')
  assert.equal(attachments[0].previewUrl, 'https://signed.test/preview/0')
  assert.equal(attachments[0].downloadUrl, 'https://signed.test/download/1')
  assert.equal(calls.lists[0].prefix, documentPrefix)
  assert.equal(calls.signedBatches.length, 1)
  assert.equal(calls.signed[0].options?.download, '项目资料.pdf')
})
