# PromptVault v0.7.2 质量门禁补齐报告（2027-01-01 第二轮）

本报告对应上一轮评分中未满分的项目。原优化报告见 [OPTIMIZATION-REPORT-2027-01-01.md](OPTIMIZATION-REPORT-2027-01-01.md)，评分依据见 [GRADE-2027-01-01.md](GRADE-2027-01-01.md)。

版本仍为 `0.7.2`，不改变用户数据格式、界面行为或对外 API。本轮新增的是**可执行的静态类型门禁、本地崩溃诊断与有限自愈、全量覆盖率、可选覆盖率门禁、供应链 SBOM、基准对比工具与相应文档/CI**。

## 一、补齐的评分短板

| 评分维度 | 上轮未满分原因 | 本轮修复 | 验证 |
| --- | --- | --- | --- |
| 工程架构 | `// @ts-check` 只是注释，没有真正运行类型检查 | 新增 TypeScript `5.9.3` 开发依赖、`tsconfig.json`（`allowJs + checkJs + noEmit`）、`src/types.d.ts`；`npm run typecheck` 并把门禁接入 CI 与夜间 workflow | `tsc -p tsconfig.json --pretty false` 退出码 0，0 条错误；作用域 `src/**/*.js`（旧拆解台 `src/renderer/splitter/**` 暂不纳入） |
| 稳定性 | 主进程异常/子进程崩溃无可追踪的本地记录；渲染进程崩溃只会白屏 | 新增 `src/diagnostics.js`：本机 JSON 行日志、轮转、大小上限、错误摘要、写入失败吞掉、不含用户内容；主进程接入 `uncaughtExceptionMonitor`、`unhandledRejection`、`child-process-gone`、`ipc-failed`、`did-fail-load`、启动失败等；渲染进程 `render-process-gone` 后自动重新加载，同一 `webContents` 30 秒只恢复一次以防循环 | `npm run test:diagnostics` 22/22；`npm run test:resilience` 真实 Electron 渲染进程崩溃/自动恢复 14/14；接入常规与夜间 CI |
| 测试质量 | 全量/覆盖率不足；夜间仅 3 个冒烟；PR CI 无覆盖率门禁且不跑 Electron | `coverage:e2e` 默认改为自动发现全量 55 套件；`run-e2e-coverage.js` 增加 `--fail-on-coverage` 与 `--min-lines` 门禁；`ci.yml` 的 `e2e-smoke` 改为带覆盖率阈值（行 ≥85%）并上传报告；夜间 workflow 默认全量、超时 60 分钟 | 全量覆盖率最终结果见文末；首轮 3/3 子集数据保留在旧报告第三节 |
| 安全与合规 | 只有第三方声明，缺可校验的机器可读物料清单 | 新增 `tools/gen-sbom.mjs`，生成 CycloneDX 1.5 JSON `docs/sbom.cdx.json`（`prompt-vault@0.7.2`、108 个生产依赖组件，含 PURL、许可证、哈希、`required`/`optional` scope 与依赖关系图）；`npm run sbom` / `sbom:check`，CI 校验 SBOM 与 lockfile 一致 | `node tools/gen-sbom.mjs --check` 通过；`npm run sbom` 可复现同文件；`npm audit --omit=dev` 仍为 0 漏洞 |
| 性能与分发 | 有基线但只能手算差异；类型/诊断等无性能说明 | 新增 `tools/bench-compare.mjs` 与 `npm run bench:compare -- 基线.json 新.json`：逐指标中位数差异表，可选 `--json`，默认只报告，`--fail-on-regression --max-startup-pct 20 --max-memory-pct 15` 可做门禁；文档补充启动/内存基线读法与同机比较方式 | 基线自比较退出码 0、各项 0.0%；`bench:compare` 纳入 `lint:tools`；首轮实测中位数不变：启动到 `pv:booted` **2178.8 ms**、首次可见 **2309.2 ms**、主进程 RSS **192.5 MB**、全进程 working set **626.3 MB** |

## 二、真正执行的类型门禁

