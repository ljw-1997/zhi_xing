import assert from 'node:assert/strict'
import test from 'node:test'
import {
  collectEmbeddedMediaPaths,
  completeEmbeddedMediaCleanup,
  forgetDocumentMediaTracking,
  stageDocumentMediaCleanup,
} from '../src/modules/knowledge/services/embeddedMediaState.ts'

const userId = 'user-1'
const documentId = 'note-1'
const prefix = userId + '/' + documentId + '/embedded-media/'
const path = (name: string) => prefix + name
const image = (name: string) => ({
  type: 'embeddedImage',
  attrs: { path: path(name), name: name + '.png' },
})
const attachment = (name: string) => ({
  type: 'embeddedAttachment',
  attrs: { path: path(name), name: name + '.pdf' },
})

test('collects embedded image and attachment paths recursively and deduplicates them', () => {
  const paths = collectEmbeddedMediaPaths({
    type: 'doc',
    content: [
      image('image-a'),
      { content: [attachment('file-a'), image('image-a')] },
      { type: 'paragraph', attrs: { path: path('not-embedded') } },
      { type: 'embeddedImage', attrs: { path: '' } },
      { type: 'embeddedAttachment', attrs: { name: 'missing-path.pdf' } },
    ],
  })

  assert.deepEqual([...paths], [path('image-a'), path('file-a')])
})

test('stages removed persisted media and uncommitted uploads while retaining referenced uploads', () => {
  const otherPrefix = userId + '/note-2/embedded-media/'
  const tracking = {
    uncommittedPaths: new Set([
      path('uploaded-kept'),
      path('uploaded-abandoned'),
      otherPrefix + 'other-upload',
    ]),
    pendingRemovalPaths: new Set([
      path('old-pending'),
      path('now-referenced'),
      otherPrefix + 'other-pending',
    ]),
  }

  const pending = stageDocumentMediaCleanup({
    userId,
    documentId,
    previousContent: {
      content: [image('persisted-removed'), image('now-referenced')],
    },
    nextContent: {
      content: [image('uploaded-kept'), image('now-referenced')],
    },
    tracking,
  })

  assert.deepEqual(new Set(pending), new Set([
    path('old-pending'),
    path('persisted-removed'),
    path('uploaded-abandoned'),
  ]))
  assert.deepEqual([...tracking.uncommittedPaths], [otherPrefix + 'other-upload'])
  assert.deepEqual([...tracking.pendingRemovalPaths].sort(), [
    otherPrefix + 'other-pending',
    path('old-pending'),
    path('persisted-removed'),
    path('uploaded-abandoned'),
  ].sort())
})

test('staging cleanup is idempotent and scoped to the target document prefix', () => {
  const tracking = {
    uncommittedPaths: new Set<string>(),
    pendingRemovalPaths: new Set([path('queued'), userId + '/note-10/embedded-media/keep']),
  }
  const input = {
    userId,
    documentId,
    previousContent: { content: [attachment('removed')] },
    nextContent: { content: [] },
    tracking,
  }

  const first = stageDocumentMediaCleanup(input)
  const second = stageDocumentMediaCleanup(input)

  assert.deepEqual(first, [path('queued'), path('removed')])
  assert.deepEqual(second, first)
})

test('completes only the paths confirmed removed from Storage', () => {
  const pending = new Set([path('removed-a'), path('removed-b'), path('keep')])

  completeEmbeddedMediaCleanup([path('removed-a'), path('removed-b')], pending)

  assert.deepEqual([...pending], [path('keep')])
})

test('forgets tracking for deleted documents without touching similarly prefixed documents', () => {
  const note10Path = userId + '/note-10/embedded-media/keep'
  const otherUserPath = 'user-2/note-1/embedded-media/keep'
  const tracking = {
    uncommittedPaths: new Set([
      path('uncommitted'),
      note10Path,
      otherUserPath,
    ]),
    pendingRemovalPaths: new Set([
      path('pending'),
      note10Path,
      otherUserPath,
    ]),
  }

  forgetDocumentMediaTracking(userId, ['note-1'], tracking)

  assert.deepEqual([...tracking.uncommittedPaths], [note10Path, otherUserPath])
  assert.deepEqual([...tracking.pendingRemovalPaths], [note10Path, otherUserPath])
})

test('forgetting multiple deleted documents removes each exact document scope', () => {
  const note2Prefix = userId + '/note-2/embedded-media/'
  const tracking = {
    uncommittedPaths: new Set([path('a'), note2Prefix + 'b']),
    pendingRemovalPaths: new Set([path('c'), note2Prefix + 'd']),
  }

  forgetDocumentMediaTracking(userId, ['note-1', 'note-2'], tracking)

  assert.equal(tracking.uncommittedPaths.size, 0)
  assert.equal(tracking.pendingRemovalPaths.size, 0)
})
