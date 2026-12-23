# 知行（zhi_xing）

个人知识与信息管理网站。网页版仅由 Cloudflare Pages Free 托管静态资源；GitHub Actions 负责质量门禁和 Windows 便携版构建，不再发布 GitHub Pages。身份认证、数据库和文件存储继续由现有 Supabase 项目提供，不自建服务器。

## 当前能力

- 登录后进入个人工作空间，包含独立的「知识库」和「日常记录」两个模块；未登录时显示品牌登录页。
- 个人账号登录，不开放公开注册；已登录会话刷新后直接恢复知识库。
- 云端知识库：文件夹支持创建、重命名和删除；笔记支持创建、编辑和删除。
- 笔记搜索、收藏、文件夹移动；在文件夹视图中新建笔记会保留当前视图，不会自动跳回全部笔记。
- 标签编辑与筛选、归档与恢复；笔记标题栏直接显示归档/恢复与删除按钮，不再通过“三个点”菜单折叠。
- 按笔记上传、预览、下载和删除私有附件；支持图片、PDF、ZIP、TXT、Markdown、CSV、DOCX、XLSX、PPTX，单文件最大 50 MB。
- 笔记附件区默认折叠，上传时自动展开；编辑区独立滚动，标题/属性工具区与富文本工具栏在顶部连续吸附；更新时间及云端/本机同步状态显示在页面底部最右侧，左侧保留存储位置说明。
- Tiptap 富文本：粗体、斜体、下划线、删除线、字体颜色、多色高亮、安全链接、标题、段落对齐、列表、引用、代码块和分隔线；支持清除格式、撤销/重做。
- 正文内可插入图片和文件附件；图片支持拖拽四角按比例调整尺寸，删除媒体节点并成功同步正文后会清理对应私有 Storage 对象。
- 约 0.9 秒防抖自动保存、手动保存和 Ctrl/⌘ + S。
- Supabase Realtime 多端变更通知及版本冲突提示。
- IndexedDB 本机离线草稿，重新打开时支持恢复；联网后按版本号保护同步。
- PC / 手机响应式工作台；手机端采用 Obsidian 式单视图、左侧文件抽屉与顶部文件/列表/搜索/更多入口；收藏和归档通过文件抽屉访问，更多面板保留数据与备份及账号操作；桌面端保留原双栏工作台。
- 编辑区支持弹窗式大屏编辑：列表展开/折叠进入时布局一致；标题、属性与格式工具栏封闭吸附于弹窗顶部；手机端铺满可用视口。
- 日常记录：按日期建立每日一条纯文本记录，提供月历、已有记录标记、自动保存、离线草稿和版本冲突保护。
- 完整 ZIP 备份，包含文件夹、笔记、日常记录、个人资料和私有附件；新版本 manifest 与 SHA-256 完整性校验，并兼容不含日常记录的旧版备份。
- 恢复预览、覆盖恢复（唯一恢复模式，数据库先清空再原子导入）、双重确认的数据重置。
- 数据库项目大小与个人附件对象用量统计，70% / 85% / 95% 阈值提示。
- 工作台左上角「知行」Logo 是静态品牌标识，不执行导航；左侧不重复放置新建笔记按钮。
- 工作台操作结果统一显示在右上角轻量 Toast，并自动消失；PC 侧栏固定在视口内，标签与文件夹列表分别滚动。

编辑器使用 Tiptap StarterKit 与本地格式/媒体扩展，正文保存在 ProseMirror JSONB；图片和附件存于私有 Supabase Storage 的每篇笔记 embedded-media 子目录，正文只保存对象路径，不保存临时签名 URL。媒体单文件限制 50 MB。上传时按扩展名统一 MIME，Storage 对象名使用 ASCII 安全编码并在界面恢复原始文件名；支持 ZIP 附件。小于等于 6 MiB 采用标准上传，大于 6 MiB 使用 TUS 6 MiB 分块、按用户/笔记隔离的续传指纹、进度反馈和临时网络错误重试。删除正文内图片/附件时，先成功保存正文引用变更，再通过 Storage API 删除云端对象；离线情况下待联网同步成功后清理。自动保存采用版本号保护，远端并发修改时保留本地草稿。Realtime 对 RLS 表的 DELETE 通知受 Supabase 限制，远端删除在刷新或下一次保存时发现。完整 ZIP 备份与恢复、个人数据重置及容量统计已实现；导入备份要求原账号 UUID 匹配，恢复仅支持覆盖模式并保留备份记录 ID。恢复前先完整校验 ZIP 并暂存附件，数据库 RPC 在单个事务内先删除当前账号笔记和文件夹、再导入备份记录；事务失败会回滚删除。数据库变更成功后再清理旧附件并移动暂存文件；数据库恢复由 SECURITY INVOKER RPC 在现有 RLS 下执行。容量提醒以 Supabase Free 套餐公开额度作参考，具体配额与账单以 Supabase Usage 页面为准。IndexedDB 草稿只保存在当前浏览器设备，不跨设备同步，也不由应用加密；若云端版本变化，会要求用户明确选择恢复和手动确认上传。附件按当前用户 UUID / 笔记 UUID 分目录保存在私有 Storage；界面以限时签名 URL 进行预览和下载。真实浏览器媒体上传、预览/下载、图片尺寸调整、删除后的 Storage 用量回收，以及离线/恢复和多设备端到端验收仍待完成。

## 技术栈

