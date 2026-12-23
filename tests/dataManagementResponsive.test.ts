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


test('all app and data dialog action buttons use one readable font size', async () => {
  const styles = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8')
  const dialog = await readFile(new URL('../src/modules/knowledge/components/DataManagementDialog.tsx', import.meta.url), 'utf8')
  const updatePanel = await readFile(new URL('../src/modules/knowledge/components/DesktopUpdateDialog.tsx', import.meta.url), 'utf8')
  const styleText = styles.toString()
  const typographyRule = styleText.lastIndexOf('/* App/data manager v6: consistent action button typography */')
  const responsiveOverride = styleText.lastIndexOf('@media (max-width: 520px)')
  assert.ok(typographyRule > responsiveOverride, 'shared button typography must override mobile-specific button sizes')
  const buttonRuleStart = styleText.lastIndexOf('.data-manager-dialog .data-manager-body :is(button, .data-manager-file)')
  const buttonRuleEnd = styleText.indexOf('}', buttonRuleStart)
  assert.ok(buttonRuleStart > typographyRule && buttonRuleEnd > buttonRuleStart)
  assert.ok(styleText.slice(buttonRuleStart, buttonRuleEnd).includes('font-size: 13px;'))
  assert.match(dialog, /data-manager-danger-button/)
  assert.match(dialog, /data-manager-cleanup-actions/)
  assert.match(updatePanel, /desktop-update-actions/)
})

test('v0.1.3 application versions are synchronized across release manifests', async () => {
  const [packageJson, packageLock, cargoToml, cargoLock, tauriConfig] = await Promise.all([
    readFile(new URL('../package.json', import.meta.url), 'utf8').then(JSON.parse),
    readFile(new URL('../package-lock.json', import.meta.url), 'utf8').then(JSON.parse),
    readFile(new URL('../src-tauri/Cargo.toml', import.meta.url), 'utf8'),
    readFile(new URL('../src-tauri/Cargo.lock', import.meta.url), 'utf8'),
    readFile(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8').then(JSON.parse),
  ])
  assert.equal(packageJson.version, '0.1.4')
  assert.equal(packageLock.version, '0.1.4')
  assert.equal(packageLock.packages[''].version, '0.1.4')
  assert.ok(cargoToml.replace(/\r\n/g, '\n').split('\n').includes('version = "0.1.4"'))
  assert.ok(cargoLock.replace(/\r\n/g, '\n').includes('name = "zhi-xing"\nversion = "0.1.4"'))
  assert.equal(tauriConfig.version, '0.1.4')
})


test('app and data dialog adds breathing room and keeps usage summary beside Supabase link', async () => {
  const dialog = await readFile(new URL('../src/modules/knowledge/components/DataManagementDialog.tsx', import.meta.url), 'utf8')
  const styles = await readFile(new URL('../src/styles.css', import.meta.url), 'utf8')
  const usageStart = dialog.lastIndexOf('<div className="data-manager-usage-footnote">')
  const usageEnd = dialog.indexOf('查看 Supabase Usage ↗', usageStart)
  assert.ok(usageStart >= 0 && usageEnd > usageStart)
  const usageSummary = dialog.slice(usageStart, usageEnd)
  assert.ok(usageSummary.includes('<strong>附件仅统计本账号</strong>'))
  assert.ok(usageSummary.includes('data-manager-usage-footnote-copy'))
  assert.doesNotMatch(usageSummary, /70% \/ 85% \/ 95% 为提醒阈值|实际额度和计费以 Supabase Usage 为准/)

  const footnoteStart = styles.indexOf('.data-manager-usage-footnote {')
  const footnoteStyles = styles.slice(footnoteStart, styles.indexOf('}', footnoteStart))
  assert.ok(footnoteStyles.includes('display: flex;'))
  assert.ok(footnoteStyles.includes('flex-wrap: wrap;'))
  assert.ok(footnoteStyles.includes('justify-content: space-between;'))

  const bodyStart = styles.lastIndexOf('.data-manager-dialog .data-manager-body {')
  const bodyStyles = styles.slice(bodyStart, styles.indexOf('}', bodyStart))
  assert.ok(bodyStyles.includes('padding-top: 8px;'))
})
