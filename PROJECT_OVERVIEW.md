# 知行项目设计总览

- 项目：知行（zhi_xing），单用户个人知识与信息管理网站
- 基线日期：2026-12-17
- GitHub：ljw-1997/zhi_xing（公开仓库，main）
- Supabase：zhi_xing；Project Ref nmaljzkxfaqnmwkdhscg；区域 eu-west-1
- 网站地址：https://ljw-1997.github.io/zhi_xing/
- 约束：不使用 Cloudflare；优先免费工具；PC 和手机浏览器共用同一云端数据。

## 1. 产品目标

建立个人长期使用的数字工作空间。首个模块是知识库；后续可扩展任务、日记、文件和项目管理。网站只提供个人登录，不公开注册。

## 2. 总体架构

PC / 手机浏览器
→ HTTPS
GitHub Pages（React + TypeScript + Vite 静态站点）
→ Supabase JS SDK + Publishable Key + 用户 JWT
Supabase 项目 zhi_xing（eu-west-1）
- Auth：身份认证与会话刷新
- PostgreSQL：个人资料、知识文档、文件夹、标签和设置
- Realtime：后续推送数据库变更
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
| 同步 | Supabase Realtime | 当前为手动云端读写；Realtime 后续接入 |
| 富文本 | Tiptap OSS | 数据库已采用 ProseMirror/Tiptap 兼容 JSONB；富文本编辑器后续接入 |
| 动效 | CSS | 轻量过渡并尊重 prefers-reduced-motion |
| 托管 | GitHub Pages + Actions | main 推送后自动构建发布 |
| 本地缓存 | IndexedDB（后续） | 离线草稿，不作为唯一副本 |
| 备份 | 浏览器端 ZIP（后续） | JSON、附件二进制、manifest、SHA-256 |

不引入 Cloudflare、付费主机、自建 API 服务器。浏览器端不得存放服务端私钥。

## 4. 身份与安全

虽然产品只有一个用户，仍用 Supabase Auth 建立身份，使用 auth.uid() 做数据库授权。创建唯一拥有者账号后关闭公开注册。

1. 浏览器只用 Publishable Key；绝不把 Secret Key、Service Role Key 或数据库密码放入 VITE_ 变量。
2. 每张业务表启用 RLS，策略绑定 auth.uid()。
3. 附件桶必须 private；对象路径为 <auth.uid()>/<文件名>。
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

当前编辑界面为纯文本编辑器，内容序列化为 Tiptap/ProseMirror 兼容的段落 JSONB。它不是完整 Tiptap 富文本编辑器；后续接入 Tiptap 时应继续使用 content_json，不要把 HTML 设为唯一数据源。

## 6. 跨设备同步与冲突处理

当前知识库已能从 Supabase 读取，并通过显式保存写回云端。保存时使用 id + user_id + version 条件更新；如果版本不匹配，视为并发修改，重新载入云端版本并提示用户核对，而不是静默覆盖。数据库触发器负责递增版本号和更新时间。

下一步接入自动保存（防抖）、Supabase Realtime 数据变更通知和 IndexedDB 离线草稿。Realtime 应作为刷新通知，仍通过 RLS 可见范围重新读取；首版不做多人协同光标或 CRDT。

## 7. 备份与恢复

完整 ZIP 必须包含 manifest（格式版本、时间、文件清单、大小和 SHA-256）、数据库 JSON、Storage 附件二进制。恢复前校验格式、路径、版本、校验值和大小，并显示预览；区分合并和覆盖。数据库记录与附件必须一起恢复。缺少附件二进制不算完整备份。

## 8. 容量监控

Storage 按分页对象元数据统计文件数和字节总量，并与平台 Usage 核对。Database 使用 Supabase Usage/数据库统计，不能把前端估算当作精确值。建议 70% / 85% / 95% 阈值提醒。

## 9. 免费套餐边界

按 Supabase Free + GitHub Free 设计。额度和暂停规则可能变化，实施时应重查官方说明。Supabase Free 可能因低活动暂停，不能承诺 24/7 可用，需定期 ZIP 备份。

## 10. 质量门槛

严格 TypeScript；提交前跑 npm run typecheck 和 npm run build。每次数据库迁移后核验表、索引、GRANT、RLS 和 Storage policies。业务查询需有加载、空和错误状态。移动端覆盖 360px；动效响应 prefers-reduced-motion。
