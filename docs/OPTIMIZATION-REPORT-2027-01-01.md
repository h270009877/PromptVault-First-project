# PromptVault v0.7.2 工程优化报告

日期：2027-01-01　基线提交：`0915353`　版本：仍为 `0.7.2`（未发新版本号）

依据参考图的要求完成：依赖零告警、夜间/手动 Electron 端到端覆盖率 CI、`app.js` / `store.js` 原生 ES Module 模块化、安装包体积瘦身；随后追加完成参考图第二张的 P2 项——启动时间/内存基准进手动测试清单、两处 flaky 测试改为事件驱动。全部已实跑验证。

> 后续 P2 与质量门禁补齐见 [QUALITY-GATE-REPORT-2027-01-01.md](QUALITY-GATE-REPORT-2027-01-01.md)；本报告已同步为最终构建的 zip 大小与哈希（第二轮只增补开发/测试工具、诊断日志及文档，未增加打包运行时依赖）。

## 一、结果总览

| 优先级 | 要求 | 状态 | 主要证据 |
| --- | --- | --- | --- |
| P0 | 修 `rapidocr-node` 依赖告警并扩展 `test-audit.js` | 已完成 | `package.json` overrides：fastify `5.12.10`、zod `4.6.7`；`test-audit.js` 新增 6 项依赖/锁文件/公告回归，15/15 通过；`npm audit --omit=dev` 为 0 漏洞 |
| P0 | 夜间/手动触发的 Electron E2E 子集 + 覆盖率报告 | 已完成 | `.github/workflows/e2e-nightly.yml`；`npm run coverage:e2e` 本地实测 3/3 子集通过、4 个进程 V8 覆盖率、HTML/lcov/summary 三份报告 |
| P1 | 原生 ESM 拆分 `app.js` / `store.js` + JSDoc + `// @ts-check` 渐进类型 | 已完成 | `app.js` 5785 行 → 47 行入口 + `src/renderer/app/` 9 个模块；`store.js` 3903 行 → 27 行 CJS 门面 + `src/store/` 9 个 ESM 模块；无打包器；新模块和入口共 19 个文件带 `// @ts-check` 与 JSDoc |
| P1 | 体积瘦身，zip < 300 MB | 已完成 | 最终精简 zip **218,240,096 字节（208.1 MiB）**，较基线 zip 602,074,784 字节下降 **63.8%**；三种 OCR 模型 16,189,007 → 9,334,325 字节（−42.3%）；只保留 Windows x64 CPU 所需的 ONNX 与 sharp 二进制 |
| P2 | 启动时间/内存基准进手动测试清单；2 处 flaky 测试改事件驱动 | 已完成（2027-01-01 追加） | `tools/bench-startup.js` + `npm run bench:startup`，5 次正式采样基线入 `docs/benchmarks/`；`docs/MANUAL-TEST-CHECKLIST.md` 含基准读法与记录表；`test-v041.js` / `test-trash.js` 改用 `tools/_e2e-events.js` 与 `pv:booted`、MutationObserver、真实绘制帧；无固定 sleep、无 2px 容差；全量回归还捕获并修复了自动同步 toast 覆盖断言的竞态 |

## 二、P0：依赖与回归

- `rapidocr-node@0.3.4` 把传递依赖锁在带安全公告的版本。上游暂无新版本，本批通过 `package.json` 的 `overrides` 固定：`fastify: 5.12.10`、`zod: 4.6.7`，并用 `package-lock.json` 固化实际安装树（`npm ls` 核实 fastify 5.12.10 / zod 4.6.7）。
- 同步更新 `THIRD-PARTY-NOTICES.md` 等第三方声明。
- `tools/test-audit.js` 的回归从原有检查扩展到 15 项，新增覆盖：
  - `DEPS_AUDIT_OVERRIDES_PRESENT`：根 `package.json` 的 overrides 存在且值正确；
  - `DEPS_FASTIFY_ADVISORY_FIXED`、`DEPS_ZOD_ADVISORY_FIXED`：安装版本高于公告修复线；
  - `DEPS_INSTALLED_MATCHES_LOCK`、`DEPS_NOTICES_UPDATED`：安装树与锁文件/第三方声明一致；
  - `DEPS_NPM_AUDIT_PROD_CLEAN`（有在线 audit 输出时）：生产依赖告警总数为 0。
