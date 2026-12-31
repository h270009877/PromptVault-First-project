/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.3.6 界面：保存标签时与左侧「标签」索引区去重合并 + 规则弹窗 16 类词库
   1) 编辑弹窗选了 左侧已有标签 + 新标签 → 保存后左侧标签区：已有只留一个（不重复），新标签全部出现
   2) 第二条素材包保存与左侧重复的标签 + 新标签 → 左侧仍无重复，新标签补进索引区
   3) 标签生成规则弹窗：自动标签词库 16 类（与关键词提取同一套类名） */
const { app } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-tagpool-ui-ud');
const SYNC = tempDir('test-tagpool-ui-sync');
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

app.whenReady().then(async () => {
  const consoleErrors = [];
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
    const clearToast = () => js(`(() => { const t = document.getElementById('toast'); t.classList.remove('show', 'has-act'); t.textContent = ''; return true; })()`);
    const sideTags = () => js(`Array.from(document.querySelectorAll('#sideTags .tag-chip')).map(b => b.dataset.tag)`);
    const setTagsAndSave = async (idx, tags) => {
      await js(`document.querySelectorAll('#gallery .card .edit-btn')[${idx}].click()`);
      await waitFor(`!document.getElementById('editMask').hidden`);
      await sleep(350);
      for (let i = 0; i < 20; i++) {
        const left = await js(`(() => { const x = document.querySelector('#edTags .ed-tag-x'); if (!x) return 0; x.click(); return 1; })()`);
        if (!left) break;
      }
      for (const t of tags) {
        await js(`(() => { const i = document.getElementById('edTagInput'); i.value = ${JSON.stringify(t)}; document.getElementById('edTagAdd').click(); })()`);
        await sleep(90);
      }
      await clearToast();
      await js(`document.getElementById('edSaveEdit').click()`);
      await sleep(900);
      await js(`(() => { const b = document.querySelector('#editMask .modal-x'); if (b) b.click(); return true; })()`);
      await sleep(250);
    };

    await waitFor(`document.querySelector('#gallery .card .edit-btn')`);
    const before = await sideTags();
    check('SIDEBAR_TAGS_RENDERED', before.length >= 5 && new Set(before).size === before.length, { n: before.length });

    // 1) 第一条素材包：左侧已有的「暖光」+ 两个新标签
    await setTagsAndSave(0, ['暖光', '界面池甲', '界面池乙']);
    let side = await sideTags();
    let pool = JSON.parse(await js(`(async () => { const d = await window.pv.getDB(); return JSON.stringify({ pool: d.tagIndex, toast: document.getElementById('toast').textContent }); })()`));
    check('SAVE_NEW_TAGS_APPEAR_IN_SIDEBAR', side.includes('暖光') && side.includes('界面池甲') && side.includes('界面池乙'), { added: ['界面池甲', '界面池乙'], n: side.length });
    check('SAVE_EXISTING_TAG_NOT_DUPLICATED', side.filter((t) => t === '暖光').length === 1 && new Set(side).size === side.length, { warm: side.filter((t) => t === '暖光').length });
    check('PUTONG_POOL_MATCHES_SIDEBAR', Array.isArray(pool.pool) && new Set(pool.pool).size === pool.pool.length && pool.pool.includes('界面池甲') && pool.pool.includes('暖光'), { n: pool.pool && pool.pool.length });

    // 2) 第二条素材包：与左侧重复的「界面池甲」+ 新标签「界面池丙」
    await setTagsAndSave(1, ['界面池甲', '界面池丙']);
    side = await sideTags();
    pool = JSON.parse(await js(`(async () => { const d = await window.pv.getDB(); return JSON.stringify({ pool: d.tagIndex }); })()`));
    check('SECOND_SAVE_DEDUP_AND_ADD', side.filter((t) => t === '界面池甲').length === 1 && side.includes('界面池丙') && new Set(side).size === side.length, { jia: side.filter((t) => t === '界面池甲').length, hasBing: side.includes('界面池丙') });
    check('POOL_NO_DUPLICATES_AFTER_TWO_SAVES', new Set(pool.pool).size === pool.pool.length && pool.pool.filter((t) => t === '界面池甲').length === 1 && pool.pool.includes('界面池丙'), { n: pool.pool.length });

    // 截图：主界面（左侧标签索引区）
    const img1 = await mw.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, 'v0.3.6-tagpool-side.png'), img1.toPNG());

    // 3) 标签生成规则弹窗：16 类词库
    await js(`document.getElementById('tagRulesBtn').click()`);
    await sleep(600);
    const rules = JSON.parse(await js(`(() => {
      const m = document.getElementById('tagRuleMask');
      const b = document.getElementById('tagRuleBody');
      return JSON.stringify({
        hidden: m.hidden,
        cats: b.querySelectorAll('.rule-cat').length,
        names: Array.from(b.querySelectorAll('.rule-cat-name')).map((x) => x.textContent.trim()),
        text: b.innerText,
        tagItems: Array.from(b.querySelectorAll('.rule-tag-item')).map((x) => x.textContent),
        scrollH: b.scrollHeight, clientH: b.clientHeight
      });
    })()`));
    check('RULES_MODAL_16_CATS', rules.hidden === false && rules.cats === 16 && ['主体', '产品', '功能', '颜色', '色调', '风格', '属性', '人群', '形容词', '分类', '用途', '品牌', '品类', '氛围', '情感', '视觉符号'].every((c) => rules.names.includes(c)), { cats: rules.cats, names: rules.names });
    check('RULES_MODAL_16_COPY', /自动标签词库（16 类）/.test(rules.text) && /按关键词在「标题 \+ 正向提示词」里出现的先后顺序取/.test(rules.text) && /数量不限/.test(rules.text), null);
    check('RULES_MODAL_WORDS_16', /暖光/.test(rules.text) && /金属感/.test(rules.text) && /奶油风/.test(rules.text) && /白底图/.test(rules.text) && /戴森/.test(rules.text) && /水花/.test(rules.text), null);
    check('RULES_CURRENT_TAGS_INCLUDE_POOL', rules.tagItems.some((x) => x.includes('界面池甲')) && rules.tagItems.some((x) => x.includes('界面池丙')) && rules.tagItems.some((x) => x.includes('暖光')), rules.tagItems.slice(-6));
    const img2 = await mw.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, 'v0.3.6-tagpool-rules.png'), img2.toPNG());
    await js(`(() => { const b = document.querySelector('#tagRuleMask .modal-foot [data-close="tagRuleMask"]'); if (b) b.click(); return true; })()`);
    await sleep(300);

    check('NO_CONSOLE_ERRORS', consoleErrors.length === 0, consoleErrors.slice(0, 3));
    console.log(`RESULT passed=${passed} failed=${failed}`);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('ERROR', e && e.stack ? e.stack : e);
    app.exit(2);
  }
});
