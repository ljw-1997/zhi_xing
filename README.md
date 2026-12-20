# 知行（zhi_xing）

个人知识与信息管理网站。前端通过 GitHub Pages 提供静态应用；既可使用不依赖云端的本机空间，也可选择通过 Supabase 登录使用独立云端空间。不使用 Cloudflare，不自建服务器。

## 当前能力

- 本机独立空间：无需 Supabase 配置或账号即可创建本机空间，笔记、文件夹、日常记录与附件保存在独立 IndexedDB 数据库；支持富文本、标题/正文/标签全文搜索、标签筛选、收藏、归档/恢复、置顶、图片与附件本机读取/下载/删除。日常记录使用带已有记录标记的月历。
- 本机 ZIP 导入/导出：可将现有云端完整 ZIP v2 导入为本机空间；导出本机 ZIP v2，兼容现有备份文件清单和 SHA-256 校验。云端空间和本机空间目前相互独立，跨模式迁移通过 ZIP 完成，自动双向同步尚未实现。
- PWA 离线应用壳：首次联网访问并成功安装 Service Worker 后，缓存应用入口及构建资源；之后可在断网状态重新打开已缓存的应用并进入本机空间。首次访问/首次缓存仍需要网络。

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
- 云端工作区保留 IndexedDB 离线草稿，重新打开时支持恢复；联网后按版本号保护同步。该草稿机制与新的完整本机空间使用不同数据库，互不覆盖。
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

- IndexedDB：本机空间完整数据主库与云端工作区离线草稿。
- Service Worker + Cache Storage：缓存静态应用壳，支持首次缓存完成后的离线重新启动。
- JSZip：本机和云端 ZIP v2 备份导入/导出。


- React + TypeScript + Vite：浏览器端应用。
- Supabase Auth：个人登录。
- Supabase PostgreSQL：个人资料、文件夹和文章数据。
- Supabase Storage：私有附件桶。
- Supabase Realtime：按用户过滤的 Postgres Changes 订阅。
- GitHub Actions + GitHub Pages：自动构建发布。

## 本地开发

需要 Node.js 22。

1. 执行 npm ci。
2. 本机空间可直接使用，不需要 Supabase 环境变量；若要运行云端账号模式，再复制 .env.example 为 .env.local 并填写 Supabase URL 与 Publishable Key。
3. 执行 npm run dev。

质量检查：npm test、npm run typecheck、npm run build；依赖安全检查：npm audit --audit-level=high。仓库已提交 package-lock.json 锁定依赖版本；GitHub Actions 使用 npm ci，并执行上述自动化检查。

## 首次配置

本机空间无需 Supabase 项目即可使用。若需要云端账号模式，再执行以下配置：

1. Supabase Authentication → Users 中创建唯一个人账号。
2. 创建账号后，在 Auth 设置中关闭公开注册。
3. GitHub Settings → Pages → Source 选择 GitHub Actions。
4. GitHub Settings → Secrets and variables → Actions → Variables 添加 VITE_SUPABASE_URL 和 VITE_SUPABASE_PUBLISHABLE_KEY。
5. 推送 main 分支，Actions 构建并发布 dist。

网站：https://ljw-1997.github.io/zhi_xing/

## 工程交接文档

- PROJECT_OVERVIEW.md：设计总览、架构边界、数据模型和关键决策。
- PROJECT_PROGRESS.md：实施进度、待办和验收。
- HANDOFF.md：开发环境、发布与安全交接指南。
- supabase/migrations：数据库迁移 SQL。

## 安全

这是公开仓库。前端代码、项目 URL 和 Publishable Key 均可能被查看；云端个人数据由 Supabase RLS 保护。本机模式数据保存在浏览器 IndexedDB，不会由应用加密；清理浏览器站点数据、设备丢失或存储回收可能造成数据丢失，必须定期导出 ZIP 并妥善保管。不得提交 Secret Key、Service Role Key、数据库密码、个人备份或私密知识库内容。


## 工程质量与审计

- ENGINEERING_AUDIT.md：风险分级、审计依据、整改记录和后续验收路线图。
- 自动检查：npm test、npm audit --audit-level=high、npm run build。
