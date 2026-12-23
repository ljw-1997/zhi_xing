import { useEffect, useState, type ChangeEvent } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Archive, Database, Download, FileArchive, HardDrive, RefreshCw, Search, ShieldCheck, Trash2, Upload, X } from 'lucide-react'
import {
  createBackupZip, inspectBackup, loadKnowledgeUsage, resetPersonalData, restoreBackup,
  resumeBackupStorageRecovery,
  type BackupArchiveSink, type BackupRecoveryDecision, type BackupRestoreProgress, type KnowledgeUsage, type PreparedBackup,
} from '../services/backup'
import {
  readBackupStorageRecovery,
  readCachedBackupStorageRecovery,
  type BackupStorageRecovery,
} from '../services/backupRestoreRecovery'
import {
  removeScannedGarbageStorageObjects,
  scanOrphanKnowledgeStorageObjects,
  type GarbageStorageReason,
  type GarbageStorageScan,
} from '../services/attachmentCleanup'
import { chooseDesktopBackupFile, createDesktopBackupSink, isTauriDesktop } from '../services/desktopBackupFiles'
import { DesktopUpdatePanel } from './DesktopUpdateDialog'

type Props = {
  client: SupabaseClient
  userId: string
  onClose: () => void
  onNotify: (message: string, type: 'success' | 'error') => void
  onRestored: () => Promise<void>
  onPrepareDesktopUpdate?: () => Promise<boolean>
}

type BackupFileHandle = {
  createWritable: () => Promise<BackupArchiveSink>
}
type SaveFilePicker = (options: {
  suggestedName: string
  types: Array<{ description: string; accept: Record<string, string[]> }>
}) => Promise<BackupFileHandle>
type SaveFilePickerWindow = Window & { showSaveFilePicker?: SaveFilePicker }

function formatBytes(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '—'
  if (value < 1024) return value + ' B'
  const units = ['KB', 'MB', 'GB', 'TB']
  let amount = value / 1024
  let index = 0
  while (amount >= 1024 && index < units.length - 1) { amount /= 1024; index += 1 }
  return amount.toFixed(amount >= 100 ? 0 : 1) + ' ' + units[index]
}
function quotaState(bytes: number, quota: number): 'normal' | 'warning' | 'high' | 'critical' {
  const ratio = bytes / quota
  if (ratio >= .95) return 'critical'
  if (ratio >= .85) return 'high'
  if (ratio >= .70) return 'warning'
  return 'normal'
}

function cleanupReasonLabel(reason: GarbageStorageReason): string {
  switch (reason) {
    case 'missing-document': return '所属笔记已不存在'
    case 'unreferenced-embedded-media': return '正文已不再引用'
  }
}

