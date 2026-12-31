# PromptVault 提示词库 · 代码审阅与优化报告（v0.4.7 · 历史归档）

> **历史归档说明（v0.5.0 起）**：本报告是 v0.4.7 时期那轮审查与修复的记录，保留原文供追溯，文中所述问题与数字不代表当前代码状态。v0.5.0 的代码审查整改（数据安全、失败反馈、画廊渲染缓存、文档整理）见 [CHANGELOG.md](CHANGELOG.md) 的 v0.5.0 条目。

> 审阅对象：`<项目根目录>` 整个项目（主进程 `src/main.js`、预加载 `src/preload.js`、数据层 `src/store.js`、纯逻辑模块 `src/collect-core.js` / `src/diff.js` / `src/templates.js` / `src/datadir.js`、渲染层 `src/renderer/app.js` / `search-core.js` / `keywords.js` / `share.js` / `ball.js`、页面与样式、自检脚本 `tools/`）。
> 交付方式：**直接在项目源码上完成重构与修复**（功能保持不变），本文件说明“改了什么、为什么改、怎么验证”。
> 版本说明：本报告首轮审阅针对 v0.4.5；此后代码演进到 v0.4.7（v0.4.6 分组收集图片池自动加行、v0.4.7 大图预览左右循环切换），已对新增代码做**第二轮复审**并修复新发现的问题；带「v0.4.7 复审」标记的内容是这轮新增的，前面 v0.4.5 轮的 9 项修复均保留在源码中。

---

## 一、问题分析

### 1.1 总体评价

这是个结构相对成熟的小型 Electron 桌面应用，先给结论：

| 维度 | 评价 | 说明 |
| --- | --- | --- |
| 架构 | 良好 | 主进程 / preload / 渲染层三层清晰；`contextIsolation: true`、`nodeIntegration: false`；IPC 有统一兜底包装 `handle()`，渲染层不会因为主进程抛错而拿到 rejected Promise |
| 数据安全 | 良好 | 数据固定在软件目录 `PromptVault-data`；`writeFileAtomic` 原子写；每日备份保留 7 份；`data.json` 损坏自动回退；路径白名单防目录穿越 |
| 安全基线 | 良好 | CSP、禁止新开窗口 / 跳转 / webview、权限统一拒绝、来源链接只放行 http/https、`esc()` 转义、`isSafeKey` 防原型污染 |
| 性能 | 中等偏上 | 已有索引缓存、轮次分组、搜索防抖、增量写盘；但仍有几处线性扫描和同步 I/O 可优化 |
| 稳定性 | 中等 | 发现若干真实 BUG：Electron 45 异步剪贴板 API 未 `await`、监听启动结果未判断、弹窗保存缺 `catch`、退出清理不全、设置重置误清版本记录等 |
| 可维护性 | 中等 | `app.js`（约 4500 行）与 `store.js`（约 3350 行）偏大；大量 `await PV.xxx()` 调用没有统一错误处理；注释充分但对新手偏密 |

一句话总结：**基础打得不错，真正的问题集中在“异步没等完”“清理没做完”“边界没兜住”这三类细节上**，本次已经把这批确定的问题修掉，并对热点路径做了 O(1) 缓存优化。

### 1.2 分类问题清单

#### A. 安全与稳定性隐患

1. **敏感 IPC 没有校验发送方**（安全）
   - 位置：`main.js` 的 `win:hide`、`win:quit`、`asset:drag`、`ball:drag-start`、`ball:drag-end`、`collect:watch-start`、`collect:watch-stop`、`collect:saveImages`。
   - 风险：虽然目前只有主窗口和悬浮球暴露了 preload，但如果将来某个窗口被注入脚本或新增页面误用 `ipcRenderer`，就能冒名关窗口、退出程序、启动剪贴板监听。
   - 修复：增加 `fromMain(e)` / `fromBall(e)`，只接受主窗口 / 悬浮球自己的 `webContents` 发来的消息；`clipboard:write` 因为只读快照窗口也要用，保持开放。

2. **分组收集监听可能“假开启”**（并发 / 状态不一致）
   - 位置：`app.js` 的 `openCollectPool()`。
   - 现象：主进程 `collect:watch-start` 在快速“关掉再打开”时，旧的一次启动会按代数放弃并返回 `false`；渲染层却无视返回值，照样把状态灯切成“正在监听剪贴板”。此时实际没有任何定时器在轮询，用户复制内容没反应。
   - 修复：判断 `started === false` 时把状态改回“监听已暂停”并提示重试。

3. **退出时定时器清理不完整**（资源泄漏）
   - 位置：`main.js` 的 `before-quit`、`mainWin.on('closed')`、`createBall()`。
   - 问题：`before-quit` 没停 `collectWatchTimer`，也没清 `hideFallback` / 悬浮球 400ms 徽标定时器；主窗口 `closed` 时 `hideFallback` 可能还挂着。虽进程马上退出影响有限，但属于明确的清理遗漏；在窗口重建（`activate` / 第二实例）场景下会留下悬挂回调。
   - 修复：统一清理，并给徽标定时器单独保存句柄 `badgeTimer`。

4. **一次性复制的超长文字没有上限**（边界条件）
   - 位置：`main.js` 的 `readCollectClipboard()`。
   - 风险：图片有 80MB 上限，但文字没有。若用户误复制几十 MB 的日志/文档，主进程会把整段文字做 MD5 再通过 IPC 传给渲染层，结构化克隆会造成明显卡顿甚至卡死。
   - 修复：新增 `COLLECT_MAX_TEXT = 1MB`，超过上限只更新指纹、不传输内容（`{ key: 'big:<hash>', payload: null }`），正常提示词远小于该值，功能不受影响。

