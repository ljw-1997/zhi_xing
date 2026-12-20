import type { KnowledgeDocument } from '../types'
import { documentToPlainText } from '../types.ts'

export type LocalDocumentViewFilter = 'all' | 'favorites' | 'archived'

export type LocalDocumentFilterOptions = {
  view?: LocalDocumentViewFilter
  folderId?: string | null
  tag?: string
  query?: string
}

export function filterLocalDocuments(
  documents: KnowledgeDocument[],
  options: LocalDocumentFilterOptions = {},
): KnowledgeDocument[] {
  const query = options.query?.trim().toLocaleLowerCase() ?? ''
  const tag = options.tag?.trim() ?? ''

  return documents.filter((document) => {
    const archived = Boolean(document.is_archived)
    if (options.view === 'favorites' && (!document.is_favorite || archived)) return false
    if (options.view === 'archived' && !archived) return false
    if ((!options.view || options.view === 'all') && archived) return false
    if (options.folderId && document.folder_id !== options.folderId) return false
    if (tag && !(document.tags ?? []).some((item) => item.trim() === tag)) return false

    if (query) {
      const searchable = [
        document.title,
        document.summary ?? '',
        (document.tags ?? []).join(' '),
        documentToPlainText(document.content_json),
      ].join(' ').toLocaleLowerCase()
      if (!searchable.includes(query)) return false
    }
    return true
  })
}

export function collectLocalTags(documents: KnowledgeDocument[]): string[] {
  return [...new Set(documents.flatMap((document) => document.tags ?? []).map((tag) => tag.trim()).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'zh-CN'))
}
