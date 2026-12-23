知行 Windows x64 便携版

本包支持 Windows 10 22H2 x64 / Windows 11 x64，需要系统安装 Microsoft Edge WebView2 Evergreen Runtime。请先完整解压到当前 Windows 用户具有写入权限的目录，再双击 zhi-xing.exe。不要只复制 EXE；每个便携副本都应保留自己的 app-data 文件夹。

截至 2026-12-23，当前正式 stable 版本为 v0.1.3。仍在 v0.1.1 或 v0.1.2 的用户首次升级时，建议从 GitHub Release 手动下载 v0.1.3 独立 EXE，完全退出旧程序后只替换 zhi-xing.exe，并保留原 app-data。旧版更新器曾出现暂存 EXE 留在目录、原程序版本未更新的情况；旧版本没有持久诊断日志，具体失败步骤尚未完全确认。

获取后续便携版
- 打开 GitHub 仓库 Actions → “Build Windows portable application”，选择最新一次针对 main 分支且成功的运行。
- 在运行页面底部 Artifacts 区域下载 zhi-xing-windows-x64-portable。GitHub Actions artifact 默认保留 14 天。
- Actions 下载的文件是外层归档 ZIP。先解压外层归档，取出其中版本化的 zhi-xing-windows-x64-portable-v*.zip 和同名 .sha256，再解压内部便携 ZIP。
- PR 构建仅用于临时测试；main 分支构建是短期开发 Artifact，默认保留 14 天。正式版本通过 GitHub Releases 发布，下载资产包括版本化 EXE、完整 ZIP、latest.json 和 Minisign 签名文件。正式版本通过 GitHub Releases 发布；请以 Releases 页面上的最新 stable 版本为准。

版本与文件完整性
- ZIP 名称包含应用版本，例如 zhi-xing-windows-x64-portable-v0.1.3.zip。
- ZIP 内使用 ASCII 文件名 `README.txt`、`release-manifest.json` 和 `app-data/`，以避免不同 Windows 解压器/代码页对中文 ZIP 条目名的误解码；`README.txt` 正文保留中文。release-manifest.json 记录应用版本、Windows x64 目标、源分支 commit、实际构建 commit、Actions 运行编号、构建时间、WebView2 前置条件及签名方案。
- 正式 Release 的 EXE、ZIP 和 latest.json 会各自附带 .minisig。应用内更新器必须使用嵌入应用的 Minisign 公钥验证签名，不能只相信下载 URL 或 SHA-256。Minisign 验证是更新来源校验，不是 Windows Authenticode 发布者签名。
- ZIP 同目录提供同名 .sha256 文件。发布/转移前可在 PowerShell 中运行：
  Get-FileHash .\zhi-xing-windows-x64-portable-v0.1.3.zip -Algorithm SHA256
  将输出的 Hash 与 .sha256 文件中的值逐字符比对；不一致时不要运行该 ZIP。
- release-manifest.json 的 release_channel 为 development-artifact 表示临时 CI 构建；stable 表示正式 tag 构建。无论哪种都不代表程序已通过 Windows 10 / 11 实机验收。

首次启动与云端数据
首次启动需要联网并使用现有知行账号登录。桌面版与网页版使用同一个云端 Supabase 账号和数据，但登录会话、本机草稿与缓存互相独立。成功同步到云端的笔记和日常记录可在两个入口之间共享。

请保留 app-data 文件夹。它包含 WebView 用户数据、登录会话、本机 IndexedDB 草稿和缓存；其中的本机数据不由应用加密。不要把它上传到公开网盘、发给他人或放在他人可访问的共享目录。复制整个便携目录会同时复制原有本机数据与会话，不应把它当作跨设备迁移方式。更新程序文件时，先退出应用，再替换 EXE 和说明文件，但保留原有 app-data。

本机数据重置（可选）
1. 先确认所有重要笔记和日常记录已成功同步到云端，并在“数据与备份”中另存完整 ZIP。
2. 单独检查未同步草稿、冲突提示和离线修改。云端 ZIP 不包含尚未上传的本机 IndexedDB 草稿；这些内容必须先恢复/同步，否则不要重置。
3. 完全退出知行（包括确认任务栏通知区域没有仍在运行的进程）。
4. 将 app-data 文件夹改名为 app-data.backup-YYYYMMDD-HHMMSS，不要立即永久删除。
5. 再启动 zhi-xing.exe，登录账号并确认应用建立了新的本机数据目录、云端笔记和日常记录可正常加载。若程序无法启动或数据不符合预期，退出程序并把备份目录恢复为 app-data。
6. 确认新环境正常且不再需要旧本机草稿后，再由你决定是否删除备份目录。

删除文件夹不等于安全擦除；本说明不承诺对 SSD、同步盘、备份软件或文件历史记录进行取证级擦除。若目录含敏感数据，应使用 Windows 账户权限和设备加密保护磁盘。

完整 ZIP 备份：登录后打开“数据与备份”，点击“保存完整 ZIP 备份”，在 Windows 原生保存对话框中选择目标位置。应用会先写入同一目录的临时文件，完成 ZIP 后再提交目标文件。恢复时在 Windows 原生文件选择对话框中选择 ZIP，等待校验通过，再按界面提示双重确认覆盖当前个人数据。路径只在 Rust 侧使用，文件会分块读入，并继续执行原有账号归属、SHA-256 / 文件关系校验。

运行环境
本版本依赖 Windows 上的 Microsoft Edge WebView2 Evergreen Runtime，且不会把 WebView2 Runtime 打包进 ZIP。若启动失败并提示缺少 WebView2，请从微软官方渠道安装 WebView2 Runtime。

当前 EXE 没有 Windows Authenticode 发布者签名，Windows SmartScreen 仍可能提示未知发布者。SHA-256 用于核对文件完整性；Minisign 用于验证官方 Release 资产及其来源，二者用途不同。v0.1.3 提供桌面内手动更新、Minisign 清单/EXE 验证、SHA-256 校验、同目录暂存、独立辅助进程、最多 30 秒旧进程退出等待、Windows GUI readiness 检测、持久日志和失败回滚。日志默认位于 %LOCALAPPDATA%\ZhiXing\updater\portable-update.log；LOCALAPPDATA 不可用时回退至 %TEMP%\ZhiXing\updater\portable-update.log。正式 Release 使用 Minisign Ed25519 验证官方更新来源；这不等同于 Windows Authenticode 发布者签名。更新只替换 EXE，不应触碰 app-data。