5. **悬浮球位置保存不是原子写**（数据安全）
   - 位置：`main.js` 的 `saveCfg()`。
   - 风险：`fs.writeFileSync` 直接覆盖 `ball-pos.json`，如果写到一半进程被结束，下次读到半截 JSON 会解析失败（虽有 `try/catch` 兜底但位置会丢）。
   - 修复：先写同目录临时文件再 `rename`，失败回退直写。

6. **弹窗保存缺少 `catch`**（异常处理）
   - 位置：`app.js` 的 `#capSave` 点击处理。
   - 风险：`await PV.inboxAdd / inboxUpdate` 若真的 reject（例如未来主进程改动或 IPC 通道断），事件回调里的 async 函数会产生未处理 Promise 拒绝，界面既没有 toast 也不明确，用户以为保存了其实没有。
   - 修复：补上 `catch`，提示“保存失败，内容还在输入框里”，`finally` 照常解锁按钮。

7. **渲染层多处 `await PV.*` 未包 `try/catch`**（可维护性/健壮性，建议项）
   - 位置：`copyPackAs()`、`#editMask` 委托里的复制/定稿/回滚/导出、`#compareGrid` 点击等。
   - 说明：目前 `main.js` 的 `handle()` 包装会返回兜底值、不会 reject，因此这些地方**暂时不会炸**；但这是“靠主进程兜底”的隐式约定，建议后续统一加 `pvSafe()` 包装。本次保持最小改动，只在用户可感知且风险最高的保存按钮上补了错误处理。

#### B. 功能 BUG（真实存在，已修复）

见文末「四、BUG 修复说明」表格，这里不重复。

#### C. 性能与冗余

1. **素材查找是线性扫描**（已优化）
   - `getAssetRaw(id)` 每次 `db.assets.find(...)`；`storeBuffer()` 每次导入都 `db.assets.find(a => a.hash === hash)`；`setSlot()` 用 `db.assets.some(...)`。
   - 素材越多越慢；批量导入 64 张时是 O(n×64)。
   - 修复：把原来的 `assetIdSet()` 缓存扩展为 `assetCache()`，一次构建 **Set（id 集合）+ Map（id→素材）+ Map（hash→素材）**，三个查询都变成 O(1)。失效条件与原来一致：数组引用或长度变化时重建（已核对 `store.js` 中素材数组只有 push、同 id 原位替换、整体换新数组三种改法，安全）。

2. **`writeFileAtomic` 临时文件名固定**（已优化）
   - 原来固定 `target + '.tmp'`。主进程里写盘是同步的，单实例下不容易撞车；但异常退出留下的 `.tmp`、或杀软并发扫描时，固定名字更容易互相覆盖。
   - 修复：临时名改为 `target.<pid>.<序号>.<随机串>.tmp`，写失败会清理；成功后 rename 覆盖。

3. **素材原图落盘没享受 rename 重试**（已优化）
   - `storeBuffer()` 自己写 `file + '.part'` 后只 `renameSync` 一次，Windows 上被索引/杀软短暂占用时会导入失败；而 `writeFileAtomic` 已有 3 次重试。
   - 修复：直接复用 `writeFileAtomic(file, buf)`（Buffer 写入时 Node 会忽略 `utf8` 编码参数，二进制内容不变）。

4. **仍可继续优化的点（本次未改，避免扩大回归面）**
   - 分组收集图片走 `dataURL(base64)` 在主进程 → 渲染层 → 主进程之间来回搬运，单张上限 80MB 时内存峰值高。后续可改为主进程暂存文件 + 只传路径。
   - `app.js` 渲染函数 `renderAll()` 仍会重绘列表前 60 张卡片；数据上万条时可考虑虚拟列表或差量更新。
   - 主进程大量使用同步文件 API（`readFileSync/writeFileSync`），单次数据量小、本机 SSD 场景延迟低；如果未来库规模很大，可改为异步队列写盘。
   - `store.js` 的 `normalizeDB()` 多次用 `JSON.stringify` 比较数组是否变化，可改成逐项比较，启动更快一点。

### 1.3 v0.4.7 复审新增问题（针对新增的收集池自动加行、大图预览切换、悬浮球 / 快照页）

**做得好的地方（先肯定）**

- `collect-core.js` 把“链接识别 / 剪贴板分流 / 文字空位 / 图片池按行扩容”抽成 UMD 纯函数，不依赖 DOM，Node 里能直接单测（`test-v046` 已覆盖 8/16/56/64 张边界）。
- `importImageDataUrls()` 复用 `storeBuffer` 的 hash 去重，同一张图重复录入不会存两份；上限 128 与两池 64+64 对齐。
- 大图预览切换用 `lbNav` 快照当前轮最终图 id 列表，切换时同步右侧详情页签和小图条选中项；只有 1 张时隐藏箭头，交互边界处理正确。
- 新增自检 `test-v046` 已覆盖“8 张加行 / 9 张进续行 / 删图收行 / 9+9 录入 Inbox / 大图切换 7 项”，质量意识好。

**本轮新发现并修复的问题**

1. **悬浮球拖拽可能“松手了还在拖”**（稳定性，已修）
   - 位置：`src/renderer/ball.js`。
   - 原因：只监听 `pointerup` / `pointercancel`。如果拖拽中切窗口、锁屏、触控中断导致指针捕获被系统收走（`lostpointercapture`），或者窗口失焦，`ballDragEnd` 不会发给主进程。主进程 `ball:drag-start` 里那个 16ms 定时器会继续按鼠标位置移动悬浮球，表现就是“鼠标已松开，球还黏着鼠标跑”；同时 `dragging` 卡在 `true`。
   - 修复：补 `lostpointercapture` 与 `window.blur` 收尾；记录 `dragPid` 避免重复释放；`pointerdown` 时 `ballDragStart()` 若抛错立即回滚状态。
