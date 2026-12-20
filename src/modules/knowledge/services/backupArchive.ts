import JSZip from 'jszip'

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

export type BackupArchiveInputFile = {
  path: string
  blob: Blob
}

type ZipDirectoryEntry = {
  nameBytes: Uint8Array
  crc32: number
  compressedSize: number
  uncompressedSize: number
  offset: number
  dosTime: number
  dosDate: number
}

const ZIP_UTF8_DATA_DESCRIPTOR_FLAGS = 0x0808
const ZIP_DEFLATE_METHOD = 8
const ZIP_DATA_DESCRIPTOR_SIGNATURE = 0x08074b50
const ZIP_LOCAL_FILE_SIGNATURE = 0x04034b50
const ZIP_CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50
const ZIP_END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50
const ZIP_CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index += 1) {
    let value = index
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1)
    }
    table[index] = value >>> 0
  }
  return table
})()

function updateCrc32(crc: number, bytes: Uint8Array): number {
  let value = crc
  for (const byte of bytes) value = ZIP_CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8)
  return value >>> 0
}

function dosTimestamp(date: Date): { time: number; day: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()))
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    day: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  }
}

function writeZipU16(view: DataView, offset: number, value: number): void {
  view.setUint16(offset, value & 0xffff, true)
}

function writeZipU32(view: DataView, offset: number, value: number): void {
  view.setUint32(offset, value >>> 0, true)
}

function createZipLocalHeader(
  nameBytes: Uint8Array,
  dosTime: number,
  dosDate: number,
): Uint8Array {
  const header = new Uint8Array(30 + nameBytes.byteLength)
  const view = new DataView(header.buffer)
  writeZipU32(view, 0, ZIP_LOCAL_FILE_SIGNATURE)
  writeZipU16(view, 4, 20)
  writeZipU16(view, 6, ZIP_UTF8_DATA_DESCRIPTOR_FLAGS)
  writeZipU16(view, 8, ZIP_DEFLATE_METHOD)
  writeZipU16(view, 10, dosTime)
  writeZipU16(view, 12, dosDate)
  // CRC and sizes are written in the trailing data descriptor.
  writeZipU32(view, 14, 0)
  writeZipU32(view, 18, 0)
  writeZipU32(view, 22, 0)
  writeZipU16(view, 26, nameBytes.byteLength)
  writeZipU16(view, 28, 0)
  header.set(nameBytes, 30)
  return header
}

function createZipDataDescriptor(entry: Pick<ZipDirectoryEntry, 'crc32' | 'compressedSize' | 'uncompressedSize'>): Uint8Array {
  const descriptor = new Uint8Array(16)
  const view = new DataView(descriptor.buffer)
  writeZipU32(view, 0, ZIP_DATA_DESCRIPTOR_SIGNATURE)
  writeZipU32(view, 4, entry.crc32)
  writeZipU32(view, 8, entry.compressedSize)
  writeZipU32(view, 12, entry.uncompressedSize)
  return descriptor
}

function createZipCentralDirectoryHeader(entry: ZipDirectoryEntry): Uint8Array {
  const header = new Uint8Array(46 + entry.nameBytes.byteLength)
  const view = new DataView(header.buffer)
  writeZipU32(view, 0, ZIP_CENTRAL_DIRECTORY_SIGNATURE)
  writeZipU16(view, 4, 20) // version made by: DOS
  writeZipU16(view, 6, 20)
  writeZipU16(view, 8, ZIP_UTF8_DATA_DESCRIPTOR_FLAGS)
  writeZipU16(view, 10, ZIP_DEFLATE_METHOD)
  writeZipU16(view, 12, entry.dosTime)
  writeZipU16(view, 14, entry.dosDate)
  writeZipU32(view, 16, entry.crc32)
  writeZipU32(view, 20, entry.compressedSize)
  writeZipU32(view, 24, entry.uncompressedSize)
  writeZipU16(view, 28, entry.nameBytes.byteLength)
  writeZipU16(view, 30, 0) // extra length
  writeZipU16(view, 32, 0) // comment length
  writeZipU16(view, 34, 0) // disk number
  writeZipU16(view, 36, 0) // internal attributes
  writeZipU32(view, 38, 0) // external attributes
  writeZipU32(view, 42, entry.offset)
  header.set(entry.nameBytes, 46)
  return header
}

function supportsRawDeflateStream(): boolean {
  if (typeof CompressionStream === 'undefined') return false
  try {
    new CompressionStream('deflate-raw')
    return true
  } catch {
    return false
  }
}

/**
 * Writes standard ZIP/Deflate entries one at a time. The source Blob is read
 * through its stream and compressed incrementally, so attachment bytes are
 * never collected in JSZip's archive object or duplicated as a full buffer.
 */