- 单独运行 `npm audit --omit=dev --json`：metadata.vulnerabilities `{info:0, low:0, moderate:0, high:0, critical:0, total:0}`。

## 三、P0：Electron E2E 夜间/手动 CI 与覆盖率

新增文件与职责：

| 文件 | 作用 |
| --- | --- |
| `.github/workflows/e2e-nightly.yml` | `schedule: cron '0 18 * * *'`（UTC，即北京时间每天 02:00）+ `workflow_dispatch`（可填逗号分隔的子集脚本名）。Node 22、`npm ci`、运行子集并生成覆盖率；摘要写 Actions Summary；上传 `coverage/` 报告保留 14 天。 |
| `tools/run-e2e-coverage.js` | Node 包装器，默认子集 `test-v072.js,test-audit.js,test-sync.js`。通过 `NODE_OPTIONS=--require tools/coverage-preload.cjs` 注入 V8 覆盖率，完成后调用 c8 report，失败时保留日志/报告。修复了 Windows 路径反斜杠被 `NODE_OPTIONS` 当转义的问题（改用正斜杠）。 |
| `tools/coverage-preload.cjs` | 主进程与渲染进程覆盖率预加载：主进程退出前落盘；渲染窗口经 CDP `Profiler.takePreciseCoverage` 落盘到 `coverage/.v8`。 |
| `tools/coverage-summary.js` | 把 `coverage/coverage-summary.json` 转成 GitHub Actions Summary 的 Markdown 表格。 |
| `package.json` / `package-lock.json` | 新增 `coverage:e2e` 脚本与 c8 开发依赖。 |

本地与 CI 等价验证结果（2027-01-01，Windows）：

- 默认子集全部通过：`test-audit.js` 15/15（3.5s）、`test-sync.js` 47/47（5.1s）、`test-v072.js` 19/19（92.0s）；**3/3 通过，总用时 101 秒，采集到 4 个进程的 V8 覆盖率**。
- `coverage/coverage-summary.json` 总计：

| 指标 | 覆盖率 | 已覆盖 / 总数 |
| --- | ---: | ---: |
| 语句 / 行 | 46.58% | 6242 / 13398 |
| 函数 | 31.63% | 254 / 803 |
| 分支 | 53.71% | 564 / 1050 |

- 产物齐全：`coverage/index.html`、`coverage/lcov.info`、`coverage/coverage-summary.json`（`coverage/` 已在 `.gitignore`，不入库）。
- 说明：workflow 文件已落在工作区，但本批没有推送到 GitHub，因此云端 Actions 尚未实际跑过一次；本地 `npm run coverage:e2e` 已实跑验证了同一脚本、同一子集和同一报告产物。

## 四、P1：原生 ES Module 拆分（无打包器）

### 4.1 渲染层 `src/renderer/app.js`

原 5785 行单文件 IIFE 改为 **入口 + 9 个功能模块**，共 10 个 JS 文件：

