/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.8.5：【弹窗防意外退出】模块（modal-guard.js）
   覆盖：
   A. 静态接线：独立模块文件存在且命名「弹窗防意外退出」；入口 app.js 调用 initModalGuard；
      capture.js 旧遮罩点击关闭已移除；app.css 抖动 10 次 × 0.5 秒 = 5 秒；shell.js 的 Esc 可关快速捕获；
      拆解台同规格模块已接入且已被 pvsplitter 资源白名单收录
   B. 偏好设置：点弹窗内不触发；点弹窗外的空白遮罩 → 不关闭、卡片抖动、动画参数（0.5s×10）、toast 提示；
      抖动 5 秒内保持、5 秒后自动清除；点 ✕ 正常关闭并清理抖动 class
   C. 快速捕获：点遮罩不关闭、抖动；按 Esc 可关闭（v0.8.5 起 Esc 是明确关闭动作）
   D. 新建文件夹（叠在快速捕获上）：点遮罩不关闭、抖动；点弹窗内 ✕ 只关它自己；Esc 关快速捕获
   E. 剪贴板盒子池：点遮罩不关闭、抖动；Esc 关闭
   F. 拆解台（pvsplitter iframe）：历史版本弹窗点遮罩不关闭、抖动、提示；Esc 关闭
   G. 全程无控制台报错 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v085-ud');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD);
