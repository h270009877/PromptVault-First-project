# 架构说明（Architecture）

本文档说明 PromptVault 的进程划分、数据流、存储结构、安全模型与测试方式，供贡献者参考。用户使用说明见 [README](../README.md)，开发流程与规范见 [CONTRIBUTING](../CONTRIBUTING.md)。

## 1. 技术栈与原则

| 项目 | 选型 |
| --- | --- |
| 运行框架 | Electron 45（Chromium + Node.js） |
| 界面 | 原生 HTML / CSS / JavaScript，**无前端框架、无打包器、无 TypeScript** |
| 运行时依赖 | 仅 `rapidocr-node@0.3.4`（离线 OCR）及其传递依赖（onnxruntime-node、sharp） |
| 测试 | 自研轻量自检框架（`tools/`），每个用例启动真实 Electron 窗口 |
| 代码检查 | ESLint 10（`eslint.config.mjs`），CommonJS 为主，界面层为浏览器脚本 |
| 打包 | electron-builder 26，Windows x64 免安装目录版（dir 目标） |

设计原则：

1. **本地优先**：无后端、无账号、无遥测；除用户主动点「打开来源链接」外不发起网络请求。
2. **渲染层不碰文件系统**：所有读写、对话框、图像处理、OCR 都在主进程完成，界面层只通过 `window.pv` 调用。
3. **原图不可变**：素材入库后原图只读；大图预览中的旋转、裁切只改内存副本，另存由用户主动触发。
4. **数据在程序目录内**：运行数据、缓存、日志、崩溃转储全部固定在 `PromptVault-data/`，不留外部文件。

## 2. 进程模型

```
┌──────────────────────────── 主进程（Node.js） ────────────────────────────┐
│ src/main.js      窗口 / 托盘 / 全局快捷键 / 协议 / 文件夹对话框 / IPC 路由  │
│ src/store.js     本地 JSON 库：索引 + 包档案、原子写、备份、回收站、同步     │
│ src/datadir.js   数据目录定位（程序目录/PromptVault-data）与旧数据迁移      │
│ src/imgedit.js   图像旋转 / 裁切 / 编码（Electron nativeImage）             │
│ src/ocr.js       离线 OCR 引擎（rapidocr-node 懒加载单例、串行互斥）        │
│ src/diff.js      中文片段级差异对比与方向规则（纯函数）                     │
│ src/templates.js 各出图工具的调用模板与 ComfyUI 工作流（纯函数）            │
└───────────────────────────────────────────────────────────────────────────┘
            ▲  ipcMain.handle / ipcMain.on（统一 handle() 包装）
            │  失败信封 { __pvError, pvCode }
┌───────────┴────────────── 预加载脚本（隔离上下文） ───────────────────────┐
│ src/preload.js         contextBridge 暴露 window.pv（主窗口 / 悬浮球）       │
│ src/share-preload.js   只读分享窗口的最小权限桥（仅读取快照 + 复制文本）     │
└───────────────────────────────────────────────────────────────────────────┘
            ▲  window.pv（白名单方法，调用失败抛 Error("[PV:code] 说明")）
┌───────────┴─────────────── 渲染层（浏览器） ──────────────────────────────┐
│ index.html + app.css + app.js   主界面（单文件 IIFE，状态 DB + 渲染函数）   │
│ ball.html  + ball.js            桌面悬浮球（48px 透明置顶窗口）             │
│ share.html + share.js           只读快照页                                 │
│ keywords.js / search-core.js / collect-core.js  纯函数（浏览器与 Node 双用）│
│ splitter/                       内嵌「提示词拆解台」：ES Module，无构建步骤  │
└───────────────────────────────────────────────────────────────────────────┘
```

`index.html` 按顺序加载 `keywords.js` → `search-core.js` → `collect-core.js` → `app.js`，页面 CSP 为 `script-src 'self'`（不允许内联脚本）。`splitter/` 是独立页面，通过自定义协议 `pvsplitter://app/…` 在 iframe 中加载（主进程 `protocol.handle('pvsplitter')` 只放行 `src/renderer/splitter` 目录下的白名单静态文件）。

### 启动流程（`src/main.js`）

