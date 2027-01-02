// @ts-check
/* ============================================================
   PromptVault · 主界面逻辑（渲染层）入口
   - 原单文件 IIFE 已按功能拆为 src/renderer/app/*.js 原生 ES Module（无需打包器）
   - 通过 preload 暴露的 window.pv 调用主进程；任何写操作经主进程立即落盘（本地 JSON）
   - 概念：主线 → 轮次（素材包：正向词 / 反向词 / 参考图 / 编辑图 / 成品图）→ 改动对比
   - 内嵌「提示词拆解台」（src/renderer/splitter/，pvsplitter:// 本地协议，无端口不联网）
   - 各版本变更记录见仓库根目录 CHANGELOG.md；界面版本号由 APP_VERSION 定义
   ============================================================ */
/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
// 模块按原脚本从上到下的顺序求值：先 core（公共常量/状态就绪），再各功能模块注册事件与渲染。
import './app/core.js';
import './app/gallery.js';
import './app/dialogs.js';
import './app/sync.js';
import './app/browsing.js';
import './app/editor.js';
import './app/media.js';
import './app/capture.js';
import './app/modal-guard.js';
import './app/shell.js';
import { coreHooks } from './app/core.js';
import { renderAll } from './app/gallery.js';
import { hidePoolPreview } from './app/media.js';
import { initDialogs } from './app/dialogs.js';
import { initSync } from './app/sync.js';
import { initBrowsing } from './app/browsing.js';
import { initEditor } from './app/editor.js';
import { initMedia } from './app/media.js';
import { initCapture } from './app/capture.js';
import { initModalGuard } from './app/modal-guard.js';
import { initShell } from './app/shell.js';
import { boot } from './app/shell.js';

// 原 IIFE 内 core 直接调用 gallery/media 的两个回调，改为由入口注入，打破循环依赖的求值顺序。
coreHooks.renderAll = renderAll;
coreHooks.hidePoolPreview = hidePoolPreview;

// 顶层事件注册/订阅等副作用推迟到所有模块求值完成之后，按原顺序执行；避免循环依赖下读取 TDZ 绑定。
initDialogs();
initSync();
initBrowsing();
initEditor();
initMedia();
initCapture();
initModalGuard(); // v0.8.5【弹窗防意外退出】：在所有弹窗遮罩上接管「点空白不关闭、抖动 5 秒」
initShell();

// 启动流程与原来一致：所有模块求值完成（事件已绑定）后才 boot。
boot();
