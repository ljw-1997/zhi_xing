import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import test from 'node:test'
import {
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
