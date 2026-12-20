import assert from 'node:assert/strict'
import test from 'node:test'
import type { KnowledgeDocument } from '../src/modules/knowledge/types.ts'
import { collectLocalTags, filterLocalDocuments } from '../src/modules/knowledge/services/localDocumentFilters.ts'

function document(overrides: Partial<KnowledgeDocument> = {}): KnowledgeDocument {
  return {
    id: 'doc-1',
    user_id: 'workspace-1',
    folder_id: null,
    title: 'Untitled',
    content_json: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello world' }] }] },
    summary: null,
    tags: [],
    is_favorite: false,
    is_archived: false,
    is_pinned: false,
    version: 1,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

test('filters local documents by full-text query across title, body, and tags', () => {
  const docs = [
    document({ id: 'title', title: 'Trip planning' }),
    document({ id: 'body', content_json: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Singapore notes' }] }] } }),
    document({ id: 'tag', tags: ['Reading List'] }),
  ]
  assert.deepEqual(filterLocalDocuments(docs, { query: 'TRIP' }).map((item) => item.id), ['title'])
  assert.deepEqual(filterLocalDocuments(docs, { query: 'singapore' }).map((item) => item.id), ['body'])
  assert.deepEqual(filterLocalDocuments(docs, { query: 'reading list' }).map((item) => item.id), ['tag'])
})

test('keeps archived documents out of normal and favorites views', () => {
  const docs = [
    document({ id: 'normal' }),
    document({ id: 'favorite', is_favorite: true }),
    document({ id: 'archived', is_archived: true }),
    document({ id: 'archived-favorite', is_archived: true, is_favorite: true }),
  ]
  assert.deepEqual(filterLocalDocuments(docs).map((item) => item.id), ['normal', 'favorite'])
  assert.deepEqual(filterLocalDocuments(docs, { view: 'favorites' }).map((item) => item.id), ['favorite'])
  assert.deepEqual(filterLocalDocuments(docs, { view: 'archived' }).map((item) => item.id), ['archived', 'archived-favorite'])
})

test('combines folder and tag filters', () => {
  const docs = [
    document({ id: 'match', folder_id: 'folder-a', tags: ['work'] }),
    document({ id: 'wrong-folder', folder_id: 'folder-b', tags: ['work'] }),
    document({ id: 'wrong-tag', folder_id: 'folder-a', tags: ['personal'] }),
  ]
  assert.deepEqual(filterLocalDocuments(docs, { folderId: 'folder-a', tag: 'work' }).map((item) => item.id), ['match'])
})

test('collects unique, trimmed tags in locale order', () => {
  const docs = [
    document({ tags: ['work', ' reading ', 'work'] }),
    document({ tags: ['personal', 'reading'] }),
  ]
  assert.deepEqual(collectLocalTags(docs), ['personal', 'reading', 'work'])
})
