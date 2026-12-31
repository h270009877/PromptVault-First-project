/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.15：内嵌「提示词拆解」工具（同窗口 iframe · pvsplitter:// 本地协议）
   覆盖：左侧栏最上方入口；同窗口切换（主区/详情隐藏、侧栏保留、点素材导航返回）；
        详情「✂ 送去拆解」（正向词原文含 {{变量}} 送进拆解台并自动拆解）；拆解台编辑片段实时合并；
        拆解台「回填到编辑框」只填入 #edMPos、不写盘；编辑弹窗「送去拆解」带未保存内容；
        切回素材库再进拆解台（草稿与编辑弹窗未保存内容都不丢）；iframe 重载后草稿从 localStorage 恢复；
        无编辑框时回填退化为复制剪贴板；回填后点「存为新轮次」正常写入；pvsplitter 协议白名单 200/404 与 CSP；
        全程无控制台报错 */
const electron = require('electron');
const { app, clipboard } = electron;
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-splitter');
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
app.setPath('userData', TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 自检隔离：不让启动 8 秒后的自动收件去扫真实共享目录
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 240000);

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readDisk = () => require('./_disk').readDiskDB(TEST_UD);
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
    mw.webContents.on('console-message', (__ce, line, src) => { let level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0)); let msg = __ce && __ce.message !== undefined ? __ce.message : ''; /* v0.3.11 兼容 Electron 45 新签名 */
      if (level >= 3) consoleErrors.push({ msg: String(msg).slice(0, 300), src, line });
    });
    mainMod.showMain();
    await sleep(600);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const getFrame = () => mw.webContents.mainFrame.frames.find((f) => f.url.startsWith('pvsplitter://app/'));
    const fjs = async (code) => {
      const f = getFrame();
      if (!f) throw new Error('splitter frame not found');
      return f.executeJavaScript(code, true);
    };

    // 选中水壶主线最新一轮
    await js(`(function(){ const c = Array.from(document.querySelectorAll('#gallery .card')).find(x => x.textContent.includes('不锈钢电水壶')); if (c) c.click(); })()`);
    await sleep(500);
    await js(`(function(){ const tabs = document.querySelectorAll('#detail .rtab'); if (tabs.length) tabs[tabs.length - 1].click(); })()`);
    await sleep(500);
    const before = await js(`(function(){
      const d = window.pv ? null : null;
      const tabs = document.querySelectorAll('#detail .rtab');
      return { roundId: tabs[tabs.length - 1].dataset.id };
    })()`);
    const disk0 = readDisk();
    const round0 = disk0.rounds.find((r) => r.id === before.roundId);
    const pos0 = String((round0 && round0.pos) || '');

    // ---------- 1. 左侧栏最上方入口 ----------
    const entry = await js(`(function(){
      const sb = document.querySelector('.sidebar');
      const first = sb ? sb.firstElementChild : null;
      const btn = document.getElementById('btnSplitter');
      const detailAct = Array.from(document.querySelectorAll('#detail .d-ro-head .copy-mini')).map(b => b.dataset.act);
      return {
        firstId: first ? first.id : '', btnText: btn ? btn.textContent.replace(/\\s+/g, ' ').trim() : '',
        detailAct, hasPos: !!document.querySelector('#detail .d-block.d-ro .d-ro-body'),
      };
    })()`);
    check('SIDEBAR_ENTRY_AT_TOP', entry.firstId === 'btnSplitter' && entry.btnText.includes('提示词拆解'), entry);
    check('DETAIL_SEND_BTN', entry.detailAct.join(',') === 'to-splitter,copy-pos,copy-neg,copy-params' && entry.detailAct[0] === 'to-splitter', entry.detailAct);

    // ---------- 2. 直接点入口打开（无编辑弹窗） ----------
    await js(`document.getElementById('btnSplitter').click()`);
    await sleep(2200);
    const opened = await js(`(function(){
      const p = document.getElementById('toolPane'), f = document.getElementById('splitterFrame');
      const cs = (sel) => { const el = document.querySelector(sel); return el ? getComputedStyle(el).display : ''; };
      return {
        paneHidden: p.hidden, bodyCls: document.querySelector('.body').className, src: f.src,
        sidebarDisplay: cs('.sidebar'), mainDisplay: cs('.main'), detailDisplay: cs('.detail'),
        btnActive: document.getElementById('btnSplitter').classList.contains('active'),
        navActive: document.querySelectorAll('#nav .nav-item.active').length,
      };
    })()`);
    const frame1 = await fjs(`(function(){
      return { title: document.title, origin: location.origin, api: !!window.PV_SPLITTER_API,
        hasBtn: !!document.getElementById('pvBackfillBtn'), btnText: (document.getElementById('pvBackfillBtn') || {}).textContent || '' };
    })()`);
    check('SPLITTER_VIEW_OPENED', opened.paneHidden === false && /tool-open/.test(opened.bodyCls) && opened.src === 'pvsplitter://app/index.html' &&
      opened.sidebarDisplay !== 'none' && opened.btnActive && opened.navActive === 0,
      { paneHidden: opened.paneHidden, main: opened.mainDisplay, detail: opened.detailDisplay, sidebar: opened.sidebarDisplay });
    check('SPLITTER_EMBEDDED_PAGE', frame1.title.includes('Prompt 拆解台') && frame1.origin === 'pvsplitter://app' && frame1.api && frame1.hasBtn && frame1.btnText.includes('回填到编辑框'), frame1);

    // 点素材导航回到素材库
    await js(`document.querySelector('#nav .nav-item[data-view="all"]').click()`);
    await sleep(400);
    const back1 = await js(`(function(){ const p = document.getElementById('toolPane'); const g = document.getElementById('gallery');
      return { paneHidden: p.hidden, bodyCls: document.querySelector('.body').className, galleryDisplay: getComputedStyle(g).display, btnActive: document.getElementById('btnSplitter').classList.contains('active') }; })()`);
    check('BACK_TO_LIBRARY', back1.paneHidden === true && !/tool-open/.test(back1.bodyCls) && back1.galleryDisplay !== 'none' && back1.btnActive === false, back1);

    // ---------- 3. 详情「✂ 送去拆解」 ----------
    await js(`document.querySelector('#detail .copy-mini[data-act="to-splitter"]').click()`);
    await sleep(900);
    const send = await js(`(function(){
      const em = document.getElementById('editMask'), p = document.getElementById('toolPane');
      return { editHidden: em.hidden, paneHidden: p.hidden, bodyCls: document.querySelector('.body').className, active: (document.querySelector('#detail .rtab.on') || {}).dataset };
    })()`);
    const loaded = await fjs(`(function(){
      const txt = document.getElementById('sourceText').value;
      const api = window.PV_SPLITTER_API;
      const frags = document.querySelectorAll('#fragmentsList .fragment-input').length;
      return { source: txt, merged: api ? api.getMergedText() : '', hasDoc: api ? api.hasDoc() : false, frags };
    })()`);
    check('DETAIL_SEND_OPENS_SPLITTER', send.editHidden === true && send.paneHidden === false && /tool-open/.test(send.bodyCls), send);
    check('DETAIL_SEND_LOADS_RAW_PROMPT', loaded.source === pos0 && loaded.hasDoc === true && loaded.frags > 0 && loaded.merged === pos0,
      { same: loaded.source === pos0, frags: loaded.frags, hasVariables: /\{\{/.test(loaded.source) });
    await shoot(mw, '41-融合-拆解台已载入正向词.png');

    // 在拆解台里改一个片段 → 右侧合并结果实时更新
    const edited = await fjs(`(function(){
      const ta = document.querySelector('#fragmentsList .fragment-input');
      if (!ta) return { ok: false };
      ta.value = ta.value + '，胶片质感';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      const before = ${JSON.stringify(pos0)};
      const merged = window.PV_SPLITTER_API.getMergedText();
      const preview = (document.querySelector('#resultBody .preview-text') || {}).textContent || '';
      return { ok: true, merged, preview, changed: merged !== before, inputVal: ta.value };
    })()`);
    await sleep(200);
    check('SPLITTER_EDIT_MERGES_LIVE', edited.ok && edited.changed && edited.merged.includes('胶片质感') && edited.preview.includes('胶片质感'), edited);
    await sleep(700);

    // 拆解台「回填到编辑框」→ 只填进 #edMPos，不写盘
    await fjs(`document.getElementById('pvBackfillBtn').click()`);
    await sleep(700);
    const afterBackfill = await js(`(function(){
      const em = document.getElementById('editMask'), p = document.getElementById('toolPane');
      return { editHidden: em.hidden, paneHidden: p.hidden, bodyCls: document.querySelector('.body').className,
        posVal: document.getElementById('edMPos').value, title: (document.getElementById('edModalTitle') || {}).textContent || '',
        activeEl: document.activeElement ? document.activeElement.id : '' };
    })()`);
    const disk1 = readDisk();
    check('BACKFILL_FILLS_EDIT_BOX', afterBackfill.paneHidden === true && afterBackfill.editHidden === false && /tool-open/.test(afterBackfill.bodyCls) === false &&
      afterBackfill.posVal === edited.merged && afterBackfill.title.includes('编辑轮次'), { title: afterBackfill.title, active: afterBackfill.activeEl, len: afterBackfill.posVal.length });
    check('BACKFILL_NOT_SAVED', disk1.rounds.length === disk0.rounds.length &&
      String((disk1.rounds.find((r) => r.id === round0.id) || {}).pos) === pos0, { rounds: disk1.rounds.length, orig: disk0.rounds.length });
    await shoot(mw, '42-融合-回填到编辑框未保存.png');

    // ---------- 4. 编辑弹窗「送去拆解」带未保存内容 → 离开再回来草稿仍在 ----------
    const customPos = '一只不锈钢电水壶，放在木质台面，暖光，蒸汽，{{产品}}';
    await js(`(function(){ const ta = document.getElementById('edMPos'); ta.value = ${JSON.stringify(customPos)}; ta.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(150);
    await js(`document.querySelector('#editMask [data-act="ed-to-splitter"]').click()`);
    await sleep(700);
    const send2 = await js(`(function(){ return { editHidden: document.getElementById('editMask').hidden, paneHidden: document.getElementById('toolPane').hidden }; })()`);
    const loaded2 = await fjs(`(function(){ return { source: document.getElementById('sourceText').value, merged: window.PV_SPLITTER_API.getMergedText(), frags: document.querySelectorAll('#fragmentsList .fragment-input').length }; })()`);
    check('EDIT_MODAL_SEND_UNSAVED', send2.editHidden === true && send2.paneHidden === false && loaded2.source === customPos && loaded2.merged === customPos && loaded2.frags > 0, { frags: loaded2.frags, same: loaded2.merged === customPos });

    const edited2 = await fjs(`(function(){
      const ta = document.querySelector('#fragmentsList .fragment-input');
      ta.value = ta.value + '，商业摄影';
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      return { merged: window.PV_SPLITTER_API.getMergedText() };
    })()`);
    await sleep(900);
    const draftStored = await fjs(`(function(){ const raw = localStorage.getItem('prompt-splitter.draft.v1'); return { has: !!raw && raw.length > 20, len: raw ? raw.length : 0 }; })()`);
    check('SPLITTER_DRAFT_SAVED', edited2.merged.includes('商业摄影') && draftStored.has, draftStored);

    // 不点回填，点左侧素材导航离开：拆解台隐藏，编辑弹窗自动恢复（未保存内容仍在）
    await js(`document.querySelector('#nav .nav-item[data-view="all"]').click()`);
    await sleep(450);
    const left = await js(`(function(){
      return { paneHidden: document.getElementById('toolPane').hidden, editHidden: document.getElementById('editMask').hidden,
        posVal: document.getElementById('edMPos').value };
    })()`);
    check('LEAVE_RESTORES_EDIT_MODAL', left.paneHidden === true && left.editHidden === false && left.posVal === customPos, { editHidden: left.editHidden, same: left.posVal === customPos });

    // 再点左侧入口：弹窗再次隐藏，拆解台草稿原样保留
    await js(`document.getElementById('btnSplitter').click()`);
    await sleep(500);
    const reopen = await js(`(function(){ return { editHidden: document.getElementById('editMask').hidden, paneHidden: document.getElementById('toolPane').hidden }; })()`);
    const kept = await fjs(`(function(){ return { source: document.getElementById('sourceText').value, merged: window.PV_SPLITTER_API.getMergedText() }; })()`);
    check('REOPEN_KEEPS_SPLITTER_DRAFT', reopen.editHidden === true && reopen.paneHidden === false && kept.source === customPos && kept.merged.includes('商业摄影'), { editHidden: reopen.editHidden, same: kept.source === customPos });
    await shoot(mw, '43-融合-切回素材库再进拆解台.png');

    // iframe 重载：草稿从 localStorage 恢复
    await js(`document.getElementById('splitterFrame').src = 'pvsplitter://app/index.html'`);
    await sleep(2200);
    const reloaded = await fjs(`(function(){ const api = window.PV_SPLITTER_API; return { source: document.getElementById('sourceText').value, merged: api ? api.getMergedText() : '', hasDoc: api ? api.hasDoc() : false, hasBtn: !!document.getElementById('pvBackfillBtn') }; })()`);
    check('SPLITTER_DRAFT_RESTORED_AFTER_RELOAD', reloaded.hasDoc === true && reloaded.source === customPos && reloaded.merged.includes('商业摄影') && reloaded.hasBtn,
      { hasDoc: reloaded.hasDoc, same: reloaded.source === customPos, mergedLen: reloaded.merged.length });

    // 重载后回填仍可用 → 填回编辑框，再点「存为新轮次」正常写入
    await fjs(`document.getElementById('pvBackfillBtn').click()`);
    await sleep(700);
    const backfill2 = await js(`(function(){ return { editHidden: document.getElementById('editMask').hidden, paneHidden: document.getElementById('toolPane').hidden, posVal: document.getElementById('edMPos').value }; })()`);
    check('BACKFILL_AFTER_RELOAD', backfill2.editHidden === false && backfill2.paneHidden === true && backfill2.posVal === reloaded.merged, { editHidden: backfill2.editHidden, same: backfill2.posVal === reloaded.merged });

    await js(`document.getElementById('edSaveNew').click()`);
    await sleep(1000);
    const disk2 = readDisk();
    const newRound = disk2.rounds.slice().sort((a, b) => (b.created_at || 0) - (a.created_at || 0)).find((r) => r.line_id === round0.line_id && r.id !== round0.id);
    check('SAVE_AFTER_BACKFILL_WORKS', disk2.rounds.length === disk0.rounds.length + 1 && !!newRound && String(newRound.pos).includes('商业摄影'), { rounds: disk2.rounds.length, newN: newRound && newRound.n });

    // ---------- 5. 没有编辑弹窗时回填 → 复制到剪贴板，不切换视图 ----------
    await js(`(function(){ const m = document.getElementById('editMask'); if (!m.hidden) { const x = m.querySelector('[data-close="editMask"]'); if (x) x.click(); } })()`);
    await sleep(350);
    await js(`document.getElementById('btnSplitter').click()`);
    await sleep(500);
    await fjs(`document.getElementById('pvBackfillBtn').click()`);
    await sleep(500);
    const clip = await clipboard.readText();
    const stay = await js(`(function(){ return { paneHidden: document.getElementById('toolPane').hidden, editHidden: document.getElementById('editMask').hidden }; })()`);
    check('BACKFILL_NO_EDITOR_COPIES', clip.includes('商业摄影') && stay.paneHidden === false && stay.editHidden === true, { clipLen: clip.length, paneHidden: stay.paneHidden, editHidden: stay.editHidden });

    // ---------- 5b. 在拆解台里点「快速捕获」：先退回素材库界面，捕获弹窗盖在上面 ----------
    await js(`document.getElementById('btnCapture').click()`);
    await sleep(600);
    const capFromSplitter = await js(`(function(){
      const p = document.getElementById('toolPane'), cm = document.getElementById('captureMask'), em = document.getElementById('editMask');
      return { paneHidden: p.hidden, bodyCls: document.querySelector('.body').className, capHidden: cm.hidden, editHidden: em.hidden,
        galleryDisplay: getComputedStyle(document.getElementById('gallery')).display,
        navActive: document.querySelectorAll('#nav .nav-item.active').length,
        btnActive: document.getElementById('btnSplitter').classList.contains('active') };
    })()`);
    const draftKept = await fjs(`({ merged: window.PV_SPLITTER_API ? window.PV_SPLITTER_API.getMergedText() : '', hasDoc: window.PV_SPLITTER_API ? window.PV_SPLITTER_API.hasDoc() : false })`);
    check('CAPTURE_EXITS_SPLITTER_TO_LIBRARY', capFromSplitter.paneHidden === true && capFromSplitter.capHidden === false &&
      !/tool-open/.test(capFromSplitter.bodyCls) && capFromSplitter.galleryDisplay !== 'none' && capFromSplitter.navActive === 1 &&
      capFromSplitter.btnActive === false && capFromSplitter.editHidden === true, capFromSplitter);
    check('CAPTURE_FROM_SPLITTER_KEEPS_DRAFT', draftKept.hasDoc === true && draftKept.merged.includes('商业摄影'), { hasDoc: draftKept.hasDoc, len: draftKept.merged.length });
    await shoot(mw, '44-修复-拆解台点快速捕获回到素材库.png');
    await js(`document.querySelector('#captureMask [data-close="captureMask"]').click()`);
    await sleep(400);
    const capClosed = await js(`(function(){
      const p = document.getElementById('toolPane');
      return { capHidden: document.getElementById('captureMask').hidden, paneHidden: p.hidden, bodyCls: document.querySelector('.body').className,
        editHidden: document.getElementById('editMask').hidden, galleryDisplay: getComputedStyle(document.getElementById('gallery')).display };
    })()`);
    check('CAPTURE_CANCEL_STAYS_IN_LIBRARY', capClosed.capHidden === true && capClosed.paneHidden === true &&
      !/tool-open/.test(capClosed.bodyCls) && capClosed.editHidden === true && capClosed.galleryDisplay !== 'none', capClosed);

    // ---------- 5c. 编辑弹窗「送去拆解」→ 快速捕获：捕获期间编辑弹窗不叠上来，关闭后放回且未保存内容仍在 ----------
    await js(`document.querySelector('#detail [data-act="open-edit"]').click()`);
    await sleep(500);
    const unsavedPos = '拆解台测试：未保存的正向词 {{产品}}，不要丢';
    await js(`(function(){ const ta = document.getElementById('edMPos'); ta.value = ${JSON.stringify(unsavedPos)}; ta.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await sleep(150);
    await js(`document.querySelector('#editMask [data-act="ed-to-splitter"]').click()`);
    await sleep(600);
    await js(`document.getElementById('btnCapture').click()`);
    await sleep(600);
    const capOverHiddenEdit = await js(`(function(){
      const p = document.getElementById('toolPane'), cm = document.getElementById('captureMask'), em = document.getElementById('editMask');
      return { paneHidden: p.hidden, bodyCls: document.querySelector('.body').className, capHidden: cm.hidden, editHidden: em.hidden,
        galleryDisplay: getComputedStyle(document.getElementById('gallery')).display };
    })()`);
    check('CAPTURE_HIDES_EDIT_UNDER_IT', capOverHiddenEdit.paneHidden === true && capOverHiddenEdit.capHidden === false &&
      capOverHiddenEdit.editHidden === true && !/tool-open/.test(capOverHiddenEdit.bodyCls) && capOverHiddenEdit.galleryDisplay !== 'none', capOverHiddenEdit);
    await js(`document.querySelector('#captureMask [data-close="captureMask"]').click()`);
    await sleep(450);
    const editBack = await js(`(function(){
      const em = document.getElementById('editMask'), p = document.getElementById('toolPane');
      return { editHidden: em.hidden, paneHidden: p.hidden, capHidden: document.getElementById('captureMask').hidden, posVal: document.getElementById('edMPos').value };
    })()`);
    check('CAPTURE_CANCEL_RESTORES_UNSAVED_EDIT', editBack.editHidden === false && editBack.capHidden === true &&
      editBack.paneHidden === true && editBack.posVal === unsavedPos, { editHidden: editBack.editHidden, same: editBack.posVal === unsavedPos });
    // 收尾：关掉编辑弹窗回到素材库，供后面协议/报错检查
    await js(`document.querySelector('#editMask [data-close="editMask"]').click()`);
    await sleep(350);

    // ---------- 6. pvsplitter 协议白名单与 CSP ----------
    const sess = mw.webContents.session;
    const rIndex = await sess.fetch('pvsplitter://app/index.html');
    const csp = rIndex.headers.get('content-security-policy') || '';
    const rDeny1 = await sess.fetch('pvsplitter://app/package.json');
    const rDeny2 = await sess.fetch('pvsplitter://app/..%2Fmain.js');
    const rDeny3 = await sess.fetch('pvsplitter://other/index.html');
    check('PROTOCOL_WHITELIST_CSP', rIndex.status === 200 && /script-src 'self'/.test(csp) && !/frame-ancestors/i.test(csp) &&
      (rIndex.headers.get('content-type') || '').includes('text/html') &&
      rDeny1.status === 404 && rDeny2.status === 404 && rDeny3.status === 404,
      { index: rIndex.status, deny: [rDeny1.status, rDeny2.status, rDeny3.status], cspHasScriptSelf: /script-src 'self'/.test(csp) });

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));

    console.log('RESULT passed=' + passed + ' failed=' + failed);
    console.log('DONE');
  } catch (e) {
    console.log('ERR', (e && e.stack) || e);
  }
  app.exit(0);
});
