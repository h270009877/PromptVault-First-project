# 修复记录：主进程句柄持续增长（自动关闭 / 句柄耗尽风险）

日期：2027-01-01　版本：v0.7.2（修复补丁）　现象来源：用户反馈「每隔约 10–15 分钟会自动关闭软件」

## 1. 结论先行

- 已确认软件存在一个会随时间耗尽系统资源的真实缺陷：**主进程每秒泄漏约 16 对 Windows 句柄（合计约 32 个/秒），句柄总数线性增长、没有上限**。独立进程无干预浸泡 15 分钟后，主进程句柄达到 **30,273 个**（整棵进程树 30,867 个）；继续运行最终可能耗尽句柄/内核资源，导致窗口卡死或被系统结束。
- 泄漏特点：每轮打开一对 **`Process`（访问掩码 `0x1400`）＋ `Token`（访问掩码 `0x8`）** 句柄，且指向当前进程/自身令牌。句柄计数增长从启动约 25 秒后开始。
- 根因指向**本机输入法组件注入**：同一时段内，与 Electron 无关的经典 Win32 GUI 程序（记事本、字符映射表）也出现完全相同的 Process+Token 成对增长（字符映射表 28 秒 311 → 44 秒 805 个句柄，句柄类型统计 Process 554 / Token 554）。对照：相同 Electron 版本关闭全部窗口仍泄漏；纯 Node 控制台进程不泄漏；`--disable-ime` 等 Chromium 参数无法阻止输入法 DLL 注入；停掉主窗渲染动画只减慢增长速度、不能根治。结合已加载的 `wnTSF` / 万能五笔组件，判断是输入法 TSF 文本服务在 GUI 线程重复打开自身句柄未关闭。
- **软件侧修复**：新增 `src/handle-guard.js`，在主进程内做「只清泄漏指纹新句柄」的自愈守护。每 30 秒采样自身句柄表，仅关闭同时满足以下条件的句柄：类型+访问掩码精确匹配、在启动基线之后才出现、存活满 45 秒、同轮 Process 与 Token **各自**不少于 64 个；启动基线句柄永久豁免，关闭成功后还会把号码从老化表移除，避免句柄号复用被误伤。修复不修改用户数据、界面、同步或导出逻辑，也不依赖打包器。
- 实测（无守护基线 vs 有守护）：无守护 15 分钟增至 30,273 个主进程句柄；加守护后开发态 171 秒内完成 3 次清理（分别关闭 284 / 1,103 / 1,405 个），主进程句柄在约 2,600–3,900 之间锯齿波动、不再单向增长，窗口持续响应；打包版同样成功触发清理（已重新构建验证，数据见第 5 节）。
- 说明边界：用户描述的“自动关闭”没有留下应用崩溃转储，Windows 事件日志也未见对应的 `Application Error`（仅历史记录里有一条 Application Hang）。本次无法在实验机上重现「第 10–15 分钟进程自己退出」这一精确终点（无守护 15 分钟内进程仍存活、界面仍响应）；因此本修复是**消除已证实的资源枯竭缺陷、阻断最可能的自动关闭根因**，不是声称已逐帧复现了原始退出事件。若正在使用万能五笔，建议同时升级/更换输入法版本或在不需要时退出输入法，以从源头消除注入；PromptVault 的守护用于保证即使输入法仍泄漏，软件也能长期稳定运行。

## 2. 如何定位

