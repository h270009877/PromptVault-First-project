/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.8.3：真实 Electron 的主动更新检查入口。
   只走 SELF_TEST 分支，不访问网络：验证界面在参数设置页可见、只读说明正确、点击后错误提示友好、按钮恢复可用。
   真实 GitHub 返回、超时、恶意 URL、SemVer 等由 tools/test-update-check.mjs 用注入 fetch 覆盖。 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v083-ud');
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
    const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
    const srcCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.css'), 'utf8');
    const srcCheck = fs.readFileSync(path.join(ROOT, 'src', 'update-check.js'), 'utf8');
    check('UPDATE_STATIC_WIRING_AND_OFFLINE_SELFTEST',
      PKG.version === '0.8.3' && srcMain.includes("handle('app:checkUpdate'")
      && /SELF_TEST\) return \{ ok: false, code: 'selftest'/.test(srcMain)
      && srcHtml.includes('id="updateCheck"') && srcHtml.includes('id="updateStatus"') && srcHtml.includes('当前 v0.8.3')
      && srcCss.includes('.set-update-check.is-available') && !srcHtml.includes('id="setUpdate"')
      && srcCheck.includes("const RELEASE_API = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`;"));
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
      const footer = btn.closest('.set-about');
      const hub = document.getElementById('settingsMask').querySelector('.settings-hub');
      const r = btn.getBoundingClientRect();
      const fr = footer.getBoundingClientRect();
      const pr = pane.getBoundingClientRect();
      const hr = hub.getBoundingClientRect();
      return {
        hubHidden: document.getElementById('settingsMask').hidden, text: status.textContent,
        error: status.classList.contains('is-error'), available: btn.classList.contains('is-available'),
        button: btn.textContent, disabled: btn.disabled, inGeneral: !!btn.closest('[data-settings-pane="general"]'),
        inFooter: btn.parentElement === footer, statusRole: status.getAttribute('role'), ariaLive: status.getAttribute('aria-live'),
        statusHidden: status.getBoundingClientRect().width <= 1 && status.getBoundingClientRect().height <= 1,
        rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) },
        footer: { right: Math.round(fr.right), bottom: Math.round(fr.bottom) },
        pane: { right: Math.round(pr.right), bottom: Math.round(pr.bottom) }, dialogBottom: Math.round(hr.bottom), over: pane.scrollWidth > pane.clientWidth + 1,
      };
    })()`);
    await js(`document.getElementById('btnSettings').click()`); await sleep(360);
    let s = await read();
    check('UPDATE_ACTION_FITS_STICKY_FOOTER_WITHOUT_OVERFLOW',
      s.hubHidden === false && s.inGeneral && s.inFooter && s.rect.w > 30 && s.rect.h >= 10 && s.rect.x >= 0
      && s.rect.right <= s.footer.right + 1 && s.rect.bottom <= s.footer.bottom + 1
      && s.footer.right <= s.pane.right + 1 && s.footer.bottom <= s.pane.bottom + 1 && s.footer.bottom < s.dialogBottom
      && s.over === false,
      s);
    check('UPDATE_DEFAULT_EXPLAINS_EXPLICIT_ONLINE_ONLY',
      s.text.includes('仅点击检查时联网') && s.statusRole === 'status' && s.ariaLive === 'polite' && s.statusHidden
      && s.button === '检查更新' && s.disabled === false && !s.error && !s.available, s);
    await js(`document.getElementById('updateCheck').click()`);
    await sleep(500);
    s = await read();
    check('UPDATE_SELFTEST_IS_HONEST_LOCAL_NO_NETWORK_ERROR',
      s.error === true && s.available === false && s.text.includes('自检模式不访问网络') && s.text.includes('不影响离线使用') && s.button === '检查更新' && s.disabled === false,
      s);
    console.log(`RESULT passed=${passed} failed=${failed}`);
    try { rm(TEST_UD); } catch (_) {}
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.error('TEST CRASH', e && e.stack || e);
    app.exit(3);
  }
});
