# 知行项目设计总览

- 项目：知行（zhi_xing），单用户个人知识与信息管理网站
- 基线日期：2026-12-17
- GitHub：ljw-1997/zhi_xing（公开仓库，main）
- Supabase：zhi_xing；Project Ref nmaljzkxfaqnmwkdhscg；区域 eu-west-1
- 网站地址：https://ljw-1997.github.io/zhi_xing/
- 约束：不使用 Cloudflare；优先免费工具；PC 和手机浏览器共用同一云端数据。

## 1. 产品目标

建立个人长期使用的数字工作空间。首个模块是知识库；后续可扩展任务、日记、文件和项目管理。网站只提供个人登录，不公开注册。

首页与导航：第二阶段知识库工作台是已登录用户的默认应用首页。未登录时显示第一阶段品牌登录页；登录成功或刷新后恢复有效会话时，直接进入知识库工作台。左上角「知行」Logo 将当前视图重置为「全部笔记」，清除文件夹/收藏/搜索筛选，但不退出会话；切换前先保存当前笔记，若保存失败或存在版本冲突则留在当前视图，避免丢失本地草稿。

## 2. 总体架构

PC / 手机浏览器
→ HTTPS
GitHub Pages（React + TypeScript + Vite 静态站点）
→ Supabase JS SDK + Publishable Key + 用户 JWT
Supabase 项目 zhi_xing（eu-west-1）
- Auth：身份认证与会话刷新
- PostgreSQL：个人资料、知识文档、文件夹、标签和设置
- Realtime：按用户过滤的 Postgres Changes（新增/更新通知）
- Storage：私有附件桶，按用户目录授权

GitHub Pages 只托管静态文件，不运行 Node 服务或保存个人数据。浏览器直连 Supabase；数据库和 Storage 通过 RLS 与对象策略授权。

## 3. 技术选型

| 层级 | 选型 | 说明 |
|---|---|---|
| 前端 | React + TypeScript | 组件化、严格类型 |
| 构建 | Vite 8 | base 固定为 /zhi_xing/ |
| 认证 | Supabase Auth | 仅登录、不公开注册 |
| 数据库 | PostgreSQL | 每条业务数据绑定 auth.uid() |
| 附件 | Supabase Storage | 私有桶，路径以用户 UUID 开头 |
| 同步 | Supabase Realtime | 防抖自动保存、按用户过滤 Postgres Changes，版本号冲突保护 |
| 富文本 | Tiptap 3.x OSS | StarterKit 基础工具栏，持久化 ProseMirror JSONB |
| 动效 | CSS | 页面/面板/列表/弹窗轻量过渡，并尊重 prefers-reduced-motion |
| 托管 | GitHub Pages + Actions | main 推送后自动构建发布 |
| 本地缓存 | IndexedDB（已实现） | 设备本地离线草稿和恢复提示；云端仍为主副本 |
| 备份 | 浏览器端 ZIP（已实现） | JSON、私有附件二进制、版本化 manifest、SHA-256 和校验预览 |

不引入 Cloudflare、付费主机、自建 API 服务器。浏览器端不得存放服务端私钥。

## 4. 身份与安全

虽然产品只有一个用户，仍用 Supabase Auth 建立身份，使用 auth.uid() 做数据库授权。创建唯一拥有者账号后关闭公开注册。

1. 浏览器只用 Publishable Key；绝不把 Secret Key、Service Role Key 或数据库密码放入 VITE_ 变量。
2. 每张业务表启用 RLS，策略绑定 auth.uid()。
3. 附件桶必须 private；对象路径为 <auth.uid()>/<document_id>/<随机文件名>；每篇笔记有独立目录，临时恢复文件使用单独暂存目录。
4. 不给 anon 开放个人数据读写权限。
5. 重置和覆盖恢复需二次确认，并建议先备份。
6. 公开仓库只放源码和迁移，不放个人内容、备份或凭据。
7. 新建 public 表要显式授予 authenticated 所需表权限；GRANT 不是行级授权，仍必须保留 RLS。当前知识库表没有向 anon 授权。

## 5. 知识库数据模型

已应用迁移：supabase/migrations/20261217005118_knowledge_base_foundation.sql（Supabase migration version 20261217005118）。

