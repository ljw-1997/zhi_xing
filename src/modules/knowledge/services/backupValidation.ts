export const MAX_BACKUP_MANIFEST_BYTES = 2 * 1024 * 1024
import { ALLOWED_ATTACHMENT_MIME_TYPES } from './attachmentValidation.ts'

export const BACKUP_ALLOWED_MIME_TYPES = ALLOWED_ATTACHMENT_MIME_TYPES
export function isSafeRelativePath(path: string): boolean {
  if (!path || path.length > 512 || path.startsWith('/') || path.includes('\\') || /[\u0000-\u001f]/.test(path)) return false
  return path.split('/').every((part) => part.length > 0 && part !== '.' && part !== '..')
}
export function isValidUncompressedSize(value: unknown, maximumBytes: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= maximumBytes
}
