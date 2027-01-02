# PromptVault 更新日志

> 本文件收录各版本的发布记录；v0.5.0 之前的条目为原文迁移（其中的旧测试路径、旧截图名仅作历史参考）。
> 相关文档：[README](README.md) · [架构说明](docs/ARCHITECTURE.md) · [贡献指南](CONTRIBUTING.md) · [第三方代码与版权声明](THIRD-PARTY-CODE.md) · [第三方组件声明](THIRD-PARTY-NOTICES.md)

## v0.8.5 弹窗防意外退出模块（2027-01-02）

> 新增独立模块【弹窗防意外退出】：所有弹窗不再因点到窗口外空白而关闭，改为 5 秒抖动警示；只有点右上角 ✕、弹窗内「取消 / 完成」等按钮、按 Esc，或关闭整个程序窗口（Alt+F4 / 任务栏）才退出。数据格式与核心功能不变。详见 [v0.8.5 交付记录](docs/RELEASE-0.8.5-2027-01-02.md)。

- **全弹窗统一防护**：主界面所有弹窗（快速捕获、编辑轮次、偏好设置 / 快捷键速查 / 团队协作、剪贴板盒子池、新建文件夹、轮次对比、删除确认、标签规则）以及拆解台里的历史版本等弹窗，点到窗口外空白不再关闭。此前只有快速捕获是抖动提示，其余弹窗会被误点关闭。
- **5 秒抖动警示**：点到空白时弹窗卡片播放 `pvGuardShake` 抖动动画（0.5 秒 × 10 次 = 5 秒）并带红色光晕，顶部提示「已开启「弹窗防意外退出」：点窗口外的空白不会关闭，请点右上角 ✕ 或按 ESC 关闭」；连续点空白会重新计时 5 秒。
- **明确的退出方式**：右上角 ✕、弹窗内「取消 / 完成 / 知道了」等按钮、按 Esc（快速捕获自 v0.8.5 起也可用 Esc 关闭，此前只抖动）、关闭整个程序窗口（Alt+F4 / 任务栏关闭，主进程统一彻底退出）。弹窗内部操作不受影响。
- **独立模块与实现**：主界面新增 `src/renderer/app/modal-guard.js`（入口 `initModalGuard` 统一接管所有 `.modal-mask` 遮罩；`closeModal` 时收掉抖动），拆解台新增同规格 `src/renderer/splitter/src/modal-guard.js` 并收录进 `pvsplitter://` 资源白名单；旧的 `capture.js` 遮罩点击关闭逻辑移除，`shell.js` 的 Esc 分支改为关闭快速捕获。
- **测试与版本**：新增 `tools/test-v085.js`（21 项：静态接线，偏好设置 / 快速捕获 / 新建文件夹 / 盒子池 / 拆解台历史版本等弹窗的遮罩点击不关闭 + 抖动动画参数 + 5 秒计时 + ✕ 与 Esc 关闭）；`tools/test-v041.js` 同步到新行为（29 项）；版本、应用内更新说明、内置手册、README、架构说明同步到 v0.8.5。

## v0.8.4 自动更新（2027-01-02）

> 在「检查更新」之后补上真正的自动更新：用户确认后下载官方更新包、校验、解压，退出后自动替换程序文件并重启；`PromptVault-data` 数据保留。仍不做后台静默更新，启动与日常使用不联网。详见 [v0.8.4 交付记录](docs/RELEASE-0.8.4-2027-01-02.md)。

- **下载并更新**：设置脚注「检查更新」发现更高正式版后出现「下载并更新 vX.Y.Z」按钮；点击后主进程会再次确认最新正式版并弹出系统确认框（显示新版本、约多少 MB、保留数据），确认才开始下载。下载中按钮显示百分比进度并可点「取消」；「打开发布页」手动下载通道保留。
- **强制校验与安全解压**：只接受官方仓库 `releases/download/` 前缀且文件名与版本一致的 https 地址；下载大小上限 400 MiB、流式写入阶段目录、限时与可取消；校验值优先取 GitHub API 资产 `digest`（`sha256:…`），否则读取官方 `.sha256`，两者都没有则拒绝自动更新；SHA-256 不符立即删除下载文件。解压前用系统 `tar.exe` 校验 zip 条目（单一顶层目录、无绝对路径 / 上跳 / 符号链接，必须含 `PromptVault.exe` 与 `resources/app.asar`），解压到与软件目录同级的隐藏阶段目录 `.promptvault-update-<版本>`。
- **退出后替换、失败回滚**：主进程启动脱离的替换脚本并在 1.5 秒后退出；脚本最多等旧进程 90 秒，把旧程序文件（除 `PromptVault-data` 外）移入阶段目录备份，再把新版本移入原目录并启动新版，最后清理阶段目录。替换中途失败会用备份还原并重新打开旧版；缺少新版主程序时不动旧目录。日志写入系统临时目录 `PromptVault-update.log`。
- **边界**：仅支持 Windows x64 免安装目录版（打包后的 `PromptVault.exe` 所在目录，且目录可写）；开发/自检模式直接拒绝、不触网；未签名与首次 SmartScreen 提示不变；只替换当前软件目录、不做跨目录升级。
- **测试与版本**：新增 `tools/test-updater.mjs`（10 项：URL/计划校验、digest 优先与 `.sha256` 回退、流式下载与全部拒绝分支、zip 条目安全、真实 `tar.exe` 打包解压、真实替换脚本的保留数据与失败不破坏旧目录）与 `tools/test-v084.js`（真实 Electron：按钮默认隐藏、不溢出、自检拒绝、进度订阅 API）；版本、应用内更新说明、内置手册、README、SECURITY、架构说明、SBOM 与第三方声明同步到 v0.8.4。

## v0.8.3 主动检查更新 · 发布就绪校验（2027-01-02）

> 偏好设置底部署名栏增加完全主动的「检查更新」，并补充代码签名发布就绪／真实验签工具。核心阅读、OCR、团队同步仍可离线；不引入常驻联网、静默下载或自动安装。

- **只读检查正式更新**：只有用户在「偏好设置 → 参数设置」脚注点击「检查更新」时，主进程才向固定官方仓库 `h270009877/PromptVault-First-project` 的 GitHub Releases 查询一次；启动、轮询与自检均不联网。版本用纯语义比较给出可更新 / 已是最新 / 本地领先；结果只暴露清理、限长后的正式版本说明及官方允许的下载／校验链接，不自动下载、解压或执行任何远端内容，不写入用户数据。
- **网络失败不拖累离线功能**：默认 8 秒超时（可注入测试）、响应上限 512 KiB（按字符计算，只解析受信结构），校验草稿／预发布、版本格式、文本长度及 `github.com` 官方发布下载前缀；遇到限流、404、超时、非法响应时给出可重试提示并恢复按钮，界面保留在脚注内，不遮挡紧凑窗口。
- **签名就绪与验签**：新增只读 `release:sign-check`（可用 `--require` 作为发布闸门）检查签名凭据环境变量是否就绪且不输出密钥；新增 `verify-signature.ps1` 对目录版 EXE 或 ZIP 内 EXE 查询真实 Authenticode 状态。没有真实受信证书时仍明确标记未签名，不生成自签名包冒充正式签名；不会收费购买证书，也不冒充已实现自动更新。
- **提前退出的真正回归**：新增真实 Electron 启动的 `test-early-quit.mjs`，在应用未 ready 时退出并保留覆盖率数据；修复 `globalShortcut` 仅在 ready 后注销的防护。CI 与夜间全量的分支覆盖率门槛由 65% 提升为 **70%**，并把新增更新检查、页脚溢出/无障碍与早期退出回归纳入自动发现。
- **版本与物料**：package/lockfile、应用内版本与更新说明、设置品牌／底栏、内置手册、SBOM 与第三方声明同步到 v0.8.3；数据格式、业务 IPC、离线核心行为不变。验证数据与真实边界见 [v0.8.3 交付记录](docs/RELEASE-0.8.3-2027-01-02.md)。

## v0.8.2 偏好设置整合 · 全局单实例保护（2027-01-02）

> 按参考图把「参数设置」「快捷键速查」「团队协作」三个独立弹窗合成一个带分类侧栏的偏好设置窗口；同时保证同一电脑只运行一个 PromptVault 实例。数据格式未变，无需迁移。

- **一个窗口、三个分类**：顶栏设置按钮打开统一的「偏好设置」，默认进入「参数设置」；顶栏快捷键按钮 / `?` 直达「快捷键速查」，底栏「团队」直达「团队协作」。左侧分类胶囊带图标、标题与说明，右侧只显示一个面板；支持 `↑↓←→` 循环、`Home/End` 到首尾。右上角 ✕、各分类底部「完成」与 `Esc` 关闭整个窗口。
- **功能与数据完整保留**：参数页保留三项行间距、恢复默认、团队共享文件夹配置、开发者信息；快捷键页保留原四组速查条目，改为双栏可滚动；团队页保留署名、共享位置状态、立即收取 / 发送 / 导出看板、自动同步开关、版本不一致 / 回执 / 动态。旧控件 id、存储键、IPC 与业务逻辑不变；旧版小型 / 窄屏断点也兼容。
- **引导文案同步更新**：所有“未设置共享文件夹”的提示、底栏悬浮提示、toast 与团队页页脚均指向「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」，不再指向已被合并的旧弹窗。
- **单实例跨目录生效**：正式实例先以系统临时目录的固定 `PromptVault-single-instance-lock` 为命名空间申请 Electron 单实例锁，成功后才把 userData 等切回软件目录的 `PromptVault-data`。换解压目录、不同版本副本或便携启动都不能再开分身；第二个进程退出并唤醒首个主窗口。自检使用独立临时目录，保留并行。**边界**：v0.8.2 之前的历史版本使用自己的目录锁，不参与新锁，更新后请统一用 v0.8.2 的启动入口。
- **标准输出断管保护**：主进程最早加载 `src/stdio-guard.js`，仅吞 stdout / stderr 的 `EPIPE` 并防重复安装，其它错误仍抛出；避免终端/父进程提前退出时因日志断管弹主进程错误框。
- **验证与物料**：新增统一的偏好设置真实窗口回归、标准流保护纯 Node 回归与真实跨目录双进程单实例验证。操作手册、README、架构说明、第三方声明与 SBOM 同步到 v0.8.2。

## v0.8.1 退出清理修复（2027-01-01）：Windows 通知区域托盘残影

> 用户反馈：软件退出后通知栏里的图标仍然残留，鼠标经过时才消失。根因、修复机制、回归和打包复验见 [docs/BUGFIX-2027-01-01-TRAY-GHOST.md](docs/BUGFIX-2027-01-01-TRAY-GHOST.md)。

- **托盘异步销毁宽限期**：`before-quit` 先 `tray.destroy()` 并解除引用，隐藏自有窗口、清理定时器/快捷键/OCR/句柄守护；拦截首次退出并等待 **300ms**，让 Windows Explorer 处理 `Shell_NotifyIcon(NIM_DELETE)` 后再第二次 `app.quit()`。重复 `app.quit()` 共用同一个定时器，不会提前放行；`will-quit` 再做一次幂等兜底。
- **可测的修复**：`tools/test-quit.js` 用真实 Electron `Tray` 记录 `destroy()` 与 `will-quit` 时间戳，新增两项断言验证系统关闭（Alt+F4/close）与标题栏退出两条路径都只销毁一次且在销毁后至少 220ms 才真正退出；总回归 **5/5**。隐藏到悬浮球路径仍保持后台常驻。
- **版本同步**：`0.8.1` 写入 package/lockfile、应用内版本与更新说明、内置手册、第三方声明和 SBOM；数据格式不变，可直接覆盖程序文件并保留 `PromptVault-data`。

## v0.8.0 正式发布（2027-01-01）：可重复验证的发布候选

> 本轮针对付费项之外的未满分项：真实发布、CI 真跑、类型门禁、覆盖率、警告清理、大数据内存与压力基准。完整验收数据与已知边界见 [docs/RELEASE-0.8.0-2027-01-01.md](docs/RELEASE-0.8.0-2027-01-01.md)。数据格式未迁移；GitHub Release 产物与本工作区最终 zip 同源。

- **真实发布链路**：源码提交并推送到 `h270009877/PromptVault-First-project`，GitHub Actions 真跑 lint / typecheck / 单元 / E2E / 覆盖率门禁，最终提交的 CI 与 nightly 入口均通过；版本由 0.7.2 正式升为 **0.8.0**（package、lockfile、应用内版本/更新日志、操作手册、SBOM 同步），GitHub Release 提供免安装精简 zip 与 SHA-256。
- **类型门禁补全**：`tsconfig.json` 纳入之前漏掉的 `splitter/` 子项目，修掉其 14 个 `checkJs` 错误；`npm run typecheck` 覆盖 main/preload/renderer/store/tools/splitter 全链路，0 error。
- **ESLint 零告警**：清理 `tools/` 中 33 个未使用变量/引入等历史 warning，`npm run lint` 从 40 problems 降到 **0 error / 0 warning**；`lint:tools` 检查由 70 个同步为全部工具（含新增基准/测试）。
- **覆盖率真正回到 65%+**：新增 8 个纯 Node 回归文件（splitter-core、templates、compiler、keywords、pure-renderer、small-branches 等），分支覆盖从 R2 的 63.43% 提到 **65.82%**（官方全量）；目标 70% 尚未达到，行覆盖 ≥85% 同时保持；CI 与夜间任务加入 `--min-branches 65`。
- **大数据压力与实际内存优化**：新增 `tools/bench-large-data.js`（独立生成 500 包 ×2 轮 ×1000 图，启动→可交互→加载全部卡片计时和全进程内存），纳入手动清单。对 `#gallery > .card` 启用 `content-visibility:auto` 跳过屏幕外卡片渲染；同机优化前后基准显示加载全部 500 卡后 working set **606.2 → 561.1 MB（−45.1 MB / −7.4%）**，加载耗时 **302.5 → 181.5 ms（−40%）**，启动时间未回退（中位数 2937.6 → 2648.9 ms）。常规 3 样本基准与大数据样本归档到 `docs/benchmarks/`。
- **CI 安装/文档一致性修复**：`package.json` engines 要求 Node ≥24 与 rapidocr-node 对齐、`postinstall` 拉取 Electron 二进制供 E2E 使用；`gen-third-party-notices` 仅按 lockfile 判定 Windows 实装依赖（排除其他平台可选包），`--check` 在 Linux CI 与 Windows 本地结果一致；生成器与检查统一忽略换行差异、重新生成 SBOM/声明。
- **已知边界（未冒充完成）**：代码签名证书、electron-updater 自动更新、付费商店/公证、云端托管与大团队权限不在本轮非付费范围；Windows 10 上 EXE 仍可能触发 SmartScreen 首次提示，版本升级仍需下载新 zip 覆盖程序目录（保留 `PromptVault-data`）。

## v0.7.2 稳定性修复（2027-01-01 第三轮）：输入法 TSF 注入句柄泄漏 · 主进程句柄守护

> 用户反馈「每隔约 10–15 分钟自动关闭软件」。详细取证、对照实验、安全边界与最终验收见 [docs/BUGFIX-2027-01-01-HANDLE-GUARD.md](docs/BUGFIX-2027-01-01-HANDLE-GUARD.md)。版本仍为 0.7.2，不迁移用户数据。

- **根因定位**：主进程启动约 25 秒后开始以约 32 个/秒持续泄漏自身 `Process`（访问掩码 `0x1400`）与 `Token`（`0x8`）句柄；无干预 15 分钟浸泡主进程句柄达 30,273 个。对照发现同机经典 Win32 程序（Notepad、charmap）出现同样成对增长，而纯 Node 不增长；Electron 版本、GPU/沙箱/崩溃上报/IME 开关均不能阻止，结合已加载的万能五笔 `wnTSF`，判断为本机输入法 TSF 注入导致的 GUI 进程句柄泄漏。原始“自动关闭”没有留下崩溃日志，15 分钟内实验进程仍存活，因此本修复消除已证实的资源枯竭根因并做软件侧兜底。
- **主进程自愈守护**：新增 `src/handle-guard.js`（koffi `3.6.0` 调用 `NtQueryInformationProcess` / `NtQueryObject`），每 30 秒清理**仅匹配泄漏指纹**的句柄：启动基线句柄永久豁免、存活满 45 秒、Process/Token 两类各自达到 64 个、每轮最多 2,048 个；关闭后从跟踪表移除防止句柄号复用误伤。`src/main.js` 启动时 `start()`、退出时 `stop()`；事件写既有诊断日志；设置 `PROMPTVAULT_DISABLE_HANDLE_GUARD=1` 可关闭。非 Windows / 原生库不可用会安静降级，不阻塞启动。
- **回归与构建**：`tools/test-handle-guard.mjs`（`npm run test:guard`）纯逻辑 + 真实 Win32 API **6/6** 通过（真实打开 80 对同指纹句柄并全部清除）。打包版实测第 90 秒清除 274 个、第 150 秒清除 966 个，失败 0，进程继续响应；开发态 171 秒内三次清理 284 / 1,103 / 1,405 个，句柄由线性增长变为约 2,600–3,900 的有界锯齿。koffi 原生模块已加入 `asarUnpack` 并进入最终包。
- **依赖与物料**：`koffi@3.6.0` 为 MIT 生产依赖；`npm run notices` 重建第三方声明（运行时组件 104 个），`npm run sbom` 重建 `docs/sbom.cdx.json`（129 个组件、130 条关系）并通过 `--check`。
- **最终验证与交付**：修复后实例连续运行 15 分 33 秒，29 次清理共关闭 28,087 个泄漏句柄、失败 0，主进程结束时句柄 3,222；ESLint 0 errors / 39 个原有 warning，`typecheck` 与 `lint:tools`（71 个脚本）通过。重建后打包态 OCR 18/18、帮助 7/7。最终 zip **218,964,582 字节（208.8 MiB）**、231 个文件，解压目录 490,768,969 字节 / 231 个文件；SHA-256 `766b0674b619b45ef388294b69748fbe77959bde0e3f57395b7c791db30adbd2`。已从最终 zip 独立解压复验 OCR 18/18、帮助 7/7。

## v0.7.2 质量门禁补齐（2027-01-01 第二轮）：类型门禁 · 崩溃诊断与自愈 · 全量覆盖率 · SBOM · 基准对比

> 针对上轮评分中未满分项目；不改变用户数据格式、界面行为或对外 API，版本仍为 0.7.2。完整数据见 [docs/QUALITY-GATE-REPORT-2027-01-01.md](docs/QUALITY-GATE-REPORT-2027-01-01.md)。

- **工程架构·类型门禁真正可执行**：新增 TypeScript `5.9.3` 开发依赖、`tsconfig.json`（`allowJs`+`checkJs`+`noEmit`）与 `src/types.d.ts`，`npm run typecheck` 把 `src/**/*.js`（旧拆解台 splitter 暂除外）纳入静态检查；修复 store 可选值展开、main/renderer 空值、事件参数等类型问题，不关闭 checkJs、不用 `@ts-nocheck`。`tsc` 退出码 0 / 0 条错误；CI 与夜间 workflow 均接入。
- **稳定性·本地诊断日志**：新增 `src/diagnostics.js`，在隔离的 `PromptVault-data/logs/diagnostics/diagnostics.log` 写 JSON 行（默认 1 MiB 轮转、保留 3 份历史、写入失败吞掉、不含素材/剪贴板/提示词正文）；`src/main.js` 接入 `uncaughtExceptionMonitor`、`unhandledRejection`、`child-process-gone`、IPC 失败、`did-fail-load` 与关键启动失败记录。
- **稳定性·渲染进程自动恢复**：`render-process-gone` 记录原因/退出码，窗口同一 `webContents` 30 秒冷却内最多自动 `reload()` 一次，避免崩溃循环；`unresponsive`/`responsive` 留作卡顿取证。`tools/test-diagnostics.mjs` **22/22**；真实 Electron 的 `tools/test-resilience.js` 崩溃后自动恢复 **14/14**。
- **测试质量·全量覆盖率与门禁**：`npm run coverage:e2e` 默认自动发现并运行全部 **55/55** 套件（914 秒，56 个进程的 V8 数据），最终总覆盖率 **行/语句 87.30%（13,869/15,886）、函数 89.07%（832/934）、分支 63.43%（3,886/6,126）**。`run-e2e-coverage.js` 新增 `--fail-on-coverage` / `--min-lines`（默认 85），实测低于阈值返回 1、达标返回 0；PR `ci.yml` 的 Windows E2E 启用 ≥85% 行覆盖率门禁并上传报告，夜间任务默认全量、超时 60 分钟并加 typecheck。
- **安全与合规·可校验 SBOM**：新增 `tools/gen-sbom.mjs` 与 `npm run sbom` / `sbom:check`，由 lockfile 生产依赖闭包生成 CycloneDX 1.5 `docs/sbom.cdx.json`：根 `prompt-vault@0.7.2`、108 个组件（required 81 / optional 27）、PURL、licenses、SHA-512 哈希、externalReferences、properties 安装路径及 109 条依赖关系；稳定可复现，CI 校验与 lockfile 一致；`npm audit --omit=dev` 仍 0。
- **性能与分发·基准可对比**：新增 `tools/bench-compare.mjs`（`npm run bench:compare -- 基线.json 新.json`），逐项比较启动/可见/主进程与全进程内存等 11 项中位数的差值与百分比；默认只报告，`--json` 可机读，`--fail-on-regression --max-startup-pct 20 --max-memory-pct 15` 可选门禁。基线自比较 0.0% 通过；与 `docs/MANUAL-TEST-CHECKLIST.md` 中同机基线对比、异常 20% 人工复查线和 `npm run bench:startup` 配合。
- **最终验证与重打包**：ESLint **0 errors / 39 个原有 warning**，`lint:tools` 检查 70 个脚本 0 语法错误；重新构建 `win-unpacked` 后 OCR **18/18**、帮助手册 **7/7**；最终精简包 **218,240,096 B（208.1 MiB）**、解压 **488,182,120 B / 156 文件**（不含测试数据），SHA-256 `50721939a3227c9b8b32c2b66cd6f4964f1950ee7b75bd5b9c3686e2d98395d6`；从最终 zip 独立解压再验 OCR 18/18、帮助 7/7。

## v0.7.2 工程优化批（2027-01-01）：依赖零告警 · E2E 夜间覆盖率 · 原生 ESM 模块化 · 体积瘦身

> 按优化参考图的 4 项路线图实施，均为工程/分发层改动，**不改用户数据格式、界面行为与对外 API**。

- **P0 依赖告警清零（安全与合规）**：`rapidocr-node@0.3.4` 的传递依赖 `fastify`（头部校验，1 low）与 `zod`（集合校验内存，2 high）不改 OCR 引擎、不降级 `rapidocr-node`；`package.json` 新增 `overrides: { "fastify": "5.12.10", "zod": "4.6.7" }`，`npm install --ignore-scripts` 重算锁文件，`THIRD-PARTY-NOTICES.md` 重新生成。`npm audit --omit=dev` 由 3 条降为 **0 条**（info/low/moderate/high/critical 全 0）；`tools/test-audit.js` 由 10 项扩到 **15/15**，回归依赖声明、锁文件/声明一致性，并把 `rapidocr-node` 加载与 OCR 冒烟一起纳入。
- **P0 CI 夜间/手动 E2E 子集 + 覆盖率（测试与质量保障）**：
  - 新增 `.github/workflows/e2e-nightly.yml`：`schedule` 每天 18:00 UTC（北京时间 02:00）+ `workflow_dispatch`（可填逗号分隔的子集，留空默认 `test-v072.js,test-audit.js,test-sync.js`），Node 22 `npm ci`（完整安装，不能跳过 Electron 二进制），45 分钟超时，汇总写 Actions Summary，`coverage/` 以 artifact 上传保留 14 天。
  - `tools/run-e2e-coverage.js`：对子集收集 Electron 主进程 + 渲染进程 V8 精确覆盖率（`tools/coverage-preload.cjs` 经 `NODE_OPTIONS=--require` 注入，主进程退出前和渲染窗口经 CDP `Profiler.takePreciseCoverage` 落盘 `coverage/.v8`），`c8 report` 生成 `coverage/index.html`、`lcov.info`、`coverage-summary.json`；`tools/coverage-summary.js` 输出汇总。修复 Windows `NODE_OPTIONS` 反斜杠转义路径问题（预加载路径改正斜杠），默认子集最终实测 **3/3 通过、101 秒、采集到 4 个进程的 V8 覆盖率**：语句/行覆盖 **46.58%**（6242/13398）、函数 31.63%（254/803）、分支 53.71%（564/1050），`coverage/` 报告齐全。
  - `package.json` 脚本：`test:e2e`（run-all 子集）、`coverage:e2e`、`lint:tools`；`tools/check-tools.js` 检查工具脚本语法/引用。
- **P1 原生 ES Module 拆分（工程架构）**：
  - `src/renderer/app.js` 由 5,785 行单文件 IIFE 改为 **47 行原生 ESM 入口**（`<script type="module">`），职责拆到 `src/renderer/app/` 下 9 个模块：`core`（公共状态/工具/`coreHooks`）、`gallery`、`dialogs`、`sync`、`browsing`、`editor`、`media`、`capture`、`shell`（`boot()`）。全部 `// @ts-check` + JSDoc 渐进类型；ESLint flat config 增加渲染层 ESM 区块（`sourceType: module`，`no-undef` 等浏览器全局正常），`npx eslint .` **0 error**（仅原有 warning）。无需打包器。
  - `src/store.js` 由 195.9 KB / 3,903 行 CJS 单文件改为 **27 行 CommonJS 兼容门面**（`require('./store/index.js')`），原 `module.exports` 的 72 个 API 与调用方（`src/main.js`、全部测试）不变；实现按职责拆成 `src/store/` 8 个业务模块 + `index.js` 汇总：`base`、`state`、`persistence`、`library`、`catalog`、`rounds`、`sharing`、`sync`（共 10 个 JS 文件）。Node 22+/Electron 45 的 `require(esm)` 加载；`base.js` 用 `createRequire` 加载 Electron/内建模块与 `./diff`/`./templates`。
  - 循环引用治理：ESM 导入绑定只读，跨模块重新赋值走声明模块导出的 `__set_*`；各渲染模块的顶层事件注册/订阅集中到导出的 `init*()`，入口在全部模块求值完成后按 `initDialogs → initSync → initBrowsing → initEditor → initMedia → initCapture → initShell → boot` 顺序调用；原 core 直接回调 gallery/media 的两处改为入口注入 `coreHooks`，避免模块顶层读取尚未初始化的 const（TDZ）。变量初始化顺序经脚本分析，`gallery` 无顶层副作用无需 init。
  - 测试/工具静态读取：新增 `tools/source-bundles.js`（`appSourceFiles()`/`storeSourceFiles()`/`readSourceBundle()`，按原顺序拼回等价源码供仅做文本断言的测试）；`test-audit.js`、`test-v052/v060/v061/v062/v063/v064/v070/v071/v072.js`、`test-containment.mjs`、`test-v063` 循环、`verify-ocr-packaged.js` 等改用它或列出新源码文件；运行时断言没放宽。测试通过 `require('../src/store.js')` 的入口无需改。
  - 文档：`README.md` 结构树、`CONTRIBUTING.md` 模块体系/跨模块状态约定、`docs/ARCHITECTURE.md` 第 4/5/9 节同步；原 `app.js` / `store.js` 源文件备份仅在 `_tools`（不交付）。
- **P1 体积瘦身（性能、体积与分发）**：
  - `build.files` 排除 `onnxruntime-node` 的 darwin/linux/win32-arm64 平台二进制及 win32-x64 用不到的 DirectML 执行后端（`DirectML.dll`/`dxcompiler.dll`/`dxil.dll`，CPU 后端保留）；`@img` 只保留 `sharp-win32-x64` 与 `sharp-libvips-win32-x64`，排除 darwin/linux/linuxmusl/freebsd/wasm32/win32-arm64/win32-ia32。
  - 三个 OCR ONNX 模型量化（`tools/quantize-ocr-models.py`；det/cls 用全量 QUInt8 per-channel，识别模型只量化对精度敏感的 MatMul 为 QUInt8、其余保留 FP32；覆盖原文件保留字典/许可，`src/ocr-models/README.md` 写明来源、方法与复现）；`src/ocr.js` 适配量化模型（`autoDownloadModels/Fonts:false` 仍离线）；量化后 3 个模型文件共 9,334,325 B（量化前 16,189,007 B，−42.3%），包内 `assets/seed` 素材种子原样未动。
  - 实测（本机，2027-01-01）：优化前 zip **602,074,784 B（约 574.2 MiB，含旧测试运行生成的 PromptVault-data）**；优化后 `dist/win-unpacked` 约 **465.6 MiB / 488,182,120 B，156 个文件**（`app.asar` 约 51.5 MB，解包资源仅 win32-x64 onnxruntime 2 文件 + sharp 1 平台 + 量化模型 3 文件），最终交付包 `dist/PromptVault-0.7.2-免安装目录版-精简版.zip` 为 **208.1 MiB / 218,240,096 B**，比基线 −63.8%，**满足 < 300 MB 目标**。保留全功能：win32-x64 onnxruntime + CPU OCR + sharp + OCR 授权文件。
  - 打包后验证：P2 后重新执行 `npm run dist` 生成最终目录版；`dist/win-unpacked/PromptVault.exe` 上 `tools/verify-ocr-packaged.js` **18/18 通过**（真实中文 OCR 5 行文本正确、模型来自 unpacked、仅 win32-x64 二进制、ASAR 与工作区源码一致）、`tools/verify-help-packaged.js` **7/7 通过**；清理旧精简目录残留与运行数据后重新压缩，再从最终 zip 的独立解压目录复验同样 **18/18、7/7**。`THIRD-PARTY-NOTICES.md` 随依赖覆盖更新，版权/许可保留。
- **回归**：`tools/run-all.js` 全量 **53/53 项通过，877 秒，退出码 0**（含 `test-audit 15/15`、`test-v070 47/47`、`test-v072 19/19`、`unit-core 34/34`、`test-storage 30/30`、`test-sync 47/47`、`test-cap-extra 18/18` 等）；`npx eslint .` 0 error（39 条既有 warning）；`npm audit --omit=dev` 0 条；`npm run lint:tools` 检查 66 脚本 0 语法错误。最终打包/zip/覆盖率结果见 `docs/OPTIMIZATION-REPORT-2027-01-01.md`。
- **P2 稳定性与测试质量（2027-01-01 追加）**：
  - **就绪事件**：`src/renderer/app/shell.js` 的 `boot()` 末尾在 `renderAll({forceTop:true})` 完成且版本说明处理完毕后设 `document.documentElement.dataset.pvBooted = '1'` 并派发 `pv:booted`，只作测试协调信号，不改变界面行为。
  - **事件驱动等待工具**：新增 `tools/_e2e-events.js`（`waitEvent`、`waitForMainWindow`、`waitForLoad`、`reloadAndWait`、`nextPaint`、`waitFor`、`waitForBoot`）。`waitFor` 页面内 `MutationObserver` + `pv:booted` 监听，条件满足即返回；`setTimeout` 只作超时失败保护；主窗口用 `browser-window-created` 事件 + `setImmediate(getter)`，重载用 `did-finish-load` → `pv:booted`。
  - **两处 flaky 根治**：`tools/test-v041.js` 全部固定 `sleep` / 定时轮询改为 `waitForMainWindow` + `waitForBoot` + `waitFor` + `nextPaint` + 直接 `await` 产品 API Promise；图片池行分组改 `offsetTop` / `offsetParent`（不受 `:hover { transform: translateY(-1px) }` 影响）并删掉 2px 容差。全量实跑时又发现后台团队自动上传 toast 可能覆盖刚出现的图片池提示，故 toast 断言改为页面内 `MutationObserver` 记录本次出现的所有提示（`window.__pvToastLog`），按槽位/行数条件等待再断言目标提示出现过，不依赖瞬时 toast 始终保持。`tools/test-trash.js` 同步改为 `waitForMainWindow`、`reloadAndWait`、`waitFor` 等待真实 DOM/落盘状态；两文件不再有成功路径上的固定毫秒等待。逐项连跑 3 轮均通过、最终全量 53/53 通过，未改断言期望与产品行为。
  - **启动时间/内存基准**：新增 `tools/bench-startup.js`（`npm run bench:startup`），`ELECTRON_RUN_AS_NODE=1` 直接拉起全新 Electron 自检实例并隔离临时 `userData`；默认 1 次预热 + 3 次正式采样，可 `--runs/--warmup/--json/--out`；采集 `app ready / DOM ready / did-finish-load / pv:booted / 首次可见帧`、主进程 RSS、各 renderer working set 与全部进程合计。2027-01-01 基线（5 次正式采样中位数）：`startupMs` **2178.8**、`visibleMs` 2309.2、`mainRssMB` 192.5、`mainWindowWorkingSetMB` 129.5、`ballWindowWorkingSetMB` 90、`rendererWorkingSetMB` 219.9、`totalWorkingSetMB` **626.3**；明细存档 `docs/benchmarks/startup-baseline-2027-01-01.json`。
  - **手动测试清单**：新增 `docs/MANUAL-TEST-CHECKLIST.md`（发版前自动化、基准步骤/读法/20% 人工复查线、基线表与记录表、安装启动、核心功能、图片与 OCR、同步异常、打包复核）。`README.md`、`CONTRIBUTING.md`、`docs/ARCHITECTURE.md` 已同步脚本、事件驱动约定与基准说明。

## v0.7.2 参数设置默认 10px + 版式微调 + 团队面板自动同步联动（附端到端体检修复）

> 按用户截图把参数设置三项行间距默认统一为 10px、「恢复默认 / 提示 / 完成」一行上移到「团队同步」上面；团队协作面板的「自动同步」说明改为与底栏「同步开 / 同步关」同一个开关；同时做了一轮端到端代码体检（精简 + 排错 + 加固）。

- **参数设置默认值（`src/renderer/index.html` / `app.js` / `app.css`）**：
  - 三项行间距（素材包 / 最终定稿 / 草稿暂存）默认值统一为 **10px**：`UI_PREF_DEF = { gapPack: 10, gapFinal: 10, gapInbox: 10 }`，滑块 / 数字框初始 `value="10"`，文案「默认 10px」，`:root` 与回退变量 `--gap-pack` / `--gap-final` / `--gap-inbox` 同步改 10px；「恢复默认」也回到 10,10,10。
  - 旧本机记忆迁移：只有**没有** `gapDefaults10` 标记且正好是旧默认 `100 / 100 / 10` 的电脑自动跟到 10,10,10；自己调过的数值保留。
  - 布局：`.set-foot`（恢复默认 / 提示 / 完成）上移到「团队同步 · 共享文件夹」一栏（`.set-sync`）之前、紧跟三根滑块；`#setAbout` 仍为最后一项。
- **团队面板自动同步联动（`index.html` / `app.js` / `app.css` / `store.js` / `main.js`）**：
  - 团队面板「立即收取」下方新增与底栏同一状态的开关 `#teamAutoToggle`（`同步开 / 同步关`），点它等同于点底栏那颗；`paintTeamPanel` 按 `p.upload` 同步开关样式与 `#teamHint` 文案（自动同步已开：每 60 分钟自动收取、每天 12:00 / 19:30 自动上传；自动同步已关：不自动收取 / 上传，只存本机，可手动收发）。
  - `store.js` 新增 `syncAutoOn()`；`main.js` `runAutoSync()` 在同步关时直接跳过自动收取并回推状态；`toggleSyncUpload` 收尾与 `onSyncState` 在面板打开时刷新面板，两处开关不会停在旧状态。
- **体检修复 BUG（详见 `docs/AUDIT-2027-01-01-v0.7.2.md`）**：
  - **P2 参数设置本机记忆两个缺陷**：① `saveUiPrefs()` 之前不写 `gapDefaults10` 标记 —— 全新安装的用户主动把三项调成 100 / 100 / 10 后，下次启动会被误当成旧默认再改回 10px；现在每次落盘都带上该标记（含「恢复默认」）。② `loadUiPrefs()` 迁移保存发生在 `lastSeenVersion` 回填之前，会把「已看过更新说明的版本」写丢、导致更新说明可能重复弹出；现已调整顺序。回归：`test-v072.js` 新增 2 项（19/19）。
  - **P3 共享目录超大 JSON 拖垮主进程**：`syncScan` / `syncPendingInfo` / `syncReadAcks` 之前直接 `JSON.parse(fs.readFileSync(...))`，共享目录里一个超大 / 损坏文件会在自动收件时卡住或读爆内存。新增 `readSharedJson(file, maxBytes)`：bundle ≤ 64 MB、manifest ≤ 8 MB、签收条 ≤ 1 MB，超限按坏包跳过。回归：`test-audit.js` 3 项。
  - **P3 测试偶发失败**：`test-v041.js` 图片池按行计数用 `Math.round(top)` 精确分组，鼠标悬停在空格上触发 `translateY(-1px)` 时同一行会被拆成 7+1（实测 `rows:[8,7,1]`）；改为 2px 容差归行。`test-trash.js` 在重载后固定睡 1 秒就点卡片，机器繁忙时页面未渲染完报 `null.click`；改为轮询等就绪并在删除循环里等实际生效。
