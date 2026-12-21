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
  /** Compensate by deleting a partially-created object when this upload fails. */
  cleanupOnFailure?: boolean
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

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object' && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message
  }
  return String(error)
}

async function cleanupFailedUpload(
  client: SupabaseClient,
  bucketName: string,
  scopePrefix: string,
  paths: string[],
): Promise<string | null> {
  const safePrefix = scopePrefix.replace(/\/+$/, '') + '/'
  const safePaths = [...new Set(paths.filter((path) => path.startsWith(safePrefix)))]
  if (safePaths.length === 0) return null
  try {
    const { error } = await client.storage.from(bucketName).remove(safePaths)
    return error ? error.message : null
  } catch (error) {
    return errorMessage(error)
  }
}

function withCleanupFailure(uploadError: unknown, cleanupError: string | null): Error {
  const message = errorMessage(uploadError)
  return cleanupError
    ? new Error('上传失败，且云端临时文件清理未完成：' + cleanupError + '。原始错误：' + message)
    : uploadError instanceof Error ? uploadError : new Error(message)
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
  const cleanupOnFailure = options.cleanupOnFailure ?? false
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
    try {
      const { error } = await client.storage.from(bucketName).upload(requestedPath, file, {
        cacheControl, contentType: options.contentType, upsert,
      })
      if (error) throw error
      report(file.size, 'uploading')
      return requestedPath
    } catch (uploadError) {
      const cleanupError = cleanupOnFailure
        ? await cleanupFailedUpload(client, bucketName, options.scopePrefix, [requestedPath])
        : null
      throw withCleanupFailure(uploadError, cleanupError)
    }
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
    let settled = false

    async function failUpload(uploadError: unknown): Promise<void> {
      if (settled) return
      settled = true
      const status = uploadError instanceof Error ? responseStatus(uploadError) : undefined
      if ((status === 404 || status === 410) && resumedUpload && !cleanupOnFailure) {
        const urlStorage = upload.options.urlStorage
        if (urlStorage) {
          await urlStorage.removeUpload(resumedUpload.urlStorageKey).catch(() => undefined)
        }
      }
      const cleanupError = cleanupOnFailure
        ? await cleanupFailedUpload(client, bucketName, options.scopePrefix, [activePath, requestedPath])
        : null
      if (cleanupOnFailure && !cleanupError && resumedUpload) {
        const urlStorage = upload.options.urlStorage
        if (urlStorage) {
          await urlStorage.removeUpload(resumedUpload.urlStorageKey).catch(() => undefined)
        }
      }
      reject(withCleanupFailure(uploadError, cleanupError))
    }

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
        // A server-side object may already exist even when the final client
        // response fails. Remove both the new path and any resumed path before
        // reporting failure, so failed large uploads do not leak Storage bytes.
        void failUpload(error)
      },
      onSuccess: () => {
        if (settled) return
        settled = true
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
    })().catch((error: unknown) => { void failUpload(error) })
  })
}