| 模块 | 行数（含空行） | 职责 |
| --- | ---: | --- |
| `app.js`（入口） | 47 | 仅保留入口装配：注入跨模块回调 `coreHooks`、按原顺序调用 `init*()`、`boot()` |
| `app/core.js` | 374 | DOM 工具 `$`/`$$`/`esc`、工具元数据 `TOOLS`、可变状态与 setter、索引 `index()`/`lineById` 等、toast、拆解台桥接 |
| `app/gallery.js` | 889 | 侧栏/卡片/详情渲染、相似项、多选模型、卡片菜单、空态等 |
| `app/dialogs.js` | 525 | 通用输入/确认对话框、标签规则、文件夹/标签辅助函数 |
| `app/sync.js` | 325 | 团队同步面板、状态刷新、自动上传、发送/收取/看板 |
| `app/browsing.js` | 713 | 搜索/筛选/排序、批量操作、多选工具条、回收站、删除确认、详情文字/变量/来源链接 |
| `app/editor.js` | 872 | 编辑弹窗、标签/关键词、文字补充、参考图、分享/复制/导出、草稿转正等 |
| `app/media.js` | 890 | 图片队列/池、灯箱、旋转裁切缩放、OCR、悬浮工具条、预览操作 |
| `app/capture.js` | 785 | 快捷收录/捕获弹窗、捕获编辑与对比 |
| `app/shell.js` | 565 | 折叠高度、快捷键、粘贴、拖拽、参数设置、帮助、更新、启动 `boot()`、`pv:booted` 就绪信号 |

关键实现点：

- `src/renderer/index.html` 将 `<script src="app.js">` 改为 `<script type="module" src="app.js">`，无需任何打包器，Chromium 原生加载。
- 原来在 IIFE 顶层共享的可变变量（`let` 等）仍保留在所属模块并导出 live binding；跨模块赋值统一改写为所属模块导出的 setter，避免 ESM 导入绑定只读的问题。
- 循环依赖下直接执行顶层事件注册会触发 TDZ（临时死区）错误。把各模块顶层的 `addEventListener`、`PV.onSyncState` 等副作用集中到 `initDialogs()` / `initSync()` / `initBrowsing()` / `initEditor()` / `initMedia()` / `initCapture()` / `initShell()`，入口在**全部模块求值完成后按原顺序**调用，随后再 `boot()`。该问题由真实 Electron 端到端测试（`test-cap-extra.js`）发现并修复。
- 所有新拆出的 18 个模块及 `app.js` 入口文件首行加 `// @ts-check`，导出的公共函数/常量加 JSDoc 注释，供 VS Code/TS 做渐进类型提示；项目不引入 TypeScript 编译步骤，ESLint 用 `sourceType: 'module'` 静态解析。
- 静态测试原来按源码文本检查 `app.js` 内容，现统一通过 `tools/source-bundles.js` 按原顺序合并“入口 + 模块”源码读取，功能断言不变；涉及 `test-containment.mjs`、`test-v052/v060/v061/v062/v063/v064/v070/v071/v072.js` 等。

### 4.2 本地存储层 `src/store.js`

原 3903 行 CommonJS 单文件改为 **CJS 兼容门面 + 9 个原生 ESM 内部模块**，共 10 个 JS 文件：

| 文件 | 行数（含空行） | 职责 |
| --- | ---: | --- |
| `src/store.js`（CJS 门面） | 27 | `module.exports = require('./store/index.js')` 兼容导出，主进程/旧调用方/全部现有测试无需改动加载方式 |
| `src/store/package.json` | — | `{"private":true,"type":"module",...}`，让 `src/store/*.js` 原生按 ESM 执行 |
| `store/index.js` | 33 | 汇总导出公共 API |
| `store/state.js` | 72 | 共享运行时可变状态与 setter（live binding + setter 约定） |
| `store/base.js` | 352 | 基础工具、路径、ID、路径安全等 |
| `store/catalog.js` | 509 | 素材包/文件夹/标签等目录与公共数据 |
| `store/library.js` | 495 | 素材库/图片资产/文件等 |
| `store/rounds.js` | 537 | 轮次、输出/参考图、定稿等 |
| `store/persistence.js` | 884 | 数据库读写、迁移、保存、回收站等持久化 |
| `store/sync.js` | 852 | 团队同步、配置、收发、看板等数据层 |
| `store/sharing.js` | 291 | 分享快照/HTML 导出等 |

实现与兼容性：

