# 项目实施进度

最后更新：2026-12-17（Asia/Singapore）

## 已确认决策

- [x] 纯个人单用户模式。
- [x] 公开仓库 ljw-1997/zhi_xing。
- [x] Supabase 项目 zhi_xing（nmaljzkxfaqnmwkdhscg）。
- [x] GitHub Pages；不使用 Cloudflare。
- [x] React + TypeScript + Vite。
- [x] Supabase Auth + RLS；前端只使用 Publishable Key。

## 第一阶段：基础工程与云端接入

- [x] 核对仓库归属、公开状态、main 分支和空仓库状态。
- [x] 核对 Supabase 状态 ACTIVE_HEALTHY，PostgreSQL 17，区域 eu-west-1。
- [x] 确认原先没有 public 业务表和项目迁移记录。
- [x] 建立 React + TypeScript + Vite 工程。
- [x] 配置 Pages 路径 /zhi_xing/。
- [x] 建立 Actions 构建/发布工作流。
- [x] 建立登录页、工作台占位和环境配置提示。
- [x] 应用基础迁移：profiles 表启用 RLS；创建 private knowledge-attachments 桶；对象策略按用户 UUID 目录隔离。
- [x] 核验 migration 记录、profiles 的 RLS；Supabase Issues 检查无 findings。
- [ ] GitHub Settings → Pages 将发布源设为 GitHub Actions。
- [ ] GitHub Actions Variables 设置 VITE_SUPABASE_URL 与 VITE_SUPABASE_PUBLISHABLE_KEY。
- [ ] Supabase Auth 创建唯一拥有者账号并关闭公开注册。
- [ ] Actions 构建成功并完成线上登录验收。
- [ ] 在可联网开发环境生成 package-lock.json 并提交，之后 CI 改为 npm ci。

说明：当前执行环境无法连接 npm registry，因此没有声称本地 npm build 已通过。必须检查仓库 Actions 工作流结果才算完成部署验收。

## 第二阶段：知识库

- [ ] 知识库表、索引和 RLS。
- [ ] Tiptap 富文本编辑器。
- [ ] 文章、文件夹、标签、收藏和搜索。
- [ ] 自动保存、状态提示和版本冲突保护。
- [ ] Realtime 更新与 IndexedDB 草稿恢复。

## 第三阶段：数据安全和空间管理

- [ ] 完整 ZIP 备份（数据库记录和附件二进制）。
- [ ] manifest、SHA-256 校验和恢复预览。
- [ ] 合并/覆盖恢复和失败保护。
- [ ] 个人数据重置与二次确认。
- [ ] Storage / Database 用量统计和阈值提醒。

## 第四阶段：体验与质量

- [ ] 优化 PC / 手机编辑体验。
- [ ] 页面、面板、列表和弹窗动效。
- [ ] 减少动态效果和键盘可访问性。
- [ ] 弱网、离线、冲突、恢复演练和 RLS 测试。

## 交接原则

架构变化同步更新 PROJECT_OVERVIEW.md；完成/阻塞时更新本文件；所有数据库变更通过 migration；禁止提交个人数据、Secret Key、Service Role Key 和数据库密码。