- React + TypeScript + Vite：浏览器端应用。
- Supabase Auth：个人登录。
- Supabase PostgreSQL：个人资料、文件夹和文章数据。
- Supabase Storage：私有附件桶。
- Supabase Realtime：按用户过滤的 Postgres Changes 订阅。
- GitHub Actions：依赖审计、Node 单元测试、Playwright/axe 浏览器测试和构建质量门禁，以及独立的 Windows 便携版构建；Cloudflare Pages：唯一网页生产托管与 CDN；PR 预览部署暂不启用，避免预览分支连接生产 Supabase。

## 本地开发

需要 Node.js 22。

1. 执行 npm ci。
2. 复制 .env.example 为 .env.local，填写 Supabase URL 和 Publishable Key。
3. 执行 npm run dev。

质量检查：npm test、npm run typecheck、npm run build；依赖安全检查：npm audit --audit-level=high。仓库已提交 package-lock.json 锁定依赖版本；GitHub Actions 使用 npm ci，并执行上述自动化检查。

## 首次配置

1. Supabase Authentication → Users 中创建唯一个人账号。
2. 创建账号后，在 Auth 设置中关闭公开注册。
3. Cloudflare Pages 项目 `zhi-xing` 已连接本仓库，生产分支为 `main`，构建命令为 `npm run build`，输出目录为 `dist`。
4. Cloudflare Pages 生产构建变量已配置 `VITE_SUPABASE_URL` 与 `VITE_SUPABASE_PUBLISHABLE_KEY`；仅使用 Supabase Publishable Key，严禁配置 Secret/service_role Key。
5. GitHub Actions 执行 Web CI、Windows 便携版构建与按版本标签触发的 Windows Release；Cloudflare Pages 连接本仓库并以 `main` 为生产分支，使用根路径 `/` 构建。为保护生产数据，PR 预览部署暂不开放，待独立测试后端准备好再启用。

唯一网页生产站点：<https://zhi-xing.pages.dev/>

## 工程交接文档

- PROJECT_OVERVIEW.md：设计总览、架构边界、数据模型和关键决策。
- PROJECT_PROGRESS.md：实施进度、待办和验收。
- HANDOFF.md：开发环境、发布与安全交接指南。
- supabase/migrations：数据库迁移 SQL。

## 安全

这是公开仓库。前端代码、项目 URL 和 Publishable Key 均可能被查看；个人数据必须由 Supabase RLS 保护。不得提交 Secret Key、Service Role Key、数据库密码、个人备份或私密知识库内容。


## 入口与正式发布

- 网页版与手机浏览器版：<https://zhi-xing.pages.dev/>。手机端使用同一响应式网页，不需要单独发布；当前网页生产托管为 Cloudflare Pages。
- Windows x64 便携桌面版：当前已公开 stable 仍为 **v0.1.3**。PR #66 已合并；`release/v0.1.4-version-bump` 正在准备 v0.1.4 版本元数据，正式 Release 尚未发布。
- [GitHub Release v0.1.3](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.3)：正式发布，包含独立 EXE、完整便携 ZIP、latest.json，以及各自对应的 Minisign Ed25519 签名和 SHA-256 sidecar（共 9 项资产）。
- [PR #66 稳定性改进](https://github.com/ljw-1997/zhi_xing/pull/66) 已合并至 main（合并提交 `45cd081255aa94dfa8682f510f5cc3a51a4e4a76`）；合并后的 [Web CI](https://github.com/ljw-1997/zhi_xing/actions/runs/51268639924) 与 [Windows CI](https://github.com/ljw-1997/zhi_xing/actions/runs/51268639927) 均成功。Windows 10/11 真机更新与回滚 E2E 仍待验收。

### Windows 下载

- [下载独立 EXE（v0.1.3）](https://github.com/ljw-1997/zhi_xing/releases/download/v0.1.3/zhi-xing-windows-x64-portable-v0.1.3.exe)
- [下载完整便携 ZIP（v0.1.3）](https://github.com/ljw-1997/zhi_xing/releases/download/v0.1.3/zhi-xing-windows-x64-portable-v0.1.3.zip)
- [查看全部发布资产与说明](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.3)

**从 v0.1.1 / v0.1.2 首次迁移到 v0.1.3：建议手动替换 EXE。** 旧版本更新器曾出现暂存文件留在目录、替换未完成的情况；具体根因尚未被旧版日志证实。请先完全退出应用，只替换 zhi-xing.exe，务必保留原有 app-data 文件夹。启动后确认版本号、登录状态和云端数据。v0.1.3 已修复更新辅助进程的有限等待、GUI readiness、持久日志和失败回滚逻辑，但完整应用内升级仍需真实 Windows 设备验收。

运行要求 Windows 10 22H2 x64 / Windows 11 x64 和系统提供的 Microsoft Edge WebView2 Evergreen Runtime。Minisign Ed25519 用于客户端验证发行来源与文件完整性，但不是 Windows Authenticode，SmartScreen 仍可能提示未知发布者。桌面端与浏览器端的登录会话和本机 IndexedDB 草稿相互隔离；成功同步至 Supabase 的云端数据共享。

### 手机端范围

当前手机端是 Cloudflare Pages 上的响应式网页，不是独立 Android / iOS 原生 App；仓库尚未建立 APK / IPA 构建、签名或应用商店发布流程。真实 iOS Safari / Android Chrome 的完整触控、软键盘与视觉回归仍列为待验收项。

## 工程质量与审计

- ENGINEERING_AUDIT.md：风险分级、审计依据、整改记录和后续验收路线图。
- 自动检查：npm test、npm audit --audit-level=high、npm run build。
