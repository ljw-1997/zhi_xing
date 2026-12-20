import type { JSONContent } from '@tiptap/core'

export interface KnowledgeFolder {
  id: string
  user_id: string
  name: string
  created_at: string
  updated_at: string
}

export type TiptapDocument = JSONContent & {
  type: 'doc'
  content: JSONContent[]
}

export interface KnowledgeDocument {
  id: string
  user_id: string
  folder_id: string | null
  title: string
  content_json: TiptapDocument
  summary: string | null
  tags: string[]
  is_favorite: boolean
  is_archived: boolean
  is_pinned: boolean
  version: number
  created_at: string
  updated_at: string
}

/** Lightweight list row. The potentially large Tiptap body is fetched separately. */
export type KnowledgeDocumentListItem = Omit<KnowledgeDocument, 'content_json'>

export function plainTextToDocument(value: string): TiptapDocument {
  const lines = value.replace(/\r\n/g, '\n').split('\n')
  return {
    type: 'doc',
    content: lines.map((line) => ({
      type: 'paragraph',
      ...(line ? { content: [{ type: 'text', text: line }] } : {}),
    })),
  }
}

function readNodeText(node: JSONContent): string {
  if (node.type === 'text') return node.text ?? ''
  if (!node.content?.length) return ''
  return node.content.map(readNodeText).join(
    node.type === 'doc' || node.type === 'bulletList' || node.type === 'orderedList' ||
      node.type === 'listItem' || node.type === 'blockquote' ? '\n' : '',
  )
}

export function documentToPlainText(document: TiptapDocument | null | undefined): string {
  if (!document || !Array.isArray(document.content)) return ''
  return document.content.map(readNodeText).join('\n').trim()
}
