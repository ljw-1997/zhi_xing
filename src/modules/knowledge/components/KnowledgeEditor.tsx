import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type ChangeEvent } from 'react'
import { createPortal } from 'react-dom'
import { Editor, Extension, Mark, mergeAttributes } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
  AlignCenter, AlignLeft, AlignRight, Bold, Code2, FilePlus2, Heading1, Heading2, Heading3,
  Highlighter, ImagePlus, Italic, Link2, List, ListOrdered, Minus, Palette, 
  Pilcrow, Quote, Redo2, RemoveFormatting, Rows3, Strikethrough, Underline as UnderlineIcon, Undo2,
} from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { TiptapDocument } from '../types'
import { EmbeddedAttachmentNode, EmbeddedImageNode } from './EmbeddedMedia'

function normalizeHexColor(value: unknown): string | null {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null
}

function isSafeLinkHref(value: unknown): value is string {
  return typeof value === 'string' &&
    /^(https?:\/\/|mailto:)/i.test(value.trim()) &&
    !/[\u0000-\u001F\u007F]/.test(value)
}

type TauriLinkWindow = Window & {
  __TAURI__?: {
    core?: {
      invoke?: (command: string, args?: Record<string, unknown>) => Promise<unknown>
    }
  }
}

function openEditorLink(href: string): void {
  const invoke = (window as TauriLinkWindow).__TAURI__?.core?.invoke
  if (typeof invoke === 'function') {
    void invoke('open_external_url', { url: href.trim() }).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : '请检查链接地址后重试。'
      window.alert('无法打开外部链接：' + message)
    })
    return
  }

  const opened = window.open(href.trim(), '_blank', 'noopener,noreferrer')
  if (!opened) window.alert('浏览器阻止了新标签页，请允许此站点打开外部链接后重试。')
}

const UnderlineMark = Mark.create({
  name: 'underline',
  parseHTML() {
    return [{ tag: 'u' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['u', HTMLAttributes, 0]
  },
})

const HighlightMark = Mark.create({
  name: 'highlight',
  addAttributes() {
    return {
      color: {
        default: '#fff2a8',
        parseHTML: (element: HTMLElement) => normalizeHexColor(element.getAttribute('data-highlight-color')) ?? '#fff2a8',
        renderHTML: (attributes) => {
          const color = normalizeHexColor(attributes.color)
          return color ? { 'data-highlight-color': color, style: 'background-color: ' + color } : {}
        },
      },
    }
  },
  parseHTML() {
    return [{ tag: 'mark[data-highlight-color]' }, { tag: 'mark' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['mark', mergeAttributes(HTMLAttributes, { class: 'tiptap-highlight' }), 0]
  },
})

const TextColorMark = Mark.create({
  name: 'textColor',
  addAttributes() {
    return {
      color: {
        default: null,
        parseHTML: (element: HTMLElement) => normalizeHexColor(element.getAttribute('data-text-color')),
        renderHTML: (attributes) => {
          const color = normalizeHexColor(attributes.color)
          return color ? { 'data-text-color': color, style: 'color: ' + color } : {}
        },
      },
    }
  },
  parseHTML() {
    return [{ tag: 'span[data-text-color]' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['span', HTMLAttributes, 0]
  },
})

const SafeLinkMark = Mark.create({
  name: 'safeLink',
  inclusive: false,
  addAttributes() {
    return {
      href: {
        default: null,
        parseHTML: (element: HTMLElement) => {
          const href = element.getAttribute('href')
          return isSafeLinkHref(href) ? href.trim() : null
        },
      },
    }
  },
  parseHTML() {
    return [{
      tag: 'a[href]',
      getAttrs: (element) => {
        const href = (element as HTMLElement).getAttribute('href')
        return isSafeLinkHref(href) ? null : false
      },
    }]
  },
  renderHTML({ HTMLAttributes }) {
    const href = HTMLAttributes.href
    if (!isSafeLinkHref(href)) return ['span', {}, 0]
    return ['a', mergeAttributes(HTMLAttributes, {
      href: href.trim(),
      target: '_blank',
      rel: 'noopener noreferrer nofollow',
    }), 0]
  },
})

const TextAlignment = Extension.create({
  name: 'textAlignment',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        textAlign: {
          default: null,
          parseHTML: (element: HTMLElement) => {
            const value = element.style.textAlign
            return ['left', 'center', 'right', 'justify'].includes(value) ? value : null
          },
          renderHTML: (attributes) => {
            const value = String(attributes.textAlign ?? '')
            return ['left', 'center', 'right', 'justify'].includes(value)
              ? { style: 'text-align: ' + value }
              : {}
          },
        },
      },
    }]
  },
})

// Keep the former paragraphSpacing attribute readable so existing notes remain compatible.
// New formatting uses lineHeight and applies to every selected paragraph/heading.
const PARAGRAPH_SPACING_VALUES = [0, 8, 12, 18, 24, 32] as const

function normalizeParagraphSpacing(value: unknown): number {
  const numeric = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''))
  return PARAGRAPH_SPACING_VALUES.includes(numeric as typeof PARAGRAPH_SPACING_VALUES[number]) ? numeric : 18
}

