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


test('workspace orchestration delegates each large responsibility to a focused hook or component', async () => {
  const workspace = await readFile(new URL('../src/modules/knowledge/components/KnowledgeWorkspace.tsx', import.meta.url), 'utf8')
  const realtimeHook = await readFile(new URL('../src/modules/knowledge/hooks/useWorkspaceRealtimeSync.ts', import.meta.url), 'utf8')
  const mediaHook = await readFile(new URL('../src/modules/knowledge/hooks/useWorkspaceMedia.ts', import.meta.url), 'utf8')
  const persistenceHook = await readFile(new URL('../src/modules/knowledge/hooks/useWorkspaceDocumentPersistence.ts', import.meta.url), 'utf8')
  const noteListHook = await readFile(new URL('../src/modules/knowledge/hooks/useWorkspaceNoteListData.ts', import.meta.url), 'utf8')
  const folderHook = await readFile(new URL('../src/modules/knowledge/hooks/useWorkspaceFolderActions.ts', import.meta.url), 'utf8')
  const bulkDeleteHook = await readFile(new URL('../src/modules/knowledge/hooks/useWorkspaceBulkDelete.ts', import.meta.url), 'utf8')
  const editorPanel = await readFile(new URL('../src/modules/knowledge/components/KnowledgeDocumentEditorPanel.tsx', import.meta.url), 'utf8')
  const noteListPanel = await readFile(new URL('../src/modules/knowledge/components/KnowledgeNoteListPanel.tsx', import.meta.url), 'utf8')
  const dialogs = await readFile(new URL('../src/modules/knowledge/components/KnowledgeWorkspaceDialogs.tsx', import.meta.url), 'utf8')
  const editor = await readFile(new URL('../src/modules/knowledge/components/KnowledgeEditor.tsx', import.meta.url), 'utf8')

  assert.match(workspace, /useWorkspaceRealtimeSync\(/)
  assert.match(workspace, /useWorkspaceMedia\(/)
  assert.match(workspace, /useWorkspaceDocumentPersistence\(/)
  assert.match(workspace, /useWorkspaceNoteListData\(/)
  assert.match(workspace, /useWorkspaceFolderActions\(/)
  assert.match(workspace, /useWorkspaceBulkDelete\(/)
  assert.match(workspace, /<KnowledgeDocumentEditorPanel/)
  assert.match(workspace, /<KnowledgeNoteListPanel/)
  assert.match(workspace, /<KnowledgeWorkspaceDialogs/)
  assert.doesNotMatch(workspace, /client\.channel\(getPrivateRealtimeTopic/)

  assert.match(realtimeHook, /config: \{ private: true \}/)
  assert.match(realtimeHook, /canAdoptRemoteDocumentDraft\(/)
  assert.match(mediaHook, /removeEmbeddedMediaObjects\(/)
  assert.match(persistenceHook, /runDocumentSaveOnce\(/)
  assert.match(persistenceHook, /updateKnowledgeDocument\(client, userId, sourceDocument/)
  assert.match(persistenceHook, /window\.setTimeout\(\(\) => \{ void persistDraft\(\) \}, 900\)/)
  assert.ok(persistenceHook.includes('newer keystrokes typed during the request must remain pending'))
  assert.match(noteListHook, /listKnowledgeDocumentSearchTexts\(/)
  assert.match(noteListHook, /getKnowledgeDocumentPreviewTexts\(/)
  assert.match(folderHook, /removeKnowledgeFolder\(/)
  assert.match(bulkDeleteHook, /removeKnowledgeDocumentRows\(/)
  assert.match(editorPanel, /<KnowledgeEditor/)
  assert.match(noteListPanel, /className="notes-panel"/)
  assert.match(dialogs, /DataManagementDialog/)

  // The refactor must keep the editor's single React-owned host invariant intact.
  assert.match(editor, /const editorHostRef = useRef<HTMLDivElement>\(null\)/)
  assert.match(editor, /host\.replaceChildren\(\)/)
  assert.match(editor, /nextEditor\.destroy\(\)/)
  assert.match(editor, /className="tiptap-content-host"/)
  assert.doesNotMatch(editor, /<EditorContent/)
})
