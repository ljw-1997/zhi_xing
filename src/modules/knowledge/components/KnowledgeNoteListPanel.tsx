import {
  Check,
  ChevronLeft,
  FilePlus2,
  FileText,
  Pin,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import type { KnowledgeDocumentListItem, KnowledgeFolder } from '../types'
import type { WorkspaceFilterMode } from './KnowledgeSidebar'
import { formatDate, getDocumentPreviewText } from '../services/workspacePresentation'

type PreviewEntry = { version: number; text: string }

export interface KnowledgeNoteListPanelProps {
  loading: boolean
  searchQuery: string
  isSearchActive: boolean
  searchIndexLoading: boolean
  searchIndexError: string
  filterMode: WorkspaceFilterMode
  visibleDocuments: KnowledgeDocumentListItem[]
  pagedDocuments: KnowledgeDocumentListItem[]
  folders: KnowledgeFolder[]
  previewTexts: Record<string, PreviewEntry>
  searchTextById: Record<string, string> | null
  previewLoadingIds: string[]
  selectedDocumentId: string | null
  noteSelectionMode: boolean
  selectedNoteIds: string[]
  allVisibleNotesSelected: boolean
  pinningDocumentIds: string[]
  bulkDeleting: boolean
  mobileListView: boolean
  onToggleSelectionMode: () => void
  onCreateDocument: (openAfterCreate: boolean) => void
  onCollapse: () => void
  onToggleVisibleSelection: () => void
  onRequestBulkDelete: () => void
  onToggleNoteSelection: (documentId: string) => void
  onSelectDocument: (documentId: string) => void
  onTogglePinned: (documentId: string) => void
  onLoadMore: () => void
}

export function KnowledgeNoteListPanel({
  loading,
  searchQuery,
  isSearchActive,
  searchIndexLoading,
  searchIndexError,
  filterMode,
  visibleDocuments,
  pagedDocuments,
  folders,
  previewTexts,
  searchTextById,
  previewLoadingIds,
  selectedDocumentId,
  noteSelectionMode,
  selectedNoteIds,
  allVisibleNotesSelected,
  pinningDocumentIds,
  bulkDeleting,
  mobileListView,
  onToggleSelectionMode,
  onCreateDocument,
  onCollapse,
  onToggleVisibleSelection,
  onRequestBulkDelete,
  onToggleNoteSelection,
  onSelectDocument,
  onTogglePinned,
  onLoadMore,
}: KnowledgeNoteListPanelProps) {
  return <section className="notes-panel" aria-label="笔记列表">
    <div className="panel-heading">
      <div className="notes-heading-label"><b>笔记列表</b><span>{visibleDocuments.length} 篇</span></div>
      <div className="panel-heading-actions">
        {visibleDocuments.length > 0 && <button
          type="button"
          className="panel-create-note-button"
          onClick={onToggleSelectionMode}
          aria-pressed={noteSelectionMode}
          title={noteSelectionMode ? '退出批量选择' : '批量选择笔记'}
        >
          {noteSelectionMode ? <><X size={13}/><span>退出</span></> : <><Check size={13}/><span>选择</span></>}
        </button>}
        <button type="button" className="panel-create-note-button" onClick={() => onCreateDocument(false)} title="新建笔记" aria-label="新建笔记">
          <FilePlus2 size={14}/><span>新建</span>
        </button>
        <button type="button" className="notes-collapse-button" onClick={onCollapse} aria-label={mobileListView ? '返回笔记' : '折叠笔记列表'} title={mobileListView ? '返回笔记' : '折叠笔记列表'}>
          <ChevronLeft size={16}/>
        </button>
      </div>
    </div>
    {noteSelectionMode && <div className="notes-bulk-toolbar" role="group" aria-label="批量笔记操作">
      <button type="button" className="notes-bulk-select-all" onClick={onToggleVisibleSelection} disabled={visibleDocuments.length === 0}>
        {allVisibleNotesSelected ? '取消全选本页' : '全选当前页'}
      </button>
      <span className="notes-bulk-selection-count">{selectedNoteIds.length > 0 ? '已选择 ' + selectedNoteIds.length + ' 篇' : '尚未选择笔记'}</span>
      <button
        type="button"
        className="notes-bulk-delete-button"
        onClick={onRequestBulkDelete}
        disabled={selectedNoteIds.length === 0 || bulkDeleting}
      >
        <Trash2 size={13}/><span>删除所选</span>
      </button>
    </div>}
    {loading ? <div className="panel-placeholder"><span className="loading-dot"/>正在同步云端内容…</div> :
      isSearchActive && searchIndexLoading ? <div className="panel-placeholder"><span className="loading-dot"/>正在按需读取笔记正文以完成全文搜索…</div> :
      isSearchActive && searchIndexError ? <div className="notes-empty"><div className="empty-icon"><Search size={23}/></div><b>全文搜索暂不可用</b><p>{searchIndexError}</p><p>清空搜索词后重新输入，可以再次尝试。</p></div> :
      visibleDocuments.length === 0 ?
        <div className="notes-empty"><div className="empty-icon"><FileText size={23}/></div><b>{searchQuery ? '没有找到相关笔记' : filterMode === 'favorites' ? '还没有收藏笔记' : filterMode === 'archived' ? '暂无归档笔记' : filterMode === 'tag' ? '这个标签下暂无笔记' : '这里还没有笔记'}</b><p>{searchQuery ? '试试其他关键词。' : filterMode === 'archived' ? '归档的笔记会显示在这里。' : filterMode === 'tag' ? '为笔记添加这个标签后，它们会出现在这里。' : '新建一篇笔记，开始沉淀你的知识。'}</p>{!searchQuery && filterMode !== 'archived' && <button onClick={() => onCreateDocument(true)}><Plus size={15}/>新建第一篇</button>}</div> : <>
          <div className="notes-list">{pagedDocuments.map((document) => {
            const folderName = folders.find((folder) => folder.id === document.folder_id)?.name ?? '未分类'
            const noteSelected = selectedNoteIds.includes(document.id)
            const rowClasses = [
              selectedDocumentId === document.id ? 'active' : '',
              noteSelected ? 'is-bulk-selected' : '',
            ].filter(Boolean).join(' ')
            const preview = isSearchActive
              ? searchTextById?.[document.id]
              : previewTexts[document.id]?.version === document.version
                ? previewTexts[document.id]?.text
                : undefined
            const fallbackPreview = previewLoadingIds.includes(document.id) ? '正在加载预览…' : undefined
            return <div className={rowClasses ? 'note-item-row ' + rowClasses : 'note-item-row'} key={document.id}>
              {noteSelectionMode && <button
                type="button"
                className={noteSelected ? 'note-select-button selected' : 'note-select-button'}
                onClick={() => onToggleNoteSelection(document.id)}
                aria-pressed={noteSelected}
                aria-label={(noteSelected ? '取消选择：' : '选择：') + (document.title || '未命名笔记')}
                title={noteSelected ? '取消选择' : '选择笔记'}
              >
                <span>{noteSelected ? <Check size={12}/> : null}</span>
              </button>}
              <button className="note-item" onClick={() => {
                if (noteSelectionMode) onToggleNoteSelection(document.id)
                else onSelectDocument(document.id)
              }} aria-pressed={noteSelectionMode ? noteSelected : undefined}>
                <b className="note-item-title">{document.title || '未命名笔记'}</b>
                <p className="note-item-preview">{getDocumentPreviewText(document, preview || fallbackPreview)}</p>
                <div className="note-item-meta">
                  <span className="note-item-folder" title={folderName}>{folderName}</span>
                  <time dateTime={document.updated_at}>{formatDate(document.updated_at)}</time>
                </div>
              </button>
              <button
                type="button"
                className={document.is_pinned ? 'note-pin-button is-pinned' : 'note-pin-button'}
                onClick={() => onTogglePinned(document.id)}
                disabled={pinningDocumentIds.includes(document.id)}
                aria-label={document.is_pinned ? '取消置顶笔记：' + document.title : '置顶笔记：' + document.title}
                title={document.is_pinned ? '取消置顶' : '置顶笔记'}
              >
                <Pin size={14} fill={document.is_pinned ? 'currentColor' : 'none'}/>
              </button>
            </div>
          })}</div>
          {visibleDocuments.length > pagedDocuments.length && <button
            type="button"
            className="notes-load-more"
            onClick={onLoadMore}
          >加载更多笔记（还有 {visibleDocuments.length - pagedDocuments.length} 篇）</button>}
        </>}
  </section>
}
