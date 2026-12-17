export interface KnowledgeFolder {
  id: string
  user_id: string
  name: string
  created_at: string
  updated_at: string
}

export interface TiptapTextNode {
  type: 'text'
  text: string
}

export interface TiptapBlockNode {
  type: string
  content?: Array<TiptapTextNode | TiptapBlockNode>
}

export interface TiptapDocument {
  type: 'doc'
  content: TiptapBlockNode[]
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
  version: number
  created_at: string
  updated_at: string
}

export function plainTextToDocument(value: string): TiptapDocument {
  const lines = value.replace(/\r\n/g, '\n').split('\n')
  return {
    type: 'doc',
    content: lines.map((line) => ({
      type: 'paragraph',
      ...(line ? { content: [{ type: 'text' as const, text: line }] } : {}),
    })),
  }
}

function readNodeText(node: TiptapTextNode | TiptapBlockNode): string {
  if (node.type === 'text' && 'text' in node) return node.text
  if (!('content' in node) || !Array.isArray(node.content)) return ''
  return node.content.map(readNodeText).join('')
}

export function documentToPlainText(document: TiptapDocument | null | undefined): string {
  if (!document || !Array.isArray(document.content)) return ''
  return document.content.map(readNodeText).join('\n')
}
