/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.4.0：检索与效率
   覆盖：
   A. 模糊搜索「模糊」模式：漏字也能搜到（关键词模式搜不到），模式提示与占位文字跟着换
   B. 筛选：出图工具 / 成图比例 / 最近更新时间（近 7 天、近 30 天）+ 清除筛选按钮与筛选统计
   C. 侧栏「本周」统计：新增素材包 / 新增轮次随新建素材包递增
   D. 快捷键：? 打开速查（按钮也能开）/ Esc 关闭、/ 聚焦搜索、N 打开捕获、1-4 切视图、M 多选、F 当前条设定稿
   E. 多选批量操作：批量打标签、批量移文件夹、批量设定稿、批量复制提示词（变量已替换）
   F. 卡片「⋯」菜单：更多操作收进菜单（编辑 / 收藏 / 复制正向 / 复制整包 / 删除），点收藏生效，Esc 关闭，老按钮仍在 DOM 里但隐藏
   G. 详情「相似素材包」：共同标签的两条互相出现在列表里，点一条直接切过去
   H. 全程无控制台报错 */
const { app, clipboard } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');

const TEST_UD = tempDir('test-v040-ud');
const SYNC = tempDir('test-v040-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 240000);

const mainMod = require('../src/main.js');
const store = require('../src/store.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}

app.whenReady().then(async () => {
  let consoleErrors = [];
  try {
    await sleep(2200);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mw.webContents.on('console-message', (__ce) => { let level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0)); let message = __ce && __ce.message !== undefined ? __ce.message : ''; if (level >= 2) consoleErrors.push(String(message)); });
    mainMod.showMain();
    await sleep(900);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1100);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const reload = async () => {
      await new Promise((res) => { mw.webContents.once('did-finish-load', res); mw.webContents.reload(); });
      await sleep(500);
      await waitFor(`document.querySelectorAll('#gallery .card').length > 0`);
      await sleep(300);
    };
    const waitFor = async (expr, ms = 6000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (await js(`(() => { try { return !!(${expr}); } catch (e) { return false; } })()`)) return true;
        await sleep(90);
      }
      return false;
    };
    const toastText = () => js(`document.getElementById('toast').textContent`);
    const waitToast = async (re, ms = 2000) => {
      const t0 = Date.now();
      let text = '';
      while (Date.now() - t0 < ms) {
        text = await toastText();
        if (re.test(text)) break;
        await sleep(70);
      }
      return text;
    };
    const clearToast = () => js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; return true; })()`);
    const cardIds = async () => JSON.parse(await js(`JSON.stringify(Array.from(document.querySelectorAll('#gallery .card')).map(c => c.dataset.id))`));
    const waitCards = async (pred, ms = 3500) => {
      const t0 = Date.now();
      let ids = [];
      while (Date.now() - t0 < ms) {
        ids = await cardIds();
        if (pred(ids)) return ids;
        await sleep(80);
      }
      return ids;
    };
    const press = (key) => js(`(() => { try { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (_) {} document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true })); return true; })()`);
    const setSearch = (val) => js(`(() => { const s = document.getElementById('search'); s.value = ${JSON.stringify(val)}; s.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);

    await waitFor(`document.querySelectorAll('#gallery .card').length > 0`);
    await sleep(300);
    const baseCards = (await cardIds()).length;

    /* ================= 0. 造数据：3 条新素材包（不同工具 / 比例 / 文件夹 / 标签） ================= */
    const made = JSON.parse(await js(`(async () => {
      const defs = [
        { key: 'L1', title: '模糊测试 不锈钢电水壶', pos: '不锈钢电水壶 暖光厨房 主图 3:4', neg: '水印', model: 'jimeng', folder: '筛选测试A', tags: ['暖光', '厨房'] },
        { key: 'L2', title: '比例测试 意式咖啡机', pos: '意式咖啡机 吧台 晨光 不锈钢机身', neg: '水印', model: 'liblib', folder: '筛选测试B', tags: ['咖啡', '吧台'] },
        { key: 'L3', title: '比例测试 复古面包机', pos: '复古烤面包机 桌面 暖光 吐司', neg: '水印', model: 'liblib', folder: '筛选测试B', tags: ['面包机', '暖光'] },
      ];
      const out = {};
      for (const d of defs) {
        const db1 = await window.pv.inboxAdd({ title: d.title, pos: d.pos, neg: d.neg, model: d.model, folder: d.folder, tags: d.tags, assetIds: [], outputIds: [] });
        const it = (db1.inbox || []).find((x) => x.title === d.title);
        const r = await window.pv.inboxPromote(it.id);
        const rid = ((r.db.rounds || []).find((x) => x.line_id === r.lineId) || {}).id;
        out[d.key] = { id: r.lineId, roundId: rid };
      }
      await window.pv.roundUpdate(out.L1.roundId, { paramsText: '--ar 16:9 · steps 30' });
      return JSON.stringify(out);
    })()`));
    const { L1, L2, L3 } = made;
    check('MADE_THREE_LINES', !!(L1.id && L2.id && L3.id && L1.roundId && !(L1.id === L2.id || L2.id === L3.id)), { L1: L1.id, L2: L2.id, L3: L3.id });

    // 把 L3 的更新时间改成 40 天前（直接改它的 pack.json，再让 store 重新读盘）→ 用来测「近 7 天 / 近 30 天」筛选
    const paths = store.getPaths();
    const l3Pack = path.join(paths.packs, L3.id, 'pack.json');
    const oldTs = Date.now() - 40 * 86400000;
    const pdoc = JSON.parse(fs.readFileSync(l3Pack, 'utf8'));
    pdoc.updated_at = oldTs;
    fs.writeFileSync(l3Pack, JSON.stringify(pdoc), 'utf8');
    store.init();
    await sleep(400);
    await reload();
    const afterSeed = await cardIds();
    check('LIST_HAS_ALL_LINES', afterSeed.length === baseCards + 3 && afterSeed.includes(L1.id) && afterSeed.includes(L2.id) && afterSeed.includes(L3.id), { before: baseCards, after: afterSeed.length });

    /* ================= A. 模糊搜索 ================= */
    const fzUi = JSON.parse(await js(`JSON.stringify({ modes: Array.from(document.querySelectorAll('#modes button')).map(b => b.dataset.mode) })`));
    check('FZ_MODE_BUTTON_EXISTS', fzUi.modes.join(',') === 'kw,sem,fz', fzUi);

    await setSearch('不锈电水壶');
    const kwIds = await waitCards((ids) => !ids.includes(L1.id)); // 搜索有 120ms 防抖：轮询等列表真正变化
    check('KW_MODE_MISSES_SKIPPED_CHAR', !kwIds.includes(L1.id), { kwCount: kwIds.length });
    await js(`document.querySelector('#modes button[data-mode="fz"]').click()`);
    const fzIds = await waitCards((ids) => ids.includes(L1.id));
    const fzState = JSON.parse(await js(`JSON.stringify({ tip: document.getElementById('modeTip').textContent, ph: document.getElementById('search').placeholder, on: (document.querySelector('#modes button[data-mode="fz"]') || {}).className })`));
    check('FZ_MODE_FINDS_SKIPPED_CHAR', fzIds.includes(L1.id), { fzCount: fzIds.length, hasL1: fzIds.includes(L1.id) });
    check('FZ_MODE_TIP_AND_PLACEHOLDER', /模糊匹配/.test(fzState.tip) && /模糊搜/.test(fzState.ph) && /on/.test(fzState.on), fzState);
    // 模糊模式也要求每个词都命中：加一个不存在的词就不该有结果
    await setSearch('不锈电水壶 火星基地');
    const fzAnd = await waitCards((ids) => ids.length === 0);
    check('FZ_MODE_STILL_AND', fzAnd.length === 0, { n: fzAnd.length });
    await js(`document.querySelector('#modes button[data-mode="kw"]').click()`);
    await sleep(200);
    await setSearch('');
    const clearedAfterSearch = await waitCards((ids) => ids.length === baseCards + 3);
    check('SEARCH_CLEAR_RESTORES_ALL', clearedAfterSearch.length === baseCards + 3, { n: clearedAfterSearch.length });

    /* ================= B. 筛选：工具 / 比例 / 时间 ================= */
    const toolF = JSON.parse(await js(`(async () => {
      const sel = document.getElementById('fltTool');
      const opts = Array.from(sel.options).map(o => o.value);
      sel.value = 'liblib';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 350));
      return JSON.stringify({
        opts,
        ids: Array.from(document.querySelectorAll('#gallery .card')).map(c => c.dataset.id),
        chips: Array.from(document.querySelectorAll('#gallery .card .model-chip')).map(x => x.textContent.trim()),
        count: document.getElementById('countText').textContent,
        resetHidden: document.getElementById('fltReset').hidden,
        info: document.getElementById('fltInfo').textContent,
      });
    })()`));
    check('FILTER_TOOL_OPTIONS', toolF.opts.includes('liblib') && toolF.opts.includes('jimeng'), toolF.opts);
    check('FILTER_TOOL_WORKS', toolF.ids.includes(L2.id) && toolF.ids.includes(L3.id) && !toolF.ids.includes(L1.id) && toolF.chips.every((c) => c === 'LIBLIB') && toolF.count === toolF.ids.length + ' 条' && toolF.resetHidden === false && /筛选后剩/.test(toolF.info), toolF);

    const afterReset1 = JSON.parse(await js(`(async () => {
      document.getElementById('fltReset').click();
      await new Promise(r => setTimeout(r, 350));
      return JSON.stringify({ n: document.querySelectorAll('#gallery .card').length, info: document.getElementById('fltInfo').textContent, resetHidden: document.getElementById('fltReset').hidden, tool: document.getElementById('fltTool').value });
    })()`));
    check('FILTER_RESET_CLEARS_ALL', afterReset1.n === baseCards + 3 && afterReset1.info === '' && afterReset1.resetHidden === true && afterReset1.tool === '', afterReset1);

    const arF = JSON.parse(await js(`(async () => {
      const sel = document.getElementById('fltAr');
      const opts = Array.from(sel.options).map(o => o.value);
      sel.value = '16:9';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 350));
      return JSON.stringify({
        opts,
        ids: Array.from(document.querySelectorAll('#gallery .card')).map(c => c.dataset.id),
        count: document.getElementById('countText').textContent,
      });
    })()`));
    check('FILTER_AR_OPTIONS', arF.opts.includes('16:9') && arF.opts.includes('3:4'), arF.opts);
    check('FILTER_AR_WORKS', arF.ids.length === 1 && arF.ids[0] === L1.id && arF.count === '1 条', { ids: arF.ids, count: arF.count });
    await js(`document.getElementById('fltReset').click()`);
    await sleep(350);

    const timeF = JSON.parse(await js(`(async () => {
      const sel = document.getElementById('fltTime');
      const grab = async () => { await new Promise(r => setTimeout(r, 320)); return Array.from(document.querySelectorAll('#gallery .card')).map(c => c.dataset.id); };
      sel.value = '7'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      const ids7 = await grab();
      sel.value = '30'; sel.dispatchEvent(new Event('change', { bubbles: true }));
      const ids30 = await grab();
      document.getElementById('fltReset').click();
      await new Promise(r => setTimeout(r, 320));
      return JSON.stringify({ ids7, ids30, idsAll: Array.from(document.querySelectorAll('#gallery .card')).map(c => c.dataset.id) });
    })()`));
    check('FILTER_TIME_7_EXCLUDES_OLD', timeF.ids7.includes(L1.id) && timeF.ids7.includes(L2.id) && !timeF.ids7.includes(L3.id), { n7: timeF.ids7.length });
    check('FILTER_TIME_30_EXCLUDES_OLD', timeF.ids30.includes(L1.id) && !timeF.ids30.includes(L3.id), { n30: timeF.ids30.length });
    check('FILTER_TIME_RESET_RESTORES', timeF.idsAll.length === baseCards + 3 && timeF.idsAll.includes(L3.id), { n: timeF.idsAll.length });

    /* ================= C. 本周统计 ================= */
    const wkBefore = JSON.parse(await js(`JSON.stringify({ packs: Number(document.getElementById('weekPacks').textContent), rounds: Number(document.getElementById('weekRounds').textContent), assets: Number(document.getElementById('weekAssets').textContent), range: document.getElementById('weekRange').textContent })`));
    const L4 = JSON.parse(await js(`(async () => {
      const db1 = await window.pv.inboxAdd({ title: '周统计测试 便携榨汁机', pos: '便携榨汁机 白底 主图', neg: '水印', model: 'mj', folder: '筛选测试A', assetIds: [], outputIds: [] });
      const it = (db1.inbox || []).find((x) => x.title === '周统计测试 便携榨汁机');
      const r = await window.pv.inboxPromote(it.id);
      return JSON.stringify({ id: r.lineId });
    })()`));
    await reload();
    const wkAfter = JSON.parse(await js(`JSON.stringify({ packs: Number(document.getElementById('weekPacks').textContent), rounds: Number(document.getElementById('weekRounds').textContent), assets: Number(document.getElementById('weekAssets').textContent) })`));
    check('WEEK_STATS_EXIST', wkBefore.packs >= 3 && wkBefore.range.length > 0 && Number.isFinite(wkBefore.assets), wkBefore);
    check('WEEK_STATS_INCREMENT', wkAfter.packs === wkBefore.packs + 1 && wkAfter.rounds === wkBefore.rounds + 1, { before: wkBefore, after: wkAfter });

    /* ================= D. 快捷键 ================= */
    await clearToast();
    await press('?');
    await sleep(220);
    const hk1 = JSON.parse(await js(`JSON.stringify({ open: !document.getElementById('hotkeyMask').hidden, rows: document.querySelectorAll('#hkBody .hk-row').length, groups: document.querySelectorAll('#hkBody .hk-group').length, kbd: document.querySelectorAll('#hkBody kbd').length })`));
    await press('Escape');
    await sleep(220);
    const hk1Closed = await js(`document.getElementById('hotkeyMask').hidden`);
    check('HOTKEY_QUESTION_OPENS_SHEET', hk1.open && hk1.rows >= 12 && hk1.groups >= 4 && hk1.kbd >= 10, hk1);
    check('HOTKEY_ESCAPE_CLOSES_SHEET', hk1Closed === true);

    const hkBtn = JSON.parse(await js(`(async () => {
      document.getElementById('btnHotkeys').click();
      await new Promise(r => setTimeout(r, 200));
      const open = !document.getElementById('hotkeyMask').hidden;
      document.querySelector('#hotkeyMask .primary-btn').click();
      await new Promise(r => setTimeout(r, 150));
      return JSON.stringify({ open, closed: document.getElementById('hotkeyMask').hidden });
    })()`));
    check('HOTKEY_TITLEBAR_BUTTON_WORKS', hkBtn.open && hkBtn.closed, hkBtn);

    await press('/');
    await sleep(200);
    const slashFocus = await js(`document.activeElement ? document.activeElement.id : ''`);
    check('HOTKEY_SLASH_FOCUSES_SEARCH', slashFocus === 'search', slashFocus);
    await js(`document.activeElement.blur()`);

    await press('n');
    await sleep(300);
    const capOpen = await js(`!document.getElementById('captureMask').hidden`);
    // v0.8.5：Esc 是明确关闭动作，可直接关闭快速捕获（点空白仍只抖动 5 秒，见 test-v085 / test-v041）
    await press('Escape');
    await sleep(250);
    const capClosedByEsc = await js(`document.getElementById('captureMask').hidden`);
    // 再打开一次：点右上角 ✕ 正常关闭
    await press('n');
    await sleep(300);
    await js(`document.querySelector('#captureMask .modal-x').click()`);
    await sleep(250);
    const capClosed = await js(`document.getElementById('captureMask').hidden`);
    check('HOTKEY_N_OPENS_CAPTURE', capOpen === true && capClosedByEsc === true && capClosed === true, { capOpen, capClosedByEsc, capClosed });

    const views = [];
    for (const [k, want] of [['3', '草稿暂存'], ['1', '全部收集'], ['2', '最终定稿'], ['4', '回收站'], ['1', '全部收集']]) {
      await press(k);
      await sleep(260);
      views.push({ k, title: await js(`document.getElementById('titleText').textContent`), want });
    }
    check('HOTKEY_1_TO_4_SWITCH_VIEWS', views.every((x) => x.title === x.want), views);

    await press('m');
    await sleep(280);
    const mOn = await js(`document.getElementById('gallery').classList.contains('multi-on') && !document.getElementById('multiBar').hidden`);
    await press('m');
    await sleep(280);
    const mOff = await js(`!document.getElementById('gallery').classList.contains('multi-on') && document.getElementById('multiBar').hidden`);
    check('HOTKEY_M_TOGGLES_MULTI', mOn === true && mOff === true, { mOn, mOff });

    // F：把当前选中那条（L4：周统计测试 便携榨汁机）的最新一轮设为定稿
    await js(`(() => { const c = document.querySelector('#gallery .card[data-id="${L4.id}"]'); if (c) c.click(); return true; })()`);
    await sleep(350);
    const selBefore = await js(`(document.querySelector('#gallery .card.selected') || {}).dataset ? document.querySelector('#gallery .card.selected').dataset.id : ''`);
    await clearToast();
    await press('f');
    let fDone = false;
    for (let i = 0; i < 20; i++) {
      await sleep(180);
      const d = store.publicDB();
      if ((d.rounds || []).some((r) => r.line_id === L4.id && r.status === 'final')) { fDone = true; break; }
    }
    const fToast = await waitToast(/设为最终定稿|已是最终定稿/);
    await clearToast();
    await press('f');
    const fToast2 = await waitToast(/已是最终定稿/);
    check('HOTKEY_F_SETS_FINAL', selBefore === L4.id && fDone && /设为最终定稿/.test(fToast) && /已是最终定稿/.test(fToast2), { selBefore, fDone, fToast: fToast.slice(0, 40), fToast2: fToast2.slice(0, 40) });

    /* ================= E. 多选批量操作 ================= */
    // 进文件夹「筛选测试B」（L2、L3 两条）
    await js(`(() => { const f = document.querySelector('#folders .folder-item[data-folder="筛选测试B"]'); if (f) f.click(); return true; })()`);
    await sleep(400);
    const inFolder = await cardIds();
    await js(`document.getElementById('btnMulti').click()`);
    await sleep(300);
    await js(`document.getElementById('multiAll').click()`);
    await sleep(200);
    const multiReady = JSON.parse(await js(`JSON.stringify({
      count: document.getElementById('multiCount').textContent,
      picked: document.querySelectorAll('#gallery .card.picked').length,
      dis: ['multiTagBtn','multiFolderBtn','multiFinalBtn','multiCopyBtn'].map(id => document.getElementById(id).disabled),
    })`));
    check('BATCH_BUTTONS_READY', inFolder.length === 2 && multiReady.picked === 2 && multiReady.count === '已选 2 条' && multiReady.dis.every((d) => d === false), { inFolder, multiReady });

    // E1. 批量打标签
    await clearToast();
    const tagRes = JSON.parse(await js(`(async () => {
      document.getElementById('multiTagBtn').click();
      await new Promise(r => setTimeout(r, 250));
      const opened = !document.getElementById('dlgMask').hidden;
      const inp = document.getElementById('dlgInput');
      inp.value = '批量甲 批量乙';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('dlgOk').click();
      const t0 = Date.now();
      while (Date.now() - t0 < 4000) {
        if (document.getElementById('dlgMask').hidden) break;
        await new Promise(r => setTimeout(r, 80));
      }
      await new Promise(r => setTimeout(r, 200));
      const db = await window.pv.getDB();
      const pick = (id) => (db.lines.find(l => l.id === id) || {}).tags || [];
      return JSON.stringify({ opened, closed: document.getElementById('dlgMask').hidden, t2: pick(${JSON.stringify(L2.id)}), t3: pick(${JSON.stringify(L3.id)}) });
    })()`));
    await sleep(150);
    const tagToast = await waitToast(/加上标签/);
    if (!tagRes.closed) { // 若弹窗还开着（比如校验报错）打印错误便于排查
      tagRes.dlgErr = await js(`document.getElementById('dlgErr').textContent`);
    }
    check('BATCH_TAG_APPENDS', tagRes.opened && tagRes.closed && tagRes.t2.includes('批量甲') && tagRes.t2.includes('批量乙') && tagRes.t2.includes('咖啡') && tagRes.t3.includes('批量甲') && tagRes.t3.includes('批量乙') && tagRes.t3.includes('面包机') && /已给 2 条素材包加上标签/.test(tagToast), { t2: tagRes.t2, t3: tagRes.t3, tagToast: tagToast.slice(0, 40), err: tagRes.dlgErr });

    // E2. 批量移文件夹
    await clearToast();
    const foldRes = JSON.parse(await js(`(async () => {
      document.getElementById('multiFolderBtn').click();
      await new Promise(r => setTimeout(r, 250));
      const opened = !document.getElementById('dlgMask').hidden;
      const inp = document.getElementById('dlgInput');
      inp.value = '批量文件夹';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('dlgOk').click();
      const t0 = Date.now();
      while (Date.now() - t0 < 4000) {
        if (document.getElementById('dlgMask').hidden) break;
        await new Promise(r => setTimeout(r, 80));
      }
      await new Promise(r => setTimeout(r, 250));
      const db = await window.pv.getDB();
      const f = (id) => (db.lines.find(l => l.id === id) || {}).folder || '';
      return JSON.stringify({
        opened, closed: document.getElementById('dlgMask').hidden, f2: f(${JSON.stringify(L2.id)}), f3: f(${JSON.stringify(L3.id)}),
        folders: db.folders || [],
        sidebarHas: !!document.querySelector('#folders .folder-item[data-folder="批量文件夹"]'),
        count: document.getElementById('multiCount').textContent,
        dis: ['multiTagBtn','multiFolderBtn','multiFinalBtn','multiCopyBtn','multiDelBtn'].map(id => document.getElementById(id).disabled),
      });
    })()`));
    await sleep(150);
    const foldToast = await waitToast(/移到「批量文件夹」/);
    if (!foldRes.closed) foldRes.dlgErr = await js(`document.getElementById('dlgErr').textContent`);
    check('BATCH_FOLDER_MOVES', foldRes.opened && foldRes.closed && foldRes.f2 === '批量文件夹' && foldRes.f3 === '批量文件夹' && foldRes.sidebarHas && foldToast.indexOf('已把 2 条素材包移到「批量文件夹」') >= 0, { f2: foldRes.f2, f3: foldRes.f3, sidebarHas: foldRes.sidebarHas, toast: foldToast.slice(0, 50), err: foldRes.dlgErr });
    check('BATCH_FOLDER_CLEARS_SELECTION', foldRes.count === '已选 0 条' && foldRes.dis.every((d) => d === true), { count: foldRes.count, dis: foldRes.dis });

    // 进新文件夹「批量文件夹」→ 两条 → 多选 → 全选
    await js(`(() => { const f = document.querySelector('#folders .folder-item[data-folder="批量文件夹"]'); if (f) f.click(); return true; })()`);
    await sleep(400);
    const inNew = await cardIds();
    await js(`document.getElementById('btnMulti').click()`);
    await sleep(300);
    await js(`document.getElementById('multiAll').click()`);
    await sleep(200);

    // E3. 批量设定稿
    await clearToast();
    await js(`document.getElementById('multiFinalBtn').click()`);
    let bfDone = false;
    for (let i = 0; i < 25; i++) {
      await sleep(200);
      const d = store.publicDB();
      const ok2 = (d.rounds || []).some((r) => r.line_id === L2.id && r.status === 'final');
      const ok3 = (d.rounds || []).some((r) => r.line_id === L3.id && r.status === 'final');
      if (ok2 && ok3) { bfDone = true; break; }
    }
    await sleep(300);
    const bfToast = await waitToast(/设为最终定稿/);
    const bfUi = JSON.parse(await js(`JSON.stringify({ btns: Array.from(document.querySelectorAll('#gallery .card .final-btn')).map(b => b.textContent.trim()) })`));
    check('BATCH_FINAL_SETS_LATEST', inNew.length === 2 && bfDone && bfToast.indexOf('已把 2 条素材包的最新一轮设为最终定稿') >= 0 && bfUi.btns.every((t) => t === '已最终定稿'), { inNew, bfDone, toast: bfToast.slice(0, 60), btns: bfUi.btns });

    // E4. 批量复制提示词
    clipboard.writeText('');
    await clearToast();
    await js(`document.getElementById('multiCopyBtn').click()`);
    const cpToast = await waitToast(/已复制 2 条素材包的正向提示词/);
    const clipTxt = await clipboard.readText();
    check('BATCH_COPY_PROMPTS', /已复制 2 条素材包的正向提示词/.test(cpToast) && clipTxt.indexOf('【比例测试 意式咖啡机】R1') >= 0 && clipTxt.indexOf('【比例测试 复古面包机】R1') >= 0 && clipTxt.indexOf('意式咖啡机 吧台 晨光 不锈钢机身') >= 0 && clipTxt.indexOf('复古烤面包机 桌面 暖光 吐司') >= 0, { toast: cpToast.slice(0, 40), len: clipTxt.length });

    await js(`document.getElementById('multiDone').click()`);
    await sleep(300);
    const multiOffAfter = await js(`!document.getElementById('gallery').classList.contains('multi-on') && document.getElementById('multiBar').hidden`);
    check('BATCH_EXIT_MULTI', multiOffAfter === true);

    /* ================= F. 卡片「⋯」菜单 ================= */
    await js(`document.querySelector('#nav .nav-item[data-view="all"]').click()`);
    await sleep(400);
    const menuOpen = JSON.parse(await js(`(async () => {
      const card = document.querySelector('#gallery .card');
      window.__pvTestCardId = card.dataset.id;
      const more = card.querySelector('.more-btn');
      const opsBtns = Array.from(card.querySelectorAll('.cover-ops > button'));
      more.click();
      await new Promise(r => setTimeout(r, 250));
      const menu = document.getElementById('cardMenu');
      return JSON.stringify({
        cardId: card.dataset.id,
        visible: !menu.hidden,
        items: Array.from(menu.querySelectorAll('.cm-item')).map(b => b.dataset.menu),
        head: (menu.querySelector('.cm-head') || {}).textContent || '',
        title: card.querySelector('.card-title').textContent,
        expanded: more.getAttribute('aria-expanded'),
        moreOn: more.classList.contains('on'),
        editDisplay: getComputedStyle(card.querySelector('.edit-btn')).display,
        starDisplay: getComputedStyle(card.querySelector('.star-btn')).display,
        delDisplay: getComputedStyle(card.querySelector('.del-btn')).display,
        visOps: opsBtns.filter(b => getComputedStyle(b).display !== 'none').map(b => b.textContent.trim()),
        totalOps: opsBtns.length,
        rectInView: (() => { const r = menu.getBoundingClientRect(); return r.width > 150 && r.height > 100 && r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight; })(),
      });
    })()`));
    check('CARD_MENU_OPENS_WITH_FIVE_ITEMS', menuOpen.visible && menuOpen.items.join(',') === 'edit,star,copy-prompt,copy-pack,del' && menuOpen.head === menuOpen.title && menuOpen.expanded === 'true' && menuOpen.moreOn && menuOpen.rectInView, menuOpen);
    check('CARD_SECONDARY_BUTTONS_HIDDEN_IN_DOM', menuOpen.editDisplay === 'none' && menuOpen.starDisplay === 'none' && menuOpen.delDisplay === 'none' && menuOpen.visOps.length === 1 && menuOpen.visOps[0] === '⋯' && menuOpen.totalOps === 5, { editDisplay: menuOpen.editDisplay, visOps: menuOpen.visOps, totalOps: menuOpen.totalOps });

    // 点菜单「收藏」→ 生效、菜单收起
    const beforeStar = (store.publicDB().lines.find((l) => l.id === menuOpen.cardId) || {}).starred;
    await clearToast();
    await js(`document.querySelector('#cardMenu [data-menu="star"]').click()`);
    await sleep(600);
    const afterStar = (store.publicDB().lines.find((l) => l.id === menuOpen.cardId) || {}).starred;
    const starToast = await waitToast(/收藏/);
    const menuClosed1 = await js(`document.getElementById('cardMenu').hidden`);
    check('CARD_MENU_STAR_WORKS', afterStar === !beforeStar && menuClosed1 === true && /已收藏|已取消收藏/.test(starToast), { beforeStar, afterStar, toast: starToast });

    // 再开 → Esc 关闭
    const escClose = JSON.parse(await js(`(async () => {
      const card = document.querySelector('#gallery .card[data-id="' + window.__pvTestCardId + '"]') || document.querySelector('#gallery .card');
      card.querySelector('.more-btn').click();
      await new Promise(r => setTimeout(r, 200));
      const opened = !document.getElementById('cardMenu').hidden;
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await new Promise(r => setTimeout(r, 200));
      const card2 = document.querySelector('#gallery .card[data-id="' + window.__pvTestCardId + '"]') || document.querySelector('#gallery .card');
      return JSON.stringify({ opened, closed: document.getElementById('cardMenu').hidden, expanded: (card2.querySelector('.more-btn') || {}).getAttribute ? card2.querySelector('.more-btn').getAttribute('aria-expanded') : '' });
    })()`));
    check('CARD_MENU_ESCAPE_CLOSES', escClose.opened && escClose.closed && escClose.expanded === 'false', escClose);

    // 再开 → 点「编辑」→ 打开编辑弹窗
    const editOpen = JSON.parse(await js(`(async () => {
      const card = document.querySelector('#gallery .card[data-id="' + window.__pvTestCardId + '"]') || document.querySelector('#gallery .card');
      card.querySelector('.more-btn').click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#cardMenu [data-menu="edit"]').click();
      await new Promise(r => setTimeout(r, 450));
      return JSON.stringify({ menuHidden: document.getElementById('cardMenu').hidden, editOpen: !document.getElementById('editMask').hidden });
    })()`));
    await press('Escape');
    await sleep(350);
    const editClosed = await js(`document.getElementById('editMask').hidden`);
    check('CARD_MENU_EDIT_OPENS_EDITOR', editOpen.menuHidden && editOpen.editOpen && editClosed === true, { editOpen, editClosed });

    /* ================= G. 详情「相似素材包」 ================= */
    await js(`(() => { const c = document.querySelector('#gallery .card[data-id="${L2.id}"]'); if (c) c.click(); return true; })()`);
    await sleep(450);
    const simBlock = JSON.parse(await js(`JSON.stringify({
      selected: (document.querySelector('#gallery .card.selected') || { dataset: {} }).dataset.id || '',
      hasBlock: !!document.querySelector('#detail #similarBlock'),
      items: Array.from(document.querySelectorAll('#detail #similarBlock .sim-item')).map(b => b.dataset.id),
      pcts: Array.from(document.querySelectorAll('#detail #similarBlock .sim-pct')).map(b => b.textContent.trim()),
    })`));
    await js(`(() => { const b = document.querySelector('#detail #similarBlock .sim-item[data-id="${L3.id}"]'); if (b) b.click(); return true; })()`);
    await sleep(450);
    const simJump = JSON.parse(await js(`JSON.stringify({
      selected: (document.querySelector('#gallery .card.selected') || { dataset: {} }).dataset.id || '',
      title: (document.querySelector('#detail .d-head h2') || {}).textContent || '',
    })`));
    check('SIMILAR_BLOCK_LISTS_SHARED_TAG_LINE', simBlock.selected === L2.id && simBlock.hasBlock && simBlock.items.includes(L3.id) && simBlock.items.length <= 5 && simBlock.pcts.every((p) => /%$/.test(p)), simBlock);
    check('SIMILAR_CLICK_JUMPS_TO_LINE', simJump.selected === L3.id && simJump.title === '比例测试 复古面包机', simJump);

    /* ================= H. 无控制台报错 ================= */
    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
  } catch (e) {
    failed++;
    console.log('FAIL EXCEPTION', String((e && e.stack) || e));
  }
  console.log(`RESULT passed=${passed} failed=${failed}`);
  app.exit(failed ? 1 : 0);
});
