import { useCallback, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  removeKnowledgeAttachments,
  removeKnowledgeDocuments,
} from '../services/attachments'
import { removeKnowledgeDocuments as removeKnowledgeDocumentRows } from '../services/knowledge'
import { deleteOfflineDraft } from '../services/offlineDrafts'
import { forgetDocumentMediaTracking } from '../services/embeddedMediaState'
import type { KnowledgeDocumentListItem } from '../types'
import type { OfflineDraft } from '../services/offlineDrafts'
import { getErrorMessage } from '../services/workspacePresentation'

type Ref<T> = MutableRefObject<T>
type MediaPathRefs = {
  uncommittedPaths: Set<string>
  pendingRemovalPaths: Set<string>
}

export interface UseWorkspaceBulkDeleteOptions {
  client: SupabaseClient
  userId: string
  selectedNoteIds: string[]
  pagedDocuments: KnowledgeDocumentListItem[]
  allVisibleNotesSelected: boolean
  mediaUploading: boolean
  selectedDocumentIdRef: Ref<string | null>
  documentsRef: Ref<KnowledgeDocumentListItem[]>
  savingPromisesRef: Ref<Map<string, Promise<boolean>>>
  localDraftAvailable: OfflineDraft | null
  uncommittedMediaPathsRef: Ref<Set<string>>
  pendingMediaRemovalPathsRef: Ref<Set<string>>
  setSelectedNoteIds: Dispatch<SetStateAction<string[]>>
  setNoteSelectionMode: Dispatch<SetStateAction<boolean>>
  setShowBulkDeleteDialog: Dispatch<SetStateAction<boolean>>
  setBulkDeleting: Dispatch<SetStateAction<boolean>>
  setLocalDraftAvailable: Dispatch<SetStateAction<OfflineDraft | null>>
  setDocumentDrafts: Dispatch<SetStateAction<Record<string, unknown>>>
  setConflictsByDocumentId: Dispatch<SetStateAction<Record<string, boolean>>>
  setRecoveryPendingByDocumentId: Dispatch<SetStateAction<Record<string, boolean>>>
  removeDocumentRecords: (documentIds: string[]) => void
  selectDocumentState: (documentId: string | null) => void
  onActiveDocumentRemoved: (removedIds: Set<string>) => void
  setError: Dispatch<SetStateAction<string>>
  setNotice: Dispatch<SetStateAction<string>>
}

