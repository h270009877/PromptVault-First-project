/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 临时自检：快速捕获 8 格图片池 + Inbox 多图 + 转素材包（1 编辑图 + 多参考图） */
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

const mainMod = require('../src/main.js');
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

    // 1) Ctrl+N 打开快速捕获
    await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true }))`);
    await sleep(500);
    console.log('CAP_OPEN', await js(`!document.getElementById('captureMask').hidden`));
    console.log('POOL_EMPTY', await js(`document.querySelectorAll('#capPool .pool-slot').length + '/filled=' + document.querySelectorAll('#capPool .pool-slot.filled').length`));

    // 2) 剪贴板依次加图：水壶 → 空气炸锅 → 咖啡机 → 重复水壶
    await setClip('kettle-v1'); await js(`document.getElementById('capClip').click()`); await sleep(600);
    await setClip('airfryer'); await js(`document.getElementById('capClip').click()`); await sleep(600);
    await setClip('coffee'); await js(`document.getElementById('capClip').click()`); await sleep(600);
    await setClip('kettle-v1'); await js(`document.getElementById('capClip').click()`); await sleep(600);
    console.log('POOL_AFTER', await js(`JSON.stringify({
      total: document.querySelectorAll('#capPool .pool-slot').length,
      filled: document.querySelectorAll('#capPool .pool-slot.filled').length,
      roles: Array.from(document.querySelectorAll('#capPool .pool-slot')).slice(0, 4).map(e => e.textContent.replace(/\\s+/g, ' ').trim()),
      tip: document.getElementById('capPoolTip').textContent.trim().slice(0, 80)
    })`));

    // 3) 悬停预览（第 2 格）
    await js(`(function(){ const t = document.querySelectorAll('#capPool .pool-slot.filled')[1]; t.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); })()`);
    await sleep(500);
    console.log('PREVIEW', await js(`JSON.stringify({ hidden: document.getElementById('poolPreview').hidden, cap: document.getElementById('poolPreviewCap').textContent, w: document.getElementById('poolPreview').offsetWidth, h: document.getElementById('poolPreview').offsetHeight })`));
    await shoot(mw, '11-快速捕获-图片池与预览.png');
    await js(`document.querySelectorAll('#capPool .pool-slot.filled')[1].dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))`);
    await sleep(200);

    // 4) 填词保存
    await js(`(function(){
      document.getElementById('capTitle').value = '电水壶 · 暖调厨房（多图测试）';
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
      return { view: document.getElementById('inboxList').children.length, meta: (document.querySelector('#inboxList .ib-meta') || {}).textContent, thumbs: document.querySelectorAll('#inboxList .ib-thumbs img').length, title: it.title, assetIds: it.assetIds, assetId: it.assetId };
    })()`);
    console.log('AFTER_SAVE', JSON.stringify(afterSave));
    await shoot(mw, '12-Inbox-多图缩略图.png');

    // 5) 转为素材包 → 检查轮次槽位映射
    await js(`document.querySelector('#inboxList [data-act="promote"]').click()`);
    await sleep(1000);
    const afterPromote = await js(`(async () => {
      const d = await window.pv.getDB();
      const rs = d.rounds.filter(r => r.line_id === d.lines[0].id);
      const r = rs[0];
      return { line: d.lines[0].title, rounds: rs.length, slots: r.slots, slotText: Array.from(document.querySelectorAll('#detail .slots .slot')).map(e => e.textContent.replace(/\\s+/g, ' ').trim()) };
    })()`);
    console.log('AFTER_PROMOTE', JSON.stringify(afterPromote));
    await shoot(mw, '13-详情-多参考图.png');

    // 6) 验证导出/分享/回滚在磁盘上的数据（refs 保留）
    const disk = require('./_disk').readDiskDB(TEST_UD);
    const r0 = disk.rounds.find((r) => r.line_id === disk.lines[0].id);
    console.log('DISK', JSON.stringify({ refs: r0.slots.refs.length, ref: r0.slots.ref === r0.slots.refs[0], product: !!r0.slots.product, inboxAssetIds: disk.inbox.filter(i => !i.done).length }));
    console.log('DONE');
  } catch (e) {
    console.log('ERR', e && e.stack || e);
  }
  app.exit(0);
});