1. **数据目录先行**：在 `app.ready` 之前把 `userData` / `sessionData` / `logs` / `crashDumps` 指向 `<程序目录>/PromptVault-data`（`datadir.js`）；不可写时弹窗说明并退出，不偷偷回退到 `%APPDATA%`。
2. **单实例锁**：`app.requestSingleInstanceLock()`；再次启动会唤起已运行实例。
3. **安全钩子**：所有 `webContents` 禁止新开窗口、禁止 `will-navigate` 跳转（仅允许自身的 `file://` 页面、`pvsplitter://` 拆解台与操作手册单文件）、拒绝全部权限请求（摄像头 / 定位 / 通知等）。
4. **窗口**：悬浮球窗口（透明、置顶、无边框、可拖动）+ 主窗口（位于悬浮球旁，显示 / 隐藏带动画）；托盘菜单与全局快捷键 `Ctrl+Alt+Space`。
5. **后台任务**：团队同步定时轮询（默认仅在配置了共享目录时读写文件；v0.7.2 起底栏「同步开 / 同步关」关掉后不自动收取、也不自动上传，手动「立即收取」「立即发送我的改动」仍可用）；应用退出时释放 OCR 引擎。
6. **团队同步数据（v0.7.0）**：`sync-config.json` 新增可选字段 `lastSendAt` / `lastSendCount` / `myBundles[≤30]` / `conflicts[≤20]` / `dyn[≤20]`；素材包 `syncFrom = { name, installId, at, action:'added'|'updated' }` 标记同事来源；共享目录 `acks/<包名>__<installId>.json` 为 `pv-ack` v1 签收条（旧版只扫 `pv_` 目录，不受影响）。共享目录里的 `bundle.json` / `manifest.json` / 签收条读取前先看文件大小（v0.7.2：bundle ≤ 64 MB、manifest ≤ 8 MB、ack ≤ 1 MB，超限当坏包跳过），坏文件不会把主进程内存读爆。
7. **本机界面偏好（v0.7.2）**：`localStorage` 键 `pv_ui_prefs_v1` 存三项行间距 `gapPack / gapFinal / gapInbox`（默认都是 10px，范围 0–300）与 `lastSeenVersion`；`gapDefaults10: true` 标记「已是新默认口径」——只有缺这个标记且正好是旧默认 100 / 100 / 10 的本机记忆才会自动迁移到 10px，之后用户主动调成任何值（包括 100 / 100 / 10）都不会再被改。

## 3. IPC 接口（`window.pv`）

`preload.js` 中的 `invoke()` 会把主进程返回的失败信封 `{ __pvError, pvCode }` 转成带 `[PV:code]` 前缀的 `Error` 抛出，渲染层统一解析（`persist` 写入失败、`damaged` 数据损坏等给出中文提示）。主进程侧用 `handle(channel, fn)` 包装，任何异常都转成失败信封，不会让界面层「假装成功」。

| 分组 | 通道（节选） | 说明 |
| --- | --- | --- |
| 数据读取 | `db:get` | 取整个索引 + 包摘要的公开视图 |
| Inbox | `inbox:add` / `inbox:update` / `inbox:remove` / `inbox:promote` | 暂存与「转为素材包」 |
| 轮次 | `round:add` / `round:update` / `round:final` / `round:verdict` / `round:rollback` / `round:slot` / `round:setPools` / `round:addRefs` / `round:addOutputs` | 轮次版本、定稿、有效 / 无效、回滚、图片槽 |
| 主线 | `line:vars` / `line:vars-sync` / `line:star` / `line:meta` | 变量保存、收藏、标题标签等；`line:vars-sync` 为 `sendSync`，页面卸载前兜底保存 |
| 组织 | `folder:*` / `tag:*` / `tag:rules` | 文件夹与标签的增删改恢复 |
| 回收站 | `line:delete` / `line:delete-many` / `trash:restore` / `trash:purge` / `trash:empty` | 删除与清理无引用图片 |
| 素材 | `asset:pick` / `asset:clip` / `asset:drag` / `asset:saveAs` / `asset:reveal` | 选文件、剪贴板、拖出、另存、定位 |
| 大图工具栏 | `lb:rotate` / `lb:crop` / `lb:saveEdited` / `lb:ocr` | 旋转、裁切、编辑后另存、OCR 识别 |
| 补充文件 | `extra:pick` / `extra:import` / `extra:open` / `extra:saveAs` / `extra:saveAll` / `extra:gc` | 编辑弹窗与快速捕获「补充文件」（`files/` 副本）；v0.7.0：不限个数（每行 4 格自动加行）、单个 ≤ 2048 MB，`extra:saveAs` 走系统另存为窗口下载单个副本；v0.7.1：`extra:saveAll` 选一个文件夹批量复制全部补充文件（重名自动 `名字 (2).ext`，库里副本不动） |
| 调用 / 导出 | `pkg:build` / `pkg:queue` / `export:pack` / `export:comfy` | 拼装整包、依次粘贴队列、导出素材包与 ComfyUI 工作流 |
| 分享 | `share:create` / `share:get` / `share:open` / `share:exportHtml` | 只读快照窗口与单文件 HTML 导出 |
| 同步 | `sync:state` / `sync:setUpload` / `sync:setDir` / `sync:pickDir` / `sync:scan` / `sync:state` 事件 | 共享文件夹同步（纯本机文件读写）；`sync:setDir` 保存共享位置（v0.6.3 起可配置，存在 `sync-config.json` 的 `dir`，留空＝未设置），`sync:pickDir` 弹系统文件夹选择框 |
| 团队协作（v0.7.0） | `sync:setName` / `sync:sendNow` / `sync:openShare` / `sync:panel` / `sync:exportBoard` | 团队面板：署名（1–24 字，存 `sync-config.json.name`）、立即发送我的改动、打开共享文件夹、面板数据（冲突 / 发送回执 / 团队动态 / 成员）、导出只读团队看板到 `exports/团队看板-YYYYMMDD-HHmm.html` |
| 剪贴板 / 收集 | `clipboard:write` / `clipboard:read` / `collect:watch-start` / `collect:watch-stop` / `collect:saveImages` | 复制文本、剪贴板盒子池（快捷收录） |
| 应用 | `app:help` / `app:openData` / `app:openExternal` / `win:hide` / `win:quit` / `ball:drag-*` | 打开离线操作手册独立窗口、打开数据目录、外链（仅 `http` / `https`）、窗口控制 |

