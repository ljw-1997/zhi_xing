#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{
    collections::HashMap,
    io::{Read, Write},
    path::{Path, PathBuf},
    fs::{self, File},
    process::Command,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tempfile::NamedTempFile;

const MAX_BACKUP_BYTES: u64 = 300 * 1024 * 1024;
const MAX_BACKUP_CHUNK_BYTES: usize = 512 * 1024;
const MAX_BASE64_CHUNK_BYTES: usize = ((MAX_BACKUP_CHUNK_BYTES + 2) / 3) * 4;
const MAX_PENDING_EXPORTS: usize = 1;
const MAX_PENDING_IMPORTS: usize = 1;

static NEXT_EXPORT_ID: AtomicU64 = AtomicU64::new(1);

struct PendingBackupExport {
    temporary_file: NamedTempFile,
    destination: PathBuf,
    bytes_written: u64,
}

#[derive(Default)]
struct BackupExportState {
    pending: Mutex<HashMap<String, PendingBackupExport>>,
}

struct PendingBackupImport {
    source_file: File,
    file_size: u64,
    bytes_read: u64,
}

#[derive(Default)]
struct BackupImportState {
    pending: Mutex<HashMap<String, PendingBackupImport>>,
}

fn validate_external_url(url: &str) -> Result<&str, String> {
    let candidate = url.trim();
    if candidate.is_empty() || candidate.len() > 2048 || candidate.chars().any(char::is_control) {
        return Err("外部链接为空、过长或包含控制字符。".to_string());
    }

    let (scheme, remainder) = candidate
        .split_once(':')
        .ok_or_else(|| "仅允许打开 http、https 或 mailto 链接。".to_string())?;
    match scheme.to_ascii_lowercase().as_str() {
        "http" | "https" => {
            let authority = remainder
                .strip_prefix("//")
                .ok_or_else(|| "网页链接格式无效。".to_string())?
                .split(['/', '?', '#'])
                .next()
                .unwrap_or_default();
            if authority.is_empty() {
                return Err("网页链接缺少主机名。".to_string());
            }
        }
        "mailto" => {
            if remainder.is_empty() || remainder.starts_with("//") {
                return Err("邮件链接地址无效。".to_string());
            }
        }
        _ => return Err("仅允许打开 http、https 或 mailto 链接。".to_string()),
    }

    Ok(candidate)
}

#[tauri::command]
fn open_external_url(url: String) -> Result<(), String> {
    let safe_url = validate_external_url(&url)?;

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("rundll32.exe")
            .arg("url.dll,FileProtocolHandler")
            .arg(safe_url)
            .spawn()
            .map(|_| ())
            .map_err(|error| format!("无法调用系统默认程序打开链接：{error}"))
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = safe_url;
        Err("当前桌面版本暂不支持打开外部链接。".to_string())
    }
}

fn new_export_token() -> String {
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let sequence = NEXT_EXPORT_ID.fetch_add(1, Ordering::Relaxed);
    format!("{timestamp:x}-{sequence:x}")
}


fn lock_imports<'a>(
    state: &'a State<'_, BackupImportState>,
) -> Result<std::sync::MutexGuard<'a, HashMap<String, PendingBackupImport>>, String> {
    state
        .pending
        .lock()
        .map_err(|_| "备份读取状态不可用，请重启知行后重试。".to_string())
}

fn read_backup_import_chunk_bytes(
    import: &mut PendingBackupImport,
) -> Result<Option<Vec<u8>>, String> {
    let remaining = import.file_size.saturating_sub(import.bytes_read);
    let read_capacity = (if remaining > MAX_BACKUP_CHUNK_BYTES as u64 {
        MAX_BACKUP_CHUNK_BYTES
    } else {
        remaining as usize + 1
    })
    .max(1);
    let mut buffer = vec![0; read_capacity];
    let bytes_read = import
        .source_file
        .read(&mut buffer)
        .map_err(|error| format!("读取所选备份文件失败：{error}"))?;

    if bytes_read == 0 {
        if import.bytes_read != import.file_size {
            return Err("所选备份文件在读取期间被截断。".to_string());
        }
        return Ok(None);
    }

    if bytes_read > MAX_BACKUP_CHUNK_BYTES
        || bytes_read as u64 > remaining
        || import.bytes_read.saturating_add(bytes_read as u64) > MAX_BACKUP_BYTES
    {
        return Err("所选备份文件在读取期间发生变化或超过 300 MB 安全上限。".to_string());
    }

    import.bytes_read += bytes_read as u64;
    buffer.truncate(bytes_read);
    Ok(Some(buffer))
}

fn validate_backup_import_size(file_size: u64) -> Result<(), String> {
    if file_size == 0 {
        return Err("所选备份文件为空。".to_string());
    }
    if file_size > MAX_BACKUP_BYTES {
        return Err("备份文件超过 300 MB 安全上限。".to_string());
    }
    Ok(())
}

fn lock_exports<'a>(
    state: &'a State<'_, BackupExportState>,
) -> Result<std::sync::MutexGuard<'a, HashMap<String, PendingBackupExport>>, String> {
    state
        .pending
        .lock()
        .map_err(|_| "备份写入状态不可用，请重启知行后重试。".to_string())
}

#[tauri::command]
async fn begin_backup_export(
    app: AppHandle,
    state: State<'_, BackupExportState>,
    suggested_name: String,
) -> Result<Option<String>, String> {
    if suggested_name.trim().is_empty()
        || suggested_name.len() > 128
        || suggested_name.contains('/')
        || suggested_name.contains('\\')
        || suggested_name.chars().any(char::is_control)
    {
        return Err("备份文件名无效。".to_string());
    }

    let selected = app
        .dialog()
        .file()
        .set_title("保存知行完整备份")
        .set_file_name(&suggested_name)
        .add_filter("知行 ZIP 备份", &["zip"])
        .blocking_save_file();

    let Some(selected_path) = selected else {
        return Ok(None);
    };

    let mut destination = selected_path
        .into_path()
        .map_err(|error| format!("无法读取所选备份路径：{error}"))?;
    let has_zip_extension = destination
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("zip"));
    if !has_zip_extension {
        destination.set_extension("zip");
    }

    let parent = destination
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .ok_or_else(|| "无法确定备份目标目录。".to_string())?;
    let temporary_file = NamedTempFile::new_in(parent)
        .map_err(|error| format!("无法在目标目录创建临时备份文件：{error}"))?;

    let token = new_export_token();
    let mut pending = lock_exports(&state)?;
    if pending.len() >= MAX_PENDING_EXPORTS {
        return Err("已有备份正在写入，请先完成或取消当前备份。".to_string());
    }
    pending.insert(
        token.clone(),
        PendingBackupExport {
            temporary_file,
            destination,
            bytes_written: 0,
        },
    );
    Ok(Some(token))
}

