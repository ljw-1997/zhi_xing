import JSZip from 'jszip'
import type { KnowledgeDocument, KnowledgeFolder, TiptapDocument } from '../types'
import type { DailyRecord } from './dailyRecords'
import type { PreparedBackup } from './backup'
import { MAX_ATTACHMENT_BYTES } from './attachmentLimits'
import { encodeStorageFileName, getStoredAttachmentDisplayName, normalizeAttachmentFileName, resolveAttachmentContentType } from './attachmentValidation'

const DATABASE_NAME = 'zhi-xing-workspace'
const DATABASE_VERSION = 1
const STORES = {
  workspaces: 'workspaces',
  folders: 'folders',
  documents: 'documents',
  dailyRecords: 'daily_records',
  attachments: 'attachments',
  syncOutbox: 'sync_outbox',
} as const
const MAX_ARCHIVE_BYTES = 300 * 1024 * 1024
const MAX_EXPANDED_BYTES = 500 * 1024 * 1024
const MAX_RECORDS = 20000
const MAX_BACKUP_ATTACHMENTS = 10000

export type LocalWorkspace = {
  id: string
  name: string
  created_at: string
  updated_at: string
  imported_from?: string
}

export type LocalAttachment = {
  id: string
  user_id: string
  document_id: string
  relative_path: string
  name: string
  content_type: string
  size: number
  blob: Blob
  created_at: string
}

export type LocalWorkspaceSnapshot = {
  workspace: LocalWorkspace
  folders: KnowledgeFolder[]
  documents: KnowledgeDocument[]
  dailyRecords: DailyRecord[]
  attachments: LocalAttachment[]
}

export type LocalBackupManifest = {
  format: 'zhi-xing-backup'
  format_version: 2
  exported_at: string
  source_user_id: string
  counts: { folders: number; documents: number; attachments: number; daily_records: number }
  files: Array<{ path: string; size_bytes: number; sha256: string; content_type?: string }>
}

let databasePromise: Promise<IDBDatabase> | null = null

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('当前浏览器不支持 IndexedDB，无法启用本机空间。'))
  if (databasePromise) return databasePromise
  const opening: Promise<IDBDatabase> = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      const workspaces = db.createObjectStore(STORES.workspaces, { keyPath: 'id' })
      workspaces.createIndex('updated_at', 'updated_at')
      const folders = db.createObjectStore(STORES.folders, { keyPath: 'id' })
      folders.createIndex('user_id', 'user_id')
      const documents = db.createObjectStore(STORES.documents, { keyPath: 'id' })
      documents.createIndex('user_id', 'user_id')
      documents.createIndex('folder_id', 'folder_id')
      documents.createIndex('updated_at', 'updated_at')
      const daily = db.createObjectStore(STORES.dailyRecords, { keyPath: 'id' })
      daily.createIndex('user_id', 'user_id')
      daily.createIndex('user_date', ['user_id', 'record_date'], { unique: true })
      const attachments = db.createObjectStore(STORES.attachments, { keyPath: 'id' })
      attachments.createIndex('user_id', 'user_id')
      attachments.createIndex('document_id', 'document_id')
      attachments.createIndex('workspace_document', ['user_id', 'document_id'])
      const outbox = db.createObjectStore(STORES.syncOutbox, { keyPath: 'id' })
      outbox.createIndex('user_id', 'user_id')
      outbox.createIndex('created_at', 'created_at')
    }
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error ?? new Error('无法打开本机数据空间。'))
    request.onblocked = () => reject(new Error('本机数据正在升级，请关闭其他知行标签页后重试。'))
  })
  databasePromise = opening
  void opening.catch(() => { if (databasePromise === opening) databasePromise = null })
  return opening
}

function done(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('本机数据事务失败。'))
    transaction.onabort = () => reject(transaction.error ?? new Error('本机数据事务已中止。'))
  })
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('本机数据读取失败。'))
  })
}

function nowIso(): string {
  return new Date().toISOString()
}

function makeId(): string {
  return crypto.randomUUID()
}

function sortDocuments(documents: KnowledgeDocument[]): KnowledgeDocument[] {
  return [...documents].sort((a, b) =>
    Number(b.is_pinned) - Number(a.is_pinned) ||
    b.updated_at.localeCompare(a.updated_at))
}

