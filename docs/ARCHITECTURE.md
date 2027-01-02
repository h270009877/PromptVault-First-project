# 架构说明（Architecture）

本文档说明 PromptVault 的进程划分、数据流、存储结构、安全模型与测试方式，供贡献者参考。用户使用说明见 [README](../README.md)，开发流程与规范见 [CONTRIBUTING](../CONTRIBUTING.md)。

## 1. 技术栈与原则

| 项目 | 选型 |
| --- | --- |
| 运行框架 | Electron 45（Chromium + Node.js） |
| 界面 | 原生 HTML / CSS / JavaScript，**无前端框架、无打包器、无 TypeScript 源码/编译步骤**；`tsc --noEmit` + `checkJs` + JSDoc 作为渐进类型门禁 |
| 运行时依赖 | 仅 `rapidocr-node@0.3.4`（离线 OCR）及其传递依赖（onnxruntime-node、sharp） |
| 测试 | 自研轻量自检框架（`tools/`），每个用例启动真实 Electron 窗口 |
| 代码检查 | ESLint 10（`eslint.config.mjs`）+ TypeScript `checkJs`；主进程/预加载为 CommonJS，渲染层与存储实现为原生 ESM |
| 打包 | electron-builder 26，Windows x64 免安装目录版（dir 目标） |

设计原则：

1. **本地优先**：无后端、无账号、无遥测；除用户主动点「打开来源链接」「检查更新」「下载并更新」外不发起网络请求。更新检查（`src/update-check.js`，v0.8.3）由用户点击触发，经主进程 `app:checkUpdate` 只读查询固定 GitHub Releases API；有超时、响应限长与版本/链接校验，只返回发布信息并支持默认浏览器跳转。自动更新（`src/updater.js`，v0.8.4）仅在用户点「下载并更新」并在系统确认框确认后，经 `app:installUpdate` 下载官方 zip、强制 SHA-256 校验、校验并解压 zip，再由退出后运行的替换脚本替换程序文件并重启（见 8.2 节）。
2. **渲染层不碰文件系统**：所有读写、对话框、图像处理、OCR 都在主进程完成，界面层只通过 `window.pv` 调用。
3. **原图不可变**：素材入库后原图只读；大图预览中的旋转、裁切只改内存副本，另存由用户主动触发。
4. **数据在程序目录内**：运行数据、缓存、日志、崩溃转储全部固定在 `PromptVault-data/`，不留外部文件。

## 2. 进程模型

```
┌──────────────────────────── 主进程（Node.js） ────────────────────────────┐
│ src/main.js      窗口 / 托盘 / 全局快捷键 / 协议 / 文件夹对话框 / IPC 路由  │
│ src/store.js     数据层 CommonJS 兼容门面 → src/store/index.js（原生 ESM）    │
│ src/store/       本地 JSON 库：base / state / persistence / library /        │
│                  catalog / rounds / sharing / sync（8 个职责模块）           │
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
│ index.html + app.css + app.js   主界面入口（原生 ES Module，无打包器）        │
│ app/*.js                        core / gallery / dialogs / sync / browsing / │
│                                 editor / media / capture / shell（9 个模块） │
│ ball.html  + ball.js            桌面悬浮球（48px 透明置顶窗口）             │
│ share.html + share.js           只读快照页                                 │
│ keywords.js / search-core.js / collect-core.js  纯函数（浏览器与 Node 双用）│
│ splitter/                       内嵌「提示词拆解台」：ES Module，无构建步骤  │
└───────────────────────────────────────────────────────────────────────────┘
```

`index.html` 先用普通脚本加载 `keywords.js` → `search-core.js` → `collect-core.js`，再以 `<script type="module" src="app.js">` 加载主界面入口；页面 CSP 为 `script-src 'self'`（不允许内联脚本）。`app.js` 是原生 ES Module 入口：导入 `src/renderer/app/` 下的模块并注入 `coreHooks`，随后依次调用 `initDialogs()` / `initSync()` / `initBrowsing()` / `initEditor()` / `initMedia()` / `initCapture()` / `initShell()` 注册事件，最后 `boot()`。各模块的顶层副作用集中在这些 `init*()` 里，在所有模块求值完成后按原顺序执行，避免循环引用下访问尚未初始化的 const（TDZ）。`splitter/` 是独立页面，通过自定义协议 `pvsplitter://app/…` 在 iframe 中加载（主进程 `protocol.handle('pvsplitter')` 只放行 `src/renderer/splitter` 目录下的白名单静态文件）。

