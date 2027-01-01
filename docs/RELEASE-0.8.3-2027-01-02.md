# v0.8.3 交付记录：收口报告 P0–P2，补上主动检查更新与发布就绪校验

> 对应本轮任务：逐项完成参考图中的 P0–P2，以及旧报告里此前跳过／未做满的工程项。本次仍保持本地优先、Windows x64 免安装、数据格式不变；**不把需要付费主体或可信证书的步骤伪造成已完成**。

## 1. 结论

不依赖付费证书的工程路线已落地：依赖审计零告警、真实 Electron E2E 全量与夜间入口、行/语句 ≥85% 与分支 ≥70% 门禁、ESM 模块化和类型检查、体积目标、性能基准、事件驱动去 flaky，以及 v0.8.3 的主动只读更新提示、签名就绪检查和真实退出回归。最终发布物仍是**未签名**的目录版 ZIP；手动检查更新不是自动更新器，不能消除 SmartScreen 首次提示。

## 2. 对照报告逐项验收

| 项 | 要求 | 交付证据与当前状态 |
| --- | --- | --- |
| P0 安全与合规 | 消除 rapidocr-node 依赖告警、补回归 | `rapidocr-node@0.3.4` 保留，使用已记录的 `overrides: fastify 5.12.10 / zod 4.6.7` 传递依赖修复；生产依赖审计 0 告警；`test-audit.js` 15/15。逐项记录见 CHANGELOG v0.7.2 工程优化批。 |
| P0 测试与质量保障 | 夜间/手动 Electron E2E、覆盖率 | `.github/workflows/e2e-nightly.yml` 有 `schedule` 与 `workflow_dispatch`，上传覆盖率；`run-e2e-coverage.js` 收集主进程及渲染进程 V8 数据，输出 HTML/lcov/summary。v0.8.3 把 PR 与夜间分支门槛均提升至 **70%**。 |
| P1 工程架构 | app/store 原生 ESM 拆分、JSDoc 渐进类型 | `src/renderer/app.js` 是 47 行 ESM 入口，业务分到 `src/renderer/app/` 九模块；`src/store.js` 是 27 行兼容门面，实现分到 `src/store/`。全部模块走 `checkJs`，`tsc --noEmit` 0 error，不依赖打包器。 |
| P1 性能体积分发 | 去掉不需要的 ONNX/平台包、OCR 量化或按需下载、目标 zip <300 MB | OCR 模型、原生 Windows x64 库与许可随包内置，按需加载引擎；平台/非运行必需文件不进入精简包。最终 v0.8.3 ZIP 大小与哈希见第 4 节（字节/约 MiB），实测小于 300 MB；离线核心不下载模型。 |
| P2 稳定性测试质量 | 启动/内存/大数据基准进入手动清单、去 flaky | `bench-startup.js`、`bench-large-data.js`、`bench-compare.mjs` 与 `MANUAL-TEST-CHECKLIST.md` 保留；常规基线及 500 包/1000 图大数据基线在 `docs/benchmarks/`。已有官方全量与压力回归归档；v0.8.3 修复提前退出分支并加真实 Electron 回归。 |
| 先前跳过项 1 | 未主动版本提示、工程改动未形成新 release | v0.8.3 在紧凑脚注提供显式「检查更新」，已把工程改动版本化并生成可校验的 0.8.3 ZIP；打包、哈希、解压实机核验见第 4 节，远端提交/CI 状态只按实际回执记录。 |
| 先前跳过项 2 | EXE 无签名、首次运行 SmartScreen | **仍未完成真实签名**：本机没有受信代码签名凭据，不能通过购买证书或自签名绕过。已提供只读就绪检查、Authenticode 验签脚本、真实未签名声明和发布清单，产物不冒充已签名。 |
| 先前跳过项 3 | 无自动更新、版本漂移 | 保留付费范围外的明确边界。v0.8.3 增加手动只读提示：只查固定官方仓库正式 Release，由默认浏览器打开下载页；不自动下载、安装、运行远端文件，也不静默改数据。 |
| 先前跳过项 4 | 类型/分支覆盖未满、历史 warning | 全链路 TypeScript 门禁、ESLint 0 error/0 warning、86 个工具脚本语法检查通过；补充真实 Electron 更新检查与提前退出回归；最终干净全量实测行/语句 **91.15%**、函数 **92.22%**、分支 **71.15%**，达到行 ≥85% 与分支 ≥70%（见 3.2）。 |
| 先前跳过项 5 | 缺大数据基准、全进程内存偏高 | 已补 500 包×2 轮=1000 轮、1000 图的大数据基准；初始只渲染 60 张、支持加载更多。历史同机对比：加载全部后全进程 working set **606.2→561.1 MB（−45.1 MB）**，加载耗时 **302.5→181.5 ms**。常规冷启动总 working set **626.3 MB** 仍偏高，本记录不宣称达到低配机低内存门槛。 |