export async function listLocalWorkspaces(): Promise<LocalWorkspace[]> {
  const db = await openDatabase()
  const transaction = db.transaction(STORES.workspaces, 'readonly')
  const request = transaction.objectStore(STORES.workspaces).index('updated_at').getAll()
  const rows = await requestResult(request) as LocalWorkspace[]
  await done(transaction)
  return rows.sort((a, b) => b.updated_at.localeCompare(a.updated_at))
}

export async function createLocalWorkspace(name = '我的本机空间'): Promise<LocalWorkspace> {
  const db = await openDatabase()
  const timestamp = nowIso()
  const workspace: LocalWorkspace = {
    id: makeId(),
    name: name.trim().slice(0, 60) || '我的本机空间',
    created_at: timestamp,
    updated_at: timestamp,
  }
  const transaction = db.transaction(STORES.workspaces, 'readwrite')
  transaction.objectStore(STORES.workspaces).add(workspace)
  await done(transaction)
  return workspace
}

export async function renameLocalWorkspace(workspaceId: string, name: string): Promise<LocalWorkspace> {
  const db = await openDatabase()
  const transaction = db.transaction(STORES.workspaces, 'readwrite')
  const store = transaction.objectStore(STORES.workspaces)
  let next: LocalWorkspace | null = null
  const request = store.get(workspaceId)
  request.onsuccess = () => {
    const current = request.result as LocalWorkspace | undefined
    if (!current) {
      transaction.abort()
      return
    }
    next = { ...current, name: name.trim().slice(0, 60) || current.name, updated_at: nowIso() }
    store.put(next)
  }
  await done(transaction)
  if (!next) throw new Error('找不到本机空间。')
  return next
}

export async function getLocalWorkspaceSnapshot(workspaceId: string): Promise<LocalWorkspaceSnapshot> {
  const db = await openDatabase()
  const names = [STORES.workspaces, STORES.folders, STORES.documents, STORES.dailyRecords, STORES.attachments]
  const transaction = db.transaction(names, 'readonly')
  const workspaceRequest = transaction.objectStore(STORES.workspaces).get(workspaceId)
  const foldersRequest = transaction.objectStore(STORES.folders).index('user_id').getAll(workspaceId)
  const documentsRequest = transaction.objectStore(STORES.documents).index('user_id').getAll(workspaceId)
  const dailyRequest = transaction.objectStore(STORES.dailyRecords).index('user_id').getAll(workspaceId)
  const attachmentsRequest = transaction.objectStore(STORES.attachments).index('user_id').getAll(workspaceId)
  const [workspace, folders, documents, dailyRecords, attachments] = await Promise.all([
    requestResult(workspaceRequest),
    requestResult(foldersRequest),
    requestResult(documentsRequest),
    requestResult(dailyRequest),
    requestResult(attachmentsRequest),
  ]) as [LocalWorkspace | undefined, KnowledgeFolder[], KnowledgeDocument[], DailyRecord[], LocalAttachment[]]
  await done(transaction)
  if (!workspace) throw new Error('找不到本机空间，请检查本机数据是否被清理。')
  return {
    workspace,
    folders: folders.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')),
    documents: sortDocuments(documents),
    dailyRecords: dailyRecords.sort((a, b) => a.record_date.localeCompare(b.record_date)),
    attachments: attachments.sort((a, b) => b.created_at.localeCompare(a.created_at)),
  }
}

export async function createLocalFolder(workspaceId: string, name: string): Promise<KnowledgeFolder> {
  const normalized = name.trim()
  if (!normalized || normalized.length > 60) throw new Error('文件夹名称需为 1–60 个字符。')
  const db = await openDatabase()
  const timestamp = nowIso()
  const folder: KnowledgeFolder = {
    id: makeId(), user_id: workspaceId, name: normalized,
    created_at: timestamp, updated_at: timestamp,
  }
  const transaction = db.transaction([STORES.folders, STORES.workspaces], 'readwrite')
  transaction.objectStore(STORES.folders).add(folder)
  const workspaceStore = transaction.objectStore(STORES.workspaces)
  const workspaceRequest = workspaceStore.get(workspaceId)
  workspaceRequest.onsuccess = () => {
    const workspace = workspaceRequest.result as LocalWorkspace | undefined
    if (workspace) workspaceStore.put({ ...workspace, updated_at: timestamp })
  }
  await done(transaction)
  return folder
}

