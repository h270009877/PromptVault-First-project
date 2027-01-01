/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.7.2：参数设置 —— 三项行间距默认统一 10px + 「恢复默认 / 完成」一行上移到团队同步上面
   A. 静态：版本号同步、HTML 默认值 / 标签、app.js 默认值、CSS 变量默认值、.set-foot 在 .set-sync 之前、手册更新
   B. 界面：全新本机记忆下 素材包 / 最终定稿 / 草稿暂存 行距默认都是 10px；弹窗三项显示 10,10,10
   C. 布局：.set-foot 在 #setSync 上面、#setSync 在 #setAbout 上面（DOM 顺序 + 实测纵坐标）
   D. 交互：滑块改 40 → 实测 40；点「恢复默认」→ 回 10,10,10 且实测 10px
   E. 旧本机记忆迁移：正好是旧默认 100 / 100 / 10 → 自动跟到 10,10,10；自己调过的（如 100 / 100 / 24）保留
   F. 团队协作面板「自动同步」与底栏「同步开/关」联动：面板内同一开关、说明文字随开关实时变化、关掉后后台不自动收取 */
const { readAppSource, readStoreSource } = require('./source-bundles');
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v072-ud');
const SYNC = tempDir('test-v072-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 240000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

app.whenReady().then(async () => {
  try {
    // ---------- A. 静态检查 ----------
    const srcApp = readAppSource();
    const srcHtml = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'index.html'), 'utf8');
    const srcCss = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.css'), 'utf8');
    const manual = fs.readFileSync(path.join(ROOT, 'docs', 'PromptVault-操作手册.html'), 'utf8');
    const srcMain = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
    const srcStore = readStoreSource();

    check('VERSION_SYNCED',
      PKG.version >= '0.7.2' && srcApp.includes("const APP_VERSION = '" + PKG.version + "'")
      && srcApp.includes("'" + PKG.version + "': [") && srcHtml.includes('提示词库 v' + PKG.version)
      && srcHtml.includes('<span id="aboutVer">v' + PKG.version + '</span>'),
      { pkg: PKG.version });

    check('STATIC_DEFAULTS_10',
      srcHtml.includes('素材包行间距 <i class="set-def">默认 10px</i>')
      && srcHtml.includes('最终定稿行间距 <i class="set-def">默认 10px</i>')
      && srcHtml.includes('草稿暂存行间距 <i class="set-def">默认 10px</i>')
      && !srcHtml.includes('默认 100px')
      && /id="setGapPackRange"[^>]*value="10"/.test(srcHtml) && /id="setGapPack"[^>]*value="10"/.test(srcHtml)
      && /id="setGapFinalRange"[^>]*value="10"/.test(srcHtml) && /id="setGapFinal"[^>]*value="10"/.test(srcHtml)
      && /id="setGapInboxRange"[^>]*value="10"/.test(srcHtml) && /id="setGapInbox"[^>]*value="10"/.test(srcHtml)
      && srcApp.includes('const UI_PREF_DEF = { gapPack: 10, gapFinal: 10, gapInbox: 10 };')
      && srcCss.includes(':root { --gap-pack: 10px; --gap-final: 10px; --gap-inbox: 10px; }')
      && srcCss.includes('var(--gap-pack, 10px)'),
      { ok: true });

    check('STATIC_FOOT_BEFORE_SYNC',
      (() => {
        const a = srcHtml.indexOf('<div class="set-foot">');
        const b = srcHtml.indexOf('<div class="set-sync" id="setSync">');
        const c = srcHtml.indexOf('<div class="set-about" id="setAbout">');
        return a > 0 && b > 0 && c > 0 && a < b && b < c;
      })(),
      { ok: true });

    check('STATIC_AUTOSYNC_LINKED',
      srcHtml.includes('id="teamAutoToggle"') && srcHtml.includes('id="teamAutoText"')
      && srcApp.includes("$('#teamAutoToggle').addEventListener('click', toggleSyncUpload)")
      && srcApp.includes('自动同步已开') && srcApp.includes('自动同步已关')
      && srcCss.includes('.team-auto .sync-toggle')
      && srcMain.includes('if (!store.syncAutoOn())') && srcStore.includes('function syncAutoOn()')
      && srcStore.includes('syncSetUpload, syncSend, syncScan, syncAutoOn,'),
      { ok: true });

    check('MANUAL_UPDATED',
      // v0.8.2 起三块设置合入偏好设置，手册改述“同一页下方是团队同步”；不再保留旧的“恢复默认紧贴团队同步上面”版式。
      manual.includes('操作手册 v' + PKG.version) && manual.includes('三项默认都是 <b>10px</b>') && manual.includes('同一页下方是')
      && manual.includes('自动同步开关') && manual.includes('自动收件：约每 60 分钟一次（启动后约 8 秒先跑一次），只在同步开关为开时执行'),
      { bytes: Buffer.byteLength(manual) });

    // ---------- 等主窗口就绪 ----------
    await sleep(1800);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(500);
    try { mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 }); } catch (_) {}
    await sleep(1100);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    async function waitFor(expr, timeout = 10000) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        try { const v = await js(expr); if (v) return v; } catch (_) {}
        await sleep(120);
      }
      return false;
    }
    const ready = () => waitFor(`!!document.querySelector('#btnSettings') && !!(document.getElementById('app') && !document.getElementById('app').classList.contains('enter'))`);
    await ready();
    const dropEnter = `(() => { const a = document.getElementById('app'); if (a) a.classList.remove('enter', 'exit'); return true; })()`;
    const goView = async (view) => {
      await js(`document.querySelector('.nav-item[data-view="${view}"]').click(); true`);
      await sleep(450);
      await js(dropEnter);
      await sleep(100);
    };
    const measureGallery = () => js(`(() => {
      const g = document.getElementById('gallery');
      const cards = Array.from(g.querySelectorAll('.card'));
      const tops = [];
      cards.forEach((c) => { const t = c.getBoundingClientRect().top; if (!tops.some((x) => Math.abs(x - t) < 4)) tops.push(t); });
      tops.sort((a, b) => a - b);
      let actualGap = null;
      if (tops.length >= 2) {
        const row1 = cards.filter((c) => Math.abs(c.getBoundingClientRect().top - tops[0]) < 4);
        const b1 = Math.max(...row1.map((c) => c.getBoundingClientRect().bottom));
        actualGap = Math.round(tops[1] - b1);
      }
      return { rowGap: getComputedStyle(g).rowGap, rows: tops.length, actualGap, finalCls: g.classList.contains('view-final') };
    })()`);
    const measureInbox = () => js(`(() => {
      const l = document.getElementById('inboxList');
      const items = Array.from(l.querySelectorAll('.inbox-item'));
      let actualGap = null;
      if (items.length >= 2) actualGap = Math.round(items[1].getBoundingClientRect().top - items[0].getBoundingClientRect().bottom);
      return { rowGap: getComputedStyle(l).rowGap, actualGap, items: items.length, hidden: l.hidden };
    })()`);
    const modalState = () => js(`(() => {
      const modal = document.querySelector('.settings-modal');
      const foot = modal.querySelector('.set-foot');
      const sync = document.getElementById('setSync');
      const about = document.getElementById('setAbout');
      const rect = (el) => { const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right), h: Math.round(b.height) }; };
      const range = (el) => el.value;
      return {
        hidden: document.getElementById('settingsMask').hidden,
        vals: ['setGapPack', 'setGapFinal', 'setGapInbox'].map((id) => document.getElementById(id).value),
        ranges: ['setGapPackRange', 'setGapFinalRange', 'setGapInboxRange'].map((id) => range(document.getElementById(id))),
        labels: Array.from(modal.querySelectorAll('.set-row .set-def')).map((x) => x.textContent.trim()),
        footBeforeSync: !!(foot.compareDocumentPosition(sync) & Node.DOCUMENT_POSITION_FOLLOWING),
        syncBeforeAbout: !!(sync.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING),
        footRect: rect(foot), syncRect: rect(sync), aboutRect: rect(about), modalRect: rect(modal),
        resetText: document.getElementById('setReset').textContent.trim(),
        doneText: (modal.querySelector('.set-foot [data-close="settingsMask"]') || {}).textContent || '',
        aboutLast: modal.lastElementChild === about,
      };
    })()`);
    const openSettings = async () => { await js(`document.getElementById('btnSettings').click(); true`); await sleep(420); };
    const closeSettings = async () => { await js(`document.getElementById('settingsMask').hidden = true; true`); await sleep(150); };

    // ---------- B. 全新本机记忆：默认 10 / 10 / 10 ----------
    await goView('all');
    const g0 = await measureGallery();
    check('DEFAULT_PACK_GAP_10', g0.rowGap === '10px' && g0.actualGap === 10 && g0.rows >= 2, g0);
    await goView('final');
    const f0 = await measureGallery();
    check('DEFAULT_FINAL_GAP_10', f0.finalCls === true && f0.rowGap === '10px', f0);
    await goView('inbox');
    const i0 = await measureInbox();
    check('DEFAULT_INBOX_GAP_10', i0.hidden === false && i0.rowGap === '10px' && (i0.items < 2 || i0.actualGap === 10), i0);
    await goView('all');

    await openSettings();
    let m = await modalState();
    check('MODAL_DEFAULTS_10_10_10',
      m.hidden === false && m.vals.join(',') === '10,10,10' && m.ranges.join(',') === '10,10,10'
      && m.labels.join('|') === '默认 10px|默认 10px|默认 10px', { vals: m.vals, labels: m.labels });

    // ---------- C. 布局：.set-foot 在团队同步上面 ----------
    check('FOOT_ABOVE_SYNC',
      m.footBeforeSync === true && m.syncBeforeAbout === true && m.aboutLast === true && m.resetText === '恢复默认' && m.doneText === '完成'
      && m.footRect.bottom <= m.syncRect.top && m.syncRect.bottom <= m.aboutRect.top
      && m.modalRect.bottom <= 900 && m.footRect.h > 20,
      { foot: m.footRect, sync: m.syncRect, about: m.aboutRect });

    // ---------- D. 改滑块 + 恢复默认 ----------
    await js(`(() => { const el = document.getElementById('setGapPackRange'); el.value = '40'; el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(250);
    const g40 = await measureGallery();
    check('SLIDER_40_APPLIES', g40.rowGap === '40px' && g40.actualGap === 40, g40);
    await js(`document.getElementById('setReset').click(); true`);
    await sleep(350);
    m = await modalState();
    const gr = await measureGallery();
    check('RESET_BACK_TO_10',
      m.vals.join(',') === '10,10,10' && m.ranges.join(',') === '10,10,10' && gr.rowGap === '10px' && gr.actualGap === 10,
      { vals: m.vals, rowGap: gr.rowGap });

    // 截图：默认 10px + 「恢复默认 / 完成」在团队同步上面（先等 toast 淡出）
    await sleep(3000);
    try {
      const img = await mw.webContents.capturePage();
      fs.mkdirSync(path.join(ROOT, 'preview'), { recursive: true });
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.7.2-01-settings.png'), img.toPNG());
      console.log('shot', 'v0.7.2-01-settings.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }
    await closeSettings();

    // ---------- E. 旧本机记忆迁移 ----------
    // E1. 正好是旧默认 100 / 100 / 10 → 自动跟到 10 / 10 / 10
    await js(`localStorage.setItem('pv_ui_prefs_v1', JSON.stringify({ gapPack: 100, gapFinal: 100, gapInbox: 10, lastSeenVersion: ${JSON.stringify(PKG.version)} })); true`);
    await mw.webContents.reload();
    await sleep(1600);
    await ready();
    const stored1 = JSON.parse(await js(`localStorage.getItem('pv_ui_prefs_v1') || '{}'`));
    await openSettings();
    m = await modalState();
    check('LEGACY_DEFAULT_MIGRATES_TO_10',
      m.vals.join(',') === '10,10,10' && m.ranges.join(',') === '10,10,10'
      && stored1.gapPack === 10 && stored1.gapFinal === 10 && stored1.gapInbox === 10 && stored1.gapDefaults10 === true,
      { vals: m.vals, stored: stored1 });
    await closeSettings();

    // E2. 自己调过的（素材包 100 但草稿暂存 24）保留不动
    await js(`localStorage.setItem('pv_ui_prefs_v1', JSON.stringify({ gapPack: 100, gapFinal: 100, gapInbox: 24, lastSeenVersion: ${JSON.stringify(PKG.version)} })); true`);
    await mw.webContents.reload();
    await sleep(1600);
    await ready();
    await goView('all');
    const gKeep = await measureGallery();
    await openSettings();
    m = await modalState();
    check('CUSTOM_PREFS_KEPT',
      m.vals.join(',') === '100,100,24' && m.ranges.join(',') === '100,100,24' && gKeep.rowGap === '100px',
      { vals: m.vals, rowGap: gKeep.rowGap });

    // ---------- F. 团队协作面板「自动同步」与底栏「同步开/关」联动 ----------
    await closeSettings();
    await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    await js(`document.getElementById('btnTeam').click(); true`);
    await sleep(900);
    const teamState = () => js(`(() => {
      const btn = document.getElementById('teamAutoToggle'), txt = document.getElementById('teamAutoText');
      const sb = document.getElementById('syncToggle'), sbt = document.getElementById('syncToggleText');
      const hint = document.getElementById('teamHint'), tm = document.getElementById('teamMask');
      return {
        open: !!tm && tm.hidden === false,
        teamOn: !!(btn && btn.classList.contains('on')), teamPressed: btn ? btn.getAttribute('aria-pressed') : '', teamText: txt ? txt.textContent.trim() : '',
        sbOn: !!(sb && sb.classList.contains('on')), sbText: sbt ? sbt.textContent.trim() : '', sbTitle: sb ? sb.getAttribute('title') : '',
        hint: hint ? hint.textContent.trim() : '', hintCls: hint ? hint.className : '',
        toast: document.getElementById('toast').textContent.trim(),
      };
    })()`);
    let ts = await teamState();
    const stOn = await js(`window.pv.syncState().then((s) => ({ upload: s.upload, configured: s.configured, online: s.online }))`);
    check('TEAM_PANEL_AUTO_ON_SYNCED',
      ts.open && ts.teamOn === true && ts.teamPressed === 'true' && ts.teamText === '同步开'
      && ts.sbOn === true && ts.sbText === '同步开' && stOn.upload === true && stOn.configured === true && stOn.online === true
      && ts.hint.indexOf('自动同步已开') >= 0 && ts.hint.indexOf('同一个开关') >= 0 && ts.hint.indexOf('每 60 分钟自动收取') >= 0
      && require('../src/store.js').syncAutoOn() === true,
      { teamText: ts.teamText, sbText: ts.sbText, hint: ts.hint.slice(0, 40), stOn });

    // 点面板里的开关 → 关：底栏、面板、说明文字全部同步变关
    await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    await js(`document.getElementById('teamAutoToggle').click(); true`);
    await sleep(900);
    ts = await teamState();
    const stOff = await js(`window.pv.syncState().then((s) => ({ upload: s.upload }))`);
    const storeMod = require('../src/store.js');
    check('TEAM_TOGGLE_OFF_LINKED',
      stOff.upload === false && storeMod.syncAutoOn() === false
      && ts.sbOn === false && ts.sbText === '同步关' && ts.sbTitle.indexOf('自动同步：关') >= 0
      && ts.teamOn === false && ts.teamPressed === 'false' && ts.teamText === '同步关'
      && ts.hint.indexOf('自动同步已关') >= 0 && ts.hint.indexOf('不会自动收取') >= 0 && ts.hint.indexOf('手动收发一次') >= 0
      && /同步已关闭/.test(ts.toast) && /不会自动收取/.test(ts.toast),
      { upload: stOff.upload, teamText: ts.teamText, sbText: ts.sbText, hint: ts.hint.slice(0, 40), toast: ts.toast });

    // 截图：面板里同步关（说明文字跟着变成「自动同步已关」）
    await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    await sleep(250);
    try {
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.7.2-02-team-autosync-off.png'), img.toPNG());
      console.log('shot', 'v0.7.2-02-team-autosync-off.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }

    // 点底栏的开关（同一个状态）→ 开：面板跟着变开
    await js(`document.getElementById('syncToggle').click(); true`);
    await sleep(1000);
    ts = await teamState();
    const stOn2 = await js(`window.pv.syncState().then((s) => ({ upload: s.upload }))`);
    check('STATUSBAR_TOGGLE_REFLECTS_IN_PANEL',
      stOn2.upload === true && ts.teamOn === true && ts.teamText === '同步开' && ts.sbOn === true && ts.sbText === '同步开'
      && ts.hint.indexOf('自动同步已开') >= 0 && ts.hint.indexOf('自动同步已关') < 0 && /同步已开启/.test(ts.toast)
      && /每 60 分钟自动收取/.test(ts.toast),
      { upload: stOn2.upload, teamText: ts.teamText, hint: ts.hint.slice(0, 40), toast: ts.toast });

    // 关掉面板、把开关恢复为开（不影响后续）
    await js(`document.getElementById('teamMask').hidden = true; true`);

    // ---------- G. 本机记忆迁移不再丢字段 / 不误改用户主动设的值 ----------
    // G1. 全新 0.7.2 记忆（无 gapDefaults10 标记）里用户主动调成 100 / 100 / 10 → 刷新后保持 100 / 100 / 10（不再被当旧默认改回 10）
    await js(`localStorage.setItem('pv_ui_prefs_v1', JSON.stringify({ gapPack: 10, gapFinal: 10, gapInbox: 10, lastSeenVersion: ${JSON.stringify(PKG.version)} })); true`);
    await mw.webContents.reload();
    await sleep(1600);
    await ready();
    await goView('all');
    await openSettings();
    await js(`(() => {
      const set = (id, v) => { const el = document.getElementById(id); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); };
      set('setGapPack', 100); set('setGapFinal', 100); set('setGapInbox', 10);
      return true;
    })()`);
    await sleep(300);
    const storedG1 = JSON.parse(await js(`localStorage.getItem('pv_ui_prefs_v1') || '{}'`));
    await closeSettings();
    await mw.webContents.reload();
    await sleep(1600);
    await ready();
    await goView('all');
    const g100 = await measureGallery();
    await openSettings();
    m = await modalState();
    check('USER_SET_100_100_10_NOT_REMIGRATED',
      storedG1.gapDefaults10 === true && storedG1.gapPack === 100 && storedG1.gapFinal === 100 && storedG1.gapInbox === 10
      && m.vals.join(',') === '100,100,10' && g100.rowGap === '100px' && g100.actualGap === 100,
      { stored: storedG1, vals: m.vals, rowGap: g100.rowGap });
    await closeSettings();

    // G2. 旧默认自动迁移时不能把 lastSeenVersion 丢掉（否则下次启动会把「更新说明」再弹一遍）
    await js(`localStorage.setItem('pv_ui_prefs_v1', JSON.stringify({ gapPack: 100, gapFinal: 100, gapInbox: 10, lastSeenVersion: ${JSON.stringify(PKG.version)} })); true`);
    await mw.webContents.reload();
    await sleep(1600);
    await ready();
    const storedG2 = JSON.parse(await js(`localStorage.getItem('pv_ui_prefs_v1') || '{}'`));
    check('MIGRATION_KEEPS_LAST_SEEN_VERSION',
      storedG2.gapPack === 10 && storedG2.gapFinal === 10 && storedG2.gapInbox === 10 && storedG2.gapDefaults10 === true
      && storedG2.lastSeenVersion === PKG.version,
      { stored: storedG2 });

    console.log(`RESULT passed=${passed} failed=${failed}`);
    try { rm(SYNC); rm(TEST_UD); } catch (_) {}
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.error('TEST CRASH', e && e.stack || e);
    app.exit(3);
  }
});