### 启动流程（`src/main.js`）

1. **先装标准流保护**：在加载 Electron 与任何 `console.*` 前，对 `process.stdout` / `process.stderr` 安装仅吞 `EPIPE` 的 `error` 监听（`src/stdio-guard.js`）；终端或父进程提前断开管道不再升级成主进程错误框，其它流错误仍抛出。
2. **全局单实例锁，再切业务数据目录**（v0.8.2）：正式运行先把 `userData` / `sessionData` 指向系统临时目录下的 `PromptVault-single-instance-lock`，调用 `app.requestSingleInstanceLock()`；拿到锁才把 `userData` / `sessionData` / `logs` / `crashDumps` 指向 `<程序目录>/PromptVault-data`（`datadir.js`）。未拿到锁直接退出，`second-instance` 只负责唤醒原实例的主窗口。这样不同安装 / 解压 / 便携目录共用一把锁；不可写或拿锁失败不偷偷回退到 `%APPDATA%`。`tools/` 自检脚本用独立临时 `userData` 并跳过切目录，仍可并行。
3. **安全钩子**：所有 `webContents` 禁止新开窗口、禁止 `will-navigate` 跳转（仅允许自身的 `file://` 页面、`pvsplitter://` 拆解台与操作手册单文件）、拒绝全部权限请求（摄像头 / 定位 / 通知等）。
4. **窗口**：悬浮球窗口（透明、置顶、无边框、可拖动）+ 主窗口（位于悬浮球旁，显示 / 隐藏带动画）；托盘菜单与全局快捷键 `Ctrl+Alt+Space`。
5. **后台任务**：团队同步定时轮询（默认仅在配置了共享目录时读写文件；v0.7.2 起底栏「同步开 / 同步关」关掉后不自动收取、也不自动上传，手动「立即收取」「立即发送我的改动」仍可用）；应用退出时释放 OCR 引擎。
6. **团队同步数据（v0.7.0）**：`sync-config.json` 新增可选字段 `lastSendAt` / `lastSendCount` / `myBundles[≤30]` / `conflicts[≤20]` / `dyn[≤20]`；素材包 `syncFrom = { name, installId, at, action:'added'|'updated' }` 标记同事来源；共享目录 `acks/<包名>__<installId>.json` 为 `pv-ack` v1 签收条（旧版只扫 `pv_` 目录，不受影响）。共享目录里的 `bundle.json` / `manifest.json` / 签收条读取前先看文件大小（v0.7.2：bundle ≤ 64 MB、manifest ≤ 8 MB、ack ≤ 1 MB，超限当坏包跳过），坏文件不会把主进程内存读爆。
7. **本机界面偏好（v0.7.2）**：`localStorage` 键 `pv_ui_prefs_v1` 存三项行间距 `gapPack / gapFinal / gapInbox`（默认都是 10px，范围 0–300）与 `lastSeenVersion`；`gapDefaults10: true` 标记「已是新默认口径」——只有缺这个标记且正好是旧默认 100 / 100 / 10 的本机记忆才会自动迁移到 10px，之后用户主动调成任何值（包括 100 / 100 / 10）都不会再被改。
8. **偏好设置统一外壳（v0.8.2）**：`src/renderer/app/sync.js` 的 `SETTINGS_TABS` / `openSettingsTab(tab)` 控制 `#settingsMask` 内三个 `role=tab` 与三个 `role=tabpanel`（`settingsGeneralPane` / `hotkeyMask` / `teamMask`）。`sync.js` 初始化点击与方向键 / Home / End 漫游；顶栏设置、快捷键按钮与底栏团队入口只切换初始分类，原控件 ids、存储键与团队 IPC 不变。外层是唯一 `modal-mask`，内层保留旧类名并追加 `settings-pane` 供 `app.css` 的 `.settings-hub` 覆盖布局。
9. **退出清理的未就绪保护（v0.8.2 / v0.8.3 回归）**：`before-quit` 若在 `app` ready 前触发，`cleanupRuntimeForQuit()` 只在 `app.isReady()` 后调用 `globalShortcut.unregisterAll()`；`tools/test-early-quit.mjs` 用真实入口在拿不到锁的提前退出路径验证不抛错并正常落盘覆盖率。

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

