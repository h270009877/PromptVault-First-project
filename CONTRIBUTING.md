# 贡献指南（Contributing）

感谢你愿意改进 PromptVault！这份文档说明如何搭建开发环境、跑测试、写代码和提交改动。第一次参与开源也没关系，照着做即可。

## 一、行为准则

参与本项目即表示同意遵守 [行为准则（Code of Conduct）](CODE_OF_CONDUCT.md)。有安全问题请按 [安全策略（Security Policy）](SECURITY.md) 私下报告，不要公开 Issue。

## 二、开发环境

| 项目 | 要求 |
| --- | --- |
| 操作系统 | Windows 10 / 11（x64）——当前发布目标只有 Windows x64，其他平台未验证 |
| Node.js（运行时） | 22 或更高（`node -v` 查看） |
| npm（包管理器） | 随 Node.js 安装（`npm -v` 查看） |
| 磁盘 | 依赖安装后约 1 GB（含 Electron 与 OCR 运行时） |

## 三、本地起步

```bash
git clone https://github.com/h270009877/PromptVault-First-project.git prompt-vault
cd prompt-vault
npm ci            # 严格按 package-lock.json 安装依赖（首次约 2–5 分钟，含 Electron 与 OCR 原生模块）
npm start         # 启动软件（等价于 electron .）
npm run dev       # 开发模式启动
```

> 说明：本项目没有打包器（bundler）。主界面由 `index.html` 先用普通 `<script>` 加载 `keywords.js` / `search-core.js` / `collect-core.js`，再用 `<script type="module" src="app.js">` 原生加载 `src/renderer/app/` 下的 ES Module；存储层 `src/store/` 同样是原生 ESM（由 CJS 门面经 `require(esm)` 加载）。修改源码后重启软件即可生效，不需要编译。

## 四、常用脚本

| 命令 | 作用 |
| --- | --- |
| `npm start` | 启动软件 |
| `npm run lint` | ESLint（代码静态检查），提交前必须通过 |
| `npm run typecheck` | TypeScript `checkJs`（`tsc --noEmit`）渐进类型门禁，不产出编译文件 |
| `npm run test:unit` | 纯 Node 单元测试（`tools/unit-core.mjs` 等），几秒出结果 |
| `npm run test:diagnostics` | 诊断日志脱敏/轮转/限流与崩溃恢复状态机（纯 Node） |
| `npm run test:resilience` | 真实 Electron 中渲染进程崩溃后的自动重载/冷却抑制回归 |
| `npm run test:guard` | 主进程 Windows 句柄守护回归：指纹/老化/基线安全 + 真实 Win32 API 成对清理（非 Windows 仅逻辑测试） |
| `npm test` | 全量自检（Electron 真实窗口 + Node 单测，约 15 分钟） |
| `npm test -- v060` | 只跑文件名含 `v060` 的自检 |
| `npm run lint:tools` | 检查 `tools/` 下工具脚本语法与引用 |
| `npm run coverage:e2e` | 自动发现全部测试 + V8 覆盖率；报告在 `coverage/`。传脚本名（如 `test-v072.js`）可只跑子集。追加 `-- --fail-on-coverage --min-lines 85` 可在总行覆盖率不足时返回非零（CI 门禁；手动子集不建议带阈值） |
| `npm run bench:startup` | 启动时间/内存基准：隔离临时 `userData`，默认 1 次预热 + 3 次采样；`-- --runs 5 --warmup 1 --out 文件` 存档，`--json` 只输出 JSON |
| `npm run bench:compare -- 基线.json 新.json` | 对比两次基准；加 `--fail-on-regression --max-startup-pct 20 --max-memory-pct 15` 可按阈值返回非零 |
| `npm run sbom` / `npm run sbom:check` | 从 package-lock 生成/校验 CycloneDX 1.5 生产依赖 SBOM（`docs/sbom.cdx.json`） |
| `npm run notices` | 依赖变化后重新生成 `THIRD-PARTY-NOTICES.md` |
| `npm run dist` | 打包 Windows x64 免安装目录版到 `dist/`（精简后目录约 466 MiB，zip 约 208 MiB，耗时数分钟） |

## 五、测试怎么写

自检脚本按文件名自动发现，无需手工注册：

