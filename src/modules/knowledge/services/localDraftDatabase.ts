const DATABASE_NAME = 'zhi-xing-local'
const DATABASE_VERSION = 1
export const LOCAL_DRAFT_STORE_NAME = 'offline-drafts'

let databasePromise: Promise<IDBDatabase> | null = null

export function openLocalDraftDatabase(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('当前浏览器不支持 IndexedDB。'))
  }
  if (databasePromise) return databasePromise

  let openingPromise: Promise<IDBDatabase>
  openingPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(LOCAL_DRAFT_STORE_NAME)) {
        database.createObjectStore(LOCAL_DRAFT_STORE_NAME, { keyPath: 'key' })
      }
    }
    request.onsuccess = () => {
      const database = request.result
      database.onversionchange = () => {
        database.close()
        if (databasePromise === openingPromise) databasePromise = null
      }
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

export function awaitLocalDraftTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('本机草稿事务失败。'))
    transaction.onabort = () => reject(transaction.error ?? new Error('本机草稿事务已中止。'))
  })
}

export function readLocalDraftRequest<T>(request: IDBRequest<T>, errorMessage: string): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error(errorMessage))
  })
}