- profiles：个人资料，第一阶段建立。
- knowledge_folders：文件夹；包含 id、user_id、name、created_at、updated_at。同一用户下文件夹名称不区分大小写且唯一。
- knowledge_documents：知识文档；包含 id、user_id、folder_id、title、content_json（JSONB）、summary、tags、is_favorite、is_archived、version、created_at、updated_at。
- 文档 folder 关系使用 (user_id, folder_id) 复合外键，阻止将文章关联到其他用户的文件夹。删除文件夹时仅将文章 folder_id 置空，文章正文保留。
- 两张知识库表均启用 RLS，分别提供 authenticated 用户自己的 select / insert / update / delete policy。UPDATE policy 同时具有 USING 和 WITH CHECK。
- 两张表只向 authenticated 授予 CRUD；显式撤销 anon 权限。
- knowledge_documents 有 user + updated_at、user + folder + updated_at 索引，以及 tags GIN 索引。
- 数据库触发器自动维护 updated_at；文章内容或元数据变化时递增 version。

当前编辑界面使用 Tiptap 3.x StarterKit，提供粗体、斜体、删除线、一级/二级标题、项目/编号列表、代码块、撤销和重做；正文以 ProseMirror JSONB 写入 content_json。标签支持编辑、移除、侧栏筛选和搜索；归档笔记有独立视图并可恢复。笔记附件通过 AttachmentsPanel 管理，支持上传、图片预览、签名 URL 下载和删除；对象按用户 UUID / 文档 UUID 分目录存储，单文件上限 20 MB，复用私有桶的 MIME allow list 和 Storage RLS。数据库不把 HTML 设为唯一数据源。

工作台滚动规则（Stage 5）：PC 端左侧知识空间导航在视口内吸顶，视口高度不足时侧栏自身可滚动；顶部工具栏在页面滚动时吸顶。手机端顶部工具栏吸顶，标签和文件夹分别使用横向滚动条收纳，笔记列表随页面自然展开，不设置固定最大高度或裁切；正文继续使用页面自然纵向滚动，避免多个纵向滚动容器造成触控操作冲突。当前 CSS 实现已提交，真实设备上的 360px/390px、平板、短视口、焦点滚动及弹窗层级仍需人工验收。

## 5.1 长文阅读与写作布局

Stage 6 优化编辑器长文体验：正文阅读列最大宽度约 760px；桌面正文 15px / 1.95 行高，手机正文 16px / 1.9 行高；标题、列表、引用和代码块采用独立间距与行高。编辑器上方的元信息、标签和正文提示区垂直留白已收紧。曾尝试让 Tiptap 格式工具栏随页面吸顶，但问题并非只有吸顶残影：页面 DOM 检查曾发现三组完整格式工具栏和三个正文 contenteditable。Stage 7 已移除 @tiptap/react 的 EditorContent 自动 DOM 搬运层，改由 @tiptap/core Editor 显式挂载到唯一 React ref host；组件初始化前先清空 host，卸载时 destroy Editor 并再次清空 host。父组件的 documentId + editorReloadKey React key 是唯一生命周期边界，避免实例替换时留下旧 ProseMirror 节点。工具栏恢复普通文档流并保留正文自然滚动；最新版本仍需人工浏览器复验单实例和格式操作。

Stage 8 增加附件与长页面导航便利性：每篇笔记的附件区默认折叠，标题行保留附件数量、刷新与上传入口；展开使用 aria-expanded / aria-controls，点击上传会自动展开，错误/成功提示在折叠时仍可见。页面滚动超过 560px 后显示返回顶部浮动按钮，并尊重 prefers-reduced-motion。附件折叠、上传流程和浮动按钮的真实设备验收仍待完成。

## 6. 跨设备同步与冲突处理

知识库采用约 0.9 秒防抖自动保存，并保留手动立即保存和 Ctrl/⌘ + S。保存时使用 id + user_id + version 条件更新；版本不匹配时停止自动保存、保留本地草稿并显示载入云端版本操作，不静默覆盖。页面离开前若仍有未保存改动会触发浏览器提醒。

