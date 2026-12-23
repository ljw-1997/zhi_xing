import type { SupabaseClient } from '@supabase/supabase-js'
import { isSafeRelativePath } from './backupValidation.ts'

export type BackupStorageRecoveryStatus = 'uploading' | 'committing' | 'committed' | 'cleanup-only'

export type BackupStorageRecoveryFile = {
  relativePath: string
  sizeBytes: number
  sha256?: string
}

export type BackupStorageRecovery = {
  version: 1
  userId: string
  stagePrefix: string
  files: BackupStorageRecoveryFile[]
  originalPaths: string[]
  status: BackupStorageRecoveryStatus
  createdAt: number
}

const RECOVERY_KEY_PREFIX = 'zhi-xing:backup-storage-recovery:v1:'
const MAX_RECOVERY_FILES = 10000
const MAX_ORIGINAL_PATHS = 10000
const RECOVERY_COLUMNS = 'user_id,stage_prefix,files,original_paths,status,created_at'

function isUserOwnedPath(path: unknown, userId: string): path is string {
  if (typeof path !== 'string' || !path.startsWith(userId + '/')) return false
  const relative = path.slice(userId.length + 1)
  return isSafeRelativePath(relative)
}

export function isBackupStorageRecovery(
  value: unknown,
  expectedUserId: string,
): value is BackupStorageRecovery {
  if (!value || typeof value !== 'object') return false
  const recovery = value as Partial<BackupStorageRecovery>
  if (
    recovery.version !== 1 ||
    recovery.userId !== expectedUserId ||
    typeof recovery.stagePrefix !== 'string' ||
    !recovery.stagePrefix.startsWith(expectedUserId + '/.zhi-xing-stage-') ||
    !/^[0-9a-f-]{36}$/i.test(recovery.stagePrefix.slice((expectedUserId + '/.zhi-xing-stage-').length)) ||
    !['uploading', 'committing', 'committed', 'cleanup-only'].includes(String(recovery.status)) ||
    !Number.isSafeInteger(recovery.createdAt) ||
    !Array.isArray(recovery.files) ||
    recovery.files.length > MAX_RECOVERY_FILES ||
    !Array.isArray(recovery.originalPaths) ||
    recovery.originalPaths.length > MAX_ORIGINAL_PATHS
  ) return false

  const relativePaths = new Set<string>()
  for (const file of recovery.files) {
    if (
      !file ||
      typeof file !== 'object' ||
      typeof file.relativePath !== 'string' ||
      !isSafeRelativePath(file.relativePath) ||
      !Number.isSafeInteger(file.sizeBytes) ||
      file.sizeBytes <= 0 ||
      (file.sha256 !== undefined && (typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(file.sha256))) ||
      relativePaths.has(file.relativePath)
    ) return false
    relativePaths.add(file.relativePath)
  }

  const originalPaths = new Set<string>()
  for (const path of recovery.originalPaths) {
    if (
      !isUserOwnedPath(path, expectedUserId) ||
      path.startsWith(recovery.stagePrefix + '/') ||
      path.slice(expectedUserId.length + 1).startsWith('.zhi-xing-stage-') ||
      originalPaths.has(path)
    ) return false
    originalPaths.add(path)
  }

  return true
}

export function parseBackupStorageRecovery(
  serialized: string | null,
  userId: string,
): BackupStorageRecovery | null {
  if (!serialized) return null
  let value: unknown
  try {
    value = JSON.parse(serialized)
  } catch {
    throw new Error('本机备份恢复任务记录已损坏。为避免误删附件，系统不会自动清理暂存文件。')
  }
  if (!isBackupStorageRecovery(value, userId)) {
    throw new Error('本机备份恢复任务记录无效或不属于当前账号。为避免误删附件，系统不会自动清理暂存文件。')
  }
  return value
}

export function backupStorageRecoveryKey(userId: string): string {
  return RECOVERY_KEY_PREFIX + userId
}

/** Read the local compatibility cache; the remote row is the authoritative journal. */
export function readCachedBackupStorageRecovery(userId: string): BackupStorageRecovery | null {
  if (typeof localStorage === 'undefined') return null
  return parseBackupStorageRecovery(localStorage.getItem(backupStorageRecoveryKey(userId)), userId)
}

function cacheBackupStorageRecovery(recovery: BackupStorageRecovery | null, userId: string): void {
  if (typeof localStorage === 'undefined') return
  try {
    if (recovery) localStorage.setItem(backupStorageRecoveryKey(userId), JSON.stringify(recovery))
    else localStorage.removeItem(backupStorageRecoveryKey(userId))
  } catch {
    // The cloud journal is authoritative; the local cache is only a fast hint.
  }
}

