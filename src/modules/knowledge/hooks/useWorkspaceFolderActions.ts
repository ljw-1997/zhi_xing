import { useCallback, type Dispatch, type FormEvent, type SetStateAction } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  createKnowledgeFolder,
  removeKnowledgeFolder,
  updateKnowledgeFolder,
} from '../services/knowledge'
import type { KnowledgeFolder } from '../types'
import { getErrorMessage } from '../services/workspacePresentation'
import type { WorkspaceFilterMode } from '../components/KnowledgeSidebar'

export interface UseWorkspaceFolderActionsOptions {
  client: SupabaseClient
  userId: string
  activeFolderId: string | null
  editingFolderId: string | null
  folderName: string
  persistDraft: () => Promise<boolean>
  refresh: (silent?: boolean) => Promise<boolean>
  setFolders: Dispatch<SetStateAction<KnowledgeFolder[]>>
  setFilterMode: Dispatch<SetStateAction<WorkspaceFilterMode>>
  setActiveFolderId: Dispatch<SetStateAction<string | null>>
  setActiveTag: Dispatch<SetStateAction<string | null>>
  setFolderName: Dispatch<SetStateAction<string>>
  setEditingFolderId: Dispatch<SetStateAction<string | null>>
  setFolderBusy: Dispatch<SetStateAction<boolean>>
  setShowFolderDialog: Dispatch<SetStateAction<boolean>>
  setError: Dispatch<SetStateAction<string>>
  setNotice: Dispatch<SetStateAction<string>>
}

export function useWorkspaceFolderActions({
  client,
  userId,
  activeFolderId,
  editingFolderId,
  folderName,
  persistDraft,
  refresh,
  setFolders,
  setFilterMode,
  setActiveFolderId,
  setActiveTag,
  setFolderName,
  setEditingFolderId,
  setFolderBusy,
  setShowFolderDialog,
  setError,
  setNotice,
}: UseWorkspaceFolderActionsOptions) {
  const openFolderDialog = useCallback((folder?: KnowledgeFolder) => {
    setEditingFolderId(folder?.id ?? null)
    setFolderName(folder?.name ?? '')
    setError('')
    setShowFolderDialog(true)
  }, [setEditingFolderId, setFolderName, setError, setShowFolderDialog])

  const createFolder = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const normalizedName = folderName.trim()
    if (!normalizedName) return
    setFolderBusy(true)
    setError('')
    try {
      if (editingFolderId) {
        const updated = await updateKnowledgeFolder(client, userId, editingFolderId, normalizedName)
        setFolders((current) => current.map((folder) => folder.id === updated.id ? updated : folder)
          .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')))
        setNotice('文件夹名称已更新')
      } else {
        const created = await createKnowledgeFolder(client, userId, normalizedName)
        setFolders((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')))
        setFilterMode('folder')
        setActiveFolderId(created.id)
        setActiveTag(null)
        setNotice('文件夹已创建')
      }
      setFolderName('')
      setEditingFolderId(null)
      setShowFolderDialog(false)
    } catch (folderError) {
      setError((editingFolderId ? '修改文件夹名称失败：' : '创建文件夹失败：') + getErrorMessage(folderError))
    } finally {
      setFolderBusy(false)
    }
  }, [
    folderName,
    editingFolderId,
    client,
    userId,
    setFolders,
    setFilterMode,
    setActiveFolderId,
    setActiveTag,
    setFolderName,
    setEditingFolderId,
    setShowFolderDialog,
    setFolderBusy,
    setError,
    setNotice,
  ])

  const deleteFolder = useCallback(async (folder: KnowledgeFolder) => {
    if (!window.confirm('删除文件夹「' + folder.name + '」？其中的笔记会保留，并移至未分类。')) return
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    try {
      await removeKnowledgeFolder(client, userId, folder.id)
      setFolders((current) => current.filter((item) => item.id !== folder.id))
      await refresh(true)
      if (activeFolderId === folder.id) {
        setActiveFolderId(null)
        setFilterMode('all')
      }
      setNotice('文件夹已删除，笔记已保留')
    } catch (folderError) {
      setError('删除文件夹失败：' + getErrorMessage(folderError))
    }
  }, [
    persistDraft,
    client,
    userId,
    setError,
    setFolders,
    refresh,
    activeFolderId,
    setActiveFolderId,
    setFilterMode,
    setNotice,
  ])

  return { openFolderDialog, createFolder, deleteFolder }
}
