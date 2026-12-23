import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  beginDocumentRefreshRequest,
  isCurrentDocumentRefreshRequest,
} from '../services/documentRefreshRequests'
import { canAdoptRemoteDocumentDraft } from '../services/documentDraftState'
import { getPrivateRealtimeTopic, parseRealtimeTableChangeEvent } from '../services/realtimeEvents'
import { getKnowledgeDocument } from '../services/knowledge'
import type {
  KnowledgeDocument,
  KnowledgeDocumentListItem,
  TiptapDocument,
} from '../types'
import { getErrorMessage } from '../services/workspacePresentation'
import { getWorkspaceRealtimeDocumentAction } from '../services/workspaceRealtimePolicy'
import {
  hasReconnectVersionConflict,
  shouldReconcileAfterRealtimeSubscription,
} from '../services/realtimeReconnectPolicy'

export type EditableDocumentDraft = {
  documentId: string
  title: string
  contentJson: TiptapDocument
  tags: string[]
}

type WorkspaceDocumentDraftRef = MutableRefObject<Record<string, EditableDocumentDraft>>
type WorkspaceDocumentContentRef = MutableRefObject<Record<string, {
  version: number
  contentJson: TiptapDocument
}>>

export interface WorkspaceRealtimeSyncRefs {
  documentRefreshRequests: MutableRefObject<Map<string, number>>
  documents: MutableRefObject<KnowledgeDocumentListItem[]>
  documentContents: WorkspaceDocumentContentRef
  documentDrafts: WorkspaceDocumentDraftRef
  selectedDocumentId: MutableRefObject<string | null>
  draft: MutableRefObject<{
    documentId: string | null
    hasChanges: boolean
    version: number
  }>
  savingDocumentIds: MutableRefObject<Set<string>>
}

export interface WorkspaceRealtimeSyncActions {
  refresh: (silent?: boolean) => Promise<boolean>
  applyDocumentRecord: (document: KnowledgeDocument) => void
  clearDocumentDraft: (documentId: string) => void
  setDocumentConflict: (documentId: string, value: boolean) => void
  setDocumentDrafts: Dispatch<SetStateAction<Record<string, EditableDocumentDraft>>>
  setDocumentReloadKey: Dispatch<SetStateAction<number>>
  setDailyRealtimeReloadToken: Dispatch<SetStateAction<number>>
  setError: Dispatch<SetStateAction<string>>
}

export interface UseWorkspaceRealtimeSyncOptions {
  client: SupabaseClient
  accessToken: string
  userId: string
  refs: WorkspaceRealtimeSyncRefs
  actions: WorkspaceRealtimeSyncActions
}

/**
 * Owns the private Broadcast subscription and the per-document reconciliation
 * path. It deliberately receives the workspace's stable refs/callbacks so the
 * editable draft and cloud baseline remain coordinated during asynchronous
 * reads; this hook must not replace the stable Tiptap host or save snapshots.
 */