async function generateStreamingZipArchive(
  files: AsyncIterable<BackupArchiveInputFile>,
  sink?: BackupArchiveSink,
  maximumBytes = DEFAULT_MAX_BACKUP_ARCHIVE_BYTES,
): Promise<Blob | null> {
  const chunks: ArrayBuffer[] = []
  const directoryEntries: ZipDirectoryEntry[] = []
  let outputBytes = 0

  const write = async (chunk: Uint8Array): Promise<void> => {
    outputBytes += chunk.byteLength
    if (outputBytes > maximumBytes) throw new Error('ZIP 文件超过安全上限。')
    if (sink) {
      await sink.write(chunk)
      return
    }
    const copy = new Uint8Array(chunk.byteLength)
    copy.set(chunk)
    chunks.push(copy.buffer)
  }

  try {
    for await (const file of files) {
      if (!file.path || file.path.startsWith('/') || file.path.includes('\\')) {
        throw new Error('备份文件路径无效，已中止导出。')
      }
      if (directoryEntries.length >= 65535) throw new Error('ZIP 文件数量超过安全上限。')
      const nameBytes = new TextEncoder().encode(file.path)
      if (nameBytes.byteLength > 0xffff) throw new Error('ZIP 文件名过长。')
      if (file.blob.size > 0xffffffff) throw new Error('单个 ZIP 文件超出格式支持的大小。')

      const timestamp = dosTimestamp(new Date())
      const offset = outputBytes
      await write(createZipLocalHeader(nameBytes, timestamp.time, timestamp.day))

      let crc = 0xffffffff
      let uncompressedSize = 0
      let compressedSize = 0
      const compressor = new CompressionStream('deflate-raw')
      const sourceReader = file.blob.stream().getReader()
      const compressedReader = compressor.readable.getReader()
      const compressedWriter = compressor.writable.getWriter()
      const readSource = async () => {
        while (true) {
          const { done, value } = await sourceReader.read()
          if (done) break
          uncompressedSize += value.byteLength
          if (uncompressedSize > 0xffffffff) throw new Error('原始文件超出 ZIP 格式支持的大小。')
          crc = updateCrc32(crc, value)
          await compressedWriter.write(value)
        }
        await compressedWriter.close()
      }
      const writeCompressed = async () => {
        while (true) {
          const { done, value } = await compressedReader.read()
          if (done) break
          compressedSize += value.byteLength
          if (compressedSize > 0xffffffff) throw new Error('压缩文件超出 ZIP 格式支持的大小。')
          await write(value)
        }
      }
      try {
        await Promise.all([readSource(), writeCompressed()])
      } catch (error) {
        await Promise.allSettled([
          sourceReader.cancel(error),
          compressedWriter.abort(error),
          compressedReader.cancel(error),
        ])
        throw error
      } finally {
        sourceReader.releaseLock()
        compressedReader.releaseLock()
        compressedWriter.releaseLock()
      }
      if (uncompressedSize !== file.blob.size) {
        throw new Error('备份文件读取长度与对象大小不一致：' + file.path)
      }
      crc = (crc ^ 0xffffffff) >>> 0
      const entry: ZipDirectoryEntry = {
        nameBytes,
        crc32: crc,
        compressedSize,
        uncompressedSize,
        offset,
        dosTime: timestamp.time,
        dosDate: timestamp.day,
      }
      directoryEntries.push(entry)
      await write(createZipDataDescriptor(entry))
    }

    if (directoryEntries.length > 0xffff) throw new Error('ZIP 文件数量超过安全上限。')
    const centralDirectoryOffset = outputBytes
    for (const entry of directoryEntries) {
      await write(createZipCentralDirectoryHeader(entry))
    }
    const centralDirectorySize = outputBytes - centralDirectoryOffset
    if (centralDirectorySize > 0xffffffff || centralDirectoryOffset > 0xffffffff) {
      throw new Error('ZIP 中央目录超出格式支持的大小。')
    }
    const end = new Uint8Array(22)
    const endView = new DataView(end.buffer)
    writeZipU32(endView, 0, ZIP_END_OF_CENTRAL_DIRECTORY_SIGNATURE)
    writeZipU16(endView, 4, 0)
    writeZipU16(endView, 6, 0)
    writeZipU16(endView, 8, directoryEntries.length)
    writeZipU16(endView, 10, directoryEntries.length)
    writeZipU32(endView, 12, centralDirectorySize)
    writeZipU32(endView, 16, centralDirectoryOffset)
    writeZipU16(endView, 20, 0)
    await write(end)

    if (sink) {
      await sink.close()
      return null
    }
    return new Blob(chunks, { type: 'application/zip' })
  } catch (error) {
    if (sink) await sink.abort(error).catch(() => undefined)
    throw error
  }
}

/** Stream source files directly when native raw-DEFLATE compression is available. */
export async function createBackupArchive(
  files: AsyncIterable<BackupArchiveInputFile>,
  sink?: BackupArchiveSink,
  maximumBytes = DEFAULT_MAX_BACKUP_ARCHIVE_BYTES,
): Promise<Blob | null> {
  if (supportsRawDeflateStream()) {
    return generateStreamingZipArchive(files, sink, maximumBytes)
  }

  // Older browsers retain the previous ZIP implementation as a compatibility
  // fallback. It is intentionally isolated from the modern streaming path.
  const zip = new JSZip()
  for await (const file of files) zip.file(file.path, file.blob)
  return generateBackupArchive(zip, sink, maximumBytes)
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
