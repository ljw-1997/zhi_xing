# 知行（zhi_xing）

个人知识与信息管理网站。前端使用 GitHub Pages，身份认证、数据库和文件存储由 Supabase 提供；不使用 Cloudflare，不自建服务器。

当前阶段为第一阶段基础工程与认证接入。知识库编辑、实时同步、完整备份恢复和空间监控将在后续阶段实现。

## 技术栈

- React + TypeScript + Vite：浏览器端应用。
- Supabase Auth：个人登录。
- Supabase PostgreSQL：个人资料和业务数据。
- Supabase Storage：私有附件桶。
- Supabase Realtime：后续推送多设备数据变更。
- GitHub Actions + GitHub Pages：自动构建发布。

## 本地开发

需要 Node.js 22。

1. 执行 npm install。
2. 复制 .env.example 为 .env.local，填写 Supabase URL 和 Publishable Key。
3. 执行 npm run dev。

质量检查：npm run typecheck；生产构建：npm run build。首次 npm install 会生成 package-lock.json，请提交该文件；之后 CI 可改用 npm ci。

## 首次配置

1. Supabase Authentication → Users 中创建唯一个人账号。
2. 创建账号后，在 Auth 设置中关闭公开注册。
3. GitHub Settings → Pages → Source 选择 GitHub Actions。
4. GitHub Settings → Secrets and variables → Actions → Variables 添加 VITE_SUPABASE_URL 和 VITE_SUPABASE_PUBLISHABLE_KEY。
5. 推送 main 分支，Actions 构建并发布 dist。

预期站点：https://ljw-1997.github.io/zhi_xing/

未设置 Actions Variables 时网站仍可构建，但会显示云端配置提示。

## 工程交接文档

- PROJECT_OVERVIEW.md：设计总览、架构边界、数据模型和关键决策。
- PROJECT_PROGRESS.md：实施进度、待办和验收记录。
- HANDOFF.md：开发环境、发布与安全交接指南。
- supabase/migrations：数据库迁移 SQL。

## 安全

这是公开仓库。前端代码、项目 URL 和 Publishable Key 均可能被查看；个人数据必须由 Supabase RLS 保护。不得提交 Secret Key、Service Role Key、数据库密码、个人备份或私密知识库内容。