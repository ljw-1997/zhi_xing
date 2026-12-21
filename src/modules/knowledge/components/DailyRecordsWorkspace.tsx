import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  AlertCircle, CalendarDays, ChevronLeft, ChevronRight, Cloud, CloudOff,
  Folder, MoreHorizontal, RefreshCw, Trash2, X,
} from 'lucide-react'
import {
  buildCalendarDays, formatDailyDate, formatMonthTitle, getDateKey, getMonthKey,
  parseDateKey, shiftMonthDate,
} from '../services/dailyCalendar'
import {
  deleteDailyRecord, listDailyRecords, saveDailyRecord,
  type DailyRecord,
} from '../services/dailyRecords'
import {
  deleteDailyOfflineDraft, deleteDailyOfflineDraftIfMatches,
  readDailyOfflineDraft, saveDailyOfflineDraft,
} from '../services/dailyOfflineDrafts'
import {
  isDailyRecordEditorSnapshotCurrent, isDailyRecordSelectedDate,
  persistDailyDraftBeforeAwaitingSave,
} from '../services/dailyRecordSaveState'
import '../daily-records.css'

type Props = {
  client: SupabaseClient
  userId: string
  isOnline: boolean
  realtimeReloadToken: number
  onOpenFileDrawer: () => void
  onOpenMore: () => void
  onOpenDataManager: () => void
  onRegisterPersist: (handler: (() => Promise<boolean>) | null) => void
}

type SaveState = 'saved' | 'saving' | 'offline' | 'conflict' | 'error'

