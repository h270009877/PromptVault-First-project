/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 打包产物端到端核查（v0.6.1）：顶栏「帮助」按钮真的能打开打包后的离线操作手册
   用法：node tools/verify-help-packaged.js [exePath]
   默认 exePath = dist/win-unpacked/PromptVault.exe（或传入 dist/PromptVault-0.6.1-免安装目录版/PromptVault.exe）
   做法：
   1) 用 --remote-debugging-port 启动打包后的 EXE（真实主界面 + 真实 app.asar）；
   2) 通过 Chrome DevTools 协议在主界面里点击 #btnHelp；
   3) 确认新出现一个页面目标：file://…/resources/app.asar/docs/PromptVault-操作手册.html，
      标题含版本号，页面里 15 个目录章节齐全、没有 Node 权限（typeof require === 'undefined'）。
   注意：会在 EXE 所在目录生成 PromptVault-data 运行数据（与真实启动一致）；对交付目录核查时请先复制到临时目录。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const PKG = require(path.join(ROOT, 'package.json'));
const EXE = path.resolve(process.argv[2] || path.join(ROOT, 'dist', 'win-unpacked', 'PromptVault.exe'));
const PORT = Number(process.env.PV_CDP_PORT || 9433);
const BASE = 'http://127.0.0.1:' + PORT;

let pass = 0, fail = 0;
function ok(cond, name, extra) {
  if (cond) { pass++; console.log('PASS ' + name); }
  else { fail++; console.log('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function targets() {
  try {
    const r = await fetch(BASE + '/json/list');
    if (!r.ok) return null;
    return await r.json();
  } catch (_) { return null; }
}

function cdp(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let seq = 0;
    const timer = setTimeout(() => { try { ws.close(); } catch (_) {} reject(new Error('CDP 连接超时')); }, 8000);
    ws.onopen = () => {
      clearTimeout(timer);
      resolve({
        send: (method, params) => new Promise((res, rej) => {
          const id = ++seq;
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method, params: params || {} }));
          setTimeout(() => { if (pending.has(id)) { pending.delete(id); rej(new Error('CDP 调用超时 ' + method)); } }, 8000);
        }),
        close: () => { try { ws.close(); } catch (_) {} },
      });
    };
    ws.onerror = (e) => { clearTimeout(timer); reject(new Error('CDP 连接失败 ' + ((e && e.message) || ''))); };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (_) { return; }
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        if (m.error) p.rej(new Error(m.error.message || 'CDP error')); else p.res(m.result);
      }
    };
  });
}

async function evalJs(wsUrl, expression) {
  const c = await cdp(wsUrl);
  try {
    const r = await c.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r && r.exceptionDetails) throw new Error('页面脚本异常：' + JSON.stringify(r.exceptionDetails.exception || r.exceptionDetails));
    return r && r.result ? r.result.value : undefined;
  } finally { c.close(); }
}

