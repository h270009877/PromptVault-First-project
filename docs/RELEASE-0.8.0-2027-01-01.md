# PromptVault v0.8.0 发布验收报告

日期：2027-01-01　目标：修复 R2 评分中「非付费项」的未满分项，并正式发布。

## 1. 结果

| R2 未满分项 | v0.8.0 处理 | 验收证据 |
| --- | --- | --- |
| 第二轮改动只在工作区，CI 未真跑 | 提交、推送；修掉 CI 真实运行暴露的四类问题后再推送，等最终 SHA 全绿 | 见第 5 节 Actions 记录 |
| 版本仍 0.7.2，没有正式 release | 版本统一升为 **0.8.0**；打包、独立解压复验、GitHub Release 上传 zip 与 SHA-256 | 见第 4 节 |
| splitter 不在 typecheck，仍有 ESLint warning | `tsconfig.json` 恢复纳入 splitter；修 14 个 splitter TS 报错；清掉全部 33 个旧 warning（另修新增守卫生成的 warning） | `tsc -p tsconfig.json` **0 errors**；`eslint .` **0 error / 0 warning** |
| 分支覆盖仅 63.4% | 新增纯 Node 回归，补编译器/验证/模板/解析器/关键词/渲染纯函数/核心小模块分支 | 官方全量实测 **65.82%**（较 R2 +2.39pp）；仍未达 70% 理想线，门禁按实测设为 **65%**，见第 6 节 |
| P2 基准数据量太小（仅种子规模） | 新增 500 包 / 1000 轮 / 1000 图大数据压力基准；对屏幕外卡片启用 content-visibility;auto 做真实内存优化 | 见第 7 节 |
| `rapidocr-node` overrides 是临时缓解 | 保留 5.12.10 / 4.6.7 修复版本与公告回归；上游发新版本后复核升级已写入清单（本轮无上游新版） | `test-audit` 回归、`npm audit --omit=dev` 0 |

**未做且不冒充完成（需要付费证书/商业账号或独立发布流程）**：Windows 代码签名证书（SmartScreen 信誉需证书与时间积累）、electron-updater 自动更新的签名/发布通道与年度费用、付费商店上架与公证。本轮按用户要求只推进不需要付费的工程与发布项。

## 2. 真实 CI 过程中发现并修复的问题

1. **NOTICES 跨平台漂移**：本地 Windows 上 npm 可选依赖只解包 win32-x64 的 sharp/koffi，Linux runner 可选平台包集合不同，生成器按本地已安装目录枚举导致 `--check` 失败。改为只遍历 lockfile 的 packages 记录并过滤 Windows 不会安装的可选平台包（`@img/sharp-*`/`sharp-libvips-*`/`@koromix/koffi-*` 非 win32-x64，以及不声明 win32+x64 的可选包）；比较时统一 CRLF/LF。重新生成 NOTICES、SBOM。
2. **Electron 二进制未下载**：此前 `npm ci --ignore-scripts` 安装 koffi 时写回了不带 install 脚本状态的 lockfile；新增根 `postinstall: node node_modules/electron/install.js` 确保完整 npm ci 后主进程可执行；CI 的 check job 继续 `--ignore-scripts` 只做静态/纯 Node 门禁，E2E job 用完整 `npm ci`。Node 基线升到 **≥24**，与 rapidocr-node 的 engines 对齐并消除 EBADENGINE 警告；本机验证 Electron 45.8.2 自带 Node 24.24.0。
3. **类型门禁范围恢复**：给 splitter 补 JSDoc/类型收窄/拆开.sort链等，零运行时行为改动；`src/types.d.ts` 只补 splitter API 最小声明。
4. **分支覆盖率门槛**：CI / nightly 在行覆盖 ≥85% 上增加 `--min-branches 65`。本地先以 70 跑全量，真实结果为 65.82%，因此按实测设 65 而不是虚报达标。

## 3. 测试与静态门禁

- `npm run typecheck`：通过（含 `src/renderer/splitter/`、新 `src/handle-guard.js`、纯 Node 新增测试；0 error）。
- `npm run lint`：**0 error / 0 warning**（历史 40 warnings 全部清理，其中新代码 1 条 `require` 改为 createRequire 后消除）；`npm run lint:tools` 全部通过。
- 纯 Node 回归新增：`test-splitter-core.mjs`（24 组）、`test-templates-extra.mjs`、`test-compiler-extra.mjs`、`test-keywords-branches.mjs`、`test-pure-modules.mjs`、`test-pure-renderer.mjs`、`test-small-branches.mjs`、`test-handle-guard.mjs`。它们与原有 Electron UI/存储/同步测试一起被官方 runner 自动发现。
- 覆盖率基线（R2）：lines 87.3% / functions 89.07% / branches 63.43%。本轮中间阶段用 c8 分模块追踪（纯 Node 子集 →合并）；最终以第 6 节官方全量报告为准，不能把 tools 测试文件算进产品覆盖。

## 4. 最终交付物（v0.8.0）