## 4. 数据层（`src/store.js` → `src/store/`）

`src/store.js` 保留为 CommonJS 兼容门面（`module.exports = require('./store/index.js').default`），`require('../src/store')` 的调用方与 72 个导出 API 不变。实现由 `src/store/` 的 8 个原生 ES Module 组成（`index.js` 汇总默认导出）：`base.js` 外部依赖/常量/标签词库/小工具，`state.js` 集中存放可变 live binding 与 `__set_*` 回写函数，`persistence.js` 目录布局/备份/迁移/原子写盘，`library.js` 素材库读取与入库，`catalog.js` 标签规则/文件夹标签标题管理/补充文件，`rounds.js` 轮次与回收站，`sharing.js` 导出与分享，`sync.js` 团队同步。模块间只读引用走 ESM live binding，写入走 `state.js` 的 `__set_*`；`base.js` 用 `createRequire` 加载 Electron 与 Node 内建模块。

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

## 5. 渲染层（`src/renderer/app.js` → `src/renderer/app/`）

入口 `app.js` 只负责装配与启动；视图与交互的状态机按职责拆成 9 个 `// @ts-check` 的原生 ES Module：`core.js`（公共状态与工具）、`gallery.js`（筛选/排序、画廊与回收站渲染、多选）、`dialogs.js`（通用对话框与文件夹/标签辅助）、`sync.js`（团队同步 UI）、`browsing.js`（搜索、筛选、批量、删除确认、详情事件）、`editor.js`（编辑弹窗、标签关键词、补充、来源链接、复制分享导出）、`media.js`（图片队列/图片池、灯箱预览与编辑/裁切/OCR）、`capture.js`（快捷收录/捕获编辑/对比）、`shell.js`（外壳折叠/热键/拖拽/设置帮助/`boot()`）。跨模块只读共享走 ESM live binding，重新赋值走声明模块导出的 `__set_*`；事件注册等顶层副作用在 `init*()` 中，由入口按原顺序调用。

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
- 模型：`src/ocr-models/` 内的 PP-OCRv4 mobile 检测 / 方向分类 / 识别模型与字典（Apache-2.0，约 9 MB，随程序内置）；`autoDownloadModels: false`、`autoDownloadFonts: false`，**不联网**。识别与检测模型为 INT8 动态量化版（`tools/quantize-ocr-models.py` 记录了量化方法，`tools/test-audit.js` 校验模型仍是 3 个、带 Apache-2.0 许可、在打包前可用，OCR 中文识别由 `verify-ocr-packaged.js` 实测）；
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
- **事件驱动等待（v0.7.2 P2）**：`tools/_e2e-events.js` 只做测试侧协调，提供 `waitEvent(emitter,event,timeout,label)`（主进程 `browser-window-created` / `did-finish-load` / `paint` 等）、`waitForMainWindow(mainMod)`、`waitForLoad(wc)`、`reloadAndWait(wc)`、`nextPaint(wc)`（连续两个 `requestAnimationFrame`），以及 `waitFor(wc, expr, timeout)` / `waitForBoot(wc)`。`waitFor` 在页面内挂 `MutationObserver`（子树/属性/文本）并监听 `pv:booted`，条件一旦满足立即返回；`waitForBoot` 等 `document.documentElement.dataset.pvBooted === '1'`。`setTimeout` 只用于超时失败保护，成功路径不靠固定毫秒；测试里 `await` `window.pv` 的保存/加载 Promise 或等明确结果状态。
- **产品就绪信号**：`src/renderer/app/shell.js` 的 `boot()` 末尾在真实 `renderAll({forceTop:true})` 完成后执行 `document.documentElement.dataset.pvBooted = '1'` 并 `window.dispatchEvent(new CustomEvent('pv:booted'))`；两者只表示首屏已 boot，`window.__pvDebug` 等其他赋值不是测试就绪依赖。`tools/test-trash.js`（reload 后直接 `reloadAndWait`）与 `tools/test-v041.js`（启动用 `waitForMainWindow` + `waitForBoot`，各状态用 `waitFor` / `nextPaint` / 产品 Promise）不再有固定 `sleep` 或定时轮询；图片池行分组改用不受 `:hover { transform: translateY(-1px) }` 影响的 `offsetTop`/`offsetParent`，删除了 2px 容差归行。
- **启动时间/内存基准**：`tools/bench-startup.js`（`npm run bench:startup`）由 Node 调度 `spawn` 真正的 Electron 主进程（worker 参数启动 `src/main.js` 自检模式，清除 `ELECTRON_RUN_AS_NODE`），临时隔离 `userData`，默认 1 次预热 + 3 次正式采样（可 `--runs/--warmup/--json/--out`）。通过 `app.getAppMetrics()` 采样每个 Electron 进程，通过 `webContents.executeJavaScript` 读 `performance.now()`、导航 timing 与 `pv:booted`；输出 `startupMs`（进程创建→`pv:booted`，进程创建时间 `Date.now()-process.uptime()*1000`）、`appReadyMs`、`domReadyMs`、`didFinishLoadMs`、`visibleMs`（→首次可见绘制两帧）、`wallMs`，以及 `mainRssMB`、各 renderer working set、全部进程 `totalWorkingSetMB`。`tools/bench-compare.mjs` 可对比两份采样（默认只报告，`--fail-on-regression` 才按阈值退出）。退出码 0 成功、2 参数错误、超时/失败非 0；开发态基准不替代打包版体验。读法、参考基线（2027-01-01：中位 `startupMs` 2178.8、`visibleMs` 2309.2、`mainRssMB` 192.5、`totalWorkingSetMB` 626.3）与人工记录表在 `docs/MANUAL-TEST-CHECKLIST.md`，机器原始明细在 `docs/benchmarks/`。
- 测试中对系统对话框（`dialog.showSaveDialog`）、`shell.showItemInFolder` 等做打桩，不弹真实窗口；必要时用 `webContents.capturePage()` 截图写到 `preview/`。
- 打包后专项：`tools/verify-ocr-packaged.js` 在真实打包目录里核对 asar / 解包模型并跑 OCR；`tools/verify-help-packaged.js` 通过远程调试协议启动打包 EXE，真实点击顶栏「帮助」确认操作手册能从 `app.asar` 打开；`tools/verify-containment.js` 用外部监视目录验证「程序目录外零写入」。
- 依赖声明：`tools/gen-third-party-notices.mjs` 依据 `package-lock.json` 生成 `THIRD-PARTY-NOTICES.md`，`--check` 模式供 CI 校验；按功能列出的 GitHub 开源代码 / 模型来源、版权声明原文与履行方式见 `THIRD-PARTY-CODE.md`（`tools/test-containment.mjs` 会校验其与 `src/ocr-models/` 许可文件存在）。
- 单元测试：`tools/unit-core.mjs`（diff / 模板 / 搜索 / 收集等纯函数，34 项）。

