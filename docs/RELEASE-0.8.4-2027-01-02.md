# v0.8.4 交付记录：免安装目录版自动更新（下载 → 校验 → 解压 → 退出替换 → 重启）

> 对应上一版 v0.8.3 列为「手动更新而非静默更新」的未完成项。本轮把「发现新版」之后的下载、校验、解压、替换、重启做成用户明确确认后的自动流程；**不做后台静默更新**，启动与日常使用仍然不联网；数据格式未变。

## 1. 结论

- 在「偏好设置 → 参数设置」脚注中，点「检查更新」发现更高正式版后会出现「下载并更新 vX.Y.Z」；点击后主进程再次确认最新正式版并弹出系统确认框，确认后开始下载官方更新包（约 209 MB）。
- 下载完成并强制通过 SHA-256 校验后，`tar.exe` 校验 zip 条目并解压到软件目录同级的阶段目录；主进程启动脱离的替换脚本并在 1.5 秒后退出；脚本等旧进程退出后把旧程序文件移入备份、把新版移入原目录（`PromptVault-data` 原样保留）并重启新版；成功清理阶段目录，失败自动回滚并重新打开旧版本。
- 仍保留「打开发布页」手动下载通道；未签名导致的首次 SmartScreen 提示不变；开发/自检模式直接拒绝自动更新。

## 2. 功能与安全边界

| 项 | 行为 |
|---|---|
| 触发条件 | 仅当 `app:checkUpdate` 返回 `status: 'available'`、存在符合 `PromptVault-<x.y.z>-win-x64-portable.zip` 的官方资产，且用户点击「下载并更新」并在系统确认框选「立即更新并重启」 |
| 官方地址白名单 | 仅接受 `https://github.com/h270009877/PromptVault-First-project/releases/download/` 前缀、主机为 `github.com`、无 query/hash、文件名与版本一致；下载重定向只允许 `github.com` / `objects.githubusercontent.com` / `release-assets.githubusercontent.com` / `github-releases.githubusercontent.com` 的 https |
| 大小与超时 | 资产大小 1 MiB–400 MiB；下载限时 15 分钟；超限立即中止并清理残缺文件 |
| 校验值（强制） | 优先使用 GitHub API 资产 `digest`（`sha256:<64 hex>`，`update-check.js` 已解析归一化），没有则读取官方 `.sha256`（≤8 KiB、必须 64 位十六进制且文件名匹配）；两者都没有则拒绝自动更新。SHA-256 不一致立即删除下载文件 |
| zip 安全校验 | `tar -tf` 清单：单一顶层目录、非绝对路径、无盘符、无 `..`/`.` 段、无 NUL，必须包含 `PromptVault.exe` 与 `resources/app.asar`；`tar -tvf` 拒绝符号链接/硬链接条目；解压后再次校验两文件存在且 >1 MiB |
| 替换范围 | 阶段目录 `.promptvault-update-<版本>` 位于软件目录同级；脚本只移动软件目录顶层项，**始终排除 `PromptVault-data`** |
| 回滚 | 替换中途失败：删除已移入的新文件、把备份移回、重新打开旧版（脚本退出码 1）；前置检查失败（缺新版 exe）不改动旧目录（退出码 2） |
| 日志 | 替换脚本日志写系统临时目录 `PromptVault-update.log`；主进程诊断日志记录 `update-apply-launched` / `update-install-failed` |
| 可写性 | 下载前在软件目录写探针文件验证可写；不可写（如放在 `C:\Program Files`）直接提示并拒绝 |
| 边界 | 仅打包后的 Windows x64 免安装目录版（`app.isPackaged` 且同目录有 `PromptVault.exe`）；开发/自检模式返回 `dev` / `selftest` 且不触网；不处理便携单文件 EXE、不跨目录升级、不做后台静默更新 |

## 3. 改动清单

