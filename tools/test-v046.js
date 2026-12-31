/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.4.6+：分组收集图片池自动加行（每行 8 格，第 8 张起自动加行，最多 8 行 64 格）
   v0.4.7 追加：大图预览左右箭头 + 键盘 ← → 对本轮最终图循环预览、同步右侧详情、编辑图页签切入 */
const { app, clipboard, ClipboardItem, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const { readDiskDB } = require('./_disk');
const C = require('../src/renderer/collect-core.js');
const PKG = require('../package.json');

const ROOT = path.join(__dirname, '..');
const TEST_UD = tempDir('test-v046-ud');
const SYNC = tempDir('test-v046-sync');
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

const IMG_KEYS = ['airfryer', 'blender', 'coffee', 'kettle-v1', 'kettle-v2', 'lamp'];
const PNG_CACHE = new Map();
function pngOf(key, width) {
  const k = key + '@' + width;
  if (PNG_CACHE.has(k)) return PNG_CACHE.get(k);
  const p = path.join(ROOT, 'assets', 'seed', 'thumbs', key + '.jpg');
  const png = nativeImage.createFromPath(p).resize({ width, quality: 'good' }).toPNG();
  PNG_CACHE.set(k, png);
  return png;
}
async function copyImage(i, baseWidth) {
  const png = pngOf(IMG_KEYS[i % IMG_KEYS.length], baseWidth + i);
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([png], { type: 'image/png' }) })]);
}

check('CORE_POOL_ROWS_AND_SLOTS', C.ROW_SIZE === 8 && C.MAX_ROWS === 8 && C.MAX_OUT === 64 && C.MAX_REF === 64
  && C.poolRows(0) === 1 && C.poolRows(7) === 1 && C.poolRows(8) === 2 && C.poolRows(15) === 2
  && C.poolRows(16) === 3 && C.poolRows(24) === 4 && C.poolRows(56) === 8 && C.poolRows(63) === 8
  && C.poolRows(64) === 8 && C.poolRows(80) === 8 && C.poolRows(-5) === 1
  && C.poolSlots(0) === 8 && C.poolSlots(8) === 16 && C.poolSlots(16) === 24 && C.poolSlots(64) === 64, null);