export function useWorkspaceBulkDelete({
  client,
  userId,
  selectedNoteIds,
  pagedDocuments,
  allVisibleNotesSelected,
  mediaUploading,
  selectedDocumentIdRef,
  documentsRef,
  savingPromisesRef,
  localDraftAvailable,
  uncommittedMediaPathsRef,
  pendingMediaRemovalPathsRef,
  setSelectedNoteIds,
  setNoteSelectionMode,
  setShowBulkDeleteDialog,
  setBulkDeleting,
  setLocalDraftAvailable,
  setDocumentDrafts,
  setConflictsByDocumentId,
  setRecoveryPendingByDocumentId,
  removeDocumentRecords,
  selectDocumentState,
  onActiveDocumentRemoved,
  setError,
  setNotice,
}: UseWorkspaceBulkDeleteOptions) {
  const [bulkDeleting, setBulkDeletingLocal] = useState(false)

  const toggleNoteSelection = useCallback((documentId: string) => {
    setSelectedNoteIds((current) => current.includes(documentId)
      ? current.filter((id) => id !== documentId)
      : [...current, documentId])
  }, [setSelectedNoteIds])

  const toggleVisibleNoteSelection = useCallback(() => {
    const visibleIds = pagedDocuments.map((document) => document.id)
    if (visibleIds.length === 0) return
    setSelectedNoteIds((current) => allVisibleNotesSelected
      ? current.filter((id) => !visibleIds.includes(id))
      : [...new Set([...current, ...visibleIds])])
  }, [pagedDocuments, allVisibleNotesSelected, setSelectedNoteIds])

  const confirmDeleteSelectedNotes = useCallback(async () => {
    if (bulkDeleting || bulkDeletingLocal) return
    if (mediaUploading) {
      setError('媒体上传完成后再执行批量删除。')
      return
    }
    const targets = documentsRef.current.filter((document) => selectedNoteIds.includes(document.id))
    if (targets.length === 0) {
      setShowBulkDeleteDialog(false)
      setSelectedNoteIds([])
      return
    }
    const targetIds = targets.map((document) => document.id)
    setBulkDeleting(true)
    setBulkDeletingLocal(true)
    setError('')
    try {
      const activeDocumentId = selectedDocumentIdRef.current
      if (activeDocumentId && targetIds.includes(activeDocumentId)) {
        const inFlightSave = savingPromisesRef.current.get(activeDocumentId)
        if (inFlightSave) await inFlightSave
      }

      await removeKnowledgeDocumentRows(client, userId, targetIds)
      const removedIds = new Set(targetIds)
      removeDocumentRecords(targetIds)
      const remaining = documentsRef.current
      setDocumentDrafts((current) => {
        const next = { ...current }
        for (const documentId of targetIds) delete next[documentId]
        return next
      })
      setConflictsByDocumentId((current) => Object.fromEntries(
        Object.entries(current).filter(([documentId]) => !removedIds.has(documentId)),
      ))
      setRecoveryPendingByDocumentId((current) => Object.fromEntries(
        Object.entries(current).filter(([documentId]) => !removedIds.has(documentId)),
      ))
      if (localDraftAvailable && removedIds.has(localDraftAvailable.document_id)) {
        setLocalDraftAvailable(null)
      }
      if (removedIds.has(selectedDocumentIdRef.current ?? '')) {
        const nextActive = remaining[0] ?? null
        selectDocumentState(nextActive?.id ?? null)
        onActiveDocumentRemoved(removedIds)
      }
      forgetDocumentMediaTracking(userId, targetIds, {
        uncommittedPaths: uncommittedMediaPathsRef.current,
        pendingRemovalPaths: pendingMediaRemovalPathsRef.current,
      })

      const draftResults = await Promise.allSettled(
        targetIds.map((documentId) => deleteOfflineDraft(userId, documentId)),
      )
      const draftCleanupFailures = draftResults.filter((result) => result.status === 'rejected').length
      const attachmentCleanupFailures: string[] = []
      for (const document of targets) {
        try {
          await removeKnowledgeAttachments(client, userId, document.id)
        } catch {
          attachmentCleanupFailures.push(document.title || '未命名笔记')
        }
      }

      setNoteSelectionMode(false)
      setSelectedNoteIds([])
      setShowBulkDeleteDialog(false)
      setNotice('已永久删除 ' + targets.length + ' 篇笔记')
      setError('')
      const cleanupWarnings: string[] = []
      if (attachmentCleanupFailures.length > 0) {
        cleanupWarnings.push(attachmentCleanupFailures.length + ' 篇笔记的云端附件未能清理')
      }
      if (draftCleanupFailures > 0) {
        cleanupWarnings.push(draftCleanupFailures + ' 篇笔记的本机草稿未能清理')
      }
      if (cleanupWarnings.length > 0) {
        setError(cleanupWarnings.join('；') + '。笔记记录已删除，请稍后复核清理。')
      }
    } catch (deleteError) {
      setError('批量删除失败：' + getErrorMessage(deleteError))
    } finally {
      setBulkDeleting(false)
      setBulkDeletingLocal(false)
    }
  }, [
    bulkDeleting,
    bulkDeletingLocal,
    mediaUploading,
    documentsRef,
    selectedNoteIds,
    setError,
    setShowBulkDeleteDialog,
    setSelectedNoteIds,
    client,
    userId,
    selectedDocumentIdRef,
    savingPromisesRef,
    setBulkDeleting,
    removeDocumentRecords,
    setDocumentDrafts,
    setConflictsByDocumentId,
    setRecoveryPendingByDocumentId,
    localDraftAvailable,
    setLocalDraftAvailable,
    selectDocumentState,
    onActiveDocumentRemoved,
    uncommittedMediaPathsRef,
    pendingMediaRemovalPathsRef,
    setNoteSelectionMode,
    setNotice,
  ])

  return {
    bulkDeleting: bulkDeleting || bulkDeletingLocal,
    toggleNoteSelection,
    toggleVisibleNoteSelection,
    confirmDeleteSelectedNotes,
  }
}
