/* SPDX-License-Identifier: MIT · Copyright (c) 2026 jimmy-白石 */
/* 自检 v0.2.11（v0.7.0 已适配）：编辑弹窗「补充」模块 + 右侧详情新布局（预览按钮 / 只读补充 / 调用区上移）
   覆盖：右侧详情顺序（补充在参数下、调用区在补充下 / 版本操作上）/ 预览按钮（预览大图浮层+Esc、另存大图、打开位置、无图置灰）/
        弹窗补充模块顺序与 4 格空槽 / 选文件入库（复制进 files/、原处不动、重名自动加序号、>2048MB 跳过、不限量但满 4 格自动加第二行）/
        移除与更换 / 存为新轮次（补充随轮次保存、改动清单仍只比提示词/参数）/ 仅保存本轮修改（原地、diff 不变、各版本独立）/
        回滚带补充 / 详情只读补充与点文件名打开 / 取消弹窗清理无引用副本 / 复制整包不拼补充文字 */
const electron = require('electron');
const { app, clipboard } = electron;
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-extra');
const SRC_DIR = tempDir('extra-src');
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) { cleanDir(p); fs.rmdirSync(p); } else { fs.unlinkSync(p); }
    } catch (_) { /* 被占用的残留跳过 */ }
  }
}
cleanDir(TEST_UD);
cleanDir(SRC_DIR);
app.setPath('userData', TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 自检隔离：不让启动 8 秒后的自动收件去扫真实共享目录
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 200000);

// 造测试用源文件（原处文件）
fs.mkdirSync(path.join(SRC_DIR, 'sub'), { recursive: true });
const F = {
  pdf: path.join(SRC_DIR, 'spec-a.pdf'),
  txt: path.join(SRC_DIR, 'notes.txt'),
  txt2: path.join(SRC_DIR, 'sub', 'notes.txt'),
  big: path.join(SRC_DIR, 'big.bin'),
  md: path.join(SRC_DIR, 'script.md'),
  contract: path.join(SRC_DIR, '合同.pdf'),
  orphan: path.join(SRC_DIR, 'orphan.md'),
};
fs.writeFileSync(F.pdf, 'PDF-A-CONTENT');
fs.writeFileSync(F.txt, 'hello notes');
fs.writeFileSync(F.txt2, 'hello notes from sub');
// v0.7.0：单个补充文件上限放宽到 2048MB —— 用稀疏文件造一个 2049MB 的「超大文件」（不占实际磁盘）来验证跳过
fs.closeSync(fs.openSync(F.big, 'w'));
fs.truncateSync(F.big, 2049 * 1024 * 1024);
fs.writeFileSync(F.md, '# script');
fs.writeFileSync(F.contract, 'CONTRACT-CONTENT');
fs.writeFileSync(F.orphan, 'orphan content');

// 打桩系统对话框 / 资源管理器（必须在 require main.js 之前，main 里拿的是同一个对象）
const calls = { open: [], save: [], shellOpen: [], reveal: [] };
let nextOpen = [];
let nextSave = '';
electron.dialog.showOpenDialog = async (...args) => {
  calls.open.push(args[args.length - 1]);
  return { canceled: !nextOpen.length, filePaths: nextOpen.slice() };
};
electron.dialog.showSaveDialog = async (...args) => {
  calls.save.push(args[args.length - 1]);
  return nextSave ? { canceled: false, filePath: nextSave } : { canceled: true };
};
electron.shell.openPath = async (p) => { calls.shellOpen.push(p); return ''; };
electron.shell.showItemInFolder = (p) => { calls.reveal.push(p); };

const mainMod = require('../src/main.js');
const OUT = path.join(__dirname, '..', 'preview');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function shoot(win, name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name), img.toPNG());
  console.log('shot', name, JSON.stringify(img.getSize()));
}
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
const FILES_DIR = () => path.join(TEST_UD, 'files');
const listFilesDir = () => { try { return fs.readdirSync(FILES_DIR()).sort(); } catch (_) { return []; } };
const readDisk = () => require('./_disk').readDiskDB(TEST_UD);

