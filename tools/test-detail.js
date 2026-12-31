/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.10：右侧只读详情新结构
   覆盖：结构顺序（预览→版本按钮→只读正/负词→参数/seed→版本操作→改动清单→变量填充→判定→分享导出→调用区最底）/
        最终图·编辑图页签切换 / 多张成品图小图切换 / 只读（无 textarea，仅变量输入） /
        提示词与参数「复制」按钮（变量按填充值替换）/ 版本切换整栏联动 / 调用区保留在最底且可用 */
const { app, clipboard, nativeImage } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-detail');
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) { cleanDir(p); fs.rmdirSync(p); } else { fs.unlinkSync(p); }
    } catch (_) { /* 被占用的残留跳过 */ }
  }
}
cleanDir(TEST_UD);
app.setPath('userData', TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 自检隔离：不让启动 8 秒后的自动收件去扫真实共享目录
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 150000);

const mainMod = require('../src/main.js');
const OUT = path.join(__dirname, '..', 'preview');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function shoot(win, name) {
  // 合成器偶发 UnknownVizError（窗口被遮挡 / 帧还没出）：等一拍重试，最多 6 次，仍失败只记日志不拖垮整条自检
  for (let i = 0; i < 6; i++) {
    try {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(OUT, name), img.toPNG());
      console.log('shot', name, JSON.stringify(img.getSize()));
      return;
    } catch (e) {
      if (i === 5) { console.log('shot-skip', name, (e && e.message) || e); return; }
      await sleep(320);
    }
  }
}
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
const filled = (text, vars) => String(text == null ? '' : text).replace(/\{\{\s*([^}]+?)\s*\}\}/g, (m, n) => {
  const v = String((vars && vars[n]) || '').trim();
  return v || m;
});

