import type { SupabaseClient } from '@supabase/supabase-js'
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_SIZE_LABEL } from './attachmentLimits.ts'
import { encodeStorageFileName, getAttachmentMimeTypeByName, getStoredAttachmentDisplayName, normalizeAttachmentFileName, resolveAttachmentContentType } from './attachmentValidation.ts'
import { uploadStorageObject, type StorageUploadProgress } from './storageUpload.ts'

const BUCKET = 'knowledge-attachments'
const SIGNED_URL_SECONDS = 60 * 60
const PAGE_SIZE = 1000

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type KnowledgeAttachment = {
  path: string
  name: string
  size: number
  contentType: string
  createdAt: string | null
  previewUrl: string
  downloadUrl: string
  isEmbeddedMedia: boolean
  canDelete: boolean
}

export type EmbeddedMediaUpload = {
  path: string
  name: string
  size: number
  contentType: string
}

type StorageEntry = { name: string; id: string | null; created_at?: string | null; metadata?: unknown }
type StoredFile = { path: string; name: string; createdAt: string | null; metadata: Record<string, unknown> }

function getDocumentPrefix(userId: string, documentId: string): string {
  if (!UUID_PATTERN.test(userId) || !UUID_PATTERN.test(documentId)) throw new Error('用户或笔记标识无效，无法访问附件目录。')
  return userId + '/' + documentId
}

function resolveContentType(file: File): string {
  return resolveAttachmentContentType(file.name, file.type)
}

function sanitizeFileName(value: string): string {
  const safe = value.replace(/[\\/]/g, '_').replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"|?*]/g, '_').trim().slice(-120)
  return safe || 'attachment'
}

async function listAllStoredFiles(client: SupabaseClient, userId: string, documentId: string): Promise<StoredFile[]> {
  const prefix = getDocumentPrefix(userId, documentId)
  const storage = client.storage.from(BUCKET)
  const files: StoredFile[] = []
  const visited = new Set<string>()

  async function walk(directory: string): Promise<void> {
    if (visited.has(directory)) return
    visited.add(directory)
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await storage.list(directory, { limit: PAGE_SIZE, offset, sortBy: { column: 'name', order: 'asc' } })
      if (error) throw error
      const entries = (data ?? []) as StorageEntry[]
      for (const entry of entries) {
        const path = directory + '/' + entry.name
        if (entry.id == null && entry.metadata == null) {
          await walk(path)
        } else {
          files.push({
            path,
            name: entry.name,
            createdAt: entry.created_at ?? null,
            metadata: (entry.metadata ?? {}) as Record<string, unknown>,
          })
        }
      }
      if (entries.length < PAGE_SIZE) break
    }
  }

  await walk(prefix)
  return files
}

function validateEmbeddedMediaPath(userId: string, documentId: string, path: string): void {
  const prefix = getDocumentPrefix(userId, documentId) + '/embedded-media/'
  const filename = path.startsWith(prefix) ? path.slice(prefix.length) : ''
  if (!filename || filename.includes('/') || filename === '.' || filename === '..' || /[\\\\\u0000-\u001f\u007f]/.test(filename)) {
    throw new Error('媒体路径与当前笔记不匹配，已拒绝访问。')
  }
}

export async function uploadEmbeddedMedia(
  client: SupabaseClient,
  userId: string,
  documentId: string,
  file: File,
  kind: 'image' | 'attachment',
  onProgress?: (progress: StorageUploadProgress) => void,
): Promise<EmbeddedMediaUpload> {
  const prefix = getDocumentPrefix(userId, documentId)
  if (file.size <= 0) throw new Error('不能插入空文件。')
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error('单个图片或附件不能超过 ' + MAX_ATTACHMENT_SIZE_LABEL + '。')
  const contentType = resolveContentType(file)
  if (kind === 'image' && !contentType.startsWith('image/')) {
    throw new Error('请选择 JPG、PNG、WebP、GIF 或 AVIF 图片。')
  }
  const safeName = normalizeAttachmentFileName(file.name)
  const path = prefix + '/embedded-media/' + Date.now() + '-' + crypto.randomUUID() + '-' + encodeStorageFileName(safeName)
  const storedPath = await uploadStorageObject(client, BUCKET, path, file, {
    cacheControl: '3600',
    contentType,
    scopePrefix: prefix + '/embedded-media',
    fileName: safeName,
    cleanupOnFailure: true,
    onProgress,
  })
  return { path: storedPath, name: safeName, size: file.size, contentType }
}

export async function createEmbeddedMediaSignedUrl(
  client: SupabaseClient,
  userId: string,
  documentId: string,
  path: string,
  downloadName?: string,
): Promise<string> {
  validateEmbeddedMediaPath(userId, documentId, path)
  const options = downloadName ? { download: sanitizeFileName(downloadName) } : undefined
  const { data, error } = await client.storage.from(BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS, options)
  if (error) throw error
  if (!data?.signedUrl) throw new Error('无法生成媒体访问链接。')
  return data.signedUrl
}

export async function removeEmbeddedMediaObjects(
  client: SupabaseClient,
  userId: string,
  documentId: string,
  paths: string[],
): Promise<void> {
  const uniquePaths = [...new Set(paths)]
  for (const path of uniquePaths) validateEmbeddedMediaPath(userId, documentId, path)
  const storage = client.storage.from(BUCKET)
  for (let offset = 0; offset < uniquePaths.length; offset += 100) {
    const { error } = await storage.remove(uniquePaths.slice(offset, offset + 100))
    if (error) throw error
  }
}

