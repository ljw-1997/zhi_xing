import { useCallback, useRef, useState, type MutableRefObject } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Editor } from '@tiptap/core'
import {
  removeEmbeddedMediaObjects,
  uploadEmbeddedMedia,
  uploadKnowledgeAttachment,
} from '../services/attachments'
import {
  collectEmbeddedMediaPaths,
} from '../services/embeddedMediaMetadata'
import type { StorageUploadProgress } from '../services/storageUpload'
import type { KnowledgeDocument } from '../types'
import { getErrorMessage } from '../services/workspacePresentation'

export interface WorkspaceMediaDraftRef {
  current: {
    documentId: string | null
    hasChanges: boolean
    version: number
  }
}

export interface UseWorkspaceMediaOptions {
  client: SupabaseClient
  userId: string
  activeDocument: KnowledgeDocument | null
  activeEditor: Editor | null
  selectedDocumentIdRef: MutableRefObject<string | null>
  draftRef: WorkspaceMediaDraftRef
  conflict: boolean
  recoveryPending: boolean
  isOnline: boolean
  onError: (message: string) => void
  onNotice: (message: string) => void
  onAttachmentUploaded: () => void
}

export function useWorkspaceMedia({
  client,
  userId,
  activeDocument,
  activeEditor,
  selectedDocumentIdRef,
  draftRef,
  conflict,
  recoveryPending,
  isOnline,
  onError,
  onNotice,
  onAttachmentUploaded,
}: UseWorkspaceMediaOptions) {
  const [mediaUploading, setMediaUploading] = useState(false)
  const [mediaUploadProgress, setMediaUploadProgress] = useState<{
    fileName: string
    progress: StorageUploadProgress
  } | null>(null)
  const uncommittedMediaPathsRef = useRef(new Set<string>())
  const pendingMediaRemovalPathsRef = useRef(new Set<string>())

  const removeEmbeddedMediaFromAttachments = useCallback((path: string) => {
    if (!activeDocument || !activeEditor || activeEditor.isDestroyed ||
      activeEditor.isEditable === false || conflict || recoveryPending || mediaUploading) {
      throw new Error('当前笔记暂不可删除正文媒体，请先完成同步或恢复操作。')
    }

    const matches: Array<{ from: number; to: number }> = []
    activeEditor.state.doc.descendants((node, position) => {
      if ((node.type.name === 'embeddedImage' || node.type.name === 'embeddedAttachment') &&
        node.attrs.path === path) {
        matches.push({ from: position, to: position + node.nodeSize })
      }
    })
    if (matches.length === 0) {
      throw new Error('此媒体已不在当前正文中，请刷新附件列表后重试。')
    }

    let transaction = activeEditor.state.tr
    for (const match of matches.sort((left, right) => right.from - left.from)) {
      transaction = transaction.delete(match.from, match.to)
    }
    activeEditor.view.dispatch(transaction)
    activeEditor.view.focus()
  }, [activeDocument, activeEditor, conflict, recoveryPending, mediaUploading])

  const insertMediaFiles = useCallback(async (
    files: File[],
    kind: 'image' | 'attachment',
    selection: { from: number; to: number } | null,
    sourceEditor: Editor,
  ) => {
    if (!files.length) return
    if (!activeDocument || sourceEditor.isDestroyed ||
      selectedDocumentIdRef.current !== activeDocument.id) {
      onError('笔记已切换，请在当前笔记中重新插入媒体。')
      return
    }
    if (!isOnline) {
      onError('当前离线，不能上传图片或附件。')
      return
    }

    const targetDocumentId = activeDocument.id
    const targetEditor = sourceEditor
    setMediaUploading(true)
    setMediaUploadProgress(null)

    // Toolbar attachments are standalone Storage files. They never become
    // Tiptap nodes and therefore do not dirty or save the note body.
    if (kind === 'attachment') {
      try {
        const failures: string[] = []
        let uploadedCount = 0

        for (const file of files) {
          try {
            await uploadKnowledgeAttachment(
              client,
              userId,
              targetDocumentId,
              file,
              (progress) => setMediaUploadProgress({ fileName: file.name, progress }),
            )
            uploadedCount += 1
          } catch (uploadError) {
            failures.push(file.name + '：' + getErrorMessage(uploadError))
          }
        }

        if (uploadedCount > 0) {
          if (selectedDocumentIdRef.current === targetDocumentId && !targetEditor.isDestroyed) {
            onAttachmentUploaded()
            onNotice('已添加 ' + uploadedCount + ' 个附件到底部附件区')
          } else {
            onNotice('已添加 ' + uploadedCount + ' 个附件到原笔记的附件区；切换回该笔记即可查看')
          }
        }
        if (failures.length > 0) {
          onError('部分附件上传失败：' + failures.join('；'))
        }
      } finally {
        setMediaUploading(false)
        setMediaUploadProgress(null)
      }
      return
    }

    async function removeUninsertedMedia(paths: string[], message: string): Promise<boolean> {
      const uniquePaths = [...new Set(paths)]
      if (uniquePaths.length === 0) return true
      for (const path of uniquePaths) {
        uncommittedMediaPathsRef.current.delete(path)
        pendingMediaRemovalPathsRef.current.add(path)
      }
      try {
        await removeEmbeddedMediaObjects(client, userId, targetDocumentId, uniquePaths)
        for (const path of uniquePaths) pendingMediaRemovalPathsRef.current.delete(path)
        return true
      } catch (cleanupError) {
        onError(message + '云端文件清理失败：' + getErrorMessage(cleanupError))
        return false
      }
    }

    try {
      const nodes: Array<Record<string, unknown>> = []
      const uploadedPaths: string[] = []
      const failures: string[] = []

      for (const file of files) {
        try {
          const uploaded = await uploadEmbeddedMedia(
            client,
            userId,
            targetDocumentId,
            file,
            'image',
            (progress) => setMediaUploadProgress({ fileName: file.name, progress }),
          )
          uncommittedMediaPathsRef.current.add(uploaded.path)
          uploadedPaths.push(uploaded.path)
          nodes.push({
            type: 'embeddedImage',
            attrs: {
              path: uploaded.path,
              name: uploaded.name,
              mimeType: uploaded.contentType,
              alt: uploaded.name,
              size: uploaded.size,
              width: 100,
            },
          })
        } catch (uploadError) {
          failures.push(file.name + '：' + getErrorMessage(uploadError))
        }
      }

      if (nodes.length > 0) {
        if (targetEditor.isDestroyed || draftRef.current.documentId !== targetDocumentId) {
          await removeUninsertedMedia(uploadedPaths, '笔记已切换，未插入图片的')
          return
        }

        let insertionError: unknown = null
        try {
          const insertChain = targetEditor.chain().focus()
          if (selection && selection.from >= 0 && selection.from <= selection.to &&
            selection.to <= targetEditor.state.doc.content.size) {
            insertChain.setTextSelection(selection)
          }
          insertChain.insertContent(nodes).run()
        } catch (error) {
          insertionError = error
        }

        const referencedPaths = collectEmbeddedMediaPaths(targetEditor.getJSON())
        const insertedPaths = uploadedPaths.filter((path) => referencedPaths.has(path))
        const unusedPaths = uploadedPaths.filter((path) => !referencedPaths.has(path))
        const cleanupSucceeded = unusedPaths.length === 0
          ? true
          : await removeUninsertedMedia(unusedPaths, '未能插入正文的图片')
        const insertionDetail = insertionError ? '插入正文时发生错误：' + getErrorMessage(insertionError) : ''
        if (insertedPaths.length === uploadedPaths.length && uploadedPaths.length > 0) {
          onNotice('已插入 ' + insertedPaths.length + ' 张图片')
        } else if (insertedPaths.length > 0 && cleanupSucceeded) {
          onError('部分图片未能写入正文，未使用的云端文件已回收。' + (insertionDetail ? ' ' + insertionDetail : ''))
        } else if (insertedPaths.length === 0 && cleanupSucceeded) {
          onError('图片未能插入正文，未使用的云端文件已回收。' + (insertionDetail ? ' ' + insertionDetail : ''))
        }
      }

      if (failures.length > 0) {
        onError('部分图片上传失败：' + failures.join('；'))
      }
    } finally {
      setMediaUploading(false)
      setMediaUploadProgress(null)
    }
  }, [
    activeDocument,
    client,
    userId,
    selectedDocumentIdRef,
    isOnline,
    draftRef,
    onError,
    onNotice,
    onAttachmentUploaded,
  ])

  return {
    mediaUploading,
    mediaUploadProgress,
    uncommittedMediaPathsRef,
    pendingMediaRemovalPathsRef,
    insertMediaFiles,
    removeEmbeddedMediaFromAttachments,
  }
}
