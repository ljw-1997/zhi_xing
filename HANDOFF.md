# 开发交接指南

开始修改前先阅读 PROJECT_OVERVIEW.md 与 PROJECT_PROGRESS.md。

## 环境

- Node.js 22.x；npm。
- GitHub Pages 项目站点：https://ljw-1997.github.io/zhi_xing/
- GitHub 仓库：ljw-1997/zhi_xing（公开仓库）。
- Supabase Project Ref：nmaljzkxfaqnmwkdhscg。
- Supabase 区域：eu-west-1。

## 本地启动

1. npm install
2. 复制 .env.example 为 .env.local。
3. 设置 VITE_SUPABASE_URL 和 VITE_SUPABASE_PUBLISHABLE_KEY。
4. npm run dev。

检查：npm run typecheck；构建：npm run build；预览：npm run preview。首次安装后应提交 package-lock.json；之后 CI 使用 npm ci。

## 目录约定

- src/App.tsx：会话恢复、登录页和工作台占位。
- src/lib/supabase.ts：浏览器 Supabase 客户端。
- src/styles.css：视觉、响应式和基础动效。
- supabase/migrations：只追加 SQL 迁移。
- .github/workflows/deploy.yml：GitHub Pages 发布。
- PROJECT_OVERVIEW.md：设计和数据模型。
- PROJECT_PROGRESS.md：实施状态和验收。

后续知识库按 src/modules/knowledge/{components,hooks,pages,services,types} 拆分。

## 环境变量

本地 .env.local 与 GitHub Actions Repository Variables：
- VITE_SUPABASE_URL
- VITE_SUPABASE_PUBLISHABLE_KEY

workflow 也支持同名 Repository Secrets 作为 fallback。推荐将 Project URL 和 Publishable Key 放在 Repository Variables。VITE_ 变量会进入浏览器产物，只能放公开 URL 和 Publishable Key。sb_secret_、旧 service_role key 和数据库密码严禁放入 VITE_ 变量。

workflow 在 build 前会校验两个变量存在，且客户端 key 必须为 sb_publishable_ 开头；若缺失或误用 Secret key，将在验证步骤明确失败。

## GitHub Pages

1. Settings → Pages → Source = GitHub Actions。
2. Settings → Secrets and variables → Actions → Variables 添加上述变量。
3. 推送 main 触发 deploy.yml。
4. 访问 https://ljw-1997.github.io/zhi_xing/。

Vite base 必须为 /zhi_xing/。Run #6（49944164160）已经完成 Build 和 Deploy；Run #7（49944168643）已通过 Supabase 变量检查、TypeScript、Vite 构建和 artifact 上传。

## Supabase

Authentication → Users 创建个人账号。创建拥有者后关闭公开注册。每张业务表启用 RLS，策略绑定 auth.uid()。附件桶保持 private，对象路径以用户 UUID 为第一层目录。不要开放 anon 全表访问来规避报错。

## 数据库变更

新增顺序 migration → 应用至目标项目 → 核对表/索引/GRANT/RLS/Storage policies → 检查 Supabase Issues → 更新总览和进度文档。

## 安全

不提交用户文章、附件、ZIP 备份、Secret Key、Service Role Key 或数据库密码。隐藏前端按钮不是权限控制；授权必须由 RLS/Storage policies 落实。覆盖恢复或删除操作必须二次确认并先备份。完整 ZIP 恢复必须同时处理数据库记录和 Storage 文件。