import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Editor } from '@tiptap/core'
import {
  createKnowledgeDocument,
  removeKnowledgeDocument,
  updateKnowledgeDocument,
} from '../services/knowledge'
import { removeKnowledgeAttachments } from '../services/attachments'
import { deleteOfflineDraft } from '../services/offlineDrafts'
import type {
  KnowledgeDocument,
  KnowledgeDocumentListItem,
  KnowledgeFolder,
  TiptapDocument,
} from '../types'
import type { OfflineDraft } from '../services/offlineDrafts'
import type { WorkspaceFilterMode } from '../components/KnowledgeSidebar'
import { getErrorMessage, normalizeTags } from '../services/workspacePresentation'

type Ref<T> = MutableRefObject<T>

export interface UseWorkspaceDocumentActionsOptions {
  client: SupabaseClient
  userId: string
  activeDocument: KnowledgeDocument | null
  activeEditor: Editor | null
  folders: KnowledgeFolder[]
  filterMode: WorkspaceFilterMode
  activeFolderId: string | null
  documentsRef: Ref<KnowledgeDocumentListItem[]>
  selectedDocumentIdRef: Ref<string | null>
  pinningDocumentIdsRef: Ref<Set<string>>
  localDraftAvailable: OfflineDraft | null
  mediaUploading: boolean
  persistDraft: (confirmRecovery?: boolean, showSaveNotice?: boolean) => Promise<boolean>
  applyDocumentRecord: (document: KnowledgeDocument) => void
  removeDocumentRecords: (documentIds: string[]) => void
  selectDocumentState: (documentId: string | null) => void
  refresh: (silent?: boolean) => Promise<boolean>
  updateDocumentDraft: (
    documentId: string,
    update: (draft: { documentId: string; title: string; contentJson: TiptapDocument; tags: string[] }) =>
      { documentId: string; title: string; contentJson: TiptapDocument; tags: string[] },
  ) => void
  clearDocumentDraft: (documentId: string) => void
  setDocumentConflict: (documentId: string, value: boolean) => void
  setDocumentRecoveryPending: (documentId: string, value: boolean) => void
  setEditorReloadKey: Dispatch<SetStateAction<number>>
  setLocalDraftAvailable: Dispatch<SetStateAction<OfflineDraft | null>>
  setLocalDraftError: Dispatch<SetStateAction<string>>
  setTags: Dispatch<SetStateAction<string[]>>
  setTagInput: Dispatch<SetStateAction<string>>
  setPinningDocumentIds: Dispatch<SetStateAction<string[]>>
  setFilterMode: Dispatch<SetStateAction<WorkspaceFilterMode>>
  setActiveFolderId: Dispatch<SetStateAction<string | null>>
  setActiveTag: Dispatch<SetStateAction<string | null>>
  setSearchQuery: Dispatch<SetStateAction<string>>
  setMobileFileDrawerOpen: Dispatch<SetStateAction<boolean>>
  setMobileMoreOpen: Dispatch<SetStateAction<boolean>>
  setMobileSearchOpen: Dispatch<SetStateAction<boolean>>
  setMobileListView: Dispatch<SetStateAction<boolean>>
  setError: Dispatch<SetStateAction<string>>
  setNotice: Dispatch<SetStateAction<string>>
}