2. **超大图片会被“顺带”收成文字**（边界条件，已修）
   - 位置：`src/main.js` · `readCollectClipboard()`。
   - 原因：原逻辑是 `if (imagePng && imagePng.length <= MAX) return 图片`，图片超 80MB 时这个 `if` 不成立，代码继续往下走到文字分支：网页复制图片时剪贴板通常同时带 `text/plain`（alt 文本、文件路径等），于是超限图片没有提示，反而把附带文字收进了文字池。
   - 修复：只要读到图片就先判断大小，超限直接返回 `{ kind: 'toolarge', what: 'image', size }`，不再走文字分支。
3. **超长文字每次轮询都重算整段 MD5**（性能，已修）
   - 位置：`src/main.js` · `collectWatchTick()` / `readCollectClipboard()`。
   - 原因：监听每 380ms 轮询一次；如果剪贴板里是 5MB 以上的大文本，原代码每轮都对整段 `rawText` 做 MD5 才能得到 `big:<hash>` 指纹，即使内容没变也持续占用 CPU。
   - 修复：超限文本用“长度 + 首尾各 4KB”的轻量指纹（`bigtxt:<len>:<sig>`），只做一次小字符串哈希；并在内容变化时把 `{ kind: 'toolarge' }` 发给渲染层，让用户知道这次没收，而不是静默丢弃。
4. **“太大没收”没有任何反馈**（体验 / 稳定性，已修）
   - 位置：`src/renderer/app.js` · `handleCollectClipboard()`。
   - 原因：原来超限 payload 直接是 `null`，用户复制后毫无反应，只会以为功能坏了。
   - 修复：新增 `toolarge` 分支，toast 提示“这次复制的图片/文字太大（约 X MB），超出盒子池单次上限，没有收进来”。
5. **只读快照页复制失败无兜底**（异常处理，已修）
   - 位置：`src/renderer/share.js`。
   - 原因：两个复制按钮直接 `await window.pv.copy(...)` 且不看返回值。IPC 异常时产生未处理 Promise 拒绝且没有任何提示；即使返回 `false` 也照样 toast“已复制”。
   - 修复：统一 `copyText()` 助手，`try/catch` + 检查 `ok === false`，失败时明确提示手动选中复制；`boot()` 也补 `.catch()` 防止快照渲染异常变成白屏且无提示。
6. **仍可继续优化的点（未改，避免扩大回归面）**
   - `renderCollectPool()` 每次复制都整块 `innerHTML` 重建图片池：池里 64+64 张且每张都是 base64 dataURL 时，重绘成本偏高。后续可改为增量插入节点 / 只更新变化的格子，或把图片改存成 Blob URL。
   - 大图预览 `lightboxStep()` 里“局部重绘右侧详情”的 5 行代码与 `renderAll()` 重复，可抽成 `rerenderDetail()` 复用。
   - `clipboard:read` / `app:openData` 等非最高危 IPC 仍未校验发送方（`clipboard:write` 因快照窗口共用而保持开放）；后续可按“主窗口 / 快照窗口”分别加 `fromMain` / 白名单校验。
   - 拆解台子应用 `src/renderer/splitter/src/app.js`（约 89KB）本轮未深入审阅，建议下一轮单独做安全与性能审计。

---

## 二、优化建议（按优先级，给新手的解释）

### P0：这次已经做完的

| 优先级 | 建议 | 用大白话说 |
| --- | --- | --- |
| P0 | 异步 API 一定要 `await` | Electron 45 把 `clipboard.writeText()` 改成了异步的。不写 `await` 就像“把信丢进邮筒就走”，信有没有寄出去你并不知道；失败也没人接住。加上 `await` 才能确认写完、才能返回正确结果。 |
| P0 | 对“状态开关”要核对返回值 | 打开分组收集时，主进程可能因为竞态返回 `false`（没启动成功）。渲染层如果只管把灯点亮，就会出现“灯是绿的但机器没转”。 |
| P0 | 退出/关闭窗口时把定时器全清掉 | `setInterval` / `setTimeout` 不清理会一直占着回调；窗口都没了还触发，轻则报错、重则空转耗电。 |
| P0 | 敏感操作校验 IPC 来源 | IPC 是“谁都能往里塞纸条”的窗口，加上“只认自家人笔迹”的检查，才能防冒名操作。 |
| P0 | 外部输入设上限 | 剪贴板内容完全不可控，给图片和文字都加长度/体积上限，防止一次误复制把程序卡死。 |
| P0 | 写配置文件用“先写临时文件再改名” | 直接覆盖写到一半断电会得到半截文件；先写新文件、再一步改名（原子替换）要么旧内容、要么新内容，不会一半一半。 |
| P0 | async 回调要有 `catch` | `async` 函数里抛错会变成“未处理的 Promise 拒绝”，用户看不到提示。加上 `catch` 才能把失败变成一句人话提示。 |

### P0：v0.4.7 复审已做完的

| 优先级 | 建议 | 用大白话说 |
| --- | --- | --- |
| P0 | 指针拖拽要有“兜底收尾” | 只看“鼠标松开”不够：切窗口、锁屏、触控被打断时系统会悄悄把指针收走。要同时监听 `lostpointercapture` 和窗口失焦，确保一定把“停止拖拽”的通知发给主进程，不然定时器会一直带着窗口跑。 |
| P0 | 坏了要先说，不能假装没发生 | 超限内容、复制失败都要给用户一句提示。原代码把超限 payload 设成 `null`，界面毫无反应，用户会反复复制；失败时不看返回值还会误报“成功”。 |
| P0 | 高频轮询里别做重活 | 380ms 一次的回调里每轮哈希几 MB 文本非常浪费。换内容时才算一次、并且只取首尾做轻量指纹，就能在“识别新内容”和“省 CPU”之间平衡。 |
| P0 | 分支判断要提前返回 | “图片太大”不该继续往下走文字分支；在入口处直接 `return`，既避免误收，也让逻辑更直白（卫语句）。 |

