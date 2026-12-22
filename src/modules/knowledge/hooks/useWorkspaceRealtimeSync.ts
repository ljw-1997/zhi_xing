import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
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
import { getWorkspaceRealtimeDocumentAction } from '../services/workspaceRealtimePolicy'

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
  useEffect(() => {
    client.realtime.setAuth(accessToken)
    const channel = client
      .channel(getPrivateRealtimeTopic(userId), { config: { private: true } })
      .on('broadcast', { event: 'table_change' }, (message) => {
        const event = parseRealtimeTableChangeEvent(message)
        if (!event) return

        if (event.table === 'daily_records') {
          actions.setDailyRealtimeReloadToken((current) => current + 1)
          return
        }

        if (event.table === 'knowledge_folders') {
          void actions.refresh(true)
          return
        }

        if (event.table !== 'knowledge_documents' || !event.id) return
        const changedDocumentId = event.id
        const request = beginDocumentRefreshRequest(refs.documentRefreshRequests.current, changedDocumentId)
        const isDelete = event.operation === 'DELETE'
        const isActiveDocument = changedDocumentId === refs.draft.current.documentId
        const eventVersion = Number(event.version)
        const action = getWorkspaceRealtimeDocumentAction({
          isActiveDocument,
          isSavingDocument: refs.savingDocumentIds.current.has(changedDocumentId),
          isDelete,
          eventVersion,
          activeVersion: refs.draft.current.version,
          hasActiveChanges: refs.draft.current.hasChanges,
        })

        if (action === 'ignore') return

        if (action === 'conflict') {
          actions.setDocumentConflict(changedDocumentId, true)
          actions.setError('另一设备修改或删除了当前笔记。本地草稿仍保留，请先处理版本冲突。')
          return
        }

        if (action === 'refresh-list') {
          // Deletions need a full list reconciliation. A newer event invalidates
          // older in-flight reads through the per-document request token.
          void actions.refresh(true).then(() => {
            if (!isCurrentDocumentRefreshRequest(refs.documentRefreshRequests.current, request)) return
            actions.clearDocumentDraft(changedDocumentId)
            if (isActiveDocument) {
              actions.setDocumentReloadKey((current) => current + 1)
            }
          })
          return
        }

        // INSERT/UPDATE events (including the selected document) fetch one row,
        // then reconcile the fetched cloud baseline against the live local draft.
        void getKnowledgeDocument(client, userId, changedDocumentId).then((remoteDocument) => {
          if (!isCurrentDocumentRefreshRequest(refs.documentRefreshRequests.current, request)) return
          if (!remoteDocument) {
            // The row may have been deleted while this read was in flight.
            void actions.refresh(true)
            return
          }

          const sourceDocument = refs.documents.current.find((item) => item.id === changedDocumentId)
          const sourceContent = refs.documentContents.current[changedDocumentId]
          const localDraft = refs.documentDrafts.current[changedDocumentId]
          const isActiveNow = refs.selectedDocumentId.current === changedDocumentId
          const activeDraftHasChanges = isActiveNow &&
            refs.draft.current.documentId === changedDocumentId &&
            refs.draft.current.hasChanges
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

          actions.applyDocumentRecord(remoteDocument)

          if (localDraft && canAdoptRemoteDraft) {
            actions.setDocumentDrafts((current) => current[changedDocumentId] ? ({
              ...current,
              [changedDocumentId]: {
                documentId: changedDocumentId,
                title: remoteDocument.title,
                contentJson: remoteDocument.content_json,
                tags: [...(remoteDocument.tags ?? [])],
              },
            }) : current)
            actions.setDocumentConflict(changedDocumentId, false)
          } else if (!canAdoptRemoteDraft) {
            actions.setDocumentConflict(changedDocumentId, true)
            if (isActiveNow) {
              actions.setError('另一设备修改了当前笔记。本地草稿仍保留，请先处理版本冲突。')
            }
          }

          if (isActiveNow && canAdoptRemoteDraft) {
            actions.setDocumentReloadKey((current) => current + 1)
          }
        }).catch((syncError: unknown) => {
          if (!isCurrentDocumentRefreshRequest(refs.documentRefreshRequests.current, request)) return
          actions.setError('同步另一笔记的远端变更失败：' + getErrorMessage(syncError))
        })
      })
      .subscribe()

    return () => { void client.removeChannel(channel) }
  }, [
    client,
    accessToken,
    userId,
    refs,
    actions,
  ])
}

// Kept local to the sync controller so transport failures never leak provider
// details into the React workspace.
function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
