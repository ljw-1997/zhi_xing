import { useEffect, useState } from 'react'
import { FileText, Trash2 } from 'lucide-react'
import { Node, ResizableNodeView, mergeAttributes } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import type { NodeViewProps } from '@tiptap/react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { getLocalAttachmentBlob } from '../services/localWorkspace'

export type EmbeddedMediaOptions = {
  client: SupabaseClient | null
  userId: string
  getDocumentId: () => string
  localMode?: boolean
}

type MediaViewProps = NodeViewProps & {
  client: SupabaseClient | null
  userId: string
  getDocumentId: () => string
  localMode?: boolean
}

function useMediaUrl(
  client: SupabaseClient | null,
  userId: string,
  documentId: string,
  path: string,
  downloadName?: string,
  localMode = false,
) {
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!path) {
      setUrl('')
      setFailed(true)
      return
    }
    let cancelled = false
    let timer = 0
    let objectUrl = ''
    async function refresh() {
      try {
        let nextUrl: string
        if (localMode && path.startsWith('local:')) {
          const blob = await getLocalAttachmentBlob(path.slice(6))
          if (!blob) throw new Error('本机附件不存在。')
          objectUrl = URL.createObjectURL(blob)
          nextUrl = objectUrl
        } else {
          if (!client) throw new Error('Storage client is unavailable')
          const { createEmbeddedMediaSignedUrl } = await import('../services/attachments')
          nextUrl = await createEmbeddedMediaSignedUrl(client, userId, documentId, path, downloadName)
        }
        if (!cancelled) {
          setUrl(nextUrl)
          setFailed(false)
        } else if (objectUrl) {
          URL.revokeObjectURL(objectUrl)
        }
      } catch {
        if (!cancelled) setFailed(true)
      } finally {
        if (!cancelled && !(localMode && path.startsWith('local:'))) {
          timer = window.setTimeout(() => void refresh(), 45 * 60 * 1000)
        }
      }
    }
    void refresh()
    return () => {
      cancelled = true
      if (timer) window.clearTimeout(timer)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [client, userId, documentId, path, downloadName, localMode])

  return { url, failed }
}

