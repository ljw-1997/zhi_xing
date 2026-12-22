import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Download, RefreshCw, ShieldCheck, X } from 'lucide-react'
import type { DesktopInvoke } from '../services/desktopBackupFiles'

type UpdateCheckResult = {
  current_version: string
  latest_version: string
  release_tag: string
  update_available: boolean
  release_notes_url: string
  file_name: string
}

type UpdateWindow = Window & {
  __TAURI__?: {
    core?: {
      invoke?: DesktopInvoke
    }
  }
}

function getInvoke(): DesktopInvoke {
  const invoke = (window as UpdateWindow).__TAURI__?.core?.invoke
  if (typeof invoke !== 'function') {
    throw new Error('当前桌面运行环境未提供更新接口。')
  }
  return invoke
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim()) return error.message
  if (typeof error === 'string' && error.trim()) return error
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message
  }
  return fallback
}

function parseUpdateResult(value: unknown): UpdateCheckResult {
  if (typeof value !== 'string') {
    throw new Error('更新检查返回了无法识别的数据。')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    throw new Error('更新清单格式无效。')
  }
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof (parsed as UpdateCheckResult).current_version !== 'string' ||
    typeof (parsed as UpdateCheckResult).latest_version !== 'string' ||
    typeof (parsed as UpdateCheckResult).release_tag !== 'string' ||
    typeof (parsed as UpdateCheckResult).update_available !== 'boolean' ||
    typeof (parsed as UpdateCheckResult).file_name !== 'string' ||
    typeof (parsed as UpdateCheckResult).release_notes_url !== 'string'
  ) {
    throw new Error('更新清单缺少必需字段。')
  }
  const result = parsed as UpdateCheckResult
  if (!/^\d+\.\d+\.\d+$/.test(result.current_version) ||
      !/^\d+\.\d+\.\d+$/.test(result.latest_version) ||
      result.release_tag !== 'v' + result.latest_version ||
      result.file_name !== 'zhi-xing-windows-x64-portable-v' + result.latest_version + '.exe') {
    throw new Error('更新清单中的版本或文件名不符合预期。')
  }
  return result
}

export function DesktopUpdateDialog({
  onClose,
  onPrepareUpdate,
}: {
  onClose: () => void
  onPrepareUpdate: () => Promise<boolean>
}) {
  const [checking, setChecking] = useState(true)
  const [applying, setApplying] = useState(false)
  const [result, setResult] = useState<UpdateCheckResult | null>(null)
  const [error, setError] = useState('')

  async function checkForUpdates() {
    setChecking(true)
    setError('')
    setResult(null)
    try {
      const raw = await getInvoke()('check_portable_update')
      setResult(parseUpdateResult(raw))
    } catch (checkError) {
      setError(getErrorMessage(checkError, '检查更新失败，请检查网络后重试。'))
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    void checkForUpdates()
  }, [])

  async function installUpdate() {
    if (!result?.update_available || applying || checking) return
    const confirmed = window.confirm(
      '知行将先保存当前内容，然后下载并验证新版程序。应用会自动退出并重新启动。首次启动观察期间请保持程序运行。是否继续？',
    )
    if (!confirmed) return

    const saved = await onPrepareUpdate()
    if (!saved) return

    setApplying(true)
    setError('')
    try {
      await getInvoke()('apply_portable_update', { version: result.latest_version })
    } catch (applyError) {
      setError(getErrorMessage(applyError, '更新准备失败，当前版本未被替换。'))
      setApplying(false)
    }
  }

  const busy = checking || applying

  return <div
    className="dialog-backdrop desktop-update-backdrop"
    role="presentation"
    onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onClose()
    }}
  >
    <section className="desktop-update-dialog" role="dialog" aria-modal="true" aria-labelledby="desktop-update-title">
      <div className="desktop-update-heading">
        <div className="desktop-update-icon"><RefreshCw size={19}/></div>
        <button type="button" onClick={onClose} disabled={busy} aria-label="关闭更新窗口"><X size={18}/></button>
      </div>
      <p className="desktop-update-eyebrow">ZHIXING DESKTOP</p>
      <h2 id="desktop-update-title">检查应用更新</h2>
      <p className="desktop-update-intro">只接受官方 Release 中通过 Minisign Ed25519 验证的更新文件。</p>

      {checking
        ? <div className="desktop-update-status" role="status"><RefreshCw size={16} className="desktop-update-spin"/>正在验证官方更新清单…</div>
        : result
          ? <div className="desktop-update-version-card">
              <div><span>当前版本</span><strong>{result.current_version}</strong></div>
              <div><span>最新版本</span><strong>{result.latest_version}</strong></div>
              <p className={result.update_available ? 'desktop-update-available' : 'desktop-update-current'} role="status">
                {result.update_available
                  ? <><Download size={15}/>发现新版本 {result.release_tag}</>
                  : <><CheckCircle2 size={15}/>当前已是最新版本</>}
              </p>
            </div>
          : null}

      {error && <p className="desktop-update-error" role="alert"><AlertCircle size={15}/><span>{error}</span></p>}

      <div className="desktop-update-security">
        <ShieldCheck size={16}/>
        <p>更新只替换程序 EXE，不修改同目录的 <code>app-data</code>。辅助进程会先保留旧 EXE；若新版本在启动观察期内退出，将自动恢复旧版本。</p>
      </div>

      <div className="desktop-update-actions">
        <button type="button" className="desktop-update-secondary" onClick={() => void checkForUpdates()} disabled={busy}>
          <RefreshCw size={14}/>重新检查
        </button>
        {result?.update_available && <button type="button" className="desktop-update-primary" onClick={() => void installUpdate()} disabled={busy}>
          <Download size={15}/>{applying ? '正在准备更新…' : '下载并安装'}
        </button>}
      </div>
      <p className="desktop-update-footnote">签名验证失败、下载中断或目录不可写时，不会替换当前 EXE。</p>
    </section>
  </div>
}
