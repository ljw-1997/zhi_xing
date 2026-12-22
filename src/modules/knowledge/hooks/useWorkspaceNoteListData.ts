import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getKnowledgeDocumentPreviewTexts, listKnowledgeDocumentSearchTexts } from '../services/knowledge'
import { getErrorMessage } from '../services/workspacePresentation'
import { filterWorkspaceDocuments } from '../services/workspaceDocumentFilter'
import type { KnowledgeDocumentListItem } from '../types'
import type { WorkspaceFilterMode } from '../components/KnowledgeSidebar'

type PreviewEntry = { version: number; text: string }

export interface UseWorkspaceNoteListDataOptions {
  client: SupabaseClient
  userId: string
  documents: KnowledgeDocumentListItem[]
  filterMode: WorkspaceFilterMode
  activeFolderId: string | null
  activeTag: string | null
  searchQuery: string
  setError: Dispatch<SetStateAction<string>>
}

export function useWorkspaceNoteListData({
  client,
  userId,
  documents,
  filterMode,
  activeFolderId,
  activeTag,
  searchQuery,
  setError,
}: UseWorkspaceNoteListDataOptions) {
  const [searchTextById, setSearchTextById] = useState<Record<string, string> | null>(null)
  const [searchIndexLoading, setSearchIndexLoading] = useState(false)
  const [searchIndexError, setSearchIndexError] = useState('')
  const searchIndexRequestRef = useRef(0)
  const [previewTexts, setPreviewTexts] = useState<Record<string, PreviewEntry>>({})
  const previewRequestsRef = useRef(new Set<string>())
  const [previewLoadingIds, setPreviewLoadingIds] = useState<string[]>([])
  const [visibleNoteLimit, setVisibleNoteLimit] = useState(30)

  const isSearchActive = Boolean(searchQuery.trim())

  useEffect(() => {
    if (!isSearchActive || searchTextById !== null) return
    const requestId = ++searchIndexRequestRef.current
    setSearchIndexLoading(true)
    setSearchIndexError('')
    void listKnowledgeDocumentSearchTexts(client, userId).then((searchText) => {
      if (requestId === searchIndexRequestRef.current) {
        setSearchTextById(searchText)
        setSearchIndexLoading(false)
      }
    }).catch((searchError: unknown) => {
      if (requestId === searchIndexRequestRef.current) {
        setSearchIndexError('全文搜索内容加载失败：' + getErrorMessage(searchError))
        setSearchIndexLoading(false)
      }
    })
    return () => {
      if (requestId === searchIndexRequestRef.current) searchIndexRequestRef.current += 1
    }
  }, [isSearchActive, searchTextById, client, userId])

  useEffect(() => {
    if (isSearchActive) return
    setSearchIndexLoading(false)
    setSearchIndexError('')
    setSearchTextById(null)
  }, [isSearchActive])

  const visibleDocuments = useMemo(() => filterWorkspaceDocuments({
    documents,
    filterMode,
    activeFolderId,
    activeTag,
    searchQuery,
    searchTextById,
  }), [documents, filterMode, activeFolderId, activeTag, searchQuery, searchTextById])

  const pagedDocuments = useMemo(
    () => visibleDocuments.slice(0, visibleNoteLimit),
    [visibleDocuments, visibleNoteLimit],
  )
  const missingPreviewIds = isSearchActive ? [] : pagedDocuments
    .filter((document) => !document.summary?.trim() &&
      previewTexts[document.id]?.version !== document.version &&
      !previewRequestsRef.current.has(document.id))
    .map((document) => document.id)
  const previewRequestKey = missingPreviewIds.join('|')

  useEffect(() => {
    if (!previewRequestKey) return
    const ids = previewRequestKey.split('|')
    ids.forEach((id) => previewRequestsRef.current.add(id))
    setPreviewLoadingIds((current) => [...new Set([...current, ...ids])])
    void getKnowledgeDocumentPreviewTexts(client, userId, ids).then((previews) => {
      setPreviewTexts((current) => {
        const next = { ...current }
        for (const preview of previews) {
          next[preview.id] = { version: preview.version, text: preview.text }
        }
        return next
      })
    }).catch((previewError: unknown) => {
      setError('笔记列表预览加载失败：' + getErrorMessage(previewError))
    }).finally(() => {
      ids.forEach((id) => previewRequestsRef.current.delete(id))
      setPreviewLoadingIds((current) => current.filter((id) => !ids.includes(id)))
    })
  }, [previewRequestKey, client, userId, setError])

  const invalidateSearchIndex = useCallback(() => {
    searchIndexRequestRef.current += 1
    setSearchTextById(null)
    setSearchIndexLoading(false)
    setSearchIndexError('')
  }, [])

  return {
    isSearchActive,
    searchTextById,
    setSearchTextById,
    searchIndexLoading,
    searchIndexError,
    previewTexts,
    setPreviewTexts,
    previewLoadingIds,
    visibleNoteLimit,
    setVisibleNoteLimit,
    visibleDocuments,
    pagedDocuments,
    invalidateSearchIndex,
  }
}
