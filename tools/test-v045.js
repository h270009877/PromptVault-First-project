/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.4.5：分组收集（标题栏入口 + 剪贴板盒子池）
   覆盖：
   A. 纯逻辑 collect-core：网址识别（http/https、www.、裸域名；排除句子/空格/版本号/空）、分类优先级、文字池空位
   B. 版本 0.4.5 / 标题栏入口位置 / 盒子池结构（四行：成品图 8 格 + 完成、附图片 8 格、文字 3 格、链接 1 格 + 录入词库）
   C. 真实剪贴板监听（Electron 45 clipboard）：打开前旧内容不误收；文字按顺序进 1/2/3 格；满后不覆盖；
      链接进第 4 行且不占文字格、新链接覆盖旧的；图片进成品图池；完成按钮切换（可撤回）；
      关闭盒子池即暂停监听、已收内容保留；图片满 8 格 / 附图片满 8 格不硬塞；× 清空后下一段文字优先补空位
   D. 录入词库：图片存入素材库 → 快速捕获自动填入成品图 3 / 附图片 2 / 正向 / 负向 / 文字补充 / 来源；
      关闭快速捕获不丢盒子池；保存成功后盒子池清空并落盘；图片顺序与池子归属一一对应；无控制台报错 */
const { app, clipboard, ClipboardItem, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const { readDiskDB } = require('./_disk');
const C = require('../src/renderer/collect-core.js');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v045-ud');
const SYNC = tempDir('test-v045-sync');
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
async function shoot(win, name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name), img.toPNG());
  console.log('shot', name, JSON.stringify(img.getSize()));
}

/* 测试用的剪贴板图片：把种子缩略图缩到 220px 再编码成 PNG（体积小、截图看得清） */
const IMG_KEYS = ['airfryer', 'blender', 'coffee', 'kettle-v1', 'kettle-v2', 'lamp'];
const PNG_CACHE = {};
function pngOf(key) {
  if (PNG_CACHE[key]) return PNG_CACHE[key];
  const p = path.join(ROOT, 'assets', 'seed', 'thumbs', key + '.jpg');
  const ni = nativeImage.createFromPath(p).resize({ width: 220, quality: 'good' });
  PNG_CACHE[key] = ni.toPNG();
  return PNG_CACHE[key];
}
async function copyText(text) { await clipboard.writeText(String(text)); }
async function copyImage(key) {
  const png = pngOf(key);
  const ci = new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) });
  await clipboard.write([ci]);
}

/* ================= A. 纯逻辑 collect-core ================= */
const URL_OK = ['https://www.xiaohongshu.com/explore/6aa0f3c1', 'http://example.com/a?b=1#c', 'www.example.com/p/9', 'xiaohongshu.com/explore/abc', 'example.cn'];
const URL_BAD = ['', '   ', '水印，文字，变形', '看看这个 https://example.com', 'https://example.com/a b', 'v1.2', 'http://', 'www.', 'abc.123', 'foo@bar.com', 'https://例子', 'line1\nhttps://example.com'];
check('CORE_URL_ACCEPT', URL_OK.every((s) => C.isUrlText(s) === true), URL_OK.filter((s) => !C.isUrlText(s)));
check('CORE_URL_REJECT', URL_BAD.every((s) => C.isUrlText(s) === false), URL_BAD.filter((s) => C.isUrlText(s)));
check('CORE_URL_TRIMMED', C.isUrlText('  https://example.com/x  ') === true && C.isUrlText(' www.example.com ') === true);
check('CORE_CLASSIFY_PRIORITY', C.classifyClip({ hasImage: true, text: 'https://example.com' }) === 'image'
  && C.classifyClip({ hasImage: false, text: 'https://example.com/x' }) === 'link'
  && C.classifyClip({ hasImage: false, text: '普通的一段文字' }) === 'text'
  && C.classifyClip({ hasImage: false, text: '   ' }) === 'none', null);
check('CORE_TEXT_SLOT_FIRST_EMPTY', C.firstEmptyTextSlot([null, null, null]) === 0
  && C.firstEmptyTextSlot(['a', null, null]) === 1
  && C.firstEmptyTextSlot(['a', 'b', null]) === 2
  && C.firstEmptyTextSlot(['a', 'b', 'c']) === -1
  && C.firstEmptyTextSlot(['a', '', 'c']) === 1, null);
