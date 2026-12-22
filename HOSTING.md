# 前端托管运维说明

## 当前生产托管

知行网页版仅使用 Cloudflare Pages 托管静态前端。GitHub 负责源代码管理、Web CI 质量门禁和 Windows 便携版构建；不再使用 GitHub Pages 发布网页。

- Cloudflare Pages 项目：`zhi-xing`
- 生产网址：<https://zhi-xing.pages.dev/>
- Git 仓库：`ljw-1997/zhi_xing`
- 生产分支：`main`
- 构建命令：`npm run build`
- 构建输出目录：`dist`
- Vite base：`/`
- PR 预览部署：关闭

截至 2026-12-22，Cloudflare Pages 最新 production deployment `58d6a838-c627-4add-9014-263011538c7c` 已成功部署当前 main 提交 `0aa9baf0325c0438e5da27c0008f589d09903807`。Build 与 Deploy stage 均成功，source branch 为 `main`。生产部署由 Cloudflare Pages GitHub 集成触发，不依赖 GitHub Actions 上传或发布 Pages artifact。

## 职责边界

- **Cloudflare Pages**：唯一网页生产托管，负责静态资源交付和 CDN。
- **GitHub Actions Web CI**：依赖审计、Node 单元测试、Playwright/axe 浏览器与无障碍测试、Supabase 前端配置校验、TypeScript 检查和 Vite 构建；不执行网页部署。
- **GitHub Actions Windows workflow**：独立构建 Windows x64 Tauri 便携包，不受 Web CI 拆分影响。
- **Supabase**：继续负责 Auth、PostgreSQL、Storage 和 Realtime；本次托管切换不修改数据库、RLS、Storage bucket 或用户数据。

GitHub Pages publish workflow 已从仓库移除。项目所有者已确认在 GitHub 仓库 Settings → Pages 中执行旧站点 Unpublish；本次复审未通过 GitHub Pages 管理 API 独立读取该设置。Unpublish 仅停用旧网页，不删除公开 GitHub 仓库或源代码。Cloudflare Pages 必须继续保留且正常部署。

## 构建环境变量

Cloudflare Pages 的 production 构建环境配置：

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Publishable Key 会进入浏览器构建产物，本身不是服务端密钥。禁止设置 Supabase Secret Key、旧式 `service_role` Key 或数据库密码。GitHub Actions 同名变量只用于 CI 构建和前端配置校验。

## 静态交付策略

- 不添加顶层 `404.html` 或自定义 `_redirects` 回退规则；Cloudflare Pages 将 SPA 未匹配路由回退至根目录 `index.html`。
- `public/_headers` 设置基础安全响应头。
- `/index.html` 不长期缓存，确保部署后能获取最新资源引用。
- Vite 生成的 `/assets/*` 使用一年 immutable 缓存，因为文件名带内容哈希。
- favicon 缓存一天。

## 发布验收

每次变更至少确认：

1. GitHub Actions Web CI 的依赖审计、单元测试、浏览器/无障碍测试、Supabase 配置校验和构建全部通过。
2. Cloudflare Pages 最新 production deployment 对应当前 `main` HEAD。
3. <https://zhi-xing.pages.dev/> 返回成功，静态资源均从根路径加载。
4. 登录、密码恢复、文件上传和 Realtime 等认证流程在不触碰真实用户数据的前提下验收。
5. 桌面版构建由独立 Windows workflow 验证；不要因网页托管变化修改桌面端 Origin 或 Supabase 安全配置。

不要为了预览构建把生产 Supabase 数据库、Storage 或 Auth 设置暴露给不受信任的分支。若要启用 PR 预览，应先建立隔离的测试后端或等价的模拟配置。

## 回滚

Cloudflare Pages 保留历史 production deployments，可在发布异常时回滚到之前成功的部署。也可以通过 GitHub revert 将代码回退并由 Cloudflare 自动重新部署。回滚过程中不要修改 Supabase 数据或 Auth 设置。
