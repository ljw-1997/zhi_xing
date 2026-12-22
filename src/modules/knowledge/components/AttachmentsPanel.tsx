import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ChevronDown, Download, Eye, File, FileArchive, FileText, Paperclip, RefreshCw, Trash2 } from 'lucide-react'
import {
  listKnowledgeAttachments, removeKnowledgeAttachment,
  type KnowledgeAttachment,
} from '../services/attachments'
import type { TiptapDocument } from '../types'

type Props = {
  client: SupabaseClient
  userId: string
  documentId: string
  content: TiptapDocument
  refreshKey: number
  isOnline: boolean
  onNotify: (message: string, type: 'success' | 'error') => void
  onRemoveEmbeddedMedia: (path: string) => void
}

function formatBytes(value: number): string {
  if (value < 1024) return value + ' B'
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB'
  return (value / (1024 * 1024)).toFixed(1) + ' MB'
}
function formatDate(value: string | null): string {
  if (!value) return ''
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' }).format(date)
}
function displayName(value: string): string { return value }
function isImage(item: KnowledgeAttachment): boolean { return item.contentType.startsWith('image/') }

export function AttachmentsPanel({ client, userId, documentId, content, refreshKey, isOnline, onNotify, onRemoveEmbeddedMedia }: Props) {
  const [attachments, setAttachments] = useState<KnowledgeAttachment[]>([])
  const [loading, setLoading] = useState(true)
  const [busyPath, setBusyPath] = useState<string | null>(null)
  const [expanded, setExpanded] = useState(false)
  const lastRefreshKeyRef = useRef(refreshKey)
  const contentId = useId()
  const contentRef = useRef(content)
  contentRef.current = content

  const refresh = useCallback(async () => {
    setLoading(true)
    try { setAttachments(await listKnowledgeAttachments(client, userId, documentId, contentRef.current)) }
    catch (loadError) { onNotify(loadError instanceof Error ? loadError.message : '附件列表读取失败。', 'error') }
    finally { setLoading(false) }
  }, [client, userId, documentId, onNotify])

  useEffect(() => {
    if (lastRefreshKeyRef.current !== refreshKey) setExpanded(true)
    lastRefreshKeyRef.current = refreshKey
    setAttachments([])
    void refresh()
  }, [refresh, refreshKey])

  async function deleteAttachment(item: KnowledgeAttachment) {
    const name = displayName(item.name)
    const confirmMessage = item.isEmbeddedMedia
      ? '从正文移除「' + name + '」？正文保存成功后，云端文件也会被清理。'
      : '永久删除附件「' + name + '」？此操作无法撤销。'
    if (!window.confirm(confirmMessage)) return
    setBusyPath(item.path)
    try {
      if (item.isEmbeddedMedia) {
        onRemoveEmbeddedMedia(item.path)
        setAttachments((current) => current.filter((entry) => entry.path !== item.path))
        onNotify('已从正文移除，云端文件将在正文保存后清理。', 'success')
      } else {
        await removeKnowledgeAttachment(client, userId, documentId, item.path)
        setAttachments((current) => current.filter((entry) => entry.path !== item.path))
        onNotify('附件已删除。', 'success')
      }
    } catch (removeError) { onNotify(removeError instanceof Error ? removeError.message : '附件删除失败。', 'error') }
    finally { setBusyPath(null) }
  }

  return <section className="attachments-panel" aria-labelledby="attachments-heading">
    <div className="attachments-heading">
      <div className="attachments-title">
        <button type="button" className="attachments-toggle" onClick={() => setExpanded((current) => !current)}
          aria-expanded={expanded} aria-controls={contentId} aria-label={expanded ? '折叠附件区域' : '展开附件区域'}>
          <ChevronDown size={14} className={expanded ? 'attachment-chevron expanded' : 'attachment-chevron'}/>
          <b id="attachments-heading"><Paperclip size={14}/>附件</b>
        </button>
        <span>{attachments.length} 个文件</span>
      </div>
      <div className="attachments-tools">
        <button type="button" className="attachment-refresh" onClick={() => void refresh()} disabled={loading || !isOnline} aria-label="刷新附件列表" title="刷新附件列表"><RefreshCw size={14}/></button>
      </div>
    </div>
    <div id={contentId} className="attachments-content" hidden={!expanded}>
      <p className="attachments-hint">编辑工具栏插入的附件会列在这里；正文中的图片仅显示在正文区域。列表中的删除按钮可移除普通附件，或将正文附件从正文移除并在保存后清理云端文件。</p>
      {loading ? <div className="attachments-empty">正在读取附件…</div> : attachments.length === 0
        ? <div className="attachments-empty">这篇笔记还没有附件。</div>
        : <div className="attachments-list">
          {attachments.map((item) => <div className="attachment-item" key={item.path}>
            <div className="attachment-preview">
              {isImage(item)
                ? <a href={item.previewUrl} target="_blank" rel="noreferrer" aria-label={'预览 ' + displayName(item.name)}><img src={item.previewUrl} alt={displayName(item.name)} loading="lazy"/></a>
                : item.contentType === 'application/pdf' ? <FileText size={20}/> : item.contentType === 'application/zip' ? <FileArchive size={20}/> : <File size={20}/>}
            </div>
            <div className="attachment-details"><b title={displayName(item.name)}>{displayName(item.name)}</b>
              <small>{formatBytes(item.size)}{formatDate(item.createdAt) ? ' · ' + formatDate(item.createdAt) : ''}</small></div>
            {(item.contentType === 'application/pdf' || item.contentType.startsWith('text/')) && <a className="attachment-open" href={item.previewUrl} target="_blank" rel="noreferrer"
              aria-label={'预览 ' + displayName(item.name)} title="预览附件"><Eye size={15}/></a>}
            <a className="attachment-download" href={item.downloadUrl} target="_blank" rel="noreferrer"
              aria-label={'下载 ' + displayName(item.name)} title="下载附件"><Download size={15}/></a>
            {(item.canDelete || item.isEmbeddedMedia)
              ? <button className="attachment-delete" type="button" onClick={() => void deleteAttachment(item)}
                  disabled={busyPath === item.path || !isOnline} aria-label={'删除附件 ' + displayName(item.name)} title={item.isEmbeddedMedia ? '从正文移除并清理云端文件' : '删除附件'}><Trash2 size={14}/></button>
              : null}
          </div>)}
        </div>}
    </div>
    {!isOnline && <div className="attachments-offline">离线状态下只能查看已加载附件，刷新与删除需要联网。</div>}
  </section>
}
