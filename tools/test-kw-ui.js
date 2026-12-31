/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.3.3：标签关键词提取界面（编辑轮次弹窗 · 标签区「分析」）
   点「分析」→ 标签输入行下方展开 16 类关键词面板并自动分析；
   蓝底关键词点击 → 自动加到上方标签栏（≤8 字 / 数量不限 / 去重 / 已加变深蓝 ✓）；
   提取程度三档、分析项四个开关、Ctrl+Enter 重算、改词提示过期、换版本/重开面板复位、保存标签落盘 */
const { app } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-kw-ui-ud');
const SYNC = tempDir('test-kw-ui-sync');
function rm(p) { try { fs.rmSync(p, { recursive: true, force: true }); } catch (_) {} }
rm(TEST_UD); rm(SYNC);
fs.mkdirSync(SYNC, { recursive: true });
process.env.PV_SYNC_DIR = SYNC;
app.setPath('userData', TEST_UD);
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 120000);

const mainMod = require('../src/main.js');
const OUT = path.join(__dirname, '..', 'preview');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
const PROMPT = '主体：便携榨汁机，场景：白色厨房，色调：暖色调与冷色调，风格：洛丽塔风，属性：磁吸式，品牌：戴森，用途：写详情页，非常高级，非常高级';

app.whenReady().then(async () => {
  let consoleErrors = [];
  try {
    await sleep(2500);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mw.webContents.on('console-message', (__ce) => { let level = !__ce ? 2 : (__ce.level === 'error' ? 3 : __ce.level === 'warning' ? 2 : __ce.level === 'info' ? 1 : (typeof __ce.level === 'number' ? __ce.level : 0)); let message = __ce && __ce.message !== undefined ? __ce.message : ''; /* v0.3.11 兼容 Electron 45 新签名 */ if (level >= 2) consoleErrors.push(String(message)); });
    mainMod.showMain();
    await sleep(1000);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);
    const waitFor = async (expr, ms = 4000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < ms) {
        if (await js(`(() => { try { return !!(${expr}); } catch (e) { return false; } })()`)) return true;
        await sleep(80);
      }
      return false;
    };
    const toastText = () => js(`document.getElementById('toast').textContent`);
    const waitToast = async (re, ms = 800) => {
      const t0 = Date.now();
      let text = '';
      while (Date.now() - t0 < ms) {
        text = await toastText();
        if (re.test(text)) break;
        await sleep(60);
      }
      return text;
    };
    const clearToast = () => js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; return true; })()`);

    // 打开第一条素材包的「编辑」弹窗
    await waitFor(`document.querySelector('#gallery .card .edit-btn')`);
    const LINE_ID = await js(`document.querySelector('#gallery .card').dataset.id`);
    await js(`document.querySelector('#gallery .card .edit-btn').click()`);
    await waitFor(`!document.getElementById('editMask').hidden`);
    await sleep(300);

    // 1) 初始：标签区有「分析」按钮，关键词面板未展开
    let st = await js(`JSON.stringify({
      btn: !!document.getElementById('edTagAnalyze'),
      btnText: document.getElementById('edTagAnalyze').textContent.trim(),
      panelHidden: document.getElementById('edKwPanel').hidden,
      afterAdd: document.getElementById('edTagAnalyze').previousElementSibling.id,
      hint: document.querySelector('.kw-hint').textContent,
      title: document.querySelector('.kw-title').textContent.replace(/\\s+/g, ' ').trim()
    })`);
    st = JSON.parse(st);
    check('ANALYZE_BTN_NEXT_TO_ADD', st.btn && st.btnText === '分析' && st.afterAdd === 'edTagAdd' && st.panelHidden === true, st);
    check('PANEL_HEADER_COPY', /关键词提取 16 类/.test(st.title) && /没提到.*未提及/.test(st.hint), { title: st.title, hint: st.hint });

    // 清空自带标签，写入测试提示词
    for (let i = 0; i < 10; i++) {
      const left = await js(`(() => { const x = document.querySelector('#edTags .ed-tag-x'); if (!x) return 0; x.click(); return 1; })()`);
      if (!left) break;
    }
    await js(`(() => { const t = document.getElementById('edMPos'); t.value = ${JSON.stringify(PROMPT)}; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await clearToast();

    // 2) 点「分析」→ 面板展开并自动完成一次标准分析
    await js(`document.getElementById('edTagAnalyze').click()`);
    await sleep(250);
    const kw = JSON.parse(await js(`JSON.stringify({
      panelHidden: document.getElementById('edKwPanel').hidden,
      btnText: document.getElementById('edTagAnalyze').textContent.trim(),
      cells: Array.from(document.querySelectorAll('#edKwGrid .kw-cell')).map(c => c.querySelector('.kw-cat').textContent),
      chips: Array.from(document.querySelectorAll('#edKwGrid .kw-chip')).map(c => c.dataset.kw),
      noneCount: document.querySelectorAll('#edKwGrid .kw-none').length,
      badge: document.getElementById('edKwBadge').textContent,
      result: document.getElementById('edKwResult').textContent,
      segOn: (document.querySelector('#edKwSeg .on') || {}).dataset ? document.querySelector('#edKwSeg .on').dataset.lv : '',
      opts: ['edKwOptStructure','edKwOptDup','edKwOptContra','edKwOptMissing'].map(id => document.getElementById(id).checked),
      hasChip: (w) => !!document.querySelector('#edKwGrid .kw-chip[data-kw="' + w + '"]')
    })`));
    check('PANEL_OPENS_AND_AUTO_ANALYZES', kw.panelHidden === false && kw.btnText === '收起' && kw.cells.length === 16 && kw.cells[0] === '主体' && kw.cells[15] === '视觉符号', { cells: kw.cells });
    check('GRID_LABELS_AND_CHIPS', kw.chips.includes('便携榨汁机') && kw.chips.includes('暖色调') && kw.chips.includes('冷色调') && kw.chips.includes('戴森') && kw.chips.includes('写详情页') && kw.chips.length > 15, { chips: kw.chips.length });
    check('BADGE_AND_RESULT', /^\d+ 类有 · \d+ 类未提及$/.test(kw.badge) && kw.noneCount === 16 - Number(kw.badge.split(' 类')[0]) && /已分析（标准）/.test(kw.result) && /前后矛盾/.test(kw.result) && /结构：主体 → /.test(kw.result) && /重复与废话/.test(kw.result) && /缺失信息/.test(kw.result), { badge: kw.badge, none: kw.noneCount, result: kw.result });
    check('DEFAULT_CONTROLS', kw.segOn === 'std' && kw.opts.join(',') === 'true,true,true,true' && kw.chips.includes('便携榨汁机'), { segOn: kw.segOn, opts: kw.opts });

    // 3) 点蓝底关键词 → 自动加到上方标签栏；已在标签栏再点一次 → 从标签栏移除（v0.3.10 切换式）；再点又加回来
    await clearToast();
    await js(`document.querySelector('#edKwGrid .kw-chip[data-kw="便携榨汁机"]').click()`);
    let t = await waitToast(/已添加标签/);
    let tagState = JSON.parse(await js(`JSON.stringify({
      tags: Array.from(document.querySelectorAll('#edTags .ed-tag')).map(x => x.textContent.replace('✕', '').trim()),
      used: document.querySelector('#edKwGrid .kw-chip[data-kw="便携榨汁机"]').classList.contains('used'),
      toast: document.getElementById('toast').textContent
    })`));
    check('CLICK_CHIP_ADDS_TAG', tagState.tags.length === 1 && /# 便携榨汁机/.test(tagState.tags[0]) && tagState.used === true && /已添加标签「便携榨汁机」/.test(t), tagState);

    await clearToast();
    await js(`document.querySelector('#edKwGrid .kw-chip[data-kw="便携榨汁机"]').click()`);
    t = await waitToast(/已从标签栏移除/);
    tagState = JSON.parse(await js(`JSON.stringify({
      n: document.querySelectorAll('#edTags .ed-tag').length,
      used: document.querySelector('#edKwGrid .kw-chip[data-kw="便携榨汁机"]').classList.contains('used'),
      toast: document.getElementById('toast').textContent
    })`));
    check('CLICK_SAME_CHIP_REMOVES_TAG', tagState.n === 0 && tagState.used === false && /已从标签栏移除「便携榨汁机」/.test(tagState.toast), tagState);

    await clearToast();
    await js(`document.querySelector('#edKwGrid .kw-chip[data-kw="便携榨汁机"]').click()`);
    t = await waitToast(/已添加标签/);
    check('CLICK_CHIP_READDS_AFTER_REMOVE', /已添加标签「便携榨汁机」/.test(t) && await js(`document.querySelectorAll('#edTags .ed-tag').length`) === 1, t);

    // 4) v0.3.5 起标签数量不限：加满 6 个后第 7、8 个仍可加；移除一个后可以再加（标签栏 ✕ 同步解除 used）
    await js(`(() => { for (const w of ['暖色调','戴森','写详情页','磁吸式','洛丽塔风']) { const c = document.querySelector('#edKwGrid .kw-chip[data-kw="' + w + '"]'); if (c) c.click(); } return true; })()`);
    await sleep(250);
    await clearToast();
    const extraChips = await js(`(() => { const used = new Set(Array.from(document.querySelectorAll('#edTags .ed-tag')).map(x => x.textContent.replace('✕','').trim().replace(/^# /,''))); const cs = Array.from(document.querySelectorAll('#edKwGrid .kw-chip')).filter(x => !used.has(x.dataset.kw) && x.dataset.kw.length <= 8).slice(0, 2); cs.forEach(x => x.click()); return cs.map(x => x.dataset.kw); })()`);
    await sleep(250);
    const many = JSON.parse(await js(`JSON.stringify({ n: document.querySelectorAll('#edTags .ed-tag').length, toast: document.getElementById('toast').textContent })`));
    check('NO_TAG_COUNT_LIMIT', many.n === 8 && Array.isArray(extraChips) && extraChips.length === 2 && !/最多 6 个标签|先移除/.test(many.toast), { extraChips, many });

    const removed = await js(`(() => { const x = document.querySelector('#edTags .ed-tag-x[data-tag="洛丽塔风"]'); if (!x) return false; x.click(); return true; })()`);
    await sleep(120);
    await js(`(() => { const c = document.querySelector('#edKwGrid .kw-chip[data-kw="洛丽塔风"]'); if (c) c.click(); return true; })()`);
    await sleep(200);
    const afterRemove = JSON.parse(await js(`JSON.stringify({
      n: document.querySelectorAll('#edTags .ed-tag').length,
      used: document.querySelector('#edKwGrid .kw-chip[data-kw="洛丽塔风"]').classList.contains('used'),
      hasChip: !!document.querySelector('#edKwGrid .kw-chip[data-kw="寒种"]')
    })`));
    check('REMOVE_TAG_FREES_USED_AND_CAN_READD', removed === true && afterRemove.n === 8 && afterRemove.used === true, afterRemove);

    // 5) 提取程度：轻度只提核心 6 类（10 个未提及）；切回标准恢复；切换即时重算
    await js(`document.querySelector('#edKwSeg [data-lv="light"]').click()`);
    await sleep(200);
    const lightState = JSON.parse(await js(`JSON.stringify({
      on: (document.querySelector('#edKwSeg .on') || {}).dataset.lv,
      none: document.querySelectorAll('#edKwGrid .kw-none').length,
      cells: Array.from(document.querySelectorAll('#edKwGrid .kw-cell')).filter(c => c.querySelector('.kw-chip')).map(c => c.querySelector('.kw-cat').textContent),
      result: document.getElementById('edKwResult').textContent,
      usedCount: document.querySelectorAll('#edKwGrid .kw-chip.used').length
    })`));
    check('LEVEL_LIGHT_CORE_ONLY', lightState.on === 'light' && lightState.none === 10 && lightState.cells.length === 6 && /已分析（轻度）/.test(lightState.result), lightState);
    await js(`document.querySelector('#edKwSeg [data-lv="strong"]').click()`);
    await sleep(200);
    const strongState = JSON.parse(await js(`JSON.stringify({
      on: (document.querySelector('#edKwSeg .on') || {}).dataset.lv,
      result: document.getElementById('edKwResult').textContent,
      badge: document.getElementById('edKwBadge').textContent
    })`));
    check('LEVEL_STRONG_RERUNS', strongState.on === 'strong' && /已分析（强力）/.test(strongState.result) && /类有/.test(strongState.badge), strongState);
    await js(`document.querySelector('#edKwSeg [data-lv="std"]').click()`);
    await sleep(200);

    // 6) 分析项开关：关掉哪项，对应提示行消失（结构识别关掉后显式标签词也不再抽取）
    await js(`(() => { const el = document.getElementById('edKwOptStructure'); el.click(); return true; })()`);
    await sleep(200);
    const noStruct = JSON.parse(await js(`JSON.stringify({ result: document.getElementById('edKwResult').textContent, hasLuo: !!document.querySelector('#edKwGrid .kw-chip[data-kw="洛丽塔风"]'), hasDyson: !!document.querySelector('#edKwGrid .kw-chip[data-kw="戴森"]') })`));
    check('OPT_STRUCTURE_OFF', !/结构：/.test(noStruct.result) && noStruct.hasLuo === false && noStruct.hasDyson === true, noStruct);
    await js(`document.getElementById('edKwOptStructure').click(); document.getElementById('edKwOptContra').click();`); await sleep(200);
    const noContra = await js(`document.getElementById('edKwResult').textContent`);
    check('OPT_CONTRA_OFF', !/前后矛盾/.test(noContra) && /结构：主体 → /.test(noContra), noContra);
    await js(`document.getElementById('edKwOptContra').click(); document.getElementById('edKwOptDup').click();`); await sleep(200);
    const noDup = await js(`document.getElementById('edKwResult').textContent`);
    check('OPT_DUP_OFF', !/重复与废话/.test(noDup), noDup);
    await js(`document.getElementById('edKwOptDup').click(); document.getElementById('edKwOptMissing').click();`); await sleep(200);
    const noMiss = await js(`document.getElementById('edKwResult').textContent`);
    check('OPT_MISSING_OFF', !/缺失信息/.test(noMiss) && /类有 · \d+ 类未提及/.test(noMiss), noMiss);
    await js(`document.getElementById('edKwOptMissing').click();`); await sleep(150);

    // 7) 改提示词 → 提示过期；Ctrl+Enter 重新分析出新词
    await js(`(() => { const t = document.getElementById('edMPos'); t.value = t.value + '，水花四溅，背景有绿植'; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(150);
    const stale = await js(`document.getElementById('edKwResult').textContent`);
    check('STALE_HINT_AFTER_EDIT', /提示词有改动/.test(stale), stale);
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))`);
    await sleep(250);
    const refreshed = JSON.parse(await js(`JSON.stringify({ result: document.getElementById('edKwResult').textContent, hasShui: !!document.querySelector('#edKwGrid .kw-chip[data-kw="水花"]'), hasLv: !!document.querySelector('#edKwGrid .kw-chip[data-kw="绿植"]') })`));
    check('CTRL_ENTER_RERUN', !/提示词有改动/.test(refreshed.result) && refreshed.hasShui === true && refreshed.hasLv === true, refreshed);

    // 7.1) 提取主体只认下面的正面提示词：清空后即使标题有字也不兜底；改标题不算过期；按钮叫「重新分析」
    const posVal = JSON.parse(await js(`JSON.stringify(document.getElementById('edMPos').value)`));
    await js(`(() => { const t = document.getElementById('edMPos'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(120);
    await js(`document.getElementById('edKwRun').click()`);
    await sleep(220);
    const noPos = JSON.parse(await js(`JSON.stringify({
      title: document.getElementById('edTitle').value,
      result: document.getElementById('edKwResult').textContent,
      chips: document.querySelectorAll('#edKwGrid .kw-chip').length,
      runText: document.getElementById('edKwRun').textContent.replace(/\\s+/g, ' ').trim(),
      staleHint: /提示词有改动/.test(document.getElementById('edKwResult').textContent)
    })`));
    check('POSITIVE_ONLY_NO_TITLE_FALLBACK', !!noPos.title && /正向提示词是空的/.test(noPos.result) && noPos.chips === 0 && noPos.staleHint === false && /^重新分析/.test(noPos.runText), noPos);
    // 恢复原提示词并重新分析，清掉过期状态
    await js('(() => { const t = document.getElementById("edMPos"); t.value = ' + JSON.stringify(posVal) + '; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()');
    await sleep(120);
    await js(`document.getElementById('edKwRun').click()`);
    await sleep(200);
    // 改标题：不应影响结果（不置过期、不加粗提示）
    await js(`(() => { const t = document.getElementById('edTitle'); t.dataset.old = t.value; t.value = t.value + '临时'; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(120);
    const afterTitle = await js(`document.getElementById('edKwResult').textContent`);
    check('TITLE_EDIT_NOT_STALE', /已分析（标准）/.test(afterTitle) && !/提示词有改动/.test(afterTitle), afterTitle);
    await js(`(() => { const t = document.getElementById('edTitle'); t.value = t.dataset.old; t.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
    await sleep(120);

    // 截图留档：完整面板（滚回归属区）
    await js(`document.querySelector('#editMask .ed-body').scrollTop = 0`);
    await sleep(250);
    const img = await mw.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, 'v0.3.3-kw-extract.png'), img.toPNG());

    // 8) 保存标签落盘（不生成新轮次）
    const before = JSON.parse(await js(`(async () => { const d = await window.pv.getDB(); return JSON.stringify({ rounds: d.rounds.filter(r => r.line_id === ${JSON.stringify(LINE_ID)}).length }); })()`));
    await js(`document.getElementById('edSaveEdit').click()`);
    await sleep(900);
    const saved = JSON.parse(await js(`(async () => {
      const d = await window.pv.getDB();
      const l = d.lines.find(x => x.id === ${JSON.stringify(LINE_ID)});
      return JSON.stringify({ tags: l.tags, rounds: d.rounds.filter(r => r.line_id === ${JSON.stringify(LINE_ID)}).length, toast: document.getElementById('toast').textContent });
    })()`));
    check('SAVE_TAGS_PERSISTED', ['便携榨汁机', '暖色调', '戴森', '写详情页', '磁吸式', '洛丽塔风'].every((x) => saved.tags.includes(x)) && saved.tags.length === 8 && saved.rounds === before.rounds, saved);

    // 9) 关闭再打开：面板收起、控件复位、结果为「点重新分析…」
    await js(`document.querySelector('#editMask .modal-x').click()`);
    await sleep(250);
    const closed = JSON.parse(await js(`JSON.stringify({ hidden: document.getElementById('editMask').hidden, panelHidden: document.getElementById('edKwPanel').hidden, btn: document.getElementById('edTagAnalyze').textContent.trim() })`));
    check('CLOSE_RESETS_PANEL', closed.hidden === true && closed.panelHidden === true && closed.btn === '分析', closed);
    await js(`document.querySelector('#gallery .card .edit-btn').click()`);
    await sleep(400);
    const reopened = JSON.parse(await js(`JSON.stringify({
      panelHidden: document.getElementById('edKwPanel').hidden,
      gridEmpty: document.getElementById('edKwGrid').children.length === 0,
      badge: document.getElementById('edKwBadge').textContent,
      result: document.getElementById('edKwResult').textContent,
      segOn: (document.querySelector('#edKwSeg .on') || {}).dataset ? document.querySelector('#edKwSeg .on').dataset.lv : '',
      opts: ['edKwOptStructure','edKwOptDup','edKwOptContra','edKwOptMissing'].map(id => document.getElementById(id).checked)
    })`));
    check('REOPEN_RESET_DEFAULTS', reopened.panelHidden === true && reopened.gridEmpty === true && reopened.badge === '0 类有 · 16 类未提及' && /重新分析/.test(reopened.result) && reopened.segOn === 'std' && reopened.opts.join(',') === 'true,true,true,true', reopened);

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log(`RESULT passed=${passed} failed=${failed}`);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('ERROR', e && e.stack ? e.stack : e);
    app.exit(2);
  }
});
