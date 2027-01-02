# v0.8.5 交付记录：弹窗防意外退出模块（点空白不关闭 · 5 秒抖动警示）

> 对应需求：取消「点弹窗窗口外的空白区域就关闭弹窗」的行为，改为遇到这类点击时弹窗连续抖动警示 5 秒；只有点右上角 ✕、弹窗内「取消 / 完成 / 知道了」等按钮、按 Esc，或关闭整个窗口（Alt+F4 / 任务栏关闭）才退出。该能力独立成【弹窗防意外退出】模块。数据格式、业务功能、离线行为均未改变。

## 1. 结论

- 主界面所有弹窗（快速捕获、编辑轮次、偏好设置 / 快捷键速查 / 团队协作、剪贴板盒子池、新建文件夹、轮次对比、删除确认、标签规则）以及拆解台里的历史版本等弹窗：点到窗口外空白不再关闭，改为弹窗抖动 5 秒并提示。
- 在此之前只有「快速捕获」是抖动提示（v0.4.1），其余弹窗会被点空白直接关闭；v0.8.5 统一由新模块接管，且快速捕获的 Esc 从「只抖动不关闭」改为「按 Esc 可关闭」（与用户列出的合法退出方式一致）。
- 独立模块：主界面 `src/renderer/app/modal-guard.js`；拆解台（独立 iframe）同规格 `src/renderer/splitter/src/modal-guard.js`。

## 2. 行为与边界

| 项 | 行为 |
|---|---|
| 触发条件 | 在 `.modal-mask` 遮罩上 `mousedown`，且事件源就是遮罩元素本身（点在弹窗外的空白区）且弹窗可见；点在弹窗内部不触发 |
| 警示表现 | 弹窗卡片 `.modal` 加 `pv-guard-shake`：`pvGuardShake .5s cubic-bezier(.36,.07,.19,.97) 0s 10 both`（连续抖动 5 秒）+ 红色 `drop-shadow` 光晕；顶部 toast：「已开启「弹窗防意外退出」：点窗口外的空白不会关闭，请点右上角 ✕ 或按 ESC 关闭」，停留 5000 ms |
| 计时 | 5 秒后 JS 自动移除类、CSS 动画同步播完；期间再次点空白会清定时器并重播，重新计时 5 秒 |
| 真正的退出方式 | ① 右上角 ✕ / 弹窗内 `[data-close]` 按钮（「取消」「完成」「知道了」等）；② Esc（`shell.js` 的 `keydown` 分派逐个 `closeModal`，快速捕获 v0.8.5 起同样可关）；③ 关闭整个程序窗口：Alt+F4 / 任务栏关闭 / 窗口右上角 ✕（主进程 `mainWin.on('close')` 统一彻底退出，v0.5.1 起） |
| 关闭时清理 | `closeModal()` 内调用 `stopModalGuardShake()`：关闭瞬间收掉未播完的抖动与计时器 |
| 不受影响的既有行为 | 标题为空保存时快速捕获的 `.shake` 抖动（`.capture-modal.shake`，v0.4.3）仍归 capture.js；其与 `pv-guard-shake` 互不覆盖；弹窗内所有控件、快捷键、数据保存逻辑不变 |
| 大图预览（imgLightbox） | 自 v0.4.9 起本来就只能点 ✕ 或 Esc 关闭，不因点空白关闭，故不纳入本模块 |
| 拆解台 | 历史版本等弹窗同样：点 `#modalBackdrop` 空白不关，抖动 5 秒 + 拆解台 toast；Esc 与 ✕ 关闭；`src/modal-guard.js` 已加入 `src/main.js` 的 `SPLITTER_FILES` 白名单 |

## 3. 改动清单

