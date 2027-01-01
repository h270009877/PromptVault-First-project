# PromptVault 手动测试清单

适用于 v0.8.0 及之后的发版前检查、启动链路/依赖升级后的抽查。自动化回归不能替代人工确认界面观感与实际安装体验；本清单把两者串起来，重点补充**启动时间 / 内存基准**和最终分发包的烟雾验证。

> 每次执行请先复制一份记录：日期、提交/分支、Windows 版本、机器配置、执行人。带 `[ ]` 的项目逐项勾选；不适用的项目写 N/A 并说明原因。涉及临时数据的自动脚本不会读写你的真实 `PromptVault-data/`，手动启动软件则会正常读写软件目录下的数据，请先备份。

## 1. 发版前自动化基线

- [ ] 在干净环境执行 `npm ci`（不要跳过 Electron / 原生模块安装脚本）。
- [ ] `npm run lint`：0 error（允许仓库既有的非阻断 warning）。
- [ ] `npm run typecheck`：TypeScript `checkJs` 门禁通过（仅静态检查，不产出编译文件）。
- [ ] `npm run lint:tools`：全部工具脚本语法/引用检查通过。
- [ ] `npm run test:unit`：纯 Node 单元/静态测试全部通过。
- [ ] `npm run test:diagnostics` 与 `npm run test:resilience`：诊断日志状态机、真实渲染进程崩溃后的自动重载/冷却回归通过。
- [ ] `npm run test:guard`：6/6 通过（Windows 上应看到 `HANDLE_GUARD_NATIVE_CLOSES_SYNTHETIC_LEAKS`，真实打开并清除 160 个同指纹句柄；非 Windows 原生项 SKIP）。
- [ ] `npm run sbom:check`：CycloneDX 生产依赖清单与 lockfile 一致。
- [ ] 全量回归 `npm test`：53+ 个套件全部 PASS、退出码 0；完整日志在 `tools/_run-all.log`。完整跑约 15 分钟，发版前必须；日常小改可先跑相关子集：
  - 本次 P2 重点：`node tools/run-all.js test-v041.js test-trash.js`（也可 `npm test -- v041` / `npm test -- trash`）。
- 全量覆盖率（夜间任务同一入口）：`npm run coverage:e2e -- --fail-on-coverage --min-lines 85`，确认退出码 0（全部测试通过且总行覆盖率 ≥ 85%），`coverage/index.html`、`coverage/lcov.info`、`coverage/coverage-summary.json` 已生成；临时只跑冒烟子集可追加脚本名（如 `-- test-v072.js test-audit.js test-sync.js`），子集不启用阈值。
- [ ] 记录结果：`日期 / 总套件数 / 通过数 / 用时 / 失败项（应为空）`。
- [ ] 若改动过依赖：确认 `npm audit --omit=dev` 为 0 漏洞、`tools/test-audit.js` 15/15 通过、`THIRD-PARTY-NOTICES.md` 与锁文件一致。

## 2. 启动时间 / 内存基准（P2，每次发版或涉及启动链路时执行）

基准脚本：`tools/bench-startup.js`，命令 `npm run bench:startup`。

- 脚本每次都用**全新的 Electron 进程 + 系统临时目录里的独立 userData**（测完自动清理），不碰真实数据。
- `startupMs`：Electron 进程创建 → 主界面 `boot()` 完成、渲染层派发 `pv:booted`（可交互）。同时输出 `appReadyMs`、`domReadyMs`、`didFinishLoadMs`，便于判断慢在 Electron 初始化、页面加载还是 boot。
- `visibleMs`：进程创建 → `showMain()` 后主窗口完成两个真实绘制帧（首次可见）。
- 内存：启动完成、首次可见帧后的瞬时快照。`totalWorkingSetMB` 是全部 Electron 进程（Browser/GPU/Utility/两个 renderer）working set 之和；另列主进程 RSS、主窗口/悬浮球 renderer 的 working set。数值会随机器负载、内存回收波动，**不是硬性门禁**，请用多次中位数做同机趋势对比。
- 这是开发态启动基线（Node 调度 `node tools/bench-startup.js`，由 Electron 以 worker 参数启动 `src/main.js` 自检模式并加载工作区源码），不包含安装器步骤，也不要拿它和打包版首次解压启动的绝对值比较。

操作步骤：

1. [ ] 关闭正在进行的构建、全量测试、视频会议等占 CPU/内存的程序；笔记本接通电源；相同机器、相同 Windows 电源模式下对比。
2. [ ] 运行默认值（1 次预热 + 3 次正式采样）：

   ```powershell
   npm run bench:startup
   ```

   或发版记录用更稳的 5 次正式采样并把 JSON 存档：

   ```powershell
   npm run bench:startup -- --runs 5 --warmup 1 --out docs/benchmarks/startup-YYYY-MM-DD.json
   ```

   可选参数：`--runs 1..20`、`--warmup 0..5`、`--json`（只输出 JSON）、`--out <文件>`（写完整的分阶段/各进程明细）。也可以直接 `node tools/bench-startup.js`。退出码 0 = 所有采样成功；参数错误退出 2；采样超时/加载失败非 0。