app.setPath('userData', TEST_UD);
delete process.env.PV_SYNC_DIR;
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 150000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
  else { failed++; console.log('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}
const HINT_KEY = '弹窗防意外退出';

app.whenReady().then(async () => {
  try {
    /* ---------- A. 静态接线 ---------- */
    const srcMain = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
    const srcGuard = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app', 'modal-guard.js'), 'utf8');
    const srcAppEntry = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.js'), 'utf8');
    const srcCapture = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app', 'capture.js'), 'utf8');
    const srcShell = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app', 'shell.js'), 'utf8');
    const srcCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.css'), 'utf8');
    const spGuard = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'splitter', 'src', 'modal-guard.js'), 'utf8');
    const spApp = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'splitter', 'src', 'app.js'), 'utf8');
    const spCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'splitter', 'css', 'app.css'), 'utf8');
    check('GUARD_STATIC_MODULE_AND_WIRING',
      PKG.version === '0.8.5'
      && srcGuard.includes("MODAL_GUARD_NAME = '弹窗防意外退出'")
      && srcGuard.includes('MODAL_GUARD_SHAKE_MS = 5000')
      && srcGuard.includes('export function initModalGuard()')
      && srcGuard.includes("querySelectorAll('.modal-mask')")
      && srcAppEntry.includes("import { initModalGuard } from './app/modal-guard.js'")
      && srcAppEntry.includes('initModalGuard();')
      && !srcCapture.includes("if (m.id === 'captureMask') { shakeCapModal(); return; }")
      && srcCapture.includes('stopModalGuardShake')
      && srcShell.includes("if (!$('#captureMask').hidden) return closeModal('captureMask');")
      && srcCss.includes('.modal.pv-guard-shake')
      && /animation:\s*pvGuardShake\s*\.5s[^;]*\b10\s+both/.test(srcCss)
      && /@keyframes\s+pvGuardShake/.test(srcCss));
    check('GUARD_SPLITTER_SAME_MODULE_WHITELISTED',
      srcMain.includes("'src/modal-guard.js'")
      && srcMain.includes("'src/modal-guard.js',")
      && spGuard.includes('MODAL_GUARD_NAME = "弹窗防意外退出"')
      && spGuard.includes('MODAL_GUARD_SHAKE_MS = 5000')
      && spGuard.includes('export function initModalGuard')
      && spApp.includes('from "./modal-guard.js"')
      && spApp.includes('initModalGuard({')
      && spApp.includes('stopModalGuardShake(els.modalBackdrop)')
      && !/els\.modalBackdrop\.addEventListener\("mousedown", \(event\) => \{\s*if \(event\.target === els\.modalBackdrop\) closeModal\(\);/.test(spApp)
      && spCss.includes('.modal.pv-guard-shake')
      && /@keyframes\s+pvGuardShake/.test(spCss));

    await sleep(2200);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    const consoleErrors = [];
    mw.webContents.on('console-message', (__ce) => {
      const level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0));
      const message = __ce && __ce.message !== undefined ? __ce.message : '';
      if (level >= 3) consoleErrors.push(String(message));
    });
    mainMod.showMain();
    await sleep(900);
    mw.setBounds({ x: 30, y: 20, width: 1240, height: 880 });
    await sleep(500);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const waitJs = async (expr, ms = 6000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (await js(`(() => { try { return !!(${expr}); } catch (_) { return false; } })()`) === true) return true;
        await sleep(90);
      }
      return false;
    };
    const maskDown = (id) => js(`(() => { const m = document.getElementById('${id}'); m.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); return true; })()`);
    const readMask = (id, cardSel) => js(`(() => {
      const m = document.getElementById('${id}');
      const card = m.querySelector('${cardSel}');
      const cs = getComputedStyle(card);
      return {
        hidden: m.hidden, shake: card.classList.contains('pv-guard-shake'),
        anim: cs.animationName, dur: cs.animationDuration, iter: cs.animationIterationCount,
        toast: document.getElementById('toast').textContent,
      };
    })()`);

    /* ---------- 所有 .modal-mask 都有可抖动的卡片 ---------- */
    const maskAudit = await js(`(() => {
      const ids = Array.from(document.querySelectorAll('.modal-mask')).map(m => m.id);
      const noCard = Array.from(document.querySelectorAll('.modal-mask')).filter(m => !m.querySelector('.modal')).map(m => m.id);
      return { ids, noCard };
    })()`);
    check('GUARD_EVERY_MASK_HAS_MODAL_CARD',
      maskAudit.ids.length >= 8 && maskAudit.noCard.length === 0
      && ['settingsMask', 'captureMask', 'collectMask', 'editMask', 'dlgMask', 'compareMask', 'delMask', 'tagRuleMask'].every(id => maskAudit.ids.includes(id)),
      maskAudit);

    /* ---------- B. 偏好设置 ---------- */
    await js(`document.getElementById('btnSettings').click()`);
    await waitJs(`!document.getElementById('settingsMask').hidden`);
    // 先点弹窗内部：不应触发抖动
    await js(`document.querySelector('#settingsMask .settings-hub').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))`);
    await sleep(80);
    let st = await readMask('settingsMask', '.settings-hub');
    check('GUARD_INSIDE_CLICK_DOES_NOT_SHAKE', st.hidden === false && st.shake === false, { hidden: st.hidden, shake: st.shake });
    // 点弹窗外的空白遮罩：不关闭、抖动、动画参数 0.5s×10、toast 提示
    await maskDown('settingsMask');
    await sleep(120);
    st = await readMask('settingsMask', '.settings-hub');
    check('GUARD_BLANK_CLICK_NO_CLOSE_AND_SHAKES_5S',
      st.hidden === false && st.shake === true && st.anim === 'pvGuardShake' && st.dur === '0.5s' && st.iter === '10',
      { hidden: st.hidden, shake: st.shake, anim: st.anim, dur: st.dur, iter: st.iter });
    check('GUARD_BLANK_CLICK_TOAST_HINT',
      st.toast.includes('弹窗防意外退出') && st.toast.includes('点窗口外的空白不会关闭') && st.toast.includes('✕') && st.toast.includes('ESC'),
      st.toast);
    // 抖动保持到 5 秒：4.5 秒时仍在，5.6 秒内消失（观察 class 移除，弹窗保持打开）
    await sleep(4500);
    const mid = await readMask('settingsMask', '.settings-hub');
    check('GUARD_SHAKE_STILL_ON_AT_4_5S', mid.hidden === false && mid.shake === true, { shake: mid.shake });
    const gone = await waitJs(`!document.querySelector('#settingsMask .settings-hub').classList.contains('pv-guard-shake')`, 2500);
    const after = await readMask('settingsMask', '.settings-hub');
    check('GUARD_SHAKE_CLEARS_AFTER_5S_MODAL_STAYS_OPEN', gone && after.shake === false && after.hidden === false, { gone, shake: after.shake, hidden: after.hidden });
    // 点 ✕ 关闭
    await js(`document.querySelector('#settingsMask .modal-x').click()`);
    await waitJs(`document.getElementById('settingsMask').hidden`);
    check('GUARD_X_CLOSES_SETTINGS', await js(`document.getElementById('settingsMask').hidden`) === true);

    /* ---------- C. 快速捕获：点遮罩不关、Esc 可关 ---------- */
    await js(`document.getElementById('btnCapture').click()`);
    await waitJs(`!document.getElementById('captureMask').hidden`);
    await maskDown('captureMask');
    await sleep(120);
    let cap = await readMask('captureMask', '.capture-modal');
    check('GUARD_CAPTURE_BLANK_CLICK_NO_CLOSE_AND_SHAKES',
      cap.hidden === false && cap.shake === true && cap.anim === 'pvGuardShake' && cap.toast.includes(HINT_KEY),
      { hidden: cap.hidden, shake: cap.shake, anim: cap.anim, toast: cap.toast });
    // Esc 是明确关闭动作（v0.8.5 统一）
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await sleep(160);
    const capClosed = await js(`document.getElementById('captureMask').hidden`);
    const capShakeLeft = await js(`document.querySelector('#captureMask .capture-modal').classList.contains('pv-guard-shake')`);
    check('GUARD_ESC_CLOSES_CAPTURE_AND_CLEARS_SHAKE', capClosed === true && capShakeLeft === false, { capClosed, capShakeLeft });

    /* ---------- D. 新建文件夹（叠在快速捕获上） ---------- */
    await js(`document.getElementById('btnCapture').click()`);
    await waitJs(`!document.getElementById('captureMask').hidden`);
    await js(`(() => { const f = document.getElementById('capFolder'); f.value = '__new__'; f.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
    const dlgOpened = await waitJs(`!document.getElementById('dlgMask').hidden`);
    await maskDown('dlgMask');
    await sleep(120);
    const dlg = await readMask('dlgMask', '.dlg-modal');
    check('GUARD_DLG_BLANK_CLICK_NO_CLOSE_AND_SHAKES',
      dlgOpened && dlg.hidden === false && dlg.shake === true && dlg.toast.includes(HINT_KEY),
      { dlgOpened, hidden: dlg.hidden, shake: dlg.shake });
    // 点弹窗内 ✕ 只关「新建文件夹」，不连带关掉下面的快速捕获
    await js(`document.querySelector('#dlgMask .modal-x').click()`);
    await sleep(160);
    const afterDlg = await js(`JSON.stringify({ dlg: document.getElementById('dlgMask').hidden, cap: document.getElementById('captureMask').hidden })`).then(JSON.parse);
    check('GUARD_DLG_X_CLOSES_ONLY_DLG', afterDlg.dlg === true && afterDlg.cap === false, afterDlg);
    // Esc 关闭快速捕获
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await waitJs(`document.getElementById('captureMask').hidden`, 2000);
    check('GUARD_ESC_CLOSES_CAPTURE_AGAIN', await js(`document.getElementById('captureMask').hidden`) === true);

    /* ---------- E. 剪贴板盒子池 ---------- */
    await js(`document.getElementById('btnCollect').click()`);
    const colOpened = await waitJs(`!document.getElementById('collectMask').hidden`, 3000);
    await maskDown('collectMask');
    await sleep(120);
    const col = await readMask('collectMask', '.collect-modal');
    check('GUARD_COLLECT_BLANK_CLICK_NO_CLOSE_AND_SHAKES',
      colOpened && col.hidden === false && col.shake === true && col.toast.includes(HINT_KEY),
      { colOpened, hidden: col.hidden, shake: col.shake });
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
    await waitJs(`document.getElementById('collectMask').hidden`, 2000);
    check('GUARD_ESC_CLOSES_COLLECT', await js(`document.getElementById('collectMask').hidden`) === true);

    /* ---------- F. 拆解台 iframe：历史版本弹窗 ---------- */
    await js(`document.getElementById('btnSplitter').click()`);
    let spFrame = null;
    for (let i = 0; i < 60 && !spFrame; i++) {
      await sleep(200);
      const frames = mw.webContents.mainFrame.framesInSubtree || [];
      spFrame = frames.find((f) => String(f.url || '').startsWith('pvsplitter://app')) || null;
    }
    if (!spFrame) {
      check('GUARD_SPLITTER_FRAME_READY', false, 'frame not found');
    } else {
      const frameJs = (code) => spFrame.executeJavaScript(code, true);
      let ready = false;
      for (let i = 0; i < 50 && !ready; i++) {
        await sleep(150);
        try { ready = await frameJs(`!!document.getElementById('historyBtn') && !!document.getElementById('modalBackdrop')`); } catch (_) {}
      }
      check('GUARD_SPLITTER_FRAME_READY', ready === true);
      await frameJs(`document.getElementById('historyBtn').click()`);
      await sleep(180);
      const opened = await frameJs(`!document.getElementById('modalBackdrop').hidden`);
      await frameJs(`(() => { const b = document.getElementById('modalBackdrop'); b.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); return true; })()`);
      await sleep(120);
      const spState = await frameJs(`(() => {
        const b = document.getElementById('modalBackdrop');
        const card = b.querySelector('.modal');
        const cs = getComputedStyle(card);
        const t = document.getElementById('toast');
        return {
          hidden: b.hidden, shake: card.classList.contains('pv-guard-shake'),
          anim: cs.animationName, dur: cs.animationDuration, iter: cs.animationIterationCount,
          toast: t ? t.textContent : '', toastVisible: t ? t.classList.contains('is-visible') : false,
        };
      })()`);
      check('GUARD_SPLITTER_HISTORY_BLANK_CLICK_NO_CLOSE_AND_SHAKES',
        opened === true && spState.hidden === false && spState.shake === true && spState.anim === 'pvGuardShake'
        && spState.dur === '0.5s' && spState.iter === '10'
        && spState.toast.includes(HINT_KEY) && spState.toastVisible === true,
        { opened, ...spState });
      await frameJs(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
      await sleep(180);
      const spClosed = await frameJs(`document.getElementById('modalBackdrop').hidden`);
      const spShakeLeft = await frameJs(`document.querySelector('#modalBackdrop .modal').classList.contains('pv-guard-shake')`);
      check('GUARD_SPLITTER_ESC_CLOSES_AND_CLEARS_SHAKE', spClosed === true && spShakeLeft === false, { spClosed, spShakeLeft });
      const spX = await frameJs(`(() => {
        document.getElementById('historyBtn').click();
        const hiddenAfterOpen = document.getElementById('modalBackdrop').hidden;
        document.getElementById('modalCloseBtn').click();
        return { hiddenAfterOpen, hiddenAfterX: document.getElementById('modalBackdrop').hidden };
      })()`);
      check('GUARD_SPLITTER_X_CLOSES_MODAL', spX.hiddenAfterOpen === false && spX.hiddenAfterX === true, spX);
    }

    /* ---------- G. 无控制台报错 ---------- */
    check('GUARD_NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));

    console.log(`RESULT passed=${passed} failed=${failed}`);
    try { rm(TEST_UD); } catch (_) {}
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.error('TEST CRASH', e && e.stack || e);
    app.exit(3);
  }
});