check('CORE_LIMITS', C.ROW_SIZE === 8 && C.MAX_ROWS === 8 && C.MAX_OUT === 64 && C.MAX_REF === 64 && C.TEXT_SLOTS === 3 && C.LINK_MAX === 2048 && C.ROLES.length === 3 && C.poolRows(0) === 1 && C.poolRows(7) === 1 && C.poolRows(8) === 2 && C.poolRows(16) === 3 && C.poolRows(64) === 8 && C.poolSlots(8) === 16, [C.ROW_SIZE, C.MAX_OUT, C.MAX_REF, C.TEXT_SLOTS]);

const T1 = '复古烤面包机，陶土色机身，奶油风厨房，晨光斜照，台面有面包屑，电商主图，32K 高清';
const T2 = '水印，文字，变形，多余手指，低清晰度';
const T3 = '客户想保留旋钮上的刻度细节，下一轮试试暖光版本';
const LINK1 = 'https://www.xiaohongshu.com/explore/6aa0f3c1000000002a02b1c4';
const LINK2 = 'www.example.com/p/9';
const TITLE = 'v0.4.5 分组收集测试';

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
        await sleep(70);
      }
      return false;
    };
    const waitMain = async (fn, want, ms = 3000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        try { if (!!fn() === !!want) return true; } catch (_) {}
        await sleep(60);
      }
      return false;
    };
    const clearToast = () => js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; return true; })()`);
    const setVal = (id, v) => js(`document.getElementById('${id}').value = ${JSON.stringify(v)}`);
    const toastText = () => js(`document.getElementById('toast').textContent`);
    const cnt = (sel) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
    const txtState = async () => JSON.parse(await js(`JSON.stringify(Array.from(document.querySelectorAll('#collectTxtStack .collect-tslot')).map((el) => ({ role: el.querySelector('.collect-trole b').textContent, text: el.querySelector('.collect-ttxt').textContent, empty: el.classList.contains('is-empty') })))`));
    const copyAndWaitToast = async (fn, part) => { await clearToast(); await fn(); return waitFor(`document.getElementById('toast').textContent.indexOf(${JSON.stringify(part)}) >= 0`, 4000); };

    /* ================= B. 版本 / 入口 / 结构 ================= */
    const ver = JSON.parse(await js(`JSON.stringify({
      ver: window.__pvDebug.APP_VERSION,
      brand: document.querySelector('.brand-tag').textContent.trim(),
      news: (window.__pvDebug.WHATS_NEW[window.__pvDebug.APP_VERSION] || []).length,
      collectScript: !!window.PVCollect,
    })`));
    check('VERSION_045_AND_WHATS_NEW', ver.ver === PKG.version && ver.brand.indexOf('v' + ver.ver) >= 0 && ver.news >= 3 && ver.collectScript, ver);

    const entry = JSON.parse(await js(`JSON.stringify((() => {
      const btn = document.getElementById('btnCollect');
      if (!btn) return { exists: false };
      const r = btn.getBoundingClientRect();
      const hint = document.querySelector('.tb-right .kbd-hint');
      const hr = hint ? hint.getBoundingClientRect() : null;
      return {
        exists: true, text: btn.textContent.trim(), inTbRight: !!btn.closest('.tb-right'),
        beforeHint: !!(hint && btn.nextElementSibling === hint),
        visible: r.width >= 60 && r.height >= 24, inTitlebar: r.top >= 0 && r.bottom <= 60,
        leftOfHint: !!(hr && r.right <= hr.left + 1),
        gap: hr ? Math.round(hr.left - r.right) : null,
      };
    })())`));
    check('TITLEBAR_COLLECT_ENTRY', entry.exists && entry.text === '分组收集' && entry.inTbRight && entry.beforeHint && entry.visible && entry.inTitlebar && entry.leftOfHint, entry);

    const struct = JSON.parse(await js(`JSON.stringify({
      maskHidden: document.getElementById('collectMask').hidden,
      title: document.querySelector('#collectMask .collect-modal .modal-head b') ? document.querySelector('#collectMask .collect-modal .modal-head b').textContent.trim() : '',
      rows: Array.from(document.querySelectorAll('#collectMask .collect-row .collect-rtitle')).map((x) => x.textContent.trim()),
      roles: Array.from(document.querySelectorAll('#collectMask .collect-trole b')).map((x) => x.textContent.trim()),
      hasLink: !!document.getElementById('collectLink'),
      hasSubmit: !!document.getElementById('collectSubmit') && document.getElementById('collectSubmit').textContent.trim() === '录入词库',
      hasLive: !!document.getElementById('collectLive'),
    })`));
    check('COLLECT_MODAL_STRUCTURE', struct.maskHidden && /剪贴板盒子池/.test(struct.title) && struct.rows.join('/') === '成品图池/附图片池/文字池/链接池' && struct.hasLink && struct.hasSubmit && struct.hasLive, struct);

    /* ================= C. 剪贴板自动分流 ================= */
    // 打开前剪贴板里的旧内容不该被误收
    await copyText('打开盒子池之前就留在剪贴板里的旧文字');
    await sleep(120);
    await js(`document.getElementById('btnCollect').click()`);
    const opened = await waitFor(`!document.getElementById('collectMask').hidden`, 3000);
    const liveOn = await waitFor(`document.getElementById('collectLiveText').textContent === '正在监听剪贴板'`, 3000);
    await sleep(700);
    const watchMain = await waitMain(() => mainMod.isCollectWatching(), true, 2000);
    check('COLLECT_OPEN_AND_WATCHING', opened && liveOn && watchMain, { opened, liveOn, watchMain });
    const roles = JSON.parse(await js(`JSON.stringify(Array.from(document.querySelectorAll('#collectTxtStack .collect-trole')).map((x) => { const b = x.querySelector('b'); return b ? b.textContent.trim() : ''; }))`));
    check('COLLECT_TEXT_ROLES_RENDERED', roles.join('/') === '正向提示词/负向提示词/文字补充', roles);
    const baseIdle = JSON.parse(await js(`JSON.stringify({
      out: document.querySelectorAll('#collectOutGrid .collect-islot.filled').length,
      ref: document.querySelectorAll('#collectRefGrid .collect-islot.filled').length,
      txt: document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length,
      link: document.getElementById('collectLink').value,
      outChildren: document.querySelectorAll('#collectOutGrid > *').length,
      refChildren: document.querySelectorAll('#collectRefGrid > *').length,
      outSlots: document.querySelectorAll('#collectOutGrid .collect-islot').length,
      refSlots: document.querySelectorAll('#collectRefGrid .collect-islot').length,
      doneLast: document.querySelector('#collectOutGrid').lastElementChild.id === 'collectDone',
      doneText: document.getElementById('collectDone').textContent.trim(),
      txtSlots: document.querySelectorAll('#collectTxtStack .collect-tslot').length,
    })`));
    check('COLLECT_LAYOUT_4_ROWS', baseIdle.outChildren === 9 && baseIdle.outSlots === 8 && baseIdle.refChildren === 9 && baseIdle.refSlots === 8 && baseIdle.txtSlots === 3 && baseIdle.doneLast && baseIdle.doneText === '完成', baseIdle);
    check('COLLECT_BASELINE_NOT_CAPTURED', baseIdle.out === 0 && baseIdle.ref === 0 && baseIdle.txt === 0 && baseIdle.link === '', baseIdle);

    // 文字 1 / 2 / 3 按顺序进三格
    await clearToast();
    await copyText(T1);
    const t1ok = await waitFor(`document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length === 1 && document.querySelector('#collectTxtStack .collect-ttxt').textContent.indexOf('复古烤面包机') >= 0`, 4000);
    let ts = await txtState();
    check('TEXT_1_GOES_POSITIVE', t1ok && ts[0].role === '正向提示词' && ts[0].text === T1 && ts[1].empty && ts[2].empty, { ts, toast: await toastText() });

    // 录入词库 → 快速捕获：只带文字，关闭快速捕获后盒子池不丢
    await js(`document.getElementById('collectSubmit').click()`);
    const capOpened1 = await waitFor(`!document.getElementById('captureMask').hidden && document.getElementById('collectMask').hidden`, 4000);
    await sleep(260);
    const firstHandoff = JSON.parse(await js(`JSON.stringify({
      pos: document.getElementById('capPos').value,
      title: document.getElementById('capTitle').value,
      tags: document.querySelectorAll('#capTags .ed-tag').length,
      outFilled: document.querySelectorAll('#capOutPool .pool-slot.filled').length,
      refFilled: document.querySelectorAll('#capPool .pool-slot.filled').length,
      watchOff: false,
    })`));
    const watchOff1 = await waitMain(() => mainMod.isCollectWatching(), false, 2000);
    check('HANDOFF_TEXT_ONLY_PREFILLS_CAPTURE', capOpened1 && firstHandoff.pos === T1 && firstHandoff.title === '' && firstHandoff.tags === 0 && firstHandoff.outFilled === 0 && firstHandoff.refFilled === 0 && watchOff1, firstHandoff);
    await js(`document.querySelector('#captureMask .modal-x[data-close="captureMask"]').click()`);
    await waitFor(`document.getElementById('captureMask').hidden`, 2000);
    await sleep(150);
    await js(`document.getElementById('btnCollect').click()`);
    await waitFor(`!document.getElementById('collectMask').hidden`, 2000);
    await waitFor(`document.getElementById('collectLiveText').textContent === '正在监听剪贴板'`, 3000);
    ts = await txtState();
    check('COLLECT_RETAINED_WHEN_CAPTURE_CLOSED', ts[0].text === T1 && ts[1].empty && ts[2].empty, ts);

    // 继续复制文字 2、3；第 4 段被文字池满拒绝；链接不占文字格
    await clearToast();
    await copyText(T2);
    let ok = await waitFor(`document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length === 2`, 4000);
    ts = await txtState();
    check('TEXT_2_GOES_NEGATIVE', ok && ts[1].role === '负向提示词' && ts[1].text === T2 && ts[0].text === T1, ts);
    await clearToast();
    await copyText(T3);
    ok = await waitFor(`document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length === 3`, 4000);
    ts = await txtState();
    check('TEXT_3_GOES_EXTRA', ok && ts[2].role === '文字补充' && ts[2].text === T3, ts);

    await clearToast();
    await copyText('第四段普通文字不该覆盖任何一格');
    ok = await waitFor(`document.getElementById('toast').textContent.indexOf('文字池 3/3 已满') >= 0`, 3000);
    await sleep(250);
    ts = await txtState();
    check('TEXT_POOL_FULL_REJECTS_WITHOUT_OVERWRITE', ok && ts[0].text === T1 && ts[1].text === T2 && ts[2].text === T3, { ok, ts });

    await clearToast();
    await copyText(LINK1);
    ok = await waitFor(`document.getElementById('collectLink').value === ${JSON.stringify(LINK1)}`, 4000);
    const afterLink1 = await js(`document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length`);
    check('LINK_GOES_TO_LINK_POOL_NOT_TEXT', ok && afterLink1 === 3, { ok, afterLink1, toast: await toastText() });

    await clearToast();
    await copyText(LINK2);
    ok = await waitFor(`document.getElementById('collectLink').value === ${JSON.stringify(LINK2)}`, 4000);
    check('LINK_OVERWRITES_PREVIOUS', ok && /覆盖链接池/.test(await toastText()), { ok, toast: await toastText() });

    // 图片进成品图池：第 1 张、第 2 张；点完成 → 进附图片池；再点已完成撤回 → 再点完成
    await clearToast();
    await copyImage('airfryer');
    ok = await waitFor(`document.querySelectorAll('#collectOutGrid .collect-islot.filled').length === 1`, 4000);
    check('IMAGE_1_GOES_OUT_POOL', ok && (await cnt('#collectRefGrid .collect-islot.filled')) === 0 && (await cnt('#collectTxtStack .collect-tslot:not(.is-empty)')) === 3, { ok, toast: await toastText() });
    await copyImage('blender');
    ok = await waitFor(`document.querySelectorAll('#collectOutGrid .collect-islot.filled').length === 2`, 4000);
    check('IMAGE_2_GOES_OUT_POOL_IN_ORDER', ok && (await js(`document.getElementById('collectChipOut').textContent`)).indexOf('收集中 · 2 张') >= 0, { ok, chip: await js(`document.getElementById('collectChipOut').textContent`) });

    // 完成按钮：点击封口 / 再点撤回
    await clearToast();
    await js(`document.getElementById('collectDone').click()`);
    const finishOn = await waitFor(`document.getElementById('collectDone').textContent.indexOf('已完成') >= 0`, 2000);
    const chipDone = await js(`document.getElementById('collectChipOut').textContent`);
    const refChipOn = await js(`document.getElementById('collectChipRef').textContent`);
    check('FINISH_BUTTON_SEALS_OUT_POOL', finishOn && /已完成 · 2 张/.test(chipDone) && /收集中 · 0 张/.test(refChipOn), { chipDone, refChipOn, toast: await toastText() });
    await clearToast();
    await js(`document.getElementById('collectDone').click()`);
    const undoOk = await waitFor(`document.getElementById('collectDone').textContent.trim() === '完成'`, 2000);
    const chipUndo = await js(`document.getElementById('collectChipOut').textContent`);
    check('FINISH_BUTTON_CAN_UNDO', undoOk && /收集中 · 2 张/.test(chipUndo) && /未开启/.test(await js(`document.getElementById('collectChipRef').textContent`)), { chipUndo, toast: await toastText() });
    await js(`document.getElementById('collectDone').click()`);
    await waitFor(`document.getElementById('collectDone').textContent.indexOf('已完成') >= 0`, 2000);

    // 关闭盒子池 → 暂停监听、内容保留；关窗期间复制的不进池
    await js(`document.querySelector('#collectMask .modal-x').click()`);
    const closed = await waitFor(`document.getElementById('collectMask').hidden`, 2000);
    const watchOffClose = await waitMain(() => mainMod.isCollectWatching(), false, 2500);
    await copyText('关窗期间复制的内容不该被收进来');
    await sleep(750);
    await js(`document.getElementById('btnCollect').click()`);
    await waitFor(`!document.getElementById('collectMask').hidden`, 2000);
    await waitFor(`document.getElementById('collectLiveText').textContent === '正在监听剪贴板'`, 3000);
    await sleep(550);
    const retained = JSON.parse(await js(`JSON.stringify({
      out: document.querySelectorAll('#collectOutGrid .collect-islot.filled').length,
      txt: document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length,
      link: document.getElementById('collectLink').value,
      finished: document.getElementById('collectDone').textContent.indexOf('已完成') >= 0,
    })`));
    check('CLOSE_PAUSES_WATCH_AND_RETAINS_CONTENT', closed && watchOffClose && retained.out === 2 && retained.txt === 3 && retained.link === LINK2 && retained.finished, retained);

    // 清空文字池第 2 格后，下一段文字优先补进第 2 格（负向框）
    await clearToast();
    await js(`document.querySelector('#collectTxtStack [data-collect-clear="text:1"]').click()`);
    await waitFor(`document.querySelectorAll('#collectTxtStack .collect-tslot.is-empty').length === 1`, 2000);
    const clearToastText = await toastText();
    const T2B = '清空负向框后补进来的新负向词';
    await clearToast();
    await copyText(T2B);
    ok = await waitFor(`document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length === 3`, 4000);
    ts = await txtState();
    check('CLEAR_SLOT_THEN_NEXT_TEXT_FILLS_EMPTY_SLOT', ok && ts[0].text === T1 && ts[1].text === T2B && ts[2].text === T3 && /已清空文字池第 2 格/.test(clearToastText), { ts, clearToastText });

    // 兜底：再补回原来的 T2（清空第 2 格后再复制）用于后面的录入断言
    await js(`document.querySelector('#collectTxtStack [data-collect-clear="text:1"]').click()`);
    await waitFor(`document.querySelectorAll('#collectTxtStack .collect-tslot.is-empty').length === 1`, 2000);
    await copyText(T2);
    await waitFor(`document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length === 3`, 4000);

    // 先撤回「已完成」回到「完成」状态，再往成品图池补到 8 张：第 8 张时自动加开第 2 行 8 格
    await js(`document.getElementById('collectDone').click()`);
    await waitFor(`document.getElementById('collectDone').textContent.trim() === '完成'`, 2500);
    for (const k of ['coffee', 'kettle-v1', 'kettle-v2', 'lamp', 'airfryer', 'blender']) {
      const want = await js(`document.querySelectorAll('#collectOutGrid .collect-islot.filled').length`) + 1;
      await copyImage(k);
      await waitFor(`document.querySelectorAll('#collectOutGrid .collect-islot.filled').length === ${want}`, 4000);
    }
    const out8 = await cnt('#collectOutGrid .collect-islot.filled');
    const outGrow8 = JSON.parse(await js(`JSON.stringify({
      slots: document.querySelectorAll('#collectOutGrid .collect-islot').length,
      children: document.querySelectorAll('#collectOutGrid > *').length,
      cue: Array.from(document.querySelectorAll('#collectOutGrid .collect-rowcue')).map((x) => x.textContent),
    })`));
    check('OUT_POOL_GROWS_ROW_AT_8', out8 === 8 && outGrow8.slots === 16 && outGrow8.children === 18 && outGrow8.cue.length === 1 && /第 2 行/.test(outGrow8.cue[0]) && /9–16/.test(outGrow8.cue[0]), { out8, outGrow8 });
    // 未点完成时第 9 张进第 2 行第 1 格（9 号格），不自动切到附图片池
    await clearToast();
    await copyImage('coffee');
    ok = await waitFor(`document.querySelectorAll('#collectOutGrid .collect-islot.filled').length === 9`, 4000);
    const out9num = await js(`(() => { const el = document.querySelectorAll('#collectOutGrid .collect-islot.filled')[8]; return el ? el.querySelector('.collect-ino').textContent : ''; })()`);
    check('OUT_POOL_9TH_GOES_ROW2', ok && out9num === '9' && (await cnt('#collectRefGrid .collect-islot.filled')) === 0, { ok, out9num, ref: await cnt('#collectRefGrid .collect-islot.filled') });

    // 已完成后：图片进附图片池，第 8 张时同样自动加第 2 行，第 9 张进续行
    await js(`document.getElementById('collectDone').click()`);
    await waitFor(`document.getElementById('collectDone').textContent.indexOf('已完成') >= 0`, 2000);
    for (const k of ['kettle-v1', 'kettle-v2']) {
      const want = await js(`document.querySelectorAll('#collectRefGrid .collect-islot.filled').length`) + 1;
      await copyImage(k);
      await waitFor(`document.querySelectorAll('#collectRefGrid .collect-islot.filled').length === ${want}`, 4000);
    }
    check('IMAGES_AFTER_FINISH_GO_TO_REF_POOL', (await cnt('#collectRefGrid .collect-islot.filled')) === 2 && (await cnt('#collectOutGrid .collect-islot.filled')) === 9, null);
    for (const k of ['lamp', 'airfryer', 'blender', 'coffee', 'kettle-v1', 'kettle-v2']) {
      const before = await cnt('#collectRefGrid .collect-islot.filled');
      if (before >= 8) break;
      await copyImage(k);
      await waitFor(`document.querySelectorAll('#collectRefGrid .collect-islot.filled').length === ${before + 1}`, 4000);
    }
    const ref8 = await cnt('#collectRefGrid .collect-islot.filled');
    const refGrow8 = JSON.parse(await js(`JSON.stringify({
      slots: document.querySelectorAll('#collectRefGrid .collect-islot').length,
      children: document.querySelectorAll('#collectRefGrid > *').length,
    })`));
    await clearToast();
    await copyImage('lamp');
    ok = await waitFor(`document.querySelectorAll('#collectRefGrid .collect-islot.filled').length === 9`, 4000);
    const ref9num = await js(`(() => { const el = document.querySelectorAll('#collectRefGrid .collect-islot.filled')[8]; return el ? el.querySelector('.collect-ino').textContent : ''; })()`);
    check('REF_POOL_GROWS_ROW_AT_8_AND_9TH_GOES_ROW2', ref8 === 8 && refGrow8.slots === 16 && refGrow8.children === 18 && ok && ref9num === '9', { ref8, refGrow8, ok, ref9num });

    // 收拾成适合演示 / 截图的干净状态：成品图留前 3 张、附图片留前 2 张（多出来的行自动收回）
    for (let i = 0; i < 6; i++) {
      await js(`(() => { const list = document.querySelectorAll('#collectOutGrid [data-collect-clear^="out:"]'); if (list.length) list[list.length - 1].click(); })()`);
      await sleep(60);
    }
    for (let i = 0; i < 7; i++) {
      await js(`(() => { const list = document.querySelectorAll('#collectRefGrid [data-collect-clear^="ref:"]'); if (list.length) list[list.length - 1].click(); })()`);
      await sleep(60);
    }
    // 清空文字 / 链接，再按顺序装回干净示例
    for (let i = 0; i < 3; i++) {
      await js(`(() => { const el = document.querySelector('#collectTxtStack [data-collect-clear^="text:"]'); if (el) el.click(); })()`);
      await sleep(50);
    }
    await js(`(() => { const el = document.getElementById('collectLinkClear'); if (el && !el.hidden) el.click(); })()`);
    await sleep(120);
    const emptied = JSON.parse(await js(`JSON.stringify({
      out: document.querySelectorAll('#collectOutGrid .collect-islot.filled').length,
      ref: document.querySelectorAll('#collectRefGrid .collect-islot.filled').length,
      txt: document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length,
      link: document.getElementById('collectLink').value,
      sum: document.getElementById('collectSum').textContent,
    })`));
    check('CLEAR_SLOTS_WORK', emptied.out === 3 && emptied.ref === 2 && emptied.txt === 0 && emptied.link === '' && /成品图 3 张/.test(emptied.sum) && /附图片 2 张/.test(emptied.sum), emptied);

    await copyText(T1);
    await waitFor(`document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length === 1`, 4000);
    await copyText(T2);
    await waitFor(`document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length === 2`, 4000);
    await copyText(T3);
    await waitFor(`document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length === 3`, 4000);
    await copyText(LINK1);
    await waitFor(`document.getElementById('collectLink').value === ${JSON.stringify(LINK1)}`, 4000);
    await sleep(300);
    await clearToast();

    // 界面几何 / 截图：盒子池（成品图 3 已完成 · 附图片 2 · 文字 3 · 链接 1）
    const geo = JSON.parse(await js(`JSON.stringify((() => {
      const m = document.querySelector('#collectMask .collect-modal');
      const mr = m.getBoundingClientRect();
      const sub = document.getElementById('collectSubmit').getBoundingClientRect();
      const lk = document.getElementById('collectLink').getBoundingClientRect();
      const rows = Array.from(document.querySelectorAll('#collectMask .collect-row')).map((r) => { const b = r.getBoundingClientRect(); return { top: Math.round(b.top), h: Math.round(b.height) }; });
      return {
        inView: mr.top >= 0 && mr.left >= 0 && mr.bottom <= window.innerHeight + 1 && mr.right <= window.innerWidth + 1,
        w: Math.round(mr.width), h: Math.round(mr.height),
        submitBelowLink: sub.top >= lk.bottom, rows: rows.length,
        rowOrderOk: rows.every((r, i) => i === 0 || r.top > rows[i - 1].top),
        title: document.querySelector('#collectMask .collect-rtitle').textContent.trim(),
      };
    })())`));
    check('COLLECT_MODAL_FITS_AND_ORDERED', geo.inView && geo.submitBelowLink && geo.rows === 4 && geo.rowOrderOk && geo.title === '成品图池', geo);
    const poolState = JSON.parse(await js(`JSON.stringify({
      out: document.querySelectorAll('#collectOutGrid .collect-islot.filled').length,
      ref: document.querySelectorAll('#collectRefGrid .collect-islot.filled').length,
      txt: Array.from(document.querySelectorAll('#collectTxtStack .collect-tslot')).map((el) => el.querySelector('.collect-ttxt').textContent),
      link: document.getElementById('collectLink').value,
      chipOut: document.getElementById('collectChipOut').textContent,
      chipRef: document.getElementById('collectChipRef').textContent,
      chipTxt: document.getElementById('collectChipTxt').textContent,
      chipLink: document.getElementById('collectChipLink').textContent,
      sum: document.getElementById('collectSum').textContent,
      doneText: document.getElementById('collectDone').textContent.trim(),
    })`));
    check('SCREENSHOT_STATE_READY', poolState.out === 3 && poolState.ref === 2 && poolState.txt.join('|') === [T1, T2, T3].join('|') && poolState.link === LINK1 && /已完成 · 3 张/.test(poolState.chipOut) && /收集中 · 2 张/.test(poolState.chipRef) && /已填 3\/3/.test(poolState.chipTxt) && /已填 1\/1/.test(poolState.chipLink) && /成品图 3 张/.test(poolState.sum) && /附图片 2 张/.test(poolState.sum), poolState);
    await sleep(250);
    await shoot(mw, 'v0.4.5-01-collect-box.png');

    /* ================= D. 录入词库 → 快速捕获 → 存入 Inbox ================= */
    await js(`document.getElementById('collectSubmit').click()`);
    const capOpen2 = await waitFor(`!document.getElementById('captureMask').hidden && document.getElementById('collectMask').hidden`, 5000);
    const watchOff2 = await waitMain(() => mainMod.isCollectWatching(), false, 2500);
    await sleep(600);
    const handoff = JSON.parse(await js(`JSON.stringify({
      open: !document.getElementById('captureMask').hidden,
      collectHidden: document.getElementById('collectMask').hidden,
      pos: document.getElementById('capPos').value,
      neg: document.getElementById('capNeg').value,
      extra: document.getElementById('capMExtraText').value,
      source: document.getElementById('capMSource').value,
      title: document.getElementById('capTitle').value,
      tags: document.querySelectorAll('#capTags .ed-tag').length,
      outFilled: document.querySelectorAll('#capOutPool .pool-slot.filled').length,
      refFilled: document.querySelectorAll('#capPool .pool-slot.filled').length,
      outFirst: (() => { const im = document.querySelector('#capOutPool .pool-slot.filled img'); return im ? im.getAttribute('src') : ''; })(),
    })`));
    check('HANDOFF_OPENS_CAPTURE_AND_FILLS_TEXT_LINK', capOpen2 && watchOff2 && handoff.open && handoff.collectHidden && handoff.pos === T1 && handoff.neg === T2 && handoff.extra === T3 && handoff.source === LINK1, { ...handoff, outFirst: undefined });
    check('HANDOFF_FILLS_IMAGE_POOLS', handoff.outFilled === 3 && handoff.refFilled === 2 && handoff.title === '' && handoff.tags === 0, { outFilled: handoff.outFilled, refFilled: handoff.refFilled, title: handoff.title, tags: handoff.tags });
    await sleep(300);
    await shoot(mw, 'v0.4.5-02-collect-capture.png');

    // 保存 Inbox：标题必填照旧；填好标题存入后盒子池清空
    await setVal('capTitle', TITLE);
    await clearToast();
    await js(`document.getElementById('capSave').click()`);
    const savedOk = await waitFor(`document.getElementById('captureMask').hidden`, 8000);
    await andWaitInbox();
    async function andWaitInbox() {
      await waitFor(`document.getElementById('inboxList') && !document.getElementById('inboxList').hidden && document.querySelector('#inboxList .inbox-item')`, 8000);
      await sleep(400);
    }
    const saved = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const it = (d.inbox || []).find((x) => x.title === ${JSON.stringify(TITLE)});
      const nameOf = (id) => { const a = (d.assets || []).find((x) => x.id === id); return a ? a.name : ''; };
      return JSON.stringify({
        found: !!it,
        outIds: it ? (it.outputIds || []) : [],
        refIds: it ? (it.assetIds || []) : [],
        outNames: it ? (it.outputIds || []).map(nameOf) : [],
        refNames: it ? (it.assetIds || []).map(nameOf) : [],
        raw: it ? it.raw : '', neg: it ? it.neg : '', extraText: it ? it.extraText : '', sourceUrl: it ? it.sourceUrl : '',
        tags: it ? it.tags : null,
        toast: document.getElementById('toast').textContent,
      });
    })()`));
    check('CAPTURE_SAVED_FROM_COLLECT', savedOk && saved.found && saved.raw === T1 && saved.neg === T2 && saved.extraText === T3 && saved.sourceUrl === LINK1 && Array.isArray(saved.tags) && saved.tags.length === 0, { ...saved, outIds: saved.outIds.length, refIds: saved.refIds.length });
    check('COLLECT_IMAGES_MAPPED_OUT_3_REF_2_IN_ORDER', saved.outIds.length === 3 && saved.refIds.length === 2 && saved.outNames.join(',') === '分组收集-1.png,分组收集-2.png,分组收集-3.png' && saved.refNames.join(',') === '分组收集-4.png,分组收集-5.png', { outNames: saved.outNames, refNames: saved.refNames });

    const disk = readDiskDB(TEST_UD);
    const diskItem = (disk.inbox || []).find((x) => x.title === TITLE);
    const diskAssets = disk.assets || [];
    const diskIdsOk = diskItem && (diskItem.outputIds || []).length === 3 && (diskItem.assetIds || []).length === 2 && (diskItem.outputIds || []).concat(diskItem.assetIds || []).every((id) => diskAssets.some((a) => a.id === id));
    check('DISK_INBOX_AND_ASSETS_SAVED', !!diskItem && diskItem.raw === T1 && diskItem.neg === T2 && diskItem.extraText === T3 && diskItem.sourceUrl === LINK1 && !!diskIdsOk, diskItem && { title: diskItem.title, outputs: (diskItem.outputIds || []).length, refs: (diskItem.assetIds || []).length });

    // 存入成功后盒子池清空；再打开是干净的空池
    await sleep(200);
    await js(`document.getElementById('btnCollect').click()`);
    await waitFor(`!document.getElementById('collectMask').hidden`, 2500);
    await waitFor(`document.getElementById('collectLiveText').textContent === '正在监听剪贴板'`, 3000);
    await sleep(250);
    const afterSave = JSON.parse(await js(`JSON.stringify({
      out: document.querySelectorAll('#collectOutGrid .collect-islot.filled').length,
      ref: document.querySelectorAll('#collectRefGrid .collect-islot.filled').length,
      txt: document.querySelectorAll('#collectTxtStack .collect-tslot:not(.is-empty)').length,
      link: document.getElementById('collectLink').value,
      doneText: document.getElementById('collectDone').textContent.trim(),
      chipOut: document.getElementById('collectChipOut').textContent,
      chipRef: document.getElementById('collectChipRef').textContent,
      sum: document.getElementById('collectSum').textContent,
    })`));
    check('COLLECT_CLEARED_AFTER_SAVE', afterSave.out === 0 && afterSave.ref === 0 && afterSave.txt === 0 && afterSave.link === '' && afterSave.doneText === '完成' && /收集中 · 0 张/.test(afterSave.chipOut) && /未开启/.test(afterSave.chipRef) && /成品图 0 张/.test(afterSave.sum), afterSave);

    // Esc 也能收起盒子池并暂停监听
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    const escClosed = await waitFor(`document.getElementById('collectMask').hidden`, 2000);
    const escWatchOff = await waitMain(() => mainMod.isCollectWatching(), false, 2500);
    check('ESC_CLOSES_COLLECT_AND_STOPS_WATCH', escClosed && escWatchOff, { escClosed, escWatchOff });

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log('SUMMARY', passed + '/' + (passed + failed));
  } catch (e) {
    console.log('ERR', e && e.stack || e);
    failed++;
  }
  try { await clipboard.writeText(''); } catch (_) {}
  app.exit(failed ? 1 : 0);
});
