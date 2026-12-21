import { Upload as TusUpload, type PreviousUpload } from 'tus-js-client'
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabasePublishableKey, supabaseUrl } from '../../../lib/supabase.ts'
import {
  getTusUploadEndpoint, isRetryableTusStatus, shouldUseTusUpload,
  TUS_CHUNK_SIZE_BYTES, TUS_RETRY_DELAYS_MS,
} from './storageUploadPolicy.ts'

export type StorageUploadStage = 'uploading' | 'resuming' | 'retrying'
export type StorageUploadProgress = {
  uploadedBytes: number
  totalBytes: number
  percent: number
  stage: StorageUploadStage
}

export type StorageUploadOptions = {
  contentType: string
  /** User/document-scoped folder. Keeps resumable fingerprints isolated. */
  scopePrefix: string
  /** The original file name (or backup-relative file path) used in the fingerprint. */
  fileName: string
  cacheControl?: string
  upsert?: boolean
  onProgress?: (progress: StorageUploadProgress) => void
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
}

async function createFingerprint(
  bucketName: string,
  scopePrefix: string,
  fileName: string,
  fileSize: number,
  fileType: string,
  lastModified: number,
): Promise<string> {
  const identity = JSON.stringify({
    version: 1, bucketName, scopePrefix, fileName, fileSize, fileType, lastModified,
  })
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity))
  return 'zhi-xing-tus-v1:' + toHex(new Uint8Array(digest))
}

function responseStatus(error: Error): number | undefined {
  const response = (error as Error & { originalResponse?: { getStatus?: () => number } }).originalResponse
  return response?.getStatus?.()
}

/**
 * Uploads small files through supabase-js and large files with TUS.
 * TUS uses a 6 MiB chunk size, scoped browser fingerprint storage, server-acknowledged
 * progress, and retry delays. Previous upload URLs are only resumed inside the same
 * user's bucket folder, so a file selected in another note cannot reuse that session.
 */
export async function uploadStorageObject(
  client: SupabaseClient,
  bucketName: string,
  requestedPath: string,
  file: Blob,
  options: StorageUploadOptions,
): Promise<string> {
  const cacheControl = options.cacheControl ?? '3600'
  const upsert = options.upsert ?? false
  const report = (uploadedBytes: number, stage: StorageUploadStage) => {
    const totalBytes = file.size
    options.onProgress?.({
      uploadedBytes: Math.min(totalBytes, Math.max(0, uploadedBytes)),
      totalBytes,
      percent: totalBytes > 0 ? Math.min(100, Math.round(uploadedBytes / totalBytes * 100)) : 100,
      stage,
    })
  }

  if (!shouldUseTusUpload(file.size)) {
    report(0, 'uploading')
    const { error } = await client.storage.from(bucketName).upload(requestedPath, file, {
      cacheControl, contentType: options.contentType, upsert,
    })
    if (error) throw error
    report(file.size, 'uploading')
    return requestedPath
  }

  const { data: { session }, error: sessionError } = await client.auth.getSession()
  if (sessionError) throw sessionError
  if (!session?.access_token) throw new Error('登录状态已失效，请重新登录后上传附件。')

  const storageUrl = supabaseUrl
  const publishableKey = supabasePublishableKey
  if (!storageUrl || !publishableKey) {
    throw new Error('Supabase 上传配置不可用，请刷新页面后重试。')
  }

  const fileLike = file as Blob & { lastModified?: number }
  const fingerprint = () => createFingerprint(
    bucketName,
    options.scopePrefix,
    options.fileName,
    file.size,
    file.type || options.contentType,
    Number(fileLike.lastModified ?? 0),
  )

  return await new Promise<string>((resolve, reject) => {
    let activePath = requestedPath
    let resumedUpload: PreviousUpload | null = null
    let latestUploadedBytes = 0

    const upload = new TusUpload(file, {
      endpoint: getTusUploadEndpoint(storageUrl),
      retryDelays: [...TUS_RETRY_DELAYS_MS],
      chunkSize: TUS_CHUNK_SIZE_BYTES,
      headers: {
        authorization: 'Bearer ' + session.access_token,
        apikey: publishableKey,
        ...(upsert ? { 'x-upsert': 'true' } : {}),
      },
      metadata: {
        bucketName,
        objectName: requestedPath,
        contentType: options.contentType,
        cacheControl,
      },
      uploadDataDuringCreation: true,
      storeFingerprintForResuming: true,
      removeFingerprintOnSuccess: true,
      fingerprint,
      onProgress: (uploadedBytes) => {
        latestUploadedBytes = uploadedBytes
        report(uploadedBytes, 'uploading')
      },
      onShouldRetry: (error, retryAttempt) => {
        const status = responseStatus(error)
        const retry = isRetryableTusStatus(status) && retryAttempt < TUS_RETRY_DELAYS_MS.length
        if (retry) report(latestUploadedBytes, 'retrying')
        return retry
      },
      onError: (error) => {
        const status = responseStatus(error)
        // A 24-hour TUS upload URL may have expired. Remove its local fingerprint
        // so a later user retry starts a fresh session instead of replaying a dead URL.
        if ((status === 404 || status === 410) && resumedUpload) {
          const urlStorage = upload.options.urlStorage
          if (urlStorage) {
            void urlStorage.removeUpload(resumedUpload.urlStorageKey)
              .catch(() => undefined)
              .then(() => reject(error))
            return
          }
        }
        reject(error)
      },
      onSuccess: () => {
        report(file.size, 'uploading')
        resolve(activePath)
      },
    })

    void (async () => {
      let previousUploads: PreviousUpload[] = []
      try { previousUploads = await upload.findPreviousUploads() }
      catch { /* Local URL storage may be unavailable; proceed with a new TUS session. */ }

      const safePrefix = options.scopePrefix.replace(/\/+$/, '') + '/'
      const previous = previousUploads
        .filter((entry) => entry.size === file.size &&
          entry.metadata.bucketName === bucketName &&
          entry.metadata.contentType === options.contentType &&
          entry.metadata.objectName?.startsWith(safePrefix))
        .sort((left, right) => Date.parse(right.creationTime) - Date.parse(left.creationTime))[0]

      if (previous?.metadata.objectName) {
        activePath = previous.metadata.objectName
        resumedUpload = previous
        if (upload.options.metadata) upload.options.metadata.objectName = activePath
        report(0, 'resuming')
        upload.resumeFromPreviousUpload(previous)
      }

      upload.start()
    })().catch(reject)
  })
}