const ParagraphSpacing = Extension.create({
  name: 'paragraphSpacing',
  addGlobalAttributes() {
    return [{
      types: ['paragraph'],
      attributes: {
        paragraphSpacing: {
          default: 18,
          parseHTML: (element: HTMLElement) => {
            const dataValue = element.getAttribute('data-paragraph-spacing')
            return normalizeParagraphSpacing(dataValue ?? element.style.marginBottom)
          },
          renderHTML: (attributes) => ({
            'data-paragraph-spacing': String(normalizeParagraphSpacing(attributes.paragraphSpacing)),
          }),
        },
      },
    }]
  },
})

const LINE_HEIGHT_VALUES = [1.2, 1.5, 1.75, 2, 2.5] as const
type LineHeightValue = typeof LINE_HEIGHT_VALUES[number] | null
const LINE_HEIGHT_OPTIONS: Array<{ value: LineHeightValue; label: string; detail: string }> = [
  { value: null, label: '默认', detail: '正文默认' },
  { value: 1.2, label: '紧凑', detail: '1.2' },
  { value: 1.5, label: '适中', detail: '1.5' },
  { value: 1.75, label: '舒适', detail: '1.75' },
  { value: 2, label: '宽松', detail: '2.0' },
  { value: 2.5, label: '加宽', detail: '2.5' },
]

function normalizeLineHeight(value: unknown): LineHeightValue {
  if (value === null || value === undefined || value === '') return null
  const numeric = typeof value === 'number' ? value : Number.parseFloat(String(value))
  return LINE_HEIGHT_VALUES.includes(numeric as typeof LINE_HEIGHT_VALUES[number]) ? numeric as typeof LINE_HEIGHT_VALUES[number] : null
}

const LineHeight = Extension.create({
  name: 'lineHeight',
  addGlobalAttributes() {
    return [{
      types: ['paragraph', 'heading'],
      attributes: {
        lineHeight: {
          default: null,
          parseHTML: (element: HTMLElement) => normalizeLineHeight(element.style.lineHeight),
          renderHTML: (attributes) => {
            const value = normalizeLineHeight(attributes.lineHeight)
            return value === null ? {} : { style: 'line-height: ' + value }
          },
        },
      },
    }]
  },
})

function canSetLineHeight(editor: Editor): boolean {
  const { selection, doc } = editor.state
  const supports = (node: { type: { name: string } }) =>
    node.type.name === 'paragraph' || node.type.name === 'heading'
  if (selection.empty) return supports(selection.$from.parent)
  let found = false
  doc.nodesBetween(selection.from, selection.to, (node) => {
    if (supports(node)) found = true
  })
  return found
}

function setSelectedLineHeight(chain: EditorChain, value: LineHeightValue): void {
  chain.command(({ tr, state }) => {
    const { selection } = state
    const positions: number[] = []
    const supports = (node: { type: { name: string } }) =>
      node.type.name === 'paragraph' || node.type.name === 'heading'

    if (selection.empty) {
      if (supports(selection.$from.parent) && selection.$from.depth > 0) {
        positions.push(selection.$from.before(selection.$from.depth))
      }
    } else {
      state.doc.nodesBetween(selection.from, selection.to, (node, position) => {
        if (supports(node)) positions.push(position)
      })
    }

    for (const position of positions) {
      const node = tr.doc.nodeAt(position)
      if (!node || !supports(node)) continue
      tr.setNodeMarkup(position, undefined, { ...node.attrs, lineHeight: value }, node.marks)
    }
    return positions.length > 0
  })
}

const TEXT_COLORS = ['#334155', '#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#2563eb', '#9333ea']
const HIGHLIGHT_COLORS = ['#fff2a8', '#ffd8d8', '#ffe2c4', '#d9f5d2', '#d8ebff', '#eadcff']

