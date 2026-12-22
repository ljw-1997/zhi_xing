# 知行工程审计报告

审计报告原始基线：2026-12-18；当前复审补充：2026-12-22（Asia/Singapore）  
仓库：ljw-1997/zhi_xing  
当前架构：React 19 + TypeScript + Vite + Supabase + Cloudflare Pages（网页）/ Tauri 2（Windows 便携入口）  
审计范围：仓库代码与配置、React 状态/异步流程、Tiptap 生命周期、附件、ZIP 备份恢复、Supabase 迁移/RLS/Storage grants/default ACL、GitHub Actions 与依赖管理。

## 执行摘要

这是一个方向合理、功能覆盖面较广的个人知识管理应用。它将静态前端与 Supabase 服务分离，使用 Publishable Key、RLS、私有 Storage、乐观锁、Realtime 和 IndexedDB 草稿；没有把服务端密钥放进前端。对“单用户、低并发、个人数据”目标，当前技术栈合适，不需要为了工程化引入后端服务器、微服务或复杂状态管理框架。

审计确认了两个需要优先处理的数据完整性问题：保存请求进行期间继续输入，原代码可能在请求成功后把较旧快照写回 React 草稿；保存后紧接着执行收藏/归档/移动，可能仍用旧 version 请求更新。这两处已改正。备份导入另有 manifest 在读取前未限制解压大小的问题，也已增加 inflate 前大小检查与文件校验边界。

生产数据库的 RLS 行级策略总体正确，但 profiles 曾继承过宽的默认权限，且 public schema 对未来表/函数/序列的 default privileges 过宽。本轮加入三条权限加固 migration，并在应用后复核生产权限和 default ACL。

结论：**适合继续作为个人知识库稳定迭代；尚不能称为经过全面端到端验证的高保证数据系统。** 最大残余风险是缺少真实浏览器自动化/人工验收，以及备份恢复跨 PostgreSQL 与 Storage 的非原子边界。

## 主要发现与整改

| 编号 | 严重度 | 发现 | 处理 |
|---|---|---|---|
| A-01 | 高 | 保存请求 in-flight 时的新输入可能被保存成功回调的旧快照覆盖，存在静默丢失编辑内容风险 | 已修复：只更新云端基线，不回写旧快照；草稿保留最新输入 |
| A-02 | 中高 | 保存完成后，收藏/归档/移动操作可能仍拿闭包中的旧 version，导致乐观锁无更新行并误报冲突 | 已修复：同步维护 documentsRef，元数据操作使用最新记录 |
| A-03 | 中高 | ZIP manifest 在大小验证前即调用 JSZip inflate，恶意清单可能放大内存消耗 | 已修复：inflate 前检查中央目录 uncompressed size，清单上限 2 MB |
| A-04 | 中 | ZIP 附件清单没有完整约束条目数量、正数大小及 MIME | 已修复：附件总量、单文件上限、允许 MIME 和文件数量均受限 |
| A-05 | 中 | profiles 曾继承 anon 全权限、authenticated DELETE 权限；public schema 的未来表/函数/序列默认 GRANT 过宽 | 已加入 migration；生产状态以 migration 应用与权限查询确认 |
| A-06 | 中 | PostgreSQL 恢复与 Storage 暂存/移动/删除分属两个服务，无法组成原子事务；移动中途失败可能留下暂存对象或缺失媒体 | 未完全消除；保留失败警告与对象，需增加恢复演练和补偿/清理流程 |
| A-07 | 中 | 没有浏览器 E2E 与多设备冲突自动化测试 | 已新增 ZIP helper 的 Node 单元测试；浏览器 E2E 仍缺失 |
| A-08 | 中 | 知识库列表一次性加载全部记录，并在客户端搜索与筛选 | 单用户、小数据量可接受；增长后需分页和服务器端搜索 |
| A-09 | 低中 | 依赖安全检查和自动更新此前不在 CI | 已加入 high 级别 npm audit、Dependabot 每周更新 |
| A-10 | 低中 | Supabase Auth leaked password protection 当前关闭 | 项目所有者此前选择暂时接受；保留为已知安全提示，不擅自更改账号策略 |
| A-11 | 信息 | knowledge_documents.tags GIN 索引被 Supabase advisor 标记 unused | 暂不删除；数据量很小，未来标签筛选可能使用，需基于查询负载评估 |
| A-12 | 中 | Realtime/恢复流程可能触发并发刷新，较旧查询晚返回时覆盖更新结果并提前触发旧回调 | 已修复：以请求序号只应用最新结果，旧调用等待最新刷新完成 |

## 数据库与权限审查

只读核查确认：
- Supabase 项目 ACTIVE_HEALTHY，PostgreSQL 17.12。
- 已应用 migration 与仓库原有迁移链一致；profiles、knowledge_folders、knowledge_documents 均启用 RLS。
- knowledge_folders 与 knowledge_documents 对 authenticated 的 select/insert/update/delete policy 均限定 auth.uid() = user_id；UPDATE 同时具备 USING 与 WITH CHECK。
- anon 对知识文件夹与笔记表的表级 CRUD 权限为 false。
- knowledge-attachments bucket 为 private，上传上限 50 MiB，MIME allow-list 与应用一致；Storage 对象策略限制当前用户 UUID 根目录。
- restore_knowledge_snapshot 与 get_knowledge_usage 为 SECURITY INVOKER，执行权限只授予 authenticated，search_path 已固定。
- Realtime publication 包含知识文件夹和笔记表。

发现的权限卫生问题：
- profiles 的 RLS 没有 anon policy，因此没有证据表明 anon 可以读取 profile 行；但 anon 表级权限曾为全权限，authenticated 也具有不需要的 DELETE 权限。
- postgres role 在 public schema 创建的新表、函数和序列默认 ACL 会自动授予 anon、authenticated、service_role。RLS 不能替代函数 EXECUTE 权限治理。
- 加固 migrations 只改变 public 默认 ACL 与 profiles / trigger helper grants，不修改 storage schema 默认权限，不触碰用户数据；已复核 public 的 table/function/sequence 默认授权仅保留 postgres 所有者权限。

## 架构评估

### 优点

- 静态托管和 Supabase 的职责边界清晰；浏览器只持有 Publishable Key，主要数据访问由 RLS 和 Storage policy 约束。
- 使用版本号条件更新避免静默覆盖；本机草稿、云端正文和媒体 Storage path 的模型基本清晰。
- Tiptap 使用单一稳定 host，按文档销毁/重建 Core Editor，避免重复 ProseMirror DOM。
- 内嵌媒体只持久化 Storage path，签名 URL 在运行时获取；媒体删除先保存正文引用变更，再清理 Storage 对象。
- 依赖锁定，Actions 使用 commit SHA 固定第三方 action，Pages deploy 受 build job 成功条件约束。

### 结构性限制