const TITLE = 'v0.4.6 动态加行测试';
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
    const waitMain = async (fn, want, ms = 3000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        try { if (!!fn() === !!want) return true; } catch (_) {}
        await sleep(50);
      }
      return false;
    };
    const clearToast = () => js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; return true; })()`);

    const ver = JSON.parse(await js(`JSON.stringify({
      ver: window.__pvDebug.APP_VERSION,
      brand: document.querySelector('.brand-tag').textContent.trim(),
      news: (window.__pvDebug.WHATS_NEW[window.__pvDebug.APP_VERSION] || []).length,
      core: !!(window.PVCollect && window.PVCollect.poolRows),
    })`));
    check('VERSION_046_AND_CORE_LOADED', ver.ver === PKG.version && ver.brand.indexOf('v' + ver.ver) >= 0 && ver.news >= 3 && ver.core, ver);

    await clearToast();
    await js(`document.getElementById('btnCollect').click()`);
    const opened = await waitFor(`!document.getElementById('collectMask').hidden`, 3000);
    const liveOn = await waitFor(`document.getElementById('collectLiveText').textContent === '正在监听剪贴板'`, 3500);
    await sleep(500);

    // 成品图池：前 8 张 -> 第 8 张时自动多开第 2 行 8 格
    for (let i = 0; i < 8; i++) {
      await copyImage(i, 180);
      const ok = await waitFor(`document.querySelectorAll('#collectOutGrid .collect-islot.filled').length === ${i + 1}`, 4500);
      if (!ok) check('OUT_COPY_' + (i + 1), false, await js(`document.getElementById('toast').textContent`));
    }
    await sleep(180);
    const out8 = JSON.parse(await js(`JSON.stringify((() => {
      const grid = document.getElementById('collectOutGrid');
      const slots = Array.from(grid.querySelectorAll('.collect-islot'));
      const filled = Array.from(grid.querySelectorAll('.collect-islot.filled'));
      const r1 = grid.children[0].getBoundingClientRect();
      const r2 = grid.children[9].getBoundingClientRect();
      return {
        filled: filled.length, slots: slots.length, children: grid.children.length,
        nums: slots.map((x) => x.textContent.replace(/[^0-9]/g, '')).join(','),
        filledNums: filled.map((x) => x.querySelector('.collect-ino').textContent).join(','),
        cue: Array.from(grid.querySelectorAll('.collect-rowcue')).map((x) => x.textContent.trim()),
        doneIndex: Array.from(grid.children).indexOf(document.getElementById('collectDone')),
        row2BelowRow1: r2.top > r1.bottom - 1,
      };
    })())`));
    check('OUT_POOL_HAS_SECOND_ROW_AT_8', opened && liveOn && out8.filled === 8 && out8.slots === 16 && out8.children === 18 && out8.doneIndex === 8
      && out8.nums === '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16' && out8.filledNums === '1,2,3,4,5,6,7,8'
      && out8.cue.length === 1 && /第 2 行/.test(out8.cue[0]) && /9–16/.test(out8.cue[0]) && out8.row2BelowRow1, out8);

    // 第 9 张进第 2 行第 1 格（9 号格）
    await clearToast();
    await copyImage(8, 180);
    const ninth = await waitFor(`document.querySelectorAll('#collectOutGrid .collect-islot.filled').length === 9`, 4500);
    const toast9 = await js(`document.getElementById('toast').textContent`);
    const out9 = JSON.parse(await js(`JSON.stringify((() => {
      const filled = Array.from(document.querySelectorAll('#collectOutGrid .collect-islot.filled'));
      const last = filled[filled.length - 1];
      return { count: filled.length, num: last ? last.querySelector('.collect-ino').textContent : '', slots: document.querySelectorAll('#collectOutGrid .collect-islot').length };
    })())`));
    check('OUT_POOL_9TH_FITS_ROW2', ninth && out9.count === 9 && out9.num === '9' && out9.slots === 16 && /第 9 格/.test(toast9), { out9, toast9 });

    // 删图收行：9→8 仍是 2 行；8→7 收回第 2 行
    await js(`document.querySelector('#collectOutGrid [data-collect-clear="out:8"]').click()`);
    await waitFor(`document.querySelectorAll('#collectOutGrid .collect-islot.filled').length === 8`, 2500);
    const del9 = JSON.parse(await js(`JSON.stringify({ filled: document.querySelectorAll('#collectOutGrid .collect-islot.filled').length, slots: document.querySelectorAll('#collectOutGrid .collect-islot').length, children: document.querySelectorAll('#collectOutGrid > *').length })`));
    await js(`document.querySelector('#collectOutGrid [data-collect-clear="out:7"]').click()`);
    await waitFor(`document.querySelectorAll('#collectOutGrid .collect-islot.filled').length === 7`, 2500);
    const del7 = JSON.parse(await js(`JSON.stringify({ filled: document.querySelectorAll('#collectOutGrid .collect-islot.filled').length, slots: document.querySelectorAll('#collectOutGrid .collect-islot').length, children: document.querySelectorAll('#collectOutGrid > *').length, doneLast: document.getElementById('collectOutGrid').lastElementChild.id === 'collectDone' })`));
    check('OUT_ROWS_COLLAPSE_WHEN_DELETED', del9.filled === 8 && del9.slots === 16 && del9.children === 18
      && del7.filled === 7 && del7.slots === 8 && del7.children === 9 && del7.doneLast, { del9, del7 });

    // 再补两张（第 8、9 张）恢复 2 行状态
    for (const i of [9, 10]) {
      await copyImage(i, 180);
      const want = i === 9 ? 8 : 9;
      await waitFor(`document.querySelectorAll('#collectOutGrid .collect-islot.filled').length === ${want}`, 4500);
    }
    const outBack = JSON.parse(await js(`JSON.stringify({ filled: document.querySelectorAll('#collectOutGrid .collect-islot.filled').length, slots: document.querySelectorAll('#collectOutGrid .collect-islot').length })`));
    check('OUT_POOL_GROWS_BACK_TO_TWO_ROWS', outBack.filled === 9 && outBack.slots === 16, outBack);

    // 点完成 -> 附图片池：第 8 张同样自动加第 2 行，第 9 张进续行
    await clearToast();
    await js(`document.getElementById('collectDone').click()`);
    const finished = await waitFor(`document.getElementById('collectDone').textContent.indexOf('已完成') >= 0`, 2500);
    const chipDone = await js(`document.getElementById('collectChipOut').textContent`);
    check('FINISH_SEALS_OUT_POOL_WITH_9', finished && /已完成 · 9 张/.test(chipDone), { chipDone });

    for (let i = 0; i < 8; i++) {
      await copyImage(i, 260);
      const ok = await waitFor(`document.querySelectorAll('#collectRefGrid .collect-islot.filled').length === ${i + 1}`, 4500);
      if (!ok) check('REF_COPY_' + (i + 1), false, await js(`document.getElementById('toast').textContent`));
    }
    await sleep(180);
    const ref8 = JSON.parse(await js(`JSON.stringify((() => {
      const grid = document.getElementById('collectRefGrid');
      const slots = Array.from(grid.querySelectorAll('.collect-islot'));
      return {
        filled: grid.querySelectorAll('.collect-islot.filled').length, slots: slots.length, children: grid.children.length,
        nums: slots.map((x) => x.textContent.replace(/[^0-9]/g, '')).join(','),
        cue: Array.from(grid.querySelectorAll('.collect-rowcue')).map((x) => x.textContent.trim()),
      };
    })())`));
    check('REF_POOL_HAS_SECOND_ROW_AT_8', ref8.filled === 8 && ref8.slots === 16 && ref8.children === 18
      && ref8.nums === '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16'
      && ref8.cue.length === 1 && /第 2 行/.test(ref8.cue[0]) && /9–16/.test(ref8.cue[0]), ref8);

    await clearToast();
    await copyImage(8, 260);
    const refNinth = await waitFor(`document.querySelectorAll('#collectRefGrid .collect-islot.filled').length === 9`, 4500);
    const toastRef9 = await js(`document.getElementById('toast').textContent`);
    const ref9 = JSON.parse(await js(`JSON.stringify((() => {
      const filled = Array.from(document.querySelectorAll('#collectRefGrid .collect-islot.filled'));
      const last = filled[filled.length - 1];
      return { count: filled.length, num: last ? last.querySelector('.collect-ino').textContent : '', slots: document.querySelectorAll('#collectRefGrid .collect-islot').length, chipRef: document.getElementById('collectChipRef').textContent };
    })())`));
    check('REF_POOL_9TH_FITS_ROW2', refNinth && ref9.count === 9 && ref9.num === '9' && ref9.slots === 16 && /第 9 格/.test(toastRef9) && /收集中 · 9 张/.test(ref9.chipRef), { ref9, toastRef9 });

    await clearToast();
    await sleep(250);
    await js(`(() => { const m = document.querySelector('#collectMask .modal'); if (m) m.scrollTop = 0; return true; })()`);
    await sleep(200);
    const shot = await mw.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, 'v0.4.6-01-collect-rows.png'), shot.toPNG());
    console.log('shot v0.4.6-01-collect-rows.png', JSON.stringify(shot.getSize()));

    // 录入词库：9 成品 + 9 附图 -> 快速捕获（图池 9+9）-> 存入 Inbox
    await clearToast();
    await js(`document.getElementById('collectSubmit').click()`);
    const capOpen = await waitFor(`!document.getElementById('captureMask').hidden && document.getElementById('collectMask').hidden`, 6000);
    const watchOff = await waitMain(() => mainMod.isCollectWatching(), false, 2500);
    await sleep(700);
    const capState = JSON.parse(await js(`JSON.stringify({
      outFilled: document.querySelectorAll('#capOutPool .pool-slot.filled').length,
      refFilled: document.querySelectorAll('#capPool .pool-slot.filled').length,
      outSlots: document.querySelectorAll('#capOutPool .pool-slot').length,
      refSlots: document.querySelectorAll('#capPool .pool-slot').length,
      pos: document.getElementById('capPos').value,
    })`));
    check('HANDOFF_CARRIES_9_PLUS_9_IMAGES', capOpen && watchOff && capState.outFilled === 9 && capState.refFilled === 9 && capState.pos === '', capState);

    await js(`document.getElementById('capPos').value = '自动加行测试正向提示词'; document.getElementById('capTitle').value = ${JSON.stringify(TITLE)}; document.getElementById('capSave').click(); true`);
    const savedHide = await waitFor(`document.getElementById('captureMask').hidden`, 12000);
    let item = null;
    {
      const t0 = Date.now();
      while (Date.now() - t0 < 10000 && !item) {
        item = JSON.parse(await js(`(async () => {
          const d = await window.pv.getDB();
          const x = (d.inbox || []).find((it) => it.title === ${JSON.stringify(TITLE)});
          if (!x) return JSON.stringify(null);
          const nameOf = (id) => { const a = (d.assets || []).find((y) => y.id === id); return a ? a.name : ''; };
          return JSON.stringify({
            outputIds: x.outputIds || [], assetIds: x.assetIds || [],
            outNames: (x.outputIds || []).map(nameOf), refNames: (x.assetIds || []).map(nameOf),
          });
        })()`));
        if (!item) await sleep(200);
      }
    }
    const expectOut = Array.from({ length: 9 }, (_, i) => '分组收集-' + (i + 1) + '.png');
    const expectRef = Array.from({ length: 9 }, (_, i) => '分组收集-' + (i + 10) + '.png');
    check('INBOX_SAVED_9_OUT_AND_9_REF_IN_ORDER', savedHide && !!item && item.outputIds.length === 9 && item.assetIds.length === 9
      && new Set(item.outputIds).size === 9 && new Set(item.assetIds).size === 9
      && item.outNames.join(',') === expectOut.join(',') && item.refNames.join(',') === expectRef.join(','),
      item && { out: item.outNames, ref: item.refNames });

    const disk = readDiskDB(TEST_UD);
    const dItem = (disk.inbox || []).find((x) => x.title === TITLE);
    check('DISK_INBOX_HAS_9_PLUS_9', !!dItem && (dItem.outputIds || []).length === 9 && (dItem.assetIds || []).length === 9, dItem && { out: (dItem.outputIds || []).length, ref: (dItem.assetIds || []).length });

    // 存入成功后盒子池清空并收回 1 行（8 格）
    await sleep(300);
    const cleared = JSON.parse(await js(`JSON.stringify({
      outFilled: document.querySelectorAll('#collectOutGrid .collect-islot.filled').length,
      refFilled: document.querySelectorAll('#collectRefGrid .collect-islot.filled').length,
      outSlots: document.querySelectorAll('#collectOutGrid .collect-islot').length,
      refSlots: document.querySelectorAll('#collectRefGrid .collect-islot').length,
      outChildren: document.querySelectorAll('#collectOutGrid > *').length,
      doneText: document.getElementById('collectDone').textContent.trim(),
      sum: document.getElementById('collectSum').textContent,
    })`));
    check('COLLECT_POOL_CLEARED_AND_COLLAPSED_AFTER_SAVE', cleared.outFilled === 0 && cleared.refFilled === 0 && cleared.outSlots === 8 && cleared.refSlots === 8
      && cleared.outChildren === 9 && cleared.doneText === '完成' && /成品图 0 张/.test(cleared.sum), cleared);

    // ---------- v0.4.7 大图预览左右切换：对本轮「最终图」循环预览 ----------
    // 把刚保存的 9 张成品图 Inbox 条目转为素材包，得到一轮含 9 张最终图的素材包
    const itemId = await js(`(async () => { const d = await window.pv.getDB(); const x = (d.inbox || []).find((it) => it.title === ${JSON.stringify(TITLE)}); return x ? x.id : ''; })()`);
    await js(`document.querySelector('#nav [data-view="inbox"]').click()`);
    const inInbox = await waitFor(`!document.getElementById('inboxList').hidden && !!document.querySelector('#inboxList [data-act="promote"][data-id="${itemId}"]')`, 5000);
    await js(`document.querySelector('#inboxList [data-act="promote"][data-id="${itemId}"]').click()`);
    const promoted = await waitFor(`!document.getElementById('detail').hidden && document.querySelectorAll('#detail .d-out-thumb').length === 9 && !!document.querySelector('#detail [data-act="d-zoom"]:not([disabled])')`, 6000);
    const detail0 = JSON.parse(await js(`JSON.stringify({
      thumbs: document.querySelectorAll('#detail .d-out-thumb').length,
      onIdx: (document.querySelector('#detail .d-out-thumb.on') || { dataset: {} }).dataset.idx || '',
      cap: (document.querySelector('#detail .d-out-cap') || {}).textContent || '',
    })`));
    check('PROMOTED_LINE_HAS_9_FINAL_IMAGES', inInbox && promoted && detail0.thumbs === 9 && detail0.onIdx === '0' && /成品图 1 \/ 9/.test(detail0.cap), detail0);

    await js(`document.querySelector('#detail [data-act="d-zoom"]').click()`);
    const lbOpen = await waitFor(`!document.getElementById('imgLightbox').hidden`, 2500);
    await sleep(280);
    const lb1 = JSON.parse(await js(`JSON.stringify((() => {
      const box = document.getElementById('imgLightbox');
      const img = document.getElementById('imgLightboxImg');
      const prev = document.getElementById('imgLightboxPrev'), next = document.getElementById('imgLightboxNext');
      const ir = img.getBoundingClientRect(), pr = prev.getBoundingClientRect(), nr = next.getBoundingClientRect();
      return {
        shown: !box.hidden, prevHidden: prev.hidden, nextHidden: next.hidden,
        cap: document.getElementById('imgLightboxCap').textContent,
        srcRaw: img.src, imgOk: img.complete && img.naturalWidth > 0,
        leftSide: (pr.left + pr.width) <= (ir.left + 2) && pr.left >= 0,
        rightSide: nr.left >= (ir.right - 2) && nr.right <= window.innerWidth,
        btnSize: Math.round(pr.width) + 'x' + Math.round(pr.height),
      };
    })())`));
    check('LIGHTBOX_SHOWS_NAV_AND_FIRST_FINAL', lbOpen && lb1.shown && !lb1.prevHidden && !lb1.nextHidden && lb1.imgOk
      && /最终图 1 \/ 9/.test(lb1.cap) && /主图/.test(lb1.cap) && lb1.leftSide && lb1.rightSide && lb1.btnSize === '46x46',
      { cap: lb1.cap, btnSize: lb1.btnSize, leftSide: lb1.leftSide, rightSide: lb1.rightSide });

    // v0.4.8：图片左右空白自动成为切换热区——紧贴图片两侧但不压图片，宽度随图片实际尺寸计算
    await sleep(220);
    const hotGeo = JSON.parse(await js(`JSON.stringify((() => {
      const box = document.getElementById('imgLightbox');
      const img = document.getElementById('imgLightboxImg');
      const hp = document.getElementById('imgLightboxHotPrev'), hn = document.getElementById('imgLightboxHotNext');
      const br = box.getBoundingClientRect(), ir = img.getBoundingClientRect();
      const hpr = hp.getBoundingClientRect(), hnr = hn.getBoundingClientRect();
      const mid = (x, y) => { const el = document.elementFromPoint(x, y); return el ? (el.id || el.className || el.tagName) : ''; };
      return {
        hpOn: hp.classList.contains('is-on'), hnOn: hn.classList.contains('is-on'),
        hpr: { l: hpr.left, r: hpr.right, w: hpr.width, t: hpr.top, b: hpr.bottom },
        hnr: { l: hnr.left, r: hnr.right, w: hnr.width, t: hnr.top, b: hnr.bottom },
        br: { l: br.left, r: br.right, t: br.top, b: br.bottom },
        ir: { l: ir.left, r: ir.right, t: ir.top, b: ir.bottom },
        leftHit: mid(hpr.left + hpr.width / 2, hpr.top + hpr.height / 2),
        rightHit: mid(hnr.left + hnr.width / 2, hnr.top + hnr.height / 2),
        imgHit: mid((ir.left + ir.right) / 2, (ir.top + ir.bottom) / 2),
        leftCursor: getComputedStyle(hp).cursor, rightCursor: getComputedStyle(hn).cursor,
      };
    })())`));
    const gapL = hotGeo.ir.l - hotGeo.hpr.r, gapR = hotGeo.hnr.l - hotGeo.ir.r;
    check('LIGHTBOX_HOTZONES_FIT_IMAGE_SIDES', hotGeo.hpOn && hotGeo.hnOn
      && hotGeo.hpr.w >= 12 && hotGeo.hnr.w >= 12
      && hotGeo.hpr.l >= hotGeo.br.l - 1 && hotGeo.hpr.r <= hotGeo.ir.l - 8
      && hotGeo.hnr.l >= hotGeo.ir.r + 8 && hotGeo.hnr.r <= hotGeo.br.r + 1
      && gapL >= 8 && gapR >= 8
      && Math.abs(hotGeo.hpr.t - hotGeo.br.t) <= 1 && Math.abs(hotGeo.hpr.b - hotGeo.br.b) <= 1
      && hotGeo.leftHit === 'imgLightboxHotPrev' && hotGeo.rightHit === 'imgLightboxHotNext' && hotGeo.imgHit === 'imgLightboxImg'
      && hotGeo.leftCursor === 'pointer' && hotGeo.rightCursor === 'pointer',
      { gapL: Math.round(gapL), gapR: Math.round(gapR), lp: Math.round(hotGeo.hpr.w), rp: Math.round(hotGeo.hnr.w), leftHit: hotGeo.leftHit, rightHit: hotGeo.rightHit, imgHit: hotGeo.imgHit });

    // 点左侧热区：第 1 张 → 第 9 张（回绕）；点右侧热区：第 9 → 1 → 2；再点左侧热区回到 1
    const clickHot = async (id) => {
      await js(`(() => { const h = document.getElementById('${id}'); const r = h.getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (el) el.click(); return true; })()`);
      await sleep(180);
      return js(`document.getElementById('imgLightboxCap').textContent`);
    };
    const hotPrevWrap = await clickHot('imgLightboxHotPrev');
    const hotNextWrap = await clickHot('imgLightboxHotNext');
    const hotNext2 = await clickHot('imgLightboxHotNext');
    const hotPrevBack = await clickHot('imgLightboxHotPrev');
    check('LIGHTBOX_HOTZONE_CLICK_CYCLES', /最终图 9 \/ 9/.test(hotPrevWrap) && /最终图 1 \/ 9/.test(hotNextWrap)
      && /最终图 2 \/ 9/.test(hotNext2) && /最终图 1 \/ 9/.test(hotPrevBack),
      { hotPrevWrap, hotNextWrap, hotNext2, hotPrevBack });

    // 悬停热区：对应箭头按钮高亮（is-hot），移出后取消
    const hotHover = JSON.parse(await js(`JSON.stringify((() => {
      const hp = document.getElementById('imgLightboxHotPrev'), pb = document.getElementById('imgLightboxPrev');
      hp.dispatchEvent(new MouseEvent('mouseenter'));
      const on = pb.classList.contains('is-hot');
      hp.dispatchEvent(new MouseEvent('mouseleave'));
      const off = !pb.classList.contains('is-hot');
      return { on, off };
    })())`));
    check('LIGHTBOX_HOTZONE_HOVER_HIGHLIGHTS_ARROW', hotHover.on && hotHover.off, hotHover);

    // 点右箭头 -> 第 2 张；右侧详情同步到第 2 张成品图
    await js(`document.getElementById('imgLightboxNext').click()`);
    await sleep(220);
    const lb2 = JSON.parse(await js(`JSON.stringify({
      cap: document.getElementById('imgLightboxCap').textContent,
      srcRaw: document.getElementById('imgLightboxImg').src,
      imgOk: (() => { const i = document.getElementById('imgLightboxImg'); return i.complete && i.naturalWidth > 0; })(),
      dPrev: (document.querySelector('#detail .d-prev-img') || {}).src || '',
      onIdx: (document.querySelector('#detail .d-out-thumb.on') || { dataset: {} }).dataset.idx || '',
      dCap: (document.querySelector('#detail .d-out-cap') || {}).textContent || '',
    })`));
    check('LIGHTBOX_NEXT_SHOWS_SECOND_AND_SYNCS_DETAIL', /最终图 2 \/ 9/.test(lb2.cap) && lb2.srcRaw !== lb1.srcRaw && lb2.imgOk
      && lb2.dPrev === lb2.srcRaw && lb2.onIdx === '1' && /成品图 2 \/ 9/.test(lb2.dCap),
      { cap: lb2.cap, onIdx: lb2.onIdx, dCap: lb2.dCap.trim() });

    // 点左箭头两次：2 -> 1 -> 9（首尾循环）
    await js(`document.getElementById('imgLightboxPrev').click()`);
    await sleep(140);
    const lbBack1 = await js(`document.getElementById('imgLightboxCap').textContent`);
    await js(`document.getElementById('imgLightboxPrev').click()`);
    await sleep(180);
    const lbWrap = JSON.parse(await js(`JSON.stringify({
      cap: document.getElementById('imgLightboxCap').textContent,
      onIdx: (document.querySelector('#detail .d-out-thumb.on') || { dataset: {} }).dataset.idx || '',
    })`));
    check('LIGHTBOX_PREV_WRAPS_FIRST_TO_LAST', /最终图 1 \/ 9/.test(lbBack1) && /最终图 9 \/ 9/.test(lbWrap.cap) && !/主图/.test(lbWrap.cap) && lbWrap.onIdx === '8',
      { lbBack1, cap: lbWrap.cap, onIdx: lbWrap.onIdx });

    // 键盘 ← →：9 -> 1（右回绕）-> 9（左回绕）
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`);
    await sleep(160);
    const lbKeyNext = await js(`document.getElementById('imgLightboxCap').textContent`);
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))`);
    await sleep(160);
    const lbKeyPrev = await js(`document.getElementById('imgLightboxCap').textContent`);
    check('LIGHTBOX_ARROW_KEYS_CYCLE', /最终图 1 \/ 9/.test(lbKeyNext) && /主图/.test(lbKeyNext) && /最终图 9 \/ 9/.test(lbKeyPrev), { lbKeyNext, lbKeyPrev });

    // 截图：停在第 2 张，鼠标悬停右侧热区，展示热区高亮对应箭头 + 右侧淡淡渐变
    await js(`document.getElementById('imgLightboxNext').click()`);
    await sleep(120);
    await js(`document.getElementById('imgLightboxNext').click()`);
    await sleep(320);
    const hotPt = JSON.parse(await js(`JSON.stringify((() => { const r = document.getElementById('imgLightboxHotNext').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })())`));
    mw.webContents.sendInputEvent({ type: 'mouseMove', x: hotPt.x, y: hotPt.y });
    await sleep(280);
    const shot2 = await mw.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, 'v0.4.8-01-lightbox-hotzone.png'), shot2.toPNG());
    console.log('shot v0.4.8-01-lightbox-hotzone.png', JSON.stringify(shot2.getSize()));
    // 移开鼠标，避免影响后续 Esc 测试
    mw.webContents.sendInputEvent({ type: 'mouseMove', x: 4, y: 4 });
    await sleep(120);

    // v0.4.9：遮罩空白 / 底部说明文字不再关闭（只有右上角 ✕ 和 Esc 能关）
    const bgClick = JSON.parse(await js(`JSON.stringify((() => {
      const box = document.getElementById('imgLightbox');
      const cap = document.getElementById('imgLightboxCap');
      const topEl = document.elementFromPoint(Math.round(window.innerWidth / 2), 6);
      const before = document.getElementById('imgLightboxCap').textContent;
      if (topEl) topEl.click();
      cap.click();
      return {
        topEl: topEl ? (topEl.id || topEl.className || topEl.tagName) : '',
        stillOpen: !box.hidden && !!document.getElementById('imgLightboxImg').getAttribute('src'),
        sameCap: before === document.getElementById('imgLightboxCap').textContent,
        cursor: getComputedStyle(box).cursor,
      };
    })())`));
    check('LIGHTBOX_BACKDROP_CLICK_DOES_NOT_CLOSE', bgClick.stillOpen && bgClick.sameCap && bgClick.cursor !== 'zoom-out', bgClick);

    // Esc 关闭后：右侧详情停在最后看的第 2 张
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
    await sleep(200);
    const lbClosed = JSON.parse(await js(`JSON.stringify({
      hidden: document.getElementById('imgLightbox').hidden,
      noSrc: !document.getElementById('imgLightboxImg').getAttribute('src'),
      tab: (document.querySelector('#detail .d-prev-tab.on') || { dataset: {} }).dataset.tab || '',
      onIdx: (document.querySelector('#detail .d-out-thumb.on') || { dataset: {} }).dataset.idx || '',
    })`));
    check('LIGHTBOX_ESC_CLOSES_AND_DETAIL_KEEPS_LAST', lbClosed.hidden && lbClosed.noSrc && lbClosed.tab === 'out' && lbClosed.onIdx === '1', lbClosed);

    // 编辑图页签打开大图：仍显示左右箭头，点箭头直接切到最终图第 1 张
    await js(`document.querySelector('#detail .d-prev-tab[data-tab="edit"]').click()`);
    await sleep(200);
    await js(`document.querySelector('#detail [data-act="d-zoom"]').click()`);
    const lbEditOpen = await waitFor(`!document.getElementById('imgLightbox').hidden`, 2500);
    const lbEdit = JSON.parse(await js(`JSON.stringify({
      cap: document.getElementById('imgLightboxCap').textContent,
      prevHidden: document.getElementById('imgLightboxPrev').hidden,
      nextHidden: document.getElementById('imgLightboxNext').hidden,
    })`));
    await js(`document.getElementById('imgLightboxNext').click()`);
    await sleep(220);
    const lbFromEdit = JSON.parse(await js(`JSON.stringify({
      cap: document.getElementById('imgLightboxCap').textContent,
      tab: (document.querySelector('#detail .d-prev-tab.on') || { dataset: {} }).dataset.tab || '',
      onIdx: (document.querySelector('#detail .d-out-thumb.on') || { dataset: {} }).dataset.idx || '',
    })`));
    // 仅点右上角 ✕ 关闭（编辑图页签打开的场景）
    await js(`document.getElementById('imgLightboxClose').click()`);
    await sleep(180);
    const lbClosedByBtn = JSON.parse(await js(`JSON.stringify({
      hidden: document.getElementById('imgLightbox').hidden,
      noSrc: !document.getElementById('imgLightboxImg').getAttribute('src'),
    })`));
    check('LIGHTBOX_EDIT_TAB_ARROW_JUMPS_TO_FINAL', lbEditOpen && /编辑图/.test(lbEdit.cap) && !lbEdit.prevHidden && !lbEdit.nextHidden
      && /最终图 1 \/ 9/.test(lbFromEdit.cap) && lbFromEdit.tab === 'out' && lbFromEdit.onIdx === '0'
      && lbClosedByBtn.hidden && lbClosedByBtn.noSrc,
      { editCap: lbEdit.cap, cap: lbFromEdit.cap, tab: lbFromEdit.tab, onIdx: lbFromEdit.onIdx, closedByBtn: lbClosedByBtn });

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 4));
    console.log('SUMMARY', passed + '/' + (passed + failed));
  } catch (e) {
    console.log('ERR', e && e.stack || e);
    failed++;
  }
  try { await clipboard.writeText(''); } catch (_) {}
  app.exit(failed ? 1 : 0);
});