interface KnowledgeEditorProps {
  client: SupabaseClient
  userId: string
  documentId: string
  editorReloadKey: number
  content: TiptapDocument
  mediaUploading: boolean
  onInsertImages: (files: File[], selection: SavedEditorSelection | null, editor: Editor) => void
  onInsertAttachments: (files: File[], selection: SavedEditorSelection | null, editor: Editor) => void
  onChange: (value: TiptapDocument) => void
  onEditorReady: (documentId: string, editor: Editor | null, owner?: Editor) => void
}

type SavedEditorSelection = { from: number; to: number }
type EditorChain = ReturnType<Editor['chain']>

type ToolButtonProps = {
  title: string
  active?: boolean
  disabled?: boolean
  onClick: () => void
  children: ReactNode
}

function ToolButton({ title, active = false, disabled = false, onClick, children }: ToolButtonProps) {
  return <button
    type="button"
    className={active ? 'tool-button active' : 'tool-button'}
    title={title}
    aria-label={title}
    aria-pressed={active}
    disabled={disabled}
    onMouseDown={(event) => event.preventDefault()}
    onClick={onClick}
  >{children}</button>
}


type FloatingMenuPosition = { top: number; left: number }

function getFloatingMenuPosition(anchor: HTMLElement, width: number, height: number): FloatingMenuPosition {
  const rect = anchor.getBoundingClientRect()
  const safeWidth = Math.min(width, window.innerWidth - 16)
  const safeHeight = Math.min(height, window.innerHeight - 16)
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - safeWidth - 8))
  const below = rect.bottom + 8
  const top = below + safeHeight <= window.innerHeight - 8
    ? below
    : Math.max(8, rect.top - safeHeight - 8)
  return { top, left }
}

function ColorMenu({
  kind, active, runCommand,
}: {
  kind: 'textColor' | 'highlight'
  active: boolean
  runCommand: (command: (chain: EditorChain) => void) => void
}) {
  const [open, setOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState<FloatingMenuPosition | null>(null)
  const triggerRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const colors = kind === 'textColor' ? TEXT_COLORS : HIGHLIGHT_COLORS
  const label = kind === 'textColor' ? '字体颜色' : '高亮颜色'
  const Icon = kind === 'textColor' ? Palette : Highlighter

  useEffect(() => {
    if (!open) return
    const dismiss = () => setOpen(false)
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) return
      dismiss()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', dismiss)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [open])

  function toggleMenu() {
    if (open) {
      setOpen(false)
      return
    }
    if (triggerRef.current) setMenuPosition(getFloatingMenuPosition(triggerRef.current, 150, 136))
    setOpen(true)
  }

  return <div className="tool-color-menu" ref={triggerRef}>
    <ToolButton title={label} active={active} onClick={toggleMenu}>
      <Icon size={16}/>
    </ToolButton>
    {open && menuPosition && createPortal(
      <div ref={menuRef} className="tool-color-palette" role="group" aria-label={label}
        style={{ position: 'fixed', top: menuPosition.top, left: menuPosition.left, zIndex: 1200 }}>
        {colors.map((color) => <button key={color} type="button" className="tool-color-swatch"
          style={{ backgroundColor: color }} title={color} aria-label={label + ' ' + color}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            runCommand((chain) => { chain.setMark(kind, { color }) })
            setOpen(false)
          }}/>)}
        <button type="button" className="tool-color-clear" title="清除颜色"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            runCommand((chain) => { chain.unsetMark(kind) })
            setOpen(false)
          }}>清除</button>
      </div>,
      document.body,
    )}
  </div>
}

/**
 * One persistent React host owns the editor surface. Tiptap Core instances
 * are explicitly created and destroyed on document transitions, so the host
 * can contain only one ProseMirror view at a time.
 */
