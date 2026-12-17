import { useLayoutEffect, useRef, useState, type ReactNode, type ChangeEvent } from 'react'
import { Editor, Extension, Mark, mergeAttributes } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
  AlignCenter, AlignLeft, AlignRight, Bold, Code2, FilePlus2, Heading1, Heading2, Heading3,
  Highlighter, ImagePlus, Italic, Link2, List, ListOrdered, Minus, Palette, 
  Pilcrow, Quote, Redo2, RemoveFormatting, Strikethrough, Underline as UnderlineIcon, Undo2,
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

function ColorMenu({
  kind, active, runCommand,
}: {
  kind: 'textColor' | 'highlight'
  active: boolean
  runCommand: (command: (chain: EditorChain) => void) => void
}) {
  const [open, setOpen] = useState(false)
  const colors = kind === 'textColor' ? TEXT_COLORS : HIGHLIGHT_COLORS
  const label = kind === 'textColor' ? '字体颜色' : '高亮颜色'
  const Icon = kind === 'textColor' ? Palette : Highlighter

  return <div className="tool-color-menu">
    <ToolButton title={label} active={active} onClick={() => setOpen((value) => !value)}>
      <Icon size={16}/>
    </ToolButton>
    {open && <div className="tool-color-palette" role="group" aria-label={label}>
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
    </div>}
  </div>
}

/**
 * The Tiptap React adapter owns the ProseMirror view lifecycle.
 * React renders exactly one EditorContent host; no imperative DOM mounting.
 * The parent key is the lifecycle boundary for document switches/restores.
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

  return <div className="tiptap-editor" data-document-id={documentId}>
    {editor ? <KnowledgeToolbar
      key={documentId + ':toolbar'}
      editor={editor}
      mediaUploading={mediaUploading}
      onInsertImages={(files, selection) => onInsertImages(files, selection, editor)}
      onInsertAttachments={(files, selection) => onInsertAttachments(files, selection, editor)}
    /> : <div className="tiptap-loading">正在准备编辑器…</div>}
    <div ref={editorHostRef} className="tiptap-content-host"/>
  </div>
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
      accept=".jpg,.jpeg,.png,.webp,.gif,.avif,.pdf,.txt,.md,.csv,.docx,.xlsx,.pptx" disabled={mediaUploading}
      onChange={(event) => handleFiles(event, onInsertAttachments)} aria-label="选择要插入的附件"/>
    <span className="tool-spacer"/>
    <ToolButton title="撤销" disabled={!state.canUndo} onClick={() => runToolbarCommand((chain) => { chain.undo() })}><Undo2 size={16}/></ToolButton>
    <ToolButton title="重做" disabled={!state.canRedo} onClick={() => runToolbarCommand((chain) => { chain.redo() })}><Redo2 size={16}/></ToolButton>
  </div>
}