(async () => {
  if (!fs.existsSync(EXE)) { console.error('EXE 不存在：' + EXE); process.exit(2); }
  const env = Object.assign({}, process.env);
  delete env.ELECTRON_RUN_AS_NODE; // 若命令行设过它，Electron 会退化成普通 Node，起不了窗口
  const child = spawn(EXE, ['--remote-debugging-port=' + PORT, '--remote-allow-origins=*'], {
    cwd: path.dirname(EXE), env, stdio: 'ignore', windowsHide: false,
  });
  const kill = () => {
    if (!child || child.killed) return;
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    else try { child.kill('SIGKILL'); } catch (_) {}
  };
  let list = null;
  try {
    // 1) 等主界面页面目标出现（最多 40 秒：启动 + 悬浮球 + 主窗口加载）
    let main = null;
    for (let i = 0; i < 160 && !main; i++) {
      list = await targets();
      if (list) main = list.find((t) => t.type === 'page' && /\/src\/renderer\/index\.html(?:$|[?#])/.test(decodeURIComponent(t.url || '')));
      if (!main) await sleep(250);
    }
    ok(!!main, 'PACKAGED_MAIN_TARGET_UP', main ? main.title : list);
    if (!main) throw new Error('主界面页面目标没出现');

    // 等主界面里的帮助按钮就绪
    let btnReady = false;
    for (let i = 0; i < 60 && !btnReady; i++) {
      try {
        // 等界面真正启动完成（boot 结束时会给 #app 加 enter 类），不然按钮可能还没绑定点击事件
        btnReady = await evalJs(main.webSocketDebuggerUrl, `!!document.querySelector('#btnHelp') && typeof window.pv.openHelp === 'function' && !!(document.getElementById('app') && document.getElementById('app').classList.contains('enter'))`);
      } catch (_) {}
      if (!btnReady) await sleep(250);
    }
    ok(btnReady, 'PACKAGED_HELP_BUTTON_READY');
    if (!btnReady) throw new Error('主界面没找到 #btnHelp');

    const btn = await evalJs(main.webSocketDebuggerUrl, `JSON.stringify((() => { const b = document.querySelector('#btnHelp'); const r = b.getBoundingClientRect(); return { text: b.textContent.trim(), w: Math.round(r.width), h: Math.round(r.height) }; })())`);
    ok(/"text":"帮助"/.test(btn) && JSON.parse(btn).w > 40, 'PACKAGED_HELP_BUTTON_VISIBLE', btn);

    // 2) 点击「帮助」→ 等手册窗口的页面目标出现（首次点击若碰巧赶上界面刚启动就再点一次）
    let help = null;
    for (let attempt = 0; attempt < 2 && !help; attempt++) {
      await evalJs(main.webSocketDebuggerUrl, `document.querySelector('#btnHelp').click(); true`);
      for (let i = 0; i < 48 && !help; i++) {
        await sleep(250);
        list = await targets();
        if (list) help = list.find((t) => t.type === 'page' && decodeURIComponent(t.url || '').indexOf('PromptVault-操作手册.html') >= 0);
      }
    }
    const helpUrl = help ? decodeURIComponent(help.url || '').replace(/\//g, '\\') : '';
    ok(!!help && /app\.asar\\docs\\PromptVault-操作手册\.html$/i.test(helpUrl),
      'PACKAGED_HELP_TARGET_FROM_ASAR', help ? helpUrl.slice(-90) : list);
    // 页面目标刚出现时手册文档可能还没加载完（机器繁忙时更明显）：轮询等渲染完成再断言标题与内容
    let helpDoc = null;
    if (help) {
      for (let i = 0; i < 60; i++) {
        try {
          const raw = await evalJs(help.webSocketDebuggerUrl, `JSON.stringify({ ready: document.readyState, toc: document.querySelectorAll('.toc a').length, h2: document.querySelectorAll('h2').length, requireType: typeof require, pvType: typeof window.pv, hero: (document.querySelector('.hero .v') || {}).textContent || '', title: document.title })`);
          helpDoc = JSON.parse(raw);
          if (helpDoc.ready === 'complete' && helpDoc.toc > 0) break;
        } catch (_) { /* 页面还在加载 */ }
        await sleep(250);
      }
      // 标题以页面里读到的 document.title 为准（CDP 目标列表里的 title 可能滞后于文档加载）
      if (helpDoc && helpDoc.title) help.title = helpDoc.title;
    }
    ok(!!help && String(help.title || '').indexOf('操作手册 v' + PKG.version) >= 0,
      'PACKAGED_HELP_TITLE_HAS_VERSION', (helpDoc && helpDoc.title) || (help ? help.title : null));
    if (help && helpDoc) {
      const o = { toc: helpDoc.toc, h2: helpDoc.h2, requireType: helpDoc.requireType, pvType: helpDoc.pvType, hero: helpDoc.hero };
      ok(o.toc === 15 && o.h2 === 15 && String(o.hero).indexOf('v' + PKG.version) >= 0 && o.requireType === 'undefined' && o.pvType === 'undefined',
        'PACKAGED_HELP_RENDERED_AND_ISOLATED', o);
    } else {
      ok(false, 'PACKAGED_HELP_RENDERED_AND_ISOLATED', { help: !!help, doc: !!helpDoc });
    }
    // 3) 再点一次：不允许多开手册窗口
    await evalJs(main.webSocketDebuggerUrl, `window.pv.openHelp()`).catch(() => {});
    await sleep(700);
    list = await targets();
    const helps = (list || []).filter((t) => t.type === 'page' && decodeURIComponent(t.url || '').indexOf('PromptVault-操作手册.html') >= 0);
    ok(helps.length === 1, 'PACKAGED_HELP_SINGLE_WINDOW', { n: helps.length });
  } catch (e) {
    console.log('ERROR', (e && e.message) || e);
    fail++;
  } finally {
    kill();
    await sleep(500);
  }
  console.log(`\nRESULT ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