3. [ ] 检查输出：每次采样都有 `startup`、`visible`、`wall`、`mainRss`、`totalWS`；最终打印「正式采样中位数」。
4. [ ] 把本次中位数填进下方记录表，并在同机与上次基线对比。若 `startupMs` 比同机上一基线慢 **20% 以上**（或 `visibleMs` 有同向明显退化），先在空闲环境重跑；仍可复现则记录异常、排查启动/渲染改动，必要时在测试记录里注明并阻塞发版。内存 `totalWorkingSetMB` / `mainRssMB` 比同机上一基线持续高 20% 以上同样复查（先排除机器上其他进程与偶发 GC）。这只是人工异常调查线，脚本不自动判失败。
   可用 `npm run bench:compare -- docs/benchmarks/startup-baseline-2027-01-01.json 新采样.json` 自动列差异；需要自动门禁时追加 `--fail-on-regression --max-startup-pct 20 --max-memory-pct 15`（默认仅报告）。
5. [ ] **大数据压力/内存基准**：在空闲机器运行 `node tools/bench-large-data.js --lines 500 --rounds 2 --runs 3 --warmup 1 --out docs/benchmarks/large-data-500.json`。脚本用隔离临时库生成 500 包 / 1000 轮 / 1000 张真实 PNG，输出 `startupMs`、`visibleMs`、`loadAllMs`、`afterLoadAllWS`、`mainRssMB`，不影响真实库。0.8.0 参考值（本机空闲三次样本）：初始全进程 working set 532.9–539.1MB，全量展开 500 卡 561.1MB；`content-visibility:auto` 优化前为 606.2MB（省约45MB/−7.4%），加载全部卡片中位约181.5ms。若 afterLoadAllWS 相比同机基线高 15%+，先重跑排除负载；持续偏高需检查是否误删卡片 `content-visibility` 样式或新增了重型常驻缓存。网格下滚检查卡片高度/滚入后内容恢复、点击/多选/加载更多/详情与截图，确认屏幕外跳过绘制未影响交互。
5. [ ] 确认采样后仓库没有多出 `PromptVault-data/` 或临时文件（`git status --short`）；临时目录由 `_testdir` 清理。

### 2.1 本批参考基线（2027-01-01，Windows x64，本机开发态）

环境：Electron 45.8.2 / Chrome 156.0.8078.159 / Node 24.24.0 / win32-x64 / Intel i7-12700K 20 逻辑核 / 130813 MB 总内存。参数：预热 1 次 + 正式采样 5 次，官方明细见 [`docs/benchmarks/startup-baseline-2027-01-01.json`](benchmarks/startup-baseline-2027-01-01.json)。

| 指标（正式采样中位数） | 实测值 |
| --- | ---: |
| 启动至可交互 `startupMs` | 2178.8 ms |
| 其中 app ready | 1482.8 ms |
| 其中 DOM ready | 1915.8 ms |
| 其中 did-finish-load | 1915.8 ms |
| 启动至主窗首次可见 `visibleMs` | 2309.2 ms |
| 父进程观察的 spawn→结果墙钟 `wallMs` | 2402 ms |
| 主进程 RSS `mainRssMB` | 192.5 MB |
| 主窗口 renderer working set | 129.5 MB |
| 悬浮球 renderer working set | 90.0 MB |
| 全部进程 working set 合计（5 个进程） | 626.3 MB |

当次各采样波动范围（供判读）：`startupMs` 2008.3–2395.8 ms，`visibleMs` 2142.3–2513.8 ms，主进程 RSS 169.9–196.7 MB，总 working set 525.7–648.3 MB。不同机器/负载不要直接定量对比，只比较同一台机器同一模式下的中位数趋势。

### 2.2 手动测试记录表

| 日期 | 提交/分支 | 机器/Windows | Electron/Node | 预热/采样次数 | startupMs 中位数 | visibleMs 中位数 | mainRssMB | totalWorkingSetMB | 与上次同机基线对比/备注 |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| 2027-01-01 | 工作区（P2 完成时） | i7-12700K / Windows x64 | 45.8.2 / 24.24.0 | 1 / 5 | 2178.8 | 2309.2 | 192.5 | 626.3 | 本批参考基线 |
|  |  |  |  |  |  |  |  |  |  |

## 3. 安装与启动体验（打包版）

