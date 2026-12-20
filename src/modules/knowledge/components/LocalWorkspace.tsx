import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import {
  Archive, ArchiveRestore, BookOpenText, CalendarDays, Check, ChevronLeft,
  ChevronRight, Download, Folder, FolderPlus, HardDrive, LogOut, Pin, Plus,
  Search, Star, Trash2,
} from 'lucide-react'
import type { KnowledgeDocument, TiptapDocument } from '../types'
import { documentToPlainText } from '../types'
import {
  buildCalendarDays, formatDailyDate, formatMonthTitle, getDateKey, shiftMonthDate,
} from '../services/dailyCalendar'
import {
  collectLocalTags, filterLocalDocuments, type LocalDocumentViewFilter,
} from '../services/localDocumentFilters'
import {
  createLocalBackupZip, createLocalDocument, createLocalFolder, deleteLocalDocument,
  deleteLocalFolder, deleteLocalAttachment, getLocalWorkspaceSnapshot, listLocalAttachments,
  saveLocalAttachment, saveLocalDailyRecord, saveLocalDocument,
  type LocalAttachment, type LocalWorkspaceSnapshot,
} from '../services/localWorkspace'
import { KnowledgeEditor } from './KnowledgeEditor'
import './local-workspace.css'

type Props = {
  workspaceId: string
  onExit: () => void
}

type SaveStatus = 'saved' | 'saving' | 'error'

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

function previewText(document: KnowledgeDocument): string {
  return documentToPlainText(document.content_json).replace(/\s+/g, ' ').slice(0, 88) || '还没有正文内容'
}