## 8.1 诊断与自愈（v0.7.2 稳定性加固）

- `src/diagnostics.js`（`// @ts-check`）是纯 Node 的本地诊断写入器：`createDiagnostics({ dir, appVersion, maxBytes=1MiB, maxFiles=3 })` 返回 `{ init, record, logPath, dir, maxBytes, maxFiles }`；`record(event, details)` 写一行 JSON（时间/事件/版本/pid/字段），字段经 `plainValue` 限制深度、键数与长度，`errorFields` 只取错误 name/message/stack/code 并截断。日志位于 `PromptVault-data/logs/diagnostics/diagnostics.log`，只写本机；写满按 `.1`…`.3` 轮转；任何日志失败被吞掉，不影响主流程。测试通过 `now` 注入时钟并可传小上限，见 `tools/test-diagnostics.mjs`。
- `src/main.js` 接入：启动早期 `diagnostics.init()`；未处理 Promise 拒绝、`uncaughtExceptionMonitor`、`child-process-gone`、IPC 失败、`render-process-gone`、`unresponsive/responsive`、主文档 `did-fail-load`、应用启动/收件循环失败等事件写入日志；错误摘要不含素材、剪贴板或用户正文。
- 渲染自愈：`web-contents-created` 中监听 `render-process-gone`，`clean-exit` 或已销毁不处理；同一 webContents 在 30 秒冷却窗口内只自动重载一次，冷却内再次崩溃记录 `renderer-recovery-suppressed` 不无限重载；任意受管窗口（主窗/悬浮球/分享页）崩溃后对其原 webContents 执行 `contents.reload()` 恢复页面；主进程与托盘不退出。`tools/test-resilience.js` 真实 Electron 回归覆盖主窗崩溃日志、自动重载后 `pv:booted` 与界面可用、冷却抑制、之后手动 reload 恢复；诊断文件轮转/字段限长等由 `tools/test-diagnostics.mjs` 覆盖。
- 诊断入口：主进程内部经 `diagnostics` 模块写入；现场排查直接查看 `PromptVault-data/logs/diagnostics/diagnostics.log`（本地文件，不上传）。
- Windows 句柄守护（v0.7.2 稳定性补丁）：`src/handle-guard.js` 通过 `koffi@3.6.0` 调用 `NtQueryInformationProcess(ProcessHandleInformation)` / `NtQueryObject(ObjectTypeInformation)` 读取主进程自身句柄表。启动时 `createHandleGuard(...).start()` 记录基线并永久豁免，每 30 秒 `sweep()`：只选类型+访问掩码精确为 `Process/0x1400` 或 `Token/0x8`、在基线之后出现、存活满 45 秒、且两类各自 ≥64 个的候选，每轮最多关闭 2,048 个；成功后 `tracker.forget(handle)` 重新计时防号码复用，消失句柄淘汰。事件 `handle-guard-started/closing/progress/cleaned/error` 写入既有诊断日志，`PROMPTVAULT_DISABLE_HANDLE_GUARD=1` 可关闭；非 Windows 或原生库不可用安静降级。原生模块在 `build.asarUnpack` 显式解包 `node_modules/koffi/**`、`node_modules/@koromix/**`。背景是已确认的本机万能五笔 TSF 注入泄漏（约 32 个/秒），测试 `tools/test-handle-guard.mjs` 真实打开 80 对同指纹句柄并在一次 sweep 全部清除；取证与实测见 [BUGFIX-2027-01-01-HANDLE-GUARD.md](BUGFIX-2027-01-01-HANDLE-GUARD.md)。