### P1：建议后续安排

1. 给渲染层所有 `await PV.*` 包一层 `try/catch` 或统一 `pvCall()` 助手，把“靠主进程不 reject”的隐式约定变成显式保障。
2. 分组收集的图片改用“主进程落临时文件 + 传路径”替代 base64 IPC，降低大图内存峰值。
3. `app.js` 按功能拆模块（列表渲染、弹窗、标签、分组收集、设置），单文件从 4500 行降到每块几百行，新手更容易读。
4. 为 `storeBuffer` / `assetCache` 增加单测：覆盖 push、原位替换、整体换数组后的缓存失效。

### P2：锦上添花

- `normalizeDB()` 的 `JSON.stringify` 比较改为逐项比较。
- 主进程写盘改为异步队列 + 合并写入，避免频繁小写入。
- 给自检脚本补一条“监听启动失败时状态灯不亮”的断言（本次手动验证逻辑，未改测试脚本）。

---

## 三、优化后的完整代码

首轮（v0.4.5）改动涉及 3 个源文件、共 10 处；第二轮（v0.4.7）复审新增改动 4 个文件。以下给出每处的**完整最终代码**；其余未改动代码保持原样（完整文件见 `src/`）。

### 3.1 `src/main.js`

**（1）新增发送方校验与徽标定时器句柄**

```js
let badgeTimer = null;
let mainReady = false;
let shareWins = new Set();
// 只信任主窗口 / 悬浮球这两个自有页面发来的敏感信令（拦截被注入页面或其它窗口冒名调用）
const fromMain = (e) => !!(mainWin && !mainWin.isDestroyed() && e && e.sender === mainWin.webContents);
const fromBall = (e) => !!(ballWin && !ballWin.isDestroyed() && e && e.sender === ballWin.webContents);
```

**（2）`saveCfg()` 改为临时文件 + rename**

```js
function saveCfg() {
  if (!ballWin || ballWin.isDestroyed()) return;
  try {
    const b = ballWin.getBounds();
    const target = cfgPath();
    const tmp = target + '.' + process.pid + '.tmp';
    const data = JSON.stringify({ x: b.x, y: b.y });
    try {
      // 先写临时文件再改名，进程在这瞬间被结束也不会留下半截 JSON 导致下次位置丢失
      fs.writeFileSync(tmp, data, 'utf8');
      fs.renameSync(tmp, target);
    } catch (_) {
      try { fs.unlinkSync(tmp); } catch (__) {}
      fs.writeFileSync(target, data, 'utf8');
    }
  } catch (_) {}
}
```

**（3）悬浮球初始化 / 关闭时清理定时器**

```js
  ballWin.once('ready-to-show', () => {
    if (!ballWin || ballWin.isDestroyed()) return;
    ballWin.showInactive();
    buildTray();
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(pushBadge, 400);
  });

  ballWin.on('closed', () => {
    // 拖拽中窗口被销毁（注销 / 关机 / 异常）时停掉 60fps 定时器，避免定时器空转泄漏
    clearTimeout(badgeTimer);
    badgeTimer = null;
    stopDragTimer();
    drag = null;
    ballWin = null;
  });
```

**（4）主窗口 `closed` 清理 `hideFallback`**

```js
  mainWin.on('closed', () => {
    stopCollectWatch();
    clearTimeout(hideFallback);
    hideFallback = null;
    mainWin = null;
    mainReady = false;
  });
```

**（5）悬浮球拖拽 / 窗口控制：校验发送方 + 异步裁剪板**

```js
ipcMain.on('ball:drag-start', (e) => {
  if (!fromBall(e) || !ballWin || ballWin.isDestroyed()) return;
  stopDragTimer();
  /* ……原逻辑不变…… */
});

ipcMain.on('ball:drag-end', (e) => {
  if (!fromBall(e) || !drag) return;
  const moved = drag.moved;
  stopDragTimer();
  drag = null;
  log('drag-end moved=', moved);
  if (moved) {
    snapBall();
    saveCfg();
  } else {
    toggleMain();
  }
});

ipcMain.on('win:hide', (e) => { if (!fromMain(e)) return; log('ipc win:hide'); hideMain(false); });
ipcMain.on('win:quit', (e) => {
  if (!fromMain(e)) return;
  app.isQuitting = true;
  app.quit();
});
// Electron 45：clipboard.writeText() 返回 Promise，必须 await，否则写入失败会被吞掉、还可能在写完前就回复成功
ipcMain.handle('clipboard:write', async (_e, text) => {
  try { await clipboard.writeText(String(text ?? '')); return true; } catch (_) { return false; }
});
```

**（6）分组收集：文字上限 + 启动/停止 IPC 校验**