export function KnowledgeEditor({
  client, userId, documentId, editorReloadKey, content, mediaUploading,
  onInsertImages, onInsertAttachments, onChange, onEditorReady,
}: KnowledgeEditorProps) {
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const editorHostRef = useRef<HTMLDivElement>(null)
  const [editor, setEditor] = useState<Editor | null>(null)

  // Keep one React-owned host for the lifetime of this component. The core
  // Editor mounts directly into this empty element instead of swapping
  // EditorContent adapters on each note selection.
  useLayoutEffect(() => {
    const host = editorHostRef.current
    if (!host) return

    // Invariant: one host can contain only one ProseMirror view.
    host.replaceChildren()

    const nextEditor = new Editor({
      element: host,
      extensions: [
        StarterKit,
        UnderlineMark,
        HighlightMark,
        TextColorMark,
        SafeLinkMark,
        TextAlignment,
        ParagraphSpacing,
        LineHeight,
        EmbeddedImageNode.configure({ client, userId, getDocumentId: () => documentId }),
        EmbeddedAttachmentNode.configure({ client, userId, getDocumentId: () => documentId }),
      ],
      content,
      autofocus: false,
      editorProps: {
        attributes: {
          class: 'tiptap-content',
          'aria-label': '笔记正文',
          spellcheck: 'true',
        },
        handleClick: (_view, _position, event) => {
          if (!event.ctrlKey && !event.metaKey) return false
          const target = event.target
          if (!(target instanceof Element)) return false
          const anchor = target.closest('a[href]')
          const href = anchor?.getAttribute('href')
          if (!isSafeLinkHref(href)) return false
          event.preventDefault()
          openEditorLink(href)
          return true
        },
      },
      onUpdate: ({ editor: currentEditor }) => {
        if (currentEditor.isDestroyed) return
        onChangeRef.current(currentEditor.getJSON() as TiptapDocument)
      },
    })

    setEditor(nextEditor)
    onEditorReady(documentId, nextEditor)

    return () => {
      onEditorReady(documentId, null, nextEditor)
      nextEditor.destroy()
      // Clear any residual child after ProseMirror has released its view.
      host.replaceChildren()
    }
  }, [client, userId, documentId, editorReloadKey])

  return <>
    {editor ? <KnowledgeToolbar
      key={documentId + ':toolbar'}
      editor={editor}
      mediaUploading={mediaUploading}
      onInsertImages={(files, selection) => onInsertImages(files, selection, editor)}
      onInsertAttachments={(files, selection) => onInsertAttachments(files, selection, editor)}
    /> : <div className="tiptap-loading">正在准备编辑器…</div>}
    <div ref={editorHostRef} className="tiptap-content-host" data-document-id={documentId}/>
  </>
}

/**
 * The toolbar is mounted inside the document-keyed editor lifecycle.
 * It can only observe and command the editor that owns this note.
 */
