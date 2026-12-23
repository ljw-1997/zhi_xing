import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('app and data dialog presents vertical cards with right-aligned actions', async () => {
  const dialog = await readFile(new URL('../src/modules/knowledge/components/DataManagementDialog.tsx', import.meta.url), 'utf8')
  const styles = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8')

  assert.match(dialog, /<DesktopUpdatePanel/)
  assert.match(dialog, /data-manager-personal-title/)
  assert.match(dialog, /data-manager-cloud-title/)
  assert.match(dialog, /data-manager-card data-manager-action-card/)
  assert.match(dialog, /data-manager-usage-card/)
  assert.equal((dialog.match(/data-manager-usage-card/g) ?? []).length, 2)
  assert.match(dialog, /data-manager-cleanup-preview/)
  assert.match(dialog, /data-manager-danger-button/)
  assert.match(dialog, /SHA-256/)
  assert.match(dialog, /pendingRecovery/)

  assert.doesNotMatch(dialog, /data-manager-footer|data-manager-close-action/)
  assert.doesNotMatch(dialog, /aria-hidden="true">[→›]/)

  const layoutStyles = styles.slice(styles.lastIndexOf('/* App/data manager v5: vertical cards'))
  assert.ok(layoutStyles.includes('.data-manager-body {'))
  assert.ok(layoutStyles.includes('flex-direction: column'))
  assert.ok(layoutStyles.includes('.data-manager-card {'))
  assert.ok(layoutStyles.includes('grid-template-columns: 42px minmax(0, 1fr) 136px'))
  assert.ok(layoutStyles.includes('min-height: 42px'))
  assert.ok(layoutStyles.includes('font-size: 12px'))

  const mobileLayout = layoutStyles.slice(layoutStyles.lastIndexOf('@media (max-width: 520px)'))
  assert.ok(mobileLayout.includes('grid-template-columns: 36px minmax(0, 1fr)'))
  assert.ok(mobileLayout.includes('justify-self: end'))
})