- `tools/test-*.js`：由 Electron 启动真实窗口执行，通过 `mw.webContents.executeJavaScript(...)` 操作界面并断言；运行时使用临时 `userData` 目录（`tools/_testdir.js`），**不会碰你正在用的 PromptVault-data**。
- `tools/unit-*.mjs`、`tools/test-*.mjs`：由 Node 直接执行的纯函数测试（见 `tools/unit-core.mjs`）。
- 每个脚本输出 `PASS 名称 详情` / `FAIL 名称 详情`，退出码 0 表示通过；`npm test` 会汇总所有脚本并把完整日志写到 `tools/_run-all.log`。

约定：

1. 新增功能或修复缺陷时，在 `tools/test-<主题>.js` 补充断言；一个脚本内尽量覆盖主流程与边界。
2. 不要在测试里写死真实磁盘路径；需要用户目录、对话框、剪贴板的地方按现有脚本方式打桩（stub）。
3. 不要为了通过测试修改既有断言的预期，除非需求确实变了并在 PR 里说明原因。
4. **Electron 自检必须事件驱动，禁止用固定 `sleep` 猜时机/等动画**。统一用 `tools/_e2e-events.js`：主进程用 `waitEvent` / `waitForMainWindow` / `waitForLoad` / `reloadAndWait`；页面就绪等产品 `boot()` 末尾的 `pv:booted` 事件（`document.documentElement.dataset.pvBooted === '1'`，入口是 `waitForBoot`）；等 DOM 状态用 `waitFor(wc, expr, timeoutMs)` 的 `MutationObserver` + 完成信号，满足即返回；等下一帧用 `nextPaint(wc)`。超时只作失败保护，不作成功路径等待。需要“结果已落盘/保存完成”时直接 `await` 对应 `window.pv` 的 Promise，或等真实结果状态，不要等毫秒数。
5. **几何断言不要用容差掩盖布局事实**。测量元素位置用 `offsetTop` / `offsetLeft`（相对 `offsetParent`，不受 `transform` 影响），并基于这条稳定布局事实做精确分组；不要用 `getBoundingClientRect().top` 后再加 1–2px 容差绕过 hover 的 `translateY(-1px)` 等视觉过渡。确实需要检查视觉绘制结果时等 `nextPaint` / `getAnimations()` 完成再读。
6. 发版前的手工/半自动检查按 [docs/MANUAL-TEST-CHECKLIST.md](docs/MANUAL-TEST-CHECKLIST.md) 执行；涉及启动链路时把 `npm run bench:startup -- --runs 5 --warmup 1 --out docs/benchmarks/...json` 的中位数填进记录表。产物归档用 `--out`，不要把默认输出文件提交/覆盖已有基线。
7. 修改 `src/renderer/app/`、`src/store/`、`src/main.js`、`src/preload.js` 后请跑 `npm run typecheck`：新代码继续补 JSDoc 类型，不要用 `any` 或 `@ts-ignore` 消音；`src/types.d.ts` 只放跨模块共享的最小外部 API 声明。

## 六、代码约定