```js
const COLLECT_POLL_MS = 380;
const COLLECT_MAX_BYTES = 80 * 1024 * 1024; // 与素材库单张图片上限一致
// 文字同样设上限：一次误复制整份文档/日志（几十 MB）时不做跨进程搬运，避免界面卡死
const COLLECT_MAX_TEXT = 1024 * 1024;

async function readCollectClipboard() {
  let imagePng = null;
  let text = '';
  try { text = String((await clipboard.readText()) || ''); } catch (_) { text = ''; }
  try {
    /* ……读取图片逻辑不变…… */
  } catch (_) { /* 剪贴板暂不可读就按空内容处理，下个周期再试 */ }
  if (imagePng && imagePng.length && imagePng.length <= COLLECT_MAX_BYTES) {
    const hash = crypto.createHash('md5').update(imagePng).digest('hex');
    return { key: 'img:' + hash, payload: { kind: 'image', dataUrl: 'data:image/png;base64,' + imagePng.toString('base64') } };
  }
  const rawText = String(text || '');
  if (rawText.trim()) {
    const hash = crypto.createHash('md5').update(rawText).digest('hex');
    if (rawText.length > COLLECT_MAX_TEXT) return { key: 'big:' + hash, payload: null };
    return { key: 'txt:' + hash, payload: { kind: 'text', text: rawText } };
  }
  return { key: 'empty', payload: null };
}

ipcMain.handle('collect:watch-start', async (e) => {
  if (!fromMain(e)) return false;
  try { return await startCollectWatch(); } catch (_) { return false; }
});
ipcMain.handle('collect:watch-stop', (e) => (fromMain(e) ? stopCollectWatch() : false));
```

**（7）录入图片 IPC 校验 + 拖拽素材校验 + ComfyUI 导出 await**

```js
handle('collect:saveImages', (e, dataUrls) => {
  if (!fromMain(e)) return { db: store.publicDB(), assetIds: [], failed: Array.isArray(dataUrls) ? dataUrls.length : 0 };
  const r = store.importImageDataUrls(Array.isArray(dataUrls) ? dataUrls : []);
  return { db: store.publicDB(), assetIds: r.ids, failed: r.failed };
}, () => ({ db: safeDB(), assetIds: [], failed: 0 }));

ipcMain.on('asset:drag', (e, assetId) => {
  if (!fromMain(e)) return;
  const a = store.getAssetRaw(assetId);
  /* ……原逻辑不变…… */
});

handle('export:comfy', async (_e, roundId) => {
  const res = store.comfyExport(roundId);
  if (res && res.json) { try { await clipboard.writeText(String(res.json)); } catch (_) {} }
  return res;
}, null);
```

**（8）`before-quit` 统一清理**

```js
app.on('before-quit', () => {
  app.isQuitting = true;
  stopCollectWatch();
  stopDragTimer();
  drag = null;
  clearTimeout(hideFallback);
  hideFallback = null;
  clearTimeout(badgeTimer);
  badgeTimer = null;
  if (syncTimer) { clearInterval(syncTimer); syncTimer = null; }
  if (uploadTimer) { clearInterval(uploadTimer); uploadTimer = null; }
  if (syncBootTimer) { clearTimeout(syncBootTimer); syncBootTimer = null; }
  if (uploadBootTimer) { clearTimeout(uploadBootTimer); uploadBootTimer = null; }
  globalShortcut.unregisterAll();
});
```

### 3.2 `src/store.js`

**（1）`writeFileAtomic` 唯一临时名 + 失败清理**

```js
let atomicTmpSeq = 0;
function writeFileAtomic(target, content) {
  const tmp = `${target}.${process.pid}.${++atomicTmpSeq}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(tmp, content, 'utf8');
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    throw e;
  }
  for (let i = 0; i < 3; i++) {
    try { fs.renameSync(tmp, target); return; } catch (_) { /* 杀软/索引占用时重试 */ }
  }
  try {
    fs.writeFileSync(target, content, 'utf8');
    try { fs.unlinkSync(tmp); } catch (_) {}
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch (_) {}
    throw e;
  }
}
```

**（2）素材索引缓存：Set + byId + byHash**

```js
let assetSetCache = { arr: null, len: -1, set: null, byId: null, byHash: null };
function assetCache() {
  const arr = db.assets;
  if (assetSetCache.arr !== arr || assetSetCache.len !== arr.length) {
    const set = new Set(), byId = new Map(), byHash = new Map();
    arr.forEach((a) => {
      if (!a) return;
      if (a.id != null) set.add(a.id);
      if (typeof a.id === 'string' && !byId.has(a.id)) byId.set(a.id, a);
      if (typeof a.hash === 'string' && a.hash && !byHash.has(a.hash)) byHash.set(a.hash, a);
    });
    assetSetCache = { arr, len: arr.length, set, byId, byHash };
  }
  return assetSetCache;
}
function assetIdSet() { return assetCache().set; }