## 4. 数据层（`src/store.js`）

数据目录采用 **索引 + 素材包档案**（schema v5）：

```
PromptVault-data/
  data.json                     总账索引（format: "pv-index", version: 5）
    folders[]  文件夹登记表 { id, name }
    lines[]    主线摘要（标题、文件夹、标签、定稿/有效、计数等）
    assets[]   图片索引 { id, name, file, thumb, hash, w, h, source, created_at }
    inbox[]    草稿暂存（raw / neg / model / folder / assetIds[≤8] / outputIds[≤8] / extraText / extraFiles）
    shares[]   分享快照 { token, roundId, createdAt, snapshot }
    trash[]    回收站指针 { id, lineId, deleted_at, shares }
  library/
    manifest.json               轻量清单（各包 id / 标题 / 文件夹 / 更新时间和轮数图数）
    packs/<包ID>/pack.json      单包完整档案（format: "pv-pack", version: 1）
      line / rounds[] / assets[]
    packs/<包ID>/images/<素材ID>.<ext>   原图硬链接（与素材池共享，不重复占空间）
    packs/<包ID>/thumbs/<素材ID>.jpg     缩略图
    trash/<包ID>/pack.json      回收站（带 deleted_at）
  assets/images/<xx>/…          入库原图池（按哈希前 2 位分到 256 个子目录）
  assets/thumbs/<xx>/…          缩略图池
  files/                        补充文件副本（每轮不限个数，单个 ≤ 2048MB；v0.7.0 起）
  exports/团队看板-*.html       团队看板导出（v0.7.0）
  exports/                      ComfyUI 工作流 / 另存文件的默认目录
  backup/                       每日备份：data-YYYYMMDD.json（索引）+ lib-YYYYMMDD/（各包 pack.json 正文）
```

`pack.json` 中 `rounds[]` 为不可变快照：`id`、`n`（轮次序号）、`parent_id`、`kind`（base / edit / rollback）、`status`（draft / final）、`verdict`（up / down / null）、`model`、`paramsText`、`seed`、`ar`、`note`、`pos`、`neg`、`extraText`、`extraFiles[]`、`slots{ ref, refs[], product, output, outputs[] }` 与 `diff{ summary, items[], add, del, rep, byDir, fields }`。`ref = refs[0]`、`output = outputs[0]` 是兼容字段；`product` 在界面上叫「编辑图」；`refs` 最多 7 张、`outputs` 最多 8 张。v0.7.1 起 `extraText` 界面支持多个文字补充框：各框内容去首尾空白后按顺序用空行（`\n\n`）拼成同一个字符串存盘，读取时按空行拆回文本框（老数据不需要迁移；详情按段分开显示，分享快照与团队同步照旧用整段文字）。

**可靠性机制**：

- **原子写入**：先写临时文件再 `rename`，避免半截 JSON；所有写操作返回持久化结果，失败把错误信封交给界面提示。
- **每日备份**：每天首次写盘前把当前完整数据备份到 `backup/`（保留 7 份）；`data.json` 缺失或损坏时启动自动回退到最近可用备份并提示用户。
- **损坏隔离**：单个 `pack.json` 损坏时该包标记为只读（`damagedPacks`），不影响其它素材包。
- **旧数据兼容**：`normalizeDB` 自动为旧字段补默认值（如 `inbox.assetId` → `assetIds`、`slots.ref` → `refs`）；v4 单文件库首次打开会先备份再拆分迁移。
- **回收站**：删除整条主线时整个包移入 `library/trash/`；彻底删除 / 清空时清理不再被任何轮次引用的图片副本（用户导入前的原处文件不动）。

