# v0.8.1 修复记录：退出后 Windows 通知区域托盘图标残影

## 现象

用户反馈：软件主窗口已经退出，但 Windows 通知栏（系统托盘）中的 PromptVault 图标还在；只有鼠标经过通知栏后残影才消失。

## 根因

- 托盘由 `src/main.js` 的 `buildTray()` 通过 Electron `Tray` 创建（`assets/icon.ico`）。
- 原实现只在 `app.on('before-quit')` 中同步执行 `tray.destroy()`，随后立即结束进程。在 Windows 上，`Tray.destroy()` 通过 `Shell_NotifyIcon(NIM_DELETE)` 通知 Explorer 删除图标，Explorer 对通知区域按钮的清理是异步的；进程退出过快时，Explorer 来不及处理，通知区域会保留旧按钮，直到下一次鼠标移动触发其刷新。
- 这不是图标资源没释放，而是**销毁与进程终止之间没有给系统留处理消息的时间**。仅把 `destroy()` 换到另一个事件名称不能解决。

## 修复方案

`src/main.js`：

1. 新增幂等的 `disposeTrayForQuit()`：先移除监听，再 `destroy()`，并将 `tray` 置空；启动失败没有托盘时不会错误进入等待。
2. 新增 `cleanupRuntimeForQuit()`：句柄守护、收集监听、拖拽定时器、隐藏定时器/角标、同步/上传定时器、全局快捷键、OCR 引擎的清理只跑一次。
3. `before-quit` 首次触发时先销毁托盘，随后清理运行时、隐藏自有窗口，并 `event.preventDefault()`；设置 **300ms** 的 `TRAY_DISPOSE_GRACE_MS` 宽限期。定时器到点后标记宽限期已过并再次调用 `app.quit()`，第二次事件处理直接放行。
4. 宽限期内即使再次触发 `app.quit()`，也会被同一个拦截逻辑挡住，共用同一只定时器，不会提前退出或创建多个定时器。
5. `will-quit` 里再次调用 `disposeTrayForQuit()` 作为兜底（正常情况下此时已为空），并清掉残留定时器。
6. 诊断日志新增 `quit-tray-disposed`、`quit-tray-grace-elapsed` 两个事件（只含宽限毫秒数，不含用户数据），便于以后从 `PromptVault-data/logs/diagnostics/diagnostics.log` 核对退出路径。

覆盖的退出入口：右上角退出按钮（`win:quit`）、托盘菜单“退出 PromptVault”（`app.quit()`）、关闭主窗口（`close` → `app.quit()`）；隐藏到悬浮球（`win:hide`）行为不变。Windows 关机/任务管理器强杀/进程崩溃不在应用可拦截范围。

## 回归测试

`tools/test-quit.js` 的真实 Electron 子进程现在会劫持 `Tray.prototype.destroy` 记录真实调用时间，并监听 `will-quit`、进程 close 的时刻：

| 断言 | 结果 |
| --- | --- |
| SYSTEM_CLOSE_QUITS_FULLY | PASS（close 后进程确实退出） |
| SYSTEM_CLOSE_DISPOSES_TRAY_WITH_GRACE | PASS（destroy 只调用 1 次，destroy → will-quit ≈383ms） |
| TITLEBAR_QUIT_QUITS_FULLY | PASS（标题栏退出按钮进程确实退出） |
| TITLEBAR_QUIT_DISPOSES_TRAY_WITH_GRACE | PASS（destroy 只调用 1 次，destroy → will-quit ≈413ms） |
| HIDE_TO_BALL_KEEPS_BACKGROUND | PASS（收起到悬浮球仍常驻） |
| 合计 | **5/5 PASS** |

本地 `tsc -p tsconfig.json` 0 error、ESLint 0 error/0 warning（提交前另跑全量静态门禁）。最终打包与 GitHub 复验结果见发布记录。

## 用户可见结果

- 点击退出、托盘菜单退出、Alt+F4/关闭主窗口：托盘图标在退出时主动移除并被系统处理，不再等鼠标经过才消失；界面先消失，进程最多延迟 300ms 收尾。
- 仍保留 0.8.x 的未签名与不自动更新边界；数据格式和 `PromptVault-data` 目录不变。

## 静态门禁与打包复验（v0.8.1）

- `tsc -p tsconfig.json --pretty false`：exit 0；`eslint .`：**0 error / 0 warning**。
- `check-tools.js`：79 个脚本 0 语法错误；NOTICES 一致（84 个运行时组件）；SBOM 一致（129 个生产组件 / 130 条关系）。
- `electron-builder --win dir --x64` 成功，产物版本信息 `ProductVersion 0.8.1.0`、`FileVersion 0.8.1`；清理测试数据后 `dist/win-unpacked` 为 230 文件 / 490,754,177 字节。
- 打包态 `verify-ocr-packaged.js` **18/18 通过（7.0s）**，`verify-help-packaged.js` **7/7 通过**。
- 打包态实际退出复验（从最终 `win-unpacked` 启动，CDP 调用 `window.pv.quit()`）：诊断日志顺序为
  - `app-start` 15:29:32.575Z（0.8.1，packaged:true）
  - `quit-tray-disposed` 15:29:41.294Z，`graceMs:300`
  - `quit-tray-grace-elapsed` 15:29:41.610Z（距销毁 **316ms**，超过 300ms 宽限期）
  - 随后进程退出，无 `PromptVault` 残留进程；测试生成的 `PromptVault-data` 已清理。
- 最终交付目录 `dist/PromptVault-0.8.1-免安装目录版-精简版/`：**231 文件 / 490,773,745 字节**；同名 zip **218,149,523 字节（约 208.0 MiB）**，SHA-256 `68717b464ea40e1c915352d4a01557a583af6f03042f02eb7ebe8a3ea0a3924a`。使用说明已更新为 v0.8.1 并记录本次修复。

## 最终 CI 与发布记录

- 首个 v0.8.1 提交 `a84471d` 的真实 CI run `53159019522` 中 check 通过、E2E 60/63：3 个历史版本回归要求当前版本的 `WHATS_NEW` 至少 3 条，而本轮只写了 1 条（实现本身和 `test-quit` 均通过，覆盖率门禁也通过）。补齐为 3 条真实用户可见的 0.8.1 更新说明并重新生成手册/打包，未放宽断言。
- 最终代码提交 **`8ce1cf1`**：CI run [`53161041773`](https://github.com/h270009877/PromptVault-First-project/actions/runs/53161041773) **completed / success**，check 与 Electron E2E 全量 + 覆盖率门禁均通过。三条版本回归本地也通过（19/19、42/42、25/25）。
- GitHub Release **v0.8.1**：<https://github.com/h270009877/PromptVault-First-project/releases/tag/v0.8.1>（release id `506637394`，tag 指向 `8ce1cf1`），上传资产：
  - `PromptVault-0.8.1-win-x64-portable.zip`（218,149,523 字节，SHA-256 `68717b464ea40e1c915352d4a01557a583af6f03042f02eb7ebe8a3ea0a3924a`）
  - `PromptVault-0.8.1-win-x64-portable.zip.sha256`