app.whenReady().then(async () => {
  try {
    await sleep(1800);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(500);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const setVal = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);

    // ---------- 1. 右侧只读详情：新顺序 + 预览按钮 + 只读补充 ----------
    const base = await js(`(async () => {
      document.querySelector('#gallery .card[data-id="l_kettle"]').click();
      await new Promise(r => setTimeout(r, 150));
      const d = await window.pv.getDB();
      const line = d.lines.find(x => x.id === 'l_kettle');
      const rs = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
      const r = rs[rs.length - 1];
      const detail = document.getElementById('detail');
      const kids = Array.from(detail.children);
      const cls = (e) => e.id ? ('#' + e.id) : ('.' + Array.from(e.classList).join('.'));
      const acts = Array.from(document.querySelectorAll('#detail .d-prev-acts .copy-mini'));
      const extra = document.querySelector('#detail .d-extra');
      return {
        order: kids.map(cls),
        r2Id: r.id, r2Pos: r.pos, r2Neg: r.neg, r2Params: r.paramsText, r2Seed: r.seed,
        acts: acts.map(b => ({ act: b.dataset.act, text: b.textContent.trim(), disabled: b.disabled })),
        extraText: (extra.querySelector('.d-ro-body') || {}).textContent || '',
        extraEmptyCls: !!extra.querySelector('.d-ro-body.empty'),
        extraFilesEmpty: (extra.querySelector('.extra-empty') || {}).textContent || '',
        fileBtns: extra.querySelectorAll('.extra-file-btn').length,
        extraBeforeCallbar: extra.nextElementSibling === document.getElementById('callbarWrap'),
        callbarBeforeOps: !!document.getElementById('callbarWrap').nextElementSibling.matches('.d-ops-row'),
        roBlocks: Array.from(document.querySelectorAll('#detail .d-ro-body')).map(e => e.textContent),
        r1HasProduct: !!rs[0].slots.product, r1HasOutput: !!rs[0].slots.output
      };
    })()`);

    const expOrder = ['.d-head', '.d-prev', '.rounds.d-ver-tabs', '.d-block.d-ro', '.d-block.d-ro', '.d-block.d-ro',
      '.d-block.d-ro.d-extra', '#callbarWrap', '.rounds.d-ops-row', '.d-block.diff-block', '.vars', '.verdict', '.d-share'];
    // v0.4：详情最底部新增的「相似素材包」区块（#similarBlock）不参与旧的 13 模块顺序断言
    const orderNoSimilar = base.order.filter((x) => x !== '#similarBlock');
    check('DETAIL_ORDER_V0211', orderNoSimilar.length === 13 && orderNoSimilar.every((x, i) => x === expOrder[i]) &&
      base.extraBeforeCallbar && base.callbarBeforeOps, base.order);
    check('DETAIL_PREVIEW_ACTS', base.acts.length === 3 &&
      base.acts.map(a => a.act).join(',') === 'd-zoom,d-saveas,d-reveal' &&
      base.acts.every(a => !a.disabled && a.text.length > 0), base.acts);
    check('DETAIL_SUPPLEMENT_READONLY_EMPTY', base.roBlocks.length === 5 &&
      base.extraText === '这一轮没有文字补充' && base.extraEmptyCls &&
      base.extraFilesEmpty === '没有补充文件' && base.fileBtns === 0, { extraText: base.extraText, filesEmpty: base.extraFilesEmpty });

    // ---------- 2. 打开编辑弹窗：补充模块位置与 4 个空槽 ----------
    const openA = await js(`(async () => {
      document.querySelector('#detail .edit-open-btn').click();
      await new Promise(r => setTimeout(r, 250));
      const idx = (id) => Array.prototype.indexOf.call(document.querySelectorAll('#editMask *'), document.getElementById(id));
      return {
        modalOpen: !document.getElementById('editMask').hidden,
        slots: document.querySelectorAll('#edExtraPool .extra-slot').length,
        emptySlots: document.querySelectorAll('#edExtraPool .extra-slot.empty').length,
        filledSlots: document.querySelectorAll('#edExtraPool .extra-slot.filled').length,
        extraTextVal: document.getElementById('edMExtraText').value,
        order: idx('edDiff') < idx('edExtra') && idx('edExtra') < idx('edMExtraText') && idx('edMExtraText') < idx('edExtraPool') && idx('edExtraPool') < idx('edMNote') && idx('edMNote') < idx('edSaveEdit')
      };
    })()`);
    check('EDIT_MODAL_EXTRA_SECTION', openA.modalOpen && openA.slots === 4 && openA.emptySlots === 4 && openA.filledSlots === 0 &&
      openA.extraTextVal === '' && openA.order, openA);

    // ---------- 3. 填文字补充 + 选文件（重名加序号、>50MB 跳过）----------
    const EXTRA_TEXT = '拍摄脚本文档：先拍白底，再拍场景\n第二行  备注细节';
    await setVal('#edMExtraText', '  ' + EXTRA_TEXT + '  \n');
    nextOpen = [F.pdf, F.txt, F.txt2, F.big];
    const filesBefore = listFilesDir().length;
    await js(`document.querySelector('#edExtraPool .extra-slot.empty').click()`);
    await sleep(650);
    const afterPick = await js(`({
      names: Array.from(document.querySelectorAll('#edExtraPool .extra-slot.filled .extra-name')).map(e => e.textContent),
      badges: Array.from(document.querySelectorAll('#edExtraPool .extra-slot.filled .extra-badge')).map(e => e.textContent),
      filled: document.querySelectorAll('#edExtraPool .extra-slot.filled').length,
      empty: document.querySelectorAll('#edExtraPool .extra-slot.empty').length,
      toast: document.getElementById('toast').textContent,
      tip: document.getElementById('edExtraTip').textContent
    })`);
    const filesAfterPick = listFilesDir();
    const copiesOK = filesAfterPick.length === filesBefore + 3 &&
      filesAfterPick.some(f => fs.readFileSync(path.join(FILES_DIR(), f), 'utf8') === 'PDF-A-CONTENT') &&
      filesAfterPick.some(f => fs.readFileSync(path.join(FILES_DIR(), f), 'utf8') === 'hello notes') &&
      filesAfterPick.some(f => fs.readFileSync(path.join(FILES_DIR(), f), 'utf8') === 'hello notes from sub');
    check('EDIT_EXTRA_PICK_FILES', afterPick.names.join('|') === 'spec-a.pdf|notes.txt|notes (2).txt' &&
      afterPick.badges.join('|') === 'PDF|TXT|TXT' && afterPick.filled === 3 && afterPick.empty === 1 &&
      afterPick.toast.indexOf('已加入 3 个文件') >= 0 && afterPick.toast.indexOf('跳过 1 个') >= 0 && afterPick.toast.indexOf('超过 2048 MB') >= 0,
      { names: afterPick.names, badges: afterPick.badges, toast: afterPick.toast });
    check('EDIT_EXTRA_COPIED_INTO_FILES_DIR', copiesOK && fs.existsSync(F.pdf) && fs.existsSync(F.txt) && fs.existsSync(F.txt2) && fs.existsSync(F.big),
      { before: filesBefore, after: filesAfterPick.length, copiesOK });
    check('EDIT_EXTRA_TIP_COUNT', afterPick.tip.indexOf('已附 3 个文件') >= 0 && afterPick.tip.indexOf('下载（另存为）') >= 0 && afterPick.tip.indexOf('/ 4') < 0, afterPick.tip.slice(0, 60));

    // ---------- 4. v0.7.0：满 4 格自动出现第二行（4 格）；不再有「最多 4 个」的限制 / 移除 / 更换 ----------
    nextOpen = [F.md];
    await js(`document.querySelector('#edExtraPool .extra-slot.empty').click()`);
    await sleep(550);
    const afterFull = await js(`({
      names: Array.from(document.querySelectorAll('#edExtraPool .extra-slot.filled .extra-name')).map(e => e.textContent),
      filled: document.querySelectorAll('#edExtraPool .extra-slot.filled').length,
      empty: document.querySelectorAll('#edExtraPool .extra-slot.empty').length,
      total: document.querySelectorAll('#edExtraPool .extra-slot').length,
      rows: new Set(Array.from(document.querySelectorAll('#edExtraPool .extra-slot')).map(s => Math.round(s.getBoundingClientRect().top))).size,
      toast: document.getElementById('toast').textContent
    })`);
    check('EDIT_EXTRA_AUTO_SECOND_ROW', afterFull.filled === 4 && afterFull.empty === 4 && afterFull.total === 8 && afterFull.rows === 2 &&
      afterFull.names.join('|') === 'spec-a.pdf|notes.txt|notes (2).txt|script.md' && afterFull.toast.indexOf('已加入补充文件 1 个') >= 0,
      afterFull);

    await js(`document.querySelectorAll('#edExtraPool .extra-slot.filled')[2].querySelector('.extra-x').click()`);
    await sleep(200);
    const afterDel = await js(`({
      names: Array.from(document.querySelectorAll('#edExtraPool .extra-slot.filled .extra-name')).map(e => e.textContent),
      filled: document.querySelectorAll('#edExtraPool .extra-slot.filled').length,
      toast: document.getElementById('toast').textContent
    })`);
    check('EDIT_EXTRA_REMOVE', afterDel.filled === 3 && afterDel.names.join('|') === 'spec-a.pdf|notes.txt|script.md' &&
      afterDel.toast.indexOf('已删除所选文件') >= 0, afterDel);

    nextOpen = [F.contract];
    await js(`document.querySelectorAll('#edExtraPool .extra-slot.filled')[0].click()`);
    await sleep(550);
    const afterReplace = await js(`({
      names: Array.from(document.querySelectorAll('#edExtraPool .extra-slot.filled .extra-name')).map(e => e.textContent),
      filled: document.querySelectorAll('#edExtraPool .extra-slot.filled').length,
      toast: document.getElementById('toast').textContent
    })`);
    check('EDIT_EXTRA_REPLACE', afterReplace.filled === 3 && afterReplace.names.join('|') === '合同.pdf|notes.txt|script.md' &&
      afterReplace.toast.indexOf('已更换补充文件：合同.pdf') >= 0, afterReplace);
    await sleep(2500); // 等 toast 淡出再截图
    await js(`document.getElementById('edExtra').scrollIntoView({ block: 'center' })`);
    await sleep(350);
    await shoot(mw, '35-编辑弹窗-补充模块.png');
    await js(`document.querySelector('.ed-body').scrollTop = 0`);

    // ---------- 5. 存为新轮次：补充随轮次写盘；改动清单仍只比提示词/参数 ----------
    await js(`document.getElementById('edSaveNew').click()`);
    await sleep(700);
    const savedNew = await js(`(async () => {
      const d = await window.pv.getDB();
      const line = d.lines.find(x => x.id === 'l_kettle');
      const rs = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
      const nr = rs[rs.length - 1];
      const detail = document.querySelector('#detail .d-extra');
      return {
        count: rs.length, n: nr.n, kind: nr.kind, parentId: nr.parent_id, r2Id: ${JSON.stringify(base.r2Id)},
        id: nr.id, posSame: nr.pos === ${JSON.stringify(base.r2Pos)},
        extraText: nr.extraText, extraNames: (nr.extraFiles || []).map(f => f.name), extraCount: (nr.extraFiles || []).length,
        diffSum: nr.diff ? nr.diff.summary : '', diffItems: nr.diff ? nr.diff.items.length : -1,
        modalStillOpen: !document.getElementById('editMask').hidden,
        modalTitle: document.getElementById('edModalTitle').textContent,
        modalExtraText: document.getElementById('edMExtraText').value,
        modalSlots: document.querySelectorAll('#edExtraPool .extra-slot.filled').length,
        detailExtraText: (detail.querySelector('.d-ro-body') || {}).textContent || '',
        detailFileNames: Array.from(detail.querySelectorAll('.extra-file-name')).map(e => e.textContent),
        detailFileSizes: Array.from(detail.querySelectorAll('.extra-file-size')).map(e => e.textContent),
        detailFileIcons: Array.from(detail.querySelectorAll('.xf-badge')).map(e => e.textContent)
      };
    })()`);
    const disk1 = readDisk();
    const diskR3 = disk1.rounds.find(r => r.id === savedNew.id);
    check('SAVE_NEW_ROUND_EXTRA', savedNew.count === 3 && savedNew.n === 3 && savedNew.kind === 'edit' && savedNew.posSame &&
      savedNew.extraText === EXTRA_TEXT && savedNew.extraNames.join('|') === '合同.pdf|notes.txt|script.md' && savedNew.extraCount === 3,
      { n: savedNew.n, kind: savedNew.kind, extraText: savedNew.extraText, extraNames: savedNew.extraNames });
    check('SAVE_NEW_ROUND_DIFF_IGNORES_EXTRA', savedNew.diffSum === '与上一轮内容完全相同' && savedNew.diffItems === 0,
      { diffSum: savedNew.diffSum, diffItems: savedNew.diffItems });
    check('SAVE_NEW_ROUND_DISK_EXTRA', !!diskR3 && diskR3.extraText === EXTRA_TEXT && diskR3.extraFiles.length === 3 &&
      diskR3.extraFiles.every(f => fs.existsSync(path.join(FILES_DIR(), f.id + f.ext))),
      { onDisk: !!diskR3, files: diskR3 ? diskR3.extraFiles.length : 0 });
    check('MODAL_RELOADED_EXTRA', savedNew.modalStillOpen && savedNew.modalTitle.indexOf('R3') >= 0 &&
      savedNew.modalExtraText === EXTRA_TEXT && savedNew.modalSlots === 3, { title: savedNew.modalTitle, slots: savedNew.modalSlots });

    // 关掉弹窗（gc 不能误删已保存的文件）
    const filesBeforeClose = listFilesDir().length; // 含被移除/换掉的旧副本（未引用，待关闭时清理）
    await js(`document.querySelector('#editMask .modal-x').click()`);
    await sleep(600);
    const filesAfterClose = listFilesDir();
    const refIds = new Set();
    readDisk().rounds.forEach(r => (r.extraFiles || []).forEach(f => refIds.add(f.id + f.ext)));
    const keptOK = filesAfterClose.length === refIds.size && Array.from(refIds).every(n => filesAfterClose.includes(n));
    check('CLOSE_KEEPS_SAVED_CLEANS_STALE', filesBeforeClose > refIds.size && keptOK && filesAfterClose.length === 3,
      { before: filesBeforeClose, refs: refIds.size, now: filesAfterClose.length });

    const detailExtra = await js(`({
      text: (document.querySelector('#detail .d-extra .d-ro-body') || {}).textContent || '',
      emptyCls: !!document.querySelector('#detail .d-extra .d-ro-body.empty'),
      names: Array.from(document.querySelectorAll('#detail .d-extra .extra-file-name')).map(e => e.textContent),
      icons: Array.from(document.querySelectorAll('#detail .d-extra .xf-badge')).map(e => e.textContent),
      sizes: Array.from(document.querySelectorAll('#detail .d-extra .extra-file-size')).map(e => e.textContent),
      activeRound: ((document.querySelector('#detail .d-ver-tabs .rtab.on') || {}).dataset || {}).id || ''
    })`);
    check('DETAIL_SHOWS_SUPPLEMENT', detailExtra.activeRound === savedNew.id && detailExtra.text === EXTRA_TEXT && !detailExtra.emptyCls &&
      detailExtra.names.join('|') === '合同.pdf|notes.txt|script.md' && detailExtra.icons.join('|') === 'PDF|TXT|MD' &&
      detailExtra.sizes.every(s => /B|KB|MB/.test(s)), detailExtra);

    // 点文件名 → 系统默认程序打开库里副本
    const openedBefore = calls.shellOpen.length;
    await js(`document.querySelector('#detail .d-extra .extra-file-btn').click()`);
    await sleep(300);
    const openedPath = calls.shellOpen[calls.shellOpen.length - 1] || '';
    const openToast = await js(`document.getElementById('toast').textContent`);
    const openedOK = calls.shellOpen.length === openedBefore + 1 && openedPath.indexOf(FILES_DIR()) === 0 &&
      fs.existsSync(openedPath) && fs.readFileSync(openedPath, 'utf8') === 'CONTRACT-CONTENT' && openToast.indexOf('已用系统默认程序打开：合同.pdf') >= 0;
    check('DETAIL_OPEN_EXTRA_FILE', openedOK, { openedPath: openedPath.replace(TEST_UD, '<UD>'), toast: openToast });
    const badOpen = await js(`window.pv.extraOpen('f_notexist')`);
    check('EXTRA_OPEN_UNKNOWN_ID', badOpen && badOpen.ok === false && badOpen.error === 'notfound', badOpen);
    await sleep(1500);
    await shoot(mw, '34-右侧详情-补充与预览按钮.png');
    await js(`document.querySelector('#detail .d-extra').scrollIntoView({ block: 'center' })`);
    await sleep(350);
    await shoot(mw, '37-右侧详情-只读补充与调用区.png');
    await js(`document.getElementById('detail').scrollTop = 0`);

    // 复制整包不拼补充文字（默认口径 A）
    const packR3 = await js(`window.pv.pkgBuild(${JSON.stringify(savedNew.id)}, 'jimeng', null)`);
    check('COPY_PACK_EXCLUDES_EXTRA_TEXT', packR3.indexOf('拍摄脚本文档') < 0 && packR3.indexOf('合同.pdf') < 0 && packR3.length > 10,
      { len: packR3.length });

    // ---------- 6. 各版本独立：再打开 R2 加自己的补充 → 仅保存本轮修改（原地、diff 不变）----------
    const r2Before = await js(`(async () => {
      const d = await window.pv.getDB();
      const r2 = d.rounds.find(x => x.id === ${JSON.stringify(base.r2Id)});
      document.querySelectorAll('#detail .d-ver-tabs .rtab')[1].click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#detail .edit-open-btn').click();
      await new Promise(r => setTimeout(r, 250));
      return {
        r2Diff: r2.diff ? r2.diff.summary : '', r2ExtraText: r2.extraText || '', r2ExtraCount: (r2.extraFiles || []).length,
        modalText: document.getElementById('edMExtraText').value,
        modalFilled: document.querySelectorAll('#edExtraPool .extra-slot.filled').length,
        modalEmpty: document.querySelectorAll('#edExtraPool .extra-slot.empty').length,
        detailShowsR2: ((document.querySelector('#detail .d-ver-tabs .rtab.on') || {}).dataset || {}).id === r2.id
      };
    })()`);
    check('R2_MODAL_OWN_EXTRA_EMPTY', r2Before.detailShowsR2 && r2Before.modalText === '' && r2Before.modalFilled === 0 && r2Before.modalEmpty === 4,
      { text: r2Before.modalText, filled: r2Before.modalFilled });
    const R2_TEXT = 'R2 自己的补充';
    await setVal('#edMExtraText', R2_TEXT);
    nextOpen = [F.orphan];
    await js(`document.querySelector('#edExtraPool .extra-slot.empty').click()`);
    await sleep(550);
    await js(`document.getElementById('edSaveEdit').click()`);
    await sleep(700);
    const savedCur = await js(`(async () => {
      const d = await window.pv.getDB();
      const rs = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
      const r2 = d.rounds.find(x => x.id === ${JSON.stringify(base.r2Id)});
      const r3 = d.rounds.find(x => x.id === ${JSON.stringify(savedNew.id)});
      return {
        count: rs.length, r2Text: r2.extraText, r2Files: (r2.extraFiles || []).map(f => f.name), r2Count: (r2.extraFiles || []).length,
        r2Diff: r2.diff ? r2.diff.summary : '', r3Text: r3.extraText, r3Count: (r3.extraFiles || []).length,
        r3Diff: r3.diff ? r3.diff.summary : '',
        modalText: document.getElementById('edMExtraText').value,
        modalFilled: document.querySelectorAll('#edExtraPool .extra-slot.filled').length,
        toast: document.getElementById('toast').textContent
      };
    })()`);
    const disk2 = readDisk();
    const diskR2 = disk2.rounds.find(r => r.id === base.r2Id);
    check('SAVE_CURRENT_INPLACE_EXTRA', savedCur.count === 3 && savedCur.r2Text === R2_TEXT && savedCur.r2Files.join('|') === 'orphan.md' &&
      savedCur.r2Count === 1 && savedCur.modalText === R2_TEXT && savedCur.modalFilled === 1 && savedCur.toast.indexOf('R2 已更新') >= 0,
      { count: savedCur.count, text: savedCur.r2Text, files: savedCur.r2Files, toast: savedCur.toast });
    check('SAVE_CURRENT_KEEPS_DIFF_AND_OTHER_ROUNDS', savedCur.r2Diff === r2Before.r2Diff && savedCur.r3Diff === '与上一轮内容完全相同' &&
      savedCur.r3Text === EXTRA_TEXT && savedCur.r3Count === 3 && !!diskR2 && diskR2.extraText === R2_TEXT && diskR2.extraFiles.length === 1,
      { r2DiffSame: savedCur.r2Diff === r2Before.r2Diff, r3Text: savedCur.r3Text.slice(0, 8), diskFiles: diskR2 ? diskR2.extraFiles.length : 0 });
    await js(`document.querySelector('#editMask .modal-x').click()`);
    await sleep(450);

    // ---------- 7. 回滚带补充：R2 → 新轮次 R4 带文字与文件 ----------
    const rb = await js(`(async () => {
      document.querySelectorAll('#detail .d-ver-tabs .rtab')[1].click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#detail [data-act="rollback"]').click();
      await new Promise(r => setTimeout(r, 700));
      const d = await window.pv.getDB();
      const rs = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
      const last = rs[rs.length - 1];
      return {
        count: rs.length, n: last.n, kind: last.kind, parentId: last.parent_id,
        extraText: last.extraText, extraFiles: (last.extraFiles || []).map(f => f.name),
        activeRound: ((document.querySelector('#detail .d-ver-tabs .rtab.on') || {}).dataset || {}).id || '',
        detailText: (document.querySelector('#detail .d-extra .d-ro-body') || {}).textContent || '',
        detailFiles: Array.from(document.querySelectorAll('#detail .d-extra .extra-file-name')).map(e => e.textContent)
      };
    })()`);
    check('ROLLBACK_CARRIES_EXTRA', rb.count === 4 && rb.n === 4 && rb.kind === 'rollback' && rb.extraText === R2_TEXT &&
      rb.extraFiles.join('|') === 'orphan.md' && rb.detailText === R2_TEXT && rb.detailFiles.join('|') === 'orphan.md' && rb.activeRound !== '',
      { n: rb.n, kind: rb.kind, text: rb.extraText, files: rb.extraFiles, detail: rb.detailText });

    // ---------- 8. 预览大图 / 另存大图 / 打开位置（针对当前正在看的图；无图置灰）----------
    const pvBase = await js(`({
      tab: ((document.querySelector('#detail .d-prev-tab.on') || {}).dataset || {}).tab || '',
      img: (document.querySelector('#detail .d-prev-img') || {}).src || '',
      actsDisabled: Array.from(document.querySelectorAll('#detail .d-prev-acts .copy-mini')).map(b => b.disabled)
    })`);
    check('PREVIEW_ACTS_ENABLED_WITH_IMAGE', pvBase.tab === 'out' && pvBase.img.indexOf('kettle-v2.png') >= 0 && pvBase.actsDisabled.join(',') === 'false,false,false', pvBase);

    await js(`document.querySelector('#detail [data-act="d-zoom"]').click()`);
    await sleep(350);
    const lightbox = await js(`({
      shown: !document.getElementById('imgLightbox').hidden,
      src: document.getElementById('imgLightboxImg').src,
      cap: document.getElementById('imgLightboxCap').textContent,
      navHidden: document.getElementById('imgLightboxPrev').hidden && document.getElementById('imgLightboxNext').hidden
    })`);
    check('LIGHTBOX_OPEN', lightbox.shown && lightbox.src.indexOf('kettle-v2.png') >= 0 && lightbox.navHidden &&
      lightbox.cap.indexOf('最终图 1 / 1') >= 0 && lightbox.cap.indexOf('主图') >= 0 && lightbox.cap.indexOf('kettle-v2.png') >= 0 && lightbox.cap.indexOf('1728×2368') >= 0,
      { cap: lightbox.cap, src: lightbox.src.split('/').pop(), navHidden: lightbox.navHidden });
    await shoot(mw, '36-预览大图浮层.png');
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(200);
    const lbClosed = await js(`document.getElementById('imgLightbox').hidden && !document.getElementById('imgLightboxImg').getAttribute('src')`);
    check('LIGHTBOX_ESC_CLOSE', lbClosed, { lbClosed });

    // 另存大图
    nextSave = path.join(SRC_DIR, 'saved-big.png');
    await js(`document.querySelector('#detail [data-act="d-saveas"]').click()`);
    await sleep(500);
    const saveToast = await js(`document.getElementById('toast').textContent`);
    const assetSrc = (readDisk().assets.find((a) => a.id === 'a_kettle_v2') || {}).file || '';
    const savedSame = fs.existsSync(nextSave) && fs.readFileSync(nextSave).equals(fs.readFileSync(assetSrc));
    const saveFilter = calls.save.length ? calls.save[calls.save.length - 1] : {};
    check('SAVE_AS_BIG_IMAGE', savedSame && saveToast.indexOf('已另存大图') >= 0 && saveToast.indexOf('saved-big.png') >= 0 &&
      String(saveFilter.defaultPath || '').indexOf('kettle-v2.png') >= 0, { toast: saveToast, defaultPath: String(saveFilter.defaultPath || '').split(/[\\/]/).pop() });

    // 打开位置
    await js(`document.querySelector('#detail [data-act="d-reveal"]').click()`);
    await sleep(300);
    const revealToast = await js(`document.getElementById('toast').textContent`);
    const revealPath = calls.reveal[calls.reveal.length - 1] || '';
    check('REVEAL_IN_EXPLORER', path.resolve(revealPath) === path.resolve(assetSrc) && revealToast.indexOf('已在资源管理器里定位') >= 0,
      { revealPath: revealPath.replace(TEST_UD, '<UD>'), toast: revealToast });

    // 切 R1 → 编辑图页签（没图）三个按钮置灰；最终图有图恢复可用
    await js(`document.querySelectorAll('#detail .d-ver-tabs .rtab')[0].click()`);
    await sleep(200);
    await js(`document.querySelector('#detail .d-prev-tab[data-tab="edit"]').click()`);
    await sleep(200);
    const disabledEmpty = await js(`({
      empty: !!document.querySelector('#detail .d-prev-empty'),
      acts: Array.from(document.querySelectorAll('#detail .d-prev-acts .copy-mini')).map(b => ({ act: b.dataset.act, disabled: b.disabled }))
    })`);
    await js(`document.querySelector('#detail [data-act="d-zoom"]').click()`);
    await sleep(200);
    const lbStillHidden = await js(`document.getElementById('imgLightbox').hidden`);
    check('PREVIEW_ACTS_DISABLED_NO_IMAGE', disabledEmpty.empty && disabledEmpty.acts.every(a => a.disabled) && lbStillHidden, disabledEmpty);

    // ---------- 9. 取消弹窗：未保存的补充文件副本被清理，已保存的保留 ----------
    await sleep(1600);
    const beforeCancel = listFilesDir().length;
    nextOpen = [F.big]; // 故意用新的小文件更稳：创建一个临时文件
    const tmpExtra = path.join(SRC_DIR, 'cancel-me.txt');
    fs.writeFileSync(tmpExtra, 'cancel me');
    nextOpen = [tmpExtra];
    await js(`document.querySelector('#detail .edit-open-btn').click()`);
    await sleep(300);
    await js(`document.querySelector('#edExtraPool .extra-slot.empty').click()`);
    await sleep(550);
    const afterTmpAdd = await js(`({
      filled: document.querySelectorAll('#edExtraPool .extra-slot.filled').length,
      names: Array.from(document.querySelectorAll('#edExtraPool .extra-slot.filled .extra-name')).map(e => e.textContent)
    })`);
    const filesDuring = listFilesDir().length;
    await js(`document.querySelector('#editMask .modal-foot [data-close="editMask"]').click()`);
    await sleep(700);
    const afterCancel = listFilesDir();
    const refsInDB = new Set();
    readDisk().rounds.forEach(r => (r.extraFiles || []).forEach(f => refsInDB.add(f.id + f.ext)));
    const allRefsExist = Array.from(refsInDB).every(n => afterCancel.includes(n));
    check('CANCEL_CLEANS_UNSAVED_EXTRA_COPY', afterTmpAdd.filled === 1 && afterTmpAdd.names.join('|') === 'cancel-me.txt' &&
      filesDuring === beforeCancel + 1 && afterCancel.length === beforeCancel && allRefsExist && afterCancel.length >= 4,
      { before: beforeCancel, during: filesDuring, after: afterCancel.length, refs: refsInDB.size });

    // ---------- 10. 拖拽通道接口（preload / IPC）就绪 ----------
    const api = await js(`({
      pathForFile: typeof window.pv.pathForFile,
      extraImport: typeof window.pv.extraImport,
      extraGc: typeof window.pv.extraGc,
      assetSaveAs: typeof window.pv.assetSaveAs,
      assetReveal: typeof window.pv.assetReveal
    })`);
    const dropRes = await js(`window.pv.extraImport([${JSON.stringify(F.md)}], { existing: [], limit: 1 })`);
    const filesAfterDropImport = listFilesDir().length;
    const gcRes = await js(`window.pv.extraGc()`);
    const filesAfterGc = listFilesDir().length;
    check('DROP_IMPORT_IPC_AND_GC', api.pathForFile === 'function' && api.extraImport === 'function' && api.extraGc === 'function' &&
      api.assetSaveAs === 'function' && api.assetReveal === 'function' &&
      dropRes && dropRes.files && dropRes.files.length === 1 && filesAfterDropImport === beforeCancel + 1 && gcRes >= 1 && filesAfterGc === beforeCancel,
      { api, imported: dropRes && dropRes.files ? dropRes.files.length : 0, gc: gcRes, beforeCancel, afterGc: filesAfterGc });

    console.log(`RESULT passed=${passed} failed=${failed}`);
    console.log('DONE');
    await sleep(200);
    cleanDir(SRC_DIR);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('ERR', e && e.stack || e);
    try { cleanDir(SRC_DIR); } catch (_) {}
    app.exit(1);
  }
});
