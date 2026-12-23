import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Download, RefreshCw, ShieldCheck } from 'lucide-react'
import type { DesktopInvoke } from '../services/desktopBackupFiles'

type UpdateCheckResult = {
  current_version: string
  latest_version: string
  release_tag: string
  update_available: boolean
  release_notes_url: string
  file_name: string
}

type CachedUpdateCheck = {
  checkedAt: number | null
  attemptedAt: number
  result: UpdateCheckResult | null
}

type UpdateWindow = Window & {
  __TAURI__?: {
    core?: {
      invoke?: DesktopInvoke
    }
  }
}

const UPDATE_CACHE_KEY = 'zhi-xing:portable-update-check:v1'
const UPDATE_CACHE_TTL_MS = 6 * 60 * 60 * 1000
const UPDATE_RETRY_COOLDOWN_MS = 10 * 60 * 1000
let memoryUpdateCache: CachedUpdateCheck | null = null
let updateCheckInFlight: Promise<UpdateCheckResult> | null = null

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

function readCachedUpdateCheck(): CachedUpdateCheck | null {
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(UPDATE_CACHE_KEY)
  } catch {
    // Fall back to the in-memory cache when browser storage is unavailable.
  }
  const source = raw ? (() => {
    try { return JSON.parse(raw) as Partial<CachedUpdateCheck> } catch { return null }
  })() : memoryUpdateCache
  if (!source) return memoryUpdateCache

  const attemptedAt = typeof source.attemptedAt === 'number'
    ? source.attemptedAt
    : typeof source.checkedAt === 'number' ? source.checkedAt : 0
  if (!Number.isFinite(attemptedAt) || attemptedAt > Date.now() + 60_000) return null

  const checkedAt = source.checkedAt === null
    ? null
    : typeof source.checkedAt === 'number' && Number.isFinite(source.checkedAt)
      ? source.checkedAt
      : null
  if (checkedAt !== null && checkedAt > Date.now() + 60_000) return null

  let result: UpdateCheckResult | null = null
  if (source.result && typeof source.result === 'object') {
    try {
      result = parseUpdateResult(JSON.stringify(source.result))
    } catch {
      return null
    }
  } else if (source.result !== null && source.result !== undefined) {
    return null
  }
  if (checkedAt !== null && !result) return null

  const cache = { checkedAt, attemptedAt, result }
  memoryUpdateCache = cache
  return cache
}

function writeCachedUpdateCheck(cache: CachedUpdateCheck): void {
  memoryUpdateCache = cache
  try {
    window.localStorage.setItem(UPDATE_CACHE_KEY, JSON.stringify(cache))
  } catch {
    // In-memory caching remains available for the current app session.
  }
}

function requestUpdateCheck(): Promise<UpdateCheckResult> {
  if (!updateCheckInFlight) {
    updateCheckInFlight = (async () => {
      const raw = await getInvoke()('check_portable_update')
      return parseUpdateResult(raw)
    })().finally(() => {
      updateCheckInFlight = null
    })
  }
  return updateCheckInFlight
}

function formatCheckedAt(timestamp: number): string {
  return new Date(timestamp).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function DesktopUpdatePanel({
  onPrepareUpdate,
}: {
  onPrepareUpdate: () => Promise<boolean>
}) {
  const [initialCache] = useState(() => readCachedUpdateCheck())
  const [checking, setChecking] = useState(false)
  const [applying, setApplying] = useState(false)
  const [result, setResult] = useState<UpdateCheckResult | null>(initialCache?.result ?? null)
  const [lastCheckedAt, setLastCheckedAt] = useState<number | null>(initialCache?.checkedAt ?? null)
  const [error, setError] = useState('')

  async function checkForUpdates() {
    if (applying) return
    setChecking(true)
    setError('')
    writeCachedUpdateCheck({ checkedAt: lastCheckedAt, attemptedAt: Date.now(), result })
    try {
      const nextResult = await requestUpdateCheck()
      const checkedAt = Date.now()
      setResult(nextResult)
      setLastCheckedAt(checkedAt)
      writeCachedUpdateCheck({ checkedAt, attemptedAt: checkedAt, result: nextResult })
    } catch (checkError) {
      setError(getErrorMessage(checkError, '检查更新失败，请检查网络后重试。'))
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    const now = Date.now()
    const cacheIsFresh = initialCache?.checkedAt !== null && initialCache?.checkedAt !== undefined && now - initialCache.checkedAt < UPDATE_CACHE_TTL_MS
    const attemptedRecently = initialCache !== null && now - initialCache.attemptedAt < UPDATE_RETRY_COOLDOWN_MS
    if (!cacheIsFresh && !attemptedRecently) void checkForUpdates()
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

  return <section className="desktop-update-panel" aria-labelledby="desktop-update-title">
    <div className="desktop-update-panel-main">
      <div className="desktop-update-panel-copy">
        <div className="desktop-update-panel-title">
          <div className="desktop-update-icon"><RefreshCw size={17}/></div>
          <div>
            <h3 id="desktop-update-title">应用更新</h3>
            <span>Windows 桌面版</span>
          </div>
        </div>
        <p>仅接受官方 Release 中通过 Minisign Ed25519 验证的更新文件。</p>
      </div>

      <div className="desktop-update-panel-content">
        {result
          ? <div className="desktop-update-panel-version">
              <div className="desktop-update-panel-version-item"><span>当前版本</span><strong>{result.current_version}</strong></div>
              <div className="desktop-update-panel-version-item"><span>最新版本</span><strong>{result.latest_version}</strong></div>
              <p className={result.update_available ? 'desktop-update-available' : 'desktop-update-current'} role="status">
                {result.update_available
                  ? <><Download size={14}/>发现新版本 {result.release_tag}</>
                  : <><CheckCircle2 size={14}/>当前已是最新版本</>}
              </p>
            </div>
          : <div className="desktop-update-status" role="status">
              <RefreshCw size={15} className={checking ? 'desktop-update-spin' : ''}/>
              {checking ? '首次检查正在后台进行，其他功能可以继续使用。' : '尚未取得版本信息，可手动检查更新。'}
            </div>}

        <div className="desktop-update-actions">
          <button type="button" className="desktop-update-secondary" onClick={() => void checkForUpdates()} disabled={busy}>
            <RefreshCw size={13} className={checking ? 'desktop-update-spin' : ''}/>{checking ? '正在检查…' : lastCheckedAt ? '重新检查' : '检查更新'}
          </button>
          {result?.update_available && <button type="button" className="desktop-update-primary" onClick={() => void installUpdate()} disabled={busy}>
            <Download size={14}/>{applying ? '正在准备更新…' : '下载并安装'}
          </button>}
        </div>
      </div>
    </div>

    <div className="desktop-update-panel-meta">
      {lastCheckedAt && <span>上次成功检查：{formatCheckedAt(lastCheckedAt)}</span>}
      {checking && result && <span><RefreshCw size={11} className="desktop-update-spin"/>正在后台刷新</span>}
    </div>
    {error && <p className="desktop-update-error" role="alert"><AlertCircle size={14}/><span>{error}</span></p>}

    <div className="desktop-update-security">
      <ShieldCheck size={15}/>
      <p>更新只替换程序 EXE，不修改同目录的 <code>app-data</code>；签名验证失败、下载中断或目录不可写时，不会替换当前版本。若新版在启动观察期内退出，将自动恢复旧版本。</p>
    </div>
  </section>
}
