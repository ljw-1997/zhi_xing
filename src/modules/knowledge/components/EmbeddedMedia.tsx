import { useEffect, useState } from 'react'
import { FileText, Image as ImageIcon, Trash2 } from 'lucide-react'
import { Node, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import type { NodeViewProps } from '@tiptap/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { createEmbeddedMediaSignedUrl } from '../services/attachments'

export type EmbeddedMediaOptions = {
  client: SupabaseClient | null
  userId: string
  documentId: string
}

type MediaViewProps = NodeViewProps & {
  client: SupabaseClient | null
  userId: string
  documentId: string
}

function useMediaUrl(client: SupabaseClient | null, userId: string, documentId: string, path: string, downloadName?: string) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!client || !path) {
      setUrl('')
      setFailed(true)
      return
    }
    let cancelled = false
    let timer = 0
    async function refresh() {
      try {
        const nextUrl = await createEmbeddedMediaSignedUrl(client!, userId, documentId, path, downloadName)
        if (!cancelled) {
          setUrl(nextUrl)
          setFailed(false)
        }
      } catch {
        if (!cancelled) setFailed(true)
      } finally {
        if (!cancelled) timer = window.setTimeout(() => void refresh(), 45 * 60 * 1000)
      }
    }
    void refresh()
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
    }
  }, [client, userId, documentId, path, downloadName])

  return { url, failed }
}

function EmbeddedImageView({ node, updateAttributes, deleteNode, selected, client, userId, documentId }: MediaViewProps) {
  const path = String(node.attrs.path ?? '')
  const name = String(node.attrs.name ?? '图片')
  const alt = String(node.attrs.alt ?? name)
  const width = Math.max(20, Math.min(100, Number(node.attrs.width) || 100))
  const { url, failed } = useMediaUrl(client, userId, documentId, path)

  return <NodeViewWrapper as="figure" className={selected ? 'embedded-image-node selected' : 'embedded-image-node'} contentEditable={false}>
    <div className="embedded-image-frame">
      {url
        ? <img src={url} alt={alt} style={{ width: width + '%' }} draggable={false}/>
        : <div className="embedded-media-unavailable"><ImageIcon size={22}/><span>{failed ? '图片暂时无法读取' : '正在加载图片…'}</span></div>}
    </div>
    <div className="embedded-media-controls">
      <label className="embedded-image-size">
        <span>宽度</span>
        <input type="range" min="20" max="100" step="5" value={width}
          onChange={(event) => updateAttributes({ width: Number(event.currentTarget.value) })}
          aria-label="图片宽度"/>
        <output>{width}%</output>
      </label>
      {[50, 75, 100].map((value) => <button key={value} type="button"
        className={width === value ? 'embedded-size-preset active' : 'embedded-size-preset'}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => updateAttributes({ width: value })}>{value}%</button>)}
      <button type="button" className="embedded-media-delete" title="删除图片"
        aria-label="删除图片" onMouseDown={(event) => event.preventDefault()}
        onClick={deleteNode}><Trash2 size={14}/></button>
    </div>
    <figcaption>{name}</figcaption>
  </NodeViewWrapper>
}

function EmbeddedAttachmentView({ node, deleteNode, selected, client, userId, documentId }: MediaViewProps) {
  const path = String(node.attrs.path ?? '')
  const name = String(node.attrs.name ?? '附件')
  const size = Math.max(0, Number(node.attrs.size) || 0)
  const { url, failed } = useMediaUrl(client, userId, documentId, path, name)
  const sizeLabel = size >= 1024 * 1024
    ? (size / (1024 * 1024)).toFixed(1) + ' MB'
    : size >= 1024 ? (size / 1024).toFixed(1) + ' KB' : size + ' B'

  return <NodeViewWrapper as="div" className={selected ? 'embedded-attachment-node selected' : 'embedded-attachment-node'} contentEditable={false}>
    <div className="embedded-attachment-icon"><FileText size={19}/></div>
    <div className="embedded-attachment-details">
      <b title={name}>{name}</b>
      <small>{sizeLabel}</small>
    </div>
    {url
      ? <a href={url} target="_blank" rel="noopener noreferrer" className="embedded-attachment-download">下载</a>
      : <span className="embedded-attachment-unavailable">{failed ? '暂不可用' : '加载中…'}</span>}
    <button type="button" className="embedded-media-delete" title="从正文移除附件"
      aria-label="从正文移除附件" onMouseDown={(event) => event.preventDefault()}
      onClick={deleteNode}><Trash2 size={14}/></button>
  </NodeViewWrapper>
}