**diff 与模板**（纯函数模块，可单独在 Node 中测试）：

- `src/diff.js`：按 `，,、。；;！？换行` 切片段 → 片段数组 LCS 求增 / 删 / 替 → 相邻删增配对为「调整」；整段无标点长句再按连接词二次切分；参数串按 `·` / `--` 切成键值比对。方向判定按规则词库「材质 → 光线 → 色彩 → 构图 → 背景 → 风格 → 主体」，负向字段默认记为「规避项」。
- `src/templates.js`：各工具的整包文案与依次粘贴队列（豆包、GPT、即梦、LIBLIB / SD、Midjourney、ComfyUI），以及 ComfyUI 最小文生图工作流 JSON。

## 5. 渲染层（`src/renderer/app.js`）

单文件 IIFE（立即执行函数），是视图与交互的状态机：

- **数据来源**：启动时 `PV.getDB()` 取回 `DB`，之后每次写操作把主进程返回的最新 `DB` 通过 `setDB()` 写回并触发局部渲染（画廊分页每次渲染 60 张，滚到底加载更多）。
- **全局错误兜底**：`window` 的 `unhandledrejection` / `error` 统一走 `showPvError`，把 `[PV:code]` 错误翻译为用户可读提示。
- **大图预览状态**（v0.6.0）：
  - `lbAssetId`：当前图；`lbEdit = { dataUrl, w, h, rot, cropped }`：预览内的临时编辑结果（不写库）；
  - `lbView = { mode: 'fit' | 'actual', zoom, tx, ty }`：`transform: translate(tx, ty) scale(zoom)`；`fit` 用 CSS `max-width / max-height` 适配视口，`actual`（1:1）取消约束并允许平移；
  - `lbCrop = { rect: { x, y, w, h }（原图像素坐标）, drag }`：裁切选框、四角手柄（nw / ne / sw / se）与框内移动；
  - 滚轮缩放以光标为锚点（`tx' = k·tx − (k−1)·dx`），绝对比例限制在 10%–800%；
  - 热区让位：只有「fit 且 100%」时才显示上一张 / 下一张热区；放大、1:1 或裁切时隐藏热区，避免误翻页；
  - 快捷键：`R` 旋转、`C` 裁切、`+ / -` 缩放、`0` 适合、`1` 原始像素、`Esc` 先退出裁切再关大图、`Enter` 确认裁切。

## 6. 图像编辑与离线 OCR

### `src/imgedit.js`（无第三方图像库）

- `loadImage`：从 `dataUrl` 或文件读入 `nativeImage`；
- `rotateCW`：取 BGRA 位图，按 90° 顺时针重排像素 `dst[H−1−y][x] = src[y][x]`（`Uint32Array` 快路径），宽高互换，上限 1 亿像素；
- `crop`：整数矩形 `nativeImage.crop`；
- `encodeForFile`：按目标扩展名输出 JPEG（质量 92）或 PNG；
- 全部在内存中完成，返回 dataURL，不写原图。

### `src/ocr.js`（RapidOCR，离线）

- 引擎：`rapidocr-node@0.3.4`（Apache-2.0，<https://github.com/OSpoon/RapidOCRNode>）动态 `import()` 懒加载单例，首次识别才初始化；文件头的归属注释列出各第三方项目的版权行（详见 `THIRD-PARTY-CODE.md`）；
- 模型：`src/ocr-models/` 内的 PP-OCRv4 mobile 检测 / 方向分类 / 识别模型与字典（Apache-2.0，约 16 MB，随程序内置）；`autoDownloadModels: false`、`autoDownloadFonts: false`，**不联网**；
- 打包后路径：`unpackedPath()` 把路径里的 `app.asar` 改写为 `app.asar.unpacked`（`asarUnpack` 已解包 `src/ocr-models`、`onnxruntime-node`、`sharp`、`@img`）；
- 并发控制：同一时间只跑一个识别任务（`busy` 互斥），输入上限 80 MB；识别结果多行用 `\n` 连接后由主进程 `clipboard.writeText` 写入剪贴板；
- 退出时 `closeEngine()` 释放原生资源。实测首次识别约 2 秒，热识别约 0.7–0.8 秒。

## 7. 安全模型

