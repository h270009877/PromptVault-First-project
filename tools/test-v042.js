/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.4.2：来源链接（快速捕获 / 编辑弹窗 / Inbox 卡片 / 详情只读 / 默认浏览器打开）
   覆盖：
   A. 快速捕获「文字补充」前新增来源模块（输入框 + 最右图标按钮），位置与占位文案正确
   B. 空链接 / 非法协议（javascript: / ftp:）点图标：提示且不调用外部打开；保存也被拦住
   C. 不带协议自动补 https://，点图标把规范化链接交给主进程 openExternal，输入框回写规范链接
   D. 存入 Inbox 后 sourceUrl 落盘；Inbox 卡片显示「来源 ↗」并能直接打开；编辑暂存回显 / 修改后保存
   E. 转为素材包后 R1 带上 sourceUrl；详情「补充」里显示可点的来源链接与图标，点击用默认浏览器打开
   F. 编辑弹窗回显来源；改来源「存为新轮次」只影响新轮次、旧轮次保留；非法协议拦住保存；「仅保存本轮修改」原地更新
   G. 回滚携带来源；store 清洗非法值；主进程 openExternal 拒绝 file:// / javascript: 等协议
   H. 全程无控制台报错 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const { readDiskDB } = require('./_disk');

const TEST_UD = tempDir('test-v042-ud');
const SYNC = tempDir('test-v042-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 240000);

const mainMod = require('../src/main.js');
const OUT = path.join(__dirname, '..', 'preview');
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

const SRC1 = 'https://www.xiaohongshu.com/explore/6aa0abc123';
const SRC2 = 'https://example.com/changed';
const SRC3 = 'https://www.xiaohongshu.com/explore/6aa0edit';
const SRC4 = 'https://www.example.org/p/1';
const TITLE = 'v0.4.2 来源测试';

app.whenReady().then(async () => {
  const consoleErrors = [];
  try {
    await sleep(2200);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mw.webContents.on('console-message', (__ce) => {
      const level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0));
      const message = __ce && __ce.message !== undefined ? __ce.message : '';
      if (level >= 2) consoleErrors.push(String(message));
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
        await sleep(80);
      }
      return false;
    };
    const clearToast = () => js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; return true; })()`);
    const setVal = (id, v) => js(`document.getElementById(${JSON.stringify(id)}).value = ${JSON.stringify(v)}`);

    /* ================= A. 快速捕获：来源模块在「文字补充」前面 ================= */
    await js(`document.getElementById('btnCapture').click()`);
    await waitFor(`!document.getElementById('captureMask').hidden`);
    await sleep(280);
    const ui = JSON.parse(await js(`JSON.stringify((() => {
      const fld = document.getElementById('capSourceFld');
      const input = document.getElementById('capMSource');
      const btn = document.getElementById('capSourceOpen');
      const extra = document.getElementById('capExtra');
      const textLbl = document.getElementById('capMExtraText');
      return {
        inExtra: !!fld && extra.contains(fld),
        inputBeforeText: !!(input && (input.compareDocumentPosition(textLbl) & Node.DOCUMENT_POSITION_FOLLOWING)),
        label: fld && fld.querySelector(':scope > span') ? fld.querySelector(':scope > span').textContent : '',
        placeholder: input ? input.placeholder : '',
        hasSvg: !!(btn && btn.querySelector('svg')),
        btnTitle: btn ? btn.title : '',
        btnAfterInput: !!(btn && input && (input.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING)),
      };
    })())`));
    check('CAP_SOURCE_FIELD_BEFORE_TEXT_SUPPLEMENT', ui.inExtra && ui.inputBeforeText && /来源/.test(ui.label) && /文字补充|打开/.test(ui.label), ui);
    check('CAP_SOURCE_INPUT_PLACEHOLDER_AND_ICON', ui.placeholder.indexOf('https://www.xiaohongshu.com/explore/') === 0 && ui.hasSvg && ui.btnAfterInput && /默认浏览器/.test(ui.btnTitle), ui);

    /* ================= B. 空链接 / 非法协议点图标：提示、不打开 ================= */
    await clearToast();
    mainMod.resetLastExternalUrl();
    await js(`document.getElementById('capSourceOpen').click()`);
    await sleep(300);
    const emptyClick = JSON.parse(await js(`JSON.stringify({ toast: document.getElementById('toast').textContent, focused: document.activeElement && document.activeElement.id })`));
    check('SOURCE_EMPTY_CLICK_WARNS_NO_OPEN', /先填来源链接/.test(emptyClick.toast) && mainMod.getLastExternalUrl() === '' && emptyClick.focused === 'capMSource', { toast: emptyClick.toast, focused: emptyClick.focused, last: mainMod.getLastExternalUrl() });

    await setVal('capMSource', 'javascript:alert(1)');
    await clearToast();
    mainMod.resetLastExternalUrl();
    await js(`document.getElementById('capSourceOpen').click()`);
    await sleep(300);
    const badClick = JSON.parse(await js(`JSON.stringify({ toast: document.getElementById('toast').textContent, val: document.getElementById('capMSource').value })`));
    check('SOURCE_JS_SCHEME_REJECTED', /只支持 http/.test(badClick.toast) && mainMod.getLastExternalUrl() === '' && badClick.val === 'javascript:alert(1)', { toast: badClick.toast, last: mainMod.getLastExternalUrl() });

    /* ================= C. 不带协议自动补 https://，点图标打开并回写 ================= */
    await setVal('capMSource', 'www.xiaohongshu.com/explore/6aa0abc123');
    await clearToast();
    mainMod.resetLastExternalUrl();
    await js(`document.getElementById('capSourceOpen').click()`);
    await sleep(380);
    const normClick = JSON.parse(await js(`JSON.stringify({ toast: document.getElementById('toast').textContent, val: document.getElementById('capMSource').value })`));
    check('SOURCE_AUTO_HTTPS_AND_OPEN_EXTERNAL', mainMod.getLastExternalUrl() === SRC1 && normClick.val === SRC1 && /已用默认浏览器打开来源/.test(normClick.toast), { last: mainMod.getLastExternalUrl(), val: normClick.val, toast: normClick.toast });

    // 截图：快速捕获来源模块（填好链接的状态）
    await setVal('capTitle', TITLE);
    await setVal('capPos', '不锈钢电水壶 暖光厨房 商品主图，画面干净通透');
    await setVal('capMSource', SRC1);
    await js(`document.getElementById('capSourceFld').scrollIntoView({ block: 'center' })`);
    await sleep(280);
    await shoot(mw, 'v0.4.2-01-capture-source.png');

    /* ================= D. 非法协议保存被拦住；合法保存落盘 + Inbox 卡片可直接打开 ================= */
    await setVal('capMSource', 'ftp://example.com/a');
    await clearToast();
    await js(`document.getElementById('capSave').click()`);
    await sleep(400);
    const blockedSave = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      return JSON.stringify({
        open: !document.getElementById('captureMask').hidden,
        toast: document.getElementById('toast').textContent,
        hasItem: (d.inbox || []).some(x => x.title === ${JSON.stringify(TITLE)}),
      });
    })()`));
    check('CAP_SAVE_BLOCKS_INVALID_SOURCE', blockedSave.open && /只支持 http/.test(blockedSave.toast) && !blockedSave.hasItem, blockedSave);

    await setVal('capMSource', 'www.xiaohongshu.com/explore/6aa0abc123');
    await clearToast();
    await js(`document.getElementById('capSave').click()`);
    await waitFor(`document.getElementById('captureMask').hidden`, 5000);
    await sleep(450);
    const saved = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const it = (d.inbox || []).find(x => x.title === ${JSON.stringify(TITLE)});
      const btn = document.querySelector('#inboxList .ib-source');
      return JSON.stringify({
        found: !!it, sourceUrl: it ? it.sourceUrl : '',
        btnText: btn ? btn.textContent.trim() : '', btnTitle: btn ? btn.title : '',
        captureHidden: document.getElementById('captureMask').hidden,
      });
    })()`));
    check('CAP_SAVE_STORES_NORMALIZED_SOURCE', saved.found && saved.sourceUrl === SRC1 && saved.captureHidden, { sourceUrl: saved.sourceUrl });
    check('INBOX_CARD_SHOWS_SOURCE_LINK', saved.btnText.indexOf('来源') >= 0 && saved.btnTitle.indexOf(SRC1) >= 0, { text: saved.btnText, title: saved.btnTitle });

    const diskInbox = (readDiskDB(TEST_UD).inbox || []).find((x) => x.title === TITLE);
    check('DISK_INBOX_HAS_SOURCE_URL', !!diskInbox && diskInbox.sourceUrl === SRC1, diskInbox && diskInbox.sourceUrl);

    mainMod.resetLastExternalUrl();
    await clearToast();
    await js(`document.querySelector('#inboxList .ib-source').click()`);
    await sleep(380);
    const cardOpen = JSON.parse(await js(`JSON.stringify({ toast: document.getElementById('toast').textContent, capHidden: document.getElementById('captureMask').hidden })`));
    check('INBOX_CARD_SOURCE_CLICK_OPENS_EXTERNAL', mainMod.getLastExternalUrl() === SRC1 && /已用默认浏览器打开来源/.test(cardOpen.toast) && cardOpen.capHidden, { last: mainMod.getLastExternalUrl(), toast: cardOpen.toast });

    /* ================= 编辑暂存：回显来源 + 修改保存 ================= */
    await js(`document.querySelector('#inboxList [data-act="edit"]').click()`);
    await waitFor(`!document.getElementById('captureMask').hidden`);
    await sleep(300);
    const reopen = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('capModalTitle').textContent,
      source: document.getElementById('capMSource').value,
    })`));
    check('INBOX_EDIT_REOPEN_SHOWS_SOURCE', /编辑暂存/.test(reopen.title) && reopen.source === SRC1, reopen);

    await setVal('capMSource', 'example.com/changed');
    await js(`document.getElementById('capSave').click()`);
    await waitFor(`document.getElementById('captureMask').hidden`, 5000);
    await sleep(450);
    const edited = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const it = (d.inbox || []).find(x => x.title === ${JSON.stringify(TITLE)});
      return JSON.stringify({ count: (d.inbox || []).filter(x => x.title === ${JSON.stringify(TITLE)}).length, sourceUrl: it ? it.sourceUrl : '' });
    })()`));
    check('INBOX_EDIT_UPDATES_SOURCE', edited.count === 1 && edited.sourceUrl === SRC2, edited);

    /* ================= E. 转为素材包：R1 带来源；详情展示可打开 ================= */
    await js(`document.querySelector('#inboxList [data-act="promote"]').click()`);
    const hasDetailSource = await waitFor(`document.querySelector('#detail .d-source-link')`, 8000);
    await sleep(350);
    const promoted = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const line = (d.lines || []).find(l => l.title === ${JSON.stringify(TITLE)});
      const rs = line ? (d.rounds || []).filter(x => x.line_id === line.id).sort((a, b) => a.n - b.n) : [];
      const extra = document.querySelector('#detail .d-extra');
      const link = document.querySelector('#detail .d-source-link');
      const openBtn = document.querySelector('#detail .d-source-open');
      const body = extra ? extra.querySelector('.d-ro-body') : null;
      return JSON.stringify({
        lineId: line ? line.id : '', roundId: rs[0] ? rs[0].id : '',
        count: rs.length, sourceUrl: rs[0] ? rs[0].sourceUrl : '',
        linkInExtra: !!(extra && link && extra.contains(link)),
        linkText: link ? link.textContent.trim() : '',
        hasOpenIcon: !!(openBtn && openBtn.querySelector('svg')),
        sourceBeforeTextBody: !!(link && body && (link.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING)),
        emptyHint: document.querySelector('#detail .d-source-empty') ? document.querySelector('#detail .d-source-empty').textContent : '',
      });
    })()`));
    check('PROMOTE_CARRIES_SOURCE_TO_R1', hasDetailSource && promoted.count === 1 && promoted.sourceUrl === SRC2, { count: promoted.count, source: promoted.sourceUrl });
    check('DETAIL_SHOWS_SOURCE_LINK_AND_ICON', promoted.linkInExtra && promoted.linkText === SRC2 && promoted.hasOpenIcon && promoted.sourceBeforeTextBody && !promoted.emptyHint, promoted);

    const diskLine = (readDiskDB(TEST_UD).lines || []).find((l) => l.title === TITLE);
    const diskRound = diskLine ? (readDiskDB(TEST_UD).rounds || []).find((r) => r.line_id === diskLine.id) : null;
    check('DISK_ROUND_HAS_SOURCE_URL', !!diskRound && diskRound.sourceUrl === SRC2, diskRound && diskRound.sourceUrl);

    mainMod.resetLastExternalUrl();
    await clearToast();
    await js(`document.querySelector('#detail .d-source-link').click()`);
    await sleep(380);
    check('DETAIL_SOURCE_LINK_CLICK_OPENS_EXTERNAL', mainMod.getLastExternalUrl() === SRC2, mainMod.getLastExternalUrl());
    mainMod.resetLastExternalUrl();
    await js(`document.querySelector('#detail .d-source-open').click()`);
    await sleep(380);
    const detailToast = await js(`document.getElementById('toast').textContent`);
    check('DETAIL_SOURCE_ICON_OPENS_EXTERNAL', mainMod.getLastExternalUrl() === SRC2 && /已用默认浏览器打开来源/.test(detailToast), { last: mainMod.getLastExternalUrl(), toast: detailToast });

    await sleep(2600); // 等 toast 淡出再截图
    await js(`document.querySelector('#detail .d-extra').scrollIntoView({ block: 'center' })`);
    await sleep(320);
    await shoot(mw, 'v0.4.2-02-detail-source.png');

    /* ================= F. 编辑弹窗：回显 / 存为新轮次 / 非法拦住 / 仅保存本轮修改 ================= */
    await js(`document.querySelector('#detail .edit-open-btn').click()`);
    await waitFor(`!document.getElementById('editMask').hidden`);
    await sleep(320);
    const edUi = JSON.parse(await js(`JSON.stringify((() => {
      const extra = document.getElementById('edExtra');
      const fld = document.getElementById('edSourceFld');
      const input = document.getElementById('edMSource');
      const btn = document.getElementById('edSourceOpen');
      const text = document.getElementById('edMExtraText');
      return {
        inExtra: !!(extra && fld && extra.contains(fld)),
        value: input ? input.value : '',
        hasSvg: !!(btn && btn.querySelector('svg')),
        beforeText: !!(input && (input.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING)),
      };
    })())`));
    check('EDIT_MODAL_SHOWS_SOURCE_BEFORE_TEXT_SUPPLEMENT', edUi.inExtra && edUi.value === SRC2 && edUi.hasSvg && edUi.beforeText, edUi);
    await js(`document.getElementById('edSourceFld').scrollIntoView({ block: 'center' })`);
    await sleep(250);
    await shoot(mw, 'v0.4.2-03-edit-source.png');

    await setVal('edMSource', 'www.xiaohongshu.com/explore/6aa0edit');
    await js(`document.getElementById('edSaveNew').click()`);
    await sleep(800);
    const newRound = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const line = (d.lines || []).find(l => l.id === ${JSON.stringify(promoted.lineId)});
      const rs = line ? (d.rounds || []).filter(x => x.line_id === line.id).sort((a, b) => a.n - b.n) : [];
      return JSON.stringify(rs.map(r => ({ id: r.id, n: r.n, sourceUrl: r.sourceUrl })));
    })()`));
    check('EDIT_NEW_ROUND_SETS_SOURCE_OLD_KEEPS', newRound.length === 2 && newRound[0].sourceUrl === SRC2 && newRound[1].sourceUrl === SRC3, newRound);

    // 非法协议：拦住保存、弹窗不关、R2 不变
    await setVal('edMSource', 'javascript:alert(1)');
    await clearToast();
    await js(`document.getElementById('edSaveEdit').click()`);
    await sleep(450);
    const badEdit = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const r = (d.rounds || []).find(x => x.id === ${JSON.stringify(newRound[1].id)});
      return JSON.stringify({ open: !document.getElementById('editMask').hidden, toast: document.getElementById('toast').textContent, sourceUrl: r ? r.sourceUrl : '' });
    })()`));
    check('EDIT_SAVE_BLOCKS_INVALID_SOURCE', badEdit.open && /只支持 http/.test(badEdit.toast) && badEdit.sourceUrl === SRC3, badEdit);

    // 仅保存本轮修改：原地更新 R2，不新增轮次；R1 不变
    await setVal('edMSource', 'www.example.org/p/1');
    await js(`document.getElementById('edSaveEdit').click()`);
    await sleep(800);
    const curSave = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const rs = (d.rounds || []).filter(x => x.line_id === ${JSON.stringify(promoted.lineId)}).sort((a, b) => a.n - b.n);
      return JSON.stringify({ count: rs.length, r2: rs[1] ? rs[1].sourceUrl : '', r1: rs[0] ? rs[0].sourceUrl : '' });
    })()`));
    check('EDIT_SAVE_CURRENT_UPDATES_SOURCE_IN_PLACE', curSave.count === 2 && curSave.r2 === SRC4 && curSave.r1 === SRC2, curSave);

    await js(`document.querySelector('#editMask .modal-x').click()`);
    await sleep(350);
    const detailAfter = JSON.parse(await js(`JSON.stringify({ link: (document.querySelector('#detail .d-source-link') || {}).textContent || '' })`));
    check('DETAIL_REFLECTS_UPDATED_SOURCE', detailAfter.link.trim() === SRC4, detailAfter);

    /* ================= G. 回滚携带来源；store 清洗；主进程拒绝非 http(s) ================= */
    const rb = JSON.parse(await js(`(async () => {
      const res = await window.pv.roundRollback(${JSON.stringify(promoted.roundId)});
      const nr = res && res.db ? (res.db.rounds || []).find(x => x.id === res.roundId) : null;
      return JSON.stringify({ roundId: res ? res.roundId : '', n: nr ? nr.n : 0, sourceUrl: nr ? nr.sourceUrl : '' });
    })()`));
    check('ROLLBACK_CARRIES_SOURCE', !!rb.roundId && rb.roundId !== promoted.roundId && rb.n === 3 && rb.sourceUrl === SRC2, rb);

    const clean = JSON.parse(await js(`(async () => {
      const d1 = await window.pv.inboxAdd({ pos: '清洗非法来源', sourceUrl: 'javascript:alert(1)' });
      const i1 = (d1.inbox || []).find(x => x.raw === '清洗非法来源');
      const d2 = await window.pv.inboxAdd({ pos: '清洗无协议来源', sourceUrl: 'example.com/z' });
      const i2 = (d2.inbox || []).find(x => x.raw === '清洗无协议来源');
      return JSON.stringify({ bad: i1 ? i1.sourceUrl : 'missing', fixed: i2 ? i2.sourceUrl : 'missing' });
    })()`));
    check('STORE_CLEANS_INVALID_AND_NORMALIZES_SOURCE', clean.bad === '' && clean.fixed === 'https://example.com/z', clean);

    mainMod.resetLastExternalUrl();
    const badProto = JSON.parse(await js(`(async () => {
      const a = await window.pv.openExternal('file:///C:/Windows/win.ini');
      const b = await window.pv.openExternal('javascript:alert(1)');
      const c = await window.pv.openExternal('');
      return JSON.stringify({ a: a && a.ok, b: b && b.ok, c: c && c.ok });
    })()`));
    check('MAIN_REJECTS_NON_HTTP_SOURCE', badProto.a === false && badProto.b === false && badProto.c === false && mainMod.getLastExternalUrl() === '', { badProto, last: mainMod.getLastExternalUrl() });

    const goodProto = JSON.parse(await js(`(async () => {
      const r = await window.pv.openExternal('HTTP://Example.COM/x');
      return JSON.stringify({ ok: !!(r && r.ok), url: r && r.url });
    })()`));
    check('MAIN_NORMALIZES_AND_ACCEPTS_HTTP', goodProto.ok === true && goodProto.url === 'http://example.com/x' && mainMod.getLastExternalUrl() === 'http://example.com/x', goodProto);

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log('SUMMARY', passed + '/' + (passed + failed));
  } catch (e) {
    console.log('ERR', e && e.stack || e);
    failed++;
  }
  app.exit(failed ? 1 : 0);
});
