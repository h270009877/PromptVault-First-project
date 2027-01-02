/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.8.4：真实 Electron 的自动更新界面与边界。
   只走 SELF_TEST 分支，不联网、不下载：验证脚注里「下载并更新 / 取消」默认隐藏且不溢出，
   检查更新在自检下仍给出本地错误提示，installUpdate / cancelUpdate 在自检下直接返回 selftest / 未进行，
   预加载暴露 onUpdateProgress。真实下载、校验、解压、PowerShell 替换由 tools/test-updater.mjs 覆盖。 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v084-ud');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD);
app.setPath('userData', TEST_UD);
delete process.env.PV_SYNC_DIR;
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 60000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
  else { failed++; console.log('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}

app.whenReady().then(async () => {
  try {
    const srcMain = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
    const srcPreload = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
    const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
    const srcCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.css'), 'utf8');
    const srcShell = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app', 'shell.js'), 'utf8');
    const srcUpdater = fs.readFileSync(path.join(ROOT, 'src', 'updater.js'), 'utf8');
    check('UPDATE_INSTALL_STATIC_WIRING_AND_OFFLINE_SELFTEST',
      PKG.version === '0.8.5'
      && srcMain.includes("handle('app:installUpdate'") && srcMain.includes("handle('app:cancelUpdate'")
      && /app:installUpdate[\s\S]{0,200}SELF_TEST\) return \{ ok: false, code: 'selftest'/.test(srcMain)
      && srcPreload.includes('installUpdate: () => invoke(\'app:installUpdate\')')
      && srcPreload.includes('cancelUpdate: () => invoke(\'app:cancelUpdate\')')
      && srcPreload.includes("ipcRenderer.on('update:progress'")
      && srcHtml.includes('id="updateInstall"') && srcHtml.includes('id="updateCancel"') && srcHtml.includes('当前 v0.8.5')
      && srcHtml.includes('id="updateCheck"') && srcHtml.includes('id="updateStatus"') && !srcHtml.includes('id="setUpdate"')
      && srcShell.includes('下载并更新') && srcCss.includes('.set-update-install')
      && srcUpdater.includes('isOfficialDownloadUrl') && srcUpdater.includes('PromptVault-data')
      && srcUpdater.includes('sha256File') && srcUpdater.includes('safeExtractZip'));
    await sleep(2200);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(700);
    mw.setBounds({ x: 30, y: 20, width: 1180, height: 860 });
    await sleep(800);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const read = () => js(`(() => {
      const pane = document.querySelector('[data-settings-pane="general"]');
      const btn = document.getElementById('updateCheck');
      const status = document.getElementById('updateStatus');
      const install = document.getElementById('updateInstall');
      const cancel = document.getElementById('updateCancel');
      const dot = document.getElementById('updateDot');
      const footer = btn.closest('.set-about');
      const hub = document.getElementById('settingsMask').querySelector('.settings-hub');
      const r = btn.getBoundingClientRect();
      const ir = install.getBoundingClientRect();
      const fr = footer.getBoundingClientRect();
      const pr = pane.getBoundingClientRect();
      const hr = hub.getBoundingClientRect();
      return {
        hubHidden: document.getElementById('settingsMask').hidden, text: status.textContent,
        error: status.classList.contains('is-error'), available: btn.classList.contains('is-available'),
        button: btn.textContent, disabled: btn.disabled, inFooter: btn.parentElement === footer,
        installHidden: install.hidden, installVisible: ir.width > 1 && ir.height > 1, installText: install.textContent,
        installDisabled: install.disabled, cancelHidden: cancel.hidden, dotHidden: dot.hidden,
        cancelVisible: cancel.getBoundingClientRect().width > 1,
        rect: { right: Math.round(r.right), bottom: Math.round(r.bottom) },
        footer: { right: Math.round(fr.right), bottom: Math.round(fr.bottom) },
        pane: { right: Math.round(pr.right), bottom: Math.round(pr.bottom) }, dialogBottom: Math.round(hr.bottom),
        over: pane.scrollWidth > pane.clientWidth + 1,
        hasProgressApi: typeof window.pv.onUpdateProgress === 'function',
        hasInstallApi: typeof window.pv.installUpdate === 'function',
        hasCancelApi: typeof window.pv.cancelUpdate === 'function',
      };
    })()`);
    await js(`document.getElementById('btnSettings').click()`); await sleep(360);
    let s = await read();
    check('UPDATE_INSTALL_ACTIONS_HIDDEN_BY_DEFAULT_AND_FIT_FOOTER',
      s.hubHidden === false && s.inFooter && s.button === '检查更新' && s.disabled === false
      && s.installHidden === true && s.installVisible === false && s.cancelHidden === true && s.dotHidden === true
      && s.cancelVisible === false
      && s.rect.right <= s.footer.right + 1 && s.rect.bottom <= s.footer.bottom + 1
      && s.footer.right <= s.pane.right + 1 && s.footer.bottom <= s.pane.bottom + 1 && s.footer.bottom < s.dialogBottom
      && s.over === false, s);
    check('UPDATE_INSTALL_DEFAULT_EXPLAINS_ONLINE_ONLY_AND_APIS',
      s.text.includes('仅点击检查时联网') && s.text.includes('v0.8.5')
      && s.hasProgressApi && s.hasInstallApi && s.hasCancelApi, s);
    await js(`document.getElementById('updateCheck').click()`);
    await sleep(500);
    s = await read();
    check('UPDATE_INSTALL_SELFTEST_CHECK_STAYS_LOCAL_AND_HIDES_INSTALL',
      s.error === true && s.available === false && s.text.includes('自检模式不访问网络')
      && s.button === '检查更新' && s.disabled === false && s.installHidden === true, s);
    const r1 = await js(`window.pv.installUpdate()`);
    check('UPDATE_INSTALL_SELFTEST_REFUSES_WITHOUT_NETWORK', r1 && r1.ok === false && r1.code === 'selftest', r1);
    const r2 = await js(`window.pv.cancelUpdate()`);
    check('UPDATE_CANCEL_IDLE_RETURNS_FALSE', r2 && r2.ok === false && r2.cancelled === false, r2);
    const r3 = await js(`(() => { try { const off = window.pv.onUpdateProgress(() => {}); if (typeof off === 'function') off(); return 'ok'; } catch (e) { return String(e && e.message || e); } })()`);
    check('UPDATE_PROGRESS_SUBSCRIPTION_RETURNS_UNSUBSCRIBE', r3 === 'ok', r3);
    console.log(`RESULT passed=${passed} failed=${failed}`);
    try { rm(TEST_UD); } catch (_) {}
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.error('TEST CRASH', e && e.stack || e);
    app.exit(3);
  }
});