- `package.json`：`devDependencies.typescript = 5.9.3`，`scripts.typecheck = "tsc -p tsconfig.json --pretty false"`；`package-lock.json` 同步固化。
- `tsconfig.json`：`target ES2022`、`module ESNext`、`moduleResolution Bundler`、`lib ES2022 + DOM + DOM.Iterable`、`types ["node"]`、`allowJs: true`、`checkJs: true`、`noEmit: true`、`resolveJsonModule: true`、`esModuleInterop: true`、`skipLibCheck: true`、`noImplicitAny: false`（保持渐进迁移，不强迫历史代码一次性补全所有隐式 any）、`forceConsistentCasingInFileNames: true`；`include ["src/**/*.js", "src/**/*.d.ts"]`，`exclude ["src/renderer/splitter/**", "node_modules", "dist"]`。
- `src/types.d.ts`：为 `window.pv` / `window.PV*` 等运行时挂载提供环境声明，新增诊断内部句柄从主进程导出到测试而不暴露给渲染层产品逻辑。
- 修复了 `tsc` 检出的真实问题：例如 `src/store/sync.js` 可选值展开、`src/main.js` / `src/renderer/app/*` 的空值、事件处理器参数、Node/Electron 回调签名与 JSDoc 返回类型等。没有通过关闭 `checkJs` 或全局 `// @ts-nocheck` 绕过。
- CI 接线：`.github/workflows/ci.yml` 的 `check` job 与 `.github/workflows/e2e-nightly.yml` 均运行 `npm run typecheck`；本地用 bundled Node 直接运行 `node node_modules/typescript/bin/tsc -p tsconfig.json --pretty false` 退出码 0。
- 说明：项目仍不引入打包/转译步骤，TypeScript 只在开发/CI 做静态检查；`npm run typecheck` 需要开发依赖（`npm ci` 后可用）。

## 三、诊断日志与渲染进程自动恢复

### 3.1 本地诊断日志 `src/diagnostics.js`

- 文件位置：`%APPDATA%/PromptVault-data/logs/diagnostics/diagnostics.log`（沿用应用隔离 userData；没有新增用户目录外落盘）。
- 单行一个 JSON：时间、事件名、应用版本、错误 `{ name, message, stack?, code? }` 或简单详情；**不上传网络，不记录素材、剪贴板或提示词正文**；错误摘要会截断大字段。
- 写入策略：同步追加后按 `maxBytes` 轮转（默认单文件 1 MiB、保留 3 份历史 `.1/.2/.3`，最旧淘汰）；任何写日志异常都被吞掉，诊断失败不影响主流程。
- 默认导出工厂 `createDiagnostics({ dir, appVersion, maxBytes, maxFiles, now })` 与 `errorFields(err)`；测试可注入时钟/目录验证边界。

### 3.2 主进程接入（`src/main.js`）

- 启动时创建 diagnostics 并 `init()`；记录 `app-start`（版本、平台、架构等）。
- 进程级：`process.on('unhandledRejection')`、`uncaughtExceptionMonitor`（只观察不改变原有退出行为）、`app.on('child-process-gone')`；IPC handler 失败记录 `ipc-failed`；`did-fail-load`、`splitter-protocol-init-failed`、`store-init-failed`、`sync-loop-start-failed`、`app-startup-failed` 等关键启动失败都记录。
- 渲染窗口 `webContents.on('render-process-gone')`：记录 `render-process-gone`（reason、exitCode、窗口标识）；若同一 `webContents` 30 秒内未恢复过，记录 `renderer-reload-scheduled` 并 `reload()`，重载失败记录 `renderer-reload-failed`；窗口被销毁时清理计时状态。30 秒冷却内再次崩溃记录 `renderer-recovery-suppressed` 不再重载，避免崩溃循环。
- 同时记录 `unresponsive` / `responsive` 作为卡顿取证；原有沙箱、导航限制不变。
- 通过测试句柄 `getDiagnostics()` 供 `tools/test-resilience.js` 在一次性隔离 userData 下运行，不暴露到页面上下文。

### 3.3 回归测试