function readDataPath(element: HTMLElement) {
  return element.getAttribute('data-storage-path') ?? ''
}

export const EmbeddedImageNode = Node.create<EmbeddedMediaOptions>({
  name: 'embeddedImage',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { client: null, userId: '', documentId: '' }
  },

  addAttributes() {
    return {
      path: { default: null, parseHTML: (element: HTMLElement) => readDataPath(element), renderHTML: (attrs) => ({ 'data-storage-path': attrs.path }) },
      name: { default: '图片', parseHTML: (element: HTMLElement) => element.getAttribute('data-file-name') ?? '图片', renderHTML: (attrs) => ({ 'data-file-name': attrs.name }) },
      mimeType: { default: 'image/png', parseHTML: (element: HTMLElement) => element.getAttribute('data-mime-type') ?? 'image/png', renderHTML: (attrs) => ({ 'data-mime-type': attrs.mimeType }) },
      alt: { default: '', parseHTML: (element: HTMLElement) => element.querySelector('img')?.getAttribute('alt') ?? '', renderHTML: () => ({}) },
      width: { default: 100, parseHTML: (element: HTMLElement) => Number(element.getAttribute('data-width') ?? 100), renderHTML: (attrs) => ({ 'data-width': attrs.width }) },
    }
  },

  parseHTML() {
    return [{ tag: 'figure[data-embedded-image]' }]
  },

  renderHTML({ node, HTMLAttributes }) {
    const width = Math.max(20, Math.min(100, Number(node.attrs.width) || 100))
    return ['figure', mergeAttributes(HTMLAttributes, { 'data-embedded-image': 'true' }), [
      'img', { src: '', alt: String(node.attrs.alt ?? node.attrs.name ?? ''), style: 'width:' + width + '%' },
    ]]
  },

  addNodeView() {
    const { client, userId, documentId } = this.options
    return ReactNodeViewRenderer((props: NodeViewProps) =>
      <EmbeddedImageView {...props} client={client} userId={userId} documentId={documentId}/>)
  },
})

export const EmbeddedAttachmentNode = Node.create<EmbeddedMediaOptions>({
  name: 'embeddedAttachment',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { client: null, userId: '', documentId: '' }
  },

  addAttributes() {
    return {
      path: { default: null, parseHTML: (element: HTMLElement) => readDataPath(element), renderHTML: (attrs) => ({ 'data-storage-path': attrs.path }) },
      name: { default: '附件', parseHTML: (element: HTMLElement) => element.getAttribute('data-file-name') ?? '附件', renderHTML: (attrs) => ({ 'data-file-name': attrs.name }) },
      mimeType: { default: 'application/octet-stream', parseHTML: (element: HTMLElement) => element.getAttribute('data-mime-type') ?? 'application/octet-stream', renderHTML: (attrs) => ({ 'data-mime-type': attrs.mimeType }) },
      size: { default: 0, parseHTML: (element: HTMLElement) => Number(element.getAttribute('data-file-size') ?? 0), renderHTML: (attrs) => ({ 'data-file-size': attrs.size }) },
    }
  },

  parseHTML() {
    return [{ tag: 'div[data-embedded-attachment]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-embedded-attachment': 'true' }), ['span', {}, String(HTMLAttributes['data-file-name'] ?? '附件')]]
  },

  addNodeView() {
    const { client, userId, documentId } = this.options
    return ReactNodeViewRenderer((props: NodeViewProps) =>
      <EmbeddedAttachmentView {...props} client={client} userId={userId} documentId={documentId}/>)
  },
})
