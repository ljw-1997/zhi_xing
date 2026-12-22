import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { removeKnowledgeAttachments } from '../services/attachments'
import { createKnowledgeDocument, removeKnowledgeDocument, updateKnowledgeDocument } from '../services/knowledge'
import { deleteOfflineDraft } from '../services/offlineDrafts'
import { getErrorMessage } from '../services/workspacePresentation'
import type { KnowledgeDocument, KnowledgeDocumentListItem, KnowledgeFolder } from '../types'
import type { WorkspaceFilterMode } from '../components/KnowledgeSidebar'

type Ref<T> = MutableRefObject<T>

export interface UseWorkspaceDocumentActionsOptions {
  client: SupabaseClient
  userId: string
  activeDocument: KnowledgeDocument | null
  mediaUploading: boolean
  filterMode: WorkspaceFilterMode
  activeFolderId: string | null
  folders: KnowledgeFolder[]
  documentsRef: Ref<KnowledgeDocumentListItem[]>
  selectedDocumentIdRef: Ref<string | null>
  pinningDocumentIdsRef: Ref<Set<string>>
  persistDraft: () => Promise<boolean>
  applyDocumentRecord: (document: KnowledgeDocument) => void
  removeDocumentRecords: (documentIds: string[]) => void
  selectDocumentState: (documentId: string | null) => void
  setDocumentConflict: (documentId: string, value: boolean) => void
  setError: Dispatch<SetStateAction<string>>
  setNotice: Dispatch<SetStateAction<string>>
  setFilterMode: Dispatch<SetStateAction<WorkspaceFilterMode>>
  setActiveFolderId: Dispatch<SetStateAction<string | null>>
  setActiveTag: Dispatch<SetStateAction<string | null>>
  setSearchQuery: Dispatch<SetStateAction<string>>
  setMobileFileDrawerOpen: Dispatch<SetStateAction<boolean>>
  setMobileMoreOpen: Dispatch<SetStateAction<boolean>>
  setMobileSearchOpen: Dispatch<SetStateAction<boolean>>
  setMobileListView: Dispatch<SetStateAction<boolean>>
  setPinningDocumentIds: Dispatch<SetStateAction<string[]>>
}