export function useWorkspaceRealtimeSync({
  client,
  accessToken,
  userId,
  refs,
  actions,
}: UseWorkspaceRealtimeSyncOptions) {
  const {
    documentRefreshRequests,
    documents,
    documentContents,
    documentDrafts,
    selectedDocumentId,
    draft,
    savingDocumentIds,
  } = refs
  const {
    refresh,
    applyDocumentRecord,
    clearDocumentDraft,
    setDocumentConflict,
    setDocumentDrafts,
    setDocumentReloadKey,
    setDailyRealtimeReloadToken,
    setError,
  } = actions

  useEffect(() => {
    client.realtime.setAuth(accessToken)
    let hasSubscribedBefore = false

    const reconcileAfterReconnect = async () => {
      const activeDocumentId = draft.current.documentId

      const refreshed = await refresh(true)
      setDailyRealtimeReloadToken((current) => current + 1)
      if (!refreshed || !activeDocumentId || draft.current.documentId !== activeDocumentId) return

      // Re-read the live draft baseline after the network request. A save that
      // completed while the refresh was in flight may have advanced our own
      // version; comparing against the pre-refresh version would be a false conflict.
      const activeBaseVersion = draft.current.version
      const activeHasLocalChanges = draft.current.hasChanges
      if (!activeHasLocalChanges) return

      const remoteDocument = documents.current.find((item) => item.id === activeDocumentId)
      if (hasReconnectVersionConflict(activeHasLocalChanges, activeBaseVersion, remoteDocument?.version ?? null)) {
        setDocumentConflict(activeDocumentId, true)
        setError('网络恢复后发现云端笔记版本已变化。本地未保存内容已保留，请先处理版本冲突。')
      }
    }

    let wasHidden = typeof document !== 'undefined' && document.visibilityState === 'hidden'
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        wasHidden = true
        return
      }
      if (wasHidden) {
        wasHidden = false
        void reconcileAfterReconnect()
      }
    }
    document.addEventListener('visibilitychange', onVisibilityChange)

    const channel = client
      .channel(getPrivateRealtimeTopic(userId), { config: { private: true } })
      .on('broadcast', { event: 'table_change' }, (message) => {
        const event = parseRealtimeTableChangeEvent(message)
        if (!event) return

        if (event.table === 'daily_records') {
          setDailyRealtimeReloadToken((current) => current + 1)
          return
        }

        if (event.table === 'knowledge_folders') {
          void refresh(true)
          return
        }

        if (event.table !== 'knowledge_documents' || !event.id) return
        const changedDocumentId = event.id
        const request = beginDocumentRefreshRequest(documentRefreshRequests.current, changedDocumentId)
        const isDelete = event.operation === 'DELETE'
        const isActiveDocument = changedDocumentId === draft.current.documentId
        const eventVersion = Number(event.version)
        const action = getWorkspaceRealtimeDocumentAction({
          isActiveDocument,
          isSavingDocument: savingDocumentIds.current.has(changedDocumentId),
          isDelete,
          eventVersion,
          activeVersion: draft.current.version,
          hasActiveChanges: draft.current.hasChanges,
        })

        if (action === 'ignore') return

        if (action === 'conflict') {
          setDocumentConflict(changedDocumentId, true)
          setError('另一设备修改或删除了当前笔记。本地草稿仍保留，请先处理版本冲突。')
          return
        }

        if (action === 'refresh-list') {
          // Deletions need a full list reconciliation. A newer event invalidates
          // older in-flight reads through the per-document request token.
          void refresh(true).then(() => {
            if (!isCurrentDocumentRefreshRequest(documentRefreshRequests.current, request)) return
            clearDocumentDraft(changedDocumentId)
            if (isActiveDocument) {
              setDocumentReloadKey((current) => current + 1)
            }
          })
          return
        }

        // INSERT/UPDATE events (including the selected document) fetch one row,
        // then reconcile the fetched cloud baseline against the live local draft.
        void getKnowledgeDocument(client, userId, changedDocumentId).then((remoteDocument) => {
          if (!isCurrentDocumentRefreshRequest(documentRefreshRequests.current, request)) return
          if (!remoteDocument) {
            // The row may have been deleted while this read was in flight.
            void refresh(true)
            return
          }

          const sourceDocument = documents.current.find((item) => item.id === changedDocumentId)
          const sourceContent = documentContents.current[changedDocumentId]
          const localDraft = documentDrafts.current[changedDocumentId]
          const isActiveNow = selectedDocumentId.current === changedDocumentId
          const activeDraftHasChanges = isActiveNow &&
            draft.current.documentId === changedDocumentId &&
            draft.current.hasChanges
          // Re-check after the network read: the user may have typed while the
          // remote row was loading. Never replace a draft that moved beyond its
          // previous cloud baseline during that interval.
          const canAdoptRemoteDraft = canAdoptRemoteDocumentDraft(
            localDraft,
            sourceDocument ? {
              title: sourceDocument.title,
              version: sourceDocument.version,
              tags: sourceDocument.tags ?? [],
            } : null,
            sourceContent,
            activeDraftHasChanges,
          )

          applyDocumentRecord(remoteDocument)

          if (localDraft && canAdoptRemoteDraft) {
            setDocumentDrafts((current) => current[changedDocumentId] ? ({
              ...current,
              [changedDocumentId]: {
                documentId: changedDocumentId,
                title: remoteDocument.title,
                contentJson: remoteDocument.content_json,
                tags: [...(remoteDocument.tags ?? [])],
              },
            }) : current)
            setDocumentConflict(changedDocumentId, false)
          } else if (!canAdoptRemoteDraft) {
            setDocumentConflict(changedDocumentId, true)
            if (isActiveNow) {
              setError('另一设备修改了当前笔记。本地草稿仍保留，请先处理版本冲突。')
            }
          }

          if (isActiveNow && canAdoptRemoteDraft) {
            setDocumentReloadKey((current) => current + 1)
          }
        }).catch((syncError: unknown) => {
          if (!isCurrentDocumentRefreshRequest(documentRefreshRequests.current, request)) return
          setError('同步另一笔记的远端变更失败：' + getErrorMessage(syncError))
        })
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          if (shouldReconcileAfterRealtimeSubscription(status, hasSubscribedBefore)) {
            void reconcileAfterReconnect()
          }
          hasSubscribedBefore = true
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setError('跨设备实时连接暂时中断，网络恢复后会重新核对云端数据。')
        }
      })

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      void client.removeChannel(channel)
    }
  }, [
    client,
    accessToken,
    userId,
    documentRefreshRequests,
    documents,
    documentContents,
    documentDrafts,
    selectedDocumentId,
    draft,
    savingDocumentIds,
    refresh,
    applyDocumentRecord,
    clearDocumentDraft,
    setDocumentConflict,
    setDocumentDrafts,
    setDocumentReloadKey,
    setDailyRealtimeReloadToken,
    setError,
  ])
}