- **模块体系（v0.7.2 模块化）**：没有打包器。主进程、预加载脚本（`src/preload.js`、`src/share-preload.js`）仍是 CommonJS；`src/store.js` 只是保持 `require('../src/store.js')` 调用方不变的 CommonJS 兼容门面，内部 `src/store/` 是原生 ES Module（每个子目录用独立 `package.json` 的 `"type": "module"` 标记），由 Node ≥ 22 / Electron 45 的 `require(esm)` 加载。主界面由 `index.html` 先用普通 `<script>` 加载 `keywords.js` / `search-core.js` / `collect-core.js` 三个双用纯函数脚本，再用 `<script type="module" src="app.js">` 启动原生 ESM：入口 `src/renderer/app.js` 导入 `src/renderer/app/*.js`（`// @ts-check` + JSDoc）。`ball.js` / `share.js` 等独立页面脚本仍是普通浏览器脚本。仍**不要写内联脚本**（CSP 为 `script-src 'self'`）。
- **跨模块状态**：ESM 导入绑定只读。渲染层模块只读绑定用 live binding，跨模块重新赋值调用声明模块导出的 `__set_*`；存储层可变运行态集中在 `src/store/state.js`，同样经 `__set_*` 回写。各模块的顶层事件注册 / 订阅放在导出的 `init*()` 中，入口在全部模块求值完成后按原顺序调用，避免循环依赖下读取 TDZ；新增顶层副作用时请放进对应 `init*()`，不要直接写在模块顶层。`shell.js` 的 `boot()` 在完成渲染后设置 `data-pv-booted="1"` 并派发 `pv:booted`，自动化就绪等待依赖它，不要把这两个信号移出/提前。
- **风格**：2 空格缩进、单引号、语句结尾带分号、使用 `const`/`let`、字符串模板拼接；每个源文件顶部保留职责说明注释；许可证标识为 MIT（SPDX：`MIT`）。
- **中文注释**：本项目面向中文用户，注释与界面文案用中文；允许保留通用英文术语（如 IPC、asar）。
- **诊断日志边界**：业务异常不要自己写 `logs/` 文件，统一经 `src/diagnostics.js` 的 `record/errorFields` 路径（长度受控、按大小轮转）；日志只记事件、错误摘要和堆栈，不传素材、剪贴板或用户正文。渲染层目前不能直接读取日志，现场排查由用户在本机 `PromptVault-data/logs/diagnostics/` 取 `diagnostics.log`。
- **Windows 句柄守护边界**：`src/handle-guard.js` 只处理已确认泄漏指纹 `Process/0x1400` 与 `Token/0x8` 的**新**句柄（启动基线永久保护、45 秒老化、双类型各 ≥64、每轮 ≤2048、关闭后 `forget`）。不要把其它类型/访问掩码加入清理范围；改原生原型、阈值或跟踪器时同步补 `tools/test-handle-guard.mjs` 并跑 `npm run test:guard`，同时保留 `PROMPTVAULT_DISABLE_HANDLE_GUARD=1` 关闭开关和安静降级。
- **安全红线**：
  - 渲染层只能通过 `preload` 暴露的白名单接口访问主进程能力，不开放 `nodeIntegration`，不关闭 `contextIsolation`；
  - 新开窗口 / 外部跳转 / 权限申请一律拒绝，外链只放行 `http` / `https`；
  - 读写本地文件必须走 `store.js` / 主进程的路径校验，不接受渲染层传入的任意路径；
  - 不往程序目录以外偷偷写文件（v0.5.3 约束）；图片旋转、裁切只在内存生效，不改素材库原图；
  - 运行期不联网下载模型或依赖：OCR 模型内置在 `src/ocr-models/`，禁止打开 `autoDownloadModels` 等自动下载开关。
- **第三方代码与许可**：不要把 GitHub 上的代码 / 模型直接拷进仓库。确需引入时，先确认许可证允许免费商用（如 MIT、Apache-2.0、BSD、ISC、LGPL 等且与本项目 MIT 兼容），在 [THIRD-PARTY-CODE.md](THIRD-PARTY-CODE.md) 登记「项目、仓库地址、版本、许可证、版权行原文、引入方式、是否修改、许可证副本位置」，在引用处源码文件头加归属注释，并把对方的许可证 / NOTICE 原样放进仓库（如 `src/ocr-models/`）；依赖发生变化后执行 `npm run notices`。
- **不要做的事**：不提交 `dist/`、`PromptVault-data/`、`node_modules/`、`*.log`、`*.miora`；不提交个人数据、密钥或证书。

## 七、提交信息与 Pull Request

提交信息建议使用 Conventional Commits（约定式提交）格式，前缀如下：

| 前缀 | 含义 |
| --- | --- |
| `feat:` | 新功能 |
| `fix:` | 缺陷修复 |
| `refactor:` | 重构（不改行为） |
| `docs:` | 文档 |
| `test:` | 测试 |
| `chore:` | 构建、依赖、杂项 |

示例：`fix(lightbox): 裁切手柄随图片旋转后方向正确`

提出 PR 前请确认：

- [ ] `npm run lint` 通过
- [ ] `npm run typecheck`、`npm run lint:tools`、`npm run sbom:check` 通过
- [ ] `npm run test:unit` 通过；涉及的 Electron 自检（`npm test -- <关键字>`）通过
- [ ] 依赖有增减时已运行 `npm run notices`
- [ ] 行为变化已更新 `README.md` / `CHANGELOG.md`
- [ ] 没有提交 `dist/`、运行数据、日志等无关文件

## 八、目录速览

详细架构见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。简要：

```
src/                    主进程与渲染层源码（见 README「目录结构」）
tools/                  自检脚本、验证脚本、测试夹具
assets/                 图标与演示种子素材
preview/                界面截图
docs/                   架构等开发文档
```