- **精简（不改变外部行为）**：
  - 删除从未读取的死代码：`app.js` 的 `SYN_KEYS`、`expand()`、`teamCache`、`setCapTarget()`、`lastOcrText`；`store.js` 的 `markAllDirty()`、`lastBackupDay`、`wroteCfg`（及 5 处赋值）。`npx eslint src` 的 unused 警告由 14 条降到 6 条（余下 6 条在独立拆解台 `renderer/splitter/` 内，未动）。
  - 网址校验去重：`main.js` 的 `normalizeHttpUrl` 与 `store.js` 的 `cleanSourceUrl` 是同一套 http/https 白名单规则（12 行），改为 `store.cleanSourceUrl` 导出、主进程直接复用；行为回归 `test-audit.js` 4 项（拒绝 `javascript:` / `data:` / `file:` / `mailto:`，自动补 `https://`，超长拒绝）。
- **文档**：`tools/gen-manual.mjs` 更新参数设置默认 10px 与布局说明、团队同步开关说明、团队面板「自动同步开关（v0.7.2）」；重新生成手册（v0.7.2，22,700 字符）；README、`docs/ARCHITECTURE.md`（离线/后台任务、团队同步数据大小上限、本机界面偏好）同步；`CHANGELOG.md` 补本条。
- **自检**：新增 `tools/test-audit.js` **10/10**；`tools/test-v072.js` 扩到 **19/19**；`test-v041.js` **28/28**、`test-trash.js` DONE、`test-settings-ui.js` 20/20、`test-v063.js` 25/25。全量 `tools/run-all.js`：**53/53 项全部通过**（928 秒，退出码 0）；`npx eslint .` 0 error（39 条 warning，均为旧测试文件未使用变量与拆解台 6 条）。`npm audit --omit=dev`：3 条（1 low `fastify` 头部校验、2 high `zod` 集合校验内存）均来自 `rapidocr-node` 的传递依赖，官方修复建议会降级 `rapidocr-node`（0.3.4 → 0.1.1），属改变 OCR 功能的风险操作，未自动升级，记为待确认项。
- **交付**：`dist/PromptVault-0.7.2-免安装目录版/`（数据取自 v0.6.4 洁净种子：24 素材包 / 26 草稿暂存 / 5 回收站 / 8 文件夹；`sync-config.json` 新 `installId`、`dir:""`、`name:""`、`upload:false`、`lastSyncAt:0`、不含 `myBundles/conflicts/dyn`；不碰 v0.7.1 用户在用目录）与 `dist/PromptVault-0.7.2-免安装目录版.zip`，附 v0.7.2 `使用说明.txt`；`verify-ocr-packaged.js` / `verify-help-packaged.js` 对交付 EXE 复核通过（见审计报告）。
- **边界**：参数设置三项行间距只存本机 `localStorage`，不同步给同事；旧默认迁移只在「无 `gapDefaults10` 标记且值为 100/100/10」时发生一次；同步关掉后不自动收取 / 上传，但「立即收取」「立即发送我的改动」手动按钮照常可用；共享目录 JSON 大小上限只影响异常大文件（正常素材包远小于 64 MB）。

## v0.7.1 文字补充可加多个文本框（＋ 添加补充）+ 补充文件「⤓ 全部下载」

> 按用户两张截图把「文字补充」从单个文本框升级成可追加多个：「＋ 添加补充」点一下就在第一个文本框后面再加一个文本框，可一直加、每个都能删；「补充文件」标题右侧新增「⤓ 全部下载」，选一个文件夹一次存下全部补充文件。编辑轮次与快速捕获两个弹窗同步生效。

- **存储（不改数据结构）**：多个文字补充框保存时各框去首尾空白、丢掉空框，按顺序用空行（`\n\n`）拼成原来的 `extraText` 字符串；读取时按空行拆回多个文本框。旧数据零迁移，详情、分享快照、团队同步照旧用整段文字。
- **编辑弹窗 / 快速捕获弹窗（`src/renderer/index.html` / `app.js` / `app.css`）**：
  - 「文字补充」标题行右侧新增「＋ 添加补充」按钮（`#edExtraTextAdd` / `#capExtraTextAdd`）；文本框放进容器 `#edExtraTextList` / `#capExtraTextList`，第 1 个仍是 `#edMExtraText` / `#capMExtraText`（老快捷键、老自检、输入法不受影响）。
  - 点「＋ 添加补充」→ 在已有文本框后面追加一个空文本框（虚线框，上方「补充 2 / 补充 3 …」+ 右上「✕ 删除」），新框自动聚焦；「✕ 删除」只删那一个框（第一个框始终保留）；兜底上限 20 个。
  - 保存（存为新轮次 / 仅保存本轮修改 / 存入草稿 / 保存修改）统一走 `extraTextJoin(...)`；改动判断走 `extraTextCanon(...)`，拆框后原样再存不会误报「有改动」；输入框高度、拖拽选文件等原有行为不变。
- **全部下载（`src/main.js` / `src/preload.js` / `app.js`）**：
  - 两个弹窗「补充文件」标题行右侧新增「⤓ 全部下载」按钮（`#edExtraAll` / `#capExtraAll`，`data-extra-all`）。
  - 主进程新增 IPC `extra:saveAll(files)`：`dialog.showOpenDialog` 选目标文件夹（按钮「全部保存到该文件夹」，`openDirectory + createDirectory`），确认后把这一组补充文件各复制一份进去；目标文件夹已有同名文件不覆盖，自动改成「名字 (2).ext」「名字 (3).ext」…（`uniqueSavePath`）；批量落盘抽成 `saveExtrasInto(dir, list)`（自检可直接调用）；返回 `{ ok, dir, saved[], missing[], failed[] }`；`SELF_TEST` 返回 `{ ok:false, selfTest:true }` 不弹窗。
  - 渲染层 toast：成功「已全部下载 N 个文件到：路径」（有丢失 / 失败会追加说明）、取消静默、自检「自检模式不弹文件夹选择框」、没有文件「还没有补充文件：先点格子选文件 / 把文件拖进来，再点「全部下载」」、全丢「补充文件在库里的副本都丢失了，无法下载」。
  - **顺带修一个 v0.7.0 的漏**：刚选好、还没保存进轮次 / 草稿的补充文件以前 `findExtraFile` 找不到 → 点 ⤓ 下载会报「找不到这份补充文件记录」；`store.js` 新增本次运行内存登记 `pendingExtras`（导入时记上、`findExtraFile` 兜底查），单个 ⤓ 下载与 ⤓ 全部下载对未保存的新文件都能用；超过 2000 条自动淘汰最旧。
- **只读详情（`app.js`）**：文字补充按段分开显示（`.d-extra-p`，多段之间留 6px 间距）；补充文件提示里的旧文案「可选 · 最多 4 个」改为「可选 · 进「编辑」弹窗可添加」。
- **版本与文档**：`package.json` / `package-lock.json` 0.7.0 → **0.7.1**；`APP_VERSION '0.7.1'`、`WHATS_NEW['0.7.1']` 4 条、品牌标签与 `#aboutVer` v0.7.1；`tools/gen-manual.mjs` 第 4 节「补充」一条扩写（＋ 添加补充 / 多框空行 / ⤓ 全部下载），重新生成 `docs/PromptVault-操作手册.html`（v0.7.1，37,625 B）；README、`docs/ARCHITECTURE.md`（IPC 表补 `extra:saveAll`；round 结构说明补 `extraText` 多段空行拼存规则）、`CHANGELOG.md` 同步。
- **自检**：新增 `tools/test-v071.js` **25/25**（版本同步 / 按钮与容器静态接线 / CSS / 手册 / 多段 extraText 存取 / 草稿转正保留多段 / `saveExtrasInto` 批量复制 + 重名 `(2)` 不覆盖 + 丢失报 missing / 未保存新文件 pendingExtras 可下载 / 编辑弹窗旧数据拆回 2 框 → 加到 4 框 → 删中间 → 存新轮次空行拼接 → 详情 3 段 → 不改再点提示「内容没变」→ 删一段仅保存本轮 → 详情 2 段 / 有文件点 ⤓ 全部下载自检提示 / 快速捕获加框 + 没文件提示 + 两段存草稿 + 编辑暂存回显 2 框 + 删 1 框）。相关旧自检回归：`test-extra.js` 31/31、`test-cap-extra.js` 18/18、`test-v070.js` 47/47、`test-v042.js` 27/27、`test-edit.js` DONE、`test-pools.js` 26/26、`test-detail.js` 14/14、`test-v064.js` 18/18；全量 `tools/run-all.js`：**51/51 项全部通过**（917 秒，退出码 0）；`npx eslint .` 0 error（47 条既有 warning）。截图 `preview/v0.7.1-01-edit-multi-text.png`（编辑弹窗：3 个文字补充框 + 添加补充 / 删除 / 全部下载）、`v0.7.1-02-capture-multi-text.png`（快速捕获：2 个文字补充框）。
- **打包与端到端核查**：`npm run dist` 成功；`tools/verify-ocr-packaged.js` 对交付 EXE **18/18**（含 `ASAR_HAS_HELP_MANUAL`：asar 内手册与仓库一致；OCR 5 行，2,277 ms）；`tools/verify-help-packaged.js` 首次 5/7（启动后页面未加载完的旧竞态）、复跑 **7/7**。
- **打包交付**：`dist/PromptVault-0.7.1-免安装目录版/`（709 文件 / 898,706,684 B；`PromptVault.exe` 250,925,568 B，SHA-256 `bd0e4e42a98080f6995af67a424c7955af231a41c351f33550238d46612477d9`；`resources/app.asar` 53,934,885 B，SHA-256 `d489ef44c0890103113af5929cbf408f7a53de932f3b345b101c6de34a463d48`；数据沿用 v0.6.4：24 素材包 / 26 草稿暂存 / 8 文件夹；`sync-config.json` 新 `installId pv_9489137e95`、`dir:""`、`name:""`、`upload:false`、`lastSyncAt:0`），附更新后的 `使用说明.txt`（含「四、v0.7.1 更新内容」）；`dist/PromptVault-0.7.1-免安装目录版.zip`（602,072,584 B，SHA-256 `3f2bf6e39fe0502bf69d3a8699f607dc471926cba3d57ef11821efedf7213383`，709 文件 / 375 文件夹，UTF-8 文件名，`7z t` 通过）。
- **边界**：多个文字补充框以「空一行」为界，同一个框里连续空两行会被当成两个框（文字内容不丢，只是框数变了）；框内普通换行不受影响；「✕ 删除」只作用于弹窗里当前内容，要生效仍需点保存；「全部下载」只复制不移动，库里副本保留。

## v0.7.0 团队化 S0–S5（团队协作面板 / 署名与回执 / 冲突提示 / 团队看板）+ 补充文件不限量（⤓ 下载 · ✕ 删除）+ 草稿来源文案改名

> 按用户「执行 S0–S5」要求把团队同步从「只会自动收发」升级成可看、可控、可追责的团队协作：底栏新增「团队」面板（我的署名 / 共享位置 / 最近收取与发送 / 立即收取 / 立即发送 / 导出团队看板 / 版本不一致提示 / 发送回执 / 团队动态）；共享目录新增 `acks/` 签收条记录谁收了包；同事共享的素材带「同事共享 · 署名」徽标与详情来源行。同时按用户截图把编辑弹窗「补充文件」从「最多 4 个、单个 ≤ 50 MB」改为**不限数量、每行 4 格填满自动加行、单个 ≤ 2048 MB**，每格右上角新增「⤓ 下载（另存为）」与「✕ 删除所选文件」两个按钮；草稿暂存转正时的备注文案去掉「Inbox」旧名。

### 一、团队化 S0–S5

- **S0 基线**：改动前先跑通全量自检（`test-sync.js` 47/47、`test-sync-ui.js` 21/21），确认真实数据 `PromptVault-data/data.json`（11 个素材包 / 22 草稿暂存 / 0 回收站 / 44 张图 / 7 个文件夹）、真实 `sync-config.json`（`dir:""`、`name:"Administrator"`）；全量测试只使用 `tools/_testdir.js` 临时目录，不碰真实数据。
- **S1 团队协作面板与署名（`src/store.js` / `src/main.js` / `src/preload.js`）**：
  - `syncSetName(raw)`：署名去非法字符、限 24 字，空或全是符号返回 `{ ok:false, error:'署名不能为空：请填 1–24 个字，不要只写符号' }`；成功写 `sync-config.json.name` 并返回 `{ ok:true, name, changed }`。
  - IPC 新增 `sync:setName`（成功推新状态）、`sync:sendNow`（立即发送；未设置 `unset`、离线 `offline`，成功带 `bundle` 并广播 `{type:'send',manual:true}` 事件）、`sync:openShare`（打开共享文件夹；自检模式 `{ok:false,selfTest:true}`）、`sync:panel`（返回面板数据 `store.syncPanel(online)`：`syncState` 全部字段 + `name / installId / upload / lastSendAt / lastSendCount / conflicts[] / myBundles[] / dyn / members[] / localPacks`）、`sync:exportBoard`（导出团队看板；非自检时 `shell.openPath` 打开）；`preload.js` 暴露 `syncSetName / syncSendNow / syncOpenShare / syncPanel / syncExportBoard / extraSaveAs`。
  - `syncSend` 返回值新增 `bundle`（包名），并写 `lastSendAt / lastSendCount / myBundles`（最近 30 次 `{name, at, lines}`）/ `dyn`（最近 20 条动态）；`syncState()` 新增 `lastSendAt`、`conflicts`（条数）。`loadSyncCfg` 读回 `myBundles / conflicts / dyn` 并做清洗；`syncSetDir` 换共享位置时清空 `myBundles / conflicts`（旧位置的记录不串到新位置）。
  - 界面：底栏出现「◉ 团队」按钮 `#btnTeam`（带小红点 `#teamDot`：有待收更新或冲突时亮）；点开团队协作面板 `#teamMask`（`.team-modal`）：我的署名（输入 + 保存）、共享位置（只读显示 +「打开共享文件夹」）、最近收取 / 最近发送、我的标识（installId）、「立即收取」「立即发送我的改动」「导出团队看板」三个按钮、版本不一致提示区、我的发送回执区（每个包「已送达 N 人：xxx」或「等待同事收取」）、团队动态区；`Esc` 关闭。
- **S2 同事署名、共享来源与版本冲突（`src/store.js` / `app.js` / `app.css`）**：
  - `syncMergeEntry(entry, meta)` 第二参改为 `{ name, installId }`：**新增**的同事素材放进 `folder:'团队同步'` 文件夹并打 `syncFrom = { name, installId, at, action:'added' }`；**更新**已有素材保留本地文件夹 / 收藏 / 使用次数，只更新内容并打 `syncFrom = { ..., action:'updated' }`。
  - 用 `syncContentKey(lineLike, rounds)`（标题 / 提示词 / 变量 / 标签排序后 / 轮次 / 参数等内容键，**忽略** folder、starred、uses、syncFrom 这些本机字段）判断「内容是否真的变了」。
  - **冲突只提示、保留本地**：同事版本 `updated_at` 不比本地新但内容不同 → 不覆盖本地，返回 `res.conflict = { id, title, sender, at, theirs, mine }`，写入 `c.conflicts`（同 id 去重、最新在前、最多 20 条）；之后若收到该 id 的更新版本冲突自动消掉。`syncScan` 在「manifest 预判无更新」时，若本地已存在同 id 素材仍解析包以发现冲突；扫描返回新增 `conflicts` 计数与 `stat.conflicts`；`normalizeDB` 对 `syncFrom` 做容错（非对象 / 空 name 直接删）。
  - 卡片：封面信息行在版本徽标后新增 `.sync-from-chip`「同事共享 · 署名」（`title` 说明来源与时间）；详情面板新增 `.d-sync-from` 行「同事共享 · 来自 **署名** · 时间同步（新增 / 更新了这条）」。
- **S3 签收回执与团队面板数据（`src/store.js`）**：
  - 共享目录新增 `acks/` 子目录，签收条 `<包名>__<installId>.json`，内容 `{ format:'pv-ack', version:1, bundle, by:{ name, installId }, at }`；`syncWriteAck` 已存在即跳过（幂等）、先写 `.part` 再改名、任何失败静默返回 false 不影响同步；`syncReadAcks(dir)` 汇总为 `{ 包名: [{ name, installId, at }] }`。
  - 任何被处理掉的包（有更新 / 无新内容 / 跳过的新包）都会写签收条；坏包不签收；`acks` 不以 `pv_` 开头，不会被旧版或本程序当成同步包扫描。
  - `syncPanel(onlineOverride)` 聚合出 `members`（按署名 + 安装标识统计：收到过对方多少包 `packs`、对方签收过我多少条 `acks`、最近活动时间 `lastAt`）、`myBundles` 每包附 `acks` 列表；`dyn` 记录 `send / recv / ack / conflict` 四类动态（最近 20 条）。
- **S4 导出团队看板（`src/store.js`）**：
  - `exportTeamBoard()` 生成 `PromptVault-data/exports/团队看板-YYYYMMDD-HHmm.html`：**纯静态单文件**（无 `<script>`、无外链，保持离线），缩略图以 `data:` base64 内嵌（单张 ≤ 160 KB），内含成员贡献卡、同事共享素材墙（最多 24 条）、团队动态列表，可用任意浏览器直接打开或发给同事看。
- **S5 手册、文档与自检**：
  - `tools/gen-manual.mjs` 更新：底部状态栏一行加「团队」入口；第 4 节补充文件改为不限量 + 右上角 ⤓ 下载 / ✕ 删除；第 5 节卡片加「同事共享 · 署名」徽标 + 详情来源行；第 10 节新增「团队协作面板（v0.7.0）」小节（署名 / 共享位置 / 立即收取 / 立即发送 / 版本不一致提示 / 我的发送回执 / 团队动态 / 导出团队看板）；重新生成 `docs/PromptVault-操作手册.html`（v0.7.0）。
  - `README.md`（团队同步一条扩写为 v0.7.0 团队协作面板 + 新增「补充文件（v0.7.0）」条目）、`docs/ARCHITECTURE.md`（IPC 表新增团队协作 5 个 IPC 与 `extra:saveAs`；`files/` 改为不限个数 / ≤ 2048 MB；新增 `exports/团队看板-*.html`；`sync-config.json` 新字段与 `acks/` 说明）。
  - `normalizeDB` / 旧版兼容：`syncFrom` 缺失照旧；同事署名缺失（老包）时来源名回落为「同事」。

### 二、补充文件不限量 + 下载 / 删除按钮（按用户截图）

- **上限放宽**：`store.js` `MAX_EXTRA_FILES = 200`（兜底）、`MAX_EXTRA_FILE = 2048 * 1024 * 1024`（单个 ≤ 2048 MB，此前 50 MB）；`app.js` `MAX_EXTRA = 200`、`EXTRA_COLS = 4`。
- **自动加行**：`extraSlotsHTML` 每行固定 4 格，`rows = 已附文件数 ÷ 4 向下取整 + 1`，即填满一行（4 个）自动出现下一行，可一直往下加；`extraTipHTML` 文案改为「已附 N 个文件 · … 右上角 ⤓ 下载（另存为）/ ✕ 删除所选文件」，空态说明「任意格式，单个 ≤ 2048 MB，不限数量：每行 4 格，填满自动加一行」；`index.html` 两处补充文件提示 `<i>` 同步改为「可选 · 不限数量（每行 4 格，填满自动加一行）· 单个 ≤ 2048 MB · 任意格式，点格子选文件或把文件拖进来」。
- **每格右上角两个按钮**（`.extra-ops`，hover 显示）：`⤓` 下载（`data-act="extra-save"`，`title`「下载：打开另存为窗口，自己选存到哪」）、`✕` 删除（`data-act="extra-del"`，`title`「删除所选文件（从这条素材包里移除）」）。
- **下载（另存为）**：渲染层 `PV.extraSaveAs(f.id)` → 主进程 `extra:saveAs` 弹系统保存对话框（默认用原文件名），确认后把库里那份副本复制到你选的位置；toast：成功「已另存为：文件名」、取消静默、自检模式「自检模式不弹另存窗口」、库里副本丢失「这份文件在库里的副本已丢失，无法下载」、记录找不到「找不到这份补充文件记录」。
- **删除所选文件**：点 ✕ 立即从这条素材包移除该文件格子（行数随之自动收缩），toast「已删除所选文件（库里副本会在关闭弹窗后清理）」，与原流程一致。
- **草稿来源文案改名**：`promoteInbox` 的 note 由「来自 Inbox 捕获…」改为「来自草稿暂存捕获（已附成品图）」/「来自草稿暂存捕获，待补成品图 / 参考图」（消除界面里残留的旧名「Inbox」，用户截图标注「名称改了，所有同名修改」）。

### 三、版本、自检与边界

- **版本**：`package.json` / `package-lock.json` 0.6.4 → **0.7.0**；`APP_VERSION '0.7.0'`、`WHATS_NEW['0.7.0']` 5 条、品牌标签与 `#aboutVer` v0.7.0；`test-v070.js` 的版本断言为「不低于 0.7.0 且各处一致」。
- **新增自检 `tools/test-v070.js` 47/47**：版本同步 / 静态接线（团队按钮、团队面板控件、补充文件不限量、无 Inbox 旧文案、CSS、手册）→ 数据层（空署名拒绝、署名保存、同事新包与更新包、冲突保留本地并记录、签收条写入且不被当同步包、团队动态、立即发送与 `myBundles`、面板回执与字段、看板导出与内容、51 MB 补充文件允许、8 个补充文件 2 行 8 格、草稿备注改名）→ 界面（底栏团队入口、卡片来源徽标、详情来源行、团队面板字段 / 冲突区 / 回执区 / 动态区、立即发送按钮两次点击、立即收取、导出看板、打开共享文件夹自检提示、保存署名、Esc 关闭、收到更新版本后冲突消解、老包无署名回落「同事」）→ 编辑弹窗（8 个补充文件 3 行 12 格填 8、下载与删除按钮、提示文案、点下载自检提示、点删除后 7 个文件 / 8 格 / 2 行）→ 截图 `preview/v0.7.0-01-main-sync-badge.png`、`v0.7.0-02-team-panel.png`、`v0.7.0-03-edit-extra.png`。
- **旧自检适配**：`tools/test-extra.js` 31/31（51 MB 不再跳过、`F.big` 改为 2049 MB 稀疏文件测上限、4 个文件自动出第二行、toast「已删除所选文件」）、`tools/test-cap-extra.js` 18/18（「已附 2 个文件」、「已存入草稿」）；`npx eslint .` 0 error（47 条既有 warning，均为旧测试文件的未使用变量）。
- **全量自检与旧断言修复**：全量 `tools/run-all.js` 首轮 46/50，4 项失败全是 v0.6.4 改名 / 隐藏「定」标记后没同步更新的旧断言——`test-detail.js`、`test-pools.js` 还在比对旧字「设为定稿」「已是定稿」「存入 Inbox」→ 改为「设为最终定稿」「已是最终定稿」「存入草稿」；`test-v0311.js` 的「卡片小按钮命中区 28px」点的第一个按钮是被隐藏的「定」标记（0×0）→ 改测可见的「⋯」更多按钮（22px 按钮 + `::after` 外扩 3px = 28px）；`test-v064.js` 快捷键弹窗与 `test-person-ui.js` 切图窗口固定等 400ms / 2400ms 在机器忙时偶发不够 → 改为轮询等待（最多 3 秒 / 15 秒）。修后 `test-detail.js` 14/14、`test-pools.js` 26/26、`test-v0311.js` 13/13、`test-v064.js` 18/18、`test-person-ui.js` 7/7；最终一次完整跑 `tools/run-all.js`：**50/50 项全部通过**（890 秒，退出码 0）。
- **打包与端到端核查**：`npm run dist` 成功；`tools/verify-ocr-packaged.js` 对交付 EXE **18/18**（含 `ASAR_HAS_HELP_MANUAL`：asar 内 `docs/PromptVault-操作手册.html` 与仓库一致；打包 EXE 真实 OCR 识别夹具图 5 行，2,334 ms）；`tools/verify-help-packaged.js` 对交付 EXE **7/7**（打包 EXE 点击 `#btnHelp` 打开 app.asar 内 v0.7.0 手册、沙箱隔离、连点只开 1 个窗口）。
- **打包交付**：`dist/PromptVault-0.7.0-免安装目录版/`（709 文件 / 898,690,702 B；`PromptVault.exe` 250,925,568 B，SHA-256 `8fedb44bdf86b5f5756faca30494145e0a8e19688421aaf27ba9310486bf3cac`；`resources/app.asar` 53,920,239 B，SHA-256 `8309dda6d0bb07b120d6855d1960fe72ada846582dcc16b21314a0686a6b4573`；数据沿用 v0.6.4：24 素材包 / 26 草稿暂存 / 8 文件夹；`sync-config.json` 新 `installId pv_7d40fcf1c3`、`dir:""`、`name:""`（首次用团队功能时自己填署名）、`upload:false`、`lastSyncAt:0`，已含 v0.7.0 新字段 `lastSendAt:0 / lastSendCount:0 / myBundles:[] / conflicts:[] / dyn:[]`），附更新后的 `使用说明.txt`（含「四、v0.7.0 更新内容」+ 共享目录 `acks` 说明）；`dist/PromptVault-0.7.0-免安装目录版.zip`（602,068,246 B，SHA-256 `73edafe13905555802189dd59ceb87fb9338d4fdc5188d15b4bc42f82f811058`，709 文件 / 375 文件夹，UTF-8 文件名，`7z t` 通过）。
- **边界**：冲突只提示、不自动合并——同事版本比本地新才覆盖，不比你新但内容不同就保留你的版本并在「团队」面板里列出来，等对方重新发送更新版本后自动消掉；团队看板是某一时刻的静态快照，不会自动刷新；补充文件不限数量但设 200 个兜底、单个 ≤ 2048 MB；下载是「另存一份副本」，不改库里那份。

## v0.6.4 界面改名（快捷收录 / 草稿暂存 / 全部收集 / 最终定稿）+ 卡片封面减负

> 按用户截图反馈做四组界面调整：顶栏「分组收集」改名「快捷收录」；左侧栏「Inbox 暂存」→「草稿暂存」、「全部素材包」→「全部收集」、「定稿」→「最终定稿」；卡片封面不再显示出图工具角标与「定」标记。只改显示文案与样式，不改数据结构、IPC 名称与文件命名（`data.json`、`inbox` 字段、`final` 状态、`分组收集-N.png` 文件名均原样保留）。

- **顶栏按钮**：`#btnCollect` 文字与 `title` 改为「快捷收录（打开剪贴板盒子池…）」；盒子池弹窗的 `aria-label`、标题小标签 `.collect-tag`、关闭按钮 `title`、监听启动失败提示统一改为「快捷收录」；功能与位置不变。
- **左侧栏与页面标题**：`index.html` 导航四项改为「草稿暂存 / 全部收集 / 最终定稿 / 回收站」；`app.js` 视图标题（`#titleText`）默认「全部收集」、「最终定稿」「草稿暂存」；多选条「全选」提示、`#btnSettings` 提示、`#multiFinalBtn` 按钮改为「设为最终定稿」。
- **所有操作文案随之统一**：卡片定稿按钮「最终定稿 / 已最终定稿」、封面左下标记「★ 最终定稿 Rn」、详情/编辑弹窗「设为最终定稿 / ★ 已是最终定稿」、对比弹窗「选为最终定稿」、toast「已把 … 设为最终定稿 / 已是最终定稿」；快速捕获底栏「存入草稿」、弹窗副标题「先存进草稿」、toast「已存入草稿」；空标签提示、删除/移文件夹确认文案、托盘提示「草稿待归位」、只读快照徽标「★ 最终定稿」同步更新。
- **参数设置 / 快捷键速查**：三项行距名称改为「素材包行间距 / 最终定稿行间距 / 草稿暂存行间距」（控件 id 与 localStorage 键 `gapInbox` 不变，老用户的间距记忆不丢）；`?` 速查里的 1–4 切视图与 F 行改为新名字。
- **卡片封面减负（`app.css`）**：`#gallery .cover-top .model-chip`（即梦 / MJ / SD 等出图工具角标）与 `#gallery .cover-top .final-ico`（右上角「定」标记）统一 `display: none`；`.cover-top` 改 `justify-content: flex-end`，右上角「⋯」更多菜单仍贴右显示。两个元素仍保留在 DOM 里（快捷键、多选与旧自检仍可操作），定稿状态改由封面左下「★ 最终定稿 Rn」标记 + 卡片下方信息行「最终定稿 / 已最终定稿」按钮表达。
- **离线操作手册**：`tools/gen-manual.mjs` 同步全部新叫法；第 5 节「卡片上的快捷操作」改写为封面不显示角标与「定」标记、定稿看标记与按钮；重新生成 `docs/PromptVault-操作手册.html`（v0.6.4，34,565 B）；README、`docs/ARCHITECTURE.md` 同步改名。
- **版本**：`package.json` / `package-lock.json` 0.6.3 → 0.6.4；`APP_VERSION '0.6.4'`、`WHATS_NEW['0.6.4']` 3 条、品牌标签与 `#aboutVer` v0.6.4；`test-v063.js` 的版本断言改为 `>= 0.6.3` 且各处一致（不再钉死）。
- **自检**：新增 `tools/test-v064.js` **18/18**（版本同步 / HTML 静态新名且无旧名 / CSS 隐藏规则 / 手册更新 / 顶栏「快捷收录」 / 侧栏四项 / 三个视图标题 / 封面模型角标与「定」标记 `display:none` 且宽 0 / 「⋯」仍靠右 / 卡片定稿按钮可见 / 点定稿 toast「设为最终定稿」再点「已是最终定稿」 / 设置弹窗三处行距名与 aria-label / 快捷键速查 / 盒子池标题改写）；受影响旧自检同步更新断言：`test-v0310` **31/31**（新增 `COVER_BADGES_HIDDEN`）、`test-v040` **41/41**、`test-v045` **42/42**、`test-v046` **25/25**、`test-settings-ui` **18/18**、`test-edit` DONE；回归 `test-v061` 22/22、`test-v062` 20/20、`test-v063` 25/25、`test-sync-ui` 21/21、`test-sync` 47/47、`test-v060` 40/40、`test-v052` 11/11、`test-v050` 34/34、`test-containment` 23/23、`unit-core` 34/34；`eslint .` 0 error。
- **截图**：`preview/v0.6.4-01-main.png`（改名后的主界面：顶栏「快捷收录」、侧栏「草稿暂存 / 全部收集 / 最终定稿」、卡片封面无工具角标与「定」标记、「已最终定稿」按钮在下方）、`preview/v0.6.4-02-settings.png`（参数设置：最终定稿行间距 / 草稿暂存行间距）。
- **打包与端到端核查**：`npm run dist` 成功；`tools/verify-ocr-packaged.js` 对交付目录 EXE **18/18**（含 `ASAR_HAS_HELP_MANUAL` 手册与仓库一致）；`tools/verify-help-packaged.js` **7/7**（打包 EXE 点击 `#btnHelp` 打开 app.asar 内 v0.6.4 手册）。
- **打包交付**：`dist/PromptVault-0.6.4-免安装目录版/`（709 文件 / 898,642,304 B；`PromptVault.exe` 250,925,568 B，SHA-256 `6a2be6607df012b83ee2693d60b07965551cf8a1a3ed44d44bd3539631babd92`；`resources/app.asar` 53,875,025 B，SHA-256 `b78468bee7a617c2b6edfd03b9da635c2532ef11fb416dfc6495fef9d0a1e94e`；数据沿用 v0.6.3 的 24 素材包 / 136 图 / 26 草稿暂存 / 8 文件夹；`sync-config.json` `installId pv_ce13e66b39`、`dir:""`、`upload:false`、`lastSyncAt:0`），附更新后的 `使用说明.txt`（含「四、v0.6.4 更新内容」）；`dist/PromptVault-0.6.4-免安装目录版.zip`（602,055,318 B，SHA-256 `aac97d6a758c401fd97b1a227c4e1e34a74c0ae75bf13de09878d4f159206a4d`，709 文件，UTF-8 文件名，`7z t` 通过）。
- **边界**：改名只影响界面显示与文档措辞，旧数据、同步包、分享快照的字段名照旧，老版本同事与新版本混用不受影响；封面隐藏了「定」标记后，单张卡片仍可用卡片下方「最终定稿」按钮、详情面板按钮或快捷键 <kbd>F</kbd> 定稿。

## v0.6.3 团队同步「共享文件夹」改成可配置

> 以前共享位置写死在源码里（一个内网共享路径）；现在代码里不再出现任何固定共享路径，位置由用户在「参数设置 → 团队同步 · 共享文件夹」里自己填，存在本机 `sync-config.json` 的 `dir` 字段；留空＝未设置（只本机使用、不参与同步）。

