import { readdir, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const MAX_JAVASCRIPT_CHUNK_BYTES = 500_000

export function evaluateJavaScriptChunks(chunks, maximumBytes = MAX_JAVASCRIPT_CHUNK_BYTES) {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes <= 0) {
    throw new Error('JavaScript chunk budget must be a positive safe integer.')
  }

  const ordered = [...chunks].sort((left, right) => right.bytes - left.bytes)
  const oversized = ordered.filter((chunk) => !Number.isSafeInteger(chunk.bytes) ||
    chunk.bytes < 0 || chunk.bytes > maximumBytes)

  return {
    maximumBytes,
    chunks: ordered,
    oversized,
    passed: oversized.length === 0,
  }
}

export async function checkJavaScriptBundleSize(assetDirectory = resolve('dist/assets')) {
  const entries = await readdir(assetDirectory, { withFileTypes: true })
  const files = entries.filter((entry) => entry.isFile() && entry.name.endsWith('.js'))
  if (files.length === 0) {
    throw new Error('No JavaScript build chunks found in ' + assetDirectory)
  }

  const chunks = await Promise.all(files.map(async (file) => ({
    name: file.name,
    bytes: (await stat(join(assetDirectory, file.name))).size,
  })))
  const report = evaluateJavaScriptChunks(chunks)

  for (const chunk of report.chunks) {
    const status = chunk.bytes > report.maximumBytes ? 'OVER' : 'OK'
    console.log(`[${status}] ${chunk.name}: ${(chunk.bytes / 1000).toFixed(2)} kB`)
  }

  if (!report.passed) {
    const names = report.oversized.map((chunk) => chunk.name).join(', ')
    throw new Error(
      `JavaScript chunk budget exceeded (${report.maximumBytes / 1000} kB): ${names}`,
    )
  }
  console.log(`JavaScript bundle budget passed: all ${report.chunks.length} chunks are at or below ${report.maximumBytes / 1000} kB.`)
  return report
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  checkJavaScriptBundleSize().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
}