| 文件 | 改动 |
|---|---|
| `src/updater.js`（新增） | URL/校验值/计划校验、流式下载与 SHA-256、zip 条目校验与安全解压（`System32\tar.exe`）、替换脚本生成（UTF-8 BOM）与脱离启动、目录可写与阶段目录辅助 |
| `src/update-check.js` | 资产对象新增 `digest` 字段（仅接受 `sha256:<64 hex>`，否则 null） |
| `src/main.js` | 引入 `updater`；新增 `app:installUpdate`（确认 → 校验值 → 下载 → 解压 → 启动脚本 → 退出）与 `app:cancelUpdate`；`update:progress` 进度事件；诊断事件 |
| `src/preload.js` | 暴露 `installUpdate`、`cancelUpdate`、`onUpdateProgress` |
| `src/renderer/index.html` | 脚注新增 `#updateInstall`（默认隐藏）、`#updateCancel`（默认隐藏）、`#updateDot`；版本与状态文案更新到 v0.8.4 |
| `src/renderer/app/shell.js` | 更新状态机（idle / available / busy / restart）：发现新版显示「下载并更新 vX」，下载中显示百分比并可取消，失败恢复按钮并 toast；`APP_VERSION 0.8.4` 与更新说明 |
| `src/renderer/app.css` | 新按钮样式与 `[hidden]` 规则 |
| 版本/文档 | `package.json` / `package-lock.json` 0.8.4；`CHANGELOG.md`、`README.md`、`SECURITY.md`、`docs/ARCHITECTURE.md`（8.2 节）、`docs/PromptVault-操作手册.html`（重生成）、`docs/sbom.cdx.json`、`THIRD-PARTY-NOTICES.md` |
| 测试 | 新增 `tools/test-updater.mjs`、`tools/test-v084.js`；适配 `tools/test-v082.js`、`tools/test-v083.js` 的版本断言 |

## 4. 验证记录

### 4.1 静态门禁

- `npm run typecheck`：退出码 0，0 error。
- `npm run lint`：0 error / 0 warning。
- `npm run lint:tools`：88 个脚本，0 个语法错误。
- `npm run sbom:check` / `npm run notices -- --check`：与 lockfile 一致。

### 4.2 专项与回归

- `node tools/test-updater.mjs`：**10/10**（URL/计划校验 17+13 项、digest 优先与 `.sha256` 回退、流式下载 12 个拒绝分支、zip 条目校验 8 个拒绝原因、真实 `tar.exe` 打包解压、真实替换脚本 `-NoLaunch` 保留 `PromptVault-data` 并清理阶段目录、缺少新版 exe 时不改动旧目录）。
- 真实 Electron `tools/test-v084.js`：**7/7**（静态接线、按钮默认隐藏且脚注不溢出、默认文案只读说明、自检检查不触网、`installUpdate` 自检拒绝、`cancelUpdate` 空闲返回 false、进度订阅返回退订函数）。
- `tools/test-v083.js` 4/4、`tools/test-v082.js` 通过、`tools/test-audit.js` 16/16、`tools/test-settings-ui.js` 18/18、`tools/test-v062.js` 通过、`tools/test-v072.js` 19/19。
- 全量 `node tools/run-all.js`：**71/71 项通过**，用时 **1189 秒**，退出码 0。

### 4.3 覆盖率门禁

- 最终干净一轮：`env -u ELECTRON_RUN_AS_NODE node tools/run-e2e-coverage.js --fail-on-coverage --min-lines 85 --min-branches 70` → 全量 **71/71 项通过**，用时 **1135 秒**，退出码 **0**。
- `coverage/coverage-summary.json` 总计：**行 15782/17541 = 89.97%**，语句同为 15782/17541 = **89.97%**，函数 922/1013 = **91.01%**，分支 5180/7296 = **70.99%**；行门禁 `89.97% ≥ 85%` PASS，分支门禁 `70.99% ≥ 70%` PASS。
- 新模块覆盖率：`src/updater.js` 行 **96.59%**（568/588）、分支 **79.46%**（209/263）、函数 88.88%；`src/update-check.js` 行 **99.05%**（210/212）、分支 **93.49%**（115/123）、函数 100%。
- 取证过程如实记录：第一轮覆盖率全量（1426 秒）出现 70/71，唯一失败项 `test-quit.js`（2/5；`SYSTEM_CLOSE_QUITS_FULLY`、`TITLEBAR_QUIT_QUITS_FULLY`、`HIDE_TO_BALL_KEEPS_BACKGROUND` 因 `killed:true` 判失败），当轮覆盖率门禁仍为行 90.49% / 分支 71.12% PASS。原因：该轮进行中并发执行了 `verify-help-packaged.js`（启动真实打包 `PromptVault.exe`，登记了全局单实例锁），与正在执行的退出类测试互相干扰；随后无并发单跑 `node tools/run-all.js test-quit.js` **5/5 通过（36.2 秒）**。清空 `coverage/.v8` 后在无并发、不再启动任何打包 EXE 的最终工作树上完整复跑，得到上面的 **71/71、89.97% / 70.99%** 结果并采纳为交付数据。