- `src/store.js` 仍为 CommonJS，`require('./store')` 在 Electron 45 自带 Node（支持同步 `require(esm)`）与测试用 Node 下都正常；全量测试与打包后 OCR/帮助验证均通过，证明主进程加载正常。
- 模块内部通过 `createRequire(import.meta.url)` 加载 Electron/Node 内置及第三方 CJS 依赖；`__dirname` 等路径基准改为 `import.meta.url` 推导，保持原 userData/PromptVault-data 路径不变。
- 同样采用 setter 处理跨模块对可变状态的写入；共享 `dirtyPacks`/`db` 等数据对象仍是同一引用，行为不变。
- 所有 9 个内部模块首行加 `// @ts-check` 并补 JSDoc 类型说明。
- 相关静态测试同样改为通过 `tools/source-bundles.js` 合并读取全部门面与内部模块。

## 五、P1：体积瘦身

### 5.1 最终产物

- 最终分发压缩包：`dist/PromptVault-0.7.2-免安装目录版-精简版.zip`
  - 大小 **218,240,096 字节 = 208.1 MiB**，目标 < 300 MB（按 MiB 或 MB 均满足）；
  - 解压目录：`dist/PromptVault-0.7.2-免安装目录版-精简版/`，156 个文件，**488,182,120 字节 = 465.6 MiB**；不包含运行测试产生的 `PromptVault-data`（首次启动自动初始化全新数据）；
  - SHA-256：`50721939a3227c9b8b32c2b66cd6f4964f1950ee7b75bd5b9c3686e2d98395d6`（同名 `.sha256` 文件也在 `dist/`）。
  - 压缩包已重新解压到独立目录，再从解压出的 EXE 跑打包态验证：OCR 18/18、帮助手册 7/7 全部通过。
- 同步保留可运行目录 `dist/win-unpacked/`（已移除验证用数据）。旧的大体积归档保留未删，便于对比。
- 基线对比：优化前 `dist/…免安装目录版.zip` 为 602,074,784 字节（约 574.2 MiB；含旧测试运行生成的 `PromptVault-data`）。最终包 **−383,834,688 字节，−63.8%**；即使不看旧数据，剔除多余执行后端、量化模型与平台二进制后干净目录也下降到 465.6 MiB。

### 5.2 裁掉不需要的 ONNX 执行后端

- `package.json` 的 `build.files` 排除：
  - onnxruntime-node 的 darwin / linux / win32-arm64 原生库；
  - win32-x64 的 DirectML 执行后端 `DirectML.dll`、`dxcompiler.dll`、`dxil.dll`；
  - `@img/sharp-*` 除 `win32-x64` 外的 darwin / linux / linuxmusl / freebsd / wasm32 / arm64 / ia32 等平台包。
- `src/ocr.js` 创建 ONNX session 时显式指定 `executionProviders: ['cpu']`，不依赖 DirectML；win32-x64 只解包 CPU `onnxruntime.dll` + `onnxruntime_binding.node`，`@img` 只剩 `colour` 与 `sharp-win32-x64`。

### 5.3 OCR 模型量化

- 新增维护脚本 `tools/quantize-ocr-models.py`（使用 onnxruntime 量化工具），模型仍随程序离线内置，不需要首次联网下载。

| 模型 | 优化前（字节） | 优化后（字节） | 比例 |
| --- | ---: | ---: | ---: |
| `ch_PP-OCRv4_det_mobile.onnx` 检测 | 4,745,517 | 1,327,869 | 28.0% |
| `ch_PP-OCRv4_rec_mobile.onnx` 识别 | 10,857,958 | 7,775,486 | 71.6% |
| `ch_ppocr_mobile_v2.0_cls_mobile.onnx` 方向分类 | 585,532 | 230,970 | 39.4% |
| 合计 | 16,189,007 | 9,334,325 | 57.7%（−42.3%） |