- **配置与校验（`src/store.js`）**：删除 `SYNC_SHARED_DIR` 常量；新增 `syncDirClean()`（去首尾空白与引号、限长 400）与 `syncSetDir(raw)`：只接受完整路径（`\\服务器名\共享名…`、`D://文件夹…` 或 `/` 开头），相对路径返回 `{ ok:false, error:'请填写完整路径…' }` 不保存；合法路径就写入配置并返回 `{ ok:true, dir, exists, changed }`（共享盘当前离线也允许先保存，`exists:false` 告诉界面打不开）。`syncShareDir()` 优先读环境变量 `PV_SYNC_DIR`（自检用），否则读内存配置 / 配置文件的 `dir`，**不再顺带创建配置对象**（首次落盘交给 `syncCfgReady()`，保证 `installId` 只生成一次并写盘）。`loadSyncCfg()` 恢复读取 `dir`。`syncState()` 返回新增 `configured: !!dir`；未设置时直接返回离线状态（不去读目录）。`syncSend` / `syncScan` 未设置时返回明确错误「还没设置共享文件夹（到「参数设置 → 团队同步」里填写）」。**换位置时重置 `sent` 与 `done`**：新文件夹从头收发，不会漏传也不会被旧位置记录挡住。导出新增 `syncDirClean`、`syncSetDir`。
- **主进程（`src/main.js` / `src/preload.js`）**：`shareAccessible()` 未设置直接算离线；启动日志只在「已设置但连不上」时才警告。新增 IPC `sync:setDir`（保存并立刻 `sendSyncEvent` 推新状态，返回 `{ ok, dir, exists, changed, state }` 或 `{ ok:false, error, state }`）与 `sync:pickDir`（系统文件夹选择框 `openDirectory` + `createDirectory`，取消返回 `canceled`；自检模式返回 `{ ok:false, selfTest:true }` 不弹窗）；`sync:scan` 未设置时返回 `unset` 错误而不是「连不上」。`preload.js` 新增 `pv.syncSetDir(dir)`、`pv.syncPickDir()`。
- **参数设置弹窗（`index.html` / `app.css` / `app.js`）**：`.set-body` 与 `.set-foot` 之间新增 `#setSync` 一栏——标题「团队同步 · 共享文件夹」+ 状态字 `#setSyncState`（未设置 / 已连接 / 连不上）、说明小字、路径输入框 `#setSyncDir`（placeholder 为通用示例）、「选择…」`#setSyncPick`、「保存」`#setSyncSave`、提示行 `#setSyncHint`（普通 / 绿色 ok / 红色 warn）。`#setAbout` 仍是弹窗最后一个子元素。交互：点「保存」或回车保存；「选择…」选好后自动保存；清空后保存＝取消共享位置；提示行在保存失败时显示原因并「钉住」（`syncHintSticky`），不被后台定时同步推来的状态刷新冲掉，改输入框 / 再次保存 / 重开设置时解除。每次打开设置都按当前状态回填输入框并刷新状态字。样式新增 `.set-sync*`、`.set-sync-hint.ok/.warn` 与 `.sync-dot.gray`。
- **底栏状态行 / 开关提示（`app.js`）**：`syncPaintStatus` 改为读取状态对象，新增「未设置」档：**灰点「未设置共享位置 · 点此设置」**，点它直接打开参数设置并聚焦到共享文件夹输入框（不再发起扫描）；已设置但连不上仍是红点「共享地址连不上 · 点此重试」，有更新红点「数据更新 时间」，正常绿点「已更新 时间」。开关 `title` 动态显示 `共享位置：<路径>` 或「未设置（到「参数设置 → 团队同步」里填写）」；`index.html` 里原来写死在 `title` 的内网路径已删除。未设置时打开自动上传开关，提示语改为「同步已开启；不过还没设置共享文件夹…」。
- **版本与文档**：`package.json` / `package-lock.json` 0.6.2 → 0.6.3；`APP_VERSION '0.6.3'`、`WHATS_NEW['0.6.3']` 4 条、品牌标签与 `#aboutVer` v0.6.3。`tools/gen-manual.mjs` 更新第 10 节（共享位置怎么设置、四种状态灯）、第 11 节（新增「团队同步 · 共享文件夹」一栏说明）、界面总览底栏行；重新生成 `docs/PromptVault-操作手册.html`（v0.6.3，34,080 B）。`README.md`、`docs/ARCHITECTURE.md`（IPC 表补 `sync:setDir` / `sync:pickDir`）同步更新。`CHANGELOG.md` v0.2.26 旧条目里的内网共享路径脱敏为「内网共享文件夹（v0.6.3 起改为自行配置）」。修正 `tools/_disk.js`、`tools/_testdir.js` 残留的旧版权署名。
- **自检**：新增 `tools/test-v063.js` **25/25**（版本同步 0.6.3 / 源码与手册不再含旧内网路径且无 `SYNC_SHARED_DIR` / 静态接线 / CSS 与 HTML 控件 / 手册更新 / 默认 `dir` 为空且 `configured:false, online:false` / 底栏灰点「未设置共享位置 · 点此设置」与开关提示 / 点状态行打开设置并聚焦输入框 / 设置栏布局（在 `.set-foot` 之前、`#setAbout` 仍最后、不溢出、按钮宽度）/ 相对路径拒绝并标红提示、配置仍为空 / 有效路径保存进 `sync-config.json`、状态「已连接」底栏绿点「已更新」/ 设置提示「已连接：路径」/ 发一份全量包后换到第二个目录（带引号空格）被清洗并保存、`sent`/`done` 重置为空 / 回车保存 / 打不开的路径允许保存但 `exists:false`、状态「连不上」底栏红点「共享地址连不上」/ 「选择…」自检模式返回 `selfTest` / 清空保存回到未设置、提示复原 / 未设置时 `syncScan` 与 `syncSend` 返回「还没设置共享文件夹」/ 重开设置回填。`tools/test-v062.js` 的 `VERSION_SYNCED` 改为「不低于 0.6.2 且各处版本一致」后 **20/20**。回归：`test-sync.js` 47/47、`test-sync-ui.js` 21/21、`test-settings-ui.js` 18/18、`test-v061.js` 22/22、`test-v060.js` 40/40、`test-v052.js` 11/11、`test-v050.js` 34/34、`test-containment.mjs` 23/23、`unit-core.mjs` 34/34；`npm run lint` 0 error（46 条既有 warning）。
- **截图**：`preview/v0.6.3-01-settings-sync.png`（参数设置弹窗：三项行距 + 「团队同步 · 共享文件夹 已连接」输入框 / 选择… / 保存 / 绿色提示 + 底部开发者信息行）、`preview/v0.6.3-02-statusbar-unset.png`（未设置时底栏右侧：打开数据目录｜同步开｜灰点 未设置共享位置 · 点此设置）。
- **打包与端到端核查**：`npm run dist` 成功；`tools/verify-ocr-packaged.js dist/win-unpacked/PromptVault.exe` **18/18**（OCR 5 行、2,466 ms；含 `ASAR_HAS_HELP_MANUAL` 手册与仓库逐字节一致）；`tools/verify-help-packaged.js` 在 `dist/win-unpacked` 与交付目录副本各跑一次均 **7/7**（首次启动偶发页面未加载完导致 2 项失败，复跑通过）。交付副本 `verify-containment.js`：程序目录内只新增 `PromptVault-data`、子进程专属 TEMP 为空、AppData 无新增；程序目录外仍是 `D://TEMP` 顶层偶发的其它工具临时文件（与 PromptVault 无关）。
- **打包交付**：`dist/PromptVault-0.6.3-免安装目录版/`（709 文件 / 898,628,962 B；`PromptVault.exe` 250,925,568 B，SHA-256 `e1c42d27cf76831c56058c4864b924476634ea5f26407a7cd90c4f149d3a62f9`；`resources/app.asar` 53,873,236 B，SHA-256 `0e93bb40166e8c4ff1b43fd6e205e0790d036a36e54b91edb98a0106ddad8f97`；数据沿用 v0.6.2：24 素材包 / 136 图 / 26 Inbox / 8 文件夹；`sync-config.json` 新 `installId pv_e9baefc213`、`dir:""`（升级后先显示「未设置」，每人填一次共享位置）、`upload:false`、`lastSyncAt:0`；`使用说明.txt` 更新为 v0.6.3 并新增第四节）。`dist/PromptVault-0.6.3-免安装目录版.zip` 602,054,229 B，SHA-256 `facfa6b1121fae0a7b816dcbc6a6d1ac0a0de0a34c51a6cf986d71919ccf7529`，1,084 条目 / 709 文件，UTF-8 文件名、CRC 校验通过。
- **边界**：从旧版升级后，原配置里没有 `dir`（旧版强制写空）→ 首次打开显示「未设置共享位置」，到参数设置里填好共享路径即可恢复团队同步；老版本同事与新版本混用不受影响（同步包格式未变，仍是 `pv_*` 文件夹 + `bundle.json` / `manifest.json`）。

## v0.6.2 开发者信息（jimmy-白石 · https://github.com/h270009877/）

- **统一署名**：开发者 `jimmy-白石`，联系方式 `https://github.com/h270009877/`；`package.json` 的 `author` 改为 `{ name: "jimmy-白石", url: "https://github.com/h270009877/" }`，`build.copyright` 改为 `Copyright © 2026 jimmy-白石 (https://github.com/h270009877/)`；源码 SPDX 头（`src/**`、`tools/**`、`eslint.config.mjs`，共 80 个文件）由 `PromptVault contributors` 改为 `Copyright (c) 2026 jimmy-白石`。
- **设置面板底部**：参数设置弹窗（`#settingsMask`）最底部新增 `#setAbout` 开发者信息行（分隔线上方为原有三项行距设置与「恢复默认 / 完成」）：`开发者 jimmy-白石 · PromptVault 提示词库 v0.6.2 · GitHub：h270009877`；版本号由 `APP_VERSION` 运行时回填（`#aboutVer`），GitHub 入口是 `button#aboutLink`（title 说明默认浏览器 + 完整 URL），点击走已有 `app:openExternal`（只放行 http/https），失败弹 toast。
- **托盘「关于」**：`buildTray()` 的菜单模板抽成 `trayMenuTemplate()`，在「打开数据目录」与「退出 PromptVault」之间新增「关于 PromptVault（开发者：jimmy-白石）」；点击 `showAboutDialog()` 用 `dialog.showMessageBox` 弹出关于框（标题「关于 PromptVault 提示词库」、正文 `PromptVault 提示词库 v0.6.2`、详情含开发者 / 联系方式 / 版权 / MIT 许可，按钮「访问开发者主页」「关闭」默认与取消都落在关闭；点主页按钮经 `openExternalUrl()` 用默认浏览器打开）。主进程把「打开外部链接」抽成 `openExternalUrl()`，渲染层 `app:openExternal` 与关于框共用同一套校验；关于信息由 `aboutInfo()` 统一生成（版本读 `package.json`，避免开发运行时 `app.getVersion()` 返回 Electron 版本）。
- **EXE 版权栏**：electron-builder 打包后 `PromptVault.exe` 版本信息——公司 `CompanyName = jimmy-白石`、`LegalCopyright = Copyright © 2026 jimmy-白石 (https://github.com/h270009877/)`、`FileVersion 0.6.2` / `ProductVersion 0.6.2.0`。
- **使用说明**：发布包 `使用说明.txt` 标题行下新增「开发者：jimmy-白石    联系方式：https://github.com/h270009877/」，并新增「四、v0.6.2 更新内容（开发者信息）」（原 v0.6.1 一节改为「附：」）。
- **仓库 README 与 LICENSE**：README 标题下加开发者署名行、新增「## 开发者」章节（开发者 / 联系方式 / 软件内查看位置 / MIT 版权）；`LICENSE` 第 3 行改为 `Copyright (c) 2026 jimmy-白石 (https://github.com/h270009877/)`。
- **操作手册**：`tools/gen-manual.mjs` 第 11 节、托盘 FAQ、第 15 章「版本、许可与致谢」与页脚补上开发者与联系方式（纯文本、不可点外链，保持手册零外部资源）；重新生成 `docs/PromptVault-操作手册.html`（v0.6.2，32,682 B）。
- **自检**：新增 `tools/test-v062.js` **20/20**（版本同步 0.6.2 / author 与 copyright / LICENSE 行 / README 开发者章节 / 手册含开发者 / 81 个 SPDX 头均为 jimmy-白石且无旧署名 / 主进程常量化 / 设置弹窗底部位置在 `.set-foot` 之后且不溢出 / 内容与链接 title / 链接可点尺寸 110×15 / 点击 GitHub 记录到 `https://github.com/h270009877/` / 托盘菜单含「关于」且位于退出之前两段分隔线之间且保留原有菜单项 / `aboutInfo()` 版本与字段 / 关于框标题·正文·详情·按钮·默认按钮 / 关闭不弹浏览器 / 「访问开发者主页」打开正确 URL / 托盘「关于」点击弹出同一关于框）。`tools/test-v061.js` 的 `MANUAL_OFFLINE_AND_SAFE` 断言由「正文不得出现 http(s):// 文本」改为「不得加载外部资源」（无脚本 / 无外链 `<a href>` / 无外链图片样式 / 自带 CSP），**22/22** 通过。`tools/test-containment.mjs` **23/23**、`tools/unit-core.mjs` **34/34**、`npm run lint` **0 error**。回归：v0.6.0 40/40、v0.4.10 19/19、v0.3.11 13/13、v0.5.0 34/34、v0.4.5 42/42、v0.4.0 41/41、设置界面 18/18、退出 3/3 全部通过。
- **截图**：`preview/v0.6.2-01-settings-about.png`（参数设置弹窗整窗：底部一行「开发者 jimmy-白石 · PromptVault 提示词库 v0.6.2 · GitHub：h270009877」）。
- **打包与端到端核查**：`npm run dist` 成功；`tools/verify-ocr-packaged.js dist/win-unpacked/PromptVault.exe` **18/18**（OCR 5 行、2,434 ms）；`tools/verify-help-packaged.js` 在 `dist/win-unpacked` 与交付目录副本各跑一次均 **7/7**。交付：`dist/PromptVault-0.6.2-免安装目录版/`（709 文件 / 898,613,343 B；`PromptVault.exe` 250,925,568 B SHA-256 `22fb1aa26238d69be9880d9629d305d40f9fe2d15651f11f9154852fedf715a1`；`resources/app.asar` 53,859,042 B SHA-256 `9340f8335eff05e11475d48ac14cb2b6f790e4bde63e34b69f059b2605011139`；数据沿用 v0.6.1：24 素材包 / 136 图 / 26 Inbox / 8 文件夹；`sync-config.json` 新 `installId pv_0a21cb07ed`、`upload:false`、`lastSyncAt:0`）与 `dist/PromptVault-0.6.2-免安装目录版.zip`（602,049,692 B，SHA-256 `bee025f59b471488b4cb4b11283739c20f20c9de36c5b3d67a6f2ec0d88472f4`，1,084 条目 / 709 文件，UTF-8 文件名、CRC 校验通过）。

## v0.6.1 顶栏「帮助」：独立窗口打开离线操作手册
- **顶栏「帮助」按钮**：标题栏右侧（「分组收集」与快捷键速查图标之间）新增「? 帮助」按钮 `#btnHelp`：白底细边框胶囊（宽约 61px、高 28px，与相邻按钮留 6px 间距不重叠），带问号圆圈图标 + 「帮助」文字，`title` 写明「帮助：打开操作手册（离线内置，独立窗口）」。点击后发 `app:help` IPC；请求期间按钮置灰防连点，失败时提示条说明原因。
- **独立窗口打开手册**：主进程新增 `openHelpWindow()`，用独立 `BrowserWindow`（1180×860，最小 860×600，可缩放、非模态、不挂父窗口，默认系统边框 + `autoHideMenuBar`）加载 `docs/PromptVault-操作手册.html`；不挂 preload、`sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`，页面里拿不到 `require` / `process` / `window.pv`。`show: false` 创建，`ready-to-show` 时显示，加载失败 / 文件缺失则销毁窗口并返回 `{ ok:false, error }`，界面弹出提示条，不留空白窗。已经开着时再点只做 `restore / show / focus` 并返回 `{ ok:true, focused:true }`，不会多开；关掉后不影响主界面，再点会重新打开。
- **离线内置、随包分发**：`build.files` 增加 `docs/PromptVault-操作手册.html`，手册打进 `resources/app.asar` 的 `docs/` 目录（约 32 KB，单文件、无外部资源）；开发运行时读仓库 `docs/`，打包后读 `app.asar/docs/`，完全离线。手册 `<head>` 增加 CSP `default-src 'none'; style-src 'unsafe-inline'; img-src data:`；文档里不含任何脚本、外链、图片，只有同页目录锚点（`#s1`…`#s15`）。
- **安全守卫**：`web-contents-created` 的导航守卫新增 `isHelpFileUrl(url)`——只精确放行手册这一个文件的 `file://` 地址，手册窗口尝试跳到外部网址会被 `will-navigate` 拦下；同页目录锚点正常跳转。
- **手册内容自动同步**：`tools/gen-manual.mjs` 的「界面总览 · 顶栏」一行加入「帮助（打开本手册）」，并在总览后新增帮助提示框；版本号 / 快捷键 14 条 / 大图工具栏 11 个按钮仍从源码自动解析。重新生成后为 v0.6.1（32,093 B）。
- **改动位置**：`src/main.js`（`HELP_FILE`、`isHelpFileUrl`、`openHelpWindow`、`app:help`、导航守卫放行、调试导出 `getHelpWin`）、`src/preload.js`（`openHelp`）、`src/renderer/index.html`（`#btnHelp`、品牌标签 v0.6.1）、`src/renderer/app.css`（`.tb-btn.tb-help`）、`src/renderer/app.js`（`APP_VERSION '0.6.1'`、`WHATS_NEW['0.6.1']` 3 条、`#btnHelp` 点击处理与失败提示）、`tools/gen-manual.mjs`、`docs/PromptVault-操作手册.html`（重新生成）、`package.json`（版本 0.6.1、`build.files` 纳入手册）、`package-lock.json`、`README.md`、`docs/ARCHITECTURE.md`（IPC 表 / 安全模型 / 测试 / 打包白名单）、`tools/verify-ocr-packaged.js`（新增 `ASAR_HAS_HELP_MANUAL`）、新增 `tools/test-v061.js` 与 `tools/verify-help-packaged.js`。
- **自检**：新增 `tools/test-v061.js` **22/22**（版本同步 / 打包白名单含手册 / 手册 15 章 + CSP + 无脚本外链 / preload 暴露 openHelp / 顶栏按钮位置、尺寸、不重叠、位于快捷键按钮之前 / 点击打开独立窗口并从 `docs/` 加载 / 窗口内 15 章目录、Hero 版本、帮助提示均正常且无横向溢出 / 严格沙箱（`require`、`pv`、`process` 均 undefined）/ 非模态且可见 / 目录锚点 `#s7` 可跳 / 外部网址被拦 / 分辨率 1164×821 截图 / 再次调用复用同一窗口且标记 focused / 连点仍只有 1 个手册窗 / 按钮恢复可点 / 关掉手册主界面仍正常 / 再点重新打开新窗口 / 手册缺失返回 `{ ok:false, error }` 不弹空白窗）。`tools/test-containment.mjs` **23/23**、`tools/unit-core.mjs` **34/34**、`npm run lint` **0 error**（46 条既有 warning）。回归：`test-v060.js` 40/40、`test-v0410.js` 19/19、`test-v0311.js` 13/13、`test-v050.js` 34/34、`test-quit.js` 3/3 全部通过。
- **截图**：`preview/v0.6.1-01-help-window.png`（独立窗口里的手册首屏：左侧 15 章目录 + 右侧 Hero 与第 1 章）、`preview/v0.6.1-02-main-topbar.png`（顶栏右侧：分组收集 · Ctrl+Alt+Space 唤起 · ? 帮助 · 快捷键 · 参数设置 · 收起 · 退出）。
- **打包与端到端核查**：`npm run dist` 成功；`tools/verify-ocr-packaged.js dist/win-unpacked/PromptVault.exe` **18/18**（新增 `ASAR_HAS_HELP_MANUAL`：asar 内有 `docs/PromptVault-操作手册.html` 且与仓库逐字节一致；打包 EXE 真实 OCR 仍识别夹具图 5 行，2,371 ms）。新增 `tools/verify-help-packaged.js`：用 `--remote-debugging-port` 启动打包 EXE，通过 DevTools 协议真实点击主界面 `#btnHelp`，确认新出现的手册页面目标地址为 `…/resources/app.asar/docs/PromptVault-操作手册.html`、标题含 `操作手册 v0.6.1`、页面 15 章齐全、`require` / `window.pv` 均 undefined、连点后手册目标仍只有 1 个——`dist/win-unpacked` 与交付目录副本各跑一次均 **7/7**。交付目录副本 `verify-containment.js`：程序目录内只新增 `PromptVault-data`、子进程专属 TEMP 为空；程序目录外仅 `D:/TEMP` 出现其它工具（命令执行沙箱 / 助手自身临时目录）新建的临时条目，与 PromptVault 无关（同次运行中专属 TEMP 为空可佐证）。
- **打包交付**：`dist/PromptVault-0.6.1-免安装目录版/`（709 文件 / 898,606,997 B；`PromptVault.exe` 250,925,568 B，SHA-256 `AB44AA50FA93539A5BEBB380B78E9472C43E62743205E648953D10F2FAC2652F`；`resources/app.asar` 53,853,639 B；数据来自 v0.6.0 交付目录：`data.json` lines 24 / assets 136 / inbox 26 / folders 8；`sync-config.json` 新 `installId pv_2af595c861`、`upload:false`、`lastSyncAt:0`、无 BOM；`使用说明.txt` 更新为 v0.6.1 并新增第四节）。`dist/PromptVault-0.6.1-免安装目录版.zip` 602,047,639 B，SHA-256 `ED48936723BCCC42BE55D56AC9BB9B07F25B52588086830A0B8E47DD34BBDAD6`，文件名 UTF-8 标记、CRC 校验通过，顶层目录 `PromptVault-0.6.1-免安装目录版`，1084 条目 / 709 文件。
- **边界**：手册窗口是普通独立窗口（会出现在任务栏），关闭它不会退出软件；软件顶栏「帮助」只打开内置手册，不访问网络。`dist/win-unpacked` 等中间产物已清理（`dist/_delivery_check`、`dist/_contain_check` 用完即删）。

## v0.6.0 大图预览悬浮工具栏（旋转、裁切、缩放三件套、另存为、OCR 文字识别）
- **悬浮工具栏**：大图预览浮层顶部居中新增一条胶囊形悬浮工具栏 `#imgLightboxTools`（在图片正上方，不压住图片主体；按钮带图标与文字，悬停有 `title` 说明）。按钮从左到右：**旋转｜裁切｜缩小 −、当前百分比、放大 ＋｜适合、1:1｜另存为、OCR 识别｜打开位置｜还原**（「还原」仅做过旋转/裁切时出现）。工具栏在「适合且 100%」以外的缩放状态下仍可操作；裁切模式下整条工具栏与左右箭头隐藏，换成裁切提示条。
- **旋转（每次顺时针 90°）**：主进程 `lb:rotate` 用 Electron `nativeImage` 位图旋转（`dst(H-1-y, x) = src(x, y)`），结果以 PNG dataURL 回到预览；可连续点，累计转满 4 次（且未裁切）自动还原成原图显示；快捷键 `R`。提示「已顺时针旋转 90°（点「另存为」才会存成文件）」/「已旋转回原图方向」。
- **裁切**：点「裁切」进入裁切模式（快捷键 `C`）：整屏压暗、选框内保持原图亮度，右下角实时显示选框的原图像素尺寸（`宽 × 高`）。在图上拖出要保留的区域（整张图状态下任意位置按下即视为重新框选）；四角各有一个方形手柄可调大小（最小 16 原图像素，右上角手柄往右下拖＝右边右移变宽 + 上边下移变矮，与常见修图软件一致）；选框不是整张图时框内拖动可平移选框，框外拖动重新框选。顶部裁切条含「取消」「确认裁切」（快捷键 `Enter` 确认、`Esc` 取消裁切而不关大图，再按 `Esc` 才关预览）。没框选新区域直接确认不会乱裁，提示「没有框选新区域，已退出裁切」；裁切中 `←` `→` 不翻页。
- **缩放三件套 + 适合 + 1:1**：`−` 缩小、中间百分比显示当前绝对比例（点击回到「适合窗口」）、`＋` 放大；「适合」让整张图完整显示（快捷键 `0`）；「1:1」按原始像素显示（快捷键 `1`）；滚轮缩放（`passive:false`，以鼠标指针为锚点：`tx' = k·tx − (k−1)·dx`），绝对比例限制 10%–800%，单步系数 `clamp(0.8, 1.25, 1.0015^-deltaY)`；放大后按住拖动平移（移动 <4px 不算拖拽，`cursor:grab/grabbing`）；双击图片在「适合」与「1:1」之间切换；快捷键 `+` / `-` / `0` / `1`。非「适合且 100%」时左右翻页热区自动收起（箭头按钮仍可点），避免误触翻页。
- **另存为**：`lb:saveEdited` 弹出系统保存对话框（标题「另存为（选择存放位置，库里原图不受影响）」，默认文件名 `原名-旋转/裁切/裁切旋转.png`，默认目录 `PromptVault-data\exports`，可选 PNG / JPEG，文件名没写扩展名自动补 `.png`）；`.jpg/.jpeg` 用 JPEG 质量 92 编码，其余 PNG。做过旋转/裁切就保存当前画面；没做过则走原有 `assetSaveAs` 直接原样拷贝库里原图。取消对话框返回 `{ ok:false, canceled:true }`，不提示错误。**旋转与裁切只在预览内存里生效，不写回素材库、不改原图**；换图或关预览即丢弃。
- **OCR 文字识别（离线、免费商用）**：主进程 `lb:ocr` 把当前画面（有旋转/裁切用编辑中的 dataURL，否则读库里原图）交给 `src/ocr.js` 的 `recognizeBuffer`，识别出的多行文字按 `\n` 拼接，直接 `clipboard.writeText` 写入剪贴板，界面提示「OCR 完成：识别 N 行文字，已复制到剪贴板」；图里没有文字提示「OCR 完成，但图里没有识别到文字」；识别中按钮置灰并显示「识别中…」，同一时间只跑一个任务（并发会提示「上一次 OCR 还在识别中」）。技术选型：**RapidOCR（Apache-2.0）** 的 Node.js 实现 npm 包 `rapidocr-node@0.3.4`（Apache-2.0，作者 OSpoon），引擎 `onnxruntime-node@1.30.0` + `sharp`，模型为 RapidOCR v3.10.0 的 **PP-OCRv4 mobile**（检测 4.7 MB、方向分类 0.57 MB、识别 10.9 MB + 字典 26 KB，均 Apache-2.0，权属 PaddleOCR / RapidOCR）。模型与许可文本（`LICENSE-RapidOCR.txt`、`LICENSE-rapidocr-node.md`、`MODEL-LICENSES-rapidocr-node.md`、`NOTICE-rapidocr-node.md`）**随程序内置在 `src/ocr-models/`（约 16 MB）**，`autoDownloadModels:false` / `autoDownloadFonts:false`，**完全不联网、不下载、不往程序目录外写文件**。懒加载单例（第一次点 OCR 才 `import('rapidocr-node')` 并加载模型），`before-quit` 时 `closeEngine()` 释放。实测（Electron 主进程内，960×360 中文夹具图 5 行）：首次含建引擎约 2.0–3.3 秒，热识别约 0.7–0.8 秒。
- **打开位置 / 还原**：「打开位置」调 `shell.showItemInFolder` 打开当前图所在文件夹并选中文件；「还原」清空 `lbEdit` 回到库里原图并重置缩放。
- **状态保持不串图**：新增 `lbAssetId / lbEdit / lbView / lbCrop / lbDrag / lbBusy / lbOcrBusy`；换图、关预览、`lbResetAll()` 全部复位；图片 `load` 后重新应用视图与裁切框位置，窗口 `resize` 同步重算。
- **改动位置**：新增 `src/imgedit.js`（`dataUrlToBuffer / loadImage / rotateBitmapCW / rotateCW / crop / pngDataUrl / encodeForFile`）、`src/ocr.js`、`src/ocr-models/`（4 个模型文件 + 4 个许可文本；后续开源合规补做时新增 `LICENSE-onnxruntime-node.txt`、`README.md`）、`tools/fixtures/ocr-sample.png`（960×360 中文测试图）+ `README.txt`、`tools/test-v060.js`、`tools/verify-ocr-packaged.js`（打包产物 OCR 端到端核查）；修改 `src/main.js`（`lb:rotate / lb:crop / lb:saveEdited / lb:ocr` 四个 IPC、`lbEditSource`、`ocr.closeEngine()`）、`src/preload.js`（`lbRotate / lbCrop / lbSaveEdited / lbOcr`）、`src/renderer/index.html`（工具栏、裁切条、裁切层与手柄、版本号 v0.6.0）、`src/renderer/app.css`（`.lb-tools / .lb-tool / .lb-sep / .lb-cropbar / .lb-crop-layer / .lb-crop-box / .lb-crop-h / .lb-crop-size`、`.is-actual / .is-pannable / .is-dragging`、`.img-lightbox{overflow:hidden}` 等）、`src/renderer/app.js`（`APP_VERSION='0.6.0'`、`WHATS_NEW['0.6.0']`、预览状态机与上述函数、`bindLightboxHot` 的滚轮/拖拽/双击/裁切指针事件、快捷键）；`package.json`（版本 0.6.0、`dependencies.rapidocr-node: 0.3.4`、`build.asarUnpack` 解包 `node_modules/onnxruntime-node/**`、`node_modules/sharp/**`、`node_modules/@img/**`、`src/ocr-models/**`；`build.files` 排除 darwin/linux/win32-arm64 的 onnxruntime 与 `@img/sharp-wasm32`）；`tools/test-sync-ui.js`（第 3 步原来固定等启动 13 秒再放同事新包，机器忙/启动变慢时会被启动 8 秒后的自动收取抢跑；改为轮询 `window.pv.syncState().lastSyncAt > 0` 确认首检真的跑完，新增 `SYNC_BOOT_AUTOSCAN_FINISHED`）；`tools/test-containment.mjs`（新增 5 项 OCR 围栏断言：模型与 Apache 许可内置 / 引擎离线不下载 / asar.unpacked 路径改写与本地编辑 / 原生模块与模型解包配置 / 识别结果写剪贴板）；`tools/verify-containment.js`（只拦截「同一个 EXE 路径」的进程，别的副本如用户旧版便携在 TEMP 里的进程不再误挡）。
- **自检**：新增 `tools/test-v060.js` **40/40**（A 版本同步 / B 工具栏按钮齐全且可见、位于图片上方不挡图、版本号 / C 旋转 90° 尺寸互换与 4 次还原、提示语 / D 缩放三件套、适合、1:1、滚轮以光标为锚、拖拽平移、`layoutLightboxHot` 让位 / E 裁切进入与 UI、拖动框选、右上角手柄（变宽变矮）、确认裁切后图像尺寸与说明更新、Esc 与取消按钮、未框选确认不裁 / F 另存为 PNG / JPEG（打桩保存对话框）、取消不报错、未编辑时走原图拷贝 / G OCR 原图、旋转裁切后的图、无文字图、识别结果与剪贴板一致 / H 还原、翻页复位、Esc 关预览）；`tools/test-containment.mjs` **20/20**；`tools/verify-ocr-packaged.js` **15/15**（打包产物内 `app.asar.unpacked/src/ocr-models` 4 个模型齐全、onnxruntime-node 仅 win32-x64、sharp win32 二进制、asar 无 tools/preview、无外平台二进制、包内版本 0.6.0 与依赖 rapidocr-node 0.3.4、asar 内 src 7 个关键文件与源码逐字节一致、以打包 EXE 的 Node 模式真实识别夹具图 5 行中文全部命中）。回归：全量 `node tools/run-all.js` **45/45 项全部通过（947 秒）**；其中首轮唯一失败 `test-sync-ui.js` 是固定等 13 秒的时序问题（机器忙时启动慢，被启动 8 秒后的自动收取抢跑），改为轮询 `lastSyncAt > 0` 后复跑 21/21，最终全量复跑 45/45；`test-v046.js` 25/25、`test-extra.js` 31/31、`test-v045.js` 42/42、`test-org.js` 66/66、`test-datadir.js` 27/27、`test-quit.js` 3/3、`test-v050.js` 34/34、`test-v052.js` 11/11 全部通过。
- **截图**：`preview/v0.6.0-01-toolbar.png`（工具栏：旋转｜裁切｜− 33% +｜适合 1:1｜另存为 OCR 识别｜打开位置；位于图片上方）、`preview/v0.6.0-02-crop.png`（裁切模式：压暗 + 亮框 + 四角手柄 + 尺寸标签 + 顶部裁切条）。
- **第三方开源代码清单与版权声明（2026-12-31 补做，开源合规）**：新增 `THIRD-PARTY-CODE.md`——按功能列出用到的 GitHub 免费商用开源代码 / 模型：`rapidocr-node 0.3.4`（<https://github.com/OSpoon/RapidOCRNode>，Apache-2.0）、RapidOCR v3.10.0（<https://github.com/RapidAI/RapidOCR>，Apache-2.0）、PaddleOCR PP-OCRv4 mobile 模型（<https://github.com/PaddlePaddle/PaddleOCR>，Apache-2.0）、`onnxruntime-node 1.30.0`（<https://github.com/microsoft/onnxruntime>，MIT）、`sharp 0.35.5` / libvips（Apache-2.0 / LGPL-3.0-or-later）、Electron 45.8.2 / Chromium（MIT / 见 `LICENSES.chromium.html`）；并写明其余功能均为自写、无第三方复制。`src/ocr.js` 文件头加入归属声明块，写入各项目版权行原文：`Copyright (c) 2026 OSpoon`、`Copyright (c) 2021 RapidOCR Authors`、`Copyright (c) 2016 PaddlePaddle Authors`、`Copyright (c) Microsoft Corporation` 及 sharp/libvips 许可说明（不含任何联网地址，保持离线围栏断言）。因 `onnxruntime-node@1.30.0` 的 npm 包未随附 LICENSE 文件，按 MIT 要求补 `src/ocr-models/LICENSE-onnxruntime-node.txt`（MIT 全文 + `Copyright (c) Microsoft Corporation`）；新增 `src/ocr-models/README.md` 逐文件列出来源 URL、版权行与许可证。`使用说明.txt` 增加「开源与版权声明」段（UTF-8 BOM，6583 B）。`README.md`、`CONTRIBUTING.md`、`docs/ARCHITECTURE.md` 与 `tools/gen-third-party-notices.mjs`（重新生成 `THIRD-PARTY-NOTICES.md`）同步更新；`tools/test-containment.mjs` 增加 3 项断言（源码含版权行、清单含各仓库 URL 与许可证、`ocr-models` 许可文件齐全）→ **23/23**；`tools/verify-ocr-packaged.js` 增加 2 项（解包目录 6 个许可 / 说明文件齐全、asar 内 `src/ocr.js` 含版权行）→ **17/17**；`npm run lint` 0 error（46 条既有未使用变量提示）。随后 `npm run dist` 重新打包（35 秒），`node tools/verify-ocr-packaged.js dist/PromptVault-0.6.0-免安装目录版/PromptVault.exe` 17/17（打包 EXE 真实 OCR 仍识别 5 行中文，4227 ms）；在临时副本上 `node tools/verify-containment.js` 仍 `CONTAINMENT CHECK PASSED`（程序目录外零新增、专属 TEMP 为空）。
- **打包交付（2026-12-31，含上述声明后重打）**：`npm run dist` 成功打出 `dist\win-unpacked`，组装为 `dist\PromptVault-0.6.0-免安装目录版\`（709 文件 / 898,567,897 B，含 `PromptVault.exe`、`resources\app.asar`（53,815,510 B）与 `resources\app.asar.unpacked`（`src\ocr-models` 含 4 个模型 + 6 个许可 / 说明文件、`node_modules\onnxruntime-node|sharp|@img`）、`PromptVault-data\`、`使用说明.txt`〔UTF-8 BOM，CRLF〕）并压缩为 `dist\PromptVault-0.6.0-免安装目录版.zip`（607,444,831 B；SHA-256 `FB03C7F4E3F26E168897C5C7674CD21E811ADA3D7EC267FECA93A40A1C489E8D`）。`PromptVault.exe` 250,925,568 B，SHA-256 `6D4479358654AB7BF19C7583E44BCE4DF9B54B8F2E2C057C7F13C465614827D4`。数据来自 v0.5.3 交付目录（`data.json` lines 24 / assets 136 / inbox 26 / folders 8）；`sync-config.json` 全新 `installId pv_586d637f18`、`upload:false`、`lastSyncAt:0`、无 BOM。zip 已解压校验：顶层 `PromptVault-0.6.0-免安装目录版`、709 文件 / 898,567,897 B、EXE SHA-256 一致、数据与说明核对通过、OCR 模型 4 个与 6 个许可 / 说明文件均在。`node tools/verify-containment.js` 对打包目录版核查 `CONTAINMENT CHECK PASSED`：程序目录只新增 `PromptVault-data`，子进程专属 TEMP 为空，程序目录外各监视位置无新增。
- **备注 / 边界**：OCR 识别结果为纯文本并复制到剪贴板（不落库、不传网）；手写体 / 艺术字 / 复杂排版识别率会下降。旋转、裁切不写回素材库，只在预览生效（另存为才落盘）。`dist\win-unpacked` 与 `builder-debug.yml` 为打包中间产物，交付后清理。开发机当前运行中的旧版便携 EXE（位于 `D:\TEMP\...\PromptVault.exe`，2026-12-31 14:52 起）是用户自己开着的旧版本，本次未动它，仅提示可退出后手动删除旧 TEMP 残留。

## v0.5.3 运行文件全部收拢在程序目录内
- **运行目录全部显式钉在程序目录内**：`initDataDir` 在调用 `requestSingleInstanceLock` 之前把 `userData`、`sessionData`（会话 / 缓存）、`logs`（日志）、`crashDumps`（崩溃转储）全部设置到程序目录的 `PromptVault-data`（及其 `logs`、`Crashpad` 子目录）；`store` 仍然只以 `app.getPath('userData')` 为根。
- **旧版 AppData 数据迁移改为只读复制**：`prepareDataDir` 读取 `%APPDATA%\PromptVault 提示词库` 时只复制到程序目录，不再给旧目录改名成「已迁移备份」、不再写 `.pv-migrated` 标记；旧目录原样保留，程序目录外不新增 / 不修改任何文件（旧版遗留的 `.pv-migrated` 仍兼容跳过）。
- **另存与导出默认位置回到程序目录**：`asset:saveAs`（另存大图）、`share:exportHtml`（导出只读 HTML）、`export:pack`（导出素材包）的保存 / 选择对话框默认目录改为 `PromptVault-data\exports`，不再默认指向「下载 / 文档」；用户在对话框里仍可主动选程序目录外的位置。
- **不再默认分发会自解压到 TEMP 的单文件便携 EXE**：`package.json` 默认 `dist` 脚本与 `build.win.target` 改为 `dir`（免安装目录版）；保留 `npm run dist:portable` 供需要单文件时使用（它启动时会自解压到系统 TEMP，不满足「零外部文件」要求，因此不作为本次交付）。实测旧便携版在 `D:\TEMP` 留下随机名解压目录（内含 PromptVault.exe / resources），目录版不会再产生。
- **自检与端到端核查**：新增 `tools/test-containment.mjs`（15 项：版本同步 / 四个运行路径显式指向 / 不引用下载·文档·临时目录 / 导出默认目录 / store 单根 / 迁移只读且旧目录逐字节不变 / 外部无暂存残留 / 打包默认目标 dir）15/15 通过；新增 `tools/verify-containment.js` 对打包后的目录版做真实启动 + 文件快照核查，结果：程序目录只新增 `PromptVault-data`（其余无新增）、子进程专属 TEMP 为空、AppData / 系统 TEMP / 用户目录 / AppData\LocalLow / Local\Temp / ProgramData / Documents / Downloads 顶层均无新增条目，PASS。回归 `test-datadir.js` 27/27（迁移断言更新为只读复制）、`test-v052.js` 11/11（版本断言改为随 package.json 动态匹配）、`test-quit.js` 3/3、`test-sync.js` 47/47、`test-sync-ui.js` 20/20、`test-v0410.js` 19/19、`test-v045.js` 42/42、`test-v046.js` 25/25 全通过。
- **边界说明**：团队同步若在界面开启且共享盘可达，仍会把同步包写到指定的共享文件夹（这是同步功能本身）；另存 / 导出时用户在系统对话框里主动选到程序目录外也属用户指定位置；「打开来源链接」会调用系统浏览器（浏览器自身文件由浏览器管理）。本机自动运行产生的文件已全部收在程序目录内。
- **打包交付**：`dist/PromptVault-0.5.3-免安装目录版/`（`PromptVault.exe` 250,925,056 B，SHA-256 `6BEA54F66DB3FF9004CD53D094C6C8DEAA10E6BE7999D7100896CB7688FC9B09`）与 `dist/PromptVault-0.5.3-免安装目录版.zip`（549,075,416 B；解压校验 625 文件、768,199,458 B、EXE SHA-256 一致、使用说明 UTF-8 BOM、sync-config 无 BOM 且为新 installId `pv_7e79232ae6`、upload=false、携带数据 assets 272 / files 2 / library 274 文件与原目录一致）。
- **截图 / 说明**：`dist/PromptVault-0.5.3-免安装目录版/使用说明.txt`（含为什么改用目录版、目录结构、旧 TEMP 残留清理提示）。


- **悬浮球缩小**：桌面悬浮球球体由 68×68px 缩到 48×48px（参照豆包桌面端悬浮图标的量级），旋转外环 54px、中心星标 21px、角标 15px 同步缩小；悬停放大、拖拽、吸边、点击弹出主界面等交互不变。
- **窗口同步收窄**：悬浮球窗口由 112×118 收到 92×86，气泡提示「打开提示词库」同步缩小并仍在窗口内完整显示；主界面贴球弹出的位置改按新球心（46, 32）对齐。
- **旧位置不丢**：读取旧版 `ball-pos.json`（112×118 窗口坐标）时按旧球心 (56, 40) 换算成同一球心位置，新保存的位置带 `v: 2` 标记；拖拽时的最小可见宽度按新窗口调整。
- **改动位置**：`src/renderer/ball.html`（窗口、球体、外环、光晕、星标、角标、提示尺寸）、`src/main.js`（`BALL_W / BALL_H`、`BALL_CX / BALL_CY`、`BALL_KEEP`、`loadCfg / saveCfg` 位置换算、`positionMainNearBall` 与拖拽边界）、版本号 `0.5.2`（`package.json`、`index.html`、`app.js` `APP_VERSION` 与 `WHATS_NEW`）。
- **自检与回归**：新增 `tools/test-v052.js`（11 项：版本同步 / 窗口 92×86 / 球体 48 / 外环 54 / 星标 21 / 角标 15 / 球体与提示均在窗口内 / 无滚动条 / 旧位置换算 / 主界面按新球心贴球弹出），11/11 通过；回归 `test-quit.js` 3/3、`test-sync.js` 47/47、`test-sync-ui.js` 20/20（首轮偶发被启动 8 秒自动收取抢跑，复跑通过）、`test-v0410.js` 19/19、`test-v045.js` 42/42、`test-v046.js` 25/25 通过。
- **截图**：`preview/v0.5.2-01-ball.png`（缩小后的悬浮球 92×86 窗口截图）。
- **打包交付**：`dist/PromptVault-0.5.2-portable.exe`（136,093,096 B；SHA-256 `9FA8181489D0E7927E0A1A00A79E5FD99A4E79BACB7C0FE5B56B8FD4D506EE25`），已解包核对 `package.json` 0.5.2、品牌 v0.5.2、`APP_VERSION '0.5.2'`、球体 48px 与主进程新窗口尺寸均在包内；`dist/win-unpacked` 与 `builder-debug.yml` 已清理。

## v0.5.1 关闭主窗口彻底退出
- **关闭窗口不再退到后台**：点击右上角 ✕、按 Alt+F4、从任务栏关闭窗口，都会走完整退出流程：主窗口、桌面悬浮球、系统托盘图标、定时同步任务、剪贴板盒子池监听全部停止，进程真正结束。
- **「收起到悬浮球」保持不变**：标题栏「—」按钮、Esc、托盘/悬浮球切换仍然只隐藏主界面，后台常驻（同步、托盘、悬浮球继续工作）。
- **退出清理补强**：`before-quit` 里主动销毁托盘图标，避免退出瞬间托盘残影；修复地址 `src/main.js` 的 `mainWin.on('close')` 与 `before-quit`。
- **自检**：新增 `tools/test-quit.js`（3 项：系统关闭主窗口彻底退出 / 标题栏 ✕ 彻底退出 / 「—」收起仍保留后台），3/3 通过；相关回归 `test-sync.js` 47/47、`test-sync-ui.js` 20/20、`test-v050.js` 34/34、`test-v0410.js` 19/19（去掉写死的旧版本号断言）、`test-v045.js` 42/42、`test-v046.js` 25/25、`test-org.js` 66/66、`test-extra.js` 31/31、`test-cap-extra.js` 18/18（首轮偶发失败，单独复跑通过）、`test-review-ui.js` 3/3、`test-settings-ui.js` 18/18 均通过。
- **打包交付**：`dist/PromptVault-0.5.1-portable.exe`（136,093,876 B；SHA-256 `741EF848E1F99B16E3FB72990EF91E228FAE175D6B2ADE37B6C15C2627E694BA`），已解包核对 `package.json` 0.5.1、品牌 v0.5.1、`APP_VERSION '0.5.1'`、新关闭逻辑与托盘销毁代码均在包内；`dist/win-unpacked` 与 `builder-debug.yml` 已清理。

## v0.5.0 数据安全与稳定性（代码审查整改）
- **写盘失败不再报喜**：`persist()` 现在返回真实的 `{ ok, error, failedPacks }`，写入素材包正文失败时**不再继续改写索引**，也**不再清理**刚写的素材包或移走原文件；内存里的改动保留，界面明确提示「没存上」，稍后可重试。
- **坏包只读、不再用摘要重建空壳**：启动自愈时发现素材包正文损坏或缺失，会把它标记为只读并弹出数据提示（主线 / 回收站各几个），不会再根据索引里的摘要生成一个空包覆盖原文件；该包的编辑、定稿、删除、回收站等写操作会被拒绝，其它包照常可改可存。
- **每日备份更完整、恢复先校验**：`backup/data-YYYYMMDD.json` 之外，快照里还包含当天各素材包的完整 `pack.json`（轮次、变量等正文，不再只有索引摘要）；恢复前逐份校验 JSON，恢复成功后会报告从快照恢复了几个包正文、还有几个仍损坏；当天已有快照不会被后续写盘覆盖。
- **全链路真实反馈**：主进程 IPC 统一把失败变成带 `[PV:persist]` / `[PV:damaged]` 的错误信封，预加载脚本 `window.pv` 统一还原并抛出；界面统一兜底提示未处理的保存失败。变量自动保存失败会真正重试（只保留一个定时器），损坏包不再徒劳重试；关闭窗口前用同步 IPC 把还没落盘的变量一次写完，写成功才清待存队列。
- **画廊渲染缓存（性能）**：`renderAll()` 在数据与筛选条件不变时不再重建整面卡片 DOM，只同步「当前选中」高亮，避免切换选中卡片 / 详情页签时整面重画；数据、筛选、显示数量或多选模式变化时缓存自动失效。
- **测试**：新增 `tools/test-v050.js`（34 项，存储层故障注入：备份含包正文、写包失败、写索引失败、启动恢复校验、缺失包只读保护等，在独立数据目录跑通 34/34）；更新 `tools/test-review.js` 的 A1 段与 `tools/test-v0410.js` 的版本同步断言；更新 `tools/test-tagpool.js` G 段夹具（旧库用例现在把索引和对应正文包一起迁移——v0.5.0 起缺包的索引会进入只读保护、不再自动写回，旧夹具有意制造「缺包」场景才失败）。**回归结果：全量 `node tools/run-all.js` 40/41 项通过（699 秒），唯一失败为 `test-tagpool.js` 的 `LEGACY_POOL_WRITTEN_BACK`（旧夹具只拷贝索引、不带正文包，触发了 v0.5.0 新增的缺包只读保护，属预期冲突）；按上面说明把夹具改为「索引 + 正文包一起迁移」后复跑 `node tools/run-all.js tagpool`，`test-tagpool.js` 26/26、`test-tagpool-ui.js` 11/11 通过，其余 40 项此前均已通过，因此最终等价于 41/41 全部通过。**
- **文档**：README 瘦身为使用与开发说明，历史发布记录迁到本文件；版本号统一为 0.5.0（`package.json`、`APP_VERSION`、标题栏品牌、更新说明）。
- **打包交付（2026-12-24）**：已重新打出 v0.5.0 便携版 `dist/PromptVault-0.5.0-portable.exe`（136,091,205 B；SHA-256 `0326F914CB95580DCB8F2A1CA2A7DF1CDAEF5F4D56D4FF2CDCC51257C2E61C60`）。EXE 的 FileVersion / ProductVersion 均为 `0.5.0`；解包 `dist/win-unpacked/resources/app.asar` 核对：打包版本 0.5.0，`src` + `assets` 共 48 个文件与当前源码/资源逐文件 SHA-256 一致（含 `APP_VERSION '0.5.0'`、品牌 v0.5.0、主进程失败信封、存储层数据保护等标记），不含 test / tools / node_modules。旧版 `dist/PromptVault-0.4.10-portable.exe`（136,088,161 B，SHA-256 `E76F8850BFF2AB08989E1254E4BB7A263528C5C7EA1B5F27588423586C815952`）等历史产物原样保留。
- **打包方式说明**：打包时本环境没有 npm，直接使用项目内 `electron-builder` 26.18.0 CLI。因本项目没有 production dependencies，其 node-module 收集器把 traversal 得到的空依赖集合当作失败并重抛 npm 错误；仅在打包时临时修改 `node_modules/app-builder-lib/out/util/appFileCopier.js` 的 `resolveFirstMatchingCollection()`（`deps.nodeModules.length === 0` 时由 `continue` 改为 `return deps`），成功后已从备份还原，未改 `package.json` 的 `build` 配置或任何版本库源码。打包产生的临时 `dist/win-unpacked`、`dist/builder-debug.yml` 已清理。产物未签名（electron-builder 已跳过签名）。
- **未完成 / 后续仍建议做**（本次未改，避免大范围重构风险）：素材包正文与索引的写盘仍是同步写；写 IPC 仍回传整库而不是只回受影响的数据；`app.js` 单个文件 4900+ 行、`store.js` 1200+ 行尚未拆分；共享转义 / 模板、变量预览增量更新等性能优化只做了画廊缓存一项。详见根目录审查报告 `CODE_REVIEW.md` 的后续建议。

## v0.4.10 「移到文件夹」弹窗：点输入框列出现有文件夹下拉
- **点输入框即出下拉**：在「把所选素材包移到文件夹」弹窗里，点「目标文件夹名称」输入框，下方立即列出库里全部已有文件夹 + 「未分类」 + 最后一项「+ 新建分类…」，不用再照着提示文字手打。下拉固定定位在输入框正下方（太靠底部时自动翻到上方），宽度与输入框一致，层级高于弹窗遮罩，超出可滚动，绝不跑出窗口。
- **点哪项填哪项**：点某个文件夹即填入输入框并收起下拉；再点输入框可重新列出全部，当前值用浅灰底标出；边打字边按包含关系筛选（只留下含当前输入字的文件夹，筛不到时只剩「+ 新建分类…」）。
- **「+ 新建分类…」**：点它收起下拉并聚焦输入框，保留已打好的新名字；如果输入框里是已有文件夹名（或为空），自动清空后直接打新名字即可。提交后自动新建分类，再次打开下拉就能看到它。
- **键盘与收起**：`↑` `↓` 移动高亮、`Enter` 选中当前高亮项、`Tab` / 点弹窗其它位置 / 弹窗滚动 / 窗口缩放自动收起；`Esc` 先收下拉，再按一次才关弹窗。
- **改动位置**：`src/renderer/index.html`（新增遮罩外的 `#dlgSuggest` 下拉容器）、`src/renderer/app.css`（`.dlg-suggest` / `.dlg-sug-item` 样式）、`src/renderer/app.js`（通用弹窗 `openDialog` 新增可选 `suggest / suggestNew` 配置，`dlgSugRender / dlgSugMove / dlgSugPick / dlgSugClose` 与输入框点击、输入筛选、方向键 / 回车 / Esc / 外部点击收起；`#multiFolderBtn` 传 `suggest: folders.concat([UNCLASSIFIED]), suggestNew: '+ 新建分类…'`；其它弹窗不传 `suggest` 行为不变）、`package.json`、`tools/test-v0410.js`。
- **截图**：`preview/v0.4.10-01-folder-dropdown.png`（点输入框后下拉列出 5 个已有文件夹 + 未分类 + 「+ 新建分类…」）。
- **自检**：新增 `tools/test-v0410.js` **19/19**（版本同步；点输入框弹出下拉且顺序为全部文件夹 + 未分类 + 新建分类；定位在输入框下方 6px、左右对齐、不超窗口、层级高于遮罩；点项填入并收起且保持焦点；再点重新列出并高亮当前值；打字筛选 3 种情况；「+ 新建分类…」保留新名字 / 清空已有名；↑↓ 移动 + 回车选中；Esc 两级关闭；真实提交移动全部所选并关下拉；输入新名字提交自动新建分类且新分类出现在下拉里；点别处只收下拉不关弹窗；新建文件夹弹窗不弹候选；无控制台报错）。回归：`test-v040.js` 41/41、`test-v045.js` 42/42、`test-v046.js` 25/25、`test-org.js` 66/66、`test-extra.js` 31/31、`test-cap-extra.js` 18/18 全部通过。
- **打包**：`dist/PromptVault-0.4.10-portable.exe`（136,088,161 B）；`app.asar` 核对通过（package 0.4.10、`APP_VERSION '0.4.10'`、品牌 v0.4.10、含 `dlgSugRender / suggestNew / suggest: folders.concat`、HTML 含 `#dlgSuggest`、CSS 含 `.dlg-suggest` 与 `.dlg-sug-item`）。`dist/PromptVault-0.4.10-便携版/`（EXE + 使用说明〔v0.4.10，UTF-8 BOM〕+ `PromptVault-data` 191 业务文件，整套 193 文件 / 286,492,435 B；`sync-config.json` 全新 `installId pv_52b9da49be`、`upload:false`、`lastSyncAt:0`、无 BOM；`data.json` inbox 22 / lines 11 / assets 44，7 个文件夹与各素材包归属保持原样）。`dist/PromptVault-0.4.10-portable-with-data.zip`（286,086,595 B），解压校验通过：顶层 `PromptVault-0.4.10-便携版`、193 文件 / 286,492,435 B、EXE SHA256 一致（`E76F8850BFF2AB08989E1254E4BB7A263528C5C7EA1B5F27588423586C815952`，136,088,161 B）；临时校验目录、`win-unpacked`、`builder-debug.yml` 已清理。

