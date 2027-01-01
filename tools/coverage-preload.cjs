/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* Electron 端到端覆盖率采集预加载（v0.7.2 工程优化批）
 *
 * 通过 NODE_OPTIONS=--require 注入到 Electron 主进程：
 *   1. 用 V8 Inspector 的 Profiler.startPreciseCoverage 采集主进程 JS 覆盖率
 *      （src/main.js、src/store.js、src/store/** 等）；
 *   2. 监听 web-contents-created，用 CDP 的 Profiler 域采集渲染进程覆盖率
 *      （src/renderer/** 的 ES Module / 页面脚本）；
 *   3. 在 app.exit() / app.quit() 前把主进程与各渲染进程的覆盖率合并写入
 *      PV_COV_DIR（Node V8 coverage 格式，可直接交给 c8 report 生成报告）。
 *
 * 未设置 PV_COV_DIR 时本文件什么也不做（避免影响 npm start）。
 * 这是测试基础设施，不属于随应用发布的代码。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const Module = require('module');

const DIR = process.env.PV_COV_DIR;
if (DIR) {
  let session = null;
  let electron = null;
  let hooked = false;
  let finishing = false;
  let finished = false;

  const log = (msg) => {
    if (process.env.PV_COV_DEBUG === '1') {
      try { fs.mkdirSync(DIR, { recursive: true }); fs.appendFileSync(path.join(DIR, 'debug.log'), msg + '\n'); } catch (_) { /* ignore */ }
    }
  };

  const write = (payload) => {
    fs.mkdirSync(DIR, { recursive: true });
    fs.writeFileSync(path.join(DIR, 'coverage-' + process.pid + '.json'), JSON.stringify(payload));
  };

  /** 主进程：takePreciseCoverage 的 callback 在 Electron 主线程上是同步调用的 */
  function takeMain() {
    if (!session) return [];
    let result = null;
    session.post('Profiler.takePreciseCoverage', (err, res) => { result = err ? null : res.result; });
    return result || [];
  }

  /** 逐窗口向渲染进程要覆盖率；窗口已销毁 / 无调试器就跳过 */
  async function takeRenderers() {
    const out = [];
    if (!electron || !electron.webContents) return out;
    for (const wc of electron.webContents.getAllWebContents()) {
      try {
        if (wc.isDestroyed() || !wc.debugger || !wc.debugger.isAttached()) continue;
        const res = await wc.debugger.sendCommand('Profiler.takePreciseCoverage');
        if (res && Array.isArray(res.result)) out.push(...res.result);
      } catch (e) {
        log('renderer take failed: ' + ((e && e.message) || e));
      }
    }
    return out;
  }

  async function finalize(reason) {
    if (finished) return;
    finished = true;
    try {
      const renderer = await takeRenderers();
      const main = takeMain();
      write({ result: main.concat(renderer), timestamp: Date.now(), reason });
      log('wrote coverage main=' + main.length + ' renderer=' + renderer.length + ' (' + reason + ')');
    } catch (e) {
      log('finalize failed: ' + ((e && e.stack) || e));
      try { write({ result: takeMain(), timestamp: Date.now(), error: String((e && e.message) || e) }); } catch (_) { /* ignore */ }
    }
  }

  try {
    const inspector = require('node:inspector');
    session = new inspector.Session();
    session.connect();
    session.post('Profiler.enable');
    session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true });
  } catch (e) {
    log('inspector init failed: ' + ((e && e.stack) || e));
  }

  // NODE_OPTIONS 的 --require 在 Electron 注册内置 'electron' 模块之前执行，
  // 因此这里拦截 Module._load：等业务代码第一次 require('electron') 时再拿到 app。
  const origLoad = Module._load;
  Module._load = function loaded(request, parent, isMain) {
    const exp = origLoad.apply(this, arguments);
    if (request === 'electron' && exp && exp.app && !hooked) {
      hooked = true;
      electron = exp;
      const app = exp.app;
      try {
        app.on('web-contents-created', (_ev, wc) => {
          try {
            wc.debugger.attach('1.3');
            wc.debugger.sendCommand('Profiler.enable')
              .then(() => wc.debugger.sendCommand('Profiler.startPreciseCoverage', { callCount: true, detailed: true }))
              .catch((e) => log('renderer profiler start failed: ' + ((e && e.message) || e)));
          } catch (e) {
            log('debugger attach failed: ' + ((e && e.message) || e));
          }
        });
        // 已存在的 webContents（正常不会，保险）
        for (const wc of exp.webContents.getAllWebContents()) {
          try {
            if (!wc.debugger.isAttached()) {
              wc.debugger.attach('1.3');
              wc.debugger.sendCommand('Profiler.enable').catch(() => {});
              wc.debugger.sendCommand('Profiler.startPreciseCoverage', { callCount: true, detailed: true }).catch(() => {});
            }
          } catch (_) { /* ignore */ }
        }
      } catch (e) {
        log('hook webcontents failed: ' + ((e && e.message) || e));
      }

      const origExit = app.exit.bind(app);
      app.exit = function coveredExit(code) {
        if (finishing) return origExit(code);
        finishing = true;
        finalize('app.exit').then(() => origExit(code), () => origExit(code));
        return undefined;
      };
      const origQuit = app.quit.bind(app);
      app.quit = function coveredQuit() {
        if (finishing) return origQuit();
        finishing = true;
        finalize('app.quit').then(() => origQuit(), () => origQuit());
        return undefined;
      };
      app.on('will-quit', () => { if (!finished) { try { write({ result: takeMain(), timestamp: Date.now(), reason: 'will-quit' }); } catch (_) { /* ignore */ } } });
      log('electron hooks installed');
    }
    return exp;
  };
  process.on('exit', () => {
    // 兜底：业务代码直接 process.exit 时拿不到渲染进程，但至少保存主进程覆盖率
    if (!finished && session) {
      try { write({ result: takeMain(), timestamp: Date.now(), reason: 'process.exit' }); } catch (_) { /* ignore */ }
    }
  });
}
