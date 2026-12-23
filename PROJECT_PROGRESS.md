# 项目实施进度

最后更新：2026-12-23（Asia/Singapore）

## 当前权威状态（2026-12-23，Asia/Singapore；优先于历史记录）

- **生产基线未变：** `main` HEAD 为 `58339430fe96ac52515eb2940efd8fb490fa54e2`；当前正式 Windows 稳定版仍为 [v0.1.3](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.3)。本轮没有合并 PR，也没有创建新 Release。
- **稳定性改进工作：** [PR #66](https://github.com/ljw-1997/zhi_xing/pull/66)，分支 `hardening/stages-b-c-d`，最近一次通过完整代码 CI 的应用代码提交 `5361d04b8ccef2524c29ea9db3c86329232e52a7`；后续仅追加文档同步提交，目标为 `main`，状态 Open / 未合并。当前 PR 规模：25 个文件；提交数以 PR 页面实时统计为准。
- **最新 CI 全部通过（同一 head `5361d04`）：** [Windows CI #173](https://github.com/ljw-1997/zhi_xing/actions/runs/51263080269) = success；[Web CI #90](https://github.com/ljw-1997/zhi_xing/actions/runs/51263080247) = success。
- Windows #173 已通过 Node 单元测试、npm audit、TypeScript 检查、Supabase/桌面 Origin 配置校验、Tauri EXE 构建、9 项 Rust 测试、4 种更新器进程生命周期/回滚模拟、嵌入式 PowerShell AST 语法验证、便携 ZIP 与 SHA-256 组装、Minisign 固定工具签名/篡改检测 smoke test，以及 PR 构建 Artifact 上传。PR 事件下独立的正式签名/发布 job 按条件跳过；这不代表已创建 Release 或完成正式资产发布签名。
- **阶段 B 已实现：** 更新器最终成功判据为前端 application-ready marker + 10 秒稳定观察；ready 最长等待 90 秒。登录后要求首次工作区读取完成；选中笔记时还要求详情读取与 Tiptap editor 挂载。PowerShell 临时 helper 以 UTF-8 BOM 写入，兼容 Windows PowerShell 5.1。更新流程不操作 EXE 同级 `app-data`。Runner 的四种模拟均通过，但还不是真实 Tauri/WebView2 设备 E2E。
- **阶段 C 已实现：** 生产 Supabase 现有项目已应用新增 migration `20261223052437_backup_restore_jobs` 和 `20261223052547_allow_uploading_backup_restore_job_status`。新增每用户唯一的 `public.backup_restore_jobs`，RLS 按用户隔离，恢复状态包括 uploading / committing / committed / cleanup-only；中断上传清理必须确认原设备已退出；附件重试校验 SHA-256。新增的只读 SQL security assertions 已在生产项目执行通过，没有创建用户恢复任务记录，也没有改动既有笔记、日常记录或附件对象。
- **生产迁移注意：** 上述两条 migration 已先应用到现有生产 Supabase，而 PR #66 尚未合并到 `main`；因此生产 migration history 暂时领先于 `main` 源码迁移目录。合并前不要用旧 main 工作树盲目执行数据库回滚或重复 push；后续应以 PR 中相同 migration 文件与生产 history 对齐。
- **阶段 D 已实施的子项：** Realtime 重新订阅/浏览器回到前台时进行远端对账，本地未保存草稿遇远端版本变化时保留草稿并提示冲突；增加 Cloudflare Pages CSP header 配置与 Cargo Dependabot。CSP 目前只在 PR 分支，尚未通过新的 Pages 生产部署生效。
- **仍待真实设备验收：** Windows 10 22H2 / Windows 11 的真实更新成功与失败回滚；Web ↔ Windows 双设备同步和并发冲突；真实 TUS 上传中断/跨设备续接；ZIP 备份恢复；iOS Safari / Android Chrome 触控与布局。CI 通过不等于这些场景已完成。
- **范围与费用：** 按要求跳过阶段 A，未触碰此前审计提到的外部对象。没有新增付费 SaaS、付费测试平台、代码签名证书或监控服务；继续使用现有 GitHub、Cloudflare Pages 和 Supabase，实际用量仍受各自现有套餐配额/限制约束。阶段 D 的大型组件拆分、ZIP 流式内存优化等 P2 工作尚未实施。


## 阶段 B-D 实施详情（历史摘要；当前验证状态以上方权威状态为准）

## 2026-12-23 — 稳定性改进工作分支（尚未合并）

当前实施分支：`hardening/stages-b-c-d`，基于 main `58339430fe96ac52515eb2940efd8fb490fa54e2`。以下改进还不是 v0.1.3 正式发布内容，也没有合并到 main。

### 阶段 B：Windows 更新器应用级就绪信号

- 更新辅助进程继续先等待旧进程退出（最多 30 秒）并等待 GUI 消息循环就绪；但不再把 `WaitForInputIdle` 当成最终成功条件。
- 新版应用启动后通过受限 Tauri IPC 写入一次性、带随机令牌的就绪文件。登录态恢复后，工作区首次云端列表读取成功才发送 ready；未登录时登录入口完成挂载后发送 ready。
- 辅助进程最多等待应用级 ready 90 秒，再观察进程稳定 10 秒；仅在两个条件均满足后删除回滚 EXE。超时、令牌不匹配或进程提前退出均进入原有回滚路径。
- 更新流程不读取、删除、复制或覆盖 EXE 同级 `app-data`。
- 新增 Rust 路径/令牌验证与打包回归断言。尚未通过 Windows 10 22H2 / Windows 11 真实设备生命周期验收。

### 阶段 C：云端可续接的附件恢复任务

- 生产 Supabase 新增 `public.backup_restore_jobs`，每个用户最多一条任务，保存暂存路径、附件清单/哈希、原有附件路径和恢复阶段；任务读取以云端记录为准，LocalStorage 只作兼容缓存。
- 已应用 migration `20261223052437_backup_restore_jobs` 和 `20261223052547_allow_uploading_backup_restore_job_status`。业务状态包括 `uploading`、`committing`、`committed`、`cleanup-only`。
- 恢复开始时用唯一用户主键原子抢占任务槽，避免两台设备同时启动覆盖恢复。上传完成后才进入 committing；RPC 结果不确定时保留 committing，不擅自清理暂存对象。
- 上传中断需要用户确认原设备已退出后才能清理；数据库已提交的任务可从另一台设备继续整理 Storage。
- 若重试时暂存源文件已被部分清理，会核对目标对象大小与 SHA-256，避免只按同大小就认定目标正确。
- 新增 `supabase/tests/backup_restore_jobs_security.sql`，已对生产数据库执行，RLS、用户归属 CRUD、最小表权限、触发器固定 search_path 和上传中状态检查均通过；该测试只读，没有创建或修改用户任务数据。

### 阶段 D：同步、安全头与依赖维护

- Realtime 订阅首次成功不额外重复刷新；后续重新订阅成功或页面从后台恢复到前台时，刷新云端笔记列表与日常记录月份。
- 若当前活动笔记存在本地未保存内容，且重连后的云端版本已变化，保留本地编辑并提示版本冲突。
- `public/_headers` 增加仅允许当前 Supabase API、Storage/TUS 和 Realtime WebSocket 主机的 CSP；仅在本分支，尚未随 Cloudflare Pages 主线部署。
- Dependabot 增加每周 Cargo 依赖检查；新增 CSP、Cargo 和 Realtime 重连策略单元测试。

### 验证边界与费用

- 两条 Supabase migration 已在现有项目应用并核对 migration history、列、RLS、策略、表权限和触发器属性；没有修改既有笔记、日常记录或 Storage 对象。
- 最近一次代码验证提交 `5361d04b8ccef2524c29ea9db3c86329232e52a7` 的 Web CI #90（ID `51263080247`）和 Windows CI #173（ID `51263080269`）均已成功；Windows runner 四种 updater 进程级生命周期模拟、PowerShell 语法、便携打包及签名 smoke test 均通过。完整日志与设备验收边界见 `WINDOWS_DEVICE_ACCEPTANCE.md`。
- `WINDOWS_DEVICE_ACCEPTANCE.md` 记录 runner 模拟覆盖范围及仍待 Windows 10/11 真机、Web ↔ Windows 双设备、TUS/ZIP 恢复和移动设备验收的步骤。runner 模拟不替代真实设备 E2E。
- 本阶段不引入新托管服务、付费测试平台、付费监控或代码签名证书。Supabase 恢复任务只占用现有项目的少量行和 API 请求，仍受当前套餐既有配额约束。

### 总体结论

知行已具备知识库、日常记录、云端同步与冲突保护、离线草稿、附件、ZIP 备份/恢复、响应式手机网页，以及 Windows x64 Tauri 便携桌面入口。当前 Windows 正式稳定版为 **v0.1.3**。PR #64 已合并，更新器的启动检测、失败恢复和诊断能力已改进；但 v0.1.3 的真实 Windows 设备端到端更新验收仍未完成，不能把 CI 通过等同于用户设备上的完整更新成功。

- 仓库：ljw-1997/zhi_xing，生产分支 main。
- 当前 main：[58339430fe96ac52515eb2940efd8fb490fa54e2](https://github.com/ljw-1997/zhi_xing/commit/58339430fe96ac52515eb2940efd8fb490fa54e2)。
- 更新器修复 [PR #64](https://github.com/ljw-1997/zhi_xing/pull/64) 已于 2026-12-23 squash merge；合并提交即当前 main head。
- 最新 Windows 正式 Release：[v0.1.3](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.3)，已公开发布，包含 9 个资产。
- v0.1.3 Release workflow：[run 51238315756](https://github.com/ljw-1997/zhi_xing/actions/runs/51238315756)，Windows 构建与签名/发布两个 job 均成功。
- PR #64 CI：[Web 51236664320](https://github.com/ljw-1997/zhi_xing/actions/runs/51236664320) 与 [Windows 51236664310](https://github.com/ljw-1997/zhi_xing/actions/runs/51236664310) 均成功。
- 合并后 main CI：[Web 51238044266](https://github.com/ljw-1997/zhi_xing/actions/runs/51238044266) 与 [Windows 51238044455](https://github.com/ljw-1997/zhi_xing/actions/runs/51238044455) 均成功；main 的签名发布 job 按非 tag 构建预期跳过。
- 网页生产站点：<https://zhi-xing.pages.dev/>，由 Cloudflare Pages 托管。本次核验确认 Web CI 成功，不据此声称 Cloudflare Pages 已执行新的生产部署。
- 手机入口：同一生产网址的响应式网页，没有独立 Android APK / iOS IPA 发布流水线。
- 后端：继续使用现有 Supabase 项目；PR #64 / v0.1.3 未新增 Supabase migration，也没有修改生产数据库、RLS、Storage policy、Realtime policy 或用户数据。

### 从工程启动至今的主要里程碑

1. **基础工程与身份接入（2026-12-17 起）**：建立 React + TypeScript + Vite、Supabase Auth、个人账号模式、初始 profiles / RLS / 私有附件桶和 GitHub Actions。网页生产托管从早期 GitHub Pages 迁移为 Cloudflare Pages。
2. **知识库核心**：完成文件夹、笔记 CRUD、搜索、收藏、标签、归档/恢复、Tiptap 富文本、自动保存、版本号乐观锁和冲突提示。
3. **离线、附件与数据安全**：加入按用户/笔记隔离的 IndexedDB 草稿、私有附件及正文媒体、50 MiB 单文件限制、大于 6 MiB 的 TUS 分块续传、ZIP 备份/恢复、SHA-256 校验、恢复预览、覆盖恢复、数据重置与容量统计。
4. **工作台与移动体验**：完成编辑器生命周期、单实例 toolbar/contenteditable、滚动/吸顶、状态栏、弹窗式大屏编辑和窄屏布局迭代；手机端采用单视图、文件抽屉、列表/搜索/更多入口，桌面端保留双栏工作台。
5. **日常记录和生产权限加固（2026-12-20）**：增加每日一条的日常记录、月历、自动保存、冲突保护、IndexedDB 草稿及 ZIP v2 兼容；收紧生产数据库 API 权限，并使用按用户授权的私有 Realtime Broadcast。
6. **Windows 便携桌面版（2026-12-21 起）**：增加 Tauri 2 + WebView2 外壳，共用 React/Vite 前端和 Supabase 云端数据；桌面会话、缓存和草稿与浏览器隔离；增加专用 app-data、受限 Rust IPC、原生 ZIP 保存/恢复、版本化便携包、manifest、SHA-256、Minisign Ed25519 签名和独立 Windows CI。
7. **v0.1.1 / v0.1.2 发布与旧更新器问题（2026-12-22 至 2026-12-23）**：v0.1.1 与 v0.1.2 均已正式发布。用户实际从 v0.1.1 触发 v0.1.2 更新时，确认程序目录产生了 .zhi-xing-update-stage-...exe；该文件之后仍留在目录，未观察到对应 rollback 文件，重新打开应用仍为 v0.1.1。旧源码是在 SHA-256 与 Minisign 验证通过后才复制生成暂存文件，因此下载/校验阶段已经走通；但旧更新器没有持久日志，现有证据不足以区分辅助进程未启动、等待旧进程退出或其他早期辅助流程失败。
8. **PR #64 与 v0.1.3（2026-12-23）**：增加父进程退出超时、持久日志、Windows GUI message-loop readiness 检测、失败后停止新进程、恢复旧 EXE，并在安全条件下重新启动旧版本。版本元数据统一为 0.1.3；PR #64 合并后 main / Web CI / Windows CI 成功；v0.1.3 正式 Release 已发布并完成签名验签。

### 当前发布与部署核验

| 项目 | 已核实结果 |
|---|---|
| main | 58339430fe96ac52515eb2940efd8fb490fa54e2 |
| PR #64 | 已合并；[PR 页面](https://github.com/ljw-1997/zhi_xing/pull/64) |
| PR Web CI / Windows CI | [51236664320](https://github.com/ljw-1997/zhi_xing/actions/runs/51236664320) / [51236664310](https://github.com/ljw-1997/zhi_xing/actions/runs/51236664310)，均成功 |
| main Web CI / Windows 构建 | [51238044266](https://github.com/ljw-1997/zhi_xing/actions/runs/51238044266) / [51238044455](https://github.com/ljw-1997/zhi_xing/actions/runs/51238044455)，均成功 |
| v0.1.3 Release | [Release 页面](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.3)；[workflow 51238315756](https://github.com/ljw-1997/zhi_xing/actions/runs/51238315756)，构建和签名/发布 job 均成功 |
| Release 资产 | 9 项：latest.json、EXE、ZIP，以及三者对应的 Minisign 签名和 SHA-256 sidecar |
| 网页入口 | [zhi-xing.pages.dev](https://zhi-xing.pages.dev/)，Cloudflare Pages |

v0.1.3 正式 Release 使用 Minisign Ed25519 对清单、EXE 和 ZIP 签名，并在发布流程中逐项验签。该签名不是 Windows Authenticode；EXE 仍可能触发 SmartScreen 未知发布者提示。

### 已实现的产品能力

- 个人账号登录；关闭公开注册；云端笔记、文件夹和日常记录。
- Tiptap 富文本、颜色/高亮/链接/对齐/列表/引用/代码/分隔线、正文图片与附件。
- 自动保存、手动保存、快捷键、乐观锁、冲突保护、私有 Realtime 通知。
- IndexedDB 本机离线草稿和人工确认恢复；本机草稿不跨设备同步，也未由应用加密。
- 私有附件、签名 URL、ZIP/TXT/Office 等格式支持、TUS 大文件续传。
- 完整 ZIP 备份、manifest/SHA-256 校验、恢复预览、覆盖恢复、双重确认重置和空间用量提示。
- PC / 手机响应式网页，以及 Windows x64 Tauri 便携桌面版。
- Windows 应用内手动更新：签名清单校验、EXE SHA-256 / Minisign 验证、同目录暂存、独立 PowerShell 辅助进程、原子替换、启动检测和失败恢复。
- Windows 便携目录包含独立 app-data；升级时必须保留该目录。桌面版依赖系统 WebView2 Evergreen Runtime，不随包内置。

### v0.1.1 → v0.1.2 更新故障：观察事实与判断边界

- 用户从 v0.1.1 点击“下载更新”后，在程序目录观察到对应 v0.1.2 的 .zhi-xing-update-stage-...exe。
- 暂存文件仍存在；同一目录未观察到 .zhi-xing-update-rollback-...exe；重新启动后仍运行 v0.1.1。
- 根据 v0.1.1 源码，暂存文件是在下载 EXE 后完成 SHA-256 校验和 Minisign 签名验证后才复制生成。因此，至少下载和资产完整性验证步骤已完成。
- 旧更新辅助脚本先调用无超时的 WaitForExit() 等待主进程退出，之后才执行 File.Replace()。暂存文件仍在且未观察到 rollback 文件，说明没有证据表明 EXE 替换已成功完成。
- **根因尚未被旧版本日志证实。** 可能涉及辅助进程启动/交接或等待旧进程退出；不能仅凭文件状态断言具体是哪一个。
- v0.1.1 / v0.1.2 未提供持久化更新辅助日志，无法事后恢复失败步骤。不要让旧版本继续重试应用内更新。

### 当前限制与待完成事项

- **首次迁移建议**：仍在 v0.1.1 或 v0.1.2 的用户，应手动下载 v0.1.3 EXE；完全退出程序后只替换 zhi-xing.exe，保留原有 app-data。完成后启动并确认版本号、登录状态和云端数据。用户最近一次明确反馈的本机实例仍启动为 v0.1.1；目前尚无手动安装 v0.1.3 已完成的确认。
- **v0.1.3 更新器真实设备验收**：CI 已解析两个内嵌 PowerShell 脚本并通过回归测试，但尚未在真实 Windows 10 22H2 / Windows 11 用户设备完整验证下载、替换、GUI readiness、失败回滚、旧版恢复和 app-data 保留。WaitForInputIdle 是 GUI 消息循环就绪信号，不等于业务功能 E2E。
- Windows WebView 真实会话、跨端 Realtime、笔记/日常记录同步、附件标准上传、TUS 中断续传、原生 ZIP 备份恢复、中文/空格路径、非系统盘/可移动盘和长时间运行仍待设备端验收。
- iOS Safari / Android Chrome 的触控、软键盘、窄屏、安全区和横竖屏仍待真实设备验收。
- 需重新核查工程审计历史记录中的外部 public.keepalive 表和 public.cleanup_keepalive() 函数状态；未在本次更新器修复中擅自修改项目外对象。
- 若未来需要原生手机 App，需单独规划 Android / iOS 构建、签名、分发和设备验收；当前没有 APK / IPA 流水线。

### 数据与发布边界

- v0.1.3 更新器只替换程序 EXE；不打开、不删除、不重命名、不复制、不覆盖 app-data。
- 网页端和 Windows 桌面端共享 Supabase 已同步数据；浏览器与桌面 WebView 的登录会话、IndexedDB 草稿和缓存隔离。
- PR #64 / v0.1.3 未新增 Supabase migration，也未更改 Auth、RLS、Storage policy、Realtime policy 或生产用户数据。
- 应用内更新由用户主动触发，不执行后台静默安装。

## 已确认决策

- [x] 纯个人单用户模式。
- [x] 公开仓库 ljw-1997/zhi_xing。
- [x] Supabase 项目 zhi_xing（nmaljzkxfaqnmwkdhscg）。
- [x] Cloudflare Pages 是唯一网页生产托管；GitHub Pages 仅为历史阶段使用，不再作为生产站点。
- [x] React + TypeScript + Vite。
- [x] Supabase Auth + RLS；前端只使用 Publishable Key。
- [x] Supabase Auth 的 Leaked Password Protection 告警按项目所有者决策接受（当前使用 Free 方案，暂不启用）；不作为项目待办或发布阻塞项。

## 第一阶段：基础工程与云端接入

- [x] 核对仓库归属、公开状态、main 分支和空仓库状态。
- [x] 核对 Supabase 状态 ACTIVE_HEALTHY，PostgreSQL 17，区域 eu-west-1。
- [x] 建立 React + TypeScript + Vite 工程。
- [x] 配置 Pages 路径 /zhi_xing/。
- [x] 建立 Actions 构建/发布工作流。
- [x] 建立登录页和 Supabase Auth 会话恢复。
- [x] 建立 profiles 表 RLS、private knowledge-attachments 桶和按用户 UUID 目录隔离的对象策略。
- [x] 核验初始迁移、profiles RLS；Supabase Issues 检查无 findings。
- [x] GitHub Pages 发布源配置为 GitHub Actions。
- [x] 配置 VITE_SUPABASE_URL 与 VITE_SUPABASE_PUBLISHABLE_KEY；Run #6 日志确认变量注入成功。
- [x] 创建个人 Supabase Auth 用户并关闭公开注册（由项目所有者完成）。
- [x] 修复 TypeScript TS6133：移除未使用的 Layers3 import。
- [x] GitHub Actions Run #6（49944164160）：TypeScript、Vite build、Pages artifact upload、Deploy 均成功。
- [x] GitHub Actions Run #7（49944168643）：Supabase 配置校验、TypeScript、Vite build、artifact 上传和 Pages Deploy 全部成功。
- [ ] 在真实浏览器中完成个人账号登录验收、标签/归档及 IndexedDB 离线恢复验收。
- [x] 生成并提交 package-lock.json（lockfileVersion 3）；GitHub Actions 安装切换为 npm ci。

### CI 故障记录

- 原失败原因：src/App.tsx 导入但未使用 Layers3，严格 TypeScript 检查报 TS6133；已修复。
- 早期 Run #5 日志中的 Supabase 环境变量为空；项目所有者随后已配置。Run #6 日志确认 URL 和 Publishable Key 已注入。
- 最新 deploy.yml 支持 Repository Variables 或同名 Secrets fallback，并在构建前校验 URL 和 Publishable Key 类型。
- GitHub Actions Run #49945840556（commit 8a09722）：知识库基础工作台 build/deploy 全成功。
- GitHub Actions Run #49946299684（commit c4ee4c1）：Tiptap、自动保存与 Realtime 第一版 build/deploy 全成功。
- GitHub Actions Run #49946520718（commit bf7c7be）：编辑器切换/重载修正 build/deploy 全成功。
- GitHub Actions Run #49946651390（commit b933878）：最终冲突载入修正 build/deploy 全成功。
- GitHub Actions Run #49952684304（commit 65e729d）：首次提交标签/归档和 IndexedDB 草稿时，严格 TypeScript 检查发现 tags 更新类型与 IndexedDB Promise 类型问题；已在下一提交修复。
- GitHub Actions Run #49952812394（commit d8cbb92）：标签/归档、IndexedDB 本机草稿与恢复逻辑 TypeScript、Vite build、Pages Deploy 全部成功。
- GitHub Actions Run #49953203623（commit 4b35feb）：移动端编辑器布局、键盘焦点和空状态修整 build/deploy 全部成功。

说明：本地执行环境无法访问 npm registry，因此没有声称在此环境完成 npm 本地构建。部署和构建结论以 GitHub Actions 为准。

- GitHub Actions Run #38（ID 49954640586；commit c901e62）：附件面板、私有 Storage 服务与合并恢复 ID 映射通过严格 TypeScript、Vite build、Pages artifact 和 GitHub Pages Deploy；全部成功。Run #49954519462 曾发现附件目标路径在恢复 RPC 返回 ID 映射前计算的顺序问题，已修复为 RPC 成功后再计算并移动附件。

## 第二阶段：知识库

- [x] 建立 knowledge_folders 与 knowledge_documents；添加复合外键、索引、更新时间和版本触发器。
- [x] 两张业务表启用 RLS；authenticated 用户自己的 CRUD policies 完整，anon 权限撤销。
- [x] 新增 public 表显式 GRANT，适配 Supabase Data API 不再自动暴露新表的规则。
- [x] 实现文件夹创建、删除；删除文件夹后文章自动保留并移至未分类。
- [x] 实现文章创建、编辑、删除、收藏、文件夹移动和标题/正文搜索。
- [x] 实现手动保存至 Supabase、加载/空/错误状态及 Ctrl/⌘ + S 保存。
- [x] 保存使用 id + user_id + version 乐观锁，检测并发更新，避免静默覆盖。
- [x] 接入 Tiptap 3.x StarterKit 工具栏：粗体、斜体、删除线、标题、项目/编号列表、代码块、撤销/重做；存储 ProseMirror JSONB。
- [x] 约 0.9 秒防抖自动保存、手动立即保存、Ctrl/⌘ + S 和离开页面未保存提醒。
- [x] 标签编辑（Enter/逗号创建、删除、侧栏筛选、列表检索）与归档/恢复视图。
- [x] 两张知识库表加入 supabase_realtime publication；客户端按 user_id 过滤接收新增/更新，远端更新当前文章时保留草稿并检测冲突。RLS 表上的 DELETE 无法可靠按 user_id 过滤，远端删除通过页面刷新或下一次版本条件保存发现。
- [x] IndexedDB 本机草稿：按 user_id + document_id 分区、编辑后防抖保存、离线继续编辑、重新登录后恢复提示、版本差异确认以及联网后通过版本条件更新同步。
- [x] 每篇笔记私有附件管理：图片/PDF/文本/Office 上传、图片预览、签名 URL 下载、单项删除；笔记永久删除时清理其附件目录。
- [ ] 真实浏览器端到端验收：登录、文件夹/文章 CRUD、Tiptap 格式保存、自动保存、PC/手机多端冲突测试。

## 第三阶段：数据安全和空间管理（迁移版本 20261217012434、20261217012638、20261217015055、20261218022349）

- [x] 完整 ZIP 备份：文件夹、笔记、个人资料和私有附件二进制；数据库分页读取，生成版本化 manifest。
- [x] 导入校验：ZIP 中央目录、SHA-256、文件大小、路径穿越、来源用户 UUID、记录结构与文件夹引用。
- [x] 恢复预览与唯一覆盖恢复入口；恢复前完成 ZIP 校验和附件暂存，数据库事务先清空当前笔记/文件夹再导入备份记录，失败时事务回滚；Storage 旧文件在数据库成功后清理。
- [x] 个人数据重置和双重确认；只清理当前用户知识库表和私有附件，不删除 Auth 登录账号。
- [x] 数据库项目实际大小 RPC、个人附件对象数量/字节统计，以及容量阈值提示；估算值与实际项目值分开展示。
- [x] 备份前强制保存当前笔记草稿；解压前检查 ZIP 声明大小，限制大文件和超量记录。
- [x] 恢复 RPC 仅接受 `replace`，拒绝旧客户端的 `merge` 和空模式；保留笔记置顶字段。
- [ ] 在真实浏览器中完成 ZIP 下载、校验、恢复、附件移动、重置及大文件演练。
- [ ] 在真实浏览器验证笔记附件上传、图片预览、下载和删除；当前尚未做人工页面验收。

## 第四阶段：体验与质量

- [x] 确认第二阶段知识库工作台作为已登录用户的默认应用首页；未登录仍显示第一阶段品牌登录页。
- [x]（历史行为，已由第十阶段替换）曾实现工作台 Logo 返回「全部笔记」并清除筛选；按后续需求，当前 Logo 已改为静态品牌标识，不可点击、不执行导航。
- [x] 修复知识库工作台品牌图标和新建笔记按钮视觉异常：恢复全局基础 CSS/主题变量，并为组件设置显式高对比度颜色。

- [x] 第一轮 PC / 手机编辑体验优化：手机端正文字号、标题/标签区间距、笔记元信息和保存按钮宽度适配 420px 以下屏幕。
- [x] 页面、面板、列表和弹窗轻量动效；统一使用短时淡入/位移与 hover 反馈，并在 prefers-reduced-motion 下关闭动画和位移。
- [x] 为导航、工具栏、标签、归档和表单控件补充清晰的 :focus-visible 键盘焦点样式，并保留 prefers-reduced-motion 规则。
- [ ] 在真实浏览器中完成弱网/离线、冲突、恢复演练和 RLS 验收。

## 第五阶段：页面滚动与导航体验

- [x]（历史布局，已由第十阶段替换）早期 PC 侧栏在内容超出视口时整体可纵向滚动；当前侧栏固定视口高度且整体 `overflow:hidden`，只有标签列表和文件夹列表独立纵向滚动。
- [x] PC / 手机顶部工具栏吸顶，使用半透明背景和背景模糊，保持滚动时的层级可读性。
- [x] 手机标签栏改为单行横向滚动，避免标签数量增加后持续拉长页面。
- [x] 手机文件夹列表加入独立横向滚动容器，保留创建/切换文件夹入口。
- [x] 移除手机笔记列表 330px 高度上限和父级裁切，列表随页面自然展开，避免长列表内容被隐藏。
- [x] 桌面端笔记列表卡片按视口高度限制为独立滚动区（360–720px），列表内容在卡片内部纵向滚动，避免笔记数量增加时整张列表无限拉长；手机端继续自然展开，避免嵌套纵向滚动。
- [x] 正文继续采用页面自然纵向滚动，不引入编辑器内嵌纵向滚动区域，降低触控滚轮嵌套冲突。
- [ ] 真实设备验收：360px / 390px 手机、平板断点、桌面短视口；检查吸顶层级、横向分类滚动、键盘焦点、长笔记与弹窗叠层。

## 第六阶段：长文阅读与写作体验

- [x] 调整 Tiptap 正文阅读宽度，上限约 760px；窄屏使用完整可用宽度。
- [x] 桌面正文调整为 15px 字号与约 1.95 行高；手机正文调整为 16px 与约 1.9 行高，标题、列表、引用和代码块分别优化排版间距。
- [x] 收紧文件夹/更新时间元信息、标签区和正文提示区的垂直间距，降低进入正文前的界面高度。
- [x] 之前的吸顶实现被回退；原因为页面实际 DOM 存在重复 toolbar/contenteditable 节点，不能归因于单纯 CSS 残影。
- [x] Stage 9 已重新设计工具栏挂载和编辑器生命周期；当前吸顶方式采用独立 React 工具栏，不再沿用这一阶段的旧实现。
- [x] 正文继续自然向下滚动，不创建编辑器内嵌纵向滚动区。
- [ ] 真实浏览器复验当前 Stage 9 版本：工具栏单实例、选区格式化、连续切换笔记及移动端吸顶。

## 第七阶段：编辑工具栏重复显示（旧实现，已由第九阶段替代）

- [x] 曾改用 `@tiptap/core` 显式创建 Editor 并手动挂载到 React ref；该方案曾通过 CI，但之后在真实打开页面中仍观察到两组工具栏和两个正文编辑区，因此不能视为根治。
- [x] 原因判断已修正：实际 DOM 存在重复的 toolbar 和 contenteditable，不是仅有 CSS 吸顶残影；单纯调整 sticky/overflow 无法解决。
- [x] 本阶段的 `new Editor()`、`mount.replaceChildren()` 手动管理方案已废弃。当前实现以第九阶段为准，不要恢复手动挂载。


## 第八阶段：附件与长页面导航便利性

- [x] 每篇笔记附件区默认折叠，标题栏持续显示附件数量、刷新和上传入口。
- [x] 附件折叠使用原生 button、aria-expanded 和 aria-controls；上传动作自动展开附件区，上传/删除错误提示仍在折叠状态下可见。
- [x] 页面纵向滚动超过 560px 后显示“返回顶部”浮动按钮；响应 prefers-reduced-motion，不强制平滑滚动。
- [ ] 人工验收附件展开/折叠、上传后自动展开、离线提示、返回顶部及手机安全区位置。

## 交接原则

架构变化同步更新 PROJECT_OVERVIEW.md；完成/阻塞时更新本文件；所有数据库变更通过 migration；禁止提交个人数据、Secret Key、Service Role Key 和数据库密码。


## 第九阶段：编辑器与吸顶工具栏重新设计

- [x] 使用 Tiptap 官方 React 集成 `useEditor + EditorContent` 管理单篇笔记的 ProseMirror 生命周期；移除 `new Editor()`、手动 ref host、`replaceChildren()` 等 imperative DOM 挂载逻辑。
- [x] 将格式工具栏从 `KnowledgeEditor` 中拆出，提升到 `KnowledgeWorkspace` 的单一挂载点；`KnowledgeEditor` 只负责正文，工具栏只由 `KnowledgeWorkspace` 渲染。
- [x] 通过 documentId + editorReloadKey 控制切换笔记和恢复后的编辑器生命周期；父层绑定当前 Editor 并过滤旧文档/已销毁实例。
- [x] 使用 `useEditorState` 订阅当前编辑器选区和事务状态，保持粗体、斜体、标题、列表、代码块、撤销/重做按钮状态同步；按钮 mousedown 保留文本选区。
- [x] 重新启用吸顶：桌面 top 82px、手机 top 65px；工具栏实体浅色背景，不使用 backdrop-filter；编辑卡片与正文容器 overflow:visible，页面自然纵向滚动。
- [x] 移除知识工作区入场 transform 动画对吸顶区域的干扰；保留其他页面动效与 prefers-reduced-motion。
- [x] GitHub Actions Run #80（commit f3d7391）：TypeScript、Vite build、Pages artifact 和 GitHub Pages Deploy 全部成功。
- [ ] 用户硬刷新后人工复验：DOM 中 '[role=toolbar]' 数量为 1、'[contenteditable=true]' 数量为 1；切换笔记/恢复/连续输入仍为 1；测试选区按钮、PC 长文吸顶、360/390px 手机和软键盘。

## 第十阶段：工作台操作、冲突检测与通知重整

- [x] 左侧「知行」品牌标识改为静态展示，点击不触发导航、不切换筛选；移除左侧重复的新建笔记按钮，保留右侧主操作入口。
- [x] 在文件夹筛选视图新建笔记时将 folder_id 设为当前文件夹；新增后保留当前筛选、文件夹、页面滚动位置和当前编辑器选中项，不再跳回「全部笔记」。
- [x] 文件夹支持重命名：侧栏文件夹行新增重命名操作，复用创建/修改对话框；通过当前用户 RLS 条件更新文件夹名称，不改变其中笔记的 folder_id。
- [x] 修正单设备误报冲突：Realtime 事件增加 version 比较；忽略保存中的本机回声和不高于当前活动笔记版本的事件，仅当云端事件版本确实更新且本地仍有未保存改动时进入冲突状态。
- [x] 工作台、附件面板、数据备份弹窗的操作成功/错误/离线提示统一为右上角 Toast：成功消息 3.8 秒、错误消息 6.5 秒后自动消失，并提供手动关闭；持续上传/读取进度仍留在操作区域。
- [x] 本机草稿恢复提示改为右上角可操作 Toast，12 秒自动收起；提示收起后仍在编辑器底部提供「恢复本机草稿」入口，避免自动消失导致恢复入口丢失。
- [x] 云端冲突提示采用自动消失 Toast；「载入云端版本」操作保留在编辑器底部，冲突状态本身不会因 Toast 消失而解除。
- [x] PC 侧栏固定为视口高度，不再由侧栏整体滚动；只给标签列表与文件夹列表分别设置最大高度及独立纵向滚动条。手机侧栏恢复自然布局，标签/文件夹继续横向滚动。
- [ ] 用户复验：单设备持续编辑不再出现「另一设备修改」；切换文件夹内新建笔记、文件夹改名、toast 自动消失，以及长标签/文件夹列表独立滚动。
- [ ] 对「删除全部笔记」尚未执行数据清空；需项目所有者明确确认是否要永久删除当前账户全部笔记及其私有附件，避免误删个人知识数据。
- [x] 附件上传/删除/刷新与数据备份/校验/恢复/清空/用量读取结果均通过 KnowledgeWorkspace 的 onNotify 回调进入同一 Toast 容器，不再在子面板和备份弹窗内重复显示结果横幅。

## 第十一阶段：侧栏底部与保存状态、通知简化

- [x] 将账号信息移到侧栏底部状态栏上方；分割线移至账号信息上方；「在线同步与实时通知已启用 / 离线编辑」状态移到侧栏最底部。
- [x] 修复可能导致持续显示「有修改，稍后自动保存」的比较方式：JSONB 文档按递归排序后的稳定 JSON 字符串比较，避免 PostgreSQL JSONB 键顺序变化造成假脏状态；标题比较按 trim 后的保存值计算。
- [x] Toast 缩窄至最大 330px，减小字号、间距、内边距和阴影；保留错误/成功语义、自动消失及手动关闭；草稿恢复 Toast 继续保留操作按钮。
- [ ] 用户验收：编辑后等待自动保存，确认状态回到「已同步至云端」；修改标签/标题/正文分别测试；确认侧栏顺序与轻量通知显示。
- [x] 代码提交 `f3b6003869b26d27931de2c1477f777a43496338`（Stage 11 保存状态、侧栏底部和 Toast 样式），GitHub Actions Run #89（49965651338）Build 与 Deploy 均成功。
- [x] 文档提交 `1e2904ec797273ed42cc4c7c250e6945870c511f`（Stage 11 交接记录），GitHub Actions Run #90（49965693816）Build 与 Deploy 均成功。
- [ ] 浏览器端人工验收仍未由 CI 代替：硬刷新、编辑保存状态、toolbar/contenteditable 单实例、PC/手机布局、附件上传预览、离线草稿恢复和多端冲突。

## 第十二阶段：富文本工具扩展与提示文案精简

- [x] 扩充编辑工具：下划线、高亮、安全链接、三级标题、正文段落、左/中/右对齐、引用、分隔线和清除格式；保留原有粗体、斜体、删除线、一级/二级标题、列表、代码块、撤销和重做。
- [x] 新增格式通过 Tiptap 本地扩展写入 ProseMirror JSONB；链接仅允许 http/https/mailto，渲染使用 noopener/noreferrer/nofollow。
- [x] 保持单一 React toolbar 挂载点，工具按钮阻止 mousedown 默认行为以保留编辑器选区；新增 CSS 兼容移动端换行。
- [x] 精简成功提示：新建笔记只说明创建完成，不再显示「当前文件夹视图保持不变」；归档/恢复和备份等成功反馈去掉不必要的解释尾句。
- [ ] 浏览器验收新增工具：下划线、高亮、链接、对齐、引用、分隔线、清除格式；重载后确认格式仍被 JSONB 正确保存。

## 第十三阶段：斜体修复、字体颜色与正文媒体

- [x] 斜体最终改回 StarterKit 内置 italic 扩展，工具栏调用 `toggleItalic()`；移除此前无法稳定生效的自定义 ItalicMark，正文保留 em 斜体样式。
- [x] 字体颜色支持多色选项；高亮支持多色底色并可清除；颜色通过 Tiptap Mark 属性保存在 content_json。
- [x] 增加 embeddedImage 与 embeddedAttachment Tiptap 原子节点；附件使用 React NodeView，图片尺寸改由 Tiptap Core 原生 ResizableNodeView 四角拖拽调整，不再使用自定义滑块及 50/75/100% 快捷值。
- [x] 图片与附件上传至用户/笔记专属 embedded-media 私有目录；只在节点属性保存 Storage path，不持久化签名 URL；图片显示和附件下载采用限时签名 URL。
- [x] 正文媒体单文件复用统一 50 MB 和 MIME allow list；保持当前 Storage RLS，不新增数据库迁移、不扩大访问权限。
- [x] 媒体删除采用先保存新正文 JSONB、后调用 Storage API remove 的顺序；删除整篇笔记时递归清理普通附件及内嵌媒体子目录。上传期间禁止切换笔记、删除笔记、退出或手动保存，避免媒体上传与笔记生命周期交叉。
- [x] ZIP 备份递归包含正文媒体；合并恢复根据 document_id_map 改写 JSONB 媒体路径，覆盖恢复沿用原路径。
- [x] GitHub Actions Run #103（commit 284ebca4）验证备份合并媒体路径映射；Run #106（commit 87701313）TypeScript、生产构建和 GitHub Pages Deploy 均成功。
- [ ] 用户浏览器验收：斜体、字体颜色/多色高亮、插入图片/附件、拖拽图片四角调整尺寸并重载确认尺寸持久化、删除后云端对象清理、离线删除后联网清理，以及 ZIP 合并/覆盖恢复媒体可用性。
- [x] 图片尺寸策略调整：使用 Tiptap 3.35.2 内置 ResizableNodeView 拖拽手柄，保持纵横比；提交后将像素 width/height 保存进图片节点 JSONB，并兼容旧版百分比 width。


## 第十四阶段：斜体工具与保存提示修正

- [x] 斜体使用 StarterKit 内置 italic 扩展，工具栏调用内置 `toggleItalic()`，不再重复注册同名 Mark；对中文编辑内容显式启用 oblique 合成，避免 CJK 字体缺少斜体字形时视觉上不倾斜。
- [x] 云端/本机保存成功提示改为仅由手动保存（「立即保存」或 Ctrl/⌘ + S）触发；约 0.9 秒防抖自动保存保持静默。
- [x] 手动保存若遇到自动保存正在进行，会复用进行中的保存任务，并在成功后显示一次手动保存结果；自动保存失败、版本冲突等错误仍正常提示。
- [x] 工具栏点击前记录 ProseMirror 选区，执行命令前在同一 Tiptap chain 内恢复选区；覆盖斜体、粗体、下划线、删除线、颜色/高亮、链接、段落/标题、对齐、列表、引用、代码块、分隔线、清除格式及撤销/重做。图片/附件插入也保留选区到异步上传完成。
- [x] 保存状态和「立即保存」入口统一放在笔记正文与附件之后的底部操作栏；滚动阅读时操作栏保持可见。
- [x] 仅返回格式元数据的 Supabase 聚合检查确认 14 篇笔记中已有 2 篇存储 italic mark；斜体问题应按中文字体视觉呈现修复，非数据层未保存问题。
- [ ] 用户浏览器验收：选中中文与英文分别点斜体，确认两者视觉倾斜且重载后仍保留；逐一验证其他格式工具作用于所选内容；确认同步状态与手动保存按钮显示在笔记顶部；等待自动保存不出现成功 Toast，手动保存才出现成功 Toast。


## 第十五阶段：引用块排版与笔记列表滚动

- [x] 引用块采用随正文字号缩放的相对字号，降低行高与段落间距；上下内边距和首尾子元素 margin 归零策略避免多余空白，长引用按内容自然增高。
- [x] 桌面端笔记列表卡片按视口高度限制，列表自身纵向滚动并吸附在视口顶部区域；标题保持固定、列表项不被压缩，滚动边界隔离。
- [x] 手机端笔记列表继续自然展开，不再添加内部纵向滚动；保留现有双列/窄屏单列卡片布局与页面整体自然滚动。
- [ ] 浏览器验收：引用短句/多段/列表在桌面和手机的上下间距；桌面建立多篇笔记确认列表标题固定、卡片区内部滚动、底部不会把页面带着滚动；手机确认列表自然展开且无双重纵向滚动。


## 第十六阶段：笔记隔离、固定列表与底部保存栏

- [x] 编辑器正文更新不再通过延迟 microtask 回写共享状态；标题/正文/标签改为 documentId 索引的草稿映射，每篇笔记保留独立工作副本，编辑器回调只能更新来源笔记对应的映射项。
- [x] 本机草稿恢复时同步更新当前 Tiptap 编辑器的 ProseMirror 文档，避免仅更新 React 草稿状态、但编辑器画面仍显示云端旧正文。
- [x] 「已同步至云端」状态、「立即保存」/冲突载入/草稿恢复入口合并至正文和附件之后的底部操作栏；桌面与手机滚动时保持在可见区域，并考虑手机安全区。
- [x] 桌面端整个笔记列表面板（标题+卡片区）sticky 固定在视口内，高度按可用视口计算，卡片区独立滚动；手机端解除 sticky 和固定高度，继续自然展开。
- [x] Supabase 只读完整性检查：14 篇笔记中 12 篇仍为空白初始正文，另 2 篇正文内容各自不同；未发现已填写笔记被保存成同一份正文的证据。未修改任何笔记数据。
- [ ] 用户浏览器验收：快速连续切换不同笔记并编辑/自动保存，确认正文、标签和标题始终归属当前笔记；恢复本机草稿后确认编辑器画面同步；检查桌面固定列表与短/高视口适配、手机列表自然滚动、底部保存栏不遮挡正文。


## 第十七阶段：文档草稿强隔离、编辑器工具栏生命周期与完整固定面板

- [x] 将编辑中的标题、正文 JSON 和标签从全局共享状态改为 EditableDocumentDraft，记录 documentId；当前笔记只读取 ID 相符的草稿，不再依靠 useEffect 重置时机隔离数据。
- [x] 所有草稿字段通过同一 updateActiveDraft 更新器写入；更新器在 React state updater 执行时再次校验 selectedDocumentIdRef，拒绝迟到的旧文档写入。
- [x] 笔记切换使用同步 ref + state helper；重复 refresh 不清除同一笔记的脏状态，筛选自动切换和快速点击通过 selectionRequestRef 丢弃过期选择请求。
- [x] 将 KnowledgeToolbar 移入对应 KnowledgeEditor，和 EditorContent 在相同 documentId + editorReloadKey 生命周期内挂载；图片/附件插入回调直接携带来源 Editor，不再依赖父层异步 editorBinding 才显示或执行。
- [x] 实时更新、载入云端版本及备份恢复在重建编辑器时清除旧文档草稿，保证 Editor 初始内容读取刷新后的云端正文。
- [x] 桌面端整个 .notes-panel 使用 sticky，并以视口可用高度约束；标题栏和列表内容整体固定，内部只滚动列表区。手机端仍解除固定以保留自然页面滚动。
- [ ] 必须在真实浏览器验证：不同笔记分别写入唯一文本、快速 A→B→C 切换、在切换瞬间自动保存、重新打开各笔记对照；检查工具栏每篇笔记均立即出现且按钮状态对应当前正文选区；桌面低/高视口及手机自然滚动。


## 第十八阶段：列表点击切换阻塞与空白测试笔记核查

- [x] 根因确认：点击列表项原先等待 persistDraft() 云端保存完成后才更新 selectedDocumentId；当当前笔记处于 conflict 或 recoveryPending 时，persistDraft 返回 false，导致切换操作完全不执行，标题和正文一直留在原笔记。
- [x] 列表点击及筛选导致的自动切换改为立即更新目标 ID；切换前先异步保存当前笔记本机快照，并在后台启动该笔记自己的云端保存。
- [x] 将活动草稿升级为按 documentId 建立的 Record 映射；切换到其他笔记不会覆盖/清空上一篇笔记的标题、正文、标签工作副本。
- [x] 将保存 Promise、保存中标志、冲突状态、恢复草稿待确认状态均按 documentId 隔离；A 笔记的未完成保存/冲突不会阻止 B 笔记切换和保存。
- [x] Tiptap useEditor 显式依赖 documentId 与 editorReloadKey；父级 key 和 hook dependencies 双重约束 editor 重建。onEditorReady 清理同时比较原 editor 实例身份，防止 StrictMode/重建期间旧实例清空新实例绑定。
- [x] Supabase 只读核查当前共 6 篇笔记：标题为「1」至「5」的 5 篇正文是同一种空白初始段落；「test」笔记为非空正文。数据库中不是多篇非空正文被错误合并；未修改或删除任何笔记数据。
- [ ] 用户浏览器验收：从列表逐篇点击 1–5 与 test，确认标题立即切换；给不同笔记填入独特正文并快速切换，等待各自自动保存，再逐一重开比对；测试当前笔记冲突时仍能切换到别篇并正常保存。


## Stage 19 — Single-host editor lifecycle rearchitecture

- Live DOM inspection confirmed repeated editor toolbars and `contenteditable` roots accumulated after each note selection; this was an editor-instance/DOM lifecycle defect, not duplicate cloud note data.
- Removed the keyed `KnowledgeEditor` remount and the `useEditor` dependency-driven recreation path. The workspace now retains one React-owned editor host.
- Each document transition explicitly creates a Tiptap Core `Editor` into that stable host; cleanup destroys the previous instance and clears the host before the next instance is installed. This also isolates undo/redo history between notes.
- Embedded image and attachment extensions resolve the document ID through the editor instance's document-scoped getter, preserving private signed-URL behavior without remounting the React editor host.
- No Supabase rows, note contents, or Storage objects were changed.


## Stage 20 — Full note-list panel and selected-note scroll position

- Desktop note-list panel height now reserves the page title/intro region above the work area, so the panel's top, left, right, and bottom borders fit in the initial viewport; the list itself retains independent vertical scrolling.
- Selecting a note scrolls the document to the selected note's title/top, using smooth scrolling unless reduced motion is enabled. Re-selecting the already-active item also returns to its top; automatic selection after filter changes does the same.
- The target uses an 84px scroll margin to remain clear of the sticky workspace header.


## Stage 21：固定工作台与独立滚动区域

- 桌面知识库改为固定 100dvh 工作台；页面不再因笔记正文或列表内容增长而整体滚动。顶部导航、侧边栏、标题区和页脚占据固定布局空间，工作区内部严格使用 min-height:0 管理滚动边界。
- 笔记列表面板完整固定在工作区内：面板标题固定，只让列表卡片在 .notes-list 内滚动。编辑器面板独立占据剩余高度，标题、标签、正文、附件和保存栏统一在 .note-editor 内滚动。
- 新增折叠笔记列表入口；折叠后编辑区扩展至整行，并在编辑器工具栏（以及空状态）提供展开入口。没有宽度拖拽或自由调整宽度功能。
- 选择笔记后只将 .note-editor 自身 scrollTop 重置到顶部，不再调用 scrollIntoView/window.scrollTo，也移除了依赖全局窗口滚动的返回顶部按钮。
- 手机端使用紧凑的固定视口布局，列表和编辑区纵向排列且各自内部滚动；侧栏标签/文件夹仍可横向浏览。切换与折叠行为保持一致。
- 此阶段只修改前端布局和交互，不访问或修改 Supabase 数据及 Storage 对象。GitHub Actions Build/Deploy 是发布验证依据；仍需在真实桌面与手机浏览器中检查视口高度、内部滚动、折叠/展开和连续笔记切换。


## Stage 22：编辑器吸顶与附件/保存栏布局修正

- KnowledgeEditor 移除中间的 .tiptap-editor 布局包装层；唯一工具栏与稳定 ProseMirror host 成为 .note-editor 的直接子节点，确保 sticky 的包含块和滚动参照容器就是编辑区本身，而不是会随正文离开视口的内部短容器。
- 编辑器正文 host 改为自然内容高度并允许占据短内容的剩余空间；正文超出时由 .note-editor 统一滚动，不在 Tiptap host 内再制造第二个滚动区域。
- 附件面板与底部保存栏固定为不可收缩的纵向 flex 项，保持在正文之后的正常顺序；保存栏继续在编辑区滚动容器底部吸附，并保留 safe-area 间距。
- 未改变编辑器创建/销毁、文档隔离、格式化命令、附件上传/删除、保存逻辑或 Supabase 数据。
- 需在桌面和手机真实浏览器验收：长正文滚动时工具栏持续吸顶；附件列表完整显示且不被挤压；保存栏固定在编辑区底部但不遮挡最后一项附件；短正文时底部操作栏保持合理位置。


## Stage 23：折叠后编辑区完整扩展

- 折叠笔记列表时，编辑面板明确占据工作区第一行和全部列宽，不依赖 Grid 自动放置规则。
- 同步解除正文在普通布局下 760px 的最大宽度限制；折叠后编辑正文、编辑工具栏、附件和保存操作均使用扩展后的可用宽度。
- 修复移动端折叠缺口：折叠时隐藏列表面板并将网格收敛为单行，编辑区不再被挤到隐式第二行或产生残留空白。
- 展开后恢复原来的列表/编辑双栏比例与常规正文最大宽度。没有改变笔记数据、编辑器生命周期或保存逻辑。


## Stage 24：编辑属性与标签区域简化

- 将文件夹分类、更新时间、版本和标签编辑合并到同一属性卡片；分类信息在上行，标签在下行，保留标签新增、回车/逗号确认、失焦提交、删除和数量上限行为。
- 更新时间在编辑区显示为本地时区的 `YYYY-MM-DD HH:mm:ss`，列表摘要日期格式不变。
- 移除独立的标签说明行和“正文 / 自动保存”提示，减少重复信息；编辑工具栏、正文、附件和保存栏的结构与行为保持不变。
- 仅修改前端排版与时间格式化，不改动笔记数据、Supabase schema、Storage、保存策略或编辑器生命周期。
- 桌面端和窄屏均对属性卡片、标签换行、时间数字排版做了适配；仍需在真实浏览器检查不同宽度与长标签情况下的视觉效果。


## Stage 25：单行编辑状态栏

- 将笔记标题、分类选择、标签编辑、精确到秒的更新时间、版本号、同步状态、恢复本机草稿、手动保存、收藏/归档/删除和展开笔记列表入口整合进同一条横向状态栏。
- 富文本编辑工具栏保留为唯一独立控制行，并吸附在状态栏下方；正文、附件仍按原顺序显示。
- 状态栏在窄屏采用横向滚动而不是折行或压扁时间/标签；标签区域本身也可横向浏览，保留标签增删和输入行为。
- 原底部手动保存、冲突时载入云端、本机草稿恢复入口已迁入状态栏；保存状态使用短文案，悬停提示完整状态。保存逻辑、冲突处理、草稿恢复和编辑器生命周期不变。
- 未改动笔记数据、Supabase schema、Storage 对象或保存服务。需在真实浏览器验收状态栏窄屏横向操作、键盘可达性、标签编辑，以及工具栏吸顶不与状态栏重叠。


## Stage 26：状态栏元素分区与标签折叠

- 状态栏改为三个清晰区域：左侧标题、中段分类/标签、右侧更新时间/版本/同步状态；收藏、归档、删除、保存与草稿恢复集中在最右操作区。
- 标题设置优先弹性宽度；分类与标签合并为属性区；元信息单独靠右排列，避免混杂。
- 标签默认显示前两个，其余以 `+N` 收纳；点击可展开剩余标签，再次点击收起。标签编辑、移除、Enter/逗号确认及 12 个上限保持。
- 操作区在横向溢出时通过 sticky 固定在可视区域右侧；窄屏可横向查看标题与属性，操作按钮仍保持易触达。
- 调整富文本工具栏的 sticky top 偏移，避免滚动时与状态栏重叠。未改动文档数据、保存逻辑、Supabase 或编辑器生命周期。


## Stage 27：修正分类/标签图标间距与固定式状态栏

- 分类下拉使用自定义 ChevronDown 箭头，关闭原生 select 箭头，明确预留箭头内边距，避免与分类文字/标签图标发生重叠。
- 分类图标、下拉箭头、分类/标签分隔线、标签图标设置独立 flex 基宽与间距，不再使用标签图标的 sticky 定位。
- 状态栏继续吸顶固定在编辑区顶部，但移除悬浮卡片的圆角、阴影和半透明效果，改为与编辑区融为一体的平直背景和底部分隔线。
- 同步调整富文本工具栏的吸顶偏移，保持滚动时位于固定状态栏下方。
- 不改动笔记数据、标签行为、保存逻辑或 Supabase。需在真实浏览器检查 760px 至 1100px 窄桌面以及手机端横向滚动。


## Stage 28：状态栏与编辑工具栏顶部双固定

- 状态栏顶部贴齐编辑面板上沿：note-editor 取消顶部内边距，状态栏不再使用负向顶部位移；背景延伸到编辑区左右边缘，无顶部空隙。
- 富文本工具栏改为第二条吸顶控制行，sticky top 使用状态栏实际高度（桌面 46px、移动端 44px），滚动正文时始终紧贴状态栏下方。
- 两行使用相邻但独立的层级，状态栏 z-index 高于工具栏；工具栏使用不透明背景和轻微底部分隔阴影，避免正文滚动时透出或相互覆盖。
- 不改动正文、标签、附件、保存、编辑器生命周期或 Supabase 数据。需在真实浏览器验证长文滚动、工具栏多行换行、手机端安全区域和状态栏横向滚动。

- 状态栏与富文本工具栏之间取消额外垂直间距，两行直接相接，形成连续的固定编辑控制区。


## 当前项目状态汇总（2026-12-17）

### 产品与功能

- **基础形态已完成**：单用户个人知识库；React + TypeScript + Vite 静态前端部署在 GitHub Pages；Supabase Auth、PostgreSQL、Realtime 和私有 Storage 提供云端能力。
- **知识管理已实现**：文件夹与笔记 CRUD、搜索、标签、收藏、归档/恢复；当前文件夹上下文中新建笔记；文件夹重命名。
- **编辑器已实现**：Tiptap 富文本（文字样式、字体颜色/多色高亮、安全链接、段落/标题、对齐、列表、引用、代码块、分隔线、清除格式、撤销/重做）；正文图片和附件节点、图片四角等比例拖拽缩放。
- **保存与恢复已实现**：约 0.9 秒防抖自动保存、手动保存、Ctrl/⌘ + S、版本条件更新、Realtime 冲突提示、IndexedDB 本机草稿和恢复确认。
- **数据安全与管理已实现**：私有附件管理；ZIP 备份、校验、预览、合并/覆盖恢复；个人数据双重确认重置；数据库与个人附件容量统计。
- **工作台体验已完成主要实现**：固定视口工作台、列表/编辑区独立滚动、笔记列表折叠、右上角 Toast、单行笔记状态栏，以及顶部连续吸附的富文本工具栏。

### 当前编辑区布局基线（Stage 25–28）

- .note-editor 是编辑器自己的滚动容器；状态栏、工具栏、正文 host 和附件面板按直接子项/顺序布局，不能为吸顶控制行新增中间滚动包装层。
- 状态栏在滚动容器顶部吸附并贴齐上边缘；样式为平直、无悬浮卡片阴影的状态行。桌面高度 46px，手机高度 44px。
- 富文本工具栏作为第二条吸附控制行，top 使用 --note-statusbar-height，紧接状态栏下方，二者之间没有额外垂直间距；工具栏使用不透明背景并位于状态栏下层。
- 分类下拉使用自定义箭头并为图标预留间距；标签默认折叠显示前两项，剩余项由 +N 展开。窄屏状态栏保持单行横向滚动。

### 代码与发布验证基线

- Stage 28 UI 布局基线：8dab643c86b7b772ca3daa625bfde673cfa935b5；最新工程审查 HEAD：67163b12a332f4c63c33afee4d193bc9d68f0f28。
- 对应 GitHub Actions Run #173（ID 49999763042）已完成且成功：Supabase 前端配置校验、TypeScript 检查、Vite 生产构建、Pages artifact 上传和 GitHub Pages Deploy 均通过。
- 网站：https://ljw-1997.github.io/zhi_xing/；运行记录：https://github.com/ljw-1997/zhi_xing/actions/runs/49999763042。
- 上述 CI 证明该提交可通过自动化类型检查、构建与发布；**不等同于真实浏览器人工验收**，不能据此将交互/设备端验收项勾选完成。

### 尚待人工验收

- PC 与手机实际视口（含 360px / 390px、760–1100px、桌面短视口）下的状态栏横向滚动、标签展开、分类箭头间距、两行吸顶层级和长笔记滚动。
- 编辑器单实例与笔记隔离：快速连续切换笔记、选区格式化、撤销/重做、自动保存状态、冲突时切换和本机草稿恢复。
- 图片/附件真实上传、预览/下载、尺寸持久化、删除后 Storage 清理；ZIP 导入/导出与恢复演练。
- 离线恢复、弱网、多设备并发修改、RLS 和数据库恢复边界的端到端验收。

本次文档整理未更改业务代码、笔记内容、Supabase schema、数据库记录或 Storage 对象。


## Stage 29：工程审计与可靠性加固（2026-12-17）

- [x] 修复保存竞态：云端保存成功后不再用请求开始时的旧快照覆盖仍在输入的编辑草稿；保存快照只推进云端基线，后续输入保留为下一轮待保存改动。
- [x] 修复元数据操作版本引用：保存结果同步更新 documentsRef；收藏、归档、移动等操作从最新记录读取 version，避免在先保存草稿后仍使用旧 version 导致误报冲突。
- [x] 备份 ZIP 清单在 inflate 前先检查中央目录声明的解压大小，并增加 2 MB 清单上限；同时校验清单条目数量、附件大小和 MIME allow-list。
- [x] 抽取备份路径、解压大小、MIME 与内嵌媒体路径重映射纯函数，新增 Node 内置测试覆盖路径穿越、超限大小、MIME 拒绝及路径映射。
- [x] CI 增加 npm audit（high 级别阈值）与单元测试步骤；增加 npm / GitHub Actions Dependabot 每周更新配置。
- [x] 新增 Supabase 权限加固 migration：收紧 profiles 当前 grants、撤销 trigger-only 函数直接执行权限，并撤销 public schema 未来对象对 API 角色的默认授权。
- [x] 两条生产 Supabase migration 已应用；profiles grants、public schema table/function/sequence default ACL 与 trigger 执行均复核通过。
- [ ] 真实浏览器人工验收保存过程中继续输入、连续切换、离线恢复、媒体恢复、窄屏双吸附及覆盖恢复失败场景。

本轮工程审计未变更任何个人笔记数据或 Storage 对象。审计报告见 ENGINEERING_AUDIT.md。CI 成功仅证明静态类型、单元测试、依赖审计、生产构建与部署流程通过，不等同于浏览器端到端验收。


- [x] 补充 sequence default ACL 二次核对：追加 migration `20261217074828_revoke_public_sequence_update_defaults.sql`，撤销初次权限加固后仍残留的 sequence UPDATE 默认权限；部署后再次核查默认 ACL。

- [x] 合并并发刷新：Realtime 事件触发的旧查询结果不再覆盖新查询；较旧调用等待最新刷新，避免旧回调提前清除冲突/草稿状态。


### Stage 29 最终验证记录

- [x] Supabase migration history 已与仓库文件名对齐：20261217074725、20261217074828；profiles grants、public default ACL、trigger functions 均已复核。
- [x] GitHub Actions Run #178（ID 50004453109；commit 67163b1）：npm audit、npm test、Supabase 前端配置校验、TypeScript、Vite build、Pages artifact、GitHub Pages Deploy 全部成功。
- [ ] 浏览器 E2E 与真实设备人工验收仍未执行，CI 通过不能替代此项。

- [x] 生产权限第三道加固：应用 migration `20261217075405_revoke_global_public_function_execute`，撤销 postgres 新建函数默认继承的全局 PUBLIC EXECUTE；事务内创建临时函数/表/序列验证 anon 与 authenticated 默认都无执行/读取/使用权限，随后回滚测试对象。


## Stage 29 — 附件上限提升至 50 MB

- 附件和正文嵌入媒体统一使用 `attachmentLimits.ts` 中的单文件上限常量：50 MiB（52,428,800 bytes）。
- ZIP 备份导出与导入复用同一个上限，避免出现“可以上传却无法备份/恢复”的限制不一致。
- 上传区提示和超限错误同步更新为 50 MB；允许的 MIME 类型、私有 bucket、RLS 与签名 URL 机制不变。
- 生产 Supabase migration `20261217082723_increase_attachment_limit_to_50mb` 已应用；`knowledge-attachments.file_size_limit` 已核验为 52,428,800，bucket 仍为 private。
- Supabase Free 项目的全局单文件上传上限最高为 50 MB；bucket 级上限不能超过 Dashboard Storage Settings 中的项目全局上限。若全局设置被手动调低，仍需在 Dashboard 将其设为至少 50 MB。


## Stage 30 — 附件上传根因修复与 ZIP 类型支持

- Supabase Storage logs（storage_logs）在 2026-12-17 观察到 3 次 `storage.object.upload` 返回 HTTP 400。失败对象路径均含 URL 编码的中文文件名 `证书.png`，请求体约 80,007 bytes；这不是 50 MiB 大小上限触发。
- 旧实现虽然清理了路径分隔符和控制字符，却把中文/未列入 Storage 对象键允许字符集的原始文件名直接拼入 object key。PDF/PNG MIME allow-list 原本已存在；当前日志样本直接证明 PNG 文件名路径失败，未发现相同时间范围内的 PDF 失败样本，PDF 仍受同一对象键生成逻辑影响。
- 新增 `attachmentValidation.ts`，统一维护 MIME allow-list 和扩展名映射；兼容浏览器把 PDF/PNG/ZIP 报为 `application/octet-stream`、`application/x-pdf`、`application/x-zip-compressed` 等非标准值时，按已知文件扩展名归一为 bucket canonical MIME；冲突的已支持 MIME/扩展名组合会拒绝。
- 新对象 key 的文件名后缀改为 URL-safe Base64（仅 ASCII 字母、数字、`-`、`_`），原始名称在列表中解码显示，下载签名 URL 也指定原始文件名；既有旧 key 仍按原规则解析，兼容历史附件。
- 普通附件区和正文内嵌附件选择器均支持 ZIP；ZIP MIME 为 `application/zip`，备份导入 MIME allow-list 与上传校验复用同一集合。图片插入按钮仍只接受图片。
- 生产 Supabase migration `20261217083647_allow_zip_attachments` 已应用，bucket `knowledge-attachments` 的允许类型新增 `application/zip`；仍为 private，50 MiB 上限与原 Storage RLS 不变。
- 新增测试覆盖 PDF/PNG/ZIP MIME 归一、类型冲突、中文/特殊字符文件名编码与解码、legacy key 显示。真实浏览器的 PNG/PDF/ZIP 上传仍需验收；CI 不等于真实网络上传回归。
- 另有独立的可靠性改进：目前仍使用 Supabase 标准单请求上传。官方建议超过 6 MB 或网络不稳定时采用 TUS resumable upload；本轮日志中的 80 KB 失败不由该因素解释，TUS 应作为后续大文件稳定性增强。


## Stage 31 — 大文件 TUS 可续传上传

- 新增 `storageUpload.ts`，普通附件、正文内嵌图片/附件、备份恢复暂存文件统一使用一个 Storage 上传服务。
- 大于 6 MiB 使用正式版 `tus-js-client@4.3.1`；不超过 6 MiB 保留标准上传。TUS chunk size 固定 6 MiB，使用 Supabase 直连 Storage hostname、当前用户 access token 与 publishable key。
- TUS retry delays 为 0/3/5/10/20 秒；网络异常、408、409、423、429 和 5xx 自动重试。成功后移除续传 fingerprint；失败保留可续传 URL，重新选择同一文件时按 bucket + 用户/笔记目录 + 文件名/大小/修改时间恢复；已过期的 404/410 session 会清除本地失效记录。
- 附件面板显示当前文件名、百分比和已传/总字节；正文媒体上传进度显示在编辑器状态栏；备份恢复显示当前附件进度和整体字节进度。标准上传会显示开始/完成状态。
- 新增纯函数单元测试覆盖 6 MiB 边界、direct Storage endpoint 解析、可重试 HTTP 状态与退避配置。
- 本阶段不改变 bucket、MIME allow-list、RLS、对象路径规范、50 MiB 单文件上限或数据库结构。
- 真实网络中断/刷新后续传仍须在浏览器实测；CI 测试只覆盖策略函数和构建，不能代替真实 TUS 会话验收。


## Stage 32 — 全屏编辑模式

- 笔记状态栏新增全屏编辑切换按钮；进入后当前笔记编辑区占满可用视口，隐藏侧栏、笔记列表、全局导航和页面说明。
- 优先使用浏览器 Fullscreen API；不支持或受限时退化为应用内 fixed 全屏布局，兼容移动端浏览器。
- 状态栏按钮可退出；原生全屏支持浏览器 Esc 退出，CSS fallback 也监听 Esc。
- 不涉及数据库、Supabase、附件权限或笔记数据结构变更。
- 构建与部署状态以 Stage 32 对应的 GitHub Actions 提交为准；尚未通过真实桌面/手机浏览器手工验收。


## Stage 33 — 页面全屏（已按后续需求改为编辑区全屏）

- 全屏请求目标改为整个 `.knowledge-shell`，不是单独的笔记编辑节点；原生 Fullscreen API 与 CSS fallback 都保留侧栏、顶部导航、笔记列表、页面标题和编辑器。
- 全屏时工作区继续使用视口高度布局；编辑面板、滚动区和正文容器按可用宽高伸展，正文宽度上限提升到 1100px，移动端使用全宽。
- Tiptap 新增段落级 `paragraphSpacing` 属性，工具栏可选 0/8/12/18/24/32px；该值写入文档 JSON，随自动保存、云端同步和重新加载保留。旧段落默认 18px。
- 标签改为在标签容器内部横向滚动，标签图标固定在最左侧，不再只显示前两个标签；移除标签仍可直接操作。
- 本阶段只修改前端，不变更数据库、Supabase Storage、RLS 或迁移。真实浏览器桌面/移动端交互仍需手工验收；CI 成功只代表自动化构建和部署通过。

- 移动端全屏保持侧栏原有自适应高度（36dvh 上限），主内容区继续占据剩余高度，避免侧栏因桌面全屏高度规则挤占整个屏幕。


## Stage 34 — 编辑区全屏、引用字号适配与标签数量提示

- 按最新需求，全屏目标恢复为单篇笔记的 `.note-editor`，不是整个知识工作台；侧栏、顶部导航和笔记列表不进入浏览器全屏。Fullscreen API 不可用时，CSS fallback 只隐藏编辑区以外的页面区域。
- 全屏时编辑器正文容器宽度上限 1100px，移动端全宽；状态栏、格式工具栏、正文、附件区和底部保存操作都留在编辑区中。
- 引用块不再强制缩小字体或使用固定行高；引用内边距、段落行高和段落间距改用 em / inherit，随实际字号缩放。
- 标签栏默认显示前两个标签，超过部分显示 `+N` 数字按钮；点击展开后可横向查看并移除其余标签，Tag 图标在展开滚动时固定在左侧。
- 段间距可调功能保持不变，本轮没有数据库、Supabase、Storage、RLS 或迁移修改。仍需真实桌面/移动浏览器手工验收。


## Stage 35 — 列表展开时的标签计数与全屏尺寸修正

- 状态栏标签区默认仅占用一个标签位，剩余标签数量按钮改为标签滚动容器外的独立 flex 项，数字不会再被容器的 overflow:hidden 裁切。
- 针对编辑区较窄（例如笔记列表展开）的情况增加按编辑区容器宽度触发的紧凑布局，收缩标题、文件夹与标签的占位，并隐藏非关键日期/版本文本，优先给标签计数和操作按钮留出空间。
- 原生 Fullscreen 与 CSS fallback 都把当前 .note-editor 固定到视口四边，明确锁定 100vw × 100dvh，不再继承笔记列表折叠/展开时网格列的原始尺寸。
- 不涉及数据库或 Supabase 变化。


## Stage 36 — 正文全屏宽度一致与标签控件固定顺序

- 正文容器在原生全屏和 CSS fallback 下统一覆盖编辑区全宽（100% / max-width:none / 左右 margin 0），并覆盖“笔记列表折叠”状态遗留的宽度规则，确保列表展开或折叠后进入全屏时正文起始位置和可用宽度一致。
- 标签状态栏内部顺序固定为：标签图标、可滚动标签 chip 列表、独立 +N/收起按钮、固定宽度的添加标签输入框。数字始终位于“+ 标签”输入框左边；只有 chip 列表参与裁切或横向滚动。
- 通过编辑区容器查询压缩窄列内的标题、文件夹与标签输入宽度，避免标签列表区域挤压或遮挡数字/添加入口。
- 无数据库和 Supabase 变化。


## Stage 37 — 笔记列表精简与状态栏完整显示

- 笔记列表卡片只保留笔记标题、所属文件夹和更新时间；移除正文摘要、标签、收藏/归档标记及装饰图标，标题和文件夹过长时分别省略，不影响日期可见。
- 编辑状态栏在笔记列表展开、编辑列收窄时不再隐藏更新时间或版本号；状态栏时间显示为精简的月-日 时:分，完整年月日时分秒保留在时间悬停提示和 dateTime 属性中。
- 对标题、分类、标签控件、状态信息和操作按钮设置窄列弹性尺寸；移除右侧操作区粘性遮挡，确保标签后面的更新时间及状态栏操作在常见桌面展开布局中同栏可见。
- 无数据库、Supabase、Storage 或 RLS 变更；需以对应 GitHub Actions 与实际浏览器窗口检查作为最终验收。


## Stage 38 — 状态栏整体均衡单行布局（2026-12-17）

- 按均衡单行方案重组编辑状态栏：左侧为笔记标题与文件夹，中部为标签与更新时间，右侧集中同步状态、草稿恢复和编辑操作。
- 标签区不再占满剩余宽度；标签列表按内容自然收缩，保留 +N 与添加入口，避免标签较少时出现大面积空白。更新时间与同步状态分别位于中区和右侧操作组。
- 右侧操作组取消此前粘性遮罩和渐变阴影，改为轻量分隔线；窄编辑区使用容器查询压缩标题、分类、标签、时间和图标尺寸，极窄时允许状态栏自身横向滚动，避免裁切控件。
- 仅调整前端 JSX / CSS，不涉及 Supabase、数据库 schema、RLS、Storage 或数据迁移。CI 构建通过不代表真实浏览器视觉验收；需在列表展开/折叠和移动端分别检查。


## Stage 39 — 状态栏细竖线分组（2026-12-17）

- 在标题/文件夹、文件夹/标签、标签/更新时间、更新时间/同步状态、同步状态/操作区之间统一加入 1px 低对比度灰绿色竖线。
- 竖线高度约 16px，窄编辑区按比例收至 13–14px；分隔线左右留白统一，不在各操作图标之间增加线条。
- 同步状态与操作按钮之间使用独立分隔符，移除操作组原有重复左边框，避免双线和间距不一致。
- 仅调整状态栏 JSX/CSS 与项目记录，无 Supabase、数据库、Storage、RLS 或迁移变更。


## Stage 40 — 单层四组式状态栏（2026-12-17）

- 状态栏保持单行，并收敛为四组：标题+文件夹、标签、更新时间+版本+同步状态、操作按钮。
- 仅在四组之间保留三条细竖线；标题与文件夹不再额外分隔，时间/版本/同步状态同组，操作图标内部不再插线。
- 标签区按内容自然收缩；更新时间与同步状态位于同一信息组；右侧操作组保持连续，并固定靠右。
- 列表展开导致编辑列变窄时，容器查询压缩各组与图标尺寸；极窄空间允许状态栏横向滚动，避免内部控件被裁切。
- 纯前端 JSX/CSS 调整，无 Supabase、数据库、Storage、RLS 或迁移变化。


## Stage 41 — 状态栏分隔符拖动与布局记忆（2026-12-17）

- 三个组间分隔符改为可拖动的列宽调节柄，拖动时只改变相邻两组的宽度权重；支持触屏指针、键盘左右方向键微调，Home 或双击恢复默认比例。
- 四组比例按 Supabase 登录用户 ID 命名空间保存在浏览器 localStorage；拖动结束即保存，刷新或同一浏览器重新登录同一账号后恢复。不同账号使用独立布局。此偏好为设备/浏览器本地设置，不会在设备之间同步。
- 新增纯函数与 Node 测试覆盖比例验证归一、相邻列权重调整、最小宽度约束。
- 标题编辑框增加实际可用最小宽度，并与文件夹列分配独立弹性空间；窄编辑区继续压缩，但保留编辑框完整边界，特别狭窄时由状态栏横向滚动承载。
- 仅前端与本地偏好存储，不修改 Supabase schema、RLS、Storage 或用户笔记数据。


## Stage 42 — 状态栏标签滚动与字体层级优化（2026-12-17）

- 标签展开时增大标签组最小轨道宽度，并将标签 chip 列表设为独立横向滚动区；按编辑列宽度设置不同的滚动区宽度，保留标签计数、收起按钮和添加入口。
- 笔记标题字号明显高于状态栏其他文本；分类、标签、更新时间和同步状态字号同步上调并增强字重/对比度，窄列下保留可读的响应式字号。
- 移除状态栏版本号，释放元信息空间；更新时间和同步状态之间加入细竖线，元信息组内容右对齐，避免“已同步”之后残留大片空白。
- 纯前端 JSX/CSS 与状态栏拖动最小宽度约束调整；不修改 Supabase、数据库、Storage、RLS 或笔记数据。CI 通过后仍需实际桌面/移动浏览器检查标签滚动和拖动组合行为。


## Stage 43 — 页面标题横向区域压缩（2026-12-18）

- 页面标题区改为单行：左侧仅显示当前页面名称，右侧保留“新建笔记”按钮；移除英文眉题和说明文案。
- 桌面端标题行固定约 48px，移动端约 44px（极窄屏约 42px），减少笔记列表与编辑区上方的垂直占用。
- 长页面名称使用省略号，不挤压新建按钮；不调整顶部导航、列表面板或编辑器内部工具栏/状态栏。
- 纯前端 JSX/CSS 调整，不涉及 Supabase、数据库、Storage、RLS 或笔记数据。


## Stage 44 — 移除页面标题区并合并新建入口

- 完全移除笔记列表和编辑区上方的页面标题横幅，释放整段垂直空间；当前筛选/文件夹名称继续由顶部导航面包屑显示。
- 将“新建笔记”按钮迁入左侧笔记列表标题栏，与笔记数量和折叠按钮并排；使用紧凑文字+图标按钮，并提供悬停提示与无障碍标签。
- 内容区域顶部留白同步收紧；笔记列表和编辑器工作区直接上移、扩展，不改顶部导航、笔记卡片、状态栏或正文格式工具栏。
- 纯前端 JSX/CSS 修改，无 Supabase、数据库、Storage、RLS 或笔记数据变更。


## Stage 45 — 标题层级与单行格式工具栏视觉重构（2026-12-18）

- 将笔记标题输入框从状态栏提升为独立主标题行；文件夹、标签、更新时间、同步状态、草稿恢复及笔记操作保留在其下方元信息行。
- 格式工具栏按文字、段落、对齐、内容块、插入、历史操作分组，以统一尺寸图标、浅绿色工具承载面、轻分隔线与明确悬停/激活状态呈现；工具始终单行，窄屏横向滚动，不隐藏编辑能力。
- 保留 Tiptap 选择恢复、所有格式命令/颜色菜单/段间距/媒体插入/撤销重做、自动保存及云端冲突/离线草稿行为。
- 状态信息的四组宽度调节仍可拖动、触摸、键盘微调并恢复默认；新版本本地布局键重置旧标题/文件夹组合下的组宽度预设。
- 前端 JSX/CSS/本地布局偏好与布局单元测试；无 Supabase、数据库 schema/RLS、Storage 或笔记数据变更。


## Stage 46 — 横向工具栏弹出菜单兼容

- 颜色面板与段间距菜单改为独立浮层定位，避免单行横向滚动容器裁切菜单。
- 点击外部、滚动页面或调整窗口时关闭浮层；继续保留原有颜色应用、清除颜色与段间距命令及编辑器选区恢复行为。
- 仅前端菜单呈现与交互调整，无后端或用户数据变更。


## Stage 47 — 弹窗式大屏编辑、空状态导航与顶部面板封闭（2026-12-18）

- [x] 新增应用内弹窗式大屏编辑：桌面端居中弹窗，手机端全屏；不调用浏览器原生 Fullscreen API。
- [x] 修复笔记列表展开/折叠进入大屏时布局不一致；弹窗正文使用相同宽度和边距规则。
- [x] 标题栏、笔记属性栏、格式工具栏从弹窗顶部连续铺开并吸附；正文和附件保留独立留白。
- [x] 「全部笔记」「我的收藏」「归档笔记」底层集合为空时隐藏导航/打开列表控件；搜索无结果不误判为集合为空。
- [x] 修复弹窗遮罩层位于编辑器面板外部，避免受编辑面板 overflow 裁切。
- [x] 置顶笔记排序优先于新建笔记；文件夹计数在桌面侧栏统一右对齐。

## 工程清理审查 — 2026-12-18

### 范围与发现

- [x] 复核 main 源码审计基线 `02ce4d88264b7484c7965fd9784e16d6d133c4be`：Git tree 67 个条目，55 个文件、12 个目录。
- [x] 覆盖 React/TypeScript 源码、5 个知识库组件、10 个 service 模块、两份 CSS、3 个测试文件、依赖/构建配置、GitHub Actions、13 个 Supabase migrations、5 份 Markdown 文档和 favicon。
- [x] 核对 package.json / package-lock.json 根包、版本和依赖清单一致；TypeScript strict、noUnusedLocals、noUnusedParameters 均启用。
- [x] 未发现可确认孤立的业务组件、service、测试或静态资源；保留全部 13 个 migration，不改写已应用迁移。
- [x] 源码扫描未发现 TODO、FIXME、debugger 或 console.log；Auth session 恢复失败时的 console.error 为必要错误日志。
- [x] 清除两份 CSS 中确认无当前 JSX 引用的旧样式：全局 CSS 移除 88 组规则/100 个选择器分支；工作台 CSS 移除 50 组规则/51 个选择器分支。合计移除 138 组规则、151 个选择器分支，减少 12,385 bytes。
- [x] 保留当前组件仍使用的 toast、附件、批量删除、置顶、状态栏拖动、媒体和 Tiptap 样式；没有按选择器重复次数机械合并 CSS。
- [x] 对应源码审计基线的 GitHub Actions Run `50239307944`：npm audit、15/15 测试、Supabase 配置校验、TypeScript/Vite build 和 Pages Deploy 全部成功。

### 尚待验证与审计边界

- [ ] 需要真实浏览器回归桌面/手机弹窗尺寸、标题/属性/工具栏顶端吸附、长文滚动、列表展开/折叠及空集合导航。
- [ ] 媒体上传/下载/删除、ZIP 备份恢复故障演练、离线同步、多设备冲突仍需端到端验收。
- [ ] 本轮 GitHub 远端审查无法查看开发者本机未提交/未跟踪文件；CSS 仍保留具有断点/容器查询/sticky 依赖的历史覆盖规则，后续合并需先建立视觉基线。
- [ ] Supabase Dashboard 的实时配置和 migration history 未在本轮重新查询；本轮没有进行任何数据库或云端数据修改。

### 本轮结论

未发现可安全删除的独立业务源码文件、service、测试、迁移或静态资源。清理范围限定为有明确证据不再被当前 JSX 使用的旧 CSS。产品功能与历史 migration 保留；真实浏览器验收继续作为未完成事项。


## Stage 48 — 数据与备份一屏双栏布局（2026-12-18）

- [x] 桌面端采用双栏仪表盘：左侧完整备份/恢复，右侧空间用量；重置个人数据与底部操作独立成行。
- [x] 标题与关闭按钮继续固定在窗口顶部；内容区和遮罩层均不使用纵向滚动条。
- [x] 压缩冗长说明并保留账号归属、SHA-256、覆盖恢复、用量来源、参考额度及提醒阈值等关键信息。
- [x] 手机窄屏改为紧凑响应式排版；针对较矮视口进一步压缩间距，恢复校验结果与恢复进度仍保留。
- [x] 仅调整 DataManagementDialog JSX 与前端 CSS；不修改备份 ZIP 格式、Supabase、数据库、Storage 或个人数据。
- [ ] 需要真实浏览器检查桌面宽屏、平板、手机窄屏、短视口及恢复校验/进度状态是否全部完整可见。


## Stage 49 — 数据与备份面板去除多余留白（2026-12-18）

- [x] 弹窗高度改为内容驱动，不再默认撑满 640px/680px。
- [x] 恢复卡片、用量卡片按内容自然高度排列，删除双栏网格的剩余空间强制分配。
- [x] 桌面端保持左右分栏；移动端保持双操作卡片与下方用量摘要布局。
- [x] 保留屏幕高度上限和短视口紧凑间距，不引入常态滚动条。
- [x] 仅修改前端 CSS，不涉及备份逻辑、Supabase、数据库、Storage 或用户数据。
- [ ] 需真实浏览器检查不同视口、恢复校验结果与恢复进度状态下的内容完整可见性。


## Stage 50 — 全量工程复审与残余代码清理（2026-12-18）

- [x] 以回退基线 `2093536f5cfcb308f33150d5bdf107e3bab3d492` 重新盘点 Git tree、入口依赖关系、组件/service、测试、配置、部署工作流和 Supabase migrations。
- [x] 对照当前 JSX/DOM 类名清理两份 CSS 中已无引用的旧版 UI 选择器：`src/styles.css` 移除 90 个选择器分支；`workspace-layout.css` 移除 47 个选择器分支。保留动态状态、Tiptap/ProseMirror、媒体查询、sticky 和当前布局样式。
- [x] 两份 CSS 均从回退基线重生；最终内容逐字匹配安全清理结果，保留规则内的声明未被删改。合计删除 123 个规则块、137 个失效选择器分支，减少 11,786 个字符。
- [x] 全部 TypeScript/TSX 模块均处于入口或测试引用链中；未发现可确认孤立的业务源码、service、测试或静态资源文件。
- [x] 保留全部 13 个 Supabase migrations；不重写历史迁移，不更改 schema、RLS、Storage policy 或云端用户数据。
- [x] 核对 package.json / package-lock.json 根依赖一致；所有直接依赖均有运行时/peer 用途，`@tiptap/pm` 保留为 Tiptap peer dependency。
- [x] 全部 TypeScript/TSX 和测试文件扫描未发现 TODO、FIXME、XXX、debugger 或 console.log；Auth session 恢复失败的 console.error 保留为必要错误日志。
- [ ] 真实浏览器桌面/平板/手机视觉回归、短视口、编辑器吸附、弹窗恢复进度和媒体上传 E2E 仍需手工验收；CI 不替代该项。


## 第十一阶段：笔记属性栏紧凑布局（方案 A）

- [x] 保留四个固定顺序分组（分类、标签、更新时间/同步状态、操作）与三个相邻拖拽分隔条；拖拽、方向键微调、双击/Home 恢复默认比例和按用户本地保存均保留。
- [x] 标签折叠态显示前两项，计数仅统计剩余项（例如 5 个标签显示 2 项 +3）；展开态显示全部标签并在标签列表内横向滚动。
- [x] 移除前两项 chip 的宽度省略限制；标签分组按可见内容计算最小宽度，拖动分隔条不能将其压缩到内容宽度以下。
- [x] 收紧分隔条与组内间距；当窗口无法容纳所有分组时，使用状态栏横向滚动，不以截断前两项来换取单行展示。
- [x] 新增标签显示计数的单元测试。仅涉及前端布局和展示逻辑；未改动数据库、Supabase、备份格式或用户数据。
- [ ] 在真实浏览器人工验收：至少 2 个短标签/长标签、3 个以上标签展开滚动、拖动三条分隔线、键盘微调，以及 320–1100px 窄宽行为。CI 通过不替代视觉验收。


## 第十二阶段：D1 笔记标题与属性融合式固定布局

- [x] 标题、分类与标签并入同一条标题栏；标题在左，分类路径和标签紧随其后，收藏、更多操作和保存按钮置于右侧。
- [x] 更新时间与云端/本机保存状态移至第二层辅助信息行；在桌面端轻量显示，手机端通过属性按钮展开。
- [x] 归档/恢复、删除和本机草稿恢复收纳进原生 details/summary 更多菜单；收藏和保存保留快捷入口。
- [x] 删除三个拖拽分隔条及指针/键盘 resize 逻辑、四组比例 state、按用户 ID 的状态栏宽度 localStorage 持久化与旧宽度服务；替换为独立的标签显示纯函数测试。
- [x] 手机端采用固定的两行标题属性布局；标签列表在自身范围内横向滚动，避免控制按钮被挤出。
- [x] 仅前端实现；无 Supabase schema/RLS/Storage、备份格式或用户数据变更。
- [ ] 真实浏览器验收：桌面标题长短、分类切换、标签增删与展开、更多菜单、保存/冲突、手机 320/360/390px 布局和大屏编辑吸附。

## Stage 53 — 标题独占首行、属性与工具分居第二行，状态移至页面底部

- [x] 标题输入框独占第一行，不与分类、标签或操作按钮争用横向空间。
- [x] 第二行左侧固定为文件夹/分类与标签；右侧集中收藏、更多操作、保存，以及当前视图适用的导航、笔记列表和大屏编辑工具。
- [x] 更新时间和动态同步状态从编辑器顶部移至页面最底部现有页脚，与云端/本机存储说明及“Ctrl / ⌘ + S 立即保存 · 自动保存约 0.9 秒后触发”提示并列显示。
- [x] 手机端同样显示底部修改/同步状态；按窄屏收紧按钮尺寸和属性区宽度，工具按钮保持可见，标签内容仅在自身列表内横向滚动。
- [x] 移除仅用于展开顶部元信息行的手机状态按钮与状态，不更改收藏、保存、归档/恢复、删除、本机草稿恢复、导航或编辑器功能。
- [x] 仅修改 KnowledgeWorkspace JSX、工作台 CSS 与交接/进度文档；无 Supabase、数据库 schema/RLS、Storage、备份格式或用户数据变更。
- [ ] 需真实浏览器检查桌面常规/列表折叠/大屏编辑及手机 320/360/390px，重点检查第二行所有工具、长标签和页面底部状态的完整可见性；CI 不能替代视觉验收。

## Stage 54 — 文件夹/标签分隔、更多菜单与列表展开按钮修整

- [x] 移除文件夹选择器旁重复的自绘下拉箭头，保留原生 select 箭头。
- [x] 文件夹分类与标签紧邻显示，中间加入低对比度圆点分隔符；文件夹按内容宽度收缩，避免标签被推远。
- [x] “更多”菜单增加明确的关闭/展开显示状态；展开后以图标和文字显示归档/恢复与删除，不展开时隐藏菜单内容。
- [x] 笔记列表折叠时的“展开列表”按钮恢复白底细边框胶囊样式并补充文字提示，移动端不再隐藏该入口。
- [x] 仅调整 KnowledgeWorkspace JSX、工作台 CSS 和项目文档；无数据库、Supabase、Storage、备份格式或用户数据变更。
- [ ] 真实浏览器检查菜单层叠/点击、文件夹箭头数量、分类标签间距，以及折叠笔记列表后在 320/360/390px 下按钮可见性。

## Stage 55 — 笔记列表按钮回归标题左侧、修复更多菜单显示

- [x] 笔记列表折叠后，“展开笔记列表”按钮回到标题输入框左侧。
- [x] 按钮简化为单一向右箭头，不再显示文字、边框胶囊或占用右侧工具区。
- [x] “更多”菜单改为相对触发器定位的绝对浮层，明确设置白色背景、边框、阴影、层级和可见溢出，避免被标题栏/工具容器裁切。
- [x] 归档/恢复、删除保留为独立可见菜单项。
- [ ] 真实浏览器检查不同视口下菜单浮层及列表按钮位置。


## Stage 56 — 归档/删除按钮常驻，标题按笔记列表状态对齐

- [x] 移除标题栏“三个点/更多”折叠菜单；归档/恢复和删除改为两个独立、常驻可见的按钮。
- [x] 在桌面端按钮显示图标与短文字；窄屏下收敛为独立图标按钮，但归档/删除仍各自直接可见。
- [x] 保留存在可恢复本机草稿时的直接恢复入口，不再依赖更多菜单。
- [x] 笔记列表展开时标题使用单列布局，紧靠编辑区左侧；仅列表折叠时才插入紧凑箭头列并将标题右移。
- [x] 修正桌面、移动端和 420px 以下窄屏的标题栅格列定义，避免列表展开时残留空白占位。
- [x] 仅调整 KnowledgeWorkspace JSX、工作台 CSS 与项目记录；不涉及 Supabase、数据库 schema/RLS、Storage、备份格式或笔记数据。
- [ ] 需真实浏览器验收桌面/移动端列表展开与折叠、常驻归档和删除按钮点击、长标签挤压及 320/360/390px 窄屏可见性。


## Stage 57 — 全量工程审查、残余 CSS 清理与生产数据库只读复核（2026-12-18）

- [x] 以 5f3ea4e6d752610db8d6096bee18e6ac3b68ee2b 为审计基线盘点 Git tree（67 项：55 文件、12 目录），核对 React/TypeScript 入口、组件、service、测试、依赖锁文件、Vite/TypeScript、Actions/Dependabot、静态资源、文档及 13 份 migrations。
- [x] import graph 未发现孤立的应用源码、service、测试或静态资源；未删除无证据可判定为冗余的文件/依赖。package.json 与 package-lock.json 根依赖清单一致；保留 Tiptap peer dependency @tiptap/pm。
- [x] 删除 src/styles.css 中 2 个失效规则块/2 个选择器分支，减少 210 字符。
- [x] 删除 workspace-layout.css 中 291 个失效规则块/321 个过期选择器分支，清除 14 个空 at-rule，并移除 7 个旧标题按钮祖先层级选择器；减少 39,605 字符。
- [x] 两份 CSS 合计减少 39,815 字符（约 39.8 KB）；清理后确认旧状态栏、手机 note-info、更多菜单及旧 folder/status selector 无残留，保留共享状态类、编辑器/附件/工具栏与响应式样式。
- [x] 更新 README、PROJECT_OVERVIEW、HANDOFF、PROJECT_PROGRESS 与 ENGINEERING_AUDIT，统一记录当前标题/属性栏、页脚状态、直接归档/删除操作与清理审计。
- [x] 只读核对 Supabase：生产 migration history 与仓库 13 份 migration 一致；profiles / knowledge_folders / knowledge_documents 和 Storage 表启用 RLS，业务行按 auth.uid() 隔离。
- [x] 记录外部 public.keepalive（RLS disabled critical）及 public.cleanup_keepalive()（mutable search_path warning）；两者不在 repo migration 中，未执行数据库写入或自动整改。
- [ ] 项目所有者需确认 keepalive 表/函数是否仍有保活用途，并决定 RLS 与服务端访问策略；建议 SQL 与审计详情见 ENGINEERING_AUDIT.md。
- [x] 清理提交 29d400a2a8ce356323ba97de13480811acde244e 对应 GitHub Actions Run 50264383169：npm audit、单元测试、Supabase 前端配置、TypeScript/Vite build、Pages artifact upload 与 deploy 全部成功。
- [ ] 真实浏览器桌面/手机回归、附件/备份/离线 E2E 仍待人工验收。


## Stage 58 — 手机端文件夹分类与标签横向滑动（2026-12-18）

- [x] 手机断点下将文件夹、分隔符、标签列表、剩余标签入口和新增标签输入纳入同一个独立横向滚动区域。
- [x] 文件夹名称与标签 chip 保留内容自然宽度，不再被固定 72/88px 分类列或 flex 收缩压缩截断。
- [x] 右侧收藏、归档/恢复、删除、保存和编辑器视图工具保持在横向滚动容器之外，不随左右滑动而移出视口。
- [x] 保留桌面端原有属性栏布局；仅对 760px 以下手机/窄屏规则生效，隐藏滚动条但保留触摸滑动与横向滚动边界。
- [x] 更新 README、PROJECT_OVERVIEW、HANDOFF 与本进度文档；无业务数据、Supabase、数据库 schema/RLS、Storage 或备份格式变更。
- [ ] 真实手机浏览器验收 320/360/390px、长文件夹名、多标签、标签新增/移除及右侧按钮可见性；CI 构建通过不替代触摸视觉验收。


## Stage 59 — 精简页脚并将时间/同步状态靠右（2026-12-18）

- [x] 删除页脚右下角「Ctrl / ⌘ + S 立即保存 · 自动保存约 0.9 秒后触发」说明，不改变快捷键、手动保存或自动保存行为。
- [x] 将笔记最后修改时间与动态同步状态作为页脚右侧独立信息组，明确使用自动左外边距靠齐容器最右侧。
- [x] 保留左侧 Supabase/本机草稿存储说明；不改动状态文案、保存逻辑、数据或移动端属性滑动交互。
- [ ] 真实浏览器检查桌面宽/窄视口页脚左右分布及手机断点布局；CI 通过不代表已完成视觉验收。


## Stage 60 — 手机端侧栏顶部操作与文件夹标题并行（2026-12-18）

- [x] 将「数据与备份」与「退出登录」操作放入手机端侧栏最顶部品牌行右侧，合并为同一操作组。
- [x] 手机端不再显示独立顶栏按钮区；桌面端仍保留原顶栏数据与备份入口及侧栏账号退出入口。
- [x] 手机端「文件夹」标题与未分类/自定义文件夹分类列表调整为同一行；分类列表继续支持独立横向滑动，标题与新建文件夹入口固定在左侧。
- [x] 保留标签区、文件夹选择、备份/恢复与退出登录行为；未修改认证、保存、Supabase、数据或备份逻辑。
- [ ] 真实手机浏览器检查 320/360/390px、长文件夹名、多个分类横向滑动及右上角两个操作入口可用性；CI 不替代触摸和视觉验收。


## Stage 61 — Obsidian 式手机端工作台第一版（2026-12-19）

- [x] 手机端采用独立单视图工作区：默认专注编辑；文件浏览、搜索、收藏和归档进入独立列表视图，不再将列表与编辑器上下挤在同一屏。
- [x] 新增底部五项导航：文件、搜索、新建、收藏、更多；新建入口创建笔记后直接打开该笔记。
- [x] 将现有文件夹/标签/全部笔记导航改为左侧滑出文件侧栏，点击分类或标签后关闭侧栏并打开对应笔记列表；支持点击遮罩和 Escape 关闭。
- [x] 更多菜单收纳归档、数据与备份、账号信息及退出账号；移动端顶部保留当前页面标题和文件/搜索/更多快捷入口。
- [x] 编辑器手机布局改为全高阅读/写作视图；格式工具栏保持横向可滚动，并在正文获得焦点且软键盘弹起时停靠在可视键盘上缘；键盘打开时隐藏底部导航。
- [x] 通过 VisualViewport 计算软键盘遮挡高度，适配视口缩放；保留标题、文件夹/标签、附件、媒体上传、手动保存、自动保存、离线草稿与冲突保护逻辑。
- [x] 桌面端仍沿用原侧栏、顶栏、笔记列表与编辑区并列布局；无 Supabase、数据库、Storage、RLS 或用户数据变更。
- [ ] 真实 iOS Safari / Android Chrome 验收 320/360/390/430px、抽屉手势/遮罩、键盘弹起/收起、长正文、附件面板、横竖屏及安全区域；CI 不能替代真实设备验收。


## Stage 62 — 移动端视口几何回归覆盖（2026-12-19）

- [x] 将软键盘遮挡高度计算抽离为纯函数 `src/modules/knowledge/services/mobileViewport.ts`，React 视口 effect 复用同一实现。
- [x] 除 VisualViewport resize/scroll 和 orientationchange 外，增加 window resize 重新计算；在窗口尺寸变化时同步复核键盘停靠位置。
- [x] 新增 Node 单元测试，覆盖键盘弹起、120px 浏览器工具栏噪声阈值、VisualViewport offsetTop、负差值和 NaN/Infinity 输入。
- [x] 移动端顶部文件抽屉按钮新增 `aria-expanded`，让展开状态对辅助技术可感知。
- [x] 仅修改移动端视口计算、抽屉按钮语义与测试；不改动笔记数据、Supabase、数据库 schema/RLS、Storage policy 或 ZIP 备份格式。
- [ ] 真实 iOS Safari / Android Chrome 320/360/390/430px 验收仍未完成；单元测试不等于软键盘、抽屉触摸、横竖屏或安全区的真实设备验收。


## Stage 63 — 移除手机底部导航并增加笔记列表入口（2026-12-19）

- [x] 完全移除手机端底部五项导航及对应布局/CSS，不再占用编辑区高度；底部空间回归正文与附件区域。
- [x] 顶部文件、搜索、更多入口继续承担分类/收藏、搜索、归档/备份/账号操作；新建保留在笔记列表标题栏及空列表入口。
- [x] 手机编辑视图的顶栏新增精致的「列表」胶囊按钮（列表图标、浅色渐变、细边框和焦点态），点击进入当前筛选条件对应的全屏笔记列表；列表页现有返回按钮回到编辑器。
- [x] 小于等于 380px 时进一步压缩顶栏操作间距与按钮尺寸；更多菜单底部定位改为适配无底栏布局并尊重安全区。
- [x] 仅调整移动端 JSX/CSS 与产品文档；桌面端原有折叠列表按钮、侧栏/双栏布局、笔记数据和保存流程不变。无 Supabase、数据库 schema/RLS、Storage、备份格式或用户数据变更。
- [ ] 真实设备验收仍需覆盖 320/360/390/430px、编辑/列表来回切换、软键盘展开后可用高度、抽屉与更多弹层、安全区及横竖屏。

## Stage 64 — 精简手机端更多菜单与残余导航代码（2026-12-19）

- [x] 从手机端右上角「更多」面板移除「归档笔记」快捷入口；归档筛选仍可从左侧文件抽屉进入，笔记编辑器中的归档/恢复按钮保持不变。
- [x] 清理旧版手机端列表抽屉、顶部导航折叠、品牌行账号操作和页脚快捷键提示对应的失效 CSS 选择器、动画及响应式分支。
- [x] 移除已无引用的 openMobileArchive 跳转函数和过期的 mobile-notes-drawer DOM id；保留当前 app bar、文件抽屉、全屏列表、搜索、更多面板及桌面端布局。
- [x] 更新 README、PROJECT_OVERVIEW、PROJECT_PROGRESS 与 HANDOFF 的当前导航说明。
- [ ] 完成 CI 单元测试、依赖审计、严格类型检查、生产构建和 GitHub Pages 部署；真实手机视觉/触控验收仍需在设备上执行。

## Stage 65 — 轻量日常记录模块（2026-12-20）

- [x] 新增独立 daily_records 表、按 user_id + record_date 唯一约束、版本号触发器和四条 owner-scoped RLS policy；生产 Supabase 迁移 20261220004318_create_daily_records 已应用并完成查询验证。
- [x] 新增知识库/日常记录两个一级模块入口；日常记录由月历和纯文本多行编辑器组成，每日一条，有内容的日期显示标记。
- [x] 实现约 0.9 秒自动保存、版本冲突保护、账号/日期隔离的 IndexedDB 离线草稿、云端/本机版本选择和单日删除。
- [x] ZIP 备份升级为 format_version 2，新增 daily_records.json；旧版 format_version 1 导入时保留当前日常记录。个人数据重置则同时清除笔记和日常记录。
- [x] 更新产品与交接文档；未修改既有笔记表数据、Storage 对象、RLS 策略或历史迁移。
- [ ] 完成 npm test、npm audit、严格 TypeScript/Vite 生产构建、GitHub Pages 部署及线上 SHA 核对；真实手机触控/视觉验收仍需设备完成。


## 2026-12-20 — Production least privilege and private Realtime

- [x] Applied migration `20261220105517_tighten_table_privileges_and_private_realtime` to production.
- [x] Preserved required browser CRUD grants and removed `TRUNCATE`, `REFERENCES`, `TRIGGER` and `MAINTAIN` from authenticated access on profiles, folders and documents.
- [x] Added an unexposed `app_private` SECURITY DEFINER trigger function with a fixed search path; revoked direct schema/function access from API roles.
- [x] Added per-user private Broadcast authorization and triggers for knowledge documents, folders and daily records. Payloads contain metadata only.
- [x] Switched the frontend Realtime subscription to the private user topic; journal notifications refresh the current month and preserve local draft conflicts.
- [x] Added `supabase/tests/business_security_and_realtime.sql`; executed against production after the migration with all assertions passing.
- [ ] Run a real-browser two-session test for note update/delete and daily-record update/delete, including a pending local draft conflict. CI/build success does not replace this device/browser verification.
- [ ] Add database test execution to CI when a dedicated read-only/test database connection is available; do not put database owner credentials in the public frontend workflow.

## 2026-12-21 — Windows 便携桌面版启动

### 已建立

- [x] 在独立分支 `feat/windows-portable-tauri` 基于 main `4663ad96204f9b8b6073254f85560507d5ea31cc` 开发，并通过 PR #38 squash merge 到 main（merge commit `bb0f5107f0789c5ce71e87363f1a2c2893d6084c`）。
- [x] 记录网页版与 Windows 桌面版共用业务代码、共用 Supabase 云端数据、但登录会话/本机草稿独立的产品边界。
- [x] 新增 `WINDOWS_PORTABLE.md`，定义 Tauri 2.13.1、Windows 10 22H2 x64、WebView2 Evergreen、便携目录、免费工具链、安全边界和发布验收。
- [x] 新增最小 Tauri Rust 入口、通用配置和便携专用目录覆盖配置。
- [x] 新增独立 Windows x64 CI：PR / main push 构建，运行 Node tests 和 TypeScript，构建 EXE、组装 ZIP 并生成 SHA-256；当前仅上传 14 天 artifact，不自动创建 Release。
- [x] 增加 `desktop:dev` 与 `desktop:build:portable` npm scripts；没有新增前端运行时依赖，未改变网页依赖锁文件。
- [x] 首阶段 Tauri 没有文件系统 / Shell 插件和 capability；便携目录只指向 EXE 同级专用 `app-data` 子目录。第二阶段另行增加仅供 Core `invoke` 使用的桥接和 Rust 原生保存命令，未授予通用 FS 权限。

### 当前阶段状态与待办

- [x] Windows 首轮 runner 已确认 Tauri/Rust 编译依赖正常；首次已补入图标后，runner 又确认 PNG-compressed ICO 无法通过当前 Windows RC；现已换为完整的 16/32/48px 经典 DIB 图标，并加入 DIB 头、位深、宽高与数据边界回归测试。
- [x] `src-tauri/Cargo.lock` 已在 PR #40 提交（Cargo lock v4，390 个 package），Windows release/build/test 均用 `--locked`。
- [x] 新增 Windows Actions 的桌面 Origin read-only smoke：Auth / REST / Storage / TUS CORS preflight 与 Realtime WebSocket upgrade（本分支 CI 验证中）；真实用户会话和对象读写仍需设备端到端验收。
- [x] 原生 ZIP 保存与恢复均已接入现有流式备份/校验/恢复流程（PR #39、#41）。
- [ ] 完成 Windows 10 22H2 x64 实机验收，包括中文路径、带空格路径、外接磁盘、离线草稿和两端并发冲突。
- [ ] 首版正式 Release 需提供 ZIP、SHA-256、WebView2 前置条件、未签名提示和数据目录保护说明。

### 保护边界

- 网页部署工作流、Cloudflare Pages 项目、GitHub Pages 回退站点和现有 Vite base path 不变。
- 不新建 Supabase 项目、不读取真实用户数据、不修改生产 Auth / RLS / Storage policies / schema。
- Windows 桌面构建和发布与网页构建、发布独立；桌面失败不得阻断 Web deploy。


## 2026-12-21 — Windows 便携版原生备份导出（二阶段）

### 已实施（独立分支 `feat/windows-portable-native-backup`，PR #39 已 squash merge）

- [x] 桌面版完整 ZIP 备份改用 Windows 原生“另存为”对话框；网页版 File System Access API 与普通下载回退保持原样。
- [x] 新增 Tauri Rust 侧四个窄范围命令：开始选取目标、按不透明 ID 写入 Base64 分块、完成提交、取消并清理。
- [x] 导出数据先写到与目标文件同目录的临时文件，执行 `sync_all` 后才 persist 替换目标 ZIP；取消、空输出和写入失败不会主动覆盖既有目标文件。
- [x] 前端复用已有 `BackupArchiveSink`，每次 IPC 最多传 512 KiB 原始数据；不把整个 ZIP 读入 IPC 或 JS 单个大字符串。
- [x] 未启用 Tauri FS / Shell 插件；Rust 不接受前端指定的任意路径。路径只来自用户明确选择的保存对话框；恢复仍使用标准文件输入控件与原有 File/JSZip 完整性检查。
- [x] 新增桌面流式 sink 测试，覆盖分块顺序、取消、abort 和写入失败；扩充桌面配置静态安全断言。

### 验证与边界

- [x] PR #39 最新提交 Windows CI（run `50710907821`）通过 Rust Dialog 插件、Windows 临时文件替换测试、Node 测试、npm audit、TypeScript、便携 EXE / ZIP / SHA-256 和 artifact 上传；合并后 main run `50711507152` 全部步骤再次通过。
- [ ] 仍需真实 Windows 10 22H2 设备验收中文路径、已有同名备份覆盖、磁盘空间耗尽、强制退出后残留临时文件、WebView2 文件选择、Auth / REST / Storage / TUS / Realtime；CI 不替代实机测试。
- [x] `src-tauri/Cargo.lock` 已在 PR #40 提交（Cargo lock v4，390 个 package）；主分支 Windows workflow 的 locked build/test 均已通过。
- [x] 合并提交 `9de4842b1ee87d050bf7c44430e00f06400656af` 的 GitHub Pages main run `50711507165` 构建与部署成功；Cloudflare Pages production deployment `6fd2d638-45b0-4929-a3de-09b1ca7015eb` 的 build / deploy 均成功，canonical commit 与合并 SHA 一致。未修改网页版 Vite base path 或 Supabase 生产配置、schema、Auth、RLS、Storage policy、用户数据。

## 2026-12-21 — Tauri IPC CSP 与 Rust 依赖锁定

- [x] Tauri 生产和开发 CSP 的 `connect-src` 显式允许 IPC 所需的 `ipc:` 与 `http://ipc.localhost`，不依赖放宽 `default-src`。
- [x] 保留 Supabase 当前 project API host、官方 TUS 直连 Storage host 与 Realtime WSS 精确 allow-list；未增加通配 Supabase 域名，生产 CSP 不允许 `unsafe-eval`。
- [x] 新增自动化断言覆盖生产/开发 CSP、提交版 Cargo lock 文件，以及 Windows release build/test 的 `--locked` 参数。
- [x] 从 Windows runner 生成并提交 `src-tauri/Cargo.lock`（Cargo lock 格式 v4，390 个 package）；CI 不再生成或输出临时锁文件，而是校验仓库内锁文件。
- [x] PR #40 初始 Windows runner 验证通过：Node 测试、npm audit、TypeScript、Supabase 公共配置校验、Tauri Release EXE、3 项原子文件替换 Rust 测试、portable ZIP / SHA-256 与 artifact 上传全部成功（run `50712666427`）。
- [x] PR #40 最终提交 `5c06c469` 的 Windows / Pages CI 均通过；合并提交 `22acadc08d74a640f2f06d19bc349460ad8a5b6e` 的主分支 Windows run `50714100710` 与 Pages run `50714100769` 均成功，Cloudflare latest/canonical deployment `fed1d58b-7b75-4580-ad5c-241235a0927b` source commit 相同。
- [ ] Windows 10 22H2 x64 实机完成原生保存对话框、恢复、Auth / REST / Storage / TUS / Realtime 和长时间运行验收；CI 不替代设备验收。
- [x] 未修改 Supabase 生产 Auth、数据库 schema、RLS、Storage policy、Realtime policy 或用户数据。

## Stage 66 — Windows 原生 ZIP 恢复入口（2026-12-21）

- [x] 在 Tauri Rust 侧新增打开 ZIP 的系统文件对话框；文件路径和文件句柄仅保留在 Rust，不传给 WebView，不开放 FS/Shell plugin 或通用 capability。
- [x] 通过不透明读取 token 和 512 KiB Base64 分块传输所选文件；拒绝空文件、超过 300 MiB 的文件、读取期间被截断或增长的文件，并支持结束/取消清理。
- [x] Windows 桌面界面使用原生“选择备份”入口；网页版继续保留 HTML file input，不改变网页交互路径。
- [x] 前端把读取分块重组成 File，继续复用现有 `inspectBackup`，不改变 ZIP 格式、账号归属、manifest、附件 SHA-256、恢复事务和 Storage 恢复日志。
- [x] 增加前端 IPC 流测试与 Rust bounded chunk / file-size-change 单元测试；补充桌面打包安全断言和使用说明。
- [x] PR #41 最终 Windows run `50716790516` 与 Pages run `50716790438` 成功；合并提交 `2cf7089451c18048ea44bacdf8f5bf369782326b` 的 main Windows run `50717388461` 和 Pages run `50717388413` 成功，Cloudflare latest/canonical 均为 `a1b99054-9845-4545-b7be-c55728916c83` 且 commit SHA 一致。
- [ ] Windows 10 22H2 x64 实机验证系统打开/保存对话框、中文/长文件名、外接磁盘、300 MiB 边界与内存占用；WebView2 Auth / REST / Storage / TUS / Realtime 仍需实机验证。
- [x] 未增加依赖；未改 Supabase production Auth、schema、RLS、Storage policies、Realtime policies 或真实用户数据。

## Stage 67 — Windows WebView Supabase origin smoke checks

- [x] 显式固定 Tauri Windows production origin 为 `http://tauri.localhost`（`useHttpsScheme=false`），避免隐式默认值和未来构建配置漂移。
- [x] 新增 Windows runner 只读 Origin 检查：Auth password sign-in、PostgREST、Storage 标准上传、TUS POST/PATCH/HEAD preflight 和 Realtime WSS upgrade；全部请求显式使用桌面 Origin。
- [x] 探测脚本只使用 Publishable Key；OPTIONS 检查不读取或写入数据库/对象；Realtime 只执行 HTTP 101 WebSocket upgrade，不 join topic。
- [x] 确认当前登录 UI 使用密码登录而非 OAuth/OTP callback；未修改生产 Auth redirect URL、CORS、RLS、Storage policy 或 Realtime policy。
- [x] PR #42 最新 Windows run `50718650492` 与 Pages run `50718650457` 全绿；Origin smoke 的 Auth/REST/Storage/TUS HTTP 200、Realtime WebSocket HTTP 101 均成功。合并 commit `75bb922a646076b505fb23e6c20a3dde1043ac46` 的 main Windows run `50719314276` 与 Pages run `50719314261` 全绿；Cloudflare latest/canonical deployment `04e4f66f-798c-4751-81bd-83e744672bc4` 成功并指向同一 SHA。
- [ ] Windows 10 22H2 实机验证真实用户 Auth 会话、对象上传/TUS 续传及 Realtime 频道事件；服务端握手测试不能代替真实功能验收。

## Stage 68 — Versioned Windows portable package and local-data lifecycle

- [x] Windows ZIP 根据 `tauri.conf.json` 应用版本命名（`zhi-xing-windows-x64-portable-v{version}.zip`），不再使用无版本归属的固定文件名。
- [x] 包内增加 `release-manifest.json`，记录 manifest schema、app version、product、release channel、Windows x64/MSVC target、PR head source commit、实际 build commit、workflow run、UTC build time、WebView2 前置条件、app-data 路径及未签名状态。
- [x] ZIP 外的 `.sha256` sidecar 命名与 ZIP 一致；Windows runner 解压回读后验证 EXE/README/manifest/app-data 条目、manifest source/version/platform/channel 和 checksum sidecar。
- [x] 独立下载 artifact 检查发现中文 ZIP entry name 在跨平台工具中出现非 UTF-8 解码风险；改为 ASCII 条目名，并在 Windows build 使用 ZipArchive 拒绝非 ASCII 路径。说明正文继续用中文。
- [x] 独立解包验证 source/build commit 区分：PR 构建的 source commit 取 PR head，build commit 取实际编译的 merge ref；main push 两者相同。
- [x] 更新便携包说明：如何核对 SHA-256、保留 app-data、更新 EXE 不删除既有数据；提供先同步/导出、再时间戳改名、确认新环境、保留回滚目录的本机重置步骤。
- [x] 明确云端 ZIP 不包含未同步的本机 IndexedDB 草稿；删除文件夹不保证 SSD/同步盘/备份历史中的取证级安全擦除。
- [x] PR #43 最终 head `cbc7af8a90bb4e7eb0d21d8d38461106a21aae66` 的 Windows run `50724770542` / Pages run `50724770531` 全绿；合并 commit `a7f7dc97fb5bafec679289b62df8f3d21178dd46` 的 main Windows run `50725435369` / Pages run `50725435327` 全绿，Cloudflare latest/canonical deployment `4782a6d3-c3c8-45f1-8e70-b347b7cfd127` 成功并指向同一 SHA。
- [x] main Windows artifact `17406376355`（14 天保留）已下载独立解压；内部 ZIP 文件 `zhi-xing-windows-x64-portable-v0.1.0.zip` 的 SHA-256 为 `786107bcbeea683f0143bb7c015e437c4067694b0b13a3d17a88408f8d54d0b0`，与 `.sha256` sidecar 完全匹配。ZIP 条目名均为 ASCII；manifest 的 source/build commit 均为 main commit。
- [ ] Windows 10 22H2 实机验证 app-data 保留升级、改名重置和回滚；正式 GitHub Release 仍待设备验收与发布审核。
- [x] 不创建公开 Release、不签名 EXE、不增加付费服务；未修改 Supabase production Auth/CORS/schema/RLS/Storage/Realtime policy 或用户数据。


## Stage 69 — Windows 便携版同步修复、开发状态与残余清理（2026-12-21）

### 当前进度

- [x] Tauri 2 Windows x64 桌面入口复用 React/Vite 业务前端与现有 Supabase 项目；桌面会话、缓存和 IndexedDB 草稿与浏览器隔离，已同步到云端的数据共享。
- [x] 便携专用配置将 WebView 用户数据放入 EXE 同级 `app-data`；原生 ZIP 保存使用 Rust 临时文件和完成后提交，原生 ZIP 恢复使用不透明 token、512 KiB 分块与 300 MiB 上限；未开放通用 FS/Shell 权限。
- [x] Windows 依赖锁定、桌面 CSP、Supabase Auth/REST/Storage/TUS CORS preflight 与 Realtime WebSocket origin smoke 已纳入 Windows workflow。
- [x] 构建产物采用版本化 ZIP、`release-manifest.json` 和 SHA-256 sidecar；runner 解压回读并校验 ZIP 条目、manifest 来源与 checksum。Actions artifact 保留 14 天，当前没有创建正式 GitHub Release。
- [x] PR #45（`067296a0b3d214c5850ca084ed010b8913f43100`）已 squash merge 至 main，合并提交 `4c26c623aa060deeb43cab65b35bb031046ee91b`。活动笔记 Realtime INSERT/UPDATE 改为逐笔记取数和草稿协调；干净草稿与云端基线一起推进，读取期间发生的本地输入则保留并转为冲突，不再由过期草稿覆盖远端正文。
- [x] 合并后 Pages run [50742414434](https://github.com/ljw-1997/zhi_xing/actions/runs/50742414434) 和 Windows run [50742414340](https://github.com/ljw-1997/zhi_xing/actions/runs/50742414340) 均成功。
- [x] 当前 Windows artifact ID `17413690495`，下载入口：[Actions artifact](https://github.com/ljw-1997/zhi_xing/actions/runs/50742414340/artifacts/17413690495)；有效期至 2027-01-04 14:27（新加坡时间）。外层 artifact ZIP 内含版本化便携 ZIP 和 SHA-256 sidecar。

### 本轮残余清理

- [x] 修正 Windows workflow 的路径触发遗漏：随便携包分发的 `docs/windows-portable/**` 变更现在会触发 PR/main Windows 构建；`tests/**` 在 push 事件中也会触发 Windows 构建。
- [x] 清除 README 开头重复的 Supabase 说明，并更新 README、便携工程说明和包内 README 的下载、解压、校验及 14 天保留说明。
- [x] 核对桌面备份桥接导出函数均被数据管理界面或测试引用，Tauri invoke 命令均注册到 handler；未发现有充分证据可安全删除的桌面服务、Rust 命令或依赖，因此未做猜测性删除。
- [ ] 真实 Windows 10 22H2 / Windows 11 设备验收仍未完成；Web ↔ EXE 正反向编辑、Realtime 私有 topic 授权、真实用户登录、附件标准/TUS 上传、ZIP 原生选择器、app-data 更新保留/重置回滚和长时间运行均需实机验证。
- [ ] 尚无代码签名、安装器、自动更新、内含 WebView2 runtime 或正式 GitHub Release。

本阶段没有修改 Supabase 项目、schema、migration、RLS、Storage/Realtime policy 或用户数据；没有改动云端备份格式和前端备份恢复协议。CI 成功不能替代真实设备验收。


## Stage 70 — PR #46 merged and latest Windows portable build verified (2026-12-21)

- [x] PR #46 已 squash merge 到 `main`，合并提交 `f61fd44ba53973e0a460ecde52db633acc5da3d5`。
- [x] 合并后 Pages run [50747825966](https://github.com/ljw-1997/zhi_xing/actions/runs/50747825966) 与 Windows portable run [50747825983](https://github.com/ljw-1997/zhi_xing/actions/runs/50747825983) 均成功，且均针对合并提交。
- [x] Windows job 的 15 个主要步骤全部成功：依赖锁验证、npm install、unit tests、npm audit、typecheck、Supabase public config、桌面 Origin 网络 smoke、Tauri EXE build、Rust Windows 临时文件替换测试、ZIP/manifest/checksum 校验及 artifact 上传。
- [x] 最新 main artifact 为 `17414984585`，run `50747825983`，大小 3,164,397 bytes，保留至 2027-01-04 15:07:28（Asia/Singapore）。下载外层 Actions ZIP 后，需取出内部版本化便携 ZIP 与 SHA-256 sidecar，并解压内层 ZIP 使用。
- [x] PR #46 的 README / HANDOFF / PROJECT_PROGRESS / WINDOWS_PORTABLE 和包内 README 已更新；Windows workflow 对 `docs/windows-portable/**` 与 main push 的 `tests/**` 路径触发遗漏已修复。
- [ ] 真实 Windows 10 22H2 / Windows 11 设备端到端验收仍未完成：真实登录、私有 Realtime topic、Web ↔ EXE 双向编辑、附件标准/TUS 上传续传、原生 ZIP Open/Save、app-data 升级保留与重置回滚、中文/空格/外接磁盘路径及长时间运行。
- [历史快照，已由 Stage 71 更新] 截至 Stage 70（2026-12-21），当时尚无正式 GitHub Release，版本仍为 `0.1.0` development artifact；v0.1.1 已于 2026-12-22 正式发布。
- [x] 未修改 Supabase production project、Auth settings、schema/migrations、RLS、Storage/Realtime policy 或用户数据。

此阶段完成了合并后 CI 和产物核验；CI 的成功不能替代真实 Windows 设备验收。Windows 实机测试应使用专用测试笔记与已验证备份，避免对生产知识内容进行破坏性测试。


## Stage 71 — v0.1.1 正式发布、更新器修复与网页生产同步（2026-12-22）

### 更新器缺陷修复

- [x] PR #57 合并（merge commit `68be5951b10ff0ed66ea5cdddbdab1d7df2e56e8`）：清理嵌入 `PORTABLE_UPDATE_POWERSHELL` 字符串中误混入的 Rust 代码，修复校验正则，并让更新弹窗显示 Tauri string / object.message 错误。
- [x] PR #58 合并（merge commit `9c90a3ec897b6b85f99bbcacc749b45fda29bc7f`）：将 `check_portable_update` 与 `apply_portable_update` 纳入 `tauri::generate_handler!`，并新增测试断言验证实际注册表包含这两个命令。
- [x] Windows CI 增加 PowerShell AST parser 检查；PR 和 main Windows 构建均通过。
- [x] 用户在 Windows v0.1.1 测试构建上确认“检查更新”正常。正式替换/回滚流程仍列入待验收，不将检查成功等同于更新安装成功。

### v0.1.1 正式发布

- [x] 更新版本元数据至 0.1.1（package.json / lockfile、Tauri、Cargo）。
- [x] 将 tag `v0.1.1` 推送至远端，目标提交为 `9c90a3ec897b6b85f99bbcacc749b45fda29bc7f`。
- [x] Windows release workflow run `51010015481` 完成成功；Windows 构建与 `Sign and publish Windows portable release` job 均通过。
- [x] 对 `latest.json`、EXE、ZIP 执行 Minisign Ed25519 签名和公钥验证；GitHub Release 已从草稿发布为正式版本，包含 9 个资产。
- [x] [v0.1.1 Release 页面](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.1) 已公开可访问。

### 网页与手机浏览器发布

- [x] main Web CI run `51006977262` 成功。
- [x] Cloudflare Pages production deployment `213cc628-0187-41a4-bf72-77768367843b` 成功，部署 commit 与 v0.1.1 相同。
- [x] 手机浏览器继续访问同一 Cloudflare Pages URL，使用同一响应式前端，无独立手机网页发布链路。
- [ ] iOS Safari / Android Chrome 的物理设备触控、软键盘、安全区和窄屏端到端验收仍需完成。

### 本阶段影响边界

- [x] 本阶段更新器修复及发布没有新增 Supabase migration，没有更改 Auth、RLS、Storage policy、Realtime policy 或个人数据。
- [x] 继续保留桌面端专用 `app-data` 和最小 Tauri IPC 边界；禁止更新时删除或覆盖 `app-data`。


## Stage 72 — v0.1.3 更新器修复、正式发布与项目状态文档更新（2026-12-23）

### 更新器问题实测反馈

- [x] 用户从 v0.1.1 点击“下载更新”升级到 v0.1.2 时，观察到程序目录生成了 .zhi-xing-update-stage-...exe。
- [x] 用户再次打开程序后仍是 v0.1.1；暂存文件仍在，未观察到 .zhi-xing-update-rollback-...exe。
- [x] 根据 v0.1.1 源码，暂存文件在 EXE SHA-256 与 Minisign 签名验证通过后才复制生成；因此下载与资产验证链路至少已完成。
- [x] 旧辅助脚本使用无超时的 WaitForExit() 等待主程序退出，替换前没有持久日志。当前证据只能将故障范围缩小到暂存后、替换完成前/交接阶段，不能确认具体失败原因。
- [x] 因旧版本没有诊断日志，不对具体根因作确定性断言。

### PR #64：更新器修复与回归验证

- [x] PR #64 已 squash merge，提交 487e003c7d06554b555fe6ce54219b92150a5562。
- [x] 辅助进程等待父进程最多 30 秒，超时会报错并记录日志；新增 Windows GUI message-loop readiness 检测，等待最多 30 秒。
- [x] 更新失败时尝试停止失败的新进程、恢复旧 EXE，并在满足安全条件时重新启动可用版本。
- [x] 更新辅助日志写入 %LOCALAPPDATA%\ZhiXing\updater\portable-update.log；LOCALAPPDATA 不可用时使用 TEMP 下的 ZhiXing/updater/portable-update.log。
- [x] Windows CI 用 PowerShell AST parser 检查两个内嵌脚本，并增加更新器行为回归断言。
- [x] PR Web CI 51236664320、Windows CI 51236664310、main Web CI 51238044266、main Windows 构建 51238044455 均成功。

### v0.1.3 正式发布

- [x] 所有版本元数据统一为 0.1.3（npm、lockfile、Tauri、Cargo）。
- [x] v0.1.3 Release workflow 51238315756 的 Windows 构建与签名/发布 job 均成功。
- [x] 正式 Release 发布 9 个资产：latest.json、EXE、ZIP，以及各自的 Minisign 签名和 SHA-256 sidecar。
- [x] 更新器修复未更改 Supabase schema、migration、RLS、Storage policy、Realtime policy 或 app-data 生命周期。
- [ ] 用户侧手动安装 v0.1.3 后确认版本、登录、云端数据及原有 app-data 保留。
- [ ] 在真实 Windows 10 22H2 / Windows 11 设备验证 v0.1.3 应用内更新完整生命周期、失败回滚和日志内容；CI 不替代实机验收。

### 项目状态文档维护

- [x] 在文档分支更新 PROJECT_PROGRESS.md、HANDOFF.md、PROJECT_OVERVIEW.md、WINDOWS_PORTABLE.md、README.md 和 docs/windows-portable/README.txt 的当前版本、发布状态、更新器说明和待验收事项。
- [x] 已说明 docs/windows-portable/README.txt 的本轮修订只会进入下一次便携包构建，不会改写已发布的 v0.1.3 ZIP。
- [ ] 文档更新 PR 合并后，后续每次 Release 需同步维护根 README、项目进度与便携包内 README。
