import { useCallback, useEffect, useId, useState, type ChangeEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ChevronDown, Download, Eye, File, FileText, Paperclip, RefreshCw, Trash2, Upload } from 'lucide-react'
import {
  listKnowledgeAttachments, removeKnowledgeAttachment, uploadKnowledgeAttachment,
  type KnowledgeAttachment,
} from '../services/attachments'

type Props = { client: SupabaseClient; userId: string; documentId: string; isOnline: boolean }
const ACCEPT = '.jpg,.jpeg,.png,.webp,.gif,.avif,.pdf,.txt,.md,.csv,.docx,.xlsx,.pptx'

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
function displayName(value: string): string { return value.replace(/^\d+-[0-9a-f-]+-/i, '') }
function isImage(item: KnowledgeAttachment): boolean { return item.contentType.startsWith('image/') }

export function AttachmentsPanel({ client, userId, documentId, isOnline }: Props) {
  const [attachments, setAttachments] = useState<KnowledgeAttachment[]>([])
  const [loading, setLoading] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState('')
  const [busyPath, setBusyPath] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [expanded, setExpanded] = useState(false)
  const contentId = useId()

  const refresh = useCallback(async () => {
    setLoading(true)
    setError('')
    try { setAttachments(await listKnowledgeAttachments(client, userId, documentId)) }
    catch (loadError) { setError(loadError instanceof Error ? loadError.message : '附件列表读取失败。') }
    finally { setLoading(false) }
  }, [client, userId, documentId])

  useEffect(() => {
    setAttachments([])
    setNotice('')
    void refresh()
  }, [refresh])

  async function handleFilesChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (!files.length) return
    if (!isOnline) { setError('当前离线，不能上传附件；请联网后重试。'); return }

    setExpanded(true)
    setUploading(true)
    setError('')
    setNotice('')
    let uploaded = 0
    const failures: string[] = []
    for (const [index, file] of files.entries()) {
      setUploadProgress('正在上传 ' + (index + 1) + ' / ' + files.length)
      try { await uploadKnowledgeAttachment(client, userId, documentId, file); uploaded += 1 }
      catch (uploadError) {
        failures.push(file.name + '：' + (uploadError instanceof Error ? uploadError.message : '上传失败'))
      }
    }
    await refresh()
    setUploading(false)
    setUploadProgress('')
    if (uploaded > 0) setNotice('已上传 ' + uploaded + ' 个附件。')
    if (failures.length > 0) setError(failures.join('；'))
  }

  async function deleteAttachment(item: KnowledgeAttachment) {
    const name = displayName(item.name)
    if (!window.confirm('永久删除附件「' + name + '」？此操作无法撤销。')) return
    setBusyPath(item.path)
    setError('')
    setNotice('')
    try {
      await removeKnowledgeAttachment(client, userId, documentId, item.path)
      setAttachments((current) => current.filter((entry) => entry.path !== item.path))
      setNotice('附件已删除。')
    } catch (removeError) { setError(removeError instanceof Error ? removeError.message : '附件删除失败。') }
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
        <button type="button" className="attachment-refresh" onClick={() => void refresh()} disabled={loading || uploading || !isOnline} aria-label="刷新附件列表" title="刷新附件列表"><RefreshCw size={14}/></button>
        <label className={uploading || !isOnline ? 'attachment-upload disabled' : 'attachment-upload'}>
          <Upload size={14}/>{uploading ? '上传中…' : '添加附件'}
          <input type="file" multiple accept={ACCEPT} disabled={uploading || !isOnline}
            onChange={(event) => void handleFilesChange(event)} aria-label="选择要上传的附件"/>
        </label>
      </div>
    </div>
    {error && <div className="attachment-message attachment-error" role="alert">{error}</div>}
    {notice && !error && <div className="attachment-message" role="status" aria-live="polite">{notice}</div>}
    <div id={contentId} className="attachments-content" hidden={!expanded}>
      <p className="attachments-hint">支持图片、PDF、TXT、Markdown、CSV、DOCX、XLSX、PPTX；单个文件最多 20 MB。文件仅对当前账号开放。</p>
      {uploadProgress && <div className="attachment-status" role="status" aria-live="polite">{uploadProgress}</div>}
      {loading ? <div className="attachments-empty">正在读取附件…</div> : attachments.length === 0
        ? <div className="attachments-empty">这篇笔记还没有附件。</div>
        : <div className="attachments-list">
          {attachments.map((item) => <div className="attachment-item" key={item.path}>
            <div className="attachment-preview">
              {isImage(item)
                ? <a href={item.previewUrl} target="_blank" rel="noreferrer" aria-label={'预览 ' + displayName(item.name)}><img src={item.previewUrl} alt={displayName(item.name)} loading="lazy"/></a>
                : item.contentType === 'application/pdf' ? <FileText size={20}/> : <File size={20}/>}
            </div>
            <div className="attachment-details"><b title={displayName(item.name)}>{displayName(item.name)}</b>
              <small>{formatBytes(item.size)}{formatDate(item.createdAt) ? ' · ' + formatDate(item.createdAt) : ''}</small></div>
            {(item.contentType === 'application/pdf' || item.contentType.startsWith('text/')) && <a className="attachment-open" href={item.previewUrl} target="_blank" rel="noreferrer"
              aria-label={'预览 ' + displayName(item.name)} title="预览附件"><Eye size={15}/></a>}
            <a className="attachment-download" href={item.downloadUrl} target="_blank" rel="noreferrer"
              aria-label={'下载 ' + displayName(item.name)} title="下载附件"><Download size={15}/></a>
            <button className="attachment-delete" type="button" onClick={() => void deleteAttachment(item)}
              disabled={busyPath === item.path || uploading || !isOnline} aria-label={'删除附件 ' + displayName(item.name)} title="删除附件"><Trash2 size={14}/></button>
          </div>)}
        </div>}
    </div>
    {!isOnline && <div className="attachments-offline">离线状态下只能查看已加载附件，上传与删除需要联网。</div>}
  </section>
}
