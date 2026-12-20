import type { TiptapDocument } from '../types'
import { awaitLocalDraftTransaction, LOCAL_DRAFT_LOCAL_DRAFT_STORE_NAME, openLocalDraftDatabase, readLocalDraftRequest } from './localDraftDatabase'

export type OfflineDraft = {
  key: string
  user_id: string
  document_id: string
  base_version: number
  title: string
  content_json: TiptapDocument
  tags: string[]
  saved_at: number
}

function keyFor(userId: string, documentId: string): string {
  return userId + ':' + documentId
}

export async function saveOfflineDraft(
  userId: string,
  documentId: string,
  baseVersion: number,
  title: string,
  contentJson: TiptapDocument,
  tags: string[],
): Promise<void> {
  const database = await openLocalDraftDatabase()
  const transaction = database.transaction(LOCAL_DRAFT_STORE_NAME, 'readwrite')
  const done = awaitLocalDraftTransaction(transaction)
  const record: OfflineDraft = {
    key: keyFor(userId, documentId),
    user_id: userId,
    document_id: documentId,
    base_version: baseVersion,
    title,
    content_json: contentJson,
    tags: [...tags],
    saved_at: Date.now(),
  }
  transaction.objectStore(LOCAL_DRAFT_STORE_NAME).put(record)
  await done
}

export async function readOfflineDraft(userId: string, documentId: string): Promise<OfflineDraft | null> {
  const database = await openLocalDraftDatabase()
  const transaction = database.transaction(LOCAL_DRAFT_STORE_NAME, 'readonly')
  const done = awaitLocalDraftTransaction(transaction)
  const request = transaction.objectStore(LOCAL_DRAFT_STORE_NAME).get(keyFor(userId, documentId)) as IDBRequest<OfflineDraft | undefined>
  const [record] = await Promise.all([
    readLocalDraftRequest(request, '读取本机草稿失败。'),
    done,
  ])
  return record ?? null
}

export async function deleteOfflineDraft(userId: string, documentId: string): Promise<void> {
  const database = await openLocalDraftDatabase()
  const transaction = database.transaction(LOCAL_DRAFT_STORE_NAME, 'readwrite')
  const done = awaitLocalDraftTransaction(transaction)
  transaction.objectStore(LOCAL_DRAFT_STORE_NAME).delete(keyFor(userId, documentId))
  await done
}

export async function deleteOfflineDraftIfMatches(
  userId: string,
  documentId: string,
  title: string,
  contentJson: TiptapDocument,
  tags: string[],
): Promise<boolean> {
  const database = await openLocalDraftDatabase()
  const transaction = database.transaction(LOCAL_DRAFT_STORE_NAME, 'readwrite')
  const done = awaitLocalDraftTransaction(transaction)
  const store = transaction.objectStore(LOCAL_DRAFT_STORE_NAME)
  const request = store.get(keyFor(userId, documentId)) as IDBRequest<OfflineDraft | undefined>
  const removed = await new Promise<boolean>((resolve, reject) => {
    request.onsuccess = () => {
      const current = request.result
      if (!current) {
        resolve(false)
        return
      }
      const matches = current.title === title &&
        JSON.stringify(current.content_json) === JSON.stringify(contentJson) &&
        JSON.stringify(current.tags) === JSON.stringify(tags)
      if (matches) store.delete(current.key)
      resolve(matches)
    }
    request.onerror = () => reject(request.error ?? new Error('检查本机草稿失败。'))
  })
  await done
  return removed
}
