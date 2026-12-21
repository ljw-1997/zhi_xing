import type { BackupArchiveSink } from './backupArchive'

export type DesktopInvoke = (
  command: string,
  args?: Record<string, unknown>,
) => Promise<unknown>

type TauriWindow = Window & {
  __TAURI__?: {
    core?: {
      invoke?: DesktopInvoke
    }
  }
}

const MAX_NATIVE_CHUNK_BYTES = 512 * 1024
const MAX_NATIVE_BACKUP_BYTES = 300 * 1024 * 1024
const MAX_NATIVE_BASE64_CHUNK_LENGTH = Math.ceil(MAX_NATIVE_CHUNK_BYTES / 3) * 4

function encodeBase64(bytes: Uint8Array): string {
  const parts: string[] = []
  const segmentSize = 32 * 1024
  for (let offset = 0; offset < bytes.byteLength; offset += segmentSize) {
    parts.push(String.fromCharCode(...bytes.subarray(offset, offset + segmentSize)))
  }
  return btoa(parts.join(''))
}

export function isTauriDesktop(): boolean {
  if (typeof window === 'undefined') return false
  return typeof (window as TauriWindow).__TAURI__?.core?.invoke === 'function'
}

/**
 * Creates a streaming sink backed by narrow Rust commands. The frontend only
 * receives an opaque transfer token; it never receives or supplies a path.
 */
export async function createTauriBackupSinkWithInvoke(
  invoke: DesktopInvoke,
  suggestedName: string,
): Promise<BackupArchiveSink | null> {
  const result = await invoke('begin_backup_export', { suggestedName })
  if (result === null || result === undefined) return null
  if (typeof result !== 'string' || !result) {
    throw new Error('Windows 备份保存会话初始化失败。')
  }
  const token = result
  const bufferedChunks: Uint8Array[] = []
  let bufferedBytes = 0
  let closed = false

  async function flush(): Promise<void> {
    if (bufferedBytes === 0) return
    const batch = new Uint8Array(bufferedBytes)
    let offset = 0
    for (const chunk of bufferedChunks) {
      batch.set(chunk, offset)
      offset += chunk.byteLength
    }
    await invoke('write_backup_export_chunk', {
      token,
      chunkBase64: encodeBase64(batch),
    })
    bufferedChunks.length = 0
    bufferedBytes = 0
  }

  return {
    async write(chunk: Uint8Array): Promise<void> {
      if (closed) throw new Error('Windows 备份写入会话已结束。')
      let offset = 0
      while (offset < chunk.byteLength) {
        const count = Math.min(MAX_NATIVE_CHUNK_BYTES - bufferedBytes, chunk.byteLength - offset)
        bufferedChunks.push(chunk.slice(offset, offset + count))
        bufferedBytes += count
        offset += count
        if (bufferedBytes === MAX_NATIVE_CHUNK_BYTES) await flush()
      }
    },
    async close(): Promise<void> {
      if (closed) throw new Error('Windows 备份写入会话已结束。')
      await flush()
      await invoke('finish_backup_export', { token })
      closed = true
    },
    async abort(): Promise<void> {
      if (closed) return
      closed = true
      bufferedChunks.length = 0
      bufferedBytes = 0
      await invoke('abort_backup_export', { token })
    },
  }
}


function decodeBase64(value: string): Uint8Array {
  if (
    value.length === 0 ||
    value.length > MAX_NATIVE_BASE64_CHUNK_LENGTH ||
    value.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)
  ) {
    throw new Error('Windows 备份读取接口返回了无效数据块。')
  }
  let binary: string
  try {
    binary = atob(value)
  } catch {
    throw new Error('Windows 备份数据块解码失败。')
  }
  if (binary.length === 0 || binary.length > MAX_NATIVE_CHUNK_BYTES) {
    throw new Error('Windows 备份数据块超过安全上限。')
  }
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

/**
 * Opens a native file picker and reads the chosen archive through bounded
 * chunks. Only an opaque token and display name cross IPC; the selected path
 * stays inside Rust. The returned File is passed to the existing ZIP inspector.
 */
export async function chooseTauriBackupFileWithInvoke(
  invoke: DesktopInvoke,
): Promise<File | null> {
  const result = await invoke('begin_backup_import')
  if (result === null || result === undefined) return null
  if (!Array.isArray(result) || result.length !== 3) {
    throw new Error('Windows 备份读取会话初始化失败。')
  }

  const [tokenValue, fileNameValue, sizeValue] = result
  if (
    typeof tokenValue !== 'string' || !tokenValue ||
    typeof fileNameValue !== 'string' ||
    fileNameValue.length === 0 || fileNameValue.length > 255 ||
    fileNameValue.includes('/') || fileNameValue.includes('\\\\') ||
    /[\\u0000-\\u001f]/.test(fileNameValue) ||
    !fileNameValue.toLowerCase().endsWith('.zip') ||
    typeof sizeValue !== 'number' || !Number.isSafeInteger(sizeValue) ||
    sizeValue <= 0 || sizeValue > MAX_NATIVE_BACKUP_BYTES
  ) {
    throw new Error('所选备份文件信息无效或超过 300 MB 安全上限。')
  }

  const token = tokenValue
  const fileName = fileNameValue
  const expectedSize = sizeValue
  const parts: ArrayBuffer[] = []
  let totalBytes = 0
  let finished = false

  try {
    while (true) {
      const result = await invoke('read_backup_import_chunk', { token })
      if (result === null) break
      if (typeof result !== 'string') {
        throw new Error('Windows 备份读取接口返回了无效数据。')
      }
      const bytes = decodeBase64(result)
      totalBytes += bytes.byteLength
      if (totalBytes > expectedSize || totalBytes > MAX_NATIVE_BACKUP_BYTES) {
        throw new Error('所选备份文件在读取期间发生变化或超过 300 MB 安全上限。')
      }
      const buffer = new ArrayBuffer(bytes.byteLength)
      new Uint8Array(buffer).set(bytes)
      parts.push(buffer)
    }

    if (totalBytes !== expectedSize) {
      throw new Error('所选备份文件未能完整读取，可能已被截断或修改。')
    }

    const blob = new Blob(parts, { type: 'application/zip' })
    if (blob.size !== expectedSize) {
      throw new Error('所选备份文件读取长度与原文件大小不一致。')
    }
    const file = new File([blob], fileName, {
      type: 'application/zip',
      lastModified: Date.now(),
    })
    await invoke('finish_backup_import', { token })
    finished = true
    return file
  } catch (error) {
    await invoke('abort_backup_import', { token }).catch(() => undefined)
    throw error
  } finally {
    if (!finished) {
      // The abort above handles failures. The state remains open only when the
      // native dialog was cancelled before a token was created.
    }
  }
}

export async function chooseDesktopBackupFile(): Promise<File | null> {
  if (typeof window === 'undefined') return null
  const invoke = (window as TauriWindow).__TAURI__?.core?.invoke
  if (typeof invoke !== 'function') {
    throw new Error('当前桌面运行环境未提供安全的备份读取接口。')
  }
  return chooseTauriBackupFileWithInvoke(invoke)
}

export async function createDesktopBackupSink(suggestedName: string): Promise<BackupArchiveSink | null> {
  if (typeof window === 'undefined') return null
  const invoke = (window as TauriWindow).__TAURI__?.core?.invoke
  if (typeof invoke !== 'function') {
    throw new Error('当前桌面运行环境未提供安全的备份保存接口。')
  }
  return createTauriBackupSinkWithInvoke(invoke, suggestedName)
}
