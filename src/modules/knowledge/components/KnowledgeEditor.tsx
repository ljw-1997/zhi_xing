import { useEffect, useMemo, useRef, useState, type ReactNode, type ChangeEvent } from 'react'
import { Extension, Mark, mergeAttributes } from '@tiptap/core'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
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

const ItalicMark = Mark.create({
  name: 'italic',
  parseHTML() {
    return [{ tag: 'em' }, { tag: 'i' }]
  },
  renderHTML({ HTMLAttributes }) {
    return ['em', HTMLAttributes, 0]
  },
})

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
  content: TiptapDocument
  onChange: (value: TiptapDocument) => void
  onEditorReady: (documentId: string, editor: Editor | null) => void
}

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

function ColorMenu({ editor, kind, active }: { editor: Editor; kind: 'textColor' | 'highlight'; active: boolean }) {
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
          editor.chain().focus().setMark(kind, { color }).run()
          setOpen(false)
        }}/>)}
      <button type="button" className="tool-color-clear" title="清除颜色"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          editor.chain().focus().unsetMark(kind).run()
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
export function KnowledgeEditor({ client, userId, documentId, content, onChange, onEditorReady }: KnowledgeEditorProps) {
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const extensions = useMemo(() => [
    StarterKit.configure({ italic: false }),
    ItalicMark,
    UnderlineMark,
    HighlightMark,
    TextColorMark,
    SafeLinkMark,
    TextAlignment,
    EmbeddedImageNode.configure({ client, userId, documentId }),
    EmbeddedAttachmentNode.configure({ client, userId, documentId }),
  ], [client, userId, documentId])

  const editor = useEditor({
    extensions,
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
      const nextContent = currentEditor.getJSON() as TiptapDocument
      queueMicrotask(() => onChangeRef.current(nextContent))
    },
  }, [])

  useEffect(() => {
    if (!editor) return
    onEditorReady(documentId, editor)
    return () => onEditorReady(documentId, null)
  }, [documentId, editor, onEditorReady])

  return <div className="tiptap-editor">
    {editor ? <EditorContent editor={editor}/> : <div className="tiptap-loading">正在准备编辑器…</div>}
  </div>
}

/**
 * A single toolbar lives in KnowledgeWorkspace, outside the editor view.
 * useEditorState subscribes to selection/transaction changes without creating
 * another editor or another toolbar DOM tree.
 */
export function KnowledgeToolbar({
  editor,
  mediaUploading = false,
  onInsertImages,
  onInsertAttachments,
}: {
  editor: Editor
  mediaUploading?: boolean
  onInsertImages: (files: File[]) => void
  onInsertAttachments: (files: File[]) => void
}) {
  const imageInputRef = useRef<HTMLInputElement>(null)
  const attachmentInputRef = useRef<HTMLInputElement>(null)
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

  function handleFiles(event: ChangeEvent<HTMLInputElement>, handler: (files: File[]) => void) {
    const files = Array.from(event.currentTarget.files ?? [])
    event.currentTarget.value = ''
    if (files.length) handler(files)
  }

  function setTextAlignment(alignment: 'left' | 'center' | 'right') {
    const blockType = editor.isActive('heading') ? 'heading' : 'paragraph'
    editor.chain().focus().updateAttributes(blockType, { textAlign: alignment }).run()
  }

  function toggleLink() {
    if (editor.isActive('safeLink')) {
      editor.chain().focus().unsetMark('safeLink').run()
      return
    }
    const value = window.prompt('输入链接地址（支持 http、https 或 mailto）')
    if (!value) return
    if (!isSafeLinkHref(value)) {
      window.alert('链接仅支持 http、https 或 mailto 地址。')
      return
    }
    editor.chain().focus().setMark('safeLink', { href: value.trim() }).run()
  }

  return <div className="tiptap-toolbar" role="toolbar" aria-label="文本格式" data-editor-toolbar="singleton">
    <ToolButton title="粗体" active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={16}/></ToolButton>
    <ToolButton title="斜体" active={state.italic} onClick={() => editor.chain().focus().toggleMark('italic').run()}><Italic size={16}/></ToolButton>
    <ToolButton title="下划线" active={state.underline} onClick={() => editor.chain().focus().toggleMark('underline').run()}><UnderlineIcon size={16}/></ToolButton>
    <ToolButton title="删除线" active={state.strike} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough size={16}/></ToolButton>
    <ToolButton title={state.link ? '取消链接' : '插入链接'} active={state.link} onClick={toggleLink}><Link2 size={16}/></ToolButton>
    <ColorMenu editor={editor} kind="textColor" active={state.textColor}/>
    <ColorMenu editor={editor} kind="highlight" active={state.highlight}/>

    <span className="tool-divider" aria-hidden="true"/>
    <ToolButton title="正文段落" active={state.paragraph} onClick={() => editor.chain().focus().setParagraph().run()}><Pilcrow size={16}/></ToolButton>
    <ToolButton title="一级标题" active={state.heading1} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}><Heading1 size={17}/></ToolButton>
    <ToolButton title="二级标题" active={state.heading2} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 size={17}/></ToolButton>
    <ToolButton title="三级标题" active={state.heading3} onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}><Heading3 size={17}/></ToolButton>

    <span className="tool-divider" aria-hidden="true"/>
    <ToolButton title="左对齐" active={state.textAlign === 'left'} onClick={() => setTextAlignment('left')}><AlignLeft size={16}/></ToolButton>
    <ToolButton title="居中对齐" active={state.textAlign === 'center'} onClick={() => setTextAlignment('center')}><AlignCenter size={16}/></ToolButton>
    <ToolButton title="右对齐" active={state.textAlign === 'right'} onClick={() => setTextAlignment('right')}><AlignRight size={16}/></ToolButton>

    <span className="tool-divider" aria-hidden="true"/>
    <ToolButton title="项目符号列表" active={state.bulletList} onClick={() => editor.chain().focus().toggleBulletList().run()}><List size={17}/></ToolButton>
    <ToolButton title="编号列表" active={state.orderedList} onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered size={17}/></ToolButton>
    <ToolButton title="引用" active={state.blockquote} onClick={() => editor.chain().focus().toggleBlockquote().run()}><Quote size={16}/></ToolButton>
    <ToolButton title="代码块" active={state.codeBlock} onClick={() => editor.chain().focus().toggleCodeBlock().run()}><Code2 size={16}/></ToolButton>
    <ToolButton title="插入分隔线" onClick={() => editor.chain().focus().setHorizontalRule().run()}><Minus size={16}/></ToolButton>
    <ToolButton title="清除格式" onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}><RemoveFormatting size={16}/></ToolButton>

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
    <ToolButton title="撤销" disabled={!state.canUndo} onClick={() => editor.chain().focus().undo().run()}><Undo2 size={16}/></ToolButton>
    <ToolButton title="重做" disabled={!state.canRedo} onClick={() => editor.chain().focus().redo().run()}><Redo2 size={16}/></ToolButton>
  </div>
}
