import assert from 'node:assert/strict'
import test from 'node:test'
import JSZip from 'jszip'
import {
  createBackupArchive,
  createBackupAttachmentDescriptor,
  generateBackupArchive,
  readBackupArchiveAttachment,
  sha256Blob,
} from '../src/modules/knowledge/services/backupArchive.ts'

test('backup attachments are represented by verified metadata instead of retained Blobs', async () => {
  const blob = new Blob(['sample attachment bytes'], { type: 'application/pdf' })
  const descriptor = await createBackupAttachmentDescriptor(blob, {
    archivePath: 'attachments/document/report.pdf',
    relativePath: 'document/report.pdf',
    sizeBytes: blob.size,
    sha256: await sha256Blob(blob),
    contentType: 'application/pdf',
  })

  assert.deepEqual(descriptor, {
    archivePath: 'attachments/document/report.pdf',
    relativePath: 'document/report.pdf',
    sizeBytes: blob.size,
    sha256: await sha256Blob(blob),
    contentType: 'application/pdf',
  })
  assert.equal(Object.hasOwn(descriptor, 'blob'), false)
  assert.equal(Object.hasOwn(descriptor, 'file'), false)
})

test('backup attachment verification rejects changed bytes and wrong sizes', async () => {
  const blob = new Blob(['original attachment'])
  const descriptor = {
    archivePath: 'attachments/file.pdf',
    relativePath: 'file.pdf',
    sizeBytes: blob.size,
    sha256: await sha256Blob(blob),
    contentType: 'application/pdf',
  }

  await assert.rejects(
    () => createBackupAttachmentDescriptor(new Blob(['tampered content']), descriptor),
    /附件校验失败/,
  )
  await assert.rejects(
    () => createBackupAttachmentDescriptor(blob, { ...descriptor, sizeBytes: blob.size + 1 }),
    /附件校验失败/,
  )
})

test('one backup attachment can be extracted and re-verified on demand', async () => {
  const zip = new JSZip()
  const content = new Blob(['archive attachment content'], { type: 'application/pdf' })
  zip.file('attachments/notes/report.pdf', new TextEncoder().encode('archive attachment content'))
  const descriptor = {
    archivePath: 'attachments/notes/report.pdf',
    relativePath: 'notes/report.pdf',
    sizeBytes: content.size,
    sha256: await sha256Blob(content),
    contentType: 'application/pdf',
  }
  const restored = await readBackupArchiveAttachment(zip, descriptor)

  assert.equal(restored.type, 'application/pdf')
  assert.equal(await restored.text(), 'archive attachment content')
})

test('streamed ZIP output writes chunks with backpressure and closes the sink', async () => {
  const zip = new JSZip()
  zip.file('data/example.json', JSON.stringify({ title: '知行', records: [1, 2, 3] }))
  const chunks: Uint8Array[] = []
  let writesInFlight = 0
  let maximumWritesInFlight = 0
  let closed = false
  let aborted = false

  const result = await generateBackupArchive(zip, {
    async write(chunk) {
      writesInFlight += 1
      maximumWritesInFlight = Math.max(maximumWritesInFlight, writesInFlight)
      await new Promise((resolve) => setImmediate(resolve))
      chunks.push(chunk.slice())
      writesInFlight -= 1
    },
    async close() { closed = true },
    async abort() { aborted = true },
  })

  assert.equal(result, null)
  assert.equal(closed, true)
  assert.equal(aborted, false)
  assert.equal(maximumWritesInFlight, 1)
  const archive = new Blob(chunks, { type: 'application/zip' })
  const reopened = await JSZip.loadAsync(await archive.arrayBuffer())
  assert.equal(
    await reopened.file('data/example.json')!.async('string'),
    JSON.stringify({ title: '知行', records: [1, 2, 3] }),
  )
})

test('streamed ZIP output also supports the non-file-picker Blob fallback', async () => {
  const zip = new JSZip()
  zip.file('hello.txt', 'hello zip')
  const archive = await generateBackupArchive(zip)

  assert.ok(archive instanceof Blob)
  assert.equal(archive.type, 'application/zip')
  const reopened = await JSZip.loadAsync(await archive.arrayBuffer())
  assert.equal(await reopened.file('hello.txt')!.async('string'), 'hello zip')
})

