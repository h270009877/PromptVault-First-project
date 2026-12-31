/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.6：编辑入口 —— Inbox 暂存「编辑」按钮（复用捕获弹窗改内容）+ 素材包卡片「编」按钮（跳到编辑区） */
const { app, clipboard, nativeImage, ClipboardItem } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-edit');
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
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 60000);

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

    // 1) 新建一条捕获（1 张成品图 + 1 张参考图），存入 Inbox
    await js(`document.getElementById('btnCapture').click()`);
    await sleep(500);
    await setClip('kettle-v1'); await js(`document.getElementById('capOutClip').click()`); await sleep(600);
    await setClip('coffee'); await js(`document.getElementById('capClip').click()`); await sleep(600);
    await js(`(function(){
      document.getElementById('capTitle').value = '旧标题';
      document.getElementById('capPos').value = '保持{}的整体构图不变，暖调厨房';
      document.getElementById('capNeg').value = '水印，文字';
      const setV = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
      setV('capModel', 'jimeng'); setV('capFolder', '家电 · 主图');
    })()`);
    await js(`document.getElementById('capSave').click()`);
    await sleep(900);
    console.log('INBOX_CARD', await js(`JSON.stringify({
      items: document.querySelectorAll('#inboxList .inbox-item').length,
      ops: Array.from(document.querySelectorAll('#inboxList .ib-ops button')).map(b => b.textContent.trim()),
      title: (document.querySelector('#inboxList .ib-top b') || {}).textContent
    })`));
    await shoot(mw, '16-Inbox-编辑按钮.png');

    // 2) 点「编辑」→ 弹窗回填原内容，标题改成编辑暂存 / 按钮改成保存修改
    await js(`document.querySelector('#inboxList [data-act="edit"]').click()`);
    await sleep(500);
    console.log('EDIT_OPEN', await js(`JSON.stringify({
      open: !document.getElementById('captureMask').hidden,
      heading: document.getElementById('capModalTitle').textContent,
      saveLabel: document.getElementById('capSave').textContent,
      title: document.getElementById('capTitle').value,
      pos: document.getElementById('capPos').value,
      neg: document.getElementById('capNeg').value,
      model: document.getElementById('capModel').value,
      folder: document.getElementById('capFolder').value,
      outFilled: document.querySelectorAll('#capOutPool .pool-slot.filled').length,
      refFilled: document.querySelectorAll('#capPool .pool-slot.filled').length
    })`));

    // 3) 修改：标题、正文用变量按钮把 {} 替换成 {{编辑图}}、换文件夹、移除参考图池那张
    const edit1 = await js(`(async () => {
      document.getElementById('capTitle').value = '新标题（已编辑）';
      const ta = document.getElementById('capPos');
      ta.focus();
      const i = ta.value.indexOf('{}');
      ta.setSelectionRange(i, i + 2);
      document.querySelector('#captureMask .var-chip[data-var="编辑图"]').click();
      await new Promise(r => setTimeout(r, 120));
      const fsel = document.getElementById('capFolder');
      fsel.value = '小家电 · 白底';
      document.querySelector('#capPool .pool-slot.filled .pool-x').click();
      await new Promise(r => setTimeout(r, 150));
      return { pos: ta.value, refFilled: document.querySelectorAll('#capPool .pool-slot.filled').length, folder: fsel.value };
    })()`);
    console.log('EDIT_FORM', JSON.stringify(edit1));
    await js(`document.getElementById('capSave').click()`);
    await sleep(900);
    const afterSave = await js(`(async () => {
      const d = await window.pv.getDB();
      const it = d.inbox[0];
      return {
        inboxCount: d.inbox.length,
        items: document.querySelectorAll('#inboxList .inbox-item').length,
        title: it.title, raw: it.raw, neg: it.neg, model: it.model, folder: it.folder,
        outputs: it.outputIds.length, assets: it.assetIds.length,
        cardTitle: (document.querySelector('#inboxList .ib-top b') || {}).textContent,
        modalHidden: document.getElementById('captureMask').hidden,
        toast: document.getElementById('toast').textContent
      };
    })()`);
    console.log('AFTER_EDIT_SAVE', JSON.stringify(afterSave));
    const disk = require('./_disk').readDiskDB(TEST_UD);
    console.log('DISK', JSON.stringify({ inbox: disk.inbox.length, title: disk.inbox[0].title, raw: disk.inbox[0].raw, outputs: disk.inbox[0].outputIds.length, assets: disk.inbox[0].assetIds.length }));

    // 4) 再次打开新建捕获：不能残留编辑态（标题/按钮文案恢复，空内容）
    await js(`document.getElementById('btnCapture').click()`);
    await sleep(400);
    console.log('NEW_AFTER_EDIT', await js(`JSON.stringify({
      heading: document.getElementById('capModalTitle').textContent,
      saveLabel: document.getElementById('capSave').textContent,
      title: document.getElementById('capTitle').value,
      pos: document.getElementById('capPos').value,
      outFilled: document.querySelectorAll('#capOutPool .pool-slot.filled').length
    })`));
    await js(`document.querySelector('#captureMask .modal-x').click()`);
    await sleep(300);

    // 5) 转为素材包 → 切到「全部素材包」列表，卡片右上角应有「编」按钮
    await js(`document.querySelector('#inboxList [data-act="promote"]').click()`);
    await sleep(1000);
    console.log('GALLERY_CARD', await js(`(async () => {
      const d = await window.pv.getDB();
      const editBtn = document.querySelector('#gallery .card .edit-btn');
      return {
        lineVars: Object.keys(d.lines[0].vars || {}),
        cards: document.querySelectorAll('#gallery .card').length,
        editBtn: editBtn ? { text: editBtn.textContent, act: editBtn.dataset.act, title: editBtn.title } : null,
        starBtn: !!document.querySelector('#gallery .card .star-btn')
      };
    })()`));
    await shoot(mw, '17-素材包卡片-编辑入口.png');

    // 6) 点卡片「编」→ 打开完整编辑轮次弹窗（右侧详情仍为只读）
    const enterEdit = await js(`(async () => {
      document.querySelector('#gallery .card .edit-btn').click();
      await new Promise(r => setTimeout(r, 500));
      return {
        modalOpen: !document.getElementById('editMask').hidden,
        modalTitle: document.getElementById('edModalTitle').textContent,
        posFilled: (document.getElementById('edMPos') || {}).value || '',
        detailHasEditor: !!document.querySelector('#detail .editor'),
        selectedCard: (document.querySelector('#gallery .card.selected .card-title') || {}).textContent
      };
    })()`);
    console.log('ENTER_EDIT', JSON.stringify(enterEdit));

    // 7) 弹窗里改词 → 存为新轮次 → 关掉后再点卡片「编」仍可再次打开弹窗
    await js(`(async () => {
      const ta = document.getElementById('edMPos');
      ta.value = ta.value + '，{{图1}} 参考构图';
      document.getElementById('edSaveNew').click();
      await new Promise(r => setTimeout(r, 800));
    })()`);
    await sleep(400);
    const afterRound = await js(`(async () => {
      const d = await window.pv.getDB();
      const l = d.lines[0];
      const rs = d.rounds.filter(x => x.line_id === l.id).sort((a, b) => a.n - b.n);
      document.querySelector('#editMask .modal-x').click();
      await new Promise(r => setTimeout(r, 250));
      document.querySelector('#gallery .card .edit-btn').click();
      await new Promise(r => setTimeout(r, 450));
      return {
        rounds: rs.length,
        latestPos: rs[rs.length - 1].pos,
        vars: Object.keys(l.vars || {}),
        modalReopened: !document.getElementById('editMask').hidden,
        reenterTitle: document.getElementById('edModalTitle').textContent
      };
    })()`);
    console.log('AFTER_NEW_ROUND', JSON.stringify(afterRound));
    await shoot(mw, '18-素材包-点编进入编辑弹窗.png');

    console.log('DONE');
    app.exit(0);
  } catch (err) {
    console.log('ERR', err && err.stack || err);
    app.exit(1);
  }
});
