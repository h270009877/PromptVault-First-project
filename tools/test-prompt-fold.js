/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.20：正向 / 负向提示词框的折叠功能（快速捕获 + 编辑轮次弹窗，共四处）
   覆盖：折叠按钮位于标签行右上角；点「折叠」只隐藏文本框（内容 / 变量条 / 标签保留），按钮变「展开」；
        再点「展开」恢复原高度（≥350px）且内容不变；负向同理；会话内记住折叠状态（重开弹窗仍折叠）；
        编辑弹窗正向「✂ 送去拆解」与「折叠」并排不重叠；折叠状态下「存为新轮次」仍保存完整正向词；无控制台报错 */
const electron = require('electron');
const { app } = electron;
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-fold');
const OUT = path.join(__dirname, '..', 'preview');
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try { if (e.isDirectory()) { cleanDir(p); fs.rmdirSync(p); } else { fs.unlinkSync(p); } } catch (_) {}
  }
}
cleanDir(TEST_UD);
app.setPath('userData', TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 自检隔离：不让启动 8 秒后的自动收件去扫真实共享目录
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 180000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
    await sleep(700);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);

    // ================= A. 快速捕获弹窗 =================
    await js(`document.getElementById('btnCapture').click()`);
    await sleep(650);

    const initial = await js(`(() => {
      const info = (id) => {
        const ta = document.getElementById(id);
        const btn = document.querySelector('.fold-btn[data-fold="' + id + '"]');
        const fld = ta.closest('.fld');
        const line = btn ? btn.closest('.fld-line') : null;
        if (!btn || !ta || !fld) return { missing: true, id };
        const br = btn.getBoundingClientRect(), fr = fld.getBoundingClientRect(), tr = ta.getBoundingClientRect();
        const lr = line ? line.getBoundingClientRect() : null;
        return {
          text: btn.textContent.trim(), expanded: btn.getAttribute('aria-expanded'),
          visible: getComputedStyle(ta).display !== 'none' && tr.height > 0,
          h: Math.round(tr.height),
          btnRightGap: Math.round(fr.right - br.right),
          btnAboveText: br.bottom <= tr.top + 2,
          sameLineAsLabel: lr ? (br.top >= lr.top - 3 && br.bottom <= lr.bottom + 3) : false,
          onRightHalf: br.left > fr.left + fr.width / 2,
        };
      };
      return { open: !document.getElementById('captureMask').hidden, pos: info('capPos'), neg: info('capNeg') };
    })()`);
    check('CAP_FOLD_BUTTONS_PRESENT', initial.open && !initial.pos.missing && !initial.neg.missing &&
      initial.pos.text === '折叠' && initial.pos.expanded === 'true' && initial.neg.text === '折叠' && initial.neg.expanded === 'true',
      { pos: initial.pos, neg: initial.neg });
    const topRightOk = (x) => x && !x.missing && x.visible && x.h >= 350 && x.btnAboveText && x.sameLineAsLabel &&
      x.onRightHalf && x.btnRightGap >= 0 && x.btnRightGap <= 4;
    check('CAP_FOLD_BUTTONS_TOP_RIGHT', topRightOk(initial.pos) && topRightOk(initial.neg), { pos: initial.pos, neg: initial.neg });

    // 正向填入象形文字后折叠：只隐藏文本框，值 / 变量条 / 标签 / 负向框保留
    await js(`(() => { const t = document.getElementById('capPos'); t.value = '一只橘猫趴在窗台上，柔和的晨光，{{产品}} 特写'; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const folded = await js(`(async () => {
      const btn = document.querySelector('.fold-btn[data-fold="capPos"]');
      btn.click();
      await new Promise(r => setTimeout(r, 130));
      const ta = document.getElementById('capPos');
      const fld = ta.closest('.fld');
      const bar = fld.querySelector('.var-bar');
      const tag = fld.querySelector('.fld-line > span');
      return {
        display: getComputedStyle(ta).display,
        h: Math.round(ta.getBoundingClientRect().height),
        cls: fld.classList.contains('prompt-folded'),
        value: ta.value,
        btnText: btn.textContent.trim(), aria: btn.getAttribute('aria-expanded'),
        barVisible: !!bar && bar.getBoundingClientRect().height > 0 && getComputedStyle(bar).display !== 'none',
        tagVisible: !!tag && tag.getBoundingClientRect().height > 0,
        negH: Math.round(document.getElementById('capNeg').getBoundingClientRect().height),
      };
    })()`);
    check('CAP_POS_FOLD_HIDES_ONLY_TEXTAREA', folded.display === 'none' && folded.h === 0 && folded.cls &&
      folded.value.indexOf('一只橘猫') === 0 && folded.value.indexOf('{{产品}}') > 0 &&
      folded.btnText === '展开' && folded.aria === 'false' && folded.barVisible && folded.tagVisible && folded.negH >= 350, folded);
    await sleep(350);
    await shoot(mw, '49-提示词框折叠-快速捕获正向折叠负向展开.png');

    // 展开正向恢复；再折叠负向
    const after = await js(`(async () => {
      const posBtn = document.querySelector('.fold-btn[data-fold="capPos"]');
      posBtn.click();
      await new Promise(r => setTimeout(r, 120));
      const pos = document.getElementById('capPos');
      const posBack = {
        visible: getComputedStyle(pos).display !== 'none', h: Math.round(pos.getBoundingClientRect().height),
        value: pos.value, btnText: posBtn.textContent.trim(), aria: posBtn.getAttribute('aria-expanded'),
        cls: pos.closest('.fld').classList.contains('prompt-folded'),
      };
      const negBtn = document.querySelector('.fold-btn[data-fold="capNeg"]');
      const neg = document.getElementById('capNeg');
      negBtn.click();
      await new Promise(r => setTimeout(r, 120));
      const negFold = {
        display: getComputedStyle(neg).display, h: Math.round(neg.getBoundingClientRect().height),
        btnText: negBtn.textContent.trim(), aria: negBtn.getAttribute('aria-expanded'),
        cls: neg.closest('.fld').classList.contains('prompt-folded'),
        labelVisible: neg.closest('.fld').querySelector('.fld-line > span').getBoundingClientRect().height > 0,
        posH: Math.round(pos.getBoundingClientRect().height),
      };
      return { posBack, negFold };
    })()`);
    check('CAP_POS_UNFOLD_RESTORES', after.posBack.visible && after.posBack.h >= 350 && !after.posBack.cls &&
      after.posBack.btnText === '折叠' && after.posBack.aria === 'true' && after.posBack.value.indexOf('{{产品}}') > 0, after.posBack);
    check('CAP_NEG_FOLD_HIDES_ONLY_TEXTAREA', after.negFold.display === 'none' && after.negFold.h === 0 && after.negFold.cls &&
      after.negFold.btnText === '展开' && after.negFold.aria === 'false' && after.negFold.labelVisible && after.negFold.posH >= 350, after.negFold);

    await js(`document.querySelector('.fold-btn[data-fold="capNeg"]').click()`);
    await sleep(150);
    const capNegBack = await js(`(() => { const neg = document.getElementById('capNeg'); const btn = document.querySelector('.fold-btn[data-fold="capNeg"]'); return { visible: getComputedStyle(neg).display !== 'none', h: Math.round(neg.getBoundingClientRect().height), btnText: btn.textContent.trim() }; })()`);
    check('CAP_NEG_UNFOLD_RESTORES', capNegBack.visible && capNegBack.h >= 350 && capNegBack.btnText === '折叠', capNegBack);

    // 会话内记住：折叠正向 → 取消关闭 → 重开仍折叠
    await js(`document.querySelector('.fold-btn[data-fold="capPos"]').click()`);
    await sleep(120);
    await js(`document.querySelector('#captureMask [data-close="captureMask"]').click()`);
    await sleep(350);
    await js(`document.getElementById('btnCapture').click()`);
    await sleep(550);
    const remembered = await js(`(() => {
      const ta = document.getElementById('capPos'); const btn = document.querySelector('.fold-btn[data-fold="capPos"]');
      return { open: !document.getElementById('captureMask').hidden, display: getComputedStyle(ta).display, h: Math.round(ta.getBoundingClientRect().height), btnText: btn.textContent.trim(), negVisible: getComputedStyle(document.getElementById('capNeg')).display !== 'none' };
    })()`);
    check('FOLD_STATE_REMEMBERED_IN_SESSION', remembered.open && remembered.display === 'none' && remembered.h === 0 &&
      remembered.btnText === '展开' && remembered.negVisible, remembered);
    await js(`document.querySelector('.fold-btn[data-fold="capPos"]').click()`);
    await sleep(120);
    await js(`document.querySelector('#captureMask [data-close="captureMask"]').click()`);
    await sleep(350);

    // ================= B. 编辑轮次弹窗 =================
    const prevDisk = require('./_disk').readDiskDB(TEST_UD);
    const prevRoundIds = new Set(prevDisk.rounds.filter((r) => r.line_id === 'l_kettle').map((r) => r.id));

    const editOpen = await js(`(async () => {
      document.querySelector('#detail .edit-open-btn').click();
      await new Promise(r => setTimeout(r, 380));
      const info = (id) => {
        const ta = document.getElementById(id);
        const btn = document.querySelector('.fold-btn[data-fold="' + id + '"]');
        const fld = ta.closest('.fld');
        const line = btn ? btn.closest('.fld-line') : null;
        if (!btn || !ta || !fld) return { missing: true, id };
        const br = btn.getBoundingClientRect(), fr = fld.getBoundingClientRect(), tr = ta.getBoundingClientRect();
        const lr = line ? line.getBoundingClientRect() : null;
        return {
          text: btn.textContent.trim(), expanded: btn.getAttribute('aria-expanded'),
          visible: getComputedStyle(ta).display !== 'none' && tr.height > 0, h: Math.round(tr.height),
          btnAboveText: br.bottom <= tr.top + 2,
          sameLineAsLabel: lr ? (br.top >= lr.top - 3 && br.bottom <= lr.bottom + 3) : false,
          onRightHalf: br.left > fr.left + fr.width / 2,
          btnRightGap: Math.round(fr.right - br.right),
        };
      };
      const posB = document.querySelector('.fold-btn[data-fold="edMPos"]').getBoundingClientRect();
      const sp = document.querySelector('#editMask [data-act="ed-to-splitter"]'); const spB = sp ? sp.getBoundingClientRect() : null;
      const overlap = spB ? !(posB.right <= spB.left || posB.left >= spB.right || posB.bottom <= spB.top || posB.top >= spB.bottom) : true;
      return {
        open: !document.getElementById('editMask').hidden, pos: info('edMPos'), neg: info('edMNeg'),
        splitterKept: !!sp && spB.width > 0, noOverlap: !overlap,
        sameRow: spB ? Math.abs((spB.top + spB.bottom) / 2 - (posB.top + posB.bottom) / 2) <= 2 : false,
      };
    })()`);
    check('EDIT_FOLD_BUTTONS_PRESENT', editOpen.open && !editOpen.pos.missing && !editOpen.neg.missing &&
      editOpen.pos.text === '折叠' && editOpen.neg.text === '折叠', { pos: editOpen.pos, neg: editOpen.neg });
    check('EDIT_FOLD_BUTTONS_TOP_RIGHT', topRightOk(editOpen.pos) && topRightOk(editOpen.neg), { pos: editOpen.pos, neg: editOpen.neg });
    check('EDIT_SPLITTER_BUTTON_KEPT', editOpen.splitterKept && editOpen.noOverlap && editOpen.sameRow,
      { splitterKept: editOpen.splitterKept, noOverlap: editOpen.noOverlap, sameRow: editOpen.sameRow });

    const LONG_POS = '一名模特站在落地窗前，身穿米色风衣，双手插兜，柔和晨光，50mm 人像摄影，高端质感';
    await js(`(() => { const t = document.getElementById('edMPos'); t.value = ${JSON.stringify(LONG_POS)}; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const editFold = await js(`(async () => {
      document.querySelector('.fold-btn[data-fold="edMPos"]').click();
      document.querySelector('.fold-btn[data-fold="edMNeg"]').click();
      await new Promise(r => setTimeout(r, 150));
      const pos = document.getElementById('edMPos'), neg = document.getElementById('edMNeg');
      const pBtn = document.querySelector('.fold-btn[data-fold="edMPos"]'), nBtn = document.querySelector('.fold-btn[data-fold="edMNeg"]');
      return {
        posDisplay: getComputedStyle(pos).display, negDisplay: getComputedStyle(neg).display,
        posH: Math.round(pos.getBoundingClientRect().height), negH: Math.round(neg.getBoundingClientRect().height),
        posValue: pos.value, negValue: neg.value,
        pText: pBtn.textContent.trim(), nText: nBtn.textContent.trim(),
        pAria: pBtn.getAttribute('aria-expanded'), nAria: nBtn.getAttribute('aria-expanded'),
        pCls: pos.closest('.fld').classList.contains('prompt-folded'), nCls: neg.closest('.fld').classList.contains('prompt-folded'),
        splitterVisible: document.querySelector('#editMask [data-act="ed-to-splitter"]').getBoundingClientRect().width > 0,
        posLabel: pos.closest('.fld').querySelector('.fld-line > span').getBoundingClientRect().height > 0,
        negLabel: neg.closest('.fld').querySelector('.fld-line > span').getBoundingClientRect().height > 0,
      };
    })()`);
    check('EDIT_POS_FOLD_KEEPS_VALUE', editFold.posDisplay === 'none' && editFold.posH === 0 && editFold.pCls &&
      editFold.posValue === LONG_POS && editFold.pText === '展开' && editFold.pAria === 'false' &&
      editFold.splitterVisible && editFold.posLabel, editFold);
    check('EDIT_NEG_FOLD_HIDES_ONLY_TEXTAREA', editFold.negDisplay === 'none' && editFold.negH === 0 && editFold.nCls &&
      editFold.nText === '展开' && editFold.nAria === 'false' && editFold.negLabel, editFold);

    await js(`document.getElementById('edMPos').closest('.fld').scrollIntoView({ block: 'start' })`);
    await sleep(450);
    await shoot(mw, '50-提示词框折叠-编辑弹窗正负均折叠.png');

    // 折叠状态下保存新轮次：写盘的正向词仍是完整内容
    await js(`document.getElementById('edSaveNew').click()`);
    await sleep(1000);
    const disk = require('./_disk').readDiskDB(TEST_UD);
    const newRounds = disk.rounds.filter((r) => r.line_id === 'l_kettle' && !prevRoundIds.has(r.id));
    const saved = newRounds[newRounds.length - 1] || {};
    // 存为新轮次后弹窗会载入新轮次并保持打开（与既有行为一致）；再关掉重开验证状态记忆
    const afterSave = await js(`({ open: !document.getElementById('editMask').hidden, title: document.getElementById('edModalTitle').textContent })`);
    check('SAVE_WHILE_FOLDED_SAVES_FULL_TEXT', newRounds.length === 1 && saved.pos === LONG_POS && afterSave.open && /R\d+/.test(afterSave.title),
      { newCount: newRounds.length, same: saved.pos === LONG_POS, n: saved.n, afterSave });
    await js(`document.querySelector('#editMask [data-close="editMask"]').click()`);
    await sleep(350);

    // 重开编辑弹窗：折叠状态仍在（会话内记住）；展开后恢复高度
    const reopen = await js(`(async () => {
      document.querySelector('#detail .edit-open-btn').click();
      await new Promise(r => setTimeout(r, 400));
      const pos = document.getElementById('edMPos'); const neg = document.getElementById('edMNeg');
      const pBtn = document.querySelector('.fold-btn[data-fold="edMPos"]'), nBtn = document.querySelector('.fold-btn[data-fold="edMNeg"]');
      const before = { display: getComputedStyle(pos).display, pText: pBtn.textContent.trim(), nText: nBtn.textContent.trim() };
      pBtn.click(); nBtn.click();
      await new Promise(r => setTimeout(r, 150));
      const after = {
        posVisible: getComputedStyle(pos).display !== 'none', negVisible: getComputedStyle(neg).display !== 'none',
        posH: Math.round(pos.getBoundingClientRect().height), negH: Math.round(neg.getBoundingClientRect().height),
        pText: pBtn.textContent.trim(), nText: nBtn.textContent.trim(),
        posValue: pos.value,
      };
      document.querySelector('#editMask [data-close="editMask"]').click();
      await new Promise(r => setTimeout(r, 250));
      after.closed = document.getElementById('editMask').hidden;
      return { before, after };
    })()`);
    check('EDIT_FOLD_STATE_REMEMBERED', reopen.before.display === 'none' && reopen.before.pText === '展开' && reopen.before.nText === '展开', reopen.before);
    check('EDIT_UNFOLD_RESTORES', reopen.after.posVisible && reopen.after.negVisible && reopen.after.posH >= 350 &&
      reopen.after.negH >= 350 && reopen.after.pText === '折叠' && reopen.after.nText === '折叠' &&
      reopen.after.posValue === LONG_POS && reopen.after.closed, reopen.after);

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log('RESULT passed=' + passed + ' failed=' + failed);
    console.log('DONE');
  } catch (e) {
    console.log('ERR', (e && e.stack) || e);
  }
  app.exit(0);
});