## v0.4.9 大图预览关闭规则收紧（仅右上角 ✕ / Esc 可关）
- **只能两种方式关闭**：点预览窗口右上角 `✕` 关闭按钮，或按键盘 `Esc` 键；点击遮罩空白、图片上方 / 下方的留白、底部说明文字、图片本身都不会再关闭浮层。
- **其余交互不变**：左右两侧热区 / 圆形箭头仍用于循环翻看最终图，键盘 `←` `→` 切换、右侧详情同步选中、底栏「最终图 N / 9」计数全部照旧；关闭后仍清空图片地址、收回热区并取消未执行的热区测量。
- **指针反馈纠正**：`.img-lightbox` 的鼠标指针由 `zoom-out` 改为 `default`，不再暗示“点空白可关闭”；热区与按钮仍为手型，悬停高亮不变。
- **改动位置**：`src/renderer/app.js`（大图点击委托监听：删除 `if (!e.target.closest('img')) closeLightbox();`，只保留上一张 / 下一张 / 关闭按钮三个分支；`Esc` 分支保持不变）、`src/renderer/app.css`（`.img-lightbox` 的 `cursor: zoom-out` → `cursor: default`）。
- **自检**：`test-v046.js` **25/25**（新增 `LIGHTBOX_BACKDROP_CLICK_DOES_NOT_CLOSE`：点顶部遮罩与底部说明文字后浮层仍开着、图片与标题不变；编辑图页签场景改为点 `✕` 关闭并断言浮层隐藏与图片地址已清除）；`test-v045.js` 42/42、`test-extra.js` 31/31、`test-cap-extra.js` 18/18、`unit-core.mjs` 34/34 全部通过。
- **打包**：`dist/PromptVault-0.4.9-portable.exe`（136,085,756 B）；`app.asar` 核对通过（package 0.4.9、`APP_VERSION '0.4.9'`、品牌 v0.4.9、旧的「点空白关闭」代码已移除、关闭按钮与 Esc 分支保留、CSS `cursor: default` 且无 `zoom-out`、左右热区代码仍在）。`dist/PromptVault-0.4.9-便携版/`（EXE + 使用说明〔v0.4.9，UTF-8 BOM〕+ `PromptVault-data` 193 文件 / 286,489,251 B；`sync-config.json` 全新 `installId pv_cdba3935f6`、`upload:false`、`lastSyncAt:0`、无 BOM；`data.json` inbox 22 / lines 11 / assets 44）。`dist/PromptVault-0.4.9-portable-with-data.zip`（286,083,579 B），解压校验通过：顶层 `PromptVault-0.4.9-便携版`、193 文件 / 286,489,251 B、EXE SHA256 一致（`9586FD604A2DD02D182E3AD6A740D69B51187BB90A17983FDDDA9625307D3587`，136,085,756 B）；临时校验目录、`win-unpacked`、`builder-debug.yml` 已清理。

## v0.4.8 大图预览切换热区（图片两侧空白区域可点击翻页）
- **扩大触发区域**：打开大图预览后，图片左右两侧的空白区域自动成为切换热区——点左侧空白回到上一张，点右侧空白切到下一张；顶部右上角关闭按钮、底部说明文字和图片本身不参与热区。
- **按图片实际尺寸动态适配**：每次打开 / 切图 / 图片加载完成 / 窗口缩放后，用 `getBoundingClientRect()` 重新量图片实际显示位置：热区从浮层左右边缘一直铺到图片边缘外 10px 处，另一侧同理。图片较窄时左右热区自然变宽；图片很宽时热区自动收窄且绝不超出可视范围；单侧空白不足 12px 时不启用，避免误触。
- **不挡图片、不误触**：热区与图片边缘始终保留 10px 安全间距，图片显示区域本身不响应翻页；只有 1 张最终图时热区与箭头一起隐藏。（v0.4.9 起点遮罩空白不再关闭浮层，只能点右上角 ✕ 或按 Esc 关闭。）
- **悬停反馈**：鼠标移入热区时，对应的圆形箭头按钮高亮（放大 + 提亮描边 + 阴影），热区边缘出现淡淡的渐变提示；鼠标指针变为手型。
- **涉及文件**：`src/renderer/index.html`（新增 `#imgLightboxHotPrev` / `#imgLightboxHotNext`）、`src/renderer/app.css`（`.lb-hot`、`.lb-nav.is-hot`、`.lb-x` / `.lb-cap` 层级）、`src/renderer/app.js`（`layoutLightboxHot / scheduleLightboxHot / hideLightboxHot`、点击与悬停绑定、`resize` / `load` 重算）、`package.json`、`tools/test-v046.js`。
- **截图**：`preview/v0.4.8-01-lightbox-hotzone.png`（第 2 / 9 张，鼠标悬停右侧空白热区：右箭头高亮，右侧出现淡淡渐变提示）。
- **自检**：`test-v046.js` **24/24**（新增 3 项：热区紧贴图片两侧但不压图片且指针为手型；点左 / 右热区触发循环翻页 1→9→1→2→1；悬停热区高亮对应箭头）。相关自检 `test-v045.js` 42/42、`test-extra.js` 31/31、`test-cap-extra.js` 18/18、`unit-core.mjs` 34/34 全部通过。
- **打包**：`dist/PromptVault-0.4.8-portable.exe`（136,086,943 B）；`app.asar` 核对通过（package 0.4.8、`APP_VERSION '0.4.8'`、HTML 含 `imgLightboxHotPrev/Next`、`layoutLightboxHot`、`LB_HOT_GAP = 10`、CSS `.lb-hot` 与 `.lb-nav.is-hot`）。`dist/PromptVault-0.4.8-便携版/`（EXE + 使用说明〔v0.4.8，含 0.4.8 更新内容，UTF-8 BOM〕+ `PromptVault-data` 193 文件 / 286,490,678 B；`sync-config.json` 全新 `installId pv_50829f496a`、`upload:false`、`lastSyncAt:0`、无 BOM；`data.json` inbox 22 / lines 11 / assets 44）。`dist/PromptVault-0.4.8-portable-with-data.zip`（286,084,839 B），解压校验通过：顶层 `PromptVault-0.4.8-便携版`、193 文件 / 286,490,678 B、EXE SHA256 一致（`30D1EADDCA71B11F445B7835FC077CC4903DF93CC61DAB962848932CB0CD0714`，136,086,943 B）；临时校验目录、`win-unpacked`、`builder-debug.yml` 已清理。

## v0.4.7 大图预览左右循环切换（本轮最终图）
- **入口**：右侧详情点「预览大图」弹出浮层后，图片左右两侧各有一个圆形箭头按钮（上一张 / 下一张），也支持键盘 `←` `→`。
- **循环规则**：按这一轮「最终图」顺序切换，首尾相接——第 1 张按左箭头回到最后一张，最后一张按右箭头回到第 1 张；底部仍显示「最终图 2 / 9 · 主图」样式说明。只有 1 张最终图时不显示箭头。
- **与详情联动**：切图时浮层背后的右侧详情同步切到「最终图」页签并选中对应小图；关闭浮层后详情停在最后看的那张。在「编辑图」页签打开大图时箭头仍可用，点一下直接切到最终图第 1 张（或最后一张）。
- **顺手修复的稳定性问题**：悬浮球拖拽补 `lostpointercapture` / 窗口失焦兜底（避免松手后仍跟着鼠标跑）；分组收集超限图片不再把附带文字误收进文字池，超限文字改为轻量指纹并在界面提示「太大没收」；只读快照页复制按钮失败有提示、页面加载异常不再白屏无说明。
- **涉及文件**：`src/renderer/index.html`、`src/renderer/app.css`、`src/renderer/app.js`、`src/main.js`、`src/renderer/ball.js`、`src/renderer/share.js`、`package.json`、`tools/test-v046.js`、`tools/test-extra.js`。
- **截图**：`preview/v0.4.7-01-lightbox-nav.png`（9 张最终图，当前第 2 张；左右箭头在图片两侧，底部「最终图 2 / 9 · 分组收集-2.png · 181×248」）。
- **自检**：`test-v046.js` **21/21**（新增 7 项大图切换断言：箭头可见且位于图片左右、点下一张同步右侧详情、左箭头首尾回绕、键盘 ← → 回绕、Esc 关闭保留选中、编辑图页签切入最终图）；`test-extra.js` **31/31**（单张最终图隐藏箭头）；`test-v045.js` **42/42**；全量回归 **39/39** 通过（700s）；`unit-core.mjs` **34/34**。
- **打包**：`dist/PromptVault-0.4.7-portable.exe`（136,085,627 B）；`app.asar` 核对通过（package 0.4.7、`APP_VERSION '0.4.7'`、`WHATS_NEW['0.4.7']`、`lightboxStep`、HTML 的 `imgLightboxPrev/Next`、CSS 悬停 `scale(1.06)`）。`dist/PromptVault-0.4.7-便携版/`（EXE + 使用说明〔v0.4.7，含 0.4.7 更新内容，UTF-8 BOM〕+ `PromptVault-data` 193 文件 / 286,489,344 B；`sync-config.json` 全新 `installId pv_dbf92c4627`、`upload:false`、`lastSyncAt:0`、无 BOM；`data.json` inbox 22 / lines 11 / assets 44）。`dist/PromptVault-0.4.7-portable-with-data.zip`（286,083,590 B），解压校验通过：顶层 `PromptVault-0.4.7-便携版`、193 文件 / 286,489,344 B、EXE SHA256 一致（`799014A536E147123F0F379C203D207F5C72DC1920A0B31CACF247A8077F56F2`，136,085,627 B）、配置/数据可解析、使用说明含 v0.4.7；临时校验目录、`win-unpacked`、`builder-debug.yml` 已清理。

## v0.4.6 分组收集图片池自动加行（每 8 张自动多开一行 8 格）
- **规则**：成品图池 / 附图片池均为每行 8 格。收到第 8 张时自动多开第 2 行 8 格（编号 9–16），第 16 张时多开第 3 行（17–24），依此类推直到 8 行 64 格（与快速捕获图片池、Inbox 上限对齐）。第 9 张起依次填进续行；每行右侧小字标注「第 N 行 · 起止格号」，新加行会自动滚进视野。
- **删图收行**：清掉缩略图后，后面的图往前补位，多余空行自动收回（例如 9→8 张仍显示 2 行，8→7 张收回第 2 行）；再复制到第 8、16… 张时又自动展开。
- **计数**：成品图池 / 附图片池的胶囊标签与底部汇总改为「N 张」（如「收集中 · 9 张」「成品图 9 张 · 附图片 9 张」）。
- **录入词库**：超过 8 张也能完整带入快速捕获（9 成品 + 9 附图 → 成品图池 9 张 / 附图片池 9 张），存入 Inbox 后盒子池清空并自动收回 1 行空池；`importImageDataUrls` 批量上限由 16 放宽到 128 张，主进程 `collect:saveImages` 同步限 128。
- **涉及文件**：`src/renderer/collect-core.js`（新增 `ROW_SIZE=8`、`MAX_ROWS=8`、`MAX_OUT/MAX_REF=64`、`poolRows(n, max)`、`poolSlots(n, max)`；`MAX_OUT/MAX_REF` 语义由 8 改为 64）、`src/renderer/app.js`（`collectRenderOut / collectRenderRef` 按 `poolRows` 渲染多行，单格容器仍是 9 列网格，第 2 行起行尾用 `.collect-rowcue` 标注行号与格号；`collectAddImage` 去掉 8 张封口，改为 64 张封顶并按 8 的倍数提示自动加行）、`src/store.js`、`src/main.js`、`src/renderer/index.html`、`src/renderer/app.css`（仅补续行提示字号）、`package.json` 版本号。
- **自检**：新增 `tools/test-v046.js` **14/14**（纯函数行数/格数边界 0/7/8/15/16/24/56/63/64/80；成品图池 8 张 → 2 行 16 格 + 行尾「第 2 行 9–16 格」+ 完成按钮仍在第 1 行末列；第 9 张编号 9；删图 9→8 保留 2 行、8→7 收回第 2 行、再补到 9 张又展开；点完成后附图片池同样 8 张加行、9 张进续行；录入词库 9+9 带入快速捕获并保存 Inbox，`outputIds/assetIds` 各 9 张且名称 `分组收集-1..18.png` 顺序正确、落盘一致；保存后盒子池清空收回 1 行；无控制台报错）。`tools/test-v045.js` 同步适配新计数与新行为（原「8 格满后拒绝」改为「第 8 张加行、第 9 张进续行」）**42/42**。
- **截图**：`preview/v0.4.6-01-collect-rows.png`（成品图池 9 张已自动加第 2 行，9 号格已填、10–16 为空格；附图片池 9 张同样展开第 2 行；两处行尾均标注「第 2 行 / 9–16 格」）。
- **回归**：全量 39 项首轮 38 项通过，仅 `test-v041.js` 出现一次剪贴板偶发（「剪贴板里没有图片」），单独重跑 **28/28** 通过；其余含 `test-v045.js 42/42`、`test-v046.js 14/14`、`unit-core.mjs 34/34` 均通过。
- **打包**：`dist/PromptVault-0.4.6-portable.exe`（136,083,802 B）；`app.asar` 核对通过（package 0.4.6、`collect-core.js` 的 `poolRows` / `MAX_ROWS=8` / `ROW_SIZE*MAX_ROWS`、app 的 `APP_VERSION '0.4.6'` + `WHATS_NEW['0.4.6']` + `collect.poolRows` + `.collect-rowcue`、main 的 `collect:saveImages` 128 上限、store 的 `MAX_INBOX_OUT + MAX_INBOX_POOL`、HTML 品牌 v0.4.6 + 行说明、CSS `.collect-rowcue`）。`dist/PromptVault-0.4.6-便携版/`（EXE + 使用说明〔仅 v0.4.6，含 0.4.6 更新内容，UTF-8 BOM〕+ `PromptVault-data` 193 文件 / 286,487,389 B；`sync-config.json` 全新 `installId pv_59a84053d1`、`upload:false`、`lastSyncAt:0`、无 BOM；`data.json` inbox 22 / lines 11 / assets 44）。`dist/PromptVault-0.4.6-portable-with-data.zip`（286,082,270 B），解压校验通过：顶层 `PromptVault-0.4.6-便携版`、193 文件 / 286,487,389 B、EXE SHA256 一致（`A2C8D3E86D3CE4023F02FC236084FFE65226BA88B8AC02EFC82FDC5B3BD4EB8F`，136,083,802 B）、配置/数据可解析、使用说明仅 0.4.6；临时校验目录、`win-unpacked`、`builder-debug.yml` 已清理。

## v0.4.5 标题栏「分组收集」+ 剪贴板盒子池（自动收图 / 文字 / 链接 → 一键录入快速捕获）

> 新功能插件（数据结构不变，旧数据直接打开可用）：在页面里正常复制，盒子池自动按「图片 / 链接 / 文字」分流占格；点「录入词库」把这一批内容一次性带进快速捕获。

- **入口**：顶栏右侧、`Ctrl N` 提示左边新增黑底白字「分组收集」按钮（`#btnCollect`），点开「剪贴板盒子池」弹窗（`#collectMask`）。弹窗可点右上角 ✕、按 Esc 或点遮罩关闭。
- **四行盒子池**：
  1. **成品图池**：8 个图片占位框 + 末尾「完成」按钮（`#collectDone`，点后变「✓ 已完成」，可再点撤回）；对应快速捕获的成品图池。
  2. **附图片池**：8 个图片占位框；点过「完成」之后才开启，对应快速捕获的附图片池。
  3. **文字池**：3 个文字框，依次对应快速捕获的「正向提示词 / 负向提示词 / 文字补充」（`#capPos / #capNeg / #capMExtraText`）。
  4. **链接池**：1 个链接输入框（`#collectLink`），对应快速捕获补充模块的「来源」链接框（`#capMSource`）。
  - 最底部显示当前计数汇总（成品图 / 附图片 / 文字 / 链接）和「录入词库 →」按钮（`#collectSubmit`）。
- **复制自动分流**（弹窗打开时主进程用 Electron 45 异步剪贴板接口 `clipboard.read()/readText()` 每 380ms 轮询，MD5 指纹去重；打开时先记录剪贴板基线，旧内容不误收；只有检测到新的一次复制才发给渲染进程）：
  - **图片优先**：剪贴板里有图片（网页复制图片常同时带文字）→ 以 PNG 缩略图占「成品图池」下一格；点过「完成」后 → 占「附图片池」下一格。
  - **链接**：复制的是单个网址（`http(s)://`、`www.` 或裸域名；`collect-core.js · isUrlText` 校验：单行无空格、域名 / TLD / 端口合法，排除邮箱、版本号、含文字的句子、IPv4 非法段）→ 自动填进第四行链接输入框，**不占文字格**；只有 1 格，新链接覆盖旧链接并 toast 提示。
  - **文字**：其余文字 → 按顺序占文字池第一个空位：第 1 段→正向提示词、第 2 段→负向提示词、第 3 段→文字补充。
- **上限与清理**：成品图池 / 附图片池各 8 格、文字池 3 格满后新内容**不覆盖**，只 toast 提示（成品图池满且未点「完成」不会自动切去附图片池）；链接池恒为最新 1 条。每个已占的图片格 / 文字框 / 链接框都有 ✕ 可移除（图片移除后后面的缩略图往前补位；文字清空后下一段文字优先补进这个空格 `firstEmptyTextSlot`；链接手动改输入框也会同步状态）。「完成」按钮可反复切换：撤回「已完成」后继续往成品图池收图，已进附图片池的图保留。
- **关窗即暂停、内容保留**：盒子池只存在渲染进程内存（不写盘、不直接入库）。关闭弹窗（✕ / Esc / 遮罩）即 `collect:watch-stop` 暂停监听；关窗期间复制的内容不进入；再次打开盒子池，之前收的内容和「已完成」状态都还在。
- **录入词库**：点「录入词库 →」先把已收图片按顺序存入素材库（`collect:saveImages` → `store.importImageDataUrls`，命名 `分组收集-1.png …`，经 `storeBuffer` 内容哈希去重、最多 16 张，写入后刷新 DB），再自动关闭盒子池并打开「快速捕获」：成品图池 / 附图片池 / 正向 / 负向 / 文字补充 / 来源链接分别回填，标题、标签、文件夹保持空白或默认由用户核对；任意图片入库失败则中止、不打开快速捕获且保留盒子池；未保存就关闭快速捕获，盒子池内容保留可重试；「存入 Inbox」成功后盒子池才清空。落盘 Inbox 记录的 `outputIds` / `assetIds` 与池子归属一一对应（成品图前 N 张、附图片后 M 张），`sourceUrl` 一并保存。
- **代码位置**：新增纯函数模块 `src/renderer/collect-core.js`（`window.PVCollect`，网址识别 / 分流分类 / 文字空位 / 上限常量）；`src/store.js` 新增 `dataUrlToImage / importImageDataUrls`；`src/main.js` 新增剪贴板轮询监听、基线比对与 `collect:watch-start / collect:watch-stop / collect:saveImages`、`collect:clipboard` 推送；`src/preload.js` 暴露 `collectWatchStart / collectWatchStop / collectSaveImages / onCollectClipboard`；`src/renderer/index.html / app.css / app.js` 为入口按钮、盒子池弹窗、样式与交互；`package.json / APP_VERSION / WHATS_NEW` 升到 0.4.5。
- **自检**：新增 `tools/test-v045.js` **41/41（29.2s）**：纯逻辑覆盖网址接受 / 拒绝 / 双空格修剪 / 图片·链接·文字分类优先级 / 文字池首个空位 / 上限常量；界面与交互覆盖 0.4.5 版本与更新说明、标题栏入口位置与尺寸、盒子池四行结构与角色文案、打开即监听、基线内容不误收、第 1/2/3 段文字依次进正向·负向·文字补充、满 3 格拒收且不覆盖、链接进第 4 行不占文字格、新链接覆盖旧的、图片 1/2 进成品图池并按序、完成按钮封口 / 撤回、关窗暂停且内容保留、✕ 清空文字格后下一段文字优先补空位、成品图池 8 格满拒收不切换、完成后图片进附图片池、附图片池 8 格满拒收、清空图片格顺位补位与链接清空、弹窗适配与页面顺序；录入词库覆盖仅文字带入、打开快速捕获并回填文本与来源、回填图片池 3 + 2、保存 Inbox 落盘（文本 / 标签为空 / 来源 / 顺序 / 素材名 `分组收集-1…5.png` / 归属 3 成品图 + 2 附图片）、保存后清空盒子池、Esc 关闭并停止监听、无控制台报错。旧自检 `test-v044.js` 版本断言改为动态读取 `package.json` 版本。
- **截图**：`preview/v0.4.5-01-collect-box.png`（盒子池：成品图 3 已完成 · 附图片 2 · 文字 3 · 链接 1）、`preview/v0.4.5-02-collect-capture.png`（点录入词库后快速捕获已回填成品图 3 / 附图片 2 / 正向 / 负向 / 文字补充 / 来源），另保留确认前的界面原型 `preview/group-collect-mockup.png`。
- **回归**：`node tools/run-all.js` 全量 **38 项**（含 `test-v045.js`）：首场 33/38（`test-detail` / `test-multi` / `test-trash` 的截图 `UnknownVizError`、`test-prompt-fold` / `test-settings-ui` 时机类），第二场 36/38（`test-detail` / `test-v040` 剪贴板读到旧内容），第三场 37/38（`test-org` 删除文件夹时机）；所有失败项单独重跑均通过，`test-v045.js` 三场全为 **41/41**。顺手稳定自检：`test-detail / test-multi / test-trash` 的截图函数对 `capturePage` 的 `UnknownVizError` 最多重试 6 次（仍失败只记 `shot-skip`，不拖垮断言）；`test-settings-ui` 重载后摘掉 `.app.enter`（窗口被挡时 scale .985 动画可能停帧，导致行距实测 39/99 而非 40/100）。
- **打包**：`dist/PromptVault-0.4.5-portable.exe`（136,080,469 B）；`app.asar` 核对全部通过（package 0.4.5、`collect-core.js`、main 的 `collect:watch-start / collect:watch-stop / collect:saveImages / collect:clipboard / COLLECT_POLL_MS`、preload 四个方法、store 的 `importImageDataUrls / dataUrlToImage`、app 的 `APP_VERSION '0.4.5'` + `WHATS_NEW['0.4.5']` 三条 + `openCollectPool / collectHandoffToCapture / handleCollectClipboard`、HTML 品牌 v0.4.5 + 入口 / 四行 / 录入词库 + 引入 `collect-core.js`、CSS `.tb-collect / .collect-*`）。`dist/PromptVault-0.4.5-便携版/`（EXE + `使用说明.txt`〔0.4.4→0.4.5 替换 4 处、UTF-8 BOM，并把「不再往 APPDATA 写数据」的起始版本纠正为 v0.3.9〕+ `PromptVault-data` robocopy 自 0.4.4 便携版 191 文件 / 150,400,543 B；`sync-config.json` 重置为全新 `installId pv_89c4e7ed5d`、`upload:false`、`lastSyncAt:0`；共 193 文件 / 286,483,249 B）。`dist/PromptVault-0.4.5-portable-with-data.zip`（286,079,391 B），`Expand-Archive` 解压校验通过：顶层 `PromptVault-0.4.5-便携版`、193 文件 / 286,483,249 B、EXE SHA256 与原 EXE 一致（136,080,469 B）、`data.json` 可解析（inbox 22、lines 11）、installId 一致、使用说明仅 0.4.5 无 0.4.4；临时校验目录、`win-unpacked`、`builder-debug.yml` 已清理。

