import { awaitLocalDraftTransaction, LOCAL_DRAFT_LOCAL_DRAFT_STORE_NAME, openLocalDraftDatabase, readLocalDraftRequest } from './localDraftDatabase'

export type DailyOfflineDraft = {
  key: string
  kind: 'daily-record'
  user_id: string
  record_date: string
  base_version: number
  content: string
  saved_at: number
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
  const database = await openLocalDraftDatabase()
  const transaction = database.transaction(LOCAL_DRAFT_STORE_NAME, 'readwrite')
  const done = awaitLocalDraftTransaction(transaction)
  const draft: DailyOfflineDraft = {
    key: keyFor(userId, recordDate),
    kind: 'daily-record',
    user_id: userId,
    record_date: recordDate,
    base_version: baseVersion,
    content,
    saved_at: Date.now(),
  }
  transaction.objectStore(LOCAL_DRAFT_STORE_NAME).put(draft)
  await done
}

export async function readDailyOfflineDraft(
  userId: string,
  recordDate: string,
): Promise<DailyOfflineDraft | null> {
  const database = await openLocalDraftDatabase()
  const transaction = database.transaction(LOCAL_DRAFT_STORE_NAME, 'readonly')
  const done = awaitLocalDraftTransaction(transaction)
  const request = transaction.objectStore(LOCAL_DRAFT_STORE_NAME).get(keyFor(userId, recordDate)) as IDBRequest<DailyOfflineDraft | undefined>
  const [draft] = await Promise.all([
    readLocalDraftRequest(request, '读取日常记录本机草稿失败。'),
    done,
  ])
  return draft?.kind === 'daily-record' ? draft : null
}

export async function deleteDailyOfflineDraft(userId: string, recordDate: string): Promise<void> {
  const database = await openLocalDraftDatabase()
  const transaction = database.transaction(LOCAL_DRAFT_STORE_NAME, 'readwrite')
  const done = awaitLocalDraftTransaction(transaction)
  transaction.objectStore(LOCAL_DRAFT_STORE_NAME).delete(keyFor(userId, recordDate))
  await done
}

export async function deleteDailyOfflineDraftIfMatches(
  userId: string,
  recordDate: string,
  content: string,
  baseVersion: number,
): Promise<boolean> {
  const database = await openLocalDraftDatabase()
  const transaction = database.transaction(LOCAL_DRAFT_STORE_NAME, 'readwrite')
  const done = awaitLocalDraftTransaction(transaction)
  const store = transaction.objectStore(LOCAL_DRAFT_STORE_NAME)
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
  const database = await openLocalDraftDatabase()
  const transaction = database.transaction(LOCAL_DRAFT_STORE_NAME, 'readwrite')
  const done = awaitLocalDraftTransaction(transaction)
  const store = transaction.objectStore(LOCAL_DRAFT_STORE_NAME)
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
