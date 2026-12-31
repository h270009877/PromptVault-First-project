/* SPDX-License-Identifier: MIT · Copyright (c) 2026 PromptVault contributors */
/* 自检 v0.2.14：导出只读 HTML（单文件、图片内嵌）/ 变量填充默认折叠 / 底部去掉 ComfyUI 按钮
   覆盖：变量填充默认收起且显示 已填 x/N、点开可填、切换版本后保持展开、输入时计数实时更新并落盘；
        详情底部只剩「导出只读 HTML」「导出素材包」两个按钮（无底部 ComfyUI 按钮，调用区选 ComfyUI 时仍有导出工作流）；
        导出只读 HTML：保存对话框默认名、单文件自包含（data:image 内嵌、无 file://、无外链、无脚本）、变量已替换且 HTML 转义、
        取消不报错、导出文件用浏览器内核加载后图片能正常显示 */
const electron = require('electron');
const { app, BrowserWindow } = electron;
const path = require('path');
const { tempDir, tempPath } = require('./_testdir'); // 自检临时数据放系统临时目录
const fs = require('fs');

const TEST_UD = tempDir('test-userdata-v0214');
const OUT = path.join(__dirname, '..', 'preview');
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
setTimeout(() => { console.log('TIMEOUT'); app.exit(2); }, 200000);

// 打桩系统保存 / 打开对话框（必须在 require main.js 之前）
let nextSave = '';
const calls = { save: [], open: [] };
electron.dialog.showSaveDialog = async (...args) => {
  calls.save.push(args[args.length - 1]);
  return nextSave ? { canceled: false, filePath: nextSave } : { canceled: true };
};
electron.dialog.showOpenDialog = async (...args) => {
  calls.open.push(args[args.length - 1]);
  return { canceled: true, filePaths: [] };
};

