import assert from 'node:assert/strict'
import test from 'node:test'
import { filterWorkspaceDocuments } from '../src/modules/knowledge/services/workspaceDocumentFilter.ts'
import type { KnowledgeDocumentListItem } from '../src/modules/knowledge/types.ts'

function document(
  id: string,
  overrides: Partial<KnowledgeDocumentListItem> = {},
): KnowledgeDocumentListItem {
  return {
    id,
    user_id: 'user-1',
    folder_id: null,
    title: id,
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

const documents = [
  document('general'),
  document('favorite', { is_favorite: true }),
  document('archived', { is_archived: true, is_favorite: true }),
  document('folder-note', { folder_id: 'folder-1' }),
  document('tagged', { tags: ['工作'] }),
]

test('default and archive filters keep active and archived collections separate', () => {
  assert.deepEqual(
    filterWorkspaceDocuments({
      documents,
      filterMode: 'all',
      activeFolderId: null,
      activeTag: null,
      searchQuery: '',
      searchTextById: null,
    }).map((item) => item.id),
    ['general', 'favorite', 'folder-note', 'tagged'],
  )
  assert.deepEqual(
    filterWorkspaceDocuments({
      documents,
      filterMode: 'archived',
      activeFolderId: null,
      activeTag: null,
      searchQuery: '',
      searchTextById: null,
    }).map((item) => item.id),
    ['archived'],
  )
})

test('favorite, folder, and tag filters retain their previous semantics', () => {
  const common = {
    documents,
    activeFolderId: null,
    activeTag: null,
    searchQuery: '',
    searchTextById: null,
  }
  assert.deepEqual(
    filterWorkspaceDocuments({ ...common, filterMode: 'favorites' }).map((item) => item.id),
    ['favorite'],
  )
  assert.deepEqual(
    filterWorkspaceDocuments({ ...common, filterMode: 'folder', activeFolderId: 'folder-1' }).map((item) => item.id),
    ['folder-note'],
  )
  assert.deepEqual(
    filterWorkspaceDocuments({ ...common, filterMode: 'tag', activeTag: '工作' }).map((item) => item.id),
    ['tagged'],
  )
})

test('full-text filtering waits for the search index and searches title, content and tags', () => {
  const common = {
    documents,
    filterMode: 'all' as const,
    activeFolderId: null,
    activeTag: null,
    searchQuery: '  REMOTE phrase ',
  }
  assert.deepEqual(
    filterWorkspaceDocuments({ ...common, searchTextById: null }),
    [],
  )
  const result = filterWorkspaceDocuments({
    ...common,
    searchTextById: {
      general: 'some remote PHRASE inside content',
      favorite: '',
      'folder-note': '',
      tagged: '',
      archived: 'remote phrase archived',
    },
  })
  assert.deepEqual(result.map((item) => item.id), ['general'])
})

test('full-text search remains case-insensitive for tag text', () => {
  const result = filterWorkspaceDocuments({
    documents: [document('tag', { tags: ['Project Management'] })],
    filterMode: 'all',
    activeFolderId: null,
    activeTag: null,
    searchQuery: 'PROJECT manage',
    searchTextById: {},
  })
  assert.deepEqual(result.map((item) => item.id), ['tag'])
})
