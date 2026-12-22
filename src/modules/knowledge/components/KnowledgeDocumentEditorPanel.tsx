import { lazy, Suspense, type Dispatch, type RefObject, type SetStateAction } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Editor } from '@tiptap/core'
import {
  Archive,
  BookOpenText,
  Check,
  ChevronRight,
  Clock3,
  Cloud,
  Folder,
  Maximize2,
  Minimize2,
  Plus,
  Star,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react'
import { AttachmentsPanel } from './AttachmentsPanel'
import type { KnowledgeDocument, KnowledgeFolder, TiptapDocument } from '../types'
import type { OfflineDraft } from '../services/offlineDrafts'
import type { StorageUploadProgress } from '../services/storageUpload'
import { formatDateTime, formatStatusbarDateTime } from '../services/workspacePresentation'
import { getNoteTagDisplay } from '../services/noteTagDisplay'

const KnowledgeEditor = lazy(async () => {
  const module = await import('./KnowledgeEditor')
  return { default: module.KnowledgeEditor }
})

export interface KnowledgeDocumentEditorPanelProps {
  client: SupabaseClient
  userId: string
  activeDocument: KnowledgeDocument | null
  activeDocumentLoading: boolean
  filterMode: WorkspaceFilterMode
  selectedDocumentId: string | null
  title: string
  contentJson: TiptapDocument
  tags: string[]
  folders: KnowledgeFolder[]
  tagInput: string
  statusbarTagDisplay: ReturnType<typeof getNoteTagDisplay>
  statusbarTagsExpanded: boolean
  showAllStatusTags: boolean
  notesCollapsed: boolean
  hideEmptyListNavigation: boolean
  expandedEditorOpen: boolean
  noteEditorRef: RefObject<HTMLDivElement | null>
  expandEditorButtonRef: RefObject<HTMLButtonElement | null>
  editorReloadKey: number
  mediaUploading: boolean
  mediaUploadProgress: { fileName: string; progress: StorageUploadProgress } | null
  saving: boolean
  hasChanges: boolean
  recoveryPending: boolean
  conflict: boolean
  isOnline: boolean
  localDraftSaving: boolean
  localDraftError: string
  localDraftAvailable: OfflineDraft | null
  showLocalDraftToast: boolean
  onToggleNotesCollapsed: () => void
  onTitleChange: (value: string) => void
  onTagsChange: Dispatch<SetStateAction<string[]>>
  onTagInputChange: (value: string) => void
  onAddTags: (value: string) => void
  onToggleAllTags: () => void
  onMoveDocument: (folderId: string) => void
  onToggleFavorite: () => void
  onToggleArchive: () => void
  onDeleteDocument: () => void
  onRestoreLocalDraft: () => void
  onLoadCloudVersion: () => void
  onPersistDraft: (confirmRecovery?: boolean, showSaveNotice?: boolean) => Promise<boolean>
  onToggleExpandedEditor: () => void
  onInsertImages: (
    files: File[],
    selection: { from: number; to: number } | null,
    editor: Editor,
  ) => void
  onInsertAttachments: (
    files: File[],
    selection: { from: number; to: number } | null,
    editor: Editor,
  ) => void
  onContentChange: (value: TiptapDocument) => void
  onEditorReady: (documentId: string, editor: Editor | null, owner?: Editor) => void
  attachmentRefreshKey: number
  onNotify: (message: string, type: 'success' | 'error') => void
  onRemoveEmbeddedMedia: (path: string) => void
  onCreateDocumentFromEmpty: () => void
}

export function KnowledgeDocumentEditorPanel({
  client,
  userId,
  activeDocument,
  activeDocumentLoading,
  filterMode,
  selectedDocumentId,
  title,
  contentJson,
  tags,
  folders,
  tagInput,
  statusbarTagDisplay,
  statusbarTagsExpanded,
  showAllStatusTags,
  notesCollapsed,
  hideEmptyListNavigation,
  expandedEditorOpen,
  noteEditorRef,
  expandEditorButtonRef,
  editorReloadKey,
  mediaUploading,
  mediaUploadProgress,
  saving,
  hasChanges,
  recoveryPending,
  conflict,
  isOnline,
  localDraftSaving,
  localDraftError,
  localDraftAvailable,
  showLocalDraftToast,
  onToggleNotesCollapsed,
  onTitleChange,
  onTagsChange,
  onTagInputChange,
  onAddTags,
  onToggleAllTags,
  onMoveDocument,
  onToggleFavorite,
  onToggleArchive,
  onDeleteDocument,
  onRestoreLocalDraft,
  onLoadCloudVersion,
  onPersistDraft,
  onToggleExpandedEditor,
  onInsertImages,
  onInsertAttachments,
  onContentChange,
  onEditorReady,
  attachmentRefreshKey,
  onNotify,
  onRemoveEmbeddedMedia,
  onCreateDocumentFromEmpty,
}: KnowledgeDocumentEditorPanelProps) {
  return <section className="editor-panel">
    {activeDocument ? <>
      <div
        className={['note-editor', expandedEditorOpen && 'editor-expanded'].filter(Boolean).join(' ')}
        ref={noteEditorRef}
        role={expandedEditorOpen ? 'dialog' : undefined}
        aria-modal={expandedEditorOpen ? true : undefined}
        aria-label={expandedEditorOpen ? '大屏笔记编辑' : undefined}
      >
        <div className={notesCollapsed && !hideEmptyListNavigation ? 'note-title-row has-list-expander' : 'note-title-row'} role="group" aria-label="笔记标题、分类、标签与操作">
          {!hideEmptyListNavigation && notesCollapsed && <button type="button" className="note-title-list-button" onClick={onToggleNotesCollapsed} aria-label="展开笔记列表" title="展开笔记列表"><ChevronRight size={15}/></button>}
          <input className="note-title-input note-heading-input" value={title} onChange={(event) => onTitleChange(event.target.value)} placeholder="无标题笔记" aria-label="笔记标题" title={title || '无标题笔记'} maxLength={180}/>
          <div className="note-controls-row">
            <div className="note-title-properties" aria-label="分类与标签">
              <label className="statusbar-folder note-header-folder" title="笔记分类">
                <Folder size={13} aria-hidden="true"/>
                <select className="note-header-folder-select" value={activeDocument.folder_id ?? ''} onChange={(event) => onMoveDocument(event.target.value)} aria-label="选择文件夹">
                  <option value="">未分类</option>
                  {folders.map((folder) => <option value={folder.id} key={folder.id}>{folder.name}</option>)}
                </select>
              </label>
              <span className="note-property-separator" aria-hidden="true">·</span>
              <div className={statusbarTagsExpanded ? 'note-header-tags statusbar-tags expanded' : 'note-header-tags statusbar-tags'} aria-label="笔记标签">
                <div className="note-header-tag-list" aria-label="标签列表">
                  {tags.slice(0, statusbarTagDisplay.visibleCount).map((tag) => <span className="tag-chip" key={tag}># {tag}<button type="button" onClick={() => onTagsChange((current) => current.filter((item) => item !== tag))} aria-label={'移除标签 ' + tag} title="移除标签"><X size={10}/></button></span>)}
                </div>
                {statusbarTagDisplay.canExpand && <button className="statusbar-tags-more" type="button" onClick={onToggleAllTags} aria-expanded={statusbarTagsExpanded} aria-label={statusbarTagsExpanded ? '收起其余标签' : '查看其余 ' + statusbarTagDisplay.remainingCount + ' 个标签'} title={statusbarTagsExpanded ? '收起标签' : '还有 ' + statusbarTagDisplay.remainingCount + ' 个标签'}>{statusbarTagsExpanded ? '收起' : '+' + statusbarTagDisplay.remainingCount}</button>}
                <input className="note-header-tag-input" value={tagInput} onChange={(event) => onTagInputChange(event.target.value)} onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ',') {
                    event.preventDefault()
                    onAddTags(tagInput)
                  }
                }} onBlur={() => { if (tagInput.trim()) onAddTags(tagInput) }} placeholder="+ 标签" aria-label="添加标签" maxLength={120}/>
              </div>
            </div>
            <div className="note-title-tools">
              <div className="note-header-actions" aria-label="笔记操作">
                <button className={activeDocument.is_favorite ? 'editor-icon-button favorite-active statusbar-icon-button' : 'editor-icon-button statusbar-icon-button'} type="button" onClick={onToggleFavorite} aria-label={activeDocument.is_favorite ? '取消收藏' : '收藏笔记'} title={activeDocument.is_favorite ? '取消收藏' : '收藏笔记'}><Star size={15} fill={activeDocument.is_favorite ? 'currentColor' : 'none'}/></button>
                <button className="note-header-action-button" type="button" onClick={onToggleArchive} aria-label={activeDocument.is_archived ? '恢复笔记' : '归档笔记'} title={activeDocument.is_archived ? '恢复笔记' : '归档笔记'}><Archive size={14} aria-hidden="true"/><span>{activeDocument.is_archived ? '恢复' : '归档'}</span></button>
                <button className="note-header-action-button danger" type="button" onClick={onDeleteDocument} aria-label="删除笔记" title="删除笔记"><Trash2 size={14} aria-hidden="true"/><span>删除</span></button>
                {localDraftAvailable && !showLocalDraftToast && <button className="note-header-action-button local-draft" type="button" onClick={onRestoreLocalDraft} aria-label="恢复本机草稿" title="恢复本机草稿"><Clock3 size={14} aria-hidden="true"/><span>草稿</span></button>}
                {conflict
                  ? <button className="statusbar-save-button conflict" type="button" onClick={onLoadCloudVersion} aria-label="载入云端版本" title="载入云端版本"><Cloud size={15}/></button>
                  : <button className="statusbar-save-button" type="button" onClick={() => { void onPersistDraft(true, true) }} disabled={!hasChanges || saving || mediaUploading} aria-label={mediaUploading ? '媒体上传中' : saving ? '正在保存' : recoveryPending ? '确认保存恢复草稿' : !isOnline ? '保存到本机' : '立即保存'} title={mediaUploading ? '媒体上传中' : saving ? '正在保存' : recoveryPending ? '确认保存恢复草稿' : !isOnline ? '保存到本机' : '立即保存'}><Check size={15}/></button>}
              </div>
              <div className="note-title-utility-actions" aria-label="编辑器工具">
                <button ref={expandEditorButtonRef} type="button" className="editor-expand-button" onClick={onToggleExpandedEditor} aria-label={expandedEditorOpen ? '退出大屏编辑' : '大屏编辑'} title={expandedEditorOpen ? '退出大屏编辑（Esc）' : '大屏编辑'}>{expandedEditorOpen ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}</button>
              </div>
            </div>
          </div>
        </div>
        <Suspense fallback={<div className="tiptap-loading" role="status">正在加载编辑器…</div>}>
          <KnowledgeEditor
            client={client}
            userId={userId}
            documentId={activeDocument.id}
            editorReloadKey={editorReloadKey}
            content={contentJson}
            mediaUploading={mediaUploading}
            onInsertImages={onInsertImages}
            onInsertAttachments={onInsertAttachments}
            onChange={onContentChange}
            onEditorReady={onEditorReady}
          />
        </Suspense>
        <AttachmentsPanel
          key={activeDocument.id + ':' + editorReloadKey}
          client={client}
          userId={userId}
          documentId={activeDocument.id}
          content={contentJson}
          refreshKey={attachmentRefreshKey}
          isOnline={isOnline}
          onNotify={onNotify}
          onRemoveEmbeddedMedia={onRemoveEmbeddedMedia}
        />
      </div>
    </> : activeDocumentLoading || selectedDocumentId ? <div className="editor-empty">
      <div className="empty-orbit"><BookOpenText size={30}/></div>
      <h2>{activeDocumentLoading ? '正在加载笔记正文…' : '暂时无法加载这篇笔记'}</h2>
      <p>{activeDocumentLoading ? '正文会在打开笔记时按需读取。' : '请检查网络连接后重新选择笔记。'}</p>
    </div> : <div className="editor-empty">
      {!hideEmptyListNavigation && notesCollapsed && <button type="button" className="notes-expand-button" onClick={onToggleNotesCollapsed} aria-label="展开笔记列表" title="展开笔记列表"><ChevronRight size={15}/><span>笔记列表</span></button>}
      <div className="empty-orbit"><BookOpenText size={30}/></div>
      <h2>{filterMode === 'archived' ? '暂无归档笔记' : '给思考一个安放的地方'}</h2>
      <p>{filterMode === 'archived' ? '归档的笔记会在这里集中整理，随时可以恢复。' : '从一篇笔记开始，逐步构建自己的知识体系。'}</p>
      {filterMode !== 'archived' && <button onClick={() => onCreateDocumentFromEmpty()}><Plus size={16}/>新建笔记</button>}
    </div>}
    <div className="knowledge-footnote">
      <span className="knowledge-footnote-storage"><Cloud size={14}/>数据存储在你的 Supabase 个人空间 · 本机草稿仅保存在此浏览器</span>
      <div className="knowledge-footnote-right">
        {activeDocument && <div className="knowledge-footnote-status" role="group" aria-label="笔记修改时间与同步状态">
          <div className="statusbar-meta">
            <span className="statusbar-updated" title="最后修改时间"><Clock3 size={13}/><time dateTime={activeDocument.updated_at} title={formatDateTime(activeDocument.updated_at)}>{formatStatusbarDateTime(activeDocument.updated_at)}</time></span>
            <span className={conflict || recoveryPending ? 'save-state pending statusbar-sync' : 'save-state statusbar-sync'}
              title={saving ? '正在保存到云端' : mediaUploading ? (mediaUploadProgress?.fileName ?? '正在上传媒体') + (mediaUploadProgress?.progress.stage === 'retrying' ? ' · 网络波动，正在自动重试' : '') : recoveryPending ? '本机草稿待确认' : !isOnline ? '离线，本机草稿' : localDraftSaving ? '正在保存本机草稿' : conflict ? '存在云端冲突' : hasChanges ? '有修改，稍后自动保存' : '已同步至云端'} aria-live="polite">
              {saving ? '保存中' : mediaUploading ? (mediaUploadProgress?.progress.stage === 'retrying' ? '重试 ' : '上传 ') + (mediaUploadProgress?.progress.percent ?? 0) + '%' : recoveryPending ? '待确认' : !isOnline ? '离线' : localDraftSaving ? '本机保存中' : conflict ? '云端冲突' : hasChanges ? '待同步' : '已同步'}
              {mediaUploading && mediaUploadProgress && <progress className="statusbar-upload-progress" max={100} value={mediaUploadProgress.progress.percent} aria-label="媒体上传进度"/>}
            </span>
          </div>
        </div>}
        <div className={isOnline ? 'cloud-state footnote-cloud-state' : 'cloud-state offline footnote-cloud-state'} role="status" aria-live="polite">
          {isOnline ? <span className="cloud-dot"/> : <WifiOff size={13}/>}
          <span>{isOnline ? '在线同步与实时通知已启用' : '离线编辑 · 本机草稿'}</span>
        </div>
      </div>
    </div>
  </section>
}