export function useWorkspaceDocumentActions({
  client,
  userId,
  activeDocument,
  activeEditor,
  folders,
  filterMode,
  activeFolderId,
  documentsRef,
  selectedDocumentIdRef,
  pinningDocumentIdsRef,
  localDraftAvailable,
  mediaUploading,
  persistDraft,
  applyDocumentRecord,
  removeDocumentRecords,
  selectDocumentState,
  refresh,
  updateDocumentDraft,
  clearDocumentDraft,
  setDocumentConflict,
  setDocumentRecoveryPending,
  setEditorReloadKey,
  setLocalDraftAvailable,
  setLocalDraftError,
  setTags,
  setTagInput,
  setPinningDocumentIds,
  setFilterMode,
  setActiveFolderId,
  setActiveTag,
  setSearchQuery,
  setMobileFileDrawerOpen,
  setMobileMoreOpen,
  setMobileSearchOpen,
  setMobileListView,
  setError,
  setNotice,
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
      // Keep the existing selection unless the caller explicitly requested navigation.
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
    if (mediaUploading) {
      setError('媒体上传完成后再删除笔记。')
      return
    }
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

  const addTags = useCallback((rawValue: string) => {
    const additions = normalizeTags(rawValue)
    if (!additions.length) return
    setTags((current) => [...new Set([...current, ...additions])].slice(0, 12))
    setTagInput('')
  }, [setTags, setTagInput])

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
      if (!updated.is_archived && filterMode === 'archived') setFilterMode('all')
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

  const restoreLocalDraft = useCallback(() => {
    if (!activeDocument || !localDraftAvailable) return
    const outdated = localDraftAvailable.base_version !== activeDocument.version
    if (outdated && !window.confirm('本机草稿基于云端旧版本（本地版本 ' + localDraftAvailable.base_version + '，当前云端版本 ' + activeDocument.version + '）。恢复后需要你手动确认保存，保存可能覆盖云端当前内容。确定恢复到编辑器？')) return
    updateDocumentDraft(activeDocument.id, (draft) => ({
      ...draft,
      title: localDraftAvailable.title,
      contentJson: localDraftAvailable.content_json,
      tags: [...(localDraftAvailable.tags ?? [])],
    }))
    if (activeEditor && !activeEditor.isDestroyed) {
      activeEditor.commands.setContent(localDraftAvailable.content_json, { emitUpdate: false })
    }
    setLocalDraftAvailable(null)
    setDocumentConflict(activeDocument.id, false)
    setDocumentRecoveryPending(activeDocument.id, true)
    setNotice('本机草稿已恢复到编辑器。请检查内容后，点击“确认保存恢复草稿”或按 Ctrl / ⌘ + S。')
    setError('')
  }, [
    activeDocument,
    localDraftAvailable,
    updateDocumentDraft,
    activeEditor,
    setLocalDraftAvailable,
    setDocumentConflict,
    setDocumentRecoveryPending,
    setNotice,
    setError,
  ])

  const discardLocalDraft = useCallback(async () => {
    if (!localDraftAvailable) return
    try {
      await deleteOfflineDraft(userId, localDraftAvailable.document_id)
      setLocalDraftAvailable(null)
      setLocalDraftError('')
      setNotice('本机草稿已丢弃')
    } catch (draftError) {
      setLocalDraftError('无法删除本机草稿：' + getErrorMessage(draftError))
    }
  }, [localDraftAvailable, userId, setLocalDraftAvailable, setLocalDraftError, setNotice])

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

  const loadCloudVersion = useCallback(async () => {
    if (mediaUploading) {
      setError('媒体上传完成后再载入云端版本。')
      return
    }
    const targetDocumentId = activeDocument?.id
    if (!targetDocumentId) return
    if (!window.confirm('载入云端版本会放弃当前本地草稿，是否继续？')) return
    await deleteOfflineDraft(userId, targetDocumentId).catch(() => undefined)
    await refresh(true)
    clearDocumentDraft(targetDocumentId)
    setLocalDraftAvailable(null)
    setDocumentRecoveryPending(targetDocumentId, false)
    setEditorReloadKey((current) => current + 1)
    setDocumentConflict(targetDocumentId, false)
    setError('')
    setNotice('已载入云端最新版本')
  }, [
    mediaUploading,
    activeDocument?.id,
    userId,
    refresh,
    clearDocumentDraft,
    setLocalDraftAvailable,
    setDocumentRecoveryPending,
    setEditorReloadKey,
    setDocumentConflict,
    setError,
    setNotice,
  ])

  return {
    createDocument,
    deleteDocument,
    toggleArchive,
    restoreLocalDraft,
    discardLocalDraft,
    toggleFavorite,
    togglePinned,
    moveDocument,
    loadCloudVersion,
    addTags,
  }
}