1. 先排除业务代码：全仓检索 `app.quit/exit`、定时器、`setInterval/setTimeout`、`window-all-closed`、托盘与 `close` 处理，未发现 10–15 分钟的自动退出逻辑；主窗 `close` 仅在系统关机（`isQuitting`）时退出。用真实 Electron + 独立 userData 长跑，记录每 10 秒的 `Get-Process` 句柄、工作集、私有内存、CPU 与进程树。
2. 发现主进程 `HandleCount` 从启动后约 25 秒开始稳定增长：`1107 → 1257 → 1579 → 1901 → 2224 → 2546 → 2870 → 3192 → …` 约 **32 个/秒**；工作集约 170–180 MB、私有内存约 54–58 MB 基本平稳，CPU 增长缓慢，所以不是 JS 堆或图片内存泄漏。
3. 用 Sysinternals Handle 观察：增长全部是主进程自身的 `Process` 与 `Token` 句柄，访问掩码分别恒为 `0x1400` / `0x8`，目标全是 `PromptVault.exe` / 当前用户令牌。系统全局句柄对象（`NtQuerySystemInformation(SystemExtendedHandleInformation)`）与自进程快照两种独立来源互相印证。
4. 控制变量：升级/降级 Electron（33 与 45.8.2）均复现；禁用 GPU、崩溃上报、沙箱、硬件加速、遮挡优化均无效；最小 `electron.exe` 无窗口应用仍复现；纯 Node 20 秒句柄不增长。换用经典 Win32 记事本与 `charmap.exe` 同样出现 Process+Token 成对增长，说明问题不在 PromptVault 的 JS/业务，而在本机所有 GUI 进程共有的输入法注入路径。`Handle` 输出中已加载万能五笔的 `wnTSF` 组件（与 Chromium IME/TSF 初始化同时出现）。
5. 外部验证清理可行：实验脚本对长跑中的守护测试进程调用 `DuplicateHandle(..., DUPLICATE_CLOSE_SOURCE)` 关闭成对句柄后，进程继续存活并响应 CDP/界面查询；据此实现进程内自清理。

## 3. 修复实现

新增文件：

- `src/handle-guard.js`（`// @ts-check` + JSDoc）：纯逻辑 + Windows 原生适配，由主进程加载。
  - 导出 `DEFAULTS`（`intervalMs: 30000`、`minAgeMs: 45000`、`minCandidates: 64`、`maxPerSweep: 2048`、`maxBufferBytes: 16 MiB`）、`ACCESS_PROCESS_LEAK = 0x1400`、`ACCESS_TOKEN_LEAK = 0x8`、`leakKind`、`createTracker`、`createHandleGuard`。
  - 原生部分用 `koffi` 调 `ntdll.NtQueryInformationProcess(ProcessHandleInformation=51)` 动态缓冲读取自身句柄表；用 `NtQueryObject(ObjectTypeInformation=2)` 解析对象类型名，启动时用一对自开放探针自动解析当前系统 `Process`/`Token` 类型索引，不硬编码系统版本。
  - `createTracker` 是安全闸门：启动时 `prime()` 记录基线句柄并永久保护；只有基线之后首次出现、持续存在满 45 秒、且 Process/Token 两类各自达到 64 个的候选才返回；已消失的句柄淘汰并重新计时，上次成功关闭的句柄号码还会 `forget()`，防止号码复用后借旧年龄被误关。
  - `createHandleGuard.start()`：懒加载原生模块、解析类型、建立基线、注册 30 秒间隔（`unref`），记录 `handle-guard-started`；`sweep()` 记录 closing/progress/cleaned/error；`stop()` 停止并清理。非 Windows、依赖不可用或初始化失败时安静降级，不影响主程序启动。
  - 可用环境变量 `PROMPTVAULT_DISABLE_HANDLE_GUARD=1` 关闭（供排障）；`handle-guard-closing` 在关闭前写诊断日志，`handle-guard-progress` 每 128 个写一次，若发生异常可定位清理到第几个。
- `src/main.js`：导入并创建 `handleGuard`，在启动完成处 `handleGuard.start()`，退出清理处 `handleGuard.stop()`；事件以 `handle-guard-*` 写入既有 `PromptVault-data/logs/diagnostics/diagnostics.log`，不新增日志文件。
- `package.json` / `package-lock.json`：新增生产依赖 `koffi@3.6.0`（MIT，Windows x64 原生模块）；`build.asarUnpack` 显式解包 `node_modules/koffi/**`、`node_modules/@koromix/**`，保证 ASAR 内可加载 `.node`。其他平台的可选包由既有 `package.json` 的 files 排除规则处理，不会进 Windows 包。
- `tools/test-handle-guard.mjs`（`npm run test:guard`）：纯逻辑测试指纹精确匹配、老化、双类型同时达标、号码复用重新计时、基线永久保护；Windows 原生测试真实打开 80 对自身 Process/Token 句柄，验证守护能识别并在一次 sweep 中关闭 160 个、第二次归零；还验证禁用开关。**6/6 通过**。
- 依赖/许可更新：`THIRD-PARTY-NOTICES.md` 已通过 `npm run notices` 重建（104 个运行时组件）；`docs/sbom.cdx.json` 已通过 `npm run sbom` 重建（129 个生产组件）且 `--check` 通过。

