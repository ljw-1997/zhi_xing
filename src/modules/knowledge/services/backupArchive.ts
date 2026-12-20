import type JSZip from 'jszip'

export const DEFAULT_MAX_BACKUP_ARCHIVE_BYTES = 300 * 1024 * 1024

export type BackupArchiveSink = {
  write: (chunk: Uint8Array) => Promise<void>
  close: () => Promise<void>
  abort: (reason?: unknown) => Promise<void>
}

export type BackupArchiveAttachment = {
  archivePath: string
  relativePath: string
  sizeBytes: number
  sha256: string
  contentType: string
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function sha256Blob(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return bytesToHex(new Uint8Array(digest))
}

export async function verifyBackupAttachmentBlob(
  blob: Blob,
  expected: Pick<BackupArchiveAttachment, 'relativePath' | 'sizeBytes' | 'sha256'>,
): Promise<void> {
  if (blob.size !== expected.sizeBytes || await sha256Blob(blob) !== expected.sha256.toLowerCase()) {
    throw new Error('附件校验失败：' + expected.relativePath + '。备份可能损坏或已被修改。')
  }
}

async function sha256Bytes(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes.slice().buffer as ArrayBuffer)
  return bytesToHex(new Uint8Array(digest))
}

export async function createBackupAttachmentDescriptor(
  blob: Blob,
  descriptor: BackupArchiveAttachment,
): Promise<BackupArchiveAttachment> {
  await verifyBackupAttachmentBlob(blob, descriptor)
  return { ...descriptor, sha256: descriptor.sha256.toLowerCase() }
}

/** Extract only the requested attachment and re-check it immediately before upload. */
export async function readBackupArchiveAttachment(
  zip: JSZip,
  attachment: BackupArchiveAttachment,
): Promise<Blob> {
  const entry = zip.file(attachment.archivePath)
  if (!entry) throw new Error('备份附件缺失：' + attachment.relativePath)
  let bytes: Uint8Array
  try { bytes = await entry.async('uint8array') }
  catch { throw new Error('备份附件无法解压：' + attachment.relativePath) }
  if (bytes.byteLength !== attachment.sizeBytes ||
      await sha256Bytes(bytes) !== attachment.sha256.toLowerCase()) {
    throw new Error('附件校验失败：' + attachment.relativePath + '。备份可能损坏或已被修改。')
  }
  const attachmentBytes = new Uint8Array(bytes.byteLength)
  attachmentBytes.set(bytes)
  return new Blob([attachmentBytes.buffer], { type: attachment.contentType })
}

/**
 * JSZip's generateAsync accumulates the complete output in memory. This path
 * consumes its StreamHelper through a backpressure-aware ReadableStream so
 * capable browsers can write ZIP chunks straight to disk. The Blob fallback
 * still collects chunks, but avoids JSZip's second full-result accumulation.
 */
export async function generateBackupArchive(
  zip: JSZip,
  sink?: BackupArchiveSink,
  maximumBytes = DEFAULT_MAX_BACKUP_ARCHIVE_BYTES,
): Promise<Blob | null> {
  let outputBytes = 0
  const helper = zip.generateInternalStream({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    // Keep standard ZIP entries (no data descriptors) for broad compatibility.
    // JSZip buffers only the current file while output itself is streamed.
    streamFiles: false,
  })

  let cancelled = false
  const readable = new ReadableStream<Uint8Array>({
    start(controller) {
      helper
        .on('data', (chunk) => {
          if (cancelled) return
          helper.pause()
          controller.enqueue(chunk)
        })
        .on('error', (error) => {
          if (!cancelled) controller.error(error)
        })
        .on('end', () => {
          if (!cancelled) controller.close()
        })
      helper.resume()
    },
    pull() {
      if (!cancelled) helper.resume()
    },
    cancel() {
      cancelled = true
      helper.pause()
    },
  })

  if (sink) {
    let sinkClosedOrAborted = false
    const writable = new WritableStream<Uint8Array>({
      async write(chunk) {
        outputBytes += chunk.byteLength
        if (outputBytes > maximumBytes) {
          throw new Error('ZIP 文件超过安全上限。')
        }
        await sink.write(chunk)
      },
      async close() {
        sinkClosedOrAborted = true
        await sink.close()
      },
      async abort(reason) {
        sinkClosedOrAborted = true
        await sink.abort(reason)
      },
    })
    try {
      await readable.pipeTo(writable)
    } catch (error) {
      if (!sinkClosedOrAborted) {
        sinkClosedOrAborted = true
        await sink.abort(error).catch(() => undefined)
      }
      throw error
    }
    return null
  }

  const chunks: ArrayBuffer[] = []
  const reader = readable.getReader()
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      outputBytes += value.byteLength
      if (outputBytes > maximumBytes) {
        await reader.cancel('ZIP archive size limit exceeded')
        throw new Error('ZIP 文件超过安全上限。')
      }
      const chunkCopy = new Uint8Array(value.byteLength)
      chunkCopy.set(value)
      chunks.push(chunkCopy.buffer)
    }
  } finally {
    reader.releaseLock()
  }
  return new Blob(chunks, { type: 'application/zip' })
}
