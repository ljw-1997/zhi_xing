import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('bottom attachment panel keeps a delete action for embedded and ordinary attachments', async () => {
  const panel = await readFile(new URL('../src/modules/knowledge/components/AttachmentsPanel.tsx', import.meta.url), 'utf8')

  assert.match(panel, /item\.canDelete \|\| item\.isEmbeddedMedia/)
  assert.match(panel, /onRemoveEmbeddedMedia\(item\.path\)/)
  assert.match(panel, /removeKnowledgeAttachment\(client, userId, documentId, item\.path\)/)
  assert.match(panel, /attachment-delete/)
})

test('embedded media deletion removes body references before the normal save lifecycle cleans Storage', async () => {
  const workspace = await readFile(new URL('../src/modules/knowledge/components/KnowledgeWorkspace.tsx', import.meta.url), 'utf8')
  const panel = await readFile(new URL('../src/modules/knowledge/components/AttachmentsPanel.tsx', import.meta.url), 'utf8')

  assert.match(panel, /云端文件将在正文保存后清理/)
  assert.match(workspace, /node\.type\.name === 'embeddedImage' \|\| node\.type\.name === 'embeddedAttachment'/)
  assert.match(workspace, /transaction\.delete\(match\.from, match\.to\)/)
  assert.match(workspace, /onRemoveEmbeddedMedia=\{removeEmbeddedMediaFromAttachments\}/)
})