## v0.4.4 「智能填充」挪到标题栏右侧，改为智能填充标题

> 按截图反馈修正 v0.4.3 智能填充的位置与用途（数据格式不变，旧数据直接打开可用）：

- **按钮位置修正**：删除标签行里的「智能填充」按钮（标签行恢复为 输入框 + 「＋ 添加标签」+ 「分析」）；在**标题输入框右侧**新增黑底白字「智能填充」按钮（标题与按钮同一行，`.title-row`；快速捕获与编辑轮次弹窗各一个，`#capTitleSmart / #edTitleSmart`）。
- **改为智能填充标题**（纯函数 `src/renderer/keywords.js · smartTitle()`）：从正向提示词按标点拆段（没标点时分隔空白），跳过纯背景 / 出图类型 / 泛泛质量词（白色背景、电商主图、详情页、高清、高级质感…），取最靠前的有效段作主体 + 后面第一个能塞进字数上限的修饰/场景段作补充，用「 · 」拼成标题：
  - 「复古烤面包机，陶土色，奶油风厨房…」→ `复古烤面包机 · 陶土色`
  - 「戴森吹风机，白色背景，水花飞溅，电商主图…」→ `戴森吹风机 · 水花飞溅`
  - 「便携榨汁机，橙子，水花…」→ `便携榨汁机 · 橙子`
  - 生成标题默认不超过 **20 个字**（超长自动截到 20 字；太长的修饰段会跳过，改取后面较短的一段）；不依赖 16 类词库识别，长产品名也能取前段。
