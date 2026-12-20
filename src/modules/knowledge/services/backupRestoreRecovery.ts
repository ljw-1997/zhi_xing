import { isSafeRelativePath } from './backupValidation.ts'

export type BackupStorageRecoveryStatus = 'committing' | 'committed' | 'cleanup-only'

export type BackupStorageRecoveryFile = {
  relativePath: string
  sizeBytes: number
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
    !['committing', 'committed', 'cleanup-only'].includes(String(recovery.status)) ||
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

export function readBackupStorageRecovery(userId: string): BackupStorageRecovery | null {
  if (typeof localStorage === 'undefined') {
    throw new Error('当前浏览器无法访问本机存储，不能安全检查待完成的附件恢复任务。')
  }
  return parseBackupStorageRecovery(localStorage.getItem(backupStorageRecoveryKey(userId)), userId)
}

export function writeBackupStorageRecovery(recovery: BackupStorageRecovery): void {
  if (!isBackupStorageRecovery(recovery, recovery.userId)) {
    throw new Error('备份附件恢复任务记录无效，已中止以保护现有数据。')
  }
  if (typeof localStorage === 'undefined') {
    throw new Error('当前浏览器无法访问本机存储，已中止恢复以避免产生无法重试的暂存附件。')
  }
  try {
    localStorage.setItem(backupStorageRecoveryKey(recovery.userId), JSON.stringify(recovery))
  } catch {
    throw new Error('无法保存本机附件恢复任务记录（可能是浏览器存储空间不足）。恢复尚未替换数据库，请检查浏览器存储后重试。')
  }
}

export function clearBackupStorageRecovery(userId: string): void {
  if (typeof localStorage === 'undefined') {
    throw new Error('附件已处理，但浏览器无法清除本机恢复任务记录。')
  }
  localStorage.removeItem(backupStorageRecoveryKey(userId))
}
