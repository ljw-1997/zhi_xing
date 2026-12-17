import { useEffect, useRef } from 'react'
import { EditorContent, useEditor, useEditorState } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import {
  Bold, Code2, Heading1, Heading2, Italic, List, ListOrdered, Redo2,
  Strikethrough, Undo2,
} from 'lucide-react'
import type { TiptapDocument } from '../types'

const KNOWLEDGE_EDITOR_EXTENSIONS = [StarterKit]

interface KnowledgeEditorProps {
  documentId: string
  content: TiptapDocument
  onChange: (value: TiptapDocument) => void
  onEditorReady: (documentId: string, editor: Editor | null) => void
}

/**
 * The Tiptap React adapter owns the ProseMirror view lifecycle.
 * React renders exactly one EditorContent host; no imperative DOM mounting.
 * The parent key is the lifecycle boundary for document switches/restores.
 */
export function KnowledgeEditor({ documentId, content, onChange, onEditorReady }: KnowledgeEditorProps) {
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const editor = useEditor({
    extensions: KNOWLEDGE_EDITOR_EXTENSIONS,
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
export function KnowledgeToolbar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: currentEditor }) => ({
      bold: currentEditor.isActive('bold'),
      italic: currentEditor.isActive('italic'),
      strike: currentEditor.isActive('strike'),
      heading1: currentEditor.isActive('heading', { level: 1 }),
      heading2: currentEditor.isActive('heading', { level: 2 }),
      bulletList: currentEditor.isActive('bulletList'),
      orderedList: currentEditor.isActive('orderedList'),
      codeBlock: currentEditor.isActive('codeBlock'),
      canUndo: currentEditor.can().undo(),
      canRedo: currentEditor.can().redo(),
    }),
  })

  return <div className="tiptap-toolbar" role="toolbar" aria-label="文本格式" data-editor-toolbar="singleton">
    <button type="button" className={state.bold ? 'tool-button active' : 'tool-button'} title="粗体" aria-label="粗体"
      onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={16}/></button>
    <button type="button" className={state.italic ? 'tool-button active' : 'tool-button'} title="斜体" aria-label="斜体"
      onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic size={16}/></button>
    <button type="button" className={state.strike ? 'tool-button active' : 'tool-button'} title="删除线" aria-label="删除线"
      onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough size={16}/></button>
    <span className="tool-divider" aria-hidden="true"/>
    <button type="button" className={state.heading1 ? 'tool-button active' : 'tool-button'} title="一级标题" aria-label="一级标题"
      onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}><Heading1 size={17}/></button>
    <button type="button" className={state.heading2 ? 'tool-button active' : 'tool-button'} title="二级标题" aria-label="二级标题"
      onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 size={17}/></button>
    <span className="tool-divider" aria-hidden="true"/>
    <button type="button" className={state.bulletList ? 'tool-button active' : 'tool-button'} title="项目符号列表" aria-label="项目符号列表"
      onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleBulletList().run()}><List size={17}/></button>
    <button type="button" className={state.orderedList ? 'tool-button active' : 'tool-button'} title="编号列表" aria-label="编号列表"
      onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered size={17}/></button>
    <button type="button" className={state.codeBlock ? 'tool-button active' : 'tool-button'} title="代码块" aria-label="代码块"
      onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleCodeBlock().run()}><Code2 size={16}/></button>
    <span className="tool-spacer"/>
    <button type="button" className="tool-button" title="撤销" aria-label="撤销" disabled={!state.canUndo}
      onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().undo().run()}><Undo2 size={16}/></button>
    <button type="button" className="tool-button" title="重做" aria-label="重做" disabled={!state.canRedo}
      onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().redo().run()}><Redo2 size={16}/></button>
  </div>
}