## 8.2 自动更新（v0.8.4，免安装目录版）

- **模块**：`src/updater.js` 负责 URL 白名单（固定 `github.com/h270009877/PromptVault-First-project/releases/download/` 前缀、文件名 `PromptVault-<x.y.z>-win-x64-portable.zip` 且版本一致）、`planUpdate` 计划校验（仅打包版、Windows、目录版、大小 1 MiB–400 MiB、必须具备 digest 或官方 `.sha256`）、流式下载（`httpDownload`，进度回调、大小上限、超时、取消、SHA-256 强制校验、失败清理）、`resolveExpectedSha256`（优先 GitHub API `asset.digest`，其次官方 `.sha256`）、zip 安全校验（`tar -tf` / `-tvf` 清单：单一顶层目录、无绝对路径/上跳/链接，必须含 `PromptVault.exe` 与 `resources/app.asar`）与解压（`System32\tar.exe`）、替换脚本生成（UTF-8 BOM + CRLF）与脱离父进程启动。
- **IPC**：`app:installUpdate`（SELF_TEST 或开发态直接拒绝；`updateInFlight` 防重入；检查 → `planUpdate` → 目录可写检查 → 系统确认框 → 校验值解析 → 下载 → 解压 → 写脚本并启动 → 1.5 秒后 `app.quit()`）；`app:cancelUpdate`（中止下载）；进度经 `update:progress` 推送到主窗口（`{ phase: check|download|extract|restart|cancelled|error, percent, message }`）；preload 暴露 `installUpdate`、`cancelUpdate`、`onUpdateProgress`。
- **替换脚本**：阶段目录 `.promptvault-update-<version>` 位于软件目录同级（同盘移动快且可回滚）；脚本等待旧 PID 退出（最多 90 秒）→ 把软件目录除 `PromptVault-data` 外的顶层项移入阶段目录 `old/` → 把新版顶层项移入软件目录 → 启动新版 → 删除阶段目录。中途失败则删除已移入的新文件、把 `old/` 移回并重新打开旧版（退出码 1）；前置检查失败（缺新版 exe）不动旧目录（退出码 2）。日志写系统临时目录 `PromptVault-update.log`。
- **测试**：`tools/test-updater.mjs`（纯 Node，注入 fetch / 假响应；真实 `tar.exe` 打包解压；真实替换脚本 `-NoLaunch` 验证替换保留数据与失败不破坏旧目录）、`tools/test-v084.js`（真实 Electron：按钮默认隐藏、不溢出、自检不触网、IPC 拒绝）。

## 8.3 弹窗防意外退出模块（v0.8.5）