#[tauri::command]
async fn begin_backup_import(
    app: AppHandle,
    state: State<'_, BackupImportState>,
) -> Result<Option<(String, String, u64)>, String> {
    let selected = app
        .dialog()
        .file()
        .set_title("选择知行 ZIP 备份")
        .add_filter("知行 ZIP 备份", &["zip"])
        .blocking_pick_file();

    let Some(selected_path) = selected else {
        return Ok(None);
    };

    let path = selected_path
        .into_path()
        .map_err(|error| format!("无法读取所选备份路径：{error}"))?;
    let is_zip = path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("zip"));
    if !is_zip {
        return Err("请选择 .zip 格式的知行备份文件。".to_string());
    }

    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .filter(|name| {
            !name.is_empty()
                && name.chars().count() <= 255
                && !name.chars().any(char::is_control)
        })
        .ok_or_else(|| "所选备份文件名无效。".to_string())?
        .to_string();
    let source_file = File::open(&path)
        .map_err(|error| format!("无法打开所选备份文件：{error}"))?;
    let file_size = source_file
        .metadata()
        .map_err(|error| format!("无法读取所选备份文件信息：{error}"))?
        .len();
    validate_backup_import_size(file_size)?;

    let token = new_export_token();
    let mut pending = lock_imports(&state)?;
    if pending.len() >= MAX_PENDING_IMPORTS {
        return Err("已有备份正在读取，请先完成或取消当前恢复。".to_string());
    }
    pending.insert(
        token.clone(),
        PendingBackupImport {
            source_file,
            file_size,
            bytes_read: 0,
        },
    );
    Ok(Some((token, file_name, file_size)))
}

#[tauri::command]
fn read_backup_import_chunk(
    state: State<'_, BackupImportState>,
    token: String,
) -> Result<Option<String>, String> {
    let mut pending = lock_imports(&state)?;
    let result = {
        let import = pending
            .get_mut(&token)
            .ok_or_else(|| "备份读取会话不存在或已结束。".to_string())?;
        read_backup_import_chunk_bytes(import)
    };

    match result {
        Ok(Some(bytes)) => Ok(Some(BASE64.encode(bytes))),
        Ok(None) => Ok(None),
        Err(error) => {
            pending.remove(&token);
            Err(error)
        }
    }
}

#[tauri::command]
fn finish_backup_import(
    state: State<'_, BackupImportState>,
    token: String,
) -> Result<(), String> {
    let import = lock_imports(&state)?
        .remove(&token)
        .ok_or_else(|| "备份读取会话不存在或已结束。".to_string())?;
    if import.bytes_read != import.file_size {
        return Err("备份文件尚未完整读取，已取消导入。".to_string());
    }
    Ok(())
}

#[tauri::command]
fn abort_backup_import(
    state: State<'_, BackupImportState>,
    token: String,
) -> Result<(), String> {
    lock_imports(&state)?.remove(&token);
    Ok(())
}

#[tauri::command]
fn write_backup_export_chunk(
    state: State<'_, BackupExportState>,
    token: String,
    chunk_base64: String,
) -> Result<(), String> {
    if chunk_base64.is_empty() || chunk_base64.len() > MAX_BASE64_CHUNK_BYTES {
        return Err("备份数据块大小无效。".to_string());
    }
    let decoded = BASE64
        .decode(chunk_base64.as_bytes())
        .map_err(|_| "备份数据块编码无效。".to_string())?;
    if decoded.is_empty() || decoded.len() > MAX_BACKUP_CHUNK_BYTES {
        return Err("备份数据块超过安全上限。".to_string());
    }

    let mut pending = lock_exports(&state)?;
    let export = pending
        .get_mut(&token)
        .ok_or_else(|| "备份写入会话不存在或已结束。".to_string())?;
    let next_size = export
        .bytes_written
        .checked_add(decoded.len() as u64)
        .ok_or_else(|| "备份文件大小超出安全上限。".to_string())?;
    if next_size > MAX_BACKUP_BYTES {
        return Err("备份文件超过 300 MB 安全上限。".to_string());
    }

    export
        .temporary_file
        .write_all(&decoded)
        .map_err(|error| format!("写入备份文件失败：{error}"))?;
    export.bytes_written = next_size;
    Ok(())
}

#[tauri::command]
fn finish_backup_export(
    state: State<'_, BackupExportState>,
    token: String,
) -> Result<(), String> {
    let export = lock_exports(&state)?
        .remove(&token)
        .ok_or_else(|| "备份写入会话不存在或已结束。".to_string())?;

    persist_backup_export(export)
}

fn persist_backup_export(export: PendingBackupExport) -> Result<(), String> {
    if export.bytes_written == 0 {
        return Err("备份文件为空，已取消保存。".to_string());
    }
    export
        .temporary_file
        .as_file()
        .sync_all()
        .map_err(|error| format!("同步备份文件失败：{error}"))?;

    export
        .temporary_file
        .persist(&export.destination)
        .map_err(|error| format!("无法安全替换目标备份文件：{}", error.error))?;
    Ok(())
}

#[tauri::command]
fn abort_backup_export(
    state: State<'_, BackupExportState>,
    token: String,
) -> Result<(), String> {
    // Dropping NamedTempFile removes the incomplete temporary archive. This
    // command is deliberately idempotent so UI cleanup can safely retry.
    lock_exports(&state)?.remove(&token);
    Ok(())
}


