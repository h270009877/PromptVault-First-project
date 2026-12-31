/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.4.10：「把所选素材包移到文件夹」弹窗点击输入框弹出现有文件夹下拉
   覆盖：
   A. 版本号 / 页面品牌同步到 package.json
   B. 点输入框弹出下拉：列出全部已有文件夹 + 未分类 + 「+ 新建分类…」，定位在输入框正下方、不超出窗口
   C. 点某项即填入输入框并收起下拉；再次点输入框重新列出全部
   D. 边打字边筛选；筛到没有匹配时只剩「+ 新建分类…」
   E. 点「+ 新建分类…」：收起下拉，留着已打的新名字；输入框是已有文件夹名 / 为空时清空直接打新名字
   F. 键盘 ↑↓ 移动高亮、回车选中；Esc 先收下拉再按一次才关弹窗
   G. 选好文件夹提交：所选素材包全部移过去，下拉跟着关掉；填新名字提交自动新建分类，再次打开下拉能看到新分类
   H. 其他弹窗（新建文件夹）点输入框不会弹出候选下拉
   I. 全程无控制台报错 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const TEST_UD = tempDir('test-v0410-ud');
const SYNC = tempDir('test-v0410-sync');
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
  const consoleErrors = [];
  try {
    await sleep(2200);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mw.webContents.on('console-message', (__ce) => {
      const level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0));
      const message = __ce && __ce.message !== undefined ? __ce.message : '';
      if (level >= 2 && message.indexOf('Electron Security Warning') < 0) consoleErrors.push(String(message));
    });
    mainMod.showMain();
    await sleep(900);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1100);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const waitFor = async (expr, ms = 6000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (await js(`(() => { try { return !!(${expr}); } catch (e) { return false; } })()`)) return true;
        await sleep(60);
      }
      return false;
    };
    const waitToast = async (re, ms = 2500) => {
      const t0 = Date.now();
      let text = '';
      while (Date.now() - t0 < ms) {
        text = await js(`document.getElementById('toast').textContent`);
        if (re.test(text)) break;
        await sleep(70);
      }
      return text;
    };
    const clearToast = () => js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; return true; })()`);
    const reload = async () => {
      await new Promise((res) => { mw.webContents.once('did-finish-load', res); mw.webContents.reload(); });
      await sleep(600);
      await waitFor(`document.querySelectorAll('#gallery .card').length > 0`);
      await sleep(300);
    };
    // 打开「移到文件夹」弹窗并选中全部卡片（先清掉可能残留的勾选，再全选）
    const openMoveDialog = async () => {
      await js(`(() => {
        if (document.getElementById('multiBar').hidden) document.getElementById('btnMulti').click();
        return true;
      })()`);
      await sleep(240);
      await js(`(() => {
        const mc = document.getElementById('multiCount');
        if (mc && mc.textContent !== '已选 0 条') document.getElementById('multiClear').click();
        return true;
      })()`);
      await sleep(160);
      await js(`document.getElementById('multiAll').click()`);
      await sleep(220);
      await js(`document.getElementById('multiFolderBtn').click()`);
      await sleep(280);
      return waitFor(`!document.getElementById('dlgMask').hidden && document.getElementById('dlgTitle').textContent === '把所选素材包移到文件夹'`, 2500);
    };
    const dropState = () => js(`JSON.stringify((() => {
      const box = document.getElementById('dlgSuggest');
      const items = Array.from(box.querySelectorAll('.dlg-sug-item'));
      return {
        open: !box.hidden,
        texts: items.map((x) => x.textContent),
        news: items.filter((x) => x.dataset.new === '1').length,
        active: items.filter((x) => x.classList.contains('is-active')).map((x) => x.textContent),
        cur: items.filter((x) => x.classList.contains('is-cur')).map((x) => x.textContent),
        value: document.getElementById('dlgInput').value,
        inBody: box.parentElement === document.body,
      };
    })())`).then((s) => JSON.parse(s));

    await waitFor(`document.querySelectorAll('#gallery .card').length > 0`);
    await sleep(300);
    const baseFolders = JSON.parse(await js(`(async () => { const db = await window.pv.getDB(); return JSON.stringify(db.folders || []); })()`));
    const EXPECT_ALL = baseFolders.concat(['测试甲', '测试乙', '测试丙', '未分类', '+ 新建分类…']);

    /* ================= A. 版本号 ================= */
    const ver = JSON.parse(await js(`JSON.stringify({
      ver: window.__pvDebug.APP_VERSION,
      brand: document.querySelector('.brand-tag').textContent.trim(),
      news: (window.__pvDebug.WHATS_NEW[window.__pvDebug.APP_VERSION] || []).length,
    })`));
    // v0.5.0：版本继续升级，这里只校验 package.json / APP_VERSION / 品牌标签三方一致且更新说明齐全
    check('VERSION_0410_SYNCED', ver.ver === PKG.version && /^\d+\.\d+\.\d+$/.test(ver.ver) && ver.brand.indexOf('v' + ver.ver) >= 0 && ver.news >= 3, ver);

    /* ================= 造 3 个文件夹（走真实接口） ================= */
    const mk = JSON.parse(await js(`(async () => {
      const out = [];
      for (const n of ['测试甲', '测试乙', '测试丙']) { const r = await window.pv.folderCreate(n); out.push(!!(r && r.ok)); }
      return JSON.stringify(out);
    })()`));
    check('FOLDERS_CREATED', mk.length === 3 && mk.every(Boolean), mk);
    await reload();

    /* ================= B. 点输入框弹出下拉 ================= */
    await clearToast();
    const opened = await openMoveDialog();
    const before = await dropState();
    await js(`document.getElementById('dlgInput').click()`);
    await sleep(160);
    const dropB = await js(`JSON.stringify((() => {
      const box = document.getElementById('dlgSuggest');
      const inp = document.getElementById('dlgInput');
      const br = box.getBoundingClientRect();
      const ir = inp.getBoundingClientRect();
      return {
        open: !box.hidden, inBody: box.parentElement === document.body,
        texts: Array.from(box.querySelectorAll('.dlg-sug-item')).map((x) => x.textContent),
        news: Array.from(box.querySelectorAll('.dlg-sug-item')).filter((x) => x.dataset.new === '1').length,
        gap: Math.round(br.top - ir.bottom), dx: Math.round(br.left - ir.left), dw: Math.round(br.width - ir.width),
        withinRight: br.right <= window.innerWidth + 0.5, withinBottom: br.bottom <= window.innerHeight + 0.5, withinTop: br.top >= 0,
        aboveMask: Number(getComputedStyle(box).zIndex || 0) > Number(getComputedStyle(document.getElementById('dlgMask')).zIndex || 0),
        itemsH: box.scrollHeight, boxH: Math.round(br.height),
      };
    })())`).then((s) => JSON.parse(s));
    const orderOK = JSON.stringify(dropB.texts) === JSON.stringify(EXPECT_ALL);
    check('DIALOG_OPEN_WITHOUT_DROPDOWN', opened && !before.open && before.news === 0, { opened, before });
    check('CLICK_INPUT_SHOWS_ALL_FOLDERS', dropB.open && orderOK && dropB.news === 1 && dropB.texts.length === EXPECT_ALL.length, { dropB, EXPECT_ALL });
    check('DROPDOWN_POSITIONED_BELOW_INPUT', dropB.gap >= 4 && dropB.gap <= 10 && Math.abs(dropB.dx) <= 2 && Math.abs(dropB.dw) <= 2 && dropB.withinRight && dropB.withinBottom && dropB.withinTop, { gap: dropB.gap, dx: dropB.dx, dw: dropB.dw });
    check('DROPDOWN_ABOVE_MASK_IN_BODY', dropB.inBody && dropB.aboveMask, { inBody: dropB.inBody, aboveMask: dropB.aboveMask });

    /* ================= C. 点某项填入并收起；再点重新列出全部 ================= */
    await js(`(() => { const row = Array.from(document.querySelectorAll('#dlgSuggest .dlg-sug-item')).find((x) => x.textContent === '测试乙'); row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); return true; })()`);
    await sleep(160);
    const pickC = JSON.parse(await js(`JSON.stringify({
      value: document.getElementById('dlgInput').value,
      open: !document.getElementById('dlgSuggest').hidden,
      focused: document.activeElement === document.getElementById('dlgInput'),
    })`));
    check('CLICK_ITEM_FILLS_AND_CLOSES', pickC.value === '测试乙' && !pickC.open && pickC.focused, pickC);
    await js(`document.getElementById('dlgInput').click()`);
    await sleep(160);
    const reopenC = await dropState();
    check('RECLICK_INPUT_LISTS_ALL_AND_HIGHLIGHTS_CURRENT', reopenC.open && JSON.stringify(reopenC.texts) === JSON.stringify(EXPECT_ALL) && reopenC.cur.length === 1 && reopenC.cur[0] === '测试乙', reopenC);

    /* ================= D. 边打字边筛选 ================= */
    const filterD = JSON.parse(await js(`(async () => {
      const inp = document.getElementById('dlgInput');
      const setVal = (v) => { inp.value = v; inp.dispatchEvent(new Event('input', { bubbles: true })); };
      const texts = () => Array.from(document.querySelectorAll('#dlgSuggest .dlg-sug-item')).map((x) => x.textContent);
      setVal('乙'); await new Promise((r) => setTimeout(r, 80));
      const t1 = texts(); const o1 = !document.getElementById('dlgSuggest').hidden;
      setVal('测试'); await new Promise((r) => setTimeout(r, 80));
      const t2 = texts();
      setVal('没有这个'); await new Promise((r) => setTimeout(r, 80));
      const t3 = texts(); const o3 = !document.getElementById('dlgSuggest').hidden;
      return JSON.stringify({ t1, o1, t2, t3, o3 });
    })()`));
    check('TYPING_FILTERS_LIST', JSON.stringify(filterD.t1) === JSON.stringify(['测试乙', '+ 新建分类…']) && filterD.o1
      && JSON.stringify(filterD.t2) === JSON.stringify(['测试甲', '测试乙', '测试丙', '+ 新建分类…'])
      && JSON.stringify(filterD.t3) === JSON.stringify(['+ 新建分类…']) && filterD.o3, filterD);

    /* ================= E. 点「+ 新建分类…」 ================= */
    await js(`(() => { const row = document.querySelector('#dlgSuggest .dlg-sug-item[data-new="1"]'); row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); return true; })()`);
    await sleep(150);
    const newE1 = JSON.parse(await js(`JSON.stringify({ value: document.getElementById('dlgInput').value, open: !document.getElementById('dlgSuggest').hidden, focused: document.activeElement === document.getElementById('dlgInput') })`));
    check('NEW_ITEM_KEEPS_TYPED_NAME', newE1.value === '没有这个' && !newE1.open && newE1.focused, newE1);

    // 输入框是已有文件夹名时点「+ 新建分类…」→ 清空直接打新名字
    await js(`(() => { const inp = document.getElementById('dlgInput'); inp.value = '测试甲'; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.click(); return true; })()`);
    await sleep(150);
    const newOpen = await dropState();
    await js(`(() => { const row = document.querySelector('#dlgSuggest .dlg-sug-item[data-new="1"]'); row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); return true; })()`);
    await sleep(150);
    const newE2 = JSON.parse(await js(`JSON.stringify({ value: document.getElementById('dlgInput').value, open: !document.getElementById('dlgSuggest').hidden })`));
    check('NEW_ITEM_CLEARS_EXISTING_NAME', newOpen.open && newE2.value === '' && !newE2.open, { newOpen: newOpen.open, newE2 });

    /* ================= F. 键盘操作 + Esc ================= */
    await js(`document.getElementById('dlgInput').click()`);
    await sleep(150);
    const keyF = JSON.parse(await js(`(async () => {
      const inp = document.getElementById('dlgInput');
      const key = (k) => inp.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      const act = () => Array.from(document.querySelectorAll('#dlgSuggest .dlg-sug-item.is-active')).map((x) => x.textContent);
      key('ArrowDown'); await new Promise((r) => setTimeout(r, 60)); const a1 = act();
      key('ArrowDown'); await new Promise((r) => setTimeout(r, 60)); const a2 = act();
      key('ArrowUp'); await new Promise((r) => setTimeout(r, 60)); const a3 = act();
      key('Enter'); await new Promise((r) => setTimeout(r, 120));
      const afterEnter = { value: inp.value, open: !document.getElementById('dlgSuggest').hidden, dlgOpen: !document.getElementById('dlgMask').hidden };
      // 再开一次测 Esc 两级
      inp.click(); await new Promise((r) => setTimeout(r, 120));
      const reopen = !document.getElementById('dlgSuggest').hidden;
      inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 100));
      const esc1 = { drop: !document.getElementById('dlgSuggest').hidden, dlg: !document.getElementById('dlgMask').hidden };
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); await new Promise((r) => setTimeout(r, 150));
      const esc2 = { drop: !document.getElementById('dlgSuggest').hidden, dlg: !document.getElementById('dlgMask').hidden };
      return JSON.stringify({ a1, a2, a3, afterEnter, reopen, esc1, esc2 });
    })()`));
    const K0 = EXPECT_ALL[0], K1 = EXPECT_ALL[1];
    check('KEYBOARD_NAV_AND_ENTER_PICKS', JSON.stringify(keyF.a1) === JSON.stringify([K0]) && JSON.stringify(keyF.a2) === JSON.stringify([K1])
      && JSON.stringify(keyF.a3) === JSON.stringify([K0]) && keyF.afterEnter.value === K0 && !keyF.afterEnter.open && keyF.afterEnter.dlgOpen, { keyF, K0, K1 });
    check('ESC_CLOSES_DROPDOWN_FIRST', keyF.reopen && !keyF.esc1.drop && keyF.esc1.dlg && !keyF.esc2.drop && !keyF.esc2.dlg, keyF);

    /* ================= G. 提交移动 + 新建分类后下拉能刷新 ================= */
    await clearToast();
    const moved = await openMoveDialog();
    const cnt = await js(`document.getElementById('multiCount').textContent`);
    await js(`document.getElementById('dlgInput').click()`);
    await sleep(140);
    await js(`(() => { const row = Array.from(document.querySelectorAll('#dlgSuggest .dlg-sug-item')).find((x) => x.textContent === '测试乙'); row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); document.getElementById('dlgOk').click(); return true; })()`);
    await sleep(500);
    const movedToast = await waitToast(/已把 \d+ 条素材包移到「测试乙」/);
    const afterMove = JSON.parse(await js(`(async () => {
      const db = await window.pv.getDB();
      return JSON.stringify({
        closed: document.getElementById('dlgMask').hidden,
        dropHidden: document.getElementById('dlgSuggest').hidden,
        total: db.lines.length,
        inTarget: db.lines.filter((l) => l.folder === '测试乙').length,
        folders: db.folders || [],
      });
    })()`));
    const nWant = Number((cnt.match(/\d+/) || [0])[0]);
    check('PICK_AND_SUBMIT_MOVES_ALL', moved && nWant > 0 && afterMove.closed && afterMove.dropHidden && afterMove.inTarget === nWant && /已把/.test(movedToast), { cnt, nWant, afterMove, movedToast: movedToast.slice(0, 60) });

    // 新建分类：填新名字提交后，下拉列表里能出现这个新分类
    await clearToast();
    const opened2 = await openMoveDialog();
    await js(`(() => { const inp = document.getElementById('dlgInput'); inp.value = '下拉新建丁'; inp.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('dlgOk').click(); return true; })()`);
    await sleep(500);
    const newToast = await waitToast(/移到「下拉新建丁」/);
    const created = JSON.parse(await js(`(async () => {
      const db = await window.pv.getDB();
      return JSON.stringify({ closed: document.getElementById('dlgMask').hidden, inNew: db.lines.filter((l) => l.folder === '下拉新建丁').length, hasFolder: (db.folders || []).includes('下拉新建丁') });
    })()`));
    check('NEW_FOLDER_BY_TYPING_STILL_WORKS', opened2 && created.closed && created.inNew === nWant && created.hasFolder && /下拉新建丁/.test(newToast), { created, newToast: newToast.slice(0, 60) });

    await clearToast();
    const opened3 = await openMoveDialog();
    await js(`document.getElementById('dlgInput').click()`);
    await sleep(160);
    const drop3 = await dropState();
    check('NEW_FOLDER_APPEARS_IN_SUGGEST', opened3 && drop3.open && drop3.texts.includes('下拉新建丁') && drop3.texts.includes('测试乙') && drop3.texts[drop3.texts.length - 1] === '+ 新建分类…', drop3);
    // 点空白处收起下拉（弹窗还在）
    await js(`(() => { document.getElementById('dlgHint').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); return true; })()`);
    await sleep(120);
    const outEsc = JSON.parse(await js(`JSON.stringify({ drop: !document.getElementById('dlgSuggest').hidden, dlg: !document.getElementById('dlgMask').hidden })`));
    check('CLICK_OUTSIDE_CLOSES_DROPDOWN_ONLY', !outEsc.drop && outEsc.dlg, outEsc);
    await js(`document.querySelector('#dlgMask [data-close="dlgMask"]').click()`);
    await sleep(200);

    /* ================= H. 其他弹窗点输入框不弹候选 ================= */
    await js(`(() => { const b = document.getElementById('btnMulti'); if (!document.getElementById('multiBar').hidden) b.click(); return true; })()`);
    await sleep(200);
    await js(`document.getElementById('folderAddBtn').click()`);
    await sleep(260);
    const otherDlg = JSON.parse(await js(`(() => {
      const opened = !document.getElementById('dlgMask').hidden && document.getElementById('dlgTitle').textContent === '新建文件夹';
      const inp = document.getElementById('dlgInput'); inp.click();
      const dropOpen = !document.getElementById('dlgSuggest').hidden;
      return JSON.stringify({ opened, dropOpen, rows: document.querySelectorAll('#dlgSuggest .dlg-sug-item').length });
    })()`));
    check('OTHER_DIALOG_HAS_NO_DROPDOWN', otherDlg.opened && !otherDlg.dropOpen && otherDlg.rows === 0, otherDlg);
    await js(`document.querySelector('#dlgMask .modal-x').click()`);
    await sleep(200);

    /* ================= I. 无控制台报错 ================= */
    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
  } catch (e) {
    failed++;
    console.log('FAIL EXCEPTION', String((e && e.stack) || e));
  }
  console.log(`RESULT passed=${passed} failed=${failed}`);
  app.exit(failed ? 1 : 0);
});
