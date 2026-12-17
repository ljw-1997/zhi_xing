import { useEffect } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import {
  Bold, Code2, Heading1, Heading2, Italic, List, ListOrdered, Redo2,
  Strikethrough, Undo2,
} from 'lucide-react'
import type { TiptapDocument } from '../types'

interface KnowledgeEditorProps {
  documentId: string
  content: TiptapDocument
  resetKey: number
  onChange: (value: TiptapDocument) => void
}

export function KnowledgeEditor({
  documentId,
  content,
  resetKey,
  onChange,
}: KnowledgeEditorProps) {
  const editor = useEditor({
    extensions: [StarterKit],
    content,
    immediatelyRender: true,
    editorProps: {
      attributes: {
        class: 'tiptap-content',
        'aria-label': '笔记正文',
        spellcheck: 'true',
      },
    },
    onUpdate: ({ editor: currentEditor }) => {
      onChange(currentEditor.getJSON() as TiptapDocument)
    },
  }, [documentId])

  useEffect(() => {
    if (!editor || resetKey === 0) return
    editor.commands.setContent(content, { emitUpdate: false })
  }, [editor, resetKey, content])

  if (!editor) return <div className="tiptap-loading">正在准备编辑器…</div>

  return <div className="tiptap-editor">
    <div className="tiptap-toolbar" role="toolbar" aria-label="文本格式">
      <button type="button" className={editor.isActive('bold') ? 'tool-button active' : 'tool-button'} title="粗体" aria-label="粗体"
        onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={16}/></button>
      <button type="button" className={editor.isActive('italic') ? 'tool-button active' : 'tool-button'} title="斜体" aria-label="斜体"
        onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic size={16}/></button>
      <button type="button" className={editor.isActive('strike') ? 'tool-button active' : 'tool-button'} title="删除线" aria-label="删除线"
        onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough size={16}/></button>
      <span className="tool-divider"/>
      <button type="button" className={editor.isActive('heading', { level: 1 }) ? 'tool-button active' : 'tool-button'} title="一级标题" aria-label="一级标题"
        onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}><Heading1 size={17}/></button>
      <button type="button" className={editor.isActive('heading', { level: 2 }) ? 'tool-button active' : 'tool-button'} title="二级标题" aria-label="二级标题"
        onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}><Heading2 size={17}/></button>
      <span className="tool-divider"/>
      <button type="button" className={editor.isActive('bulletList') ? 'tool-button active' : 'tool-button'} title="项目符号列表" aria-label="项目符号列表"
        onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleBulletList().run()}><List size={17}/></button>
      <button type="button" className={editor.isActive('orderedList') ? 'tool-button active' : 'tool-button'} title="编号列表" aria-label="编号列表"
        onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleOrderedList().run()}><ListOrdered size={17}/></button>
      <button type="button" className={editor.isActive('codeBlock') ? 'tool-button active' : 'tool-button'} title="代码块" aria-label="代码块"
        onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().toggleCodeBlock().run()}><Code2 size={16}/></button>
      <span className="tool-spacer"/>
      <button type="button" className="tool-button" title="撤销" aria-label="撤销" disabled={!editor.can().undo()}
        onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().undo().run()}><Undo2 size={16}/></button>
      <button type="button" className="tool-button" title="重做" aria-label="重做" disabled={!editor.can().redo()}
        onMouseDown={(event) => event.preventDefault()} onClick={() => editor.chain().focus().redo().run()}><Redo2 size={16}/></button>
    </div>
    <EditorContent editor={editor}/>
  </div>
}
