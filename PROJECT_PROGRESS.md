# 项目实施进度

最后更新：2026-12-17（Asia/Singapore）

## 已确认决策

- [x] 纯个人单用户模式。
- [x] 公开仓库 ljw-1997/zhi_xing。
- [x] Supabase 项目 zhi_xing（nmaljzkxfaqnmwkdhscg）。
- [x] GitHub Pages；不使用 Cloudflare。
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

## 第三阶段：数据安全和空间管理（迁移版本 20261217012434、20261217012638、20261217015055）

- [x] 完整 ZIP 备份：文件夹、笔记、个人资料和私有附件二进制；数据库分页读取，生成版本化 manifest。
- [x] 导入校验：ZIP 中央目录、SHA-256、文件大小、路径穿越、来源用户 UUID、记录结构与文件夹引用。
- [x] 恢复预览、合并导入（记录 ID 重映射及同名文件夹避让）、覆盖恢复（数据库原子事务，Storage 暂存和失败保留）。
- [x] 个人数据重置和双重确认；只清理当前用户知识库表和私有附件，不删除 Auth 登录账号。
- [x] 数据库项目实际大小 RPC、个人附件对象数量/字节统计，以及容量阈值提示；估算值与实际项目值分开展示。
- [x] 备份前强制保存当前笔记草稿；解压前检查 ZIP 声明大小，限制大文件和超量记录。
- [x] 扩展恢复 RPC 返回 folder/document ID 映射；合并恢复时重新定位每篇笔记附件，不再丢失附件与文档的归属关系。
- [ ] 在真实浏览器中完成 ZIP 下载、校验、恢复、附件移动、重置及大文件演练。
- [ ] 在真实浏览器验证笔记附件上传、图片预览、下载和删除；当前尚未做人工页面验收。

## 第四阶段：体验与质量

- [x] 确认第二阶段知识库工作台作为已登录用户的默认应用首页；未登录仍显示第一阶段品牌登录页。
- [x] 工作台 Logo 返回「全部笔记」并清除筛选，不退出会话；导航前先保存当前笔记，保存失败或存在版本冲突时保留当前视图和本地草稿。
- [x] 修复知识库工作台品牌图标和新建笔记按钮视觉异常：恢复全局基础 CSS/主题变量，并为组件设置显式高对比度颜色。

- [x] 第一轮 PC / 手机编辑体验优化：手机端正文字号、标题/标签区间距、笔记元信息和保存按钮宽度适配 420px 以下屏幕。
- [x] 页面、面板、列表和弹窗轻量动效；统一使用短时淡入/位移与 hover 反馈，并在 prefers-reduced-motion 下关闭动画和位移。
- [x] 为导航、工具栏、标签、归档和表单控件补充清晰的 :focus-visible 键盘焦点样式，并保留 prefers-reduced-motion 规则。
- [ ] 在真实浏览器中完成弱网/离线、冲突、恢复演练和 RLS 验收。

## 第五阶段：页面滚动与导航体验

- [x] PC 端左侧知识空间导航吸顶；侧栏内容超出视口时仅侧栏自身可纵向滚动。
- [x] PC / 手机顶部工具栏吸顶，使用半透明背景和背景模糊，保持滚动时的层级可读性。
- [x] 手机标签栏改为单行横向滚动，避免标签数量增加后持续拉长页面。
- [x] 手机文件夹列表加入独立横向滚动容器，保留创建/切换文件夹入口。
- [x] 移除手机笔记列表 330px 高度上限和父级裁切，列表随页面自然展开，避免长列表内容被隐藏。
- [x] 正文继续采用页面自然纵向滚动，不引入编辑器内嵌纵向滚动区域，降低触控滚轮嵌套冲突。
- [ ] 真实设备验收：360px / 390px 手机、平板断点、桌面短视口；检查吸顶层级、横向分类滚动、键盘焦点、长笔记与弹窗叠层。

## 第六阶段：长文阅读与写作体验

- [x] 调整 Tiptap 正文阅读宽度，上限约 760px；窄屏使用完整可用宽度。
- [x] 桌面正文调整为 15px 字号与约 1.95 行高；手机正文调整为 16px 与约 1.9 行高，标题、列表、引用和代码块分别优化排版间距。
- [x] 收紧文件夹/更新时间元信息、标签区和正文提示区的垂直间距，降低进入正文前的界面高度。
- [x] 为格式工具栏尝试吸顶时发现部分浏览器有重复/残影显示问题；已在 Stage 7 撤销 sticky 和 backdrop-filter，恢复单个正常文档流工具栏。
- [x] 恢复编辑卡片 overflow:hidden，正文继续自然向下滚动，不创建内嵌纵向滚动区。
- [ ] 真实浏览器验收：工具栏滚动前后始终只有一个、选择文本后点击格式按钮、代码块横向滚动及移动端键盘遮挡。

## 第七阶段：编辑工具栏重复显示修复

- [x] 已从当前已登录页面的可读 DOM 文本发现三组完整格式按钮 + 三个正文 contenteditable，不是单纯 CSS 残影；初步只数 JSX 挂载点不足以发现此生命周期问题。
- [x] 将编辑器从 `@tiptap/react` 的 `useEditor + EditorContent` 自动挂载流程改为 `@tiptap/core` 的显式 `Editor` 实例，直接挂载到唯一 React ref host。
- [x] 每个编辑器实例在 effect 初始化前先清空 host；effect cleanup 时 destroy 实例并再次 `replaceChildren()`，防止 StrictMode effect replay、卸载/重挂载或旧 ProseMirror DOM 残留形成多个正文编辑区。
- [x] 由父组件 `key={documentId + editorReloadKey}` 作为唯一生命周期边界；不再使用 Tiptap React `useEditor` 的依赖数组触发编辑器实例替换。
- [x] 每篇笔记只渲染一个 `role="toolbar"`，一个 mount host；工具栏状态通过 Editor transaction/selection 事件更新，React 状态更新排入 microtask。
- [x] 保留普通文档流工具栏、正文阅读排版、自动保存回调、笔记切换和恢复后的重新挂载。
- [x] GitHub Actions Run #78（commit 0fdab0b）：TypeScript、Vite build、Pages artifact 和 GitHub Pages Deploy 全部成功。
- [ ] 人工浏览器复验：硬刷新后页面只出现一组工具栏和一个正文区；切换笔记、恢复数据、连续编辑后仍保持单实例。


## 第八阶段：附件与长页面导航便利性

- [x] 每篇笔记附件区默认折叠，标题栏持续显示附件数量、刷新和上传入口。
- [x] 附件折叠使用原生 button、aria-expanded 和 aria-controls；上传动作自动展开附件区，上传/删除错误提示仍在折叠状态下可见。
- [x] 页面纵向滚动超过 560px 后显示“返回顶部”浮动按钮；响应 prefers-reduced-motion，不强制平滑滚动。
- [ ] 人工验收附件展开/折叠、上传后自动展开、离线提示、返回顶部及手机安全区位置。

## 交接原则

架构变化同步更新 PROJECT_OVERVIEW.md；完成/阻塞时更新本文件；所有数据库变更通过 migration；禁止提交个人数据、Secret Key、Service Role Key 和数据库密码。
