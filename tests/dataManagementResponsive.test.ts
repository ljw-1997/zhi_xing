import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('app and data dialog uses vertical functional groups with natural content sizing', async () => {
  const dialog = await readFile(new URL('../src/modules/knowledge/components/DataManagementDialog.tsx', import.meta.url), 'utf8')
  const styles = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8')

  assert.match(dialog, /<DesktopUpdatePanel/)
  assert.match(dialog, /data-manager-personal-title/)
  assert.match(dialog, /data-manager-cloud-title/)
  assert.match(dialog, /data-manager-usage-metrics/)
  assert.match(dialog, /data-manager-cleanup-preview/)
  assert.match(dialog, /data-manager-danger-button/)
  assert.match(dialog, /SHA-256/)
  assert.match(dialog, /pendingRecovery/)

  const layoutStyles = styles.slice(styles.lastIndexOf('/* App/data manager v4: calm vertical groups'))
  assert.ok(layoutStyles.includes('.data-manager-body {'))
  assert.ok(layoutStyles.includes('flex-direction: column'))
  assert.ok(layoutStyles.includes('.data-manager-group-surface {'))
  assert.ok(layoutStyles.includes('.data-manager-usage-metrics {'))
  assert.ok(layoutStyles.includes('grid-template-columns: repeat(2, minmax(0, 1fr))'))
  assert.doesNotMatch(layoutStyles, /min-height:\s*150px/)
  assert.doesNotMatch(layoutStyles, /margin-top:\s*auto/)

  const mobileLayout = layoutStyles.slice(layoutStyles.lastIndexOf('@media (max-width: 760px)'))
  assert.ok(mobileLayout.includes('.data-manager-action-row {'))
  assert.ok(mobileLayout.includes('grid-template-columns: 40px minmax(0, 1fr)'))
})
