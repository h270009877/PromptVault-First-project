/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.4.4：智能填充从标签栏挪到标题栏右侧，改为按正向提示词填充标题
   覆盖：
   A. 纯逻辑 smartTitle：主体 + 修饰/场景 组合、跳过背景/出图类型/泛泛质量词、去重去近似、20 字上限、空输入
   B. 版本 0.4.4 / 标签栏两个智能填充按钮已移除 / 标题栏右侧按钮位置（快速捕获 + 编辑）
   C. 快速捕获：空标题 → 已填入；已有标题 → 「 · 」追加不覆盖；再点不重复；空提示词 / 无文字提示；不误加标签
   D. 编辑弹窗：同套规则、60 字上限截断、保存归属后落盘且不生成新轮次
   E. 全程无控制台报错 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { tempDir } = require('./_testdir');
const { readDiskDB } = require('./_disk');
const KW = require('../src/renderer/keywords.js');
const PKG = require('../package.json');

const TEST_UD = tempDir('test-v044-ud');
const SYNC = tempDir('test-v044-sync');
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
const len = (s) => Array.from(String(s)).length;

const PROMPT1 = '复古烤面包机，陶土色，奶油风厨房，面包片，暖光，桌面静物摄影，电商主图';
const PROMPT2 = '戴森吹风机，白色背景，水花飞溅，电商主图，高级质感，高速马达，冷色调';
const PROMPT3 = '便携榨汁机，橙子，水花，白色背景，清爽夏日，电商主图，3D渲染';
const TITLE = 'v0.4.4 智能填充标题测试';