- KnowledgeWorkspace.tsx 同时承载数据加载、草稿、冲突、Realtime、附件协调、文件夹操作和 UI，维护复杂度偏高；应在行为测试保护下渐进拆成 domain hooks/controllers，不建议一次性重写。
- 列表数据整体载入前端并搜索过滤，适合个人规模，不适合多用户或大数据量 SaaS。
- IndexedDB 草稿未由应用加密，只存在于当前浏览器设备；共享设备/浏览器配置文件的安全依赖操作系统账户边界。
- ZIP 备份在浏览器内处理 Blob，500 MB 解压上限对低内存移动设备仍偏大；需在真实设备确定合理产品上限。
- 恢复事务只保证数据库内部原子性，无法保证 Storage 文件移动/删除与 SQL 一起提交。

## 质量与成熟度判断

以下是针对单用户个人知识库目标的工程判断，不是第三方认证或性能测试成绩：

| 维度 | 评估 | 说明 |
|---|---|---|
| 架构适配 | 良好 | 静态前端 + Supabase 适合当前产品规模 |
| 身份与行级隔离 | 良好 | RLS / Storage owner policies 已核查；default ACL 有加固 migration |
| 数据完整性 | 中等偏好 | 乐观锁与本机草稿已有；保存竞态已改；跨服务恢复仍需演练 |
| 可维护性 | 中等 | 核心工作台组件较大，领域逻辑集中 |
| 自动化验证 | 偏弱 | 新增纯函数单测；真实浏览器 E2E 仍缺失 |
| 性能与扩展 | 个人规模合格 | 全量拉取和客户端搜索限制规模 |
| 发布工程 | 良好 | pinned Actions、构建/测试/依赖审计/Pages deploy |

综合成熟度判断：**约 6.5 / 10（个人产品早期稳定化阶段）**。主要扣分点不是技术栈，而是端到端测试覆盖、恢复演练、工作台组件耦合和数据规模增长后的分页策略。

## 本轮验证边界

新增自动检查：
- npm test：备份相对路径、ZIP 解压大小、附件 MIME、内嵌媒体路径重映射。
- npm audit --audit-level=high。
- npm run build：严格 TypeScript + Vite build。
- GitHub Actions Pages Build/Deploy。

尚未验证：
- 未通过真实桌面/手机浏览器执行登录、输入、保存、恢复、拖图、下载、冲突完整 E2E。
- 未执行多设备并发/断网回归或负载测试。
- 未验证 Storage move 失败、旧对象清理失败、浏览器中途关闭等恢复故障注入。
- 未执行屏幕阅读器、键盘全流程或自动化视觉回归。

## 优先级路线图

1. **P0：数据完整性回归**：在两个浏览器标签页间验证保存请求未返回时继续输入；确认第二轮自动保存包含新输入；收藏/归档/移动不会因版本陈旧误报。
2. **P0：备份恢复演练**：下载 ZIP、校验、合并恢复、覆盖恢复；模拟附件移动/旧对象清理失败，确认提示、暂存对象和笔记引用一致。
3. **P1：浏览器自动化**：引入 Playwright；覆盖登录、CRUD、Tiptap 选区格式、自动保存、冲突、本机草稿、媒体与恢复。
4. **P1：代码边界**：渐进拆分 Workspace 保存引擎、Realtime、草稿仓库与媒体生命周期。
5. **P2：查询与容量**：增加服务端分页，基于实际查询计划决定 tags GIN 索引；为备份增加设备内存预估或移动端上限。
6. **P2：账户与平台**：评估 leaked password protection、所有者 MFA、Auth 邮件确认、SMTP、TLS 和网络限制。平台账号设置由项目所有者决定。

## 维护原则

- 纯前端 UI 调整不改 Supabase schema。
- 数据库变更追加 migration，不编辑已应用 migration。
- 不删除 unused index 或清理 Storage 暂存对象，除非确认数据引用及备份。
- 不把 CI 成功描述为浏览器 E2E 成功。


## 生产权限加固复核补充

- migration `20261217074725_harden_public_api_defaults` 已应用；profiles 的 anon CRUD 全部为 false，authenticated 仅 select/insert/update，DELETE 为 false。
- trigger-only 的 touch_knowledge_folder / touch_knowledge_document 已撤销 PUBLIC、anon、authenticated、service_role 的直接 EXECUTE；restore 和 usage RPC 保持 authenticated only、SECURITY INVOKER。
- 第一次查询发现 sequence default ACL 仍有 UPDATE，因此追加 `20261217074828_revoke_public_sequence_update_defaults.sql` 清理剩余权限。最终 public schema 的 table / function / sequence default ACL 均仅保留 postgres owner 权限。
- profiles 权限复核：anon 的 CRUD 全部 false；authenticated 的 SELECT/INSERT/UPDATE true、DELETE false。
- 在 authenticated role + 当前用户 JWT claims 下执行 folder INSERT/UPDATE 的事务回滚测试成功，确认撤销 trigger helper 的直接 EXECUTE 未破坏触发器运行。
- GitHub Actions Run #175（ID `50003790958`）的 npm audit、Node 单元测试、TypeScript、Vite build、Pages artifact 与 deploy 全部成功；Run #176（ID `50004002881`）文档/迁移对齐提交的 Build 与 Deploy 也成功。


并发刷新防护：Realtime 与手动刷新现在使用请求序号；只允许最新请求写入列表/选中状态，较旧调用在依赖结果的后续处理前等待最新查询结果完成。


## 最终代码与 CI 基线

- 最终审查 HEAD：`67163b12a332f4c63c33afee4d193bc9d68f0f28`。
- GitHub Actions Run #178（ID `50004453109`）已完成 success：dependency audit、5 个 Node 单元测试、Supabase 前端配置校验、TypeScript、Vite build、Pages artifact 与 Deploy 全部通过。
- 本次自动化验证不包括登录后真实浏览器 E2E、跨设备压力测试和恢复故障注入。


## 最终 global function ACL 复核

Supabase / PostgreSQL 对 function 的 PUBLIC EXECUTE 是全局默认权限，单纯指定 `IN SCHEMA public` 的 default privilege revoke 不能覆盖它。已追加生产 migration `20261217075405_revoke_global_public_function_execute.sql`：

```sql
alter default privileges for role postgres
  revoke execute on functions from public;
```

已在事务中临时创建 public function、table（含 bigserial）并检查新对象默认权限：anon/authenticated 对新函数 EXECUTE 均为 false；对新表 SELECT 均为 false；对新序列 USAGE 均为 false；事务最后 rollback。结合最终 default ACL 查询，public 新对象默认权限现为 opt-in。Storage schema 默认 ACL 保留 Supabase 平台自己的配置，未修改。


## 附件上限调整补充（2026-12-17）