test('native streaming ZIP writes source Blobs sequentially with valid CRC and UTF-8 names', async () => {
  const sourceOne = new Blob(['第一份附件内容'.repeat(4000)])
  const sourceTwo = new Blob([new Uint8Array(256 * 1024).fill(37)])
  let activeSource = 0
  let maximumActiveSources = 0

  async function* files() {
    for (const [path, blob] of [
      ['attachments/中文资料/第一份.txt', sourceOne],
      ['attachments/中文资料/second.bin', sourceTwo],
    ] as const) {
      activeSource += 1
      maximumActiveSources = Math.max(maximumActiveSources, activeSource)
      yield { path, blob }
      activeSource -= 1
    }
  }

  const archive = await createBackupArchive(files())
  assert.ok(archive instanceof Blob)
  assert.equal(maximumActiveSources, 1)

  const reopened = await JSZip.loadAsync(await archive.arrayBuffer(), { checkCRC32: true })
  assert.equal(
    await reopened.file('attachments/中文资料/第一份.txt')!.async('string'),
    '第一份附件内容'.repeat(4000),
  )
  assert.equal(
    (await reopened.file('attachments/中文资料/second.bin')!.async('uint8array')).byteLength,
    256 * 1024,
  )
})

test('native streaming ZIP sink applies backpressure and closes after the central directory', async () => {
  const chunks: Uint8Array[] = []
  let writesInFlight = 0
  let maximumWritesInFlight = 0
  let closed = false
  let aborted = false

  async function* files() {
    yield { path: 'data/records.json', blob: new Blob(['{"ok":true}']) }
    yield { path: 'attachments/sample.bin', blob: new Blob([new Uint8Array(128 * 1024).fill(9)]) }
  }

  const result = await createBackupArchive(files(), {
    async write(chunk) {
      writesInFlight += 1
      maximumWritesInFlight = Math.max(maximumWritesInFlight, writesInFlight)
      await new Promise((resolve) => setImmediate(resolve))
      chunks.push(chunk.slice())
      writesInFlight -= 1
    },
    async close() { closed = true },
    async abort() { aborted = true },
  })

  assert.equal(result, null)
  assert.equal(closed, true)
  assert.equal(aborted, false)
  assert.equal(maximumWritesInFlight, 1)
  const archive = new Blob(chunks, { type: 'application/zip' })
  const reopened = await JSZip.loadAsync(await archive.arrayBuffer(), { checkCRC32: true })
  assert.equal(await reopened.file('data/records.json')!.async('string'), '{"ok":true}')
  assert.equal(
    (await reopened.file('attachments/sample.bin')!.async('uint8array')).byteLength,
    128 * 1024,
  )
})

test('native streaming ZIP aborts the destination when the archive size limit is exceeded', async () => {
  let aborted = false
  let closed = false

  async function* files() {
    yield { path: 'large.txt', blob: new Blob(['large'.repeat(1024)]) }
  }

  await assert.rejects(
    () => createBackupArchive(files(), {
      async write() {},
      async close() { closed = true },
      async abort() { aborted = true },
    }, 100),
    /ZIP 文件超过安全上限/,
  )
  assert.equal(aborted, true)
  assert.equal(closed, false)
})

test('streamed ZIP output aborts the sink when the archive size limit is exceeded', async () => {
  const zip = new JSZip()
  zip.file('large.txt', 'a'.repeat(1024))
  let aborted = false
  let closed = false

  await assert.rejects(
    () => generateBackupArchive(zip, {
      async write() {},
      async close() { closed = true },
      async abort() { aborted = true },
    }, 100),
    /ZIP 文件超过安全上限/,
  )
  assert.equal(aborted, true)
  assert.equal(closed, false)
})

test('ZIP output aborts the destination when a streamed write fails', async () => {
  const zip = new JSZip()
  zip.file('data/records.json', JSON.stringify({ safe: true }))
  let aborted = false
  let closed = false
  let abortReason: unknown

  await assert.rejects(
    () => generateBackupArchive(zip, {
      async write() { throw new Error('destination unavailable') },
      async close() { closed = true },
      async abort(reason) { aborted = true; abortReason = reason },
    }),
    /destination unavailable/,
  )

  assert.equal(aborted, true)
  assert.equal(closed, false)
  assert.ok(abortReason instanceof Error)
  assert.match((abortReason as Error).message, /destination unavailable/)
})

test('attachment extraction rejects missing and tampered archive entries', async () => {
  const expectedBytes = 'original'
  const descriptor = {
    archivePath: 'attachments/notes/report.pdf',
    relativePath: 'notes/report.pdf',
    sizeBytes: expectedBytes.length,
    sha256: await sha256Blob(new Blob([expectedBytes])),
    contentType: 'application/pdf',
  }

  await assert.rejects(
    () => readBackupArchiveAttachment(new JSZip(), descriptor),
    /备份附件缺失/,
  )

  const tampered = new JSZip()
  tampered.file(descriptor.archivePath, 'tampered!')
  await assert.rejects(
    () => readBackupArchiveAttachment(tampered, descriptor),
    /附件校验失败/,
  )
})