export function KnowledgeToolbar({
  editor,
  mediaUploading = false,
  onInsertImages,
  onInsertAttachments,
}: {
  editor: Editor
  mediaUploading?: boolean
  onInsertImages: (files: File[], selection: SavedEditorSelection | null) => void
  onInsertAttachments: (files: File[], selection: SavedEditorSelection | null) => void
}) {
  const imageInputRef = useRef<HTMLInputElement>(null)
  const attachmentInputRef = useRef<HTMLInputElement>(null)
  const savedSelectionRef = useRef<SavedEditorSelection | null>(null)
  const lineHeightTriggerRef = useRef<HTMLDivElement>(null)
  const lineHeightMenuRef = useRef<HTMLDivElement>(null)
  const [lineHeightOpen, setLineHeightOpen] = useState(false)
  const [lineHeightPosition, setLineHeightPosition] = useState<FloatingMenuPosition | null>(null)

  useEffect(() => {
    if (!lineHeightOpen) return
    const dismiss = () => setLineHeightOpen(false)
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (lineHeightTriggerRef.current?.contains(target) || lineHeightMenuRef.current?.contains(target)) return
      dismiss()
    }
    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', dismiss)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
    }
  }, [lineHeightOpen])

  function toggleLineHeight() {
    if (lineHeightOpen) {
      setLineHeightOpen(false)
      return
    }
    if (lineHeightTriggerRef.current) setLineHeightPosition(getFloatingMenuPosition(lineHeightTriggerRef.current, 180, 240))
    setLineHeightOpen(true)
  }

  // Capture ProseMirror's selection before focus moves to a toolbar control,
  // then restore it in the same command chain.
  function rememberSelection() {
    const { from, to } = editor.state.selection
    savedSelectionRef.current = { from, to }
  }

  function runToolbarCommand(command: (chain: EditorChain) => void) {
    const savedSelection = savedSelectionRef.current
    const chain = editor.chain().focus()
    savedSelectionRef.current = null

    if (
      savedSelection &&
      savedSelection.from >= 0 &&
      savedSelection.from <= savedSelection.to &&
      savedSelection.to <= editor.state.doc.content.size
    ) {
      chain.setTextSelection(savedSelection)
    }

    command(chain)
    chain.run()
  }

  const state = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => {
      const blockType = currentEditor.isActive('heading') ? 'heading' : 'paragraph'
      return {
        bold: currentEditor.isActive('bold'),
        italic: currentEditor.isActive('italic'),
        underline: currentEditor.isActive('underline'),
        strike: currentEditor.isActive('strike'),
        highlight: currentEditor.isActive('highlight'),
        textColor: currentEditor.isActive('textColor'),
        link: currentEditor.isActive('safeLink'),
        paragraph: currentEditor.isActive('paragraph'),
        heading1: currentEditor.isActive('heading', { level: 1 }),
        heading2: currentEditor.isActive('heading', { level: 2 }),
        heading3: currentEditor.isActive('heading', { level: 3 }),
        bulletList: currentEditor.isActive('bulletList'),
        orderedList: currentEditor.isActive('orderedList'),
        blockquote: currentEditor.isActive('blockquote'),
        codeBlock: currentEditor.isActive('codeBlock'),
        textAlign: currentEditor.getAttributes(blockType).textAlign ?? 'left',
        lineHeight: normalizeLineHeight(currentEditor.state.selection.$from.parent.attrs.lineHeight),
        canSetLineHeight: canSetLineHeight(currentEditor),
        canUndo: currentEditor.can().undo(),
        canRedo: currentEditor.can().redo(),
      }
    },
  })

  function handleFiles(
    event: ChangeEvent<HTMLInputElement>,
    handler: (files: File[], selection: SavedEditorSelection | null) => void,
  ) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    const selection = savedSelectionRef.current ?? {
      from: editor.state.selection.from,
      to: editor.state.selection.to,
    }
    savedSelectionRef.current = null
    if (files.length) handler(files, selection)
  }

  function setTextAlignment(alignment: 'left' | 'center' | 'right') {
    const blockType = editor.isActive('heading') ? 'heading' : 'paragraph'
    runToolbarCommand((chain) => { chain.updateAttributes(blockType, { textAlign: alignment }) })
  }

  function toggleLink() {
    if (editor.isActive('safeLink')) {
      runToolbarCommand((chain) => { chain.unsetMark('safeLink') })
      return
    }
    const value = window.prompt('输入链接地址（支持 http、https 或 mailto）')
    if (!value) {
      savedSelectionRef.current = null
      return
    }
    if (!isSafeLinkHref(value)) {
      savedSelectionRef.current = null
      window.alert('链接仅支持 http、https 或 mailto 地址。')
      return
    }
    runToolbarCommand((chain) => { chain.setMark('safeLink', { href: value.trim() }) })
  }

  return <div className="tiptap-toolbar" role="toolbar" aria-label="文本格式" data-editor-toolbar="singleton"
    onPointerDownCapture={rememberSelection}
    onMouseDownCapture={rememberSelection}
    onKeyDownCapture={rememberSelection}>
    <ToolButton title="粗体" active={state.bold} onClick={() => runToolbarCommand((chain) => { chain.toggleBold() })}><Bold size={16}/></ToolButton>
    <ToolButton title="斜体" active={state.italic} onClick={() => runToolbarCommand((chain) => { chain.toggleItalic() })}><Italic size={16}/></ToolButton>
    <ToolButton title="下划线" active={state.underline} onClick={() => runToolbarCommand((chain) => { chain.toggleMark('underline') })}><UnderlineIcon size={16}/></ToolButton>
    <ToolButton title="删除线" active={state.strike} onClick={() => runToolbarCommand((chain) => { chain.toggleStrike() })}><Strikethrough size={16}/></ToolButton>
    <ToolButton title={state.link ? '取消链接' : '插入链接'} active={state.link} onClick={toggleLink}><Link2 size={16}/></ToolButton>
    <ColorMenu kind="textColor" active={state.textColor} runCommand={runToolbarCommand}/>
    <ColorMenu kind="highlight" active={state.highlight} runCommand={runToolbarCommand}/>

    <span className="tool-divider" aria-hidden="true"/>
    <ToolButton title="正文段落" active={state.paragraph} onClick={() => runToolbarCommand((chain) => { chain.setParagraph() })}><Pilcrow size={16}/></ToolButton>
    <ToolButton title="一级标题" active={state.heading1} onClick={() => runToolbarCommand((chain) => { chain.toggleHeading({ level: 1 }) })}><Heading1 size={17}/></ToolButton>
    <ToolButton title="二级标题" active={state.heading2} onClick={() => runToolbarCommand((chain) => { chain.toggleHeading({ level: 2 }) })}><Heading2 size={17}/></ToolButton>
    <ToolButton title="三级标题" active={state.heading3} onClick={() => runToolbarCommand((chain) => { chain.toggleHeading({ level: 3 }) })}><Heading3 size={17}/></ToolButton>

    <div className="tool-line-height" ref={lineHeightTriggerRef}>
      <ToolButton title="行间距" active={lineHeightOpen} disabled={!state.canSetLineHeight}
        onClick={toggleLineHeight}><Rows3 size={16}/></ToolButton>
      {lineHeightOpen && lineHeightPosition && createPortal(
        <div ref={lineHeightMenuRef} className="tool-spacing-menu" role="group" aria-label="行间距"
          style={{ position: 'fixed', top: lineHeightPosition.top, left: lineHeightPosition.left, zIndex: 1200 }}>
          {LINE_HEIGHT_OPTIONS.map((option) => <button key={option.value ?? 'default'} type="button"
            className={state.lineHeight === option.value ? 'tool-spacing-option active' : 'tool-spacing-option'}
            aria-pressed={state.lineHeight === option.value}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              runToolbarCommand((chain) => { setSelectedLineHeight(chain, option.value) })
              setLineHeightOpen(false)
            }}>
            <span>{option.label}</span><small>{option.detail}</small>
          </button>)}
        </div>,
        document.body,
      )}
    </div>

    <span className="tool-divider" aria-hidden="true"/>
    <ToolButton title="左对齐" active={state.textAlign === 'left'} onClick={() => setTextAlignment('left')}><AlignLeft size={16}/></ToolButton>
    <ToolButton title="居中对齐" active={state.textAlign === 'center'} onClick={() => setTextAlignment('center')}><AlignCenter size={16}/></ToolButton>
    <ToolButton title="右对齐" active={state.textAlign === 'right'} onClick={() => setTextAlignment('right')}><AlignRight size={16}/></ToolButton>

    <span className="tool-divider" aria-hidden="true"/>
    <ToolButton title="项目符号列表" active={state.bulletList} onClick={() => runToolbarCommand((chain) => { chain.toggleBulletList() })}><List size={17}/></ToolButton>
    <ToolButton title="编号列表" active={state.orderedList} onClick={() => runToolbarCommand((chain) => { chain.toggleOrderedList() })}><ListOrdered size={17}/></ToolButton>
    <ToolButton title="引用" active={state.blockquote} onClick={() => runToolbarCommand((chain) => { chain.toggleBlockquote() })}><Quote size={16}/></ToolButton>
    <ToolButton title="代码块" active={state.codeBlock} onClick={() => runToolbarCommand((chain) => { chain.toggleCodeBlock() })}><Code2 size={16}/></ToolButton>
    <ToolButton title="插入分隔线" onClick={() => runToolbarCommand((chain) => { chain.setHorizontalRule() })}><Minus size={16}/></ToolButton>
    <ToolButton title="清除格式" onClick={() => runToolbarCommand((chain) => { chain.unsetAllMarks().clearNodes() })}><RemoveFormatting size={16}/></ToolButton>

    <span className="tool-divider" aria-hidden="true"/>
    <ToolButton title="插入图片" disabled={mediaUploading} onClick={() => imageInputRef.current?.click()}><ImagePlus size={16}/></ToolButton>
    <ToolButton title="插入附件" disabled={mediaUploading} onClick={() => attachmentInputRef.current?.click()}><FilePlus2 size={16}/></ToolButton>
    <input ref={imageInputRef} className="editor-file-input" type="file" multiple
      accept="image/jpeg,image/png,image/webp,image/gif,image/avif" disabled={mediaUploading}
      onChange={(event) => handleFiles(event, onInsertImages)} aria-label="选择要插入的图片"/>
    <input ref={attachmentInputRef} className="editor-file-input" type="file" multiple
      accept=".jpg,.jpeg,.png,.webp,.gif,.avif,.pdf,.txt,.md,.csv,.docx,.xlsx,.pptx,.zip,application/zip" disabled={mediaUploading}
      onChange={(event) => handleFiles(event, onInsertAttachments)} aria-label="选择要插入的附件"/>
    <span className="tool-spacer"/>
    <ToolButton title="撤销" disabled={!state.canUndo} onClick={() => runToolbarCommand((chain) => { chain.undo() })}><Undo2 size={16}/></ToolButton>
    <ToolButton title="重做" disabled={!state.canRedo} onClick={() => runToolbarCommand((chain) => { chain.redo() })}><Redo2 size={16}/></ToolButton>
  </div>
}