function parseRemoteBackupStorageRecovery(
  row: {
    user_id: string
    stage_prefix: string
    files: BackupStorageRecoveryFile[]
    original_paths: string[]
    status: BackupStorageRecoveryStatus
    created_at: string
  },
  userId: string,
): BackupStorageRecovery {
  const recovery: BackupStorageRecovery = {
    version: 1,
    userId: row.user_id,
    stagePrefix: row.stage_prefix,
    files: row.files,
    originalPaths: row.original_paths,
    status: row.status,
    createdAt: Date.parse(row.created_at),
  }
  if (!isBackupStorageRecovery(recovery, userId)) {
    throw new Error('云端附件恢复任务记录无效或不属于当前账号。为避免误删附件，系统不会自动清理暂存文件。')
  }
  return recovery
}

export async function readBackupStorageRecovery(
  client: SupabaseClient,
  userId: string,
): Promise<BackupStorageRecovery | null> {
  const { data, error } = await client
    .from('backup_restore_jobs')
    .select(RECOVERY_COLUMNS)
    .eq('user_id', userId)
    .maybeSingle()
  if (error) {
    throw new Error('无法读取云端附件恢复任务：' + error.message)
  }

  if (!data) {
    const cached = readCachedBackupStorageRecovery(userId)
    if (!cached) return null
    // Migrate old device-local journals with INSERT so a concurrent new task
    // cannot be overwritten by an upsert from a second device.
    try {
      await createBackupStorageRecovery(client, cached)
      return cached
    } catch (migrationError) {
      const latest = await client
        .from('backup_restore_jobs')
        .select(RECOVERY_COLUMNS)
        .eq('user_id', userId)
        .maybeSingle()
      if (latest.error) throw migrationError
      if (!latest.data) throw migrationError
      const recovery = parseRemoteBackupStorageRecovery(
        latest.data as Parameters<typeof parseRemoteBackupStorageRecovery>[0],
        userId,
      )
      cacheBackupStorageRecovery(recovery, userId)
      return recovery
    }
  }

  const recovery = parseRemoteBackupStorageRecovery(
    data as Parameters<typeof parseRemoteBackupStorageRecovery>[0],
    userId,
  )
  cacheBackupStorageRecovery(recovery, userId)
  return recovery
}

export async function createBackupStorageRecovery(
  client: SupabaseClient,
  recovery: BackupStorageRecovery,
): Promise<void> {
  if (!isBackupStorageRecovery(recovery, recovery.userId)) {
    throw new Error('备份附件恢复任务记录无效，已中止以保护现有数据。')
  }
  const { error } = await client.from('backup_restore_jobs').insert({
    user_id: recovery.userId,
    stage_prefix: recovery.stagePrefix,
    files: recovery.files,
    original_paths: recovery.originalPaths,
    status: recovery.status,
    created_at: new Date(recovery.createdAt).toISOString(),
  })
  if (error?.code === '23505') {
    throw new Error('该账号已有一项备份恢复任务，可能正在另一台设备上运行。请先检查并处理现有任务。')
  }
  if (error) {
    throw new Error('无法在云端创建附件恢复任务：' + error.message)
  }
  cacheBackupStorageRecovery(recovery, recovery.userId)
}

export async function writeBackupStorageRecovery(
  client: SupabaseClient,
  recovery: BackupStorageRecovery,
): Promise<void> {
  if (!isBackupStorageRecovery(recovery, recovery.userId)) {
    throw new Error('备份附件恢复任务记录无效，已中止以保护现有数据。')
  }
  const { error } = await client.from('backup_restore_jobs').upsert({
    user_id: recovery.userId,
    stage_prefix: recovery.stagePrefix,
    files: recovery.files,
    original_paths: recovery.originalPaths,
    status: recovery.status,
    created_at: new Date(recovery.createdAt).toISOString(),
  }, { onConflict: 'user_id' })
  if (error) {
    throw new Error('无法将附件恢复任务保存到云端：' + error.message)
  }
  cacheBackupStorageRecovery(recovery, recovery.userId)
}

export async function clearBackupStorageRecovery(
  client: SupabaseClient,
  userId: string,
): Promise<void> {
  const { error } = await client.from('backup_restore_jobs').delete().eq('user_id', userId)
  if (error) {
    throw new Error('附件已处理，但无法清除云端恢复任务记录：' + error.message)
  }
  cacheBackupStorageRecovery(null, userId)
}
