/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.6.4：界面改名 + 卡片封面减负
   A. 顶栏「分组收集」→「快捷收录」；左侧栏「草稿暂存 / 全部收集 / 最终定稿 / 回收站」；页面标题跟着改
   B. 参数设置、快捷键速查、剪贴板盒子池标题、内置操作手册同步换成新名字
   C. 卡片封面不再显示左上角出图工具角标（即梦 / SD 等）与右上角「定」标记（display:none，不占位）；右上角「⋯」仍在右侧
   D. 定稿入口仍然可用：卡片下方「最终定稿 / 已最终定稿」按钮可见，点一下弹出「设为最终定稿」，再次点击提示「已是最终定稿」
   所有数据都在系统临时目录里（tools/_testdir），不碰真实数据目录。 */
const { readAppSource } = require('./source-bundles');
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v064-ud');
const SYNC = tempDir('test-v064-sync');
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

    check('VERSION_SYNCED',
      PKG.version >= '0.6.4' && srcApp.includes("const APP_VERSION = '" + PKG.version + "'")
      && srcApp.includes("'" + PKG.version + "': [") && srcHtml.includes('提示词库 v' + PKG.version)
      && srcHtml.includes('<span id="aboutVer">v' + PKG.version + '</span>'),
      { pkg: PKG.version });

    check('STATIC_NEW_NAMES_IN_HTML',
      srcHtml.includes('<span>快捷收录</span>') && srcHtml.includes('<span>草稿暂存</span>')
      && srcHtml.includes('<span>全部收集</span>') && srcHtml.includes('<span>最终定稿</span>')
      && !srcHtml.includes('Inbox 暂存') && !srcHtml.includes('全部素材包') && !srcHtml.includes('>分组收集<') && !srcHtml.includes('>定稿<'),
      { a: srcHtml.includes('快捷收录'), b: !srcHtml.includes('Inbox 暂存') });

    check('STATIC_CSS_HIDES_COVER_BADGES',
      /#gallery \.cover-top \.model-chip,\s*#gallery \.cover-top \.final-ico\s*\{\s*display:\s*none;\s*\}/.test(srcCss)
      && srcCss.includes('#gallery .cover-top { justify-content: flex-end; }'),
      { css: true });

    check('MANUAL_UPDATED',
      manual.includes('操作手册 v' + PKG.version) && manual.includes('快捷收录') && manual.includes('草稿暂存')
      && manual.includes('全部收集') && manual.includes('最终定稿') && manual.includes('不显示出图工具角标')
      && !manual.includes('Inbox 暂存') && !manual.includes('全部素材包') && !manual.includes('8. 分组收集'),
      { bytes: Buffer.byteLength(manual) });

    // ---------- 等主窗口就绪 ----------
    await sleep(1900);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(600);
    try { mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 }); } catch (_) {}
    await sleep(900);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    async function waitFor(expr, timeout = 7000) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        try { const v = await js(expr); if (v) return v; } catch (_) { /* 重绘间隙忽略 */ }
        await sleep(120);
      }
      return false;
    }
    const ready = await waitFor(`!!document.querySelector('#gallery .card') && document.getElementById('app').classList.contains('enter')`);
    check('MAIN_READY', !!ready, { ready: !!ready });

    // ---------- B. 顶栏 / 侧栏 / 页面标题 ----------
    const nav = JSON.parse(await js(`JSON.stringify((() => {
      const btn = document.getElementById('btnCollect');
      const labels = Array.from(document.querySelectorAll('#nav .nav-item')).map((b) => b.textContent.replace(/\\s+/g, ' ').trim().replace(/\\s*\\d+$/, ''));
      return {
        collectText: btn ? btn.textContent.trim() : '', collectTitle: btn ? btn.getAttribute('title') : '',
        nav: labels, title: document.getElementById('titleText').textContent.trim(),
      };
    })())`));
    check('TOPBAR_COLLECT_RENAMED', nav.collectText === '快捷收录' && nav.collectTitle.indexOf('快捷收录') === 0 && nav.collectTitle.indexOf('分组收集') < 0, { text: nav.collectText, title: nav.collectTitle });
    check('SIDEBAR_NAV_RENAMED', JSON.stringify(nav.nav) === JSON.stringify(['草稿暂存', '全部收集', '最终定稿', '回收站']), nav.nav);
    check('PAGE_TITLE_ALL', nav.title === '全部收集', { title: nav.title });

    // 切到「草稿暂存」→ 标题；再切「最终定稿」→ 标题；再切回「全部收集」
    const titles = {};
    for (const v of ['inbox', 'final', 'all']) {
      await js(`document.querySelector('#nav .nav-item[data-view="${v}"]').click()`);
      await sleep(420);
      titles[v] = await js(`document.getElementById('titleText').textContent.trim()`);
    }
    check('VIEW_TITLES_RENAMED', titles.inbox === '草稿暂存' && titles.final === '最终定稿' && titles.all === '全部收集', titles);
    await waitFor(`document.querySelectorAll('#gallery .card').length > 1`);
    await sleep(350);

    // ---------- C. 卡片封面：角标隐藏、右侧操作仍靠右 ----------
    const card = JSON.parse(await js(`JSON.stringify((() => {
      const cards = Array.from(document.querySelectorAll('#gallery .card'));
      const c = cards[0];
      if (!c) return { missing: true };
      const chip = c.querySelector('.cover-top .model-chip');
      const ico = c.querySelector('.cover-top .final-ico');
      const more = c.querySelector('.cover-top .more-btn');
      const ops = c.querySelector('.cover-top .cover-ops');
      const cover = c.querySelector('.cover');
      const fb = c.querySelector('.final-btn');
      const cr = cover.getBoundingClientRect(), mr = more ? more.getBoundingClientRect() : null, opr = ops ? ops.getBoundingClientRect() : null;
      return {
        cards: cards.length,
        chipExists: !!chip, chipText: chip ? chip.textContent.trim() : '', chipDisp: chip ? getComputedStyle(chip).display : '', chipBox: chip ? Math.round(chip.getBoundingClientRect().width) : -1,
        icoExists: !!ico, icoText: ico ? ico.textContent.trim() : '', icoDisp: ico ? getComputedStyle(ico).display : '', icoBox: ico ? Math.round(ico.getBoundingClientRect().width) : -1,
        moreDisp: more ? getComputedStyle(more).display : '', moreRight: mr ? Math.round(cr.right - mr.right) : -1,
        opsRight: opr ? Math.round(cr.right - opr.right) : -1,
        fbText: fb ? fb.textContent.trim() : '', fbVisible: !!(fb && fb.getBoundingClientRect().width > 20 && getComputedStyle(fb).display !== 'none'),
        fbOn: fb ? fb.classList.contains('on') : false,
      };
    })())`));
    check('COVER_MODEL_CHIP_HIDDEN', card.chipExists && card.chipText.length > 0 && card.chipDisp === 'none' && card.chipBox === 0, { text: card.chipText, display: card.chipDisp, box: card.chipBox });
    check('COVER_FINAL_ICO_HIDDEN', card.icoExists && card.icoText === '定' && card.icoDisp === 'none' && card.icoBox === 0, { text: card.icoText, display: card.icoDisp, box: card.icoBox });
    check('COVER_MORE_STILL_RIGHT', card.moreDisp !== 'none' && card.moreRight >= 0 && card.moreRight <= 40, { moreRight: card.moreRight, opsRight: card.opsRight });
    check('CARD_FINAL_BTN_VISIBLE', card.fbVisible && (card.fbText === '最终定稿' || card.fbText === '已最终定稿'), { fbText: card.fbText, fbOn: card.fbOn });

    // 截图留档：主界面（改名 + 封面减负后的卡片）
    try {
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.6.4-01-main.png'), img.toPNG());
      console.log('shot', 'v0.6.4-01-main.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }

    // ---------- D. 定稿入口仍可用（找一条还没定稿的） ----------
    const draftId = await js(`(() => {
      const cards = Array.from(document.querySelectorAll('#gallery .card'));
      const c = cards.find((x) => { const b = x.querySelector('.final-btn'); return b && b.textContent.trim() === '最终定稿'; });
      return c ? c.getAttribute('data-id') : '';
    })()`);
    let finalOk = false, repeatOk = false;
    if (draftId) {
      await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
      await js(`document.querySelector('#gallery .card[data-id="${draftId}"] .final-btn').click()`);
      const t1 = await waitFor(`/设为最终定稿/.test(document.getElementById('toast').textContent)`, 4000);
      await sleep(380);
      const after = await js(`document.querySelector('#gallery .card[data-id="${draftId}"] .final-btn').textContent.trim()`);
      finalOk = !!t1 && after === '已最终定稿';
      await js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
      await js(`document.querySelector('#gallery .card[data-id="${draftId}"] .final-btn').click()`);
      repeatOk = !!(await waitFor(`/已是最终定稿/.test(document.getElementById('toast').textContent)`, 3000));
    }
    check('FINAL_BTN_STILL_WORKS', finalOk, { draftId: !!draftId });
    check('FINAL_BTN_REPEAT_TOAST', repeatOk, { repeatOk });

    // ---------- E. 参数设置 / 快捷键弹窗 ----------
    await js(`document.querySelector('#btnSettings').click()`);
    await sleep(450);
    const set = JSON.parse(await js(`JSON.stringify((() => {
      const m = document.querySelector('#settingsMask');
      const txt = m ? m.textContent.replace(/\\s+/g, ' ') : '';
      const inp = document.getElementById('setGapInboxRange'), fin = document.getElementById('setGapFinalRange');
      return {
        shown: !!m && m.hidden === false, txt,
        inboxAria: inp ? inp.getAttribute('aria-label') : '', finalAria: fin ? fin.getAttribute('aria-label') : '',
      };
    })())`));
    check('SETTINGS_LABELS_RENAMED',
      set.shown && set.txt.indexOf('最终定稿行间距') >= 0 && set.txt.indexOf('草稿暂存行间距') >= 0 && set.txt.indexOf('「全部收集」及文件夹') >= 0
      && set.inboxAria === '草稿暂存行间距' && set.finalAria === '最终定稿行间距'
      && set.txt.indexOf('Inbox 暂存') < 0,
      { inboxAria: set.inboxAria, finalAria: set.finalAria });
    try {
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.6.4-02-settings.png'), img.toPNG());
      console.log('shot', 'v0.6.4-02-settings.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }
    await js(`document.querySelector('#settingsMask .modal-x').click()`);
    await sleep(300);

    await js(`document.querySelector('#btnHotkeys').click()`);
    // 全量并行跑时机器较慢，轮询等弹窗真正打开（最多 3 秒），避免固定等待偶发误报
    for (let i = 0; i < 20; i++) {
      const open = await js(`(() => { const m = document.getElementById('hotkeyMask'); return !!m && m.hidden === false; })()`);
      if (open) break;
      await sleep(150);
    }
    await sleep(200);
    const hk = JSON.parse(await js(`JSON.stringify((() => {
      const m = document.querySelector('#hotkeyMask');
      return { shown: !!m && m.hidden === false, rows: Array.from(document.querySelectorAll('#hotkeyMask .hk-row span')).map((x) => x.textContent.trim()) };
    })())`));
    check('HOTKEYS_RENAMED',
      hk.shown && hk.rows.indexOf('草稿暂存') >= 0 && hk.rows.indexOf('全部收集') >= 0 && hk.rows.indexOf('最终定稿') >= 0
      && hk.rows.some((t) => t.indexOf('设为最终定稿') >= 0) && hk.rows.indexOf('Inbox 暂存') < 0,
      { rows: hk.rows.filter((t) => /草稿暂存|全部收集|最终定稿/.test(t)) });
    await js(`document.querySelector('#hotkeyMask .modal-x').click()`);
    await sleep(250);

    // ---------- F. 剪贴板盒子池标题 ----------
    await js(`document.querySelector('#btnCollect').click()`);
    await waitFor(`!document.getElementById('collectMask').hidden`, 3000);
    await sleep(320);
    const pool = JSON.parse(await js(`JSON.stringify((() => {
      const m = document.querySelector('#collectMask .collect-modal');
      return { shown: !!m && !document.getElementById('collectMask').hidden, label: m ? m.getAttribute('aria-label') : '', tag: m && m.querySelector('.collect-tag') ? m.querySelector('.collect-tag').textContent.trim() : '', head: m && m.querySelector('.collect-head') ? m.querySelector('.collect-head').textContent.replace(/\\s+/g, ' ').trim() : '' };
    })())`));
    check('COLLECT_MODAL_RENAMED', pool.shown && pool.label.indexOf('快捷收录') >= 0 && pool.tag === '快捷收录' && pool.head.indexOf('快捷收录') >= 0 && pool.head.indexOf('分组收集') < 0, { label: pool.label, tag: pool.tag });
    await js(`document.querySelector('#collectMask .modal-x').click()`);
    await sleep(250);

    console.log(`DONE v0.6.4 自检：${passed} 通过 / ${failed} 失败`);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('ERROR', (e && e.stack) || e);
    app.exit(1);
  }
});