- 应用端附件上传和正文嵌入媒体上限提高到 50 MiB（52,428,800 bytes），共用 `attachmentLimits.ts` 常量。
- ZIP 导出和导入复用同一单文件限制；新增单元测试锁定此配额，避免上传成功但备份/恢复拒绝该文件。
- 生产 migration `20261217082723_increase_attachment_limit_to_50mb` 已应用。查询确认 `storage.buckets.file_size_limit = 52428800`、`public = false)，原 MIME allow-list 未变化。
- Supabase 文档：Free 项目全局上限最高 50 MB，Pro 及以上最高可配置 500 GB；bucket 限制不得超过项目全局上限。全局限制通过 Dashboard 的 Storage Settings 管理，bucket 行更新不能代替全局设置；若该设置曾被手动调低，需确保它至少为 50 MB。


## 附件上传失败根因与 ZIP 类型支持（2026-12-17）

**根因证据。** 在生产 `storage_logs` 中查到 3 次 `storage.object.upload` 返回 HTTP 400，失败对象路径均包含 URL 编码的中文名 `证书.png`，请求长度约 80,007 bytes。旧 `sanitizeFileName()` 清理路径分隔符和控制字符，却没有将中文及其他非 Storage-safe 字符转换为 ASCII；后续把该字符串直接放在 Storage object key 中。Supabase Storage object key 的文件名仅允许受支持的 ASCII 字符集，因此这是有直接日志支撑的首要根因。请求体明显低于 50 MiB，排除大小限制；bucket 原有 PDF/PNG MIME allow-list 已包含对应类型，因此也不是原白名单缺项。当前日志采样直接看到 PNG 失败，未看到 PDF 的失败行；PDF 使用同一上传路径构造逻辑，仍可能受到同一问题影响。

**整改。** 新增 `attachmentValidation.ts`：统一 MIME allow-list 和扩展名映射，规范化常见浏览器 MIME 变体；对象 key 的文件名后缀使用 Base64URL 编码，确保只含 ASCII 字母/数字/连字符/下划线；UI 解码恢复原文件名，签名下载 URL 显式使用原始名称。对旧对象 key 保留兼容解析。新增 ZIP 的 `application/zip` allow-list，普通附件区与正文附件工具均可上传，ZIP 也可通过备份/恢复的 MIME 校验。图片插入入口仍不接受 ZIP。

**生产变更。** migration `20261217083647_allow_zip_attachments` 已应用；bucket 仍为 private、50 MiB，增加 ZIP MIME 但不改变 owner RLS / policies。

**验证边界。** 新增 Node tests 覆盖常见 MIME 归一、冲突 MIME 拒绝、Unicode 文件名编码与解码、legacy key 兼容及 ZIP 备份 allow-list。标准上传对大于 6 MB 的文件仍不如 TUS resumable 在网络抖动时稳健；这不是当前日志中 80 KB 失败的根因，建议另行增加 TUS。尚未通过真实浏览器上传实际 PDF/PNG/ZIP 样本，CI 不等于生产文件上传 E2E。


## 大文件 TUS 上传改进（2026-12-17）

- 依照 Supabase 2026-12 文档：标准上传适用于约 6 MB 以内文件；较大文件或网络不稳定时建议 TUS resumable。新增固定版本 `tus-js-client@4.3.1`，锁文件已记录其 7 个运行时依赖及传递依赖。
- 统一上传服务覆盖传统附件、正文嵌入图片/附件以及备份恢复暂存文件。大于 6 MiB 使用 6 MiB TUS chunks、直连 Storage hostname、access token + publishable key；较小文件继续标准上传。
- Retry delays 设为 0、3、5、10、20 秒；对 network/408/409/423/429/5xx 自动重试。TUS 上传 URL / fingerprint 通过默认浏览器 URL storage 保存，fingerprint 限定 bucket + 当前用户/笔记目录 + 文件属性；成功后移除。恢复时验证 metadata 中 bucket、content type、object path 前缀和文件 size，不允许跨笔记复用续传会话。过期 404/410 会清除陈旧本地记录。
- 三个 UI 场景显示进度；进度事件来自 tus-js-client 的 chunk upload callbacks，状态区显示当前文件、百分比和字节数。
- 未更改 Supabase 表、bucket、MIME、RLS 或 50 MiB 限制。npm audit、单元测试、typecheck、build 与 Pages Deploy 仍以本提交对应 CI 结果为准。
- 未完成的人工验收：制造网络中断后恢复、重新选择同一文件续传；50 MiB 边界 PDF/PNG/ZIP；长文件恢复备份进度；两个标签页选同一文件时的并发行为。


## Stage 32 — 全屏编辑模式审查补充

- 新增状态栏全屏编辑切换按钮，编辑区进入全视口模式；隐藏应用侧栏、全局导航、笔记列表和页面说明。
- 浏览器支持时使用 Fullscreen API；API 不可用或请求失败时使用 CSS fixed fallback。两种模式均提供状态栏退出入口，fallback 支持 Esc；原生模式由浏览器处理 Esc 并通过 fullscreenchange 同步状态。
- 仅为前端表现层变化，不修改数据库、RLS、Storage、文件对象或文档格式。
- CI 只验证依赖审计、单元测试、类型检查和构建部署；真实浏览器与移动端显示仍需人工验收。


## Stage 33 — 页面全屏与编辑体验调整（2026-12-17）

- 页面全屏的目标节点由 `.note-editor` 调整为 `.knowledge-shell`，因此浏览器 Fullscreen API 进入整个知识工作台；CSS fallback 不再隐藏侧栏、顶部栏、笔记列表和页面标题。全屏下编辑面板与正文容器以 flex/min-height 0 约束适配视口，桌面正文宽度上限为 1100px，移动端全宽。
- 段间距通过 Tiptap paragraph global attribute 持久化为文档 JSON：0/8/12/18/24/32px，默认 18px。比单纯设置临时 CSS margin 更可靠，重新加载与同步后属性仍在节点中。
- 标签容器内部改为独立横向滚动，Tag 图标 sticky pinned-left，所有标签均渲染，避免标签过多时首部被滚出视口。
- 无 Supabase migration、表结构、bucket 配置、RLS 或 Storage 权限调整。仍需在真实桌面浏览器和移动浏览器验证 Fullscreen API/fallback、段间距菜单和标签横向滑动；CI 不代替人工 UI 验收。

- 移动端全屏显式恢复侧栏 `height:auto; max-height:36dvh` 及主内容区 `height:auto; flex:1`，避免桌面全高侧栏规则覆盖移动端工作区分配。


## Stage 34 — 编辑区全屏、引用字号和标签数量提示（2026-12-17）

- Fullscreen API 目标恢复为 `.note-editor`，仅单篇笔记编辑区进入全屏。CSS fallback 在根壳层中隐藏其余页面区域并拉伸当前编辑区，而非把所有工作区栏位一起全屏。
- 引用样式取消固定的 `.94em` 字号及独立固定行高，改为继承编辑正文字号与行高；padding、内部段落间距使用 em 单位，从而随字体大小变化。
- 标签溢出以 `+N` 数值按钮呈现，默认保留首两个标签；展开后可浏览和删除其余标签。Tag 图标 sticky pinned-left。
- 未改变 Supabase、数据库迁移、Storage 或 RLS。CI 验证通过后仍需手工检查桌面/移动浏览器显示。


## Stage 35 — 标签计数裁切与列表状态下的全屏尺寸（2026-12-17）

- 将 +N 计数按钮移出 .statusbar-tags 的 overflow:hidden 容器，并设置 flex: 0 0 auto，计数不再随标签 chip 一起被裁切。默认显示首个标签，其他数量始终由按钮完整展示；展开后可以横向浏览标签。
- 增加 .note-editor inline-size container query：列表展开导致编辑列收窄时，缩短标题/文件夹/标签输入占位并隐藏非关键日期与版本字段，优先保留计数与主要操作。
- 原生 Fullscreen 和 CSS fallback 都使用固定视口定位与 100vw × 100dvh 尺寸，摆脱 workspace grid 在笔记列表展开/折叠时分配给编辑区的不同起始宽度。
- 无后端或 Supabase schema / policy / Storage 修改。


## Stage 36 — 正文宽度与标签计数/输入布局（2026-12-17）

- 统一全屏下正文容器宽度规则：native fullscreen 和 CSS fallback 均强制正文使用编辑区 100% 宽度、无 max-width、左右 margin 归零；该规则优先于 notes-collapsed 的布局特例，避免展开列表时进入全屏的正文宽度与折叠列表时不同。
- 标签条拆为独立 chip scrollport、计数按钮和新增标签输入框。按钮 +N 始终在新增输入框左侧，二者均不处于 overflow hidden/auto 的 chip 容器中；窄编辑区通过 container query 压缩其他非关键元素。
- 不涉及 Supabase、数据库 schema、RLS 或 Storage 修改。


## Stage 37 — 笔记列表与状态栏窄列布局

- 笔记列表改为标题 + 文件夹 + 更新时间三字段，不再渲染正文预览、标签、收藏和归档状态。
- 状态栏旧容器查询曾在编辑列不超过 900px 时直接隐藏更新时间和版本号；新规则恢复两字段，并压缩标题/分类/标签区域与操作按钮，使更新时间不再被隐藏或被粘性操作区覆盖。
- 状态栏显示 MM-DD HH:mm，完整时间戳仍保留在 tooltip 与 HTML dateTime 属性。
- 本轮仅前端展示层修改。未执行真实浏览器人工验收；需在列表展开且窗口较窄的桌面视口确认所有状态栏元素同时可见。


## Stage 38 — 编辑状态栏整体布局调整

- JSX 分组调整为 context（标题/文件夹）、标签、更新时间/版本、同步状态与操作四个区域，DOM 顺序直接对应视觉阅读顺序。
- 中间标签组采用内容宽度，日期使用固定内容宽度，右侧操作组推至最右并以单线分隔；移除粘性渐变背景造成的遮挡感。
- 列表展开时通过容器查询压缩各区宽度与操作按钮；窄到无法同时容纳时保留状态栏自身横向滚动，不让内部字段被容器裁掉。
- 不涉及后端、数据库或权限调整。真实浏览器人工验收仍未执行。


## Stage 39 — 编辑状态栏分隔符细化

- 五个信息边界统一使用低对比度 1px 竖线：标题/文件夹、文件夹/标签、标签/时间、时间/同步、同步/操作。
- 操作图标内部保持无分隔线；同步与操作之间的既有组边框移除，避免重复竖线。
- 分隔线在窄编辑区降低高度并统一左右间距；无后端变更。


## Stage 40 — 状态栏四组式布局

- 单行状态栏归并为标题/文件夹、标签、时间/版本/同步、操作四个区域。
- 四个区域之间严格保留三条低对比度竖线；移除组内多余分隔线，避免碎片化。
- 日期、版本与同步状态合并至同一元信息组；操作按钮形成无内部边线的连续控件组。
- 窄列压缩各组宽度，超窄时启用状态栏横向滚动；未修改后端。


## Stage 41 — 可记忆的状态栏拖动布局

- 状态栏四组改为 CSS Grid 比例轨道，三个分隔柄分别重新分配相邻轨道 fr 权重；拖动完成后以用户 ID 为命名空间写入 localStorage。
- 通过指针捕获支持鼠标与触摸，键盘方向键支持 8px 微调（Shift+方向键 24px），Home/双击还原默认；每组轨道设置最小宽度，防止内容组被拖至不可用。
- 标题编辑框分配独立最小宽度，避免文件夹控件挤占标题输入区域；窄列缩小阈值并允许状态栏自身横向滚动。
- 新增 statusbarLayout 纯函数单元测试；偏好仅在本机浏览器保存，不写入数据库或云端。


## Stage 42 — 状态栏标签滚动与信息层级

- 标签展开时按编辑列宽度提高标签组网格轨道下限，并将 chip 容器改为独立横向滚动区；计数/收起按钮与新增标签输入框仍固定显示。
- 标题采用更醒目的字号和字重，其他状态栏信息适度提高字号、字重和颜色对比度；在 900px / 620px 容器断点下分别适配。
- 删除版本号展示；时间与同步状态之间增加分隔符，元信息整体靠右，减少同步状态之后的视觉留白。
- 纯前端展示和布局约束修改；不涉及 Supabase、schema、RLS、Storage 或用户笔记数据。真实浏览器交互验收仍需执行。


## Stage 43 — 页面标题区域紧凑化

- 页面标题区收敛为一行，保留当前筛选/文件夹名称与新建笔记入口，移除英文 eyebrow 与说明段落。
- 桌面端高度约 48px，移动端约 44px，极窄屏约 42px；长标题单行省略，按钮保持固定宽度。
- 仅修改 KnowledgeWorkspace 标题 JSX 与 workspace-layout CSS；顶部导航、笔记列表标题栏、编辑器状态栏和格式工具栏均不在本阶段改动范围。
- 无 Supabase、数据库 schema、RLS、Storage 或笔记数据变更。


## Stage 44 — 页面标题区移除与新建入口迁移

- 删除 knowledge-heading 页面横幅节点及其专用 Stage 43 样式，工作区不再保留独立页面标题行。
- “新建笔记”入口迁移到 notes-panel 的 panel-heading，与笔记数量、折叠按钮并列；保留 title 和 aria-label。
- 筛选标题仍由 knowledge-topbar 面包屑提供；内容区顶部 padding 收紧，工作区向上扩展。
- 仅改前端组件与 CSS；未改 Supabase、数据库 schema/RLS、Storage 或用户笔记数据。


## Stage 45 — 标题层级与单行格式工具栏视觉调整

- 笔记标题从元信息行独立提升为主标题行；原状态栏仅保留文件夹、标签、更新时间/同步状态和笔记操作。
- 格式工具栏使用浅鼠尾草绿单行承载面、统一图标按钮、细分隔线、hover/active状态；完整保留现有操作，窄列横向滚动。
- 原四组状态栏及三个可交互分隔柄保留；由于标题移出状态栏，首组仅包含文件夹，并通过 v2 用户本地偏好键重新初始化列宽比例。
- 保留 Tiptap 选择/命令、媒体与附件上传、自动保存、冲突处理和离线草稿流程；没有改动 Supabase、数据库、RLS、Storage 或用户笔记数据。


## Stage 46 — 横向滚动工具栏浮层可见性

- 颜色选择面板和段间距菜单采用独立视口浮层，避免父级单行横向滚动工具栏裁切。
- 浮层在点击外部、滚动和窗口缩放时关闭，命令执行与 Tiptap 选区恢复保持不变。
- 纯前端调整，不修改云端数据或后端权限。


## 2026-12-18 — 全量仓库复核与残留清理（二次复核）

### 审计基线与范围

- 仓库：`ljw-1997/zhi_xing`，分支 `main`；本次源码审计基线 commit：`02ce4d88264b7484c7965fd9784e16d6d133c4be`。
- Git tree 共 67 个条目：55 个受版本控制文件、12 个目录。范围覆盖 React/TypeScript 入口、5 个知识库组件、10 个 service 模块、两份 CSS、3 个 Node 测试文件、依赖锁文件、Vite/TypeScript 配置、GitHub Actions、13 个 Supabase migrations、静态 favicon 和 5 份 Markdown 文档。
- 当前 CI Run `50239307944`（对应上述源码审计基线）已完成 success：依赖安装、`npm audit --audit-level=high`、单元测试 15/15、Supabase 前端配置校验、严格 TypeScript + Vite build、Pages artifact upload 与 GitHub Pages Deploy 全部成功。
- `package.json` 与 `package-lock.json` 的根包名、版本、lockfileVersion 和依赖版本清单一致；`tsconfig.app.json` 启用 `strict`、`noUnusedLocals`、`noUnusedParameters` 和 `noFallthroughCasesInSwitch`。
- 逐项核对组件和 service 的 import/调用关系：未发现可确认孤立的业务组件、service、测试文件或静态资源；`public/favicon.svg` 由 `index.html` 引用，测试文件由 `tests/*.test.ts` 脚本加载。没有确认任何可以安全删除的生产依赖。
- 关键源码扫描未发现 `TODO`、`FIXME`、`debugger` 或 `console.log` 残留。`src/App.tsx` 中的 `console.error` 用于报告 Auth session 恢复失败，属于必要错误日志，不作为调试残留。
- 仓库只包含 `.env.example`，没有跟踪提交真实 `.env`、`.env.local`、备份档案或用户知识内容；`.gitignore` 已排除本地环境文件、依赖目录和 build 输出。

### 已确认并清理的残留

- `src/styles.css` 移除 88 组无当前 JSX 引用的旧 UI 规则，涉及 100 个旧选择器分支；文件由 1,340 行 / 72,560 bytes 降至 1,276 行 / 64,893 bytes。
- `src/modules/knowledge/workspace-layout.css` 移除 50 组无当前 JSX 引用的旧布局规则，涉及 51 个旧选择器分支；文件由 4,328 行 / 96,724 bytes 降至 4,140 行 / 92,006 bytes。
- 合计移除 138 个 CSS 规则块、151 个旧选择器分支，源码减少 12,385 bytes。清理对象包括旧页面标题、旧属性面板、旧状态栏分组/版本控件、旧 tag editor、旧编辑器外框/底部工具栏、旧笔记摘要行与旧提示横幅等。
- 清理以“当前 JSX/TSX 无引用”为准，不以选择器重复次数为准。没有机械合并仍被响应式断点、容器查询、sticky 层级或移动端规则使用的覆盖。
- 保留 13 个 Supabase migration 文件及其历史顺序；本轮没有 SQL、schema、RLS、Storage policy 或云端用户数据变更。

### 当前功能基线澄清

- 大屏编辑功能当前存在，形式为应用内 CSS 弹窗/视口覆盖层；不是浏览器原生 Fullscreen API。桌面端显示居中的编辑弹窗，手机端铺满可用视口。
- 笔记列表折叠或展开时进入大屏编辑，弹窗采用同一正文宽度和边距规则。
- 放大编辑时，标题栏、笔记属性栏和格式工具栏从弹窗顶端连续铺开并吸附；正文与附件区域保留独立留白，正文在编辑器滚动容器内滚动。
- 「全部笔记」「我的收藏」「归档笔记」在底层集合实际为空时隐藏右侧导航/打开列表控件；仅搜索无结果不会被误认为整个集合为空。

### 未完成验收与边界

- CI 通过不等于浏览器视觉/E2E 通过。桌面端列表展开/折叠进入弹窗、长文滚动时三层顶栏吸附、窄视口状态栏、手机全屏、附件上传/删除、ZIP 恢复、离线同步和多设备冲突仍需真实浏览器回归。
- 本次通过 GitHub 远端 main 的受跟踪文件完成审查；GitHub tree 无法看到开发者本机未提交/未跟踪文件，也无法代表 Supabase Dashboard 当前运行配置。数据库实时状态应另行对照 migration history 与权限查询。
- `workspace-layout.css` 清理后仍保留不少重复选择器与阶段注释；这些规则具有级联和断点依赖。在没有桌面/移动端视觉基线的情况下，不继续做机械 CSS 合并。

### 本轮处理原则

清理已确认过期的 CSS 规则并同步项目文档；不删除有用途的源码模块、测试、静态资源或数据库迁移，不重写已应用 migration，不把 CI 成功描述为端到端验收完成。


## 2026-12-18 — 数据与备份窗口一屏布局调整

- 桌面端将数据管理窗口重组为双栏：左侧备份与恢复，右侧数据库/附件用量；危险重置操作与底部链接/完成按钮单独成行。
- 标题与关闭按钮作为独立头部，不随主体内容移动；主体使用固定可用高度的 CSS grid，不设置主体/遮罩层纵向滚动。
- 窄屏下使用双操作卡片 + 用量摘要的紧凑排布，并对矮视口压缩卡片、说明与间距；保留恢复校验结果、二次确认和上传进度。
- 说明文案收敛，但保留重要的数据范围、SHA-256 校验、覆盖恢复语义、用量估算来源、配额参考及提醒阈值。
- 变更限定于 `DataManagementDialog.tsx` 和 `src/styles.css`，无数据库/Storage/备份格式/用户数据变更。
- 仍需真实浏览器对桌面、平板、窄屏手机、短视口、备份校验成功和恢复上传进度状态做视觉回归；CI 通过不能替代该项验收。


## 2026-12-18 — 数据与备份面板留白收紧

- 将数据管理弹窗从固定高度改为内容驱动高度，仍受视口最大高度约束。
- 双栏区域按实际内容自然收缩；左侧备份/恢复卡片不再让恢复区占满剩余高度，右侧空间用量卡片也不再强制拉伸。
- 保留桌面双栏、移动端紧凑布局及短视口的间距收紧，不新增常态滚动条。
- 仅追加前端 CSS 覆盖规则；无 JSX 业务逻辑、备份格式、Supabase、数据库、Storage 或个人数据改动。
- 标准布局已完成源码/级联检查；不同屏幕高度以及恢复校验/恢复进度状态仍需真实浏览器视觉回归。


## 2026-12-18 — 全量工程复审与残余代码清理（三次复核）

### 审计基线与覆盖范围

- 以回退提交 `2093536f5cfcb308f33150d5bdf107e3bab3d492` 为应用代码基线；清理提交只调整两份 CSS，未继续叠加任何产品功能或主题改动。
- 当前 Git tree 为 67 个条目（55 个受跟踪文件、12 个目录）；复核 React/TypeScript 入口、5 个知识库组件、10 个 service 模块、3 个 Node 测试、两份 CSS、Vite/TypeScript 配置、package/lock、GitHub Actions、静态 favicon、文档及 13 个 Supabase migration。
- 从 `src/main.tsx` 及三份测试入口核对 import graph：业务组件、service 和测试均有入口/调用链；`index.html` 引用 favicon，tsconfig/Vite/Pages 配置均有实际构建用途。未发现可确认孤立的业务代码文件、测试文件或静态资源。
- `package.json` 与 lockfile 根依赖版本一致。没有删除依赖：`@tiptap/pm` 虽无业务源码直接 import，但它是当前 `@tiptap/core` / `@tiptap/react` 的 peer dependency，并由 Starter Kit 依赖，不能视为多余包。
- 全部 TypeScript/TSX 和测试文件重新扫描，未发现 `TODO`、`FIXME`、`XXX`、`debugger` 或 `console.log`。Auth session 恢复失败的 `console.error` 是必要错误日志，予以保留。

### 已执行的清理

- `src/styles.css`：删除 78 个无引用规则块、90 个失效选择器分支，文件从 74,167 字符降至 67,074 字符。
- `src/modules/knowledge/workspace-layout.css`：删除 45 个无引用规则块、47 个失效选择器分支，文件从 92,006 字符降至 87,313 字符。
- 合计清除 123 个规则块及 137 个旧选择器分支，减少 11,786 个字符（约 11.8 KB）样式文本。清理内容包括已撤下的旧页面模块、旧笔记属性/摘要行、旧提示横幅、旧编辑器外框/底栏、旧标签编辑器和旧状态栏分组/版本控件等。
- 选择器以当前 JSX/DOM 类名与动态状态类交叉核验；保留 Tiptap/ProseMirror 生成的编辑器类、使用状态变量组合的用量告警/批量选择状态、移动端和短视口布局、sticky 与媒体查询覆盖。没有按重复选择器机械合并 CSS。
- CSS 清理以回退提交为输入重新生成；保留规则的声明块按原文保留，并对最终文件与清理输出逐字比较，确保没有因解析处理丢失有效声明。
- 没有删除任何源码、service、测试、配置、静态资源或 migration；没有更改 SQL、数据库 schema、RLS、Storage、备份格式、用户数据或依赖版本。

### 自动检查与验收边界

- 目标 CI 工作流包含依赖安装与 `npm audit --audit-level=high`、Node 单元测试（15 项）、Supabase 前端配置校验、严格 TypeScript/Vite build、Pages artifact upload 和 GitHub Pages deploy；本轮最终提交的 Actions 结果应以其 head SHA 与 run conclusion 核验。
- 当前源码审查属于远端静态审查；没有执行真实浏览器视觉回归。桌面/平板/窄屏手机、短视口、弹窗恢复校验/上传进度、编辑器顶部吸附和附件上传/下载/删除仍需手工验收。
- 本轮未访问 Supabase Dashboard 查询实时 migration history 或 RLS 状态，也没有执行任何云端数据写入。

### 本轮结论

清理范围限定为有明确证据未被当前 JSX/DOM 使用的旧 CSS。全部业务代码与数据库迁移均保留；后续样式整理应以浏览器视觉基线为前提。


## 2026-12-18 — 全量工程复审与残余清理（第四次复核）

### 审计基线与源码结论

- 以 main commit 5f3ea4e6d752610db8d6096bee18e6ac3b68ee2b 为审计基线；Git tree 67 个条目（55 个文件、12 个目录），覆盖应用入口、5 个知识库组件、10 个 service、3 个 Node 测试、两份 CSS、依赖锁文件、Vite/TypeScript 配置、GitHub Actions、Dependabot、favicon、文档与 13 份 Supabase migrations。
- 从 src/main.tsx 开始核对本地 import 关系，所有应用源码均可沿入口或业务调用链到达；测试文件由 npm test 的 tests/*.test.ts 脚本加载。未发现可以确认孤立的业务组件、service、测试或静态资源，因此没有删除源码文件。
- package.json 与 package-lock.json 根包依赖和版本逐项一致。没有删除任何依赖；@tiptap/pm 虽无业务文件直接 import，仍作为 Tiptap peer/dependency 保留。严格 TypeScript 的未使用检查保持开启。
- TypeScript/TSX 与测试中未发现 TODO、FIXME、XXX、HACK、debugger 或调试用 console.log/debug/info。Auth session 恢复失败的 console.error 是必要错误日志，予以保留。
- 未发现应清理的真实环境文件、构建产物或用户数据文件；远端 Git tree 仅能审计已跟踪文件，不代表开发者本机未提交文件。

### 已执行的残余清理

- src/styles.css 删除 2 个已失效规则块及 2 个选择器分支，减少 210 个字符（67,074 → 66,864）。
- src/modules/knowledge/workspace-layout.css 删除 291 个已失效规则块、321 个过期选择器分支，并清除 14 个已变为空的 media/container at-rule；额外清理 7 个仍引用旧 DOM 层级的标题列表按钮选择器分支。文件从 115,523 字符 / 5,018 行降至 75,918 字符 / 3,388 行，减少 39,605 个字符。
- 两份 CSS 合计减少 39,815 个字符（约 39.8 KB）。对象包括旧顶部状态栏/分组、已撤下的手机 note-info 控件、已移除的三点菜单、旧文件夹箭头/选择器、旧状态列表及标题按钮旧祖先选择器。混合 selector 组仅删除过期分支，保留仍被当前页脚、属性区、编辑器和工具栏使用的分支。
- 清理后重新扫描，前述过期 CSS class/selector 无残留；保留仍被 Tiptap/ProseMirror 动态 DOM 使用的规则、当前工具栏、附件、页脚状态与响应式/容器查询样式。
- 没有删除源码、service、测试、生产依赖、配置、静态资源或 Supabase migration；没有对 SQL、schema、RLS、Storage、备份格式或用户数据执行写操作。

### 生产 Supabase 只读核对

- 项目 nmaljzkxfaqnmwkdhscg 为 ACTIVE_HEALTHY，PostgreSQL 17.12。生产 migration history 与仓库中 13 份 migration 的版本/名称完全一致；未发现迁移漂移。
- public.profiles、public.knowledge_folders、public.knowledge_documents 均启用 RLS，按 auth.uid() 限定本人行；knowledge tables 的 UPDATE policy 同时具有 USING 与 WITH CHECK。anon 对三张业务表均无 CRUD 权限；storage.buckets 与 storage.objects 也启用 RLS。
- Supabase advisor 发现一张不在仓库 migration 中的 public.keepalive 表：RLS disabled（critical），当前行数为 0，且只读权限查询显示 anon / authenticated 当前均无 SELECT/INSERT/UPDATE/DELETE 权限。它还对应一个仓库外的 public.cleanup_keepalive() 函数，函数不是 SECURITY DEFINER、客户端角色没有 EXECUTE 权限，但 search_path 未固定；两者用途与建立来源尚未由工程文档确认。
- 不在本轮擅自启用 RLS、添加策略、修改函数或删除 keepalive 对象。供项目所有者评估的最小 RLS 开关语句为：
  ALTER TABLE public.keepalive ENABLE ROW LEVEL SECURITY;
  执行前应先确认保活表是否需要任何客户端读写及其业务来源；若仅供服务端使用，应继续保持客户端无授权并由受控服务端角色操作。
- Advisor 另报告 auth_leaked_password_protection disabled（此前已记录为项目所有者接受的 Free 方案选择）；public.cleanup_keepalive() mutable search_path warning；以及 idx_keepalive_pinged_at 与 knowledge_documents_tags_idx 的 idx_scan=0。未据此删除索引：短运行窗口/低访问量的 0 scan 不足以证明索引无用，keepalive 也属于未纳入仓库的外部对象。

### 验证边界与待办

- 审计基线提交 5f3ea4e6d752610db8d6096bee18e6ac3b68ee2b 对应 Actions Run 50262670931 已成功完成 audit、unit tests、Supabase 前端配置校验、TypeScript/Vite build、Pages artifact upload 与 deploy。实际清理提交 29d400a2a8ce356323ba97de13480811acde244e 对应 Run 50264383169 也已全部成功：npm audit、单元测试、Supabase 前端配置校验、TypeScript/Vite build、Pages artifact upload 和 GitHub Pages deploy。该 run 的 build 与 deploy job 均为 success。
- 本轮生产 Supabase 检查只读；没有改 migration、schema、RLS、Storage policy、数据库函数、表或用户数据。真实浏览器桌面/移动端视觉回归、附件生命周期、ZIP 恢复、离线及多设备冲突仍需人工验收；CI 不能替代 E2E。
- 需项目所有者处理：确认 public.keepalive 与 public.cleanup_keepalive() 的来源/用途，并决定 RLS、权限策略和函数 search_path 的后续整改；本审计未代为执行。

### 本轮结论

没有安全证据支持删除独立源码文件、service、测试、依赖或数据库迁移。清理仅针对当前 DOM 已不再使用或与 DOM 层级不匹配的旧 CSS；生产数据库仅做只读审查，发现的外部 keepalive 安全项已明确记录并保留给项目所有者决策。


## 2026-12-20 — Production privilege hardening and private Realtime

### Changes applied

- Applied migration `20261220105517_tighten_table_privileges_and_private_realtime` to production.
- Removed browser-role table-level `TRUNCATE`, `REFERENCES`, `TRIGGER` and `MAINTAIN` privileges on `profiles`, `knowledge_folders` and `knowledge_documents`; required CRUD grants are unchanged. `daily_records` already had only CRUD.
- Added a private per-user Broadcast path for document, folder and daily-record INSERT/UPDATE/DELETE events. Topic authorization is tied to `auth.uid()`.
- Trigger function is SECURITY DEFINER, isolated in unexposed `app_private`, uses `search_path = pg_catalog, realtime`, and is not directly executable by API roles. It emits metadata only.
- The frontend no longer relies on Postgres Changes DELETE filtering. Daily-record broadcasts trigger version-aware refresh; pending local drafts are retained and surfaced as conflicts.

### Verification

- Production SQL confirms required authenticated CRUD grants remain and excess privileges are absent.
- Production SQL confirms RLS remains enabled on all four business tables, private Broadcast policy exists, and exactly three user-owned table triggers exist.
- Production SQL confirms trigger function isolation and that anon/authenticated cannot use its schema or execute it.
- `supabase/tests/business_security_and_realtime.sql` ran successfully against production with no row mutations.
- A full two-browser/device end-to-end verification remains outstanding. The test SQL validates database configuration, not actual WebSocket delivery or visual UI behavior.

## 2026-12-21 — Windows 便携桌面版设计审查

### 范围与结论

启动 Tauri 2.13.1 Windows x64 外壳，复用现有 React/Vite 应用和 Supabase 客户端。此变更新增桌面运行时和独立 Windows 构建工作流，不迁移或改写现有 Web 运行路径。桌面与浏览器分别保存 session、IndexedDB 草稿和缓存；仅已同步到 Supabase 的记录与附件共享。

### 安全控制

- Tauri `withGlobalTauri=true` 仅为 Core `invoke` 暴露桥接；已注册 `tauri-plugin-dialog`，没有注册 FS / Shell 插件，也没有添加文件系统 capability。前端只调用白名单中的四个备份命令。
- 通用配置保留默认系统数据目录；只有 portable build overlay 将数据目录定向到 EXE 同级 `./app-data` 专用子目录。没有把 `./` 或程序根目录授权给 WebView。
- CSP 明确列出当前 Supabase HTTPS / Storage TUS / Realtime WSS 域名及 Vite 本机开发来源。桌面真实请求是否完整匹配仍待运行验证。
- 构建只使用 VITE Supabase URL 与 Publishable Key；禁止使用 Secret / service_role Key。
- 不创建 Supabase 项目，不修改生产 Auth / RLS / Storage / schema / 数据。
- 不购买证书或签名服务；未签名构建可能触发 Windows SmartScreen，checksum 仅验证文件完整性，不证明发行者身份。

### 风险与未完成项

- Tauri 依赖系统 WebView2 Evergreen Runtime，不是内含 WebView 的完全自包含 EXE；Windows 10 22H2 是首轮实测基线。
- WebView origin 不同于 pages.dev，Auth 持久化数据隔离是预期行为；Supabase CORS、Realtime 和 TUS 联通性仍需验证。
- Windows build 的 Rust/Tauri 依赖编译成功。资源编译器先后暴露缺少 `icon.ico` 和 PNG-compressed ICO 的 RC2176 兼容问题；当前已改为 16/32/48px、4-bit palette 的经典 BITMAPINFOHEADER DIB 图标，并增加 DIB 头、位深、尺寸与数据边界测试，等待下一轮 runner 验证。Cargo.lock 仍未生成并提交，正式可重复发布前必须锁定 Rust 传递依赖。
- 桌面 ZIP 导出使用 Rust 原生保存对话框，前端仅传输不透明 transfer ID 和最多 512 KiB 原始数据块的 Base64。Rust 只对用户明确选择的目标路径写入：先创建同目录临时文件，分块写入并 `sync_all` 后调用 `NamedTempFile::persist` 替换目标。没有暴露任意路径读写命令。恢复仍通过 HTML file input 获取浏览器 `File`，复用现有 ZIP 校验/恢复引擎。
- GitHub Actions 构建成功不能代替 Windows 10 实机测试；还需验证中文/空格路径、磁盘移动、会话恢复、文件系统权限和 WebView2 缺失提示。
- Windows workflow 的 PR artifact 为短期测试用途，目前未创建正式 GitHub Release。

本轮只增加桌面代码、构建配置、测试 workflow 与文档；未执行生产数据库或用户数据操作。后续每个桌面能力都应先通过独立测试再启用，不得为消除 CORS 错误而放宽生产 RLS / Storage 权限。


## 2026-12-21 — Windows portable native backup export review

- 第二阶段在独立分支增加 Rust `tauri-plugin-dialog`、`tempfile` 与 `base64`；Rust MSRV 提升到 1.94。桌面窗口通过 Core `invoke` 调用四个白名单命令。
- 不使用 Tauri FS 插件、不授予通用目录 scope、不提供任意路径参数，也不接受前端提供的目标文件路径。目标路径只能由用户在原生保存对话框中选择。
- 备份流复用现有 `BackupArchiveSink`，以 512 KiB 批次传输。Rust 在目标目录创建临时文件，写入后同步文件，再调用 tempfile persist；写入失败/取消通过 abort 删除未完成临时文件。进程被强制终止时仍可能留下临时文件，真实 Windows 覆盖语义需设备测试。
- 浏览器分支的 `showSaveFilePicker` 与下载回退未改变；恢复分支仍由 file input 产生 `File` 并走现有 ZIP 安全校验。
- PR CI 待验证；Windows 10 实机、Supabase desktop origin 网络和登录仍未验收。无 Supabase / 数据库 / RLS / Storage / 用户数据操作。


## 2026-12-21 — Windows portable residual review

- Confirmed the current desktop backup adapter exports (`isTauriDesktop`, `chooseDesktopBackupFile`, `createDesktopBackupSink`) are consumed by `DataManagementDialog.tsx` and guarded by `tests/desktopPackaging.test.ts`; the Rust backup commands are all registered in the Tauri invoke handler. No orphan desktop service or dependency was identified from the available call sites, so no speculative module/dependency deletion was made.
- Found and corrected a workflow path-filter gap: `docs/windows-portable/README.txt` is copied into each portable ZIP, but its directory was not a Windows workflow trigger. Added `docs/windows-portable/**` to PR and main push filters and `tests/**` to main push filters.
- Removed a duplicated Supabase sentence from the root README and normalized adjacent blank-line residue in the desktop backup bridge / Rust tests.
- PR #45's cross-device note reconciliation is included in main commit `4c26c623aa060deeb43cab65b35bb031046ee91b`. The post-merge Pages and Windows Actions are green, but a real Windows device + browser two-way edit test remains mandatory before declaring the sync defect fully accepted.
- No Supabase project, Auth settings, database schema/migrations, RLS, Storage/Realtime policies or user data were changed in this review.


## 2026-12-22 — 当前 main 复审补充（PR #47–#51）

### 审查基线与发布状态

- 当前 main：`0aa9baf0325c0438e5da27c0008f589d09903807`；仓库仍为公开仓库。PR #52 为本次文档校准 PR，开放等待 CI/合并。
- PR #48 修复链接、行间距、正文图片控件和保守的 Storage 孤儿对象清理；PR #50 分离正文图片与普通附件列表；PR #51 将工具栏“插入附件”改为独立普通附件上传。PR #49 将 Cloudflare Pages 设为唯一网页生产托管。
- Cloudflare production deployment `58d6a838-c627-4add-9014-263011538c7c` 已成功部署当前 main；Web CI run `50946063389`、Windows portable run `50946063329` 均成功。
- Windows artifact `17500555920` 为短期开发产物，不是正式 GitHub Release。
- PR #48–#51 没有新增数据库 migration 或修改 Supabase 生产 Auth、RLS、Storage policy、Realtime policy 与用户数据。

### 架构与质量复核

1. **附件语义已分离。** 工具栏图片插入创建正文图片节点，存放于当前笔记的 `embedded-media/` 路径；工具栏普通附件上传到笔记根附件目录，展示在 AttachmentsPanel，不写入正文 JSONB，也不触发正文保存。底部列表过滤内嵌图片；清理必须基于可验证的元数据/路径，不能推测删除未知对象。
2. **Cloudflare 是唯一网页生产托管。** Cloudflare Pages 生产分支为 `main`，Vite base 为 `/`，PR preview 关闭。GitHub Actions Web CI 只做质量门禁，Windows workflow 独立构建 Tauri 便携包。
3. **当前 Realtime 使用 private Broadcast。** 前端订阅按用户授权的 `user:<user_id>` 私有主题；数据库触发器只发送表名、操作、记录 ID、版本及必要日期等元数据，不发送笔记/日记正文。触发器函数位于未暴露的 `app_private` schema，固定 search_path；`realtime.messages` SELECT policy 校验用户主题。历史 publication 保留兼容，但不是当前前端主要订阅通道。
4. **列表读取已分页。** `knowledge.ts` 中笔记列表查询使用 range 分页；预览文本只取当前显示列表页；全文搜索使用独立分页读取。旧报告 A-08“列表一次性加载全部记录”已不再准确，应视为已缓解；后续根据数据规模评估服务端过滤、索引和查询成本。
5. **自动化覆盖已增加但不是完整 E2E。** 当前有 23 个 `tests/*.test.ts` Node 测试文件；Web CI 另执行 Chromium/Playwright smoke 与 axe accessibility regression。它们不等于真实账号全流程、真实 Storage 媒体生命周期、离线恢复、跨设备并发编辑或 ZIP 恢复已完成端到端验收。
6. **Windows 便携包 CI 已覆盖构建与封装。** CI 验证 Cargo lock、Tauri EXE、桌面 Origin 对 Supabase Auth/REST/Storage/TUS/Realtime 的网络预检、Rust 临时文件替换、版本化 ZIP、manifest、SHA-256 和 artifact 上传；这些不能代替 Windows 10/11 真机验收。

### 风险台账更新

- **A-06（PostgreSQL / Storage 恢复非原子）仍存在。** 数据库事务与 Storage 暂存/移动/删除属于不同服务。当前流程通过先暂存、数据库提交后移动/清理、失败保留副本并显示警告降低风险；仍需真实恢复与中途失败演练。
- **A-07（完整浏览器/多设备 E2E 不足）部分缓解但未关闭。** 已有 Playwright smoke/无障碍检查和同步状态 Node tests；真实登录、Storage、离线、并发和跨端验收仍缺。
- **A-08（全量列表加载）已由分页读取改善。** 列表/预览分段读取，全文搜索分页化；仍需观察实际数据规模下的查询成本。
- **Windows 桌面风险仍未关闭。** 真实 Windows 10 22H2 / Windows 11 设备验收未完成；当前 0.1.0 仅是未签名 development artifact，无安装器、自动更新或内置 WebView2 runtime。
- **移动端风险仍未关闭。** Playwright 视口回归不等同于 iOS Safari / Android Chrome 触控、软键盘、安全区和旋转实测。
- **生产数据库复核边界。** 本次检查了仓库 migration、SQL 回归脚本及最近的生产审计记录，但没有重新执行 production SQL 权限查询；最近一次有记录的 least-privilege / private Realtime 生产复核为 2026-12-20。
- **本机草稿保护边界。** IndexedDB 草稿只存在于各浏览器/WebView 本机配置，不跨设备同步且未由应用加密；清除站点数据或误删便携 `app-data` 可能造成未同步草稿丢失。

### 本次复审结论

工程已具备较完整的个人知识管理能力和独立的网页/桌面构建链路；近期附件语义、图片列表污染、链接打开、行间距和托管职责问题已有对应修复。当前处于**功能完成度较高、发布链路稳定、真实终端验收与恢复可靠性仍需收尾**阶段。原报告的 6.5/10 是 2026-12-18 的历史主观评估，本次不重新打分，也不把 CI 成功等同于生产端到端质量认证。