## 4. 为什么不会误关正常句柄（安全设计）

| 防线 | 作用 |
| --- | --- |
| 指纹精确到类型 + 访问掩码 | 只碰 `Process/0x1400` 与 `Token/0x8`，不会动 Thread、Event、File、Section 等关键句柄；正常 `Process/0x1000`（查询有限信息）等其它掩码不在范围 |
| 启动基线永久豁免 | `start()` 首次扫描到的同指纹句柄只记录、永不关闭；泄漏 25 秒后才开始，基线理论上不含泄漏句柄（实测 `baselineProtected: 0`） |
| 老化 45 秒 | 新打开的句柄至少经历两个扫描周期才可清理；输入法若短期持有后自行关闭，会从跟踪表消失，不会被误关 |
| 双类型同时达阈值 64 | 必须同时存在大量成对 Process 与 Token；只出现单类或数量很小（例如测试探针、瞬时查询）一律不清理 |
| 每轮上限 2048 | 避免单次停顿过久；正常泄漏速率约 480 对/30 秒，远低于上限 |
| 关闭后立即 forget | 防止关闭后的句柄号码马上被系统复用，新合法句柄错误继承旧“年龄” |
| 原生调用容错、平台判断 | 非 Windows 或无 koffi 不启用；`sweep` 错误只写一次 `handle-guard-error`，不影响主流程 |
| 可禁用 | `PROMPTVAULT_DISABLE_HANDLE_GUARD=1` 完全停用，便于用户/A-B 排查 |

## 5. 验证数据

### 5.1 自愈前后对比

| 测试 | 时长 | 句柄数量 | 界面/进程 |
| --- | ---: | --- | --- |
| 修复前打包版无干预（`_soak/latest`，独立副本，--dev 调试端口仅用于采样） | 约 904 秒（15 分钟） | 主进程从约 1,000 → 30,273（整棵进程树 30,867），全程单调增长 | 仍存活、Responding=True；诊断日志无崩溃记录，说明“自动关闭”未在该次无头浸泡中复现，但泄漏已严重且持续 |
| 修复前最小 Electron / Notepad / charmap 对照 | 28–47 秒 | Electron 约 +600；Notepad 298→1,004；charmap 311→805（Process 554 + Token 554） | 与业务代码无关，所有 GUI 进程一致泄漏 |
| 修复后开发态 171 秒 | 171 秒 | 锯齿波动：如 t80=2,873 → t90=3,195 → t100=3,233（清理生效）；t121=3,877 → t131=3,094；t151=3,736 → t161=2,655 | 5 个进程稳定，窗口/渲染/CDP 正常，WS 约 170–175 MB，不再线性失控 |
| 修复后打包版实测（dist/win-unpacked，带远程调试仅作验证） | 至少 130 秒+ | 约 t90 首次 `handle-guard-closing eligible=274, closed=274`；约 t150 `eligible=966, closed=966, failed=0`；之后在约 3,000–4,000 间随清理锯齿波动 | 两个页面 target（主界面/悬浮球）正常，进程 Responding=True；诊断显示 `packaged:true` 且 guard started/cleaned 事件齐全 |

> 时长说明：修复后的 15 分钟以上长跑数据见本文件末尾“最终验收”一节；它验证了清理循环长期有界。

### 5.2 自动化

| 验证 | 结果 |
| --- | --- |
| `npm run test:guard`（Windows 真实 Win32 API） | **6 passed, 0 failed**；原生用例实际打开 160 个同指纹句柄并全部关闭，关闭后泄漏计数归零 |
| `npm run typecheck` | 退出码 0（`src/handle-guard.js` 在内的全部 src 均通过） |
| 针对改动 ESLint / 全仓 `npm run lint` | 0 errors（既有 39 个 warning），新增文件无告警 |
| `npm run lint:tools` | 71 个脚本 0 语法错误 |
| 相关测试子集 `node tools/run-all.js test-v072.js test-audit.js test-sync.js test-handle-guard.mjs test-diagnostics.mjs` | **5/5 套件通过**，约 103 秒 |
| 打包态 OCR / 帮助手册 回归 | 对重新构建的包复验（见最终验收节） |

## 6. 给用户的建议

