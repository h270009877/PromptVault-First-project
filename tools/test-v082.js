/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.8.2：偏好设置 = 参数设置 / 快捷键速查 / 团队协作三合一标签页（参考图4）。
   验证静态结构、版本同步、入口默认分类、鼠标切换、方向键漫游、只有当前面板可见且可操作、各关闭入口。
   单实例跨目录行为由 tools/test-single-instance.mjs（npm run test:single-instance）用真实双进程验证；本文件在 SELF_TEST 独立数据中运行。 */
const { readAppSource, readStoreSource } = require('./source-bundles');
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v082-ud');
const SYNC = tempDir('test-v082-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 180000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
  else { failed++; console.log('FAIL ' + name + (extra !== undefined ? ' ' + JSON.stringify(extra) : '')); }
}

app.whenReady().then(async () => {
  try {
    const srcApp = readAppSource();
    const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
    const srcCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.css'), 'utf8');
    const srcMain = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
    const srcStore = readStoreSource();
    const manual = fs.readFileSync(path.join(ROOT, 'docs', 'PromptVault-操作手册.html'), 'utf8');

    check('VERSION_CURRENT_SYNCED',
      PKG.version === '0.8.5' && srcApp.includes("const APP_VERSION = '0.8.5'") && srcApp.includes("'0.8.5': [")
      && srcHtml.includes('提示词库 v0.8.5') && srcHtml.includes('<span id="aboutVer">v0.8.5</span>')
      && manual.includes('PromptVault 提示词库 · 操作手册 v0.8.5') && manual.includes('适用版本 v0.8.5'));

    const between = (text, start, end) => { const a = text.indexOf(start); const b = text.indexOf(end, a + start.length); return a < 0 || b < 0 ? '' : text.slice(a, b); };
    // 团队面板内部也有注释，必须以偏好设置之后的“主界面逻辑”注释为界，不能取第一个注释。
    const hubHtml = between(srcHtml, '<div class="modal-mask" id="settingsMask"', '<!-- 主界面逻辑已拆');
    check('STATIC_ONE_HUB_THREE_ROLE_TABS',
      (hubHtml.match(/role="tab"/g) || []).length === 3 && (hubHtml.match(/role="tabpanel"/g) || []).length === 3
      && (hubHtml.match(/class="modal-mask"/g) || []).length === 1 && (hubHtml.match(/role="dialog"/g) || []).length === 1
      && ['general', 'hotkey', 'team'].every((t) => hubHtml.includes(`data-settings-tab="${t}"`) && hubHtml.includes(`data-settings-pane="${t}"`))
      && hubHtml.includes('>偏好设置</b>') && hubHtml.includes('参数设置') && hubHtml.includes('快捷键速查') && hubHtml.includes('团队协作'));
    check('STATIC_PRESERVES_LEGACY_CONTROLS',
      ['setGapPack', 'setGapFinal', 'setGapInbox', 'setSyncDir', 'hkBody', 'teamName', 'teamScan', 'teamSend', 'teamBoard'].every((id) => hubHtml.includes(`id="${id}"`))
      && /\.settings-hub\s*\{/.test(srcCss) && /\.vs-nav\s*\{/.test(srcCss));
    check('STATIC_ENTRIES_ROUTE_TO_TABS',
      srcApp.includes("openHotkeys() { openSettingsTab('hotkey')") && /openTeamPanel\(\)[\s\S]{0,240}openSettingsTab\('team'\)/.test(srcApp)
      && /openSettingsTab\('general'\)/.test(srcStore) === false && srcApp.includes('openSettingsTab'));
    check('STATIC_SINGLE_INSTANCE_BEFORE_DATA_DIR',
      /let gotLock = false;[\s\S]{0,850}app\.setPath\('userData', SINGLE_INSTANCE_LOCK_DIR\)[\s\S]{0,220}gotLock = app\.requestSingleInstanceLock\(\)[\s\S]{0,160}if \(!gotLock\)[\s\S]{0,160}if \(!SELF_TEST\) initDataDir\(\);/.test(srcMain)
      && srcMain.includes('app.on(\'second-instance\', () => {') && srcMain.includes('if (!mainWin) createMain();'));
    const guard = require('../src/stdio-guard.js');
    check('STDOUT_GUARD_INSTALLED_EARLY', typeof guard.guardBrokenPipe === 'function'
      && srcMain.indexOf('guardBrokenPipe(process.stdout)') < srcMain.indexOf("require('electron')"));

    await sleep(2200);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(700);
    mw.setBounds({ x: 30, y: 20, width: 1180, height: 860 });
    await sleep(900);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const state = () => js(`(() => {
      const root = document.getElementById('settingsMask');
      const hub = root.querySelector('.settings-hub');
      const rect = hub.getBoundingClientRect();
      const panes = Array.from(root.querySelectorAll('[data-settings-pane]')).map((p) => {
        const r = p.getBoundingClientRect();
        return { name: p.dataset.settingsPane, hidden: p.hidden, w: Math.round(r.width), h: Math.round(r.height), scrollOverflow: p.scrollWidth > p.clientWidth + 1 };
      });
      return {
        hidden: root.hidden, active: Array.from(root.querySelectorAll('[role=tab]')).filter((b) => b.getAttribute('aria-selected') === 'true').map((b) => b.dataset.settingsTab),
        activeElement: document.activeElement && document.activeElement.id,
        counts: Array.from(root.querySelectorAll('[role=tab]')).map((b) => b.tabIndex), panes,
        hub: { w: Math.round(rect.width), h: Math.round(rect.height), left: Math.round(rect.left), top: Math.round(rect.top), vw: innerWidth, vh: innerHeight },
        openMasks: Array.from(document.querySelectorAll('.modal-mask')).filter((m) => !m.hidden).map((m) => m.id),
      };
    })()`);
    const tab = async (name) => { await js(`document.querySelector('[data-settings-tab="${name}"]').click()`); await sleep(260); return state(); };
    const arrow = async (key) => { await js(`(() => { const e = new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }); document.activeElement.dispatchEvent(e); return e.defaultPrevented; })()`); await sleep(180); return state(); };
    const visible = (s) => s.panes.filter((p) => p.hidden === false && p.w > 100 && p.h > 300).map((p) => p.name);

    let s = await state();
    check('HUB_INITIALLY_HIDDEN', s.hidden === true && s.openMasks.length === 0, s);
    // 全局浮层必须留在偏好设置遮罩之外；否则设置隐藏时它们虽被 JS 打开，仍会因祖先 hidden 而宽高为 0。
    const globalOverlays = await js(`(() => ['cardMenu', 'poolPreview', 'imgLightbox'].map((id) => { const el = document.getElementById(id); return { id, parent: el && el.parentElement && el.parentElement.id, inHub: !!(el && el.closest('#settingsMask')) }; }))()`);
    check('GLOBAL_OVERLAYS_OUTSIDE_HIDDEN_HUB', globalOverlays.every((o) => o.parent === '' && o.inHub === false), globalOverlays);

    await js(`document.getElementById('btnSettings').click()`); await sleep(450);
    s = await state();
    check('SETTINGS_BUTTON_OPENS_GENERAL', s.hidden === false && s.active.join() === 'general' && s.counts.join() === '0,-1,-1' && visible(s).join() === 'general', s);
    check('ONE_OVERLAY_AND_HUB_FITS_VIEWPORT', s.openMasks.length === 1 && s.openMasks[0] === 'settingsMask' && s.hub.left >= 0 && s.hub.top >= 0 && s.hub.left + s.hub.w <= s.hub.vw + 1 && s.hub.top + s.hub.h <= s.hub.vh + 1, { masks: s.openMasks, hub: s.hub });
    check('NO_PANE_HORIZONTAL_OVERFLOW', s.panes.every((p) => p.scrollOverflow === false), s.panes);
    const legacy = await js(`(() => ({
      gaps: ['setGapPack', 'setGapFinal', 'setGapInbox'].every((id) => { const e = document.getElementById(id); return e && e.closest('[data-settings-pane]')?.dataset.settingsPane === 'general'; }),
      folder: document.getElementById('setSyncDir').closest('[data-settings-pane]').dataset.settingsPane === 'general',
      hotkeys: document.querySelectorAll('#hotkeyMask .hk-group').length,
    }))()`);
    check('GENERAL_PANE_OWNS_GAPS_AND_SYNC_FOLDER', legacy.gaps && legacy.folder && legacy.hotkeys >= 3, legacy);

    s = await tab('hotkey');
    check('CLICK_OPENS_HOTKEY_PANE_ONLY', s.active.join() === 'hotkey' && s.counts.join() === '-1,0,-1' && visible(s).join() === 'hotkey' && s.hub.h === 620, { active: s.active, visible: visible(s), hub: s.hub });

    s = await tab('team');
    check('CLICK_OPENS_TEAM_PANE_ONLY', s.active.join() === 'team' && s.counts.join() === '-1,-1,0' && visible(s).join() === 'team', { active: s.active, visible: visible(s) });

    // 键盘在已激活标签上操作：↓/→ 下一个循环，↑/← 上一个循环，Home / End 到首尾。
    await js(`document.getElementById('settingsTabGeneral').focus()`);
    s = await arrow('ArrowDown');
    check('KEY_DOWN_NEXT_TAB', s.active.join() === 'hotkey' && s.activeElement === 'settingsTabHotkey' && visible(s).join() === 'hotkey', s);
    s = await arrow('ArrowRight');
    check('KEY_RIGHT_NEXT_TAB', s.active.join() === 'team' && s.activeElement === 'settingsTabTeam' && visible(s).join() === 'team', s);
    s = await arrow('ArrowDown');
    check('KEY_WRAP_TO_FIRST_TAB', s.active.join() === 'general' && s.activeElement === 'settingsTabGeneral' && visible(s).join() === 'general', s);
    s = await arrow('ArrowUp');
    check('KEY_UP_WRAP_TO_LAST_TAB', s.active.join() === 'team' && s.activeElement === 'settingsTabTeam' && visible(s).join() === 'team', s);
    s = await arrow('Home');
    check('KEY_HOME_FIRST_TAB', s.active.join() === 'general' && s.activeElement === 'settingsTabGeneral', s);
    s = await arrow('End');
    check('KEY_END_LAST_TAB', s.active.join() === 'team' && s.activeElement === 'settingsTabTeam', s);

    // 三个入口：快捷键按钮直达 hotkey，团队入口直达 team，顶栏设置按钮回 general。
    await js(`document.querySelector('#teamMask .vs-pane-foot [data-close="teamMask"]').click()`); await sleep(260);
    s = await state();
    check('TEAM_DONE_CLOSES_WHOLE_HUB', s.hidden === true && s.openMasks.length === 0, s);
    await js(`document.getElementById('btnHotkeys').click()`); await sleep(300);
    s = await state();
    check('HOTKEY_BUTTON_OPENS_HOTKEY_TAB', s.hidden === false && s.active.join() === 'hotkey' && visible(s).join() === 'hotkey', s);
    // 快捷键正文可滚动，Esc 仍关闭整个偏好设置。
    const scrollable = await js(`(() => { const b = document.querySelector('#hotkeyMask .hk-body'); return b ? { oy: getComputedStyle(b).overflowY, sh: b.scrollHeight, ch: b.clientHeight } : null; })()`);
    check('HOTKEY_CONTENT_HAS_SCROLL_REGION', !!scrollable && ['auto', 'scroll'].includes(scrollable.oy) && scrollable.sh > 0 && scrollable.ch > 0, scrollable);
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await sleep(300);
    s = await state();
    check('ESC_CLOSES_WHOLE_HUB', s.hidden === true, s);
    await js(`document.getElementById('btnTeam').click()`); await sleep(650);
    s = await state();
    check('TEAM_BUTTON_OPENS_TEAM_TAB', s.hidden === false && s.active.join() === 'team' && visible(s).join() === 'team', { hidden: s.hidden, active: s.active, visible: visible(s) });
    const teamUsable = await js(`(() => { const name = document.getElementById('teamName'); const scan = document.getElementById('teamScan'); const send = document.getElementById('teamSend'); const board = document.getElementById('teamBoard'); return [name, scan, send, board].every((e) => e && !e.hidden && e.getBoundingClientRect().width > 0) && name.closest('[data-settings-pane]').dataset.settingsPane === 'team'; })()`);
    check('TEAM_CONTROLS_VISIBLE_IN_TEAM_TAB', teamUsable === true);
    await js(`document.querySelector('#teamMask .vs-pane-foot [data-close="teamMask"]').click()`); await sleep(220);
    await js(`document.getElementById('btnSettings').click()`); await sleep(300);
    s = await state();
    check('SETTINGS_BUTTON_RETURNS_TO_GENERAL', s.hidden === false && s.active.join() === 'general' && visible(s).join() === 'general', s);
    await js(`document.querySelector('[data-settings-tab="hotkey"]').click()`); await sleep(240);
    await js(`document.querySelector('#hotkeyMask .vs-pane-foot [data-close="hotkeyMask"]').click()`); await sleep(240);
    s = await state();
    check('HOTKEY_DONE_CLOSES_WHOLE_HUB', s.hidden === true && s.openMasks.length === 0, s);
    await js(`document.getElementById('btnSettings').click()`); await sleep(280);
    await js(`document.querySelector('#settingsGeneralPane .modal-x').click()`); await sleep(260);
    s = await state();
    check('GENERAL_X_CLOSES_WHOLE_HUB', s.hidden === true, s);

    // 设置仍可操作且只有当前面板接收点击：调整数字框，重新打开还在；再从底部完成退出。
    await js(`document.getElementById('btnSettings').click()`); await sleep(320);
    await js(`(() => { const e = document.getElementById('setGapPack'); e.value = '46'; e.dispatchEvent(new Event('input', { bubbles: true })); e.blur(); return true; })()`); await sleep(380);
    const changed = await js(`(() => ({ gap: getComputedStyle(document.getElementById('gallery')).rowGap, saved: JSON.parse(localStorage.getItem('pv_ui_prefs_v1') || '{}').gapPack }))()`);
    check('GENERAL_GAP_CONTROL_STILL_LIVE', changed.gap === '46px' && changed.saved === 46, changed);
    await js(`document.querySelector('#settingsGeneralPane .set-foot [data-close="settingsMask"]').click()`); await sleep(260);
    s = await state();
    check('GENERAL_DONE_CLOSES_WHOLE_HUB', s.hidden === true, s);

    console.log(`RESULT passed=${passed} failed=${failed}`);
    try { rm(SYNC); rm(TEST_UD); } catch (_) {}
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.error('TEST CRASH', e && e.stack || e);
    app.exit(3);
  }
});