| 文件 | 改动 |
|---|---|
| `src/renderer/app/modal-guard.js`（新增） | 【弹窗防意外退出】模块：`MODAL_GUARD_NAME` / `MODAL_GUARD_SHAKE_MS=5000` / `MODAL_GUARD_CLASS='pv-guard-shake'` / `MODAL_GUARD_HINT`、`modalCardOf`、`isMaskBlankClick`、`triggerModalGuardShake`、`stopModalGuardShake`、`isModalGuardShaking`、`initModalGuard()`（为所有 `.modal-mask` 绑定空白点击 → 抖动 + 提示） |
| `src/renderer/app.js` | 引入并调用 `initModalGuard()`（在 `initCapture()` 之后、`initShell()` 之前） |
| `src/renderer/app/capture.js` | 移除旧的 `.modal-mask` 点击关闭/抖动绑定（含 `if (m.id === 'captureMask') shakeCapModal()` 分支）；`closeModal()` 开头调用 `stopModalGuardShake(m)` |
| `src/renderer/app/shell.js` | Esc 分支：快速捕获由「只抖动」改为 `closeModal('captureMask')`；移除不再使用的 `shakeCapModal` 导入；`APP_VERSION 0.8.5` 与 `WHATS_NEW['0.8.5']` |
| `src/renderer/app.css` | 新增 `@keyframes pvGuardShake` 与 `.modal.pv-guard-shake`（0.5s × 10 次 + 红色 drop-shadow 光晕） |
| `src/renderer/splitter/src/modal-guard.js`（新增） | 拆解台同规格模块（独立 iframe 文档不能引用主界面文件）：`initModalGuard({ backdrop, onHint })`、`triggerModalGuardShake`、`stopModalGuardShake` |
| `src/renderer/splitter/src/app.js` | 引入模块；用 `initModalGuard({ backdrop: els.modalBackdrop, onHint: showToast })` 替换旧的 `backdrop mousedown → closeModal()`；`closeModal()` 调用 `stopModalGuardShake` |
| `src/renderer/splitter/css/app.css` | 新增 `@keyframes pvGuardShake` 与 `.modal.pv-guard-shake` |
| `src/main.js` | `SPLITTER_FILES` 白名单加入 `src/modal-guard.js` |
| 版本/文档 | `package.json` / `package-lock.json` 0.8.5；`src/renderer/index.html`（品牌、关于、更新状态文案 v0.8.5）；`CHANGELOG.md`（v0.8.5 条目）、`README.md`（功能列表【弹窗防意外退出】）、`docs/ARCHITECTURE.md`（8.3 节）、`tools/gen-manual.mjs` 与重生成的 `docs/PromptVault-操作手册.html`（v0.8.5，捕获弹窗提示替换为模块说明）、`docs/sbom.cdx.json`（重生成）、`THIRD-PARTY-NOTICES.md`（重生成）、`tools/_usage-0.8.5.txt`（打包用使用说明草稿） |
| 测试 | 新增 `tools/test-v085.js`（21 项）；同步 `tools/test-v041.js`（A/B 段改为新行为，29 项）；版本断言更新到 0.8.5：`tools/test-v082.js`、`tools/test-v083.js`、`tools/test-v084.js` |

## 4. 验证记录

### 4.1 静态门禁

- `npm run typecheck`：退出码 0，0 error（新增主界面 / 拆解台两个模块均纳入 `checkJs`）。
- `npm run lint`：0 error / 0 warning。
- `npm run lint:tools`：89 个脚本，0 语法错误。
- `npm run sbom:check`：PASS（129 个生产组件，130 条依赖关系）；`node tools/gen-third-party-notices.mjs --check`：一致（84 个运行时组件）。

### 4.2 专项与回归

