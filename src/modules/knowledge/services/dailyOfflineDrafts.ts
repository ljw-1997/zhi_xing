const DATABASE_NAME = 'zhi-xing-local'
const DATABASE_VERSION = 1
const STORE_NAME = 'offline-drafts'

export type DailyOfflineDraft = {
  key: string
  kind: 'daily-record'
  user_id: string
  record_date: string
  base_version: number
  content: string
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
    request.onblocked = () => reject(new Error('本机草稿数据库正在升级，请关闭重复的知行标签页后重试。'))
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

function keyFor(userId: string, recordDate: string): string {
  return userId + ':daily:' + recordDate
}

export async function saveDailyOfflineDraft(
  userId: string,
  recordDate: string,
  baseVersion: number,
  content: string,
): Promise<void> {
  const database = await openDatabase()
  const transaction = database.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(transaction)
  const draft: DailyOfflineDraft = {
    key: keyFor(userId, recordDate),
    kind: 'daily-record',
    user_id: userId,
    record_date: recordDate,
    base_version: baseVersion,
    content,
    saved_at: Date.now(),
  }
  transaction.objectStore(STORE_NAME).put(draft)
  await done
}

export async function readDailyOfflineDraft(
  userId: string,
  recordDate: string,
): Promise<DailyOfflineDraft | null> {
  const database = await openDatabase()
  const transaction = database.transaction(STORE_NAME, 'readonly')
  const done = transactionDone(transaction)
  const request = transaction.objectStore(STORE_NAME).get(keyFor(userId, recordDate)) as IDBRequest<DailyOfflineDraft | undefined>
  const draft = await new Promise<DailyOfflineDraft | null>((resolve, reject) => {
    request.onsuccess = () => {
      const value = request.result
      resolve(value?.kind === 'daily-record' ? value : null)
    }
    request.onerror = () => reject(request.error ?? new Error('读取日常记录本机草稿失败。'))
  })
  await done
  return draft
}

export async function deleteDailyOfflineDraft(userId: string, recordDate: string): Promise<void> {
  const database = await openDatabase()
  const transaction = database.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(transaction)
  transaction.objectStore(STORE_NAME).delete(keyFor(userId, recordDate))
  await done
}

export async function deleteDailyOfflineDraftIfMatches(
  userId: string,
  recordDate: string,
  content: string,
  baseVersion: number,
): Promise<boolean> {
  const database = await openDatabase()
  const transaction = database.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(transaction)
  const store = transaction.objectStore(STORE_NAME)
  const request = store.get(keyFor(userId, recordDate)) as IDBRequest<DailyOfflineDraft | undefined>
  const removed = await new Promise<boolean>((resolve, reject) => {
    request.onsuccess = () => {
      const current = request.result
      const matches = current?.kind === 'daily-record' &&
        current.content === content &&
        current.base_version === baseVersion
      if (matches && current) store.delete(current.key)
      resolve(Boolean(matches))
    }
    request.onerror = () => reject(request.error ?? new Error('检查日常记录本机草稿失败。'))
  })
  await done
  return removed
}

export async function clearDailyOfflineDrafts(userId: string): Promise<void> {
  const database = await openDatabase()
  const transaction = database.transaction(STORE_NAME, 'readwrite')
  const done = transactionDone(transaction)
  const store = transaction.objectStore(STORE_NAME)
  const prefix = userId + ':daily:'
  await new Promise<void>((resolve, reject) => {
    const request = store.openCursor()
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) {
        resolve()
        return
      }
      const record = cursor.value as Partial<DailyOfflineDraft>
      if (typeof record.key === 'string' && record.key.startsWith(prefix)) cursor.delete()
      cursor.continue()
    }
    request.onerror = () => reject(request.error ?? new Error('清理日常记录本机草稿失败。'))
  })
  await done
}
