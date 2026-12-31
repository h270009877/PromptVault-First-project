/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.4.3：标题必填校验（窗口抖动 + 标题框灰底闪 5 次） + 标签智能填充纯逻辑
   （注：v0.4.4 起「智能填充」按钮从标签栏挪到标题栏右侧、改为填充标题；本文件保留 v0.4.3 的标题校验与 smartFill 纯函数覆盖）
   覆盖：
   A. 纯逻辑 smartFill：空词 / 无关键词 / 品牌-品类-主体-视觉符号 组合 / 每个 ≤8 字 / 重复与近似词去重 / 单类兜底
   B. 版本 / 标题必填提示 / 标签行不再有智能填充按钮（v0.4.4 已移到标题栏）
   C. 快速捕获标题为空点存入：窗口抖动 + 标题框灰底动画 5 次 + 提示，弹窗不关、不产生记录
   D. 填标题保存 → 编辑暂存清空标题保存也被拦住 → 转素材包 → 落盘
   E. 全程无控制台报错 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const { readDiskDB } = require('./_disk');
const KW = require('../src/renderer/keywords.js');
const PKG = require('../package.json');

const TEST_UD = tempDir('test-v043-ud');
const SYNC = tempDir('test-v043-sync');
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
const len = (s) => Array.from(String(s)).length;

const TITLE = 'v0.4.3 标题必填校验测试';
const PROMPT = '戴森吹风机，白色背景，水花飞溅，电商主图，高级质感，高速马达，冷色调';
const PROMPT2 = '便携榨汁机，橙子，水花，白色背景，清爽夏日，电商主图，3D渲染';