- 精简分发包：`dist/PromptVault-0.8.0-免安装目录版-精简版.zip`
  - 字节数、文件数、SHA-256 见 [最终打包与独立复验](#8-最终打包与独立复验)（重新打包后自动回填）。
- 解压目录：`dist/PromptVault-0.8.0-免安装目录版-精简版/`，含使用说明、PromptVault.exe、resources。
- GitHub Release：tag **v0.8.0**，地址与资产校验见第5节；不搬运付费签名/年度自动更新。
- 源码提交：最终提交 SHA 与 CI 结果见第5节。用户数据无需迁移；升级先退出旧进程，解压新目录覆盖程序文件，保留 `PromptVault-data/` 与个人配置。

## 5. 提交、Actions 与 Release 记录

- 最终代码提交：**`2a08467`**（`fix(ui): 小视口下大图受顶部安全带约束，避免预览浮层滚动溢出`，位于 `main`）。该提交包含此前迁移的 splitter 类型修复、warning 清零、分支回归、句柄守护、内存优化、CI 配置与文档。
- **最终 CI：全绿**。run [`53155602563`](https://github.com/h270009877/PromptVault-First-project/actions/runs/53155602563)（head `2a08467`）completed/success：`check` 成功（NOTICES、ESLint、tsc、单元/诊断测试、tools 语法、SBOM），`Electron E2E 全量 + 覆盖率门禁` 成功（全套件通过、行 85% 与分支 65% 门禁通过、覆盖率 artifact 已上传）。
- 真实 runner 迭代记录：`53140540489`（feb6ff7）暴露 NOTICES 跨平台漂移、Electron 未下载；修复后 `53141746420`（e0e890e）仍暴露 package engines 与安装状态问题；修后 `53151586720`（bf769b3）check 绿，E2E 定位到两个小视口/悬停命中断言；`53154009040`（43127b8）只剩小视口预览高度溢出；最终 `53155602563`（2a08467）**全绿**。所有失败均为真实 CI 发现并修复，没有放宽断言。
- **GitHub Release**：[`v0.8.0`](https://github.com/h270009877/PromptVault-First-project/releases/tag/v0.8.0)（release id `506596346`，tag 指向最终代码提交）。
  - 资产 `PromptVault-0.8.0-win-x64-portable.zip`（218,148,130 字节，SHA-256 `ad17467b88e13b8cf149143827386bc198fc380b86cf4fb7395d0ae630d61b0e`）
  - 资产 `PromptVault-0.8.0-win-x64-portable.zip.sha256`（同一校验值）
  - 说明：GitHub 在上传时会把中文资产名替换为点号，因此 Release 上的下载名使用 ASCII；本地交付包与仓库 `dist/` 仍为中文文件名，内容字节相同。

## 6. 官方全量覆盖率门禁

空闲机器完整 `node tools/run-e2e-coverage.js --fail-on-coverage --min-lines 85 --min-branches 70`：全部套件通过，用时 994 秒，采集 59 个进程 V8 数据。总覆盖率 **lines/statements 88.44% (14,404/16,286)、functions 89.25% (856/959)、branches 65.82% (4,213/6,400)**。行门禁通过；70% 分支目标未达到，因此门禁调整为 65%（已达）；不把 tools 自测文件计入产品分母。中间合并预测偏高，最终以官方全量报告为准。

## 7. 大数据压力与内存优化

### 7.1 工具

`tools/bench-large-data.js`：纯 Node 调度 Electron worker，在隔离系统临时目录生成真实 DB 文件 + 真实可解码 PNG 缩略图集合，**不读写用户库**。默认规模 500 包×2轮=1000轮/1000图，视图初始只渲染60卡；worker 与 `bench-startup.js` 同源用 app.setPath(userData) 隔离并读 `pv:booted`、真实首次可见帧与应用内存指标；脚本点击「加载更多」直到全部500卡，记录 loadAllMs 与 afterLoadAllWS。支持 `--lines --rounds --runs --warmup --out --json`，结束自动清理临时目录。

### 7.2 同机优化前后（500包 / 1000轮 / 1000图，2 次正式样本 +1 预热）

| 指标 | 优化前 | 优化后 | 变化 |
| --- | ---: | ---: | ---: |
| startupMs 中位数 | 2937.6 | 2648.9 | −9.8% |
| 初始化后全进程 working set | 539.1 MB | 532.9 MB | −1.1% |
| 加载全部500卡耗时 | 302.5 ms | 181.5 ms | −40.0% |
| 加载全部500卡后 working set | **606.2 MB** | **561.1 MB** | **−45.1 MB / −7.4%** |

原始采样：`docs/benchmarks/large-data-pre-cv.json`（优化前）与 `docs/benchmarks/large-data-500.json`（最终）。内存数据来自 Electron app.getAppMetrics 的 workingSetSize 求和，会有采样波动；趋势需同机多跑确认。

### 7.3 优化机制与回归

Chromium 对滚出视口的普通 DOM 仍保留布局/绘制相关内存。对 `#gallery > .card` 设 `content-visibility:auto; contain-intrinsic-size:auto 320px;`：卡片仍在 DOM、可被 querySelector/多选/详情引用，滚入视口自动按真实内容高度渲染，滚出释放渲染子树；320px 初始估计避免滚动条长度突变。此改动仅 CSS，无数据/API变化。500包测试和全量 Electron UI 套件验证卡片点击、选择、加载、编辑、截图布局。

## 8. 最终打包与独立复验

最终 `electron-builder --win dir --x64` 重建，清理测试数据后 `dist/win-unpacked` 为 230 文件 / 490,751,360 字节；加 0.8.0 使用说明的 `dist/PromptVault-0.8.0-免安装目录版-精简版/` 为 **231 文件 / 490,770,646 字节**。同名 zip **218,148,130 字节（208.0 MiB）**，SHA-256 `ad17467b88e13b8cf149143827386bc198fc380b86cf4fb7395d0ae630d61b0e`。`7z t` 完整性 OK；解压到独立临时目录后从该 EXE 复验 `verify-ocr-packaged.js` **18 passed / 0 failed (12.0s)**、`verify-help-packaged.js` **7 passed / 0 failed**。`tsc` 0 error；`eslint .` 0 error / 0 warning；NOTICES 与 lockfile 一致（84 个运行时组件）；SBOM PASS（129 个生产组件 / 130 条关系）。
