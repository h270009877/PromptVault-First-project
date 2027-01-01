/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检用事件驱动等待工具（仅测试侧，不参与产品运行）。
 *
 * 约定：这里没有「等固定毫秒数」再取状态的 sleep。所有状态等待都由真实事件触发：
 *   - 主进程：BrowserWindow 创建 / webContents did-finish-load / 窗口 paint 等事件；
 *   - 渲染进程：MutationObserver 观察 DOM 变化，或捕获产品 boot() 末尾广播的 pv:booted；
 *   - 超时只是失败保护（setTimeout 到点返回 false / reject），不是成功路径的等待手段。 */
'use strict';

const { app } = require('electron');

/** 等一个事件；timeoutMs 只用于超时失败保护。 */
function waitEvent(emitter, event, timeoutMs = 30000, label = event) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      emitter.removeListener(event, onEvent);
    };
    const onEvent = (...args) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(args.length > 1 ? args : (args[0] === undefined ? true : args[0]));
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('EVENT_TIMEOUT ' + label + ' (' + timeoutMs + 'ms)'));
    }, timeoutMs);
    emitter.once(event, onEvent);
  });
}

/** 等主窗口真正创建（main.js 在 app.whenReady 里异步初始化，可能晚于测试注册的 whenReady 回调）。 */
function waitForMainWindow(mainMod, timeoutMs = 30000) {
  const existing = mainMod.getMainWin();
  if (existing && !existing.isDestroyed()) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      clearTimeout(timer);
      app.removeListener('browser-window-created', onCreated);
    };
    const check = () => {
      if (settled) return;
      const w = mainMod.getMainWin();
      if (w && !w.isDestroyed()) {
        settled = true;
        cleanup();
        resolve(w);
      }
    };
    const onCreated = () => {
      // browser-window-created 在 new BrowserWindow() 构造过程中同步触发，此时 mainWin 还没赋值；
      // 推到下一 tick 再取 main.js 暴露的 getter，保证拿到的是同一次创建结果。
      setImmediate(check);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('MAIN_WINDOW_TIMEOUT'));
    }, timeoutMs);
    app.on('browser-window-created', onCreated);
    check(); // 注册监听后复查，避免刚好在检查与监听之间创建
  });
}

/** 等页面 load 完成（只认 webContents 的 did-finish-load 事件）。 */
async function waitForLoad(wc, timeoutMs = 30000) {
  if (wc.isDestroyed()) throw new Error('WEB_CONTENTS_DESTROYED');
  if (wc.isLoading() || wc.isLoadingMainFrame()) {
    await waitEvent(wc, 'did-finish-load', timeoutMs, 'did-finish-load');
  }
}

/**
 * 在页面里等一个条件变为真；条件变化由 MutationObserver 驱动，满足即返回 true。
 * expr 是页面可执行的表达式（可含闭包变量拼好的字符串），或一个无自由变量的函数。
 * 超时返回 false（不抛异常，便于测试把超时计为一条 FAIL 而不是整条脚本异常中断）。
 */
function waitFor(wc, expr, timeoutMs = 6000) {
  const source = typeof expr === 'function' ? '(' + expr.toString() + ')()' : '(' + String(expr) + ')';
  const code = 'new Promise((resolve) => {' +
    'let settled = false; let timer = 0; let observer = null;' +
    'const finish = (v) => { if (settled) return; settled = true; clearTimeout(timer); if (observer) observer.disconnect(); window.removeEventListener("pv:booted", evaluate); resolve(v); };' +
    'const evaluate = () => { if (settled) return; let ok = false; try { ok = !!(' + source + '); } catch (_) { ok = false; } if (ok) finish(true); };' +
    'observer = new MutationObserver(evaluate);' +
    'observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });' +
    'window.addEventListener("pv:booted", evaluate);' +
    'evaluate();' +
    'if (!settled) timer = setTimeout(() => finish(false), ' + Number(timeoutMs) + ');' +
    '})';
  return wc.executeJavaScript(code, true).catch((err) => {
    console.log('WAIT_EVAL_ERROR', String((err && err.message) || err).slice(0, 200));
    return false;
  });
}

/** 等产品 boot() 全部完成：产品在 boot 末尾设 data-pv-booted="1" 并派发 pv:booted。 */
async function waitForBoot(wc, timeoutMs = 30000) {
  const ok = await waitFor(wc, 'document.documentElement && document.documentElement.dataset.pvBooted === "1"', timeoutMs);
  if (!ok) throw new Error('APP_BOOT_TIMEOUT');
  return true;
}

/** 等下一个真实绘制帧（连续两次 requestAnimationFrame），替代固定等动画/截图前的 sleep。 */
async function nextPaint(wc) {
  return wc.executeJavaScript('new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))', true);
}

/** 重新加载并等 load + 应用就绪信号；返回后可立即查询/点击，不需要再盲等。 */
async function reloadAndWait(wc, timeoutMs = 30000) {
  const loaded = waitEvent(wc, 'did-finish-load', timeoutMs, 'reload did-finish-load');
  wc.reload();
  await loaded;
  await waitForBoot(wc, timeoutMs);
  return true;
}

module.exports = { waitEvent, waitForMainWindow, waitForLoad, waitFor, waitForBoot, nextPaint, reloadAndWait };
