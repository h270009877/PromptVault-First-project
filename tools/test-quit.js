/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.5.1：关闭行为
   - 右上角 ✕（标题栏退出按钮）与系统关闭主窗口（Alt+F4 / 任务栏关闭 / close 事件）都要彻底退出：
     主窗口、悬浮球、托盘、同步定时器、剪贴板监听随进程一起结束
   - 「—」收起到桌面悬浮球（win:hide / Esc）仍保持后台常驻，不误退 */
const { app } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');

const ROOT = path.join(__dirname, '..');
const CHILD_MAIN = path.join(ROOT, 'src', 'main.js');
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

function childSource(mode, ud, syncDir) {
  return `
const { app, BrowserWindow, Tray } = require('electron');
app.setPath('userData', ${JSON.stringify(ud)});
process.env.PV_SYNC_DIR = ${JSON.stringify(syncDir)};
const mainMod = require(${JSON.stringify(CHILD_MAIN)});
// v0.8.1 托盘残影回归：记录真实 Tray.destroy 的调用时刻与 will-quit 时刻。
const originalTrayDestroy = Tray.prototype.destroy;
Tray.prototype.destroy = function () {
  console.log('CHILD_TRAY_DESTROY ' + Date.now());
  return originalTrayDestroy.call(this);
};
app.on('will-quit', () => console.log('CHILD_WILL_QUIT ' + Date.now()));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mode = ${JSON.stringify(mode)};
app.whenReady().then(async () => {
  await sleep(1800);
  const mw = mainMod.getMainWin();
  if (!mw) { console.log('CHILD_NO_MAIN'); app.exit(9); return; }
  mainMod.showMain();
  await sleep(700);
  console.log('CHILD_READY ' + Date.now());
  if (mode === 'wmclose') {
    mw.close();
  } else if (mode === 'x') {
    await mw.webContents.executeJavaScript("document.getElementById('btnQuit').click(); true", true).catch(() => {});
  } else if (mode === 'hide') {
    await mw.webContents.executeJavaScript("document.getElementById('btnHide').click(); true", true).catch(() => {});
    await sleep(700);
    const w = mainMod.getMainWin();
    const hidden = !!(w && !w.isDestroyed() && !w.isVisible());
    console.log('CHILD_HIDE ' + hidden + ' windows=' + BrowserWindow.getAllWindows().length);
    console.log('CHILD_ALIVE');
    app.exit(0);
  }
});
`;
}

function runChild(mode, timeoutMs) {
  return new Promise((resolve) => {
    const ud = tempDir('test-quit-' + mode + '-ud');
    const sync = tempDir('test-quit-' + mode + '-sync');
    const script = path.join(tempDir('test-quit-' + mode + '-script'), 'child.js');
    fs.writeFileSync(script, childSource(mode, ud, sync), 'utf8');
    const env = Object.assign({}, process.env);
    delete env.ELECTRON_RUN_AS_NODE;
    const t0 = Date.now();
    const child = spawn(process.execPath, [script], { cwd: ROOT, env, windowsHide: true });
    let out = '';
    let killed = false;
    child.stdout.on('data', (d) => { out += String(d); });
    child.stderr.on('data', (d) => { out += String(d); });
    const timer = setTimeout(() => { killed = true; try { child.kill(); } catch (_) {} }, timeoutMs);
    child.on('close', (code) => {
      const closeAt = Date.now();
      clearTimeout(timer);
      const readyAt = Number((out.match(/CHILD_READY (\d+)/) || [])[1] || 0);
      const destroyMatches = Array.from(out.matchAll(/CHILD_TRAY_DESTROY (\d+)/g));
      const willQuitAt = Number((out.match(/CHILD_WILL_QUIT (\d+)/) || [])[1] || 0);
      const destroyAt = destroyMatches.length ? Number(destroyMatches[0][1]) : 0;
      resolve({ code, out, killed, closeAt, destroyAt, willQuitAt, destroyCount: destroyMatches.length, elapsed: readyAt ? closeAt - readyAt : closeAt - t0 });
    });
  });
}

app.disableHardwareAcceleration(); // 本脚本只负责拉起子进程，不需要 GPU
app.whenReady().then(async () => {
  const wm = await runChild('wmclose', 15000);
  check('SYSTEM_CLOSE_QUITS_FULLY', !wm.killed && wm.code === 0 && /CHILD_READY/.test(wm.out) && wm.elapsed < 8000, { code: wm.code, killed: wm.killed, ms: wm.elapsed });
  // Explorer 处理 Shell_NotifyIcon(NIM_DELETE) 是异步的：销毁托盘后至少让事件循环存活一个宽限期，再真正退出。
  check('SYSTEM_CLOSE_DISPOSES_TRAY_WITH_GRACE', wm.destroyCount === 1 && wm.destroyAt > 0 && wm.willQuitAt - wm.destroyAt >= 220 && wm.closeAt - wm.destroyAt >= 220,
    { destroyCount: wm.destroyCount, destroyToWillQuitMs: wm.willQuitAt - wm.destroyAt, destroyToExitMs: wm.closeAt - wm.destroyAt });

  const x = await runChild('x', 15000);
  check('TITLEBAR_QUIT_QUITS_FULLY', !x.killed && x.code === 0 && /CHILD_READY/.test(x.out) && x.elapsed < 8000, { code: x.code, killed: x.killed, ms: x.elapsed });
  check('TITLEBAR_QUIT_DISPOSES_TRAY_WITH_GRACE', x.destroyCount === 1 && x.destroyAt > 0 && x.willQuitAt - x.destroyAt >= 220 && x.closeAt - x.destroyAt >= 220,
    { destroyCount: x.destroyCount, destroyToWillQuitMs: x.willQuitAt - x.destroyAt, destroyToExitMs: x.closeAt - x.destroyAt });

  const hide = await runChild('hide', 15000);
  check('HIDE_TO_BALL_KEEPS_BACKGROUND', !hide.killed && hide.code === 0 && /CHILD_HIDE true/.test(hide.out) && /CHILD_ALIVE/.test(hide.out), { code: hide.code, ms: hide.elapsed });

  console.log(`DONE ${passed}/${passed + failed}`);
  app.exit(failed ? 1 : 0);
});