- **模块**：`src/renderer/app/modal-guard.js`（`// @ts-check`，原生 ESM，仅依赖 `core.js` 的 `toast`）。导出契约：`MODAL_GUARD_NAME = '弹窗防意外退出'`、`MODAL_GUARD_SHAKE_MS = 5000`、`MODAL_GUARD_CLASS = 'pv-guard-shake'`、`MODAL_GUARD_HINT`、`modalCardOf(mask)`、`isMaskBlankClick(e, mask)`、`triggerModalGuardShake(mask)`、`stopModalGuardShake(mask)`、`isModalGuardShaking(mask)`、`initModalGuard()`。
- **行为**：`initModalGuard()` 由入口 `src/renderer/app.js` 在全部模块求值后调用，为每个 `.modal-mask` 绑定 `mousedown`：仅当事件源就是遮罩本身且遮罩可见（点在弹窗外的空白区）时触发——不关闭弹窗，给卡片 `.modal` 加 `pv-guard-shake`（`app.css`：`pvGuardShake .5s cubic-bezier(...) 10 both`，共 5 秒）并加 `drop-shadow` 红晕，同时 `toast(MODAL_GUARD_HINT, { ms: 5000 })`；重复触发会清定时器并强制重排，重新计时 5 秒。`closeModal()`（`capture.js`）真正关闭时调用 `stopModalGuardShake()` 收掉未播完的抖动。
- **退出方式**：右上角 ✕ / 弹窗内 `[data-close]` 按钮（`capture.js` 的点击绑定）；`Esc` 由 `shell.js` 的 `keydown` 分派，逐个弹窗 `closeModal()`（v0.8.5 起快速捕获的 Esc 也直接关闭，此前只抖动）；关闭整个程序窗口（Alt+F4 / 任务栏关闭）由主进程 `mainWin.on('close')` 统一彻底退出。`capture.js` 不再绑定 `.modal-mask` 点击关闭；标题为空保存时的 `.shake` 抖动（`.capture-modal.shake`）仍归 capture.js，与本模块的 `pv-guard-shake` 互不影响。
- **拆解台内嵌版**：拆解台运行在独立 iframe（`pvsplitter://app`）中，无法引用主界面模块，同规格实现为 `src/renderer/splitter/src/modal-guard.js`（导出 `initModalGuard({ backdrop, onHint })`、`triggerModalGuardShake`、`stopModalGuardShake`、`isModalGuardShaking`），由 `splitter/src/app.js` 初始化时传入 `els.modalBackdrop` 与 `showToast`，`closeModal()` 调用 `stopModalGuardShake`；样式在 `splitter/css/app.css`。该文件已加入 `src/main.js` 的 `SPLITTER_FILES` 白名单，否则 `pvsplitter://` 协议会 404。
- **测试**：`tools/test-v085.js`（真实 Electron + 拆解台 iframe：静态接线、8 个 `.modal-mask` 均有卡片、偏好设置 / 快速捕获 / 新建文件夹 / 盒子池 / 拆解台历史版本的点空白不关闭 + 5 秒抖动计时 + 提示 + ✕ / Esc 关闭）；`tools/test-v041.js` 的 A/B 段同步到新行为。

## 9. 构建与打包