| 层面 | 措施 |
| --- | --- |
| 进程隔离 | 所有窗口 `contextIsolation: true`、`nodeIntegration: false`；渲染层无 Node 权限 |
| 接口白名单 | `preload.js` 只暴露业务方法；分享窗口用独立的 `share-preload.js`（只读快照 + 复制文本）；帮助窗口（v0.6.1）不挂 preload、开 `sandbox: true`，只加载 `docs/PromptVault-操作手册.html` 单文件（自带 CSP `default-src 'none'`） |
| 内容安全策略 | 页面 CSP：`default-src 'self'`，脚本只允许同源，图片仅 `self / file: / data:` |
| 导航 | 拒绝新窗口、拒绝非自身页面跳转、拒绝所有权限申请；外链只允许 `http` / `https` 并交给系统浏览器 |
| 本地文件 | 素材路径统一由 `store.js` 校验并限制在数据目录内；不信任渲染层传入的任意路径 |
| 外部协议 | `pvsplitter://` 仅映射 `src/renderer/splitter` 目录，逐段校验不允许 `..` |
| 离线 | OCR 模型与运行时随包分发；无更新检查、无遥测请求 |

## 8. 测试体系

- `tools/run-all.js`：发现并逐个运行 `tools/test-*.js`（由 Electron 启动真实窗口执行）与 `tools/*.mjs`（Node 直接跑纯函数测试），汇总通过 / 失败并写 `tools/_run-all.log`；支持关键字过滤（`npm test -- v060`）与超时（`PV_TEST_TIMEOUT`）。
- `tools/_testdir.js`：为每个自检脚本创建独立的临时 `userData` 目录与隔离的同步目录（`%TEMP%\prompt-vault-tests\`），不碰真实的 `PromptVault-data/`；脚本退出时尽力清理。
- 测试中对系统对话框（`dialog.showSaveDialog`）、`shell.showItemInFolder` 等做打桩，不弹真实窗口；必要时用 `webContents.capturePage()` 截图写到 `preview/`。
- 打包后专项：`tools/verify-ocr-packaged.js` 在真实打包目录里核对 asar / 解包模型并跑 OCR；`tools/verify-help-packaged.js` 通过远程调试协议启动打包 EXE，真实点击顶栏「帮助」确认操作手册能从 `app.asar` 打开；`tools/verify-containment.js` 用外部监视目录验证「程序目录外零写入」。
- 依赖声明：`tools/gen-third-party-notices.mjs` 依据 `package-lock.json` 生成 `THIRD-PARTY-NOTICES.md`，`--check` 模式供 CI 校验；按功能列出的 GitHub 开源代码 / 模型来源、版权声明原文与履行方式见 `THIRD-PARTY-CODE.md`（`tools/test-containment.mjs` 会校验其与 `src/ocr-models/` 许可文件存在）。
- 单元测试：`tools/unit-core.mjs`（diff / 模板 / 搜索 / 收集等纯函数，34 项）。

## 9. 构建与打包

- `npm run dist` 调用 `electron-builder --win dir --x64`，输出到 `dist/`；
- `build.files` 为白名单：`src/**`、`assets/seed/**`、`assets/icon.*`、`docs/PromptVault-操作手册.html`（v0.6.1 帮助窗口的离线手册）、`package.json`；并排除 `onnxruntime-node` 的非 win32-x64 平台二进制与 `sharp-wasm32`；
- `build.asarUnpack`：`onnxruntime-node`、`sharp`、`@img`、`src/ocr-models` 解包到 `resources/app.asar.unpacked`（原生模块与模型文件必须能在磁盘上按路径读取）；
- `devDependencies`（Electron 开发工具链、electron-builder、ESLint）不进入发布包；
- 产物为免安装目录版：`PromptVault.exe` + `resources` 等；数据在运行后创建于 `PromptVault-data/`。

## 10. 扩展指引

**新增一个主进程能力**：

1. 在 `src/main.js` 用 `handle('模块:动作', async (...) => {...})` 注册（统一错误包装、不要直接 `ipcMain.handle`）；
2. 在 `src/preload.js` 暴露对应方法（`invoke('模块:动作', ...)`）；
3. 在 `src/renderer/app.js` 中通过 `PV.xxx()` 调用并 `setDB()` 写回返回的 DB；
4. 在 `tools/test-*.js` 增加自检断言（自检周期内使用 `_testdir.js` 的隔离目录）；
5. 如改动界面或数据格式，同步更新 `README.md`、`docs/ARCHITECTURE.md` 与本文件所述 schema。

**新增一个出图工具模板**：在 `src/templates.js` 添加构建函数并在 `tools/unit-core.mjs` 补一条断言。
