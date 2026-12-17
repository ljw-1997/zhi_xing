export const MAX_BACKUP_MANIFEST_BYTES = 2 * 1024 * 1024
export const BACKUP_ALLOWED_MIME_TYPES = new Set([
  'image/jpeg','image/png','image/webp','image/gif','image/avif','application/pdf',
  'text/plain','text/markdown','text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
])
export function isSafeRelativePath(path: string): boolean {
  if (!path || path.length > 512 || path.startsWith('/') || path.includes('\\') || /[\u0000-\u001f]/.test(path)) return false
  return path.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..')
}
export function isValidUncompressedSize(value: unknown, maximumBytes: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maximumBytes
}
export function remapEmbeddedMediaPaths(value: unknown, sourcePrefix: string, targetPrefix: string): { value: unknown; changed: boolean } {
  if (Array.isArray(value)) {
    let changed = false
    const next = value.map((item) => { const result = remapEmbeddedMediaPaths(item, sourcePrefix, targetPrefix); changed ||= result.changed; return result.value })
    return { value: next, changed }
  }
  if (!value || typeof value !== 'object') return { value, changed: false }
  const record = value as Record<string, unknown>
  const next: Record<string, unknown> = {}
  let changed = false
  for (const [key, item] of Object.entries(record)) {
    const result = remapEmbeddedMediaPaths(item, sourcePrefix, targetPrefix)
    next[key] = result.value
    changed ||= result.changed
  }
  if ((record.type === 'embeddedImage' || record.type === 'embeddedAttachment') && record.attrs &&
      typeof record.attrs === 'object' && !Array.isArray(record.attrs)) {
    const attrs = next.attrs as Record<string, unknown>
    const path = attrs.path
    if (typeof path === 'string' && path.startsWith(sourcePrefix)) {
      attrs.path = targetPrefix + path.slice(sourcePrefix.length)
      changed = true
    }
  }
  return { value: next, changed }
}
