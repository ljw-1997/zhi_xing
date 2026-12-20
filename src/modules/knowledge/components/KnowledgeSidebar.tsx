import {
  Archive, BookOpenText, CalendarDays, Folder, FolderPlus, LogOut, Pencil, Star, Tag, Trash2, WifiOff,
} from 'lucide-react'
import type { KnowledgeDocumentListItem, KnowledgeFolder } from '../types'

export type WorkspaceModule = 'knowledge' | 'daily'
export type WorkspaceFilterMode = 'all' | 'favorites' | 'archived' | 'folder' | 'tag'

type KnowledgeSidebarProps = {
  email?: string | null
  activeModule: WorkspaceModule
  onSelectModule: (module: WorkspaceModule) => void
  filterMode: WorkspaceFilterMode
  activeFolderId: string | null
  activeTag: string | null
  documents: KnowledgeDocumentListItem[]
  folders: KnowledgeFolder[]
  availableTags: string[]
  onSelectFilter: (filter: WorkspaceFilterMode) => void
  onSelectFolder: (folderId: string | null) => void
  onSelectTag: (tag: string) => void
  onOpenFolderDialog: (folder?: KnowledgeFolder) => void
  onDeleteFolder: (folder: KnowledgeFolder) => void
  onSignOut: () => void
  onOpenMobileList: () => void
  mobileFileDrawerOpen: boolean
  onCloseMobileFileDrawer: () => void
  isOnline: boolean
}

export function KnowledgeSidebar({
  email,
  activeModule,
  onSelectModule,
  filterMode,
  activeFolderId,
  activeTag,
  documents,
  folders,
  availableTags,
  onSelectFilter,
  onSelectFolder,
  onSelectTag,
  onOpenFolderDialog,
  onDeleteFolder,
  onSignOut,
  onOpenMobileList,
  mobileFileDrawerOpen,
  onCloseMobileFileDrawer,
  isOnline,
}: KnowledgeSidebarProps) {
  return <>
    {mobileFileDrawerOpen && <button type="button" className="mobile-file-drawer-backdrop" onClick={onCloseMobileFileDrawer} aria-label="关闭文件侧栏"/>}
    <aside className="knowledge-sidebar">
      <div className="knowledge-brand" aria-label="知行">
        <span className="brand-mark">知</span><span><b>知行</b><small>PERSONAL KNOWLEDGE</small></span>
      </div>
      <nav className="workspace-module-nav" aria-label="工作空间模块">
        <button type="button" className={activeModule === 'knowledge' ? 'workspace-module-button selected' : 'workspace-module-button'}
          aria-current={activeModule === 'knowledge' ? 'page' : undefined}
          onClick={() => onSelectModule('knowledge')}>
          <BookOpenText size={17}/><span>知识库</span>
        </button>
        <button type="button" className={activeModule === 'daily' ? 'workspace-module-button selected' : 'workspace-module-button'}
          aria-current={activeModule === 'daily' ? 'page' : undefined}
          onClick={() => onSelectModule('daily')}>
          <CalendarDays size={17}/><span>日常记录</span>
        </button>
      </nav>
      <div className="sidebar-label" hidden={activeModule === 'daily'}>知识空间</div>
      <div className="sidebar-label" hidden={activeModule === 'knowledge'}>日常记录</div>
      <nav className="knowledge-nav" aria-label="知识库导航" hidden={activeModule === 'daily'}>
        <button className={filterMode === 'all' ? 'nav-item selected' : 'nav-item'} onClick={() => onSelectFilter('all')}>
          <BookOpenText size={17}/><span>全部笔记</span><small>{documents.filter((item) => !item.is_archived).length}</small>
        </button>
        <button className={filterMode === 'favorites' ? 'nav-item selected' : 'nav-item'} onClick={() => onSelectFilter('favorites')}>
          <Star size={17}/><span>我的收藏</span><small>{documents.filter((item) => item.is_favorite && !item.is_archived).length}</small>
        </button>
        <button className={filterMode === 'archived' ? 'nav-item selected' : 'nav-item'} onClick={() => onSelectFilter('archived')}>
          <Archive size={17}/><span>归档笔记</span><small>{documents.filter((item) => item.is_archived).length}</small>
        </button>
      </nav>
      {activeModule === 'knowledge' && availableTags.length > 0 && <div className="tag-section">
        <div className="folder-section-heading"><span>标签</span><Tag size={14}/></div>
        <div className="tag-list">{availableTags.map((tag) => <button key={tag} className={filterMode === 'tag' && activeTag === tag ? 'sidebar-tag selected' : 'sidebar-tag'} onClick={() => onSelectTag(tag)}><span># {tag}</span><small>{documents.filter((item) => !item.is_archived && item.tags?.includes(tag)).length}</small></button>)}</div>
      </div>}
      <div className="folder-section" hidden={activeModule === 'daily'}>
        <div className="folder-section-heading"><span>文件夹</span><button onClick={() => onOpenFolderDialog()} aria-label="新建文件夹" title="新建文件夹"><FolderPlus size={16}/></button></div>
        <div className="folder-list">
          <div className="folder-row">
            <button className={filterMode === 'folder' && activeFolderId === null ? 'folder-item selected' : 'folder-item'} onClick={() => onSelectFolder(null)}>
              <Folder size={16}/><span>未分类</span>
              <small>{documents.filter((item) => item.folder_id === null && !item.is_archived).length}</small>
            </button>
          </div>
          {folders.map((folder) => <div className="folder-row" key={folder.id}>
            <button className={filterMode === 'folder' && activeFolderId === folder.id ? 'folder-item selected' : 'folder-item'} onClick={() => onSelectFolder(folder.id)}>
              <Folder size={16}/><span>{folder.name}</span>
              <small>{documents.filter((item) => item.folder_id === folder.id && !item.is_archived).length}</small>
            </button>
            <div className="folder-actions">
              <button className="folder-rename" onClick={() => onOpenFolderDialog(folder)} aria-label={'重命名文件夹 ' + folder.name} title="重命名文件夹"><Pencil size={13}/></button>
              <button className="folder-delete" onClick={() => onDeleteFolder(folder)} aria-label={'删除文件夹 ' + folder.name} title="删除文件夹"><Trash2 size={13}/></button>
            </div>
          </div>)}
        </div>
      </div>
      <div className="sidebar-bottom">
        <div className="sidebar-account"><span className="avatar">{(email ?? '知').slice(0, 1).toUpperCase()}</span><span className="account-email">{email}</span><button onClick={onSignOut} aria-label="退出登录" title="退出登录"><LogOut size={16}/></button></div>
        <div className={isOnline ? 'cloud-state' : 'cloud-state offline'}>{isOnline ? <span className="cloud-dot"/> : <WifiOff size={13}/>}<span>{isOnline ? '在线同步与实时通知已启用' : '离线编辑 · 本机草稿'}</span></div>
      </div>
    </aside>
  </>
}