export function LocalWorkspace({ workspaceId, onExit }: Props) {
  const [snapshot, setSnapshot] = useState<LocalWorkspaceSnapshot | null>(null)
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null)
  const selectedDocumentIdRef = useRef<string | null>(null)
  const [folderFilterId, setFolderFilterId] = useState<string | null>(null)
  const [viewFilter, setViewFilter] = useState<LocalDocumentViewFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [tagFilter, setTagFilter] = useState('')
  const [folderId, setFolderId] = useState<string | null>(null)
  const folderIdRef = useRef<string | null>(null)
  const [title, setTitle] = useState('')
  const titleRef = useRef('')
  const [contentJson, setContentJson] = useState<TiptapDocument>({ type: 'doc', content: [{ type: 'paragraph' }] })
  const contentRef = useRef(contentJson)
  const [tags, setTags] = useState<string[]>([])
  const [tagInput, setTagInput] = useState('')
  const tagsRef = useRef<string[]>([])
  const [isFavorite, setIsFavorite] = useState(false)
  const favoriteRef = useRef(false)
  const [isArchived, setIsArchived] = useState(false)
  const archivedRef = useRef(false)
  const [isPinned, setIsPinned] = useState(false)
  const pinnedRef = useRef(false)
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('saved')
  const [error, setError] = useState('')
  const [activeSection, setActiveSection] = useState<'notes' | 'daily'>('notes')
  const [attachments, setAttachments] = useState<LocalAttachment[]>([])
  const [mediaUploading, setMediaUploading] = useState(false)
  const [backupBusy, setBackupBusy] = useState(false)
  const [dailyDate, setDailyDate] = useState(() => getDateKey(new Date()))
  const [dailyMonth, setDailyMonth] = useState(() => new Date())
  const [dailyContent, setDailyContent] = useState('')
  const [dailySaveStatus, setDailySaveStatus] = useState<SaveStatus>('saved')
  const [dailyError, setDailyError] = useState('')
  const savePromiseRef = useRef<Promise<boolean> | null>(null)
  const snapshotRef = useRef<LocalWorkspaceSnapshot | null>(null)
  snapshotRef.current = snapshot
  const [loadedDailyDate, setLoadedDailyDate] = useState('')
  const [attachmentUrls, setAttachmentUrls] = useState<Record<string, string>>({})

  const activeDocument = useMemo(
    () => snapshot?.documents.find((item) => item.id === selectedDocumentId) ?? null,
    [snapshot?.documents, selectedDocumentId],
  )
  const availableTags = useMemo(
    () => collectLocalTags(snapshot?.documents ?? []),
    [snapshot?.documents],
  )
  const visibleDocuments = useMemo(() => filterLocalDocuments(snapshot?.documents ?? [], {
    view: viewFilter,
    folderId: folderFilterId,
    tag: tagFilter,
    query: searchQuery,
  }), [folderFilterId, searchQuery, snapshot?.documents, tagFilter, viewFilter])
  const calendarDays = useMemo(() => buildCalendarDays(dailyMonth), [dailyMonth])
  const recordedDates = useMemo(
    () => new Set((snapshot?.dailyRecords ?? []).filter((item) => item.content.trim()).map((item) => item.record_date)),
    [snapshot?.dailyRecords],
  )
  const todayKey = getDateKey(new Date())

  const refreshSnapshot = useCallback(async (preferredId?: string | null) => {
    const next = await getLocalWorkspaceSnapshot(workspaceId)
    setSnapshot(next)
    const nextId = preferredId && next.documents.some((item) => item.id === preferredId)
      ? preferredId
      : next.documents[0]?.id ?? null
    selectedDocumentIdRef.current = nextId
    setSelectedDocumentId(nextId)
    const selected = next.documents.find((item) => item.id === nextId)
    titleRef.current = selected?.title ?? ''
    setTitle(selected?.title ?? '')
    contentRef.current = selected?.content_json ?? { type: 'doc', content: [{ type: 'paragraph' }] }
    setContentJson(contentRef.current)
    tagsRef.current = [...(selected?.tags ?? [])]
    setTags(tagsRef.current)
    setTagInput(tagsRef.current.join(', '))
    favoriteRef.current = Boolean(selected?.is_favorite)
    setIsFavorite(favoriteRef.current)
    archivedRef.current = Boolean(selected?.is_archived)
    setIsArchived(archivedRef.current)
    pinnedRef.current = Boolean(selected?.is_pinned)
    setIsPinned(pinnedRef.current)
    folderIdRef.current = selected?.folder_id ?? null
    setFolderId(folderIdRef.current)
    setError('')
    return next
  }, [workspaceId])

  useEffect(() => {
    let active = true
    void getLocalWorkspaceSnapshot(workspaceId).then((next) => {
      if (!active) return
      setSnapshot(next)
      const first = next.documents[0] ?? null
      selectedDocumentIdRef.current = first?.id ?? null
      setSelectedDocumentId(first?.id ?? null)
      titleRef.current = first?.title ?? ''
      setTitle(first?.title ?? '')
      contentRef.current = first?.content_json ?? { type: 'doc', content: [{ type: 'paragraph' }] }
      setContentJson(contentRef.current)
      tagsRef.current = [...(first?.tags ?? [])]
      setTags(tagsRef.current)
      setTagInput(tagsRef.current.join(', '))
      favoriteRef.current = Boolean(first?.is_favorite)
      setIsFavorite(favoriteRef.current)
      archivedRef.current = Boolean(first?.is_archived)
      setIsArchived(archivedRef.current)
      pinnedRef.current = Boolean(first?.is_pinned)
      setIsPinned(pinnedRef.current)
      folderIdRef.current = first?.folder_id ?? null
      setFolderId(folderIdRef.current)
    }).catch((loadError) => {
      if (active) setError(loadError instanceof Error ? loadError.message : '无法读取本机空间。')
    })
    return () => { active = false }
  }, [workspaceId])

  useEffect(() => {
    if (!selectedDocumentId) {
      setAttachments([])
      return
    }
    let active = true
    void listLocalAttachments(workspaceId, selectedDocumentId).then((items) => {
      if (active) setAttachments(items)
    }).catch(() => {
      if (active) setAttachments([])
    })
    return () => { active = false }
  }, [workspaceId, selectedDocumentId, snapshot?.attachments.length])

  useEffect(() => {
    const next: Record<string, string> = {}
    for (const item of attachments) next[item.id] = URL.createObjectURL(item.blob)
    setAttachmentUrls(next)
    return () => {
      for (const url of Object.values(next)) URL.revokeObjectURL(url)
    }
  }, [attachments])

  useEffect(() => {
    if (!snapshot) return
    if (navigator.storage?.persist) void navigator.storage.persist().catch(() => false)
  }, [snapshot?.workspace.id])

  const persistCurrentDocument = useCallback(async (): Promise<boolean> => {
    const documentId = selectedDocumentIdRef.current
    if (!documentId) return true
    const savedDocument = snapshotRef.current?.documents.find((item) => item.id === documentId)
    if (savedDocument && savedDocument.title === titleRef.current.trim() &&
      JSON.stringify(savedDocument.content_json) === JSON.stringify(contentRef.current) &&
      JSON.stringify(savedDocument.tags ?? []) === JSON.stringify(tagsRef.current) &&
      savedDocument.folder_id === folderIdRef.current &&
      Boolean(savedDocument.is_favorite) === favoriteRef.current &&
      Boolean(savedDocument.is_archived) === archivedRef.current &&
      Boolean(savedDocument.is_pinned) === pinnedRef.current) return true
    if (savePromiseRef.current) return savePromiseRef.current
    const saveTitle = titleRef.current.trim()
    if (!saveTitle) {
      setError('笔记标题不能为空。')
      return false
    }
    const saveContent = contentRef.current
    const saveTags = [...tagsRef.current]
    setSaveStatus('saving')
    const task = (async () => {
      try {
        const saved = await saveLocalDocument(workspaceId, documentId, {
          title: saveTitle,
          content_json: saveContent,
          tags: saveTags,
          folder_id: folderIdRef.current,
          is_favorite: favoriteRef.current,
          is_archived: archivedRef.current,
          is_pinned: pinnedRef.current,
        })
        setSnapshot((current) => current ? ({
          ...current,
          documents: current.documents.map((item) => item.id === saved.id ? saved : item),
        }) : current)
        setSaveStatus('saved')
        setError('')
        return true
      } catch (saveError) {
        setSaveStatus('error')
        setError(saveError instanceof Error ? saveError.message : '本机保存失败。')
        return false
      } finally {
        savePromiseRef.current = null
      }
    })()
    savePromiseRef.current = task
    return task
  }, [workspaceId])

  useEffect(() => {
    if (!activeDocument) return
    const timer = window.setTimeout(() => { void persistCurrentDocument() }, 450)
    return () => window.clearTimeout(timer)
  }, [activeDocument?.id, title, contentJson, tags, folderId, isFavorite, isArchived, isPinned, persistCurrentDocument])

  useEffect(() => {
    if (activeSection !== 'daily') return
    let active = true
    void (async () => {
      try {
        setLoadedDailyDate('')
        setDailyContent('')
        const next = await getLocalWorkspaceSnapshot(workspaceId)
        if (!active) return
        const record = next.dailyRecords.find((item) => item.record_date === dailyDate)
        setDailyContent(record?.content ?? '')
        setDailySaveStatus('saved')
        setDailyError('')
        setLoadedDailyDate(dailyDate)
      } catch (loadError) {
        if (active) setDailyError(loadError instanceof Error ? loadError.message : '无法读取日常记录。')
      }
    })()
    return () => { active = false }
  }, [activeSection, dailyDate, workspaceId])

  useEffect(() => {
    if (activeSection !== 'daily' || loadedDailyDate !== dailyDate) return
    const timer = window.setTimeout(() => {
      setDailySaveStatus('saving')
      void saveLocalDailyRecord(workspaceId, dailyDate, dailyContent).then(async () => {
        setDailySaveStatus('saved')
        const next = await getLocalWorkspaceSnapshot(workspaceId)
        setSnapshot(next)
        setDailyError('')
      }).catch((saveError) => {
        setDailySaveStatus('error')
        setDailyError(saveError instanceof Error ? saveError.message : '日常记录本机保存失败。')
      })
    }, 500)
    return () => window.clearTimeout(timer)
  }, [activeSection, dailyDate, dailyContent, loadedDailyDate, workspaceId])

  async function flushDailyRecord(): Promise<boolean> {
    if (activeSection !== 'daily' || loadedDailyDate !== dailyDate) return true
    setDailySaveStatus('saving')
    try {
      await saveLocalDailyRecord(workspaceId, dailyDate, dailyContent)
      const next = await getLocalWorkspaceSnapshot(workspaceId)
      setSnapshot(next)
      setDailySaveStatus('saved')
      setDailyError('')
      return true
    } catch (saveError) {
      setDailySaveStatus('error')
      setDailyError(saveError instanceof Error ? saveError.message : '日常记录本机保存失败。')
      return false
    }
  }

  async function changeSection(section: 'notes' | 'daily') {
    if (section === activeSection) return
    if (activeSection === 'daily' && !(await flushDailyRecord())) return
    if (activeSection === 'notes' && !(await persistCurrentDocument())) return
    setActiveSection(section)
  }

  async function selectDailyDate(nextDate: string) {
    if (nextDate === dailyDate || !(await flushDailyRecord())) return
    const parsed = new Date(nextDate + 'T00:00:00')
    setDailyMonth(parsed)
    setDailyDate(nextDate)
  }

  async function exitWorkspace() {
    const saved = activeSection === 'daily'
      ? await flushDailyRecord()
      : await persistCurrentDocument()
    if (saved) onExit()
  }

  async function selectDocument(documentId: string) {
    if (documentId === selectedDocumentIdRef.current) return
    const saved = await persistCurrentDocument()
    if (!saved) return
    const next = snapshot?.documents.find((item) => item.id === documentId)
    folderIdRef.current = next?.folder_id ?? null
    setFolderId(folderIdRef.current)
    selectedDocumentIdRef.current = documentId
    setSelectedDocumentId(documentId)
    titleRef.current = next?.title ?? ''
    setTitle(next?.title ?? '')
    contentRef.current = next?.content_json ?? { type: 'doc', content: [{ type: 'paragraph' }] }
    setContentJson(contentRef.current)
    tagsRef.current = [...(next?.tags ?? [])]
    setTags(tagsRef.current)
    setTagInput(tagsRef.current.join(', '))
    favoriteRef.current = Boolean(next?.is_favorite)
    setIsFavorite(favoriteRef.current)
    archivedRef.current = Boolean(next?.is_archived)
    setIsArchived(archivedRef.current)
    pinnedRef.current = Boolean(next?.is_pinned)
    setIsPinned(pinnedRef.current)
    setSaveStatus('saved')
  }

  async function createNote() {
    const saved = await persistCurrentDocument()
    if (!saved) return
    try {
      const created = await createLocalDocument(workspaceId, folderFilterId)
      await refreshSnapshot(created.id)
      setViewFilter('all')
      setSearchQuery('')
      setTagFilter('')
      setActiveSection('notes')
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : '无法创建本机笔记。')
    }
  }

  async function createFolder() {
    const value = window.prompt('输入文件夹名称')
    if (!value?.trim()) return
    try {
      await createLocalFolder(workspaceId, value)
      await refreshSnapshot(selectedDocumentIdRef.current)
    } catch (folderError) {
      setError(folderError instanceof Error ? folderError.message : '无法创建文件夹。')
    }
  }

  async function removeNote() {
    if (!activeDocument || !window.confirm('永久删除这篇笔记及其本机附件？')) return
    try {
      await deleteLocalDocument(workspaceId, activeDocument.id)
      await refreshSnapshot(null)
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : '删除失败。')
    }
  }

  async function handleInsertFiles(
    files: File[],
    selection: { from: number; to: number } | null,
    editor: Editor,
    kind: 'image' | 'attachment',
  ) {
    if (!activeDocument || files.length === 0) return
    setMediaUploading(true)
    const nodes: Array<Record<string, unknown>> = []
    try {
      for (const file of files) {
        if (kind === 'image' && !file.type.startsWith('image/')) {
          throw new Error('图片插入只支持图片格式。')
        }
        const stored = await saveLocalAttachment(workspaceId, activeDocument.id, file)
        nodes.push({
          type: kind === 'image' ? 'embeddedImage' : 'embeddedAttachment',
          attrs: {
            path: 'local:' + stored.id,
            name: stored.name,
            mimeType: stored.content_type,
            ...(kind === 'image' ? { width: 100, height: null, nativeResized: false, alt: stored.name } : { size: stored.size }),
          },
        })
      }
      const chain = editor.chain().focus()
      if (selection && selection.from >= 0 && selection.from <= selection.to &&
        selection.to <= editor.state.doc.content.size) chain.setTextSelection(selection)
      chain.insertContent(nodes).run()
      const items = await listLocalAttachments(workspaceId, activeDocument.id)
      setAttachments(items)
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : '无法保存附件到本机。')
    } finally {
      setMediaUploading(false)
    }
  }

  async function removeAttachment(attachment: LocalAttachment) {
    if (!window.confirm('从本机空间删除附件「' + attachment.name + '」？正文中的引用也将无法显示。')) return
    try {
      await deleteLocalAttachment(workspaceId, attachment.id)
      if (selectedDocumentId) setAttachments(await listLocalAttachments(workspaceId, selectedDocumentId))
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : '附件删除失败。')
    }
  }

  async function exportBackup() {
    setBackupBusy(true)
    try {
      const ready = activeSection === 'daily'
        ? await flushDailyRecord()
        : await persistCurrentDocument()
      if (!ready) return
      const blob = await createLocalBackupZip(workspaceId)
      downloadBlob(blob, 'zhi-xing-local-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.zip')
    } catch (backupError) {
      setError(backupError instanceof Error ? backupError.message : '本机备份导出失败。')
    } finally {
      setBackupBusy(false)
    }
  }

  async function removeFolder(folderId: string, folderName: string) {
    if (!window.confirm('删除文件夹「' + folderName + '」？其中的笔记会保留并移至未分类。')) return
    await deleteLocalFolder(workspaceId, folderId)
    if (folderFilterId === folderId) setFolderFilterId(null)
    if (folderIdRef.current === folderId) {
      folderIdRef.current = null
      setFolderId(null)
    }
    await refreshSnapshot(selectedDocumentIdRef.current)
  }

  function changeTitle(value: string) {
    titleRef.current = value
    setTitle(value)
  }

  function changeFolder(value: string) {
    folderIdRef.current = value || null
    setFolderId(folderIdRef.current)
  }

  function changeContent(value: TiptapDocument) {
    contentRef.current = value
    setContentJson(value)
  }

  function changeTags(value: string) {
    setTagInput(value)
    const next = [...new Set(value.split(/[,，]/).map((tag) => tag.trim()).filter(Boolean))].slice(0, 30)
    tagsRef.current = next
    setTags(next)
  }

  function changeFavorite(value: boolean) {
    favoriteRef.current = value
    setIsFavorite(value)
  }

  function changeArchived(value: boolean) {
    archivedRef.current = value
    setIsArchived(value)
    if (!value) setViewFilter('all')
  }

  function changePinned(value: boolean) {
    pinnedRef.current = value
    setIsPinned(value)
  }

  const statusLabel = saveStatus === 'saving' ? '本机保存中' : saveStatus === 'error' ? '保存失败' : '已保存在本机'

  return <main className="local-workspace">
    <header className="local-topbar">
      <div className="local-brand">
        <span className="local-brand-mark">知</span>
        <div><strong>{snapshot?.workspace.name ?? '本机空间'}</strong><small>LOCAL WORKSPACE · 仅保存在此设备</small></div>
      </div>
      <nav className="local-section-tabs" aria-label="工作区模块">
        <button type="button" className={activeSection === 'notes' ? 'active' : ''} onClick={() => void changeSection('notes')}><BookOpenText size={15}/>知识库</button>
        <button type="button" className={activeSection === 'daily' ? 'active' : ''} onClick={() => void changeSection('daily')}><CalendarDays size={15}/>日常记录</button>
      </nav>
      <div className="local-top-actions">
        <button type="button" className="local-export-button" onClick={() => void exportBackup()} disabled={backupBusy}><Download size={15}/>{backupBusy ? '正在备份…' : '本机备份'}</button>
        <button type="button" className="local-exit-button" onClick={() => void exitWorkspace()}><LogOut size={15}/><span>退出本机空间</span></button>
      </div>
    </header>

    {error && <div className="local-error" role="alert">{error}<button type="button" onClick={() => setError('')}>关闭</button></div>}

    {activeSection === 'notes' ? <div className="local-notes-layout">
      <aside className="local-notes-sidebar">
        <div className="local-sidebar-heading">
          <div><strong>我的笔记</strong><small>{snapshot?.documents.length ?? 0} 篇</small></div>
          <button type="button" onClick={() => void createNote()} aria-label="新建笔记" title="新建笔记"><Plus size={16}/></button>
        </div>
        <button type="button" className="local-create-folder" onClick={() => void createFolder()}><FolderPlus size={14}/>新建文件夹</button>
        <div className="local-document-filters">
          <div className="local-view-filter-row" aria-label="笔记视图">
            <button type="button" className={viewFilter === 'all' ? 'active' : ''} onClick={() => setViewFilter('all')}>全部</button>
            <button type="button" className={viewFilter === 'favorites' ? 'active' : ''} onClick={() => setViewFilter('favorites')}><Star size={12}/>收藏</button>
            <button type="button" className={viewFilter === 'archived' ? 'active' : ''} onClick={() => setViewFilter('archived')}><Archive size={12}/>归档</button>
          </div>
          <label className="local-search-field"><Search size={13}/><input type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="搜索标题、正文或标签" aria-label="搜索本机笔记"/></label>
          <select className="local-tag-filter" value={tagFilter} onChange={(event) => setTagFilter(event.target.value)} aria-label="按标签筛选">
            <option value="">全部标签</option>
            {availableTags.map((tag) => <option value={tag} key={tag}>{tag}</option>)}
          </select>
        </div>
        <div className="local-folder-list">
          <div className="local-folder-heading"><Folder size={13}/>文件夹</div>
          <button type="button" className={folderFilterId === null ? 'local-folder-row active' : 'local-folder-row'} onClick={() => setFolderFilterId(null)}><span>全部笔记</span></button>
          {snapshot?.folders.map((folder) => <div className={folderFilterId === folder.id ? 'local-folder-row active' : 'local-folder-row'} key={folder.id}>
            <button type="button" className="local-folder-select" onClick={() => setFolderFilterId(folder.id)}>{folder.name}</button>
            <button type="button" className="local-folder-remove" onClick={() => void removeFolder(folder.id, folder.name)} aria-label={'删除文件夹 ' + folder.name}><Trash2 size={12}/></button>
          </div>)}
          {!snapshot?.folders.length && <p className="local-muted">尚未创建文件夹</p>}
        </div>
        <div className="local-document-list">
          {visibleDocuments.map((document) => <button
            type="button"
            key={document.id}
            className={document.id === selectedDocumentId ? 'local-document-item selected' : 'local-document-item'}
            onClick={() => void selectDocument(document.id)}
          >
            <strong>{document.title || '未命名笔记'}</strong>
            <span>{previewText(document)}</span>
            <small>{new Date(document.updated_at).toLocaleDateString('zh-CN')}{document.is_favorite ? ' · 已收藏' : ''}{document.is_pinned ? ' · 已置顶' : ''}</small>
          </button>)}
          {!visibleDocuments.length && <div className="local-empty"><BookOpenText size={23}/><b>{searchQuery || tagFilter || viewFilter !== 'all' || folderFilterId ? '没有匹配的笔记' : '还没有笔记'}</b><span>{searchQuery || tagFilter || viewFilter !== 'all' || folderFilterId ? '调整搜索词或筛选条件试试。' : '创建第一篇本机笔记。'}</span></div>}
        </div>
      </aside>

      <section className="local-note-editor">
        {activeDocument ? <>
          <div className="local-note-heading">
            <input value={title} onChange={(event) => changeTitle(event.target.value)} maxLength={180} aria-label="笔记标题" placeholder="无标题笔记"/>
            <select className="local-note-folder-select" aria-label="笔记文件夹" value={folderId ?? ''} onChange={(event) => changeFolder(event.target.value)}>
              <option value="">未分类</option>
              {snapshot?.folders.map((folder) => <option key={folder.id} value={folder.id}>{folder.name}</option>)}
            </select>
            <div className="local-note-heading-actions">
              <span className="local-save-state"><Check size={13}/>{statusLabel}</span>
              <button type="button" className={isFavorite ? 'local-flag-button active' : 'local-flag-button'} onClick={() => changeFavorite(!isFavorite)} aria-pressed={isFavorite} title={isFavorite ? '取消收藏' : '收藏笔记'}><Star size={14}/><span>收藏</span></button>
              <button type="button" className={isPinned ? 'local-flag-button active' : 'local-flag-button'} onClick={() => changePinned(!isPinned)} aria-pressed={isPinned} title={isPinned ? '取消置顶' : '置顶笔记'}><Pin size={14}/><span>置顶</span></button>
              <button type="button" className="local-flag-button" onClick={() => changeArchived(!isArchived)} aria-pressed={isArchived} title={isArchived ? '恢复笔记' : '归档笔记'}>{isArchived ? <ArchiveRestore size={14}/> : <Archive size={14}/>}<span>{isArchived ? '恢复' : '归档'}</span></button>
              <button type="button" className="local-delete-note" onClick={() => void removeNote()}><Trash2 size={14}/>删除</button>
            </div>
          </div>
          <div className="local-note-tags">
            <label htmlFor="local-note-tags-input">标签</label>
            <input id="local-note-tags-input" value={tagInput} onChange={(event) => changeTags(event.target.value)} placeholder="输入标签，使用逗号分隔" aria-label="笔记标签"/>
          </div>
          <div className="local-editor-surface">
            <KnowledgeEditor
              client={null}
              userId={workspaceId}
              documentId={activeDocument.id}
              editorReloadKey={0}
              content={contentJson}
              mediaUploading={mediaUploading}
              localMode
              onInsertImages={(files, selection, editor) => { void handleInsertFiles(files, selection, editor, 'image') }}
              onInsertAttachments={(files, selection, editor) => { void handleInsertFiles(files, selection, editor, 'attachment') }}
              onChange={changeContent}
              onEditorReady={() => undefined}
            />
          </div>
          <div className="local-attachments">
            <div className="local-attachments-heading"><span><HardDrive size={14}/>本机附件</span><small>{attachments.length} 个文件</small></div>
            {attachments.map((attachment) => {
              const url = attachmentUrls[attachment.id] ?? ''
              return <div className="local-attachment-row" key={attachment.id}>
                <span>{attachment.name}</span>
                <small>{attachment.size >= 1024 * 1024 ? (attachment.size / 1024 / 1024).toFixed(1) + ' MB' : Math.ceil(attachment.size / 1024) + ' KB'}</small>
                <a href={url || undefined} download={attachment.name}><Download size={13}/>下载</a>
                <button type="button" onClick={() => void removeAttachment(attachment)} aria-label={'删除附件 ' + attachment.name}><Trash2 size={13}/></button>
              </div>
            })}
            <p>图片和附件以文件原始内容保存在本设备，不需要云端签名链接。</p>
          </div>
        </> : <div className="local-empty-editor"><BookOpenText size={31}/><h2>给思考一个安放的地方</h2><p>创建或选择一篇本机笔记开始编辑。</p><button type="button" onClick={() => void createNote()}><Plus size={15}/>新建笔记</button></div>}
      </section>
    </div> : <section className="local-daily-section">
      <div className="local-daily-heading">
        <div><h1>日常记录</h1><p>记录保存在本设备，不依赖网络。</p></div>
        <button type="button" className="local-today-button" onClick={() => void selectDailyDate(todayKey)}>回到今天</button>
      </div>
      <div className="local-daily-calendar" aria-label="日常记录月历">
        <div className="local-calendar-toolbar">
          <button type="button" onClick={() => setDailyMonth((current) => shiftMonthDate(current, -1))} aria-label="上个月"><ChevronLeft size={17}/></button>
          <strong>{formatMonthTitle(dailyMonth)}</strong>
          <button type="button" onClick={() => setDailyMonth((current) => shiftMonthDate(current, 1))} aria-label="下个月"><ChevronRight size={17}/></button>
        </div>
        <div className="local-calendar-grid">
          {['日', '一', '二', '三', '四', '五', '六'].map((weekday) => <span className="local-calendar-weekday" key={weekday}>{weekday}</span>)}
          {calendarDays.map((day) => {
            const classes = [
              'local-calendar-day',
              !day.isCurrentMonth ? 'outside' : '',
              day.date === dailyDate ? 'selected' : '',
              day.date === todayKey ? 'today' : '',
            ].filter(Boolean).join(' ')
            return <button type="button" className={classes} key={day.date} onClick={() => void selectDailyDate(day.date)} aria-label={formatDailyDate(day.date)} aria-pressed={day.date === dailyDate}>
              <span>{day.day}</span>
              {recordedDates.has(day.date) && <i aria-label="已有记录"/>}
            </button>
          })}
        </div>
      </div>
      <div className="local-daily-editor">
        <h2>{formatDailyDate(dailyDate)}</h2>
        <textarea value={dailyContent} onChange={(event) => setDailyContent(event.target.value)} placeholder="今天发生了什么？写下想记录的事情、想法或值得记住的瞬间……" maxLength={100000} disabled={loadedDailyDate !== dailyDate} aria-label="日常记录正文"/>
        <div className="local-daily-footer"><span>{dailySaveStatus === 'saving' ? '本机保存中…' : dailySaveStatus === 'error' ? '保存失败' : '已保存在本机'}</span><span>{dailyContent.length.toLocaleString()} / 100,000</span></div>
        {dailyError && <p className="local-error">{dailyError}</p>}
      </div>
    </section>}

    <footer className="local-footer">
      <span><HardDrive size={13}/>本机模式 · 数据只保存在当前浏览器的本机数据库</span>
      <span>建议定期下载本机 ZIP 备份，并妥善保存。</span>
    </footer>
  </main>
}
