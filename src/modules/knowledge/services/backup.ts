import JSZip from 'jszip'
import type { SupabaseClient } from '@supabase/supabase-js'
import { BACKUP_ALLOWED_MIME_TYPES, MAX_BACKUP_MANIFEST_BYTES, isSafeRelativePath, isValidUncompressedSize } from './backupValidation'
import { MAX_ATTACHMENT_BYTES, MAX_ATTACHMENT_SIZE_LABEL } from './attachmentLimits'
import { getStoredAttachmentDisplayName, resolveAttachmentContentType } from './attachmentValidation'
import { uploadStorageObject, type StorageUploadProgress } from './storageUpload'
import { isValidDateKey } from './dailyCalendar'
import {
  clearBackupStorageRecovery, readBackupStorageRecovery, writeBackupStorageRecovery,
  type BackupStorageRecovery,
} from './backupRestoreRecovery'

const BUCKET = 'knowledge-attachments'
const PAGE_SIZE = 500
const MAX_ARCHIVE_BYTES = 300 * 1024 * 1024
const MAX_EXPANDED_BYTES = 500 * 1024 * 1024
const MAX_RECORDS = 20000
const MAX_BACKUP_ATTACHMENTS = 10000

type FolderRow = { id: string; user_id: string; name: string; created_at: string; updated_at: string }
type DocumentRow = {
  id: string
  user_id: string
  folder_id: string | null
  title: string
  content_json: { type: 'doc'; content?: unknown[]; [key: string]: unknown }
  summary: string | null
  tags: string[]
  is_favorite: boolean
  is_archived: boolean
  is_pinned: boolean
  version: number
  created_at: string
  updated_at: string
}
type DailyRecordRow = {
  id: string
  user_id: string
  record_date: string
  content: string
  version: number
  created_at: string
  updated_at: string
}
type ProfileRow = { id: string; display_name: string | null; created_at: string; updated_at: string }
type ManifestFile = { path: string; size_bytes: number; sha256: string; content_type?: string }
type BackupManifest = {
  format: 'zhi-xing-backup'
  format_version: 1 | 2
  exported_at: string
  source_user_id: string
  counts: { folders: number; documents: number; attachments: number; daily_records?: number }
  files: ManifestFile[]
}
type StoredObject = { path: string; size: number; contentType: string }

export type PreparedBackupAttachment = {
  archivePath: string
  relativePath: string
  sizeBytes: number
  sha256: string
  contentType: string
}

export type PreparedBackup = {
  manifest: BackupManifest
  sourceFile: File
  folders: FolderRow[]
  documents: DocumentRow[]
  dailyRecords: DailyRecordRow[]
  restoreDailyRecords: boolean
  profile: ProfileRow | null
  attachments: PreparedBackupAttachment[]
}

/** Minimal subset of FileSystemWritableFileStream used by streamed ZIP export. */
export type BackupArchiveSink = {
  write: (chunk: Uint8Array) => Promise<void>
  close: () => Promise<void>
  abort: (reason?: unknown) => Promise<void>
}

const inspectedArchiveCache = new WeakMap<PreparedBackup, JSZip>()
export type KnowledgeUsage = {
  folderCount: number
  documentCount: number
  attachmentCount: number
  attachmentBytes: number
  databaseBytes: number | null
  databasePayloadBytes: number
  dailyRecordCount: number
  databaseBytesSource: 'project' | 'payload-estimate'
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
async function sha256(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return bytesToHex(new Uint8Array(digest))
}
function jsonBlob(value: unknown): Blob {
  return new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })
}

/**
 * JSZip's generateAsync accumulates the complete output in memory. This path
 * consumes its StreamHelper through a backpressure-aware ReadableStream so
 * capable browsers can write ZIP chunks straight to disk. The Blob fallback
 * still collects chunks, but avoids JSZip's second full-result accumulation.
 */
async function generateBackupArchive(
  zip: JSZip,
  sink?: BackupArchiveSink,
): Promise<Blob | null> {
  let outputBytes = 0
  const helper = zip.generateInternalStream({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    // Keep standard ZIP entries (no data descriptors) for broad compatibility.
    // JSZip buffers only the current file while output itself is streamed.
    streamFiles: false,
  })

  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      helper
        .on('data', (chunk) => {
          helper.pause()
          controller.enqueue(chunk)
        })
        .on('error', (error) => controller.error(error))
        .on('end', () => controller.close())
      helper.resume()
    },
    pull() {
      helper.resume()
    },
    cancel() {
      helper.pause()
    },
  })

  if (sink) {
    const writable = new WritableStream<Uint8Array>({
      async write(chunk) {
        outputBytes += chunk.byteLength
        if (outputBytes > MAX_ARCHIVE_BYTES) {
          throw new Error('ZIP 文件超过 300 MB 下载安全上限。')
        }
        await sink.write(chunk)
      },
      close() {
        return sink.close()
      },
      abort(reason) {
        return sink.abort(reason)
      },
    })
    await readable.pipeTo(writable)
    return null
  }

  const chunks: Uint8Array[] = []
  const reader = readable.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      outputBytes += value.byteLength
      if (outputBytes > MAX_ARCHIVE_BYTES) {
        await reader.cancel('ZIP archive size limit exceeded')
        throw new Error('ZIP 文件超过 300 MB 下载安全上限。')
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return new Blob(chunks, { type: 'application/zip' })
}