const PORTABLE_UPDATE_PUBLIC_KEY: Option<&str> = option_env!("PORTABLE_UPDATE_PUBLIC_KEY");
const PORTABLE_UPDATE_POWERSHELL: &str = r#"
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$publicKey = $env:ZHI_XING_UPDATE_PUBLIC_KEY
$currentVersion = $env:ZHI_XING_CURRENT_VERSION
$action = $env:ZHI_XING_UPDATE_ACTION
$requestedVersion = $env:ZHI_XING_REQUESTED_VERSION
$archiveUrl = 'https://github.com/jedisct1/minisign/releases/download/2.0.1/minisign-2.0.1-win64.zip'
$expectedArchiveHash = 'c96dba875b7b8ad9c0e5f1341182ee1854f03f8b0315dfd7faa39a9770297bf9'
$root = Join-Path $env:TEMP ('zhi-xing-update-' + [guid]::NewGuid().ToString('N'))
$stagePath = $env:ZHI_XING_STAGE_PATH
try {
  if ([string]::IsNullOrWhiteSpace($publicKey)) { throw '更新签名公钥尚未配置。' }
  if ($publicKey -notmatch '^[A-Za-z0-9+/]{32,128}={0,2}
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(BackupExportState::default())
        .manage(BackupImportState::default())
        .invoke_handler(tauri::generate_handler![
            open_external_url,
            begin_backup_export,
            begin_backup_import,
            read_backup_import_chunk,
            finish_backup_import,
            abort_backup_import,
            write_backup_export_chunk,
            finish_backup_export,
            abort_backup_export,
            check_portable_update,
            apply_portable_update
        ])
        .run(tauri::generate_context!())
        .expect("failed to run 知行 desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn temporary_export(directory: &std::path::Path, destination: PathBuf, content: &[u8]) -> PendingBackupExport {
        let mut temporary_file = NamedTempFile::new_in(directory).expect("create temporary export");
        temporary_file.write_all(content).expect("write temporary export");
        PendingBackupExport {
            temporary_file,
            destination,
            bytes_written: content.len() as u64,
        }
    }

    #[test]
    fn external_link_validator_allows_only_http_https_and_mailto_urls() {
        assert_eq!(validate_external_url("https://example.com/path?q=1").unwrap(), "https://example.com/path?q=1");
        assert_eq!(validate_external_url("http://example.com").unwrap(), "http://example.com");
        assert_eq!(validate_external_url("mailto:person@example.com").unwrap(), "mailto:person@example.com");
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("data:text/html,hello").is_err());
        assert!(validate_external_url("https:///missing-host").is_err());
        assert!(validate_external_url("mailto:").is_err());
        assert!(validate_external_url("https://example.com\r\nheader").is_err());
        assert!(validate_external_url(&("https://".to_string() + &"a".repeat(2048))).is_err());
    }

    #[test]
    fn completed_export_replaces_an_existing_backup_file() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");

        let export = temporary_export(directory.path(), destination.clone(), b"complete backup");
        persist_backup_export(export).expect("persist completed backup");

        assert_eq!(fs::read(destination).expect("read persisted backup"), b"complete backup");
    }

    #[test]
    fn empty_export_does_not_replace_an_existing_backup_file() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");
        let temporary_file = NamedTempFile::new_in(directory.path()).expect("create empty export");

        let result = persist_backup_export(PendingBackupExport {
            temporary_file,
            destination: destination.clone(),
            bytes_written: 0,
        });

        assert!(result.is_err());
        assert_eq!(fs::read(destination).expect("read previous backup"), b"previous backup");
    }

    #[test]
    fn dropping_an_aborted_temporary_export_preserves_the_existing_backup() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");
        let export = temporary_export(directory.path(), destination.clone(), b"incomplete backup");

        drop(export);

        assert_eq!(fs::read(destination).expect("read previous backup"), b"previous backup");
    }

    fn temporary_import(content: &[u8], reported_size: u64) -> PendingBackupImport {
        let mut temporary_file = NamedTempFile::new().expect("create temporary import");
        temporary_file.write_all(content).expect("write temporary import");
        PendingBackupImport {
            source_file: temporary_file.reopen().expect("reopen temporary import"),
            file_size: reported_size,
            bytes_read: 0,
        }
    }

    #[test]
    fn native_import_reads_large_archives_in_ordered_bounded_chunks() {
        let content: Vec<u8> = (0..(MAX_BACKUP_CHUNK_BYTES + 188 * 1024))
            .map(|index| (index % 251) as u8)
            .collect();
        let mut import = temporary_import(&content, content.len() as u64);

        let first = read_backup_import_chunk_bytes(&mut import)
            .expect("read first chunk")
            .expect("first chunk exists");
        let second = read_backup_import_chunk_bytes(&mut import)
            .expect("read second chunk")
            .expect("second chunk exists");
        let end = read_backup_import_chunk_bytes(&mut import).expect("read end of file");

        assert_eq!(first.len(), MAX_BACKUP_CHUNK_BYTES);
        assert_eq!(second.len(), 188 * 1024);
        assert!(end.is_none());
        assert_eq!([first, second].concat(), content);
        assert_eq!(import.bytes_read, import.file_size);
    }

    #[test]
    fn native_import_rejects_files_truncated_after_selection() {
        let mut import = temporary_import(b"short", 12);
        let first = read_backup_import_chunk_bytes(&mut import)
            .expect("read available bytes")
            .expect("first chunk exists");
        assert_eq!(first, b"short");
        assert!(read_backup_import_chunk_bytes(&mut import)
            .expect_err("truncated file must fail")
            .contains("截断"));
    }

    #[test]
    fn native_import_rejects_files_that_grow_after_selection() {
        let mut import = temporary_import(b"expanded", 7);
        let error = read_backup_import_chunk_bytes(&mut import)
            .expect_err("grown file must fail");
        assert!(error.contains("发生变化"));
    }

    #[test]
    fn native_import_enforces_non_empty_three_hundred_megabyte_limit() {
        assert!(validate_backup_import_size(1).is_ok());
        assert!(validate_backup_import_size(0).is_err());
        assert!(validate_backup_import_size(MAX_BACKUP_BYTES).is_ok());
        assert!(validate_backup_import_size(MAX_BACKUP_BYTES + 1).is_err());
    }

}
) { throw '更新签名公钥格式无效。' }
  if ($currentVersion -notmatch '^[0-9]+\.[0-9]+\.[0-9]+
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(BackupExportState::default())
        .manage(BackupImportState::default())
        .invoke_handler(tauri::generate_handler![
            open_external_url,
            begin_backup_export,
            begin_backup_import,
            read_backup_import_chunk,
            finish_backup_import,
            abort_backup_import,
            write_backup_export_chunk,
            finish_backup_export,
            abort_backup_export
        ])
        .run(tauri::generate_context!())
        .expect("failed to run 知行 desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn temporary_export(directory: &std::path::Path, destination: PathBuf, content: &[u8]) -> PendingBackupExport {
        let mut temporary_file = NamedTempFile::new_in(directory).expect("create temporary export");
        temporary_file.write_all(content).expect("write temporary export");
        PendingBackupExport {
            temporary_file,
            destination,
            bytes_written: content.len() as u64,
        }
    }

    #[test]
    fn external_link_validator_allows_only_http_https_and_mailto_urls() {
        assert_eq!(validate_external_url("https://example.com/path?q=1").unwrap(), "https://example.com/path?q=1");
        assert_eq!(validate_external_url("http://example.com").unwrap(), "http://example.com");
        assert_eq!(validate_external_url("mailto:person@example.com").unwrap(), "mailto:person@example.com");
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("data:text/html,hello").is_err());
        assert!(validate_external_url("https:///missing-host").is_err());
        assert!(validate_external_url("mailto:").is_err());
        assert!(validate_external_url("https://example.com\r\nheader").is_err());
        assert!(validate_external_url(&("https://".to_string() + &"a".repeat(2048))).is_err());
    }

    #[test]
    fn completed_export_replaces_an_existing_backup_file() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");

        let export = temporary_export(directory.path(), destination.clone(), b"complete backup");
        persist_backup_export(export).expect("persist completed backup");

        assert_eq!(fs::read(destination).expect("read persisted backup"), b"complete backup");
    }

    #[test]
    fn empty_export_does_not_replace_an_existing_backup_file() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");
        let temporary_file = NamedTempFile::new_in(directory.path()).expect("create empty export");

        let result = persist_backup_export(PendingBackupExport {
            temporary_file,
            destination: destination.clone(),
            bytes_written: 0,
        });

        assert!(result.is_err());
        assert_eq!(fs::read(destination).expect("read previous backup"), b"previous backup");
    }

    #[test]
    fn dropping_an_aborted_temporary_export_preserves_the_existing_backup() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");
        let export = temporary_export(directory.path(), destination.clone(), b"incomplete backup");

        drop(export);

        assert_eq!(fs::read(destination).expect("read previous backup"), b"previous backup");
    }

    fn temporary_import(content: &[u8], reported_size: u64) -> PendingBackupImport {
        let mut temporary_file = NamedTempFile::new().expect("create temporary import");
        temporary_file.write_all(content).expect("write temporary import");
        PendingBackupImport {
            source_file: temporary_file.reopen().expect("reopen temporary import"),
            file_size: reported_size,
            bytes_read: 0,
        }
    }

    #[test]
    fn native_import_reads_large_archives_in_ordered_bounded_chunks() {
        let content: Vec<u8> = (0..(MAX_BACKUP_CHUNK_BYTES + 188 * 1024))
            .map(|index| (index % 251) as u8)
            .collect();
        let mut import = temporary_import(&content, content.len() as u64);

        let first = read_backup_import_chunk_bytes(&mut import)
            .expect("read first chunk")
            .expect("first chunk exists");
        let second = read_backup_import_chunk_bytes(&mut import)
            .expect("read second chunk")
            .expect("second chunk exists");
        let end = read_backup_import_chunk_bytes(&mut import).expect("read end of file");

        assert_eq!(first.len(), MAX_BACKUP_CHUNK_BYTES);
        assert_eq!(second.len(), 188 * 1024);
        assert!(end.is_none());
        assert_eq!([first, second].concat(), content);
        assert_eq!(import.bytes_read, import.file_size);
    }

    #[test]
    fn native_import_rejects_files_truncated_after_selection() {
        let mut import = temporary_import(b"short", 12);
        let first = read_backup_import_chunk_bytes(&mut import)
            .expect("read available bytes")
            .expect("first chunk exists");
        assert_eq!(first, b"short");
        assert!(read_backup_import_chunk_bytes(&mut import)
            .expect_err("truncated file must fail")
            .contains("截断"));
    }

    #[test]
    fn native_import_rejects_files_that_grow_after_selection() {
        let mut import = temporary_import(b"expanded", 7);
        let error = read_backup_import_chunk_bytes(&mut import)
            .expect_err("grown file must fail");
        assert!(error.contains("发生变化"));
    }

    #[test]
    fn native_import_enforces_non_empty_three_hundred_megabyte_limit() {
        assert!(validate_backup_import_size(1).is_ok());
        assert!(validate_backup_import_size(0).is_err());
        assert!(validate_backup_import_size(MAX_BACKUP_BYTES).is_ok());
        assert!(validate_backup_import_size(MAX_BACKUP_BYTES + 1).is_err());
    }

}
) { throw '当前应用版本格式无效。' }
  if ($action -notin @('check', 'apply')) { throw '不支持的更新操作。' }

  $null = New-Item -ItemType Directory -Path $root -Force
  $archivePath = Join-Path $root 'minisign.zip'
  $null = Invoke-WebRequest -UseBasicParsing -Uri $archiveUrl -OutFile $archivePath
  $actualArchiveHash = (Get-FileHash -LiteralPath $archivePath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actualArchiveHash -ne $expectedArchiveHash) { throw 'Minisign 工具包校验失败。' }

  $binDirectory = Join-Path $root 'bin'
  $null = Expand-Archive -LiteralPath $archivePath -DestinationPath $binDirectory -Force
  $minisignPath = Join-Path $binDirectory 'minisign-win64/x86_64/minisign.exe'
  if (-not (Test-Path -LiteralPath $minisignPath -PathType Leaf)) { throw '缺少受支持的 Windows x86_64 Minisign 工具。' }

  $manifestPath = Join-Path $root 'latest.json'
  $manifestSignaturePath = Join-Path $root 'latest.json.minisig'
  $manifestUrl = 'https://github.com/ljw-1997/zhi_xing/releases/latest/download/latest.json'
  $manifestSignatureUrl = $manifestUrl + '.minisig'
  $null = Invoke-WebRequest -UseBasicParsing -Uri $manifestUrl -OutFile $manifestPath
  $null = Invoke-WebRequest -UseBasicParsing -Uri $manifestSignatureUrl -OutFile $manifestSignaturePath

  & $minisignPath -V -m $manifestPath -x $manifestSignaturePath -P $publicKey -q
  if ($LASTEXITCODE -ne 0) { throw '更新清单的 Minisign 签名无效。' }

  $manifest = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($manifest.manifest_version -ne 1 -or
      $manifest.product -ne 'zhi-xing' -or
      $manifest.release_channel -ne 'stable' -or
      $manifest.platform -ne 'windows-x64' -or
      $manifest.architecture -ne 'x86_64' -or
      $manifest.package_type -ne 'portable') {
    throw '更新清单的产品、平台或发布通道不匹配。'
  }

  if ($manifest.manifest_signature.algorithm -ne 'minisign-ed25519' -or
      $manifest.manifest_signature.file_name -ne 'latest.json.minisig') {
    throw '更新清单的签名方案或签名文件名不匹配。'
  }

  $latestVersion = [string]$manifest.version
  if ($latestVersion -notmatch '^[0-9]+\.[0-9]+\.[0-9]+
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(BackupExportState::default())
        .manage(BackupImportState::default())
        .invoke_handler(tauri::generate_handler![
            open_external_url,
            begin_backup_export,
            begin_backup_import,
            read_backup_import_chunk,
            finish_backup_import,
            abort_backup_import,
            write_backup_export_chunk,
            finish_backup_export,
            abort_backup_export
        ])
        .run(tauri::generate_context!())
        .expect("failed to run 知行 desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn temporary_export(directory: &std::path::Path, destination: PathBuf, content: &[u8]) -> PendingBackupExport {
        let mut temporary_file = NamedTempFile::new_in(directory).expect("create temporary export");
        temporary_file.write_all(content).expect("write temporary export");
        PendingBackupExport {
            temporary_file,
            destination,
            bytes_written: content.len() as u64,
        }
    }

    #[test]
    fn external_link_validator_allows_only_http_https_and_mailto_urls() {
        assert_eq!(validate_external_url("https://example.com/path?q=1").unwrap(), "https://example.com/path?q=1");
        assert_eq!(validate_external_url("http://example.com").unwrap(), "http://example.com");
        assert_eq!(validate_external_url("mailto:person@example.com").unwrap(), "mailto:person@example.com");
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("data:text/html,hello").is_err());
        assert!(validate_external_url("https:///missing-host").is_err());
        assert!(validate_external_url("mailto:").is_err());
        assert!(validate_external_url("https://example.com\r\nheader").is_err());
        assert!(validate_external_url(&("https://".to_string() + &"a".repeat(2048))).is_err());
    }

    #[test]
    fn completed_export_replaces_an_existing_backup_file() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");

        let export = temporary_export(directory.path(), destination.clone(), b"complete backup");
        persist_backup_export(export).expect("persist completed backup");

        assert_eq!(fs::read(destination).expect("read persisted backup"), b"complete backup");
    }

    #[test]
    fn empty_export_does_not_replace_an_existing_backup_file() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");
        let temporary_file = NamedTempFile::new_in(directory.path()).expect("create empty export");

        let result = persist_backup_export(PendingBackupExport {
            temporary_file,
            destination: destination.clone(),
            bytes_written: 0,
        });

        assert!(result.is_err());
        assert_eq!(fs::read(destination).expect("read previous backup"), b"previous backup");
    }

    #[test]
    fn dropping_an_aborted_temporary_export_preserves_the_existing_backup() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");
        let export = temporary_export(directory.path(), destination.clone(), b"incomplete backup");

        drop(export);

        assert_eq!(fs::read(destination).expect("read previous backup"), b"previous backup");
    }

    fn temporary_import(content: &[u8], reported_size: u64) -> PendingBackupImport {
        let mut temporary_file = NamedTempFile::new().expect("create temporary import");
        temporary_file.write_all(content).expect("write temporary import");
        PendingBackupImport {
            source_file: temporary_file.reopen().expect("reopen temporary import"),
            file_size: reported_size,
            bytes_read: 0,
        }
    }

    #[test]
    fn native_import_reads_large_archives_in_ordered_bounded_chunks() {
        let content: Vec<u8> = (0..(MAX_BACKUP_CHUNK_BYTES + 188 * 1024))
            .map(|index| (index % 251) as u8)
            .collect();
        let mut import = temporary_import(&content, content.len() as u64);

        let first = read_backup_import_chunk_bytes(&mut import)
            .expect("read first chunk")
            .expect("first chunk exists");
        let second = read_backup_import_chunk_bytes(&mut import)
            .expect("read second chunk")
            .expect("second chunk exists");
        let end = read_backup_import_chunk_bytes(&mut import).expect("read end of file");

        assert_eq!(first.len(), MAX_BACKUP_CHUNK_BYTES);
        assert_eq!(second.len(), 188 * 1024);
        assert!(end.is_none());
        assert_eq!([first, second].concat(), content);
        assert_eq!(import.bytes_read, import.file_size);
    }

    #[test]
    fn native_import_rejects_files_truncated_after_selection() {
        let mut import = temporary_import(b"short", 12);
        let first = read_backup_import_chunk_bytes(&mut import)
            .expect("read available bytes")
            .expect("first chunk exists");
        assert_eq!(first, b"short");
        assert!(read_backup_import_chunk_bytes(&mut import)
            .expect_err("truncated file must fail")
            .contains("截断"));
    }

    #[test]
    fn native_import_rejects_files_that_grow_after_selection() {
        let mut import = temporary_import(b"expanded", 7);
        let error = read_backup_import_chunk_bytes(&mut import)
            .expect_err("grown file must fail");
        assert!(error.contains("发生变化"));
    }

    #[test]
    fn native_import_enforces_non_empty_three_hundred_megabyte_limit() {
        assert!(validate_backup_import_size(1).is_ok());
        assert!(validate_backup_import_size(0).is_err());
        assert!(validate_backup_import_size(MAX_BACKUP_BYTES).is_ok());
        assert!(validate_backup_import_size(MAX_BACKUP_BYTES + 1).is_err());
    }

}
) { throw '更新版本号无效。' }
  $releaseTag = 'v' + $latestVersion
  if ($manifest.release_tag -ne $releaseTag) { throw '更新标签与版本号不匹配。' }
  $releaseBase = 'https://github.com/ljw-1997/zhi_xing/releases/download/' + $releaseTag
  if ($manifest.manifest_signature.download_url -ne ($releaseBase + '/latest.json.minisig')) {
    throw '更新清单的版本化签名地址不匹配。'
  }
  if ($manifest.release_notes_url -ne ('https://github.com/ljw-1997/zhi_xing/releases/tag/' + $releaseTag)) {
    throw '更新说明地址不属于官方 Release。'
  }

  $executableName = 'zhi-xing-windows-x64-portable-v' + $latestVersion + '.exe'
  $asset = $manifest.assets.executable
  if ($asset.file_name -ne $executableName -or
      $asset.download_url -ne ($releaseBase + '/' + $executableName) -or
      $asset.signature_file -ne ($executableName + '.minisig') -or
      $asset.signature_url -ne ($releaseBase + '/' + $executableName + '.minisig') -or
      ([string]$asset.sha256) -notmatch '^[a-fA-F0-9]{64}
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(BackupExportState::default())
        .manage(BackupImportState::default())
        .invoke_handler(tauri::generate_handler![
            open_external_url,
            begin_backup_export,
            begin_backup_import,
            read_backup_import_chunk,
            finish_backup_import,
            abort_backup_import,
            write_backup_export_chunk,
            finish_backup_export,
            abort_backup_export
        ])
        .run(tauri::generate_context!())
        .expect("failed to run 知行 desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn temporary_export(directory: &std::path::Path, destination: PathBuf, content: &[u8]) -> PendingBackupExport {
        let mut temporary_file = NamedTempFile::new_in(directory).expect("create temporary export");
        temporary_file.write_all(content).expect("write temporary export");
        PendingBackupExport {
            temporary_file,
            destination,
            bytes_written: content.len() as u64,
        }
    }

    #[test]
    fn external_link_validator_allows_only_http_https_and_mailto_urls() {
        assert_eq!(validate_external_url("https://example.com/path?q=1").unwrap(), "https://example.com/path?q=1");
        assert_eq!(validate_external_url("http://example.com").unwrap(), "http://example.com");
        assert_eq!(validate_external_url("mailto:person@example.com").unwrap(), "mailto:person@example.com");
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("data:text/html,hello").is_err());
        assert!(validate_external_url("https:///missing-host").is_err());
        assert!(validate_external_url("mailto:").is_err());
        assert!(validate_external_url("https://example.com\r\nheader").is_err());
        assert!(validate_external_url(&("https://".to_string() + &"a".repeat(2048))).is_err());
    }

    #[test]
    fn completed_export_replaces_an_existing_backup_file() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");

        let export = temporary_export(directory.path(), destination.clone(), b"complete backup");
        persist_backup_export(export).expect("persist completed backup");

        assert_eq!(fs::read(destination).expect("read persisted backup"), b"complete backup");
    }

    #[test]
    fn empty_export_does_not_replace_an_existing_backup_file() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");
        let temporary_file = NamedTempFile::new_in(directory.path()).expect("create empty export");

        let result = persist_backup_export(PendingBackupExport {
            temporary_file,
            destination: destination.clone(),
            bytes_written: 0,
        });

        assert!(result.is_err());
        assert_eq!(fs::read(destination).expect("read previous backup"), b"previous backup");
    }

    #[test]
    fn dropping_an_aborted_temporary_export_preserves_the_existing_backup() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");
        let export = temporary_export(directory.path(), destination.clone(), b"incomplete backup");

        drop(export);

        assert_eq!(fs::read(destination).expect("read previous backup"), b"previous backup");
    }

    fn temporary_import(content: &[u8], reported_size: u64) -> PendingBackupImport {
        let mut temporary_file = NamedTempFile::new().expect("create temporary import");
        temporary_file.write_all(content).expect("write temporary import");
        PendingBackupImport {
            source_file: temporary_file.reopen().expect("reopen temporary import"),
            file_size: reported_size,
            bytes_read: 0,
        }
    }

    #[test]
    fn native_import_reads_large_archives_in_ordered_bounded_chunks() {
        let content: Vec<u8> = (0..(MAX_BACKUP_CHUNK_BYTES + 188 * 1024))
            .map(|index| (index % 251) as u8)
            .collect();
        let mut import = temporary_import(&content, content.len() as u64);

        let first = read_backup_import_chunk_bytes(&mut import)
            .expect("read first chunk")
            .expect("first chunk exists");
        let second = read_backup_import_chunk_bytes(&mut import)
            .expect("read second chunk")
            .expect("second chunk exists");
        let end = read_backup_import_chunk_bytes(&mut import).expect("read end of file");

        assert_eq!(first.len(), MAX_BACKUP_CHUNK_BYTES);
        assert_eq!(second.len(), 188 * 1024);
        assert!(end.is_none());
        assert_eq!([first, second].concat(), content);
        assert_eq!(import.bytes_read, import.file_size);
    }

    #[test]
    fn native_import_rejects_files_truncated_after_selection() {
        let mut import = temporary_import(b"short", 12);
        let first = read_backup_import_chunk_bytes(&mut import)
            .expect("read available bytes")
            .expect("first chunk exists");
        assert_eq!(first, b"short");
        assert!(read_backup_import_chunk_bytes(&mut import)
            .expect_err("truncated file must fail")
            .contains("截断"));
    }

    #[test]
    fn native_import_rejects_files_that_grow_after_selection() {
        let mut import = temporary_import(b"expanded", 7);
        let error = read_backup_import_chunk_bytes(&mut import)
            .expect_err("grown file must fail");
        assert!(error.contains("发生变化"));
    }

    #[test]
    fn native_import_enforces_non_empty_three_hundred_megabyte_limit() {
        assert!(validate_backup_import_size(1).is_ok());
        assert!(validate_backup_import_size(0).is_err());
        assert!(validate_backup_import_size(MAX_BACKUP_BYTES).is_ok());
        assert!(validate_backup_import_size(MAX_BACKUP_BYTES + 1).is_err());
    }

}
) {
    throw '更新 EXE 的文件名、下载地址、签名地址或 SHA-256 不符合预期。'
  }

  $available = ([version]$latestVersion) -gt ([version]$currentVersion)
  if ($action -eq 'check') {
    [ordered]@{
      current_version = $currentVersion
      latest_version = $latestVersion
      release_tag = $releaseTag
      update_available = $available
      release_notes_url = [string]$manifest.release_notes_url
      file_name = $executableName
    } | ConvertTo-Json -Compress -Depth 4
    exit 0
  }

  if (-not $available) { throw '当前版本已经是最新版本。' }
  if ($requestedVersion -ne $latestVersion) { throw '更新版本在检查后发生变化，请重新检查。' }
  $targetPath = $env:ZHI_XING_TARGET_PATH
  if ([string]::IsNullOrWhiteSpace($targetPath) -or
      [IO.Path]::GetFileName($targetPath) -ine 'zhi-xing.exe' -or
      -not (Test-Path -LiteralPath $targetPath -PathType Leaf)) {
    throw '当前程序路径不符合便携版更新要求。'
  }
  if ([string]::IsNullOrWhiteSpace($stagePath)) { throw '更新暂存路径缺失。' }
  $targetDirectory = [IO.Path]::GetFullPath([IO.Path]::GetDirectoryName($targetPath))
  $stageDirectory = [IO.Path]::GetFullPath([IO.Path]::GetDirectoryName($stagePath))
  if (-not [string]::Equals($targetDirectory, $stageDirectory, [StringComparison]::OrdinalIgnoreCase)) {
    throw '更新暂存文件必须与当前 EXE 位于同一目录。'
  }

  $downloadPath = Join-Path $root $executableName
  $signaturePath = Join-Path $root ($executableName + '.minisig')
  $null = Invoke-WebRequest -UseBasicParsing -Uri ([string]$asset.download_url) -OutFile $downloadPath
  $null = Invoke-WebRequest -UseBasicParsing -Uri ([string]$asset.signature_url) -OutFile $signaturePath
  $downloadInfo = Get-Item -LiteralPath $downloadPath
  if ($downloadInfo.Length -lt 1024 -or $downloadInfo.Length -gt 300MB) {
    throw '下载的 EXE 大小不在允许范围内。'
  }
  $actualExeHash = (Get-FileHash -LiteralPath $downloadPath -Algorithm SHA256).Hash.ToLowerInvariant()
  if ($actualExeHash -ne ([string]$asset.sha256).ToLowerInvariant()) { throw '更新 EXE 的 SHA-256 校验失败。' }

  & $minisignPath -V -m $downloadPath -x $signaturePath -P $publicKey -q
  if ($LASTEXITCODE -ne 0) { throw '更新 EXE 的 Minisign 签名无效。' }

  $null = Copy-Item -LiteralPath $downloadPath -Destination $stagePath -Force
  [ordered]@{
    prepared = $true
    version = $latestVersion
    stage_file = [IO.Path]::GetFileName($stagePath)
  } | ConvertTo-Json -Compress -Depth 3
}
catch {
  if (-not [string]::IsNullOrWhiteSpace($stagePath) -and (Test-Path -LiteralPath $stagePath)) {
    Remove-Item -LiteralPath $stagePath -Force -ErrorAction SilentlyContinue
  }
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
finally {
  if (Test-Path -LiteralPath $root) {
    Remove-Item -LiteralPath $root -Recurse -Force -ErrorAction SilentlyContinue
  }
}
"#;

const PORTABLE_UPDATE_HELPER_POWERSHELL: &str = r#"
param(
  [Parameter(Mandatory=$true)][string]$TargetPath,
  [Parameter(Mandatory=$true)][string]$StagePath,
  [Parameter(Mandatory=$true)][string]$BackupPath,
  [Parameter(Mandatory=$true)][int]$ParentProcessId
)
$ErrorActionPreference = 'Stop'
try {
  $parent = Get-Process -Id $ParentProcessId -ErrorAction SilentlyContinue
  if ($null -ne $parent) { $parent.WaitForExit() }
  if (-not (Test-Path -LiteralPath $TargetPath -PathType Leaf)) { throw '当前 EXE 不存在，已取消更新。' }
  if (-not (Test-Path -LiteralPath $StagePath -PathType Leaf)) { throw '已验证的更新暂存文件不存在。' }
  if (Test-Path -LiteralPath $BackupPath) { throw '更新回滚文件已存在，拒绝覆盖。' }

  [System.IO.File]::Replace($StagePath, $TargetPath, $BackupPath, $true)
  $workingDirectory = [IO.Path]::GetDirectoryName($TargetPath)
  $updatedProcess = Start-Process -FilePath $TargetPath -WorkingDirectory $workingDirectory -PassThru
  if ($updatedProcess.WaitForExit(20000)) {
    throw '新版本未能在启动观察期内保持运行，已触发回滚。'
  }

  Remove-Item -LiteralPath $BackupPath -Force -ErrorAction SilentlyContinue
  exit 0
}
catch {
  $failureMessage = $_.Exception.Message
  if (Test-Path -LiteralPath $BackupPath) {
    try {
      $failedExecutable = $TargetPath + '.failed-' + [guid]::NewGuid().ToString('N') + '.exe'
      [System.IO.File]::Replace($BackupPath, $TargetPath, $failedExecutable, $true)
      Remove-Item -LiteralPath $failedExecutable -Force -ErrorAction SilentlyContinue
    }
    catch {
      [Console]::Error.WriteLine('自动回滚失败：' + $_.Exception.Message)
      exit 2
    }
  }
  if (Test-Path -LiteralPath $StagePath) {
    Remove-Item -LiteralPath $StagePath -Force -ErrorAction SilentlyContinue
  }
  [Console]::Error.WriteLine($failureMessage)
  exit 1
}
finally {
  if (Test-Path -LiteralPath $PSCommandPath) {
    Remove-Item -LiteralPath $PSCommandPath -Force -ErrorAction SilentlyContinue
  }
}
"#;

fn configured_portable_update_public_key() -> Result<&'static str, String> {
    let key = PORTABLE_UPDATE_PUBLIC_KEY
        .map(str::trim)
        .filter(|key| !key.is_empty())
        .ok_or_else(|| "尚未配置自动更新公钥；请先完成仓库 PORTABLE_UPDATE_PUBLIC_KEY 配置并重新构建正式版本。".to_string())?;
    if key.len() < 32
        || key.len() > 128
        || !key
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'+' || byte == b'/' || byte == b'=')
    {
        return Err("内置自动更新公钥格式无效。".to_string());
    }
    Ok(key)
}

