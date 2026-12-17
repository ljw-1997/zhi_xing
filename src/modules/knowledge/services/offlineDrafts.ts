import type { TiptapDocument } from '../types'

const DATABASE_NAME = 'zhi-xing-local'
const DATABASE_VERSION = 1
const STORE_NAME = 'offline-drafts'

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

let databasePromise: Promise<IDBDatabase> | null = null

function openDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('当前浏览器不支持 IndexedDB。'))
  }
  if (databasePromise) return databasePromise

  const openingPromise: Promise<IDBDatabase> = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: 'key' })
      }
    }
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => database.close()
      resolve(database)
    }
    request.onerror = () => reject(request.error ?? new Error('无法打开本机草稿数据库。'))
    request.onblocked = () => reject(new Error('本机草稿数据库正在被其他页面升级，请关闭重复的知行标签页后重试。'))
  })
  databasePromise = openingPromise
  void openingPromise.catch(() => {
    if (databasePromise === openingPromise) databasePromise = null
  })
  return openingPromise
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('本机草稿事务失败。'))
    transaction.onabort = () => reject(transaction.error ?? new Error('本机草稿事务已中止。'))
  })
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
  const database = await openDatabase()
  const transaction = database.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(transaction)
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
  transaction.objectStore(STORE_NAME).put(record)
  await done
}

export async function readOfflineDraft(userId: string, documentId: string): Promise<OfflineDraft | null> {
  const database = await openDatabase()
  const transaction = database.transaction(STORE_NAME, 'readonly')
  const done = transactionDone(transaction)
  const request = transaction.objectStore(STORE_NAME).get(keyFor(userId, documentId)) as IDBRequest<OfflineDraft | undefined>
  const record = await new Promise<OfflineDraft | null>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result ?? null)
    request.onerror = () => reject(request.error ?? new Error('读取本机草稿失败。'))
  })
  await done
  return record
}

export async function deleteOfflineDraft(userId: string, documentId: string): Promise<void> {
  const database = await openDatabase()
  const transaction = database.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(transaction)
  transaction.objectStore(STORE_NAME).delete(keyFor(userId, documentId))
  await done
}

export async function deleteOfflineDraftIfMatches(
  userId: string,
  documentId: string,
  title: string,
  contentJson: TiptapDocument,
  tags: string[],
): Promise<boolean> {
  const database = await openDatabase()
  const transaction = database.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(transaction)
  const store = transaction.objectStore(STORE_NAME)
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
