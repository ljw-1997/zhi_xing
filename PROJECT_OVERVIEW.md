# 知行项目设计总览

- 项目：知行（zhi_xing），单用户个人知识与信息管理网站
- 基线日期：2026-12-17
- GitHub：ljw-1997/zhi_xing（公开仓库，main）
- Supabase：zhi_xing；Project Ref nmaljzkxfaqnmwkdhscg；区域 eu-west-1
- 预期地址：https://ljw-1997.github.io/zhi_xing/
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
- Realtime：推送数据库变更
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
| 同步 | Supabase Realtime | 事件通知后重新读取 RLS 可见数据 |
| 富文本 | Tiptap OSS（后续） | 使用 JSONB 保存文档结构 |
| 动效 | CSS，必要时 Motion | 轻量过渡并尊重 prefers-reduced-motion |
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

## 5. 知识库模型方向

知识模块阶段再落库，所有 schema 变更通过 migration：
- profiles：个人资料（第一阶段已建立）。
- knowledge_folders：支持 parent_id 的层级目录。
- knowledge_documents：title、Tiptap JSONB content、摘要、收藏/归档状态、更新时间和版本。
- knowledge_tags 与 knowledge_document_tags：标签及文章多对多关系。
- app_settings：个人界面设置。

文档至少考虑 id、owner_id、folder_id、title、content_json、created_at、updated_at、version、deleted_at。正文使用 Tiptap JSONB；HTML 不是唯一真源。

## 6. 跨设备同步

采用“云端权威数据源 + Realtime 通知 + 客户端重新拉取”。自动保存带版本号或 updated_at 比较，检测并发修改，避免静默覆盖。离线草稿放 IndexedDB，网络恢复后冲突检查再提交。首版不做多人协同光标或 CRDT。

## 7. 备份与恢复

完整 ZIP 必须包含 manifest（格式版本、时间、文件清单、大小和 SHA-256）、数据库 JSON、Storage 附件二进制。恢复前校验格式、路径、版本、校验值和大小，并显示预览；区分合并和覆盖。数据库记录与附件必须一起恢复。缺少附件二进制不算完整备份。

## 8. 容量监控

Storage 按分页对象元数据统计文件数和字节总量，并与平台 Usage 核对。Database 使用 Supabase Usage/数据库统计，不能把前端估算当作精确值。建议 70% / 85% / 95% 阈值提醒。

## 9. 免费套餐边界

按 Supabase Free + GitHub Free 设计。额度和暂停规则可能变化，实施时应重查官方说明。Supabase Free 可能因低活动暂停，不能承诺 24/7 可用，需定期 ZIP 备份。

## 10. 质量门槛

严格 TypeScript；提交前跑 npm run typecheck 和 npm run build。每次数据库迁移后核验表、索引、GRANT、RLS 和 Storage policies。业务查询需有加载、空和错误状态。移动端覆盖 360px；动效响应 prefers-reduced-motion。