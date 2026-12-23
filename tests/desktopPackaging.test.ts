import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const readJson = async (relativePath: string) => {
  const url = new URL(relativePath, import.meta.url)
  return JSON.parse(await readFile(url, 'utf8')) as Record<string, any>
}

test('portable profile isolates data beside the executable without changing the web profile', async () => {
  const [desktop, portable] = await Promise.all([
    readJson('../src-tauri/tauri.conf.json'),
    readJson('../src-tauri/tauri.portable.conf.json'),
  ])

  assert.equal(desktop.app.appDirectoriesOverride, undefined)
  assert.equal(desktop.app.withGlobalTauri, true)
  assert.deepEqual(desktop.app.security.capabilities, [])
  assert.equal(portable.app.appDirectoriesOverride, './app-data')
})

test('desktop build uses the same Vite frontend and a dedicated portable override', async () => {
  const packageJson = await readJson('../package.json')
  const viteConfig = await readFile(new URL('../vite.config.ts', import.meta.url), 'utf8')

  assert.match(packageJson.scripts['desktop:dev'], /@tauri-apps\/cli@2\.13\.1 dev/)
  assert.match(packageJson.scripts['desktop:build:portable'], /--no-bundle/)
  assert.match(packageJson.scripts['desktop:build:portable'], /tauri\.portable\.conf\.json/)
  assert.match(viteConfig, /base: '\/'/)
})