- `tools/test-diagnostics.mjs`（纯 Node，22/22）：JSON 行格式、错误对象序列化、敏感/大字段截断、超限轮转与淘汰、损坏/不可写目录不影响调用方、注入时钟等。
- `tools/test-resilience.js`（真实 Electron，14/14）：隔离的临时 userData 启动主程序，验证渲染进程崩溃后窗口会自动恢复、诊断日志落盘含 `render-process-gone` 与 `renderer-reload-scheduled`、冷却期内不会无限重载。测试不触碰真实用户数据库。

## 四、覆盖率从“冒烟样本”变为“全量门禁”

- `tools/run-e2e-coverage.js`：无参数时自动发现 `tools/test-*.js` 与 `tools/*.mjs` 中的全部测试（当前 55 套件），仍支持显式脚本名子集；新增：
  - `--fail-on-coverage`：未达阈值返回非零；
  - `--min-lines <0..100>`：行覆盖率阈值，默认 85（仅在启用 `--fail-on-coverage` 时生效）。
- `.github/workflows/ci.yml`：PR/push 的 `e2e-smoke` 改为运行带覆盖率门禁的全量 E2E（Windows runner，完整安装 Electron），上传 `coverage/`；`check` job 新增 typecheck、诊断单测、SBOM 校验；`e2e-smoke` 另跑渲染进程恢复回归。
- `.github/workflows/e2e-nightly.yml`：默认留空=input 跑全部测试；手动仍可填子集做快速冒烟；超时从 45 提至 60 分钟；新增 typecheck 步骤。
- 本地 `npm run coverage:e2e` 收集到了主进程、渲染进程与工具脚本等实际 V8 覆盖数据；报告目录 `coverage/` 不入库。

## 五、供应链 SBOM

- `tools/gen-sbom.mjs` 从 `package-lock.json` 的生产依赖闭包生成 `docs/sbom.cdx.json`：
  - `bomFormat: CycloneDX`、`specVersion: 1.5`、`version: 1`；
  - 根组件 `prompt-vault@0.7.2`；
  - `components` 共 **108** 个（含传递依赖；来自 lockfile 的生产闭包，其中 `scope` 为 `required` 81 个、`optional` 27 个）；每个含 `type: library`、`name`、`version`、`purl`、`bom-ref`、`licenses`，并带安装路径、tarball 引用、SHA-512 完整性哈希；`dependencies` 共 109 条（根应用 + 108 组件）描述依赖关系图；
  - 生成顺序稳定，重复生成/与 lockfile 比较无差异。
- `npm run sbom` 写入；`npm run sbom:check` 只比较不写，lockfile 变化而 SBOM 未更新时返回非零；CI `check` job 已接入。保留现有 `THIRD-PARTY-NOTICES.md` 供人阅读，两者互补。

## 六、基准对比工具

- `tools/bench-compare.mjs`（`npm run bench:compare -- <上轮.json> <本轮.json>`）：
  - 读取 `bench-startup.js` JSON 报告的 `summary`，比较 `startupMs / visibleMs / appReadyMs / domReadyMs / didFinishLoadMs / wallMs / totalWorkingSetMB / mainRssMB / mainWindowWorkingSetMB / ballWindowWorkingSetMB / rendererWorkingSetMB` 的差值/百分比；
  - 默认人性化中文表格，`--json` 输出机器可读；
  - 默认只报告、退出码 0；`--fail-on-regression --max-startup-pct 20 --max-memory-pct 15` 时启动或内存任一超过阈值退出码 1；参数/文件错误退出码 2；
  - 不修改任何输入文件，仅作同机趋势对比，不替代 `docs/MANUAL-TEST-CHECKLIST.md` 的人工复查。
- 已自比较基线确认 0.0%、退出码 0；工具文件已补齐 SPDX 版权行（该遗漏正是全量覆盖率首跑发现，修复后 `test-v062.js` 20/20 通过）。
- README / CONTRIBUTING / 手动测试清单已统一使用位置参数写法：`npm run bench:compare -- docs/benchmarks/startup-baseline-2027-01-01.json 新采样.json`；带阈值门禁时在该命令后追加 `-- --fail-on-regression --max-startup-pct 20 --max-memory-pct 15`。

