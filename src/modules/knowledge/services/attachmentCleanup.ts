import type { SupabaseClient } from '@supabase/supabase-js'

const BUCKET = 'knowledge-attachments'
const DOCUMENT_PAGE_SIZE = 500
const STORAGE_PAGE_SIZE = 1000
const MAX_DOCUMENTS = 20_000
const MAX_STORAGE_OBJECTS = 20_000
const EMBEDDED_MEDIA_GRACE_MS = 24 * 60 * 60 * 1000
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export type GarbageStorageDocument = {
  id: string
  content_json: unknown
}

type StorageEntry = {
  name: string
  id: string | null
  created_at?: string | null
  metadata?: unknown
}

export type GarbageStorageReason =
  | 'missing-document'
  | 'unreferenced-embedded-media'
  | 'missing-size-metadata'

export type GarbageStorageObject = {
  path: string
  name: string
  documentId: string
  size: number
  sizeKnown: boolean
  createdAt: string | null
  reason: GarbageStorageReason
}

export type GarbageStorageScan = {
  scannedCount: number
  candidates: GarbageStorageObject[]
  deferredCount: number
}

export type GarbageStorageObjectInput = {
  path: string
  name: string
  size: number
  sizeKnown: boolean
  createdAt: string | null
}

function isSafeUserStoragePath(path: string, userId: string): boolean {
  const prefix = userId + '/'
  if (!path.startsWith(prefix)) return false
  const segments = path.slice(prefix.length).split('/')
  return segments.length >= 2 && segments.every((segment) =>
    segment.length > 0 &&
    segment !== '.' &&
    segment !== '..' &&
    !/[\\\u0000-\u001f\u007f]/.test(segment),
  )
}

function isOlderThanGracePeriod(createdAt: string | null, now: number): boolean {
  if (!createdAt) return false
  const timestamp = Date.parse(createdAt)
  return Number.isFinite(timestamp) && timestamp + EMBEDDED_MEDIA_GRACE_MS <= now
}

function collectEmbeddedMediaReferences(value: unknown, references: Set<string>): void {
  if (Array.isArray(value)) {
    for (const child of value) collectEmbeddedMediaReferences(child, references)
    return
  }
  if (!value || typeof value !== 'object') return

  const record = value as Record<string, unknown>
  if (record.type === 'embeddedImage' || record.type === 'embeddedAttachment') {
    const attrs = record.attrs
    if (attrs && typeof attrs === 'object') {
      const path = (attrs as Record<string, unknown>).path
      if (typeof path === 'string' && path) references.add(path)
    }
  }
  for (const child of Object.values(record)) collectEmbeddedMediaReferences(child, references)
}

/**
 * Pure classifier for Storage objects under one user's private bucket prefix.
 * Normal attachments belonging to existing documents are intentionally kept:
 * the current data model does not store a separate database reference for them.
 */
export function findGarbageStorageObjects(
  userId: string,
  documents: GarbageStorageDocument[],
  objects: GarbageStorageObjectInput[],
  now = Date.now(),
): GarbageStorageScan {
  const documentIds = new Set(documents.map((document) => document.id))
  const embeddedReferences = new Set<string>()
  for (const document of documents) collectEmbeddedMediaReferences(document.content_json, embeddedReferences)

  const candidates: GarbageStorageObject[] = []
  let deferredCount = 0

  for (const object of objects) {
    if (!isSafeUserStoragePath(object.path, userId)) continue
    const relative = object.path.slice(userId.length + 1)
    const [documentId, ...segments] = relative.split('/')
    const base = {
      path: object.path,
      name: object.name,
      documentId,
      size: object.size,
      sizeKnown: object.sizeKnown,
      createdAt: object.createdAt,
    }

    // Only a UUID first segment is known to be a note directory in this bucket.
    // Keep any other namespace untouched rather than assuming it is garbage.
    if (!UUID_PATTERN.test(documentId)) {
      deferredCount += 1
      continue
    }

    if (!documentIds.has(documentId)) {
      const recognizedLegacyLayout = segments.length === 1 ||
        (segments[0] === 'embedded-media' && segments.length === 2)
      if (recognizedLegacyLayout && isOlderThanGracePeriod(object.createdAt, now)) {
        candidates.push({ ...base, reason: 'missing-document' })
      } else {
        // Avoid racing an upload or a document deletion still propagating
        // across devices. Unknown folder layouts are always kept.
        deferredCount += 1
      }
      continue
    }

    if (segments.length === 1) {
      // Root-level files are the normal attachment panel's data. Empty or
      // incomplete size metadata cannot represent a valid app upload (0-byte
      // files are rejected before upload), but must still age through the
      // same grace period before they can be reviewed for removal.
      if (!object.sizeKnown || object.size <= 0) {
        if (isOlderThanGracePeriod(object.createdAt, now)) {
          candidates.push({ ...base, reason: 'missing-size-metadata' })
        } else {
          deferredCount += 1
        }
      }
      continue
    }

    if (segments[0] === 'embedded-media' && segments.length === 2) {
      if (embeddedReferences.has(object.path)) continue
      if (isOlderThanGracePeriod(object.createdAt, now)) {
        candidates.push({ ...base, reason: 'unreferenced-embedded-media' })
      } else {
        // Give autosave/offline drafts and cross-device edits time to settle.
        deferredCount += 1
      }
      continue
    }

    // Unknown nested layouts may belong to future features or legacy data.
    // They are never auto-classified for deletion.
    deferredCount += 1
  }

  return { scannedCount: objects.length, candidates, deferredCount }
}

