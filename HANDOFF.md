# 开发交接指南

## 当前权威状态（2026-12-23，Asia/Singapore；优先于历史记录）

- **生产基线未变：** `main` HEAD 为 `58339430fe96ac52515eb2940efd8fb490fa54e2`；当前正式 Windows 稳定版仍为 [v0.1.3](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.3)。本轮没有合并 PR，也没有创建新 Release。
- **稳定性改进工作：** [PR #66](https://github.com/ljw-1997/zhi_xing/pull/66)，分支 `hardening/stages-b-c-d`，最新提交 `5361d04b8ccef2524c29ea9db3c86329232e52a7`，目标为 `main`，状态 Open / 未合并。当前 PR 规模：25 个文件、50 个提交；以 PR 页面最新数据为准。
- **最新 CI 全部通过（同一 head `5361d04`）：** [Windows CI #173](https://github.com/ljw-1997/zhi_xing/actions/runs/51263080269) = success；[Web CI #90](https://github.com/ljw-1997/zhi_xing/actions/runs/51263080247) = success。
- Windows #173 已通过 Node 单元测试、npm audit、TypeScript 检查、Supabase/桌面 Origin 配置校验、Tauri EXE 构建、9 项 Rust 测试、4 种更新器进程生命周期/回滚模拟、嵌入式 PowerShell AST 语法验证、便携 ZIP 与 SHA-256 组装、Minisign 固定工具签名/篡改检测 smoke test，以及 PR 构建 Artifact 上传。PR 事件下独立的正式签名/发布 job 按条件跳过；这不代表已创建 Release 或完成正式资产发布签名。
- **阶段 B 已实现：** 更新器最终成功判据为前端 application-ready marker + 10 秒稳定观察；ready 最长等待 90 秒。登录后要求首次工作区读取完成；选中笔记时还要求详情读取与 Tiptap editor 挂载。PowerShell 临时 helper 以 UTF-8 BOM 写入，兼容 Windows PowerShell 5.1。更新流程不操作 EXE 同级 `app-data`。Runner 的四种模拟均通过，但还不是真实 Tauri/WebView2 设备 E2E。
- **阶段 C 已实现：** 生产 Supabase 现有项目已应用新增 migration `20261223052437_backup_restore_jobs` 和 `20261223052547_allow_uploading_backup_restore_job_status`。新增每用户唯一的 `public.backup_restore_jobs`，RLS 按用户隔离，恢复状态包括 uploading / committing / committed / cleanup-only；中断上传清理必须确认原设备已退出；附件重试校验 SHA-256。新增的只读 SQL security assertions 已在生产项目执行通过，没有创建用户恢复任务记录，也没有改动既有笔记、日常记录或附件对象。
- **生产迁移注意：** 上述两条 migration 已先应用到现有生产 Supabase，而 PR #66 尚未合并到 `main`；因此生产 migration history 暂时领先于 `main` 源码迁移目录。合并前不要用旧 main 工作树盲目执行数据库回滚或重复 push；后续应以 PR 中相同 migration 文件与生产 history 对齐。
- **阶段 D 已实施的子项：** Realtime 重新订阅/浏览器回到前台时进行远端对账，本地未保存草稿遇远端版本变化时保留草稿并提示冲突；增加 Cloudflare Pages CSP header 配置与 Cargo Dependabot。CSP 目前只在 PR 分支，尚未通过新的 Pages 生产部署生效。
- **仍待真实设备验收：** Windows 10 22H2 / Windows 11 的真实更新成功与失败回滚；Web ↔ Windows 双设备同步和并发冲突；真实 TUS 上传中断/跨设备续接；ZIP 备份恢复；iOS Safari / Android Chrome 触控与布局。CI 通过不等于这些场景已完成。
- **范围与费用：** 按要求跳过阶段 A，未触碰此前审计提到的外部对象。没有新增付费 SaaS、付费测试平台、代码签名证书或监控服务；继续使用现有 GitHub、Cloudflare Pages 和 Supabase，实际用量仍受各自现有套餐配额/限制约束。阶段 D 的大型组件拆分、ZIP 流式内存优化等 P2 工作尚未实施。


## 当前权威交接摘要（2026-12-23；优先于下方历史快照）

### 正在实施的稳定性改进（工作分支，尚未合并）

- 工作分支：`hardening/stages-b-c-d`，基于 main `58339430fe96ac52515eb2940efd8fb490fa54e2`。
- 阶段 B：Windows 更新器现在等待前端应用级 ready 信号（首次云端列表加载后，已选笔记还需完成详情读取并挂载 Tiptap 编辑器（空工作区则列表加载完成））并通过 10 秒稳定观察后才删除旧 EXE；ready 等待最多 90 秒。真实设备升级/崩溃回滚仍未验收。
- 阶段 C：生产 Supabase 已应用 `20261223052437_backup_restore_jobs` 与 `20261223052547_allow_uploading_backup_restore_job_status`。新表以 RLS 隔离任务，任务可以从另一设备读取和续接。恢复流程区分上传中、等待提交、已提交和清理待办；上传阶段清理需要确认原设备已退出。
- 阶段 C 的生产 SQL 回归文件：`supabase/tests/backup_restore_jobs_security.sql`，本轮已只读执行成功。迁移没有改动既有业务数据。
- 阶段 D：Realtime 重连/标签页前台恢复会触发数据对账；活动笔记若存在未保存修改且远端版本前进，会提示冲突并保留本地编辑。另增加网页 CSP 和 Cargo Dependabot。
- 基线 head `e493bbd` 的 Web CI #81 与 Windows build #164 已成功。后续加入 Windows helper 进程级生命周期模拟后，PR 最新 Web CI #84 / Windows CI #167 正在重跑；新测试未完成前不要记为通过。`WINDOWS_DEVICE_ACCEPTANCE.md` 汇总了模拟覆盖和实机验收步骤。不要将分支功能描述为已发布的 v0.1.3，也不要把 CI 结果等同于真实设备验收。

### 当前发布、分支与托管

- 仓库：ljw-1997/zhi_xing；生产分支：main。
- 当前 main HEAD：58339430fe96ac52515eb2940efd8fb490fa54e2（PR #65 文档提交）；v0.1.3 Release 对应的应用代码基线仍见下文历史发布记录。
- 最新 Windows 稳定版：[GitHub Release v0.1.3](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.3)，正式发布，包含 9 个资产。
- v0.1.3 Release workflow：[run 51238315756](https://github.com/ljw-1997/zhi_xing/actions/runs/51238315756)，Windows 构建与签名/发布 job 均成功。
- PR #64 已合并；PR Web CI [51236664320](https://github.com/ljw-1997/zhi_xing/actions/runs/51236664320)、Windows CI [51236664310](https://github.com/ljw-1997/zhi_xing/actions/runs/51236664310) 均成功。
- 合并后 main Web CI [51238044266](https://github.com/ljw-1997/zhi_xing/actions/runs/51238044266)、Windows 构建 [51238044455](https://github.com/ljw-1997/zhi_xing/actions/runs/51238044455) 均成功。main 上的签名发布 job 按非 tag 构建预期跳过。
- Cloudflare Pages 网页生产站点：<https://zhi-xing.pages.dev/>。本次 PR 主要修改 Windows Rust 更新器和版本元数据；Web CI 已通过，本摘要不把 Web CI 等同 Cloudflare 新部署。
- 手机端是同一响应式网页；当前没有独立 Android APK / iOS IPA 发布渠道。

### 当前功能与已确认验收

- 知识库、日常记录、富文本、附件、ZIP 备份/恢复、IndexedDB 本机草稿及冲突保护已进入生产前端。
- Windows Tauri 便携入口复用 React/Vite 和 Supabase；桌面端会话/本机草稿与浏览器隔离，成功同步的云端数据共享。
- 用户确认 v0.1.1 → v0.1.2 的更新尝试生成了 .zhi-xing-update-stage-...exe，但该暂存文件未被消耗；未观察到 rollback EXE，重新打开仍是 v0.1.1。
- 旧版本暂存 EXE 在 SHA-256 和 Minisign 验证通过后才复制生成；这证明下载与资产校验链路已到达暂存成功位置，但不能证明独立辅助程序成功启动或完成进程交接。
- PR #64 / v0.1.3 已加入 30 秒父进程退出等待、持久更新日志、Windows GUI readiness 等待、失败进程停止、旧 EXE 回滚和安全条件下的旧版重新启动。CI 全部通过；真实设备端到端更新尚待验收。

### 当前主要待办

- v0.1.1 / v0.1.2 用户首次迁移到 v0.1.3：推荐手动下载 EXE、完全退出应用、只替换 zhi-xing.exe，并保留原 app-data；启动后核对版本与数据。
- 在 Windows 10 22H2 / Windows 11 实机验证 v0.1.3 应用内更新下载、替换、GUI readiness、日志、失败回滚与 app-data 保留。
- Web ↔ Windows 两实例对笔记/日常记录做双向 Realtime、并发草稿冲突、附件上传/TUS 续传和 ZIP 恢复测试。
- iOS Safari / Android Chrome 实机验收触控、软键盘、窄屏、安全区和横竖屏。
- 重新核查工程审计历史记录中的外部 public.keepalive 表及 public.cleanup_keepalive() 函数状态。
- Minisign 不是 Authenticode；Windows SmartScreen 可能仍提示未知发布者。便携版要求系统 WebView2 Evergreen Runtime。

### 更新故障记录与日志位置

v0.1.1 / v0.1.2 的旧更新辅助脚本使用无超时 WaitForExit()；用户观察到 v0.1.1 更新 v0.1.2 时暂存 EXE 留在程序目录，且没有 rollback EXE。旧版没有持久日志，因此不能把根因确定为“辅助程序未启动”或“父进程未退出”。v0.1.3 已改为有限等待并记录步骤：

- 默认日志：%LOCALAPPDATA%\ZhiXing\updater\portable-update.log
- LOCALAPPDATA 不可用时：%TEMP%\ZhiXing\updater\portable-update.log

日志用于诊断 v0.1.3 及之后的更新过程；v0.1.1 / v0.1.2 不会追溯生成这些日志。

### 更新与数据目录规则

从 v0.1.1 或 v0.1.2 首次迁移到 v0.1.3，建议不要再使用旧版本的应用内更新器。先从 [v0.1.3 Release](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.3) 下载独立 EXE，完全退出知行后替换原 zhi-xing.exe；**保留原 EXE 同级 app-data 文件夹，不要删除、覆盖、重命名或重建该目录**。启动后确认版本号、会话和云端数据。完成首次迁移后，后续版本可使用 v0.1.3 的应用内手动更新入口，但仍应以设备实测结果为准。云端 ZIP 不包含尚未同步的 IndexedDB 本机草稿。

---

## 历史项目交接记录


## 历史交接快照（2026-12-18；已被上方 2026-12-22 当前状态取代）

### 仓库与代码审计基线

- 仓库：`ljw-1997/zhi_xing`，分支：`main`。
- 本轮应用基线：`2093536f5cfcb308f33150d5bdf107e3bab3d492`；本次后续只执行经当前 JSX/DOM 引用核对确认的 CSS 残余清理（提交 `6177eb4cbce1b2fdecb699849f2372787bbd6b74`、`3b6a1125f43e7cd2114e224108d44a95c5695cb4`），未改动 JSX/TSX 业务逻辑、数据模型、依赖版本或 Supabase。
- 本轮 CI 验证范围：`npm ci`、`npm audit --audit-level=high`、15 项 Node 单元测试、Supabase 前端配置校验、TypeScript/Vite build、Pages artifact upload 与 Deploy；请以当前 `main` 最新 head SHA 对应的 GitHub Actions conclusion 为准。
- 线上地址：https://ljw-1997.github.io/zhi_xing/。
- 技术边界：GitHub Pages 静态前端 + Supabase；不使用 Cloudflare 或自建服务器。纯前端调整不得触碰 Supabase schema、迁移或用户数据。

### 当前产品能力与功能边界

文件夹/笔记管理、搜索、标签、收藏、归档、置顶、Tiptap 富文本、正文图片/附件、自动/手动保存、版本冲突保护、Realtime、IndexedDB 离线草稿、私有附件、ZIP 备份与覆盖恢复、个人数据重置和容量统计均保留。

**大屏编辑当前是应用内弹窗式编辑模式。** 它使用 `.editor-expanded-workarea` CSS 视口覆盖层和 `.note-editor.editor-expanded` 编辑器状态，不调用浏览器原生 Fullscreen API。桌面端为居中弹窗；手机端为全屏尺寸。列表展开或折叠时进入，弹窗内容几何尺寸必须一致。标题栏、笔记属性栏和格式工具栏从弹窗顶端连续铺开并保持吸附；正文及附件在其下方独立滚动。

**空集合导航规则：**「全部笔记」「我的收藏」「归档笔记」在底层集合真实笔记数量为 0 时，编辑区不显示「导航」「打开笔记列表」和列表展开入口；仅搜索结果为空时不得隐藏这些控件。空文件夹沿用相同的无列表导航规则。

**数据与备份布局：** 桌面端采用双栏仪表盘（左侧备份/恢复，右侧空间用量），重置与底部操作独立排列；标题和关闭按钮固定在顶部，弹窗不显示纵向滚动条。窄屏使用紧凑响应式布局。恢复校验、覆盖确认、进度和容量数据语义保持不变；真实浏览器尺寸回归待完成。

### 编辑器生命周期不变量（必须遵守）

- KnowledgeEditor 持有一个长期存在的 React host（`.tiptap-content-host`）。在文档 ID 或 `editorReloadKey` 变化时，通过 effect 显式创建新的 Tiptap Core Editor；清理时销毁旧实例并清空 host。不要给 host 按文档添加 React key，也不要恢复曾造成 DOM 累积的 useEditor 依赖重建或手动替换 React host 的旧方案。
- KnowledgeEditor 返回 fragment：`.tiptap-toolbar` 与 `.tiptap-content-host` 是同级节点；工具栏只绑定它所属的 Editor。不要把 toolbar 或 content host 包进会改变滚动祖先/吸附边界的新包装层。
- 工具栏命令需保存并恢复 ProseMirror selection；按钮 mousedown 不得抢走编辑器选区。正文媒体节点保存 Storage path，不持久化签名 URL；删除媒体必须先成功保存正文引用变更，再用 Supabase Storage API 清理对象。

### 当前编辑区 DOM 与吸附规则

- `.note-editor` 是实际纵向 scrollport，且使用 flex column。状态栏、Tiptap 工具栏与正文 host 的直接父子关系是布局约束。
- 普通编辑模式下，标题栏、状态栏与格式工具栏按正常编辑器布局吸附；大屏模式下标题栏、状态栏、工具栏均为编辑器直接子层，宽度铺满弹窗，不保留顶部 inset；正文 host 和附件区单独设置左右留白。
- 大屏弹窗的工作区覆盖层是 `.knowledge-workarea.editor-expanded-workarea`；关闭遮罩按钮 `.editor-expanded-backdrop` 必须作为 workarea 直接子节点，位于 `.editor-panel` 外部，避免被弹窗裁切。
- 展开状态下正文容器宽度不依赖 `.notes-collapsed`；笔记列表展开/折叠进入大屏编辑时，使用同一正文宽度规则。手机端取消桌面弹窗外边距与圆角。
- 状态栏与工具栏的 CSS 由 `src/modules/knowledge/workspace-layout.css` 和 `src/styles.css` 共同决定；按 `src/main.tsx` 导入顺序加载。调整 sticky 或横向工具栏前必须检查级联覆盖。
- 两份 CSS 已于 2026-12-18 按当前 JSX/DOM 引用再次清理：全局样式移除 90 个旧选择器分支，工作台样式移除 47 个旧选择器分支。仍保留动态状态、Tiptap/ProseMirror 类、响应式断点、sticky 与当前布局覆盖；禁止仅因规则重复就机械合并。
- 最新编辑器标题属性区 Stage 52：D1 融合式固定布局。标题、分类和标签同一行，收藏、更多操作和保存按钮靠右；更新时间/同步状态作为第二层辅助信息，手机端通过属性按钮展开。归档/恢复、删除和本机草稿恢复位于更多菜单。已移除三个拖拽分隔条、指针/键盘 resize 事件、比例状态及状态栏宽度 localStorage 持久化；前两项标签保持完整显示，超出时在标签列表内部滚动。人工浏览器回归待完成。

### 目录与模块边界

- `src/App.tsx`：Auth 会话恢复与入口。
- `src/modules/knowledge/components/KnowledgeWorkspace.tsx`：工作台协调、文件夹/笔记列表、选择状态、保存协调、工具栏挂载和弹窗编辑状态。
- `KnowledgeEditor.tsx`：稳定 Tiptap host、工具栏命令、Editor 生命周期。
- `AttachmentsPanel.tsx`、`EmbeddedMedia.tsx`、`DataManagementDialog.tsx`：普通附件、正文内嵌媒体、备份恢复 UI。
- `services/storageUpload.ts` / `storageUploadPolicy.ts`：统一 Storage 上传与 TUS 策略；`attachmentValidation.ts` / `attachmentLimits.ts`：MIME、文件名和上限；`backup.ts` / `backupValidation.ts`：ZIP 备份与校验；`offlineDrafts.ts`：IndexedDB 草稿；`statusbarLayout.ts`：状态栏宽度纯函数。
- `src/styles.css`：全局基础与应用样式；`workspace-layout.css`：知识库工作台、编辑器及响应式布局。
- `tests/*.test.ts`：Node 内置测试；`supabase/migrations`：只追加数据库迁移。

### 质量门槛与未完成验收

- CI 必须通过 `npm ci`、`npm audit --audit-level=high`、`npm test`、Supabase 前端配置校验、`npm run build`，以及 GitHub Pages Deploy。
- 当前 3 个测试文件共 15 项 Node 单元测试。CI 成功不能替代真实浏览器验收。
- 长文滚动/三层顶栏吸附、列表展开/折叠进入大屏、桌面窄列/手机断点、工具栏选区格式化、媒体上传/下载/删除、ZIP 恢复、离线与多设备冲突仍需端到端检查。
- 本次清理依据远端 main 中 55 个受跟踪文件完成；无法通过 GitHub 远端 tree 检查开发者本机未提交/未跟踪文件。

下方 Stage 1–46 内容保留为实施历史；旧阶段描述与本节冲突时，以本节及当前源码为准。



开始修改前先阅读 PROJECT_OVERVIEW.md 与 PROJECT_PROGRESS.md。

## 环境

- Node.js 22.x；npm。
- GitHub Pages：https://ljw-1997.github.io/zhi_xing/
- GitHub 仓库：ljw-1997/zhi_xing（公开仓库）。
- Supabase Project Ref：nmaljzkxfaqnmwkdhscg。
- Supabase 区域：eu-west-1。

## 本地启动

1. npm ci
2. 复制 .env.example 为 .env.local。
3. 设置 VITE_SUPABASE_URL 和 VITE_SUPABASE_PUBLISHABLE_KEY。
4. npm run dev

检查：npm run typecheck；构建：npm run build；预览：npm run preview。仓库已提交 package-lock.json（lockfileVersion 3）；本地与 GitHub Actions 使用 npm ci。

## 目录约定

- src/App.tsx：Auth 会话恢复和入口路由。有效会话（包括刷新恢复）直接显示 KnowledgeWorkspace；无会话时显示第一阶段品牌登录页。
- src/lib/supabase.ts：浏览器 Supabase client。
- src/modules/knowledge/types.ts：文件夹、文章和 Tiptap JSONB 类型及文本序列化。
- src/modules/knowledge/services/knowledge.ts：知识库表 CRUD、版本条件更新，以及按 user_id + folder_id 修改文件夹名称。
- src/modules/knowledge/services/attachments.ts：私有附件分页列表、限时签名 URL、上传、单项/整篇笔记附件清理。
- src/modules/knowledge/components/KnowledgeWorkspace.tsx：文件夹、文章列表、搜索、编辑 UI、右上角自动消失 Toast 和唯一工具栏挂载；左上角「知行」Logo 仅为静态品牌，不触发导航；左侧不再显示新建笔记按钮。
- src/modules/knowledge/components/AttachmentsPanel.tsx：当前笔记普通附件上传、图片预览、下载和删除 UI。
- src/modules/knowledge/components/EmbeddedMedia.tsx：正文图片使用 Tiptap Core 原生 ResizableNodeView 四角拖拽（保持纵横比、最小 80×60px、最大 1600×1200px），附件使用 React NodeView；支持附件下载与媒体节点删除。
- src/modules/knowledge/services/attachments.ts：普通附件与正文内嵌媒体的 Storage 上传、签名 URL、路径校验和删除。
- src/styles.css：全局设计 token、未登录品牌登录页、知识库工作台、响应式样式和动效。保留原始 :root 主题变量以及 `.brand-mark` 基础样式；品牌 Logo 和新建笔记按钮有 scoped 显式样式。
- supabase/migrations：只追加 SQL 迁移。
- .github/workflows/deploy.yml：GitHub Pages 发布。
- PROJECT_OVERVIEW.md：设计和数据模型。
- PROJECT_PROGRESS.md：实施状态和验收。

## 环境变量

本地 .env.local 与 GitHub Actions Repository Variables：
- VITE_SUPABASE_URL
- VITE_SUPABASE_PUBLISHABLE_KEY

workflow 也支持同名 Repository Secrets 作为 fallback。推荐将 Project URL 和 Publishable Key 放在 Repository Variables。VITE_ 变量会进入浏览器产物，只能放公开 URL 和 Publishable Key。sb_secret_、旧 service_role key 和数据库密码严禁放入 VITE_ 变量。

workflow 在 build 前会校验两个变量存在，且客户端 key 必须为 sb_publishable_ 开头；若缺失或误用 Secret key，将在验证步骤明确失败。

## GitHub Pages

1. Settings → Pages → Source = GitHub Actions。
2. Settings → Secrets and variables → Actions → Variables 添加上述变量。
3. 推送 main 触发 deploy.yml。
4. 网站地址：https://ljw-1997.github.io/zhi_xing/

Vite base 必须为 /zhi_xing/。Run #6（49944164160）与 Run #7（49944168643）均已完成 Build 和 Deploy。

## Supabase

Authentication → Users 创建个人账号。创建账号后关闭公开注册。浏览器只用 Publishable Key。

### 知识库迁移

- 迁移链版本：20261217003218（profiles / 私有附件桶）、20261217005118（知识库表与 RLS）、20261217005636（Realtime publication）、20261217012434（恢复 RPC / 用量）、20261217012638（restore mode 空值保护）、20261217015055（附件文档 ID 映射）。执行部署或排障时仍须核对 Supabase migration history。
- 文件：supabase/migrations/20261217005118_knowledge_base_foundation.sql、supabase/migrations/20261217005636_knowledge_realtime_publication.sql。
- 表：knowledge_folders、knowledge_documents。
- 两张表都启用 RLS，CRUD policy 通过 auth.uid() = user_id 限制拥有者。
- 显式 GRANT 仅给 authenticated，撤销 anon 权限；不要通过开放 anon 来绕过 Data API 权限问题。
- 文章与文件夹通过 (user_id, folder_id) 复合外键关联，删除文件夹会把 folder_id 置空，不会删除文章。
- knowledge_documents.content_json 是 JSONB，结构与 Tiptap/ProseMirror 文档兼容；版本触发器在内容或元数据改变时递增 version。

当前前端提供文件夹和文章 CRUD、收藏、搜索、Tiptap 3.35.2 StarterKit 富文本、约 0.9 秒防抖自动保存、手动立即保存、离开页面提醒，以及按当前用户过滤的 Realtime Postgres Changes 订阅。数据与备份入口使用 JSZip 3.10.1，导出分页读取知识库表和私有桶；manifest 记录 SHA-256，导入会检查文件路径、大小、账号 UUID、记录引用和每个文件哈希。单附件 50MB、ZIP 300MB、解压总量 500MB 为浏览器端安全上限。保存必须保留 id + user_id + version 条件；冲突时保留本地草稿并暂停自动保存，禁止静默覆盖。

Realtime 对 RLS 表的 DELETE 事件无法可靠地按 user_id 过滤。因此当前实时订阅主要覆盖新增/更新，远端删除在刷新或下次版本条件保存时发现。不要为此开放 anon 权限；需要即时删除通知时，评估带 private channel RLS 授权的 Broadcast。标签/归档 UI、IndexedDB 本机草稿和每篇笔记附件管理 UI 已实现。附件以 user UUID / document UUID 为路径前缀，复用 private bucket 的 50 MB 限制与 MIME allow list；预览/下载只发放 1 小时签名 URL。合并恢复时由 RPC 的 document_id_map 将附件重新移动到目标笔记目录。仍需执行真实浏览器附件、备份、离线和多设备验收。

## 数据库变更

新增顺序 migration → 应用至目标项目 → 核对表/索引/GRANT/RLS/Storage policies → 检查 Supabase Issues → 更新总览和进度文档。数据库迁移文件需与已应用的 migration version 对齐。

## 安全

不提交用户文章、附件、ZIP 备份、Secret Key、Service Role Key 或数据库密码。 Supabase Auth 的 Leaked Password Protection 当前按项目所有者决策暂不启用（Free 方案限制），视为已接受事项，不作为交接阻塞项；不因此调整现有 RLS、Storage policies 或其他访问控制。隐藏前端按钮不是权限控制；授权必须由 RLS/Storage policies 落实。覆盖恢复或删除操作必须二次确认并先备份。完整 ZIP 恢复必须同时处理数据库记录和 Storage 文件。


## Stage 3 数据安全功能

- 数据与备份入口位于知识库顶栏。
- ZIP 包含 `data/folders.json`、`data/documents.json`、`data/profile.json`、`attachments/` 和 `manifest.json`。
- manifest 校验文件大小与 SHA-256；导入还校验 ZIP CRC、路径穿越、来源用户 UUID 和文件夹关联。当前仅允许恢复到原 Auth user UUID。
- ZIP 恢复仅支持覆盖恢复，保留备份中的文件夹/笔记 ID；前端固定调用 `replace`，数据库 RPC 拒绝 `merge` 与空模式。
- 恢复先校验 ZIP 并把备份附件暂存到独立目录；随后 `restore_knowledge_snapshot` 在同一数据库事务内先删除当前用户笔记和文件夹，再导入备份记录（包含 `is_pinned`）。若插入失败，PostgreSQL 会回滚清空操作。数据库提交后再清理旧 Storage 对象并移动暂存附件；Postgres 与 Storage 不在同一事务，若附件清理/移动失败必须遵循界面警告并保留暂存副本，不能手动清理可能唯一的恢复副本。
- `restore_knowledge_snapshot(p_folders,p_documents,p_mode)` 的历史迁移依次为 `20261217012434_stage3_backup_restore_usage`、`20261217012638_restore_mode_null_guard`、`20261217015055_attachment_document_id_map`；最新 `20261218022349_backup_restore_replace_only` 覆盖函数定义，只接受 `replace`。`get_knowledge_usage()` 由 `20261217012434_stage3_backup_restore_usage` 提供。历史迁移文件保留不改写。
- 用量 UI 按 Free 计划公开参考值 500MB Database / 1GB Storage 计算提示线；附件仅统计当前用户 `knowledge-attachments` 桶，数据库 RPC 为项目总库大小。最终额度和组织级计费须查 Supabase Dashboard → Usage。
- 不要把 ZIP 备份提交进仓库；备份可能包含全部个人知识和附件。


## 标签、归档与本机离线草稿

- KnowledgeWorkspace.tsx：标签编辑上限 12 个，每个最多 30 字；Enter/逗号添加；侧栏按标签筛选；搜索同时匹配标题、正文和标签。归档笔记通过独立筛选查看，可点击编辑器工具栏恢复。
- offlineDrafts.ts：IndexedDB 数据库 zhi-xing-local，object store offline-drafts；记录键为 user_id:document_id，含 base_version、标题、ProseMirror JSON、标签和保存时间。
- 编辑修改 350ms 防抖写本机；云端自动保存仍为约 900ms。离线时 persistDraft 写入 IndexedDB 并允许切换笔记；online 事件触发版本条件同步。
- 重载时读取当前用户当前笔记的本机草稿；若内容与云端相同则清理重复记录。若不一致，显示恢复/丢弃操作。版本不相同时，恢复动作要求额外二次确认；放入编辑器后必须点击“确认保存恢复草稿”或 Ctrl/⌘+S 才会上传。
- 本机草稿保存在当前浏览器设备，不跨设备同步，不由应用加密。不要把它描述为云端备份；浏览器站点数据清除可能删除本机副本。
- 保存成功时，仅当本机草稿仍与该次云端保存的标题、正文和标签相同时才清理，防止保存过程中较新的输入被删除。


## Stage 5：工作台滚动与导航

- PC： `.knowledge-sidebar` 使用 sticky + 100dvh；当前 Stage 10 将侧栏固定为视口总高度，标签 `.tag-list` 和文件夹 `.folder-list` 独立纵向滚动，禁止让整个侧栏出现纵向滚动条。顶部 `.knowledge-topbar` 使用 sticky，保持搜索和数据/备份入口可访问。
- 手机（<=760px）：侧栏恢复普通文档流；顶部工具栏吸顶。标签区 `.tag-section` 和文件夹容器 `.folder-list` 使用横向滚动，文件夹 DOM 必须保留 `.folder-list` 包裹层。
- 手机笔记列表取消 330px max-height 与 hidden 裁切，采用自然展开；正文也保持页面自然纵向滚动，不擅自给 Tiptap 正文添加独立纵向滚动条。
- 桌面笔记列表：.notes-panel 使用 min(720px, max(360px, calc(100dvh - 250px))) 高度，.notes-panel > .notes-list 为 flex:1; min-height:0; overflow-y:auto; overscroll-behavior-y:contain，标题 .panel-heading 固定 54px 不随列表挤压。笔记项保持自然高度，由列表内部滚动。
- 手机（<=760px）：覆盖桌面限制，.notes-panel 高度 auto、overflow:visible，.notes-list 自然展开、overflow:visible，避免列表内部嵌套纵向滚动；沿用 760px 双列、420px 单列。
- 引用块 Stage 15：.tiptap-content blockquote 使用相对字号（.94em）、1.72 桌面/1.7 手机行高、紧凑 .55em 段落间距和相对内边距；第一子元素顶部与最后子元素底部 margin 清零，长引用高度随内容自然增长，不固定高度。
- 涉及滚动行为的 CSS 集中在 `src/styles.css` 的 Stage 5 追加区，避免随意改动历史断点规则；若调整断点，需一并检查 760px、420px。
- 尚未完成人工设备验收：360px / 390px 手机、平板、桌面短视口；检查 sticky 行为、横向滑动、键盘焦点、弹窗 z-index 和减少动态效果设置。

## Stage 6：长文阅读与编辑器工具栏

- 编辑器长文样式集中在 `src/styles.css` 的 Stage 6 追加区。正文最大宽度约 760px；桌面 15px / 1.95 行高，手机 16px / 1.9 行高；同步优化 H1/H2、列表、引用和代码块。
- 历史 Stage 6/7 曾回退 sticky；当前方案由 Stage 9 重新设计为独立的 React 工具栏，允许且要求 `.tiptap-toolbar` 使用 sticky。
- 当前 `.editor-panel` 与 `.note-editor` 使用 `overflow:visible`，这是吸顶生效的必要布局条件；不要恢复 `overflow:hidden`。
- 保持 Tiptap 正文自然增高 / 页面自然纵向滚动；不要添加固定高度或 `overflow-y:auto`，除非重新评估触控滚动、焦点滚动和长文编辑体验。
- 元信息、标签区和正文标题提示区已压缩部分垂直间距。
- 人工验收仍待完成：硬刷新后工具栏单实例、滚动时不残留、格式按钮保留编辑选区、代码块横向滚动，以及 iOS/Android 软键盘。

## Stage 7：旧编辑器实例清理方案（已废弃）

- 曾以 `@tiptap/core` 的 `new Editor()` + 手动 ref host 管理视图；CI 通过后，真实页面仍出现重复工具栏和多个正文编辑区。
- 这说明问题并非单纯 sticky 样式；不要再恢复该 imperative DOM 方案，也不要恢复 `mount.replaceChildren()` 管理。
- 现行规范全部以 Stage 9 为准：Tiptap React adapter 负责 Editor 生命周期，父级工作台维护唯一 toolbar。


## Stage 8：附件折叠与返回顶部

- `AttachmentsPanel.tsx` 的附件区默认折叠；使用 `useId`、`aria-expanded` 和 `aria-controls` 管理可访问性。上传时自动展开；附件数、刷新与上传入口常驻。Stage 10 起上传/删除/刷新结果统一经 `onNotify` 进入 Workspace 右上角 Toast，不在附件面板内部重复显示结果横幅，因此面板折叠时提示仍可见。
- `KnowledgeWorkspace.tsx` 的返回顶部按钮在 window.scrollY > 560 时显示；点击时检测 prefers-reduced-motion 决定 smooth 或 auto。
- `src/styles.css` 的 Stage 8 区域负责附件折叠控件和返回顶部按钮的样式，浮动按钮 z-index 低于 sticky 顶栏和弹窗。
- 人工验收仍待完成：附件区开合与上传自动展开、离线提示、手机安全区与返回顶部，以及工具栏无重复渲染。

## Stage 4：体验与无障碍质量

- 知识库侧栏、笔记列表、标签、收藏、归档和编辑器工具栏均使用原生 button 控件；图标操作提供 aria-label/title。
- 全局交互控件统一添加 :focus-visible 焦点环；本机草稿恢复状态通过 role=status / aria-live 通知。
- 归档/标签视图具有独立空状态，不把归档空列表误显示成可新建笔记的入口。
- 手机窄屏优化覆盖标题、元信息、标签输入、Tiptap 正文和保存按钮；目标宽度 360px 起。
- CSS 保留 prefers-reduced-motion 约束。真实设备布局、键盘全流程、屏幕阅读器和动画体验仍应由浏览器验收。


## Stage 9：编辑器与吸顶工具栏（当前实现，以本节为准）

- `KnowledgeEditor.tsx` 使用 `@tiptap/react` 的 `useEditor + EditorContent`；禁止手动 `new Editor()`、ref host、`replaceChildren()` 或另起第二个 ProseMirror view。
- Stage 12 工具集：粗体、斜体、下划线、删除线、高亮、安全链接、正文/一级至三级标题、左/中/右对齐、项目/编号列表、引用、代码块、分隔线、清除格式、撤销/重做。下划线/高亮/链接/对齐由本地 Tiptap extensions 实现，不新增运行时依赖；链接仅接受 http/https/mailto，并在渲染时加 `noopener noreferrer nofollow`。新增 extension 的 mark/attributes 会持久化在 `content_json` JSONB。
- `KnowledgeEditor` 只负责正文编辑，不得渲染格式工具栏。
- `KnowledgeWorkspace.tsx` 在当前笔记编辑区域只渲染一个 `KnowledgeToolbar`；它位于 `KnowledgeEditor` 外部，绑定当前文档的 Editor 实例。不要将 toolbar 搬回编辑器组件或在其他层重复挂载。
- 父级通过 `editorBinding.documentId` 与当前 activeDocument 对齐，并忽略已销毁实例；`KnowledgeEditor` 的 key 继续使用 `documentId + ':' + editorReloadKey`。
- Toolbar 状态使用 `useEditorState`，并通过 button 的 mousedown preventDefault 保留文本选区；命令仍由当前 editor.chain().focus() 执行。
- `.tiptap-toolbar` 当前必须为 sticky：桌面 `top:82px`，手机 <=760px `top:65px`；z-index 低于 `.knowledge-topbar`。工具栏采用不带 `backdrop-filter` 的实体浅色背景。
- `.editor-panel` 与 `.note-editor` 必须保持 `overflow:visible`；`.knowledge-workarea` 入场动画关闭，避免 sticky 祖先变换影响稳定性。正文保持页面自然纵向滚动，不创建内嵌纵向滚动区。
- GitHub Actions Run #80（commit `f3d7391`）的 TypeScript、Vite build 与 Pages deploy 已全部成功。
- 仍须人工硬刷新验收：'[role=toolbar]' 数量 1、'[contenteditable=true]' 数量 1；连续切换笔记、恢复、输入、键盘选区格式化；桌面和 360/390px 手机吸顶及软键盘。

## Stage 10：工作台行为与提示规范（当前实现）

- Logo：侧栏品牌标识为静态 div，不可点击，不调用首页导航；不要重新加入 goHome 点击行为。
- 新建笔记：左侧不再放新建按钮，只保留右侧标题区的主入口。createDocument() 在 filterMode='folder' 时用 activeFolderId 创建记录；创建成功只 prepend 数据并发出 toast，保留 filterMode、activeFolderId、selectedDocumentId 和滚动位置，不要自动切回全部笔记或强制选中新笔记。
- 文件夹重命名：knowledge.ts 的 updateKnowledgeFolder(client,userId,folderId,name) 必须同时 .eq('id',folderId) 和 .eq('user_id',userId)，不更改文档关系；侧栏 .folder-rename 打开复用的创建/改名 modal。
- Realtime 冲突：draftRef 保存当前活动文档 version。当前文档事件若正在本机保存，忽略；非 DELETE 事件的 row.version <= draftRef.current.version 视作本机回声/旧事件，忽略。只有更高的云端版本并且本地仍有未保存改动才设置 conflict。冲突消息 Toast 自动消失后，编辑器 footer 仍提供「载入云端版本」操作；不要把 conflict 状态随 toast 清理。
- Toast：error 6.5 秒、notice 3.8 秒、localDraftError 6.5 秒自动清理。所有 transient global feedback 位于 .toast-stack 固定右上角并允许手动关闭。IndexedDB 恢复 Toast 12 秒收起，但 localDraftAvailable 数据状态仍保留，Toast 收起后 footer 出现「恢复本机草稿」按钮。recoveryPending 状态在 footer 展示并保留「确认保存恢复草稿」操作。
- 左侧栏：PC .knowledge-sidebar 使用视口高度并 overflow:hidden；只让 .tag-list / .folder-list 各自 overflow-y:auto。不允许侧栏整体滚动或被标签/文件夹数量无限拉长。<=760px 侧栏回归自然流式布局，标签和文件夹仍为横向滚动；重命名/删除图标在触屏端始终可见。
- 「删除全部笔记」未执行：该操作涉及不可逆地删除当前账户的所有笔记及其 Storage 附件。只有收到项目所有者对清空范围的明确确认后才可操作；普通 UI 修改不得调用批量删除。
- 附件和备份子组件：`AttachmentsPanel`、`DataManagementDialog` 通过 `onNotify(message, 'success' | 'error')` 将结果消息交给 Workspace 的 Toast；禁止在这些组件内部重新增加 `error` / `notice` 结果条幅。上传进度、忙碌状态和用量加载状态仍可在对应操作区域内显示。
- Realtime echo guard：`persistDraft()` 收到成功更新后，必须在 `setDocuments()` 前同步推进 `draftRef.current.version`，避免 React 下一次 render 前迟到的本机 Realtime echo 被识别成云端冲突。


## Stage 13：正文格式、图片和附件（当前实现）

- 斜体：KnowledgeEditor.tsx 使用 StarterKit 内置 italic 扩展（不要配置为 false，也不要另建同名 ItalicMark）；工具栏使用 `toggleItalic()`，按钮状态使用 `isActive('italic')`。中文 CJK 字体通常缺少 italic/oblique 字形，编辑器 CSS 对 `em` 使用 `font-style: oblique` 与 `font-synthesis: style`，确保中文也能看到合成倾斜效果。
- 颜色：textColor Mark 保存 data-text-color / color 属性；highlight Mark 保存高亮 color 属性。颜色面板通过 ColorMenu 修改 mark；颜色值必须通过 normalizeHexColor() 校验，新增颜色需保持 HEX 白名单。
- 正文媒体节点只有两个：embeddedImage、embeddedAttachment，定义在 EmbeddedMedia.tsx。图片节点由 Tiptap Core 原生 ResizableNodeView 实现拖拽缩放；附件节点使用 ReactNodeViewRenderer。禁止手动 createEditor/另建 toolbar。
- 媒体 Storage 路径：<user_uuid>/<document_uuid>/embedded-media/<unique_filename>。content_json 只保存路径、名称、MIME、文件大小、alt 与 width/height 像素尺寸；不可保存 signed URL 或 data URL。读取时 createEmbeddedMediaSignedUrl() 按当前 user/document 校验路径并签发 1 小时 URL，NodeView 定期刷新。
- 图片尺寸完全采用 Tiptap Core ResizableNodeView：四角拖拽，保持纵横比，最小 80×60px、最大 1600×1200px；拖拽结束时保存 width/height 像素属性。旧版 width 20–100 百分比在首次渲染时兼容读取；不要恢复滑块或比例快捷按钮。
- 单文件限制沿用 private knowledge-attachments bucket 当前 50 MB 与 MIME allow list。Storage RLS 仍要求第一层目录等于 auth.uid()，不得增加 anon 或 service-role 浏览器密钥。
- 删除顺序不可颠倒：从编辑器删除节点只改变本地 JSON；等 updateKnowledgeDocument(id,user_id,version) 成功后，比较旧/新媒体路径并通过 Storage API remove() 删除云端对象。不能在 SQL 中删除 storage.objects；不能在云端正文保存前删文件。清理失败需保留 pending path 并显示错误，后续保存再试。离线时等恢复联网、正文保存成功后才清理。
- 上传期间由 mediaUploading 阻止切换/删除当前笔记、载入云端版本、退出、手动保存和自动保存；toolbar 插入按钮也禁用。避免上传中切换导致文件与正文错配。
- removeKnowledgeAttachments() 必须递归遍历笔记目录，以便删除整篇笔记时同时清理 embedded-media 内的对象。普通附件面板只列根目录文件，内嵌媒体通过正文 NodeView 管理。
- backup.ts 已递归读取整个用户 Storage 目录，ZIP 包含 embedded-media。合并恢复因 document UUID 重新分配，必须用 RPC document_id_map 同步改写 content_json 中的 path，再移动暂存对象；覆盖恢复原 ID 不改写路径。
- 本阶段不新增数据库表/迁移，不改变 Storage policies。实际 Supabase bucket 已检查：private、50 MB、允许当前配置 MIME，versioning_status=DISABLED。
- GitHub Actions Run #106（commit 87701313）TypeScript/build/Pages Deploy 成功；Run #103（commit 284ebca4）备份合并媒体路径映射验证成功。
- 必做人工验收：斜体；字体颜色/多色高亮；上传不同图片/附件并在重载后显示/下载；拖动 Tiptap 四角缩放手柄并在重载后核对 width/height；手机触控缩放；删除图片后等云端保存完成，再核对 Storage 对象消失；离线删图后联网清理；删除整篇笔记；ZIP 合并/覆盖恢复的媒体完整性。CI 不能替代浏览器端验收。

## Stage 11：保存状态与侧栏底部规范

- `.sidebar-bottom` 在桌面端使用 `margin-top:auto`；账号信息 `.sidebar-account` 排在云端状态 `.cloud-state` 上方，分割线是 `.sidebar-account` 的 `border-top`；云端在线/离线文字始终是侧栏最下方项目。不要将云端状态放回账号上方。
- `KnowledgeWorkspace.tsx` 的 `hasChanges` 必须使用 `stableSerialize()` 比较 Tiptap JSON，以递归排序对象键的方式消除 JSONB 键顺序变化；标题使用 `title.trim()` 与云端标题比较，tags 保持顺序敏感。不要恢复 `JSON.stringify(contentJson) !== JSON.stringify(activeDocument.content_json)` 这种直接比较。
- Toast 样式目标最大宽度 330px，采用更紧凑的 padding / gap / shadow。继续让 `error`、`notice`、`localDraftError` 自动消失；草稿恢复 toast 必须保留恢复/丢弃按钮和 toast 收起后的 footer 恢复入口。
- Stage 12 扩充工具栏时保持唯一 `KnowledgeToolbar` 挂载点；新增工具必须使用 `ToolButton` 保留 mousedown preventDefault，避免点击工具栏丢失正文选区。不要在 `KnowledgeEditor` 内再渲染工具栏。
- Toast 成功提示优先简短表达动作结果，不追加当前视图保持不变等实现细节；新建笔记提示只显示创建结果。冲突和本机草稿恢复等需要用户采取后续操作的消息，可保留必要操作说明。
- Stage 11 代码提交 `f3b6003869b26d27931de2c1477f777a43496338`；GitHub Actions Run #89（49965651338）Build 与 Deploy 成功。文档提交 `1e2904ec797273ed42cc4c7c250e6945870c511f`；Run #90（49965693816）Build 与 Deploy 成功。
- 实际浏览器状态仍须由用户设备验证：硬刷新后编辑正文 JSONB、标题和标签，确认自动保存状态回到「已同步至云端」；另需验收 toolbar/contenteditable 单实例、PC/手机吸顶、附件上传预览、离线草稿恢复与多端冲突。CI 成功不能替代浏览器端端到端验收。


## Stage 14：斜体与保存成功提示

- 斜体必须保留 StarterKit 内置 italic 扩展；工具栏调用 `editor.chain().focus().toggleItalic().run()`，按钮状态通过 `isActive('italic')` 读取。不要重复注册自定义 `ItalicMark`，也不要把 StarterKit 的 italic 关闭。
- `persistDraft(confirmRecovery, showSaveNotice)` 的第二个参数只在明确的手动保存入口传 `true`：编辑器顶部「立即保存」与 Ctrl/⌘ + S。约 900ms 自动保存、切换笔记前保存、新建/文件夹/归档等流程调用默认保持静默。
- 仅手动保存成功时显示「已保存到云端」或离线时的本机保存提示。自动保存成功不弹 Toast；自动保存失败、冲突和本机草稿失败仍通过错误 Toast 提示。手动保存若加入已有自动保存 Promise，应在 Promise 成功后补发一次手动成功提示。
- 必须在真实浏览器确认：斜体点击/选区状态/重载持久化；自动保存无成功 Toast；手动按钮与 Ctrl/⌘ + S 各显示一次成功 Toast。CI 不代替浏览器验收。

- 工具栏在根容器的 `onPointerDownCapture` 记录 ProseMirror `{from,to}`，所有格式化/结构命令通过 `runToolbarCommand()` 先 focus 再 setTextSelection，最后在同一 chain 内运行命令。新增工具或改动菜单时必须沿用该 helper；不要直接写 `editor.chain().focus().<command>()`，否则容易丢失外部工具栏点击前的文本选区。
- 字体颜色/高亮弹出面板使用同一 `runToolbarCommand`；链接输入框弹窗在显示期间保留保存的选区；插入文件时将工具栏捕获的选区随文件选择回调传入，在异步上传后恢复位置再 insertContent。
- 保存状态与手动保存按钮位于正文/附件后的底部 sticky 操作栏；包含同步状态、手动保存、恢复草稿与冲突载入入口，手机端需考虑 safe-area。冲突时仍使用「载入云端版本」替代保存按钮。


## Stage 15：引用块与笔记列表滚动

- 引用块样式在 styles.css 末尾 Stage 15：用相对字号和行高跟随编辑器 desktop/mobile 字体缩放；块容器不固定高度，段落间距及首尾 margin 受控。不要恢复旧的 12px/line-height 1.9 基础引用样式。
- 桌面笔记面板使用 position:sticky; top:16px; 并按视口动态设置高度（clamp(260px, calc(100dvh - 150px), 720px)）；面板标题固定，只有 .notes-list 内部纵向滚动，列表项 flex:none；overscroll-behavior-y:contain 防止滚动链传递。
- 手机笔记列表必须保持自然展开、页面自然纵向滚动，不要恢复旧的 330px max-height 或 overflow:hidden。760px 以下覆盖 desktop 独立滚动，420px 以下单列卡片。
- 验收：桌面长列表内部滚动；手机列表无内部纵向滚动；短/长引用、引用中的多段文字和列表均无多余上下留白。


## Stage 16：笔记隔离与底部操作栏

- KnowledgeEditor 的 onUpdate 直接同步发出编辑结果，不用 queueMicrotask 延迟回调；Workspace 将 title/contentJson/tags 放在 EditableDocumentDraft { documentId, ... } 中，渲染时只接受与 activeDocument.id 匹配的草稿。所有字段更新经 updateActiveDraft，并在 state updater 内检查 selectedDocumentIdRef。onChange 还需校验来源文档 ID。
- 切换笔记必须保留 KnowledgeEditor 的 documentId React key 生命周期边界；不要移除 key，也不要在旧编辑器回调里直接调用共享 setContentJson 而不检查文档 ID。
- 本机草稿恢复除了更新 Workspace 的 contentJson，还必须更新活动 editor（当前实现使用 activeEditor.commands.setContent(..., { emitUpdate:false })），否则 UI 可能仍呈现旧的云端正文。
- 保存栏放在 .note-editor 的正文和 AttachmentsPanel 之后，使用 .editor-footer-bottom sticky bottom 样式；禁止再放回标题上方。操作栏需提供足够背景/边框/阴影以便与长正文区分，但不可遮挡输入内容。
- 桌面整个 .notes-panel（包括 .panel-heading 和 .notes-list）使用 position:sticky; top:16px; height:clamp(240px, calc(100dvh - 32px), 900px)，标题固定且仅列表区内部滚动；<=760px 解除 sticky/固定高度，维持自然页面滚动，不能给手机列表再套纵向滚动容器。
- Supabase 只读核查当前 14 篇文档：12 篇为空白初始正文，2 篇各自有不同的非空正文；并未发现正文完全相同的已填写记录。用户报告的视觉串文应优先复查前端切换、编辑器生命周期和本机草稿状态；不要擅自批量改写/删除任何笔记。
- 必做浏览器验收：打开 A 编辑、快速切 B/C、编辑后等待保存、重新打开 A/B 核验；恢复本机草稿；桌面 761px 以上不同视口高度 sticky 列表；手机 760px 以下自然滚动；操作栏 sticky 期间不遮挡正文/附件。CI 不代替真实浏览器验收。


## Stage 17：编辑状态隔离与工具栏归属

- 编辑数据只能放在 documentDrafts: Record<documentId, EditableDocumentDraft> 中。activeDraft 必须从 documentDrafts[activeDocument.id] 读取；未访问过的笔记直接回退到当前云端标题/正文/标签，不能等待 effect 清理其他笔记的状态。
- updateDocumentDraft(documentId, updater) 是标题、正文和标签的统一写入口；按源文档 ID 更新映射。迟到的旧 editor 回调只能影响旧文档映射，绝不能覆盖当前文档字段。
- 列表选择不能等待云端 persistDraft() 返回成功后才更新 selectedDocumentId。先保存当前文档的 IndexedDB 快照并启动按 ID 保存，再同步切换到目标 ID；冲突或恢复待确认不应阻止查看别篇笔记。
- 保存 Promise 与 saving 状态按 documentId 使用 Map/Set；conflict 与 recoveryPending 也按 documentId 存储。不要使用单个全局 in-flight Promise 或单个全局冲突布尔值，否则 A 笔记的保存会阻断 B 笔记。
- selectDocumentState 负责同步更新 selectedDocumentIdRef/state。相同 ID refresh 不得重置 draftRef.hasChanges/version；切换时保留旧文档的 draft map 项。
- KnowledgeToolbar 必须在 KnowledgeEditor 内部，与同一 editor 的 EditorContent 同挂载、同卸载，并处在文档 key 生命周期中。不要再在 Workspace 外部依赖 editorBinding 条件渲染 toolbar。媒体回调传入发起上传的 editor 实例，插入前检查它仍有效且文档 ID 未变。
- 对同一 ID 重新加载远端数据（Realtime / loadCloudVersion / backup restore）前要清除该 ID 的 documentDrafts 映射项（备份全量恢复清空所有映射），再增加 editorReloadKey，以免新 Editor 初始化时拿到旧的同 ID 本地草稿。
- Tiptap useEditor 的第二参数必须包含 [documentId, editorReloadKey]；父级也保留按 documentId + editorReloadKey 的 KnowledgeEditor key。onEditorReady 清理回调要带回 owner Editor，只有当前绑定实例等于 owner 才能清空，避免旧实例 cleanup 干掉新实例。
- 桌面完整笔记列表面板（标题+卡片）sticky，面板高度贴合视口，列表内容单独滚动；移动端 <=760px 解除 sticky 与固定高度，保持自然页面滚动。
- 必测：为 A/B/C 三笔记分别写入不同标记文本，快速连续切换并等待自动保存，再重新打开逐一核对；检查 toolbar 不闪断、不绑定旧 editor、各格式按钮状态随选区变化；同时测 realtime echo、离线草稿恢复、远端载入和备份恢复。


## Stage 18：笔记列表切换与每篇独立保存

- 选中列表项必须先切换当前文档 ID，不得等待云端保存成功。当前笔记有未保存改动时，先调用 IndexedDB 保存该笔记的快照，再触发该笔记的后台云端保存；无论冲突/恢复待确认/网络失败，都不能让目标标题一直停留在旧笔记。
- 所有活动状态必须按 documentId 隔离：草稿映射、saving Promise Map、saving ID Set、冲突映射和恢复待确认映射。禁止回退成单个全局保存 Promise 或全局冲突布尔值。
- 如果旧文档 editor 在切换后迟到更新，回调只能使用闭包中的旧 documentId，不能通过当前 activeDocument 来决定写入目标。
- 当前 Supabase 只读检查显示 6 篇笔记：标题「1」至「5」的 5 篇正文均为空白初始段落，test 为唯一非空正文。若用户希望这些空白笔记有不同内容，需要重新输入；不得把空白正文误报成数据库非空数据串联。未修改/删除这些记录。
- 必做浏览器验收：在冲突状态下点击另一篇；空白笔记切换标题；给 1/2/3 分别写入不同正文，快速切换并刷新后检查；确认自动保存分别写回自己的 document ID；确认工具栏在每次切换后由新 Editor 显示并读取当前选区状态。


## Current handoff — Stage 19 editor lifecycle refactor

The editor no longer uses Tiptap React's `EditorContent/useEditor` pair for document switching. `KnowledgeEditor` keeps one stable React-owned host and mounts a Tiptap Core `Editor` into it. On document ID or cloud-reload epoch changes, the old editor is destroyed and the host is cleared before the replacement editor is created. The parent no longer supplies a document-keyed React key. Embedded-media extensions use a scoped `getDocumentId()` callback so signed URLs remain bound to the selected document. This is intended to prevent accumulated toolbars/ProseMirror roots and prevent undo history crossing note boundaries. Cloud data was not modified. Verify the latest GitHub Actions Build + Deploy run before considering the change published; then refresh the live page and check repeated list selection.


## Stage 20 — Layout and navigation behavior

The desktop note-list panel height reserves approximately 250px for the sticky top bar, page heading and intro above the workspace. Use the final desktop .notes-panel rule in src/styles.css; its internal .notes-list remains independently scrollable. When a user selects a note, scrollSelectedNoteToTop() scrolls the .note-editor title area to the top of the viewport (84px scroll margin) and honors reduced-motion preferences. The same behavior applies to reselecting the active note and auto-selection after filters change. No cloud records or Storage objects are modified by this UI change.


## Current handoff — Stage 21 fixed workspace and collapse-only note list

The knowledge workspace now uses a fixed 100dvh layout instead of document-level scrolling. The desktop sidebar/top bar/page heading remain in their layout regions; the note list has a fixed panel heading and scrolls only within .notes-list. The editor independently scrolls within .note-editor, including title, metadata, tags, rich-text body, attachments and save footer. The note list can be collapsed; the editor expands to the available width and provides an expand action in the editor toolbar (or empty state). There is no draggable width adjustment.

Selection navigation resets .note-editor.scrollTop to zero; it no longer scrolls the window or calls scrollIntoView. The window-dependent back-to-top control was removed. Mobile uses a compact viewport-contained layout with the note list and editor stacked as separate internal scroll areas. No Supabase data or Storage objects were changed. Verify the latest GitHub Actions Build and Pages Deploy, then manually test desktop/mobile scrolling, collapse/expand, and rapid note selection in a real browser.


## Current handoff — Stage 22 editor sticky and footer layout repair

The inner .tiptap-editor layout wrapper was removed so the singleton toolbar and stable ProseMirror host are direct children of the .note-editor scroll container. This makes sticky positioning use the real editor scrollport. The content host now has natural document height and may grow to fill remaining space for short notes; it does not introduce a nested scroll area. Attachment panel and save footer are non-shrinking flow items; the save footer remains sticky at the bottom of the editor scrollport with safe-area spacing. Editor lifecycle, document isolation, formatting commands, attachment services, save logic and Supabase data are unchanged. The latest GitHub Actions Build/Deploy must pass; manually verify long-document sticky toolbar, full attachment visibility, and save-footer placement on desktop and mobile.


## Current handoff — Stage 23 collapsed editor expansion

When the note list is collapsed, .editor-panel is explicitly placed across the entire first grid row and available workspace width. The ProseMirror content host and content surface also expand to 100% width without the normal 760px reading-width cap. On mobile, the note list is now explicitly hidden and the workarea collapses to one row, so the editor is not placed into an implicit second grid row. Expanding the list restores the regular two-column layout and normal content width. No note data or persistence logic changed.


## Current handoff — Stage 24 simplified note properties

The note editor now groups folder selection, second-precision updated timestamp, version and tag editing inside one compact property panel. The timestamp is formatted in the browser's local timezone as YYYY-MM-DD HH:mm:ss; the note-list date display remains unchanged. The separate “正文” hint and tag helper row were removed to reduce visual noise. Tag add/remove limits and keyboard/blur commit behavior are preserved. No note data, Supabase schema, Storage objects, save behavior or Tiptap lifecycle changed. Verify narrow-screen wrapping, long tag chips, timestamp readability, and existing toolbar/attachment/save-footer sticky behavior in a real browser.


## Current handoff — Stage 25 one-line editor status bar

The editor's former top action strip, standalone title/metadata/tag card and bottom save footer have been consolidated into one horizontal status bar above the rich-text toolbar. The status bar contains title editing, folder selection, tag add/remove, second-precision local timestamp, version, save/sync state, favorite/archive/delete, restore-local-draft, manual save/cloud-conflict reload, and the collapsed-note-list expand action. The rich-text formatting toolbar remains the only separate control row. On narrow viewports the status bar and the tag strip scroll horizontally to preserve a single line; neither text nor controls are squashed into multiple rows. Attachments remain after the document body. Persistence, conflict handling, offline draft recovery, editor lifecycle and Supabase data remain unchanged. Verify actual desktop and mobile interaction, including focus and horizontal scrolling, before treating visual acceptance as complete.


## Current handoff — Stage 26 status-bar hierarchy

The one-line status bar is divided into a flexible title zone, a folder/tag taxonomy zone, a right-aligned updated/version/sync metadata zone, and a far-right action zone. The title retains priority width. Tags display the first two items by default, with a +N control to reveal the remaining tags and a collapse control to restore the compact view. The action zone remains sticky at the right edge when the status bar overflows horizontally; on mobile the remaining status content is horizontally scrollable. The toolbar sticky offset was adjusted to remain below the status bar. No note data or persistence logic changed. Verify desktop widths around 760–1100px, mobile horizontal scrolling, tag expansion/collapse and fixed action reachability in an actual browser.


## Current handoff — Stage 27 fixed status-row styling

The folder selector uses a custom chevron with native select appearance removed and explicit right-side padding. Folder icon, selector chevron, taxonomy divider and tag icon each have non-overlapping flex sizing and spacing; the tag icon is no longer sticky within the tag strip. The status bar remains sticky at the editor scrollport top but is no longer rendered as a floating card: it uses a flush, flat background with a bottom separator and no rounded-card shadow/backdrop. The formatting toolbar's sticky offset follows the status bar height. No note data, tag operations, save logic or Supabase resources changed. Verify on real desktop and mobile widths before considering visual acceptance complete.


## Current handoff — Stage 28 docked status and formatting bars

The status bar now begins flush with the top edge of the editor scrollport: the editor's top padding is removed and the status row no longer relies on a negative top offset. The formatting toolbar is explicitly sticky as the second docked row, with its top offset tied to the status bar height (46px desktop, 44px mobile). The status row has the higher stacking level; the toolbar has an opaque background and subtle lower separation so body content scrolls beneath both rows. Horizontal editor padding, note content, tag management, attachments, save logic, lifecycle and Supabase data are unchanged. Verify long-note scrolling, toolbar wrapping, mobile safe-area behavior and status-bar horizontal scrolling in a real browser.

The status and formatting rows now sit directly against each other without an extra vertical gap, forming one continuous docked editor control area.


## Engineering review — 2026-12-17

本轮工程审计识别并修复两个客户端数据完整性风险（保存期间新输入被旧快照覆盖、保存后元数据操作可能拿旧 version）和 ZIP manifest 预解压大小校验缺口；新增备份验证单元测试、CI 依赖安全审计和 Dependabot。Supabase 权限加固 migration 为 20261217074725_harden_public_api_defaults.sql，生产变更必须以 migration 已应用及权限核查为准。详细风险评级、验证证据和未完成事项见 ENGINEERING_AUDIT.md。

保持真实边界：GitHub Actions 通过不代表真实桌面/手机浏览器 E2E 完成；恢复流程涉及 PostgreSQL 与 Storage 两个独立服务，不具备跨服务原子事务。不要在没有备份/恢复演练的前提下对恢复 saga 做大规模重构。


权限加固补充 migration：`20261217074828_revoke_public_sequence_update_defaults.sql`。初次 migration 之后复核发现序列默认 ACL 仍保留 UPDATE，因此追加撤销全部序列权限；新建序列若需 API 权限必须显式 GRANT。


生产迁移版本已与仓库文件名对齐：20261217074725、20261217074828。两条 migration 已应用并核验；sequence default ACL 仅保留 postgres owner 权限。真实浏览器 E2E 仍待执行。


刷新并发约束：KnowledgeWorkspace 的 refresh 使用 request sequence coalescing。不要移除 refreshRequestRef / refreshPromiseRef；旧查询响应不能覆盖新数据，调用方的状态清理/编辑器重载应在协调后的 refresh Promise 完成后执行。


最终审查提交：`67163b12a332f4c63c33afee4d193bc9d68f0f28`；GitHub Actions Run #178（50004453109）Build 与 Deploy 全部成功，包含 npm audit 与 Node 单元测试。真实浏览器 E2E 仍待执行。


Supabase 新建函数安全边界：global default privileges 已执行 `ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC`。不要只做 `IN SCHEMA public` revoke，因为 schema-specific default privileges 不能覆盖全局 PUBLIC grant。生产版本号为 20261217075405；事务内临时函数探测验证 anon/authenticated 的 EXECUTE 均为 false。


## Current handoff — Stage 29 50 MB attachment limit

All application paths now share `src/modules/knowledge/services/attachmentLimits.ts`: `MAX_ATTACHMENT_BYTES = 50 * 1024 * 1024` and label `50 MB`. Traditional attachments and embedded media enforce the same limit; backup export and restore use the same constant, so an accepted 50 MB file is also eligible for ZIP backup/restore subject to the separate 300 MB archive and 500 MB expanded-backup safety caps. UI copy and error messages say 50 MB.

Production Supabase migration `20261217082723_increase_attachment_limit_to_50mb` is applied. The `knowledge-attachments` bucket was verified at `file_size_limit = 52428800` bytes and remains private with its original MIME allow-list and RLS policies. Supabase Free global upload size max is 50 MB; the global Storage Settings value remains authoritative and must not be lower than the bucket cap. Uploads above 6 MB are supported by standard upload, but Supabase recommends resumable/TUS for better reliability; adopting TUS is a separate future improvement.


## Current handoff — Stage 30 attachment key, MIME and ZIP support

Production Storage logs showed 3 failed `storage.object.upload` requests (HTTP 400) whose object paths contained URL-encoded Chinese filename `证书.png`; each request was about 80 KB. The old filename sanitizer removed path separators/control characters but passed Unicode filenames into the object key. This is the confirmed leading cause; the request was far below the 50 MiB bucket cap, and the existing allow-list already contained PDF/PNG. The sampled log window directly showed PNG failures but no PDF-specific failed row; PDF shares the same key-building path and is subject to the same fix.

`src/modules/knowledge/services/attachmentValidation.ts` centralizes MIME normalization and accepted types. Known extensions canonicalize common browser values like `application/octet-stream`, `application/x-pdf` and `application/x-zip-compressed`; conflicting supported MIME/extension pairs fail closed. New object keys use an ASCII-only Base64URL suffix. The UI decodes new keys to restore the original display name and creates per-object download signed URLs with that original filename. Old timestamp/UUID/file-name keys remain readable and deletable.

ZIP is accepted as `application/zip` in the normal attachments panel and the editor's inserted-attachment picker; image insertion stays restricted to image types. Backup export/restore validation shares the attachment allow-list. Production migration `20261217083647_allow_zip_attachments` is applied; bucket is still private with the 50 MiB cap and existing RLS policies.

Tests cover MIME normalization, extension/MIME conflicts, Unicode filenames, legacy key compatibility and ZIP allow-list. Real browser PDF/PNG/ZIP upload is still pending. Standard uploads are still used; Supabase recommends TUS for files above 6 MB / unstable networks, as a separate reliability enhancement.


## Current handoff — Stage 31 TUS resumable upload

`storageUpload.ts` centralizes all Storage writes: normal attachments, Tiptap embedded media, and backup restore staging. Files <= 6 MiB use the standard supabase-js upload; files > 6 MiB use pinned `tus-js-client@4.3.1` with 6 MiB chunks. The endpoint switches hosted `<project-ref>.supabase.co` to `<project-ref>.storage.supabase.co`; auth uses the current session access token + browser publishable key only. Retry schedule is 0/3/5/10/20 seconds for transient network, 408/409/423/429 and 5xx responses. Browser URL storage persists TUS URLs and a SHA-256 fingerprint scoped by bucket, user/note directory, filename, size and lastModified. A previous session is reused only when metadata bucket/content type/path-prefix/file size match; success clears the fingerprint; expired 404/410 entries are removed.

Progress UI is wired into AttachmentsPanel, editor statusbar, and DataManagementDialog's restore staging. Supabase bucket settings and RLS remain unchanged. Verify the latest GitHub Actions run by exact commit SHA before calling this deployed.

Manual browser acceptance still required: interrupt a >6 MiB upload and reselect the same file to resume; test 50 MiB PDF/PNG/ZIP; restore an archive with a large attachment; test duplicate file selection from two browser tabs. TUS server upload URLs are documented as valid up to 24 hours.


## Superseded handoff — Stage 32 fullscreen editor

The note status bar now has a fullscreen toggle. It requests native browser fullscreen for the note editor and falls back to an app-level fixed viewport layout if the Fullscreen API is unavailable or rejected. The fallback hides workspace navigation/list chrome; both modes have an exit control, and Escape exits native fullscreen or the CSS fallback. This is a presentation-only change: no database, Supabase, Storage, or note schema changes. Verify the matching GitHub Actions run before describing the change as deployed; manual desktop and mobile browser acceptance remains separate from CI.


## Current handoff — Stage 33 full-page layout and editor controls

The fullscreen target is now the complete `.knowledge-shell` workbench. Native fullscreen and the CSS fallback keep the sidebar, top navigation, note list, page heading, and editor visible; the editor panel and text surface resize with the available viewport, with a wider 1100px text measure on desktop and full width on mobile. The status-bar control now says “页面全屏”.

Paragraph spacing is a persistent Tiptap paragraph attribute. The toolbar offers 0, 8, 12, 18, 24, or 32px; older paragraphs default to 18px. The tag strip scrolls independently and keeps its tag icon pinned to the left edge. No database, Supabase, Storage, or RLS changes are included. Verify the exact commit's Actions run before describing it as deployed; desktop/mobile browser acceptance remains separate from CI.

Mobile fullscreen retains the existing 36dvh sidebar cap and allows the main workspace to flex into the remaining viewport; desktop 100%-height sidebar sizing is overridden at the mobile breakpoint.


## Current handoff — Stage 34 correction

The fullscreen action now targets only the selected note's `.note-editor` element. The surrounding sidebar, page navigation, and note list are not part of native fullscreen; the CSS fallback hides only those surrounding regions while expanding the note editor to the viewport. Quote blocks inherit the actual text size and use em-based spacing instead of a fixed smaller font/line-height. The tag strip shows the first two labels plus a `+N` count; activating it expands the strip for horizontal scrolling and tag removal. Stage 33's paragraph spacing control remains unchanged. No backend or database changes.


## Current handoff — Stage 35 layout edge cases

The tag count button is now a flex sibling outside the horizontally clipped tag-chip strip. Only one tag chip is shown in the compact state, with the remaining count as a separate +N button; container queries compact the title/folder/meta layout when the editor column is narrow. Fullscreen native and fallback modes explicitly pin the note editor to the viewport edges and lock it to 100vw × 100dvh, independent of whether the note list was open or collapsed before entering fullscreen.


## Current handoff — Stage 36

Fullscreen content now uses the same full-width body geometry whether the note list was expanded or collapsed before entering fullscreen. This explicitly overrides the notes-collapsed width rule for fullscreen editor content. The status bar tag order is icon, scrollable chips, fixed +N/collapse counter, fixed add-tag input. Only the chip list may clip or scroll; both counter and add input stay outside that clipping region and the counter is immediately to the left of the add input.


## Current handoff — Stage 37

The note list now renders only the note title, folder name, and updated date. The editor status bar keeps its update time and version visible in a compact layout when the note list is expanded; the on-screen timestamp is MM-DD HH:mm, with the full timestamp available in its title tooltip. The status-bar action group is no longer sticky over the metadata. No backend or Supabase changes are included.


## Current handoff — Stage 38

The editor status bar now follows the balanced single-row layout: note title and folder at the left; tags and updated timestamp in the middle; sync state, draft recovery, and editor actions grouped at the right. The tag list sizes to its contents rather than stretching across empty space. The right action group uses a light divider instead of a sticky gradient/shadow. Narrow editor columns reduce control sizes via container queries; the status bar itself can scroll horizontally at very small widths instead of clipping controls. Frontend-only change; no Supabase or database changes.


## Current handoff — Stage 39

The balanced one-row status bar now uses consistent subtle 1px vertical separators between title/folder, folder/tags, tags/updated time, updated time/sync state, and sync state/actions. The separators are approximately 16px tall and shrink to 13–14px in narrow editor columns. Individual action icons remain an uninterrupted group. The former action-group border was removed to avoid a duplicate line. Frontend-only change.


## Current handoff — Stage 40

The editor status bar remains a single row and now has four groups: title + folder; tags; updated time + version + sync state; action buttons. Exactly three subtle dividers separate the groups. No separator appears between title and folder or inside the time/status or action groups. The tag group sizes naturally; the action group stays at the right. Container queries compact the row for narrow editor columns, with horizontal scrolling at very small widths.


## Current handoff — Stage 41

Three visible separators are now interactive resize handles. Dragging changes only the adjacent groups; pointer/touch and keyboard arrow adjustments are supported, and double-click or Home restores defaults. Four group weights persist in localStorage under a key scoped to the signed-in Supabase user ID, so the same account on the same browser restores its last layout. Layout preferences are local to that browser/device and are not synced cross-device. Added pure helper tests for normalization, resizing and minimum widths. The note-title input now has a defined minimum width and receives independent flex space next to the folder control. Frontend-only; no database changes.


## Current handoff — Stage 42

When the tag strip is expanded, its grid track grows to provide a wider, independently horizontally scrollable chip region; the +N/collapse control and add-tag input remain visible outside the scrollport. Status-bar typography now has a stronger hierarchy: the note title is larger, while folder, chip, update-time and sync labels are slightly clearer. The version label has been removed. Updated time and sync state are separated by a subtle vertical rule, and metadata is right-aligned so there is no trailing blank area after the sync state. No backend or database changes.


## Current handoff — Stage 43

The page heading above the notes list/editor is now a single horizontal row: current page title at left and the existing create-note action at right. The English eyebrow and explanatory sentence have been removed. The row is approximately 48px on desktop, 44px on mobile, and 42px on very narrow screens. Long page titles ellipsize rather than pushing the create button away. Top navigation and the internal notes/editor toolbars were not changed. Frontend-only; no backend changes.


## Current handoff — Stage 44

The page heading band above the two-column notes/editor work area has been removed entirely. The current filter/folder name remains in the top navigation breadcrumb. The new-note action now sits in the notes panel header beside the visible note count and collapse control; it remains available even when the list is empty. The content's top padding is reduced so the notes list and editor move upward and gain vertical room. Top navigation and editor-internal controls are unchanged. Frontend-only; no backend changes.


## Current handoff — Stage 45

The note title is now a standalone prominent heading row above the metadata and formatting controls. The status row starts with folder context and continues with tags, updated time/sync state, and note actions. The formatting toolbar remains one horizontal line, visually organized by light separators and a soft sage surface; it keeps every existing command and uses horizontal scrolling when the editor column is too narrow. Tiptap selection restoration, color and spacing menus, paragraph formatting, media insertion, undo/redo, auto-save, cloud-conflict handling, offline draft recovery, and the four resizable status groups remain intact. The local status-bar layout preference key is versioned to v2 to start with proportions suited to the new group structure. Frontend-only; no Supabase or user data changes.


## Current handoff — Stage 46

Color and paragraph-spacing popovers are rendered as viewport-positioned floating layers so the single-row horizontally scrollable toolbar cannot clip them. They close on outside interaction, scroll, or viewport resize. Their editor commands and selection restoration behavior are unchanged. Frontend-only; no backend or user data changes.


## Current handoff — Stage 48 — Data management dashboard

The “数据与备份” dialog uses a compact two-column dashboard on desktop: complete backup and restore are grouped in the left column; database and private-attachment usage are shown in the right column. Personal-data reset is isolated in a danger row, with Supabase Usage and Done actions at the bottom. The title/close header remains outside the content layout. The dialog and body no longer create vertical scrollbars; narrow screens use a compact responsive arrangement, with a short-viewport density adjustment. Backup validation, overwrite confirmation, restore progress, usage-source caveats and quota warning thresholds remain. Frontend-only; no backup format, Supabase schema, Storage policy, or user data changes. Browser visual regression remains pending.


## Current handoff — Stage 49 — Content-sized data management dialog

The data-management dialog is now content-sized instead of being forced to a tall fixed height. The backup and restore cards stack naturally in the left column; the usage card takes only the height its content needs in the right column. The dashboard remains two-column on desktop and uses compact responsive cards on mobile. The viewport maximum and short-height density rules remain. No dialog/body scrollbars are introduced for the standard layout. Browser visual regression for short viewports and restore-progress states remains pending.


## Current handoff — Stage 50 — Full repository review and residual cleanup

The rollback application baseline is commit `2093536f5cfcb308f33150d5bdf107e3bab3d492`. Follow-up cleanup only removed stale CSS selectors in `src/styles.css` and `src/modules/knowledge/workspace-layout.css`; the React/TypeScript implementation, test suite, package versions, Supabase migrations, database schema, RLS, Storage policies, backup format, and user data were not changed. Every tracked source module and test remains reachable from the app or test entry points. All 13 migrations and all declared dependencies remain; `@tiptap/pm` is retained because it is a Tiptap peer dependency. A fresh source scan found no TODO/FIXME/XXX/debugger/console.log. Browser-based responsive and interaction regression is still pending and must not be inferred from CI success.


## Current handoff — Stage 51 — Compact, resizable note status bar

The status bar keeps its four fixed-order groups and three adjacent resize handles. In the collapsed tag state, the first two chips are rendered without width truncation; the +N counter equals the number of remaining tags. Expanded mode shows all tags in an independently horizontally scrollable chip list. The tag group's drag minimum is measured from its actual child widths, so a divider cannot squeeze the first two visible tags. Narrow layouts retain a single row and scroll the status bar horizontally when the combined intrinsic widths exceed the editor. Resize pointer and keyboard behavior, default reset, and per-user local persistence remain. Frontend-only; no database, Supabase, backup, or user data changes. Real-browser visual/interaction acceptance remains pending.


## Current handoff — Stage 52 — D1 integrated fixed document header

The note title row contains the title, folder selector and tags in one horizontal desktop line. Favorite and save remain direct actions; archive/restore, delete and local-draft recovery are placed in a native details/summary menu. Updated time and sync status sit in a quiet secondary metadata row; on mobile this row is revealed through the metadata control. The mobile header wraps into a fixed two-row layout. All resize divider buttons, pointer/keyboard resize handlers, four-group weight state, width-specific localStorage persistence and the old resize service/tests have been removed. Tag visibility remains covered by a focused pure-function test suite. Frontend-only; no Supabase, database, backup or user data changes. Browser visual/interaction acceptance remains pending.

## Current handoff — Stage 53 — Two-row title header with footer document status

The note title now occupies its own first row. Folder and tag controls sit on the left of the second row; favorite, more actions, save, navigation/list (where relevant), and expand controls are aligned together on the right. Updated time and live cloud/local sync state have moved out of the editor's sticky header into the existing page footer beside the storage note and the “Ctrl / ⌘ + S · 自动保存约 0.9 秒后触发” hint. The footer status is also visible on mobile; the header keeps its tool controls visible at narrow widths while the tag strip alone can scroll when needed. Existing archive/delete/local-draft options remain available in the More menu. Frontend-only; no Supabase, database, Storage, backup format or user data changes. CI is not a substitute for real-browser visual verification.

## Current handoff — Stage 54 — Folder/tag separator, More menu and list expander polish

The folder selector uses its native dropdown indicator only; the redundant custom chevron has been removed. A small middle-dot divider now sits immediately between the folder and tag strip, with compact intrinsic folder sizing to keep tags adjacent. The More menu now has explicit closed/open display states and archive/delete rows with icons and labels, so those actions are only revealed when expanded and remain legible. The collapsed-list control reuses the former white bordered statusbar pill styling and includes a clear “展开列表” label; it remains visible in the controls row at mobile breakpoints. No data, persistence, or backend behavior changed.

## Current handoff — Stage 55 — List toggle beside title; More menu overlay repair

The collapsed note-list control now lives directly before the title input, matching the former placement, and is reduced to a compact chevron-only control. It is removed from the right utility group. The More menu is explicitly positioned as an absolute overlay anchored to the details trigger, with visible overflow and a high stacking order on the title/control containers; archive/restore and delete remain explicit menu items. No note data or persistence behavior changed.


## Current handoff — Stage 56 — Direct archive/delete actions and conditional title offset

Archive/restore and delete are now separate, always-visible buttons in the note header; the ellipsis/More menu has been removed. The local-draft recovery action remains directly available when a recoverable draft is present. The title row now uses a single full-width title column while the note list is expanded, so the title begins at the left edge. Only when the note list is collapsed is a compact 26px column reserved for the chevron immediately before the title. Narrow layouts retain compact icon-only archive/delete controls while keeping both controls visible. Frontend-only; no Supabase, database, Storage, backup format, or note data changes. Real-browser visual verification remains pending.


## Current handoff — Stage 57 — Engineering audit, CSS cleanup and live Supabase review

Audit baseline was commit 5f3ea4e6d752610db8d6096bee18e6ac3b68ee2b. The repository contains 55 tracked files and 12 directories; no unreachable production source modules, services, tests, static assets or removable dependencies were confirmed. The two CSS files were pruned only where selectors no longer match the active TSX/DOM: 293 obsolete rule blocks, 323 obsolete selector branches (including obsolete DOM ancestry), 14 empty at-rules; total CSS reduced by 39,815 characters. Current title/property header, footer sync state, direct archive/delete actions, editor toolbar, ProseMirror and responsive styles remain. README, PROJECT_OVERVIEW, PROJECT_PROGRESS and ENGINEERING_AUDIT were synchronized.

The live Supabase migration history matches all 13 repository migrations. The three application tables (profiles, knowledge_folders, knowledge_documents) have owner-scoped RLS; Storage buckets/objects have RLS enabled. The out-of-repository public.keepalive table is an outstanding Supabase critical advisor finding (RLS disabled); current anon/authenticated CRUD grants are false and it currently has zero rows. public.cleanup_keepalive() is also out-of-repository and has mutable search_path, but is not SECURITY DEFINER and has no anon/authenticated execute grants. No database changes were made. Project owner must confirm the keepalive mechanism and choose its RLS/server access model before any database cleanup. See ENGINEERING_AUDIT.md for query findings and the proposed RLS statement. Real-browser visual and feature E2E acceptance remains pending.


Stage 57 cleanup commit 29d400a2a8ce356323ba97de13480811acde244e completed GitHub Actions Run 50264383169 successfully, including dependency audit, unit tests, Supabase frontend config validation, strict TypeScript/Vite build, Pages artifact upload and GitHub Pages deploy. The current audit head is deployed; browser visual/E2E checks remain separate manual acceptance items.


## Current handoff — Stage 58 — Mobile folder and tag strip horizontal scrolling

On viewports up to 760px, the folder selector, separator, full tag list, overflow-count action and add-tag input now share one dedicated horizontal scroll viewport. Folder names and tag chips keep their intrinsic width; the old mobile flex shrinking and 72/88px folder caps no longer truncate the property content. The scroll viewport uses native touch momentum/overscroll containment and hides its scrollbar. The right-side favorite, archive/restore, delete, save and editor-view controls remain outside the scrolling viewport and stay fixed in place. Desktop layout and persistence are unchanged. No data, Supabase, schema, Storage or backup changes. Verify on real 320/360/390px mobile browsers; CI is not a substitute for touch/visual acceptance.


## Current handoff — Stage 59 — Footer status alignment

Removed the bottom-right keyboard/autosave hint text. The last-modified timestamp and live sync state remain visible as a single footer group and are explicitly pushed to the far right; the storage-location note remains on the left. Keyboard shortcut handling, the 0.9-second autosave debounce, manual save, and persistence behavior are unchanged. No database, Supabase, Storage, or user-data changes. Real-browser visual acceptance remains pending.


## Current handoff — Stage 60 — Mobile sidebar header

On mobile viewports (<=760px), the Data & Backup and Sign Out controls now sit together at the far right of the sidebar's top brand row. The now-redundant mobile topbar action strip is hidden; desktop keeps the existing topbar Data & Backup button and sidebar account Sign Out control. The mobile “文件夹” label and create-folder control now share one row with the horizontally scrollable folder categories; the label remains fixed while the category strip scrolls. Authentication, save/backup behavior, Supabase, and user data are unchanged. Verify at 320/360/390px on a real mobile browser; CI alone does not complete visual/touch acceptance.


## Current handoff — Stage 61 — Obsidian-inspired mobile workspace

The mobile UI now uses a dedicated single-view model: the editor is the default screen; files/categories open in a left slide-out drawer; selecting a folder or tag opens a full-height note list; selecting a note returns to the editor. A five-item bottom bar provides Files, Search, New, Favorites and More. More contains Archives, Data & Backup, account information and Sign Out. The mobile app bar carries the current screen title plus file/search/more shortcuts. The existing desktop split workspace remains unchanged.

The mobile editor fills the available work area. Its Tiptap toolbar remains horizontally scrollable and docks above the soft keyboard when the editor body has focus; VisualViewport measurements provide the keyboard inset and the bottom nav hides while the keyboard is open. Create/open navigation reuses the existing document selection, draft preservation and save pipeline; no schema, RLS, Supabase Storage or user data changes. Validate on real iOS Safari and Android Chrome at 320/360/390/430px, including keyboard, safe area, rotation, attachments and drawer interactions. CI is not a replacement for device-level acceptance.


## Current handoff — Stage 62 — Mobile viewport regression coverage

The mobile keyboard inset calculation now lives in the pure helper `src/modules/knowledge/services/mobileViewport.ts` and is covered by deterministic Node tests for keyboard opening, the 120px browser-chrome threshold, visual viewport offset, negative deltas and invalid measurements. The workspace also re-evaluates the inset on both VisualViewport and window resize events. The mobile app-bar drawer trigger exposes its expanded state to assistive technology. This is automated geometry coverage only; it does not prove iOS Safari/Android Chrome keyboard behavior or device-level visual/touch acceptance. No database, Supabase, Storage, RLS, backup format or user data changes.


## Current handoff — Stage 63 — Mobile bottom navigation removal

The five-item mobile bottom navigation has been fully removed from JSX and its dedicated CSS rules have been deleted. The mobile app bar remains the primary entry point for Files, Search and More. Favorites remains inside the Files drawer; Archives, Data & Backup and Sign Out remain in More. New note creation stays available from the note-list header and empty-state action. A compact, styled “列表” pill is now shown in the mobile editor app bar; it opens the current filtered note list, whose existing back control returns to the editor. The More sheet is repositioned close to the safe-area bottom because there is no longer a bottom bar. Desktop navigation and the desktop collapsed-list control are unchanged. No database, Supabase, Storage, RLS, backup format or user data changes. Real-device visual/touch acceptance remains pending.

## Current handoff — Stage 64 — More 菜单精简与失效样式清理

手机端右上角「更多」面板不再显示「归档笔记」入口。归档笔记仍由左侧文件抽屉中的「归档笔记」分类访问；当前笔记的归档/恢复动作仍位于编辑器标题操作区。更多面板仅保留数据与备份、账号信息及退出登录。

本阶段只清理已确认不再被任何 TSX 组件引用的旧版手机端列表抽屉/导航折叠、品牌行账号操作、页脚快捷键提示等 CSS 选择器、动画及响应式分支；移除无调用的 openMobileArchive 和过期的 mobile-notes-drawer id。当前 Stage 61 文件抽屉/全屏列表/搜索/更多面板、Stage 63 顶栏笔记列表按钮、桌面端工作区及归档数据操作均保留。无 Supabase、数据库、RLS、Storage、备份格式或用户数据变更。CI 通过不代表真实设备视觉/触控验收，仍需在 iOS Safari 和 Android Chrome 验证。

## Current handoff — Stage 65 — 轻量日常记录模块

工作空间新增与知识库并列的「日常记录」模块。每个用户每天最多一条记录，按 PostgreSQL date 存储；界面为月历 + 纯文本多行输入框，不使用 Tiptap、文件夹、标签、心情或附件。已有内容的日期显示圆点；支持月份切换、今天快捷返回、约 0.9 秒自动保存、IndexedDB 账号/日期隔离草稿、版本冲突时手动选择云端/本机内容，以及删除当天记录。

生产 Supabase 已应用 migration 20261220004318_create_daily_records；daily_records 表启用 RLS，SELECT/INSERT/UPDATE/DELETE 均限定 auth.uid() = user_id，record_date + user_id 唯一。新 ZIP 为 format_version 2，新增 data/daily_records.json；旧 format_version 1 导入不删除/覆盖当前日常记录；重置个人数据会清空日常记录。通过 SECURITY INVOKER restore_personal_snapshot 调用原 restore_knowledge_snapshot 并在同一事务内替换日常记录。未修改既有笔记行、附件 Storage 对象或历史迁移。CI 与 Pages 发布结果待本阶段完成。


## Current authoritative handoff — 2026-12-20 — Least privilege and private Realtime

This section supersedes earlier notes about the browser's Realtime transport and the production privilege baseline.

- Production migration `20261220105517_tighten_table_privileges_and_private_realtime` is applied. It removes the unnecessary `TRUNCATE`, `REFERENCES`, `TRIGGER` and `MAINTAIN` table privileges from `authenticated` on `profiles`, `knowledge_folders` and `knowledge_documents`. Required CRUD remains: profiles SELECT/INSERT/UPDATE; folders, documents and daily_records SELECT/INSERT/UPDATE/DELETE. Existing owner-scoped RLS policies are preserved.
- Private per-user Realtime Broadcast is now the application transport for `knowledge_documents`, `knowledge_folders` and `daily_records`. The topic is `user:<auth.uid()>`; a SELECT policy on `realtime.messages` grants access only when the topic matches the current user's UUID and the message extension is `broadcast`.
- Three AFTER triggers call `app_private.broadcast_user_owned_changes()`. The function is SECURITY DEFINER with a fixed `search_path`, lives outside exposed schemas, and is not executable or schema-usable by anon/authenticated/service_role. Messages contain only table, operation, row ID, version and daily record date; never note or journal content.
- `KnowledgeWorkspace` subscribes to one private topic and handles note/folder/journal notifications. `DailyRecordsWorkspace` refreshes the current month on incoming journal events; when a remote version differs from the local baseline, it preserves the local text in IndexedDB and presents the existing conflict-resolution UI instead of overwriting either copy.
- Do not subscribe to unfiltered Postgres DELETE events to work around Postgres Changes' DELETE filtering limitation. Use the owner-scoped private Broadcast transport above. The existing `supabase_realtime` publication membership is retained for compatibility with older tabs/clients; the current frontend uses Broadcast.
- Database regression assertions are in `supabase/tests/business_security_and_realtime.sql`. The script is plain PL/pgSQL (no pgTAP extension required), changes no rows, and can be run through the Supabase SQL Editor or MCP `execute_sql`. It checks RLS, CRUD grants, removal of excess table privileges, owner policies, Broadcast authorization, trigger coverage and function exposure.
- This migration changes privileges, triggers and Realtime authorization only. It does not modify user rows, Auth users, Storage objects, backup payloads or note/journal content.
- Supabase verification completed after application: authenticated CRUD is intact; the four excess privileges are false across business tables; all three Broadcast triggers exist; the private topic policy and fixed-search-path trigger function are present; the SQL regression script passes.

## Windows 便携桌面版开发交接（2026-12-21）

第一阶段分支 `feat/windows-portable-tauri` 已通过 PR #38 squash merge（commit `bb0f5107f0789c5ce71e87363f1a2c2893d6084c`）。当前第二阶段分支 `feat/windows-portable-native-backup`。桌面框架：Tauri 2.13.1 / tauri-build 2.8.1，Rust MSRV 随 Dialog 插件要求提升至 1.94；Windows 目标 x64，使用系统 WebView2 Evergreen Runtime。桌面前端直接复用仓库 React/Vite，不新增独立业务 UI 或服务端。

常用命令（需 Node.js 22、Rust stable/MSVC、Visual Studio C++ Desktop Build Tools 与 Windows SDK）：

```powershell
npm ci
npm test
npm run typecheck
npm run desktop:dev
npm run desktop:build:portable
```

`desktop:build:portable` 通过 `@tauri-apps/cli@2.13.1` 使用 `src-tauri/tauri.portable.conf.json`；生成 EXE 位于 `src-tauri/target/release/zhi-xing.exe`。便携配置将 WebView 数据、Auth 会话及 IndexedDB 存储放入 EXE 同级专用 `app-data` 目录。只复制 EXE 不会迁移数据；目录须可写、须整体保留，并按个人敏感数据保护。

`.github/workflows/windows-portable.yml` 在相关 PR 和 main 变更时使用 Windows runner，运行 Node 单元测试、TypeScript 和 Tauri x64 build，装配便携 ZIP 与 SHA-256，并上传 14 天构建 artifact。此 workflow 不创建 Release，也不改动现有 Pages 部署。

第二阶段已使用 Rust `tauri-plugin-dialog` 提供原生 ZIP 保存对话框；前端仅通过 Tauri Core `invoke` 传不透明 transfer token 和受限分块数据。Rust 使用目标目录中的临时文件，完成后执行 `sync_all` 并 persist 到用户选择路径。没有添加 `tauri-plugin-fs`、Shell 插件或通用文件系统权限；恢复仍使用 HTML file input，保留现有 `File` 校验与恢复流程。新增命令不得接收任意路径参数。

`src-tauri/Cargo.lock` 已在 PR #40 提交并由 Windows CI 使用 `--locked` 验证；Windows 原生备份保存与恢复均已通过 PR #39 / PR #41 接入。桌面 origin 的公共 CORS 与 WebSocket handshake CI 检查在 Stage 67 分支加入；Windows 实机用户会话、实际文件读写和 Realtime 频道仍待验收。自动更新、代码签名和正式 Release 尚未实现。网页端仍是稳定主入口，禁止将桌面专用 appDirectoriesOverride 加进通用配置；不得修改生产 Supabase Auth、RLS、Storage policies 或 schema。完整边界与验收见 `WINDOWS_PORTABLE.md`。

## Current authoritative handoff — Windows portable backup restore picker (2026-12-21)

PR #40 is merged to main as `22acadc08d74a640f2f06d19bc349460ad8a5b6e`. Its post-merge Windows and GitHub Pages Actions are green; Cloudflare Pages latest and canonical production deployment both point to the same commit. The branch `feat/native-windows-backup-restore-picker` is the next implementation stage.

Windows desktop backup export uses the native Save dialog and atomic temporary-file replacement. This stage adds the matching native Open dialog for restore. Rust retains the selected filesystem path and open file handle; the WebView receives only an opaque transfer token, display filename, file size, and at most 512 KiB Base64 chunks. The import limit is 300 MiB. Rust rejects empty/oversized files and files whose length changes while being read. The frontend rebuilds a `File` and passes it to the existing `inspectBackup` pipeline; archive format, account ownership checks, manifest and attachment SHA-256 validation, database restore transaction, Storage staging/recovery, and the browser HTML file input remain unchanged.

No `tauri-plugin-fs`, Shell plugin, arbitrary path parameter, new npm/Rust dependency, or general filesystem capability is introduced. Windows 10 22H2 physical-device verification is still required for the native picker, Chinese/long paths, removable drives, memory behavior near the 300 MiB limit, and actual desktop-origin Auth / REST / Storage / TUS / Realtime. Do not infer those checks from CI success. No production Supabase Auth, database schema, RLS, Storage/Realtime policies or user data were changed.

## Current authoritative handoff — desktop WebView origin verification (2026-12-21)

Main is at merge commit `2cf7089451c18048ea44bacdf8f5bf369782326b`. PR #41 delivered the native Windows ZIP Open dialog, and its post-merge Windows / Pages Actions plus Cloudflare canonical deployment are green. The active stage branch is `feat/desktop-origin-supabase-connectivity-checks`.

The Windows production WebView origin is explicitly pinned to `http://tauri.localhost` via `app.windows[0].useHttpsScheme=false`. Do not change the scheme without a migration plan: Tauri warns that changing the origin changes the app's IndexedDB, cookies and LocalStorage. Current UI uses only `signInWithPassword`, so there is no OAuth, OTP, magic-link or password-recovery redirect callback. If such a flow is added, first add the exact `http://tauri.localhost/**` pattern to Supabase Auth Redirect URLs; this stage does not modify production Auth settings.

A read-only Windows CI smoke script `scripts/verify-desktop-supabase-origin.mjs` now checks CORS preflight for Auth password sign-in, PostgREST, standard Storage upload, TUS creation/chunk/resume and opens a Realtime WebSocket handshake with Origin `http://tauri.localhost`. It uses only the public Publishable Key, does not sign in, join channels, read/write rows or upload objects. A successful handshake proves the server accepts the origin, not that a user-authorized Realtime topic is accessible. Real Windows 10 22H2 verification is still needed for login, user-owned REST operations, Storage policy, actual TUS upload/resume, Realtime channel authorization/events, and native pickers. No production Supabase configuration, Auth, schema, RLS, Storage or Realtime policies or user data are changed.

## Current authoritative handoff — Windows Supabase desktop-origin checks (2026-12-21)

Main baseline is `2cf7089451c18048ea44bacdf8f5bf369782326b`, with PR #39 native ZIP export, PR #40 committed Rust lock + IPC CSP, and PR #41 native ZIP restore all merged and verified on main Windows/Pages Actions plus Cloudflare production. Current branch: `feat/desktop-origin-supabase-connectivity-checks`.

The Tauri Windows production origin is explicitly pinned to `http://tauri.localhost` using `app.windows[0].useHttpsScheme=false`. Do not change this setting casually: the Tauri documentation warns that a scheme/origin change moves WebView IndexedDB, cookies and LocalStorage to a different storage origin. Current authentication UI only calls `signInWithPassword`; it does not issue OAuth, OTP, magic-link or password-reset redirects. If one is added later, add `http://tauri.localhost/**` to Supabase Auth Redirect URLs before enabling it; no production redirect setting is changed in this stage.

A new Windows Actions script `scripts/verify-desktop-supabase-origin.mjs` uses the public Publishable Key to send read-only CORS preflights for Auth password sign-in, PostgREST, Storage standard upload, and the direct Storage-host TUS POST/PATCH/HEAD methods. It also sends a Realtime WebSocket upgrade handshake with Origin `http://tauri.localhost`. The script does not sign in, join a Realtime topic, read or mutate database rows, or upload Storage objects. CI smoke success is a service-origin reachability check, not proof of user-authorized channel access or a real file upload; retain Windows 10 22H2 device validation for actual session Auth, Storage policies, large TUS uploads/resume, Realtime channel events and native file dialogs.

No Supabase production Auth/redirect configuration, CORS setting, schema, RLS, Storage policy, Realtime policy or user data is changed.

## Current authoritative handoff — versioned Windows portable package (2026-12-21)

Main is at `75bb922a646076b505fb23e6c20a3dde1043ac46`. PR #42 pinned the desktop WebView origin to `http://tauri.localhost` and added a read-only Windows CI connectivity smoke. On both the PR run and the post-merge main run, Auth password sign-in, PostgREST, standard Storage upload and TUS create/chunk/resume CORS preflights returned HTTP 200; Realtime WebSocket upgrade returned HTTP 101. The check did not sign in or touch rows, objects or Realtime topics. GitHub Pages and Cloudflare production both point to the same main commit.

Current branch: `feat/versioned-portable-package-manifest`.

This stage versions the Windows ZIP name from `src-tauri/tauri.conf.json` (currently development version `0.1.0`), embeds `release-manifest.json` with app version, PR head source commit, actual checked-out build commit, workflow run, build UTC, platform/target, WebView2 prerequisite, local data folder and unsigned status, and emits a matching external `.sha256` sidecar. Windows CI checks that all inner ZIP entry names are ASCII, expands the produced archive, and validates required entries, manifest provenance and checksum text before uploading the short-lived artifact. An independently downloaded earlier package exposed a non-UTF-8 filename issue with Chinese ZIP entry names, so the archive now uses ASCII names (`README.txt`, `release-manifest.json`, `app-data/`) while keeping the guide content in Chinese. It remains `development-artifact`, not a public GitHub Release.

The portable README now explains app-data sensitivity, preserving that directory when updating the EXE, and a reversible reset approach (sync/export cloud data, inspect local-only drafts/conflicts, close the app, timestamp-rename app-data, verify clean startup, retain rollback folder until satisfied). Cloud ZIP does not include unsynced IndexedDB drafts. File deletion is not guaranteed secure erasure. The reset procedure and update-in-place behavior still require Windows 10 22H2 device verification.

No public release is created, no code-signing identity is used, and no Supabase production configuration, Auth, schema, RLS, Storage/Realtime policies or user data are changed.

## Current authoritative handoff — versioned Windows portable package merged (2026-12-21)

Main is at `a7f7dc97fb5bafec679289b62df8f3d21178dd46`; PR #43 is merged. The PR head was `cbc7af8a90bb4e7eb0d21d8d38461106a21aae66`. Final PR checks passed (Windows run `50724770542`, Pages run `50724770531`). Post-merge main checks also passed (Windows run `50725435369`, Pages run `50725435327`). Cloudflare Pages latest and canonical production deployment `4782a6d3-c3c8-45f1-8e70-b347b7cfd127` is successful and serves the same main commit.

The Windows Actions artifact is `17406376355`, with 14-day retention through 2027-01-04. It contains the versioned development archive `zhi-xing-windows-x64-portable-v0.1.0.zip` and its `.sha256` sidecar. The inner ZIP SHA-256 was independently recalculated as `786107bcbeea683f0143bb7c015e437c4067694b0b13a3d17a88408f8d54d0b0`, matching the sidecar exactly. The ZIP includes only ASCII entry names (`zhi-xing.exe`, `README.txt`, `release-manifest.json`, `app-data/.keep`). The manifest marks `development-artifact`, `digitally_signed=false`, requires Microsoft Edge WebView2 Evergreen Runtime, and records both source and build commit as the main SHA.

The README inside the archive is Chinese and explains the app-data lifecycle: keep app-data when upgrading EXE; verify cloud sync and export a cloud ZIP before reset; inspect local-only IndexedDB drafts/conflicts; timestamp-rename app-data and retain a rollback copy until the clean start is verified. Do not assume cloud backup contains unsynced local drafts or that deleting folders securely erases SSD/sync/backup history.

This package is a 14-day development artifact, not a public GitHub Release. No code signing, public Release, auto-update or paid service was added. No Supabase production configuration, Auth, schema, RLS, Storage/Realtime policy or user data was modified.

Still open: Windows 10 22H2 physical-device acceptance for native Open/Save, app-data persistence across EXE replacement, reset/rollback, real user Auth, Storage standard/TUS upload and resume, private Realtime topic authorization/events, WebView2 rendering/media, removable drives and long-running behavior. CI and the read-only Origin smoke do not replace these device checks.


## Current authoritative handoff — Windows portable status after cross-device sync fix (2026-12-21)

This section supersedes earlier handoff statements that describe the portable app as only a shell or identify pre-PR #45 branches as current.

- Main commit: `4c26c623aa060deeb43cab65b35bb031046ee91b`. PR #45 is merged. The shared React frontend now reconciles active-document Realtime INSERT/UPDATE events against both the fetched cloud baseline and the editable draft. A clean local draft adopts the remote state; concurrent local edits are preserved as a conflict. This implementation is in both the web deployment and the Windows portable build.
- Post-merge GitHub Pages workflow run [50742414434](https://github.com/ljw-1997/zhi_xing/actions/runs/50742414434) and Windows portable workflow run [50742414340](https://github.com/ljw-1997/zhi_xing/actions/runs/50742414340) completed successfully on the merge commit.
- Current Windows artifact: [download Actions artifact](https://github.com/ljw-1997/zhi_xing/actions/runs/50742414340/artifacts/17413690495); artifact ID `17413690495`, run ID `50742414340`, retained until 2027-01-04 14:27:22 Asia/Singapore. The downloaded Actions artifact is an outer ZIP containing the versioned portable ZIP and its matching `.sha256` file; extract both layers before running `zhi-xing.exe`.
- For every subsequent build, open [Build Windows portable application](https://github.com/ljw-1997/zhi_xing/actions/workflows/windows-portable.yml), select the latest successful run for `main`, then download `zhi-xing-windows-x64-portable` from its **Artifacts** section. PR artifacts are for temporary testing. GitHub Actions artifacts expire after 14 days.
- Implemented desktop scope: Tauri 2 / WebView2 Evergreen; shared React/Vite business UI; EXE-adjacent `app-data`; isolated local sessions/drafts; shared Supabase cloud data; native ZIP Save/Open dialogs bridged through bounded Rust commands; versioned ZIP, embedded release manifest and SHA-256; Windows CI typecheck, tests, audit, desktop-origin connectivity checks and package verification.
- Release limitations: current `0.1.0` package remains a development artifact, not a public GitHub Release; unsigned, no installer, no auto-update, and WebView2 runtime is not bundled. Keep `app-data` when replacing the EXE; it can contain session state and unencrypted IndexedDB drafts.
- Not yet verified: physical Windows 10 22H2 / Windows 11 end-to-end behavior, including real login, private Realtime topic delivery and reverse-direction note edits, attachment upload/TUS resume, native file dialogs, app-data upgrade/reset/rollback, media rendering, removable drives and long-running stability. CI origin preflights and successful compilation do not prove these behaviors.
- No production Supabase project, Auth settings, schema, migrations, RLS, Storage/Realtime policy or user data were changed by PR #45.

### Residual cleanup

The Windows workflow now includes `docs/windows-portable/**` in PR and main push path filters so a change to the README packaged into the ZIP triggers a new package build. `tests/**` is also included for main pushes. Desktop adapter exports were checked against `DataManagementDialog` and tests; all eight Rust commands are registered in the invoke handler. No additional dead module, command, or dependency had sufficient evidence for deletion. See `WINDOWS_PORTABLE.md` and Stage 69 in `PROJECT_PROGRESS.md` for the product-state checklist.


## Current authoritative handoff — PR #46 merged and latest Windows portable build (2026-12-21)

This section supersedes the preceding handoff snapshot for current branch/build identifiers. Earlier sections are retained as historical records.

- PR #46 [docs(portable): refresh Windows app status and clean residual workflow paths](https://github.com/ljw-1997/zhi_xing/pull/46) was squash-merged into `main` at `f61fd44ba53973e0a460ecde52db633acc5da3d5` on 2026-12-21 07:02:23 UTC. It updates project/portable documentation, packages the portable README correctly on documentation changes, adds `tests/**` and `docs/windows-portable/**` to Windows workflow push path filters, and performs evidence-based residual cleanup. It does not change runtime business logic.
- Post-merge Pages workflow [50747825966](https://github.com/ljw-1997/zhi_xing/actions/runs/50747825966) and Windows portable workflow [50747825983](https://github.com/ljw-1997/zhi_xing/actions/runs/50747825983) both completed successfully on the merge commit.
- Every Windows job step succeeded: locked Rust dependency validation, frontend dependency install, unit tests, dependency audit, TypeScript typecheck, public Supabase config validation, desktop WebView origin preflight/WebSocket smoke, Tauri EXE build, Windows temporary-file replacement tests, portable ZIP/manifest/checksum validation, and artifact upload.
- Latest main artifact: [download Actions artifact](https://github.com/ljw-1997/zhi_xing/actions/runs/50747825983/artifacts/17414984585), artifact ID `17414984585`, run ID `50747825983`, size 3,164,397 bytes, retained until 2027-01-04 15:07:28 Asia/Singapore. The downloaded artifact is an outer ZIP containing the versioned portable ZIP and its matching `.sha256` sidecar. Extract both layers before running `zhi-xing.exe`.
- PR #45's synchronization reconciliation fix remains in the shared web/desktop frontend. The user confirmed that fully closing and reopening the mobile browser tab resolved the previously reported stale-client rollback; this confirms the mobile client had been running an older in-memory frontend build. This is not a substitute for Windows WebView ↔ browser bidirectional acceptance.
- Still unverified on a physical Windows 10 22H2 / Windows 11 device: real-user login/session restore, private Realtime topic subscription and note edits in both directions, standard and TUS attachment upload/resume/preview/download, native ZIP Open/Save dialogs, app-data persistence across EXE replacement, reset/rollback, WebView2 editor/media rendering, removable-drive paths and long-running stability.
- Release limitations remain: app version `0.1.0`, development artifact only, unsigned, no installer, no auto-update, and WebView2 Evergreen Runtime not bundled. Keep the EXE-adjacent `app-data` directory when replacing the executable.
- No Supabase production project, Auth settings, schema, migrations, RLS, Storage/Realtime policies or user data were changed by PR #46.

### Immediate physical acceptance sequence

1. Extract the latest main artifact and verify the inner portable ZIP hash against its sibling `.sha256` file before running it.
2. Launch on Windows 10 22H2 x64 or Windows 11 x64, confirm WebView2 availability, sign in with the real user account, and verify session restoration after a full app restart.
3. Edit a test note in the portable app and confirm the browser receives it; then edit from the browser and confirm the portable app receives it. Repeat with both clients editing during an in-flight save and confirm conflict preservation instead of silent overwrite.
4. Test attachment standard upload and a larger TUS upload, including resume, preview and download.
5. Save a full ZIP through the native dialog, then restore a test backup through the native Open dialog and verify content/file integrity.
6. Close the app, replace only the EXE, preserve `app-data`, relaunch and confirm session/local state behavior. Separately test timestamp-renaming `app-data` and restoring it for rollback.
7. Repeat selected path and runtime tests with Chinese usernames, spaces in paths, a non-system drive and removable media; leave the app running long enough to check stability.

Do not use production knowledge content as destructive test data. Use a dedicated test note and a verified backup before restore/overwrite testing.
