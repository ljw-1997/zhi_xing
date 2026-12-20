# 前端托管运维说明

Cloudflare Pages 项目及构建配置已创建，Cloudflare GitHub App 已由仓库管理员完成授权。授权后的新 main 提交会触发首次生产构建；在 Cloudflare API 确认首个 deployment 成功前，GitHub Pages 仍是当前可用生产站点。

## 目标生产托管

- Cloudflare Pages 项目：`zhi-xing`（GitHub App 已授权，首次 deployment 待验收）
- 生产分支：`main`
- 构建命令：`npm run build`
- 构建输出目录：`dist`
- Vite 生产 base：`/`
- 生产站点：<https://zhi-xing.pages.dev/>

目标使用 Cloudflare Pages Free 托管静态资源，不启用 Pages Functions、Workers、R2 或其他需要单独计量的资源。当前预览分支部署保持关闭，避免预览代码共用生产 Supabase 项目。首次部署前继续使用 GitHub Pages。

## 构建环境变量

Cloudflare Pages 的生产构建环境已配置：

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`

Publishable Key 会进入浏览器构建产物，本身不是服务端密钥。禁止设置 Supabase Secret Key、旧式 service_role Key 或数据库密码。

## GitHub Pages 当前生产 / 回退站点

在 Cloudflare 首次 deployment 成功前，GitHub Pages 仍提供当前生产服务：

<https://ljw-1997.github.io/zhi_xing/>

GitHub Actions 的 Pages 构建显式设置 `VITE_BASE_PATH=/zhi_xing/`；Cloudflare Pages 不设置该变量，使用 Vite 根路径默认值 `/`。不要删除此环境差异，否则 GitHub Pages 子路径资源会失效。

## 静态交付策略

- 不添加顶层 `404.html` 或自定义 `_redirects` 回退规则；Cloudflare Pages 会自动将未匹配静态资源及自定义 404 的请求回退到根目录 `index.html`，供 React SPA 路由处理。
- `public/_headers` 设置基础安全响应头。
- `/index.html` 不长期缓存，确保部署后能获取最新资源引用。
- Vite 生成的 `/assets/*` 使用一年 immutable 缓存，因为文件名带内容哈希。
- favicon 缓存一天。

## 发布验收

每次变更至少确认：

1. GitHub Actions 的依赖审计、单元测试、浏览器/无障碍测试和构建全部通过。
2. Cloudflare Pages 最新生产 deployment 对应当前 `main` HEAD。
3. `https://zhi-xing.pages.dev/` 返回成功，静态资源路径从根目录加载。
4. GitHub Pages 回退站点仍能加载 `/zhi_xing/` 下的资源。
5. 登录、密码恢复、文件上传和 Realtime 等需要认证的流程仅在不触碰真实用户数据的前提下验收。

不要为了预览构建把生产 Supabase 数据库、Storage 或 Auth 设置暴露给不受信任的分支。若要启用 PR 预览，应先建立隔离的测试后端或等价的模拟配置。

## 回滚

如 Cloudflare Pages 发布失败，可继续使用 GitHub Pages 回退地址。不要在回滚过程中修改 Supabase 数据或 Auth 设置。确认 Cloudflare 部署恢复后，再更新对外使用的站点地址。
