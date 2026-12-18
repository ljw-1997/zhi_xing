import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type SetStateAction } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import type { Editor } from '@tiptap/core'
import {
  AlertCircle, Archive, ArchiveRestore, BookOpenText, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Clock3, Cloud, FilePlus2,
  FileText, Folder, FolderPlus, Info, LogOut, Maximize2, Minimize2, Pencil, Pin, Plus, Search, ShieldCheck, Star, Tag, Trash2, WifiOff, X,
} from 'lucide-react'
import {
  createKnowledgeDocument, createKnowledgeFolder, listKnowledgeDocuments,
  listKnowledgeFolders, removeKnowledgeDocument, removeKnowledgeDocuments, removeKnowledgeFolder, updateKnowledgeFolder,
  updateKnowledgeDocument,
} from '../services/knowledge'
import { removeEmbeddedMediaObjects, removeKnowledgeAttachments, uploadEmbeddedMedia } from '../services/attachments'
import type { StorageUploadProgress } from '../services/storageUpload'
import {
  DEFAULT_STATUSBAR_GROUP_SHARES, getStatusbarTagDisplay, normalizeStatusbarGroupShares, resizeStatusbarGroupPair,
  type StatusbarGroupShares,
} from '../services/statusbarLayout'
import { KnowledgeEditor } from './KnowledgeEditor'
import { AttachmentsPanel } from './AttachmentsPanel'
import { DataManagementDialog } from './DataManagementDialog'
import { deleteOfflineDraft, deleteOfflineDraftIfMatches, readOfflineDraft, saveOfflineDraft, type OfflineDraft } from '../services/offlineDrafts'
import {
  documentToPlainText, plainTextToDocument,
  type KnowledgeDocument, type KnowledgeFolder, type TiptapDocument,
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

function getDocumentPreviewText(document: KnowledgeDocument): string {
  const content = documentToPlainText(document.content_json).replace(/\s+/g, ' ').trim()
  return content || '这篇笔记暂时没有文字内容'
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请检查网络后重试。'
}

function sortKnowledgeDocuments(items: KnowledgeDocument[]): KnowledgeDocument[] {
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
  const statusbarLayoutStorageKey = 'zhi_xing:statusbar-layout:v2:' + userId
  const [statusbarShares, setStatusbarShares] = useState<StatusbarGroupShares>(() => {
    try {
      const stored = typeof window === 'undefined' ? null : window.localStorage.getItem(statusbarLayoutStorageKey)
      return stored ? normalizeStatusbarGroupShares(JSON.parse(stored)) : [...DEFAULT_STATUSBAR_GROUP_SHARES]
    } catch {
      return [...DEFAULT_STATUSBAR_GROUP_SHARES]
    }
  })
  const statusbarSharesRef = useRef<StatusbarGroupShares>(statusbarShares)
  const statusbarRef = useRef<HTMLDivElement>(null)
  const statusbarGroupRefs = useRef<Array<HTMLDivElement | null>>([])
  const statusbarDragRef = useRef<{
    dividerIndex: 0 | 1 | 2
    pointerId: number
    startX: number
    startShares: StatusbarGroupShares
    groupWidths: [number, number]
    minWidths: [number, number]
  } | null>(null)
  const [folders, setFolders] = useState<KnowledgeFolder[]>([])
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([])
  const [selectedDocumentId, setSelectedDocumentIdState] = useState<string | null>(null)
  const selectedDocumentIdRef = useRef<string | null>(null)
  const noteEditorRef = useRef<HTMLDivElement>(null)
  const [expandedEditorOpen, setExpandedEditorOpen] = useState(false)
  const expandEditorButtonRef = useRef<HTMLButtonElement>(null)
  const documentsRef = useRef<KnowledgeDocument[]>([])
  const pinningDocumentIdsRef = useRef(new Set<string>())
  const selectionRequestRef = useRef(0)
  const refreshRequestRef = useRef(0)
  const refreshPromiseRef = useRef<Promise<boolean> | null>(null)
  const [documentDrafts, setDocumentDrafts] = useState<Record<string, EditableDocumentDraft>>({})
  const [filterMode, setFilterMode] = useState<FilterMode>('all')
  const [notesCollapsed, setNotesCollapsed] = useState(false)
  const [mobileNotesDrawerOpen, setMobileNotesDrawerOpen] = useState(false)
  const [mobileNoteInfoOpen, setMobileNoteInfoOpen] = useState(false)
  const [mobileNavigationCollapsed, setMobileNavigationCollapsed] = useState(false)
  useEffect(() => {
    setMobileNoteInfoOpen(false)
  }, [selectedDocumentId])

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

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(statusbarLayoutStorageKey)
      const restored = stored ? normalizeStatusbarGroupShares(JSON.parse(stored)) : [...DEFAULT_STATUSBAR_GROUP_SHARES] as StatusbarGroupShares
      statusbarSharesRef.current = restored
      setStatusbarShares(restored)
    } catch {
      const defaults = [...DEFAULT_STATUSBAR_GROUP_SHARES] as StatusbarGroupShares
      statusbarSharesRef.current = defaults
      setStatusbarShares(defaults)
    }
  }, [statusbarLayoutStorageKey])

  const applyStatusbarShares = useCallback((next: StatusbarGroupShares) => {
    statusbarSharesRef.current = next
    setStatusbarShares(next)
  }, [])

  const persistStatusbarShares = useCallback((next: StatusbarGroupShares) => {
    try {
      window.localStorage.setItem(statusbarLayoutStorageKey, JSON.stringify(next))
    } catch {
      // Keep the current layout for this session when browser storage is unavailable.
    }
  }, [statusbarLayoutStorageKey])

  const resetStatusbarLayout = useCallback(() => {
    const defaults = [...DEFAULT_STATUSBAR_GROUP_SHARES] as StatusbarGroupShares
    applyStatusbarShares(defaults)
    persistStatusbarShares(defaults)
  }, [applyStatusbarShares, persistStatusbarShares])

  const getStatusbarMinimumWidths = useCallback((): [number, number, number, number] => {
    const editorWidth = noteEditorRef.current?.getBoundingClientRect().width ?? 1000
    const minimumWidths: [number, number, number, number] = editorWidth <= 620
      ? [76, showAllStatusTags ? 280 : 92, 108, 110]
      : editorWidth <= 900
        ? [88, showAllStatusTags ? 280 : 118, 132, 122]
        : [104, showAllStatusTags ? 300 : 145, 155, 138]
    const tagsGroup = statusbarGroupRefs.current[1]
    if (!tagsGroup) return minimumWidths
    const groupGap = Number.parseFloat(window.getComputedStyle(tagsGroup).columnGap) || 0
    const children = Array.from(tagsGroup.children)
    const naturalContentWidth = children.reduce((width, child) => width + child.getBoundingClientRect().width, 0) +
      Math.max(0, children.length - 1) * groupGap
    minimumWidths[1] = Math.max(minimumWidths[1], Math.ceil(naturalContentWidth))
    return minimumWidths
  }, [showAllStatusTags])

  const startStatusbarResize = useCallback((dividerIndex: 0 | 1 | 2, event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return
    const leading = statusbarGroupRefs.current[dividerIndex]
    const trailing = statusbarGroupRefs.current[dividerIndex + 1]
    if (!leading || !trailing) return
    const leadingWidth = leading.getBoundingClientRect().width
    const trailingWidth = trailing.getBoundingClientRect().width
    const minWidths = getStatusbarMinimumWidths()
    statusbarDragRef.current = {
      dividerIndex,
      pointerId: event.pointerId,
      startX: event.clientX,
      startShares: [...statusbarSharesRef.current],
      groupWidths: [leadingWidth, trailingWidth],
      minWidths: [minWidths[dividerIndex], minWidths[dividerIndex + 1]],
    }
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
  }, [getStatusbarMinimumWidths])

  const moveStatusbarResize = useCallback((dividerIndex: 0 | 1 | 2, event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = statusbarDragRef.current
    if (!drag || drag.dividerIndex !== dividerIndex || drag.pointerId !== event.pointerId) return
    const next = resizeStatusbarGroupPair(
      drag.startShares,
      dividerIndex,
      drag.groupWidths[0],
      drag.groupWidths[1],
      event.clientX - drag.startX,
      drag.minWidths[0],
      drag.minWidths[1],
    )
    applyStatusbarShares(next)
  }, [applyStatusbarShares])

  const finishStatusbarResize = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = statusbarDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    statusbarDragRef.current = null
    persistStatusbarShares(statusbarSharesRef.current)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }, [persistStatusbarShares])

  const handleStatusbarResizeKeyDown = useCallback((dividerIndex: 0 | 1 | 2, event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Home') {
      event.preventDefault()
      resetStatusbarLayout()
      return
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    const leading = statusbarGroupRefs.current[dividerIndex]
    const trailing = statusbarGroupRefs.current[dividerIndex + 1]
    if (!leading || !trailing) return
    event.preventDefault()
    const minWidths = getStatusbarMinimumWidths()
    const next = resizeStatusbarGroupPair(
      statusbarSharesRef.current,
      dividerIndex,
      leading.getBoundingClientRect().width,
      trailing.getBoundingClientRect().width,
      (event.key === 'ArrowRight' ? 1 : -1) * (event.shiftKey ? 24 : 8),
      minWidths[dividerIndex],
      minWidths[dividerIndex + 1],
    )
    applyStatusbarShares(next)
    persistStatusbarShares(next)
  }, [applyStatusbarShares, getStatusbarMinimumWidths, persistStatusbarShares, resetStatusbarLayout])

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
    const current = documentsRef.current
    const next = sortKnowledgeDocuments(current.some((item) => item.id === updated.id)
      ? current.map((item) => item.id === updated.id ? updated : item)
      : [...current, updated])
    documentsRef.current = next
    setDocuments(next)
  }, [])

  const activeDocument = useMemo(
    () => documents.find((document) => document.id === selectedDocumentId) ?? null,
    [documents, selectedDocumentId],
  )

  const activeDraft = activeDocument ? documentDrafts[activeDocument.id] ?? null : null
  const title = activeDraft?.title ?? activeDocument?.title ?? ''
  const contentJson = activeDraft?.contentJson ?? activeDocument?.content_json ?? plainTextToDocument('')
  const tags = activeDraft?.tags ?? activeDocument?.tags ?? []
  const statusbarTagDisplay = getStatusbarTagDisplay(tags.length, showAllStatusTags)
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
      if (!source) return current
      const base = current[documentId] ?? {
        documentId,
        title: source.title,
        contentJson: source.content_json,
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
      const text = document.title + ' ' + documentToPlainText(document.content_json) + ' ' + (document.tags ?? []).join(' ')
      return text.toLocaleLowerCase().includes(query)
    })
  }, [documents, filterMode, activeFolderId, activeTag, searchQuery])

  const selectedVisibleCount = visibleDocuments.reduce(
    (count, document) => count + (selectedNoteIds.includes(document.id) ? 1 : 0), 0,
  )
  const allVisibleNotesSelected = visibleDocuments.length > 0 && selectedVisibleCount === visibleDocuments.length
  const selectedNotesForDeletion = documents.filter((document) => selectedNoteIds.includes(document.id))

  useEffect(() => {
    setSelectedNoteIds([])
    setNoteSelectionMode(false)
    setShowBulkDeleteDialog(false)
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
    const channel = client
      .channel('knowledge-' + userId)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'knowledge_documents',
        filter: 'user_id=eq.' + userId,
      }, (payload) => {
        const row = (payload.eventType === 'DELETE' ? payload.old : payload.new) as
          { id?: string; version?: number } | undefined
        const isActiveDocument = Boolean(row?.id && row.id === draftRef.current.documentId)

        // Ignore our own in-flight writes and Realtime echoes already reflected
        // in the active document version. Only a newer cloud version is a conflict.
        if (isActiveDocument && row?.id && savingDocumentIdsRef.current.has(row.id)) return
        if (
          isActiveDocument &&
          payload.eventType !== 'DELETE' &&
          typeof row?.version === 'number' &&
          row.version <= draftRef.current.version
        ) return

        if (isActiveDocument && draftRef.current.hasChanges) {
          if (row?.id) setDocumentConflict(row.id, true)
          setError('另一设备修改了当前笔记。你的本地草稿仍保留，停止自动保存以避免覆盖。')
          return
        }
        if (isActiveDocument) {
          const changedDocumentId = row?.id
          void refresh(true).then(() => {
            if (changedDocumentId) clearDocumentDraft(changedDocumentId)
            setEditorReloadKey((current) => current + 1)
          })
        } else {
          void refresh(true)
        }
      })
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'knowledge_folders',
        filter: 'user_id=eq.' + userId,
      }, () => { void refresh(true) })
      .subscribe()

    return () => { void client.removeChannel(channel) }
  }, [client, userId, refresh, clearDocumentDraft, setDocumentConflict])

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
      if (event.key === 'Escape' && mobileNotesDrawerOpen) {
        event.preventDefault()
        setMobileNotesDrawerOpen(false)
        return
      }
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void persistDraft(true, true)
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
  }, [persistDraft, mobileNotesDrawerOpen, expandedEditorOpen])

  async function selectDocument(documentId: string) {
    if (documentId === selectedDocumentId) {
      setMobileNotesDrawerOpen(false)
      scrollSelectedNoteToTop()
      return
    }
    if (mediaUploading) { setError('媒体上传完成后再切换笔记。'); return }
    setMobileNotesDrawerOpen(false)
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

  async function createDocument() {
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    setNotice('')
    try {
      const targetFolderId = filterMode === 'folder' ? activeFolderId : null
      const created = await createKnowledgeDocument(client, userId, targetFolderId)
      const nextDocuments = sortKnowledgeDocuments([
        ...documentsRef.current.filter((item) => item.id !== created.id),
        created,
      ])
      documentsRef.current = nextDocuments
      setDocuments(nextDocuments)
      const targetFolder = folders.find((folder) => folder.id === targetFolderId)
      setNotice(targetFolder ? '已在「' + targetFolder.name + '」中新建笔记' : '笔记已创建')
      // Preserve filter, folder, scroll position and current editor selection.
      // The new note is added to the current list without navigating away.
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
      const remaining = documentsRef.current.filter((item) => item.id !== activeDocument.id)
      documentsRef.current = remaining
      setDocuments(remaining)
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
    const visibleIds = visibleDocuments.map((document) => document.id)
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
      const remaining = documentsRef.current.filter((document) => !removedIds.has(document.id))
      documentsRef.current = remaining
      setDocuments(remaining)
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
    if (draftRef.current.hasChanges) {
      const saved = await persistDraft()
      if (!saved) return
    }
    const { error: signOutError } = await client.auth.signOut()
    if (signOutError) setError('退出登录失败：' + signOutError.message)
  }

  const pageTitle = filterMode === 'favorites' ? '收藏笔记' : filterMode === 'archived' ? '归档笔记' : filterMode === 'folder' ? activeFolder?.name ?? '未分类笔记' : filterMode === 'tag' ? '标签：' + (activeTag ?? '') : '全部笔记'

  return <div className={mobileNavigationCollapsed ? "knowledge-shell mobile-navigation-collapsed" : "knowledge-shell"}>
    <aside className="knowledge-sidebar">
      <div className="knowledge-brand" aria-label="知行"><span className="brand-mark">知</span><span><b>知行</b><small>PERSONAL KNOWLEDGE</small></span></div>
      <div className="sidebar-label">知识空间</div>
      <nav className="knowledge-nav" aria-label="知识库导航">
        <button className={filterMode === 'all' ? 'nav-item selected' : 'nav-item'} onClick={() => { setFilterMode('all'); setActiveFolderId(null); setActiveTag(null) }}>
          <BookOpenText size={17}/><span>全部笔记</span><small>{documents.filter((item) => !item.is_archived).length}</small>
        </button>
        <button className={filterMode === 'favorites' ? 'nav-item selected' : 'nav-item'} onClick={() => { setFilterMode('favorites'); setActiveFolderId(null); setActiveTag(null) }}>
          <Star size={17}/><span>我的收藏</span><small>{documents.filter((item) => item.is_favorite && !item.is_archived).length}</small>
        </button>
        <button className={filterMode === 'archived' ? 'nav-item selected' : 'nav-item'} onClick={() => { setFilterMode('archived'); setActiveFolderId(null); setActiveTag(null) }}>
          <Archive size={17}/><span>归档笔记</span><small>{documents.filter((item) => item.is_archived).length}</small>
        </button>
      </nav>
      {availableTags.length > 0 && <div className="tag-section">
        <div className="folder-section-heading"><span>标签</span><Tag size={14}/></div>
        <div className="tag-list">{availableTags.map((tag) => <button key={tag} className={filterMode === 'tag' && activeTag === tag ? 'sidebar-tag selected' : 'sidebar-tag'} onClick={() => { setFilterMode('tag'); setActiveFolderId(null); setActiveTag(tag) }}><span># {tag}</span><small>{documents.filter((item) => !item.is_archived && item.tags?.includes(tag)).length}</small></button>)}</div>
      </div>}
      <div className="folder-section">
        <div className="folder-section-heading"><span>文件夹</span><button onClick={() => openFolderDialog()} aria-label="新建文件夹" title="新建文件夹"><FolderPlus size={16}/></button></div>
        <div className="folder-list">
          <div className="folder-row">
            <button className={filterMode === 'folder' && activeFolderId === null ? 'folder-item selected' : 'folder-item'} onClick={() => { setFilterMode('folder'); setActiveFolderId(null); setActiveTag(null) }}>
              <Folder size={16}/><span>未分类</span>
              <small>{documents.filter((item) => item.folder_id === null && !item.is_archived).length}</small>
            </button>
          </div>
          {folders.map((folder) => <div className="folder-row" key={folder.id}>
            <button className={filterMode === 'folder' && activeFolderId === folder.id ? 'folder-item selected' : 'folder-item'} onClick={() => { setFilterMode('folder'); setActiveFolderId(folder.id); setActiveTag(null) }}>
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
      <header className="knowledge-topbar">
        <div className="breadcrumbs"><span>知识库</span><ChevronRight size={14}/><b>{pageTitle}</b></div>
        <label className="knowledge-search"><Search size={16}/><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="搜索笔记标题或内容…" aria-label="搜索笔记"/></label>
        <button className="data-manager-trigger" onClick={() => { void (async () => { const saved = await persistDraft(); if (saved) setShowDataDialog(true) })() }} aria-label="数据与备份" title="数据与备份"><ShieldCheck size={16}/><span>数据与备份</span></button>
        <button className="mobile-signout" onClick={() => void signOut()} aria-label="退出登录"><LogOut size={17}/></button>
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

        <div className={['knowledge-workarea', notesCollapsed && 'notes-collapsed', mobileNotesDrawerOpen && !isEmptyFolderSelection && 'mobile-notes-drawer-open', isEmptyFolderSelection && 'empty-folder-selection', expandedEditorOpen && 'editor-expanded-workarea'].filter(Boolean).join(' ')}>
          {mobileNotesDrawerOpen && !isEmptyFolderSelection && <button type="button" className="mobile-notes-drawer-backdrop" onClick={() => setMobileNotesDrawerOpen(false)} aria-label="关闭笔记列表"/>}
          {expandedEditorOpen && <button type="button" className="editor-expanded-backdrop" onClick={() => setExpandedEditorOpen(false)} aria-label="关闭大屏编辑" />}
          {!isEmptyFolderSelection && <section className="notes-panel" id="mobile-notes-drawer" aria-label="笔记列表">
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
                <button type="button" className="notes-collapse-button" onClick={() => { if (mobileNotesDrawerOpen) setMobileNotesDrawerOpen(false); else setNotesCollapsed(true) }} aria-label={mobileNotesDrawerOpen ? '关闭笔记列表' : '折叠笔记列表'} title={mobileNotesDrawerOpen ? '关闭笔记列表' : '折叠笔记列表'}>
                  <ChevronLeft size={16}/>
                </button>
              </div>
            </div>
            <label className="knowledge-search mobile-notes-search"><Search size={15}/><input value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="搜索笔记标题或内容…" aria-label="搜索笔记"/></label>
            {noteSelectionMode && <div className="notes-bulk-toolbar" role="group" aria-label="批量笔记操作">
              <button type="button" className="notes-bulk-select-all" onClick={toggleVisibleNoteSelection} disabled={visibleDocuments.length === 0}>
                {allVisibleNotesSelected ? '取消全选' : '全选当前列表'}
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
              visibleDocuments.length === 0 ?
                <div className="notes-empty"><div className="empty-icon"><FileText size={23}/></div><b>{searchQuery ? '没有找到相关笔记' : filterMode === 'favorites' ? '还没有收藏笔记' : filterMode === 'archived' ? '暂无归档笔记' : filterMode === 'tag' ? '这个标签下暂无笔记' : '这里还没有笔记'}</b><p>{searchQuery ? '试试其他关键词。' : filterMode === 'archived' ? '归档的笔记会显示在这里。' : filterMode === 'tag' ? '为笔记添加这个标签后，它们会出现在这里。' : '新建一篇笔记，开始沉淀你的知识。'}</p>{!searchQuery && filterMode !== 'archived' && <button onClick={() => void createDocument()}><Plus size={15}/>新建第一篇</button>}</div> :
                <div className="notes-list">{visibleDocuments.map((document) => {
                  const folderName = folders.find((folder) => folder.id === document.folder_id)?.name ?? '未分类'
                  const noteSelected = selectedNoteIds.includes(document.id)
                  const rowClasses = [
                    selectedDocumentId === document.id ? 'active' : '',
                    noteSelected ? 'is-bulk-selected' : '',
                  ].filter(Boolean).join(' ')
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
                      <p className="note-item-preview">{getDocumentPreviewText(document)}</p>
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
                })}</div>}
          </section>}

          <section className="editor-panel">
            {activeDocument ? <>
              <div
                className={['note-editor', mobileNoteInfoOpen && 'mobile-note-info-visible', expandedEditorOpen && 'editor-expanded'].filter(Boolean).join(' ')}
                ref={noteEditorRef}
                role={expandedEditorOpen ? 'dialog' : undefined}
                aria-modal={expandedEditorOpen ? true : undefined}
                aria-label={expandedEditorOpen ? '大屏笔记编辑' : undefined}
              >
                <div className="note-title-row" role="group" aria-label="笔记标题">
                {!hideEmptyListNavigation && notesCollapsed && <button type="button" className="statusbar-list-button note-title-list-button" onClick={() => setNotesCollapsed(false)} aria-label="展开笔记列表" title="展开笔记列表"><ChevronRight size={14}/></button>}
                <input className="note-title-input note-heading-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="无标题笔记" aria-label="笔记标题" title={title || '无标题笔记'} maxLength={180}/>
                {!hideEmptyListNavigation && <button type="button" className="mobile-navigation-toggle" onClick={() => setMobileNavigationCollapsed((collapsed) => !collapsed)} aria-expanded={!mobileNavigationCollapsed} aria-label={mobileNavigationCollapsed ? "展开顶部与分类导航" : "收起顶部与分类导航"} title={mobileNavigationCollapsed ? "展开导航" : "收起导航"}>{mobileNavigationCollapsed ? <ChevronDown size={14}/> : <ChevronUp size={14}/>}<span>导航</span></button>}
                {!hideEmptyListNavigation && <button type="button" className="mobile-notes-open-button" onClick={() => setMobileNotesDrawerOpen(true)} aria-controls="mobile-notes-drawer" aria-expanded={mobileNotesDrawerOpen} aria-label="打开笔记列表"><FileText size={14}/><span>列表</span></button>}
                <button
                  ref={expandEditorButtonRef}
                  type="button"
                  className="editor-expand-button"
                  onClick={() => setExpandedEditorOpen((open) => !open)}
                  aria-label={expandedEditorOpen ? '退出大屏编辑' : '大屏编辑'}
                  title={expandedEditorOpen ? '退出大屏编辑（Esc）' : '大屏编辑'}
                >{expandedEditorOpen ? <Minimize2 size={15}/> : <Maximize2 size={15}/>}</button>
                <button type="button" className="mobile-note-info-button" onClick={() => setMobileNoteInfoOpen((open) => !open)} aria-controls="mobile-note-properties" aria-expanded={mobileNoteInfoOpen} aria-label={mobileNoteInfoOpen ? "收起笔记属性" : "展开笔记属性"} title={mobileNoteInfoOpen ? "收起属性" : "笔记属性"}><Info size={15}/></button>
              </div>
              <div
                  id="mobile-note-properties"
                  className={['note-statusbar', statusbarTagsExpanded && 'tags-expanded', mobileNoteInfoOpen && 'mobile-note-info-open'].filter(Boolean).join(' ')}
                  ref={statusbarRef}
                  role="group"
                  aria-label="笔记信息与操作"
                  style={{
                    '--statusbar-context-fr': `${statusbarShares[0]}fr`,
                    '--statusbar-tags-fr': `${statusbarShares[1]}fr`,
                    '--statusbar-meta-fr': `${statusbarShares[2]}fr`,
                    '--statusbar-actions-fr': `${statusbarShares[3]}fr`,
                  } as CSSProperties}
                >
                  <div className="statusbar-context" ref={(node) => { statusbarGroupRefs.current[0] = node }}>
                    <label className="statusbar-folder" title="笔记分类">
                      <Folder size={13} className="statusbar-folder-icon"/>
                      <select className="statusbar-folder-select" value={activeDocument.folder_id ?? ''} onChange={(event) => void moveDocument(event.target.value)} aria-label="选择文件夹">
                        <option value="">未分类</option>
                        {folders.map((folder) => <option value={folder.id} key={folder.id}>{folder.name}</option>)}
                      </select>
                      <ChevronDown size={12} className="statusbar-folder-chevron" aria-hidden="true"/>
                    </label>
                  </div>
                  <button
                    type="button"
                    className="statusbar-resize-handle"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="分类与标签区域宽度"
                    aria-valuemin={1}
                    aria-valuemax={99}
                    aria-valuenow={Math.round(statusbarShares[0])}
                    title="拖动调整相邻区域宽度；双击恢复默认布局；方向键微调"
                    onPointerDown={(event) => startStatusbarResize(0, event)}
                    onPointerMove={(event) => moveStatusbarResize(0, event)}
                    onPointerUp={finishStatusbarResize}
                    onPointerCancel={finishStatusbarResize}
                    onDoubleClick={resetStatusbarLayout}
                    onKeyDown={(event) => handleStatusbarResizeKeyDown(0, event)}
                  />
                  <div
                    className={statusbarTagsExpanded ? 'statusbar-tags expanded' : 'statusbar-tags'}
                    aria-label="笔记标签"
                    ref={(node) => { statusbarGroupRefs.current[1] = node }}
                  >
                    <Tag size={13} aria-hidden="true"/>
                    <div className="statusbar-tag-list" aria-label="标签列表">
                      {tags.slice(0, statusbarTagDisplay.visibleCount).map((tag) => <span className="tag-chip" key={tag}># {tag}<button type="button" onClick={() => setTags((current) => current.filter((item) => item !== tag))} aria-label={'移除标签 ' + tag} title="移除标签"><X size={10}/></button></span>)}
                    </div>
                    {statusbarTagDisplay.canExpand && <button className="statusbar-tags-more" type="button" onClick={() => setShowAllStatusTags((value) => !value)} aria-expanded={statusbarTagsExpanded} aria-label={statusbarTagsExpanded ? '收起其余标签' : '查看其余 ' + statusbarTagDisplay.remainingCount + ' 个标签'} title={statusbarTagsExpanded ? '收起标签' : '还有 ' + statusbarTagDisplay.remainingCount + ' 个标签'}>{statusbarTagsExpanded ? '收起' : '+' + statusbarTagDisplay.remainingCount}</button>}
                    <input value={tagInput} onChange={(event) => setTagInput(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); addTags(tagInput) } }} onBlur={() => { if (tagInput.trim()) addTags(tagInput) }} placeholder="+ 标签" aria-label="添加标签" maxLength={120}/>
                  </div>
                  <button
                    type="button"
                    className="statusbar-resize-handle"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="标签与元信息区域宽度"
                    aria-valuemin={1}
                    aria-valuemax={99}
                    aria-valuenow={Math.round(statusbarShares[1])}
                    title="拖动调整相邻区域宽度；双击恢复默认布局；方向键微调"
                    onPointerDown={(event) => startStatusbarResize(1, event)}
                    onPointerMove={(event) => moveStatusbarResize(1, event)}
                    onPointerUp={finishStatusbarResize}
                    onPointerCancel={finishStatusbarResize}
                    onDoubleClick={resetStatusbarLayout}
                    onKeyDown={(event) => handleStatusbarResizeKeyDown(1, event)}
                  />
                  <div className="statusbar-meta" ref={(node) => { statusbarGroupRefs.current[2] = node }}>
                    <span className="statusbar-updated" title="最后更新时间"><Clock3 size={13}/><time dateTime={activeDocument.updated_at} title={formatDateTime(activeDocument.updated_at)}>{formatStatusbarDateTime(activeDocument.updated_at)}</time></span>
                    <span className="statusbar-meta-divider" aria-hidden="true"/>
                    <span className={conflict || recoveryPending ? 'save-state pending statusbar-sync' : 'save-state statusbar-sync'}
                      title={saving ? '正在保存到云端' : mediaUploading ? (mediaUploadProgress?.fileName ?? '正在上传媒体') + (mediaUploadProgress?.progress.stage === 'retrying' ? ' · 网络波动，正在自动重试' : '') : recoveryPending ? '本机草稿待确认' : !isOnline ? '离线，本机草稿' : localDraftSaving ? '正在保存本机草稿' : conflict ? '存在云端冲突' : hasChanges ? '有修改，稍后自动保存' : '已同步至云端'} aria-live="polite">
                      {saving ? '保存中' : mediaUploading ? (mediaUploadProgress?.progress.stage === 'retrying' ? '重试 ' : '上传 ') + (mediaUploadProgress?.progress.percent ?? 0) + '%' : recoveryPending ? '待确认' : !isOnline ? '离线' : localDraftSaving ? '本机保存中' : conflict ? '云端冲突' : hasChanges ? '待同步' : '已同步'}
                      {mediaUploading && mediaUploadProgress && <progress className="statusbar-upload-progress" max={100} value={mediaUploadProgress.progress.percent} aria-label="媒体上传进度"/>}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="statusbar-resize-handle"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="元信息与操作区域宽度"
                    aria-valuemin={1}
                    aria-valuemax={99}
                    aria-valuenow={Math.round(statusbarShares[2])}
                    title="拖动调整相邻区域宽度；双击恢复默认布局；方向键微调"
                    onPointerDown={(event) => startStatusbarResize(2, event)}
                    onPointerMove={(event) => moveStatusbarResize(2, event)}
                    onPointerUp={finishStatusbarResize}
                    onPointerCancel={finishStatusbarResize}
                    onDoubleClick={resetStatusbarLayout}
                    onKeyDown={(event) => handleStatusbarResizeKeyDown(2, event)}
                  />
                  <div className="statusbar-actions" aria-label="笔记操作" ref={(node) => { statusbarGroupRefs.current[3] = node }}>
                    {localDraftAvailable && !showLocalDraftToast && <button className="statusbar-text-action" type="button" onClick={restoreLocalDraft} title="恢复本机草稿">恢复草稿</button>}
                    <button className={activeDocument.is_favorite ? 'editor-icon-button favorite-active statusbar-icon-button' : 'editor-icon-button statusbar-icon-button'} onClick={() => void toggleFavorite()} aria-label={activeDocument.is_favorite ? '取消收藏' : '收藏笔记'} title={activeDocument.is_favorite ? '取消收藏' : '收藏笔记'}><Star size={14} fill={activeDocument.is_favorite ? 'currentColor' : 'none'}/></button>
                    <button className="editor-icon-button statusbar-icon-button" onClick={() => void toggleArchive()} aria-label={activeDocument.is_archived ? '恢复笔记' : '归档笔记'} title={activeDocument.is_archived ? '恢复笔记' : '归档笔记'}>{activeDocument.is_archived ? <ArchiveRestore size={14}/> : <Archive size={14}/>}</button>
                    <button className="editor-icon-button danger-icon statusbar-icon-button" onClick={() => void deleteDocument()} aria-label="删除笔记" title="删除笔记"><Trash2 size={14}/></button>
                    {conflict
                      ? <button className="statusbar-save-button conflict" type="button" onClick={() => void loadCloudVersion()} aria-label="载入云端版本" title="载入云端版本"><Cloud size={14}/></button>
                      : <button className="statusbar-save-button" type="button" onClick={() => void persistDraft(true, true)} disabled={!hasChanges || saving || mediaUploading} aria-label={mediaUploading ? '媒体上传中' : saving ? '正在保存' : recoveryPending ? '确认保存恢复草稿' : !isOnline ? '保存到本机' : '立即保存'} title={mediaUploading ? '媒体上传中' : saving ? '正在保存' : recoveryPending ? '确认保存恢复草稿' : !isOnline ? '保存到本机' : '立即保存'}><Check size={14}/></button>}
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
            </> : <div className="editor-empty">{!hideEmptyListNavigation && notesCollapsed && <button type="button" className="notes-expand-button" onClick={() => setNotesCollapsed(false)} aria-label="展开笔记列表" title="展开笔记列表"><ChevronRight size={15}/><span>笔记列表</span></button>}{!hideEmptyListNavigation && <button type="button" className="mobile-navigation-toggle mobile-navigation-toggle-empty" onClick={() => setMobileNavigationCollapsed((collapsed) => !collapsed)} aria-expanded={!mobileNavigationCollapsed} aria-label={mobileNavigationCollapsed ? "展开顶部与分类导航" : "收起顶部与分类导航"} title={mobileNavigationCollapsed ? "展开导航" : "收起导航"}>{mobileNavigationCollapsed ? <ChevronDown size={14}/> : <ChevronUp size={14}/>}<span>导航</span></button>} {!hideEmptyListNavigation && <button type="button" className="mobile-notes-open-button mobile-notes-open-empty" onClick={() => setMobileNotesDrawerOpen(true)} aria-controls="mobile-notes-drawer" aria-expanded={mobileNotesDrawerOpen}><FileText size={14}/><span>打开笔记列表</span></button>}<div className="empty-orbit"><BookOpenText size={30}/></div><h2>{filterMode === 'archived' ? '暂无归档笔记' : '给思考一个安放的地方'}</h2><p>{filterMode === 'archived' ? '归档的笔记会在这里集中整理，随时可以恢复。' : '从一篇笔记开始，逐步构建自己的知识体系。'}</p>{filterMode !== 'archived' && <button onClick={() => void createDocument()}><Plus size={16}/>新建笔记</button>}</div>}
          </section>
        </div>
        <div className="knowledge-footnote"><span><Cloud size={14}/>数据存储在你的 Supabase 个人空间 · 本机草稿仅保存在此浏览器</span><span>Ctrl / ⌘ + S 立即保存 · 自动保存约 0.9 秒后触发</span></div>
      </div>
    </main>

    {showDataDialog && <DataManagementDialog client={client} userId={userId} onNotify={notify} onClose={() => setShowDataDialog(false)} onRestored={async () => { await refresh(true); clearAllDocumentDrafts(); setEditorReloadKey((current) => current + 1); clearAllDocumentStatuses(); setError(""); }}/>} 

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
