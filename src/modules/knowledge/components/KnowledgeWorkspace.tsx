import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type SetStateAction } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import type { Editor } from '@tiptap/core'
import {
  AlertCircle, Archive, BookOpenText, CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, Cloud, FilePlus2,
  FileText, Folder, FolderPlus, List, LogOut, Maximize2, Minimize2, MoreHorizontal, Pencil, Pin, Plus, Search, ShieldCheck, Star, Tag, Trash2, WifiOff, X,
} from 'lucide-react'
import {
  createKnowledgeDocument, createKnowledgeFolder, getKnowledgeDocument, getKnowledgeDocumentPreviewTexts,
  listKnowledgeDocumentSearchTexts, listKnowledgeDocuments, listKnowledgeFolders,
  removeKnowledgeDocument, removeKnowledgeDocuments, removeKnowledgeFolder, updateKnowledgeFolder,
  updateKnowledgeDocument,
} from '../services/knowledge'
import {
  beginDocumentRefreshRequest, isCurrentDocumentRefreshRequest,
} from '../services/documentRefreshRequests'
import { removeEmbeddedMediaObjects, removeKnowledgeAttachments, uploadEmbeddedMedia } from '../services/attachments'
import type { StorageUploadProgress } from '../services/storageUpload'
import { getNoteTagDisplay } from '../services/noteTagDisplay'
import { getMobileKeyboardInset } from '../services/mobileViewport'
import { KnowledgeEditor } from './KnowledgeEditor'
import { AttachmentsPanel } from './AttachmentsPanel'
import { DataManagementDialog } from './DataManagementDialog'
import { DailyRecordsWorkspace } from './DailyRecordsWorkspace'
import { clearDailyOfflineDrafts } from '../services/dailyOfflineDrafts'
import { deleteOfflineDraft, deleteOfflineDraftIfMatches, readOfflineDraft, saveOfflineDraft, type OfflineDraft } from '../services/offlineDrafts'
import {
  documentToPlainText, plainTextToDocument,
  type KnowledgeDocument, type KnowledgeDocumentListItem, type KnowledgeFolder, type TiptapDocument,
} from '../types'

type FilterMode = 'all' | 'favorites' | 'archived' | 'folder' | 'tag'

type EditableDocumentDraft = {
  documentId: string
  title: string
  contentJson: TiptapDocument
  tags: string[]
}

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' }).format(date)
}

function formatDateTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function formatStatusbarDateTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function getDocumentPreviewText(document: KnowledgeDocumentListItem, previewText?: string): string {
  const summary = document.summary?.replace(/\s+/g, ' ').trim()
  const content = previewText?.replace(/\s+/g, ' ').trim()
  return summary || content || '打开笔记查看内容'
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请检查网络后重试。'
}

function sortKnowledgeDocuments(items: KnowledgeDocumentListItem[]): KnowledgeDocumentListItem[] {
  return [...items].sort((a, b) => {
    const pinOrder = Number(Boolean(b.is_pinned)) - Number(Boolean(a.is_pinned))
    if (pinOrder !== 0) return pinOrder
    return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  })
}

