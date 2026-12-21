import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import test from 'node:test'
import {
  chooseTauriBackupFileWithInvoke,
  createTauriBackupSinkWithInvoke,
  type DesktopInvoke,
} from '../src/modules/knowledge/services/desktopBackupFiles.ts'

test('desktop backup sink batches chunks and preserves byte order through native invoke', async () => {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
  const invoke: DesktopInvoke = async (command, args) => {
    calls.push({ command, args })
    return command === 'begin_backup_export' ? 'transfer-1' : null
  }
  const sink = await createTauriBackupSinkWithInvoke(invoke, 'backup.zip')
  assert.ok(sink)

  const source = new Uint8Array(700 * 1024)
  for (let index = 0; index < source.length; index += 1) source[index] = index % 251
  await sink.write(source)
  await sink.close()

  const writes = calls.filter((call) => call.command === 'write_backup_export_chunk')
  assert.equal(writes.length, 2)
  const restored = Buffer.concat(writes.map((call) =>
    Buffer.from(String(call.args?.chunkBase64), 'base64'),
  ))
  assert.deepEqual(restored, Buffer.from(source))
  assert.deepEqual(calls.map((call) => call.command), [
    'begin_backup_export',
    'write_backup_export_chunk',
    'write_backup_export_chunk',
    'finish_backup_export',
  ])
})

test('cancelled native save dialog returns no sink and sends no writes', async () => {
  const commands: string[] = []
  const invoke: DesktopInvoke = async (command) => {
    commands.push(command)
    return null
  }
  const sink = await createTauriBackupSinkWithInvoke(invoke, 'backup.zip')
  assert.equal(sink, null)
  assert.deepEqual(commands, ['begin_backup_export'])
})

test('aborting a desktop backup clears buffered bytes and aborts the native temporary file', async () => {
  const calls: Array<{ command: string; args?: Record<string, unknown> }> = []
  const invoke: DesktopInvoke = async (command, args) => {
    calls.push({ command, args })
    return command === 'begin_backup_export' ? 'transfer-2' : null
  }
  const sink = await createTauriBackupSinkWithInvoke(invoke, 'backup.zip')
  assert.ok(sink)
  await sink.write(new Uint8Array([1, 2, 3, 4]))
  await sink.abort()
  await sink.abort()
  assert.deepEqual(calls.map((call) => call.command), ['begin_backup_export', 'abort_backup_export'])
})

test('native backup sink propagates write failures so callers can abort the temporary file', async () => {
  const invoke: DesktopInvoke = async (command) => {
    if (command === 'begin_backup_export') return 'transfer-3'
    if (command === 'write_backup_export_chunk') throw new Error('disk full')
    return null
  }
  const sink = await createTauriBackupSinkWithInvoke(invoke, 'backup.zip')
  assert.ok(sink)
  await assert.rejects(
    sink.write(new Uint8Array(512 * 1024)),
    /disk full/,
  )
  await sink.abort()
});

test('native backup restore reads bounded chunks in order and returns a File for the shared inspector', async () => {
  const source = new Uint8Array(700 * 1024)
  for (let index = 0; index < source.length; index += 1) source[index] = index % 251
  const chunkSize = 512 * 1024
  const encodedChunks = [
    Buffer.from(source.subarray(0, chunkSize)).toString('base64'),
    Buffer.from(source.subarray(chunkSize)).toString('base64'),
  ]
  const calls: string[] = []
  let nextChunk = 0
  const invoke: DesktopInvoke = async (command) => {
    calls.push(command)
    if (command === 'begin_backup_import') return ['import-1', '知行备份.zip', source.length]
    if (command === 'read_backup_import_chunk') {
      return encodedChunks[nextChunk++] ?? null
    }
    return null
  }

  const file = await chooseTauriBackupFileWithInvoke(invoke)
  assert.ok(file instanceof File)
  assert.equal(file.name, '知行备份.zip')
  assert.equal(file.type, 'application/zip')
  assert.equal(file.size, source.length)
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), Buffer.from(source))
  assert.deepEqual(calls, [
    'begin_backup_import',
    'read_backup_import_chunk',
    'read_backup_import_chunk',
    'read_backup_import_chunk',
    'finish_backup_import',
  ])
})

test('cancelled native restore dialog returns null without opening a read session', async () => {
  const calls: string[] = []
  const invoke: DesktopInvoke = async (command) => {
    calls.push(command)
    return null
  }

  assert.equal(await chooseTauriBackupFileWithInvoke(invoke), null)
  assert.deepEqual(calls, ['begin_backup_import'])
})

test('native restore aborts its token when the file is shorter than its declared size', async () => {
  const calls: string[] = []
  let chunkRead = false
  const invoke: DesktopInvoke = async (command) => {
    calls.push(command)
    if (command === 'begin_backup_import') return ['import-short', 'backup.zip', 10]
    if (command === 'read_backup_import_chunk') {
      if (chunkRead) return null
      chunkRead = true
      return Buffer.from('short').toString('base64')
    }
    return null
  }

  await assert.rejects(
    chooseTauriBackupFileWithInvoke(invoke),
    /未能完整读取/,
  )
  assert.equal(calls.at(-1), 'abort_backup_import')
})

test('native restore aborts a token when picker metadata is invalid', async () => {
  const calls: string[] = []
  const invoke: DesktopInvoke = async (command) => {
    calls.push(command)
    if (command === 'begin_backup_import') return ['import-invalid', '../outside.zip', 4]
    return null
  }

  await assert.rejects(chooseTauriBackupFileWithInvoke(invoke), /文件信息无效/)
  assert.deepEqual(calls, ['begin_backup_import', 'abort_backup_import'])
})

test('native restore aborts its token when chunk reading fails', async () => {
  const calls: string[] = []
  const invoke: DesktopInvoke = async (command) => {
    calls.push(command)
    if (command === 'begin_backup_import') return ['import-error', 'backup.zip', 10]
    if (command === 'read_backup_import_chunk') throw new Error('read failed')
    return null
  }

  await assert.rejects(chooseTauriBackupFileWithInvoke(invoke), /read failed/)
  assert.equal(calls.at(-1), 'abort_backup_import')
})
