import type { KnowledgeDocumentListItem } from '../types'
import type { WorkspaceFilterMode } from '../components/KnowledgeSidebar'

export interface FilterWorkspaceDocumentsOptions {
  documents: KnowledgeDocumentListItem[]
  filterMode: WorkspaceFilterMode
  activeFolderId: string | null
  activeTag: string | null
  searchQuery: string
  searchTextById: Record<string, string> | null
}

export function filterWorkspaceDocuments({
  documents,
  filterMode,
  activeFolderId,
  activeTag,
  searchQuery,
  searchTextById,
}: FilterWorkspaceDocumentsOptions): KnowledgeDocumentListItem[] {
  const query = searchQuery.trim().toLocaleLowerCase()

  return documents.filter((document) => {
    if (filterMode === 'archived') {
      if (!document.is_archived) return false
    } else if (document.is_archived) return false
    if (filterMode === 'favorites' && !document.is_favorite) return false
    if (filterMode === 'folder' && document.folder_id !== activeFolderId) return false
    if (filterMode === 'tag' && (!activeTag || !document.tags?.includes(activeTag))) return false
    if (!query) return true
    if (!searchTextById) return false
    const text = document.title + ' ' + (searchTextById[document.id] ?? '') + ' ' + (document.tags ?? []).join(' ')
    return text.toLocaleLowerCase().includes(query)
  })
}
