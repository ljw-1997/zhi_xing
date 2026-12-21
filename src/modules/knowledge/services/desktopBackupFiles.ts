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

export async function createDesktopBackupSink(suggestedName: string): Promise<BackupArchiveSink | null> {
  if (typeof window === 'undefined') return null
  const invoke = (window as TauriWindow).__TAURI__?.core?.invoke
  if (typeof invoke !== 'function') {
    throw new Error('当前桌面运行环境未提供安全的备份保存接口。')
  }
  return createTauriBackupSinkWithInvoke(invoke, suggestedName)
}