/* ================= A. 纯逻辑：smartFill（v0.4.3 起保留的纯函数） ================= */
const rEmpty = KW.smartFill('   ');
check('SMART_EMPTY_INPUT', rEmpty.ok === false && rEmpty.reason === 'empty' && rEmpty.tags.length === 0, rEmpty);
const rNoKw = KW.smartFill('暖色调，极简风格，高级感');
check('SMART_NO_KEYWORDS', rNoKw.ok === false && rNoKw.reason === 'no-keywords' && rNoKw.tags.length === 0, rNoKw);
const rA = KW.smartFill(PROMPT);
check('SMART_BRAND_PRODUCT_VISUAL_SCENE', rA.ok === true && rA.tags.join('|') === '戴森-吹风机|吹风机-水花|水花-电商主图' && rA.dims.brand.join(',') === '戴森' && rA.dims.scene.join(',') === '电商主图', { tags: rA.tags, dims: rA.dims });
check('SMART_TAGS_MAX_8_CHARS', rA.tags.every((t) => len(t) <= 8 && t.split('-').every(Boolean)), rA.tags.map(len));
const rB = KW.smartFill(PROMPT2);
check('SMART_SUBSTRING_DEDUPE_AND_LIMIT', rB.ok === true && rB.dims.subject.join(',') === '便携榨汁机' && !rB.dims.category.includes('榨汁机') && rB.tags.includes('便携榨汁机-水花') && rB.tags.every((t) => len(t) <= 8) && new Set(rB.tags).size === rB.tags.length && rB.tags.length <= 5, { dims: rB.dims, tags: rB.tags });
const rNear = KW.smartFill('戴森吹风机，水珠，水花，电商主图');
check('SMART_NEAR_SYNONYM_DEDUPE', rNear.ok === true && rNear.dims.visual.length === 1 && rNear.tags.every((t) => !(t.includes('水珠') && t.includes('水花'))) && (rNear.tags.some((t) => t.includes('水珠')) || rNear.tags.some((t) => t.includes('水花'))), { visual: rNear.dims.visual, tags: rNear.tags });
const rDup = KW.smartFill('戴森 戴森 吹风机 吹风机 水花 水花 电商主图 电商主图');
check('SMART_REPEATED_WORDS_DEDUPED', rDup.ok === true && rDup.tags.join('|') === '戴森-吹风机|吹风机-水花|水花-电商主图', rDup.tags);
const rXm = KW.smartFill('小米空气净化器，白色机身，绿色植物，客厅，暖色调，极简风格，场景图，产品展示');
check('SMART_BRAND_LONG_PRODUCT_FITS_8', rXm.ok === true && rXm.tags.includes('小米-空气净化器') && rXm.tags.every((t) => len(t) <= 8), rXm.tags);
const rSingle = KW.smartFill('电商主图');
check('SMART_SINGLE_DIM_FALLBACK', rSingle.ok === true && rSingle.tags.join('|') === '电商主图', rSingle);
const rLong = KW.smartFill('雅诗兰黛，电商主图');
check('SMART_TOO_LONG_FALLBACK_NO_TRUNCATE', rLong.ok === true && rLong.tags.join('|') === '雅诗兰黛|电商主图' && rLong.tags.every((t) => len(t) <= 8), rLong.tags);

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
    const setVal = (id, v) => js(`document.getElementById('${id}').value = ${JSON.stringify(v)}`);

    /* ================= B. 版本 / 标题提示 / 标签行按钮 ================= */
    const ver = JSON.parse(await js(`JSON.stringify({
      ver: window.__pvDebug.APP_VERSION,
      news: (window.__pvDebug.WHATS_NEW['0.4.3'] || []).length,
    })`));
    check('VERSION_CURRENT_AND_WHATS_NEW_043', ver.ver === PKG.version && /^\d+\.\d+\.\d+$/.test(ver.ver) && ver.news >= 3, ver);

    await js(`document.getElementById('btnCapture').click()`);
    await waitFor(`!document.getElementById('captureMask').hidden`);
    await sleep(280);
    const ui = JSON.parse(await js(`JSON.stringify((() => {
      const row = document.querySelector('#capMeta .tag-add-row');
      const titleLabel = document.querySelector('#captureMask .cap-f > span');
      return {
        hint: titleLabel ? titleLabel.textContent : '',
        tagRowLast: row && row.lastElementChild ? row.lastElementChild.id : '',
        tagSmartGone: !document.getElementById('capTagSmart') && !document.getElementById('edTagSmart'),
        titleSmartExists: !!document.getElementById('capTitleSmart') && !!document.getElementById('edTitleSmart'),
      };
    })())`));
    check('TITLE_HINT_REQUIRED', /必填/.test(ui.hint) && !/留空自动取/.test(ui.hint), ui.hint);
    check('TAG_ROW_HAS_NO_SMART_BUTTON', ui.tagRowLast === 'capTagAnalyze' && ui.tagSmartGone === true && ui.titleSmartExists === true, ui);

    /* ================= C. 标题为空：抖动 + 标题框灰底闪 5 次 ================= */
    await setVal('capPos', PROMPT);
    await clearToast();
    const inboxBefore = await js(`(async () => { const d = await window.pv.getDB(); return (d.inbox || []).length; })()`);
    await js(`document.getElementById('capSave').click()`);
    await sleep(160);
    const blocked = JSON.parse(await js(`(async () => {
      const m = document.querySelector('#captureMask .capture-modal');
      const t = document.getElementById('capTitle');
      const cs = getComputedStyle(t);
      const d = await window.pv.getDB();
      return JSON.stringify({
        open: !document.getElementById('captureMask').hidden,
        shake: m.classList.contains('shake'),
        flash: t.classList.contains('flash-empty'),
        animName: cs.animationName,
        animIter: cs.animationIterationCount,
        animDur: cs.animationDuration,
        toast: document.getElementById('toast').textContent,
        focused: document.activeElement && document.activeElement.id,
        inboxCount: (d.inbox || []).length,
      });
    })()`));
    check('TITLE_EMPTY_BLOCKS_SAVE_AND_SHAKES', blocked.open && blocked.shake && /标题不能为空/.test(blocked.toast) && blocked.inboxCount === inboxBefore, { ...blocked, inboxBefore });
    check('TITLE_EMPTY_FLASHES_GRAY_FIVE_TIMES', blocked.flash && /pvTitleGrayFlash/.test(blocked.animName) && blocked.animIter === '5', { flash: blocked.flash, animName: blocked.animName, animIter: blocked.animIter, animDur: blocked.animDur });
    await sleep(1300);
    const afterFlash = JSON.parse(await js(`JSON.stringify({
      flash: document.getElementById('capTitle').classList.contains('flash-empty'),
      shake: document.querySelector('#captureMask .capture-modal').classList.contains('shake'),
      open: !document.getElementById('captureMask').hidden,
    })`));
    check('TITLE_FLASH_CLASS_CLEANS_UP', afterFlash.flash === false && afterFlash.shake === false && afterFlash.open === true, afterFlash);

    /* ================= D. 填标题保存 → 编辑暂存空标题也拦截 → 转素材包 ================= */
    await setVal('capTitle', TITLE);
    await clearToast();
    await js(`document.getElementById('capSave').click()`);
    await waitFor(`document.getElementById('captureMask').hidden`, 6000);
    await waitFor(`document.getElementById('inboxList').hidden === false && document.querySelector('#inboxList .inbox-item')`, 6000);
    await sleep(350);
    const saved = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const it = (d.inbox || []).find(x => x.title === ${JSON.stringify(TITLE)});
      return JSON.stringify({ found: !!it, raw: it ? it.raw : '' });
    })()`));
    check('SAVED_CAPTURE_WITH_TITLE', saved.found && saved.raw === PROMPT, saved);

    // 编辑暂存：清空标题保存也要抖动 + 闪灰
    await js(`document.querySelector('#inboxList [data-act="edit"]').click()`);
    await waitFor(`!document.getElementById('captureMask').hidden`);
    await sleep(260);
    await setVal('capTitle', '');
    await clearToast();
    await js(`document.getElementById('capSave').click()`);
    await sleep(170);
    const editBlocked = JSON.parse(await js(`(async () => {
      const t = document.getElementById('capTitle');
      const d = await window.pv.getDB();
      const it = (d.inbox || []).find(x => x.title === ${JSON.stringify(TITLE)});
      return JSON.stringify({
        open: !document.getElementById('captureMask').hidden,
        shake: document.querySelector('#captureMask .capture-modal').classList.contains('shake'),
        flash: t.classList.contains('flash-empty'),
        anim: getComputedStyle(t).animationName,
        toast: document.getElementById('toast').textContent,
        stillTitled: !!it,
      });
    })()`));
    check('INBOX_EDIT_EMPTY_TITLE_ALSO_BLOCKED', editBlocked.open && editBlocked.shake && editBlocked.flash && /pvTitleGrayFlash/.test(editBlocked.anim) && /标题不能为空/.test(editBlocked.toast) && editBlocked.stillTitled, editBlocked);
    await js(`document.querySelector('#captureMask .modal-x').click()`);
    await sleep(450);

    // 转素材包
    await js(`document.querySelector('#inboxList [data-act="promote"]').click()`);
    const hasEdit = await waitFor(`document.querySelector('#detail .edit-open-btn')`, 8000);
    await sleep(380);
    check('PROMOTE_OK', hasEdit === true, hasEdit);
    const lineOk = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const l = (d.lines || []).find(x => x.title === ${JSON.stringify(TITLE)});
      const rs = l ? (d.rounds || []).filter(x => x.line_id === l.id) : [];
      return JSON.stringify({ found: !!l, rounds: rs.length });
    })()`));
    check('LINE_CREATED_WITH_TITLE', lineOk.found && lineOk.rounds >= 1, lineOk);

    const disk = readDiskDB(TEST_UD);
    const diskLine = (disk.lines || []).find((l) => l.title === TITLE);
    const diskRounds = diskLine ? (disk.rounds || []).filter((r) => r.line_id === diskLine.id) : [];
    check('DISK_LINE_KEEPS_TITLE_AND_RAW', !!diskLine && diskRounds.length >= 1 && diskRounds[0].pos === PROMPT, diskLine && { title: diskLine.title, rounds: diskRounds.length });

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log('SUMMARY', passed + '/' + (passed + failed));
  } catch (e) {
    console.log('ERR', e && e.stack || e);
    failed++;
  }
  app.exit(failed ? 1 : 0);
});