export function DailyRecordsWorkspace({
  client,
  userId,
  isOnline,
  realtimeReloadToken,
  onOpenFileDrawer,
  onOpenMore,
  onOpenDataManager,
  onRegisterPersist,
}: Props) {
  const today = useMemo(() => getDateKey(new Date()), [])
  const [monthAnchor, setMonthAnchor] = useState(() => {
    const date = new Date()
    return new Date(date.getFullYear(), date.getMonth(), 1)
  })
  const monthAnchorRef = useRef(monthAnchor)
  monthAnchorRef.current = monthAnchor
  const monthKey = getMonthKey(monthAnchor)
  const monthKeyRef = useRef(monthKey)
  monthKeyRef.current = monthKey

  const [selectedDate, setSelectedDate] = useState(today)
  const [datePickerOpen, setDatePickerOpen] = useState(false)
  const [datePickerMonthAnchor, setDatePickerMonthAnchor] = useState(() => {
    const date = new Date()
    return new Date(date.getFullYear(), date.getMonth(), 1)
  })
  const [datePickerRecords, setDatePickerRecords] = useState<DailyRecord[]>([])
  const [datePickerLoading, setDatePickerLoading] = useState(false)
  const [datePickerError, setDatePickerError] = useState('')
  const [datePickerReloadToken, setDatePickerReloadToken] = useState(0)
  const selectedDateRef = useRef(today)
  // Tracks which date the textarea refs currently contain. Selection handlers
  // switch selectedDateRef before the next row is loaded; realtime refresh must
  // not associate the previous date's dirty text with the newly selected date.
  const loadedRecordDateRef = useRef(today)
  const [records, setRecords] = useState<DailyRecord[]>([])
  const recordsRef = useRef<DailyRecord[]>([])
  const [monthLoading, setMonthLoading] = useState(true)
  const [loadedMonthKey, setLoadedMonthKey] = useState('')
  const [monthError, setMonthError] = useState('')
  const [reloadToken, setReloadToken] = useState(0)

  const [content, setContent] = useState('')
  const contentRef = useRef('')
  const [currentRecord, setCurrentRecord] = useState<DailyRecord | null>(null)
  const currentRecordRef = useRef<DailyRecord | null>(null)
  const [baseVersion, setBaseVersion] = useState(0)
  const baseVersionRef = useRef(0)
  const [dirty, setDirty] = useState(false)
  const dirtyRef = useRef(false)
  const [selectedLoading, setSelectedLoading] = useState(true)
  const [hasConflict, setHasConflict] = useState(false)
  const hasConflictRef = useRef(false)
  const conflictRecordRef = useRef<DailyRecord | null>(null)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const [localDraftAvailable, setLocalDraftAvailable] = useState(false)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const savePromiseRef = useRef<Promise<boolean> | null>(null)
  const selectedRecordRequestRef = useRef(0)

  const setConflict = useCallback((record: DailyRecord | null) => {
    hasConflictRef.current = true
    conflictRecordRef.current = record
    setHasConflict(true)
    setSaveState('conflict')
  }, [])

  const clearConflict = useCallback(() => {
    hasConflictRef.current = false
    conflictRecordRef.current = null
    setHasConflict(false)
  }, [])

  const updateMonthRecords = useCallback((update: (current: DailyRecord[]) => DailyRecord[]) => {
    const next = update(recordsRef.current)
      .sort((left, right) => left.record_date.localeCompare(right.record_date))
    recordsRef.current = next
    setRecords(next)
  }, [])

  const persistDailyRecord = useCallback(async (): Promise<boolean> => {
    const recordDate = selectedDateRef.current
    const currentContent = contentRef.current
    const expectedVersion = baseVersionRef.current
    if (!dirtyRef.current) return true

    if (hasConflictRef.current) {
      try {
        await saveDailyOfflineDraft(userId, recordDate, expectedVersion, currentContent)
        if (isDailyRecordEditorSnapshotCurrent(
          selectedDateRef.current, contentRef.current, recordDate, currentContent,
        )) setLocalDraftAvailable(true)
      } catch {
        // The conflict remains visible; do not overwrite a newer cloud version.
      }
      return false
    }

    if (!isOnline || !navigator.onLine) {
      try {
        await saveDailyOfflineDraft(userId, recordDate, expectedVersion, currentContent)
        if (isDailyRecordEditorSnapshotCurrent(
          selectedDateRef.current, contentRef.current, recordDate, currentContent,
        )) setLocalDraftAvailable(true)
        if (isDailyRecordSelectedDate(selectedDateRef.current, recordDate)) setSaveState('offline')
        return true
      } catch {
        if (selectedDateRef.current === recordDate) setSaveState('error')
        return false
      }
    }

    if (savePromiseRef.current) {
      try {
        await persistDailyDraftBeforeAwaitingSave(async () => {
          await saveDailyOfflineDraft(userId, recordDate, expectedVersion, currentContent)
          if (isDailyRecordEditorSnapshotCurrent(
            selectedDateRef.current, contentRef.current, recordDate, currentContent,
          )) setLocalDraftAvailable(true)
        }, savePromiseRef.current)
      } catch {
        if (isDailyRecordSelectedDate(selectedDateRef.current, recordDate)) setSaveState('error')
        return false
      }
      if (selectedDateRef.current === recordDate && dirtyRef.current) {
        window.setTimeout(() => { void persistDailyRecord() }, 0)
      }
      return true
    }

    const task = (async () => {
      if (expectedVersion === 0 && currentContent.trim().length === 0) {
        if (isDailyRecordEditorSnapshotCurrent(
          selectedDateRef.current, contentRef.current, recordDate, currentContent,
        )) {
          dirtyRef.current = false
          setDirty(false)
          setSaveState('saved')
        }
        await deleteDailyOfflineDraftIfMatches(userId, recordDate, currentContent, expectedVersion)
        return true
      }

      if (selectedDateRef.current === recordDate) setSaveState('saving')
      try {
        const result = await saveDailyRecord(client, userId, recordDate, currentContent, expectedVersion)
        if (result.status === 'conflict') {
          const selectedDateMatches = isDailyRecordSelectedDate(selectedDateRef.current, recordDate)
          if (selectedDateMatches) setConflict(result.current)
          if (result.current) {
            updateMonthRecords((current) => current.some((item) => item.record_date === recordDate)
              ? current.map((item) => item.record_date === recordDate ? result.current! : item)
              : [...current, result.current!])
          } else {
            updateMonthRecords((current) => current.filter((item) => item.record_date !== recordDate))
          }
          const draftContent = selectedDateMatches ? contentRef.current : currentContent
          await saveDailyOfflineDraft(userId, recordDate, expectedVersion, draftContent)
          if (isDailyRecordEditorSnapshotCurrent(
            selectedDateRef.current, contentRef.current, recordDate, draftContent,
          )) setLocalDraftAvailable(true)
          return false
        }

        if (result.status === 'empty') {
          updateMonthRecords((current) => current.filter((item) => item.record_date !== recordDate))
          if (isDailyRecordSelectedDate(selectedDateRef.current, recordDate)) {
            currentRecordRef.current = null
            setCurrentRecord(null)
            baseVersionRef.current = 0
            setBaseVersion(0)
            if (contentRef.current === currentContent) {
              dirtyRef.current = false
              setDirty(false)
              setSaveState('saved')
              setLocalDraftAvailable(false)
            } else {
              // The older save deleted the now-empty cloud row, but newer text
              // was typed while it was in flight. Keep that text dirty so the
              // next save recreates the row using base version 0.
              dirtyRef.current = true
              setDirty(true)
              setSaveState('saving')
            }
          }
          await deleteDailyOfflineDraftIfMatches(userId, recordDate, currentContent, expectedVersion)
          return true
        }

        const savedRecord = result.record
        const parsedDate = parseDateKey(savedRecord.record_date)
        if (parsedDate && getMonthKey(parsedDate) === monthKeyRef.current) {
          updateMonthRecords((current) => current.some((item) => item.record_date === savedRecord.record_date)
            ? current.map((item) => item.record_date === savedRecord.record_date ? savedRecord : item)
            : [...current, savedRecord])
        }

        if (selectedDateRef.current === recordDate) {
          currentRecordRef.current = savedRecord
          setCurrentRecord(savedRecord)
          baseVersionRef.current = savedRecord.version
          setBaseVersion(savedRecord.version)
          if (contentRef.current === currentContent) {
            dirtyRef.current = false
            setDirty(false)
            setSaveState('saved')
            await deleteDailyOfflineDraftIfMatches(userId, recordDate, currentContent, expectedVersion)
            if (isDailyRecordEditorSnapshotCurrent(
              selectedDateRef.current, contentRef.current, recordDate, currentContent,
            )) setLocalDraftAvailable(false)
          } else {
            dirtyRef.current = true
            setDirty(true)
            setSaveState('saving')
          }
        }
        return true
      } catch {
        try {
          const draftContent = isDailyRecordSelectedDate(selectedDateRef.current, recordDate)
            ? contentRef.current
            : currentContent
          await saveDailyOfflineDraft(userId, recordDate, expectedVersion, draftContent)
          if (isDailyRecordEditorSnapshotCurrent(
            selectedDateRef.current, contentRef.current, recordDate, draftContent,
          )) setLocalDraftAvailable(true)
        } catch {
          // Keep the editor content in memory; the visible save error asks the user to retry.
        }
        if (isDailyRecordSelectedDate(selectedDateRef.current, recordDate)) setSaveState('error')
        return false
      }
    })()

    savePromiseRef.current = task
    try {
      return await task
    } finally {
      if (savePromiseRef.current === task) savePromiseRef.current = null
    }
  }, [client, isOnline, setConflict, updateMonthRecords, userId])

  useEffect(() => {
    onRegisterPersist(persistDailyRecord)
    return () => onRegisterPersist(null)
  }, [onRegisterPersist, persistDailyRecord])

  useEffect(() => {
    let active = true
    setMonthLoading(true)
    setMonthError('')
    listDailyRecords(client, userId, monthAnchor).then((nextRecords) => {
      if (!active) return
      recordsRef.current = nextRecords
      setRecords(nextRecords)
      setLoadedMonthKey(monthKey)
    }).catch((error) => {
      if (!active) return
      setMonthError(error instanceof Error ? error.message : '日常记录加载失败，请重试。')
    }).finally(() => {
      if (active) setMonthLoading(false)
    })
    return () => { active = false }
  }, [client, monthAnchor, monthKey, reloadToken, userId])

  useEffect(() => {
    if (!datePickerOpen) return
    let active = true
    setDatePickerLoading(true)
    setDatePickerError('')
    listDailyRecords(client, userId, datePickerMonthAnchor).then((nextRecords) => {
      if (!active) return
      setDatePickerRecords(nextRecords)
    }).catch((error) => {
      if (!active) return
      setDatePickerError(error instanceof Error ? error.message : '日期记录加载失败，请重试。')
    }).finally(() => {
      if (active) setDatePickerLoading(false)
    })
    return () => { active = false }
  }, [client, datePickerMonthAnchor, datePickerOpen, datePickerReloadToken, realtimeReloadToken, userId])

  useEffect(() => {
    if (!datePickerOpen) return
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element) || !target.closest('.daily-date-picker-anchor')) {
        setDatePickerOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDatePickerOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [datePickerOpen])

  useEffect(() => {
    if (realtimeReloadToken === 0) return
    let active = true

    void (async () => {
      try {
        // Let an in-flight local save settle first. Its returned version becomes
        // the new baseline, preventing our own Broadcast echo from looking like
        // a remote conflict.
        if (savePromiseRef.current) await savePromiseRef.current
        const nextRecords = await listDailyRecords(client, userId, monthAnchorRef.current)
        if (!active) return

        recordsRef.current = nextRecords
        setRecords(nextRecords)

        const recordDate = selectedDateRef.current
        // The selection may have changed while its record is loading. The
        // normal selected-date effect will hydrate it from recordsRef instead.
        if (loadedRecordDateRef.current !== recordDate) return
        const remoteRecord = nextRecords.find((item) => item.record_date === recordDate) ?? null
        const remoteVersion = remoteRecord?.version ?? 0
        if (remoteVersion === baseVersionRef.current) return

        if (dirtyRef.current) {
          const draftContent = contentRef.current
          const draftBaseVersion = baseVersionRef.current
          setConflict(remoteRecord)
          try {
            await saveDailyOfflineDraft(userId, recordDate, draftBaseVersion, draftContent)
            if (active && isDailyRecordEditorSnapshotCurrent(
              selectedDateRef.current, contentRef.current, recordDate, draftContent,
            )) setLocalDraftAvailable(true)
          } catch {
            if (active && isDailyRecordSelectedDate(selectedDateRef.current, recordDate)) setSaveState('error')
          }
          return
        }

        currentRecordRef.current = remoteRecord
        baseVersionRef.current = remoteVersion
        contentRef.current = remoteRecord?.content ?? ''
        dirtyRef.current = false
        setCurrentRecord(remoteRecord)
        setBaseVersion(remoteVersion)
        setContent(contentRef.current)
        setDirty(false)
        setLocalDraftAvailable(false)
        setSaveState('saved')
        clearConflict()
      } catch {
        if (active) setMonthError('实时更新暂时无法同步，请切换月份或重试。')
      }
    })()

    return () => { active = false }
  }, [client, clearConflict, realtimeReloadToken, setConflict, userId])

  useEffect(() => {
    if (loadedMonthKey !== monthKey) return
    const recordDate = selectedDate
    const requestId = ++selectedRecordRequestRef.current
    const serverRecord = recordsRef.current.find((item) => item.record_date === recordDate) ?? null
    const serverContent = serverRecord?.content ?? ''
    const serverVersion = serverRecord?.version ?? 0

    selectedDateRef.current = recordDate
    loadedRecordDateRef.current = recordDate
    currentRecordRef.current = serverRecord
    baseVersionRef.current = serverVersion
    contentRef.current = serverContent
    dirtyRef.current = false
    clearConflict()
    setCurrentRecord(serverRecord)
    setBaseVersion(serverVersion)
    setContent(serverContent)
    setDirty(false)
    setLocalDraftAvailable(false)
    setSaveState('saved')
    setSelectedLoading(true)

    let active = true
    readDailyOfflineDraft(userId, recordDate).then((draft) => {
      if (!active || selectedRecordRequestRef.current !== requestId || selectedDateRef.current !== recordDate || !draft) return
      if (draft.content === serverContent) {
        void deleteDailyOfflineDraftIfMatches(userId, recordDate, draft.content, draft.base_version)
        return
      }
      contentRef.current = draft.content
      dirtyRef.current = true
      setContent(draft.content)
      setDirty(true)
      setLocalDraftAvailable(true)
      if (draft.base_version !== serverVersion) {
        setConflict(serverRecord)
      } else {
        setSaveState(isOnline ? 'saving' : 'offline')
      }
    }).catch(() => {
      if (active && selectedRecordRequestRef.current === requestId) setSaveState('error')
    }).finally(() => {
      if (active && selectedRecordRequestRef.current === requestId) setSelectedLoading(false)
    })
    return () => { active = false }
  }, [clearConflict, isOnline, loadedMonthKey, monthKey, selectedDate, setConflict, userId])

  useEffect(() => {
    if (!dirty || selectedLoading || hasConflict) return
    const date = selectedDate
    const value = content
    const version = baseVersion
    const timer = window.setTimeout(() => {
      void saveDailyOfflineDraft(userId, date, version, value).then(() => {
        if (selectedDateRef.current === date && contentRef.current === value) setLocalDraftAvailable(true)
      }).catch(() => {
        if (selectedDateRef.current === date) setSaveState('error')
      })
    }, 120)
    return () => window.clearTimeout(timer)
  }, [baseVersion, content, dirty, hasConflict, selectedDate, selectedLoading, userId])

  useEffect(() => {
    if (!dirty || selectedLoading || hasConflict) return
    const timer = window.setTimeout(() => { void persistDailyRecord() }, 900)
    return () => window.clearTimeout(timer)
  }, [baseVersion, content, dirty, hasConflict, isOnline, persistDailyRecord, selectedDate, selectedLoading])

  useEffect(() => {
    const saveOnPageHide = () => {
      if (!dirtyRef.current) return
      void saveDailyOfflineDraft(
        userId,
        selectedDateRef.current,
        baseVersionRef.current,
        contentRef.current,
      )
    }
    window.addEventListener('pagehide', saveOnPageHide)
    return () => window.removeEventListener('pagehide', saveOnPageHide)
  }, [userId])

  function toggleDatePicker() {
    if (datePickerOpen) {
      setDatePickerOpen(false)
      return
    }
    const selected = parseDateKey(selectedDateRef.current) ?? new Date()
    setDatePickerMonthAnchor(new Date(selected.getFullYear(), selected.getMonth(), 1))
    setDatePickerOpen(true)
  }

  function moveDatePickerMonth(offset: number) {
    setDatePickerMonthAnchor((current) => new Date(
      current.getFullYear(),
      current.getMonth() + offset,
      1,
    ))
  }

  function chooseDate(recordDate: string) {
    if (!parseDateKey(recordDate) || recordDate === selectedDateRef.current) return
    void persistDailyRecord()
    selectedDateRef.current = recordDate
    setSelectedDate(recordDate)
    const parsed = parseDateKey(recordDate)!
    if (getMonthKey(parsed) !== monthKeyRef.current) {
      setMonthAnchor(new Date(parsed.getFullYear(), parsed.getMonth(), 1))
    }
  }

  function moveMonth(offset: number) {
    const selected = parseDateKey(selectedDateRef.current) ?? new Date()
    const next = shiftMonthDate(selected, offset)
    void persistDailyRecord()
    const nextKey = getDateKey(next)
    selectedDateRef.current = nextKey
    setSelectedDate(nextKey)
    setMonthAnchor(new Date(next.getFullYear(), next.getMonth(), 1))
  }

  function goToToday() {
    chooseDate(today)
    const parsed = parseDateKey(today)!
    setMonthAnchor(new Date(parsed.getFullYear(), parsed.getMonth(), 1))
  }

  function changeContent(value: string) {
    contentRef.current = value
    dirtyRef.current = true
    setContent(value)
    setDirty(true)
    setSaveState('saving')
  }

  function loadCloudVersion() {
    const remote = conflictRecordRef.current
    const recordDate = selectedDateRef.current
    const nextContent = remote?.content ?? ''
    currentRecordRef.current = remote
    if (remote) {
      updateMonthRecords((current) => current.some((item) => item.record_date === recordDate)
        ? current.map((item) => item.record_date === recordDate ? remote : item)
        : [...current, remote])
    } else {
      updateMonthRecords((current) => current.filter((item) => item.record_date !== recordDate))
    }
    baseVersionRef.current = remote?.version ?? 0
    contentRef.current = nextContent
    dirtyRef.current = false
    setCurrentRecord(remote)
    setBaseVersion(remote?.version ?? 0)
    setContent(nextContent)
    setDirty(false)
    clearConflict()
    setSaveState('saved')
    setLocalDraftAvailable(false)
    void deleteDailyOfflineDraft(userId, recordDate)
  }

  async function keepLocalVersion() {
    const remote = conflictRecordRef.current
    baseVersionRef.current = remote?.version ?? 0
    setBaseVersion(remote?.version ?? 0)
    clearConflict()
    dirtyRef.current = true
    setDirty(true)
    setSaveState('saving')
    await persistDailyRecord()
  }

  async function openDataManager() {
    const saved = await persistDailyRecord()
    if (saved) onOpenDataManager()
  }

  async function removeSelectedRecord() {
    if (deleteBusy || selectedLoading) return
    const hasLocalContent = contentRef.current.trim().length > 0
    if (!currentRecordRef.current && !hasLocalContent && !dirtyRef.current) return
    if (!window.confirm('确定删除这一天的记录？删除后无法恢复。')) return

    setDeleteBusy(true)
    const recordDate = selectedDateRef.current
    try {
      const existing = currentRecordRef.current
      if (existing) {
        const result = await deleteDailyRecord(client, userId, existing)
        if (!result.deleted) {
          setConflict(result.current)
          if (result.current) {
            updateMonthRecords((current) => current.some((item) => item.record_date === recordDate)
              ? current.map((item) => item.record_date === recordDate ? result.current! : item)
              : [...current, result.current!])
          }
          return
        }
      }

      updateMonthRecords((current) => current.filter((item) => item.record_date !== recordDate))
      currentRecordRef.current = null
      baseVersionRef.current = 0
      contentRef.current = ''
      dirtyRef.current = false
      setCurrentRecord(null)
      setBaseVersion(0)
      setContent('')
      setDirty(false)
      clearConflict()
      setSaveState('saved')
      setLocalDraftAvailable(false)
      await deleteDailyOfflineDraft(userId, recordDate)
    } catch {
      setSaveState('error')
    } finally {
      setDeleteBusy(false)
    }
  }

  const calendarDays = useMemo(() => buildCalendarDays(monthAnchor), [monthAnchor])
  const recordDates = useMemo(() => new Set(records.filter((record) => record.content.trim().length > 0).map((record) => record.record_date)), [records])
  const datePickerCalendarDays = useMemo(() => buildCalendarDays(datePickerMonthAnchor), [datePickerMonthAnchor])
  const datePickerRecordDates = useMemo(
    () => new Set(datePickerRecords.filter((record) => record.content.trim().length > 0).map((record) => record.record_date)),
    [datePickerRecords],
  )
  const selectedDateLabel = formatDailyDate(selectedDate)
  const statusText = monthLoading || selectedLoading ? '正在读取记录…'
    : hasConflict ? '存在版本冲突'
      : saveState === 'saving' ? '保存中或等待自动保存'
        : saveState === 'offline' ? '已保存到本机，等待联网同步'
          : saveState === 'error' ? '保存失败，草稿仍会保留'
            : '已保存'
  const statusIcon = hasConflict
    ? <AlertCircle size={14}/>
    : saveState === 'offline'
      ? <CloudOff size={14}/>
      : saveState === 'saving'
        ? <RefreshCw size={14}/>
        : <Cloud size={14}/>

  const renderDatePicker = (isMobile = false) => (
    <div className="daily-date-picker-anchor">
      <button
        type="button"
        className={isMobile ? 'daily-date-picker-button is-mobile' : 'daily-date-picker-button'}
        onClick={toggleDatePicker}
        aria-haspopup="dialog"
        aria-expanded={datePickerOpen}
        aria-label="选择日常记录日期"
        title="选择日期"
      >
        <CalendarDays size={15}/>
        <span>{isMobile ? '日期' : '选择日期'}</span>
      </button>
      {datePickerOpen && <div
        className={isMobile ? 'daily-date-picker-popover is-mobile-date-picker' : 'daily-date-picker-popover'}
        role="dialog"
        aria-label="选择日常记录日期"
      >
        <div className="daily-date-picker-titlebar">
          <strong>{formatMonthTitle(datePickerMonthAnchor)}</strong>
          <div className="daily-calendar-month-actions">
            <button type="button" onClick={() => moveDatePickerMonth(-1)} aria-label="上个月" title="上个月"><ChevronLeft size={17}/></button>
            <button type="button" className="daily-date-picker-close" onClick={() => setDatePickerOpen(false)} aria-label="关闭日期选择" title="关闭"><X size={15}/></button>
            <button type="button" onClick={() => moveDatePickerMonth(1)} aria-label="下个月" title="下个月"><ChevronRight size={17}/></button>
          </div>
        </div>
        <div className="daily-calendar-grid daily-weekday-row" aria-hidden="true">
          {['日', '一', '二', '三', '四', '五', '六'].map((day) => <span key={day}>{day}</span>)}
        </div>
        <div className="daily-calendar-grid daily-calendar-days">
          {datePickerCalendarDays.map((day) => <button
            type="button"
            key={day.date}
            className={[
              'daily-calendar-day',
              !day.isCurrentMonth && 'is-other-month',
              day.date === selectedDate && 'is-selected',
              day.date === today && 'is-today',
              datePickerRecordDates.has(day.date) && 'has-record',
            ].filter(Boolean).join(' ')}
            onClick={() => {
              setDatePickerOpen(false)
              chooseDate(day.date)
            }}
            aria-label={formatDailyDate(day.date) + (datePickerRecordDates.has(day.date) ? '，已有记录' : '，无记录')}
            aria-pressed={day.date === selectedDate}
          >
            <span>{day.day}</span>
            {datePickerRecordDates.has(day.date) && <i aria-hidden="true"/>}
          </button>)}
        </div>
        <div className="daily-calendar-legend"><i aria-hidden="true"/>已有日常记录</div>
        {datePickerLoading && <p className="daily-date-picker-hint">正在读取当月记录…</p>}
        {datePickerError && <div className="daily-month-error" role="alert">
          <span>{datePickerError}</span>
          <button type="button" onClick={() => setDatePickerReloadToken((value) => value + 1)}>重试</button>
        </div>}
      </div>}
    </div>
  )

  return <section className="daily-records-workspace" aria-label="日常记录">
    <header className="mobile-appbar daily-mobile-appbar">
      <button type="button" className="mobile-appbar-button" onClick={onOpenFileDrawer} aria-label="打开工作空间侧栏" title="工作空间"><Folder size={19}/></button>
      <div className="mobile-appbar-heading">
        <strong>日常记录</strong>
        <small>{selectedDateLabel}</small>
      </div>
      <div className="daily-mobile-appbar-actions">
        {renderDatePicker(true)}
        <button type="button" className="daily-mobile-today-button" onClick={goToToday}>今天</button>
        <button type="button" className="mobile-appbar-button" onClick={onOpenMore} aria-label="更多操作" title="更多"><MoreHorizontal size={20}/></button>
      </div>
    </header>

    <div className="daily-desktop-header">
      <div>
        <h1>日常记录</h1>
        <p>把每天值得记住的事情，简单写下来。</p>
      </div>
      <div className="daily-desktop-header-actions">
        {renderDatePicker(false)}
        <button type="button" className="daily-today-button" onClick={goToToday}>今天</button>
        <button type="button" className="daily-data-button" onClick={() => void openDataManager()}>数据与备份</button>
      </div>
    </div>

    <div className="daily-records-content">
      <section className="daily-calendar-panel" aria-label="日历">
        <div className="daily-calendar-heading">
          <strong>{formatMonthTitle(monthAnchor)}</strong>
          <div className="daily-calendar-month-actions">
            <button type="button" onClick={() => moveMonth(-1)} aria-label="上个月" title="上个月"><ChevronLeft size={17}/></button>
            <button type="button" onClick={goToToday} aria-label="回到今天" title="回到今天"><CalendarDays size={15}/></button>
            <button type="button" onClick={() => moveMonth(1)} aria-label="下个月" title="下个月"><ChevronRight size={17}/></button>
          </div>
        </div>
        <div className="daily-calendar-grid daily-weekday-row" aria-hidden="true">
          {['日', '一', '二', '三', '四', '五', '六'].map((day) => <span key={day}>{day}</span>)}
        </div>
        <div className="daily-calendar-grid daily-calendar-days">
          {calendarDays.map((day) => <button
            type="button"
            key={day.date}
            className={[
              'daily-calendar-day',
              !day.isCurrentMonth && 'is-other-month',
              day.date === selectedDate && 'is-selected',
              day.date === today && 'is-today',
              recordDates.has(day.date) && 'has-record',
            ].filter(Boolean).join(' ')}
            onClick={() => chooseDate(day.date)}
            aria-label={formatDailyDate(day.date) + (recordDates.has(day.date) ? '，已有记录' : '，无记录')}
            aria-pressed={day.date === selectedDate}
          >
            <span>{day.day}</span>
            {recordDates.has(day.date) && <i aria-hidden="true"/>}
          </button>)}
        </div>
        <div className="daily-calendar-legend"><i aria-hidden="true"/>已有日常记录</div>
        {monthError && <div className="daily-month-error" role="alert"><span>{monthError}</span><button type="button" onClick={() => setReloadToken((value) => value + 1)}>重试</button></div>}
      </section>

      <section className="daily-editor-panel" aria-label="每日内容">
        <div className="daily-editor-heading">
          <div>
            <h2>{selectedDateLabel}</h2>
            <p>{currentRecord ? '这一天的记录' : '还没有记录'}</p>
          </div>
        </div>

        {hasConflict && <div className="daily-conflict-banner" role="alert">
          <div>
            <strong>这一天的记录已在其他位置发生变化。</strong>
            <span>本机内容已暂存，不会自动覆盖云端版本。</span>
          </div>
          <div className="daily-conflict-actions">
            <button type="button" onClick={loadCloudVersion}>载入云端</button>
            <button type="button" onClick={() => void keepLocalVersion()}>保留本机并覆盖</button>
          </div>
        </div>}

        <div className="daily-textarea-wrap">
          <textarea
            value={content}
            onChange={(event) => changeContent(event.target.value)}
            onBlur={() => { void persistDailyRecord() }}
            placeholder="今天发生了什么？写下想记录的事情、想法或值得记住的瞬间……"
            aria-label={selectedDateLabel + '日常记录内容'}
            maxLength={100000}
            disabled={monthLoading || selectedLoading}
            spellCheck
          />
        </div>
        <div className="daily-editor-footer">
          <span>{localDraftAvailable ? '本机草稿保护已启用' : '停止输入后自动保存'}</span>
          {(currentRecord || content.trim().length > 0 || dirty) && <button
            type="button"
            className="daily-delete-button"
            onClick={() => void removeSelectedRecord()}
            disabled={deleteBusy || selectedLoading}
          >
            <Trash2 size={14}/><span>{deleteBusy ? '删除中…' : '删除这一天'}</span>
          </button>}
        </div>
      </section>
    </div>
    <footer className="daily-records-page-footer">
      <div className={hasConflict ? 'daily-save-status is-conflict' : 'daily-save-status'} role="status" aria-live="polite">
        {statusIcon}<span>{statusText}</span>
      </div>
      <div className={isOnline ? 'cloud-state daily-cloud-state' : 'cloud-state offline daily-cloud-state'}
        role="status" aria-live="polite">
        {isOnline ? <span className="cloud-dot"/> : <CloudOff size={13}/>}
        <span>{isOnline ? '在线同步与实时通知已启用' : '离线编辑 · 本机草稿'}</span>
      </div>
    </footer>
  </section>
}
