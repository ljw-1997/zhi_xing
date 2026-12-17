import type { SupabaseClient } from '@supabase/supabase-js'
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_SIZE_LABEL } from './attachmentLimits'

const BUCKET = 'knowledge-attachments'
const SIGNED_URL_SECONDS = 60 * 60
const PAGE_SIZE = 1000

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
  'application/pdf', 'text/plain', 'text/markdown', 'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
])

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  gif: 'image/gif', avif: 'image/avif', pdf: 'application/pdf', txt: 'text/plain',
  md: 'text/markdown', csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type KnowledgeAttachment = {
  path: string
  name: string
  size: number
  contentType: string
  createdAt: string | null
  previewUrl: string
  downloadUrl: string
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
  const supplied = file.type.toLowerCase()
  if (ALLOWED_MIME_TYPES.has(supplied)) return supplied
  const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
  const inferred = MIME_BY_EXTENSION[extension]
  if (inferred && ALLOWED_MIME_TYPES.has(inferred)) return inferred
  throw new Error('不支持此文件类型。可上传图片、PDF、TXT、Markdown、CSV、DOCX、XLSX 或 PPTX。')
}

function sanitizeFileName(value: string): string {
  const safe = value.replace(/[\\/]/g, '_').replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[<>:"|?*]/g, '_').trim().slice(-120)
  return safe || 'attachment'
}

async function listStoredFiles(client: SupabaseClient, userId: string, documentId: string): Promise<StoredFile[]> {
  const prefix = getDocumentPrefix(userId, documentId)
  const storage = client.storage.from(BUCKET)
  const files: StoredFile[] = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await storage.list(prefix, { limit: PAGE_SIZE, offset, sortBy: { column: 'created_at', order: 'desc' } })
    if (error) throw error
    const entries = (data ?? []) as StorageEntry[]
    for (const entry of entries) {
      if (!entry.id && !entry.metadata) continue
      files.push({
        path: prefix + '/' + entry.name,
        name: entry.name,
        createdAt: entry.created_at ?? null,
        metadata: (entry.metadata ?? {}) as Record<string, unknown>,
      })
    }
    if (entries.length < PAGE_SIZE) break
  }
  return files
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
): Promise<EmbeddedMediaUpload> {
  const prefix = getDocumentPrefix(userId, documentId)
  if (file.size <= 0) throw new Error('不能插入空文件。')
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error('单个图片或附件不能超过 ' + MAX_ATTACHMENT_SIZE_LABEL + '。')
  const contentType = resolveContentType(file)
  if (kind === 'image' && !contentType.startsWith('image/')) {
    throw new Error('请选择 JPG、PNG、WebP、GIF 或 AVIF 图片。')
  }
  const safeName = sanitizeFileName(file.name)
  const path = prefix + '/embedded-media/' + Date.now() + '-' + crypto.randomUUID() + '-' + safeName
  const { error } = await client.storage.from(BUCKET).upload(path, file, {
    cacheControl: '3600', contentType, upsert: false,
  })
  if (error) throw error
  return { path, name: safeName, size: file.size, contentType }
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

export async function listKnowledgeAttachments(client: SupabaseClient, userId: string, documentId: string): Promise<KnowledgeAttachment[]> {
  const files = await listStoredFiles(client, userId, documentId)
  if (files.length === 0) return []
  const storage = client.storage.from(BUCKET)
  const previewUrls: string[] = []
  const downloadUrls: string[] = []
  for (let offset = 0; offset < files.length; offset += 50) {
    const batch = files.slice(offset, offset + 50)
    const paths = batch.map((file) => file.path)
    const [{ data: previews, error: previewError }, { data: downloads, error: downloadError }] = await Promise.all([
      storage.createSignedUrls(paths, SIGNED_URL_SECONDS),
      storage.createSignedUrls(paths, SIGNED_URL_SECONDS, { download: true }),
    ])
    if (previewError) throw previewError
    if (downloadError) throw downloadError
    for (let index = 0; index < batch.length; index += 1) {
      const preview = previews?.[index]
      const download = downloads?.[index]
      if (!preview?.signedUrl || preview.error || !download?.signedUrl || download.error) throw new Error('部分附件无法生成访问链接，请刷新后重试。')
      previewUrls.push(preview.signedUrl)
      downloadUrls.push(download.signedUrl)
    }
  }
  return files.map((file, index) => {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? ''
    const contentType = String(file.metadata.mimetype ?? file.metadata.contentType ?? MIME_BY_EXTENSION[extension] ?? 'application/octet-stream')
    return {
      path: file.path,
      name: file.name.replace(/^\d+-[0-9a-f-]+-/i, ''),
      size: Math.max(0, Number(file.metadata.size ?? 0) || 0),
      contentType,
      createdAt: file.createdAt,
      previewUrl: previewUrls[index],
      downloadUrl: downloadUrls[index],
    }
  })
}

export async function uploadKnowledgeAttachment(client: SupabaseClient, userId: string, documentId: string, file: File): Promise<void> {
  const prefix = getDocumentPrefix(userId, documentId)
  if (file.size <= 0) throw new Error('不能上传空文件。')
  if (file.size > MAX_ATTACHMENT_BYTES) throw new Error('单个附件不能超过 ' + MAX_ATTACHMENT_SIZE_LABEL + '。')
  const contentType = resolveContentType(file)
  const safeName = sanitizeFileName(file.name)
  const storagePath = prefix + '/' + Date.now() + '-' + crypto.randomUUID() + '-' + safeName
  const { error } = await client.storage.from(BUCKET).upload(storagePath, file, {
    cacheControl: '3600', contentType, upsert: false,
  })
  if (error) throw error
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
