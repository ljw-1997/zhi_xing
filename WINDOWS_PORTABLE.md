# 知行 Windows 便携版

状态：开发/验收阶段；Windows x64 开发构建可从 GitHub Actions 下载，尚未发布正式 GitHub Release，也未完成 Windows 实机验收。

状态：开发/验收阶段；Windows x64 开发构建可从 GitHub Actions 下载，尚未发布正式 GitHub Release，也未完成 Windows 实机验收。

## 当前开发快照（2026-12-22）

- 当前 `main`：`0aa9baf0325c0438e5da27c0008f589d09903807`（PR #51 squash merge）。
- 桌面入口采用 Tauri 2 + WebView2 Evergreen，复用当前 React/Vite 前端和 Supabase Auth / PostgreSQL / Storage / private Realtime；桌面会话、缓存与 IndexedDB 草稿独立于浏览器，EXE 同级 `app-data` 必须在替换 EXE 时保留。
- 已实现：受限 Rust IPC、Windows 原生 ZIP 保存/恢复、Cargo.lock 固定、桌面 Origin 对 Supabase Auth/REST/Storage/TUS/Realtime 的 CI 网络检查、版本化 ZIP、`release-manifest.json`、SHA-256 sidecar 和包内容回读校验。
- PR #48–#51 的编辑器/附件语义修复在 Web 与 Tauri 共用前端生效：正文图片仍插入文档；工具栏“插入附件”上传到笔记根附件目录并显示于底部附件区。
- PR #51 合并后的 Windows workflow run [50946063329](https://github.com/ljw-1997/zhi_xing/actions/runs/50946063329) 已成功；Tauri EXE、Rust 临时文件替换测试、ZIP/checksum 校验和 artifact 上传均通过。
- 最新 main artifact：run [50946063329](https://github.com/ljw-1997/zhi_xing/actions/runs/50946063329)，artifact ID `17500555920`，约 3.17 MB；[下载 Actions artifact](https://github.com/ljw-1997/zhi_xing/actions/runs/50946063329/artifacts/17500555920)。当前保留至 **2027-01-05 09:40（Asia/Singapore）**。下载外层 Actions ZIP 后，取出内部版本化便携 ZIP 与对应 `.sha256` sidecar，再解压内层 ZIP 使用。
- 当前包仍为 `0.1.0` development artifact，不是正式 GitHub Release；未签名、无安装器、无自动更新，也未打包 WebView2 Runtime。

### 每次下载最新便携版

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

构建结果位于 `src-tauri/target/release/zhi-xing.exe`。Windows CI 依据 `tauri.conf.json` 的版本生成带版本号的 ZIP 文件名，例如 `zhi-xing-windows-x64-portable-v0.1.0.zip`。包内条目名使用 ASCII（`zhi-xing.exe`、`README.txt`、`release-manifest.json`、`app-data/`），避免 ZIP 文件名受 Windows 区域代码页影响；`README.txt` 正文保留中文。manifest 记录应用版本、PR head source commit、实际检出的 build commit、workflow run、目标平台、WebView2 前置条件及未签名状态。PR 构建中 source/build commit 可能不同；main push 构建中二者相同。ZIP 同目录生成 `.sha256` sidecar，runner 会重新解压并检查必需文件、manifest provenance 与 sidecar 内容。Actions 仅上传 14 天 artifact，不自动发布 GitHub Release。桌面端完整备份的保存与恢复均使用 Windows 原生文件对话框：保存由 Rust 在目标目录使用临时文件并在完成后原子提交；恢复由 Rust 在本地打开用户选中的 ZIP 并通过受限分块送入现有 ZIP inspector。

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
- 首阶段无自动更新、无代码签名、无自定义安装器，也未包含 WebView2 固定版本运行时。
- 未签名 EXE 可能触发 Windows SmartScreen 提示；SHA-256 校验只证明文件一致性，不证明发布者身份。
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
- [ ] 准备正式 GitHub Release 发布说明、正式版本号/升级策略、签名身份、最终 SHA-256 与清晰的 WebView2 先决条件；当前 `0.1.0` 仍明确标记为 `development-artifact`，并未公开 Release。
- [x] 在便携 ZIP 使用说明中标出 `app-data` 的会话/未加密草稿敏感性，提供先备份、确认同步、时间戳改名回滚的本机重置流程，并说明文件删除不等于安全擦除。
- [ ] 在 Windows 10 22H2 实机验证更新 EXE 时保留既有 app-data、重置后重新建目录与恢复旧目录的操作步骤。