`knowledge_folders` 与 `knowledge_documents` 已加入 `supabase_realtime` publication；客户端按当前用户 UUID 订阅两张表的 Postgres Changes。远端新增/更新触发重新读取；若远端修改当前有草稿的文章，会锁住保存并提示冲突。Supabase 当前对启用 RLS 的表不提供可按 user_id 可靠过滤的 DELETE 事件，因此远端删除通过刷新或下一次版本条件保存检测；不为接收删除事件而放宽 RLS。若未来要求即时删除通知，应采用带私有频道授权的 Broadcast 方案。编辑器修改会按用户 UUID + 文档 ID 写入浏览器 IndexedDB（350ms 防抖）；断网时允许本地保存、切换笔记和继续编辑，恢复联网后尝试使用原 id + user_id + version 条件同步。页面重新加载后，若本机草稿与云端不同，会提示用户恢复或丢弃；草稿基于旧云端版本时要求额外确认，恢复到编辑器后还需用户手动确认保存，不会自动覆盖云端。云端成功保存后，仅在 IndexedDB 内容仍与该次保存一致时删除草稿，避免并发输入时误删更新的本机副本。IndexedDB 内容仅存在于该浏览器设备，不跨设备同步，也不由应用加密；清除浏览器站点数据可能删除本机草稿。真实浏览器离线、多端和冲突演练仍待完成。首版不做多人协同光标或 CRDT。

## 7. 备份与恢复

已实现浏览器端 ZIP（JSZip）：`data/folders.json`、`data/documents.json`、`data/profile.json`、`attachments/` 二进制与 `manifest.json`。manifest 记录格式版本、导出时间、来源账号 UUID、记录数量、每个文件的大小、MIME 和 SHA-256。导出分页读取数据库及 Storage；导入先核对 ZIP 中央目录声明的解压大小，再逐个读取并验证 SHA-256、路径安全、文件清单、账号归属、行结构、文件夹引用和 20MB 单附件限制。当前只允许同一 Supabase Auth 用户 UUID 恢复。

提供恢复预览、合并导入和覆盖恢复。合并导入为笔记/文件夹重新分配 ID，并对同名文件夹添加“导入”后缀；覆盖恢复保留原 ID。Storage 附件先上传到当前用户目录下的暂存路径，数据库恢复成功后再移动；覆盖恢复在数据库原子替换成功后清理旧附件。PostgreSQL migrations `20261217012434_stage3_backup_restore_usage`、`20261217012638_restore_mode_null_guard` 与 `20261217015055_attachment_document_id_map` 提供 RPC；`restore_knowledge_snapshot` 为 SECURITY INVOKER，沿用 authenticated GRANT 与现有 RLS，单次数据库替换在一个事务中执行；同时返回源/目标 folder 和 document ID 映射，合并恢复后将附件移动到新文档 UUID 目录。附件 Storage API 与数据库无法组成跨服务事务，因此如果附件清理/移动失败，界面会给出警告并保留暂存对象，避免删除唯一副本。

提供双重确认的个人数据重置，仅删除当前用户知识库表记录和 `knowledge-attachments` 桶对象，不删除 Auth 登录账号或 profile。

## 8. 容量监控

已实现：Storage 按用户目录递归分页统计附件文件数和对象元数据字节；PostgreSQL `get_knowledge_usage()` 使用 SECURITY INVOKER 返回 `pg_database_size(current_database())`，由已登录用户调用。若数据库函数暂时不可用，界面降级显示当前个人知识库 JSON 载荷估算，并明确标注不是物理数据库占用。界面按 Supabase Free 公开额度 500MB Database / 1GB Storage 计算 70% / 85% / 95% 提示阈值；附件统计只覆盖本用户的 `knowledge-attachments` 桶，不能代替整个组织/项目的 Supabase Usage 计费口径。实际使用量和配额以 Dashboard Usage 为准。

## 9. 免费套餐边界

按 Supabase Free + GitHub Free 设计。额度和暂停规则可能变化，实施时应重查官方说明。Supabase Free 可能因低活动暂停，不能承诺 24/7 可用，需定期 ZIP 备份。

## 10. 质量门槛

严格 TypeScript；package-lock.json（lockfileVersion 3）已提交，GitHub Actions 使用 npm ci；提交前跑 npm run typecheck 和 npm run build。每次数据库迁移后核验表、索引、GRANT、RLS 和 Storage policies。业务查询需有加载、空和错误状态。移动端覆盖 360px；键盘操作使用 :focus-visible 焦点环；动效响应 prefers-reduced-motion。 页面滚动验收需覆盖 360px/390px 手机、平板与桌面视口高度；检查固定顶栏、侧栏自身滚动、横向分类、焦点可见性和弹窗层级。
