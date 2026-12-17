import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { useEffect, useRef, useState } from 'react'
import {
  Bold, Code2, Heading1, Heading2, Italic, List, ListOrdered, Redo2,
  Strikethrough, Undo2,
} from 'lucide-react'
import type { TiptapDocument } from '../types'

const KNOWLEDGE_EDITOR_EXTENSIONS = [StarterKit]

interface KnowledgeEditorProps {
  content: TiptapDocument
  onChange: (value: TiptapDocument) => void
}

export function KnowledgeEditor({ content, onChange }: KnowledgeEditorProps) {
  const mountRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<Editor | null>(null)
  const onChangeRef = useRef(onChange)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [, setToolbarRevision] = useState(0)

  // Keep the latest callback without recreating the ProseMirror editor.
  onChangeRef.current = onChange

  useEffect(() => {
    const mount = mountRef.current
    if (!mount) return

    // React owns this host; Tiptap owns its children. Start from a clean host
    // so StrictMode effect replay or a future remount cannot stack old views.
    mount.replaceChildren()

    const instance = new Editor({
      element: mount,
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
        queueMicrotask(() => setToolbarRevision((revision) => revision + 1))
      },
      onSelectionUpdate: () => {
        queueMicrotask(() => setToolbarRevision((revision) => revision + 1))
      },
      onTransaction: () => {
        queueMicrotask(() => setToolbarRevision((revision) => revision + 1))
      },
    })

    editorRef.current = instance
    setEditor(instance)

    return () => {
      if (editorRef.current === instance) editorRef.current = null
      instance.destroy()
      // EditorView.destroy() tears down handlers/state; clearing the mount
      // also guarantees that no stale contenteditable node survives cleanup.
      mount.replaceChildren()
    }
  }, [])

  const activeEditor = editor && !editor.isDestroyed ? editor : null

  return <div className="tiptap-editor">
    {activeEditor ? <div className="tiptap-toolbar" role="toolbar" aria-label="文本格式">
      <button type="button" className={activeEditor.isActive('bold') ? 'tool-button active' : 'tool-button'} title="粗体" aria-label="粗体"
        onMouseDown={(event) => event.preventDefault()} onClick={() => activeEditor.chain().focus().toggleBold().run()}><Bold size={16}/></button>
      <button type="button" className={activeEditor.isActive('italic') ? 'tool-button active' : 'tool-button'} title="斜体" aria-label="斜体"
        onMouseDown={(event) => event.preventDefault()} onClick={() => activeEditor.chain().focus().toggleItalic().run()}><Italic size={16}/></button>
      <button type="button" className={activeEditor.isActive('strike') ? 'tool-button active' : 'tool-button'} title="删除线" aria-label="删除线"
        onMouseDown={(event) => event.preventDefault()} onClick={() => activeEditor.chain().focus().toggleStrike().run()}><Strikethrough size={16}/></button>
      <span className="tool-divider"/>
      <button type="button" className={activeEditor.isActive('heading', { level: 1 }) ? 'tool-button active' : 'tool-button'} title="一级标题" aria-label="一级标题"
        onMouseDown={(event) => event.preventDefault()} onClick={() => activeEditor.chain().focus().toggleHeading({ level: 1 }).run()}><Heading1 size={17}/></button>
      <button type="button" className={activeEditor.isActive('heading', { level: 2 }) ? 'tool-button active' : 'tool-button'} title="二级标题" aria-label="二级标题"
        onMouseDown={(event) => event.preventDefault()} onClick={() => activeEditor.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 size={17}/></button>
      <span className="tool-divider"/>
      <button type="button" className={activeEditor.isActive('bulletList') ? 'tool-button active' : 'tool-button'} title="项目符号列表" aria-label="项目符号列表"
        onMouseDown={(event) => event.preventDefault()} onClick={() => activeEditor.chain().focus().toggleBulletList().run()}><List size={17}/></button>
      <button type="button" className={activeEditor.isActive('orderedList') ? 'tool-button active' : 'tool-button'} title="编号列表" aria-label="编号列表"
        onMouseDown={(event) => event.preventDefault()} onClick={() => activeEditor.chain().focus().toggleOrderedList().run()}><ListOrdered size={17}/></button>
      <button type="button" className={activeEditor.isActive('codeBlock') ? 'tool-button active' : 'tool-button'} title="代码块" aria-label="代码块"
        onMouseDown={(event) => event.preventDefault()} onClick={() => activeEditor.chain().focus().toggleCodeBlock().run()}><Code2 size={16}/></button>
      <span className="tool-spacer"/>
      <button type="button" className="tool-button" title="撤销" aria-label="撤销" disabled={!activeEditor.can().undo()}
        onMouseDown={(event) => event.preventDefault()} onClick={() => activeEditor.chain().focus().undo().run()}><Undo2 size={16}/></button>
      <button type="button" className="tool-button" title="重做" aria-label="重做" disabled={!activeEditor.can().redo()}
        onMouseDown={(event) => event.preventDefault()} onClick={() => activeEditor.chain().focus().redo().run()}><Redo2 size={16}/></button>
    </div> : <div className="tiptap-loading">正在准备编辑器…</div>}
    <div ref={mountRef} className="tiptap-content-host"/>
  </div>
}
