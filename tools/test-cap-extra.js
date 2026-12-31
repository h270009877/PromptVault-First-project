/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.17：快速捕获弹窗新增「补充（文字补充 + 补充文件）」模块
   覆盖：模块位置在「附图片池 / 还没附图提示」下方、底部按钮上方；4 格空槽；
        点空槽选文件（复制进 files/、重名/数量提示）；保存进 Inbox（data.json 带 extraText / extraFiles）；
        编辑暂存回填、修改文字补充、移除并更换文件后保存修改（仍是同一条）；关闭弹窗清理被移除的无引用副本；
        转为素材包后 R1 带上补充（详情只读区可见）；丢弃带补充的暂存时其文件副本被清理；重载后数据仍在且无控制台报错 */
const electron = require('electron');
const { app } = electron;
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-capextra');
const SRC_DIR = tempDir('capextra-src');
const OUT = path.join(__dirname, '..', 'preview');
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) { cleanDir(p); fs.rmdirSync(p); } else { fs.unlinkSync(p); }
    } catch (_) { /* 跳过被占用残留 */ }
  }
}
cleanDir(TEST_UD);
cleanDir(SRC_DIR);
app.setPath('userData', TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 自检隔离：不让启动 8 秒后的自动收件去扫真实共享目录
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 240000);

fs.mkdirSync(SRC_DIR, { recursive: true });
const F = {
  pdf: path.join(SRC_DIR, 'spec-a.pdf'),
  txt: path.join(SRC_DIR, 'notes.txt'),
  md: path.join(SRC_DIR, 'script.md'),
  drop: path.join(SRC_DIR, 'drop-me.md'),
};
fs.writeFileSync(F.pdf, 'PDF-A-CONTENT');
fs.writeFileSync(F.txt, 'hello notes');
fs.writeFileSync(F.md, '# script');
fs.writeFileSync(F.drop, 'drop me');

let nextOpen = [];
electron.dialog.showOpenDialog = async () => ({ canceled: !nextOpen.length, filePaths: nextOpen.slice() });

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readDisk = () => require('./_disk').readDiskDB(TEST_UD);
const listFilesDir = () => { try { return fs.readdirSync(path.join(TEST_UD, 'files')).sort(); } catch (_) { return []; } };
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
fs.mkdirSync(OUT, { recursive: true });
async function shoot(win, name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name), img.toPNG());
  console.log('shot', name, JSON.stringify(img.getSize()));
}

