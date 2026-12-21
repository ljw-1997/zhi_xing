import assert from 'node:assert/strict'
import test from 'node:test'
import {
  canAdoptRemoteDocumentDraft,
  hasOfflineDraftChangedSinceBaseline,
  hasUnsavedDocumentChanges,
  isOfflineDraftSameAsCloud,
  stableSerialize,
} from '../src/modules/knowledge/services/documentDraftState.ts'

const content = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }],
}

test('stable serialization ignores object key order but preserves array order', () => {
  assert.equal(
    stableSerialize({ z: 1, nested: { b: 2, a: 1 } }),
    stableSerialize({ nested: { a: 1, b: 2 }, z: 1 }),
  )
  assert.notEqual(stableSerialize([1, 2]), stableSerialize([2, 1]))
})

test('an unchanged editor snapshot is clean even when JSON object keys were reordered', () => {
  const changed = hasUnsavedDocumentChanges(
    {
      title: 'A note',
      contentJson: { type: 'doc', content: [{ text: 'x', type: 'text' }] },
      tags: ['one', 'two'],
    },
    {
      title: 'A note',
      contentJson: { content: [{ type: 'text', text: 'x' }], type: 'doc' },
      tags: ['one', 'two'],
    },
  )

  assert.equal(changed, false)
})

test('editor dirty state trims the draft title and detects content or tag changes', () => {
  const baseline = { title: 'A note', contentJson: content, tags: ['one'] }

  assert.equal(hasUnsavedDocumentChanges({ ...baseline, title: ' A note ' }, baseline), false)
  assert.equal(hasUnsavedDocumentChanges({ ...baseline, title: 'Changed' }, baseline), true)
  assert.equal(hasUnsavedDocumentChanges({ ...baseline, contentJson: { type: 'doc', content: [] } }, baseline), true)
  assert.equal(hasUnsavedDocumentChanges({ ...baseline, tags: ['one', 'two'] }, baseline), true)
})

test('local recovery draft only matches cloud when its exact JSON snapshot matches', () => {
  const localDraft = { title: 'A note', contentJson: content, tags: ['one'] }
  const cloud = { title: 'A note', contentJson: content, tags: ['one'] }

  assert.equal(isOfflineDraftSameAsCloud(localDraft, cloud), true)
  assert.equal(isOfflineDraftSameAsCloud({ ...localDraft, title: 'A note ' }, cloud), false)
  assert.equal(isOfflineDraftSameAsCloud({ ...localDraft, tags: ['one', 'two'] }, cloud), false)
  assert.equal(
    isOfflineDraftSameAsCloud(
      { ...localDraft, contentJson: { content: content.content, type: 'doc' } },
      cloud,
    ),
    false,
  )
})

test('local draft divergence detects missing cloud baselines conservatively', () => {
  const localDraft = { title: 'A note', contentJson: content, tags: ['one'] }
  const baseline = { title: 'A note', version: 3, tags: ['one'] }
  const body = { version: 3, contentJson: content }

  assert.equal(hasOfflineDraftChangedSinceBaseline(localDraft, null, body), true)
  assert.equal(hasOfflineDraftChangedSinceBaseline(localDraft, baseline, null), true)
})

test('local draft divergence detects cloud version, title, content and tag changes', () => {
  const localDraft = { title: 'A note', contentJson: content, tags: ['one'] }
  const baseline = { title: 'A note', version: 3, tags: ['one'] }
  const body = { version: 3, contentJson: content }

  assert.equal(hasOfflineDraftChangedSinceBaseline(localDraft, baseline, body), false)
  assert.equal(hasOfflineDraftChangedSinceBaseline(localDraft, { ...baseline, version: 4 }, body), true)
  assert.equal(hasOfflineDraftChangedSinceBaseline({ ...localDraft, title: 'Local title' }, baseline, body), true)
  assert.equal(hasOfflineDraftChangedSinceBaseline({ ...localDraft, contentJson: { type: 'doc', content: [] } }, baseline, body), true)
  assert.equal(hasOfflineDraftChangedSinceBaseline({ ...localDraft, tags: ['local'] }, baseline, body), true)
})


test('active realtime updates adopt the remote draft when the editor is still clean', () => {
  const baselineDraft = { title: 'A note', contentJson: content, tags: ['one'] }
  const baselineDocument = { title: 'A note', version: 3, tags: ['one'] }
  const baselineContent = { version: 3, contentJson: content }

  assert.equal(
    canAdoptRemoteDocumentDraft(baselineDraft, baselineDocument, baselineContent, false),
    true,
  )
  // The caller then replaces both cloud baseline and editable draft with the
  // fetched remote row, preventing a stale active draft from being auto-saved.
})

test('active realtime updates preserve edits made while the remote row is loading', () => {
  const baselineDraft = { title: 'A note', contentJson: content, tags: ['one'] }
  const baselineDocument = { title: 'A note', version: 3, tags: ['one'] }
  const baselineContent = { version: 3, contentJson: content }

  assert.equal(
    canAdoptRemoteDocumentDraft(baselineDraft, baselineDocument, baselineContent, true),
    false,
  )
  assert.equal(
    canAdoptRemoteDocumentDraft(
      { ...baselineDraft, title: 'Local unsaved title' },
      baselineDocument,
      baselineContent,
      false,
    ),
    false,
  )
})

test('remote updates do not replace an existing draft when its cloud baseline is missing', () => {
  const baselineDraft = { title: 'A note', contentJson: content, tags: ['one'] }

  assert.equal(canAdoptRemoteDocumentDraft(baselineDraft, null, null), false)
  assert.equal(canAdoptRemoteDocumentDraft(null, null, null), true)
})