/* ================= A. 纯逻辑：smartTitle ================= */
const t1 = KW.smartTitle(PROMPT1);
check('SMART_TITLE_SUBJECT_PLUS_VISUAL', t1.ok === true && t1.title === '复古烤面包机 · 陶土色' && t1.base === '复古烤面包机' && t1.desc === '陶土色', t1);
check('SMART_TITLE_LEQ_20', len(t1.title) <= 20, len(t1.title));
const t2 = KW.smartTitle(PROMPT2);
check('SMART_TITLE_SKIPS_BACKGROUND_SCENE_QUALITY', t2.ok === true && t2.title === '戴森吹风机 · 水花飞溅' && !/白色背景|电商主图|高级质感/.test(t2.title), t2);
const t3 = KW.smartTitle(PROMPT3);
check('SMART_TITLE_SECOND_SAMPLE', t3.ok === true && t3.title === '便携榨汁机 · 橙子' && len(t3.title) === 10, t3);
const t4 = KW.smartTitle('不锈钢电热水壶，蒸汽，木桌，暖色调，复古风，静物摄影，详情页');
check('SMART_TITLE_NO_DICT_DEPENDENCE', t4.ok === true && t4.title === '不锈钢电热水壶 · 蒸汽', t4);
const t5 = KW.smartTitle('暖色调，极简风格，高级感');
check('SMART_TITLE_ALL_FILLER_STILL_FIRST', t5.ok === true && t5.title === '暖色调', t5);
const tLead = KW.smartTitle('白色背景，复古烤面包机，陶土色');
check('SMART_TITLE_SKIPS_LEADING_BACKGROUND', tLead.ok === true && tLead.title === '复古烤面包机 · 陶土色', tLead);
const tSpace = KW.smartTitle('戴森吹风机 白色背景 水花飞溅 电商主图');
check('SMART_TITLE_SPACE_SEPARATED', tSpace.ok === true && tSpace.title === '戴森吹风机 · 水花飞溅', tSpace);
const tDup = KW.smartTitle('戴森吹风机，戴森吹风机，水花');
check('SMART_TITLE_DEDUPE_BASE_AGAINST_DESC', tDup.ok === true && tDup.title === '戴森吹风机 · 水花', tDup);
const tLong = KW.smartTitle('这是一个非常非常非常非常长的产品名称描述超过了二十个字的上限');
check('SMART_TITLE_LONG_BASE_CUT_TO_20', tLong.ok === true && len(tLong.title) === 20 && len(tLong.desc) === 0, tLong);
const tSkipLongDesc = KW.smartTitle('便携榨汁机，这是一段非常非常非常长的描述超过了二十个字的上限，橙子');
check('SMART_TITLE_SKIPS_TOO_LONG_DESC_TAKES_NEXT', tSkipLongDesc.ok === true && tSkipLongDesc.title === '便携榨汁机 · 橙子', tSkipLongDesc);
const tCap8 = KW.smartTitle('戴森吹风机，水花飞溅', 8);
check('SMART_TITLE_CUSTOM_MAXLEN', tCap8.ok === true && tCap8.title === '戴森吹风机' && len(tCap8.title) <= 8, tCap8);
const tEmpty = KW.smartTitle('   ');
check('SMART_TITLE_EMPTY', tEmpty.ok === false && tEmpty.reason === 'empty' && tEmpty.title === '', tEmpty);
const tNoText = KW.smartTitle('。。，');
check('SMART_TITLE_NO_TEXT', tNoText.ok === false && tNoText.reason === 'no-text' && tNoText.title === '', tNoText);
check('SMART_TITLE_DEFAULT_MAX_20', KW.TITLE_MAX === 20, KW.TITLE_MAX);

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

    /* ================= B. 版本 / 按钮位置 ================= */
    const ver = JSON.parse(await js(`JSON.stringify({
      ver: window.__pvDebug.APP_VERSION,
      brand: document.querySelector('.brand-tag').textContent.trim(),
      news: (window.__pvDebug.WHATS_NEW['0.4.4'] || []).length,
    })`));
    check('VERSION_044_AND_WHATS_NEW', ver.ver === PKG.version && /^\d+\.\d+\.\d+$/.test(ver.ver) && ver.brand.indexOf('v' + PKG.version) >= 0 && ver.news >= 2, ver);

    const dom = JSON.parse(await js(`JSON.stringify((() => {
      const capRow = document.querySelector('#capMeta .tag-add-row');
      const edRow = document.querySelector('#edMeta .tag-add-row');
      const capTitleBtn = document.getElementById('capTitleSmart');
      const edTitleBtn = document.getElementById('edTitleSmart');
      const capInput = document.getElementById('capTitle');
      const edInput = document.getElementById('edTitle');
      return {
        tagSmartGone: !document.getElementById('capTagSmart') && !document.getElementById('edTagSmart'),
        capTagRowLast: capRow && capRow.lastElementChild ? capRow.lastElementChild.id : '',
        edTagRowLast: edRow && edRow.lastElementChild ? edRow.lastElementChild.id : '',
        capTitleBtn: !!capTitleBtn, edTitleBtn: !!edTitleBtn,
        capBtnText: capTitleBtn ? capTitleBtn.textContent.trim() : '',
        edBtnText: edTitleBtn ? edTitleBtn.textContent.trim() : '',
        capBtnInTitleRow: !!(capTitleBtn && capInput.parentElement.classList.contains('title-row') && capTitleBtn.parentElement === capInput.parentElement && capTitleBtn.previousElementSibling === capInput),
        edBtnInTitleRow: !!(edTitleBtn && edInput.parentElement.classList.contains('title-row') && edTitleBtn.previousElementSibling === edInput),
        edBtnNextToTitleFld: !!(edInput.closest('.title-row') && edInput.closest('.fld-row') && edInput.closest('.fld-row').contains(edTitleBtn)),
        capHint: document.querySelector('#captureMask .cap-f > span') ? document.querySelector('#captureMask .cap-f > span').textContent : '',
        edHint: edInput.closest('.fld').querySelector(':scope > span') ? edInput.closest('.fld').querySelector(':scope > span').textContent : '',
        hasTip: !!(capTitleBtn && /正向提示词/.test(capTitleBtn.title) && /20/.test(capTitleBtn.title)),
      };
    })())`));
    check('TAG_SMART_BUTTONS_REMOVED', dom.tagSmartGone && dom.capTagRowLast === 'capTagAnalyze' && dom.edTagRowLast === 'edTagAnalyze', dom);
    check('TITLE_SMART_BUTTONS_PRESENT_IN_TITLE_ROWS', dom.capTitleBtn && dom.edTitleBtn && dom.capBtnText === '智能填充' && dom.edBtnText === '智能填充' && dom.capBtnInTitleRow && dom.edBtnInTitleRow && dom.edBtnNextToTitleFld && dom.hasTip, dom);
    check('HINTS_UPDATED', /必填/.test(dom.capHint) && /最多 60/.test(dom.edHint), { capHint: dom.capHint, edHint: dom.edHint });

    /* ================= C. 快速捕获：智能填充标题 ================= */
    await js(`document.getElementById('btnCapture').click()`);
    await waitFor(`!document.getElementById('captureMask').hidden`);
    await sleep(360);
    const geo = JSON.parse(await js(`JSON.stringify((() => {
      const inp = document.getElementById('capTitle');
      const btn = document.getElementById('capTitleSmart');
      const a = inp.getBoundingClientRect(), b = btn.getBoundingClientRect();
      return {
        open: !document.getElementById('captureMask').hidden,
        btnRightOfInput: b.left >= a.right - 1,
        sameLine: Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)) <= 8,
        btnVisible: b.width >= 40 && b.height >= 28,
        inputWidth: Math.round(a.width), btnWidth: Math.round(b.width),
      };
    })())`));
    check('CAPTURE_TITLE_BUTTON_RIGHT_SIDE_VISIBLE', geo.open && geo.btnRightOfInput && geo.sameLine && geo.btnVisible, geo);

    // 空标题 + 正向提示词 → 已填入
    await setVal('capPos', PROMPT1);
    await clearToast();
    await js(`document.getElementById('capTitleSmart').click()`);
    await sleep(260);
    const fill1 = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('capTitle').value,
      toast: document.getElementById('toast').textContent,
      focused: document.activeElement && document.activeElement.id,
      tags: document.querySelectorAll('#capTags .ed-tag').length,
    })`));
    check('CAPTURE_SMART_TITLE_FILL_EMPTY', fill1.title === '复古烤面包机 · 陶土色' && len(fill1.title) <= 20 && /智能填充标题：已填入「复古烤面包机 · 陶土色」/.test(fill1.toast) && fill1.focused === 'capTitle' && fill1.tags === 0, fill1);
    await sleep(150);
    await shoot(mw, 'v0.4.4-01-capture-title-smart.png');

    // 已有标题 → 追加到后面（不覆盖）
    await setVal('capTitle', '我的旧标题');
    await setVal('capPos', PROMPT2);
    await clearToast();
    await js(`document.getElementById('capTitleSmart').click()`);
    await sleep(260);
    const fill2 = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('capTitle').value,
      toast: document.getElementById('toast').textContent,
      tags: document.querySelectorAll('#capTags .ed-tag').length,
    })`));
    check('CAPTURE_SMART_TITLE_APPENDS_TO_EXISTING', fill2.title === '我的旧标题 · 戴森吹风机 · 水花飞溅' && /智能填充标题：已追加「戴森吹风机 · 水花飞溅」/.test(fill2.toast), fill2);
    check('CAPTURE_APPEND_KEEPS_OLD_PREFIX', fill2.title.startsWith('我的旧标题 · ') && len('戴森吹风机 · 水花飞溅') <= 20, fill2.title);
    check('CAPTURE_SMART_TITLE_DOES_NOT_ADD_TAGS', fill2.tags === 0, fill2.tags);
    await sleep(150);
    await shoot(mw, 'v0.4.4-02-title-appended.png');

    // 再点一次：不重复追加
    await clearToast();
    await js(`document.getElementById('capTitleSmart').click()`);
    await sleep(220);
    const fill3 = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('capTitle').value,
      toast: document.getElementById('toast').textContent,
    })`));
    check('CAPTURE_SMART_TITLE_NO_DUPLICATE_APPEND', fill3.title === '我的旧标题 · 戴森吹风机 · 水花飞溅' && /标题里已经有/.test(fill3.toast), fill3);

    // 正向提示词为空 → 提示并聚焦正向提示词，不改标题
    await setVal('capPos', '');
    await clearToast();
    await js(`document.getElementById('capTitleSmart').click()`);
    await sleep(220);
    const errEmpty = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('capTitle').value,
      toast: document.getElementById('toast').textContent,
      focused: document.activeElement && document.activeElement.id,
    })`));
    check('CAPTURE_SMART_TITLE_EMPTY_PROMPT', /正向提示词是空的/.test(errEmpty.toast) && errEmpty.focused === 'capPos' && errEmpty.title === '我的旧标题 · 戴森吹风机 · 水花飞溅', errEmpty);

    // 正向提示词只有标点 → 提示手动填写并聚焦标题
    await setVal('capPos', '。。，');
    await clearToast();
    await js(`document.getElementById('capTitleSmart').click()`);
    await sleep(220);
    const errNoText = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('capTitle').value,
      toast: document.getElementById('toast').textContent,
      focused: document.activeElement && document.activeElement.id,
    })`));
    check('CAPTURE_SMART_TITLE_NO_USABLE_TEXT', /没有提取到可用的标题内容/.test(errNoText.toast) && errNoText.focused === 'capTitle' && errNoText.title === '我的旧标题 · 戴森吹风机 · 水花飞溅', errNoText);

    // 保存这条暂存（标题仍为必填、不被智能填充破坏；标签栏仍为空）
    await setVal('capTitle', TITLE);
    await setVal('capPos', PROMPT1);
    await clearToast();
    await js(`document.getElementById('capSave').click()`);
    await waitFor(`document.getElementById('captureMask').hidden`, 6000);
    await waitFor(`document.getElementById('inboxList').hidden === false && document.querySelector('#inboxList .inbox-item')`, 6000);
    await sleep(320);
    const saved = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const it = (d.inbox || []).find(x => x.title === ${JSON.stringify(TITLE)});
      return JSON.stringify({ found: !!it, tags: it ? it.tags : [], raw: it ? it.raw : '' });
    })()`));
    check('SAVED_CAPTURE_TITLE_AND_NO_AUTO_TAGS', saved.found && saved.raw === PROMPT1 && Array.isArray(saved.tags) && saved.tags.length === 0, saved);

    /* ================= D. 编辑弹窗：同一套标题智能填充 ================= */
    await js(`document.querySelector('#inboxList [data-act="promote"]').click()`);
    const hasEdit = await waitFor(`document.querySelector('#detail .edit-open-btn')`, 8000);
    await sleep(350);
    check('PROMOTE_FOR_EDIT', hasEdit === true, hasEdit);
    await js(`document.querySelector('#detail .edit-open-btn').click()`);
    await waitFor(`!document.getElementById('editMask').hidden`);
    await sleep(380);

    const editOpen = JSON.parse(await js(`JSON.stringify({
      edTitle: document.getElementById('edTitle').value,
      edPos: document.getElementById('edMPos').value,
      edSmart: !!document.getElementById('edTitleSmart') && document.getElementById('edTitleSmart').textContent.trim() === '智能填充',
      edTags: document.querySelectorAll('#edTags .ed-tag').length,
    })`));
    check('EDIT_MODAL_OPENS_WITH_TITLE_AND_SMART_BUTTON', editOpen.edTitle === TITLE && editOpen.edPos === PROMPT1 && editOpen.edSmart, editOpen);
    const edTagCount = editOpen.edTags;

    // 已有标题（刚才保存的）→ 追加
    await clearToast();
    await js(`document.getElementById('edTitleSmart').click()`);
    await sleep(240);
    const edFill1 = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('edTitle').value,
      toast: document.getElementById('toast').textContent,
    })`));
    check('EDIT_SMART_TITLE_APPENDS', edFill1.title === TITLE + ' · 复古烤面包机 · 陶土色' && /已追加「复古烤面包机 · 陶土色」/.test(edFill1.toast), edFill1);

    // 60 字上限截断（edTitle maxlength=60）
    await setVal('edTitle', '标'.repeat(55));
    await setVal('edMPos', PROMPT3);
    await clearToast();
    await js(`document.getElementById('edTitleSmart').click()`);
    await sleep(240);
    const edFill2 = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('edTitle').value,
      toast: document.getElementById('toast').textContent,
    })`));
    check('EDIT_SMART_TITLE_TRIMS_TO_MAXLENGTH_60', len(edFill2.title) === 60 && edFill2.title.startsWith('标'.repeat(55) + ' · ') && /最多 60 字/.test(edFill2.toast), { len: len(edFill2.title), title: edFill2.title, toast: edFill2.toast });

    // 正式追加（用于保存与截图）
    await setVal('edTitle', '旧标题');
    await setVal('edMPos', PROMPT3);
    await clearToast();
    await js(`document.getElementById('edTitleSmart').click()`);
    await sleep(240);
    const edFill3 = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('edTitle').value,
      toast: document.getElementById('toast').textContent,
      tags: document.querySelectorAll('#edTags .ed-tag').length,
    })`));
    check('EDIT_SMART_TITLE_APPEND_SECOND_SAMPLE', edFill3.title === '旧标题 · 便携榨汁机 · 橙子' && /已追加「便携榨汁机 · 橙子」/.test(edFill3.toast) && edFill3.tags === edTagCount, { ...edFill3, edTagCount });
    await sleep(200);
    await shoot(mw, 'v0.4.4-03-edit-title-smart.png');

    // 再点不重复
    await clearToast();
    await js(`document.getElementById('edTitleSmart').click()`);
    await sleep(220);
    const edFill4 = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('edTitle').value,
      toast: document.getElementById('toast').textContent,
    })`));
    check('EDIT_SMART_TITLE_NO_DUPLICATE_APPEND', edFill4.title === '旧标题 · 便携榨汁机 · 橙子' && /标题里已经有/.test(edFill4.toast), edFill4);

    // 正向提示词还原为原轮次内容后保存归属：只更新标题，不新增轮次
    await setVal('edMPos', PROMPT1);
    await clearToast();
    await js(`document.getElementById('edSaveNew').click()`);
    await sleep(700);
    const afterSave = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const l = (d.lines || []).find(x => x.title === '旧标题 · 便携榨汁机 · 橙子');
      const rs = l ? (d.rounds || []).filter(x => x.line_id === l.id) : [];
      return JSON.stringify({ found: !!l, rounds: rs.length, tags: l ? (l.tags || []).length : -1, toast: document.getElementById('toast').textContent });
    })()`));
    check('EDIT_SAVE_META_ONLY_NO_NEW_ROUND', afterSave.found && afterSave.rounds === 1 && afterSave.tags === edTagCount, { ...afterSave, edTagCount });
    const disk1 = readDiskDB(TEST_UD);
    const dl = (disk1.lines || []).find((l) => l.title === '旧标题 · 便携榨汁机 · 橙子');
    const dlRounds = dl ? (disk1.rounds || []).filter((r) => r.line_id === dl.id) : [];
    check('DISK_EDIT_TITLE_SAVED', !!dl && dlRounds.length === 1 && dlRounds[0].pos === PROMPT1 && (dl.tags || []).length === edTagCount, dl && { title: dl.title, rounds: dlRounds.length, tags: dl.tags });

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log('SUMMARY', passed + '/' + (passed + failed));
  } catch (e) {
    console.log('ERR', e && e.stack || e);
    failed++;
  }
  app.exit(failed ? 1 : 0);
});