## 3. 验证记录

### 3.1 最终静态与专项回归

- `eslint .`：0 error，0 warning（无输出）。
- `tsc -p tsconfig.json --pretty false`：通过，0 error。
- `node tools/check-tools.js`：86 个脚本，0 个语法错误。
- `node tools/gen-sbom.mjs --check`：129 个生产组件、130 条依赖关系，SBOM 最新；`node tools/gen-third-party-notices.mjs --check`：第三方声明与 84 个运行时组件一致。
- `node tools/test-containment.mjs`：23/23，版本标识、数据目录与只读迁移边界全部通过。
- `node tools/test-update-check.mjs`：8/8，覆盖 SemVer、三段状态、恶意链接过滤、固定 API、HTTP/超时/异常响应及签名就绪不泄漏密钥。
- 真实 Electron `tools/test-v083.js`：4/4，验证脚注按钮不溢出、ARIA live 状态默认隐藏、仅点击才联网、自检不触网。
- 真实 Electron `tools/test-early-quit.mjs`：2/2，验证未 ready 退出无 `globalShortcut` 异常并保留覆盖率采集。

### 3.2 最终官方全量覆盖率

- 最终源码上的真实命令：`node tools/run-e2e-coverage.js --fail-on-coverage --min-lines 85 --min-branches 70`；自动发现全量 **69/69 项通过**，用时 996 秒，共用采集 74 个进程的 V8 覆盖率数据，退出码 0。
- `coverage/coverage-summary.json` 总计：**行 15250/16730 = 91.15%**，语句同为 15250/16730 = **91.15%**，函数 901/977 = **92.22%**，分支 5048/7094 = **71.15%**；行门禁 `91.15% ≥ 85%` PASS，分支门禁 `71.15% ≥ 70%` PASS。
- 新模块 `src/update-check.js`：行 **99.04%**、分支 **95.04%**、函数100%；`test-v083.js` 4/4、`test-early-quit.mjs` 2/2 均被全量自动发现并执行；`test-single-instance.mjs`、`test-v082.js` 回归也通过。
- 取证过程如实记录：首次全量采集期间同时进行本地打包，唯一红项 `test-containment.mjs` 在该并发窗口失败（那一轮 68/69、行/语句89.97%、函数91.08%、分支71.27%，门禁仍通过）；打包结束后单独原样复跑 23/23，随后在无并发改写的最终工作树上完整重跑取得上面的 **69/69、91.15% / 71.15%** 结果，退出码 0。未隐藏首轮波动，也不把并发打包的偶发红项归咎于业务代码。
- **GitHub 实跑**：推送提交 `3d1ec3fbb3593df645b2f0d4573c9ce6ec0a8299` 后，CI 工作流运行 [53195595501](https://github.com/h270009877/PromptVault-First-project/actions/runs/53195595501) 已 completed / **success**；`check` 与 `Electron E2E 全量 + 覆盖率门禁` 两个 job 均 success，远端 Electron 全量、单实例、稳定性、类型、lint、SBOM 与声明检查全部通过。

### 3.3 基准原始证据

- 常规基线 `docs/benchmarks/startup-baseline-2027-01-01.json`：启动时间 2178.8 ms、首次可见 2309.2 ms、全进程 working set 626.3 MB、主进程 RSS 192.5 MB。
- 大数据原始对比 `docs/benchmarks/large-data-pre-cv.json` 与 `large-data-500.json`：500 线各 2 轮共 1000 轮/1000 图，首次启动 2937.6→2648.9 ms，加载 302.5→181.5 ms，加载后全部 working set 606.2→561.1 MB。两份是已归档的同机历史记录，不冒充 v0.8.3 新采样；性能结论以同机趋势为准。

## 4. 交付物

- **可分发 ZIP**：`dist/PromptVault-0.8.3-win-x64-portable.zip`，**218,978,426 字节（208.83 MiB）**，231 个文件，解压后 490,811,356 字节；`ZIP_DEFLATED`、UTF-8 路径标志齐全，`zipfile.testzip()` 逐项 CRC 通过。实测小于 300 MB 目标。
- **SHA-256**：`34e702bd879ab4ce1d076ccce1a8ab58f34732456c47f86427782abc6c50924e`；配套 `dist/PromptVault-0.8.3-win-x64-portable.zip.sha256`。解压后顶层目录 `PromptVault-0.8.3-免安装目录版-精简版/`，与 `dist/` 中同名展开目录同为 231 文件，含更新后的 `使用说明.txt`，无 `PromptVault-data/` 残留。
- **包内核验**：`PromptVault.exe` FileVersion `0.8.3`、ProductVersion `0.8.3.0`，SHA-256 `7af2975371c81c38f72d1e40a58fa3a21291bcc4032b896ccc7b808cca64fb1b`；`resources/app.asar` SHA-256 `c4d533a902808633d0172b87b4a6529cda07a9951741b736a2f24ddadc7a7b06`。electron-builder 26.18.0 / Electron 45.8.2 以 `--win dir --x64` 从最终源码生成；未缓存旧的 win-unpacked，不带运行数据。
- **解压包实机回归**：从交付 ZIP 重新解压到临时目录后，`tools/verify-ocr-packaged.js <解压后EXE>` **18 passed / 0 failed**（含模型/许可/原生依赖、打包 OCR 实际识别中文）；`tools/verify-help-packaged.js <解压后EXE>` **7 passed / 0 failed**（真实打包 EXE 打开 app.asar 内离线手册、标题版本正确且渲染隔离）。验证数据只落在临时解压目录，核验后清理。
- **签名真实状态**：`Get-AuthenticodeSignature` 对交付 EXE 返回 **NotSigned**、无签名证书；本机未配置真实受信签名凭据。发布物明确为未签名候选/正式版资产，不声称已消除 SmartScreen；`tools/signing-readiness.mjs` 与 `tools/verify-signature.ps1` 可供有凭据的发布者复核。
- **Git / GitHub Release**：提交 `3d1ec3fbb3593df645b2f0d4573c9ce6ec0a8299` 已推送 `main` 并打标签 `v0.8.3`；公开 Release id `506877946` 已发布（非草稿、非预发布）：<https://github.com/h270009877/PromptVault-First-project/releases/tag/v0.8.3>。远端资产 `PromptVault-0.8.3-win-x64-portable.zip`（id `985758466`、218,978,426 字节）由 GitHub API 回报 `uploaded` 且 `digest=sha256:34e702bd879ab4ce1d076ccce1a8ab58f34732456c47f86427782abc6c50924e`，与本地/侧车完全一致；配套 `.sha256`（id `985779127`、105 字节）同为 `uploaded`。

## 5. 真实边界与升级

- **未签名**：本机未配置 `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD`，就绪检查如实输出未配置；最终 EXE 的 Authenticode 状态见第 4 节。没有自签名或伪造已验证发布。
- **手动更新而非静默更新**：v0.8.3 当前版本比公开最新正式版新时显示“已比公开版新”；发现更高正式版时仅可再次点击用默认浏览器打开官方发布页。下载仍由用户完成，校验与升级说明由发布者发布。
- **离线与网络边界**：日常阅读、OCR、团队共享文件夹同步保持本地；仅用户点击外链或检查更新时联网。检查使用固定 GitHub API、默认 8 秒超时、上限 512 KiB，过滤草稿/预发布及非官方下载链接。
- **单实例边界**：v0.8.2 起共用跨目录锁；更早历史版本不参与新锁，升级时先退出旧进程，之后仅用新版入口。
- **付费项**：真实可信代码签名证书、付费商店/公证、electron-updater 自动安装、云托管与大团队权限未在本次声称完成；无声称已拿满评测分数。
