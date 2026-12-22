import { lazy, Suspense, type FormEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FolderPlus, LogOut, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react'
import type { KnowledgeDocumentListItem } from '../types'

const DataManagementDialog = lazy(async () => {
  const module = await import('./DataManagementDialog')
  return { default: module.DataManagementDialog }
})

export interface KnowledgeWorkspaceDialogsProps {
  client: SupabaseClient
  userId: string
  userEmail?: string | null
  isOnline: boolean

  mobileMoreOpen: boolean
  onCloseMobileMore: () => void
  onOpenDataManagerFromMore: () => void
  onSignOut: () => void
  onCheckForUpdates?: () => void

  showDataDialog: boolean
  onCloseDataDialog: () => void
  onNotify: (message: string, type: 'success' | 'error') => void
  onDataRestored: () => Promise<void>

  showBulkDeleteDialog: boolean
  selectedNotesForDeletion: KnowledgeDocumentListItem[]
  selectedDocumentId: string | null
  bulkDeleting: boolean
  onCloseBulkDeleteDialog: () => void
  onConfirmBulkDelete: () => void

  showFolderDialog: boolean
  editingFolderId: string | null
  folderName: string
  folderBusy: boolean
  onCloseFolderDialog: () => void
  onFolderNameChange: (value: string) => void
  onSubmitFolder: (event: FormEvent<HTMLFormElement>) => void
  onCancelFolderDialog: () => void
}

export function KnowledgeWorkspaceDialogs({
  client,
  userId,
  userEmail,
  isOnline,
  mobileMoreOpen,
  onCloseMobileMore,
  onOpenDataManagerFromMore,
  onSignOut,
  onCheckForUpdates,
  showDataDialog,
  onCloseDataDialog,
  onNotify,
  onDataRestored,
  showBulkDeleteDialog,
  selectedNotesForDeletion,
  selectedDocumentId,
  bulkDeleting,
  onCloseBulkDeleteDialog,
  onConfirmBulkDelete,
  showFolderDialog,
  editingFolderId,
  folderName,
  folderBusy,
  onCloseFolderDialog,
  onFolderNameChange,
  onSubmitFolder,
  onCancelFolderDialog,
}: KnowledgeWorkspaceDialogsProps) {
  return <>
    {mobileMoreOpen && <div className="mobile-more-layer">
      <button type="button" className="mobile-more-backdrop" onClick={onCloseMobileMore} aria-label="关闭更多菜单"/>
      <section className="mobile-more-sheet" role="dialog" aria-modal="true" aria-label="更多操作">
        <div className="mobile-more-heading"><strong>更多</strong><button type="button" onClick={onCloseMobileMore} aria-label="关闭"><X size={17}/></button></div>
        <div className="mobile-more-account">
          <span className="avatar">{(userEmail ?? '知').slice(0, 1).toUpperCase()}</span>
          <div><strong>{userEmail}</strong><small>{isOnline ? '在线同步与实时通知已启用' : '离线编辑 · 本机草稿'}</small></div>
        </div>
        {onCheckForUpdates && <button type="button" className="mobile-more-action" onClick={() => { onCloseMobileMore(); onCheckForUpdates() }}><RefreshCw size={18}/><span>检查更新</span></button>}
        <button type="button" className="mobile-more-action" onClick={onOpenDataManagerFromMore}><ShieldCheck size={18}/><span>数据与备份</span></button>
        <button type="button" className="mobile-more-action danger" onClick={onSignOut}><LogOut size={18}/><span>退出账号</span></button>
      </section>
    </div>}

    {showDataDialog && <Suspense fallback={<div className="dialog-backdrop data-manager-backdrop" role="presentation"><section className="data-manager-dialog" role="status">正在加载数据与备份…</section></div>}>
      <DataManagementDialog
        client={client}
        userId={userId}
        onNotify={onNotify}
        onClose={onCloseDataDialog}
        onRestored={onDataRestored}
      />
    </Suspense>}

    {showBulkDeleteDialog && <div className="dialog-backdrop bulk-delete-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !bulkDeleting) onCloseBulkDeleteDialog()
    }}>
      <section className="folder-dialog bulk-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="bulk-delete-title" aria-describedby="bulk-delete-description">
        <div className="dialog-heading">
          <div className="dialog-icon bulk-delete-icon"><Trash2 size={19}/></div>
          <button type="button" onClick={onCloseBulkDeleteDialog} disabled={bulkDeleting} aria-label="关闭"><X size={18}/></button>
        </div>
        <h2 id="bulk-delete-title">永久删除 {selectedNotesForDeletion.length} 篇笔记？</h2>
        <p id="bulk-delete-description">所选笔记、云端附件和本机草稿将一并删除，且无法恢复。</p>
        {selectedNotesForDeletion.some((document) => document.id === selectedDocumentId) && <p className="bulk-delete-current-warning">包含当前打开的笔记，其未保存修改也会一并删除。</p>}
        <div className="dialog-actions">
          <button type="button" className="dialog-cancel" onClick={onCloseBulkDeleteDialog} disabled={bulkDeleting}>再检查一下</button>
          <button type="button" className="bulk-delete-confirm" onClick={onConfirmBulkDelete} disabled={bulkDeleting || selectedNotesForDeletion.length === 0}>
            {bulkDeleting ? '正在删除…' : '永久删除 ' + selectedNotesForDeletion.length + ' 篇'}
          </button>
        </div>
      </section>
    </div>}

    {showFolderDialog && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onCloseFolderDialog()
    }}>
      <section className="folder-dialog" role="dialog" aria-modal="true" aria-labelledby="folder-dialog-title">
        <div className="dialog-heading">
          <div className="dialog-icon"><FolderPlus size={19}/></div>
          <button onClick={onCloseFolderDialog} aria-label="关闭"><X size={18}/></button>
        </div>
        <h2 id="folder-dialog-title">{editingFolderId ? '重命名文件夹' : '创建文件夹'}</h2>
        <p>{editingFolderId ? '修改文件夹名称，不会影响其中的笔记。' : '用文件夹整理不同主题的笔记。'}</p>
        <form onSubmit={onSubmitFolder}>
          <label htmlFor="folder-name">文件夹名称</label>
          <input
            id="folder-name"
            autoFocus
            maxLength={60}
            value={folderName}
            onChange={(event) => onFolderNameChange(event.target.value)}
            placeholder="例如：工作、阅读、灵感"
            required
          />
          <div className="dialog-actions">
            <button type="button" className="dialog-cancel" onClick={onCancelFolderDialog}>取消</button>
            <button type="submit" className="dialog-confirm" disabled={folderBusy || !folderName.trim()}>
              {folderBusy ? '正在保存…' : editingFolderId ? '保存名称' : '创建文件夹'}
            </button>
          </div>
        </form>
      </section>
    </div>}
  </>
}