export async function deleteLocalFolder(workspaceId: string, folderId: string): Promise<void> {
  const db = await openDatabase()
  const transaction = db.transaction([STORES.folders, STORES.documents], 'readwrite')
  transaction.objectStore(STORES.folders).delete(folderId)
  const documents = transaction.objectStore(STORES.documents)
  const request = documents.index('user_id').openCursor(IDBKeyRange.only(workspaceId))
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) return
    const document = cursor.value as KnowledgeDocument
    if (document.folder_id === folderId) cursor.update({ ...document, folder_id: null, updated_at: nowIso(), version: document.version + 1 })
    cursor.continue()
  }
  await done(transaction)
}

export async function createLocalDocument(workspaceId: string, folderId: string | null = null): Promise<KnowledgeDocument> {
  const db = await openDatabase()
  const timestamp = nowIso()
  const document: KnowledgeDocument = {
    id: makeId(), user_id: workspaceId, folder_id: folderId,
    title: '未命名笔记',
    content_json: { type: 'doc', content: [{ type: 'paragraph' }] } as TiptapDocument,
    summary: null, tags: [], is_favorite: false, is_archived: false, is_pinned: false,
    version: 1, created_at: timestamp, updated_at: timestamp,
  }
  const transaction = db.transaction([STORES.documents, STORES.workspaces], 'readwrite')
  transaction.objectStore(STORES.documents).add(document)
  const workspaces = transaction.objectStore(STORES.workspaces)
  const request = workspaces.get(workspaceId)
  request.onsuccess = () => {
    const workspace = request.result as LocalWorkspace | undefined
    if (workspace) workspaces.put({ ...workspace, updated_at: timestamp })
  }
  await done(transaction)
  return document
}

export async function saveLocalDocument(
  workspaceId: string,
  documentId: string,
  patch: Pick<KnowledgeDocument, 'title' | 'content_json' | 'tags' | 'folder_id'>,
): Promise<KnowledgeDocument> {
  const db = await openDatabase()
  const transaction = db.transaction([STORES.documents, STORES.workspaces], 'readwrite')
  const store = transaction.objectStore(STORES.documents)
  const request = store.get(documentId)
  let saved: KnowledgeDocument | null = null
  request.onsuccess = () => {
    const current = request.result as KnowledgeDocument | undefined
    if (!current || current.user_id !== workspaceId) {
      transaction.abort()
      return
    }
    saved = { ...current, ...patch, version: current.version + 1, updated_at: nowIso() }
    store.put(saved)
    const wsStore = transaction.objectStore(STORES.workspaces)
    const wsRequest = wsStore.get(workspaceId)
    wsRequest.onsuccess = () => {
      const workspace = wsRequest.result as LocalWorkspace | undefined
      if (workspace) wsStore.put({ ...workspace, updated_at: (saved as KnowledgeDocument).updated_at })
    }
  }
  await done(transaction)
  if (!saved) throw new Error('笔记已不存在或不属于当前本机空间。')
  return saved
}

export async function deleteLocalDocument(workspaceId: string, documentId: string): Promise<void> {
  const db = await openDatabase()
  const transaction = db.transaction([STORES.documents, STORES.attachments], 'readwrite')
  const documentStore = transaction.objectStore(STORES.documents)
  const documentRequest = documentStore.get(documentId)
  documentRequest.onsuccess = () => {
    const current = documentRequest.result as KnowledgeDocument | undefined
    if (!current || current.user_id !== workspaceId) {
      transaction.abort()
      return
    }
    documentStore.delete(documentId)
    const attachments = transaction.objectStore(STORES.attachments)
    const request = attachments.index('workspace_document').openCursor(IDBKeyRange.only([workspaceId, documentId]))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      cursor.delete()
      cursor.continue()
    }
  }
  try { await done(transaction) }
  catch { throw new Error('笔记不存在，或本机数据事务失败。') }
}

