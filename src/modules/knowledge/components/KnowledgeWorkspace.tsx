import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import {
  BookOpenText, Check, ChevronDown, ChevronRight, Clock3, Cloud, FilePlus2,
  FileText, Folder, FolderPlus, LogOut, Plus, Search, ShieldCheck, Star, Trash2, X,
} from 'lucide-react'
import {
  createKnowledgeDocument, createKnowledgeFolder, listKnowledgeDocuments,
  listKnowledgeFolders, removeKnowledgeDocument, removeKnowledgeFolder,
  updateKnowledgeDocument,
} from '../services/knowledge'
import { KnowledgeEditor } from './KnowledgeEditor'
import { DataManagementDialog } from './DataManagementDialog'
import {
  documentToPlainText, plainTextToDocument,
  type KnowledgeDocument, type KnowledgeFolder, type TiptapDocument,
} from '../types'

type FilterMode = 'all' | 'favorites' | 'folder'

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' }).format(date)
}

function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : '操作失败，请检查网络后重试。'
}

export function KnowledgeWorkspace({ client, session }: { client: SupabaseClient; session: Session }) {
  const userId = session.user.id
  const [folders, setFolders] = useState<KnowledgeFolder[]>([])
  const [documents, setDocuments] = useState<KnowledgeDocument[]>([])
  const [selectedDocumentId, setSelectedDocumentId] = useState<string | null>(null)
  const [filterMode, setFilterMode] = useState<FilterMode>('all')
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [title, setTitle] = useState('')
  const [contentJson, setContentJson] = useState<TiptapDocument>(plainTextToDocument(''))
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showFolderDialog, setShowFolderDialog] = useState(false)
  const [showDataDialog, setShowDataDialog] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [folderBusy, setFolderBusy] = useState(false)
  const [editorReloadKey, setEditorReloadKey] = useState(0)
  const savingRef = useRef(false)
  const savingPromiseRef = useRef<Promise<boolean> | null>(null)
  const draftRef = useRef({ documentId: null as string | null, hasChanges: false })

  const activeDocument = useMemo(
    () => documents.find((document) => document.id === selectedDocumentId) ?? null,
    [documents, selectedDocumentId],
  )

  const visibleDocuments = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase()
    return documents.filter((document) => {
      if (document.is_archived) return false
      if (filterMode === 'favorites' && !document.is_favorite) return false
      if (filterMode === 'folder' && document.folder_id !== activeFolderId) return false
      if (!query) return true
      const text = document.title + ' ' + documentToPlainText(document.content_json)
      return text.toLocaleLowerCase().includes(query)
    })
  }, [documents, filterMode, activeFolderId, searchQuery])

  const activeFolder = folders.find((folder) => folder.id === activeFolderId) ?? null
  const hasChanges = Boolean(activeDocument && (
    title !== activeDocument.title ||
    JSON.stringify(contentJson) !== JSON.stringify(activeDocument.content_json)
  ))
  draftRef.current = { documentId: selectedDocumentId, hasChanges }

  const refresh = useCallback(async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const [nextFolders, nextDocuments] = await Promise.all([
        listKnowledgeFolders(client),
        listKnowledgeDocuments(client),
      ])
      setFolders(nextFolders)
      setDocuments(nextDocuments)
      setSelectedDocumentId((current) => {
        if (current && nextDocuments.some((document) => document.id === current)) return current
        return nextDocuments[0]?.id ?? null
      })
    } catch (loadError) {
      setError('无法读取知识库：' + getErrorMessage(loadError))
    } finally {
      if (!silent) setLoading(false)
    }
  }, [client])

  useEffect(() => { void refresh() }, [refresh])

  useEffect(() => {
    if (!activeDocument) {
      setTitle('')
      setContentJson(plainTextToDocument(''))
      return
    }
    setTitle(activeDocument.title)
    setContentJson(activeDocument.content_json)
  }, [activeDocument?.id, editorReloadKey])

  const persistDraft = useCallback((): Promise<boolean> => {
    if (savingPromiseRef.current) return savingPromiseRef.current
    if (!activeDocument || !hasChanges) return Promise.resolve(true)
    if (conflict) return Promise.resolve(false)
    if (!title.trim()) {
      setError('笔记标题不能为空。')
      return Promise.resolve(false)
    }

    const task = (async () => {
      savingRef.current = true
      setSaving(true)
      setError('')
      try {
        const updated = await updateKnowledgeDocument(client, userId, activeDocument, {
          title: title.trim(),
          content_json: contentJson,
        })
        if (!updated) {
          setConflict(true)
          setError('检测到同一篇笔记已在其他窗口或设备更新。本地内容已保留，请选择载入云端版本后继续。')
          return false
        }
        setDocuments((current) => current.map((item) => item.id === updated.id ? updated : item))
        setNotice('已自动保存到云端')
        return true
      } catch (saveError) {
        setError('保存失败：' + getErrorMessage(saveError))
        return false
      } finally {
        savingRef.current = false
        setSaving(false)
        savingPromiseRef.current = null
      }
    })()
    savingPromiseRef.current = task
    return task
  }, [activeDocument, client, userId, hasChanges, conflict, title, contentJson])

  useEffect(() => {
    if (!activeDocument || !hasChanges || conflict) return
    const timer = window.setTimeout(() => { void persistDraft() }, 900)
    return () => window.clearTimeout(timer)
  }, [activeDocument?.id, activeDocument?.version, hasChanges, title, contentJson, conflict, persistDraft])

  useEffect(() => {
    const channel = client
      .channel('knowledge-' + userId)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'knowledge_documents',
        filter: 'user_id=eq.' + userId,
      }, (payload) => {
        const row = (payload.eventType === 'DELETE' ? payload.old : payload.new) as { id?: string } | undefined
        if (row?.id && row.id === draftRef.current.documentId && savingRef.current) {
          return
        }
        if (row?.id && row.id === draftRef.current.documentId && draftRef.current.hasChanges) {
          setConflict(true)
          setError('另一设备修改了当前笔记。你的本地草稿仍保留，停止自动保存以避免覆盖。')
          return
        }
        if (row?.id && row.id === draftRef.current.documentId) {
          void refresh(true).then(() => setEditorReloadKey((current) => current + 1))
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
  }, [client, userId, refresh])

  useEffect(() => {
    if (loading) return
    if (!visibleDocuments.some((document) => document.id === selectedDocumentId)) {
      const nextId = visibleDocuments[0]?.id ?? null
      void (async () => {
        const saved = await persistDraft()
        if (saved) setSelectedDocumentId(nextId)
      })()
    }
  }, [visibleDocuments, selectedDocumentId, loading, persistDraft])

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void persistDraft()
      }
    }
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!draftRef.current.hasChanges) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [persistDraft])

  async function selectDocument(documentId: string) {
    if (documentId === selectedDocumentId) return
    const saved = await persistDraft()
    if (saved) setSelectedDocumentId(documentId)
  }

  async function createDocument() {
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    setNotice('')
    try {
      const created = await createKnowledgeDocument(client, userId, filterMode === 'folder' ? activeFolderId : null)
      setDocuments((current) => [created, ...current])
      setFilterMode('all')
      setSelectedDocumentId(created.id)
    } catch (createError) {
      setError('新建笔记失败：' + getErrorMessage(createError))
    }
  }

  async function createFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!folderName.trim()) return
    setFolderBusy(true)
    setError('')
    try {
      const created = await createKnowledgeFolder(client, userId, folderName)
      setFolders((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name, 'zh-CN')))
      setFolderName('')
      setShowFolderDialog(false)
      setFilterMode('folder')
      setActiveFolderId(created.id)
      setNotice('文件夹已创建')
    } catch (folderError) {
      setError('创建文件夹失败：' + getErrorMessage(folderError))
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
    if (!window.confirm('永久删除笔记「' + activeDocument.title + '」及其未保存修改？此操作无法撤销。')) return
    setError('')
    try {
      await removeKnowledgeDocument(client, userId, activeDocument.id)
      const remaining = documents.filter((item) => item.id !== activeDocument.id)
      setDocuments(remaining)
      setSelectedDocumentId(remaining[0]?.id ?? null)
      setNotice('笔记已删除')
    } catch (deleteError) {
      setError('删除笔记失败：' + getErrorMessage(deleteError))
    }
  }

  async function toggleFavorite() {
    if (!activeDocument) return
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    try {
      const latest = documents.find((item) => item.id === activeDocument.id) ?? activeDocument
      const updated = await updateKnowledgeDocument(client, userId, latest, {
        is_favorite: !latest.is_favorite,
      })
      if (!updated) {
        setConflict(true)
        setError('笔记刚刚在其他窗口更新，已暂停保存。请载入云端版本后继续。')
        return
      }
      setDocuments((current) => current.map((item) => item.id === updated.id ? updated : item))
    } catch (favoriteError) {
      setError('更新收藏状态失败：' + getErrorMessage(favoriteError))
    }
  }

  async function moveDocument(folderId: string) {
    if (!activeDocument) return
    const saved = await persistDraft()
    if (!saved) return
    setError('')
    try {
      const latest = documents.find((item) => item.id === activeDocument.id) ?? activeDocument
      const updated = await updateKnowledgeDocument(client, userId, latest, { folder_id: folderId || null })
      if (!updated) {
        setConflict(true)
        setError('笔记刚刚在其他窗口更新，已暂停保存。请载入云端版本后继续。')
        return
      }
      setDocuments((current) => current.map((item) => item.id === updated.id ? updated : item))
      setNotice('文件夹已更新')
    } catch (moveError) {
      setError('移动笔记失败：' + getErrorMessage(moveError))
    }
  }

  async function loadCloudVersion() {
    if (!window.confirm('载入云端版本会放弃当前本地草稿，是否继续？')) return
    await refresh(true)
    setEditorReloadKey((current) => current + 1)
    setConflict(false)
    setError('')
    setNotice('已载入云端最新版本')
  }

  async function signOut() {
    if (draftRef.current.hasChanges) {
      const saved = await persistDraft()
      if (!saved) return
    }
    const { error: signOutError } = await client.auth.signOut()
    if (signOutError) setError('退出登录失败：' + signOutError.message)
  }

  async function goHome() {
    const saved = await persistDraft()
    if (!saved) return
    setFilterMode('all')
    setActiveFolderId(null)
    setSearchQuery('')
    setError('')
    setNotice('已返回全部笔记')
  }

  const pageTitle = filterMode === 'favorites' ? '收藏笔记' : filterMode === 'folder' ? activeFolder?.name ?? '未分类笔记' : '全部笔记'

  return <div className="knowledge-shell">
    <aside className="knowledge-sidebar">
      <a className="knowledge-brand" href="#home" onClick={(event) => { event.preventDefault(); void goHome() }} aria-label="返回知行首页" title="返回知行首页"><span className="brand-mark">知</span><span><b>知行</b><small>PERSONAL KNOWLEDGE</small></span></a>
      <button className="new-note-button" onClick={() => void createDocument()}><Plus size={17}/>新建笔记</button>
      <div className="sidebar-label">知识空间</div>
      <nav className="knowledge-nav" aria-label="知识库导航">
        <button className={filterMode === 'all' ? 'nav-item selected' : 'nav-item'} onClick={() => { setFilterMode('all'); setActiveFolderId(null) }}>
          <BookOpenText size={17}/><span>全部笔记</span><small>{documents.filter((item) => !item.is_archived).length}</small>
        </button>
        <button className={filterMode === 'favorites' ? 'nav-item selected' : 'nav-item'} onClick={() => { setFilterMode('favorites'); setActiveFolderId(null) }}>
          <Star size={17}/><span>我的收藏</span><small>{documents.filter((item) => item.is_favorite && !item.is_archived).length}</small>
        </button>
      </nav>
      <div className="folder-section">
        <div className="folder-section-heading"><span>文件夹</span><button onClick={() => setShowFolderDialog(true)} aria-label="新建文件夹" title="新建文件夹"><FolderPlus size={16}/></button></div>
        {folders.length === 0 ? <p className="folder-empty">还没有文件夹</p> :
          folders.map((folder) => <div className="folder-row" key={folder.id}>
            <button className={filterMode === 'folder' && activeFolderId === folder.id ? 'folder-item selected' : 'folder-item'} onClick={() => { setFilterMode('folder'); setActiveFolderId(folder.id) }}>
              <Folder size={16}/><span>{folder.name}</span>
              <small>{documents.filter((item) => item.folder_id === folder.id && !item.is_archived).length}</small>
            </button>
            <button className="folder-delete" onClick={() => void deleteFolder(folder)} aria-label={'删除文件夹 ' + folder.name} title="删除文件夹"><Trash2 size={13}/></button>
          </div>)}
      </div>
      <div className="sidebar-bottom">
        <div className="cloud-state"><span className="cloud-dot"/><span>实时变更通知已启用</span></div>
        <div className="sidebar-account"><span className="avatar">{(session.user.email ?? '知').slice(0, 1).toUpperCase()}</span><span className="account-email">{session.user.email}</span><button onClick={() => void signOut()} aria-label="退出登录" title="退出登录"><LogOut size={16}/></button></div>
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
        <div className="knowledge-heading">
          <div><p className="eyebrow">YOUR KNOWLEDGE LIBRARY</p><h1>{pageTitle}</h1><p>记录想法，整理经验，让重要的内容随时可寻。</p></div>
          <button className="create-note-action" onClick={() => void createDocument()}><FilePlus2 size={17}/>新建笔记</button>
        </div>

        {error && <div className="knowledge-alert error-alert" role="alert">{error}</div>}
        {notice && !error && <div className="knowledge-alert success-alert"><Check size={15}/>{notice}</div>}
        {conflict && <div className="conflict-banner"><span>当前笔记存在云端新版本，本地草稿已保留。</span><button onClick={() => void loadCloudVersion()}>载入云端版本</button></div>}

        <div className="knowledge-workarea">
          <section className="notes-panel">
            <div className="panel-heading"><div><b>笔记列表</b><span>{visibleDocuments.length} 篇</span></div><ChevronDown size={15}/></div>
            {loading ? <div className="panel-placeholder"><span className="loading-dot"/>正在同步云端内容…</div> :
              visibleDocuments.length === 0 ?
                <div className="notes-empty"><div className="empty-icon"><FileText size={23}/></div><b>{searchQuery ? '没有找到相关笔记' : filterMode === 'favorites' ? '还没有收藏笔记' : '这里还没有笔记'}</b><p>{searchQuery ? '试试其他关键词。' : '新建一篇笔记，开始沉淀你的知识。'}</p>{!searchQuery && <button onClick={() => void createDocument()}><Plus size={15}/>新建第一篇</button>}</div> :
                <div className="notes-list">{visibleDocuments.map((document) => {
                  const preview = documentToPlainText(document.content_json).replace(/\s+/g, ' ').trim()
                  return <button className={selectedDocumentId === document.id ? 'note-item active' : 'note-item'} key={document.id} onClick={() => void selectDocument(document.id)}>
                    <div className="note-item-top"><FileText size={15}/><time>{formatDate(document.updated_at)}</time></div>
                    <b>{document.title || '未命名笔记'}</b><p>{preview || '开始写下你的想法…'}</p>
                    <div className="note-item-bottom">{document.is_favorite && <span className="favorite-mark"><Star size={12} fill="currentColor"/>已收藏</span>}<span>{folders.find((folder) => folder.id === document.folder_id)?.name ?? '未分类'}</span></div>
                  </button>
                })}</div>}
          </section>

          <section className="editor-panel">
            {activeDocument ? <>
              <div className="editor-toolbar">
                <div className="editor-breadcrumb"><FileText size={15}/><span>{folders.find((folder) => folder.id === activeDocument.folder_id)?.name ?? '未分类'}</span></div>
                <div className="editor-actions">
                  <button className={activeDocument.is_favorite ? 'editor-icon-button favorite-active' : 'editor-icon-button'} onClick={() => void toggleFavorite()} aria-label={activeDocument.is_favorite ? '取消收藏' : '收藏笔记'} title={activeDocument.is_favorite ? '取消收藏' : '收藏笔记'}><Star size={17} fill={activeDocument.is_favorite ? 'currentColor' : 'none'}/></button>
                  <button className="editor-icon-button danger-icon" onClick={() => void deleteDocument()} aria-label="删除笔记" title="删除笔记"><Trash2 size={16}/></button>
                </div>
              </div>
              <div className="note-editor">
                <input className="note-title-input" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="无标题笔记" aria-label="笔记标题" maxLength={180}/>
                <div className="note-meta">
                  <label><Folder size={14}/><select value={activeDocument.folder_id ?? ''} onChange={(event) => void moveDocument(event.target.value)} aria-label="选择文件夹"><option value="">未分类</option>{folders.map((folder) => <option value={folder.id} key={folder.id}>{folder.name}</option>)}</select></label>
                  <span><Clock3 size={14}/>更新于 {formatDate(activeDocument.updated_at)}</span>
                  <span>版本 {activeDocument.version}</span>
                </div>
                <div className="editor-format-hint"><span>正文</span><small>自动保存 · Tiptap 富文本</small></div>
                <KnowledgeEditor key={activeDocument.id + ':' + editorReloadKey} documentId={activeDocument.id}
                  content={activeDocument.content_json} onChange={setContentJson}/>
                <div className="editor-footer">
                  <span className={conflict ? 'save-state pending' : 'save-state'}>{saving ? '正在保存到云端…' : conflict ? '存在云端冲突' : hasChanges ? '有修改，稍后自动保存' : '已同步至云端'}</span>
                  <button className="save-note-button" type="button" onClick={() => void persistDraft()} disabled={!hasChanges || saving || conflict}>{saving ? '保存中…' : <><Check size={15}/>立即保存</>}</button>
                </div>
              </div>
            </> : <div className="editor-empty"><div className="empty-orbit"><BookOpenText size={30}/></div><h2>给思考一个安放的地方</h2><p>从一篇笔记开始，逐步构建自己的知识体系。</p><button onClick={() => void createDocument()}><Plus size={16}/>新建笔记</button></div>}
          </section>
        </div>
        <div className="knowledge-footnote"><span><Cloud size={14}/>数据存储在你的 Supabase 个人空间</span><span>Ctrl / ⌘ + S 立即保存 · 自动保存约 0.9 秒后触发</span></div>
      </div>
    </main>

    {showDataDialog && <DataManagementDialog client={client} userId={userId} onClose={() => setShowDataDialog(false)} onRestored={async () => { await refresh(true); setEditorReloadKey((current) => current + 1); setConflict(false); setError(""); }}/>} 

    {showFolderDialog && <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowFolderDialog(false) }}>
      <section className="folder-dialog" role="dialog" aria-modal="true" aria-labelledby="folder-dialog-title">
        <div className="dialog-heading"><div className="dialog-icon"><FolderPlus size={19}/></div><button onClick={() => setShowFolderDialog(false)} aria-label="关闭"><X size={18}/></button></div>
        <h2 id="folder-dialog-title">创建文件夹</h2><p>用文件夹整理不同主题的笔记。</p>
        <form onSubmit={createFolder}>
          <label htmlFor="folder-name">文件夹名称</label>
          <input id="folder-name" autoFocus maxLength={60} value={folderName} onChange={(event) => setFolderName(event.target.value)} placeholder="例如：工作、阅读、灵感" required/>
          <div className="dialog-actions"><button type="button" className="dialog-cancel" onClick={() => setShowFolderDialog(false)}>取消</button><button type="submit" className="dialog-confirm" disabled={folderBusy || !folderName.trim()}>{folderBusy ? '正在创建…' : '创建文件夹'}</button></div>
        </form>
      </section>
    </div>}
  </div>
}
