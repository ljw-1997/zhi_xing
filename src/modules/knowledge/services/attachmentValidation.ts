export const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif',
  'application/pdf', 'application/zip', 'text/plain', 'text/markdown', 'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
])

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  gif: 'image/gif', avif: 'image/avif', pdf: 'application/pdf', zip: 'application/zip',
  txt: 'text/plain', md: 'text/markdown', csv: 'text/csv',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

export function normalizeAttachmentFileName(value: string): string {
  return value.replace(/[\\/]/g, '_').replace(/[\u0000-\u001f\u007f]/g, '')
    .trim().slice(-120) || 'attachment'
}

export function getAttachmentMimeTypeByName(fileName: string): string | undefined {
  const extension = fileName.split('.').pop()?.toLowerCase() ?? ''
  return MIME_BY_EXTENSION[extension]
}

/** Resolve browser MIME variants to the canonical MIME accepted by the bucket. */
export function resolveAttachmentContentType(fileName: string, browserMimeType = ''): string {
  const supplied = browserMimeType.trim().toLowerCase().split(';', 1)[0]
  const inferred = getAttachmentMimeTypeByName(fileName)

  if (inferred) {
    if (!supplied || supplied === 'application/octet-stream' || !ALLOWED_ATTACHMENT_MIME_TYPES.has(supplied)) {
      return inferred
    }
    if (supplied !== inferred) {
      throw new Error('文件扩展名与浏览器识别的文件类型不一致，请检查文件后重试。')
    }
    return inferred
  }

  if (ALLOWED_ATTACHMENT_MIME_TYPES.has(supplied)) return supplied
  throw new Error('不支持此文件类型。可上传图片、PDF、ZIP、TXT、Markdown、CSV、DOCX、XLSX 或 PPTX。')
}

/**
 * Storage paths use an ASCII-only filename suffix. The original filename is
 * encoded as URL-safe base64 so Chinese text and punctuation remain intact
 * for display/download without entering the Storage object key.
 */
export function encodeStorageFileName(value: string): string {
  const displayName = normalizeAttachmentFileName(value)
  const bytes = new TextEncoder().encode(Array.from(displayName).slice(-120).join(''))
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  const encoded = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
  return 'n-' + encoded
}

/** Decode current safe keys; fall back to legacy timestamp/UUID filenames. */
export function getStoredAttachmentDisplayName(storageLeafName: string): string {
  const marker = storageLeafName.indexOf('-n-')
  if (marker >= 0) {
    try {
      const encoded = storageLeafName.slice(marker + 3).replace(/-/g, '+').replace(/_/g, '/')
      const padded = encoded + '='.repeat((4 - encoded.length % 4) % 4)
      const binary = atob(padded)
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
      const decoded = new TextDecoder().decode(bytes)
      if (decoded) return decoded
    } catch {
      // Fall through to legacy filename parsing.
    }
  }
  return storageLeafName.replace(/^\d+-[0-9a-f-]+-/i, '')
}
