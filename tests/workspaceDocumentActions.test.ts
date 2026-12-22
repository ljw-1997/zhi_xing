import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('workspace delegates single-note commands to the document actions hook', async () => {
  const workspace = await readFile(new URL('../src/modules/knowledge/components/KnowledgeWorkspace.tsx', import.meta.url), 'utf8')
  const actions = await readFile(new URL('../src/modules/knowledge/hooks/useWorkspaceDocumentActions.ts', import.meta.url), 'utf8')
  const knowledgeService = await readFile(new URL('../src/modules/knowledge/services/knowledge.ts', import.meta.url), 'utf8')

  assert.match(workspace, /useWorkspaceDocumentActions\\(/)
  for (const action of ['createDocument', 'deleteDocument', 'toggleArchive', 'toggleFavorite', 'togglePinned', 'moveDocument']) {
    assert.match(workspace, new RegExp('\\\\b' + action + '\\\\b'))
    assert.match(actions, new RegExp('const ' + action + ' = useCallback'))
  }

  assert.match(actions, /await persistDraft\\(\\)/)
  assert.match(actions, /updateKnowledgeDocument\\(client, userId, latest/)
  assert.match(knowledgeService, /\\.eq\\('version', document\\.version\\)/)
  assert.match(actions, /setDocumentConflict\\(/)
  assert.match(actions, /removeKnowledgeAttachments\\(/)
  assert.match(actions, /deleteOfflineDraft\\(/)
  assert.doesNotMatch(workspace, /async function (createDocument|deleteDocument|toggleArchive|toggleFavorite|togglePinned|moveDocument)/)
})
