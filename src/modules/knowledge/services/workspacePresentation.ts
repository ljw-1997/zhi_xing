import type { KnowledgeDocumentListItem } from '../types'

export function formatDate(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' }).format(date)
}

export function formatDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function formatStatusbarDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const pad = (part: number) => String(part).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function getDocumentPreviewText(document: KnowledgeDocumentListItem, previewText?: string): string {
  const summary = document.summary?.replace(/\\s+/g, ' ').trim()
  const content = previewText?.replace(/\\s+/g, ' ').trim()
  return summary || content || '打开笔记查看内容'
}

export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请检查网络后重试。'
}

export function sortKnowledgeDocuments(items: KnowledgeDocumentListItem[]): KnowledgeDocumentListItem[] {
  return [...items].sort((a, b) => {
    const pinOrder = Number(Boolean(b.is_pinned)) - Number(Boolean(a.is_pinned))
    if (pinOrder !== 0) return pinOrder
    return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime()
  })
}

export function normalizeTags(value: string): string[] {
  return value.split(/[,，\\n]/g).map((tag) => tag.trim().replace(/^#/, '').slice(0, 30)).filter(Boolean)
}