export async function saveLocalDailyRecord(workspaceId: string, recordDate: string, content: string): Promise<DailyRecord | null> {
  const db = await openDatabase()
  const transaction = db.transaction([STORES.dailyRecords, STORES.workspaces], 'readwrite')
  const store = transaction.objectStore(STORES.dailyRecords)
  const index = store.index('user_date')
  let next: DailyRecord | null = null
  const existingRequest = index.get([workspaceId, recordDate])
  existingRequest.onsuccess = () => {
    const existing = existingRequest.result as DailyRecord | undefined
    if (!content.trim()) {
      if (existing) store.delete(existing.id)
      return
    }
    const timestamp = nowIso()
    next = existing
      ? { ...existing, content, version: existing.version + (existing.content === content ? 0 : 1), updated_at: timestamp }
      : { id: makeId(), user_id: workspaceId, record_date: recordDate, content, version: 1, created_at: timestamp, updated_at: timestamp }
    store.put(next)
    const workspaceStore = transaction.objectStore(STORES.workspaces)
    const workspaceRequest = workspaceStore.get(workspaceId)
    workspaceRequest.onsuccess = () => {
      const workspace = workspaceRequest.result as LocalWorkspace | undefined
      if (workspace) workspaceStore.put({ ...workspace, updated_at: timestamp })
    }
  }
  await done(transaction)
  return next
}

export async function getLocalDailyRecord(workspaceId: string, recordDate: string): Promise<DailyRecord | null> {
  const db = await openDatabase()
  const transaction = db.transaction(STORES.dailyRecords, 'readonly')
  const request = transaction.objectStore(STORES.dailyRecords).index('user_date').get([workspaceId, recordDate])
  const record = await requestResult(request) as DailyRecord | undefined
  await done(transaction)
  return record ?? null
}

export async function saveLocalAttachment(
  workspaceId: string,
  documentId: string,
  file: File,
): Promise<LocalAttachment> {
  if (file.size <= 0 || file.size > MAX_ATTACHMENT_BYTES) throw new Error('附件必须大于 0 且不超过 50 MB。')
  const contentType = resolveAttachmentContentType(file.name, file.type)
  const db = await openDatabase()
  const transaction = db.transaction([STORES.documents, STORES.attachments], 'readwrite')
  let attachment: LocalAttachment | null = null
  const documentRequest = transaction.objectStore(STORES.documents).get(documentId)
  documentRequest.onsuccess = () => {
    const document = documentRequest.result as KnowledgeDocument | undefined
    if (!document || document.user_id !== workspaceId) {
      transaction.abort()
      return
    }
    const safeName = normalizeAttachmentFileName(file.name)
    attachment = {
      id: makeId(), user_id: workspaceId, document_id: documentId,
      relative_path: documentId + '/' + makeId() + '-' + encodeStorageFileName(safeName),
      name: safeName, content_type: contentType, size: file.size, blob: file,
      created_at: nowIso(),
    }
    transaction.objectStore(STORES.attachments).add(attachment)
  }
  try { await done(transaction) }
  catch { throw new Error('笔记不存在，或附件无法写入本机空间。') }
  if (!attachment) throw new Error('笔记不存在，不能添加附件。')
  return attachment
}

export async function listLocalAttachments(workspaceId: string, documentId: string): Promise<LocalAttachment[]> {
  const db = await openDatabase()
  const transaction = db.transaction(STORES.attachments, 'readonly')
  const request = transaction.objectStore(STORES.attachments).index('workspace_document').getAll([workspaceId, documentId])
  const rows = await requestResult(request) as LocalAttachment[]
  await done(transaction)
  return rows.sort((a, b) => a.created_at.localeCompare(b.created_at))
}

export async function getLocalAttachmentBlob(attachmentId: string): Promise<Blob | null> {
  const db = await openDatabase()
  const transaction = db.transaction(STORES.attachments, 'readonly')
  const request = transaction.objectStore(STORES.attachments).get(attachmentId)
  const attachment = await requestResult(request) as LocalAttachment | undefined
  await done(transaction)
  return attachment?.blob ?? null
}

export async function deleteLocalAttachment(workspaceId: string, attachmentId: string): Promise<void> {
  const db = await openDatabase()
  const transaction = db.transaction(STORES.attachments, 'readwrite')
  const store = transaction.objectStore(STORES.attachments)
  const request = store.get(attachmentId)
  request.onsuccess = () => {
    const attachment = request.result as LocalAttachment | undefined
    if (attachment?.user_id === workspaceId) store.delete(attachmentId)
  }
  await done(transaction)
}