- 更新到包含本修复的 v0.7.2 精简包即可；原有 `PromptVault-data` 可原样保留（本次不迁移数据）。
- 若方便，同时把万能五笔输入法升级到最新版，或临时切换到系统微软拼音观察：若切换后句柄不再高速增长，说明输入法本身仍有缺陷；PromptVault 的守护仍会兜底清理。
- 若需排障可查看 `PromptVault-data/logs/diagnostics/diagnostics.log` 中 `handle-guard-started / closing / cleaned / error` 事件；设置环境变量 `PROMPTVAULT_DISABLE_HANDLE_GUARD=1` 可禁用守护做对照。
- 注意：句柄守护只针对本机已确认的 Process/Token 泄漏指纹，不会清理其它类型资源；不应把 `handle-guard-error` 忽略——若出现应反馈诊断日志。

## 7. 最终验收

验收日期 2027-01-01，以下均为最终源码与最终构建实测。

### 7.1 修复后长跑

- 修复后开发态实例（带守护）从 20:21:48 连续运行到 20:37:51，**15 分 33 秒**，主进程始终存活、窗口正常响应。
- 结束时主进程句柄 **3,222**，working set 41.3 MB、private 59.4 MB。整段呈有界锯齿：每次清理前升到约 2,600–4,000，清理后回落，不再线性累积。
- 诊断日志记录 **29 次 `handle-guard-cleaned`**，累计关闭 **28,087** 个泄漏句柄，`failed=0`，单次 eligible 最多 1,417 个；未出现 `handle-guard-error`、脚本错误或 `child-process-gone`。
- 对照：修复前同机无守护实例 15 分钟主进程句柄升到 **30,273**（总句柄 30,867），仍呈线性增长。长时间实验结束由测试人员主动终止，并非软件退出。

### 7.2 最终构建与静态门禁

| 项目 | 最终结果 |
| --- | --- |
| `npm run lint` | 0 errors，39 个原有 warning |
| `npm run typecheck` | 退出码 0 |
| `npm run lint:tools` | 71 个脚本，0 个语法错误 |
| `npm run test:guard` | **6/6 通过**（含 160 个真实同指纹句柄全部清除、启动基线豁免、句柄号复用重新计时） |
| `npm run sbom:check` | PASS：129 个组件、130 条依赖关系 |
| 构建 | `electron-builder --win dir --x64` 退出码 0；最终 `app.asar` 54,077,282 字节；`koffi.node` 位于 `resources/app.asar.unpacked/node_modules/@koromix/koffi-win32-x64/win32_x64/` |
| 打包态 OCR | `verify-ocr-packaged.js`：**18 passed, 0 failed** |
| 打包态帮助手册 | `verify-help-packaged.js`：**7 passed, 0 failed** |

### 7.3 打包态守护实测

- 从最终 `dist/win-unpacked/PromptVault.exe` 启动，诊断记录 `handle-guard-started`（baselineProtected=0），随后 4 次 `handle-guard-cleaned`：分别关闭 **274、966、964、964** 个，`failed` 均为 0，错误事件 0。
- 观测结束（启动后约 3 分钟）进程仍存活、响应正常，两个页面（主窗/悬浮球）可访问。说明 ASAR 内主进程能加载解包出来的 koffi 原生模块并实际清理。

### 7.4 最终交付包

| 项目 | 值 |
| --- | --- |
| 分发包 | `dist/PromptVault-0.7.2-免安装目录版-精简版.zip` |
| zip 大小 | **218,964,582 字节（208.8 MiB）**，231 个文件 |
| 解压目录大小 | **490,768,969 字节（468.0 MiB）**，231 个文件 |
| SHA-256 | `766b0674b619b45ef388294b69748fbe77959bde0e3f57395b7c791db30adbd2` |
| zip 内运行数据 | 无 `PromptVault-data`；首次启动重新初始化 |

最终 zip 已独立解压到全新目录，再从解压出的 EXE 运行打包态回归：OCR 18/18、帮助手册 7/7 全部通过。交付 zip 与同名 `.sha256` 校验文件均在 `dist/`。

> 说明：本修复定位并消除了已证实的句柄泄漏根因（同时保留输入法侧升级建议）。修复前独立实例在 15 分钟内未出现进程消失，因此不能把用户描述的“自动关闭”归因于已观测到的某条崩溃堆栈；本交付解决的是可重复测量的资源耗竭风险。