- `npm run dist` 调用 `electron-builder --win dir --x64`，输出到 `dist/`；
- `build.files` 为白名单：`src/**`、`assets/seed/**`、`assets/icon.*`、`docs/PromptVault-操作手册.html`（v0.6.1 帮助窗口的离线手册）、`package.json`；并排除 `onnxruntime-node` 的非 win32-x64 平台二进制（darwin / linux / win32-arm64）以及 win32-x64 下未使用的 DirectML 执行后端 `DirectML.dll` / `dxcompiler.dll` / `dxil.dll`；`@img` 只保留 `sharp-win32-x64` 与 `sharp-libvips-win32-x64`，排除 darwin / linux / linuxmusl / freebsd / wasm32 / win32-arm64 / win32-ia32；`sharp` 本体的 `img` 子包无其他平台二进制；
- 依赖告警收敛：`package.json` 的 `overrides` 将 `rapidocr-node` 的传递依赖 `fastify` 固定到 `5.12.10`、`zod` 固定到 `4.6.7`（仅安全修复版本，OCR 引擎 API 不变）；`npm audit --omit=dev` 0 条，`tools/test-audit.js` 回归依赖声明与审计结果；
- `build.asarUnpack`：`onnxruntime-node`、`sharp`、`@img`、`src/ocr-models` 解包到 `resources/app.asar.unpacked`（原生模块与模型文件必须能在磁盘上按路径读取）；
- `devDependencies`（Electron 开发工具链、electron-builder、ESLint）不进入发布包；
- 产物为免安装目录版：`PromptVault.exe` + `resources` 等；数据在运行后创建于 `PromptVault-data/`。v0.8.0 最终包为 `dist/PromptVault-0.8.0-免安装目录版-精简版.zip`，大小 **218,148,130 字节（208.0 MiB）**；解压目录 **490,770,646 字节 / 231 个文件**，远小于 300 MB；koffi 原生模块在 `resources/app.asar.unpacked/node_modules/@koromix/koffi-win32-x64/`。OCR 模型、onnxruntime win32-x64 与 sharp-win32-x64 仍随包可用（打包后专项实测，并自最终 zip 独立解压复验）；最终包不含测试产生的 `PromptVault-data/`。同一 zip 与校验文件已上传 v0.8.0 GitHub Release。
- E2E 覆盖：`.github/workflows/e2e-nightly.yml` 支持夜间 / 手动触发，`npm run coverage:e2e` 默认自动发现并运行**全部**测试（Electron 端 + 纯 Node 端），经 `tools/coverage-preload.cjs`（主进程 + 渲染进程 CDP）收集 V8 覆盖率，`tools/coverage-summary.js` 生成 LCOV 与汇总，`coverage/`（index.html、lcov.info、coverage-summary.json）上传 Actions。`.github/workflows/ci.yml` 的 `check` 作业做 lint、typecheck、unit、diagnostics、lint:tools、SBOM 校验；`e2e-smoke` 作业（名称保留兼容分支保护）实际运行 `node tools/run-e2e-coverage.js --fail-on-coverage --min-lines 85 --min-branches 65`，即全量 E2E + 覆盖率门禁（总行覆盖率 ≥85%、总分支覆盖率 ≥65%），上传报告并运行 `test:resilience`。夜间默认全量同样带阈值门禁，手动填子集时只采集报告不设阈值。
- 供应链与类型门禁：`tools/gen-sbom.mjs` 读取 `package.json` + `package-lock.json` 生成 CycloneDX 1.5 `docs/sbom.cdx.json`（生产依赖、license、purl、hash、依赖图），`npm run sbom:check` 在 CI 中检查是否与 lockfile 同步；`tsconfig.json` 开启 `checkJs`/`noEmit`，`npm run typecheck` 覆盖 `src/`（含 `splitter/`）、`tools/` 的 JS 基准/守卫/比较脚本及渲染/存储模块，类型声明集中在 `src/types.d.ts`，仅用于静态检查，不参与打包且无运行时依赖。
- 大数据与渲染内存（v0.8.0）：`tools/bench-large-data.js` 在隔离临时库生成 500 包 / 1000 轮 / 1000 张真实 PNG，测启动、`pv:booted`、可见、加载全部卡片与各进程内存；结果归档 `docs/benchmarks/large-data-500.json`。`app.css` 的 `#gallery > .card{content-visibility:auto;contain-intrinsic-size:auto 320px}` 跳过屏幕外卡片布局绘制，保持 DOM 可检索与点击，全量展开后 working set 从 606.2MB 降到561.1MB（同机三次采样中位数），详见 [RELEASE-0.8.0-2027-01-01.md](RELEASE-0.8.0-2027-01-01.md)。

## 10. 扩展指引

**新增一个主进程能力**：

1. 在 `src/main.js` 用 `handle('模块:动作', async (...) => {...})` 注册（统一错误包装、不要直接 `ipcMain.handle`）；
2. 在 `src/preload.js` 暴露对应方法（`invoke('模块:动作', ...)`）；
3. 在 `src/renderer/app.js` 中通过 `PV.xxx()` 调用并 `setDB()` 写回返回的 DB；
4. 在 `tools/test-*.js` 增加自检断言（自检周期内使用 `_testdir.js` 的隔离目录）；
5. 如改动界面或数据格式，同步更新 `README.md`、`docs/ARCHITECTURE.md` 与本文件所述 schema。

**新增一个出图工具模板**：在 `src/templates.js` 添加构建函数并在 `tools/unit-core.mjs` 补一条断言。