- [ ] 将最终 zip 解压到**有写入权限、路径可含中文/空格**的普通目录（例如桌面），不要直接在压缩包里运行。
- [ ] 首次启动：出现悬浮球，不弹错误框；在软件目录下生成 `PromptVault-data/`；等待几秒后无「Not found」「Cannot find module」等控制台/对话框错误。首次加载可能比开发基准慢（杀软扫描、解压缓存），不计入第 2 节同一基线。
- [ ] 点击悬浮球打开主窗口；主界面正常显示，无透明/白屏；关闭窗口（右上角 ×/Alt+F4）后进程从任务管理器退出。
- [ ] 再次启动速度明显快于首次（系统文件缓存），数据仍在；「保持后台常驻」收起/托盘/再次打开正常。
- [ ] 顶栏「帮助」打开离线操作手册（新窗口，版本标题正确），关闭帮助不影响主窗口。
- [ ] 顶栏版本号/「检查更新/更新说明」符合当前版本，无重复弹旧版本说明。
- [ ] 托盘右键菜单、悬浮球拖动位置、快捷键（按手册列出的）能正常响应。

## 4. 核心功能抽查

- [ ] 新建素材包：添加第一条提示词（标题、正向、负向、模型参数），保存后左侧列表、卡片与详情同步显示。
- [ ] 编辑素材包/新增轮次，修改正文与标签；关闭重开后内容仍在；历史版本差异对比能打开、能切回。
- [ ] 文件夹/标签：新建、重命名、删除、按文件夹/标签筛选；搜索（关键词/语义模式）与排序正常；无结果空态正常。
- [ ] 多选模式：勾选/全选/清空/批量移动文件夹/批量加标签/删除；完成后卡片数量与统计一致。
- [ ] 删除与回收站：删除前弹确认可取消；移入回收站后从主列表消失，回收站可查看/恢复/彻底删除；清空回收站后磁盘图片同步清理。
- [ ] 暂存/草稿：从图片或剪贴板收录、编辑草稿、再转成正式素材包；取消/放弃草稿不残留。
- [ ] 复制/导出：复制提示词、复制为 JSON/文本、导出分享 HTML 或 Markdown、导出 ComfyUI 工作流可成功；外链仅 http/https 打开。
- [ ] 变量模板：插入变量、变量高亮/自动匹配、填值预览、保存后不丢；「提示词拆解台」能打开并与主界面交换文本。

## 5. 图片与 OCR

- [ ] 导入/粘贴图片到输出图或参考图；缩略图/详情/灯箱显示正常，GBK 场景下中文文件名与路径正常显示。
- [ ] 图片池拖动排序、设为封面/输出/参考、删除单图；轮次切换后图片归属正确。
- [ ] 灯箱旋转 90°、鼠标滚轮缩放、拖动平移、裁切框选择和「适合 1:1」/重置正常；保存后打开图片方向正确。
- [ ] 对含中英文的截图执行 OCR：识别结果包含预期中文/英文，可复制；断网仍可用（模型与运行时随包内置）。
- [ ] 大图（10 MB+）、竖向长图、透明 PNG 不崩溃，处理有结果或明确提示；取消操作不写坏原图。

## 6. 同步/分享与异常

- [ ] 未开启同步时软件完全本地工作；开启后团队面板显示/开关与底栏状态一致，手动「立即收取/发送」有结果反馈。
- [ ] 将共享目录临时设为不可访问/写入只读文件/放坏 JSON 包：软件给出可理解提示，不崩溃、不产生超大内存占用或损坏本地库。
- [ ] 设置弹窗：行距滑块/默认 10px/恢复默认/完成可保存，重开后记住；开发者信息与关于入口可打开。
- [ ] 开发模式按 F12 或启动带 `--dev` 查看控制台：主流程操作无未捕获异常/红色报错（除预期被拒绝的恶意外链等测试输入）。

## 7. 打包与体积复核

- [ ] `dist/win-unpacked/PromptVault.exe` 存在并能启动；zip 解压目录不含 `PromptVault-data/`、测试日志、`_tools/`、`coverage/`、`preview/`、`node_modules/` 开发依赖源码。
- [ ] `node tools/verify-ocr-packaged.js dist/win-unpacked/PromptVault.exe`：18/18 通过（真实中文 OCR、量化模型来自 unpacked、仅 win32-x64 CPU 后端）。
- [ ] `node tools/verify-help-packaged.js dist/win-unpacked/PromptVault.exe`：7/7 通过。
- [ ] 记录最终 zip 字节数、解压后字节数/文件数；目标 zip < 300 MB。第三轮句柄守护重建后的交付基线：218,964,582 字节（208.8 MiB），解压 490,768,969 字节（468.0 MiB）/ 231 文件，SHA-256 `766b0674b619b45ef388294b69748fbe77959bde0e3f57395b7c791db30adbd2`。当前包的体积/哈希以最终构建记录为准。
- [ ] 注意：运行上述两项 `verify-*` 脚本会在 EXE 所在目录生成 `PromptVault-data/` 测试数据；**验证完务必删除该目录再重新压缩/分发**，不要把测试数据带进最终包。

## 8. 结论

- [ ] 无阻断缺陷；以上项目未勾选的均已注明 N/A 或例外原因。
- [ ] 手动测试记录、基准 JSON（如有）、最终 zip 大小与 SHA-256 已附在发布记录/交付报告中。

执行人：____________　日期：____________　结论：通过 / 有条件通过 / 阻塞　签名：____________