async function collectRows(
  client: SupabaseClient,
  table: 'knowledge_folders' | 'knowledge_documents' | 'daily_records',
  userId: string,
): Promise<Array<Record<string, unknown>>> {
  const rows: Array<Record<string, unknown>> = []
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await client.from(table).select('*')
      .eq('user_id', userId).order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1)
    if (error) throw error
    const page = (data ?? []) as Array<Record<string, unknown>>
    rows.push(...page)
    if (page.length < PAGE_SIZE) break
    if (rows.length > MAX_RECORDS) throw new Error('记录数量超过单次备份安全上限，请分批整理后再备份。')
  }
  return rows
}

async function listUserStorageObjects(client: SupabaseClient, userId: string): Promise<StoredObject[]> {
  const storage = client.storage.from(BUCKET)
  const result: StoredObject[] = []
  const visited = new Set<string>()
  async function walk(directory: string): Promise<void> {
    if (visited.has(directory)) return
    visited.add(directory)
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await storage.list(directory, {
        limit: 1000, offset, sortBy: { column: 'name', order: 'asc' },
      })
      if (error) throw error
      const entries = data ?? []
      for (const entry of entries) {
        const path = directory + '/' + entry.name
        if (entry.id == null && entry.metadata == null) {
          await walk(path)
          continue
        }
        const relative = path.slice(userId.length + 1)
        if (!path.startsWith(userId + '/') || !isSafeRelativePath(relative)) continue
        const metadata = (entry.metadata ?? {}) as Record<string, unknown>
        result.push({
          path,
          size: Math.max(0, Number(metadata.size ?? 0) || 0),
          contentType: String(metadata.mimetype ?? metadata.contentType ?? 'application/octet-stream'),
        })
      }
      if (entries.length < 1000) break
    }
  }
  await walk(userId)
  return result
}

