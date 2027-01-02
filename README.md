# PromptVault 提示词库

> 面向电商 / 视觉设计师的 **AIGC 提示词与素材包管理桌面应用**（Electron · Windows · 本地优先）。

> 开发者：**jimmy-白石** · GitHub：[@h270009877](https://github.com/h270009877/)

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Windows](https://img.shields.io/badge/Platform-Windows%20x64-0078D6)
![Electron](https://img.shields.io/badge/Electron-45-47848F)

PromptVault 把一个「主线」每次出图迭代存成一个**轮次（素材包）**：正向提示词、负向提示词、成品图（可多张候选）、编辑图、参考图、参数与 seed 全部收在一起；改词后自动与上一轮比对生成「改动清单」，并按豆包 / GPT / 即梦 / LIBLIB / Stable Diffusion / Midjourney / ComfyUI 的调用格式拼好，一键复制。

核心形态：**桌面常驻悬浮球 → 点击弹出主界面**；桌面右侧常驻一个 48px 小圆球，随时唤出。

![主界面](preview/01-主界面.png)

> 示例成图是用 AIGC 生成的小家电实拍风样片，仅用于演示；你自己的图片会**复制进库**保存，素材槽支持随时「换 / 贴 / 拖入」。

## 功能特性

- **轮次版本与自动比对**：每次修改产生 R1 → R2 → … 新轮次，自动生成中文改动清单（`改动 2 处（＋2）· 光线 1 · 色彩 1`）；支持与上一轮对比、回滚、最终定稿、有效 / 无效标记。
- **快速捕获（草稿暂存）**：`Ctrl+N` 打开捕获弹窗，成品图池（8 格，主图 + 候选）与附图片池（编辑图 + 参考图）支持剪贴板粘贴、多选文件、拖入；先入草稿，再一键「转为素材包」。
- **大图预览悬浮工具栏（v0.6.0）**：打开大图后图片正上方出现工具栏——旋转（每次顺时针 90°）、裁切（拖框 + 四角手柄）、缩放三件套（缩小 / 百分比 / 放大 / 适合 / 1:1）、另存为、离线 OCR（Optical Character Recognition，光学字符识别）、打开位置、还原。
- **离线 OCR**：识别图里的中英文文字并自动复制到剪贴板；采用 [RapidOCR](https://github.com/RapidAI/RapidOCR) 的 Node.js 实现 `rapidocr-node` 与 PP-OCRv4 mobile 模型（Apache-2.0，可免费商用），模型约 16 MB **随程序内置，不联网下载**。
- **素材库管理**：文件夹（多级命名分组）、标签（可重命名 / 删除 / 恢复）、关键词与语义同义词搜索、回收站（恢复 / 彻底删除）、变量模板（`{{编辑图}}` 等快捷填充）。
- **导出与分享**：导出素材包、导出 ComfyUI 工作流 JSON、生成单文件只读 HTML 快照（图片内嵌，别人用浏览器直接打开）。
- **可选团队同步 · 团队协作（v0.7.0，v0.8.2 合入偏好设置）**：在「偏好设置 → 参数设置 → 团队同步 · 共享文件夹」里配置共享文件夹位置（局域网共享 / 网盘同步盘，留空＝不启用），纯本机读写、不联网；底栏「团队」直达「偏好设置 → 团队协作」——改「我的署名」、立即收取 / 立即发送我的改动 / 打开共享文件夹；同事共享来的素材包标出「同事共享 · 署名」与详情来源行；对方版本不比本地新但内容不同时只提示「版本不一致，已保留你的版本」；共享目录 `acks/` 自动写签收条，面板里看「我的发送回执」与「团队动态」；一键「导出团队看板」生成只读网页（内嵌缩略图）。
- **补充文件（v0.7.0）**：每轮 / 每条草稿可附任意格式文件，不限个数（每行 4 格，填满自动加一行）、单个 ≤ 2048 MB；每格右上角提供「⤓ 下载（另存为窗口）」与「✕ 删除所选文件」。
- **文字补充多文本框 + 全部下载（v0.7.1）**：编辑轮次 / 快速捕获弹窗「文字补充」右侧「＋ 添加补充」可在第一个文本框后面继续加文本框（可加多个，第 2 个起可「✕ 删除」），多个框之间空一行保存与显示；「补充文件」标题右侧「⤓ 全部下载」选一个文件夹即可一次存下全部补充文件（重名自动加 (2)，不删库里副本）。
- **偏好设置三合一（v0.8.2）**：参数设置、快捷键速查、团队协作合成一个「偏好设置」窗口，左侧三个分类标签、右侧只显示当前面板；顶栏设置 / `?` / 底栏团队分别直达对应分类，支持鼠标与方向键 / Home / End 切换，右上角 ✕、完成与 Esc 关闭整个窗口。原有三项行间距、团队共享文件夹配置、快捷键表和团队收发的控件、快捷键与数据全部保留。三项行间距默认仍为 10px，旧本机记忆的兼容迁移不变；团队自动同步仍与底栏开关联动。
- **只允许一个实例（v0.8.2）**：单实例锁从各自的 `PromptVault-data` 提升为所有安装位置共用的系统临时锁目录；开发目录、不同解压副本与便携版重复启动时只保留第一个实例，后来的进程唤醒原主窗口后退出。自检使用独立临时数据，可并行运行；v0.8.2 之前的旧版本没有接入共用锁，更新后请统一用新快捷方式。
- **检查更新（v0.8.3）**：在「偏好设置 → 参数设置」脚注点「检查更新」，只读查询项目的 GitHub 正式版；发现新版本时可点「打开发布页」由默认浏览器进入官方下载页。不点击就不联网，离线功能完全不受影响。
- **自动更新（v0.8.4）**：发现新版本后脚注出现「下载并更新」：确认后从 GitHub 官方发布下载免安装包（约 209 MB）→ 校验 SHA-256 → 解压 → 自动重启并替换程序文件；`PromptVault-data`（提示词、素材、团队配置）完整保留。下载中显示百分比进度并可点「取消」；替换失败自动回滚并重新打开旧版本。只支持 Windows x64 免安装目录版；未签名导致的首次 SmartScreen 提示不变。
- **弹窗防意外退出（v0.8.5）**：所有弹窗（快速捕获、编辑轮次、偏好设置、剪贴板盒子池、新建文件夹、历史版本等）点到窗口外空白不再关闭，改为弹窗连续抖动警示 5 秒并给出提示；退出弹窗只认明确动作——右上角 ✕、弹窗内「取消 / 完成」等按钮、按 Esc，或关闭整个窗口（Alt+F4 / 任务栏关闭）。
- **数据安全**：所有数据在程序目录的 `PromptVault-data/` 内；原子写入、每日备份（保留 7 份）、损坏自愈、写入失败明确提示；**运行期不往程序目录外写文件**。
- **纯本地、零遥测**：没有后端账号、没有统计上报；只有用户主动「打开来源链接 / 检查更新」才访问网络，启动、后台与常规编辑均不发请求。

## 界面速览

| 大图预览悬浮工具栏 | 裁切模式 |
|---|---|
| ![悬浮工具栏](preview/v0.6.0-01-toolbar.png) | ![裁切模式](preview/v0.6.0-02-crop.png) |

| 轮次对比 | 快速捕获 |
|---|---|
| ![轮次对比](preview/02-轮次对比.png) | ![快速捕获](preview/11-快速捕获-成品图池与预览.png) |

| 依次粘贴 | 只读分享快照 |
|---|---|
| ![依次粘贴](preview/03-依次粘贴.png) | ![只读分享快照](preview/06-只读分享快照.png) |

更多截图见 [`preview/`](preview/) 目录（含悬浮球、草稿、编辑弹窗、回收站等各版本界面）。

## 快速开始

### 直接使用（Windows 免安装目录版）

1. 到 [Releases](../../releases) 下载 `PromptVault-<版本>-免安装目录版.zip` 并完整解压到任意可写文件夹（如 `D:\Apps\` 或桌面）。
2. 双击文件夹里的 `PromptVault.exe`，桌面右侧出现悬浮球，单击弹出主界面。
3. 首次运行 Windows 可能提示「已保护你的电脑」——点「更多信息 → 仍要运行」（本项目未购买代码签名证书，属正常提示）。
4. 数据就在同目录的 `PromptVault-data/` 里；升级或换电脑时整个文件夹一起复制即可。

> 要求：Windows 10 / 11（x64）。请勿只把 `PromptVault.exe` 单独拖走，它依赖同目录的 `resources/`、`locales/` 等文件。

### 从源码运行

需要 Node.js 24 或更高版本（Windows x64；rapidocr-node 要求 Node 24）：

```bash
git clone https://github.com/h270009877/PromptVault-First-project.git prompt-vault
cd prompt-vault
npm ci
npm start          # 启动软件；也可双击项目根目录的 启动PromptVault.bat
```

打包为免安装目录版（输出在 `dist/`）：

```bash
npm run dist       # electron-builder --win dir --x64
```

## 大图预览悬浮工具栏

在右侧详情点「预览大图」打开图片后，图片正上方出现一条胶囊形悬浮工具栏（鼠标悬停有文字说明）：

| 按钮 | 作用 | 快捷键 |
|---|---|---|
| 旋转 | 每点一次**顺时针旋转 90°**（转满 4 次回到原图方向） | `R` |
| 裁切 | 进入裁切模式：在图上拖出保留区域，拖四角手柄调大小、框内拖动移动，点「确认裁切」生效 | `C` |
| − / 百分比 / ＋ | 缩放三件套：缩小、显示当前百分比、放大；滚轮以**鼠标指针位置为锚点**缩放（10%–800%） | `-` / `+` |
| 适合 | 整张图完整显示（恢复「适合窗口」） | `0` |
| 1:1 | 按原始像素显示，适合检查细节 | `1` |
| 另存为 | 弹出系统保存窗口，自己选位置另存（PNG / JPEG；默认落在 `PromptVault-data/exports/`） | — |
| OCR 识别 | 离线识别图中文字并**复制到剪贴板**（有旋转 / 裁切时识别当前画面） | — |
| 打开位置 | 打开图片所在文件夹并选中文件 | — |
| 还原 | 放弃旋转 / 裁切，恢复库里原图（做过编辑才出现） | — |

- **原图永远不动**：旋转、裁切只在预览内存中生效，不写回素材库；要保留结果请用「另存为」。没编辑直接另存，就是把原图原样复制到你选的位置。
- **缩放与翻页互不打扰**：只有处于「适合」状态时左右才出现上一张 / 下一张热区；放大或 1:1 后热区收起、改为按住拖动平移；双击图片在「适合」与「1:1」间切换。
- **裁切模式**：周围压暗、只亮出选框，右下角实时显示裁切后的像素尺寸；裁切中 `←` `→` 不翻页，`Esc` 先退出裁切（再按一次才关闭大图），`Enter` 等于确认裁切。
- 出现过的临时改动在切图或关闭预览后不保留；OCR 结果只写入剪贴板，不写入数据库。

## 使用指南

> 完整操作手册（界面、流程、快捷键、FAQ）：[docs/PromptVault-操作手册.html](docs/PromptVault-操作手册.html)，浏览器打开即可阅读，支持 Ctrl+P 打印为 PDF；由 `npm run manual` 自动生成。软件内也可以直接看：点顶栏的「**帮助**」按钮，会在独立窗口打开这份手册（离线内置，随程序一起打包，不联网）。

**三步工作流**：

1. **进**：`Ctrl+N` → 成品图池贴成品图 → 填正向词 / 负向词 → 附图片池贴编辑图 / 参考图 → 存入草稿 → 「转为素材包」成为 R1 → 需要时再补图片槽（参考图上限 7、成品图上限 8）。
2. **用**：右侧「调用到」选工具 → 「复制整包」；或「依次粘贴」按进度条 `Ctrl+Shift+V` 逐个粘贴；图片槽按住可直接拖进目标软件。
3. **改**：编辑弹窗改词 → 「存为新轮次（自动对比）」→ 查看改动清单 → 对比弹窗决定「选为最终定稿」或「回滚」。

**快捷键**：

| 键 | 作用 |
|---|---|
| `Ctrl+N` | 快速捕获 |
| `Ctrl+K` | 聚焦搜索 |
| `Ctrl+Shift+V` | 依次粘贴队列的下一项（焦点不在输入框时） |
| `Ctrl+Alt+Space` | 全局唤起 / 收起主界面 |
| `Esc` | 关弹窗 → 结束队列 → 收起主界面 |
| `R` / `C` / `+` `-` / `0` / `1` / `Enter` | 大图预览：旋转 / 裁切 / 缩放 / 适合 / 1:1 / 确认裁切 |

**调用格式**（`src/templates.js`）：

| 工具 | 复制整包的内容 | 依次粘贴队列 |
|---|---|---|
| 豆包 | 一段对话式描述：画面 + 不要出现 + 要求 | 整包（1 项） |
| GPT / CODEX | 指令式：请生成一张电商产品图 + 画面 + 避免 + 参数 | 整包（1 项） |
| 即梦 | `正向提示词：… 负向提示词：… 参数：比例 3:4 · …` | 正向词 / 负向词 / 参数（3 项） |
| LIBLIB / SD | `Prompt:` / `Negative prompt:` / `Steps: .., CFG scale: .., Sampler: .., Size: WxH, Seed: ..` | 正向 / 负向 / 参数行（3 项） |
| Midjourney | `正向词 + 参数串`，负向自动并入 `--no a, b` | 整包（1 项） |
| ComfyUI | 选 ComfyUI 后点「导出工作流」：导出 JSON 并复制到剪贴板（可粘贴到画布） | 正向词 / 负向词 / 参数 |

## 数据与隐私

- 数据固定保存在**程序所在文件夹**的 `PromptVault-data/`（开发环境为项目根目录下同名目录）：
  - `data.json`：总账 / 索引（文件夹、主线摘要、素材索引、草稿、分享快照、回收站指针）；
  - `library/packs/<素材包ID>/pack.json`：单个素材包的完整档案（轮次、提示词、参数、改动清单）；`library/manifest.json`：轻量清单；`library/trash/`：回收站；
  - `assets/images`、`assets/thumbs`：入库原图与缩略图（按哈希前两位分桶）；`files/`：补充文件副本；`exports/`：默认导出与另存位置。
- 详细数据结构、模块划分与 IPC 通道见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
- **本地优先**：OCR 模型与运行时全部内置；启动、后台任务与常规编辑不发网络请求、不做遥测；「团队同步」只读写你配置的共享文件夹；仅用户点击外链或「检查更新」才访问网络。
- 备份 / 换电脑：退出软件后复制整个 `PromptVault-data/`（或整个程序文件夹）即可。

## 项目结构

```
prompt-vault/
├── package.json / package-lock.json
├── README.md · CHANGELOG.md · LICENSE · CONTRIBUTING.md · CODE_OF_CONDUCT.md · SECURITY.md
├── THIRD-PARTY-NOTICES.md     # 第三方开源组件声明（自动生成）
├── THIRD-PARTY-CODE.md        # 功能里用到的 GitHub 开源代码 / 模型清单与版权声明原文
├── eslint.config.mjs          # ESLint（代码检查）扁平配置
├── 启动PromptVault.bat         # 开发目录启动脚本（Windows）
├── docs/                      # 操作手册、架构文档、历史归档
├── assets/                    # 应用图标、演示种子素材（seed）
├── preview/                   # 界面截图（README 引用）
├── tools/                     # 自检脚本、打包验证、测试夹具、声明生成脚本
└── src/
    ├── main.js                # 主进程：窗口 / 托盘 / 快捷键 / IPC / 文件夹对话框
    ├── preload.js             # window.pv：白名单 IPC 桥（统一错误信封）
    ├── share-preload.js       # 只读分享页的最小权限桥
    ├── store.js               # 数据层 CommonJS 兼容门面（require('./store/index.js')，对外 API 不变）
    ├── store/                 # 数据层原生 ES Module：base / state / persistence / library / catalog / rounds / sharing / sync
    ├── datadir.js             # 数据目录定位与旧数据只读迁移
    ├── diff.js                # 中文片段级差异对比 + 改动方向规则
    ├── templates.js           # 各工具调用模板与 ComfyUI 工作流
    ├── imgedit.js             # 预览内旋转 / 裁切 / 编码（Electron nativeImage）
    ├── ocr.js                 # 离线 OCR 引擎封装（rapidocr-node 懒加载单例）
    ├── ocr-models/            # PP-OCRv4 mobile 模型与 Apache-2.0 许可文本
    └── renderer/              # 界面层：index.html / app.css / app.js 等（无打包器）
        ├── app.js              # 主界面入口（原生 ES Module：装配 hooks → init* → boot）
        ├── app/                # 主界面按职责拆分的 9 个 ES Module（core / gallery / dialogs / sync / browsing / editor / media / capture / shell）
        ├── ball.html / ball.js         # 悬浮球
        ├── share.html / share.js       # 只读分享页
        ├── keywords.js / search-core.js / collect-core.js
        └── splitter/                   # 内嵌「提示词拆解台」（pvsplitter:// 本地协议）
```

## 开发与测试

```bash
npm run lint         # ESLint 静态检查
npm run typecheck    # TypeScript checkJs 渐进类型门禁（noEmit，不引入编译步骤）
npm run test:unit    # 纯 Node 单元测试（几秒）
npm run test:diagnostics # 诊断日志/崩溃恢复状态机（纯 Node）
npm test             # 全量自检（Electron 真实窗口 + Node 单测，约 15 分钟）
npm test -- v060     # 只跑文件名含 v060 的自检
npm run test:resilience # 渲染进程崩溃后自动重载/冷却抑制的真实 Electron 回归
npm run test:guard   # 主进程句柄守护：指纹/老化/基线安全纯逻辑 + 真实 Win32 句柄清理回归
npm run bench:startup  # 启动时间/内存基准（临时 userData；默认 1 次预热+3 次采样，可加 -- --runs 5 --out 文件）
npm run bench:compare -- docs/benchmarks/基线.json 新采样.json # 对比基准；加 --fail-on-regression 可按阈值返回非零
npm run coverage:e2e   # 全量自动发现测试 + V8 覆盖率（HTML/lcov/summary，产物在 coverage/）
npm run coverage:e2e -- --fail-on-coverage --min-lines 85 --min-branches 70   # 行 / 分支覆盖率门禁
npm run test:update-check # 更新查询的 SemVer、只读请求、恶意响应、超时与签名就绪纯 Node 回归
npm run release:sign-check # 只读检查发布签名凭据是否就绪（绝不打印密钥）；正式发布可用 release:sign-require
npm run sbom           # 生成 CycloneDX 1.5 生产依赖 SBOM（docs/sbom.cdx.json）
npm run sbom:check     # CI 校验 SBOM 与 lockfile 一致
npm run notices      # 依赖变化后重新生成 THIRD-PARTY-NOTICES.md
npm run manual       # 重新生成操作手册 docs/PromptVault-操作手册.html（快捷键 / 工具栏自动取自源码）
npm run dist         # 打包 Windows x64 免安装目录版
```

- 自检脚本在 `tools/` 下，**每次使用系统临时目录里的独立数据目录与隔离同步目录**，不碰你正在用的 `PromptVault-data/`；完整日志写到 `tools/_run-all.log`。
- 打包产物验证（可选）：`node tools/verify-ocr-packaged.js`（打包后 EXE 内 OCR 端到端）、`node tools/verify-help-packaged.js`（打包后 EXE 点顶栏「帮助」真实打开离线手册）、`node tools/verify-containment.js`（程序目录外零写入）。
- 发版前的人工检查、启动/内存基准的读法与记录表见 [docs/MANUAL-TEST-CHECKLIST.md](docs/MANUAL-TEST-CHECKLIST.md)。基准脚本 `tools/bench-startup.js` 每次拉起全新 Electron 进程并自动清理临时数据，输出启动各阶段中位数、主进程 RSS 和全部进程 working set；本批实测明细在 `docs/benchmarks/`。
- 自动化稳定性：`test-v041.js`（图片池）与 `test-trash.js` 已由固定等待/2px 容差改为事件与布局事实驱动（`tools/_e2e-events.js`、产品 `pv:booted` 就绪事件），不再依赖 `sleep` 猜时机。
- 稳定性与供应链：主进程写滚动 JSONL 诊断日志（位于 `PromptVault-data/logs/diagnostics/`，只记事件与受控长度错误摘要，不记录素材/剪贴板内容）；渲染进程异常退出后自动重载（30 秒冷却，避免崩溃循环），详见 [架构说明](docs/ARCHITECTURE.md)。GitHub Actions 的 `ci.yml` 在每次 PR 上执行 lint、typecheck、单元/诊断测试、工具语法和 SBOM 校验，并跑全量 E2E + 覆盖率门禁（总行覆盖率 ≥ 85%）；夜间任务同样跑全量 E2E、采集并门禁覆盖率。
- Windows 长时稳定性：针对本机万能五笔 TSF 注入造成的自身 `Process(0x1400)` / `Token(0x8)` 句柄泄漏，主进程内置 `src/handle-guard.js` 守护（30 秒扫描；只清启动基线之后、存活满 45 秒且两类各自达到 64 个的精确指纹句柄，关闭后 forget 防号码复用）。诊断日志记录 `handle-guard-*` 事件；`PROMPTVAULT_DISABLE_HANDLE_GUARD=1` 可停用。完整取证与实测见 [docs/BUGFIX-2027-01-01-HANDLE-GUARD.md](docs/BUGFIX-2027-01-01-HANDLE-GUARD.md)。
- 开发约定、提交规范与 PR 清单见 [CONTRIBUTING.md](CONTRIBUTING.md)；架构说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 已知限制

- 仅提供 Windows x64 免安装目录版；0.8.0 起提供可下载的 GitHub Release。未购买代码签名证书，EXE 未签名，首次运行仍可能有 SmartScreen 提示；发布工具可检查签名凭据并验签，但本机无凭据时绝不冒充已签名。v0.8.4 起内置自动更新：仅在用户点击「检查更新」→「下载并更新」并在确认框点「立即更新并重启」后才下载与替换（不做后台静默更新），同时保留「打开发布页」手动下载通道；详见 [docs/RELEASE-0.8.4-2027-01-02.md](docs/RELEASE-0.8.4-2027-01-02.md)。
- 语义搜索是「同义词表 + 命中打分」，不是向量检索；改动方向判定基于关键词规则。
- OCR 对复杂排版、手写体、艺术字识别率会下降。
- 导出 ComfyUI 工作流是最小文生图模板（Checkpoint → CLIP 编码 ×2 → EmptyLatentImage → KSampler → VAE 解码 → 保存图像），图片槽尚未自动接成 LoadImage 节点；模型节点需替换为常用 Checkpoint。
- 大型素材库建议保持单个筛选结果数百包；v0.8.0 对屏幕外卡片启用 `content-visibility:auto`，500 包实测全量展开后 working set 降低约 45 MB。完整基准数据与 release 说明见 [docs/RELEASE-0.8.0-2027-01-01.md](docs/RELEASE-0.8.0-2027-01-01.md)。
- 未做：提示词交易市场、自动调用生图接口、团队权限、以图搜图、素材删除界面。

## 开发者

- **开发者**：jimmy-白石
- **联系方式**：GitHub [@h270009877](https://github.com/h270009877/)（<https://github.com/h270009877/>）
- **软件内查看位置**：参数设置弹窗最底部（开发者 · 版本 · GitHub 主页入口）、托盘右键菜单「关于 PromptVault（开发者：jimmy-白石）」、`PromptVault.exe` 右键 → 属性 → 详细信息里的版权栏，以及发布包里的 `使用说明.txt`。
- 本软件以 MIT 许可证开源，版权归 jimmy-白石 所有（见 [LICENSE](LICENSE)）。

## 贡献

欢迎提交 Issue 与 Pull Request！请先阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 与 [行为准则](CODE_OF_CONDUCT.md)。安全问题请按 [安全策略](SECURITY.md) 私下报告，不要公开 Issue。

## 许可证

本项目以 [MIT 许可证](LICENSE) 开源。内置或依赖的第三方组件（Electron、RapidOCR / rapidocr-node、sharp、onnxruntime-node 等）遵循各自许可证：按功能列出的 GitHub 开源代码 / 模型来源与版权声明原文见 [THIRD-PARTY-CODE.md](THIRD-PARTY-CODE.md)，全部运行时 npm 组件见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)，OCR 相关的许可证与 NOTICE 副本放在 `src/ocr-models/`。

## 致谢

- [Electron](https://www.electronjs.org/)
- [RapidOCR](https://github.com/RapidAI/RapidOCR) · [rapidocr-node](https://github.com/OSpoon/RapidOCRNode) · PaddleOCR（PP-OCRv4 模型）
- [sharp](https://github.com/lovell/sharp) · [libvips](https://github.com/libvips/libvips)
- [ONNX Runtime](https://github.com/microsoft/onnxruntime)