test('desktop opens only validated external links through the default Windows handler', async () => {
  const rust = await readFile(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8')
  const editor = await readFile(new URL('../src/modules/knowledge/components/KnowledgeEditor.tsx', import.meta.url), 'utf8')

  assert.match(rust, /fn validate_external_url/)
  assert.match(rust, /fn open_external_url/)
  assert.match(rust, /rundll32\.exe/)
  assert.match(rust, /open_external_url,/)
  assert.match(editor, /event\.ctrlKey/)
  assert.match(editor, /event\.metaKey/)
  assert.match(editor, /open_external_url/)
})

test('Windows desktop pins its production origin and checks Supabase service connectivity in CI', async () => {
  const desktop = await readJson('../src-tauri/tauri.conf.json')
  const script = await readFile(new URL('../scripts/verify-desktop-supabase-origin.mjs', import.meta.url), 'utf8')
  const workflow = await readFile(new URL('../.github/workflows/windows-portable.yml', import.meta.url), 'utf8')

  assert.equal(desktop.app.windows[0].useHttpsScheme, false)
  assert.match(script, /http:\/\/tauri\.localhost/)
  assert.match(script, /Auth password sign-in/)
  assert.match(script, /PostgREST/)
  assert.match(script, /Storage object upload/)
  assert.match(script, /TUS upload creation/)
  assert.match(script, /TUS chunk transfer/)
  assert.match(script, /TUS resume probe/)
  assert.match(script, /Realtime WebSocket/)
  assert.match(script, /Sec-WebSocket-Key/)
  assert.match(script, /publishableKey/)
  assert.doesNotMatch(script, /service_role|sb_secret_/)
  assert.match(script, /Access-Control-Allow-Origin/)
  assert.match(workflow, /node scripts\/verify-desktop-supabase-origin\.mjs/)
})

test('desktop CSP permits only the configured Supabase project and local Vite dev server', async () => {
  const desktop = await readJson('../src-tauri/tauri.conf.json')
  const csp = String(desktop.app.security.csp)
  const devCsp = String(desktop.app.security.devCsp)

  assert.match(csp, /nmaljzkxfaqnmwkdhscg\.supabase\.co/)
  assert.match(csp, /nmaljzkxfaqnmwkdhscg\.storage\.supabase\.co/)
  assert.match(csp, /wss:\/\/nmaljzkxfaqnmwkdhscg\.supabase\.co/)
  assert.match(csp, /connect-src 'self' ipc: http:\/\/ipc\.localhost https:\/\/nmaljzkxfaqnmwkdhscg\.supabase\.co https:\/\/nmaljzkxfaqnmwkdhscg\.storage\.supabase\.co wss:\/\/nmaljzkxfaqnmwkdhscg\.supabase\.co/)
  assert.match(devCsp, /connect-src 'self' ipc: http:\/\/ipc\.localhost http:\/\/localhost:5173 ws:\/\/localhost:5173/)
  assert.doesNotMatch(csp, /unsafe-eval|https:\/\/\*\.supabase\.co/)
  assert.match(devCsp, /http:\/\/localhost:5173/)
  assert.match(devCsp, /ws:\/\/localhost:5173/)
})

test('Windows release build uses the committed locked Rust dependency graph', async () => {
  const lock = await readFile(new URL('../src-tauri/Cargo.lock', import.meta.url), 'utf8')
  const workflow = await readFile(new URL('../.github/workflows/windows-portable.yml', import.meta.url), 'utf8')

  assert.match(lock, /^version = 4$/m)
  assert.match(lock, /name = "zhi-xing"/)
  assert.match(workflow, /cargo metadata --manifest-path src-tauri\/Cargo\.toml --format-version 1 --locked --no-deps/)
  assert.match(workflow, /tauri\.portable\.conf\.json -- --locked/)
  assert.match(workflow, /cargo test --manifest-path src-tauri\/Cargo\.toml --release --locked/)
  assert.doesNotMatch(workflow, /CARGO_LOCKFILE_BASE64/)
})

test('desktop native backup writes only through opaque commands and no filesystem plugin', async () => {
  const rust = await readFile(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8')
  const cargo = await readFile(new URL('../src-tauri/Cargo.toml', import.meta.url), 'utf8')
  assert.match(rust, /tauri_plugin_dialog::init\(\)/)
  assert.match(rust, /begin_backup_export/)
  assert.match(rust, /write_backup_export_chunk/)
  assert.match(rust, /finish_backup_export/)
  assert.match(rust, /abort_backup_export/)
  assert.match(rust, /NamedTempFile::new_in/)
  assert.match(rust, /\.persist\(&export\.destination\)/)
  assert.match(cargo, /tauri-plugin-dialog = "=2\.9\.0"/)
  assert.doesNotMatch(cargo, /tauri-plugin-fs/)
  assert.doesNotMatch(rust, /plugin_fs|std::fs::read|std::fs::write/)
})


test('desktop restore uses an opaque native picker and bounded Rust file reads', async () => {
  const rust = await readFile(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8')
  const adapter = await readFile(new URL('../src/modules/knowledge/services/desktopBackupFiles.ts', import.meta.url), 'utf8')
  const dialog = await readFile(new URL('../src/modules/knowledge/components/DataManagementDialog.tsx', import.meta.url), 'utf8')

  assert.match(rust, /blocking_pick_file\(\)/)
  assert.match(rust, /async fn begin_backup_import/)
  assert.match(rust, /fn read_backup_import_chunk/)
  assert.match(rust, /fn finish_backup_import/)
  assert.match(rust, /fn abort_backup_import/)
  assert.match(rust, /Result<Option<\(String, String, u64\)>, String>/)
  assert.match(rust, /MAX_BACKUP_CHUNK_BYTES/)
  assert.match(rust, /validate_backup_import_size\(file_size\)/)
  assert.match(rust, /File::open\(&path\)/)
  assert.doesNotMatch(rust, /tauri-plugin-fs|std::fs::read/)

  assert.match(adapter, /chooseTauriBackupFileWithInvoke/)
  assert.match(adapter, /MAX_NATIVE_BACKUP_BYTES = 300 \* 1024 \* 1024/)
  assert.match(adapter, /new File\(\[blob\], fileName/)
  assert.match(dialog, /chooseDesktopBackupFile/)
  assert.match(dialog, /isTauriDesktop\(\) \? \(/)
  assert.match(dialog, /inspectBackup\(file, userId\)/)
  assert.match(dialog, /<input type="file"/)
})

test('backup UI keeps browser downloads and File-based restore while adding native desktop export', async () => {
  const dialog = await readFile(new URL('../src/modules/knowledge/components/DataManagementDialog.tsx', import.meta.url), 'utf8')
  assert.match(dialog, /createDesktopBackupSink/)
  assert.match(dialog, /showSaveFilePicker/)
  assert.match(dialog, /createElement\('a'\)/)
  assert.match(dialog, /type="file"/)
  assert.match(dialog, /inspectBackup\(file, userId\)/)
})


test('portable Windows archive embeds version provenance and validates its checksum', async () => {
  const workflow = await readFile(new URL('../.github/workflows/windows-portable.yml', import.meta.url), 'utf8')
  const guide = await readFile(new URL('../docs/windows-portable/README.txt', import.meta.url), 'utf8')

  assert.match(workflow, /zhi-xing-windows-x64-portable-v\$version\.zip/)
  assert.match(workflow, /manifestPath = Join-Path \$packageDir "release-manifest\.json"/)
  assert.match(workflow, /Copy-Item "docs\/windows-portable\/README\.txt" \(Join-Path \$packageDir "README\.txt"\)/)
  assert.match(workflow, /Portable ZIP entry names must be ASCII/)
  assert.match(workflow, /README\.txt/)
  assert.match(workflow, /release-manifest\.json/)
  assert.doesNotMatch(workflow, /Join-Path \$packageDir "使用说明\.txt"|Join-Path \$packageDir "版本信息\.json"/)
  assert.match(workflow, /manifest_version = 1/)
  assert.ok(workflow.includes('$releaseChannel = if ($isRelease) { "stable" } else { "development-artifact" }'))
  assert.match(workflow, /platform = "windows-x64"/)
  assert.match(workflow, /rust_target = "x86_64-pc-windows-msvc"/)
  assert.match(workflow, /PORTABLE_SOURCE_SHA: \$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/)
  assert.match(workflow, /source_commit = \$env:PORTABLE_SOURCE_SHA/)
  assert.match(workflow, /build_commit = \$env:GITHUB_SHA/)
  assert.match(workflow, /webview_runtime = "Microsoft Edge WebView2 Evergreen Runtime \(required; not bundled\)"/)
  assert.match(workflow, /digitally_signed = \$false/)
  assert.match(workflow, /Expand-Archive -Path \$zipPath/)
  assert.match(workflow, /embeddedManifest\.source_commit -ne \$env:PORTABLE_SOURCE_SHA/)
  assert.match(workflow, /embeddedManifest\.build_commit -ne \$env:GITHUB_SHA/)
  assert.match(workflow, /Get-FileHash -Path \$zipPath -Algorithm SHA256/)
  assert.match(workflow, /\$zipName\.sha256/)
  assert.match(workflow, /retention-days: 14/)
  assert.match(guide, /release-manifest\.json/)
  assert.match(guide, /app-data\.backup-/)
  assert.match(guide, /云端 ZIP 不包含尚未上传的本机 IndexedDB 草稿/)
  assert.match(guide, /删除文件夹不等于安全擦除/)
})

test('Windows desktop resource contains a valid multi-size ICO file', async () => {
  const icon = await readFile(new URL('../src-tauri/icons/icon.ico', import.meta.url))
  assert.deepEqual([...icon.subarray(0, 4)], [0, 0, 1, 0])
  const imageCount = icon.readUInt16LE(4)
  assert.ok(imageCount >= 3)
  for (let index = 0; index < imageCount; index += 1) {
    const entryOffset = 6 + index * 16
    const imageSize = icon.readUInt32LE(entryOffset + 8)
    const imageOffset = icon.readUInt32LE(entryOffset + 12)
    assert.ok(imageSize > 0)
    assert.ok(imageOffset + imageSize <= icon.byteLength, 'ICO image data must be complete')
    assert.equal(icon.readUInt32LE(imageOffset), 40, 'Windows icon entries use BITMAPINFOHEADER DIB data')
    const width = icon[entryOffset] || 256
    const height = icon[entryOffset + 1] || 256
    assert.equal(icon.readUInt32LE(imageOffset + 4), width)
    assert.equal(icon.readUInt32LE(imageOffset + 8), height * 2)
    assert.equal(icon.readUInt16LE(imageOffset + 14), 4, 'ICO entries use a 4-bit Windows palette')
  }
})


test('Windows CI exercises Minisign Ed25519 signing and rejects tampered executables', async () => {
  const workflow = await readFile(new URL('../.github/workflows/windows-portable.yml', import.meta.url), 'utf8')

  assert.match(workflow, /Smoke-test pinned Minisign signing and tamper rejection/)
  assert.equal((workflow.match(/minisign-win64\/x86_64\/minisign\.exe/g) ?? []).length, 2)
  assert.doesNotMatch(workflow, /Get-ChildItem -Path \$extractPath -Filter "minisign\.exe"/)
  assert.match(workflow, /-G -E -W -s \$secretKeyPath -p \$publicKeyPath/)
  assert.doesNotMatch(workflow, /-[SV] -E -s \$(?:secretKeyPath|keyPath)/)
  assert.doesNotMatch(workflow, /-V -E -m/)
  assert.match(workflow, /-S -s \$secretKeyPath -m \$probePath/)
  assert.match(workflow, /-V -m \$probePath -x "\$probePath\.minisig"/)
  assert.match(workflow, /probe-tampered\.exe/)
  assert.match(workflow, /Minisign unexpectedly accepted a tampered executable/)
  assert.match(workflow, /\$LASTEXITCODE = 0/)
})

test('tagged Windows releases sign the update manifest and both portable download formats', async () => {
  const workflow = await readFile(new URL('../.github/workflows/windows-portable.yml', import.meta.url), 'utf8')
  const manifestBuilder = await readFile(new URL('../scripts/build-portable-update-manifest.mjs', import.meta.url), 'utf8')

  assert.match(workflow, /tags: \["v\*"\]/)
  assert.match(workflow, /if: startsWith\(github\.ref, 'refs\/tags\/v'\)/)
  assert.match(workflow, /Checkout release source/)
  assert.match(workflow, /actions\/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333/)
  assert.match(workflow, /PORTABLE_UPDATE_SIGNING_KEY_B64/)
  assert.match(workflow, /PORTABLE_UPDATE_PUBLIC_KEY/)
  assert.match(workflow, /minisign-2\.0\.1-win64\.zip/)
  assert.match(workflow, /c96dba875b7b8ad9c0e5f1341182ee1854f03f8b0315dfd7faa39a9770297bf9/)
  assert.match(workflow, /-S -s \$keyPath/)
  assert.match(workflow, /-V -m \$asset -x "\$asset\.minisig" -P \$publicKey/)
  assert.match(workflow, /gh release create/)
  assert.match(workflow, /gh release edit \$tag --draft=false --latest/)
  assert.ok(workflow.includes("zhi-xing-release-assets/*"))
  assert.match(workflow, /app-data/)
  assert.match(workflow, /digitally_signed = \$false/)
  assert.match(workflow, /release_signature_scheme = \$releaseSignatureScheme/)
  assert.doesNotMatch(workflow, /tauri-plugin-updater|tauri-plugin-process/)
  assert.match(manifestBuilder, /release_tag/)
  assert.match(manifestBuilder, /minisign-ed25519/)
  assert.match(manifestBuilder, /assets: \{/)
  assert.match(manifestBuilder, /sha256,/)
  assert.ok(manifestBuilder.includes("/releases/download/"))
})


test('portable desktop updater verifies signed release assets and replaces only the executable with rollback', async () => {
  const rust = await readFile(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8')
  const workflow = await readFile(new URL('../.github/workflows/windows-portable.yml', import.meta.url), 'utf8')
  const workspace = await readFile(new URL('../src/modules/knowledge/components/KnowledgeWorkspace.tsx', import.meta.url), 'utf8')
  const sidebar = await readFile(new URL('../src/modules/knowledge/components/KnowledgeSidebar.tsx', import.meta.url), 'utf8')
  const updateDialog = await readFile(new URL('../src/modules/knowledge/components/DesktopUpdateDialog.tsx', import.meta.url), 'utf8')
  const dataDialog = await readFile(new URL('../src/modules/knowledge/components/DataManagementDialog.tsx', import.meta.url), 'utf8')

  assert.match(rust, /async fn check_portable_update\(\)/)
  assert.match(rust, /tauri::async_runtime::spawn_blocking\(\|\|/)
  assert.match(rust, /fn apply_portable_update\(/)
  const invokeHandler = rust.match(/\.invoke_handler\(tauri::generate_handler!\[([\s\S]*?)\]\)/)?.[1] ?? ''
  assert.match(invokeHandler, /\bcheck_portable_update\b/)
  assert.match(invokeHandler, /\bapply_portable_update\b/)
  assert.ok(rust.includes('format!("无法保留安全更新辅助脚本：{}", error.error)'))
  assert.doesNotMatch(rust, /\{error\.error\}/)
  assert.match(rust, /option_env!\("PORTABLE_UPDATE_PUBLIC_KEY"\)/)
  assert.match(rust, /latest\.json\.minisig/)
  assert.match(rust, /function Invoke-UpdateRequest/)
  assert.match(rust, /-TimeoutSec \$timeoutSeconds/)
  assert.match(rust, /overallTimeoutSeconds = if \(\$action -eq 'check'\) \{ 30 \} else \{ 300 \}/)
  assert.match(rust, /requestTimeoutSeconds = if \(\$action -eq 'check'\) \{ 12 \} else \{ 120 \}/)
  assert.match(rust, /ZhiXing\/updater/)
  assert.match(updateDialog, /UPDATE_CACHE_TTL_MS/)
  assert.match(updateDialog, /UPDATE_RETRY_COOLDOWN_MS/)
  assert.match(updateDialog, /localStorage/)
  assert.match(rust, /manifest_signature\.download_url -ne \(\$releaseBase \+ '\/latest\.json\.minisig'\)/)
  assert.doesNotMatch(rust, /manifest_signature\.download_url -ne \$manifestSignatureUrl/)
  assert.match(rust, /-V -m \$manifestPath -x \$manifestSignaturePath -P \$publicKey/)
  assert.match(rust, /-V -m \$downloadPath -x \$signaturePath -P \$publicKey/)
  assert.match(rust, /Get-FileHash -LiteralPath \$downloadPath -Algorithm SHA256/)
  assert.match(rust, /\[System\.IO\.File\]::Replace\(\$StagePath, \$TargetPath, \$BackupPath, \$true\)/)
  assert.match(rust, /\[System\.IO\.File\]::Replace\(\$BackupPath, \$TargetPath, \$failedExecutable, \$true\)/)
  assert.match(rust, /WaitForInputIdle\(30000\)/)
  assert.match(rust, /portable-update\.log/)
  assert.match(rust, /Write-UpdateLog/)
  assert.match(rust, /Start-Process -FilePath \$TargetPath -WorkingDirectory \$workingDirectory/)
  assert.match(rust, /Restarted the available application after update failure/)
  assert.doesNotMatch(rust, /app-data/)

  assert.match(workflow, /PORTABLE_UPDATE_PUBLIC_KEY: \$\{\{ vars\.PORTABLE_UPDATE_PUBLIC_KEY \}\}/)
  assert.match(workspace, /onPrepareDesktopUpdate=/)
  assert.doesNotMatch(workspace, /<DesktopUpdateDialog|showUpdateDialog/)
  assert.match(workspace, /await persistDraft\(\)/)
  assert.match(workspace, /dailyPersistRef\.current/)
  assert.doesNotMatch(sidebar, /检查更新|onCheckForUpdates/)
  assert.match(dataDialog, /<DesktopUpdatePanel/)
  assert.match(updateDialog, /check_portable_update/)
  assert.match(updateDialog, /export function DesktopUpdatePanel/)
  assert.match(updateDialog, /apply_portable_update/)
  assert.match(updateDialog, /!\/\^\\d\+\\\.\\d\+\\\.\\d\+\$\/\.test/)
  assert.match(updateDialog, /app-data/)
  assert.match(updateDialog, /Minisign Ed25519/)
})


test('embedded portable updater PowerShell is self-contained with complete anchored validators', async () => {
  const rust = await readFile(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8')
  const marker = 'const PORTABLE_UPDATE_POWERSHELL: &str = r#"'
  const start = rust.indexOf(marker)
  const end = rust.indexOf('\n"#;', start)
  assert.ok(start >= 0 && end > start, 'embedded PowerShell updater script must be present')
  const script = rust.slice(start + marker.length, end).replace(/^\r?\n/, '')

  assert.doesNotMatch(script, /tauri::Builder::default|#\[cfg\(test\)\]|fn completed_export_replaces/)
  assert.ok(script.includes("$publicKey -notmatch '^[A-Za-z0-9+/]{32,128}={0,2}$'"))
  assert.ok(script.includes("$currentVersion -notmatch '^[0-9]+\\.[0-9]+\\.[0-9]+$'"))
  assert.ok(script.includes("$latestVersion -notmatch '^[0-9]+\\.[0-9]+\\.[0-9]+$'"))
  assert.ok(script.includes("([string]$asset.sha256) -notmatch '^[a-fA-F0-9]{64}$'"))
})

test('desktop application versions stay aligned across npm, Tauri and Cargo manifests', async () => {
  const packageJson = await readJson('../package.json')
  const packageLock = await readJson('../package-lock.json')
  const desktop = await readJson('../src-tauri/tauri.conf.json')
  const cargo = await readFile(new URL('../src-tauri/Cargo.toml', import.meta.url), 'utf8')
  const cargoLock = await readFile(new URL('../src-tauri/Cargo.lock', import.meta.url), 'utf8')
  const cargoPackageVersion = cargo.match(/^version = "([^"]+)"/m)?.[1]
  const cargoLockVersion = cargoLock.match(/name = "zhi-xing"\s+version = "([^"]+)"/)?.[1]

  assert.equal(packageJson.version, desktop.version)
  assert.equal(packageLock.version, desktop.version)
  assert.equal(packageLock.packages[''].version, desktop.version)
  assert.equal(cargoPackageVersion, desktop.version)
  assert.equal(cargoLockVersion, desktop.version)
})


test('portable updater retains rollback until the frontend confirms readiness and stability', async () => {
  const rust = await readFile(new URL('../src-tauri/src/main.rs', import.meta.url), 'utf8')
  const app = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8')
  const workspace = await readFile(new URL('../src/modules/knowledge/components/KnowledgeWorkspace.tsx', import.meta.url), 'utf8')

  assert.match(rust, /confirm_portable_update_ready/)
  assert.match(rust, /validate_portable_update_ready_target/)
  assert.match(rust, /ZHI_XING_UPDATE_READY_PATH/)
  assert.match(rust, /ZHI_XING_UPDATE_READY_TOKEN/)
  assert.match(rust, /readinessTimeoutSeconds = 90/)
  assert.match(rust, /stabilityWindowSeconds = 10/)
  assert.match(rust, /Application readiness and stability checks passed; rollback image removed/)
  assert.match(rust, /Application-level readiness signal received/)
  assert.match(rust, /Updated application GUI message loop is idle/)
  assert.match(app, /confirm_portable_update_ready/)
  assert.match(app, /onReady=\{signalApplicationReady\}/)
  assert.match(workspace, /onReady\?: \(\) => void/)
  assert.match(workspace, /initialReadyReportedRef/)
  assert.match(workspace, /initialWorkspaceLoadComplete/)
  assert.match(workspace, /activeDocumentLoading/)
  assert.match(workspace, /editorBinding\?\.documentId !== selectedDocumentId/)
  assert.match(workspace, /editorBinding\.editor\.isDestroyed/)
})