- 量化策略：det / cls 采用全量 QUInt8 per-channel；rec 只量化对精度敏感的 MatMul 为 QUInt8（其余保持 FP32，避免整网量化对中文识别准确率影响过大）。`src/ocr-models/README.md` 记录了量化方式、复现步骤与验证方法；模型原始版权/许可声明保留。
- 打包态 OCR 回归（真实加载解包后的模型，不是开发环境模型）18/18 通过：`PACKAGED_OCR_RUNS`、`PACKAGED_OCR_RECOGNIZES_CHINESE`、`PACKAGED_OCR_MODELS_FROM_UNPACKED` 等，中文示例行识别正常；耗时约 1.7–2.0 秒/次，与优化前同量级。
- `tools/verify-ocr-packaged.js` 增加模型量化/依赖裁剪校验（ONNXRUNTIME 只剩 win32-x64、无多余 @img、ASAR 不含 tools/preview/外平台二进制、模型来自 unpacked 等）。

## 六、P2：稳定性、测试质量与启动/内存基准（2027-01-01 追加）

### 6.1 两处 flaky 测试改为事件驱动

| 问题 | 根治方式 |
| --- | --- |
| `test-v041.js`：图片池用 `getBoundingClientRect().top` + 2px 容差分组；`.pool-slot:hover { transform: translateY(-1px) }` 只改变视觉位置，导致偶发拆行。测试大量 `await sleep(...)` 盲等；此外后台团队自动上传的 toast 可能瞬时覆盖刚出现的图片池 toast，使按「当前 toast 文本」断言偶发失败。 | 行分组改读 `offsetTop` / `offsetParent`（布局事实，不受 transform 影响），删除 2px 容差；用 `waitForMainWindow` / `waitForBoot` 等真实就绪事件、`waitFor` 条件满足即返回、`nextPaint` 等两个 `requestAnimationFrame`；保存/删除等直接 `await` 产品 `window.pv` Promise。toast 断言改为在页面内挂 `MutationObserver` 记录本次操作期间出现过的每条 toast 文本（`window.__pvToastLog`），条件只等图片池槽位/行数变化，再断言目标提示确实出现过，不依赖它没有被后台同步提示覆盖；不改产品提示或同步行为。 |
| `test-trash.js`：`reload()` 只等 `did-finish-load` + 固定等待，随后脚本过早点击 `null`；其它步骤也靠固定毫秒数。 | `reloadAndWait` 同时等 `did-finish-load` 与产品 `pv:booted`；DOM/落盘状态用页面内 `MutationObserver` 驱动 `waitFor`，点击后等实际状态出现，不再猜时机。 |

支撑实现：

- **产品就绪信号**：`src/renderer/app/shell.js` 的 `boot()` 真实 `renderAll({forceTop:true})` 及首次启动收尾完成后，设置 `document.documentElement.dataset.pvBooted = '1'` 并 `window.dispatchEvent(new CustomEvent('pv:booted'))`。只用于协调测试，不改变界面/数据行为；不再依赖 `window.__pvDebug` 等调试挂载的时机。
- **测试专用工具** `tools/_e2e-events.js`（不属于产品运行时）：

  | API | 驱动源 |
  | --- | --- |
  | `waitEvent(emitter,event,timeout,label)` | 主进程 `EventEmitter` 的真实事件 |
  | `waitForMainWindow(mainMod,timeout)` | `browser-window-created` + `setImmediate(getter)`，兼容 main.js 的异步创建 |
  | `waitForLoad(webContents)` | `did-finish-load` |
  | `reloadAndWait(webContents)` | 先订阅 `did-finish-load`，reload 后 `waitForBoot` |
  | `waitFor(webContents,expr,timeout)` | 页面内 `MutationObserver`（childList/attributes/characters/subtree）+ `pv:booted` 事件；条件成立立即 resolve |
  | `waitForBoot(webContents,timeout)` | `dataset.pvBooted==='1'`（先 `waitFor`） |
  | `nextPaint(webContents)` | 连续两次 `requestAnimationFrame` |

  所有超时 `setTimeout` 只用于失败保护（`EVENT_TIMEOUT` / `waitFor` 返回 false），不作为成功路径的等待手段；成功路径无固定毫秒数 `sleep`。两个测试文件已清理原 `sleep` 辅助函数与定时轮询（`waitFor(...sleep(80))`）。
