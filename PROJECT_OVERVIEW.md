# 知行项目设计总览

> **实现与发布状态（2026-12-23）：** 当前生产 main 为 `58339430fe96ac52515eb2940efd8fb490fa54e2`，正式 Windows 稳定版为 v0.1.3。阶段 B-D 的本轮改进位于 [PR #66](https://github.com/ljw-1997/zhi_xing/pull/66)，最近一次代码验证提交 `5361d04b8ccef2524c29ea9db3c86329232e52a7`（后续仅追加文档同步提交），尚未合并。该 head 的 [Windows CI #173](https://github.com/ljw-1997/zhi_xing/actions/runs/51263080269) 与 [Web CI #90](https://github.com/ljw-1997/zhi_xing/actions/runs/51263080247) 均通过。生产 Supabase 已先行应用两条 additive migration：`20261223052437_backup_restore_jobs`、`20261223052547_allow_uploading_backup_restore_job_status`；生产 migration history 暂时领先 main，合并 PR 时需对齐迁移文件。当前更新器 runner 模拟通过，但 Windows 10/11 真机、双设备 Realtime、TUS/ZIP 恢复及移动浏览器验收仍待执行。阶段 A 按项目所有者要求跳过；没有引入新的付费服务。

- 项目：知行（zhi_xing），单用户个人知识与信息管理网站
- 基线日期：2026-12-17
- GitHub：ljw-1997/zhi_xing（公开仓库，main）
- Supabase：zhi_xing；Project Ref nmaljzkxfaqnmwkdhscg；区域 eu-west-1
- 网站地址：https://zhi-xing.pages.dev/
- 托管约束：网页版仅使用 Cloudflare Pages；PC 和手机浏览器共用同一云端数据。

## 1. 产品目标

建立个人长期使用的数字工作空间。首个模块是知识库；后续可扩展任务、日记、文件和项目管理。网站只提供个人登录，不公开注册。

首页与导航：第二阶段知识库工作台是已登录用户的默认应用首页。未登录时显示第一阶段品牌登录页；登录成功或刷新后恢复有效会话时，直接进入知识库工作台。工作台左上角「知行」Logo 仅作为静态品牌标识，不可点击、不触发导航或筛选变更；退出登录通过账号区的独立操作完成。

## 2. 总体架构

PC / 手机浏览器
→ HTTPS
Cloudflare Pages（React + TypeScript + Vite 静态站点）
→ Supabase JS SDK + Publishable Key + 用户 JWT
Supabase 项目 zhi_xing（eu-west-1）
- Auth：身份认证与会话刷新
- PostgreSQL：个人资料（profiles）、知识文档（knowledge_documents）和文件夹（knowledge_folders）；标签保存在文档记录中
- Realtime：按用户过滤的 Postgres Changes（新增/更新通知）
- Storage：私有附件桶，按用户目录授权

Cloudflare Pages 只托管静态文件，不运行 Node 服务或保存个人数据。浏览器直连 Supabase；数据库和 Storage 通过 RLS 与对象策略授权。

## 3. 技术选型

| 层级 | 选型 | 说明 |
|---|---|---|
| 前端 | React + TypeScript | 组件化、严格类型 |
| 构建 | Vite 8 | base 固定为 / |
| 认证 | Supabase Auth | 仅登录、不公开注册 |
| 数据库 | PostgreSQL | 每条业务数据绑定 auth.uid() |
| 附件 | Supabase Storage | 私有桶，路径以用户 UUID 开头 |
| 同步 | Supabase Realtime | 防抖自动保存、按用户过滤 Postgres Changes，版本号冲突保护 |
| 富文本 | Tiptap 3.x OSS | StarterKit 基础工具栏，持久化 ProseMirror JSONB |
| 动效 | CSS | 页面/面板/列表/弹窗轻量过渡，并尊重 prefers-reduced-motion |
| 托管 | Cloudflare Pages + GitHub Actions CI | main 推送后由 Cloudflare 自动构建发布，GitHub Actions 独立执行质量门禁 |
| 本地缓存 | IndexedDB（已实现） | 设备本地离线草稿和恢复提示；云端仍为主副本 |
| 备份 | 浏览器端 ZIP（已实现） | JSON、私有附件二进制、版本化 manifest、SHA-256 和校验预览 |

不引入付费主机或自建 API 服务器。浏览器端不得存放服务端私钥。

## 4. 身份与安全

虽然产品只有一个用户，仍用 Supabase Auth 建立身份，使用 auth.uid() 做数据库授权。创建唯一拥有者账号后关闭公开注册。

1. 浏览器只用 Publishable Key；绝不把 Secret Key、Service Role Key 或数据库密码放入 VITE_ 变量。
2. 每张业务表启用 RLS，策略绑定 auth.uid()。
3. 附件桶必须 private；对象路径为 <auth.uid()>/<document_id>/<随机 ID>/<ASCII 安全编码文件名>；每篇笔记有独立目录，临时恢复文件使用单独暂存目录。
4. 不给 anon 开放个人数据读写权限。
5. 重置和覆盖恢复需二次确认，并建议先备份。
6. 公开仓库只放源码和迁移，不放个人内容、备份或凭据。
7. 新建 public 表要显式授予 authenticated 所需表权限；GRANT 不是行级授权，仍必须保留 RLS。当前知识库表没有向 anon 授权。

## 5. 知识库数据模型

仓库迁移文件按版本顺序为：`20261217003218_initial_foundation.sql`（profiles 与私有附件桶）、`20261217005118_knowledge_base_foundation.sql`（知识库表与 RLS）、`20261217005636_knowledge_realtime_publication.sql`（Realtime publication）、`20261217012434_stage3_backup_restore_usage.sql`（恢复 RPC 与用量函数）、`20261217012638_restore_mode_null_guard.sql`（恢复模式空值保护）、`20261217015055_attachment_document_id_map.sql`（恢复 ID 映射）。部署或排障时，应同时核对目标 Supabase 项目的 migration history，不能仅凭仓库文件存在就推断目标环境已应用。

- profiles：个人资料，第一阶段建立。
- knowledge_folders：文件夹；包含 id、user_id、name、created_at、updated_at。同一用户下文件夹名称不区分大小写且唯一。
- knowledge_documents：知识文档；包含 id、user_id、folder_id、title、content_json（JSONB）、summary、tags、is_favorite、is_archived、version、created_at、updated_at。
- 文档 folder 关系使用 (user_id, folder_id) 复合外键，阻止将文章关联到其他用户的文件夹。删除文件夹时仅将文章 folder_id 置空，文章正文保留。
- 两张知识库表均启用 RLS，分别提供 authenticated 用户自己的 select / insert / update / delete policy。UPDATE policy 同时具有 USING 和 WITH CHECK。
- 两张表只向 authenticated 授予 CRUD；显式撤销 anon 权限。
- knowledge_documents 有 user + updated_at、user + folder + updated_at 索引，以及 tags GIN 索引。
- 数据库触发器自动维护 updated_at；文章内容或元数据变化时递增 version。

当前编辑界面使用 Tiptap 3.x StarterKit 与本地扩展：支持粗体、斜体、下划线、删除线、字体颜色、多色高亮、安全超链接、正文与一级至三级标题、左/中/右对齐、项目/编号列表、引用、代码块、水平分隔线、清除格式、撤销和重做。格式 mark 与文本对齐属性持久化在 ProseMirror JSONB 的 content_json 中；链接只允许 http/https/mailto 协议，渲染时设置 noopener/noreferrer/nofollow。标签支持编辑、移除、侧栏筛选和搜索；归档笔记有独立视图并可恢复。传统附件通过 AttachmentsPanel 管理，支持上传、图片预览、签名 URL 下载和删除；正文内图片/附件由 EmbeddedMedia.tsx 的 Tiptap 自定义节点管理：图片采用 Tiptap Core 原生 ResizableNodeView 拖拽缩放，附件采用 Tiptap React NodeView；支持插入、图片尺寸持久化及附件下载。所有文件保存在用户 UUID / 笔记 UUID 的私有 Storage 路径下，正文媒体使用 embedded-media 子目录，单文件上限 50 MB，复用私有桶 MIME allow list 和 Storage RLS。正文 JSONB 仅保存对象路径与媒体元数据，不保存签名 URL；数据库不把 HTML 设为唯一数据源。

工作台滚动规则（Stage 5 / 10 / 15 / 16 / 17）：PC 端侧栏固定为视口高度（100dvh）并设置 overflow:hidden；标签 .tag-list、文件夹 .folder-list 各自独立纵向滚动。整个 .notes-panel（包括标题栏和卡片区）使用 sticky 固定，并按可用视口高度动态计算；只有列表卡片区内部滚动。保存状态与「立即保存」入口位于正文/附件之后的底部 sticky 操作栏。顶部格式工具栏跟随当前笔记编辑器挂载。手机端（<=760px）侧栏恢复自然布局，标签和文件夹列表分别横向滚动，笔记列表与正文随页面自然展开，不设置固定纵向高度、sticky 或纵向内滚动。真实设备上的 360px/390px、平板、短视口、焦点滚动及弹窗层级仍需人工验收。

## 5.1 长文阅读与写作布局

Stage 6 优化编辑器长文体验：正文阅读列最大宽度约 760px；桌面正文 15px / 1.95 行高，手机正文 16px / 1.9 行高；标题、列表、引用和代码块采用独立间距与行高。编辑器上方的元信息、标签和正文提示区垂直留白已收紧。历史上的重复 toolbar/contenteditable 问题最终由 Stage 19 的稳定 host 架构处理：KnowledgeEditor 保留一个长期存在的 React host，在文档切换或 editorReloadKey 变化时显式创建/销毁 Tiptap Core Editor；不使用 useEditor 依赖变化重建实例，也不按文档 key 重挂 host。工具栏和正文 host 由 KnowledgeEditor 作为同级节点输出，并绑定当前 Editor。当前编辑区滚动及顶部吸附布局以 Stage 21–28 和下文第 5.5 节为准；Stage 9 的 useEditor + EditorContent 与页面自然滚动说明仅为历史记录，不再代表当前实现。

Stage 8 增加附件与长页面导航便利性：每篇笔记的附件区默认折叠，标题行保留附件数量、刷新与上传入口；展开使用 aria-expanded / aria-controls，点击上传会自动展开。Stage 10 起附件操作结果通过工作台统一 Toast 通知，提示不依赖附件面板是否展开。页面滚动超过 560px 后显示返回顶部浮动按钮，并尊重 prefers-reduced-motion。附件折叠、上传流程和浮动按钮的真实设备验收仍待完成。


## 5.2 工作台操作、保存状态与通知（Stage 10–11）

- 左侧「知行」Logo 是静态品牌，不触发导航；左侧新建笔记按钮已移除，主要新建入口位于工作区。
- 在文件夹筛选视图中新建笔记时，记录的 `folder_id` 使用当前文件夹；创建后保留当前筛选、文件夹、选中笔记和滚动位置，不自动切回「全部笔记」或强制选中新笔记。文件夹支持重命名，更新同时按 `id` 与 `user_id` 限定，不改动其中笔记的归属。
- Realtime 冲突保护忽略正在本机保存的回声和不高于当前文档版本的旧事件；只有云端版本确实更新且本地仍有未保存修改时才进入冲突状态。成功保存后先同步推进本机版本引用，再更新 React 状态，避免迟到的本机回声被误判为远端冲突。
- 自动保存脏状态比较使用递归排序对象键的 `stableSerialize()` 比较 Tiptap JSON，避免 JSONB 键顺序不同造成假脏状态；标题按 trim 后的值比较，标签数组仍保持顺序敏感。
- 操作成功/错误提示统一由工作台右上角 Toast 展示，支持手动关闭并自动消失；成功约 3.8 秒、错误约 6.5 秒、本机草稿恢复提示约 12 秒后收起。恢复和冲突的关键操作在 Toast 消失后仍保留在编辑器底部。Toast 最大宽度约 330px。
- 云端/本机保存的成功 Toast 只由用户主动执行「立即保存」或 Ctrl/⌘ + S 触发；防抖自动保存成功保持静默，保存失败和冲突等错误仍会提示。
- 更新时间与云端/本机同步状态显示在页面底部页脚；收藏、归档/恢复、删除、保存及编辑器视图工具位于标题属性操作区。归档/恢复和删除为独立直接按钮，不再折叠于更多菜单。工具栏命令统一捕获并恢复 ProseMirror 选区后执行。斜体采用 StarterKit 内置 mark，并为中文 CJK 字体启用 oblique 合成，确保视觉效果明显。


## 5.3 富文本工具扩展（Stage 12）

- 工具栏保持单一 React 挂载点，由 `KnowledgeWorkspace` 渲染；`KnowledgeEditor` 只负责唯一的 `EditorContent` 正文视图。
- 新增本地 Tiptap 扩展 `underline`、`highlight`、`safeLink` 和 `textAlignment`，不额外增加 npm 运行时依赖。
- 工具栏除基础文字样式外，支持链接插入/取消、正文与三级标题、段落对齐、引用、水平分隔线和清除格式。
- 链接输入只接受 `http://`、`https://` 与 `mailto:`；HTML 渲染附加 `target="_blank"` 和 `rel="noopener noreferrer nofollow"`。无效协议不会生成链接。
- 所有工具按钮通过统一 `ToolButton` 组件阻止 mousedown 默认行为，保留编辑器文本选区；在 760px 以下视口自动换行。
- 本阶段需人工验收各种格式经自动保存/重载后仍能正确解析与显示，尤其是高亮、链接和文本对齐。
- 引用块使用相对字号、紧凑行高和首尾段落间距；笔记列表在桌面端 sticky 定位、列表内容独立滚动，手机端自然展开。


## 5.4 正文媒体与云端对象生命周期（Stage 13）

- 正文图片和附件由 Tiptap 自定义原子节点 embeddedImage / embeddedAttachment 表示，React NodeView 负责呈现；KnowledgeEditor 仍只创建一个 EditorContent，工具栏仍由 KnowledgeWorkspace 单独挂载。
- 媒体对象按当前用户和笔记分目录，具体路径为 <user_uuid>/<document_uuid>/embedded-media/<timestamp>-<random_uuid>-<ASCII-safe-base64url-name>；正文 JSONB 只写 path、文件名、MIME、大小、alt 和图片 width/height 像素尺寸，不写入临时签名 URL。
- 图片使用私有 Storage 限时签名 URL 显示，签名 URL 定期刷新；附件节点提供下载链接。尺寸调整采用 Tiptap Core 原生 ResizableNodeView 四角拖拽并保持纵横比；拖拽结束将像素 width/height 保存至图片节点 JSONB。旧版百分比宽度数据会兼容读取，不再提供自定义滑块/快捷比例调整条。
- 插入前校验 MIME/扩展名和 50 MB 单文件限制；上传期间禁止切换/删除当前笔记、手动保存或退出，避免尚未关联到正文的对象被留在错误文档目录。
- 删除正文媒体节点时，先通过现有 id + user_id + version 条件更新将新 content_json 保存成功，再调用 Supabase Storage API remove() 删除不再引用的对象；绝不通过 SQL 删除 storage.objects 行。Storage 清理失败会保留待删除路径并显示错误，后续保存会再次尝试。离线编辑时对象清理推迟到联网保存成功之后。
- 删除整篇笔记时，附件清理服务会递归遍历该笔记目录，覆盖普通附件及 embedded-media 子目录。
- 没有新增数据库表或放宽 Storage RLS；继续使用既有 private bucket、本人目录策略和 MIME/50 MB 限制。当前 Supabase bucket versioning_status 为 DISABLED，通过 Storage API 成功删除的对象不保留历史版本占用。
- ZIP 备份递归包含 embedded-media 对象。合并恢复会根据 RPC 返回的 document_id_map 同时重写已导入笔记 JSONB 中媒体路径，再将 Storage 对象移动到新笔记目录；覆盖恢复保留原笔记 ID，无需改写路径。
- 仍须人工验收：图片/附件插入与下载、尺寸调整、删除后 Storage 对象消失、自动保存期间删除/撤销边界、离线删除后联网清理，以及合并/覆盖恢复后媒体完整性。


## 5.5 当前编辑器布局与弹窗式大屏编辑（2026-12-18）

普通编辑模式下，`.note-editor` 是独立纵向滚动容器，标题/属性操作栏、Tiptap 格式工具栏、稳定正文 host 和附件面板依次位于编辑器内部。标题/属性操作栏与格式工具栏在顶部连续 sticky 吸附，正文在其下方滚动。标题栏采用两行布局：第一行是笔记标题，第二行左侧为文件夹/标签、右侧为收藏、归档/恢复、删除、保存和视图工具。笔记列表展开时标题紧靠左侧；列表折叠时才在标题左侧显示向右箭头并预留窄列。归档/恢复和删除是独立直接按钮；仅在存在可恢复本机草稿时显示对应恢复按钮。更新时间和云端/本机同步状态移至页面底部页脚并靠齐最右侧；页脚左侧保留存储位置说明，不再显示键盘快捷键/自动保存提示，也不使用旧顶部状态栏或底部 sticky 保存操作栏。手机端文件夹与标签保持内容自然宽度，作为同一个独立横向滚动区域，可左右滑动完整查看；右侧收藏、归档/恢复、删除、保存和视图工具固定在滚动区域之外。

大屏编辑为应用内 CSS 弹窗模式，而非浏览器原生 Fullscreen API：

- 打开后，`.knowledge-workarea.editor-expanded-workarea` 固定覆盖视口并显示遮罩；`.editor-expanded-backdrop` 必须位于弹窗面板之外，点击遮罩可退出。
- 桌面端弹窗居中，编辑面板最大宽度 1640px；手机端取消外边距和圆角，铺满可用视口。
- 笔记列表折叠或展开状态不影响弹窗内部布局；大屏状态下正文 host 和实际 Tiptap content 使用相同的全宽规则。
- 标题/属性操作栏与格式工具栏在弹窗顶部连续铺开，宽度 100%、无顶部空隙并连续吸附在弹窗上沿；不再渲染旧笔记状态栏。正文 host 和附件区保留独立左右留白。
- 大屏状态下正文与附件继续在 `.note-editor` 内滚动；弹窗不销毁或重建当前 Editor 实例。

集合空状态规则：全部笔记、我的收藏和归档笔记的底层集合实际为 0 篇时，编辑区隐藏导航与打开列表入口；搜索词导致当前可见结果为 0，但底层集合有笔记时，不隐藏导航。空文件夹沿用无列表导航规则。

工程复审继续清理已退出当前 DOM 的旧状态栏、旧手机信息展开控件、旧“三点”菜单，以及与当前标题按钮 DOM 层级不匹配的选择器；保留仍被页脚/属性区复用的通用状态类、Tiptap/ProseMirror 样式和当前响应式布局。

## 5.6 当前编辑器生命周期不变量与验证状态

KnowledgeEditor 持有一个稳定 React host（`.tiptap-content-host`），使用 Tiptap Core Editor 在文档切换或恢复重载时创建新实例；销毁时销毁实例并清空 host。不要恢复曾造成重复 DOM 的 EditorContent/useEditor 依赖重建路径，也不要按笔记 ID 给该 host 添加 React key。工具栏由同一组件输出并绑定对应 Editor，切换笔记时需确保旧实例回调不能覆盖当前笔记草稿。所有格式命令需恢复保存的文本选区。

本次代码审计基线为 `02ce4d88264b7484c7965fd9784e16d6d133c4be`，GitHub Actions Run `50239307944` 已完成 Build 与 Deploy success；单元测试 15/15、依赖审计、Supabase 配置校验及严格 TypeScript/Vite build 全部通过。真实浏览器中的列表展开/折叠进入弹窗、长文三层吸附、窄屏交互、媒体生命周期、离线与多端冲突仍需人工验收；CI 成功不能视为端到端验收完成。

## 6. 跨设备同步与冲突处理

知识库采用约 0.9 秒防抖自动保存，并保留手动立即保存和 Ctrl/⌘ + S。保存时使用 id + user_id + version 条件更新；版本不匹配时停止自动保存、保留本地草稿并显示载入云端版本操作，不静默覆盖。页面离开前若仍有未保存改动会触发浏览器提醒。

`knowledge_folders` 与 `knowledge_documents` 已加入 `supabase_realtime` publication；客户端按当前用户 UUID 订阅两张表的 Postgres Changes。远端新增/更新触发重新读取；若远端文档版本高于本机当前版本且本地仍有未保存改动，会锁住保存并提示冲突；本机保存回声和不高于当前版本的旧事件会被忽略。Supabase 当前对启用 RLS 的表不提供可按 user_id 可靠过滤的 DELETE 事件，因此远端删除通过刷新或下一次版本条件保存检测；不为接收删除事件而放宽 RLS。若未来要求即时删除通知，应采用带私有频道授权的 Broadcast 方案。编辑器修改会按用户 UUID + 文档 ID 写入浏览器 IndexedDB（350ms 防抖）；断网时允许本地保存、切换笔记和继续编辑，恢复联网后尝试使用原 id + user_id + version 条件同步。页面重新加载后，若本机草稿与云端不同，会提示用户恢复或丢弃；草稿基于旧云端版本时要求额外确认，恢复到编辑器后还需用户手动确认保存，不会自动覆盖云端。云端成功保存后，仅在 IndexedDB 内容仍与该次保存一致时删除草稿，避免并发输入时误删更新的本机副本。IndexedDB 内容仅存在于该浏览器设备，不跨设备同步，也不由应用加密；清除浏览器站点数据可能删除本机草稿。真实浏览器离线、多端和冲突演练仍待完成。首版不做多人协同光标或 CRDT。

## 7. 备份与恢复

已实现浏览器端 ZIP（JSZip）：`data/folders.json`、`data/documents.json`、`data/profile.json`、`attachments/` 二进制与 `manifest.json`。manifest 记录格式版本、导出时间、来源账号 UUID、记录数量、每个文件的大小、MIME 和 SHA-256。导出分页读取数据库及 Storage；导入先核对 ZIP 中央目录声明的解压大小，再逐个读取并验证 SHA-256、路径安全、文件清单、账号归属、行结构、文件夹引用和 50MB 单附件限制。当前只允许同一 Supabase Auth 用户 UUID 恢复。

恢复备份仅支持覆盖模式。导入预览会显示账号、文件夹、笔记和附件数量；系统先校验 ZIP 中央目录、SHA-256、路径安全、账号归属、行结构和文件夹引用，再将附件上传至当前账号的暂存目录。随后 `restore_knowledge_snapshot` 以 SECURITY INVOKER 在一个 PostgreSQL 事务内先删除当前用户笔记和文件夹，再按备份中的原始 ID 导入记录（包含置顶状态）；若导入任何记录失败，事务会回滚删除。数据库提交成功后，Storage 清理旧附件并把暂存文件移动到对应笔记目录。Postgres 与 Storage 不能组成跨服务事务；若附件清理/移动失败，界面会显示警告并保留暂存对象，避免删除可能是唯一副本的文件。历史迁移 `20261217012434_stage3_backup_restore_usage`、`20261217012638_restore_mode_null_guard` 与 `20261217015055_attachment_document_id_map` 保留原样；新迁移 `20261218022349_backup_restore_replace_only` 将 RPC 固定为只接受 `replace`，拒绝合并模式。

提供双重确认的个人数据重置，仅删除当前用户知识库表记录和 `knowledge-attachments` 桶对象，不删除 Auth 登录账号或 profile。

## 8. 容量监控

已实现：Storage 按用户目录递归分页统计附件文件数和对象元数据字节；PostgreSQL `get_knowledge_usage()` 使用 SECURITY INVOKER 返回 `pg_database_size(current_database())`，由已登录用户调用。若数据库函数暂时不可用，界面降级显示当前个人知识库 JSON 载荷估算，并明确标注不是物理数据库占用。界面按 Supabase Free 公开额度 500MB Database / 1GB Storage 计算 70% / 85% / 95% 提示阈值；附件统计只覆盖本用户的 `knowledge-attachments` 桶，不能代替整个组织/项目的 Supabase Usage 计费口径。实际使用量和配额以 Dashboard Usage 为准。

## 9. 免费套餐边界

按 Supabase Free + GitHub Free 设计。额度和暂停规则可能变化，实施时应重查官方说明。Supabase Free 可能因低活动暂停，不能承诺 24/7 可用，需定期 ZIP 备份。

## 10. 质量门槛

严格 TypeScript；package-lock.json（lockfileVersion 3）已提交，GitHub Actions 使用 npm ci；提交前跑 npm run typecheck 和 npm run build。每次数据库迁移后核验表、索引、GRANT、RLS 和 Storage policies。业务查询需有加载、空和错误状态。移动端覆盖 360px；键盘操作使用 :focus-visible 焦点环；动效响应 prefers-reduced-motion。 页面滚动验收需覆盖 360px/390px 手机、平板与桌面视口高度；检查固定顶栏、PC 侧栏固定及标签/文件夹列表独立滚动、手机分类横向滚动、焦点可见性和弹窗层级。


## 11. 笔记切换隔离与操作栏布局（Stage 16–17）

编辑器的 onUpdate 直接同步发布 JSON，避免旧编辑器卸载后仍有排队的微任务将旧正文写入当前共享草稿；Workspace 回调必须对照当前文档 ID。KnowledgeEditor 使用文档 ID 作为 React key 生命周期边界，不能移除。恢复本机草稿时需同时调用当前 editor 的 setContent 更新实际画面，不能只改 React 状态。

桌面端笔记列表采用 sticky 面板，列表标题固定，列表项区域在面板内部独立滚动，整体高度随视口计算；手机端恢复自然布局与页面纵向滚动。注：本段关于“底部 sticky 操作栏”的描述属于 Stage 16–17 历史布局，已由 Stage 53 的页脚同步状态与标题栏保存入口取代。当前云端笔记数据保持不变。


草稿现在以 documentId 为键保存在 EditableDocumentDraft 映射中；每篇笔记拥有独立的标题、正文、标签工作副本、保存 Promise、冲突与草稿恢复状态。列表点击不等待云端保存返回，而是先保存本机快照并立即切换，旧笔记在后台按自己的 ID 保存。KnowledgeToolbar 与 EditorContent 同属对应 KnowledgeEditor 生命周期，useEditor 也显式依赖 documentId/editorReloadKey。桌面端整个笔记列表面板（标题与列表）固定于视口，卡片区内部独立滚动；手机端自然页面滚动。当前数据库有 6 篇笔记，其中 5 篇为正文为空的初始测试笔记，1 篇 test 有非空正文。


## Editor lifecycle invariant

The knowledge workspace owns one persistent React editor host. A note transition destroys the previous Tiptap Core editor instance, clears the host, then mounts the next instance into the same host. Do not add a document-specific React key to the editor host or use Tiptap React `useEditor` dependency recreation for this component; those paths caused stale editor DOM to accumulate in the live page. Embedded-media extensions receive a document-scoped getter for signed URL resolution. This preserves per-note editor history isolation while ensuring there is only one active ProseMirror root.


## Note list visibility and navigation

On desktop, the sticky note list panel is sized to fit the visible region below the page heading instead of using nearly the full viewport height; this keeps its four outer edges visible on initial load. Its note list has its own vertical scrolling area. Selecting a note scrolls to the top of the note editor/title area with clearance for the sticky workspace header and reduced-motion support.


## 12. 工程审计与持续质量门槛

- 保存请求使用启动时的文档版本和内容快照提交；请求返回后只更新云端文档基线，不允许将旧快照回写到编辑草稿。请求期间的新输入继续留在文档草稿映射中，后续自动保存使用新版本提交。
- React state 更新具有异步边界；保存、刷新、元数据更新等操作必须同步维护 documentsRef，避免元数据操作继续使用旧版本号。
- ZIP 导入在解压 manifest 前检查中央目录的 uncompressed size；manifest、文件数量、总数据量、单附件大小、相对路径和 MIME 都有上限/allow-list。不要先 inflate 不受信任清单再做大小检查。
- Supabase Data API 新对象采用 opt-in 权限：公开 schema 新表、函数、序列创建后都要显式 GRANT；RLS 继续作为行级数据边界。权限加固只作用于 public 默认权限，不更改 Supabase Storage 系统 schema 默认权限。
- 工程 CI 包含 Node 单元测试、npm audit --audit-level=high、严格 TypeScript 和 Vite 生产构建。Dependabot 每周检查 npm 依赖和 GitHub Actions。
- 见 ENGINEERING_AUDIT.md 获取审计发现、残余风险和验收清单。


序列默认权限必须通过 `REVOKE ALL ON SEQUENCES` 撤销，不应仅撤销 USAGE / SELECT，否则 PostgreSQL 默认 ACL 可能残留 UPDATE。


本次生产权限迁移的文件名版本与 Supabase migration history 保持一致：`20261217074725_harden_public_api_defaults`、`20261217074828_revoke_public_sequence_update_defaults`。


最新工程审查代码基线：`67163b12a332f4c63c33afee4d193bc9d68f0f28`。GitHub Actions Run #178（50004453109）已通过 npm audit、Node tests、TypeScript、Vite build 和 Pages Deploy。


## Supabase 新对象权限最终规则

public schema 新建对象默认不给 anon、authenticated、service_role 权限；对函数还必须在 postgres 全局 default privileges 撤销 PUBLIC 的 EXECUTE，单独的 `IN SCHEMA public` revoke 不足以覆盖全局 PUBLIC 默认权限。当前生产迁移链：20261217074725（profiles 与 public 表/函数/序列 schema 默认权限）、20261217074828（序列默认 ACL）、20261217075405（全局函数 PUBLIC EXECUTE）。新对象需显式 GRANT，并在需要时编写 RLS。


## 附件容量上限（2026-12-17）

当前附件与正文内嵌媒体单文件上限为 50 MiB（52,428,800 bytes），上传校验、ZIP 备份/恢复校验与 Storage bucket 配置统一。生产 migration：`20261217082723_increase_attachment_limit_to_50mb`。Supabase Free 全局单文件上限最高为 50 MB；项目的全局 Storage Settings 仍是最高约束，bucket limit 不得超过它。


## 附件上传与 ZIP 支持（2026-12-17）

附件类型映射集中在 `src/modules/knowledge/services/attachmentValidation.ts`，上传和 ZIP 恢复校验共用 allow-list。支持 PDF、PNG 等既有类型及 ZIP（`application/zip`）；浏览器报告非标准/通用 MIME 时按已知扩展名规范化，若浏览器给出另一种受支持但冲突的 MIME 则拒绝。Storage object key 的文件名部分仅使用 ASCII 安全的 Base64URL 编码，列表和签名下载恢复原始文件名。历史对象 key 仍兼容原时间戳/UUID/文件名结构。

根因证据：2026-12-17 Storage logs 观察到 3 次上传返回 400，路径包含 URL 编码中文文件名 `证书.png`，请求约 80 KB；旧代码未把 Unicode 文件名转换为 Storage 安全字符，因此对象键格式是本轮确认的主要失败原因。未从所查日志样本中发现相同窗口内的 PDF 失败记录。生产 migration `20261217083647_allow_zip_attachments` 已把 `application/zip` 加入 private bucket allow-list；50 MiB 上限和 Storage RLS 未变。


## 大文件附件上传（2026-12-17）

`src/modules/knowledge/services/storageUpload.ts` 是附件与备份恢复共用的上传入口：文件不超过 6 MiB 使用 supabase-js 标准上传，超过 6 MiB 使用 `tus-js-client@4.3.1` 和 Supabase TUS endpoint。TUS 固定 6 MiB chunk、使用托管项目的 `<project-ref>.storage.supabase.co` 直连域名、当前登录用户 access token 与 publishable key；不使用 service-role/secret key。网络错误、408、409、423、429 与 5xx 按 0/3/5/10/20 秒间隔自动重试。成功时清理 fingerprint；上传中断后，重新选择同一文件可按当前 bucket/用户/笔记目录作用域查找并恢复已存在的 upload URL。TUS URL 最长有效 24 小时，404/410 失效记录会清理，之后用户重试会创建新会话。

上传进度已接入附件面板、编辑器媒体插入状态栏和备份恢复弹窗。进度以 TUS 服务端确认的字节偏移为准。50 MiB bucket limit、MIME allow-list、私有访问策略和路径隔离保持不变。


## 手机端侧栏顶部操作与文件夹分类布局（Stage 60）

在 760px 及以下视口，品牌 Logo 行右侧并排显示「数据与备份」和「退出登录」两个入口；移动端独立顶栏操作条隐藏，避免重复和额外占高。桌面端数据与备份入口仍在顶栏，退出入口仍在侧栏底部。文件夹区标题「文件夹」及新建入口固定在分类列表左侧，与未分类/自定义文件夹按钮同处一行；分类按钮区域独立横向滚动。此布局不改变认证、备份/恢复、文件夹数据或权限逻辑。


## Stage 61 — 手机端 Obsidian 式单视图工作台

手机端默认展示当前笔记编辑器；左侧文件抽屉收纳全部笔记/收藏/归档入口、标签和文件夹；选中文件夹或标签后进入全高笔记列表，选择笔记再返回编辑器。顶部操作栏提供文件抽屉、笔记列表、搜索和更多入口；收藏和归档通过文件抽屉访问；更多面板仅保留数据与备份、账号信息及退出登录。手机底部不保留重复导航栏，以便最大化编辑空间。笔记列表页保留新建入口，空状态也提供新建操作。桌面端保留原有侧栏、顶栏、笔记列表与编辑区并列布局。

移动编辑器使用可用视口高度；顶栏「列表」胶囊按钮可打开当前筛选条件对应的笔记列表，列表标题栏的返回按钮回到编辑器。格式工具栏保持横向滚动，正文聚焦且软键盘打开时通过 VisualViewport 遮挡高度停靠在键盘上缘。笔记切换仍复用原有本机草稿保留、版本条件保存、Realtime 冲突保护和附件逻辑。此阶段仅调整前端移动布局/导航，不调整数据库、Supabase、RLS、Storage 或备份格式。真实 iOS/Android 设备验收仍为待办。


## 日常记录模块（Stage 65）

日常记录是与知识库并列的独立模块。每个用户每天最多一条记录，使用 daily_records 独立数据表，日期列为 PostgreSQL date（YYYY-MM-DD）而非 UTC 时间戳；文本内容为纯文本，不依赖 Tiptap、笔记文件夹、标签、收藏或附件。页面由月历和单个多行文本框组成，有内容的日期显示圆点。停止输入约 0.9 秒后自动保存；本机 IndexedDB 按账号与日期保存草稿，云端版本冲突时要求用户明确选择云端或本机版本。旧版 ZIP（format_version 1）不含日常记录，恢复时保留现有日常记录；新版 ZIP（format_version 2）包含 daily_records.json，使用 SECURITY INVOKER restore_personal_snapshot 将笔记、文件夹和日常记录在同一事务中恢复。数据表启用 owner-scoped RLS。无 Storage 附件、富文本、心情、标签或统计功能。


## 13. Production privilege and private Realtime baseline (2026-12-20)

The production database now follows least-privilege table grants for browser roles. `authenticated` has SELECT/INSERT/UPDATE on `profiles`; SELECT/INSERT/UPDATE/DELETE on `knowledge_folders`, `knowledge_documents` and `daily_records`. It does not have table-level TRUNCATE, REFERENCES, TRIGGER or MAINTAIN on these tables. The existing `auth.uid() = user_id` RLS model and UPDATE `WITH CHECK` policies remain the row-ownership boundary.

Cross-device notifications use private Supabase Realtime Broadcast rather than unfiltered Postgres Changes DELETE events. A database trigger sends minimal metadata to `user:<user_id>`; `realtime.messages` has an authenticated SELECT policy requiring the topic to match `auth.uid()`. A fixed-search-path SECURITY DEFINER trigger function is kept in the unexposed `app_private` schema and is not directly executable by API roles. The payload contains table, operation, row ID, version and (for daily records) date only—never note or journal content.

The frontend subscribes once per authenticated user. Knowledge note updates continue to use version conflict detection. Daily record events refresh the visible month and reconcile the selected date against its current version. When local edits are pending, the component saves the local draft to IndexedDB and exposes the existing cloud/local conflict resolution; it does not silently replace unsaved content.

Regression assertions live in `supabase/tests/business_security_and_realtime.sql`. The file is executable as one SQL block through Supabase SQL Editor or MCP SQL execution and requires no pgTAP extension. Existing `supabase_realtime` publication membership for the knowledge tables remains for compatibility, but the current frontend uses private Broadcast.

## 7. Windows 便携桌面入口（2026-12-21）

网页端继续作为主入口，不迁移、不替换、不重定向。新增 Windows 桌面入口采用 Tauri 2.13.1 + WebView2，加载同一 React/Vite 前端构建产物；桌面窗口不引入第二套业务组件或数据库访问层。网页版与桌面版分别构建和发布，继续共用现有 Supabase Auth / PostgreSQL / Storage / Realtime。

云端已成功同步的数据在两个入口之间共享；浏览器和桌面 WebView 的登录会话、IndexedDB 离线草稿、缓存和用户数据目录相互隔离。桌面版首次运行须单独登录。并发编辑继续沿用现有 version 乐观锁及冲突保留机制，禁止无提示覆盖。

Windows x64 首阶段目标为 Windows 10 22H2 与 Windows 11，依赖系统 WebView2 Evergreen Runtime。暂不打包约 127 MB 的离线 WebView2 Runtime，也不购买代码签名证书。便携发行构建通过独立的 `src-tauri/tauri.portable.conf.json` 将 Tauri app directories 指向 EXE 同级的专用 `app-data` 文件夹。此覆盖配置不得进入通用 Tauri 配置；相对路径只适用于可写的便携目录。禁止将整个程序目录或 `./` 作为数据目录。

当前 Tauri shell 使用 Tauri 2.13.1 runtime / tauri-build 2.8.1 build helper。第二阶段启用 Tauri Core `invoke` 仅调用 Rust 白名单备份命令，并由 `tauri-plugin-dialog` 打开用户选择的保存路径；不注册 FS / Shell 插件，不授予通用文件访问能力。桌面 CSP 仅允许当前 Supabase API / Storage / Realtime 域名，以及本地 Vite 开发服务所需来源。

截至 2026-12-21 的历史快照：CI 使用 Windows runner 构建 x64 EXE，装配 ZIP、说明和 SHA-256，PR 阶段仅上传短期 artifact；当时正式 GitHub Release 尚未启用。截至该历史快照的当前版本为 v0.1.1；当前正式状态以文末 2026-12-23 发布基线为准。Web CI 保留质量门禁，Cloudflare Pages 是唯一网页生产托管；Vite base 固定为根路径 `/`，生产 Supabase 配置维持不变。

具体构建步骤、便携数据安全、运行前置条件、验收清单和已知限制见 `WINDOWS_PORTABLE.md`。首阶段不修改 Supabase project、Auth、RLS、Storage policies、数据库 schema 或生产用户数据。


## Windows 便携版当前架构状态（2026-12-21）

Windows x64 便携入口使用 Tauri 2 + 系统 WebView2 Evergreen Runtime，加载与网页版相同的 React/Vite 应用，不维护独立业务逻辑。两端共享 Supabase 云端笔记、文件夹、日常记录和附件；浏览器与桌面 WebView 的登录会话、IndexedDB 离线草稿、缓存和 WebView 数据目录独立。桌面 app data 位于 EXE 同级 `app-data`，升级 EXE 时必须保留该目录。

活动笔记的跨端 Realtime 更新遵循一个关键不变量：远端事件刷新云端基线时，必须同时协调当前可编辑草稿。仅当本机草稿相对旧基线没有变化时，才可用远端正文替换草稿；若远端异步读取期间用户继续编辑，则必须保留本地内容并进入冲突流程。该逻辑在 PR #45 合入（main commit `4c26c623aa060deeb43cab65b35bb031046ee91b`），对应测试位于 `tests/documentDraftState.test.ts`。

截至 2026-12-21 的历史快照：便携构建仍处开发/验收阶段，GitHub Actions 生成 14 天开发 artifact，不等同于正式 Release。截至该历史快照的稳定版为 v0.1.1；当前正式状态以文末 2026-12-23 发布基线为准。Windows 实机真实登录、私有 Realtime topic、反向双端编辑、附件/TUS、原生文件对话框和 app-data 生命周期仍须验收。下载路径与发布边界见 `WINDOWS_PORTABLE.md`。


## 当前发布与部署基线（2026-12-23）

本节记录当前正式发布基线，优先于文档中 2026-12-21 / 2026-12-22 及更早的开发快照：

- Windows x64 便携版当前稳定版本为 [v0.1.3](https://github.com/ljw-1997/zhi_xing/releases/tag/v0.1.3)，已正式公开发布；tag 对应 main commit 487e003c7d06554b555fe6ce54219b92150a5562。
- PR #64 已合并，更新器新增父进程退出超时、更新日志、Windows GUI readiness 检测、失败进程停止、EXE 回滚及安全条件下的旧版本重启。
- PR #64 的 Web CI / Windows CI、合并后 main Web CI / Windows 构建、v0.1.3 Release 构建与签名/发布均成功。具体 run IDs 见 PROJECT_PROGRESS.md。
- v0.1.3 正式 Release 包含独立 EXE、完整便携 ZIP、latest.json，以及各自的 Minisign Ed25519 签名与 SHA-256 sidecar（共 9 项资产）。
- v0.1.1 用户实测升级到 v0.1.2 时，暂存 EXE 留在程序目录，未观察到 rollback EXE，重启后仍为 v0.1.1。由于旧更新器没有持久日志，当前只能确认下载/签名校验后的暂存步骤已到达，无法确认辅助程序未启动或等待旧进程退出中的具体原因。
- 从 v0.1.1 / v0.1.2 首次迁移到 v0.1.3，建议手动替换 EXE，保留现有 app-data；v0.1.3 应用内更新器的完整 Windows 实机验收仍待完成。
- docs/windows-portable/README.txt 的本轮源文档修订将在下一次便携包构建时进入 ZIP；已发布的 v0.1.3 Release 资产保持不变。
- 网页生产环境使用 Cloudflare Pages：<https://zhi-xing.pages.dev/>。本次 PR #64 未更改网页前端代码；Web CI 成功不等同于 Cloudflare Pages 新部署。
- 手机端是同一 React/Vite 前端的响应式网页布局，不是独立原生 Android / iOS 应用；真实设备验收未完成。
- Minisign 用于客户端发行文件来源及完整性验证，不等同 Windows Authenticode；Windows 仍依赖系统 WebView2 Evergreen Runtime。


## 2026-12-23 — 稳定性改进设计补充（工作分支，尚未合并）

### Windows portable update readiness

更新成功分为 GUI message-loop ready 与 application ready 两层。Tauri 前端通过受限 IPC 创建与当前 EXE 同目录、名称/令牌均经过校验的一次性 marker；辅助进程在 90 秒内等待 marker，再观察进程稳定 10 秒。只有全部满足才清除 rollback EXE；失败路径继续保留回滚机制。应用就绪信号不触碰 portable `app-data`。

### Cloud backup restore journal

新增 `backup_restore_jobs` 作为每用户唯一恢复任务。任务从附件上传开始写入云端，状态由 `uploading` 推进到 `committing`、`committed` 或 `cleanup-only`。所有路径仍限定在当前用户的 Storage 前缀；云端任务由相同用户 JWT 经 RLS 访问。上传中断需明确确认原设备已停止后再清理；数据库已提交状态可以在另一个客户端续接 Storage 拷贝/清理。重试遇到目标文件已存在时，优先校验已记录的 SHA-256。

生产迁移：`20261223052437_backup_restore_jobs`、`20261223052547_allow_uploading_backup_restore_job_status`。这两条迁移只增加恢复任务元数据和 RLS，不改变知识库/日常记录结构或现有附件对象。

### Realtime reconnect and web hardening

private Broadcast 重新订阅成功及页面从后台恢复到前台时，前端进行笔记列表和日常记录对账；若活动笔记有未保存编辑且云端版本已变化，保留本地快照并提示冲突。Cloudflare Pages `_headers` 增加仅允许当前 Supabase 项目的 CSP，Dependabot 增加 Cargo 周期更新。

以上修改位于 `hardening/stages-b-c-d`，尚未合并 main。基线 head `e493bbd` 的 Web CI #81 和 Windows build #164 已通过；新增 Windows updater helper 进程级集成测试后，最新 PR Web CI #84 / Windows CI #167 正在重跑。真实设备 E2E 尚待验收，步骤见 `WINDOWS_DEVICE_ACCEPTANCE.md`。
