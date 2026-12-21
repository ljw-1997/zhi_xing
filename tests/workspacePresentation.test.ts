import assert from 'node:assert/strict'
import test from 'node:test'
import type { KnowledgeDocumentListItem } from '../src/modules/knowledge/types.ts'
import {
  formatDate,
  formatDateTime,
  formatStatusbarDateTime,
  getDocumentPreviewText,
  getErrorMessage,
  normalizeTags,
  sortKnowledgeDocuments,
} from '../src/modules/knowledge/services/workspacePresentation.ts'

function document(id: string, updatedAt: string, isPinned = false, summary: string | null = null): KnowledgeDocumentListItem {
  return {
    id,
    user_id: 'user-1',
    folder_id: null,
    title: id,
    summary,
    tags: [],
    is_favorite: false,
    is_archived: false,
    is_pinned: isPinned,
    version: 1,
    created_at: updatedAt,
    updated_at: updatedAt,
  }
}

test('date presentation helpers reject invalid dates and render valid local timestamps', () => {
  assert.equal(formatDate('not-a-date'), '')
  assert.ok(formatDate('2026-05-06T07:08:09.000Z').length > 0)
  assert.equal(formatDateTime('not-a-date'), '')
  assert.match(formatDateTime('2026-05-06T07:08:09.000Z'), /^\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}:\\d{2}$/)
  assert.equal(formatStatusbarDateTime('not-a-date'), '')
  assert.match(formatStatusbarDateTime('2026-05-06T07:08:09.000Z'), /^\\d{2}-\\d{2} \\d{2}:\\d{2}$/)
})

test('document preview prefers summary, then normalized content, then fallback copy', () => {
  const empty = document('empty', '2026-01-01T00:00:00.000Z')
  assert.equal(getDocumentPreviewText(empty, '  正文\\n\\n  第二行  '), '正文 第二行')
  assert.equal(getDocumentPreviewText({ ...empty, summary: '  摘要\\n内容  ' }, '正文'), '摘要 内容')
  assert.equal(getDocumentPreviewText(empty, '  '), '打开笔记查看内容')
})

test('error presentation preserves Error messages and provides a safe fallback', () => {
  assert.equal(getErrorMessage(new Error('network down')), 'network down')
  assert.equal(getErrorMessage({ message: 'ignored' }), '操作失败，请检查网络后重试。')
  assert.equal(getErrorMessage(null), '操作失败，请检查网络后重试。')
})

test('document sort puts pinned notes first and then sorts newest first without mutating input', () => {
  const items = [
    document('old', '2026-01-01T00:00:00.000Z'),
    document('new', '2026-03-01T00:00:00.000Z'),
    document('pinned-old', '2025-01-01T00:00:00.000Z', true),
    document('pinned-new', '2026-02-01T00:00:00.000Z', true),
  ]
  const sorted = sortKnowledgeDocuments(items)
  assert.deepEqual(sorted.map((item) => item.id), ['pinned-new', 'pinned-old', 'new', 'old'])
  assert.deepEqual(items.map((item) => item.id), ['old', 'new', 'pinned-old', 'pinned-new'])
})

test('tag normalization splits delimiters, trims hashes, drops blanks and caps tag length', () => {
  assert.deepEqual(
    normalizeTags(' #工作, 学习，\\n#项目  , , ' + '超'.repeat(35)),
    ['工作', '学习', '项目', '超'.repeat(30)],
  )
})
