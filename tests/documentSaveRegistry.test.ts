import assert from 'node:assert/strict'
import test from 'node:test'
import { runDocumentSaveOnce } from '../src/modules/knowledge/services/documentSaveRegistry.ts'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

test('concurrent saves for the same document share one promise and one operation', async () => {
  const registry = new Map<string, Promise<boolean>>()
  const gate = deferred<boolean>()
  let starts = 0
  const createSave = () => {
    starts += 1
    return gate.promise
  }

  const first = runDocumentSaveOnce(registry, 'note-1', createSave)
  const second = runDocumentSaveOnce(registry, 'note-1', createSave)

  assert.strictEqual(second, first)
  assert.equal(starts, 1)
  assert.strictEqual(registry.get('note-1'), first)

  gate.resolve(true)
  assert.equal(await first, true)
  assert.equal(registry.has('note-1'), false)
})

test('different documents save independently', async () => {
  const registry = new Map<string, Promise<boolean>>()
  const firstGate = deferred<boolean>()
  const secondGate = deferred<boolean>()
  let firstStarts = 0
  let secondStarts = 0

  const first = runDocumentSaveOnce(registry, 'note-1', () => {
    firstStarts += 1
    return firstGate.promise
  })
  const second = runDocumentSaveOnce(registry, 'note-2', () => {
    secondStarts += 1
    return secondGate.promise
  })

  assert.notStrictEqual(first, second)
  assert.equal(firstStarts, 1)
  assert.equal(secondStarts, 1)
  assert.equal(registry.size, 2)

  secondGate.resolve(true)
  assert.equal(await second, true)
  assert.equal(registry.has('note-2'), false)
  assert.equal(registry.has('note-1'), true)

  firstGate.resolve(false)
  assert.equal(await first, false)
  assert.equal(registry.size, 0)
})

test('a failed save releases its slot so a later call can retry', async () => {
  const registry = new Map<string, Promise<boolean>>()
  let attempts = 0

  const first = runDocumentSaveOnce(registry, 'note-1', async () => {
    attempts += 1
    throw new Error('temporary failure')
  })
  await assert.rejects(first, /temporary failure/)
  assert.equal(registry.has('note-1'), false)

  const second = runDocumentSaveOnce(registry, 'note-1', async () => {
    attempts += 1
    return true
  })

  assert.equal(await second, true)
  assert.equal(attempts, 2)
  assert.equal(registry.has('note-1'), false)
})

test('an older task cannot delete a newer registry entry for the same document', async () => {
  const registry = new Map<string, Promise<boolean>>()
  const oldGate = deferred<boolean>()
  const oldTask = runDocumentSaveOnce(registry, 'note-1', () => oldGate.promise)
  const replacement = Promise.resolve(false)

  registry.set('note-1', replacement)
  oldGate.resolve(true)

  assert.equal(await oldTask, true)
  assert.strictEqual(registry.get('note-1'), replacement)
})

test('a synchronous task-construction error is represented by a rejected promise and releases its slot', async () => {
  const registry = new Map<string, Promise<boolean>>()
  const failed = runDocumentSaveOnce(registry, 'note-1', () => {
    throw new Error('could not start save')
  })

  await assert.rejects(failed, /could not start save/)
  assert.equal(registry.has('note-1'), false)
})
