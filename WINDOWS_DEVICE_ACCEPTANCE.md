# 设备级验收计划（PR #66）

> **合并后 CI 状态（2026-12-23）：** PR #66 已合并，main commit `45cd081255aa94dfa8682f510f5cc3a51a4e4a76` 的 [Web CI](https://github.com/ljw-1997/zhi_xing/actions/runs/51268639924) 与 [Windows CI](https://github.com/ljw-1997/zhi_xing/actions/runs/51268639927) 均成功。Windows runner 四种 updater 模拟、PowerShell AST、打包、SHA-256 与 Minisign smoke test 均通过。下方真实设备 E2E 仍未执行；不要将 runner 模拟当成真实 Tauri/WebView2 或两设备验收。

本文将 CI、Windows runner 进程级集成测试与真实用户设备 E2E 分开记录。CI 通过不自动表示真实 WebView2、Supabase 会话或两台设备已验收。

## 当前范围

- 当前生产分支：`main`
- PR：[ #66 — hardening: improve updater, restore recovery and realtime resilience ](https://github.com/ljw-1997/zhi_xing/pull/66)（已合并）
- 合并提交：`45cd081255aa94dfa8682f510f5cc3a51a4e4a76`
- 本轮新增的 Windows runner 集成测试：`scripts/test-portable-updater-integration.ps1`
- 新测试执行真实 Windows PowerShell、`System.IO.File.Replace`、Windows GUI message loop 和子进程启动；通过临时 WinForms 程序模拟新 EXE，不使用生产 EXE、生产更新清单或真实用户目录。

## CI 内可自动执行的更新器集成测试

脚本从 `src-tauri/src/main.rs` 提取当前生产 helper 原文，只把就绪等待从 90 秒缩短至 3 秒、稳定窗口从 10 秒缩短至 1 秒；其余 helper 逻辑保持原样。每个场景都使用独立临时目录，并在 `app-data/do-not-touch.txt` 放置哨兵文件。

| 场景 | 预期结果 | 验证点 |
|---|---|---|
| 正常 ready | 成功退出 | 更新 EXE 保留；ready marker 和 rollback 文件清除 |
| 错误 ready token | 更新失败并回滚 | 旧 EXE 恢复；不残留 stage、marker、rollback |
| ready 超时 | 更新失败并回滚 | 未收到 marker 时不删除旧 EXE |
| ready 后稳定期内退出 | 更新失败并回滚 | 不把短暂启动成功误判为更新成功 |
| 全部场景 | app-data 不变 | 哨兵文件内容及目录项目数保持不变 |

该测试是 Windows runner 上的进程级模拟，不会启动真正的 Tauri/WebView2 应用，也不验证真实云端登录、笔记/编辑器加载或 Supabase Realtime。

## 真实设备 E2E（仍需手动执行）

### A. Windows 更新生命周期

测试设备：Windows 10 22H2 x64、Windows 11 x64；两者均使用系统 Microsoft Edge WebView2 Evergreen Runtime。

- [ ] 记录测试前版本号、EXE SHA-256、app-data 文件清单和关键文件哈希；确认云端数据已同步。
- [ ] 使用待验收的正式签名候选包，升级后确认版本号与 EXE SHA-256 正确。
- [ ] 登录态恢复后，验证首次工作区列表加载；选中笔记时验证详情读取与编辑器挂载完成后才进入 ready。
- [ ] 检查 `%LOCALAPPDATA%\ZhiXing\updater\portable-update.log`，确认 ready marker 收到、10 秒稳定观察通过、rollback 清除。
- [ ] 对比更新前后 app-data 清单及关键文件哈希；确认会话、IndexedDB 草稿和缓存保留。
- [ ] 验证签名错误、下载中断、权限不足/EXE 被占用、应用未 ready、应用在稳定窗口退出时，旧 EXE 可恢复且 app-data 不变。
- [ ] 在 Windows 10 和 Windows 11 分别完成至少一次成功更新与一次回滚。

注意：PR 构建 artifact 是 development artifact，不带正式发布签名；不要把它当作生产签名更新包。没有经审查的版本号/tag 与正式签名资产之前，不要触发正式 Release 发布来测试。

### B. Web ↔ Windows 双设备同步

使用专门测试账号和可删除的测试笔记，不要用唯一副本或重要生产笔记。

- [ ] Web 创建测试笔记，Windows 端收到更新。
- [ ] Windows 修改并保存，Web 端收到更新。
- [ ] 两端分别离线修改同一笔记，恢复网络后确认冲突提示出现且本地未保存内容没有被静默覆盖。
- [ ] 将浏览器标签页切至后台再恢复前台，确认列表和日常记录重新对账。
- [ ] 检查重复事件、重复笔记、错误版本号和保存状态。

### C. 附件与恢复任务

仅对测试账号和测试文件执行；不要在唯一备份上试验中断恢复。

- [ ] 上传小附件及大于 TUS 阈值的测试文件，检查 Web 与 Windows 端均可读取。
- [ ] 在测试文件上传中断时关闭发起设备；另一设备确认云端任务处于 `uploading`，并且不会自动清理。
- [ ] 确认原设备已退出后，在另一设备显式执行“上传中断”恢复/清理；检查任务状态、暂存对象和原附件。
- [ ] 对数据库已提交但 Storage 整理未完成的测试任务，从另一设备续接；校验恢复目标 SHA-256。
- [ ] 导出 ZIP，在隔离测试账号/数据集完成恢复；比较笔记、日常记录、附件清单和哈希。

### D. 手机浏览器

- [ ] iOS Safari：窄屏、横竖屏、软键盘、安全区、文件选择、附件预览。
- [ ] Android Chrome：窄屏、横竖屏、软键盘、安全区、文件选择、附件预览。

## 验收记录

| 环境 / 项目 | 状态 | 记录 |
|---|---|---|
| Web CI（合并后） | 通过，head `45cd081` | [run 51268639924](https://github.com/ljw-1997/zhi_xing/actions/runs/51268639924) |
| Windows build / package（合并后） | 通过，head `45cd081` | [run 51268639927](https://github.com/ljw-1997/zhi_xing/actions/runs/51268639927) |
| Windows runner updater simulation | 已通过（4 种场景；app-data 哨兵保留） | Windows #173 的生命周期集成步骤成功 |
| Windows 10 22H2 真机 | 待设备验收 | 真实 Tauri/WebView2 |
| Windows 11 真机 | 待设备验收 | 真实 Tauri/WebView2 |
| Web ↔ Windows 双设备 | 待设备验收 | 真实 Supabase Broadcast |
| TUS / ZIP 跨设备恢复 | 待设备验收 | 使用测试账号和测试对象 |
| iOS Safari / Android Chrome | 待设备验收 | 真实移动设备 |

阶段 A 仍按要求跳过。本文件记录设备验收，不代表真实设备 E2E 已完成；Release 发布须由通过审查的 v0.1.4 版本提交和正式 tag 工作流完成。