app.whenReady().then(async () => {
  try {
    await sleep(1800);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    const consoleErrors = [];
    mw.webContents.on('console-message', (__ce, src, line) => { let level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0)); let msg = __ce && __ce.message !== undefined ? __ce.message : ''; /* v0.3.11 兼容 Electron 45 新签名 */
      if (level >= 3) consoleErrors.push({ msg: String(msg).slice(0, 300), src, line });
    });
    mainMod.showMain();
    await sleep(600);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const setVal = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.value = ${JSON.stringify(v)}; el.dispatchEvent(new Event('input', { bubbles: true })); })()`);

    // ---------- 1. 打开快速捕获：补充模块在「还没附图」提示下方、保存按钮上方 ----------
    await js(`document.getElementById('btnCapture').click()`);
    await sleep(600);
    const openState = await js(`(() => {
      const cm = document.querySelector('.capture-modal');
      const extra = document.getElementById('capExtra');
      const ref = document.getElementById('capRefFld');
      const foot = cm.querySelector('.modal-foot');
      const tip = document.getElementById('capPoolTip');
      const before = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
      const r = (el) => el ? Math.round(el.getBoundingClientRect().top) : -1;
      return {
        open: !document.getElementById('captureMask').hidden,
        hasExtra: !!extra,
        afterRef: !!(ref && extra) && before(ref, extra),
        tipBeforeExtra: !!(tip && extra) && before(tip, extra),
        beforeFoot: !!(extra && foot) && before(extra, foot),
        tipText: tip ? tip.textContent : '',
        slots: extra ? extra.querySelectorAll('.extra-slot').length : -1,
        emptySlots: extra ? extra.querySelectorAll('.extra-slot.empty').length : -1,
        filled: extra ? extra.querySelectorAll('.extra-slot.filled').length : -1,
        textVal: (document.getElementById('capMExtraText') || {}).value,
        headText: extra && extra.querySelector('.ed-extra-head') ? extra.querySelector('.ed-extra-head').textContent.trim() : '',
        textY: r(document.getElementById('capMExtraText')),
        extraY: r(extra),
        tipY: r(tip),
        footY: r(foot),
        posH: Math.round(document.getElementById('capPos').getBoundingClientRect().height),
        negH: Math.round(document.getElementById('capNeg').getBoundingClientRect().height),
        scrollable: cm.scrollHeight > cm.clientHeight,
        modalScrollTop: cm.scrollTop
      };
    })()`);
    check('CAP_EXTRA_MODULE_PLACEMENT', openState.open && openState.hasExtra && openState.afterRef && openState.tipBeforeExtra &&
      openState.beforeFoot && openState.tipText.indexOf('还没附图') >= 0 && openState.slots === 4 && openState.emptySlots === 4 &&
      openState.filled === 0 && openState.textVal === '' && openState.headText.indexOf('补充') === 0,
      { open: openState.open, hasExtra: openState.hasExtra, afterRef: openState.afterRef, tipBeforeExtra: openState.tipBeforeExtra,
        beforeFoot: openState.beforeFoot, slots: openState.slots, empty: openState.emptySlots, head: openState.headText });
    check('CAP_PROMPT_BOXES_AT_LEAST_350', openState.posH >= 350 && openState.negH >= 350, { posH: openState.posH, negH: openState.negH });
    check('CAP_EXTRA_GEOMETRY_BELOW_TIP', openState.tipY < openState.extraY && openState.extraY < openState.textY && openState.textY < openState.footY,
      { tipY: openState.tipY, extraY: openState.extraY, textY: openState.textY, footY: openState.footY, scrollable: openState.scrollable });

    // ---------- 2. 填内容 + 点空槽选文件（复制进 files/，原处文件不动） ----------
    const CAP_TITLE = '补充测试-暂存';
    const CAP_TEXT = '第一版补充：拍摄脚本\n场景：厨房台面';
    await setVal('#capTitle', CAP_TITLE);
    await setVal('#capPos', '复古烤面包机，暖光，陶土色');
    await setVal('#capMExtraText', '  ' + CAP_TEXT + '  \n');
    nextOpen = [F.pdf, F.txt];
    await js(`document.querySelector('#capExtraPool .extra-slot.empty').click()`);
    await sleep(700);
    const picked = await js(`({
      names: Array.from(document.querySelectorAll('#capExtraPool .extra-slot.filled .extra-name')).map(e => e.textContent),
      badges: Array.from(document.querySelectorAll('#capExtraPool .extra-slot.filled .extra-badge')).map(e => e.textContent),
      filled: document.querySelectorAll('#capExtraPool .extra-slot.filled').length,
      empty: document.querySelectorAll('#capExtraPool .extra-slot.empty').length,
      tip: document.getElementById('capExtraTip').textContent,
      toast: document.getElementById('toast').textContent
    })`);
    const filesAfterPick = listFilesDir();
    const copiesOK = filesAfterPick.length === 2 &&
      filesAfterPick.some(f => fs.readFileSync(path.join(TEST_UD, 'files', f), 'utf8') === 'PDF-A-CONTENT') &&
      filesAfterPick.some(f => fs.readFileSync(path.join(TEST_UD, 'files', f), 'utf8') === 'hello notes');
    check('CAP_EXTRA_PICK_FILES', picked.names.join('|') === 'spec-a.pdf|notes.txt' && picked.badges.join('|') === 'PDF|TXT' &&
      picked.filled === 2 && picked.empty === 2 && picked.tip.indexOf('2 / 4') >= 0 && picked.toast.indexOf('已加入补充文件 2 个') >= 0,
      { names: picked.names, badges: picked.badges, tip: picked.tip.slice(0, 30), toast: picked.toast });
    check('CAP_EXTRA_COPIED_INTO_FILES_DIR', copiesOK && fs.existsSync(F.pdf) && fs.existsSync(F.txt), { files: filesAfterPick.length });

    // 顶部：加高到 350px 的正向提示词框
    await sleep(2500);
    await js(`(() => { const cm = document.querySelector('.capture-modal'); cm.scrollTop = 0; })()`);
    await sleep(400);
    await shoot(mw, '46-快速捕获-提示词框加高350px.png');
    // 滚动到弹窗底部截图（展示补充模块位于「还没附图」提示下方、按钮上方）
    await js(`(() => { const cm = document.querySelector('.capture-modal'); cm.scrollTop = cm.scrollHeight; })()`);
    await sleep(400);
    await shoot(mw, '45-快速捕获-补充模块在还没附图下方.png');

    // ---------- 3. 保存进 Inbox：文字补充 + 文件随暂存写盘 ----------
    await js(`document.getElementById('capSave').click()`);
    await sleep(800);
    const disk1 = readDisk();
    const pending1 = disk1.inbox.filter(x => !x.done);
    const ib1 = pending1.find(x => x.title === CAP_TITLE) || {};
    const uiInbox1 = await js(`({ open: !document.getElementById('captureMask').hidden, items: document.querySelectorAll('#inboxList .inbox-item').length, toast: document.getElementById('toast').textContent })`);
    check('CAP_SAVE_INBOX_WITH_EXTRA', pending1.length === 3 && ib1.title === CAP_TITLE && ib1.extraText === CAP_TEXT &&
      (ib1.extraFiles || []).map(f => f.name).join('|') === 'spec-a.pdf|notes.txt' &&
      (ib1.extraFiles || []).every(f => fs.existsSync(path.join(TEST_UD, 'files', f.id + f.ext))),
      { n: pending1.length, text: ib1.extraText, files: (ib1.extraFiles || []).map(f => f.name) });
    check('CAP_SAVE_RETURNS_TO_INBOX_VIEW', !uiInbox1.open && uiInbox1.items === 3 && uiInbox1.toast.indexOf('已存入 Inbox') >= 0, uiInbox1);

    // ---------- 4. 编辑暂存：回填补充；改文字；移除 notes.txt、换成 script.md；保存修改 ----------
    await js(`document.querySelector('#inboxList .inbox-item [data-act="edit"]').click()`);
    await sleep(600);
    const editOpen = await js(`(() => {
      const cm = document.querySelector('.capture-modal');
      return {
        open: !document.getElementById('captureMask').hidden,
        title: document.getElementById('capModalTitle').textContent,
        saveLabel: document.getElementById('capSave').textContent,
        text: document.getElementById('capMExtraText').value,
        names: Array.from(document.querySelectorAll('#capExtraPool .extra-slot.filled .extra-name')).map(e => e.textContent),
        filled: document.querySelectorAll('#capExtraPool .extra-slot.filled').length,
        scrollTop: cm.scrollTop
      };
    })()`);
    check('CAP_EDIT_DRAFT_PREFILLS_EXTRA', editOpen.open && editOpen.title === '编辑暂存' && editOpen.saveLabel === '保存修改' &&
      editOpen.text === CAP_TEXT && editOpen.names.join('|') === 'spec-a.pdf|notes.txt' && editOpen.filled === 2, editOpen);

    const CAP_TEXT2 = '改后补充：只留脚本';
    await setVal('#capMExtraText', CAP_TEXT2);
    // 移除第 2 个（notes.txt）
    await js(`document.querySelectorAll('#capExtraPool .extra-slot.filled')[1].querySelector('.extra-x').click()`);
    await sleep(250);
    // 空槽补一个 script.md
    nextOpen = [F.md];
    await js(`document.querySelector('#capExtraPool .extra-slot.empty').click()`);
    await sleep(700);
    const afterEditPick = await js(`({
      names: Array.from(document.querySelectorAll('#capExtraPool .extra-slot.filled .extra-name')).map(e => e.textContent),
      filled: document.querySelectorAll('#capExtraPool .extra-slot.filled').length,
      toast: document.getElementById('toast').textContent
    })`);
    check('CAP_EDIT_REMOVE_AND_REPLACE', afterEditPick.names.join('|') === 'spec-a.pdf|script.md' && afterEditPick.filled === 2 &&
      afterEditPick.toast.indexOf('已加入补充文件 1 个') >= 0, afterEditPick);

    await js(`document.getElementById('capSave').click()`);
    await sleep(800);
    const disk2 = readDisk();
    const pending2 = disk2.inbox.filter(x => !x.done);
    const sameDraft = pending2.filter(x => x.title === CAP_TITLE);
    const ib2 = sameDraft[0] || {};
    const filesAfterEditSave = listFilesDir();
    const namesOnDisk2 = (ib2.extraFiles || []).map(f => f.id + f.ext).sort();
    check('CAP_EDIT_SAVE_UPDATES_SAME_DRAFT', disk2.inbox.length === 3 && pending2.length === 3 && sameDraft.length === 1 && ib2.id === ib1.id &&
      ib2.extraText === CAP_TEXT2 && (ib2.extraFiles || []).map(f => f.name).join('|') === 'spec-a.pdf|script.md',
      { total: disk2.inbox.length, pending: pending2.length, sameId: ib2.id === ib1.id, text: ib2.extraText, names: (ib2.extraFiles || []).map(f => f.name) });
    check('CAP_EDIT_SAVE_GC_CLEANS_REMOVED_FILE', filesAfterEditSave.length === 2 && filesAfterEditSave.join('|') === namesOnDisk2.join('|') &&
      filesAfterEditSave.some(f => fs.readFileSync(path.join(TEST_UD, 'files', f), 'utf8') === '# script'),
      { files: filesAfterEditSave, referenced: namesOnDisk2 });

    // ---------- 5. 转为素材包：补充随 R1 保存，详情只读区可见 ----------
    await js(`document.querySelector('#inboxList .inbox-item [data-act="promote"]').click()`);
    await sleep(900);
    const promoted = await js(`(async () => {
      const d = await window.pv.getDB();
      const line = d.lines.find(l => l.title === ${JSON.stringify(CAP_TITLE)});
      const rs = line ? d.rounds.filter(x => x.line_id === line.id).sort((a, b) => a.n - b.n) : [];
      const r = rs[0] || null;
      const ex = document.querySelector('#detail .d-extra');
      return {
        inboxLeft: d.inbox.length,
        lineId: line ? line.id : null,
        rounds: rs.length,
        n: r ? r.n : -1,
        extraText: r ? r.extraText : '',
        extraNames: r ? (r.extraFiles || []).map(f => f.name) : [],
        detailText: ex && ex.querySelector('.d-ro-body') ? ex.querySelector('.d-ro-body').textContent : '',
        detailFiles: ex ? Array.from(ex.querySelectorAll('.extra-file-name')).map(e => e.textContent) : [],
        detailOpen: !document.getElementById('editMask').hidden
      };
    })()`);
    const disk3 = readDisk();
    const line3 = disk3.lines.find(l => l.title === CAP_TITLE);
    const round3 = line3 ? disk3.rounds.find(r => r.line_id === line3.id) : null;
    check('PROMOTE_CARRIES_EXTRA_TO_ROUND', promoted.inboxLeft === 2 && promoted.lineId && promoted.rounds === 1 && promoted.n === 1 &&
      promoted.extraText === CAP_TEXT2 && promoted.extraNames.join('|') === 'spec-a.pdf|script.md' &&
      !!round3 && round3.extraText === CAP_TEXT2 && (round3.extraFiles || []).length === 2 &&
      round3.extraFiles.every(f => fs.existsSync(path.join(TEST_UD, 'files', f.id + f.ext))),
      { inboxLeft: promoted.inboxLeft, n: promoted.n, text: promoted.extraText, names: promoted.extraNames });
    check('DETAIL_SHOWS_ROUND_EXTRA', promoted.detailText.indexOf(CAP_TEXT2) >= 0 &&
      promoted.detailFiles.join('|') === 'spec-a.pdf|script.md' && promoted.detailOpen === false,
      { detailText: promoted.detailText.slice(0, 60), detailFiles: promoted.detailFiles });

    // ---------- 6. 丢弃带补充文件的暂存：文件副本立即清理，已转素材包的不受影响 ----------
    await js(`document.querySelector('.nav-item[data-view="inbox"]').click()`);
    await sleep(500);
    await js(`document.getElementById('btnCapture').click()`);
    await sleep(500);
    await setVal('#capTitle', '丢弃测试');
    await setVal('#capPos', '白底厨房小家电，干净台面');
    await setVal('#capMExtraText', '丢弃这条时，它带的文件也要清掉');
    nextOpen = [F.drop];
    await js(`document.querySelector('#capExtraPool .extra-slot.empty').click()`);
    await sleep(700);
    const filesBeforeDropSave = listFilesDir();
    await js(`document.getElementById('capSave').click()`);
    await sleep(800);
    const filesAfterDropSave = listFilesDir();
    const pendingAfterSecond = readDisk().inbox.filter(x => !x.done);
    const dropIb = pendingAfterSecond.find(x => x.title === '丢弃测试') || {};
    check('SECOND_CAPTURE_EXTRA_SAVED', filesBeforeDropSave.length === 3 && filesAfterDropSave.length === 3 && pendingAfterSecond.length === 3 &&
      dropIb.extraText === '丢弃这条时，它带的文件也要清掉' && (dropIb.extraFiles || []).length === 1,
      { files: filesAfterDropSave.length, pending: pendingAfterSecond.length });

    await js(`(() => {
      const item = Array.from(document.querySelectorAll('#inboxList .inbox-item')).find(el => (el.querySelector('b') || {}).textContent === '丢弃测试');
      item.querySelector('[data-act="drop"]').click();
    })()`);
    await sleep(700);
    const filesAfterDrop = listFilesDir();
    const disk4 = readDisk();
    const round3Files = round3.extraFiles.map(f => f.id + f.ext).sort();
    const pendingAfterDrop = disk4.inbox.filter(x => !x.done);
    const droppedOK = pendingAfterDrop.length === 2 && !pendingAfterDrop.some(x => x.title === '丢弃测试') &&
      filesAfterDrop.length === 2 && filesAfterDrop.join('|') === round3Files.join('|') &&
      filesAfterDrop.every(f => fs.readFileSync(path.join(TEST_UD, 'files', f), 'utf8') !== 'drop me');
    check('DISCARD_DRAFT_CLEANS_ITS_EXTRA_COPY', droppedOK, { files: filesAfterDrop, round3Files, pending: pendingAfterDrop.length });

    // ---------- 7. 重载后数据仍在、界面正常 ----------
    await mw.webContents.reload();
    await sleep(1800);
    const reloaded = await js(`(async () => {
      const d = await window.pv.getDB();
      const line = d.lines.find(l => l.title === ${JSON.stringify(CAP_TITLE)});
      const r = line ? d.rounds.find(x => x.line_id === line.id) : null;
      return {
        card: !!document.querySelector('#gallery .card[data-id="' + (line ? line.id : '') + '"]'),
        text: r ? r.extraText : '',
        names: r ? (r.extraFiles || []).map(f => f.name) : []
      };
    })()`);
    check('RELOAD_KEEPS_ROUND_EXTRA', reloaded.card && reloaded.text === CAP_TEXT2 && reloaded.names.join('|') === 'spec-a.pdf|script.md', reloaded);
    // 编辑弹窗里的正 / 负向提示词框同样不低于 350px
    const editHeights = await js(`(async () => {
      document.querySelector('#gallery .card[data-id="l_kettle"]').click();
      await new Promise(r => setTimeout(r, 200));
      document.querySelector('#detail .edit-open-btn').click();
      await new Promise(r => setTimeout(r, 350));
      const box = (id) => { const el = document.getElementById(id); const rc = el.getBoundingClientRect(); return { h: Math.round(rc.height), minH: getComputedStyle(el).minHeight }; };
      const res = { open: !document.getElementById('editMask').hidden, pos: box('edMPos'), neg: box('edMNeg') };
      document.querySelector('#editMask .modal-x').click();
      await new Promise(r => setTimeout(r, 200));
      res.closed = document.getElementById('editMask').hidden;
      return res;
    })()`);
    check('EDIT_PROMPT_BOXES_AT_LEAST_350', editHeights.open && editHeights.closed && editHeights.pos.h >= 350 && editHeights.neg.h >= 350 &&
      editHeights.pos.minH === '350px' && editHeights.neg.minH === '350px', editHeights);
    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));

    console.log(`RESULT passed=${passed} failed=${failed}`);
    console.log('DONE');
    await sleep(200);
    try { cleanDir(SRC_DIR); cleanDir(TEST_UD); } catch (_) {}
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('ERR', e && e.stack || e);
    try { cleanDir(SRC_DIR); } catch (_) {}
    app.exit(1);
  }
});