- `tools/test-v085.js`（真实 Electron，含拆解台 iframe）：**21/21 通过，22.2 秒**。
  - 静态接线：模块名/5 秒常量/`initModalGuard`、入口调用、旧 mask 点击已移除、Esc 可关快速捕获、CSS `10 both` 动画、拆解台同规格与白名单收录。
  - 8 个 `.modal-mask` 均有 `.modal` 卡片；偏好设置点弹窗内部不触发；点空白 → 不关闭 + `pv-guard-shake` + `animationName pvGuardShake` / `0.5s` / 计数 `10` + toast 文案；4.5 秒时仍抖动、5 秒内自动清除且弹窗保持打开；点 ✕ 关闭。
  - 快速捕获点空白不关 + 抖动 + 提示，Esc 关闭并清除抖动；叠在快速捕获上的「新建文件夹」点空白不关 + 抖动，点其 ✕ 只关它自己，Esc 再关快速捕获；剪贴板盒子池点空白不关 + 抖动，Esc 关闭。
  - 拆解台 iframe：历史版本弹窗点 `#modalBackdrop` 空白不关 + 抖动 + toast（`pvGuardShake` `0.5s` `10`），Esc 关闭并清除抖动，✕ 正常关闭。
  - 全程无渲染进程控制台 error。
- `tools/test-v041.js`（v0.4.1 关闭限制回归，已同步新行为）：**29/29 通过，22.8 秒**。
- 相关回归组（`node tools/run-all.js test-v082.js test-v083.js test-v084.js test-splitter.js test-v062.js test-v045.js test-v064.js test-v071.js test-v0310.js`）：**9/9 项通过，186 秒**（v082 31/31、v083 4/4、v084 7/7、splitter 5/5、v062 20/20、v045 42/42、v064 18/18、v071 25/25、v0310 31/31）。

### 4.3 全量测试

- `node tools/run-all.js`：**69/72 项通过**，用时 **1506 秒**（约 25 分钟）。3 项失败均已逐一定位，如实记录如下：
  1. `test-v040.js`（40/41）：`HOTKEY_N_OPENS_CAPTURE` 仍按 v0.4.1 旧行为断言「Esc 不关闭快速捕获」；已按 v0.8.5 新需求改为「Esc 关闭 → 再打开后点 ✕ 关闭」，单独复跑 **41/41 通过**。
  2. `test-sync-ui.js`（18/21）：`SYNC_STATUS_RED_UPDATE` / `SYNC_CLICK_IMPORT_ADDS_LINE` / `SYNC_CLICK_TOAST` —— reload 后固定等 1800 ms 时界面已是自动收取后的绿色「已更新」状态，属机器较忙时的时序偶发（本轮未改 `sync.js` 与同步逻辑）；单独复跑 **21/21 通过**。
  3. `test-quit.js`（4/5）：`HIDE_TO_BALL_KEEPS_BACKGROUND` 实测 10134 ms 超过测试内 8 秒阈值（同轮另有一次单跑 `SYSTEM_CLOSE_QUITS_FULLY` 10914 ms）。用临时探针（已删除）复现：子进程完成全部输出后退出阶段耗时 10–17 秒，且 `app.exit(0)` 与 `process.exit(0)` 延迟相同、与是否隐藏窗口无关；同时本机 CPU 平均负载约 62%、另有其他项目 9 个 Electron 进程常驻。属当前机器进程终止被拖慢的环境问题，与本轮改动无关（本轮主进程仅新增 `SPLITTER_FILES` 一个白名单条目）。
- 全量运行中，与本轮功能直接相关的 `test-v085.js` 21/21、`test-v041.js` 29/29 均通过。

### 4.4 打包与交付