- **追加而不是覆盖**：标题框为空时点按钮 → 直接填入并提示「智能填充标题：已填入「…」」；标题已有内容时 → 不覆盖，自动用「 · 」把生成结果追加在后面并提示「已追加「…」」；生成结果已在标题里时不再重复追加并提示「标题里已经有「…」了」；编辑弹窗标题上限 60 字，追加超出时截到 60 字并提示。
- **异常提示**：正向提示词为空 → 提示并聚焦正向提示词框；只有标点等提取不出内容 → 提示手动填写并聚焦标题框；都不改动已有标题。点智能填充只改标题，**不再往标签栏自动加标签**。
- **自检**：新增 `tools/test-v044.js` **37/37**（纯函数 `smartTitle`：主体+修饰组合 / 跳过白色背景·电商主图·高级质感 / 空格分隔 / 长产品名不依赖词库 / 主体去重 / 20 字上限与超长修饰跳过 / 自定义上限 / 空与无文字；界面：0.4.4 版本与更新说明、两个标签行不再有智能填充按钮、两个标题行的按钮位置与尺寸、快速捕获填入 / 追加 / 不重复 / 空提示词 / 无文字提示 / 不误加标签、保存暂存、转素材包、编辑弹窗追加 / 60 字截断 / 不重复 / 仅保存归属不生成新轮次、落盘、无控制台报错）。`tools/test-v043.js` 按 v0.4.4 调整（保留标题必填校验与 `smartFill` 纯逻辑，去掉已移除按钮的旧步骤）**22/22**。
- **截图**：`preview/v0.4.4-01-capture-title-smart.png`（快速捕获：标题框右侧智能填充 + 已填入）、`preview/v0.4.4-02-title-appended.png`（已有标题后追加）、`preview/v0.4.4-03-edit-title-smart.png`（编辑弹窗标题智能填充）。
- **回归**：`node tools/run-all.js` 全量 **37/37 项全部通过**（用时 639 秒，明细见 `tools/_run-all.log`）。首场全量曾有 5 项与本版改动无关的偶发失败（`test-detail` / `test-trash` 的截图 `UnknownVizError`、`test-settings-ui` / `test-sync-ui` / `test-v0214` 的时机类断言），单独重跑 5/5 全部通过，第二场全量 37/37 通过。
- **打包**：`dist/PromptVault-0.4.4-portable.exe`（136,073,582 B）、`dist/PromptVault-0.4.4-portable-with-data.zip`（286,072,238 B；解压得到 `PromptVault-0.4.4-便携版\`：EXE + `PromptVault-data\` + `使用说明.txt`，193 个文件，已重置新同步身份 `pv_a698f8009c`）。

## v0.4.3 标题必填防漏 + 标签「智能填充」

> 说明：v0.4.4 起「智能填充」已从标签栏挪到标题栏右侧并改为填充标题，标签处的按钮已移除；以下为 v0.4.3 当版记录。

> 按截图反馈修正两处交互（数据结构不变，旧数据直接打开可用）：

- **快速捕获标题改为必填**：点「存入 Inbox / 保存修改」时标题为空 → 窗口抖动（复用 `shakeCapModal`）+ 标题输入框底色灰闪 5 次（`#capTitle.flash-empty`，`pvTitleGrayFlash` 0.26s × 5）+ 提示「标题不能为空：请先填写标题」并聚焦标题框；弹窗不关、已填内容全保留、不产生记录；同弹窗复用的「编辑暂存」清空标题保存同样拦截；标题说明由「可选，留空自动取正文前 14 字」改为「必填 · 写清主体与场景…」；动画结束自动清理 class。
- **标签栏新增「智能填充」**：快速捕获与编辑轮次弹窗的标签输入行最右侧（「分析」右边）新增黑色「智能填充」按钮。点击后分析下面的正向提示词：**品牌 / 品类 / 主体 / 视觉符号 / 整体画面类型**（`src/renderer/keywords.js` 新增纯函数 `smartFill()`，复用 `extract(level:'strong')`）→ 按 `品牌-品类-主体-视觉符号` 顺序组合成标签（画面类型接在尾部或没进组合时单独补上）；因每个标签限 8 个字，完整链路自动拆成多组 ≤8 字组合（如 `戴森-吹风机`、`吹风机-水花`、`水花-电商主图`）。组合前统一清洗与长度过滤：同义词组（水花 / 水珠 / 水滴…）、包含关系（便携榨汁机 ≈ 榨汁机，保留更长更具体的）、跨维度重复只留一个；最多 5 个标签，逐个按 `normTag / tagNameErr` 校验后**追加**到现有标签栏（已有标签保留，已存在的跳过并计数）；正向提示词为空或五类都没识别到时不加任何标签，toast 提示并聚焦正向提示词框 / 标签输入框让手动输入。
- **自检**：新增 `tools/test-v043.js` **29/29**（纯函数：空词 / 无关键词 / 品牌-品类-主体-视觉符号组合 / 每个 ≤8 字 / 包含去重 / 同义去重 / 重复词 / 单类与超长兜底；界面：版本与更新说明、标题必填提示、智能填充按钮位于标签行最右、标题为空抖动 + 灰底闪 5 次 + 不写入 + 自动清理、正向为空 / 无关键词提示并聚焦、自动组合且保留原标签、再点不重复、保存暂存带组合标签、编辑暂存标题拦截、转素材包、编辑轮次弹窗同样支持智能填充与去重、落盘、无控制台报错）。旧测试适配 1 处：`test-v0310.js` 保存前补填标题（标题改必填）。
- **截图**：`preview/v0.4.3-01-title-empty-flash.png`（标题为空抖动 + 灰色提示）、`preview/v0.4.3-02-smart-fill.png`（快速捕获智能填充 3 个组合标签）、`preview/v0.4.3-03-edit-smart-fill.png`（编辑轮次智能填充追加 + 去重）。
- **回归**：`node tools/run-all.js` 全量 **36/36 项全部通过**（用时 639 秒，明细见 `tools/_run-all.log`）。
- **打包**：`dist/PromptVault-0.4.3-portable.exe`（136,071,972 B）、`dist/PromptVault-0.4.3-portable-with-data.zip`（286,070,850 B；解压得到 `PromptVault-0.4.3-便携版\`：EXE + `PromptVault-data\` + `使用说明.txt`，193 文件）。

## v0.4.2 来源链接：快速捕获 / 编辑弹窗新增「来源」· 点最右图标用默认浏览器打开

> 按截图反馈在「文字补充」前面新增来源模块（数据结构只增字段，旧数据直接打开可用）：

- **快速捕获新增「来源」模块**：放在「补充」里「文字补充」**前面**——上面一行标签「来源」，下面是链接输入框（占位 `https://www.xiaohongshu.com/explore/6aa0…`，最多 2048 字符）+ 最右边的圆形链接图标按钮；填好链接点图标（或输入框里按 Enter）用**系统默认浏览器**打开来源页面，同时提示条显示已打开的链接；没写协议（例如只贴 `www.xiaohongshu.com/explore/...`）自动按 `https://` 补全并回写输入框；空链接点图标会提示先填链接；`javascript:` / `file:` / `ftp:` 等非 http(s) 协议一律拒绝并提示。
- **保存校验**：保存时同样规范化来源链接，非法协议直接拦住并聚焦输入框，不会静默丢失；合法链接随暂存写入 `sourceUrl`，编辑暂存原样回显，转成素材包后成为 R1 的来源。
- **编辑轮次弹窗同步支持**：`补充` 里同样在「文字补充」前新增来源模块（每个版本独立保存）；改来源「存为新轮次」只影响新轮次、旧轮次保留原来源；「仅保存本轮修改」原地更新；回滚（`↺ 回滚到此版`）把来源一起带进新轮次。
- **数据层（`src/store.js`）**：新增 `cleanSourceUrl()`（去空白、无协议补 https、只放行 http/https、最长 2048）；`inbox` 与 `rounds` 都保存 `sourceUrl`：`addInbox / updateInbox / promoteInbox / addRound / updateRound / rollbackRound / trashRestore` 全部贯通；旧数据 `normalizeDB` 自动补空串；团队同步 `syncCleanRound` 与 `pack.json / 导出包 line.json` 自动带上来源。
- **展示与打开**：Inbox 暂存卡片信息行显示「来源 ↗」可直接点开；右侧详情「补充」区块里，来源显示为可点击的链接条 + 最右图标（点任意一处都用默认浏览器打开）；编辑弹窗与详情保持同一套黑白灰样式。
- **主进程兜底（`src/main.js` / `src/preload.js`）**：新增 `app:openExternal` IPC 与 `window.pv.openExternal()`，主进程二次校验只放行 `http://` / `https://` 后调用 `shell.openExternal()`；自检环境（`SELF_TEST`）只记录链接不真弹浏览器（`getLastExternalUrl()` 供断言）。
- **自检**：新增 `tools/test-v042.js` **27/27**（来源模块位置 / 占位文案 / 图标；空链接与 `javascript:` 拒绝；不带协议自动补 https 并回写；保存拦截非法协议；存入 Inbox 落盘与卡片「来源 ↗」点击打开；编辑暂存回显 / 修改；转素材包后 R1 带来源；详情链接 / 图标打开；编辑弹窗存新轮次 / 非法拦住 / 仅保存本轮修改；回滚携带来源；store 清洗；主进程拒绝 `file://` / `javascript:` / 空串并规范化 `HTTP://Example.COM/x`；无控制台报错）。旧测试无需改动全部通过。
- **截图**：`preview/v0.4.2-01-capture-source.png`（快速捕获来源模块）、`preview/v0.4.2-02-detail-source.png`（详情只读来源）、`preview/v0.4.2-03-edit-source.png`（编辑弹窗来源）。
- **回归**：`node tools/run-all.js` 全量 **35/35 项全部通过**，用时 642 秒（明细见 `tools/_run-all.log`）。
- **打包**：`dist/PromptVault-0.4.2-portable.exe`、`dist/PromptVault-0.4.2-portable-with-data.zip`（解压得到 `PromptVault-0.4.2-便携版\`：EXE + `PromptVault-data\` + `使用说明.txt`）。

## v0.4.1 快速捕获防误关 + 图片池自动加行

> 按截图反馈修正两处交互（数据结构不变，旧版数据直接打开可用）：

- **快速捕获只能点右上角 ✕ 关闭**：去掉底栏「取消」按钮；点窗口外空白区域（遮罩）或按 `Esc` 不再关闭窗口，而是窗口抖动 + 红色描边 + 提示条「快速捕获窗口不会因点空白关闭：请点右上角 ✕ 关闭（内容还在）」，已填写的标题 / 提示词 / 图片池都不会丢。编辑暂存复用同一弹窗，规则相同；其它弹窗（编辑轮次、参数设置、删除确认等）保持原来的点遮罩可关闭；保存成功仍正常收起。
- **成品图 / 附图图片池自动加行**：每行 8 格，放进当前行最后一格（第 8 / 16 / 24… 张）时自动追加下一行 8 格空位，可依次出第三行、第四行……上限 8 行（64 张）；删除图片后多余空行自动收掉。快速捕获 / 编辑暂存 / 编辑轮次弹窗共用同一逻辑（`poolSlotCount()`）；标题说明改为「每行 8 格，填满自动加一行」，放满一行时提示条会写明「已满 N 行，自动新增一行 8 格」。`store.js` 的图片池上限同步放宽（Inbox 图片池 64、成品图 64、参考图 63），仍做去重 / 存在性校验。
- **自检**：新增 `tools/test-v041.js` 28/28（底栏只剩「存入 Inbox」且 ✕ 是唯一关闭按钮；点遮罩不关闭 + 抖动动画 + 提示 + 内容保留；Esc 不关闭；点 ✕ 关闭；其它弹窗点遮罩仍关闭；两个池从 8 格开始，填满 8 / 16 张分别出现第 2 / 3 行、第 9 / 17 张保持行数；17 张成品图 + 17 张附图存入 Inbox、编辑暂存回显 24 格 / 17 张、转素材包后 17 成品图 + 16 参考图 + 1 编辑图完整落盘）；`tools/test-v040.js` 的 `HOTKEY_N_OPENS_CAPTURE` 适配新规（Esc 不再关闭、改点 ✕）。
- **截图**：`preview/v0.4.1-01-capture-shake.png`（抖动 + 提示）、`preview/v0.4.1-02-pool-out-2rows.png`（成品图 2 行）、`preview/v0.4.1-03-pool-ref-3rows.png`（附图 3 行 / 17 张）。
- **回归**：`node tools/run-all.js` 全量 34 项全部通过（明细见 `tools/_run-all.log`）。
- **打包**：`dist/PromptVault-0.4.1-portable.exe`、`dist/PromptVault-0.4.1-portable-with-data.zip`（解压得到 `PromptVault-0.4.1-便携版\`：EXE + `PromptVault-data\` + `使用说明.txt`）。

## v0.4.0 检索与效率：模糊搜索 · 工具/比例/时间筛选 · 本周统计 · 单键快捷键与速查 · 多选批量操作 · 卡片「⋯」菜单 · 相似素材包

> 路线图第二步「检索效率」：库越大越好找、重复活越省事（数据结构不变，0.3.x 的数据直接打开可用；不再需要改数据结构）。

- **模糊搜索**：搜索模式新增「模糊」（`search-core.js` 的 `scoreTokens(..., 'fz')` 在 v0.3.11 已铺好纯函数，本版接到界面）：每个词的字按先后顺序出现就算命中（漏字 / 跳字也能搜，如「不锈电水壶」能搜到「不锈钢电水壶」），首尾跨度有上限防乱命中，多词仍为「且」；有精确命中的按字段权重（标题 > 标签 > 正文 > 变量 > 文件夹）排前，其余按模糊命中排序。关键词 / 语义两种旧模式的结果与排序不变。
- **筛选条**：搜索栏下新增三只下拉——**出图工具**（看每条素材包最新一轮的模型，选项按库里实际有的生成）、**成图比例**（最新一轮的 `ar`，老数据现场从参数 `--ar 3:4` / `比例 3:4` 解析）、**最近更新时间**（近 7 天 / 近 30 天）；三条可叠加，有条件时出现「清除筛选」按钮与「筛选后剩 N 条」；筛选变化会回到第一页并清空多选勾选。
- **侧栏「本周」统计**：导航下方新增一张小卡：本周（从本周一 00:00 起，本机时间）新增素材包 / 新增轮次 / 新增图片三格数字，随每次渲染刷新（`store.publicDB()` 的素材补上 `created_at` 字段，只增不改）。
- **单键快捷键 + 速查面板**：列表页直接按键——`N` 快速捕获、`/` 聚焦搜索并全选、`1/2/3/4` 切 全部素材包 / 定稿 / Inbox 暂存 / 回收站、`F` 把当前选中素材包的最新一轮设为定稿、`M` 进入 / 退出多选、`?` 打开「快捷键速查」弹窗（标题栏也新增键盘图标按钮）。只在「没开弹窗、没在输入框 / 下拉框打字、没在拆解台或依次粘贴中」时生效；原有 `Ctrl+K / Ctrl+N / Ctrl+Enter / Ctrl+Shift+V` 不变；`Esc` 新增先收「⋯」菜单 / 速查弹窗。
- **多选批量操作**（原多选条只支持批量删除）：新增「打标签」（空格或逗号分隔多个标签，逐个校验后**追加**到各自原有标签上，已有的不重复加）、「移文件夹」（可写已有文件夹或新名字自动新建，填「未分类」移出；移动后清空勾选）、「设定稿」（把每条的最新一轮设为定稿，已是定稿 / 没有轮次的自动跳过并分项汇报）、「复制提示词」（把所选各自最新一轮正向词按「【标题】R1 + 正文」合并复制，变量按已填值替换）；未勾选时按钮置灰。
- **卡片次要操作收进「⋯」菜单**：卡片右上角只留「定」+「⋯」两个小按钮；点「⋯」弹出浮层菜单：编辑 / 收藏（或取消收藏）/ 复制正向提示词 / 复制整包 / 删除（自动贴边防出屏，点外面、滚动、Esc、再点一次「⋯」都会收起）。原「编 / ★ / 删」按钮仍留在卡片 DOM 里但隐藏（老脚本与旧习惯仍能点到对应动作），新增的 `more-btn` 沿用 28px 透明命中区。
- **详情「相似素材包」**：右侧详情最底部新增区块（分享 / 导出按钮下方）：按「共同标签占 0.6 + 文本用词 2-gram 重合占 0.4」算 0~1 相似分，列出最相似的 5 条（缩略图 + 标题 + 文件夹·轮数·定稿 + 百分比），点一条直接切过去；`search-core.js` 新增 `prepare() / similarityPrepared()`（先算特征再比、特征按 DB 版本缓存，千条库也不卡），`similarity()` 结果与旧版完全一致。
- **自检**：新增 `tools/test-v040.js` 40/40（造 3 条不同工具 / 比例 / 文件夹 / 标签的数据 + 1 条改老时间：模糊搜索命中而关键词模式搜不到、多词仍需全部命中；工具 / 比例 / 时间筛选与清除；周统计递增；`?` 速查与 Esc、`/` 聚焦、`N` 捕获、`1-4` 切视图、`M` 多选、`F` 设定稿；批量打标签 / 移文件夹 / 设定稿 / 复制；卡片「⋯」菜单 5 项 / 老按钮隐藏 / 收藏生效 / Esc 收起 / 打开编辑；相似素材包列出并点击跳转；无控制台报错）；`tools/unit-core.mjs` 新增 3 项（预计算相似度与逐对计算一致、空数据为 0 等）→ 34/34。旧测试同步放宽三处：`test-detail.js` / `test-extra.js` 的详情模块顺序断言忽略末尾新增的 `#similarBlock`；`test-v0311.js` 的版本断言不再写死 `0.3.11`，更新说明改验「当前版本第一条要点」。
- **回归**：`npm run test:all`（`node tools/run-all.js`）全量 33 项全部通过，用时约 9 分半（明细见 `tools/_run-all.log`）。
- **打包**：`dist/PromptVault-0.4.1-portable.exe`、`dist/PromptVault-0.4.0-portable-with-data.zip`（解压得到 `PromptVault-0.4.0-便携版\`：EXE + `PromptVault-data\`（含本次 0.3.11 便携版数据与全新同步配置）+ `使用说明.txt`）。

## v0.3.11 稳固版：Electron 45 升级 · 数据每日备份与损坏自愈 · 一条命令回归 · 更新说明提示 · 卡片按钮 28px 命中区

> 路线图第一步「稳固」：不加新功能，只把底层风险清干净（功能与数据结构保持兼容）。

- **升级运行时到 Electron 45.8.2**（原 33.4.11 已停止安全维护）：零业务依赖、升级只动 Electron 本体；处理了 4 处破坏性变更——① `clipboard.readText() / writeText()` 改为异步（返回 Promise）；② `clipboard.readImage() / writeImage()` 移除，改走 `clipboard.read() / write() + ClipboardItem`（主进程 `store.importClipboardImage` 改为 async 并从 PNG Blob 读取，旧版 API 保留兼容分支）；③ `webContents` 的 `console-message` 事件改事件对象签名（`level` 由数字变 `'info'|'warning'|'error'|'debug'`），主进程与 11 个自检脚本同步适配；④ 渲染层通过主进程 `additionalArguments: ['--pv-selftest']` 识别自检环境（`window.pv.selfTest`）。
- **数据保险（`src/store.js`）**：新增 `backup/` 目录；每次写盘后调用 `dailyBackup()` —— 当天第一次落盘生成 `backup/data-YYYYMMDD.json` 快照，只保留最近 7 份（永不删当天）；启动时 `data.json` 解析失败或结构不合法 → 自动用最近一份能解析的备份恢复（索引走 `loadIndexDoc`，旧版整库走 v4 迁移流程），损坏文件另存 `data.json.corrupt-<时间戳>`，`publicDB().notice = { type:'restored', file }` 供界面显示明确提示；连备份都没有才退回种子数据。`data.json` 被误删但备份还在时同样自动恢复。
- **更新说明提示**：`app.js` 新增 `WHATS_NEW`（按版本）与 `showWhatsNew()`：每个版本第一次启动用一条 9 秒提示条说明本次更新要点，并把已读版本记进 `localStorage`（`pv_ui_prefs_v1.lastSeenVersion`）；自检环境自动跳过（只记录不弹窗），调试接口 `window.__pvDebug.showWhatsNew(true/false)` 可手动触发。
- **卡片小按钮命中区 28px**：卡片右上角「定 / 编 / ★ / 删」视觉仍为 22px，用 `::after { inset: -3px }` 透明伪元素把可点击 / 悬停区域外扩到 28px，不再为塞下模型徽标牺牲手感。
- **工程化**：新增 `tools/run-all.js`（`npm run test:all` / `npm test`）一条命令串行跑全部自检：自动区分 Electron 窗口自检（`tools/test-*.js`）与 Node 纯函数单测（`tools/*.mjs`），去掉 `ELECTRON_RUN_AS_NODE`、每项单独超时（默认 240 秒，`PV_TEST_TIMEOUT` 可调）、汇总表 + 失败项末尾自动回显关键行、完整日志写入 `tools/_run-all.log`、失败退出码 1。新增 `tools/unit-core.mjs`（`npm run test:unit`，不启窗口、0.2 秒跑完）：直接单测 `search-core.js`（搜索打分 / 模糊命中 / 相似度 / 比例解析）、`keywords.js`、`templates.js`、`diff.js` 共 31 项。
- **为 v0.4 铺路**：同义词表与搜索打分从 `app.js` 抽到纯函数模块 `src/renderer/search-core.js`（`window.PVSearch`，也可 `require`），`app.js` 的 `hay() / getList()` 改为调用它，关键词 / 语义两种旧模式结果与排序完全不变。
- **自检**：新增 `tools/test-v0311.js` 13/13（自检标记与版本、更新说明只提示一次 / 可强制显示、卡片按钮 22px + 3px 外扩伪元素、当日备份生成、10 份旧备份触发清理后保留 7 份、`data.json` 损坏自动恢复并留档且回写、界面提示恢复来源、无备份才退回种子）；`tools/unit-core.mjs` 31/31；`npm run test:all` 全量 32 项通过（见 `tools/_run-all.log`）。
- **打包**：`dist/PromptVault-0.3.11-portable.exe`、`dist/PromptVault-0.3.11-portable-with-data.zip`（解压得到 `PromptVault-0.3.11-便携版\`：EXE + `PromptVault-data\`（含本次数据与全新同步配置）+ `使用说明.txt`）。

## v0.3.10 定稿入口 / 蓝底定稿按钮 · 快速捕获标签栏 · 关键词点选切换 · 剪贴板粘贴 · 文本框缩放

> 按 6 张截图需求逐项实现（原有功能与数据结构保持兼容）：

- **素材包卡片定稿入口**：卡片封面右上角新增「定」标记 ICON（已定稿时蓝底白字高亮；点一下把最新一轮设为定稿，已是最新定稿则只提示不重复计数）；卡片信息行「当前 R2 · 改 N 处」后面新增「定稿 / 已定稿」按钮；**多选列表里同样可见可点**（多选模式下点它只设定稿，不会切换勾选）。
- **「已是定稿」蓝底白字**：右侧详情的「设为定稿」按钮、编辑轮次弹窗的定稿按钮、对比弹窗的「选为定稿」按钮在已定稿状态下统一改为蓝底白字（`#3b5bdb`）突出显示。
- **快速捕获新增标签栏整体模块**：放在「标题」下方、「成品图」上方，包含标签输入行（添加 / 删除标签）+「分析」展开的 16 类关键词提取面板（与编辑弹窗同一套逻辑，共用一份代码）；提取主体固定为快速捕获里的正向提示词。
- **关键词字段点击切换**：点蓝底关键词 → 加到上方标签栏并显示 ✓；已在标签栏时再点一次 → 从标签栏移除并取消 ✓（编辑弹窗与快速捕获一致）。
- **标签随暂存一起保存**：快速捕获 / 编辑暂存都会保存标签（`inbox.tags`，清洗去重、每个 ≤8 字），编辑暂存时原样回显；「转为素材包」时把暂存标签写入主线标签并并入左侧标签池（没选标签时仍按原来的自动打标规则）。
- **正 / 负向提示词「剪贴板」按钮**：在【折叠】按钮前插入【剪贴板】（编辑弹窗顺序：送去拆解 → 剪贴板 → 折叠；折叠始终在最右）；点击读取系统剪贴板文字贴进对应提示词框——框内已有选区则替换选区，否则接在末尾（末尾追加自动补换行），空剪贴板给出提示；主进程新增 `clipboard:read` IPC（异常回空串）。
- **正 / 负向提示词框右下角缩放把手**：框内右下角新增缩放 ICON；按住上下拖动改变文本框高度（64–1200px，折叠时自动隐藏把手）；单击（未拖动）按文字实际高度自动贴合（先临时撤掉 350px 最小高度再量 `scrollHeight`，避免量出假高度）；打开弹窗 / 切换版本时恢复默认 350px。
- **顺手加固**：新增标签 / 关键词渲染统一走 `esc()` 转义；`cleanTags` 在存储层清洗非法 / 重复标签；`normalizeDB` 为旧 `inbox` 补齐 `tags: []`。
- **改动文件**：`src/renderer/index.html`（捕获标签模块、4 处剪贴板按钮与缩放把手）、`src/renderer/app.js`（定稿入口、标签双作用域共用实现 `TAG_SCOPES`、剪贴板粘贴、缩放拖动 / 自适应）、`src/renderer/app.css`（v0.3.10 样式）、`src/store.js`（inbox 标签存储与转素材包合并）、`src/main.js` + `src/preload.js`（`clipboard:read`）、`package.json`（0.3.10）、新增 `tools/test-v0310.js`（30 项自检）、`tools/test-kw-ui.js`（切换式断言更新）。
- **自检**：`node tools/test-keywords.js` 33/33；`node tools/test-datadir.js` 26/26；`node tools/test-person-cats.mjs` 16/16；`test-v0310` 30/30；回归 `test-kw-ui`（25/25）、`test-prompt-fold` 16、`test-multi` 29、`test-detail` 14、`test-pools` 26、`test-org` 66、`test-tagpool-ui` 11、`test-tagpool` 26、`test-cap-extra` 18、`test-extra` 31、`test-storage` 30、`test-storage-migrate` 12、`test-review` 14、`test-review-ui` 3、`test-settings-ui` 18、`test-v0214` 12、`test-person-ui` 7、`test-splitter` 25、`test-sync` 47、`test-sync-ui` 20、`test-scale` 14 全部通过；`test-edit` / `test-trash` / `test-pool` / `test-vars` / `test-cappool` 均 DONE 无 ERR。
- **打包**：`dist/PromptVault-0.3.11-portable.exe`、`dist/PromptVault-0.3.11-portable-with-data.zip`（解压得到 `PromptVault-0.3.11-便携版\`：EXE + `PromptVault-data\` + `使用说明.txt`）。

## v0.3.9 数据统一进软件目录：开发模式也进项目文件夹 · 去掉 `%APPDATA%` 固定存储与静默回退

> 按需求「数据不再固定存放在软件外部，所有数据都存放在软件所在工作目录下」：把 v0.3.8 只在打包版生效的便携数据目录，扩成**所有运行方式统一规则**，并去掉「不可写就退回 `%APPDATA%`」。

- **新增 `src/datadir.js`（纯逻辑、可单测）**：`planDataDir()` / `prepareDataDir()` 统一决定并准备数据目录，所有方式都叫 `PromptVault-data\`（与 v0.3.8 已解压的便携包兼容）：
  - 打包版（单文件便携 EXE / 免安装目录版）→ **EXE 所在文件夹**（单文件便携 EXE 取启动器注入的 `PORTABLE_EXECUTABLE_DIR`，不受临时解压目录影响）；
  - 开发运行（`启动PromptVault.bat` / `npm start`）→ **项目根目录** `prompt-vault\PromptVault-data\`（不再写 `%APPDATA%`）；
  - 自检脚本（`tools/test-*.js`，启动参数是 `.js` 文件）→ `main.js` 传入 `selfTest`，不接管，保持脚本自己的临时 userData。这里特意**不调用** `app.getPath('userData')` 来判断：Electron 一旦调用它，就会顺手把默认的 `%APPDATA%\PromptVault 提示词库` 空目录建出来，等于在软件目录外又留了个文件夹。
- **旧数据迁移更稳**：目标目录没有 `data.json` 而 `%APPDATA%\PromptVault 提示词库` 有旧库时，先把 `data.json / library / assets / files / exports / sync-config.json / ball-pos.json`（外加可选的内嵌拆解台草稿 `Local Storage`，失败不影响主数据）复制到同级暂存目录，校验 `data.json` 大小一致后整目录改名就位（失败不留半截数据、不覆盖已有内容）；成功后旧目录改名为 `PromptVault 提示词库.已迁移备份-<时间>`；若旧目录被占用改不了名，就在旧目录写 `.pv-migrated` 标记，下次不再重复复制。Electron 运行缓存（`Cache` / `Session Storage` / `lockfile` / 旧 v4 备份）不搬。
- **不再偷偷退回 `%APPDATA%`**：软件目录不可写（例如放到 `C:\Program Files`、只读盘）时，`main.js` 弹出明确提示（写明哪条路径写不了，请把整个软件文件夹复制到可写位置）后退出；这样数据永远只跟着软件目录走，拷走文件夹不会出现「数据没跟来」。
- **改动文件**：新增 `src/datadir.js`、新增 `tools/test-datadir.js`（26 项纯 Node 单测）；修改 `src/main.js`（启动段改用 `datadir`，删除 v0.3.8 的内联便携目录逻辑，不可写时弹窗退出）；`package.json`（0.3.9）、`README.md`、`.gitignore`（忽略开发数据目录 `PromptVault-data/`）。
- **自检**：`node tools/test-datadir.js` 26/26；`node --check` 全部源码通过；`test-keywords` 33/33；Electron 回归 `test-storage` 30、`test-storage-migrate` 12、`test-review` 14、`test-review-ui` 3、`test-tagpool` 26、`test-tagpool-ui` 11、`test-sync` 47、`test-sync-ui` 20、`test-org` 66、`test-kw-ui` 24、`test-pools` 26、`test-multi` 29、`test-detail` 14、`test-settings-ui` 18（首轮 2 项时序失败，单独复跑 18/18）、`test-extra` 31、`test-cap-extra` 18、`test-prompt-fold` 16、`test-v0214` 12、`test-person-ui` 7、`test-person-cats` 16、`test-splitter` 25、`test-scale` 14（桌面窗口被其它程序遮挡时 Chromium 后台节流会让分页/搜索的延时断言偶发失败，加 `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows` 复跑 14/14），以及 `test-edit` / `test-trash` / `test-pool` / `test-vars` / `test-cappool` 全部 DONE 无 ERR；测试运行后项目目录没有被写入 `PromptVault-data`（隔离有效）。另用打包产物实测：全新目录首次运行只在 EXE 旁生成 `PromptVault-data`（种子数据、素材路径都在里面），`%APPDATA%` 不再新建 `PromptVault 提示词库` 目录；把旧版 `%APPDATA%` 数据放回原位置时迁移成功（旧目录改名为 `…已迁移备份-<时间>`、缓存与锁文件未搬）；开发模式（`electron.exe .`）启动后数据写入项目根目录 `PromptVault-data`，`%APPDATA%` 同样保持干净；含数据 zip 解压后启动，11 条旧素材路径全部重定位到解压目录、0 个素材文件缺失，同步配置 `upload:false` 保持有效。
- **打包**：`dist/PromptVault-0.3.9-portable.exe`、`dist/PromptVault-0.3.9-portable-with-data.zip`（解压得到 `PromptVault-0.3.9-便携版\`：EXE + `PromptVault-data\` + `使用说明.txt`）。

## v0.3.8 绿色便携版：数据跟着程序文件夹走（含数据压缩包）

> 按需求「将整个软件打包成压缩包，含数据，做成便携版」：打包后的 EXE 不再把数据固定放在 `%APPDATA%`，而是优先放在 EXE 同级的 `PromptVault-data` 文件夹，整个文件夹拷走即可在别的电脑继续用（含已有素材包、图片、Inbox、标签）。

- **便携数据目录（`src/main.js` 启动最前面）**：打包运行（`app.isPackaged`，单文件便携 EXE 与免安装目录版都算）时，优先用「EXE 所在目录\PromptVault-data」作为 `userData`：数据文件、素材图片、补充文件、窗口悬浮球位置全部落在里面；单实例锁也在该目录里，不同文件夹的两份便携版互不干扰。放在只读位置（如 Program Files、光盘）时自动退回 `%APPDATA%\PromptVault 提示词库`，保证仍能启动；开发运行与全部自检脚本仍用各自指定目录。
- **旧数据自动迁移**：便携目录里还没有 `data.json`、而原 `%APPDATA%` 里有旧库时，首次启动自动把 `data.json`、`library`、`assets`、`files`、`sync-config.json`、`ball-pos.json` 复制一份到 `PromptVault-data`（缓存、锁文件不搬；原目录不动，仍可回退）。
- **跨电脑素材路径自动重定位**：素材记录里的绝对路径换目录后会失效，启动时 `migrateAssetLayout()` 会按当前数据目录的 `assets\images\<桶>\`、`assets\thumbs\<桶>\` 重新对上号并写回索引，图片、缩略图、分享快照都能正常显示。
- **含数据压缩包**：`dist/PromptVault-0.3.8-portable-with-data.zip`，解压后得到 `PromptVault-0.3.8-便携版\` 文件夹：`PromptVault-0.3.8-portable.exe` + `PromptVault-data\`（已放入本机现有的素材包 / 图片 / 补充文件 / Inbox / 标签等业务数据）+ `使用说明.txt`。为防误上传，包内附带一份全新的 `sync-config.json`：`upload:false`（自动上传关闭）+ 独立 `installId`，不会把同事的便携版当成你的同步身份；能连公司共享盘时仍按原有团队同步逻辑自动收取同事新素材包。必须整包解压后再运行，不要只把 EXE 拖出来。
- **改动文件**：`src/main.js`、`package.json`、`README.md`。
- **自检**：`node --check src/main.js` 通过；回归 `test-storage` 30、`test-storage-migrate` 12、`test-tagpool` 26、`test-review-ui` 3、`test-settings-ui` 18、`test-sync-ui` 20 全部通过；另用打包产物实测：空目录启动自动生成便携 `PromptVault-data` 并从 `%APPDATA%` 迁移成功，含数据目录启动后索引里的素材路径全部重定位到便携目录且能正常读写。
- **打包**：`dist/PromptVault-0.3.8-portable.exe`、`dist/PromptVault-0.3.8-portable-with-data.zip`。

## v0.3.7 代码审查：性能优化、稳定性加固与细节修复（功能不变）

> 按「全面审查代码 → 通俗讲解 → 重构优化 → 修复隐患与 BUG」要求做的一轮底层整理：界面、入口、数据结构、存储格式、同步协议全部不变。

- **性能：落盘 O(n²) → O(n log n)**：`persist()` 原来对每条素材包都调用 `lineRounds()`（每次全表 filter + sort 全部轮次），素材包和轮次一多就明显变慢；现改为先按 `line_id` 分组一次并按轮次号排序，再逐包写入，结果完全一致。
- **性能：标签池批量合并 O(n²) → O(n)**：`poolAddTags()` 改用 `Set` 判重；`autoTagsFor()` 结果去重也改用 `Set`。
- **性能/整洁：无用小参数与重复词清理**：`keywords.js` 去掉 `dictHits` / `resolveHits` 里用不到的参数，去掉 `MODIFIERS` 中重复的「不锈钢」与 `STOP_ATTR` 中重复的「方式」（匹配结果不变）。
- **稳定性**：`main.js` 启动后的两个一次性延时任务（8 秒后收件、3 秒后检查上传点）原来没保存句柄、退出时不会取消，现保存并在 `before-quit` 统一清理；`asset:drag` 先确认源文件存在再发起拖拽；`exportPackTo()` / `comfyExport()` 加异常兜底，写盘失败只回失败结果不再把异常抛到界面；`syncSend()` 清理空图片目录改用 `rmSync`（带 `force`）。
- **健壮性/边界**：`shareGet()` 对非字符串 token 直接返回 `null`；渲染层全局 `keydown` 对 `e.key` 为空的事件不再抛错。
- **BUG 修复**：① 多选「全选 / 取消全选」按钮原来重新调用 `getList()` 计算，与画面已渲染的 `currentList`（如刚同步更新或搜索防抖期间）可能不一致，现统一用 `currentList`，与按钮文案口径一致；② 左侧栏渲染里未使用的 `folders` 临时数组删除（无效代码）；③ 其余同上。
- **改动文件**：`src/store.js`、`src/main.js`、`src/renderer/app.js`、`src/renderer/keywords.js`、`package.json`、`README.md`。
- **自检**：`test-keywords` 33/33；Electron 回归 `test-storage` 30、`test-storage-migrate` 12、`test-review` 14、`test-review-ui` 3、`test-tagpool` 26、`test-tagpool-ui` 11、`test-sync` 47、`test-sync-ui` 20、`test-org` 66、`test-kw-ui` 24、`test-pools` 26、`test-multi` 29、`test-detail` 14、`test-settings-ui` 18、`test-extra` 31、`test-cap-extra` 18、`test-prompt-fold` 16、`test-scale` 14、`test-v0214` 12、`test-person-ui` 7、`test-person-cats` 16、`test-splitter` 25、`test-edit` / `test-trash` / `test-pool` / `test-vars` / `test-cappool` 全部通过（其中 `test-scale` / `test-v0214` 首轮受系统负载影响各失败 1–5 项，单独复跑与再次串行复跑均 100% 通过）。
- **打包**：`dist/PromptVault-0.3.7-portable.exe`；并另存一份 `dist/PromptVault-0.3.7-portable.zip` 供直接发同事。

## v0.3.6 标签索引区去重合并 + 自动标签词库扩为 16 类

> 按两张截图需求：① 保存前检查编辑弹窗选好的标签与软件左侧「标签」索引区有无重复——重复的去重合并，没有的全部添加到左侧标签索引区；② 「标签生成规则」里的自动标签词库由 4 类改为 16 类（与关键词提取同一套 16 类）。

- **左侧标签索引区 = 持久化标签池（`db.tagIndex`）**：池随 `data.json` 保存/读取；左侧「标签」区以池为准（池里没有的老标签再从素材包兜底，保证不漏、不重复）。旧库首次升级自动从各素材包已有标签补齐池并写回。
- **保存时去重合并（updateLineMeta）**：保存标签前把选好的标签逐个与池比对——池里已有同名标签只保留一个（不重复添加、直接复用），池里没有的全部追加进池；同一条素材包保存别的标签也一样合并。同步收件（syncMergeEntry）与 Inbox 转素材包自动标签（promoteInbox）也会把标签并入池。
- **池标签独立保留**：素材包移除某标签或素材包进回收站后，标签仍留在左侧索引区（计数可为 0），方便复用；对 0 使用的池标签也可以点左侧 ✎ 改名 / ✕ 删除（改名遇到池里已有同名则合并成一个，删除时提示「目前没有素材包在使用」）；撤销删除标签会把标签补回池。
- **自动标签词库 4 类 → 16 类**：`TAG_RULES` 换成与关键词提取同名的 16 类（主体 / 产品 / 功能 / 颜色 / 色调 / 风格 / 属性 / 人群 / 形容词 / 分类 / 用途 / 品牌 / 品类 / 氛围 / 情感 / 视觉符号），共 247 个标签、每个配一组关键词；规则弹窗「自动标签词库（16 类）」可看全套词库。
- **自动打标签规则更新**：每类仍最多取 1 个、合计最多 3 个，但改为按关键词在「标题 + 正向提示词」里出现的先后顺序取（越靠前越先变成标签），不再固定按类别顺序；新素材包默认「待整理」不变。例：标题「不锈钢电水壶 · 暖光厨房」自动标签为 待整理 + 不锈钢 + 电水壶 + 暖光。
- **改动文件**：`src/store.js`（TAG_RULES 16 类、autoTagsFor 位置优先、tagIndex 池与持久化/合并/改名/删除/恢复/收件/转素材包）、`src/renderer/app.js`（侧栏标签区与规则弹窗读池、0 使用标签的改名/删除文案）、`src/renderer/index.html` 无改动；新增 `tools/test-tagpool.js`（26 项）/ `tools/test-tagpool-ui.js`（11 项），`tools/test-org.js` 断言按 16 类更新（66 项）。
- **自检**：`test-tagpool` 26/26（池初始化/保存去重合并/跨素材包去重/0 使用保留/删除与撤销/改名与合并/16 类规则/位置优先/每类 1 个/转素材包入池/重启保留/旧库补齐）；`test-tagpool-ui` 11/11（保存后左侧立即出现新标签且无重复、二次保存去重并补新标签、规则弹窗 16 类与文案；截图 `preview/v0.3.6-tagpool-side.png`、`preview/v0.3.6-tagpool-rules.png`）；回归 `test-org` 66、`test-kw-ui` 24、`test-keywords` 33、`test-storage` 30、`test-storage-migrate` 12、`test-sync` 47、`test-review` 14、`test-review-ui` 3、`test-pools` 26、`test-multi` 29、`test-detail` 14、`test-settings-ui` 18、`test-extra` 31、`test-cap-extra` 18、`test-prompt-fold` 16、`test-scale` 14、`test-v0214` 12、`test-person-ui` 7、`test-person-cats` 16、`test-splitter` 25 及 `test-trash` / `test-pool` / `test-vars` / `test-cappool` / `test-edit` 全部通过。
- **打包**：`dist/PromptVault-0.3.6-portable.exe`。

## v0.3.5 去除标签数量限制（数量不限，每个仍 ≤ 8 字）

> 按截图需求去掉「标签 最多 6 个」的上限：一条素材包可以加任意多个标签，单个标签仍保持 1–8 字、自动去重、首尾去空格。

- **界面**：编辑弹窗标签提示改为「标签 数量不限 · 每个不超过 8 个字 · 自动标签规则点左侧「标签 · 规则」查看」；手动输入标签（「＋ 添加标签」/ 回车）不再在第 7 个拦截；关键词面板点蓝底词加标签同样不设上限；移除标签后仍可继续加。
- **存储层**：`store.js` 删除 `MAX_TAGS` 常量与全部数量校验——`updateLineMeta` 保存任意数量的标签；`restoreTag`（撤销删除标签）不再因「已满 6 个」跳过；`syncCleanLine` 收到同事同步来的包不再截断到 6 个；自动打标签（`Inbox → 转为素材包`）仍按原规则「每类 1 个、合计最多 3 个」不受影响。`TAG_RULES.maxTags` 字段移除，标签规则弹窗文案改为「手动标签：数量不限，每个标签 1–8 个字」。
- **改动文件**：`src/store.js`、`src/main.js`、`src/renderer/app.js`、`src/renderer/index.html`、`src/renderer/keywords.js`、`tools/test-org.js`、`tools/test-kw-ui.js`、`package.json`、`README.md`。
- **自检**：`test-org` 66/66（`TAG_NO_COUNT_LIMIT` 连加 7 个共 9 个不被拦、`TAG_MANY_SAVED` 9 个标签落盘成功且不新增轮次）；`test-kw-ui` 24/24（`NO_TAG_COUNT_LIMIT` 关键词点 8 个标签全部加入、保存 8 个标签落盘）；相关回归 `test-sync` 47、`test-storage` 30、`test-storage-migrate` 12、`test-multi` 29、`test-pools` 26、`test-detail` 14、`test-settings-ui` 18、`test-review-ui` 3 及 `test-edit` / `test-trash` 全部通过。
- **打包**：`dist/PromptVault-0.3.5-portable.exe`。

## v0.3.4 标签关键词提取补充：以正面提示词为提取主体 · 按钮改名「重新分析」

> 按补充要求对 v0.3.3 做两处调整：① 提取主体固定为弹窗下方「正向提示词」文本框（`#edMPos`）里的内容，不再用素材包标题兜底；② 面板蓝色按钮文案由「开始分析」改为「重新分析」。

- **提取主体 = 正向提示词**：`runKwAnalyze()` 只读取 `#edMPos`；正向提示词为空时结果为「正向提示词是空的：先在下面的「正向提示词」里写点内容，再点「重新分析」」，不抽任何词，也不显示结构/缺失等附加说明；标题不再参与提取，改标题不会触发过期提示。
- **按钮改名**：`#edKwRun` 文案「重新分析 Ctrl+↵」；未分析时的占位提示改为「点『重新分析』按下面的正面提示词提取关键词」；改动提示改为「正面提示词有改动，点『重新分析』重新提取（下面是上次结果）」。
- **改动文件**：`src/renderer/app.js`、`src/renderer/index.html`、`tools/test-kw-ui.js`（新增 2 项：正向提示词为空不兜底标题 / 改标题不算过期，共 24 项）、`package.json`、`README.md`。
- **自检**：`test-kw-ui` 24/24（含 `POSITIVE_ONLY_NO_TITLE_FALLBACK`、`TITLE_EDIT_NOT_STALE` 及原 22 项回归）；`test-keywords` 33/33。
- **打包**：`dist/PromptVault-0.3.4-portable.exe`。

## v0.3.3 标签关键词提取：编辑轮次弹窗 · 标签区「分析」展开 16 类提取面板

> 按截图需求：在编辑轮次弹窗的标签输入行右侧加「分析」按钮；点击后在标签行**下方**展开「关键词提取」面板——16 类关键词按三列展示（有内容的显示蓝底词，没提到的显示虚线「未提及」），**点蓝底关键词自动加到上方标签栏**；底部可选提取程度（轻度 只提核心 / 标准 推荐 / 强力 尽量全提）、四个分析项和「重新分析 Ctrl+↵」。

- **入口与布局**：`编辑轮次 · Rn` 弹窗 →「归属」区 → 标签输入框右侧 `＋ 添加标签` 后新增「分析」按钮（`#edTagAnalyze`）；点一下展开 `#edKwPanel`（按钮变「收起」），再点收起；换版本 / 重新打开 / 关闭弹窗自动收起并复位。
- **16 类（顺序同截图三列）**：主体、产品、功能 / 颜色、色调、风格 / 属性、人群、形容词 / 分类、用途、品牌 / 品类、氛围、情感 / 视觉符号。表头显示「N 类有 · M 类未提及」，右侧提示「对精炼后的标签提取，没提到的标『未提及』」。
- **点击即加标签**：蓝底关键词点击后直接加到上方标签栏（沿用标签规则：每个 ≤ 8 字、自动去重，数量不限【v0.3.5 起取消最多 6 个】、标题/归属改动仍要点保存才落盘）；已在标签栏里的词变深蓝并带 ✓；再点提示「已经在标签栏里了」；满 6 个提示先移除一个；点上方标签的 ✕ 移除后关键词自动恢复可点。
- **本地提取（不联网、不调 AI）**：新增 `src/renderer/keywords.js`（`window.PVKeywords`，Node 也可直接 require）：约 1000 个词的 16 类词库 + 产品名词/修饰词组合（`便携`+`榨汁机`→「便携榨汁机」，并自动推断品类「榨汁机 / 小家电」）+ `{{变量}}` 与 `--参数` 清洗 + 同类重叠时长者优先（`写实摄影` 不再拆出 `写实`、`电商主图` 不再拆出 `主图`）。
- **提取程度三档**：轻度 只提核心（只在 主体/产品/功能/颜色/风格/品类 6 类里提，每类最多 2 个）；标准 推荐（16 类全提，每类最多 5 个）；强力 尽量全提（16 类全提 + 每类最多 9 个 + 规则兜底 `X色 / X风 / X式`，如「雾粉色」「水墨风」「卡扣式」）。切换即时重算。
- **分析项四个开关**（结果行会列出对应说明）：结构识别（识别「主体：…，场景：…」这类显式标签并按标签归类，同时给出「结构：主体 → 场景 → 色调…」）；重复与废话（合并重复词、统计「非常/特别/超级…」程度词）；前后矛盾（如同时写暖色调与冷色调时橙色提醒确认）；缺失信息（列出未提及的类别）；全部关掉时只显示分类网格。
- **时效与快捷键**：提取主体为下方「正向提示词」文本框（v0.3.4 起不再用标题兜底）；改正向提示词后结果行提示「正面提示词有改动，点『重新分析』重新提取」；点「重新分析」或按 `Ctrl+Enter` 重新提取；`Esc` 仍先关编辑弹窗。
- **改动文件**：`src/renderer/keywords.js`（新增，16 类词库与提取逻辑）、`src/renderer/index.html`（标签区「分析」按钮 + `#edKwPanel` 面板骨架 + 引入 keywords.js）、`src/renderer/app.js`（面板展开/收起、自动分析、点词加标签、三档强度、四个分析项、Ctrl+Enter、过期提示、复位）、`src/renderer/app.css`（v0.3.3 段面板/蓝底词/分段按钮样式）、新增 `tools/test-keywords.js`（33 项）/ `tools/test-kw-ui.js`（22 项，v0.3.4 补到 24 项）。
- **自检**：`test-keywords` 33/33、`test-kw-ui` 24/24（真实界面：打开编辑弹窗 → 点分析 → 自动分析→ 点词加标签 → 去重 → 满 6 个拦截 → 移除后再加 → 轻度/强力切换 → 四个分析项开关 → 改词过期提示 → Ctrl+Enter 重算 → 保存标签不新增轮次 → 关闭/重开复位；截图 `preview/v0.3.3-kw-extract.png`）；相关回归 `test-org` 65、`test-pools` 26、`test-edit`、`test-review-ui` 3、`test-multi` 29、`test-cap-extra` 18、`test-extra` 31、`test-prompt-fold` 16 全部通过。
- **打包**：`dist/PromptVault-0.3.3-portable.exe`。

## v0.3.2 全面代码审查：质量 / 效率 / 安全 / BUG 修复（功能不变）

> 按「以专业角度全面分析代码并通俗讲解」的需求，对主进程、存储层、渲染层与三个 HTML 入口逐文件审查；在**不改变任何现有功能与界面**的前提下修复 1 处功能 BUG、若干稳定性隐患与低效点，并补齐回归自检。

- **功能 BUG**：① 团队同步「自动上传」通知把结果多包了一层（`{type:'send', res}`），渲染层读不到 `sent/images`，上传成功被误判成「收到素材」并弹出错误提示 → 主进程改为平铺 `{type:'send', ...res}`，渲染层只对收件分支刷新并提示「收到」；② 启动时若发现某个素材包目录缺失/损坏，只在内存按索引摘要补了空壳、没有标脏落盘，要等下次写操作才重建 → `store.init()` 自愈条件加入 `dirtyPacks/dirtyTrash` 并在恢复后立即重建；③ 编辑浮层保存图片时在 `await` 之前就清了 `capEditId`，保存失败再点确定会走新增分支重复建暂存 → 改为成功后再清空。
- **稳定性 / 边界**：`syncPackImages` 清理空图片目录改用递归删除（残留旧图时 `rmdirSync` 删不掉）；`storeBuffer` 补空/超限校验；`importExtraFiles` 失败时删除半截副本；`syncScan` 导入图片校验必须是文件且 `0 < size ≤ 50MB`，并清理 `done` 里共享目录已不存在的包名；`trashLineIdSet` / `syncEntryIsFresh` 抽出来供「待收件预判」与「扫描收件」共用（避免重复新鲜度判断漂移）；`queueNext` 复制期间用户已结束队列则停止后续步骤。
- **效率**：`updateLineMeta` 只有标题/标签/文件夹/登记表真有变化才写盘（无改动不产生磁盘写）；多选「全选 / 取消全选」不再每次重算 `getList()`，改用渲染时缓存列表 `currentList`。
- **安全**：主进程 `session.defaultSession` 显式拒绝所有权限请求（摄像头/麦克风/定位/通知等）与权限检查；三个页面 CSP 追加 `connect-src 'none'; media-src 'none'`；`share.js` 徽章数字统一转义；分享快照素材引用正则改为兼容 `/assets/images/<桶>/...` 实际路径（彻底删除回收站后不再漏删旧分享图）。
- **改动文件**：`src/main.js`、`src/store.js`、`src/renderer/app.js`、`src/renderer/share.js`、`src/renderer/index.html`、`src/renderer/share.html`、`src/renderer/ball.html`、`package.json`、`README.md`；新增 `tools/test-review.js`（14 项）/ `tools/test-review-ui.js`（3 项）。
- **自检**：`test-review` 14/14、`test-review-ui` 3/3；全量回归 `test-storage` 30、`test-storage-migrate` 12、`test-sync` 47、`test-sync-ui` 20、`test-multi` 29、`test-org` 65、`test-settings-ui` 18、`test-extra` 31、`test-cap-extra` 18、`test-scale` 14、`test-splitter` 25、`test-pools` 26、`test-prompt-fold` 16、`test-v0214` 12、`test-detail` 14、`test-person-ui` 7、`test-person-cats` 16、`test-trash` / `test-pool` / `test-vars` / `test-cappool` / `test-edit` 全部通过。
- **打包**：`dist/PromptVault-0.3.2-portable.exe`。

## v0.3.1 多选：同时勾选多条素材包 → 一起移入回收站

> 按截图需求：画廊右上角（「最近更新 / 评分」旁）增加「多选」按钮；进入后点卡片即可勾选多条提示词项目，再点「删除所选」一起移入回收站（可恢复）。「团队同步」文件夹与全部素材包 / 定稿 / 文件夹 / 标签 / 搜索结果通用。

- **入口**：窗口主区右上角「多选」按钮（`#btnMulti`）；点一下进入多选（按钮变「完成」），再点或按 `Esc` 退出；切换文件夹 / 标签 / 侧栏视图会退出多选，搜索条件变化会清空已勾选项。
- **勾选**：进入多选后每张卡片左上角出现复选框，点卡片任意位置勾选 / 取消（不打开详情、不触发编 / 收藏 / 删）；选中的卡片深色描边 + 黑底白勾；卡片上的「编 / ★ / 删」与「复制提示词 / 复制整包」在多选时隐藏，避免误触。
- **操作条**（搜索区下方 `#multiBar`）：实时显示「已选 N 条」；「全选 / 取消全选」选中当前筛选结果的全部素材包（含未加载分页）；「清空」取消全部；「删除所选（N）」打开批量删除确认弹窗；「完成」退出多选。
- **批量删除**：沿用防误删确认（必须手动输入「删除」两个字，按钮才亮；默认焦点在「取消」）；确认后把所选多条素材包**一次写盘**移入回收站（`line:delete-many` → `store.trashLines`），每条各自带 `deleted_at` 已删标记、包目录搬到 `library/trash/<包ID>/`，可逐条或批量恢复；库里图片副本暂留到彻底删除，原处文件不动。
- **改动文件**：`src/renderer/index.html`（`#btnMulti`、`#multiBar`）、`src/renderer/app.js`（多选状态 / 卡片复选框 / 全选·清空·删除 / 批量确认弹窗 / Esc 退出）、`src/renderer/app.css`（新增 v0.3.1 段多选样式）、`src/store.js`（`trashLine` 拆出 `trashLineCore`，新增 `trashLines` 批量并一次落盘）、`src/main.js`（`line:delete-many`）、`src/preload.js`（`linesDelete`）、新增 `tools/test-multi.js`（29 项）。
- **自检**：`test-multi` 29/29（真实界面操作：团队同步 3 条 → 多选勾选 2 条 → 输入「删除」→ 一起进回收站 → 磁盘索引 / 回收站包 `deleted_at` / manifest 核对 → 重载 → 恢复一条搬回 packs；截图 `preview/v0.3.1-multi-select.png`）；全量回归见下。
- **打包**：`dist/PromptVault-0.3.1-portable.exe`。

## v0.3.0 存储结构升级（一个素材包一个文件夹 + 索引瘦身 + 文件夹按 ID 引用）

> 借鉴 EAGLE 的本地存储做法：每个素材包自成一体（`pack.json` + 本包图片），顶层只留索引和轻量清单；改文件夹名零成本；回收站与同步包也各带轻量清单。对外界面与操作完全不变，旧数据启动自动备份迁移。

- **三步走**：① 每个素材包独立目录 `library\packs\<包ID>`（`pack.json` + 用到的原图 / 缩略图硬链接，种子图不入包）；② `data.json` 瘦身成 v5 索引（`folders` 登记表 + `lines[]` 摘要 + `assets` / `inbox` / `shares` / `trash` 指针）+ `library\manifest.json` 轻量清单；③ 文件夹改为 `folderId` 引用（改名只改登记表，包目录和 `pack.json` 不重写；合并改名才把涉及包的 `folderId` 改到目标并只重写这些包），回收站包放 `library\trash\<包ID>` 并写 `deleted_at`，同步包写 `manifest.json` 预判（全是旧内容 / 已在回收站则静默跳过，不解析整包）。
- **写入策略**：每次操作仍立即原子落盘；只重写内容有变化的包与有变化的 `manifest.json`，`data.json` 只写索引；启动遇到损坏文件仍自动备份 `.corrupt-<时间>` 并自愈。
- **改动文件**：`src/store.js`（库结构 v5 全部实现，对外 store API 不变）、`tools/_disk.js`（测试读盘助手：按索引 + 各包还原整库）、新增 `tools/test-storage.js`（30 项）/ `tools/test-storage-migrate.js`（12 项）、各既有测试脚本改读新结构并隔离同步目录。
- **自检**：`test-storage` 30/30、`test-storage-migrate` 12/12；全量回归 `test-sync` 47、`test-sync-ui` 20、`test-org` 65、`test-settings-ui` 18、`test-scale` 14、`test-splitter` 25、`test-cap-extra` 18、`test-extra` 31、`test-pools` 26、`test-prompt-fold` 16、`test-v0214` 12、`test-detail` 14、`test-person-ui` 7、`test-person-cats` 16 等全部通过。
- **打包**：`dist/PromptVault-0.3.0-portable.exe`。

## v0.2.31 同步开关移到窗口底部状态栏

> 按截图标注：把原来在左侧栏顶部的「同步开 / 同步关」按钮移到窗口底部状态栏，紧挨着同步状态文字显示（绿方块=开 / 红方块=关）；侧栏顶部不再有它，打开软件直接是「提示词拆解」「快速捕获」。

- **位置**：状态栏右侧依次为「打开数据目录（备份 / 迁移）」｜「■ 同步开」｜「● 已更新 时间」（/ 红「数据更新 时间」/ 红「共享地址连不上 · 点此重试」）。
- **交互不变**：点方块切换自动上传开关（开=每天 12:00、19:30 上传共享；关=只存本机），悬停提示同原来；点状态文字仍为立刻检测收取。
- **样式**：状态栏内为紧凑胶囊（高约 20px、11px 字号、9px 方块、圆角 10px，浅底细边），不撑高 30px 状态栏。
- **改动文件**：`src/renderer/index.html`（删侧栏 `#syncToggle`，在 `#statusBar .sb-right` 内加回，元素 id/类名不变）、`src/renderer/app.css`（新增 v0.2.31 段 `.statusbar .sync-toggle/.sync-sq/.sync-toggle-text` 紧凑样式）、`tools/test-sync-ui.js`（新增断言：开关在状态栏内、位于状态文字前、在状态栏可视范围内、侧栏内已无开关，共 20 项）。
- **自检**：`test-sync-ui` 20/20（截图 `preview/v0.2.31-statusbar.png`）；回归 `test-sync` 47/47、`test-org` 65/65、`test-settings-ui` 18/18。
- **打包**：`dist/PromptVault-0.2.31-portable.exe`。

## v0.2.30 标题栏新增「参数设置」按钮：素材包 / 定稿 / Inbox 暂存 行间距可调

> 顶部标题栏右侧（最小化按钮左边）新增一个「滑杆」样式设置按钮，点击弹出「参数设置」面板：把 **素材包、定稿、Inbox 暂存** 三个显示区域的行间距分别做成可调参数（滑块 + 数字输入，单位 px，范围 0–300，默认素材包 100 / 定稿 100 / Inbox 暂存 10）。

- **三项参数**：素材包行间距（「全部素材包」及文件夹、标签视图里的卡片行距）、定稿行间距（「定稿」视图里的卡片行距，独立于素材包）、Inbox 暂存行间距（「Inbox 暂存」列表里两条之间的距离）。
- **调节方式**：拖动滑块或直接输入数字，改完立即生效（背景列表实时跟着变）；输入超出 0–300 自动夹回边界；底部「恢复默认」一键回 100 / 100 / 10，「完成」或 Esc / 点遮罩关闭。
- **保存范围**：只存在这台电脑的 localStorage（`pv_ui_prefs_v1`），重启软件仍生效；不写进 data.json、不随团队同步发给同事。
- **实现**：三项数值写到 `:root` 的 CSS 变量 `--gap-pack / --gap-final / --gap-inbox`，`.gallery` 用 `--gap-pack`、`.gallery.view-final` 用 `--gap-final`、`.inbox-list` 用 `--gap-inbox`；`renderAll` 按 `state.view === 'final'` 给画廊切 `view-final` 类。原来写死的 100px / 10px 均改成默认值，不改参数时与之前完全一致。
- **改动文件**：`src/renderer/index.html`（`#btnSettings` + `#settingsMask` 弹窗）、`src/renderer/app.css`（v0.2.30 段：CSS 变量、`.gallery.view-final`、面板样式）、`src/renderer/app.js`（参数读取/保存/实时应用/恢复默认、Esc 关闭、启动时先铺参数再渲染）、新增测试 `tools/test-settings-ui.js`。
- **自检**：`test-settings-ui` 18/18（按钮在标题栏、弹窗默认值、素材包滑块 40 / 数字框 55 / 超界夹 300 且实测行距一致、定稿独立 36、Inbox 24、刷新后仍记住、恢复默认、Esc 关闭、无控制台报错；截图 `preview/v0.2.30-settings.png`）；回归 `test-sync-ui` 19/19、`test-sync` 47/47、`test-org` 65/65。
- **打包**：`dist/PromptVault-0.2.31-portable.exe`。

## v0.2.30 标题栏新增「参数设置」按钮：素材包 / 定稿 / Inbox 暂存 行间距可调

> 顶部标题栏右侧（最小化按钮左边）新增一个「滑杆」样式设置按钮，点击弹出「参数设置」面板：把 **素材包、定稿、Inbox 暂存** 三个显示区域的行间距分别做成可调参数（滑块 + 数字输入，单位 px，范围 0–300，默认素材包 100 / 定稿 100 / Inbox 暂存 10）。

- **三项参数**：素材包行间距（「全部素材包」及文件夹、标签视图里的卡片行距）、定稿行间距（「定稿」视图里的卡片行距，独立于素材包）、Inbox 暂存行间距（「Inbox 暂存」列表里两条之间的距离）。
- **调节方式**：拖动滑块或直接输入数字，改完立即生效（背景列表实时跟着变）；输入超出 0–300 自动夹回边界；底部「恢复默认」一键回 100 / 100 / 10，「完成」或 Esc / 点遮罩关闭。
- **保存范围**：只存在这台电脑的 localStorage（`pv_ui_prefs_v1`），重启软件仍生效；不写进 data.json、不随团队同步发给同事。
- **实现**：三项数值写到 `:root` 的 CSS 变量 `--gap-pack / --gap-final / --gap-inbox`，`.gallery` 用 `--gap-pack`、`.gallery.view-final` 用 `--gap-final`、`.inbox-list` 用 `--gap-inbox`；`renderAll` 按 `state.view === 'final'` 给画廊切 `view-final` 类。原来写死的 100px / 10px 均改成默认值，不改参数时与之前完全一致。
- **改动文件**：`src/renderer/index.html`（`#btnSettings` + `#settingsMask` 弹窗）、`src/renderer/app.css`（v0.2.30 段：CSS 变量、`.gallery.view-final`、面板样式）、`src/renderer/app.js`（参数读取/保存/实时应用/恢复默认、Esc 关闭、启动时先铺参数再渲染）、新增测试 `tools/test-settings-ui.js`。
- **自检**：`test-settings-ui` 18/18（按钮在标题栏、弹窗默认值、素材包滑块 40 / 数字框 55 / 超界夹 300 且实测行距一致、定稿独立 36、Inbox 24、刷新后仍记住、恢复默认、Esc 关闭、无控制台报错；截图 `preview/v0.2.30-settings.png`）；回归 `test-sync-ui` 19/19、`test-sync` 47/47、`test-org` 65/65。
- **打包**：`dist/PromptVault-0.2.31-portable.exe`。

## v0.2.29 底部新增通栏状态栏：原侧栏底部「本地保存 / 团队同步」两项移到底部显示

> 按截图标注：在窗口最底部新增一条横贯全宽的白色状态栏（高 30px），把原来放在侧栏底部卡片里的两项状态——**本地保存信息** 与 **团队同步状态**——移到底部状态栏显示；侧栏不再保留那张底部卡片，标签列表直接到底。

- **状态栏左侧**：绿点「已保存到本地 data.json」·「N 条主线 · N 轮 · N 张图已入库 · 回滚 N 次」（窗口窄时统计文字自动省略，不换行）。
- **状态栏右侧**：「打开数据目录（备份 / 迁移）」链接 + 同步状态（绿点「已更新 时间」/ 红点「数据更新 时间」/ 红点「共享地址连不上 · 点此重试」；点一下立刻检测收取，交互与原来一致）。
- **其他**：底部出现状态栏后，「依次粘贴」浮条与 toast 各上移让位，不再压住状态栏；数据格式与同步逻辑未改，仅界面挪位。
- **改动文件**：`src/renderer/index.html`（删侧栏 `.side-foot`，`<footer class="statusbar" id="statusBar">` 放到 `.body` 之后）、`src/renderer/app.css`（删旧 `.side-foot/.foot-card/.foot-links`，新增 `.statusbar` 与内部行内样式，调整 `.queuebar/.toast` 底部距离）、`tools/test-sync-ui.js`（改为校验状态栏贴底通栏且旧卡片已移除，并加一条断言）。
- **自检**：`test-sync-ui` 19/19 通过（截图 `preview/v0.2.29-statusbar.png`）；回归 `test-sync` 47/47、`test-org` 65/65，无控制台报错。
- **打包**：`dist/PromptVault-0.2.31-portable.exe`。

## v0.2.28 修卡片换行叠在一起：行高按卡片实际高度算，每行间距正好 100px

> v0.2.27 把每行间距设成 100px 后，卡片反而上下叠在一起了。原因是素材包卡片网格的行高用了 `auto`，而卡片封面是 `aspect-ratio: 3/4` 的自适应高度，Chromium 在算这行该多高时**没把封面高度算进去**（只按底部文字算成约 103px 高），卡片本体却有 329px 高，所以每一行都比自己的位置高出一截，压到了下一行上（实测行间净空变成 -126px）。

- **修法**：`.gallery` 增加 `grid-auto-rows: max-content;`——行高按卡片完整内容（封面 + 标题信息）的真实高度算。改完后实测：行顶 211 / 640 / 1070 / 1499，行底 540 / 969 / 1399 / 1828，**行间净空 100 / 101 / 100px**，不再重叠；行间距仍为 100px，列间距仍为 12px/14px，其他功能与样式未动。
- **改动文件**：`src/renderer/app.css`（`.gallery` 基础规则加 `grid-auto-rows: max-content;`）；`tools/test-org.js`（自检把团队同步目录指到临时目录，避免启动后自动收件把真实共享里的同事素材导入测试库，导致 2 项断言误报）。
- **自检**：15 张卡片实测行间净空 100px（截图 `preview/v0.2.28-card-gap.png`）；`test-sync-ui` 18/18、`test-org` 65/65 通过，无控制台报错。
- **打包**：`dist/PromptVault-0.2.31-portable.exe`。

## v0.2.27 卡片列表行距调整：素材包每行间隔 100px

> 只动了一处样式：主界面素材包卡片网格的行间距由 12/14px 改为 **100px**（列间距不变，仍为 12/14px），其余功能、数据格式、界面结构均未改。

- **改动文件**：`src/renderer/app.css`（`.gallery` 基础规则与黑白灰主题规则里的 `gap` 拆成 `row-gap: 100px; column-gap: 12px/14px;`）。
- **自检**：`tools` 同步界面回归 `test-sync-ui` 18/18 通过、无控制台报错；截图 `preview/v0.2.27-card-gap.png` 复核两行卡片之间确有约 100px 间隔。
- **打包**：`dist/PromptVault-0.2.31-portable.exe`。

## v0.2.26 团队同步改版：固定共享位置 + 左上角同步开关 + 侧栏状态行

> 共享位置固定为内网共享文件夹（v0.6.3 起改为在「参数设置 → 团队同步」里自行配置），不再手动选文件夹；v0.2.25 的「团队同步（回收同事素材）」弹窗入口已去掉，改成「左上角同步开关 + 侧栏底部状态行」两处。

- **启动检测**：启动时异步检测共享地址（1.5 秒超时）；能访问继续启动；连不上只写日志、忽略错误，软件照常本地使用，状态行显示红色「共享地址连不上 · 点此重试」。
- **左上角同步开关**：绿色 = 开（默认），每天 **12:00**、**19:30** 自动把有改动的素材包上传到共享（当天错过时间点后打开软件会补发一次；到点连不上共享不标记，下个周期自动重试）；红色 = 关，不上传，数据只保存在本地电脑。
- **侧栏底部状态行**（「打开数据目录（备份 / 迁移）」下方，贴底常显）：红色「数据更新 年-月-日 时:分:秒」= 共享里有同事新包；点文字立刻检测：有更新先显示红字，收取导入本地「团队同步」文件夹，完成后切绿色「已更新 时间戳」；没有更新直接切绿「已更新 时间戳」；绿色时点文字也可再检测一次。
- **自动收件**：每 **60 分钟**自动检测一次，有更新就自动收（启动 8 秒后先跑一次）；不再是每 5 分钟。
- **合并规则不变**（沿用 v0.2.25）：新增素材包放进「团队同步」文件夹、同一条记录保留更新时间较新的一侧（不覆盖本地归类/星标/统计）、删除不传播、重复收发不翻倍、坏包/未写完包跳过、自己不收自己。
- **改动文件**：`src/store.js`（固定 `SYNC_SHARED_DIR` + `syncShareDir / syncState / syncSetUpload / syncUploadTick / syncUploadDone / syncPendingInfo`，旧 `syncConfig / syncSetConfig` 移除）、`src/main.js`（启动检测 + 60 分钟收件 + 12:00/19:30 上传调度 + IPC `sync:state / sync:setUpload / sync:scan`）、`src/preload.js`、`src/renderer/index.html`（左上角 `#syncToggle` + 底部 `#syncState`，删旧弹窗）、`src/renderer/app.js`、`src/renderer/app.css`；测试更新 `tools/test-sync.js`、`tools/test-sync-ui.js`。
- **自检**：`test-sync` 47/47、`test-sync-ui` 18/18（启动检测、开关红绿切换、红色「数据更新」→ 点击收取 → 绿色「已更新」、二次点击不重复、文件夹与列表刷新、无控制台报错；截图 `preview/v0.2.26-sync-ui.png`）；离线启动验证通过（共享连不上仍正常启动并显示离线提示）；回归 `test-org` 65/65、`test-pools` 26/26、`test-extra` 31/31、`test-prompt-fold` 16/16、`test-trash / test-edit / test-vars` 通过。

## v0.2.25 团队同步：共享文件夹回收同事素材（不联网 · 不开端口）

> 给团队用：把软件发给同事后，他们各自在自己的库里攒素材；你这边想「定时收回来」。做法不建服务器、不联网，只借一个大家都能访问的**共享文件夹**（网盘同步目录 / 局域网共享盘 / NAS 都行）当「快递中转站」。同事还是各自独立的库，互不干扰；收进来的素材统一放在「团队同步」文件夹，不和你自己的素材混在一起。

- **入口**：侧栏底部新增「团队同步（回收同事素材）」链接，点开是同步弹窗（黑白灰风格）：共享文件夹（选择…）、我的名字（发出去的包署这个名）、每 5 分钟自动收一次（勾选，默认开）、收发状态文字；底部三个按钮「打开文件夹 / 发送我的素材 / 现在收一次」。
- **发送（同事端）**：把自己库里除「团队同步」外的素材包写成共享目录下的 `pv_<署名>_<时间>_<随机>/`，里面 `bundle.json` 是完整记录、`images/` 是按素材 id 命名的引用图片（内置示例图不打包，双方软件自带）。默认只发有改动的（上次发送后 updated_at 变了的），「发送我的素材」连点不会重复发；`bundle.json` 最后原子落下，别人扫到它就代表包写完。
- **收取（你的电脑）**：启动 8 秒后自动扫一次，之后每 5 分钟扫一次（软件开着、藏托盘也会跑）；弹窗里也可手动「现在收一次」。新包自动合并，弹窗和 toast 显示新增 / 更新 / 收图数量，主界面列表自动刷新。
- **合并规则（按你确认的）**：新素材包 → 放进「团队同步」文件夹；同一条记录（按 id）→ 比较 `updated_at`，**保留更新时间较新的一侧**（对方更新才覆盖内容，但保留你本地的文件夹归类、收藏星标、使用统计）；轮次按 id 合并，同 id 覆盖、你本地多出来的轮次保留，合并后重算「与上一轮的变化」摘要；图片按内容哈希入库（素材 id 与对方一致，轮次引用不用改）；**删除不传播**（你删进回收站的不会被旧包再塞回来，对方删的也不会删你本地的）；同一个包、同一个库重复扫描 / 发送都不会翻倍（本机 `sync-config.json` 记住已处理的包与每条已发送版本）；自己的包按 `installId` 跳过，不自己收自己；坏包只跳过并计数一次；未写完的包（没 `bundle.json`）等下次再收。
- **安全与边界**：纯本机文件读写，不联网、不开端口、不加账号；配置与状态在 `%APPDATA%\PromptVault 提示词库\sync-config.json`（目录、署名、已发送版本、已处理的包）；分享 token 仍然只在本机有效；共享目录打不开 / 没选目录时只提示不崩溃；关闭软件时清掉定时器。
- **改动文件**：`src/store.js`（`syncConfig / syncSetConfig / syncSend / syncScan` 与合并清洗逻辑）、`src/main.js`（5 个 IPC + 5 分钟自动扫描循环 + 收件后推送 `sync:state`）、`src/preload.js`（`pv.sync*` 与 `onSyncState`）、`src/renderer/index.html`（侧栏入口 + `#syncMask` 弹窗）、`src/renderer/app.js`（弹窗交互 / 收发按钮 / 自动收件刷新与提示）、`src/renderer/app.css`（同步弹窗样式）；新增测试 `tools/test-sync.js` 与 `tools/test-sync-ui.js`。
- **自检**：`test-sync` 33/33（发送 / 增量 / 图片随包 / 自发包跳过 / 新增放团队同步 / 对方更新保留本地归类与收藏 / 旧包不覆盖 / 新图入库 / diff 重算 / 幂等 / 坏包 / 未写完包 / 回收站不回塞 / 未选目录报错）、`test-sync-ui` 13/13（入口、弹窗、配置回显、界面发送、界面收件后列表与文件夹数刷新、重复收取不翻倍、Esc 关闭、无控制台报错），截图 `preview/v0.2.25-sync-ui.png`；回归 `test-org` 65/65、`test-pools` 26、`test-prompt-fold` 16、`test-extra` 31、`test-trash / test-edit / test-vars / test-cappool` 全部通过。
- **用法（发给团队后）**：① 把新的 `PromptVault-0.2.31-portable.exe` 发给大家，各自替换旧 exe（数据在 %APPDATA%，替换 exe 不丢数据）；② 约定一个共享文件夹（例如网盘里的「PromptVault团队同步」）；③ 每个人打开「团队同步」→ 选同一个文件夹 → 填自己的名字 → 勾上自动收；④ 同事点「发送我的素材」或新改动自动发出；你这边 5 分钟内自动收进「团队同步」文件夹（想立刻看就点「现在收一次」）。

## v0.2.24 代码审计与重构：修 BUG / 提性能 / 补稳定性兜底（功能与界面不变）

> 全量通读 `src/`（主进程 / 数据层 / 主界面 / 分享页 / 内嵌拆解台）后做的一次低风险重构与修复；不改数据格式（仍为 DB_VERSION 4）、不改交互与界面、不改 IPC 名称，老数据目录直接沿用。

- **修掉的真 BUG**：变量名含 HTML 特殊字符（`& < > " '`）时导出 HTML / 只读分享页永远填不上的问题（改为按原文切段再逐段转义）；ComfyUI 工作流里 `seed: 0` 被当成“没填”而回退成上一轮 seed（改判空方式）；编辑弹窗“存为新轮次”时若父轮次 id 失效会静默不生成轮次（改为回退最新一轮并校验属于本主线）；导入数据里 title / folder 不是字符串时 normalizeDB 不修正导致后续渲染 / 搜索报错（补字符串化自愈）；分享 token 查重循环写死后仍可能撞车（改为抽到不重复为止，最多 8 次）；初始 DB 占位对象缺 `folders`；主界面删除确认 / 选图粘贴连点会重复提交（加异步互斥锁，异常也有提示）；删除确认弹窗用 setTimeout 抢焦点在后台窗口会被节流（改同步聚焦，回车不误触）；主界面多处卡片 / Inbox / 回收站 / 图片池的 data-id 与缩略图 src 未转义（补 esc，防导入数据带引号破坏 DOM）；`share:open` 对已失效 token 会打开空白窗（先校验快照存在）；启动 whenReady 链路异常静默（补 catch 日志）；窗口 ready-to-show 回调补 `isDestroyed` 守卫；分享页缩略图缺 alt（补空 alt）。
- **性能与开销优化**：`persist()` 改为紧凑 JSON 写盘（不再 2 空格缩进，文件约小 35%，大库保存更快）；素材 id 集合加缓存（DB 不变时 8 处清理 / 校验分支不再每次重建 Set）；拆解台英文词匹配正则按词缓存、风景槽位词表只做一次 Object.entries、DOM 子节点递归追加不再 flat(Infinity)；主进程 pvsplitter 白名单静态文件读一次后缓存；主界面 renderAll 去掉冗余的第二次 getList()。
- **稳定性兜底**：删除确认 / 选图 / 粘贴失败不再抛未处理异常；confirmDel 用 try / finally 保证锁释放；窗口生命周期与启动链路补齐异常兜底。
- **改动文件**：`src/store.js`、`src/templates.js`、`src/main.js`、`src/renderer/app.js`、`src/renderer/share.js`、`src/renderer/splitter/src/core/text.js`、`src/renderer/splitter/src/core/parser.js`、`src/renderer/splitter/src/app.js`。
- **回归自检**：tools/test-org.js 65/65、test-prompt-fold 16、test-cap-extra 18、test-person-ui 7、test-splitter 25、test-v0214 12、test-scale 14、test-detail 14、test-pools 26、test-extra 31、test-pool / test-edit / test-vars / test-trash / test-cappool、test-person-cats 16 全部通过；无控制台报错。

## v0.2.23 删除确认加「防误删」：分级拦一道 + 提示条可「撤销」

> 给 v0.2.22 新增的「删除文件夹 / 删除标签」确认弹窗补上防误删设计；实际删除结果不变（仍只删分类 / 只摘标签，不删素材包），只是前面多一道刹车、后面多一颗后悔药。沿用黑白灰主题。

- **通用安全带（所有删除确认弹窗）**：弹窗打开时焦点默认落在「取消」（深灰焦点环）；带守护的确认按钮默认是灰的、点不动；手打框里按回车不会触发删除；Esc / 点遮罩 / ✕ 都是取消。
- **按误删代价分两档**：
  - **空文件夹（0 条素材包、0 条 Inbox 暂存）→ 勾选确认**：弹窗里多一行「我已知晓：只删这个分类，需要时可在「＋ 新建」重新建回来」，勾上后「删除空文件夹」按钮才由灰变黑。
  - **会动到素材包归属的（非空文件夹、删除标签）→ 手打确认**：和删除整条素材包 / 清空回收站同一套——必须在输入框里手打「删除」两个字，按钮才亮；只打一个字或别的字都还是灰的。按钮文案写清后果：「删除并移到未分类」/「删除标签」；提示里列明影响条数。
- **后悔药「撤销」**：删除后底部深色提示条右侧多一个白色「撤销」按钮（约 6.5 秒内有效）。
  - 删文件夹：点一下文件夹名恢复登记，当时被移到「未分类」的素材包 / Inbox 暂存回到该文件夹（之后已被手动挪走的保持现状，不强行拉回）。
  - 删标签：点一下标签加回当时被摘掉的那些素材包（已满 6 个标签的跳过并提示数量）。
  - 只有「撤销」按钮可点，提示条其余位置点击不会触发。
- **改动文件**：`src/store.js`（deleteFolder / deleteTag 额外返回受影响的 `lineIds` / `inboxIds`；新增 `restoreFolder` / `restoreTag`）、`src/main.js`（新 IPC `folder:restore` / `tag:restore`）、`src/preload.js`（同名方法暴露）、`src/renderer/index.html`（`#dlgMask` 增加 `#dlgCheckRow` 勾选行、`#dlgTypeRow` 手打行、取消按钮 `id="dlgCancel"`）、`src/renderer/app.js`（`toast(msg, { action, onClick, ms })` 支持撤销按钮；`openDialog` 支持 `guard: 'check' | 'type'`、按钮默认禁用、同步把焦点放到「取消」；`submitDialog` 与失败后按勾选 / 手打状态还原按钮；`openFolderDeleteDialog` / `openTagDeleteDialog` 接守卫与撤销）、`src/renderer/app.css`（v0.2.23 勾选行、提示条按钮样式）。
- **自检**：`tools/test-org.js` 扩到 65 项全过——新增 22 项：删除弹窗默认焦点在「取消」；未勾选 / 未打「删除」/ 只打「删」按钮灰且点不动；勾选 / 打对「删除」按钮亮起；手打框回车不触发删除；删除后提示条带「撤销」按钮、点了恢复文件夹 / 标签与素材包归属；空文件夹与标签删除分别命中勾选 / 手打两档；无控制台报错。截图：`preview/59-删除文件夹确认.png`（非空文件夹手打守卫）、`63-删除文件夹确认-手打删除后按钮亮起.png`、`64-删除空文件夹确认-勾选防误删.png`、`65-删除后提示条-撤销.png`。回归：其余 `tools/test-*` 与 `test-person-cats.mjs` 全部通过。
- **截图方式**：`tools/test-org.js` 的截图改走 CDP `Page.captureScreenshot` 从渲染进程直接取当前画面（后台窗口 `capturePage` 会拿到滞后帧）。

## v0.2.22 归属管理：文件夹可新建 / 重命名 / 删除，标签有规则可自动打 + 可改可删，素材包标题可改

> 解决三件事：左侧文件夹改不了名、归属文件夹下拉不能新建分类、标签不知道按什么规则来的。全部沿用黑白灰主题。

- **文件夹（分类）可新建**：侧栏「文件夹」标题右侧新增「＋ 新建」；「归属文件夹」下拉（快速捕获 + 编辑轮次两处）改为按库里已有分类动态生成，末尾固定一项「＋ 新建分类…」，点一下弹小输入框，建完自动选中。新建的空分类也会立刻出现在侧栏（计数 0）。
- **文件夹命名规则**：1–16 个字（建议 2–12 个）；必填、自动去首尾空格并合并连续空格；至少要有一个文字或数字（不能纯符号）；「未分类」是系统兜底名，不能新建、不能改名、不能删除；不允许重名（新建重名直接提示换名）。
- **重命名 / 删除文件夹**：侧栏文件夹悬停（或键盘聚焦）露出小铅笔 ✎ 和小叉 ✕，需点中才会出现。
  - 重命名只改名称：底下所有素材包 + 待处理 Inbox 暂存自动跟着变；提示词、轮次、图片、标签一概不动；正在按该文件夹筛选时筛选跟着新名字走。
  - 改成已存在的名字：第一次点「重命名」会提示“已存在同名文件夹”，按钮变「确认合并」，再点一次把两边素材包并到一起。
  - 删除文件夹：只删分类，里面的素材包和待处理暂存全部移到「未分类」，绝不删除素材包本身；删空文件夹目前库里就不再有它。
- **素材包标题 / 归属可改（编辑轮次弹窗新增「归属」区，放在最上方）**：可改素材包标题（必填，≤60 字）、归属文件夹（下拉同上，可在下拉里新建分类）、标签（胶囊 + 输入框回车添加 / 点 ✕ 移除）。
  - 只改归属不算改词：点「仅保存本轮修改 / 存为新轮次」时若提示词、参数、图片都没变，只保存标题 / 文件夹 / 标签，**不生成新轮次**，并提示“已保存归属信息…不生成新轮次”。
  - 同时改了归属和轮次内容：先保存归属，再按原逻辑存轮次 / 存新轮次。
- **标签规则（本地词库匹配，不联网、不调 AI）**：点击侧栏「标签」右侧「规则」可随时查看完整规则、词库和当前全部标签计数（数字是带该标签的素材包条数）。
  1. 新素材包（Inbox 转素材包）默认带「待整理」，同时按「标题 + 正向提示词」匹配词库自动加标签。
  2. 每类最多取 1 个，自动标签合计最多 3 个；按关键词在「标题 + 正向提示词」里出现的先后顺序取（越靠前越先变成标签）。
  3. 词库（v0.3.6 起 16 类，与关键词提取同一套）：主体 / 产品 / 功能 / 颜色 / 色调 / 风格 / 属性 / 人群 / 形容词 / 分类 / 用途 / 品牌 / 品类 / 氛围 / 情感 / 视觉符号，共 247 个标签、每个配一组关键词，命中任意一个即得该标签；左侧「标签 · 规则」弹窗可查看完整 16 类词库。
  4. 自动标签只在转成素材包那一刻打一次；之后以手动为准，手动删掉的自动标签不会再被加回。
  5. 手动标签：数量不限（v0.3.5 起取消最多 6 个），每个 1–8 个字（自动去掉开头的 # 和首尾空格），重复添加自动去重；**保存时与左侧标签索引区比对——已有同名标签只留一个（去重合并），没有的全部添加进左侧标签索引区**（v0.3.6 起索引区持久保存，0 条使用的标签也会保留，可手动改名 / 删除）。
- **重命名 / 删除标签**：侧栏标签悬停出现 ✎ / ✕。重命名作用于所有带该标签的素材包，改成已有标签名时同样二次确认合并（同一条里重复的自动去重）；删除标签只从所有素材包上摘掉并把标签移出左侧索引区，不影响素材包本身。v0.3.6 起 0 条素材包使用的索引区标签也可以直接改名 / 删除。
- **改动文件**：`src/store.js`（TAG_RULES 规则常量 + autoTagsFor；db.folders 登记表与老数据迁移；createFolder / renameFolder / deleteFolder / renameTag / deleteTag / updateLineMeta；promoteInbox 自动打标签；publicDB 带 folders）、`src/main.js`（新 IPC：line:meta / tag:rules / folder:* / tag:*；safeDB 补 folders）、`src/preload.js`（同名方法暴露）、`src/renderer/index.html`（侧栏「＋ 新建」「规则」、归属文件夹下拉清空由 JS 填充、编辑弹窗「归属」区块、通用小弹窗 #dlgMask、标签规则弹窗 #tagRuleMask）、`src/renderer/app.js`（侧栏文件夹 / 标签行渲染与悬停操作、通用输入 / 确认弹窗、标签规则弹窗、编辑弹窗归属读写与保存、两处归属文件夹下拉动态生成与「＋ 新建分类…」）、`src/renderer/app.css`（v0.2.22 归属管理样式，沿用黑白灰令牌）。
- **自检**：新增 `tools/test-org.js` 43 项全部通过（侧栏入口与操作按钮；新建文件夹 + 空 / 保留名 / 超 16 字 / 纯符号 / 重名五类校验；新分类出现在侧栏计数 0；编辑弹窗归属区标题 / 文件夹 / 标签保存且不生成新轮次、副标题与列表同步；标签 8 字上限 / 最多 6 个 / 去重 / 移除后落盘；标签规则弹窗含四类词库、当前标签计数；标签改名合并、删除作用于全部素材包；文件夹重命名带动素材包、改成已有名字二次确认合并、删除后素材包移到未分类；快速捕获下拉动态选项与「＋ 新建分类…」新建后自动选中；Inbox 转素材包自动打标签两条样例；重载后状态落盘；无控制台报错）。截图：`preview/57-归属编辑-标题文件夹标签.png`、`58-标签生成规则弹窗.png`、`59-删除文件夹确认.png`、`60-快速捕获-归属文件夹新建分类.png`、`61-主界面-侧栏文件夹操作与标签.png`、`62-编辑弹窗-归属区.png`。回归：其余 `tools/test-*` 与 `test-person-cats.mjs` 全部通过。

## v0.2.21 整体界面改为「简约黑白灰」风格（只改风格，不改功能）

> 参考 Brainwave 后台设计稿的「干净、克制、留白」气质，把整套界面从暖纸色 + 橙棕强调色改为**黑白灰 + 细描边 + 大留白**；功能、交互、数据、布局逻辑一律未动。先出静态预览 `preview/51-黑白灰风格预览.html` 由你确认配色与圆角后，再落到源码。成品截图：`preview/52-黑白灰主题-主界面.png`、`53-黑白灰主题-快速捕获.png`、`54-黑白灰主题-拆解台.png`、`55-黑白灰主题-轮次对比.png`、`56-黑白灰主题-回收站.png`。

- **色彩令牌**：页面底 `#F4F4F2`、面板 `#FFFFFF`、内嵌填充 `#F5F5F3`、分段底 `#EFEFED`、描边 `#E7E7E5` / `#F0F0EE`、主文字 `#111111`、次文字 `#3E3E40` / `#7A7A7D`、弱文字 `#A5A5A8`、反色深卡 `#141414`（右栏合并预览、toast、悬浮球核心、主按钮）。**唯一保留的彩色**是「已保存 / 运行中」的绿点 `#2F9E62`（`#EDF7F1` / `#23784C`），用于状态语义；其余全部灰阶。
- **圆角令牌** `--r1`~`--r14`（按预览确认的那一套，不改数值）：`24` 窗口外框 · `22` 弹窗 · `18` 卡片 / 大面板 · `14` 侧栏块 / 预览底 · `13` 主按钮 / 详情块 · `12` 输入框 / 文本块 / 封面 · `11` 中按钮 / 行项 / 补充格 · `10` 分段底 / 图标按钮 · `9` 普通按钮 / 品牌标 · `8` 分段内按钮 / 胶囊 · `7` 小按钮 / 标签 / 折叠 · `6` 微小标签 / kbd · `5` 极小徽标 · `999` 全圆 / 胶囊。变量定义在 `src/renderer/app.css` 与 `src/renderer/splitter/css/app.css` 的 `:root`，改圆角只需改这一处。
- **覆盖到哪些界面**：主界面（顶栏 / 侧栏 / 搜索与分段 / 素材卡 / Inbox / 右侧只读详情 / 调用条 / 编辑弹窗 / 变量区 / 差异汇总 / 灯箱 / 队列条 / 删除确认弹窗 / 回收站 / 对比弹窗 / toast）、内嵌「提示词拆解」拆解台（顶栏 / 三栏面板 / 左栏输入与选项 / 中栏片段行与子级 / 右栏深色合并预览与平台规则 / 弹窗）、悬浮球 `ball.html`、只读分享页 `share.html` 及分享窗口底色（`src/main.js` `openShareWindow` `backgroundColor` → `#F4F4F2`）。
- **实现方式**：原 CSS 的 hex / rgb 先按 HLS 明度统一灰度化（保留明度层次，低饱和灰阶原样保留），再在各样式文件末尾追加「v0.2.21 黑白灰主题」覆盖区块，用同一套 `:root` 令牌重定义面板 / 深卡 / 分段 / 弹窗等表面色；不改选择器结构与 JS 逻辑。`src/renderer/splitter/src/core/templates.js` 的 `accent/soft` 与 `text.js` 的颜色词表属于数据（颜色色块显示、颜色词识别），保持原样未动。
- **键盘焦点环**：主界面 / 拆解台 / 分享页统一为 `:focus-visible { outline: 2px solid rgba(17,17,17,.55); outline-offset: 2px }`，替换 Chromium 默认橙色焦点环（此前删除确认弹窗的「取消」按钮聚焦时会露橙边）。
- **改动文件**：`src/renderer/app.css`（灰度化 + `:root` 黑白灰令牌 + `--r1..--r14` + 末尾覆盖块 + 焦点环）、`src/renderer/index.html`（`.brand-mark` 图标改为白 / 浅灰）、`src/renderer/splitter/index.html`（品牌图标方块改为 `#141414`）、`src/renderer/splitter/css/app.css`（灰度化 + 末尾黑白灰主题覆盖块 + 焦点环）、`src/renderer/ball.html`（黑白灰光晕 / 能量环 / 核心渐变 / 角标）、`src/renderer/share.html`（灰度化 + 末尾覆盖块 + 焦点环）、`src/main.js`（分享窗口底色 1 处）。
- **自检**：本轮为纯样式改造，跑既有全部自检回归（`tools/test-*.js` + `test-person-cats.mjs`）确认功能与断言不受主题影响；另用临时脚本截取主界面 / 快速捕获 / 编辑弹窗 / 拆解台（空态与拆解后）/ Inbox / 轮次对比 / 删除确认弹窗 / 回收站 / 悬浮球逐张目检，并核对残留彩色 token 只剩绿色已保存点。临时脚本与测试数据已删除。

## v0.2.20 正 / 负向提示词框添加「折叠」按钮（四处：快速捕获 + 编辑轮次）

- **位置**：快速捕获弹窗（正向 `#capPos` / 负向 `#capNeg`）与编辑轮次弹窗（正向 `#edMPos` / 负向 `#edMNeg`）的标签行最右侧，各加一个「折叠」小按钮（编辑弹窗正向为「✂ 送去拆解 + 折叠」并排，互不遮挡）。
- **行为**：点「折叠」只收起该提示词文本框（显示「展开」高亮，`textarea` 隐藏），文字内容原样保留；标签、负向 / 正向另一个框、下方「变量」快捷条都保持不动，仍可点变量插入。再点「展开」恢复原高度（≥ 350px）、内容不变。
- **状态记忆**：本次会话内每个框的折叠 / 展开状态独立记住，取消关闭弹窗再打开（或存为新轮次后重开）仍保持上次状态；重启软件默认全部展开。
- **保存不受影响**：折叠状态下点「存为新轮次 / 仅保存本轮修改 / 存入 Inbox」，提示词按完整内容写盘（折叠只影响显示）。
- **改动文件**：`src/renderer/index.html`（四处标签行改为 `.fld-line`：折叠按钮 `.fold-btn[data-fold]`，字段加 `data-prompt-fld`；编辑正向按钮包 `.fld-ops`）、`src/renderer/app.css`（`.fold-btn`、`.fold-btn.is-collapsed`、`.fld.prompt-folded > textarea { display:none }`、`.fld-ops`）、`src/renderer/app.js`（`applyPromptFold / syncPromptFolds` + 全局点击委托切换折叠）。
- **自检**：新增 `tools/test-prompt-fold.js` 16 项全部通过（四处按钮存在且在标签行右侧贴近右缘、位于文本框上方；快速捕获正向折叠只隐藏文本框、值 / 变量条 / 标签 / 负向框保留，展开恢复 350px；负向折叠 / 展开同理；折叠状态会话内记住；编辑弹窗「送去拆解」保留且与折叠不重叠同排；编辑正负同时折叠后值完整；折叠状态下「存为新轮次」写盘正向词与输入完全一致；重开编辑弹窗仍折叠、展开恢复 350px；无控制台报错）。回归：`test-cap-extra` 18 项、`test-extra` 31 项、`test-splitter` 25 项、`test-detail` 14 项、`test-v0214` 12 项全部通过。截图：`preview/49-提示词框折叠-快速捕获正向折叠负向展开.png`、`preview/50-提示词框折叠-编辑弹窗正负均折叠.png`。

## v0.2.19 优化人物 / 模特提示词拆解：人物子级统一归为「五官表情 / 发型 / 服装 / 姿态」四类

> 拆解台（内嵌的「提示词拆解」）的人物主体子级原来的「五官 / 头发 / 配饰 / 上衣 / 裤子 / 裙装 / 鞋子 / 帽子 / 围巾 / 包 / 项链」11 个细分槽位，统一归纳为用户指定的四类；旧草稿、旧备份里的细分槽位自动按新分类显示与兼容，不会丢数据。

- **四类规则（`src/renderer/splitter/src/core/templates.js` + `parser.js`）**
  - **五官表情** `p.face`：表情、面容、笑容 / 微笑 / 浅笑 / 大笑、眼神 / 目光、眼睛 / 眼眸 / 瞳孔、眉毛 / 睫毛 / 鼻梁 / 嘴唇 / 红唇、妆容 / 淡妆 / 浓妆 / 素颜、雀斑 / 酒窝 / 梨涡 / 眼袋 / 下颌线 / 胡子等脸部与表情形容词。
  - **发型** `p.hair`：头发、长发 / 短发 / 卷发 / 直发 / 黑发 / 金发 / 棕发、刘海、马尾 / 辫子 / 丸子头 / 盘发 / 发髻、大波浪 / 公主切 / 黑长直 / 波波头 / 锁骨发 / 微卷 / 高颅顶 / 发色等头部与头发形容词（发饰 / 发卡 / 发带归服装，不再误判为发型）。
  - **服装** `p.outfit`：鞋子 / 高跟 / 靴 / 拖鞋 / 帆布鞋、上衣 / 衬衫 / 外套 / 开衫 / 卫衣 / 毛衣 / 西装 / 风衣 / 羽绒服、裤子 / 牛仔裤 / 短裤、裙子 / 连衣裙 / 长裙 / 短裙 / 半身裙、礼服 / 婚纱 / 旗袍 / 汉服、休闲装 / 时装 / 正装 / 职业装 / 内衣 / 睡衣 / 袜子、帽子 / 围巾 / 丝巾 / 眼镜 / 墨镜 / 项链 / 耳环 / 手链 / 手表 / 戒指 / 背包 / 包 / 行李箱等着装、服装与穿戴配饰。
  - **姿态** `p.pose`：手 / 手指 / 手势 / 手臂 / 双手、脚 / 双脚 / 赤脚 / 踮脚、坐 / 站 / 躺 / 靠 / 倚 / 趴 / 蹲 / 跪、走 / 跑 / 跳 / 侧身 / 转身 / 回眸 / 抬头 / 低头 / 回望、叉腰 / 抱臂 / 托腮 / 插兜 / 比耶 / 双手合十、身材 / 高挑 / 长腿 / 锁骨 / 马甲线、捧着 / 端着 / 拿着 / 举着 / 扶着 / 指着等动作姿态形容词。
  - **归类优先级**：同句同时出现多类词时按「发型 > 服装 > 姿态 > 五官表情」取分高者；表情 + 动作同时出现（如「微笑着看向镜头」「回眸一笑」）归 **姿态**，因为动作更具体；「长发披肩」归发型。
- **提取范围扩大**
  - 除原有「动词 + 单品」（穿着… / 戴着… / 留着…）和内联修饰（「一位穿着红色长裙的女孩」→ 主体「一位女孩」+ 服装「红色长裙）外，新增**独立短句整句归类**：`坐在窗边`、`双手托腮`、`侧身站立`、`一条腿微微弯曲`、`回眸`、`赤脚`、`一只手托着下巴` 等直接作为「姿态」子项；`面带微笑`、`眼神温柔`、`皮肤白皙`、`唇红齿白`、`五官精致` 等归「五官表情」；`长发及腰`、`黑色长直发`、`齐刘海`、`高马尾` 等归「发型」；`白色衬衫`、`休闲装`、`贝雷帽`、`丝巾`、`红色高跟鞋`、`手提包` 等归「服装」。
  - 内联修饰支持姿态动词（`坐在 / 站在 / 靠在 / 倚在 / 躺在 / 趴在 / 蹲在 / 跪在 / 手捧 / 手托 / 双手叉腰 / 双手托腮 / 双手插兜 / 张开双臂` 等）：「一位坐在窗边的女孩」→ 主体「一位女孩」+ 姿态「坐在窗边」。
  - 属性拆分：服装 / 发型仍自动拆「颜色 / 材质 / 款式（发型）/ 版型」；姿态与五官表情使用整段「姿态 / 描述」属性（五官仍保留 眼睛 / 妆容 / 表情 / 特征 细分属性），不会再出现「坐在窗边 → 款式」这类误标。
  - 防误抢：以背景 / 光线 / 镜头 / 风格 / 氛围 / 细节等开头的场景句不会被人物四类规则抢走（「背景是车站」「绿色的树林」「柔和的晨光」「胶片摄影风格」仍归原字段）；「车站」「包装」「面包」等词不会因单字「站 / 包」被误判。
- **旧草稿兼容**：`LEGACY_SLOT_ALIASES` 把旧槽位（`p.accessory / p.top / p.bottom / p.dress / p.shoes / p.hat / p.scarf / p.bag / p.necklace`）全部映射到 `p.outfit`；界面标签改为读取槽位当前名称，打开旧草稿时自动显示「服装」等新分类，槽位去重也按映射后的新分类计算。
- **改动文件**：`src/renderer/splitter/src/core/templates.js`（四类 `CHILD_SLOTS`、人物 `slotOrder`、旧槽位别名、关键词补充）、`src/renderer/splitter/src/core/parser.js`（四类词表与打分、`classifyPersonClause`、`classifyPersonItem` 重写、`extractPersonSimple`、`extractWearableAttrs` 适配、内联姿态动词、五官规则扩充）、`src/renderer/splitter/src/app.js`（子级标签与去重按新槽位显示）。
- **自检**：`tools/test-person-cats.mjs` 16 项全部通过（四类槽位名与顺序、旧槽位兼容、五官表情 6 词合并、发型 5 句与属性、服装 9 件与颜色/款式属性、姿态 7 句与属性、四类同句混排且编译内容词一个不少、原稿文档结构校验、发带 vs 短发区分、场景句不被抢、微笑+看向镜头归姿态）；`tools/test-person-ui.js` 真实界面 7 项全部通过（内嵌拆解台载入人物样例后出现 8 个子项标签：五官表情 1 / 发型 1 / 服装 4 / 姿态 2、四类槽位齐全无「未命中」、合并结果与原文一致、属性正确渲染、把发型颜色由「栗色」改为「乌黑」后合并结果实时变为「乌黑长卷发」且其它内容不动、无控制台报错）。回归：`tools/test-splitter.js` 25 项全部通过。截图：`preview/47-人物四类规则-拆解结果.png`、`preview/48-人物四类规则-改发型颜色回填.png`。

## v0.2.18 正 / 负向提示词框加高（高度不低于 350px）

- 快速捕获弹窗、编辑轮次弹窗里的「正向提示词」「负向提示词」输入框统一加高：`min-height: 350px`（仍可用右下角手动拖高），查看多行长提示词不再局促。
- 弹窗本身保持 `max-height: 92vh` 可滚动，加高后不影响「取消 / 存入 Inbox」等底部按钮操作；「补充」模块与「还没附图」提示的相对位置不变。
- **改动文件**：`src/renderer/app.css`（`#capPos, #capNeg, #edMPos, #edMNeg { min-height: 350px; }`）。
- **自检**：`tools/test-cap-extra.js` 扩到 18 项全部通过（新增：快速捕获正 / 负向提示词框渲染高度 ≥ 350px；编辑弹窗正 / 负向框渲染高度 ≥ 350px 且 `min-height` 为 350px；其余 16 项覆盖补充模块放置、暂存保存、转素材包与清理）。截图：`preview/46-快速捕获-提示词框加高350px.png`。

## v0.2.17 快速捕获弹窗加上「补充（文字补充 + 补充文件）」模块

- **位置**：在快速捕获弹窗里，「附图片池」及其下方的「还没附图：……」提示之后、「取消 / 存入 Inbox」按钮之前，新增与编辑弹窗同款的「补充」模块（文字补充多行输入 + 4 格补充文件，支持点格子选文件 / 拖入 / 更换 / ✕ 移除），不再只在编辑弹窗里才有。
- **保存与流转**：补充跟着这条暂存一起写入 `Inbox`（`data.json` 的 `inbox[].extraText / extraFiles`）；「编辑暂存」时自动回填、可修改后保存修改（仍是同一条）；点「转为素材包」后，补充成为新素材包 R1 的补充，右侧只读详情「补充」区直接可见。补充文件同样复制进库里 `files/` 文件夹，原处文件不动。
- **清理与边界**：丢弃暂存时，它带过、但不再被任何轮次/暂存引用的补充文件副本会立即清理；关闭捕获弹窗时也会做一次孤儿清理（仍被待处理暂存或轮次引用的文件不会误删）；`normalizeDB` 打开旧库时会把 `inbox` 的 `extraText / extraFiles` 清洗成合法值。
- **改动文件**：`src/renderer/index.html`（`#capExtra` / `#capMExtraText` / `#capExtraPool` / `#capExtraTip`）、`src/renderer/app.js`（补充文件池抽成 `extraSlotsHTML / extraTipHTML / renderExtraPool` + `bindExtraPool(el, which)` 共用；`openCapture / openCaptureEdit / capSave` 接入补充；关闭捕获也触发 `extraGc`）、`src/renderer/app.css`（`.cap-extra`）、`src/store.js`（`addInbox / updateInbox / promoteInbox / inboxRemove / normalizeDB / findExtraFile / cleanupOrphanFiles`）。
- **自检**：新增 `tools/test-cap-extra.js` 16 项全部通过（模块在「还没附图」提示下方且坐标顺序正确、4 格空槽、选文件复制入库、保存进 Inbox 带 `extraText/extraFiles`、编辑暂存回填、移除并更换文件后保存仍同一条、关闭清理被移除副本、转素材包后 R1 与详情只读区显示补充、丢弃暂存清理其副本、重载后数据仍在、无控制台报错）。回归：`test-extra.js` 31 项、`test-splitter.js` 25 项、`test-detail.js` 14 项、`test-v0214.js` 12 项、`test-pools.js` 26 项、`test-scale.js` 14 项全部通过；`test-edit / test-vars / test-cappool / test-trash / test-pool` 全部 `DONE`。截图：`preview/45-快速捕获-补充模块在还没附图下方.png`。

## v0.2.16 修复：在拆解台里点「快速捕获」没退回素材库

- **现象**：先进「提示词拆解」，再点左侧「快速捕获」（或按 `Ctrl+N`），捕获弹窗是弹出来了，但背后仍是拆解台界面，没有回到素材包列表。
- **原因**：`openCapture()` 只负责打开弹窗，没有退出 `state.view = 'splitter'`；另外快速捕获弹窗和编辑弹窗同层级、DOM 在前，编辑弹窗开着时按 `Ctrl+N` 会被编辑弹窗盖住。
- **修复**：打开快速捕获前先退出拆解台视图（退回进入拆解台之前的素材库视图，工具窗格隐藏，拆解台草稿仍保留在隐藏的页签里，下次进入还在）；如果编辑弹窗正开着（包括被拆解台临时藏起的），捕获期间先把它藏起，取消 / 保存关闭捕获后自动放回，未保存的改动仍在。
- **自检**：`tools/test-splitter.js` 扩到 25 项全部通过（新增：拆解台点快速捕获退回素材库且草稿保留、取消捕获留在素材库、送去拆解→快速捕获时编辑弹窗不叠上来、关捕获后未保存编辑内容还在）；回归 `test-edit / test-vars / test-cappool / test-pool` 全部 `DONE`，`test-pools` 26/26 通过。截图：`preview/44-修复-拆解台点快速捕获回到素材库.png`。

## v0.2.15 融合「提示词拆解」工具（左侧栏入口 + 同窗口内嵌 + 双向联动）

> 把独立的「提示词拆解」桌面工具融进 PromptVault：不改变原有素材包功能，旧版 `PromptSplitter-win32-x64` 独立目录原样保留作备份，日常只用融合版。

- **左侧栏最上方新增入口「提示词拆解 · 拆段编辑 · 合并回填」**
  - 点一下在同窗口切到拆解台（左侧栏始终保留，点任意素材库导航即可切回，不新开窗口）。
  - 拆解台是纯前端页面，源码（约 289 KB，`index.html / css / src` 共 12 个文件）已随主程序打包进 `src/renderer/splitter/`；不复制旧版 325 MB 的 Electron 目录，包体积基本不增。
  - 拆解台草稿存在本机（`localStorage`，键 `prompt-splitter.draft.v1`），切回素材库再进、或重载页面，草稿都在。
- **同窗口嵌入的安全做法**
  - 新增自定义协议 `pvsplitter://app/...`（标准、安全上下文），只按 **12 个文件白名单** 从 asar 内读文件返回；其它路径 / 越界路径 / 未知域名一律 404，不暴露本机目录。
  - 响应带独立 CSP（`script-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'` 等）与 `nosniff`、`no-store`；主界面 CSP 增加 `frame-src pvsplitter:` 才允许被 iframe 嵌入。拆解台无外链、无网络请求、无 Node 权限。
  - 双向通信只走 `postMessage`：父窗口校验 `source` 与 `origin` 都必须是内嵌拆解台；回填文本按纯字符串写入编辑框（不拼 HTML）。
- **双向联动**
  - **送去拆解**：右侧只读详情的「正向提示词」旁新增 `✂ 送去拆解`（取当前版本原文，含 `{{变量}}`）；编辑轮次弹窗里也有同款按钮（取尚未保存的编辑内容）。拆解台自动载入并拆成片段，改完片段右侧实时合并。
  - **回填到编辑框**：拆解台右上角新增「回填到编辑框」——只把合并后的正向词填入 PromptVault 编辑弹窗的「正向提示词」框并聚焦，**不自动保存、不写盘**（要点「存为新轮次」或「仅保存本轮修改」才生效）。
  - 从侧栏直接进拆解台时，如果编辑弹窗正开着，它会被临时隐藏并记住为回填目标：离开拆解台（不点回填）会自动放回弹窗，未保存改动仍在；从素材库点进去则没有回填目标，此时点回填自动退化为「复制到剪贴板」并给出提示，不会误填到别的素材包。
- **同步完成的代码审计与修复（功能、界面不变）**
  - `src/store.js`：图片池 `applyPools` 用严格相等避免 `null/undefined` 误判改动；`storeBuffer` 遇到已存在素材补缩略图成功后立即落盘且仍返回 `isNew:false`；`cleanExtraFiles` 对文件大小做有限正数校验；`addInbox / updateInbox / inboxRemove / promoteInbox` 补类型守卫与 `safeModel` 清洗（非法模型回退 `jimeng`）；`normalizeDB` 清洗旧 `inbox` 字段；回滚成员的 `seed` 走 `toSeed` 统一转为数字或 `null`。
  - `src/renderer/app.js`：「依次粘贴」队列加并发锁 `queueBusy` 并过滤空项（连点「下一条」不会重复复制 / 跳项）；退回窗口时清掉搜索 / 提示 / 收起 / 变量保存的全部挂起定时器；「存为新轮次」「仅保存本轮修改」失败时明确提示不再静默；轮次对比弹窗封面改取多成品图的第一张；离开拆解台恢复编辑弹窗时校验回填目标仍有效。
  - `src/main.js`：协议注册放在 `app.whenReady` 建窗之前；窗口导航守卫放行主界面文件与 `pvsplitter://app` 白名单。
- **自检**：新增 `tools/test-splitter.js` 20 项全部通过（入口在左侧栏最上方、详情 / 编辑弹窗「送去拆解」按钮、同窗口切换与侧栏保留、内嵌页加载、回填只填 `#edMPos` 不增加轮次、未保存内容随送去拆解带过去、离开自动恢复编辑弹窗、重进拆解台草稿保留、iframe 重载后草稿恢复、无编辑框回填退化为复制、回填后保存新轮次正常、`pvsplitter://app` 白名单 200 与越权 404、CSP 含 `script-src 'self'` 且无 `frame-ancestors`、全程无控制台报错）。回归：`test-v0214.js` 12 项、`test-scale.js` 14 项、`test-detail.js` 14 项、`test-extra.js` 31 项、`test-pools.js` 26 项全部通过；`test-edit / test-vars / test-cappool / test-trash / test-pool` 全部 `DONE` 无报错。截图：`preview/41-融合-拆解台已载入正向词.png`、`preview/42-融合-回填到编辑框未保存.png`、`preview/43-融合-切回素材库再进拆解台.png`。

## v0.2.14 分享与详情精简：导出只读 HTML / 变量填充折叠 / 去掉底部 ComfyUI 按钮

> 界面结构、数据结构与旧数据完全兼容；只是把底部按钮做得更实用、右侧面板更短。

- **导出只读 HTML（可发给别人）**
  - 底部「只读分享快照」改为 **「导出只读 HTML（锁定 Rn）」**：选保存位置后导出一个**单文件 `.html`**，标题、正负向词（变量已按填充值替换）、参数 / seed、补充、改动清单、成品图 / 编辑图 / 参考图全部包含在内，图片以 data URL 内嵌（最大宽度压到 1600px 再转 JPEG，控制体积），**不依赖原电脑、不引用任何本地路径或外链**，微信 / QQ / 邮件发给别人，对方双击用浏览器就能看，也能直接打印成 PDF。
  - 旧版 `promptvault://share/...` 链接只能在本人电脑弹出只读窗口，新版本不再生成；旧 `data.json` 里已有的 `shares` 快照仍保留、不影响读取与清理保护。
  - 导出时所有文字都做 HTML 转义，变量未填的保留 `{{变量}}` 样式；取消保存静默返回，写入失败会提示检查保存位置。
- **变量填充默认折叠**
  - 右侧「变量填充」默认收起成一行：`变量填充 已填 3/3  复制 / 导出时自动替换，改完自动保存 ▸`；点击标题展开 / 收起，本次运行期间记住展开状态（切版本、刷新详情不会自动收回）。
  - 输入时标题计数实时更新；未填的变量复制 / 导出时仍原样保留 `{{变量}}`，不影响使用。
- **底部去掉「ComfyUI 工作流」按钮**
  - 底部只保留「导出只读 HTML（锁定 Rn）」「导出素材包」两个按钮；需要 ComfyUI 时在「调用到」下拉框选 ComfyUI，调用区仍会出现「导出工作流」（复制 JSON 并保存到 `exports` 目录），功能没有丢。
- **自检**：新增 `tools/test-v0214.js` 12 项全部通过（变量填充默认折叠且显示已填计数、点开可填、切版本保持展开、输入计数实时更新并落盘；底部只剩两个按钮且调用区选 ComfyUI 时仍有导出工作流；保存对话框默认名与筛选；导出 HTML 单文件自包含：`data:image` 内嵌、无 `file://`、无外链、无脚本、变量已替换且 HTML 转义；浏览器内核加载导出文件后图片正常显示；取消保存返回 canceled）。回归：`test-scale.js`、`test-pools.js` 26 项、`test-detail.js` 14 项、`test-extra.js` 31 项全部通过；`test-edit / test-vars / test-cappool / test-trash / test-pool` 全部 `DONE` 无报错。截图：`preview/38-详情-变量折叠展开.png`、`preview/39-详情-变量折叠收起.png`、`preview/40-只读分享HTML-浏览器预览.png`。

## v0.2.13 大库优化：画廊分页 + 图片分桶目录（功能与界面不变，旧数据自动迁移）

> 针对「记录上万条 / 图片几万张」做的性能与目录整理；界面、操作、数据结构不变，旧 `data.json` 与旧图片文件夹启动时自动迁移。

- **画廊分页 + 懒加载（解决记录多时卡顿）**
  - 画廊每次只渲染 **60 张卡片**，滚到接近底部自动加载下一批，也可以点底部「加载更多（已显示 x / N）」，直到全部显示。
  - 封面图 / Inbox 缩略图 / 回收站封面加 `loading="lazy"`：屏幕外的图片不提前加载，占用更低。
  - 搜索、切文件夹 / 标签 / 排序后自动回到第一页；只是点选某张卡片时保留已加载页数与滚动位置。
  - 顶部总数仍显示全部条数（如 `130 条`），不会因分页少算。
- **变量保存不再搬运整份数据**
  - 变量输入防抖落盘时，主进程只回 `{ ok: true }`，不再把整库 `publicDB()` 回传给界面；上万条记录时在变量框里打字更跟手。
- **素材目录分桶（解决人打开文件夹乱）**
  - 新布局：`assets\images\<哈希前2位>\<编号><扩展名>` 放用户图（最多 256 个桶，每个桶几十张），`assets\seed` 单独放 6 张内置示例图，`assets\thumbs\<哈希前2位>\<编号>.jpg` 放缩略图。
  - 旧版平铺在 `assets`、`assets\thumbs` 的图片**启动时一次性自动迁移**到新目录，并把 `data.json` 里的 `file / thumb` 路径改写；之后启动不再移动。外部原处文件始终不动。
  - 新导入 / 剪贴板图片直接写入分桶目录；`另存大图`、`打开位置`、导出、分享快照、清理孤儿素材全部按新路径工作。
- **自检**：新增 `tools/test-scale.js` 14 项全部通过（旧平铺素材迁移到 `seed/`、`images/xx/`、`thumbs/xx/` 且旧文件清掉、旧根目录只剩 `images/seed/thumbs`、130 条记录首屏只画 60 张 + 滚动加载到 120 + 点按钮加载完 130、封面 `loading="lazy"`、搜索筛选与清空回到第一页、选中保留已加载页数、`pv.lineVars` 只回 `{ ok: true }` 且落盘、新导入图片进分桶目录）；回归：`test-pools.js` 26 项、`test-detail.js` 14 项、`test-extra.js` 31 项全部通过；`test-edit / test-vars / test-cappool / test-trash / test-pool` 全部 `DONE` 无报错。

## v0.2.12 全面代码审计：安全加固 / 稳定性修复 / 等价重构（功能与界面不变）

> 这一版不改任何界面与操作流程，只做「拆隐患、补边界、去冗余」，数据格式与旧数据完全兼容。

- **安全加固**
  - 三个页面（主界面 / 悬浮球 / 只读快照）加上 `Content-Security-Policy`：脚本只允许本地同目录文件、禁止内嵌对象与表单外发；悬浮球原来的内联脚本抽成 `src/renderer/ball.js`。
  - 主进程拦截页面跳转：只允许留在 `src/renderer/` 本地页面（`isAppFileUrl` 白名单），外部链接 / 重定向一律拦下，防止误点链接把界面带到网页。
  - 变量名禁止 `__proto__ / constructor / prototype` 等原型链保留字（`isSafeKey / hasOwn`），模板渲染只读对象自身属性；模型名、工具名、分享 token、导出 / 剪贴板参数都做类型与白名单校验。
  - 图片导入上限 80 MB（`MAX_ASSET_BYTES`），导入前检查文件真实存在且大小合法；多选图片按图片池剩余格数限制（`limit`），超出的文件不复制进库、不留孤儿素材。
- **稳定性与并发**
  - 编辑弹窗「存为新轮次 / 仅保存本轮修改 / 回滚 / 设为定稿」加互斥锁（`editBusy`），快速捕获「存入 Inbox」加 `capBusy`：连点只生效一次，不再生成重复轮次或重复 Inbox。
  - 变量输入改为「先记快照再落盘」：`pendingVars` 保存未落盘输入，`setDB` 写回数据前自动合并，关窗前强制刷盘；保存失败会自动重试并提示。快速操作（存轮次、定稿、切版本）不会再把刚填的变量冲掉。
  - 回滚到已是最新一版时直接提示「不需要回滚」，不再误报生成新轮次；「与上一轮对比」在首轮 / 无对比记录时禁用并给明确提示。
  - `normalizeDB` 重写为容错清洗：丢弃损坏记录、补齐槽位 / 回收站 / 分享快照字段；`init` 遇到损坏的 `data.json` 先备份为 `data.json.corrupt-<时间>` 再自愈，不再直接启动失败。
  - 素材清理会扫描只读分享快照引用的图片（快照新增 `assetIds` 记录），分享过的图片不会被当成孤儿删掉；磁盘原处文件始终不动。
  - 悬浮球拖拽定时器在窗口关闭 / 退出时清理；图片悬停预览、导出取消（`canceled`）、打开数据目录等边界情况都有明确兜底。
- **BUG 修复**
  - 模板变量 `{{constructor}}` 等会命中 `Object.prototype` 被替换成乱码 → 改为只认自身属性，未定义的变量原样保留。
  - `seed 0` 被当成「没填」丢失 → 统一用 `!= null` 判断；编辑弹窗清空 seed 可正确存为 `null`。
  - 参数串采样器含空格（如 `DPM++ 2M Karras`）解析被截断 → 修正正则。
  - 超长文本（两段几千字）生成改动清单时 LCS 表格占满内存 → 超阈值直接显示整段替换（`diff.js`）。
  - 图片池「选文件」不限制数量、连点保存生成重复轮次、粘贴已满的池仍把图片复制进库 → 一并修复。
  - `app.js` 所有写回数据的位置统一走 `setDB()`（自动合并待保存变量），删掉未使用的 `SLOT_LABEL / capPoolArr / capPoolEl` 等死代码；只读分享页所有快照图片地址做转义。
- 自检：`tools/test-pools.js` 26 项、`tools/test-detail.js` 14 项、`tools/test-extra.js` 31 项全部通过；`test-edit.js`、`test-vars.js`、`test-cappool.js`、`test-trash.js`、`test-pool.js` 回归通过（`DONE` 无报错）；`node --check` 全部源码语法通过。

## v0.2.11 补充模块（文字 + 文件）与右侧详情预览操作

- **编辑弹窗新增「补充」**（在「改动清单」下、「备注」上）：
  - **文字补充**：多行文字框，每个版本独立保存一份。
  - **补充文件**：4 个格子；点空格子选文件，或把文件从资源管理器拖进格子；任意格式，单个 ≤ 50 MB，最多 4 个。
  - 文件会**复制一份进库里**（`%APPDATA%\PromptVault 提示词库\files`，原处文件不动）；重名自动加序号（如 `notes (2).txt`），超大小 / 超数量会提示跳过原因。
  - 已填格子显示格式角标 + 文件名（过长省略，悬停看全名与大小）；悬停点右上角 `✕` 移除，点格子可换一个文件。
  - 点「存为新轮次」或「仅保存本轮修改」时跟着这一轮一起保存；回滚生成的新轮次也带走原轮的补充；**改动清单仍只比对提示词 / 参数**，不把补充算成改动；复制整包 / 导出素材包不自动拼补充内容。
  - 关闭弹窗时清理这次取消 / 移除 / 更换后留在 `files` 里不再被引用的副本；启动与清空回收站时也会顺手清理。
- **右侧只读详情再调整**：
  - 预览区右上角新增三个按钮（针对当前页签正在看的那张图；没图时置灰）：**预览大图**（浮层大图，点空白 / `✕` / Esc 关闭）、**另存大图**（另存到电脑任意位置，库里原图不动）、**打开位置**（打开资源管理器并定位库里这张图）。
  - 「参数 / seed」下面新增只读 **「补充」** 模块：文字补充只读展示；补充文件列出文件名与大小，**点文件名用系统默认程序打开**；没有内容时显示「这一轮没有文字补充」/「没有补充文件」。
  - **调用区从最底挪到「补充」下面、「对比 / 回滚 / 定稿」上面**：最终顺序 顶部卡片 → 预览区（页签 + 三按钮 + 大图 + 小图条）→ 版本按钮 → 正向提示词 → 负向提示词 → 参数 / seed → 补充 → 调用区 → 对比 / 回滚 / 定稿 → 改动清单 → 变量填充 → 这轮改动有效吗 → 分享 / 导出。
- 数据与接口：`store.js` 轮次新增 `extraText / extraFiles`（`normalizeDB` 兼容旧数据、回收站恢复补齐）；新增 `importExtraFiles / findExtraFile / cleanupOrphanFiles`；`addRound / updateRound / rollbackRound` 全程带上补充；主进程新增 `extra:pick / extra:import / extra:open / extra:gc / asset:saveAs / asset:reveal` 并透传预加载（用 `webUtils.getPathForFile` 解析拖入文件路径）。
- 自检：`tools/test-extra.js`（新增，31 项全部通过：详情新顺序 + 三按钮 + 空补充占位、弹窗补充模块顺序与 4 空槽、选文件复制入 `files` 且原处不动 / 重名加序号 / 超 50 MB 跳过、满 4 个限制与跳过提示、移除与更换、存新轮次写盘且改动清单忽略补充、仅保存本轮原地更新且 diff 不变 / 各版本独立、回滚携带补充、只读补充展示与点文件名打开、预览大图浮层与 Esc、另存大图、打开位置、无图置灰、取消弹窗清理未引用副本、拖入导入 IPC 与 GC、复制整包不拼补充）；回归：`test-detail.js` 14 项、`test-pools.js` 26 项、`test-cappool.js`、`test-vars.js`、`test-edit.js`、`test-trash.js` 全部通过。截图：`preview/34-右侧详情-补充与预览按钮.png`、`preview/35-编辑弹窗-补充模块.png`、`preview/36-预览大图浮层.png`、`preview/37-右侧详情-只读补充与调用区.png`。

## v0.2.10 右侧只读详情新结构（预览 + 只读提示词/参数 + 底部调用区）

> v0.2.11 起：预览区右上角新增「预览大图 / 另存大图 / 打开位置」，参数下新增只读「补充」，调用区挪到补充下面（版本操作上面）；以下为当时说明。

- **整栏自上而下**：顶部卡片（标题/备注/编辑按钮）→ **预览区**（「最终图 / 编辑图」页签 + 大图，多张成品图时有小图条切换）→ **版本按钮 R1/R2/R3…** → **正向提示词（只读 + 复制）** → **负向提示词（只读 + 复制）** → **参数 / seed（只读，参数带复制）** → 「与上一轮对比 / 回滚到此版 / 设为定稿」→ 改动清单 → 变量填充 → 「这轮改动有效吗」→ 只读分享 / 导出 / ComfyUI → **调用区（保留，放在最底）**。
- **预览区**：默认看「最终图」（这一轮的成品图，第 1 张为主图）；这一轮有多张成品图时，大图下方出现小图条，点哪张大图换哪张，右侧标注「成品图 x / N」；切「编辑图」看这一轮的编辑图，没图时显示虚线占位「这一轮还没有成品图 / 编辑图 · 点右上角编辑去补图」。切换版本后小图索引回到第 1 张，页签保持不变。
- **只读展示 + 复制**：正向词、负向词、参数、seed 都变成只读文字块（不再有输入框 / 变量按钮条），改词改参数统一点右上角「✎ 编辑 R{n}」进弹窗；正向词与负向词右上角各有「复制」按钮，复制时按「变量填充」里已填值替换 `{{变量}}`（没填的保留原样）；参数右上角也有「复制」，只复制参数串、不含 seed；空内容会提示没有可复制的。
- **调用区保留在最底**：调用到工具、复制整包、依次粘贴、复制正/负词/参数、提示文字都在，仍在整栏最底部，工具切换照常生效。
- 渲染层：`state.detailTab / detailOutIdx` 记录预览页签与选中的成品图；`detailHTML()` 重排并新增预览区与 `d-ro` 只读块；`pick-round / d-tab / d-out` 委托；`copy-pos / copy-neg / copy-params` 遇到空内容给出提示；切换线条目、版本、回滚、存为新轮次时小图索引归零。
- 自检：`tools/test-detail.js`（新增，14 项全部通过：整栏顺序与调用区最底、默认最终图页签、只读无 textarea 仅变量输入、复制正/负词按填充替换、参数只复制参数串、多成品图小图条切换、编辑图页签显示编辑图、切 R1 整栏联动且无编辑图显示占位、最终图显示 R1 成品图、R1 对比禁用/回滚定稿可用、调用区复制整包按 R1 内容）；`test-pools.js` 26 项、`test-cappool.js`、`test-vars.js`、`test-edit.js`、`test-trash.js` 回归通过。截图：`preview/30-右侧详情-最终图.png`、`preview/31-右侧详情-成品图小图切换.png`、`preview/32-右侧详情-编辑图.png`、`preview/33-右侧详情-R1与底部调用区.png`。

## v0.2.9 编辑轮次弹窗（统一完整编辑入口）

> v0.2.10 起右侧只读详情重排为「预览 + 只读提示词/参数 + 底部调用区」，以下为当时说明。

- **右侧详情改为只读**：去掉右侧内嵌文字编辑区与顶部 5 格小缩略图，只展示当前轮的图、提示词、参数、调用区、版本操作、改动清单、变量填充与「这轮有效吗」。右上角新增 **「✎ 编辑 R{n}」** 按钮；素材包卡片上的「编」也打开同一个弹窗，编辑入口统一。
- **完整编辑弹窗**（自上而下）：成品图池（8 格，可加候选/移除/粘贴/预览）→ 版本按钮 R1/R2… → 附图片池（8 格，第 1 张编辑图、第 2 张起参考图）→ 正向提示词 + 变量快捷条 → 负向提示词 + 变量快捷条 → 参数 / seed → 调用区 → （R2 起）对比 / 回滚 / 设为定稿 + 改动清单 → 备注 → 底部固定「取消 / 仅保存本轮修改 / 存为新轮次（自动对比）」。
- **调用区在弹窗内真实可用**：选工具、复制整包、依次粘贴队列、复制正向词 / 负向词 / 参数，都按**弹窗当前未保存的编辑内容**（并合并主线已填变量）生成，不必先保存。
- **版本切换**：弹窗内点 R1/R2…，整块素材连同图片池、文字、调用区一起换成该版本；右侧背景详情也同步选中该版本并滚动到对应位置；未保存的改动会直接放弃并 toast 提示「未保存的改动已放弃」。**R1 隐藏**对比 / 回滚 / 定稿与改动清单，只显示「R1 是首版，没有上一轮可对比」；R2 及以后显示与上一版的对比摘要与改动清单按钮。
- **存为新轮次**：文本与图片池一次写入（`round:add` 的 `pools`），自动跟当前版对比，随后弹窗切到新轮次；**仅保存本轮修改**：原地更新文本、参数、seed、备注与图片池（`round:update` 的 `pools`），不新增记录。
- **旧图片池小弹窗废弃**：v0.2.8 的点缩略图小窗已移除，统一从编辑弹窗里改图片池。
- 数据层：`store.applyPools` 抽出复用；`addRound / updateRound` 支持 `pools` 字段一次写盘；新增 `roundWithOverride`，`pkg:build / pkg:queue`（`pv.pkgBuild / pv.pkgQueue`）支持第三参 `override` 按未保存内容拼包。
- 自检：`tools/test-pools.js`（重写为 v0.2.9 综合自检：详情只读无编辑区/无缩略图槽、卡片「编」与「✎ 编辑」入口、弹窗顺序与回填、R1 隐藏版本操作/改动清单、R2+ 显示对比并同步背景详情、弹窗内加图、存为新轮次 / 仅保存本轮修改写盘、未保存切版本提示并重置、调用区按未保存内容复制与依次粘贴、弹窗内定稿与回滚、旧小窗与提示残留已清除、快速捕获模式不受影响）26 项全通过；`test-cappool.js`、`test-vars.js`、`test-edit.js`、`test-trash.js` 回归通过。截图：`preview/25-编辑弹窗-R1无对比.png`、`preview/26-编辑弹窗-R2与对比.png`、`preview/27-编辑弹窗-存为新轮次.png`、`preview/28-编辑弹窗-打开状态.png`、`preview/29-详情只读.png`。

## v0.2.8 图片池编辑入口（点缩略图改参考图 / 编辑图 / 成品图）

> v0.2.9 起该图片池小弹窗已废弃，图片池统一在「编辑轮次弹窗」里修改，以下为历史说明。

- **详情右上角三张图都能点**：点参考图、编辑图、成品图的缩略图，会弹出「编辑图片池 · R{n}」窗口（复用快速捕获弹窗，但只显示**成品图池**和**附图片池**，文字 / 参数 / 文件夹都隐藏，避免误以为改了提示词）。
- **窗口里怎么改**：点空格选文件（可多选）、点「剪贴板」贴图、`Ctrl+V` 也能贴到当前目标池、右上角 `✕` 移除，悬停放大预览；附图片池第 1 格是编辑图、第 2 格起是参考图，成品图池第 1 格是主成品图。
- **保存后立即写回当前轮次**：只更新 `slots`（`outputs/output`、`product`、`refs/ref`），提示词、参数、diff、收藏等都不受影响；点「取消」不保存。原来槽位右上角的「换 / 贴 / ＋」快捷按钮和拖出图片仍然保留。
- 数据层：新增 `store.setRoundPools(roundId, { outputIds, poolIds })`（去重、校验素材存在、按上限截断、内容无变化不写盘）；新增 IPC `round:setPools` 与 `pv.roundSetPools`。
- 自检：`tools/test-pools.js`（点成品图槽弹出图片池窗口、文字字段隐藏、附图片池加 2 张 / 成品图池加 1 张、保存后 slots 与磁盘一致、点编辑图槽聚焦附图片池并让原第 1 张参考图顶替编辑图、点参考图槽后取消不改数据、空槽仍走原选图逻辑、新建捕获模式复位）通过；`test-cappool.js`、`test-vars.js`、`test-edit.js`、`test-trash.js` 回归通过。截图：`preview/23-图片池编辑弹窗.png`、`preview/24-图片池保存后详情.png`。

## v0.2.7 删除素材包与防误删（回收站）

- **素材包卡片右上角新增红色「删」按钮**（在「编」和 ★ 旁边）：点击删除**整条素材包**（主线 + 全部轮次 + 变量 + 收藏 + 关联分享快照），不是只删当前轮。
- **删除前必须输入「删除」两个字**才会点亮确认按钮；弹窗默认焦点在「取消」，Esc / 点空白处都算取消，从源头挡住手滑。弹窗会写清楚要删的标题、轮数、文件夹。
- **回收站**：侧边栏新增「回收站」入口（带计数）。删除后整条移入回收站，可点「恢复」原样回到列表；也可以「彻底删除」或「清空回收站」（同样要输入「删除」确认）。回收站条目保留 30 天，超期在启动时自动彻底清理。
- **库内图片处理**：移入回收站时图片副本先跟着保留（保证能完整恢复）；「彻底删除 / 清空回收站」时才清理**库里**不再被任何项目引用的素材副本（`assets` 原图 + `thumbs` 缩略图，仍被别处用到的会保留）。用户电脑里导入前的**原处文件从头到尾不会被动**。
- 数据层：`trashLine / trashRestore / trashPurge / trashEmpty / trashExpire / cleanupOrphanAssets`（`data.json` 新增 `trash` 字段，兼容旧数据自动补齐）；新增 IPC `line:delete`、`trash:restore`、`trash:purge`、`trash:empty` 与对应 `pv.*` 桥接。
- 自检：`tools/test-trash.js`（「删」按钮 → 弹窗默认禁用/焦点在取消 → 只输「删」不亮、输「删除」才亮、Esc 取消不删 → 删除后整条进回收站且卡片消失 → 重载持久化 → 回收站视图有封面与恢复/彻底删除 → 恢复后轮次/封面/选中都回来 → 再删后彻底删除但需输入确认 → 库内图片副本被清理、其他与种子原处文件仍在 → 删两条后清空回收站也需确认 → 磁盘校验）通过；`test-cappool.js`、`test-vars.js`、`test-edit.js` 回归通过。截图：`preview/19-删除确认弹窗.png`、`20-回收站视图.png`、`21-恢复后回到列表.png`、`22-彻底删除后回收站.png`。

## v0.2.6 编辑入口

- **Inbox 暂存卡片新增「编辑」按钮**：打开同一个快速捕获弹窗并回填该条暂存（标题、正向/负向词、成品图池、附图片池、出图工具、文件夹），弹窗标题变为「编辑暂存」、保存按钮变为「保存修改」；保存走 `inbox:update` 原地更新同一条记录（不新增、不改 id / 创建时间），图片池照样支持选图 / 剪贴板 / 变量按钮 / 移除；关掉再点「快速捕获」自动回到新建状态。
- **素材包卡片右上角新增「编」按钮**（橙色圆钮，在 ★ 旁边）：点击直接选中该素材包并把右侧滚动到「编辑 R{n}」编辑区、焦点落在正向词框；没有轮次的卡片会提示先去 Inbox 转为素材包。
- 数据层：`store.updateInbox(id, patch)`（校验未处理、正文非空、图片池按上限 8 与素材库存在性过滤、写盘原子落盘）；新增 IPC `inbox:update` 与 `pv.inboxUpdate`。
- 自检：`tools/test-edit.js`（新建捕获 → Inbox 编辑按钮 → 回填校验 → 改标题 / 用变量按钮替换 `{}` 为 `{{编辑图}}` / 换文件夹 / 移除参考图 → 保存后仍是同一条且落盘更新 → 再次打开新建不残留编辑态 → 转素材包 → 卡片「编」→ 焦点进编辑区 → 改词存新轮次后再次进入）通过；`test-cappool.js` / `test-vars.js` 回归通过。

## v0.2.5 提示词框常用变量快捷按钮

- 「正向提示词」输入框（快速捕获弹窗 + 详情编辑区，详情负向词也有）下方新增一排常用变量按钮：**编辑图、参考图、图1 ～ 图8**（`{{编辑图}}` `{{参考图}}` `{{图1}}`…`{{图8}}`，与现有 `{{变量}}` 语法一致）。
- 用法：**在提示词框里选中要替换的词 → 点变量按钮 → 选中的字被替换成 `{{变量}}`**；没选中时在光标处插入；提示词框未聚焦且无选区时追加到末尾。按下按钮不会丢焦点/选区，替换后自动触发输入事件。
- 存入 Inbox → 转为素材包后，提示词里出现的变量（`{{编辑图}}` 等）会自动登记到主线「变量填充」面板，可继续填值；复制 / 导出时按填好的值替换。
- 「仅保存本轮修改」时新增的变量也会同步登记到主线变量（之前只有「存为新轮次」/ Inbox 转正才登记）。
- 自检：`tools/test-vars.js`（选词替换、选中 `{}` 替换、光标插入、存 Inbox、转素材包后变量面板、详情编辑器替换 + 保存登记、变量填充生效）通过；`tools/test-cappool.js` 回归通过。

## v0.2.4 性能与稳定性优化（功能不变）

- **渲染层索引缓存**：素材 / 主线 / 轮次 / 轮次分组 / 搜索文本 全部懒建 Map，按 DB 引用自动失效；`id` 查找由 O(n) 遍历降为 O(1)，轮次分组与搜索文本每条只算一次。
- **搜索与变量防抖**：搜索框输入 120ms 防抖（清空立即刷新）；语义搜索同义词每次查询只展开一次；变量输入按主线独立防抖 420ms，不再逐键写盘 / 整页重绘。
- **减少无效写盘**：轮次 / 槽位 / 收藏 / 定稿 无实际变化时不写 `data.json`；变量、批量导入素材合并为一次落盘。
- **原子写加固**：`writeFileAtomic` 写入 `.tmp` 后重命名（最多 3 次重试，失败降级直写）；损坏的 `data.json` 自动备份为 `data.json.corrupt-<时间戳>` 并用种子数据自愈；素材入库异常统一收口为容错结果。
- **主进程加固**：所有 IPC 统一 try/catch 兜底，单次失败不再拖垮窗口；修复悬浮球拖拽 `setInterval` 缺间隔导致的空转与拖拽静止时的无效 `setPosition`；窗口显示 / 隐藏防卡死兜底；托盘图标改用静态资源不再截屏。
- **安全加固**：新增 `share-preload.js`，只读分享页仅暴露 `shareGet / copy` 两个最小接口；禁止页面打开新窗口、禁止跳转到非本地页面、禁止 webview 注入；渲染层删除未使用的 IPC 通道。
- **BUG 修复**：封面素材缺失时渲染崩溃；主线无轮次时崩溃；`saveNewRound` 忽略 seed / model 变更导致无法保存；变量防抖丢最后一次输入；隐藏动画定时器竞态；导出 / 模板遇到未知工具名报错；分享快照缺 `images` 字段崩溃。
- **自检**：`tools/test-cappool.js` 全链路回归通过（8 格图片池、快速捕获、Inbox 转正、持久化、分享、导出）。

## v0.2 本轮做了什么

| 能力 | 状态 | 说明 |
|---|---|---|
| 本地 JSON 持久化 | 已落盘 | 每次写操作（捕获、存轮次、回滚、改槽位、变量、收藏、分享）立即原子写入 `data.json`，重启 / 刷新后仍在 |
| Inbox 快速捕获 | 已落盘 | 标题、成品图池（最多 8 张）、正 / 负向词、出图工具、归属文件夹、附图片池（编辑图 + 参考图，最多 8 张），可 **选文件** 或 **从剪贴板取图**；入库即写入，Inbox 里的每一条都能「转为素材包」成一条主线的 R1 |
| 轮次（素材包）与自动继承 | 已实现 | 主线 → 多个轮次；新建轮次默认继承上一轮的参考图 / 编辑图 / 成品图槽位，只改要改的 |
| 轮次对比 + 改动清单 | 已实现 | 保存即与上一轮自动比对：片段级 diff（中英文标点切片段），结果分为 **新增 ＋ / 删除 － / 调整 ～**，并逐条标注优化方向 |
| 优化方向分类 | 规则词库 | 8 个维度：主体、材质、光线、色彩、构图、背景、风格、规避项（负向）；参数变化（ar / steps / cfg / sampler / seed / stylize）单列为「参数」 |
| 版本回滚 | 已落盘 | 选中历史轮次点「回滚到此版」→ 复制其词与素材生成新轮次（标注「回滚自 R{n}」），历史不丢 |
| 定稿 / 有效·无效 | 已落盘 | 每轮可设「定稿」、可标「改动有效 ↑ / 无效 ↓」，轮次标签上有角标 |
| 多工具调用 | 已实现 | 豆包、GPT/CODEX、即梦、LIBLIB、ComfyUI、SD、MJ 七种一键「复制整包」；「依次粘贴」把正 / 负 / 参数拆成队列连续粘 |
| 素材槽 | 已实现 | 5 格：正面词、反面词、参考图（可多张，角标 ×N）、编辑图、成品图（可多张候选，角标 ×N）；参考图 / 成品图都支持「换」整体替换、「贴」追加剪贴板图、「＋」多选追加；图片槽可拖出到网页 / PS / ComfyUI（`startDrag`） |
| 导出只读 HTML | 已实现（单文件） | 底部「导出只读 HTML（锁定 Rn）」把当前轮冻结成单文件 HTML（图片内嵌、变量已替换、无外链无脚本），发给别人用浏览器直接打开；旧版 `shares` 快照数据仍保留可读 |
| 导出素材包 | 已实现 | 选文件夹 → 生成 `PV_{标题}/R{n}/`（prompt.txt、negative.txt、params.txt、调用包.txt、meta.json、`output` / `output-2`…成品图、`product` 编辑图、`ref` / `ref-2`…参考图）+ `line.json` 全量备份 |
| ComfyUI 工作流 | 已实现（模板） | 导出最小文生图工作流 JSON（写入正向词、负向词、宽高、seed、步数、CFG、采样器），自动复制到剪贴板；**模型节点是默认 SD1.5 文件名，第一次用请换成你自己的 Checkpoint** |
| 变量填充 `{{产品}}` | 已实现 | 右侧默认折叠成一行（显示已填 x/N），点开填写；复制 / 导出 / 分享时按主线变量自动替换，输入后自动保存 |
| 快速捕获 · 成品图池 + 附图片池（v0.2.3） | 已实现 | 弹窗两个 8 格图片池：**正向提示词上方 = 成品图池**（第 1 张为主成品图，其余为候选）；**下方 = 附图片池**（第 1 张编辑图，第 2–8 张参考图，产品图也算参考图）。每池头部都有「选文件（可多选）」「剪贴板」；点空格也能选；右上角 `✕` 移除；悬停放大预览；重复自动跳过。`Ctrl+V` 贴图进「粘贴目标池」（头部有 `Ctrl+V 贴这里` 标记，点哪个池就切到哪个池，开窗默认成品图池；焦点在文字框里时纯文字照常粘贴，剪贴板是图片才会进池）。Inbox 列表显示「已附图片：成品图 N 张 · 编辑图 1 张 + 参考图 M 张」+ 缩略图条（成品图在前，主图橙框）；转素材包后：成品图池 → 成品图槽（`slots.outputs[]`，首张为 `slots.output`），编辑图 → 编辑图槽，其余 → 参考图槽（`slots.refs[]`）；详情、导出、分享快照、继承、回滚全部同步多张成品图 |