- 开发约定已写入 `CONTRIBUTING.md`（Electron 自检必须事件驱动、几何断言用稳定布局事实、不得用容差掩盖视觉过渡）；新增或修改测试可复用 `_e2e-events.js`。
- 回归：改后两项连跑 3 轮均 `2/2` 通过（`test-trash.js` 约 9 秒、`test-v041.js` 28/28 约 14 秒）；最终全量回归 53/53 再次通过。这是对审计报告 BUG-04 / BUG-05 的彻底修复，`verify-help-packaged.js` 的启动轮询上轮已改为等待真实窗口事件。

### 6.2 启动时间 / 内存基准脚本

- 新增 `tools/bench-startup.js`，npm 脚本 `bench:startup`（`node tools/bench-startup.js`）。
- 隔离性：每次采样以 `ELECTRON_RUN_AS_NODE=1` 的运行时直接 spawn `node_modules/electron/dist/electron.exe tools/bench-startup.js --self-test --user-data-dir=<新建临时目录>`，由真实 `src/main.js` 自检模式启动完整 Electron（Browser/GPU/Utility/renderer），不触碰真实 `PromptVault-data/`；采样结束后清理临时目录（`_testdir` 约定）。
- 默认 1 次预热 + 3 次正式采样；参数：`--runs 1..20`、`--warmup 0..5`、`--json`（标准输出只含可解析 JSON）、`--out <路径>`（完整明细写文件）；退出码 0 成功、2 参数错误、超时/加载失败非 0。
- 指标：

  | 指标 | 定义 |
  | --- | --- |
  | `startupMs` | Electron 进程创建（`Date.now()-process.uptime()*1000`）→ 渲染层 `pv:booted` 事件（boot 完成、可交互） |
  | `appReadyMs` / `domReadyMs` / `didFinishLoadMs` | 进程创建 → 主进程 `app ready` / 导航 `domContentLoadedEventEnd` / `did-finish-load` |
  | `visibleMs` | 进程创建 → `showMain()` 后主窗口完成两个真实绘制帧（首次可见） |
  | `wallMs` | 父进程观察的 spawn → 子进程回报结果墙钟 |
  | `mainRssMB` | 主进程 `process.memoryUsage().rss`（Electron 内存单位为 KB 换算） |
  | `mainWindowWorkingSetMB` / `ballWindowWorkingSetMB` / `rendererWorkingSetMB` | 对应 renderer 进程 working set（主窗 / 悬浮球 / 主界面） |
  | `totalWorkingSetMB` | `app.getAppMetrics()` 全部 Electron 进程 working set 之和（含 Browser/GPU/Utility/renderers） |

- 这是**开发态启动基线**（工作区源码、非安装器），用于同机趋势，不与打包版首次解压启动的绝对值比较。
- 2027-01-01 实跑：预热 1 次 + 正式 5 次（`--runs 5 --warmup 1 --out docs/benchmarks/startup-baseline-2027-01-01.json`），退出码 0。环境 Electron 45.8.2 / Chrome 156.0.8078.159 / Node 24.24.0 / win32-x64 / i7-12700K 20 逻辑核 / 130813 MB。基线存档含环境、每轮原始值、各进程明细，共 11,886 字节。

  | 指标（正式采样中位数） | 实测 |
  | --- | ---: |
  | `startupMs` | 2178.8 ms |
  | `visibleMs` | 2309.2 ms |
  | `appReadyMs` | 1482.8 ms |
  | `domReadyMs` / `didFinishLoadMs` | 1915.8 ms / 1915.8 ms |
  | `wallMs` | 2402 ms |
  | `mainRssMB` | 192.5 MB |
  | `mainWindowWorkingSetMB` | 129.5 MB |
  | `ballWindowWorkingSetMB` | 90.0 MB |
  | `rendererWorkingSetMB` | 219.9 MB |
  | `totalWorkingSetMB`（5 个进程） | 626.3 MB |

  正式采样波动范围：`startupMs` 2008.3–2395.8 ms、`visibleMs` 2142.3–2513.8 ms、`mainRssMB` 169.9–196.7 MB、`totalWorkingSetMB` 525.7–648.3 MB。内存受系统负载/回收影响明显，脚本不把绝对瞬时值硬编码为失败门槛。