const mainMod = require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readDisk = () => require('./_disk').readDiskDB(TEST_UD);
let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('PASS', name, extra !== undefined ? JSON.stringify(extra) : ''); }
  else { failed++; console.log('FAIL', name, extra !== undefined ? JSON.stringify(extra) : ''); }
}
fs.mkdirSync(OUT, { recursive: true });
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
    await sleep(600);
    mw.setBounds({ x: 40, y: 30, width: 1440, height: 900 });
    await sleep(1200);
    const js = (code) => mw.webContents.executeJavaScript(code, true);

    // 选中带图的水壶主线 → 最后一轮（R2，有成品图 + 3 个变量）
    await js(`(function(){ const c = Array.from(document.querySelectorAll('#gallery .card')).find(x => x.textContent.includes('不锈钢电水壶')); if (c) c.click(); })()`);
    await sleep(500);
    await js(`(function(){ const tabs = document.querySelectorAll('#detail .rtab'); if (tabs.length) tabs[tabs.length - 1].click(); })()`);
    await sleep(500);

    // ---------- 1. 变量填充默认折叠 ----------
    const base = await js(`(function(){
      const v = document.querySelector('#detail .vars');
      const inp = Array.from(document.querySelectorAll('#detail .var-input')).map(x => x.dataset.var);
      const shareBtns = Array.from(document.querySelectorAll('#detail .d-share button')).map(b => ({ act: b.dataset.act, text: b.textContent.trim() }));
      const callComfy = document.querySelectorAll('#detail .callbar [data-act="comfy"]').length;
      return {
        tag: v ? v.tagName : '', open: v ? v.open : null,
        count: (document.querySelector('#detail .vars-count') || {}).textContent || '',
        inputs: inp,
        shareBtns, callComfy,
        curRound: (document.querySelector('#detail .rtab.on') || {}).dataset ? document.querySelector('#detail .rtab.on').dataset.id : ''
      };
    })()`);
    check('VARS_COLLAPSED_DEFAULT', base.tag === 'DETAILS' && base.open === false && /^已填 \d+\/\d+$/.test(base.count.trim()) && base.inputs.length === 3,
      { tag: base.tag, open: base.open, count: base.count.trim(), inputs: base.inputs });
    check('FOOTER_ONLY_TWO_BUTTONS', base.shareBtns.length === 2 && base.shareBtns[0].act === 'share' &&
      base.shareBtns[0].text.includes('导出只读 HTML') && base.shareBtns[1].act === 'export-pack' && base.callComfy === 0,
      base.shareBtns);

    // 调用区把工具切到 ComfyUI 时，仍保留「导出工作流」按钮
    await js(`(function(){ const s = document.getElementById('toolSel'); s.value = 'comfyui'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(250);
    const comfyCallbar = await js(`document.querySelectorAll('#detail .callbar [data-act="comfy"]').length`);
    check('CALLBAR_COMFY_STILL_THERE', comfyCallbar === 1, { count: comfyCallbar });
    await js(`(function(){ const s = document.getElementById('toolSel'); s.value = 'mj'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    await sleep(200);

    // 点开变量填充 → 切换版本重新渲染后仍保持展开
    await js(`document.querySelector('#detail .vars .vars-head').click()`);
    await sleep(250);
    const opened = await js(`document.querySelector('#detail .vars').open`);
    await js(`(function(){ const tabs = document.querySelectorAll('#detail .rtab'); tabs[0].click(); })()`);
    await sleep(350);
    const stillOpen = await js(`document.querySelector('#detail .vars').open`);
    await js(`(function(){ const tabs = document.querySelectorAll('#detail .rtab'); tabs[tabs.length - 1].click(); })()`);
    await sleep(350);
    check('VARS_OPEN_AND_REMEMBERED', opened === true && stillOpen === true, { opened, stillOpen });

    // ---------- 2. 变量输入：计数实时更新 + 防抖落盘 ----------
    await js(`(function(){
      const inp = document.querySelector('#detail .var-input[data-var="产品"]');
      inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(150);
    const cntEmpty = await js(`document.querySelector('#detail .vars-count').textContent.trim()`);
    await js(`(function(){
      const inp = document.querySelector('#detail .var-input[data-var="产品"]');
      inp.value = '<b>测试水壶</b>'; inp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await sleep(150);
    const cntFilled = await js(`document.querySelector('#detail .vars-count').textContent.trim()`);
    await sleep(750);
    const disk1 = readDisk();
    const l0 = disk1.lines.find((l) => l.id === 'l_kettle') || {};
    check('VARS_COUNT_LIVE', /^已填 2\/3$/.test(cntEmpty) && /^已填 3\/3$/.test(cntFilled), { cntEmpty, cntFilled });
    check('VARS_SAVED', (l0.vars || {})['产品'] === '<b>测试水壶</b>', l0.vars);

    await js(`(function(){ const v = document.querySelector('#detail .vars'); if (v) v.scrollIntoView({ block: 'center' }); })()`);
    await sleep(200);
    await shoot(mw, '38-详情-变量折叠展开.png');
    await js(`document.querySelector('#detail .vars .vars-head').click()`);
    await sleep(250);
    await js(`(function(){ const v = document.querySelector('#detail .vars'); if (v) v.scrollIntoView({ block: 'center' }); })()`);
    await sleep(200);
    await shoot(mw, '39-详情-变量折叠收起.png');

    // ---------- 3. 导出只读 HTML ----------
    const htmlPath = path.join(TEST_UD, 'out', 'share-kettle-R2.html');
    fs.mkdirSync(path.dirname(htmlPath), { recursive: true });
    nextSave = htmlPath;
    const exp = await js(`(async () => {
      const d = await window.pv.getDB();
      const l = d.lines.find(x => x.id === 'l_kettle');
      const rs = d.rounds.filter(r => r.line_id === l.id).sort((a, b) => a.n - b.n);
      const r = rs[rs.length - 1];
      const res = await window.pv.shareExportHtml(r.id);
      return { res, n: r.n, id: r.id };
    })()`);
    await sleep(200);
    const saveOpt = calls.save[calls.save.length - 1] || {};
    check('SHARE_HTML_EXPORTED', !!(exp.res && exp.res.ok) && fs.existsSync(htmlPath) && exp.res.bytes > 10000 && exp.res.images >= 1,
      { ok: exp.res && exp.res.ok, bytes: exp.res && exp.res.bytes, images: exp.res && exp.res.images, round: exp.n });
    check('SHARE_HTML_SAVE_DIALOG', /PV_只读分享_.*_R\d+\.html$/.test(String(saveOpt.defaultPath || '')) &&
      Array.isArray(saveOpt.filters) && saveOpt.filters[0].extensions.includes('html'),
      { defaultPath: String(saveOpt.defaultPath || '').replace(TEST_UD, '<UD>') });

    const html = fs.readFileSync(htmlPath, 'utf8');
    const noExt = !/file:\/\//i.test(html) && !/https?:\/\//i.test(html);
    const escaped = html.includes('&lt;b&gt;测试水壶&lt;/b&gt;') && !html.includes('<b>测试水壶</b>');
    check('SHARE_HTML_SELF_CONTAINED', html.startsWith('<!DOCTYPE html>') && html.includes('data:image/jpeg;base64,') &&
      noExt && !/<script/i.test(html) && html.includes('@media print'),
      { bytes: Buffer.byteLength(html, 'utf8'), dataImg: (html.match(/data:image\/jpeg;base64,/g) || []).length, noExt });
    check('SHARE_HTML_CONTENT', html.includes('不锈钢电水壶') && html.includes('测试水壶') &&
      escaped && html.includes('R' + exp.n) && html.includes('正向提示词') && html.includes('负向提示词') && html.includes('参数'),
      { escaped, hasTitle: html.includes('不锈钢电水壶') });

    // 用浏览器内核打开导出的 HTML：图片必须能显示、页面无外链请求依赖
    const vw = new BrowserWindow({ show: false, width: 820, height: 1100, webPreferences: { contextIsolation: true, nodeIntegration: false } });
    await vw.loadFile(htmlPath);
    await sleep(900);
    const rendered = await vw.webContents.executeJavaScript(`(function(){
      const imgs = Array.from(document.images).map(i => ({ w: i.naturalWidth, h: i.naturalHeight }));
      return { title: document.title, imgs, bodyText: document.body.innerText.slice(0, 2000), h: document.body.scrollHeight };
    })()`, true);
    check('SHARE_HTML_RENDERS', rendered.imgs.length === exp.res.images && rendered.imgs.every((i) => i.w > 0 && i.h > 0) &&
      rendered.bodyText.includes('测试水壶') && rendered.bodyText.includes('不锈钢电水壶'),
      { title: rendered.title, imgs: rendered.imgs, bodyH: rendered.h });
    await shoot(vw, '40-只读分享HTML-浏览器预览.png');
    vw.destroy();

    // 取消保存：静默返回 canceled
    nextSave = '';
    const cancel = await js(`(async () => {
      const d = await window.pv.getDB();
      const l = d.lines.find(x => x.id === 'l_kettle');
      const rs = d.rounds.filter(r => r.line_id === l.id).sort((a, b) => a.n - b.n);
      return await window.pv.shareExportHtml(rs[rs.length - 1].id);
    })()`);
    check('SHARE_HTML_CANCEL', !!(cancel && cancel.canceled === true && cancel.ok !== true), cancel);

    console.log('RESULT passed=' + passed + ' failed=' + failed);
    console.log('DONE');
  } catch (e) {
    console.log('ERR', (e && e.stack) || e);
  }
  app.exit(0);
});
