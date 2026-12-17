export const STANDARD_UPLOAD_MAX_BYTES = 6 * 1024 * 1024
export const TUS_CHUNK_SIZE_BYTES = 6 * 1024 * 1024
export const TUS_RETRY_DELAYS_MS = [0, 3000, 5000, 10000, 20000] as const

export function shouldUseTusUpload(fileSize: number): boolean {
  return fileSize > STANDARD_UPLOAD_MAX_BYTES
}

export function isRetryableTusStatus(status: number | undefined): boolean {
  return status === undefined || status === 0 || status === 408 || status === 409 ||
    status === 423 || status === 429 || status >= 500
}

/** Uses Supabase's dedicated Storage hostname for hosted projects. */
export function getTusUploadEndpoint(supabaseUrl: string): string {
  const url = new URL(supabaseUrl)
  let hostname = url.hostname
  const suffix = '.supabase.co'
  if (hostname.endsWith(suffix) && hostname !== 'supabase.co' && !hostname.endsWith('.storage.supabase.co')) {
    hostname = hostname.slice(0, -suffix.length) + '.storage.supabase.co'
  }
  const port = url.port ? ':' + url.port : ''
  return url.protocol + '//' + hostname + port + '/storage/v1/upload/resumable'
}