export function DataManagementDialog({ client, userId, onClose, onNotify, onRestored, onPrepareDesktopUpdate }: Props) {
  const [busy, setBusy] = useState(false)
  const [usageLoading, setUsageLoading] = useState(true)
  const [usage, setUsage] = useState<KnowledgeUsage | null>(null)
  const [cleanupScan, setCleanupScan] = useState<GarbageStorageScan | null>(null)
  const [prepared, setPrepared] = useState<PreparedBackup | null>(null)
  const [fileName, setFileName] = useState('')
  const [restoreProgress, setRestoreProgress] = useState<BackupRestoreProgress | null>(null)
  const [pendingRecovery, setPendingRecovery] = useState<BackupStorageRecovery | null>(() => {
    try { return readCachedBackupStorageRecovery(userId) } catch { return null }
  })
  const [recoveryStatusError, setRecoveryStatusError] = useState(() => {
    try { readCachedBackupStorageRecovery(userId); return '' }
    catch (error) { return error instanceof Error ? error.message : '本机附件恢复任务缓存无效。' }
  })
  const [recoveryLoading, setRecoveryLoading] = useState(true)

  async function refreshPendingRecovery() {
    setRecoveryLoading(true)
    try {
      setPendingRecovery(await readBackupStorageRecovery(client, userId))
      setRecoveryStatusError('')
    } catch (error) {
      setRecoveryStatusError(error instanceof Error ? error.message : '无法读取云端附件恢复任务记录。')
    } finally {
      setRecoveryLoading(false)
    }
  }

  useEffect(() => { void refreshPendingRecovery() }, [client, userId])

  async function refreshUsage() {
    setUsageLoading(true)
    try { setUsage(await loadKnowledgeUsage(client, userId)) }
    catch (loadError) { onNotify('用量读取失败：' + (loadError instanceof Error ? loadError.message : '请检查网络后重试。'), 'error') }
    finally { setUsageLoading(false) }
  }
  useEffect(() => { void refreshUsage() }, [])

  async function scanStorageGarbage() {
    if (busy || recoveryLoading || pendingRecovery || recoveryStatusError) return
    setCleanupScan(null)
    setBusy(true)
    try {
      const result = await scanOrphanKnowledgeStorageObjects(client, userId)
      setCleanupScan(result)
      if (result.candidates.length === 0) {
        onNotify(
          result.deferredCount > 0
            ? '扫描完成，未发现可清理文件；已跳过目录结构未知或大小信息异常的对象。'
            : '扫描完成，未发现可安全清理的垃圾文件。',
          'success',
        )
      }
    } catch (scanError) {
      onNotify('扫描附件失败：' + (scanError instanceof Error ? scanError.message : '请检查网络和权限后重试。'), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function clearStorageGarbage() {
    if (busy || pendingRecovery || recoveryStatusError || !cleanupScan?.candidates.length) return
    const candidates = cleanupScan.candidates
    const estimatedBytes = candidates.reduce((sum, item) => sum + (item.sizeKnown ? item.size : 0), 0)
    const sizeHasUnknown = candidates.some((item) => !item.sizeKnown)
    const message = [
      '即将永久删除 ' + candidates.length + ' 个已识别为孤立或异常的附件对象。',
      '估算可释放空间：' + formatBytes(estimatedBytes) + (sizeHasUnknown ? '（部分对象大小未知，实际空间可能不同）' : '') + '。',
      '正常附件和正文仍引用的图片不会删除。请先确认所有设备上的笔记均已同步保存。',
      '清理操作无法撤销，是否继续？',
    ].join('\n')
    if (!window.confirm(message)) return

    setBusy(true)
    try {
      const removed = await removeScannedGarbageStorageObjects(
        client,
        userId,
        candidates.map((item) => item.path),
      )
      setCleanupScan(null)
      await refreshUsage()
      if (removed.length > 0) {
        const bytes = removed.reduce((sum, item) => sum + (item.sizeKnown ? item.size : 0), 0)
        onNotify('已清理 ' + removed.length + ' 个垃圾文件，估算释放 ' + formatBytes(bytes) + '。', 'success')
      } else {
        onNotify('清理前复核发现这些文件已不再符合清理条件，未删除任何对象。', 'success')
      }
    } catch (cleanupError) {
      onNotify('清理附件失败：' + (cleanupError instanceof Error ? cleanupError.message : '部分对象可能未删除，请重新扫描后检查。'), 'error')
      setCleanupScan(null)
      await refreshUsage()
    } finally {
      setBusy(false)
    }
  }

  async function createBackup() {
    if (busy || recoveryLoading || pendingRecovery || recoveryStatusError) return
    const suggestedName = 'zhi-xing-backup-' + new Date().toISOString().replace(/[:.]/g, '-') + '.zip'
    const desktop = isTauriDesktop()
    // Start the browser picker synchronously from the click handler so the
    // browser retains user activation. Tauri uses its own native save dialog.
    const picker = desktop ? undefined : (window as SaveFilePickerWindow).showSaveFilePicker
    const saveHandlePromise = picker
      ? picker.call(window, {
        suggestedName,
        types: [{ description: '知行 ZIP 备份', accept: { 'application/zip': ['.zip'] } }],
      })
      : null
    setBusy(true)
    let writer: BackupArchiveSink | null = null
    let successMessage = '备份已下载'
    try {
      if (desktop) {
        writer = await createDesktopBackupSink(suggestedName)
        if (!writer) return
        const result = await createBackupZip(client, userId, writer)
        if (result !== null) throw new Error('ZIP 文件未能写入目标文件。')
        successMessage = '备份已保存'
      } else if (saveHandlePromise) {
        const handle = await saveHandlePromise
        writer = await handle.createWritable()
        const result = await createBackupZip(client, userId, writer)
        if (result !== null) throw new Error('ZIP 文件未能写入目标文件。')
      } else {
        const blob = await createBackupZip(client, userId)
        if (!blob) throw new Error('当前浏览器未能生成 ZIP 下载文件。')
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = suggestedName
        document.body.appendChild(anchor); anchor.click(); anchor.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      }
      onNotify(successMessage, 'success')
    } catch (backupError) {
      await writer?.abort(backupError).catch(() => undefined)
      if (backupError instanceof DOMException && backupError.name === 'AbortError') return
      onNotify('备份失败：' + (backupError instanceof Error ? backupError.message : '请检查网络和存储权限。'), 'error')
    } finally { setBusy(false) }
  }

  async function prepareBackupFile(file: File) {
    const next = await inspectBackup(file, userId)
    setPrepared(next); setFileName(file.name)
    onNotify('备份校验通过', 'success')
  }

  async function chooseBackup(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    setPrepared(null); setFileName('')
    if (!file) return
    setBusy(true)
    try {
      await prepareBackupFile(file)
    } catch (inspectError) {
      onNotify('无法导入此备份：' + (inspectError instanceof Error ? inspectError.message : '文件校验失败。'), 'error')
    } finally { setBusy(false); event.target.value = '' }
  }

  async function chooseDesktopBackup() {
    setPrepared(null); setFileName('')
    setBusy(true)
    try {
      const file = await chooseDesktopBackupFile()
      if (!file) return
      await prepareBackupFile(file)
    } catch (inspectError) {
      onNotify('无法导入此备份：' + (inspectError instanceof Error ? inspectError.message : '文件校验失败。'), 'error')
    } finally { setBusy(false) }
  }

  async function runRestore() {
    if (!prepared || busy || recoveryLoading || pendingRecovery || recoveryStatusError) return
    const dailyRestoreMessage = prepared.restoreDailyRecords
      ? '日常记录也会按备份内容替换。'
      : '这是旧版备份，不包含日常记录；现有日常记录会保留。'
    if (!window.confirm('覆盖恢复会先校验并暂存备份附件，再替换当前知识库的笔记和文件夹。' + dailyRestoreMessage + '建议先下载一份当前完整备份。确定继续？')) return
    if (!window.confirm('最后确认：此操作会替换当前个人知识库，无法撤销。确定继续？')) return
    setBusy(true);
    setRestoreProgress(null)
    try {
      const result = await restoreBackup(client, userId, prepared, (progress) => setRestoreProgress(progress))
      await onRestored()
      setPrepared(null); setFileName('')
      await refreshPendingRecovery()
      const message = '覆盖恢复完成：' +
        result.documents + ' 篇笔记' +
        (result.dailyRecords === null ? '（旧版备份未包含日常记录，已保留现有记录）' : '、' + result.dailyRecords + ' 篇日常记录') +
        '、' + result.attachments + ' 个附件。' +
        (result.warnings.length ? ' 注意：' + result.warnings.join(' ') : '')
      onNotify(
        result.recoveryPending ? message + ' 请在本面板点击“继续整理附件”完成剩余步骤。' : message,
        result.recoveryPending || result.warnings.length > 0 ? 'error' : 'success',
      )
      await refreshUsage()
    } catch (restoreError) {
      await refreshPendingRecovery()
      try {
        if ((await readBackupStorageRecovery(client, userId))?.status === 'committed') await onRestored()
      } catch {
        // Keep the recovery prompt visible; the user can retry after reconnecting.
      }
      onNotify('恢复未完全完成：' + (restoreError instanceof Error ? restoreError.message : '请检查网络后重试。'), 'error')
    } finally { setBusy(false); setRestoreProgress(null) }
  }

  async function resumeStorageRecovery(decision?: BackupRecoveryDecision) {
    if (!pendingRecovery || busy) return
    if ((pendingRecovery.status === 'committing' || pendingRecovery.status === 'uploading') && !decision) return
    setBusy(true)
    try {
      const databaseCommitted = pendingRecovery.status === 'committed' || decision === 'database-committed'
      if (databaseCommitted) await onRestored()
      const result = await resumeBackupStorageRecovery(client, userId, decision)
      await refreshPendingRecovery()
      if (result.status === 'completed') {
        onNotify(result.message ?? '附件恢复任务已完成。', 'success')
        await refreshUsage()
      } else {
        onNotify(result.message ?? '附件恢复任务仍待处理。', 'error')
      }
    } catch (recoveryError) {
      await refreshPendingRecovery()
      onNotify('附件恢复任务未完成：' + (recoveryError instanceof Error ? recoveryError.message : '请检查网络后重试。'), 'error')
    } finally {
      setBusy(false)
    }
  }

  async function resetData() {
    if (busy || recoveryLoading || pendingRecovery || recoveryStatusError) return
    if (!window.confirm('这会永久删除当前账号的所有笔记、文件夹、日常记录和私有附件，且不会删除登录账号。建议先下载完整 ZIP 备份。是否继续？')) return
    if (!window.confirm('最后确认：知识库与日常记录数据将被清空，无法通过撤销恢复。')) return
    setBusy(true);
    try {
      const result = await resetPersonalData(client, userId)
      await onRestored()
      onNotify(result.warnings.length ? result.warnings.join(' ') : '个人数据已清空', 'success')
      setPrepared(null); setFileName('')
      await refreshUsage()
    } catch (resetError) {
      onNotify('清空失败：' + (resetError instanceof Error ? resetError.message : '请检查网络和权限。'), 'error')
    } finally { setBusy(false) }
  }

  const databaseQuota = 500 * 1024 * 1024
  const storageQuota = 1024 * 1024 * 1024
  const databaseValue = usage?.databaseBytes ?? usage?.databasePayloadBytes ?? 0
  const databaseSource = usage?.databaseBytesSource === 'project' ? 'Supabase 项目数据库大小' : '个人数据 JSON 载荷估算'
  const hasProjectDatabaseUsage = usage?.databaseBytesSource === 'project'
  const databaseState = usage && hasProjectDatabaseUsage ? quotaState(databaseValue, databaseQuota) : 'normal'
  const storageState = usage ? quotaState(usage.attachmentBytes, storageQuota) : 'normal'

  return <div className="dialog-backdrop data-manager-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose() }}>
    <section className="data-manager-dialog" role="dialog" aria-modal="true" aria-labelledby="data-manager-title">
      <header className="data-manager-header">
        <div className="data-manager-symbol"><ShieldCheck size={20}/></div>
        <div><h2 id="data-manager-title">应用与数据</h2><p>{isTauriDesktop() ? '应用更新、数据备份与个人空间管理。' : '数据备份、恢复与个人空间管理。'}</p></div>
        <button className="data-manager-close" onClick={onClose} disabled={busy} aria-label="关闭窗口" title="关闭窗口"><X size={18}/></button>
      </header>

      <div className="data-manager-body">
        {recoveryStatusError && <div className="backup-preview" role="alert">
          <b>无法读取附件恢复任务</b>
          <span>{recoveryStatusError}</span>
        </div>}
        {pendingRecovery && <div className="backup-preview" role="status">
          <b>{pendingRecovery.status === 'committed'
            ? '数据库已恢复，附件整理尚未完成'
            : pendingRecovery.status === 'cleanup-only'
              ? '上一次恢复未提交，暂存附件清理待完成'
              : pendingRecovery.status === 'uploading'
                ? '上一次附件上传中断，等待确认'
                : '上一次恢复中断，数据库提交状态待确认'}</b>
          <span>{pendingRecovery.status === 'committed'
            ? '恢复后的笔记数据已提交。暂存附件会保留到全部目标文件复制成功后，重试不会再次替换数据库。'
            : pendingRecovery.status === 'cleanup-only'
              ? '数据库事务未提交，原有数据和附件保持不变；可以安全重试清理本次上传的暂存文件。'
              : pendingRecovery.status === 'uploading'
                ? '任务在上传备份附件阶段中断，数据库尚未执行替换。请先确认启动恢复的设备已完全退出，再清理这次上传的暂存文件；不要在另一台设备仍执行上传时清理。'
                : '页面可能在数据库请求返回前中断。请先确认笔记、文件夹和日常记录是否已经替换，再选择后续动作。'}</span>
          <div className="backup-preview-actions">
            {pendingRecovery.status === 'uploading' ? (
              <button className="backup-replace" onClick={() => void resumeStorageRecovery('upload-abandoned')} disabled={busy || recoveryLoading}>确认上传已中断，清理暂存附件</button>
            ) : pendingRecovery.status === 'committing' ? <>
              <button className="backup-replace" onClick={() => void resumeStorageRecovery('database-committed')} disabled={busy || recoveryLoading}>确认数据库已恢复，继续附件整理</button>
              <button className="backup-replace" onClick={() => void resumeStorageRecovery('database-not-committed')} disabled={busy || recoveryLoading}>确认数据库未恢复，清理暂存文件</button>
            </> : <button className="backup-replace" onClick={() => void resumeStorageRecovery()} disabled={busy || recoveryLoading}>
              {pendingRecovery.status === 'committed' ? '继续整理附件' : '重试清理暂存附件'}
            </button>}
          </div>
        </div>}
        {isTauriDesktop() && onPrepareDesktopUpdate && <DesktopUpdatePanel onPrepareUpdate={onPrepareDesktopUpdate}/>}

        <section className="data-manager-group" aria-labelledby="data-manager-personal-title">
          <div className="data-manager-group-heading">
            <div className="data-manager-group-heading-main">
              <Database size={18}/>
              <div>
                <h3 id="data-manager-personal-title">我的个人数据</h3>
                <span>备份与恢复</span>
              </div>
            </div>
            <small>BACKUP &amp; RESTORE</small>
          </div>

          <div className="data-manager-card data-manager-action-card">
            <div className="data-manager-action-row">
              <div className="data-manager-action-icon"><Archive size={19}/></div>
              <div className="data-manager-action-copy">
                <b>完整备份</b>
                <span>将个人资料和附件导出为 ZIP 文件</span>
                <p>包含文件夹、笔记、日常记录、个人资料及私有附件，并附带文件清单与 SHA-256 校验。</p>
              </div>
              <button
                type="button"
                className="data-manager-button data-manager-button-primary"
                onClick={() => void createBackup()}
                disabled={busy || recoveryLoading || Boolean(pendingRecovery) || Boolean(recoveryStatusError)}
              >
                <Download size={16}/>{busy ? '正在处理…' : isTauriDesktop() ? '导出完整 ZIP' : '下载完整 ZIP'}
              </button>
            </div>
          </div>

          <div className="data-manager-card data-manager-action-card">
            <div className="data-manager-action-row">
              <div className="data-manager-action-icon"><Upload size={19}/></div>
              <div className="data-manager-action-copy">
                <b>恢复备份</b>
                <span>从本地备份恢复个人资料</span>
                <p>先校验账号、文件关系和 SHA-256，再预览数据并执行覆盖恢复。旧版备份不含日常记录时会保留现有记录。</p>
              </div>
              <div className="data-manager-action-control">
                {isTauriDesktop() ? (
                  <button
                    type="button"
                    className="data-manager-button data-manager-button-secondary"
                    disabled={busy || recoveryLoading || Boolean(pendingRecovery) || Boolean(recoveryStatusError)}
                    onClick={() => void chooseDesktopBackup()}
                  >
                    <FileArchive size={16}/><span>{fileName || '选择备份文件'}</span>
                  </button>
                ) : (
                  <label className="data-manager-file data-manager-button data-manager-button-secondary">
                    <FileArchive size={16}/><span>{fileName || '选择备份文件'}</span>
                    <input type="file" accept=".zip,application/zip" disabled={busy || recoveryLoading || Boolean(pendingRecovery) || Boolean(recoveryStatusError)} onChange={(event) => void chooseBackup(event)}/>
                  </label>
                )}
              </div>
            </div>

            {prepared && <div className="backup-preview data-manager-inline-preview">
              <b>备份校验通过 · {new Date(prepared.manifest.exported_at).toLocaleString('zh-CN')}</b>
              <span>{prepared.folders.length} 个文件夹 · {prepared.documents.length} 篇笔记 · {prepared.restoreDailyRecords ? prepared.dailyRecords.length + ' 篇日常记录' : '旧版备份不包含日常记录（恢复时保留现有记录）'} · {prepared.attachments.length} 个附件</span>
              <div className="backup-preview-actions">
                <button className="backup-replace" onClick={() => void runRestore()} disabled={busy || recoveryLoading || Boolean(pendingRecovery) || Boolean(recoveryStatusError)}>确认覆盖恢复</button>
              </div>
            </div>}
          </div>
        </section>

        <section className="data-manager-group" aria-labelledby="data-manager-cloud-title">
          <div className="data-manager-group-heading">
            <div className="data-manager-group-heading-main">
              <HardDrive size={18}/>
              <div>
                <h3 id="data-manager-cloud-title">云端存储</h3>
                <span>空间用量与存储维护</span>
              </div>
            </div>
            <button className="data-manager-refresh-button" onClick={() => void refreshUsage()} disabled={usageLoading || busy} aria-label="刷新用量" title="刷新用量">
              <RefreshCw size={15} className={usageLoading ? 'data-manager-refresh-spin' : ''}/>
              <span>刷新用量</span>
            </button>
          </div>

          {usageLoading
            ? <div className="data-manager-card data-manager-usage-loading" role="status">正在统计个人空间…</div>
            : usage ? <>
              <div className="data-manager-card data-manager-usage-card">
                <div className="data-manager-usage-row">
                  <div className="data-manager-action-icon"><Database size={19}/></div>
                  <div className="data-manager-usage-copy">
                    <b>数据库用量</b>
                    <span>{databaseSource}{hasProjectDatabaseUsage ? ' · 项目级统计' : ' · 不代表项目配额占比'}</span>
                  </div>
                  <strong className="data-manager-usage-value">{hasProjectDatabaseUsage ? formatBytes(databaseValue) + ' / 500 MB' : formatBytes(databaseValue)}</strong>
                </div>
                {hasProjectDatabaseUsage
                  ? <div className="usage-track"><i className={'usage-fill ' + databaseState} style={{ width: Math.min(100, databaseValue / databaseQuota * 100) + '%' }}/></div>
                  : <p className="data-manager-usage-source">当前展示个人数据 JSON 载荷估算，不代表 Supabase 项目数据库总量或配额占比。</p>}
              </div>

              <div className="data-manager-card data-manager-usage-card">
                <div className="data-manager-usage-row">
                  <div className="data-manager-action-icon"><Archive size={19}/></div>
                  <div className="data-manager-usage-copy">
                    <b>私有附件用量</b>
                    <span>{usage.attachmentCount} 个文件 · 1 GB 仅作参考</span>
                  </div>
                  <strong className="data-manager-usage-value">{formatBytes(usage.attachmentBytes)}</strong>
                </div>
                <div className="usage-track"><i className={'usage-fill ' + storageState} style={{ width: Math.min(100, usage.attachmentBytes / storageQuota * 100) + '%' }}/></div>
              </div>

              <div className="data-manager-usage-footnote">
                <span className="data-manager-usage-footnote-copy"><strong>附件仅统计本账号</strong> · {usage.folderCount} 个文件夹 · {usage.documentCount} 篇笔记 · {usage.dailyRecordCount} 篇日常记录</span>
                <div className="data-manager-cloud-links">
                  <a href="https://supabase.com/dashboard/project/nmaljzkxfaqnmwkdhscg/usage" target="_blank" rel="noreferrer">查看 Supabase Usage ↗</a>
                </div>
              </div>
            </> : <div className="data-manager-card data-manager-usage-loading" role="status">暂时无法读取用量，请刷新重试。</div>}

          <div className="data-manager-card data-manager-action-card data-manager-cleanup-card">
            <div className="data-manager-action-row">
              <div className="data-manager-action-icon"><ShieldCheck size={19}/></div>
              <div className="data-manager-action-copy">
                <b>存储清理</b>
                <span>扫描无效附件，检查原因与预计释放空间</span>
                <p>只清理经过安全识别和复核的对象；正常附件及正文仍引用的图片不会删除。</p>
              </div>
              <button type="button" className="data-manager-button data-manager-button-secondary"
                onClick={() => void scanStorageGarbage()}
                disabled={busy || recoveryLoading || Boolean(pendingRecovery) || Boolean(recoveryStatusError)}>
                <Search size={16}/>{busy ? '正在扫描…' : '开始扫描'}
              </button>
            </div>
            {cleanupScan && <div className="data-manager-cleanup-preview" role="status" aria-live="polite">
              {cleanupScan.candidates.length === 0
                ? <b>没有发现可清理文件</b>
                : <>
                  <div className="data-manager-cleanup-summary">
                    <b>{cleanupScan.candidates.length} 个可清理文件</b>
                    <span>预计释放 {formatBytes(cleanupScan.candidates.reduce((sum, item) => sum + (item.sizeKnown ? item.size : 0), 0))}</span>
                  </div>
                  <ul>
                    {cleanupScan.candidates.slice(0, 3).map((item) => <li key={item.path}>
                      <span title={item.name}>{item.name}</span>
                      <small>{cleanupReasonLabel(item.reason)} · {item.sizeKnown ? formatBytes(item.size) : '大小未知'}</small>
                    </li>)}
                  </ul>
                  {cleanupScan.candidates.length > 3 && <small>另有 {cleanupScan.candidates.length - 3} 个文件。</small>}
                  <div className="data-manager-cleanup-actions">
                    <button type="button" onClick={() => void clearStorageGarbage()} disabled={busy}><Trash2 size={14}/>确认清理</button>
                    <button type="button" onClick={() => setCleanupScan(null)} disabled={busy}>取消</button>
                  </div>
                </>}
              {cleanupScan.deferredCount > 0 && <small>已跳过 {cleanupScan.deferredCount} 个无法安全识别的对象。</small>}
            </div>}
          </div>
        </section>

        <div className="data-manager-card data-manager-danger">
          <div className="data-manager-danger-icon"><Trash2 size={19}/></div>
          <div className="data-manager-danger-copy">
            <b>重置个人数据</b>
            <span>永久清空笔记、文件夹、日常记录和当前账号附件；不会删除登录账号。</span>
          </div>
          <button type="button" className="data-manager-danger-button" onClick={() => void resetData()} disabled={busy || recoveryLoading || Boolean(pendingRecovery) || Boolean(recoveryStatusError)}>重置个人数据</button>
        </div>
        {busy && restoreProgress && <div className="data-manager-progress" role="status" aria-live="polite">
          <div className="data-manager-progress-heading">
            <span title={restoreProgress.fileName}>正在恢复 {restoreProgress.fileIndex}/{restoreProgress.fileCount} · {restoreProgress.fileName}</span>
            <b>{restoreProgress.stage === 'retrying' ? '自动重试' : restoreProgress.percent + '%'}</b>
          </div>
          <div className="data-manager-progress-track"><i style={{ width: restoreProgress.percent + '%' }}/></div>
          <small>{formatBytes(restoreProgress.uploadedBytes)} / {formatBytes(restoreProgress.totalBytes)}</small>
        </div>}
        {busy && <div className="data-manager-busy">{restoreProgress ? '正在分块上传附件并恢复数据，请勿关闭窗口或刷新页面…' : pendingRecovery ? '正在继续处理上一次附件恢复任务…' : '正在处理数据，请勿关闭窗口或刷新页面…'}</div>}
      </div>
    </section>
  </div>
}
