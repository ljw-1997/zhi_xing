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
  const mediaHook = await readFile(new URL('../src/modules/knowledge/hooks/useWorkspaceMedia.ts', import.meta.url), 'utf8')
  const panel = await readFile(new URL('../src/modules/knowledge/components/AttachmentsPanel.tsx', import.meta.url), 'utf8')

  assert.match(panel, /云端文件将在正文保存后清理/)
  assert.match(mediaHook, /node\.type\.name === 'embeddedImage' \|\| node\.type\.name === 'embeddedAttachment'/)
  assert.match(mediaHook, /transaction\.delete\(match\.from, match\.to\)/)
  assert.match(workspace, /onRemoveEmbeddedMedia=\{removeEmbeddedMediaFromAttachments\}/)
})

test('toolbar attachment uploads are standalone and refresh the bottom panel without editing note content', async () => {
  const workspace = await readFile(new URL('../src/modules/knowledge/components/KnowledgeWorkspace.tsx', import.meta.url), 'utf8')
  const mediaHook = await readFile(new URL('../src/modules/knowledge/hooks/useWorkspaceMedia.ts', import.meta.url), 'utf8')
  const panel = await readFile(new URL('../src/modules/knowledge/components/AttachmentsPanel.tsx', import.meta.url), 'utf8')
  const attachmentBranchStart = mediaHook.indexOf("if (kind === 'attachment') {")
  const attachmentBranchEnd = mediaHook.indexOf('async function removeUninsertedMedia', attachmentBranchStart)
  assert.ok(attachmentBranchStart >= 0 && attachmentBranchEnd > attachmentBranchStart)
  const attachmentBranch = mediaHook.slice(attachmentBranchStart, attachmentBranchEnd)

  assert.match(attachmentBranch, /await uploadKnowledgeAttachment\(/)
  assert.doesNotMatch(attachmentBranch, /insertContent\(/)
  assert.match(attachmentBranch, /onAttachmentUploaded\(\)/)
  assert.match(workspace, /onAttachmentUploaded: refreshAttachmentPanel/)
  assert.match(panel, /lastRefreshKeyRef\.current !== refreshKey/)
  assert.match(panel, /setExpanded\(true\)/)
})

test('workspace delegates realtime and media lifecycles to dedicated hooks', async () => {
  const workspace = await readFile(new URL('../src/modules/knowledge/components/KnowledgeWorkspace.tsx', import.meta.url), 'utf8')
  const realtimeHook = await readFile(new URL('../src/modules/knowledge/hooks/useWorkspaceRealtimeSync.ts', import.meta.url), 'utf8')

  assert.match(workspace, /useWorkspaceRealtimeSync\(/)
  assert.match(workspace, /useWorkspaceMedia\(/)
  assert.doesNotMatch(workspace, /client\.channel\(getPrivateRealtimeTopic/)
  assert.match(realtimeHook, /config: \{ private: true \}/)
  assert.match(realtimeHook, /canAdoptRemoteDocumentDraft\(/)
  assert.match(realtimeHook, /activeDraftHasChanges/)
})
