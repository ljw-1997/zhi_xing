知行 Windows 便携版 — 开发构建

此文件夹中的 ZIP 包含知行桌面程序。请先将 ZIP 完整解压到一个当前 Windows 用户具有写入权限的目录，再双击 zhi-xing.exe。

首次启动需要联网并使用现有知行账号登录。桌面版与网页版使用同一个云端 Supabase 账号和数据，但登录会话、本机草稿与缓存互相独立。成功同步到云端的笔记和日常记录可在两个入口之间共享。

请保留 app-data 文件夹。它包含 WebView 用户数据、登录会话和本机 IndexedDB 草稿。不要把它上传到公开网盘或放在他人可访问的共享目录。转移或出售设备前请先退出登录并清理本机数据。

本版本依赖 Windows 上的 Microsoft Edge WebView2 Evergreen Runtime。Windows 10 22H2 / Windows 11 通常已具备该运行时；若启动失败并提示缺少 WebView2，请从微软官方渠道安装 WebView2 Runtime。

此为未签名开发构建，Windows SmartScreen 可能提示未知发布者。正式版本尚未发布。