function getAssetRaw(id) {
  if (!id) return null;
  return assetCache().byId.get(id) || null;
}
```

> `init()` 里重置缓存处同步改为 `assetSetCache = { arr: null, len: -1, set: null, byId: null, byHash: null };`

**（3）`storeBuffer` 用 hash 表查重 + 原子写原图**

```js
function storeBuffer(buf, ext, name) {
  if (!buf || !buf.length || buf.length > MAX_ASSET_BYTES) return null;
  const cleanExt = normExt(ext);
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
  const id = 'a_' + hash;
  const exist = assetCache().byHash.get(hash) || null;

  if (exist && fs.existsSync(exist.file)) {
    /* ……原逻辑不变…… */
    return { asset: exist, isNew: false };
  }

  const file = assetFilePath(id, cleanExt);
  const thumb = assetThumbPath(id);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.dirname(thumb), { recursive: true });
  writeFileAtomic(file, buf); // 原子写入 + 改名重试：避免杀软/索引占用时落下半截图片

  const size = makeThumb(file, thumb) || { width: 0, height: 0 };
  /* ……以下原逻辑不变…… */
}
```

**（4）`setSlot` 用集合判断素材存在**

```js
function setSlot(roundId, slot, assetId) {
  const r = getRound(roundId);
  if (!r || !['ref', 'product', 'output'].includes(slot)) return publicDB();
  const s = r.slots;
  const id = assetId || null;
  if (id && !assetIdSet().has(id)) return publicDB(); // 不写入库里不存在的素材 id
  /* ……以下原逻辑不变…… */
}
```

### 3.3 `src/renderer/app.js`

**（1）`openCollectPool()` 检查监听启动结果**

```js
  async function openCollectPool() {
    const mask = $('#collectMask');
    if (!mask || !mask.hidden) return;
    mask.hidden = false;
    renderCollectPool();
    collectSetLive('wait');
    collect.watching = true;
    try {
      let started = true;
      if (PV.collectWatchStart) started = await PV.collectWatchStart();
      if (mask.hidden) { stopCollectWatch(); return; } // 等启动期间已被关掉：主进程的基线回来后会按代数放弃
      if (started === false) {
        collect.watching = false;
        collectSetLive('off');
        toast('剪贴板监听没启动成功：收起后再点一次「分组收集」');
        return;
      }
      collectSetLive('on');
    } catch (err) {
      collect.watching = false;
      collectSetLive('off');
      toast('剪贴板监听没启动成功：' + ((err && err.message) || '收起后再点一次「分组收集」'));
    }
  }
```

**（2）`#capSave` 补 `catch`**

```js
    try {
      /* ……保存逻辑不变…… */
      toast(parts.length ? `已存入 Inbox · 附 ${parts.join(' · ')}` : '已存入 Inbox（已写入 data.json，重启不丢）');
    } catch (err) {
      toast('保存失败：' + ((err && err.message) || '请稍后重试，内容还在输入框里'));
    } finally {
      capBusy = false;
    }
```

**（3）设置重置保留版本记录**

```js
  $('#setReset').addEventListener('click', () => {
    const seen = uiPrefs.lastSeenVersion; // 重置行间距不该顺手清掉「已看过更新说明」的版本记录
    uiPrefs = Object.assign({}, UI_PREF_DEF);
    if (seen) uiPrefs.lastSeenVersion = seen;
    applyUiPrefs();
    saveUiPrefs();
    syncSettingsInputs();
    toast('已恢复默认行间距');
  });
```

---

### 3.4 v0.4.7 复审改动（完整最终代码）

**（1）`src/main.js` · `readCollectClipboard()`：超限图片提前返回 + 超长文字轻量指纹**

```js
async function readCollectClipboard() {
  let imagePng = null;
  let text = '';
  try { text = String((await clipboard.readText()) || ''); } catch (_) { text = ''; }
  try {
    /* ……读取剪贴板图片的逻辑不变（clipboard.read → ClipboardItem → PNG Buffer）…… */
  } catch (_) { /* 剪贴板暂不可读就按空内容处理，下个周期再试 */ }
  if (imagePng && imagePng.length) {
    if (imagePng.length > COLLECT_MAX_BYTES) {
      // 超限图片只通知一次「太大没收」，不要继续往下走把随图附带的文字误收进文字池
      return { key: 'bigimg:' + imagePng.length, payload: { kind: 'toolarge', what: 'image', size: imagePng.length } };
    }
    const hash = crypto.createHash('md5').update(imagePng).digest('hex');
    return { key: 'img:' + hash, payload: { kind: 'image', dataUrl: 'data:image/png;base64,' + imagePng.toString('base64') } };
  }
  const rawText = String(text || '');
  if (rawText.trim()) {
    if (rawText.length > COLLECT_MAX_TEXT) {
      // 超长文字只按「长度 + 首尾 4KB 指纹」识别这一次复制：不再每 380ms 对整段大文本重算 MD5
      const n = rawText.length;
      const tail = n > 4096 ? rawText.slice(n - 4096) : '';
      const sig = crypto.createHash('md5').update(rawText.slice(0, 4096) + '\n' + tail).digest('hex');
      return { key: 'bigtxt:' + n + ':' + sig, payload: { kind: 'toolarge', what: 'text', size: n } };
    }
    const hash = crypto.createHash('md5').update(rawText).digest('hex');
    return { key: 'txt:' + hash, payload: { kind: 'text', text: rawText } };
  }
  return { key: 'empty', payload: null };
}
```

**（2）`src/renderer/app.js` · `handleCollectClipboard()`：给“太大没收”一句明确提示**

```js
  function handleCollectClipboard(payload) {
    if (!payload || !COLLECT) return;
    const mask = $('#collectMask');
    if (!mask || mask.hidden || collect.busy) return;
    if (payload.kind === 'toolarge') {
      // 主进程只放行 ≤80MB 图片 / ≤1MB 文字：超限时明确告诉用户这次没收，而不是静默丢弃
      const what = payload.what === 'image' ? '图片' : '文字';
      const mb = Math.max(0.1, (Number(payload.size) || 0) / 1048576).toFixed(1);
      toast(`这次复制的${what}太大（约 ${mb} MB），超出盒子池单次上限，没有收进来`, { ms: 2400 });
      return;
    }
    const kind = COLLECT.classifyClip({ hasImage: payload.kind === 'image', text: payload.kind === 'text' ? payload.text : '' });
    if (kind === 'image') collectAddImage(payload.dataUrl);
    else if (kind === 'link') collectSetLinkText(payload.text);
    else if (kind === 'text') collectAddText(payload.text);
  }
```

**（3）`src/renderer/ball.js` · 拖拽兜底收尾（完整文件）**

