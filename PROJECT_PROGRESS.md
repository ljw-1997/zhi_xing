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
- [x] GitHub Pages 发布源配置为 GitHub Actions。
- [x] 配置 VITE_SUPABASE_URL 与 VITE_SUPABASE_PUBLISHABLE_KEY；Run #6 构建日志确认变量注入成功。
- [x] 创建个人 Supabase Auth 用户并关闭公开注册（由项目所有者完成）。
- [x] 修复 TypeScript TS6133：移除 App.tsx 未使用的 Layers3 import。
- [x] GitHub Actions Run #6（49944164160）：TypeScript、Vite build、Pages artifact upload、Deploy 均成功。
- [x] GitHub Actions Run #7（49944168643）：Supabase 配置校验、TypeScript、Vite build、Pages artifact upload 均成功；部署任务已进入等待队列/执行调度。
- [ ] 在真实浏览器中完成个人账号登录验收。
- [ ] 生成并提交 package-lock.json，之后将 CI 安装命令从 npm install 改为 npm ci。

### CI 故障记录

- 原失败原因：src/App.tsx 导入但未使用 Layers3，严格 TypeScript 检查报 TS6133。
- 修复：删除未使用 import。
- 次要诊断：早期 Run #5 日志中的 Supabase 环境变量为空；项目所有者随后已配置。Run #6 日志确认 URL 和 Publishable Key 已注入。最新 deploy.yml 兼容 repository Variables 或 Secrets，并在构建前验证变量存在及 key 类型。
- 当前 CI 依赖 npm install，直到锁文件提交后才切换 npm ci。

说明：本地执行环境无法访问 npm registry，因此没有声称在此环境完成 npm 本地构建。GitHub Actions 已成功完成生产构建及一次 Pages 正式部署。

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