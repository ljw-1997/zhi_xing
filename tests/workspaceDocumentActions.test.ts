import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('workspace delegates single-note commands to the document actions hook', async () => {
  const workspace = await readFile(new URL('../src/modules/knowledge/components/KnowledgeWorkspace.tsx', import.meta.url), 'utf8')
  const actions = await readFile(new URL('../src/modules/knowledge/hooks/useWorkspaceDocumentActions.ts', import.meta.url), 'utf8')
  const knowledgeService = await readFile(new URL('../src/modules/knowledge/services/knowledge.ts', import.meta.url), 'utf8')

  assert.ok(workspace.includes('useWorkspaceDocumentActions('))
  for (const action of ['createDocument', 'deleteDocument', 'toggleArchive', 'toggleFavorite', 'togglePinned', 'moveDocument']) {
    assert.ok(workspace.includes(action))
    assert.ok(actions.includes('const ' + action + ' = useCallback'))
    assert.ok(!workspace.includes('async function ' + action))
  }

  assert.ok(actions.includes('await persistDraft()'))
  assert.ok(actions.includes('updateKnowledgeDocument(client, userId, latest'))
  assert.ok(knowledgeService.includes(".eq('version', document.version)"))
  assert.ok(actions.includes('setDocumentConflict('))
  assert.ok(actions.includes('removeKnowledgeAttachments('))
  assert.ok(actions.includes('deleteOfflineDraft('))
})
