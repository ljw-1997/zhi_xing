import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('storage cleanup is a standalone section in the shared responsive data manager', async () => {
  const dialog = await readFile(new URL('../src/modules/knowledge/components/DataManagementDialog.tsx', import.meta.url), 'utf8')
  const styles = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8')

  assert.match(dialog, /data-manager-section data-manager-cleanup-section/)
  assert.doesNotMatch(dialog, /data-manager-cleanup-tool/)
  assert.match(dialog, /没有等待期|不设置等待期/)

  const mobileLayout = styles.slice(styles.lastIndexOf('@media (max-width: 760px)'))
  const narrowLayout = styles.slice(styles.lastIndexOf('@media (max-width: 420px)'))
  assert.match(mobileLayout, /\.data-manager-cleanup-section\s*\{/)
  assert.match(mobileLayout, /\.data-manager-cleanup-scan\s*\{/)
  assert.match(narrowLayout, /\.data-manager-cleanup-section\s*\{/)
  assert.match(narrowLayout, /\.data-manager-cleanup-scan\s*\{/)
});