### 4.4 打包与交付

- `npm run dist`（electron-builder 26.18.0 / Electron 45.8.2，`--win dir --x64`）退出码 0，从最终源码生成 `dist/win-unpacked`；按其内容组装 `dist/PromptVault-0.8.4-免安装目录版-精简版/`：**231 个文件、490,853,666 字节**，含 `使用说明.txt`（21,826 字节，来自 `tools/_usage-0.8.4.txt`），无 `PromptVault-data/` 残留。
- **可分发 ZIP**：`dist/PromptVault-0.8.4-win-x64-portable.zip`，**218,990,369 字节（208.85 MiB）**；231 条目、单一顶层目录 `PromptVault-0.8.4-免安装目录版-精简版/`，全部 `ZIP_DEFLATED`，231 个含中文/非 ASCII 的路径均带 UTF-8 标志，`zipfile.testzip()` 逐项 CRC 通过；实测小于 300 MB 目标。
- **SHA-256**：`416c7c46b094835ac84e4c983d2551e1aa87e9a08448abf25a27190881a49a38`；侧车 `dist/PromptVault-0.8.4-win-x64-portable.zip.sha256`（105 字节，`<hex>  PromptVault-0.8.4-win-x64-portable.zip` + 换行，格式与 v0.8.3 侧车一致，可被 `updater.parseSha256Text` 读取）。
- **包内核验**：`PromptVault.exe` FileVersion `0.8.4`、ProductVersion `0.8.4.0`，SHA-256 `02a1f35fb110e95a5201db82dba3b2d8d4f4acef49b9c82b615224d5fb12d8ae`；`resources/app.asar` SHA-256 `1e7e6882a80c2d11940cfcbc1c14446839c4b1fdec198d6a4130ebd317383bb7`。
- **解压包实机回归**：从交付 ZIP 重新解压到临时目录后，`node tools/verify-ocr-packaged.js <解压后EXE>` **18 passed / 0 failed**（含模型/许可/原生依赖、打包 OCR 实际识别中文 5 行，耗时 9.2 秒）；`PV_CDP_PORT=9437 node tools/verify-help-packaged.js <解压后EXE>` **7 passed / 0 failed**（真实打包 EXE 打开 app.asar 内离线手册、标题版本正确且渲染隔离）。验证数据只落在临时解压目录，核验后已清理（`dist/_verify-084` 已删除）。
- **签名真实状态**：`Get-AuthenticodeSignature` 对交付 EXE 返回 **NotSigned**、无签名证书（本机未配置受信签名凭据，与 v0.8.3 一致，见第 5 节）。
- **Git / GitHub Release**：v0.8.4 未单独发布；其改动已随 v0.8.5 一并以提交 `165ff1a`、标签 `v0.8.5`、GitHub Release id `507772227` 发布（<https://github.com/h270009877/PromptVault-First-project/releases/tag/v0.8.5>）。

## 5. 真实边界与未完成项

- **未签名**：EXE 仍无 Authenticode 签名，首次运行 SmartScreen 提示不变。
- **企业策略**：替换依赖系统自带的 Windows PowerShell；若被组策略禁止脚本执行，替换步骤会失败并回滚，此时请用「打开发布页」手动升级。
- **未在云端 CI 实测真实 GitHub 208 MB 下载**：真实下载链路依赖网络；本地用注入式假响应、真实 `tar.exe` 与真实替换脚本覆盖了逻辑与文件操作。发布后第一次由真实 Release 触发的更新需由发布者按手动清单复验一次。
- **版本引用**：`dist/` 中旧的 0.8.0–0.8.3 目录与 zip 保留未删；本轮只新增 0.8.4 产物。
- **推送与 Release**：v0.8.4 未单独发 Release，已随 v0.8.5 一并发布（提交 `165ff1a`、标签 `v0.8.5`、Release `507772227`）。