type EmbeddedMediaMetadata = {
  name?: string
  size?: number
  contentType?: string
}

function collectEmbeddedMediaMetadata(value: unknown, result = new Map<string, EmbeddedMediaMetadata>()): Map<string, EmbeddedMediaMetadata> {
  if (Array.isArray(value)) {
    for (const child of value) collectEmbeddedMediaMetadata(child, result)
    return result
  }
  if (!value || typeof value !== 'object') return result

  const record = value as Record<string, unknown>
  if (record.type === 'embeddedImage' || record.type === 'embeddedAttachment') {
    const attrs = record.attrs
    if (attrs && typeof attrs === 'object') {
      const media = attrs as Record<string, unknown>
      if (typeof media.path === 'string' && media.path) {
        result.set(media.path, {
          name: typeof media.name === 'string' ? media.name : undefined,
          size: typeof media.size === 'number' && Number.isFinite(media.size) && media.size > 0
            ? media.size
            : undefined,
          contentType: typeof media.mimeType === 'string' ? media.mimeType : undefined,
        })
      }
    }
  }
  for (const child of Object.values(record)) collectEmbeddedMediaMetadata(child, result)
  return result
}

export async function listKnowledgeAttachments(
  client: SupabaseClient,
  userId: string,
  documentId: string,
  documentContent?: unknown,
): Promise<KnowledgeAttachment[]> {
  // Include media inserted from the editor's toolbar, stored in the nested
  // embedded-media directory, as well as legacy root-level attachments.
  const files = await listAllStoredFiles(client, userId, documentId)
  if (files.length === 0) return []
  const embeddedMetadata = collectEmbeddedMediaMetadata(documentContent)
  const storage = client.storage.from(BUCKET)
  const previewUrls: string[] = []
  const downloadUrls: string[] = []
  for (let offset = 0; offset < files.length; offset += 50) {
    const batch = files.slice(offset, offset + 50)
    const paths = batch.map((file) => file.path)
    const [{ data: previews, error: previewError }, downloadResults] = await Promise.all([
      storage.createSignedUrls(paths, SIGNED_URL_SECONDS),
      Promise.all(batch.map((file) => storage.createSignedUrl(
        file.path, SIGNED_URL_SECONDS, { download: getStoredAttachmentDisplayName(file.name) },
      ))),
    ])
    if (previewError) throw previewError
    for (const result of downloadResults) {
      if (result.error || !result.data?.signedUrl) throw result.error ?? new Error('部分附件无法生成下载链接，请刷新后重试。')
    }
    for (let index = 0; index < batch.length; index += 1) {
      const preview = previews?.[index]
      const download = downloadResults[index]?.data
      if (!preview?.signedUrl || preview.error || !download?.signedUrl) throw new Error('部分附件无法生成访问链接，请刷新后重试。')
      previewUrls.push(preview.signedUrl)
      downloadUrls.push(download.signedUrl)
    }
  }
  return files.map((file, index) => {
    const storedDisplayName = getStoredAttachmentDisplayName(file.name)
    const embedded = embeddedMetadata.get(file.path)
    const displayFileName = embedded?.name || storedDisplayName
    const storedSize = Math.max(0, Number(file.metadata.size ?? 0) || 0)
    const size = storedSize > 0 ? storedSize : embedded?.size ?? 0
    const storedContentType = String(file.metadata.mimetype ?? file.metadata.contentType ?? '')
    const contentType = storedContentType && storedContentType !== 'application/octet-stream'
      ? storedContentType
      : embedded?.contentType ?? getAttachmentMimeTypeByName(displayFileName) ?? 'application/octet-stream'
    return {
      path: file.path,
      name: displayFileName,
      size,
      contentType,
      createdAt: file.createdAt,
      previewUrl: previewUrls[index],
      downloadUrl: downloadUrls[index],
      isEmbeddedMedia: file.path.startsWith(getDocumentPrefix(userId, documentId) + '/embedded-media/'),
      canDelete: !file.path.slice(getDocumentPrefix(userId, documentId).length + 1).includes('/'),
    }
  })
}

export async function removeKnowledgeAttachment(client: SupabaseClient, userId: string, documentId: string, path: string): Promise<void> {
  const prefix = getDocumentPrefix(userId, documentId)
  const relativePath = path.startsWith(prefix + '/') ? path.slice(prefix.length + 1) : ''
  if (!relativePath || relativePath.includes('/') || relativePath === '.' || relativePath === '..') {
    throw new Error('附件路径与当前笔记不匹配，已拒绝删除。')
  }
  const { error } = await client.storage.from(BUCKET).remove([path])
  if (error) throw error
}

export async function removeKnowledgeAttachments(client: SupabaseClient, userId: string, documentId: string): Promise<void> {
  const files = await listAllStoredFiles(client, userId, documentId)
  const storage = client.storage.from(BUCKET)
  for (let offset = 0; offset < files.length; offset += 100) {
    const { error } = await storage.remove(files.slice(offset, offset + 100).map((file) => file.path))
    if (error) throw error
  }
}
