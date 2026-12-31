/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.30：顶部标题栏设置按钮 → 参数设置弹窗 → 素材包 / 定稿 / Inbox 暂存 行间距可调 + 本机记忆 */
const electron = require('electron');
const { app } = electron;
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-settingsui');
const SYNC = tempDir('test-settingsui-sync');
const OUT = path.join(__dirname, '..', 'preview');
function rmTree(dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} }
rmTree(TEST_UD); rmTree(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC; // 不碰真实共享目录
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 150000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
fs.mkdirSync(OUT, { recursive: true });

app.whenReady().then(async () => {
  try {
    await sleep(2200);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    const consoleErrors = [];
    mw.webContents.on('console-message', (__ce) => { let level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0)); let msg = __ce && __ce.message !== undefined ? __ce.message : ''; /* v0.3.11 兼容 Electron 45 新签名 */
      if (level >= 3) consoleErrors.push({ msg: String(msg).slice(0, 300) });
    });
    mainMod.showMain();
    await sleep(800);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1300);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    // 量行距前先结束入场动画（.app.enter 的 scale(.985) 会让实测像素差变成 98.5 → 四舍五入 99，造成误判）
    await js(`(() => { const a = document.getElementById('app'); if (a) a.classList.remove('enter', 'exit'); return true; })()`);
    await sleep(120);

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
      return { rowGap: getComputedStyle(g).rowGap, rows: tops.length, actualGap, cards: cards.length, finalCls: g.classList.contains('view-final'), hidden: g.hidden };
    })()`);
    const measureInbox = () => js(`(() => {
      const l = document.getElementById('inboxList');
      const items = Array.from(l.querySelectorAll('.inbox-item'));
      let actualGap = null;
      if (items.length >= 2) actualGap = Math.round(items[1].getBoundingClientRect().top - items[0].getBoundingClientRect().bottom);
      return { rowGap: getComputedStyle(l).rowGap, actualGap, items: items.length, hidden: l.hidden };
    })()`);
    const setRange = (id, val) => js(`(() => { const el = document.getElementById('${id}'); el.value = '${val}'; el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()`);
    const setNum = (id, val) => js(`(() => { const el = document.getElementById('${id}'); el.value = '${val}'; el.dispatchEvent(new Event('input', { bubbles: true })); return el.value; })()`);
    const modalState = () => js(`(() => ({
      hidden: document.getElementById('settingsMask').hidden,
      vals: ['setGapPack', 'setGapFinal', 'setGapInbox'].map((id) => document.getElementById(id).value),
      ranges: ['setGapPackRange', 'setGapFinalRange', 'setGapInboxRange'].map((id) => document.getElementById(id).value),
      title: (document.querySelector('#settingsMask .modal-head b') || {}).textContent,
    }))()`);

    // 1) 标题栏里有设置按钮；初始弹窗关闭；默认行间距 100 / 100 / 10
    let s = await js(`(() => ({
      btn: !!document.querySelector('.titlebar #btnSettings'),
      btnVisible: (() => { const b = document.getElementById('btnSettings'); if (!b) return false; const r = b.getBoundingClientRect(); return r.width > 10 && r.height > 10 && r.right <= window.innerWidth; })(),
      maskHidden: document.getElementById('settingsMask').hidden,
    }))()`);
    check('SET_BTN_IN_TITLEBAR', s.btn === true && s.btnVisible === true && s.maskHidden === true, s);
    let g0 = await measureGallery();
    check('SET_DEFAULT_GALLERY_GAP_100', g0.rowGap === '100px' && g0.actualGap === 100 && g0.rows >= 2, g0);

    // 2) 点设置按钮 → 参数设置弹窗打开，三项默认值 100 / 100 / 10
    await js(`document.getElementById('btnSettings').click()`);
    await sleep(400);
    let m = await modalState();
    check('SET_MODAL_OPENS', m.hidden === false && /参数设置/.test(m.title || ''), m);
    check('SET_MODAL_DEFAULTS', m.vals.join(',') === '100,100,10' && m.ranges.join(',') === '100,100,10', m);

    // 3) 素材包行间距：滑块改 40 → 实测行距 40；数字框改 55 → 实测 55；超界 999 夹到 300
    await setRange('setGapPackRange', 40);
    await sleep(250);
    let g1 = await measureGallery();
    m = await modalState();
    check('SET_PACK_SLIDER_40', g1.rowGap === '40px' && g1.actualGap === 40 && m.vals[0] === '40', { g1, vals: m.vals });
    await setNum('setGapPack', 55);
    await sleep(250);
    let g2 = await measureGallery();
    m = await modalState();
    check('SET_PACK_NUMBER_55', g2.rowGap === '55px' && g2.actualGap === 55 && m.ranges[0] === '55', { g2, ranges: m.ranges });
    await setNum('setGapPack', 999);
    await js(`document.getElementById('setGapPack').blur()`);
    await sleep(250);
    m = await modalState();
    g2 = await measureGallery();
    check('SET_PACK_CLAMP_300', g2.rowGap === '300px' && m.vals[0] === '300' && m.ranges[0] === '300', { g2, vals: m.vals });
    await setNum('setGapPack', 40);
    await sleep(200);

    // 4) 切「定稿」：用单独参数（默认 100，不受素材包 40 影响）；改成 36 → 定稿 36、素材包仍 40
    await js(`document.querySelector('.nav-item[data-view="final"]').click()`);
    await sleep(500);
    let gf0 = await measureGallery();
    check('SET_FINAL_DEFAULT_100', gf0.finalCls === true && gf0.rowGap === '100px', gf0);
    await setRange('setGapFinalRange', 36);
    await sleep(300);
    let gf1 = await measureGallery();
    m = await modalState();
    check('SET_FINAL_SLIDER_36', gf1.rowGap === '36px' && m.vals[1] === '36', { gf1, vals: m.vals });
    await js(`document.querySelector('.nav-item[data-view="all"]').click()`);
    await sleep(500);
    let g3 = await measureGallery();
    check('SET_PACK_KEPT_40_AFTER_FINAL', g3.finalCls === false && g3.rowGap === '40px' && g3.actualGap === 40, g3);

    // 5) 切「Inbox 暂存」：默认 10 → 改 24 实测 24
    await js(`document.querySelector('.nav-item[data-view="inbox"]').click()`);
    await sleep(500);
    let ib0 = await measureInbox();
    check('SET_INBOX_DEFAULT_10', ib0.hidden === false && ib0.rowGap === '10px' && (ib0.items < 2 || ib0.actualGap === 10), ib0);
    await setRange('setGapInboxRange', 24);
    await sleep(300);
    let ib1 = await measureInbox();
    m = await modalState();
    check('SET_INBOX_SLIDER_24', ib1.rowGap === '24px' && (ib1.items < 2 || ib1.actualGap === 24) && m.vals[2] === '24', { ib1, vals: m.vals });

    // 6) 刷新界面：三项参数仍记住（localStorage），弹窗里显示保存的值
    await mw.webContents.reload();
    await sleep(2000);
    // 重载后 boot 会重新挂上 .app.enter 入场动画（scale .985）；窗口被挡时动画可能停在第 1 帧，实测行距会被缩成 39/99，先摘掉再量
    await js(`(() => { const a = document.getElementById('app'); if (a) a.classList.remove('enter', 'exit'); return true; })()`);
    await sleep(120);
    await js(`document.querySelector('.nav-item[data-view="all"]').click()`);
    await sleep(500);
    let pg = await measureGallery();
    await js(`document.getElementById('btnSettings').click()`);
    await sleep(300);
    let pm = await modalState();
    check('SET_PERSIST_AFTER_RELOAD', pg.rowGap === '40px' && pg.actualGap === 40 && pm.vals.join(',') === '40,36,24', { pg, vals: pm.vals });
    await js(`document.querySelector('.nav-item[data-view="final"]').click()`);
    await sleep(400);
    let pf = await measureGallery();
    check('SET_PERSIST_FINAL_36', pf.rowGap === '36px' && pf.finalCls === true, pf);
    await js(`document.querySelector('.nav-item[data-view="inbox"]').click()`);
    await sleep(400);
    let pi = await measureInbox();
    check('SET_PERSIST_INBOX_24', pi.rowGap === '24px', pi);

    // 7) 恢复默认：三项回 100 / 100 / 10，实测跟着回去
    await js(`document.getElementById('setReset').click()`);
    await sleep(300);
    m = await modalState();
    let ri = await measureInbox();
    await js(`document.querySelector('.nav-item[data-view="all"]').click()`);
    await sleep(400);
    let rg = await measureGallery();
    check('SET_RESET_DEFAULTS', m.vals.join(',') === '100,100,10' && ri.rowGap === '10px' && rg.rowGap === '100px' && rg.actualGap === 100, { vals: m.vals, ri: ri.rowGap, rg: rg.rowGap });

    // 8) Esc 关弹窗
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(250);
    let esc = await modalState();
    check('SET_ESC_CLOSES', esc.hidden === true, esc);

    // 9) 截图留档：先截一张无弹窗的标题栏（核对新设置按钮），再把素材包调成 40px、打开设置弹窗截参数面板
    try {
      let img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(OUT, '_v0.2.30-main.png'), img.toPNG());
    } catch (_) {}
    await js(`document.getElementById('btnSettings').click()`);
    await sleep(250);
    await setRange('setGapPackRange', 40);
    await sleep(3200); // 等「已恢复默认」toast 淡出，截图干净
    try {
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(OUT, 'v0.2.30-settings.png'), img.toPNG());
    } catch (_) {}

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log(`RESULT passed=${passed} failed=${failed}`);
    try { rmTree(SYNC); rmTree(TEST_UD); } catch (_) {}
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.error('TEST CRASH', e && e.stack || e);
    app.exit(3);
  }
});