async function loadUserDocuments(client: SupabaseClient, userId: string): Promise<GarbageStorageDocument[]> {
  const rows: GarbageStorageDocument[] = []
  for (let offset = 0; ; offset += DOCUMENT_PAGE_SIZE) {
    const { data, error } = await client
      .from('knowledge_documents')
      .select('id,content_json')
      .eq('user_id', userId)
      .order('id', { ascending: true })
      .range(offset, offset + DOCUMENT_PAGE_SIZE - 1)
    if (error) throw error
    const page = (data ?? []) as GarbageStorageDocument[]
    rows.push(...page)
    if (rows.length > MAX_DOCUMENTS) {
      throw new Error('笔记数量超过安全扫描上限，已中止清理。')
    }
    if (page.length < DOCUMENT_PAGE_SIZE) break
  }
  return rows
}

async function listUserStorageObjects(client: SupabaseClient, userId: string): Promise<GarbageStorageObjectInput[]> {
  const storage = client.storage.from(BUCKET)
  const result: GarbageStorageObjectInput[] = []
  const visited = new Set<string>()

  async function walk(directory: string): Promise<void> {
    if (visited.has(directory)) return
    visited.add(directory)
    for (let offset = 0; ; offset += STORAGE_PAGE_SIZE) {
      const { data, error } = await storage.list(directory, {
        limit: STORAGE_PAGE_SIZE,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      })
      if (error) throw error
      const entries = (data ?? []) as StorageEntry[]
      for (const entry of entries) {
        const path = directory + '/' + entry.name
        if (entry.id == null && entry.metadata == null) {
          await walk(path)
          continue
        }
        if (!isSafeUserStoragePath(path, userId)) continue
        const metadata = entry.metadata && typeof entry.metadata === 'object'
          ? entry.metadata as Record<string, unknown>
          : {}
        const rawSize = metadata.size
        const numericSize = Number(rawSize)
        const sizeKnown = rawSize !== undefined &&
          rawSize !== null &&
          rawSize !== '' &&
          Number.isFinite(numericSize) &&
          numericSize >= 0
        if (result.length >= MAX_STORAGE_OBJECTS) {
          throw new Error('附件对象数量超过安全扫描上限，已中止清理。')
        }
        result.push({
          path,
          name: entry.name,
          size: sizeKnown ? numericSize : 0,
          sizeKnown,
          createdAt: typeof entry.created_at === 'string' ? entry.created_at : null,
        })
      }
      if (entries.length < STORAGE_PAGE_SIZE) break
    }
  }

  await walk(userId)
  return result
}

export async function scanOrphanKnowledgeStorageObjects(
  client: SupabaseClient,
  userId: string,
): Promise<GarbageStorageScan> {
  if (!UUID_PATTERN.test(userId)) throw new Error('用户标识无效，已拒绝扫描附件。')
  const [documents, objects] = await Promise.all([
    loadUserDocuments(client, userId),
    listUserStorageObjects(client, userId),
  ])
  return findGarbageStorageObjects(userId, documents, objects)
}

/**
 * Re-scan immediately before deletion so a newly-saved document reference
 * cannot be removed from an older preview. Only fresh candidates are deleted.
 */
export async function removeScannedGarbageStorageObjects(
  client: SupabaseClient,
  userId: string,
  requestedPaths: string[],
): Promise<GarbageStorageObject[]> {
  const requested = new Set(requestedPaths.filter((path) => isSafeUserStoragePath(path, userId)))
  if (requested.size === 0) return []

  const scan = await scanOrphanKnowledgeStorageObjects(client, userId)
  const candidates = scan.candidates.filter((item) => requested.has(item.path))
  const storage = client.storage.from(BUCKET)
  for (let offset = 0; offset < candidates.length; offset += 100) {
    const paths = candidates.slice(offset, offset + 100).map((item) => item.path)
    const { error } = await storage.remove(paths)
    if (error) throw error
  }
  return candidates
}
