import { useCallback, useEffect, useState, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { runDocumentSaveOnce } from '../services/documentSaveRegistry'
import { hasUnsavedDocumentChanges } from '../services/documentDraftState'
import { deleteOfflineDraftIfMatches, saveOfflineDraft } from '../services/offlineDrafts'
import {
  completeEmbeddedMediaCleanup,
  stageDocumentMediaCleanup,
} from '../services/embeddedMediaState'
import { removeEmbeddedMediaObjects } from '../services/attachments'
import { updateKnowledgeDocument } from '../services/knowledge'
import type { KnowledgeDocument, TiptapDocument } from '../types'
import { getErrorMessage } from '../services/workspacePresentation'

type WorkspaceDocumentDraftRef = MutableRefObject<{
  documentId: string | null
  hasChanges: boolean
  version: number
}>

type MediaTrackingRef = MutableRefObject<Set<string>>

export interface UseWorkspaceDocumentPersistenceOptions {
  client: SupabaseClient
  userId: string
  activeDocument: KnowledgeDocument | null
  selectedDocumentId: string | null
  selectedDocumentIdRef: MutableRefObject<string | null>
  draftRef: WorkspaceDocumentDraftRef
  title: string
  contentJson: TiptapDocument
  tags: string[]
  conflict: boolean
  recoveryPending: boolean
  mediaUploading: boolean
  bulkDeleting: boolean
  isOnline: boolean
  savingDocumentIds: string[]
  savingDocumentIdsRef: MutableRefObject<Set<string>>
  savingPromisesRef: MutableRefObject<Map<string, Promise<boolean>>>
  uncommittedMediaPathsRef: MediaTrackingRef
  pendingMediaRemovalPathsRef: MediaTrackingRef
  setIsOnline: Dispatch<SetStateAction<boolean>>
  setSavingDocumentIds: Dispatch<SetStateAction<string[]>>
  setError: Dispatch<SetStateAction<string>>
  setNotice: Dispatch<SetStateAction<string>>
  setDocumentConflict: (documentId: string, value: boolean) => void
  setDocumentRecoveryPending: (documentId: string, value: boolean) => void
  applyDocumentRecord: (document: KnowledgeDocument) => void
}

/**
 * Coordinates local draft durability and version-guarded cloud persistence.
 * The save callback intentionally never writes its captured snapshot back into
 * the active editor draft; newer keystrokes during an in-flight save stay dirty.
 */
export function useWorkspaceDocumentPersistence({
  client,
  userId,
  activeDocument,
  selectedDocumentId,
  selectedDocumentIdRef,
  draftRef,
  title,
  contentJson,
  tags,
  conflict,
  recoveryPending,
  mediaUploading,
  bulkDeleting,
  isOnline,
  savingDocumentIds,
  savingDocumentIdsRef,
  savingPromisesRef,
  uncommittedMediaPathsRef,
  pendingMediaRemovalPathsRef,
  setIsOnline,
  setSavingDocumentIds,
  setError,
  setNotice,
  setDocumentConflict,
  setDocumentRecoveryPending,
  applyDocumentRecord,
}: UseWorkspaceDocumentPersistenceOptions) {
  const [localDraftSaving, setLocalDraftSaving] = useState(false)
  const [localDraftError, setLocalDraftError] = useState('')

  const saving = Boolean(activeDocument && savingDocumentIds.includes(activeDocument.id))
  const hasChanges = Boolean(activeDocument && hasUnsavedDocumentChanges(
    { title, contentJson, tags },
    {
      title: activeDocument.title,
      contentJson: activeDocument.content_json,
      tags: activeDocument.tags ?? [],
    },
  ))

  // This ref is synchronously current so Realtime handlers can observe keystrokes
  // before React commits the corresponding state update.
  draftRef.current = {
    documentId: selectedDocumentId,
    hasChanges,
    version: activeDocument?.version ?? 0,
  }

  const preserveActiveDraftLocally = useCallback(() => {
    if (!activeDocument || !hasChanges) return
    void saveOfflineDraft(
      userId,
      activeDocument.id,
      activeDocument.version,
      title,
      contentJson,
      tags,
    ).catch((draftError: unknown) => {
      setLocalDraftError('本机草稿保存失败：' + getErrorMessage(draftError))
    })
  }, [activeDocument, hasChanges, userId, title, contentJson, tags])

  const persistDraft = useCallback((confirmRecovery = false, showSaveNotice = false): Promise<boolean> => {
    if (!activeDocument) return Promise.resolve(true)
    const documentId = activeDocument.id
    const inFlightSave = savingPromisesRef.current.get(documentId)
    if (inFlightSave) {
      if (!showSaveNotice) return inFlightSave
      return inFlightSave.then((saved) => {
        if (saved && selectedDocumentIdRef.current === documentId) {
          setNotice(navigator.onLine ? '已保存到云端' : '当前离线：修改已保存在本机，联网后会尝试同步。')
        }
        return saved
      })
    }
    if (mediaUploading) return Promise.resolve(false)
    if (!hasChanges) return Promise.resolve(true)
    if (recoveryPending && !confirmRecovery) return Promise.resolve(false)
    if (conflict) return Promise.resolve(false)
    if (!title.trim()) {
      setError('笔记标题不能为空。')
      return Promise.resolve(false)
    }

    const saveTitle = title.trim()
    const saveContent = contentJson
    const saveTags = [...tags]
    const baseVersion = activeDocument.version
    const sourceDocument = activeDocument

    return runDocumentSaveOnce(savingPromisesRef.current, documentId, async () => {
      let localSaved = false
      try {
        await saveOfflineDraft(userId, documentId, baseVersion, saveTitle, saveContent, saveTags)
        localSaved = true
        setLocalDraftError('')
      } catch (draftError) {
        setLocalDraftError('本机草稿保存失败：' + getErrorMessage(draftError))
        if (!navigator.onLine) return false
      }

      if (!navigator.onLine) {
        if (!localSaved) return false
        setDocumentRecoveryPending(documentId, false)
        if (showSaveNotice) setNotice('当前离线：修改已保存在本机，联网后会尝试同步。')
        return true
      }

      savingDocumentIdsRef.current.add(documentId)
      setSavingDocumentIds((current) => current.includes(documentId) ? current : [...current, documentId])
      setError('')
      try {
        const updated = await updateKnowledgeDocument(client, userId, sourceDocument, {
          title: saveTitle,
          content_json: saveContent,
          tags: saveTags,
        })
        if (!updated) {
          if (selectedDocumentIdRef.current === documentId) {
            setDocumentConflict(documentId, true)
            setError('检测到这篇笔记已在其他窗口或设备更新。本地内容已保留，请载入云端版本或检查本机草稿。')
          }
          return false
        }
        if (draftRef.current.documentId === documentId) {
          draftRef.current.version = Math.max(draftRef.current.version, updated.version)
        }
        applyDocumentRecord(updated)
        // Do not write the captured save snapshot back into the editable draft:
        // newer keystrokes typed during the request must remain pending.
        setDocumentRecoveryPending(documentId, false)

        const pendingForDocument = stageDocumentMediaCleanup({
          userId,
          documentId,
          previousContent: sourceDocument.content_json,
          nextContent: saveContent,
          tracking: {
            uncommittedPaths: uncommittedMediaPathsRef.current,
            pendingRemovalPaths: pendingMediaRemovalPathsRef.current,
          },
        })
        if (pendingForDocument.length > 0) {
          try {
            await removeEmbeddedMediaObjects(client, userId, documentId, pendingForDocument)
            completeEmbeddedMediaCleanup(pendingForDocument, pendingMediaRemovalPathsRef.current)
          } catch (cleanupError) {
            setError('笔记已保存，但已移除的图片或附件未能从云端清理：' + getErrorMessage(cleanupError))
          }
        }
        try {
          await deleteOfflineDraftIfMatches(userId, documentId, saveTitle, saveContent, saveTags)
          setLocalDraftError('')
        } catch (draftError) {
          setLocalDraftError('云端已保存，但本机草稿未能清理：' + getErrorMessage(draftError))
        }
        if (showSaveNotice && selectedDocumentIdRef.current === documentId) setNotice('已保存到云端')
        return true
      } catch (saveError) {
        setError('云端保存失败；本机草稿已保留。' + getErrorMessage(saveError))
        return false
      } finally {
        savingDocumentIdsRef.current.delete(documentId)
        setSavingDocumentIds((current) => current.filter((id) => id !== documentId))
      }
    })
  }, [
    activeDocument,
    client,
    userId,
    hasChanges,
    recoveryPending,
    conflict,
    title,
    contentJson,
    tags,
    mediaUploading,
    applyDocumentRecord,
    setDocumentConflict,
    setDocumentRecoveryPending,
  ])

  useEffect(() => {
    if (!activeDocument || !hasChanges || conflict || recoveryPending || bulkDeleting) return
    const timer = window.setTimeout(() => { void persistDraft() }, 900)
    return () => window.clearTimeout(timer)
  }, [
    activeDocument?.id,
    activeDocument?.version,
    hasChanges,
    title,
    contentJson,
    tags,
    conflict,
    recoveryPending,
    bulkDeleting,
    persistDraft,
  ])

  useEffect(() => {
    if (!activeDocument || !hasChanges || bulkDeleting) return
    let cancelled = false
    setLocalDraftSaving(true)
    const timer = window.setTimeout(() => {
      void saveOfflineDraft(userId, activeDocument.id, activeDocument.version, title, contentJson, tags)
        .then(() => { if (!cancelled) setLocalDraftError('') })
        .catch((draftError: unknown) => {
          if (!cancelled) setLocalDraftError('本机草稿保存失败：' + getErrorMessage(draftError))
        })
        .finally(() => { if (!cancelled) setLocalDraftSaving(false) })
    }, 350)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      setLocalDraftSaving(false)
    }
  }, [activeDocument?.id, activeDocument?.version, hasChanges, title, contentJson, tags, userId, bulkDeleting])

  useEffect(() => {
    function onOnline() {
      setIsOnline(true)
      setNotice('网络已恢复，正在同步本机修改…')
      void persistDraft()
    }
    function onOffline() {
      setIsOnline(false)
      setNotice('网络已断开：可以继续编辑，草稿会保存在本机。')
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [persistDraft, setIsOnline, setNotice])

  return {
    saving,
    hasChanges,
    persistDraft,
    preserveActiveDraftLocally,
    localDraftSaving,
    localDraftError,
    setLocalDraftError,
  }
}