app.whenReady().then(async () => {
  try {
    await sleep(1800);
    const mw = mainMod.getMainWin();
    if (!mw) { console.log('NO MAIN'); app.exit(1); return; }
    mainMod.showMain();
    await sleep(500);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);

    // 1) 打开种子素材包 l_kettle（默认最新轮 R2）：结构与只读校验
    const base = await js(`(async () => {
      document.querySelector('#gallery .card[data-id="l_kettle"]').click();
      const d = await window.pv.getDB();
      const line = d.lines.find(x => x.id === 'l_kettle');
      const rs = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
      const r = rs[rs.length - 1];
      const detail = document.getElementById('detail');
      const kids = Array.from(detail.children);
      const cls = (e) => e.id ? ('#' + e.id) : ('.' + Array.from(e.classList).join('.'));
      return {
        order: kids.map(cls),
        lastId: kids[kids.length - 1] ? kids[kids.length - 1].id : '',
        callbarBeforeOps: !!document.getElementById('callbarWrap').nextElementSibling && document.getElementById('callbarWrap').nextElementSibling.matches('.d-ops-row'),
        r2Id: r.id, r2N: r.n, r2Pos: r.pos, r2Neg: r.neg, r2Params: r.paramsText, r2Seed: r.seed,
        r2Out: r.slots.output, r2Product: r.slots.product || null, r2Outputs: (r.slots.outputs || []).length,
        lineVars: line.vars || {},
        tabs: Array.from(document.querySelectorAll('#detail .d-prev-tab')).map(e => e.textContent.replace(/\\s+/g, ' ').trim()),
        activeTab: ((document.querySelector('#detail .d-prev-tab.on') || {}).dataset || {}).tab || '',
        stageImg: (document.querySelector('#detail .d-prev-img') || {}).src || '',
        stageEmpty: !!document.querySelector('#detail .d-prev-empty'),
        textareas: document.querySelectorAll('#detail textarea').length,
        inputs: document.querySelectorAll('#detail input').length,
        varInputs: document.querySelectorAll('#detail input.var-input').length,
        roBlocks: Array.from(document.querySelectorAll('#detail .d-ro-body')).map(e => e.textContent),
        copyBtns: Array.from(document.querySelectorAll('#detail .d-ro-head .copy-mini')).map(e => e.dataset.act),
        verTabs: Array.from(document.querySelectorAll('#detail .d-ver-tabs .rtab')).map(e => e.textContent.trim()),
        activeRound: ((document.querySelector('#detail .d-ver-tabs .rtab.on') || {}).dataset || {}).id || '',
        outFilled: document.querySelectorAll('#detail .d-out-thumb').length
      };
    })()`);

    // v0.4：详情最底部新增的「相似素材包」区块（#similarBlock）不参与旧的 13 模块顺序断言
    const ord = base.order.filter((x) => x !== '#similarBlock');
    // v0.2.11：参数 → 只读补充 → 调用区 → 版本操作 → 改动清单 → 变量填充 → 判定 → 分享导出
    const seqOK = ord.length === 13 &&
      ord[0] === '.d-head' && ord[1] === '.d-prev' && ord[2] === '.rounds.d-ver-tabs' &&
      ord[3] === '.d-block.d-ro' && ord[4] === '.d-block.d-ro' && ord[5] === '.d-block.d-ro' &&
      ord[6] === '.d-block.d-ro.d-extra' && ord[7] === '#callbarWrap' && ord[8] === '.rounds.d-ops-row' &&
      ord[9] === '.d-block.diff-block' && ord[10] === '.vars' && ord[11] === '.verdict' && ord[12] === '.d-share';
    check('DETAIL_ORDER_PREVIEW_TO_CALLBAR', seqOK && base.callbarBeforeOps, base.order);

    check('DETAIL_PREVIEW_TABS_DEFAULT_FINAL', base.tabs[0] === '最终图' && base.tabs[1] === '编辑图' && base.activeTab === 'out' && base.stageImg.indexOf('kettle-v2.png') >= 0 && !base.stageEmpty, { tabs: base.tabs, activeTab: base.activeTab, img: base.stageImg.split('/').pop() });

    check('DETAIL_READONLY_BLOCKS', base.textareas === 0 && base.inputs === base.varInputs && base.varInputs > 0 &&
      base.roBlocks.length === 5 &&
      base.roBlocks[0] === base.r2Pos && base.roBlocks[1] === base.r2Neg &&
      base.roBlocks[2] === base.r2Params && base.roBlocks[3] === String(base.r2Seed) &&
      base.roBlocks[4] === '这一轮没有文字补充' &&
      base.copyBtns.join(',') === 'to-splitter,copy-pos,copy-neg,copy-params',
    { textareas: base.textareas, inputs: base.inputs, varInputs: base.varInputs, ro: base.roBlocks.map(s => s.slice(0, 14)), copyBtns: base.copyBtns });

    // 2) 只读块的复制按钮：正向/负向按已填变量替换，参数只复制参数串
    await js(`document.querySelector('#detail .copy-mini[data-act="copy-pos"]').click()`);
    await sleep(450);
    const copyPos = await clipboard.readText();
    const toastPos = await js(`document.getElementById('toast').textContent`);
    const expPos = filled(base.r2Pos, base.lineVars);
    check('DETAIL_COPY_POS_FILLED', expPos !== base.r2Pos && copyPos === expPos && toastPos.indexOf('已复制正向提示词') >= 0, { toast: toastPos, head: copyPos.slice(0, 36) });

    await js(`document.querySelector('#detail .copy-mini[data-act="copy-neg"]').click()`);
    await sleep(450);
    const copyNeg = await clipboard.readText();
    check('DETAIL_COPY_NEG', copyNeg === base.r2Neg, { len: copyNeg.length });

    await js(`document.querySelector('#detail .copy-mini[data-act="copy-params"]').click()`);
    await sleep(450);
    const copyParams = await clipboard.readText();
    check('DETAIL_COPY_PARAMS_ONLY', copyParams === base.r2Params && copyParams.indexOf('--seed') >= 0, { params: copyParams });

    await shoot(mw, '30-右侧详情-最终图.png');

    // 3) 给 R2 设 2 张成品图 + 编辑图/参考图，刷新界面验证多成品图小图切换 & 编辑图页签
    const setRes = await js(`window.pv.roundSetPools(${JSON.stringify(base.r2Id)}, { outputIds: ['a_kettle_v2', 'a_kettle_v1'], poolIds: ['a_airfryer', 'a_kettle_v1'] })`);
    await sleep(400);
    await js(`location.reload()`);
    await sleep(2000);
    await js(`document.querySelector('#gallery .card[data-id="l_kettle"]').click()`);
    await sleep(300);

    const multi = await js(`(async () => {
      const d = await window.pv.getDB();
      const r = d.rounds.find(x => x.id === ${JSON.stringify(base.r2Id)});
      return {
        slotOut: r.slots.outputs, slotProduct: r.slots.product, slotRefs: r.slots.refs,
        thumbs: Array.from(document.querySelectorAll('#detail .d-out-thumb')).length,
        onIdx: Array.from(document.querySelectorAll('#detail .d-out-thumb')).findIndex(e => e.classList.contains('on')),
        cap: (document.querySelector('#detail .d-out-cap') || {}).textContent || '',
        img: (document.querySelector('#detail .d-prev-img') || {}).src || '',
        outTabText: document.querySelector('#detail .d-prev-tab[data-tab="out"]').textContent.replace(/\\s+/g, ' ').trim()
      };
    })()`);
    check('DETAIL_MULTI_OUTPUT_STRIP', multi.slotOut.length === 2 && multi.thumbs === 2 && multi.onIdx === 0 &&
      multi.cap.indexOf('成品图 1 / 2') >= 0 && multi.cap.indexOf('主图') >= 0 &&
      multi.img.indexOf('kettle-v2.png') >= 0 && multi.outTabText.indexOf('最终图') >= 0 && multi.outTabText.indexOf('2') >= 0, multi);

    await js(`document.querySelectorAll('#detail .d-out-thumb')[1].click()`);
    await sleep(250);
    const second = await js(`({
      onIdx: Array.from(document.querySelectorAll('#detail .d-out-thumb')).findIndex(e => e.classList.contains('on')),
      cap: (document.querySelector('#detail .d-out-cap') || {}).textContent || '',
      img: (document.querySelector('#detail .d-prev-img') || {}).src || '',
      scroll: document.getElementById('detail').scrollTop
    })`);
    check('DETAIL_MULTI_OUTPUT_SWITCH', second.onIdx === 1 && second.cap.indexOf('成品图 2 / 2') >= 0 && second.cap.indexOf('主图') < 0 && second.img.indexOf('kettle-v1.png') >= 0, second);
    await shoot(mw, '31-右侧详情-成品图小图切换.png');

    await js(`document.querySelector('#detail .d-prev-tab[data-tab="edit"]').click()`);
    await sleep(250);
    const editTab = await js(`({
      active: ((document.querySelector('#detail .d-prev-tab.on') || {}).dataset || {}).tab || '',
      img: (document.querySelector('#detail .d-prev-img') || {}).src || '',
      empty: !!document.querySelector('#detail .d-prev-empty'),
      strip: !!document.querySelector('#detail .d-out-strip'),
      roTitle: document.querySelector('#detail .d-ro-head span').textContent.replace(/\\s+/g, ' ').trim()
    })`);
    check('DETAIL_EDIT_TAB_SHOWS_PRODUCT', editTab.active === 'edit' && editTab.img.indexOf('airfryer') >= 0 && !editTab.empty && !editTab.strip, editTab);
    await shoot(mw, '32-右侧详情-编辑图.png');

    // 4) 点版本 R1：整栏换成 R1；编辑图页签在 R1 没图时显示占位；切回最终图显示 R1 成品图
    const r1 = await js(`(async () => {
      const d = await window.pv.getDB();
      const first = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n)[0];
      document.querySelectorAll('#detail .d-ver-tabs .rtab')[0].click();
      await new Promise(r => setTimeout(r, 250));
      const ops = Array.from(document.querySelectorAll('#detail .d-ops-row .mini-btn'));
      return {
        r1Id: first.id, r1Pos: first.pos, r1Neg: first.neg, r1Params: first.paramsText, r1Seed: first.seed,
        activeRound: ((document.querySelector('#detail .d-ver-tabs .rtab.on') || {}).dataset || {}).id || '',
        verTabs: Array.from(document.querySelectorAll('#detail .d-ver-tabs .rtab')).map(e => e.textContent.trim()),
        activeTab: ((document.querySelector('#detail .d-prev-tab.on') || {}).dataset || {}).tab || '',
        emptyText: (document.querySelector('#detail .d-prev-empty') || {}).textContent || '',
        roBlocks: Array.from(document.querySelectorAll('#detail .d-ro-body')).map(e => e.textContent),
        diffHead: (document.querySelector('#detail .d-block-head') || {}).textContent.replace(/\\s+/g, ' ').trim(),
        diffText: (document.querySelector('#detail .diff-block') || {}).textContent,
        ops: ops.map(b => ({ text: b.textContent.trim(), disabled: b.disabled })),
        editBtn: document.querySelector('#detail .edit-open-btn').textContent.trim(),
        callbarBeforeOps: !!document.getElementById('callbarWrap').nextElementSibling && document.getElementById('callbarWrap').nextElementSibling.matches('.d-ops-row')
      };
    })()`);
    check('DETAIL_SWITCH_ROUND_UPDATES_ALL', r1.activeRound === r1.r1Id && r1.verTabs.length === 2 && r1.verTabs[0].indexOf('R1') >= 0 &&
      r1.roBlocks[0] === r1.r1Pos && r1.roBlocks[1] === r1.r1Neg && r1.roBlocks[2] === r1.r1Params && r1.roBlocks[3] === String(r1.r1Seed) &&
      r1.editBtn.indexOf('编辑 R1') >= 0 && r1.callbarBeforeOps, { verTabs: r1.verTabs, editBtn: r1.editBtn, ro0: r1.roBlocks[0].slice(0, 20) });
    check('DETAIL_R1_OPS_AND_DIFF', r1.diffHead.indexOf('首版') >= 0 && r1.diffText.indexOf('首版') >= 0 &&
      r1.ops[0].disabled && r1.ops[0].text.indexOf('与上一轮对比') >= 0 &&
      !r1.ops[1].disabled && r1.ops[1].text.indexOf('回滚到此版') >= 0 &&
      !r1.ops[2].disabled && r1.ops[2].text.indexOf('设为定稿') >= 0, r1.ops);
    check('DETAIL_R1_EDIT_TAB_PLACEHOLDER', r1.activeTab === 'edit' && r1.emptyText.indexOf('还没有编辑图') >= 0, { activeTab: r1.activeTab, emptyText: r1.emptyText });

    await js(`document.querySelector('#detail .d-prev-tab[data-tab="out"]').click()`);
    await sleep(250);
    const r1Out = await js(`({
      active: ((document.querySelector('#detail .d-prev-tab.on') || {}).dataset || {}).tab || '',
      img: (document.querySelector('#detail .d-prev-img') || {}).src || '',
      empty: !!document.querySelector('#detail .d-prev-empty'),
      strip: !!document.querySelector('#detail .d-out-strip')
    })`);
    check('DETAIL_R1_FINAL_IMAGE', r1Out.active === 'out' && r1Out.img.indexOf('kettle-v1.png') >= 0 && !r1Out.empty && !r1Out.strip, r1Out);

    // 5) 调用区保留在最底且可用（复制整包按 R1 内容 + 变量替换）
    await js(`document.querySelector('#callbarWrap [data-act="copy-pack"]').click()`);
    await sleep(600);
    const pack = await clipboard.readText();
    const expR1 = filled(r1.r1Pos, base.lineVars);
    const toastPack = await js(`document.getElementById('toast').textContent`);
    check('DETAIL_CALLBAR_BOTTOM_USABLE', pack.indexOf(expR1) >= 0 && pack.indexOf(base.r2Pos) < 0 && toastPack.indexOf('整包') >= 0, { exp: expR1.slice(0, 24), toast: toastPack });
    await shoot(mw, '33-右侧详情-R1与底部调用区.png');

    console.log(`RESULT passed=${passed} failed=${failed}`);
    console.log('DONE');
    await sleep(200);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('ERR', e && e.stack || e);
    app.exit(1);
  }
});
