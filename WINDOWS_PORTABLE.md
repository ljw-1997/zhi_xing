# 知行 Windows 便携版

> **最新更新（2026-12-23）：** PR #66 最近一次代码验证提交 `5361d04b8ccef2524c29ea9db3c86329232e52a7`；后续只追加文档同步提交，尚未合并。最新 [Windows CI #173](https://github.com/ljw-1997/zhi_xing/actions/runs/51263080269) 和 [Web CI #90](https://github.com/ljw-1997/zhi_xing/actions/runs/51263080247) 均成功。新增 runner 集成测试已覆盖正常 ready、令牌错误、ready 超时及稳定窗口内退出四种情形，并检查 app-data 哨兵不变；生产 helper 临时脚本现以 UTF-8 BOM 写入以兼容 Windows PowerShell 5.1。该 CI 仍不替代 Windows 10/11 真机更新与回滚验收。PR #66 的正式签名/发布 job 按 pull_request 条件跳过，本轮没有创建新 Release；稳定版仍为 v0.1.3。

> 当前权威状态：2026-12-23。当前 stable 为 v0.1.3；PR #64 已合并。此处优先于下方历史开发快照和旧阶段说明。

## 当前稳定版本：v0.1.3

- 正式 Release：[知行 Windows 便携版 v0.1.3](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.3)。
- 当前 `main` HEAD：`58339430fe96ac52515eb2940efd8fb490fa54e2`；v0.1.3 是此前已发布的正式版本，PR #66 不会改写该 tag 或现有 Release 资产。
- PR #64：[更新器启动检测与失败恢复修复](https://github.com/ljw-1997/zhi_xing/pull/64)，已合并。
- v0.1.3 Release workflow：[run 51238315756](https://github.com/ljw-1997/zhi_xing/actions/runs/51238315756)，Windows 构建和签名/发布 job 均成功。
- PR Web CI / Windows CI：[51236664320](https://github.com/ljw-1997/zhi_xing/actions/runs/51236664320) / [51236664310](https://github.com/ljw-1997/zhi_xing/actions/runs/51236664310)，均成功；合并后 main Web CI / Windows 构建：[51238044266](https://github.com/ljw-1997/zhi_xing/actions/runs/51238044266) / [51238044455](https://github.com/ljw-1997/zhi_xing/actions/runs/51238044455)，均成功。
- Release 共 9 项资产：latest.json、独立 EXE、完整 ZIP，以及三者各自的 .minisig 和 .sha256 sidecar。docs/windows-portable/README.txt 的本轮源文档更新将在后续便携包构建时进入 ZIP；不会改写已发布的 v0.1.3 资产。
- [独立 EXE 下载](https://github.com/ljw-1997/zhi_xing/releases/download/v0.1.3/zhi-xing-windows-x64-portable-v0.1.3.exe)；[完整便携 ZIP 下载](https://github.com/ljw-1997/zhi_xing/releases/download/v0.1.3/zhi-xing-windows-x64-portable-v0.1.3.zip)。
- Minisign Ed25519 对 latest.json、EXE 和 ZIP 签名并在发布 job 中逐项验证；它不是 Authenticode，SmartScreen 仍可能显示未知发布者。

## v0.1.1 → v0.1.2 更新故障记录

- 用户从 v0.1.1 点击“下载更新”后，观察到程序目录生成了 v0.1.2 对应的 .zhi-xing-update-stage-...exe；再次打开仍是 v0.1.1，该暂存文件仍存在，未观察到 .zhi-xing-update-rollback-...exe。
- 根据 v0.1.1 源码，暂存 EXE 是在 SHA-256 和 Minisign 签名校验通过后复制生成的；下载和资产验证链路因此已走通至暂存阶段。
- 旧辅助脚本使用无超时的 WaitForExit() 等待旧进程退出，随后才执行 File.Replace()；旧版没有持久更新日志。
- 以上文件状态说明没有证据表明替换已完成，但不能区分辅助进程没有启动、等待旧进程未结束或其他早期辅助流程失败。根因尚未被旧版本日志证实。

## PR #64 / v0.1.3 更新器修复

- 父进程退出等待改为最多 30 秒；超时记录错误并取消替换。
- 替换 EXE 后启动新版本，通过 WaitForInputIdle(30000) 等待 Windows GUI message loop 就绪，并检查进程是否立即退出。该信号比“进程必须持续存活 20 秒”更贴近 GUI 初始化，但不等价于业务功能自检。
- 更新辅助过程写入持久日志：%LOCALAPPDATA%\ZhiXing\updater\portable-update.log；LOCALAPPDATA 不可用时回退到 %TEMP%\ZhiXing\updater\portable-update.log。
- 新版本启动失败时，尝试停止失败进程、恢复旧 EXE，并在安全条件下重新启动可用的旧版本。
- 更新过程只操作 EXE、暂存文件和回滚文件，不访问 app-data。
- CI 已对两个内嵌 PowerShell 脚本执行 AST 语法解析，并通过相关回归测试；尚不能替代真实 Windows 设备上的完整更新验收。

## 首次迁移建议

从 v0.1.1 或 v0.1.2 升级到 v0.1.3 时，建议采用手动替换方式，不再依赖旧版本的应用内更新器：

1. 从 [v0.1.3 Release](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.3) 下载独立 EXE。
2. 完全退出知行，确认任务栏通知区域没有仍运行的知行进程。
3. 用下载的新版 EXE 替换原来的 zhi-xing.exe。
4. **保留 EXE 同级原有 app-data 文件夹，不要删除、覆盖、重命名或重建。**
5. 启动后确认显示 v0.1.3、登录状态和云端数据正常。

完成首次迁移后，后续版本可以使用 v0.1.3 的应用内手动更新入口；该路径仍应通过真实设备更新与失败恢复测试。

## 更新器修复记录（历史）

- PR #57 合并：修复 PORTABLE_UPDATE_POWERSHELL 字符串内混入 Rust 代码和损坏的 PowerShell 正则，同时改进前端显示 Tauri string / object.message 错误。
- PR #58 合并：将 check_portable_update 与 apply_portable_update 注册到 tauri::generate_handler!，并增加 handler 注册回归测试。
- PR #64 合并：修复旧版本更新后的 GUI 启动观察逻辑，增加辅助日志、有限进程等待和失败恢复。
- v0.1.1 → v0.1.2 的现场故障根因尚未完全确认；v0.1.3 提供了新日志以便后续实机复现和诊断。

## 每次下载最新 main 开发便携包（仅供开发/回归，不是正式 Release）



1. 打开 [GitHub Actions — Build Windows portable application](https://github.com/ljw-1997/zhi_xing/actions/workflows/windows-portable.yml)。
2. 选择最近一次针对 `main` 的成功运行（不要选择 PR 的临时构建，除非明确测试 PR 版本）。
3. 在运行页面底部的 **Artifacts** 区域下载 `zhi-xing-windows-x64-portable`。
4. 解压 Actions 下载的外层 ZIP，取出内部版本化便携 ZIP 及对应 `.sha256`；再解压便携 ZIP 使用。artifact 默认保留 14 天，过期后需从更新的成功构建下载。



## 产品与架构边界

知行继续维护一个 React + TypeScript + Vite 业务前端，同时提供两个入口：

- 网页版：仅由 Cloudflare Pages 托管；GitHub Actions 只执行 Web CI，不再发布 GitHub Pages。
- Windows 便携版：Tauri 2 桌面窗口加载同一套 Vite 构建产物，通过 WebView2 在 Windows 上运行。

两个入口共用现有 Supabase Auth、PostgreSQL、Storage 和 Realtime；成功同步到云端的笔记、文件夹、标签、收藏/归档、日常记录和附件在两边共享。桌面端与浏览器端的登录会话、IndexedDB 本机草稿、缓存和 WebView 用户数据目录彼此独立。首次启动桌面版需要单独登录。

便携版不得替换或重定向网页版。Vite 前端统一使用根路径 `/`，Cloudflare Pages 与 Tauri WebView 共用同一套构建资源；桌面构建不依赖 GitHub Pages base path。

## 免费工具链

- Node.js 22、npm：沿用现有前端构建。
- Rust stable（最低版本遵循 Tauri 当前 MSRV）：编译 Windows 桌面外壳。
- Tauri 2.13.1 / tauri-build 2.8.1：桌面运行时与构建。
- GitHub Actions Windows runner：自动构建 x64 EXE、便携 ZIP 和 SHA-256。
- GitHub Releases：后续正式分发；不使用付费构建服务或付费主机。

当前构建通过临时执行 `@tauri-apps/cli@2.13.1`，不把 Tauri CLI 引入网页运行时依赖，也不改变网页依赖锁文件。Rust 依赖完整图固定在 `src-tauri/Cargo.lock`；Windows workflow 使用 `cargo metadata --locked`、`tauri build -- --locked` 和 `cargo test --locked`，防止 CI 静默更新依赖解析结果。

## 运行环境与便携目录

首阶段目标为 Windows 10 22H2 x64 和 Windows 11 x64。Tauri Windows WebView 使用系统安装的 Microsoft Edge WebView2 Evergreen Runtime；本分发不嵌入约百 MB 级的固定 WebView Runtime，因此不是面向完全未安装 WebView2 的离线裸机自包含包。

便携构建专用覆盖配置 `src-tauri/tauri.portable.conf.json` 设置：

```json
{
  "app": {
    "appDirectoriesOverride": "./app-data"
  }
}
```

相对路径解析到 EXE 所在目录。程序应将数据放入 EXE 同级的专用 `app-data` 子目录，而不是直接读写程序根目录。该配置只应用于便携构建，不放进通用 `tauri.conf.json`，避免开发构建和未来的安装式分发被迫写入程序目录。目标目录必须可写；只复制 EXE 而不复制整个便携目录不属于受支持的数据迁移方式。

因为 `app-data` 可能包含登录会话与未加密的 IndexedDB 草稿，便携目录应视为个人敏感数据。不要把它放入公共共享目录或未经保护的 U 盘；转移设备前应退出登录，并按需清除本机数据。应用本身不提供本机草稿加密。

更新便携程序时，先完全退出程序，只替换 EXE 和说明文件，保留既有 `app-data`。如需重置本机状态，必须先确认本机草稿和冲突均已恢复/同步，再另存云端 ZIP；随后退出程序，把 `app-data` 改名为带时间戳的备份目录，重新启动并确认新数据目录、登录与云端数据正常后，再决定是否删除旧目录。云端 ZIP 不包含尚未上传的 IndexedDB 草稿。不要在程序运行时移动目录；删除文件不代表 SSD/同步盘/历史备份中的数据被安全擦除。

## Supabase 与生产安全

- 只复用当前前端 Supabase URL 与 Publishable Key。
- 不在桌面二进制中放入 Secret Key、service_role Key、数据库密码或任何服务端凭据。
- 不为桌面版新建 Supabase 项目，不迁移数据，不修改生产 Auth、RLS、Storage policy、Realtime policy 或数据库 schema。
- Tauri 应用来源与网页版不同，桌面端 Auth、REST、Storage、TUS 上传和 Realtime WebSocket 必须真实验收；如遇 CORS 或 redirect 问题，先定位具体来源，不通过扩大数据库权限或放宽 RLS 来规避。
- 桌面端通过 `withGlobalTauri: true` 仅使用 Tauri Core `invoke` 调用窄范围的备份命令；没有注册 `plugin-fs` / Shell，也不开放文件系统 capability。保存与打开对话框均由 Rust 侧 `tauri-plugin-dialog` 执行，文件系统路径仅留在 Rust。前端只接收不透明传输 ID、文件名/大小和受限分块数据，不接收或指定路径。
- 原生恢复每次最多读取 512 KiB，通过 Base64 分块返回；单文件上限为 300 MiB。前端重建为 `File` 后继续调用现有 `inspectBackup`，原 ZIP 格式、账号归属、清单/文件关系与 SHA-256 校验逻辑不变。取消、读取错误、文件在读取期间大小变化都会释放 Rust 读取会话。
- Windows 生产 WebView origin 固定为 `http://tauri.localhost`（`app.windows[0].useHttpsScheme=false`）；不要随意切换到 HTTPS scheme，因为 origin 改变会导致 WebView 的 IndexedDB、Cookies 和 LocalStorage 使用新的存储空间。
- 桌面生产与开发 CSP 的 `connect-src` 显式包含 Tauri IPC 所需的 `ipc:` 和 `http://ipc.localhost`；Supabase 网络域名仍收敛到当前项目 API host、TUS 直连 Storage host 与 Realtime WebSocket，不使用通配域名。
- Windows workflow 运行 `scripts/verify-desktop-supabase-origin.mjs`，以 `http://tauri.localhost` 作为 Origin，对 Auth password sign-in、PostgREST、Storage 标准上传、TUS 创建/分块/续传探测执行只读 CORS 预检，并进行一次 Realtime WebSocket upgrade 握手。仅使用 Publishable Key，不登录、不加入频道、不读取或修改用户数据。
- 当前登录界面只使用邮箱/密码 `signInWithPassword`，不产生 Auth redirect。未来若加入 Magic Link、OTP、OAuth 或邮件密码重置回跳，需先在 Supabase Auth Redirect URLs 中精确加入 `http://tauri.localhost/**`；本阶段没有修改生产 Auth URL 配置。

## 构建

开发机前置条件：Node.js 22、Rust stable、Rust MSVC 工具链、Visual Studio Build Tools 的 C++ 桌面开发组件与 Windows SDK、WebView2 Runtime。

```powershell
npm ci
npm test
npm run typecheck

# 开发模式（会启动 Vite dev server）
npm run desktop:dev

# 构建便携 EXE（只对该构建使用 app-data 相对目录）
npm run desktop:build:portable
```

构建结果位于 `src-tauri/target/release/zhi-xing.exe`。Windows CI 依据 `tauri.conf.json` 的版本生成带版本号的 ZIP 文件名，例如 `zhi-xing-windows-x64-portable-v0.1.0.zip`。包内条目名使用 ASCII（`zhi-xing.exe`、`README.txt`、`release-manifest.json`、`app-data/`），避免 ZIP 文件名受 Windows 区域代码页影响；`README.txt` 正文保留中文。manifest 记录应用版本、PR head source commit、实际检出的 build commit、workflow run、目标平台、WebView2 前置条件、Minisign 发布签名方案及未使用 Authenticode 的状态。PR 构建中 source/build commit 可能不同；main push 构建中二者相同。ZIP 同目录生成 `.sha256` sidecar，runner 会重新解压并检查必需文件、manifest provenance 与 sidecar 内容。PR/main push 上传保留 14 天的开发 Artifact；vX.Y.Z 标签则在构建与签名验证全部成功后，由独立发布 job 创建正式 GitHub Release。桌面端完整备份的保存与恢复均使用 Windows 原生文件对话框：保存由 Rust 在目标目录使用临时文件并在完成后原子提交；恢复由 Rust 在本地打开用户选中的 ZIP 并通过受限分块送入现有 ZIP inspector。

## 正式 Release 与更新清单（Phase 1）

本阶段建立发布链路，不代表应用内自动更新已可用。

### Release 触发与版本规则

- 只有推送 v* 标签才会进入正式发布 job；普通 PR 与 main push 仍只上传保留 14 天的开发 Artifact。
- 标签必须与 src-tauri/tauri.conf.json 中的三段式版本完全一致。例如版本为 0.2.0 时，只接受标签 v0.2.0；不匹配时 Windows 构建失败，不发布 Release。
- 正式发布 job 先完成 Windows x64 构建、单元测试、依赖审计、类型检查、桌面 Origin 检查和 Rust 临时文件替换测试，之后才签名及创建 GitHub Release。
- 同一标签已公开发布后，流水线拒绝覆盖；修复或再次发布必须递增应用版本并使用新标签。已有未发布 Draft 可在重跑 workflow 时续传资产。

### Release 资产

正式 Release 将包含：

- zhi-xing-windows-x64-portable-vX.Y.Z.exe：单个便携 EXE，供后续客户端更新器下载并替换。
- zhi-xing-windows-x64-portable-vX.Y.Z.zip 及 SHA-256：首次下载、手动恢复和完整便携目录重建。
- latest.json：应用版本、Windows x64 平台、资产 URL 和 SHA-256；客户端固定获取地址为 https://github.com/ljw-1997/zhi_xing/releases/latest/download/latest.json。
- EXE、ZIP、latest.json 各自的 .minisig；签名算法为 Minisign Ed25519。另提供 SHA-256 sidecar 便于人工核对。

CI 使用固定版本的 Minisign Windows 工具，并先核验其发行 ZIP 的 SHA-256，再对三个发布资产签名并使用仓库公钥执行验证。签名失败、资产缺失或签名密钥未配置时，Release 不会发布。

### 一次性配置免费签名密钥

密钥对已生成并配置到 GitHub Actions。以下命令仅供未来轮换密钥或灾难恢复时参考；私钥只能保存在安全位置：

~~~powershell
minisign -G -E -W -s zhi-xing-update.key -p zhi-xing-update.pub

# 取公钥文件最后一行的裸 Base64 值（不是整份 pub 文件）
$publicKey = (Get-Content .\zhi-xing-update.pub | Select-Object -Last 1).Trim()

# 把私钥文件整体编码为单行 Base64，复制到 GitHub Actions Secret
$secretBase64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes(".\zhi-xing-update.key"))
~~~

在 GitHub 仓库 Settings → Secrets and variables → Actions 中配置：

- Repository secret：PORTABLE_UPDATE_SIGNING_KEY_B64，值为上面的 $secretBase64。
- Repository variable：PORTABLE_UPDATE_PUBLIC_KEY，值为上面的 $publicKey（只放公钥的 Base64 行）。

私钥只放入 GitHub Secret，并在本地离线安全备份；绝不能提交到仓库、Artifact、Release 或聊天。不要把私钥交给任何客户端。公钥可以公开；当前 v0.1.3 客户端已在构建时嵌入公钥，用于验证下载的 latest.json 和 EXE。签名私钥仅用于 GitHub Release workflow，绝不进入客户端。

### 与 Windows 发布者签名的区别

Minisign Ed25519 用于让知行客户端验证“更新文件来自受信任的发布密钥且未被篡改”。它不是 Windows Authenticode 代码签名。因此 release-manifest.json 中的 digitally_signed 仍为 false，Windows SmartScreen 仍可能提示未知发布者；本阶段不购买代码签名证书。

v0.1.0 已于 2026-12-22 发布，但其内置更新检查脚本有运行时缺陷，且缺少更新命令的 Tauri invoke handler 注册。PR #57 / #58 已修复上述问题，修复版本已通过 v0.1.1 正式 Release 发布；不要使用 v0.1.0 的应用内更新入口。

**数据目录保护：** Release 构建只将新 EXE 作为独立资产；自动更新实施阶段必须只替换 EXE，严禁删除、覆盖、重命名或重新创建现有 app-data。更新失败时保留旧 EXE 供回滚。

## 应用内便携更新（Phase 2）

当前 Windows 桌面版提供由用户主动触发的手动更新入口；网页版不显示该入口，也不执行后台静默检查或静默安装。

更新流程和信任边界：

1. 客户端从固定 GitHub Releases 地址获取 latest.json 及其 .minisig；先使用构建时嵌入的 PORTABLE_UPDATE_PUBLIC_KEY 和固定 SHA-256 校验的 Minisign 2.0.1 工具验证清单签名，验证前不会信任清单中的下载地址。
2. 清单必须匹配知行产品、stable 发布通道、Windows x64 / x86_64、严格 vX.Y.Z 标签和版本化 EXE 文件名；下载地址和签名地址必须与仓库 Release 固定路径完全一致。
3. 安装前先保存当前笔记或日常记录。客户端下载 EXE 与 .minisig，分别验证 SHA-256 和 Minisign 签名；验证通过后只将 EXE 暂存到当前程序目录。
4. 独立 PowerShell 辅助进程等待旧主程序退出，最长 30 秒；之后通过同目录的 .NET File.Replace 原子替换 zhi-xing.exe，并保留旧 EXE。启动新版本后，使用 WaitForInputIdle(30000) 等待 Windows GUI message loop 就绪，并检查进程是否立即退出。
5. 更新辅助进程将步骤、错误和回滚结果记录在 %LOCALAPPDATA%\ZhiXing\updater\portable-update.log；LOCALAPPDATA 不可用时写入 %TEMP%\ZhiXing\updater\portable-update.log。
6. 若等待旧进程、替换或新版本 GUI 初始化失败，更新器会尝试停止失败的新进程、恢复旧 EXE，并在安全条件下重新启动旧版本；若回滚本身失败，日志会保留故障信息供诊断。
7. 更新器不打开、不删除、不重命名、不复制、不覆盖 app-data。程序目录不可写、签名无效、下载中断或辅助进程启动失败时，不应主动覆盖当前 EXE。

发布签名所需的 GitHub Actions 配置已经完成（只在轮换密钥时调整）：

- Repository variable：PORTABLE_UPDATE_PUBLIC_KEY，填写 Minisign 公钥文件最后一行的裸 Base64 值。它在构建时嵌入客户端，不是秘密。
- Repository secret：PORTABLE_UPDATE_SIGNING_KEY_B64，供发布 job 对 latest.json、EXE 和 ZIP 签名；私钥不得进入客户端、仓库或聊天。
- 设置变量后须重新构建桌面版，旧二进制不会自动获得新公钥。没有配置公钥的构建会明确禁用更新检查。

v0.1.1 / v0.1.2 的旧辅助脚本无超时等待旧进程，且没有持久日志。用户实际反馈 v0.1.1 更新 v0.1.2 时暂存文件留在目录、未观察到 rollback 文件，重新启动仍是旧版本；现有证据不能确认旧辅助程序未启动还是卡在进程交接阶段。首次从这两个版本迁移至 v0.1.3 时应手动替换 EXE 并保留 app-data。

v0.1.3 更新器的父进程等待、GUI readiness、失败恢复与日志已通过 PR / main / Release CI；尚未在 Windows 10 22H2 / Windows 11 真实用户设备完成整个下载、替换、启动、回滚和数据保留验收。WaitForInputIdle 表示 Windows GUI 输入队列已进入 idle，不代表笔记、日常记录、Supabase 会话或附件功能已经完成端到端自检。

## 与网页版互不影响的验收要求

1. PR Web CI 与 Vite 根路径构建必须保持；Cloudflare Pages 是唯一网页生产托管，GitHub Pages 不再发布。
2. Windows 构建失败不能影响网页构建/部署；Windows 桌面版发布不要求修改网页版托管配置。
3. Windows 桌面端的登录、恢复会话、笔记 CRUD、日常记录、Tiptap 编辑、附件上传/预览/下载、Realtime、ZIP 备份恢复必须分别测试。
4. 使用浏览器网页版修改内容后，桌面端应通过 Realtime 或刷新看到云端结果；反向同样成立。
5. 两个入口同时编辑同一文档时，现有版本号冲突保护应保留，不得静默覆盖。
6. 离线草稿只在各自运行环境内；不能宣传为两个入口共享的本机缓存。
7. 在 Windows 10 22H2 x64 上完成实际运行测试，包括中文用户名/路径、带空格路径、非系统盘和可移动磁盘。

## 已知限制（首阶段）

- 桌面端 ZIP 备份的保存与恢复均已接入原生文件对话框；恢复读取由 Rust 分块执行，前端仍使用原有 `File` / ZIP inspector 与恢复引擎。尚未进行 Windows 10 真实设备验收。
- 当前离线机制主要保护本机草稿，并不代表完整的离线知识库。
- 当前 stable v0.1.3 包含应用内手动更新入口、有限进程等待、GUI readiness、持久日志和失败回滚；后台静默检查/下载未启用。真实 Windows 实机更新与功能验收仍未完成，也未包含 WebView2 固定版本运行时。
- Release 工作流的 Minisign Ed25519 验证不等于 Authenticode；EXE 本身仍未获得 Windows 发布者签名，可能触发 Windows SmartScreen 提示。SHA-256 只证明文件一致性，Minisign 才用于验证发行来源。
- GitHub Actions 构建成功不等于已完成真实 Windows 10 设备验收。

## 发布前清单

- [x] 提交 `src-tauri/Cargo.lock`（Cargo lock 格式 v4，390 个 package）；Windows workflow 运行 `cargo metadata --locked`，Tauri release build 与 Rust tests 均启用 `--locked`。
- [x] 第二阶段 Windows CI 已构建 EXE、运行 3 项原子替换 Rust 测试、组装 portable ZIP / SHA-256 并上传 artifact；后续每次 release build 都必须使用提交的 Cargo.lock。
- [x] 增加 Windows CI 的桌面 Origin 网络检查：Auth / REST / Storage / TUS CORS 预检与 Realtime WebSocket handshake；只用 Publishable Key，不读取或修改用户数据。
- [ ] Windows 10 22H2 实机用真实用户会话完成登录、Realtime 频道订阅、附件标准上传、TUS 大文件上传/续传和 ZIP 备份/恢复；CI 的公共 Origin 握手不替代端到端功能验收。
- [x] 桌面端原生“另存为”接入现有流式备份 sink；原生打开对话框通过不透明 token、512 KiB 分块和 300 MiB 上限将备份读入 `File`，继续复用既有 `File` 校验流程。网页版仍保留 HTML file input。
- [x] 固定桌面端 CSP allow-list：`connect-src` 只含 Tauri IPC 所需的 `ipc:` / `http://ipc.localhost`、当前 Supabase API、直连 Storage/TUS 与 Realtime WebSocket 域名；生产端不允许 `unsafe-eval` 或 Supabase 通配域名。
- [ ] 在 Windows 实机验证 WebView2 中编辑器样式、媒体、签名 URL、真实 Auth 会话、Storage 策略、TUS 上传/续传和 Realtime 频道事件；CI 只验证服务端允许该 Origin 建立预检和 WebSocket 握手，不能代替端到端验收。
- [ ] Windows 10 22H2 x64 实机完成完整功能、数据迁移和长时间运行验收。
- [x] Windows CI 生成版本化开发 artifact：`zhi-xing-windows-x64-portable-v0.1.0.zip`，含 `release-manifest.json`、ASCII ZIP 条目名和匹配 `.sha256` sidecar；main run `50725435369` 成功，artifact ID `17406376355`，14 天保留。
- [x] 按 vX.Y.Z 标签触发的 GitHub Release 流水线、EXE/ZIP/latest.json 版本清单、SHA-256 sidecar、Minisign Ed25519 签名与发布前公钥回验已合并并投入使用；v0.1.3 正式 Release 已成功发布。
- [x] 已配置 PORTABLE_UPDATE_SIGNING_KEY_B64 Secret 和 PORTABLE_UPDATE_PUBLIC_KEY Variable；发布 job 已对正式资产签名并验签。私钥必须继续安全离线备份。
- [x] 在便携 ZIP 使用说明中标出 `app-data` 的会话/未加密草稿敏感性，提供先备份、确认同步、时间戳改名回滚的本机重置流程，并说明文件删除不等于安全擦除。
- [x] v0.1.1 / v0.1.2 曾实现桌面端手动更新检查、latest.json/EXE 的 Minisign 验证、SHA-256 校验、同目录暂存、独立 PowerShell 辅助进程和 EXE 原子替换；旧版采用无超时父进程等待及固定 20 秒进程存活观察，已由 v0.1.3 改进。更新过程不访问 app-data。
- [x] 已配置 PORTABLE_UPDATE_PUBLIC_KEY 与 PORTABLE_UPDATE_SIGNING_KEY_B64；v0.1.3 正式构建已嵌入公钥并成功发布，Release 签名与公钥验签均通过。
- [ ] Windows 10 22H2 / Windows 11 实机验证 v0.1.3 正式版更新的签名拒绝、下载中断、目录不可写、父进程退出超时、GUI readiness、日志和旧 EXE 回滚；CI 通过不等于真实设备验收。
- [ ] 在 Windows 10 22H2 / Windows 11 实机验证升级只替换 EXE，原有 app-data、登录状态、本机草稿和缓存完整保留；另测下载中断、文件占用、权限不足与更新失败回滚。


## 下一版本更新器改进（工作分支，尚未合并）

分支 `hardening/stages-b-c-d` 正在将更新成功判据从“GUI 消息循环空闲”提升为两阶段检查：

1. helper 替换 EXE 后等待 `WaitForInputIdle(30000)`，只用于确认 GUI 消息循环已启动。
2. 新应用通过 Tauri IPC 创建同目录的一次性 ready marker；登录会话已解析且首次云端列表加载后，已选笔记还需完成详情读取并挂载 Tiptap 编辑器（空工作区则列表加载完成）后发送。未登录时登录入口完成挂载后发送。
3. helper 最多等待 90 秒收取 marker，再观察新进程 10 秒；两项均通过后才删除 rollback EXE。超时或进程提前退出进入回滚。
4. 仅操作 EXE、stage、rollback 和 ready marker，不读取或修改 `app-data`。

这项改动当前还在工作分支，不是已发布的 v0.1.3 行为。基线 CI 已通过；本 PR 另加了 Windows runner 进程级模拟（正常 ready、错误令牌、ready 超时、稳定窗口内退出及 app-data 保留），最新 Windows CI 结果以 PR checks 为准。即使模拟通过，也仍需按 `WINDOWS_DEVICE_ACCEPTANCE.md` 在 Windows 10 22H2 / Windows 11 真机验证真实 Tauri/WebView2 更新生命周期。