- 手动测试清单新增 `docs/MANUAL-TEST-CHECKLIST.md`：发版前自动化基线、基准执行步骤/参数与读法、参考基线与记录表、同一机器 20% 退化的人工复查线、安装启动体验、核心功能、图片与 OCR、同步异常、打包体积复核。README / CONTRIBUTING / ARCHITECTURE 同步说明，`package.json` 新增 `bench:startup`（npm 脚本本身不需要新依赖）。

## 七、验证记录

以下均在本机 2027-01-01 的最终源码上实跑（Windows 10，Electron 45.8.2，bundled Node）：

| 验证 | 结果 |
| --- | --- |
| 全量回归 `node tools/run-all.js` | **53/53 套件通过，用时约 877 秒，退出码 0**。覆盖 app/store 拆分、P2 事件驱动与 toast 观察器修复后的全部 Electron UI 测试、单测、静态约束；此后只清理一条新增脚本的未使用变量并更新文档。 |
| 覆盖率入口 `npm run coverage:e2e` | **3/3 通过，101 秒，4 个进程 V8 数据**；覆盖统计见第三节。 |
| ESLint `npm run lint` | **0 errors，39 warnings**（均为原有遗留脚本/拆解台未使用变量等非阻断 warning）；新模块无 lint 错误。 |
| 工具语法 `npm run lint:tools` | 检查 66 个脚本，0 个语法错误 |
| `npm audit --omit=dev --json` | 0 个漏洞（总生产依赖） |
| 打包态 OCR `node tools/verify-ocr-packaged.js <解压后EXE>` | **18 passed, 0 failed** |
| 打包态帮助 `node tools/verify-help-packaged.js <解压后EXE>` | **7 passed, 0 failed** |
| 精简 zip 完整性 | 最终重建并重新压缩，解压得 156 文件；从最终 zip 的独立解压目录运行上述两项打包态验证全部通过（OCR 18/18，6.0 秒；帮助 7/7） |

补充说明：

- 打包验证脚本运行时会在 EXE 所在目录创建 `PromptVault-data`（测试缓存/数据）。最终重建后先验证 `win-unpacked`，再清理旧精简目录残留及运行数据、从干净构建复制并重压 zip，最后从 zip 的独立解压目录复验；交付的 `win-unpacked` 与精简目录均不含 `PromptVault-data`。重新执行验证脚本后若还要分发，请再次排除/删除 `PromptVault-data`。
- 本次没有升级版本号（仍 0.7.2），也没有提交 git commit；改动都在工作区。CI workflow 需推送到 GitHub 后才会按定时/手动触发实际运行。
- 相关文档同步更新：`README.md`、`docs/ARCHITECTURE.md`、`CONTRIBUTING.md`、`CHANGELOG.md`、`THIRD-PARTY-NOTICES.md`、`src/ocr-models/README.md`。

## 八、常用命令

```powershell
npm ci
npm run lint
npm run lint:tools
npm run bench:startup    # 启动时间/内存基准（临时 userData；可加 -- --runs 5 --warmup 1 --out 文件）
npm test                 # 全量 Electron 端到端 + 单元/静态回归，约 15 分钟
npm run coverage:e2e     # 默认夜间子集 + 覆盖率报告（coverage/）
npm run dist             # 生成 dist/win-unpacked 可运行目录（electron-builder --win dir --x64）
node tools/verify-ocr-packaged.js dist/win-unpacked/PromptVault.exe
node tools/verify-help-packaged.js dist/win-unpacked/PromptVault.exe
```

精简分发包由验证后的 `dist/win-unpacked`（不含 `PromptVault-data`）复制为 `dist/PromptVault-0.7.2-免安装目录版-精简版`、附使用说明后压缩为同名 zip。

发版前的人工检查（含启动/内存基准的步骤、读法与记录表）按 `docs/MANUAL-TEST-CHECKLIST.md` 执行。