export function rewriteMediaPaths<T>(value: T, map: Map<string, string>, mode: 'to-local' | 'to-archive', workspaceId: string): T {
  if (Array.isArray(value)) return value.map((item) => rewriteMediaPaths(item, map, mode, workspaceId)) as T
  if (!value || typeof value !== 'object') return value
  const output: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === 'path' && typeof entry === 'string') {
      if (mode === 'to-local') {
        const relativePath = entry.startsWith(workspaceId + '/') ? entry.slice(workspaceId.length + 1) : entry
        const attachmentId = map.get(relativePath)
        output[key] = attachmentId ? 'local:' + attachmentId : entry
      } else if (entry.startsWith('local:')) {
        output[key] = map.get(entry.slice(6)) ?? entry
      } else output[key] = entry
    } else {
      output[key] = rewriteMediaPaths(entry, map, mode, workspaceId)
    }
  }
  return output as T
}

async function putImportedBackup(prepared: PreparedBackup, workspace: LocalWorkspace): Promise<void> {
  const db = await openDatabase()
  const transaction = db.transaction([
    STORES.workspaces, STORES.folders, STORES.documents, STORES.dailyRecords, STORES.attachments,
  ], 'readwrite')
  const idByRelativePath = new Map<string, string>()
  const attachments: LocalAttachment[] = prepared.attachments.map((item) => {
    const id = makeId()
    idByRelativePath.set(item.relativePath, id)
    return {
      id, user_id: workspace.id,
      document_id: item.relativePath.split('/')[0],
      relative_path: item.relativePath,
      name: getStoredAttachmentDisplayName(item.relativePath.split('/').pop() ?? '附件'),
      content_type: item.contentType, size: item.blob.size, blob: item.blob,
      created_at: workspace.created_at,
    }
  })
  transaction.objectStore(STORES.workspaces).add(workspace)
  const folderStore = transaction.objectStore(STORES.folders)
  for (const folder of prepared.folders) folderStore.add({ ...folder, user_id: workspace.id })
  const documentStore = transaction.objectStore(STORES.documents)
  for (const document of prepared.documents) {
    const content = rewriteMediaPaths(document.content_json, idByRelativePath, 'to-local', prepared.manifest.source_user_id)
    documentStore.add({ ...document, user_id: workspace.id, content_json: content })
  }
  const dailyStore = transaction.objectStore(STORES.dailyRecords)
  for (const record of prepared.dailyRecords) dailyStore.add({ ...record, user_id: workspace.id })
  const attachmentStore = transaction.objectStore(STORES.attachments)
  for (const attachment of attachments) attachmentStore.add(attachment)
  await done(transaction)
}

export async function importLocalBackup(file: File): Promise<LocalWorkspace> {
  if (file.size > MAX_ARCHIVE_BYTES) throw new Error('ZIP 文件超过 300 MB 安全上限。')
  let zip: JSZip
  try { zip = await JSZip.loadAsync(file, { checkCRC32: false }) }
  catch { throw new Error('无法读取 ZIP 文件，文件可能已损坏。') }
  const manifestEntry = zip.file('manifest.json')
  if (!manifestEntry) throw new Error('备份缺少 manifest.json。')
  let manifest: { source_user_id?: unknown; profile?: unknown }
  try { manifest = JSON.parse(await manifestEntry.async('string')) as typeof manifest }
  catch { throw new Error('备份清单格式无效。') }
  const sourceUserId = manifest.source_user_id
  if (typeof sourceUserId !== 'string' || !/^[0-9a-f-]{36}$/i.test(sourceUserId)) throw new Error('备份中缺少有效的数据来源标识。')
  const { inspectBackup } = await import('./backup')
  const prepared = await inspectBackup(file, sourceUserId)
  const displayName = prepared.profile?.display_name?.trim() || '导入的本机空间'
  const timestamp = nowIso()
  const workspace: LocalWorkspace = {
    id: makeId(),
    name: displayName.slice(0, 60),
    created_at: timestamp,
    updated_at: timestamp,
    imported_from: sourceUserId,
  }
  try {
    await putImportedBackup(prepared, workspace)
    return workspace
  } catch (error) {
    throw new Error('备份已校验，但写入本机空间失败：' + (error instanceof Error ? error.message : '未知错误'))
  }
}