function normalizeTags(value: string): string[] {
  return value.split(/[,，\n]/g).map((tag) => tag.trim().replace(/^#/, '').slice(0, 30)).filter(Boolean)
}

function collectEmbeddedMediaPaths(value: unknown, paths = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectEmbeddedMediaPaths(item, paths)
    return paths
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if ((record.type === 'embeddedImage' || record.type === 'embeddedAttachment') &&
      record.attrs && typeof record.attrs === 'object') {
      const path = (record.attrs as Record<string, unknown>).path
      if (typeof path === 'string' && path.length > 0) paths.add(path)
    }
    for (const item of Object.values(record)) collectEmbeddedMediaPaths(item, paths)
  }
  return paths
}

function stableSerialize(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? String(value)
  if (Array.isArray(value)) return '[' + value.map(stableSerialize).join(',') + ']'
  const record = value as Record<string, unknown>
  return '{' + Object.keys(record).sort()
    .map((key) => JSON.stringify(key) + ':' + stableSerialize(record[key]))
    .join(',') + '}'
}

export function KnowledgeWorkspace({ client, session }: { client: SupabaseClient; session: Session }) {
  const userId = session.user.id
  const [activeModule, setActiveModule] = useState<'knowledge' | 'daily'>('knowledge')
  const [dailyReloadKey, setDailyReloadKey] = useState(0)
  const [dailyRealtimeReloadToken, setDailyRealtimeReloadToken] = useState(0)
  const dailyPersistRef = useRef<(() => Promise<boolean>) | null>(null)
  const registerDailyPersist = useCallback((handler: (() => Promise<boolean>) | null) => {
    dailyPersistRef.current = handler
  }, [])
  const [folders, setFolders] = useState<KnowledgeFolder[]>([])
  const [documents, setDocuments] = useState<KnowledgeDocumentListItem[]>([])
  const [documentContents, setDocumentContents] = useState<Record<string, { version: number; contentJson: TiptapDocument }>>({})
  const documentContentsRef = useRef<Record<string, { version: number; contentJson: TiptapDocument }>>({})
  const [previewTexts, setPreviewTexts] = useState<Record<string, { version: number; text: string }>>({})
  const previewRequestsRef = useRef(new Set<string>())
  const [previewLoadingIds, setPreviewLoadingIds] = useState<string[]>([])
  const [searchTextById, setSearchTextById] = useState<Record<string, string> | null>(null)
  const [searchIndexLoading, setSearchIndexLoading] = useState(false)
  const [searchIndexError, setSearchIndexError] = useState('')
  const searchIndexRequestRef = useRef(0)
  const [activeDocumentLoading, setActiveDocumentLoading] = useState(false)
  const documentDetailRequestRef = useRef(0)
  const [visibleNoteLimit, setVisibleNoteLimit] = useState(30)
  const [selectedDocumentId, setSelectedDocumentIdState] = useState<string | null>(null)
  const selectedDocumentIdRef = useRef<string | null>(null)
  const noteEditorRef = useRef<HTMLDivElement>(null)
  const [expandedEditorOpen, setExpandedEditorOpen] = useState(false)
  const expandEditorButtonRef = useRef<HTMLButtonElement>(null)
  const documentsRef = useRef<KnowledgeDocumentListItem[]>([])
  const pinningDocumentIdsRef = useRef(new Set<string>())
  const selectionRequestRef = useRef(0)
  const refreshRequestRef = useRef(0)
  const refreshPromiseRef = useRef<Promise<boolean> | null>(null)
  const documentRefreshRequestsRef = useRef(new Map<string, number>())
  const [documentDrafts, setDocumentDrafts] = useState<Record<string, EditableDocumentDraft>>({})
  const documentDraftsRef = useRef(documentDrafts)
  documentDraftsRef.current = documentDrafts
  const [filterMode, setFilterMode] = useState<FilterMode>('all')
  const [notesCollapsed, setNotesCollapsed] = useState(false)
  const [mobileFileDrawerOpen, setMobileFileDrawerOpen] = useState(false)
  const [mobileListView, setMobileListView] = useState(false)
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false)
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)
  const [mobileKeyboardInset, setMobileKeyboardInset] = useState(0)
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const updateKeyboardInset = () => {
      if (!window.matchMedia('(max-width: 760px)').matches) {
        setMobileKeyboardInset(0)
        return
      }
      setMobileKeyboardInset(getMobileKeyboardInset(
        window.innerHeight,
        viewport.height,
        viewport.offsetTop,
      ))
    }
    viewport.addEventListener('resize', updateKeyboardInset)
    viewport.addEventListener('scroll', updateKeyboardInset)
    window.addEventListener('resize', updateKeyboardInset)
    window.addEventListener('orientationchange', updateKeyboardInset)
    updateKeyboardInset()
    return () => {
      viewport.removeEventListener('resize', updateKeyboardInset)
      viewport.removeEventListener('scroll', updateKeyboardInset)
      window.removeEventListener('resize', updateKeyboardInset)
      window.removeEventListener('orientationchange', updateKeyboardInset)
    }
  }, [])
  useEffect(() => {
    if (!expandedEditorOpen) return
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const focusFrame = window.requestAnimationFrame(() => {
      noteEditorRef.current?.querySelector<HTMLInputElement>('.note-heading-input')?.focus({ preventScroll: true })
    })
    return () => {
      window.cancelAnimationFrame(focusFrame)
      document.body.style.overflow = previousOverflow
      window.requestAnimationFrame(() => expandEditorButtonRef.current?.focus())
    }
  }, [expandedEditorOpen])
  const [noteSelectionMode, setNoteSelectionMode] = useState(false)
  const [selectedNoteIds, setSelectedNoteIds] = useState<string[]>([])
  const [showBulkDeleteDialog, setShowBulkDeleteDialog] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null)
  const [activeTag, setActiveTag] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [tagInput, setTagInput] = useState('')
  const [showAllStatusTags, setShowAllStatusTags] = useState(false)
  useEffect(() => {
    setShowAllStatusTags(false)
  }, [selectedDocumentId])
  const [loading, setLoading] = useState(true)
  const [savingDocumentIds, setSavingDocumentIds] = useState<string[]>([])
  const [pinningDocumentIds, setPinningDocumentIds] = useState<string[]>([])
  const [mediaUploading, setMediaUploading] = useState(false)
  const [mediaUploadProgress, setMediaUploadProgress] = useState<{ fileName: string; progress: StorageUploadProgress } | null>(null)
  const [conflictsByDocumentId, setConflictsByDocumentId] = useState<Record<string, boolean>>({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showFolderDialog, setShowFolderDialog] = useState(false)
  const [showDataDialog, setShowDataDialog] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null)
  const [localDraftAvailable, setLocalDraftAvailable] = useState<OfflineDraft | null>(null)
  const [showLocalDraftToast, setShowLocalDraftToast] = useState(false)
  const [recoveryPendingByDocumentId, setRecoveryPendingByDocumentId] = useState<Record<string, boolean>>({})
  const [localDraftSaving, setLocalDraftSaving] = useState(false)
  const [localDraftError, setLocalDraftError] = useState('')
  const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' ? true : navigator.onLine)
  const [folderBusy, setFolderBusy] = useState(false)
  const [editorReloadKey, setEditorReloadKey] = useState(0)
  const [editorBinding, setEditorBinding] = useState<{ documentId: string; editor: Editor } | null>(null)
  const savingDocumentIdsRef = useRef(new Set<string>())
  const savingPromisesRef = useRef(new Map<string, Promise<boolean>>())
  const draftRef = useRef({ documentId: null as string | null, hasChanges: false, version: 0 })
  const uncommittedMediaPathsRef = useRef(new Set<string>())
  const pendingMediaRemovalPathsRef = useRef(new Set<string>())

  // All transient workspace feedback is surfaced as a top-right toast.
  useEffect(() => {
    if (!error) return
    const timer = window.setTimeout(() => setError(''), 6500)
    return () => window.clearTimeout(timer)
  }, [error])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 3800)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!localDraftError) return
    const timer = window.setTimeout(() => setLocalDraftError(''), 6500)
    return () => window.clearTimeout(timer)
  }, [localDraftError])

  useEffect(() => {
    if (!localDraftAvailable) {
      setShowLocalDraftToast(false)
      return
    }
    setShowLocalDraftToast(true)
    const timer = window.setTimeout(() => setShowLocalDraftToast(false), 12000)
    return () => window.clearTimeout(timer)
  }, [localDraftAvailable])

  documentsRef.current = documents

  const applyDocumentRecord = useCallback((updated: KnowledgeDocument) => {
    const { content_json: contentJson, ...listItem } = updated
    const current = documentsRef.current
    const next = sortKnowledgeDocuments(current.some((item) => item.id === updated.id)
      ? current.map((item) => item.id === updated.id ? listItem : item)
      : [...current, listItem])
    documentsRef.current = next
    setDocuments(next)

    const contentEntry = { version: updated.version, contentJson }
    documentContentsRef.current = { ...documentContentsRef.current, [updated.id]: contentEntry }
    setDocumentContents(documentContentsRef.current)
    const plainText = documentToPlainText(contentJson)
    setPreviewTexts((currentPreviews) => ({
      ...currentPreviews,
      [updated.id]: { version: updated.version, text: plainText },
    }))
    setSearchTextById((currentSearch) => currentSearch
      ? { ...currentSearch, [updated.id]: plainText }
      : currentSearch)
  }, [])

  const removeDocumentRecords = useCallback((documentIds: string[]) => {
    const removedIds = new Set(documentIds)
    const next = documentsRef.current.filter((item) => !removedIds.has(item.id))
    documentsRef.current = next
    setDocuments(next)

    const nextContents = { ...documentContentsRef.current }
    const nextPreviews: Record<string, { version: number; text: string }> = {}
    for (const [id, preview] of Object.entries(previewTexts)) {
      if (!removedIds.has(id)) nextPreviews[id] = preview
    }
    for (const id of removedIds) delete nextContents[id]
    documentContentsRef.current = nextContents
    setDocumentContents(nextContents)
    setPreviewTexts(nextPreviews)
    setSearchTextById((currentSearch) => currentSearch
      ? Object.fromEntries(Object.entries(currentSearch).filter(([id]) => !removedIds.has(id)))
      : currentSearch)
  }, [previewTexts])

  const selectedMetadata = useMemo(
    () => documents.find((document) => document.id === selectedDocumentId) ?? null,
    [documents, selectedDocumentId],
  )
  const activeDocument = useMemo(() => {
    if (!selectedMetadata) return null
    const cached = documentContents[selectedMetadata.id]
    if (!cached || cached.version !== selectedMetadata.version) return null
    return { ...selectedMetadata, content_json: cached.contentJson } as KnowledgeDocument
  }, [selectedMetadata, documentContents])

  useEffect(() => {
    if (!selectedDocumentId || !selectedMetadata) {
      setActiveDocumentLoading(false)
      return
    }
    const cached = documentContentsRef.current[selectedDocumentId]
    if (cached && cached.version === selectedMetadata.version) {
      setActiveDocumentLoading(false)
      return
    }

    const requestId = ++documentDetailRequestRef.current
    const requestedDocumentId = selectedDocumentId
    setActiveDocumentLoading(true)
    void getKnowledgeDocument(client, userId, requestedDocumentId).then((remoteDocument) => {
      if (
        requestId !== documentDetailRequestRef.current ||
        selectedDocumentIdRef.current !== requestedDocumentId
      ) return
      if (!remoteDocument) {
        setError('这篇笔记已不存在，列表已刷新。')
        setSelectedDocumentIdState(null)
        selectedDocumentIdRef.current = null
        return
      }
      applyDocumentRecord(remoteDocument)
    }).catch((loadError: unknown) => {
      if (requestId === documentDetailRequestRef.current) {
        setError('无法加载笔记正文：' + getErrorMessage(loadError))
      }
    }).finally(() => {
      if (requestId === documentDetailRequestRef.current) setActiveDocumentLoading(false)
    })

    return () => {
      if (requestId === documentDetailRequestRef.current) documentDetailRequestRef.current += 1
    }
  }, [selectedDocumentId, selectedMetadata?.version, client, userId, applyDocumentRecord])

  const activeDraft = activeDocument ? documentDrafts[activeDocument.id] ?? null : null
  const title = activeDraft?.title ?? activeDocument?.title ?? ''
  const contentJson = activeDraft?.contentJson ?? activeDocument?.content_json ?? plainTextToDocument('')
  const tags = activeDraft?.tags ?? activeDocument?.tags ?? []
  const statusbarTagDisplay = getNoteTagDisplay(tags.length, showAllStatusTags)
  const statusbarTagsExpanded = showAllStatusTags && statusbarTagDisplay.canExpand
  const conflict = Boolean(activeDocument && conflictsByDocumentId[activeDocument.id])
  const recoveryPending = Boolean(activeDocument && recoveryPendingByDocumentId[activeDocument.id])

  const scrollSelectedNoteToTop = useCallback(() => {
    window.requestAnimationFrame(() => {
      const target = noteEditorRef.current
      if (!target) return
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      target.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' })
    })
  }, [])

  const selectDocumentState = useCallback((documentId: string | null) => {
    const previousDocumentId = selectedDocumentIdRef.current
    if (previousDocumentId !== documentId) {
      selectionRequestRef.current += 1
      const nextDocument = documentId ? documentsRef.current.find((item) => item.id === documentId) : null
      draftRef.current = {
        documentId,
        hasChanges: false,
        version: nextDocument?.version ?? 0,
      }
    }
    selectedDocumentIdRef.current = documentId
    setSelectedDocumentIdState(documentId)
  }, [])

  const updateDocumentDraft = useCallback((
    documentId: string,
    update: (draft: EditableDocumentDraft) => EditableDocumentDraft,
  ) => {
    setDocumentDrafts((current) => {
      const source = documentsRef.current.find((item) => item.id === documentId)
      const content = documentContentsRef.current[documentId]
      if (!source || !content || content.version !== source.version) return current
      const base = current[documentId] ?? {
        documentId,
        title: source.title,
        contentJson: content.contentJson,
        tags: [...(source.tags ?? [])],
      }
      const nextDraft = update(base)
      if (nextDraft.documentId !== documentId) return current
      return { ...current, [documentId]: nextDraft }
    })
  }, [])

  const clearDocumentDraft = useCallback((documentId: string) => {
    setDocumentDrafts((current) => {
      if (!(documentId in current)) return current
      const next = { ...current }
      delete next[documentId]
      return next
    })
  }, [])

  const clearAllDocumentDrafts = useCallback(() => setDocumentDrafts({}), [])

  const setDocumentConflict = useCallback((documentId: string, value: boolean) => {
    setConflictsByDocumentId((current) => {
      if (Boolean(current[documentId]) === value) return current
      const next = { ...current }
      if (value) next[documentId] = true
      else delete next[documentId]
      return next
    })
  }, [])

  const setDocumentRecoveryPending = useCallback((documentId: string, value: boolean) => {
    setRecoveryPendingByDocumentId((current) => {
      if (Boolean(current[documentId]) === value) return current
      const next = { ...current }
      if (value) next[documentId] = true
      else delete next[documentId]
      return next
    })
  }, [])

  const clearAllDocumentStatuses = useCallback(() => {
    setConflictsByDocumentId({})
    setRecoveryPendingByDocumentId({})
  }, [])

  const setTitle = useCallback((value: string) => {
    if (activeDocument) updateDocumentDraft(activeDocument.id, (draft) => ({ ...draft, title: value }))
  }, [activeDocument, updateDocumentDraft])

  const setContentJson = useCallback((value: TiptapDocument) => {
    if (activeDocument) updateDocumentDraft(activeDocument.id, (draft) => ({ ...draft, contentJson: value }))
  }, [activeDocument, updateDocumentDraft])

  const setTags = useCallback((value: SetStateAction<string[]>) => {
    if (activeDocument) updateDocumentDraft(activeDocument.id, (draft) => ({
      ...draft,
      tags: typeof value === 'function' ? value(draft.tags) : [...value],
    }))
  }, [activeDocument, updateDocumentDraft])



  const notify = useCallback((message: string, type: 'success' | 'error') => {
    if (type === 'error') setError(message)
    else setNotice(message)
  }, [])
  const handleEditorReady = useCallback((
    documentId: string,
    editor: Editor | null,
    owner?: Editor,
  ) => {
    setEditorBinding((current) => {
      if (!editor) return owner && current?.editor === owner ? null : current
      if (editor.isDestroyed) return current?.editor === editor ? null : current
      return { documentId, editor }
    })
  }, [])
  const activeEditor = activeDocument && editorBinding?.documentId === activeDocument.id && !editorBinding.editor.isDestroyed
    ? editorBinding.editor
    : null

  const isSearchActive = Boolean(searchQuery.trim())

  useEffect(() => {
    if (!isSearchActive || searchTextById !== null) return
    const requestId = ++searchIndexRequestRef.current
    setSearchIndexLoading(true)
    setSearchIndexError('')
    void listKnowledgeDocumentSearchTexts(client, userId).then((searchText) => {
      if (requestId === searchIndexRequestRef.current) setSearchTextById(searchText)
    }).catch((searchError: unknown) => {
      if (requestId === searchIndexRequestRef.current) {
        setSearchIndexError('全文搜索内容加载失败：' + getErrorMessage(searchError))
      }
    }).finally(() => {
      if (requestId === searchIndexRequestRef.current) setSearchIndexLoading(false)
    })
    return () => {
      if (requestId === searchIndexRequestRef.current) searchIndexRequestRef.current += 1
    }
  }, [isSearchActive, searchTextById, client, userId])

  useEffect(() => {
    if (isSearchActive) return
    setSearchIndexLoading(false)
    setSearchIndexError('')
    setSearchTextById(null)
  }, [isSearchActive])

  const visibleDocuments = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase()
    return documents.filter((document) => {
      if (filterMode === 'archived') {
        if (!document.is_archived) return false
      } else if (document.is_archived) return false
      if (filterMode === 'favorites' && !document.is_favorite) return false
      if (filterMode === 'folder' && document.folder_id !== activeFolderId) return false
      if (filterMode === 'tag' && (!activeTag || !document.tags?.includes(activeTag))) return false
      if (!query) return true
      if (!searchTextById) return false
      const text = document.title + ' ' + (searchTextById[document.id] ?? '') + ' ' + (document.tags ?? []).join(' ')
      return text.toLocaleLowerCase().includes(query)
    })
  }, [documents, filterMode, activeFolderId, activeTag, searchQuery, searchTextById])

  const pagedDocuments = visibleDocuments.slice(0, visibleNoteLimit)
  const missingPreviewIds = isSearchActive ? [] : pagedDocuments
    .filter((document) => !document.summary?.trim() &&
      previewTexts[document.id]?.version !== document.version &&
      !previewRequestsRef.current.has(document.id))
    .map((document) => document.id)
  const previewRequestKey = missingPreviewIds.join('|')

  useEffect(() => {
    if (!previewRequestKey) return
    const ids = previewRequestKey.split('|')
    ids.forEach((id) => previewRequestsRef.current.add(id))
    setPreviewLoadingIds((current) => [...new Set([...current, ...ids])])
    void getKnowledgeDocumentPreviewTexts(client, userId, ids).then((previews) => {
      setPreviewTexts((current) => {
        const next = { ...current }
        for (const preview of previews) {
          next[preview.id] = { version: preview.version, text: preview.text }
        }
        return next
      })
    }).catch((previewError: unknown) => {
      setError('笔记列表预览加载失败：' + getErrorMessage(previewError))
    }).finally(() => {
      ids.forEach((id) => previewRequestsRef.current.delete(id))
      setPreviewLoadingIds((current) => current.filter((id) => !ids.includes(id)))
    })
  }, [previewRequestKey, client, userId])


  const selectedVisibleCount = pagedDocuments.reduce(
    (count, document) => count + (selectedNoteIds.includes(document.id) ? 1 : 0), 0,
  )
  const allVisibleNotesSelected = pagedDocuments.length > 0 && selectedVisibleCount === pagedDocuments.length
  const selectedNotesForDeletion = documents.filter((document) => selectedNoteIds.includes(document.id))

  useEffect(() => {
    setSelectedNoteIds([])
    setNoteSelectionMode(false)
    setShowBulkDeleteDialog(false)
    setVisibleNoteLimit(30)
  }, [filterMode, activeFolderId, activeTag, searchQuery])

  const availableTags = useMemo(
    () => [...new Set(documents.filter((document) => !document.is_archived).flatMap((document) => document.tags ?? []))]
      .sort((a, b) => a.localeCompare(b, 'zh-CN')),
    [documents],
  )
  const activeFolder = folders.find((folder) => folder.id === activeFolderId) ?? null
  const activeFolderNoteCount = documents.filter((document) => document.folder_id === activeFolderId && !document.is_archived).length
  const isEmptyFolderSelection = filterMode === 'folder' && !loading && activeFolderNoteCount === 0
  const activePrimaryCollectionNoteCount = filterMode === 'all'
    ? documents.filter((document) => !document.is_archived).length
    : filterMode === 'favorites'
      ? documents.filter((document) => document.is_favorite && !document.is_archived).length
      : filterMode === 'archived'
        ? documents.filter((document) => document.is_archived).length
        : null
  const isEmptyPrimaryCollectionSelection = !loading && activePrimaryCollectionNoteCount === 0
  const hideEmptyListNavigation = isEmptyFolderSelection || isEmptyPrimaryCollectionSelection
  const saving = Boolean(activeDocument && savingDocumentIds.includes(activeDocument.id))
  const hasChanges = Boolean(activeDocument && (
    title.trim() !== activeDocument.title ||
    stableSerialize(contentJson) !== stableSerialize(activeDocument.content_json) ||
    stableSerialize(tags) !== stableSerialize(activeDocument.tags ?? [])
  ))
  const preserveActiveDraftLocally = useCallback(() => {
    if (!activeDocument || !hasChanges) return
    void saveOfflineDraft(
      userId, activeDocument.id, activeDocument.version,
      title, contentJson, tags,
    ).catch((draftError: unknown) => {
      setLocalDraftError('本机草稿保存失败：' + getErrorMessage(draftError))
    })
  }, [activeDocument, hasChanges, userId, title, contentJson, tags])
  draftRef.current = { documentId: selectedDocumentId, hasChanges, version: activeDocument?.version ?? 0 }

  const refresh = useCallback((silent = false): Promise<boolean> => {
    const requestId = ++refreshRequestRef.current
    if (!silent) setLoading(true)

    const request = (async (): Promise<boolean> => {
      try {
        const [nextFolders, nextDocuments] = await Promise.all([
          listKnowledgeFolders(client),
          listKnowledgeDocuments(client),
        ])
        // Realtime bursts can start overlapping reads. Only the newest result
        // may replace workspace state; older callers wait for that read below.
        if (requestId !== refreshRequestRef.current) return false

        setFolders(nextFolders)
        documentsRef.current = nextDocuments
        setDocuments(nextDocuments)

        const nextVersions = new Map(nextDocuments.map((document) => [document.id, document.version]))
        const retainedContent = Object.fromEntries(
          Object.entries(documentContentsRef.current).filter(([documentId, entry]) =>
            nextVersions.get(documentId) === entry.version,
          ),
        )
        documentContentsRef.current = retainedContent
        setDocumentContents(retainedContent)
        setPreviewTexts((currentPreviews) => Object.fromEntries(
          Object.entries(currentPreviews).filter(([documentId, entry]) =>
            nextVersions.get(documentId) === entry.version,
          ),
        ))
        searchIndexRequestRef.current += 1
        setSearchTextById(null)
        setSearchIndexLoading(false)
        setSearchIndexError('')

        const preferredId = selectedDocumentIdRef.current
        const nextId = preferredId && nextDocuments.some((document) => document.id === preferredId)
          ? preferredId
          : nextDocuments[0]?.id ?? null
        selectDocumentState(nextId)
        return true
      } catch (loadError) {
        if (requestId === refreshRequestRef.current) {
          setError('无法读取知识库：' + getErrorMessage(loadError))
        }
        return false
      } finally {
        if (requestId === refreshRequestRef.current) setLoading(false)
      }
    })()

    let coordinated: Promise<boolean>
    coordinated = request.then(async (applied) => {
      if (applied) return true
      const newest = refreshPromiseRef.current
      return newest && newest !== coordinated ? newest : false
    })
    refreshPromiseRef.current = coordinated
    return coordinated
  }, [client, selectDocumentState])

  useEffect(() => { void refresh() }, [refresh])

  useEffect(() => {
    setShowAllStatusTags(false)
    if (!activeDocument) {
      setTagInput('')
      setLocalDraftAvailable(null)
      return
    }
    setDocumentDrafts((current) => current[activeDocument.id] ? current : ({
      ...current,
      [activeDocument.id]: {
        documentId: activeDocument.id,
        title: activeDocument.title,
        contentJson: activeDocument.content_json,
        tags: [...(activeDocument.tags ?? [])],
      },
    }))
    setTagInput('')
    setLocalDraftAvailable(null)
    setLocalDraftError('')
    let current = true
    void readOfflineDraft(userId, activeDocument.id).then((localDraft) => {
      if (!current || !localDraft) return
      const cloudAlreadyHasDraft = localDraft.title === activeDocument.title &&
        JSON.stringify(localDraft.content_json) === JSON.stringify(activeDocument.content_json) &&
        JSON.stringify(localDraft.tags) === JSON.stringify(activeDocument.tags ?? [])
      if (cloudAlreadyHasDraft) {
        void deleteOfflineDraftIfMatches(userId, activeDocument.id, localDraft.title, localDraft.content_json, localDraft.tags)
        return
      }
      if (selectedDocumentIdRef.current === activeDocument.id) setLocalDraftAvailable(localDraft)
    }).catch((draftError: unknown) => {
      if (current) setLocalDraftError('无法读取本机草稿：' + getErrorMessage(draftError))
    })
    return () => { current = false }
  }, [activeDocument?.id, editorReloadKey, userId])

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

    const task = (async () => {
      try {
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

          const nextMediaPaths = collectEmbeddedMediaPaths(saveContent)
          const mediaPrefix = userId + '/' + documentId + '/embedded-media/'
          for (const path of collectEmbeddedMediaPaths(sourceDocument.content_json)) {
            if (!nextMediaPaths.has(path)) pendingMediaRemovalPathsRef.current.add(path)
          }
          for (const path of [...uncommittedMediaPathsRef.current]) {
            if (!path.startsWith(mediaPrefix)) continue
            if (nextMediaPaths.has(path)) pendingMediaRemovalPathsRef.current.delete(path)
            else pendingMediaRemovalPathsRef.current.add(path)
            uncommittedMediaPathsRef.current.delete(path)
          }
          for (const path of nextMediaPaths) pendingMediaRemovalPathsRef.current.delete(path)
          const pendingForDocument = [...pendingMediaRemovalPathsRef.current]
            .filter((path) => path.startsWith(mediaPrefix))
          if (pendingForDocument.length > 0) {
            try {
              await removeEmbeddedMediaObjects(client, userId, documentId, pendingForDocument)
              for (const path of pendingForDocument) pendingMediaRemovalPathsRef.current.delete(path)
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
      } finally {
        savingPromisesRef.current.delete(documentId)
      }
    })()
    savingPromisesRef.current.set(documentId, task)
    return task
  }, [activeDocument, client, userId, hasChanges, recoveryPending, conflict, title, contentJson, tags, mediaUploading, applyDocumentRecord, setDocumentConflict, setDocumentRecoveryPending])

  useEffect(() => {
    if (!activeDocument || !hasChanges || conflict || recoveryPending || bulkDeleting) return
    const timer = window.setTimeout(() => { void persistDraft() }, 900)
    return () => window.clearTimeout(timer)
  }, [activeDocument?.id, activeDocument?.version, hasChanges, title, contentJson, tags, conflict, recoveryPending, bulkDeleting, persistDraft])

  useEffect(() => {
    if (!activeDocument || !hasChanges || bulkDeleting) return
    let cancelled = false
    setLocalDraftSaving(true)
    const timer = window.setTimeout(() => {
      void saveOfflineDraft(userId, activeDocument.id, activeDocument.version, title, contentJson, tags)
        .then(() => { if (!cancelled) setLocalDraftError('') })
        .catch((draftError: unknown) => { if (!cancelled) setLocalDraftError('本机草稿保存失败：' + getErrorMessage(draftError)) })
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
  }, [persistDraft])

  useEffect(() => {
    // Broadcast topics are private and scoped to the authenticated user.
    // Database triggers send metadata only (never note or journal content).
    client.realtime.setAuth(session.access_token)
    const channel = client
      .channel('user:' + userId, { config: { private: true } })
      .on('broadcast', { event: 'table_change' }, (message) => {
        const event = (message.payload ?? message) as {
          table?: string
          operation?: string
          id?: string
          version?: string | number | null
          record_date?: string | null
        }
        if (!event.table || !event.operation) return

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
        const request = beginDocumentRefreshRequest(documentRefreshRequestsRef.current, changedDocumentId)
        const isDelete = event.operation === 'DELETE'
        const isActiveDocument = changedDocumentId === draftRef.current.documentId
        const eventVersion = Number(event.version)

        // Ignore our own in-flight writes and stale echoes already represented
        // by the active local baseline. A new token also invalidates older reads.
        if (isActiveDocument && savingDocumentIdsRef.current.has(changedDocumentId) && !isDelete) return
        if (
          isActiveDocument &&
          !isDelete &&
          Number.isFinite(eventVersion) &&
          eventVersion <= draftRef.current.version
        ) return

        if (isActiveDocument && draftRef.current.hasChanges) {
          setDocumentConflict(changedDocumentId, true)
          setError('另一设备修改或删除了当前笔记。本地草稿仍保留，请先处理版本冲突。')
          return
        }

        // Keep the broad reconciliation for the active editor and deletes.
        // A non-active INSERT/UPDATE only needs the single changed row.
        if (isActiveDocument || isDelete) {
          void refresh(true).then(() => {
            if (!isCurrentDocumentRefreshRequest(documentRefreshRequestsRef.current, request)) return
            if (isDelete) clearDocumentDraft(changedDocumentId)
            if (isActiveDocument) setEditorReloadKey((current) => current + 1)
          })
          return
        }

        void getKnowledgeDocument(client, userId, changedDocumentId).then((remoteDocument) => {
          if (!isCurrentDocumentRefreshRequest(documentRefreshRequestsRef.current, request)) return
          if (!remoteDocument) {
            // The row may have been deleted while this read was in flight.
            void refresh(true)
            return
          }

          const sourceDocument = documentsRef.current.find((item) => item.id === changedDocumentId)
          const sourceContent = documentContentsRef.current[changedDocumentId]
          const localDraft = documentDraftsRef.current[changedDocumentId]
          const localDraftHasChanges = Boolean(localDraft && (
            !sourceDocument ||
            !sourceContent ||
            sourceContent.version !== sourceDocument.version ||
            localDraft.title !== sourceDocument.title ||
            stableSerialize(localDraft.contentJson) !== stableSerialize(sourceContent.contentJson) ||
            stableSerialize(localDraft.tags) !== stableSerialize(sourceDocument.tags ?? [])
          ))
          const isActiveNow = selectedDocumentIdRef.current === changedDocumentId
          const activeDraftHasChanges = isActiveNow &&
            draftRef.current.documentId === changedDocumentId &&
            draftRef.current.hasChanges

          applyDocumentRecord(remoteDocument)

          if (localDraft && !localDraftHasChanges && !activeDraftHasChanges) {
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
          } else if (localDraftHasChanges || activeDraftHasChanges) {
            setDocumentConflict(changedDocumentId, true)
            if (isActiveNow) {
              setError('另一设备修改了当前笔记。本地草稿仍保留，请先处理版本冲突。')
            }
          }

          if (isActiveNow && !localDraftHasChanges && !activeDraftHasChanges) {
            setEditorReloadKey((current) => current + 1)
          }
        }).catch((syncError: unknown) => {
          if (!isCurrentDocumentRefreshRequest(documentRefreshRequestsRef.current, request)) return
          setError('同步另一笔记的远端变更失败：' + getErrorMessage(syncError))
        })
      })
      .subscribe()

    return () => { void client.removeChannel(channel) }
  }, [client, session.access_token, userId, refresh, applyDocumentRecord, clearDocumentDraft, setDocumentConflict])

  useEffect(() => {
    if (loading) return
    if (!visibleDocuments.some((document) => document.id === selectedDocumentId)) {
      const nextId = visibleDocuments[0]?.id ?? null
      preserveActiveDraftLocally()
      void persistDraft()
      selectDocumentState(nextId)
      scrollSelectedNoteToTop()
    }
  }, [visibleDocuments, selectedDocumentId, loading, persistDraft, selectDocumentState, preserveActiveDraftLocally, scrollSelectedNoteToTop])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && expandedEditorOpen) {
        event.preventDefault()
        setExpandedEditorOpen(false)
        return
      }
      if (event.key === 'Escape' && mobileMoreOpen) {
        event.preventDefault()
        setMobileMoreOpen(false)
        return
      }
      if (event.key === 'Escape' && mobileFileDrawerOpen) {
        event.preventDefault()
        setMobileFileDrawerOpen(false)
        return
      }
      if (event.key === 'Escape' && mobileSearchOpen) {
        event.preventDefault()
        setMobileSearchOpen(false)
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (activeModule === 'daily') void dailyPersistRef.current?.()
        else void persistDraft(true, true)
      }
    }
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!draftRef.current.hasChanges && !mediaUploading) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [activeModule, persistDraft, mobileMoreOpen, mobileFileDrawerOpen, mobileSearchOpen, expandedEditorOpen])

  async function selectDocument(documentId: string) {
    if (documentId === selectedDocumentId) {
      setMobileListView(false)
      setMobileFileDrawerOpen(false)
      setMobileSearchOpen(false)
      scrollSelectedNoteToTop()
      return
    }
    if (mediaUploading) { setError('媒体上传完成后再切换笔记。'); return }
    setMobileListView(false)
    setMobileFileDrawerOpen(false)
    setMobileSearchOpen(false)
    setMobileMoreOpen(false)
    // Keep the current note's snapshot/save bound to its own ID, but never block
    // navigation to the requested note on a remote save or conflict result.
    preserveActiveDraftLocally()
    void persistDraft()
    selectDocumentState(documentId)
    scrollSelectedNoteToTop()
  }

  async function insertMediaFiles(
    files: File[],
    kind: 'image' | 'attachment',
    selection: { from: number; to: number } | null,
    sourceEditor: Editor,
  ) {
    if (!files.length) return
    if (!activeDocument || sourceEditor.isDestroyed ||
      selectedDocumentIdRef.current !== activeDocument.id) {
      setError('笔记已切换，请在当前笔记中重新插入媒体。')
      return
    }
    if (!isOnline) {
      setError('当前离线，不能上传图片或附件。')
      return
    }

    const targetDocumentId = activeDocument.id
    const targetEditor = sourceEditor
    setMediaUploading(true)
    setMediaUploadProgress(null)
    try {
    const nodes: Array<Record<string, unknown>> = []
    const uploadedPaths: string[] = []
    const failures: string[] = []

    for (const file of files) {
      try {
        const uploaded = await uploadEmbeddedMedia(client, userId, targetDocumentId, file, kind, (progress) => setMediaUploadProgress({ fileName: file.name, progress }))
        uncommittedMediaPathsRef.current.add(uploaded.path)
        uploadedPaths.push(uploaded.path)
        if (kind === 'image') {
          nodes.push({
            type: 'embeddedImage',
            attrs: { path: uploaded.path, name: uploaded.name, mimeType: uploaded.contentType, alt: uploaded.name, width: 100 },
          })
        } else {
          nodes.push({
            type: 'embeddedAttachment',
            attrs: { path: uploaded.path, name: uploaded.name, mimeType: uploaded.contentType, size: uploaded.size },
          })
        }
      } catch (uploadError) {
        failures.push(file.name + '：' + getErrorMessage(uploadError))
      }
    }

    if (nodes.length > 0) {
      if (targetEditor.isDestroyed || draftRef.current.documentId !== targetDocumentId) {
        for (const path of uploadedPaths) {
          uncommittedMediaPathsRef.current.delete(path)
          pendingMediaRemovalPathsRef.current.add(path)
        }
        try {
          await removeEmbeddedMediaObjects(client, userId, targetDocumentId, uploadedPaths)
          for (const path of uploadedPaths) pendingMediaRemovalPathsRef.current.delete(path)
        } catch (cleanupError) {
          setError('笔记已切换，未插入的媒体文件清理失败：' + getErrorMessage(cleanupError))
        }
        return
      }

      const insertChain = targetEditor.chain().focus()
      if (selection && selection.from >= 0 && selection.from <= selection.to &&
        selection.to <= targetEditor.state.doc.content.size) {
        insertChain.setTextSelection(selection)
      }
      const inserted = insertChain.insertContent(nodes).run()
      if (inserted) {
        setNotice(kind === 'image' ? '已插入 ' + nodes.length + ' 张图片' : '已插入 ' + nodes.length + ' 个附件')
      } else {
        for (const path of uploadedPaths) {
          uncommittedMediaPathsRef.current.delete(path)
          pendingMediaRemovalPathsRef.current.add(path)
        }
        try {
          await removeEmbeddedMediaObjects(client, userId, targetDocumentId, uploadedPaths)
          for (const path of uploadedPaths) pendingMediaRemovalPathsRef.current.delete(path)
        } catch (cleanupError) {
          setError('媒体插入失败，云端文件暂未清理：' + getErrorMessage(cleanupError))
        }
      }
    }

    if (failures.length > 0) {
      setError((kind === 'image' ? '部分图片上传失败：' : '部分附件上传失败：') + failures.join('；'))
    }
    } finally {
      setMediaUploading(false)
      setMediaUploadProgress(null)
    }
  }

  async function createDocument(openAfterCreate = false) {
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    setNotice('')
    try {
      const targetFolderId = filterMode === 'folder' ? activeFolderId : null
      const created = await createKnowledgeDocument(client, userId, targetFolderId)
      applyDocumentRecord(created)
      const targetFolder = folders.find((folder) => folder.id === targetFolderId)
      setNotice(targetFolder ? '已在「' + targetFolder.name + '」中新建笔记' : '笔记已创建')
      if (openAfterCreate) {
        setMobileFileDrawerOpen(false)
        setMobileMoreOpen(false)
        setMobileSearchOpen(false)
        setSearchQuery('')
        if (filterMode !== 'folder') {
          setFilterMode('all')
          setActiveFolderId(null)
          setActiveTag(null)
        }
        setMobileListView(false)
        selectDocumentState(created.id)
      }
      // Preserve the existing note selection unless the caller explicitly requests navigation.
    } catch (createError) {
      setError('新建笔记失败：' + getErrorMessage(createError))
    }
  }

  function openFolderDialog(folder?: KnowledgeFolder) {
    setEditingFolderId(folder?.id ?? null)
    setFolderName(folder?.name ?? '')
    setError('')
    setShowFolderDialog(true)
  }

  async function createFolder(event: FormEvent<HTMLFormElement>) {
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
  }

  async function deleteFolder(folder: KnowledgeFolder) {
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
  }

  async function deleteDocument() {
    if (!activeDocument) return
    if (mediaUploading) { setError('媒体上传完成后再删除笔记。'); return }
    if (!window.confirm('永久删除笔记「' + activeDocument.title + '」、其附件及未保存修改？此操作无法撤销。')) return
    setError('')
    try {
      await removeKnowledgeDocument(client, userId, activeDocument.id)
      removeDocumentRecords([activeDocument.id])
      const remaining = documentsRef.current
      selectDocumentState(remaining[0]?.id ?? null)
      void deleteOfflineDraft(userId, activeDocument.id).catch(() => undefined)
      try {
        await removeKnowledgeAttachments(client, userId, activeDocument.id)
        setNotice('笔记及其附件已删除')
      } catch (cleanupError) {
        setError('笔记已删除，但附件清理失败；附件仍留在私有存储中。请稍后通过数据备份/空间清理复核。' + getErrorMessage(cleanupError))
      }
    } catch (deleteError) {
      setError('删除笔记失败：' + getErrorMessage(deleteError))
    }
  }

  function toggleNoteSelection(documentId: string) {
    setSelectedNoteIds((current) => current.includes(documentId)
      ? current.filter((id) => id !== documentId)
      : [...current, documentId])
  }

  function toggleVisibleNoteSelection() {
    const visibleIds = pagedDocuments.map((document) => document.id)
    if (visibleIds.length === 0) return
    setSelectedNoteIds((current) => allVisibleNotesSelected
      ? current.filter((id) => !visibleIds.includes(id))
      : [...new Set([...current, ...visibleIds])])
  }

  async function confirmDeleteSelectedNotes() {
    if (bulkDeleting) return
    if (mediaUploading) {
      setError('媒体上传完成后再执行批量删除。')
      return
    }
    const targets = documentsRef.current.filter((document) => selectedNoteIds.includes(document.id))
    if (targets.length === 0) {
      setShowBulkDeleteDialog(false)
      setSelectedNoteIds([])
      return
    }
    const targetIds = targets.map((document) => document.id)
    setBulkDeleting(true)
    setError('')
    try {
      const activeDocumentId = selectedDocumentIdRef.current
      if (activeDocumentId && targetIds.includes(activeDocumentId)) {
        const inFlightSave = savingPromisesRef.current.get(activeDocumentId)
        if (inFlightSave) await inFlightSave
      }

      await removeKnowledgeDocuments(client, userId, targetIds)
      const removedIds = new Set(targetIds)
      removeDocumentRecords(targetIds)
      const remaining = documentsRef.current
      setDocumentDrafts((current) => {
        const next = { ...current }
        for (const documentId of targetIds) delete next[documentId]
        return next
      })
      setConflictsByDocumentId((current) => Object.fromEntries(
        Object.entries(current).filter(([documentId]) => !removedIds.has(documentId)),
      ))
      setRecoveryPendingByDocumentId((current) => Object.fromEntries(
        Object.entries(current).filter(([documentId]) => !removedIds.has(documentId)),
      ))
      if (localDraftAvailable && removedIds.has(localDraftAvailable.document_id)) setLocalDraftAvailable(null)
      if (removedIds.has(selectedDocumentIdRef.current ?? '')) {
        const nextActive = remaining[0] ?? null
        selectDocumentState(nextActive?.id ?? null)
        setEditorBinding((current) => current && removedIds.has(current.documentId) ? null : current)
      }
      for (const documentId of targetIds) {
        const mediaPrefix = userId + '/' + documentId + '/embedded-media/'
        for (const path of [...uncommittedMediaPathsRef.current]) {
          if (path.startsWith(mediaPrefix)) uncommittedMediaPathsRef.current.delete(path)
        }
        for (const path of [...pendingMediaRemovalPathsRef.current]) {
          if (path.startsWith(mediaPrefix)) pendingMediaRemovalPathsRef.current.delete(path)
        }
      }

      const draftResults = await Promise.allSettled(
        targetIds.map((documentId) => deleteOfflineDraft(userId, documentId)),
      )
      const draftCleanupFailures = draftResults.filter((result) => result.status === 'rejected').length
      const attachmentCleanupFailures: string[] = []
      for (const document of targets) {
        try {
          await removeKnowledgeAttachments(client, userId, document.id)
        } catch {
          attachmentCleanupFailures.push(document.title || '未命名笔记')
        }
      }

      setNoteSelectionMode(false)
      setSelectedNoteIds([])
      setShowBulkDeleteDialog(false)
      setNotice('已永久删除 ' + targets.length + ' 篇笔记')
      setError('')
      const cleanupWarnings: string[] = []
      if (attachmentCleanupFailures.length > 0) {
        cleanupWarnings.push(attachmentCleanupFailures.length + ' 篇笔记的云端附件未能清理')
      }
      if (draftCleanupFailures > 0) {
        cleanupWarnings.push(draftCleanupFailures + ' 篇笔记的本机草稿未能清理')
      }
      if (cleanupWarnings.length > 0) {
        setError(cleanupWarnings.join('；') + '。笔记记录已删除，请稍后复核清理。')
      }
    } catch (deleteError) {
      setError('批量删除失败：' + getErrorMessage(deleteError))
    } finally {
      setBulkDeleting(false)
    }
  }

  function addTags(rawValue: string) {
    const additions = normalizeTags(rawValue)
    if (!additions.length) return
    setTags((current) => [...new Set([...current, ...additions])].slice(0, 12))
    setTagInput('')
  }

  async function toggleArchive() {
    if (!activeDocument) return
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    try {
      const latest = documentsRef.current.find((item) => item.id === activeDocument.id) ?? activeDocument
      const updated = await updateKnowledgeDocument(client, userId, latest, { is_archived: !latest.is_archived })
      if (!updated) {
        setDocumentConflict(activeDocument.id, true)
        setError('笔记刚刚在其他窗口更新，已暂停操作。请载入云端版本后继续。')
        return
      }
      applyDocumentRecord(updated)
      setNotice(updated.is_archived ? '笔记已归档' : '笔记已恢复')
      if (!updated.is_archived && filterMode === 'archived') {
        setFilterMode('all')
      }
    } catch (archiveError) {
      setError('更新归档状态失败：' + getErrorMessage(archiveError))
    }
  }

  function restoreLocalDraft() {
    if (!activeDocument || !localDraftAvailable) return
    const outdated = localDraftAvailable.base_version !== activeDocument.version
    if (outdated && !window.confirm('本机草稿基于云端旧版本（本地版本 ' + localDraftAvailable.base_version + '，当前云端版本 ' + activeDocument.version + '）。恢复后需要你手动确认保存，保存可能覆盖云端当前内容。确定恢复到编辑器？')) return
    updateDocumentDraft(activeDocument.id, (draft) => ({
      ...draft,
      title: localDraftAvailable.title,
      contentJson: localDraftAvailable.content_json,
      tags: [...(localDraftAvailable.tags ?? [])],
    }))
    if (activeEditor && !activeEditor.isDestroyed) {
      activeEditor.commands.setContent(localDraftAvailable.content_json, { emitUpdate: false })
    }
    setLocalDraftAvailable(null)
    setDocumentConflict(activeDocument.id, false)
    setDocumentRecoveryPending(activeDocument.id, true)
    setNotice('本机草稿已恢复到编辑器。请检查内容后，点击“确认保存恢复草稿”或按 Ctrl / ⌘ + S。')
    setError('')
  }

  async function discardLocalDraft() {
    if (!localDraftAvailable) return
    try {
      await deleteOfflineDraft(userId, localDraftAvailable.document_id)
      setLocalDraftAvailable(null)
      setLocalDraftError('')
      setNotice('本机草稿已丢弃')
    } catch (draftError) {
      setLocalDraftError('无法删除本机草稿：' + getErrorMessage(draftError))
    }
  }

  async function toggleFavorite() {
    if (!activeDocument) return
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    try {
      const latest = documentsRef.current.find((item) => item.id === activeDocument.id) ?? activeDocument
      const updated = await updateKnowledgeDocument(client, userId, latest, {
        is_favorite: !latest.is_favorite,
      })
      if (!updated) {
        setDocumentConflict(activeDocument.id, true)
        setError('笔记刚刚在其他窗口更新，已暂停保存。请载入云端版本后继续。')
        return
      }
      applyDocumentRecord(updated)
    } catch (favoriteError) {
      setError('更新收藏状态失败：' + getErrorMessage(favoriteError))
    }
  }

  async function togglePinned(documentId: string) {
    if (pinningDocumentIdsRef.current.has(documentId)) return
    const source = documentsRef.current.find((item) => item.id === documentId)
    if (!source) return

    pinningDocumentIdsRef.current.add(documentId)
    setPinningDocumentIds((current) => [...current, documentId])
    setError('')
    try {
      if (selectedDocumentIdRef.current === documentId) {
        const saved = await persistDraft()
        if (!saved) return
      }
      const latest = documentsRef.current.find((item) => item.id === documentId) ?? source
      const updated = await updateKnowledgeDocument(client, userId, latest, {
        is_pinned: !latest.is_pinned,
      })
      if (!updated) {
        setDocumentConflict(documentId, true)
        setError('笔记刚刚在其他窗口更新，已暂停置顶操作。请载入云端版本后继续。')
        return
      }
      applyDocumentRecord(updated)
      setNotice(updated.is_pinned ? '笔记已置顶' : '已取消置顶')
    } catch (pinError) {
      setError('更新置顶状态失败：' + getErrorMessage(pinError))
    } finally {
      pinningDocumentIdsRef.current.delete(documentId)
      setPinningDocumentIds((current) => current.filter((id) => id !== documentId))
    }
  }

  async function moveDocument(folderId: string) {
    if (!activeDocument) return
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    try {
      const latest = documentsRef.current.find((item) => item.id === activeDocument.id) ?? activeDocument
      const updated = await updateKnowledgeDocument(client, userId, latest, { folder_id: folderId || null })
      if (!updated) {
        setDocumentConflict(activeDocument.id, true)
        setError('笔记刚刚在其他窗口更新，已暂停保存。请载入云端版本后继续。')
        return
      }
      applyDocumentRecord(updated)
      setNotice('文件夹已更新')
    } catch (moveError) {
      setError('移动笔记失败：' + getErrorMessage(moveError))
    }
  }

  async function loadCloudVersion() {
    if (mediaUploading) { setError('媒体上传完成后再载入云端版本。'); return }
    const targetDocumentId = activeDocument?.id
    if (!targetDocumentId) return
    if (!window.confirm('载入云端版本会放弃当前本地草稿，是否继续？')) return
    await deleteOfflineDraft(userId, targetDocumentId).catch(() => undefined)
    await refresh(true)
    clearDocumentDraft(targetDocumentId)
    setLocalDraftAvailable(null)
    setDocumentRecoveryPending(targetDocumentId, false)
    setEditorReloadKey((current) => current + 1)
    setDocumentConflict(targetDocumentId, false)
    setError('')
    setNotice('已载入云端最新版本')
  }

  async function signOut() {
    if (mediaUploading) { setError('媒体上传完成后再退出登录。'); return }
    if (activeModule === 'daily' && dailyPersistRef.current) {
      const saved = await dailyPersistRef.current()
      if (!saved) return
    } else if (draftRef.current.hasChanges) {
      const saved = await persistDraft()
      if (!saved) return
    }
    const { error: signOutError } = await client.auth.signOut()
    if (signOutError) setError('退出登录失败：' + signOutError.message)
  }

  function openMobileList() {
    setMobileFileDrawerOpen(false)
    setMobileMoreOpen(false)
    setMobileSearchOpen(false)
    const isMobile = window.matchMedia('(max-width: 760px)').matches
    if (isMobile) setSearchQuery('')
    setMobileListView(isMobile)
  }

  function openMobileSearch() {
    setFilterMode('all')
    setActiveFolderId(null)
    setActiveTag(null)
    setSearchQuery('')
    setMobileFileDrawerOpen(false)
    setMobileMoreOpen(false)
    setMobileSearchOpen(true)
    setMobileListView(true)
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLInputElement>('.mobile-search-input')?.focus({ preventScroll: true })
    })
  }

  const pageTitle = filterMode === 'favorites' ? '收藏笔记' : filterMode === 'archived' ? '归档笔记' : filterMode === 'folder' ? activeFolder?.name ?? '未分类笔记' : filterMode === 'tag' ? '标签：' + (activeTag ?? '') : '全部笔记'

  return <div
    className={['knowledge-shell', mobileFileDrawerOpen && 'mobile-file-drawer-open', mobileListView && 'mobile-list-view', mobileMoreOpen && 'mobile-more-open', mobileKeyboardInset > 120 && 'mobile-keyboard-open'].filter(Boolean).join(' ')}
    style={{ '--mobile-keyboard-inset': mobileKeyboardInset + 'px' } as CSSProperties}
  >
    {mobileFileDrawerOpen && <button type="button" className="mobile-file-drawer-backdrop" onClick={() => setMobileFileDrawerOpen(false)} aria-label="关闭文件侧栏"/>}
    <aside className="knowledge-sidebar">
      <div className="knowledge-brand" aria-label="知行">
        <span className="brand-mark">知</span><span><b>知行</b><small>PERSONAL KNOWLEDGE</small></span>
      </div>
      <nav className="workspace-module-nav" aria-label="工作空间模块">
        <button type="button" className={activeModule === 'knowledge' ? 'workspace-module-button selected' : 'workspace-module-button'}
          aria-current={activeModule === 'knowledge' ? 'page' : undefined}
          onClick={() => { void (async () => {
            const saved = dailyPersistRef.current ? await dailyPersistRef.current() : true
            if (!saved) return
            setActiveModule('knowledge')
            setMobileFileDrawerOpen(false)
            setMobileListView(false)
            setMobileSearchOpen(false)
            setMobileMoreOpen(false)
          })() }}>
          <BookOpenText size={17}/><span>知识库</span>
        </button>
        <button type="button" className={activeModule === 'daily' ? 'workspace-module-button selected' : 'workspace-module-button'}
          aria-current={activeModule === 'daily' ? 'page' : undefined}
          onClick={() => { void (async () => {
            const saved = await persistDraft()
            if (!saved) return
            setActiveModule('daily')
            setMobileFileDrawerOpen(false)
            setMobileListView(false)
            setMobileSearchOpen(false)
            setMobileMoreOpen(false)
          })() }}>
          <CalendarDays size={17}/><span>日常记录</span>
        </button>
      </nav>
      <div className="sidebar-label" hidden={activeModule === 'daily'}>知识空间</div>
      <div className="sidebar-label" hidden={activeModule === 'knowledge'}>日常记录</div>
      <nav className="knowledge-nav" aria-label="知识库导航" hidden={activeModule === 'daily'}>
        <button className={filterMode === 'all' ? 'nav-item selected' : 'nav-item'} onClick={() => { setFilterMode('all'); setActiveFolderId(null); setActiveTag(null); openMobileList() }}>
          <BookOpenText size={17}/><span>全部笔记</span><small>{documents.filter((item) => !item.is_archived).length}</small>
        </button>
        <button className={filterMode === 'favorites' ? 'nav-item selected' : 'nav-item'} onClick={() => { setFilterMode('favorites'); setActiveFolderId(null); setActiveTag(null); openMobileList() }}>
          <Star size={17}/><span>我的收藏</span><small>{documents.filter((item) => item.is_favorite && !item.is_archived).length}</small>
        </button>
        <button className={filterMode === 'archived' ? 'nav-item selected' : 'nav-item'} onClick={() => { setFilterMode('archived'); setActiveFolderId(null); setActiveTag(null); openMobileList() }}>
          <Archive size={17}/><span>归档笔记</span><small>{documents.filter((item) => item.is_archived).length}</small>
        </button>
      </nav>
      {activeModule === 'knowledge' && availableTags.length > 0 && <div className="tag-section">
        <div className="folder-section-heading"><span>标签</span><Tag size={14}/></div>
        <div className="tag-list">{availableTags.map((tag) => <button key={tag} className={filterMode === 'tag' && activeTag === tag ? 'sidebar-tag selected' : 'sidebar-tag'} onClick={() => { setFilterMode('tag'); setActiveFolderId(null); setActiveTag(tag); openMobileList() }}><span># {tag}</span><small>{documents.filter((item) => !item.is_archived && item.tags?.includes(tag)).length}</small></button>)}</div>
      </div>}
      <div className="folder-section" hidden={activeModule === 'daily'}>
        <div className="folder-section-heading"><span>文件夹</span><button onClick={() => openFolderDialog()} aria-label="新建文件夹" title="新建文件夹"><FolderPlus size={16}/></button></div>
        <div className="folder-list">
          <div className="folder-row">
            <button className={filterMode === 'folder' && activeFolderId === null ? 'folder-item selected' : 'folder-item'} onClick={() => { setFilterMode('folder'); setActiveFolderId(null); setActiveTag(null); openMobileList() }}>
              <Folder size={16}/><span>未分类</span>
              <small>{documents.filter((item) => item.folder_id === null && !item.is_archived).length}</small>
            </button>
          </div>
          {folders.map((folder) => <div className="folder-row" key={folder.id}>
            <button className={filterMode === 'folder' && activeFolderId === folder.id ? 'folder-item selected' : 'folder-item'} onClick={() => { setFilterMode('folder'); setActiveFolderId(folder.id); setActiveTag(null); openMobileList() }}>
              <Folder size={16}/><span>{folder.name}</span>
              <small>{documents.filter((item) => item.folder_id === folder.id && !item.is_archived).length}</small>
            </button>
            <div className="folder-actions">
              <button className="folder-rename" onClick={() => openFolderDialog(folder)} aria-label={'重命名文件夹 ' + folder.name} title="重命名文件夹"><Pencil size={13}/></button>
              <button className="folder-delete" onClick={() => void deleteFolder(folder)} aria-label={'删除文件夹 ' + folder.name} title="删除文件夹"><Trash2 size={13}/></button>
            </div>
          </div>)}
        </div>
      </div>
      <div className="sidebar-bottom">
        <div className="sidebar-account"><span className="avatar">{(session.user.email ?? '知').slice(0, 1).toUpperCase()}</span><span className="account-email">{session.user.email}</span><button onClick={() => void signOut()} aria-label="退出登录" title="退出登录"><LogOut size={16}/></button></div>
        <div className={isOnline ? 'cloud-state' : 'cloud-state offline'}>{isOnline ? <span className="cloud-dot"/> : <WifiOff size={13}/>}<span>{isOnline ? '在线同步与实时通知已启用' : '离线编辑 · 本机草稿'}</span></div>
      </div>
    </aside>

    <main className="knowledge-main">
      {activeModule === 'daily'
        ? <DailyRecordsWorkspace key={dailyReloadKey} client={client} userId={userId} isOnline={isOnline}
            realtimeReloadToken={dailyRealtimeReloadToken}
            onOpenFileDrawer={() => setMobileFileDrawerOpen(true)}
            onOpenMore={() => setMobileMoreOpen(true)}
            onOpenDataManager={() => setShowDataDialog(true)}
            onRegisterPersist={registerDailyPersist}/>
        : <>
      <header className="mobile-appbar">
        <button type="button" className="mobile-appbar-button" onClick={() => setMobileFileDrawerOpen(true)} aria-expanded={mobileFileDrawerOpen} aria-label="打开文件侧栏" title="文件"><Folder size={19}/></button>
        <div className="mobile-appbar-heading">
          <strong>{mobileListView ? pageTitle : activeDocument?.title || '知行'}</strong>
          <small>{mobileListView ? visibleDocuments.length + ' 篇笔记' : activeDocument ? (saving ? '保存中' : mediaUploading ? '媒体上传中' : conflict ? '存在同步冲突' : !isOnline ? '离线编辑' : hasChanges ? '待同步' : '已同步') : '个人知识空间'}</small>
        </div>
        {!mobileListView && <button type="button" className="mobile-note-list-trigger" onClick={openMobileList} aria-label="展开笔记列表" title="展开笔记列表"><List size={15}/><span>列表</span></button>}
        <button type="button" className="mobile-appbar-button" onClick={openMobileSearch} aria-label="搜索笔记" title="搜索"><Search size={18}/></button>
        <button type="button" className="mobile-appbar-button" onClick={() => setMobileMoreOpen(true)} aria-label="更多操作" title="更多"><MoreHorizontal size={20}/></button>
      </header>
      {mobileSearchOpen && <label className="mobile-search-field"><Search size={16}/><input className="mobile-search-input" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="搜索所有笔记…" aria-label="搜索所有笔记"/><button type="button" onClick={() => { setSearchQuery(''); setMobileSearchOpen(false) }} aria-label="关闭搜索"><X size={16}/></button></label>}
      <header className="knowledge-topbar">
        <div className="breadcrumbs"><span>知识库</span><ChevronRight size={14}/><b>{pageTitle}</b></div>
        <label className="knowledge-search"><Search size={16}/><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="搜索笔记标题或内容…" aria-label="搜索笔记"/></label>
        <button className="data-manager-trigger desktop-data-manager-trigger" onClick={() => { void (async () => { const saved = await persistDraft(); if (saved) setShowDataDialog(true) })() }} aria-label="数据与备份" title="数据与备份"><ShieldCheck size={16}/><span>数据与备份</span></button>
      </header>

      <div className="knowledge-content">
        <div className="toast-stack" aria-live="polite" aria-atomic="false">
          {error && <div className="workspace-toast error-toast" role="alert"><AlertCircle size={17}/><span>{error}</span><button type="button" onClick={() => setError('')} aria-label="关闭提示"><X size={15}/></button></div>}
          {notice && <div className="workspace-toast success-toast" role="status"><Check size={17}/><span>{notice}</span><button type="button" onClick={() => setNotice('')} aria-label="关闭提示"><X size={15}/></button></div>}
          {localDraftError && <div className="workspace-toast error-toast" role="alert"><AlertCircle size={17}/><span>{localDraftError}</span><button type="button" onClick={() => setLocalDraftError('')} aria-label="关闭提示"><X size={15}/></button></div>}
          {localDraftAvailable && showLocalDraftToast && <div className="workspace-toast recovery-toast" role="status">
            <AlertCircle size={17}/>
            <div className="recovery-toast-body">
              <span>发现本机未同步草稿 · {new Date(localDraftAvailable.saved_at).toLocaleString('zh-CN')} · 基于云端版本 {localDraftAvailable.base_version}</span>
              <div className="toast-actions"><button type="button" onClick={restoreLocalDraft}>恢复草稿</button><button type="button" onClick={() => void discardLocalDraft()}>丢弃</button></div>
            </div>
            <button type="button" onClick={() => setShowLocalDraftToast(false)} aria-label="关闭提示"><X size={15}/></button>
          </div>}
        </div>

        <div className={['knowledge-workarea', notesCollapsed && 'notes-collapsed', mobileListView && 'mobile-list-view', isEmptyFolderSelection && 'empty-folder-selection', expandedEditorOpen && 'editor-expanded-workarea'].filter(Boolean).join(' ')}>
          {expandedEditorOpen && <button type="button" className="editor-expanded-backdrop" onClick={() => setExpandedEditorOpen(false)} aria-label="关闭大屏编辑" />}
          {(!isEmptyFolderSelection || mobileListView) && <section className="notes-panel" aria-label="笔记列表">
            <div className="panel-heading">
              <div className="notes-heading-label"><b>笔记列表</b><span>{visibleDocuments.length} 篇</span></div>
              <div className="panel-heading-actions">
                {visibleDocuments.length > 0 && <button
                  type="button"
                  className="panel-create-note-button"
                  onClick={() => {
                    setNoteSelectionMode((current) => !current)
                    setSelectedNoteIds([])
                    setShowBulkDeleteDialog(false)
                  }}
                  aria-pressed={noteSelectionMode}
                  title={noteSelectionMode ? '退出批量选择' : '批量选择笔记'}
                >
                  {noteSelectionMode ? <><X size={13}/><span>退出</span></> : <><Check size={13}/><span>选择</span></>}
                </button>}
                <button type="button" className="panel-create-note-button" onClick={() => void createDocument()} title="新建笔记" aria-label="新建笔记">
                  <FilePlus2 size={14}/><span>新建</span>
                </button>
                <button type="button" className="notes-collapse-button" onClick={() => { if (window.matchMedia('(max-width: 760px)').matches) { setMobileListView(false); setMobileSearchOpen(false) } else setNotesCollapsed(true) }} aria-label={mobileListView ? '返回笔记' : '折叠笔记列表'} title={mobileListView ? '返回笔记' : '折叠笔记列表'}>
                  <ChevronLeft size={16}/>
                </button>
              </div>
            </div>
            {noteSelectionMode && <div className="notes-bulk-toolbar" role="group" aria-label="批量笔记操作">
              <button type="button" className="notes-bulk-select-all" onClick={toggleVisibleNoteSelection} disabled={visibleDocuments.length === 0}>
                {allVisibleNotesSelected ? '取消全选本页' : '全选当前页'}
              </button>
              <span className="notes-bulk-selection-count">{selectedNoteIds.length > 0 ? '已选择 ' + selectedNoteIds.length + ' 篇' : '尚未选择笔记'}</span>
              <button
                type="button"
                className="notes-bulk-delete-button"
                onClick={() => setShowBulkDeleteDialog(true)}
                disabled={selectedNoteIds.length === 0 || bulkDeleting}
              >
                <Trash2 size={13}/><span>删除所选</span>
              </button>
            </div>}
            {loading ? <div className="panel-placeholder"><span className="loading-dot"/>正在同步云端内容…</div> :
              isSearchActive && searchIndexLoading ? <div className="panel-placeholder"><span className="loading-dot"/>正在按需读取笔记正文以完成全文搜索…</div> :
              isSearchActive && searchIndexError ? <div className="notes-empty"><div className="empty-icon"><Search size={23}/></div><b>全文搜索暂不可用</b><p>{searchIndexError}</p><p>清空搜索词后重新输入，可以再次尝试。</p></div> :
              visibleDocuments.length === 0 ?
                <div className="notes-empty"><div className="empty-icon"><FileText size={23}/></div><b>{searchQuery ? '没有找到相关笔记' : filterMode === 'favorites' ? '还没有收藏笔记' : filterMode === 'archived' ? '暂无归档笔记' : filterMode === 'tag' ? '这个标签下暂无笔记' : '这里还没有笔记'}</b><p>{searchQuery ? '试试其他关键词。' : filterMode === 'archived' ? '归档的笔记会显示在这里。' : filterMode === 'tag' ? '为笔记添加这个标签后，它们会出现在这里。' : '新建一篇笔记，开始沉淀你的知识。'}</p>{!searchQuery && filterMode !== 'archived' && <button onClick={() => void createDocument(window.matchMedia('(max-width: 760px)').matches)}><Plus size={15}/>新建第一篇</button>}</div> : <>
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
                      onClick={() => toggleNoteSelection(document.id)}
                      aria-pressed={noteSelected}
                      aria-label={(noteSelected ? '取消选择：' : '选择：') + (document.title || '未命名笔记')}
                      title={noteSelected ? '取消选择' : '选择笔记'}
                    >
                      <span>{noteSelected ? <Check size={12}/> : null}</span>
                    </button>}
                    <button className="note-item" onClick={() => {
                      if (noteSelectionMode) toggleNoteSelection(document.id)
                      else void selectDocument(document.id)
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
                      onClick={() => void togglePinned(document.id)}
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
                  onClick={() => setVisibleNoteLimit((current) => current + 30)}
                >加载更多笔记（还有 {visibleDocuments.length - pagedDocuments.length} 篇）</button>}
              </>}
          </section>}

          <section className="editor-panel">
            {activeDocument ? <>
              <div
                className={['note-editor', expandedEditorOpen && 'editor-expanded'].filter(Boolean).join(' ')}
                ref={noteEditorRef}
                role={expandedEditorOpen ? 'dialog' : undefined}
                aria-modal={expandedEditorOpen ? true : undefined}
                aria-label={expandedEditorOpen ? '大屏笔记编辑' : undefined}
              >
                <div className={notesCollapsed && !hideEmptyListNavigation ? 'note-title-row has-list-expander' : 'note-title-row'} role="group" aria-label="笔记标题、分类、标签与操作">
                  {!hideEmptyListNavigation && notesCollapsed && <button type="button" className="note-title-list-button" onClick={() => setNotesCollapsed(false)} aria-label="展开笔记列表" title="展开笔记列表"><ChevronRight size={15}/></button>}
                  <input className="note-title-input note-heading-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="无标题笔记" aria-label="笔记标题" title={title || '无标题笔记'} maxLength={180}/>
                  <div className="note-controls-row">
                    <div className="note-title-properties" aria-label="分类与标签">
                      <label className="statusbar-folder note-header-folder" title="笔记分类">
                        <Folder size={13} aria-hidden="true"/>
                        <select className="note-header-folder-select" value={activeDocument.folder_id ?? ''} onChange={(event) => void moveDocument(event.target.value)} aria-label="选择文件夹">
                          <option value="">未分类</option>
                          {folders.map((folder) => <option value={folder.id} key={folder.id}>{folder.name}</option>)}
                        </select>
                      </label>
                      <span className="note-property-separator" aria-hidden="true">·</span>
                      <div className={statusbarTagsExpanded ? 'note-header-tags statusbar-tags expanded' : 'note-header-tags statusbar-tags'} aria-label="笔记标签">
                        <div className="note-header-tag-list" aria-label="标签列表">
                          {tags.slice(0, statusbarTagDisplay.visibleCount).map((tag) => <span className="tag-chip" key={tag}># {tag}<button type="button" onClick={() => setTags((current) => current.filter((item) => item !== tag))} aria-label={'移除标签 ' + tag} title="移除标签"><X size={10}/></button></span>)}
                        </div>
                        {statusbarTagDisplay.canExpand && <button className="statusbar-tags-more" type="button" onClick={() => setShowAllStatusTags((value) => !value)} aria-expanded={statusbarTagsExpanded} aria-label={statusbarTagsExpanded ? '收起其余标签' : '查看其余 ' + statusbarTagDisplay.remainingCount + ' 个标签'} title={statusbarTagsExpanded ? '收起标签' : '还有 ' + statusbarTagDisplay.remainingCount + ' 个标签'}>{statusbarTagsExpanded ? '收起' : '+' + statusbarTagDisplay.remainingCount}</button>}
                        <input className="note-header-tag-input" value={tagInput} onChange={(event) => setTagInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); addTags(tagInput) } }} onBlur={() => { if (tagInput.trim()) addTags(tagInput) }} placeholder="+ 标签" aria-label="添加标签" maxLength={120}/>
                      </div>
                    </div>
                    <div className="note-title-tools">
                      <div className="note-header-actions" aria-label="笔记操作">
                        <button className={activeDocument.is_favorite ? 'editor-icon-button favorite-active statusbar-icon-button' : 'editor-icon-button statusbar-icon-button'} type="button" onClick={() => void toggleFavorite()} aria-label={activeDocument.is_favorite ? '取消收藏' : '收藏笔记'} title={activeDocument.is_favorite ? '取消收藏' : '收藏笔记'}><Star size={15} fill={activeDocument.is_favorite ? 'currentColor' : 'none'}/></button>
                        <button className="note-header-action-button" type="button" onClick={() => void toggleArchive()} aria-label={activeDocument.is_archived ? '恢复笔记' : '归档笔记'} title={activeDocument.is_archived ? '恢复笔记' : '归档笔记'}><Archive size={14} aria-hidden="true"/><span>{activeDocument.is_archived ? '恢复' : '归档'}</span></button>
                        <button className="note-header-action-button danger" type="button" onClick={() => void deleteDocument()} aria-label="删除笔记" title="删除笔记"><Trash2 size={14} aria-hidden="true"/><span>删除</span></button>
                        {localDraftAvailable && !showLocalDraftToast && <button className="note-header-action-button local-draft" type="button" onClick={restoreLocalDraft} aria-label="恢复本机草稿" title="恢复本机草稿"><Clock3 size={14} aria-hidden="true"/><span>草稿</span></button>}
                        {conflict
                          ? <button className="statusbar-save-button conflict" type="button" onClick={() => void loadCloudVersion()} aria-label="载入云端版本" title="载入云端版本"><Cloud size={15}/></button>
                          : <button className="statusbar-save-button" type="button" onClick={() => void persistDraft(true, true)} disabled={!hasChanges || saving || mediaUploading} aria-label={mediaUploading ? '媒体上传中' : saving ? '正在保存' : recoveryPending ? '确认保存恢复草稿' : !isOnline ? '保存到本机' : '立即保存'} title={mediaUploading ? '媒体上传中' : saving ? '正在保存' : recoveryPending ? '确认保存恢复草稿' : !isOnline ? '保存到本机' : '立即保存'}><Check size={15}/></button>}
                      </div>
                      <div className="note-title-utility-actions" aria-label="编辑器工具">
                        <button ref={expandEditorButtonRef} type="button" className="editor-expand-button" onClick={() => setExpandedEditorOpen((open) => !open)} aria-label={expandedEditorOpen ? '退出大屏编辑' : '大屏编辑'} title={expandedEditorOpen ? '退出大屏编辑（Esc）' : '大屏编辑'}>{expandedEditorOpen ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}</button>
                      </div>
                    </div>
                  </div>
                </div>
                <KnowledgeEditor
                  client={client} userId={userId} documentId={activeDocument.id} editorReloadKey={editorReloadKey} content={contentJson}
                  mediaUploading={mediaUploading}
                  onInsertImages={(files, selection, editor) => { void insertMediaFiles(files, 'image', selection, editor) }}
                  onInsertAttachments={(files, selection, editor) => { void insertMediaFiles(files, 'attachment', selection, editor) }}
                  onChange={(value) => {
                    if (selectedDocumentIdRef.current === activeDocument.id) setContentJson(value)
                  }}
                  onEditorReady={handleEditorReady}/>
                <AttachmentsPanel key={activeDocument.id + ':' + editorReloadKey} client={client} userId={userId} documentId={activeDocument.id} isOnline={isOnline} onNotify={notify}/>
              </div>
            </> : activeDocumentLoading || selectedDocumentId ? <div className="editor-empty"><div className="empty-orbit"><BookOpenText size={30}/></div><h2>{activeDocumentLoading ? '正在加载笔记正文…' : '暂时无法加载这篇笔记'}</h2><p>{activeDocumentLoading ? '正文会在打开笔记时按需读取。' : '请检查网络连接后重新选择笔记。'}</p></div> : <div className="editor-empty">{!hideEmptyListNavigation && notesCollapsed && <button type="button" className="notes-expand-button" onClick={() => setNotesCollapsed(false)} aria-label="展开笔记列表" title="展开笔记列表"><ChevronRight size={15}/><span>笔记列表</span></button>}<div className="empty-orbit"><BookOpenText size={30}/></div><h2>{filterMode === 'archived' ? '暂无归档笔记' : '给思考一个安放的地方'}</h2><p>{filterMode === 'archived' ? '归档的笔记会在这里集中整理，随时可以恢复。' : '从一篇笔记开始，逐步构建自己的知识体系。'}</p>{filterMode !== 'archived' && <button onClick={() => void createDocument(window.matchMedia('(max-width: 760px)').matches)}><Plus size={16}/>新建笔记</button>}</div>}
          </section>
        </div>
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
          </div>
        </div>
      </div>

      </>}
    </main>

    {mobileMoreOpen && <div className="mobile-more-layer">
      <button type="button" className="mobile-more-backdrop" onClick={() => setMobileMoreOpen(false)} aria-label="关闭更多菜单"/>
      <section className="mobile-more-sheet" role="dialog" aria-modal="true" aria-label="更多操作">
        <div className="mobile-more-heading"><strong>更多</strong><button type="button" onClick={() => setMobileMoreOpen(false)} aria-label="关闭"><X size={17}/></button></div>
        <div className="mobile-more-account">
          <span className="avatar">{(session.user.email ?? '知').slice(0, 1).toUpperCase()}</span>
          <div><strong>{session.user.email}</strong><small>{isOnline ? '在线同步与实时通知已启用' : '离线编辑 · 本机草稿'}</small></div>
        </div>
        <button type="button" className="mobile-more-action" onClick={() => { setMobileMoreOpen(false); void (async () => {
          const saved = activeModule === 'daily'
            ? (dailyPersistRef.current ? await dailyPersistRef.current() : true)
            : await persistDraft()
          if (saved) setShowDataDialog(true)
        })() }}><ShieldCheck size={18}/><span>数据与备份</span></button>
        <button type="button" className="mobile-more-action danger" onClick={() => { setMobileMoreOpen(false); void signOut() }}><LogOut size={18}/><span>退出账号</span></button>
      </section>
    </div>}

    {showDataDialog && <DataManagementDialog client={client} userId={userId} onNotify={notify} onClose={() => setShowDataDialog(false)} onRestored={async () => {
      await refresh(true)
      try {
        await clearDailyOfflineDrafts(userId)
      } catch {
        setNotice('云端数据已处理，但本机日常记录草稿未能清理；请留意本机草稿恢复提示。')
      }
      clearAllDocumentDrafts()
      setEditorReloadKey((current) => current + 1)
      clearAllDocumentStatuses()
      setDailyReloadKey((current) => current + 1)
      setError('')
    }}/>} 

    {showBulkDeleteDialog && <div className="dialog-backdrop bulk-delete-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !bulkDeleting) setShowBulkDeleteDialog(false) }}>
      <section className="folder-dialog bulk-delete-dialog" role="dialog" aria-modal="true" aria-labelledby="bulk-delete-title" aria-describedby="bulk-delete-description">
        <div className="dialog-heading">
          <div className="dialog-icon bulk-delete-icon"><Trash2 size={19}/></div>
          <button type="button" onClick={() => setShowBulkDeleteDialog(false)} disabled={bulkDeleting} aria-label="关闭"><X size={18}/></button>
        </div>
        <h2 id="bulk-delete-title">永久删除 {selectedNotesForDeletion.length} 篇笔记？</h2>
        <p id="bulk-delete-description">所选笔记、云端附件和本机草稿将一并删除，且无法恢复。</p>
        {selectedNotesForDeletion.some((document) => document.id === selectedDocumentId) && <p className="bulk-delete-current-warning">包含当前打开的笔记，其未保存修改也会一并删除。</p>}
        <div className="dialog-actions">
          <button type="button" className="dialog-cancel" onClick={() => setShowBulkDeleteDialog(false)} disabled={bulkDeleting}>再检查一下</button>
          <button type="button" className="bulk-delete-confirm" onClick={() => void confirmDeleteSelectedNotes()} disabled={bulkDeleting || selectedNotesForDeletion.length === 0}>
            {bulkDeleting ? '正在删除…' : '永久删除 ' + selectedNotesForDeletion.length + ' 篇'}
          </button>
        </div>
      </section>
    </div>}

    {showFolderDialog && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowFolderDialog(false) }}>
      <section className="folder-dialog" role="dialog" aria-modal="true" aria-labelledby="folder-dialog-title">
        <div className="dialog-heading"><div className="dialog-icon"><FolderPlus size={19}/></div><button onClick={() => setShowFolderDialog(false)} aria-label="关闭"><X size={18}/></button></div>
        <h2 id="folder-dialog-title">{editingFolderId ? '重命名文件夹' : '创建文件夹'}</h2><p>{editingFolderId ? '修改文件夹名称，不会影响其中的笔记。' : '用文件夹整理不同主题的笔记。'}</p>
        <form onSubmit={createFolder}>
          <label htmlFor="folder-name">文件夹名称</label>
          <input id="folder-name" autoFocus maxLength={60} value={folderName} onChange={(event) => setFolderName(event.target.value)} placeholder="例如：工作、阅读、灵感" required/>
          <div className="dialog-actions"><button type="button" className="dialog-cancel" onClick={() => { setShowFolderDialog(false); setEditingFolderId(null); setFolderName('') }}>取消</button><button type="submit" className="dialog-confirm" disabled={folderBusy || !folderName.trim()}>{folderBusy ? '正在保存…' : editingFolderId ? '保存名称' : '创建文件夹'}</button></div>
        </form>
      </section>
    </div>}
  </div>
}