fn portable_current_executable() -> Result<PathBuf, String> {
    let executable = std::env::current_exe()
        .map_err(|error| format!("无法定位当前程序：{error}"))?;
    let file_name = executable
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "当前程序文件名无效。".to_string())?;
    if !file_name.eq_ignore_ascii_case("zhi-xing.exe") {
        return Err("自动更新仅支持官方 Windows 便携版 zhi-xing.exe。".to_string());
    }
    Ok(executable)
}

fn run_portable_update_script(
    action: &str,
    target_executable: &Path,
    stage_path: Option<&Path>,
    requested_version: Option<&str>,
) -> Result<String, String> {
    let public_key = configured_portable_update_public_key()?;
    let mut command = Command::new("powershell.exe");
    command
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            PORTABLE_UPDATE_POWERSHELL,
        ])
        .env("ZHI_XING_UPDATE_PUBLIC_KEY", public_key)
        .env("ZHI_XING_CURRENT_VERSION", env!("CARGO_PKG_VERSION"))
        .env("ZHI_XING_UPDATE_ACTION", action)
        .env("ZHI_XING_TARGET_PATH", target_executable)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped());
    if let Some(stage_path) = stage_path {
        command.env("ZHI_XING_STAGE_PATH", stage_path);
    }
    if let Some(version) = requested_version {
        command.env("ZHI_XING_REQUESTED_VERSION", version);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }

    let output = command
        .output()
        .map_err(|error| format!("无法启动 Windows 更新验证程序：{error}"))?;
    if !output.status.success() {
        let message = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if message.is_empty() {
            "更新检查或验证失败，请检查网络和发布配置后重试。".to_string()
        } else {
            format!("更新检查或验证失败：{message}")
        });
    }
    let result = String::from_utf8(output.stdout)
        .map_err(|_| "更新验证程序返回了无效文本。".to_string())?
        .trim()
        .to_string();
    if result.is_empty() {
        return Err("更新验证程序没有返回结果。".to_string());
    }
    Ok(result)
}