function EmbeddedAttachmentView({ node, deleteNode, selected, client, userId, getDocumentId, localMode = false }: MediaViewProps) {
  const documentId = getDocumentId()
  const path = String(node.attrs.path ?? '')
  const name = String(node.attrs.name ?? '附件')
  const size = Math.max(0, Number(node.attrs.size) || 0)
  const { url, failed } = useMediaUrl(client, userId, documentId, path, name, localMode)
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

/**
 * Uses Tiptap core's ResizableNodeView (the same native resize primitive used
 * by the official Image extension). Storage paths remain in JSON; signed URLs
 * are resolved at runtime and never persisted in the document.
 */
export const EmbeddedImageNode = Node.create<EmbeddedMediaOptions>({
  name: 'embeddedImage',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { client: null, userId: '', getDocumentId: () => '' }
  },

  addAttributes() {
    return {
      path: { default: null, parseHTML: (element: HTMLElement) => readDataPath(element), renderHTML: (attrs) => ({ 'data-storage-path': attrs.path }) },
      name: { default: '图片', parseHTML: (element: HTMLElement) => element.getAttribute('data-file-name') ?? '图片', renderHTML: (attrs) => ({ 'data-file-name': attrs.name }) },
      mimeType: { default: 'image/png', parseHTML: (element: HTMLElement) => element.getAttribute('data-mime-type') ?? 'image/png', renderHTML: (attrs) => ({ 'data-mime-type': attrs.mimeType }) },
      alt: { default: '', parseHTML: (element: HTMLElement) => element.querySelector('img')?.getAttribute('alt') ?? '', renderHTML: () => ({}) },
      width: { default: 100, parseHTML: (element: HTMLElement) => Number(element.getAttribute('data-width') ?? 100), renderHTML: (attrs) => ({ 'data-width': attrs.width }) },
      height: { default: null, parseHTML: (element: HTMLElement) => Number(element.getAttribute('data-image-height')) || null, renderHTML: (attrs) => attrs.height ? { 'data-image-height': attrs.height } : {} },
      nativeResized: { default: false, parseHTML: (element: HTMLElement) => element.getAttribute('data-native-resized') === 'true', renderHTML: (attrs) => attrs.nativeResized ? { 'data-native-resized': 'true' } : {} },
    }
  },

  parseHTML() {
    return [{ tag: 'figure[data-embedded-image]' }]
  },

  renderHTML({ node, HTMLAttributes }) {
    const storedWidth = Number(node.attrs.width)
    const nativeResized = Boolean(node.attrs.nativeResized)
    const width = nativeResized ? storedWidth + 'px' : Math.max(20, Math.min(100, storedWidth || 100)) + '%'
    const height = nativeResized ? Number(node.attrs.height) : 0
    return ['figure', mergeAttributes(HTMLAttributes, {
      'data-embedded-image': 'true',
      style: 'width:' + width + (height > 0 ? ';height:' + height + 'px' : ''),
    }), [
      'img', {
        src: '',
        alt: String(node.attrs.alt ?? node.attrs.name ?? ''),
        style: 'width:100%;height:100%;object-fit:contain',
      },
    ]]
  },

  addNodeView() {
    const { client, userId, getDocumentId, localMode = false } = this.options
    const editor = this.editor

    return ({ node, view, getPos }) => {
      let currentNode = node
      let destroyed = false
      let refreshTimer = 0

      const figure = document.createElement('figure')
      figure.className = 'embedded-image-native'
      figure.contentEditable = 'false'
      figure.draggable = false

      const image = document.createElement('img')
      image.alt = String(node.attrs.alt ?? node.attrs.name ?? '')
      image.draggable = false
      image.loading = 'lazy'
      image.decoding = 'async'
      image.style.width = '100%'
      image.style.height = '100%'
      image.style.objectFit = 'contain'
      figure.append(image)

      const caption = document.createElement('figcaption')
      caption.className = 'embedded-image-native-caption'
      caption.textContent = String(node.attrs.name ?? '图片')
      figure.append(caption)

      const deleteButton = document.createElement('button')
      deleteButton.type = 'button'
      deleteButton.className = 'embedded-image-native-delete'
      deleteButton.title = '删除图片'
      deleteButton.setAttribute('aria-label', '删除图片')
      deleteButton.innerHTML = '<span aria-hidden="true">×</span>'
      deleteButton.addEventListener('mousedown', (event) => event.preventDefault())
      deleteButton.addEventListener('click', (event) => {
        event.preventDefault()
        const position = getPos()
        if (position === undefined) return
        const current = view.state.doc.nodeAt(position)
        if (!current || current.type !== node.type) return
        view.dispatch(view.state.tr.delete(position, position + current.nodeSize))
        view.focus()
      })
      figure.append(deleteButton)

      const applySize = (target: typeof currentNode) => {
        const storedWidth = Number(target.attrs.width)
        const storedHeight = Number(target.attrs.height)
        if (target.attrs.nativeResized && storedWidth > 0 && storedHeight > 0) {
          figure.style.width = storedWidth + 'px'
          figure.style.height = storedHeight + 'px'
        } else {
          const legacyWidth = Math.max(20, Math.min(100, storedWidth || 100))
          figure.style.width = legacyWidth + '%'
          figure.style.height = 'auto'
        }
        image.alt = String(target.attrs.alt ?? target.attrs.name ?? '')
        caption.textContent = String(target.attrs.name ?? '图片')
      }
      applySize(node)

      // Older documents stored width as a percentage from 20–100. The native
      // ResizableNodeView reads width/height as pixels, so normalize legacy
      // percentages only for its initial measurement; the document is changed
      // to pixel dimensions after the first native resize commit.
      const legacyWidth = Number(node.attrs.width)
      const normalizedNode = node.type.create({
        ...node.attrs,
        width: node.attrs.nativeResized && legacyWidth > 0 ? legacyWidth : null,
        height: node.attrs.nativeResized && Number(node.attrs.height) > 0 ? Number(node.attrs.height) : null,
      }, node.content, node.marks)

      const resizeView = new ResizableNodeView({
        element: figure,
        node: normalizedNode,
        editor,
        getPos,
        onResize: (width, height) => {
          figure.style.width = width + 'px'
          figure.style.height = height + 'px'
        },
        onCommit: (width, height) => {
          const position = getPos()
          if (position === undefined) return
          const current = view.state.doc.nodeAt(position)
          if (!current || current.type !== node.type) return
          view.dispatch(view.state.tr.setNodeMarkup(position, undefined, {
            ...current.attrs,
            width: Math.round(width),
            height: Math.round(height),
            nativeResized: true,
          }))
        },
        onUpdate: (updatedNode) => {
          if (updatedNode.type !== node.type) return false
          currentNode = updatedNode
          applySize(updatedNode)
          return true
        },
        options: {
          directions: ['top-left', 'top-right', 'bottom-left', 'bottom-right'],
          min: { width: 80, height: 60 },
          max: { width: 1600, height: 1200 },
          preserveAspectRatio: true,
          className: {
            container: 'embedded-image-resize-container',
            wrapper: 'embedded-image-resize-wrapper',
            handle: 'embedded-image-resize-handle',
            resizing: 'is-resizing',
          },
        },
      })

      let localObjectUrl = ''
      async function refreshImageUrl() {
        try {
          const path = String(currentNode.attrs.path ?? '')
          let imageUrl: string
          if (localMode && path.startsWith('local:')) {
            const blob = await getLocalAttachmentBlob(path.slice(6))
            if (!blob) throw new Error('本机图片不存在。')
            imageUrl = URL.createObjectURL(blob)
            if (localObjectUrl) URL.revokeObjectURL(localObjectUrl)
            localObjectUrl = imageUrl
          } else {
            if (!client) throw new Error('Storage client is unavailable')
            const { createEmbeddedMediaSignedUrl } = await import('../services/attachments')
            imageUrl = await createEmbeddedMediaSignedUrl(client, userId, getDocumentId(), path)
          }
          if (!destroyed) image.src = imageUrl
          else if (localObjectUrl) URL.revokeObjectURL(localObjectUrl)
        } catch {
          if (!destroyed) figure.dataset.mediaUnavailable = 'true'
        } finally {
          if (!destroyed && !(localMode && String(currentNode.attrs.path ?? '').startsWith('local:'))) {
            refreshTimer = window.setTimeout(() => void refreshImageUrl(), 45 * 60 * 1000)
          }
        }
      }
      void refreshImageUrl()

      const originalDestroy = resizeView.destroy.bind(resizeView)
      resizeView.destroy = () => {
        destroyed = true
        if (refreshTimer) window.clearTimeout(refreshTimer)
        if (localObjectUrl) URL.revokeObjectURL(localObjectUrl)
        originalDestroy()
      }

      return resizeView
    }
  },
})

export const EmbeddedAttachmentNode = Node.create<EmbeddedMediaOptions>({
  name: 'embeddedAttachment',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return { client: null, userId: '', getDocumentId: () => '' }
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
    const { client, userId, getDocumentId, localMode = false } = this.options
    return ReactNodeViewRenderer((props: NodeViewProps) =>
      <EmbeddedAttachmentView {...props} client={client} userId={userId} getDocumentId={getDocumentId} localMode={localMode}/>)
  },
})