## 七、最终验证

| 验证 | 结果 |
| --- | --- |
| TypeScript 静态检查 `npm run typecheck` | 退出码 0，0 error |
| ESLint `npm run lint` | 0 errors，39 warnings（均为原有遗留非阻断项） |
| `npm run lint:tools` | 70 个工具脚本，0 个语法错误 |
| `npm run test:diagnostics` | 22/22 |
| `npm run test:resilience` | 14/14 |
| `npm run sbom:check` | 通过：108 个生产组件，`docs/sbom.cdx.json` 与 lockfile 一致 |
| `npm run bench:compare -- <baseline> <baseline>` | 全部指标差 0.0%，退出码 0 |
| `npm run coverage:e2e`（全量） | 见下方“全量覆盖率结果” |
| 打包 + 打包态验证 | 见第八节 |

### 全量覆盖率结果

- 最终绿色复跑：`npm run coverage:e2e` 覆盖全部 **55/55** 套件通过，用时 **914 秒**，采集到 **56 个进程** 的 V8 覆盖率文件。
- `coverage/coverage-summary.json` 总计：**行/语句 87.30%（13,869 / 15,886）**、**函数 89.07%（832 / 934）**、**分支 63.43%（3,886 / 6,126）**、`branchesTrue` 100%。
- 阈值门禁实跑：`--fail-on-coverage --min-lines 99 test-audit.js` 返回 1（提示行覆盖率未达门槛 99%）；`--fail-on-coverage --min-lines 0 test-audit.js` 返回 0 并报告实际行覆盖率 46.04% ≥ 0%。
- HTML、lcov 与 summary 三份报告均由最终全量复跑生成；`coverage/` 不入库。

## 八、最终打包

- 全部会进入应用包的源码、测试与文档改动完成后执行 `electron-builder --win dir --x64`，生成最终 `dist/win-unpacked`；`resources/app.asar` 为 54,040,603 字节，确认与工作区源码一致。包外报告与更新日志在本节数据回填后只同步了仓库文档，不进入 ASAR 或最终 zip。
- 从最终 `win-unpacked` 执行打包态验证：OCR **18/18**（真实中文 5 行识别正确），帮助手册 **7/7**。验证后删除测试生成的 `PromptVault-data`；最终精简目录与 `win-unpacked` 均为干净可分发状态。
- 最终精简目录 `dist/PromptVault-0.7.2-免安装目录版-精简版/`：**156 个文件，488,182,120 字节（465.6 MiB）**，附更新后的使用说明，不含 `PromptVault-data`。
- 最终 zip `dist/PromptVault-0.7.2-免安装目录版-精简版.zip`：**218,240,096 字节（208.1 MiB）**，SHA-256 `50721939a3227c9b8b32c2b66cd6f4964f1950ee7b75bd5b9c3686e2d98395d6`（同名 `.sha256` 以 UTF-8 保存）。
- 将最终 zip 独立解压到全新目录后，直接从解压出的 EXE 复跑：OCR **18/18**、帮助手册 **7/7** 通过。
- 最终静态门禁：TypeScript 退出码 0；ESLint **0 errors / 39 个原有 warning**；`lint:tools` 检查 70 个脚本 0 语法错误；SBOM 校验通过（108 个生产组件，109 条依赖关系）。

## 九、常用新命令

```powershell
npm run typecheck
npm run test:diagnostics
npm run test:resilience
npm run sbom:check
npm run coverage:e2e    # 全量 55 套 + 覆盖率；加 -- --fail-on-coverage --min-lines 85 可做门禁
npm run bench:compare -- docs/benchmarks/startup-baseline-2027-01-01.json 新采样.json
```

文档同步：`README.md`（测试与质量章节、脚本表）、`CONTRIBUTING.md`（命令/门禁）、`docs/ARCHITECTURE.md`（增加 diagnostics、types、SBOM、bench-compare 与自动恢复流程）、`docs/MANUAL-TEST-CHECKLIST.md`（新增类型门禁、诊断/恢复、SBOM、基准对比命令及记录校正）、`CHANGELOG.md`（顶部新增第二轮条目）。