#[tauri::command]
fn check_portable_update() -> Result<String, String> {
    let executable = portable_current_executable()?;
    run_portable_update_script("check", &executable, None, None)
}

#[tauri::command]
fn apply_portable_update(app: AppHandle, version: String) -> Result<(), String> {
    if version.len() > 32
        || version.split('.').count() != 3
        || version
            .split('.')
            .any(|part| part.is_empty() || !part.bytes().all(|byte| byte.is_ascii_digit()))
    {
        return Err("更新版本号格式无效。".to_string());
    }

    let executable = portable_current_executable()?;
    let directory = executable
        .parent()
        .ok_or_else(|| "无法确定便携程序目录。".to_string())?;
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let process_id = std::process::id();
    let stage_path = directory.join(format!(
        ".zhi-xing-update-stage-{process_id}-{nonce}.exe"
    ));
    let backup_path = directory.join(format!(
        ".zhi-xing-update-rollback-{process_id}-{nonce}.exe"
    ));
    if stage_path.exists() || backup_path.exists() {
        return Err("更新临时文件名冲突，请稍后重试。".to_string());
    }

    let prepared = run_portable_update_script(
        "apply",
        &executable,
        Some(&stage_path),
        Some(&version),
    )?;
    if !prepared.contains("\"prepared\":true")
        || !stage_path.is_file()
        || fs::metadata(&stage_path).map(|metadata| metadata.len()).unwrap_or(0) < 1024
    {
        let _ = fs::remove_file(&stage_path);
        return Err("更新文件未能通过完整性检查，已取消替换。".to_string());
    }

    let mut helper = tempfile::Builder::new()
        .prefix("zhi-xing-updater-")
        .suffix(".ps1")
        .tempfile()
        .map_err(|error| {
            let _ = fs::remove_file(&stage_path);
            format!("无法创建安全更新辅助脚本：{error}")
        })?;
    helper
        .write_all(PORTABLE_UPDATE_HELPER_POWERSHELL.as_bytes())
        .and_then(|_| helper.as_file().sync_all())
        .map_err(|error| {
            let _ = fs::remove_file(&stage_path);
            format!("无法写入安全更新辅助脚本：{error}")
        })?;
    let (helper_file, helper_path) = helper.keep().map_err(|error| {
        let _ = fs::remove_file(&stage_path);
        format!("无法保留安全更新辅助脚本：{}", error.error)
    })?;
    drop(helper_file);

    let mut helper_command = Command::new("powershell.exe");
    helper_command
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-ExecutionPolicy",
            "Bypass",
            "-File",
        ])
        .arg(&helper_path)
        .arg(&executable)
        .arg(&stage_path)
        .arg(&backup_path)
        .arg(process_id.to_string());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        helper_command.creation_flags(0x08000000);
    }

    if let Err(error) = helper_command.spawn() {
        let _ = fs::remove_file(&stage_path);
        let _ = fs::remove_file(&helper_path);
        return Err(format!("无法启动独立更新辅助程序：{error}"));
    }

    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(500));
        app.exit(0);
    });
    Ok(())
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(BackupExportState::default())
        .manage(BackupImportState::default())
        .invoke_handler(tauri::generate_handler![
            open_external_url,
            begin_backup_export,
            begin_backup_import,
            read_backup_import_chunk,
            finish_backup_import,
            abort_backup_import,
            write_backup_export_chunk,
            finish_backup_export,
            abort_backup_export
        ])
        .run(tauri::generate_context!())
        .expect("failed to run 知行 desktop application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    fn temporary_export(directory: &std::path::Path, destination: PathBuf, content: &[u8]) -> PendingBackupExport {
        let mut temporary_file = NamedTempFile::new_in(directory).expect("create temporary export");
        temporary_file.write_all(content).expect("write temporary export");
        PendingBackupExport {
            temporary_file,
            destination,
            bytes_written: content.len() as u64,
        }
    }

    #[test]
    fn external_link_validator_allows_only_http_https_and_mailto_urls() {
        assert_eq!(validate_external_url("https://example.com/path?q=1").unwrap(), "https://example.com/path?q=1");
        assert_eq!(validate_external_url("http://example.com").unwrap(), "http://example.com");
        assert_eq!(validate_external_url("mailto:person@example.com").unwrap(), "mailto:person@example.com");
        assert!(validate_external_url("javascript:alert(1)").is_err());
        assert!(validate_external_url("data:text/html,hello").is_err());
        assert!(validate_external_url("https:///missing-host").is_err());
        assert!(validate_external_url("mailto:").is_err());
        assert!(validate_external_url("https://example.com\r\nheader").is_err());
        assert!(validate_external_url(&("https://".to_string() + &"a".repeat(2048))).is_err());
    }

    #[test]
    fn completed_export_replaces_an_existing_backup_file() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");

        let export = temporary_export(directory.path(), destination.clone(), b"complete backup");
        persist_backup_export(export).expect("persist completed backup");

        assert_eq!(fs::read(destination).expect("read persisted backup"), b"complete backup");
    }

    #[test]
    fn empty_export_does_not_replace_an_existing_backup_file() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");
        let temporary_file = NamedTempFile::new_in(directory.path()).expect("create empty export");

        let result = persist_backup_export(PendingBackupExport {
            temporary_file,
            destination: destination.clone(),
            bytes_written: 0,
        });

        assert!(result.is_err());
        assert_eq!(fs::read(destination).expect("read previous backup"), b"previous backup");
    }

    #[test]
    fn dropping_an_aborted_temporary_export_preserves_the_existing_backup() {
        let directory = tempdir().expect("create test directory");
        let destination = directory.path().join("backup.zip");
        fs::write(&destination, b"previous backup").expect("write previous backup");
        let export = temporary_export(directory.path(), destination.clone(), b"incomplete backup");

        drop(export);

        assert_eq!(fs::read(destination).expect("read previous backup"), b"previous backup");
    }

    fn temporary_import(content: &[u8], reported_size: u64) -> PendingBackupImport {
        let mut temporary_file = NamedTempFile::new().expect("create temporary import");
        temporary_file.write_all(content).expect("write temporary import");
        PendingBackupImport {
            source_file: temporary_file.reopen().expect("reopen temporary import"),
            file_size: reported_size,
            bytes_read: 0,
        }
    }

    #[test]
    fn native_import_reads_large_archives_in_ordered_bounded_chunks() {
        let content: Vec<u8> = (0..(MAX_BACKUP_CHUNK_BYTES + 188 * 1024))
            .map(|index| (index % 251) as u8)
            .collect();
        let mut import = temporary_import(&content, content.len() as u64);

        let first = read_backup_import_chunk_bytes(&mut import)
            .expect("read first chunk")
            .expect("first chunk exists");
        let second = read_backup_import_chunk_bytes(&mut import)
            .expect("read second chunk")
            .expect("second chunk exists");
        let end = read_backup_import_chunk_bytes(&mut import).expect("read end of file");

        assert_eq!(first.len(), MAX_BACKUP_CHUNK_BYTES);
        assert_eq!(second.len(), 188 * 1024);
        assert!(end.is_none());
        assert_eq!([first, second].concat(), content);
        assert_eq!(import.bytes_read, import.file_size);
    }

    #[test]
    fn native_import_rejects_files_truncated_after_selection() {
        let mut import = temporary_import(b"short", 12);
        let first = read_backup_import_chunk_bytes(&mut import)
            .expect("read available bytes")
            .expect("first chunk exists");
        assert_eq!(first, b"short");
        assert!(read_backup_import_chunk_bytes(&mut import)
            .expect_err("truncated file must fail")
            .contains("截断"));
    }

    #[test]
    fn native_import_rejects_files_that_grow_after_selection() {
        let mut import = temporary_import(b"expanded", 7);
        let error = read_backup_import_chunk_bytes(&mut import)
            .expect_err("grown file must fail");
        assert!(error.contains("发生变化"));
    }

    #[test]
    fn native_import_enforces_non_empty_three_hundred_megabyte_limit() {
        assert!(validate_backup_import_size(1).is_ok());
        assert!(validate_backup_import_size(0).is_err());
        assert!(validate_backup_import_size(MAX_BACKUP_BYTES).is_ok());
        assert!(validate_backup_import_size(MAX_BACKUP_BYTES + 1).is_err());
    }

}