```js
/* PromptVault 悬浮球交互（从 ball.html 内联脚本拆出，便于启用严格 CSP） */
(function () {
  'use strict';
  var ball = document.getElementById('ball');
  var dragging = false;
  var dragPid = null;

  // Inbox 待归位角标：由主进程推送（0 时隐藏）
  try {
    window.pv.onBadge(function (n) {
      var b = document.getElementById('badge');
      if (!b) return;
      b.textContent = n;
      b.hidden = !n;
    });
  } catch (_) {}

  ball.addEventListener('pointerdown', function (e) {
    if (e.button !== 0 || dragging) return;
    e.preventDefault();
    dragging = true;
    dragPid = e.pointerId;
    try { ball.setPointerCapture(e.pointerId); } catch (_) {}
    document.body.classList.add('dragging');
    try {
      window.pv.ballDragStart();
    } catch (_) {
      // preload 未就绪或调用失败：立刻回滚，避免鼠标已松开但还停在拖拽状态
      dragging = false;
      dragPid = null;
      document.body.classList.remove('dragging');
    }
  });

  function endDrag(e) {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('dragging');
    try {
      if (dragPid !== null && (!e || e.pointerId === undefined || e.pointerId === dragPid)) {
        ball.releasePointerCapture(dragPid);
      }
    } catch (_) {}
    dragPid = null;
    try { window.pv.ballDragEnd(); } catch (_) {}
  }

  ball.addEventListener('pointerup', endDrag);
  ball.addEventListener('pointercancel', endDrag);
  // 拖拽指针被系统收走（切窗口 / 锁屏 / 触控中断）也要通知主进程停表
  ball.addEventListener('lostpointercapture', endDrag);
  window.addEventListener('blur', function () { if (dragging) endDrag(); });

  // 屏蔽右键菜单，避免遮挡悬浮球
  window.addEventListener('contextmenu', function (e) { e.preventDefault(); });
})();
```

**（4）`src/renderer/share.js` · 复制按钮统一兜底 + `boot()` 失败提示**

```js
    const copyText = async (text, okMsg) => {
      try {
        const ok = await window.pv.copy(text);
        toast(ok === false ? '复制失败：剪贴板不可用，请手动选中文字复制' : okMsg);
      } catch (_) {
        toast('复制失败：剪贴板不可用，请手动选中文字复制');
      }
    };
    $('#cpPos').addEventListener('click', () => { copyText($('#posText').innerText, '已复制正向词'); });
    $('#cpAll').addEventListener('click', () => {
      const txt = `正向：${$('#posText').innerText}\n\n负向：${$('#negText').innerText}\n\n参数：${s.paramsText}`;
      copyText(txt, '已复制整包');
    });
  }
  boot().catch(() => {
    const w = $('#wrap');
    if (w) w.innerHTML = '快照页加载失败，请关闭窗口后重新打开。';
  });
```

---

## 四、BUG 修复说明

| 编号 | 位置 | 现象 | 产生原因 | 修复方案 |
| --- | --- | --- | --- | --- |
| B1 | `main.js` · `clipboard:write`、`export:comfy` | 复制整包 / 复制提示词 / 导出 ComfyUI 工作流时，界面提示“已复制”，但剪贴板可能还没写完；写入失败也没有任何反馈 | Electron 45 把 `clipboard.writeText()` 改成返回 Promise，旧代码没有 `await`，函数提前返回 `true`，被拒绝的 Promise 变成未处理异常 | 处理函数改为 `async`，`await clipboard.writeText(...)` 后再返回结果 |
| B2 | `app.js` · `openCollectPool()` | 快速关闭再打开分组收集盒子池时，顶部状态可能显示“正在监听剪贴板”，但实际复制内容没有进池子 | 主进程 `startCollectWatch()` 在代数变化时返回 `false` 表示放弃启动，渲染层没有检查返回值 | 读取返回值，为 `false` 时恢复“监听已暂停”并 toast 提示重试 |
| B3 | `app.js` · `#capSave` | 保存 Inbox 时如果 IPC 异常，按钮解锁但界面无任何提示，用户可能误以为已保存 | 事件回调是 `async`，只有 `try/finally` 没有 `catch`，异常变成未处理 Promise 拒绝 | 增加 `catch`，toast 告知保存失败且内容仍保留；`finally` 继续负责解锁 |
| B4 | `app.js` · `#setReset` | 在设置里点一次“恢复默认行间距”后，下次启动会重新弹出“已更新到 vX”的更新说明 | `uiPrefs = Object.assign({}, UI_PREF_DEF)` 整对象替换，把 `lastSeenVersion` 一起清掉了 | 重置前保存 `lastSeenVersion`，重置后写回 |
| B5 | `main.js` · `before-quit` / `closed` / `createBall` | 退出时剪贴板监听定时器、隐藏兜底定时器、徽标定时器没有统一清理；窗口关闭后仍可能触发回调 | 清理分散且遗漏 | `before-quit` 调用 `stopCollectWatch()` 并清理 `hideFallback`、`badgeTimer`、拖拽、同步定时器；`closed` 事件也清理对应句柄 |
| B6 | `main.js` · `saveCfg()` | 极端情况下（写到一半进程结束）`ball-pos.json` 变成半截 JSON，悬浮球位置恢复失败 | 直接 `writeFileSync` 覆盖目标文件，不是原子替换 | 先写临时文件再 `rename`，失败回退直写，并清理临时文件 |
| B7 | `store.js` · `writeFileAtomic`、`storeBuffer` | 固定 `.tmp` 文件名在异常残留或并发写入时可能互相覆盖；素材原图写入只有一次 rename，Windows 被占用时会导入失败 | 临时文件名固定；图片落盘没有复用带重试的原子写 | 临时文件名加 pid + 序号 + 随机串并保证失败清理；`storeBuffer` 改用 `writeFileAtomic` 写原图 |
| B8（隐患） | `main.js` · 多个敏感 IPC、`readCollectClipboard` | 任一页面都能冒名发 `win:quit` 等信令；复制超大文字可能卡死界面 | IPC 未校验发送方；文字无上限 | 增加 `fromMain` / `fromBall` 校验；文字超过 1MB 只更新指纹不传内容 |
| B9（性能） | `store.js` · `getAssetRaw` / `storeBuffer` / `setSlot` | 素材多时每次查找/导入都全表线性扫描 | 直接 `Array.find/some` | 缓存 Set + id Map + hash Map，均摊 O(1)，失效条件为数组引用或长度变化 |
| B10（v0.4.7） | `ball.js` · 悬浮球拖拽 | 拖拽中切窗口 / 锁屏 / 指针被系统收走后，鼠标已松开悬浮球仍跟着鼠标跑 | 只监听 `pointerup/pointercancel`，没有处理 `lostpointercapture` 与窗口失焦，主进程 16ms 定时器收不到 `ball:drag-end` | 补 `lostpointercapture` + `window.blur` 收尾；记录 `dragPid`；启动调用抛错时回滚状态 |
| B11（v0.4.7） | `main.js` · `readCollectClipboard` | 复制超大图片时不但没收，反而把图片附带的文字收进了文字池 | 图片超限时 `if` 不成立后继续执行文字分支 | 读到图片即判断大小，超限直接返回 `toolarge` 提示，不再落入文字分支 |
| B12（v0.4.7） | `main.js` · 分组收集轮询 | 剪贴板放着几 MB 大文本时，每 380ms 都对整段文本重算 MD5，主进程持续占 CPU | 超限文本仍先算整段哈希 | 用“长度 + 首尾 4KB”轻量指纹，只在内容变化时通知一次 |
| B13（v0.4.7） | `app.js` · `handleCollectClipboard` | 超限内容被静默丢弃，用户无任何反馈 | 超限 payload 为 `null` | 新增 `toolarge` 分支统一 toast 说明本次没收 |
| B14（v0.4.7） | `share.js` · 只读快照页 | 复制按钮失败时无提示 / 产生未处理 Promise 拒绝；快照渲染异常时整页空白无说明 | 直接 `await window.pv.copy(...)` 且不看返回值；`boot()` 未 `catch` | 统一 `copyText()` 捕获异常并检查 `false` 返回值；`boot().catch()` 显示加载失败提示 |

