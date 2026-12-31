/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.5：常用变量快捷按钮 —— 提示词框选中文字 → 点变量 → 替换成 {{变量}}；保存/转素材包后变量进入变量填充 */
const { app, clipboard, nativeImage } = require('electron');
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-vars');
function cleanDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    try {
      if (e.isDirectory()) { cleanDir(p); fs.rmdirSync(p); } else { fs.unlinkSync(p); }
    } catch (_) { /* 上次测试残留被占用时跳过，避免主进程启动前抛错弹窗卡住 */ }
  }
}
cleanDir(TEST_UD);
app.setPath('userData', TEST_UD);
process.env.PV_SYNC_DIR = tempPath('test-sync-iso-absent'); // 自检隔离：不让启动 8 秒后的自动收件去扫真实共享目录
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 60000);

const mainMod = require('../src/main.js');
const OUT = path.join(__dirname, '..', 'preview');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

    // 1) 打开快速捕获弹窗，检查常用变量按钮
    await js(`document.getElementById('btnCapture').click()`);
    await sleep(500);
    console.log('CHIPS', await js(`JSON.stringify({
      open: !document.getElementById('captureMask').hidden,
      vars: Array.from(document.querySelectorAll('#captureMask .var-chip')).map(b => b.dataset.var),
      barTarget: (document.querySelector('#captureMask .var-bar') || {}).dataset ? document.querySelector('#captureMask .var-bar').dataset.target : null,
      modalH: Math.round(document.querySelector('.capture-modal').getBoundingClientRect().height),
      winH: window.innerHeight
    })`));

    // 2) 选中文字 → 点「图1」→ 选中内容被替换成 {{图1}}
    const r1 = await js(`(async () => {
      const ta = document.getElementById('capPos');
      ta.value = '保持{}的整体构图不变，把复古烤面包机放到台面上';
      ta.focus();
      const w = '复古烤面包机';
      const i = ta.value.indexOf(w);
      ta.setSelectionRange(i, i + w.length);
      const chip = document.querySelector('#captureMask .var-chip[data-var="图1"]');
      const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      chip.dispatchEvent(ev);
      const mdPrevented = ev.defaultPrevented;
      chip.click();
      await new Promise(r => setTimeout(r, 120));
      return { mdPrevented, value: ta.value, toast: document.getElementById('toast').textContent, focused: document.activeElement === ta };
    })()`);
    console.log('REPLACE_WORD', JSON.stringify(r1));

    // 3) 再选中 {} → 点「编辑图」→ 替换成 {{编辑图}}
    const r2 = await js(`(async () => {
      const ta = document.getElementById('capPos');
      ta.focus();
      const i = ta.value.indexOf('{}');
      ta.setSelectionRange(i, i + 2);
      const chip = document.querySelector('#captureMask .var-chip[data-var="编辑图"]');
      chip.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      chip.click();
      await new Promise(r => setTimeout(r, 120));
      return { value: ta.value, toast: document.getElementById('toast').textContent };
    })()`);
    console.log('REPLACE_BRACE', JSON.stringify(r2));

    // 4) 不选中、光标在末尾 → 点「参考图」→ 在光标处插入
    const r3 = await js(`(async () => {
      const ta = document.getElementById('capPos');
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
      const chip = document.querySelector('#captureMask .var-chip[data-var="参考图"]');
      chip.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      chip.click();
      await new Promise(r => setTimeout(r, 120));
      return { value: ta.value, toast: document.getElementById('toast').textContent };
    })()`);
    console.log('INSERT_CARET', JSON.stringify(r3));

    await sleep(300);
    await shoot(mw, '14-快速捕获-变量按钮.png');

    // 5) 存入 Inbox → 转为素材包 → 变量自动进入主线 vars（变量填充面板出现输入框）
    await js(`(function(){
      document.getElementById('capTitle').value = '变量按钮测试';
      const setV = (id, v) => { const el = document.getElementById(id); el.value = v; el.dispatchEvent(new Event('change', { bubbles: true })); };
      setV('capModel', 'jimeng'); setV('capFolder', '家电 · 主图');
    })()`);
    await js(`document.getElementById('capSave').click()`);
    await sleep(900);
    const saved = await js(`(async () => { const d = await window.pv.getDB(); return { raw: d.inbox[0].raw }; })()`);
    console.log('INBOX_SAVED', JSON.stringify(saved));
    await js(`document.querySelector('#inboxList [data-act="promote"]').click()`);
    await sleep(1000);
    const promoted = await js(`(async () => {
      const d = await window.pv.getDB();
      const l = d.lines[0];
      return {
        varKeys: Object.keys(l.vars || {}),
        varLabels: Array.from(document.querySelectorAll('#detail .var-field span')).map(e => e.textContent),
        varInputs: Array.from(document.querySelectorAll('#detail .var-input')).map(e => e.dataset.var),
        modalChips: document.querySelectorAll('#editMask .var-bar .var-chip').length,
        modalBars: Array.from(document.querySelectorAll('#editMask .var-bar')).map(e => e.dataset.target)
      };
    })()`);
    console.log('PROMOTED_VARS', JSON.stringify(promoted));

    // 6) 编辑轮次弹窗：在 edMPos 里选中文字 → 点「图2」→ 替换；「仅保存本轮修改」后新变量也登记进 vars
    await js(`document.querySelector('#detail .edit-open-btn').click()`);
    await sleep(500);
    const r4 = await js(`(async () => {
      const ta = document.getElementById('edMPos');
      const w = '放到台面上';
      const i = ta.value.indexOf(w);
      ta.focus();
      ta.setSelectionRange(i, i + w.length);
      const chip = document.querySelector('#editMask .var-bar[data-target="edMPos"] .var-chip[data-var="图2"]');
      const ev = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
      chip.dispatchEvent(ev);
      chip.click();
      await new Promise(r => setTimeout(r, 150));
      return { modalOpen: !document.getElementById('editMask').hidden, mdPrevented: ev.defaultPrevented, value: ta.value, toast: document.getElementById('toast').textContent };
    })()`);
    console.log('EDITOR_REPLACE', JSON.stringify(r4));
    await js(`document.getElementById('edSaveEdit').click()`);
    await sleep(900);
    const afterEdit = await js(`(async () => {
      const d = await window.pv.getDB();
      const l = d.lines[0];
      const r = d.rounds.filter(x => x.line_id === l.id).pop();
      return {
        pos: r.pos,
        varKeys: Object.keys(l.vars || {}),
        varInputs: Array.from(document.querySelectorAll('#detail .var-input')).map(e => e.dataset.var),
        modalTitle: document.getElementById('edModalTitle').textContent
      };
    })()`);
    console.log('AFTER_EDIT', JSON.stringify(afterEdit));
    await js(`document.querySelector('#editMask .modal-x').click()`);
    await sleep(300);

    // 7) 变量填充：给 {{图1}} 填值 → 保存到主线（编辑弹窗复制时也会替换成填好的值）
    const r5 = await js(`(async () => {
      const inp = document.querySelector('#detail .var-input[data-var="图1"]');
      inp.value = '复古烤面包机';
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      await new Promise(r => setTimeout(r, 700));
      const d = await window.pv.getDB();
      document.querySelector('#detail .edit-open-btn').click();
      await new Promise(r => setTimeout(r, 400));
      const ta = document.getElementById('edMPos');
      const i = ta.value.indexOf('{{图1}}');
      const before = ta.value.slice(0, 12);
      document.querySelector('#editMask .modal-x').click();
      return { vars: d.lines[0].vars, preview: before, hasChip: !!document.querySelector('#editMask .var-chip[data-var="图1"]') };
    })()`);
    console.log('VARS_FILLED', JSON.stringify(r5));
    await sleep(300);
    await shoot(mw, '15-详情-变量快捷条与变量填充.png');

    console.log('DONE');
    app.exit(0);
  } catch (err) {
    console.log('ERR', err && err.stack || err);
    app.exit(1);
  }
});