export async function createBackupZip(client: SupabaseClient, userId: string, sink?: BackupArchiveSink): Promise<Blob | null> {
  const [folders, documents, dailyRecords, storageObjects, profileResult] = await Promise.all([
    collectRows(client, 'knowledge_folders', userId),
    collectRows(client, 'knowledge_documents', userId),
    collectRows(client, 'daily_records', userId),
    listUserStorageObjects(client, userId),
    client.from('profiles').select('id,display_name,created_at,updated_at').eq('id', userId).maybeSingle(),
  ])
  if (profileResult.error) throw profileResult.error
  if (storageObjects.length > 5000) throw new Error('附件数量超过单次备份安全上限。')

  const zip = new JSZip()
  const fileRecords: ManifestFile[] = []
  const databaseFiles = [
    { path: 'data/folders.json', blob: jsonBlob(folders) },
    { path: 'data/documents.json', blob: jsonBlob(documents) },
    { path: 'data/daily_records.json', blob: jsonBlob(dailyRecords) },
    { path: 'data/profile.json', blob: jsonBlob(profileResult.data ?? null) },
  ]
  for (const file of databaseFiles) {
    zip.file(file.path, file.blob)
    fileRecords.push({ path: file.path, size_bytes: file.blob.size, sha256: await sha256(file.blob), content_type: 'application/json' })
  }

  let expandedBytes = databaseFiles.reduce((sum, file) => sum + file.blob.size, 0)
  for (const object of storageObjects) {
    if (object.size > MAX_ATTACHMENT_BYTES) throw new Error('附件超过 ' + MAX_ATTACHMENT_SIZE_LABEL + ' 限制，无法加入完整备份：' + object.path)
    const { data, error } = await client.storage.from(BUCKET).download(object.path)
    if (error) throw error
    if (!data) throw new Error('无法下载附件：' + object.path)
    expandedBytes += data.size
    if (expandedBytes > MAX_EXPANDED_BYTES) throw new Error('备份解压后超过 500 MB 安全上限。')
    const relative = object.path.slice(userId.length + 1)
    if (!isSafeRelativePath(relative)) throw new Error('附件路径无效，已中止备份。')
    const archivePath = 'attachments/' + relative
    const contentType = resolveBackupAttachmentMime(relative, object.contentType)
    zip.file(archivePath, data)
    fileRecords.push({ path: archivePath, size_bytes: data.size, sha256: await sha256(data), content_type: contentType })
  }

  const manifest: BackupManifest = {
    format: 'zhi-xing-backup',
    format_version: 2,
    exported_at: new Date().toISOString(),
    source_user_id: userId,
    counts: { folders: folders.length, documents: documents.length, daily_records: dailyRecords.length, attachments: storageObjects.length },
    files: fileRecords,
  }
  zip.file('manifest.json', JSON.stringify(manifest, null, 2))
  return generateBackupArchive(zip, sink)
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

/**
 * Legacy Storage objects may have no MIME metadata (recorded as octet-stream).
 * The filename is encoded into the Storage leaf name, so recover it before
 * resolving a canonical MIME accepted by the private bucket.
 */
function resolveBackupAttachmentMime(relativePath: string, declaredMime: unknown): string {
  const leafName = relativePath.split('/').pop() ?? ''
  const displayName = getStoredAttachmentDisplayName(leafName)
  const suppliedMime = typeof declaredMime === 'string'
    ? declaredMime.trim().toLowerCase().split(';', 1)[0]
    : ''

  if (suppliedMime && suppliedMime !== 'application/octet-stream' && !BACKUP_ALLOWED_MIME_TYPES.has(suppliedMime)) {
    throw new Error('备份附件声明了不支持的类型：' + displayName + '（' + suppliedMime + '）。')
  }

  try {
    return resolveAttachmentContentType(displayName, suppliedMime)
  } catch {
    throw new Error('无法根据附件文件名识别受支持的类型：' + displayName + '。请先下载附件并检查文件扩展名。')
  }
}

export async function inspectBackup(file: File, userId: string): Promise<PreparedBackup> {
  if (file.size > MAX_ARCHIVE_BYTES) throw new Error('ZIP 文件超过 300 MB 安全上限。')
  let zip: JSZip
  try {
    // Defer decompression until after central-directory size checks below.
    zip = await JSZip.loadAsync(file, { checkCRC32: false })
  } catch {
    throw new Error('无法读取 ZIP 文件，文件可能已损坏。')
  }
  const manifestEntry = zip.file('manifest.json')
  if (!manifestEntry) throw new Error('备份缺少 manifest.json。')
  // Inspect the ZIP central-directory size before inflating an untrusted manifest.
  const manifestUncompressedSize = (manifestEntry as unknown as { _data?: { uncompressedSize?: unknown } })._data?.uncompressedSize
  if (!isValidUncompressedSize(manifestUncompressedSize, MAX_BACKUP_MANIFEST_BYTES)) {
    throw new Error('备份清单声明的解压大小无效或超过 2 MB 安全上限。')
  }
  let manifestText: string
  try { manifestText = await manifestEntry.async('string') }
  catch { throw new Error('备份清单无法解压，文件可能已损坏。') }
  if (new TextEncoder().encode(manifestText).byteLength > MAX_BACKUP_MANIFEST_BYTES) {
    throw new Error('备份清单超过 2 MB 安全上限。')
  }
  let manifest: BackupManifest
  try { manifest = JSON.parse(manifestText) as BackupManifest }
  catch { throw new Error('备份清单格式无效。') }
  if (manifest.format !== 'zhi-xing-backup' || ![1, 2].includes(manifest.format_version)) throw new Error('不支持此备份格式或版本。')
  if (manifest.source_user_id !== userId) throw new Error('此备份属于另一个账号。当前版本只允许恢复到原账号。')
  const restoreDailyRecords = manifest.format_version === 2
  if (!Array.isArray(manifest.files) || manifest.files.length > MAX_BACKUP_ATTACHMENTS + (restoreDailyRecords ? 4 : 3)) {
    throw new Error('备份文件清单无效。')
  }
  if (!manifest.counts || !Number.isInteger(manifest.counts.folders) || manifest.counts.folders < 0 ||
      !Number.isInteger(manifest.counts.documents) || manifest.counts.documents < 0 ||
      !Number.isInteger(manifest.counts.attachments) || manifest.counts.attachments < 0 ||
      manifest.counts.folders > MAX_RECORDS || manifest.counts.documents > MAX_RECORDS ||
      manifest.counts.folders + manifest.counts.documents > MAX_RECORDS ||
      manifest.counts.attachments > MAX_BACKUP_ATTACHMENTS ||
      (restoreDailyRecords && (!Number.isInteger(manifest.counts.daily_records) ||
        (manifest.counts.daily_records ?? -1) < 0 || (manifest.counts.daily_records ?? 0) > MAX_RECORDS)) ||
      (!restoreDailyRecords && manifest.counts.daily_records !== undefined) ||
      manifest.files.length !== (restoreDailyRecords ? 4 : 3) + manifest.counts.attachments) {
    throw new Error('备份记录数量无效。')
  }

  const expectedPaths = new Set(['manifest.json'])
  // Keep only the small JSON payloads. Attachment blobs are verified one at a
  // time and discarded; restore extracts them again one at a time as needed.
  const loaded = new Map<string, Blob>()
  const attachments: PreparedBackupAttachment[] = []
  let expandedBytes = 0
  for (const record of manifest.files) {
    if (!record || typeof record.path !== 'string' || !isSafeRelativePath(record.path) ||
        typeof record.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(record.sha256) ||
        !Number.isInteger(record.size_bytes) || record.size_bytes < 0) throw new Error('备份清单中包含无效文件条目。')
    if (expectedPaths.has(record.path)) throw new Error('备份文件路径重复。')
    expectedPaths.add(record.path)
    if (record.path.startsWith('attachments/')) {
      const relativePath = record.path.slice('attachments/'.length)
      if (!isSafeRelativePath(relativePath) || record.size_bytes <= 0 || record.size_bytes > MAX_ATTACHMENT_BYTES) {
        throw new Error('备份中的附件路径或大小无效。')
      }
      attachmentMimeTypes.set(record.path, resolveBackupAttachmentMime(relativePath, record.content_type))
    } else if (!['data/folders.json', 'data/documents.json', 'data/profile.json', 'data/daily_records.json'].includes(record.path) ||
        (record.path === 'data/daily_records.json' && !restoreDailyRecords)) {
      throw new Error('备份包含不支持的文件路径：' + record.path)
    }
    expandedBytes += record.size_bytes
    if (expandedBytes > MAX_EXPANDED_BYTES) throw new Error('备份解压体积超过 500 MB 安全上限。')
    const entry = zip.file(record.path)
    if (!entry) throw new Error('备份文件缺失：' + record.path)
    const entrySize = (entry as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize
    if (!Number.isSafeInteger(entrySize) || entrySize !== record.size_bytes || entrySize > MAX_EXPANDED_BYTES) {
      throw new Error('ZIP 文件声明的解压大小与清单不匹配，或超出安全上限：' + record.path)
    }
    const blob = await entry.async('blob')
    if (blob.size !== record.size_bytes || await sha256(blob) !== record.sha256.toLowerCase()) {
      throw new Error('文件校验失败：' + record.path + '。备份可能损坏或被修改。')
    }
    if (record.path.startsWith('attachments/')) {
      const relativePath = record.path.slice('attachments/'.length)
      attachments.push({
        archivePath: record.path,
        relativePath,
        sizeBytes: record.size_bytes,
        sha256: record.sha256.toLowerCase(),
        contentType: resolveBackupAttachmentMime(relativePath, record.content_type),
      })
    } else {
      loaded.set(record.path, blob)
    }
  }

  const actualPaths = Object.values(zip.files).filter((entry) => !entry.dir).map((entry) => entry.name).sort()
  const expectedSorted = [...expectedPaths].sort()
  if (actualPaths.length !== expectedSorted.length || actualPaths.some((path, index) => path !== expectedSorted[index])) {
    throw new Error('ZIP 中包含清单未声明的文件，已拒绝导入。')
  }
  for (const path of ['data/folders.json', 'data/documents.json', 'data/profile.json']) {
    if (!loaded.has(path)) throw new Error('备份缺少必要数据：' + path)
  }
  if (restoreDailyRecords && !loaded.has('data/daily_records.json')) {
    throw new Error('新版备份缺少必要数据：data/daily_records.json')
  }
  const parseJson = async <T,>(path: string): Promise<T> => {
    try { return JSON.parse(await loaded.get(path)!.text()) as T } catch { throw new Error('数据文件格式无效：' + path) }
  }
  const folders = await parseJson<FolderRow[]>('data/folders.json')
  const documents = await parseJson<DocumentRow[]>('data/documents.json')
  const dailyRecords = restoreDailyRecords
    ? await parseJson<DailyRecordRow[]>('data/daily_records.json')
    : []
  const profile = await parseJson<ProfileRow | null>('data/profile.json')
  if (!Array.isArray(folders) || !Array.isArray(documents) || !Array.isArray(dailyRecords) ||
      folders.length !== manifest.counts.folders || documents.length !== manifest.counts.documents ||
      (restoreDailyRecords && dailyRecords.length !== manifest.counts.daily_records)) {
    throw new Error('备份记录数量与清单不一致。')
  }
  if (folders.length + documents.length + dailyRecords.length > MAX_RECORDS) throw new Error('备份记录数量超过安全上限。')
  if (profile !== null && (!profile || profile.id !== userId)) throw new Error('个人资料所属账号不匹配。')

  const folderIds = new Set<string>()
  for (const folder of folders) {
    if (!isUuid(folder.id) || folder.user_id !== userId || typeof folder.name !== 'string' ||
        !folder.name.trim() || folder.name.length > 60 || folderIds.has(folder.id)) {
      throw new Error('备份中存在无效或重复的文件夹记录。')
    }
    folderIds.add(folder.id)
  }
  const documentIds = new Set<string>()
  for (const document of documents) {
    if (!isUuid(document.id) || document.user_id !== userId || typeof document.title !== 'string' ||
        !document.title.trim() || document.title.length > 180 || !document.content_json ||
        document.content_json.type !== 'doc' || !Array.isArray(document.tags) ||
        typeof document.is_favorite !== 'boolean' || typeof document.is_archived !== 'boolean' ||
        (document.is_pinned !== undefined && typeof document.is_pinned !== 'boolean') ||
        documentIds.has(document.id) ||
        (document.folder_id !== null && !folderIds.has(document.folder_id))) {
      throw new Error('备份中存在无效笔记或文件夹关联。')
    }
    // Backups created before pinning was introduced restore as unpinned.
    document.is_pinned = document.is_pinned === true
    documentIds.add(document.id)
  }

  const dailyIds = new Set<string>()
  const dailyDates = new Set<string>()
  for (const record of dailyRecords) {
    if (!isUuid(record.id) || record.user_id !== userId ||
        !isValidDateKey(record.record_date) ||
        typeof record.content !== 'string' || record.content.length > 100000 ||
        !Number.isInteger(record.version) || record.version < 1 ||
        dailyIds.has(record.id) || dailyDates.has(record.record_date)) {
      throw new Error('备份中存在无效或重复的日常记录。')
    }
    dailyIds.add(record.id)
    dailyDates.add(record.record_date)
  }

  if (attachments.length !== manifest.counts.attachments) throw new Error('附件数量与清单不一致。')
  const prepared: PreparedBackup = {
    manifest,
    sourceFile: file,
    folders,
    documents,
    dailyRecords,
    restoreDailyRecords,
    profile,
    attachments,
  }
  inspectedArchiveCache.set(prepared, zip)
  return prepared
}

/** Re-extract and re-verify one attachment immediately before staged upload. */
export async function readPreparedBackupAttachment(
  backup: PreparedBackup,
  attachment: PreparedBackupAttachment,
): Promise<Blob> {
  let zip = inspectedArchiveCache.get(backup)
  if (!zip) {
    try {
      zip = await JSZip.loadAsync(backup.sourceFile, { checkCRC32: false })
    } catch {
      throw new Error('无法重新读取已校验的 ZIP 文件，文件可能已损坏。')
    }
    inspectedArchiveCache.set(backup, zip)
  }
  const entry = zip.file(attachment.archivePath)
  if (!entry) throw new Error('备份附件缺失：' + attachment.relativePath)
  let blob: Blob
  try { blob = await entry.async('blob') }
  catch { throw new Error('备份附件无法解压：' + attachment.relativePath) }
  if (blob.size !== attachment.sizeBytes || await sha256(blob) !== attachment.sha256) {
    throw new Error('恢复前附件校验失败：' + attachment.relativePath + '。备份文件可能已损坏或被修改。')
  }
  // JSZip may label extracted blobs as application/octet-stream; set the
  // canonical type on the Blob itself as well as the Storage upload metadata.
  return blob.type === attachment.contentType
    ? blob
    : new Blob([blob], { type: attachment.contentType })
}

async function removeStoragePaths(client: SupabaseClient, paths: string[]): Promise<string | null> {
  const storage = client.storage.from(BUCKET)
  for (let index = 0; index < paths.length; index += 100) {
    const { error } = await storage.remove(paths.slice(index, index + 100))
    if (error) return error.message
  }
  return null
}

async function cleanStaged(client: SupabaseClient, paths: string[]): Promise<string | null> {
  return paths.length ? removeStoragePaths(client, paths) : null
}

async function finalizeCommittedBackupStorage(
  client: SupabaseClient,
  userId: string,
  recovery: BackupStorageRecovery,
): Promise<{ completed: boolean; warning?: string }> {
  const currentObjects = await listUserStorageObjects(client, userId)
  const currentPaths = new Set(currentObjects.map((item) => item.path))
  const storage = client.storage.from(BUCKET)
  const destinationPaths = new Set(recovery.files.map((file) => userId + '/' + file.relativePath))

  // Copy is intentionally used instead of move: all staged sources remain
  // available until every destination has been populated successfully.
  // The user's existing Storage UPDATE policy permits copy to upsert a path.
  for (const file of recovery.files) {
    const source = recovery.stagePrefix + '/' + file.relativePath
    const destination = userId + '/' + file.relativePath
    if (currentPaths.has(source)) {
      const { error } = await storage.copy(source, destination)
      if (error) {
        return {
          completed: false,
          warning: '数据库内容已恢复，但附件复制未全部完成。暂存副本和原附件均已保留；可继续重试附件恢复：' + error.message,
        }
      }
      continue
    }

    // Staged files are only removed after all copies succeed. Therefore a
    // missing stage source with an existing target means a previous cleanup
    // attempt completed the copy and may safely be resumed.
    const destinationObject = currentObjects.find((item) => item.path === destination)
    if (!destinationObject || destinationObject.size !== file.sizeBytes) {
      return {
        completed: false,
        warning: '数据库内容已恢复，但暂存附件与目标文件均不完整。为避免覆盖或删除其他文件，系统保留剩余对象，请检查后重试。',
      }
    }
  }

  // Only remove objects that existed before this restore began. This prevents
  // a later retry from deleting attachments created by the user after reload.
  const oldPaths = recovery.originalPaths.filter((path) =>
    !destinationPaths.has(path) && currentPaths.has(path),
  )
  const stagePaths = recovery.files
    .map((file) => recovery.stagePrefix + '/' + file.relativePath)
    .filter((path) => currentPaths.has(path))
  const cleanupError = await removeStoragePaths(client, [...oldPaths, ...stagePaths])
  if (cleanupError) {
    return {
      completed: false,
      warning: '附件已复制到恢复目录，但部分旧附件或暂存副本未能清理。恢复结果可用，点击“继续整理附件”可重试清理：' + cleanupError,
    }
  }

  try {
    clearBackupStorageRecovery(userId)
  } catch (error) {
    return {
      completed: false,
      warning: '附件已复制并清理，但本机任务记录未能清除。重新打开数据与备份面板后可再次完成核对：' +
        (error instanceof Error ? error.message : '未知错误'),
    }
  }
  return { completed: true }
}

async function cleanupUncommittedBackupStorage(
  client: SupabaseClient,
  userId: string,
  recovery: BackupStorageRecovery,
): Promise<{ completed: boolean; warning?: string }> {
  const currentObjects = await listUserStorageObjects(client, userId)
  const currentPaths = new Set(currentObjects.map((item) => item.path))
  const stagePaths = recovery.files
    .map((file) => recovery.stagePrefix + '/' + file.relativePath)
    .filter((path) => currentPaths.has(path))
  const cleanupError = await removeStoragePaths(client, stagePaths)
  if (cleanupError) {
    return {
      completed: false,
      warning: '数据库没有执行恢复，但部分上传暂存文件未能清理。可重试清理，不会删除原有附件：' + cleanupError,
    }
  }
  try {
    clearBackupStorageRecovery(userId)
  } catch (error) {
    return {
      completed: false,
      warning: '暂存附件已清理，但本机任务记录未能清除：' +
        (error instanceof Error ? error.message : '未知错误'),
    }
  }
  return { completed: true }
}

export type BackupRestoreProgress = StorageUploadProgress & {
  fileName: string
  fileIndex: number
  fileCount: number
}

export type BackupRestoreResult = {
  folders: number
  documents: number
  dailyRecords: number | null
  attachments: number
  warnings: string[]
  recoveryPending: boolean
}

export type BackupRecoveryDecision = 'database-committed' | 'database-not-committed'
export type BackupRecoveryResumeResult = {
  status: 'none' | 'completed' | 'pending' | 'needs-confirmation'
  message?: string
}

export async function restoreBackup(
  client: SupabaseClient,
  userId: string,
  backup: PreparedBackup,
  onProgress?: (progress: BackupRestoreProgress) => void,
): Promise<BackupRestoreResult> {
  const existingRecovery = readBackupStorageRecovery(userId)
  if (existingRecovery) {
    throw new Error('检测到上一次备份的附件整理尚未完成。请先在数据与备份面板完成“继续整理附件”，再开始新的恢复。')
  }

  // Capture only objects that existed before this operation. A later retry
  // must not remove user-created attachments added after the restore.
  const originalObjects = await listUserStorageObjects(client, userId)
  const originalPaths = originalObjects
    .filter((item) => !item.path.slice(userId.length + 1).startsWith('.zhi-xing-stage-'))
    .map((item) => item.path)

  const token = crypto.randomUUID()
  const stagePrefix = userId + '/.zhi-xing-stage-' + token
  // Include every planned path in cleanup/recovery records. A TUS request can
  // reach Storage even when the browser loses the final success response.
  const recoveryFiles = backup.attachments.map((attachment) => ({
    relativePath: attachment.relativePath,
    sizeBytes: attachment.sizeBytes,
  }))
  const stagePaths = recoveryFiles.map((file) => stagePrefix + '/' + file.relativePath)
  const totalUploadBytes = backup.attachments.reduce((sum, attachment) => sum + attachment.sizeBytes, 0)
  let uploadedBeforeFile = 0
  try {
    for (const [index, attachment] of backup.attachments.entries()) {
      const blob = await readPreparedBackupAttachment(backup, attachment)
      const source = stagePrefix + '/' + attachment.relativePath
      const storedPath = await uploadStorageObject(client, BUCKET, source, blob, {
        upsert: false,
        contentType: attachment.contentType,
        cacheControl: '3600',
        scopePrefix: stagePrefix,
        fileName: attachment.relativePath,
        onProgress: (progress) => onProgress?.({
          ...progress,
          fileName: attachment.relativePath,
          fileIndex: index + 1,
          fileCount: backup.attachments.length,
          uploadedBytes: uploadedBeforeFile + progress.uploadedBytes,
          totalBytes: totalUploadBytes,
          percent: totalUploadBytes > 0
            ? Math.min(100, Math.round((uploadedBeforeFile + progress.uploadedBytes) / totalUploadBytes * 100))
            : 100,
        }),
      })
      if (storedPath !== source) {
        throw new Error('附件暂存路径与恢复任务记录不一致，已停止数据库替换。')
      }
      uploadedBeforeFile += attachment.sizeBytes
    }
  } catch (error) {
    const cleanupError = await cleanStaged(client, stagePaths)
    if (cleanupError) {
      const recovery: BackupStorageRecovery = {
        version: 1,
        userId,
        stagePrefix,
        files: recoveryFiles,
        originalPaths: [],
        status: 'cleanup-only',
        createdAt: Date.now(),
      }
      try { writeBackupStorageRecovery(recovery) } catch { /* Preserve the original upload failure. */ }
      throw new Error(
        (error instanceof Error ? error.message : '附件暂存上传失败。') +
        '；部分暂存对象清理失败，可在数据与备份面板重试清理：' + cleanupError,
      )
    }
    throw error
  }

  const recovery: BackupStorageRecovery = {
    version: 1,
    userId,
    stagePrefix,
    files: recoveryFiles,
    originalPaths,
    status: 'committing',
    createdAt: Date.now(),
  }
  try {
    // Persist the journal before the database replacement. If local browser
    // storage is unavailable, abort before changing the user's database.
    writeBackupStorageRecovery(recovery)
  } catch (error) {
    const cleanupError = await cleanStaged(client, stagePaths)
    if (cleanupError) {
      const cleanupRecovery: BackupStorageRecovery = {
        version: 1,
        userId,
        stagePrefix,
        files: recoveryFiles,
        originalPaths: [],
        status: 'cleanup-only',
        createdAt: Date.now(),
      }
      try { writeBackupStorageRecovery(cleanupRecovery) } catch { /* Report the orphan risk below. */ }
      throw new Error(
        (error instanceof Error ? error.message : '无法记录备份恢复任务。') +
        '；暂存附件清理也未完成：' + cleanupError +
        '。系统已尝试保存清理任务；若本机存储不可用，请保留当前页面并重试。',
      )
    }
    throw error
  }

  let restoreError: { message: string } | null = null
  try {
    const result = await client.rpc('restore_personal_snapshot', {
      p_folders: backup.folders,
      p_documents: backup.documents,
      p_daily_records: backup.dailyRecords,
      p_restore_daily_records: backup.restoreDailyRecords,
      p_mode: 'replace',
    })
    restoreError = result.error
  } catch (error) {
    // The request may have reached Postgres even if the browser did not receive
    // the response. Keep the journal in "committing"; never guess and delete.
    throw new Error(
      '数据库恢复请求未能明确返回，无法判断事务是否已提交。暂存附件已保留，请重新打开数据与备份面板确认数据库结果后继续处理。' +
      (error instanceof Error ? ' 原始错误：' + error.message : ''),
    )
  }

  if (restoreError) {
    recovery.status = 'cleanup-only'
    try { writeBackupStorageRecovery(recovery) } catch { /* The old "committing" journal is still safe. */ }
    const cleanup = await cleanupUncommittedBackupStorage(client, userId, recovery)
    throw new Error(
      '数据库恢复失败，原有数据库事务已回滚。' + restoreError.message +
      (cleanup.completed ? '' : ' ' + (cleanup.warning ?? '暂存附件清理待重试。')),
    )
  }

  recovery.status = 'committed'
  try { writeBackupStorageRecovery(recovery) } catch {
    // Continue this live attempt using the in-memory journal. If cleanup later
    // fails, the previous "committing" record remains and requires confirmation.
  }

  const warnings: string[] = []
  const storageResult = await finalizeCommittedBackupStorage(client, userId, recovery)
  if (!storageResult.completed) warnings.push(storageResult.warning ?? '附件整理尚未完成，请重试。')

  if (backup.profile) {
    const { error } = await client.from('profiles').upsert({ id: userId, display_name: backup.profile.display_name })
    if (error) warnings.push('知识库内容已恢复，但个人资料未能恢复：' + error.message)
  }

  return {
    folders: backup.folders.length,
    documents: backup.documents.length,
    dailyRecords: backup.restoreDailyRecords ? backup.dailyRecords.length : null,
    attachments: backup.attachments.length,
    warnings,
    recoveryPending: !storageResult.completed,
  }
}

export async function resumeBackupStorageRecovery(
  client: SupabaseClient,
  userId: string,
  decision?: BackupRecoveryDecision,
): Promise<BackupRecoveryResumeResult> {
  let recovery = readBackupStorageRecovery(userId)
  if (!recovery) return { status: 'none' }

  if (recovery.status === 'committing') {
    if (!decision) {
      return {
        status: 'needs-confirmation',
        message: '上次恢复期间页面中断，数据库事务结果不确定。请先确认笔记、文件夹与日常记录是否已替换。',
      }
    }
    recovery.status = decision === 'database-committed' ? 'committed' : 'cleanup-only'
    writeBackupStorageRecovery(recovery)
  }

  const result = recovery.status === 'cleanup-only'
    ? await cleanupUncommittedBackupStorage(client, userId, recovery)
    : await finalizeCommittedBackupStorage(client, userId, recovery)

  if (!result.completed) {
    return { status: 'pending', message: result.warning }
  }
  return {
    status: 'completed',
    message: recovery.status === 'cleanup-only'
      ? '未提交的暂存附件已清理；原有数据库与附件保持不变。'
      : '备份附件已全部复制到恢复目录，旧附件与暂存副本已整理完成。',
  }
}

export async function resetPersonalData(client: SupabaseClient, userId: string): Promise<{ warnings: string[] }> {
  const { error } = await client.rpc('restore_personal_snapshot', {
    p_folders: [],
    p_documents: [],
    p_daily_records: [],
    p_restore_daily_records: true,
    p_mode: 'replace',
  })
  if (error) throw error
  const warnings: string[] = []
  try {
    const objects = await listUserStorageObjects(client, userId)
    const removeError = await removeStoragePaths(client, objects.map((item) => item.path))
    if (removeError) warnings.push('知识库已清空，但部分附件删除失败：' + removeError)
  } catch (removeError) {
    warnings.push('知识库已清空，但无法完成附件清理：' + (removeError instanceof Error ? removeError.message : '未知错误'))
  }
  return { warnings }
}

export async function loadKnowledgeUsage(client: SupabaseClient, userId: string): Promise<KnowledgeUsage> {
  const [folders, documents, dailyRecords, storageObjects, usageResult] = await Promise.all([
    collectRows(client, 'knowledge_folders', userId),
    collectRows(client, 'knowledge_documents', userId),
    collectRows(client, 'daily_records', userId),
    listUserStorageObjects(client, userId),
    client.rpc('get_knowledge_usage'),
  ])
  const databasePayloadBytes = new TextEncoder().encode(JSON.stringify({ folders, documents, dailyRecords })).byteLength
  const reportedBytes = Number((usageResult.data as { database_bytes?: number | string } | null)?.database_bytes)
  const available = !usageResult.error && Number.isFinite(reportedBytes) && reportedBytes > 0
  return {
    folderCount: folders.length,
    documentCount: documents.length,
    dailyRecordCount: dailyRecords.length,
    attachmentCount: storageObjects.length,
    attachmentBytes: storageObjects.reduce((sum, item) => sum + item.size, 0),
    databaseBytes: available ? reportedBytes : null,
    databasePayloadBytes,
    databaseBytesSource: available ? 'project' : 'payload-estimate',
  }
}