async function sha256(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function createLocalBackupZip(workspaceId: string): Promise<Blob> {
  const snapshot = await getLocalWorkspaceSnapshot(workspaceId)
  const archivePathById = new Map(snapshot.attachments.map((item) => [item.id, workspaceId + '/' + item.relative_path]))
  const documents = snapshot.documents.map((document) => ({
    ...document,
    content_json: rewriteMediaPaths(document.content_json, archivePathById, 'to-archive', workspaceId),
  }))
  const dataFiles = [
    { path: 'data/folders.json', blob: new Blob([JSON.stringify(snapshot.folders, null, 2)], { type: 'application/json' }) },
    { path: 'data/documents.json', blob: new Blob([JSON.stringify(documents, null, 2)], { type: 'application/json' }) },
    { path: 'data/daily_records.json', blob: new Blob([JSON.stringify(snapshot.dailyRecords, null, 2)], { type: 'application/json' }) },
    { path: 'data/profile.json', blob: new Blob([JSON.stringify({
      id: workspaceId, display_name: snapshot.workspace.name,
      created_at: snapshot.workspace.created_at, updated_at: snapshot.workspace.updated_at,
    }, null, 2)], { type: 'application/json' }) },
  ]
  if (snapshot.folders.length + snapshot.documents.length + snapshot.dailyRecords.length > MAX_RECORDS) throw new Error('记录数量超过单次备份安全上限。')
  if (snapshot.attachments.length > MAX_BACKUP_ATTACHMENTS) throw new Error('附件数量超过单次备份安全上限。')
  const zip = new JSZip()
  const files: LocalBackupManifest['files'] = []
  let expandedBytes = 0
  for (const item of dataFiles) {
    zip.file(item.path, item.blob)
    expandedBytes += item.blob.size
    if (expandedBytes > MAX_EXPANDED_BYTES) throw new Error('本机数据解压体积超过 500 MB 安全上限。')
    files.push({ path: item.path, size_bytes: item.blob.size, sha256: await sha256(item.blob), content_type: 'application/json' })
  }
  for (const attachment of snapshot.attachments) {
    const path = 'attachments/' + attachment.relative_path
    zip.file(path, attachment.blob)
    expandedBytes += attachment.blob.size
    if (expandedBytes > MAX_EXPANDED_BYTES) throw new Error('本机数据解压体积超过 500 MB 安全上限。')
    files.push({
      path, size_bytes: attachment.blob.size,
      sha256: await sha256(attachment.blob), content_type: attachment.content_type,
    })
  }
  const manifest: LocalBackupManifest = {
    format: 'zhi-xing-backup', format_version: 2, exported_at: nowIso(),
    source_user_id: workspaceId,
    counts: {
      folders: snapshot.folders.length, documents: snapshot.documents.length,
      daily_records: snapshot.dailyRecords.length, attachments: snapshot.attachments.length,
    },
    files,
  }
  zip.file('manifest.json', JSON.stringify(manifest, null, 2))
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
  if (blob.size > MAX_ARCHIVE_BYTES) throw new Error('本机 ZIP 备份超过 300 MB 安全上限。')
  return blob
}

export async function deleteLocalWorkspace(workspaceId: string): Promise<void> {
  const db = await openDatabase()
  const stores = [STORES.workspaces, STORES.folders, STORES.documents, STORES.dailyRecords, STORES.attachments, STORES.syncOutbox]
  const transaction = db.transaction(stores, 'readwrite')
  transaction.objectStore(STORES.workspaces).delete(workspaceId)
  for (const storeName of [STORES.folders, STORES.documents, STORES.dailyRecords, STORES.attachments, STORES.syncOutbox]) {
    const store = transaction.objectStore(storeName)
    const indexName = storeName === STORES.attachments ? 'user_id' : 'user_id'
    const request = store.index(indexName).openCursor(IDBKeyRange.only(workspaceId))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      cursor.delete()
      cursor.continue()
    }
  }
  await done(transaction)
}
