/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.7.1：文字补充多文本框（＋ 添加补充 / ✕ 删除 / 空行拼存）+ 补充文件「⤓ 全部下载」
   A. 静态：版本号同步、按钮 / 容器 id、preload 与主进程通道、手册更新
   B. 数据层：多段 extraText 存取、草稿转正保留多段、saveExtrasInto 批量复制（重名自动 (2)、不覆盖已有文件、丢失项报 missing）
   C. 编辑弹窗：旧数据按空行拆回 2 个文本框 → 点「＋ 添加补充」加到 3 个 → 填内容 → 删中间一个 → 存为新轮次
      extraText 用空行拼好 → 详情按段分开显示 2 段 → 重新打开弹窗仍是 2 个框 → 不改直接存新轮次提示「内容没变」
      → 删掉第 2 个框「仅保存本轮修改」→ extraText 只剩 1 段 → 详情 1 段
   D. 补充文件「全部下载」：有文件点 → 自检模式不弹文件夹选择框（编辑弹窗）；没文件点 → 提示先加文件（快速捕获）
   E. 快速捕获弹窗：点「＋ 添加补充」加第 2 个框 → 两段一起存入草稿 → 编辑暂存回显 2 个框 → 删掉第 2 个框 → 回显 1 个框 */
const { readAppSource } = require('./source-bundles');
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v071-ud');
const SRC_DIR = tempDir('test-v071-src');
const OUT_DIR = tempDir('test-v071-out');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SRC_DIR); rm(OUT_DIR);
fs.mkdirSync(SRC_DIR, { recursive: true });
fs.mkdirSync(OUT_DIR, { recursive: true });
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 300000);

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
    const srcMain = fs.readFileSync(path.join(ROOT, 'src', 'main.js'), 'utf8');
    const srcPre = fs.readFileSync(path.join(ROOT, 'src', 'preload.js'), 'utf8');
    const manual = fs.readFileSync(path.join(ROOT, 'docs', 'PromptVault-操作手册.html'), 'utf8');

    check('VERSION_SYNCED',
      PKG.version >= '0.7.1' && srcApp.includes("const APP_VERSION = '" + PKG.version + "'")
      && srcApp.includes("'" + PKG.version + "': [") && srcHtml.includes('提示词库 v' + PKG.version)
      && srcHtml.includes('<span id="aboutVer">v' + PKG.version + '</span>'),
      { pkg: PKG.version });

    check('STATIC_UI_WIRING',
      srcHtml.includes('id="edExtraTextAdd"') && srcHtml.includes('id="capExtraTextAdd"')
      && srcHtml.includes('id="edExtraTextList"') && srcHtml.includes('id="capExtraTextList"')
      && srcHtml.includes('id="edExtraAll"') && srcHtml.includes('id="capExtraAll"')
      && srcHtml.includes('data-extra-text="ed"') && srcHtml.includes('data-extra-text="cap"')
      && srcHtml.includes('data-extra-all="ed"') && srcHtml.includes('data-extra-all="cap"')
      && srcHtml.includes('＋ 添加补充') && srcHtml.includes('⤓ 全部下载')
      && srcApp.includes('function extraTextJoin') && srcApp.includes('function extraTextSplit')
      && srcApp.includes('function extraTextBoxAdd') && srcApp.includes('function extraTextBoxDel')
      && srcApp.includes('function renderExtraTextBoxes') && srcApp.includes('function saveAllExtra')
      && srcPre.includes('extraSaveAll:') && srcMain.includes("'extra:saveAll'") && srcMain.includes('function saveExtrasInto'),
      { ok: true });

    check('STATIC_CSS_MULTI_TEXT',
      srcCss.includes('.extra-text-list') && srcCss.includes('.extra-text-item') && srcCss.includes('.extra-text-del')
      && srcCss.includes('.extra-text-add') && srcCss.includes('.extra-all-dl') && srcCss.includes('.d-extra-p'),
      { ok: true });

    check('MANUAL_UPDATED',
      manual.includes('操作手册 v' + PKG.version) && manual.includes('＋ 添加补充') && manual.includes('全部下载')
      && manual.includes('2048 MB') && manual.includes('不限数量'),
      { bytes: Buffer.byteLength(manual) });

    // ---------- 等主窗口就绪 ----------
    await sleep(1800);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(500);
    try { mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 }); } catch (_) {}
    await sleep(900);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    async function waitFor(expr, timeout = 7000) {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        try { const v = await js(expr); if (v) return v; } catch (_) {}
        await sleep(120);
      }
      return false;
    }
    const clearToast = () => js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; })()`);
    const store = require('../src/store.js');

    // ---------- B. 数据层 ----------
    const db = store.publicDB();
    const line0 = db.lines.find((l) => l.folder !== '团队同步' && db.rounds.some((r) => r.line_id === l.id));
    const rounds0 = db.rounds.filter((r) => r.line_id === line0.id).sort((a, b) => a.n - b.n);
    const round0 = rounds0[rounds0.length - 1];

    // 1) 多段 extraText 原样存进轮次
    store.updateRound(round0.id, { extraText: '第一段\n\n第二段' });
    const r1 = store.getRound(round0.id);
    check('ROUND_MULTI_EXTRA_SAVED', !!r1 && r1.extraText === '第一段\n\n第二段', { extra: r1 && r1.extraText });

    // 2) 草稿暂存（多段）转素材包 → 首轮保留多段
    store.addInbox({ title: '多段补充转正测试', pos: '一条测试正向提示词', extraText: '甲段\n\n乙段' });
    const ib = store.publicDB().inbox.find((x) => x.title === '多段补充转正测试');
    const prom = ib ? store.promoteInbox(ib.id) : null;
    const pr = prom && prom.lineId ? store.lineRounds(prom.lineId)[0] : null;
    check('PROMOTE_KEEPS_MULTI_EXTRA', !!pr && pr.extraText === '甲段\n\n乙段', pr && pr.extraText);

    // 3) 补充文件批量落盘：saveExtrasInto（重名不覆盖：已有同名文件 → 新文件自动 (2)；丢失项报 missing）
    const fA = path.join(SRC_DIR, '全部下载-A.md'); const fB = path.join(SRC_DIR, '全部下载-B.md');
    fs.writeFileSync(fA, '# A 内容'); fs.writeFileSync(fB, 'B 内容');
    const imp = store.importExtraFiles([fA, fB], { existing: [], limit: 50 });
    check('IMPORT_FOR_SAVE_ALL', imp.files.length === 2 && imp.skipped.length === 0, { n: imp.files.length });
    fs.writeFileSync(path.join(OUT_DIR, '全部下载-A.md'), 'OLD-已经存在的文件'); // 预先占名
    const up = mainMod.uniqueSavePath(OUT_DIR, '全部下载-A.md');
    const bulk = mainMod.saveExtrasInto(OUT_DIR, imp.files.map((f) => ({ id: f.id, name: f.name })));
    const outNames = fs.readdirSync(OUT_DIR).sort();
    check('SAVE_EXTRAS_INTO_COPIES',
      bulk.saved.length === 2 && bulk.missing.length === 0 && bulk.failed.length === 0
      && path.basename(up) === '全部下载-A (2).md'
      && outNames.includes('全部下载-A.md') && outNames.includes('全部下载-A (2).md') && outNames.includes('全部下载-B.md')
      && fs.readFileSync(path.join(OUT_DIR, '全部下载-A.md'), 'utf8') === 'OLD-已经存在的文件'
      && fs.readFileSync(path.join(OUT_DIR, '全部下载-A (2).md'), 'utf8') === '# A 内容'
      && fs.readFileSync(path.join(OUT_DIR, '全部下载-B.md'), 'utf8') === 'B 内容',
      { saved: bulk.saved, names: outNames });
    const bulkMiss = mainMod.saveExtrasInto(OUT_DIR, [{ id: 'ex_不存在', name: '丢了的.bin' }]);
    check('SAVE_EXTRAS_INTO_MISSING', bulkMiss.saved.length === 0 && bulkMiss.missing.length === 1 && bulkMiss.missing[0] === '丢了的.bin', bulkMiss);

    // 刚导入、还没保存进轮次 / 草稿的补充文件也能直接下载（pendingExtras 兜底）
    const pendDir = tempDir('test-v071-pending'); rm(pendDir); fs.mkdirSync(pendDir, { recursive: true });
    const fC = path.join(SRC_DIR, '刚导入未保存.md'); fs.writeFileSync(fC, '刚选完还没存');
    const impP = store.importExtraFiles([fC], { existing: [], limit: 5 });
    const bulkP = mainMod.saveExtrasInto(pendDir, impP.files.map((f) => ({ id: f.id, name: f.name })));
    check('PENDING_EXTRA_CAN_SAVE_BEFORE_ROUND_SAVED',
      bulkP.saved.length === 1 && bulkP.saved[0] === '刚导入未保存.md' && bulkP.missing.length === 0
      && fs.readFileSync(path.join(pendDir, '刚导入未保存.md'), 'utf8') === '刚选完还没存',
      bulkP);

    // 把 2 个补充文件挂到 round0 上，供界面里点「全部下载」
    store.updateRound(round0.id, { extraFiles: imp.files });

    // ---------- C. 界面：编辑弹窗 ----------
    await js('location.reload()');
    await sleep(1200);
    const ready2 = await waitFor(`!!document.querySelector('#gallery .card') && document.getElementById('app').classList.contains('enter')`, 12000);
    check('MAIN_RELOADED', !!ready2, {});

    await js(`document.querySelector('#gallery .card[data-id="${line0.id}"]').click()`);
    await sleep(500);
    await js(`document.querySelector('#detail .edit-open-btn').click()`);
    const edOpen = await waitFor(`!document.getElementById('editMask').hidden && document.querySelectorAll('#edExtraTextList textarea').length > 0`, 6000);
    await sleep(300);

    const ed0 = JSON.parse(await js(`JSON.stringify((() => {
      const tas = Array.from(document.querySelectorAll('#edExtraTextList textarea'));
      const btn = document.getElementById('edExtraTextAdd');
      const all = document.getElementById('edExtraAll');
      const pool = document.getElementById('edExtraPool');
      return {
        open: !document.getElementById('editMask').hidden,
        n: tas.length, vals: tas.map((t) => t.value),
        firstId: tas[0] ? tas[0].id : '',
        items: document.querySelectorAll('#edExtraTextList .extra-text-item').length,
        bars: Array.from(document.querySelectorAll('#edExtraTextList .extra-text-bar span')).map((x) => x.textContent.trim()),
        dels: document.querySelectorAll('#edExtraTextList .extra-text-del').length,
        btnText: btn ? btn.textContent.trim() : '', btnVisible: !!(btn && btn.getBoundingClientRect().width > 20),
        allText: all ? all.textContent.trim() : '', allVisible: !!(all && all.getBoundingClientRect().width > 20),
        filled: pool ? pool.querySelectorAll('.extra-slot.filled').length : -1,
      };
    })())`));
    check('EDIT_SPLITS_OLD_MULTI_TEXT', edOpen && ed0.open && ed0.n === 2 && ed0.vals[0] === '第一段' && ed0.vals[1] === '第二段'
      && ed0.firstId === 'edMExtraText' && ed0.items === 1 && ed0.bars.length === 1 && ed0.bars[0] === '补充 2' && ed0.dels === 1,
      { n: ed0.n, vals: ed0.vals, bars: ed0.bars });
    check('EDIT_BUTTONS', ed0.btnText === '＋ 添加补充' && ed0.btnVisible && ed0.allText.indexOf('全部下载') >= 0 && ed0.allVisible,
      { btn: ed0.btnText, all: ed0.allText });

    // 再点两次「＋ 添加补充」→ 4 个框；填内容；再删掉第 3 个（idx 2）→ 剩 3 个
    await js(`document.getElementById('edExtraTextAdd').click()`);
    await sleep(200);
    await js(`document.getElementById('edExtraTextAdd').click()`);
    await sleep(200);
    const ed1 = JSON.parse(await js(`JSON.stringify((() => {
      const tas = Array.from(document.querySelectorAll('#edExtraTextList textarea'));
      const vals = ['镜头 1：俯拍台面，暖光从左侧照进来', '镜头 2：手部特写，抬起水壶盖', '镜头 3：成品摆盘，加一杯热茶', '客户原话：想要更暖一点、台面别太乱'];
      return { n: tas.length, items: document.querySelectorAll('#edExtraTextList .extra-text-item').length, vals };
    })())`));
    // 把 4 段写进 4 个框
    await js(`(() => {
      const vals = ${JSON.stringify(ed1.vals)};
      document.querySelectorAll('#edExtraTextList textarea').forEach((t, i) => { t.value = vals[i] || ''; t.dispatchEvent(new Event('input', { bubbles: true })); });
    })()`);
    check('EDIT_ADD_TO_4_BOXES', ed1.n === 4 && ed1.items === 3, { n: ed1.n, items: ed1.items });

    // 删掉第 3 个框（补充 3 · idx 2）→ 剩 3 个框，内容是 1、2、4
    await js(`document.querySelector('#edExtraTextList .extra-text-del[data-idx="2"]').click()`);
    await sleep(250);
    const ed2 = JSON.parse(await js(`JSON.stringify((() => {
      const tas = Array.from(document.querySelectorAll('#edExtraTextList textarea'));
      return { n: tas.length, vals: tas.map((t) => t.value), bars: Array.from(document.querySelectorAll('#edExtraTextList .extra-text-bar span')).map((x) => x.textContent.trim()) };
    })())`));
    check('EDIT_DELETE_ONE_BOX', ed2.n === 3 && ed2.vals[0].indexOf('镜头 1') === 0 && ed2.vals[1].indexOf('镜头 2') === 0 && ed2.vals[2].indexOf('客户原话') === 0
      && ed2.bars.join(',') === '补充 2,补充 3',
      { n: ed2.n, bars: ed2.bars });
    try {
      await js(`document.getElementById('edExtra').scrollIntoView({ block: 'center' })`);
      await sleep(350);
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.7.1-01-edit-multi-text.png'), img.toPNG());
      console.log('shot', 'v0.7.1-01-edit-multi-text.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }

    // 点「⤓ 全部下载」（有 2 个补充文件）→ 自检模式不弹文件夹选择框
    await clearToast();
    await js(`document.getElementById('edExtraAll').click()`);
    const tAll = await waitFor(`/自检模式不弹文件夹选择框/.test(document.getElementById('toast').textContent)`, 4000);
    check('EDIT_SAVE_ALL_SELFTEST', !!tAll && ed0.filled === 2, { toast: await js(`document.getElementById('toast').textContent`), filled: ed0.filled });

    // 存为新轮次 → extraText = 3 段空行拼接
    await clearToast();
    await js(`document.getElementById('edSaveNew').click()`);
    const tNew = await waitFor(`/已存为 R\\d+/.test(document.getElementById('toast').textContent)`, 8000);
    await sleep(500);
    const db2 = store.publicDB();
    const rounds2 = db2.rounds.filter((r) => r.line_id === line0.id).sort((a, b) => a.n - b.n);
    const nr = rounds2[rounds2.length - 1];
    const expNew = '镜头 1：俯拍台面，暖光从左侧照进来\n\n镜头 2：手部特写，抬起水壶盖\n\n客户原话：想要更暖一点、台面别太乱';
    check('SAVE_NEW_ROUND_JOINS_BLANK_LINE', !!tNew && rounds2.length === rounds0.length + 1 && nr.extraText === expNew,
      { toast: await js(`document.getElementById('toast').textContent`), extra: nr && nr.extraText });

    // 详情只读补充区：按段分开显示 3 段
    const det1 = JSON.parse(await js(`JSON.stringify((() => {
      const ps = Array.from(document.querySelectorAll('#detail .d-extra .d-extra-p')).map((x) => x.textContent.trim());
      return { n: ps.length, ps };
    })())`));
    check('DETAIL_PARAGRAPHS', det1.n === 3 && det1.ps[0].indexOf('镜头 1') === 0 && det1.ps[1].indexOf('镜头 2') === 0 && det1.ps[2].indexOf('客户原话') === 0,
      { n: det1.n, first: (det1.ps[0] || '').slice(0, 10) });

    // 弹窗已自动载入新轮次：3 个框回显；不改任何内容直接点「存为新轮次」→ 提示「内容没变」（空行拆分后比较不误报改动）
    const ed3 = JSON.parse(await js(`JSON.stringify(Array.from(document.querySelectorAll('#edExtraTextList textarea')).map((t) => t.value))`));
    await clearToast();
    await js(`document.getElementById('edSaveNew').click()`);
    const tSame = await waitFor(`/内容没变/.test(document.getElementById('toast').textContent)`, 4000);
    check('REOPEN_KEEPS_BOXES_AND_NO_DIRTY', ed3.length === 3 && ed3[2].indexOf('客户原话') === 0 && !!tSame,
      { n: ed3.length, toast: await js(`document.getElementById('toast').textContent`) });

    // 删掉第 3 个框（客户原话）→ 仅保存本轮修改 → extraText 只剩 2 段
    await js(`document.querySelector('#edExtraTextList .extra-text-del[data-idx="2"]').click()`);
    await sleep(200);
    await clearToast();
    await js(`document.getElementById('edSaveEdit').click()`);
    const tUpd = await waitFor(`/R\\d+ 已更新/.test(document.getElementById('toast').textContent)`, 8000);
    await sleep(400);
    const nr2 = store.getRound(nr.id);
    const det2 = JSON.parse(await js(`JSON.stringify(Array.from(document.querySelectorAll('#detail .d-extra .d-extra-p')).map((x) => x.textContent.trim()))`));
    check('SAVE_CURRENT_AFTER_DELETE', !!tUpd && nr2.extraText === '镜头 1：俯拍台面，暖光从左侧照进来\n\n镜头 2：手部特写，抬起水壶盖'
      && det2.length === 2 && det2[1].indexOf('镜头 2') === 0,
      { extra: nr2 && nr2.extraText, det: det2.length });

    await js(`document.querySelector('#editMask .modal-x').click()`);
    await sleep(300);

    // ---------- D/E. 快速捕获弹窗：多文本框 + 全部下载（没文件） ----------
    await js(`document.getElementById('btnCapture').click()`);
    await waitFor(`!document.getElementById('captureMask').hidden`, 4000);
    await sleep(350);
    const cap0 = JSON.parse(await js(`JSON.stringify((() => {
      const tas = Array.from(document.querySelectorAll('#capExtraTextList textarea'));
      const add = document.getElementById('capExtraTextAdd');
      const all = document.getElementById('capExtraAll');
      return { open: !document.getElementById('captureMask').hidden, n: tas.length, firstId: tas[0] ? tas[0].id : '',
        addText: add ? add.textContent.trim() : '', allText: all ? all.textContent.trim() : '' };
    })())`));
    check('CAPTURE_STARTS_WITH_ONE_BOX', cap0.open && cap0.n === 1 && cap0.firstId === 'capMExtraText'
      && cap0.addText === '＋ 添加补充' && cap0.allText.indexOf('全部下载') >= 0, cap0);

    // 没文件点「全部下载」→ 提示先加文件
    await clearToast();
    await js(`document.getElementById('capExtraAll').click()`);
    const tEmpty = await waitFor(`/还没有补充文件/.test(document.getElementById('toast').textContent)`, 4000);
    check('CAPTURE_SAVE_ALL_EMPTY_TIP', !!tEmpty, { toast: await js(`document.getElementById('toast').textContent`) });

    // 点「＋ 添加补充」→ 2 个文本框；填标题 / 正向 / 两段补充 → 存入草稿
    await js(`document.getElementById('capExtraTextAdd').click()`);
    await sleep(250);
    const cap1 = JSON.parse(await js(`JSON.stringify((() => {
      const tas = Array.from(document.querySelectorAll('#capExtraTextList textarea'));
      return { n: tas.length, items: document.querySelectorAll('#capExtraTextList .extra-text-item').length,
        secondId: tas[1] ? tas[1].id : '', del: document.querySelectorAll('#capExtraTextList .extra-text-del').length };
    })())`));
    await js(`(() => {
      document.getElementById('capTitle').value = '多文本框捕获';
      document.getElementById('capPos').value = '一条用于测试多文本框的正向提示词';
      document.getElementById('capNeg').value = '';
      const tas = Array.from(document.querySelectorAll('#capExtraTextList textarea'));
      tas[0].value = '第一段补充：拍摄脚本要点';
      tas[1].value = '第二段补充：客户反馈与后续想试的方向';
    })()`);
    try {
      await js(`document.getElementById('capExtra').scrollIntoView({ block: 'center' })`);
      await sleep(300);
      const img = await mw.webContents.capturePage();
      fs.writeFileSync(path.join(ROOT, 'preview', 'v0.7.1-02-capture-multi-text.png'), img.toPNG());
      console.log('shot', 'v0.7.1-02-capture-multi-text.png', JSON.stringify(img.getSize()));
    } catch (e) { console.log('shot-skip', (e && e.message) || e); }
    await clearToast();
    await js(`document.getElementById('capSave').click()`);
    const tCap = await waitFor(`/已存入草稿/.test(document.getElementById('toast').textContent)`, 6000);
    await sleep(400);
    const savedIb = store.publicDB().inbox.find((x) => x.title === '多文本框捕获');
    check('CAPTURE_ADD_BOX_AND_SAVE', cap1.n === 2 && cap1.items === 1 && cap1.del === 1 && cap1.secondId !== 'capMExtraText'
      && !!tCap && !!savedIb && savedIb.extraText === '第一段补充：拍摄脚本要点\n\n第二段补充：客户反馈与后续想试的方向',
      { capN: cap1.n, extra: savedIb && savedIb.extraText });

    // 草稿暂存里点「编辑」→ 回显 2 个文本框 → 删掉第 2 个框 → 回显 1 个
    await js(`(() => {
      const it = Array.from(document.querySelectorAll('#inboxList .inbox-item')).find((el) => (el.querySelector('b') || {}).textContent === '多文本框捕获');
      if (it) it.querySelector('[data-act="edit"]').click();
    })()`);
    const editOpen2 = await waitFor(`!document.getElementById('captureMask').hidden && document.getElementById('capTitle').value === '多文本框捕获'`, 5000);
    await sleep(300);
    const cap2 = JSON.parse(await js(`JSON.stringify((() => {
      const tas = Array.from(document.querySelectorAll('#capExtraTextList textarea'));
      return { open: !document.getElementById('captureMask').hidden, title: document.getElementById('capTitle').value, n: tas.length, vals: tas.map((t) => t.value),
        items: document.querySelectorAll('#capExtraTextList .extra-text-item').length };
    })())`));
    await js(`document.querySelector('#capExtraTextList .extra-text-del[data-idx="1"]').click()`);
    await sleep(200);
    const cap3 = JSON.parse(await js(`JSON.stringify(Array.from(document.querySelectorAll('#capExtraTextList textarea')).map((t) => t.value))`));
    check('CAPTURE_EDIT_PREFILLS_BOXES', !!editOpen2 && cap2.open && cap2.title === '多文本框捕获' && cap2.n === 2 && cap2.items === 1
      && cap2.vals[0].indexOf('第一段补充') === 0 && cap2.vals[1].indexOf('第二段补充') === 0,
      { n: cap2.n, vals: cap2.vals.map((v) => v.slice(0, 8)) });
    check('CAPTURE_EDIT_DELETE_BOX', cap3.length === 1 && cap3[0].indexOf('第一段补充') === 0, { n: cap3.length });
    await js(`document.querySelector('#captureMask .modal-x').click()`);
    await sleep(250);
  } catch (e) {
    console.log('FAIL EXCEPTION', (e && e.stack) || e);
    failed++;
  }
  console.log('SUMMARY', passed + '/' + (passed + failed));
  app.exit(failed ? 1 : 0);
});