> 所有修复均不改变界面交互与数据格式：`data.json` 结构、`library/` 文件布局、IPC 通道名与参数、分组收集的四行交互规则全部保持原样。

---

## 五、验证记录

**v0.4.7 复审（本轮，最终代码状态）**

| 验证项 | 命令 | 结果 |
| --- | --- | --- |
| 语法检查 | `node --check src/main.js && node --check src/store.js && node --check src/renderer/app.js && node --check src/renderer/ball.js && node --check src/renderer/share.js` | 全部通过 |
| 核心纯逻辑单测 | `node tools/unit-core.mjs` | **34/34 通过** |
| 重点专项（分组收集 / 大图切换 / 快照编辑） | `env -u ELECTRON_RUN_AS_NODE node tools/run-all.js v045 v046 extra` | **4/4 项通过**：`test-v045` 42/42、`test-v046`（含 7 项大图预览切换断言）21/21、`test-extra` 31/31、`test-cap-extra` 18/18 |
| 全量回归自检 | `env -u ELECTRON_RUN_AS_NODE node tools/run-all.js` | **39/39 项全部通过**（700 秒；含 `test-v045` 42/42、`test-v046` 21/21、`test-v044` 37/37、`test-org` 66/66、`test-sync` 47/47、`test-storage` 30/30、`unit-core` 34/34 等） |

**首轮 v0.4.5 记录（当时验证，修复均保留至今）**

| 验证项 | 命令 | 结果 |
| --- | --- | --- |
| 语法检查 | `node --check src/main.js && node --check src/store.js && node --check src/renderer/app.js` | 全部通过 |
| 核心纯逻辑单测 | `node tools/unit-core.mjs` | **34/34 通过** |
| 分组收集专项自检 | `env -u ELECTRON_RUN_AS_NODE node tools/run-all.js v045` | **41/41 通过**（v0.4.6 后扩充为 42/42） |
| 全量回归自检 | `env -u ELECTRON_RUN_AS_NODE node tools/run-all.js` | **38/38 项全部通过**（651s） |

> 说明：`dist/` 中现有的 v0.4.6 便携版 EXE / 含数据 zip 是**本次 v0.4.7 代码与修复之前**打包的产物；如需把 v0.4.7 与这些修复带进安装包，在项目根目录执行 `npm run dist`（并重新组装含数据包）即可。本次未重新打包，避免覆盖已交付文件。

---

## 六、给编程新手的 5 条速记

1. **看到返回 Promise 的函数，要么 `await`，要么 `.then(..., 失败回调)`**——尤其是 `async` 的 Electron 新 API；不处理就等于把错误扔掉。
2. **`try { ... } catch { ... } finally { ... }` 是“失败也不失控”的三件套**：`try` 干活，`catch` 兜底提示，`finally` 收尾（比如解锁按钮）。
3. **“原子写”= 先把新内容写到旁边的临时文件，再改名替换目标文件**：改名在大多数系统里是一次完成的，不会出现写一半的半截文件。
4. **频繁查找用 `Set` / `Map`，不要每次 `find`**：数组 `find` 是逐个点名，数据多了就慢；建一次索引表后查询是“直达”。
5. **状态要跟着事实走**：主进程没启动成功，界面就不能显示“运行中”——永远检查调用结果再改 UI。