export function useWorkspaceDocumentActions({
  client,
  userId,
  activeDocument,
  mediaUploading,
  filterMode,
  activeFolderId,
  folders,
  documentsRef,
  selectedDocumentIdRef,
  pinningDocumentIdsRef,
  persistDraft,
  applyDocumentRecord,
  removeDocumentRecords,
  selectDocumentState,
  setDocumentConflict,
  setError,
  setNotice,
  setFilterMode,
  setActiveFolderId,
  setActiveTag,
  setSearchQuery,
  setMobileFileDrawerOpen,
  setMobileMoreOpen,
  setMobileSearchOpen,
  setMobileListView,
  setPinningDocumentIds,
}: UseWorkspaceDocumentActionsOptions) {
  const createDocument = useCallback(async (openAfterCreate = false) => {
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    setNotice('')
    try {
      const targetFolderId = filterMode === 'folder' ? activeFolderId : null
      const created = await createKnowledgeDocument(client, userId, targetFolderId)
      applyDocumentRecord(created)
      const targetFolder = folders.find((folder) => folder.id === targetFolderId)
      setNotice(targetFolder ? '已在「' + targetFolder.name + '」中新建笔记' : '笔记已创建')
      if (openAfterCreate) {
        setMobileFileDrawerOpen(false)
        setMobileMoreOpen(false)
        setMobileSearchOpen(false)
        setSearchQuery('')
        if (filterMode !== 'folder') {
          setFilterMode('all')
          setActiveFolderId(null)
          setActiveTag(null)
        }
        setMobileListView(false)
        selectDocumentState(created.id)
      }
      // Preserve the existing note selection unless the caller explicitly requests navigation.
    } catch (createError) {
      setError('新建笔记失败：' + getErrorMessage(createError))
    }
  }, [
    persistDraft,
    setError,
    setNotice,
    filterMode,
    activeFolderId,
    client,
    userId,
    applyDocumentRecord,
    folders,
    setMobileFileDrawerOpen,
    setMobileMoreOpen,
    setMobileSearchOpen,
    setSearchQuery,
    setFilterMode,
    setActiveFolderId,
    setActiveTag,
    setMobileListView,
    selectDocumentState,
  ])

  const deleteDocument = useCallback(async () => {
    if (!activeDocument) return
    if (mediaUploading) { setError('媒体上传完成后再删除笔记。'); return }
    if (!window.confirm('永久删除笔记「' + activeDocument.title + '」、其附件及未保存修改？此操作无法撤销。')) return
    setError('')
    try {
      await removeKnowledgeDocument(client, userId, activeDocument.id)
      removeDocumentRecords([activeDocument.id])
      const remaining = documentsRef.current
      selectDocumentState(remaining[0]?.id ?? null)
      void deleteOfflineDraft(userId, activeDocument.id).catch(() => undefined)
      try {
        await removeKnowledgeAttachments(client, userId, activeDocument.id)
        setNotice('笔记及其附件已删除')
      } catch (cleanupError) {
        setError('笔记已删除，但附件清理失败；附件仍留在私有存储中。请稍后通过数据备份/空间清理复核。' + getErrorMessage(cleanupError))
      }
    } catch (deleteError) {
      setError('删除笔记失败：' + getErrorMessage(deleteError))
    }
  }, [
    activeDocument,
    mediaUploading,
    setError,
    client,
    userId,
    removeDocumentRecords,
    documentsRef,
    selectDocumentState,
    setNotice,
  ])

  const toggleArchive = useCallback(async () => {
    if (!activeDocument) return
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    try {
      const latest = documentsRef.current.find((item) => item.id === activeDocument.id) ?? activeDocument
      const updated = await updateKnowledgeDocument(client, userId, latest, { is_archived: !latest.is_archived })
      if (!updated) {
        setDocumentConflict(activeDocument.id, true)
        setError('笔记刚刚在其他窗口更新，已暂停操作。请载入云端版本后继续。')
        return
      }
      applyDocumentRecord(updated)
      setNotice(updated.is_archived ? '笔记已归档' : '笔记已恢复')
      if (!updated.is_archived && filterMode === 'archived') {
        setFilterMode('all')
      }
    } catch (archiveError) {
      setError('更新归档状态失败：' + getErrorMessage(archiveError))
    }
  }, [
    activeDocument,
    persistDraft,
    setError,
    documentsRef,
    client,
    userId,
    setDocumentConflict,
    applyDocumentRecord,
    setNotice,
    filterMode,
    setFilterMode,
  ])

  const toggleFavorite = useCallback(async () => {
    if (!activeDocument) return
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    try {
      const latest = documentsRef.current.find((item) => item.id === activeDocument.id) ?? activeDocument
      const updated = await updateKnowledgeDocument(client, userId, latest, {
        is_favorite: !latest.is_favorite,
      })
      if (!updated) {
        setDocumentConflict(activeDocument.id, true)
        setError('笔记刚刚在其他窗口更新，已暂停保存。请载入云端版本后继续。')
        return
      }
      applyDocumentRecord(updated)
    } catch (favoriteError) {
      setError('更新收藏状态失败：' + getErrorMessage(favoriteError))
    }
  }, [
    activeDocument,
    persistDraft,
    setError,
    documentsRef,
    client,
    userId,
    setDocumentConflict,
    applyDocumentRecord,
  ])

  const togglePinned = useCallback(async (documentId: string) => {
    if (pinningDocumentIdsRef.current.has(documentId)) return
    const source = documentsRef.current.find((item) => item.id === documentId)
    if (!source) return

    pinningDocumentIdsRef.current.add(documentId)
    setPinningDocumentIds((current) => [...current, documentId])
    setError('')
    try {
      if (selectedDocumentIdRef.current === documentId) {
        const saved = await persistDraft()
        if (!saved) return
      }
      const latest = documentsRef.current.find((item) => item.id === documentId) ?? source
      const updated = await updateKnowledgeDocument(client, userId, latest, {
        is_pinned: !latest.is_pinned,
      })
      if (!updated) {
        setDocumentConflict(documentId, true)
        setError('笔记刚刚在其他窗口更新，已暂停置顶操作。请载入云端版本后继续。')
        return
      }
      applyDocumentRecord(updated)
      setNotice(updated.is_pinned ? '笔记已置顶' : '已取消置顶')
    } catch (pinError) {
      setError('更新置顶状态失败：' + getErrorMessage(pinError))
    } finally {
      pinningDocumentIdsRef.current.delete(documentId)
      setPinningDocumentIds((current) => current.filter((id) => id !== documentId))
    }
  }, [
    pinningDocumentIdsRef,
    documentsRef,
    setPinningDocumentIds,
    setError,
    selectedDocumentIdRef,
    persistDraft,
    client,
    userId,
    setDocumentConflict,
    applyDocumentRecord,
    setNotice,
  ])

  const moveDocument = useCallback(async (folderId: string) => {
    if (!activeDocument) return
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    try {
      const latest = documentsRef.current.find((item) => item.id === activeDocument.id) ?? activeDocument
      const updated = await updateKnowledgeDocument(client, userId, latest, { folder_id: folderId || null })
      if (!updated) {
        setDocumentConflict(activeDocument.id, true)
        setError('笔记刚刚在其他窗口更新，已暂停保存。请载入云端版本后继续。')
        return
      }
      applyDocumentRecord(updated)
      setNotice('文件夹已更新')
    } catch (moveError) {
      setError('移动笔记失败：' + getErrorMessage(moveError))
    }
  }, [
    activeDocument,
    persistDraft,
    setError,
    documentsRef,
    client,
    userId,
    setDocumentConflict,
    applyDocumentRecord,
    setNotice,
  ])

  return { createDocument, deleteDocument, toggleArchive, toggleFavorite, togglePinned, moveDocument }
}