- `npm run dist`（electron-builder 26.18.0 / Electron 45.8.2，`--win dir --x64`）退出码 0；从 `dist/win-unpacked` 组装 `dist/PromptVault-0.8.5-免安装目录版-精简版/`：**231 个文件、490,866,879 字节**，含 `使用说明.txt`（22,727 字节，来自 `tools/_usage-0.8.5.txt`），无 `PromptVault-data/` 残留。
- **可分发 ZIP**：`dist/PromptVault-0.8.5-win-x64-portable.zip`，**218,995,123 字节（208.85 MiB）**；231 条目、单一顶层目录 `PromptVault-0.8.5-免安装目录版-精简版/`、全部 `ZIP_DEFLATED`，全部含中文/非 ASCII 的路径均带 UTF-8 标志，`zipfile.testzip()` 逐项校验通过（无坏块）。
- **SHA-256**：`7dc73c7e59b09a25037063f1d7c88aefd957dc514ad51e6dfc3123e2db1955fa`；侧车 `dist/PromptVault-0.8.5-win-x64-portable.zip.sha256`（105 字节，格式 `<hex>  PromptVault-0.8.5-win-x64-portable.zip` + 换行，与 v0.8.3 / v0.8.4 侧车一致，可被 `updater.parseSha256Text` 读取）。
- **包内核验**：`PromptVault.exe` FileVersion `0.8.5`、ProductVersion `0.8.5.0`，SHA-256 `73a5f84d9d2528dd50f3bb8ef81d0906a7ac3f24968d523ea7813687f2020b1d`；`resources/app.asar` SHA-256 `dfba1e09fcf98fcaa3d0aa6801a49260e6694422d4260a8b76d54e0e15b86439`（54,171,340 字节）；`Get-AuthenticodeSignature` 为 **NotSigned**（无签名证书，与 v0.8.3 / v0.8.4 一致）。
- **解压包实机回归**：从交付 ZIP 重新解压到临时目录后，`node tools/verify-ocr-packaged.js <解压后EXE>` **18 passed / 0 failed**（含 `ASAR_SRC_MATCHES_WORKTREE` 通过=asar 内源码含新模块；打包 OCR 实际识别中文 5 行，耗时 3003 ms）；`PV_CDP_PORT=9437 node tools/verify-help-packaged.js <解压后EXE>` **7 passed / 0 failed**（真实打包 EXE 打开 app.asar 内离线手册、标题版本正确、渲染隔离）。校验数据只落在临时解压目录 `dist/_verify-085`，核验后已清理。
- **Git / GitHub Release（已发布）**：提交 `165ff1a3161ce31e722a6574947c95c7786a1c61` 已推送 `main` 与 `audit/v072-polish`；annotated 标签 `v0.8.5`（`8dde0610289055d814fc3c84af31bdf0da8658b7`）已推送；公开 Release id `507772227` 已发布（非草稿、非预发布）：<https://github.com/h270009877/PromptVault-First-project/releases/tag/v0.8.5>。远端资产 `PromptVault-0.8.5-win-x64-portable.zip`（id `990456727`、218,995,123 字节）由 GitHub API 回报 `uploaded` 且 `digest=sha256:7dc73c7e59b09a25037063f1d7c88aefd957dc514ad51e6dfc3123e2db1955fa`，与本地/侧车完全一致；配套 `.sha256`（id `990456284`、105 字节）同为 `uploaded`（其自身哈希 `sha256:1210816b32ba390b03a62245d5cb840203326fd3c52166835669059680f2c5ad` 与本地一致）；下载链接实测 HTTP 200、Content-Length = 218,995,123。

## 5. 真实边界与未完成项

- **版本节奏**：v0.8.4（自动更新）与 v0.8.5（弹窗防意外退出）已合并为同一提交 `165ff1a`，随 `v0.8.5` 标签与 GitHub Release 一并发布；v0.8.4 未单独发布 Release（其能力随 0.8.5 一同交付）。
- **弹窗外滚动**：本模块只拦截遮罩空白按压，不改变窗口尺寸、滚动位置与键盘快捷键。
- **Alt+F4 / 任务栏关闭**：属系统级窗口关闭，由主进程 `mainWin.on('close')` 统一彻底退出（v0.5.1 起不缩到托盘）；弹窗层不拦截系统关闭。
- **拆解台**：「弹窗防意外退出」提示语在拆解台内由其自身 toast 呈现，文案与主界面一致。
