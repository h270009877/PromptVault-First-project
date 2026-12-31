/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.3.2 代码审查修复（同步通知）：自动上传走「已自动上传」提示，不被误当成收件；收件才提示「收到」 */
const { app } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-review-ui-ud');
const SYNC = tempDir('test-review-ui-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 120000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

app.whenReady().then(async () => {
  try {
    await sleep(2500);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(1000);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const waitToast = async (re, ms = 700) => {
      const t0 = Date.now();
      let text = '';
      while (Date.now() - t0 < ms) {
        text = await js(`document.getElementById('toast').textContent`);
        if (re.test(text)) break;
        await sleep(60);
      }
      return text;
    };
    const clearToast = () => js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; return true; })()`);

    // 1) 自动上传结果（带 sent / images）：只提示上传，不提示收到、不刷库
    await clearToast();
    mw.webContents.send('sync:state', { res: { type: 'send', ok: true, sent: 2, images: 3 }, state: null });
    let t = await waitToast(/已自动上传|收到/);
    check('AUTO_UPLOAD_TOASTS_UPLOAD_ONLY', /已自动上传 2 条素材包（图片 3 张）/.test(t) && !/收到/.test(t), { toast: t });

    // 2) 自动上传但没有改动（sent=0, images=0）：不弹任何同步提示
    await clearToast();
    mw.webContents.send('sync:state', { res: { type: 'send', ok: true, sent: 0, images: 0, msg: '没有新改动需要发送' }, state: null });
    await sleep(350);
    t = await js(`document.getElementById('toast').textContent`);
    check('AUTO_UPLOAD_NOOP_SILENT', !/已自动上传|收到/.test(t), { toast: t });

    // 3) 自动收件结果（added / updated）：提示收到
    await clearToast();
    mw.webContents.send('sync:state', { res: { ok: true, added: 1, updated: 2, skipped: 0, images: 0, bundles: 1, bad: 0 }, state: null });
    t = await waitToast(/收到|已自动上传/);
    check('AUTO_SCAN_TOASTS_RECEIVED', /收到 1 条新素材、更新 2 条/.test(t), { toast: t });

    console.log(`RESULT passed=${passed} failed=${failed}`);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('ERROR', e && e.stack ? e.stack : e);
    app.exit(2);
  }
});
