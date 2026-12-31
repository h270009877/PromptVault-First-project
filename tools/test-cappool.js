/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.3：成品图池（正向词上方）+ 附图片池（编辑图/参考图）+ 捕获→Inbox→素材包 + 落盘/导出/分享 */
const { app, clipboard, nativeImage, ClipboardItem } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-pool');
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { cleanDir(p); fs.rmdirSync(p); } else { fs.unlinkSync(p); }
  }
}
cleanDir(TEST_UD);
app.setPath('userData', TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 自检隔离：不让启动 8 秒后的自动收件去扫真实共享目录
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 70000);

const mainMod = require('../src/main.js');
const storeMod = require('../src/store.js');
const OUT = path.join(__dirname, '..', 'preview');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function shoot(win, name) {
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(OUT, name), img.toPNG());
  console.log('shot', name, JSON.stringify(img.getSize()));
}
async function setClip(name) {
  const p = path.join(__dirname, '..', 'assets', 'seed', name + '.png');
  { /* Electron 45：剪贴板写入改为异步 ClipboardItem */ const __buf = fs.readFileSync(p); return clipboard.write([new ClipboardItem({ 'image/png': new Blob([__buf], { type: 'image/png' }) })]); }
}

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

    // 1) Ctrl+N 打开快速捕获：两个池都渲染 8 格，默认粘贴目标 = 成品图池
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true }))`);
    await sleep(500);
    console.log('CAP_OPEN', await js(`JSON.stringify({
      open: !document.getElementById('captureMask').hidden,
      outSlots: document.querySelectorAll('#capOutPool .pool-slot').length,
      refSlots: document.querySelectorAll('#capPool .pool-slot').length,
      outTagOn: document.getElementById('capOutPasteTag').classList.contains('on'),
      refTagOn: document.getElementById('capRefPasteTag').classList.contains('on'),
      modalH: Math.round(document.querySelector('.capture-modal').getBoundingClientRect().height),
      winH: window.innerHeight
    })`));

    // 2) 成品图池：剪贴板依次加 水壶 → 空气炸锅 → 重复水壶 → 咖啡机
    await setClip('kettle-v1'); await js(`document.getElementById('capOutClip').click()`); await sleep(600);
    await setClip('airfryer'); await js(`document.getElementById('capOutClip').click()`); await sleep(600);
    await setClip('kettle-v1'); await js(`document.getElementById('capOutClip').click()`); await sleep(600);
    await setClip('coffee'); await js(`document.getElementById('capOutClip').click()`); await sleep(600);
    console.log('OUT_AFTER', await js(`JSON.stringify({
      filled: document.querySelectorAll('#capOutPool .pool-slot.filled').length,
      roles: Array.from(document.querySelectorAll('#capOutPool .pool-slot')).slice(0, 5).map(e => e.textContent.replace(/\\s+/g, ' ').trim()),
      refFilled: document.querySelectorAll('#capPool .pool-slot.filled').length,
      tip: document.getElementById('capOutTip').textContent.trim().slice(0, 60)
    })`));

    // 3) Ctrl+V（焦点不在文字框时）→ 应进当前目标池 = 成品图池
    await setClip('lamp');
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true }))`);
    await sleep(700);
    console.log('AFTER_CTRL_V_OUT', await js(`JSON.stringify({
      outFilled: document.querySelectorAll('#capOutPool .pool-slot.filled').length,
      refFilled: document.querySelectorAll('#capPool .pool-slot.filled').length,
      target: document.getElementById('capOutPasteTag').classList.contains('on') ? 'out' : 'ref'
    })`));

    // 4) 点一下下方附图片池 → 粘贴目标切到附图片池；Ctrl+V 应进下方池（编辑图）
    await js(`document.querySelector('#capRefFld .cap-pool-head').click()`);
    await sleep(300);
    console.log('TARGET_SWITCH', await js(`JSON.stringify({ outTagOn: document.getElementById('capOutPasteTag').classList.contains('on'), refTagOn: document.getElementById('capRefPasteTag').classList.contains('on') })`));
    await setClip('blender');
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'v', ctrlKey: true, bubbles: true }))`);
    await sleep(700);
    // 再用下方「剪贴板」按钮加参考图
    await setClip('coffee'); await js(`document.getElementById('capClip').click()`); await sleep(600);
    console.log('REF_AFTER', await js(`JSON.stringify({
      outFilled: document.querySelectorAll('#capOutPool .pool-slot.filled').length,
      refFilled: document.querySelectorAll('#capPool .pool-slot.filled').length,
      refTitles: Array.from(document.querySelectorAll('#capPool .pool-slot.filled')).map(e => e.title),
      tip: document.getElementById('capPoolTip').textContent.trim().slice(0, 50)
    })`));

    // 5) 悬停预览成品图（第 2 格）
    await js(`(function(){ const t = document.querySelectorAll('#capOutPool .pool-slot.filled')[1]; t.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); })()`);
    await sleep(500);
    console.log('PREVIEW', await js(`JSON.stringify({ hidden: document.getElementById('poolPreview').hidden, cap: document.getElementById('poolPreviewCap').textContent, w: document.getElementById('poolPreview').offsetWidth, h: document.getElementById('poolPreview').offsetHeight })`));
    await shoot(mw, '11-快速捕获-成品图池与预览.png');
    await js(`document.querySelectorAll('#capOutPool .pool-slot.filled')[1].dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))`);
    await sleep(200);

    // 6) 填词保存
    await js(`(function(){
      document.getElementById('capTitle').value = '电水壶 · 暖调厨房（成品图池测试）';
      document.getElementById('capPos').value = '{{产品}} 置于暖光厨房台面，侧逆光柔和轮廓，细腻不锈钢质感，画面干净通透';
      document.getElementById('capNeg').value = '水印，文字，变形';
      function setVal(id, v){ const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); }
      setVal('capModel', 'jimeng'); setVal('capFolder', '家电 · 主图');
    })()`);
    await sleep(200);
    await js(`document.getElementById('capSave').click()`);
    await sleep(900);
    const afterSave = await js(`(async () => {
      const d = await window.pv.getDB();
      const it = d.inbox[0];
      return { view: document.getElementById('inboxList').children.length, meta: (document.querySelector('#inboxList .ib-meta') || {}).textContent, thumbs: document.querySelectorAll('#inboxList .ib-thumbs img').length, title: it.title, outputIds: it.outputIds.length, assetIds: it.assetIds.length, assetId: it.assetId };
    })()`);
    console.log('AFTER_SAVE', JSON.stringify(afterSave));
    await shoot(mw, '12-Inbox-成品图与素材缩略图.png');

    // 7) 转为素材包 → 检查轮次槽位映射
    await js(`document.querySelector('#inboxList [data-act="promote"]').click()`);
    await sleep(1000);
    const afterPromote = await js(`(async () => {
      const d = await window.pv.getDB();
      const rs = d.rounds.filter(r => r.line_id === d.lines[0].id);
      const r = rs[0];
      return { line: d.lines[0].title, note: r.note, outputs: r.slots.outputs.length, outputIsFirst: r.slots.output === r.slots.outputs[0], refs: r.slots.refs.length, product: !!r.slots.product, editBtn: (document.querySelector('#detail .edit-open-btn') || {}).textContent || '', hasEditor: !!document.querySelector('#detail .editor'), hasSlots: !!document.querySelector('#detail .slots'), roundTabs: document.querySelectorAll('#detail .rtab').length };
    })()`);
    console.log('AFTER_PROMOTE', JSON.stringify(afterPromote));
    await shoot(mw, '13-详情-成品图与素材槽.png');

    // 8) 详情里追加候选成品图（直接走 IPC，原生多选对话框无法自动化）→ 重载后核对渲染
    await js(`(async () => { const d = await window.pv.getDB(); const line = d.lines[0]; const r = d.rounds.filter(x => x.line_id === line.id).pop(); return await window.pv.roundAddOutputs(r.id, ['a_kettle_v2', 'a_kettle_v2']); })()`);
    await sleep(500);
    mw.webContents.reload();
    await sleep(2500);
    const afterReload = await js(`(async () => {
      const d = await window.pv.getDB();
      const r = d.rounds.filter(x => x.line_id === d.lines[0].id).pop();
      return { outputs: r.slots.outputs.length, outputIsFirst: r.slots.output === r.slots.outputs[0], refs: r.slots.refs.length, product: !!r.slots.product, editBtn: (document.querySelector('#detail .edit-open-btn') || {}).textContent || '', hasSlots: !!document.querySelector('#detail .slots') };
    })()`);
    console.log('AFTER_RELOAD', JSON.stringify(afterReload));

    // 9) 分享快照
    const share = await js(`(async () => { const d = await window.pv.getDB(); const r = d.rounds.filter(x => x.line_id === d.lines[0].id).pop(); const res = await window.pv.shareCreate(r.id); return { hasToken: !!res.token, outputs: (res.snapshot.images.outputs || []).length, outputIsFirst: res.snapshot.images.output === (res.snapshot.images.outputs || [])[0], refs: (res.snapshot.images.refs || []).length, product: !!res.snapshot.images.product }; })()`);
    console.log('SHARE', JSON.stringify(share));

    // 10) 磁盘 + 导出
    const disk = require('./_disk').readDiskDB(TEST_UD);
    const r0 = disk.rounds.filter((x) => x.line_id === disk.lines[0].id)[0];
    console.log('DISK', JSON.stringify({ version: disk.version, outputs: r0.slots.outputs.length, outputIsFirst: r0.slots.output === r0.slots.outputs[0], refs: r0.slots.refs.length, refIsFirst: r0.slots.ref === r0.slots.refs[0], product: !!r0.slots.product, inboxDone: disk.inbox[0].done, inboxOutputIds: disk.inbox[0].outputIds.length }));

    const expDir = path.join(TEST_UD, 'exp');
    fs.mkdirSync(expDir, { recursive: true });
    const ex = storeMod.exportPackTo(disk.lines[0].id, expDir);
    const rd = path.join(ex.dir, 'R1');
    console.log('EXPORT', JSON.stringify({ ok: ex.ok, files: fs.readdirSync(rd).sort() }));
    console.log('DONE');
  } catch (e) {
    console.log('ERR', e && e.stack || e);
  }
  app.exit(0);
});
