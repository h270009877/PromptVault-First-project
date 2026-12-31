/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.9：完整「编辑轮次」弹窗（统一入口）
   覆盖：详情只读+编辑按钮 / 弹窗顺序 / 版本切换与背景详情联动 / 图片池编辑 /
        R1 隐藏对比·R2+ 显示 / 调用区实际操作（复制正负参数整包、依次粘贴）/ 存为新轮次 / 仅保存本轮修改 /
        未保存切版本提示 / 回滚 / 定稿 / 旧图片池小弹窗废弃 */
const { app, clipboard, nativeImage, ClipboardItem } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-pools');
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) { cleanDir(p); fs.rmdirSync(p); } else { fs.unlinkSync(p); }
    } catch (_) { /* 被占用的残留跳过，避免启动前抛错 */ }
  }
}
cleanDir(TEST_UD);
app.setPath('userData', TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 自检隔离：不让启动 8 秒后的自动收件去扫真实共享目录
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 150000);

const mainMod = require('../src/main.js');
const OUT = path.join(__dirname, '..', 'preview');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function setClip(name) {
  { /* Electron 45：剪贴板写入改为异步 ClipboardItem */ const __buf = fs.readFileSync(path.join(__dirname, '..', 'assets', 'seed', name + '.png')); return clipboard.write([new ClipboardItem({ 'image/png': new Blob([__buf], { type: 'image/png' }) })]); }
}
async function shoot(win, name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name), img.toPNG());
  console.log('shot', name, JSON.stringify(img.getSize()));
}
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
const readDisk = () => require('./_disk').readDiskDB(TEST_UD);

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

    // 1) 详情改为「只读详情 + 编辑按钮」：没有内嵌文字编辑区，也没有顶部 5 格小缩略图
    const base = await js(`(() => {
      document.querySelector('#gallery .card[data-id="l_kettle"]').click();
      return {
        hasEditor: !!document.querySelector('#detail .editor') || !!document.getElementById('edPos'),
        hasSlots: !!document.querySelector('#detail .slots'),
        editBtn: (document.querySelector('#detail .edit-open-btn') || {}).textContent || '',
        cardEditBtn: !!document.querySelector('#gallery .card[data-id="l_kettle"] .edit-btn'),
        roundTabs: document.querySelectorAll('#detail .rtab').length,
        hasCallbar: !!document.querySelector('#detail #callbarWrap')
      };
    })()`);
    check('DETAIL_READONLY_NO_EDITOR_NO_SLOTS', !base.hasEditor && !base.hasSlots, base);
    check('DETAIL_HAS_EDIT_BUTTON_AND_CARD_EDIT', base.editBtn.indexOf('编辑') >= 0 && base.cardEditBtn && base.roundTabs >= 2 && base.hasCallbar, base);

    // 2) 卡片「编」→ 打开完整编辑弹窗：检查元素顺序与预填
    await js(`document.querySelector('#gallery .card[data-id="l_kettle"] .edit-btn').click()`);
    await sleep(600);
    const open = await js(`(async () => {
      const d = await window.pv.getDB();
      const rs = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
      const r = rs[rs.length - 1];
      const before = (a, b) => { const A = document.getElementById(a), B = document.getElementById(b); return !!(A && B && (A.compareDocumentPosition(B) & Node.DOCUMENT_POSITION_FOLLOWING)); };
      return {
        open: !document.getElementById('editMask').hidden,
        title: document.getElementById('edModalTitle').textContent,
        sub: document.getElementById('edModalSub').textContent,
        tabs: document.querySelectorAll('#edVerTabs .rtab').length,
        activeTab: ((document.querySelector('#edVerTabs .rtab.on') || {}).dataset || {}).id || null,
        latestId: r.id,
        order: [
          before('edOutFld', 'edVerTabs'), before('edVerTabs', 'edRefFld'), before('edRefFld', 'edMPos'),
          before('edMPos', 'edMNeg'), before('edMNeg', 'edMParams'), before('edMParams', 'edCallbar'),
          before('edCallbar', 'edMNote'), before('edMNote', 'edSaveEdit'), before('edSaveEdit', 'edSaveNew')
        ],
        pos: document.getElementById('edMPos').value === r.pos,
        neg: document.getElementById('edMNeg').value === r.neg,
        params: document.getElementById('edMParams').value === r.paramsText,
        seed: document.getElementById('edMSeed').value === String(r.seed),
        note: document.getElementById('edMNote').value === r.note,
        model: (document.getElementById('edToolSel') || {}).value === r.model,
        outFilled: document.querySelectorAll('#edOutPool .pool-slot.filled').length,
        refFilled: document.querySelectorAll('#edRefPool .pool-slot.filled').length,
        vopsShown: !document.getElementById('edVOps').hidden,
        diffShown: !document.getElementById('edDiff').hidden,
        detailActive: ((document.querySelector('#detail .rtab.on') || {}).dataset || {}).id,
        varsBars: document.querySelectorAll('#editMask .var-bar .var-chip').length
      };
    })()`);
    check('EDIT_MODAL_OPEN', open.open && open.title.indexOf('编辑轮次 · R2') === 0 && open.tabs === 2 && open.activeTab === open.latestId, { title: open.title, tabs: open.tabs });
    check('EDIT_MODAL_ORDER', open.order.every(Boolean), open.order);
    check('EDIT_MODAL_PREFILL', open.pos && open.neg && open.params && open.seed && open.note && open.model && open.outFilled === 1 && open.refFilled === 0 && open.varsBars > 0, open);
    check('EDIT_MODAL_R2_SHOWS_DIFF_AND_BG_SYNC', open.vopsShown && open.diffShown && open.detailActive === open.latestId, { vopsShown: open.vopsShown, diffShown: open.diffShown });

    // 3) 切到 R1：首版隐藏对比/回滚/定稿/改动清单；右侧背景详情同步选中 R1
    await js(`document.querySelectorAll('#edVerTabs .rtab')[0].click()`);
    await sleep(500);
    const r1 = await js(`(async () => {
      const d = await window.pv.getDB();
      const rs = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
      const r = rs[0];
      return {
        title: document.getElementById('edModalTitle').textContent,
        pos: document.getElementById('edMPos').value === r.pos,
        outFilled: document.querySelectorAll('#edOutPool .pool-slot.filled').length,
        vopsHidden: document.getElementById('edVOps').hidden,
        diffHidden: document.getElementById('edDiff').hidden,
        vopsHTML: document.getElementById('edVOps').innerHTML,
        tip: document.getElementById('edVerTip').textContent,
        detailActive: ((document.querySelector('#detail .rtab.on') || {}).dataset || {}).id,
        r1Id: r.id,
        detailDiffText: (document.querySelector('#detail .diff-block') || {}).textContent || ''
      };
    })()`);
    check('R1_HIDES_COMPARE_ROLLBACK_FINAL_AND_DIFF', r1.vopsHidden && r1.diffHidden && r1.vopsHTML.trim() === '' && r1.tip.indexOf('首版') >= 0 && r1.detailDiffText.indexOf('首版') >= 0, { tip: r1.tip, vopsHidden: r1.vopsHidden, diffHidden: r1.diffHidden });
    check('R1_SWITCH_LOADS_R1_AND_BG_DETAIL_FOLLOWS', r1.title.indexOf('R1') >= 0 && r1.pos && r1.outFilled === 1 && r1.detailActive === r1.r1Id, { title: r1.title, detailActive: r1.detailActive, r1Id: r1.r1Id });
    await shoot(mw, '25-编辑弹窗-R1无对比.png');

    // 4) 切回 R2：显示对比/回滚/定稿 + 改动清单，背景详情同步
    await js(`document.querySelectorAll('#edVerTabs .rtab')[1].click()`);
    await sleep(500);
    const r2 = await js(`({
      vopsShown: !document.getElementById('edVOps').hidden,
      vopsText: document.getElementById('edVOps').textContent,
      diffShown: !document.getElementById('edDiff').hidden,
      diffText: document.getElementById('edDiff').textContent,
      detailActive: ((document.querySelector('#detail .rtab.on') || {}).dataset || {}).id,
      r2Id: document.querySelectorAll('#edVerTabs .rtab')[1].dataset.id
    })`);
    check('R2_SHOWS_OPS_AND_DIFF', r2.vopsShown && r2.diffShown && r2.vopsText.indexOf('与上一轮对比') >= 0 && r2.vopsText.indexOf('回滚到此版') >= 0 && (r2.vopsText.indexOf('设为定稿') >= 0 || r2.vopsText.indexOf('已是定稿') >= 0) && r2.diffText.indexOf('R2 vs R1') >= 0, { vops: r2.vopsText, diffHead: r2.diffText.slice(0, 40) });
    check('R2_BG_DETAIL_FOLLOWS', r2.detailActive === r2.r2Id, r2);
    await shoot(mw, '26-编辑弹窗-R2与对比.png');

    // 5) 图片池：成品图池贴 1 张（coffee），附图片池贴 2 张（编辑图 + 参考图）
    await js(`document.getElementById('edOutFld').click()`);
    await setClip('coffee'); await js(`document.getElementById('edOutClip').click()`); await sleep(800);
    await setClip('kettle-v1'); await js(`document.getElementById('edRefFld').click()`); await js(`document.getElementById('edClip').click()`); await sleep(800);
    await setClip('airfryer'); await js(`document.getElementById('edClip').click()`); await sleep(800);
    const pools = await js(`({
      outFilled: document.querySelectorAll('#edOutPool .pool-slot.filled').length,
      refFilled: document.querySelectorAll('#edRefPool .pool-slot.filled').length,
      refRoles: Array.from(document.querySelectorAll('#edRefPool .pool-slot.filled .pool-role-tag')).map(e => e.textContent),
      refTarget: document.getElementById('edRefFld').classList.contains('target')
    })`);
    check('EDIT_MODAL_POOL_ADD', pools.outFilled === 2 && pools.refFilled === 2 && pools.refRoles[0] === '编辑图' && pools.refRoles[1] === '参考图' && pools.refTarget, pools);

    // 6) 改词/参数/seed/备注/工具 → 存为新轮次，图片池一起写入
    await js(`(function(){
      const set = (id, v) => { const el = document.getElementById(id); el.value = v; };
      set('edMPos', '弹窗编辑正向 {{产品}} 放台面');
      set('edMNeg', '水印，变形');
      set('edMParams', '比例 4:3 · steps 30 · CFG 8 · seed 9999');
      set('edMSeed', '9999');
      set('edMNote', '弹窗保存测试：改池+改词');
      const sel = document.getElementById('edToolSel');
      sel.value = 'doubao';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await sleep(300);
    await js(`document.getElementById('edSaveNew').click()`);
    await sleep(1000);
    const afterNew = await js(`(async () => {
      const d = await window.pv.getDB();
      const rs = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
      const r = rs[rs.length - 1];
      return {
        rounds: rs.length, n: r.n, parentN: (d.rounds.find(x => x.id === r.parent_id) || {}).n,
        pos: r.pos, neg: r.neg, paramsText: r.paramsText, seed: r.seed, note: r.note, model: r.model,
        product: r.slots.product, refs: r.slots.refs.length, outputs: r.slots.outputs.length, outputIsFirst: r.slots.output === r.slots.outputs[0],
        productName: (d.assets.find(a => a.id === r.slots.product) || {}).name,
        modalOpen: !document.getElementById('editMask').hidden,
        modalTitle: document.getElementById('edModalTitle').textContent,
        activeTab: ((document.querySelector('#edVerTabs .rtab.on') || {}).dataset || {}).id,
        diffText: document.getElementById('edDiff').textContent.slice(0, 60),
        vopsShown: !document.getElementById('edVOps').hidden,
        detailActive: ((document.querySelector('#detail .rtab.on') || {}).dataset || {}).id,
        detailNote: (document.querySelector('#detail .d-note') || {}).textContent,
        issue: r.id,
        toast: document.getElementById('toast').textContent
      };
    })()`);
    check('SAVE_AS_NEW_ROUND', afterNew.rounds === 3 && afterNew.n === 3 && afterNew.parentN === 2 && afterNew.pos === '弹窗编辑正向 {{产品}} 放台面' && afterNew.neg === '水印，变形' && afterNew.paramsText === '比例 4:3 · steps 30 · CFG 8 · seed 9999' && afterNew.seed === 9999 && afterNew.note === '弹窗保存测试：改池+改词' && afterNew.model === 'doubao', afterNew);
    check('SAVE_AS_NEW_ROUND_POOLS', !!afterNew.product && afterNew.product !== 'a_kettle_v2' && afterNew.refs === 1 && afterNew.outputs === 2 && afterNew.outputIsFirst, { product: afterNew.product, productName: afterNew.productName, refs: afterNew.refs, outputs: afterNew.outputs });
    check('SAVE_AS_NEW_ROUND_MODAL_AND_BG_SYNC', afterNew.modalOpen && afterNew.modalTitle.indexOf('R3') >= 0 && afterNew.activeTab === afterNew.issue && afterNew.vopsShown && afterNew.diffText.indexOf('R3 vs R2') >= 0 && afterNew.detailActive === afterNew.issue && afterNew.detailNote === '弹窗保存测试：改池+改词', { title: afterNew.modalTitle, diffText: afterNew.diffText, toast: afterNew.toast });
    const disk1 = readDisk();
    const dk = disk1.rounds.filter((x) => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n).pop();
    check('DISK_HAS_NEW_ROUND', dk.n === 3 && dk.pos === '弹窗编辑正向 {{产品}} 放台面' && dk.slots.outputs.length === 2 && dk.slots.product && dk.slots.refs.length === 1, { n: dk.n, outputs: dk.slots.outputs.length });
    await shoot(mw, '27-编辑弹窗-存为新轮次.png');

    // 7) 「仅保存本轮修改」：原地更新 R3 文本 + 图片池，不新增轮次
    await js(`(function(){ document.getElementById('edMPos').value = 'R3-INPLACE-EDIT {{产品}}'; })()`);
    await sleep(200);
    await js(`document.querySelector('#edOutPool .pool-slot.filled .pool-x').click()`);
    await sleep(250);
    await js(`document.getElementById('edSaveEdit').click()`);
    await sleep(1000);
    const afterEdit = await js(`(async () => {
      const d = await window.pv.getDB();
      const rs = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
      const r = rs[rs.length - 1];
      return {
        rounds: rs.length, n: r.n, pos: r.pos, outputs: r.slots.outputs.length, outputIsFirst: r.slots.output === r.slots.outputs[0],
        refs: r.slots.refs.length, product: r.slots.product,
        outFilled: document.querySelectorAll('#edOutPool .pool-slot.filled').length,
        modalTitle: document.getElementById('edModalTitle').textContent,
        toast: document.getElementById('toast').textContent
      };
    })()`);
    check('SAVE_EDIT_CURRENT_INPLACE', afterEdit.rounds === 3 && afterEdit.n === 3 && afterEdit.pos === 'R3-INPLACE-EDIT {{产品}}' && afterEdit.outputs === 1 && afterEdit.outputIsFirst && afterEdit.outFilled === 1 && afterEdit.product && afterEdit.refs === 1, afterEdit);
    const disk2 = readDisk();
    const dk2 = disk2.rounds.filter((x) => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n).pop();
    check('DISK_INPLACE_SAVED', dk2.pos === 'R3-INPLACE-EDIT {{产品}}' && dk2.slots.outputs.length === 1, { pos: dk2.pos, outputs: dk2.slots.outputs.length });

    // 8) 未保存修改后切版本：提示放弃并重新载入对应版本
    await js(`(function(){ document.getElementById('edMPos').value = '未保存草稿 ABC'; })()`);
    await js(`document.querySelectorAll('#edVerTabs .rtab')[0].click()`);
    await sleep(500);
    const dirtySwitch = await js(`(async () => {
      const d = await window.pv.getDB();
      const rs = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
      return {
        toast: document.getElementById('toast').textContent,
        pos: document.getElementById('edMPos').value,
        r1Pos: rs[0].pos,
        r3Pos: rs[2].pos
      };
    })()`);
    check('DIRTY_SWITCH_WARNS_AND_RESETS', dirtySwitch.toast.indexOf('未保存') >= 0 && dirtySwitch.pos === dirtySwitch.r1Pos && dirtySwitch.r3Pos === 'R3-INPLACE-EDIT {{产品}}', dirtySwitch);

    // 9) 调用区在弹窗里真实可操作（按当前未保存的编辑内容；变量用主线已填的值）
    await js(`document.querySelectorAll('#edVerTabs .rtab')[2].click()`);
    await sleep(500);
    await js(`(function(){
      const set = (id, v) => { const el = document.getElementById(id); el.value = v; };
      set('edMPos', '测试正向 {{产品}} 尾部');
      set('edMNeg', '测试负向');
      set('edMParams', '比例 1:1 · seed 42');
      const sel = document.getElementById('edToolSel');
      sel.value = 'jimeng';
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    })()`);
    await sleep(300);
    await js(`document.querySelector('#edCallbar [data-act="copy-pos"]').click()`); await sleep(400);
    const cpPos = await clipboard.readText();
    await js(`document.querySelector('#edCallbar [data-act="copy-neg"]').click()`); await sleep(400);
    const cpNeg = await clipboard.readText();
    await js(`document.querySelector('#edCallbar [data-act="copy-params"]').click()`); await sleep(400);
    const cpParams = await clipboard.readText();
    await js(`document.querySelector('#edCallbar [data-act="copy-pack"]').click()`); await sleep(400);
    const cpPack = await clipboard.readText();
    check('CALLBAR_COPY_TEXTS', cpPos === '测试正向 不锈钢电水壶 1.7L 尾部' && cpNeg === '测试负向' && cpParams === '比例 1:1 · seed 42', { cpPos, cpNeg, cpParams });
    check('CALLBAR_COPY_PACK_USES_UNSAVED_CONTENT', cpPack.indexOf('测试正向 不锈钢电水壶 1.7L 尾部') >= 0 && cpPack.indexOf('测试负向') >= 0, { head: cpPack.slice(0, 80) });

    await js(`document.querySelector('#edCallbar [data-act="start-queue"]').click()`);
    await sleep(700);
    const queue = await js(`({
      barShown: !document.getElementById('queueBar').hidden,
      label: document.getElementById('queueLabel').textContent,
      prog: document.getElementById('queueProg').textContent
    })`);
    const qClip = await clipboard.readText();
    check('CALLBAR_START_QUEUE', queue.barShown && queue.label === '负向提示词' && queue.prog === '2/3' && qClip === '测试正向 不锈钢电水壶 1.7L 尾部', Object.assign({ qClip }, queue));
    await js(`document.getElementById('queueEnd').click()`);
    await sleep(200);

    // 10) 定稿 / 回滚（仅 R2+ 有这些按钮）：R3 是草稿，可设为定稿
    await js(`document.querySelectorAll('#edVerTabs .rtab')[2].click()`);
    await sleep(500);
    await js(`document.querySelector('#edVOps [data-act="ed-final"]').click()`);
    await sleep(900);
    const finalRes = await js(`(async () => {
      const d = await window.pv.getDB();
      const r3 = d.rounds.filter(x => x.line_id === 'l_kettle').find(x => x.n === 3);
      const btn = document.querySelector('#edVOps [data-act="ed-final"]');
      return { status: r3.status, btnText: btn ? btn.textContent : '', btnDisabled: btn ? btn.disabled : false, toast: document.getElementById('toast').textContent };
    })()`);
    check('EDIT_MODAL_SET_FINAL', finalRes.status === 'final' && finalRes.btnText.indexOf('已是定稿') >= 0 && finalRes.btnDisabled && finalRes.toast.indexOf('设为定稿') >= 0, finalRes);

    // 选中 R2（非最新）→ 回滚：生成新轮次 R4，历史保留
    await js(`document.querySelectorAll('#edVerTabs .rtab')[1].click()`);
    await sleep(500);
    const beforeRb = await js(`(async () => { const d = await window.pv.getDB(); return d.rounds.filter(x => x.line_id === 'l_kettle').length; })()`);
    const rbEnabled = await js(`!document.querySelector('#edVOps [data-act="ed-rollback"]').disabled`);
    await js(`document.querySelector('#edVOps [data-act="ed-rollback"]').click()`);
    await sleep(1000);
    const rb = await js(`(async () => {
      const d = await window.pv.getDB();
      const rs = d.rounds.filter(x => x.line_id === 'l_kettle').sort((a, b) => a.n - b.n);
      const last = rs[rs.length - 1];
      return {
        count: rs.length, n: last.n, kind: last.kind, pos: last.pos,
        modalTitle: document.getElementById('edModalTitle').textContent,
        detailActive: ((document.querySelector('#detail .rtab.on') || {}).dataset || {}).id,
        lastId: last.id,
        toast: document.getElementById('toast').textContent
      };
    })()`);
    check('EDIT_MODAL_ROLLBACK', rbEnabled && rb.count === beforeRb + 1 && rb.n === 4 && rb.kind === 'rollback' && rb.modalTitle.indexOf('R4') >= 0 && rb.detailActive === rb.lastId, rb);

    // 11) 旧图片池小弹窗废弃：不再有 capRoundHint / pools-only；新建捕获仍是完整快速捕获
    await js(`document.querySelector('#editMask .modal-x').click()`);
    await sleep(300);
    const closed = await js(`({ hidden: document.getElementById('editMask').hidden, hintGone: !document.getElementById('capRoundHint') })`);
    check('EDIT_MODAL_CLOSED_AND_OLD_HINT_GONE', closed.hidden && closed.hintGone, closed);
    await js(`document.getElementById('btnCapture').click()`);
    await sleep(500);
    const capture = await js(`({
      open: !document.getElementById('captureMask').hidden,
      title: document.getElementById('capModalTitle').textContent,
      save: document.getElementById('capSave').textContent,
      poolsOnly: document.querySelector('#captureMask .capture-modal').classList.contains('pools-only'),
      titleShown: document.getElementById('capTitle').offsetParent !== null,
      posShown: document.getElementById('capPos').offsetParent !== null
    })`);
    check('NEW_CAPTURE_MODE_UNAFFECTED', capture.open && capture.title === '快速捕获' && capture.save === '存入 Inbox' && !capture.poolsOnly && capture.titleShown && capture.posShown, capture);
    await js(`document.querySelector('#captureMask .modal-x').click()`);
    await sleep(300);

    // 12) 详情「编辑」按钮也能打开弹窗；详情保持只读
    await js(`document.querySelector('#gallery .card[data-id="l_kettle"]').click()`);
    await sleep(300);
    await js(`document.querySelector('#detail .edit-open-btn').click()`);
    await sleep(500);
    const viaDetail = await js(`({
      open: !document.getElementById('editMask').hidden,
      title: document.getElementById('edModalTitle').textContent,
      detailHasEditor: !!document.querySelector('#detail .editor'),
      detailHasSlots: !!document.querySelector('#detail .slots')
    })`);
    check('DETAIL_EDIT_BUTTON_OPENS_MODAL', viaDetail.open && viaDetail.title.indexOf('编辑轮次') === 0 && !viaDetail.detailHasEditor && !viaDetail.detailHasSlots, viaDetail);
    await shoot(mw, '28-编辑弹窗-打开状态.png');
    await js(`document.querySelector('#editMask .modal-x').click()`);
    await sleep(300);
    await shoot(mw, '29-详情只读.png');

    console.log(`RESULT passed=${passed} failed=${failed}`);
    console.log('DONE');
    await sleep(200);
    app.exit(failed ? 1 : 0);
  } catch (e) {
    console.log('ERR', e && e.stack || e);
    app.exit(1);
  }
});
