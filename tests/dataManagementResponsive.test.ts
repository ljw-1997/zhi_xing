import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('app data manager uses aligned desktop cards and a single-column mobile layout', async () => {
  const dialog = await readFile(new URL('../src/modules/knowledge/components/DataManagementDialog.tsx', import.meta.url), 'utf8')
  const styles = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8')

  assert.match(dialog, /<DesktopUpdatePanel/)
  assert.doesNotMatch(dialog, /data-manager-cleanup-tool/)
  assert.match(dialog, /扫描并清理无效文件/)

  const gridStart = dialog.indexOf('<div className="data-manager-grid">')
  const gridEnd = dialog.indexOf('<div className="data-manager-danger">', gridStart)
  assert.ok(gridStart >= 0 && gridEnd > gridStart, 'data operations should live inside the aligned card grid')
  const grid = dialog.slice(gridStart, gridEnd)
  const cardOrder = [
    'data-manager-backup-section',
    'data-manager-usage-section',
    'data-manager-restore-section',
    'data-manager-cleanup-section',
  ].map((name) => grid.indexOf(name))
  assert.ok(cardOrder.every((position) => position >= 0), 'all four cards should remain in the shared grid')
  assert.deepEqual([...cardOrder].sort((a, b) => a - b), cardOrder, 'cards should read left-to-right, top-to-bottom')

  const layoutStyles = styles.slice(styles.lastIndexOf('/* Unified app/data manager: aligned two-column cards'))
  assert.match(layoutStyles, /\.data-manager-grid\s*\{[\s\S]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/)
  assert.match(layoutStyles, /\.data-manager-grid > \.data-manager-section\s*\{[\s\S]*border: 1px solid/)
  assert.match(layoutStyles, /\.data-manager-grid \.data-manager-cleanup-bar\s*\{/)

  const mobileLayout = layoutStyles.slice(layoutStyles.lastIndexOf('@media (max-width: 760px)'))
  assert.match(mobileLayout, /\.data-manager-grid\s*\{[\s\S]*grid-template-columns: minmax\(0, 1fr\)/)
  assert.match(mobileLayout, /\.data-manager-grid > \.data-manager-section\s*\{[\s\S]*height: auto/)
})
